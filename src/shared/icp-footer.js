// 备案号页脚：从 data/site.json 读取 icp 字段。
// 网页版页脚填充 #icp-link（合规展示）；App 原生壳内页面上完全不出现备案号，
// 统一收进「我的 → 设置 → 数据 → 关于与备案」深层折叠里（loadSiteInfo 共用同一份数据）。
import { isNativeAppShell } from './native-safe-area.js';

let sitePromise = null;

export function loadSiteInfo() {
  if (!sitePromise) {
    sitePromise = fetch('./data/site.json')
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
  }
  return sitePromise;
}

export async function renderIcpFooter() {
  try {
    const el = document.getElementById('icp-link');
    if (isNativeAppShell()) {
      if (el) el.style.display = 'none';
      const footer = el && el.closest ? el.closest('footer.site-footer') : null;
      if (footer) footer.style.display = 'none';
      return;
    }
    const site = await loadSiteInfo();
    if (el && site.icp) {
      el.textContent = site.icp;
      el.style.display = '';
    }
  } catch { /* 数据不可用时保持隐藏 */ }
}
