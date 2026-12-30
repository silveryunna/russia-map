// 今日执行页内行程管理：新建（按城市动线/同城点位自动排天）、加点位、改名、复制、删除、切换执行。
// 全部读写走主库 store.saveTrip / store.deleteTrip（成员库同事务入 Outbox 同步），弹层进共享 OverlayStack。
import { createTrip, createDay, addDays, validateTrip } from '../../domain/trip/schema.js';
import { addPlaceToDay, updateTrip, duplicateTrip } from '../../domain/trip/edit.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';

const CREATE_ID = 'today-trip-create-sheet';
const MANAGE_ID = 'today-trip-manage-sheet';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const routeDayNum = (r) => {
  const n = parseInt(String(r && r.day != null ? r.day : '').replace(/\D/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
};

export function createTripManager({
  store, points = [], routes = [], getCurrent = () => null,
  onPickTrip, onRefreshCurrent, onToast, doc = document,
} = {}) {
  const stack = getAppOverlayStack(doc);
  const toast = (m) => { if (onToast) onToast(m); };
  const usablePoints = (points || []).filter((p) => p && p.id && !p.pending && Number.isFinite(p.lat));
  const pointsById = new Map(usablePoints.map((p) => [p.id, p]));

  const cities = (() => {
    const set = new Set();
    for (const r of routes || []) if (r && r.city) set.add(r.city);
    const routeCities = [...set];
    for (const p of usablePoints) if (p.city) set.add(p.city);
    return [...routeCities, ...[...set].filter((c) => !routeCities.includes(c)).sort()];
  })();

  const cityRoutes = (city) => (routes || [])
    .filter((r) => r && r.city === city && Array.isArray(r.steps) && r.steps.length)
    .slice()
    .sort((a, b) => routeDayNum(a) - routeDayNum(b));

  function buildTripFromForm({ title, city, nDays, startDate, mode }) {
    const fixed = !!startDate;
    const dayArr = [];
    for (let i = 0; i < nDays; i += 1) {
      dayArr.push(createDay({
        index: i + 1,
        date: fixed ? addDays(startDate, i) : '',
        city,
        note: '',
      }));
    }
    let trip = createTrip({
      title: title || '我的旅行',
      status: 'planned',
      startDate: fixed ? startDate : '',
      endDate: fixed ? addDays(startDate, nDays - 1) : '',
      dateMode: fixed ? 'fixed' : 'relative',
      days: dayArr,
      cities: city ? [city] : [],
    });

    if (mode === 'auto' && city) {
      const cr = cityRoutes(city);
      if (cr.length) {
        for (let i = 0; i < nDays; i += 1) {
          const r = cr[i % cr.length];
          const note = r.name ? `参考动线：${r.name}${i >= cr.length ? '（循环参考）' : ''}` : '';
          trip = {
            ...trip,
            days: trip.days.map((d, di) => (di === i ? { ...d, note } : d)),
          };
          for (const step of r.steps) {
            const p = step && step.pointId ? pointsById.get(step.pointId) : null;
            if (p) trip = addPlaceToDay(trip, p, { dayIndex: i });
          }
        }
      } else {
        // 无策展动线的城市：按同城点位顺序每天最多 4 个分组排入
        const pool = usablePoints.filter((p) => p.city === city);
        for (let i = 0; i < nDays; i += 1) {
          for (const p of pool.slice(i * 4, i * 4 + 4)) trip = addPlaceToDay(trip, p, { dayIndex: i });
          trip = {
            ...trip,
            days: trip.days.map((d, di) => (di === i && d.items.length ? { ...d, note: '按同城点位自动分配' } : d)),
          };
        }
      }
    }
    return trip;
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
    box.querySelector('.tdm-body').innerHTML = `
      <label class="tdm-label">行程名称
        <input id="tdm-title" class="tdm-input" type="text" maxlength="60" value="${esc(presetTitle || (defaultCity ? `${defaultCity}之旅` : '我的旅行'))}">
      </label>
      <div class="tdm-grid-2">
        <label class="tdm-label">主城市
          <select id="tdm-city" class="tdm-input">${cities.map((c) => `<option value="${esc(c)}"${c === defaultCity ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
        </label>
        <label class="tdm-label">天数（1–14）
          <input id="tdm-days" class="tdm-input" type="number" min="1" max="14" value="3">
        </label>
      </div>
      <label class="tdm-label">开始日期（可不填）
        <input id="tdm-date" class="tdm-input" type="date">
      </label>
      <div class="tdm-hint">不填日期则生成「第 1 天、第 2 天…」相对天数行程，适合还没订票的草案。</div>
      <label class="tdm-label">排程方式
        <select id="tdm-mode" class="tdm-input">
          <option value="auto">按城市推荐动线自动排入每天（推荐）</option>
          <option value="blank">先建空白行程，稍后在这里手动加点位</option>
        </select>
      </label>
      <div id="tdm-city-tip" class="tdm-hint"></div>
      <div class="tdm-actions">
        <button type="button" class="td-btn primary" data-tdm-submit>生成并开始执行</button>
      </div>`;

    const citySel = box.querySelector('#tdm-city');
    const tipEl = box.querySelector('#tdm-city-tip');
    const syncTip = () => {
      const c = citySel.value;
      const cr = cityRoutes(c);
      tipEl.textContent = cr.length
        ? `该城市有 ${cr.length} 条推荐动线可参考排入。`
        : '该城市暂无策展动线，选自动排程时会按同城点位每天 4 个分配。';
      if (box.querySelector('#tdm-title') && !box.querySelector('#tdm-title').dataset.touched) {
        box.querySelector('#tdm-title').value = c ? `${c}之旅` : '我的旅行';
      }
    };
    box.querySelector('#tdm-title').oninput = (e) => { e.target.dataset.touched = '1'; };
    citySel.onchange = syncTip;
    syncTip();

    const submitBtn = box.querySelector('[data-tdm-submit]');
    submitBtn.onclick = async () => {
      const title = box.querySelector('#tdm-title').value.trim() || '我的旅行';
      const city = citySel.value;
      const nDays = Math.max(1, Math.min(14, Number(box.querySelector('#tdm-days').value) || 1));
      const startDate = box.querySelector('#tdm-date').value || '';
      const mode = box.querySelector('#tdm-mode').value;
      submitBtn.disabled = true;
      try {
        const trip = buildTripFromForm({ title, city, nDays, startDate, mode });
        const check = validateTrip(trip);
        if (!check.ok) {
          toast('行程校验未通过：' + ((check.errors && check.errors[0] && (check.errors[0].message || check.errors[0].path)) || '请检查日期与天数'));
          submitBtn.disabled = false;
          return;
        }
        const r = await store.saveTrip(trip);
        if (!r || r.ok === false) {
          toast('保存失败：' + ((r && r.errors && r.errors[0] && (r.errors[0].message || r.errors[0].code)) || '存储不可用'));
          submitBtn.disabled = false;
          return;
        }
        stack.close(CREATE_ID, 'created');
        toast('已生成行程，开始执行');
        if (onPickTrip) await onPickTrip(trip.id);
      } catch (err) {
        toast('新建失败：' + ((err && err.message) || '未知错误'));
        submitBtn.disabled = false;
      }
    };

    stack.open({ id: CREATE_ID, modal: true, el: box });
    return box;
  }

  async function openManage() {
    if (stack.isOpen(CREATE_ID)) stack.close(CREATE_ID, 'open-manage');
    if (stack.isOpen(MANAGE_ID)) return stack.close(MANAGE_ID, 'toggle');
    const box = sheetShell(MANAGE_ID, '行程管理');
    stack.open({ id: MANAGE_ID, modal: true, el: box });
    await renderManageBody(box);
    return box;
  }

  async function renderManageBody(box) {
    if (!box || !box.isConnected) return;
    const body = box.querySelector('.tdm-body');
    if (!body) return;
    const allTrips = await store.listTrips().catch(() => []);
    const cur = getCurrent();
    const curFresh = cur ? await store.getTrip(cur.id).catch(() => cur) : null;
    const activeCur = curFresh || cur;
    const dlId = 'tdm-pt-dl-shared';

    const addSection = activeCur ? `
      <div class="tdm-card">
        <div class="tdm-card-title">给当前行程「${esc(activeCur.title)}」加点位</div>
        <div class="tdm-grid-add">
          <select id="tdm-add-day" class="tdm-input" aria-label="选择第几天">
            ${activeCur.days.map((d, i) => `<option value="${i}"${i === (Number(box.dataset.lastAddDay) || 0) ? ' selected' : ''}>第 ${i + 1} 天${d.date ? ` ${esc(d.date)}` : ''}</option>`).join('')}
          </select>
          <input id="tdm-pt-input" class="tdm-input" list="${dlId}" placeholder="输入点位名称，如 红场" autocomplete="off">
          <datalist id="${dlId}">${usablePoints.map((p) => `<option value="${esc(p.name)}">${esc(p.city)}</option>`).join('')}</datalist>
          <button type="button" class="td-btn primary" data-tdm-add-place>加入</button>
        </div>
        <div class="tdm-hint">同一天同一个点位不会重复加入；加完立即在今日执行里生效。</div>
      </div>` : '';

    body.innerHTML = `
      <div class="tdm-actions tdm-top-actions">
        <button type="button" class="td-btn primary" data-tdm-new>新建行程</button>
        <a class="td-btn tdm-link-btn" href="./plan.html">时间轴高级编辑 ›</a>
      </div>
      ${addSection}
      <div class="tdm-card">
        <div class="tdm-card-title">全部行程（${allTrips.length}）</div>
        ${allTrips.length ? allTrips.map((t) => `
          <div class="tdm-trip-row">
            <div class="tdm-trip-info">
              <strong>${esc(t.title)}</strong>
              <span class="tdm-hint">${t.days.length} 天 · ${t.dateMode === 'fixed' && t.startDate ? `${esc(t.startDate)} 至 ${esc(t.endDate)}` : '无固定日期'}${activeCur && activeCur.id === t.id ? ' · 当前执行中' : ''}</span>
            </div>
            <div class="tdm-row-btns">
              <button type="button" class="td-btn primary" data-tdm-exec="${esc(t.id)}">执行</button>
              <button type="button" class="td-btn" data-tdm-dup="${esc(t.id)}">复制</button>
              <button type="button" class="td-btn" data-tdm-del="${esc(t.id)}">删除</button>
            </div>
            <div class="tdm-rename-row">
              <input class="tdm-input" type="text" maxlength="60" value="${esc(t.title)}" data-tdm-rename-val="${esc(t.id)}" aria-label="行程新名称">
              <button type="button" class="td-btn" data-tdm-rename="${esc(t.id)}">改名</button>
            </div>
          </div>`).join('') : '<div class="tdm-hint">还没有行程，点上方「新建行程」一键生成。</div>'}
      </div>`;

    const daySel = body.querySelector('#tdm-add-day');
    if (daySel) daySel.onchange = () => { box.dataset.lastAddDay = daySel.value; };

    body.querySelector('[data-tdm-new]').onclick = () => openCreate({});

    const addBtn = body.querySelector('[data-tdm-add-place]');
    if (addBtn) {
      addBtn.onclick = async () => {
        const val = body.querySelector('#tdm-pt-input').value.trim();
        const place = usablePoints.find((p) => p.name === val) || usablePoints.find((p) => p.id === val);
        if (!place) { toast('请从下拉列表中选择有效点位名称'); return; }
        const dayIndex = Number(body.querySelector('#tdm-add-day').value) || 0;
        addBtn.disabled = true;
        try {
          const fresh = await store.getTrip(activeCur.id);
          if (!fresh) { toast('当前行程已被删除'); await renderManageBody(box); return; }
          const updated = addPlaceToDay(fresh, place, { dayIndex });
          if (updated === fresh || updated.days[dayIndex].items.length === fresh.days[dayIndex].items.length) {
            toast('这一天已经有该点位了');
            addBtn.disabled = false;
            return;
          }
          const r = await store.saveTrip(updated);
          if (!r || r.ok === false) { toast('加入失败：行程已在别处更新，请重试'); addBtn.disabled = false; await renderManageBody(box); return; }
          if (onRefreshCurrent) await onRefreshCurrent();
          toast(`已把「${place.name}」加入第 ${dayIndex + 1} 天`);
          await renderManageBody(box);
        } catch (err) {
          toast('加入失败：' + ((err && err.message) || ''));
          addBtn.disabled = false;
        }
      };
    }

    body.querySelectorAll('[data-tdm-exec]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-tdm-exec');
        stack.close(MANAGE_ID, 'pick');
        if (onPickTrip) await onPickTrip(id);
      };
    });
    body.querySelectorAll('[data-tdm-dup]').forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        const t = await store.getTrip(btn.getAttribute('data-tdm-dup'));
        if (!t) { toast('行程不存在'); await renderManageBody(box); return; }
        const copy = duplicateTrip(t);
        delete copy.serverRevision;
        const r = await store.saveTrip(copy);
        if (!r || r.ok === false) toast('复制失败');
        else toast('已复制为新行程');
        await renderManageBody(box);
      };
    });
    body.querySelectorAll('[data-tdm-rename]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-tdm-rename');
        const input = body.querySelector(`[data-tdm-rename-val="${id}"]`);
        const title = input ? input.value.trim() : '';
        if (!title) { toast('名称不能为空'); return; }
        btn.disabled = true;
        const t = await store.getTrip(id);
        if (!t) { toast('行程不存在'); await renderManageBody(box); return; }
        const r = await store.saveTrip(updateTrip(t, { title }));
        if (!r || r.ok === false) toast('改名失败：请重试');
        else toast('已改名');
        if (onRefreshCurrent) await onRefreshCurrent();
        await renderManageBody(box);
      };
    });
    body.querySelectorAll('[data-tdm-del]').forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.getAttribute('data-tdm-del');
        const t = allTrips.find((x) => x.id === id);
        if (!globalThis.confirm(`删除行程「${t ? t.title : ''}」？已产生的打卡记录会保留。`)) return;
        btn.disabled = true;
        await store.deleteTrip(id);
        const curNow = getCurrent();
        if (curNow && curNow.id === id && onPickTrip) await onPickTrip(null);
        else if (onRefreshCurrent) await onRefreshCurrent();
        toast('已删除行程');
        await renderManageBody(box);
      };
    });
  }

  function closeAll() {
    if (stack.isOpen(CREATE_ID)) stack.close(CREATE_ID, 'dispose');
    if (stack.isOpen(MANAGE_ID)) stack.close(MANAGE_ID, 'dispose');
  }

  return {
    openCreate,
    openManage,
    closeAll,
    dispose: closeAll,
  };
}
