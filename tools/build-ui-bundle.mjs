#!/usr/bin/env node
// 手动界面资源更新包构建器（拍板 1A 选 B）：把 site-out/ 的运行文件打成标准 ZIP（method 8 deflate + CRC32 + UTF-8 文件名标志），
// 包内附 bundle-manifest.json（每文件 sha256 + size，Java UiBundleManager 逐文件校验后才原子切换），包外附 index.json 供 App 检查更新。
// 安全排除：assets/tdt-key*（密钥永不入更新包）、app/（APK 安装包目录不入更新包）、ui-bundles/、.map、sw.js（本地包禁 SW）。
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, rmSync } from 'node:fs';
import { resolve, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { NATIVE_BRIDGE_API } from '../src/shared/native-env.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---- CRC32 纯 JS 标准表实现 ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function dosDateTime() {
  // 固定 2026-01-01 00:00:00 使同内容构建字节可复现
  const date = ((2026 - 1980) << 9) | (1 << 5) | 1;
  return { time: 0, date };
}

/** 把 entries: [{ name, data(Buffer) }] 写成标准 ZIP Buffer（method=8 deflateRaw，UTF-8 flag） */
export function makeZipBuffer(entries) {
  const { time, date } = dosDateTime();
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const e of entries) {
    const nameBytes = Buffer.from(e.name.replace(/\\/g, '/'), 'utf8');
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const comp = deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(time, 10);
    lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nameBytes.length, 26);
    lh.writeUInt16LE(0, 28);
    const localBuf = Buffer.concat([lh, nameBytes, comp]);
    locals.push(localBuf);

    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(time, 12);
    ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(nameBytes.length, 28);
    ch.writeUInt16LE(0, 30);
    ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34);
    ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38);
    ch.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([ch, nameBytes]));

    offset += localBuf.length;
  }

  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function walkFiles(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  const names = readdirSync(dir).sort();
  for (const name of names) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (name === 'ui-bundles' || name === 'app' || name === 'node_modules' || name === '.git') continue;
      walkFiles(full, base, out);
    } else if (st.isFile()) {
      const rel = relative(base, full).split(sep).join('/');
      if (name.endsWith('.map')) continue;
      if (/^assets\/tdt-key/.test(rel)) continue; // 密钥文件绝不进更新包
      if (rel === 'sw.js') continue; // 本地包禁用 SW，界面更新包不含 SW
      out.push({ name: rel, full });
    }
  }
  return out;
}

export function currentGitSha10() {
  try {
    return execFileSync('git', ['rev-parse', '--short=10', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return 'ui-' + Date.now().toString(36);
  }
}

export function buildUiBundle({ sourceDir, outDir, version, minNativeApi = NATIVE_BRIDGE_API, notes = '' }) {
  const src = resolve(sourceDir);
  const out = resolve(outDir);
  if (!version || !/^[A-Za-z0-9._-]{1,64}$/.test(version)) throw new Error('非法界面更新包 version：' + version);
  for (const req of ['index.html', 'map.html']) {
    if (!existsSync(join(src, req))) throw new Error(`sourceDir 缺少 ${req}（先跑 npm run build 与 node tools/assemble.mjs）`);
  }

  const walked = walkFiles(src);
  const filesMeta = {};
  const entries = [];
  for (const w of walked) {
    const data = readFileSync(w.full);
    filesMeta[w.name] = { sha256: sha256Hex(data), size: data.length };
    entries.push({ name: w.name, data });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const sortedMeta = {};
  for (const k of Object.keys(filesMeta).sort((a, b) => a.localeCompare(b, 'en'))) sortedMeta[k] = filesMeta[k];

  const builtAt = new Date().toISOString();
  const manifest = {
    format: 1, version, builtAt, entry: 'index.html', minNativeApi,
    files: sortedMeta,
  };
  entries.push({ name: 'bundle-manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') });

  const zipBuf = makeZipBuffer(entries);
  const zipSha = sha256Hex(zipBuf);

  const verDir = join(out, version);
  mkdirSync(verDir, { recursive: true });
  const zipPath = join(verDir, 'bundle.zip');
  writeFileSync(zipPath, zipBuf);

  const indexDoc = {
    version,
    url: `${version}/bundle.zip`,
    sha256: zipSha,
    sizeBytes: zipBuf.length,
    minNativeApi,
    builtAt,
    notes,
  };
  const indexPath = join(out, 'index.json');
  writeFileSync(indexPath, JSON.stringify(indexDoc, null, 2) + '\n', 'utf8');

  return { version, zipPath, indexPath, sha256: zipSha, sizeBytes: zipBuf.length, fileCount: entries.length, manifest, indexDoc };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (k, def) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : def; };
  const sourceDir = opt('--source', resolve(ROOT, 'site-out'));
  const outDir = opt('--out', resolve(ROOT, 'build-android/ui-bundles'));
  const version = opt('--version', currentGitSha10());
  const notes = opt('--notes', '');
  const r = buildUiBundle({ sourceDir, outDir, version, notes });
  console.log(`✅ 界面更新包已生成：${r.version} · 文件 ${r.fileCount} 个 · 包大小 ${(r.sizeBytes / 1024 / 1024).toFixed(2)} MB · sha256 ${r.sha256.slice(0, 16)}…`);
  console.log(`   zip: ${r.zipPath}\n   index: ${r.indexPath}`);
}
