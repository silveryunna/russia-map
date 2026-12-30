// 共享线性 SVG 图标（纯字符串函数，零色值字面量：统一 currentColor 继承外层颜色，零 emoji）
const ICONS = {
  menu: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/>',
  x: '<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><line x1="16" y1="16" x2="21" y2="21"/>',
  funnel: '<path d="M4 5h16l-6 7v5l-4 2v-7z"/>',
  card: '<rect x="4" y="5" width="16" height="14"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="13" y2="14"/>',
  map: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>',
  grid: '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="M16 8l-2.5 5.5L8 16l2.5-5.5z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  lock: '<rect x="5" y="11" width="14" height="10"/><path d="M8 11V7a4 4 0 018 0v4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 5a3.5 3.5 0 010 6M17 14.5c2.6.7 4.5 2.5 4.5 5.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><line x1="3" y1="12" x2="21" y2="12"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
  chevR: '<polyline points="9 5 16 12 9 19"/>',
  chevL: '<polyline points="15 5 8 12 15 19"/>',
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v11h14V10"/><path d="M10 21v-6h4v6"/>',
  download: '<path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M4 20h16"/>',
  route: '<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 000-6H9a3 3 0 010-6h6.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="8" y1="3" x2="8" y2="7"/><line x1="16" y1="3" x2="16" y2="7"/>',
  palette: '<circle cx="12" cy="12" r="9"/><circle cx="8.5" cy="10" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="15.5" cy="10" r="1"/><path d="M12 21c-1 0-1.5-1-1-2s2-1.5 3-1.5 2.5-.5 2.5-2.5"/>',
  db: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  pin: '<path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/><line x1="13" y1="7" x2="17" y2="11"/>',
  photo: '<rect x="3" y="4" width="18" height="16"/><circle cx="9" cy="10" r="2"/><path d="M3 18l6-5 4 3 4-4 4 4"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v5h4"/><line x1="9" y1="12" x2="16" y2="12"/><line x1="9" y1="16" x2="14" y2="16"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16"/><line x1="9" y1="4" x2="9" y2="20"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
};

export function iconSvg(name, cls = 'ui-ic') {
  const body = ICONS[name] || ICONS.card;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${body}</svg>`;
}

// 可见性三态图标按钮（本人可点切换时用 visToggleAttr 传属性名；只读展示不传）
export function visibilityBadgeHtml(vis, { interactiveAttr = '', tipExtra = '' } = {}) {
  const v = ['private', 'team', 'public'].includes(vis) ? vis : 'private';
  const ic = v === 'public' ? 'globe' : (v === 'team' ? 'users' : 'lock');
  const label = v === 'public' ? '公开（任何人可见）' : (v === 'team' ? '团队（仅登录团员可见）' : '私有（仅本人可见）');
  const attr = interactiveAttr ? `${interactiveAttr}="${v}"` : 'data-vis-static="1"';
  return `<button type="button" class="vis-badge is-${v}" ${attr} title="${label}${tipExtra}" aria-label="${label}">${iconSvg(ic, 'vis-badge-ic')}</button>`;
}
