#!/usr/bin/env node
// 旧 localStorage 计划一次性迁移门（Phase 2 起替代已删除的 src/pages/plan/store.js）
// 覆盖：parseLegacyPlans 纯解析（裸数组/信封/损坏备份/坏条目过滤/槽位规范化）+
// runLegacyImport 真实落库、原文备份进 IDB meta 后才删 localStorage、绝不写 localStorage 旧键、只跑一次。
import { parseLegacyPlans, migrateLegacyPlanItem, runLegacyImport, LEGACY_PLANS_KEY, LEGACY_CHECKIN_KEY, LEGACY_CHECKIN_V1_KEY } from '../src/client/storage/legacy-import.js';
import { createMemoryDriver, openTripStore } from '../src/client/storage/trip-store.js';

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);
const assert = (c, m) => (c ? ok(m) : fail(m));

function spyStorage(init = {}) {
  const map = new Map(Object.entries(init));
  const setCalls = [];
  let getCount = 0;
  return {
    getItem: (k) => { getCount++; return map.has(k) ? map.get(k) : null; },
    setItem: (k, v) => { setCalls.push(k); map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    getCount: () => getCount,
    setCalls: () => setCalls,
    dump: () => Object.fromEntries(map),
  };
}

const validPlan = {
  id: 'p1', name: '莫斯科3日游草案', city: '莫斯科', date: '2026-11-01', source: 'rule',
  days: [{ day: 1, slots: { morning: ['红场'], afternoon: [], evening: [] }, tip: '' }],
};

// 1) parseLegacyPlans 纯函数口径
{
  assert(parseLegacyPlans(null).plans.length === 0 && !parseLegacyPlans(null).recovered, '空原文 → 空列表不报警');
  const bare = parseLegacyPlans(JSON.stringify([validPlan]));
  assert(bare.plans.length === 1 && bare.plans[0].schemaVersion === 1, '裸数组可读且补 schemaVersion=1');
  const env = parseLegacyPlans(JSON.stringify({ schemaVersion: 1, updatedAt: 1, plans: [validPlan] }));
  assert(env.plans.length === 1 && !env.recovered, '{plans:[...]} 信封可读');
  const broken = parseLegacyPlans('[{"id":"p1", 崩了');
  assert(broken.recovered && broken.plans.length === 0 && broken.corruptRaw.includes('崩了'), '损坏 JSON → recovered 且返回原文供备份');
  const wrongShape = parseLegacyPlans(JSON.stringify({ foo: 1 }));
  assert(wrongShape.recovered, '非数组结构 → recovered');
  const filtered = parseLegacyPlans(JSON.stringify([validPlan, { id: '' }, { id: 'p2', days: 'x' }, null, { id: 'p3', days: [] }]));
  assert(filtered.plans.length === 1 && filtered.plans[0].id === 'p1', '坏条目跳过、好条目保留');
  const norm = migrateLegacyPlanItem({ id: 'p9', source: 'ai', days: [{ day: 1, slots: { morning: ['a', null, 3], afternoon: 'oops' } }] });
  assert(norm.days[0].slots.morning.length === 1 && Array.isArray(norm.days[0].slots.afternoon) && !norm.days[0].slots.evening.length, '槽位规范化正确');
}

// 2) runLegacyImport：先落库备份再删旧键，localStorage 零写入，只跑一次
{
  const store = await openTripStore({ driver: createMemoryDriver() });
  const st = spyStorage({
    [LEGACY_PLANS_KEY]: JSON.stringify({ schemaVersion: 1, updatedAt: 1, plans: [validPlan] }),
    [LEGACY_CHECKIN_KEY]: JSON.stringify({ p001: { n: 2, last: '2026-05-01', note: '红场好' } }),
  });
  const r1 = await runLegacyImport({ store, storage: st, points: [{ id: 'p001', name: '红场', city: '莫斯科' }] });
  assert(r1.ran && (await store.listTrips()).length === 1 && (await store.listVisits()).length === 2, '旧计划与打卡成功迁入 IndexedDB 分区库');
  assert(st.getItem(LEGACY_PLANS_KEY) === null && st.getItem(LEGACY_CHECKIN_KEY) === null && st.getItem(LEGACY_CHECKIN_V1_KEY) === null, '迁移成功后删除 localStorage 旧键');
  assert(st.setCalls().length === 0, '迁移过程对 localStorage 的 setItem 写入次数为 0（绝不再写旧投影）');
  const bak = await store.getMeta('backup:travel-plans-v1');
  assert(typeof bak === 'string' && JSON.parse(bak).plans[0].id === 'p1', '删除前原文已备份进 IndexedDB meta');

  const beforeReads = st.getCount();
  const r2 = await runLegacyImport({ store, storage: st });
  assert(r2.skipped === true && st.getCount() === beforeReads, '第二次运行直接跳过、不再读取 localStorage（只迁移一次）');
}

// 3) 损坏 JSON：不丢原文（备份进 IDB meta），不生成坏行程
{
  const store = await openTripStore({ driver: createMemoryDriver() });
  const raw = '[{"id":"p1", 崩了';
  const st = spyStorage({ [LEGACY_PLANS_KEY]: raw });
  const r = await runLegacyImport({ store, storage: st });
  const bak = await store.getMeta('legacy:corrupt:travel-plans-v1');
  assert(r.recovered === true && (await store.listTrips()).length === 0, '损坏计划不写入行程库');
  assert(bak && bak.raw === raw && st.getItem(LEGACY_PLANS_KEY) === null, '损坏原文先备份进 IDB meta 后才清 localStorage');
}

if (bad) { console.error(`\n${bad} 项旧计划迁移测试失败`); process.exit(1); }
console.log('\n旧计划一次性迁移质量门通过');
