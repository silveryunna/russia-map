// 地图源码静态门读取助手（P3.3b map.js 模块化拆瘦后，各源码静态契约门统一读取「组装根 + 拆分模块」合并文本，约束不随拆文件减弱）
import { readFileSync } from 'node:fs';

export const MAP_CORE_MODULE_PATHS = [
  'src/pages/map.js',
  'src/pages/map/map-context.js',
  'src/pages/map/map-display-fns.js',
  'src/pages/map/map-popup-taxonomy.js',
  'src/pages/map/map-markers-ops.js',
  'src/pages/map/map-chrome-helpers.js',
  'src/pages/map/map-map-init.js',
  'src/pages/map/map-events-bind.js',
  'src/pages/map/map-boot-main.js',
];

export function readMapSourceBundle() {
  return MAP_CORE_MODULE_PATHS.map((rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8')).join('\n\n');
}
