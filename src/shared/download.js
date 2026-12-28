// 通用文件下载：浏览器走 Blob 触发保存并回收 ObjectURL；安卓原生壳内改走原生写盘 + 系统分享面板
// （可发微信、保存到文件管理器）。原生分享失败（如用户取消）不重复弹浏览器下载，除非是非取消异常。
// 计划页的 Markdown/备份导出与全站备份横幅共用。函数始终 resolve，绝不抛未处理拒绝。

import { isNativeApp, shareTextFile } from './native-bridge.js';

export function browserDownload(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function download(name, text, type = 'application/json') {
  if (isNativeApp()) {
    try {
      return await shareTextFile(name, text);
    } catch (err) {
      const msg = String((err && err.message) || err || '');
      // 用户在系统分享面板主动取消属于正常操作，不报错也不弹第二次下载
      if (/cancel|canceled|cancelled/i.test(msg)) return { ok: false, canceled: true, mode: 'share' };
      // 其它原生异常回退浏览器下载兜底
      try { browserDownload(name, text, type); return { ok: true, mode: 'fallback-download' }; }
      catch { return { ok: false, message: msg }; }
    }
  }
  browserDownload(name, text, type);
  return { ok: true, mode: 'download' };
}
