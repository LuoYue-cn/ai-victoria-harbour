// 相机控制：上帝视角（沙盘）、第一人称（步行/飞行/乘船）、镜头巡游
import * as THREE from 'three';
import { HALF } from './geo.js';

const clamp = THREE.MathUtils.clamp;
const damp = (dt, rate) => 1 - Math.exp(-dt * rate);
const angleLerp = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

const EYE = 1.65, RADIUS = 0.32, STEP = 1.05, HEIGHT = 1.75;

export class Controls {
  constructor(camera, dom, world) {
    this.camera = camera;
    this.dom = dom;
    this.world = world;
    this.mode = 'orbit';
    this.keys = new Set();
    // 沙盘视角
    this.target = new THREE.Vector3(-150, 0, 450);
    this.goal = this.target.clone();
    this.yaw = 0.42; this.pitch = 0.5; this.dist = 3300;
    this.goalYaw = this.yaw; this.goalPitch = this.pitch; this.goalDist = this.dist;
    this.autoRotate = false;
    // 第一人称
    this.pos = new THREE.Vector3(180, 3, 75);
    this.vel = new THREE.Vector3();
    this.lookYaw = 0; this.lookPitch = 0;
    this.fly = false;
    this.ground = false;
    this.boat = null;
    this.bob = 0;
    this.tour = null;
    this.drag = null;
    this.idle = 0;
    this.spans = [];
    this.onModeChange = null;
    this.onClick = null;
    this.touchMove = { x: 0, y: 0 };
    this.bind();
  }

  bind() {
    const dom = this.dom;
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    this.pointers = new Map();
    dom.addEventListener('pointerdown', (e) => {
      this.idle = 0;
      if (this.mode === 'walk' && e.pointerType === 'mouse') { this.lock(); return; }
      dom.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.drag = { x: e.clientX, y: e.clientY, moved: 0, pan: e.button === 2 || e.button === 1 || e.shiftKey };
      this.pinch = null;
    });
    dom.addEventListener('pointermove', (e) => {
      this.mouse = { x: e.clientX, y: e.clientY };
      if (document.pointerLockElement === dom) { this.look(e.movementX, e.movementY, 0.0022); return; }
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.drag) this.drag.moved += Math.abs(dx) + Math.abs(dy);
      this.tour = null;
      if (this.mode === 'walk') { this.look(dx, dy, 0.005); return; }
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch) this.goalDist = clamp((this.goalDist * this.pinch) / d, 40, 9500);
        this.pinch = d;
        this.pan(dx / 2, dy / 2);
        return;
      }
      if (this.drag?.pan) this.pan(dx, dy);
      else {
        this.goalYaw -= dx * 0.005;
        this.goalPitch = clamp(this.goalPitch + dy * 0.004, 0.06, 1.53);
      }
    });
    const up = (e) => {
      this.pointers.delete(e.pointerId);
      this.pinch = null;
      if (this.drag && this.drag.moved < 5 && this.mode === 'orbit') this.onClick?.(e);
      this.drag = null;
    };
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', up);
    dom.addEventListener('dblclick', (e) => {
      if (this.mode !== 'orbit') return;
      const hit = this.pickGround(e.clientX, e.clientY);
      if (hit) { this.goal.copy(hit); this.goalDist = Math.max(120, this.goalDist * 0.45); }
    });
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.idle = 0;
      this.tour = null;
      if (this.mode === 'walk') {
        this.camera.fov = clamp(this.camera.fov + Math.sign(e.deltaY) * 3, 30, 80);
        this.camera.updateProjectionMatrix();
        return;
      }
      const k = Math.exp(clamp(e.deltaY, -200, 200) * 0.0012);
      const next = clamp(this.goalDist * k, 40, 9500);
      // 向鼠标指向处缩放
      if (k < 1) {
        const hit = this.pickGround(e.clientX, e.clientY);
        if (hit) this.goal.lerp(hit, (1 - next / this.goalDist) * 0.8);
      }
      this.goalDist = next;
    }, { passive: false });
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return;
      this.keys.add(e.code);
      this.idle = 0;
      if (e.code === 'Space') e.preventDefault();
      if (this.mode === 'walk' && !this.boat) {
        if (e.code === 'KeyF') { this.fly = !this.fly; this.vel.set(0, 0, 0); this.onModeChange?.(); }
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => this.onModeChange?.());
  }

  lock() {
    try {
      const p = this.dom.requestPointerLock?.();
      p?.catch?.(() => {});
    } catch { /* 浏览器拒绝锁定时仍可拖拽观察 */ }
  }

  look(dx, dy, k) {
    this.lookYaw -= dx * k;
    this.lookPitch = clamp(this.lookPitch - dy * k, -1.5, 1.5);
  }

  pan(dx, dy) {
    const k = this.dist * 0.0014;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.goal.x += (-dx * c - dy * s) * k;
    this.goal.z += (dx * s - dy * c) * k;
  }

  pickGround(cx, cy) {
    const v = new THREE.Vector3((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1, 0.5).unproject(this.camera);
    const o = this.camera.position, d = v.sub(o).normalize();
    let t = 0;
    for (let i = 0; i < 700; i++) {
      t += Math.max(3, t * 0.012);
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const h = Math.max(0, this.world.builder.heightAt(x, z));
      if (y <= (Math.abs(x) < HALF && Math.abs(z) < HALF ? h : 0)) return new THREE.Vector3(x, 0, z);
      if (t > 30000) break;
    }
    return null;
  }

  // ---------------------------------------------------------------- 模式切换
  enterWalk(x, z, { yaw, pitch = 0, y, fly = false } = {}) {
    this.mode = 'walk';
    this.tour = null;
    this.boat = null;
    this.fly = fly;
    this.vel.set(0, 0, 0);
    this.pos.set(x, y ?? this.standingHeight(x, z), z);
    this.lookYaw = yaw ?? this.yaw;
    this.lookPitch = pitch;
    this.camera.fov = 68;
    this.camera.near = 0.15;
    this.camera.updateProjectionMatrix();
    this.blend = { t: 0, from: this.camera.position.clone(), q: this.camera.quaternion.clone() };
    this.onModeChange?.();
  }

  enterOrbit({ target, yaw, pitch, dist, instant } = {}) {
    if (this.mode === 'walk') {
      this.target.set(this.pos.x, 0, this.pos.z);
      this.goal.copy(this.target);
      this.dist = 60; this.pitch = 0.2; this.yaw = this.lookYaw;
      this.goalYaw = this.yaw;
      this.goalDist = dist ?? 900;
      this.goalPitch = pitch ?? 0.6;
    }
    document.exitPointerLock?.();
    this.mode = 'orbit';
    this.boat = null;
    this.tour = null;
    if (target) this.goal.set(target[0], target[1], target[2]);
    if (yaw !== undefined) this.goalYaw = this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    if (pitch !== undefined) this.goalPitch = pitch;
    if (dist !== undefined) this.goalDist = dist;
    if (instant) { this.target.copy(this.goal); this.yaw = this.goalYaw; this.pitch = this.goalPitch; this.dist = this.goalDist; }
    this.camera.fov = 46;
    this.camera.updateProjectionMatrix();
    this.onModeChange?.();
  }

  // 寻找可站立高度（避开屋顶内部）
  standingHeight(x, z) {
    let y = Math.max(0, this.world.floorAt(x, z));
    const s = this.world.solidsAt(x, z, this.spans);
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < s.length; i += 2) if (s[i] < y + HEIGHT && s[i + 1] > y) y = s[i + 1];
    }
    return y;
  }

  board(boat) {
    this.boat = boat;
    // 站到行进方向一端的露天甲板上
    this.deck = new THREE.Vector2(boat.dir * 13.3, 1.6);
    this.lookYaw = -boat.heading - Math.PI / 2 + (boat.dir < 0 ? Math.PI : 0);
    this.lastHeading = undefined;
    this.blend = null;
    this.lookPitch = 0;
    this.fly = false;
    this.onModeChange?.();
  }

  leaveBoat() {
    const b = this.boat;
    if (!b) return false;
    // 寻找最近的岸
    let best = null;
    for (let r = 8; r <= 70 && !best; r += 2) {
      for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r;
        if (this.world.typeAt(x, z) !== 0 && this.world.typeAt(x + 1, z + 1) !== 0) { best = [x, z]; break; }
      }
    }
    if (!best) return false;
    this.boat = null;
    this.pos.set(best[0], this.standingHeight(best[0], best[1]), best[1]);
    this.vel.set(0, 0, 0);
    this.onModeChange?.();
    return true;
  }

  // ---------------------------------------------------------------- 更新
  collides(x, y, z) {
    for (const [dx, dz] of [[-RADIUS, -RADIUS], [RADIUS, -RADIUS], [-RADIUS, RADIUS], [RADIUS, RADIUS]]) {
      const s = this.world.solidsAt(x + dx, z + dz, this.spans);
      for (let i = 0; i < s.length; i += 2) if (s[i] < y + HEIGHT && s[i + 1] > y + 0.02) return s[i + 1];
    }
    return null;
  }

  floorUnder(x, y, z) {
    let floor = -100;
    for (const [dx, dz] of [[-RADIUS, -RADIUS], [RADIUS, -RADIUS], [-RADIUS, RADIUS], [RADIUS, RADIUS]]) {
      const g = this.world.floorAt(x + dx, z + dz);
      if (g <= y + STEP) floor = Math.max(floor, g);
      const s = this.world.solidsAt(x + dx, z + dz, this.spans);
      for (let i = 0; i < s.length; i += 2) if (s[i + 1] <= y + STEP) floor = Math.max(floor, s[i + 1]);
    }
    return floor;
  }

  walk(dt) {
    const k = this.keys;
    let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - this.touchMove.y;
    let r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + this.touchMove.x;
    const len = Math.hypot(f, r);
    if (len > 1) { f /= len; r /= len; }
    const sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    const s = Math.sin(this.lookYaw), c = Math.cos(this.lookYaw);
    let wx = -s * f + c * r, wz = -c * f - s * r;

    if (this.boat) {
      // 甲板上小范围走动
      const b = this.boat;
      const h = b.heading, ch = Math.cos(h), sh = Math.sin(h);
      const speed = 3 * dt;
      this.deck.x = clamp(this.deck.x + (wx * ch + wz * sh) * speed, -13.9, 13.9);
      this.deck.y = clamp(this.deck.y + (-wx * sh + wz * ch) * speed, -3.95, 3.95);
      // 绕开中部船舱，只能走两侧舷道
      if (Math.abs(this.deck.x) < 7.4 && Math.abs(this.deck.y) < 3.65) this.deck.y = this.deck.y < 0 ? -3.65 : 3.65;
      this.pos.set(b.x + this.deck.x * ch - this.deck.y * sh, 5.25 + b.bob, b.z + this.deck.x * sh + this.deck.y * ch);
      if (this.lastHeading !== undefined) this.lookYaw -= Math.atan2(Math.sin(h - this.lastHeading), Math.cos(h - this.lastHeading));
      this.lastHeading = h;
      return;
    }
    this.lastHeading = undefined;

    if (this.fly) {
      const speed = sprint ? 160 : 32;
      const vy = (k.has('Space') || k.has('KeyE') ? 1 : 0) - (k.has('KeyC') || k.has('KeyQ') ? 1 : 0);
      const cp = Math.cos(this.lookPitch), sp = Math.sin(this.lookPitch);
      const tx = (-s * cp * f + c * r) * speed, tz = (-c * cp * f - s * r) * speed, ty = (sp * f + vy) * speed;
      this.vel.lerp(new THREE.Vector3(tx, ty, tz), damp(dt, 6));
      const nx = this.pos.x + this.vel.x * dt, ny = Math.max(0.4, this.pos.y + this.vel.y * dt), nz = this.pos.z + this.vel.z * dt;
      if (this.collides(nx, ny, this.pos.z) === null) this.pos.x = nx; else this.vel.x = 0;
      if (this.collides(this.pos.x, ny, this.pos.z) === null) this.pos.y = Math.min(1500, ny); else this.vel.y = 0;
      if (this.collides(this.pos.x, this.pos.y, nz) === null) this.pos.z = nz; else this.vel.z = 0;
      const g = this.world.floorAt(this.pos.x, this.pos.z);
      if (this.pos.y < g) this.pos.y = g;
    } else {
      const speed = sprint ? 11 : 3.4;
      const a = damp(dt, this.ground ? 12 : 2);
      this.vel.x += (wx * speed - this.vel.x) * a;
      this.vel.z += (wz * speed - this.vel.z) * a;
      this.vel.y -= 20 * dt;
      if (k.has('Space') && this.ground) { this.vel.y = 7.2; this.ground = false; }
      const move = (axis, d) => {
        const n = this.pos.clone();
        n[axis] += d;
        const top = this.collides(n.x, n.y, n.z);
        if (top === null) {
          if (this.world.floorAt(n.x, n.z) <= -100 && this.floorUnder(n.x, n.y, n.z) < -1) return; // 不落海
          this.pos[axis] = n[axis];
        } else if (top - this.pos.y <= STEP && this.ground && this.collides(n.x, top, n.z) === null) {
          this.pos[axis] = n[axis];
          this.pos.y = top;
        } else this.vel[axis] = 0;
      };
      const steps = Math.ceil(Math.max(Math.abs(this.vel.x), Math.abs(this.vel.z)) * dt / 0.3) || 1;
      for (let i = 0; i < steps; i++) { move('x', (this.vel.x * dt) / steps); move('z', (this.vel.z * dt) / steps); }
      const floor = this.floorUnder(this.pos.x, this.pos.y, this.pos.z);
      let ny = this.pos.y + this.vel.y * dt;
      if (this.vel.y > 0 && this.collides(this.pos.x, ny, this.pos.z) !== null) { this.vel.y = 0; ny = this.pos.y; }
      if (ny <= floor) { ny = floor; this.vel.y = 0; this.ground = true; }
      else if (this.ground && this.vel.y <= 0 && ny - floor < STEP) { ny = floor; this.vel.y = 0; }
      else this.ground = false;
      this.pos.y = ny;
      if (this.pos.y < -5) this.pos.y = this.standingHeight(this.pos.x, this.pos.z);
      if (this.ground) this.bob += Math.hypot(this.vel.x, this.vel.z) * dt * 1.9;
    }
    this.pos.x = clamp(this.pos.x, -HALF + 2, HALF - 2);
    this.pos.z = clamp(this.pos.z, -HALF + 2, HALF - 2);
  }

  update(dt) {
    const cam = this.camera;
    if (this.tour) this.tourStep(dt);
    else if (this.mode === 'orbit') {
      this.idle += dt;
      if (this.autoRotate && this.idle > 4) this.goalYaw += dt * 0.035;
      const k = this.keys;
      const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
      const r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
      if (f || r) {
        const sp = this.dist * dt * (k.has('ShiftLeft') ? 1.6 : 0.6);
        this.goal.x += (-Math.sin(this.yaw) * f + Math.cos(this.yaw) * r) * sp;
        this.goal.z += (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * r) * sp;
      }
      this.goalYaw += ((k.has('KeyQ') ? 1 : 0) - (k.has('KeyE') ? 1 : 0)) * dt * 1.2;
      this.goal.x = clamp(this.goal.x, -3600, 3600);
      this.goal.z = clamp(this.goal.z, -3600, 3600);
      this.goal.y = Math.max(0, this.goal.y);
      const a = damp(dt, 7);
      this.target.lerp(this.goal, a);
      this.yaw += (this.goalYaw - this.yaw) * a;
      this.pitch += (this.goalPitch - this.pitch) * a;
      this.dist = Math.exp(Math.log(this.dist) + (Math.log(this.goalDist) - Math.log(this.dist)) * a);
      this.placeOrbit(this.target, this.yaw, this.pitch, this.dist);
    } else {
      this.walk(dt);
      const bobY = this.fly || this.boat || !this.ground ? 0 : Math.sin(this.bob * 2) * 0.035;
      cam.position.set(this.pos.x, this.pos.y + EYE + bobY, this.pos.z);
      cam.rotation.set(this.lookPitch, this.lookYaw, 0, 'YXZ');
      if (this.blend) {
        this.blend.t += dt / 1.6;
        const t = Math.min(1, this.blend.t), e = t * t * (3 - 2 * t);
        cam.position.lerpVectors(this.blend.from, cam.position, e);
        cam.quaternion.slerpQuaternions(this.blend.q, cam.quaternion.clone(), e);
        if (t >= 1) this.blend = null;
      }
    }
    const near = this.mode === 'walk' ? (this.fly ? 0.5 : 0.15) : clamp(this.dist * 0.006, 1, 25);
    if (Math.abs(cam.near - near) > near * 0.1) { cam.near = near; cam.updateProjectionMatrix(); }
  }

  placeOrbit(t, yaw, pitch, dist) {
    const cp = Math.cos(pitch);
    const cam = this.camera;
    cam.position.set(t.x + Math.sin(yaw) * cp * dist, t.y + Math.sin(pitch) * dist, t.z + Math.cos(yaw) * cp * dist);
    const ground = Math.max(1.5, this.world.builder.heightAt(cam.position.x, cam.position.z) + 6);
    if (cam.position.y < ground) cam.position.y = ground;
    cam.lookAt(t);
  }

  // 电影运镜：[相机位置, 注视点, 秒, 说明]
  startTour(shots, onShot) {
    if (this.mode === 'walk') this.enterOrbit();
    this.tour = { shots, i: 0, t: 0, onShot };
    onShot?.(shots[0]);
    this.camera.fov = 42;
    this.camera.updateProjectionMatrix();
    this.onModeChange?.();
  }

  stopTour() {
    if (!this.tour) return;
    const onShot = this.tour.onShot;
    this.tour = null;
    onShot?.(null);
    // 从当前机位无缝回到沙盘视角
    const d = new THREE.Vector3();
    this.camera.getWorldDirection(d);
    const dist = clamp(this.camera.position.y / Math.max(0.15, -d.y), 200, 3000);
    const t = this.camera.position.clone().addScaledVector(d, dist);
    const rel = this.camera.position.clone().sub(t);
    this.target.copy(t); this.goal.copy(t);
    this.dist = this.goalDist = rel.length();
    this.yaw = this.goalYaw = Math.atan2(rel.x, rel.z);
    this.pitch = this.goalPitch = clamp(Math.asin(rel.y / rel.length()), 0.06, 1.5);
    this.camera.fov = 46;
    this.camera.updateProjectionMatrix();
    this.onModeChange?.();
  }

  tourStep(dt) {
    const tour = this.tour;
    const shot = tour.shots[tour.i];
    tour.t += dt;
    const u = Math.min(1, tour.t / shot.dur);
    const e = u * u * (3 - 2 * u) * 0.35 + u * 0.65;
    const p = new THREE.Vector3(...shot.from).lerp(new THREE.Vector3(...shot.to), e);
    const l = new THREE.Vector3(...shot.look).lerp(new THREE.Vector3(...(shot.lookTo || shot.look)), e);
    this.camera.position.copy(p);
    this.camera.lookAt(l);
    this.target.set(l.x, 0, l.z);
    this.dist = p.distanceTo(l);
    if (tour.t >= shot.dur) {
      tour.i = (tour.i + 1) % tour.shots.length;
      tour.t = 0;
      tour.onShot?.(tour.shots[tour.i]);
    }
  }
}
