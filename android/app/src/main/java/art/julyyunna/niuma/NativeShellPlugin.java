package art.julyyunna.niuma;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * 本地包原生桥入口（薄壳转发各原生管理器单例；本地 HTML 由 Capacitor WebViewLocalServer 自动注入官方桥，无需手动拼脚本）：
 *  - 运行信息与鉴权同步、上下精确安全区（含 bottomCssPx）、原生直跳地图 App（失败回退网页 URL）；
 *  - 全底图离线瓦片库（增删暂停续传/容量统计/自动缓存设置）与照片缓存管理；
 *  - 原生选图（支持 HEIC）与后台持久上传队列；
 *  - 手动界面资源更新包（检查/安装/启动确认/回退内置）。
 */
@CapacitorPlugin(name = "NativeShell")
public class NativeShellPlugin extends Plugin {

    private WeakReference<NativeShellPlugin> selfRef;

    @Override
    public void load() {
        super.load();
        AppRuntime.init(getContext());
        selfRef = new WeakReference<>(this);
        NativeUploadManager.get().addListener(() -> {
            NativeShellPlugin p = selfRef != null ? selfRef.get() : null;
            if (p != null) {
                JSObject d = new JSObject();
                d.put("at", System.currentTimeMillis());
                notifyListeners("nativeUploadChanged", d, false);
            }
        });
        NativeUploadManager.get().resumePendingOnBoot();
        // 后台预热离线瓦片库 DB，避免首次浏览地图或进表盘时卡顿
        new Thread(() -> { try { OfflineTileManager.get(); } catch (Exception ignored) { } }, "niuma-tile-prewarm").start();
    }

    @PluginMethod
    public void getRuntimeInfo(PluginCall call) {
        JSObject out = new JSObject();
        out.put("localBundle", true);
        out.put("nativeApi", UiBundleManager.RUNTIME_NATIVE_API);
        String vn = "1.0.0";
        int vc = 1;
        try {
            android.content.pm.PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            vn = pi.versionName;
            vc = pi.versionCode;
        } catch (Exception ignored) { }
        out.put("versionName", vn);
        out.put("versionCode", vc);
        out.put("serverOrigin", AppRuntime.getServerOrigin());
        call.resolve(out);
    }

    @PluginMethod
    public void setAuthSession(PluginCall call) {
        String token = call.getString("token", "");
        String userId = call.getString("userId", "");
        String prevKey = AppRuntime.userKey();
        AppRuntime.setAuthSession(token, userId);
        String nextKey = AppRuntime.userKey();
        if (!prevKey.equals(nextKey)) {
            new Thread(() -> {
                try { PhotoCacheManager.get().pruneOtherUsers(AppRuntime.userKey()); } catch (Exception ignored) { }
            }, "niuma-photo-cache-prune").start();
        }
        // 登录状态恢复时若有待传照片自动唤醒队列
        if (token != null && !token.isEmpty()) NativeUploadManager.get().resumePendingOnBoot();
        call.resolve();
    }

    @PluginMethod
    public void getServerUrl(PluginCall call) {
        JSObject out = new JSObject();
        out.put("url", AppRuntime.getServerOrigin());
        call.resolve(out);
    }

    @PluginMethod
    public void setServerUrl(PluginCall call) {
        String raw = call.getString("url", "");
        try {
            AppRuntime.setServerOrigin(raw);
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("url", AppRuntime.getServerOrigin());
            call.resolve(out);
        } catch (Exception e) {
            call.reject("服务器地址必须是合法的 https:// 地址");
        }
    }

    @PluginMethod
    public void getWindowInsets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            int topPx = 0;
            int bottomPx = 0;
            try {
                android.view.View root = getBridge().getWebView();
                androidx.core.view.WindowInsetsCompat insets = androidx.core.view.ViewCompat.getRootWindowInsets(root);
                if (insets != null) {
                    topPx = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.statusBars()).top;
                    bottomPx = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.navigationBars()).bottom;
                }
                if (topPx <= 0) {
                    int resId = getContext().getResources().getIdentifier("status_bar_height", "dimen", "android");
                    if (resId > 0) topPx = getContext().getResources().getDimensionPixelSize(resId);
                }
            } catch (Exception ignored) { }
            float density = getContext().getResources().getDisplayMetrics().density;
            int topCssPx = density > 0 ? Math.round(topPx / density) : 0;
            int bottomCssPx = density > 0 ? Math.round(bottomPx / density) : 0;
            JSObject out = new JSObject();
            out.put("topCssPx", topCssPx);
            out.put("topNativePx", topPx);
            out.put("bottomCssPx", bottomCssPx);
            out.put("bottomNativePx", bottomPx);
            out.put("density", density);
            call.resolve(out);
        });
    }

    /** 原生直拉地图 App（scheme + packageName 优先，失败回退不带 package 的 scheme，再失败回退 webUrl 网页链接） */
    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        final String schemeUrl = call.getString("schemeUrl", "");
        final String webUrl = call.getString("webUrl", "");
        final String pkg = call.getString("packageName", "");
        getActivity().runOnUiThread(() -> {
            String via = tryOpenOnDevice(schemeUrl, pkg);
            if (via == null) {
                try {
                    if (webUrl != null && webUrl.startsWith("https://")) {
                        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(webUrl));
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getActivity().startActivity(i);
                        via = "web";
                    }
                } catch (Exception ignored) { }
            }
            if (via != null) {
                JSObject out = new JSObject();
                out.put("opened", true);
                out.put("via", via);
                call.resolve(out);
            } else {
                call.reject("未找到可打开该地图链接的应用");
            }
        });
    }

    private String tryOpenOnDevice(String schemeUrl, String pkg) {
        if (schemeUrl == null || schemeUrl.isEmpty()) return null;
        if (!schemeUrl.matches("^[A-Za-z][A-Za-z0-9+.-]*://.*")) return null;
        if (pkg != null && !pkg.isEmpty()) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(schemeUrl));
                i.setPackage(pkg);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(i);
                return "app";
            } catch (Exception ignored) { }
        }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(schemeUrl));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            return "app";
        } catch (Exception e) {
            return null;
        }
    }

    // ===== 离线瓦片库桥方法 =====
    @PluginMethod
    public void getOfflineTileStats(PluginCall call) {
        call.resolve(fromJson(OfflineTileManager.get().stats()));
    }

    @PluginMethod
    public void listOfflinePacks(PluginCall call) {
        JSObject out = new JSObject();
        out.put("ok", true);
        try { out.put("packs", new JSArray(OfflineTileManager.get().listPacks().toString())); }
        catch (Exception e) { out.put("packs", new JSArray()); }
        call.resolve(out);
    }

    @PluginMethod
    public void startOfflinePack(PluginCall call) {
        try {
            String id = OfflineTileManager.get().createPack(call.getData());
            JSObject out = new JSObject();
            out.put("ok", true);
            out.put("id", id);
            call.resolve(out);
        } catch (Exception e) {
            call.reject(e.getMessage() == null ? "创建离线包失败" : e.getMessage());
        }
    }

    @PluginMethod
    public void pauseOfflinePack(PluginCall call) {
        String id = call.getString("id", "");
        OfflineTileManager.get().pausePack(id);
        call.resolve();
    }

    @PluginMethod
    public void resumeOfflinePack(PluginCall call) {
        String id = call.getString("id", "");
        // 若前端附带重新计算的 runs/layers 清单（F1），先更新清单再入队，支持 v4 迁移后的 outdated 包一键重下
        org.json.JSONObject data = call.getData();
        boolean hasRuns = data != null && data.has("runs") && data.optJSONArray("runs") != null && data.optJSONArray("runs").length() > 0;
        OfflineTileManager.get().resumePack(id, hasRuns ? data : null);
        call.resolve();
    }

    // 微批只查瓦片键存在性（只传坐标键，不传图片字节；OfflineTileLayer 命中后走 tiles.niuma.local 流式取图）
    @PluginMethod
    public void hasTiles(PluginCall call) {
        org.json.JSONArray items = call.getData() != null ? call.getData().optJSONArray("items") : null;
        JSObject out = new JSObject();
        try {
            out.put("hits", new JSArray(OfflineTileManager.get().hasTilesBatch(items).toString()));
        } catch (Exception e) { out.put("hits", new JSArray()); }
        call.resolve(out);
    }

    // 浏览自动缓存异步入库（字节由前端后台 fetch 取得，Java 只做魔数二次验货与写 SQLite，绝不联网）
    @PluginMethod
    public void putCachedTile(PluginCall call) {
        String lk = call.getString("layerKey", "");
        int z = call.getInt("z", -1), x = call.getInt("x", -1), y = call.getInt("y", -1);
        String b64 = call.getString("dataBase64", "");
        boolean ok = false;
        try {
            byte[] bytes = android.util.Base64.decode(b64 == null ? "" : b64, android.util.Base64.DEFAULT);
            ok = OfflineTileManager.get().putBrowseCachedTile(lk, z, x, y, bytes);
        } catch (Exception ignored) { }
        JSObject out = new JSObject();
        out.put("ok", ok);
        call.resolve(out);
    }

    @PluginMethod
    public void deleteOfflinePack(PluginCall call) {
        String id = call.getString("id", "");
        OfflineTileManager.get().deletePack(id);
        call.resolve();
    }

    @PluginMethod
    public void setOfflineTileSettings(PluginCall call) {
        Boolean autoEnabled = call.getBoolean("autoCacheEnabled", null);
        Long autoMb = call.getLong("autoCacheMb", null);
        Long packMb = call.getLong("packCacheMb", null);
        OfflineTileManager.get().setSettings(autoEnabled, autoMb, packMb);
        call.resolve(fromJson(OfflineTileManager.get().stats()));
    }

    @PluginMethod
    public void clearUnreferencedTiles(PluginCall call) {
        long freed = OfflineTileManager.get().clearUnreferencedTiles();
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("freedBytes", freed);
        call.resolve(out);
    }

    @PluginMethod
    public void clearLayerTileCache(PluginCall call) {
        long freed = OfflineTileManager.get().clearLayerTileCache(call.getString("layerKey", ""));
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("freedBytes", freed);
        call.resolve(out);
    }

    // ===== 照片缓存桥方法 =====
    @PluginMethod
    public void clearPhotoCache(PluginCall call) {
        PhotoCacheManager.get().clearAll();
        call.resolve(fromJson(OfflineTileManager.get().stats()));
    }

    // ===== 原生选图与后台上传队列桥方法 =====
    // 大一统批次协议（nativeApi>=4）：pickPhotoBatchUpload 入参带 batchId，选图后同步建骨架并立即返回全量成员 items（含 clientId）；
    // 上传完成落盘 done 凭据与 serverPhotoId 不删目录。旧方法名 pickAndUploadPhotos 共用同一入队内核（保证旧包也能拿到 done 凭据）。
    @PluginMethod
    public void pickPhotoBatchUpload(PluginCall call) {
        startNativePhotoPicker(call);
    }

    @PluginMethod
    public void pickAndUploadPhotos(PluginCall call) {
        startNativePhotoPicker(call);
    }

    private void startNativePhotoPicker(PluginCall call) {
        String token = call.getString("token", "");
        if (token != null && !token.isEmpty()) AppRuntime.setAuthSession(token, call.getString("userId", ""));
        if (AppRuntime.getToken().isEmpty()) { call.reject("请先登录后再上传照片"); return; }
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(call, intent, "onPhotoBatchPicked");
        } catch (ActivityNotFoundException e) {
            call.reject("未找到系统图片选择器");
        } catch (Exception e) {
            call.reject("打开相册失败：" + e.getMessage());
        }
    }

    @ActivityCallback
    public void onPhotoBatchPicked(PluginCall call, ActivityResult result) {
        Intent data = result != null ? result.getData() : null;
        String batchId = call.getData() != null ? call.getData().optString("batchId", "") : "";
        List<Uri> uris = new ArrayList<>();
        if (result != null && result.getResultCode() == Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                for (int i = 0; i < n; i++) {
                    Uri u = data.getClipData().getItemAt(i).getUri();
                    if (u != null) uris.add(u);
                }
            } else if (data.getData() != null) {
                uris.add(data.getData());
            }
        }
        if (uris.isEmpty()) {
            JSObject out = new JSObject();
            out.put("ok", false);
            out.put("canceled", true);
            out.put("batchId", batchId);
            call.resolve(out);
            return;
        }
        org.json.JSONArray items = NativeUploadManager.get().enqueueUrisBatchSync(uris, call.getData());
        JSObject out = new JSObject();
        out.put("ok", true);
        out.put("canceled", false);
        out.put("count", items.length());
        out.put("batchId", batchId);
        try { out.put("items", new JSArray(items.toString())); } catch (Exception e) { out.put("items", new JSArray()); }
        call.resolve(out);
    }

    @PluginMethod
    public void getNativeUploadStatus(PluginCall call) {
        String batchId = call.getString("batchId", "");
        call.resolve(fromJson(NativeUploadManager.get().statusJson(batchId)));
    }

    @PluginMethod
    public void retryNativeUpload(PluginCall call) {
        boolean ok = NativeUploadManager.get().retryTask(call.getString("id", ""));
        JSObject out = new JSObject(); out.put("ok", ok); call.resolve(out);
    }

    @PluginMethod
    public void retryAllNativeUploads(PluginCall call) {
        int n = NativeUploadManager.get().retryAllFailed();
        JSObject out = new JSObject(); out.put("ok", true); out.put("count", n); call.resolve(out);
    }

    @PluginMethod
    public void cancelNativeUpload(PluginCall call) {
        boolean ok = NativeUploadManager.get().cancelTask(call.getString("id", ""));
        JSObject out = new JSObject(); out.put("ok", ok); call.resolve(out);
    }

    @PluginMethod
    public void clearDoneNativeUploads(PluginCall call) {
        int n = NativeUploadManager.get().clearDoneUploads();
        JSObject out = new JSObject(); out.put("ok", true); out.put("count", n); call.resolve(out);
    }

    // ===== 手动界面资源更新包桥方法 =====
    @PluginMethod
    public void getUiBundleStatus(PluginCall call) {
        call.resolve(fromJson(UiBundleManager.getStatus(getContext())));
    }

    @PluginMethod
    public void checkUiBundleUpdate(PluginCall call) {
        UiBundleManager.checkLatestAsync(new UiBundleManager.Callback() {
            @Override public void onOk(JSONObject data) { call.resolve(fromJson(data)); }
            @Override public void onError(String message) { call.reject(message); }
        });
    }

    @PluginMethod
    public void installUiBundle(PluginCall call) {
        String version = call.getString("version", "");
        String url = call.getString("url", "");
        String sha256 = call.getString("sha256", "");
        long sizeBytes = call.getLong("sizeBytes", 0L);
        int minNativeApi = call.getInt("minNativeApi", UiBundleManager.RUNTIME_NATIVE_API);
        if (sha256 == null || sha256.length() != 64) { call.reject("缺少合法的更新包 SHA-256"); return; }
        UiBundleManager.installAsync(getContext(), getBridge(), version, url, sha256, sizeBytes, minNativeApi, new UiBundleManager.Callback() {
            @Override public void onOk(JSONObject data) { call.resolve(fromJson(data)); }
            @Override public void onError(String message) { call.reject(message); }
        });
    }

    @PluginMethod
    public void confirmUiBundle(PluginCall call) {
        UiBundleManager.confirmBundle(getContext());
        call.resolve();
    }

    @PluginMethod
    public void rollbackUiBundle(PluginCall call) {
        UiBundleManager.rollbackToBundled(getContext(), getBridge());
        call.resolve();
    }

    private static JSObject fromJson(JSONObject o) {
        if (o == null) return new JSObject();
        try { return new JSObject(o.toString()); } catch (Exception e) { return new JSObject(); }
    }

}
