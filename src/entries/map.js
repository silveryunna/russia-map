// map.html 唯一启动入口（只做显式挂载与壳级装配；map.js 本体零顶层副作用）
import { mountMapPage } from '../pages/map.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const mapReady = mountMapPage();
installCommonChrome({
  nav: false, icp: true, ready: mapReady,
  healthyFn: (d) => {
    const mapEl = d.querySelector('#map.leaflet-container');
    const layers = d.querySelectorAll('.leaflet-tile-pane img.leaflet-tile, .leaflet-marker-pane .leaflet-marker-icon, .marker-cluster');
    const sb = d.getElementById('sb-stats');
    const fatal = sb && sb.textContent && sb.textContent.includes('加载失败');
    return !!(mapEl && layers.length > 0 && !fatal);
  },
});
registerSW();
