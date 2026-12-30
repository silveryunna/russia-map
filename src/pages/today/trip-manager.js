// 今日执行页内行程管理（完整闭环版）：
// - 新建接真规则引擎 ruleEngine（考虑闭馆日历、通行矩阵、可行性预演与收工线）+ canGenerateNewTrip 离线门禁；
// - 所有写入统一 store.applyExecution({ trip, event }) 原子提交 Trip + ChangeEvent 日志 + Outbox（不再静默改库无日志）；
// - 管理面板支持：加点位、删除条目、上移/下移、跨天移动、加一天/删一天（点位自动并相邻天不丢）、改名、复制、删除、切换执行、20 步撤销；
// - 任何变更（含复制/删除非当前行程）都回调刷新底层 today.js 的行程下拉与当前执行视图，弹窗内外状态始终一致。
import { createTrip, createDay, addDays, validateTrip, createChangeEvent } from '../../domain/trip/schema.js';
import { addPlaceToDay, removeItem, moveItemWithinDay, moveItemToDay, updateTrip, duplicateTrip, addDay, removeDay } from '../../domain/trip/edit.js';
import { ruleEngine, PLAN_DAYS_MAX } from '../../domain/plan/engine.js';
import { migratePlansV1 } from '../../domain/trip/migrate.js';
import { canGenerateNewTrip } from '../../domain/trip/sync-rules.js';
import { isNonVisitSpotPoint } from '../../domain/trip/today-pick.js';
import { readUser } from '../../shared/auth-session.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';

const CREATE_ID = 'today-trip-create-sheet';
const MANAGE_ID = 'today-trip-manage-sheet';
const DL_ID = 'tdm-pt-dl-shared';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (x) => JSON.parse(JSON.stringify(x));

export function createTripManager({
  store, points = [], routes = [],
  getCurrent = () => null, getMatrix = () => null, getFacts = () => null,
  onPickTrip, onRefreshCurrent, onToast, doc = document,
} = {}) {
  const stack = getAppOverlayStack(doc);
  const toast = (m) => { if (onToast) onToast(m); };
  const allUsable = (points || []).filter((p) => p && p.id && !p.pending && Number.isFinite(p.lat));
  const spotPool = allUsable.filter((p) => !isNonVisitSpotPoint(p)); // 给规则引擎与加点位候选：排除纯交通站/酒店，聚焦真游览点
  const pointsById = new Map(allUsable.map((p) => [p.id, p]));
  const spotByName = new Map(spotPool.map((p) => [p.name, p]));

  const cities = (() => {
    const routeCities = [];
    for (const r of routes || []) if (r && r.city && !routeCities.includes(r.city)) routeCities.push(r.city);
    const set = new Set(routeCities);
    for (const p of spotPool) if (p.city) set.add(p.city);
    return [...routeCities, ...[...set].filter((c) => !routeCities.includes(c)).sort()];
  })();

  // 撤销栈（会话内 20 步，按 tripId 记录快照）
  let undoStack = [];
  let expandedTripId = null;

  function gateNewTrip() {
    const onlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
    return canGenerateNewTrip({ online: onlineNow, loggedIn: !!readUser() });
  }

  function buildTripFromForm({ title, city, nDays, startDate, mode }) {
    if (mode === 'rule') {
      const plan = ruleEngine(
        { city, date: startDate || '', days: nDays, interests: [] },
        { pts: spotPool, rts: routes || [], matrix: (getMatrix && getMatrix()) || null, facts: (getFacts && getFacts()) || null },
      );
      const mig = migratePlansV1({ plans: [plan], points: allUsable });
      const base = mig.trips && mig.trips[0];
      if (base && Array.isArray(base.days) && base.days.length) {
        return updateTrip({ ...base, status: 'planned' }, { title: title || base.title });
      }
      // 城市候选过少时兜底建行程框架（用户随后可手动加点），不报错阻断
    }
    const fixed = !!startDate;
    const dayArr = [];
    for (let i = 0; i < nDays; i += 1) {
      dayArr.push(createDay({ index: i + 1, date: fixed ? addDays(startDate, i) : '', city, note: '' }));
    }
    return createTrip({
      title: title || '我的旅行',
      status: 'planned',
      startDate: fixed ? startDate : '',
      endDate: fixed ? addDays(startDate, nDays - 1) : '',
      dateMode: fixed ? 'fixed' : 'relative',
      days: dayArr,
      cities: city ? [city] : [],
    });
  }

  async function saveNewOrCopyTrip(trip, summary) {
    const gate = gateNewTrip();
    if (!gate.allowed) { toast(gate.reason); return null; }
    const check = validateTrip(trip);
    if (!check.ok) { toast('行程校验未通过：' + ((check.errors && check.errors[0] && (check.errors[0].message || check.errors[0].code)) || '请检查参数')); return null; }
    const ev = createChangeEvent({ tripId: trip.id, kind: summary.kind || 'generate', summary: summary.text || '新建行程' });
    const r = await store.applyExecution({ trip, event: ev });
    if (!r || !r.ok) {
      toast('保存失败：' + ((r && r.errors && r.errors[0] && (r.errors[0].message || r.errors[0].code)) || '存储冲突或不可用'));
      return null;
    }
    return r.trip || trip;
  }

  function sheetShell(id, titleText) {
    const box = doc.createElement('div');
    box.className = 'tdm-sheet ov-panel-root';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', titleText);
    box.innerHTML = `
      <div class="tdm-head">
        <strong class="tdm-title">${esc(titleText)}</strong>
        <button type="button" class="tdm-close" data-tdm-close aria-label="关闭">×</button>
      </div>
      <div class="tdm-body"></div>`;
    box.querySelector('[data-tdm-close]').onclick = () => stack.close(id, 'close');
    return box;
  }

  function openCreate({ city: presetCity = '', title: presetTitle = '' } = {}) {
    if (stack.isOpen(CREATE_ID)) stack.close(CREATE_ID, 'replace');
    if (stack.isOpen(MANAGE_ID)) stack.close(MANAGE_ID, 'open-create');
    const box = sheetShell(CREATE_ID, '新建行程');
    const defaultCity = presetCity || cities[0] || '';
    const gate = gateNewTrip();
    box.querySelector('.tdm-body').innerHTML = `
      ${!gate.allowed ? `<div class="tdm-offline-note">${esc(gate.reason)}</div>` : ''}
      <label class="tdm-label">行程名称
        <input id="tdm-title" class="tdm-input" type="text" maxlength="60" value="${esc(presetTitle || (defaultCity ? `${defaultCity}之旅` : '我的旅行'))}">
      </label>
      <div class="tdm-grid-2">
        <label class="tdm-label">主城市
          <select id="tdm-city" class="tdm-input">${cities.map((c) => `<option value="${esc(c)}"${c === defaultCity ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
        </label>
        <label class="tdm-label">天数（1–${PLAN_DAYS_MAX}）
          <input id="tdm-days" class="tdm-input" type="number" min="1" max="${PLAN_DAYS_MAX}" value="3">
        </label>
      </div>
      <label class="tdm-label">开始日期（可不填）
        <input id="tdm-date" class="tdm-input" type="date">
      </label>
      <div class="tdm-hint">填写日期会按当天星期自动避开闭馆场馆；不填则生成「第 1 天、第 2 天…」相对天数行程。</div>
      <label class="tdm-label">排程方式
        <select id="tdm-mode" class="tdm-input">
          <option value="rule">智能规则排程（考虑闭馆日历、通行与收工时间，推荐）</option>
          <option value="blank">先建空白行程框架，稍后在这里手动加点位</option>
        </select>
      </label>
      <div class="tdm-hint" id="tdm-pool-hint"></div>
      <div class="tdm-actions">
        <button type="button" class="td-btn primary" data-tdm-submit${!gate.allowed ? ' disabled' : ''}>生成并开始执行</button>
      </div>`;

    const citySel = box.querySelector('#tdm-city');
    const syncHint = () => {
      const c = citySel.value;
      const n = spotPool.filter((p) => p.city === c).length;
      box.querySelector('#tdm-pool-hint').textContent = `候选游览点位 ${n} 个（已自动排除纯地铁/火车站与住宿节点）。`;
      const titleEl = box.querySelector('#tdm-title');
      if (titleEl && !titleEl.dataset.touched) titleEl.value = c ? `${c}之旅` : '我的旅行';
    };
    box.querySelector('#tdm-title').oninput = (e) => { e.target.dataset.touched = '1'; };
    citySel.onchange = syncHint;
    syncHint();

    const submitBtn = box.querySelector('[data-tdm-submit]');
    submitBtn.onclick = async () => {
      if (submitBtn.disabled) return;
      const title = box.querySelector('#tdm-title').value.trim() || '我的旅行';
      const city = citySel.value;
      const nDays = Math.max(1, Math.min(PLAN_DAYS_MAX, Number(box.querySelector('#tdm-days').value) || 1));
      const startDate = box.querySelector('#tdm-date').value || '';
      const mode = box.querySelector('#tdm-mode').value;
      submitBtn.disabled = true;
      try {
        toast('正在按规则引擎生成可行行程…');
        const trip = buildTripFromForm({ title, city, nDays, startDate, mode });
        const saved = await saveNewOrCopyTrip(trip, { kind: 'generate', text: `今日页新建行程「${trip.title}」（${mode === 'rule' ? '规则排程' : '空白框架'}）` });
        if (!saved) { submitBtn.disabled = false; return; }
        stack.close(CREATE_ID, 'created');
        toast(`已生成「${saved.title}」（${saved.days.length} 天），开始执行`);
        if (onPickTrip) await onPickTrip(saved.id);
      } catch (err) {
        toast('新建失败：' + ((err && err.message) || '未知错误'));
        submitBtn.disabled = false;
      }
    };

    stack.open({ id: CREATE_ID, modal: true, el: box });
    return box;
  }

  async function commitTripChange(tripId, mutator, kind, summaryText) {
    const fresh = await store.getTrip(tripId).catch(() => null);
    if (!fresh) { toast('该行程已不存在'); return null; }
    const next = mutator(fresh);
    const check = validateTrip(next);
    if (!check.ok) { toast('修改未通过校验，已保持原样'); return null; }
    // 同内容快路径不刷库不入队
    const stripMeta = (t) => { const { revision, updatedAt, serverRevision, ...rest } = t; void revision; void updatedAt; void serverRevision; return rest; };
    if (JSON.stringify(stripMeta(next)) === JSON.stringify(stripMeta(fresh))) return fresh;

    undoStack.push({ tripId, snapshot: clone(fresh) });
    if (undoStack.length > 20) undoStack.shift();
    const ev = createChangeEvent({ tripId, kind: kind || 'edit', summary: summaryText || '编辑行程' });
    const r = await store.applyExecution({ trip: next, event: ev }).catch((e) => ({ ok: false, errors: [{ message: e && e.message }] }));
    if (!r || !r.ok) {
      undoStack.pop();
      toast('保存失败：' + ((r && r.errors && r.errors[0] && (r.errors[0].message || r.errors[0].code)) || '已在别处更新，请重试'));
      return null;
    }
    if (onRefreshCurrent) await onRefreshCurrent();
    return r.trip || next;
  }

  function openManage() {
    if (stack.isOpen(CREATE_ID)) stack.close(CREATE_ID, 'open-manage');
    if (stack.isOpen(MANAGE_ID)) { stack.close(MANAGE_ID, 'toggle'); return Promise.resolve(); }
    const box = sheetShell(MANAGE_ID, '行程管理');
    const cur = getCurrent();
    expandedTripId = cur ? cur.id : expandedTripId;
    stack.open({ id: MANAGE_ID, modal: true, el: box });
    const body = box.querySelector('.tdm-body');

    body.onclick = async (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-tdm-act]') : null;
      if (!btn || btn.disabled) return;
      const act = btn.getAttribute('data-tdm-act');
      const tripId = btn.getAttribute('data-id') || '';
      const dayIdx = Number(btn.getAttribute('data-day')) || 0;
      const itemId = btn.getAttribute('data-item') || '';

      if (act === 'new') { openCreate({}); return; }
      if (act === 'undo') {
        const last = undoStack.pop();
        if (!last) { toast('没有可撤销的操作'); return; }
        btn.disabled = true;
        const r = await store.getTrip(last.tripId);
        if (r) {
          const restored = { ...last.snapshot, revision: r.revision };
          const ev = createChangeEvent({ tripId: last.tripId, kind: 'undo', summary: '撤销上一次行程修改' });
          const sr = await store.applyExecution({ trip: restored, event: ev });
          if (!sr.ok) toast('撤销失败：行程已在别处更新');
          else { if (onRefreshCurrent) await onRefreshCurrent(); toast('已撤销上一步'); }
        }
        await renderManageBody(box);
        return;
      }
      if (act === 'expand') {
        expandedTripId = expandedTripId === tripId ? '' : tripId;
        await renderManageBody(box);
        return;
      }
      if (act === 'exec') {
        stack.close(MANAGE_ID, 'pick');
        if (onPickTrip) await onPickTrip(tripId);
        return;
      }
      if (act === 'rename') {
        const input = body.querySelector(`[data-tdm-rename-val="${tripId}"]`);
        const title = input ? input.value.trim() : '';
        if (!title) { toast('名称不能为空'); return; }
        btn.disabled = true;
        await commitTripChange(tripId, (t) => updateTrip(t, { title }), 'edit', `行程改名为「${title}」`);
        await renderManageBody(box);
        return;
      }
      if (act === 'dup') {
        const gate = gateNewTrip();
        if (!gate.allowed) { toast(gate.reason); return; }
        btn.disabled = true;
        const t = await store.getTrip(tripId);
        if (t) {
          const copy = duplicateTrip(t);
          delete copy.serverRevision;
          const saved = await saveNewOrCopyTrip(copy, { kind: 'edit', text: `复制行程「${t.title}」` });
          if (saved) {
            expandedTripId = saved.id;
            if (onRefreshCurrent) await onRefreshCurrent(); // 同步刷新底层 #td-trip 下拉，关掉弹窗立即可选
            toast('已复制为新行程');
          }
        }
        await renderManageBody(box);
        return;
      }
      if (act === 'del') {
        const t = await store.getTrip(tripId);
        if (!globalThis.confirm(`删除行程「${t ? t.title : ''}」？已产生的打卡记录会保留。`)) return;
        btn.disabled = true;
        await store.deleteTrip(tripId);
        if (expandedTripId === tripId) expandedTripId = '';
        const curNow = getCurrent();
        if (curNow && curNow.id === tripId && onPickTrip) await onPickTrip(null);
        else if (onRefreshCurrent) await onRefreshCurrent();
        toast('已删除行程');
        await renderManageBody(box);
        return;
      }
      if (act === 'add-place') {
        const val = body.querySelector(`[data-tdm-pt-input="${tripId}"]`)?.value.trim() || '';
        const place = spotByName.get(val) || allUsable.find((p) => p.name === val) || allUsable.find((p) => p.id === val);
        if (!place) { toast('请从下拉列表选择有效点位名称'); return; }
        const selDay = Number(body.querySelector(`[data-tdm-add-day="${tripId}"]`)?.value || 0) || 0;
        btn.disabled = true;
        const r = await commitTripChange(tripId, (t) => addPlaceToDay(t, place, { dayIndex: Math.min(selDay, t.days.length - 1) }), 'edit', `加入点位「${place.name}」`);
        if (r) toast(`已加入「${place.name}」（可在对应天明细查看）`);
        await renderManageBody(box);
        return;
      }
      if (act === 'del-item') {
        await commitTripChange(tripId, (t) => removeItem(t, itemId), 'edit', '移除行程中的一个条目');
        await renderManageBody(box);
        return;
      }
      if (act === 'up-item' || act === 'down-item') {
        await commitTripChange(tripId, (t) => moveItemWithinDay(t, itemId, act === 'up-item' ? -1 : 1), 'reorder', '调整当天条目顺序');
        await renderManageBody(box);
        return;
      }
      if (act === 'add-day') {
        await commitTripChange(tripId, (t) => addDay(t), 'move', '行程末尾增加一天');
        await renderManageBody(box);
        return;
      }
      if (act === 'del-day') {
        if (!globalThis.confirm('删掉这一天？（这一天的点位会自动并入相邻天，不会丢失点位）')) return;
        await commitTripChange(tripId, (t) => removeDay(t, dayIdx), 'move', `删除第 ${dayIdx + 1} 天并合并点位`);
        await renderManageBody(box);
        return;
      }
    };

    body.onchange = async (e) => {
      const sel = e.target && e.target.closest ? e.target.closest('[data-tdm-move-day]') : null;
      if (!sel) return;
      const tripId = sel.getAttribute('data-tdm-move-day');
      const itemId = sel.getAttribute('data-item') || '';
      const toDay = Number(sel.value) || 0;
      await commitTripChange(tripId, (t) => moveItemToDay(t, itemId, toDay), 'move', `将条目移到第 ${toDay + 1} 天`);
      await renderManageBody(box);
    };

    renderManageBody(box);
    return Promise.resolve(box);
  }

  async function renderManageBody(box) {
    if (!box || !box.isConnected) return;
    const body = box.querySelector('.tdm-body');
    if (!body) return;
    const allTrips = await store.listTrips().catch(() => []);
    const curNow = getCurrent();
    if (expandedTripId === null || (expandedTripId && !allTrips.some((t) => t.id === expandedTripId))) {
      expandedTripId = curNow ? curNow.id : (allTrips[0] ? allTrips[0].id : '');
    }
    const gate = gateNewTrip();
    const onlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;

    const tripBlocks = allTrips.map((t) => {
      const isExp = t.id === expandedTripId;
      const isActive = curNow && curNow.id === t.id;
      const head = `<div class="tdm-trip-head">
          <div class="tdm-trip-info">
            <strong>${esc(t.title)}</strong>
            <span class="tdm-hint">${t.days.length} 天 · ${t.dateMode === 'fixed' && t.startDate ? `${esc(t.startDate)} 至 ${esc(t.endDate)}` : '无固定日期'}${isActive ? ' · 当前执行中' : ''}</span>
          </div>
          <div class="tdm-row-btns">
            <button type="button" class="td-btn" data-tdm-act="expand" data-id="${esc(t.id)}">${isExp ? '收起' : '编辑内容'}</button>
            <button type="button" class="td-btn primary" data-tdm-act="exec" data-id="${esc(t.id)}">执行</button>
          </div>
        </div>`;
      if (!isExp) {
        return `<div class="tdm-card tdm-trip-block">${head}
          <div class="tdm-row-btns tdm-sub-btns">
            <button type="button" class="td-btn" data-tdm-act="dup" data-id="${esc(t.id)}"${!gate.allowed ? ' disabled' : ''}>复制</button>
            <button type="button" class="td-btn" data-tdm-act="del" data-id="${esc(t.id)}">删除</button>
          </div></div>`;
      }
      const daysHtml = t.days.map((d, di) => `<div class="tdm-day-box">
          <div class="tdm-day-head">
            <span class="tdm-day-title">第 ${di + 1} 天${d.date ? ` · ${esc(d.date)}` : ''}（${d.items.length} 项）</span>
            <div class="tdm-mini-btns">
              ${t.days.length > 1 ? `<button type="button" class="tdm-mini-btn" data-tdm-act="del-day" data-id="${esc(t.id)}" data-day="${di}" title="删除此天（点位并入相邻天）">删天</button>` : ''}
            </div>
          </div>
          ${d.items.length ? d.items.map((it, ii) => {
            const p = it.refId ? pointsById.get(it.refId) : null;
            const label = (p && p.name) || it.placeNameSnapshot || it.type || '条目';
            return `<div class="tdm-item-row">
              <div class="tdm-item-name"><span class="tdm-item-idx">${ii + 1}.</span> ${esc(label)}<span class="tdm-hint">${it.estimatedDuration ? ` · ${it.estimatedDuration}分` : ''}</span></div>
              <div class="tdm-item-ops">
                <button type="button" class="tdm-mini-btn" data-tdm-act="up-item" data-id="${esc(t.id)}" data-item="${esc(it.id)}" aria-label="上移" title="上移"${ii === 0 ? ' disabled' : ''}>↑</button>
                <button type="button" class="tdm-mini-btn" data-tdm-act="down-item" data-id="${esc(t.id)}" data-item="${esc(it.id)}" aria-label="下移" title="下移"${ii === d.items.length - 1 ? ' disabled' : ''}>↓</button>
                <select class="tdm-mini-sel" data-tdm-move-day="${esc(t.id)}" data-item="${esc(it.id)}" aria-label="移到第几天">
                  ${t.days.map((_, mi) => `<option value="${mi}"${mi === di ? ' selected' : ''}>到第${mi + 1}天</option>`).join('')}
                </select>
                <button type="button" class="tdm-mini-btn is-del" data-tdm-act="del-item" data-id="${esc(t.id)}" data-item="${esc(it.id)}" aria-label="删除条目">删</button>
              </div>
            </div>`;
          }).join('') : '<div class="tdm-hint">这一天还没有点位，可在下方「加入」里添加。</div>'}
        </div>`).join('');

      return `<div class="tdm-card tdm-trip-block">
        ${head}
        <div class="tdm-detail">
          <div class="tdm-rename-row">
            <input class="tdm-input" type="text" maxlength="60" value="${esc(t.title)}" data-tdm-rename-val="${esc(t.id)}" aria-label="行程新名称">
            <button type="button" class="td-btn" data-tdm-act="rename" data-id="${esc(t.id)}">改名</button>
          </div>
          <div class="tdm-add-box">
            <div class="tdm-sub-title">加入点位到这一天</div>
            <div class="tdm-grid-add">
              <select class="tdm-input" data-tdm-add-day="${esc(t.id)}" aria-label="选择第几天">
                ${t.days.map((_, mi) => `<option value="${mi}">第 ${mi + 1} 天</option>`).join('')}
              </select>
              <input class="tdm-input" type="text" list="${DL_ID}" data-tdm-pt-input="${esc(t.id)}" placeholder="输入点位名称，如 红场" autocomplete="off">
              <button type="button" class="td-btn primary" data-tdm-act="add-place" data-id="${esc(t.id)}">加入</button>
            </div>
          </div>
          ${daysHtml}
          <div class="tdm-row-btns">
            <button type="button" class="td-btn" data-tdm-act="add-day" data-id="${esc(t.id)}">末尾加一天</button>
            <button type="button" class="td-btn" data-tdm-act="dup" data-id="${esc(t.id)}"${!gate.allowed ? ' disabled' : ''}>复制行程</button>
            <button type="button" class="td-btn" data-tdm-act="del" data-id="${esc(t.id)}">删除行程</button>
          </div>
        </div>
      </div>`;
    }).join('');

    body.innerHTML = `
      <datalist id="${DL_ID}">${spotPool.map((p) => `<option value="${esc(p.name)}">${esc(p.city)}</option>`).join('')}</datalist>
      <div class="tdm-top-bar">
        <button type="button" class="td-btn primary" data-tdm-act="new"${!gate.allowed ? ' disabled' : ''}>+ 新建行程</button>
        <button type="button" class="td-btn" data-tdm-act="undo"${undoStack.length ? '' : ' disabled'}>撤销${undoStack.length ? `(${undoStack.length})` : ''}</button>
        <a class="td-btn tdm-link-btn" href="./plan.html">时间轴高级编辑 ›</a>
      </div>
      ${!gate.allowed && !onlineNow ? `<div class="tdm-hint">当前离线：可继续微调已有行程内容（加/删点位、改顺序），新建与复制联网后可用。</div>` : ''}
      <div class="tdm-hint">点任意行程右侧「编辑内容」可直接加/删点位、调顺序、跨天移动；每次修改自动记录到下方变更日志，可撤销。</div>
      <div class="tdm-list-col">${tripBlocks || '<div class="tdm-card tdm-hint">还没有行程，点上方「+ 新建行程」一键生成。</div>'}</div>`;
  }

  function closeAll() {
    if (stack.isOpen(CREATE_ID)) stack.close(CREATE_ID, 'dispose');
    if (stack.isOpen(MANAGE_ID)) stack.close(MANAGE_ID, 'dispose');
  }

  return { openCreate, openManage, closeAll, dispose: closeAll };
}
