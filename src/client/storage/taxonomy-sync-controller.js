// 个人分类同步控制器（轻量独立模块）：刻意不 import 任何轨迹块编码/传输或同步引擎本体（引擎经 engineProvider 动态获取），
// 避免点位库等轻页面为了分类同步被静态拖入 chunk-codec / track-blob-transfer 重链。
// 与 entity-extensions.js 共享同一个模块级 taxonomyRef 对象，保证分类 Handler 与页面 index 对齐。

export const sharedTaxonomyRef = { current: null, applying: 0 };

export function createTaxonomyPersonalSyncController({ index, engineProvider, taxonomyRef: refOpt = null }) {
  const taxonomyRef = refOpt || sharedTaxonomyRef;
    let status = 'idle';
    const statusFns = new Set();
    let timer = null;
    let started = false;
    let unsubIndex = null;
    let unsubEngine = null;
    let engineObj = null;
    const DEBOUNCE_MS = 400;

    const setStatus = (s) => {
      if (s === status) return;
      status = s;
      for (const fn of statusFns) { try { fn(s); } catch { /* ignore */ } }
    };

  const scheduleReconcile = () => {
      if (taxonomyRef.applying > 0) return; // 正在应用远端回写：跳过（基线会在 pull 完成后更新，由基线比对防回声）
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void (async () => {
          const eng = await engineProvider();
          if (!eng) return;
          await eng.reconcileExtensions({ schedule: true });
          setStatus('syncing');
        })().catch(() => setStatus('pending'));
      }, DEBOUNCE_MS);
    };

    return {
    async start() {
        if (started) return;
        started = true;
        taxonomyRef.current = index; // 注册当前页面个人分类 index 给 extension applyRemote/localItems 使用
        unsubIndex = index.onChange(() => scheduleReconcile());
        engineObj = await engineProvider();
        if (engineObj) {
          unsubEngine = engineObj.subscribe((st) => {
            if (st.online === false) setStatus('pending');
            else if (st.running) setStatus('syncing');
            else if (st.pendingCount > 0) setStatus('pending');
            else setStatus('synced');
          });
          await engineObj.reconcileExtensions({ schedule: true });
        }
        return { ok: true };
      },
      flush() {
        if (timer) { clearTimeout(timer); timer = null; }
        return (async () => {
          const eng = engineObj || await engineProvider();
          if (!eng) return { ok: false, offline: true };
          await eng.reconcileExtensions({ schedule: false });
          await eng.syncNow();
          return { ok: true, synced: true };
        })();
      },
      retry() { return this.flush(); },
      onStatus(fn) { statusFns.add(fn); try { fn(status); } catch { /* ignore */ } return () => statusFns.delete(fn); },
      status() { return status; },
      pendingCount() {
        if (!engineObj) return 0;
        return (engineObj.getStatus().counts?.waiting || 0); // 汇总在统一胶囊，此处供旧 UI 粗略指示
      },
      baseRevision() { return 0; },
      dispose() {
        if (timer) { clearTimeout(timer); timer = null; }
        if (unsubIndex) { unsubIndex(); unsubIndex = null; }
        if (unsubEngine) { unsubEngine(); unsubEngine = null; }
        if (taxonomyRef.current === index) taxonomyRef.current = null;
        started = false;
      },
    };
}
