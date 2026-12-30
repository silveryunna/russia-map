// index.html 显式启动入口
import '../shared/local-bundle-boot.js'; // 仅旧远程壳 v1.0.4 开屏一次性跳地图（新本地包由原生 appStartPath 直进地图）
import { mountHomePage } from '../pages/home.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const homePage = mountHomePage();
installCommonChrome({ nav: false, icp: true, ready: homePage.ready, containerSelector: '#home-app, main, body' });
registerSW();
