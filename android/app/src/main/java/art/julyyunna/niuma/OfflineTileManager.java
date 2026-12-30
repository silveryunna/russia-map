package art.julyyunna.niuma;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.io.File;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 原生离线瓦片库（SQLite 独立数据库，含显式离线包与浏览自动缓存；后台单线程礼貌限速下载队列，断点续传）：
 *  - 主键 (layer_key, z, x, y) 使用标准 XYZ 坐标（腾讯 URL 里的 TMS y 已在拦截入口换算回 XYZ y）；
 *  - pack_tiles 关联表表达「离线包包含哪些瓦片」：多包共享同一瓦片只存一份 BLOB，删一个包绝不误删其它包也在用的瓦片；
 *  - 下载断点由 pack_tiles 关系驱动（崩溃/暂停/续传自动跳过已入库瓦片，不重复联网下载）；
 *  - 浏览自动缓存不挂 pack_tiles（属于可淘汰池），超过 autoCache 上限时按 last_access LRU 清理；显式离线包瓦片永不自动清理。
 */
public final class OfflineTileManager {
    private static final String DB_NAME = "niuma_offline_tiles.db";
    private static volatile OfflineTileManager instance;

    private final Helper helper;
    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "niuma-offline-tile-worker");
        t.setDaemon(true);
        return t;
    });
    private final Map<String, String> desired = new HashMap<>(); // packId -> running | paused
    private final Object dbLock = new Object();
    private long autoCacheMb = 300L; // 浏览自动缓存上限（MB）
    private long packCacheMb = 2048L; // 离线包瓦片库总容量上限（MB）
    private boolean autoCacheEnabled = true;

    private static final class Helper extends SQLiteOpenHelper {
        Helper(Context ctx) { super(ctx, DB_NAME, null, 1); }
        @Override
        public void onCreate(SQLiteDatabase db) {
            db.execSQL("PRAGMA journal_mode=WAL;");
            db.execSQL("CREATE TABLE IF NOT EXISTS tiles (" +
                "layer_key TEXT NOT NULL, z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, " +
                "data BLOB NOT NULL, last_access INTEGER NOT NULL, PRIMARY KEY(layer_key, z, x, y)) WITHOUT ROWID");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_tiles_access ON tiles(last_access)");
            db.execSQL("CREATE TABLE IF NOT EXISTS packs (" +
                "id TEXT PRIMARY KEY, name TEXT NOT NULL, provider TEXT NOT NULL, min_z INTEGER NOT NULL, max_z INTEGER NOT NULL, " +
                "min_lon REAL NOT NULL, min_lat REAL NOT NULL, max_lon REAL NOT NULL, max_lat REAL NOT NULL, " +
                "total INTEGER NOT NULL, done INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, " +
                "status TEXT NOT NULL DEFAULT 'running', error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)");
            db.execSQL("CREATE TABLE IF NOT EXISTS pack_tiles (" +
                "pack_id TEXT NOT NULL, layer_key TEXT NOT NULL, z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, " +
                "PRIMARY KEY(pack_id, layer_key, z, x, y)) WITHOUT ROWID");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_pt_pack ON pack_tiles(pack_id)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_pt_tile ON pack_tiles(layer_key, z, x, y)");
        }
        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) { /* v1 首版 */ }
    }

    private OfflineTileManager() {
        Context ctx = AppRuntime.context();
        helper = new Helper(ctx);
        String prefsPkg = ctx.getSharedPreferences("niuma_offline_cfg", Context.MODE_PRIVATE)
            .getString("cfg", null);
        if (prefsPkg != null) {
            try {
                JSONObject o = new JSONObject(prefsPkg);
                autoCacheMb = Math.max(50, Math.min(2048, o.optLong("autoCacheMb", 300)));
                packCacheMb = Math.max(256, Math.min(10240, o.optLong("packCacheMb", 2048)));
                autoCacheEnabled = o.optBoolean("autoCacheEnabled", true);
            } catch (Exception ignored) { }
        }
        // 上次进程退出遗留的 running 状态统一标记为 paused，用户点继续或下次 resumePack 续传（避免无人推进的假 running）
        try (SQLiteDatabase db = helper.getReadableDatabase()) {
            db.execSQL("UPDATE packs SET status='paused' WHERE status='running' OR status='queued'");
        } catch (Exception ignored) { }
        migrateCacheFormat(ctx);
    }

    /**
     * 瓦片缓存格式一次性迁移（CACHE_FORMAT_VERSION 升级时执行）：
     * v2 引入高德样式分桶 amap:s7 —— 旧无样式桶 'amap'（含 style=8 简化样式/低缩放空白瓦片）全部作废清除；
     * 引用旧桶的离线包清空关联与进度并置为 outdated（提示用户一键重下，绝不假装 100% 已缓存旧样式瓦片）。
     */
    private void migrateCacheFormat(Context ctx) {
        final int CACHE_FORMAT_VERSION = 2;
        try {
            android.content.SharedPreferences prefs = ctx.getSharedPreferences("niuma_offline_cfg", Context.MODE_PRIVATE);
            int ver = prefs.getInt("cache_format_version", 1);
            if (ver >= CACHE_FORMAT_VERSION) return;
            synchronized (dbLock) {
                SQLiteDatabase d = db();
                d.beginTransaction();
                try {
                    d.execSQL("DELETE FROM pack_tiles WHERE layer_key='amap' OR pack_id IN (SELECT id FROM packs WHERE provider='amap')");
                    ContentValues pv = new ContentValues();
                    pv.put("done", 0);
                    pv.put("bytes", 0);
                    pv.put("status", "outdated");
                    pv.put("error", "底图已升级为高德标准地图，旧缓存样式不再使用，请点「重新缓存新版底图」");
                    pv.put("updated_at", System.currentTimeMillis());
                    d.update("packs", pv, "provider='amap'", null);
                    d.execSQL("DELETE FROM tiles WHERE layer_key='amap'");
                    d.setTransactionSuccessful();
                } finally {
                    d.endTransaction();
                }
            }
            prefs.edit().putInt("cache_format_version", CACHE_FORMAT_VERSION).apply();
        } catch (Exception ignored) { }
    }

    public static synchronized OfflineTileManager get() {
        if (instance == null) instance = new OfflineTileManager();
        return instance;
    }

    private void saveCfg() {
        JSONObject o = new JSONObject();
        try {
            o.put("autoCacheMb", autoCacheMb);
            o.put("packCacheMb", packCacheMb);
            o.put("autoCacheEnabled", autoCacheEnabled);
        } catch (Exception ignored) { }
        AppRuntime.context().getSharedPreferences("niuma_offline_cfg", Context.MODE_PRIVATE)
            .edit().putString("cfg", o.toString()).apply();
    }

    public void setSettings(Boolean autoEnabled, Long autoMb, Long packMb) {
        if (autoEnabled != null) autoCacheEnabled = autoEnabled;
        if (autoMb != null) autoCacheMb = Math.max(50, Math.min(2048, autoMb));
        if (packMb != null) packCacheMb = Math.max(256, Math.min(10240, packMb));
        saveCfg();
        worker.execute(this::trimAutoCache);
    }

    private SQLiteDatabase db() { return helper.getWritableDatabase(); }

    private byte[] queryTile(SQLiteDatabase db, String layerKey, int z, int x, int y, boolean touch) {
        try (Cursor c = db.rawQuery("SELECT data FROM tiles WHERE layer_key=? AND z=? AND x=? AND y=?",
                new String[]{ layerKey, String.valueOf(z), String.valueOf(x), String.valueOf(y) })) {
            if (c.moveToFirst()) {
                byte[] data = c.getBlob(0);
                if (touch && data != null) {
                    ContentValues cv = new ContentValues();
                    cv.put("last_access", System.currentTimeMillis());
                    db.update("tiles", cv, "layer_key=? AND z=? AND x=? AND y=?",
                        new String[]{ layerKey, String.valueOf(z), String.valueOf(x), String.valueOf(y) });
                }
                return data;
            }
        } catch (Exception ignored) { }
        return null;
    }

    private boolean hasTile(SQLiteDatabase db, String layerKey, int z, int x, int y) {
        try (Cursor c = db.rawQuery("SELECT 1 FROM tiles WHERE layer_key=? AND z=? AND x=? AND y=? LIMIT 1",
                new String[]{ layerKey, String.valueOf(z), String.valueOf(x), String.valueOf(y) })) {
            return c.moveToFirst();
        }
    }

    private boolean putTile(String layerKey, int z, int x, int y, byte[] data) {
        if (data == null || data.length < 16 || data.length > 2_000_000) return false;
        synchronized (dbLock) {
            try {
                SQLiteDatabase d = db();
                ContentValues cv = new ContentValues();
                cv.put("layer_key", layerKey);
                cv.put("z", z);
                cv.put("x", x);
                cv.put("y", y);
                cv.put("data", data);
                cv.put("last_access", System.currentTimeMillis());
                d.insertWithOnConflict("tiles", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
                return true;
            } catch (Exception e) {
                return false;
            }
        }
    }

    /** 拦截器同步入口：先查离线库，miss 走网络拉取并按配置自动缓存；全部离线且无缓存时返回 null */
    public byte[] resolveForWebView(String layerKey, int z, int x, int y) {
        if (z < 0 || z > 19 || x < 0 || y < 0) return null;
        synchronized (dbLock) {
            byte[] hit = queryTile(db(), layerKey, z, x, y, true);
            if (hit != null) return hit;
        }
        byte[] fetched = fetchUpstream(layerKey, z, x, y);
        if (fetched != null && autoCacheEnabled) {
            putTile(layerKey, z, x, y, fetched);
            worker.execute(this::trimAutoCache);
        }
        return fetched;
    }

    /** 上游瓦片拉取（防盗链：天地图 /tdt/ 走服务器 nginx 反代，补 Referer 本站头，Key 由服务器端追加；不在客户端接触 Key） */
    private byte[] fetchUpstream(String layerKey, int z, int x, int y) {
        String url = TileGridMath.buildUpstreamUrl(AppRuntime.getServerOrigin(), layerKey, z, x, y, (x + y) & 7);
        HttpURLConnection conn = null;
        try {
            Map<String, String> h = new HashMap<>();
            h.put("Accept", "image/avif,image/webp,image/png,image/*,*/*;q=0.8");
            if (url.contains("/tdt/")) h.put("Referer", "https://julyyunna.art/");
            conn = AppRuntime.openConnection(url, "GET", h, 8000, 12000);
            int code = conn.getResponseCode();
            if (code != 200) return null;
            byte[] b = AppRuntime.readAll(conn.getInputStream(), 2_000_000);
            return b.length >= 16 ? b : null;
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void trimAutoCache() {
        synchronized (dbLock) {
            try {
                SQLiteDatabase d = db();
                long maxBytes = autoCacheMb * 1024L * 1024L;
                // 无 pack_tiles 引用的无主瓦片（浏览自动缓存池）总量
                long curBytes = 0;
                try (Cursor c = d.rawQuery(
                        "SELECT COALESCE(SUM(LENGTH(t.data)),0) FROM tiles t WHERE NOT EXISTS (" +
                            "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)", null)) {
                    if (c.moveToFirst()) curBytes = c.getLong(0);
                }
                if (curBytes <= maxBytes) return;
                List<String[]> victims = new ArrayList<>();
                try (Cursor c = d.rawQuery(
                        "SELECT t.layer_key, t.z, t.x, t.y, LENGTH(t.data) FROM tiles t WHERE NOT EXISTS (" +
                            "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y) " +
                            "ORDER BY t.last_access ASC LIMIT 20000", null)) {
                    while (c.moveToNext() && curBytes > maxBytes * 7 / 10) {
                        curBytes -= c.getLong(4);
                        victims.add(new String[]{ c.getString(0), c.getString(1), c.getString(2), c.getString(3) });
                    }
                }
                if (!victims.isEmpty()) {
                    d.beginTransaction();
                    try {
                        for (String[] v : victims) {
                            d.execSQL("DELETE FROM tiles WHERE layer_key=? AND z=? AND x=? AND y=?", new Object[]{ v[0], v[1], v[2], v[3] });
                        }
                        d.setTransactionSuccessful();
                    } finally {
                        d.endTransaction();
                    }
                }
            } catch (Exception ignored) { }
        }
    }

    public String createPack(JSONObject spec) throws Exception {
        String provider = spec.optString("provider", "amap");
        List<String> layerKeys = TileGridMath.layerKeysForProvider(provider);
        if (layerKeys.isEmpty()) throw new Exception("未知的离线底图类型：" + provider);
        int minZ = spec.optInt("minZ", 10), maxZ = spec.optInt("maxZ", 16);
        double minLon = spec.optDouble("minLon", 0), minLat = spec.optDouble("minLat", 0);
        double maxLon = spec.optDouble("maxLon", 0), maxLat = spec.optDouble("maxLat", 0);
        String name = spec.optString("name", "离线地图包").trim();
        if (name.isEmpty()) name = "离线地图包 " + (System.currentTimeMillis() % 10000);

        TileGridMath.Estimate est = TileGridMath.estimate(provider, minLon, minLat, maxLon, maxLat, minZ, maxZ);
        if (est.error != null) throw new Exception(est.error);

        String id = UUID.randomUUID().toString();
        long now = System.currentTimeMillis();
        synchronized (dbLock) {
            ContentValues cv = new ContentValues();
            cv.put("id", id);
            cv.put("name", name.length() > 60 ? name.substring(0, 60) : name);
            cv.put("provider", provider);
            cv.put("min_z", minZ); cv.put("max_z", maxZ);
            cv.put("min_lon", Math.min(minLon, maxLon)); cv.put("max_lon", Math.max(minLon, maxLon));
            cv.put("min_lat", Math.min(minLat, maxLat)); cv.put("max_lat", Math.max(minLat, maxLat));
            cv.put("total", est.totalTiles);
            cv.put("done", 0); cv.put("bytes", 0);
            cv.put("status", "running");
            cv.put("created_at", now); cv.put("updated_at", now);
            db().insert("packs", null, cv);
            synchronized (desired) { desired.put(id, "running"); }
        }
        final String packId = id;
        worker.execute(() -> runPack(packId));
        return id;
    }

    private void runPack(String packId) {
        try {
            PackRow info = loadPackRow(packId);
            if (info == null) return;
            String provider = info.provider;
            List<String> layerKeys = TileGridMath.layerKeysForProvider(provider);
            int minZ = info.min_z, maxZ = info.max_z;
            double minLon = info.min_lon, minLat = info.min_lat, maxLon = info.max_lon, maxLat = info.max_lat;

            int seq = 0;
            boolean stopRequested = false;
            int cellCounter = 0;

            for (int z = minZ; z <= maxZ && !stopRequested; z++) {
                int[] r = TileGridMath.tileRange(z, minLon, minLat, maxLon, maxLat);
                for (int x = r[0]; x <= r[2] && !stopRequested; x++) {
                    for (int y = r[1]; y <= r[3]; y++) {
                        // 检查运行状态与容量闸
                        String want;
                        synchronized (desired) { want = desired.get(packId); }
                        if (!"running".equals(want) || !isPackRunningInDb(packId)) {
                            stopRequested = true;
                            break;
                        }
                        if (dbFileBytes() > packCacheMb * 1024L * 1024L || !hasFreeDiskSpace(300L * 1024 * 1024)) {
                            updatePackStatus(packId, "error", "离线存储已达容量上限或手机剩余空间不足，请先清理");
                            return;
                        }

                        boolean allPresent = true;
                        for (String layerKey : layerKeys) {
                            byte[] existing;
                            synchronized (dbLock) { existing = queryTile(db(), layerKey, z, x, y, false); }
                            if (existing != null) continue;
                            byte[] data = fetchUpstreamWithRetry(layerKey, z, x, y, seq++);
                            if (data != null) {
                                putTile(layerKey, z, x, y, data);
                            } else {
                                allPresent = false;
                            }
                        }
                        if (allPresent) {
                            linkPackCells(packId, layerKeys, z, x, y);
                        }
                        cellCounter++;
                        if (cellCounter % 4 == 0) refreshPackProgress(packId);
                    }
                }
            }
            refreshPackProgress(packId);
            if (!stopRequested) {
                // 再补一轮失败格（最多 2 轮重试补齐漏网瓦片）
                for (int round = 0; round < 2; round++) {
                    boolean stillWanted;
                    synchronized (desired) { stillWanted = "running".equals(desired.get(packId)); }
                    if (!stillWanted) break;
                    long missing = countMissingLinks(packId, layerKeys);
                    if (missing == 0) break;
                    fillMissingLinks(packId, layerKeys, minZ, maxZ, minLon, minLat, maxLon, maxLat);
                    refreshPackProgress(packId);
                }
                long done = queryLong("SELECT COALESCE(SUM(done),0) FROM packs WHERE id=?", packId);
                long total = queryLong("SELECT COALESCE(SUM(total),0) FROM packs WHERE id=?", packId);
                String st = (done >= total && total > 0) ? "done" : "partial";
                String err = "done".equals(st) ? null : "部分瓦片下载失败，可点「继续补齐」";
                synchronized (dbLock) {
                    ContentValues cv = new ContentValues();
                    cv.put("status", st);
                    if (err == null) cv.putNull("error"); else cv.put("error", err);
                    cv.put("updated_at", System.currentTimeMillis());
                    db().update("packs", cv, "id=?", new String[]{ packId });
                }
            synchronized (desired) { desired.remove(packId); }
            }
        } catch (Exception e) {
            updatePackStatus(packId, "error", "下载异常：" + e.getMessage());
        }
    }

    private static final class PackRow {
        String provider;
        int min_z, max_z;
        double min_lon, min_lat, max_lon, max_lat;
    }

    private PackRow loadPackRow(String packId) {
        synchronized (dbLock) {
            try (Cursor c = db().rawQuery("SELECT provider, min_z, max_z, min_lon, min_lat, max_lon, max_lat FROM packs WHERE id=?",
                    new String[]{ packId })) {
                if (!c.moveToFirst()) return null;
                PackRow r = new PackRow();
                r.provider = c.getString(0);
                r.min_z = c.getInt(1); r.max_z = c.getInt(2);
                r.min_lon = c.getDouble(3); r.min_lat = c.getDouble(4);
                r.max_lon = c.getDouble(5); r.max_lat = c.getDouble(6);
                return r;
            } catch (Exception e) { return null; }
        }
    }

    private byte[] fetchUpstreamWithRetry(String layerKey, int z, int x, int y, int seq) {
        String url = TileGridMath.buildUpstreamUrl(AppRuntime.getServerOrigin(), layerKey, z, x, y, seq);
        for (int attempt = 0; attempt < 2; attempt++) {
            HttpURLConnection conn = null;
            try {
                Map<String, String> h = new HashMap<>();
                h.put("Accept", "image/avif,image/webp,image/png,image/*,*/*;q=0.8");
                if (url.contains("/tdt/")) h.put("Referer", "https://julyyunna.art/");
                conn = AppRuntime.openConnection(url, "GET", h, 10000, 15000);
                int code = conn.getResponseCode();
                if (code == 200) {
                    byte[] b = AppRuntime.readAll(conn.getInputStream(), 2_000_000);
                    if (b.length >= 16) return b;
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
            try { Thread.sleep(600L); } catch (InterruptedException ignored) { }
        }
        return null;
    }

    private void fillMissingLinks(String packId, List<String> layerKeys, int minZ, int maxZ,
                                  double minLon, double minLat, double maxLon, double maxLat) throws Exception {
        int seq = 5000;
        for (int z = minZ; z <= maxZ; z++) {
            int[] r = TileGridMath.tileRange(z, minLon, minLat, maxLon, maxLat);
            for (int x = r[0]; x <= r[2]; x++) {
                for (int y = r[1]; y <= r[3]; y++) {
                    synchronized (desired) { if (!"running".equals(desired.get(packId))) return; }
                    boolean cellOk = true;
                    for (String layerKey : layerKeys) {
                        boolean present;
                        synchronized (dbLock) { present = hasTile(db(), layerKey, z, x, y); }
                        if (!present) {
                            byte[] b = fetchUpstreamWithRetry(layerKey, z, x, y, seq++);
                            if (b != null) putTile(layerKey, z, x, y, b);
                            else cellOk = false;
                        }
                    }
                    if (cellOk) linkPackCells(packId, layerKeys, z, x, y);
                }
            }
        }
    }

    private void linkPackCells(String packId, List<String> layerKeys, int z, int x, int y) {
        synchronized (dbLock) {
            try {
                SQLiteDatabase d = db();
                d.beginTransaction();
                try {
                    for (String layerKey : layerKeys) {
                        if (!hasTile(d, layerKey, z, x, y)) throw new IllegalStateException("tile not stored");
                        ContentValues cv = new ContentValues();
                        cv.put("pack_id", packId); cv.put("layer_key", layerKey);
                        cv.put("z", z); cv.put("x", x); cv.put("y", y);
                        d.insertWithOnConflict("pack_tiles", null, cv, SQLiteDatabase.CONFLICT_IGNORE);
                    }
                    d.setTransactionSuccessful();
                } finally {
                    d.endTransaction();
                }
            } catch (Exception ignored) { /* 某子层未入库则不关联该格，留待补齐轮重试 */ }
        }
    }

    private long countMissingLinks(String packId, List<String> layerKeys) {
        // 估算差值由 done < total 表达；这里只读 DB 剩余差值大小
        long total = queryLong("SELECT COALESCE(SUM(total),0) FROM packs WHERE id=?", packId);
        long done = queryLong("SELECT COALESCE(SUM(done),0) FROM packs WHERE id=?", packId);
        return Math.max(0, total - done);
    }

    private void refreshPackProgress(String packId) {
        synchronized (dbLock) {
            SQLiteDatabase d = db();
            d.execSQL("UPDATE packs SET done=(SELECT COUNT(*) FROM pack_tiles WHERE pack_id=?), " +
                    "bytes=(SELECT COALESCE(SUM(LENGTH(t.data)),0) FROM pack_tiles pt JOIN tiles t ON t.layer_key=pt.layer_key AND t.z=pt.z AND t.x=pt.x AND t.y=pt.y WHERE pt.pack_id=?), " +
                    "updated_at=? WHERE id=?",
                new Object[]{ packId, packId, System.currentTimeMillis(), packId });
        }
    }

    private void updatePackStatus(String packId, String status, String error) {
        synchronized (dbLock) {
            ContentValues cv = new ContentValues();
            cv.put("status", status);
            if (error == null) cv.putNull("error"); else cv.put("error", error);
            cv.put("updated_at", System.currentTimeMillis());
            db().update("packs", cv, "id=?", new String[]{ packId });
        }
    }

    private boolean isPackRunningInDb(String packId) {
        synchronized (dbLock) {
            return "running".equals(queryString("SELECT status FROM packs WHERE id=?", packId));
        }
    }

    private long dbFileBytes() {
        try { return helper.getReadableDatabase().getPath() != null ? new File(helper.getReadableDatabase().getPath()).length() : 0; }
        catch (Exception e) { return 0; }
    }

    private boolean hasFreeDiskSpace(long minBytes) {
        try {
            android.os.StatFs st = new android.os.StatFs(AppRuntime.context().getFilesDir().getAbsolutePath());
            return st.getAvailableBytes() >= minBytes;
        } catch (Exception e) { return true; }
    }

    public void pausePack(String id) {
        synchronized (desired) { desired.put(id, "paused"); }
        updatePackStatus(id, "paused", null);
    }

    public void resumePack(String id) {
        synchronized (desired) { desired.put(id, "running"); }
        updatePackStatus(id, "running", null);
        worker.execute(() -> runPack(id));
    }

    public boolean deletePack(String id) {
        synchronized (desired) { desired.put(id, "paused"); }
        synchronized (dbLock) {
            SQLiteDatabase d = db();
            d.beginTransaction();
            try {
                d.execSQL("DELETE FROM pack_tiles WHERE pack_id=?", new Object[]{ id });
                d.execSQL("DELETE FROM packs WHERE id=?", new Object[]{ id });
                d.setTransactionSuccessful();
            } finally {
                d.endTransaction();
            }
        }
        // 清理没有任何包引用、且超出浏览自动缓存预算的孤立瓦片（保留预算内的共享浏览缓存不浪费已下载流量）
        worker.execute(this::trimAutoCache);
        return true;
    }

    public long clearUnreferencedTiles() {
        long freed = 0;
        synchronized (dbLock) {
            SQLiteDatabase d = db();
            try (Cursor c = d.rawQuery("SELECT LENGTH(t.data) FROM tiles t WHERE NOT EXISTS (" +
                    "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)", null)) {
                while (c.moveToNext()) freed += c.getLong(0);
            }
            d.execSQL("DELETE FROM tiles WHERE NOT EXISTS (" +
                "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)");
        }
        return freed;
    }

    public JSONArray listPacks() {
        JSONArray arr = new JSONArray();
        synchronized (dbLock) {
            try (Cursor c = db().rawQuery(
                    "SELECT id, name, provider, min_z, max_z, min_lon, min_lat, max_lon, max_lat, total, done, bytes, status, error, created_at, updated_at " +
                        "FROM packs ORDER BY created_at DESC", null)) {
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    try {
                        o.put("id", c.getString(0));
                        o.put("name", c.getString(1));
                        o.put("provider", c.getString(2));
                        o.put("minZ", c.getInt(3)); o.put("maxZ", c.getInt(4));
                        o.put("minLon", c.getDouble(5)); o.put("minLat", c.getDouble(6));
                        o.put("maxLon", c.getDouble(7)); o.put("maxLat", c.getDouble(8));
                        o.put("total", c.getLong(9)); o.put("done", c.getLong(10));
                        o.put("bytes", c.getLong(11));
                        o.put("status", c.getString(12));
                        if (!c.isNull(13)) o.put("error", c.getString(13));
                        o.put("createdAt", c.getLong(14)); o.put("updatedAt", c.getLong(15));
                        arr.put(o);
                    } catch (Exception ignored) { }
                }
            } catch (Exception ignored) { }
        }
        return arr;
    }

    public JSONObject stats() {
        JSONObject o = new JSONObject();
        long tilesCount = 0, totalBytes = 0, autoBytes = 0;
        synchronized (dbLock) {
            try {
                SQLiteDatabase d = db();
                tilesCount = queryLong("SELECT COUNT(*) FROM tiles", null);
                totalBytes = queryLong("SELECT COALESCE(SUM(LENGTH(data)),0) FROM tiles", null);
                try (Cursor c = d.rawQuery("SELECT COALESCE(SUM(LENGTH(t.data)),0) FROM tiles t WHERE NOT EXISTS (" +
                        "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)", null)) {
                    if (c.moveToFirst()) autoBytes = c.getLong(0);
                }
            } catch (Exception ignored) { }
        }
        try {
            o.put("tileCount", tilesCount);
            o.put("totalBytes", totalBytes);
            o.put("autoBytes", autoBytes);
            o.put("packBytes", Math.max(0, totalBytes - autoBytes));
            o.put("dbBytes", dbFileBytes());
            o.put("autoCacheMb", autoCacheMb);
            o.put("packCacheMb", packCacheMb);
            o.put("autoCacheEnabled", autoCacheEnabled);
            o.put("photoCacheBytes", PhotoCacheManager.get().getTotalBytes());
            android.os.StatFs st = new android.os.StatFs(AppRuntime.context().getFilesDir().getAbsolutePath());
            o.put("freeDiskBytes", st.getAvailableBytes());
        } catch (Exception ignored) { }
        return o;
    }

    private long queryLong(String sql, String arg) {
        try (Cursor c = db().rawQuery(sql, arg != null ? new String[]{ arg } : null)) {
            return c.moveToFirst() ? c.getLong(0) : 0;
        } catch (Exception e) { return 0; }
    }

    private String queryString(String sql, String arg) {
        try (Cursor c = db().rawQuery(sql, arg != null ? new String[]{ arg } : null)) {
            return c.moveToFirst() ? c.getString(0) : null;
        } catch (Exception e) { return null; }
    }
}
