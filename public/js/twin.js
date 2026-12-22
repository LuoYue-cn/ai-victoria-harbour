// 数字孪生与开放世界要素：数据图层、楼宇点选、地标探索
import * as THREE from 'three';
import { HALF, LAT0, LON0, KX, KZ, S } from './geo.js';
import { LANDMARK_SITES } from './world/sites.js';
import { pointInRings } from './world/chunk.js';
import { LAYER } from './render/engine.js';
import { DISTRICTS } from './ui.js';

const $ = (id) => document.getElementById(id);
const CELL = 64;
const TYPES = { [S.GLASS]: '玻璃幕墙写字楼', [S.RESIDENTIAL]: '住宅', [S.COMMERCIAL]: '商业大厦', [S.PODIUM]: '商场裙楼', [S.HERITAGE]: '历史建筑', [S.CIVIC]: '公共建筑', [S.INDUSTRIAL]: '工业大厦', [S.HOTEL]: '酒店', [S.LOWRISE]: '低层楼宇' };
const STORE = 'hk-voxel-found';

export class Twin {
  constructor(app) {
    this.app = app;
    this.active = false;
    this.frame = 0;
    const { world } = app;
    const builder = world.builder;
    this.names = new Map(world.city.names.map(([i, zh, en]) => [i, [zh, en]]));
    this.grid = new Map();
    for (const b of builder.buildings) {
      for (let i = Math.floor(b.x0 / CELL); i <= Math.floor(b.x1 / CELL); i++) {
        for (let j = Math.floor(b.z0 / CELL); j <= Math.floor(b.z1 / CELL); j++) {
          const k = i + ',' + j;
          if (!this.grid.has(k)) this.grid.set(k, []);
          this.grid.get(k).push(b);
        }
      }
    }
    let km = 0;
    for (const r of world.city.roads) {
      const p = r[6];
      for (let i = 0; i + 5 < p.length; i += 3) km += Math.hypot(p[i + 3] - p[i], p[i + 4] - p[i + 1]) / 1000;
    }
    this.summary = {
      count: builder.buildings.length,
      mean: builder.buildings.reduce((a, b) => a + b.h, 0) / builder.buildings.length,
      tall: builder.buildings.filter((b) => b.h >= 150).length + LANDMARK_SITES.filter((s) => s.h >= 150).length,
      km,
    };

    this.highlight = new THREE.Group();
    this.highlight.visible = false;
    app.engine.scene.add(this.highlight);
    this.fill = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.75, 1.0), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.line = new THREE.LineBasicMaterial({ color: new THREE.Color(0.8, 2.6, 3.4) });

    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(STORE)) || []; } catch { /* 存储不可用时从零开始 */ }
    this.spots = LANDMARK_SITES.filter((s) => s.label !== false);
    this.found = new Set(saved.filter((id) => this.spots.some((s) => s.id === id)));
    this.showFound();
    $('twin-btn').onclick = () => this.toggle();
  }

  toggle(on = !this.active) {
    this.active = on;
    $('twin').hidden = !on;
    $('twin-btn').classList.toggle('on', on);
    $('card').classList.toggle('shift', on);
    this.frame = 0;
  }

  // ---------------------------------------------------------------- 点选
  pick(cx, cy) {
    const { camera, world } = this.app;
    const dir = new THREE.Vector3((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1, 0.5).unproject(camera).sub(camera.position).normalize();
    const o = camera.position;
    let t = camera.near;
    while (t < 12000) {
      t += THREE.MathUtils.clamp(t * 0.0012, 1, 5);
      const x = o.x + dir.x * t, y = o.y + dir.y * t, z = o.z + dir.z * t;
      if (y > 520 && dir.y > 0) break;
      if (Math.abs(x) >= HALF || Math.abs(z) >= HALF) continue;
      for (const s of LANDMARK_SITES) {
        if (s.label === false || !s.clear) continue;
        const r = Math.min(s.clear, 60);
        if ((x - s.x) ** 2 + (z - s.z) ** 2 < r * r && y < world.builder.heightAt(s.x, s.z) + s.h && y > world.builder.heightAt(s.x, s.z) - 3) return { site: s };
      }
      if (y < world.builder.heightAt(x, z) - 1) break;
      for (const b of this.grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || []) {
        if (y >= b.base + b.min - 1 && y <= b.base + b.h && x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && pointInRings(x, z, b.rings)) return { building: b };
      }
    }
    return null;
  }

  click(cx, cy) {
    const hit = this.pick(cx, cy);
    if (!hit) { this.clear(); $('card').hidden = true; return; }
    if (hit.site) { this.clear(); this.app.ui.select(hit.site.id, false); return; }
    this.inspect(hit.building);
  }

  inspect(b) {
    const [zh, en] = this.names.get(b.id) || [];
    const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2;
    const r = b.rings[0];
    let area = 0;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) area += (r[j] - r[i]) * (r[j + 1] + r[i + 1]);
    area = Math.abs(area / 2);
    const district = DISTRICTS.reduce((a, d) => (Math.hypot(d[1] - mx, d[2] - mz) < Math.hypot(a[1] - mx, a[2] - mz) ? d : a))[0];
    const street = this.app.streetName(mx, mz);
    const ui = this.app.ui;
    ui.selected = null;
    ui.selectedPoint = [mx, mz];
    $('card').hidden = false;
    $('card-name').textContent = zh || (street ? `${street}旁楼宇` : '未命名楼宇');
    $('card-en').textContent = en || `ID ${b.id} · ${district}`;
    $('card-info').textContent = [
      `类型　${TYPES[b.style] || '楼宇'}`,
      `高度　约 ${Math.round(b.h)} 米（${Math.max(1, Math.round(b.h / 3.3))} 层）`,
      `占地　${Math.round(area).toLocaleString()} ㎡`,
      `区域　${district}${street ? ' · ' + street : ''}`,
      `坐标　${(LAT0 - mz / KZ).toFixed(5)}°N ${(LON0 + mx / KX).toFixed(5)}°E`,
    ].join('\n');
    this.outline(b);
  }

  outline(b) {
    this.clear();
    const y0 = b.base + b.min, y1 = b.base + b.h + 0.6;
    const tri = [], seg = [];
    for (const r of b.rings) {
      for (let i = 0; i < r.length; i += 2) {
        const j = (i + 2) % r.length;
        const ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1];
        tri.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
        seg.push(ax, y1, az, bx, y1, bz, ax, y0 + 1, az, bx, y0 + 1, bz, ax, y0, az, ax, y1, az);
      }
    }
    const geo = (a) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    for (const o of [new THREE.Mesh(geo(tri), this.fill), new THREE.LineSegments(geo(seg), this.line)]) {
      o.layers.set(LAYER.MAIN);
      o.renderOrder = 3;
      this.highlight.add(o);
    }
    this.highlight.visible = true;
  }

  clear() {
    for (const o of this.highlight.children) o.geometry.dispose();
    this.highlight.clear();
    this.highlight.visible = false;
  }

  // ---------------------------------------------------------------- 探索
  showFound() {
    $('found').textContent = this.found.size ? `已探索地标 ${this.found.size} / ${this.spots.length}` : '';
  }

  explore() {
    const c = this.app.controls;
    if (c.mode !== 'walk' || c.tour || c.blend) return;
    for (const s of this.spots) {
      if (this.found.has(s.id)) continue;
      if (Math.hypot(c.pos.x - s.x, c.pos.z - s.z) > Math.max(s.clear || 0, 30) + 55) continue;
      this.found.add(s.id);
      try { localStorage.setItem(STORE, JSON.stringify([...this.found])); } catch { /* 忽略 */ }
      this.showFound();
      const el = $('toast');
      el.textContent = `✦ 发现地标　${s.name}　${this.found.size} / ${this.spots.length}`;
      el.hidden = false;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => { el.hidden = true; }, 3800);
      break;
    }
  }

  update(dt) {
    const { env, traffic, boats, controls, camera } = this.app;
    const u = env.uniforms.uTwin;
    u.value += ((this.active ? 1 : 0) - u.value) * Math.min(1, dt * 3);
    if (!this.active && u.value < 0.005) u.value = 0;
    this.frame++;
    if (this.frame % 20 === 0) this.explore();
    if (!this.active || this.frame % 20 !== 1) return;
    const s = this.summary;
    const p = controls.mode === 'walk' ? controls.pos : controls.target;
    const rows = [
      ['楼宇实体', s.count.toLocaleString()],
      ['平均高度', `${s.mean.toFixed(1)} m`],
      ['超高层 ≥150 m', s.tall],
      ['道路网', `${s.km.toFixed(0)} km`],
      ['在途车辆', Object.values(traffic.meshes).reduce((a, m) => a + m.count, 0).toLocaleString()],
      ['在航船舶', `${boats.boats.filter((b) => b.v > 0.3).length} / ${boats.boats.length}`],
      ['地图中心', `${(LAT0 - p.z / KZ).toFixed(4)}, ${(LON0 + p.x / KX).toFixed(4)}`],
      ['视点海拔', `${Math.round(camera.position.y)} m`],
    ];
    $('twin-stats').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  }
}
