// 手动界面资源更新包面板（拍板 1A 选 B：手动检查、手动安装、失败自动回滚内置界面，绝不后台静默替换界面）
import { formatBytes } from '../../domain/offline/tile-grid.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import {
  getUiBundleStatus, checkUiBundleUpdate, installUiBundle, rollbackUiBundle,
} from './native-offline-service.js';

const SHEET_ID = 'ui-bundle-sheet';
const CLOSE_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function openUiBundleSheet({ onToast, doc = document, win = window } = {}) {
  const stack = getAppOverlayStack(doc);
  if (stack.isOpen(SHEET_ID)) return;
  const toast = (m) => { if (onToast) onToast(m); };

  const root = doc.createElement('div');
  root.className = 'noff-sheet';
  root.setAttribute('data-ui-bundle-sheet', '1');
  root.innerHTML = `
    <div class="noff-head"><span class="noff-title">界面资源更新包</span><button type="button" class="noff-close" data-uib-close aria-label="关闭">${CLOSE_SVG}</button></div>
    <div class="noff-body">
      <div class="noff-card" data-uib-current><div class="noff-tip">正在读取当前界面版本信息…</div></div>
      <div class="noff-card">
        <div class="noff-card-title">从服务器手动获取新界面</div>
        <p class="noff-tip" style="margin-top:0">本地包 App 的界面与公共点位库都打包在本机安装目录里，网页版更新不会自动同步进来。若服务器发布了新界面更新包，在这里手动安装即可【同时更新界面与最新公共点位数据】，无需重装 APK；安装过程会逐文件校验 SHA-256 并原子切换。</p>
        <div class="noff-row"><button type="button" class="noff-btn is-primary" data-uib-check>检查界面更新</button></div>
        <div data-uib-latest style="margin-top:var(--sp-2)"></div>
      </div>
      <div class="noff-card">
        <div class="noff-card-title">安全与回滚说明</div>
        <p class="noff-tip" style="margin-top:0">· 更新前后界面共享同一个本地应用存储空间，你的打卡、行程、登录状态不会因为切换界面而丢失。<br>· 若新界面包安装后未能正常启动（如白屏），下次打开 App 时原生安全网会自动回退到内置稳定界面。<br>· 若更新包需要更高版本的原生能力（minNativeApi），App 会拒绝安装并提示你先升级 APK，不会强行装上不兼容界面。</p>
      </div>
    </div>`;

  let latest = null;
  let busy = false;

  function renderCurrent(st) {
    const box = root.querySelector('[data-uib-current]');
    if (!box || !st) return;
    const isExt = st.mode === 'external';
    box.innerHTML = `
      <div class="noff-row-between" style="margin-top:0"><b>当前运行界面</b><span class="noff-badge is-on">${isExt ? '手动更新界面' : 'APK 内置界面'}</span></div>
      <div class="noff-tip">运行版本：<b>${esc(st.activeVersion || '—')}</b><br>内置基线版本：<b>${esc(st.bundledVersion || '—')}</b> · 原生接口级别 ${esc(st.nativeApi || 2)}</div>
      ${st.lastRollbackFrom ? `<div class="noff-tip" style="color:var(--text-1)">提示：上次安装的界面（${esc(st.lastRollbackFrom)}）未完成启动确认，App 已自动回退到内置稳定界面，可重新下载安装。</div>` : ''}
      ${isExt ? '<div class="noff-row"><button type="button" class="noff-btn" data-uib-rollback>回退到 APK 内置界面</button></div>' : ''}`;
    const rb = box.querySelector('[data-uib-rollback]');
    if (rb) rb.addEventListener('click', async () => {
      if (!win.confirm('确定回退到 APK 安装包内置的稳定界面吗？当前页面会自动刷新。')) return;
      rb.disabled = true;
      try {
        await rollbackUiBundle();
        toast('正在回退到内置界面并刷新…');
      } catch (e) {
        toast('回退失败：' + (e && e.message || ''));
        rb.disabled = false;
      }
    });
  }

  let currentStatus = null;
  function renderLatest() {
    const box = root.querySelector('[data-uib-latest]');
    if (!box || !latest) return;
    const isSameAsActive = !!(currentStatus && latest.version && currentStatus.activeVersion === latest.version);
    box.innerHTML = `
      <div class="noff-sub">服务器最新界面包版本：<b>${esc(latest.version)}</b> · 大小 ${esc(formatBytes(latest.sizeBytes || 0))}</div>
      ${latest.notes ? `<div class="noff-sub">说明：${esc(latest.notes)}</div>` : ''}
      ${isSameAsActive
        ? `<div class="noff-tip">当前运行的已经是此版本界面，无需重复下载安装。</div>`
        : `<div class="noff-row"><button type="button" class="noff-btn is-primary" data-uib-install ${busy ? ' disabled' : ''}>${busy ? '正在下载校验安装…' : '下载并安装此界面更新包'}</button></div>`}`;
    const btn = box.querySelector('[data-uib-install]');
    if (btn) btn.addEventListener('click', async () => {
      if (!latest || busy) return;
      if (!win.confirm(`确定下载并安装界面更新包 v${latest.version} 吗？\n安装后会自动刷新当前页面加载新界面。已保存的打卡、行程和自动保存在本机的未发布笔记草稿不会丢失；其它表单正在输入未保存的内容建议先保存。`)) return;
      busy = true;
      renderLatest();
      try {
        toast('开始下载界面更新包并逐文件校验…');
        await installUiBundle(latest);
        // 成功后原生会自动刷新当前本地页面，新页面启动后自动 confirmUiBundle
        toast('界面更新包已安装并通过校验，正在刷新界面…');
      } catch (e) {
        busy = false;
        toast('安装失败（未切换现有界面）：' + (e && e.message || ''));
        renderLatest();
      }
    });
  }

  root.addEventListener('click', async (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-uib-close]')) { stack.close(SHEET_ID, 'close-btn'); return; }
    const chk = t.closest('[data-uib-check]');
    if (chk) {
      chk.disabled = true;
      chk.textContent = '正在检查…';
      try {
        currentStatus = await getUiBundleStatus().catch(() => currentStatus);
        latest = await checkUiBundleUpdate();
        renderLatest();
        toast('已获取服务器最新界面更新包信息');
      } catch (err) {
        toast(err && err.message ? err.message : '检查更新失败');
      } finally {
        chk.disabled = false;
        chk.textContent = '检查界面更新';
      }
    }
  });

  stack.open({
    id: SHEET_ID, modal: true, el: root,
    onClose: () => {},
  });
  getUiBundleStatus().then((st) => { currentStatus = st; renderCurrent(st); }).catch((e) => {
    const box = root.querySelector('[data-uib-current]');
    if (box) box.innerHTML = `<div class="noff-tip">读取界面版本失败：${esc(e && e.message || '')}</div>`;
  });
}
