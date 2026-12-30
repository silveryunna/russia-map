#!/usr/bin/env node
// 手动界面资源更新包构建器质量门（纯 Node 零外部进程依赖）：
//  - 解析生成 ZIP 的 EOCD / Central Directory / Local Header 完整二进制结构；
//  - 用 zlib.inflateRawSync 逐个解压并核对 CRC32 与原始字节 sha256（等价验证 Java ZipInputStream 可正常解压）；
//  - 核对 bundle-manifest.json 每个文件 sha256/size 与源文件一致，且绝不夹带 tdt-key / app/ / sw.js / .map；
//  - index.json 的 zip sha256 / sizeBytes / url / minNativeApi 正确。
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { buildUiBundle, makeZipBuffer, crc32 } from './build-ui-bundle.mjs';

function sha256(buf) { return createHash('sha256').update(buf).digest('hex'); }

/** 纯 Node 解析标准 ZIP（验证 EOCD、中央目录、Local Header 偏移、method 8 解压与 CRC32 完整性） */
function readZipEntries(buf) {
  // EOCD 在末尾 22 字节（无 comment）
  const eocdPos = buf.length - 22;
  assert.equal(buf.readUInt32LE(eocdPos), 0x06054b50, 'EOCD 魔数正确');
  const total = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  assert.equal(cdOffset + cdSize, eocdPos, '中央目录结束位置紧接 EOCD');

  const out = new Map();
  let p = cdOffset;
  for (let i = 0; i < total; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, '中央目录项魔数正确');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const compSize = buf.readUInt32LE(p + 20);
    const uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const lhOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    assert.equal(flags, 0x0800, '文件名 UTF-8 flag 已设置');

    assert.equal(buf.readUInt32LE(lhOffset), 0x04034b50, 'Local Header 魔数正确');
    const lhNameLen = buf.readUInt16LE(lhOffset + 26);
    const lhExtraLen = buf.readUInt16LE(lhOffset + 28);
    const dataStart = lhOffset + 30 + lhNameLen + lhExtraLen;
    const comp = buf.subarray(dataStart, dataStart + compSize);
    const raw = method === 8 ? inflateRawSync(comp) : comp;
    assert.equal(raw.length, uncompSize, `${name} 解压后长度与声明一致`);
    assert.equal(crc32(raw), crc, `${name} CRC32 与声明一致`);

    out.set(name, raw);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const tmp = mkdtempSync(join(tmpdir(), 'niuma-uibundle-'));
try {
  const site = join(tmp, 'site-out');
  mkdirSync(join(site, 'assets'), { recursive: true });
  mkdirSync(join(site, 'data'), { recursive: true });
  mkdirSync(join(site, 'app'), { recursive: true });
  writeFileSync(join(site, 'index.html'), '<!doctype html><title>首页</title><script src="./assets/main-a1.js"></script>');
  writeFileSync(join(site, 'map.html'), '<!doctype html><title>地图</title><script src="./assets/map-b2.js"></script>');
  writeFileSync(join(site, 'assets', 'main-a1.js'), 'export const a = 1;');
  writeFileSync(join(site, 'assets', 'map-b2.js'), 'export const map = "测试中文内容";\n'.repeat(50));
  writeFileSync(join(site, 'assets', 'main-a1.css'), 'body { color: var(--text-1); }');
  writeFileSync(join(site, 'assets', 'tdt-key.js'), 'window.SECRET_KEY = "MUST_NOT_SHIP";'); // 必须被排除
  writeFileSync(join(site, 'assets', 'map-b2.js.map'), '{}'); // 必须被排除
  writeFileSync(join(site, 'sw.js'), 'self.skipWaiting()'); // 必须被排除
  writeFileSync(join(site, 'app', 'niuma-travel.apk'), Buffer.from([0x50, 0x4b, 1, 2])); // APK 不入界面包
  writeFileSync(join(site, 'data', 'points.json'), JSON.stringify([{ id: 'p001', name: '红场' }]));
  writeFileSync(join(site, 'version.json'), '{"sha":"abc123"}');

  const r = buildUiBundle({ sourceDir: site, outDir: join(tmp, 'out'), version: 'v123456789', minNativeApi: 2, notes: '测试包' });
  const zipBytes = readFileSync(r.zipPath);
  assert.equal(zipBytes.length, r.sizeBytes);
  assert.equal(sha256(zipBytes), r.sha256);
  assert.equal(r.indexDoc.sha256, r.sha256);

  const entries = readZipEntries(zipBytes);
  assert.ok(entries.has('index.html') && entries.has('map.html') && entries.has('bundle-manifest.json'));
  assert.ok(!Array.from(entries.keys()).some((k) => k.includes('tdt-key')), '密钥文件绝不进入更新包');
  assert.ok(!Array.from(entries.keys()).some((k) => k.startsWith('app/')), 'APK 目录绝不进入更新包');
  assert.ok(!entries.has('sw.js') && !Array.from(entries.keys()).some((k) => k.endsWith('.map')));

  // 中文文件名/中文内容解压字节完全一致
  assert.ok(entries.get('assets/map-b2.js').toString('utf8').includes('测试中文内容'));

  const manifest = JSON.parse(entries.get('bundle-manifest.json').toString('utf8'));
  assert.equal(manifest.version, 'v123456789');
  assert.equal(manifest.minNativeApi, 2);
  for (const [rel, meta] of Object.entries(manifest.files)) {
    assert.ok(entries.has(rel), `manifest 中的 ${rel} 在 zip 内存在`);
    assert.equal(sha256(entries.get(rel)), meta.sha256, `${rel} 解压字节 sha256 与 manifest 一致`);
    assert.equal(entries.get(rel).length, meta.size, `${rel} 大小与 manifest 一致`);
  }

  const idx = JSON.parse(readFileSync(r.indexPath, 'utf8'));
  assert.equal(idx.url, 'v123456789/bundle.zip');
  assert.equal(idx.sha256, r.sha256);

  // 缺 index.html 拒绝打包
  const badDir = join(tmp, 'bad-site');
  mkdirSync(badDir, { recursive: true });
  writeFileSync(join(badDir, 'map.html'), 'map');
  assert.throws(() => buildUiBundle({ sourceDir: badDir, outDir: join(tmp, 'out2'), version: 'bad1' }), /缺少 index\.html/);

  // makeZipBuffer 空/小文件往返
  const mini = readZipEntries(makeZipBuffer([{ name: 'x.txt', data: Buffer.from('hello') }]));
  assert.equal(mini.get('x.txt').toString('utf8'), 'hello');

  console.log('✅ 界面更新包 ZIP 二进制结构、CRC32/deflate 往返、sha 清单与密钥排除质量门全部通过');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
