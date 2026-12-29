// 纯字符串 GPX 解析器（无第三方依赖、零环境全局；显式禁用 DOCTYPE/ENTITY 防 XXE 与实体膨胀）
// 支持命名空间前缀（gpx:trkpt 与默认 ns 均按 localName 处理）、<trk>/<trkseg>/<trkpt>、<rte>/<rtept>、<wpt>。
// 无 <time> 的 trkpt/rtept 不丢弃，标 timeKind='geometry-only'；<wpt> 时间可缺省且不伪造离开时间。
import { isValidLatLon } from './geo.js';
import { computeSegmentMetrics } from './metrics.js';

export const GPX_LIMITS = Object.freeze({
  maxChars: 30 * 1024 * 1024, // 约 30MB 文本上限
  maxPoints: 300000, // 单文件点位总数上限（防内存耗尽）
});

export function looksLikeGpx(text) {
  if (typeof text !== 'string') return false;
  const s = text.trimStart();
  return s.startsWith('<') && /<(?:[\w.-]+:)?gpx\b/i.test(s) && !/<!DOCTYPE/i.test(s);
}

function localName(tag) {
  const i = tag.lastIndexOf(':');
  return i >= 0 ? tag.slice(i + 1) : tag;
}

function decodeEntities(s) {
  if (!s || s.indexOf('&') === -1) return s || '';
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, ent) => {
    if (ent[0] === '#') {
      const hex = ent[1] === 'x' || ent[1] === 'X';
      const code = parseInt(ent.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return m;
      try { return String.fromCodePoint(code); } catch { return m; }
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[ent] || m;
  });
}

function findTagEnd(text, start) {
  let quote = '';
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (quote) { if (ch === quote) quote = ''; }
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '>') return i;
  }
  return -1;
}

function parseAttrs(str) {
  const out = {};
  const re = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    out[localName(m[1])] = decodeEntities(m[2] !== undefined ? m[2] : m[3]);
  }
  return out;
}

/** 极简严格 XML 树解析（只支持 GPX 所需特性，注释/PI/CDATA 安全处理，标签必须严格配对） */
export function parseXmlTree(text) {
  const rootHolder = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [rootHolder];
  let pos = 0;
  while (pos < text.length) {
    const lt = text.indexOf('<', pos);
    if (lt === -1) {
      const tail = text.slice(pos);
      if (tail.trim()) throw new Error('GPX XML 根节点外存在多余文本');
      break;
    }
    if (lt > pos && stack.length > 1) stack[stack.length - 1].text += decodeEntities(text.slice(pos, lt));

    if (text.startsWith('<!--', lt)) {
      const e = text.indexOf('-->', lt + 4);
      if (e === -1) throw new Error('GPX XML 注释未闭合');
      pos = e + 3; continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const e = text.indexOf(']]>', lt + 9);
      if (e === -1) throw new Error('GPX XML CDATA 未闭合');
      if (stack.length > 1) stack[stack.length - 1].text += text.slice(lt + 9, e);
      pos = e + 3; continue;
    }
    if (text.startsWith('<!', lt)) throw new Error('GPX 禁止包含 DOCTYPE/ENTITY 等 DTD 声明');
    if (text.startsWith('<?', lt)) {
      const e = text.indexOf('?>', lt + 2);
      if (e === -1) throw new Error('GPX XML 处理指令未闭合');
      pos = e + 2; continue;
    }
    const gt = findTagEnd(text, lt + 1);
    if (gt === -1) throw new Error('GPX XML 标签缺少 > 结束符');
    const rawInner = text.slice(lt + 1, gt);

    if (rawInner.startsWith('/')) {
      const closeName = localName(rawInner.slice(1).trim());
      if (stack.length === 1 || stack[stack.length - 1].name !== closeName) throw new Error('GPX XML 闭合标签不匹配: ' + closeName);
      const finished = stack.pop();
      if (!stack.length) throw new Error('GPX XML 栈状态异常');
      stack[stack.length - 1].children.push(finished);
    } else {
      const selfClose = /\/\s*$/.test(rawInner);
      const cleanInner = rawInner.replace(/\/\s*$/, '').trim();
      const ws = cleanInner.search(/\s/);
      const rawName = ws === -1 ? cleanInner : cleanInner.slice(0, ws);
      if (!rawName) throw new Error('GPX XML 存在空标签名');
      const name = localName(rawName);
      const attrs = parseAttrs(ws === -1 ? '' : cleanInner.slice(ws + 1));
      const node = { name, attrs, children: [], text: '' };
      if (stack.length === 1 && rootHolder.children.length) throw new Error('GPX XML 存在多个根元素');
      if (selfClose) stack[stack.length - 1].children.push(node);
      else stack.push(node);
    }
    pos = gt + 1;
  }
  if (stack.length !== 1) throw new Error('GPX XML 存在未闭合标签: ' + stack[stack.length - 1].name);
  if (rootHolder.children.length !== 1) throw new Error('GPX XML 缺少根元素');
  return rootHolder.children[0];
}

const child = (n, name) => (n ? n.children.find((c) => c.name === name) || null : null);
const childrenAll = (n, name) => (n ? n.children.filter((c) => c.name === name) : []);
const textOf = (n) => (n && typeof n.text === 'string' ? n.text.trim() : '');

function deepFindFirst(node, namesSet) {
  if (!node) return null;
  for (const c of node.children) {
    if (namesSet.has(c.name)) return c;
    const hit = deepFindFirst(c, namesSet);
    if (hit) return hit;
  }
  return null;
}

function parseIsoTime(text) {
  const s = textOf({ text });
  if (!s) return { ms: null, invalid: false };
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? { ms, invalid: false } : { ms: null, invalid: true };
}

function parsePointNode(n, kind, report) {
  const latStr = n.attrs.lat; const lonStr = n.attrs.lon;
  const lat = latStr !== undefined && latStr.trim() !== '' ? Number(latStr) : NaN;
  const lon = lonStr !== undefined && lonStr.trim() !== '' ? Number(lonStr) : NaN;
  if (!isValidLatLon(lat, lon)) { report.skippedInvalidCoordPoints++; return null; }

  let ele = null;
  const eleNode = child(n, 'ele');
  if (eleNode) { const v = Number(textOf(eleNode)); if (Number.isFinite(v) && textOf(eleNode) !== '') ele = v; }

  const timeNode = child(n, 'time');
  const tRes = parseIsoTime(timeNode ? textOf(timeNode) : '');
  if (tRes.invalid) report.invalidTimePoints++;

  const p = { lat, lon, ele, timeMs: tRes.ms };
  const ext = child(n, 'extensions');
  if (ext) {
    const accNode = deepFindFirst(ext, new Set(['hacc', 'horizontalAccuracy', 'accuracy']));
    if (accNode && textOf(accNode) !== '') {
      const a = Number(textOf(accNode));
      if (Number.isFinite(a)) p.acc = a;
    }
    if (p.acc === undefined) {
      const hdopNode = deepFindFirst(ext, new Set(['hdop']));
      if (hdopNode && textOf(hdopNode) !== '') {
        const h = Number(textOf(hdopNode));
        if (Number.isFinite(h) && h >= 0) { p.acc = Math.round(h * 5 * 100) / 100; p.accEstimated = true; }
      }
    }
  }
  report[kind === 'trkpt' ? 'trkptCount' : kind === 'rtept' ? 'rteptCount' : 'waypointCount']++;
  report.totalParsedPoints++;
  return p;
}

export function parseGpx(xmlText, options = {}) {
  if (typeof xmlText !== 'string' || !xmlText.trim()) throw new Error('GPX 内容为空');
  const maxChars = options.maxChars || GPX_LIMITS.maxChars;
  const maxPoints = options.maxPoints || GPX_LIMITS.maxPoints;
  if (xmlText.length > maxChars) throw new Error('GPX 文件超过大小上限');
  if (/<!DOCTYPE/i.test(xmlText) || /<!ENTITY/i.test(xmlText)) throw new Error('GPX 禁止包含 DOCTYPE/ENTITY 声明');
  const ptTagMatches = xmlText.match(/<(?:[\w.-]+:)?(?:trkpt|rtept|wpt)\b/g);
  if (ptTagMatches && ptTagMatches.length > maxPoints) throw new Error('GPX 点位数量超过安全上限: ' + maxPoints);

  const root = parseXmlTree(xmlText);
  if (root.name.toLowerCase() !== 'gpx') throw new Error('根元素不是 <gpx>，不是有效的 GPX 1.x 文件');

  const report = {
    groupCount: 0, segmentCount: 0, trkSegmentCount: 0, rteSegmentCount: 0,
    trkptCount: 0, rteptCount: 0, waypointCount: 0, totalParsedPoints: 0,
    skippedInvalidCoordPoints: 0, invalidTimePoints: 0, emptySegmentsSkipped: 0,
  };

  const metaNameNode = child(child(root, 'metadata'), 'name');
  const rootNameNode = child(root, 'name');
  const title = textOf(metaNameNode) || textOf(rootNameNode) || '导入的 GPX 轨迹';
  const groups = [];

  for (const trk of childrenAll(root, 'trk')) {
    const trkName = textOf(child(trk, 'name')) || title;
    const segs = [];
    const trksegs = childrenAll(trk, 'trkseg');
    const pointContainers = trksegs.length ? trksegs : [trk];
    for (const tc of pointContainers) {
      const pts = childrenAll(tc, 'trkpt').map((n) => parsePointNode(n, 'trkpt', report)).filter(Boolean);
      if (!pts.length) { report.emptySegmentsSkipped++; continue; }
      const m = computeSegmentMetrics(pts);
      segs.push({ kind: 'track', sourceKind: 'observed', synthetic: false, timeKind: m.timeKind, points: pts });
      report.trkSegmentCount++;
    }
    if (segs.length) {
      report.segmentCount += segs.length;
      report.groupCount++;
      groups.push({ kind: 'track', name: trkName, segments: segs });
    }
  }

  for (const rte of childrenAll(root, 'rte')) {
    const pts = childrenAll(rte, 'rtept').map((n) => parsePointNode(n, 'rtept', report)).filter(Boolean);
    if (!pts.length) { report.emptySegmentsSkipped++; continue; }
    const m = computeSegmentMetrics(pts);
    const seg = { kind: 'route', sourceKind: 'observed', synthetic: false, timeKind: m.timeKind, points: pts };
    report.rteSegmentCount++;
    report.segmentCount++;
    report.groupCount++;
    groups.push({ kind: 'route', name: textOf(child(rte, 'name')) || title, segments: [seg] });
  }

  const waypoints = [];
  for (const w of childrenAll(root, 'wpt')) {
    const p = parsePointNode(w, 'wpt', report);
    if (!p) continue;
    waypoints.push({ lat: p.lat, lon: p.lon, ele: p.ele, timeMs: p.timeMs, name: textOf(child(w, 'name')) });
  }

  return { title, groups, waypoints, report };
}
