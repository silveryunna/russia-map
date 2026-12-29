package art.julyyunna.niuma;

import android.os.Bundle;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.NiumaBridgeInjector;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 必须在 super.onCreate 之前注册：BridgeActivity.onCreate 内部同步 create bridge，
        // 提前注册确保 NativeShell 进入初始插件表与 PluginHeaders（壳页立即可调）
        registerPlugin(NativeShellPlugin.class);
        registerPlugin(TrackRecorderPlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() != null) {
            NiumaBridgeInjector.install(getBridge());
            getBridge().setWebViewClient(new NiumaWebViewClient(getBridge()));
            // 开屏直进远程站：立即把 Capacitor 默认加载的本地壳页替换为远程首页（用户看不到本地卡片页）
            String saved = NiumaBridgeInjector.getSavedServerUrl(getBridge().getContext());
            String target = saved.endsWith("/") ? saved : saved + "/";
            getBridge().getWebView().loadUrl(target);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv != null && wv.canGoBack()) {
            String cur = wv.getUrl();
            if (cur != null && cur.startsWith("https://localhost/")) {
                super.onBackPressed();
                return;
            }
            wv.goBack();
            return;
        }
        super.onBackPressed();
    }
}
