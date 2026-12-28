#!/usr/bin/env node
// 评分确定性合并（Phase 3，不联网、不读系统时钟，保证幂等）：
//   data/ratings.base.json（携程问道等联网采集快照） + data/dianping-manual.json（人工点评/小红书）
//   + data/michelin-manual.json（站长私人米其林） → data/ratings.json（生成产物，禁止手改）。
// 用法：
//   node tools/build-ratings.mjs              生成 data/ratings.json
//   node tools/build-ratings.mjs --check      只校验生成文件与源一致（质量门）
//   node tools/build-ratings.mjs --init-base  从现有 ratings.json 剥离人工来源生成 ratings.base.json
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const FOOD_TAG = '餐厅/咖啡', HOTEL_TAG = '酒店/旅馆';
const HOTEL_TYPE = /酒店|民宿|宾馆|住宿/;
export const MANUAL_SOURCES = new Set(['大众点评', '小红书', '站长']);
export const PREF = { hotel: ['携程', '大众点评', '小红书'], food: ['大众点评', '小红书', '携程'], sight: [] };
export const DIMS = {
  food: ['口味', '性价比', '等位', '环境'],
  hotel: ['位置', '景观', '服务', '性价比'],
  sight: ['出片', '清净', '可达', '票价'],
};

export const ratingCategory = (p) => (p.tags || []).includes(FOOD_TAG) ? 'food'
  : (p.tags || []).includes(HOTEL_TAG) || HOTEL_TYPE.test(p.type || '') ? 'hotel' : 'sight';

export function isTransPoint(p) {
  const TRANS = new Set(['机场', '火车站', '地铁站', '交通枢纽', '水上巴士']);
  return TRANS.has(p.type) || (p.tags || []).some((t) => TRANS.has(t));
}

/** 纯函数：合并多源评分为最终消费快照；不改 base 入参，不依赖当前时间 */
export function buildRatingsData({ base, dianpingManual = {}, michelinManual = {}, points = [], warn = () => {} }) {
  const state = structuredClone(base || {});
  state.items ||= {};
  state.resolved ||= {};
  state.nodata = Array.isArray(state.nodata) ? state.nodata : [];
  state.source ||= '携程/大众点评';
  const pointsById = new Map(points.map((p) => [p.id, p]));

  // 人工录入大众点评 + 小红书（与历史 fetch-ctrip-ratings.mjs 口径逐字段一致）
  for (const [id, m] of Object.entries(dianpingManual || {})) {
    if (!m) continue;
    const hasScore = m.score > 0;
    const hasXhs = !!(m.xhs && ['好', '一般', '避雷'].includes(m.xhs.verdict));
    if (!hasScore && !hasXhs) continue;
    const rec = state.items[id] || (state.items[id] = { ratings: [] });
    rec.ratings ||= [];
    if (hasScore) {
      const entry = {
        src: '大众点评',
        score: +Number(m.score).toFixed(1),
        count: Number(m.count) || 0,
        url: String(m.url || `https://www.dianping.com/search/keyword/0/0_${encodeURIComponent(m.name || '')}`),
        checked: m.checked || 'manual',
      };
      rec.ratings = rec.ratings.filter((r) => r.src !== '大众点评');
      rec.ratings.push(entry);
      state.nodata = state.nodata.filter((x) => x !== id);
    }
    if (hasXhs) {
      const pname = pointsById.get(id)?.name || m.name || id;
      const entry = {
        src: '小红书',
        verdict: m.xhs.verdict,
        note: String(m.xhs.note || '').replace(/[<>]/g, '').slice(0, 80),
        url: String(m.xhs.url || `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(pname)}`),
        checked: m.xhs.checked || 'manual',
      };
      rec.ratings = rec.ratings.filter((r) => r.src !== '小红书');
      rec.ratings.push(entry);
    }
  }

  // 站长第一方评分（私人米其林）；checked 固定由 visited/manual 推导，绝不用系统日期保证幂等
  for (const [id, m] of Object.entries(michelinManual || {})) {
    if (!m) continue;
    if (!(Number.isInteger(m.overall) && m.overall >= 1 && m.overall <= 5)) {
      warn(`michelin-manual: ${id} overall 缺失或非法（须整数 1-5），跳过`);
      continue;
    }
    const p = pointsById.get(id);
    if (!p) { warn(`michelin-manual: ${id} 不存在于 points，跳过`); continue; }
    const allow = DIMS[ratingCategory(p)];
    const dims = {};
    for (const [d, v] of Object.entries(m.dims || {})) {
      if (!allow.includes(d)) { warn(`michelin-manual: ${id} 维度「${d}」不属于该点位类型，跳过`); continue; }
      if (!(Number.isInteger(v) && v >= 1 && v <= 5)) { warn(`michelin-manual: ${id} 维度「${d}」分值非法（须整数 1-5），跳过`); continue; }
      dims[d] = v;
    }
    const visited = String(m.visited || '');
    if (visited && !/^\d{4}-\d{2}$/.test(visited)) { warn(`michelin-manual: ${id} visited 格式须为 YYYY-MM，跳过`); continue; }
    const entry = {
      src: '站长', dims, overall: m.overall,
      note: String(m.note || '').replace(/[<>]/g, '').slice(0, 80),
      visited,
      checked: m.checked || (visited ? `${visited}-01` : 'manual'),
    };
    const rec = state.items[id] || (state.items[id] = { ratings: [] });
    rec.ratings ||= [];
    rec.ratings = rec.ratings.filter((r) => r.src !== '站长');
    rec.ratings.push(entry);
    state.nodata = state.nodata.filter((x) => x !== id);
  }

  // 清理空壳条目并去重 nodata
  for (const [id, rec] of Object.entries(state.items)) {
    if (!Array.isArray(rec.ratings) || !rec.ratings.length) delete state.items[id];
  }
  state.nodata = [...new Set(state.nodata)].filter((id) => !state.items[id]);

  // 按路由策略排序（保持与原 fetch 脚本完全一致的比较器口径）
  for (const [id, rec] of Object.entries(state.items)) {
    const p = pointsById.get(id);
    const pref = p ? PREF[ratingCategory(p)] : [];
    if (rec.ratings) {
      // 三级权重：站长第一方（私人米其林） > 类别优先来源（携程/点评/小红书） > 其它；避免 indexOf=-1+9 把未知来源排最前
      const rank = (src) => (src === '站长' ? 0 : (pref.indexOf(src) >= 0 ? pref.indexOf(src) + 1 : 99));
      rec.ratings.sort((a, b) => rank(a.src) - rank(b.src));
    }
  }
  return state;
}

export function stripManualFromRatings(current) {
  const base = structuredClone(current);
  base.items = {};
  for (const [id, rec] of Object.entries(current.items || {})) {
    const ratings = (rec.ratings || []).filter((r) => !MANUAL_SOURCES.has(r.src));
    if (ratings.length) base.items[id] = { ...rec, ratings };
  }
  return base;
}

const readJsonIf = (p, fallback) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback);

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const basePath = resolve(root, 'data/ratings.base.json');
  const outPath = resolve(root, 'data/ratings.json');
  const args = process.argv.slice(2);
  if (args.includes('--init-base')) {
    const cur = JSON.parse(readFileSync(outPath, 'utf8'));
    writeFileSync(basePath, JSON.stringify(stripManualFromRatings(cur), null, 1) + '\n');
    console.log(`已生成 ${basePath}（仅保留非人工来源评分）`);
  } else {
    const base = readJsonIf(basePath, null);
    if (!base) {
      console.error('❌ 缺少 data/ratings.base.json');
      process.exit(1);
    }
    const points = JSON.parse(readFileSync(resolve(root, 'data/points.json'), 'utf8'));
    const built = buildRatingsData({
      base,
      dianpingManual: readJsonIf(resolve(root, 'data/dianping-manual.json'), {}),
      michelinManual: readJsonIf(resolve(root, 'data/michelin-manual.json'), {}),
      points,
      warn: (m) => console.warn(m),
    });
    if (args.includes('--check')) {
      try {
        assert.deepStrictEqual(JSON.parse(readFileSync(outPath, 'utf8')), built);
        console.log(`✅ ratings.json 与单源合并结果一致（${Object.keys(built.items).length} 个点位有评分）`);
      } catch {
        console.error('❌ data/ratings.json 与源文件不一致（疑似手改了生成产物）。请改 ratings.base.json / manual 后运行 npm run build:data');
        process.exit(1);
      }
    } else {
      writeFileSync(outPath, JSON.stringify(built, null, 1) + '\n');
      console.log(`已生成 data/ratings.json（${Object.keys(built.items).length} 个点位有评分）`);
    }
  }
}
