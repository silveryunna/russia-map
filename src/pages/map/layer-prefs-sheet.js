// 「图层与聚合」设置面板（工具舱一级入口 + 共享 OverlayStack LIFO 管理）
// 即时预览、纯本机持久化；range 与按钮只做原地状态同步（syncUi），不重建 DOM 不丢焦点。
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { MAP_LAYER_SPECS } from '../../domain/map/layer-registry.js';

const PANEL_ID = 'map-layer-prefs-sheet';

export function openLayerPrefsSheet({
  overlayStack = null, getParams, setParams, resetParams,
  getLayerPrefs, setLayerEnabled, getMiniCards, setMiniCards, getLiveSummary,
} = {}) {
  const stack = overlayStack || getAppOverlayStack(document);
  if (stack.isOpen(PANEL_ID)) stack.close(PANEL_ID, 'replace');

  const el = document.createElement('div');
  el.className = 'slp-root ov-panel-root';
  el.setAttribute('data-testid', 'layer-prefs-sheet');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', '图层与聚合设置');

  const state = () => getParams();
  const lp = () => getLayerPrefs();

  const switchButton = (attr, title, sub, group = 'param') => `
    <div class="slp-row">
      <div class="slp-row-txt"><b>${title}</b><small>${sub}</small></div>
      <button type="button" class="slp-switch" ${attr} data-group="${group}" aria-pressed="false">关闭</button>
    </div>`;

  const sliderRow = (key, title, min, max, unit) => `
    <div class="slp-slider-row" data-slider-wrap="${key}">
      <div class="slp-slider-top"><span>${title}</span><span data-slider-val="${key}"></span></div>
      <input type="range" min="${min}" max="${max}" step="1" data-slider="${key}" aria-label="${title}"><span hidden>${unit}</span>
    </div>`;

  const segRow = (key, title, opts) => `
    <div class="slp-slider-row" data-seg-wrap="${key}">
      <div class="slp-slider-top"><span>${title}</span></div>
      <div class="slp-seg">${opts.map((o) => `<button type="button" data-seg-key="${key}" data-seg-val="${o.v}">${o.t}</button>`).join('')}</div>
    </div>`;

  el.innerHTML = `
    <div class="slp-head"><b>图层与聚合</b><button type="button" class="sc-close-btn" data-slp-close aria-label="关闭">×</button></div>
    <div class="slp-live" data-slp-live></div>
    <div class="slp-body">
      <div class="slp-sec-title">图层独立开关（只存本机）</div>
      ${MAP_LAYER_SPECS.map((s) => switchButton(`data-layer-key="${s.key}"`, s.title, s.sub, 'layer')).join('')}
      ${switchButton('data-mini-cards-sw="1"', '点位简要小卡', '点位旁的名称与副行小卡片；开关只存本机', 'mini')}
      <div class="slp-note">标准国界与南海十段线矫正线在外国 OSM 底图上按合规策略自动绘制，不在开关列表内。</div>

      <div class="slp-sec-title">聚合开关与参数（即时预览）</div>
      ${switchButton('data-param-bool="enabled"', '点位聚合总开关', '关闭后所有点位直接显示单针（Noop 模式）')}
      ${sliderRow('radius', '聚合半径', 10, 120, 'px')}
      ${sliderRow('maxZoom', '聚合截止级别', 8, 16, '级')}
      ${sliderRow('minPoints', '成簇最少点数', 2, 6, '个')}
      ${segRow('anchorMode', '簇锚点位置', [{ v: 'representative', t: '代表真实点位（不漂海）' }, { v: 'centroid', t: '几何重心' }])}
      ${segRow('groupIsolation', '聚合分组范围', [{ v: 'none', t: '跨区域自然聚合' }, { v: 'country', t: '按国家隔离聚合' }])}
      ${segRow('lowZoomMode', '全国/低缩放形态', [{ v: 'clusters', t: '普通聚合球' }, { v: 'city', t: '城市汇总球（5级以下）' }])}
      ${segRow('clusterClickMode', '点击聚合球行为', [{ v: 'auto', t: '智能：放大或列表' }, { v: 'zoom', t: '总是放大' }, { v: 'list', t: '总是弹列表' }])}
      ${switchButton('data-param-bool="showClusterCards"', '小卡附加：簇摘要文字卡', '开启简要小卡时，是否额外给聚合簇显示文字摘要卡')}
      ${switchButton('data-param-bool="autoBasemapOnPan"', '平移越境自动切底图', '拖动地图越过中国国境时自动切换中国/世界底图并补偿投影')}
    </div>
    <div class="slp-foot">
      <button type="button" class="slp-reset" data-slp-reset>恢复默认参数</button>
      <button type="button" class="slp-done" data-slp-done>完成</button>
    </div>`;

  const unitFor = { radius: ' px', maxZoom: ' 级', minPoints: ' 个' };

  function setSwitch(btn, on) {
    if (!btn) return;
    btn.classList.toggle('is-on', !!on);
    btn.textContent = on ? '开启' : '关闭';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function syncUi() {
    const p = state();
    const prefs = lp();

    el.querySelectorAll('[data-layer-key]').forEach((b) => {
      const k = b.dataset.layerKey;
      setSwitch(b, prefs[k] !== false);
    });
    setSwitch(el.querySelector('[data-mini-cards-sw]'), getMiniCards());

    el.querySelectorAll('[data-param-bool]').forEach((b) => {
      setSwitch(b, !!p[b.dataset.paramBool]);
    });
    for (const key of ['radius', 'maxZoom', 'minPoints']) {
      const inp = el.querySelector(`[data-slider="${key}"]`);
      const val = el.querySelector(`[data-slider-val="${key}"]`);
      if (inp && Number(inp.value) !== Number(p[key])) inp.value = String(p[key]);
      if (val) val.textContent = String(p[key]) + (unitFor[key] || '');
    }
    el.querySelectorAll('[data-seg-key]').forEach((b) => {
      b.classList.toggle('is-on', p[b.dataset.segKey] === b.dataset.segVal);
    });
    const live = el.querySelector('[data-slp-live]');
    if (live && typeof getLiveSummary === 'function') live.textContent = getLiveSummary();
  }

  el.querySelectorAll('[data-layer-key]').forEach((b) => {
    b.addEventListener('click', () => {
      const k = b.dataset.layerKey;
      const prefs = lp();
      setLayerEnabled(k, prefs[k] === false);
      syncUi();
    });
  });
  el.querySelector('[data-mini-cards-sw]').addEventListener('click', () => {
    setMiniCards(!getMiniCards());
    syncUi();
  });
  el.querySelectorAll('[data-param-bool]').forEach((b) => {
    b.addEventListener('click', () => {
      const k = b.dataset.paramBool;
      setParams({ [k]: !state()[k] });
      syncUi();
    });
  });
  for (const key of ['radius', 'maxZoom', 'minPoints']) {
    const inp = el.querySelector(`[data-slider="${key}"]`);
    inp.addEventListener('input', () => {
      const v = Number(inp.value);
      const val = el.querySelector(`[data-slider-val="${key}"]`);
      if (val) val.textContent = inp.value + (unitFor[key] || '');
      setParams({ [key]: v });
      syncUi();
    });
  }
  el.querySelectorAll('[data-seg-key]').forEach((b) => {
    b.addEventListener('click', () => {
      setParams({ [b.dataset.segKey]: b.dataset.segVal });
      syncUi();
    });
  });
  el.querySelector('[data-slp-close]').addEventListener('click', () => stack.close(PANEL_ID, 'x'));
  el.querySelector('[data-slp-done]').addEventListener('click', () => stack.close(PANEL_ID, 'done'));
  el.querySelector('[data-slp-reset]').addEventListener('click', () => { resetParams(); syncUi(); });

  stack.open({ id: PANEL_ID, modal: true, el });
  syncUi();
  return { close: (reason = 'api') => stack.close(PANEL_ID, reason), syncUi };
}
