// 统一 SyncCore 客户端轻量载荷适配（刀 2 后仅两类）：
// - prefs：唯一 localStorage 对账实体（PrefsService 单源 + baseline fieldMerge 对账）；
// - track_meta：主库 trackSessions 行级实体（业务写删同事务入 Outbox、落库走 store.applyRemoteChanges 默认分支），
//   本文件只提供两个纯载荷转换钩子（上行 preparePush 传块/指纹认领归一、下行 prepareRemoteChange 下载块重建完整记录），
//   不写业务表、不维护 baseline、不做 localItems 对账补推。
// - 所有实体共用统一引擎的同一个 Outbox 表、同一个调度循环、同一个同步胶囊与冲突面板（Discard/保留服务端同样走引擎统一入口）。
import { accountCloudPayload, defaultPreferences } from '../../domain/prefs/model.js';
import { getLocalDoc, applyMergedAccount } from '../../shared/prefs/service.js';
import { computeTrackFingerprint } from './track-store.js';
import { readNoteFavDoc, applyRemoteNoteFav, replaceNoteFavDoc } from './note-fav-store.js';
import { sanitizeNoteFavPayload, emptyNoteFavDoc } from '../../domain/note/favorites.js';


const sharedDedupResults = new Map(); // sessionId -> existingSessionId（重复指纹去重命中记录，供 facade 返回）

export function createEntityExtensions({ store, trackApi, trackTransfer, prefsStore = { getLocalDoc, applyMergedAccount } }) {
  const dedupResults = sharedDedupResults;

  const extensions = {
    prefs: {
      async applyRemote(changes, ctx = {}) {
        if (ctx && ctx.force === true) {
          // Discard/保留服务端：服务端权威强制覆盖本地账户字段（404 墓碑视为服务端默认态），不做字段 LWW 合并；
          // 默认 payload 全 0 时钟使随后 reconcileExtensions 的 buildReconcileData 返回 null（零反推入队）
          for (const ch of changes) {
            const payload = (ch.deletedAt || !ch.data || !ch.data.appearance)
              ? accountCloudPayload(defaultPreferences(), Date.now())
              : ch.data;
            prefsStore.applyMergedAccount(payload); // 约定不触发本地变更 hook（防乒乓），并保留本机 device 小卡开关
          }
          return { appliedIds: changes.map((c) => c.id) };
        }
        for (const ch of changes) {
          if (ch.deletedAt || !ch.data || !ch.data.appearance) continue;
          // prefsStore.applyMergedAccount 约定不触发本地变更 hook（防乒乓），并保留本机 device 小卡开关
          prefsStore.applyMergedAccount(ch.data);
        }
        return { appliedIds: changes.map((c) => c.id) };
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

    // note_fav：笔记收藏（localStorage 事实源 + baseline 差集对账入统一 Outbox，与 prefs 同一轻量扩展模式）
    note_fav: {
      async applyRemote(changes, ctx = {}) {
        if (ctx && ctx.force === true) {
          // Discard/保留服务端：服务端权威快照整体替换本地（本地 ts 更大的收藏也必须丢弃），不做 LWW 合并；404 墓碑清空本地
          for (const ch of changes) {
            if (ch.deletedAt || !ch.data) replaceNoteFavDoc(null);
            else replaceNoteFavDoc(ch.data);
          }
          return { appliedIds: changes.map((c) => c.id) };
        }
        for (const ch of changes) {
          if (ch.deletedAt || !ch.data) continue; // 非 force 遇墓碑保持跳过，避免误删其它设备的新收藏
          applyRemoteNoteFav(ch.data); // 合并进 localStorage 只通知 UI，不触发本地编辑入队回调（防回声）
        }
        return { appliedIds: changes.map((c) => c.id) };
      },
      cmpFromRemote: (ch) => {
        if (ch.deletedAt || !ch.data) return null;
        // 与 readNoteFavDoc 的 sanitize 输出结构对齐，保证 force 覆盖后 baseline 与 localItems 的 stableStringify 比较一致（零反推）
        return sanitizeNoteFavPayload(ch.data).value || emptyNoteFavDoc();
      },
      async localItems() {
        return [{ id: 'self', cmpData: readNoteFavDoc() }];
      },
      buildReconcileData(cmpData, baselineCmp) {
        // 从未收藏且服务端无快照时不创建空行
        if (baselineCmp === undefined && !Object.keys((cmpData && cmpData.items) || {}).length) return null;
        return cmpData;
      },
    },

    track_meta: {
      // 下行载荷转换：把远端 track_meta DTO 转成主库标准 change（record=完整本地行，或 deletedAt 墓碑；返回 null 表示同 revision 已最新无需写库）
      // 任何网络错误、缺块、哈希不符、清单为空一律抛错（由引擎阻断本页游标推进，下轮重拉），绝不静默跳过
      async prepareRemoteChange(ch, opts = {}) {
        const delAt = ch.deletedAt || (ch.data && ch.data.deletedAt) || null;
        if (delAt) {
          return { entity: 'track_meta', id: ch.id, revision: ch.revision, deletedAt: delAt, data: null };
        }
        if (!ch.data) {
          return { entity: 'track_meta', id: ch.id, revision: ch.revision, deletedAt: Date.now(), data: null };
        }
        const existing = await store.getTrackRecord(ch.id);
        // 增量 pull 快路径：本地已 >= 远端 revision 跳过下载；force（Discard/保留服务端权威覆盖）必须跳过此早退
        if (!opts?.force && existing && existing.session && Number(existing.serverRevision || 0) >= Number(ch.revision || 0)) return null;
        const metaDto = ch.data;
        const rebuilt = await trackTransfer.downloadAndRebuildSession(metaDto, {
          localWaypoints: existing?.session?.waypoints || [],
        });
        if (!rebuilt) throw Object.assign(new Error('云端轨迹块清单为空，暂缓推进同步游标'), { status: 503 });
        const aligned = {
          ...rebuilt,
          title: metaDto.title ?? rebuilt.title,
          activity: metaDto.activity || rebuilt.activity,
          source: metaDto.source || rebuilt.source,
          timeZone: metaDto.timeZone || rebuilt.timeZone || 'UTC',
          startMs: metaDto.startMs ?? rebuilt.startMs ?? null,
          endMs: metaDto.endMs ?? rebuilt.endMs ?? null,
          bbox: metaDto.bbox || rebuilt.bbox || null,
          summary: {
            ...rebuilt.summary,
            distanceM: metaDto.distanceM ?? rebuilt.summary.distanceM,
            movingMs: metaDto.movingMs ?? rebuilt.summary.movingMs,
            elevationGainM: metaDto.elevationGainM ?? rebuilt.summary.elevationGainM,
          },
        };
        const fp = await computeTrackFingerprint(aligned);
        return { entity: 'track_meta', id: aligned.id, revision: ch.revision, deletedAt: null, record: { id: aligned.id, fingerprint: fp, session: aligned } };
      },
      // 上传准备：① 指纹认领去重（命中云端真身则把本地临时 id 归一合并到真身行，返回 done 不重复传块）→ ② 传 PTC1 块 → ③ proceed
      async preparePush(item) {
        if (item.op === 'delete') return { action: 'proceed' };
        const rec = await store.getTrackRecord(item.entityId);
        if (!rec || !rec.session) return { action: 'done' };
        // 兼容刀 2 前本地已残留 cloudDedupOf 标记的副本行：同样归一到真身而非永久跳过
        const legacyDupOf = rec.cloudDedupOf && rec.cloudDedupOf !== item.entityId ? rec.cloudDedupOf : null;
        const fp = rec.fingerprint && /^[0-9a-f]{64}$/.test(rec.fingerprint) ? rec.fingerprint : null;
        let canonicalId = legacyDupOf;
        if (!canonicalId && fp && trackApi.claimFingerprint) {
          const claim = await trackApi.claimFingerprint(fp, item.entityId);
          if (claim && claim.claimed === false && claim.existingSessionId && claim.existingSessionId !== item.entityId) {
            canonicalId = claim.existingSessionId;
          }
        }
        if (canonicalId) {
          // 拉云端真身当前快照确认其存活未删（若刚被并发软删会抛错或 404 → 阻断重试，下轮 claim 活性重绑本 id 自愈）
          const snap = await trackApi.getMetaSnapshot(canonicalId);
          if (!snap || snap.deletedAt || (snap.data && snap.data.deletedAt)) {
            throw Object.assign(new Error('云端同指纹真身已删除，转正常上传重试'), { status: 503 });
          }
          const metaDto = snap.data || {};
          let localCanon = await store.getTrackRecord(canonicalId);
          if (!localCanon || !localCanon.session || Number(localCanon.serverRevision || 0) !== Number(snap.revision || metaDto.revision || 0)) {
            const rebuiltCanon = await trackTransfer.downloadAndRebuildSession({ ...metaDto, id: canonicalId }, {
              localWaypoints: rec.session.waypoints || [],
            });
            if (!rebuiltCanon) throw Object.assign(new Error('云端真身轨迹块暂缺，暂缓归一并重试'), { status: 503 });
            localCanon = { id: canonicalId, session: rebuiltCanon };
          }
          const alignedCanon = {
            ...localCanon.session,
            title: metaDto.title ?? localCanon.session.title,
            activity: metaDto.activity || localCanon.session.activity,
            source: metaDto.source || localCanon.session.source,
            timeZone: metaDto.timeZone || localCanon.session.timeZone || 'UTC',
            bbox: metaDto.bbox || localCanon.session.bbox || null,
          };
          const fpCanon = await computeTrackFingerprint(alignedCanon);
          await store.reconcileCanonicalTrack(item.entityId, { id: canonicalId, fingerprint: fpCanon, session: alignedCanon, serverRevision: snap.revision || metaDto.revision || 1 });
          dedupResults.set(item.entityId, canonicalId); // 仅内存瞬态结果供单次 facade 返回提示，绝不写库持久化
          return { action: 'done', duplicateOf: canonicalId };
        }
        const up = await trackTransfer.uploadSessionBlobs(rec.session);
        if (!up.ok) {
          throw Object.assign(new Error('部分压缩块与云端已有内容分歧，未推送元数据也未覆盖云端块'), { status: 422 });
        }
        const baseRevisionOverride = !rec.serverRevision && Number.isInteger(up.sessionRevision) ? up.sessionRevision : undefined;
        return { action: 'proceed', ...(baseRevisionOverride !== undefined ? { baseRevisionOverride } : {}) };
      },
    },
  };

  return { extensions, dedupResults: sharedDedupResults };
}
