// today.html 显式启动入口（壳级装配统一走 installCommonChrome）
import { mountTodayPage } from '../pages/today.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const pageHandle = mountTodayPage();
installCommonChrome({ nav: true, icp: true, ready: pageHandle.ready, containerSelector: '#today-app' });
registerSW();
