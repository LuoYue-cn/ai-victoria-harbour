// 各着色器共享的 GLSL 片段

export const COMMON = /* glsl */ `
uniform float uTime, uNight, uLights, uFog, uWet, uRain, uCloud, uWind, uFlash, uShow, uTwin;
uniform vec3 uSunDir, uSunColor, uSkyDir, uZenith, uHorizon, uSunGlow, uAmbient, uBounce;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    a *= 0.5;
  }
  return s;
}

vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uZenith, pow(h, 0.48));
  float s = max(dot(d, uSkyDir), 0.0);
  c += uSunGlow * (pow(s, 5.0) * 0.45 + pow(s, 48.0) * 0.6) * (1.0 - h * 0.6);
  // 夜间城市光污染
  c += vec3(0.085, 0.048, 0.034) * uNight * exp(-h * 7.0) * (1.0 + uCloud);
  c += vec3(0.5, 0.56, 0.75) * uFlash * (0.35 + 0.65 * h);
  if (uTwin > 0.001) c = mix(c, vec3(0.002, 0.008, 0.022) + vec3(0.004, 0.06, 0.1) * exp(-h * 9.0), uTwin);
  return c;
}

// 数字孪生：自维港中心向外扩散的扫描波
float scanWave(vec2 p) {
  float d = (length(p - vec2(0.0, 450.0)) - mod(uTime * 620.0, 7000.0)) / 55.0;
  return exp(-d * d);
}
float gridLine(vec2 p, float cell) {
  vec2 w = fwidth(p / cell);
  vec2 g = smoothstep(w * 1.5, vec2(0.0), abs(fract(p / cell - 0.5) - 0.5));
  return max(g.x, g.y) * (1.0 - smoothstep(0.15, 0.4, max(w.x, w.y)));
}
// 高度色带：蓝 → 青 → 黄 → 红
vec3 heightRamp(float h) {
  float t = clamp(sqrt(max(h, 0.0) / 320.0), 0.0, 1.0);
  vec3 c = mix(vec3(0.03, 0.1, 0.45), vec3(0.02, 0.55, 0.65), smoothstep(0.12, 0.38, t));
  c = mix(c, vec3(0.95, 0.72, 0.08), smoothstep(0.42, 0.66, t));
  return mix(c, vec3(1.0, 0.16, 0.12), smoothstep(0.72, 0.95, t));
}

vec3 applyFog(vec3 col, vec3 wpos) {
  vec3 v = wpos - cameraPosition;
  float dist = length(v);
  vec3 dir = v / max(dist, 1e-3);
  const float H = 320.0;
  float a = uFog * exp(-max(cameraPosition.y, 0.0) / H);
  float b = dir.y / H;
  float amount = a * (abs(b * dist) < 1e-3 ? dist : (1.0 - exp(-dist * b)) / b);
  float f = 1.0 - exp(-max(amount, 0.0));
  vec3 fc = skyColor(normalize(vec3(dir.x, max(dir.y, 0.0) * 0.4 + 0.015, dir.z)));
  return mix(col, fc, f);
}

// 周期脉冲的解析抗锯齿：x 以周期为单位，duty 占空比，w 像素覆盖宽度
float pulseInt(float x, float duty) { return floor(x) * duty + min(fract(x), duty); }
float pulse(float x, float duty, float w) {
  w = max(w, 1e-4);
  return clamp((pulseInt(x + 0.5 * w, duty) - pulseInt(x - 0.5 * w, duty)) / w, 0.0, 1.0);
}
`;

export const SHADOW = /* glsl */ `
uniform highp sampler2DShadow uShadowFar, uShadowNear;
uniform mat4 uShadowFarM, uShadowNearM;
uniform float uShadowOn, uShadowFarTexel, uShadowNearTexel;

float pcf(highp sampler2DShadow map, vec3 c, float texel) {
  float s = 0.0;
  s += texture(map, vec3(c.xy + vec2(-0.94, -0.34) * texel, c.z));
  s += texture(map, vec3(c.xy + vec2(0.34, -0.94) * texel, c.z));
  s += texture(map, vec3(c.xy + vec2(0.94, 0.34) * texel, c.z));
  s += texture(map, vec3(c.xy + vec2(-0.34, 0.94) * texel, c.z));
  s += texture(map, vec3(c.xy, c.z)) * 2.0;
  return s / 6.0;
}

float sunShadow(vec3 p, vec3 n) {
  if (uShadowOn < 0.5) return 1.0;
  vec4 nc = uShadowNearM * vec4(p + n * 0.22, 1.0);
  vec3 c = nc.xyz;
  vec2 e = abs(c.xy - 0.5) * 2.0;
  float inNear = c.z < 1.0 ? 1.0 - smoothstep(0.82, 0.98, max(e.x, e.y)) : 0.0;
  float s = 1.0;
  if (inNear < 0.999) {
    vec3 f = (uShadowFarM * vec4(p + n * 1.6, 1.0)).xyz;
    vec2 fe = abs(f.xy - 0.5) * 2.0;
    if (max(fe.x, fe.y) < 1.0 && f.z < 1.0) s = mix(pcf(uShadowFar, f, uShadowFarTexel), 1.0, smoothstep(0.88, 1.0, max(fe.x, fe.y)));
  }
  if (inNear > 0.001) s = mix(s, pcf(uShadowNear, c, uShadowNearTexel), inNear);
  return s;
}
`;

export const FULLSCREEN_VS = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
