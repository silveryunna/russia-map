// 可复用「外观与点位小卡」设置面板：地图 HUD 弹窗与账号页共用同一实例逻辑
// 特点：自动即时保存到本机并应用 CSS 变量（游客零上云）；拖动 range 时只原地改属性，不重建 DOM 不丢焦点。
import { THEME_PRESETS, themeFromPreset, defaultTheme, resolveSignalStyle, gridOpacityForTheme } from '../../domain/theme/model.js';
import { SUBLINE_MODES, resolveSubline } from '../../domain/map/callout.js';
import { loadTheme, saveTheme, subscribeTheme, setSublineMode, getClusterSummary, setClusterSummary, subscribePrefs } from './runtime.js';

let seq = 0;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SAMPLE_POINT = {
  name: '分界洲岛 · 观测点',
  type: '海岸景观',
  highlight: '临海栈道尽头平台，日落前四十分钟光线最好',
  tags: ['日落观景', '礁石栈道'],
};

const PIN_COATINGS = [
  { id: 'category', label: '多彩分类信标', hint: '按点位主分类着色，与分类图例一致' },
  { id: 'titanium', label: '深钛黑信标', hint: '低干扰深灰黑针体，不抢地图底色' },
  { id: 'city', label: '按城市色信标', hint: '同城市同色，一眼区分目的地组团' },
];

function readPinCoating() {
  try { return localStorage.getItem('map.pinCoating.v1') || 'category'; } catch { return 'category'; }
}

export function mountThemePanel(host, { onClose = null, showClose = false, doneLabel = '完成' } = {}) {
  if (!host) return { destroy() {} };
  const uid = ++seq;
  let theme = loadTheme();

  host.innerHTML = `
    <div class="ef-tp" role="region" aria-label="外观与点位小卡设置">
      <div class="ef-tp-head">
        <div>
          <div class="ef-tp-over">SURVEY APPEARANCE // 配色与小卡</div>
          <div class="ef-tp-title">外观与点位小卡</div>
          <div class="ef-tp-note">柠檬黄与纯黄随选随换；外观与副行偏好对登录成员自动云端漫游，小卡开关与游客偏好只存本机。</div>
        </div>
        ${showClose ? '<button type="button" class="ef-tp-close" data-role="close" aria-label="关闭外观设置">×</button>' : ''}
      </div>

      <div class="ef-tp-sec-label"><span>配色方案</span><span>选择预设自动复位冷暖滑块</span></div>
      <div class="ef-preset-grid">
        ${THEME_PRESETS.map((p) => `
          <button type="button" class="ef-preset" data-preset="${p.id}" aria-pressed="false">
            <span class="ef-preset-sw ${p.id}"><span>Aa</span><span data-role="mark-${p.id}"></span></span>
            <span class="ef-preset-body">
              <span class="ef-preset-name">${p.label}</span>
              <span class="ef-preset-meta">黑字对比度 ${p.contrast.toFixed(2)}:1</span>
            </span>
          </button>`).join('')}
      </div>

      <div class="ef-tp-sec-label"><span>机械波轮涂装</span><span>地图双鼓轮仪表材质</span></div>
      <div class="ef-preset-grid" role="radiogroup" aria-label="机械波轮涂装">
        <button type="button" class="ef-preset" data-finish="black" role="radio" aria-checked="false">
          <span class="ef-preset-sw obsidian"><span>AN</span><span data-role="finish-mark-black"></span></span>
          <span class="ef-preset-body"><span class="ef-preset-name">曜石黑版</span><span class="ef-preset-meta">黑阳极壳 · 黑窗白刻度</span></span>
        </button>
        <button type="button" class="ef-preset" data-finish="silver" role="radio" aria-checked="false">
          <span class="ef-preset-sw titanium"><span>Ti</span><span data-role="finish-mark-silver"></span></span>
          <span class="ef-preset-body"><span class="ef-preset-name">银灰钛版</span><span class="ef-preset-meta">银铬顶盖 · 银盘黑刻度</span></span>
        </button>
      </div>

      <div class="ef-tp-params">
        <div class="ef-range-row">
          <div class="ef-range-label"><span>信号黄冷暖</span><span data-role="val-warmth"></span></div>
          <input type="range" min="0" max="100" step="1" data-param="yellowWarmth" aria-label="信号黄冷暖（左柠檬右纯黄）">
        </div>
        <div class="ef-range-row">
          <div class="ef-range-label"><span>纸灰冷暖</span><span data-role="val-paper"></span></div>
          <input type="range" min="0" max="100" step="1" data-param="paperTone" aria-label="纸灰冷暖（左暖纸右冷灰）">
        </div>
        <div class="ef-range-row" style="margin-bottom:0">
          <div class="ef-range-label"><span>预览网格底纹</span><span data-role="val-grid"></span></div>
          <input type="range" min="0" max="100" step="1" data-param="gridStrength" aria-label="预览网格底纹强度">
        </div>
        <button type="button" class="ef-switch-row" role="switch" data-role="card-top" aria-checked="true">
          <span><span class="ef-switch-title">卡片顶部黄横带</span><span class="ef-switch-hint">关闭后改为浅灰横带，主行动按钮仍用信号黄</span></span>
          <span class="ef-switch-pill" data-role="card-top-pill">开启</span>
        </button>
        <button type="button" class="ef-switch-row" role="switch" data-role="cluster-summary" aria-checked="true">
          <span><span class="ef-switch-title">低缩放显示聚合摘要卡</span><span class="ef-switch-hint">全球视角点开开关也能看到城市/分组摘要，放大自动切换单点小卡</span></span>
          <span class="ef-switch-pill" data-role="cluster-pill">开启</span>
        </button>
      </div>

      <div class="ef-tp-sec-label"><span>信标配色</span><span>只存本机，刷新后保持</span></div>
      <div class="ef-mode-list" role="radiogroup" aria-label="信标配色">
        ${PIN_COATINGS.map((c) => `
          <button type="button" class="ef-mode-btn" role="radio" data-pin-coat="${c.id}" aria-checked="false">
            <span class="ef-mode-name">${esc(c.label)}</span>
            <span class="ef-mode-hint">${esc(c.hint)}</span>
          </button>`).join('')}
      </div>

      <div class="ef-tp-sec-label"><span>点位小卡副行内容</span><span>无评分不硬凑假星</span></div>
      <div class="ef-mode-list" role="radiogroup" aria-label="点位小卡副行内容模式">
        ${SUBLINE_MODES.map((m) => `
          <button type="button" class="ef-mode-btn" role="radio" data-mode="${m.id}" aria-checked="false">
            <span class="ef-mode-name">${esc(m.label)}</span>
            <span class="ef-mode-hint">${esc(m.hint)}</span>
          </button>`).join('')}
      </div>

      <div class="ef-tp-preview">
        <svg class="ef-tp-grid" aria-hidden="true">
          <defs><pattern id="ef-grid-${uid}" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M20 0H0V20" fill="none" stroke="var(--ef-grid-ink)" stroke-width="1"/></pattern></defs>
          <rect width="100%" height="100%" fill="url(#ef-grid-${uid})" data-role="grid-rect"/>
        </svg>
        <div class="ef-tp-sample-wrap">
          <div class="ef-tp-sample">
            <span class="ef-mc-ic"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" style="fill:var(--ef-signal);stroke:var(--ef-signal-ink)" stroke-width="2"/></svg></span>
            <span class="ef-mc-txt"><span class="ef-mc-title">${esc(SAMPLE_POINT.name)}</span><span class="ef-mc-sub" data-role="sample-sub"></span></span>
          </div>
          <div class="ef-tp-actions"><div class="ef-tp-act-g">查看档案</div><div class="ef-tp-act-y">导航前往 →</div></div>
        </div>
      </div>

      <div class="ef-tp-foot">
        ${onClose ? `<button type="button" class="ef-tp-btn" data-role="reset">恢复默认</button><button type="button" class="ef-tp-btn is-primary" data-role="done">${esc(doneLabel)}</button>` : '<span class="ef-tp-saved">所有改动已实时保存到本机</span><button type="button" class="ef-tp-btn" data-role="reset">恢复默认</button>'}
      </div>
    </div>`;

  const $ = (sel) => host.querySelector(sel);
  const $$ = (sel) => Array.from(host.querySelectorAll(sel));

  function syncView() {
    theme = loadTheme();
    $$('.ef-preset').forEach((b) => {
      const active = theme.preset === b.dataset.preset;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    $('[data-role="mark-lemon"]').textContent = theme.preset === 'lemon' ? '当前' : '';
    $('[data-role="mark-pure"]').textContent = theme.preset === 'pure' ? '当前' : '';
    const fin = theme.dialFinish === 'silver' ? 'silver' : 'black';
    $$('[data-finish]').forEach((b) => { const on = b.dataset.finish === fin; b.classList.toggle('is-active', on); b.setAttribute('aria-checked', String(on)); });
    $('[data-role="finish-mark-black"]').textContent = fin === 'black' ? '当前' : '';
    $('[data-role="finish-mark-silver"]').textContent = fin === 'silver' ? '当前' : '';
    for (const input of $$('input[data-param]')) {
      const key = input.dataset.param;
      input.value = String(theme.params[key]);
    }
    $('[data-role="val-warmth"]').textContent = theme.params.yellowWarmth === 0 ? '柠檬端' : theme.params.yellowWarmth === 100 ? '纯黄端' : `冷暖 ${theme.params.yellowWarmth}`;
    $('[data-role="val-paper"]').textContent = `暖冷 ${theme.params.paperTone}`;
    $('[data-role="val-grid"]').textContent = `${theme.params.gridStrength}%`;
    const sw = $('[data-role="card-top"]');
    sw.setAttribute('aria-checked', String(theme.params.cardTopBand));
    $('[data-role="card-top-pill"]').textContent = theme.params.cardTopBand ? '开启' : '关闭';
    const cs = getClusterSummary();
    $('[data-role="cluster-summary"]').setAttribute('aria-checked', String(cs));
    $('[data-role="cluster-pill"]').textContent = cs ? '开启' : '关闭';
    const coat = readPinCoating();
    for (const b of $$('[data-pin-coat]')) {
      const on = coat === b.dataset.pinCoat;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    }
    for (const b of $$('[data-mode]')) {
      const on = theme.sublineMode === b.dataset.mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    }
    $('[data-role="grid-rect"]').style.opacity = String(gridOpacityForTheme(theme));
    // 关键词/短句模式展示纯关键词示例，直观看见「无评分不凑分」；其余模式展示评分混排
    const sampleRating = theme.sublineMode === 'tags' ? null : 4.8;
    const sig = resolveSignalStyle(theme);
    $('[data-role="sample-sub"]').textContent = resolveSubline(SAMPLE_POINT, theme.sublineMode, { rating: sampleRating, distanceMeters: 1800, categoryLabel: '海岸景观' });
    $('[data-role="val-warmth"]').title = `当前信号色黑字对比度 ${sig.contrast.toFixed(2)}:1`;
  }

  const onClick = (e) => {
    const presetBtn = e.target.closest('[data-preset]');
    if (presetBtn) { theme = saveTheme(themeFromPreset(presetBtn.dataset.preset)); return; }
    const finBtn = e.target.closest('[data-finish]');
    if (finBtn) { theme = saveTheme({ ...theme, dialFinish: finBtn.dataset.finish }); return; }
    const swBtn = e.target.closest('[data-role="card-top"]');
    if (swBtn) { theme = saveTheme({ ...theme, params: { ...theme.params, cardTopBand: !theme.params.cardTopBand } }); return; }
    const coatBtn = e.target.closest('[data-pin-coat]');
    if (coatBtn) {
      try { localStorage.setItem('map.pinCoating.v1', coatBtn.dataset.pinCoat); } catch { /* ignore */ }
      try { window.dispatchEvent(new CustomEvent('niuma-pin-coating-change', { detail: { mode: coatBtn.dataset.pinCoat } })); } catch { /* ignore */ }
      syncView();
      return;
    }
    const modeBtn = e.target.closest('[data-mode]');
    if (modeBtn) { setSublineMode(modeBtn.dataset.mode); return; }
    const csBtn = e.target.closest('[data-role="cluster-summary"]');
    if (csBtn) { setClusterSummary(!getClusterSummary()); return; }
    const roleEl = e.target.closest('[data-role]');
    if (!roleEl) return;
    if (roleEl.dataset.role === 'reset') theme = saveTheme(defaultTheme());
    else if (roleEl.dataset.role === 'close' || roleEl.dataset.role === 'done') { if (onClose) onClose(); }
  };

  const onInput = (e) => {
    const input = e.target.closest('input[data-param]');
    if (!input) return;
    const key = input.dataset.param;
    theme = saveTheme({ ...theme, preset: 'custom', params: { ...theme.params, [key]: Number(input.value) } });
  };

  host.addEventListener('click', onClick);
  host.addEventListener('input', onInput);
  const unsub = subscribeTheme(() => syncView());
  const unsubPrefs = subscribePrefs(() => syncView());
  syncView();

  return {
    destroy() {
      host.removeEventListener('click', onClick);
      host.removeEventListener('input', onInput);
      unsub();
      unsubPrefs();
      host.innerHTML = '';
    },
  };
}
