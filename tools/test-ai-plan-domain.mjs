#!/usr/bin/env node
// src/domain/ai-plan.js 纯领域单测：提示词上下文裁剪与幻觉清洗（前后端共用口径）。
import assert from 'node:assert/strict';
import { buildAiPromptBody, extractPlanJson, sanitizeAiPlan, parseAiPlanText } from '../src/domain/ai-plan.js';

// 1) 参数归一与裁剪上限
assert.throws(() => buildAiPromptBody({ params: { city: '' } }), /缺少目的地/);
const manyPoints = Array.from({ length: 200 }, (_, i) => ({ city: '莫斯科', name: `点${i}`, type: '景点', extra: 'x'.repeat(500) }));
const b = buildAiPromptBody({
  params: { city: '莫斯科', days: 99, date: '2027/05/01abc', interests: Array.from({ length: 20 }, (_, i) => `兴趣${i}很长很长很长`) },
  context: {
    points: [...manyPoints, { city: '其他城', name: '外地点' }, { city: '莫斯科', name: '待定', pending: true }, null],
    routes: Array.from({ length: 15 }, (_, i) => ({ city: '莫斯科', name: `线${i}`, summary: 's'.repeat(500), steps: [{ label: 'a', note: 'n'.repeat(300), junk: 1 }] })),
  },
});
const u = JSON.parse(b.payload.messages[1].content);
assert.equal(b.meta.days, 7);
assert.equal(u.days, 7);
assert.equal(u.interests.length, 8);
assert.equal(u.points.length, 150);
assert.ok(u.points.every((p) => !('extra' in p))); // 字段白名单
assert.equal(u.routes.length, 10);
assert.equal(u.routes[0].summary.length, 200);
assert.equal(u.routes[0].steps[0].note.length, 120);
assert.ok(!('meta' in b.payload));

// 2) openCalendar 压缩格式
const bc = buildAiPromptBody({
  params: { city: 'C' },
  context: { points: [
    { city: 'C', name: '跨夜', openCalendar: { days: [1, 2], open: '10:00', close: '02:00', crossDay: true, lastEntry: '01:00', exceptions: [{ note: '节假日闭馆' }, { note: '第二条' }, { note: '第三条不取' }] } },
    { city: 'C', name: '未知馆', openCalendar: 'unknown' },
    { city: 'C', name: '全天', openCalendar: { alwaysOpen: true } },
  ] },
});
const up = JSON.parse(bc.payload.messages[1].content).points;
assert.equal(up[0].hours, '1,2 10:00-02:00+1 last 01:00 / 节假日闭馆；第二条');
assert.equal(up[1].hours, 'unknown');
assert.equal(up[2].hours, '24h');

// 3) JSON 提取：裸 JSON、围栏、首尾夹杂文字、非 JSON
assert.equal(extractPlanJson('{"days":[]}').days.length, 0);
assert.equal(extractPlanJson('```json\n{"a":1}\n```').a, 1);
assert.equal(extractPlanJson('好的，为您生成：\n{"a":2}\n祝旅途愉快！').a, 2);
assert.equal(extractPlanJson('完全不是 JSON'), null);
assert.equal(extractPlanJson('[1,2,3]'), null);

// 4) 清洗：非候选剔除、每时段去重且最多 4 个、maxDays 截断、无有效天报错
const s = sanitizeAiPlan({
  days: [
    { slots: { morning: ['A', 'A', 'A2'], afternoon: ['B'], evening: ['幽灵'] }, tip: 't'.repeat(300) },
    { slots: { morning: ['B', 'C', 'D', 'E', 'F'] } },
    { slots: { morning: ['A'] } },
  ],
}, { candidateNames: ['A', 'B', 'C', 'D', 'E', 'A2'], maxDays: 2, city: '测试城' });
assert.equal(s.plan.days.length, 2);
assert.deepEqual(s.plan.days[0].slots.morning, ['A', 'A2']);
assert.deepEqual(s.plan.days[0].slots.evening, []);
assert.deepEqual(s.plan.days[1].slots.morning, ['B', 'C', 'D', 'E']); // 最多 4 个
assert.equal(s.plan.days[0].tip.length, 200);
assert.ok(s.plan.note.includes('幽灵') && s.plan.note.includes('A2') === false); // A2 是候选不丢弃
assert.equal(s.plan.name, '测试城2日游'); // raw.name 空时回退 `${city}${maxDays}日游`
assert.deepEqual(sanitizeAiPlan({ days: [] }), { error: 'AI 返回无有效行程' });
assert.deepEqual(sanitizeAiPlan(null), { error: 'AI 返回格式无法解析' });
assert.ok(parseAiPlanText('```json\n{"days":[{"slots":{"morning":["X"]}}]}\n```', { candidateNames: ['X'], maxDays: 3, city: '城' }).plan);

console.log('ai-plan 领域纯函数测试通过');
