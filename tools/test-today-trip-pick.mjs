import assert from 'node:assert/strict';
import { pickDefaultTodayTrip, isNonVisitSpotPoint } from '../src/domain/trip/today-pick.js';

const A = { id: 'A', status: 'draft', startDate: '2026-12-01', endDate: '2026-12-05' };
const B = { id: 'B', status: 'active', startDate: '', endDate: '' };
const C = { id: 'C', status: 'planned', startDate: '2026-12-28', endDate: '2026-12-31' };
const list = [A, B, C];

assert.equal(pickDefaultTodayTrip(list, 'A', '2026-12-29').id, 'A', '用户显式记忆选择优先于 status=active 与日期匹配');
assert.equal(pickDefaultTodayTrip(list, 'DELETED_ID', '2026-12-29').id, 'B', '记忆的行程已删除时回退到 status=active');
assert.equal(pickDefaultTodayTrip([A, C], '', '2026-12-29').id, 'C', '无 active 时回退日期包含今天的行程');
assert.equal(pickDefaultTodayTrip([A], '', '2026-12-29').id, 'A', '兜底取首条');
assert.equal(pickDefaultTodayTrip([], 'A', '2026-12-29'), null);

assert.equal(isNonVisitSpotPoint({ categoryId: 'transit.metro', type: '地铁站' }), true);
assert.equal(isNonVisitSpotPoint({ categoryId: 'transit.rail' }), true);
assert.equal(isNonVisitSpotPoint({ categoryId: 'stay.lodging', type: '酒店' }), true);
assert.equal(isNonVisitSpotPoint({ categoryId: 'culture.museum', type: '博物馆' }), false);
assert.equal(isNonVisitSpotPoint({ categoryId: 'sight.landmark', type: '广场' }), false);
assert.equal(isNonVisitSpotPoint({ categoryId: 'food.dining', type: '餐饮' }), false);

console.log('PASS today default trip pick & non-visit spot filter');
