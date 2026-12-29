// 终末地风「高级灰 × 信号黄」外观主题纯模型（零 DOM / 零 storage / 零 hex 字面量，便于单测与跨端共用）
// 颜色用 RGB 数值与 hsl 插值计算，CSS 输出 rgb() 字符串，具体预设色值与对比度由单元测试换算核验。

export const THEME_STORAGE_KEY = 'map.theme.v1';
export const MINI_CARDS_STORAGE_KEY = 'map.ui.miniCards.v1';

export const INK_RGB = [23, 23, 22];
export const LEMON_RGB = [223, 242, 0];
export const PURE_RGB = [252, 235, 0];
const WARM_PAPER_RGB = [236, 233, 224];
const COOL_PAPER_RGB = [227, 231, 232];

export const SUBLINE_MODE_IDS = ['smart', 'tags', 'score'];
export const DIAL_FINISH_IDS = ['black', 'silver'];

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const numIn = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function rgbToCss(rgb) {
  const [r, g, b] = rgb.map((v) => Math.round(clamp(v, 0, 255)));
  return `rgb(${r}, ${g}, ${b})`;
}

export function rgbToHsl([r8, g8, b8]) {
  const r = r8 / 255, g = g8 / 255, b = b8 / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360 / 360;
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t0) => {
    let t = t0;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [Math.round(f(hue + 1 / 3) * 255), Math.round(f(hue) * 255), Math.round(f(hue - 1 / 3) * 255)];
}

export function relativeLuminance([r8, g8, b8]) {
  const c = [r8, g8, b8].map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrastRatio(a, b) {
  const l1 = relativeLuminance(a), l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export const THEME_PRESETS = [
  { id: 'lemon', label: '柠檬信号黄', desc: '清爽柠檬感，偏冷科技', rgb: LEMON_RGB, contrast: contrastRatio(LEMON_RGB, INK_RGB) },
  { id: 'pure', label: '纯黄测绘黄', desc: '更正更亮的纯黄顶带', rgb: PURE_RGB, contrast: contrastRatio(PURE_RGB, INK_RGB) },
];

export function defaultTheme() {
  return {
    version: 1,
    preset: 'lemon',
    params: { yellowWarmth: 0, paperTone: 50, gridStrength: 50, cardTopBand: true },
    sublineMode: 'smart',
    dialFinish: 'black',
  };
}

export function themeFromPreset(preset) {
  const t = defaultTheme();
  if (preset === 'pure') { t.preset = 'pure'; t.params.yellowWarmth = 100; }
  else { t.preset = 'lemon'; t.params.yellowWarmth = 0; }
  return t;
}

export function sanitizeTheme(raw) {
  const base = defaultTheme();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const p = raw.params && typeof raw.params === 'object' ? raw.params : {};
  const preset = raw.preset === 'pure' || raw.preset === 'custom' ? raw.preset : 'lemon';
  const warmth = preset === 'lemon' ? 0 : preset === 'pure' ? 100
    : clamp(numIn(p.yellowWarmth, 0), 0, 100);
  return {
    version: 1,
    preset,
    params: {
      yellowWarmth: Math.round(warmth * 10) / 10,
      paperTone: Math.round(clamp(numIn(p.paperTone, 50), 0, 100) * 10) / 10,
      gridStrength: Math.round(clamp(numIn(p.gridStrength, 50), 0, 100) * 10) / 10,
      cardTopBand: typeof p.cardTopBand === 'boolean' ? p.cardTopBand : true,
    },
    sublineMode: SUBLINE_MODE_IDS.includes(raw.sublineMode) ? raw.sublineMode : 'smart',
    dialFinish: DIAL_FINISH_IDS.includes(raw.dialFinish) ? raw.dialFinish : 'black',
  };
}

export function parseStoredTheme(text) {
  if (!text || typeof text !== 'string') return defaultTheme();
  try { return sanitizeTheme(JSON.parse(text)); } catch { return defaultTheme(); }
}

// 信号黄冷暖插值：两端锁定精确预设 RGB，中间在 HSL 高饱和区间过渡
export function signalRgbForTheme(theme) {
  const t = sanitizeTheme(theme);
  if (t.preset === 'lemon' || t.params.yellowWarmth <= 0) return [...LEMON_RGB];
  if (t.preset === 'pure' || t.params.yellowWarmth >= 100) return [...PURE_RGB];
  const a = rgbToHsl(LEMON_RGB), b = rgbToHsl(PURE_RGB);
  const k = t.params.yellowWarmth / 100;
  return hslToRgb(a.h + (b.h - a.h) * k, a.s + (b.s - a.s) * k, a.l + (b.l - a.l) * k);
}

export function resolveSignalStyle(theme) {
  const rgb = signalRgbForTheme(theme);
  const contrast = contrastRatio(rgb, INK_RGB);
  return { rgb, css: rgbToCss(rgb), contrast, ok: contrast >= 7 };
}

export function resolvePaperStyle(theme) {
  const t = sanitizeTheme(theme);
  const k = t.params.paperTone / 100;
  const rgb = WARM_PAPER_RGB.map((v, i) => v + (COOL_PAPER_RGB[i] - v) * k);
  return { rgb, css: rgbToCss(rgb), contrast: contrastRatio(rgb, INK_RGB) };
}

export function gridOpacityForTheme(theme) {
  const t = sanitizeTheme(theme);
  return Math.round((t.params.gridStrength / 100) * 0.12 * 1000) / 1000;
}

export function readMiniCardsFlag(text) {
  return text === '1' || text === 'true';
}

export function formatMiniCardsFlag(on) {
  return on ? '1' : '0';
}
