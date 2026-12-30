// s.html 显式启动入口（挂载 SharePack 只读分享查看器与壳级装配）
import { mountSharePackPage } from '../pages/share-pack-page.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

const handle = mountSharePackPage();
if (typeof window !== 'undefined') {
  window.__sharePackReady = false;
  Promise.resolve(handle.ready).finally(() => { window.__sharePackReady = true; });
}
installCommonChrome({ nav: false, icp: true, ready: handle.ready, containerSelector: '#sp-app' });
registerSW();
export { handle as sharePackPageHandle };
