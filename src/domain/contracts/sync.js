// 同步协议契约（前后端共用 zod）——协议口径见 v2 方案 §5：
// 客户端 UUID/字符串 id（服务端复合主键 owner_id+id 隔离）、服务端 revision 乐观锁（baseRevision）、
// deletedAt 软删墓碑、mutationId 幂等、change_seq.seq 游标、clientSchemaVersion 兼容闸。
import { z } from 'zod';
import { RatingSchema, VisibilitySchema } from './api.js';

export const SYNC_SCHEMA_VERSION = 1; // 服务端当前支持的同步 schema 版本（客户端高于此版本即 409 schema-mismatch）

const EntityIdSchema = z.string().min(1).max(80).refine((s) => !/[\s"'<>\\]/.test(s), 'id 含非法字符');
const MutationIdSchema = z.string().min(8).max(80).refine((s) => /^[\w-]+$/.test(s), 'mutationId 格式不合法');

export const SyncMutationSchema = z.object({
  mutationId: MutationIdSchema,
  entity: z.enum(['trip', 'visit']),
  id: EntityIdSchema,
  op: z.enum(['upsert', 'delete']),
  baseRevision: z.number().int().min(0).default(0),
  data: z.any().optional(),
  visibility: VisibilitySchema.optional(),
});

export const SyncPushBodySchema = z.object({
  clientSchemaVersion: z.number().int().min(1),
  mutations: z.array(SyncMutationSchema).min(1).max(50, '单次最多推送 50 条变更'),
});

export const SyncChangeSchema = z.object({
  seq: z.number().int().nonnegative(),
  entity: z.enum(['trip', 'visit']),
  id: z.string(),
  revision: z.number().int().nonnegative(),
  deletedAt: z.number().nullable(),
  data: z.any().nullable(),
});

export const SyncPushResponseSchema = z.object({
  results: z.array(z.object({
    mutationId: z.string(),
    entity: z.enum(['trip', 'visit']),
    id: z.string(),
    status: z.enum(['applied', 'conflict', 'rejected']),
    revision: z.number().int().nonnegative(),
    serverData: z.any().optional(),
    error: z.string().optional(),
  })),
  cursor: z.number().int().nonnegative(),
  serverTimeMs: z.number(),
  serverSchemaVersion: z.number().int(),
});

export const SyncPullResponseSchema = z.object({
  changes: z.array(SyncChangeSchema),
  nextCursor: z.number().int().nonnegative(),
  hasMore: z.boolean(),
  serverTimeMs: z.number(),
  serverSchemaVersion: z.number().int(),
});

export { RatingSchema };
