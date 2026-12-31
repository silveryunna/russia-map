package art.julyyunna.niuma;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import java.io.File;
import java.net.HttpURLConnection;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * 原生离线瓦片库与后台下载执行器（W1-Pro 改造，替代旧同步拦截网络模型）：
 *  - 职责单一：本地 SQLite 瓦片字节读写（tiles.niuma.local 只读本地库）+ JS 算好清单后的后台瓦片下载执行 + 浏览缓存/离线包存储治理；
 *  - 不再为在线浏览做同步 HTTP 代理（在线瓦片由 OfflineTileLayer 的 <img> 浏览器原生网络栈拉流）；
 *  - 铁律：HTTP 网络下载绝不持有 dbLock（下载在锁外做，仅毫秒级写库时进锁），后台下载绝不拖慢前台本地读图；
 *  - F1 真队列状态机：入队 queued（带真实队列位置）→ 并发上限内 running → paused/done/partial/error/outdated；
 *    下载线程池与维护清理线程池分池，清理不堵下载；物理下载并发与礼貌限速集中常量可调；
 *  - B2：缓存格式 v4 一次性清空旧错位高德 amap:s7 / 腾讯 tencent 离线瓦片与关联并把对应包置 outdated 待重新下载；
 *  - C1 + MapLibre 法则：删包只删除「该包引用且不被其它包引用」的独占瓦片行（临时表 SQL 差集删除，不动无主浏览缓存），后台异步 VACUUM 回收文件；
 *    容量预算以离线包去重占用优先，浏览自动缓存额度 = min(用户浏览缓存上限, max(0, 总预算 - 离线包占用))，绝不反客为主挤死离线包；
 *  - 全部瓦片写入与读取过 TileImageValidator 魔数/完整性双闸；坏行命中即清并精确回写关联离线包进度。
 */
public final class OfflineTileManager {
    private static final String DB_NAME = "niuma_offline_tiles.db";
    private static final long MB = 1024L * 1024L;
    private static final long MIN_FREE_DISK_BYTES = 300L * MB;
    private static final int MAX_RUNNING_PACKS = 2;      // 同时处于 running 的离线包数上限（其余真实 queued）
    private static final int DOWNLOAD_THREADS = 3;       // 全局物理瓦片下载并发线程数（温和防触发上游限流）
    private static final int BATCH_CELLS = 18;           // 每批并发等待的格子数（分批汇报进度与响应暂停）
    private static final long TDT_THROTTLE_MS = 150L;    // 天地图每张下载后的线程礼貌间隔（3 线程合计约 8~10 req/s）
    private static final long OTHER_THROTTLE_MS = 30L;   // 其它 CDN 每张间隔
    private static final long MAX_TOTAL_TILES = 20000L;  // 单包瓦片总张数硬上限

    private static volatile OfflineTileManager instance;

    private final Helper helper;
    // 物理瓦片下载池（锁外跑 HTTP）
    private final ExecutorService downloadExecutor = Executors.newFixedThreadPool(DOWNLOAD_THREADS, r -> {
        Thread t = new Thread(r, "niuma-tile-dl"); t.setDaemon(true); return t;
    });
    // 包协调器池（同时最多 MAX_RUNNING_PACKS 个在跑）
    private final ExecutorService coordinatorExecutor = Executors.newFixedThreadPool(MAX_RUNNING_PACKS, r -> {
        Thread t = new Thread(r, "niuma-pack-coord"); t.setDaemon(true); return t;
    });
    // 独立维护池（LRU 清理 / VACUUM，绝不堵下载）
    private final ExecutorService maintenanceExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "niuma-tile-maint"); t.setDaemon(true); return t;
    });

    private final Object queueLock = new Object();
    private final List<String> queueOrder = new ArrayList<>();   // queued 顺序
    private final Set<String> runningIds = new HashSet<>();      // 正在 coordinator 中执行的包
    private final Map<String, String> desired = new HashMap<>(); // 内存期望状态 queued/running/paused（循环内不查 SQL）

    private final Object dbLock = new Object();
    private long autoCacheMb = 300L;   // 浏览自动缓存用户上限（MB），受总预算扣减约束
    private long packCacheMb = 2048L;  // 瓦片存储总预算（MB）
    private boolean autoCacheEnabled = true;

    private static final class Helper extends SQLiteOpenHelper {
        Helper(Context ctx) { super(ctx, DB_NAME, null, 2); }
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
                "status TEXT NOT NULL DEFAULT 'queued', error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, " +
                "runs_json TEXT, layers_json TEXT, kind TEXT NOT NULL DEFAULT 'bbox')");
            db.execSQL("CREATE TABLE IF NOT EXISTS pack_tiles (" +
                "pack_id TEXT NOT NULL, layer_key TEXT NOT NULL, z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, " +
                "PRIMARY KEY(pack_id, layer_key, z, x, y)) WITHOUT ROWID");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_pt_pack ON pack_tiles(pack_id)");
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_pt_tile ON pack_tiles(layer_key, z, x, y)");
        }
        @Override
        public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
            if (oldVersion < 2) {
                try { db.execSQL("ALTER TABLE packs ADD COLUMN runs_json TEXT"); } catch (Exception ignored) { }
                try { db.execSQL("ALTER TABLE packs ADD COLUMN layers_json TEXT"); } catch (Exception ignored) { }
                try { db.execSQL("ALTER TABLE packs ADD COLUMN kind TEXT NOT NULL DEFAULT 'bbox'"); } catch (Exception ignored) { }
            }
        }
    }

    private OfflineTileManager() {
        Context ctx = AppRuntime.context();
        helper = new Helper(ctx);
        String prefsPkg = ctx.getSharedPreferences("niuma_offline_cfg", Context.MODE_PRIVATE).getString("cfg", null);
        if (prefsPkg != null) {
            try {
                JSONObject o = new JSONObject(prefsPkg);
                autoCacheMb = Math.max(50, Math.min(2048, o.optLong("autoCacheMb", 300)));
                packCacheMb = Math.max(256, Math.min(10240, o.optLong("packCacheMb", 2048)));
                autoCacheEnabled = o.optBoolean("autoCacheEnabled", true);
            } catch (Exception ignored) { }
        }
        // 上次进程退出遗留的 running / queued 统一标 paused（用户点继续或 resume 后重新入队，绝不出现无人推进的假 running）
        try (SQLiteDatabase db = helper.getReadableDatabase()) {
            db.execSQL("UPDATE packs SET status='paused' WHERE status='running' OR status='queued'");
        } catch (Exception ignored) { }
        migrateCacheFormat(ctx);
    }

    private void migrateCacheFormat(Context ctx) {
        final int CACHE_FORMAT_VERSION = 4;
        android.content.SharedPreferences prefs = ctx.getSharedPreferences("niuma_offline_cfg", Context.MODE_PRIVATE);
        int ver = prefs.getInt("cache_format_version", 1);
        if (ver >= CACHE_FORMAT_VERSION) return;
        boolean migrated = false;
        try {
            synchronized (dbLock) {
                SQLiteDatabase d = db();
                d.beginTransaction();
                try {
                    if (ver < 2) {
                        d.execSQL("DELETE FROM pack_tiles WHERE layer_key='amap' OR pack_id IN (SELECT id FROM packs WHERE provider='amap')");
                        ContentValues pv = new ContentValues();
                        pv.put("done", 0); pv.put("bytes", 0); pv.put("status", "outdated");
                        pv.put("error", "底图已升级为高德标准地图，旧缓存样式不再使用，请重新缓存");
                        pv.put("updated_at", System.currentTimeMillis());
                        d.update("packs", pv, "provider='amap'", null);
                        d.execSQL("DELETE FROM tiles WHERE layer_key='amap'");
                    }
                    if (ver < 3) {
                        d.execSQL("DELETE FROM pack_tiles WHERE layer_key IN ('tdt:vec_w','tdt:cva_w') OR pack_id IN (SELECT id FROM packs WHERE provider='tianditu')");
                        d.execSQL("DELETE FROM tiles WHERE layer_key IN ('tdt:vec_w','tdt:cva_w')");
                        ContentValues tv = new ContentValues();
                        tv.put("done", 0); tv.put("bytes", 0); tv.put("status", "outdated");
                        tv.put("error", "天地图缓存已升级并清理旧坏数据，请重新下载");
                        tv.put("updated_at", System.currentTimeMillis());
                        d.update("packs", tv, "provider='tianditu'", null);
                    }
                    if (ver < 4) {
                        // B2 拍板：旧版高德/腾讯离线包用 WGS 经纬度算瓦片网格导致 GCJ 网格错位，清空旧瓦片与关联重下（彻底不残留错位瓦片）
                        d.execSQL("DELETE FROM tiles WHERE layer_key IN ('amap:s7','amap','tencent')");
                        d.execSQL("DELETE FROM pack_tiles WHERE layer_key IN ('amap:s7','amap','tencent')");
                        ContentValues cv = new ContentValues();
                        cv.put("done", 0); cv.put("bytes", 0); cv.put("status", "outdated"); cv.putNull("runs_json");
                        cv.put("error", "底图瓦片网格已校准升级，旧离线包已清空，请点击「重新下载」获取正确范围");
                        cv.put("updated_at", System.currentTimeMillis());
                        d.update("packs", cv, "provider IN ('amap','tencent')", null);
                        // 旧 runs_json 不存在的包若其它源也缺清单，标 outdated 由前端重算 runs 续传
                    }
                    d.setTransactionSuccessful();
                } finally {
                    d.endTransaction();
                }

                // 清扫浏览无主缓存中残留的非法非图片/截断坏行（游标读完后批量删）
                List<String[]> badRows = new ArrayList<>();
                try (Cursor c = d.rawQuery("SELECT t.layer_key, t.z, t.x, t.y, t.data FROM tiles t WHERE NOT EXISTS (" +
                        "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)", null)) {
                    while (c.moveToNext()) {
                        byte[] blob = c.getBlob(4);
                        if (!TileImageValidator.isValidTileBytes(blob)) {
                            badRows.add(new String[]{ c.getString(0), String.valueOf(c.getInt(1)), String.valueOf(c.getInt(2)), String.valueOf(c.getInt(3)) });
                        }
                    }
                }
                for (String[] r : badRows) {
                    try { d.delete("tiles", "layer_key=? AND z=? AND x=? AND y=?", r); } catch (Exception ignored) { }
                }
            }
            migrated = true;
        } catch (Exception ignored) { }
        if (migrated) prefs.edit().putInt("cache_format_version", CACHE_FORMAT_VERSION).apply();
    }

    public static synchronized OfflineTileManager get() {
        if (instance == null) instance = new OfflineTileManager();
        return instance;
    }

    private void saveCfg() {
        JSONObject o = new JSONObject();
        try {
            o.put("autoCacheMb", autoCacheMb); o.put("packCacheMb", packCacheMb); o.put("autoCacheEnabled", autoCacheEnabled);
        } catch (Exception ignored) { }
        AppRuntime.context().getSharedPreferences("niuma_offline_cfg", Context.MODE_PRIVATE).edit().putString("cfg", o.toString()).apply();
    }

    public void setSettings(Boolean autoEnabled, Long autoMb, Long packMb) {
        if (autoEnabled != null) autoCacheEnabled = autoEnabled;
        if (autoMb != null) autoCacheMb = Math.max(50, Math.min(2048, autoMb));
        if (packMb != null) packCacheMb = Math.max(256, Math.min(10240, packMb));
        saveCfg();
        maintenanceExecutor.execute(this::trimAutoCache);
    }

    private SQLiteDatabase db() { return helper.getWritableDatabase(); }

    private byte[] queryTile(SQLiteDatabase db, String layerKey, int z, int x, int y, boolean touch) {
        byte[] found = null;
        try (Cursor c = db.rawQuery("SELECT data FROM tiles WHERE layer_key=? AND z=? AND x=? AND y=?",
                new String[]{ layerKey, String.valueOf(z), String.valueOf(x), String.valueOf(y) })) {
            if (c.moveToFirst()) found = c.getBlob(0);
        } catch (Exception ignored) { }
        if (found == null) return null;
        if (!TileImageValidator.isValidTileBytes(found)) {
            purgeInvalidTile(db, layerKey, z, x, y);
            return null;
        }
        if (touch) {
            try {
                ContentValues cv = new ContentValues();
                cv.put("last_access", System.currentTimeMillis());
                db.update("tiles", cv, "layer_key=? AND z=? AND x=? AND y=?",
                    new String[]{ layerKey, String.valueOf(z), String.valueOf(x), String.valueOf(y) });
            } catch (Exception ignored) { }
        }
        return found;
    }

    /** 只判断是否存在的主键快查：绝不 SELECT data 读图片 BLOB 进内存（替代旧 hasTile→queryTile 读全图） */
    private boolean hasTileFast(SQLiteDatabase d, String layerKey, int z, int x, int y) {
        try (Cursor c = d.rawQuery("SELECT 1 FROM tiles WHERE layer_key=? AND z=? AND x=? AND y=?",
                new String[]{ layerKey, String.valueOf(z), String.valueOf(x), String.valueOf(y) })) {
            return c.moveToFirst();
        } catch (Exception e) { return false; }
    }

    /** 本地缓存读取入口（供 tiles.niuma.local 拦截）：只读本地 SQLite + 魔数校验自愈，绝不发起网络请求 */
    public byte[] readCachedTile(String layerKey, int z, int x, int y) {
        if (!TilePackPlan.isAllowedLayerKey(layerKey) || z < 0 || z > 19 || x < 0 || y < 0) return null;
        synchronized (dbLock) {
            return queryTile(db(), layerKey, z, x, y, true);
        }
    }

    /** 浏览自动缓存后台入库（字节已由 JS fetch 拉取；此处魔数二次校验 + 按 MapLibre 预算异步 LRU） */
    public boolean putBrowseCachedTile(String layerKey, int z, int x, int y, byte[] bytes) {
        if (!TilePackPlan.isAllowedLayerKey(layerKey) || z < 0 || z > 19 || x < 0 || y < 0) return false;
        boolean ok = putTile(layerKey, z, x, y, bytes);
        if (ok && autoCacheEnabled) maintenanceExecutor.execute(this::trimAutoCache);
        return ok;
    }

    /**
     * 微批命中键查询（hasTiles 桥调用）：只 SELECT 坐标键不读图片字节。
     * 按 (layerKey, z) 分组用范围查询一次拉取该组 x 范围内的坐标键过滤，避免逐瓦片数百次 SQL。
     * 返回 JSONArray，每项为 [layerKey, z, x, y]。
     */
    public JSONArray hasTilesBatch(JSONArray items) {
        JSONArray out = new JSONArray();
        if (items == null || items.length() == 0) return out;
        try {
            // 分组：groupKey = layerKey + '\n' + z -> list of [x,y,原索引]
            Map<String, List<long[]>> groups = new HashMap<>();
            Map<String, String> groupLayer = new HashMap<>();
            Map<String, Integer> groupZ = new HashMap<>();
            for (int i = 0; i < items.length() && i < 2000; i++) {
                JSONArray it = items.optJSONArray(i);
                if (it == null || it.length() < 4) continue;
                String lk = it.optString(0);
                int z = it.optInt(1, -1), x = it.optInt(2, -1), y = it.optInt(3, -1);
                if (!TilePackPlan.isAllowedLayerKey(lk) || z < 0 || x < 0 || y < 0) continue;
                String gk = lk + "\n" + z;
                groupLayer.put(gk, lk); groupZ.put(gk, z);
                if (!groups.containsKey(gk)) groups.put(gk, new ArrayList<long[]>());
                groups.get(gk).add(new long[]{ x, y });
            }
            synchronized (dbLock) {
                SQLiteDatabase d = db();
                for (Map.Entry<String, List<long[]>> e : groups.entrySet()) {
                    String lk = groupLayer.get(e.getKey());
                    int z = groupZ.get(e.getKey());
                    List<long[]> pts = e.getValue();
                    long minX = Long.MAX_VALUE, maxX = Long.MIN_VALUE;
                    Set<Long> wantPair = new HashSet<>(); // x * 4194304 + y 复合键（z<=19 时 y<2^19=524288 < 4194304，安全）
                    long packMul = 4194304L;
                    for (long[] p : pts) {
                        minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
                        wantPair.add(p[0] * packMul + p[1]);
                    }
                    // 防超大跨度范围一次拉太多：跨度过大时退化为逐点 SELECT 1
                    if (maxX - minX <= 200000L) {
                        Set<Long> foundPair = new HashSet<>();
                        try (Cursor c = d.rawQuery("SELECT x, y FROM tiles WHERE layer_key=? AND z=? AND x>=? AND x<=?",
                                new String[]{ lk, String.valueOf(z), String.valueOf(minX), String.valueOf(maxX) })) {
                            while (c.moveToNext()) {
                                long pair = c.getLong(0) * packMul + c.getLong(1);
                                if (wantPair.contains(pair)) foundPair.add(pair);
                            }
                        }
                        for (long[] p : pts) {
                            if (foundPair.contains(p[0] * packMul + p[1])) {
                                JSONArray row = new JSONArray();
                                row.put(lk); row.put(z); row.put((int) p[0]); row.put((int) p[1]);
                                out.put(row);
                            }
                        }
                    } else {
                        for (long[] p : pts) {
                            if (hasTileFast(d, lk, z, (int) p[0], (int) p[1])) {
                                JSONArray row = new JSONArray();
                                row.put(lk); row.put(z); row.put((int) p[0]); row.put((int) p[1]);
                                out.put(row);
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) { }
        return out;
    }

    private void purgeInvalidTile(SQLiteDatabase d, String layerKey, int z, int x, int y) {
        List<String> affectedPacks = new ArrayList<>();
        String[] args = new String[]{ layerKey, String.valueOf(z), String.valueOf(x), String.valueOf(y) };
        try (Cursor c = d.rawQuery("SELECT DISTINCT pack_id FROM pack_tiles WHERE layer_key=? AND z=? AND x=? AND y=?", args)) {
            while (c.moveToNext()) affectedPacks.add(c.getString(0));
        } catch (Exception ignored) { }
        try {
            d.delete("tiles", "layer_key=? AND z=? AND x=? AND y=?", args);
            d.delete("pack_tiles", "layer_key=? AND z=? AND x=? AND y=?", args);
        } catch (Exception ignored) { }
        for (String pid : affectedPacks) {
            refreshPackProgress(pid);
            try {
                d.execSQL("UPDATE packs SET status='partial', error='部分瓦片缓存损坏已自动清理，请点「继续补齐」重新下载' WHERE id=? AND status='done' AND done < total",
                    new Object[]{ pid });
            } catch (Exception ignored) { }
        }
    }

    private boolean putTile(String layerKey, int z, int x, int y, byte[] data) {
        if (!TileImageValidator.isValidTileBytes(data)) return false;
        synchronized (dbLock) {
            try {
                SQLiteDatabase d = db();
                ContentValues cv = new ContentValues();
                cv.put("layer_key", layerKey); cv.put("z", z); cv.put("x", x); cv.put("y", y);
                cv.put("data", data); cv.put("last_access", System.currentTimeMillis());
                d.insertWithOnConflict("tiles", null, cv, SQLiteDatabase.CONFLICT_REPLACE);
                return true;
            } catch (Exception e) { return false; }
        }
    }

    // MapLibre 容量法则：浏览缓存额度 = min(用户浏览上限, max(0, 总预算 - 离线包去重占用))；离线包瓦片永不参与 LRU 淘汰
    private void trimAutoCache() {
        if (!autoCacheEnabled) return;
        synchronized (dbLock) {
            try {
                SQLiteDatabase d = db();
                long totalBudget = packCacheMb * MB;
                long packUsedBytes = queryLong(
                    "SELECT COALESCE(SUM(LENGTH(t.data)),0) FROM tiles t WHERE EXISTS (" +
                    "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)");
                long ambientCap = OfflineTilePolicy.ambientBudgetBytes(totalBudget, packUsedBytes, autoCacheMb * MB);
                long curBytes = queryLong(
                    "SELECT COALESCE(SUM(LENGTH(t.data)),0) FROM tiles t WHERE NOT EXISTS (" +
                    "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)");
                if (curBytes <= ambientCap) return;
                List<String[]> victims = new ArrayList<>();
                try (Cursor c = d.rawQuery(
                        "SELECT t.layer_key, t.z, t.x, t.y, LENGTH(t.data) FROM tiles t WHERE NOT EXISTS (" +
                            "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y) " +
                            "ORDER BY t.last_access ASC LIMIT 20000", null)) {
                    while (c.moveToNext() && curBytes > ambientCap) {
                        curBytes -= c.getLong(4);
                        victims.add(new String[]{ c.getString(0), c.getString(1), c.getString(2), c.getString(3) });
                    }
                }
                if (!victims.isEmpty()) {
                    d.beginTransaction();
                    try {
                        for (String[] v : victims) d.delete("tiles", "layer_key=? AND z=? AND x=? AND y=?", v);
                        d.setTransactionSuccessful();
                    } finally { d.endTransaction(); }
                }
            } catch (Exception ignored) { }
        }
    }

    public long clearLayerTileCache(String layerKey) {
        if (!TilePackPlan.isAllowedLayerKey(layerKey)) return 0L;
        long freed;
        synchronized (dbLock) {
            SQLiteDatabase d = db();
            freed = queryLong("SELECT COALESCE(SUM(LENGTH(data)),0) FROM tiles WHERE layer_key=?", layerKey);
            List<String> affectedPacks = new ArrayList<>();
            try (Cursor c = d.rawQuery("SELECT DISTINCT pack_id FROM pack_tiles WHERE layer_key=?", new String[]{ layerKey })) {
                while (c.moveToNext()) affectedPacks.add(c.getString(0));
            } catch (Exception ignored) { }
            d.delete("pack_tiles", "layer_key=?", new String[]{ layerKey });
            d.delete("tiles", "layer_key=?", new String[]{ layerKey });
            for (String pid : affectedPacks) {
                refreshPackProgress(pid);
                try {
                    d.execSQL("UPDATE packs SET status='partial', error='该图层缓存已手动清理，可点「继续补齐」补齐缺少瓦片' WHERE id=? AND status='done' AND done < total",
                        new Object[]{ pid });
                } catch (Exception ignored) { }
            }
        }
        maintenanceExecutor.execute(this::vacuumQuietly);
        return freed;
    }

    // ===== F1 离线包创建、队列调度与后台执行 =====

    private static final class LayerSpec {
        String layerKey;
        String template;
        List<String> subdomains = new ArrayList<>();
        long throttleMs;
    }

    private static final class ParsedPlan {
        List<long[]> runs = new ArrayList<>();
        List<LayerSpec> layers = new ArrayList<>();
        String runsJson;
        String layersJson;
    }

    private static ParsedPlan parsePlanJson(JSONObject spec) throws Exception {
        ParsedPlan pp = new ParsedPlan();
        JSONArray runsArr = spec.optJSONArray("runs");
        if (runsArr == null || runsArr.length() == 0) throw new Exception("离线包缺少瓦片范围清单（runs），请升级界面后重试");
        for (int i = 0; i < runsArr.length(); i++) {
            JSONArray r = runsArr.optJSONArray(i);
            if (r == null || r.length() < 4) continue;
            long z = r.optLong(0, -1), y = r.optLong(1, -1), x0 = r.optLong(2, -1), x1 = r.optLong(3, -1);
            if (z < 0 || z > 19 || y < 0 || x0 < 0 || x1 < x0 || (x1 - x0) > 100000) continue;
            pp.runs.add(new long[]{ z, y, x0, x1 });
        }
        JSONArray layersArr = spec.optJSONArray("layers");
        if (layersArr == null || layersArr.length() == 0) throw new Exception("离线包缺少子图层定义（layers）");
        for (int i = 0; i < layersArr.length(); i++) {
            JSONObject lo = layersArr.optJSONObject(i);
            if (lo == null) continue;
            String lk = lo.optString("layerKey", "");
            if (!TilePackPlan.isAllowedLayerKey(lk)) throw new Exception("非法离线瓦片图层：" + lk);
            String tpl = lo.optString("downloadTemplate", "");
            LayerSpec ls = new LayerSpec();
            ls.layerKey = lk; ls.template = tpl;
            ls.throttleMs = lk.startsWith("tdt:") ? TDT_THROTTLE_MS : OTHER_THROTTLE_MS;
            JSONArray subs = lo.optJSONArray("subdomains");
            if (subs != null) for (int j = 0; j < subs.length(); j++) ls.subdomains.add(subs.optString(j));
            // SSRF 白名单抽样验证渲染后的 URL
            String sample = TilePackPlan.renderUrl(tpl, lk, ls.subdomains, 10, 800, 400, 0);
            if (!TilePackPlan.isAllowedDownloadUrl(sample)) throw new Exception("离线瓦片 URL 模板不在安全白名单内：" + lk);
            pp.layers.add(ls);
        }
        if (pp.runs.isEmpty() || pp.layers.isEmpty()) throw new Exception("离线包瓦片清单为空");
        long cells = TilePackPlan.countCells(pp.runs);
        if (cells <= 0 || cells * pp.layers.size() > MAX_TOTAL_TILES) {
            throw new Exception("单包瓦片总张数超出上限（" + MAX_TOTAL_TILES + " 张）");
        }
        pp.runsJson = runsArr.toString();
        pp.layersJson = layersArr.toString();
        return pp;
    }

    public String createPack(JSONObject spec) throws Exception {
        ParsedPlan pp = parsePlanJson(spec);
        long cells = TilePackPlan.countCells(pp.runs);
        long total = cells * pp.layers.size();
        int minZ = spec.optInt("minZ", 10), maxZ = spec.optInt("maxZ", 16);
        double minLon = spec.optDouble("minLon", 0), minLat = spec.optDouble("minLat", 0);
        double maxLon = spec.optDouble("maxLon", 0), maxLat = spec.optDouble("maxLat", 0);
        String name = spec.optString("name", "离线地图包").trim();
        if (name.isEmpty()) name = "离线地图包 " + (System.currentTimeMillis() % 10000);
        String kind = "trip".equals(spec.optString("kind", "bbox")) ? "trip" : "bbox";

        String id = UUID.randomUUID().toString();
        long now = System.currentTimeMillis();
        synchronized (dbLock) {
            ContentValues cv = new ContentValues();
            cv.put("id", id);
            cv.put("name", name.length() > 60 ? name.substring(0, 60) : name);
            cv.put("provider", spec.optString("provider", "amap"));
            cv.put("min_z", minZ); cv.put("max_z", maxZ);
            cv.put("min_lon", Math.min(minLon, maxLon)); cv.put("max_lon", Math.max(minLon, maxLon));
            cv.put("min_lat", Math.min(minLat, maxLat)); cv.put("max_lat", Math.max(minLat, maxLat));
            cv.put("total", total); cv.put("done", 0); cv.put("bytes", 0);
            cv.put("status", "queued"); cv.putNull("error");
            cv.put("runs_json", pp.runsJson); cv.put("layers_json", pp.layersJson); cv.put("kind", kind);
            cv.put("created_at", now); cv.put("updated_at", now);
            db().insert("packs", null, cv);
        }
        synchronized (queueLock) {
            desired.put(id, "queued");
            queueOrder.add(id);
            scheduleNextLocked();
        }
        return id;
    }

    // 必须在持有 queueLock 时调用；把排队队列里的包按并发上限启动为 running
    private void scheduleNextLocked() {
        synchronized (queueLock) {
            Iterator<String> it = queueOrder.iterator();
            while (it.hasNext() && runningIds.size() < MAX_RUNNING_PACKS) {
                String id = it.next();
                String want = desired.get(id);
                if (!"queued".equals(want)) { it.remove(); continue; }
                it.remove();
                runningIds.add(id);
                desired.put(id, "running");
                coordinatorExecutor.execute(() -> runPackWithRuns(id));
            }
        }
    }

    private boolean isDesiredRunning(String id) {
        synchronized (queueLock) { return "running".equals(desired.get(id)); }
    }

    private void runPackWithRuns(String packId) {
        try {
            updatePackStatusIf(packId, "running", null, "status IN ('queued','running')");
            PackPersisted pp = loadPackPlan(packId);
            if (pp == null) return;
            List<long[]> cells = expandRunsToCells(pp.runs);
            boolean aborted = false;

            // 主轮 + 最多 2 轮补缺
            for (int round = 0; round <= 2; round++) {
                if (!isDesiredRunning(packId)) { aborted = true; break; }
                    List<long[]> todo = round == 0 ? cells : collectMissingCells(cells, pp.layers);
                if (todo.isEmpty()) break;
                for (int start = 0; start < todo.size(); start += BATCH_CELLS) {
                    if (!isDesiredRunning(packId)) { aborted = true; break; }
                    if (!hasFreeDiskSpace(MIN_FREE_DISK_BYTES)) {
                        updatePackStatusIf(packId, "error", "手机剩余存储空间不足 300MB，已安全停止（已下载部分保留，清理空间后可继续）", "status IN ('running')");
                        aborted = true;
                        break;
                    }
                    int end = Math.min(todo.size(), start + BATCH_CELLS);
                    List<long[]> batch = todo.subList(start, end);
                    runOneBatch(packId, batch, pp.layers, round * 100000L + start);
                    refreshPackProgress(packId);
                }
                if (aborted) break;
                if (collectMissingCells(cells, pp.layers).isEmpty()) break;
            }

            if (!aborted && isDesiredRunning(packId)) {
                refreshPackProgress(packId);
                long done = queryLong("SELECT COALESCE(SUM(done),0) FROM packs WHERE id=?", packId);
                long total = queryLong("SELECT COALESCE(SUM(total),0) FROM packs WHERE id=?", packId);
                String st = OfflineTilePolicy.completedStatus(done, total);
                String err = "done".equals(st) ? null : "部分瓦片下载失败，点「继续补齐」可断点续传";
                synchronized (dbLock) {
                    ContentValues cv = new ContentValues();
                    cv.put("status", st); cv.put("updated_at", System.currentTimeMillis());
                    if (err == null) cv.putNull("error"); else cv.put("error", err);
                    // 只有在用户未暂停的前提下才落最终态（防最后一批收尾时覆盖了 pause）
                    if ("running".equals(queryString("SELECT status FROM packs WHERE id=?", packId))) {
                        db().update("packs", cv, "id=?", new String[]{ packId });
                    }
                }
                synchronized (queueLock) { desired.remove(packId); }
            }
        } catch (Exception e) {
            updatePackStatusIf(packId, "error", "下载异常：" + (e.getMessage() != null ? e.getMessage() : "未知错误"), "status IN ('running','queued')");
        } finally {
            synchronized (queueLock) {
                runningIds.remove(packId);
                if ("running".equals(desired.get(packId))) desired.remove(packId);
            }
            scheduleNextLocked();
        }
    }

    private static List<long[]> expandRunsToCells(List<long[]> runs) {
        List<long[]> out = new ArrayList<>();
        for (long[] r : runs) {
            for (long x = r[2]; x <= r[3]; x++) out.add(new long[]{ r[0], x, r[1] }); // [z, x, y]
        }
        return out;
    }

    private List<long[]> collectMissingCells(List<long[]> cells, List<LayerSpec> layers) {
        // 批量按 (layerKey,z) 已有关联信息粗筛：用 pack_tiles 全表关联键集合在内存过滤（只读键不读 BLOB，<2 万行毫秒级）
        Set<String> linked = new HashSet<>();
        synchronized (dbLock) {
            try (Cursor c = db().rawQuery("SELECT layer_key, z, x, y FROM pack_tiles", null)) {
                while (c.moveToNext()) linked.add(c.getString(0) + "|" + c.getInt(1) + "|" + c.getInt(2) + "|" + c.getInt(3));
            } catch (Exception ignored) { }
        }
        List<long[]> missing = new ArrayList<>();
        for (long[] c : cells) {
            for (LayerSpec ls : layers) {
                if (!linked.contains(ls.layerKey + "|" + c[0] + "|" + c[1] + "|" + c[2])) { missing.add(c); break; }
            }
        }
        return missing;
    }

    private void runOneBatch(String packId, List<long[]> batchCells, List<LayerSpec> layers, long seqBase) {
        // 1) 锁内只读查一次本批已有瓦片键（快），避免重复联网
        Set<String> alreadyInTiles = new HashSet<>();
        synchronized (dbLock) {
            SQLiteDatabase d = db();
            for (long[] c : batchCells) {
                for (LayerSpec ls : layers) {
                    if (hasTileFast(d, ls.layerKey, (int) c[0], (int) c[1], (int) c[2])) {
                        alreadyInTiles.add(ls.layerKey + "|" + c[0] + "|" + c[1] + "|" + c[2]);
                    }
                }
            }
        }

        // 2) 锁外并发 HTTP 下载（子任务内部只短暂进 putTile 写库锁）
        List<Future<?>> futures = new ArrayList<>();
        for (int ci = 0; ci < batchCells.size(); ci++) {
            final long[] c = batchCells.get(ci);
            for (final LayerSpec ls : layers) {
                if (alreadyInTiles.contains(ls.layerKey + "|" + c[0] + "|" + c[1] + "|" + c[2])) continue;
                final long seq = seqBase + ci * 7L + futures.size();
                futures.add(downloadExecutor.submit(() -> {
                    if (!isDesiredRunning(packId)) return null;
                    downloadOne(packId, ls, (int) c[0], (int) c[1], (int) c[2], seq);
                    return null;
                }));
            }
        }
        for (Future<?> f : futures) {
            try { f.get(45, TimeUnit.SECONDS); } catch (Exception ignored) { }
        }

        // 3) 本批处理完后关联全层齐的格子到该离线包
        synchronized (dbLock) {
            SQLiteDatabase d = db();
            d.beginTransaction();
            try {
                for (long[] c : batchCells) {
                    int z = (int) c[0], x = (int) c[1], y = (int) c[2];
                    boolean all = true;
                    for (LayerSpec ls : layers) {
                        if (!hasTileFast(d, ls.layerKey, z, x, y)) { all = false; break; }
                    }
                    if (all) {
                        for (LayerSpec ls : layers) {
                            ContentValues cv = new ContentValues();
                            cv.put("pack_id", packId); cv.put("layer_key", ls.layerKey);
                            cv.put("z", z); cv.put("x", x); cv.put("y", y);
                            d.insertWithOnConflict("pack_tiles", null, cv, SQLiteDatabase.CONFLICT_IGNORE);
                        }
                    }
                }
                d.setTransactionSuccessful();
            } finally { d.endTransaction(); }
        }
    }

    private void downloadOne(String packId, LayerSpec ls, int z, int x, int y, long seq) {
        String url = TilePackPlan.renderUrl(ls.template, ls.layerKey, ls.subdomains, z, x, y, seq);
        if (!TilePackPlan.isAllowedDownloadUrl(url)) return;
        for (int attempt = 0; attempt < 2; attempt++) {
            if (!isDesiredRunning(packId)) return;
            boolean ok = false;
            int code = 0;
            HttpURLConnection conn = null;
            try {
                Map<String, String> h = new HashMap<>();
                h.put("Accept", "image/avif,image/webp,image/png,image/*,*/*;q=0.8");
                if (url.contains("/tdt/")) h.put("Referer", "https://julyyunna.art/");
                conn = AppRuntime.openConnection(url, "GET", h, 6000, 10000);
                code = conn.getResponseCode();
                if (code == 200) {
                    byte[] b = AppRuntime.readAll(conn.getInputStream(), 2_000_000);
                    ok = TileImageValidator.isValidTileBytes(b) && putTile(ls.layerKey, z, x, y, b);
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
            try {
                if (ok) { Thread.sleep(ls.throttleMs); return; } // 成功路径同样执行礼貌限速间隔
                Thread.sleep(code == 418 || code == 429 ? 2500L : (600L + ls.throttleMs));
            } catch (InterruptedException ie) { Thread.currentThread().interrupt(); return; }
        }
    }

    private static final class PackPersisted {
        List<long[]> runs;
        List<LayerSpec> layers;
    }

    private PackPersisted loadPackPlan(String packId) {
        String runsStr = null, layersStr = null;
        synchronized (dbLock) {
            try (Cursor c = db().rawQuery("SELECT runs_json, layers_json FROM packs WHERE id=?", new String[]{ packId })) {
                if (!c.moveToFirst()) return null;
                runsStr = c.isNull(0) ? null : c.getString(0);
                layersStr = c.isNull(1) ? null : c.getString(1);
            } catch (Exception e) { return null; }
        }
        if (runsStr == null || layersStr == null) return null;
        try {
            JSONObject holder = new JSONObject().put("runs", new JSONArray(runsStr)).put("layers", new JSONArray(layersStr));
            ParsedPlan pp = parsePlanJson(holder);
            PackPersisted p = new PackPersisted(); p.runs = pp.runs; p.layers = pp.layers;
            return p;
        } catch (Exception e) { return null; }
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

    private void updatePackStatusIf(String packId, String status, String error, String whereStatus) {
        synchronized (dbLock) {
            ContentValues cv = new ContentValues();
            cv.put("status", status); cv.put("updated_at", System.currentTimeMillis());
            if (error == null) cv.putNull("error"); else cv.put("error", error);
            db().update("packs", cv, "id=? AND (" + whereStatus + ")", new String[]{ packId });
        }
    }

    private void updatePackStatus(String packId, String status, String error) {
        synchronized (dbLock) {
            ContentValues cv = new ContentValues();
            cv.put("status", status); cv.put("updated_at", System.currentTimeMillis());
            if (error == null) cv.putNull("error"); else cv.put("error", error);
            db().update("packs", cv, "id=?", new String[]{ packId });
        }
    }

    private boolean hasFreeDiskSpace(long minBytes) {
        try {
            android.os.StatFs st = new android.os.StatFs(AppRuntime.context().getFilesDir().getAbsolutePath());
            return st.getAvailableBytes() >= minBytes;
        } catch (Exception e) { return true; }
    }

    private void vacuumQuietly() {
        synchronized (dbLock) {
            try { db().execSQL("VACUUM"); } catch (Exception ignored) { }
        }
    }

    public void pausePack(String id) {
        synchronized (queueLock) {
            desired.put(id, "paused");
            queueOrder.remove(id);
        }
        updatePackStatusIf(id, "paused", null, "status IN ('running','queued')");
    }

    public void resumePack(String id) { resumePack(id, null); }

    public void resumePack(String id, JSONObject newSpec) {
        if (id == null || id.isEmpty()) return;
        synchronized (queueLock) {
            String cur = desired.get(id);
            if ("running".equals(cur) || "queued".equals(cur) || runningIds.contains(id) || queueOrder.contains(id)) return; // 防重复入队
        }
        if (newSpec != null && newSpec.has("runs") && newSpec.optJSONArray("runs") != null && newSpec.optJSONArray("runs").length() > 0) {
            try {
                ParsedPlan pp = parsePlanJson(newSpec);
                long total = TilePackPlan.countCells(pp.runs) * pp.layers.size();
                synchronized (dbLock) {
                    ContentValues cv = new ContentValues();
                    cv.put("runs_json", pp.runsJson); cv.put("layers_json", pp.layersJson);
                    cv.put("total", total); cv.putNull("error");
                    cv.put("min_z", newSpec.optInt("minZ", 10)); cv.put("max_z", newSpec.optInt("maxZ", 16));
                    db().update("packs", cv, "id=?", new String[]{ id });
                }
                refreshPackProgress(id);
            } catch (Exception e) { return; }
        }
        synchronized (dbLock) {
            String runs = queryString("SELECT runs_json FROM packs WHERE id=?", id);
            if (runs == null || runs.isEmpty()) {
                // 旧包无新清单时不假启动，保持待重新下载状态
                updatePackStatus(id, "outdated", "旧离线包缺少新版网格清单，请在「重新下载」后重试");
                return;
            }
        }
        synchronized (queueLock) {
            desired.put(id, "queued");
            queueOrder.add(id);
        }
        updatePackStatusIf(id, "queued", null, "status IN ('paused','partial','error','outdated')");
        synchronized (queueLock) { scheduleNextLocked(); }
    }

    /**
     * C1 + MapLibre 删除法则：删除该离线包及「该包引用且不再被任何其它离线包引用」的独占瓦片行，
     * 绝不触碰原本无包归属的浏览缓存，也绝不删其它包仍在共享的瓦片；事务提交后异步 VACUUM 回收文件体积。
     */
    public boolean deletePack(String id) {
        synchronized (queueLock) {
            desired.put(id, "paused");
            queueOrder.remove(id);
        }
        synchronized (dbLock) {
            SQLiteDatabase d = db();
            d.beginTransaction();
            try {
                d.execSQL("CREATE TEMP TABLE IF NOT EXISTS del_evict (" +
                    "layer_key TEXT NOT NULL, z INTEGER NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, " +
                    "PRIMARY KEY(layer_key, z, x, y)) WITHOUT ROWID");
                d.execSQL("DELETE FROM del_evict");
                d.execSQL("INSERT INTO del_evict SELECT layer_key, z, x, y FROM pack_tiles WHERE pack_id=?", new Object[]{ id });
                d.execSQL("DELETE FROM pack_tiles WHERE pack_id=?", new Object[]{ id });
                d.execSQL("DELETE FROM packs WHERE id=?", new Object[]{ id });
                d.execSQL("DELETE FROM tiles WHERE EXISTS (SELECT 1 FROM del_evict e WHERE e.layer_key=tiles.layer_key AND e.z=tiles.z AND e.x=tiles.x AND e.y=tiles.y) " +
                          "AND NOT EXISTS (SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=tiles.layer_key AND pt.z=tiles.z AND pt.x=tiles.x AND pt.y=tiles.y)");
                d.execSQL("DELETE FROM del_evict");
                d.setTransactionSuccessful();
            } finally {
                d.endTransaction();
            }
        }
        maintenanceExecutor.execute(this::vacuumQuietly);
        return true;
    }

    public long clearUnreferencedTiles() {
        long freed;
        synchronized (dbLock) {
            SQLiteDatabase d = db();
            freed = queryLong("SELECT COALESCE(SUM(LENGTH(t.data)),0) FROM tiles t WHERE NOT EXISTS (" +
                    "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)");
            d.execSQL("DELETE FROM tiles WHERE NOT EXISTS (" +
                "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)");
        }
        maintenanceExecutor.execute(this::vacuumQuietly);
        return freed;
    }

    public JSONArray listPacks() {
        JSONArray arr = new JSONArray();
        Map<String, Integer> queuePos = new HashMap<>();
        synchronized (queueLock) {
            int pos = 1;
            for (String qid : queueOrder) if ("queued".equals(desired.get(qid))) queuePos.put(qid, pos++);
        }
        synchronized (dbLock) {
            try (Cursor c = db().rawQuery(
                    "SELECT id, name, provider, min_z, max_z, min_lon, min_lat, max_lon, max_lat, total, done, bytes, status, error, created_at, updated_at, kind " +
                        "FROM packs ORDER BY created_at DESC", null)) {
                while (c.moveToNext()) {
                    JSONObject o = new JSONObject();
                    try {
                        String st = c.getString(12);
                        o.put("id", c.getString(0));
                        o.put("name", c.getString(1));
                        o.put("provider", c.getString(2));
                        o.put("minZ", c.getInt(3)); o.put("maxZ", c.getInt(4));
                        o.put("minLon", c.getDouble(5)); o.put("minLat", c.getDouble(6));
                        o.put("maxLon", c.getDouble(7)); o.put("maxLat", c.getDouble(8));
                        o.put("total", c.getLong(9)); o.put("done", c.getLong(10));
                        o.put("bytes", c.getLong(11));
                        o.put("status", st);
                        o.put("queuePosition", "queued".equals(st) ? (queuePos.containsKey(c.getString(0)) ? queuePos.get(c.getString(0)) : 1) : 0);
                        o.put("kind", c.isNull(16) ? "bbox" : c.getString(16));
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
        long tilesCount = 0, totalBytes = 0, packBytes = 0, autoBytes = 0;
        synchronized (dbLock) {
            try {
                SQLiteDatabase d = db();
                tilesCount = queryLong("SELECT COUNT(*) FROM tiles", null);
                totalBytes = queryLong("SELECT COALESCE(SUM(LENGTH(data)),0) FROM tiles", null);
                // 去重计算被至少一个离线包引用的瓦片总字节（EXISTS 防多包共享重复累加），保证 packBytes + autoBytes === totalBytes
                packBytes = queryLong("SELECT COALESCE(SUM(LENGTH(t.data)),0) FROM tiles t WHERE EXISTS (" +
                        "SELECT 1 FROM pack_tiles pt WHERE pt.layer_key=t.layer_key AND pt.z=t.z AND pt.x=t.x AND pt.y=t.y)");
                autoBytes = Math.max(0L, totalBytes - packBytes);
            } catch (Exception ignored) { }
        }
        try {
            o.put("tileCount", tilesCount);
            o.put("totalBytes", totalBytes);
            o.put("autoBytes", autoBytes);
            o.put("packBytes", packBytes);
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

    private long dbFileBytes() {
        try { return helper.getReadableDatabase().getPath() != null ? new File(helper.getReadableDatabase().getPath()).length() : 0; }
        catch (Exception e) { return 0; }
    }

    private long queryLong(String sql) { return queryLong(sql, null); }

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
