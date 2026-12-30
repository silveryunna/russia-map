package art.julyyunna.niuma;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.util.HashMap;
import java.util.Map;

/**
 * 原生照片离线磁盘缓存（用户分区隔离 + 首次联网拉流后永久离线可看 + 换号/登出自动切目录不串隐私）：
 *  - 目录：filesDir/photo-cache/<userKey>/<size>/<photoId>.img；
 *  - 服务端照片二进制按内容寻址不可变（PATCH 只改文字/可见性不改图），按 id+size 缓存不会拿到旧图；
 *  - 每次拦截未命中时带 Bearer token 向服务器请求（服务端仍实时鉴权，非本人私有图返回 401/403/404 绝不落盘缓存）；
 *  - 容量保护：全部用户缓存合计超过 maxBytes（默认 400MB）时按文件修改时间最老优先淘汰。
 */
public final class PhotoCacheManager {
    private static final long MAX_PHOTO_CACHE_BYTES = 400L * 1024 * 1024;
    private static volatile PhotoCacheManager instance;
    private final File rootDir;
    private final Object lock = new Object();

    private PhotoCacheManager() {
        rootDir = new File(AppRuntime.context().getFilesDir(), "photo-cache");
    }

    public static PhotoCacheManager get() {
        PhotoCacheManager m = instance;
        if (m == null) {
            synchronized (PhotoCacheManager.class) {
                m = instance;
                if (m == null) { m = new PhotoCacheManager(); instance = m; }
            }
        }
        return m;
    }

    private static boolean validId(String id) {
        return id != null && id.matches("[A-Za-z0-9_-]{1,64}");
    }

    private static String normSize(String size) {
        return "orig".equals(size) || "thumb".equals(size) ? size : "view";
    }

    public static final class Result {
        public final int status;
        public final byte[] bytes;
        public final String mime;
        public final boolean fromCache;
        Result(int status, byte[] bytes, String mime, boolean fromCache) {
            this.status = status; this.bytes = bytes; this.mime = mime; this.fromCache = fromCache;
        }
    }

    public Result fetchForUser(String userKey, String id, String size) {
        if (!validId(id)) return new Result(400, null, "text/plain", false);
        String sz = normSize(size);
        File dir = new File(new File(new File(rootDir, userKey), sz), ".");
        File f = new File(dir, id + ".img");
        synchronized (lock) {
            if (f.isFile() && f.length() > 24) {
                try {
                    byte[] data = AppRuntime.readAll(new java.io.FileInputStream(f), 30L * 1024 * 1024);
                    try { f.setLastModified(System.currentTimeMillis()); } catch (Exception ignored) { }
                    return new Result(200, data, AppRuntime.sniffImageMime(data), true);
                } catch (IOException ignored) { /* 缓存读坏则走网络重拉 */ }
            }
        }
        String token = AppRuntime.getToken();
        String origin = AppRuntime.getServerOrigin();
        String url = origin + "/api/v1/photos/" + id + "/image?size=" + sz;
        HttpURLConnection conn = null;
        try {
            Map<String, String> h = new HashMap<>();
            if (!token.isEmpty()) h.put("Authorization", "Bearer " + token);
            h.put("Accept", "image/avif,image/webp,image/png,image/jpeg,*/*");
            conn = AppRuntime.openConnection(url, "GET", h, 10000, 18000);
            int code = conn.getResponseCode();
            if (code != 200) return new Result(code, null, "text/plain", false);
            byte[] data = AppRuntime.readAll(conn.getInputStream(), 30L * 1024 * 1024);
            if (data.length < 24) return new Result(502, null, "text/plain", false);
            String mime = AppRuntime.sniffImageMime(data);
            synchronized (lock) {
                File check = new File(dir, id + ".img");
                if (!check.isFile()) {
                    dir.mkdirs();
                    File tmp = new File(dir, id + ".tmp-" + Thread.currentThread().getId());
                    try (FileOutputStream fos = new FileOutputStream(tmp)) {
                        fos.write(data);
                    }
                    if (tmp.length() == data.length) {
                        if (check.exists()) check.delete();
                        tmp.renameTo(check);
                    } else {
                        tmp.delete();
                    }
                    trimIfNeeded();
                }
            }
            return new Result(200, data, mime, false);
        } catch (Exception e) {
            return new Result(503, null, "text/plain", false);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void trimIfNeeded() {
        long total = dirSize(rootDir);
        if (total <= MAX_PHOTO_CACHE_BYTES) return;
        java.util.List<File> all = new java.util.ArrayList<>();
        collectFiles(rootDir, all);
        all.sort((a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (File f : all) {
            if (total <= MAX_PHOTO_CACHE_BYTES * 8 / 10) break;
            long len = f.length();
            if (f.delete()) total -= len;
        }
    }

    private static void collectFiles(File dir, java.util.List<File> out) {
        File[] kids = dir.listFiles();
        if (kids == null) return;
        for (File k : kids) {
            if (k.isDirectory()) collectFiles(k, out);
            else out.add(k);
        }
    }

    private static long dirSize(File dir) {
        if (dir == null || !dir.exists()) return 0;
        if (dir.isFile()) return dir.length();
        long s = 0;
        File[] kids = dir.listFiles();
        if (kids != null) for (File k : kids) s += dirSize(k);
        return s;
    }

    public long pruneOtherUsers(String keepUserKey) {
        long freed = 0;
        synchronized (lock) {
            File[] users = rootDir.listFiles();
            if (users != null) {
                for (File u : users) {
                    if (!u.isDirectory()) continue;
                    if (keepUserKey != null && keepUserKey.equals(u.getName())) continue;
                    long before = dirSize(u);
                    ZipBundleVerifier.deleteRecursive(u);
                    freed += before;
                }
            }
        }
        return freed;
    }

    public long getTotalBytes() { return dirSize(rootDir); }

    public int clearAll() {
        synchronized (lock) {
            int n = 0;
            File[] users = rootDir.listFiles();
            if (users != null) for (File u : users) { long before = dirSize(u); ZipBundleVerifier.deleteRecursive(u); if (!u.exists() || dirSize(u) == 0) n += (before > 0 ? 1 : 0); }
            return n;
        }
    }
}
