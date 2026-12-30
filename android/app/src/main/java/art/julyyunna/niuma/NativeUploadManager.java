package art.julyyunna.niuma;

import android.content.ContentResolver;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 原生选图预处理 + 后台持久上传队列（不依赖 WebView Canvas 压缩或页面存活）：
 *  - 系统相册选出 Uri（支持 HEIC 原文件）：原生 BitmapFactory 两段解码（inJustDecodeBounds + inSampleSize 防 48MP 大图 OOM，
 *    Android 原生直接解码 HEIC）→ view 最长边 2560 JPEG 0.88、thumb 480 JPEG 0.85；可选保留原图（原图为 JPEG/PNG/WebP 直接存原字节，HEIC 原图转高质 JPEG）；
 *  - EXIF 读取 GPS 经纬度与拍摄时间（android.media.ExifInterface，API 24+，低版本安全跳过）；
 *  - 任务文件原子落盘到 filesDir/native-uploads/<id>/（view.jpg/thumb.jpg/orig.ext/task.json 最后落盘标志任务完整）；
 *  - 单线程 ScheduledExecutorService 后台上传队列：切页面、锁屏（App 进程存活）继续传，App 被杀后下次启动自动恢复队列；
 *    clientId 用任务 UUID 幂等（重试/重复点击不会产生重复照片）；401 停止本轮避免无效轰炸，网络/5xx 退避自动重试，429 退避稍后重试；
 *    所有进度变化通过监听器回调（NativeShell.notifyListeners("nativeUploadChanged", ...)）通知前端。
 */
public final class NativeUploadManager {
    public interface ChangeListener { void onQueueChanged(); }

    private static volatile NativeUploadManager instance;
    private final Context appCtx;
    private final File rootDir;
    private final ScheduledExecutorService worker = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "niuma-upload-queue-worker");
        t.setDaemon(true);
        return t;
    });
    private final java.util.concurrent.ExecutorService prepPool = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "niuma-upload-prep");
        t.setDaemon(true);
        return t;
    });
    private final List<ChangeListener> listeners = new CopyOnWriteArrayList<>();
    private boolean running = false;
    private int sessionDone = 0;

    private NativeUploadManager() {
        appCtx = AppRuntime.context();
        rootDir = new File(appCtx.getFilesDir(), "native-uploads");
        if (!rootDir.isDirectory()) rootDir.mkdirs();
    }

    public static synchronized NativeUploadManager get() {
        if (instance == null) instance = new NativeUploadManager();
        return instance;
    }

    public void addListener(ChangeListener l) { if (l != null && !listeners.contains(l)) listeners.add(l); }

    private void notifyChange() {
        for (ChangeListener l : listeners) {
            try { l.onQueueChanged(); } catch (Exception ignored) { }
        }
    }

    /** 冷启动恢复未完成任务（pending/uploading 未完成态一律重置为 pending 排队重传，幂等 clientId 防重） */
    public void resumePendingOnBoot() {
        worker.execute(() -> {
            File[] dirs = rootDir.listFiles(File::isDirectory);
            if (dirs == null) return;
            for (File d : dirs) {
                File meta = new File(d, "task.json");
                if (!meta.isFile()) continue;
                try {
                    JSONObject j = readJson(meta);
                    if ("uploading".equals(j.optString("status"))) {
                        j.put("status", "pending");
                        writeJsonAtomic(meta, j);
                    }
                } catch (Exception ignored) { }
            }
            startWorkerIfNeeded();
        });
    }

    public void enqueueFromUrisAsync(final List<Uri> uris, final JSONObject opts) {
        if (uris == null || uris.isEmpty()) return;
        prepPool.execute(() -> {
            int added = 0;
            for (Uri uri : uris) {
                try {
                    prepareOne(uri, opts);
                    added++;
                } catch (Exception ignored) {
                    // 单个坏文件不阻塞其余文件；记录一个失败态任务便于用户看见并重试/删除
                    try { writeFailedPlaceholder(uri, opts, String.valueOf(eSafe(ignored))); } catch (Exception ignored2) { }
                }
            }
            if (added > 0) startWorkerIfNeeded();
            notifyChange();
        });
    }

    private static String eSafe(Exception e) { return e.getMessage() == null ? "读取或解码失败" : e.getMessage(); }

    private void prepareOne(Uri uri, JSONObject opts) throws Exception {
        ContentResolver cr = appCtx.getContentResolver();
        byte[] raw;
        try (InputStream in = cr.openInputStream(uri)) {
            if (in == null) throw new IOException("无法打开所选图片");
            raw = AppRuntime.readAll(in, 60L * 1024 * 1024);
        }
        if (raw.length < 24) throw new IOException("图片内容为空或过小");

        // EXIF GPS 与拍摄时间（框架 ExifInterface，API 24+）
        double[] latlon = null;
        Long takenMs = null;
        if (Build.VERSION.SDK_INT >= 24) {
            try (InputStream ein = cr.openInputStream(uri)) {
                if (ein != null) {
                    ExifInterface exif = new ExifInterface(ein);
                    float[] ll = new float[2];
                    if (exif.getLatLong(ll)) latlon = new double[]{ (double) ll[0], (double) ll[1] };
                    String dt = exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL);
                    if (dt == null) dt = exif.getAttribute(ExifInterface.TAG_DATETIME);
                    if (dt != null) {
                        try {
                            SimpleDateFormat sdf = new SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US);
                            sdf.setLenient(false);
                            Date d = sdf.parse(dt);
                            if (d != null) takenMs = d.getTime();
                        } catch (Exception ignored) { }
                    }
                }
            } catch (Exception ignored) { }
        }

        // 两段解码 + 缩略图
        byte[] viewBytes = encodeScaledJpeg(raw, 2560, 88);
        Bitmap viewBmp = decodeScaledBitmap(raw, 2560);
        byte[] thumbBytes = null;
        if (viewBmp != null) {
            Bitmap thumbBmp = scaleDown(viewBmp, 480);
            thumbBytes = compressJpeg(thumbBmp, 85);
            if (thumbBmp != viewBmp) thumbBmp.recycle();
            viewBmp.recycle();
        }
        if (thumbBytes == null) thumbBytes = encodeScaledJpeg(raw, 480, 85);
        if (viewBytes == null || thumbBytes == null) throw new IOException("图片解码失败（格式不支持或文件损坏）");

        byte[] origBytes = null;
        String origName = null;
        if (opts.optBoolean("keepOriginal", false)) {
            if (AppRuntime.isSupportedImageBytes(raw)) {
                origBytes = raw;
                origName = mimeExt(AppRuntime.sniffImageMime(raw));
            } else {
                // HEIC 等格式勾选保留原图时，输出全分辨率（上限 4096 防超大内存）高质量 JPEG
                byte[] oj = encodeScaledJpeg(raw, 4096, 92);
                if (oj != null) { origBytes = oj; origName = "orig.jpg"; }
            }
        }

        String taskId = UUID.randomUUID().toString();
        File dir = new File(rootDir, taskId);
        if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("无法创建上传任务目录");

        writeFileAtomic(new File(dir, "view.jpg"), viewBytes);
        writeFileAtomic(new File(dir, "thumb.jpg"), thumbBytes);
        if (origBytes != null && origName != null) writeFileAtomic(new File(dir, origName), origBytes);

        JSONObject meta = new JSONObject();
        meta.put("clientId", taskId);
        meta.put("visibility", opts.optString("visibility", "private"));
        meta.put("placeId", opts.optString("placeId", ""));
        meta.put("albumId", opts.optString("albumId", ""));
        meta.put("note", opts.optString("note", ""));
        meta.put("isFavorite", opts.optBoolean("isFavorite", false) ? "1" : "0");
        meta.put("keepOriginal", opts.optBoolean("keepOriginal", false));
        if (latlon != null && latlon.length == 2) { meta.put("lat", latlon[0]); meta.put("lon", latlon[1]); }
        if (takenMs != null) meta.put("takenAtMs", takenMs);
        meta.put("origFile", origName != null && origBytes != null ? origName : "");
        meta.put("label", "照片 " + (taskId.substring(0, 8)));
        meta.put("status", "pending");
        meta.put("attempts", 0);
        meta.put("error", "");
        meta.put("nextRetryAt", 0L);
        meta.put("createdAt", System.currentTimeMillis());
        writeJsonAtomic(new File(dir, "task.json"), meta);
        notifyChange();
    }

    private void writeFailedPlaceholder(Uri uri, JSONObject opts, String reason) throws Exception {
        String taskId = UUID.randomUUID().toString();
        File dir = new File(rootDir, taskId);
        dir.mkdirs();
        JSONObject meta = new JSONObject();
        meta.put("clientId", taskId);
        meta.put("label", "读取失败的图片");
        meta.put("status", "failed");
        meta.put("error", reason);
        meta.put("attempts", 0);
        meta.put("createdAt", System.currentTimeMillis());
        meta.put("origFile", "");
        writeJsonAtomic(new File(dir, "task.json"), meta);
    }

    private static String mimeExt(String mime) {
        if ("image/png".equals(mime)) return "orig.png";
        if ("image/webp".equals(mime)) return "orig.webp";
        return "orig.jpg";
    }

    private static Bitmap decodeScaledBitmap(byte[] raw, int maxDim) {
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(raw, 0, raw.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
        int sample = 1;
        while (bounds.outWidth / (sample * 2) >= maxDim && bounds.outHeight / (sample * 2) >= maxDim) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap bmp = BitmapFactory.decodeByteArray(raw, 0, raw.length, opts);
        if (bmp == null) return null;
        Bitmap scaled = scaleDown(bmp, maxDim);
        if (scaled != bmp) bmp.recycle();
        return scaled;
    }

    private static Bitmap scaleDown(Bitmap src, int maxDim) {
        int w = src.getWidth(), h = src.getHeight();
        int longSide = Math.max(w, h);
        if (longSide <= maxDim) return src;
        float ratio = (float) maxDim / (float) longSide;
        int nw = Math.max(1, Math.round(w * ratio));
        int nh = Math.max(1, Math.round(h * ratio));
        return Bitmap.createScaledBitmap(src, nw, nh, true);
    }

    private static byte[] encodeScaledJpeg(byte[] raw, int maxDim, int quality) {
        Bitmap bmp = decodeScaledBitmap(raw, maxDim);
        if (bmp == null) return null;
        try { return compressJpeg(bmp, quality); } finally { bmp.recycle(); }
    }

    private static byte[] compressJpeg(Bitmap bmp, int quality) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, out);
        return out.toByteArray();
    }

    private static void writeFileAtomic(File target, byte[] data) throws IOException {
        File tmp = new File(target.getParentFile(), target.getName() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(data);
            fos.flush();
            fos.getFD().sync();
        }
        if (target.exists()) target.delete();
        if (!tmp.renameTo(target)) throw new IOException("原子写入文件失败：" + target.getName());
    }

    private static void writeJsonAtomic(File target, JSONObject json) throws IOException {
        writeFileAtomic(target, json.toString().getBytes(StandardCharsets.UTF_8));
    }

    private static JSONObject readJson(File f) throws Exception {
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] b = AppRuntime.readAll(in, 2L * 1024 * 1024);
            return new JSONObject(new String(b, StandardCharsets.UTF_8));
        }
    }

    private synchronized void startWorkerIfNeeded() {
        if (running) return;
        running = true;
        worker.execute(this::drainLoop);
    }

    private List<File> listDuePending() {
        long now = System.currentTimeMillis();
        List<File> all = listTaskDirs("pending");
        List<File> due = new ArrayList<>();
        for (File d : all) {
            JSONObject m = readJsonSafe(new File(d, "task.json"));
            if (m != null && m.optLong("nextRetryAt", 0) <= now) due.add(d);
        }
        return due;
    }

    private long earliestFutureRetryAt() {
        long minAt = Long.MAX_VALUE;
        for (File d : listTaskDirs("pending")) {
            JSONObject m = readJsonSafe(new File(d, "task.json"));
            if (m != null) minAt = Math.min(minAt, m.optLong("nextRetryAt", 0));
        }
        return minAt == Long.MAX_VALUE ? -1 : minAt;
    }

    private void drainLoop() {
        boolean halt = false;
        try {
            drainPass: while (true) {
                List<File> due = listDuePending();
                if (due.isEmpty()) break;

                String token = AppRuntime.getToken();
                if (token.isEmpty()) { halt = true; break; } // 未登录：保留本地队列，等登录/手动重试唤醒

                for (File dir : due) {
                    File metaFile = new File(dir, "task.json");
                    if (!metaFile.isFile()) continue;
                    JSONObject meta = readJsonSafe(metaFile);
                    if (meta == null) { ZipBundleVerifier.deleteRecursive(dir); continue; }
                    if (!"pending".equals(meta.optString("status"))) continue;

                    meta.put("status", "uploading");
                    writeJsonAtomic(metaFile, meta);
                    notifyChange();

                    int httpCode = uploadOne(dir, meta, token);
                    if (httpCode >= 200 && httpCode < 300 && !meta.optBoolean("__respHasError", false)) {
                        ZipBundleVerifier.deleteRecursive(dir);
                        sessionDone++;
                        notifyChange();
                        continue;
                    }

                    JSONObject m2 = readJsonSafe(metaFile);
                    if (m2 == null) continue;
                    int code = (httpCode >= 200 && httpCode < 300) ? 502 : httpCode;
                    if (code == 401 || code == 403) {
                        m2.put("status", "failed");
                        m2.put("error", "登录已失效或没有上传权限，请重新登录后点「重试失败」");
                        writeJsonAtomic(metaFile, m2);
                        notifyChange();
                        if (code == 401) { halt = true; break drainPass; } // 401 全队列过不去：停止本轮，不调度定时唤醒
                        continue;
                    }
                    int attempts = m2.optInt("attempts", 0) + 1;
                    m2.put("attempts", attempts);
                    String errMsg = m2.optString("error", "");
                    m2.put("error", errMsg.isEmpty() ? ("网络连接失败或服务器繁忙（HTTP " + code + "）") : errMsg);
                    long delayMs;
                    if (code == 429) {
                        delayMs = 30_000L;
                        m2.put("error", "触发每分钟上传限流，稍后自动重试");
                    } else if (attempts >= 5) {
                        m2.put("status", "failed");
                        writeJsonAtomic(metaFile, m2);
                        notifyChange();
                        continue;
                    } else {
                        delayMs = Math.min(60L, 5L * attempts) * 1000L;
                    }
                    m2.put("nextRetryAt", System.currentTimeMillis() + delayMs);
                    writeJsonAtomic(metaFile, m2);
                    notifyChange();
                }
            }
        } catch (Exception ignored) {
        } finally {
            long nextAt = earliestFutureRetryAt();
            if (halt || nextAt < 0) {
                synchronized (NativeUploadManager.this) {
                    running = false;
                    if (!halt && !listDuePending().isEmpty() && !AppRuntime.getToken().isEmpty()) startWorkerIfNeeded();
                }
            } else {
                long delay = Math.max(200L, nextAt - System.currentTimeMillis());
                worker.schedule(this::drainLoop, delay, TimeUnit.MILLISECONDS);
            }
        }
    }

    private JSONObject readJsonSafe(File f) {
        try { return readJson(f); } catch (Exception e) { return null; }
    }

    private List<File> listTaskDirs(String onlyStatus) {
        File[] dirs = rootDir.listFiles(File::isDirectory);
        List<File> out = new ArrayList<>();
        if (dirs != null) {
            for (File d : dirs) {
                File m = new File(d, "task.json");
                if (!m.isFile()) continue;
                if (onlyStatus != null) {
                    JSONObject j = readJsonSafe(m);
                    if (j == null || !onlyStatus.equals(j.optString("status"))) continue;
                }
                out.add(d);
            }
        }
        out.sort((a, b) -> {
            JSONObject ja = readJsonSafe(new File(a, "task.json"));
            JSONObject jb = readJsonSafe(new File(b, "task.json"));
            long ta = ja != null ? ja.optLong("createdAt", 0) : 0;
            long tb = jb != null ? jb.optLong("createdAt", 0) : 0;
            return Long.compare(ta, tb);
        });
        return out;
    }

    /** 返回 HTTP 状态码；解析响应体若含 error 字段把 meta.__respHasError 置 true */
    private int uploadOne(File dir, JSONObject meta, String token) {
        HttpURLConnection conn = null;
        try {
            String boundary = "----NiumaPhotoBoundary" + UUID.randomUUID().toString().replace("-", "");
            List<MultipartBuilder.Field> fields = new ArrayList<>();
            fields.add(new MultipartBuilder.Field("clientId", meta.optString("clientId")));
            fields.add(new MultipartBuilder.Field("visibility", meta.optString("visibility", "private")));
            fields.add(new MultipartBuilder.Field("isFavorite", meta.optString("isFavorite", "0")));
            fields.add(new MultipartBuilder.Field("showGpsPublic", "0"));
            if (!meta.optString("placeId", "").isEmpty()) fields.add(new MultipartBuilder.Field("placeId", meta.optString("placeId")));
            if (!meta.optString("albumId", "").isEmpty()) fields.add(new MultipartBuilder.Field("albumId", meta.optString("albumId")));
            if (!meta.optString("note", "").isEmpty()) fields.add(new MultipartBuilder.Field("note", meta.optString("note")));
            if (meta.has("lat") && !meta.isNull("lat")) fields.add(new MultipartBuilder.Field("lat", String.valueOf(meta.optDouble("lat"))));
            if (meta.has("lon") && !meta.isNull("lon")) fields.add(new MultipartBuilder.Field("lon", String.valueOf(meta.optDouble("lon"))));
            if (meta.has("takenAtMs") && !meta.isNull("takenAtMs")) fields.add(new MultipartBuilder.Field("takenAtMs", String.valueOf(meta.optLong("takenAtMs"))));

            List<MultipartBuilder.FilePart> files = new ArrayList<>();
            files.add(new MultipartBuilder.FilePart("view", "view.jpg", "image/jpeg", readBytes(new File(dir, "view.jpg"))));
            File thumb = new File(dir, "thumb.jpg");
            if (thumb.isFile()) files.add(new MultipartBuilder.FilePart("thumb", "thumb.jpg", "image/jpeg", readBytes(thumb)));
            String origFile = meta.optString("origFile", "");
            if (!origFile.isEmpty()) {
                File o = new File(dir, origFile);
                if (o.isFile() && origFile.matches("orig\\.(jpg|png|webp)")) {
                    files.add(new MultipartBuilder.FilePart("orig", origFile, AppRuntime.sniffImageMime(readBytes(o)), readBytes(o)));
                }
            }

            byte[] body = MultipartBuilder.build(boundary, fields, files);
            conn = AppRuntime.openConnection(AppRuntime.getServerOrigin() + "/api/v1/photos", "POST", null, 15000, 90000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", MultipartBuilder.contentType(boundary));
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setFixedLengthStreamingMode(body.length);
            conn.getOutputStream().write(body);
            conn.getOutputStream().flush();

            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String respText = "";
            try { if (in != null) respText = new String(AppRuntime.readAll(in, 1024 * 1024), StandardCharsets.UTF_8); } catch (Exception ignored) { }
            try {
                if (!respText.isEmpty()) {
                    JSONObject r = new JSONObject(respText);
                    String err = r.optString("error", "");
                    if (!err.isEmpty() || r.optBoolean("__err", false)) {
                        meta.put("__respHasError", true);
                        meta.put("error", err.isEmpty() ? "上传失败" : err);
                    } else {
                        meta.put("__respHasError", false);
                    }
                }
            } catch (Exception ignored) { }
            if (code < 200 || code >= 300) {
                try { meta.put("error", meta.optString("error").isEmpty() ? "上传失败（HTTP " + code + "）" : meta.optString("error")); } catch (Exception ignored) { }
            }
            return code;
        } catch (Exception e) {
            try { meta.put("error", e.getMessage() == null ? "网络连接失败" : e.getMessage()); } catch (Exception ignored) { }
            return 0;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static byte[] readBytes(File f) throws IOException {
        try (FileInputStream in = new FileInputStream(f)) {
            return AppRuntime.readAll(in, 60L * 1024 * 1024);
        }
    }

    public JSONObject statusJson() {
        JSONObject out = new JSONObject();
        try {
            JSONArray arr = new JSONArray();
            List<File> dirs = listTaskDirs(null);
            int pending = 0, failed = 0;
            for (File d : dirs) {
                JSONObject m = readJsonSafe(new File(d, "task.json"));
                if (m == null) continue;
                String st = m.optString("status", "pending");
                if ("failed".equals(st)) failed++; else pending++;
                JSONObject item = new JSONObject();
                item.put("id", d.getName());
                item.put("label", m.optString("label", "照片"));
                item.put("status", st);
                item.put("attempts", m.optInt("attempts", 0));
                item.put("error", m.optString("error", ""));
                item.put("createdAt", m.optLong("createdAt", 0));
                item.put("placeId", m.optString("placeId", ""));
                item.put("albumId", m.optString("albumId", ""));
                arr.put(item);
            }
            out.put("ok", true);
            out.put("items", arr);
            out.put("count", dirs.size());
            out.put("pending", pending);
            out.put("failed", failed);
            out.put("sessionDone", sessionDone);
            out.put("hasToken", !AppRuntime.getToken().isEmpty());
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", e.getMessage()); } catch (Exception ignored) { }
        }
        return out;
    }

    public boolean retryTask(String id) {
        if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) return false;
        File metaFile = new File(new File(rootDir, id), "task.json");
        JSONObject m = readJsonSafe(metaFile);
        if (m == null) return false;
        try {
            m.put("status", "pending"); m.put("attempts", 0); m.put("error", ""); m.put("nextRetryAt", 0);
            writeJsonAtomic(metaFile, m);
        } catch (Exception e) { return false; }
        startWorkerIfNeeded();
        notifyChange();
        return true;
    }

    public int retryAllFailed() {
        int n = 0;
        for (File d : listTaskDirs("failed")) {
            JSONObject m = readJsonSafe(new File(d, "task.json"));
            if (m == null) continue;
            try {
                m.put("status", "pending"); m.put("attempts", 0); m.put("error", ""); m.put("nextRetryAt", 0);
                writeJsonAtomic(new File(d, "task.json"), m);
                n++;
            } catch (Exception ignored) { }
        }
        startWorkerIfNeeded();
        notifyChange();
        return n;
    }

    public boolean cancelTask(String id) {
        if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) return false;
        File dir = new File(rootDir, id);
        ZipBundleVerifier.deleteRecursive(dir);
        notifyChange();
        return !dir.exists();
    }
}
