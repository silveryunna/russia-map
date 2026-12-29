#!/usr/bin/env node
// 方案 A 架构回归：SelectionStore / CalloutSceneEngine / ShellProfile 与零定时器边界守护
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSelectionStore } from '../src/domain/map/selection-store.js';
import { buildCalloutScene, hitTestSceneNode } from '../src/domain/map/scene-engine.js';
import { rectsOverlap } from '../src/domain/map/callout.js';
import { computeShellProfile } from '../src/shared/shell-profile.js';

// 1) SelectionStore：同值幂等不空触发、订阅取消干净、异常隔离
{
  const s = createSelectionStore(null);
  const seen = [];
  const un1 = s.subscribe((id) => seen.push('a:' + id));
  s.subscribe(() => { throw new Error('boom'); });
  s.subscribe((id) => seen.push('b:' + id));
  s.select('p1'); s.select('p1'); s.select('p2');
  assert.deepEqual(seen, ['a:p1', 'b:p1', 'a:p2', 'b:p2']);
  un1();
  s.clear();
  assert.deepEqual(seen.slice(-2), ['b:p2', 'b:null']);
  console.log('✅ SelectionStore 幂等、通知顺序、异常隔离与退订正确');
}

// 2) CalloutSceneEngine：纯场景节点、排除区与邻针避让、选中优先、hitTestSceneNode 支持非 DOM 渲染器
{
  const obstacles = Array.from({ length: 40 }, (_, i) => ({ id: 'p' + i, x: 30 + (i % 8) * 46, y: 120 + Math.floor(i / 8) * 40, half: 19 }));
  const exclusions = [{ left: 0, top: 0, right: 400, bottom: 95 }];
  const candidates = obstacles.map((o, i) => ({ id: o.id, kind: 'point', pointId: o.id, anchor: { x: o.x, y: o.y }, title: '点位' + i, subline: '标签' + i }));
  candidates.push({ id: 'sum:A', kind: 'cluster', anchor: { x: 340, y: 60 }, title: 'A 市摘要', subline: '12 个点位', count: 12, meta: { city: 'A' } });
  candidates.push({ id: 'iso-sel', kind: 'point', pointId: 'iso-sel', anchor: { x: 220, y: 560 }, title: '独立选中点', subline: '标签' });
  const scene = buildCalloutScene({ viewport: { width: 400, height: 700 }, candidates, obstacles, exclusions, limits: { cardWidth: 172, cardHeight: 52, maxCount: 4, padding: 10, gap: 8 }, selectedId: 'iso-sel' });
  assert.ok(scene.nodes.length > 0 && scene.nodes.length <= 4);
  assert.ok(scene.nodes.some((n) => n.id === 'iso-sel' && n.selected && n.zIndex >= 1000));
  assert.ok(scene.nodes.every((n) => n.type === 'callout' && Array.isArray(n.targetIds) && n.leader && n.styleRole));
  for (const n of scene.nodes) {
    assert.ok(n.box.left >= 0 && n.box.top >= 0 && n.box.right <= 400 && n.box.bottom <= 700);
    assert.ok(!rectsOverlap(n.box, exclusions[0], 0), '不得压排除区');
    for (const o of obstacles) {
      if (o.id === n.id) continue;
      assert.ok(!rectsOverlap(n.box, { left: o.x - 19, top: o.y - 19, right: o.x + 19, bottom: o.y + 19 }, 0), '不得盖邻针');
    }
  }
  // Canvas 命中测试：选中卡 zIndex 高，与低层重叠采样时优先命中选中卡
  const top = scene.nodes[0];
  const hit = hitTestSceneNode(scene, top.box.x + top.box.width / 2, top.box.y + top.box.height / 2);
  assert.ok(hit && hit.id === top.id);
  assert.equal(hitTestSceneNode(scene, -50, -50), null);
  console.log('✅ SceneEngine 场景契约、禁压、选中 zIndex 与 hitTestSceneNode 命中正确');
}

// 3) ShellProfile：原生壳与手机 H5 分端策略单一出处
assert.deepEqual(computeShellProfile({ native: false, width: 390 }), { shell: 'mobile-h5', native: false, width: 390, maxCallouts: 4, cardDetailMode: 'sheet' });
assert.equal(computeShellProfile({ native: true, width: 390 }).maxCallouts, 5);
assert.equal(computeShellProfile({ native: true, width: 390 }).cardDetailMode, 'sheet');
assert.equal(computeShellProfile({ native: false, width: 1440 }).cardDetailMode, 'inspector');
assert.equal(computeShellProfile({ native: false, width: 1440 }).maxCallouts, 8);
console.log('✅ ShellProfile 分端小卡上限与详情策略统一');

// 4) 架构边界静态断言：小卡控制器零 setTimeout 补刷、纯场景引擎零 DOM 引用
const stripComments = (s) => s.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
const mcCode = stripComments(readFileSync(new URL('../src/pages/map/mini-cards.js', import.meta.url), 'utf8'));
assert.ok(!mcCode.includes('setTimeout'), '新小卡控制器不得再靠 setTimeout 猜聚合动画时机');
assert.ok(!mcCode.includes('querySelector('), '小卡控制器不得扫 DOM 查禁压区（统一走 LayoutArbiter）');
const seCode = stripComments(readFileSync(new URL('../src/domain/map/scene-engine.js', import.meta.url), 'utf8'));
assert.ok(!seCode.includes('document.') && !seCode.includes('window.'), 'SceneEngine 必须保持纯数据不碰 DOM');
console.log('✅ 静态边界：小卡零 setTimeout、禁压集中 LayoutArbiter、SceneEngine 纯数据');

console.log('\n地图架构重构回归全部通过');
