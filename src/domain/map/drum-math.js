// 3D 机械鼓面纯几何与吸附模型（零 DOM，Node 可直接单测）
// 视觉位移约定：格基准序号 off 在附加位移 shift 下位于 off + shift；
// 目标提交位移 delta 对应 shiftTarget = -delta，落点新索引 = baseIdx + delta。
export const DRUM_ANGLE_DEG = 22;
export const DRUM_RADII = { country: 128, city: 138 };
export const DRUM_CELL_WIDTH = { country: 44, city: 58 };
export const DRUM_STEP_PX = { country: 38, city: 46 };

export function wrapIndex(i, n) {
  if (!n) return 0;
  return ((i % n) + n) % n;
}

// 单屏窗口格偏移：保证任意时刻窗口内同一选项绝不重复出现（短列表靠滑动吸附切换）
export function drumOffsetsForCount(n) {
  const span = Math.min(4, Math.max(0, Math.floor(((n || 1) - 1) / 2)));
  const out = [];
  for (let i = -span; i <= span; i++) out.push(i || 0);
  return out;
}

export function computeDrumCell(kind, position) {
  const R = DRUM_RADII[kind] || DRUM_RADII.city;
  const th = (position * DRUM_ANGLE_DEG * Math.PI) / 180;
  const x = Math.sin(th) * R;
  const z = (Math.cos(th) - 1) * R;
  const opacity = Math.max(0.18, Math.cos(th));
  return { x, z, rotate: position * DRUM_ANGLE_DEG, opacity, isCenter: Math.abs(position) < 0.5 };
}

// 松手吸附：返回应移动的格数 delta（左滑 dx<0 则 delta>0 取下一项）
export function computeSnapDelta(dx, kind) {
  const step = DRUM_STEP_PX[kind] || DRUM_STEP_PX.city;
  const raw = Math.round(-(Number(dx) || 0) / step);
  return Math.max(-8, Math.min(8, raw));
}

// 紧凑字标：避免非居中邻格在 3D 间距内重叠；完整名始终显示在顶部 HUD 状态条
export function formatDrumLabel(text, kind = 'city') {
  const s = String(text || '');
  if (s === '全部') return s;
  if (s === '全部城市') return '全部';
  if (s === '哈萨克斯坦') return '哈萨克';
  if (s.length > 4) return s.slice(0, 3) + '…';
  return s;
}
