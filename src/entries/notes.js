// notes.html 显式启动入口（壳级装配统一走 installCommonChrome）
import { mountNotesPage } from '../pages/notes.js';
import { registerSW } from '../shared/sw-register.js';
import { installCommonChrome } from '../shared/app-chrome.js';

export const pageHandle = mountNotesPage();
installCommonChrome({ nav: true, icp: true, ready: pageHandle.ready, containerSelector: '#notes-app' });
registerSW();
