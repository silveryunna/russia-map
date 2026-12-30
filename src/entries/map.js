// map.html 唯一启动入口（只做显式挂载与壳级装配；map.js 本体零顶层副作用）
import { mountMapPage } from '../pages/map.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const mapReady = mountMapPage();
installCommonChrome({ nav: false, icp: true, ready: mapReady, containerSelector: '#map.leaflet-container' });
registerSW();
