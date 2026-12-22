// 把 data/raw 下的 OSM 与高程数据编译成前端使用的紧凑二进制
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import {
  LAT0, LON0, KX, KZ, HALF, SIZE, HSTEP, HN, FAR_STEP, FAR_X0, FAR_Z0, FAR_W, FAR_H,
  llToXZ, G, S,
} from '../public/js/geo.js';
import { LANDMARK_SITES } from '../public/js/world/sites.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data/raw');
const OUT = path.join(ROOT, 'public/data');
fs.mkdirSync(OUT, { recursive: true });

const load = (n) => JSON.parse(fs.readFileSync(path.join(RAW, 'osm', n + '.json'))).elements;
const BBOX = { x0: (114.135 - LON0) * KX, x1: (114.2 - LON0) * KX, z0: -(22.324 - LAT0) * KZ, z1: -(22.264 - LAT0) * KZ };

// ---------------------------------------------------------------- 几何工具
const toXZ = (g) => g.map((p) => llToXZ(p.lat, p.lon));
const isClosed = (pts) => pts.length > 3 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.5;

function joinRings(ways) {
  const segs = ways.map((w) => w.slice());
  const rings = [];
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;
  while (segs.length) {
    let cur = segs.pop();
    let grew = true;
    while (!isClosed(cur) && grew) {
      grew = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (near(cur.at(-1), s[0])) cur = cur.concat(s.slice(1));
        else if (near(cur.at(-1), s.at(-1))) cur = cur.concat(s.slice().reverse().slice(1));
        else continue;
        segs.splice(i, 1);
        grew = true;
        break;
      }
    }
    if (cur.length > 3) rings.push(cur);
  }
  return rings;
}

// 返回 { outers: ring[], inners: ring[] }
function ringsOf(e) {
  if (e.type === 'way') {
    const pts = e.geometry ? toXZ(e.geometry) : [];
    return isClosed(pts) ? { outers: [pts], inners: [] } : { outers: [], inners: [] };
  }
  const pick = (role) => (e.members || []).filter((m) => m.type === 'way' && m.geometry && (m.role || 'outer') === role).map((m) => toXZ(m.geometry));
  return { outers: joinRings(pick('outer')), inners: joinRings(pick('inner')) };
}

function area(r) {
  let a = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
  return Math.abs(a / 2);
}
function centroid(r) {
  let x = 0, z = 0;
  const n = isClosed(r) ? r.length - 1 : r.length;
  for (let i = 0; i < n; i++) { x += r[i][0]; z += r[i][1]; }
  return [x / n, z / n];
}
function inRing(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------- 栅格
const N = SIZE; // 1 米分辨率
const ground = new Uint8Array(N * N).fill(G.PAVE);
const gi = (x) => Math.floor(x + HALF);

function fillPoly(rings, fn) {
  let z0 = 1e9, z1 = -1e9;
  for (const r of rings) for (const p of r) { z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const j0 = Math.max(0, gi(z0)), j1 = Math.min(N - 1, gi(z1));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const z = j - HALF + 0.5;
    xs.length = 0;
    for (const r of rings) {
      for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
        const [xa, za] = r[a], [xb, zb] = r[b];
        if (za > z !== zb > z) xs.push(xa + ((z - za) / (zb - za)) * (xb - xa));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k] + HALF - 0.5)), i1 = Math.min(N - 1, Math.floor(xs[k + 1] + HALF - 0.5));
      for (let i = i0; i <= i1; i++) fn(j * N + i);
    }
  }
}

// 沿折线刷宽线条；fn(idx, 离中线距离, 沿线里程)
function strokeLine(pts, width, fn) {
  const r = width / 2;
  let run = 0;
  for (let s = 0; s + 1 < pts.length; s++) {
    const [ax, az] = pts[s], [bx, bz] = pts[s + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1e-6;
    const i0 = Math.max(0, gi(Math.min(ax, bx) - r)), i1 = Math.min(N - 1, gi(Math.max(ax, bx) + r));
    const j0 = Math.max(0, gi(Math.min(az, bz) - r)), j1 = Math.min(N - 1, gi(Math.max(az, bz) + r));
    for (let j = j0; j <= j1; j++) {
      const z = j - HALF + 0.5;
      for (let i = i0; i <= i1; i++) {
        const x = i - HALF + 0.5;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (len * len)));
        const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d <= r) fn(j * N + i, d, run + t * len);
      }
    }
    run += len;
  }
}

// ---------------------------------------------------------------- 读取
console.log('读取 OSM…');
const rawBuildings = load('buildings'), rawParts = load('parts'), rawRoads = load('roads');
const rawLand = load('land'), rawRel = load('relations');
const relIds = new Set(rawRel.map((r) => r.id));

// ---------------------------------------------------------------- 海陆
console.log('海陆分割…');
const barrier = new Uint8Array(N * N);
for (const e of rawLand) {
  if (e.tags?.natural !== 'coastline') continue;
  strokeLine(toXZ(e.geometry), 2.2, (k) => { barrier[k] = 1; });
}
const inB = (x, z) => x > BBOX.x0 && x < BBOX.x1 && z > BBOX.z0 && z < BBOX.z1;
const water = new Uint8Array(N * N);
{
  const stack = new Int32Array(N * N);
  let top = 0;
  const push = (i, j) => {
    const k = j * N + i;
    if (water[k] || barrier[k]) return;
    if (!inB(i - HALF + 0.5, j - HALF + 0.5)) return;
    water[k] = 1;
    stack[top++] = k;
  };
  for (const [lat, lon] of [[22.2915, 114.1665], [22.2895, 114.158], [22.2925, 114.182], [22.2945, 114.147]]) {
    const [x, z] = llToXZ(lat, lon);
    push(gi(x), gi(z));
  }
  while (top) {
    const k = stack[--top], i = k % N, j = (k / N) | 0;
    if (i > 0) push(i - 1, j);
    if (i < N - 1) push(i + 1, j);
    if (j > 0) push(i, j - 1);
    if (j < N - 1) push(i, j + 1);
  }
}

// ---------------------------------------------------------------- 高程
console.log('高程处理…');
function demSampler(zoom) {
  const dir = path.join(RAW, 'dem', String(zoom));
  const cache = new Map();
  const tile = (x, y) => {
    const key = x + '_' + y;
    if (!cache.has(key)) {
      const f = path.join(dir, key + '.png');
      cache.set(key, fs.existsSync(f) ? PNG.sync.read(fs.readFileSync(f)) : null);
    }
    return cache.get(key);
  };
  const n = 2 ** zoom;
  const px = (ix, iy) => {
    const t = tile(Math.floor(ix / 256), Math.floor(iy / 256));
    if (!t) return 0;
    const o = ((iy % 256) * 256 + (ix % 256)) * 4;
    return t.data[o] * 256 + t.data[o + 1] + t.data[o + 2] / 256 - 32768;
  };
  return (x, z) => {
    const lat = LAT0 - z / KZ, lon = LON0 + x / KX;
    const fx = ((lon + 180) / 360) * n * 256 - 0.5;
    const fy = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n * 256 - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy), ax = fx - ix, ay = fy - iy;
    return (px(ix, iy) * (1 - ax) + px(ix + 1, iy) * ax) * (1 - ay) + (px(ix, iy + 1) * (1 - ax) + px(ix + 1, iy + 1) * ax) * ay;
  };
}

const dem = demSampler(14);
const hRaw = new Float32Array(HN * HN);
const hWater = new Uint8Array(HN * HN);
for (let j = 0; j < HN; j++) {
  for (let i = 0; i < HN; i++) {
    const x = -HALF + i * HSTEP, z = -HALF + j * HSTEP;
    hRaw[j * HN + i] = dem(x, z);
    const ci = Math.min(N - 1, Math.max(0, gi(x))), cj = Math.min(N - 1, Math.max(0, gi(z)));
    hWater[j * HN + i] = inB(x, z) ? water[cj * N + ci] : (hRaw[j * HN + i] <= 0.8 ? 1 : 0);
  }
}
// 世界边缘（超出 OSM 范围）按高程判定海面
for (let j = 0; j < N; j++) {
  const z = j - HALF + 0.5;
  for (let i = 0; i < N; i++) {
    const x = i - HALF + 0.5;
    if (!inB(x, z) && dem(x, z) <= 0.8) water[j * N + i] = 1;
  }
}

// 高程瓦片是地表模型，楼体会抬高读数：先腐蚀再膨胀（开运算）去掉楼体凸起，同时保留山坡
function filter(src, r, op) {
  const out = new Float32Array(src.length);
  const tmp = new Float32Array(src.length);
  for (const [s, d, step, line] of [[src, tmp, 1, HN], [tmp, out, HN, 1]]) {
    for (let a = 0; a < HN; a++) {
      for (let b = 0; b < HN; b++) {
        let v = op === 'min' ? 1e9 : op === 'max' ? -1e9 : 0, c = 0;
        for (let o = -r; o <= r; o++) {
          const q = b + o;
          if (q < 0 || q >= HN) continue;
          const val = s[a * line + q * step];
          if (op === 'min') v = Math.min(v, val);
          else if (op === 'max') v = Math.max(v, val);
          else { v += val; c++; }
        }
        d[a * line + b * step] = op === 'avg' ? v / c : v;
      }
    }
  }
  return out;
}
const landOnly = hRaw.map((v, k) => (hWater[k] ? 4 : Math.max(v, 0)));
const opened = filter(filter(filter(landOnly, 26, 'min'), 26, 'max'), 6, 'avg');
// 山坡上的高楼同样混在高程里：按建筑轮廓挖掉，再用四周地面插值填回
const masked = new Uint8Array(HN * HN);
for (const e of rawBuildings) {
  if (!e.geometry) continue;
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const [x, z] of toXZ(e.geometry)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  for (let j = Math.max(0, Math.floor((z0 - 14 + HALF) / HSTEP)); j <= Math.min(HN - 1, Math.ceil((z1 + 14 + HALF) / HSTEP)); j++) {
    for (let i = Math.max(0, Math.floor((x0 - 14 + HALF) / HSTEP)); i <= Math.min(HN - 1, Math.ceil((x1 + 14 + HALF) / HSTEP)); i++) masked[j * HN + i] = 1;
  }
}
const filled = Float32Array.from(landOnly);
{
  const todo = masked.slice();
  for (let pass = 0; pass < 80; pass++) {
    const done = [];
    for (let k = HN + 1; k < filled.length - HN - 1; k++) {
      if (!todo[k]) continue;
      let sum = 0, n = 0;
      for (const d of [-1, 1, -HN, HN]) if (!todo[k + d]) { sum += filled[k + d]; n++; }
      if (n) { filled[k] = Math.min(filled[k], sum / n); done.push(k); }
    }
    if (!done.length) break;
    for (const k of done) todo[k] = 0;
  }
}
const soft = filter(filter(filter(filled, 6, 'min'), 6, 'max'), 3, 'avg');
const OLD_SHORE = [[-3456, 700], [-2600, 720], [-1930, 870], [-1500, 1010], [-1200, 1280], [-1000, 1520], [-700, 1600], [-300, 1770], [100, 1900], [600, 1980], [1100, 2000], [1500, 1900], [1900, 1700], [2300, 1450], [2650, 1120], [3000, 750], [3456, 450]];
function oldShore(x) {
  let i = 0;
  while (i < OLD_SHORE.length - 2 && x > OLD_SHORE[i + 1][0]) i++;
  const [ax, az] = OLD_SHORE[i], [bx, bz] = OLD_SHORE[i + 1];
  return az + (bz - az) * Math.max(0, Math.min(1, (x - ax) / (bx - ax)));
}
const height = new Int16Array(HN * HN);
for (let k = 0; k < height.length; k++) {
  // 城区用开运算结果，山体用较忠实的平滑高程
  const w = Math.min(1, Math.max(0, (opened[k] - 55) / 70));
  let h = opened[k] * (1 - w) + soft[k] * w;
  h = h < 11 ? 4 : h < 34 ? 4 + ((h - 11) * 30) / 23 : h;
  const x = -HALF + (k % HN) * HSTEP, z = -HALF + Math.floor(k / HN) * HSTEP;
  if (z > 300) {
    // 港岛：旧海岸线（皇后大道一线）以北是填海平地，以南按坡度限高
    h = Math.min(h, 4 + Math.max(0, z - oldShore(x) - 40) * 0.3);
  } else if (Math.abs(x) < 2600) h = 4 + Math.max(0, h - 24) * 0.7; // 九龙半岛整体低平
  height[k] = Math.round(h * 4); // 单位 0.25 米
}
const heightAt = (x, z) => {
  const fx = Math.min(HN - 1.001, Math.max(0, (x + HALF) / HSTEP)), fz = Math.min(HN - 1.001, Math.max(0, (z + HALF) / HSTEP));
  const i = fx | 0, j = fz | 0, ax = fx - i, az = fz - j, k = j * HN + i;
  return ((height[k] * (1 - ax) + height[k + 1] * ax) * (1 - az) + (height[k + HN] * (1 - ax) + height[k + HN + 1] * ax) * az) / 4;
};

// ---------------------------------------------------------------- 地表
console.log('绘制地表…');
for (let k = 0; k < ground.length; k++) if (water[k]) ground[k] = G.WATER;
const paint = (t) => (k) => { if (ground[k] !== G.WATER) ground[k] = t; };

const landOrder = ['scrub', 'grassland', 'forest', 'wood', 'cemetery', 'park', 'grass', 'recreation_ground', 'garden', 'construction', 'beach', 'playground', 'stadium', 'track', 'pitch', 'swimming_pool', 'water', 'reservoir'];
const landType = { wood: G.FOREST, forest: G.FOREST, scrub: G.SCRUB, grassland: G.SCRUB, cemetery: G.CEMETERY, park: G.GRASS, grass: G.GRASS, garden: G.GRASS, recreation_ground: G.PLAZA, construction: G.SITE, beach: G.SAND, playground: G.PLAZA, stadium: G.PLAZA, track: G.TRACK, pitch: G.PITCH, swimming_pool: G.POOL, water: G.POND, reservoir: G.POND };
const landKey = (t) => (t.natural && t.natural !== 'coastline' ? t.natural : t.leisure || t.landuse);
const areas = [];
for (const e of [...rawLand.filter((e) => !(e.type === 'relation' && relIds.has(e.id))), ...rawRel]) {
  const t = e.tags || {};
  if (t.building || t['building:part'] || t.man_made) continue;
  const k = landKey(t);
  if (!(k in landType)) continue;
  const r = ringsOf(e);
  if (r.outers.length) areas.push({ k, r });
}
areas.sort((a, b) => landOrder.indexOf(a.k) - landOrder.indexOf(b.k));
for (const { k, r } of areas) fillPoly([...r.outers, ...r.inners], paint(landType[k]));

// 山体：城区外的高地一律视为林地
for (let j = 0; j < N; j++) {
  for (let i = 0; i < N; i++) {
    const k = j * N + i;
    if (ground[k] === G.PAVE && heightAt(i - HALF + 0.5, j - HALF + 0.5) > 62) ground[k] = G.FOREST;
  }
}

// 码头与防波堤
const piers = [];
for (const e of [...rawLand, ...rawRel]) {
  const t = e.tags || {};
  if (t.man_made !== 'pier' && t.man_made !== 'breakwater') continue;
  const type = t.man_made === 'pier' ? G.PIER : G.ROCK;
  const set = (k) => { ground[k] = type; water[k] = 0; };
  const r = ringsOf(e);
  if (r.outers.length) fillPoly([...r.outers, ...r.inners], set);
  else if (e.geometry) strokeLine(toXZ(e.geometry), type === G.ROCK ? 9 : 5, set);
}

// 海滨长廊：紧邻海面的铺装带
{
  const near = new Uint8Array(N * N);
  const R = 14;
  for (let j = 1; j < N - 1; j++) {
    for (let i = 1; i < N - 1; i++) {
      const k = j * N + i;
      if (ground[k] === G.WATER || (ground[k - 1] && ground[k + 1] && ground[k - N] && ground[k + N])) continue;
      for (let dj = -R; dj <= R; dj += 2) {
        for (let di = -R; di <= R; di += 2) {
          if (di * di + dj * dj > R * R) continue;
          const q = k + dj * N + di;
          if (q >= 0 && q < N * N - N - 1) { near[q] = near[q + 1] = near[q + N] = near[q + N + 1] = 1; }
        }
      }
    }
  }
  for (let k = 0; k < near.length; k++) if (near[k] && ground[k] === G.PAVE) ground[k] = G.PROMENADE;
}

// ---------------------------------------------------------------- 道路
console.log('道路…');
const WIDTH = { motorway: 13, motorway_link: 8, trunk: 13, trunk_link: 8, primary: 13, primary_link: 8, secondary: 11, secondary_link: 7, tertiary: 10, tertiary_link: 7, residential: 8, unclassified: 8, living_street: 6, service: 5, pedestrian: 8, footway: 3, path: 2.5, steps: 2.5, cycleway: 2.5, corridor: 2.5 };
const roads = [], trams = [], bridges = [], ferries = [], crossings = [], funicular = [];
const roadWidth = (t) => {
  const lanes = parseInt(t.lanes, 10);
  const base = WIDTH[t.highway] || 6;
  return lanes ? Math.max(5, Math.min(24, lanes * 3.3)) : base;
};
const groundRoads = [];
for (const e of rawRoads) {
  const t = e.tags || {};
  if (!e.geometry) continue;
  const pts = toXZ(e.geometry);
  if (t.route === 'ferry') { ferries.push({ name: t['name:zh'] || t.name || '', pts }); continue; }
  if (t.tunnel && t.tunnel !== 'no') continue;
  if (t.indoor === 'yes' || Number(t.layer) < 0) continue;
  if (t.railway === 'tram') { trams.push(pts); continue; }
  if (t.railway === 'funicular') { funicular.push(pts); continue; }
  if (t.railway) { groundRoads.push({ pts, t, w: 4, kind: 'rail' }); continue; }
  const hw = t.highway;
  if (!(hw in WIDTH)) continue;
  const w = roadWidth(t);
  const car = !['footway', 'path', 'steps', 'cycleway', 'corridor', 'pedestrian'].includes(hw);
  const bridge = t.bridge && t.bridge !== 'no';
  let bridgeRef = null;
  if (bridge && /星光大道/.test(t.name || '')) {
    strokeLine(pts, 16, (k) => { ground[k] = G.PROMENADE; water[k] = 0; });
  } else if (bridge) {
    bridgeRef = { pts, w: car ? w : Math.max(3, w), layer: Math.max(1, Math.min(4, parseInt(t.layer, 10) || 1)), car, covered: !car && (t.covered === 'yes' || hw === 'footway') };
    bridges.push(bridgeRef);
  } else {
    if (t.footway === 'crossing') { crossings.push(pts); continue; }
    groundRoads.push({ pts, t, w, kind: car ? 'car' : hw });
  }
  if (car && hw !== 'service') {
    roads.push({ pts, w, name: t['name:zh'] || t.name || '', en: t['name:en'] || '', oneway: t.oneway === 'yes', rank: ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].indexOf(hw.replace('_link', '')), bridgeRef });
  }
}
const groundAllowed = (k) => ground[k] !== G.WATER;
for (const r of groundRoads.filter((r) => ['footway', 'path', 'steps', 'cycleway', 'corridor'].includes(r.kind))) {
  strokeLine(r.pts, r.w, (k) => { if (groundAllowed(k)) ground[k] = ground[k] === G.PAVE || ground[k] === G.PROMENADE ? G.SIDEWALK : G.PATH; });
}
for (const r of groundRoads.filter((r) => r.kind === 'pedestrian')) {
  if (isClosed(r.pts) && r.t.area === 'yes') fillPoly([r.pts], paint(G.SIDEWALK));
  else strokeLine(r.pts, r.w, paint(G.SIDEWALK));
}
const cars = groundRoads.filter((r) => r.kind === 'car');
// 人行道 → 车行道 → 标线，分三遍避免互相覆盖
for (const r of cars) if (r.t.highway !== 'service') strokeLine(r.pts, r.w + 6, (k) => { if (groundAllowed(k) && ground[k] !== G.ROAD) ground[k] = G.SIDEWALK; });
for (const r of cars) strokeLine(r.pts, r.w, paint(G.ROAD));
for (const r of cars) {
  if (r.t.highway === 'service' || r.w < 7) continue;
  const oneway = r.t.oneway === 'yes';
  if (!oneway) strokeLine(r.pts, 1, (k, d, s) => { if (ground[k] === G.ROAD) ground[k] = G.LINE_Y; });
  const lanes = Math.round(r.w / 3.3);
  if (oneway && lanes >= 2) {
    for (let l = 1; l < lanes; l++) {
      const off = -r.w / 2 + (r.w / lanes) * l;
      const shifted = r.pts.map((p, i) => {
        const a = r.pts[Math.max(0, i - 1)], b = r.pts[Math.min(r.pts.length - 1, i + 1)];
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
        return [p[0] - (dz / len) * off, p[1] + (dx / len) * off];
      });
      strokeLine(shifted, 0.95, (k, d, s) => { if (ground[k] === G.ROAD && s % 9 < 4) ground[k] = G.LINE_W; });
    }
  }
}
for (const pts of crossings) strokeLine(pts, 4, (k, d, s) => { if ((ground[k] === G.ROAD || ground[k] === G.LINE_Y || ground[k] === G.LINE_W) && s % 2 < 1.1) ground[k] = G.ZEBRA; });
for (const pts of trams) strokeLine(pts, 3, (k, d) => { if (ground[k] !== G.WATER && d > 0.4) ground[k] = G.TRAM; });
for (const r of groundRoads.filter((r) => r.kind === 'rail')) strokeLine(r.pts, r.w, (k) => { if (ground[k] !== G.WATER) ground[k] = G.RAIL; });

// ---------------------------------------------------------------- 高架与道路剖面
function resample(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}
const nodeKey = (p) => Math.round(p[0] * 2) + ',' + Math.round(p[1] * 2);
const nodes = new Map();
for (const b of bridges) {
  for (const p of b.pts) {
    const k = nodeKey(p);
    const n = nodes.get(k) || { ways: new Set(), min: 9 };
    n.ways.add(b);
    n.min = Math.min(n.min, b.layer);
    nodes.set(k, n);
  }
}
for (const b of bridges) {
  const pts = resample(b.pts, 5);
  const run = [0];
  for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = run.at(-1);
  const rise = b.car ? 6 : 5;
  const full = b.layer * rise;
  const endOff = (p) => { const n = nodes.get(nodeKey(p)); return n && n.ways.size > 1 ? n.min * rise : 0; };
  const a = endOff(b.pts[0]), c = endOff(b.pts.at(-1));
  const grade = b.car ? 0.09 : 0.5;
  const ys = pts.map((p, i) => {
    let v = full;
    v = Math.max(a - run[i] * grade, Math.min(a + run[i] * grade, v));
    v = Math.max(c - (len - run[i]) * grade, Math.min(c + (len - run[i]) * grade, v));
    return heightAt(p[0], p[1]) + v;
  });
  b.profile = pts.map((p, i) => {
    let sum = 0, n = 0;
    for (let k = Math.max(0, i - 3); k <= Math.min(pts.length - 1, i + 3); k++) { sum += ys[k]; n++; }
    return [p[0], p[1], i === 0 || i === pts.length - 1 ? ys[i] : sum / n];
  });
}

// ---------------------------------------------------------------- 建筑
console.log('建筑…');
let seedState = 12345;
const rnd = () => ((seedState = (Math.imul(seedState, 1664525) + 1013904223) >>> 0) / 4294967296);

const parseH = (s) => { const v = parseFloat(String(s ?? '').replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : 0; };
const named = { red: '#a8473a', white: '#e8e6e0', grey: '#9a9a9a', gray: '#9a9a9a', black: '#33363a', blue: '#5b7fa8', green: '#5d8a68', brown: '#8a6248', yellow: '#d9bd62', orange: '#cc7a3d', pink: '#d99a98', beige: '#d8c8a8', silver: '#bcc3c9', gold: '#c9a35a', maroon: '#7d3b3b', cream: '#e6d9b8', tan: '#c7a77a' };
function colourOf(c) {
  if (!c) return 0;
  c = c.trim().toLowerCase();
  if (named[c]) c = named[c];
  const m = /^#([0-9a-f]{6})$/.exec(c) || /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(c);
  if (!m) return 0;
  return m.length === 2 ? parseInt(m[1], 16) : parseInt(m.slice(1).map((h) => h + h).join(''), 16);
}

const PALETTE = {
  [S.GLASS]: [0x5d8fae, 0x4a7896, 0x6fa3a8, 0x8aa8bd, 0x3f6a85, 0x7d93a6, 0xa9b9c4, 0x8c7a62, 0x55707f],
  [S.RESIDENTIAL]: [0xe6dccb, 0xd9c3b0, 0xcfd6d2, 0xe2d2c4, 0xc9b8a6, 0xdfe0da, 0xd6b9ae, 0xb9c4c9, 0xe8e2d2, 0xc7a999, 0xaebfb1],
  [S.COMMERCIAL]: [0xb8b2a6, 0x9aa3a8, 0xc8bfae, 0x8d9296, 0xd0cbc0, 0x7f8f99, 0xb39e88],
  [S.PODIUM]: [0xb7aa98, 0xa59f95, 0xc4b5a0, 0x8f877d],
  [S.HERITAGE]: [0xe4d6b4, 0xd8c49a, 0xefe6d0, 0xb4634b],
  [S.CIVIC]: [0xd5d2c8, 0xbfc3c2, 0xc9beac, 0xdcd8cc],
  [S.INDUSTRIAL]: [0x9a9d9b, 0xa89c8c, 0x8b9299, 0xb0a695],
  [S.HOTEL]: [0xcdb894, 0xa88f70, 0x8fa0ab, 0xd8ccb4],
  [S.LOWRISE]: [0xd8d0c0, 0xc4b6a4, 0xb5bdb8, 0xcab09a, 0xe0d8c8, 0xa9a294],
};
const pick = (a) => a[Math.floor(rnd() * a.length)];

function styleAndHeight(t, a, c) {
  const b = t.building || t['building:part'] || 'yes';
  const [x, z] = c;
  const central = z > 700 && z < 2100 && x > -2000 && x < 1900;
  const h0 = parseH(t.height);
  const lv = parseH(t['building:levels']);
  let style;
  if (/apartments|residential|dormitory/.test(b)) style = S.RESIDENTIAL;
  else if (/office/.test(b)) style = S.GLASS;
  else if (/hotel/.test(b) || t.tourism === 'hotel') style = S.HOTEL;
  else if (/industrial|warehouse/.test(b)) style = S.INDUSTRIAL;
  else if (/church|cathedral|temple|chapel/.test(b) || t.historic || t.heritage) style = S.HERITAGE;
  else if (/school|university|college|hospital|civic|government|public|museum|sports|train_station|transportation|stadium/.test(b)) style = S.CIVIC;
  else if (/commercial|retail/.test(b)) style = S.COMMERCIAL;
  else style = null;

  let h = h0;
  if (!h && lv) h = lv * (style === S.GLASS ? 3.9 : style === S.RESIDENTIAL ? 3.0 : 3.4) + 1.5;
  if (!h) {
    const r = rnd();
    const hill = heightAt(x, z) > 45;
    if (/roof|shed|hut|garage|kiosk|toilets|carport|service/.test(b) || a < 70) h = 3 + r * 4;
    else if (style === S.CIVIC || style === S.INDUSTRIAL) h = 12 + r * 18;
    else if (a > 5000) h = 9 + r * 18;
    else if (central) h = 45 + r * r * 95;
    else if (hill) h = 14 + r * r * 65;
    else h = 16 + r * r * 50 + (a > 250 && a < 1500 ? 10 : 0);
  }
  if (style === null) {
    if (h < 14) style = S.LOWRISE;
    else if (central && h > 70) style = rnd() < 0.8 ? S.GLASS : S.COMMERCIAL;
    else if (central) style = rnd() < 0.5 ? S.COMMERCIAL : S.GLASS;
    else if (a > 2200) style = S.PODIUM;
    else style = rnd() < 0.78 ? S.RESIDENTIAL : S.COMMERCIAL;
  }
  if (style === S.COMMERCIAL && h > 110) style = S.GLASS;
  return [style, Math.min(h, 480)];
}

// 地标处移除原始轮廓；大型裙楼只在中心落入清除半径时移除
const excluded = (c, ring) => LANDMARK_SITES.some((s) => {
  if (!s.clear) return false;
  return Math.hypot(c[0] - s.x, c[1] - s.z) < s.clear || (inRing(s.x, s.z, ring) && area(ring) < 6000);
});

// 特定历史建筑的风格与颜色
const OVERRIDES = [
  { x: 440, z: -150, r: 75, style: S.HERITAGE, colour: 0xe6d6b0 }, // 半岛酒店
  { x: -1047, z: 1703, r: 70, style: S.HERITAGE, colour: 0xf0ece2 }, // 礼宾府
  { x: -736, z: 1449, r: 30, style: S.HERITAGE, colour: 0xd9d2c4 }, // 终审法院
  { x: -1785, z: 1120, r: 26, style: S.HERITAGE, colour: 0x5f7d62 }, // 文武庙
  { x: 320, z: -85, r: 90, style: S.HERITAGE, colour: 0xefe9dc, maxArea: 4000 }, // 1881
  { x: -652, z: 772, r: 60, style: S.HERITAGE, colour: 0xd9d6c2 }, // 中环七、八号码头
  { x: 100, z: 50, r: 80, style: S.CIVIC, colour: 0xe4e0d0, maxArea: 9000 }, // 尖沙咀天星码头
  { x: -560, z: 812, r: 55, style: S.HERITAGE, colour: 0xd9d6c2 },
  { x: -515, z: 1749, r: 45, style: S.HERITAGE, colour: 0xf2efe6 }, // 茶具文物馆
];

const parts = [];
for (const e of [...rawParts, ...rawRel.filter((e) => e.tags?.['building:part'])]) {
  if (e.type === 'relation' && !e.members) continue;
  const { outers } = ringsOf(e);
  for (const r of outers) parts.push({ e, r, c: centroid(r), a: area(r) });
}
const partGrid = new Map();
for (const p of parts) {
  const key = Math.floor(p.c[0] / 100) + ',' + Math.floor(p.c[1] / 100);
  (partGrid.get(key) || partGrid.set(key, []).get(key)).push(p);
}
const partsInside = (r) => {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  let sum = 0;
  for (let i = Math.floor(x0 / 100); i <= Math.floor(x1 / 100); i++) {
    for (let j = Math.floor(z0 / 100); j <= Math.floor(z1 / 100); j++) {
      for (const p of partGrid.get(i + ',' + j) || []) if (inRing(p.c[0], p.c[1], r)) sum += p.a;
    }
  }
  return sum;
};

const buildings = [];
const names = [];
const pushBuilding = (t, r, c, a, inners = []) => {
  let [style, h] = styleAndHeight(t, a, c);
  let min = parseH(t.min_height) || parseH(t['building:min_level']) * 3.2;
  if (min >= h - 1) min = 0;
  let colour = colourOf(t['building:colour'] || t.colour) || pick(PALETTE[style]);
  const ov = OVERRIDES.find((o) => Math.hypot(c[0] - o.x, c[1] - o.z) < o.r && a < (o.maxArea || 1e9));
  if (ov) { style = ov.style; colour = ov.colour; }
  let base = 1e9;
  for (const p of r) base = Math.min(base, heightAt(p[0], p[1]));
  const zh = t['name:zh'] || t.name || '', en = t['name:en'] || '';
  if (zh || en) names.push([buildings.length, zh, en]);
  buildings.push({ style, h, min, colour, seed: Math.floor(rnd() * 256), base, rings: [r, ...inners] });
  if (min < 4) fillPoly([r, ...inners], (k) => { if (ground[k] !== G.PIER && ground[k] !== G.ROAD && ground[k] !== G.WATER) ground[k] = G.FOOTPRINT; });
};

const seenRel = new Set();
for (const e of [...rawRel.filter((e) => e.tags?.building), ...rawBuildings]) {
  if (e.type === 'relation') {
    if (seenRel.has(e.id) || !e.members) continue;
    seenRel.add(e.id);
  }
  const t = e.tags || {};
  if (t.building === 'no' || t.location === 'underground' || Number(t.layer) < 0) continue;
  const { outers, inners } = ringsOf(e);
  for (const r of outers) {
    const a = area(r);
    if (a < 12) continue;
    const c = centroid(r);
    if (excluded(c, r)) continue;
    if (partsInside(r) > a * 0.55) continue;
    pushBuilding(t, r, c, a, inners.filter((h) => inRing(h[0][0], h[0][1], r)));
  }
}
for (const p of parts) {
  if (excluded(p.c, p.r) || p.a < 6) continue;
  pushBuilding(p.e.tags, p.r, p.c, p.a);
}

// 数据缺口补建：城区内远离道路、无任何要素的大片铺装地补上楼宇
let infill = 0;
{
  const free = (cx, cz, w, d, cos, sin) => {
    for (let u = -w / 2 - 3; u <= w / 2 + 3; u += 2.5) {
      for (let v = -d / 2 - 3; v <= d / 2 + 3; v += 2.5) {
        const x = cx + u * cos - v * sin, z = cz + u * sin + v * cos;
        if (x < -HALF || x >= HALF || z < -HALF || z >= HALF) return false;
        const t = ground[gi(z) * N + gi(x)];
        if (t !== G.PAVE) return false;
      }
    }
    return true;
  };
  // 朝向取最近道路
  const segs = new Map();
  for (const r of roads) {
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1];
      const key = Math.floor((ax + bx) / 200) + ',' + Math.floor((az + bz) / 200);
      (segs.get(key) || segs.set(key, []).get(key)).push([(ax + bx) / 2, (az + bz) / 2, Math.atan2(bz - az, bx - ax)]);
    }
  }
  const nearRoad = (x, z) => {
    let best = 1e9, ang = null;
    const ci = Math.floor(x / 100), cj = Math.floor(z / 100);
    for (let i = ci - 1; i <= ci + 1; i++) {
      for (let j = cj - 1; j <= cj + 1; j++) {
        for (const s of segs.get(i + ',' + j) || []) {
          const d = (s[0] - x) ** 2 + (s[1] - z) ** 2;
          if (d < best) { best = d; ang = s[2]; }
        }
      }
    }
    return [Math.sqrt(best), ang];
  };
  for (let tries = 0; tries < 160000 && infill < 3200; tries++) {
    const x = BBOX.x0 + rnd() * (BBOX.x1 - BBOX.x0), z = BBOX.z0 + rnd() * (BBOX.z1 - BBOX.z0);
    const h = heightAt(x, z);
    if (h > 55) continue;
    const [dist, ang] = nearRoad(x, z);
    if (ang === null || dist > 90) continue;
    // 西九龙文化区、中环海滨与启德一带保持开阔
    if ((x > -1750 && x < -350 && z > -900 && z < -200) || (x > -1200 && x < 100 && z > 650 && z < 1300)) continue;
    const w = 14 + rnd() * 20, d = 12 + rnd() * 14, cos = Math.cos(ang), sin = Math.sin(ang);
    if (!free(x, z, w, d, cos, sin)) continue;
    if (LANDMARK_SITES.some((s) => Math.hypot(x - s.x, z - s.z) < (s.clear || 30) + 30)) continue;
    const corner = (u, v) => [x + u * cos - v * sin, z + u * sin + v * cos];
    const ring = [corner(-w / 2, -d / 2), corner(w / 2, -d / 2), corner(w / 2, d / 2), corner(-w / 2, d / 2)];
    ring.push(ring[0]);
    pushBuilding({ building: rnd() < 0.7 ? 'apartments' : 'commercial', 'building:levels': String(Math.floor(5 + rnd() * rnd() * 30)) }, ring, [x, z], w * d);
    infill++;
  }
}
console.log(`建筑 ${buildings.length}（其中补建 ${infill}），高架 ${bridges.length}，道路 ${roads.length}`);

// ---------------------------------------------------------------- 远景地形
console.log('远景地形…');
const farDem = demSampler(11);
const far = new Int16Array(FAR_W * FAR_H);
const farRaw = new Float32Array(FAR_W * FAR_H);
for (let j = 0; j < FAR_H; j++) {
  for (let i = 0; i < FAR_W; i++) farRaw[j * FAR_W + i] = Math.max(-5, farDem(FAR_X0 + (i + 0.5) * FAR_STEP, FAR_Z0 + (j + 0.5) * FAR_STEP));
}
// 中值滤波去掉单点尖刺
for (let j = 0; j < FAR_H; j++) {
  for (let i = 0; i < FAR_W; i++) {
    const v = [];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) v.push(farRaw[Math.min(FAR_H - 1, Math.max(0, j + dj)) * FAR_W + Math.min(FAR_W - 1, Math.max(0, i + di))]);
    v.sort((a, b) => a - b);
    far[j * FAR_W + i] = Math.round(v[4]);
  }
}

// ---------------------------------------------------------------- 路灯与灯光图
console.log('灯光图…');
for (const r of roads) {
  r.profile = r.bridgeRef ? r.bridgeRef.profile : resample(r.pts, 10).map((p) => [p[0], p[1], heightAt(p[0], p[1])]);
}
const lamps = [];
const lampGrid = new Set();
for (const r of roads) {
  let acc = 14, side = 1;
  for (let i = 1; i < r.profile.length; i++) {
    const [ax, az, ay] = r.profile[i - 1], [bx, bz, by] = r.profile[i];
    const len = Math.hypot(bx - ax, bz - az) || 1e-6;
    while (acc < len) {
      const k = acc / len, off = r.w / 2 + 0.8;
      const x = ax + (bx - ax) * k - ((bz - az) / len) * off * side, z = az + (bz - az) * k + ((bx - ax) / len) * off * side;
      const key = Math.round(x / 9) + ',' + Math.round(z / 9) + ',' + (r.bridgeRef ? 1 : 0);
      if (!lampGrid.has(key) && Math.abs(x) < HALF && Math.abs(z) < HALF) {
        lampGrid.add(key);
        const t = ground[gi(z) * N + gi(x)];
        if (r.bridgeRef || (t !== G.WATER && t !== G.FOOTPRINT && t !== G.ROAD)) lamps.push([x, z, ay + (by - ay) * k, Math.atan2(bz - az, bx - ax) + (side > 0 ? -Math.PI / 2 : Math.PI / 2)]);
      }
      side = -side;
      acc += r.rank >= 0 ? 30 : 42;
    }
    acc -= len;
  }
}

const LM = SIZE / 4;
const light = new Float32Array(LM * LM), dense = new Float32Array(LM * LM), shore = new Float32Array(LM * LM).fill(1e9);
for (const [x, z] of lamps) {
  const ci = Math.floor((x + HALF) / 4), cj = Math.floor((z + HALF) / 4);
  for (let dj = -5; dj <= 5; dj++) {
    for (let di = -5; di <= 5; di++) {
      const i = ci + di, j = cj + dj;
      if (i < 0 || j < 0 || i >= LM || j >= LM) continue;
      const d2 = (i * 4 + 2 - HALF - x) ** 2 + (j * 4 + 2 - HALF - z) ** 2;
      light[j * LM + i] += Math.exp(-d2 / 90);
    }
  }
}
for (let j = 0; j < LM; j++) {
  for (let i = 0; i < LM; i++) {
    let c = 0, w = 0;
    for (let v = 0; v < 4; v++) for (let u = 0; u < 4; u++) { const t = ground[(j * 4 + v) * N + i * 4 + u]; if (t === G.FOOTPRINT) c++; if (t === G.WATER) w++; }
    dense[j * LM + i] = c / 16;
    if (w < 8) shore[j * LM + i] = 0;
  }
}
for (let pass = 0; pass < 2; pass++) {
  const dir = pass ? -1 : 1;
  for (let jj = 0; jj < LM; jj++) {
    const j = pass ? LM - 1 - jj : jj;
    for (let ii = 0; ii < LM; ii++) {
      const i = pass ? LM - 1 - ii : ii;
      const k = j * LM + i;
      for (const [di, dj, c] of [[-dir, 0, 4], [0, -dir, 4], [-dir, -dir, 5.66], [dir, -dir, 5.66]]) {
        const x = i + di, y = j + dj;
        if (x >= 0 && y >= 0 && x < LM && y < LM) shore[k] = Math.min(shore[k], shore[y * LM + x] + c);
      }
    }
  }
}
function boxBlur(src, r) {
  const a = new Float32Array(src.length), b = new Float32Array(src.length);
  for (const [s, d, step, line] of [[src, a, 1, LM], [a, b, LM, 1]]) {
    for (let l = 0; l < LM; l++) {
      let sum = 0;
      for (let q = -r; q < LM; q++) {
        if (q + r < LM) sum += s[l * line + (q + r) * step];
        if (q - r - 1 >= 0) sum -= s[l * line + (q - r - 1) * step];
        if (q >= 0) d[l * line + q * step] = sum / (2 * r + 1);
      }
    }
  }
  return b;
}
const ao = boxBlur(dense, 2), urban = boxBlur(boxBlur(dense, 14), 14);
const lm = new Uint8Array(LM * LM * 4);
for (let k = 0; k < LM * LM; k++) {
  lm[k * 4] = Math.min(255, light[k] * 150);
  lm[k * 4 + 1] = Math.min(255, ao[k] * 330);
  lm[k * 4 + 2] = Math.min(255, shore[k] * 4);
  lm[k * 4 + 3] = Math.min(255, urban[k] * 620);
}

// ---------------------------------------------------------------- 输出
const write = (name, buf) => {
  const gz = zlib.gzipSync(buf, { level: 9 });
  fs.writeFileSync(path.join(OUT, name + '.bin'), gz);
  console.log(`${name}: ${(buf.length / 1e6).toFixed(1)} MB → ${(gz.length / 1e6).toFixed(2)} MB`);
};
write('ground', Buffer.from(ground.buffer));
write('height', Buffer.from(height.buffer));
write('far', Buffer.from(far.buffer));
write('light', Buffer.from(lm.buffer));

const q = (v) => Math.round(v * 4) / 4;
const flat = (pts) => pts.flatMap((p) => [q(p[0]), q(p[1])]);
const flat3 = (pts) => pts.flatMap((p) => [q(p[0]), q(p[1]), q(p[2])]);
const city = {
  buildings: buildings.map((b) => [b.style, Math.round(b.h * 10) / 10, Math.round(b.min), b.colour, b.seed, q(b.base), ...b.rings.map((r) => flat(r.slice(0, -1)))]),
  names,
  roads: roads.map((r) => [r.name, r.en, Math.round(r.w), r.oneway ? 1 : 0, r.rank, r.bridgeRef ? 1 : 0, flat3(r.profile)]),
  trams: trams.map(flat),
  funicular: funicular.map(flat),
  lamps: lamps.map((l) => [q(l[0]), q(l[1]), q(l[2]), Math.round(l[3] * 100) / 100]),
  bridges: bridges.map((b) => [Math.round(b.w), b.layer, b.car ? 1 : 0, b.covered ? 1 : 0, flat3(b.profile)]),
  ferries: ferries.map((f) => [f.name, flat(f.pts)]),
};
write('city', Buffer.from(JSON.stringify(city)));

// 俯视预览，便于核对数据
{
  const colours = [[30, 70, 110], [170, 165, 155], [60, 62, 68], [240, 240, 240], [230, 190, 60], [195, 188, 175], [90, 140, 80], [45, 95, 55], [110, 135, 80], [150, 120, 90], [220, 200, 150], [60, 140, 110], [170, 90, 70], [70, 170, 210], [50, 100, 130], [130, 150, 120], [170, 140, 100], [110, 100, 95], [90, 85, 80], [180, 165, 140], [215, 120, 80], [215, 195, 170], [255, 255, 255], [190, 180, 160], [110, 110, 105]];
  const W = 1728, scale = N / W;
  const png = new PNG({ width: W, height: W });
  for (let j = 0; j < W; j++) {
    for (let i = 0; i < W; i++) {
      const gx = Math.floor((i + 0.5) * scale), gz = Math.floor((j + 0.5) * scale);
      const c = colours[ground[gz * N + gx]];
      const h = heightAt(gx - HALF, gz - HALF), shade = 1 + Math.max(-0.35, Math.min(0.35, (heightAt(gx - HALF - 8, gz - HALF - 8) - h) * -0.04));
      png.data.set([Math.min(255, c[0] * shade), Math.min(255, c[1] * shade), Math.min(255, c[2] * shade), 255], (j * W + i) * 4);
    }
  }
  fs.writeFileSync(path.join(ROOT, 'data/preview.png'), PNG.sync.write(png));
}
console.log('完成');
