// 地图工具唯一注册表（纯数据，零 DOM）：手机纯工具抽屉与桌面 64px 工具轨共用同一份定义。
// 新增/调整工具只改这一处，两端自动同步（机检测试断言两端渲染出的工具 id 集合一致）。
// 行为绑定在地图 UI 侧按工具 id 分发，domain 层保持零副作用、零函数闭包绑定页面状态。

export const MAP_TOOL_GROUPS = [
  { id: 'view', label: '01 · 地图视野' },
  { id: 'track', label: '02 · 轨迹与离线' },
  { id: 'pref', label: '03 · 外观与数据' },
];

export const MAP_TOOLS = [
  { id: 'mini-cards', group: 'view', title: '点位简要小卡', sub: '引线小卡 · 仅本机记忆不上云', icon: 'card', toggle: true },
  { id: 'lens', group: 'view', title: '地图双波轮筛选', sub: '国家 / 城市波轮 · 只作用本地图', icon: 'funnel' },
  { id: 'routes', group: 'view', title: '每日动线与路线', sub: '浏览动线 · 在地图绘制与播放', icon: 'compass' },

  { id: 'gpx', group: 'track', title: 'GPX 轨迹工具箱', sub: '导入导出 · 清洗裁剪', icon: 'route' },
  { id: 'calendar', group: 'track', title: '跑步记录与日历', sub: '每日里程 · 轨迹回放', icon: 'calendar' },
  { id: 'offline', group: 'track', title: '行程离线瓦片包', sub: '打包行程走廊 · 飞行模式可用', icon: 'download' },

  { id: 'theme', group: 'pref', title: '主题配色与鼓面涂装', sub: '柠檬黄/纯黄 · 曜石黑/银灰钛', icon: 'palette' },
  { id: 'data-settings', group: 'pref', title: '数据备份与同步设置', sub: '全量导出 · 账号与服务器设置', icon: 'db' },
];

// 手机抽屉底部三圆钮（与底部 5 槽 Dock 职责不重复：门户 / 心得列表 / 二级设置）
export const MAP_DRAWER_FOOT_ACTIONS = [
  { id: 'home', label: '首页', icon: 'home', href: './index.html' },
  { id: 'notes', label: '笔记', icon: 'note', href: './notes.html' },
  { id: 'settings', label: '设置', icon: 'settings', href: './account.html?view=settings' },
];

export const RECENT_POINTS_STORAGE_KEY = 'map.recentPids.v1';

export function sanitizeRecentIds(raw, limit = 6) {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x) => typeof x === 'string' && x))].slice(0, limit);
}

export function pushRecentId(list, pid, limit = 6) {
  const id = String(pid || '');
  if (!id) return sanitizeRecentIds(list, limit);
  return [id, ...sanitizeRecentIds(list, limit).filter((x) => x !== id)].slice(0, limit);
}
