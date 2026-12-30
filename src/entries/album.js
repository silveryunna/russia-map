// album.html 显式启动入口（壳级装配统一走 installCommonChrome）
import { mountAlbumPage } from '../pages/album.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const pageHandle = mountAlbumPage();
installCommonChrome({ nav: true, icp: true, ready: pageHandle.ready, containerSelector: '#album-app' });
registerSW();
