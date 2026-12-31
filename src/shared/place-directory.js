// PlaceDirectory：全站点位唯一查询与公共数据加载入口（P2.3）
// 拍板约束（ROADMAP 决定 2/3）：
//  - 公共点位与公共分类只来自 Git 构建产物（data/points.json 已含 data/category-overrides.json 覆盖）与 Git 账本本身，绝不拉在线公共覆盖表；
//  - 数据源 source 与 baseUrl 可注入：未来安卓切「本地打包进 APK + baseUrl 指向腾讯云 API」只需换 source 配置，业务查询接口不变；
//  - 预留个人私有自定义点 customPlacesProvider（P4 CustomPlace `cp_*`）：统一经 get/getById/getAll/query 出口查询，不散写 fetch('./data/points.json')。

import { searchPlaces } from '../domain/place/search-places.js';
import { normalizePlaceDraft, partitionDraftForSources } from '../domain/place/place-draft.js';
import { validatePlaceDraft } from '../domain/place/place-validator.js';
import { findDuplicateCandidates, planNonDestructiveMerge, mergePairKey } from '../domain/place/place-merge.js';
import { formLayoutFor } from '../domain/place/place-schema.js';

export function createHttpPlaceSource({ baseUrl = './', fetchImpl = null } = {}) {
  const base = String(baseUrl || './').endsWith('/') ? String(baseUrl || './') : `${baseUrl}/`;
  const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args));

  async function fetchJson(rel, fallback) {
    const res = await doFetch(base + rel, { credentials: 'same-origin', cache: 'no-store' }); // no-store 防本地包切换界面目录后命中旧 points.json 缓存
    if (!res || !res.ok) {
      if (fallback !== undefined) return fallback;
      throw new Error(`加载公共数据失败：${rel}（HTTP ${res ? res.status : 0}）`);
    }
    return res.json();
  }

  return {
    baseUrl: base,
    loadPoints: () => fetchJson('data/points.json'),
    loadMeta: () => fetchJson('data/meta.json'),
    loadRoutes: () => fetchJson('data/routes.json', []),
    loadRatings: () => fetchJson('data/ratings.json', { items: {} }),
    loadOverlays: () => fetchJson('data/overlays.json', []),
    loadCategoryOverrides: () => fetchJson('data/category-overrides.json', { version: 1, categoryOverrides: {} }),
    loadRegions: () => fetchJson('data/regions.json', null),
    loadTransitMatrix: () => fetchJson('data/transit-matrix.json', null),
  };
}

export function createPlaceDirectory({ source = null, customPlacesProvider = null, baseUrl = './', fetchImpl = null } = {}) {
  const src = source || createHttpPlaceSource({ baseUrl, fetchImpl });
  const cache = new Map(); // key -> Promise
  let customProvider = typeof customPlacesProvider === 'function' ? customPlacesProvider : null;
  let taxonomyIndex = null; // 可选挂载个人分类 index，使 query({ categoryId }) 走生效分类（base + 个人覆盖）
  let overridesMapCache = null;
  const listeners = new Set();
  let draftSeq = 0;

  function once(key, loader) {
    if (!cache.has(key)) {
      const p = Promise.resolve().then(loader).catch((err) => { cache.delete(key); throw err; });
      cache.set(key, p);
    }
    return cache.get(key);
  }

  const directory = {
    get source() { return src; },
    attachTaxonomy(index) { taxonomyIndex = index || null; return directory; },
    setCustomPlacesProvider(fn) { customProvider = typeof fn === 'function' ? fn : null; },

    loadPoints() { return once('points', () => src.loadPoints()); },
    getMeta() { return once('meta', () => src.loadMeta()); },
    getRoutes() { return once('routes', () => src.loadRoutes()); },
    getRatings() { return once('ratings', () => src.loadRatings()); },
    getOverlays() { return once('overlays', () => src.loadOverlays()); },
    getRegions() { return once('regions', () => src.loadRegions()); },
    getTransitMatrix() { return once('transit-matrix', () => src.loadTransitMatrix()); },

    /** Git 公共主分类覆盖账本（data/category-overrides.json 的 { pid: categoryId }） */
    async getCategoryOverrides() {
      if (overridesMapCache) return { ...overridesMapCache };
      const doc = await once('category-overrides', () => src.loadCategoryOverrides());
      const raw = (doc && doc.categoryOverrides) || {};
      const out = {};
      for (const [k, v] of Object.entries(raw)) {
        const cid = typeof v === 'string' ? v : (v && v.categoryId);
        if (typeof cid === 'string' && cid) out[k] = cid;
      }
      overridesMapCache = out;
      return { ...out };
    },

    /** 完整点位列表（默认与 data/points.json 等价 + 已注册的个人自定义点；区域与板块过滤由调用方谓词或 query 参数决定） */
    async getAll({ includeCustom = true } = {}) {
      const baseList = await this.loadPoints();
      const list = Array.isArray(baseList) ? [...baseList] : [];
      if (includeCustom && customProvider) {
        try {
          const extra = await customProvider();
          if (Array.isArray(extra) && extra.length) {
            const existingIds = new Set(list.map((p) => p && p.id));
            for (const c of extra) if (c && c.id && !existingIds.has(c.id)) { list.push(c); existingIds.add(c.id); }
          }
        } catch { /* 自定义点源异常不影响公共点位 */ }
      }
      return list;
    },

    async getMap({ includeCustom = true } = {}) {
      const list = await this.getAll({ includeCustom });
      return new Map(list.filter((p) => p && p.id).map((p) => [p.id, p]));
    },

    async getById(id, opts) {
      const key = String(id || '');
      if (!key) return null;
      const m = await this.getMap(opts);
      return m.get(key) || null;
    },

    /** 生效分类 id：挂载 taxonomyIndex 后走个人分类层，否则用 Git 构建写入的 categoryId */
    getEffectiveCategoryId(p) {
      if (!p) return '';
      if (taxonomyIndex && typeof taxonomyIndex.categoryIdOfPoint === 'function') return taxonomyIndex.categoryIdOfPoint(p);
      return p.categoryId || '';
    },

    /**
     * 条件查询（默认不加任何隐藏过滤，保证 query({}) 与 points.json 全量一致）：
     * city（字符串/数组，'全部'/'全部城市' 忽略）、categoryId（字符串/数组）、type（字符串/数组）、regionId、includePending（默认 true 与原文件一致）
     */
    async query(filter = {}) {
      const list = await this.getAll({ includeCustom: filter.includeCustom !== false });
      const normArr = (v) => (Array.isArray(v) ? v.filter(Boolean) : (v ? [v] : []));
      const cities = normArr(filter.city).filter((c) => c !== '全部' && c !== '全部城市');
      const cats = normArr(filter.categoryId);
      const types = normArr(filter.type);
      const regions = normArr(filter.regionId || filter.region);
      const q = typeof filter.text === 'string' ? filter.text.trim() : '';
      const matchNonText = (p) => {
        if (!p) return false;
        if (filter.includePending === false && p.pending) return false;
        if (cities.length && !cities.includes(p.city)) return false;
        if (types.length && !types.includes(p.type)) return false;
        if (regions.length && !regions.includes(p.regionId || p.region)) return false;
        if (cats.length && !cats.includes(this.getEffectiveCategoryId(p))) return false;
        return true;
      };
      const base = q ? searchPlaces(list, q, { effectiveCategoryIdOf: (p) => this.getEffectiveCategoryId(p) }) : list;
      return base.filter(matchNonText);
    },

    /** 全站统一搜索（返回点位数组，已按匹配度排序） */
    async search(text, opts = {}) {
      const list = await this.getAll(opts);
      return searchPlaces(list, text, { effectiveCategoryIdOf: (p) => this.getEffectiveCategoryId(p) });
    },

    // ---- 点位写侧统一门面（表单 / 工具共用同一归一、校验、去重与布局规则） ----
    normalizeDraft(input, opts = {}) { return normalizePlaceDraft(input, opts); },
    partitionDraftForSources(draft, opts = {}) { return partitionDraftForSources(draft, opts); },
    validateDraft(input, opts = {}) { return validatePlaceDraft(input, opts); },
    formLayout(name = 'placeEdit', draft = {}, opts = {}) { return formLayoutFor(name, draft, opts); },
    mergePairKey(a, b) { return mergePairKey(a, b); },
    async findDuplicates(candidate, opts = {}) {
      const all = Array.isArray(opts.existingPoints) ? opts.existingPoints : await this.getAll({ includeCustom: opts.includeCustom !== false });
      return findDuplicateCandidates(candidate, all, opts);
    },
    planSourceRefresh(current, incoming, opts = {}) { return planNonDestructiveMerge({ current, incoming, ...opts }); },

    /** 订阅目录数据变化（自定义点增删改、远端 pull 落库后触发）；返回退订函数 */
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** 通知目录刷新：使分类覆盖等派生缓存失效并广播变更，调用方下次 getAll/query 立即拿到最新自定义点 */
    refresh(info = {}) {
      overridesMapCache = null;
      draftSeq += 1;
      const payload = { reason: 'refresh', seq: draftSeq, ...info };
      for (const fn of [...listeners]) {
        try { fn(payload); } catch { /* 单个订阅者异常不阻断其它订阅者 */ }
      }
    },

    async ready() {
      await Promise.all([this.loadPoints(), this.getMeta().catch(() => null), this.getCategoryOverrides().catch(() => ({}))]);
      return directory;
    },
  };

  return directory;
}

let singleton = null;
export function getPlaceDirectory(opts = {}) {
  if (!singleton) singleton = createPlaceDirectory(opts);
  return singleton;
}

/** 测试或切换数据源配置（如未来 APK 本地 origin 切换 baseUrl）时重置全局单例 */
export function resetPlaceDirectory() { singleton = null; }
