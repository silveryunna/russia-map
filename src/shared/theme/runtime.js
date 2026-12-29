// 兼容门面：委托给统一 PrefsService（消除旧的独立 currentTheme 缓存与双键漂移）
// 外部既有 import 路径保持不变；设备开关与账号外观在 PrefsService 内分流持久化。
import './theme.css';
import {
  initPreferences, getThemeSnapshot, saveTheme as saveThemePref,
  getMiniCardsEnabled, setMiniCardsEnabled, subscribeTheme, subscribeMiniCards,
  setSublineMode, setClusterSummary, getClusterSummary, subscribePrefs, setDialFinish,
} from '../prefs/service.js';

export { subscribeTheme, subscribeMiniCards, setSublineMode, setClusterSummary, getClusterSummary, subscribePrefs, setDialFinish };

export function loadTheme() { return getThemeSnapshot(); }
export function applyTheme(theme) { return saveThemePref(theme); }
export function saveTheme(next) { return saveThemePref(next); }
export const updateTheme = saveTheme;

export function initTheme() {
  void initPreferences();
  return getThemeSnapshot();
}

export { getMiniCardsEnabled, setMiniCardsEnabled };
