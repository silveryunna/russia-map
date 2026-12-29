// map.html 唯一启动入口（只做显式挂载；map.js 本体保持零顶层副作用，允许被安全引用）
import { mountMapPage } from '../pages/map.js';
import { registerSW } from '../shared/sw-register.js';
import { renderIcpFooter } from '../shared/icp-footer.js';

void mountMapPage();
registerSW();
renderIcpFooter();
