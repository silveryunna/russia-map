// index.html 显式启动入口（页面模块本体保持零顶层副作用，支持未来壳层按 mount/dispose 装卸）
import { mountHomePage } from '../pages/home.js';
import { registerSW } from '../shared/sw-register.js';
import { renderIcpFooter } from '../shared/icp-footer.js';

export const homePage = mountHomePage();
renderIcpFooter();
registerSW();
