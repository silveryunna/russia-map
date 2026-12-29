package art.julyyunna.niuma;

import android.location.Location;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.InputStreamReader;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 原生跑步记录缓冲与状态存储（纯 AOSP 文件实现，跨 WebView 刷新与进程被杀恢复）：
 * - active.json 原子记录会话状态（recording/startedAtMs/stoppedAtMs/distanceM）；
 * - points.jsonl 每个定位点一行 JSON（每条写完即关闭文件句柄），重启进程后从磁盘恢复计数与点序列；
 * - 原始观测只追加不删改（精度/漂移清洗交给网页端领域层 cleaner 统一口径）。
 */
public final class TrackRecordingStore {
    private static final int MAX_POINTS = 50000;
    private static final long MAX_PAIR_GAP_MS = 120000L;
    private static TrackRecordingStore instance;

    private final File dir;
    private final File metaFile;
    private final File pointsFile;
    private final List<JSONObject> memoryPoints = new ArrayList<>();
    private boolean loaded = false;

    public static synchronized TrackRecordingStore get(android.content.Context ctx) {
        if (instance == null) instance = new TrackRecordingStore(ctx.getApplicationContext());
        return instance;
    }

    private TrackRecordingStore(android.content.Context ctx) {
        dir = new File(ctx.getFilesDir(), "track-recording");
        if (!dir.exists()) dir.mkdirs();
        metaFile = new File(dir, "active.json");
        pointsFile = new File(dir, "points.jsonl");
    }

    private synchronized void ensureLoaded() {
        if (loaded) return;
        loaded = true;
        if (pointsFile.exists() && memoryPoints.isEmpty()) {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(pointsFile), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null && memoryPoints.size() < MAX_POINTS) {
                    String t = line.trim();
                    if (t.isEmpty()) continue;
                    try { memoryPoints.add(new JSONObject(t)); } catch (JSONException ignored) { /* 跳过半行损坏 */ }
                }
            } catch (Exception ignored) { /* 读取失败返回空 */ }
        }
    }

    private synchronized JSONObject readMeta() {
        if (!metaFile.exists()) return new JSONObject();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(metaFile), StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String l;
            while ((l = br.readLine()) != null) sb.append(l);
            return new JSONObject(sb.toString());
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private synchronized void writeMeta(JSONObject m) {
        File tmp = new File(dir, "active.json.tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(m.toString().getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        } catch (IOException ignored) { return; }
        if (metaFile.exists() && !metaFile.delete()) return;
        tmp.renameTo(metaFile);
    }

    public synchronized boolean isRecording() {
        return readMeta().optBoolean("recording", false);
    }

    public synchronized JSObject startSession(long startedAtMs) {
        loaded = true;
        memoryPoints.clear();
        try (FileOutputStream fos = new FileOutputStream(pointsFile, false)) { fos.getFD().sync(); } catch (IOException ignored) {}
        JSONObject m = new JSONObject();
        try {
            m.put("recording", true);
            m.put("startedAtMs", startedAtMs);
            m.put("stoppedAtMs", 0);
            m.put("distanceM", 0d);
        } catch (JSONException ignored) {}
        writeMeta(m);
        return status();
    }

    public synchronized void appendFix(Location loc, long wallMs) {
        if (loc == null) return;
        double lat = loc.getLatitude(), lon = loc.getLongitude();
        if (!Double.isFinite(lat) || !Double.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
        if (memoryPoints.size() >= MAX_POINTS) return;

        long t = loc.getTime() > 0 ? loc.getTime() : wallMs;
        JSONObject m = readMeta();
        double distM = m.optDouble("distanceM", 0d);

        JSONObject p = new JSONObject();
        try {
            p.put("lat", lat);
            p.put("lon", lon);
            p.put("ele", loc.hasAltitude() ? loc.getAltitude() : JSONObject.NULL);
            p.put("acc", loc.hasAccuracy() ? loc.getAccuracy() : JSONObject.NULL);
            p.put("speed", loc.hasSpeed() ? loc.getSpeed() : JSONObject.NULL);
            p.put("timeMs", t);
        } catch (JSONException ignored) {}

        if (!memoryPoints.isEmpty()) {
            JSONObject prevJson = memoryPoints.get(memoryPoints.size() - 1);
            double pLat = prevJson.optDouble("lat"), pLon = prevJson.optDouble("lon");
            long pT = prevJson.optLong("timeMs", t);
            long dt = t - pT;
            if (dt >= 0 && dt <= MAX_PAIR_GAP_MS && !(lat == pLat && lon == pLon)) {
                float[] out = new float[1];
                Location.distanceBetween(pLat, pLon, lat, lon, out);
                distM += out[0];
            }
        }

        memoryPoints.add(p);
        String line = p.toString() + "\n";
        try (FileOutputStream fos = new FileOutputStream(pointsFile, true)) {
            fos.write(line.getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) { return; }

        try { m.put("distanceM", distM); } catch (JSONException ignored) {}
        if (memoryPoints.size() % 5 == 0 || memoryPoints.size() <= 2) writeMeta(m);
    }

    public synchronized JSObject status() {
        ensureLoaded();
        JSONObject m = readMeta();
        JSObject out = new JSObject();
        boolean rec = m.optBoolean("recording", false);
        // 持久化距离兜底：最后一次写入与内存数有差异时以 meta 为准即可（停止时会落盘最终距离）
        double distM = m.optDouble("distanceM", 0d);
        out.put("ok", true);
        out.put("recording", rec);
        out.put("startedAtMs", m.optLong("startedAtMs", 0L));
        out.put("stoppedAtMs", m.optLong("stoppedAtMs", 0L));
        out.put("pointCount", memoryPoints.size());
        out.put("distanceM", Math.round(distM * 100.0) / 100.0);
        return out;
    }

    /** 结束会话（discard=true 时同时丢弃原始点文件），保留可读元数据直到下次 start */
    public synchronized JSObject stopSession(boolean discard, long stoppedAtMs) {
        ensureLoaded();
        if (discard) {
            memoryPoints.clear();
            if (pointsFile.exists()) pointsFile.delete();
        } else {
            // 停止前重算并落盘精确累计距离（避免最后不足 5 点未写 meta 的零头）
            JSONObject m = readMeta();
            try { m.put("recording", false); m.put("stoppedAtMs", stoppedAtMs); m.put("distanceM", computeExactDistance()); } catch (JSONException ignored) {}
            writeMeta(m);
            return status();
        }
        JSONObject m = readMeta();
        try { m.put("recording", false); m.put("stoppedAtMs", stoppedAtMs); m.put("distanceM", 0d); } catch (JSONException ignored) {}
        writeMeta(m);
        return status();
    }

    private double computeExactDistance() {
        double sum = 0d;
        for (int i = 1; i < memoryPoints.size(); i++) {
            JSONObject a = memoryPoints.get(i - 1), b = memoryPoints.get(i);
            long dt = b.optLong("timeMs") - a.optLong("timeMs");
            if (dt < 0 || dt > MAX_PAIR_GAP_MS) continue;
            double la1 = a.optDouble("lat"), lo1 = a.optDouble("lon"), la2 = b.optDouble("lat"), lo2 = b.optDouble("lon");
            if (la1 == la2 && lo1 == lo2) continue;
            float[] out = new float[1];
            Location.distanceBetween(la1, lo1, la2, lo2, out);
            sum += out[0];
        }
        return sum;
    }

    public synchronized JSArray readPoints() {
        ensureLoaded();
        JSArray arr = new JSArray();
        for (JSONObject p : memoryPoints) arr.put(p);
        return arr;
    }
}
