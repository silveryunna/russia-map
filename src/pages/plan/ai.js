// PlannerAI 客户端：站内 TokenHub 代理 + 本机自定义 OpenAI 兼容接口直连（2026-12-28 Phase 1 裁决）
// - 站内通道：POST /api/v1/ai/plan（Bearer = niuma-token-v1），Key 只在服务器环境变量，日配额按用户计数；
// - 自定义通道：endpoint / model / key 持久化保存在本机 localStorage['niuma-ai-custom-v1']（团队内互信已授权），
//   由浏览器直接调用 OpenAI 兼容 /chat/completions，服务端绝不落盘个人 Key；提示词与幻觉过滤共用 src/domain/ai-plan.js。
// - 默认免费离线规则由 generate.js 的「规则生成」按钮承担，不依赖任何 Key。
// 契约由 tools/test-plan-ai.mjs 守护。

import { TOKEN_KEY } from '../../shared/auth-session.js';
import { apiBase } from '../../shared/http.js';
import { buildAiPromptBody, parseAiPlanText } from '../../domain/ai-plan.js';

export const AI_MODEL_KEY = 'planner-ai-model';
export const AI_CUSTOM_KEY = 'niuma-ai-custom-v1';
export const LEGACY_AI_KEY = 'planner-ai-config'; // 旧会话级配置键：读到即一次性迁入本机持久化配置
export const SITE_PLAN_ENDPOINT = '/api/v1/ai/plan';
export const SITE_POLICY_ENDPOINT = '/api/v1/ai/policy';
export const AI_MAX_RETRIES = 2;
export const AI_RETRY_BASE_MS = 1000;

function newIdem() {
  const uuid = globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
  return `a${Date.now().toString(36)}-${String(uuid).replace(/[^\w-]/g, '').slice(0, 12)}`;
}

function safeStorage() {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const probe = '__ai_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

export function createAIClient({
  storage = safeStorage(),
  fetchImpl = typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null,
  toast = () => {},
  readLegacy = true,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  maxRetries = AI_MAX_RETRIES,
  retryBaseMs = AI_RETRY_BASE_MS,
} = {}) {
  const read = (k) => {
    try { return storage ? storage.getItem(k) : null; } catch { return null; }
  };
  const write = (k, v) => {
    try { if (storage) storage.setItem(k, v); } catch { /* 存不下不影响本次内存态 */ }
  };
  const remove = (k) => {
    try { if (storage) storage.removeItem(k); } catch { /* 同上 */ }
  };

  const siteToken = () => read(TOKEN_KEY) || '';

  let customObj = {};
  try {
    const saved = JSON.parse(read(AI_CUSTOM_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      customObj = {
        endpoint: String(saved.endpoint || '').trim(),
        key: String(saved.key || '').trim(),
        model: String(saved.model || '').trim(),
      };
      if (!customObj.endpoint && !customObj.key && !customObj.model) customObj = {};
    }
  } catch { customObj = {}; }

  // 旧「仅本次会话」键一次性迁入本机持久化，之后清掉旧键
  if (readLegacy) {
    try {
      const old = JSON.parse(read(LEGACY_AI_KEY) || 'null');
      if (old && typeof old === 'object' && (old.endpoint || old.key || old.model)) {
        customObj = {
          endpoint: String(old.endpoint || '').trim(),
          key: String(old.key || '').trim(),
          model: String(old.model || '').trim(),
        };
        write(AI_CUSTOM_KEY, JSON.stringify(customObj));
        toast('自定义 AI 配置已迁移为本机持久保存（可在高级设置里清除）');
      }
    } catch { /* 损坏旧配置忽略 */ }
    remove(LEGACY_AI_KEY);
  }

  function persistCustom(next) {
    const n = next && typeof next === 'object' ? next : {};
    customObj = {
      endpoint: String(n.endpoint || '').trim(),
      key: String(n.key || '').trim(),
      model: String(n.model || '').trim(),
    };
    if (!customObj.endpoint && !customObj.key && !customObj.model) {
      customObj = {};
      remove(AI_CUSTOM_KEY);
    } else {
      write(AI_CUSTOM_KEY, JSON.stringify(customObj));
    }
  }

  let info = null;
  let model = read(AI_MODEL_KEY) || '';

  async function loadInfo() {
    if (!fetchImpl) { info = null; return null; }
    try {
      const token = siteToken();
      const r = await fetchImpl(apiBase() + SITE_POLICY_ENDPOINT, token ? { headers: { Authorization: `Bearer ${token}` } } : {});
      const j = await r.json().catch(() => ({}));
      info = r.ok && !j.error ? j : null;
      if (info && Array.isArray(info.models) && info.models.length && !info.models.includes(model)) {
        model = info.models[0];
        write(AI_MODEL_KEY, model);
      }
    } catch {
      info = null;
    }
    return info;
  }

  function quotaHint() {
    if (customObj.endpoint) return { text: '已启用本机自定义接口（不占用站内次数）', warn: false };
    if (!info) return null;
    if (info.anonymous) return { text: '登录成员可用站内 AI（每日有限额）；也可自定义接口或离线规则', warn: false };
    const q = Number(info.quota);
    const rem = Number(info.remaining_today);
    if (!Number.isFinite(q) || !Number.isFinite(rem)) return null;
    const nearQuota = rem <= Math.max(1, Math.floor(q * 0.2));
    return { text: `今日剩余 ${rem}/${q} 次`, warn: nearQuota };
  }

  async function doRequest(url, init, parseFn) {
    const resp = await fetchImpl(url, init);
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.error) {
      const srvMsg = typeof data?.error === 'string' ? data.error : data?.error?.message;
      const e = new Error(srvMsg || `AI 接口 ${resp.status}`);
      e.status = resp.status || 500;
      e.retryable = resp.status >= 500 || resp.status === 408;
      throw e;
    }
    return parseFn(data);
  }

  async function generate(params, context) {
    if (!fetchImpl) throw new Error('当前环境不支持网络请求');
    const isCustom = !!customObj.endpoint;
    let endpoint;
    let headers = { 'Content-Type': 'application/json' };
    let bodyStr;
    let customBuilt = null;

    if (isCustom) {
      endpoint = customObj.endpoint;
      if (!/^https?:\/\//i.test(endpoint)) throw new Error('自定义 Endpoint 必须是 http(s):// 开头的完整地址');
      if (customObj.key) headers.Authorization = `Bearer ${customObj.key}`;
      customBuilt = buildAiPromptBody({
        params, context, model: customObj.model || model || '', defaultModel: customObj.model || model || 'deepseek-v4-pro',
      });
      bodyStr = JSON.stringify(customBuilt.payload);
    } else {
      const tok = siteToken();
      if (!tok) {
        const e = new Error('请先登录后再使用站内 AI（也可配置自定义接口或改用离线规则）');
        e.retryable = false;
        throw e;
      }
      endpoint = apiBase() + SITE_PLAN_ENDPOINT;
      headers.Authorization = `Bearer ${tok}`;
      const body = { params, context, idem: newIdem() };
      if (model) body.model = model;
      bodyStr = JSON.stringify(body);
    }

    let lastErr = null;
    let attempts = 0;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      attempts++;
      try {
        return await doRequest(endpoint, { method: 'POST', headers, body: bodyStr }, (data) => {
          let plan;
          let respModel = data.model || '';
          if (isCustom) {
            const content = data.choices?.[0]?.message?.content;
            const parsed = parseAiPlanText(content, {
              candidateNames: customBuilt.meta.candidateNames,
              maxDays: customBuilt.meta.days,
              city: customBuilt.meta.city,
            });
            if (parsed.error) {
              const e = new Error(`AI 返回格式不符：${parsed.error}`);
              e.retryable = false;
              e.status = 422;
              throw e;
            }
            plan = parsed.plan;
            respModel = respModel || customObj.model || model || '';
          } else {
            plan = data.plan || data;
            if (!plan || !Array.isArray(plan.days)) {
              const e = new Error('AI 返回格式不符');
              e.retryable = false;
              e.status = 422;
              throw e;
            }
          }
          if (!isCustom && typeof data.remaining === 'number' && info) info.remaining_today = data.remaining;
          return {
            ...plan,
            id: `p${Date.now().toString(36)}`,
            name: plan.name || `${params.city}行程`,
            city: params.city,
            date: params.date,
            source: 'ai',
            channel: isCustom ? 'custom' : 'site',
            model: respModel,
            createdAt: Date.now(),
          };
        });
      } catch (e) {
        lastErr = e;
        const retryable = e && e.retryable !== undefined ? e.retryable : (!e || e.status === undefined);
        if (!retryable || attempt >= maxRetries) break;
        await sleep(retryBaseMs * Math.pow(2, attempt));
      }
    }
    const msg = (lastErr && lastErr.message) || 'AI 生成失败';
    const retried = attempts - 1;
    throw new Error(retried > 0 ? `${msg}（已自动重试 ${retried} 次仍失败，请稍后再试或改用离线规则）` : msg);
  }

  return {
    siteToken,
    get custom() { return { ...customObj }; },
    set custom(next) { persistCustom(next); },
    // 兼容旧调用方对 session 属性的读写（现在持久化到本机 localStorage）
    get session() { return { ...customObj }; },
    set session(next) { persistCustom(next); },
    clearCustom() { persistCustom({}); },
    get info() { return info; },
    get model() { return model; },
    setModel(next) {
      model = next || '';
      write(AI_MODEL_KEY, model);
    },
    get ready() { return !!siteToken() || !!customObj.endpoint; },
    loadInfo,
    generate,
    quotaHint,
    buttonLabel() {
      if (customObj.endpoint) return '✨ AI 生成（自定义接口）';
      if (!siteToken()) return '✨ AI 生成（需登录）';
      if (info && info.site_enabled === false) return '✨ AI 生成（站内通道停用）';
      return '✨ AI 生成';
    },
  };
}
