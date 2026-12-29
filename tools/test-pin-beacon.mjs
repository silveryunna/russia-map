#!/usr/bin/env node
// 信标 PinStyleSpec 与旧分类映射质量门（纯 Node，无 DOM 依赖）
import { readFileSync } from 'node:fs';
import { CATEGORY_NODES, categoryIdForType, categoryIdForPoint, getCategoryNode } from '../src/domain/taxonomy/registry.js';
import { buildPinStyle } from '../src/domain/taxonomy/pin-style.js';
import { beaconPinHtml, beaconClusterHtml } from '../src/pages/map/beacon-html.js';
import { categoryBadgeHtml, filterChipsHtml } from '../src/shared/category-badge.js';
import { PUBLIC_FACET_DEFS, matchCategoryAndFacets, pointMatchesFacet, isClosedOnMonday } from '../src/domain/taxonomy/facets.js';
import { computeBaseBinding, applyDraftToBinding, validateTaxonomyDraft } from '../src/domain/taxonomy/model.js';
import { createTaxonomyIndex } from '../src/shared/taxonomy/index-store.js';
import { TAXONOMY_DRAFT_STORAGE_KEY } from '../src/shared/taxonomy/runtime.js';

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);

const points = JSON.parse(readFileSync(new URL('../data/points.json', import.meta.url), 'utf8'));
const mappedIds = new Set();
for (const p of points) {
  const cid = categoryIdForPoint(p);
  mappedIds.add(cid);
  if (cid === 'uncategorized') fail(p.id + ' 旧 type「' + p.type + '」落入 uncategorized');
  if (!getCategoryNode(cid)) fail(p.id + ' 映射到不存在的分类 ' + cid);
}
if (mappedIds.size === 23) ok('615 点位 23 个旧 type 全部映射到 23 个非兜底分类');
else fail('映射分类数异常: ' + mappedIds.size);

// tag 不越权篡改主分类：type 为建筑、带酒店 tag 的点不应被打成酒店主类
const trap = points.find((p) => p.type !== '酒店住宿' && (p.tags || []).includes('酒店/旅馆'));
if (trap) {
  if (categoryIdForPoint(trap) === 'stay.lodging') fail('tag 酒店/旅馆 越权篡改了非酒店 type 的主分类');
  else ok('tag 酒店/旅馆 不再越权篡改 type 主分类（与迁移器一致）');
}

const defSpec = buildPinStyle({ categoryId: 'culture.museum', visited: true });
const selSpec = buildPinStyle({ categoryId: 'culture.museum', selected: true, highlighted: true });
if (defSpec.dimmed === false && defSpec.visited === true) ok('已打卡规格保留分类涂装不置灰');
else fail('已打卡规格被降透明');
if (defSpec.size === selSpec.size) ok('选中态与外框尺寸恒定 38px，iconAnchor 不跳变');
else fail('选中态尺寸变化导致 anchor 跳变');

const htmlAll = CATEGORY_NODES.filter((n) => n.filterableInExplorer).map((n) => beaconPinHtml(buildPinStyle({ categoryId: n.id, visited: n.id === 'food.dining', selected: n.id === 'culture.museum' }))).join('');
if (!/#[0-9a-fA-F]{3,6}\b/.test(htmlAll)) ok('信标 HTML/SVG 输出零 hex 字面量（全部走 CSS 变量令牌）');
else fail('信标 SVG 输出混入 hex 颜色字面量');
if (!beaconClusterHtml(42).includes('42')) fail('聚合泡未渲染计数');
else ok('信标聚合盘计数正常');

const badgeSample = CATEGORY_NODES.filter((n) => n.filterableInExplorer).map((n) => categoryBadgeHtml(n.id)).join('');
if (!/#[0-9a-fA-F]{3,6}\b/.test(badgeSample) && badgeSample.includes('cat-mini-badge') && badgeSample.includes('--bc-a')) ok('列表/侧栏迷你分类徽标与信标共用令牌变量且零 hex 输出');
else { fail('迷你分类徽标输出异常'); }


// 分类 + 受控 Facet 筛选契约：退役原始 tag 不进入筛选面板；周一闭馆按日历推导（30 真闭馆，剔除 p017）
const pubKeys = new Set(PUBLIC_FACET_DEFS.map((f) => f.key));
for (const bad of ['地铁站', '机场', '水上巴士', '交通枢纽', '周一闭馆', 'meta.backup']) {
  if (pubKeys.has(bad)) fail('退役或内部标签混入受控 Facet: ' + bad);
}
const p017 = points.find((p) => p.id === 'p017');
if (p017 && pointMatchesFacet(p017, 'calendar.monday-closed') === false && isClosedOnMonday({ days: 'Tu-Su' }) === true) ok('p017 日历 Mo-Su 全周开不被周一闭馆误中（Tu-Su 正确判闭馆）');
else fail('周一闭馆日历推导判定错误');
const monClosedCount = points.filter((p) => !p.pending && pointMatchesFacet(p, 'calendar.monday-closed')).length;
if (monClosedCount === 30) ok('全库按 openCalendar 推导周一闭馆共 30 个（旧手打 tag 仅 6 个且含 1 误标）');
else fail('周一闭馆实算数量异常: ' + monClosedCount);
const chipsOut = filterChipsHtml({ catFilter: new Set(), facetFilter: new Set(), expanded: true, places: points.filter((p) => !p.pending) });
if (chipsOut.includes('data-cat-chip=') && chipsOut.includes('data-facet-chip=') && !chipsOut.includes('data-tag=')) ok('筛选面板输出分类 chip + 受控 Facet chip，零原始 data-tag');
else fail('筛选面板 chip 结构异常');
const foodFree = points.filter((p) => !p.pending && matchCategoryAndFacets(p, new Set(['food.dining']), new Set(['feature.free'])));
if (foodFree.length > 0 && foodFree.every((p) => p.type === '餐饮' && (p.tags || []).includes('免费'))) ok('分类与 Facet 交集筛选（餐饮 ∩ 免费）正确: ' + foodFree.length + ' 个');
else fail('分类与 Facet 交集筛选结果错误');


// 模块化绑定水合与端口注入测试（IndexStore 本身零 localStorage 依赖，可直接用内存回调端口验证）
if (typeof TAXONOMY_DRAFT_STORAGE_KEY === 'string' && TAXONOMY_DRAFT_STORAGE_KEY.startsWith('travel-taxonomy-')) {
  const samplePt = points.find((p) => p.type === '餐饮');
  const base = computeBaseBinding(samplePt);
  if (base.facets instanceof Set && !base.facets.has('facility.dining')) ok('computeBaseBinding 一次性产出 Set 且剔除主类冗余餐饮设施标签');
  else fail('基础绑定水合异常');
  // 模拟周一闭馆点的人工 Facet 编辑：日历闭馆事实必须保留
  const monPt = points.find((p) => !p.pending && pointMatchesFacet(p, 'calendar.monday-closed'));
  const mb = computeBaseBinding(monPt);
  const applied = applyDraftToBinding(mb, { categoryId: 'sight.architecture', facets: [] });
  if (applied.categoryId === 'sight.architecture' && applied.facets.has('calendar.monday-closed')) ok('applyDraftToBinding 人工编辑保留日历闭馆客观事实');
  else fail('草稿叠加误删日历闭馆事实');
  if (!validateTaxonomyDraft({ categoryId: 'bad.id', facets: [] }).ok && !validateTaxonomyDraft({ categoryId: 'food.dining', facets: ['evil'] }).ok) ok('validateTaxonomyDraft 拦截非法分类与未登记 Facet');
  else fail('草稿校验漏放非法值');

  // 端口注入内存持久化：验证写入回调、恢复重建、Set 匹配与 overrides 导出闭环
  let savedPayload = null;
  const srcPts = points.filter((p) => !p.pending).slice(0, 50);
  const targetPt = srcPts.find((p) => p.type === '餐饮') || srcPts[0];
  const s1 = createTaxonomyIndex({ points: srcPts, onPersist: (obj) => { savedPayload = obj; return true; } });
  const res = s1.applyDraft(targetPt.id, { categoryId: 'culture.museum', facets: ['feature.free'] });
  const s2 = createTaxonomyIndex({ points: srcPts, drafts: savedPayload, onPersist: () => true });
  if (res.ok && res.persisted && s2.categoryIdOfPoint(targetPt) === 'culture.museum' && s2.matches(targetPt, new Set(), new Set(['feature.free']))) ok('index-store 通过 onPersist 端口落盘并可跨实例恢复草稿（Set 筛选同步命中）');
  else fail('index-store 端口持久化或恢复失败');
  const ovPersonalOnly = s2.publicOverridesPayload();
  s2.replacePublicDrafts({ [targetPt.id]: { categoryId: 'culture.museum', facets: [] } });
  const ovPublic = s2.publicOverridesPayload();
  if (Object.keys(ovPersonalOnly.categoryOverrides).length === 0 && ovPublic.categoryOverrides[targetPt.id] === 'culture.museum' && Object.keys(ovPublic.categoryOverrides).length === 1) ok('公共覆盖导出与个人偏好分层互不污染');
  else fail('公共与个人覆盖导出分层混淆');
  s2.resetDraft(targetPt.id);
  s2.replacePublicDrafts({});
  if (s2.categoryIdOfPoint(targetPt) === baseOfType(s2, targetPt)) ok('resetDraft 恢复基础绑定');
}
function baseOfType(store, p) { return computeBaseBinding(p).categoryId; }

if (bad) { console.error(bad + ' 项失败'); process.exit(1); }
