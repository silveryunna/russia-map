// 自建点位 KML 导出与公共提案导出（纯函数，零 DOM/网络；KML 坐标严格为「经度,纬度」lon,lat）
export function escapeXml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function customPlacesToKml(points = [], docName = '牛马旅行 · 我的自建点位') {
  const list = (Array.isArray(points) ? points : []).filter((p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)));
  const placemarks = list.map((p) => {
    const descParts = [p.type, p.city, typeof p.highlight === 'string' ? p.highlight : '', typeof p.note === 'string' ? p.note : ''].filter(Boolean).join(' · ');
    return `    <Placemark>
      <name>${escapeXml(p.name || p.id)}</name>
      ${descParts ? `<description>${escapeXml(descParts)}</description>` : ''}
      <Point><coordinates>${Number(p.lon).toFixed(7)},${Number(p.lat).toFixed(7)},0</coordinates></Point>
    </Placemark>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(docName)}</name>
${placemarks}
  </Document>
</kml>
`;
}

/** 私有点 → 公共提案载荷（剥离私有备注 note/sourceHashes/内部时间戳，公共资料字段保留；confidence 未实测一律 75 诚实标待核） */
export function buildPublicProposalPayload(customRecords = []) {
  const items = (Array.isArray(customRecords) ? customRecords : [])
    .filter((r) => r && r.id && !r.deletedAt)
    .map((r) => {
      const place = {
        name: String(r.name || '').trim(),
        city: String(r.city || '').trim(),
        lat: Number(r.lat),
        lon: Number(r.lon),
        type: r.type || '地标',
        categoryId: r.categoryId || undefined,
        cluster: r.cluster || '独立点位',
        estimatedDuration: r.estimatedDuration,
        durationBasis: 'estimate', // 私有草稿转公共默认标估算未核实，绝不把个人估算冒充公共实测
        confidence: 75, // 公共库统一按待核 75 起步（诚实标注未经官方核验），后续人工核验升 100
      };
      for (const k of ['name_en', 'name_local', 'shortLabel', 'shortNote', 'highlight', 'url', 'hours']) {
        if (r[k] !== undefined && r[k] !== null && String(r[k]).trim()) place[k] = r[k];
      }
      if (Array.isArray(r.aliases) && r.aliases.length) place.aliases = [...r.aliases];
      if (Array.isArray(r.tags) && r.tags.length) place.tags = [...r.tags];
      if (r.externalRefs && typeof r.externalRefs === 'object' && Object.keys(r.externalRefs).length) place.externalRefs = { ...r.externalRefs };
      return { proposalVersion: 1, place };
    });
  return { proposalVersion: 1, kind: 'custom-place-proposal', items };
}
