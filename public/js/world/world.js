// 场景世界：区块流式加载、地标、远景山体、招牌、碰撞查询
import * as THREE from 'three';
import { HALF, CHUNK, NCHUNK, G, S, FAR_STEP, FAR_X0, FAR_Z0, FAR_W, FAR_H } from '../geo.js';
import { CityBuilder, GROUND_COLOUR } from './chunk.js';
import { QuadBuffer, meshSpans, hash2 } from './voxel.js';
import { buildLandmarks, buildWheel } from './landmarks.js';
import { LAYER } from '../render/engine.js';
import { SITE } from './sites.js';

const MAX_QUADS = 600000;
const sharedIndex = (() => {
  const a = new Uint32Array(MAX_QUADS * 6);
  for (let q = 0; q < MAX_QUADS; q++) {
    const v = q * 4, o = q * 6;
    a[o] = v; a[o + 1] = v + 1; a[o + 2] = v + 2; a[o + 3] = v; a[o + 4] = v + 2; a[o + 5] = v + 3;
  }
  return new THREE.BufferAttribute(a, 1);
})();

function releaseArray() { this.array = null; } // 上传显存后释放内存副本

export function makeGeometry(data) {
  const g = new THREE.BufferGeometry();
  for (const [name, array] of [['aPos', data.pos], ['aCol', data.col], ['aDat', data.dat]]) g.setAttribute(name, new THREE.BufferAttribute(array, 4).onUpload(releaseArray));
  g.setIndex(sharedIndex);
  g.setDrawRange(0, Math.min(data.n, MAX_QUADS) * 6);
  const b = data.box.map((v) => v * 0.25);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(b[0], b[1], b[2]), new THREE.Vector3(b[3], b[4], b[5]));
  g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
  return g;
}
export function disposeGeometry(g) {
  g.setIndex(null); // 共享索引缓冲不能随区块一起释放
  g.dispose();
}

// 下载走 boot.js 里的多源通道（线上优先镜像，本地直读）
export async function loadBin(name, onLoaded) {
  const bytes = await window.__net.fetchBytes(`data/${name}.bin`, onLoaded);
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

const shareable = (buf) => {
  if (!self.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') return buf;
  const s = new SharedArrayBuffer(buf.byteLength);
  new Uint8Array(s).set(new Uint8Array(buf));
  return s;
};

export class World {
  constructor(scene, material) {
    this.scene = scene;
    this.material = material;
    this.chunks = Array.from({ length: NCHUNK * NCHUNK }, (_, i) => ({ cx: i % NCHUNK, cz: (i / NCHUNK) | 0, lod: -1, want: 2, pending: -1, mesh: null, signs: null, collision: null }));
    this.landmarkSolid = new Map();
    this.workers = [];
    this.signFactory = null;
    this.stats = { quads: 0, pending: 0 };
  }

  async load(onProgress) {
    const total = 8.4e6;
    const got = {};
    const [ground, height, far, light, city] = await Promise.all(['ground', 'height', 'far', 'light', 'city'].map((n) => loadBin(n, (bytes) => {
      got[n] = bytes;
      const sum = Object.values(got).reduce((a, b) => a + b, 0);
      const via = window.__net.source;
      onProgress(Math.min(0.7, (sum / total) * 0.7), `载入地理数据 ${(sum / 1e6).toFixed(1)} MB${via ? ` · ${via}` : ''}`);
    })));
    this.groundBuf = shareable(ground);
    this.heightBuf = shareable(height);
    this.cityText = city;
    this.light = new Uint8Array(light);
    this.farData = new Int16Array(far);
    this.city = JSON.parse(new TextDecoder().decode(city));
    this.builder = new CityBuilder({ ground: new Uint8Array(this.groundBuf), height: new Int16Array(this.heightBuf), city: this.city });

    onProgress(0.73, '雕刻地标建筑');
    await new Promise((r) => setTimeout(r, 16));
    this.addLandmarks();
    onProgress(0.8, '堆叠远山');
    await new Promise((r) => setTimeout(r, 16));
    this.addFar();

    onProgress(0.84, '启动生成线程');
    // 经局域网 HTTP 访问时没有 SharedArrayBuffer，每个线程各持一份地表数据
    const limit = matchMedia('(pointer: coarse)').matches ? 2 : self.crossOriginIsolated ? 6 : 3;
    const n = Math.max(2, Math.min(limit, (navigator.hardwareConcurrency || 4) - 2));
    await Promise.all(Array.from({ length: n }, () => new Promise((resolve, reject) => {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.busy = false;
      w.onerror = (e) => reject(new Error('生成线程启动失败 ' + e.message));
      w.onmessage = (e) => {
        if (e.data.type === 'ready') { this.workers.push(w); resolve(); return; }
        w.busy = false;
        this.receive(e.data);
      };
      const copy = (b) => (typeof SharedArrayBuffer !== 'undefined' && b instanceof SharedArrayBuffer ? b : b.slice(0));
      w.postMessage({ type: 'init', ground: copy(this.groundBuf), height: copy(this.heightBuf), city: this.cityText.slice(0) });
    })));
  }

  lightTexture() {
    const side = Math.round(Math.sqrt(this.light.length / 4));
    const t = new THREE.DataTexture(this.light, side, side);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }

  // 距岸距离（米），超过 63 视为远离陆地
  shoreAt(x, z) {
    const side = HALF / 2;
    const i = Math.floor((x + HALF) / 4), j = Math.floor((z + HALF) / 4);
    return i < 0 || j < 0 || i >= side || j >= side ? 64 : this.light[(j * side + i) * 4 + 2] / 4;
  }

  addMesh(data, layer = LAYER.SOLID) {
    const mesh = new THREE.Mesh(makeGeometry(data), this.material);
    mesh.layers.set(layer);
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    return mesh;
  }

  addLandmarks() {
    this.landmarks = buildLandmarks(this.builder);
    for (const l of this.landmarks) {
      if (!l.mesh) continue;
      this.addSolid(l.mesh);
      l.object = this.addMesh(l.mesh);
    }
    const wheel = this.addMesh(buildWheel());
    wheel.matrixAutoUpdate = true;
    const y = this.landmarks.find((l) => l.id === 'wheel').y;
    wheel.position.set(SITE.wheel.x, y + 32, SITE.wheel.z);
    this.wheel = wheel;
  }

  // 由地标网格的竖直面推出碰撞体
  addSolid(mesh) {
    for (let q = 0; q < mesh.n; q++) {
      const o = q * 16;
      const p = (v, a) => mesh.pos[o + v * 4 + a] * 0.25;
      const ux = p(1, 0) - p(0, 0), uy = p(1, 1) - p(0, 1), uz = p(1, 2) - p(0, 2);
      const vx = p(3, 0) - p(0, 0), vy = p(3, 1) - p(0, 1), vz = p(3, 2) - p(0, 2);
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      if (Math.abs(ny) > 0.5) continue;
      let y0 = 1e9, y1 = -1e9;
      for (let v = 0; v < 4; v++) { y0 = Math.min(y0, p(v, 1)); y1 = Math.max(y1, p(v, 1)); }
      const len = Math.hypot(ux, uz);
      for (let t = 0.2; t < len; t += 0.5) {
        const x = p(0, 0) + (ux / len) * t - nx * 0.1, z = p(0, 2) + (uz / len) * t - nz * 0.1;
        const key = (Math.floor(x) + HALF) * 8192 + Math.floor(z) + HALF;
        let list = this.landmarkSolid.get(key);
        if (!list) this.landmarkSolid.set(key, (list = []));
        const hit = list.find((s) => y0 <= s[1] + 0.5 && y1 >= s[0] - 0.5);
        if (hit) { hit[0] = Math.min(hit[0], y0); hit[1] = Math.max(hit[1], y1); }
        else list.push([y0, y1]);
      }
    }
  }

  // 精细范围之外的体素山体与市镇剪影（以 1/4 坐标建模后整体放大）
  addFar() {
    const step = FAR_STEP / 4;
    const w = FAR_W + 2, d = FAR_H + 2;
    const top = new Float32Array(w * d), bot = new Float32Array(w * d), mat = new Uint8Array(w * d);
    const towers = [];
    const inner = (x, z) => x >= -HALF && x < HALF && z >= -HALF && z < HALF;
    for (let j = 0; j < FAR_H; j++) {
      for (let i = 0; i < FAR_W; i++) {
        const x = FAR_X0 + i * FAR_STEP, z = FAR_Z0 + j * FAR_STEP;
        if (inner(x + 32, z + 32)) continue;
        const h = this.farData[j * FAR_W + i];
        if (h <= 1) continue;
        const k = (j + 1) * w + i + 1;
        const stepH = h > 60 ? 16 : 8;
        const y = h < 28 ? 4 : Math.round((h + (hash2(i, j, 3) - 0.5) * 14) / stepH) * stepH;
        top[k] = y / 4;
        bot[k] = -1;
        mat[k] = h < 28 ? G.PAVE : h < 48 && hash2(i, j, 4) < 0.4 ? G.SCRUB : hash2(i >> 2, j >> 2, 5) < 0.2 ? G.SCRUB : G.FOREST;
        if (h < 40 && hash2(i, j, 6) < 0.55) towers.push([x, z, y, i, j]);
      }
    }
    const q = new QuadBuffer(65536);
    meshSpans(q, { w, d, x0: FAR_X0 / 4 - step, z0: FAR_Z0 / 4 - step, s: step, top, bot, mat, margin: 1, paint: (b, m) => b.mat(GROUND_COLOUR[m], 32 + m) });
    const colours = [0xbdb6aa, 0xaab1b4, 0xb3a394, 0x7d909f, 0xa29d93];
    for (const [x, z, y, i, j] of towers) {
      for (let k = 0; k < 2; k++) {
        const r = hash2(i, j, 20 + k);
        if (r > 0.7) continue;
        const bx = Math.round((x + 2 + k * 32 + hash2(i, j, 30 + k) * 8) / 4), bz = Math.round((z + 4 + hash2(i, j, 40 + k) * 30) / 4);
        const tall = hash2(i >> 2, j >> 2, 7);
        const h = 12 + r * 24 + (tall > 0.72 && r < 0.3 ? 50 + r * 120 : 0);
        const wide = h < 45 ? 3 : 0;
        q.mat(colours[Math.floor(hash2(i, j, 50 + k) * 5)], r < 0.12 ? S.GLASS : S.RESIDENTIAL, (i * 7 + j * 13 + k) & 255, y, h);
        q.box(bx, y / 4, bz, bx + 5 + wide, Math.round(y + h) / 4, bz + 5 + (k ? 0 : wide), 63 ^ 8);
      }
    }
    const mesh = this.addMesh(q.finish());
    mesh.scale.setScalar(4);
    mesh.updateMatrix();
  }

  // ------------------------------------------------------------ 区块调度
  update(camera, focus, q) {
    const p = camera.position;
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const box = new THREE.Box3();
    const queue = [];
    let pending = 0;
    for (const c of this.chunks) {
      const x0 = -HALF + c.cx * CHUNK, z0 = -HALF + c.cz * CHUNK;
      const dx = Math.max(x0 - p.x, 0, p.x - x0 - CHUNK), dz = Math.max(z0 - p.z, 0, p.z - z0 - CHUNK);
      const d = Math.hypot(dx, dz, Math.max(0, p.y - 160));
      const stay = (lod) => (c.lod >= 0 && c.lod <= lod ? 1.18 : 1);
      c.want = d < q.lod0 * stay(0) ? 0 : d < q.lod1 * stay(1) ? 1 : 2;
      if (c.lod === -1) c.want = 2; // 先铺满远景，再逐步细化
      if (c.lod !== c.want && c.pending === -1) {
        box.min.set(x0, -10, z0);
        box.max.set(x0 + CHUNK, 450, z0 + CHUNK);
        queue.push([c, d + (frustum.intersectsBox(box) ? 0 : 2500) + (c.lod === -1 ? -1e5 : c.want * 200)]);
      }
      if (c.lod !== c.want) pending++;
    }
    this.stats.pending = pending;
    if (!queue.length) return;
    queue.sort((a, b) => a[1] - b[1]);
    let n = 0;
    for (const w of this.workers) {
      if (w.busy || n >= queue.length) continue;
      const c = queue[n++][0];
      c.pending = c.want;
      w.busy = true;
      w.postMessage({ type: 'build', cx: c.cx, cz: c.cz, lod: c.want });
    }
  }

  receive(m) {
    const c = this.chunks[m.cz * NCHUNK + m.cx];
    c.pending = -1;
    if (c.mesh) {
      this.stats.quads -= c.quads;
      this.scene.remove(c.mesh);
      disposeGeometry(c.mesh.geometry);
      c.mesh = null;
    }
    if (c.signs) {
      this.scene.remove(c.signs);
      this.signFactory?.dispose(c.signs);
      c.signs = null;
    }
    c.collision = m.collision || null;
    c.lod = m.lod;
    c.quads = 0;
    if (m.mesh) {
      c.mesh = this.addMesh(m.mesh);
      c.quads = m.mesh.n;
      this.stats.quads += m.mesh.n;
    }
    if (m.signs?.length && this.signFactory) {
      c.signs = this.signFactory.create(m.signs);
      this.scene.add(c.signs);
    }
  }

  ready(x, z, radius, lod) {
    return this.chunks.every((c) => {
      const x0 = -HALF + c.cx * CHUNK, z0 = -HALF + c.cz * CHUNK;
      const d = Math.hypot(Math.max(x0 - x, 0, x - x0 - CHUNK), Math.max(z0 - z, 0, z - z0 - CHUNK));
      return d > radius || (c.lod >= 0 && c.lod <= lod);
    });
  }

  // ------------------------------------------------------------ 查询
  typeAt(x, z) { return this.builder.typeAt(x, z); }

  floorAt(x, z) {
    const t = this.builder.typeAt(x, z);
    return t === G.WATER ? -100 : this.builder.groundTop(x, z, 1, t);
  }

  // 返回某一米格内的实体区间列表
  solidsAt(x, z, out) {
    out.length = 0;
    const gx = Math.floor(x) + HALF, gz = Math.floor(z) + HALF;
    if (gx < 0 || gz < 0 || gx >= HALF * 2 || gz >= HALF * 2) return out;
    const c = this.chunks[((gz / CHUNK) | 0) * NCHUNK + ((gx / CHUNK) | 0)];
    const col = c.collision;
    if (col) {
      const k = (gz % CHUNK) * CHUNK + (gx % CHUNK);
      if (col.hi[k]) out.push(col.lo[k] / 4, col.hi[k] / 4);
      if (col.dhi[k]) out.push(col.dlo[k] / 4, col.dhi[k] / 4);
    }
    const list = this.landmarkSolid.get(gx * 8192 + gz);
    if (list) for (const s of list) out.push(s[0], s[1]);
    return out;
  }
}
