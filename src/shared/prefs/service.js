// 统一偏好 Store（单份内存文档，替代分散缓存；设备作用域与账号作用域严格分流）
import {
  LOCAL_PREFS_KEY, PREFS_LEGACY_KEYS,
  sanitizePreferences, defaultPreferences, prefsFromLegacy, legacyThemeMirror,
} from '../../domain/prefs/model.js';
import { sanitizeTheme, resolveSignalStyle, resolvePaperStyle, formatMiniCardsFlag } from '../../domain/theme/model.js';
import { normalizeSublineMode } from '../../domain/map/callout.js';
import { readToken } from '../auth-session.js';
import { readNativePrefsDoc, writeNativePrefsDoc } from './native-device.js';

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
let doc = null;
let initialized = false;
let nativeReadStarted = false;
let nativeTimer = null;
let accountHook = null;
let syncModulePromise = null;

const themeSubs = new Set();
const miniSubs = new Set();
const prefsSubs = new Set();

const safeGet = (k) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const safeSet = (k, v) => { try { window.localStorage.setItem(k, v); } catch { /* 隐私模式退内存 */ } };

function notifyAll(prev = {}) {
  if (doc) applyAppearanceVars(doc);
  const t = getThemeSnapshot();
  for (const fn of themeSubs) { try { fn(t); } catch { /* 订阅者隔离 */ } }
  for (const fn of miniSubs) { try { fn(doc.device.miniCardsEnabled); } catch { /* 忽略 */ } }
  for (const fn of prefsSubs) { try { fn(getPrefsSnapshot()); } catch { /* 忽略 */ } }
}

function scheduleNativeMirror() {
  if (!isBrowser || nativeTimer) return;
  nativeTimer = window.setTimeout(() => {
    nativeTimer = null;
    if (doc) void writeNativePrefsDoc(doc);
  }, 180);
}

function persist() {
  if (!isBrowser) return;
  safeSet(LOCAL_PREFS_KEY, JSON.stringify(doc));
  // 兼容镜像：老消费者与上一轮本地数据保持一致
  safeSet(PREFS_LEGACY_KEYS.theme, JSON.stringify(legacyThemeMirror(doc)));
  safeSet(PREFS_LEGACY_KEYS.miniCards, formatMiniCardsFlag(doc.device.miniCardsEnabled));
  scheduleNativeMirror();
}

export function applyAppearanceVars(prefs) {
  if (!isBrowser) return;
  const t = sanitizeTheme({ preset: prefs.appearance.preset, params: prefs.appearance.params });
  const root = document.documentElement;
  root.style.setProperty('--ef-signal', resolveSignalStyle(t).css);
  root.style.setProperty('--ef-paper-tone', resolvePaperStyle(t).css);
  root.style.setProperty('--ef-card-top-bg', prefs.appearance.params.cardTopBand ? 'var(--ef-signal)' : 'var(--ef-g2)');
  root.dataset.signalPreset = prefs.appearance.preset;
  root.dataset.dialFinish = prefs.appearance.dialFinish === 'silver' ? 'silver' : 'black';
}

export function getPrefsSnapshot() {
  if (!doc) doc = sanitizePreferences(defaultPreferences(0), 0);
  return JSON.parse(JSON.stringify(doc));
}

export function getLocalDoc() { return getPrefsSnapshot(); }

export function getThemeSnapshot() {
  const p = getPrefsSnapshot();
  return { version: 1, preset: p.appearance.preset, params: { ...p.appearance.params }, sublineMode: p.sublineMode, dialFinish: p.appearance.dialFinish || 'black' };
}

export function onAccountPrefsChanged(fn) {
  accountHook = typeof fn === 'function' ? fn : null;
  return () => { if (accountHook === fn) accountHook = null; };
}

function touchAccount(field, now) {
  doc.clocks[field] = now;
  doc.savedAtMs = now;
  persist();
  notifyAll();
  if (accountHook) { try { accountHook(field); } catch { /* 同步层异常不阻断本地偏好 */ } }
}

// 只改配色 appearance，不碰 sublineMode（修复切预设把副行模式重置回 smart 的隐患）
export function saveTheme(input) {
  const now = Date.now();
  if (!doc) getPrefsSnapshot();
  const mergedTheme = sanitizeTheme({ preset: input && input.preset, params: input && input.params, dialFinish: input && input.dialFinish });
  const keepFinish = input && (input.dialFinish === 'black' || input.dialFinish === 'silver') ? input.dialFinish : (doc.appearance.dialFinish || 'black');
  const nextAppearance = { preset: mergedTheme.preset, params: { ...mergedTheme.params }, dialFinish: keepFinish };
  if (JSON.stringify(nextAppearance) !== JSON.stringify(doc.appearance)) {
    doc.appearance = nextAppearance;
    touchAccount('appearance', now);
  }
  return getThemeSnapshot();
}

export function setDialFinish(mode) {
  const v = mode === 'silver' ? 'silver' : 'black';
  if (!doc) getPrefsSnapshot();
  if (doc.appearance.dialFinish !== v) {
    doc.appearance = { ...doc.appearance, dialFinish: v };
    touchAccount('appearance', Date.now());
  }
  return v;
}

export function setSublineMode(mode) {
  const m = normalizeSublineMode(mode);
  if (!doc) getPrefsSnapshot();
  if (m !== doc.sublineMode) { doc.sublineMode = m; touchAccount('sublineMode', Date.now()); }
  return m;
}

export function setClusterSummary(on) {
  const v = !!on;
  if (!doc) getPrefsSnapshot();
  if (v !== doc.clusterSummary) { doc.clusterSummary = v; touchAccount('clusterSummary', Date.now()); }
  return v;
}

export function getClusterSummary() { if (!doc) getPrefsSnapshot(); return doc.clusterSummary; }

// 云合并结果落地：保留本地 device 字段与本地时钟规则，不触发回推 hook（防 A→B→A 乒乓）
export function applyMergedAccount(cloudPayload) {
  if (!doc) getPrefsSnapshot();
  const now = Date.now();
  const clean = sanitizePreferences({ ...doc, appearance: cloudPayload.appearance, sublineMode: cloudPayload.sublineMode, clusterSummary: cloudPayload.clusterSummary, clocks: cloudPayload.clocks }, now);
  const accountChanged = JSON.stringify(clean.appearance) !== JSON.stringify(doc.appearance)
    || clean.sublineMode !== doc.sublineMode || clean.clusterSummary !== doc.clusterSummary;
  doc.appearance = clean.appearance;
  doc.sublineMode = clean.sublineMode;
  doc.clusterSummary = clean.clusterSummary;
  doc.clocks = { ...clean.clocks };
  doc.savedAtMs = now;
  persist();
  applyAppearanceVars(doc);
  if (accountChanged) notifyAll();
}

export function getMiniCardsEnabled() {
  if (!doc) doc = sanitizePreferences(defaultPreferences(0), Date.now());
  return doc.device.miniCardsEnabled;
}

export function setMiniCardsEnabled(on) {
  const v = !!on;
  if (!doc) getPrefsSnapshot();
  if (doc.device.miniCardsEnabled !== v) {
    doc.device.miniCardsEnabled = v;
    doc.savedAtMs = Date.now();
    persist();
    applyAppearanceVars(doc);
    // 设备开关只通知 miniSubs，绝不触发 accountHook（零上云）
    for (const fn of miniSubs) { try { fn(v); } catch { /* 忽略 */ } }
  }
  return v;
}

export function subscribeTheme(fn) { themeSubs.add(fn); return () => themeSubs.delete(fn); }
export function subscribeMiniCards(fn) { miniSubs.add(fn); return () => miniSubs.delete(fn); }
export function subscribePrefs(fn) { prefsSubs.add(fn); return () => prefsSubs.delete(fn); }

export function initPreferences() {
  if (!isBrowser) return defaultPreferences(0);
  if (!doc) {
    const rawLocal = safeGet(LOCAL_PREFS_KEY);
    if (rawLocal) {
      try { doc = sanitizePreferences(JSON.parse(rawLocal), Date.now()); }
      catch { doc = prefsFromLegacy(safeGet(PREFS_LEGACY_KEYS.theme), safeGet(PREFS_LEGACY_KEYS.miniCards), Date.now()); }
    } else {
      doc = prefsFromLegacy(safeGet(PREFS_LEGACY_KEYS.theme), safeGet(PREFS_LEGACY_KEYS.miniCards), Date.now());
    }
  }
  applyAppearanceVars(doc);
  persist();

  if (!initialized) {
    initialized = true;
    window.addEventListener('storage', (e) => {
      if (e.key !== LOCAL_PREFS_KEY || !e.newValue) return;
      try {
        doc = sanitizePreferences(JSON.parse(e.newValue), Date.now());
        applyAppearanceVars(doc);
        notifyAll();
      } catch { /* 坏数据忽略 */ }
    });
  }

  // 原生壳恢复：若本机 Capacitor Preferences 里保存的文档更新（例如刚换服务器 origin），取回完整本机偏好
  if (!nativeReadStarted) {
    nativeReadStarted = true;
    void readNativePrefsDoc().then((nativeRaw) => {
      if (!nativeRaw) return;
      const nativeDoc = sanitizePreferences(nativeRaw, Date.now());
      if (nativeDoc.savedAtMs > (doc.savedAtMs || 0)) {
        doc = nativeDoc;
        persist();
        applyAppearanceVars(doc);
        notifyAll();
      }
    });
  }

  // 成员登录态才懒加载云同步分包；游客连同步代码都不下载、更不会发请求（登录/退出后再次调用本函数即可启停）
  const hasToken = !!readToken();
  if (!hasToken) {
    if (syncModulePromise) syncModulePromise.then((m) => m.stopAccountPrefsSync());
    return Promise.resolve(getPrefsSnapshot());
  }
  if (!syncModulePromise) syncModulePromise = import('./cloud-sync.js');
  return syncModulePromise.then((m) => {
    m.startAccountPrefsSync();
    return getPrefsSnapshot();
  });
}
