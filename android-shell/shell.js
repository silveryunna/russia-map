import { DEFAULT_SERVER_URL, CLIENT_NATIVE_API, normalizeServerUrl, evaluateHandshake } from './shell-logic.js';

const $ = (id) => document.getElementById(id);
const input = $('server-url');
const statusEl = $('status');
const subEl = $('sub');
const btnConnect = $('btn-connect');
const btnCache = $('btn-cache');

const say = (msg, isErr = false) => {
  statusEl.textContent = msg || '';
  statusEl.classList.toggle('err', Boolean(isErr));
};

async function nativeShellCall(method, opts = {}) {
  try {
    const cap = window.Capacitor;
    if (cap && typeof cap.nativePromise === 'function' && cap.isNativePlatform && cap.isNativePlatform()) {
      return await cap.nativePromise('NativeShell', method, opts);
    }
  } catch (e) { /* 忽略原生插件异常，回退 localStorage */ }
  return null;
}

async function getSavedUrl() {
  const r = await nativeShellCall('getSavedServerUrl');
  if (r && r.url) return r.url;
  try { return localStorage.getItem('niuma-shell-server') || DEFAULT_SERVER_URL; } catch { return DEFAULT_SERVER_URL; }
}

async function saveUrl(url) {
  try { localStorage.setItem('niuma-shell-server', url); } catch { /* ignore */ }
  await nativeShellCall('setServerUrl', { url });
}

async function fetchWithTimeout(url, ms = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
    return res;
  } finally {
    clearTimeout(t);
  }
}

let busy = false;
async function connect({ useCacheOnly = false } = {}) {
  if (busy) return;
  const norm = normalizeServerUrl(input.value);
  if (!norm.ok) { say(norm.error, true); return; }
  const base = norm.url;
  input.value = base;
  await saveUrl(base);
  if (useCacheOnly) {
    say('正在尝试打开本机已缓存页面…');
    await nativeShellCall('loadRemote', { url: base + '/' });
    return;
  }
  busy = true;
  btnConnect.disabled = true;
  btnCache.disabled = true;
  try {
    say('正在检查服务器连接与版本兼容…');
    const res = await fetchWithTimeout(`${base}/api/v1/health?_=${Date.now()}`, 10000);
    if (!res || !res.ok) throw new Error(`服务器返回 HTTP ${res ? res.status : '未知'}`);
    const health = await res.json();
    const hs = evaluateHandshake(health, { clientNativeApi: CLIENT_NATIVE_API });
    if (!hs.ok) { say(hs.error, true); return; }
    say(`连接成功（服务版本 ${hs.version ? hs.version.slice(0, 7) : '未知'}），正在进入…`);
    const r = await nativeShellCall('loadRemote', { url: base + '/' });
    if (!r) window.location.href = base + '/';
  } catch (err) {
    const msg = (err && err.name === 'AbortError') ? '连接超时（10 秒）' : String((err && err.message) || err);
    say(`暂时连不上服务器：${msg}\n请检查手机网络（无需代理即可访问腾讯云主站）。若你以前在本机打开过网站，可点下方「尝试打开本机离线缓存页」。`, true);
    subEl.textContent = '未连接成功，请检查网络后重试';
  } finally {
    busy = false;
    btnConnect.disabled = false;
    btnCache.disabled = false;
  }
}

btnConnect.addEventListener('click', () => { void connect(); });
btnCache.addEventListener('click', () => { void connect({ useCacheOnly: true }); });

(async () => {
  const saved = await getSavedUrl();
  input.value = saved;
  const params = new URLSearchParams(location.search);
  if (params.get('loadError') === '1') {
    subEl.textContent = '网络暂时不可用，已返回本地启动页';
    say('在线页面加载失败（当前可能处于离线环境且该页面尚未缓存）。可点「重新连接」或「尝试打开本机离线缓存页」。', true);
    return;
  }
  if (params.get('manual') === '1') {
    subEl.textContent = '已手动打开启动设置页';
    say('你可以修改服务器地址后重新连接，或直接关闭本页。');
    return;
  }
  // 无查询参数的默认路径（不应被看到，MainActivity 已直载远程站）：兜底静默连接，不显示卡片
  document.body.classList.remove('show-card');
  // 自动进入：兜底路径自动连默认/上次服务器；用户聚焦输入框则取消自动跳
  let cancelled = false;
  input.addEventListener('focus', () => { cancelled = true; });
  subEl.textContent = '正在自动进入牛马旅行…';
  setTimeout(() => { if (!cancelled) void connect(); }, 300);
})();
