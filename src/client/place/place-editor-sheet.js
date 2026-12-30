// 私有自定义点「新建 / 编辑 / 我的点位管理」Sheet（FieldSpec + FORM_PRESETS 驱动表单；进统一 getAppOverlayStack LIFO）
// 特性闭环：
//  - 主区精简字段 + 高级区默认收起（有值字段自动展开）；输入只写 draft 不重绘表单（中文输入法/光标零跳动）；
//  - 快速带入：本地库即输即搜（零网络）、在线搜索回车/按钮触发（高德优先 OSM 合并）、粘贴地图链接/坐标自动解析、
//    地图点选取坐标（过 mapProjector.fromMap 转 WGS84）+ 周边真实 POI 店名吸附；外部填入绝不覆盖用户手改字段与手选分类；
//  - 去重软确认：疑似同名/近邻列出候选距离，可点「仍然添加为新点」或「不是同一个，不再提示这一对」（忽略配对本机持久化）；
//  - 保存后可一键「加入今日行程」（复用 edit.js addPlaceToDay + store.applyExecution 统一写库与 ChangeEvent/Outbox）；
//  - 我的点位管理：导出 KML、导出公共提案 JSON（供电脑 tools/import-place-proposals.mjs 转公共）、删除引用计数确认、照片只解挂不删。
import './place-editor-sheet.css';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { getPlaceDirectory } from '../../shared/place-directory.js';
import { openLocalDatabase } from '../storage/local-db.js';
import { download } from '../../shared/download.js';
import { apiFetch } from '../../shared/http.js';
import { createPlaceSourceClient } from './place-source-client.js';
import { normalizePlaceDraft, applyCandidateToDraft, parseCoordinatePairText } from '../../domain/place/place-draft.js';
import { validatePlaceDraft, formatDraftErrors } from '../../domain/place/place-validator.js';
import { findDuplicateCandidates, mergePairKey, stableValueHash } from '../../domain/place/place-merge.js';
import { createCustomPlaceId } from '../../domain/place/place-custom.js';
import { FIELD_MAP as FIELDS_BY_KEY } from '../../domain/place/place-schema.js';
import { customPlacesToKml, buildPublicProposalPayload } from '../../domain/place/place-kml.js';
import { findCategoryNode, CONTROLLED_TYPES } from '../../domain/taxonomy/registry.js';
import { isChinaCityName } from '../../domain/place/city-registry.js';
import { createDay, createTrip, createChangeEvent } from '../../domain/trip/schema.js';
import { addPlaceToDay } from '../../domain/trip/edit.js';
import { pickDefaultTodayTrip } from '../../domain/trip/today-pick.js';
import { canGenerateNewTrip } from '../../domain/trip/sync-rules.js';
import { dateInZone } from '../../domain/local-date.js';
import { readUser } from '../../shared/auth-session.js';

const OVERLAY_ID = 'place-editor-sheet';
const PICK_OVERLAY_ID = 'place-editor-mappick';
const IGNORE_STORAGE_KEY = 'place.customDedupIgnores.v1';
const CLOSE_SVG = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';

function el(tag, cls = '', text = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== '') n.textContent = text;
  return n;
}

export function customRecordToDraft(rec = {}) {
  const d = { ...rec };
  delete d.deletedAt;
  delete d.serverRevision;
  delete d.updatedAt;
  delete d.createdAt;
  delete d.visibility;
  return d;
}

let activeEditorClose = null;
let sheetSeq = 0;

export function openPlaceEditorSheet(opts = {}) {
  // 同一时刻最多一张编辑器：新打开时干净关闭旧的
  if (activeEditorClose) { try { activeEditorClose('replaced'); } catch { /* ignore */ } activeEditorClose = null; }
  const mySeq = ++sheetSeq;
  const stack = opts.mapOverlayStack || getAppOverlayStack();
  const directory = opts.directory || getPlaceDirectory();
  const openStore = opts.openStore || (() => openLocalDatabase());
  const source = opts.sourceClient || createPlaceSourceClient({ directory });
  const doc = document;

  const box = el('div', 'pe-sheet');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('data-place-editor', '1');
  box.setAttribute('aria-label', '我的点位编辑');

  // 状态（map-pick 临时收起 Sheet 时全部保留）
  let mode = 'form'; // 'form' | 'manage'
  let draft = {};
  let manualTouched = new Set();
  let formInputs = new Map();
  let existingId = null;
  let currentTitle = '新建我的点位';
  let dupConfirmed = false;
  let lastDupSig = '';
  let dupCandidatesCache = [];
  let ignoredPairs = new Set();
  try { ignoredPairs = new Set(JSON.parse(localStorage.getItem(IGNORE_STORAGE_KEY) || '[]')); } catch { /* ignore */ }
  const persistIgnores = () => { try { localStorage.setItem(IGNORE_STORAGE_KEY, JSON.stringify([...ignoredPairs].slice(-500))); } catch { /* ignore */ } };

  let closedByUser = false;
  let disposed = false;
  let pickActive = false;

  // 顶栏
  const head = el('div', 'pe-head');
  const titleWrap = el('div', 'pe-title-wrap');
  const titleB = el('b', '', currentTitle);
  const titleSmall = el('small', '', '我的点位保存在本机，登录后多设备同步；他人不可见');
  titleWrap.append(titleB, titleSmall);
  const headActions = el('div', 'pe-head-actions');
  const manageToggleBtn = el('button', 'pe-btn-plain', '我的自建点');
  manageToggleBtn.type = 'button';
  manageToggleBtn.setAttribute('data-pe-toggle-manage', '1');
  const closeBtn = el('button', 'pe-btn-icon');
  closeBtn.type = 'button';
  closeBtn.innerHTML = CLOSE_SVG;
  closeBtn.setAttribute('aria-label', '关闭点位编辑');
  headActions.append(manageToggleBtn, closeBtn);
  head.append(titleWrap, headActions);

  // 主体两个容器
  const body = el('div', 'pe-body');
  const formView = el('div', '');
  formView.style.display = 'flex';
  formView.style.flexDirection = 'column';
  formView.style.gap = 'var(--sp-3)';
  const manageView = el('div', '');
  manageView.style.display = 'none';
  manageView.style.flexDirection = 'column';
  manageView.style.gap = 'var(--sp-3)';
  body.append(formView, manageView);

  // 底部动作栏
  const foot = el('div', 'pe-foot');
  const saveAddBtn = el('button', 'pe-btn-soft', '保存并加入今日行程');
  saveAddBtn.type = 'button';
  saveAddBtn.setAttribute('data-pe-save-add', '1');
  const saveBtn = el('button', 'pe-btn-primary', '保存');
  saveBtn.type = 'button';
  saveBtn.setAttribute('data-pe-save', '1');
  foot.append(saveAddBtn, saveBtn);

  box.append(head, body, foot);

  // ---------------- 工具与通用组件 ----------------
  function showToast(msg) {
    if (opts.showToast) { try { opts.showToast(msg); return; } catch { /* ignore */ } }
    if (typeof window !== 'undefined' && window.__mapToastFn) { try { window.__mapToastFn(msg); return; } catch { /* ignore */ } }
    // 轻量自身提示：标题副行短暂展示
    titleSmall.textContent = msg;
  }

  // 从 place-schema 取 FIELDS 字典（静态 import 保证无重复拼装）
  function createFieldControl(key, draftRef) {
    const f = FIELDS_BY_KEY.get(key);
    const wrap = el('div', 'pe-field' + (isWideField(key) ? ' pe-field-full' : ''));
    const lab = el('label', '', f ? f.label : key);
    let input;
    const curVal = readDraftInputValue(draftRef, key);
    if (key === 'categoryId') {
      input = doc.createElement('select');
      const optsList = f && typeof f.options === 'function' ? f.options() : [];
      for (const o of optsList) {
        const opt = el('option', '', o.label);
        opt.value = o.value;
        input.appendChild(opt);
      }
      input.value = curVal || (optsList[0] && optsList[0].value) || '';
      if (!optsList.some((o) => o.value === input.value)) input.value = (optsList[0] && optsList[0].value) || '';
      draftRef[key] = input.value;
    } else if (key === 'durationBasis') {
      input = doc.createElement('select');
      for (const [v, l] of [['estimate', '估算（标未核实）'], ['measured', '人工实测']]) {
        const opt = el('option', '', l);
        opt.value = v;
        input.appendChild(opt);
      }
      input.value = curVal === 'measured' ? 'measured' : 'estimate';
      draftRef[key] = input.value;
    } else if (key === 'highlight' || key === 'note') {
      input = doc.createElement('textarea');
      input.value = curVal;
    } else {
      input = doc.createElement('input');
      input.type = (key === 'lat' || key === 'lon' || key === 'estimatedDuration') ? 'number' : 'text';
      if (input.type === 'number') input.step = (key === 'lat' || key === 'lon') ? 'any' : '1';
      input.value = curVal;
      if (key === 'type') {
        input.setAttribute('list', `pe-type-datalist-${mySeq}`);
      }
    }
    input.setAttribute('data-pe-field', key);
    input.setAttribute('aria-label', f ? f.label : key);
    lab.setAttribute('for', `pe-in-${mySeq}-${key}`);
    input.id = `pe-in-${mySeq}-${key}`;

    input.addEventListener('input', () => {
      manualTouched.add(key);
      if (draftRef.sourceHashes && draftRef.sourceHashes[key] !== undefined) delete draftRef.sourceHashes[key];
      if (key === 'name' || key === 'lat' || key === 'lon') dupConfirmed = false;
      if (key === 'aliases') draftRef[key] = input.value.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
      else draftRef[key] = input.value;
    });
    input.addEventListener('change', () => {
      if (key === 'categoryId') {
        manualTouched.add('categoryId');
        draftRef.categoryId = input.value;
        if (!manualTouched.has('type')) {
          const node = findCategoryNode(input.value);
          if (node && node.legacyTypes && node.legacyTypes[0]) {
            draftRef.type = node.legacyTypes[0];
            const tIn = formInputs.get('type');
            if (tIn) tIn.value = draftRef.type;
          }
        }
      }
    });
    if (key === 'lat') {
      input.addEventListener('paste', (e) => {
        const txt = e.clipboardData ? e.clipboardData.getData('text') : '';
        const pair = parseCoordinatePairText(txt || '');
        if (pair) {
          e.preventDefault();
          draftRef.lat = pair.lat;
          draftRef.lon = pair.lon;
          manualTouched.add('lat'); manualTouched.add('lon');
          input.value = String(pair.lat);
          const lonIn = formInputs.get('lon');
          if (lonIn) lonIn.value = String(pair.lon);
          showToast('已识别粘贴的经纬度并自动填入');
        }
      });
    }

    formInputs.set(key, input);
    wrap.append(lab, input);
    if (key === 'estimatedDuration') wrap.appendChild(el('div', 'pe-field-note', '未选「人工实测」前，卡片自动显示（未核实）小字'));
    return wrap;
  }

  function isWideField(key) { return key === 'highlight' || key === 'note' || key === 'name' || key === 'hours' || key === 'url'; }

  function readDraftInputValue(d, key) {
    const v = d[key];
    if (v === undefined || v === null) return '';
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  }

  function syncDraftFromInputs() {
    for (const [k, input] of formInputs.entries()) {
      const raw = input.value;
      if (k === 'aliases') draft[k] = raw.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
      else if (k === 'lat' || k === 'lon' || k === 'estimatedDuration') draft[k] = raw.trim() === '' ? undefined : Number(raw);
      else draft[k] = typeof raw === 'string' ? raw.trim() : raw;
    }
  }

  function applyDraftToInputs() {
    for (const [k, input] of formInputs.entries()) {
      input.value = readDraftInputValue(draft, k);
    }
    // 高级区折叠展开状态按已有值自动调整
    const layout = directory.formLayout('placeEdit', draft);
    const adv = formView.querySelector('[data-pe-adv]');
    if (adv) adv.open = layout.expandedAdvancedKeys.length > 0;
  }

  // 表单骨架容器（构建一次，切换时更新 input 值，绝不整棵重建导致光标丢失）
  const quickCard = el('div', 'pe-card-box');
  quickCard.innerHTML = '<div class="pe-sec-label">快速找点带入（可跳过直接填下方表单）</div>';
  const qRow = el('form', 'pe-row');
  qRow.setAttribute('data-pe-quick-form', '1');
  const quickInput = doc.createElement('input');
  quickInput.className = 'pe-in';
  quickInput.type = 'search';
  quickInput.placeholder = '输入店名/景点名，回车在线搜';
  quickInput.setAttribute('data-pe-quick-input', '1');
  quickInput.setAttribute('aria-label', '快速找点关键词');
  const onlineBtn = el('button', 'pe-btn-soft', '在线搜');
  onlineBtn.type = 'submit';
  onlineBtn.setAttribute('data-pe-online-search', '1');
  qRow.append(quickInput, onlineBtn);
  const sourceHint = el('div', 'pe-sec-sub', '');
  const qResults = el('div', 'pe-cand-list');
  qResults.setAttribute('data-pe-quick-results', '1');

  const linkRow = el('form', 'pe-row');
  linkRow.setAttribute('data-pe-link-form', '1');
  const linkInput = doc.createElement('input');
  linkInput.className = 'pe-in';
  linkInput.type = 'text';
  linkInput.placeholder = '地图链接或 纬度,经度';
  linkInput.setAttribute('data-pe-link-input', '1');
  linkInput.setAttribute('aria-label', '地图链接或坐标');
  const linkBtn = el('button', 'pe-btn-soft', '解析');
  linkBtn.type = 'submit';
  linkBtn.setAttribute('data-pe-parse-link', '1');
  linkRow.append(linkInput, linkBtn);

  const mapPickRow = el('div', 'pe-row');
  if (opts.map) {
    const pickBtn = el('button', 'pe-btn-soft', '地图点选取坐标');
    pickBtn.type = 'button';
    pickBtn.setAttribute('data-pe-map-pick', '1');
    const centerBtn = el('button', 'pe-btn-soft', '取当前地图中心');
    centerBtn.type = 'button';
    centerBtn.setAttribute('data-pe-map-center', '1');
    pickBtn.addEventListener('click', startMapPick);
    centerBtn.addEventListener('click', () => {
      try {
        const c = opts.map.getCenter();
        const [wLat, wLon] = convertFromMap(c.lat, c.lng);
        fillCoordsFromMap(wLat, wLon);
      } catch { showToast('读取地图中心失败，请直接地图点选'); }
    });
    mapPickRow.append(pickBtn, centerBtn);
  }

  const nearbyRow = el('div', 'pe-row');
  const nearbyBtn = el('button', 'pe-btn-plain', '查找周边真实地点');
  nearbyBtn.type = 'button';
  nearbyBtn.setAttribute('data-pe-nearby', '1');
  nearbyBtn.addEventListener('click', loadNearbyCandidates);
  const nearbyStatus = el('span', 'pe-sec-sub', '');
  nearbyRow.append(nearbyBtn, nearbyStatus);
  const nearbyList = el('div', 'pe-cand-list');
  nearbyList.setAttribute('data-pe-nearby-list', '1');
  quickCard.append(qRow, sourceHint, qResults, linkRow, mapPickRow, nearbyRow, nearbyList);

  // 错误与重复确认区
  const errBox = el('div', 'pe-err');
  errBox.hidden = true;
  errBox.setAttribute('data-pe-errors', '1');
  const dupBox = el('div', 'pe-dup');
  dupBox.hidden = true;
  dupBox.setAttribute('data-pe-dup-box', '1');

  // 表单字段容器
  const fieldsBox = el('div', 'pe-card-box');
  fieldsBox.innerHTML = '<div class="pe-sec-label">点位资料</div>';
  const mainGrid = el('div', 'pe-grid2');
  mainGrid.setAttribute('data-pe-main-fields', '1');
  const advDetails = doc.createElement('details');
  advDetails.className = 'pe-adv';
  advDetails.setAttribute('data-pe-adv', '1');
  const advSum = el('summary', '', '更多资料（选填 · 已有值自动展开）');
  const advGrid = el('div', 'pe-adv-grid');
  advGrid.setAttribute('data-pe-adv-fields', '1');
  advDetails.append(advSum, advGrid);
  fieldsBox.append(mainGrid, advDetails);

  const privacyNote = el('div', 'pe-sec-sub', '私有自建点仅自己可见。想共享给大家使用的点位：在「我的自建点」里「导出公共提案」，带回电脑执行 import-place-proposals 转公共。');
  formView.append(quickCard, errBox, dupBox, fieldsBox, privacyNote);

  // datalist 供 type 下拉建议
  const typeList = doc.createElement('datalist');
  typeList.id = `pe-type-datalist-${mySeq}`;
  for (const t of CONTROLLED_TYPES) {
    const o = el('option', '', t);
    o.value = t;
    typeList.appendChild(o);
  }
  box.appendChild(typeList);

  // 管理列表视图 DOM
  const mgrHeadCard = el('div', 'pe-card-box');
  const mgrTip = el('div', 'pe-sec-sub', '管理你的全部自建点：点「编辑」改资料；「导出公共提案」可在电脑上转公共点位。');
  const mgrToolbar = el('div', 'pe-mgr-toolbar');
  const newFromMgrBtn = el('button', 'pe-btn-primary', '+ 新建点位');
  newFromMgrBtn.type = 'button';
  newFromMgrBtn.setAttribute('data-pe-mgr-new', '1');
  const exportKmlBtn = el('button', 'pe-btn-soft', '导出 KML');
  exportKmlBtn.type = 'button';
  exportKmlBtn.setAttribute('data-pe-export-kml', '1');
  const exportPropBtn = el('button', 'pe-btn-soft', '导出公共提案');
  exportPropBtn.type = 'button';
  exportPropBtn.setAttribute('data-pe-export-proposal', '1');
  mgrToolbar.append(newFromMgrBtn, exportKmlBtn, exportPropBtn);
  const mgrSearch = doc.createElement('input');
  mgrSearch.className = 'pe-in';
  mgrSearch.type = 'search';
  mgrSearch.placeholder = '搜索我的自建点名称 / 城市';
  mgrSearch.setAttribute('data-pe-mgr-search', '1');
  mgrSearch.setAttribute('aria-label', '搜索我的自建点');
  const mgrListHost = el('div', '');
  mgrListHost.setAttribute('data-pe-mgr-list', '1');
  mgrHeadCard.append(mgrTip, mgrToolbar, mgrSearch, mgrListHost);
  manageView.append(mgrHeadCard);

  // ---------------- 初始化草稿与表单字段 ----------------
  async function initDraft() {
    if (opts.point && (opts.point.isCustomPlace || String(opts.point.id || '').startsWith('cp_'))) {
      const store = await openStore();
      const rec = await store.getCustomPlace(String(opts.point.id));
      if (rec) {
        draft = customRecordToDraft(rec);
        existingId = rec.id;
        currentTitle = '编辑我的点位';
        return;
      }
    }
    existingId = null;
    currentTitle = '新建我的点位';
    const base = opts.initialDraft && typeof opts.initialDraft === 'object' ? { ...opts.initialDraft } : {};
    if (!base.city && opts.defaultCity) base.city = opts.defaultCity;
    draft = normalizePlaceDraft(base).draft;
    // 全新空白表单给友好默认主分类「地标打卡」与受控 type「地标」（用户可改或由搜索覆盖），避免 uncategorized 不在下拉选项内导致空值
    if (draft.categoryId === 'uncategorized' || !draft.categoryId) draft.categoryId = 'sight.landmark';
    if (!draft.type || draft.type === '其他') draft.type = '地标';
  }

  function renderFormInputsOnce() {
    const layout = directory.formLayout('placeEdit', draft);
    mainGrid.textContent = '';
    advGrid.textContent = '';
    formInputs = new Map();
    for (const k of layout.mainKeys) mainGrid.appendChild(createFieldControl(k, draft));
    for (const k of layout.advancedKeys) advGrid.appendChild(createFieldControl(k, draft));
    advDetails.open = layout.expandedAdvancedKeys.length > 0;
  }

  function renderAll() {
    titleB.textContent = mode === 'manage' ? '我的自建点管理' : currentTitle;
    const isForm = mode === 'form';
    formView.style.display = isForm ? 'flex' : 'none';
    manageView.style.display = isForm ? 'none' : 'flex';
    foot.style.display = isForm ? 'flex' : 'none';
    manageToggleBtn.textContent = isForm ? '我的自建点' : '返回表单';
    manageToggleBtn.setAttribute('data-pe-mode', mode);
  }

  function presentSheet() {
    stack.open({
      id: OVERLAY_ID,
      modal: true,
      className: 'pe-overlay-layer',
      el: box,
      onClose: (reason) => {
        // map-pick 临时收起时保留闭包不销毁；用户主动关闭（scrim/Esc/X）则清理
        if (reason === 'map-pick') return;
        cleanupInstance();
      },
    });
  }

  function cleanupInstance() {
    if (disposed) return;
    disposed = true;
    closedByUser = true;
    if (activeEditorClose === cleanupInstance) activeEditorClose = null;
    if (pickActive) stopMapPick('editor-closed', { reopen: false });
  }

  closeBtn.addEventListener('click', (e) => { e.stopPropagation(); stack.close(OVERLAY_ID, 'x'); });
  manageToggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    mode = mode === 'form' ? 'manage' : 'form';
    if (mode === 'manage') void renderManageList();
    else renderAll();
  });

  // ---------------- 快速带入：本地 + 在线 + 链接 + 周边 ----------------
  async function renderLocalQuickMatches() {
    const q = quickInput.value.trim();
    if (!q) { qResults.textContent = ''; return; }
    try {
      const list = await source.localSearch(q, 4);
      qResults.textContent = '';
      for (const p of list) {
        const row = el('div', 'pe-cand');
        const main = el('div', 'pe-cand-main');
        const b = el('b');
        const badge = el('span', 'pe-badge', p.isCustomPlace ? '我的自建' : '库内已有');
        b.append(badge, doc.createTextNode(p.name || ''));
        const sm = el('small', '', `${p.city || ''} · ${p.type || ''}`);
        main.append(b, sm);
        const btn = el('button', 'pe-btn-plain', '参考填入');
        btn.type = 'button';
        btn.addEventListener('click', () => {
          const patch = {
            name: p.name, lat: p.lat, lon: p.lon, type: p.type, categoryId: p.categoryId || undefined,
            name_local: p.name_local || '', name_en: p.name_en || '', hours: p.hours || '',
            url: p.url || '', highlight: p.highlight || '', estimatedDuration: p.estimatedDuration || draft.estimatedDuration,
          };
          if (p.categoryId) patch.categoryId = p.categoryId;
          applyCandidate(patch, { overwrite: false, fillBody: true });
          showToast('已参考库内点位填入，可修改后保存为你的自建点');
        });
        row.append(main, btn);
        qResults.appendChild(row);
      }
    } catch { /* 本地搜索异常静默 */ }
  }

  let localTimer = null;
  quickInput.addEventListener('input', () => {
    if (localTimer) clearTimeout(localTimer);
    localTimer = setTimeout(() => { void renderLocalQuickMatches(); }, 160);
  });
  qRow.addEventListener('submit', (e) => { e.preventDefault(); void runOnlineSearch(); });

  function isInChinaContext() {
    if (draft.country === '中国' || isChinaCityName(draft.city)) return true;
    if (Number.isFinite(Number(draft.lat)) && Number.isFinite(Number(draft.lon))) {
      // 简单中国外接框粗判，服务端高德搜索仍按 city/country 决策
      return false;
    }
    return false;
  }

  async function runOnlineSearch() {
    const q = quickInput.value.trim();
    if (!q) { showToast('请先输入要搜索的店名或景点名'); return; }
    onlineBtn.disabled = true;
    onlineBtn.textContent = '搜索中…';
    sourceHint.textContent = '正在查询在线来源（高德优先，OpenStreetMap 补充）…';
    try {
      const r = await source.searchOnline(q, {
        city: draft.city || '',
        nearLat: Number.isFinite(Number(draft.lat)) ? Number(draft.lat) : undefined,
        nearLon: Number.isFinite(Number(draft.lon)) ? Number(draft.lon) : undefined,
        inChina: isInChinaContext(),
      });
      renderOnlineCandidates(r.candidates || [], r);
      const srcInfo = [];
      if (r.sources && r.sources.amap && r.sources.amap.configured === false) srcInfo.push('高德未配 Key（已走 OSM）');
      if (r.candidates && r.candidates.length) srcInfo.push(`共 ${r.candidates.length} 条在线候选`);
      else srcInfo.push('在线未搜到匹配项（可直接地图选点或粘贴坐标建点）');
      sourceHint.textContent = srcInfo.join(' · ');
    } catch (e) {
      sourceHint.textContent = e && e.status === 401
        ? '在线外部搜索需登录后使用；游客可直接地图选点、粘贴坐标或从本地库参考建点（存本机）'
        : '在线搜索暂时不可用，可直接地图选点或手填坐标保存';
    } finally {
      onlineBtn.disabled = false;
      onlineBtn.textContent = '在线搜';
    }
  }

  function renderOnlineCandidates(list) {
    qResults.textContent = '';
    for (const c of list) {
      const row = el('div', 'pe-cand');
      const main = el('div', 'pe-cand-main');
      const b = el('b');
      const badge = el('span', 'pe-badge', c.provider || '在线');
      b.append(badge, doc.createTextNode(c.name || '未命名'));
      const bits = [c.address || c.city || '', c.hours ? '时间:' + c.hours : ''].filter(Boolean);
      const sm = el('small', '', bits.join(' · ') || `${Number(c.lat).toFixed(4)}, ${Number(c.lon).toFixed(4)}`);
      main.append(b, sm);
      const btns = el('div', 'pe-mgr-btns');
      const useBtn = el('button', 'pe-btn-soft', '采用');
      useBtn.type = 'button';
      useBtn.addEventListener('click', () => applyCandidate(c, { overwrite: false }));
      btns.appendChild(useBtn);
      row.append(main, btns);
      qResults.appendChild(row);
    }
  }

  function applyCandidate(cand, { overwrite = false, fillBody = false } = {}) {
    const r = applyCandidateToDraft(draft, cand, { manualTouched, overwrite });
    draft = r.draft;
    if (fillBody) {
      for (const k of ['highlight', 'note', 'estimatedDuration']) {
        if (cand[k] !== undefined && cand[k] !== null && cand[k] !== '' && (overwrite || !draft[k])) draft[k] = cand[k];
      }
      if (cand.highlight && (overwrite || !draft.highlight)) draft.highlight = cand.highlight;
    }
    applyDraftToInputs();
    if (r.skippedManual.length) {
      showToast('已填入未手改字段；已保留你修改过的：' + r.skippedManual.join('、'));
    }
    dupConfirmed = false;
    checkDuplicatesPreview().catch(() => {});
  }

  linkRow.addEventListener('submit', (e) => { e.preventDefault(); void parseLinkInput(); });

  async function parseLinkInput() {
    const txt = linkInput.value.trim();
    if (!txt) { showToast('请粘贴地图链接或经纬度'); return; }
    linkBtn.disabled = true;
    try {
      const r = await source.resolveLink(txt);
      if (r.kind === 'coords' && r.candidate) {
        const c = r.candidate;
        applyCandidate({ lat: c.lat, lon: c.lon, ...(c.name ? { name: c.name } : {}), ...(c.categoryId ? { categoryId: c.categoryId, type: c.type } : {}), externalRefs: c.externalRefs }, { overwrite: false });
        showToast(c.convertedFrom === 'gcj02' ? '已解析高德坐标并转换为 WGS84 填入' : '已从链接解析坐标填入');
        await tryLoadNearbyAfterCoordFill(c.lat, c.lon);
      } else {
        showToast(r.message || (r.candidate ? '已解析' : '未能解析该链接，可直接粘贴「纬度, 经度」'));
      }
    } finally {
      linkBtn.disabled = false;
    }
  }

  // ---------------- 地图点选（OverlayStack LIFO：Esc/返回关选点提示回表单） ----------------
  function convertFromMap(lat, lon) {
    if (typeof opts.fromMapCoords === 'function') {
      try { const r = opts.fromMapCoords(lat, lon); if (Array.isArray(r) && r.length >= 2) return [r[0], r[1]]; } catch { /* fallback */ }
    }
    return [lat, lon];
  }

  let mapPickHandler = null;
  const pickBanner = el('div', 'pe-pick-banner');
  const pickBannerText = el('span', '', '点击地图放置点位（Esc/返回取消选点）');
  const pickCancelBtn = el('button', 'pe-btn-plain', '取消选点');
  pickCancelBtn.type = 'button';
  pickCancelBtn.setAttribute('data-pe-pick-cancel', '1');
  pickBanner.append(pickBannerText, pickCancelBtn);
  pickCancelBtn.addEventListener('click', (e) => { e.stopPropagation(); stack.close(PICK_OVERLAY_ID, 'cancel'); });

  function startMapPick() {
    if (!opts.map || pickActive) return;
    pickActive = true;
    stack.close(OVERLAY_ID, 'map-pick');
    mapPickHandler = (e) => {
      const lat0 = e.latlng ? e.latlng.lat : (e.containerPoint ? null : null);
      const lng0 = e.latlng ? e.latlng.lng : null;
      if (lat0 === null || lng0 === null) return;
      const [wLat, wLon] = convertFromMap(lat0, lng0);
      fillCoordsFromMap(wLat, wLon);
      stack.close(PICK_OVERLAY_ID, 'picked');
    };
    opts.map.on('click', mapPickHandler);
    stack.open({
      id: PICK_OVERLAY_ID,
      modal: false,
      el: pickBanner,
      onClose: (reason) => {
        const reopen = reason !== 'editor-closed';
        const picked = reason === 'picked';
        stopMapPick(reason, { reopen, fillReverse: picked });
      },
    });
  }

  function stopMapPick(reason, { reopen = true, fillReverse = false } = {}) {
    if (!pickActive) return;
    pickActive = false;
    if (mapPickHandler && opts.map) {
      try { opts.map.off('click', mapPickHandler); } catch { /* ignore */ }
      mapPickHandler = null;
    }
    if (reopen && !disposed) {
      presentSheet();
      applyDraftToInputs();
      if (fillReverse) void tryLoadNearbyAfterCoordFill(Number(draft.lat), Number(draft.lon));
    }
  }

  function fillCoordsFromMap(wLat, wLon) {
    draft.lat = Math.round(wLat * 1e6) / 1e6;
    draft.lon = Math.round(wLon * 1e6) / 1e6;
    manualTouched.delete('lat'); manualTouched.delete('lon');
    // 坐标 confidence 默认 75 待核，不冒充官方核实
    draft.confidence = 75;
    dupConfirmed = false;
    applyDraftToInputs();
    showToast(`已选坐标 ${draft.lat.toFixed(5)}, ${draft.lon.toFixed(5)}（WGS84）`);
  }

  async function tryLoadNearbyAfterCoordFill(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    await loadNearbyCandidates();
    // 若名称为空且用户未手输名称，尝试逆地理给一个建议名称填入（填入前仍为空才填）
    if (!draft.name && !manualTouched.has('name')) {
      try {
        const rev = await source.reverse(lat, lon, { inChina: isInChinaContext() });
        if (rev && rev.name && !draft.name) {
          draft.name = rev.name;
          applyDraftToInputs();
        }
        if (rev && rev.address && !draft.hours) {
          // 地址只作为提示展示在 nearbyStatus，不污染正文
          nearbyStatus.textContent = rev.address.slice(0, 50);
        }
      } catch { /* 逆地理可选失败忽略 */ }
    }
  }

  async function loadNearbyCandidates() {
    syncDraftFromInputs();
    const lat = Number(draft.lat), lon = Number(draft.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) { showToast('请先填写坐标或点地图选点'); return; }
    nearbyBtn.disabled = true;
    nearbyStatus.textContent = '正在查找周边地点…';
    nearbyList.textContent = '';
    try {
      const r = await source.nearby(lat, lon, { inChina: isInChinaContext() });
      const list = r.candidates || [];
      nearbyStatus.textContent = list.length ? `周边 ${list.length} 个候选（点「采用」吸附店名）` : '附近未找到带名字地点，可手输名称';
      for (const c of list.slice(0, 8)) {
        const item = el('div', 'pe-nearby-item');
        const info = el('span', '', '');
        info.appendChild(doc.createTextNode(c.name || ''));
        info.appendChild(el('small', '', `${c.distanceMeters !== undefined && c.distanceMeters !== null ? Math.round(c.distanceMeters) + 'm · ' : ''}${c.type || ''}`));
        const btn = el('button', 'pe-btn-plain', '采用');
        btn.type = 'button';
        btn.addEventListener('click', () => {
          applyCandidate(c, { overwrite: true });
          showToast('已采用「' + (c.name || '') + '」的名称、坐标与分类（仍可继续修改）');
        });
        item.append(info, btn);
        nearbyList.appendChild(item);
      }
    } catch (e) {
      nearbyStatus.textContent = e && e.status === 401 ? '登录后可在线查周边店名，也可直接手填名称保存' : '周边查询暂不可用，可直接手输名称';
    } finally {
      nearbyBtn.disabled = false;
    }
  }

  // ---------------- 去重预检与软确认 ----------------
  async function checkDuplicatesPreview() {
    syncDraftFromInputs();
    const norm = normalizePlaceDraft({ ...draft, id: existingId || undefined }).draft;
    const all = await directory.getAll({ includeCustom: true });
    const cands = findDuplicateCandidates({ ...norm, id: existingId || undefined }, all, { ignoreId: existingId, ignoredPairs });
    dupCandidatesCache = cands;
    renderDupBox(cands);
    return cands;
  }

  function renderDupBox(cands) {
    dupBox.textContent = '';
    if (!cands.length) { dupBox.hidden = true; saveBtn.textContent = '保存'; return; }
    dupBox.hidden = false;
    const headTxt = el('div', '', dupConfirmed ? '已选择继续添加为新点（可重复同名）' : '发现疑似重复点位，请确认是否为同一处：');
    dupBox.appendChild(headTxt);
    for (const d of cands.slice(0, 4)) {
      const row = el('div', 'pe-dup-row');
      const info = el('div', '');
      info.appendChild(el('div', '', `${d.point.name || ''}（${d.point.city || ''}）`));
      const reasonText = d.reason === 'external_id' ? '相同外部平台ID' : (d.reason === 'name_nearby' ? '同名近邻' : '相似名称近邻');
      info.appendChild(el('small', '', `${reasonText}${d.distanceMeters !== null && d.distanceMeters !== undefined ? ' · 距离约 ' + Math.round(d.distanceMeters) + 'm' : ''}`));
      const btns = el('div', 'pe-mgr-btns');
      const openBtn = el('button', 'pe-btn-plain', '查看已有点');
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => {
        const target = d.point;
        stack.close(OVERLAY_ID, 'open-existing');
        if (opts.onOpenDetail) opts.onOpenDetail(target);
      });
      const notSameBtn = el('button', 'pe-btn-plain', '不是同一处');
      notSameBtn.type = 'button';
      notSameBtn.addEventListener('click', () => {
        ignoredPairs.add(mergePairKey(existingId || ('new:' + (draft.name || '')), d.point.id || d.point.name));
        persistIgnores();
        void checkDuplicatesPreview().then((rest) => {
          showToast(rest.length ? '已忽略这一对，仍有其它候选' : '已记住忽略配对，不再提示');
        });
      });
      btns.append(openBtn, notSameBtn);
      row.append(info, btns);
      dupBox.appendChild(row);
    }
    saveBtn.textContent = dupConfirmed ? '仍然添加为新点（确认保存）' : '仍然添加为新点';
  }

  // ---------------- 保存流程 ----------------
  saveBtn.addEventListener('click', () => {
    // 二次点击「仍然添加为新点」即显式确认放行软去重拦截
    if (!dupConfirmed && dupBox && !dupBox.hidden) dupConfirmed = true;
    void attemptSave(false);
  });
  saveAddBtn.addEventListener('click', () => { void attemptSave(true); });

  async function attemptSave(addToToday) {
    if (disposed) return;
    syncDraftFromInputs();
    errBox.hidden = true;
    errBox.textContent = '';

    const id = existingId || createCustomPlaceId();
    const normRes = normalizePlaceDraft({ ...draft, id });
    const normDraft = normRes.draft;
    const v = validatePlaceDraft(normDraft, { requireCoords: true, ignoreId: existingId });
    if (!v.ok) {
      errBox.textContent = formatDraftErrors(v).join('；');
      errBox.hidden = false;
      const firstField = v.errors[0] && v.errors[0].field;
      const inp = firstField && formInputs.get(firstField);
      if (inp && inp.focus) { try { inp.focus(); } catch { /* ignore */ } }
      return;
    }

    // 外部来源值哈希判脏：用户手改过的字段清除 sourceHashes，未手改的外部填入字段保留哈希
    const sourceHashes = { ...(draft.sourceHashes || {}) };
    for (const k of manualTouched) delete sourceHashes[k];
    if (Object.keys(sourceHashes).length) normDraft.sourceHashes = sourceHashes;

    try {
      const all = await directory.getAll({ includeCustom: true });
      const cands = findDuplicateCandidates({ ...normDraft, id }, all, { ignoreId: existingId, ignoredPairs });
      const sig = `${normDraft.name}|${normDraft.lat}|${normDraft.lon}`;
      if (sig !== lastDupSig) { dupConfirmed = false; lastDupSig = sig; }
      if (cands.length && !dupConfirmed) {
        dupConfirmed = false;
        dupCandidatesCache = cands;
        renderDupBox(cands);
        dupBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }

      saveBtn.disabled = true;
      saveAddBtn.disabled = true;
      const store = await openStore();
      const inputRec = { ...normDraft, id, visibility: 'private' };
      if (existingId) {
        const prev = await store.getCustomPlace(existingId);
        if (prev && prev.createdAt) inputRec.createdAt = prev.createdAt;
      }
      const saved = await store.saveCustomPlace(inputRec);
      if (!saved || !saved.ok) {
        errBox.textContent = '保存失败：' + ((saved && saved.error) || '本地存储不可用');
        errBox.hidden = false;
        saveBtn.disabled = false;
        saveAddBtn.disabled = false;
        return;
      }

      const savedRec = saved.record;
      const pointOut = directory.getById ? (await directory.getById(savedRec.id)) || null : null;
      const finalPoint = pointOut || { ...savedRec, isCustomPlace: true };
      // 主动通知一次目录刷新（store.notify 也会触发，双保险下目录 refresh 幂等且地图合并原子）
      if (directory.refresh) directory.refresh({ reason: 'custom-place-saved' });

      let addedOk = false, addMsg = '';
      if (addToToday) {
        const r = await addToTodayTrip(store, savedRec).catch((e) => ({ ok: false, error: (e && e.message) || '行程写入失败' }));
        addedOk = !!(r && r.ok);
        addMsg = r && r.message ? r.message : '';
      }

      closedByUser = true;
      stack.close(OVERLAY_ID, 'saved');
      cleanupInstance();

      if (opts.onSaved) {
        try { opts.onSaved(finalPoint, { addedToToday: addedOk, message: addMsg }); } catch { /* ignore */ }
      } else {
        if (opts.onOpenDetail) { try { opts.onOpenDetail(finalPoint); } catch { /* ignore */ } }
      }
    } catch (e) {
      errBox.textContent = '保存异常：' + ((e && e.message) || '未知错误');
      errBox.hidden = false;
      saveBtn.disabled = false;
      saveAddBtn.disabled = false;
    }
  }

  async function addToTodayTrip(store, rec) {
    const todayStr = dateInZone();
    const trips = await store.listTrips();
    const activeId = await store.getMeta('today.activeTripId').catch(() => null);
    let trip = pickDefaultTodayTrip(trips, activeId, todayStr);
    const placeObj = { id: rec.id, name: rec.name, city: rec.city, estimatedDuration: rec.estimatedDuration };

    if (!trip) {
      const onlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
      const gate = canGenerateNewTrip({ online: onlineNow, loggedIn: !!readUser() });
      if (!gate.allowed) return { ok: false, message: `点位已保存；新建今日行程未执行（${gate.reason || '需联网'}）` };
      let built = createTrip({
        title: `今日行程 ${todayStr}`,
        status: 'planned',
        dateMode: 'fixed',
        startDate: todayStr,
        endDate: todayStr,
        days: [createDay({ index: 1, date: todayStr, city: rec.city || '', note: '' })],
        cities: rec.city ? [rec.city] : [],
        visibility: 'private',
      });
      built = addPlaceToDay(built, placeObj, { dayIndex: 0 });
      const ev = createChangeEvent({ tripId: built.id, kind: 'generate', summary: '新建今日行程并加入自建点' });
      const r = await store.applyExecution({ trip: built, event: ev });
      if (r && r.ok && store.setMeta) await store.setMeta('today.activeTripId', built.id).catch(() => {});
      return r && r.ok ? { ok: true } : { ok: false, message: '点位已保存，今日行程创建失败' };
    }

    const fresh = await store.getTrip(trip.id);
    if (!fresh || !Array.isArray(fresh.days) || !fresh.days.length) return { ok: false, message: '点位已保存，但未找到可写入的行程天' };
    let dayIndex = fresh.days.findIndex((d) => d.date === todayStr);
    if (dayIndex < 0) dayIndex = 0;
    const next = addPlaceToDay(fresh, placeObj, { dayIndex });
    const ev = createChangeEvent({ tripId: fresh.id, kind: 'edit', summary: '加入我的自建点' });
    const r = await store.applyExecution({ trip: next, event: ev });
    return r && r.ok ? { ok: true } : { ok: false, message: '点位已保存，但加入今日行程冲突（请稍后在行程页手动添加）' };
  }

  // ---------------- 我的自建点管理（列表 / 导出 / 删除保护） ----------------
  let mgrRowsCache = [];
  async function renderManageList() {
    renderAll();
    try {
      const store = await openStore();
      mgrRowsCache = await store.listCustomPlaces();
    } catch { mgrRowsCache = []; }
    renderMgrListDom();
  }

  function renderMgrListDom() {
    const q = mgrSearch.value.trim().toLowerCase();
    const rows = mgrRowsCache.filter((r) => !q || `${r.name} ${r.city}`.toLowerCase().includes(q));
    mgrListHost.textContent = '';
    if (!rows.length) {
      mgrListHost.appendChild(el('div', 'pe-sec-sub', q ? '没有匹配的自建点' : '还没有自建点，点上方「+ 新建点位」创建第一个吧'));
      return;
    }
    for (const r of rows) {
      const wrap = el('div', '');
      const row = el('div', 'pe-mgr-row');
      const main = el('div', 'pe-mgr-row-main');
      main.append(el('b', '', r.name || '未命名'));
      main.append(el('small', '', `${r.city || ''} · ${(findCategoryNode(r.categoryId) || {}).label || r.type || ''} · ${Number(r.lat).toFixed(4)},${Number(r.lon).toFixed(4)}`));
      const btns = el('div', 'pe-mgr-btns');
      const editB = el('button', 'pe-btn-soft', '编辑');
      editB.type = 'button';
      editB.addEventListener('click', async () => {
        const st = await openStore();
        const fresh = await st.getCustomPlace(r.id);
        if (!fresh) return;
        draft = customRecordToDraft(fresh);
        existingId = fresh.id;
        currentTitle = '编辑我的点位';
        manualTouched = new Set();
        dupConfirmed = false;
        dupBox.hidden = true;
        errBox.hidden = true;
        mode = 'form';
        renderAll();
        renderFormInputsOnce();
      });
      const viewB = el('button', 'pe-btn-soft', '详情');
      viewB.type = 'button';
      viewB.addEventListener('click', () => {
        const p = { ...r, isCustomPlace: true };
        stack.close(OVERLAY_ID, 'view-detail');
        cleanupInstance();
        if (opts.onOpenDetail) opts.onOpenDetail(p);
      });
      const delB = el('button', 'pe-btn-soft', '删除');
      delB.type = 'button';
      delB.setAttribute('data-pe-del-id', r.id);
      delB.addEventListener('click', () => { void renderDeleteConfirm(wrap, r); });
      btns.append(editB, viewB, delB);
      row.append(main, btns);
      wrap.appendChild(row);
      mgrListHost.appendChild(wrap);
    }
  }
  mgrSearch.addEventListener('input', renderMgrListDom);
  newFromMgrBtn.addEventListener('click', () => { resetToNewDraft(); });
  manageToggleBtn.addEventListener('dblclick', (e) => e.preventDefault());

  function resetToNewDraft() {
    draft = normalizePlaceDraft(opts.defaultCity ? { city: opts.defaultCity } : {}).draft;
    existingId = null;
    currentTitle = '新建我的点位';
    manualTouched = new Set();
    dupConfirmed = false;
    dupBox.hidden = true;
    errBox.hidden = true;
    mode = 'form';
    renderAll();
    renderFormInputsOnce();
  }

  exportKmlBtn.addEventListener('click', async () => {
    const pts = mgrRowsCache.map((r) => ({ ...r }));
    if (!pts.length) { showToast('还没有可导出的自建点'); return; }
    await download('我的自建点位.kml', customPlacesToKml(pts), 'application/vnd.google-earth.kml+xml');
  });
  exportPropBtn.addEventListener('click', async () => {
    if (!mgrRowsCache.length) { showToast('还没有可导出的自建点'); return; }
    const payload = buildPublicProposalPayload(mgrRowsCache);
    await download('公共点位提案.json', JSON.stringify(payload, null, 2) + '\n', 'application/json');
    showToast('已导出公共提案 JSON；在电脑仓库执行 node tools/import-place-proposals.mjs --in 文件路径 即可预检转公共');
  });

  async function renderDeleteConfirm(wrap, rec) {
    // 防重复插入确认块
    if (wrap.querySelector('[data-pe-del-confirm]')) return;
    const store = await openStore();
    let visitsCount = 0, tripsCount = 0;
    try {
      const vs = await store.listVisits();
      visitsCount = vs.filter((v) => v && !v.deletedAt && v.placeId === rec.id).length;
    } catch { /* ignore */ }
    try {
      const ts = await store.listTrips();
      for (const t of ts) {
        if (!t || !Array.isArray(t.days)) continue;
        for (const d of t.days) for (const it of (d.items || [])) if (it && it.refId === rec.id) tripsCount++;
      }
    } catch { /* ignore */ }

    const boxC = el('div', 'pe-confirm');
    boxC.setAttribute('data-pe-del-confirm', '1');
    const msg = el('div', '', `确认删除「${rec.name}」？它被 ${visitsCount} 条打卡记录、${tripsCount} 个行程条目引用。删除后点位不再出现在你的地图和列表；历史行程/打卡名称快照保留；相关照片资产绝不删除，仅解除点位挂接。`);
    const btns = el('div', 'pe-mgr-toolbar');
    btns.style.marginTop = 'var(--sp-2)';
    const okB = el('button', 'pe-btn-primary', '确认删除该点位');
    okB.type = 'button';
    okB.setAttribute('data-pe-del-ok', '1');
    const noB = el('button', 'pe-btn-soft', '取消');
    noB.type = 'button';
    noB.addEventListener('click', () => boxC.remove());
    okB.addEventListener('click', async () => {
      okB.disabled = true;
      try {
        const st = await openStore();
        await st.deleteCustomPlace(rec.id);
        // 照片只解挂不删（尽力而为，登录在线时解除 place_photos 挂接，失败也绝不删照片或回滚点位删除）
        try {
          const ph = await apiFetch(`/api/v1/photos?scope=place&placeId=${encodeURIComponent(rec.id)}&limit=100`, { timeoutMs: 8000 });
          const ids = ((ph && ph.photos) || []).map((p) => p && p.id).filter(Boolean);
          if (ids.length) await apiFetch('/api/v1/photos/batch', { method: 'POST', body: { action: 'unlink-place', placeId: rec.id, ids }, timeoutMs: 10000 });
        } catch { /* 未登录/离线/无照片时静默跳过，照片本身不受影响 */ }
        if (directory.refresh) directory.refresh({ reason: 'custom-place-deleted' });
        showToast('已删除我的点位（照片已保留）');
        await renderManageList();
      } catch (e) {
        okB.disabled = false;
        showToast('删除失败：' + ((e && e.message) || '存储异常'));
      }
    });
    btns.append(okB, noB);
    boxC.append(msg, btns);
    wrap.appendChild(boxC);
  }

  // 初始化启动
  activeEditorClose = cleanupInstance;
  initDraft().then(async () => {
    if (disposed) return;
    renderFormInputsOnce();
    renderAll();
    presentSheet();
    // 异步告知外部源配置状态（静默失败不干扰表单）
    try {
      const st = await source.onlineStatus();
      sourceHint.textContent = st && st.amapConfigured
        ? '在线搜索已就绪：国内优先高德（服务端藏 Key），海外 OpenStreetMap（回车/点按钮才查询）'
        : (st && st.note) || '可地图选点或粘贴坐标建点；在线搜索未配置高德 Key 时走 OpenStreetMap';
    } catch {
      sourceHint.textContent = '离线/未登录时可直接地图选点、粘贴坐标或从本地库参考建点';
    }
  }).catch((e) => {
    showToast('表单初始化失败：' + ((e && e.message) || ''));
  });

  return {
    el: box,
    close: (reason = 'api') => stack.close(OVERLAY_ID, reason),
    refresh: () => { applyDraftToInputs(); },
    getDraft: () => ({ ...draft }),
  };
}
