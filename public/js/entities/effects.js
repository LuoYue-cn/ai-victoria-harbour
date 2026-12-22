// 动态效果：降雨、探照灯、幻彩激光、烟花、航空障碍灯闪烁
import * as THREE from 'three';
import { COMMON } from '../render/glsl.js';
import { LAYER } from '../render/engine.js';
import { SITE } from '../world/sites.js';

function rain(shared) {
  const n = 9000;
  const pos = new Float32Array(n * 6), end = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const p = [Math.random(), Math.random(), Math.random()];
    pos.set([...p, ...p], i * 6);
    end[i * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      in float aEnd;
      uniform float uTime, uWind;
      out float vA;
      void main() {
        vec3 box = vec3(90.0, 60.0, 90.0);
        vec3 vel = vec3(-2.6 * uWind, -26.0, -1.2 * uWind);
        vec3 p = position * box + vel * uTime;
        p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
        p += normalize(vel) * aEnd * 1.1;
        vA = 1.0 - aEnd;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      layout(location = 0) out vec4 outColor;
      in float vA;
      ${COMMON}
      void main() {
        vec3 c = uAmbient * 1.1 + vec3(0.25, 0.18, 0.12) * uLights + uFlash;
        outColor = vec4(c, (0.08 + 0.28 * vA) * clamp(uRain, 0.0, 1.0));
      }
    `,
  });
  const lines = new THREE.LineSegments(g, m);
  lines.frustumCulled = false;
  lines.layers.set(LAYER.MAIN);
  lines.renderOrder = 6;
  return lines;
}

// 一束沿 +y 的光锥
function beamGeometry() {
  const g = new THREE.CylinderGeometry(1, 0.08, 1, 20, 1, true);
  g.translate(0, 0.5, 0);
  return g;
}
const beamMaterial = (shared, colour) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms: { ...shared, uColor: { value: new THREE.Color(colour) }, uAlpha: { value: 1 } },
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.AdditiveBlending,
  vertexShader: /* glsl */ `
    out float vT;
    out vec3 vWorld;
    out vec3 vN;
    void main() {
      vT = position.y;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      vN = normalize(mat3(modelMatrix) * vec3(normal.x, 0.0, normal.z));
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    layout(location = 0) out vec4 outColor;
    in float vT;
    in vec3 vWorld;
    in vec3 vN;
    uniform vec3 uColor;
    uniform float uAlpha, uLights, uFog, uTime;
    void main() {
      float edge = pow(abs(dot(normalize(vN), normalize(cameraPosition - vWorld))), 1.6);
      float a = edge * pow(1.0 - vT, 1.7) * uAlpha * uLights * (1.0 + uFog * 2500.0);
      outColor = vec4(uColor * a, 1.0);
    }
  `,
});

export class Effects {
  constructor(scene, shared, landmarks) {
    this.scene = scene;
    this.rain = rain(shared);
    scene.add(this.rain);
    const y = Object.fromEntries(landmarks.map((l) => [l.id, l.y]));
    const geo = beamGeometry();
    const make = (x, h, z, colour, len, width, alpha) => {
      const m = new THREE.Mesh(geo, beamMaterial(shared, colour));
      m.position.set(x, h, z);
      m.scale.set(width, len, width);
      m.material.uniforms.uAlpha.value = alpha;
      m.layers.set(LAYER.GLOW);
      m.renderOrder = 4;
      scene.add(m);
      return m;
    };
    // 常设探照灯
    this.search = [
      make(SITE.ifc2.x, y.ifc2 + 400, SITE.ifc2.z, 0x9fc4ff, 700, 24, 0.16),
      make(SITE.boc.x, y.boc + 320, SITE.boc.z, 0xcfe4ff, 560, 18, 0.14),
      make(SITE.icc.x, y.icc + 468, SITE.icc.z, 0x9fc4ff, 800, 28, 0.15),
      make(SITE.plaza.x, y.plaza + 372, SITE.plaza.z, 0xffd58a, 520, 16, 0.14),
    ];
    // 幻彩咏香江激光
    const roofs = [['ifc2', 415], ['boc', 325], ['icc', 484], ['plaza', 330], ['center', 310], ['ckc', 283], ['hsbc', 182], ['rosewood', 268], ['hopewell', 222], ['ifc1', 210], ['mplus', 90], ['cultural', 40], ['hkcec', 50], ['jardine', 180], ['pla', 113], ['lippo1', 195]];
    const colours = [0x2effa5, 0x2fd8ff, 0xff3df0, 0xfff14a, 0x6b7bff, 0xff5a3d];
    this.lasers = [];
    roofs.forEach(([id, h], i) => {
      for (let k = 0; k < 2; k++) {
        const s = SITE[id];
        const m = make(s.x, y[id] + h, s.z, colours[(i + k * 3) % colours.length], 650 + k * 250, 3.2, 0.75);
        m.visible = false;
        this.lasers.push({ m, phase: i * 0.77 + k * 2.4, south: s.z > 400 });
      }
    });
    this.showTime = 0;
    this.show = false;
    this.fireworks = new Fireworks(scene);
    this.auto = 0;
  }

  update(dt, time, env, camera) {
    const lights = env.uniforms.uLights.value;
    this.rain.visible = env.w.rain > 0.02;
    this.search.forEach((m, i) => {
      m.visible = lights > 0.5;
      const a = time * 0.11 * (i % 2 ? -1 : 1) + i * 1.9;
      m.rotation.set(Math.sin(a) * 0.55, 0, Math.cos(a * 1.3) * 0.55);
    });
    const u = env.uniforms.uShow;
    u.value += ((this.show ? 1 : 0) - u.value) * Math.min(1, dt * 1.5);
    if (this.show) this.showTime += dt;
    for (const l of this.lasers) {
      l.m.visible = u.value > 0.02;
      if (!l.m.visible) continue;
      const beat = Math.floor(this.showTime / 4) % 3;
      const sweep = Math.sin(this.showTime * (0.5 + beat * 0.25) + l.phase);
      const toHarbour = l.south ? -1 : 1;
      l.m.rotation.set(toHarbour * (0.55 + 0.45 * Math.sin(this.showTime * 0.37 + l.phase * 2)), 0, sweep * 0.9, 'ZXY');
      l.m.material.uniforms.uAlpha.value = u.value * (0.5 + 0.5 * Math.abs(Math.sin(this.showTime * 2.1 + l.phase)));
    }
    this.fireworks.update(dt, camera);
  }
}

class Fireworks {
  constructor(scene) {
    const n = 14000;
    this.n = n;
    this.p = new Float32Array(n * 3);
    this.v = new Float32Array(n * 3);
    this.c = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n);
    this.head = 0;
    this.shells = [];
    this.timer = 0;
    this.until = 0;
    this.time = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    this.col = new Float32Array(n * 4);
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        in vec4 aColor;
        out vec4 vC;
        void main() {
          vC = aColor;
          vec4 mv = viewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(2400.0 / -mv.z, 2.0, 9.0) * step(0.001, aColor.a);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        layout(location = 0) out vec4 outColor;
        in vec4 vC;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          outColor = vec4(vC.rgb * vC.a * max(0.0, 1.0 - d * d), 1.0);
        }
      `,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.layers.set(LAYER.GLOW);
    this.points.visible = false;
    scene.add(this.points);
    this.onBoom = null;
  }

  // 维港上空放一场
  start(seconds = 45) {
    this.until = this.time + seconds;
    this.points.visible = true;
  }

  emit(x, y, z, vx, vy, vz, colour, life) {
    const i = this.head;
    this.head = (this.head + 1) % this.n;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.c.set(colour, i * 3);
    this.life[i] = this.max[i] = life;
  }

  burst(x, y, z) {
    const palette = [[9, 2.2, 1], [1.4, 8, 3], [2, 4, 10], [10, 6, 1.2], [8, 1.5, 7], [6, 6, 6.5]];
    const colour = palette[(Math.random() * palette.length) | 0];
    const second = palette[(Math.random() * palette.length) | 0];
    const kind = Math.random();
    const count = 420, speed = 45 + Math.random() * 40;
    for (let i = 0; i < count; i++) {
      let u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, s = speed * (0.86 + Math.random() * 0.18);
      let dx = Math.sqrt(1 - u * u) * Math.cos(t), dy = u, dz = Math.sqrt(1 - u * u) * Math.sin(t);
      if (kind < 0.2) { dy *= 0.08; } // 环形
      else if (kind < 0.35) s *= 0.45 + Math.random() * 0.6; // 垂柳
      this.emit(x, y, z, dx * s, dy * s + (kind >= 0.2 && kind < 0.35 ? 12 : 0), dz * s, i % 3 ? colour : second, kind >= 0.2 && kind < 0.35 ? 3.6 : 2 + Math.random() * 0.8);
    }
    this.onBoom?.(x, y, z);
  }

  update(dt, camera) {
    this.time += dt;
    if (!this.points.visible) return;
    if (this.time < this.until) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.timer = 0.22 + Math.random() * 0.7;
        const x = -900 + Math.random() * 1900, z = 330 + Math.random() * 420 - x * 0.25;
        this.shells.push({ x, y: 4, z, vy: 120 + Math.random() * 60, fuse: 1.6 + Math.random() * 0.8 });
      }
    }
    this.shells = this.shells.filter((s) => {
      s.fuse -= dt;
      s.vy -= 35 * dt;
      s.y += s.vy * dt;
      this.emit(s.x, s.y, s.z, (Math.random() - 0.5) * 4, -8, (Math.random() - 0.5) * 4, [3, 2, 0.8], 0.45);
      if (s.fuse > 0) return true;
      this.burst(s.x, s.y, s.z);
      return false;
    });
    let alive = 0;
    const drag = Math.exp(-dt * 1.35);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      alive++;
      this.life[i] -= dt;
      const k = i * 3;
      this.v[k] *= drag; this.v[k + 2] *= drag;
      this.v[k + 1] = this.v[k + 1] * drag - 14 * dt;
      this.p[k] += this.v[k] * dt; this.p[k + 1] += this.v[k + 1] * dt; this.p[k + 2] += this.v[k + 2] * dt;
      const t = Math.max(0, this.life[i] / this.max[i]);
      const flicker = t < 0.45 ? (Math.random() < 0.65 ? 1 : 0.15) : 1;
      this.col.set([this.c[k], this.c[k + 1], this.c[k + 2], Math.pow(t, 0.8) * flicker], i * 4);
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.aColor.needsUpdate = true;
    if (!alive && !this.shells.length && this.time >= this.until) this.points.visible = false;
  }
}
