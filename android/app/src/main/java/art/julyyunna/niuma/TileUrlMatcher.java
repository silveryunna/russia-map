package art.julyyunna.niuma;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * 瓦片请求 URL → 离线缓存桶 layerKey 的纯匹配器（纯 JDK 实现，零 Android 类依赖，可在纯 JVM 单测中直接验证）。
 * 铁律：
 *  - layerKey 绑定「具体图层内容/样式版本」：高德只把 style=7（标准普通地图）归入 amap:s7；
 *    旧 style=8 或未知样式一律返回 null（交 WebView 直连原 URL，绝不拦截后换 URL 拉取再污染缓存桶）；
 *  - 腾讯只认矢量实时渲染 type=vector&style=0（其它卫星/注记样式返回 null），且把 TMS y 转为 XYZ y 存库；
 *  - 天地图只认已声明的 vec_w / cva_w 桶，未知 T 参数返回 null；
 *  - Esri 只认 World_Street_Map / World_Topo_Map，其它 ArcGIS 服务返回 null。
 */
public final class TileUrlMatcher {
    private TileUrlMatcher() {}

    private static Integer intParam(Map<String, String> q, String name, int defVal) {
        String s = q.get(name);
        if (s == null || s.trim().isEmpty()) return defVal;
        try { return Integer.parseInt(s.trim()); } catch (Exception e) { return defVal; }
    }

    private static Map<String, String> queryMap(String rawQuery) {
        Map<String, String> out = new HashMap<>();
        if (rawQuery == null || rawQuery.isEmpty()) return out;
        for (String part : rawQuery.split("&")) {
            if (part.isEmpty()) continue;
            int eq = part.indexOf('=');
            try {
                String k = eq >= 0 ? part.substring(0, eq) : part;
                String v = eq >= 0 ? part.substring(eq + 1) : "";
                out.put(URLDecoder.decode(k, StandardCharsets.UTF_8.name()), URLDecoder.decode(v, StandardCharsets.UTF_8.name()));
            } catch (Exception ignored) { }
        }
        return out;
    }

    /**
     * 解析瓦片 URL → String[]{ layerKey, zStr, xStr, yXyzStr }；非白名单精确图层返回 null。
     */
    public static String[] match(String url) {
        if (url == null || url.isEmpty()) return null;
        try {
            URI uri = new URI(url);
            String host = uri.getHost();
            if (host == null) return null;
            host = host.toLowerCase(java.util.Locale.ROOT);
            String path = uri.getPath() == null ? "" : uri.getPath();
            Map<String, String> q = queryMap(uri.getRawQuery());

            // 高德：只收 style=7（显式或未标 style 的默认请求），统一进 amap:s7 桶；style=8 等旧样式不拦截不混桶
            if (host.endsWith(".is.autonavi.com") && path.contains("appmaptile")) {
                String style = q.get("style");
                if (style != null && !"7".equals(style)) return null;
                int z = intParam(q, "z", -1), x = intParam(q, "x", -1), y = intParam(q, "y", -1);
                if (z >= 0 && z <= 19 && x >= 0 && y >= 0) return new String[]{ "amap:s7", String.valueOf(z), String.valueOf(x), String.valueOf(y) };
                return null;
            }

            // 腾讯：只收矢量路网 style=0（图层 URL 固定 type=vector&style=0），y 参数为 TMS y 转 XYZ 存库
            if (host.endsWith(".map.gtimg.com")) {
                String type = q.get("type"), style = q.get("style");
                if (type != null && !"vector".equals(type)) return null;
                if (style != null && !"0".equals(style)) return null;
                if (!path.contains("realtimerender")) return null;
                int z = intParam(q, "z", -1), x = intParam(q, "x", -1), yTms = intParam(q, "y", -1);
                if (z >= 0 && z <= 19 && x >= 0 && yTms >= 0 && yTms < (1L << z)) {
                    int yXyz = TileGridMath.xyzToTmsY(yTms, z);
                    return new String[]{ "tencent", String.valueOf(z), String.valueOf(x), String.valueOf(yXyz) };
                }
                return null;
            }

            // 天地图同源反代 /tdt/：只收底图 vec_w 与注记 cva_w，未知图层不混桶
            if ((host.equals("localhost") || host.equals("127.0.0.1") || host.equals("julyyunna.art") || host.equals("www.julyyunna.art")) && path.startsWith("/tdt/")) {
                String t = q.get("T");
                if (!"vec_w".equals(t) && !"cva_w".equals(t)) return null;
                int z = intParam(q, "l", intParam(q, "z", -1)), x = intParam(q, "x", -1), y = intParam(q, "y", -1);
                if (z >= 0 && z <= 19 && x >= 0 && y >= 0) return new String[]{ "tdt:" + t, String.valueOf(z), String.valueOf(x), String.valueOf(y) };
                return null;
            }

            // OSM-DE
            if ("tile.openstreetmap.de".equals(host)) {
                String[] segs = path.split("/");
                if (segs.length >= 4) {
                    try {
                        int z = Integer.parseInt(segs[1]);
                        int x = Integer.parseInt(segs[2]);
                        int y = Integer.parseInt(segs[3].replace(".png", ""));
                        if (z >= 0 && z <= 19 && x >= 0 && y >= 0) return new String[]{ "osm", String.valueOf(z), String.valueOf(x), String.valueOf(y) };
                    } catch (Exception ignored) { }
                }
                return null;
            }

            // Esri 精确服务分桶
            if ("server.arcgisonline.com".equals(host)) {
                String[] segs = path.split("/");
                for (int i = 0; i < segs.length - 3; i++) {
                    if ("tile".equals(segs[i])) {
                        try {
                            int z = Integer.parseInt(segs[i + 1]);
                            int y = Integer.parseInt(segs[i + 2]);
                            int x = Integer.parseInt(segs[i + 3]);
                            String layer = path.contains("World_Street_Map") ? "esri-street" : (path.contains("World_Topo_Map") ? "esri-topo" : null);
                            if (layer != null && z >= 0 && z <= 19 && x >= 0 && y >= 0) {
                                return new String[]{ layer, String.valueOf(z), String.valueOf(x), String.valueOf(y) };
                            }
                        } catch (Exception ignored) { }
                        return null;
                    }
                }
                return null;
            }
        } catch (Exception ignored) {
            return null;
        }
        return null;
    }
}
