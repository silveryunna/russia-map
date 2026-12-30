#!/usr/bin/env node
// P3.2 统一返回中枢 OverlayStack 质量门（纯 Node + 轻量 DOM 桩，不依赖浏览器）：
//  - installBackHandlers 幂等：重复调用只更新钩子，绝不重复注册 keydown 监听；一次 Escape 只关最顶一层（LIFO）；
//  - untrack：只解除跟踪，不触发 onClose、不移除 inPlace DOM（适配 innerHTML 重绘页面）；
//  - 空壳 host 零残留：所有非 inPlace 层壳关闭后 ov-host 自动从 body 移除，再打开能重建；
//  - 静态守卫：浮层/页面不再自监听 Escape 关闭自己，全 src/ 的 document/window 级 keydown 监听收敛在白名单内。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createOverlayStack } from '../src/shared/ui/overlay-stack.js';

function makeFakeNode(tag = 'div') {
  const children = [];
  const clsSet = new Set();
  const node = {
    tagName: tag.toUpperCase(),
    className: '',
    style: {},
    dataset: {},
    children,
    parentNode: null,
    _cls: clsSet,
    classList: { toggle(c, on) { const has = on === undefined ? !clsSet.has(c) : !!on; if (has) clsSet.add(c); else clsSet.delete(c); return has; }, add(c) { clsSet.add(c); }, remove(c) { clsSet.delete(c); }, contains(c) { return clsSet.has(c); } },
    setAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    appendChild(c) { children.push(c); c.parentNode = node; return c; },
    removeChild(c) { const i = children.indexOf(c); if (i >= 0) children.splice(i, 1); c.parentNode = null; return c; },
    remove() { if (node.parentNode) node.parentNode.removeChild(node); },
    get removed() { return node.parentNode === null; },
  };
  return node;
}

function makeFakeDoc() {
  const body = makeFakeNode('body');
  const listeners = [];
  return {
    body,
    documentElement: makeFakeNode('html'),
    listeners,
    createElement: (tag) => makeFakeNode(tag),
    addEventListener(type, fn) { if (type === 'keydown') listeners.push(fn); },
    removeEventListener(type, fn) { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
  };
}

// 1) installBackHandlers 幂等与单次 Escape 只关栈顶一层
{
  const doc = makeFakeDoc();
  const stack = createOverlayStack({ doc });
  let hookCalls = [];
  stack.open({ id: 'a', modal: false, el: makeFakeNode() });
  stack.open({ id: 'b', modal: false, el: makeFakeNode() });

  stack.installBackHandlers({ onBeforeClose: () => { hookCalls.push('old'); return true; } }); // 拦截一次证明旧钩子
  stack.installBackHandlers({ onBeforeClose: (reason) => { hookCalls.push('new:' + reason); return false; } }); // 更新为新钩子且不新挂监听
  assert.equal(doc.listeners.length, 1, '重复 installBackHandlers 后 document 上仍只有 1 个 keydown 监听');

  const fireEsc = () => { for (const fn of [...doc.listeners]) fn({ key: 'Escape', preventDefault() {}, stopImmediatePropagation() {} }); };
  fireEsc();
  assert.deepEqual(hookCalls, ['new:escape'], '只有更新后的新钩子被调用');
  assert.equal(stack.count(), 1);
  assert.ok(stack.isOpen('a') && !stack.isOpen('b'), '一次 Escape 只关闭最顶层的 b，底层 a 保留');

  fireEsc();
  assert.equal(stack.count(), 0);
  assert.equal(doc.body.children.length, 0, '全部关闭后空 ov-host 已从 body 移除，零残留 DOM');
  assert.equal(stack.hostElement, null);

  // 再次打开自动重建干净 host
  stack.open({ id: 'c', modal: false, el: makeFakeNode() });
  assert.ok(doc.body.children.length === 1 && doc.body.children[0].className === 'ov-host');
  assert.equal(stack.count(), 1);
  console.log('✅ 1) Back 监听幂等、Escape 单次 LIFO 与空栈 host 零残留 DOM 通过');
}

// 2) untrack 只解除栈跟踪，不触发 onClose、不移除 inPlace DOM
{
  const doc = makeFakeDoc();
  const stack = createOverlayStack({ doc });
  const el = makeFakeNode('div');
  doc.body.appendChild(el);
  let closedCalls = 0;
  const h = stack.open({ id: 'innerhtml-viewer', inPlace: true, modal: false, el, onClose: () => { closedCalls++; } });
  assert.equal(stack.count(), 1);
  h.untrack();
  assert.equal(stack.count(), 0);
  assert.equal(closedCalls, 0, 'untrack 绝不触发 onClose 回调（避免重入 render）');
  assert.equal(el.parentNode, doc.body, 'untrack 绝不移除外部管理的 inPlace DOM 节点');
  // untrack 后重新 open 新的 DOM 节点不触发 replace 关闭旧回调
  const el2 = makeFakeNode('div');
  doc.body.appendChild(el2);
  stack.open({ id: 'innerhtml-viewer', inPlace: true, modal: false, el: el2, onClose: () => { closedCalls += 10; } });
  assert.equal(closedCalls, 0);
  stack.closeTop('escape'); // 正常栈关闭才触发回调
  assert.equal(closedCalls, 10);
  assert.equal(el2.parentNode, doc.body, 'inPlace 正常 close 不删 DOM，只触发回调交给持有方隐藏');
  console.log('✅ 2) untrack 无感更新栈跟踪语义通过');
}

// 3) 静态守卫：Escape 自监听清零 + 全局 keydown 监听白名单
{
  for (const rel of ['src/shared/theme/dialog.js', 'src/shared/shortcuts.js', 'src/pages/album.js', 'src/client/ui/photo-viewer.js']) {
    const s = readFileSync(rel, 'utf8');
    assert.ok(!s.includes("key === 'Escape'") && !s.includes('key==="Escape"'), `${rel} 不得再自行监听 Escape 关闭弹层`);
  }
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = resolve(dir, e.name);
    return e.isDirectory() ? walk(p) : (e.name.endsWith('.js') ? [p] : []);
  });
  const allowed = new Set([
    resolve('src/shared/ui/overlay-stack.js'), // 唯一返回栈 Escape LIFO
    resolve('src/shared/shortcuts.js'), // 全局键盘快捷键分发（已无 Escape 分支）
    resolve('src/pages/map/lens/lens-search.js'), // 搜索 input 内局部按键（Enter 选中/Esc 收下拉 blur）
    resolve('src/client/ui/photo-viewer.js'), // 大图查看器容器（tabindex=-1）局部方向键左右切换/上下抽屉，不监听 Escape
  ]);
  const bad = [];
  for (const f of walk('src')) {
    const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    if (/addEventListener\(\s*['"]keydown['"]/.test(code) && !allowed.has(resolve(f))) bad.push(f);
  }
  assert.deepEqual(bad, [], '新增 keydown 监听须审查返回链归属，禁止浮层再私自监听：' + bad.join(', '));
  // 模态层开启时挂 ov-modal-active 锁滚动，清空后移除；非模态详情层不加锁
  {
    const d2 = makeFakeDoc();
    const st2 = createOverlayStack({ doc: d2 });
    const a = makeFakeNode(); const b = makeFakeNode();
    st2.open({ id: 'sheet-modal', modal: true, el: a });
    assert.equal(d2.documentElement.classList.contains('ov-modal-active'), true, '模态层打开挂 ov-modal-active');
    st2.open({ id: 'map-detail-nonmodal', modal: false, el: b });
    st2.close('sheet-modal', 'test');
    assert.equal(d2.documentElement.classList.contains('ov-modal-active'), false, '仅剩非模态层时释放 ov-modal-active（不锁地图手势）');
    st2.closeAll('done');
  }
  console.log('✅ 3) 静态守卫：浮层自监听 Escape 清零与 keydown 白名单通过（含 inPlace 不删 DOM 与模态滚动锁）');
}

console.log('P3.2 统一返回中枢质量门全部通过');
