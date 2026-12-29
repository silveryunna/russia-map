// s.html 显式启动入口（挂载 SharePack 只读分享查看器并注册 SW）
import { mountSharePackPage } from '../pages/share-pack-page.js';
import { registerSW } from '../shared/sw-register.js';
import { renderIcpFooter } from '../shared/icp-footer.js';

const handle = mountSharePackPage();
if (typeof window !== 'undefined') {
  window.__sharePackReady = false;
  Promise.resolve(handle.ready).finally(() => { window.__sharePackReady = true; });
}
renderIcpFooter();
registerSW();
export { handle as sharePackPageHandle };
