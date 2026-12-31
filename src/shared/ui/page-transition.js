// 跨页 Tab 导航干净过场（纯导出函数，模块顶层零 DOM/副作用）：
// 多页整页跳转（location）在 WebView 里存在「旧页未完全卸净 + 新页首帧透明叠旧页像素」窗口；
// 跳转前立即铺一层不透明主题画布色全屏遮罩盖住旧内容，新页首帧在实色底上绘制，消灭两页文字/卡片半透明叠影；
// pageshow 时兜底移除遮罩，防止浏览器后退命中 BFCache 恢复时遮罩残留盖死页面。

export function clearPageTransitionVeil(doc = globalThis.document) {
  try {
    doc.querySelectorAll('[data-page-transition-veil]').forEach((el) => el.remove());
  } catch { /* ignore */ }
}

export function navigatePage(url, { doc = globalThis.document, win = globalThis.window } = {}) {
  if (!doc || !doc.body || !win) { win.location.href = url; return; }
  clearPageTransitionVeil(doc);
  const veil = doc.createElement('div');
  veil.className = 'page-transition-veil';
  veil.setAttribute('data-page-transition-veil', '1');
  veil.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(veil);
  try {
    win.addEventListener('pageshow', () => clearPageTransitionVeil(doc), { once: true });
  } catch { /* ignore */ }
  try {
    win.location.assign(url);
  } catch {
    try { veil.remove(); } catch { /* ignore */ }
    win.location.href = url;
  }
}
