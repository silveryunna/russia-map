// 点位分类双层覆盖路由（方案 A+P2）：
//  - 公共目录修正层：GET 公开只读（游客可读公共数据）；PUT 仅管理员，整表乐观锁 baseRevision，原子替换。
//  - 成员个人偏好层：GET/PUT 强制登录且严格 owner_id = req.user.id，整表乐观锁 baseRevision。
// 校验复用纯领域 validateDraftsMap（与前端 index-store 同一口径），不触碰行程/打卡 Outbox 状态机。
import { randomUUID } from 'node:crypto';
import { requireUser, requireAdmin } from '../plugins/auth.js';
import { validateDraftsMap } from '../../src/domain/taxonomy/model.js';
import { createSyncCore } from '../sync/core.js';

const MAX_DRAFTS_BYTES = 256 * 1024;

function isBaseRevision(v) {
  return Number.isInteger(v) && v >= 0;
}

export function registerTaxonomyRoutes(app, { db, tx, syncCore = null }) {
  const core = syncCore || createSyncCore({ db, tx });
  const readPublicState = () => db.prepare('SELECT revision, updated_at_ms FROM catalog_taxonomy_state WHERE id = 1').get();
  const readPublicMap = () => {
    const out = {};
    for (const r of db.prepare('SELECT place_id, category_id, facets_json FROM catalog_category_overrides ORDER BY place_id').all()) {
      let facets = [];
      try { const f = JSON.parse(r.facets_json); if (Array.isArray(f)) facets = f; } catch { /* 回退空数组 */ }
      out[r.place_id] = { categoryId: r.category_id, facets };
    }
    return out;
  };
  const selectMember = (ownerId) => db.prepare('SELECT data_json, revision, updated_at_ms FROM member_taxonomy_overrides WHERE owner_id = ?').get(ownerId);
  const parseMemberDrafts = (row) => {
    if (!row) return {};
    try { const d = JSON.parse(row.data_json); return d && typeof d === 'object' ? d : {}; } catch { return {}; }
  };

  // ---- 公共目录修正层（游客与成员均可读） ----
  app.get('/api/v1/catalog/taxonomy-overrides', async (req, reply) => {
    const st = readPublicState() || { revision: 0, updated_at_ms: 0 };
    return { version: 1, revision: st.revision, updatedAtMs: st.updated_at_ms, overrides: readPublicMap() };
  });

  app.put('/api/v1/admin/catalog/taxonomy-overrides', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const body = req.body || {};
    if (!isBaseRevision(body.baseRevision)) return reply.code(400).send({ error: 'baseRevision 必须是非负整数' });
    const v = validateDraftsMap(body.overrides);
    if (!v.ok) return reply.code(400).send({ error: '公共分类覆盖校验失败：' + v.errors.join('；') });
    if (JSON.stringify(v.value).length > MAX_DRAFTS_BYTES) return reply.code(413).send({ error: '公共分类覆盖数据过大' });

    const res = tx(() => {
      const st = readPublicState() || { revision: 0 };
      if (st.revision !== body.baseRevision) return { conflict: true, revision: st.revision, overrides: readPublicMap() };
      const now = Date.now();
      const clean = v.value;
      db.prepare('DELETE FROM catalog_category_overrides').run();
      const ins = db.prepare('INSERT INTO catalog_category_overrides(place_id, category_id, facets_json, updated_at_ms) VALUES(?, ?, ?, ?)');
      for (const [pid, d] of Object.entries(clean)) ins.run(pid, d.categoryId, JSON.stringify(d.facets), now);
      const nextRev = st.revision + 1;
      db.prepare('UPDATE catalog_taxonomy_state SET revision = ?, updated_at_ms = ? WHERE id = 1').run(nextRev, now);
      return { conflict: false, revision: nextRev, overrides: clean, updatedAtMs: now };
    });

    if (res.conflict) {
      return reply.code(409).send({ error: '公共分类覆盖已被其他管理员更新，请重试', code: 'revision-conflict', revision: res.revision, overrides: res.overrides });
    }
    return { version: 1, revision: res.revision, updatedAtMs: res.updatedAtMs, overrides: res.overrides };
  });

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

  // P1.3：写入统一委托 SyncCore applySingle（与 v2 push 同一内核同一 sync_ops 流水），用 deletedKeys 精确表达整表替换语义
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
      const deletedKeys = Object.keys(cur).filter((k) => !(k in v.value)); // 旧键 − 新键：与整表替换数学恒等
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
