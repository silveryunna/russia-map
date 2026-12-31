package art.julyyunna.niuma;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.Bridge;
import com.getcapacitor.plugin.WebView;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * 手动界面资源更新包管理器（拍板 1A 选 B：手动检查/手动安装/手动回退，绝不后台静默替换界面）：
 *  - 内置界面在 APK assets/public（Capacitor 默认 hostAssets），手动界面包下载到 filesDir/ui-bundles/<version>/；
 *  - 安装链安全网：HTTPS 下载 → 整包 zip sha256 核对（及 size 核对）→ ZipBundleVerifier 防 Zip Slip 解压（临时目录）
 *    → 读取包内 bundle-manifest.json 逐文件 SHA-256/大小/清单外文件/入口文件全量校验 → renameTo 原子移入正式目录
 *    → 写 pending_confirm=true 并持久化 Capacitor CAP_SERVER_PATH → 原地刷新当前本地页面为新界面；
 *  - 冷启动防白屏回滚 guardStartup：只要上次应用的界面包仍处于 pending_confirm（未成功渲染确认）就在下次冷启动前清 CAP_SERVER_PATH 回退内置界面；
 *    同时 Capacitor 自身 isNewBinary 机制在安装新版 APK（versionCode 变化）时自动弃用外部包回内置界面；
 *  - 跨源与存储连续性：内置与外部界面都跑在同一个 https://localhost origin 下，IndexedDB / localStorage / 登录态完全共享不丢。
 */
public final class UiBundleManager {
    public static final int RUNTIME_NATIVE_API = 3;
    private static final String OWN_PREFS = "niuma_ui_bundle_v2";
    private static final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "niuma-ui-bundle-worker");
        t.setDaemon(true);
        return t;
    });

    public interface Callback {
        void onOk(JSONObject data);
        void onError(String message);
    }

    private UiBundleManager() {}

    private static File bundlesRoot(Context ctx) {
        File dir = new File(ctx.getFilesDir(), "ui-bundles");
        if (!dir.isDirectory()) dir.mkdirs();
        return dir;
    }

    private static SharedPreferences ownPrefs(Context ctx) {
        return ctx.getSharedPreferences(OWN_PREFS, Context.MODE_PRIVATE);
    }

    private static SharedPreferences webViewPrefs(Context ctx) {
        return ctx.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Context.MODE_PRIVATE);
    }

    private static String getCapServerPath(Context ctx) {
        return webViewPrefs(ctx).getString(WebView.CAP_SERVER_PATH, "");
    }

    private static void setCapServerPath(Context ctx, String path) {
        webViewPrefs(ctx).edit().putString(WebView.CAP_SERVER_PATH, path == null ? "" : path).apply();
    }

    /** MainActivity.onCreate 在 super.onCreate 之前调用：坏包未确认自动回内置 + 失效路径清理 */
    public static void guardStartup(Context ctx) {
        try {
            String capPath = getCapServerPath(ctx);
            boolean pending = ownPrefs(ctx).getBoolean("pending_confirm", false);
            if (capPath != null && !capPath.isEmpty()) {
                File dir = new File(capPath);
                File index = new File(dir, "index.html");
                if (!dir.isDirectory() || !index.isFile()) {
                    setCapServerPath(ctx, "");
                    ownPrefs(ctx).edit().putBoolean("pending_confirm", false).apply();
                    return;
                }
                if (pending) {
                    ownPrefs(ctx).edit().putString("last_rollback_from", dir.getName()).apply();
                    setCapServerPath(ctx, "");
                    ownPrefs(ctx).edit().putBoolean("pending_confirm", false).apply();
                }
            }
        } catch (Exception ignored) { }
    }

    private static String readAssetVersion(Context ctx) {
        try (java.io.InputStream in = ctx.getAssets().open("public/version.json")) {
            String s = new String(AppRuntime.readAll(in, 64 * 1024), StandardCharsets.UTF_8);
            JSONObject o = new JSONObject(s);
            String sha = o.optString("sha", "");
            return sha.isEmpty() ? "内置界面" : sha;
        } catch (Exception e) {
            return "内置界面";
        }
    }

    public static JSONObject getStatus(Context ctx) {
        JSONObject out = new JSONObject();
        try {
            String capPath = getCapServerPath(ctx);
            String mode = "bundled";
            String activeVersion = readAssetVersion(ctx);
            if (capPath != null && !capPath.isEmpty() && new File(capPath, "index.html").isFile()) {
                mode = "external";
                activeVersion = new File(capPath).getName();
                try (FileInputStream in = new FileInputStream(new File(capPath, ZipBundleVerifier.MANIFEST_NAME))) {
                    String s = new String(AppRuntime.readAll(in, 256 * 1024), StandardCharsets.UTF_8);
                    String v = new JSONObject(s).optString("version", "");
                    if (!v.isEmpty()) activeVersion = v;
                } catch (Exception ignored) { }
            }
            out.put("ok", true);
            out.put("mode", mode);
            out.put("activeVersion", activeVersion);
            out.put("bundledVersion", readAssetVersion(ctx));
            out.put("pendingConfirm", ownPrefs(ctx).getBoolean("pending_confirm", false));
            out.put("lastRollbackFrom", ownPrefs(ctx).getString("last_rollback_from", ""));
            out.put("nativeApi", RUNTIME_NATIVE_API);
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", e.getMessage()); } catch (Exception ignored) { }
        }
        return out;
    }

    public static void checkLatestAsync(Callback cb) {
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String origin = AppRuntime.getServerOrigin();
                String url = origin + "/ui-bundles/index.json?_=" + System.currentTimeMillis();
                conn = AppRuntime.openConnection(url, "GET", null, 10000, 15000);
                int code = conn.getResponseCode();
                if (code != 200) throw new Exception("服务器暂未提供界面更新包（HTTP " + code + "）");
                String body = new String(AppRuntime.readAll(conn.getInputStream(), 256 * 1024), StandardCharsets.UTF_8);
                JSONObject j = new JSONObject(body);
                String version = j.optString("version", "");
                String sha = j.optString("sha256", "");
                if (version.isEmpty() || sha.length() != 64) throw new Exception("服务器界面更新包清单格式不完整");
                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("version", version);
                out.put("sha256", sha);
                out.put("sizeBytes", j.optLong("sizeBytes", 0));
                out.put("minNativeApi", j.optInt("minNativeApi", 2));
                out.put("url", j.optString("url", version + "/bundle.zip"));
                out.put("builtAt", j.optString("builtAt", ""));
                out.put("notes", j.optString("notes", ""));
                cb.onOk(out);
            } catch (Exception e) {
                cb.onError("检查界面更新失败：" + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    public static void installAsync(Context ctx, Bridge bridge, String version, String relUrl, String expectedSha,
                                    long sizeBytes, int minNativeApi, Callback cb) {
        final Context appCtx = ctx.getApplicationContext();
        final Handler main = new Handler(Looper.getMainLooper());
        executor.execute(() -> {
            try {
                if (minNativeApi > RUNTIME_NATIVE_API) {
                    throw new Exception("该界面更新包需要更新版本的 App 原生能力（原生接口 " + minNativeApi + " > 当前 " + RUNTIME_NATIVE_API + "），请先升级 APK");
                }
                String cleanVer = version.replaceAll("[^A-Za-z0-9._-]", "");
                if (cleanVer.isEmpty()) throw new Exception("界面版本号非法");
                File root = bundlesRoot(appCtx);
                File zipTmp = new File(root, ".download-" + cleanVer + ".zip.part");

                String zipUrl;
                if (relUrl != null && relUrl.startsWith("https://")) zipUrl = relUrl;
                else {
                    String base = AppRuntime.getServerOrigin();
                    String rel = (relUrl == null || relUrl.isEmpty()) ? (cleanVer + "/bundle.zip") : relUrl;
                    if (rel.startsWith("/")) rel = rel.substring(1);
                    zipUrl = base + "/ui-bundles/" + rel;
                }

                downloadToFile(zipUrl, zipTmp, sizeBytes);
                String actualSha = ZipBundleVerifier.sha256File(zipTmp);
                if (!actualSha.equalsIgnoreCase(expectedSha)) {
                    zipTmp.delete();
                    throw new Exception("界面更新包整包 SHA-256 不匹配（可能下载不完整），已拒绝安装");
                }

                File tmpExtract = new File(root, ".extract-" + cleanVer);
                try (FileInputStream fis = new FileInputStream(zipTmp)) {
                    ZipBundleVerifier.unzipSafely(fis, tmpExtract);
                }

                File manifestFile = new File(tmpExtract, ZipBundleVerifier.MANIFEST_NAME);
                if (!manifestFile.isFile()) {
                    ZipBundleVerifier.deleteRecursive(tmpExtract);
                    zipTmp.delete();
                    throw new Exception("界面更新包缺少 bundle-manifest.json");
                }
                String manifestText;
                try (FileInputStream in = new FileInputStream(manifestFile)) {
                    manifestText = new String(AppRuntime.readAll(in, 16L * 1024 * 1024), StandardCharsets.UTF_8);
                }
                JSONObject manifest = new JSONObject(manifestText);
                String manifestVer = manifest.optString("version", "");
                if (!manifestVer.isEmpty() && !manifestVer.equals(version)) {
                    ZipBundleVerifier.deleteRecursive(tmpExtract);
                    zipTmp.delete();
                    throw new Exception("界面更新包版本号与服务器清单不一致");
                }
                JSONObject filesObj = manifest.optJSONObject("files");
                if (filesObj == null) throw new IOException("bundle-manifest.json 缺少 files 字段");
                Map<String, String> shaMap = new HashMap<>();
                Map<String, Long> sizeMap = new HashMap<>();
                java.util.Iterator<String> keys = filesObj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    Object v = filesObj.get(k);
                    if (v instanceof JSONObject) {
                        JSONObject fObj = (JSONObject) v;
                        shaMap.put(k, fObj.optString("sha256", ""));
                        sizeMap.put(k, fObj.optLong("size", -1));
                    } else {
                        shaMap.put(k, String.valueOf(v));
                    }
                }
                List<String> required = Arrays.asList("index.html", "map.html");
                ZipBundleVerifier.verifyDirectory(tmpExtract, shaMap, sizeMap, required);

                File finalDir = new File(root, cleanVer);
                ZipBundleVerifier.deleteRecursive(finalDir);
                if (!tmpExtract.renameTo(finalDir)) {
                    ZipBundleVerifier.deleteRecursive(tmpExtract);
                    throw new Exception("移动更新包目录失败");
                }
                zipTmp.delete();

                ownPrefs(appCtx).edit()
                    .putLong("last_rb_ts", 0L)
                    .putBoolean("pending_confirm", true)
                    .putLong("applied_at", System.currentTimeMillis())
                    .putString("active_version", version)
                    .apply();
                setCapServerPath(appCtx, finalDir.getAbsolutePath());

                final String finalPath = finalDir.getAbsolutePath();
                final long expectedAppliedAt = System.currentTimeMillis();
                ownPrefs(appCtx).edit().putLong("applied_at", expectedAppliedAt).apply();
                main.post(() -> {
                    try {
                        String currentUrl = bridge.getWebView().getUrl();
                        // 不调 bridge.setServerBasePath（它内部固定 loadUrl(appUrl) 会先跳 appStartPath 首页再加载一次）；
                        // 直接调公开 localServer.hostFiles 后只 loadUrl 一次当前页地址
                        bridge.getLocalServer().hostFiles(finalPath);
                        bridge.getWebView().loadUrl(resolveTargetAfterSwitch(currentUrl));
                    } catch (Exception ignored) { }
                    // 原生独立看门狗：10 秒内前端未确认健康（JS 崩溃/死循环/报错页都不会再误确认），原生自动回退内置界面
                    new Handler(Looper.getMainLooper()).postDelayed(() -> {
                        try {
                            boolean pendingNow = ownPrefs(appCtx).getBoolean("pending_confirm", false);
                            long curApplied = ownPrefs(appCtx).getLong("applied_at", 0);
                            String curCap = getCapServerPath(appCtx);
                            if (pendingNow && curCap != null && !curCap.isEmpty() && curApplied == expectedAppliedAt) {
                                ownPrefs(appCtx).edit().putString("last_rollback_from", version).apply();
                                rollbackToBundled(appCtx, bridge);
                            }
                        } catch (Exception ignored) { }
                    }, 10000L);
                });

                JSONObject ok = new JSONObject();
                ok.put("ok", true);
                ok.put("version", version);
                main.post(() -> cb.onOk(ok));
            } catch (Exception e) {
                String msg = e.getMessage() == null ? "未知错误" : e.getMessage();
                main.post(() -> cb.onError("安装界面更新包失败：" + msg));
            }
        });
    }

    public static void confirmBundle(Context ctx) {
        ownPrefs(ctx).edit().putBoolean("pending_confirm", false).apply();
    }

    /** 切目录/回退后原地保持的目标地址纯函数（纯 JVM 可测）：当前本地页原样保留，非本地异常地址回 map.html */
    public static String resolveTargetAfterSwitch(String currentUrl) {
        if (currentUrl != null && (currentUrl.startsWith("https://localhost/") || currentUrl.startsWith("http://localhost/"))) return currentUrl;
        return "https://localhost/map.html";
    }

    /** 回滚重载判定纯函数（终极防闪烁保险丝，纯 JVM 可测）：已是内置（capPath 空）绝不重载；60 秒内重复回滚不重载防死循环。 */
    public static boolean shouldReloadOnRollback(String capServerPath, long lastRollbackMs, long nowMs) {
        if (capServerPath == null || capServerPath.trim().isEmpty()) return false;
        if (lastRollbackMs > 0 && (nowMs - lastRollbackMs) < 60000L) return false;
        return true;
    }

    public static void rollbackToBundled(Context ctx, Bridge bridge) {
        String curCapPath = getCapServerPath(ctx);
        android.content.SharedPreferences op = ownPrefs(ctx);
        long lastRb = op.getLong("last_rb_ts", 0L);
        long nowMs = System.currentTimeMillis();
        if (!shouldReloadOnRollback(curCapPath, lastRb, nowMs)) {
            // 已经在内置界面上：只清理标记，绝不 loadUrl 重载页面（防止误判触发无限刷新循环）
            op.edit().putBoolean("pending_confirm", false).apply();
            return;
        }
        setCapServerPath(ctx, "");
        op.edit().putBoolean("pending_confirm", false).putLong("last_rb_ts", nowMs).apply();
        final Handler main = new Handler(Looper.getMainLooper());
        main.post(() -> {
            try {
                String currentUrl = bridge.getWebView().getUrl();
                bridge.getLocalServer().hostAssets("public");
                bridge.getWebView().loadUrl(resolveTargetAfterSwitch(currentUrl)); // 单次加载回原当前页，不闪跳 appStartPath
            } catch (Exception ignored) { }
        });
    }

    private static void downloadToFile(String urlStr, File destFile, long expectedBytes) throws Exception {
        HttpURLConnection conn = null;
        FileOutputStream fos = null;
        try {
            Map<String, String> h = new HashMap<>();
            h.put("Accept", "application/zip,application/octet-stream,*/*");
            conn = AppRuntime.openConnection(urlStr, "GET", h, 12000, 30000);
            int code = conn.getResponseCode();
            if (code != 200) throw new Exception("下载界面更新包返回 HTTP " + code);
            fos = new FileOutputStream(destFile);
            long total = 0;
            byte[] buf = new byte[64 * 1024];
            java.io.InputStream in = conn.getInputStream();
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > 200L * 1024 * 1024) throw new Exception("更新包超过 200MB 安全上限");
                fos.write(buf, 0, n);
            }
            fos.flush();
            fos.getFD().sync();
            fos.close();
            fos = null;
            in.close();
            if (expectedBytes > 0 && total != expectedBytes) {
                destFile.delete();
                throw new Exception("界面更新包下载字节数不完整（期望 " + expectedBytes + "，实际 " + total + "）");
            }
        } finally {
            if (fos != null) { try { fos.close(); } catch (Exception ignored) { } }
            if (conn != null) conn.disconnect();
        }
    }
}
