/* 安卓下载页：读取与 APK 同目录发布的 release.json 动态渲染版本信息；不缓存元数据 */
(function () {
  const box = document.getElementById('meta-box');
  const btn = document.getElementById('dl-btn');
  const certLine = document.getElementById('cert-line');
  const srvLine = document.getElementById('srv-line');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtSize = (n) => (Number.isFinite(n) ? (n / 1024 / 1024).toFixed(1) + ' MB' : '—');
  const fmtDate = (s) => {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? String(s || '—') : d.toLocaleString('zh-CN', { hour12: false });
  };

  fetch('./release.json', { cache: 'no-store' })
    .then((r) => (r && r.ok ? r.json() : Promise.reject(new Error('HTTP ' + (r && r.status)))))
    .then((m) => {
      box.innerHTML = [
        '<p><strong>当前版本：v' + esc(m.version) + '</strong>（build ' + esc(m.versionCode) + '）</p>',
        '<p>文件大小：' + esc(fmtSize(m.sizeBytes)) + '</p>',
        '<p>构建时间：' + esc(fmtDate(m.builtAt)) + '</p>',
        '<p>适用系统：Android 6.0 及以上</p>',
      ].join('');
      btn.classList.remove('disabled');
      btn.removeAttribute('aria-disabled');
      const fname = 'niuma-travel-v' + String(m.version).replace(/[^A-Za-z0-9._-]/g, '') + '.apk';
      btn.href = './' + fname;
      btn.setAttribute('download', fname);
      btn.textContent = '立即下载 v' + m.version + '（build ' + m.versionCode + '）';
      const fpEl = document.getElementById('file-name-line');
      if (fpEl) fpEl.textContent = '安装包文件名：' + fname;
      certLine.textContent = '证书 SHA-256：' + (m.certSha256 || '—') + '；安装包 SHA-256：' + (m.sha256 || '—');
    })
    .catch(() => {
      box.innerHTML = '<p>安装包信息暂未就绪，请稍后刷新本页重试。</p>';
    });

  fetch('/api/v1/health', { cache: 'no-store' })
    .then((r) => (r && r.ok ? r.json() : null))
    .then((h) => {
      if (h && h.version) srvLine.textContent = '线上服务版本：' + String(h.version).slice(0, 7) + '（服务器与云端同步已就绪）';
    })
    .catch(() => {});
})();
