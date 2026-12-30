// 端无关「双机械波轮」面板模块（手机 Lens 薄轨与桌面网页版弹层共用同一份鼓面模板与渲染/手势实例）
import { ALL_CITY, reduceLensFilter, countriesFromPoints, citiesFromPoints } from '../../../domain/map/lens-filter.js';
import { setDialFinish } from '../../../shared/prefs/service.js';
import { createDrumView } from './drum-view.js';

export const LENS_DECK_INNER_HTML = `
  <div class="mc-bridge" aria-hidden="true"><i class="pin"></i><i class="pin"></i></div>
  <div class="mc-deck" data-testid="lens-deck">
    <div class="mc-deck-plate">
      <span><span class="mc-plate-b">LENS·M2</span><span class="mc-scope">仅地图</span></span>
      <span class="mc-plate-r">
        <button type="button" class="mc-finish-sw" data-mc-finish aria-label="切换鼓面涂装" title="切换曜石黑/银灰钛涂装"></button>
        <button type="button" class="mc-plate-btn mc-plate-reset" data-mc-reset>重置</button>
        <button type="button" class="mc-plate-btn" data-mc-more>更多筛选</button>
      </span>
    </div>
    <div class="mc-bays">
      ${['country', 'city'].map((kind) => `
        <div class="mc-drum ${kind}">
          <div class="mc-dm-top"><span>${kind === 'country' ? '国家' : '城市'}</span><span class="mc-dm-cnt"><i></i><b data-dm-val>—</b></span></div>
          <div class="mc-dm-win" data-dm-win="${kind}">
            <div class="mc-frame"></div><div class="mc-pin"></div>
          </div>
          <div class="mc-ruler">${'<i></i>'.repeat(24)}</div>
        </div>${kind === 'country' ? '<div class="mc-bay-bridge"><i class="rib"></i><i class="rib"></i><i class="rib"></i><span class="mc-rivet top"></span><span class="mc-rivet bot"></span></div>' : ''}`).join('')}
    </div>
  </div>`;

export function currentDialFinishIsSilver(doc) {
  return doc.documentElement.dataset.dialFinish === 'silver';
}

export function syncFinishSwOnWrap(wrap, doc) {
  const btn = wrap && wrap.querySelector('[data-mc-finish]');
  if (!btn) return;
  const silver = currentDialFinishIsSilver(doc);
  btn.style.color = silver ? 'var(--mc-silver-bezel)' : 'var(--ef-signal)';
  btn.innerHTML = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="currentColor" stroke="var(--mc-black-rim)" stroke-width="1.5"/></svg>`;
  btn.title = silver ? '当前涂装：银灰钛（点击切曜石黑）' : '当前涂装：曜石黑（点击切银灰钛）';
}

/**
 * 创建波轮渲染实例（供 mobile-shell 与 desktop 弹层共用）
 */
export function createLensPanelController({ doc, win, getLensWrap, getLensState, points, onCommit, onMore, onResetToast }) {
  const countryItems = () => countriesFromPoints(points || []);
  const cityItems = () => [ALL_CITY, ...citiesFromPoints(points || [], getLensState().country)];

  const drums = createDrumView({
    doc, win, getLensWrap, getLensState, countryItems, cityItems,
    onCommit: (next, o) => onCommit(next, o || { fit: false }),
  });

  function bindCommon({ withMore = true } = {}) {
    const wrap = getLensWrap();
    if (!wrap) return;
    const finishBtn = wrap.querySelector('[data-mc-finish]');
    if (finishBtn) finishBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = currentDialFinishIsSilver(doc) ? 'silver' : 'black';
      setDialFinish(cur === 'silver' ? 'black' : 'silver');
      syncFinishSwOnWrap(wrap, doc);
    });
    syncFinishSwOnWrap(wrap, doc);
    const resetBtn = wrap.querySelector('[data-mc-reset]');
    if (resetBtn) resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onCommit(reduceLensFilter(getLensState(), { type: 'reset' }), { fit: true, isReset: true });
      if (onResetToast) onResetToast();
    });
    const moreBtn = wrap.querySelector('[data-mc-more]');
    if (moreBtn) {
      moreBtn.hidden = !withMore || !onMore;
      if (withMore && onMore) moreBtn.addEventListener('click', (e) => { e.stopPropagation(); onMore(); });
    }
    drums.bindDrumGestures(wrap);
  }

  return {
    renderDrums: () => drums.renderDrums(),
    bindCommon,
    resetCellCache: () => drums.resetCells(),
  };
}
