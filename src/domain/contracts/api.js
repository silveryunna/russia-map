// API v1 请求/响应契约（纯 zod，前后端共用）
// 服务端与浏览器都只通过这份契约校验输入，字段口径保持一致；z.object 默认剥离未声明字段（白名单）。
import { z } from 'zod';

export const RoleSchema = z.enum(['admin', 'member']);
// 内容可见性三态：private（仅本人，admin 也不读正文）/ team（登录团队成员）/ public（所有人，须显式勾选）
export const VisibilitySchema = z.enum(['private', 'team', 'public']);
// 相册与照片仍只收 private/public（表 SQL CHECK 只放行这两态，防 team 穿透触发 500）
export const AlbumVisibilitySchema = z.enum(['public', 'private']);
export const PostKindSchema = z.enum(['note', 'moment']);

export const USERNAME_RULE_MSG = '账号名需 2-20 位（中英文、数字、下划线或连字符）';
const UsernameSchema = z.string().trim().regex(/^[\w\u4e00-\u9fa5-]{2,20}$/, USERNAME_RULE_MSG);
const PasswordSchema = z.string().min(8, '密码至少 8 位').max(128, '密码最长 128 位');

export const LoginBodySchema = z.object({
  username: z.string().trim().min(1, '请输入账号').max(40),
  password: z.string().min(1, '请输入密码').max(128),
});

export const PasswordChangeBodySchema = z.object({
  oldPassword: z.string().min(1, '请输入原密码').max(128),
  newPassword: PasswordSchema,
});

export const ProfilePatchBodySchema = z.object({
  display: z.string().trim().min(1, '昵称不能为空').max(40, '昵称最长 40 字'),
});

export const UserCreateBodySchema = z.object({
  username: UsernameSchema,
  password: PasswordSchema,
  display: z.string().trim().max(40).optional().default(''),
  role: RoleSchema.optional().default('member'),
});

export const UserPatchBodySchema = z.object({
  display: z.string().trim().max(40).optional(),
  password: PasswordSchema.optional(),
  role: RoleSchema.optional(),
  disabled: z.boolean().optional(),
});

// 评分：单一总分 0–5 或维度分字典 { 口味: 4.5, 性价比: 4 }
export const RatingSchema = z.union([
  z.number().min(0).max(5),
  z.record(z.string().min(1).max(30), z.number().min(0).max(5)),
]);

export const PostCreateBodySchema = z.object({
  id: z.string().uuid('帖子 id 需为合法 UUID').optional(), // 离线 Outbox 重发用客户端 UUID 做主键幂等
  kind: PostKindSchema.optional().default('moment'),
  visibility: VisibilitySchema.optional().default('private'),
  title: z.string().max(120, '标题最长 120 字').optional().default(''),
  body: z.string().max(20000, '正文最长 20000 字'),
  pointId: z.string().trim().max(40).optional().default(''),
  rating: RatingSchema.nullish(),
  tags: z.array(z.string().trim().min(1).max(20)).max(10).optional().default([]),
}).superRefine((v, ctx) => {
  if (v.kind === 'moment' && (!v.body.trim() || v.body.length > 5000)) {
    ctx.addIssue({ code: 'custom', path: ['body'], message: '实况正文需 1–5000 字' });
  }
  if (v.kind === 'note' && !v.body.trim() && !v.title.trim()) {
    ctx.addIssue({ code: 'custom', path: ['body'], message: '笔记标题与正文至少填一项' });
  }
});

export const PostPatchBodySchema = z.object({
  visibility: VisibilitySchema.optional(),
  title: z.string().max(120).optional(),
  body: z.string().max(20000).optional(),
  pointId: z.string().trim().max(40).optional(),
  rating: RatingSchema.nullish(),
  tags: z.array(z.string().trim().min(1).max(20)).max(10).optional(),
});

export const AiPlanBodySchema = z.object({
  params: z.object({
    city: z.string().trim().min(1, '缺少目的地').max(30),
    days: z.number().int().min(1).max(7).optional().default(3),
    date: z.string().max(10).optional().default(''),
    interests: z.array(z.string().max(10)).max(8).optional().default([]),
  }),
  context: z.object({
    points: z.array(z.any()).max(400).optional().default([]),
    routes: z.array(z.any()).max(30).optional().default([]),
  }).optional().default({ points: [], routes: [] }),
  model: z.string().max(60).optional().default(''),
  idem: z.string().max(64).optional().default(''),
});

// 免登录公开实况接口：严格白名单字段（绝不含 ownerId / visibility / 私密内容）
export const PublicMomentSchema = z.object({
  id: z.string(),
  author: z.string(),
  body: z.string(),
  rating: z.union([z.number(), z.record(z.string(), z.number())]).nullable(),
  createdAt: z.string(),
});

export const HealthSchema = z.object({
  ok: z.boolean(),
  app: z.string(),
  nativeApi: z.number(),
  minNativeApi: z.number(),
  version: z.string(),
});
