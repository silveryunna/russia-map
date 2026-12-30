// list.html 显式启动入口（壳级装配统一走 installCommonChrome）
import { mountListPage } from '../pages/list.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const pageHandle = mountListPage();
installCommonChrome({ nav: true, icp: true, ready: pageHandle.ready, containerSelector: '#list-app' });
registerSW();
