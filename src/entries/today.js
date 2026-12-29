// today.html 显式启动入口（页面模块零顶层副作用，壳级公共装配在这里显式调用）
import { mountTodayPage } from '../pages/today.js';
import { registerSW } from '../shared/sw-register.js';
import { renderIcpFooter } from '../shared/icp-footer.js';
import { installAppNav } from '../shared/app-nav.js';

export const pageHandle = mountTodayPage();
installAppNav();
renderIcpFooter();
registerSW();
