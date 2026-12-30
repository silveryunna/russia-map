// account.html 显式启动入口（壳级装配统一走 installCommonChrome）
import { mountAccountPage } from '../pages/account.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const pageHandle = mountAccountPage();
installCommonChrome({ nav: true, icp: true, ready: pageHandle.ready, containerSelector: '#account-app' });
registerSW();
