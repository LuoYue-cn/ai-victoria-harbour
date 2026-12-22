// 体素、深度、水面、天空材质
import * as THREE from 'three';
import { COMMON, SHADOW, FULLSCREEN_VS } from './glsl.js';

const VOXEL_VS = /* glsl */ `
in vec4 aPos;
in vec4 aCol;
in vec4 aDat;
uniform float uTime, uWind;
out vec3 vWorld;
out vec3 vColor;
out vec3 vFaceN;
out vec4 vFac; // u, 基底, 高度, 种子
flat out int vStyle;
flat out int vMover;

void main() {
  vec4 wp = vec4(aPos.xyz * 0.25, 1.0);
  int style = int(aCol.a + 0.5);
  vColor = aCol.rgb / 255.0;
  float a = aDat.x / 256.0 * 6.2831853;
  vFaceN = vec3(cos(a), 0.0, sin(a));
  vMover = 0;
  #ifdef USE_INSTANCING
    vMover = 1;
    wp = instanceMatrix * wp;
    vFaceN = vec3(0.0);
    #ifdef USE_INSTANCING_COLOR
      if (aCol.r > 254.0 && aCol.g < 1.0 && aCol.b > 254.0) vColor = instanceColor;
    #endif
  #endif
  wp = modelMatrix * wp;
  if (style == 27) {
    wp.x += sin(uTime * 1.6 + wp.x * 0.35 + wp.y * 0.8) * 0.055 * uWind;
    wp.z += cos(uTime * 1.3 + wp.z * 0.31 + wp.y * 0.6) * 0.045 * uWind;
  }
  vStyle = style;
  vWorld = wp.xyz;
  vFac = vec4(aPos.w * 0.25, aDat.z * 2.0, aDat.w * 2.0, aDat.y);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const VOXEL_FS = /* glsl */ `
layout(location = 0) out vec4 outColor;
in vec3 vWorld;
in vec3 vColor;
in vec3 vFaceN;
in vec4 vFac;
flat in int vStyle;
flat in int vMover;
uniform sampler2D uLightMap, uScreenTex;
uniform float uHalf, uClockHour;
${COMMON}
${SHADOW}

struct Mat { vec3 albedo; float refl; float rough; vec3 tint; vec3 emit; float ao; };

vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 hsv(float h, float s, float v) {
  vec3 k = clamp(abs(fract(h + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}

// 夜间窗灯：近处逐窗开关，远处收敛为平均亮度避免闪烁
vec3 lamps(float u, float v, float bay, float fh, float occ, vec2 fw, float seed, float coolShare) {
  vec2 cell = floor(vec2(u / bay, v / fh));
  float r = hash13(vec3(cell, seed));
  float floorR = hash13(vec3(cell.y, seed, 7.0));
  float p = clamp(occ + (floorR - 0.5) * 0.45, 0.02, 0.95);
  float on = step(1.0 - p, r);
  float k = hash13(vec3(cell.yx, seed + 3.0));
  vec3 warm = mix(vec3(1.0, 0.56, 0.2), vec3(1.0, 0.76, 0.45), fract(k * 7.3));
  vec3 cool = mix(vec3(0.66, 0.82, 1.0), vec3(0.9, 0.95, 1.0), fract(k * 3.1));
  vec3 near = mix(warm, cool, step(1.0 - coolShare, k)) * on * (0.35 + 0.9 * fract(k * 13.7));
  vec3 far = mix(vec3(1.0, 0.67, 0.34), vec3(0.8, 0.88, 1.0), coolShare) * p * 0.75;
  float lod = smoothstep(0.3, 0.9, max(fw.x / bay, fw.y / fh));
  return mix(near, far, lod);
}

// 观察方向、表面法线与立面切线（main 中赋值）
vec3 gV, gN, gT;

// 室内映射：在橱窗后虚构一间有纵深的铺面
vec3 shopRoom(float x, float y, float cell, float seed) {
  const float W = 4.5, H = 3.3, D = 3.4;
  vec3 ro = vec3(x, clamp(y, 0.02, H - 0.02), 0.0);
  vec3 rd = vec3(dot(-gV, gT), -gV.y, max(dot(gV, gN), 0.04));
  float tz = D / rd.z;
  float tx = abs(rd.x) < 1e-4 ? 1e9 : (rd.x > 0.0 ? W - ro.x : -ro.x) / rd.x;
  float ty = abs(rd.y) < 1e-4 ? 1e9 : (rd.y > 0.0 ? H - ro.y : -ro.y) / rd.y;
  float t = min(tz, min(tx, ty));
  vec3 p = ro + rd * t;
  float r = hash12(vec2(cell, seed + 2.0));
  int kind = int(hash12(vec2(cell, seed + 9.0)) * 4.0); // 货架 / 食肆 / 时装 / 金行
  vec3 paint = mix(vec3(0.75, 0.62, 0.45), vec3(0.55, 0.7, 0.72), step(0.55, r));
  if (kind == 1) paint = vec3(0.82, 0.72, 0.52);
  if (kind == 2) paint = vec3(0.85, 0.85, 0.86);
  if (kind == 3) paint = vec3(0.62, 0.08, 0.06);
  vec3 c;
  if (ty <= t && rd.y > 0.0) c = paint * 0.5 + 1.5 * step(abs(fract(p.x / 1.5) - 0.5), 0.09) * step(0.5, p.z);
  else if (ty <= t) c = vec3(0.13, 0.11, 0.1) * (0.8 + 0.4 * step(0.5, fract(p.x * 1.6))) + 0.03 * step(0.5, fract(p.z * 1.6));
  else {
    float along = tz <= t ? p.x : p.z + 7.0;
    if (kind == 0) {
      float item = hash13(vec3(floor(along / 0.24), floor(p.y / 0.52), cell + seed));
      float board = step(fract(p.y / 0.52), 0.1);
      float gap = step(0.8, fract(p.y / 0.52)) + step(0.86, item);
      vec3 goods = hsv(fract(item * 3.7 + r), 0.62, 0.35 + 0.6 * fract(item * 17.0));
      c = mix(goods, paint * 0.55, clamp(gap, 0.0, 1.0));
      c = mix(c, vec3(0.16, 0.1, 0.06), board);
      if (p.y > 2.7) c = paint * 0.7;
    } else if (kind == 1) { // 瓷砖墙与菜牌
      c = paint * (0.9 - 0.25 * step(fract(along / 0.3), 0.07) - 0.25 * step(fract(p.y / 0.3), 0.07));
      if (p.y < 1.0) c = vec3(0.12, 0.28, 0.22);
      float card = step(2.0, p.y) * step(p.y, 2.75) * step(0.25, fract(along / 0.42));
      c = mix(c, mix(vec3(0.8, 0.1, 0.07), vec3(0.95, 0.8, 0.2), step(0.6, hash12(vec2(floor(along / 0.42), cell)))), card);
    } else if (kind == 2) { // 两层挂衣杆
      float rail = floor(p.y / 1.25), y = p.y - rail * 1.25;
      float h = hash13(vec3(floor(along / 0.34), rail, cell));
      float fx = fract(along / 0.34) - 0.5;
      float body = step(abs(fx), 0.3 + 0.16 * smoothstep(1.0, 0.45, y)) * step(0.26 + 0.3 * h, y) * step(y, 1.02);
      vec3 cloth = hsv(fract(h * 5.3), 0.5 * step(0.3, h), 0.2 + 0.55 * fract(h * 11.0));
      c = mix(paint * 0.62, cloth * (0.8 + 0.3 * step(0.0, fx)), body);
      c = mix(c, vec3(0.08), max(step(abs(y - 1.1), 0.018), step(abs(fx), 0.05) * step(1.02, y) * step(y, 1.1)));
      if (p.y > 2.5) c = paint * 0.8;
    } else { // 红墙金饰
      float tray = step(0.2, fract(along / 0.55)) * step(0.3, fract(p.y / 0.6)) * step(0.9, p.y) * step(p.y, 2.45);
      c = mix(paint, vec3(1.0, 0.72, 0.22) * (0.6 + 0.6 * step(0.7, hash12(floor(vec2(along * 14.0, p.y * 14.0))))), tray);
    }
  }
  // 烧味挂档
  if (kind == 1) {
    vec3 h = ro + rd * (0.45 / rd.z);
    float cx_ = (fract(h.x / 0.42) - 0.5) * 0.42;
    if (length(vec2(cx_ * 1.6, (h.y - 2.0) * 0.8)) < 0.2 && h.x > 0.4 && h.x < 2.6) { c = vec3(0.42, 0.1, 0.025) * (1.1 + 2.0 * cx_); p = h; }
    if (abs(h.y - 2.36) < 0.025 && h.x > 0.3 && h.x < 2.7) { c = vec3(0.5); p = h; }
  }
  // 柜台
  float tc = 2.1 / rd.z;
  vec3 q = ro + rd * tc;
  if (kind != 2 && tc < t && q.y < 1.05 && q.x > 0.5 + r && q.x < 3.0 + r) { c = paint * (q.y > 0.95 ? 0.75 : 0.22); p = q; }
  return c * mix(1.0, 0.6, p.z / D);
}

// 临街底层商铺
void shopfront(inout Mat m, float u, float v, vec2 fw, float seed) {
  if (v > 4.6 || v < -1.0) return;
  float cell = floor(u / 4.5);
  float x = u - cell * 4.5;
  float r = hash12(vec2(cell, seed));
  float frame = max(pulse(u / 4.5, 0.07, fw.x / 4.5), pulse(u / 1.5, 0.035, fw.x / 1.5) * step(2.4, v));
  float glass = (1.0 - frame) * step(v, 3.2) * step(0.3, v);
  float shut = step(0.86, hash12(vec2(cell, seed + 5.0)));
  float near = 1.0 - smoothstep(0.04, 0.22, max(fw.x, fw.y));
  vec3 flat_ = mix(vec3(0.5, 0.36, 0.22), vec3(0.32, 0.42, 0.5), step(0.6, r));
  vec3 inside = near > 0.0 ? mix(flat_, shopRoom(x, v - 0.1, cell, seed), near) : flat_;
  m.albedo = mix(m.albedo * 0.7, vec3(0.02), glass);
  m.refl = mix(m.refl, 0.09, glass);
  m.rough = mix(m.rough, 0.05, glass);
  m.emit += inside * glass * (1.0 - shut) * (0.1 + 0.7 * uLights);
  // 拉下的铁闸
  if (shut > 0.0) {
    float slat = pulse(v / 0.16, 0.25, fw.y / 0.16);
    m.albedo = mix(m.albedo, vec3(0.19, 0.2, 0.21) * (1.0 - 0.45 * slat), glass);
    m.refl = mix(m.refl, 0.12, glass);
  }
  float fascia = step(3.3, v) * step(v, 4.4);
  vec3 sign = hsv(fract(r * 5.7), 0.7, 1.0);
  float lit = step(0.5, r);
  // 招牌底板与字块
  float glyph = step(0.3, fract(x * 1.9)) * step(0.45, hash12(floor(vec2(u * 7.6, v * 6.0)) + seed)) * step(3.55, v) * step(v, 4.15) * step(0.5, x) * step(x, 4.0);
  glyph = mix(glyph, 0.2, smoothstep(0.05, 0.2, fw.x));
  m.albedo = mix(m.albedo, mix(vec3(0.09), sign * 0.16, 0.6), fascia * step(0.4, r));
  m.albedo = mix(m.albedo, vec3(0.6), fascia * lit * glyph);
  m.emit += mix(sign * 0.45, vec3(1.0, 0.92, 0.75) * 1.3, glyph) * fascia * lit * uLights;
}

void facade(inout Mat m, int s, float u, float v, float H, float seed, vec3 col, vec2 fw, float dist) {
  float variant = mod(seed, 4.0);
  vec3 wall = col * (0.86 + 0.2 * vnoise(vec2(u * 0.9, v * 0.11)));
  vec3 glassDark = vec3(0.018, 0.028, 0.04);

  if (s == 0) { // 玻璃幕墙
    float bay = 1.5 + mod(seed, 3.0) * 0.7, fh = 3.9;
    float mull = pulse(u / bay, variant == 2.0 ? 0.24 : 0.07, fw.x / bay);
    float span = pulse(v / fh, variant == 1.0 ? 0.3 : 0.14, fw.y / fh);
    float glass = (1.0 - mull) * (1.0 - span);
    float panel = mix(hash13(vec3(floor(u / bay), floor(v / fh), seed)), 0.5, smoothstep(0.3, 0.9, fw.y / fh));
    m.albedo = mix(min(col * 1.6 + 0.08, vec3(0.75)), col * (0.16 + 0.1 * panel), glass);
    m.refl = mix(0.12, 0.34 + 0.14 * panel, glass);
    m.rough = 0.06;
    m.tint = mix(vec3(1.0), col * 2.2 + 0.25, 0.45);
    m.emit += lamps(u, v, bay * 2.0, fh, 0.3, fw, seed, 0.55) * glass * uLights * 1.25;
    if (v < 5.0) m.emit += vec3(1.0, 0.75, 0.45) * glass * uLights * 1.2;
    if (H > 40.0 && v > H - 2.5) { m.emit += hsv(fract(seed * 0.173), 0.55, 1.0) * step(0.72, fract(seed * 0.37)) * uLights * 2.4; }
  } else if (s == 1) { // 住宅
    float bay = 3.0 + mod(seed, 3.0) * 0.45, fh = 3.0;
    float win = pulse(u / bay + 0.24, 0.55, fw.x / bay) * pulse(v / fh - 0.3, 0.48, fw.y / fh);
    float accent = pulse(u / (bay * 3.0), 0.33, fw.x / (bay * 3.0));
    vec3 accentCol = col * mix(vec3(0.7, 0.45, 0.4), vec3(0.45, 0.62, 0.72), step(0.5, fract(seed * 0.137)));
    vec3 w = mix(wall, accentCol, accent * step(1.0, variant));
    w = mix(w, w * 1.3 + 0.03, pulse(v / fh, 0.08, fw.y / fh));
    w *= 0.8 + 0.25 * mix(vnoise(vec2(u * 2.1, v * 0.06)), 0.5, smoothstep(0.2, 1.0, fw.x));
    float frame = win * pulse(u / (bay * 0.275), 0.09, fw.x / (bay * 0.275)) * (1.0 - smoothstep(0.05, 0.2, fw.x));
    m.albedo = mix(w, glassDark + col * 0.04, win);
    m.albedo = mix(m.albedo, vec3(0.5), frame);
    m.refl = mix(0.03, 0.16, win);
    m.rough = mix(0.85, 0.12, win);
    m.emit += lamps(u + bay * 0.24, v, bay, fh, 0.36, fw, seed, 0.22) * win * uLights * 1.25;
  } else if (s == 2) { // 商业
    float fh = 3.6;
    float band = pulse(v / fh - 0.34, 0.54, fw.y / fh);
    float mull = pulse(u / 1.8, 0.08, fw.x / 1.8);
    float glass = band * (1.0 - mull);
    m.albedo = mix(wall, glassDark + col * 0.08, glass);
    m.refl = mix(0.04, 0.24, glass);
    m.rough = mix(0.8, 0.08, glass);
    m.emit += lamps(u, v, 3.6, fh, 0.34, fw, seed, 0.6) * glass * uLights * 1.15;
    shopfront(m, u, v, fw, seed);
  } else if (s == 3) { // 裙楼
    float fh = 4.8;
    float fin = pulse(u / 1.2, 0.3, fw.x / 1.2);
    float band = pulse(v / fh - 0.3, 0.45, fw.y / fh) * step(1.0, variant);
    m.albedo = mix(wall * (variant == 0.0 ? 0.75 + 0.35 * fin : 1.0), glassDark, band);
    m.refl = mix(0.05, 0.22, band);
    m.emit += lamps(u, v, 4.0, fh, 0.4, fw, seed, 0.35) * band * uLights;
    float board = step(0.78, hash12(vec2(floor(u / 16.0), seed))) * step(6.5, v) * step(v, 14.0) * step(1.0, mod(u, 16.0)) * step(mod(u, 16.0), 13.0);
    if (board > 0.0) {
      float h0 = hash12(vec2(floor(u / 16.0) + 9.0, seed));
      float stripes = 0.6 + 0.4 * step(0.5, vnoise(vec2(u * 0.7 - uTime * 0.6, v * 0.9)));
      vec3 ad = hsv(h0, 0.7, stripes);
      m.albedo = ad * 0.3; m.emit = ad * (0.15 + 1.8 * uLights);
    }
    shopfront(m, u, v, fw, seed);
  } else if (s == 4) { // 历史建筑：拱窗与线脚
    float bay = 3.6, fh = 4.2;
    float x = (fract(u / bay) - 0.5) * bay, y = fract(v / fh) * fh;
    float body = step(abs(x), 0.8) * step(0.9, y) * step(y, 2.6);
    float arch = step(length(vec2(x, y - 2.6)), 0.8) * step(2.6, y);
    float win = mix(max(body, arch), 0.3, smoothstep(0.25, 0.9, max(fw.x, fw.y)));
    float cornice = pulse(v / fh, 0.1, fw.y / fh);
    float surround = step(abs(x), 1.05) * step(0.7, y) * step(y, 3.6) * (1.0 - win);
    m.albedo = mix(wall * (1.0 + 0.25 * max(cornice, surround * 0.5)), glassDark, win);
    m.refl = mix(0.03, 0.14, win);
    m.emit += vec3(1.0, 0.68, 0.34) * win * uLights * 0.9;
    m.emit += col * vec3(1.0, 0.72, 0.42) * (1.0 - win) * uLights * (0.55 - 0.3 * clamp(v / max(H, 1.0), 0.0, 1.0));
  } else if (s == 5) { // 公共建筑
    float fh = 4.5;
    float band = pulse(v / fh - 0.32, 0.4, fw.y / fh);
    float joint = max(pulse(u / 6.0, 0.02, fw.x / 6.0), pulse(v / 1.5, 0.03, fw.y / 1.5));
    float glass = band * (1.0 - pulse(u / 2.4, 0.06, fw.x / 2.4));
    m.albedo = mix(wall * (1.0 - 0.25 * joint), glassDark, glass);
    m.refl = mix(0.04, 0.22, glass);
    m.emit += lamps(u, v, 4.8, fh, 0.45, fw, seed, 0.4) * glass * uLights * 0.9;
    m.emit += col * uLights * 0.07 * (1.0 - glass);
  } else if (s == 6) { // 工业
    float win = pulse(u / 2.2, 0.55, fw.x / 2.2) * pulse(v / 4.0 - 0.3, 0.4, fw.y / 4.0);
    float stain = vnoise(vec2(u * 0.6, v * 0.08));
    m.albedo = mix(wall * (0.65 + 0.5 * stain), glassDark, win);
    m.emit += lamps(u, v, 2.2, 4.0, 0.14, fw, seed, 0.6) * win * uLights;
  } else if (s == 7) { // 酒店
    float bay = 2.5, fh = 3.2;
    float win = pulse(u / bay + 0.15, 0.68, fw.x / bay) * pulse(v / fh - 0.22, 0.62, fw.y / fh);
    m.albedo = mix(wall, glassDark + col * 0.05, win);
    m.refl = mix(0.06, 0.28, win);
    m.rough = mix(0.6, 0.1, win);
    m.emit += lamps(u + bay * 0.15, v, bay, fh, 0.52, fw, seed, 0.05) * win * uLights * 1.15;
    m.emit += vec3(1.0, 0.66, 0.3) * col * uLights * 1.1 * exp(-max(v, 0.0) / 9.0);
  } else if (s == 8) { // 唐楼与矮房
    float bay = 2.6, fh = 3.0;
    float win = pulse(u / bay + 0.2, 0.6, fw.x / bay) * pulse(v / fh - 0.3, 0.5, fw.y / fh);
    float bars = pulse(u / 0.5, 0.18, fw.x / 0.5) * (1.0 - smoothstep(0.08, 0.3, fw.x));
    float grime = mix(vnoise(vec2(u * 1.7, v * 0.09)), 0.5, smoothstep(0.3, 1.2, fw.x));
    m.albedo = mix(wall * (0.62 + 0.55 * grime), glassDark + 0.01, win);
    m.albedo = mix(m.albedo, vec3(0.22), bars * win);
    m.emit += lamps(u + bay * 0.2, v, bay, fh, 0.42, fw, seed, 0.3) * win * uLights * 1.1;
    shopfront(m, u, v, fw, seed);
  } else if (s == 11) { // 中银大厦
    float grid = max(pulse(u / 2.6, 0.06, fw.x / 2.6), pulse(v / 4.0, 0.07, fw.y / 4.0));
    m.albedo = mix(col * 0.14, vec3(0.45, 0.5, 0.55), grid);
    m.refl = mix(0.52, 0.2, grid);
    m.rough = 0.03;
    m.tint = vec3(0.72, 0.86, 1.05);
    m.emit += lamps(u, v, 5.2, 4.0, 0.16, fw, seed, 0.8) * (1.0 - grid) * uLights;
  } else if (s == 12) { // 汇丰
    float fh = 4.2;
    float louver = pulse(v / fh, 0.24, fw.y / fh);
    float mull = pulse(u / 1.2, 0.12, fw.x / 1.2);
    float glass = (1.0 - louver) * (1.0 - mull);
    m.albedo = mix(vec3(0.3, 0.33, 0.36), glassDark * 1.6, glass);
    m.refl = mix(0.2, 0.3, glass);
    m.rough = 0.15;
    m.emit += lamps(u, v, 3.6, fh, 0.66, fw, seed, 0.8) * glass * uLights * 0.85;
  } else if (s == 13) { // 怡和圆窗
    vec2 q = vec2((fract(u / 3.3) - 0.5) * 3.3, (fract(v / 3.3) - 0.5) * 3.3);
    float r = length(q), aa = max(fw.x, fw.y) * 0.7 + 0.01;
    float win = mix(1.0 - smoothstep(1.12 - aa, 1.12 + aa, r), 0.36, smoothstep(0.4, 1.4, max(fw.x, fw.y)));
    float rim = smoothstep(1.12, 1.2, r) * (1.0 - smoothstep(1.3, 1.4, r)) * (1.0 - smoothstep(0.1, 0.4, fw.x));
    m.albedo = mix(wall * (1.0 + 0.3 * rim), glassDark, win);
    m.refl = mix(0.14, 0.3, win);
    m.rough = mix(0.45, 0.05, win);
    m.emit += lamps(u, v, 3.3, 3.3, 0.4, fw, seed, 0.6) * win * uLights * 1.2;
  } else if (s == 14) { // 中环中心
    float fh = 4.0;
    float line = max(pulse(v / fh, 0.1, fw.y / fh), pulse(u / 1.6, 0.06, fw.x / 1.6));
    m.albedo = mix(col * 0.2, col * 1.2, line);
    m.refl = mix(0.42, 0.15, line);
    m.rough = 0.05;
    float bands = pulse(v / 8.0, 0.13, fw.y / 8.0);
    float hue = uTime * 0.035 + floor(v / 48.0) * 0.11;
    m.emit += hsv(fract(hue), 0.78, 1.0) * bands * uLights * 3.2;
    m.emit += lamps(u, v, 3.2, fh, 0.22, fw, seed, 0.5) * (1.0 - line) * uLights * 0.8;
  } else if (s == 15) { // 中环广场
    float rib = pulse(u / 2.4, 0.2, fw.x / 2.4);
    float floorLine = pulse(v / 3.9, 0.16, fw.y / 3.9);
    m.albedo = mix(col * 0.22, vec3(0.55, 0.57, 0.58), max(rib, floorLine * 0.6));
    m.refl = mix(0.45, 0.25, rib);
    m.tint = vec3(1.15, 0.98, 0.7);
    m.rough = 0.08;
    m.emit += vec3(1.0, 0.66, 0.2) * rib * uLights * (0.55 + 1.6 * step(230.0, v));
    m.emit += lamps(u, v, 4.8, 3.9, 0.26, fw, seed, 0.2) * (1.0 - rib) * uLights * 0.8;
  } else if (s == 16) { // 环球贸易广场
    float floorLine = pulse(v / 4.3, 0.17, fw.y / 4.3);
    float mull = pulse(u / 1.5, 0.08, fw.x / 1.5);
    float glass = (1.0 - floorLine) * (1.0 - mull);
    m.albedo = mix(col * 0.75, col * 0.14, glass);
    m.refl = mix(0.2, 0.46, glass);
    m.rough = 0.04;
    m.tint = vec3(0.86, 0.95, 1.08);
    m.emit += lamps(u, v, 4.5, 4.3, 0.24, fw, seed, 0.65) * glass * uLights * 1.1;
    float sweep = pow(0.5 + 0.5 * sin(v * 0.028 - uTime * 0.7), 14.0);
    m.emit += vec3(0.55, 0.75, 1.0) * floorLine * uLights * (0.22 + 1.6 * sweep + 1.8 * step(455.0, v));
  } else if (s == 17) { // 国金
    float rib = pulse(u / 1.9, 0.26, fw.x / 1.9);
    float floorLine = pulse(v / 4.2, 0.13, fw.y / 4.2);
    float glass = (1.0 - rib) * (1.0 - floorLine);
    m.albedo = mix(vec3(0.5, 0.55, 0.6), col * 0.16, glass);
    m.refl = mix(0.28, 0.44, glass);
    m.rough = 0.07;
    m.emit += lamps(u, v, 5.7, 4.2, 0.36, fw, seed, 0.6) * glass * uLights * 1.1;
    m.emit += vec3(0.85, 0.92, 1.0) * rib * uLights * (0.1 + 0.9 * smoothstep(340.0, 400.0, v));
  } else if (s == 24) { // 长江中心
    float gx = pulse(u / 1.6, 0.1, fw.x / 1.6), gy = pulse(v / 4.0, 0.1, fw.y / 4.0);
    float grid = max(gx, gy);
    m.albedo = mix(col * 0.17, vec3(0.5, 0.54, 0.58), grid);
    m.refl = mix(0.46, 0.2, grid);
    m.rough = 0.05;
    float dots = pulse(u / 6.4, 0.07, fw.x / 6.4) * pulse(v / 8.0, 0.09, fw.y / 8.0);
    m.emit += vec3(0.8, 0.9, 1.0) * dots * uLights * 9.0;
    m.emit += lamps(u, v, 3.2, 4.0, 0.2, fw, seed, 0.7) * (1.0 - grid) * uLights * 0.8;
  }
}

void ground(inout Mat m, int g, vec3 col, bool up, vec2 fw, float dist) {
  vec2 p = vWorld.xz;
  float px = max(fw.x, fw.y);
  float n1 = vnoise(p * 0.11), n2 = vnoise(p * 0.73);
  float fine = mix(hash12(floor(p * 4.0)), 0.5, smoothstep(0.08, 0.3, px));
  if (!up) {
    if (g == 6 || g == 7 || g == 8) { m.albedo = col * (0.45 + 0.5 * vnoise(vec2(p.x + p.y, vWorld.y) * 0.8)); return; }
    float along = p.x + p.y;
    float block = max(pulse(vWorld.y / 0.75, 0.08, fwidth(vWorld.y) / 0.75), pulse(along / 1.6 + floor(vWorld.y / 0.75) * 0.5, 0.05, px / 1.6));
    m.albedo = lin(vec3(0.5, 0.47, 0.43)) * (0.75 + 0.35 * n2) * (1.0 - 0.35 * block);
    if (vWorld.y < 1.2) m.albedo *= mix(vec3(0.3, 0.42, 0.32), vec3(1.0), smoothstep(0.1, 1.2, vWorld.y));
    return;
  }
  if (g == 2 || g == 3 || g == 4 || g == 22 || g == 17) {
    vec3 asphalt = lin(vec3(0.3, 0.3, 0.31)) * (0.82 + 0.24 * n1 + 0.14 * (fine - 0.5));
    m.albedo = asphalt; m.rough = 0.75;
    if (g == 3 || g == 22) m.albedo = mix(asphalt, vec3(0.62), 0.9 - 0.3 * n2);
    if (g == 4) m.albedo = mix(asphalt, lin(vec3(0.87, 0.68, 0.2)), 0.85);
    if (g == 17) {
      float rail = step(0.62, abs(fract(p.x * 0.5 + p.y * 0.13) - 0.5) * 2.0);
      m.albedo = mix(asphalt * 1.25, vec3(0.32), rail * 0.5);
      m.refl = 0.05 + 0.2 * rail; m.rough = 0.3;
    }
  } else if (g == 5 || g == 19 || g == 21 || g == 23 || g == 1 || g == 20) {
    float size = g == 1 || g == 20 ? 2.0 : g == 23 ? 1.5 : 0.6;
    vec2 t = p / size;
    if (g == 5) t.x += floor(t.y) * 0.5;
    float joint = max(pulse(t.x, 0.05, fw.x / size), pulse(t.y, 0.05, fw.y / size));
    float tone = mix(hash12(floor(t)), 0.5, smoothstep(0.3, 1.2, px / size));
    m.albedo = col * (0.82 + 0.28 * tone) * (1.0 - 0.3 * joint) * (0.9 + 0.2 * n1);
    if (g == 21) {
      float wave = step(0.5, fract((p.x + p.y) * 0.09 + sin((p.x - p.y) * 0.16) * 0.55));
      m.albedo *= mix(vec3(1.0), vec3(1.2, 1.1, 0.98), mix(wave, 0.5, smoothstep(1.5, 5.0, px)));
    }
    if (g == 1) m.albedo *= 0.9 + 0.2 * vnoise(p * 0.035);
    m.rough = 0.8;
  } else if (g == 6 || g == 7 || g == 8 || g == 15) {
    float patchy = vnoise(p * 0.045);
    m.albedo = col * (0.62 + 0.5 * patchy + 0.3 * (n2 - 0.5) + 0.2 * (fine - 0.5));
    if (g == 6) m.albedo *= mix(vec3(1.0), vec3(1.25, 1.1, 0.8), smoothstep(0.55, 0.8, n1));
    if (g == 15) m.albedo = mix(m.albedo, vec3(0.55), step(0.78, hash12(floor(p * vec2(0.8, 0.45)))) * (1.0 - smoothstep(0.4, 1.5, px)));
  } else if (g == 9 || g == 18) {
    float plank = pulse(p.x * 0.8 + p.y * 0.2, 0.07, px * 0.8);
    m.albedo = col * (0.8 + 0.3 * n2) * (1.0 - 0.3 * plank);
    if (g == 18) { m.albedo = col * (0.6 + 0.8 * fine); m.rough = 0.6; }
  } else if (g == 10 || g == 16) {
    m.albedo = col * (0.75 + 0.3 * n1 + 0.35 * (fine - 0.5));
  } else if (g == 11) {
    float stripe = step(0.5, fract(p.x / 6.0));
    float line = max(pulse(p.x / 25.0, 0.012, fw.x / 25.0), pulse(p.y / 16.0, 0.018, fw.y / 16.0));
    m.albedo = mix(col * (0.85 + 0.25 * mix(stripe, 0.5, smoothstep(2.0, 6.0, px))), vec3(0.6), line);
  } else if (g == 12) {
    m.albedo = col * (0.85 + 0.25 * fine);
  } else if (g == 13 || g == 14) {
    float ripple = vnoise(p * 1.3 + uTime * 0.6) * vnoise(p * 2.1 - uTime * 0.5);
    m.albedo = col * (0.55 + 0.9 * ripple);
    m.refl = 0.2; m.rough = 0.02;
    if (g == 13) m.emit += col * uLights * 0.7 * (0.6 + ripple);
  } else if (g == 24) {
    m.albedo = col * (0.55 + 0.9 * hash12(floor(p * 0.8)));
  }
}

vec3 envReflect(vec3 R, float rough) {
  vec3 d = normalize(vec3(R.x, abs(R.y) * 0.9 + 0.015, R.z));
  vec3 sky = skyColor(d);
  float cl = smoothstep(0.62 - uCloud * 0.45, 0.95, fbm(d.xz / (d.y + 0.14) * 1.4 + uTime * 0.004 * uWind));
  sky = mix(sky, uAmbient * 0.9 + uSunColor * 0.16 + uHorizon * 0.2, cl * 0.75 * (1.0 - smoothstep(0.5, 1.0, rough)));
  float az = atan(R.z, R.x);
  float skyline = 0.03 + 0.3 * vnoise(vec2(az * 7.0, 3.0)) * vnoise(vec2(az * 17.0, 7.0));
  float city = smoothstep(0.015, -0.015, R.y - skyline) * (1.0 - smoothstep(0.3, 0.9, rough));
  vec3 cityCol = uAmbient * 0.22 + uSunColor * 0.05 + uHorizon * 0.1;
  float speck = step(0.78, hash12(floor(vec2(az * 46.0, R.y * 70.0))));
  cityCol += vec3(1.0, 0.68, 0.36) * (0.045 + speck * 0.1) * uLights;
  return mix(sky, cityCol, city);
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 Ng = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  if (dot(Ng, V) < 0.0) Ng = -Ng;
  bool up = Ng.y > 0.5;
  bool side = abs(Ng.y) <= 0.5;
  vec3 N = Ng;
  if (side && dot(vFaceN, vFaceN) > 0.5 && dot(Ng, vFaceN) > -0.2) N = normalize(mix(Ng, vFaceN, mix(0.72, 0.95, smoothstep(30.0, 500.0, dist))));

  float u = vFac.x, base = vFac.y, H = vFac.z, seed = floor(vFac.w + 0.5);
  float v = vWorld.y - base;
  vec2 fwF = vec2(fwidth(u), fwidth(v));
  vec2 fwG = fwidth(vWorld.xz);
  vec3 col = lin(vColor);

  Mat m = Mat(col, 0.03, 0.85, vec3(1.0), vec3(0.0), 1.0);
  vec2 lmUv = (vWorld.xz + uHalf) / (2.0 * uHalf);
  vec4 lm = texture(uLightMap, lmUv);
  if (max(abs(vWorld.x), abs(vWorld.z)) > uHalf) lm = vec4(0.0, 0.0, 1.0, 0.25);

  int s = vStyle;
  bool isGround = s >= 32;
  bool facadeStyle = s <= 8 || (s >= 11 && s <= 17) || s == 24;

  // 由屏幕导数求立面切线，供室内映射使用
  gV = V; gN = Ng;
  {
    vec3 dp1 = dFdx(vWorld), dp2 = dFdy(vWorld);
    vec3 T = cross(dp2, Ng) * dFdx(u) + cross(Ng, dp1) * dFdy(u);
    float l = length(T);
    gT = l > 1e-12 ? T / l * sign(dot(cross(dp1, dp2), Ng)) : vec3(1.0, 0.0, 0.0);
  }

  if (isGround) {
    ground(m, s - 32, col, up, fwG, dist);
    if (up) m.ao = 1.0 - lm.g * 0.5;
    else m.ao = 0.75;
  } else if (facadeStyle && !up) {
    facade(m, s, u, v, H, seed, col, fwF, dist);
    m.ao = mix(1.0, 0.45 + 0.55 * smoothstep(-1.0, 34.0, v), clamp(lm.a * 1.4, 0.0, 1.0));
  } else if (facadeStyle) { // 屋面
    vec2 t = vWorld.xz / 2.4;
    float joint = max(pulse(t.x, 0.04, fwG.x / 2.4), pulse(t.y, 0.04, fwG.y / 2.4));
    vec3 roof = mix(col * 0.55, vec3(0.2, 0.2, 0.19), 0.55);
    if (mod(seed, 7.0) == 3.0 && s == 1) roof = lin(vec3(0.62, 0.42, 0.36));
    if (mod(seed, 9.0) == 4.0) roof = lin(vec3(0.38, 0.5, 0.33));
    m.albedo = roof * (0.8 + 0.4 * vnoise(vWorld.xz * 0.23)) * (1.0 - 0.18 * joint);
    m.rough = 0.8;
  } else if (s == 9) {
    m.albedo = col * (0.86 + 0.26 * vnoise(vWorld.xz * 0.6 + vWorld.y * 0.9));
    m.emit += col * uLights * 0.045;
  } else if (s == 10) {
    m.albedo = col * 0.75; m.refl = 0.3; m.rough = 0.32; m.tint = col * 0.8 + 0.4;
    m.emit += col * uLights * 0.04;
  } else if (s == 18) { // 古铜金
    float panel = mix(hash12(floor(vec2((vWorld.x + vWorld.z) / 1.4, vWorld.y / 6.0))), 0.5, smoothstep(0.3, 1.0, fwG.x));
    float rib = pulse((vWorld.x + vWorld.z) / 2.8, 0.16, fwidth(vWorld.x + vWorld.z) / 2.8);
    m.albedo = col * (0.55 + 0.5 * panel) * (1.0 - 0.35 * rib);
    m.refl = 0.28; m.rough = 0.25; m.tint = col * 2.0;
    m.emit += col * vec3(1.0, 0.75, 0.45) * uLights * (0.35 + 0.3 * panel);
  } else if (s == 19) { // LED 幕墙
    vec2 t = vec2((vWorld.x + 914.0) / 108.0, (vWorld.y - base - 1.0) / 62.0);
    t = vec2((vWorld.x - (-914.0)) / 108.0, (vWorld.y - 31.0) / 60.0);
    float page = fract(uTime * 0.045);
    vec3 c = texture(uScreenTex, vec2(t.x * 0.5 + page, t.y)).rgb;
    float led = mix(0.55 + 0.45 * pulse((vWorld.x) / 0.8, 0.75, fwG.x / 0.8), 0.9, smoothstep(0.2, 0.8, fwG.x));
    m.albedo = vec3(0.01); m.refl = 0.12; m.rough = 0.1;
    m.emit = lin(c) * led * (0.35 + 2.1 * uLights);
  } else if (s == 20) {
    m.albedo = col * (0.85 + 0.3 * vnoise(vWorld.xz * 0.35));
  } else if (s == 21) {
    m.albedo = col * 0.7; m.emit += col * (0.05 + 2.4 * uLights);
  } else if (s == 22) { // 红砖
    float row = floor(vWorld.y / 0.25);
    float along = (vWorld.x * 0.75 + vWorld.z * 0.66) / 0.5 + row * 0.5;
    float aw = fwidth(vWorld.x * 0.75 + vWorld.z * 0.66) / 0.5;
    float mortar = max(pulse(vWorld.y / 0.25, 0.14, fwidth(vWorld.y) / 0.25), pulse(along, 0.07, aw));
    float tone = mix(hash12(vec2(floor(along), row)), 0.5, smoothstep(0.3, 1.0, aw));
    m.albedo = mix(col * (0.72 + 0.55 * tone), vec3(0.45, 0.4, 0.34), mortar);
    m.emit += col * vec3(1.0, 0.7, 0.4) * uLights * 0.75 * (0.5 + 0.5 * exp(-max(vWorld.y - 8.0, 0.0) / 30.0));
  } else if (s == 23) {
    m.albedo = col * 0.35; m.emit += col * (0.06 + 7.0 * uLights);
  } else if (s == 25) { // 瓷砖面
    float t1 = max(pulse((vWorld.x + vWorld.z) / 1.5, 0.04, (fwG.x + fwG.y) / 1.5), pulse(vWorld.y / 1.0, 0.05, fwidth(vWorld.y)));
    m.albedo = col * (0.9 + 0.15 * vnoise(vWorld.xz * 0.8)) * (1.0 - 0.18 * t1);
    m.refl = 0.08; m.rough = 0.4;
    m.emit += col * vec3(1.0, 0.82, 0.6) * uLights * 0.3;
  } else if (s == 26) {
    float plank = pulse((vWorld.x - vWorld.z) / 0.3, 0.1, (fwG.x + fwG.y) / 0.3);
    m.albedo = col * (0.85 + 0.3 * vnoise(vWorld.xz * 2.0)) * (1.0 - 0.3 * plank);
  } else if (s == 27) { // 枝叶
    float n = hash13(floor(vWorld * 2.0 + 0.001));
    n = mix(n, 0.5, smoothstep(0.2, 0.8, max(fwG.x, fwG.y)));
    m.albedo = col * (0.55 + 0.9 * n);
    m.emit += col * uSunColor * 0.16 * pow(max(dot(-V, uSunDir), 0.0), 3.0);
    m.ao = up ? 1.0 : 0.72;
  } else if (s == 28) { // 发光线脚
    m.albedo = col * 0.75; m.refl = 0.2; m.rough = 0.25;
    m.emit += col * uLights * 1.5;
  } else if (s == 29) { // 中环广场灯光时钟
    float hour = floor(uClockHour), quarter = floor(fract(uClockHour) * 4.0);
    float h = seed < quarter ? hour + 1.0 : hour;
    vec3 c = hsv(fract(mod(h, 12.0) * 0.0833 + 0.02), 0.82, 1.0);
    m.albedo = c * 0.25; m.emit = c * (0.25 + 4.0 * uLights);
  }

  // 幻彩咏香江：高楼灯带随节奏流动
  if (uShow > 0.001 && facadeStyle && !up && H > 85.0) {
    float tower = hash12(vec2(seed, floor(H)));
    float beat = 0.5 + 0.5 * sin(uTime * 4.2 + tower * 30.0);
    float run = pow(0.5 + 0.5 * sin(v * 0.055 - uTime * (2.0 + tower * 3.0) + tower * 6.28), 8.0);
    float ribs = pulse(u / 7.0, 0.16, fwF.x / 7.0);
    vec3 c = hsv(fract(tower + uTime * 0.05 + step(0.5, beat) * 0.3), 0.85, 1.0);
    m.emit += c * uShow * uLights * (ribs * (0.5 + 2.4 * run) + run * 0.45 + step(H - 4.0, v) * 3.0 * beat);
  }

  // 雨天湿滑
  if (uWet > 0.01 && up) {
    float puddle = smoothstep(0.5, 0.68, vnoise(vWorld.xz * 0.19) * 0.7 + vnoise(vWorld.xz * 0.77) * 0.3);
    bool hard = isGround && s != 38 && s != 39 && s != 40;
    m.albedo *= mix(1.0, 0.6, uWet);
    m.refl = max(m.refl, uWet * (hard ? mix(0.05, 0.42, puddle) : 0.03));
    m.rough = mix(m.rough, hard ? mix(0.24, 0.02, puddle) : 0.5, uWet);
    float ring = vnoise(vWorld.xz * 5.0 + floor(uTime * 9.0) * 17.3);
    N = normalize(N + vec3(ring - 0.5, 0.0, vnoise(vWorld.zx * 5.0 - floor(uTime * 9.0) * 11.1) - 0.5) * 0.18 * uRain * (1.0 - smoothstep(20.0, 90.0, dist)));
  }

  float ndl = max(dot(N, uSunDir), 0.0);
  float sh = ndl > 0.0 ? sunShadow(vWorld, Ng) : 0.0;
  vec3 amb = mix(uBounce, uAmbient, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
  amb *= 0.9 + 0.16 * dot(N.xz, uSkyDir.xz);
  amb += vec3(0.45, 0.5, 0.7) * uFlash;
  vec3 diffuse = m.albedo * (uSunColor * ndl * sh + amb * m.ao);

  // 城市夜光与街灯
  float street = up && isGround ? 1.0 : exp(-max(isGround ? vWorld.y - 6.0 : v, 0.0) / 7.0);
  vec3 lampCol = vec3(1.0, 0.6, 0.27);
  diffuse += m.albedo * lampCol * lm.r * uLights * street * 3.4;
  diffuse += m.albedo * vec3(0.62, 0.34, 0.2) * lm.a * uLights * 0.42 * exp(-max(vWorld.y - 4.0, 0.0) / 120.0);
  if (uWet > 0.01 && up && isGround) m.emit += lampCol * lm.r * uLights * uWet * m.refl * 1.4;

  vec3 R = reflect(-V, N);
  float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  float F = m.refl + (1.0 - m.refl) * fres * clamp(m.refl * 2.4, 0.0, 0.8);
  vec3 color = diffuse * (1.0 - F);
  if (F > 0.015) color += envReflect(R, m.rough) * F * m.tint * mix(1.0, m.ao, 0.45);
  float gloss = 1.0 - m.rough;
  if (gloss > 0.3) color += uSunColor * sh * pow(max(dot(R, uSunDir), 0.0), mix(20.0, 500.0, gloss * gloss)) * m.refl * 9.0 * gloss;
  color += m.emit;
  if (uTwin > 0.001) {
    vec3 twin;
    if (isGround) {
      int g = s - 32;
      twin = vec3(0.006, 0.018, 0.036);
      if (g == 2 || g == 3 || g == 4 || g == 22 || g == 17) twin = vec3(0.012, 0.11, 0.2);
      else if (g >= 6 && g <= 8) twin = vec3(0.004, 0.04, 0.03);
      twin += vec3(0.03, 0.22, 0.3) * gridLine(vWorld.xz, 100.0);
      if (!up) twin = vec3(0.004, 0.014, 0.03);
    } else if (vMover == 1) {
      twin = vec3(2.4, 1.3, 0.25);
    } else {
      vec3 ramp = heightRamp(H > 1.0 ? H : vWorld.y);
      float fl = pulse(vWorld.y / 4.0, 0.1, fwidth(vWorld.y) / 4.0);
      twin = ramp * (0.1 + 0.35 * max(dot(N, normalize(vec3(0.5, 0.7, -0.3))), 0.0) + 0.5 * fl + (up ? 0.35 : 0.0));
    }
    twin += vec3(0.1, 0.8, 1.0) * scanWave(vWorld.xz) * (isGround ? 0.45 : 0.7);
    color = mix(color, twin, uTwin);
  }
  color = applyFog(color, vWorld);
  outColor = vec4(color, 1.0);
}
`;

export function makeVoxelMaterial(shared) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: shared,
    vertexShader: VOXEL_VS,
    fragmentShader: VOXEL_FS,
  });
}

export function makeDepthMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: /* glsl */ `
      in vec4 aPos;
      void main() {
        vec4 wp = vec4(aPos.xyz * 0.25, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * wp;
      }
    `,
    fragmentShader: 'layout(location = 0) out vec4 outColor; void main() { outColor = vec4(1.0); }',
    side: THREE.DoubleSide,
  });
}

// 可平铺的水面法线贴图（解析波叠加）
function waterNormalTexture(size = 256) {
  const waves = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 48; i++) {
    const k = 2 + Math.floor(rnd() * rnd() * 26), a = rnd() * Math.PI * 2;
    const kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k);
    if (kx || ky) waves.push([kx, ky, rnd() * Math.PI * 2, 1 / Math.pow(Math.hypot(kx, ky), 1.25)]);
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0, dy = 0;
      for (const [kx, ky, ph, amp] of waves) {
        const c = Math.cos(((kx * x + ky * y) / size) * Math.PI * 2 + ph) * amp;
        dx += c * kx;
        dy += c * ky;
      }
      const o = (y * size + x) * 4;
      data[o] = Math.max(0, Math.min(255, 128 + dx * 34));
      data[o + 1] = Math.max(0, Math.min(255, 128 + dy * 34));
      data[o + 2] = 255;
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export function makeWaterMaterial(shared, reflectionUniforms) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, ...reflectionUniforms, uWaveTex: { value: waterNormalTexture() } },
    vertexShader: /* glsl */ `
      out vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      layout(location = 0) out vec4 outColor;
      in vec3 vWorld;
      uniform sampler2D uLightMap, uWaveTex, uReflection;
      uniform mat4 uReflMatrix;
      uniform float uHalf, uReflOn;
      ${COMMON}
      ${SHADOW}
      vec2 wave(vec2 uv) { return texture(uWaveTex, uv).xy * 2.0 - 1.0; }
      void main() {
        vec3 toCam = cameraPosition - vWorld;
        float dist = length(toCam);
        vec3 V = toCam / dist;
        vec2 p = vWorld.xz;
        float t = uTime * (0.6 + uWind * 0.4);
        vec2 g = wave(p / 137.0 + vec2(0.011, 0.007) * t) * 0.55
               + wave(p.yx / 41.0 + vec2(-0.028, 0.021) * t) * 0.6
               + wave(p / 11.3 + vec2(0.07, -0.05) * t) * 0.45;
        float amp = 0.11 + 0.035 * uWind + 0.05 * uRain;
        g *= amp;
        if (uRain > 0.0) g += (vec2(vnoise(p * 3.0 + floor(uTime * 12.0) * 7.7), vnoise(p.yx * 3.0 - floor(uTime * 12.0) * 5.3)) - 0.5) * 0.3 * uRain * (1.0 - smoothstep(30.0, 200.0, dist));
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

        float cosV = clamp(dot(n, V), 0.02, 1.0);
        float F = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
        vec3 R = reflect(-V, n);
        R.y = abs(R.y);
        vec3 refl = skyColor(normalize(R));
        if (uReflOn > 0.5) {
          vec4 pr = uReflMatrix * vec4(vWorld.x, 0.0, vWorld.z, 1.0);
          vec2 uv = pr.xy / pr.w;
          float k = 1.0 / (1.0 + dist * 0.0016);
          vec2 d = vec2(n.x * 0.34, n.z * 0.34 + (abs(n.x) + abs(n.z)) * 0.12) * (0.14 + 0.3 * k);
          vec3 acc = vec3(0.0);
          float wsum = 0.0;
          // 竖向拖影：让灯光在水面拉出长长的倒影
          float stretch = (0.004 + 0.016 * (1.0 - cosV)) * (0.5 + uWind * 0.35);
          for (int i = -3; i <= 3; i++) {
            float w = 1.0 - abs(float(i)) * 0.22;
            vec2 q = uv + d + vec2(0.0, float(i) * stretch * (0.6 + 0.8 * vnoise(p * 0.09 + float(i) * 3.1 + uTime * 0.4)));
            acc += texture(uReflection, clamp(q, vec2(0.002), vec2(0.998))).rgb * w;
            wsum += w;
          }
          refl = acc / wsum;
        }

        vec2 lmUv = (p + uHalf) / (2.0 * uHalf);
        vec4 lm = texture(uLightMap, lmUv);
        float inside = step(max(abs(p.x), abs(p.y)), uHalf);
        float shore = mix(64.0, lm.b * 63.75, inside);
        float sh = sunShadow(vWorld, vec3(0.0, 1.0, 0.0));

        vec3 deep = vec3(0.006, 0.042, 0.052), shallow = vec3(0.018, 0.085, 0.078);
        vec3 body = mix(shallow, deep, smoothstep(2.0, 45.0, shore));
        body = body * (uAmbient * 1.5 + uSunColor * (0.2 + 0.5 * sh)) + body * vec3(0.3, 0.2, 0.15) * uLights * 0.25;
        body += vec3(0.004, 0.012, 0.016) * uAmbient * (1.0 + g.x * 6.0);

        vec3 color = mix(body, refl, clamp(F * 0.95 + 0.035, 0.0, 1.0));
        vec3 h = normalize(uSunDir + V);
        float spec = pow(max(dot(n, h), 0.0), mix(1400.0, 180.0, smoothstep(100.0, 2500.0, dist)));
        color += uSunColor * spec * sh * (3.0 + 4.0 * (1.0 - uNight)) * (0.3 + F * 2.0);

        // 岸边碎浪
        float foam = (1.0 - smoothstep(0.5, 3.5 + uWind, shore)) * inside;
        if (foam > 0.0) {
          float f = smoothstep(0.55, 0.85, vnoise(p * 0.9 + vec2(sin(uTime * 0.7), cos(uTime * 0.6)) * 1.5) + foam * 0.2);
          color = mix(color, (uAmbient + uSunColor * 0.4) * 0.6, f * foam * 0.7);
        }
        // 风暴白浪
        if (uWind > 2.5) color += (uAmbient + uSunColor) * 0.4 * smoothstep(0.82, 0.95, vnoise(p * 0.12 + t * 0.6) * 0.6 + vnoise(p * 0.5 - t) * 0.4) * (uWind - 2.5) * 0.3;

        if (uTwin > 0.001) {
          vec3 twin = vec3(0.001, 0.007, 0.02) + vec3(0.008, 0.07, 0.12) * gridLine(p, 200.0) + vec3(0.05, 0.5, 0.65) * scanWave(p) * 0.35;
          twin += vec3(0.05, 0.6, 0.8) * (1.0 - smoothstep(0.5, 3.0, shore)) * inside * 0.6;
          color = mix(color, twin, uTwin);
        }
        color = applyFog(color, vWorld);
        outColor = vec4(color, 1.0);
      }
    `,
  });
}

export function makeSkyMaterial(shared, invViewProj) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, uInvVP: invViewProj },
    vertexShader: FULLSCREEN_VS,
    fragmentShader: /* glsl */ `
      layout(location = 0) out vec4 outColor;
      in vec2 vUv;
      uniform mat4 uInvVP;
      ${COMMON}
      void main() {
        vec4 f = uInvVP * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
        vec3 d = normalize(f.xyz / f.w - cameraPosition);
        vec3 col = skyColor(d);
        float s = dot(d, uSkyDir);
        col += uSunColor * smoothstep(0.99985, 0.99994, s) * 22.0 * step(-0.02, d.y) * (1.0 - uTwin);
        // 月亮
        vec3 moon = normalize(vec3(-0.45, 0.42, -0.62));
        float md = dot(d, moon);
        col += vec3(0.85, 0.9, 1.0) * uNight * (1.0 - uCloud * 0.8) * (smoothstep(0.99992, 0.99996, md) * (1.6 + 1.2 * vnoise(d.xy * 260.0)) + pow(max(md, 0.0), 900.0) * 0.12);
        // 星
        if (uNight > 0.1 && d.y > 0.02) {
          vec3 cell = floor(d * 420.0);
          float h = hash13(cell);
          float star = step(0.9975, h) * smoothstep(0.5, 0.15, length(fract(d * 420.0) - 0.5));
          col += vec3(0.8, 0.86, 1.0) * star * uNight * (0.5 + 0.5 * sin(uTime * 2.0 + h * 700.0)) * (1.0 - uCloud) * 1.3 * smoothstep(0.02, 0.3, d.y);
        }
        // 云层
        if (d.y > -0.01) {
          vec2 uv = d.xz / (max(d.y, 0.0) + 0.11);
          vec2 drift = vec2(1.0, 0.35) * uTime * 0.0035 * uWind;
          float base = fbm(uv * 0.85 + drift);
          float detail = fbm(uv * 3.1 - drift * 2.0);
          float dens = smoothstep(0.78 - uCloud * 0.55, 1.02 - uCloud * 0.4, base * 0.82 + detail * 0.36);
          float toward = fbm(uv * 0.85 + drift + uSkyDir.xz * 0.11);
          float light = clamp(0.55 + (base - toward) * 3.2, 0.0, 1.0);
          vec3 shade = uAmbient * 0.62 + uHorizon * 0.22;
          vec3 lit = shade + uSunColor * 0.34 + uSunGlow * 0.55;
          vec3 cc = mix(shade, lit, light);
          cc += uSunGlow * pow(max(s, 0.0), 8.0) * (1.0 - dens) * 1.6;
          cc += vec3(0.1, 0.055, 0.035) * uNight * (1.0 - smoothstep(0.0, 0.5, d.y));
          cc += vec3(0.7, 0.75, 1.0) * uFlash * detail * 1.4;
          col = mix(col, cc, dens * smoothstep(-0.01, 0.09, d.y) * 0.93 * (1.0 - uTwin));
        }
        // 与雾的地平线衔接
        float haze = clamp(uFog * 2200.0, 0.0, 1.0);
        col = mix(col, skyColor(normalize(vec3(d.x, 0.015, d.z))), haze * (1.0 - smoothstep(0.0, 0.22, d.y)));
        outColor = vec4(col, 1.0);
      }
    `,
    depthWrite: false,
    depthTest: false,
  });
}
