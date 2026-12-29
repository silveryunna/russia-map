// 信标与聚合盘的纯 HTML/SVG 模板（颜色全部引用 CSS 变量 --bc-*，令牌色值集中在 tokens.css）
import { stencilInner } from '../../domain/taxonomy/stencil-icons.js';

let seqCounter = 0;

function polar(cx, cy, r, deg) {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

export function beaconPinHtml(spec) {
  const uid = ++seqCounter;
  const cx = 32, cy = 32, R = 21.5;
  let ticks = '';
  for (let i = 0; i < 36; i++) {
    const deg = i * 10;
    const major = i % 9 === 0;
    const r1 = major ? R - 4.6 : R - 3.2;
    const r2 = R - 1.4;
    const [x1, y1] = polar(cx, cy, r1, deg);
    const [x2, y2] = polar(cx, cy, r2, deg);
    ticks += '<line x1="' + x1.toFixed(2) + '" y1="' + y1.toFixed(2) + '" x2="' + x2.toFixed(2) + '" y2="' + y2.toFixed(2) + '" style="stroke:var(' + (major ? '--bc-tick' : '--bc-tick-dim') + ')" stroke-width="' + (major ? 1.1 : 0.75) + '"/>';
  }
  const arcR = R - 2.9;
  const [ax1, ay1] = polar(cx, cy, arcR, 22);
  const [ax2, ay2] = polar(cx, cy, arcR, 56);

  let rig = '';
  if (spec.selected) {
    const C = 28.5, L = 7.2;
    const paths = '<path d="M ' + (cx - C) + ' ' + (cy - C + L) + ' V ' + (cy - C) + ' H ' + (cx - C + L) + '"/>'
      + '<path d="M ' + (cx + C - L) + ' ' + (cy - C) + ' H ' + (cx + C) + ' V ' + (cy - C + L) + '"/>'
      + '<path d="M ' + (cx + C) + ' ' + (cy + C - L) + ' V ' + (cy + C) + ' H ' + (cx + C - L) + '"/>'
      + '<path d="M ' + (cx - C + L) + ' ' + (cy + C) + ' H ' + (cx - C) + ' V ' + (cy + C - L) + '"/>';
    rig = '<g fill="none" stroke-linecap="square" style="stroke:var(--bc-bracket-casing)" stroke-width="4.4">' + paths + '</g>'
      + '<g fill="none" stroke-linecap="square" style="stroke:var(--bc-bracket)" stroke-width="2.2">' + paths + '</g>'
      + '<circle class="bc-spin-ring" cx="32" cy="32" r="' + (R + 5.2) + '" fill="none" style="stroke:var(--bc-spin)" stroke-width="1.4" stroke-dasharray="6 5"/>';
  }

  const stamp = spec.visited
    ? '<g transform="translate(' + (cx + 11.5) + ', ' + (cy + 11.5) + ')"><rect x="-5.5" y="-5.5" width="11" height="11" rx="2" style="fill:var(--bc-stamp);stroke:var(--bc-stamp-ink)" stroke-width="1.5"/><path d="M-2.8 0.2l1.9 2.1 3.8-4.2" fill="none" style="stroke:var(--bc-stamp-ink)" stroke-width="2.1"/></g>'
    : '';

  const highlightScale = spec.highlighted && !spec.selected ? ' transform="translate(32 32) scale(1.08) translate(-32 -32)"' : '';
  const safeCity = spec.useCityColor && /^#[0-9a-fA-F]{6}$/.test(spec.cityColor || '') ? spec.cityColor : null;
  const cityVars = safeCity ? ' style="--bc-a:' + safeCity + ';--bc-b:' + safeCity + '"' : '';

  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + spec.size + '" height="' + spec.size + '" viewBox="0 0 64 64" class="bc-pin-svg" data-coat="' + spec.coatKey + '" style="overflow:visible;display:block' + (safeCity ? ';--bc-a:' + safeCity + ';--bc-b:' + safeCity : '') + '">'
    + '<defs><radialGradient id="bcg' + uid + '" cx="35%" cy="30%" r="75%"><stop offset="0%" style="stop-color:var(--bc-a)"/><stop offset="100%" style="stop-color:var(--bc-b)"/></radialGradient>'
    + '<linearGradient id="bcl' + uid + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" style="stop-color:var(--bc-rim)"/><stop offset="50%" style="stop-color:var(--bc-b)"/><stop offset="100%" style="stop-color:var(--bc-rim)"/></linearGradient></defs>'
    + rig
    + '<circle cx="32" cy="32" r="' + (R + 1.8) + '" fill="none" style="stroke:var(--bc-accent)" stroke-width="0.8" opacity="0.55"/>'
    + '<circle cx="32" cy="33.5" r="' + R + '" style="fill:var(--bc-shadow)" opacity="0.34"/>'
    + '<circle cx="32" cy="32" r="' + R + '" fill="url(#bcg' + uid + ')" stroke="url(#bcl' + uid + ')" stroke-width="1.6"/>'
    + '<g' + highlightScale + '>' + ticks + '</g>'
    + '<path d="M ' + ax1.toFixed(2) + ' ' + ay1.toFixed(2) + ' A ' + arcR + ' ' + arcR + ' 0 0 1 ' + ax2.toFixed(2) + ' ' + ay2.toFixed(2) + '" fill="none" style="stroke:var(--bc-accent)" stroke-width="2.6"/>'
    + '<circle cx="32" cy="32" r="' + (R * 0.69) + '" fill="none" style="stroke:var(--bc-tick)" stroke-width="0.7" opacity="0.22"/>'
    + '<g transform="translate(19.04, 19.04) scale(1.08)" style="color:var(--bc-icon)">' + stencilInner(spec.categoryId) + '</g>'
    + stamp
    + '</svg>';
}

export function beaconClusterHtml(count) {
  const fs = count >= 100 ? 15 : count >= 10 ? 17 : 19;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="38" height="38" viewBox="0 0 64 64" class="bc-pin-svg" style="display:block">'
    + '<circle cx="32" cy="32" r="26" style="fill:var(--bc-cluster-bg);stroke:var(--bc-cluster-ring)" stroke-width="2" stroke-dasharray="5 3"/>'
    + '<circle cx="32" cy="32" r="21" style="fill:var(--bc-cluster-inner);stroke:var(--bc-cluster-ring)" stroke-width="1.2"/>'
    + '<path d="M 45 44 A 18 18 0 0 1 44 20" fill="none" style="stroke:var(--bc-bracket)" stroke-width="3"/>'
    + '<text x="32" y="32" font-size="' + fs + '" font-weight="800" text-anchor="middle" dominant-baseline="central" style="fill:var(--bc-cluster-text)" font-family="ui-monospace,Menlo,monospace">' + count + '</text>'
    + '</svg>';
}
