// 刀1 回归：① getUserSyncEngine 包装契约解包与笔记页局部隔离；② dialFinish 偏好云同步白名单契约
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unwrapSyncEngine } from '../src/client/ui/sync-engine-ref.js';
import {
  defaultPreferences, sanitizePreferences, accountCloudPayload, sanitizeCloudPayload, mergeAccountPayloads,
} from '../src/domain/prefs/model.js';

const fakeEngine = { subscribe: () => () => {}, enqueueOfflineMoment: async () => {}, getPendingMoments: () => [] };
assert.equal(unwrapSyncEngine({ engine: fakeEngine, store: {} }), fakeEngine, '包装对象解出 engine 本体');
assert.equal(unwrapSyncEngine(fakeEngine), fakeEngine, '直传引擎本体兼容');
assert.equal(unwrapSyncEngine(null), null);
assert.equal(unwrapSyncEngine({ store: {} }), null, '只有 store 不是引擎返回 null');

const notesSrc = readFileSync(new URL('../src/pages/notes.js', import.meta.url), 'utf8');
const postsSrc = readFileSync(new URL('../src/client/ui/posts-section.js', import.meta.url), 'utf8');
assert.ok(notesSrc.includes('unwrapSyncEngine(await loadUserSyncEngine()'), 'notes.js 离线公开心得必须解包');
assert.ok(!notesSrc.includes("from '../client/storage/runtime-sync.js'"), 'notes.js 不得静态拉入 runtime-sync（首屏瘦身）');
assert.ok(!postsSrc.includes("from '../storage/runtime-sync.js'"), 'posts-section 不得静态拉入 runtime-sync（首屏瘦身）');
assert.ok(!notesSrc.includes('$app.innerHTML = `<div class="empty">加载失败：${esc(err.message)}</div>`') || notesSrc.includes('心得发布区局部加载失败'), '发布区异常必须局部隔离不清空整页');
assert.ok(postsSrc.includes('unwrapSyncEngine(await loadUserSyncEngine())'), 'posts-section 离线入队必须解包');
assert.ok(!postsSrc.includes('const eng = await getUserSyncEngine();\n          await eng.'), '不得裸调包装对象方法');

const base = defaultPreferences(1000);
assert.equal(base.appearance.dialFinish, 'black');
const p = sanitizePreferences({ appearance: { preset: 'pure', params: {}, dialFinish: 'silver' }, device: { miniCardsEnabled: true } }, 1000);
assert.equal(p.appearance.dialFinish, 'silver', '本机偏好清洗保留银灰涂装');
const cloud = accountCloudPayload(p, 1000);
assert.equal(cloud.appearance.dialFinish, 'silver', '云端投影携带 dialFinish');
assert.equal(cloud.device, undefined, '云端投影仍剥离 device 设备字段');
const bad = sanitizeCloudPayload({ appearance: { preset: 'lemon', params: {}, dialFinish: 'neon-purple' } }, 1000);
assert.equal(bad.value.appearance.dialFinish, 'black', '非法涂装回退 black');
const m = mergeAccountPayloads(
  { ...cloud, clocks: { appearance: 2000, sublineMode: 0, clusterSummary: 0 } },
  { ...accountCloudPayload(defaultPreferences(1000), 1000), clocks: { appearance: 1500, sublineMode: 0, clusterSummary: 0 } },
  10000,
);
assert.equal(m.merged.appearance.dialFinish, 'silver', 'LWW 合并后 appearance 内 dialFinish 不丢失');
console.log('PASS notes P0 unwrap/isolation + dialFinish prefs/cloud contract');
