// 限时签名媒体 URL（HMAC-SHA256 绑定 mediaId + exp + kind(thumb|full)）：
// - <img src="..."> 可直接加载，无需前端逐张 fetch 转 Blob；签名由列表接口在鉴权后签发（默认 30 分钟）；
// - 签名密钥持久化在服务器数据目录（0600），重启不丢已签发链接；内存测试库用进程随机密钥零落盘；
// - kind 绑定签名防「拿缩略图签名去换原图」；恒用 timingSafeEqual 比较，校验签名先于查库（防探测 id 是否存在）。
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function resolveMediaSignSecret({ config, dbPath }) {
  if (config.mediaSignSecret) return String(config.mediaSignSecret);
  if (dbPath === ':memory:') return randomBytes(32).toString('hex');
  const file = join(dirname(dbPath), '.media-sign-secret');
  if (existsSync(file)) {
    const s = readFileSync(file, 'utf8').trim();
    if (s.length >= 32) return s;
  }
  const s = randomBytes(32).toString('hex');
  writeFileSync(file, s + '\n', { mode: 0o600 });
  return s;
}

export function createMediaSigner(secret, { nowSec = () => Math.floor(Date.now() / 1000), ttlSec = 1800 } = {}) {
  const key = Buffer.from(String(secret), 'utf8');
  const mac = (id, exp, kind) => createHmac('sha256', key).update(`${id}.${exp}.${kind}`).digest('hex');

  function url(id, kind = 'thumb', ttl = ttlSec) {
    const k = kind === 'full' ? 'full' : 'thumb';
    const exp = nowSec() + ttl;
    return `/api/v1/media/${encodeURIComponent(id)}/raw?kind=${k}&exp=${exp}&sig=${mac(id, exp, k)}`;
  }

  function verify(id, kind, expRaw, sigRaw) {
    if (kind !== 'thumb' && kind !== 'full') return false;
    const exp = Number(expRaw);
    if (!Number.isInteger(exp) || exp < nowSec()) return false;
    if (typeof sigRaw !== 'string' || !/^[0-9a-f]{64}$/.test(sigRaw)) return false;
    const expected = Buffer.from(mac(String(id), exp, kind), 'hex');
    const given = Buffer.from(sigRaw, 'hex');
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  return { url, verify };
}
