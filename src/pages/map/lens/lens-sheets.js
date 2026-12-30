// 地图 Lens 四个模态 Sheet 子模块（从 mobile-shell.js 拆出）：
// 更多筛选 / 每日动线浏览 / GPX 三选一动作 / 纯工具抽屉。
// 生命周期统一交传入的共享 OverlayStack，壳只负责调用 openXxx 与 closeAllSheets。
import { reduceLensFilter } from '../../../domain/map/lens-filter.js';
import { MAP_TOOLS, MAP_TOOL_GROUPS, MAP_DRAWER_FOOT_ACTIONS } from '../../../domain/map/tools-registry.js';
import { iconSvg } from '../../../shared/ui/ui-icons.js';
import { createMapToolRunner } from '../map-tools-runner.js';
import { getMiniCardsEnabled, setMiniCardsEnabled } from '../../../shared/prefs/service.js';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function createLensSheets(deps) {
  const {
    doc, win, getStack, groupList, getLensState, commitLens, getVisibleCount,
    getRoutes, onSelectRoute, onPlayRoute, onOpenGpx, onOpenCalendar, onOpenLens, onSetCollapsed, onOpenTheme, onOpenOffline, onOpenLayerPrefs, onOpenAddPlace,
  } = deps;

  // ===== 更多筛选（模态底部 Sheet） =====
  function openMoreSheet() {
    const stack = getStack();
    const box = doc.createElement('div');
    box.className = 'mc-sheet-box';
    box.setAttribute('data-testid', 'lens-more-sheet');
    const render = () => {
      const lensState = getLensState();
      box.innerHTML = `
        <div class="mc-sheet-band"><span>精细筛选 · 只作用于地图</span><button type="button" data-mc-x aria-label="关闭">×</button></div>
        <div class="mc-sheet-body">
          <div class="mc-sec-label">打卡状态</div>
          <div class="mc-chips">${[['all', '全部'], ['todo', '未打卡'], ['done', '已打卡']].map(([v, l]) =>
            `<button type="button" class="mc-chip ${lensState.done === v ? 'is-on' : ''}" data-done="${v}">${l}</button>`).join('')}</div>
          <div class="mc-sec-label">分类分组（可多选）</div>
          <div class="mc-chips">${groupList.map((g) =>
            `<button type="button" class="mc-chip ${lensState.groups.includes(g.id) ? 'is-on' : ''}" data-group-id="${esc(g.id)}">${esc(g.label)}</button>`).join('')}</div>
        </div>
        <div class="mc-dual">
          <button type="button" class="sec" data-mc-reset2>重置</button>
          <button type="button" class="pri" data-mc-done2>完成 · 当前地图可见 ${getVisibleCount ? getVisibleCount() : ''} 枚信标</button>
        </div>`;
      box.querySelector('[data-mc-x]').onclick = () => stack.close('mc-lens-more', 'x');
      box.querySelectorAll('[data-done]').forEach((b) => { b.onclick = () => { commitLens(reduceLensFilter(getLensState(), { type: 'set-done', done: b.dataset.done })); render(); }; });
      box.querySelectorAll('[data-group-id]').forEach((b) => { b.onclick = () => { commitLens(reduceLensFilter(getLensState(), { type: 'toggle-group', group: b.dataset.groupId })); render(); }; });
      box.querySelector('[data-mc-reset2]').onclick = () => { commitLens(reduceLensFilter(getLensState(), { type: 'reset' }), { fit: true }); render(); };
      box.querySelector('[data-mc-done2]').onclick = () => stack.close('mc-lens-more', 'done');
    };
    render();
    stack.open({ id: 'mc-lens-more', modal: true, el: box });
  }

  // ===== 每日动线浏览 Sheet（不开 #sidebar） =====
  function openRoutesSheet() {
    const stack = getStack();
    if (stack.isOpen('mc-routes-sheet')) return;
    const box = doc.createElement('div');
    box.className = 'mc-sheet-box';
    box.setAttribute('data-testid', 'routes-sheet');
    let selId = null;
    const allRoutes = () => (typeof getRoutes === 'function' ? (getRoutes() || []) : []);
    const render = () => {
      const routes = allRoutes();
      const cur = routes.find((r) => r.id === selId) || null;
      if (!cur) {
        box.innerHTML = `<div class="mc-sheet-band"><span>每日动线 · 共 ${routes.length} 条</span><button type="button" data-r-close aria-label="关闭">×</button></div>
          <div class="mc-sheet-body">${routes.length ? routes.map((r) => `<button type="button" class="mc-route-item" data-rid="${esc(r.id)}">
            <b>${esc(r.day || '')} · ${esc(r.name)}</b>
            <small>${esc(r.city)} · ${esc(r.duration || '')} · ${(r.steps || []).length} 站</small>
            <p>${esc(r.summary || '')}</p>
          </button>`).join('') : '<div class="mc-sec-label">动线数据尚未就绪</div>'}</div>`;
      } else {
        box.innerHTML = `<div class="mc-sheet-band"><span>${esc(cur.city)} · ${esc(cur.day || '')}</span><button type="button" data-r-close aria-label="关闭">×</button></div>
          <div class="mc-sheet-body">
            <button type="button" class="mc-route-back" data-r-back>返回动线列表</button>
            <div style="font-size:16px;font-weight:800">${esc(cur.name)}</div>
            <div class="mc-sec-label">${esc(cur.duration || '')}</div>
            <p style="font-size:13px;margin:0">${esc(cur.summary || '')}</p>
            <div class="mc-sec-label">站点顺序（${(cur.steps || []).length} 站）</div>
            <div class="mc-tool-group" style="margin-bottom:0">${(cur.steps || []).map((s, i) => `<div class="mc-tool-btn" style="cursor:default"><span>${i + 1}. ${esc(s.label || s.point || s.pointId)}</span></div>`).join('')}</div>
          </div>
          <div class="mc-dual">
            <button type="button" class="sec" data-r-play>播放路线</button>
            <button type="button" class="pri" data-r-view>在地图查看这条线</button>
          </div>`;
      }
      box.querySelectorAll('[data-r-close]').forEach((b) => { b.onclick = () => stack.close('mc-routes-sheet', 'x'); });
      box.querySelectorAll('[data-rid]').forEach((b) => { b.onclick = () => { selId = b.dataset.rid; render(); }; });
      const back = box.querySelector('[data-r-back]');
      if (back) back.onclick = () => { selId = null; render(); };
      const view = box.querySelector('[data-r-view]');
      if (view) view.onclick = () => { stack.close('mc-routes-sheet', 'view'); if (selId && onSelectRoute) onSelectRoute(selId); };
      const play = box.querySelector('[data-r-play]');
      if (play) play.onclick = () => { stack.close('mc-routes-sheet', 'play'); if (selId && onPlayRoute) onPlayRoute(selId); };
    };
    render();
    stack.open({ id: 'mc-routes-sheet', modal: true, el: box });
  }

  // GPX 三选一短动作面板（走 OverlayStack 模态壳，返回键/Esc 回到地图）
  function openGpxActions() {
    const stack = getStack();
    const box = doc.createElement('div');
    box.className = 'mc-sheet-box';
    box.setAttribute('data-testid', 'gpx-actions-sheet');
    const isNative = !!(globalThis.Capacitor && typeof globalThis.Capacitor.isNativePlatform === 'function' && globalThis.Capacitor.isNativePlatform());
    const recSub = isNative ? '前台服务持续采点 · 锁屏可用' : '需在 App 内使用 · 查看当前环境状态';
    box.innerHTML = `
      <div class="mc-sheet-band"><span>GPX 与跑步 · 选择入口</span><button type="button" data-g-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div class="mc-tool-group" style="margin-bottom:0">
          <button type="button" class="mc-tool-btn" data-gpx-act="import"><span>导入 / 导出 GPX</span><span>解析 · 清洗 · 隐私导出 ›</span></button>
          <button type="button" class="mc-tool-btn" data-gpx-act="record"><span>原生跑步记录</span><span>${recSub} ›</span></button>
          <button type="button" class="mc-tool-btn" data-gpx-act="calendar"><span>跑步日历</span><span>每日里程与轨迹回放 ›</span></button>
        </div>
      </div>`;
    box.querySelector('[data-g-close]').onclick = () => stack.close('mc-gpx-actions', 'x');
    box.querySelectorAll('[data-gpx-act]').forEach((btn) => {
      btn.onclick = () => {
        const act = btn.dataset.gpxAct;
        stack.close('mc-gpx-actions', 'pick');
        if (act === 'import') onOpenGpx({ focusSelector: '[data-gpx-file]' });
        else if (act === 'record') onOpenGpx({ focusSelector: '[data-gpx-native-recorder]' });
        else if (act === 'calendar') onOpenCalendar();
      };
    });
    stack.open({ id: 'mc-gpx-actions', modal: true, el: box });
  }

  // ===== 纯工具抽屉（只放工具，与桌面工具轨同源 registry） =====
  function openTools() {
    const stack = getStack();
    const box = doc.createElement('div');
    box.className = 'mc-drawer-box';
    const runTool = createMapToolRunner({
      'mini-cards': () => { setMiniCardsEnabled(!getMiniCardsEnabled()); render(); },
      'lens': () => { stack.close('mc-tools', 'pick'); onSetCollapsed(false); onOpenLens(); },
      'routes': () => { stack.close('mc-tools', 'pick'); openRoutesSheet(); },
      'gpx': () => { stack.close('mc-tools', 'pick'); openGpxActions(); },
      'calendar': () => { stack.close('mc-tools', 'pick'); onOpenCalendar(); },
      'offline': () => { stack.close('mc-tools', 'pick'); if (onOpenOffline) onOpenOffline(); else win.location.href = './today.html#offline-pack'; },
      'theme': () => { stack.close('mc-tools', 'pick'); if (onOpenTheme) onOpenTheme(); },
      'data-settings': () => { stack.close('mc-tools', 'pick'); win.location.href = './account.html?view=settings'; },
    });
    const render = () => {
      const groupsHtml = MAP_TOOL_GROUPS.map((g) => {
        const items = MAP_TOOLS.filter((t) => t.group === g.id);
        return `<div class="mc-tool-group">
          <div class="mc-tool-gtitle">${esc(g.label)}</div>
          ${items.map((t) => {
            const isToggle = !!t.toggle;
            const on = t.id === 'mini-cards' ? getMiniCardsEnabled() : false;
            const right = isToggle
              ? `<span class="mc-t-sw ${on ? 'is-on' : ''}" aria-hidden="true"></span>`
              : `<span class="mc-t-chev">${iconSvg('chevR', 'mc-ic-sm')}</span>`;
            const sub = t.id === 'mini-cards' ? (on ? '已开启 · 仅本机记忆' : '已关闭 · 仅本机记忆') : t.sub;
            return `<button type="button" class="mc-tool-row" data-tool="${esc(t.id)}"${isToggle ? ` aria-pressed="${on}"` : ''}>
              <span class="mc-t-ico">${iconSvg(t.icon)}</span>
              <span class="mc-t-txt"><b>${esc(t.title)}</b><small>${esc(sub)}</small></span>
              ${right}
            </button>`;
          }).join('')}
        </div>`;
      }).join('');
      const placeCreateRow = typeof onOpenAddPlace === 'function' ? `
        <div class="mc-tool-group slp-entry-group">
          <button type="button" class="slp-entry-btn" data-t-add-place aria-label="新建我的点位"><span class="mc-t-ico">${iconSvg('plus')}</span><span class="slp-e-txt"><b>新建我的点位</b><small>搜索 / 链接 / 地图选点快速建点 · 我的自建点管理</small></span><span class="mc-t-chev">›</span></button>
        </div>` : '';
      const layerPrefsRow = typeof onOpenLayerPrefs === 'function' ? `
        <div class="mc-tool-group slp-entry-group">
          <button type="button" class="slp-entry-btn" data-t-layer-prefs aria-label="图层与聚合设置"><span class="mc-t-ico">${iconSvg('lens')}</span><span class="slp-e-txt"><b>图层与聚合</b><small>聚合开关 · 簇锚点 · 各图层独立开关</small></span><span class="mc-t-chev">›</span></button>
        </div>` : '';
      box.innerHTML = `
        <div class="mc-tool-head"><div><b>地图工具舱</b><small>MAP TOOLS // 纯工具菜单</small></div><button type="button" class="mc-t-close" data-t-close aria-label="关闭工具抽屉">${iconSvg('x')}</button></div>
        <div class="mc-sheet-body mc-tool-body">${placeCreateRow}${layerPrefsRow}${groupsHtml}<div class="mc-tool-tip">点位目录请点底部「点位」Tab；找单个点可直接用上方搜索。</div></div>
        <div class="mc-tool-foot">
          ${MAP_DRAWER_FOOT_ACTIONS.map((f) => `<button type="button" class="mc-t-fab" data-t-foot="${esc(f.id)}" aria-label="${esc(f.label)}">${iconSvg(f.icon)}<span>${esc(f.label)}</span></button>`).join('')}
        </div>`;
      box.querySelector('[data-t-close]').onclick = () => stack.close('mc-tools', 'x');
      box.querySelectorAll('[data-t-foot]').forEach((b) => {
        b.onclick = () => {
          const f = MAP_DRAWER_FOOT_ACTIONS.find((x) => x.id === b.dataset.tFoot);
          if (f) win.location.href = f.href;
        };
      });
      box.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => runTool(b.dataset.tool); });
      const lpBtn = box.querySelector('[data-t-layer-prefs]');
      if (lpBtn) lpBtn.onclick = () => { stack.close('mc-tools', 'pick'); onOpenLayerPrefs(); };
      const addPlaceBtn = box.querySelector('[data-t-add-place]');
      if (addPlaceBtn) addPlaceBtn.onclick = () => { stack.close('mc-tools', 'pick'); onOpenAddPlace({}); };
    };
    render();
    stack.open({ id: 'mc-tools', modal: true, el: box });
  }

  function closeAllSheets(reason = 'close') {
    const stack = getStack();
    for (const id of ['mc-lens-more', 'mc-tools', 'mc-gpx-actions', 'mc-routes-sheet']) {
      if (stack.isOpen(id)) stack.close(id, reason);
    }
  }

  return { openMoreSheet, openRoutesSheet, openGpxActions, openTools, closeAllSheets };
}
