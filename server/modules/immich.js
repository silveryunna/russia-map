// Immich 连接器（NAS 照片正式通道）：
// - API Key 用 AES-256-GCM 加密存 <dataDir>/immich-config.json（密钥来自 <dataDir>/.immich-crypto-key，0600，或由 env 注入），
//   接口永不回显 Key 明文或密文；写配置用临时文件原子 rename。
// - SSRF 多层防线：协议仅 http/https、禁止 userinfo/query/hash、hostname 必须在服务端白名单、
//   即便误入白名单也硬拒链路本地/云元数据 IP（169.254.0.0/16、fe80::/10、0.0.0.0）、非 IP 主机做 DNS 解析复核、
//   每次请求禁跟随重定向（redirect: 'manual' 遇 3xx 直接报错），请求路径强制限定在配置 base 的 /api/ 下。
// - 防「填成 NAS 登录页」：ping 与下载校验 JSON/图片魔数，返回 HTML 明确报「目标返回了网页而非 Immich API」。

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';
import { requireAdmin, requireUser } from '../plugins/auth.js';
import { storeJpegFile, isJpegBuffer } from './media-store.js';
import { z } from 'zod';

export function isBlockedIp(ip) {
  const s = String(ip || '').toLowerCase().split('%')[0];
  if (isIP(s) === 4) {
    if (s.startsWith('169.254.') || s.startsWith('0.') || s.startsWith('224.') || s === '255.255.255.255') return true;
    return false;
  }
  if (isIP(s) === 6) {
    if (s.startsWith('fe80:') || s === '::' || s === 'fd00:ec2::254') return true; // 回环 ::1 允许，只拦链路本地 fe80 与云元数据
    return false;
  }
  return false;
}

export function validateImmichUrl(rawUrl, allowedHosts = []) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 200) return { error: '请填写有效的 Immich 地址' };
  let u;
  try { u = new URL(rawUrl.trim()); } catch { return { error: 'Immich 地址不是合法 URL' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { error: 'Immich 地址只支持 http:// 或 https://' };
  if (u.username || u.password) return { error: 'Immich 地址不要包含账号密码（请用 API Key）' };
  if (u.search || u.hash) return { error: 'Immich 地址不要带 ? 参数或 # 锚点' };
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!allowedHosts.map((h) => h.toLowerCase()).includes(host)) {
    return { error: `Immich 主机 ${host} 不在服务端白名单内（需管理员在服务器环境变量 IMMICH_ALLOWED_HOSTS 中加入该域名）` };
  }
  if (isBlockedIp(host)) return { error: 'Immich 地址指向被禁止的内网链路本地/元数据地址' };
  const basePath = u.pathname.replace(/\/+$/, '');
  return { ok: true, url: `${u.protocol}//${u.host}${basePath}`, host, protocol: u.protocol };
}

export async function assertDnsSafe(urlStr) {
  const u = new URL(urlStr);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (isBlockedIp(host)) throw Object.assign(new Error('目标 IP 属于被禁止的链路本地/元数据网段'), { statusCode: 400 });
    return;
  }
  let addrs = [];
  try { addrs = await lookup(host, { all: true }); } catch { throw Object.assign(new Error('Immich 域名解析失败，请检查地址是否可从服务器访问'), { statusCode: 400 }); }
  if (!addrs.length || addrs.some((a) => isBlockedIp(a.address))) {
    throw Object.assign(new Error('Immich 域名解析到了被禁止的 IP 网段（如 169.254 元数据段）'), { statusCode: 400 });
  }
}

function cryptoKeyBytes(dbPath, config) {
  if (config.immichCryptoKey) return createHash('sha256').update(String(config.immichCryptoKey)).digest();
  if (dbPath === ':memory:') return randomBytes(32);
  const file = join(dirname(dbPath), '.immich-crypto-key');
  if (existsSync(file)) {
    const b = readFileSync(file);
    if (b.length === 32) return b;
  }
  const b = randomBytes(32);
  writeFileSync(file, b, { mode: 0o600 });
  return b;
}

export function sealApiKey(plain, keyBuf) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyBuf, iv);
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `v1:${iv.toString('base64url')}:${c.getAuthTag().toString('base64url')}:${enc.toString('base64url')}`;
}

export function openApiKey(stored, keyBuf) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const data = Buffer.from(parts[3], 'base64url');
    const d = createDecipheriv('aes-256-gcm', keyBuf, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function createImmichContext({ db, config, dbPath, mediaDir, fetchImpl }) {
  const doFetch = fetchImpl || globalThis.fetch;
  const allowedHosts = config.immichAllowedHosts || ['nas.julyyunna.art', '127.0.0.1', 'localhost'];
  const keyBuf = cryptoKeyBytes(dbPath, config);
  const cfgFile = config.immichConfigPath || join(mediaDir, 'immich-config.json');

  function readRawCfg() {
    if (!existsSync(cfgFile)) return null;
    try { return JSON.parse(readFileSync(cfgFile, 'utf8')); } catch { return null; }
  }

  function writeRawCfg(next) {
    mkdirSync(dirname(cfgFile), { recursive: true });
    const tmp = cfgFile + '.tmp-' + randomBytes(5).toString('hex');
    try {
      writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      renameSync(tmp, cfgFile);
    } catch (e) {
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
      throw e;
    }
  }

  function publicConfigView() {
    const c = readRawCfg();
    return {
      url: c?.url || '',
      hasKey: !!(c?.keyEnc && openApiKey(c.keyEnc, keyBuf)),
      updatedAt: c?.updatedAt || null,
      allowedHosts, // 便于管理员知道当前哪些域名已放行（无密钥信息）
    };
  }

  function requireConfigured() {
    const c = readRawCfg();
    if (!c || !c.url || !c.keyEnc) throw Object.assign(new Error('尚未配置 Immich 地址与 API Key，请联系管理员在「我的 → 照片库连接」中配置'), { statusCode: 503 });
    const key = openApiKey(c.keyEnc, keyBuf);
    if (!key) throw Object.assign(new Error('Immich API Key 解密失败（密钥文件可能已变更），请重新保存配置'), { statusCode: 503 });
    const v = validateImmichUrl(c.url, allowedHosts);
    if (v.error) throw Object.assign(new Error(v.error), { statusCode: 400 });
    return { base: v.url, key };
  }

  async function apiCall(pathApi, { method = 'GET', body, binary = false, maxBytes = 20 * 1024 * 1024, timeoutMs = 25000, skipKeyCheck = false } = {}) {
    if (typeof pathApi !== 'string' || !pathApi.startsWith('/api/')) throw new Error('非法 Immich API 路径');
    const { base, key } = skipKeyCheck ? { base: requireBaseOnly(), key: '' } : requireConfigured();
    await assertDnsSafe(base);
    const u = new URL(base + pathApi);
    const bU = new URL(base);
    if (u.host !== bU.host || u.protocol !== bU.protocol) throw new Error('Immich 请求主机越界拦截');

    const headers = {};
    if (!skipKeyCheck) headers['x-api-key'] = key;
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let res;
    try {
      res = await doFetch(u.toString(), {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const msg = e?.name === 'TimeoutError' ? 'Immich 连接超时（NAS 可能未开机或隧道断开）' : `无法连接 Immich：${e?.message || '网络错误'}`;
      throw Object.assign(new Error(msg), { statusCode: 502 });
    }
    if (res.status >= 300 && res.status < 400) {
      throw Object.assign(new Error(`Immich 返回了 HTTP ${res.status} 重定向，已按 SSRF 安全策略拒绝跟随`), { statusCode: 502 });
    }
    if (binary) {
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw Object.assign(new Error(`Immich 接口返回 HTTP ${res.status}${res.status === 401 ? '（API Key 无效或已过期）' : ''}`), { statusCode: res.status === 401 ? 502 : 502, detail: txt.slice(0, 80) });
      }
      const cl = Number(res.headers.get('content-length') || 0);
      if (cl > maxBytes) throw Object.assign(new Error('Immich 返回文件超过大小上限'), { statusCode: 502 });
      const ab = await res.arrayBuffer();
      const buf = Buffer.from(ab);
      if (buf.length > maxBytes) throw Object.assign(new Error('Immich 返回文件超过大小上限'), { statusCode: 502 });
      return { buf, status: res.status };
    }
    const text = await res.text().catch(() => '');
    let j = null;
    try { j = JSON.parse(text); } catch { j = null; }
    if (!res.ok) {
      const msg = j?.message || j?.error || `HTTP ${res.status}`;
      throw Object.assign(new Error(res.status === 401 ? 'Immich 拒绝了 API Key（401），请检查 Key 是否正确' : `Immich 接口错误：${String(msg).slice(0, 120)}`), { statusCode: 502 });
    }
    if (j === null) {
      throw Object.assign(new Error('目标地址返回了 HTML 网页而非 Immich API（请确认填的是 Immich 服务地址，而不是 NAS DSM 登录页）'), { statusCode: 502 });
    }
    return j;
  }

  function requireBaseOnly() {
    const c = readRawCfg();
    const v = validateImmichUrl(c?.url || '', allowedHosts);
    if (v.error) throw Object.assign(new Error(v.error), { statusCode: 400 });
    return v.url;
  }

  return {
    db,
    mediaDir,
    publicConfigView,
    apiCall,
    getRawKeyEnc: () => readRawCfg()?.keyEnc || '',
    seal: (plain) => sealApiKey(plain, keyBuf),
    saveConfig: ({ url, keyEnc }) => writeRawCfg({ url, keyEnc, updatedAt: new Date().toISOString() }),
  };
}

function assetSummary(a = {}) {
  const ex = a.exifInfo || {};
  const timeStr = ex.dateTimeOriginal || a.localDateTime || a.fileCreatedAt || '';
  const takenAtMs = timeStr ? Date.parse(timeStr) : null;
  return {
    id: String(a.id || ''),
    originalFileName: String(a.originalFileName || a.fileName || ''),
    fileCreatedAt: a.fileCreatedAt || '',
    localDateTime: a.localDateTime || '',
    takenAtMs: Number.isFinite(takenAtMs) ? takenAtMs : null,
    lat: typeof ex.latitude === 'number' ? ex.latitude : (typeof a.latitude === 'number' ? a.latitude : null),
    lon: typeof ex.longitude === 'number' ? ex.longitude : (typeof a.longitude === 'number' ? a.longitude : null),
    width: Number(a.width || ex.exifImageWidth || 0) || 0,
    height: Number(a.height || ex.exifImageHeight || 0) || 0,
  };
}

const ConfigBody = z.object({
  url: z.string().trim().min(1).max(200),
  apiKey: z.string().trim().max(200).optional(),
  clearKey: z.boolean().optional(),
});

export function registerImmichRoutes(app, { ctx }) {
  app.get('/api/v1/admin/immich/config', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    return ctx.publicConfigView();
  });

  app.put('/api/v1/admin/immich/config', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const parsed = ConfigBody.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues?.[0]?.message || '参数不合法' });
    const v = validateImmichUrl(parsed.data.url, ctx.publicConfigView().allowedHosts);
    if (v.error) return reply.code(400).send({ error: v.error });
    try { await assertDnsSafe(v.url); } catch (e) { return reply.code(400).send({ error: e.message }); }

    let keyEnc = '';
    if (parsed.data.clearKey) keyEnc = '';
    else if (parsed.data.apiKey) {
      if (parsed.data.apiKey.length < 8) return reply.code(400).send({ error: 'Immich API Key 长度异常（至少 8 字符）' });
      keyEnc = ctx.seal(parsed.data.apiKey);
    } else {
      keyEnc = ctx.getRawKeyEnc();
    }
    ctx.saveConfig({ url: v.url, keyEnc });
    return ctx.publicConfigView();
  });

  app.post('/api/v1/admin/immich/test', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    // 若表单带了未保存的地址也允许先测当前已存配置（保持简单：测已保存配置，前端先提示保存后再测）
    try {
      const j = await ctx.apiCall('/api/server/ping');
      return { ok: true, pong: j?.res || 'ok' };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  // 成员可用的 Immich 相册与按日期检索（只读 NAS 数据，不落本地）
  app.get('/api/v1/immich/albums', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    try {
      const j = await ctx.apiCall('/api/albums');
      const list = Array.isArray(j) ? j : (j?.albums || []);
      return {
        albums: list.map((a) => ({ id: String(a.id || ''), name: String(a.albumName || ''), assetCount: Number(a.assetCount || 0) })).filter((a) => a.id),
      };
    } catch (e) {
      return reply.code(e.statusCode || 502).send({ error: e.message });
    }
  });

  app.post('/api/v1/immich/search', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const b = req.body || {};
    try {
      let items = [];
      if (b.albumId) {
        const album = await ctx.apiCall(`/api/albums/${encodeURIComponent(String(b.albumId))}`);
        items = Array.isArray(album?.assets) ? album.assets : [];
      } else {
        const body = { size: 250 };
        if (b.takenAfter) body.takenAfter = toIsoBound(b.takenAfter, false);
        if (b.takenBefore) body.takenBefore = toIsoBound(b.takenBefore, true);
        if (b.albumIds && Array.isArray(b.albumIds) && b.albumIds.length) body.albumIds = b.albumIds.map(String).slice(0, 5);
        const j = await ctx.apiCall('/api/search/metadata', { method: 'POST', body });
        items = j?.assets?.items || j?.items || [];
      }
      let out = items.map(assetSummary).filter((x) => x.id);
      if (b.takenAfter) {
        const from = Date.parse(toIsoBound(b.takenAfter, false));
        out = out.filter((x) => x.takenAtMs === null || x.takenAtMs >= from);
      }
      if (b.takenBefore) {
        const to = Date.parse(toIsoBound(b.takenBefore, true));
        out = out.filter((x) => x.takenAtMs === null || x.takenAtMs <= to);
      }
      return { items: out.slice(0, 300), total: out.length };
    } catch (e) {
      return reply.code(e.statusCode || 502).send({ error: e.message });
    }
  });

  // 成员挑选照片时的缩略图代理（同源 Cookie 会话或 Bearer 均可；只转发已配置 Immich 的 JPEG 缩略图，不暴露 Key）
  app.get('/api/v1/immich/asset-thumb/:assetId', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const aid = String(req.params.assetId || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 64);
    if (!aid) return reply.code(400).send({ error: 'assetId 非法' });
    try {
      const r = await ctx.apiCall(`/api/assets/${encodeURIComponent(aid)}/thumbnail?size=thumbnail`, { binary: true, maxBytes: 2 * 1024 * 1024 });
      if (!isJpegBuffer(r.buf)) return reply.code(502).send({ error: 'Immich 缩略图不是有效 JPEG' });
      reply.header('Content-Type', 'image/jpeg');
      reply.header('Cache-Control', 'private, no-store');
      return reply.send(r.buf);
    } catch (e) {
      return reply.code(e.statusCode || 502).send({ error: e.message });
    }
  });

  // 导入到本地相册：同时缓存 Immich thumbnail（网格缩略图）与 preview（大图本地副本）到 VPS 本地磁盘！
  app.post('/api/v1/immich/import', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const b = req.body || {};
    const localAlbumId = String(b.localAlbumId || '');
    const album = ctx.db.prepare('SELECT * FROM albums WHERE id = ? AND owner_id = ?').get(localAlbumId, req.user.id);
    if (!album) return reply.code(404).send({ error: '目标相册不存在或不是你的相册' });
    const assetIds = Array.isArray(b.assetIds) ? [...new Set(b.assetIds.map(String).filter(Boolean))].slice(0, 50) : [];
    if (!assetIds.length) return reply.code(400).send({ error: '请选择至少一张要导入的照片' });

    let imported = 0, skipped = 0;
    const errors = [];
    let firstMediaId = album.cover_media_id || null;
    const nowMs = Date.now();

    // 逐张顺序处理并即写即弃 Buffer：导入 50 张内存峰值也不超百 MB
    for (const assetId of assetIds) {
      const dup = ctx.db.prepare("SELECT id FROM media WHERE album_id = ? AND origin = 'immich' AND origin_ref = ?").get(album.id, assetId);
      if (dup) { skipped++; continue; }
      try {
        const meta = assetSummary(await ctx.apiCall(`/api/assets/${encodeURIComponent(assetId)}`));
        const thumbRes = await ctx.apiCall(`/api/assets/${encodeURIComponent(assetId)}/thumbnail?size=thumbnail`, { binary: true, maxBytes: 2 * 1024 * 1024 });
        if (!isJpegBuffer(thumbRes.buf)) throw new Error('Immich 缩略图返回的不是 JPEG（可能是网页拦截页）');
        let previewRes = thumbRes;
        try {
          const pr = await ctx.apiCall(`/api/assets/${encodeURIComponent(assetId)}/thumbnail?size=preview`, { binary: true, maxBytes: 12 * 1024 * 1024, timeoutMs: 30000 });
          if (isJpegBuffer(pr.buf)) previewRes = pr;
        } catch { /* preview 失败时降级用缩略图作本地大图副本 */ }

        const tFile = storeJpegFile({ mediaDir: ctx.mediaDir, buf: thumbRes.buf, maxBytes: 2 * 1024 * 1024 });
        const fFile = previewRes === thumbRes ? tFile : storeJpegFile({ mediaDir: ctx.mediaDir, buf: previewRes.buf, maxBytes: 12 * 1024 * 1024 });

        const id = randomBytes(16).toString('hex');
        ctx.db.prepare(`
          INSERT INTO media(id, album_id, owner_id, origin, origin_ref, sha256, thumb_path, full_path, byte_size, width, height, taken_at_ms, lat, lon, visibility, note, created_at_ms)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'public',?,?)
        `).run(
          id, album.id, req.user.id, 'immich', assetId, tFile.sha256,
          tFile.relPath, fFile.relPath, fFile.size, meta.width, meta.height,
          meta.takenAtMs, meta.lat, meta.lon, String(meta.originalFileName || '').slice(0, 120), nowMs,
        );
        if (ctx.blobStore) ctx.blobStore.retain([tFile.relPath, fFile.relPath]);
        imported++;
        if (!firstMediaId) firstMediaId = id;
      } catch (e) {
        errors.push({ assetId, error: e.message });
      }
    }

    ctx.db.prepare('UPDATE albums SET cover_media_id = COALESCE(cover_media_id, ?), updated_at_ms = ? WHERE id = ?').run(firstMediaId, Date.now(), album.id);
    return { imported, skipped, failed: errors.length, errors: errors.slice(0, 10) };
  });
}

function toIsoBound(v, isEnd) {
  const s = String(v || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T${isEnd ? '23:59:59.999' : '00:00:00.000'}Z`;
  return new Date(s).toISOString();
}
