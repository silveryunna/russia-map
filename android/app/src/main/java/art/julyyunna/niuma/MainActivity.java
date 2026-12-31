package art.julyyunna.niuma;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/**
 * 里程碑二「标准本地包」主 Activity：
 *  - 业务前端打包进 APK assets/public（webDir=site-out），Capacitor 自动以 https://localhost 加载本地页面并注入官方桥脚本，
 *    删除 NiumaBridgeInjector 远程桥注入与远程 loadUrl 直载特判；
 *  - super.onCreate 前执行手动界面更新包防白屏安全网 guardStartup（未确认包自动回退内置）；
 *  - capacitor.config.json 配 server.appStartPath=/map.html，原生冷启动第一次 loadUrl 即直达地图；
 *  - super.onCreate 后立即替换 NiumaWebViewClient（主文档只走本地静态服务，瓦片/照片/API 子资源请求发起前 client 已就位），绝不 bridge.reload() 重载二次页面；
 *  - 返回键完全交给 OnBackPressedDispatcher → AppPlugin → OverlayStack LIFO（不再在 https://localhost 下直接 goBack/退出干扰栈管理）。
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        AppRuntime.init(getApplicationContext());
        UiBundleManager.guardStartup(getApplicationContext());

        // 必须在 super.onCreate 之前注册：BridgeActivity.load() 内部同步 create bridge
        registerPlugin(NativeShellPlugin.class);
        registerPlugin(TrackRecorderPlugin.class);
        super.onCreate(savedInstanceState);

        if (getBridge() != null) {
            // 立即装上自定义 WebViewClient；主文档已由 Bridge 按 appUrl（含 appStartPath=/map.html）单次加载，不再二次 loadUrl
            getBridge().setWebViewClient(new NiumaWebViewClient(getBridge()));
            // 2B：WebView 实色不透明底色，配合 windowBackground 杜绝切页交接时旧页像素从透明底透出叠影
            getBridge().getWebView().setBackgroundColor(android.graphics.Color.rgb(250, 250, 247));
        }
    }
}
