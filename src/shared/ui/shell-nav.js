// 方案 A 统一 5 槽 ShellNav：地图页为纯图标紧凑悬浮胶囊；非地图移动页为常规文字底栏。
// 只做导航与展开工具栈触发，通过回调/location 跳转真实路由，不持有业务状态。
import { getAppOverlayStack, installAppBackHandlers } from './back-manager.js';
import { openExpandDock } from './expand-dock.js';
import { navigatePage } from './page-transition.js';

const TAB_ICONS = {
  map: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>',
  feed: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  plan: '<circle cx="12" cy="12" r="9"/><path d="M16 8l-2.5 5.5L8 16l2.5-5.5z"/>',
  me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
};
export const SHELL_ROUTES = { map: './map.html', feed: './list.html', plan: './today.html', me: './account.html' };

export function shellKeyForFile(file) {
  const f = String(file || '').split('?')[0].split('/').pop();
  if (f === 'map.html') return 'map';
  if (f === 'list.html') return 'feed';
  if (f === 'today.html' || f === 'plan.html') return 'plan';
  if (f === 'account.html') return 'me';
  return '';
}

function svgIcon(k) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TAB_ICONS[k]}</svg>`;
}

export function createMapCapsuleDock({ doc = document, onTab, onToggleFan }) {
  const nav = doc.createElement('nav');
  nav.className = 'mc-cap-dock';
  nav.setAttribute('aria-label', '地图主导航');
  nav.setAttribute('data-testid', 'map-capsule-dock');
  const btn = (k, label) => `<button type="button" data-shell-tab="${k}" aria-label="${label}"><span class="mc-cap-ic-bg" style="display:none"></span>${svgIcon(k)}</button>`;
  nav.innerHTML = `${btn('map', '地图')}${btn('feed', '点位')}
    <button type="button" data-shell-fan="1" aria-label="展开工具栏" aria-expanded="false"><span class="mc-cap-plus"><i>+</i></span></button>
    ${btn('plan', '行程')}${btn('me', '我的')}`;
  nav.querySelector('[data-shell-tab="map"]').classList.add('is-active');
  nav.querySelector('[data-shell-tab="map"] .mc-cap-ic-bg').style.display = '';
  const syncPlus = (open) => {
    const plus = nav.querySelector('.mc-cap-plus');
    plus.classList.toggle('is-open', open);
    nav.querySelector('[data-shell-fan]').setAttribute('aria-expanded', String(open));
  };
  nav.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-shell-tab]');
    if (tab) { if (onTab) onTab(tab.dataset.shellTab); return; }
    if (e.target.closest('[data-shell-fan]')) { if (onToggleFan) onToggleFan(); }
  });
  return { el: nav, setFanOpen: syncPlus };
}

// 非地图移动页（list/today/plan/account 等）挂常规 5 槽底栏与统一展开栈；桌面端零渲染。
export function installCrossPageShellNav({ doc = document, win = window, isMember = false, onFanAction = null } = {}) {
  if (!doc || !doc.body || !win) return null;
  const file = (win.location.pathname || '').split('/').pop() || 'index.html';
  if (file === 'map.html' || file === 'index.html' || file === '') return null;
  if (doc.querySelector('.mc-shell-dock')) return null;

  const key = shellKeyForFile(file);
  const stack = getAppOverlayStack(doc);
  installAppBackHandlers({ doc }); // 幂等：同页只绑一次全局监听
  const nav = doc.createElement('nav');
  nav.className = 'mc-shell-dock';
  nav.setAttribute('aria-label', '移动端主导航');
  const btn = (k, label) => `<button type="button" class="${key === k ? 'is-active' : ''}" data-nav-tab="${k}" aria-label="${label}"><span class="mc-cap-ic-bg"${key === k ? '' : ' style="display:none"'}></span>${svgIcon(k)}<span class="mc-shell-label">${label}</span></button>`;
  nav.innerHTML = `${btn('map', '地图')}${btn('feed', '点位')}
    <button type="button" data-nav-fan="1" aria-label="展开工具栏"><span class="mc-shell-plus"><i>+</i></span></button>
    ${btn('plan', '行程')}${btn('me', '我的')}`;

  let fanOpen = false;
  const syncPlus = () => {
    nav.querySelector('.mc-shell-plus').classList.toggle('is-open', fanOpen);
  };
  const toggleFan = () => {
    if (fanOpen) { stack.close('mc-fan', 'toggle'); return; }
    fanOpen = true; syncPlus();
    openExpandDock({
      stack, doc, isMember, capsule: false,
      onClose: () => { fanOpen = false; syncPlus(); },
      onAction: (id) => {
        if (onFanAction) { onFanAction(id); return; }
        const go = (href) => { navigatePage(href, { doc, win }); };
        if (id === 'note') go('./notes.html');
        else if (id === 'checkin') go('./map.html');
        else if (id === 'gpx') go('./map.html?tool=gpx');
        else if (id === 'photo') go(isMember ? './album.html' : './map.html');
      },
    });
  };
  nav.addEventListener('click', (e) => {
    const t = e.target.closest('[data-nav-tab]');
    if (t) { navigatePage(SHELL_ROUTES[t.dataset.navTab], { doc, win }); return; }
    if (e.target.closest('[data-nav-fan]')) toggleFan();
  });

  const syncViewport = () => {
    const narrow = win.innerWidth < 768;
    if (narrow && !nav.isConnected) { doc.body.appendChild(nav); doc.body.classList.add('mc-has-bottom-nav'); }
    else if (!narrow && nav.isConnected) { stack.closeAll('viewport'); nav.remove(); doc.body.classList.remove('mc-has-bottom-nav'); }
  };
  win.addEventListener('resize', syncViewport);
  syncViewport();
  return { el: nav, stack, destroy() { win.removeEventListener('resize', syncViewport); stack.close('mc-fan', 'destroy'); nav.remove(); doc.body.classList.remove('mc-has-bottom-nav'); } };
}

// 地图胶囊底栏 Tab 跳转统一入口（带纯色过场，消灭跨文档像素叠影）
export function navigateMapShellTab(k, { doc = document, win = window } = {}) {
  const target = SHELL_ROUTES[k];
  if (!target) return;
  navigatePage(target, { doc, win });
}
