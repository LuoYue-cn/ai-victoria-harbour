// 入口：装配世界、渲染器、实体与交互，驱动主循环
import * as THREE from 'three';
import { Environment } from './render/env.js';
import { Engine, LAYER, QUALITY } from './render/engine.js';
import { makeVoxelMaterial, makeDepthMaterial, makeWaterMaterial, makeSkyMaterial } from './render/materials.js';
import { World } from './world/world.js';
import { SITE } from './world/sites.js';
import { Controls } from './controls.js';
import { Traffic } from './entities/traffic.js';
import { Boats } from './entities/boats.js';
import { Birds } from './entities/boats.js';
import { People } from './entities/people.js';
import { Effects } from './entities/effects.js';
import { makeSignFactory } from './entities/signs.js';
import { Ambience } from './audio.js';
import { UI, VIEWS, WALKS } from './ui.js';
import { Twin } from './twin.js';
import { HALF, G } from './geo.js';
import { MARKETS } from './world/chunk.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

// LED 幕墙内容
function screenTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  const font = '"Noto Serif CJK HK", "Noto Serif CJK TC", serif';
  const pages = [['#0b2a4a', '#ff9a5a', '維港夜色', 'VICTORIA HARBOUR'], ['#3a0d2e', '#35e8ff', '香港 HONG KONG', '東方之珠 · PEARL OF THE ORIENT']];
  pages.forEach(([a, b, t1, t2], i) => {
    const x = i * 512;
    const grad = g.createLinearGradient(x, 256, x + 512, 0);
    grad.addColorStop(0, a); grad.addColorStop(1, b);
    g.fillStyle = grad;
    g.fillRect(x, 0, 512, 256);
    for (let k = 0; k < 26; k++) {
      g.fillStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.08})`;
      const h = 30 + Math.random() * 120;
      g.fillRect(x + k * 20, 256 - h, 14, h);
    }
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = `700 72px ${font}`;
    g.fillText(t1, x + 256, 122, 470);
    g.font = `400 26px ${font}`;
    g.fillText(t2, x + 256, 172, 470);
  });
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// 电影巡游分镜
export const SHOTS = [
  { title: '維多利亞港', dur: 16, hour: 16.8, from: [2600, 620, -2100], to: [1500, 420, -1200], look: [-200, 60, 500], lookTo: [-500, 110, 900] },
  { title: '中環 · 天際線', dur: 15, hour: 17.25, from: [250, 75, 260], to: [-520, 95, 330], look: [-420, 170, 1350], lookTo: [-900, 190, 1250] },
  { title: '金融之巔', dur: 14, hour: 17.8, from: [-1500, 430, 1500], to: [-1180, 330, 780], look: [-650, 210, 1400], lookTo: [-780, 240, 1150] },
  { title: '尖沙咀海濱', dur: 14, hour: 18.2, from: [-230, 34, 190], to: [520, 26, 215], look: [60, 25, 30], lookTo: [820, 70, -100] },
  { title: '西九龍 · 天際 100', dur: 14, hour: 18.45, from: [-1900, 260, 100], to: [-1300, 420, -180], look: [-800, 190, -950], lookTo: [-700, 260, -1050] },
  { title: '彌敦道 · 霓虹', dur: 14, hour: 19.4, from: [468, 30, -540], to: [434, 24, -1060], look: [448, 14, -900], lookTo: [408, 18, -1600] },
  { title: '灣仔 · 會展', dur: 13, hour: 19.8, from: [1250, 190, 650], to: [620, 130, 620], look: [560, 40, 1250], lookTo: [620, 90, 1500] },
  { title: '太平山下 · 萬家燈火', dur: 18, hour: 20.5, from: [-2350, 640, 3100], to: [-1700, 520, 2750], look: [-500, 60, 700], lookTo: [-100, 60, 300] },
];

class App {
  async start() {
    const canvas = $('view');
    this.env = new Environment();
    this.engine = new Engine(canvas, this.env);
    const quality = params.get('quality') || this.engine.autoQuality;
    const shared = this.engine.shared;
    const material = makeVoxelMaterial(shared);
    this.engine.setDepthMaterial(makeDepthMaterial());
    const scene = this.engine.scene;

    const world = (this.world = new World(scene, material));
    const progress = (v, text) => { $('load-fill').style.width = v * 100 + '%'; $('load-text').textContent = text; };
    await document.fonts?.load('900 64px "Noto Sans CJK HK"').catch(() => {});
    await world.load(progress);
    shared.uLightMap.value = world.lightTexture();
    shared.uScreenTex.value = screenTexture();
    shared.uHalf.value = HALF;
    world.signFactory = makeSignFactory(shared);
    this.engine.setQuality(QUALITY[quality] ? quality : 'medium');

    // 海面与天空
    const waterGeo = new THREE.PlaneGeometry(90000, 90000);
    waterGeo.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(waterGeo, makeWaterMaterial(shared, this.engine.reflection));
    water.layers.set(LAYER.MAIN);
    water.renderOrder = 1;
    scene.add(water);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const sky = new THREE.Mesh(tri, makeSkyMaterial(shared, this.engine.invVP));
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    sky.layers.set(LAYER.SKY);
    scene.add(sky);

    progress(0.9, '放出车流与小轮');
    const camera = (this.camera = this.engine.camera);
    this.controls = new Controls(camera, canvas, world);
    this.traffic = new Traffic(scene, material, world, this.engine.q.traffic);
    this.boats = new Boats(scene, material, shared);
    this.birds = new Birds(scene, material);
    this.people = new People(scene, material, world);
    this.effects = new Effects(scene, shared, world.landmarks);
    this.audio = new Ambience();
    this.effects.fireworks.onBoom = (x, y, z) => this.audio.boom(Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z));
    this.buildStreetIndex();
    this.ui = new UI(this);
    this.twin = new Twin(this);
    this.bindKeys();
    this.controls.onModeChange = () => this.ui.syncMode();
    this.controls.onClick = (e) => { if (e.button === 0) this.twin.click(e.clientX, e.clientY); };
    canvas.addEventListener('pointerdown', () => {
      if (!this.controls.tour) return;
      this.controls.stopTour();
      if (this.controls.drag) this.controls.drag.moved = 99; // 这次点击只用于退出巡游
    });

    // 初始机位
    this.flyTo('overview', true);
    this.ui.syncMode();
    this.applyParams();
    this.clock = new THREE.Clock();
    this.time = 0;
    addEventListener('resize', () => this.engine.resize());
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);

    progress(0.93, '铺设城市');
    await this.waitFor(() => {
      const done = 1 - world.stats.pending / world.chunks.length;
      progress(0.93 + done * 0.07, '铺设城市');
      return world.chunks.every((c) => c.lod >= 0);
    });
    progress(1, '维港已就绪');
    const overlay = $('loading');
    overlay.classList.add('glass');
    const begin = () => {
      overlay.classList.add('done');
      $('hud').hidden = false;
      this.ui.syncMode();
      setTimeout(() => { overlay.hidden = true; }, 1000);
    };
    $('start').hidden = false;
    $('start').onclick = begin;
    if (params.has('autostart')) begin();
    window.__app = this;
    window.__ready = true;
  }

  waitFor(test) {
    return new Promise((resolve) => {
      const tick = () => (test() ? resolve() : setTimeout(tick, 120));
      tick();
    });
  }

  applyParams() {
    if (params.has('hour')) this.env.hour = +params.get('hour');
    if (params.has('weather')) { this.env.weather = params.get('weather'); this.env.update(0); }
    if (params.has('view')) this.flyTo(params.get('view'), true);
    if (params.has('walk')) this.walkTo(params.get('walk'));
  }

  // ------------------------------------------------------------ 指令
  flyTo(id, instant) {
    const v = VIEWS[id];
    if (!v) return;
    const [, target, yaw, pitch, dist] = v;
    this.controls.stopTour();
    this.controls.enterOrbit({ target, yaw, pitch, dist, instant });
  }

  focusSite(id) {
    const s = SITE[id];
    this.controls.stopTour();
    const y = this.world.landmarks.find((l) => l.id === id)?.y || 4;
    const height = Math.min(s.h, 400);
    const target = new THREE.Vector3(s.x, y + height * 0.45, s.z);
    const dist = Math.max(190, s.h * 2.3);
    const base = s.z > 500 ? 3.4 : 0.35;
    // 在几个候选机位中挑遮挡最少的一个
    let best = null;
    const eye = new THREE.Vector3(), aim = new THREE.Vector3();
    for (const [dy, pitch] of [[0, 0.2], [0.45, 0.2], [-0.45, 0.2], [0.9, 0.22], [-0.9, 0.22], [0, 0.42], [0.6, 0.45], [-0.6, 0.45], [1.6, 0.35], [-1.6, 0.35]]) {
      const yaw = base + dy;
      eye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(target);
      let score = 0;
      for (const [side, up, weight] of [[0, 0.45, 3], [0, 0.12, 3], [-0.14, 0.2, 2], [0.14, 0.2, 2], [-0.3, 0.3, 1], [0.3, 0.3, 1]]) {
        aim.set(s.x + Math.cos(yaw) * side * dist, y + height * up, s.z - Math.sin(yaw) * side * dist);
        if (this.ui.occluded(eye, aim, this.world)) score += weight;
      }
      if (!best || score < best.score) best = { score, yaw, pitch };
      if (!score) break;
    }
    this.controls.enterOrbit({ target: target.toArray(), yaw: best.yaw, pitch: best.pitch, dist });
  }

  findSpot(x, z) {
    // 就近寻找不在建筑内、不在水里的落脚点
    const spans = [];
    for (let r = 0; r < 90; r += 3) {
      const n = r ? Math.ceil((r * 6.3) / 3) : 1;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if ([[0, 0], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]].some(([dx, dz]) => {
          const t = this.world.typeAt(px + dx, pz + dz);
          return t === G.WATER || t === G.FOOTPRINT || this.world.solidsAt(px + dx, pz + dz, spans).some((v, k) => k % 2 === 0 && v < this.world.floorAt(px, pz) + 3 && spans[k + 1] > this.world.floorAt(px, pz) + 0.6);
        })) continue;
        return [px, pz];
      }
    }
    return [x, z];
  }

  walkAt(x, z, yaw) {
    const [px, pz] = this.findSpot(x, z);
    this.controls.stopTour();
    this.controls.enterWalk(px, pz, { yaw, pitch: 0.08 });
  }

  walkTo(id) {
    const w = WALKS[id];
    if (!w) return;
    let [, x, z, yaw, pitch, street] = w;
    if (street) ({ x, z, yaw } = this.streetSpot(street, x, z, yaw) || { x, z, yaw });
    if (id === 'peak') {
      const s = SITE.peak;
      const y = this.world.landmarks.find((l) => l.id === 'peak').y;
      this.controls.stopTour();
      this.controls.enterWalk(s.x + 30, s.z - 24, { y: y + 47, yaw: -0.7, pitch: -0.22, fly: true });
      return;
    }
    this.walkAt(x, z, yaw);
    if (pitch !== undefined) this.controls.lookPitch = pitch;
  }

  // 街道上最近的一段：靠左侧路边站立，朝向与期望方向一致
  streetSpot(name, x, z, want) {
    let best = null;
    for (const [n, , w, , , bridge, p] of this.world.city.roads) {
      if (n !== name || bridge) continue;
      for (let i = 0; i + 5 < p.length; i += 3) {
        const mx = (p[i] + p[i + 3]) / 2, mz = (p[i + 1] + p[i + 4]) / 2;
        const len = Math.hypot(p[i + 3] - p[i], p[i + 4] - p[i + 1]);
        const d = Math.hypot(mx - x, mz - z) + (len < 12 ? 60 : 0);
        if (!best || d < best.d) best = { d, mx, mz, dx: (p[i + 3] - p[i]) / len, dz: (p[i + 4] - p[i + 1]) / len, w };
      }
    }
    if (!best) return null;
    let { dx, dz } = best;
    if (-Math.sin(want) * dx - Math.cos(want) * dz < 0) { dx = -dx; dz = -dz; }
    const off = MARKETS.has(name) ? 0 : best.w / 2 + 0.8;
    return { x: best.mx + dz * off, z: best.mz - dx * off, yaw: Math.atan2(-dx, -dz) - 0.12 };
  }

  walkToSite(id) {
    const s = SITE[id];
    const north = s.z < 500;
    // 站在地标靠海一侧，面向它
    const back = Math.max(s.clear || 30, 30) + 25;
    const x = s.x, z = s.z + (north ? back : -back);
    this.walkAt(x, z, north ? 0 : Math.PI);
    this.controls.lookPitch = Math.min(0.9, Math.atan2(Math.min(s.h, 300) * 0.55, back));
  }

  goTo(x, z) {
    if (this.controls.mode === 'walk') this.walkAt(x, z, this.controls.lookYaw);
    else {
      this.controls.stopTour();
      this.controls.goal.set(x, 0, z);
      this.controls.goalDist = Math.min(this.controls.goalDist, 1100);
    }
  }

  ride(route) {
    const boat = this.boats.ferries[route];
    this.controls.stopTour();
    boat.wait = Math.min(boat.wait, 6);
    this.controls.enterWalk(boat.x, boat.z, { yaw: 0, y: 8 });
    this.controls.board(boat);
  }

  setMode(mode) {
    const c = this.controls;
    if (mode === 'tour') {
      if (c.tour) return;
      c.startTour(SHOTS, (shot) => {
        this.ui.caption(shot?.title);
        if (shot) this.env.hour = shot.hour;
      });
      return;
    }
    c.stopTour();
    this.ui.caption(null);
    if (mode === 'orbit' && c.mode !== 'orbit') c.enterOrbit({});
    if (mode === 'walk' && c.mode !== 'walk') {
      // 从沙盘当前注视点降落
      const t = c.target;
      this.walkAt(t.x, t.z, c.yaw);
      if (!this.isTouch) c.lock();
    }
    this.ui.syncMode();
  }

  setQuality(name) {
    this.engine.setQuality(name);
  }

  setWeather(id) {
    this.env.weather = id;
  }

  toggleShow() {
    this.effects.show = !this.effects.show;
    this.effects.showTime = 0;
    if (this.effects.show && this.env.hour < 18.6 && this.env.hour > 6) this.env.hour = 20;
  }

  launchFireworks() {
    if (this.env.hour < 18.3 && this.env.hour > 6) this.env.hour = 20;
    this.effects.fireworks.start(50);
  }

  toggleSound() {
    $('sound').textContent = this.audio.toggle() ? '声音：开' : '声音：关';
  }

  screenshot() {
    this.captureNext = true;
  }

  bindKeys() {
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.repeat) return;
      if (e.code === 'Digit1') this.setMode('orbit');
      if (e.code === 'Digit2') this.setMode('walk');
      if (e.code === 'Digit3') this.setMode('tour');
      if (e.code === 'KeyH') document.body.classList.toggle('clean');
      if (e.code === 'KeyM') this.toggleSound();
      if (e.code === 'KeyG') this.twin.toggle();
      if (e.code === 'KeyT') this.env.hour = (this.env.hour + 1) % 24;
      if (e.code === 'KeyE' && this.controls.mode === 'walk' && this.action) this.action();
      if (e.code === 'Escape') { if (this.controls.tour) this.setMode('orbit'); $('help').hidden = true; }
    });
    this.bindTouch();
  }

  bindTouch() {
    if (!matchMedia('(pointer: coarse)').matches) return;
    const stick = $('stick'), knob = stick.firstChild;
    const move = (e) => {
      const r = stick.getBoundingClientRect();
      let x = (e.clientX - r.left - r.width / 2) / 45, y = (e.clientY - r.top - r.height / 2) / 45;
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      this.controls.touchMove = { x, y };
      knob.style.transform = `translate(${x * 36}px, ${y * 36}px)`;
    };
    const end = () => { this.controls.touchMove = { x: 0, y: 0 }; knob.style.transform = ''; };
    stick.addEventListener('pointerdown', (e) => { stick.setPointerCapture(e.pointerId); move(e); });
    stick.addEventListener('pointermove', (e) => { if (stick.hasPointerCapture(e.pointerId)) move(e); });
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
    const hold = (id, code) => {
      $(id).addEventListener('pointerdown', () => this.controls.keys.add(code));
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $(id).addEventListener(ev, () => this.controls.keys.delete(code));
    };
    hold('t-up', 'Space');
    $('t-fly').onclick = () => { this.controls.fly = !this.controls.fly; this.controls.vel.set(0, 0, 0); this.ui.syncMode(); };
    $('t-use').onclick = () => this.action?.();
    $('touch').hidden = false;
    this.isTouch = true;
  }

  buildStreetIndex() {
    this.streets = new Map();
    for (const [name, , , , , , p] of this.world.city.roads) {
      if (!name) continue;
      for (let i = 0; i + 5 < p.length; i += 3) {
        const ax = p[i], az = p[i + 1], bx = p[i + 3], bz = p[i + 4];
        const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 30);
        for (let k = 0; k <= n; k++) {
          const x = ax + ((bx - ax) * k) / (n || 1), z = az + ((bz - az) * k) / (n || 1);
          const key = Math.floor(x / 40) + ',' + Math.floor(z / 40);
          if (!this.streets.has(key)) this.streets.set(key, []);
          this.streets.get(key).push([x, z, name]);
        }
      }
    }
  }

  streetName(x, z) {
    let best = 45 * 45, name = '';
    const i = Math.floor(x / 40), j = Math.floor(z / 40);
    for (let a = i - 1; a <= i + 1; a++) {
      for (let b = j - 1; b <= j + 1; b++) {
        for (const [px, pz, n] of this.streets.get(a + ',' + b) || []) {
          const d = (px - x) ** 2 + (pz - z) ** 2;
          if (d < best) { best = d; name = n; }
        }
      }
    }
    return name;
  }

  // 第一人称下的情境交互：登船、下船、上山顶观景台
  interact() {
    const c = this.controls;
    this.action = null;
    let text = '';
    if (c.mode === 'walk') {
      if (c.boat) {
        const b = c.boat;
        const docked = b.wait > 0;
        text = docked ? 'E　上岸' : 'E　提前上岸';
        this.action = () => { c.leaveBoat(); this.ui.syncMode(); };
      } else {
        for (const [, boat] of Object.entries(this.boats.ferries)) {
          if (boat.wait > 0 && Math.hypot(boat.x - c.pos.x, boat.z - c.pos.z) < 75) {
            text = `E　登上${boat.name}`;
            this.action = () => { c.board(boat); this.ui.syncMode(); };
          }
        }
        const peak = SITE.peak;
        const y = this.world.landmarks.find((l) => l.id === 'peak').y;
        if (!text && Math.hypot(c.pos.x - peak.x, c.pos.z - peak.z) < 60 && c.pos.y < y + 30) {
          text = 'E　乘升降机到凌霄阁天台';
          this.action = () => { c.pos.set(peak.x, y + 46, peak.z); c.lookPitch = -0.2; c.lookYaw = -0.7; c.vel.set(0, 0, 0); };
        }
      }
    }
    if (this.isTouch && text) text = text.replace('E　', '点“互动”');
    this.ui.prompt(text);
  }

  // ------------------------------------------------------------ 主循环
  loop() {
    const dt = Math.min(0.1, this.clock.getDelta());
    this.step(dt);
    requestAnimationFrame(this.loop);
  }

  step(dt) {
    this.time += dt;
    const { env, engine, world, controls, camera } = this;
    env.update(dt);
    this.boats.update(dt, this.time, env.w.wind);
    controls.update(dt);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const walking = controls.mode === 'walk' && !controls.tour;
    const focus = walking ? controls.pos : controls.target;
    const viewDist = walking ? 60 + Math.max(0, camera.position.y - 20) * 3 : controls.dist;
    world.update(camera, focus, engine.q);
    this.traffic.update(dt, camera);
    this.birds.update(this.time, camera, env.w.rain < 0.3 && env.uniforms.uNight.value < 0.15);
    this.people.update(dt, this.time, camera);
    world.wheel.rotation.z += dt * 0.09;
    this.effects.update(dt, this.time, env, camera);
    this.interact();
    const p = camera.position;
    this.audio.update(dt, {
      height: p.y, shore: world.shoreAt(p.x, p.z), rain: env.w.rain, wind: env.w.wind, time: this.time,
      street: Math.abs(p.x) < HALF && Math.abs(p.z) < HALF ? 1 : 0.3,
      tramNear: this.traffic.cars.reduce((m, c) => (c.kind === 'tram' ? Math.min(m, Math.hypot(c.x - p.x, c.z - p.z) + Math.abs(p.y - 6)) : m), 1e9),
    });
    this.twin.update(dt);
    engine.render(dt, focus, viewDist);
    if (this.captureNext) {
      this.captureNext = false;
      $('view').toBlob((blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `维港_${Date.now()}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
    }
    this.ui.update(dt);
  }
}

new App().start().catch((e) => {
  console.error(e);
  $('load-text').textContent = '启动失败：' + e.message;
});
