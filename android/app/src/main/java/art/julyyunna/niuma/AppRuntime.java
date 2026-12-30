package art.julyyunna.niuma;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

/** 原生壳全局运行时状态（Application 级单例信息，跨页面导航不丢）：鉴权 token、用户隔离键、API 服务器源与 HTTP 工具 */
public final class AppRuntime {
    private static final String PREFS = "niuma_runtime_v2";
    private static final String DEFAULT_ORIGIN = "https://julyyunna.art";
    private static volatile Context appContext;
    private static volatile String tokenCache = null;
    private static volatile String userIdCache = null;

    private AppRuntime() {}

    public static synchronized void init(Context ctx) {
        if (ctx != null && appContext == null) appContext = ctx.getApplicationContext();
    }

    public static Context context() {
        if (appContext == null) throw new IllegalStateException("AppRuntime 尚未初始化 Context");
        return appContext;
    }

    public static SharedPreferences prefs() {
        return context().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static String getToken() {
        String t = tokenCache;
        if (t == null) { t = prefs().getString("token", ""); tokenCache = t == null ? "" : t; }
        return t;
    }

    public static String getUserId() {
        String u = userIdCache;
        if (u == null) { u = prefs().getString("userId", ""); userIdCache = u == null ? "" : u; }
        return u;
    }

    public static void setAuthSession(String token, String userId) {
        String t = token == null ? "" : token.trim();
        String u = userId == null ? "" : userId.trim();
        tokenCache = t;
        userIdCache = u;
        prefs().edit().putString("token", t).putString("userId", u).apply();
    }

    /** 当前用户照片缓存隔离目录键（换号/登出后绝不串读他人私有照片缓存） */
    public static String userKey() {
        String u = getUserId();
        if (!u.isEmpty()) return "u_" + u.replaceAll("[^A-Za-z0-9_-]", "_");
        String t = getToken();
        if (!t.isEmpty()) return "t_" + Integer.toHexString(t.hashCode());
        return "guest";
    }

    public static String normalizeHttpsOrigin(String raw) {
        if (raw == null) return null;
        try {
            URL u = new URL(raw.trim());
            if (!"https".equalsIgnoreCase(u.getProtocol())) return null;
            if (u.getHost() == null || u.getHost().isEmpty() || u.getUserInfo() != null) return null;
            int port = u.getPort();
            String origin = "https://" + u.getHost() + (port > 0 ? ":" + port : "");
            String path = u.getPath() == null ? "" : u.getPath().replaceAll("/+$", "");
            return path.isEmpty() ? origin : (origin + path);
        } catch (Exception e) {
            return null;
        }
    }

    public static String getServerOrigin() {
        String saved = prefs().getString("serverOrigin", DEFAULT_ORIGIN);
        String n = normalizeHttpsOrigin(saved);
        return n != null ? n : DEFAULT_ORIGIN;
    }

    public static void setServerOrigin(String raw) throws Exception {
        String n = normalizeHttpsOrigin(raw);
        if (n == null) throw new Exception("服务器地址必须是合法的 https:// 地址");
        prefs().edit().putString("serverOrigin", n).apply();
    }

    public static HttpURLConnection openConnection(String urlStr, String method, Map<String, String> headers, int connectMs, int readMs) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod(method);
        conn.setConnectTimeout(connectMs);
        conn.setReadTimeout(readMs);
        conn.setUseCaches(false);
        conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 NiumaApp/2.0");
        conn.setRequestProperty("Accept", "*/*");
        if (headers != null) {
            for (Map.Entry<String, String> e : headers.entrySet()) {
                if (e.getKey() != null && e.getValue() != null) conn.setRequestProperty(e.getKey(), e.getValue());
            }
        }
        return conn;
    }

    public static byte[] readAll(InputStream in, long maxBytes) throws IOException {
        if (in == null) return new byte[0];
        try (InputStream input = in; ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[32 * 1024];
            long total = 0;
            int n;
            while ((n = input.read(buf)) != -1) {
                total += n;
                if (total > maxBytes) throw new IOException("响应内容超过大小上限");
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        }
    }

    /** 读取图片 MIME（从字节头魔数识别 JPEG/PNG/WebP） */
    public static String sniffImageMime(byte[] b) {
        if (b == null || b.length < 12) return "image/jpeg";
        if ((b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8) return "image/jpeg";
        if ((b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
        if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return "image/webp";
        return "image/jpeg";
    }

    public static boolean isSupportedImageBytes(byte[] b) {
        if (b == null || b.length < 16) return false;
        if ((b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8) return b[b.length - 2] == (byte) 0xff && b[b.length - 1] == (byte) 0xd9;
        String m = sniffImageMime(b);
        return m.equals("image/png") || m.equals("image/webp");
    }
}
