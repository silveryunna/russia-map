// 浏览器端登录会话（唯一事实源 localStorage['niuma-token-v1']）
// 旧 PHP 后端的 friend-token / admin-token 在新后端 sessions 表里不存在（新库 sha256 校验），
// 首次读取时一次性清理，避免 UI 拿着失效 token 显示假登录态。

import { syncNativeAuthToken } from './native-bridge.js';

export const TOKEN_KEY = 'niuma-token-v1';
export const USER_KEY = 'niuma-user-v1';
export const AUTH_CHANGED_EVENT = 'niuma:auth-changed';
const LEGACY_TOKEN_KEYS = ['friend-token', 'admin-token'];

let legacyCleaned = false;

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function cleanLegacyOnce(s) {
  if (legacyCleaned || !s) return;
  legacyCleaned = true;
  try { for (const k of LEGACY_TOKEN_KEYS) s.removeItem(k); } catch { /* 隐私模式忽略 */ }
}

export function readToken(storage = defaultStorage()) {
  const s = storage;
  cleanLegacyOnce(s);
  try { return s ? (s.getItem(TOKEN_KEY) || '') : ''; } catch { return ''; }
}

export function readUser(storage = defaultStorage()) {
  try {
    const raw = storage ? storage.getItem(USER_KEY) : null;
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

export function saveSession(token, user, storage = defaultStorage()) {
  if (!storage) return;
  try {
    if (token) storage.setItem(TOKEN_KEY, token);
    else storage.removeItem(TOKEN_KEY);
    if (user) storage.setItem(USER_KEY, JSON.stringify(user));
    else storage.removeItem(USER_KEY);
  } catch { /* 存不下时本次会话内存态仍可用（由调用方维护） */ }
  if (storage === defaultStorage()) {
    try { syncNativeAuthToken(); } catch { /* 原生同步失败不影响本地会话 */ }
  }
  // 同页会话变更事件总线（仅真实浏览器默认 localStorage 写入时广播；昵称不变 userId 由订阅方幂等忽略）
  if (storage === defaultStorage() && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      const uid = user && user.id ? user.id : null;
      window.dispatchEvent(new CustomEvent(AUTH_CHANGED_EVENT, { detail: { userId: uid } }));
    } catch { /* 老环境无 CustomEvent 忽略 */ }
  }
}

export function clearSession(storage = defaultStorage()) {
  saveSession('', null, storage);
}
