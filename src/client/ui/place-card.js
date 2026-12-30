// PlaceCard 三级权重翻页评分卡组件（原生 DOM，用户文本一律 textContent 零 XSS；详情卡/其它页面可复用）
// 交互契约（用户拍板）：
//  - 默认第 1 页「平台与朋友」；点击翻页提示按钮（或评分区非交互空白处）翻到第 2 页「我的米其林」，再点击翻回第 1 页；
//  - 页 2 我的私人米其林维度卡可直接编辑保存（写本地主库 placeRatings，成员自动经统一 Outbox/SyncCore 同步）；
//  - 顶部权重条实时展示三级权重选出的当前参考分及其来源。
import './place-card.css';
import { buildPlaceCardViewModel, VISIBILITY_LABEL, formatDimsText } from '../../domain/map/place-card-model.js';

const DIM_SCORES = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1];
const OVERALL_SCORES = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1];

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}

function buildSelect(className, items, current, attrKey, attrVal) {
  const s = el('select', className);
  if (attrKey) s.setAttribute(attrKey, attrVal);
  for (const it of items) {
    const o = el('option', '', it.label);
    o.value = String(it.value);
    if (String(it.value) === String(current ?? '')) o.selected = true;
    s.appendChild(o);
  }
  return s;
}

export function createPlaceCard({
  point,
  store = null,
  platformEntry = null,
  ratingData = null,
  localMine = null,
  loggedIn = false,
  isVisited = () => false,
  onToggleVisit = null,
  onOpenFull = null,
  onClose = null,
  onAfterSave = null,
  getNavTarget = null,
} = {}) {
  const root = el('div', 'pc-card');
  root.setAttribute('data-place-card', String((point && point.id) || ''));
  const statePoint = point || {};
  let rData = ratingData;
  let mine = localMine;
  let page = 0; // 默认第 1 页：平台与朋友
  let dirty = false;
  let disposed = false;

  // ── 持久骨架（只建一次） ──
  const head = el('div', 'pc-head');
  const titleWrap = el('div');
  const titleEl = el('h3', 'pc-title');
  const subEl = el('div', 'pc-sub');
  titleWrap.appendChild(titleEl); titleWrap.appendChild(subEl);
  const closeBtn = el('button', 'pc-close', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('data-pc-close', '1');
  closeBtn.setAttribute('aria-label', '关闭点位详情');
  head.appendChild(titleWrap); head.appendChild(closeBtn);

  // 点位介绍与档案信息区（找回卡片文字量：完整展示 highlight 正文与 note 备注/交通提示，两页共用）
  const introBox = el('div', 'pc-intro');
  introBox.setAttribute('data-pc-intro', '1');
  const introHl = el('div', 'pc-intro-hl');
  introHl.setAttribute('data-pc-hl', '1');
  const introNote = el('div', 'pc-intro-note');
  introNote.setAttribute('data-pc-note-brief', '1');
  const introMeta = el('div', 'pc-intro-meta');
  introBox.appendChild(introHl); introBox.appendChild(introNote); introBox.appendChild(introMeta);

  const weightBar = el('div', 'pc-weight');
  const tabs = el('div', 'pc-tabs');
  const tab0 = el('button', 'pc-tab', '平台与朋友');
  tab0.type = 'button'; tab0.setAttribute('data-pc-tab', '0');
  const tab1 = el('button', 'pc-tab', '我的米其林');
  tab1.type = 'button'; tab1.setAttribute('data-pc-tab', '1');
  tabs.appendChild(tab0); tabs.appendChild(tab1);

  const flipZone = el('div', 'pc-flip-zone');
  const page0 = el('div', 'pc-page');
  page0.setAttribute('data-pc-page', '0');
  const page1 = el('div', 'pc-page');
  page1.setAttribute('data-pc-page', '1');
  flipZone.appendChild(page0); flipZone.appendChild(page1);

  // 页 1 底部翻页按钮（page0 每次 render 重建固定结构，不重复累积）
  // 页 2 静态表单 DOM（只建一次；render 不重建 select，保住输入状态与焦点）
  page1.appendChild(el('div', 'pc-sec-title', '我的私人米其林维度分（1–5 全部正向，5 为最好）'));
  const dimGrid = el('div', 'pc-dim-grid');
  const dimSelects = new Map();
  let builtDimsKey = '';
  page1.appendChild(dimGrid);

  const overallRow = el('label', 'pc-row-field');
  overallRow.appendChild(el('span', '', '综合分（可选）'));
  const overallSel = buildSelect('', [{ value: '', label: '按维度均值' }, ...OVERALL_SCORES.map((n) => ({ value: n, label: String(n) }))], '', 'data-pc-overall', '1');
  overallRow.appendChild(overallSel);
  page1.appendChild(overallRow);

  const visRow = el('label', 'pc-row-field');
  visRow.appendChild(el('span', '', '评分可见性'));
  const visSel = buildSelect('', [
    { value: 'private', label: '仅自己可见（默认）' },
    { value: 'team', label: '团队可见（登录成员）' },
    { value: 'public', label: '公开（计入公开均分）' },
  ], 'private', 'data-pc-vis', '1');
  visRow.appendChild(visSel);
  page1.appendChild(visRow);

  const noteInput = el('input', 'pc-note-input');
  noteInput.type = 'text';
  noteInput.maxLength = 200;
  noteInput.placeholder = '一句话私房点评（可选，最多 200 字）';
  noteInput.setAttribute('data-pc-note', '1');
  page1.appendChild(noteInput);

  const saveOps = el('div', 'pc-save-ops');
  const saveBtn = el('button', 'pc-btn primary', '保存我的评分');
  saveBtn.type = 'button'; saveBtn.setAttribute('data-pc-save', '1');
  const clearBtn = el('button', 'pc-btn danger', '清除评分');
  clearBtn.type = 'button'; clearBtn.setAttribute('data-pc-clear', '1');
  saveOps.appendChild(saveBtn); saveOps.appendChild(clearBtn);
  page1.appendChild(saveOps);
  const statusEl = el('div', 'pc-status', '');
  statusEl.setAttribute('data-pc-status', '1');
  page1.appendChild(statusEl);
  const flipBackBtn = el('button', 'pc-flip-hint', '‹ 翻回平台评分与朋友均分');
  flipBackBtn.type = 'button';
  flipBackBtn.setAttribute('data-pc-flip', '1');
  page1.appendChild(flipBackBtn);

  const foot = el('div', 'pc-foot');
  const visitBtn = el('button', 'pc-btn pc-visit-btn', '');
  visitBtn.type = 'button'; visitBtn.setAttribute('data-pc-visit', '1');
  const fullBtn = el('button', 'pc-btn', '完整档案');
  fullBtn.type = 'button'; fullBtn.setAttribute('data-pc-full', '1');
  const navLink = el('a', 'pc-btn pc-nav-btn');
  foot.appendChild(visitBtn); foot.appendChild(fullBtn); foot.appendChild(navLink);

  root.appendChild(head);
  root.appendChild(introBox);
  root.appendChild(weightBar);
  root.appendChild(tabs);
  root.appendChild(flipZone);
  root.appendChild(foot);

  function viewModel() {
    return buildPlaceCardViewModel({ point: statePoint, platformEntry, ratingData: rData, localMine: mine, loggedIn });
  }

  function syncFormToMine(forceRebuild = false) {
    const vm = viewModel();
    const dimsKey = vm.dimsSpec.join('|');
    if (forceRebuild || dimsKey !== builtDimsKey || dimSelects.size !== vm.dimsSpec.length) {
      builtDimsKey = dimsKey;
      dimGrid.innerHTML = '';
      dimSelects.clear();
      for (const d of vm.dimsSpec) {
        const lab = el('label', 'pc-dim-item');
        lab.appendChild(el('span', '', d));
        const items = [{ value: '', label: '未评' }, ...DIM_SCORES.map((n) => ({ value: n, label: String(n) }))];
        const cur = mine && mine.dims && mine.dims[d] !== undefined && mine.dims[d] !== null ? String(mine.dims[d]) : '';
        const sel = buildSelect('', items, cur, 'data-pc-dim', d);
        dimSelects.set(d, sel);
        lab.appendChild(sel);
        dimGrid.appendChild(lab);
      }
    } else {
      for (const [d, sel] of dimSelects) {
        sel.value = mine && mine.dims && mine.dims[d] !== undefined && mine.dims[d] !== null ? String(mine.dims[d]) : '';
      }
    }
    overallSel.value = mine && mine.overall !== null && mine.overall !== undefined ? String(mine.overall) : '';
    visSel.value = mine && mine.visibility ? mine.visibility : 'private';
    noteInput.value = mine && mine.note ? mine.note : '';
    clearBtn.style.display = mine ? '' : 'none';
  }

  function render() {
    if (disposed) return;
    const vm = viewModel();
    titleEl.textContent = vm.title;
    const subParts = [vm.subtitle];
    if (vm.hours) subParts.push(`开放 ${vm.hours}`);
    if (vm.ticket) subParts.push(`票价 ${vm.ticket}`);
    subEl.textContent = subParts.filter(Boolean).join(' · ');

    // 介绍区只更新文本节点，保留 DOM 稳定与零 XSS
    introHl.textContent = vm.highlight || '';
    introHl.style.display = vm.highlight ? '' : 'none';
    introNote.textContent = vm.note || '';
    introNote.style.display = vm.note ? '' : 'none';
    const metaParts = [];
    if (vm.categoryLabel) metaParts.push('分类：' + vm.categoryLabel);
    if (vm.calendarBrief) metaParts.push('开放 ' + vm.calendarBrief);
    else if (vm.hoursUnknown) metaParts.push('开放时段未核实（出行前建议查官网）');
    if (vm.ticket) metaParts.push('票价 ' + vm.ticket);
    if (vm.durationText) metaParts.push(vm.durationText);
    const tagTxt = vm.tagsText.length ? '标签 ' + vm.tagsText.map((t) => '#' + t).join(' ') : '';
    introMeta.textContent = [metaParts.filter(Boolean).join(' · '), tagTxt].filter(Boolean).join('\n');
    introMeta.style.whiteSpace = 'pre-line';
    introBox.style.display = (vm.highlight || vm.note || introMeta.textContent) ? '' : 'none';

    weightBar.innerHTML = '';
    weightBar.appendChild(el('span', 'pc-weight-label', '当前参考分'));
    weightBar.appendChild(el('b', 'pc-weight-score', vm.weighted.score !== null ? `${vm.weighted.score} 分` : '暂无'));
    const srcText = vm.weighted.source === 'mine'
      ? `我的私人米其林 · ${VISIBILITY_LABEL[(mine && mine.visibility) || 'private'] || '仅自己可见'}`
      : (vm.weighted.source === 'team' || vm.weighted.source === 'public'
        ? `${vm.weighted.label}${vm.friendSummary.count ? ` · ${vm.friendSummary.count} 人` : ''}`
        : (vm.weighted.source === 'platform' ? '第三方平台参考' : '点下方「我的米其林」打分'));
    weightBar.appendChild(el('span', 'pc-weight-src', srcText));

    tab0.classList.toggle('is-on', page === 0);
    tab1.classList.toggle('is-on', page === 1);
    tab0.setAttribute('aria-pressed', page === 0 ? 'true' : 'false');
    tab1.setAttribute('aria-pressed', page === 1 ? 'true' : 'false');
    page0.hidden = page !== 0;
    page1.hidden = page !== 1;

    // page0 固定结构重建
    page0.innerHTML = '';
    page0.appendChild(el('div', 'pc-sec-title', '第三方平台评分'));
    if (vm.platforms.length) {
      const list = el('div', 'pc-plat-list');
      for (const p of vm.platforms) {
        const row = p.url ? el('a', 'pc-plat-row') : el('div', 'pc-plat-row');
        if (p.url) { row.href = p.url; row.target = '_blank'; row.rel = 'noopener noreferrer'; }
        row.setAttribute('data-pc-plat', p.src);
        row.appendChild(el('span', 'pc-plat-src', p.src));
        row.appendChild(el('span', 'pc-plat-score', p.verdict ? p.verdict : (p.score !== null ? `${p.score} 分` : '')));
        if (p.countText) row.appendChild(el('span', 'pc-plat-cnt', `${p.countText} 条点评`));
        if (p.url) row.appendChild(el('span', 'pc-plat-go', '查看 ›'));
        list.appendChild(row);
      }
      page0.appendChild(list);
    } else {
      page0.appendChild(el('div', 'pc-empty', '暂无第三方平台评分。'));
    }

    page0.appendChild(el('div', 'pc-sec-title', vm.friendSummary.label || '朋友评分'));
    const box = el('div', 'pc-friend-box');
    if (vm.friendSummary.count > 0 && vm.friendSummary.overall !== null) {
      box.appendChild(el('div', 'pc-friend-sum', `朋友去重均分 ${vm.friendSummary.overall} 分 · ${vm.friendSummary.count} 人打分`));
      const dt = formatDimsText(vm.friendSummary.dims);
      if (dt) box.appendChild(el('div', 'pc-friend-dims', dt));
      for (const f of vm.friends.slice(0, 4)) {
        const item = el('div', 'pc-friend-item');
        const scores = f.overall !== null && f.overall !== undefined ? `${f.overall} 分` : formatDimsText(f.dims);
        item.appendChild(el('b', '', `${f.author}${f.isMine ? '（我）' : ''}`));
        item.appendChild(document.createTextNode(`：${scores || '已评'}${f.visibility === 'team' ? ' [团队]' : ''}`));
        if (f.note) item.appendChild(el('div', '', f.note));
        box.appendChild(item);
      }
    } else {
      box.appendChild(el('div', 'pc-empty', vm.loggedIn ? '还没有朋友打分，翻到下一页打第一分吧。' : '暂无公开评分，翻到「我的米其林」可打分。'));
    }
    page0.appendChild(box);
    const flipBtn = el('button', 'pc-flip-hint', '翻到我的米其林评分卡（点击此处翻面） ›');
    flipBtn.type = 'button';
    flipBtn.setAttribute('data-pc-flip', '1');
    page0.appendChild(flipBtn);

    // page1 轻量状态同步（不重建 select）
    clearBtn.style.display = mine ? '' : 'none';

    visitBtn.textContent = isVisited(statePoint) ? '已打卡 · 点击取消' : '标记打卡';
    visitBtn.classList.toggle('is-done', !!isVisited(statePoint));
    const nav = getNavTarget ? (getNavTarget(statePoint) || { href: '#', label: '导航前往' }) : { href: '#', label: '导航前往' };
    navLink.href = nav.href || '#';
    navLink.textContent = nav.label || '导航前往';
    if (nav.blank) { navLink.target = '_blank'; navLink.rel = 'noopener noreferrer'; } else { navLink.removeAttribute('target'); }
    fullBtn.style.display = onOpenFull ? '' : 'none';
  }

  async function doSave() {
    if (!store || typeof store.savePlaceRating !== 'function') { statusEl.textContent = '本机存储尚未就绪，请稍后再试'; return; }
    const dims = {};
    for (const [k, sel] of dimSelects) if (sel.value !== '') dims[k] = Number(sel.value);
    const overall = overallSel.value === '' ? null : Number(overallSel.value);
    if (overall === null && Object.keys(dims).length === 0) {
      statusEl.textContent = '请至少选择一项维度分或综合分（1–5）';
      return;
    }
    const visibility = ['private', 'team', 'public'].includes(visSel.value) ? visSel.value : 'private';
    statusEl.textContent = '正在保存…';
    try {
      const res = await store.savePlaceRating({ placeId: String(statePoint.id), overall, dims, note: noteInput.value.trim(), visibility });
      if (!res || !res.ok) { statusEl.textContent = '保存失败：' + ((res && res.error) || '未知错误'); return; }
      mine = res.rating || res;
      dirty = false;
      render();
      statusEl.textContent = store.syncOutboxEnabled ? '已保存到本机，联网自动同步到账号' : '已保存到本机浏览器';
      if (onAfterSave) Promise.resolve(onAfterSave(mine, api)).catch(() => {});
    } catch (e) {
      statusEl.textContent = '保存失败：' + ((e && e.message) || '');
    }
  }

  async function doClear() {
    if (!store || typeof store.deletePlaceRating !== 'function') return;
    try {
      await store.deletePlaceRating(String(statePoint.id));
      mine = null;
      dirty = false;
      render();
      statusEl.textContent = '已清除我的评分';
      if (onAfterSave) Promise.resolve(onAfterSave(null, api)).catch(() => {});
    } catch (e) {
      statusEl.textContent = '清除失败：' + ((e && e.message) || '');
    }
  }

  root.addEventListener('click', (ev) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-pc-close]')) { ev.stopPropagation(); if (onClose) onClose(); return; }
    if (t.closest('[data-pc-tab]')) {
      ev.stopPropagation();
      page = Number(t.closest('[data-pc-tab]').getAttribute('data-pc-tab')) === 0 ? 0 : 1;
      render();
      return;
    }
    if (t.closest('[data-pc-flip]')) { ev.stopPropagation(); page = page === 0 ? 1 : 0; render(); return; }
    if (t.closest('[data-pc-save]')) { ev.stopPropagation(); void doSave(); return; }
    if (t.closest('[data-pc-clear]')) { ev.stopPropagation(); void doClear(); return; }
    if (t.closest('[data-pc-visit]')) {
      ev.stopPropagation();
      if (onToggleVisit) Promise.resolve(onToggleVisit(statePoint.id)).then(() => { if (!disposed) render(); }).catch(() => {});
      return;
    }
    if (t.closest('[data-pc-full]')) { ev.stopPropagation(); if (onOpenFull) onOpenFull(statePoint); return; }
    if (t.closest('select, input, textarea, a, label, option')) return; // 表单/链接操作绝不误翻面
    if (t.closest('.pc-flip-zone')) { page = page === 0 ? 1 : 0; render(); } // 点评分区空白/标题也能翻面
  });

  root.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t instanceof Element && t.closest('select, input')) dirty = true;
  });

  const api = {
    el: root,
    setPlatformEntry(entry) { platformEntry = entry; render(); },
    setRatingData(data) { rData = data; render(); },
    setLocalMine(m, { forceForm = false } = {}) {
      mine = m || null;
      if (!dirty || forceForm) syncFormToMine(false);
      render();
    },
    refresh: () => render(),
    getPage: () => page,
    dispose() { disposed = true; root.remove(); },
  };

  syncFormToMine(true);
  render();
  return api;
}
