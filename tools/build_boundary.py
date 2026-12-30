# -*- coding: utf-8 -*-
# 中国国界与边界辅助层构建脚本（单一数据源：frykit 天地图官方数据）
# 默认运行只产出两个新增辅助层，绝不改动既有的 data/china-boundary.json 主权判定多边形：
#   1) data/china-land-mask.json    纯陆地国土多边形（不含海域色块，用于 OSM/Esri 境外底图上的陆地矫正底色）
#   2) data/china-border-lines.json 标准国界线（陆地国界/海岸线实线）+ 南海十段线 10 段原始短实线段
# 另保留 --sovereign 可重算 data/china-boundary.json（日常勿用，主权范围沿用已定型的 frykit 合并多边形）。
# 用法（本机隔离 venv 示例）：python tools/build_boundary.py
from __future__ import annotations

import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")

from frykit.conf import config

config.data_source = "tianditu"

from frykit.shp import get_cn_border, get_cn_line  # noqa: E402
from shapely.geometry import Polygon, LineString, mapping, Point  # noqa: E402
from shapely.geometry.polygon import orient  # noqa: E402
from shapely.ops import unary_union  # noqa: E402
from shapely.prepared import prep  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
LAND_OUT = os.path.join(DATA, "china-land-mask.json")
LINES_OUT = os.path.join(DATA, "china-border-lines.json")
SOVEREIGN_FILE = os.path.join(DATA, "china-boundary.json")

# 44 项主权判定基准点（沿用原定型的判定口径，任何边界产物都不得违反）
SOVEREIGN_CHECKS = [
    ("钓鱼岛", 123.47, 25.74, True), ("台湾", 121.0, 23.8, True), ("藏南达旺", 91.98, 27.48, True),
    ("阿克赛钦", 79.5, 35.3, True), ("海南", 109.7, 19.2, True),
    ("渤海", 120.8, 39.0, True), ("黄海", 122.5, 36.5, True), ("东海", 125.5, 30.5, True),
    ("南海中心", 113.0, 15.0, True), ("永兴岛", 112.34, 16.83, True), ("黄岩岛", 117.75, 15.25, True),
    ("曾母暗沙", 112.3, 3.95, True), ("太平岛", 114.36, 10.38, True),
    ("长江口", 122.4, 31.5, True), ("杭州湾", 121.2, 30.55, True), ("平潭", 119.8, 25.5, True),
    ("花莲外", 121.9, 24.0, True), ("台东近海", 121.95, 23.2, True), ("台湾东北", 122.1, 24.8, True),
    ("苏北浅滩", 119.7, 35.5, True), ("渤海湾", 118.6, 37.8, True), ("莱州湾", 119.3, 37.2, True),
    ("青岛外海", 120.8, 35.8, True), ("大连外海", 121.5, 38.8, True),
    ("巴士海峡", 121.5, 21.3, True), ("北部湾", 108.5, 20.5, True),
    ("天津外海", 117.7, 39.0, True), ("胶州湾", 120.25, 36.1, True),
    ("辽东湾", 121.0, 40.4, True), ("湄洲湾", 118.95, 24.95, True),
    ("锦州外海", 121.3, 40.75, True), ("盘锦外海", 121.9, 40.7, True),
    ("营口外海", 122.1, 40.5, True), ("辽东湾北", 121.5, 41.0, True),
    ("葫芦岛外海", 120.9, 40.35, True), ("绥中外海", 120.3, 40.15, True),
    ("新义州(朝)", 124.4, 40.1, False), ("平壤(朝)", 125.75, 39.03, False),
    ("日本海", 129.5, 39.0, False), ("对马海峡东口", 132.5, 34.5, False),
    ("菲律宾海", 126.0, 21.0, False), ("泰国湾", 101.5, 8.0, False), ("西太平洋", 128.0, 24.0, False),
    ("乌兰巴托(蒙)", 106.9, 47.9, False), ("河内(越)", 105.8, 21.0, False),
]


def check_sovereign_existing() -> None:
    with open(SOVEREIGN_FILE, encoding="utf-8") as f:
        doc = json.load(f)
    geoms = []
    for feat in doc.get("features", []):
        g = feat.get("geometry") or {}
        if g.get("type") == "MultiPolygon":
            geoms.extend(Polygon(p[0], p[1:]) for p in g["coordinates"])
        elif g.get("type") == "Polygon":
            geoms.append(Polygon(g["coordinates"][0], g["coordinates"][1:]))
    prepared = prep(unary_union(geoms))
    bad = 0
    for name, x, y, expect in SOVEREIGN_CHECKS:
        got = prepared.covers(Point(x, y))
        if got != expect:
            bad += 1
            print("✗ 主权判定不符:", name, x, y, "期望", expect, "实际", got)
    if bad:
        raise SystemExit(f"china-boundary.json 主权判定断言失败 {bad} 项，拒绝继续")
    print(f"✅ 既有 china-boundary.json 通过 {len(SOVEREIGN_CHECKS)} 项主权判定断言（未改动文件）")


def build_land_and_lines() -> None:
    raw_border = get_cn_border()
    raw_polys = list(raw_border.geoms) if raw_border.geom_type == "MultiPolygon" else [raw_border]

    # 纯陆地多边形：轻微拓扑保留简化 + 只保留有面积意义的陆块（台湾、海南、钓鱼岛、藏南陆地全保留，过滤针眼碎屑）
    keep = []
    for g in raw_polys:
        s = g.simplify(0.0012, preserve_topology=True) if len(g.exterior.coords) > 300 else g
        if s.area >= 0.00035 and s.is_valid:
            keep.append(orient(s, sign=1.0))

    land_union = unary_union(keep)
    land_geoms = list(land_union.geoms) if land_union.geom_type == "MultiPolygon" else [land_union]
    land_polys_coords = []
    for g in land_geoms:
        rings = [[[round(c[0], 5), round(c[1], 5)] for c in ring.coords] for ring in [g.exterior, *g.interiors]]
        land_polys_coords.append(rings)
    land_doc = {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature",
            "properties": {"name": "中华人民共和国陆地国土", "source": "tianditu(frykit)", "level": "land-only"},
            "geometry": {"type": "MultiPolygon", "coordinates": land_polys_coords},
        }],
    }

    # 标准陆地边界线（陆地国界与海岸线外边界，用于在矫正底色之上画明确国界实线）
    boundary_line = land_union.boundary
    line_geoms = list(boundary_line.geoms) if boundary_line.geom_type == "MultiLineString" else [boundary_line]
    line_features = []
    for ln in line_geoms:
        if ln.length < 0.02:
            continue
        simp = ln.simplify(0.001, preserve_topology=True)
        coords = [[round(x, 5), round(y, 5)] for x, y in simp.coords]
        line_features.append({
            "type": "Feature",
            "properties": {"kind": "land-border"},
            "geometry": {"type": "LineString", "coordinates": coords},
        })

    # 南海十段线：frykit 官方九段线 9 段原始 LineString + 台湾以东第十段（沿用原脚本既定坐标），每段保持独立 LineString
    dash = get_cn_line("九段线")
    dash_segs = list(dash.geoms) if dash.geom_type == "MultiLineString" else [dash]
    dash_features = []
    for seg in dash_segs:
        coords = [[round(x, 5), round(y, 5)] for x, y in seg.coords]
        dash_features.append({
            "type": "Feature",
            "properties": {"kind": "dash"},
            "geometry": {"type": "LineString", "coordinates": coords},
        })
    dash_features.append({
        "type": "Feature",
        "properties": {"kind": "dash"},
        "geometry": {"type": "LineString", "coordinates": [[122.83, 24.6], [122.72, 23.6]]},
    })

    # 校验纯陆地遮罩面：关键陆地必须在，开阔海域与邻国陆地绝不能被当成陆地盖住
    land_prepared = prep(unary_union([Polygon(c[0], c[1:]) for c in land_polys_coords]))
    land_checks = [
        ("台湾本岛", 121.0, 23.8, True), ("海南岛", 109.7, 19.2, True),
        ("藏南陆地", 93.5, 28.5, True), ("阿克赛钦陆地", 79.5, 35.3, True),
        ("钓鱼岛陆地", 123.47, 25.74, True),
        ("南海中心海域", 113.0, 15.0, False), ("渤海海域中心", 120.8, 39.0, False),
        ("东海开阔海域", 125.5, 30.5, False), ("日本海", 129.5, 39.0, False),
        ("平壤陆地(朝)", 125.75, 39.03, False), ("乌兰巴托(蒙)", 106.9, 47.9, False),
    ]
    for name, x, y, expect in land_checks:
        got = land_prepared.covers(Point(x, y))
        if got != expect:
            raise SystemExit(f"纯陆地遮罩面断言失败：{name} 期望 {expect} 实际 {got}")
    if len(dash_features) != 10:
        raise SystemExit(f"十段线线段数应为 10，实际 {len(dash_features)}")
    if len(line_features) < 1:
        raise SystemExit("陆地国界线段为空")

    with open(LAND_OUT, "w", encoding="utf-8") as f:
        json.dump(land_doc, f, separators=(",", ":"), ensure_ascii=False)
    with open(LINES_OUT, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": [*dash_features, *line_features]}, f, separators=(",", ":"), ensure_ascii=False)

    print(f"✅ 已生成 {LAND_OUT}（{os.path.getsize(LAND_OUT)//1024}KB，陆地环 {len(land_polys_coords)} 块）")
    print(f"✅ 已生成 {LINES_OUT}（{os.path.getsize(LINES_OUT)//1024}KB，十段线 {len(dash_features)} 段 + 陆地国界/海岸线 {len(line_features)} 段）")


if __name__ == "__main__":
    check_sovereign_existing()
    build_land_and_lines()
