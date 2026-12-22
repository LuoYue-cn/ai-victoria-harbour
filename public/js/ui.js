// 界面：环境面板、小地图、地标标签与信息卡
import * as THREE from 'three';
import { HALF, G } from './geo.js';
import { LANDMARK_SITES, SITE } from './world/sites.js';
import { WEATHER } from './render/env.js';
import { GROUND_COLOUR } from './world/chunk.js';
import { QUALITY } from './render/engine.js';

const $ = (id) => document.getElementById(id);
const COMPACT = '(max-width: 760px), (max-height: 520px)'; // 与 style.css 的手机布局一致

export const DISTRICTS = [
  ['尖沙咀', 330, -420], ['佐敦', 300, -1500], ['油麻地', 150, -2150], ['旺角', 350, -2900], ['西九龍', -850, -900], ['紅磡', 1850, -1350], ['土瓜灣', 2900, -2300],
  ['中環', -900, 1450], ['上環', -1850, 850], ['金鐘', -100, 1800], ['灣仔', 750, 1750], ['銅鑼灣', 1750, 1650], ['天后', 2500, 1250], ['半山', -1300, 2200], ['跑馬地', 1450, 2850], ['太平山', -2300, 2750],
];

// 机位：[按钮名, 目标, 方位角, 俯角, 距离, 时间(可选)]
export const VIEWS = {
  overview: ['全景', [-150, 0, 450], 0.42, 0.52, 4300],
  classic: ['山顶俯瞰', [-250, 40, 350], -0.62, 0.18, 2560],
  tst: ['尖沙咀看中环', [-520, 140, 1150], 3.02, 0.035, 1250],
  icc: ['西九龙', [-720, 120, -950], -0.45, 0.16, 1400],
  central: ['中环天际线', [-640, 130, 1350], 3.3, 0.14, 1250],
  wanchai: ['湾仔会展', [560, 60, 1250], 2.55, 0.26, 850],
};

// [按钮名, x, z, 朝向, 俯仰, 街道]；指定街道时自动落在路边并顺街道朝向
export const WALKS = {
  stars: ['星光大道', 668, 106, 2.25, 0.08],
  clock: ['钟楼海旁', 226, 96, 0.3, 0.3],
  central: ['中环德辅道', -900, 1430, -2.2, 0.16, '德輔道中'],
  bauhinia: ['金紫荆广场', 690, 1104, 0.0, 0.12],
  nathan: ['弥敦道', 450, -760, 0.05, 0.14, '彌敦道'],
  temple: ['庙街夜市', 286, -1875, 0.2, 0.06, '廟街'],
  mongkok: ['旺角西洋菜街', 262, -2700, 0.2, 0.14, '西洋菜南街'],
  peak: ['太平山顶', -1790, 2490, -0.58],
};

export class UI {
  constructor(app) {
    this.app = app;
    const { env, engine, world, controls } = app;
    this.frame = 0;
    this.showLabels = true;

    const time = $('time');
    time.oninput = () => { env.hour = +time.value; };
    for (const b of $('times').children) b.onclick = () => { env.hour = +b.dataset.hour; };
    $('flow').onchange = (e) => { env.speed = e.target.checked ? 0.12 : 0; };
    for (const [id, w] of Object.entries(WEATHER)) {
      const b = document.createElement('button');
      b.textContent = w.label;
      b.dataset.weather = id;
      b.onclick = () => app.setWeather(id);
      $('weather').append(b);
    }
    $('show').onclick = () => app.toggleShow();
    $('fireworks').onclick = () => app.launchFireworks();
    $('opt-labels').onchange = (e) => { this.showLabels = e.target.checked; };
    $('opt-tilt').onchange = (e) => { engine.tilt = e.target.checked ? 1 : 0; };
    $('opt-rotate').onchange = (e) => { controls.autoRotate = e.target.checked; controls.idle = 99; };
    $('quality').value = engine.qualityName;
    $('quality').onchange = (e) => app.setQuality(e.target.value);
    $('sound').onclick = () => app.toggleSound();
    $('shot').onclick = () => app.screenshot();
    $('help-btn').onclick = () => { $('help').hidden = !$('help').hidden; };
    $('help-close').onclick = () => { $('help').hidden = true; };
    $('fold').onclick = () => {
      const side = $('side');
      if (document.body.classList.contains('walking') || matchMedia(COMPACT).matches) side.classList.toggle('open');
      else {
        const hidden = $('side-body').style.display === 'none';
        $('side-body').style.display = hidden ? '' : 'none';
        $('fold').textContent = hidden ? '–' : '+';
      }
    };
    for (const b of $('modes').children) b.onclick = () => app.setMode(b.dataset.mode);
    $('card-close').onclick = () => { $('card').hidden = true; };
    $('card-walk').onclick = () => {
      if (this.selected) app.walkToSite(this.selected);
      else if (this.selectedPoint) app.walkAt(this.selectedPoint[0], this.selectedPoint[1], app.controls.yaw);
    };
    $('card-close').addEventListener('click', () => app.twin.clear());

    this.buildRoofs(world);
    this.buildSpots();
    this.buildLabels(world);
    this.buildMinimap(world);
  }

  // 32 米网格的屋顶高度，用于标签遮挡判断
  buildRoofs(world) {
    const n = (HALF * 2) / 32;
    const roof = (this.roof = new Float32Array(n * n));
    for (const b of world.builder.buildings) {
      const top = b.base + b.h;
      for (let j = Math.ceil((b.z0 + HALF) / 32 - 0.5); j <= (b.z1 + HALF) / 32 - 0.5; j++) {
        for (let i = Math.ceil((b.x0 + HALF) / 32 - 0.5); i <= (b.x1 + HALF) / 32 - 0.5; i++) {
          if (i >= 0 && j >= 0 && i < n && j < n) roof[j * n + i] = Math.max(roof[j * n + i], top);
        }
      }
    }
    // 手工建模的高楼也参与遮挡
    for (const l of world.landmarks) {
      const s = SITE[l.id];
      if (s.h < 100 || !s.clear) continue;
      const i = Math.floor((s.x + HALF) / 32), j = Math.floor((s.z + HALF) / 32);
      for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) {
        const k = (j + dj) * n + i + di;
        roof[k] = Math.max(roof[k], l.y + s.h * 0.9);
      }
    }
  }

  buildSpots() {
    const box = $('spots');
    box.innerHTML = '';
    const add = (text, fn, title) => {
      const b = document.createElement('button');
      b.textContent = text;
      b.title = title;
      b.onclick = fn;
      box.append(b);
    };
    for (const [id, v] of Object.entries(VIEWS)) add(v[0], () => this.app.flyTo(id), '沙盘机位');
    for (const [id, w] of Object.entries(WALKS)) add('⚲ ' + w[0], () => this.app.walkTo(id), '第一人称');
    add('⛴ 天星小轮', () => this.app.ride('star'), '登上天星小轮');
  }

  buildLabels(world) {
    const layer = $('labels');
    const heights = Object.fromEntries(world.landmarks.map((l) => [l.id, l.y]));
    this.labels = [];
    for (const s of LANDMARK_SITES) {
      if (s.label === false) continue;
      const el = document.createElement('div');
      el.className = 'label';
      el.innerHTML = `<span>${s.name}</span><i></i>`;
      el.firstChild.onclick = () => this.select(s.id, true);
      layer.append(el);
      this.labels.push({ el, pos: new THREE.Vector3(s.x, (heights[s.id] || 4) + Math.min(s.h, 520) + 8, s.z), priority: s.h, site: s });
    }
    for (const [name, x, z] of DISTRICTS) {
      const el = document.createElement('div');
      el.className = 'label district';
      el.innerHTML = `<span>${name}</span><i></i>`;
      layer.append(el);
      this.labels.push({ el, pos: new THREE.Vector3(x, Math.max(0, world.builder.heightAt(x, z)) + 60, z), priority: 130, district: true });
    }
    this.labels.sort((a, b) => b.priority - a.priority);
  }

  select(id, fly) {
    const s = SITE[id];
    this.selected = id;
    this.app.twin?.clear();
    $('card').hidden = false;
    $('card-name').textContent = s.name;
    $('card-en').textContent = s.en;
    $('card-info').textContent = s.info || '';
    if (fly) this.app.focusSite(id);
  }

  updateLabels() {
    const { camera, controls, world } = this.app;
    const show = this.showLabels && !controls.tour;
    const walking = controls.mode === 'walk';
    const placed = [];
    const v = new THREE.Vector3();
    const w = innerWidth, h = innerHeight;
    for (const l of this.labels) {
      let visible = show;
      let x = 0, y = 0, d = 0;
      if (visible) {
        d = camera.position.distanceTo(l.pos);
        v.copy(l.pos).project(camera);
        visible = v.z < 1 && Math.abs(v.x) < 1.05 && v.y > -1.05 && v.y < 1.1;
        x = ((v.x + 1) / 2) * w; y = ((1 - v.y) / 2) * h;
      }
      if (visible && walking) visible = !l.district && d < 1300 && d > 35;
      else if (visible) visible = l.district ? d > 900 && d < 7500 && camera.position.y > 450 : d < (l.priority > 200 ? 9000 : l.priority > 90 ? 4200 : 2300);
      if (visible) {
        const bw = l.district ? 90 : l.site.name.length * 13 + 24;
        const box = [x - bw / 2, y - 40, x + bw / 2, y - 14];
        // 避让：高优先级先占位，避开四角界面
        visible = !placed.some((p) => box[0] < p[2] && box[2] > p[0] && box[1] < p[3] && box[3] > p[1])
          && !(x > w - 270 && (y < h - 280 || y > h - 250)) && !(x < 260 && y < 110) && !(Math.abs(x - w / 2) < 170 && y < 100);
        if (visible) placed.push(box);
      }
      // 被建筑或山体遮挡
      if (visible && !l.district) visible = !this.occluded(camera.position, l.pos, world);
      l.el.style.opacity = visible ? '1' : '0';
      l.el.style.visibility = visible ? 'visible' : 'hidden';
      if (visible) l.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  occluded(from, to, world) {
    const len = from.distanceTo(to), n = (HALF * 2) / 32;
    for (let s = 30; s < len - 90; s += 28) {
      const t = s / len;
      const x = from.x + (to.x - from.x) * t, y = from.y + (to.y - from.y) * t, z = from.z + (to.z - from.z) * t;
      if (Math.abs(x) >= HALF || Math.abs(z) >= HALF) continue;
      if (y < world.builder.heightAt(x, z) - 4 || y < this.roof[Math.floor((z + HALF) / 32) * n + Math.floor((x + HALF) / 32)] - 10) return true;
    }
    return false;
  }

  buildMinimap(world) {
    const size = 480;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    const k = (HALF * 2) / size;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const x = -HALF + (i + 0.5) * k, z = -HALF + (j + 0.5) * k;
        const t = world.typeAt(x, z);
        let col = t === G.WATER ? 0x17324d : t === G.FOOTPRINT ? 0xc4b49a : t === G.ROAD || t === G.LINE_W || t === G.LINE_Y ? 0x55606c : GROUND_COLOUR[t];
        const shade = t === G.WATER ? 1 : Math.max(0.65, Math.min(1.35, 1 + (world.builder.heightAt(x, z) - world.builder.heightAt(x - 20, z - 20)) * 0.012));
        img.data.set([((col >> 16) & 255) * shade, ((col >> 8) & 255) * shade, (col & 255) * shade, 255], (j * size + i) * 4);
      }
    }
    g.putImageData(img, 0, 0);
    this.base = c;
    const map = $('minimap');
    map.addEventListener('pointerdown', (e) => {
      const r = map.getBoundingClientRect();
      const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      const view = this.mapView;
      this.app.goTo(view.x0 + u * view.span, view.z0 + v * view.span);
    });
  }

  drawMinimap() {
    const { controls, camera, boats } = this.app;
    const map = $('minimap');
    const g = map.getContext('2d');
    const walking = controls.mode === 'walk';
    const span = walking ? 1000 : HALF * 2;
    const cx = walking ? controls.pos.x : 0, cz = walking ? controls.pos.z : 0;
    const view = (this.mapView = { x0: cx - span / 2, z0: cz - span / 2, span });
    const s = map.width / span;
    const k = this.base.width / (HALF * 2);
    g.fillStyle = '#17324d';
    g.fillRect(0, 0, map.width, map.height);
    g.imageSmoothingEnabled = !walking;
    g.drawImage(this.base, (view.x0 + HALF) * k, (view.z0 + HALF) * k, span * k, span * k, 0, 0, map.width, map.height);
    g.fillStyle = '#fff';
    for (const b of boats.boats) {
      if (b.type === 'sampan') continue;
      g.fillStyle = b.scheduled ? '#7dffb0' : '#d7e6f5';
      g.fillRect((b.x - view.x0) * s - 1.5, (b.z - view.z0) * s - 1.5, 3, 3);
    }
    const p = walking ? controls.pos : controls.target;
    const px = (p.x - view.x0) * s, pz = (p.z - view.z0) * s;
    const d = new THREE.Vector3();
    camera.getWorldDirection(d);
    const a = Math.atan2(d.z, d.x);
    g.save();
    g.translate(px, pz);
    g.rotate(a);
    g.fillStyle = 'rgba(242,200,121,0.28)';
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 44, -0.55, 0.55); g.fill();
    g.fillStyle = '#ffd27d';
    g.beginPath(); g.moveTo(9, 0); g.lineTo(-6, 5.5); g.lineTo(-6, -5.5); g.fill();
    g.restore();
  }

  syncMode() {
    const { controls } = this.app;
    const mode = controls.tour ? 'tour' : controls.mode;
    for (const b of $('modes').children) b.classList.toggle('on', b.dataset.mode === mode);
    document.body.classList.toggle('walking', controls.mode === 'walk');
    document.body.classList.toggle('touring', !!controls.tour);
    $('crosshair').hidden = !(controls.mode === 'walk' && document.pointerLockElement);
    if (controls.mode === 'walk') $('card').hidden = true;
    const hints = {
      orbit: '左键旋转 · 右键平移 · 滚轮缩放 · 双击飞近 · 点击地标查看介绍',
      walk: controls.boat ? '鼠标环顾 · WASD 在甲板走动 · E 上岸' : controls.fly ? '飞行中：WASD 移动 · 空格 / C 升降 · Shift 加速 · F 落地' : document.pointerLockElement ? 'WASD 行走 · Shift 快跑 · 空格跳 · F 飞行 · Esc 释放鼠标' : '点击画面进入第一人称视角 · WASD 行走 · F 飞行',
      tour: '电影巡游中 · 点击或按任意模式按钮退出',
    };
    if (this.app.isTouch) Object.assign(hints, { orbit: '单指旋转 · 双指缩放平移 · 点击楼宇查看属性', walk: '左侧摇杆行走 · 拖动画面环顾', tour: '电影巡游中 · 点击退出' });
    const hint = $('hint');
    hint.textContent = hints[mode];
    hint.style.opacity = 1;
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => { hint.style.opacity = 0; }, 9000);
  }

  prompt(text) {
    const el = $('prompt');
    el.hidden = !text;
    if (text && el.textContent !== text) el.textContent = text;
  }

  caption(text) {
    const el = $('caption');
    el.hidden = !text;
    el.textContent = text || '';
  }

  update(dt) {
    const { env, controls, engine, world, camera } = this.app;
    this.frame++;
    this.updateLabels();
    if (this.frame % 6 === 0) this.drawMinimap();
    if (this.frame % 15 === 0) {
      const h = Math.floor(env.hour), m = Math.floor((env.hour % 1) * 60);
      $('clock').textContent = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      if (document.activeElement !== $('time')) $('time').value = env.hour;
      for (const b of $('weather').children) b.classList.toggle('on', b.dataset.weather === env.weather);
      $('show').classList.toggle('on', this.app.effects.show);
      const p = controls.mode === 'walk' ? controls.pos : controls.target;
      const nearest = DISTRICTS.reduce((a, d) => (Math.hypot(d[1] - p.x, d[2] - p.z) < Math.hypot(a[1] - p.x, a[2] - p.z) ? d : a));
      const street = controls.mode === 'walk' && !controls.boat ? this.app.streetName(p.x, p.z) : '';
      $('place').textContent = controls.boat ? controls.boat.name || '天星小轮' : world.typeAt(p.x, p.z) === G.WATER ? '維多利亞港' : [nearest[0], street].filter(Boolean).join(' · ');
      const info = engine.renderer.info.render;
      $('stats').textContent = `${Math.round(engine.fps || 0)} FPS · ${(info.triangles / 1e6).toFixed(1)}M 三角面 · ${info.calls} 批次 · ${engine.width}×${engine.height} · ${QUALITY[engine.qualityName].name}${world.stats.pending ? ` · 生成中 ${world.stats.pending}` : ''} · 高度 ${Math.round(camera.position.y)} m · 地图 © OpenStreetMap`;
    }
  }
}
