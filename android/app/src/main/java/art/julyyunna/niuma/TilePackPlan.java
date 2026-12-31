package art.julyyunna.niuma;

import java.net.URI;
import java.util.List;

/**
 * 离线包瓦片行游程（rowRuns）纯函数与下载 URL 渲染器（纯 JDK，零 Android / org.json 依赖，JVM 直接单测）。
 * 与前端 src/domain/offline/tile-grid.js 的 runsCellCount / formatDownloadTileUrl 规则严格一致：
 *  - runs 每行 4 个整数 [z, y, xStart, xEnd]（XYZ y，升序连续区间）；
 *  - URL 模板显式占位符 {z} {x} {y} {yXyz} {yTms} {s}：{y} 与 {yXyz} 均为 XYZ y，腾讯模板用 {yTms} 明确翻转；
 *  - 原生后台下载器拒绝非 https 或非白名单瓦片主机/路径的 URL（防 SSRF 打内网/元数据地址）。
 */
public final class TilePackPlan {
    private TilePackPlan() {}

    public static long countCells(List<long[]> runs) {
        long n = 0L;
        if (runs == null) return 0L;
        for (long[] r : runs) {
            if (r == null || r.length < 4) continue;
            long w = r[3] - r[2] + 1L;
            if (w > 0L) n += w;
        }
        return n;
    }

    public static String renderUrl(String template, String layerKey, List<String> subdomains,
                                   long z, long x, long yXyz, long seq) {
        if (template == null || template.isEmpty()) return "";
        long sIdx = Math.abs(seq);
        String sub;
        if (subdomains != null && !subdomains.isEmpty()) {
            sub = subdomains.get((int) (sIdx % subdomains.size()));
        } else if (layerKey != null && layerKey.startsWith("amap")) {
            sub = String.valueOf(1 + (sIdx % 4));
        } else {
            sub = String.valueOf(sIdx % 4);
        }
        long yTms = (1L << z) - 1L - yXyz;
        // 先替换长占位符（{yXyz}/{yTms}），再替换单字母 {y}，避免子串干扰
        String out = template
            .replace("{yXyz}", String.valueOf(yXyz))
            .replace("{yTms}", String.valueOf(yTms))
            .replace("{z}", String.valueOf(z))
            .replace("{x}", String.valueOf(x))
            .replace("{y}", String.valueOf(yXyz))
            .replace("{s}", sub);
        return out;
    }

    /** 后台下载白名单：只允许 https 且已知瓦片源/本站天地图反代，拒绝内网 IP 与其它外域 */
    public static boolean isAllowedDownloadUrl(String url) {
        if (url == null || url.isEmpty()) return false;
        try {
            URI u = new URI(url);
            if (!"https".equalsIgnoreCase(u.getScheme())) return false;
            String host = u.getHost();
            if (host == null) return false;
            host = host.toLowerCase(java.util.Locale.ROOT);
            String path = u.getPath() == null ? "" : u.getPath();
            if (host.matches("^webrd0[1-4]\\.is\\.autonavi\\.com$")) return path.contains("appmaptile");
            if (host.matches("^rt[0-3]\\.map\\.gtimg\\.com$")) return path.contains("realtimerender");
            if (host.matches("^t[0-7]\\.tianditu\\.gov\\.cn$")) return path.contains("DataServer") || path.contains("wmts");
            if ("julyyunna.art".equals(host) || "www.julyyunna.art".equals(host)) return path.startsWith("/tdt/");
            if ("tile.openstreetmap.de".equals(host)) return true;
            if ("server.arcgisonline.com".equals(host)) return path.contains("/ArcGIS/rest/services/") && path.contains("/tile/");
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean isAllowedLayerKey(String layerKey) {
        if (layerKey == null) return false;
        switch (layerKey) {
            case "amap:s7": case "tencent": case "tdt:vec_w": case "tdt:cva_w":
            case "osm": case "esri-street": case "esri-topo": return true;
            default: return false;
        }
    }
}
