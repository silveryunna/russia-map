// Web ↔ 安卓原生壳桥接（Phase 2.5 native-shell）
// 纯运行时探测 window.Capacitor（不 import 任何 @capacitor/* npm 包，不污染浏览器 bundle 依赖图）。
// 远程壳模式下网页由 https://julyyunna.art 提供，桥由原生在文档起始注入 window.Capacitor：
// - 浏览器内 isNativeApp() === false：所有函数安全回退（download 回退 Blob 下载，提醒回 not-native）；
// - 安卓壳内：本地通知（LocalNotifications）+ 文件写入缓存后调系统分享面板（Filesystem + Share）。

export const NATIVE_HANDSHAKE_VERSION = 1;

export function isNativeApp(win = globalThis.window) {
  const cap = win && win.Capacitor;
  return Boolean(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

export function callNative(pluginName, methodName, options = {}, win = globalThis.window) {
  const cap = win && win.Capacitor;
  if (!cap || !isNativeApp(win)) return Promise.reject(new Error(`原生环境不可用：${pluginName}.${methodName}`));
  if (typeof cap.nativePromise === 'function') return cap.nativePromise(pluginName, methodName, options);
  const plugin = cap.Plugins && cap.Plugins[pluginName];
  if (plugin && typeof plugin[methodName] === 'function') {
    return Promise.resolve(plugin[methodName](options));
  }
  return Promise.reject(new Error(`原生插件未就绪：${pluginName}`));
}

/** 把网页 localStorage 中的登录 token/userId 同步给原生插件内存（供原生照片 <img> 缓存拉流与原生后台上传队列携带 Bearer） */
export function syncNativeAuthToken(win = globalThis.window) {
  try {
    if (!isNativeApp(win)) return false;
    const cap = win.Capacitor;
    const ns = cap.Plugins && cap.Plugins.NativeShell;
    if (!ns || typeof ns.setAuthSession !== 'function') return false; // 旧壳无此方法安静跳过
    let token = '', userId = '';
    try {
      token = (win.localStorage && win.localStorage.getItem('niuma-token-v1')) || '';
      const rawUser = win.localStorage && win.localStorage.getItem('niuma-user-v1');
      if (rawUser) { const u = JSON.parse(rawUser); userId = u && u.id ? String(u.id) : ''; }
    } catch { /* ignore */ }
    Promise.resolve(ns.setAuthSession({ token, userId })).catch(() => {});
    return true;
  } catch { return false; }
}

/** 纯函数：整数分钟 → HH:MM（非负有限数，可超 1440 取模） */
export function minutesToHHMM(min) {
  const m = ((Math.round(Number(min)) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// 稳定 FNV-1a 32 位哈希 → 1..2000000000 的正 int32（Android 通知 id 要求 int32）
export function reminderIdFor(key) {
  let h = 0x811c9dc5;
  const s = String(key);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return ((h >>> 0) % 2000000000) + 1;
}

/**
 * 纯函数：把 [{ itemId, title, timeHHMM, body? }] 转为 LocalNotifications 通知对象数组。
 * 只保留合法时间且晚于 nowMs+30s 的条目（过去的时刻不响）；at 用 UTC ISO 字符串（原生侧按 UTC 解析）。
 */
export function buildReminderNotifications(items, { dateISO, nowMs = Date.now() } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateISO || ''))) return [];
  const out = [];
  const used = new Set();
  for (const it of Array.isArray(items) ? items : []) {
    if (!it) continue;
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(it.timeHHMM || ''));
    if (!m) continue;
    const dt = new Date(`${dateISO}T${it.timeHHMM}:00`);
    if (!Number.isFinite(dt.getTime())) continue;
    if (dt.getTime() <= nowMs + 30_000) continue;
    const title = String(it.title || '行程提醒').slice(0, 80);
    let id = reminderIdFor(`niuma:${dateISO}:${it.itemId || ''}:${it.timeHHMM}:${title}`);
    while (used.has(id)) id = (id % 2000000000) + 1;
    used.add(id);
    out.push({
      id,
      title,
      body: String(it.body || title).slice(0, 200),
      schedule: { at: dt.toISOString(), allowWhileIdle: true },
      extra: { niumaReminder: true },
    });
  }
  return out;
}

/** 开启/刷新今日行程本地提醒（先清掉本应用旧的 niumaReminder 通知再排新的，重复点击不会叠加） */
export async function scheduleTodayReminders(items, { dateISO, nowMs = Date.now(), win } = {}) {
  const w = win || globalThis.window;
  if (!isNativeApp(w)) return { ok: false, code: 'not-native', message: '本地提醒仅在安卓 App 内可用' };
  try {
    const perm = await callNative('LocalNotifications', 'requestPermissions', {}, w);
    if (!perm || perm.display !== 'granted') {
      return { ok: false, code: 'permission-denied', message: '系统通知权限未授予，请在安卓设置中允许牛马旅行通知' };
    }
    const pending = await callNative('LocalNotifications', 'getPending', {}, w).catch(() => ({ notifications: [] }));
    const old = (pending && Array.isArray(pending.notifications) ? pending.notifications : [])
      .filter((n) => n && n.extra && n.extra.niumaReminder)
      .map((n) => ({ id: Number(n.id) }))
      .filter((x) => Number.isInteger(x.id));
    if (old.length) await callNative('LocalNotifications', 'cancel', { notifications: old }, w).catch(() => {});
    const notifications = buildReminderNotifications(items, { dateISO, nowMs });
    if (!notifications.length) {
      return { ok: true, count: 0, message: '今天剩余时间没有可提醒的排程条目（过去时刻不补响）' };
    }
    await callNative('LocalNotifications', 'schedule', { notifications }, w);
    return { ok: true, count: notifications.length, message: `已设置 ${notifications.length} 条今日行程本地提醒` };
  } catch (err) {
    return { ok: false, code: 'error', message: '设置本地提醒失败：' + String((err && err.message) || err) };
  }
}

/** 原生文件导出：UTF-8 写入应用 Cache 目录（FileProvider 已覆盖），再用系统分享面板发微信/保存文件 */
export async function shareTextFile(name, text, win = globalThis.window) {
  const safeName = String(name || 'export.txt').replace(/[\\/]/g, '_').slice(0, 120) || 'export.txt';
  await callNative('Filesystem', 'writeFile', {
    path: safeName, data: String(text ?? ''), directory: 'CACHE', encoding: 'utf8', recursive: true,
  }, win);
  const uriRes = await callNative('Filesystem', 'getUri', { path: safeName, directory: 'CACHE' }, win);
  if (!uriRes || !uriRes.uri) throw new Error('未获取到文件 URI');
  await callNative('Share', 'share', { title: safeName, files: [uriRes.uri], dialogTitle: '保存或分享文件' }, win);
  return { ok: true, mode: 'share', uri: uriRes.uri };
}

let lastSyncedServerOrigin = '';

/**
 * 本地包/原生壳服务器源同步：前端 localStorage['niuma-api-origin'] 是唯一个人配置入口，
 * 同步写入原生 AppRuntime Preferences（供原生照片拉流、原生后台上传、天地图反代与界面包下载使用），
 * 杜绝「apiFetch 走 A 源、原生拉流/上传走 B 源」双配置源分裂。
 */
export function syncServerOriginToNative(win = globalThis.window) {
  if (!isNativeApp(win)) return Promise.resolve(false);
  let custom = '';
  try { custom = (win.localStorage && win.localStorage.getItem('niuma-api-origin') || '').trim(); } catch { custom = ''; }
  const target = custom || 'https://julyyunna.art';
  if (lastSyncedServerOrigin === target) return Promise.resolve(true);
  return callNative('NativeShell', 'setServerUrl', { url: target }, win)
    .then(() => { lastSyncedServerOrigin = target; return true; })
    .catch(() => false);
}
