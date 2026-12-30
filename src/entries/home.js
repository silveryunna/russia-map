// index.html 显式启动入口
import '../shared/local-bundle-boot.js'; // 原生壳冷启动开屏一次性直进地图
import { mountHomePage } from '../pages/home.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const homePage = mountHomePage();
installCommonChrome({ nav: false, icp: true, ready: homePage.ready, containerSelector: '#home-app, main, body' });
registerSW();
