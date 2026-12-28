package art.julyyunna.niuma;

import android.net.Uri;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.NiumaBridgeInjector;

/**
 * 远程站点完全走 WebView 原生网络栈（绕过 WebViewLocalServer 的 HTML 代理，避免手动转发导致的 gzip/brotli 压缩流误读、
 * 状态码丢失与 Cookie 复制差异）。Capacitor 桥改由 NiumaBridgeInjector 的原生文档起始注入提供。
 */
public class NiumaWebViewClient extends BridgeWebViewClient {

    private final Bridge bridge;

    public NiumaWebViewClient(Bridge bridge) {
        super(bridge);
        this.bridge = bridge;
    }

    private boolean isRemoteBypass(Uri uri) {
        if (uri == null) return false;
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        String host = uri.getHost();
        if (host == null || host.equalsIgnoreCase("localhost")) return false;
        return NiumaBridgeInjector.isTrustedRemoteUrl(getViewContext(), uri.toString())
            || host.equalsIgnoreCase("julyyunna.art")
            || host.equalsIgnoreCase("www.julyyunna.art");
    }

    private android.content.Context getViewContext() {
        return bridge.getContext();
    }

    @Override
    public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (request != null && isRemoteBypass(request.getUrl())) return null;
        return super.shouldInterceptRequest(view, request);
    }

    @Override
    @SuppressWarnings("deprecation")
    public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, String url) {
        if (url != null && isRemoteBypass(Uri.parse(url))) return null;
        return super.shouldInterceptRequest(view, url);
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        if (request != null && isRemoteBypass(request.getUrl())) return false;
        return super.shouldOverrideUrlLoading(view, request);
    }

    @Override
    @SuppressWarnings("deprecation")
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
        if (url != null && isRemoteBypass(Uri.parse(url))) return false;
        return super.shouldOverrideUrlLoading(view, url);
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
        super.onReceivedError(view, request, error);
        if (request != null && request.isForMainFrame() && request.getUrl() != null) {
            String host = request.getUrl().getHost();
            // 仅远程主文档加载失败（断网且无缓存）时退回本地启动页；本地 localhost 壳页失败交给系统默认
            if (host != null && !host.equalsIgnoreCase("localhost") && view != null) {
                view.post(() -> view.loadUrl("https://localhost/index.html?loadError=1"));
            }
        }
    }
}
