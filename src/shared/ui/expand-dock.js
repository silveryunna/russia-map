// 中央「展开式工具栏」：无文字 [+] 上方弹出 4 枚白底胶囊，浅毛玻璃背景；注册进 OverlayStack 走 LIFO 返回。
// 本模块提供纯权限元数据与 DOM 渲染，动作经 onAction(id) 回调注入，不硬编码业务存储。
const ICONS = {
  pin: '<path d="M12 21s7-6 7-11.5A7 7 0 0 0 5 9.5C5 15 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.4"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="14" y2="16"/>',
  act: '<polyline points="3,12 8,12 11,5 14,19 17,12 21,12"/>',
  cam: '<rect x="3" y="7" width="18" height="13"/><circle cx="12" cy="13" r="4"/><path d="M8 7l1.5-3h5L16 7"/>',
};

export const FAN_ITEMS = [
  { id: 'checkin', icon: 'pin', title: '标记打卡', sub: '游客本机 · 成员上云' },
  { id: 'note', icon: 'file', title: '写心得笔记', sub: '成员发布 · 游客草稿' },
  { id: 'gpx', icon: 'act', title: 'GPX 与跑步', sub: '导入 / 记录 / 日历', hl: true },
  { id: 'photo', icon: 'cam', title: '上传照片', sub: '成员相册 · 成员可用' },
];

export function resolveFanItemMeta(id, { isMember = false } = {}) {
  const base = FAN_ITEMS.find((x) => x.id === id);
  if (!base) return null;
  if (id === 'photo' && !isMember) return { ...base, hintOnly: true };
  return { ...base, hintOnly: false };
}

export function openExpandDock({ stack, doc = document, isMember = false, onAction, onClose, capsule = false }) {
  const el = doc.createElement('div');
  el.className = 'mc-fan-root';
  el.innerHTML = `<div class="mc-fan-stack ${capsule ? 'is-capsule' : ''}" role="dialog" aria-label="快捷工具栏" data-testid="mc-fan-stack">
    ${FAN_ITEMS.map((it) => {
      const meta = resolveFanItemMeta(it.id, { isMember });
      return `<button type="button" class="mc-fan-pill ${it.hl ? 'is-hl' : ''}" data-fan-id="${it.id}">
        <span class="mc-fan-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[it.icon]}</svg></span>
        <span><span class="mc-fan-txt">${meta.title}</span><span class="mc-fan-sub">${meta.sub}</span></span>
      </button>`;
    }).join('')}
    <div class="mc-fan-arrow"></div>
  </div>`;
  let closed = false;
  const handle = stack.open({
    id: 'mc-fan',
    modal: true,
    className: 'ov-fan',
    el,
    onClose: () => { closed = true; if (onClose) onClose(); },
  });
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-fan-id]');
    if (!btn || closed) return;
    const id = btn.dataset.fanId;
    handle.close('pick');
    if (onAction) onAction(id);
  });
  return { close: (reason) => { if (!closed) handle.close(reason || 'api'); } };
}
