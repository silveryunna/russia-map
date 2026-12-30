package art.julyyunna.niuma;

import android.net.Uri;
import android.util.Base64;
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
 * 本地包 WebViewClient（继承 BridgeWebViewClient 保留官方桥生命周期回调）：
 *  - 仅拦截 GET 请求（Android WebResourceRequest 无法读取 POST 请求体，绝不拦截非 GET，避免破坏表单/JSON 提交）：
 *    1) 照片图片 GET（本地源或主站 /api/v1/photos/<id>/image、兼容旧 media.niuma.local）→ PhotoCacheManager 用户隔离磁盘缓存 + Bearer 拉流；
 *    2) 已知白名单瓦片源 GET（高德/腾讯/天地图 /tdt/ / OSM / Esri）→ OfflineTileManager 离线瓦片库优先，miss 联网拉取并可自动缓存（/tdt/ 补 Referer，Key 由服务器 nginx 追加）；
 *    3) 本地源其它 /api/v1/ GET 兜底 → 带 Bearer 转发真实服务器（防止某处漏拼 apiBase() 的相对 GET 404）；
 *  - 本地 HTML/JS/CSS/data/字体等静态资源交回 super（Capacitor WebViewLocalServer 自动服务内置 assets/public 或 hostFiles 手动界面更新包目录，并自动注入官方桥脚本）；
 *  - 导航交回 Bridge.launchIntent：本地源内部跳转，非 allowNavigation 外部域自动交系统浏览器（防串远程）。
 */
public class NiumaWebViewClient extends BridgeWebViewClient {

    private static final byte[] TRANSPARENT_PNG = Base64.decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", Base64.DEFAULT);
    private static final byte[] EMPTY_BYTES = new byte[0];

    public NiumaWebViewClient(Bridge bridge) {
        super(bridge);
    }

    private boolean isLocalHost(String host) {
        return host != null && ("localhost".equalsIgnoreCase(host) || "127.0.0.1".equals(host));
    }

    private static Integer queryInt(Uri uri, String name, int defVal) {
        try {
            String s = uri.getQueryParameter(name);
            if (s == null) return defVal;
            return Integer.parseInt(s.trim());
        } catch (Exception e) {
            return defVal;
        }
    }

    /** 识别已知瓦片请求 → String[]{ layerKey, z, x, yXyz }；非白名单瓦片返回 null（绝不作为任意 URL 代理拉取） */
    private String[] matchTile(Uri uri) {
        String host = uri.getHost();
        if (host == null) return null;
        String path = uri.getPath() == null ? "" : uri.getPath();

        // 高德矢量瓦片（XYZ）
        if (host.endsWith(".is.autonavi.com") && path.contains("appmaptile")) {
            Integer z = queryInt(uri, "z", -1), x = queryInt(uri, "x", -1), y = queryInt(uri, "y", -1);
            if (z >= 0 && x >= 0 && y >= 0) return new String[]{ "amap", String.valueOf(z), String.valueOf(x), String.valueOf(y) };
            return null;
        }
        // 腾讯瓦片（Leaflet tms:true → URL 中 y 为 TMS y，转换回 XYZ y 存库）
        if (host.endsWith(".map.gtimg.com")) {
            Integer z = queryInt(uri, "z", -1), x = queryInt(uri, "x", -1), yTms = queryInt(uri, "y", -1);
            if (z >= 0 && z <= 19 && x >= 0 && yTms >= 0) {
                int yXyz = TileGridMath.xyzToTmsY(yTms, z);
                return new String[]{ "tencent", String.valueOf(z), String.valueOf(x), String.valueOf(yXyz) };
            }
            return null;
        }
        // 天地图同源反代 /tdt/DataServer（本地源拦截转发服务器 nginx，补 Referer）
        if ((isLocalHost(host) || host.equalsIgnoreCase("julyyunna.art")) && path.startsWith("/tdt/")) {
            String t = uri.getQueryParameter("T");
            if (t == null || !t.matches("[a-zA-Z0-9_]{2,16}")) t = "vec_w";
            int z = queryInt(uri, "l", queryInt(uri, "z", -1));
            int x = queryInt(uri, "x", -1), y = queryInt(uri, "y", -1);
            if (z >= 0 && x >= 0 && y >= 0) return new String[]{ "tdt:" + t, String.valueOf(z), String.valueOf(x), String.valueOf(y) };
            return null;
        }
        // OSM-DE 瓦片 /{z}/{x}/{y}.png
        if ("tile.openstreetmap.de".equalsIgnoreCase(host)) {
            String[] segs = path.split("/");
            if (segs.length >= 4) {
                try {
                    int z = Integer.parseInt(segs[1]);
                    int x = Integer.parseInt(segs[2]);
                    int y = Integer.parseInt(segs[3].replace(".png", ""));
                    if (z >= 0 && z <= 19) return new String[]{ "osm", String.valueOf(z), String.valueOf(x), String.valueOf(y) };
                } catch (Exception ignored) { }
            }
            return null;
        }
        // Esri ArcGIS REST 瓦片路径 /MapServer/tile/{z}/{y}/{x}
        if ("server.arcgisonline.com".equalsIgnoreCase(host)) {
            String[] segs = path.split("/");
            for (int i = 0; i < segs.length - 3; i++) {
                if ("tile".equals(segs[i])) {
                    try {
                        int z = Integer.parseInt(segs[i + 1]);
                        int y = Integer.parseInt(segs[i + 2]);
                        int x = Integer.parseInt(segs[i + 3]);
                        String layer = path.contains("World_Street_Map") ? "esri-street" : (path.contains("World_Topo_Map") ? "esri-topo" : null);
                        if (layer != null && z >= 0 && z <= 19) {
                            return new String[]{ layer, String.valueOf(z), String.valueOf(x), String.valueOf(y) };
                        }
                    } catch (Exception ignored) { }
                    return null;
                }
            }
        }
        return null;
    }

    private WebResourceResponse bytesResponse(String mime, int status, String reason, String cacheControl, byte[] data) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", cacheControl);
        InputStream in = new ByteArrayInputStream(data != null ? data : EMPTY_BYTES);
        String m = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
        return new WebResourceResponse(m, null, status, reason, headers, in);
    }

    private WebResourceResponse handlePhotoImage(String id, String size) {
        PhotoCacheManager.Result r = PhotoCacheManager.get().fetchForUser(AppRuntime.userKey(), id, size);
        if (r.status == 200 && r.bytes != null) {
            return bytesResponse(r.mime, 200, "OK", "private, max-age=86400", r.bytes);
        }
        String reason = r.status == 404 ? "Not Found" : (r.status == 401 || r.status == 403 ? "Forbidden" : "Bad Gateway");
        return bytesResponse("text/plain; charset=utf-8", r.status >= 400 ? r.status : 502, reason, "no-store", EMPTY_BYTES);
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
                // 1) 照片图片 GET
                if (host != null && host.equalsIgnoreCase("media.niuma.local")) {
                    String[] segs = path.split("/");
                    if (segs.length >= 3) {
                        String size = segs[2].split("\\?")[0];
                        return handlePhotoImage(segs[1], size);
                    }
                }
                if (path.startsWith("/api/v1/photos/") && path.endsWith("/image")) {
                    String id = path.substring("/api/v1/photos/".length(), path.length() - "/image".length());
                    return handlePhotoImage(id, uri.getQueryParameter("size"));
                }

                // 2) 白名单瓦片拦截（先离线库、再上游 CDN）
                String[] tile = matchTile(uri);
                if (tile != null) {
                    int z = Integer.parseInt(tile[1]), x = Integer.parseInt(tile[2]), y = Integer.parseInt(tile[3]);
                    byte[] data = OfflineTileManager.get().resolveForWebView(tile[0], z, x, y);
                    if (data != null && data.length > 0) {
                        String mime = AppRuntime.sniffImageMime(data);
                        return bytesResponse(mime, 200, "OK", "public, max-age=86400", data);
                    }
                    // 离线且无缓存：返回 1×1 透明像素避免破图图标
                    return bytesResponse("image/png", 200, "OK", "no-store", TRANSPARENT_PNG);
                }

                // 3) 本地源其它 /api/v1/ GET 保险兜底
                if (isLocalHost(host) && path.startsWith("/api/v1/")) {
                    return forwardLocalApiGet(uri);
                }
                if (isLocalHost(host) && path.startsWith("/api/")) {
                    return bytesResponse("application/json; charset=utf-8", 405, "Method Not Allowed", "no-store",
                        "{\"error\":\"本地包非 GET API 请求必须经 apiFetch 使用服务器绝对源\"}".getBytes(StandardCharsets.UTF_8));
                }
            } catch (Exception e) {
                // 拦截器任何异常都不拖垮 WebView：交回默认处理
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
                final String u = uri.toString();
                // 旧 WebView 无 WebResourceRequest 重载时合成简单包装仅处理 GET 瓦片/照片，其它走 super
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
