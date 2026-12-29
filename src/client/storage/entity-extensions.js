// 统一 SyncCore 客户端实体扩展（prefs / taxonomy_personal / track_meta）：
// - 只实现「本地与远端如何落库/取快照/合并语义/推送前准备」，**不含任何网络轮询、定时器调度或独立队列**；
// - 所有实体共用统一引擎的同一个 Outbox 表、同一个调度循环、同一个同步胶囊与冲突面板（Discard/保留服务端同样走引擎统一入口）。
import { accountCloudPayload } from '../../domain/prefs/model.js';
import { getLocalDoc, applyMergedAccount } from '../../shared/prefs/service.js';
import { sessionToCloudMeta } from '../../domain/track/cloud-pack.js';
import { computeTrackFingerprint } from './track-store.js';

const TRACK_CMP_KEYS = ['id', 'title', 'activity', 'source', 'startMs', 'endMs', 'timeZone', 'distanceM', 'movingMs', 'elevationGainM', 'bbox'];

// 本地与远端 cmp 共用同一字段提取口径（不额外舍入业务值）；applyRemote 会把服务端权威元数据覆盖回本地 session，
// 保证「PTC1 量化点重算出的展示 summary/bbox」不会污染云端元数据比较基线（消除跨设备回声重推）。
const normMetaFields = (m, id) => ({
  id,
  title: m.title || '轨迹',
  activity: m.activity || 'unknown',
  source: m.source || 'gpx',
  startMs: Number.isInteger(m.startMs) ? m.startMs : null,
  endMs: Number.isInteger(m.endMs) ? m.endMs : null,
  timeZone: m.timeZone || 'UTC',
  distanceM: Number(m.distanceM) || 0,
  movingMs: Math.round(Number(m.movingMs) || 0),
  elevationGainM: Number(m.elevationGainM) || 0,
  bbox: m.bbox || null,
});
function cmpOfSession(s) { return normMetaFields(sessionToCloudMeta(s), s.id); }
function cmpOfDto(d) { return normMetaFields(d || {}, d?.id ?? null); }

// 模块级共享引用：保证页面同步创建的分类控制器（personalSyncFactory）与异步启动的统一引擎引用同一个 taxonomy index
const sharedTaxonomyRef = { current: null, applying: 0 };
const sharedDedupResults = new Map(); // sessionId -> existingSessionId（重复指纹去重命中记录，供 facade 返回）

export function createEntityExtensions({ store, trackApi, trackTransfer, prefsStore = { getLocalDoc, applyMergedAccount }, taxonomyRef: refOpt = null }) {
  const taxonomyRef = refOpt || sharedTaxonomyRef;
  const dedupResults = sharedDedupResults;

  const extensions = {
    prefs: {
      async applyRemote(changes) {
        for (const ch of changes) {
          if (ch.deletedAt || !ch.data || !ch.data.appearance) continue;
          // prefsStore.applyMergedAccount 约定不触发本地变更 hook（防乒乓），并保留本机 device 小卡开关
          prefsStore.applyMergedAccount(ch.data);
        }
      },
      cmpFromRemote: (ch) => (ch.deletedAt || !ch.data || !ch.data.appearance ? null : ch.data),
      async localItems() {
        const cur = accountCloudPayload(prefsStore.getLocalDoc(), Date.now());
        return [{ id: 'self', cmpData: cur }];
      },
      buildReconcileData(cmpData, baselineCmp) {
        // 纯默认且从未同步过偏好的用户不创建空行（沿用历史 hasCustom 语义）
        if (baselineCmp === undefined && !Object.values(cmpData.clocks || {}).some((c) => Number(c) > 0)) return null;
        return cmpData;
      },
    },

    taxonomy_personal: {
      async applyRemote(changes) {
        const idx = taxonomyRef.current;
        taxonomyRef.applying++;
        try {
          for (const ch of changes) {
            if (!idx) continue;
            const drafts = ch.deletedAt || !ch.data ? {} : (ch.data.drafts || {});
            idx.replacePersonalDrafts(drafts); // 整表对齐服务端快照（Discard/保留服务端也精确等于服务端 drafts）
          }
        } finally {
          taxonomyRef.applying--;
        }
      },
      cmpFromRemote: (ch) => (ch.deletedAt || !ch.data ? {} : (ch.data.drafts || {})),
      async localItems() {
        const idx = taxonomyRef.current;
        if (!idx) return [];
        return [{ id: 'self', cmpData: idx.serializeDrafts() }];
      },
      buildReconcileData(drafts, baselineDrafts) {
        if (baselineDrafts === undefined && Object.keys(drafts).length === 0) return null;
        const out = { drafts };
        if (baselineDrafts && typeof baselineDrafts === 'object') {
          const del = Object.keys(baselineDrafts).filter((k) => !(k in drafts));
          if (del.length) out.deletedKeys = del; // 显式传递「恢复默认删除」意图，服务端 merge 先删后并
        }
        return out;
      },
    },

    track_meta: {
      async applyRemote(changes) {
        for (const ch of changes) {
          const existing = await store.getTrackRecord(ch.id);
          if (ch.deletedAt || (ch.data && ch.data.deletedAt)) {
            if (existing) await store.deleteTrackRecord(ch.id);
            continue;
          }
          if (!ch.data) continue;
          if (existing && existing.serverRevision === ch.revision && existing.session) continue; // 已同步到同 revision 快路径
          const metaDto = ch.data;
          const rebuilt = await trackTransfer.downloadAndRebuildSession(metaDto, {
            localWaypoints: existing?.session?.waypoints || [],
          });
          if (!rebuilt) continue;
          const aligned = {
            ...rebuilt,
            title: metaDto.title ?? rebuilt.title,
            activity: metaDto.activity || rebuilt.activity,
            source: metaDto.source || rebuilt.source,
            timeZone: metaDto.timeZone || rebuilt.timeZone || 'UTC',
            startMs: metaDto.startMs ?? null,
            endMs: metaDto.endMs ?? null,
            bbox: metaDto.bbox || null,
            summary: {
              ...rebuilt.summary,
              distanceM: metaDto.distanceM ?? rebuilt.summary.distanceM,
              movingMs: metaDto.movingMs ?? rebuilt.summary.movingMs,
              elevationGainM: metaDto.elevationGainM ?? rebuilt.summary.elevationGainM,
            },
          };
          const fp = await computeTrackFingerprint(aligned);
          await store.putTrackRecord({ id: aligned.id, fingerprint: fp, session: aligned, serverRevision: ch.revision });
        }
      },
      cmpFromRemote: (ch) => (ch.deletedAt || !ch.data ? null : cmpOfDto(ch.data)),
      cmpFromLocalData: (d) => cmpOfDto(d),
      async localItems() {
        const rows = await store.listTrackRecords();
        const out = [];
        for (const r of rows || []) {
          if (!r || !r.session || r.deletedAt || r.session.deletedAt) continue;
          if (r.cloudDedupOf) continue; // 云端已有同指纹正式会话，本机仅为本地副本：不参与云端元数据推送，防每轮空转认领
          out.push({ id: r.id, cmpData: cmpOfSession(r.session), baseRevision: r.serverRevision || 0 });
        }
        return out;
      },
      buildReconcileData(cmpData) {
        return { ...cmpData, visibility: 'private' }; // track_meta 表仅接受 private（公开分享走 SharePack）
      },
      // push 前准备：① 先指纹去重认领（重复直接 done，不留占位会话也不传块）→ ② 传 PTC1 不可变压缩块 → ③ 推元数据；块未就绪绝不推元数据
      async preparePush(item) {
        if (item.op === 'delete') return { action: 'proceed' }; // 删除直接由 SyncCore 写墓碑，不传块、不认领指纹、绝不提前 done 吞掉
        const rec = await store.getTrackRecord(item.entityId);
        if (!rec || !rec.session) return { action: 'done' }; // 本地已不存在的陈旧 upsert 队列项直接丢弃
        // 1) 先指纹去重认领（重复直接退出：不留占位会话行、不重复传块、不污染云端库）
        const fp = rec.fingerprint && /^[0-9a-f]{64}$/.test(rec.fingerprint) ? rec.fingerprint : null;
        if (fp && trackApi.claimFingerprint) {
          const claim = await trackApi.claimFingerprint(fp, item.entityId);
          if (claim && claim.claimed === false && claim.existingSessionId && claim.existingSessionId !== item.entityId) {
            dedupResults.set(item.entityId, claim.existingSessionId);
            await store.putTrackRecord({ ...rec, cloudDedupOf: claim.existingSessionId });
            return { action: 'done', duplicateOf: claim.existingSessionId };
          }
        }
        // 2) 传不可变压缩块（服务端自动建内部占位父行满足 FK；占位行不进 sync_ops）
        const up = await trackTransfer.uploadSessionBlobs(rec.session);
        if (!up.ok) {
          throw Object.assign(new Error('部分压缩块与云端已有内容分歧，未推送元数据也未覆盖云端块'), { status: 422 });
        }
        // 3) 块已齐全：返回 proceed（若刚自动建了占位行，带上其当前服务端 revision 作为本次正式写入 baseRevision 以便立即对齐）
        const baseRevisionOverride = !rec.serverRevision && Number.isInteger(up.sessionRevision) ? up.sessionRevision : undefined;
        return { action: 'proceed', ...(baseRevisionOverride !== undefined ? { baseRevisionOverride } : {}) };
      },
      async onPushApplied(item, result) {
        const cur = await store.getTrackRecord(item.entityId);
        if (cur) await store.putTrackRecord({ ...cur, serverRevision: result.revision });
      },
    },
  };

  return { extensions, makeTaxonomyPersonalController: createTaxonomyPersonalSyncController, dedupResults: sharedDedupResults, _taxonomyRef: taxonomyRef };
}

/**
 * 个人分类与统一引擎的桥接适配器（同步返回控制器对象；供 pages 层注入 bootstrapTaxonomySync 的 personalSyncFactory）。
 * engineProvider: () => Promise<engine|null>（动态解析统一引擎实例；内部不建任何网络请求/定时器调度轨）。
 */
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
