// AI 行程生成的提示词组装与结果清洗（纯函数，无 DOM / 网络 / storage）
// 两个消费方共用同一份口径：
//   1) 服务端站内代理（TokenHub，Key 只在服务端，URL 硬编码）
//   2) 浏览器直连用户自定义 endpoint（Key 只在本机浏览器，服务端不经手）
// 口径继承原 PHP ?a=plan：同城非 pending 点位 ≤150、动线 ≤10、字段白名单裁剪 + 幻觉点位剔除。

export const AI_SYSTEM_PROMPT = '你是旅行行程规划助手。根据用户给定的城市、天数、兴趣与候选点位，输出一份每日行程。'
  + '只输出一个 JSON 对象，不要输出任何其他文字、解释或代码围栏。格式：'
  + '{"name":"行程名称","days":[{"day":1,"slots":{"morning":["点位名"],"afternoon":["点位名"],"evening":["点位名"]},"tip":"当日提示"}]}。'
  + '规则：slots 中的点位名必须原样取自候选点位的 name 字段，禁止编造；每天 4-7 个点位；'
  + '同一 cluster（区域）的点位尽量安排在同一天；餐厅/咖啡/酒吧等餐饮类放在 evening；'
  + 'morning/afternoon/evening 每个时段 1-3 个点位；tip 用中文一句话。'
  + '开放时间：hours 是开放时段（24h 表示全天，unknown 表示未知）；hours 里的星期是闭馆日之外的开放日，'
  + '闭馆日绝对不能安排；last 是最晚入场时间，必须在该时间前到达；+1 表示营业到次日。'
  + '安排时必须给每个点位留足 duration 分钟（没有 duration 时按 60 分钟），并预留点位之间的通行时间；'
  + '每天从 09:00 开始、21:00 前结束，排不下就减少点位，禁止超时。ticket 只用于提示，不影响排程。';

const str = (v, max) => String(v ?? '').slice(0, max);

function briefPoint(p) {
  const brief = {};
  for (const k of ['name', 'type', 'cluster', 'highlight', 'tags']) {
    if (p[k] !== undefined) brief[k] = p[k];
  }
  const dur = Number(p.estimatedDuration);
  if (Number.isFinite(dur) && dur > 0) brief.duration = Math.trunc(dur);
  const cal = p.openCalendar;
  if (cal && typeof cal === 'object' && !Array.isArray(cal)) {
    if (cal.alwaysOpen) {
      brief.hours = '24h';
    } else if (cal.open || cal.days || cal.close) {
      let days = cal.days ?? '';
      if (Array.isArray(days)) days = days.join(',');
      days = str(days, 40);
      const open = str(cal.open, 5);
      const close = str(cal.close, 5);
      let span = `${days} ${open}-${close}`.trim();
      if (cal.crossDay) span += '+1';
      if (cal.lastEntry) span += ' last ' + str(cal.lastEntry, 5);
      if (Array.isArray(cal.exceptions)) {
        const notes = cal.exceptions.slice(0, 2)
          .filter((ex) => ex && typeof ex === 'object' && ex.note)
          .map((ex) => str(ex.note, 30));
        if (notes.length) span += ' / ' + notes.join('；');
      }
      brief.hours = span;
    }
  } else if (cal === 'unknown') {
    brief.hours = 'unknown';
  }
  if (typeof p.ticket === 'string' && p.ticket !== '') brief.ticket = str(p.ticket, 60);
  return brief;
}

export function sanitizeModelName(m, fallback = 'deepseek-v4-pro') {
  const clean = String(m || '').replace(/[^\w./-]/g, '').slice(0, 60);
  return clean || fallback;
}

/** 组装 OpenAI chat/completions 请求体。返回 { payload, meta }，meta 仅供本地清洗使用，勿发给上游。 */
export function buildAiPromptBody({ params = {}, context = {}, model = '', defaultModel = 'deepseek-v4-pro' } = {}) {
  const city = str(params.city, 30).trim();
  if (!city) throw new Error('缺少目的地');
  const days = Math.max(1, Math.min(7, Math.trunc(Number(params.days) || 3)));
  const date = str(params.date, 20).replace(/[^\d-]/g, '').slice(0, 10);
  const interests = (Array.isArray(params.interests) ? params.interests : []).slice(0, 8).map((x) => str(x, 10));

  const rawPoints = Array.isArray(context.points) ? context.points : [];
  const pts = rawPoints
    .filter((p) => p && typeof p === 'object' && p.city === city && !p.pending)
    .slice(0, 150)
    .map(briefPoint);
  const candidateNames = [...new Set(pts.map((p) => String(p.name || '')).filter(Boolean))];

  const rawRoutes = Array.isArray(context.routes) ? context.routes : [];
  const rts = rawRoutes
    .filter((r) => r && typeof r === 'object' && r.city === city)
    .slice(0, 10)
    .map((r) => ({
      name: str(r.name, 60),
      summary: str(r.summary, 200),
      steps: (Array.isArray(r.steps) ? r.steps : []).filter((st) => st && typeof st === 'object').slice(0, 30).map((st) => ({
        label: str(st.label ?? st.point, 60),
        note: str(st.note, 120),
      })),
    }));

  const userContent = JSON.stringify({ city, date, days, interests, points: pts, routes: rts });
  return {
    payload: {
      model: sanitizeModelName(model, defaultModel),
      max_tokens: 2000,
      messages: [
        { role: 'system', content: AI_SYSTEM_PROMPT },
        { role: 'user', content: userContent },
      ],
    },
    meta: { city, days, candidateNames },
  };
}

/** 从模型文本中提取 JSON（容忍 ```json 围栏或首尾夹杂说明文字）。 */
export function extractPlanJson(contentText) {
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const text = String(contentText || '').trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const v = JSON.parse(text);
    return isObj(v) ? v : null;
  } catch { /* 尝试截取大括号区间 */ }
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first < 0 || last <= first) return null;
  try {
    const v = JSON.parse(text.slice(first, last + 1));
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

/** 结构校验 + 幻觉过滤：slots 里的点位名必须在同城候选点位 name 集合内。 */
export function sanitizeAiPlan(raw, { candidateNames = [], maxDays = 7, city = '行程' } = {}) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.days)) return { error: 'AI 返回格式无法解析' };
  const nameSet = new Set(candidateNames.map(String));
  const valid = [];
  const dropped = [];
  for (const d of raw.days) {
    if (!d || typeof d !== 'object' || !d.slots || typeof d.slots !== 'object') continue;
    const slots = {};
    for (const sk of ['morning', 'afternoon', 'evening']) {
      const arr = Array.isArray(d.slots[sk]) ? d.slots[sk] : [];
      const keep = [];
      for (const n of arr) {
        const s = String(n);
        if (nameSet.has(s)) { if (!keep.includes(s)) keep.push(s); }
        else if (s) dropped.push(s);
      }
      slots[sk] = keep.slice(0, 4);
    }
    valid.push({ day: valid.length + 1, slots, tip: str(d.tip, 200) });
    if (valid.length >= maxDays) break;
  }
  if (!valid.length) return { error: 'AI 返回无有效行程' };
  const name = str(raw.name, 60).trim() || `${city}${maxDays}日游`;
  const plan = { name, days: valid };
  if (dropped.length) {
    plan.note = '已忽略 AI 建议的未知点位：' + [...new Set(dropped)].slice(0, 5).join('、');
  }
  return { plan };
}

export function parseAiPlanText(contentText, opts) {
  const raw = extractPlanJson(contentText);
  if (!raw) return { error: 'AI 返回格式无法解析' };
  return sanitizeAiPlan(raw, opts);
}
