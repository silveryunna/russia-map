// 详情卡核心 Section 插件（header / intro / meta / nav / quick；每个都是独立可插拔单元，统一 mount(el, sctx) → { update, dispose } 接口）
import { copyTextToClipboard, tryOpenMapAppNative, canNativeOpenMap } from '../place-nav-actions.js';

function el(tag, cls = '', text = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
const CLOSE_SVG = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';

export function headerSection(sctx) {
  const box = el('div');
  const head = el('div', 'pc-head-v2');
  const title = el('h3', 'pc-title-v2');
  title.setAttribute('data-pc-title', '1');
  const closeBtn = el('button', 'pc-close-v2');
  closeBtn.type = 'button';
  closeBtn.setAttribute('data-pc-close', '1');
  closeBtn.setAttribute('aria-label', '关闭点位详情');
  closeBtn.innerHTML = CLOSE_SVG;
  head.append(title, closeBtn);

  const foreignRow = el('div', 'pc-foreign');
  const foreignText = el('span', 'pc-foreign-text');
  const copyBtn = el('button', 'pc-copy-btn', '复制');
  copyBtn.type = 'button';
  copyBtn.setAttribute('data-pc-copy', '1');
  foreignRow.append(foreignText, copyBtn);

  const sub = el('div', 'pc-sub-v2');
  const tagRow = el('div', 'pc-tag-row');
  const chips = el('div', 'pc-chips');
  const taxBtn = el('button', 'pc-tax-link', '分类管理 ›');
  taxBtn.type = 'button';
  taxBtn.setAttribute('data-pc-tax-toggle', '1');
  tagRow.append(chips, taxBtn);
  box.append(head, foreignRow, sub, tagRow);

  let curForeign = '';
  let copyTimer = null;
  const onCloseClick = (e) => {
    e.stopPropagation();
    const a = sctx.getActions();
    if (a.onClose) a.onClose();
  };
  const onCopyClick = async (e) => {
    e.stopPropagation();
    if (!curForeign) return;
    await copyTextToClipboard(curForeign);
    copyBtn.textContent = '已复制';
    if (copyTimer) clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copyBtn.textContent = '复制'; }, 1200);
  };
  const onTaxClick = (e) => {
    e.stopPropagation();
    if (sctx.taxonomy && typeof sctx.taxonomy.toggle === 'function') sctx.taxonomy.toggle();
  };
  closeBtn.addEventListener('click', onCloseClick);
  copyBtn.addEventListener('click', onCopyClick);
  taxBtn.addEventListener('click', onTaxClick);

  return {
    el: box,
    update(vm) {
      title.textContent = vm.title;
      curForeign = vm.foreignText || '';
      foreignText.textContent = curForeign;
      foreignRow.hidden = !curForeign;
      sub.textContent = vm.subtitleText;
      sub.hidden = !vm.subtitleText;
      chips.innerHTML = '';
      for (const c of vm.chips || []) {
        const chip = el('span', 'pc-chip' + (c.isCategory ? ' is-cat' : ''), (c.isCategory ? '' : '#') + c.text);
        chips.appendChild(chip);
      }
      chips.parentElement.hidden = !(vm.chips && vm.chips.length) && !taxBtn;
      taxBtn.hidden = !sctx.hasTaxonomy;
      const open = sctx.taxonomy && typeof sctx.taxonomy.isOpen === 'function' ? sctx.taxonomy.isOpen() : false;
      taxBtn.setAttribute('aria-expanded', String(!!open));
      taxBtn.textContent = open ? '收起分类' : '分类管理 ›';
    },
    syncToggleState() {
      const open = sctx.taxonomy && typeof sctx.taxonomy.isOpen === 'function' ? sctx.taxonomy.isOpen() : false;
      taxBtn.setAttribute('aria-expanded', String(!!open));
      taxBtn.textContent = open ? '收起分类' : '分类管理 ›';
    },
    dispose() {
      if (copyTimer) clearTimeout(copyTimer);
      closeBtn.removeEventListener('click', onCloseClick);
      copyBtn.removeEventListener('click', onCopyClick);
      taxBtn.removeEventListener('click', onTaxClick);
      box.remove();
    },
  };
}

export function introSection() {
  const box = el('div', 'pc-intro-v2');
  box.setAttribute('data-pc-intro', '1');
  const hl = el('div', 'pc-hl-v2');
  hl.setAttribute('data-pc-hl', '1');
  const note = el('div', 'pc-note-v2');
  note.setAttribute('data-pc-note-block', '1');
  box.append(hl, note);
  return {
    el: box,
    update(vm) {
      hl.textContent = vm.highlight || '';
      hl.hidden = !vm.highlight;
      note.textContent = vm.note || '';
      note.hidden = !vm.note;
      box.hidden = !(vm.highlight || vm.note);
    },
    dispose() { box.remove(); },
  };
}

export function metaSection() {
  const grid = el('div', 'pc-meta-grid');
  grid.setAttribute('data-pc-meta-grid', '1');
  const renderCells = (target, items) => {
    for (const item of items || []) {
      const cell = el('div', 'pc-meta-cell');
      const valEl = el('span', 'pc-meta-v' + (item.muted ? ' is-muted' : ''), item.text);
      if (item.subText) valEl.appendChild(el('span', 'pc-meta-sub', item.subText));
      cell.append(el('span', 'pc-meta-k', item.label), valEl);
      target.appendChild(cell);
    }
  };
  return {
    el: grid,
    update(vm) {
      grid.textContent = '';
      renderCells(grid, vm.metaItems);
      grid.hidden = !(vm.metaItems && vm.metaItems.length);
      if (vm.moreMetaItems && vm.moreMetaItems.length) {
        const det = el('details', 'pc-more-meta');
        det.setAttribute('data-pc-more-meta', '1');
        det.appendChild(el('summary', 'pc-more-meta-sum', '更多档案'));
        const moreGrid = el('div', 'pc-meta-grid');
        renderCells(moreGrid, vm.moreMetaItems);
        det.appendChild(moreGrid);
        grid.appendChild(det);
        grid.hidden = false;
      }
    },
    dispose() { grid.remove(); },
  };
}

export function navSection(sctx) {
  const box = el('div', 'pc-nav-block');
  const primary = el('a', 'pc-nav-primary');
  primary.setAttribute('data-pc-nav-primary', '1');
  const links = el('div', 'pc-sub-links');
  box.append(primary, links);

  let curPoint = null;
  const onPrimaryClick = (e) => {
    if (curPoint && canNativeOpenMap()) {
      e.preventDefault();
      void tryOpenMapAppNative(curPoint);
    }
  };
  primary.addEventListener('click', onPrimaryClick);

  return {
    el: box,
    update(vm) {
      curPoint = vm.point;
      const nav = (sctx.getActions().getNavTarget && sctx.getActions().getNavTarget(vm.point)) || vm.primaryNav;
      primary.href = nav.href || vm.primaryNav.href;
      primary.textContent = (nav.label || vm.primaryNav.label || '导航前往') + ' →';
      primary.setAttribute('data-map-app', vm.primaryNav.appKey || '');
      if (nav.blank !== false) { primary.target = '_blank'; primary.rel = 'noopener noreferrer'; }
      else { primary.removeAttribute('target'); primary.removeAttribute('rel'); }

      links.innerHTML = '';
      for (const l of vm.secondaryLinks || []) {
        const a = el('a', 'pc-sub-link', l.label);
        a.href = l.href;
        a.setAttribute('data-pc-sub-nav', l.key);
        if (l.blank) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        links.appendChild(a);
      }
      const a = sctx.getActions();
      if (typeof a.onLocateOnMap === 'function') {
        const btn = el('button', 'pc-sub-link', '在地图上居中');
        btn.type = 'button';
        btn.setAttribute('data-pc-locate-map', '1');
        btn.style.border = '0'; btn.style.background = 'transparent'; btn.style.cursor = 'pointer'; btn.style.padding = '0';
        btn.addEventListener('click', (e) => { e.stopPropagation(); a.onLocateOnMap(vm.point); });
        links.appendChild(btn);
      } else {
        const a2 = el('a', 'pc-sub-link', '在地图查看');
        a2.href = './map.html?pid=' + encodeURIComponent(vm.id);
        a2.setAttribute('data-pc-map-view', '1');
        links.appendChild(a2);
      }
      if (vm.point && vm.point.isCustomPlace && typeof a.onEditCustomPlace === 'function') {
        const eb = el('button', 'pc-sub-link', '编辑我的点位');
        eb.type = 'button';
        eb.setAttribute('data-pc-edit-custom', '1');
        eb.style.border = '0'; eb.style.background = 'transparent'; eb.style.cursor = 'pointer'; eb.style.padding = '0';
        eb.addEventListener('click', (e) => { e.stopPropagation(); a.onEditCustomPlace(vm.point); });
        links.appendChild(eb);
      }
    },
    dispose() { primary.removeEventListener('click', onPrimaryClick); box.remove(); },
  };
}

export function quickSection(sctx) {
  const row = el('div', 'pc-quick-row');
  const visitBtn = el('button', 'pc-quick-btn');
  visitBtn.type = 'button';
  visitBtn.setAttribute('data-pc-visit', '1');
  const rateBtn = el('button', 'pc-quick-btn', '打分');
  rateBtn.type = 'button';
  rateBtn.setAttribute('data-pc-rate-jump', '1');
  const shareBtn = el('button', 'pc-quick-btn', '分享');
  shareBtn.type = 'button';
  shareBtn.setAttribute('data-pc-share', '1');
  row.append(visitBtn, rateBtn, shareBtn);

  let curId = '';
  let shareTimer = null;
  const onVisit = async (e) => {
    e.stopPropagation();
    const a = sctx.getActions();
    if (a.onToggleVisit && curId) {
      await Promise.resolve(a.onToggleVisit(curId)).catch(() => {});
      if (sctx.refresh) sctx.refresh();
    }
  };
  const onRate = (e) => {
    e.stopPropagation();
    if (sctx.ratings && typeof sctx.ratings.open === 'function') sctx.ratings.open(true);
  };
  const onShare = async (e) => {
    e.stopPropagation();
    const p = sctx.getPoint ? sctx.getPoint() : null;
    const url = `${location.origin}/map.html?pid=${encodeURIComponent(curId)}`;
    const text = p && p.name ? `${p.name} — ${url}` : url;
    await copyTextToClipboard(text);
    shareBtn.textContent = '链接已复制';
    if (shareTimer) clearTimeout(shareTimer);
    shareTimer = setTimeout(() => { shareBtn.textContent = '分享'; }, 1500);
  };
  visitBtn.addEventListener('click', onVisit);
  rateBtn.addEventListener('click', onRate);
  shareBtn.addEventListener('click', onShare);

  return {
    el: row,
    update(vm) {
      curId = vm.id;
      const visited = sctx.getActions().isVisited ? !!sctx.getActions().isVisited(vm.point) : false;
      visitBtn.textContent = visited ? '已打卡 · 取消' : '标记打卡';
      visitBtn.classList.toggle('is-done', visited);
    },
    dispose() {
      if (shareTimer) clearTimeout(shareTimer);
      visitBtn.removeEventListener('click', onVisit);
      rateBtn.removeEventListener('click', onRate);
      shareBtn.removeEventListener('click', onShare);
      row.remove();
    },
  };
}
