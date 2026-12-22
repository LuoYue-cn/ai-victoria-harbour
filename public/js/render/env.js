// 昼夜、天气与全局光照参数。所有材质共享同一组 uniforms
import * as THREE from 'three';

const DAY_OF_YEAR = 356; // 冬至前后，香港冬季低角度阳光
const LAT = (22.3 * Math.PI) / 180;
const DEC = (-23.44 * Math.PI) / 180 * Math.cos(((DAY_OF_YEAR + 10) / 365) * Math.PI * 2);

export function sunDirection(hour, out = new THREE.Vector3()) {
  const H = ((hour - 12.25) * 15 * Math.PI) / 180;
  const sinEl = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(H);
  const el = Math.asin(sinEl);
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(LAT) - Math.tan(DEC) * Math.cos(LAT)) + Math.PI;
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

const rgb = (r, g, b) => new THREE.Vector3(r, g, b);
// 按太阳高度角插值的关键帧：天顶、地平线、太阳光、光晕、环境天光、曝光
const KEYS = [
  [-18, rgb(0.004, 0.008, 0.024), rgb(0.022, 0.028, 0.055), rgb(0, 0, 0), rgb(0, 0, 0), rgb(0.05, 0.07, 0.13), 1.25],
  [-9, rgb(0.008, 0.02, 0.075), rgb(0.07, 0.07, 0.14), rgb(0, 0, 0), rgb(0.06, 0.02, 0.03), rgb(0.07, 0.10, 0.2), 1.2],
  [-4, rgb(0.03, 0.07, 0.22), rgb(0.34, 0.19, 0.25), rgb(0.0, 0.0, 0.0), rgb(0.55, 0.18, 0.08), rgb(0.16, 0.19, 0.36), 1.12],
  [0.5, rgb(0.09, 0.17, 0.42), rgb(0.86, 0.44, 0.28), rgb(1.1, 0.34, 0.08), rgb(1.1, 0.42, 0.14), rgb(0.4, 0.38, 0.55), 1.1],
  [7, rgb(0.13, 0.28, 0.6), rgb(0.86, 0.64, 0.46), rgb(2.7, 1.45, 0.62), rgb(0.9, 0.5, 0.22), rgb(0.56, 0.62, 0.82), 1.06],
  [18, rgb(0.1, 0.27, 0.66), rgb(0.62, 0.73, 0.86), rgb(2.9, 2.45, 1.9), rgb(0.45, 0.36, 0.24), rgb(0.74, 0.8, 0.98), 0.94],
  [50, rgb(0.07, 0.23, 0.64), rgb(0.55, 0.71, 0.9), rgb(2.9, 2.75, 2.5), rgb(0.3, 0.27, 0.22), rgb(0.74, 0.82, 1.0), 0.84],
];

export const WEATHER = {
  clear: { label: '晴朗', cloud: 0.28, fog: 0.000055, rain: 0, wind: 1, dim: 1 },
  cloudy: { label: '多云', cloud: 0.62, fog: 0.00009, rain: 0, wind: 1.6, dim: 0.66 },
  haze: { label: '薄雾', cloud: 0.4, fog: 0.00052, rain: 0, wind: 0.5, dim: 0.72 },
  rain: { label: '骤雨', cloud: 0.9, fog: 0.0003, rain: 0.65, wind: 2.2, dim: 0.34 },
  typhoon: { label: '八号风球', cloud: 1.0, fog: 0.00055, rain: 1.0, wind: 4.5, dim: 0.24 },
};

export class Environment {
  constructor() {
    this.hour = 16.9;
    this.speed = 0; // 游戏内小时 / 秒
    this.weather = 'clear';
    this.w = { ...WEATHER.clear };
    this.flash = 0;
    this.sun = new THREE.Vector3();
    const v = () => ({ value: new THREE.Vector3() });
    const f = (x = 0) => ({ value: x });
    this.uniforms = {
      uTime: f(), uSunDir: v(), uSunColor: v(), uSkyDir: v(), uZenith: v(), uHorizon: v(), uSunGlow: v(), uAmbient: v(), uBounce: v(),
      uNight: f(), uLights: f(), uFog: f(), uWet: f(), uRain: f(), uCloud: f(), uWind: f(1), uFlash: f(), uShow: f(), uTwin: f(),
    };
    this.exposure = 1;
    this.update(0);
  }

  update(dt) {
    this.hour = (this.hour + this.speed * dt + 24) % 24;
    const target = WEATHER[this.weather], k = dt > 0 ? 1 - Math.exp(-dt * 0.8) : 1;
    for (const key of ['cloud', 'fog', 'rain', 'wind', 'dim']) this.w[key] += (target[key] - this.w[key]) * k;
    const u = this.uniforms;
    u.uTime.value += dt;
    sunDirection(this.hour, this.sun);
    const el = (Math.asin(this.sun.y) * 180) / Math.PI;
    let i = 0;
    while (i < KEYS.length - 2 && el > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const t = THREE.MathUtils.clamp((el - a[0]) / (b[0] - a[0]), 0, 1);
    const lerp = (n, out) => out.lerpVectors(a[n], b[n], t);
    lerp(1, u.uZenith.value); lerp(2, u.uHorizon.value); lerp(3, u.uSunColor.value); lerp(4, u.uSunGlow.value); lerp(5, u.uAmbient.value);
    this.exposure = a[6] + (b[6] - a[6]) * t;
    u.uSunDir.value.copy(this.sun);
    u.uSkyDir.value.copy(this.sun);
    const night = THREE.MathUtils.smoothstep(-el, -2, 9);
    u.uNight.value = night;
    u.uLights.value = Math.max(THREE.MathUtils.smoothstep(-el, -4.5, 4), (1 - this.w.dim) * 0.55);
    // 夜间以月光作主光源
    if (el < -3) {
      const m = THREE.MathUtils.smoothstep(-el, 3, 8);
      u.uSunDir.value.set(-0.45, 0.62, -0.35).normalize();
      u.uSunColor.value.set(0.1, 0.15, 0.27).multiplyScalar(m);
    }
    // 阴雨天压暗天空并去饱和
    const dim = this.w.dim;
    const overcast = 1 - dim;
    for (const name of ['uZenith', 'uHorizon', 'uAmbient']) {
      const c = u[name].value;
      const g = (c.x * 0.3 + c.y * 0.55 + c.z * 0.15) * (name === 'uZenith' ? 1.7 : 0.82);
      c.x += (g * 0.93 - c.x) * overcast; c.y += (g - c.y) * overcast; c.z += (g * 1.1 - c.z) * overcast;
    }
    u.uSunColor.value.multiplyScalar(dim * dim);
    u.uSunGlow.value.multiplyScalar(dim * dim);
    u.uBounce.value.copy(u.uAmbient.value).multiplyScalar(0.46).addScaledVector(u.uSunColor.value, 0.09);
    u.uFog.value = this.w.fog;
    u.uRain.value = this.w.rain;
    u.uWet.value += (Math.min(1, this.w.rain * 1.4) - u.uWet.value) * (dt > 0 ? 1 - Math.exp(-dt * 0.5) : 1);
    u.uCloud.value = this.w.cloud;
    u.uWind.value = this.w.wind;
    // 闪电
    this.flash *= Math.exp(-dt * 7);
    if (this.w.rain > 0.5 && Math.random() < dt * 0.09 * this.w.rain) this.flash = 1;
    u.uFlash.value = this.flash * (0.5 + 0.5 * Math.sin(u.uTime.value * 47));
  }
}
