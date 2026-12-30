// SyncCore v2 同步协议契约（前后端共用 zod）
// 与旧 v1 的关键差异：
// - entity 在传输层是合法字符串标识（^[a-z][a-z0-9_]*$），由服务端 EntityAdapter 注册表在应用层校验是否已注册；
//   未注册实体只把该条变更标 rejected，不让 z.enum 把整批 400 拒掉；
// - 唯一同步 HTTP 路径为 /api/v1/sync/v2/push|pull（P1.3 起旧 /api/v1/sync/push|pull 别名已删除 404，彻底单轨）。
import { z } from 'zod';
import { VisibilitySchema } from './api.js';
import { SYNC_SCHEMA_VERSION } from '../../src/domain/sync-constants.js';

export { SYNC_SCHEMA_VERSION };

export const SyncEntityTypeSchema = z.string().min(1).max(40).regex(/^[a-z][a-z0-9_]*$/, 'entity 类型标识不合法');
const EntityIdSchema = z.string().min(1).max(120).refine((s) => !/[\s"'<>\\]/.test(s), 'id 含非法字符');
const MutationIdSchema = z.string().min(8).max(80).refine((s) => /^[\w-]+$/.test(s), 'mutationId 格式不合法');

export const SyncV2MutationSchema = z.object({
  mutationId: MutationIdSchema,
  entity: SyncEntityTypeSchema,
  id: EntityIdSchema,
  op: z.enum(['upsert', 'delete']),
  baseRevision: z.number().int().min(0).default(0),
  data: z.any().optional(),
  visibility: VisibilitySchema.optional(),
});

export const SyncV2PushBodySchema = z.object({
  clientSchemaVersion: z.number().int().min(1),
  mutations: z.array(SyncV2MutationSchema).min(1, 'mutations 不能为空').max(50, '单次最多推送 50 条变更'),
});

export const SyncV2PushResultSchema = z.object({
  mutationId: z.string(),
  entity: SyncEntityTypeSchema,
  id: z.string(),
  status: z.enum(['applied', 'conflict', 'rejected']),
  revision: z.number().int().nonnegative(),
  serverData: z.any().optional(),
  error: z.string().optional(),
});

export const SyncV2ChangeSchema = z.object({
  seq: z.number().int().nonnegative(),
  entity: SyncEntityTypeSchema,
  id: z.string(),
  op: z.enum(['upsert', 'delete']).optional(),
  revision: z.number().int().nonnegative(),
  deletedAt: z.number().nullable(),
  data: z.any().nullable(),
});

export { VisibilitySchema };
