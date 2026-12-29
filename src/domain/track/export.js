// 轨迹导出纯函数（GeoJSON + GPX 1.1）：
// - GeoJSON 坐标标准 [lon, lat]，合成/推断段带 synthetic=true 属性供前端画虚线，绝不冒充实测；
// - GPX <trkseg> 只写实测段（synthetic / inferred 绝不混入），经隐私区裁剪并丢弃 <2 点碎片，路点同步裁剪；
// - 所有 XML 文本经实体转义，time 统一 ISO8601 UTC。
import { simplifyPoints } from './simplify.js';
import { applyPrivacyZones } from './privacy.js';

const xmlEscape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const fmtCoord = (v) => String(Number(Number(v).toFixed(7)));

export function exportSessionToGeoJSON(session, { simplifyMeters = 0, includeSynthetic = false, zones = [] } = {}) {
  const clipped = applyPrivacyZones({ segments: (session && session.segments) || [], waypoints: (session && session.waypoints) || [] }, zones);
  const features = [];
  let exportedSegments = 0, skippedSyntheticSegments = 0;
  for (const seg of clipped.segments) {
    const synthetic = seg.synthetic === true || seg.sourceKind === 'inferred';
    if (synthetic) { skippedSyntheticSegments++; if (!includeSynthetic) continue; } // 默认只导出实测段，显式参数才带诊断虚线
    let pts = seg.points || [];
    if (simplifyMeters > 0) pts = simplifyPoints(pts, simplifyMeters);
    if (pts.length < 2) continue;
    exportedSegments++;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: pts.map((p) => [Number(p.lon.toFixed(7)), Number(p.lat.toFixed(7))]) },
      properties: {
        kind: seg.kind || 'track',
        timeKind: seg.timeKind || 'timed',
        sourceKind: synthetic ? 'inferred' : 'observed',
        synthetic,
      },
    });
  }
  for (const w of clipped.waypoints) {
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [Number(w.lon.toFixed(7)), Number(w.lat.toFixed(7))] },
      properties: { name: w.name || '', waypoint: true },
    });
  }
  return {
    geojson: { type: 'FeatureCollection', features },
    stats: {
      exportedSegments,
      skippedSyntheticSegments,
      droppedPrivacyFragments: clipped.stats.droppedFragments,
      removedPrivacyPoints: clipped.stats.removedPoints,
      removedPrivacyWaypoints: clipped.stats.removedWaypoints,
    },
  };
}

export function trackToGeoJSON(session, options = {}) {
  return exportSessionToGeoJSON(session, options).geojson;
}
export function exportSessionToGpx(session, { zones = [] } = {}) {
  const clipped = applyPrivacyZones({ segments: (session && session.segments) || [], waypoints: (session && session.waypoints) || [] }, zones);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="niuma-track-toolkit" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${xmlEscape((session && session.title) || '轨迹导出')}</name></metadata>`,
  ];

  let exportedSegments = 0, skippedSyntheticSegments = 0, tinyFragmentsSkipped = 0, exportedPoints = 0;
  for (const seg of clipped.segments) {
    const synthetic = seg.synthetic === true || seg.sourceKind === 'inferred';
    if (synthetic) { skippedSyntheticSegments++; continue; } // 合成推断线绝不混充 <trkseg>
    if (!seg.points || seg.points.length < 2) { tinyFragmentsSkipped++; continue; }
    exportedSegments++;
    lines.push(`  <trk><name>${xmlEscape(seg.name || session.title)}</name><trkseg>`);
    for (const p of seg.points) {
      exportedPoints++;
      let tag = `    <trkpt lat="${fmtCoord(p.lat)}" lon="${fmtCoord(p.lon)}"`;
      const inner = [];
      if (Number.isFinite(p.ele)) inner.push(`<ele>${Number(p.ele.toFixed(2))}</ele>`);
      if (Number.isFinite(p.timeMs)) inner.push(`<time>${new Date(p.timeMs).toISOString()}</time>`);
      if (inner.length) { tag += `>${inner.join('')}</trkpt>`; } else { tag += '/>'; }
      lines.push(tag);
    }
    lines.push('  </trkseg></trk>');
  }

  for (const w of clipped.waypoints) {
    const timeTag = Number.isFinite(w.timeMs) ? `<time>${new Date(w.timeMs).toISOString()}</time>` : '';
    lines.push(`  <wpt lat="${fmtCoord(w.lat)}" lon="${fmtCoord(w.lon)}"><name>${xmlEscape(w.name)}</name>${timeTag}</wpt>`);
  }
  lines.push('</gpx>');

  return {
    gpx: lines.join('\n') + '\n',
    stats: {
      exportedSegments,
      exportedPoints,
      skippedSyntheticSegments,
      tinyFragmentsSkipped,
      droppedPrivacyFragments: clipped.stats.droppedFragments,
      removedPrivacyPoints: clipped.stats.removedPoints,
      removedPrivacyWaypoints: clipped.stats.removedWaypoints,
    },
  };
}
