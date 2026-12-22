// 车流：红色的士、双层巴士、叮叮车，左侧行驶
import * as THREE from 'three';
import { QuadBuffer, hash2 } from '../world/voxel.js';
import { S, HALF } from '../geo.js';
import { makeGeometry } from '../world/world.js';
import { LAYER } from '../render/engine.js';

const PAINT = 0xff00ff; // 由实例颜色替换

function model(build) {
  const q = new QuadBuffer(64);
  const part = (colour, style, x0, y0, z0, x1, y1, z1) => q.mat(colour, style).box(x0, y0, z0, x1, y1, z1);
  build(part);
  return q.finish();
}
const wheels = (p, xs, hw) => { for (const x of xs) for (const z of [-hw, hw - 0.25]) p(0x15161a, S.PLAIN, x - 0.5, 0, z, x + 0.5, 0.75, z + 0.25); };
const headTail = (p, len, hw, y) => {
  for (const z of [-hw + 0.25, hw - 0.75]) {
    p(0xfff1c4, S.LAMP, len / 2, y, z, len / 2 + 0.25, y + 0.25, z + 0.5);
    p(0xff1a10, S.LAMP, -len / 2 - 0.25, y, z, -len / 2, y + 0.25, z + 0.5);
  }
};

export const MODELS = {
  taxi: model((p) => {
    p(0xc21d22, S.PLAIN, -2.25, 0.5, -1, 2.25, 1.25, 1);
    p(0x1c2a36, S.METAL, -1.25, 1.25, -0.75, 0.75, 1.75, 0.75);
    p(0xd9dde0, S.METAL, -1.25, 1.75, -0.75, 0.75, 2, 0.75);
    p(0xffd96b, S.LAMP, -0.25, 2, -0.25, 0.25, 2.25, 0.25);
    wheels(p, [-1.5, 1.5], 1);
    headTail(p, 4.5, 1, 0.75);
  }),
  car: model((p) => {
    p(PAINT, S.METAL, -2.25, 0.5, -1, 2.25, 1.25, 1);
    p(0x1c2a36, S.METAL, -1.25, 1.25, -0.75, 0.75, 1.75, 0.75);
    p(PAINT, S.METAL, -1, 1.75, -0.75, 0.5, 2, 0.75);
    wheels(p, [-1.5, 1.5], 1);
    headTail(p, 4.5, 1, 0.75);
  }),
  bus: model((p) => {
    p(PAINT, S.PLAIN, -5.5, 0.5, -1.25, 5.5, 1.75, 1.25);
    p(0xdfe9ee, S.LAMP, -5.25, 1.75, -1.2, 5.25, 2.5, 1.2);
    p(PAINT, S.PLAIN, -5.5, 2.5, -1.25, 5.5, 3.25, 1.25);
    p(0xdfe9ee, S.LAMP, -5.25, 3.25, -1.2, 5.25, 4, 1.2);
    p(PAINT, S.PLAIN, -5.5, 4, -1.25, 5.5, 4.5, 1.25);
    for (let x = -4; x <= 4; x += 2) { p(PAINT, S.PLAIN, x - 0.125, 1.75, -1.25, x + 0.125, 2.5, 1.25); p(PAINT, S.PLAIN, x - 0.125, 3.25, -1.25, x + 0.125, 4, 1.25); }
    p(0xffb020, S.LAMP, 5.5, 2.75, -0.75, 5.75, 3.1, 0.75);
    wheels(p, [-3.75, 3.5], 1.25);
    headTail(p, 11, 1.25, 1);
  }),
  van: model((p) => {
    p(PAINT, S.PLAIN, -2.75, 0.5, -1, 2.75, 2.5, 1);
    p(0x1c2a36, S.METAL, 1.75, 1.5, -1.05, 2.8, 2.25, 1.05);
    wheels(p, [-1.75, 1.75], 1);
    headTail(p, 5.5, 1, 1);
  }),
  tram: model((p) => {
    p(PAINT, S.PLAIN, -4.25, 0.5, -1.1, 4.25, 1.75, 1.1);
    p(0xffe3ad, S.LAMP, -4, 1.75, -1.05, 4, 2.5, 1.05);
    p(PAINT, S.PLAIN, -4.25, 2.5, -1.1, 4.25, 3, 1.1);
    p(0xffe3ad, S.LAMP, -4, 3, -1.05, 4, 3.75, 1.05);
    p(PAINT, S.PLAIN, -4.25, 3.75, -1.1, 4.25, 4.25, 1.1);
    p(0x2b5b45, S.PLAIN, -3.75, 4.25, -0.9, 3.75, 4.5, 0.9);
    for (let x = -4; x <= 4; x += 1) { p(PAINT, S.PLAIN, x - 0.1, 1.75, -1.1, x + 0.1, 2.5, 1.1); p(PAINT, S.PLAIN, x - 0.1, 3, -1.1, x + 0.1, 3.75, 1.1); }
    p(0x333840, S.METAL, -0.1, 4.5, -0.1, 0.1, 6, 0.1);
    p(0x333840, S.METAL, -1.2, 6, -0.1, 1.2, 6.15, 0.1);
    wheels(p, [-2, 2], 1);
    headTail(p, 8.5, 1.1, 1);
  }),
};

const CAR_COLOURS = [0xf2f2f2, 0x15171a, 0x8d949c, 0x2a4d8f, 0xb9bec4, 0x4a5560, 0x7a1f26];
const BUS_COLOURS = [0xf2c531, 0xc9242b, 0x2f8f5b, 0xf29a21, 0x2d6fb8];
const TRAM_COLOURS = [0x1f5e46, 0x8b1f2a, 0xd9a32b, 0x23468c, 0x6a2d7a, 0x1b7f8a];

function track(flat, stride) {
  const n = flat.length / stride;
  const p = new Float32Array(n * 3), s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    p[i * 3] = flat[i * stride];
    p[i * 3 + 1] = flat[i * stride + 1];
    p[i * 3 + 2] = stride === 3 ? flat[i * stride + 2] : 4;
    if (i) s[i] = s[i - 1] + Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2]);
  }
  return { p, s, len: s[n - 1], n };
}

export class Traffic {
  constructor(scene, material, world, count) {
    this.world = world;
    this.density = 1;
    const roads = world.city.roads.filter((r) => r[4] >= 0).map((r) => {
      const t = track(r[6], 3);
      return Object.assign(t, { w: r[2], oneway: !!r[3], rank: r[4], bridge: !!r[5] });
    }).filter((t) => t.len > 25);
    // 端点邻接
    const key = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
    const ends = new Map();
    const add = (t, atStart) => {
      const i = atStart ? 0 : t.n - 1;
      const k = key(t.p[i * 3], t.p[i * 3 + 1]);
      (ends.get(k) || ends.set(k, []).get(k)).push({ t, dir: atStart ? 1 : -1 });
    };
    for (const t of roads) { add(t, true); if (!t.oneway) add(t, false); }
    this.next = (t, dir) => {
      const i = dir > 0 ? t.n - 1 : 0;
      const list = ends.get(key(t.p[i * 3], t.p[i * 3 + 1])) || [];
      const options = list.filter((o) => o.t !== t);
      return options.length ? options[Math.floor(Math.random() * options.length)] : null;
    };
    this.roads = roads;
    // 200 米网格索引，供近景车辆就近投放
    this.grid = new Map();
    for (const t of roads) {
      for (let i = 0; i < t.n; i += 1) {
        const k = Math.floor(t.p[i * 3] / 200) + ',' + Math.floor(t.p[i * 3 + 1] / 200);
        const list = this.grid.get(k) || this.grid.set(k, []).get(k);
        if (!list.length || list.at(-1)[0] !== t) list.push([t, t.s[i]]);
      }
    }
    let total = 0;
    this.cum = roads.map((t) => (total += t.len * (t.rank <= 2 ? 1.6 : 0.7) * (Math.hypot(t.p[0], t.p[1]) < 2600 ? 1.5 : 1)));
    this.total = total;
    this.trams = world.city.trams.map((f) => track(f, 2)).filter((t) => t.len > 120);

    this.cars = [];
    const kinds = ['taxi', 'car', 'bus', 'van'];
    for (let i = 0; i < count; i++) {
      const r = Math.random();
      const kind = r < 0.3 ? 'taxi' : r < 0.68 ? 'car' : r < 0.82 ? 'bus' : 'van';
      const c = { kind, speed: (kind === 'bus' ? 8 : 10) + Math.random() * 6, colour: kind === 'bus' ? BUS_COLOURS[(Math.random() * 5) | 0] : kind === 'van' ? 0xe9e9e6 : CAR_COLOURS[(Math.random() * 7) | 0], x: 0, y: 0, z: 0, a: 0 };
      this.spawn(c);
      c.local = i % 6 === 0;
      this.cars.push(c);
    }
    const tramTotal = this.trams.reduce((a, t) => a + t.len, 0);
    for (const t of this.trams) {
      const n = Math.round((t.len / tramTotal) * 90);
      for (let k = 0; k < n; k++) this.cars.push({ kind: 'tram', speed: 5.5, t, dir: 1, s: ((k + Math.random() * 0.5) / n) * t.len, seg: 0, colour: TRAM_COLOURS[(Math.random() * 6) | 0], x: 0, y: 0, z: 0, a: 0 });
    }

    this.meshes = {};
    const col = new THREE.Color();
    for (const name of [...kinds, 'tram']) {
      const n = this.cars.filter((c) => c.kind === name).length;
      const mesh = new THREE.InstancedMesh(makeGeometry(MODELS[name]), material, Math.max(1, n));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      let i = 0;
      for (const c of this.cars) if (c.kind === name) { c.index = i++; mesh.setColorAt(c.index, col.setHex(c.colour, THREE.LinearSRGBColorSpace)); }
      mesh.count = n;
      mesh.frustumCulled = false;
      mesh.layers.set(LAYER.MAIN);
      scene.add(mesh);
      this.meshes[name] = mesh;
    }
  }

  spawn(c) {
    let r = Math.random() * this.total, lo = 0, hi = this.cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.cum[m] < r) lo = m + 1; else hi = m; }
    c.t = this.roads[lo];
    c.dir = c.t.oneway || Math.random() < 0.5 ? 1 : -1;
    c.s = Math.random() * c.t.len;
    c.seg = 0;
  }

  spawnNear(c, x, z) {
    const i = Math.floor(x / 200) + Math.floor(Math.random() * 3) - 1, j = Math.floor(z / 200) + Math.floor(Math.random() * 3) - 1;
    const list = this.grid.get(i + ',' + j);
    if (!list) return;
    const [t, s] = list[Math.floor(Math.random() * list.length)];
    c.t = t;
    c.dir = t.oneway || Math.random() < 0.5 ? 1 : -1;
    c.s = Math.max(0, Math.min(t.len, s + (Math.random() - 0.5) * 120));
    c.seg = 0;
  }

  update(dt, camera) {
    const cp = camera.position;
    const low = cp.y < 140;
    const maxDist = Math.max(3200, cp.y * 4);
    const counts = {};
    for (const k in this.meshes) counts[k] = 0;
    for (let n = 0; n < this.cars.length; n++) {
      const c = this.cars[n];
      if (c.local) {
        const far = (c.x - cp.x) ** 2 + (c.z - cp.z) ** 2 > 550 ** 2;
        if (low && far) { this.spawnNear(c, cp.x, cp.z); c.gathered = true; }
        else if (!low && c.gathered) { this.spawn(c); c.gathered = false; }
      }
      c.s += c.dir * c.speed * dt;
      if (c.s > c.t.len || c.s < 0) {
        if (c.kind === 'tram') { c.dir *= -1; c.s = Math.max(0, Math.min(c.t.len, c.s)); }
        else {
          const over = c.s < 0 ? -c.s : c.s - c.t.len;
          const next = this.next(c.t, c.dir);
          if (next) { c.t = next.t; c.dir = next.dir; c.s = next.dir > 0 ? over : next.t.len - over; c.seg = 0; }
          else this.spawn(c);
        }
      }
      const t = c.t;
      let i = Math.min(c.seg, t.n - 2);
      while (i > 0 && t.s[i] > c.s) i--;
      while (i < t.n - 2 && t.s[i + 1] < c.s) i++;
      c.seg = i;
      const k = Math.max(0, Math.min(1, (c.s - t.s[i]) / (t.s[i + 1] - t.s[i] || 1)));
      const ax = t.p[i * 3], az = t.p[i * 3 + 1], ay = t.p[i * 3 + 2];
      let dx = t.p[i * 3 + 3] - ax, dz = t.p[i * 3 + 4] - az;
      const x = ax + dx * k, z = az + dz * k;
      const l = Math.hypot(dx, dz) || 1;
      dx = (dx / l) * c.dir; dz = (dz / l) * c.dir;
      // 靠左行驶
      let off = 0;
      if (c.kind === 'tram') off = 0.2;
      else if (!t.oneway) off = Math.min(t.w / 4, 3);
      else if (t.w > 8) off = ((n % 3) - 1) * Math.min(3.3, t.w / 3.4);
      c.x = x + dz * off;
      c.z = z - dx * off;
      c.y = t.bridge ? Math.round(ay + (t.p[i * 3 + 5] - ay) * k) : Math.max(3, Math.round(this.world.builder.heightAt(c.x, c.z) * 2) / 2);
      c.a = Math.atan2(dz, dx);

      if (Math.abs(c.x) > HALF || Math.abs(c.z) > HALF) continue;
      if ((c.x - cp.x) ** 2 + (c.z - cp.z) ** 2 > maxDist * maxDist) continue;
      if (c.kind !== 'tram' && this.density < 1 && hash2(n, 0, 3) > this.density) continue;
      const mesh = this.meshes[c.kind];
      const slot = counts[c.kind]++;
      const m = mesh.instanceMatrix.array, o = slot * 16;
      const cos = dx, sin = dz;
      m[o] = cos; m[o + 1] = 0; m[o + 2] = sin; m[o + 3] = 0;
      m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = -sin; m[o + 9] = 0; m[o + 10] = cos; m[o + 11] = 0;
      m[o + 12] = c.x; m[o + 13] = c.y; m[o + 14] = c.z; m[o + 15] = 1;
      if (mesh.userData.slots?.[slot] !== c.index) {
        (mesh.userData.slots ||= [])[slot] = c.index;
        const hex = c.colour;
        mesh.instanceColor.array.set([((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255], slot * 3);
        mesh.instanceColor.needsUpdate = true;
      }
    }
    for (const [name, mesh] of Object.entries(this.meshes)) {
      mesh.count = counts[name];
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
