#!/usr/bin/env node
// 轨迹纯领域契约测试（全部夹具自造合成数据，不引用任何第三方源码/测试资产；clean-room 独立实现）
import assert from 'node:assert/strict';
import { haversineMeters, segmentsBoundingBox } from '../src/domain/track/geo.js';
import { simplifyPoints, LOD_TOLERANCES } from '../src/domain/track/simplify.js';
import { computeSegmentMetrics, computeTrackSummary, elevationGainLoss, formatPaceMinSec } from '../src/domain/track/metrics.js';
import { parseGpx, looksLikeGpx, GPX_LIMITS } from '../src/domain/track/gpx.js';
import { cleanPoints, splitTrackPoints } from '../src/domain/track/cleaner.js';
import { unionIntervals, subtractIntervals, computeImportTimeDelta } from '../src/domain/track/import-merge.js';
import { applyPrivacyZones, sanitizePrivacyZones, sessionWithPrivacyView } from '../src/domain/track/privacy.js';
import { createTrackSession, validateTrackSession, canonicalFingerprintInput } from '../src/domain/track/model.js';
import { dayKeyFromMs, isValidDayKey, dailyActivitySummary, computeStreak } from '../src/domain/track/daily.js';
import { positionAtTime, buildReplayTimeline, sampleReplayTimeline, advanceReplay } from '../src/domain/track/replay.js';
import { trackToGeoJSON, exportSessionToGpx, exportSessionToGeoJSON } from '../src/domain/track/export.js';
import { sessionFromGpxText } from '../src/domain/track/pipeline.js';
import { openLocalTrackStore, trackDbNameForUser, computeTrackFingerprint } from '../src/client/storage/track-store.js';

const T0 = Date.parse('2026-05-10T22:00:00Z'); // 北京次日 06:00，用于跨午夜用例
const iso = (ms) => new Date(ms).toISOString();

// ---- 1. GPX 解析：结构、命名空间、无 time 不丢、wpt 不伪造离开、精度与 hdop、非法点计数 ----
{
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1" version="1.1" creator="self-test">
  <metadata><name>晨跑 &amp; 外滩</name></metadata>
  <wpt lat="31.2300" lon="121.4700"><name>集合点</name></wpt>
  <wpt lat="31.2305" lon="121.4705"><name>补水点</name><time>2026-05-11T06:10:00Z</time></wpt>
  <trk><name>第一段</name>
    <trkseg>
      <trkpt lat="31.2300" lon="121.4700"><ele>10</ele><time>2026-05-11T06:00:00Z</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hacc>8</gpxtpx:hacc></gpxtpx:TrackPointExtension></extensions></trkpt>
      <trkpt lat="31.2305" lon="121.4700"><ele>12</ele><time>2026-05-11T06:00:30Z</time></trkpt>
      <trkpt lat="31.2310" lon="121.4700"><ele>14</ele><extensions><hdop>2.5</hdop></extensions></trkpt>
    </trkseg>
    <trkseg>
      <trkpt lat="31.2315" lon="121.4700"><time>2026-05-11T06:20:00Z</time></trkpt>
      <trkpt lat="99.0" lon="121.4700"><time>2026-05-11T06:21:00Z</time></trkpt>
      <trkpt lat="31.2320" lon="121.4700"><time>not-a-date</time></trkpt>
    </trkseg>
  </trk>
  <trk><trkseg><trkpt lat="31.24" lon="121.48"/><trkpt lat="31.25" lon="121.49"/></trkseg></trk>
  <rte><name>无时间路线</name><rtept lat="31.30" lon="121.50"/><rtept lat="31.31" lon="121.51"/></rte>
</gpx>`;
  const r = parseGpx(gpx);
  assert.equal(r.title, '晨跑 & 外滩');
  assert.equal(r.waypoints.length, 2);
  assert.equal(r.waypoints[0].timeMs, null, '无时间 wpt 保留时间 null，绝不编造离开时间');
  assert.ok(r.waypoints[1].timeMs > 0);

  // 前缀命名空间
  const prefixed = `<gpx:cp><gpx:gpx xmlns:gpx="http://www.topografix.com/GPX/1/1" version="1.1"><gpx:trk><gpx:trkseg><gpx:trkpt lat="1" lon="2"/><gpx:trkpt lat="1.01" lon="2.01"/></gpx:trkseg></gpx:trk></gpx:gpx></gpx:cp>`;
  assert.throws(() => parseGpx(prefixed), '外层多包一层非 gpx 根应拒绝');
  const prefixedOk = `<gpx:gpx xmlns:gpx="http://www.topografix.com/GPX/1/1" version="1.1"><gpx:trk><gpx:trkseg><gpx:trkpt lat="1" lon="2"/><gpx:trkpt lat="1.01" lon="2.01"/></gpx:trkseg></gpx:trk></gpx:gpx>`;
  assert.equal(parseGpx(prefixedOk).report.totalParsedPoints, 2, '命名空间前缀 trkpt 正常解析');

  // 逐组核对
  const trk0 = r.groups[0];
  assert.equal(trk0.segments.length, 2, '两个 trkseg 边界各自保留');
  assert.equal(trk0.segments[0].timeKind, 'partial-time', '第3点无 time 标 partial-time 而不丢点');
  assert.equal(trk0.segments[0].points.length, 3);
  assert.equal(trk0.segments[0].points[0].acc, 8);
  assert.equal(trk0.segments[0].points[2].acc, 12.5);
  assert.equal(trk0.segments[0].points[2].accEstimated, true, 'hdop 推算精度标 accuracyEstimated');
  assert.equal(trk0.segments[1].points.length, 2, 'lat=99 越界点剔除但其它保留');
  assert.equal(r.report.skippedInvalidCoordPoints, 1);
  assert.equal(r.report.invalidTimePoints, 1);

  const geoOnlyTrk = r.groups[1];
  assert.equal(geoOnlyTrk.segments[0].timeKind, 'geometry-only', '无 time 的 trk 作为几何轨迹保留（不整段丢弃）');
  assert.equal(geoOnlyTrk.segments[0].points.length, 2);
  const routeGroup = r.groups.find((g) => g.kind === 'route');
  assert.equal(routeGroup.segments[0].timeKind, 'geometry-only');
  assert.equal(routeGroup.segments[0].kind, 'route');
  assert.equal(looksLikeGpx(gpx), true);
  assert.equal(looksLikeGpx('just a text file'), false);
}

// ---- 2. XML/XXE/资源上限防护 ----
{
  assert.throws(() => parseGpx('<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><gpx><name>&xxe;</name></gpx>'), /DOCTYPE|ENTITY/);
  assert.throws(() => parseGpx('<gpx><!ENTITY a "b"><trk/></gpx>'), /DOCTYPE|ENTITY/);
  assert.throws(() => parseGpx('<gpx><trk><trkseg><trkpt lat="1" lon="2"></trkseg></trk></gpx>'), /不匹配/);
  assert.throws(() => parseGpx('<gpx><trk></gpx>'), /未闭合|不匹配/);
  assert.throws(() => parseGpx('<root><trk/></root>'), /根元素不是/);
  assert.throws(() => parseGpx('<gpx></gpx>', { maxChars: 2 }), /大小上限/);
  assert.throws(() => parseGpx('<gpx>' + '<trkpt lat="1" lon="2"/>'.repeat(5) + '</gpx>', { maxPoints: 3 }), /数量超过/);
  assert.ok(GPX_LIMITS.maxPoints >= 1000);
}

// ---- 3. 指标：距离、移动/静止/长断档分离、配速、海拔去抖 ----
{
  const dLat = haversineMeters({ lat: 0, lon: 0 }, { lat: 0.01, lon: 0 });
  assert.ok(Math.abs(dLat - 1111.95) < 1, '0.01 纬度约 1111.95 米');
  const oneDegLatM = haversineMeters({ lat: 0, lon: 0 }, { lat: 0.001, lon: 0 }); // 111.195m
  const pts = [
    { lat: 0, lon: 0, ele: 100, timeMs: 0 },
    { lat: 0.001, lon: 0, ele: 101, timeMs: 60000 },      // 移动 60s
    { lat: 0.001, lon: 0, ele: 101, timeMs: 180000 },     // 原地静止 120s
    { lat: 0.003, lon: 0, ele: 102, timeMs: 180000 + 900000 }, // 空档 15 分钟（>10分钟断档阈值）
  ];
  const m = computeSegmentMetrics(pts);
  assert.equal(m.movingMs, 60000);
  assert.equal(m.stationaryMs, 120000);
  assert.equal(m.durationMs, 180000, 'durationMs 只含非断档记录时长');
  assert.equal(m.gapsCount, 1);
  assert.equal(m.gapMs, 900000);
  assert.ok(Math.abs(m.paceSecPerKm - (60 / (oneDegLatM / 1000))) < 1, '移动配速单位必须是秒/公里（60s/0.111km ≈ 540s/km）');
  assert.equal(formatPaceMinSec(m.paceSecPerKm), "9'00\"/km", "540 秒/公里应格式化为 9分00秒");
  assert.ok(formatPaceMinSec(325.4).includes('/km'));

  const elev = elevationGainLoss([100, 100.8, 100.4, 100.9, 105, 105.5, 104.2, 101].map((ele) => ({ ele })), 3);
  assert.equal(elev.elevationGainM, 5);
  assert.equal(elev.elevationLossM, 4);
}

// ---- 4. 清洗：针尖往返可解释剔除 + 正常曲线不误伤 + 精度档可调 + 断段不连线 ----
{
  const normal = [
    { lat: 31.0000, lon: 121.0, timeMs: 0, acc: 5 },
    { lat: 31.0010, lon: 121.0, timeMs: 30000, acc: 6 },
  ];
  const spikes = [
    { lat: 31.0200, lon: 121.0, timeMs: 45000, acc: 80 },
    { lat: 31.0210, lon: 121.01, timeMs: 60000, acc: 90 },
    { lat: 31.0205, lon: 121.0, timeMs: 75000, acc: 70 },
  ];
  const tail = [
    { lat: 31.0012, lon: 121.0, timeMs: 90000, acc: 5 }, // 回到起点 22 米内
    { lat: 31.0022, lon: 121.0, timeMs: 120000, acc: 5 },
  ];
  const input = [...normal, ...spikes, ...tail];
  const c = cleanPoints(input, 'standard');
  assert.equal(c.report.droppedSpikeCount, 3, '连续 3 个基站针尖漂移被识别');
  assert.equal(c.report.keptCount, input.length - 3, '正常锚点与回程点一个不丢');
  assert.equal(c.droppedSpikes.length, 3, '被剔除点全部在报告中可预览');
  assert.ok(c.kept.some((p) => p.timeMs === 0) && c.kept.some((p) => p.timeMs === 90000));
  assert.equal(input.length, 7, '不修改原输入数组');

  // 精度剔除与档位参数可调
  const withBadAcc = [{ lat: 1, lon: 1, acc: 250 }, { lat: 1.001, lon: 1, acc: 5 }];
  assert.equal(cleanPoints(withBadAcc, 'standard').report.droppedAccuracyCount, 1);
  assert.equal(cleanPoints(withBadAcc, { maxAccM: 300 }).report.droppedAccuracyCount, 0);

  // 长静默与瞬移断段（断点两侧分属不同 part）
  const seq = [
    { lat: 30, lon: 110, timeMs: 0 },
    { lat: 30.0002, lon: 110, timeMs: 10000 },
    { lat: 30.0004, lon: 110, timeMs: 10000 + 1200000 }, // 静默 20 分钟
    { lat: 30.0006, lon: 110, timeMs: 1220000 },
    { lat: 30.05, lon: 110, timeMs: 1225000 },           // 5.5km/5s ≈ 1.1km/s 超地面速度 → 再断一段
  ];
  const sp = splitTrackPoints(seq, { minPoints: 1 });
  assert.equal(sp.parts.length, 3, '静默断档 + 速度瞬移共切成 3 段独立折线');
  assert.equal(sp.breaks.length, 2);
  assert.equal(sp.breaks[0].type, 'time-gap');
  assert.equal(sp.breaks[1].type, 'speed-jump');
  assert.equal(sp.droppedShortPoints, 0);
}

// ---- 5. 区间并集/差集：弃用 80% 重叠算法，已有区间重叠不重复累加 ----
{
  const d = computeImportTimeDelta([{ startMs: 0, endMs: 79000 }], [{ startMs: 0, endMs: 100000 }]);
  assert.equal(d.coveredMs, 79000);
  assert.equal(d.newMs, 21000, '重叠 79% 时只跳过已覆盖 79s，剩余 21s 仍需导入');
  assert.deepStrictEqual(d.remainingRanges, [{ startMs: 79000, endMs: 100000 }]);

  const overlapHistory = computeImportTimeDelta([{ startMs: 0, endMs: 80000 }, { startMs: 20000, endMs: 60000 }], [{ startMs: 0, endMs: 100000 }]);
  assert.equal(overlapHistory.coveredMs, 80000, '历史重叠区间 [0,80] 与 [20,60] 并集为 80s 而非相加 120s');
  assert.equal(overlapHistory.newMs, 20000);

  const u = unionIntervals([{ startMs: 0, endMs: 10 }, { startMs: 10, endMs: 20 }]);
  assert.deepStrictEqual(u, [{ startMs: 0, endMs: 20 }], '首尾相接区间合并为连续并集');
  const sub = subtractIntervals([{ startMs: 0, endMs: 100 }], [{ startMs: 20, endMs: 40 }, { startMs: 60, endMs: 70 }]);
  assert.deepStrictEqual(sub, [{ startMs: 0, endMs: 20 }, { startMs: 40, endMs: 60 }, { startMs: 70, endMs: 100 }]);
}

// ---- 6. 会话模型、合成段隔离、隐私裁剪与 GPX/GeoJSON 导出往返 ----
{
  const realSeg = {
    kind: 'track', sourceKind: 'observed', synthetic: false,
    points: [
      { lat: 40.0000, lon: 116.0000, ele: 50, timeMs: T0 },
      { lat: 40.0002, lon: 116.0000, ele: 51, timeMs: T0 + 10000 }, // 落入隐私区
      { lat: 40.0004, lon: 116.0000, ele: 52, timeMs: T0 + 20000 }, // 落入隐私区
      { lat: 40.0006, lon: 116.0000, ele: 53, timeMs: T0 + 30000 },
      { lat: 40.0008, lon: 116.0000, ele: 54, timeMs: T0 + 40000 },
    ],
  };
  // 第1点也在隐私区外? 圆心放 40.0003 → 0.0002/0.0004 距 0.0003 约 11m 与 11m，0.0000 距 33m —— 把半径设 20m 只圈 0.0002/0.0004
  const zone = { lat: 40.0003, lon: 116.0, radiusM: 20 };
  const clipped = applyPrivacyZones({ segments: [realSeg], waypoints: [{ lat: 40.0003, lon: 116.0, name: '家里秘密点', timeMs: null }] }, [zone]);
  // 首段只剩 0.0000 这 1 点（<2 碎片丢弃），尾部 0.0006/0.0008 两点保留成独立段
  assert.equal(clipped.segments.length, 1, '不足 2 点的首段碎片被丢弃、只保留尾段 2 点');
  assert.equal(clipped.segments[0].points.length, 2);
  assert.equal(clipped.waypoints.length, 0, '隐私区内路点被剔除');
  assert.equal(realSeg.points.length, 5, '原始观测段完全未被修改');

  const session = createTrackSession({
    id: 's_test_1',
    title: '晨跑 <Test> & Co',
    activity: 'run',
    source: 'gpx',
    timeZone: 'Asia/Shanghai',
    segments: [realSeg, { kind: 'track', sourceKind: 'inferred', synthetic: true, points: [{ lat: 12.3456789, lon: 1, timeMs: T0 + 90000 }, { lat: 12.346, lon: 1.1, timeMs: T0 + 100000 }] }],
    waypoints: [{ lat: 40.001, lon: 116.0, name: '路口', timeMs: null }],
    createdAtMs: T0,
  });
  assert.equal(session.visibility, 'private', '默认 visibility=private');
  assert.equal(validateTrackSession(session).ok, true);

  // 合成段标记矛盾必须被契约拦截
  const badSynthetic = JSON.parse(JSON.stringify(session));
  badSynthetic.segments[1] = { ...badSynthetic.segments[1], synthetic: true, sourceKind: 'observed' };
  assert.equal(validateTrackSession(badSynthetic).ok, false);

  // 指纹只含实测段：改合成段坐标不改变指纹
  const fp1 = canonicalFingerprintInput(session);
  const sessionMut = JSON.parse(JSON.stringify(session));
  sessionMut.segments[1].points[0].lat = 50;
  assert.equal(canonicalFingerprintInput(sessionMut), fp1, '合成段不参与观测指纹');

  const exp = exportSessionToGpx(session, { zones: [zone] });
  assert.equal(exp.stats.skippedSyntheticSegments, 1);
  assert.equal(exp.stats.exportedSegments, 1, '只有裁剪后满足 2 点的实测段写进 GPX');
  assert.ok(!exp.gpx.includes('12.3456789'), '合成大圆点绝不混进 GPX <trkseg>');
  assert.ok(!exp.gpx.includes('家里秘密点') && !exp.gpx.includes('12.3456789'));
  assert.ok(exp.gpx.includes('&lt;Test&gt; &amp; Co'), '标题 XML 特殊字符正确转义');

  // GPX 往返解析验证精度与时间
  const reparsed = parseGpx(exp.gpx);
  const flatPts = reparsed.groups.flatMap((g) => g.segments.flatMap((s) => s.points));
  assert.equal(flatPts.length, 2);
  assert.ok(Math.abs(flatPts[0].lat - 40.0006) < 1e-7 && flatPts[0].timeMs === T0 + 30000);

  const gj = trackToGeoJSON(session);
  assert.equal(gj.type, 'FeatureCollection');
  const realFeat = gj.features.find((f) => f.properties.synthetic === false);
  assert.equal(realFeat.geometry.coordinates[0][0], 116, 'GeoJSON 首坐标为经度 lon');
  assert.equal(realFeat.geometry.coordinates[0][1], 40, 'GeoJSON 次坐标为纬度 lat');
  assert.equal(gj.features.some((f) => f.properties.synthetic), false, 'GeoJSON 导出默认只带实测段（安全默认）');
  const gjWithDiag = trackToGeoJSON(session, { includeSynthetic: true });
  const synFeat = gjWithDiag.features.find((f) => f.properties.synthetic === true);
  assert.ok(synFeat && synFeat.properties.sourceKind === 'inferred', '显式 includeSynthetic=true 才带诊断虚线');
  const gjClip = exportSessionToGeoJSON(session, { zones: [zone] });
  assert.ok(gjClip.stats.removedPrivacyPoints > 0 && !JSON.stringify(gjClip.geojson).includes('40.0002'), 'GeoJSON 导出与 GPX 共用同一隐私区裁剪');
  assert.equal(session.segments[0].points.length, 5, '导出裁剪后原始会话坐标数不变');
}

// ---- 7. 回放与跨午夜日归属、连续天数 streak ----
{
  const seg = { points: [{ lat: 30, lon: 110, timeMs: 0 }, { lat: 30.01, lon: 110.02, timeMs: 100000 }, { lat: 31, lon: 111, timeMs: 1300000 }] };
  const mid = positionAtTime([seg], 50000);
  assert.equal(mid.status, 'on-track');
  assert.ok(Math.abs(mid.lat - 30.005) < 1e-9 && Math.abs(mid.lon - 110.01) < 1e-9);
  const inGap = positionAtTime([seg], 700000); // 100s → 1300s 之间 20 分钟空白
  assert.equal(inGap.status, 'in-gap', '长断档回放显示空白而不跨段假移动');
  assert.equal(positionAtTime([seg], -10).status, 'outside');

  // 北京时间（UTC+8）切日：2026-05-10T15:50Z = 北京 23:50；2026-05-10T16:05Z = 北京次日 00:05
  const ts0 = Date.parse('2026-05-10T15:50:00Z');
  assert.equal(dayKeyFromMs(ts0, 480), '2026-05-10');
  assert.equal(dayKeyFromMs(ts0 + 15 * 60000, 480), '2026-05-11');
  assert.equal(isValidDayKey('2026-02-30'), false);
  assert.equal(isValidDayKey('2026-02-28'), true);

  const crossMidnight = createTrackSession({
    id: 'cm1', title: '跨午夜跑', activity: 'run',
    segments: [{
      kind: 'track', sourceKind: 'observed',
      points: [
        { lat: 31, lon: 121, timeMs: ts0 },             // 5/10 23:50
        { lat: 31.0005, lon: 121, timeMs: ts0 + 300000 }, // 23:55 间隔归 5/10
        { lat: 31.0010, lon: 121, timeMs: ts0 + 900000 }, // 00:05 间隔起点是 00:00? 计算起点 ts0+300000=23:55 归 5/10；下一间隔从 00:05→00:15 归 5/11
        { lat: 31.0015, lon: 121, timeMs: ts0 + 1500000 }, // 00:15
      ],
    }],
  });
  const ds = dailyActivitySummary([crossMidnight], { utcOffsetMinutes: 480 });
  assert.deepEqual(Object.keys(ds.days), ['2026-05-10', '2026-05-11'], '跨午夜跑步距离正确拆分到两天日历');
  assert.ok(ds.days['2026-05-10'].distanceM > 0 && ds.days['2026-05-11'].distanceM > 0);

  const geomSession = createTrackSession({ id: 'g1', title: '无时间路线', segments: [{ kind: 'route', points: [{ lat: 0, lon: 0 }, { lat: 0.01, lon: 0 }] }] });
  const ds2 = dailyActivitySummary([geomSession], { utcOffsetMinutes: 480 });
  assert.equal(ds2.activeDateKeys.length, 0, '无日期几何路线不伪造打卡日期');
  assert.ok(ds2.undatedDistanceM > 1000);

  const runDays = ['2026-01-01', '2026-01-02', '2026-01-03'];
  assert.equal(computeStreak(runDays, { todayKey: '2026-01-03' }).currentStreakDays, 3);
  assert.equal(computeStreak(runDays, { todayKey: '2026-01-04' }).currentStreakDays, 3, '今天还没跑但昨天跑了，连续记录仍延续');
  const broken = computeStreak(runDays, { todayKey: '2026-01-05' });
  assert.equal(broken.currentStreakDays, 0);
  assert.equal(broken.longestStreakDays, 3);
  assert.equal(computeStreak(['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-06']).longestStreakDays, 2);
}

// ---- 8. 抽稀与 bbox ----
{
  const line = [];
  for (let i = 0; i <= 200; i++) line.push({ lat: 30 + i * 0.00001, lon: 120 });
  const simp = simplifyPoints(line, LOD_TOLERANCES.street);
  assert.equal(simp.length, 2, '200 个严格共线点抽稀后只剩首尾 2 点');
  assert.equal(simp[0], line[0]);
  assert.equal(simp[1], line[line.length - 1]);
  assert.ok(LOD_TOLERANCES.street < LOD_TOLERANCES.city && LOD_TOLERANCES.city < LOD_TOLERANCES.country);

  const corner = [{ lat: 30, lon: 120 }, { lat: 30.001, lon: 120 }, { lat: 30.001, lon: 120.001 }];
  assert.equal(simplifyPoints(corner, 8).length, 3, '明显折角点保留');
  const bb = segmentsBoundingBox([{ points: line }]);
  assert.ok(bb.minLat === 30 && Math.abs(bb.maxLat - 30.002) < 1e-9);
}

// ---- 9. 汇总摘要派生一致 ----
{
  const s = createTrackSession({
    id: 'sum1', title: '汇总',
    segments: [{ points: [{ lat: 0, lon: 0, timeMs: 0 }, { lat: 0.001, lon: 0, timeMs: 60000 }] }],
  });
  const sum2 = computeTrackSummary(s.segments);
  assert.equal(s.summary.distanceM, sum2.distanceM);
  assert.equal(s.timeKind, 'timed');
  assert.equal(validateTrackSession(s).ok, true);
}

// ---- 10. 纯导入流水线点数守恒与确定性 + 本地库按身份隔离与降级内存驱动 ----
{
  const ptsXml = [];
  for (let i = 0; i < 8; i++) ptsXml.push(`<trkpt lat="31.${String(2300 + i * 5).padStart(4, '0')}" lon="121.47"><time>${iso(1700000000000 + i * 30000)}</time></trkpt>`);
  const gpxText = `<gpx version="1.1" creator="test"><metadata><name>流水线样例</name></metadata><trk><trkseg>${ptsXml.slice(0, 4).join('')}<trkpt lat="31.23" lon="121.47"/><trkpt lat="31.2305" lon="121.47"><ele>bad</ele><extensions><hacc>250</hacc></extensions></trkpt>${ptsXml.slice(4).join('')}</trkseg></trk><rte><name>路线</name><rtept lat="31.3" lon="121.5"/><rtept lat="31.301" lon="121.5"/></rte></gpx>`;
  const r1 = sessionFromGpxText(gpxText, { id: 'fixed-id', createdAtMs: 1700000100000, activity: 'run' });
  const r2 = sessionFromGpxText(gpxText, { id: 'fixed-id', createdAtMs: 1700000100000, activity: 'run' });
  assert.deepStrictEqual(r1, r2, '同一输入与参数两次运行结果完全确定（可进 Worker 纯计算）');
  assert.equal(r1.report.pointConservationOk, true);
  assert.equal(r1.session.summary.pointCount, r1.report.keptSegmentPoints);
  assert.equal(r1.session.visibility, 'private');
  assert.ok(r1.report.droppedAccuracyPoints >= 1, '显式差精度 hacc=250 被剔除并计入报告');
  assert.ok(r1.session.segments.some((s) => s.kind === 'route'), 'rte 静态路线段保留');

  assert.notEqual(trackDbNameForUser(null), trackDbNameForUser('u1'));
  assert.notEqual(trackDbNameForUser('u1'), trackDbNameForUser('u2'));
  const store = await openLocalTrackStore({ userId: 'u1', idb: null }); // Node 无 IDB，验证显式降级内存驱动而非静默伪装持久化
  assert.equal(store.degraded, true);
  assert.equal(store.mode, 'memory');
  const fpA = await computeTrackFingerprint(r1.session);
  const fpA2 = await computeTrackFingerprint(r1.session);
  const otherSess = sessionFromGpxText(gpxText.replace('31.23', '32.23'), { id: 'other', createdAtMs: 1700000100000 }).session;
  const fpB = await computeTrackFingerprint(otherSess);
  assert.equal(fpA, fpA2, '相同观测轨迹指纹稳定');
  assert.notEqual(fpA, fpB, '实测坐标变化会改变指纹');
  await store.put(r1.session, fpA);
  assert.equal((await store.listSessions()).length, 1);
  assert.equal((await store.findByFingerprint(fpA)).id, 'fixed-id');
  assert.equal(await store.findByFingerprint(fpB), null, '不同用户轨迹指纹隔离查询');
  await store.deleteSession('fixed-id');
  assert.equal((await store.listSessions()).length, 0);
}
// ---- 11. 跳过停留回放时间轴、隐私区参数清洗与预览视图投影 ----
{
  const seg = { points: [
    { lat: 0, lon: 0, timeMs: 0 },
    { lat: 0.001, lon: 0, timeMs: 60000 },
    { lat: 0.001, lon: 0, timeMs: 180000 },
    { lat: 0.002, lon: 0, timeMs: 240000 },
    { lat: 0.006, lon: 0, timeMs: 1140000 }, // 与上点间隔 15 分钟 → 记录空白
  ] };
  const mAll = buildReplayTimeline([seg], { collapseStays: false });
  const mSkip = buildReplayTimeline([seg], { collapseStays: true });
  assert.equal(mAll.totalReplayMs, 240000, '不跳停留时回放时长含 120s 停留');
  assert.equal(mSkip.totalReplayMs, 120000, '跳过停留后总回放时长缩短为 120s');
  assert.equal(mAll.skippedGapMs, 900000, '15 分钟记录空白单独统计');
  const afterStay = sampleReplayTimeline(mSkip, 61000);
  assert.ok(afterStay.origTimeMs > 180000, '回放跳过整段停留，61 秒直接落到原 180 秒之后而非静止点');
  const midSecond = sampleReplayTimeline(mSkip, 90000);
  assert.ok(Math.abs(midSecond.lat - 0.0015) < 1e-9, '第二段移动中点插值纬度正确');
  assert.equal(sampleReplayTimeline(mAll, mAll.totalReplayMs).origTimeMs, 240000, '回放终点不跨 15 分钟空白连到最后一点');
  assert.equal(advanceReplay(mSkip, 110000, 20000, 1).ended, true);
  assert.ok(advanceReplay(mSkip, 110000, 20000, 1, { loop: true }).replayTimeMs < mSkip.totalReplayMs);

  const rawZones = [
    { id: 'z1', name: '家', lat: 31, lon: 121, radiusM: 300.4 },
    { id: 'z1', name: '重复id', lat: 31, lon: 121, radiusM: 200 },
    { id: 'badR', name: '太小', lat: 31, lon: 121, radiusM: 5 },
    { id: 'badLat', name: '越界', lat: 99, lon: 121, radiusM: 200 },
  ];
  const zs = sanitizePrivacyZones(rawZones);
  assert.equal(zs.length, 1);
  assert.equal(zs[0].radiusM, 300);
  assert.deepStrictEqual(sanitizePrivacyZones(null), []);
}


console.log('轨迹纯领域模块契约测试全部通过（11 大组场景）');
