#!/usr/bin/env python3
"""下载维港范围的 OpenStreetMap 数据与高程瓦片到 data/raw/（已存在则跳过）。"""
import json, math, pathlib, sys, time, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
OSM = ROOT / "data" / "raw" / "osm"
DEM = ROOT / "data" / "raw" / "dem"

# 南, 西, 北, 东
BBOX = (22.264, 114.135, 22.324, 114.200)
FAR_BBOX = (22.13, 113.98, 22.46, 114.36)

UA = {"User-Agent": "hk-voxel-sandbox/1.0 (local hobby project)", "Accept": "application/json"}
ENDPOINTS = [
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]

B = "({},{},{},{})".format(*BBOX)
QUERIES = {
    "buildings": f'(way["building"]{B};relation["building"]{B};);',
    "parts": f'(way["building:part"]{B};relation["building:part"]{B};);',
    "roads": f'(way["highway"]{B};way["railway"~"^(tram|rail|funicular)$"]{B};way["route"="ferry"]{B};);',
    "land": (
        f'(way["natural"~"^(coastline|water|wood|scrub|grassland|beach)$"]{B};'
        f'relation["natural"~"^(water|wood|scrub)$"]{B};'
        f'way["man_made"~"^(pier|breakwater)$"]{B};relation["man_made"="pier"]{B};'
        f'way["leisure"~"^(park|garden|pitch|stadium|swimming_pool|playground|track)$"]{B};'
        f'relation["leisure"~"^(park|garden|stadium)$"]{B};'
        f'way["landuse"~"^(grass|forest|cemetery|recreation_ground|construction|reservoir)$"]{B};'
        f'relation["landuse"~"^(grass|forest)$"]{B};);'
    ),
    # tags 模式不带成员几何，关系要素单独取一次
    "relations": (
        f'(relation["building"]{B};relation["building:part"]{B};relation["leisure"]{B};'
        f'relation["natural"~"^(water|wood|scrub|grassland)$"]{B};relation["man_made"="pier"]{B};);'
    ),
}


def get(url, data=None, timeout=240):
    req = urllib.request.Request(url, data=data, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def fetch_osm():
    OSM.mkdir(parents=True, exist_ok=True)
    for name, body in QUERIES.items():
        out = OSM / f"{name}.json"
        if out.exists():
            continue
        mode = "body" if name == "relations" else "tags"
        query = f"[out:json][timeout:200];{body}out {mode} geom;"
        payload = urllib.parse.urlencode({"data": query}).encode()
        for attempt in range(6):
            url = ENDPOINTS[attempt % len(ENDPOINTS)]
            try:
                raw = get(url, payload)
                doc = json.loads(raw)
                if doc.get("remark"):
                    raise RuntimeError(doc["remark"])
                out.write_bytes(raw)
                print(f"{name}: {len(doc['elements'])} 个要素, {len(raw)/1e6:.1f} MB")
                break
            except Exception as e:  # 公共服务偶尔超时，换下一个端点
                print(f"{name}: {url} 失败: {e}", file=sys.stderr)
                time.sleep(5)
        else:
            raise SystemExit(f"无法下载 {name}")


def tile_xy(lat, lon, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return int(x), int(y)


def fetch_dem():
    for z, bbox in ((14, BBOX), (11, FAR_BBOX)):
        d = DEM / str(z)
        d.mkdir(parents=True, exist_ok=True)
        x0, y1 = tile_xy(bbox[0], bbox[1], z)
        x1, y0 = tile_xy(bbox[2], bbox[3], z)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                out = d / f"{x}_{y}.png"
                if not out.exists():
                    out.write_bytes(get(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"))
        print(f"高程 z{z}: {(x1-x0+1)*(y1-y0+1)} 张瓦片")


if __name__ == "__main__":
    fetch_dem()
    fetch_osm()
