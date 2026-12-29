#!/usr/bin/env node
// P3.1 增量图针 diff 与 Projector datum 投影质量门（纯 Node）：
//  - diffById：added/removed/updated/moved/unchanged 分类精确，样式不变绝不进 updated（支持 0 setIcon 增量），分组变化与样式变化独立判定；
//  - makePinSignature：稳定拼接参数，空值统一规范化；
//  - Projector：wgs84/gcj02 双向投影与原点 datum 声明（toMap/fromMap），setMapDatum 幂等返回变化布尔；
//  - 静态守卫：业务源码不再读写 window.__amapActive__、不再从 coords.js 引入裸 xy()。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diffById, makePinSignature } from '../src/domain/map/marker-diff.js';
import { createProjector, projectBetween } from '../src/domain/map/projector.js';
import { wgs2gcj, gcj2wgs } from '../src/domain/geo/coords.js';

// 1) diffById 分类契约
{
  const prev = new Map([
    ['a', { id: 'a', sig: '1', groupKey: 'g1' }],
    ['b', { id: 'b', sig: '2', groupKey: 'g1' }],
    ['c', { id: 'c', sig: '3', groupKey: 'g1' }],
    ['d', { id: 'd', sig: '4', groupKey: 'g1' }],
  ]);
  const next = [
    { id: 'b', sig: '2', groupKey: 'g1' }, // unchanged
    { id: 'c', sig: '9', groupKey: 'g1' }, // updated
    { id: 'd', sig: '4', groupKey: 'g2' }, // moved（sig 不变）
    { id: 'e', sig: '5', groupKey: 'g1' }, // added
  ];
  const d = diffById(prev, next);
  assert.deepEqual(d.added.map((x) => x.id), ['e']);
  assert.deepEqual(d.removed.map((x) => x.id), ['a']);
  assert.deepEqual(d.updated.map((x) => x.next.id), ['c'], '只有 sig 变化的 c 进 updated（d 仅换组绝不 setIcon）');
  assert.deepEqual(d.moved.map((x) => x.next.id), ['d']);
  assert.deepEqual(d.unchanged.map((x) => x.id), ['b']);
  assert.equal(d.retained.length, 3);

  // 完全相同输入：全部 unchanged、其它全空
  const d2 = diffById(prev, [{ id: 'a', sig: '1', groupKey: 'g1' }, { id: 'b', sig: '2', groupKey: 'g1' }, { id: 'c', sig: '3', groupKey: 'g1' }, { id: 'd', sig: '4', groupKey: 'g1' }]);
  assert.equal(d2.added.length + d2.removed.length + d2.updated.length + d2.moved.length, 0);
  assert.equal(d2.unchanged.length, 4);

  assert.equal(makePinSignature(['cat', false, undefined, null, 0]), 'cat|false|||0');
  console.log('✅ 1) 增量 diffById 分类与签名构造纯函数通过');
}

// 2) Projector datum 投影契约
{
  const p = createProjector({ initialDatum: 'wgs84' });
  assert.equal(p.getMapDatum(), 'wgs84');
  const [la, lo] = p.toMap(39.908, 116.397); // 北京 WGS 在 wgs 地图上原样
  assert.equal(la, 39.908);
  assert.equal(lo, 116.397);

  assert.equal(p.setMapDatum('gcj02'), true);
  assert.equal(p.setMapDatum('gcj02'), false, '相同 datum 重复设置幂等返回 false');
  assert.ok(p.isGcjMap());
  const [gl, gn] = p.toMap(39.908, 116.397, 'wgs84'); // WGS 数据投到 GCJ 地图
  assert.deepEqual([gl, gn], wgs2gcj(39.908, 116.397));
  const [bl, bn] = p.fromMap(gl, gn, 'wgs84'); // 地图 GCJ 坐标转回 WGS
  assert.ok(Math.abs(bl - 39.908) < 0.00001 && Math.abs(bn - 116.397) < 0.00001, 'fromMap 逆投影回到原 WGS 误差 <1m');

  // 境外坐标不偏移（Projector 全链路走 wgs2gcj 自带境外判断）
  const [ml, mn] = p.toMap(55.7539, 37.6208, 'wgs84');
  assert.ok(Math.abs(ml - 55.7539) < 1e-9 && Math.abs(mn - 37.6208) < 1e-9, '境外莫斯科点位在 gcj02 底图上不偏移');

  assert.deepEqual(projectBetween(30, 120, 'wgs84', 'wgs84'), [30, 120]);
  assert.deepEqual(projectBetween(30, 120, 'gcj02', 'wgs84'), gcj2wgs(30, 120));
  console.log('✅ 2) Projector datum 双向投影与境外不偏移契约通过');
}

// 3) 静态守卫：业务源码无 window.__amapActive__ 残留、业务图层/脚本不再 import 裸 xy()
{
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  const { readMapSourceBundle } = await import('./map-source-bundle.mjs');
  const bundleCode = strip(readMapSourceBundle());
  assert.ok(!bundleCode.includes('__amapActive__'), '地图拆分模块不得读写全局 window.__amapActive__');
  assert.ok(!/\bxy\s*\(/.test(bundleCode), '地图拆分模块不得手调裸 xy()（应走 Projector）');
  const businessFiles = [
    'src/pages/map/layers.js',
    'src/pages/map/overlays.js',
    'src/pages/map/player.js',
  ];
  for (const rel of businessFiles) {
    const code = strip(readFileSync(rel, 'utf8'));
    assert.ok(!code.includes('__amapActive__'), `${rel} 不得再读写全局 window.__amapActive__`);
    assert.ok(!/\bxy\s*\(/.test(code), `${rel} 业务调用不得再手调裸 xy()（应走 Projector）`);
  }
  const facadeCode = strip(readFileSync('src/pages/map/coords.js', 'utf8'));
  assert.ok(!facadeCode.includes('__amapActive__') && facadeCode.includes('getMapProjector().toMap'), 'coords.js 兼容门面不得直读全局 datum，必须委托 Projector');
  console.log('✅ 3) 静态守卫：__amapActive__ 与业务裸 xy() 已清除通过');
}

console.log('P3.1 增量图针 diff 与 Projector 质量门全部通过');
