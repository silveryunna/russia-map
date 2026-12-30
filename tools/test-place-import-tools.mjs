#!/usr/bin/env node
// 公共入库器解析（CSV 引号/BOM/中文表头、KML/KMZ 经纬顺序、提案包装）与高德补全（mock 网络）及 planPlaceImport 纯函数测试
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parseCsvText, normalizeImportRowShape, parsePlacesText, loadImportRows, enrichRowsWithAmap } from './lib/place-io.mjs';
import { planPlaceImport } from './add-places.mjs';
import { planTypeMigration } from './migrate-types.mjs';
import { gcj2wgs } from '../src/domain/geo/coords.js';

const tmp = mkdtempSync(join(tmpdir(), 'niuma-place-import-'));
try {
  // 1) CSV 复杂引号与 BOM
  const csv = '﻿名称,城市,坐标,类型,备注\r\n"甲,乙","北京","39.9, 116.4",咖啡馆,"含""引号""与\r\n换行"\r\n';
  const parsedCsv = parseCsvText(csv);
  assert.equal(parsedCsv.length, 1);
  assert.equal(parsedCsv[0]['名称'], '甲,乙');
  const normRow = normalizeImportRowShape(parsedCsv[0]);
  assert.equal(normRow.lat, 39.9);
  assert.equal(normRow.lon, 116.4);
  assert.equal(normRow.type, '咖啡馆');
  assert.ok(normRow.note.includes('引号'));

  const labelRow = normalizeImportRowShape({ 名称: '测试店', 城市: '伊宁', 纬度: '43.9', 经度: '81.3', 分类: '餐饮美食', 高德ID: 'B0TEST99' });
  assert.equal(labelRow.categoryId, 'food.dining', '中文分类标签自动解析为分类 id');
  assert.equal(labelRow.externalRefs.amap, 'B0TEST99');

  // 2) KML 与 KMZ（坐标顺序必须是 lon,lat → 解析后 lat/lon 正确）
  const kml = '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>测试广场</name><Point><coordinates>37.6184,55.7512,0</coordinates></Point></Placemark></Document></kml>';
  const kmlRows = parsePlacesText(kml, 'kml');
  assert.equal(kmlRows.length, 1);
  assert.ok(Math.abs(kmlRows[0].lat - 55.7512) < 1e-6 && Math.abs(kmlRows[0].lon - 37.6184) < 1e-6, 'KML 经度在前转换为标准 lat/lon');

  // 构造最小 KMZ（store method=0 ZIP）
  const kmlBuf = Buffer.from(kml, 'utf8');
  const nameBuf = Buffer.from('doc.kml', 'utf8');
  const crcTable = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  let crc = 0xffffffff;
  for (const b of kmlBuf) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30 + nameBuf.length);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(kmlBuf.length, 18);
  local.writeUInt32LE(kmlBuf.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(local, 30);
  const central = Buffer.alloc(46 + nameBuf.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(kmlBuf.length, 20);
  central.writeUInt32LE(kmlBuf.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  nameBuf.copy(central, 46);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(local.length + kmlBuf.length, 16);
  const kmzPath = join(tmp, 'sample.kmz');
  writeFileSync(kmzPath, Buffer.concat([local, kmlBuf, central, eocd]));
  const kmzRows = loadImportRows(kmzPath);
  assert.equal(kmzRows.length, 1);
  assert.equal(kmzRows[0].name, '测试广场');
  assert.ok(Math.abs(kmzRows[0].lat - 55.7512) < 1e-6);

  // 提案包装 JSON
  const propRows = parsePlacesText(JSON.stringify({ proposalVersion: 1, items: [{ proposalVersion: 1, place: { name: '提案点', city: '三亚', lat: 18.25, lon: 109.5 }, facts: [{ field: 'duration', value: 70 }] }] }), 'json');
  assert.equal(propRows.length, 1);
  assert.equal(propRows[0].estimatedDuration, 70);

  // 3) 高德补全：mock fetch 返回 GCJ 坐标 → WGS 转换 + externalRefs + 缓存命中零二次请求 + 已有坐标不查
  const [expLat, expLon] = gcj2wgs(39.9, 116.4);
  let calls = 0;
  const mockFetch = async () => {
    calls++;
    return { json: async () => ({ status: '1', pois: [{ id: 'B0MOCK', name: '补全点', location: '116.4,39.9' }] }) };
  };
  const cacheFile = join(tmp, 'amap-cache.json');
  const r1 = await enrichRowsWithAmap([
    { name: '补全点', city: '北京' },
    { name: '已有坐标', lat: 55.75, lon: 37.6 },
  ], { apiKey: 'DUMMY_KEY_FOR_TEST', fetchImpl: mockFetch, cacheFile, sleepMs: 0 });
  assert.equal(calls, 1, '只对缺坐标行发请求');
  assert.ok(Math.abs(r1.rows[0].lat - expLat) < 1e-5 && Math.abs(r1.rows[0].lon - expLon) < 1e-5, '高德 GCJ 结果已转 WGS84');
  assert.equal(r1.rows[0].externalRefs.amap, 'B0MOCK');
  assert.equal(r1.rows[0].datum, undefined, '输出坐标为 WGS84 不再携带 gcj02 datum');
  const r2 = await enrichRowsWithAmap([{ name: '补全点', city: '北京' }], { apiKey: 'DUMMY_KEY_FOR_TEST', fetchImpl: mockFetch, cacheFile, sleepMs: 0 });
  assert.equal(r2.fetchedCount, 0, '第二次命中磁盘缓存不再消耗配额');
  assert.equal(calls, 1);

  // 4) planPlaceImport 分级状态与新 id 分配
  const base = [{ id: 'p629', name: '红场', city: '莫斯科', lat: 55.7539, lon: 37.6208, type: '地标', categoryId: 'sight.landmark', externalRefs: { amap: 'B0RED' } }];
  const plan = planPlaceImport([
    { name: '新咖啡馆', city: '伊宁', lat: 43.92, lon: 81.32, type: '咖啡' },
    { name: '红场', city: '莫斯科', lat: 55.7539, lon: 37.6208 }, // name_nearby 疑似重复
    { name: '改名后的红场', city: '莫斯科', lat: 40, lon: 100, externalRefs: { amap: 'B0RED' } }, // 外部 ID 重复
    { name: '', city: '伊宁', lat: 43.9, lon: 81.3 }, // 硬错误
  ], { basePoints: base });
  assert.equal(plan.summary.total, 4);
  assert.equal(plan.summary.newCount, 1);
  assert.equal(plan.summary.suspectCount, 1);
  assert.equal(plan.summary.duplicateExternalCount, 1);
  assert.equal(plan.summary.invalidCount, 1);
  assert.equal(plan.items[0].draft.id, 'p630', '自动分配 max+1 顺延 id');

  const plan2 = planPlaceImport([{ name: '红场', city: '莫斯科', lat: 55.7539, lon: 37.6208 }], { basePoints: base, includeSuspects: true });
  assert.equal(plan2.summary.newCount, 1, '--include-suspects 显式放行疑似重复');

  // 5) migrate-types 纯计划：现有 points.base.json 零漂移且模块 import 无副作用
  const { readFileSync } = await import('node:fs');
  const curBase = JSON.parse(readFileSync('data/points.base.json', 'utf8'));
  const tm = planTypeMigration(curBase, {});
  assert.equal(tm.changes.length, 0, '存量 points.base.json type 全部稳定无需迁移');
  assert.ok(tm.next.every((p) => p.type), '所有点都有 type');

  console.log('✅ 入库解析（CSV/KML/KMZ/提案）/ 高德补全缓存与转 WGS / 去重计划 / 类型迁移测试全部通过');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
