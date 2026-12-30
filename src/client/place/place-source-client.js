// 浏览器侧多源点位搜索客户端（适配 place-lookup 服务端代理 + 本地 PlaceDirectory 即时搜索）
// 交互原则（参考 TREK 已验证实践）：
//  - 边打字联想只查本地库（零网络、零配额、不触发 Nominatim autocomplete 禁令）；
//  - 在线搜索必须由用户点按钮或回车触发；
//  - 本地链接/坐标解析优先在前端零网络完成（游客无登录也能用链接与坐标建点）；只有短链/POI ID 才请求服务端展开。
import { apiFetch } from '../../shared/http.js';
import { getPlaceDirectory } from '../../shared/place-directory.js';
import { parseMapLinkOrCoords } from '../../domain/place/place-sources.js';
import { parseCoordinatePairText } from '../../domain/place/place-draft.js';

export function createPlaceSourceClient({ directory = getPlaceDirectory(), fetchImpl = null } = {}) {
  let statusCache = null;
  let statusCacheAt = 0;

  async function localSearch(q, limit = 5) {
    const s = String(q || '').trim();
    if (!s) return [];
    const list = await directory.search(s, { includeCustom: true });
    return list.slice(0, limit);
  }

  async function onlineStatus({ force = false } = {}) {
    if (!force && statusCache && Date.now() - statusCacheAt < 30_000) return statusCache;
    statusCache = await apiFetch('/api/v1/place-lookup/status', { timeoutMs: 6000, ...(fetchImpl ? { fetchImpl } : {}) });
    statusCacheAt = Date.now();
    return statusCache;
  }

  async function searchOnline(q, { city = '', nearLat, nearLon, inChina = false, prefer = 'auto' } = {}) {
    const params = new URLSearchParams({ q: String(q || '').trim(), prefer });
    if (city) params.set('city', city);
    if (Number.isFinite(nearLat) && Number.isFinite(nearLon)) { params.set('nearLat', String(nearLat)); params.set('nearLon', String(nearLon)); }
    if (inChina) params.set('inChina', '1');
    return apiFetch(`/api/v1/place-lookup/search?${params.toString()}`, { timeoutMs: 16000, ...(fetchImpl ? { fetchImpl } : {}) });
  }

  async function nearby(lat, lon, { inChina = false, radius = 100 } = {}) {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon), radius: String(radius) });
    if (inChina) params.set('inChina', '1');
    return apiFetch(`/api/v1/place-lookup/nearby?${params.toString()}`, { timeoutMs: 15000, ...(fetchImpl ? { fetchImpl } : {}) });
  }

  async function reverse(lat, lon, { inChina = false } = {}) {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
    if (inChina) params.set('inChina', '1');
    return apiFetch(`/api/v1/place-lookup/reverse?${params.toString()}`, { timeoutMs: 12000, ...(fetchImpl ? { fetchImpl } : {}) });
  }

  async function resolveLink(text) {
    const s = String(text || '').trim();
    // 1) 本地直接解析坐标对或含坐标地图链接（离线可用、无需登录、不占配额）
    const local = parseMapLinkOrCoords(s);
    if (local.kind === 'coords') {
      return { kind: 'coords', candidate: { name: '', lat: local.lat, lon: local.lon, provider: local.provider || '粘贴坐标', convertedFrom: local.convertedFrom || null }, local: true };
    }
    // 2) 短链 / 高德 POI 链接：交服务端白名单解析或详情查询
    try {
      const r = await apiFetch('/api/v1/place-lookup/resolve-link', { method: 'POST', body: { url: s }, timeoutMs: 16000, ...(fetchImpl ? { fetchImpl } : {}) });
      return r;
    } catch (e) {
      if (e && e.status === 401) {
        return { kind: 'need-login', message: '展开短链接需要登录；你可以直接粘贴带经纬度的链接文本、输入「纬度, 经度」或点「地图选点」' };
      }
      return { kind: 'unsupported', message: (e && e.message) || '链接解析失败' };
    }
  }

  return { localSearch, onlineStatus, searchOnline, nearby, reverse, resolveLink, parseCoordinatePairText };
}
