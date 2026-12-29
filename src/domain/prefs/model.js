// 统一偏好纯契约与按字段合并（前后端共用，零 DOM / 零网络 / 零 hex 字面量）
// 作用域划分：
// - device：只存本机（原生壳走 Capacitor Preferences 镜像防换 origin 丢失，永不进云端 payload）；
// - appearance / sublineMode / clusterSummary：账号作用域，成员可云端漫游；时钟按字段独立 LWW 合并，互不覆盖。
import {
  defaultTheme, parseStoredTheme, sanitizeTheme, readMiniCardsFlag,
} from '../theme/model.js';
import { normalizeSublineMode } from '../map/callout.js';

export const LOCAL_PREFS_KEY = 'map.preferences.v1';
export const SYNC_META_KEY = 'map.preferences.syncmeta.v1';
export const ACCOUNT_PREF_FIELDS = ['appearance', 'sublineMode', 'clusterSummary'];
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const safeNum = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
export const clampClock = (v, nowMs) => Math.round(Math.max(0, Math.min(safeNum(v, 0), nowMs + CLOCK_SKEW_MS)));

function appearanceFromRaw(raw, nowMs) {
  const t = sanitizeTheme({ preset: raw && raw.preset, params: raw && raw.params, dialFinish: raw && raw.dialFinish });
  return { preset: t.preset, params: t.params, dialFinish: t.dialFinish };
}

export function defaultPreferences(nowMs = 0) {
  const d = defaultTheme();
  return {
    version: 1,
    savedAtMs: 0,
    device: { miniCardsEnabled: false },
    appearance: { preset: d.preset, params: { ...d.params }, dialFinish: d.dialFinish },
    sublineMode: 'smart',
    clusterSummary: true,
    clocks: { appearance: 0, sublineMode: 0, clusterSummary: 0 },
  };
}

export function sanitizePreferences(raw, nowMs = 0) {
  const base = defaultPreferences(nowMs);
  if (!isObj(raw)) return base;
  const dev = isObj(raw.device) ? raw.device : {};
  const clocks = isObj(raw.clocks) ? raw.clocks : {};
  return {
    version: 1,
    savedAtMs: clampClock(raw.savedAtMs, nowMs),
    device: {
      miniCardsEnabled: typeof dev.miniCardsEnabled === 'boolean' ? dev.miniCardsEnabled : false,
    },
    appearance: appearanceFromRaw(isObj(raw.appearance) ? raw.appearance : base.appearance, nowMs),
    sublineMode: raw.sublineMode == null ? base.sublineMode : normalizeSublineMode(raw.sublineMode),
    clusterSummary: typeof raw.clusterSummary === 'boolean' ? raw.clusterSummary : base.clusterSummary,
    clocks: {
      appearance: clampClock(clocks.appearance, nowMs),
      sublineMode: clampClock(clocks.sublineMode, nowMs),
      clusterSummary: clampClock(clocks.clusterSummary, nowMs),
    },
  };
}

// 云端白名单投影：只含三个账号字段与对应时钟，绝不带 device 或本地 savedAtMs
export function accountCloudPayload(prefs, nowMs = 0) {
  const p = sanitizePreferences(prefs, nowMs);
  return {
    version: 1,
    appearance: { preset: p.appearance.preset, params: { ...p.appearance.params }, dialFinish: p.appearance.dialFinish },
    sublineMode: p.sublineMode,
    clusterSummary: p.clusterSummary,
    clocks: { ...p.clocks },
  };
}

// 服务端 PUT 入参严格清洗（只允许账号字段；非对象或缺 appearance 直接 400 语义由路由判断）
export function sanitizeCloudPayload(raw, nowMs = 0) {
  if (!isObj(raw) || !isObj(raw.appearance)) return { ok: false, error: 'preferences.appearance 必须为对象' };
  return { ok: true, value: accountCloudPayload(raw, nowMs) };
}

function sameVal(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

// 按字段时钟 LWW 合并：两设备分别改「配色」与「副行模式」不会互相覆盖；时钟相同则服务端优先防乒乓
export function mergeAccountPayloads(localRaw, remoteRaw, nowMs) {
  const local = sanitizeCloudPayload(localRaw, nowMs).value || accountCloudPayload(defaultPreferences(nowMs), nowMs);
  const remote = sanitizeCloudPayload(remoteRaw, nowMs).value || accountCloudPayload(defaultPreferences(nowMs), nowMs);
  const merged = { version: 1, appearance: null, sublineMode: 'smart', clusterSummary: true, clocks: { appearance: 0, sublineMode: 0, clusterSummary: 0 } };
  for (const f of ACCOUNT_PREF_FIELDS) {
    const lc = local.clocks[f] || 0, rc = remote.clocks[f] || 0;
    const takeLocal = lc > rc;
    merged[f] = takeLocal ? local[f] : remote[f];
    if (f === 'appearance') merged.appearance = { preset: merged[f].preset, params: { ...merged[f].params }, dialFinish: merged[f].dialFinish || 'black' };
    merged.clocks[f] = Math.max(lc, rc);
  }
  return {
    merged,
    changedLocal: !sameVal(merged, local),
    needPush: !sameVal(merged, remote),
  };
}

// 迁移旧的 map.theme.v1 与 map.ui.miniCards.v1：旧用户已有本地配置时给当前时钟，首次拉云时不被空云端误盖
export function prefsFromLegacy(legacyThemeText, miniFlagText, nowMs = 0) {
  const t = parseStoredTheme(legacyThemeText);
  const hasLegacyTheme = typeof legacyThemeText === 'string' && legacyThemeText.length > 0;
  return {
    ...defaultPreferences(nowMs),
    appearance: { preset: t.preset, params: { ...t.params }, dialFinish: t.dialFinish },
    sublineMode: t.sublineMode,
    device: { miniCardsEnabled: readMiniCardsFlag(miniFlagText) },
    clocks: {
      appearance: hasLegacyTheme ? nowMs : 0,
      sublineMode: hasLegacyTheme ? nowMs : 0,
      clusterSummary: 0,
    },
  };
}

// 写回兼容的旧键，保证旧消费者与既有测试平滑过渡
export function legacyThemeMirror(prefs) {
  return { version: 1, preset: prefs.appearance.preset, params: { ...prefs.appearance.params }, sublineMode: prefs.sublineMode, dialFinish: prefs.appearance.dialFinish || 'black' };
}

export const PREFS_LEGACY_KEYS = { theme: 'map.theme.v1', miniCards: 'map.ui.miniCards.v1' };
