// 渲染管线：阴影级联 → 水面倒影 → HDR 主场景 → AO → 泛光 → 调色输出
import * as THREE from 'three';
import { FULLSCREEN_VS, COMMON } from './glsl.js';

export const QUALITY = {
  low: { name: '流畅', scale: 0.72, dpr: 1, msaa: 0, shadow: 2048, reflect: 0.25, ssao: false, lod0: 240, lod1: 1200, traffic: 1200 },
  medium: { name: '均衡', scale: 1, dpr: 1, msaa: 0, shadow: 2048, reflect: 0.4, ssao: false, lod0: 420, lod1: 2100, traffic: 2200 },
  high: { name: '精细', scale: 1, dpr: 1.25, msaa: 4, shadow: 4096, reflect: 0.5, ssao: true, lod0: 640, lod1: 3600, traffic: 3200 },
  ultra: { name: '极致', scale: 1, dpr: 2, msaa: 4, shadow: 4096, reflect: 0.75, ssao: true, lod0: 950, lod1: 6000, traffic: 4200 },
};

// 图层：0 实体（主画面/倒影/阴影） 1 仅主画面 2 天空 3 发光体（主画面/倒影）
export const LAYER = { SOLID: 0, MAIN: 1, SKY: 2, GLOW: 3 };

const pass = (fragmentShader, uniforms, defines = {}) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN_VS, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false,
});

const DOWN_FS = /* glsl */ `
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uThreshold;
vec3 tap(vec2 o) {
  vec3 c = texture(uTex, vUv + o * uTexel).rgb;
  return any(isnan(c)) ? vec3(0.0) : min(c, vec3(40.0));
}
void main() {
  vec3 c = tap(vec2(0.0)) * 0.25;
  c += (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.125;
  c += (tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0)) + tap(vec2(0.0, 2.0))) * 0.0625;
  if (uThreshold > 0.0) {
    float l = max(c.r, max(c.g, c.b));
    float soft = clamp(l - uThreshold + 0.5, 0.0, 1.0);
    soft = soft * soft * 0.5;
    c *= max(soft, l - uThreshold) / max(l, 1e-4);
  }
  outColor = vec4(c, 1.0);
}
`;

const UP_FS = /* glsl */ `
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform sampler2D uTex, uBase;
uniform vec2 uTexel;
void main() {
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++)
      c += texture(uTex, vUv + vec2(x, y) * uTexel).rgb * float((2 - abs(x)) * (2 - abs(y))) / 16.0;
  outColor = vec4(texture(uBase, vUv).rgb + c * 0.82, 1.0);
}
`;

const AO_FS = /* glsl */ `
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform sampler2D uDepth;
uniform mat4 uProj, uInvProj;
uniform vec2 uTexel;
vec3 viewPos(vec2 uv) {
  float d = texture(uDepth, uv).x;
  vec4 p = uInvProj * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
void main() {
  float d = texture(uDepth, vUv).x;
  if (d >= 1.0) { outColor = vec4(1.0); return; }
  vec3 p = viewPos(vUv);
  float dist = -p.z;
  if (dist > 900.0) { outColor = vec4(1.0); return; }
  vec3 px = viewPos(vUv + vec2(uTexel.x, 0.0)) - p, mx = p - viewPos(vUv - vec2(uTexel.x, 0.0));
  vec3 py = viewPos(vUv + vec2(0.0, uTexel.y)) - p, my = p - viewPos(vUv - vec2(0.0, uTexel.y));
  vec3 n = normalize(cross(abs(px.z) < abs(mx.z) ? px : mx, abs(py.z) < abs(my.z) ? py : my));
  float radius = clamp(dist * 0.02, 0.8, 7.0);
  float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831;
  float occ = 0.0;
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + 0.5) / 12.0;
    float a = a0 + float(i) * 2.39996;
    vec3 dir = vec3(cos(a) * sqrt(1.0 - k * k * 0.8), sin(a) * sqrt(1.0 - k * k * 0.8), 0.0);
    vec3 t = normalize(dir + n * (0.35 + k));
    vec3 sp = p + t * radius * (0.15 + 0.85 * k * k);
    vec4 cp = uProj * vec4(sp, 1.0);
    vec2 uv = cp.xy / cp.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) continue;
    float sz = viewPos(uv).z;
    float diff = sz - sp.z;
    occ += step(0.05 + dist * 0.0015, diff) * smoothstep(1.0, 0.0, (diff - radius) / radius);
  }
  float ao = 1.0 - occ / 12.0 * 1.15;
  ao = mix(ao, 1.0, smoothstep(450.0, 900.0, dist));
  outColor = vec4(clamp(ao, 0.0, 1.0), dist / 900.0, 0.0, 1.0);
}
`;

const COMPOSITE_FS = /* glsl */ `
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform sampler2D uScene, uBloom, uRays, uAO, uBlur;
uniform vec2 uTexel, uAoTexel, uSunScreen;
uniform float uExposure, uBloomAmt, uRaysAmt, uAoOn, uTilt, uAspect;
${COMMON}
vec3 aces(vec3 v) {
  const mat3 i = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 o = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  v = i * v;
  v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
  return clamp(o * v, 0.0, 1.0);
}
void main() {
  vec2 uv = vUv;
  // 雨滴挂在镜头上
  if (uRain > 0.05) {
    vec2 g = uv * vec2(uAspect, 1.0) * 9.0;
    g.y += floor(uTime * 0.6 + hash12(floor(g)) * 7.0) * 0.37;
    vec2 cell = floor(g);
    vec2 f = fract(g) - 0.5 - (vec2(hash12(cell), hash12(cell + 9.0)) - 0.5) * 0.6;
    float r = 0.05 + 0.13 * hash12(cell + 3.0);
    float drop = smoothstep(r, r * 0.6, length(f)) * step(1.0 - 0.14 * uRain, hash12(cell + 5.0));
    uv -= f * drop * 0.09;
  }
  vec2 cc = uv - 0.5;
  vec2 ab = cc * dot(cc, cc) * 0.004;
  vec3 col = vec3(texture(uScene, uv - ab).r, texture(uScene, uv).g, texture(uScene, uv + ab).b);
  if (uAoOn > 0.5) {
    float ao = 0.0, w = 0.0, z0 = texture(uAO, uv).g;
    for (int y = -2; y < 2; y++)
      for (int x = -2; x < 2; x++) {
        vec2 s = texture(uAO, uv + (vec2(x, y) + 0.5) * uAoTexel).rg;
        float k = max(0.0, 1.0 - abs(s.g - z0) * 90.0) + 0.001;
        ao += s.r * k; w += k;
      }
    ao /= w;
    float lum = dot(col, vec3(0.3, 0.55, 0.15));
    col *= mix(ao, 1.0, smoothstep(0.8, 2.0, lum));
  }
  if (uTilt > 0.0) { // 移轴微缩效果
    float k = smoothstep(0.08, 0.42, abs(uv.y - 0.47)) * uTilt;
    vec3 blur = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398;
      blur += texture(uBlur, uv + vec2(cos(a), sin(a)) * uTexel * 9.0 * k).rgb;
    }
    col = mix(col, blur / 8.0, min(1.0, k * 1.4));
  }
  col += texture(uBloom, uv).rgb * uBloomAmt;
  if (uRaysAmt > 0.001) { // 晨昏光束
    vec2 delta = (uSunScreen - uv) / 36.0;
    vec2 p = uv + delta * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 acc = vec3(0.0);
    float w = 1.0;
    for (int i = 0; i < 36; i++) {
      acc += texture(uRays, clamp(p, vec2(0.0), vec2(1.0))).rgb * w;
      w *= 0.95;
      p += delta;
    }
    vec2 off = (uSunScreen - uv) * vec2(uAspect, 1.0);
    col += acc / 18.0 * uRaysAmt * exp(-dot(off, off) * 1.4);
  }
  col = aces(col * uExposure * 1.12);
  // 调色：冷暗部、暖高光
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, 1.08 + 0.1 * uNight);
  col += vec3(-0.006, 0.002, 0.014) * (1.0 - smoothstep(0.0, 0.35, l));
  col *= mix(vec3(1.0), vec3(1.035, 1.0, 0.95), smoothstep(0.35, 0.95, l));
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.18);
  col *= 1.0 - 0.34 * pow(dot(cc * vec2(1.0, 0.9), cc) * 2.0, 1.5);
  col += (hash12(gl_FragCoord.xy + fract(uTime) * 317.0) - 0.5) * (0.014 + 0.012 * uNight);
  outColor = vec4(col, 1.0);
}
`;

const FXAA_FS = /* glsl */ `
layout(location = 0) out vec4 outColor;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
void main() {
  vec3 m = texture(uTex, vUv).rgb;
  float nw = lum(texture(uTex, vUv + vec2(-1.0, -1.0) * uTexel).rgb), ne = lum(texture(uTex, vUv + vec2(1.0, -1.0) * uTexel).rgb);
  float sw = lum(texture(uTex, vUv + vec2(-1.0, 1.0) * uTexel).rgb), se = lum(texture(uTex, vUv + vec2(1.0, 1.0) * uTexel).rgb);
  float lm = lum(m), lo = min(lm, min(min(nw, ne), min(sw, se))), hi = max(lm, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(0.03, hi * 0.12)) { outColor = vec4(m, 1.0); return; }
  vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * uTexel;
  vec3 a = 0.5 * (texture(uTex, vUv + dir * -0.1667).rgb + texture(uTex, vUv + dir * 0.1667).rgb);
  vec3 b = a * 0.5 + 0.25 * (texture(uTex, vUv - dir * 0.5).rgb + texture(uTex, vUv + dir * 0.5).rgb);
  float lb = lum(b);
  outColor = vec4(lb < lo || lb > hi ? a : b, 1.0);
}
`;

export class Engine {
  constructor(canvas, env) {
    this.env = env;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.autoClear = false;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.info.autoReset = false;
    const gl = r.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
    this.autoQuality = matchMedia('(pointer: coarse)').matches || /swiftshader|llvmpipe|software/i.test(this.gpu) ? 'low' : /nvidia|geforce|radeon|amd|apple|quadro|tesla|arc/i.test(this.gpu) ? 'high' : 'medium';

    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = true;
    this.camera = new THREE.PerspectiveCamera(50, 1, 2, 60000);
    this.camera.layers.enableAll();
    this.mirror = new THREE.PerspectiveCamera();
    this.mirror.layers.set(LAYER.SOLID);
    this.mirror.layers.enable(LAYER.SKY);
    this.mirror.layers.enable(LAYER.GLOW);

    const u = env.uniforms;
    this.shared = {
      ...u,
      uShadowNear: { value: null }, uShadowFar: { value: null }, uShadowNearM: { value: new THREE.Matrix4() }, uShadowFarM: { value: new THREE.Matrix4() },
      uShadowOn: { value: 1 }, uShadowNearTexel: { value: 1 / 2048 }, uShadowFarTexel: { value: 1 / 4096 },
      uLightMap: { value: null }, uScreenTex: { value: null }, uHalf: { value: 3456 }, uClockHour: { value: 17 },
    };
    this.reflection = { uReflection: { value: null }, uReflMatrix: { value: new THREE.Matrix4() }, uReflOn: { value: 1 } };
    this.invVP = { value: new THREE.Matrix4() };

    this.shadowCams = [new THREE.OrthographicCamera(), new THREE.OrthographicCamera()];
    for (const c of this.shadowCams) c.layers.set(LAYER.SOLID);
    this.farShadow = { center: new THREE.Vector3(1e9, 0, 0), radius: 0, sun: new THREE.Vector3(), age: 0 };

    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(tri);
    this.quad.frustumCulled = false;
    this.quadCam = new THREE.Camera();

    const v2 = () => ({ value: new THREE.Vector2() });
    this.mDown = pass(DOWN_FS, { uTex: { value: null }, uTexel: v2(), uThreshold: { value: 0 } });
    this.mUp = pass(UP_FS, { uTex: { value: null }, uBase: { value: null }, uTexel: v2() });
    this.mAo = pass(AO_FS, { uDepth: { value: null }, uProj: { value: new THREE.Matrix4() }, uInvProj: { value: new THREE.Matrix4() }, uTexel: v2() });
    this.mComp = pass(COMPOSITE_FS, {
      ...u, uScene: { value: null }, uBloom: { value: null }, uRays: { value: null }, uAO: { value: null }, uBlur: { value: null },
      uTexel: v2(), uAoTexel: v2(), uSunScreen: v2(), uExposure: { value: 1 }, uBloomAmt: { value: 0.5 }, uRaysAmt: { value: 0 }, uAoOn: { value: 0 }, uTilt: { value: 0 }, uAspect: { value: 1 },
    });
    this.mFxaa = pass(FXAA_FS, { uTex: { value: null }, uTexel: v2() });
    this.tilt = 0;
    this.dynScale = 1;
    this.targets = [];
  }

  setDepthMaterial(m) {
    this.depthMat = m;
    m.colorWrite = false;
  }

  setQuality(name) {
    this.qualityName = name;
    this.q = QUALITY[name];
    this.dynScale = 1;
    for (const rt of [this.nearRT, this.farRT]) rt?.dispose();
    const shadowRT = (size) => {
      const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true });
      rt.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      rt.depthTexture.compareFunction = THREE.LessEqualCompare;
      rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.LinearFilter;
      return rt;
    };
    this.nearRT = shadowRT(2048);
    this.farRT = shadowRT(this.q.shadow);
    this.shared.uShadowNear.value = this.nearRT.depthTexture;
    this.shared.uShadowFar.value = this.farRT.depthTexture;
    this.shared.uShadowNearTexel.value = 1 / 2048;
    this.shared.uShadowFarTexel.value = 1 / this.q.shadow;
    this.farShadow.center.set(1e9, 0, 0);
    this.resize();
  }

  resize() {
    const q = this.q;
    const w = window.innerWidth, h = window.innerHeight;
    const k = Math.min(window.devicePixelRatio || 1, q.dpr) * q.scale * this.dynScale;
    const W = Math.max(64, Math.round(w * k)), H = Math.max(64, Math.round(h * k));
    this.width = W; this.height = H;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    for (const t of this.targets) t.dispose();
    this.targets = [];
    const rt = (tw, th, opts = {}) => {
      const t = new THREE.WebGLRenderTarget(Math.max(1, tw | 0), Math.max(1, th | 0), { type: THREE.HalfFloatType, depthBuffer: false, ...opts });
      this.targets.push(t);
      return t;
    };
    this.hdr = rt(W, H, { depthBuffer: true, samples: q.msaa });
    this.hdr.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    this.refl = rt(W * q.reflect, H * q.reflect, { depthBuffer: true });
    this.reflection.uReflection.value = this.refl.texture;
    this.down = [];
    this.up = [];
    for (let i = 0, s = 2; i < 6; i++, s *= 2) {
      this.down.push(rt(W / s, H / s));
      if (i < 5) this.up.push(rt(W / s, H / s));
    }
    this.blur = [rt(W / 2, H / 2), rt(W / 4, H / 4)];
    this.aoRT = rt(W / 2, H / 2, { type: THREE.UnsignedByteType });
    this.aoRT.texture.minFilter = this.aoRT.texture.magFilter = THREE.NearestFilter;
    this.ldr = rt(W, H, { type: THREE.UnsignedByteType });
  }

  draw(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.quadCam);
  }

  renderShadow(i, rt, center, radius) {
    const cam = this.shadowCams[i];
    const dir = this.env.uniforms.uSunDir.value.clone();
    dir.y = Math.max(dir.y, 0.09);
    dir.normalize();
    const x = new THREE.Vector3(0, 1, 0).cross(dir).normalize(), y = dir.clone().cross(x);
    const texel = (radius * 2) / rt.width;
    const c = center.clone();
    const cx = c.dot(x), cy = c.dot(y);
    c.addScaledVector(x, Math.round(cx / texel) * texel - cx).addScaledVector(y, Math.round(cy / texel) * texel - cy);
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.near = 10;
    cam.far = 9000;
    cam.position.copy(c).addScaledVector(dir, 4500);
    cam.up.copy(y);
    cam.lookAt(c);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const bias = 0.35 / (cam.far - cam.near);
    const m = i === 0 ? this.shared.uShadowNearM.value : this.shared.uShadowFarM.value;
    m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5 - bias, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    this.renderer.setRenderTarget(rt);
    this.renderer.clear(false, true, false);
    this.renderer.render(this.scene, cam);
  }

  shadows(focus, viewDist) {
    const sunUp = this.env.uniforms.uSunColor.value.length() > 0.03;
    this.shared.uShadowOn.value = sunUp ? 1 : 0;
    if (!sunUp) return;
    const cam = this.camera;
    const ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    ahead.y = 0;
    ahead.normalize();
    this.scene.overrideMaterial = this.depthMat;
    // 近级联：相机前方；远级联：随视距扩大，变化不大时复用
    const near = viewDist < 420;
    const nearCenter = near ? cam.position.clone().addScaledVector(ahead, 90) : focus.clone();
    nearCenter.y = Math.min(nearCenter.y, focus.y + 20);
    this.renderShadow(0, this.nearRT, nearCenter, near ? 130 : THREE.MathUtils.clamp(viewDist * 0.28, 130, 700));
    const radius = THREE.MathUtils.clamp(viewDist * 0.95, 900, 3900);
    const f = this.farShadow;
    const sun = this.env.uniforms.uSunDir.value;
    f.age++;
    if (f.center.distanceTo(focus) > radius * 0.06 || Math.abs(radius - f.radius) > f.radius * 0.1 || f.sun.distanceTo(sun) > 0.006 || f.age > 40) {
      f.center.copy(focus);
      f.radius = radius;
      f.sun.copy(sun);
      f.age = 0;
      this.renderShadow(1, this.farRT, focus, radius);
    }
    this.scene.overrideMaterial = null;
  }

  renderReflection() {
    const cam = this.camera, m = this.mirror;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    m.position.set(cam.position.x, -cam.position.y, cam.position.z);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(m.position.x + fwd.x, m.position.y - fwd.y, m.position.z + fwd.z);
    m.projectionMatrix.copy(cam.projectionMatrix);
    m.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    m.updateMatrixWorld();
    this.reflection.uReflMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    this.invVP.value.multiplyMatrices(m.matrixWorld, m.projectionMatrixInverse);
    // 斜近裁剪面：把近平面对齐水面以剔除水下部分（不用 discard，保住提前深度测试）
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.15).applyMatrix4(m.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = m.projectionMatrix.elements;
    const corner = new THREE.Vector4((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    clip.multiplyScalar(2 / clip.dot(corner));
    p[2] = clip.x; p[6] = clip.y; p[10] = clip.z + 1; p[14] = clip.w;
    this.renderer.setRenderTarget(this.refl);
    this.renderer.clear();
    this.renderer.render(this.scene, m);
  }

  render(dt, focus, viewDist) {
    const r = this.renderer, env = this.env, q = this.q;
    r.info.reset();
    const cam = this.camera;
    cam.updateMatrixWorld();
    this.shared.uClockHour.value = env.hour;
    this.shadows(focus, viewDist);
    this.renderReflection();

    this.invVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    r.setRenderTarget(this.hdr);
    r.clear();
    r.render(this.scene, cam);

    if (q.ssao) {
      const a = this.mAo.uniforms;
      a.uDepth.value = this.hdr.depthTexture;
      a.uProj.value.copy(cam.projectionMatrix);
      a.uInvProj.value.copy(cam.projectionMatrixInverse);
      a.uTexel.value.set(1 / this.width, 1 / this.height);
      this.draw(this.mAo, this.aoRT);
    }

    let src = this.hdr.texture;
    const d = this.mDown.uniforms;
    for (let i = 0; i < 6; i++) {
      d.uTex.value = src;
      d.uTexel.value.set(1 / (this.width >> i), 1 / (this.height >> i));
      d.uThreshold.value = i === 0 ? 1.15 : 0;
      this.draw(this.mDown, this.down[i]);
      src = this.down[i].texture;
    }
    const up = this.mUp.uniforms;
    for (let i = 4; i >= 0; i--) {
      const from = i === 4 ? this.down[5] : this.up[i + 1];
      up.uTex.value = from.texture;
      up.uBase.value = this.down[i].texture;
      up.uTexel.value.set(1 / from.width, 1 / from.height);
      this.draw(this.mUp, this.up[i]);
    }

    const c = this.mComp.uniforms;
    if (this.tilt > 0) {
      let s = this.hdr.texture;
      for (let i = 0; i < 2; i++) {
        d.uTex.value = s;
        d.uTexel.value.set(1 / (this.width >> i), 1 / (this.height >> i));
        d.uThreshold.value = 0;
        this.draw(this.mDown, this.blur[i]);
        s = this.blur[i].texture;
      }
    }
    const sunDir = env.uniforms.uSkyDir.value;
    const sp = cam.position.clone().addScaledVector(sunDir, 10000).project(cam);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const facing = fwd.dot(sunDir);
    const low = 1 - THREE.MathUtils.smoothstep(sunDir.y, 0.15, 0.55);
    const visible = THREE.MathUtils.smoothstep(sunDir.y, -0.06, 0.05);
    c.uSunScreen.value.set(sp.x * 0.5 + 0.5, sp.y * 0.5 + 0.5);
    c.uRaysAmt.value = Math.max(0, facing - 0.3) * low * visible * env.w.dim * 0.24;
    c.uScene.value = this.hdr.texture;
    c.uBloom.value = this.up[0].texture;
    c.uRays.value = this.down[1].texture;
    c.uBlur.value = this.blur[1].texture;
    c.uTilt.value = this.tilt;
    c.uAO.value = this.aoRT.texture;
    c.uAoOn.value = q.ssao ? 1 : 0;
    c.uAoTexel.value.set(1 / this.aoRT.width, 1 / this.aoRT.height);
    c.uTexel.value.set(1 / this.width, 1 / this.height);
    c.uExposure.value = env.exposure + (1 - env.exposure) * env.uniforms.uTwin.value;
    c.uBloomAmt.value = 0.16 + 0.12 * env.uniforms.uNight.value;
    c.uAspect.value = cam.aspect;
    if (q.msaa) this.draw(this.mComp, null);
    else {
      this.draw(this.mComp, this.ldr);
      this.mFxaa.uniforms.uTex.value = this.ldr.texture;
      this.mFxaa.uniforms.uTexel.value.set(1 / this.width, 1 / this.height);
      this.draw(this.mFxaa, null);
    }

    // 帧率过低时自动降低渲染分辨率
    this.acc = (this.acc || 0) + dt;
    this.frames = (this.frames || 0) + 1;
    if (this.acc > 2.5) {
      const fps = this.frames / this.acc;
      this.fps = fps;
      this.acc = 0;
      this.frames = 0;
      if (!this.lockScale && !document.hidden) {
        const prev = this.dynScale;
        if (fps < 27 && this.dynScale > 0.6) this.dynScale = Math.max(0.6, this.dynScale - 0.12);
        else if (fps > 52 && this.dynScale < 1) this.dynScale = Math.min(1, this.dynScale + 0.1);
        if (prev !== this.dynScale) this.resize();
      }
    }
  }
}
