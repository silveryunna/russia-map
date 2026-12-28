// 站内 AI 行程生成代理（TokenHub）
// 红线：
//  1) 上游 URL 硬编码 https://tokenhub.tencentmaas.com/v1/chat/completions，绝不接受客户端传 URL（零 SSRF 面）；
//  2) Key 只从服务端环境变量 TOKENHUB_API_KEY 读取，绝不回传、绝不写库；
//  3) 个人自定义 endpoint/Key 不经服务端转发（浏览器直连，Key 只存用户本机 localStorage）；
//  4) 配额只用一张极简计数表 ai_daily_usage(user_id, day, count)——预约时原子 +1，失败退回；
//  5) 幂等：同 idem 在进程内共享同一次生成结果（重放不再调上游、不占配额）。
import { AiPlanBodySchema } from '../../src/domain/contracts/api.js';
import { buildAiPromptBody, parseAiPlanText } from '../../src/domain/ai-plan.js';
import { requireUser } from '../plugins/auth.js';
import { parseZod } from './auth.js';

export const TOKENHUB_CHAT_URL = 'https://tokenhub.tencentmaas.com/v1/chat/completions';

const shanghaiDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });

export function registerAiRoutes(app, { db, config, fetchImpl = globalThis.fetch }) {
  const idemCache = new Map(); // key `${userId}:${idem}` -> { expiresAt, promise }
  const lastStartAt = new Map(); // userId -> ms（无 idem 请求的 10s 防连点）

  function getUsed(userId, day) {
    const r = db.prepare('SELECT count FROM ai_daily_usage WHERE user_id = ? AND day = ?').get(userId, day);
    return Number(r?.count || 0);
  }

  // 配额策略（供前端显示剩余次数与可选模型；登录返回个人额度，未登录返回匿名说明）
  app.get('/api/v1/ai/policy', async (req) => {
    const models = config.tokenhubModels;
    if (!req.user) {
      return {
        anonymous: true, quota: config.aiDailyQuota, remaining_today: 0,
        models, has_custom: false, site_enabled: !!config.tokenhubKey,
      };
    }
    const quota = config.aiDailyQuota;
    const used = getUsed(req.user.id, shanghaiDay());
    return {
      anonymous: false, quota, remaining_today: Math.max(0, quota - used),
      models, has_custom: false, site_enabled: !!config.tokenhubKey,
    };
  });

  async function callUpstream({ payload, meta, model }) {
    let upstreamRes;
    try {
      upstreamRes = await fetchImpl(TOKENHUB_CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.tokenhubKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(config.aiTimeoutMs),
      });
    } catch (e) {
      const msg = e?.name === 'TimeoutError' ? 'AI 上游超时，请稍后再试' : 'AI 上游网络异常，请稍后再试';
      const err = new Error(msg);
      err.statusCode = 502;
      throw err;
    }
    if (!upstreamRes.ok) {
      const err = new Error(`AI 网关返回异常（HTTP ${upstreamRes.status}）`);
      err.statusCode = upstreamRes.status === 429 ? 503 : 502;
      throw err;
    }
    const j = await upstreamRes.json().catch(() => null);
    const content = j?.choices?.[0]?.message?.content;
    const parsed = parseAiPlanText(content, {
      candidateNames: meta.candidateNames,
      maxDays: meta.days,
      city: meta.city,
    });
    if (parsed.error) {
      const err = new Error(parsed.error);
      err.statusCode = 502;
      throw err;
    }
    return { plan: parsed.plan, model };
  }

  app.post('/api/v1/ai/plan', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    if (!config.tokenhubKey) return reply.code(503).send({ error: '站内 AI 未配置，请联系管理员' });

    const body = parseZod(AiPlanBodySchema, req.body, reply);
    if (!body) return;

    // 模型必须在服务端白名单内（防指定未授权贵价模型）
    const requested = String(body.model || '').replace(/[^\w./-]/g, '').slice(0, 60);
    const model = config.tokenhubModels.includes(requested) ? requested : config.tokenhubModels[0];

    let built;
    try {
      built = buildAiPromptBody({
        params: body.params, context: body.context, model, defaultModel: config.tokenhubModel,
      });
    } catch (e) {
      return reply.code(400).send({ error: e.message });
    }

    const idemKey = body.idem ? `${req.user.id}:${body.idem}` : '';
    const now = Date.now();
    // 惰性清理过期幂等缓存（15 分钟 TTL）
    for (const [k, v] of idemCache) {
      if (v.expiresAt <= now) idemCache.delete(k);
    }

    if (idemKey && idemCache.has(idemKey)) {
      const entry = idemCache.get(idemKey);
      try {
        const result = await entry.promise;
        const quota = config.aiDailyQuota;
        const used = getUsed(req.user.id, shanghaiDay());
        return { ...result, duplicate: true, remaining: Math.max(0, quota - used) };
      } catch (e) {
        return reply.code(e.statusCode || 502).send({ error: e.message || 'AI 生成失败' });
      }
    }

    if (!idemKey) {
      const prev = lastStartAt.get(req.user.id) || 0;
      if (now - prev < 10_000) {
        reply.header('Retry-After', '10');
        return reply.code(429).send({ error: '正在生成中，请稍候再试' });
      }
    }

    // 配额原子预约：成功才保留，任何失败路径退回计数
    const day = shanghaiDay();
    const quota = config.aiDailyQuota;
    const reserved = db.prepare(`
      INSERT INTO ai_daily_usage(user_id, day, count) VALUES(?, ?, 1)
      ON CONFLICT(user_id, day) DO UPDATE SET count = count + 1
      RETURNING count
    `).get(req.user.id, day);
    if (Number(reserved.count) > quota) {
      db.prepare('UPDATE ai_daily_usage SET count = MAX(0, count - 1) WHERE user_id = ? AND day = ?').run(req.user.id, day);
      reply.header('Retry-After', '3600');
      return reply.code(429).send({ error: `今日 AI 生成已达上限（${quota} 次），明天再来`, remaining: 0 });
    }

    const refund = () => {
      db.prepare('UPDATE ai_daily_usage SET count = MAX(0, count - 1) WHERE user_id = ? AND day = ?').run(req.user.id, day);
    };

    if (!idemKey) lastStartAt.set(req.user.id, now);
    const work = (async () => {
      try {
        return await callUpstream({ payload: built.payload, meta: built.meta, model });
      } catch (e) {
        refund();
        throw e;
      }
    })();

    if (idemKey) idemCache.set(idemKey, { expiresAt: now + 15 * 60_000, promise: work });

    try {
      const result = await work;
      const used = getUsed(req.user.id, day);
      return { ...result, channel: 'site', remaining: Math.max(0, quota - used) };
    } catch (e) {
      // 失败结果不缓存，允许客户端重试
      if (idemKey) idemCache.delete(idemKey);
      return reply.code(e.statusCode || 502).send({ error: e.message || 'AI 生成失败' });
    }
  });
}
