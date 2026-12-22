// 近景行人：围绕观察者在人行道、广场与海滨生成
import * as THREE from 'three';
import { QuadBuffer } from '../world/voxel.js';
import { S, G } from '../geo.js';
import { makeGeometry } from '../world/world.js';
import { LAYER } from '../render/engine.js';

const WALKABLE = new Set([G.SIDEWALK, G.PROMENADE, G.PATH, G.PIER, G.PLAZA, G.PAVE, G.ZEBRA]);
const SHIRTS = [0x2b2f38, 0xf0efe9, 0x35527a, 0xa33a3a, 0x4d6b4a, 0xd9b23c, 0x7a5a8a, 0x1f1f22, 0x8fa7bd, 0xc96f3b];
const PAINT = 0xff00ff;

function part(build) {
  const q = new QuadBuffer(16);
  // 按 4 倍尺寸写入，顶点精度即为 1/16 米；实例矩阵再缩回
  const k = 4;
  build((c, x0, y0, z0, x1, y1, z1, style = S.PLAIN) => q.mat(c, style).box(x0 * k, y0 * k, z0 * k, x1 * k, y1 * k, z1 * k));
  return q.finish();
}

export class People {
  constructor(scene, material, world, count = 300) {
    this.world = world;
    this.count = count;
    const geos = {
      torso: part((b) => {
        b(PAINT, -0.15, 0.8, -0.25, 0.15, 1.45, 0.25);
        for (const s of [-1, 1]) {
          b(PAINT, -0.11, 1.05, Math.min(s * 0.25, s * 0.37), 0.11, 1.43, Math.max(s * 0.25, s * 0.37));
          b(0xd9a67e, -0.09, 0.78, Math.min(s * 0.26, s * 0.36), 0.09, 1.05, Math.max(s * 0.26, s * 0.36));
        }
      }),
      head: part((b) => { b(0xd9a67e, -0.15, 1.45, -0.17, 0.17, 1.76, 0.17); b(0x1d1714, -0.18, 1.66, -0.19, 0.15, 1.83, 0.19); b(0x1d1714, -0.18, 1.5, -0.19, -0.08, 1.7, 0.19); }),
      legA: part((b) => { b(0x2c3340, -0.14, 0.08, -0.24, 0.14, 0.82, -0.01); b(0x16171b, -0.14, 0, -0.24, 0.2, 0.1, -0.01); }),
      legB: part((b) => { b(0x2c3340, -0.14, 0.08, 0.01, 0.14, 0.82, 0.24); b(0x16171b, -0.14, 0, 0.01, 0.2, 0.1, 0.24); }),
    };
    this.meshes = {};
    for (const [k, g] of Object.entries(geos)) {
      const m = new THREE.InstancedMesh(makeGeometry(g), material, count);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
      m.frustumCulled = false;
      m.layers.set(LAYER.MAIN);
      m.count = 0;
      scene.add(m);
      this.meshes[k] = m;
    }
    const col = new THREE.Color();
    this.people = Array.from({ length: count }, (_, i) => {
      col.setHex(SHIRTS[i % SHIRTS.length], THREE.LinearSRGBColorSpace);
      this.meshes.torso.setColorAt(i, col);
      return { alive: false, x: 0, y: 0, z: 0, a: 0, speed: 0.7 + Math.random() * 0.8, phase: Math.random() * 6.28, turn: 0 };
    });
    this.matrix = new THREE.Matrix4();
    this.shrink = new THREE.Vector3(0.25, 0.25, 0.25);
    this.leg = new THREE.Matrix4();
    this.rot = new THREE.Matrix4();
  }

  // 夜市行人沿街心往返
  spawnInMarket(p, cx, cz, minR) {
    const [mx, mz, ang] = this.near[(Math.random() * this.near.length) | 0];
    const off = (Math.random() - 0.5) * 2.4;
    const x = mx - Math.sin(ang) * off, z = mz + Math.cos(ang) * off;
    if ((x - cx) ** 2 + (z - cz) ** 2 < minR * minR) return;
    p.x = x; p.z = z;
    p.y = this.world.floorAt(x, z);
    p.a = ang + (Math.random() < 0.5 ? Math.PI : 0);
    p.travel = Math.random() * 8;
    p.lane = p.alive = true;
  }

  trySpawn(p, cx, cz, minR, maxR) {
    const a = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR);
    const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const t = this.world.typeAt(x, z);
    if (!WALKABLE.has(t) || (t === G.PAVE && Math.random() < 0.7) || (t === G.PROMENADE && Math.random() < 0.72)) return;
    p.x = x; p.z = z;
    p.y = this.world.floorAt(x, z);
    if (p.y > 500) return;
    p.a = Math.floor(Math.random() * 4) * (Math.PI / 2) + Math.random() * 0.5;
    p.lane = false;
    p.alive = true;
  }

  update(dt, time, camera) {
    const cp = camera.position;
    const active = cp.y < 260;
    const radius = 190;
    let n = 0;
    const m = this.matrix;
    if (!this.nearAt || (cp.x - this.nearAt[0]) ** 2 + (cp.z - this.nearAt[1]) ** 2 > 900) {
      this.nearAt = [cp.x, cp.z];
      this.near = this.world.builder.market.filter(([x, z]) => (x - cp.x) ** 2 + (z - cp.z) ** 2 < 120 ** 2);
    }
    for (let i = 0; i < this.count; i++) {
      const p = this.people[i];
      if (!active) { p.alive = false; continue; }
      if (p.alive && (p.x - cp.x) ** 2 + (p.z - cp.z) ** 2 > (radius + 40) ** 2) p.alive = false;
      if (!p.alive) {
        if (i % 3 === 0 && this.near.length) this.spawnInMarket(p, cp.x, cp.z, 10);
        else this.trySpawn(p, cp.x, cp.z, 14, radius);
        if (!p.alive) continue;
      }
      // 与观察者保持距离
      const near = (p.x - cp.x) ** 2 + (p.z - cp.z) ** 2 < 32 && Math.abs(p.y + 1.6 - cp.y) < 3;
      if (near && p.lane) { if (Math.cos(p.a) * (cp.x - p.x) + Math.sin(p.a) * (cp.z - p.z) > 0) p.a += Math.PI; }
      else if (near) p.a = Math.atan2(p.z - cp.z, p.x - cp.x);
      const dx = Math.cos(p.a), dz = Math.sin(p.a);
      const nx = p.x + dx * p.speed * dt, nz = p.z + dz * p.speed * dt;
      const ahead = this.world.typeAt(nx + dx * 0.8, nz + dz * 0.8);
      if (p.lane) {
        p.x = nx; p.z = nz; p.y = this.world.floorAt(nx, nz);
        p.travel += p.speed * dt;
        if (p.travel > 14 || ahead === G.FOOTPRINT) { p.a += Math.PI; p.travel = -14; }
      } else {
        if (!WALKABLE.has(ahead) && ahead !== G.ROAD) p.a += Math.PI * (0.5 + Math.random());
        else { p.x = nx; p.z = nz; p.y = this.world.floorAt(nx, nz); }
        if (Math.random() < dt * 0.12) p.a += (Math.random() - 0.5) * 1.6;
      }

      m.makeRotationY(-p.a).scale(this.shrink);
      m.setPosition(p.x, p.y + Math.abs(Math.sin(time * p.speed * 4.4 + p.phase)) * 0.05, p.z);
      this.meshes.torso.setMatrixAt(n, m);
      this.meshes.head.setMatrixAt(n, m);
      const swing = Math.sin(time * p.speed * 4.4 + p.phase) * 0.24;
      for (const [name, s] of [['legA', swing], ['legB', -swing]]) {
        this.rot.makeRotationZ(s);
        this.leg.makeTranslation(0, 3.2, 0).multiply(this.rot).multiply(this.tmp || (this.tmp = new THREE.Matrix4().makeTranslation(0, -3.2, 0)));
        this.rot.multiplyMatrices(m, this.leg);
        this.meshes[name].setMatrixAt(n, this.rot);
      }
      n++;
    }
    for (const mesh of Object.values(this.meshes)) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
