// 地图工具动作分发器（纯映射逻辑）：只执行 tools-registry.js 注册表内存在的工具 id，两端共用一个分发器入口。
// 具体端侧行为（手机打开波轮薄轨 vs 桌面聚焦左栏筛选）由调用方注入 impl[toolId] 实现函数。
import { MAP_TOOLS } from '../../domain/map/tools-registry.js';

const VALID_IDS = new Set(MAP_TOOLS.map((t) => t.id));

export function createMapToolRunner(impl = {}) {
  return function runTool(toolId) {
    const id = String(toolId || '');
    if (!VALID_IDS.has(id)) return false;
    const fn = impl[id];
    if (typeof fn !== 'function') return false;
    fn(id);
    return true;
  };
}
