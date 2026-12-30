import '../shared/base.css';
import './notes.css';
import '../shared/ui/text-tabs.css';
import './plan.css';
import './form-common.css';
import { hasCheckin, totalVisits } from '../domain/trip/visit-projection.js';
import { michelinDimsForPoint } from '../domain/rating-summary.js';
import { dateInZone } from '../domain/local-date.js';
import { openVisitRepository } from '../client/storage/visit-repository.js';
import { createPostsSection } from '../client/ui/posts-section.js';
import { unwrapSyncEngine, loadUserSyncEngine } from '../client/ui/sync-engine-ref.js';
import { createPostsApi } from '../client/api/modules/posts.js';
import { showDegradedBanner } from '../shared/degraded-banner.js';
import { initDataSafety } from '../shared/data-safety.js';
import { showUndoToast } from '../shared/undo-toast.js';
import { loadRegions, visiblePoints } from '../shared/regions.js';
import { getPlaceDirectory } from '../shared/place-directory.js';
import { readUser } from '../shared/auth-session.js';

export function mountNotesPage(el = null, ctx = {}) {
  let disposed = false;
  const _cleanups = [];
  const _timers = new Set();
  const _listen = (t, type, fn, opts) => {
    if (t && typeof t.addEventListener === 'function') {
      t.addEventListener(type, fn, opts);
      _cleanups.push(() => { try { t.removeEventListener(type, fn, opts); } catch { /* ignore */ } });
    }
  };
  const _setInterval = (fn, ms) => { const id = setInterval(fn, ms); _timers.add(id); return id; };
  const _trackSub = (obj, method, ...args) => {
    if (!obj || typeof obj[method] !== 'function') return null;
    const u = obj[method](...args);
    if (typeof u === 'function') _cleanups.push(u);
    return u;
  };
  const _trackedShortcuts = (actions) => { const stop = installShortcuts(actions); if (typeof stop === 'function') _cleanups.push(stop); return stop; };
  const _trackedShareBtn = (opts) => { const b = mountShareButton(opts); if (b) _cleanups.push(() => { if (b.parentNode) b.parentNode.removeChild(b); }); return b; };

  // 「笔记与心得」页（合并原朋友投稿心得流与旅行笔记打卡足迹/私人米其林）：
  // - 主 Tab 1「笔记与心得」：posts 流（公开/私人即发即见、离线短评 Outbox 自动补传）；
  // - 主 Tab 2「打卡足迹」：足迹仪表盘 + 打卡清单 + 私人米其林维度评分 + 一键公开为心得；
  // - 旧静态 Markdown 笔记轨与旧实况快照轨均已退役（只读服务端 posts 与本机打卡分区库）。


  const $app = el || document.getElementById('notes-app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COUNTRY = (c) => ({ '莫斯科': '俄罗斯', '莫斯科州/近郊': '俄罗斯', '圣彼得堡': '俄罗斯', '叶卡捷琳堡': '俄罗斯', '阿拉木图': '哈萨克斯坦', '哈尔滨': '中国', '伊宁': '中国', '三亚': '中国' }[c] || '其他');
  const COUNTRY_ORDER = { '中国': 0, '俄罗斯': 1, '哈萨克斯坦': 2, '其他': 3 };

  const params = new URLSearchParams(location.search);
  let mainTab = (params.get('tab') === 'footprint' || params.get('view') === 'checkins' || params.get('place')) ? 'footprint' : 'posts';
  const initialPointFilter = params.get('pointId') || '';
  const initialPlace = params.get('place') || '';

  let points = [];
  let meta = { cities: [], cityColors: {} };
  let visitRepo = null;
  let checked = {};
  let myRatings = new Map(); // placeId -> place_rating 本地记录（P2.1 起评分独立于 Visit 存储）

  async function reloadMyRatings() {
    const store = visitRepo && visitRepo.store;
    if (!store || typeof store.listPlaceRatings !== 'function') return;
    const list = await store.listPlaceRatings();
    myRatings = new Map((list || []).map((r) => [r.placeId || r.id, r]));
  }
  let collapsed = new Set();
  let query = '';
  let editing = params.get('place') || null;
  let postsSection = null;
  let toastMsgTimer = null;

  function toast(msg) {
    document.querySelectorAll('.notes-toast').forEach((n) => n.remove());
    const t = document.createElement('div');
    t.className = 'plan-toast notes-toast show';
    t.textContent = msg;
    document.body.appendChild(t);
    clearTimeout(toastMsgTimer);
    toastMsgTimer = setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3600);
  }

  const nonPending = () => points.filter((p) => !p.pending);
  const ck = (id) => hasCheckin(checked, id);

  function dashboardHTML() {
    const all = nonPending();
    const done = all.filter((p) => ck(p.id));
    const pend = points.length - all.length;
    const visits = totalVisits(checked);
    const byCountry = {};
    for (const p of all) {
      const cn = COUNTRY(p.city);
      byCountry[cn] = byCountry[cn] || { total: 0, done: 0 };
      byCountry[cn].total++;
      if (ck(p.id)) byCountry[cn].done++;
    }
    const countries = Object.keys(byCountry).sort((a, b) => (COUNTRY_ORDER[a] ?? 9) - (COUNTRY_ORDER[b] ?? 9));
    return `<section class="dash card">
      <div class="dash-top">
        <div class="ring-lbl">完成度 ${all.length ? Math.round(done.length / all.length * 100) : 0}%</div>
        <div class="dash-nums">
          <div class="dn-row"><b>${all.length}</b><span>点位</span></div>
          <div class="dn-row"><b class="dn-done">${done.length}</b><span>已打卡</span></div>
          <div class="dn-row"><b>${visits}</b><span>累计次数</span></div>
          <div class="dn-row"><b>${pend}</b><span>待核</span></div>
        </div>
      </div>
      <div class="dash-countries">${countries.map((cn) => `<span class="cc-chip">${esc(cn)} <b>${byCountry[cn].done}</b>/${byCountry[cn].total}</span>`).join('')}</div>
      <div class="dash-cities">
        ${[...meta.cities].filter((city) => all.some((p) => p.city === city)).map((city) => {
          const list = all.filter((p) => p.city === city);
          const d = list.filter((p) => ck(p.id)).length;
          return `<div class="dc-row"><span class="dc-name">${esc(city)}</span><span class="dc-bar"><i style="width:${list.length ? Math.round(d / list.length * 100) : 0}%"></i></span><span class="dc-num">${d}/${list.length}</span></div>`;
        }).join('')}
      </div>
    </section>`;
  }

  function ratingEditorHtml(p, ratingRec) {
    const dims = michelinDimsForPoint(p);
    const cur = (ratingRec && ratingRec.dims) || {};
    const numHint = ratingRec && ratingRec.overall != null ? `<div class="fr-note">已存综合分：${esc(ratingRec.overall)}（选择下方维度分保存后按维度计）</div>` : '';
    const visHint = ratingRec ? `<div class="fr-note">当前评分可见性：${ratingRec.visibility === 'public' ? '公开（计入公开均分）' : ratingRec.visibility === 'team' ? '团队可见' : '仅自己可见'}</div>` : '';
    return `<div style="margin-top:6px">
      <div class="fr-note">我的私人米其林维度分（5 为最好，全部正向；默认仅自己可见，点「公开为心得」同步公开评分）：</div>
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:4px">
        ${dims.map((d) => `<label style="display:flex;justify-content:space-between;align-items:center;gap:6px">${esc(d)}
          <select data-rdim="${esc(d)}" style="min-width:76px">
            <option value="">未评</option>
            ${[5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${Number(cur[d]) === n ? 'selected' : ''}>${n}</option>`).join('')}
          </select>
        </label>`).join('')}
      </div>
      ${numHint}${visHint}
    </div>`;
  }

  function checklistHTML() {
    const q = query.toLowerCase();
    const all = nonPending().filter((p) => !q || p.name.toLowerCase().includes(q) || (p.name_en || '').toLowerCase().includes(q) || p.type.includes(q));
    const byCity = new Map();
    for (const p of all) {
      if (!byCity.has(p.city)) byCity.set(p.city, []);
      byCity.get(p.city).push(p);
    }
    const cities = [...byCity.keys()].sort((a, b) => {
      const ra = COUNTRY_ORDER[COUNTRY(a)], rb = COUNTRY_ORDER[COUNTRY(b)];
      return ra !== rb ? ra - rb : meta.cities.indexOf(a) - meta.cities.indexOf(b);
    });
    let html = `<section class="card">
      <div class="card-head"><h2>打卡清单与私人米其林</h2>
        <input id="cl-search" class="cl-search" type="text" placeholder="搜索点位 / 类型…" value="${esc(query)}">
      </div>
      <div class="fr-note" style="padding:0 12px 8px">勾选即打卡（取消打卡为软删可撤销，历史记录保留）；点「评分」记录日期/次数/感想/私人米其林维度分，并可公开为点位心得。</div>`;
    if (!all.length) html += '<div class="empty">无匹配点位</div>';

    for (const city of cities) {
      const list = byCity.get(city);
      const d = list.filter((p) => ck(p.id)).length;
      const isCol = collapsed.has(city);
      html += `<div class="cl-city" data-toggle="${esc(city)}">
        <span class="cl-arrow">${isCol ? '▶' : '▼'}</span>
        <span class="cl-name">${esc(COUNTRY(city))} · ${esc(city)}</span>
        <span class="cl-count">${d}/${list.length}</span>
      </div>`;
      if (!isCol) for (const p of list) {
        const isDone = ck(p.id);
        const info = checked[p.id] || {};
        const sub = isDone ? [info.last, info.n > 1 ? `第 ${info.n} 次` : '', info.note].filter(Boolean).join(' · ') : '';
        html += `<div class="cl-row${isDone ? ' done' : ''}">
          <input type="checkbox" data-check="${esc(p.id)}" ${isDone ? 'checked' : ''} aria-label="打卡 ${esc(p.name)}">
          <span class="cl-pname">${esc(p.name)}${sub ? `<span class="cl-ckinfo">${esc(sub)}</span>` : ''}</span>
          <span class="cl-ptype">${esc(p.type)}</span>
          <button type="button" class="pl-btn small" data-edit="${esc(p.id)}">评分/记录</button>
        </div>`;
        if (editing === p.id) {
          html += `<div class="cl-editor card" data-editor="${esc(p.id)}">
            <div class="fr-note">点位：<b>${esc(p.name)}</b>（${esc(p.city)}）</div>
            <label>日期 <input type="date" data-f="last" value="${esc(info.last || dateInZone())}"></label>
            <label>第几次 <input type="number" data-f="n" min="1" max="99" value="${info.n || 1}"></label>
            <label>一句话感想 <input type="text" data-f="note" maxlength="200" placeholder="如：傍晚人很少，出片率高" value="${esc(info.note || '')}"></label>
            ${ratingEditorHtml(p, myRatings.get(p.id))}
            <div class="cl-editor-ops" style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
              <button type="button" class="pl-btn primary small" data-save="${esc(p.id)}">保存到打卡与评分</button>
              <button type="button" class="pl-btn small" data-share-moment="${esc(p.id)}">公开为心得</button>
              <button type="button" class="pl-btn small" data-cancel>收起</button>
            </div>
            <div class="fr-note">评分独立保存在「我的私人米其林」（一人一点位一行，自动同步到账号）；「保存到打卡与评分」默认仅自己可见；点「公开为心得」会把感想文字发到公开心得流并把本次评分设为公开计入均分。</div>
          </div>`;
        }
      }
    }
    return html + '</section>';
  }

  function renderFootprint() {
    const pane = document.getElementById('notes-foot-pane');
    if (!pane) return;
    pane.innerHTML = dashboardHTML() + checklistHTML();
    const s = pane.querySelector('#cl-search');
    if (s) {
      _listen(s, 'input', () => {
        query = s.value;
        renderFootprint();
        const s2 = document.getElementById('cl-search');
        if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); }
      });
    }
    if (editing && initialPlace === editing) {
      // 初次从外链跳入自动滚到编辑器一次
      pane.querySelector(`[data-editor="${CSS.escape(editing)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  async function saveFootEditor(id, { share = false } = {}) {
    const pane = document.getElementById('notes-foot-pane');
    const box = pane?.querySelector(`[data-editor="${CSS.escape(id)}"]`);
    if (!box) return null;
    const get = (f) => box.querySelector(`[data-f="${f}"]`)?.value ?? '';
    const rating = {};
    box.querySelectorAll('[data-rdim]').forEach((sel) => {
      if (sel.value !== '') rating[sel.dataset.rdim] = Number(sel.value);
    });
    const hasRating = Object.keys(rating).length > 0;
    if (!ck(id)) {
      // 还没打卡直接点保存/公开：先补一条打卡
      await visitRepo.toggle(id);
    }
    await visitRepo.update(id, {
      last: get('last'), n: get('n'), note: get('note'),
    });
    // 评分写入独立 placeRatings 表（成员库自动同事务入 Outbox 经统一引擎同步；游客仅存本机）
    const store = visitRepo.store;
    const prevR = typeof store.getPlaceRating === 'function' ? await store.getPlaceRating(id) : null;
    if (hasRating) {
      const visibility = share ? 'public' : (prevR?.visibility || 'private');
      const sr = await store.savePlaceRating({ placeId: id, overall: null, dims: rating, visibility });
      if (!sr.ok) throw new Error(sr.error || '评分保存失败');
    } else if (prevR && Object.keys(prevR.dims || {}).length > 0) {
      await store.deletePlaceRating(id); // 用户显式把所有维度改为未评 → 软删评分（防云端复活）
    }
    await reloadMyRatings();
    checked = visitRepo.getCheckins();
    const info = checked[id] || {};

    if (share) {
      const noteBody = (get('note').trim() || (hasRating ? `私人米其林评分：${Object.entries(rating).map(([k, v]) => `${k} ${v}`).join('、')}` : ''));
      if (!noteBody) { toast('请先填评分或一句感想，再公开为心得'); return info; }
      const postsApi = createPostsApi();
      const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
      try {
        if (!onlineNow) throw Object.assign(new Error('offline'), { status: 0 });
        await postsApi.createPost({ kind: 'moment', visibility: 'public', title: '', body: noteBody, pointId: id });
        // 触发一次统一同步把刚设为 public 的 place_rating 推上云，公开聚合立即生效
        await loadUserSyncEngine().then((b) => (b && b.engine ? b.engine.syncNow() : null)).catch(() => {});
        toast('已公开为心得！评分已设为公开并计入点位评分');
      } catch (e) {
        if (e.status === 401 || e.status === 403) {
          toast('公开心得需要先登录，请先到「我的」或「笔记与心得」登录');
          return info;
        }
        if (e.status === 0) {
          const eng = unwrapSyncEngine(await loadUserSyncEngine().catch(() => null));
          if (eng && typeof eng.enqueueOfflineMoment === 'function') {
            await eng.enqueueOfflineMoment({ kind: 'moment', visibility: 'public', title: '', body: noteBody, pointId: id });
            toast('当前离线：评分与心得已存入本机队列，联网后自动同步发布');
          } else {
            toast('离线且未登录，请联网并登录后再公开');
          }
        } else {
          toast('公开失败：' + e.message);
        }
      }
    }
    return info;
  }

  function switchMainTab(next) {
    mainTab = next;
    const foot = document.getElementById('notes-foot-pane');
    const postPane = document.getElementById('notes-posts-pane');
    if (foot) foot.style.display = mainTab === 'footprint' ? '' : 'none';
    if (postPane) postPane.style.display = mainTab === 'posts' ? '' : 'none';
    $app.querySelectorAll('[data-main-tab]').forEach((b) => { b.classList.toggle('is-on', b.dataset.mainTab === mainTab); b.setAttribute('aria-pressed', String(b.dataset.mainTab === mainTab)); });
  }

  function renderShell() {
    $app.innerHTML = `
      <div class="text-tabs" role="group" aria-label="笔记页主视图" style="margin-bottom:var(--sp-3)">
        <button type="button" class="text-tab${mainTab === 'posts' ? ' is-on' : ''}" data-main-tab="posts" aria-pressed="${mainTab === 'posts'}">笔记与心得</button>
        <button type="button" class="text-tab${mainTab === 'footprint' ? ' is-on' : ''}" data-main-tab="footprint" aria-pressed="${mainTab === 'footprint'}">打卡足迹与私人米其林</button>
      </div>
      <div id="notes-posts-pane"></div>
      <div id="notes-foot-pane"></div>`;
    $app.querySelectorAll('[data-main-tab]').forEach((b) => { b.onclick = () => switchMainTab(b.dataset.mainTab); });
    switchMainTab(mainTab);
  }

  // 事件委托（footprint 内部按钮/复选框/折叠）
  _listen($app, 'click', async (e) => {
    const pane = e.target.closest('#notes-foot-pane');
    if (!pane) return;
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      e.preventDefault();
      const id = editBtn.dataset.edit;
      if (!ck(id)) {
        try { await visitRepo.toggle(id); checked = visitRepo.getCheckins(); } catch { return toast('打卡失败'); }
      }
      editing = editing === id ? null : id;
      renderFootprint();
      return;
    }
    if (e.target.closest('[data-cancel]')) { editing = null; renderFootprint(); return; }
    const saveBtn = e.target.closest('[data-save]');
    if (saveBtn) {
      const info = await saveFootEditor(saveBtn.dataset.save).catch((err) => { toast('保存失败：' + err.message); return null; });
      if (info) { editing = null; renderFootprint(); toast('已保存'); }
      return;
    }
    const shareBtn = e.target.closest('[data-share-moment]');
    if (shareBtn) {
      shareBtn.disabled = true;
      const info = await saveFootEditor(shareBtn.dataset.shareMoment, { share: true });
      if (info) renderFootprint();
      return;
    }
    const t = e.target.closest('[data-toggle]');
    if (t) {
      const k = t.dataset.toggle;
      collapsed.has(k) ? collapsed.delete(k) : collapsed.add(k);
      renderFootprint();
    }
  });

  _listen($app, 'change', async (e) => {
    const cb = e.target.closest('input[data-check]');
    if (!cb || !visitRepo) return;
    let added = false;
    try { added = await visitRepo.toggle(cb.dataset.check); } catch { /* 配额横幅已处理 */ }
    checked = visitRepo.getCheckins();
    renderFootprint();
    if (!added && visitRepo.undoable()) showUndoToast('已取消该点位打卡（历史记录保留）', () => visitRepo.undoDelete());
  });

  const ready = (async () => {
    renderShell();
    const [repo, pts, mt, regions] = await Promise.all([
      openVisitRepository({ onChange: (next) => { checked = next; if (points.length && mainTab === 'footprint') renderFootprint(); } }),
      getPlaceDirectory().getAll(),
      getPlaceDirectory().getMeta(),
      loadRegions(),
    ]);
    visitRepo = repo;
    checked = repo.getCheckins();
    points = visiblePoints(pts, regions || null);
    meta = mt;
    await reloadMyRatings();
    if (repo.store && typeof repo.store.subscribe === 'function') {
      _trackSub(repo.store, 'subscribe', (ch) => {
        if (ch && (ch.area === 'placeRatings' || ch.area === 'sync-remote')) {
          reloadMyRatings().then(() => { if (mainTab === 'footprint') renderFootprint(); }).catch(() => {});
        }
      });
    }
    if (initialPlace) {
      const p0 = points.find((p) => p.id === initialPlace);
      if (p0) collapsed.delete(p0.city);
    }
    renderFootprint();

    const initialAuthUid = (readUser() || {}).id || null;
    postsSection = createPostsSection(document.getElementById('notes-posts-pane'), {
      points, initialPointId: initialPointFilter, onToast: toast,
      onAuthChange: (nextUser) => {
        // 确保 runtime-sync 会话协调器模块已加载（模块顶层会自动对齐当前会话引擎与胶囊）
        import('../client/storage/runtime-sync.js').then(() => {
          const nextUid = (nextUser && nextUser.id) || ((readUser() || {}).id) || null;
          if (nextUid !== initialAuthUid && !disposed) window.location.reload(); // 同页换号整页干净切换身份库与私有内存
        }).catch(() => {});
      },
    });
    try {
      await postsSection.mount();
    } catch (err) {
      console.warn('心得发布区局部加载失败（打卡足迹保留）', err);
      const pane = document.getElementById('notes-posts-pane');
      if (pane) {
        pane.innerHTML = `<div class="notes-posts-fallback" role="status"><b>心得发布区暂时未能加载</b><p>上方打卡足迹与本机数据不受影响，请稍后重试。</p><button type="button" id="notes-posts-retry">重新加载心得区</button></div>`;
        const retry = document.getElementById('notes-posts-retry');
        if (retry) retry.onclick = () => window.location.reload();
      }
    }
    if (repo.degraded) showDegradedBanner('IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限');
    else void initDataSafety({ store: repo.store }).catch(() => {});
  })().catch((err) => {
    $app.innerHTML = `<div class="empty">加载失败：${esc(err.message)}</div>`;
  });



  return {
    ready: Promise.resolve(typeof ready !== 'undefined' ? ready : undefined),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const id of _timers) { try { clearInterval(id); } catch { /* ignore */ } }
      _timers.clear();
      for (const fn of _cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    },
  };
}
