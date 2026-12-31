// 外部点位搜索与坐标解析服务端代理（K1：高德 Key 只在服务端、Nominatim 全站 1 req/s 限流 + 缓存 + 熔断、Overpass 周边、链接防 SSRF）
// 设计红线：
//  - 外部在线检索/逆地理/链接解析必须登录（requireUser），防匿名公网滥用本站 IP 与高德配额；本机点位库搜索与地图选点不需要它；
//  - 所有外部请求走服务端 fetch（可由 createApp opts.fetchImpl 注入 mock 供测试），上游密钥绝不回传给前端或写日志；
//  - 所有返回给客户端的坐标恒为 WGS84（高德返回 GCJ-02 在服务端即转 WGS84，高德 around/reverse 入参在服务端转 GCJ-02）；
//  - 上游连续失败 4 次熔断 60 秒并返回 degraded 标记（HTTP 200 软降级，客户端无感回退本地/地图选点）。
import { requireUser } from '../plugins/auth.js';
import { wgs2gcj, gcj2wgs } from '../../src/domain/geo/coords.js';
import { haversineMeters } from '../../src/domain/place/place-merge.js';
import { countryForCity, getCityInfo } from '../../src/domain/place/city-registry.js';
import {
  parseMapLinkOrCoords, isAllowedMapLinkUrl, extractCoordsFromText,
  osmTagsToCandidateFields, amapTypeToCategory, mergePlaceCandidates,
} from '../../src/domain/place/place-sources.js';

const NOMINATIM_UA = 'NiumaTravelMap/2.0 (+https://julyyunna.art)';
const COUNTRY_CODE_CN = { cn: '中国', ru: '俄罗斯', kz: '哈萨克斯坦', ge: '格鲁吉亚', tr: '土耳其' };

export function createRateSpacer({ intervalMs = 1050, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let nextAt = 0;
  return {
    async acquire(maxQueueWaitMs = 1500) {
      const t = now();
      const slot = Math.max(t, nextAt);
      const wait = slot - t;
      if (wait > maxQueueWaitMs) return { ok: false, waitMs: wait };
      nextAt = slot + intervalMs;
      if (wait > 0) await sleep(wait);
      return { ok: true, waitedMs: wait };
    },
  };
}

// 短链解析响应体限量读取：优先走 ReadableStream 增量读，累计 maxBytes 即 cancel 不再全量进内存（白名单超大页面防内存暴涨）；
// 无 getReader 的回退分支才整读再截断。maxBytes 截断多字节 UTF-8 末尾半个字符时 toString('utf8') 替换为 U+FFFD，不影响坐标正则提取。
export async function readTextCapped(res, maxBytes = 250_000) {
  if (res && res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    try {
      const chunks = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        chunks.push(value);
        total += value.byteLength;
        if (total >= maxBytes) {
          try { await reader.cancel(); } catch { /* 取消失败不影响已收集字节 */ }
          break;
        }
      }
      return Buffer.concat(chunks.map((c) => Buffer.from(c)), total).subarray(0, maxBytes).toString('utf8');
    } finally {
      try { if (typeof reader.releaseLock === 'function') reader.releaseLock(); } catch { /* 忽略 */ }
    }
  }
  return String(await res.text()).slice(0, maxBytes);
}

function createCircuitBreaker({ threshold = 4, cooldownMs = 60_000, now = () => Date.now() } = {}) {
  const states = new Map();
  return {
    isOpen(key) {
      const s = states.get(key);
      return !!(s && s.openUntil && s.openUntil > now());
    },
    onSuccess(key) { states.set(key, { failures: 0, openUntil: 0 }); },
    onFailure(key) {
      const s = states.get(key) || { failures: 0, openUntil: 0 };
      s.failures += 1;
      if (s.failures >= threshold) { s.openUntil = now() + cooldownMs; s.failures = 0; }
      states.set(key, s);
    },
  };
}

export function registerPlaceLookupRoutes(app, { config = {}, fetchImpl, now = () => Date.now(), sleepImpl } = {}) {
  const doFetch = fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  const sleep = sleepImpl || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const timeoutMs = Math.max(1500, Math.min(10_000, Number(config.placeLookupTimeoutMs) || 4500));
  const amapKey = String(config.amapWebServiceKey || config.amapWebKey || '').trim();
  const amapBase = String(config.amapBaseUrl || 'https://restapi.amap.com').replace(/\/+$/, '');
  const nominatimBase = String(config.nominatimBaseUrl || 'https://nominatim.openstreetmap.org').replace(/\/+$/, '');
  const overpassUrl = String(config.overpassUrl || 'https://overpass-api.de/api/interpreter');

  // 内存 TTL 缓存（上限 600 键，防内存膨胀）
  const cache = new Map();
  function cacheGet(k) {
    const e = cache.get(k);
    if (!e) return undefined;
    if (e.expiresAt <= now()) { cache.delete(k); return undefined; }
    return e.value;
  }
  function cacheSet(k, value, ttlMs) {
    if (cache.size >= 600) {
      const firstKey = cache.keys().next().value;
      cache.delete(firstKey);
    }
    cache.set(k, { value, expiresAt: now() + ttlMs });
  }

  // 每用户滑动窗口限流（默认 30 次/分钟，保护公共上游配额与额度）
  const perUserHits = new Map();
  const perUserPerMin = Math.max(5, Number(config.placeLookupPerUserPerMin) || 30);
  function checkUserRate(userId) {
    const t = now();
    const list = (perUserHits.get(userId) || []).filter((ts) => t - ts < 60_000);
    if (list.length >= perUserPerMin) { perUserHits.set(userId, list); return false; }
    list.push(t);
    perUserHits.set(userId, list);
    if (perUserHits.size > 5000) {
      for (const [k, v] of perUserHits) if (!v.some((ts) => t - ts < 60_000)) perUserHits.delete(k);
    }
    return true;
  }

  // 高德全局日配额熔断上限（防程序 bug 烧光 Key 额度，默认每日 500 次，可用环境变量覆盖）
  let amapDayKey = '', amapDayCount = 0;
  const amapDailyCap = Math.max(20, Number(config.amapPlaceDailyCap) || 500);
  function bumpAmapDaily() {
    const d = new Date(now()).toISOString().slice(0, 10);
    if (d !== amapDayKey) { amapDayKey = d; amapDayCount = 0; }
    amapDayCount += 1;
    return amapDayCount <= amapDailyCap;
  }

  const breaker = createCircuitBreaker({ now });
  const nominatimGate = createRateSpacer({ intervalMs: 1050, now, sleep });

  async function fetchJson(url, opts = {}) {
    const res = await doFetch(url, { ...opts, signal: AbortSignal.timeout(timeoutMs) });
    if (!res || !res.ok) throw Object.assign(new Error(`上游 HTTP ${res ? res.status : 0}`), { status: res ? res.status : 0 });
    return res.json();
  }

  function mapAmapPoi(p) {
    if (!p || !p.location) return null;
    const [gLon, gLat] = String(p.location).split(',').map(Number);
    if (!Number.isFinite(gLat) || !Number.isFinite(gLon)) return null;
    const [wLat, wLon] = gcj2wgs(gLat, gLon);
    const cat = amapTypeToCategory(p.type);
    const name = String(p.name || '').trim();
    if (!name) return null;
    const cand = {
      name,
      lat: Math.round(wLat * 1e7) / 1e7,
      lon: Math.round(wLon * 1e7) / 1e7,
      type: cat.type,
      categoryId: cat.categoryId,
      provider: '高德',
      providerId: 'amap',
      externalRefs: p.id ? { amap: String(p.id) } : {},
    };
    const addr = typeof p.address === 'string' ? p.address.trim() : (Array.isArray(p.address) ? '' : '');
    if (addr) cand.address = addr.slice(0, 120);
    const biz = p.business && typeof p.business === 'object' ? p.business : {};
    if (biz.opentime2 || biz.opentime_week) cand.hours = String(biz.opentime2 || biz.opentime_week).slice(0, 80);
    return cand;
  }

  async function searchAmap({ q, city, nearLat, nearLon }) {
    const ck = `amap:search:${q}|${city || ''}`;
    const hit = cacheGet(ck);
    if (hit) return { candidates: hit, cached: true };
    if (breaker.isOpen('amap')) return { candidates: [], degraded: true, error: '高德服务暂时冷却中' };
    if (!bumpAmapDaily()) return { candidates: [], degraded: true, error: '已达到本站每日高德搜索保护上限' };
    try {
      const u = new URL(`${amapBase}/v5/place/text`);
      u.searchParams.set('key', amapKey);
      u.searchParams.set('keywords', q);
      if (city) { u.searchParams.set('region', city); u.searchParams.set('city_limit', 'true'); }
      else if (Number.isFinite(nearLat) && Number.isFinite(nearLon)) {
        const [glat, glon] = wgs2gcj(nearLat, nearLon);
        u.searchParams.set('location', `${glon},${glat}`);
      }
      u.searchParams.set('offset', '10');
      u.searchParams.set('page', '1');
      const data = await fetchJson(u.toString());
      if (!data || data.status !== '1') throw new Error(String((data && data.info) || 'amap status error'));
      const list = (data.pois || []).map(mapAmapPoi).filter(Boolean);
      cacheSet(ck, list, 24 * 3600 * 1000);
      breaker.onSuccess('amap');
      return { candidates: list };
    } catch (e) {
      breaker.onFailure('amap');
      return { candidates: [], error: '高德搜索暂时不可用' };
    }
  }

  function mapNominatimItem(it) {
    if (!it || !Number.isFinite(Number(it.lat)) || !Number.isFinite(Number(it.lon))) return null;
    const nd = it.namedetails || {};
    const tags = { ...(it.extratags || {}) };
    const localName = it.localname || it.name || String(it.display_name || '').split(',')[0].trim();
    const zhName = nd['name:zh'] || nd['zh-Hans'] || '';
    const enName = nd['name:en'] || (it.name !== localName ? it.name : '') || '';
    const addr = it.address || {};
    const cc = String(addr.country_code || '').toLowerCase();
    const cityGuess = addr.city || addr.town || addr.municipality || addr.county || '';
    const cand = {
      name: zhName || localName,
      lat: Number(it.lat),
      lon: Number(it.lon),
      provider: 'OSM',
      providerId: 'osm',
      externalRefs: { ...(it.osm_type && it.osm_id ? { osm: `${it.osm_type}/${it.osm_id}` } : {}), ...(osmTagsToCandidateFields(tags).externalRefs || {}) },
    };
    const mapped = osmTagsToCandidateFields(tags);
    if (mapped.categoryId) { cand.categoryId = mapped.categoryId; cand.type = mapped.type; }
    if (mapped.hours) cand.hours = mapped.hours;
    if (mapped.url) cand.url = mapped.url;
    if (localName && localName !== cand.name) cand.name_local = localName;
    else if (nd['name:ru'] && nd['name:ru'] !== cand.name) cand.name_local = nd['name:ru'];
    if (enName) cand.name_en = enName;
    if (cityGuess) cand.city = String(cityGuess).slice(0, 40);
    if (cc && COUNTRY_CODE_CN[cc]) cand.country = COUNTRY_CODE_CN[cc];
    if (addr.road || addr.suburb) cand.address = [addr.road, addr.house_number].filter(Boolean).join(' ').slice(0, 120);
    if (!cand.type) { cand.type = '地标'; cand.categoryId = cand.categoryId || 'sight.landmark'; }
    return cand;
  }

  async function searchNominatim({ q, nearLat, nearLon }) {
    const ck = `osm:search:${q}|${Number.isFinite(nearLat) ? nearLat.toFixed(2) + ',' + nearLon.toFixed(2) : ''}`;
    const hit = cacheGet(ck);
    if (hit) return { candidates: hit, cached: true };
    if (breaker.isOpen('nominatim')) return { candidates: [], degraded: true, error: 'OpenStreetMap 搜索暂时冷却中' };
    const slot = await nominatimGate.acquire(1500);
    if (!slot.ok) return { candidates: [], degraded: true, error: '外部搜索排队较多，请稍后再试' };
    try {
      const u = new URL(`${nominatimBase}/search`);
      u.searchParams.set('q', q);
      u.searchParams.set('format', 'jsonv2');
      u.searchParams.set('limit', '8');
      u.searchParams.set('addressdetails', '1');
      u.searchParams.set('extratags', '1');
      u.searchParams.set('namedetails', '1');
      if (Number.isFinite(nearLat) && Number.isFinite(nearLon)) {
        u.searchParams.set('viewbox', `${(nearLon - 0.25).toFixed(4)},${(nearLat + 0.2).toFixed(4)},${(nearLon + 0.25).toFixed(4)},${(nearLat - 0.2).toFixed(4)}`);
        u.searchParams.set('bounded', '0');
      }
      const data = await fetchJson(u.toString(), { headers: { 'User-Agent': NOMINATIM_UA } });
      const list = (Array.isArray(data) ? data : []).map(mapNominatimItem).filter(Boolean);
      cacheSet(ck, list, 30 * 24 * 3600 * 1000); // 遵守 OSM 缓存政策：结果缓存
      breaker.onSuccess('nominatim');
      return { candidates: list };
    } catch {
      breaker.onFailure('nominatim');
      return { candidates: [], error: 'OpenStreetMap 搜索暂时不可用' };
    }
  }

  async function searchAmapById(poiId) {
    const ck = `amap:id:${poiId}`;
    const hit = cacheGet(ck);
    if (hit) return hit;
    const u = new URL(`${amapBase}/v5/place/detail`);
    u.searchParams.set('key', amapKey);
    u.searchParams.set('id', poiId);
    const data = await fetchJson(u.toString());
    if (!data || data.status !== '1' || !Array.isArray(data.pois) || !data.pois.length) throw new Error('未查到该高德地点');
    const cand = mapAmapPoi(data.pois[0]);
    if (cand) cacheSet(ck, cand, 24 * 3600 * 1000);
    return cand;
  }

  function guardQuery(req, reply) {
    if (!requireUser(req, reply)) return false;
    if (!doFetch) { reply.code(503).send({ error: '服务端未启用网络请求能力' }); return false; }
    if (!checkUserRate(req.user.id)) { reply.code(429).send({ error: '操作太频繁，请一分钟后再试（也可直接用地图选点建点）' }); return false; }
    return true;
  }

  function parseNear(query) {
    const lat = Number(query?.nearLat), lon = Number(query?.nearLon);
    return (query?.nearLat !== undefined && query?.nearLon !== undefined && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180)
      ? { lat, lon } : null;
  }

  // 状态（不泄露 Key，只告诉前端高德在线源是否已配置）
  app.get('/api/v1/place-lookup/status', async () => ({
    amapConfigured: !!amapKey,
    onlineSearchAvailable: true,
    note: amapKey ? '高德与 OpenStreetMap 在线检索已启用' : '未配置高德 Web 服务 Key：国内在线检索走 OpenStreetMap，可地图选点与链接解析建点',
  }));

  // 统一搜索：inChina=1 且配了高德 → 高德优先 + OSM 合并去重；未配 Key 自动回退 OSM；prefer=amap|osm 强制单一源
  app.get('/api/v1/place-lookup/search', async (req, reply) => {
    if (!guardQuery(req, reply)) return;
    const q = String(req.query?.q || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
    if (q.length < 1) return reply.code(400).send({ error: '请输入搜索关键词（至少 1 个字）' });
    const city = String(req.query?.city || '').trim().slice(0, 40);
    const inChina = String(req.query?.inChina || '') === '1' || countryForCity(city) === '中国';
    const prefer = String(req.query?.prefer || 'auto');
    const near = parseNear(req.query);

    const sources = {};
    const lists = [];
    let amapCount = 0;
    const wantAmap = prefer === 'amap' || (prefer === 'auto' && (inChina || !!amapKey && String(req.query?.prefer || '') === 'amap'));
    if (wantAmap) {
      if (!amapKey) {
        sources.amap = { configured: false, count: 0, note: '未配置高德 Web 服务 Key' };
        if (prefer === 'amap') return { candidates: [], sources, degraded: true, message: '尚未配置高德 Web 服务 Key，可改用地图选点或 OSM 搜索' };
      } else {
        const r = await searchAmap({ q, city, nearLat: near?.lat, nearLon: near?.lon });
        sources.amap = { configured: true, count: r.candidates.length, ...(r.cached ? { cached: true } : {}), ...(r.error ? { error: r.error } : {}) };
        amapCount = r.candidates.length;
        if (r.candidates.length) lists.push(r.candidates);
      }
    }

    const wantOsm = prefer === 'osm' || prefer === 'auto';
    if (wantOsm) {
      const osmOnlyWhenAmapEmpty = prefer === 'auto' && amapKey && amapCount >= 3;
      // 高德已给出充足结果（≥3 条）时不额外请求 Nominatim（省公共配额）；结果少或无结果时用 OSM 补充合并
      if (!osmOnlyWhenAmapEmpty) {
        const r = await searchNominatim({ q, nearLat: near?.lat, nearLon: near?.lon });
        sources.osm = { count: r.candidates.length, ...(r.cached ? { cached: true } : {}), ...(r.error ? { error: r.error } : {}) };
        if (r.candidates.length) lists.push(r.candidates);
      } else {
        sources.osm = { skipped: 'amap-sufficient', count: 0 };
      }
    }

    return { candidates: mergePlaceCandidates(lists), sources, inChina, attribution: '搜索数据含 © OpenStreetMap contributors 及高德地图（按来源角标区分）' };
  });

  // 周边 POI 吸附（「Places near this pin」：点坐标附近的真实店名/景点供一键选用）
  app.get('/api/v1/place-lookup/nearby', async (req, reply) => {
    if (!guardQuery(req, reply)) return;
    const lat = Number(req.query?.lat), lon = Number(req.query?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return reply.code(400).send({ error: '坐标非法' });
    const inChina = String(req.query?.inChina || '') === '1';
    const radius = Math.max(30, Math.min(300, Number(req.query?.radius) || 100));

    if (inChina && amapKey) {
      const ck = `amap:near:${lat.toFixed(4)},${lon.toFixed(4)},${radius}`;
      const hit = cacheGet(ck);
      if (hit) return { candidates: hit, provider: '高德', cached: true };
      if (!breaker.isOpen('amap') && bumpAmapDaily()) {
        try {
          const [gLat, gLon] = wgs2gcj(lat, lon);
          const u = new URL(`${amapBase}/v5/place/around`);
          u.searchParams.set('key', amapKey);
          u.searchParams.set('location', `${gLon},${gLat}`);
          u.searchParams.set('radius', String(radius));
          u.searchParams.set('offset', '15');
          u.searchParams.set('page', '1');
          u.searchParams.set('extensions', 'base');
          const data = await fetchJson(u.toString());
          if (data && data.status === '1' && Array.isArray(data.pois)) {
            const list = data.pois.map(mapAmapPoi).filter(Boolean)
              .map((c) => ({ ...c, distanceMeters: haversineMeters(lat, lon, c.lat, c.lon) }))
              .sort((a, b) => (a.distanceMeters ?? 99999) - (b.distanceMeters ?? 99999)).slice(0, 12);
            cacheSet(ck, list, 10 * 60 * 1000);
            breaker.onSuccess('amap');
            return { candidates: list, provider: '高德' };
          }
        } catch { breaker.onFailure('amap'); /* 降级 Overpass */ }
      }
    }

    // Overpass 周边吸附（小半径 around 查询，带超时，不扫全图）
    const ckO = `ovp:near:${lat.toFixed(4)},${lon.toFixed(4)},${radius}`;
    const hitO = cacheGet(ckO);
    if (hitO) return { candidates: hitO, provider: 'OSM', cached: true };
    if (breaker.isOpen('overpass')) return { candidates: [], provider: 'OSM', degraded: true };
    try {
      const ql = `[out:json][timeout:5];(node(around:${radius},${lat.toFixed(6)},${lon.toFixed(6)})["name"];way(around:${radius},${lat.toFixed(6)},${lon.toFixed(6)})["name"];);out center 20;`;
      const body = new URLSearchParams({ data: ql }).toString();
      const data = await fetchJson(overpassUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': NOMINATIM_UA }, body });
      const out = [];
      for (const el of data?.elements || []) {
        const la = el.type === 'node' ? Number(el.lat) : Number(el.center?.lat);
        const lo = el.type === 'node' ? Number(el.lon) : Number(el.center?.lon);
        if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
        const tags = el.tags || {};
        const name = String(tags.name || '').trim();
        if (!name) continue;
        const mapped = osmTagsToCandidateFields(tags);
        const catType = mapped.categoryId ? mapped.type : '地标';
        const cand = {
          name, lat: la, lon: lo, type: catType, categoryId: mapped.categoryId || 'sight.landmark',
          provider: 'OSM', providerId: 'overpass',
          externalRefs: { osm: `${el.type}/${el.id}` },
          distanceMeters: haversineMeters(lat, lon, la, lo),
        };
        if (mapped.hours) cand.hours = mapped.hours;
        out.push(cand);
      }
      out.sort((a, b) => (a.distanceMeters ?? 99999) - (b.distanceMeters ?? 99999));
      const top = out.slice(0, 12);
      cacheSet(ckO, top, 10 * 60 * 1000);
      breaker.onSuccess('overpass');
      return { candidates: top, provider: 'OSM' };
    } catch {
      breaker.onFailure('overpass');
      return { candidates: [], provider: 'OSM', degraded: true, error: '周边地点查询暂时不可用，可手动输入名称或直接保存坐标点' };
    }
  });

  // 逆地理（地图长按/点选空白处给坐标补一个地点名称/地址建议；失败返回空对象由前端手输）
  app.get('/api/v1/place-lookup/reverse', async (req, reply) => {
    if (!guardQuery(req, reply)) return;
    const lat = Number(req.query?.lat), lon = Number(req.query?.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return reply.code(400).send({ error: '坐标非法' });
    const inChina = String(req.query?.inChina || '') === '1';
    if (inChina && amapKey) {
      try {
        const [gLat, gLon] = wgs2gcj(lat, lon);
        const u = new URL(`${amapBase}/v3/geocode/reverse`);
        u.searchParams.set('key', amapKey);
        u.searchParams.set('location', `${gLon},${gLat}`);
        u.searchParams.set('extensions', 'base');
        const data = await fetchJson(u.toString());
        if (data && data.status === '1' && data.regeocode) {
          const r = data.regeocode;
          const comp = r.addressComponent || {};
          return { name: '', address: String(r.formatted_address || ''), city: String(comp.city || comp.province || ''), country: '中国', provider: '高德' };
        }
      } catch { /* 回退 OSM */ }
    }
    const ck = `osm:rev:${lat.toFixed(5)},${lon.toFixed(5)}`;
    const hit = cacheGet(ck);
    if (hit) return { ...hit, cached: true };
    const slot = await nominatimGate.acquire(1500);
    if (!slot.ok) return { name: '', address: '', degraded: true };
    try {
      const u = new URL(`${nominatimBase}/reverse`);
      u.searchParams.set('lat', String(lat));
      u.searchParams.set('lon', String(lon));
      u.searchParams.set('format', 'jsonv2');
      u.searchParams.set('zoom', '18');
      u.searchParams.set('addressdetails', '1');
      const data = await fetchJson(u.toString(), { headers: { 'User-Agent': NOMINATIM_UA } });
      const addr = data?.address || {};
      const out = {
        name: String(data?.name || addr.amenity || addr.shop || addr.tourism || addr.building || '').slice(0, 120),
        address: String(data?.display_name || '').slice(0, 180),
        city: String(addr.city || addr.town || addr.county || '').slice(0, 40),
        country: COUNTRY_CODE_CN[String(addr.country_code || '').toLowerCase()] || '',
        provider: 'OSM',
      };
      cacheSet(ck, out, 30 * 24 * 3600 * 1000);
      return out;
    } catch { return { name: '', address: '' }; }
  });

  // 粘贴地图链接解析（纯本地坐标提取零网络；短链白名单内手动跟随跳转最多 3 跳且每跳核域名与重定向目标，绝不触内网）
  app.post('/api/v1/place-lookup/resolve-link', { bodyLimit: 16 * 1024 }, async (req, reply) => {
    if (!guardQuery(req, reply)) return;
    const raw = String(req.body?.url || req.body?.text || '').trim();
    if (!raw || raw.length > 800) return reply.code(400).send({ error: '链接或坐标文本为空或过长' });
    const parsed = parseMapLinkOrCoords(raw);
    if (parsed.kind === 'coords') {
      return { kind: 'coords', candidate: { name: '', lat: parsed.lat, lon: parsed.lon, provider: parsed.provider || '链接坐标', convertedFrom: parsed.convertedFrom || null } };
    }
    if (parsed.kind === 'amap-poi') {
      if (amapKey) {
        try {
          const cand = await searchAmapById(parsed.poiId);
          if (cand) return { kind: 'coords', candidate: cand };
        } catch { /* 落回 poiId 提示 */ }
      }
      return { kind: 'amap-poi-id', poiId: parsed.poiId, message: amapKey ? '未查到该高德 POI，请改用手动选点' : '该高德链接只含地点 ID：配置高德 Key 可自动展开，或改用地图选点' };
    }
    if (parsed.kind !== 'redirect' || !isAllowedMapLinkUrl(parsed.url)) {
      return { kind: 'unsupported', message: '暂不支持解析该链接（支持高德/Google 含坐标链接、地图短链与直接粘贴经纬度）' };
    }

    let curUrl = parsed.url;
    for (let hop = 0; hop < 4; hop++) {
      if (!isAllowedMapLinkUrl(curUrl)) return reply.code(400).send({ error: '链接跳转到非允许地图域名，已拦截' });
      let res;
      try {
        res = await doFetch(curUrl, { method: hop === 0 ? 'GET' : 'GET', redirect: 'manual', headers: { 'User-Agent': NOMINATIM_UA }, signal: AbortSignal.timeout(6000) });
      } catch { return { kind: 'unsupported', message: '短链解析网络超时，可直接打开链接后复制含坐标的网址再试' }; }
      const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : null;
      if (loc && res.status >= 300 && res.status < 400) {
        const nextUrl = new URL(loc, curUrl).toString();
        // 跳转目标里直接带坐标时无需再请求即可解析
        const cLoc = parseMapLinkOrCoords(nextUrl);
        if (cLoc.kind === 'coords') {
          return { kind: 'coords', candidate: { name: '', lat: cLoc.lat, lon: cLoc.lon, provider: cLoc.provider || '短链解析', convertedFrom: cLoc.convertedFrom || null } };
        }
        if (!isAllowedMapLinkUrl(nextUrl)) return { kind: 'unsupported', message: '短链跳转目标域名不在白名单，已安全拦截' };
        curUrl = nextUrl;
        continue;
      }
      if (res && res.ok && (typeof res.text === 'function' || (res.body && typeof res.body.getReader === 'function'))) {
        const html = await readTextCapped(res, 250_000);
        const fromText = extractCoordsFromText(html);
        const finalUrl = (res.url && isAllowedMapLinkUrl(res.url)) ? res.url : curUrl;
        const fromFinal = extractCoordsFromText(finalUrl);
        const c = fromFinal || fromText;
        if (c) return { kind: 'coords', candidate: { name: '', lat: c.lat, lon: c.lon, provider: '短链解析' } };
        const pFinal = parseMapLinkOrCoords(finalUrl);
        if (pFinal.kind === 'amap-poi') {
          if (amapKey) { const cand = await searchAmapById(pFinal.poiId); if (cand) return { kind: 'coords', candidate: cand }; }
          return { kind: 'amap-poi-id', poiId: pFinal.poiId, message: '短链已展开为高德地点 ID，但未配置高德 Key' };
        }
      }
      break;
    }
    return { kind: 'unsupported', message: '未能从该链接解析出坐标（部分高德 App 分享短链需手动打开复制坐标，或直接地图选点）' };
  });
}
