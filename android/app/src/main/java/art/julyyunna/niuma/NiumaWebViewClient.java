package art.julyyunna.niuma;

import android.net.Uri;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * 本地包 WebViewClient（W1-Pro 瓦片大一统后收窄职责，只做本地读取/鉴权转发，绝不做同步网络瓦片代理）：
 *  - 只拦截 GET 请求（非 GET 绝不拦截，POST body 不可读）：
 *    1) 本地虚拟瓦片域 https://tiles.niuma.local/<layerKey>/<z>/<x>/<y>：
 *       仅从原生 SQLite 离线库读缓存字节（魔数校验自愈），命中返回 200 图片流，未命中返回真实 HTTP 404；
 *       在线瓦片加载由 OfflineTileLayer 直接把公网真实 URL 交给浏览器原生网络栈（多子域并发/连接池复用/真实 tileerror）；
 *    2) 照片图片 GET（本地源或主站 /api/v1/photos/<id>/image、兼容旧 media.niuma.local）→ PhotoCacheManager 用户隔离磁盘缓存 + Bearer 拉流；
 *    3) 本地源其它 /api/v1/ GET 兜底 → 带 Bearer 转发真实服务器（非 GET 本地 /api/ 返回 405 JSON 提示走 apiFetch）；
 *  - 静态资源交回 super（Capacitor WebViewLocalServer 服务内置 assets 或 hostFiles 手动界面更新包目录）。
 */
public class NiumaWebViewClient extends BridgeWebViewClient {
    private static final String TAG = "NiumaWebView";
    private static final byte[] EMPTY_BYTES = new byte[0];

    public NiumaWebViewClient(Bridge bridge) {
        super(bridge);
    }

    private boolean isLocalHost(String host) {
        return host != null && ("localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host));
    }

    private WebResourceResponse bytesResponse(String mime, int status, String reason, String cacheControl, byte[] data) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", cacheControl);
        InputStream in = new ByteArrayInputStream(data != null ? data : EMPTY_BYTES);
        String m = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
        return new WebResourceResponse(m, null, status, reason, headers, in);
    }

    private WebResourceResponse handleLocalCachedTile(Uri uri) {
        // path 形如 /<layerKey>/<z>/<x>/<y>（layerKey 只含 [a-z0-9:-]，无斜杠）
        String path = uri.getPath() == null ? "" : uri.getPath();
        String[] segs = path.split("/");
        if (segs.length < 5) return bytesResponse("text/plain; charset=utf-8", 404, "Not Found", "no-store", EMPTY_BYTES);
        String layerKey = segs[1];
        int z = parseIntSafe(segs[2]), x = parseIntSafe(segs[3]), y = parseIntSafe(segs[4]);
        if (z < 0 || x < 0 || y < 0) return bytesResponse("text/plain; charset=utf-8", 404, "Not Found", "no-store", EMPTY_BYTES);
        byte[] data = OfflineTileManager.get().readCachedTile(layerKey, z, x, y);
        if (data != null && data.length > 0) {
            return bytesResponse(AppRuntime.sniffImageMime(data), 200, "OK", "private, max-age=86400", data);
        }
        return bytesResponse("text/plain; charset=utf-8", 404, "Not Found", "no-store", EMPTY_BYTES);
    }

    private static int parseIntSafe(String s) {
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return -1; }
    }

    private WebResourceResponse handlePhotoImage(String id, String size) {
        PhotoCacheManager.Result r = PhotoCacheManager.get().fetchForUser(AppRuntime.userKey(), id, size);
        if (r.status == 200 && r.bytes != null) {
            return bytesResponse(r.mime, 200, "OK", "private, max-age=86400", r.bytes);
        }
        return bytesResponse("text/plain; charset=utf-8", r.status >= 400 ? r.status : 502, "Error", "no-store", EMPTY_BYTES);
    }

    private WebResourceResponse forwardLocalApiGet(Uri uri) {
        String url = AppRuntime.getServerOrigin() + uri.getPath() + (uri.getQuery() != null ? "?" + uri.getQuery() : "");
        HttpURLConnection conn = null;
        try {
            Map<String, String> h = new HashMap<>();
            String token = AppRuntime.getToken();
            if (!token.isEmpty()) h.put("Authorization", "Bearer " + token);
            h.put("Accept", "application/json");
            conn = AppRuntime.openConnection(url, "GET", h, 10000, 20000);
            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            byte[] body = in != null ? AppRuntime.readAll(in, 20L * 1024 * 1024) : EMPTY_BYTES;
            String ct = conn.getContentType();
            return bytesResponse(ct != null ? ct : "application/json; charset=utf-8", code, "OK", "no-store", body);
        } catch (Exception e) {
            Log.w(TAG, "forwardLocalApiGet network failed: " + e.getMessage());
            return bytesResponse("application/json; charset=utf-8", 502, "Bad Gateway", "no-store",
                "{\"error\":\"本地壳 API 转发网络失败\"}".getBytes(StandardCharsets.UTF_8));
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (request != null && request.getUrl() != null && "GET".equalsIgnoreCase(request.getMethod())) {
            Uri uri = request.getUrl();
            String host = uri.getHost();
            String path = uri.getPath() == null ? "" : uri.getPath();
            try {
                // 1) 本地离线瓦片缓存流式供图（只读 SQLite，miss 返 404 交 OfflineTileLayer 退避或忽略，绝不联网）
                if (host != null && host.equalsIgnoreCase("tiles.niuma.local")) {
                    return handleLocalCachedTile(uri);
                }
                // 2) 照片图片 GET
                if (host != null && host.equalsIgnoreCase("media.niuma.local")) {
                    String[] segs = path.split("/");
                    if (segs.length >= 3) return handlePhotoImage(segs[1], segs[2].split("\\?")[0]);
                }
                if (path.startsWith("/api/v1/photos/") && path.endsWith("/image")) {
                    String id = path.substring("/api/v1/photos/".length(), path.length() - "/image".length());
                    return handlePhotoImage(id, uri.getQueryParameter("size"));
                }
                // 3) 本地源 API 兜底
                if (isLocalHost(host) && path.startsWith("/api/v1/")) return forwardLocalApiGet(uri);
                if (isLocalHost(host) && path.startsWith("/api/")) {
                    return bytesResponse("application/json; charset=utf-8", 405, "Method Not Allowed", "no-store",
                        "{\"error\":\"本地包非 GET API 请求必须经 apiFetch 使用服务器绝对源\"}".getBytes(StandardCharsets.UTF_8));
                }
            } catch (Exception e) {
                Log.w(TAG, "intercept failed for " + path + ": " + e.getMessage());
            }
        }
        return super.shouldInterceptRequest(view, request);
    }

    @Override
    @SuppressWarnings("deprecation")
    public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
        if (url != null) {
            try {
                Uri uri = Uri.parse(url);
                WebResourceRequest stub = new WebResourceRequest() {
                    @Override public Uri getUrl() { return uri; }
                    @Override public boolean isForMainFrame() { return false; }
                    @Override public boolean isRedirect() { return false; }
                    @Override public String getMethod() { return "GET"; }
                    @Override public Map<String, String> getRequestHeaders() { return new HashMap<>(); }
                    @Override public boolean hasGesture() { return false; }
                };
                return shouldInterceptRequest(view, stub);
            } catch (Exception ignored) { }
        }
        return super.shouldInterceptRequest(view, url);
    }
}
