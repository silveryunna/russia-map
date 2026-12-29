// 坐标变换兼容门面（P3.1 起纯算法已下沉至 src/domain/geo/coords.js，datum 投影统一走 Projector）
// 外部 tools（coords-test / audit-* 等）继续从这里 import 纯算法函数；旧 xy() 仅作兼容壳委托 Projector 当前底图 datum，不再直读 window.__amapActive__。
export { wgs2gcj, gcj2wgs, bd09ToGcj02, gcj2bd09, bd09ToWgs, wgsToBd09 } from '../../domain/geo/coords.js';
import { getMapProjector } from '../../domain/map/projector.js';

/** @deprecated 新代码请声明 datum 并经 getMapProjector().toMap() 投影；本函数仅为未迁移调用兜底 */
export function xy(lat, lon) {
  return getMapProjector().toMap(lat, lon);
}
