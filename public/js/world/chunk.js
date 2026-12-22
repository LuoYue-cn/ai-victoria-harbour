// 区块生成：地形、建筑、高架、植被与街道设施
import { HALF, CHUNK, NCHUNK, HSTEP, HN, G, S } from '../geo.js';
import { QuadBuffer, meshSpans, hash2 } from './voxel.js';

const N = HALF * 2;

export const GROUND_COLOUR = [
  0x000000, 0x9c988f, 0x3b3e44, 0xd9d9d3, 0xd5ac39, 0xa9a193, 0x5d8c46, 0x3a6632,
  0x597641, 0x8d877d, 0xd8c694, 0x3f8f6a, 0xa8543f, 0x3db0d4, 0x2f6470, 0x8f9a86,
  0xa48561, 0x6b6866, 0x5a534d, 0xb2a58b, 0x8c8880, 0xb8ab97, 0xe4e4de, 0xaea394, 0x7b766e,
];

export const MARKETS = new Set(['廟街', '通菜街']);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const chunkIndex = (x) => clamp(Math.floor((x + HALF) / CHUNK), 0, NCHUNK - 1);

export function pointInRings(x, z, rings) {
  let inside = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const zi = r[i + 1], zj = r[j + 1];
      if (zi > z !== zj > z && x < ((r[j] - r[i]) * (z - zi)) / (zj - zi) + r[i]) inside = !inside;
    }
  }
  return inside;
}

// 多边形各边 → 立面坐标框架
export function edgeFrames(rings) {
  const edges = [];
  let u = 0;
  rings.forEach((r, ri) => {
    let area = 0;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) area += (r[j] - r[i]) * (r[j + 1] + r[i + 1]);
    const outward = (area > 0 ? 1 : -1) * (ri === 0 ? 1 : -1);
    for (let i = 0; i < r.length; i += 2) {
      const k = (i + 2) % r.length;
      const dx = r[k] - r[i], dz = r[k + 1] - r[i + 1], len = Math.hypot(dx, dz);
      if (len < 0.3) continue;
      const tx = dx / len, tz = dz / len;
      // 外法线方向随环的绕向翻转
      const nx = tz * outward, nz = -tx * outward;
      edges.push({ ox: r[i], oz: r[i + 1], tx, tz, len, u0: u % 2000, a: Math.atan2(nz, nx), nx, nz });
      u += len;
    }
  });
  return edges;
}

export function nearestEdge(edges) {
  return (mx, mz) => {
    let best = 1e18, out = null;
    for (const e of edges) {
      const dx = mx - e.ox, dz = mz - e.oz;
      const t = clamp(dx * e.tx + dz * e.tz, 0, e.len);
      const d = (dx - e.tx * t) ** 2 + (dz - e.tz * t) ** 2;
      if (d < best) { best = d; out = e; }
    }
    return out;
  };
}

export class CityBuilder {
  constructor({ ground, height, city }) {
    this.ground = ground;
    this.height = height;
    const cells = () => Array.from({ length: NCHUNK * NCHUNK }, () => []);
    this.owned = cells();
    this.overlap = cells();
    this.buildings = city.buildings.map((b, id) => {
      const [style, h, min, colour, seed, base, ...rings] = b;
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      const r = rings[0];
      for (let i = 0; i < r.length; i += 2) {
        x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]);
        z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]);
      }
      const o = { id, style, h, min, colour, seed, base, rings, x0, z0, x1, z1 };
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (Math.abs(mx) < HALF && Math.abs(mz) < HALF) this.owned[chunkIndex(mz) * NCHUNK + chunkIndex(mx)].push(o);
      for (let j = chunkIndex(z0); j <= chunkIndex(z1); j++) for (let i = chunkIndex(x0); i <= chunkIndex(x1); i++) this.overlap[j * NCHUNK + i].push(o);
      return o;
    });

    this.segments = cells();
    for (const [w, layer, car, covered, p] of city.bridges) {
      let run = 0;
      for (let i = 0; i + 3 < p.length; i += 3) {
        const s = { w, layer, car, covered, ax: p[i], az: p[i + 1], ay: p[i + 2], bx: p[i + 3], bz: p[i + 4], by: p[i + 5], run };
        const len = Math.hypot(s.bx - s.ax, s.bz - s.az);
        s.len = len;
        run += len;
        const r = w / 2 + 2;
        if (Math.max(Math.abs(s.ax), Math.abs(s.az)) > HALF) continue;
        for (let j = chunkIndex(Math.min(s.az, s.bz) - r); j <= chunkIndex(Math.max(s.az, s.bz) + r); j++) {
          for (let k = chunkIndex(Math.min(s.ax, s.bx) - r); k <= chunkIndex(Math.max(s.ax, s.bx) + r); k++) this.segments[j * NCHUNK + k].push(s);
        }
      }
    }

    // 露天市集：庙街夜市与通菜街（女人街）两侧摊档
    this.stalls = cells();
    this.market = []; // 街心线采样点 [x, z, 朝向]
    for (const [name, , , , , bridge, p] of city.roads) {
      if (bridge || !MARKETS.has(name)) continue;
      let acc = 1;
      for (let i = 0; i + 5 < p.length; i += 3) {
        const ax = p[i], az = p[i + 1], dx = p[i + 3] - ax, dz = p[i + 4] - az, len = Math.hypot(dx, dz);
        for (; acc < len; acc += 3.6) {
          for (const side of [-1, 1]) {
            const x = ax + (dx / len) * acc - (dz / len) * 2.6 * side, z = az + (dz / len) * acc + (dx / len) * 2.6 * side;
            if (this.typeAt(x, z) === G.FOOTPRINT || Math.abs(x) >= HALF || Math.abs(z) >= HALF) continue;
            this.stalls[chunkIndex(z) * NCHUNK + chunkIndex(x)].push([x, z, Math.atan2(dz, dx), side]);
          }
          this.market.push([ax + (dx / len) * acc, az + (dz / len) * acc, Math.atan2(dz, dx)]);
        }
        acc -= len;
      }
    }

    this.lamps = cells();
    for (const l of city.lamps) this.lamps[chunkIndex(l[1]) * NCHUNK + chunkIndex(l[0])].push(l);
  }

  heightAt(x, z) {
    const fx = clamp((x + HALF) / HSTEP, 0, HN - 1.001), fz = clamp((z + HALF) / HSTEP, 0, HN - 1.001);
    const i = fx | 0, j = fz | 0, ax = fx - i, az = fz - j, k = j * HN + i, h = this.height;
    return ((h[k] * (1 - ax) + h[k + 1] * ax) * (1 - az) + (h[k + HN] * (1 - ax) + h[k + HN + 1] * ax) * az) / 4;
  }

  typeAt(x, z) {
    const i = Math.floor(x + HALF), j = Math.floor(z + HALF);
    return i < 0 || j < 0 || i >= N || j >= N ? G.WATER : this.ground[j * N + i];
  }

  // 地表体素顶面高度（按体素尺寸取整）
  groundTop(x, z, s, t) {
    if (t === G.PIER) return 3;
    if (t === G.ROCK) return s > 2 ? 4 : 3;
    const step = s === 1 ? 0.5 : s;
    return Math.max(s > 2 ? 4 : 3, Math.round(this.heightAt(x, z) / step) * step);
  }

  build(cx, cz, lod) {
    const s = [1, 2, 4][lod];
    const q = new QuadBuffer(lod === 0 ? 65536 : 16384);
    const x0 = -HALF + cx * CHUNK, z0 = -HALF + cz * CHUNK;
    const ci = cz * NCHUNK + cx;
    this.terrain(q, x0, z0, s);
    // 从高到低放置，重叠轮廓中被完全包住的格子不再重复生成（避免共面闪烁）
    const claimed = new Map();
    for (const b of [...this.owned[ci]].sort((a, b) => b.base + b.h - (a.base + a.h))) this.building(q, b, lod, claimed);
    this.decks(q, ci, x0, z0, s, lod);
    const signs = [];
    if (lod === 0) {
      this.vegetation(q, x0, z0);
      this.street(q, ci, x0, z0);
      this.markets(q, ci);
      for (const b of this.owned[ci]) this.facadeDetail(q, b, signs);
    } else if (lod === 1) {
      this.parkTrees(q, x0, z0);
    }
    const out = { mesh: q.finish() };
    if (lod === 0) {
      out.signs = new Float32Array(signs);
      out.collision = this.collision(ci, x0, z0);
    }
    return out;
  }

  terrain(q, x0, z0, s) {
    const n = CHUNK / s + 2;
    const top = new Float32Array(n * n), bot = new Float32Array(n * n), mat = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = x0 + (i - 0.5) * s, z = z0 + (j - 0.5) * s, k = j * n + i;
        let t = this.typeAt(x, z);
        if (s > 1 && (t === G.LINE_W || t === G.LINE_Y || t === G.ZEBRA || t === G.TRAM)) t = G.ROAD;
        if (t === G.WATER) continue;
        let h = this.groundTop(x, z, s, t);
        if (s > 1 && (t === G.FOREST || t === G.SCRUB)) {
          const c = s === 2 ? 4 : 8;
          const r = hash2(Math.floor(x / c), Math.floor(z / c), 7);
          h += Math.round(((t === G.FOREST ? 2 + r * 6 : r * 2.4)) / 2) * 2;
        }
        top[k] = h;
        bot[k] = -3;
        mat[k] = t;
      }
    }
    q.frame = null;
    meshSpans(q, {
      w: n, d: n, x0: x0 - s, z0: z0 - s, s, top, bot, mat, margin: 1, skirt: 6,
      paint: (b, m) => b.mat(GROUND_COLOUR[m], 32 + m),
    });
  }

  building(q, b, lod, claimed) {
    const s = [1, 2, 4][lod];
    const { style, h, min, colour, seed, base } = b;
    if (lod === 2 && ((b.x1 - b.x0) * (b.z1 - b.z0) < 80 || h < 6)) return;
    const gx0 = Math.floor(b.x0 / s) * s, gz0 = Math.floor(b.z0 / s) * s;
    const w = Math.max(1, Math.ceil((b.x1 - gx0) / s)) + 2, d = Math.max(1, Math.ceil((b.z1 - gz0) / s)) + 2;
    if (w * d > 400000) return;
    const inside = new Uint8Array(w * d);
    let count = 0;
    for (let j = 1; j < d - 1; j++) {
      for (let i = 1; i < w - 1; i++) {
        if (pointInRings(gx0 + (i - 0.5) * s, gz0 + (j - 0.5) * s, b.rings)) { inside[j * w + i] = 1; count++; }
      }
    }
    if (!count) return;

    const q0 = Math.floor(base / s) * s;
    const lo = min > 3 ? q0 + Math.round(min / s) * s : q0 - 2;
    const hi = q0 + Math.max(s, Math.round(h / s) * s);
    const top = new Float32Array(w * d), bot = new Float32Array(w * d), mat = new Uint8Array(w * d);
    const roofKind = hash2(b.id, 3);
    const crown = h > 55 && roofKind < 0.45 ? Math.round(clamp(h * 0.05, 3, 14) / s) * s : 0;
    const depth = new Uint8Array(w * d); // 距轮廓边缘的格数（0 = 边缘）
    for (let j = 1; j < d - 1; j++) {
      for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        if (!inside[k]) continue;
        const edge = !inside[k - 1] || !inside[k + 1] || !inside[k - w] || !inside[k + w];
        depth[k] = edge ? 0 : 1;
      }
    }
    const ix = Math.round(gx0 / s), iz = Math.round(gz0 / s);
    for (let j = 1; j < d - 1; j++) {
      for (let i = 1; i < w - 1; i++) {
        const k = j * w + i;
        if (!inside[k]) continue;
        const near = depth[k] === 0 || !depth[k - 1] || !depth[k + 1] || !depth[k - w] || !depth[k + w];
        let t = hi;
        if (crown && near && s < 4) t = hi - crown;
        else if (lod === 0 && depth[k] === 0 && h > 7) t = hi + 1; // 女儿墙
        if (t <= lo) t = hi;
        const key = (ix + i + 20000) * 40000 + iz + j;
        const other = claimed.get(key);
        if (other && other[0] <= lo && other[1] >= hi) continue;
        claimed.set(key, other ? [Math.min(other[0], lo), Math.max(other[1], hi)] : [lo, hi]);
        top[k] = t;
        bot[k] = lo;
      }
    }
    q.frame = nearestEdge(edgeFrames(b.rings));
    const paint = (qb) => qb.mat(colour, style, seed, q0, hi - q0);
    meshSpans(q, { w, d, x0: gx0 - s, z0: gz0 - s, s, top, bot, mat, paint, bottomFaces: min > 3 });
    q.frame = null;

    // 屋顶机房、水箱、天线
    if (lod < 2 && h > 9 && count * s * s > 90) {
      const items = Math.min(5, 1 + Math.floor((count * s * s) / 320));
      let placed = 0;
      for (let t = 0; t < 30 && placed < items; t++) {
        const i = 1 + Math.floor(hash2(b.id, t, 1) * (w - 2)), j = 1 + Math.floor(hash2(b.id, t, 2) * (d - 2));
        const k = j * w + i;
        const cell = Math.ceil(2 / s);
        if (!inside[k] || i + cell >= w || j + cell >= d || !inside[k + cell] || !inside[k + cell * w] || !inside[k - 1] || !inside[k - w]) continue;
        const r = hash2(b.id, t, 3);
        const sx = 2 + Math.round(r * 2), sy = 1 + Math.round(hash2(b.id, t, 4) * 3);
        const x = gx0 + (i - 1) * s, z = gz0 + (j - 1) * s, y = top[k];
        q.mat(r < 0.3 ? 0x8f9499 : r < 0.6 ? 0xb9b3a8 : r < 0.8 ? 0x6f767c : colour, S.PLAIN, seed, q0, hi - q0);
        q.box(x, y, z, x + sx, y + sy, z + sx, 63 ^ 8);
        placed++;
      }
      if (h > 90 && roofKind > 0.6) {
        const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2;
        if (pointInRings(mx, mz, b.rings)) {
          q.mat(0x9aa0a6, S.METAL, seed, q0, hi - q0);
          const ah = 8 + Math.round(hash2(b.id, 9) * 18);
          q.box(mx - 0.5, hi, mz - 0.5, mx + 0.5, hi + ah, mz + 0.5);
          q.mat(0xff3020, S.LAMP);
          q.box(mx - 0.5, hi + ah, mz - 0.5, mx + 0.5, hi + ah + 1, mz + 0.5);
        }
      }
    }
  }

  // 高架道路与行人天桥
  rasterDecks(ci, x0, z0, s) {
    const n = CHUNK / s + 2;
    const layers = new Map();
    for (const g of this.segments[ci]) {
      let l = layers.get(g.layer);
      if (!l) layers.set(g.layer, (l = { top: new Float32Array(n * n), bot: new Float32Array(n * n), mat: new Uint8Array(n * n), edge: new Float32Array(n * n).fill(-1e9) }));
      const r = Math.max(g.w / 2, s * 0.75);
      const dx = g.bx - g.ax, dz = g.bz - g.az, len2 = g.len * g.len || 1e-6;
      const i0 = Math.max(0, Math.floor((Math.min(g.ax, g.bx) - r - x0) / s) + 1), i1 = Math.min(n - 1, Math.floor((Math.max(g.ax, g.bx) + r - x0) / s) + 1);
      const j0 = Math.max(0, Math.floor((Math.min(g.az, g.bz) - r - z0) / s) + 1), j1 = Math.min(n - 1, Math.floor((Math.max(g.az, g.bz) + r - z0) / s) + 1);
      for (let j = j0; j <= j1; j++) {
        const z = z0 + (j - 0.5) * s;
        for (let i = i0; i <= i1; i++) {
          const x = x0 + (i - 0.5) * s;
          const t = clamp(((x - g.ax) * dx + (z - g.az) * dz) / len2, 0, 1);
          const dist = Math.hypot(x - g.ax - dx * t, z - g.az - dz * t);
          if (dist > r) continue;
          const k = j * n + i;
          const y = Math.round((g.ay + (g.by - g.ay) * t) / s) * s;
          const inner = r - dist; // 越大越靠中线
          if (inner < l.edge[k]) continue;
          l.edge[k] = inner;
          l.top[k] = y;
          l.bot[k] = y - Math.max(1, s / 2);
          let m = g.car ? 1 : 2;
          if (g.car && s === 1) {
            if (dist < 0.5 && g.w >= 7) m = 3;
            else if (Math.abs(dist - (g.w / 2 - 0.8)) < 0.45) m = 4;
          }
          l.mat[k] = m;
        }
      }
    }
    return { n, layers };
  }

  decks(q, ci, x0, z0, s, lod) {
    if (!this.segments[ci].length) return;
    const { n, layers } = this.rasterDecks(ci, x0, z0, s);
    const colours = [0, [0x3b3e44, 32 + G.ROAD], [0xb6ab98, 32 + G.PLAZA], [0xd5ac39, 32 + G.LINE_Y], [0xd9d9d3, 32 + G.LINE_W], [0xb8b5ad, S.PLAIN]];
    q.frame = null;
    for (const l of layers.values()) {
      const side = lod === 0 ? 5 : 0;
      meshSpans(q, {
        w: n, d: n, x0: x0 - s, z0: z0 - s, s, top: l.top, bot: l.bot, mat: l.mat, margin: 1, bottomFaces: true,
        paint: (b, m) => b.mat(colours[m][0], colours[m][1]),
      });
      // 护栏
      if (side) {
        q.mat(0xc3c0b8, S.PLAIN);
        for (let j = 1; j < n - 1; j++) {
          for (let i = 1; i < n - 1; i++) {
            const k = j * n + i;
            if (!l.top[k]) continue;
            const x = x0 + (i - 1) * s, z = z0 + (j - 1) * s, y = l.top[k];
            if (!l.top[k - 1]) q.box(x, y - 0.5, z, x + 0.25, y + 1, z + 1);
            if (!l.top[k + 1]) q.box(x + 0.75, y - 0.5, z, x + 1, y + 1, z + 1);
            if (!l.top[k - n]) q.box(x, y - 0.5, z, x + 1, y + 1, z + 0.25);
            if (!l.top[k + n]) q.box(x, y - 0.5, z + 0.75, x + 1, y + 1, z + 1);
          }
        }
      }
    }
    // 桥墩与天桥雨棚
    if (lod > 1) return;
    for (const g of this.segments[ci]) {
      const every = g.car ? 30 : 18;
      const k = Math.ceil(g.run / every) * every - g.run;
      if (k < g.len) {
        const t = k / g.len, x = g.ax + (g.bx - g.ax) * t, z = g.az + (g.bz - g.az) * t, y = g.ay + (g.by - g.ay) * t;
        if (x >= x0 && x < x0 + CHUNK && z >= z0 && z < z0 + CHUNK) {
          const type = this.typeAt(x, z);
          const base = type === G.WATER ? -3 : this.groundTop(x, z, 1, type);
          const r = g.car ? Math.min(1.5, g.w / 8) : 0.5;
          if (y - base > 3 && type !== G.ROAD && type !== G.FOOTPRINT) {
            q.mat(0xaaa79f, S.PLAIN);
            q.box(Math.round(x) - r, base, Math.round(z) - r, Math.round(x) + r, y - 1, Math.round(z) + r, 63 ^ 12);
          }
        }
      }
      if (!g.car && g.covered) {
        const mx = (g.ax + g.bx) / 2, mz = (g.az + g.bz) / 2, y = (g.ay + g.by) / 2;
        if (mx >= x0 && mx < x0 + CHUNK && mz >= z0 && mz < z0 + CHUNK && y - this.heightAt(mx, mz) > 3.5) {
          const ang = Math.atan2(g.bz - g.az, g.bx - g.ax);
          q.mat(0xdfe4e6, S.METAL);
          q.obox(mx, mz, ang, g.len / 2 + 0.2, g.w / 2 + 0.3, Math.round(y) + 3.25, Math.round(y) + 3.75);
          if (lod === 0) {
            q.mat(0x8b9196, S.METAL);
            const nx = -Math.sin(ang) * (g.w / 2), nz = Math.cos(ang) * (g.w / 2);
            for (const side of [-1, 1]) q.obox(g.ax + nx * side, g.az + nz * side, ang, 0.125, 0.125, Math.round(y), Math.round(y) + 3.25);
          }
        }
      }
    }
  }

  // ---------------------------------------------------------------- 植被
  tree(q, x, y, z, r, kind) {
    if ((x - 215) ** 2 + (z - 58) ** 2 < 46 ** 2 || (x - 690) ** 2 + (z - 1085) ** 2 < 30 ** 2) return;
    const green = [0x3f7a35, 0x4d8a3a, 0x356b33, 0x5b9440, 0x2f6238][Math.floor(r * 5)];
    if (kind === 'palm') {
      const h = 6 + Math.round(r * 4);
      q.mat(0x8a6f52, S.PLAIN);
      q.box(x - 0.25, y, z - 0.25, x + 0.25, y + h, z + 0.25, 63 ^ 8);
      q.mat(green, S.FOLIAGE);
      q.box(x - 0.75, y + h, z - 0.75, x + 0.75, y + h + 0.75, z + 0.75);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = (v, w) => Math.min(x + v, x + w), b = (v, w) => Math.max(x + v, x + w);
        const c = (v, w) => Math.min(z + v, z + w), d = (v, w) => Math.max(z + v, z + w);
        q.box(a(dx * 0.75 - 0.5 * !dx, dx * 2.5 + 0.5 * !dx), y + h + 0.25, c(dz * 0.75 - 0.5 * !dz, dz * 2.5 + 0.5 * !dz), b(dx * 0.75 - 0.5 * !dx, dx * 2.5 + 0.5 * !dx), y + h + 0.75, d(dz * 0.75 - 0.5 * !dz, dz * 2.5 + 0.5 * !dz));
        q.box(x + dx * 3 - 0.5, y + h - 0.75, z + dz * 3 - 0.5, x + dx * 3 + 0.5, y + h + 0.25, z + dz * 3 + 0.5);
      }
      return;
    }
    const th = 2 + Math.round(r * 3), R = 1.5 + Math.round(hash2(x * 4, z * 4, 2) * 2) * 0.5;
    q.mat(0x6b5138, S.PLAIN);
    q.box(x - 0.25, y, z - 0.25, x + 0.25, y + th, z + 0.25, 63 ^ 12);
    q.mat(green, S.FOLIAGE);
    q.box(x - R, y + th, z - R, x + R, y + th + R * 1.25, z + R);
    q.box(x - R - 1, y + th + 0.5, z - R * 0.5, x + R + 1, y + th + R * 0.75, z + R * 0.5);
    q.box(x - R * 0.5, y + th + 0.5, z - R - 1, x + R * 0.5, y + th + R * 0.75, z + R + 1);
    q.box(x - R * 0.5, y + th + R * 1.25, z - R * 0.5, x + R * 0.5, y + th + R * 1.75, z + R * 0.5, 63 ^ 8);
  }

  vegetation(q, x0, z0) {
    const grid = (step, seed, fn) => {
      for (let j = Math.floor(z0 / step); j * step < z0 + CHUNK; j++) {
        for (let i = Math.floor(x0 / step); i * step < x0 + CHUNK; i++) {
          const x = Math.round((i + 0.15 + hash2(i, j, seed) * 0.7) * step * 4) / 4;
          const z = Math.round((j + 0.15 + hash2(i, j, seed + 1) * 0.7) * step * 4) / 4;
          if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK) continue;
          fn(x, z, this.typeAt(x, z), hash2(i, j, seed + 2), hash2(i, j, seed + 3));
        }
      }
    };
    grid(5.5, 11, (x, z, t, r, p) => {
      if (t === G.FOREST) this.tree(q, x, this.groundTop(x, z, 1, t), z, r, 'tree');
      else if (t === G.SCRUB && p < 0.25) {
        const y = this.groundTop(x, z, 1, t);
        q.mat(0x5a7a3c, S.FOLIAGE);
        q.box(x - 1, y, z - 1, x + 1, y + 1 + r, z + 1, 63 ^ 8);
      } else if (t === G.GRASS) {
        if (p < 0.34) this.tree(q, x, this.groundTop(x, z, 1, t), z, r, p < 0.06 ? 'palm' : 'tree');
        else if (p > 0.86) {
          const y = this.groundTop(x, z, 1, t);
          q.mat(r < 0.5 ? 0x4f8c39 : r < 0.75 ? 0xc9567a : 0xe0a33a, S.FOLIAGE);
          q.box(x - 0.5, y, z - 0.5, x + 0.5, y + 0.75, z + 0.5, 63 ^ 8);
        }
      }
    });
    // 行道树与海滨棕榈
    grid(11, 31, (x, z, t, r, p) => {
      if (t === G.PROMENADE && p < 0.5) this.tree(q, x, this.groundTop(x, z, 1, t), z, r, p < 0.34 ? 'palm' : 'tree');
      else if (t === G.SIDEWALK && p < 0.2) this.tree(q, x, this.groundTop(x, z, 1, t), z, r, 'tree');
    });
  }

  parkTrees(q, x0, z0) {
    for (let j = Math.floor(z0 / 11); j * 11 < z0 + CHUNK; j++) {
      for (let i = Math.floor(x0 / 11); i * 11 < x0 + CHUNK; i++) {
        const x = Math.round(i * 11 + 2 + hash2(i, j, 41) * 7), z = Math.round(j * 11 + 2 + hash2(i, j, 42) * 7);
        if (x < x0 || x >= x0 + CHUNK || z < z0 || z >= z0 + CHUNK) continue;
        const t = this.typeAt(x, z), r = hash2(i, j, 43);
        if (!(t === G.GRASS && r < 0.75) && !(t === G.PROMENADE && r < 0.3)) continue;
        const y = this.groundTop(x, z, 2, t);
        q.mat([0x3f7a35, 0x4d8a3a, 0x356b33][Math.floor(hash2(i, j, 44) * 3)], S.FOLIAGE);
        q.box(x - 2, y + 2, z - 2, x + 2, y + 5, z + 2, 63 ^ 8);
      }
    }
  }

  // ---------------------------------------------------------------- 街道设施
  street(q, ci, x0, z0) {
    for (const [x, z, y0, dir] of this.lamps[ci]) {
      const y = Math.round(y0 * 2) / 2;
      const dx = Math.cos(dir), dz = Math.sin(dir);
      q.mat(0x454b52, S.METAL);
      q.box(x - 0.125, y - 0.5, z - 0.125, x + 0.125, y + 7.5, z + 0.125, 63 ^ 8);
      q.obox(x + dx * 0.7, z + dz * 0.7, dir, 0.75, 0.125, y + 7.25, y + 7.5);
      q.mat(0xffd9a0, S.LAMP);
      q.obox(x + dx * 1.5, z + dz * 1.5, dir, 0.45, 0.25, y + 7, y + 7.25);
    }
    // 海滨栏杆
    for (let j = 0; j < CHUNK; j++) {
      for (let i = 0; i < CHUNK; i++) {
        const x = x0 + i + 0.5, z = z0 + j + 0.5;
        const t = this.typeAt(x, z);
        if (t === G.WATER) continue;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (this.typeAt(x + dx, z + dz) !== G.WATER) continue;
          const y = this.groundTop(x, z, 1, t);
          const ex = x + dx * 0.375, ez = z + dz * 0.375;
          const hx = dx ? 0.125 : 0.5, hz = dz ? 0.125 : 0.5;
          q.mat(0xd7dade, S.METAL);
          q.box(ex - hx, y + 1, ez - hz, ex + hx, y + 1.25, ez + hz);
          if ((i + j) % 2 === 0) q.box(ex - 0.125, y, ez - 0.125, ex + 0.125, y + 1, ez + 0.125, 63 ^ 12);
          // 长椅与护舷
          const r = hash2(x, z, 77);
          if (t === G.PROMENADE && r < 0.05) {
            const bx = x - dx * 2.5, bz = z - dz * 2.5;
            if (this.typeAt(bx, bz) !== G.WATER) {
              q.mat(0x8a5f3c, S.DECK);
              q.box(bx - (dx ? 0.25 : 1), y + 0.25, bz - (dz ? 0.25 : 1), bx + (dx ? 0.25 : 1), y + 0.5, bz + (dz ? 0.25 : 1));
              q.box(bx - (dx ? 0.25 : 1) - dx * 0.25, y + 0.5, bz - (dz ? 0.25 : 1) - dz * 0.25, bx + (dx ? 0 : 1), y + 1.25, bz + (dz ? 0 : 1));
            }
          }
          if (r > 0.93) {
            q.mat(0x24262a, S.PLAIN);
            q.box(x + dx * 0.625 - 0.25, 0.25, z + dz * 0.625 - 0.25, x + dx * 0.625 + 0.25, 2, z + dz * 0.625 + 0.25);
          }
        }
      }
    }
    // 工地塔吊与围板
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 4; i++) {
        const x = Math.round(x0 + i * 96 + 48 + (hash2(x0 + i, z0 + j, 5) - 0.5) * 60);
        const z = Math.round(z0 + j * 96 + 48 + (hash2(x0 + i, z0 + j, 6) - 0.5) * 60);
        if (this.typeAt(x, z) !== G.SITE || this.typeAt(x + 6, z) !== G.SITE) continue;
        const y = this.groundTop(x, z, 1, G.SITE), h = 36 + Math.round(hash2(x, z, 8) * 40);
        const ang = hash2(x, z, 9) * 6.28;
        q.mat(0xe0a526, S.METAL);
        q.box(x - 1, y, z - 1, x + 1, y + h, z + 1, 63 ^ 8);
        q.obox(x + Math.cos(ang) * 14, z + Math.sin(ang) * 14, ang, 26, 0.5, y + h, y + h + 1);
        q.mat(0x7a7f86, S.PLAIN);
        q.obox(x - Math.cos(ang) * 10, z - Math.sin(ang) * 10, ang, 2, 1.5, y + h - 1.5, y + h);
        q.mat(0xff3020, S.LAMP);
        q.box(x - 0.5, y + h + 1, z - 0.5, x + 0.5, y + h + 2, z + 0.5);
      }
    }
  }

  markets(q, ci) {
    const tarps = [0xb3262b, 0x1f5c9e, 0x2a7d55, 0xc9401f, 0x24408a];
    const goods = [0xe8c24a, 0xd9554a, 0x4aa3c9, 0xe9e4d8, 0x8a5ab0, 0x5fae62, 0xf08a3a];
    for (const [x, z, ang, side] of this.stalls[ci]) {
      const y = this.groundTop(x, z, 1, this.typeAt(x, z));
      const c = Math.cos(ang), s = Math.sin(ang);
      const at = (u, v) => [x + u * c - v * s, z + u * s + v * c];
      const r = hash2(x * 4, z * 4, 61);
      q.mat(0x5a4636, S.DECK);
      q.obox(x, z, ang, 1.5, 0.5, y, y + 0.9);
      for (let k = 0; k < 8; k++) {
        const h = 0.12 + hash2(x + k, z, 62) * 0.35;
        q.mat(goods[Math.floor(hash2(x, z + k, 63) * goods.length)], S.PLAIN);
        q.obox(...at(-1.3 + k * 0.37, 0), ang, 0.15, 0.36, y + 0.9, y + 0.9 + h);
      }
      q.mat(0x6d7278, S.METAL);
      for (const u of [-1.55, 1.55]) for (const v of [-0.8, 0.8]) q.obox(...at(u, v), ang, 0.05, 0.05, y, y + 2.5);
      q.mat(tarps[Math.floor(r * tarps.length)], S.PLAIN);
      q.obox(x, z, ang, 1.75, 1.05, y + 2.5, y + 2.68);
      q.obox(x, z, ang, 1.75, 0.55, y + 2.68, y + 2.86);
      q.mat(0xffc56a, S.LAMP);
      for (const u of [-0.8, 0.8]) q.obox(...at(u, -side * 0.5), ang, 0.09, 0.09, y + 2.2, y + 2.38);
      // 挂货与红灯笼
      for (let k = 0; k < 4; k++) {
        q.mat(goods[Math.floor(hash2(x - k, z, 64) * goods.length)], S.PLAIN);
        q.obox(...at(-1.2 + k * 0.8, side * 0.8), ang, 0.26, 0.04, y + 1.45 + hash2(x, z - k, 65) * 0.3, y + 2.4);
      }
      if (r > 0.6) {
        q.mat(0xff3b22, S.LAMP);
        q.obox(...at(1.55, -side * 1.05), ang, 0.2, 0.2, y + 2.0, y + 2.42);
      }
    }
  }

  // 近景立面细节：雨篷、空调机、阳台与招牌
  facadeDetail(q, b, signs) {
    const { style, h, min, seed } = b;
    if (min > 3 || h < 6) return;
    const q0 = Math.floor(b.base);
    const shops = style === S.RESIDENTIAL || style === S.COMMERCIAL || style === S.PODIUM || style === S.LOWRISE || style === S.HOTEL;
    const units = style === S.RESIDENTIAL || style === S.LOWRISE || style === S.COMMERCIAL;
    if (!shops && !units) return;
    let n = 0;
    for (const e of edgeFrames(b.rings)) {
      if (e.len < 4) continue;
      // 体素墙面是阶梯状的，向外偏一点避免细节陷进墙里
      const off = Math.abs(e.tx) < 0.12 || Math.abs(e.tz) < 0.12 ? 0.5 : 0.9;
      const at = (u, out) => [e.ox + e.tx * u + e.nx * (off + out), e.oz + e.tz * u + e.nz * (off + out)];
      const [px, pz] = at(e.len / 2, 7);
      const front = this.typeAt(px, pz);
      const street = front === G.ROAD || front === G.SIDEWALK || front === G.LINE_W || front === G.LINE_Y || front === G.ZEBRA || front === G.TRAM;
      const ang = Math.atan2(e.tz, e.tx);
      if (street && shops) {
        for (let u = 3; u < e.len - 2; u += 5.5) {
          const r = hash2(b.id, n++, 21);
          const [sx, sz] = at(u, 0);
          const y = this.groundTop(...at(u, 1.5), 1, G.PAVE);
          if (r < 0.55) {
            q.mat([0xb33a32, 0x2f6e5c, 0xd9a33b, 0x2d5c8f, 0xdedad0, 0x8a3d6a][Math.floor(r * 60) % 6], S.PLAIN);
            const [ax, az] = at(u, 0.5);
            q.obox(ax, az, ang, 2.25, 0.75, y + 3.25, y + 3.5);
          }
          const r2 = hash2(b.id, n++, 22);
          if (r2 < 0.42 && h > 10) {
            const vertical = hash2(b.id, n, 23) < 0.6;
            const reach = 1 + hash2(b.id, n, 24) * 2;
            const [ax, az] = at(u + 1, vertical ? reach : reach + 0.4);
            const sh = vertical ? 4.5 : 1.6, sw = vertical ? 1.3 : 3.4;
            const sy = y + 4.5 + hash2(b.id, n, 25) * 4;
            // 招牌垂直于墙面伸向街道
            signs.push(ax, sy + sh / 2, az, -Math.atan2(e.nz, e.nx), sw, sh, vertical ? Math.floor(hash2(b.id, n, 26) * 32) : 32 + Math.floor(hash2(b.id, n, 26) * 32), sx, sz);
            const [bx, bz] = at(u + 1, (reach + 0.4) / 2);
            q.mat(0x3a3f45, S.METAL);
            q.obox(bx, bz, ang + Math.PI / 2, (reach + 0.4) / 2 + 0.2, 0.125, sy + sh, sy + sh + 0.25);
          }
        }
      }
      if (units) {
        const maxY = Math.min(h - 3, 42);
        for (let u = 1.5; u < e.len - 1.5; u += 3.2) {
          for (let fy = 5; fy < maxY; fy += 3) {
            const r = hash2(b.id + fy, Math.round(u * 3), 27);
            if (r > 0.13) continue;
            const [ax, az] = at(u, 0.25);
            q.mat(r < 0.1 ? 0xd9dcd8 : 0x9aa4a8, S.PLAIN);
            q.obox(ax, az, ang, 0.45, 0.3, q0 + fy, q0 + fy + 0.55);
          }
        }
        if (style === S.RESIDENTIAL && hash2(b.id, seed, 28) < 0.4) {
          q.mat(0xcfc8ba, S.PLAIN);
          for (let fy = 6; fy < maxY; fy += 3) {
            const [ax, az] = at(e.len / 2, 0.4);
            q.obox(ax, az, ang, Math.min(2.5, e.len / 4), 0.5, q0 + fy - 0.25, q0 + fy);
          }
        }
      }
    }
  }

  // 第一人称碰撞：每格地面高度 + 建筑区间 + 高架区间（单位 0.25 m）
  collision(ci, x0, z0) {
    const n = CHUNK;
    const floor = new Int16Array(n * n), lo = new Int16Array(n * n), hi = new Int16Array(n * n), dlo = new Int16Array(n * n), dhi = new Int16Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = x0 + i + 0.5, z = z0 + j + 0.5, t = this.typeAt(x, z);
        floor[j * n + i] = t === G.WATER ? -32000 : this.groundTop(x, z, 1, t) * 4;
      }
    }
    for (const b of this.overlap[ci]) {
      const i0 = Math.max(0, Math.floor(b.x0 - x0)), i1 = Math.min(n - 1, Math.ceil(b.x1 - x0));
      const j0 = Math.max(0, Math.floor(b.z0 - z0)), j1 = Math.min(n - 1, Math.ceil(b.z1 - z0));
      const q0 = Math.floor(b.base);
      const a = (b.min > 3 ? q0 + b.min : q0 - 2) * 4, c = (q0 + b.h) * 4;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          if (!pointInRings(x0 + i + 0.5, z0 + j + 0.5, b.rings)) continue;
          const k = j * n + i;
          if (!hi[k]) { lo[k] = a; hi[k] = c; }
          else { lo[k] = Math.min(lo[k], a); hi[k] = Math.max(hi[k], c); }
        }
      }
    }
    for (const [x, z, ang] of this.stalls[ci]) {
      for (const u of [-1, 0, 1]) {
        const px = x + Math.cos(ang) * u, pz = z + Math.sin(ang) * u;
        const i = Math.floor(px - x0), j = Math.floor(pz - z0);
        if (i < 0 || j < 0 || i >= n || j >= n || hi[j * n + i]) continue;
        const y = this.groundTop(px, pz, 1, this.typeAt(px, pz));
        lo[j * n + i] = y * 4;
        hi[j * n + i] = (y + 1) * 4;
      }
    }
    const { n: m, layers } = this.rasterDecks(ci, x0, z0, 1);
    for (const l of [...layers.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1])) {
      for (let j = 1; j < m - 1; j++) {
        for (let i = 1; i < m - 1; i++) {
          const k = j * m + i, o = (j - 1) * n + i - 1;
          if (l.top[k] && !dhi[o]) { dlo[o] = l.bot[k] * 4; dhi[o] = l.top[k] * 4; }
        }
      }
    }
    return { floor, lo, hi, dlo, dhi };
  }
}
