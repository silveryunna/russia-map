// 点位编辑器懒加载入口桥：地图与非地图页统一调 openPlaceEditor(opts)，首次使用才动态 import 编辑器与样式
let editorModulePromise = null;

export function openPlaceEditor(opts = {}) {
  if (!editorModulePromise) {
    editorModulePromise = import('./place-editor-sheet.js').catch((e) => { editorModulePromise = null; throw e; });
  }
  return editorModulePromise.then((m) => m.openPlaceEditorSheet(opts)).catch(() => null);
}
