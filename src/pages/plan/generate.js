// 新建行程：表单渲染 + 规则引擎 / AI 生成 + 生成结果落库。
// 与 plan.js 的分工：这里只管"从表单到落库"，不碰列表与编辑器渲染。
// ctx 约定：app/view/meta/cache/ai/store/toast/render/refreshTrips/esc/
//           current(setter)/resetUndo/isGenerating()/setGenerating()

import { INTERESTS, PLAN_DAYS_MAX, clampDays, ruleEngine } from '../../domain/plan/engine.js';
import { evaluateDay } from '../../domain/plan/feasibility.js';
import { createChangeEvent } from '../../domain/trip/schema.js';
import { countNeedsConfirm } from '../../domain/trip/edit.js';
import { migratePlansV1 } from '../../domain/trip/migrate.js';
import { sourceLabel } from '../../domain/plan/format.js';
import { readUser } from '../../shared/auth-session.js';
import { canGenerateNewTrip } from '../../domain/trip/sync-rules.js';

export function renderCreateForm(ctx) {
  const { app, view, meta, esc, ai, toast, render } = ctx;
  const f = view.form;

  app.innerHTML = `
    <div class="pl-head"><h2>新建行程</h2><button class="pl-btn" id="pl-back">← 返回</button></div>
    <div class="pl-form card">
      <label>目的地
        <select id="pl-city">${[...meta.cities].sort().map(c => `<option ${c === f.city ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      </label>
      <label>出发日期（可留空＝无日期行程）<input id="pl-date" type="date" value="${esc(f.date)}"></label>
      <label>天数 <input id="pl-days" type="number" min="1" max="${PLAN_DAYS_MAX}" value="${f.days}"></label>
      <div class="pl-label">兴趣标签（可多选，不选=全城点位）</div>
      <div class="pl-chips">${Object.keys(INTERESTS).map(k => `<button class="chip ${f.interests.includes(k) ? 'on' : ''}" data-int="${k}">${k}</button>`).join('')}</div>
      <div class="pl-gen">
        <button class="pl-btn primary big" id="pl-gen-rule">⚙️ 规则引擎生成（离线）</button>
        <button class="pl-btn big" id="pl-gen-ai">${ai.buttonLabel()}</button>
      </div>
      ${view.aiError ? `
      <div class="pl-ai-error">
        <div>AI 生成失败：${esc(view.aiError)}</div>
        <div class="pl-ai-error-ops">
          <button class="pl-btn small primary" id="ai-retry">重试 AI</button>
          <button class="pl-btn small" id="ai-fallback">使用离线规则</button>
          <button class="pl-btn small" id="ai-cancel">取消</button>
        </div>
      </div>` : ''}
      ${view.aiDraft ? `
      <div class="pl-ai-error">
        <div>⚠️ AI 方案有 ${view.aiDraft.review.errors.length} 处硬冲突，尚未保存：</div>
        <div class="pl-ai-note">${view.aiDraft.review.errors.slice(0, 4).map(e => `第 ${e.day} 天：${esc(e.message)}`).join('<br>')}</div>
        <div class="pl-ai-error-ops">
          <button class="pl-btn small primary" id="ai-draft-save">仍然保存（草稿，保留冲突标记）</button>
          <button class="pl-btn small" id="ai-draft-rule">改用离线规则</button>
          <button class="pl-btn small" id="ai-draft-cancel">取消</button>
        </div>
      </div>` : ''}
      ${ai.info ? (() => {
        const hint = ai.quotaHint();
        return hint ? `<div class="pl-label${hint.warn ? ' warn' : ''}">${esc(hint.text)}${hint.warn ? ' · 接近上限' : ''}</div>` : '';
      })() : ''}
      ${ai.info && !ai.info.has_custom && ai.info.models && ai.info.models.length ? `
      <label>AI 模型
        <select id="pl-model">${ai.info.models.map(m => `<option ${m === ai.model ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
      </label>` : ''}
      <button class="pl-ai-toggle" id="pl-ai-cfg">高级：自定义接口${ai.custom.endpoint ? '（本机已存并启用 ✓）' : ''}</button>
      ${view.showAI ? `
      <div class="pl-ai-box">
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-endpoint" placeholder="https://api.example.com/v1/chat/completions" value="${esc(ai.custom.endpoint || '')}"></label>
        <label>API Key（可选）<input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${esc(ai.custom.key || '')}"></label>
        <label>模型名（可选）<input id="ai-model" placeholder="deepseek-v4-pro ..." value="${esc(ai.custom.model || '')}"></label>
        <div class="pl-ai-note">配置保存在<b>本机浏览器 localStorage</b>，由浏览器直连你的接口（不上传本站服务器），不消耗站内次数。清除本机 Key 或换设备后需重填；也可到 <a href="./account.html">我的页面</a> 登录使用站内 AI。</div>
        <button class="pl-btn small primary" id="ai-save">保存到本机并启用</button>
        <button class="pl-btn small danger" id="ai-clear">清除本机已存 Key</button>
      </div>` : ''}
    </div>`;

  document.getElementById('pl-back').onclick = () => { view.mode = 'list'; render(); };
  app.onclick = null;
  app.onchange = null;
  document.getElementById('pl-city').onchange = e => { f.city = e.target.value; };
  document.getElementById('pl-date').onchange = e => { f.date = e.target.value; };
  document.getElementById('pl-days').onchange = e => { f.days = clampDays(e.target.value); e.target.value = f.days; };
  const modelSel = document.getElementById('pl-model');
  if (modelSel) modelSel.onchange = e => { ai.setModel(e.target.value); };
  app.querySelectorAll('[data-int]').forEach(b => b.onclick = () => {
    const k = b.dataset.int;
    f.interests = f.interests.includes(k) ? f.interests.filter(x => x !== k) : [...f.interests, k];
    render();
  });
  document.getElementById('pl-ai-cfg').onclick = () => { view.showAI = !view.showAI; render(); };
  const saveAI = document.getElementById('ai-save');
  if (saveAI) saveAI.onclick = () => {
    const endpoint = document.getElementById('ai-endpoint').value.trim();
    if (endpoint && !/^https?:\/\//i.test(endpoint)) return toast('Endpoint 需以 https:// 开头');
    ai.custom = {
      endpoint,
      key: document.getElementById('ai-key').value.trim(),
      model: document.getElementById('ai-model').value.trim(),
    };
    toast(endpoint ? '已保存到本机并启用自定义接口' : '已清空自定义配置，回到站内/离线规则');
    render();
  };
  const clearAI = document.getElementById('ai-clear');
  if (clearAI) clearAI.onclick = () => { ai.clearCustom(); toast('已清除本机已存 Key 与自定义配置'); render(); };
  document.getElementById('pl-gen-rule').onclick = () => runGenerate(ctx, 'rule');
  document.getElementById('pl-gen-ai').onclick = () => runGenerate(ctx, 'ai');
  const retry = document.getElementById('ai-retry');
  if (retry) retry.onclick = () => { view.aiError = ''; render(); runGenerate(ctx, 'ai'); };
  const fallback = document.getElementById('ai-fallback');
  if (fallback) fallback.onclick = () => { view.aiError = ''; render(); runGenerate(ctx, 'rule'); };
  const cancel = document.getElementById('ai-cancel');
  if (cancel) cancel.onclick = () => { view.aiError = ''; render(); };
  const draftSave = document.getElementById('ai-draft-save');
  if (draftSave) draftSave.onclick = () => {
    const draft = view.aiDraft;
    view.aiDraft = null;
    const trip = annotateConflicts(draft.trip, draft.review);
    void saveGenerated(ctx, trip, draft.plan, { conflictCount: draft.review.errors.length });
  };
  const draftRule = document.getElementById('ai-draft-rule');
  if (draftRule) draftRule.onclick = () => { view.aiDraft = null; render(); runGenerate(ctx, 'rule'); };
  const draftCancel = document.getElementById('ai-draft-cancel');
  if (draftCancel) draftCancel.onclick = () => { view.aiDraft = null; render(); };
}

/**
 * AI 方案保存前跑一遍可行性引擎（审计 P1-5）：闭馆日 / 最后入场 / 收工超时 / 无坐标
 * 都是硬错误，不能静默保存。规则引擎自己已经按日历排程，这里只拦 AI。
 */
export function reviewGeneratedTrip(trip, cache) {
  const places = new Map((cache.pts || []).map(p => [p.id, p]));
  const errors = [];
  const byDay = new Map();
  trip.days.forEach((day, index) => {
    const res = evaluateDay({
      day: { id: day.id, date: day.date },
      items: day.items,
      places,
      options: { start: day.startTime, end: day.endTime, matrix: cache.matrix, facts: cache.facts },
    });
    if (res.errors.length) {
      byDay.set(index, res.errors);
      errors.push(...res.errors.map(e => ({ ...e, day: index + 1 })));
    }
  });
  return { errors, byDay };
}

/** 用户坚持保存时，把冲突写进当天 note，编辑器里仍能看到（状态保持 draft）。 */
export function annotateConflicts(trip, review) {
  return {
    ...trip,
    days: trip.days.map((day, index) => {
      const errs = review.byDay.get(index);
      if (!errs || !errs.length) return day;
      const line = `AI 生成：${errs.length} 处硬冲突未处理（${errs[0].message}${errs.length > 1 ? ' 等' : ''}）`;
      return { ...day, note: day.note ? `${day.note}；${line}` : line };
    }),
  };
}

async function saveGenerated(ctx, trip, plan, { conflictCount = 0 } = {}) {
  const { store, toast, render, refreshTrips, view } = ctx;
  const saved = await store.saveTrip(trip);
  if (!saved.ok) { toast('保存失败：' + (saved.errors[0] || {}).message); render(); return; }
  await refreshTrips();
  ctx.current = saved.trip;
  ctx.resetUndo();
  try {
    await store.saveEvent(createChangeEvent({
      tripId: ctx.current.id, at: Date.now(), kind: 'generate',
      summary: `生成行程（${sourceLabel(ctx.current)}${conflictCount ? ` · ${conflictCount} 处硬冲突` : ''}）`,
    }));
  } catch { /* 日志失败不影响生成 */ }
  view.mode = 'editor';
  view.sel = null;
  render();
  const pending = countNeedsConfirm(ctx.current);
  const conflicts = conflictCount ? ` · ${conflictCount} 处硬冲突已标在当天备注` : '';
  toast(`行程已生成（${sourceLabel(ctx.current)}）${pending ? ` · ${pending} 个点位待确认` : ''}${conflicts}`);
  if (plan.note) setTimeout(() => toast(plan.note), 600);
}

export async function runGenerate(ctx, src) {
  const { view, cache, ai, toast, render } = ctx;
  const f = view.form;
  if (!f.city) return toast('请选择目的地');
  const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const gate = canGenerateNewTrip({ online: onlineNow, loggedIn: !!readUser() });
  if (!gate.allowed) return toast(gate.reason);
  if (src === 'ai' && !onlineNow) return toast('当前离线，AI 生成需要联网；请改用离线规则生成');
  if (ctx.isGenerating()) return;
  if (src === 'ai' && !f.date) return toast('AI 生成需要出发日期，请先选择日期（也可以留空用离线规则生成无日期行程）');
  // AI 不可用时不再静默降级：交给用户决定重试 / 用规则 / 取消，生成结果永远标注来源
  if (src === 'ai' && !ai.ready) {
    view.aiError = '未登录或未配置 AI 接口';
    render();
    return;
  }
  view.aiDraft = null;
  ctx.setGenerating(true);
  const btn = document.getElementById('pl-gen-ai');
  if (btn && src === 'ai') { btn.disabled = true; btn.textContent = '✨ 生成中（约 30-60 秒）…'; }
  toast('生成中…');
  try {
    // 板块开关：候选点位/动线只取可见板块（cache.visiblePts 由 plan.js 统一计算）
    const pts = cache.visiblePts || cache.pts;
    const rts = cache.visibleRts || cache.rts;
    const plan = src === 'ai'
      ? await ai.generate(f, {
          points: pts.filter(p => p.city === f.city),
          routes: rts.filter(r => r.city === f.city),
        })
      : ruleEngine(f, { pts, rts, matrix: cache.matrix, facts: cache.facts });
    if (!Array.isArray(plan.interests)) plan.interests = Array.isArray(f.interests) ? f.interests : [];
    const mig = migratePlansV1({ plans: [plan], points: cache.pts });
    const trip = mig.trips[0];
    if (!trip || !trip.days.length) {
      ctx.setGenerating(false);
      toast('没有可用点位，试试减少天数或换城市');
      render();
      return;
    }
    let review = null;
    if (src === 'ai') {
      review = reviewGeneratedTrip(trip, cache);
      if (review.errors.length) {
        ctx.setGenerating(false);
        view.aiDraft = { trip, plan, review };
        render();
        return;
      }
    }
    ctx.setGenerating(false);
    await saveGenerated(ctx, trip, plan, { conflictCount: 0 });
  } catch (err) {
    ctx.setGenerating(false);
    view.aiError = err.message;
    render();
  }
}
