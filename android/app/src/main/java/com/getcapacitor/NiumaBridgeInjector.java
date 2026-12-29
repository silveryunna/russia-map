package com.getcapacitor;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.webkit.WebView;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * 远程页（https://julyyunna.art）走 WebView 原生网络加载，不经过 WebViewLocalServer 的 HTML 内联注入。
 * 本类用公开 API（JSExport + Bridge#getPlugin）组装与官方 getJSInjector() 完全同序的桥脚本，
 * 再通过原生 WebViewCompat.addDocumentStartJavaScript 在文档起始注入远程源（不受页面内联 script-src 限制，
 * 也不受 Service Worker 直接返回缓存 HTML 的影响）。全部走公开接口，不用反射或私有方法。
 */
public final class NiumaBridgeInjector {

    private static final Set<String> REGISTERED_ORIGINS = Collections.synchronizedSet(new HashSet<>());
    private static String cachedScript = null;

    private NiumaBridgeInjector() {}

    private static String getBridgeScript(Bridge bridge) {
        if (cachedScript != null) return cachedScript;
        Context ctx = bridge.getContext();
        String globalJS = JSExport.getGlobalJS(ctx, bridge.getConfig().isLoggingEnabled(), bridge.isDevMode());
        String localUrlJS = "window.WEBVIEW_SERVER_URL = '" + bridge.getLocalUrl() + "';";
        String bridgeJS;
        try {
            bridgeJS = JSExport.getBridgeJS(ctx);
        } catch (JSExportException e) {
            Logger.error("NiumaBridgeInjector: failed to load native-bridge.js", e);
            bridgeJS = "";
        }

        // 收集全部已注册插件 Handle：核心 3 个 + capacitor.plugins.json 中官方插件 + NativeShell 自定义插件
        List<PluginHandle> handles = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        Class<?>[] coreClasses = new Class<?>[] {
            com.getcapacitor.plugin.CapacitorCookies.class,
            com.getcapacitor.plugin.WebView.class,
            com.getcapacitor.plugin.CapacitorHttp.class,
        };
        for (Class<?> c : coreClasses) {
            CapacitorPlugin an = c.getAnnotation(CapacitorPlugin.class);
            if (an != null) ids.add(an.name());
        }
        try {
            List<Class<? extends Plugin>> classes = new PluginManager(ctx.getAssets()).loadPluginClasses();
            for (Class<? extends Plugin> c : classes) {
                CapacitorPlugin an = c.getAnnotation(CapacitorPlugin.class);
                if (an != null) ids.add(an.name());
            }
        } catch (Exception e) {
            Logger.error("NiumaBridgeInjector: loadPluginClasses failed", e);
        }
        ids.add("NativeShell");
        ids.add("TrackRecorder");
        for (String id : ids) {
            PluginHandle h = bridge.getPlugin(id);
            if (h != null) handles.add(h);
        }
        String pluginJS = JSExport.getPluginJS(handles);

        // 顺序与 Bridge.getJSInjector() 一致：global → localUrl → bridge → plugin（包在单个 IIFE 内共享内部 var）
        cachedScript = "(function(){if(window.Capacitor&&window.Capacitor.nativePromise)return;\n"
            + globalJS + "\n" + localUrlJS + "\n" + bridgeJS + "\n" + pluginJS + "\n})();";
        return cachedScript;
    }

    public static Set<String> defaultOrigins(Context ctx) {
        Set<String> origins = new HashSet<>();
        origins.add("https://julyyunna.art");
        origins.add("https://www.julyyunna.art");
        String o = originOf(getSavedServerUrl(ctx));
        if (o != null) origins.add(o);
        return origins;
    }

    public static String getSavedServerUrl(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences("niuma_shell", Context.MODE_PRIVATE);
        return sp.getString("serverUrl", "https://julyyunna.art");
    }

    public static String originOf(String url) {
        try {
            Uri u = Uri.parse(url);
            if (u.getScheme() == null || u.getHost() == null) return null;
            int port = u.getPort();
            return port > 0 ? (u.getScheme() + "://" + u.getHost() + ":" + port) : (u.getScheme() + "://" + u.getHost());
        } catch (Exception e) {
            return null;
        }
    }

    public static boolean isTrustedRemoteUrl(Context ctx, String url) {
        String o = originOf(url);
        if (o == null) return false;
        return defaultOrigins(ctx).contains(o);
    }

    public static void ensureOrigins(Bridge bridge, Set<String> origins) {
        if (bridge == null || origins == null || origins.isEmpty()) return;
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return;
        String script = getBridgeScript(bridge);
        Set<String> fresh = new HashSet<>();
        for (String o : origins) {
            if (o != null && !REGISTERED_ORIGINS.contains(o)) fresh.add(o);
        }
        if (fresh.isEmpty()) return;
        try {
            WebViewCompat.addDocumentStartJavaScript(bridge.getWebView(), script, fresh);
            REGISTERED_ORIGINS.addAll(fresh);
        } catch (Exception e) {
            Logger.warn("NiumaBridgeInjector: addDocumentStartJavaScript failed, fallback listener will cover");
        }
    }

    public static void ensureOrigin(Bridge bridge, String origin) {
        if (origin == null) return;
        Set<String> s = new HashSet<>();
        s.add(origin);
        ensureOrigins(bridge, s);
    }

    public static void install(final Bridge bridge) {
        if (bridge == null) return;
        ensureOrigins(bridge, defaultOrigins(bridge.getContext()));
        // 兜底监听：任何情况下如果某次加载（如旧 WebView 不支持文档起始注入）页面里还没有桥，就在页面开始/完成时补齐
        final String script = getBridgeScript(bridge);
        bridge.addWebViewListener(new WebViewListener() {
            private void ensureInjected(WebView view) {
                if (view == null) return;
                String u = view.getUrl();
                if (isTrustedRemoteUrl(view.getContext(), u)) {
                    try { view.evaluateJavascript(script, null); } catch (Exception ignored) {}
                }
            }
            @Override
            public void onPageStarted(WebView view) { ensureInjected(view); }
            @Override
            public void onPageLoaded(WebView view) { ensureInjected(view); }
        });
    }
}
