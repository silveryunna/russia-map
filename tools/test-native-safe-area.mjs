import assert from 'node:assert/strict';
import { applyNativeSafeArea, isNativeAppShell } from '../src/shared/native-safe-area.js';

const origCap = globalThis.Capacitor;
function makeDoc() {
  const props = {};
  const classes = new Set();
  return {
    props, classes,
    doc: {
      documentElement: {
        classList: { add: (c) => classes.add(c) },
        style: { setProperty: (k, v) => { props[k] = v; } },
        dataset: {},
      },
    },
  };
}

try {
  globalThis.Capacitor = { isNativePlatform: () => false };
  const a = makeDoc();
  assert.equal(isNativeAppShell(), false);
  assert.equal(applyNativeSafeArea(a.doc), false);
  assert.equal(a.classes.size, 0);

  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { NativeShell: { getWindowInsets: () => Promise.resolve({ topCssPx: 31 }) } } };
  const b = makeDoc();
  assert.equal(applyNativeSafeArea(b.doc), true);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(b.classes.has('is-native-shell'));
  assert.equal(b.props['--native-status-top'], '35px');
  assert.equal(b.doc.documentElement.dataset.nativeInset, 'native-exact');

  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { NativeShell: {} } };
  const c = makeDoc();
  assert.equal(applyNativeSafeArea(c.doc), true);
  assert.ok(c.classes.has('is-native-shell'));
  assert.equal(c.props['--native-status-top'], undefined); // 旧壳回退 CSS 默认 28px 令牌

  globalThis.Capacitor = { isNativePlatform: () => true, Plugins: { NativeShell: { getWindowInsets: () => Promise.reject(new Error('old shell method missing')) } } };
  const d = makeDoc();
  assert.equal(applyNativeSafeArea(d.doc), true);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(d.props['--native-status-top'], undefined); // 拒绝安静吞掉走默认

  console.log('✅ native-safe-area 原生精确 inset、非原生跳过与旧壳回退测试全部通过');
} finally {
  if (origCap === undefined) delete globalThis.Capacitor;
  else globalThis.Capacitor = origCap;
}
