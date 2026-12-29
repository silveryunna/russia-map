// 原生壳 Capacitor Preferences 的本机镜像适配（遵守仓库铁律：严禁静态 import @capacitor/*）
// 只镜像完整本机偏好文档（含设备开关），用于 App 更换服务器 origin 后恢复本机外观与小卡开关；永不直接发网络请求。
const NATIVE_KEY = 'niuma-local-prefs-v1';

function getPlugin(root = globalThis) {
  try {
    const p = root && root.Capacitor && root.Capacitor.Plugins && root.Capacitor.Plugins.Preferences;
    return p && typeof p.get === 'function' && typeof p.set === 'function' ? p : null;
  } catch { return null; }
}

export async function readNativePrefsDoc(root = globalThis) {
  const plugin = getPlugin(root);
  if (!plugin) return null;
  try {
    const r = await plugin.get({ key: NATIVE_KEY });
    if (!r || typeof r.value !== 'string' || !r.value) return null;
    const parsed = JSON.parse(r.value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch { return null; }
}

export async function writeNativePrefsDoc(doc, root = globalThis) {
  const plugin = getPlugin(root);
  if (!plugin) return false;
  try {
    await plugin.set({ key: NATIVE_KEY, value: JSON.stringify(doc) });
    return true;
  } catch { return false; }
}
