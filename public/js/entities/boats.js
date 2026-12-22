// 港口船舶：天星小轮、红帆帆船、渡轮、货轮、趸船、舢舨，以及飞鸟
import * as THREE from 'three';
import { QuadBuffer, VoxelGrid, hash2 } from '../world/voxel.js';
import { S } from '../geo.js';
import { makeGeometry } from '../world/world.js';
import { LAYER } from '../render/engine.js';
import { COMMON } from '../render/glsl.js';

// 船体：沿 x 轴，按轮廓函数堆体素
function hull(grid, s, len, beam, y0, y1, material, taper = 0.3) {
  for (let i = -Math.ceil(len / 2 / s); i <= len / 2 / s; i++) {
    const x = i * s, u = Math.abs(x) / (len / 2);
    if (u > 1) continue;
    const half = (beam / 2) * (u < 1 - taper ? 1 : Math.sqrt(Math.max(0, 1 - ((u - 1 + taper) / taper) ** 2)));
    for (let j = 0; j < (y1 - y0) / s; j++) {
      const shrink = y0 + j * s < 0.75 ? s : 0;
      for (let k = -Math.ceil(half / s); k < Math.ceil(half / s); k++) {
        if (Math.abs((k + 0.5) * s) > Math.max(s / 2, half - shrink)) continue;
        grid.set(i + Math.round(-grid.x0 / s), j + Math.round((y0 - grid.y0) / s), k + Math.round(-grid.z0 / s), material);
      }
    }
  }
}

function ferry() {
  const q = new QuadBuffer(2048);
  const g = new VoxelGrid(-18, -1, -6, 72, 24, 24, 0.5);
  hull(g, 0.5, 34, 9.5, -0.5, 1.5, 1);
  hull(g, 0.5, 34.5, 10, 1.5, 2, 3);
  g.mesh(q, [null, [0x1d5c42, S.PLAIN], [0, 0], [0x2a2a2a, S.PLAIN]], 0, 0);
  const box = (c, style, x0, y0, z0, x1, y1, z1) => q.mat(c, style).box(x0, y0, z0, x1, y1, z1);
  // 下层船舱
  box(0x2b6b4e, S.PLAIN, -12, 2, -4, 12, 3, 4);
  box(0xffe2a6, S.LAMP, -11.75, 3, -3.75, 11.75, 4.5, 3.75);
  for (let x = -12; x <= 12; x += 2) box(0xf1eedd, S.PLAIN, x - 0.2, 3, -4, x + 0.2, 4.75, 4);
  box(0xf1eedd, S.PLAIN, -14.5, 4.75, -4.5, 14.5, 5.25, 4.5);
  // 上层船舱（两端为露天甲板）
  box(0x2b6b4e, S.PLAIN, -7, 5.25, -3.25, 7, 6.25, 3.25);
  box(0xffe2a6, S.LAMP, -6.75, 6.25, -3, 6.75, 7.5, 3);
  for (let x = -7; x <= 7; x += 1.75) box(0xf1eedd, S.PLAIN, x - 0.15, 6.25, -3.25, x + 0.15, 7.75, 3.25);
  box(0xf1eedd, S.PLAIN, -8.5, 7.75, -4.5, 8.5, 8.25, 4.5);
  // 栏杆与长椅
  for (const z of [-4.5, 4.25]) {
    box(0xf4f2e8, S.PLAIN, -14.5, 6, z, 14.5, 6.25, z + 0.25);
    for (let x = -14.5; x <= 14.25; x += 1.5) box(0xf4f2e8, S.PLAIN, x, 5.25, z, x + 0.25, 6, z + 0.25);
  }
  for (const x of [-14.5, 14.25]) {
    box(0xf4f2e8, S.PLAIN, x, 6, -4.5, x + 0.25, 6.25, 4.5);
    for (let z = -4.5; z <= 4.25; z += 1.5) box(0xf4f2e8, S.PLAIN, x, 5.25, z, x + 0.25, 6, z + 0.25);
  }
  for (const x of [-9, 8.25]) for (const z of [-3, 1]) box(0x9a6a3a, S.DECK, x, 5.25, z, x + 0.75, 5.75, z + 2);
  // 支撑上层顶篷的立柱
  for (const x of [-8.25, 8]) for (const z of [-4.25, 4]) box(0xf1eedd, S.PLAIN, x, 5.25, z, x + 0.25, 7.75, z + 0.25);
  for (const x of [-5, 5]) {
    box(0xf1eedd, S.PLAIN, x - 1.5, 8.25, -2.25, x + 1.5, 10.25, 2.25);
    box(0x1c2a36, S.METAL, x - 1.75, 9, -2.5, x + 1.75, 9.75, 2.5);
  }
  box(0x1d5c42, S.PLAIN, -1.25, 8.25, -1.25, 1.25, 11.5, 1.25);
  box(0x1a1a1a, S.PLAIN, -1.5, 11.5, -1.5, 1.5, 12, 1.5);
  for (const x of [-7, 7]) box(0xd8d8d8, S.METAL, x - 0.125, 8.25, -0.125, x + 0.125, 13, 0.125);
  box(0xff2020, S.LAMP, -7.25, 13, -0.25, -6.75, 13.5, 0.25);
  box(0x30ff60, S.LAMP, 6.75, 13, -0.25, 7.25, 13.5, 0.25);
  return q.finish();
}

function junk() {
  const q = new QuadBuffer(2048);
  const g = new VoxelGrid(-15, -1, -5, 60, 24, 20, 0.5);
  hull(g, 0.5, 24, 6.5, -0.5, 2, 1, 0.45);
  g.mesh(q, [null, [0x5d2f1f, S.DECK]], 0, 0);
  const box = (c, style, x0, y0, z0, x1, y1, z1) => q.mat(c, style).box(x0, y0, z0, x1, y1, z1);
  box(0x7a4526, S.DECK, -12.5, 2, -2.75, -5, 4, 2.75);
  box(0x6a3a20, S.DECK, -12.75, 4, -3, -6, 4.5, 3);
  box(0x6a3a20, S.DECK, 8.5, 2, -1.75, 12, 3, 1.75);
  box(0xffcf80, S.LAMP, -11.5, 2.75, -2.8, -6, 3.25, 2.8);
  // 三面红帆（扇形竹肋）
  for (const [mx, h, w, y0] of [[-7, 13, 6, 5], [1, 18, 9, 3.5], [9, 12, 5.5, 3.5]]) {
    box(0x3a2416, S.DECK, mx - 0.2, 2, -0.2, mx + 0.2, y0 + h + 1, 0.2);
    for (let k = 0; k < h; k += 0.75) {
      const t = k / h;
      const front = mx + w * 0.35 * (1 - t * t * 0.7), back = mx - w * (0.65 - 0.25 * Math.max(0, t - 0.7) * 3);
      box(0xc2301f, S.PLAIN, back, y0 + k, -0.3, front, y0 + k + 0.75, -0.05);
      if (Math.round(k / 0.75) % 3 === 0) box(0x7a1a12, S.PLAIN, back - 0.2, y0 + k, -0.45, front + 0.2, y0 + k + 0.2, 0.1);
    }
    box(0xff3a2a, S.LAMP, mx - 0.3, y0 + h + 1, -0.3, mx + 0.3, y0 + h + 1.6, 0.3);
  }
  return q.finish();
}

function highSpeed() {
  const q = new QuadBuffer(1024);
  const box = (c, style, x0, y0, z0, x1, y1, z1) => q.mat(c, style).box(x0, y0, z0, x1, y1, z1);
  for (const z of [-4.5, 2]) box(0xb9262d, S.PLAIN, -19, -0.5, z, 17, 1.5, z + 2.5);
  box(0xeef1f3, S.PLAIN, -19, 1.5, -5, 14, 3, 5);
  box(0x22384c, S.METAL, -17, 3, -4.75, 13, 4.5, 4.75);
  box(0xeef1f3, S.PLAIN, -18, 4.5, -4.75, 10, 5.25, 4.75);
  box(0x22384c, S.METAL, -6, 5.25, -3, 8, 6.5, 3);
  box(0xeef1f3, S.PLAIN, -8, 6.5, -3.25, 7, 7, 3.25);
  box(0xd8d8d8, S.METAL, -1.1, 7, -0.1, -0.9, 11, 0.1);
  box(0xffffff, S.LAMP, -1.25, 11, -0.25, -0.75, 11.5, 0.25);
  return q.finish();
}

function cargo() {
  const q = new QuadBuffer(2048);
  const g = new VoxelGrid(-64, -2, -12, 128, 16, 24, 1);
  hull(g, 1, 120, 20, -1, 1, 1, 0.22);
  hull(g, 1, 120, 20, 1, 6, 2, 0.22);
  g.mesh(q, [null, [0x8b2a22, S.PLAIN], [0x23303f, S.PLAIN]], 0, 0);
  const box = (c, style, x0, y0, z0, x1, y1, z1) => q.mat(c, style).box(x0, y0, z0, x1, y1, z1);
  const colours = [0xb8432f, 0x2f6c9c, 0x3f8a57, 0xd08a2c, 0x9aa0a6, 0x7d3b6b, 0xc9c5ba];
  for (let i = 0; i < 11; i++) {
    for (let k = 0; k < 6; k++) {
      const n = 1 + Math.floor(hash2(i, k, 4) * 4);
      for (let j = 0; j < n; j++) box(colours[Math.floor(hash2(i * 7 + j, k, 9) * 7)], S.PLAIN, -34 + i * 7.5, 6 + j * 2.75, -9 + k * 3, -34 + i * 7.5 + 7, 6 + j * 2.75 + 2.6, -9 + k * 3 + 2.8);
    }
  }
  box(0xe8e6df, S.PLAIN, -52, 6, -8, -40, 22, 8);
  for (let y = 9; y < 20; y += 3.5) box(0xffe2a6, S.LAMP, -52.1, y, -7, -39.9, y + 1, 7);
  box(0x1c2a36, S.METAL, -53, 22, -10, -41, 24, 10);
  box(0xb8432f, S.PLAIN, -50, 24, -2.5, -44, 30, 2.5);
  box(0xff2020, S.LAMP, -47.5, 30, -0.5, -46.5, 31, 0.5);
  box(0xd8d8d8, S.METAL, 50, 6, -0.25, 50.5, 18, 0.25);
  box(0xffffff, S.LAMP, 49.75, 18, -0.5, 50.75, 19, 0.5);
  return q.finish();
}

function barge() {
  const q = new QuadBuffer(512);
  const box = (c, style, x0, y0, z0, x1, y1, z1) => q.mat(c, style).box(x0, y0, z0, x1, y1, z1);
  box(0x55504a, S.PLAIN, -16, -0.5, -6, 16, 2, 6);
  box(0x8a7a5a, S.PLAIN, -10, 2, -4, 7, 3.5, 4);
  box(0xc9a227, S.METAL, 10, 2, -2, 14, 6, 2);
  for (let k = 0; k < 14; k++) box(0xc9a227, S.METAL, 11 - k * 1.3, 6 + k * 1.1, -0.5, 12 - k * 1.3, 7.2 + k * 1.1, 0.5);
  box(0x333333, S.PLAIN, -6.2, 8, -0.1, -6, 20, 0.1);
  box(0xff2020, S.LAMP, -6.6, 20, -0.4, -5.6, 21, 0.4);
  return q.finish();
}

function sampan() {
  const q = new QuadBuffer(256);
  const box = (c, style, x0, y0, z0, x1, y1, z1) => q.mat(c, style).box(x0, y0, z0, x1, y1, z1);
  box(0x6b4a30, S.DECK, -4, -0.25, -1.5, 4, 0.75, 1.5);
  box(0x6b4a30, S.DECK, 4, 0.25, -0.75, 5, 1, 0.75);
  box(0x2e5f8a, S.PLAIN, -2.5, 2, -1.6, 1.5, 2.5, 1.6);
  for (const x of [-2.4, 1.2]) box(0x444444, S.PLAIN, x, 0.75, -1.4, x + 0.2, 2, -1.2);
  box(0xffcf80, S.LAMP, -0.6, 1.4, -0.2, -0.2, 1.8, 0.2);
  return q.finish();
}

const wakeMaterial = (shared) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: { ...shared, uSpeed: { value: 1 } },
  transparent: true,
  depthWrite: false,
  vertexShader: /* glsl */ `
    out vec2 vUv;
    out vec3 vWorld;
    void main() {
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    layout(location = 0) out vec4 outColor;
    in vec2 vUv;
    in vec3 vWorld;
    uniform float uSpeed;
    ${COMMON}
    void main() {
      float back = vUv.x;            // 0 船尾 → 1 远端
      float side = abs(vUv.y - 0.5) * 2.0;
      float spread = 0.18 + back * 0.82;
      float arm = exp(-pow((side - spread * 0.85) * 9.0 / (0.4 + back), 2.0));
      float core = exp(-pow(side / (0.16 + back * 0.2), 2.0)) * (1.0 - smoothstep(0.0, 0.7, back));
      float n = vnoise(vWorld.xz * 0.55 + uTime * 1.6) * vnoise(vWorld.xz * 1.7 - uTime * 2.1);
      float a = (arm * 0.55 + core) * pow(1.0 - back, 1.3) * smoothstep(0.08, 0.45, n + core * 0.25) * uSpeed;
      vec3 col = (uAmbient + uSunColor * 0.35) * 0.75 + vec3(0.02);
      outColor = vec4(applyFog(col, vWorld), clamp(a, 0.0, 0.85));
    }
  `,
});

// [名称, 航线点, 速度, 类型]
export const ROUTES = {
  star: { name: '天星小轮 · 尖沙咀 ⇄ 中环', pts: [[34, 90], [-60, 190], [-420, 640], [-588, 882]] },
  wanchai: { name: '天星小轮 · 尖沙咀 ⇄ 湾仔', pts: [[118, 112], [330, 330], [760, 900], [870, 1140]] },
};
const EXTRA = [
  { type: 'junk', loop: true, speed: 4.2, pts: [[-1500, 420], [-700, 460], [150, 380], [900, 520], [1650, 520], [2300, 250], [1500, 250], [500, 260], [-600, 330], [-1500, 380]], at: [0.08] },
  { type: 'junk', loop: true, speed: 3.6, pts: [[-2200, -200], [-1200, 60], [-200, 560], [500, 640], [1200, 800], [200, 760], [-900, 340], [-2000, 0]], at: [0.55] },
  { type: 'highSpeed', loop: false, speed: 15, pts: [[-1560, 420], [-1900, 100], [-2600, -250], [-3450, -500]], at: [0.3] },
  { type: 'highSpeed', loop: false, speed: 13, pts: [[-230, -600], [-700, -250], [-1800, -120], [-3450, 100]], at: [0.7] },
  { type: 'cargo', loop: false, speed: 4.5, pts: [[-3420, -900], [-2000, -450], [-900, 300], [300, 520], [1800, 700], [2700, 300], [3420, 500]], at: [0.12, 0.72] },
  { type: 'ferry', loop: false, speed: 6, pts: [[3300, -40], [2900, -350], [2450, -720]], at: [0.4] },
  { type: 'ferry', loop: false, speed: 6, pts: [[-700, 800], [-1500, 650], [-2500, 800], [-3420, 1000]], at: [0.2] },
  { type: 'barge', loop: false, speed: 1.6, pts: [[-2900, -900], [-1800, -700], [-1250, -300]], at: [0.3, 0.8] },
  { type: 'barge', loop: false, speed: 1.4, pts: [[2900, -900], [2350, -300], [2500, 300]], at: [0.5] },
  { type: 'sampan', loop: true, speed: 2.2, pts: [[1500, 850], [1900, 780], [2100, 900], [1650, 980]], at: [0.1, 0.45, 0.75] },
  { type: 'sampan', loop: true, speed: 1.8, pts: [[2300, -650], [2600, -500], [2900, -700], [2500, -900]], at: [0.2, 0.6] },
  { type: 'sampan', loop: true, speed: 2, pts: [[-1400, 250], [-1000, 300], [-1100, 520], [-1500, 500]], at: [0.3] },
];

function path(pts, loop) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), loop, 'centripetal');
  curve.arcLengthDivisions = 400;
  return { curve, len: curve.getLength() };
}

export class Boats {
  constructor(scene, material, shared) {
    const geo = { ferry: makeGeometry(ferry()), junk: makeGeometry(junk()), highSpeed: makeGeometry(highSpeed()), cargo: makeGeometry(cargo()), barge: makeGeometry(barge()), sampan: makeGeometry(sampan()) };
    const size = { ferry: [34, 10], junk: [24, 7], highSpeed: [37, 10], cargo: [120, 20], barge: [32, 12], sampan: [9, 3] };
    const wakeGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
    wakeGeo.rotateX(-Math.PI / 2);
    this.boats = [];
    const tmp = new THREE.Vector3();
    const add = (type, p, speed, opts) => {
      const group = new THREE.Group();
      const hullMesh = new THREE.Mesh(geo[type], material);
      group.add(hullMesh);
      scene.add(group);
      const wake = new THREE.Mesh(wakeGeo, wakeMaterial(shared));
      wake.layers.set(LAYER.MAIN);
      wake.renderOrder = 2;
      wake.frustumCulled = false;
      scene.add(wake);
      const b = { type, group, wake, speed, path: p, len: size[type][0], beam: size[type][1], x: 0, z: 0, heading: 0, v: 0, wait: 0, dir: 1, d: 0, ...opts };
      this.boats.push(b);
      return b;
    };
    this.ferries = {};
    for (const [id, r] of Object.entries(ROUTES)) {
      const p = path(r.pts, false);
      this.ferries[id] = add('ferry', p, 6.5, { route: id, name: r.name, scheduled: true, d: 0, wait: id === 'star' ? 25 : 10 });
      add('ferry', p, 6.5, { scheduled: true, d: p.len, dir: -1, wait: id === 'star' ? 8 : 30 });
    }
    for (const e of EXTRA) {
      const p = path(e.pts, e.loop);
      for (const at of e.at) add(e.type, p, e.speed, { loop: e.loop, d: at * p.len });
    }
    this.tmp = tmp;
  }

  update(dt, time, wind) {
    const tan = new THREE.Vector3();
    for (const b of this.boats) {
      const L = b.path.len;
      if (b.wait > 0) {
        b.wait -= dt;
        b.v = 0;
      } else {
        let target = b.speed;
        if (!b.loop) {
          // 离岸匀加速、靠岸匀减速
          const remain = b.dir > 0 ? L - b.d : b.d, gone = L - remain;
          if (b.scheduled) target = Math.min(target, 1.6 + Math.sqrt(1.2 * gone), 1 + Math.sqrt(0.8 * remain));
        }
        b.v += (target - b.v) * Math.min(1, dt * 1.2);
        b.d += b.dir * b.v * dt;
        if (b.loop) b.d = (b.d + L) % L;
        else if (b.d >= L || b.d <= 0) {
          b.d = Math.max(0, Math.min(L, b.d));
          b.dir *= -1;
          b.wait = b.scheduled ? 28 : 6;
          b.v = 0;
        }
      }
      const u = b.d / L;
      b.path.curve.getPointAt(Math.max(0, Math.min(1, u)), this.tmp);
      b.path.curve.getTangentAt(Math.max(0, Math.min(1, u)), tan);
      // 天星小轮首尾对称，返程不掉头
      const flip = b.type === 'ferry' && b.scheduled ? 1 : b.dir;
      const goal = Math.atan2(tan.z * flip, tan.x * flip);
      let diff = goal - b.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      b.heading += b.fresh ? diff * Math.min(1, dt * 0.8) : diff;
      b.fresh = true;
      b.x = this.tmp.x;
      b.z = this.tmp.z;
      const k = 20 / b.len;
      b.bob = Math.sin(time * 1.3 + b.x * 0.05) * 0.16 * wind * k;
      b.roll = Math.sin(time * 1.05 + b.z * 0.07) * 0.018 * wind * k;
      b.group.position.set(b.x, b.bob, b.z);
      b.group.rotation.set(b.roll, -b.heading, Math.sin(time * 0.9 + b.x * 0.03) * 0.008 * wind * k, 'YXZ');
      // 尾迹
      const speed = Math.abs(b.v);
      const wl = Math.max(1, b.len * 0.5 + speed * 14), ww = b.beam * 3.4;
      const mx = Math.cos(b.heading) * (b.dir * flip), mz = Math.sin(b.heading) * (b.dir * flip);
      b.wake.visible = speed > 0.6;
      b.wake.scale.set(wl, 1, ww);
      b.wake.position.set(b.x - mx * (b.len * 0.45 + wl / 2), 0.12, b.z - mz * (b.len * 0.45 + wl / 2));
      b.wake.rotation.y = Math.atan2(mz, -mx);
      b.wake.material.uniforms.uSpeed.value = Math.min(1, speed / 6);
    }
  }
}

// 黑鸢与海鸥
export class Birds {
  constructor(scene, material) {
    const make = (colour) => {
      const q = new QuadBuffer(32);
      q.mat(colour, S.PLAIN).box(-0.6, -0.15, -0.2, 0.6, 0.15, 0.2);
      q.box(0.6, -0.1, -0.12, 0.9, 0.12, 0.12);
      return q.finish();
    };
    const wing = (colour, side) => {
      const q = new QuadBuffer(16);
      q.mat(colour, S.PLAIN).box(-0.3, -0.05, side > 0 ? 0 : -1.1, 0.35, 0.05, side > 0 ? 1.1 : 0);
      q.box(-0.4, -0.05, side > 0 ? 1.1 : -1.7, 0.1, 0.05, side > 0 ? 1.7 : -1.1);
      return q.finish();
    };
    const gulls = [make(0xeef0f0), wing(0xc9ced4, 1), wing(0xc9ced4, -1)].map(makeGeometry);
    const kites = [make(0x4a3526), wing(0x3c2b20, 1), wing(0x3c2b20, -1)].map(makeGeometry);
    this.birds = [];
    const flocks = [
      { geo: gulls, n: 14, c: [60, 16, 160], r: 90, scale: 0.55, speed: 0.34 },
      { geo: gulls, n: 10, c: [-600, 14, 900], r: 110, scale: 0.55, speed: 0.3 },
      { geo: gulls, n: 8, c: [700, 18, 260], r: 140, scale: 0.55, speed: 0.26 },
      { geo: kites, n: 5, c: [-1600, 440, 2150], r: 190, scale: 0.6, speed: 0.1 },
      { geo: kites, n: 4, c: [-600, 300, 1800], r: 240, scale: 0.6, speed: 0.08 },
    ];
    for (const f of flocks) {
      for (let i = 0; i < f.n; i++) {
        const g = new THREE.Group();
        const body = new THREE.Mesh(f.geo[0], material);
        const l = new THREE.Mesh(f.geo[1], material), r = new THREE.Mesh(f.geo[2], material);
        for (const m of [body, l, r]) m.layers.set(LAYER.MAIN);
        g.add(body, l, r);
        g.scale.setScalar(f.scale);
        scene.add(g);
        this.birds.push({ g, l, r, f, phase: Math.random() * 6.28, radius: f.r * (0.4 + Math.random() * 0.8), h: f.c[1] + Math.random() * f.r * 0.12, w: f.speed * (0.8 + Math.random() * 0.5), dir: Math.random() < 0.3 ? -1 : 1 });
      }
    }
  }

  update(time, camera, visible) {
    for (const b of this.birds) {
      const a = b.phase + time * b.w * b.dir;
      const x = b.f.c[0] + Math.cos(a) * b.radius, z = b.f.c[2] + Math.sin(a) * b.radius * 0.7;
      const d2 = (x - camera.position.x) ** 2 + (z - camera.position.z) ** 2;
      b.g.visible = visible && d2 < 900 ** 2;
      b.g.position.set(x, b.h + Math.sin(a * 3 + b.phase) * 2.5, z);
      b.g.rotation.y = -Math.atan2(Math.cos(a) * 0.7 * b.dir, -Math.sin(a) * b.dir);
      const soar = b.f.speed < 0.15;
      const flap = soar ? 0.12 + Math.sin(time * 0.8 + b.phase) * 0.06 : Math.sin(time * 9 + b.phase * 5) * 0.65;
      b.l.rotation.x = -flap;
      b.r.rotation.x = flap;
    }
  }
}
