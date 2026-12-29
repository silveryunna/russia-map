import './checkin-arm.css';

// 选点打卡模式悬浮提示条：挂在 mapWrap 内（随地图壳缩放），不拦截地图其它区域手势
export function createCheckinArmView({ map, mapWrap, onCancel, doc = document }) {
  const host = mapWrap || (map && map.getContainer ? map.getContainer().parentElement : null) || doc.body;
  const el = doc.createElement('div');
  el.className = 'checkin-arm-banner';
  el.hidden = true;
  el.setAttribute('role', 'status');
  el.setAttribute('data-testid', 'checkin-arm-banner');
  el.innerHTML = `<span class="checkin-arm-tag">打卡模式</span><span class="checkin-arm-txt">点图针即打卡退出 · 已打卡针取消</span><button type="button" class="checkin-arm-cancel" aria-label="退出打卡模式">取消</button>`;
  el.querySelector('.checkin-arm-cancel').addEventListener('click', (e) => { e.stopPropagation(); onCancel && onCancel(); });
  host.appendChild(el);
  const container = map && map.getContainer ? map.getContainer() : null;
  return {
    sync(armed) {
      el.hidden = !armed;
      if (container) container.classList.toggle('checkin-arm-active', !!armed);
    },
    destroy() { el.remove(); if (container) container.classList.remove('checkin-arm-active'); },
  };
}
