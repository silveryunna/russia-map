// 成员偏好云同步协调器（与 Trip/Visit Outbox 和 sync-engine 完全解耦）
// 规则：
// - getToken() 为空时任何路径都不发请求（双重守卫：协调器入口 + request 包装）；
// - 请求绑定发起时的 token，响应回来时 token 已变（切换/退出账号）则丢弃迟到结果；
// - 串行 promise 队列 + 乐观锁 baseRevision；409 自动 GET 合并重试一次；离线保留 dirty 待 online/下次编辑重推。
import { apiFetch } from '../http.js';
import { readToken, readUser } from '../auth-session.js';
import { accountCloudPayload, mergeAccountPayloads } from '../../domain/prefs/model.js';
import { getLocalDoc, applyMergedAccount, onAccountPrefsChanged } from './service.js';

const defaultRequest = async (method, url, { body, token } = {}) => apiFetch(url, { method, body, token });

export function createPrefsCloudSync({
  request = defaultRequest, getToken = readToken, getUser = readUser,
  store = { getLocalDoc, applyMergedAccount, onAccountPrefsChanged },
  now = () => Date.now(), debounceMs = 600, setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) {
  let revision = 0;
  let dirty = false;
  let timer = null;
  let chain = Promise.resolve();
  let started = false;
  let unsubHook = null;
  let onlineBound = false;

  function currentUserKey() {
    const u = getUser && getUser();
    return u && u.id ? String(u.id) : 'token:' + String(getToken() || '').slice(-8);
  }

  function guardedRequest(method, token, body) {
    if (!getToken()) return Promise.reject(Object.assign(new Error('guest-no-sync'), { code: 'guest' }));
    return request(method, '/api/v1/me/preferences', { ...(body !== undefined ? { body } : {}), token });
  }

  function enqueue(job) {
    const next = chain.then(job, job);
    chain = next.catch(() => {});
    return next;
  }

  function scheduleRetry() {
    if (timer || !getToken()) return;
    timer = setTimer(() => { timer = null; void enqueue(runSyncOnce).catch(() => {}); }, Math.max(debounceMs, 4000));
  }

  function schedulePush() {
    if (!getToken()) return;
    dirty = true;
    if (timer) clearTimer(timer);
    timer = setTimer(() => { timer = null; void enqueue(runPushOnly).catch(() => {}); }, debounceMs);
  }

  async function runPushOnly() {
    if (!getToken() || !dirty) return;
    const tok = getToken();
    const localCloud = accountCloudPayload(store.getLocalDoc(), now());
    try {
      const res = await guardedRequest('PUT', tok, { baseRevision: revision, preferences: localCloud });
      if (getToken() !== tok) return;
      revision = res.revision;
      dirty = false;
    } catch (e) {
      if (e && e.status === 409) {
        dirty = false; // runSyncOnce 会基于最新远端重新合并并按 needPush 推送
        await runSyncOnce();
      } else {
        dirty = true; // 网络失败保留脏标记，等待 online 或后续 flush
      }
    }
  }

  async function runSyncOnce() {
    if (!getToken()) return { skipped: 'guest' };
    const tok = getToken();
    try {
      const res = await guardedRequest('GET', tok);
      if (getToken() !== tok) return { skipped: 'token-changed' }; // 防迟到响应串号覆盖
      revision = res.revision || 0;
      let remote = res.preferences || null;
      if (remote) {
        const merge = mergeAccountPayloads(accountCloudPayload(store.getLocalDoc(), now()), remote, now());
        if (merge.changedLocal) store.applyMergedAccount(merge.merged);
        if (merge.needPush) {
          await putWithRetry(tok, merge.merged);
        }
      } else {
        // 云端尚无记录：本地有过真实自定义（时钟>0）才上行；纯默认用户不制造空行
        const localCloud = accountCloudPayload(store.getLocalDoc(), now());
        const hasCustom = Object.values(localCloud.clocks).some((c) => c > 0);
        if (hasCustom) await putWithRetry(tok, localCloud);
      }
      if (dirty) await runPushOnly(); // 合并期间用户又拖了滑块：尾巴上的最新改动继续推干净
      return { ok: true, revision };
    } catch (e) {
      scheduleRetry();
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  }

  async function putWithRetry(tok, payload) {
    try {
      const res = await guardedRequest('PUT', tok, { baseRevision: revision, preferences: payload });
      if (getToken() !== tok) return;
      revision = res.revision;
    } catch (e) {
      if (e && e.status === 409) {
        const fresh = await guardedRequest('GET', tok);
        if (getToken() !== tok) return;
        revision = fresh.revision || 0;
        if (!fresh.preferences) { await putWithRetryOnce(tok, payload); return; }
        const merge = mergeAccountPayloads(accountCloudPayload(store.getLocalDoc(), now()), fresh.preferences, now());
        if (merge.changedLocal) store.applyMergedAccount(merge.merged);
        await putWithRetryOnce(tok, merge.needPush ? merge.merged : fresh.preferences);
      } else throw e;
    }
  }

  async function putWithRetryOnce(tok, payload) {
    const res = await guardedRequest('PUT', tok, { baseRevision: revision, preferences: payload });
    if (getToken() !== tok) return;
    revision = res.revision;
  }

  const onOnline = () => { if (getToken()) void enqueue(runSyncOnce); };

  return {
    start() {
      if (started) return;
      started = true;
      unsubHook = store.onAccountPrefsChanged(() => schedulePush());
      if (!onlineBound && typeof window !== 'undefined') { onlineBound = true; window.addEventListener('online', onOnline); }
      void enqueue(runSyncOnce);
    },
    stop() {
      if (timer) clearTimer(timer);
      timer = null; dirty = false; started = false; revision = 0;
      if (unsubHook) { unsubHook(); unsubHook = null; }
      if (onlineBound && typeof window !== 'undefined') { window.removeEventListener('online', onOnline); onlineBound = false; }
    },
    // 测试与手动「立即同步」入口：取消防抖立刻串行执行合并与推送
    flush() {
      if (timer) { clearTimer(timer); timer = null; }
      return enqueue(async () => {
        await runSyncOnce();
        if (dirty) await runPushOnly();
      });
    },
    debugState() { return { revision, dirty, userKey: currentUserKey(), running: started }; },
  };
}

let singleton = null;

export function startAccountPrefsSync() {
  if (!readToken()) return null;
  if (!singleton) singleton = createPrefsCloudSync();
  singleton.start();
  return singleton;
}

export function stopAccountPrefsSync() {
  if (singleton) { singleton.stop(); singleton = null; }
}
