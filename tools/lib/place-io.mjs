// 点位批量导入解析（CSV / JSON / GeoJSON / KML / KMZ）与可选高德 POI 补全（工具侧纯 IO 模块）
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, extname, dirname } from 'node:path';
import toGeoJSON from '@mapbox/togeojson';
import { DOMParser } from '@xmldom/xmldom';
import { CATEGORY_NODES } from '../../src/domain/taxonomy/registry.js';
import { gcj2wgs } from '../../src/domain/geo/coords.js';
import { parseCoordinatePairText } from '../../src/domain/place/place-draft.js';
import { extractFirstKmlFromKmz } from './kml-zip.mjs';

const HEADER_ALIASES = {
  name: ['name', '名称', '点位名', '名字', '点位名称', 'title'],
  city: ['city', '城市', '所在城市'],
  lat: ['lat', '纬度', 'latitude'],
  lon: ['lon', 'lng', '经度', 'longitude'],
  coords: ['coords', 'coordinates', 'coordinate', '坐标', '经纬度'],
  datum: ['datum', '坐标系'],
  type: ['type', '类型', '细分类型'],
  categoryId: ['categoryid', 'category', '主分类', '分类', '分类id'],
  highlight: ['highlight', '简介', '亮点', '介绍'],
  note: ['note', '备注', '补充'],
  estimatedDuration: ['estimatedduration', 'duration', '建议停留', '停留时长', '停留', '停留分钟', '分钟'],
  durationBasis: ['durationbasis', '停留依据'],
  name_local: ['name_local', '当地名', '当地文字名', '外文名', '俄文名'],
  name_en: ['name_en', '英文名', '英文', '国际名'],
  shortLabel: ['shortlabel', '小卡短名'],
  shortNote: ['shortnote', '小卡短签'],
  aliases: ['aliases', '别名', '别名列表'],
  tags: ['tags', '标签'],
  openCalendar: ['opencalendar', '开放时间'],
  ticket: ['ticket', '票价'],
  url: ['url', '官网', '网址', '链接', 'website'],
  amapPoiId: ['amappoiid', 'amap_id', 'amap', '高德id', '高德poi', '高德poiid'],
  osmId: ['osmid', 'osm_id', 'osm', 'osm id'],
};

function buildHeaderLookup(headers) {
  const lookup = new Map();
  for (const h of headers) lookup.set(String(h).trim().toLowerCase(), h);
  const out = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const a of aliases) {
      const real = lookup.get(a.toLowerCase());
      if (real !== undefined) { out[field] = real; break; }
    }
  }
  return out;
}

export function parseCsvText(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const rows = [];
  let row = [], cell = '', inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; }
        else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') { inQuotes = true; continue; }
    if (ch === ',') { row.push(cell); cell = ''; continue; }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => String(c).trim() !== '')) rows.push(row);
      row = [];
      continue;
    }
    cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    if (row.some((c) => String(c).trim() !== '')) rows.push(row);
  }
  if (!rows.length) return [];
  const headers = rows[0].map((h) => String(h).trim());
  return rows.slice(1).map((cells) => {
    const obj = {};
    headers.forEach((h, idx) => { if (h) obj[h] = cells[idx] !== undefined ? String(cells[idx]).trim() : ''; });
    return obj;
  });
}

export function normalizeImportRowShape(raw = {}) {
  if (!raw || typeof raw !== 'object') return {};
  // 支持「导出公共提案」包装：{ proposalVersion, place: {...} } 或直接 place 对象
  const src = raw.place && typeof raw.place === 'object' && !Array.isArray(raw.place) ? { ...raw.place } : { ...raw };
  if (Array.isArray(raw.facts)) {
    // 提案自带事实证据：duration 折算为 estimatedDuration，openCalendar/ticket 若点位缺失则带入
    for (const f of raw.facts) {
      if (!f || !f.field || f.value === undefined || f.value === 'unknown') continue;
      if (f.field === 'duration' && src.estimatedDuration === undefined) { src.estimatedDuration = f.value; src.durationBasis = src.durationBasis || 'estimate'; }
      if (f.field === 'openCalendar' && src.openCalendar === undefined) src.openCalendar = f.value;
      if (f.field === 'ticket' && src.ticket === undefined) src.ticket = f.value;
    }
  }
  const keys = Object.keys(src);
  const map = buildHeaderLookup(keys);
  const out = {};
  // 先拷贝已识别的规范键
  for (const [field, realKey] of Object.entries(map)) {
    const val = src[realKey];
    if (val !== undefined && val !== null && val !== '') out[field] = val;
  }
  // 再合并未在别名表覆盖到的规范小写键（如 aliases/tags/highlight 等）
  for (const k of ['name', 'city', 'lat', 'lon', 'type', 'categoryId', 'highlight', 'note', 'aliases', 'tags', 'estimatedDuration', 'durationBasis', 'name_local', 'name_en', 'shortLabel', 'shortNote', 'url', 'openCalendar', 'ticket', 'datum', 'externalRefs', 'coords', 'pending', 'confidence']) {
    if (src[k] !== undefined && src[k] !== null && src[k] !== '' && out[k] === undefined) out[k] = src[k];
  }
  // category 列允许写中文分类名（如「餐饮美食」）自动解析为 categoryId
  if (out.categoryId) {
    const cRaw = String(out.categoryId).trim();
    const node = CATEGORY_NODES.find((n) => n.id === cRaw || n.label === cRaw);
    if (node) out.categoryId = node.id;
  }
  // 坐标串合并列自动拆分
  if ((out.lat === undefined || out.lon === undefined) && typeof out.coords === 'string') {
    const p = parseCoordinatePairText(out.coords);
    if (p) { out.lat = p.lat; out.lon = p.lon; }
  }
  // 外部平台 ID 列归一为 externalRefs
  const refs = { ...(out.externalRefs || {}) };
  if (out.amapPoiId) refs.amap = String(out.amapPoiId).trim();
  if (out.osmId) refs.osm = String(out.osmId).trim();
  if (Object.keys(refs).length) out.externalRefs = refs;
  delete out.amapPoiId;
  delete out.osmId;
  return out;
}

function kmlXmlToDraftRows(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const gj = toGeoJSON.kml(doc);
  const rows = [];
  for (const f of (gj && gj.features) || []) {
    if (!f || !f.geometry || f.geometry.type !== 'Point' || !Array.isArray(f.geometry.coordinates)) continue;
    const [lon, lat] = f.geometry.coordinates.map(Number);
    const props = f.properties || {};
    const row = normalizeImportRowShape({ ...props, lat, lon });
    if (row.name) rows.push(row);
  }
  return rows;
}

export function parsePlacesText(text, format = 'csv') {
  const fmt = String(format || 'csv').toLowerCase();
  if (fmt === 'json') {
    const doc = JSON.parse(text);
    const list = Array.isArray(doc) ? doc : (Array.isArray(doc?.points) ? doc.points : (Array.isArray(doc?.items) ? doc.items : null));
    if (!list) throw new Error('JSON 顶层须为数组或含 points/items 数组的对象');
    return list.map((x) => normalizeImportRowShape(x)).filter((x) => x.name || x.coords || x.lat !== undefined);
  }
  if (fmt === 'geojson') {
    const doc = JSON.parse(text);
    const rows = [];
    for (const f of doc.features || []) {
      if (!f?.geometry || f.geometry.type !== 'Point') continue;
      const [lon, lat] = f.geometry.coordinates;
      rows.push(normalizeImportRowShape({ ...(f.properties || {}), lat: Number(lat), lon: Number(lon) }));
    }
    return rows.filter((r) => r.name);
  }
  if (fmt === 'csv') {
    return parseCsvText(text).map((r) => normalizeImportRowShape(r)).filter((r) => Object.keys(r).length > 0);
  }
  if (fmt === 'kml') return kmlXmlToDraftRows(text);
  throw new Error(`不支持的导入格式：${fmt}`);
}

export function loadImportRows(filePath, formatOverride = '') {
  const p = resolve(filePath);
  if (!existsSync(p)) throw new Error(`导入文件不存在：${p}`);
  const ext = (formatOverride || extname(p).slice(1)).toLowerCase();
  if (ext === 'kmz') return kmlXmlToDraftRows(extractFirstKmlFromKmz(readFileSync(p)));
  return parsePlacesText(readFileSync(p, 'utf8'), ext === 'json' ? 'json' : ext === 'geojson' ? 'geojson' : ext === 'kml' ? 'kml' : 'csv');
}

/**
 * 可选高德 POI 补全（K1）：只对缺坐标的行按「名称 + 城市」查高德 Web 服务关键字搜索 v5/place/text。
 * - Key 只从参数 apiKey 传入（CLI 从环境变量读取，绝不打印）；fetchImpl 可注入便于单测零网络验证；
 * - 结果坐标 GCJ-02 经 gcj2wgs 转 WGS84；带本地磁盘缓存避免重复消耗配额；保留名称与分类建议，不覆盖用户已有字段。
 */
export async function enrichRowsWithAmap(rows = [], { apiKey, fetchImpl = globalThis.fetch, cacheFile = '', sleepMs = 200 } = {}) {
  if (!apiKey || !String(apiKey).trim()) throw new Error('未提供高德 Web 服务 Key（环境变量 AMAP_WEB_SERVICE_KEY）');
  const key = String(apiKey).trim();
  const doFetch = fetchImpl;
  const cache = cacheFile && existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  let dirtyCache = false;
  let fetchedCount = 0;
  const out = [];

  for (const row of rows) {
    const hasCoord = Number.isFinite(Number(row.lat)) && Number.isFinite(Number(row.lon)) && !(Number(row.lat) === 0 && Number(row.lon) === 0);
    if (hasCoord || !row.name) { out.push(row); continue; }
    const cacheKey = `${row.name}|${row.city || ''}`;
    let hit = Object.prototype.hasOwnProperty.call(cache, cacheKey) ? cache[cacheKey] : null;
    if (!hit) {
      const u = new URL('https://restapi.amap.com/v5/place/text');
      u.searchParams.set('key', key);
      u.searchParams.set('keywords', String(row.name));
      if (row.city) { u.searchParams.set('region', String(row.city)); u.searchParams.set('city_limit', 'true'); }
      u.searchParams.set('offset', '5');
      u.searchParams.set('page', '1');
      u.searchParams.set('extensions', 'base');
      try {
        const res = await doFetch(u.toString(), { signal: AbortSignal.timeout(8000) });
        const data = await res.json();
        if (data && data.status === '1' && Array.isArray(data.pois) && data.pois.length) {
          const poi = data.pois.find((p) => p && p.location) || data.pois[0];
          if (poi && poi.location) {
            const [gLon, gLat] = String(poi.location).split(',').map(Number);
            if (Number.isFinite(gLat) && Number.isFinite(gLon)) {
              const [wLat, wLon] = gcj2wgs(gLat, gLon);
              hit = { lat: Math.round(wLat * 1e7) / 1e7, lon: Math.round(wLon * 1e7) / 1e7, amapId: poi.id ? String(poi.id) : '' };
            }
          }
        }
        hit = hit || { empty: true };
        if (data && data.status === '0') hit.error = String(data.info || 'amap error').slice(0, 60);
      } catch {
        // 网络失败不写缓存，下次可重试
        out.push({ ...row, _amapWarning: '高德补全网络超时/失败，已保留原始行' });
        continue;
      }
      cache[cacheKey] = hit;
      dirtyCache = true;
      fetchedCount++;
      if (sleepMs > 0) await new Promise((r) => setTimeout(r, sleepMs));
    }
    if (hit && hit.lat !== undefined && hit.lon !== undefined) {
      const merged = { ...row, lat: hit.lat, lon: hit.lon };
      if (hit.amapId) merged.externalRefs = { ...(row.externalRefs || {}), amap: hit.amapId };
      out.push(merged);
    } else {
      out.push({ ...row, _amapWarning: hit?.error ? `高德未命中（${hit.error}）` : '高德未搜到该名称，需手动补坐标' });
    }
  }

  if (dirtyCache && cacheFile) {
    mkdirSync(dirname(resolve(cacheFile)), { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(cache, null, 2) + '\n', 'utf8');
  }
  return { rows: out, fetchedCount };
}
