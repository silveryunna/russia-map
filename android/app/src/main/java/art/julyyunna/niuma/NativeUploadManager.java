package art.julyyunna.niuma;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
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
 * 原生选图预处理 + 后台持久上传队列（批次一等公民对齐版，与 PhotoUploadManager / src/domain/photo/upload-batch.js 契约一致）：
 *  - 入队同步建骨架、同步返回全量成员：enqueueUrisBatchSync 立即为每个 Uri 生成固定 taskId（= clientId = 未来服务端 photo.id）
 *    并落盘 status='preparing' 的 task.json（带 batchId 与参数快照），立即把全量成员清单返回给 JS——JS 不再靠 2.5s 轮询猜 id；
 *    压缩与 EXIF 在 prepPool 后台异步完成，成功后 status → 'pending'（view.jpg 就位才可被上传循环拉取）；
 *  - 原生 BitmapFactory 两段解码（防大图 OOM，支持 HEIC）→ view 2560 JPEG 0.88、thumb 480 JPEG 0.85；可选保留原图；
 *  - 单线程后台上传队列：切页面/锁屏继续传，App 重启后 pending/uploading 恢复重传、preparing 重新压缩；clientId 幂等防重；
 *  - 上传 2xx 成功不再删除目录失忆：删除本地图片文件释放空间，保留 task.json 为 status='done' 凭据并记录 serverPhotoId 与 doneAt
 *    （默认保留 7 天，可手动 clearDoneUploads 清理），前端随时可按 batchId 查到 100% 精确的本批成员与完成状态；
 *  - 失败重试智能分流：view.jpg 还在的仅网络/服务端失败直接重新排队 pending；缺 view.jpg 但有 sourceUri 的重新走原图预处理。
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

    /** 冷启动恢复：uploading→pending；preparing 重新提交预处理；清理到期 done 凭据；唤醒上传循环 */
    public void resumePendingOnBoot() {
        worker.execute(() -> {
            pruneExpiredDone(UploadBatchPolicy.DONE_RETENTION_MS);
            File[] dirs = rootDir.listFiles(File::isDirectory);
            List<File> prepAgain = new ArrayList<>();
            if (dirs != null) {
                for (File d : dirs) {
                    File meta = new File(d, "task.json");
                    if (!meta.isFile()) continue;
                    try {
                        JSONObject j = readJson(meta);
                        String st = j.optString("status");
                        if ("uploading".equals(st)) {
                            j.put("status", "pending");
                            writeJsonAtomic(meta, j);
                        } else if ("preparing".equals(st)) {
                            String src = j.optString("sourceUri", "");
                            if (!src.isEmpty()) prepAgain.add(d);
                        }
                    } catch (Exception ignored) { }
                }
            }
            for (final File d : prepAgain) {
                submitReprepare(d);
            }
            startWorkerIfNeeded();
            notifyChange();
        });
    }

    /**
     * 同步骨架入队（在调用线程只写 task.json 小文件，不做 Bitmap 解码，毫秒级完成）：
     * 立即为每个 uri 分配固定 clientId/taskId、batchId 与参数快照并落盘 preparing 任务，随后后台异步压缩。
     * 返回 JSONArray：每项 { id, clientId, label, batchId, status, createdAt } —— 前端在选图返回瞬间即拿到确定的本批完整名单。
     */
    public JSONArray enqueueUrisBatchSync(List<Uri> uris, JSONObject opts) {
        JSONArray out = new JSONArray();
        if (uris == null || uris.isEmpty()) return out;
        final JSONObject o = opts != null ? opts : new JSONObject();
        final String batchId = o.optString("batchId", "");
        final List<File> createdDirs = new ArrayList<>();

        for (Uri uri : uris) {
            if (uri == null) continue;
            try {
                String taskId = UUID.randomUUID().toString();
                File dir = new File(rootDir, taskId);
                if (!dir.mkdirs() && !dir.isDirectory()) continue;
                long nowMs = System.currentTimeMillis();
                String label = queryDisplayName(uri);
                if (label == null || label.isEmpty()) label = "照片 " + taskId.substring(0, 8);

                JSONObject meta = new JSONObject();
                meta.put("clientId", taskId);
                meta.put("batchId", batchId);
                meta.put("sourceUri", uri.toString());
                meta.put("visibility", o.optString("visibility", "private"));
                meta.put("placeId", o.optString("placeId", ""));
                meta.put("albumId", o.optString("albumId", ""));
                meta.put("note", o.optString("note", ""));
                meta.put("isFavorite", o.optBoolean("isFavorite", false) ? "1" : "0");
                meta.put("keepOriginal", o.optBoolean("keepOriginal", false));
                meta.put("origFile", "");
                meta.put("label", label);
                meta.put("status", "preparing");
                meta.put("attempts", 0);
                meta.put("error", "");
                meta.put("nextRetryAt", 0L);
                meta.put("createdAt", nowMs);
                writeJsonAtomic(new File(dir, "task.json"), meta);
                createdDirs.add(dir);

                JSONObject item = new JSONObject();
                item.put("id", taskId);
                item.put("clientId", taskId);
                item.put("batchId", batchId);
                item.put("label", label);
                item.put("status", "preparing");
                item.put("createdAt", nowMs);
                out.put(item);
            } catch (Exception ignored) { }
        }

        notifyChange();
        for (final File dir : createdDirs) {
            prepPool.execute(() -> prepareExistingOne(dir));
        }
        return out;
    }

    private void submitReprepare(final File dir) {
        prepPool.execute(() -> prepareExistingOne(dir));
    }

    private String queryDisplayName(Uri uri) {
        Cursor c = null;
        try {
            ContentResolver cr = appCtx.getContentResolver();
            c = cr.query(uri, new String[]{ OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return c.getString(idx);
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) try { c.close(); } catch (Exception ignored) { }
        }
        return "";
    }

    private static String eSafe(Exception e) { return e.getMessage() == null ? "读取或解码失败" : e.getMessage(); }

    /** 后台预处理：读取 sourceUri 原图 → EXIF → 压缩 view/thumb/orig → 更新原 task.json（同一 clientId）为 pending 并唤醒上传 */
    private void prepareExistingOne(File dir) {
        File metaFile = new File(dir, "task.json");
        JSONObject meta = readJsonSafe(metaFile);
        if (meta == null || !"preparing".equals(meta.optString("status"))) return;
        final String srcStr = meta.optString("sourceUri", "");
        if (srcStr.isEmpty()) {
            markPrepareFailed(dir, "缺少原图来源（sourceUri）");
            return;
        }
        try {
            Uri uri = Uri.parse(srcStr);
            ContentResolver cr = appCtx.getContentResolver();
            byte[] raw;
            try (InputStream in = cr.openInputStream(uri)) {
                if (in == null) throw new IOException("无法打开所选图片");
                raw = AppRuntime.readAll(in, 60L * 1024 * 1024);
            }
            if (raw.length < 24) throw new IOException("图片内容为空或过小");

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
            if (meta.optBoolean("keepOriginal", false)) {
                if (AppRuntime.isSupportedImageBytes(raw)) {
                    origBytes = raw;
                    origName = mimeExt(AppRuntime.sniffImageMime(raw));
                } else {
                    byte[] oj = encodeScaledJpeg(raw, 4096, 92);
                    if (oj != null) { origBytes = oj; origName = "orig.jpg"; }
                }
            }

            // 压缩耗时较长：写大图前确认任务目录未被用户取消，防止已取消任务复活
            if (!metaFile.isFile()) return;
            writeFileAtomic(new File(dir, "view.jpg"), viewBytes);
            writeFileAtomic(new File(dir, "thumb.jpg"), thumbBytes);
            if (origBytes != null && origName != null) writeFileAtomic(new File(dir, origName), origBytes);

            JSONObject cur = readJsonSafe(metaFile);
            if (cur == null || !"preparing".equals(cur.optString("status"))) {
                // 压缩期间已被取消/移除：清理刚写入的图片文件，不复活任务
                deleteQuietly(new File(dir, "view.jpg"));
                deleteQuietly(new File(dir, "thumb.jpg"));
                if (origName != null) deleteQuietly(new File(dir, origName));
                return;
            }
            if (latlon != null && latlon.length == 2) { cur.put("lat", latlon[0]); cur.put("lon", latlon[1]); }
            if (takenMs != null) cur.put("takenAtMs", takenMs);
            cur.put("origFile", origName != null && origBytes != null ? origName : "");
            cur.put("status", "pending");
            cur.put("error", "");
            cur.put("nextRetryAt", 0L);
            writeJsonAtomic(metaFile, cur);
            notifyChange();
            startWorkerIfNeeded();
        } catch (Exception e) {
            markPrepareFailed(dir, eSafe(e));
        }
    }

    private void markPrepareFailed(File dir, String reason) {
        File metaFile = new File(dir, "task.json");
        JSONObject m = readJsonSafe(metaFile);
        if (m == null) return;
        try {
            m.put("status", "failed");
            m.put("error", reason);
            writeJsonAtomic(metaFile, m);
            notifyChange();
        } catch (Exception ignored) { }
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

    private static void deleteQuietly(File f) {
        try { if (f != null && f.exists() && f.isFile()) f.delete(); } catch (Exception ignored) { }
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
                if (token.isEmpty()) { halt = true; break; }

                for (File dir : due) {
                    File metaFile = new File(dir, "task.json");
                    if (!metaFile.isFile()) continue;
                    JSONObject meta = readJsonSafe(metaFile);
                    if (meta == null) { ZipBundleVerifier.deleteRecursive(dir); continue; }
                    if (!"pending".equals(meta.optString("status"))) continue;
                    // view.jpg 缺失保护（正常流程不会走到，重试已做预处理分流）
                    if (!new File(dir, "view.jpg").isFile()) {
                        markPrepareFailed(dir, "压缩图缺失，请重试以重新处理原图");
                        continue;
                    }

                    meta.put("status", "uploading");
                    writeJsonAtomic(metaFile, meta);
                    notifyChange();

                    int httpCode = uploadOne(dir, meta, token);
                    if (!metaFile.isFile()) continue; // 上传途中被用户取消删目录

                    if (httpCode >= 200 && httpCode < 300 && !meta.optBoolean("__respHasError", false)) {
                        // 保留 done 凭据目录（task.json）而不是删目录失忆：删大图释放空间，记录 serverPhotoId 供前端确定性对账
                        String clientId = meta.optString("clientId", dir.getName());
                        String serverId = meta.optString("serverPhotoId", "");
                        if (serverId.isEmpty()) serverId = clientId;
                        deleteQuietly(new File(dir, "view.jpg"));
                        deleteQuietly(new File(dir, "thumb.jpg"));
                        String of = meta.optString("origFile", "");
                        if (!of.isEmpty()) deleteQuietly(new File(dir, of));
                        meta.put("serverPhotoId", serverId);
                        meta.put("status", "done");
                        meta.put("doneAt", System.currentTimeMillis());
                        meta.put("error", "");
                        writeJsonAtomic(metaFile, meta);
                        sessionDone++;
                        notifyChange();
                        continue;
                    }

                    if (!metaFile.isFile()) continue;
                    JSONObject m2 = meta; // 直接复用 meta：uploadOne 已把服务端具体 error 与 __respHasError 写入它，重读会丢服务端错误原因
                    int code = (httpCode >= 200 && httpCode < 300) ? 502 : httpCode;
                    if (code == 401 || code == 403) {
                        m2.put("status", "failed");
                        m2.put("error", "登录已失效或没有上传权限，请重新登录后点「重试失败」");
                        writeJsonAtomic(metaFile, m2);
                        notifyChange();
                        if (code == 401) { halt = true; break drainPass; }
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

    /** 返回 HTTP 状态码；解析响应体 error 与 photo.id（写入 meta.serverPhotoId） */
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
                        JSONObject p = r.optJSONObject("photo");
                        if (p != null && !p.optString("id", "").isEmpty()) meta.put("serverPhotoId", p.optString("id"));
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

    /** 队列快照：包含 done 凭据与 serverPhotoId/batchId；batchIdFilter 非空时 items 只含该批次，count/pending/failed/done 统计口径见字段 */
    public JSONObject statusJson() { return statusJson(""); }

    public JSONObject statusJson(String batchIdFilter) {
        JSONObject out = new JSONObject();
        try {
            JSONArray arr = new JSONArray();
            List<File> dirs = listTaskDirs(null);
            int inflight = 0, failed = 0, doneCount = 0;
            for (File d : dirs) {
                JSONObject m = readJsonSafe(new File(d, "task.json"));
                if (m == null) continue;
                String st = m.optString("status", "pending");
                if ("failed".equals(st)) failed++;
                else if ("done".equals(st)) doneCount++;
                else inflight++; // preparing / pending / uploading

                if (!UploadBatchPolicy.matchesBatch(m.optString("batchId", ""), batchIdFilter)) continue;
                JSONObject item = new JSONObject();
                item.put("id", d.getName());
                item.put("clientId", m.optString("clientId", d.getName()));
                item.put("batchId", m.optString("batchId", ""));
                item.put("label", m.optString("label", "照片"));
                item.put("status", st);
                item.put("attempts", m.optInt("attempts", 0));
                item.put("error", m.optString("error", ""));
                item.put("createdAt", m.optLong("createdAt", 0));
                item.put("placeId", m.optString("placeId", ""));
                item.put("albumId", m.optString("albumId", ""));
                if (m.has("serverPhotoId")) item.put("serverPhotoId", m.optString("serverPhotoId"));
                if (m.has("doneAt")) item.put("doneAt", m.optLong("doneAt"));
                arr.put(item);
            }
            out.put("ok", true);
            out.put("items", arr);
            out.put("count", arr.length());
            out.put("pending", inflight); // 未完成（preparing/pending/uploading）任务数
            out.put("failed", failed);
            out.put("done", doneCount);
            out.put("sessionDone", sessionDone);
            out.put("hasToken", !AppRuntime.getToken().isEmpty());
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", e.getMessage()); } catch (Exception ignored) { }
        }
        return out;
    }

    public boolean retryTask(String id) {
        if (id == null || !id.matches("[A-Za-z0-9_-]{1,64}")) return false;
        File dir = new File(rootDir, id);
        File metaFile = new File(dir, "task.json");
        JSONObject m = readJsonSafe(metaFile);
        if (m == null || "done".equals(m.optString("status"))) return false;
        return requeueOne(dir, metaFile, m);
    }

    private boolean requeueOne(File dir, File metaFile, JSONObject m) {
        try {
            boolean hasView = new File(dir, "view.jpg").isFile();
            String src = m.optString("sourceUri", "");
            m.put("attempts", 0);
            m.put("error", "");
            m.put("nextRetryAt", 0L);
            if (UploadBatchPolicy.isRetryRecompressNeeded(hasView, src)) {
                m.put("status", "preparing");
                writeJsonAtomic(metaFile, m);
                notifyChange();
                submitReprepare(dir);
            } else if (hasView) {
                m.put("status", "pending");
                writeJsonAtomic(metaFile, m);
                startWorkerIfNeeded();
                notifyChange();
            } else {
                return false; // 既无压缩图又无原图来源，不可重试（只能移除）
            }
            return true;
        } catch (Exception e) { return false; }
    }

    public int retryAllFailed() {
        int n = 0;
        for (File d : listTaskDirs("failed")) {
            File metaFile = new File(d, "task.json");
            JSONObject m = readJsonSafe(metaFile);
            if (m == null) continue;
            if (requeueOne(d, metaFile, m)) n++;
        }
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

    private void pruneExpiredDone(long ttlMs) {
        long now = System.currentTimeMillis();
        for (File d : listTaskDirs("done")) {
            JSONObject m = readJsonSafe(new File(d, "task.json"));
            if (m == null) { ZipBundleVerifier.deleteRecursive(d); continue; }
            long anchor = m.optLong("doneAt", m.optLong("createdAt", 0));
            if (UploadBatchPolicy.shouldPruneDone("done", anchor, now, ttlMs)) ZipBundleVerifier.deleteRecursive(d);
        }
    }

    public int clearDoneUploads() {
        int n = 0;
        for (File d : listTaskDirs("done")) {
            ZipBundleVerifier.deleteRecursive(d);
            if (!d.exists()) n++;
        }
        notifyChange();
        return n;
    }
}
