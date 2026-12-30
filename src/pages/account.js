// 「我的」页面组装根（纯 mount 导出、零顶层副作用）：
// 只负责会话/登录退出、仓储与详情 opener 生命周期、子模块接线与销毁；
// 作品流在 account/works-feed.js，设置 Sheet 在 account/settings-sheet.js，登录弹层在 account/login-sheet.js，管理员面板在 account/admin-panels.js。
import '../shared/base.css';
import './form-common.css';
import './plan.css';
import './account-dossier.css';
import '../shared/ui/place-tile.css';
import '../shared/ui/text-tabs.css';
import { apiFetch } from '../shared/http.js';
import { readToken, readUser, saveSession, clearSession } from '../shared/auth-session.js';
import { createAIClient } from './plan/ai.js';
import { initTheme } from '../shared/theme/runtime.js';
import { openVisitRepository } from '../client/storage/visit-repository.js';
import { getPlaceDirectory } from '../shared/place-directory.js';
import { getAppOverlayStack } from '../shared/ui/back-manager.js';
import { createSharedPlaceDetailOpener } from '../client/ui/place-detail-opener.js';
import { createAccountWorksFeed } from './account/works-feed.js';
import { createAccountSettingsSheet } from './account/settings-sheet.js';
import { openAccountLoginSheet } from './account/login-sheet.js';

const SETTINGS_SHEET_ID = 'account-settings-sheet';
const LOGIN_SHEET_ID = 'account-login-sheet';

export function mountAccountPage(el = null, ctx = {}) {
  let disposed = false;
  const _cleanups = [];
  const _listen = (t, type, fn, opts) => {
    if (t && typeof t.addEventListener === 'function') {
      t.addEventListener(type, fn, opts);
      _cleanups.push(() => { try { t.removeEventListener(type, fn, opts); } catch { /* ignore */ } });
    }
  };

  const $app = el || document.getElementById('account-app');
  const stack = getAppOverlayStack(document);
  const aiClient = createAIClient();
  initTheme();

  let token = readToken();
  let me = token ? readUser() : null;
  let visitRepo = null;
  let visitRepoUserId = undefined; // 记录当前 visitRepo 所属身份，防换号后复用旧账号本机库
  let detailOpener = null;
  const initialParams = new URLSearchParams(window.location.search);

  async function ensureVisitRepo() {
    const curUid = (readUser() || {}).id || null;
    if (!visitRepo || visitRepoUserId !== curUid) {
      visitRepo = await openVisitRepository();
      visitRepoUserId = curUid;
    }
    return visitRepo;
  }

  function toast(msg) {
    if (disposed) return;
    const t = document.createElement('div');
    t.className = 'plan-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('show'), 20);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3200);
  }

  async function doLogin(username, password) {
    const j = await apiFetch('/api/v1/auth/login', { method: 'POST', body: { username, password }, token: '' });
    token = j.token;
    me = j.user;
    saveSession(token, me); // 触发 AUTH_CHANGED_EVENT，统一会话协调器自动启停引擎
    initTheme();
  }

  async function doLogout() {
    try { await apiFetch('/api/v1/auth/logout', { method: 'POST', body: {} }); } catch { /* 本地照常退出 */ }
    token = '';
    me = null;
    clearSession(); // 触发 AUTH_CHANGED_EVENT，统一会话协调器自动停止引擎并移除旧胶囊
    initTheme();
    settingsSheet.close('logout');
    worksFeed.resetRemoteCaches();
    worksFeed.renderShell();
    void worksFeed.loadLocalData();
  }

  function openLogin() {
    openAccountLoginSheet({
      doc: document, stack, sheetId: LOGIN_SHEET_ID,
      onSubmit: doLogin,
      onSuccess: async () => {
        await worksFeed.loadLocalData();
        worksFeed.renderShell();
        void worksFeed.ensurePostsLoaded(true);
        void worksFeed.ensureAlbumsLoaded(true);
      },
    });
  }

  const worksFeed = createAccountWorksFeed({
    doc: document, appEl: $app, stack,
    getMe: () => me,
    ensureVisitRepo,
    getVisitRepo: () => visitRepo,
    openDetailById: (pid) => detailOpener && detailOpener.openById(pid),
    onToast: toast,
  });

  const settingsSheet = createAccountSettingsSheet({
    doc: document, stack, sheetId: SETTINGS_SHEET_ID, aiClient,
    getMe: () => me,
    setMe: (u) => { me = u; },
    getToken: () => token,
    ensureVisitRepo,
    onProfileSaved: () => worksFeed.renderShell(),
    onToast: toast,
  });

  _listen($app, 'click', async (e) => {
    const t = e.target;
    if (t.closest('#ac-out')) { await doLogout(); return; }
    if (t.closest('[data-open-login]')) { openLogin(); return; }
    const setBtn = t.closest('[data-open-settings]');
    if (setBtn) { settingsSheet.open(setBtn.dataset.openSettings); return; }
    await worksFeed.handleClick(e);
  });
  _listen($app, 'change', (e) => { worksFeed.handleChange(e); });

  const ready = (async () => {
    if (token) {
      try {
        const j = await apiFetch('/api/v1/auth/me');
        me = j.user;
        saveSession(token, me);
      } catch {
        clearSession();
        token = '';
        me = null;
      }
    }
    getPlaceDirectory().getAll().then((pts) => {
      if (!disposed) worksFeed.setPoints(pts);
    }).catch(() => {});
    await ensureVisitRepo().catch(() => {});
    await worksFeed.loadLocalData();
    detailOpener = createSharedPlaceDetailOpener({
      visitRepo,
      isVisited: (p) => {
        try { return !!(visitRepo && visitRepo.getCheckins() && visitRepo.getCheckins()[p.id]); } catch { return false; }
      },
      onToggleVisit: async (id) => {
        const repo = await ensureVisitRepo();
        await repo.toggle(id);
        await worksFeed.loadLocalData();
      },
      onAfterSave: async () => { await worksFeed.loadLocalData(); },
    });
    worksFeed.renderShell();
    if (me) { void worksFeed.ensurePostsLoaded(); void worksFeed.ensureAlbumsLoaded(); }

    if (initialParams.get('view') === 'settings' || initialParams.get('tab') === 'appearance') {
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete('view');
        u.searchParams.delete('tab');
        window.history.replaceState(null, '', u.pathname + u.search);
      } catch { /* ignore */ }
      settingsSheet.open(initialParams.get('tab') === 'appearance' ? 'appearance' : null);
    }
  })();

  return {
    ready: Promise.resolve(ready),
    dispose() {
      if (disposed) return;
      disposed = true;
      settingsSheet.close('dispose');
      if (stack.isOpen(LOGIN_SHEET_ID)) stack.close(LOGIN_SHEET_ID, 'dispose');
      worksFeed.closeSheets();
      worksFeed.destroy();
      if (detailOpener) { try { detailOpener.destroy(); } catch { /* ignore */ } detailOpener = null; }
      for (const fn of _cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    },
  };
}
