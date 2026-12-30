package art.julyyunna.niuma;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/**
 * 里程碑二「标准本地包」主 Activity：
 *  - 业务前端打包进 APK assets/public（webDir=site-out），Capacitor 自动以 https://localhost 加载本地页面并注入官方桥脚本，
 *    删除 NiumaBridgeInjector 远程桥注入与远程 loadUrl 直载特判；
 *  - super.onCreate 前执行手动界面更新包防白屏安全网 guardStartup（未确认包自动回退内置）；
 *  - super.onCreate 后替换 NiumaWebViewClient（接管瓦片/照片 GET 离线拦截与缓存）并 reload 本地首屏，保证自定义 client 从主文档起生效；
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
            getBridge().setWebViewClient(new NiumaWebViewClient(getBridge()));
            // 让新 WebViewClient 接管主文档加载（本地资源毫秒级；若 Bridge init 已恢复外部界面目录，reload 仍指向当前生效 appUrl 同一 origin）
            getBridge().getWebView().post(() -> {
                try { getBridge().reload(); } catch (Exception ignored) { }
            });
        }
    }
}
