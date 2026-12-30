package art.julyyunna.niuma;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.NiumaBridgeInjector;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeShell")
public class NativeShellPlugin extends Plugin {

    private static final String PREFS = "niuma_shell";
    private static final String DEFAULT_URL = "https://julyyunna.art";

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private String validateHttps(String raw) {
        if (raw == null || raw.trim().isEmpty()) return null;
        try {
            Uri u = Uri.parse(raw.trim());
            if (u.getScheme() == null || !"https".equalsIgnoreCase(u.getScheme())) return null;
            if (u.getHost() == null || u.getHost().isEmpty()) return null;
            if (u.getUserInfo() != null) return null;
            int port = u.getPort();
            String origin = port > 0 ? ("https://" + u.getHost() + ":" + port) : ("https://" + u.getHost());
            String path = u.getPath();
            if (path != null && !path.isEmpty() && !path.equals("/")) {
                String clean = path.replaceAll("/+$", "");
                return origin + clean;
            }
            return origin;
        } catch (Exception e) {
            return null;
        }
    }

    @PluginMethod
    public void getSavedServerUrl(PluginCall call) {
        String url = prefs().getString("serverUrl", DEFAULT_URL);
        JSObject out = new JSObject();
        out.put("url", url);
        call.resolve(out);
    }

    @PluginMethod
    public void setServerUrl(PluginCall call) {
        String base = validateHttps(call.getString("url", DEFAULT_URL));
        if (base == null) { call.reject("服务器地址必须是合法的 https:// 地址"); return; }
        prefs().edit().putString("serverUrl", base).apply();
        NiumaBridgeInjector.ensureOrigin(getBridge(), NiumaBridgeInjector.originOf(base));
        JSObject out = new JSObject();
        out.put("url", base);
        call.resolve(out);
    }

    @PluginMethod
    public void openShell(PluginCall call) {
        getActivity().runOnUiThread(() -> getBridge().getWebView().loadUrl("https://localhost/index.html?manual=1"));
        JSObject out = new JSObject();
        out.put("opened", true);
        call.resolve(out);
    }

    @PluginMethod
    public void getWindowInsets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            int topPx = 0;
            try {
                android.view.View root = getBridge().getWebView();
                androidx.core.view.WindowInsetsCompat insets = androidx.core.view.ViewCompat.getRootWindowInsets(root);
                if (insets != null) {
                    topPx = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.statusBars()).top;
                }
                if (topPx <= 0) {
                    int resId = getContext().getResources().getIdentifier("status_bar_height", "dimen", "android");
                    if (resId > 0) topPx = getContext().getResources().getDimensionPixelSize(resId);
                }
            } catch (Exception ignored) { /* 兜底 0 交由网页回退默认令牌 */ }
            int bottomPx = 0;
            try {
                android.view.View root = getBridge().getWebView();
                androidx.core.view.WindowInsetsCompat insets = androidx.core.view.ViewCompat.getRootWindowInsets(root);
                if (insets != null) {
                    bottomPx = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.navigationBars()).bottom;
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

    @PluginMethod
    public void loadRemote(PluginCall call) {
        String base = validateHttps(call.getString("url", DEFAULT_URL));
        if (base == null) { call.reject("服务器地址必须是合法的 https:// 地址"); return; }
        final String target = base.endsWith("/") ? base : base + "/";
        prefs().edit().putString("serverUrl", base).apply();
        NiumaBridgeInjector.ensureOrigin(getBridge(), NiumaBridgeInjector.originOf(base));
        getActivity().runOnUiThread(() -> getBridge().getWebView().loadUrl(target));
        JSObject out = new JSObject();
        out.put("url", target);
        call.resolve(out);
    }
}
