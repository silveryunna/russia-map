// Web ↔ 原生 TrackRecorder 持续定位桥封装（GPX-3）
// 三种运行环境显式区分、绝不误触原生调用：
//   browser    —— 普通浏览器或 7100 预览：无原生桥，返回 code='not-native'；
//   old-shell  —— 已安装的旧版安卓 APK：Capacitor 桥存在但没有 TrackRecorder 插件（远程网页热更新先于 APK 升级时常见），
//                 返回 code='plugin-unavailable' 并引导升级 APK；
//   native     —— 含 TrackRecorder 插件的新版安卓壳：走 callNative（自动带 Bearer 无关的原生 IPC）。
import { isNativeApp, callNative } from './native-bridge.js';
import { nativeRecordingToSession } from '../domain/track/native-recording.js';
import { validateTrackSession } from '../domain/track/model.js';

export const TRACK_RECORDER_PLUGIN = 'TrackRecorder';

export function detectTrackRecorderEnv(win = globalThis.window) {
  if (!isNativeApp(win)) return 'browser';
  const plugins = win && win.Capacitor ? win.Capacitor.Plugins : null;
  return plugins && plugins[TRACK_RECORDER_PLUGIN] ? 'native' : 'old-shell';
}

function unavailableResult(env) {
  if (env === 'old-shell') {
    return { ok: false, supported: false, code: 'plugin-unavailable', message: '当前 App 壳版本不含轨迹定位插件，请升级安装新版 APK 后使用原生记录' };
  }
  return { ok: false, supported: false, code: 'not-native', message: '原生后台持续定位记录仅在安卓 App 内可用（网页端请用 GPX 导入）' };
}

export async function getNativeRecorderStatus({ win } = {}) {
  const w = win || globalThis.window;
  const env = detectTrackRecorderEnv(w);
  if (env !== 'native') return unavailableResult(env);
  try {
    const r = await callNative(TRACK_RECORDER_PLUGIN, 'getStatus', {}, w);
    return { ok: true, supported: true, ...r };
  } catch (e) {
    return { ok: false, supported: false, code: 'error', message: String(e && e.message || e) };
  }
}

export async function startTrackRecording({ minIntervalMs = 3000, minDistanceM = 3 } = {}, { win } = {}) {
  const w = win || globalThis.window;
  const env = detectTrackRecorderEnv(w);
  if (env !== 'native') return unavailableResult(env);
  try {
    const perm = await callNative(TRACK_RECORDER_PLUGIN, 'requestLocationPermission', {}, w);
    if (!perm || !perm.ok) {
      return { ok: false, supported: true, code: 'permission-denied', message: '未授予精确位置权限，无法开始持续定位记录（可在系统设置中开启）' };
    }
    const r = await callNative(TRACK_RECORDER_PLUGIN, 'startRecording', { minIntervalMs, minDistanceM }, w);
    if (r && r.ok === false) return r;
    return { ok: true, supported: true, ...r };
  } catch (e) {
    return { ok: false, supported: true, code: 'error', message: '启动原生记录失败：' + String(e && e.message || e) };
  }
}

export async function stopTrackRecording({ id, title = '原生跑步记录', activity = 'run', createdAtMs, timeZone = 'UTC' } = {}, { win } = {}) {
  const w = win || globalThis.window;
  const env = detectTrackRecorderEnv(w);
  if (env !== 'native') return unavailableResult(env);
  try {
    const r = await callNative(TRACK_RECORDER_PLUGIN, 'stopRecording', {}, w);
    const session = nativeRecordingToSession(r, { id, title, activity, createdAtMs, timeZone });
    const check = validateTrackSession(session);
    if (!session.segments.length || !check.ok) {
      return { ok: false, supported: true, code: 'too-few-points', message: '本次记录有效定位点不足 2 个（或都在原地未移动），未生成轨迹', session: null };
    }
    return { ok: true, supported: true, session, pointCount: r.pointCount ?? 0, segmentCount: session.segments.length };
  } catch (e) {
    return { ok: false, supported: true, code: 'error', message: '读取原生记录结果失败：' + String(e && e.message || e) };
  }
}

export async function cancelTrackRecording({ win } = {}) {
  const w = win || globalThis.window;
  const env = detectTrackRecorderEnv(w);
  if (env !== 'native') return unavailableResult(env);
  try {
    await callNative(TRACK_RECORDER_PLUGIN, 'cancelRecording', {}, w);
    return { ok: true };
  } catch (e) {
    return { ok: false, supported: true, code: 'error', message: String(e && e.message || e) };
  }
}
