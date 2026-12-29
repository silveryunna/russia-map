// notes.html 显式启动入口（页面模块零顶层副作用，壳级公共装配在这里显式调用）
import { mountNotesPage } from '../pages/notes.js';
import { registerSW } from '../shared/sw-register.js';
import { installAppNav } from '../shared/app-nav.js';

export const pageHandle = mountNotesPage();
installAppNav();
registerSW();
