// 分类覆盖路由（P2.3 公共分类 Git 单源收口版）：
//  - **公共分类在线读写接口已退役（返回 404）**：公共分类唯一事实源是 Git 仓库 `data/category-overrides.json` →
//    `npm run build:data` 写入 `points.json.categoryId` → `npm run publish` 发布（可追溯、可 diff、可回滚、两台电脑一致）。
//    旧库表 `catalog_category_overrides` / `catalog_taxonomy_state` 仅作历史结构保留，代码不再读写；
//  - 成员个人偏好层：保留 GET 只读与 PUT 兼容壳（内部委托 SyncCore applySingle 同写唯一流水 `sync_ops`），强制 `owner_id = req.user.id` 隔离。
import { randomUUID } from 'node:crypto';
import { requireUser } from '../plugins/auth.js';
import { validateDraftsMap } from '../../src/domain/taxonomy/model.js';
import { createSyncCore } from '../sync/core.js';

const MAX_DRAFTS_BYTES = 256 * 1024;

function isBaseRevision(v) {
  return Number.isInteger(v) && v >= 0;
}

export function registerTaxonomyRoutes(app, { db, tx, syncCore = null }) {
  const core = syncCore || createSyncCore({ db, tx });
  const selectMember = (ownerId) => db.prepare('SELECT data_json, revision, updated_at_ms FROM member_taxonomy_overrides WHERE owner_id = ?').get(ownerId);
  const parseMemberDrafts = (row) => {
    if (!row) return {};
    try { const d = JSON.parse(row.data_json); return d && typeof d === 'object' ? d : {}; } catch { return {}; }
  };

  // ---- 成员个人偏好层（严格按 owner_id 隔离） ----
  app.get('/api/v1/me/taxonomy-overrides', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const row = selectMember(req.user.id);
    return {
      version: 1,
      drafts: parseMemberDrafts(row),
      revision: row ? row.revision : 0,
      updatedAtMs: row ? row.updated_at_ms : 0,
    };
  });

  // PUT 兼容壳：内部委托 SyncCore applySingle（与 v2 push 同一内核同一 sync_ops 流水），deletedKeys 表达整表替换语义
  app.put('/api/v1/me/taxonomy-overrides', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const body = req.body || {};
    if (!isBaseRevision(body.baseRevision)) return reply.code(400).send({ error: 'baseRevision 必须是非负整数' });
    const v = validateDraftsMap(body.drafts);
    if (!v.ok) return reply.code(400).send({ error: '个人分类覆盖校验失败：' + v.errors.join('；') });
    if (JSON.stringify(v.value).length > MAX_DRAFTS_BYTES) return reply.code(413).send({ error: '个人分类覆盖数据过大' });

    const ownerId = req.user.id;
    const now = Date.now();
    const res = tx(() => {
      const cur = parseMemberDrafts(selectMember(ownerId));
      const deletedKeys = Object.keys(cur).filter((k) => !(k in v.value));
      return core.applySingle(ownerId, {
        mutationId: 'rest-tax-' + randomUUID(),
        entity: 'taxonomy_personal', id: 'self', op: 'upsert', baseRevision: body.baseRevision,
        data: { drafts: v.value, deletedKeys },
      }, { checkBaseRevisionForMerge: true, nowMs: now });
    });

    if (res.status === 'conflict') {
      return reply.code(409).send({ error: '个人分类偏好已在其它设备更新', code: 'revision-conflict', revision: res.revision, drafts: res.serverData?.drafts || {} });
    }
    if (res.status === 'rejected') return reply.code(400).send({ error: res.error || '个人分类覆盖校验失败' });

    const row = selectMember(ownerId);
    return { version: 1, drafts: parseMemberDrafts(row), revision: row.revision, updatedAtMs: row.updated_at_ms };
  });
}
