package art.julyyunna.niuma;

import java.util.ArrayList;
import java.util.List;

/**
 * 离线瓦片网格纯数学（零 Android 依赖，可在 JVM 单元测试直接运行）。
 * 与前端 src/domain/offline/tile-grid.js 公式严格一致：
 *  - 库存坐标统一标准 XYZ (z, x, y)；腾讯上游 URL 的 y 参数为 TMS y，出入库时用 xyzToTmsY 互转；
 *  - layerKey 精确到单一图层（天地图底图 vec_w 与注记 cva_w 分桶），同一坐标不同图层绝不混存。
 */
public final class TileGridMath {
    public static final double MERC_MAX_LAT = 85.05112878;
    public static final long MAX_TILES_PER_PACK = 20000L;

    private TileGridMath() {}

    public static double clampLat(double lat) {
        if (!Double.isFinite(lat)) return 0.0;
        return Math.max(-MERC_MAX_LAT, Math.min(MERC_MAX_LAT, lat));
    }

    public static int lon2x(double lon, int z) {
        int n = 1 << z;
        int x = (int) Math.floor(((lon + 180.0) / 360.0) * n);
        return Math.max(0, Math.min(n - 1, x));
    }

    public static int lat2y(double lat, int z) {
        int n = 1 << z;
        double r = Math.toRadians(clampLat(lat));
        int y = (int) Math.floor((1.0 - Math.log(Math.tan(r) + 1.0 / Math.cos(r)) / Math.PI) / 2.0 * n);
        return Math.max(0, Math.min(n - 1, y));
    }

    public static int xyzToTmsY(int y, int z) {
        return (1 << z) - 1 - y;
    }

    /** 返回 [xMin, yMin, xMax, yMax] */
    public static int[] tileRange(int z, double minLon, double minLat, double maxLon, double maxLat) {
        double west = Math.min(minLon, maxLon), east = Math.max(minLon, maxLon);
        double south = clampLat(Math.min(minLat, maxLat)), north = clampLat(Math.max(minLat, maxLat));
        int xMin = lon2x(west, z), xMax = lon2x(east, z);
        int yMin = lat2y(north, z), yMax = lat2y(south, z);
        return new int[]{ xMin, yMin, xMax, yMax };
    }

    public static List<String> layerKeysForProvider(String providerId) {
        List<String> out = new ArrayList<>();
        if (providerId == null) return out;
        switch (providerId) {
            case "amap": out.add("amap:s7"); break;
            case "tencent": out.add("tencent"); break;
            case "tianditu": out.add("tdt:vec_w"); out.add("tdt:cva_w"); break;
            case "osm": out.add("osm"); break;
            case "esri-street": out.add("esri-street"); break;
            case "esri-topo": out.add("esri-topo"); break;
            default: break;
        }
        return out;
    }

    public static long avgBytesForProvider(String providerId) {
        if ("amap".equals(providerId)) return 20000L;
        if ("tencent".equals(providerId)) return 22000L;
        if ("tianditu".equals(providerId)) return 18000L;
        if ("esri-street".equals(providerId)) return 22000L;
        if ("esri-topo".equals(providerId)) return 24000L;
        return 18000L;
    }

    public static final class Estimate {
        public final long cells;
        public final long totalTiles;
        public final long estimatedBytes;
        public final String error;

        Estimate(long cells, long totalTiles, long estimatedBytes, String error) {
            this.cells = cells;
            this.totalTiles = totalTiles;
            this.estimatedBytes = estimatedBytes;
            this.error = error;
        }
    }

    public static Estimate estimate(String providerId, double minLon, double minLat, double maxLon, double maxLat, int minZ, int maxZ) {
        List<String> layers = layerKeysForProvider(providerId);
        if (layers.isEmpty()) return new Estimate(0, 0, 0, "未知离线底图来源");
        if (minZ < 0 || maxZ > 19 || minZ > maxZ) return new Estimate(0, 0, 0, "缩放级别范围不正确（需 0 ≤ 最小级别 ≤ 最大级别 ≤ 19）");
        long cells = 0;
        for (int z = minZ; z <= maxZ; z++) {
            int[] r = tileRange(z, minLon, minLat, maxLon, maxLat);
            long cx = (long) r[2] - r[0] + 1L;
            long cy = (long) r[3] - r[1] + 1L;
            cells += cx * cy;
            if (cells * layers.size() > MAX_TILES_PER_PACK * 2) break; // 提前止损防溢出
        }
        long total = cells * layers.size();
        long bytes = total * avgBytesForProvider(providerId);
        String err = total > MAX_TILES_PER_PACK ? "预计瓦片张数超过单包上限（20000 张），请缩小范围或降低最高缩放级别" : null;
        return new Estimate(cells, total, bytes, err);
    }

    /** 上游真实瓦片 URL（layerKey 精确到单一图层） */
    public static String buildUpstreamUrl(String serverOrigin, String layerKey, int z, int x, int yXyz, int seq) {
        int s = Math.abs(seq);
        if ("amap".equals(layerKey) || "amap:s7".equals(layerKey)) {
            int sub = 1 + (s % 4);
            return "https://webrd0" + sub + ".is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x=" + x + "&y=" + yXyz + "&z=" + z;
        }
        if ("tencent".equals(layerKey)) {
            int sub = s % 4;
            int tmsY = xyzToTmsY(yXyz, z);
            return "https://rt" + sub + ".map.gtimg.com/realtimerender?z=" + z + "&x=" + x + "&y=" + tmsY + "&type=vector&style=0";
        }
        if ("tdt:vec_w".equals(layerKey) || "tdt:cva_w".equals(layerKey)) {
            String t = "tdt:vec_w".equals(layerKey) ? "vec_w" : "cva_w";
            String origin = (serverOrigin == null || serverOrigin.isEmpty() ? "https://julyyunna.art" : serverOrigin);
            return origin + "/tdt/DataServer?T=" + t + "&x=" + x + "&y=" + yXyz + "&l=" + z;
        }
        if ("osm".equals(layerKey)) {
            return "https://tile.openstreetmap.de/" + z + "/" + x + "/" + yXyz + ".png";
        }
        if ("esri-street".equals(layerKey)) {
            return "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/" + z + "/" + yXyz + "/" + x;
        }
        if ("esri-topo".equals(layerKey)) {
            return "https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/" + z + "/" + yXyz + "/" + x;
        }
        throw new IllegalArgumentException("未知离线瓦片图层：" + layerKey);
    }
}
