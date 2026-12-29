// 全站统一导航条（Phase 2 页面收敛到 8 个 HTML：index/map/plan/today/list/notes/album/account）
// - 普通页：插到 .page-nav 之后（没有则插到 body 顶部），当前页高亮（aria-current="page"）；
// - 地图页（sidebar 模式）：渲染在地图侧栏 .sb-header 内紧凑一行，不挤压地图高度与控件。
const ITEMS = [
  ['./map.html', '地图'],
  ['./plan.html', '行程'],
  ['./today.html', '今日'],
  ['./list.html', '清单'],
  ['./notes.html', '笔记与心得'],
  ['./album.html', '相册'],
  ['./account.html', '我的'],
];

import './ui/mc-shell.css';
import { installCrossPageShellNav } from './ui/shell-nav.js';
import { readToken } from './auth-session.js';

export function installAppNav({ doc = globalThis.document, variant = 'auto' } = {}) {
  if (!doc || !doc.body) return null;
  // 非地图页移动端统一 5 槽底栏（内部自判 map/index 跳过、宽屏零挂载）
  installCrossPageShellNav({ doc, isMember: !!readToken() });
  if (doc.getElementById('app-nav-bar') || doc.getElementById('app-nav-sidebar')) return null;

  const file = (globalThis.location?.pathname || '').split('/').pop() || 'index.html';
  const isSidebar = variant === 'sidebar' || (!variant || variant === 'auto') && file === 'map.html';
  if (file === 'index.html') return null; // 首页有自己的入口卡网格，不重复加顶条

  const nav = doc.createElement('nav');
  nav.className = isSidebar ? 'app-nav-sidebar' : 'app-nav-bar';
  nav.id = isSidebar ? 'app-nav-sidebar' : 'app-nav-bar';
  nav.setAttribute('aria-label', '全站导航');
  nav.innerHTML = ITEMS.map(([href, label]) => {
    const target = href.replace(/^\.\//, '');
    const on = target === file;
    return `<a href="${href}" class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}>${label}</a>`;
  }).join('');

  if (isSidebar) {
    const host = doc.querySelector('.sb-header') || doc.getElementById('sidebar');
    if (host) host.appendChild(nav);
    else doc.body.insertAdjacentElement('afterbegin', nav);
  } else {
    const prev = doc.querySelector('.page-nav');
    if (prev && prev.parentElement === doc.body) prev.insertAdjacentElement('afterend', nav);
    else doc.body.insertAdjacentElement('afterbegin', nav);
  }
  return nav;
}
