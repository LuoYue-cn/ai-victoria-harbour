// 手工建模的地标建筑
import { S, G } from '../geo.js';
import { QuadBuffer, meshSpans } from './voxel.js';
import { edgeFrames, nearestEdge, pointInRings } from './chunk.js';
import { SITE } from './sites.js';

// ---------------------------------------------------------------- 平面轮廓
const local = (cx, cz, a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return (u, v) => [cx + u * c - v * s, cz + u * s + v * c];
};
const poly = (cx, cz, a, pts) => pts.flatMap(([u, v]) => local(cx, cz, a)(u, v));
const rect = (cx, cz, a, hu, hv) => poly(cx, cz, a, [[-hu, -hv], [hu, -hv], [hu, hv], [-hu, hv]]);
const chamfer = (cx, cz, a, hu, hv, c) => poly(cx, cz, a, [[-hu + c, -hv], [hu - c, -hv], [hu, -hv + c], [hu, hv - c], [hu - c, hv], [-hu + c, hv], [-hu, hv - c], [-hu, -hv + c]]);
const notched = (cx, cz, a, h, n) => poly(cx, cz, a, [[-h + n, -h], [h - n, -h], [h - n, -h + n], [h, -h + n], [h, h - n], [h - n, h - n], [h - n, h], [-h + n, h], [-h + n, h - n], [-h, h - n], [-h, -h + n], [-h + n, -h + n]]);
const circle = (cx, cz, r, n = 28) => Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * r, cz + Math.sin((i / n) * Math.PI * 2) * r]).flat();
const star = (cx, cz, a, h) => {
  const pts = [];
  for (let i = 0; i < 16; i++) {
    const t = a + (i / 16) * Math.PI * 2, r = i % 2 ? h * 1.0 : h * 1.3;
    pts.push(cx + Math.cos(t) * r, cz + Math.sin(t) * r);
  }
  return pts;
};
const bounds = (ring) => {
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]); x1 = Math.max(x1, ring[i]);
    z0 = Math.min(z0, ring[i + 1]); z1 = Math.max(z1, ring[i + 1]);
  }
  return [x0, z0, x1, z1];
};

// ---------------------------------------------------------------- 体素构件
// fn(x, z) 返回 [底, 顶] 或 null
function field(q, [x0, z0, x1, z1], s, fn, colour, style, { base = 0, top = 0, seed = 7, ring = null, under = false } = {}) {
  const gx = Math.floor(x0 / s) * s, gz = Math.floor(z0 / s) * s;
  const w = Math.ceil((x1 - gx) / s) + 3, d = Math.ceil((z1 - gz) / s) + 3;
  const T = new Float32Array(w * d), B = new Float32Array(w * d), M = new Uint8Array(w * d);
  for (let j = 1; j < d - 1; j++) {
    for (let i = 1; i < w - 1; i++) {
      const v = fn(gx + (i - 0.5) * s, gz + (j - 0.5) * s);
      if (!v) continue;
      B[j * w + i] = Math.round(v[0] / s) * s;
      T[j * w + i] = Math.round(v[1] / s) * s;
    }
  }
  q.frame = ring ? nearestEdge(edgeFrames([ring])) : null;
  meshSpans(q, { w, d, x0: gx - s, z0: gz - s, s, top: T, bot: B, mat: M, margin: 1, bottomFaces: under, paint: (b) => b.mat(colour, style, seed, base, top - base) });
  q.frame = null;
}

function prism(q, ring, y0, y1, colour, style, opt = {}) {
  field(q, bounds(ring), opt.s || 1, (x, z) => (pointInRings(x, z, [ring]) ? [y0, y1] : null), colour, style, { base: y0, top: y1, ring, ...opt });
}

// 斜向构件：沿线段堆叠小方块
function beam(q, a, b, t = 1) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.max(1, Math.ceil(len / (t * 0.8)));
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k, z = a[2] + (b[2] - a[2]) * k;
    q.box(x - t / 2, y - t / 2, z - t / 2, x + t / 2, y + t / 2, z + t / 2);
  }
}
const column = (q, x, z, r, y0, y1) => q.box(x - r, y0, z - r, x + r, y1, z + r);

// ---------------------------------------------------------------- 各地标
const BUILD = {
  ifc2(q, y) {
    const { x, z } = SITE.ifc2, a = 0.62;
    const tiers = [[0, 24, 30, 6], [24, 232, 27, 8], [232, 300, 25.5, 8], [300, 350, 23.5, 8], [350, 378, 21, 7], [378, 394, 18, 6]];
    for (const [a0, a1, h, c] of tiers) {
      prism(q, chamfer(x, z, a, h, h, c), y + a0, y + a1, 0xb9c9d6, S.IFC, { base: y, top: y + 415 });
      q.mat(0xeef3f8, S.TRIM);
      for (const [u, v] of [[-h, 0], [h, 0], [0, -h], [0, h]]) {
        const [px, pz] = local(x, z, a)(u, v);
        q.obox(px, pz, a, 1.1, 1.1, y + a0, y + a1 + 2);
      }
    }
    // 皇冠：环绕顶部、向内收拢的竖向鳍片
    q.mat(0xf2f6fa, S.TRIM);
    for (let side = 0; side < 4; side++) {
      const b = a + (side * Math.PI) / 2;
      for (let u = -14; u <= 14; u += 4) {
        const lift = 415 - Math.abs(u) * 0.75;
        const [p0, p1] = local(x, z, b)(u, 18);
        q.obox(p0, p1, b, 0.6, 0.9, y + 380, y + lift - 9);
        const [p2, p3] = local(x, z, b)(u * 0.93, 16.4);
        q.obox(p2, p3, b, 0.6, 0.9, y + lift - 10, y + lift);
      }
    }
    prism(q, chamfer(x, z, a, 11, 11, 4), y + 394, y + 400, 0x8fa3b5, S.IFC, { base: y, top: y + 415 });
    // 裙楼商场
    prism(q, rect(x - 62, z + 34, 0.62, 62, 30), y, y + 22, 0xc9ccd0, S.PODIUM);
    prism(q, rect(x - 62, z + 34, 0.62, 56, 24), y + 22, y + 24, 0x6f8f5a, S.ROOF);
  },

  ifc1(q, y) {
    const { x, z } = SITE.ifc1, a = 0.9;
    for (const [a0, a1, h, c] of [[0, 150, 22, 7], [150, 178, 20.5, 7], [178, 194, 18, 6]]) prism(q, chamfer(x, z, a, h, h, c), y + a0, y + a1, 0xaec0cf, S.IFC, { base: y, top: y + 210 });
    q.mat(0xeef3f8, S.TRIM);
    for (let side = 0; side < 4; side++) {
      const b = a + (side * Math.PI) / 2;
      for (let u = -11; u <= 11; u += 3.6) {
        const [px, pz] = local(x, z, b)(u, 16);
        q.obox(px, pz, b, 0.5, 0.8, y + 186, y + 212 - Math.abs(u) * 0.7);
      }
    }
  },

  boc(q, y) {
    const C = [-611, 1631.5];
    const P = [[-629, 1599], [-578, 1613], [-593, 1664], [-644, 1650]]; // 北西、东北、南东、西南
    const faces = [[0, 1, 305], [1, 2, 162], [2, 3, 92], [3, 0, 232]]; // 北、东、南、西
    const tris = faces.map(([i, j, H]) => ({ ring: [C[0], C[1], P[i][0], P[i][1], P[j][0], P[j][1]], a: P[i], b: P[j], H }));
    const roofAt = (t, x, z) => {
      const dx = t.b[0] - t.a[0], dz = t.b[1] - t.a[1], len = Math.hypot(dx, dz);
      const dist = Math.abs((x - t.a[0]) * dz - (z - t.a[1]) * dx) / len; // 到外缘距离
      return y + t.H + Math.min(1, dist / 26) * 28;
    };
    for (const t of tris) {
      field(q, bounds(t.ring), 1, (px, pz) => (pointInRings(px, pz, [t.ring]) ? [y, roofAt(t, px, pz)] : null), 0x3f6f96, S.BOC, { base: y, top: y + t.H + 28, ring: t.ring });
    }
    // 花岗岩基座
    prism(q, [P[0][0], P[0][1], P[1][0], P[1][1], P[2][0], P[2][1], P[3][0], P[3][1]], y, y + 6, 0xb9b4aa, S.PLAIN);
    q.mat(0xeaf1f6, S.TRIM);
    const M = 52;
    const cross = (p0, p1, lo, hi) => {
      for (let k = 0; y + 6 + k * M < hi; k++) {
        const y0 = y + 6 + k * M, y1 = y0 + M;
        for (const [from, to] of [[p0, p1], [p1, p0]]) {
          let t0 = 0, t1 = 1;
          if (y1 > hi) t1 = (hi - y0) / M;
          if (y0 < lo) t0 = (lo - y0) / M;
          if (t1 <= t0) continue;
          const at = (t) => [from[0] + (to[0] - from[0]) * t, y0 + M * t, from[1] + (to[1] - from[1]) * t];
          beam(q, at(t0), at(t1), 1.3);
        }
      }
    };
    const out = (p, n) => [p[0] + n[0] * 0.8, p[1] + n[1] * 0.8];
    for (const t of tris) {
      const mx = (t.a[0] + t.b[0]) / 2 - C[0], mz = (t.a[1] + t.b[1]) / 2 - C[1], l = Math.hypot(mx, mz);
      const n = [mx / l, mz / l];
      const a = out(t.a, n), b = out(t.b, n);
      cross(a, b, y, y + t.H);
      beam(q, [a[0], y, a[1]], [a[0], y + t.H, a[1]], 1.6);
      beam(q, [b[0], y, b[1]], [b[0], y + t.H, b[1]], 1.6);
      beam(q, [a[0], y + t.H, a[1]], [b[0], y + t.H, b[1]], 1.3);
      beam(q, [a[0], y + t.H, a[1]], [C[0], y + t.H + 29, C[1]], 1.3);
      beam(q, [b[0], y + t.H, b[1]], [C[0], y + t.H + 29, C[1]], 1.3);
    }
    // 暴露出的斜向立面
    for (let i = 0; i < 4; i++) {
      const prev = faces[(i + 3) % 4][2], next = faces[i][2];
      cross(C, P[i], y + Math.min(prev, next), y + Math.max(prev, next));
    }
    beam(q, [C[0], y + 92, C[1]], [C[0], y + 333, C[1]], 1.4);
    // 双天线
    for (const dx of [-4, 4]) {
      q.mat(0xdfe6ea, S.METAL);
      column(q, C[0] + dx, C[1] - 6, 0.6, y + 325, y + 367);
      q.mat(0xff3020, S.LAMP);
      column(q, C[0] + dx, C[1] - 6, 0.8, y + 367, y + 369);
    }
  },

  hsbc(q, y) {
    const { x, z } = SITE.hsbc, a = 0.25;
    const at = local(x, z, a);
    // 三个不同高度的楼层体块，底层架空
    for (const [v0, v1, h, w] of [[-27, -10, 137, 29], [-10, 9, 179, 30], [9, 27, 150, 27]]) {
      prism(q, poly(x, z, a, [[-w, v0], [w, v0], [w, v1], [-w, v1]]), y + 12, y + h, 0x9aa7b0, S.HSBC, { base: y, top: y + h, under: true });
      q.mat(0x5d656d, S.METAL);
      for (let u = -w + 8; u < w - 4; u += 12) {
        const [px, pz] = at(u, (v0 + v1) / 2);
        q.obox(px, pz, a, 3, 3, y + h, y + h + 4);
      }
    }
    // 八组桅柱
    q.mat(0xd8dee2, S.METAL);
    for (const u of [-21, 21]) {
      for (const [v, h] of [[-28.5, 141], [-10, 186], [9, 186], [28.5, 154]]) {
        for (const du of [-2, 2]) {
          const [px, pz] = at(u + du, v);
          q.obox(px, pz, a, 0.9, 0.9, y, y + h);
        }
        for (let fy = 16; fy < h; fy += 12) {
          const [px, pz] = at(u, v);
          q.obox(px, pz, a, 2.2, 0.35, y + fy, y + fy + 0.75);
        }
      }
    }
    // “衣架”式悬挂桁架
    q.mat(0xe9edef, S.TRIM);
    for (const [v, h] of [[-29, 137], [28, 150]]) {
      for (const ty of [38, 70, 98, 122, 137].filter((t) => t <= h)) {
        for (const u of [-21, 21]) {
          for (const to of [u - 10, u + 10]) {
            const [ax, az] = at(u, v), [bx, bz] = at(to, v);
            beam(q, [ax, y + ty, az], [bx, y + ty - 11, bz], 1);
          }
        }
        const [ax, az] = at(-31, v), [bx, bz] = at(31, v);
        beam(q, [ax, y + ty - 11, az], [bx, y + ty - 11, bz], 0.9);
        beam(q, [ax, y + ty - 14.5, az], [bx, y + ty - 14.5, bz], 0.6);
      }
    }
    // 屋顶维护吊机与停机坪
    for (const [u, h] of [[-18, 179], [16, 179]]) {
      const [px, pz] = at(u, 0);
      q.mat(0xc8402f, S.METAL);
      q.obox(px, pz, a, 2.5, 2.5, y + h + 4, y + h + 9);
      q.obox(...at(u + 8, 0), a, 10, 0.6, y + h + 8, y + h + 9);
      q.mat(0xe8e8e8, S.METAL);
      q.obox(...at(u - 4, 0), a, 2, 1.5, y + h + 9, y + h + 11);
    }
    // 底层大堂与门前石狮
    q.mat(0x6b747c, S.HSBC, 3, y, 12);
    q.obox(x, z, a, 10, 10, y, y + 12);
    q.mat(0xb08a3e, S.METAL);
    for (const u of [-9, 9]) {
      q.obox(...at(u, -33), a, 1.4, 0.8, y + 0.8, y + 2.2);
      q.obox(...at(u + 1, -33), a, 0.6, 0.6, y + 2.2, y + 3.4);
    }
  },

  ckc(q, y) {
    const { x, z } = SITE.ckc, a = 0.78;
    prism(q, rect(x, z, a, 24, 24), y, y + 278, 0x8fa8ba, S.CKC, { base: y, top: y + 283 });
    prism(q, rect(x, z, a, 21, 21), y + 278, y + 283, 0x6d8294, S.METAL);
    q.mat(0xe7eef4, S.TRIM);
    for (let i = 0; i < 4; i++) {
      const [px, pz] = local(x, z, a + (i * Math.PI) / 2)(24, 24);
      q.obox(px, pz, a, 0.6, 0.6, y, y + 279);
    }
  },

  center(q, y) {
    const { x, z } = SITE.center;
    prism(q, star(x, z, 0.2, 18), y, y + 292, 0x7f9bb5, S.CENTER, { base: y, top: y + 346 });
    prism(q, star(x, z, 0.2, 14), y + 292, y + 302, 0x8fa9c0, S.CENTER, { base: y, top: y + 346 });
    prism(q, circle(x, z, 10, 8), y + 302, y + 310, 0x8fa9c0, S.CENTER, { base: y, top: y + 346 });
    q.mat(0xd9e2ea, S.TRIM);
    column(q, x, z, 2, y + 310, y + 318);
    column(q, x, z, 0.7, y + 318, y + 346);
    for (let h = 320; h < 340; h += 6) q.box(x - 4, y + h, z - 0.3, x + 4, y + h + 0.5, z + 0.3);
    q.mat(0xff3020, S.LAMP);
    column(q, x, z, 0.8, y + 346, y + 348);
  },

  plaza(q, y) {
    const ring = [658, 1570, 659, 1575, 610, 1579, 610, 1574, 608, 1571, 606, 1569, 602, 1566, 604, 1563, 623, 1523, 627, 1525, 630, 1525, 634, 1525, 638, 1522, 665, 1561, 661, 1564, 660, 1567];
    const cx = 633, cz = 1555;
    const shrink = (k) => ring.map((v, i) => (i % 2 ? cz + (v - cz) * k : cx + (v - cx) * k));
    prism(q, shrink(1.3), y, y + 20, 0xbfb29a, S.PODIUM);
    prism(q, ring, y + 20, y + 290, 0xc2a867, S.PLAZA, { base: y, top: y + 310 });
    for (let i = 0; i < 6; i++) {
      prism(q, shrink(0.94 - i * 0.13), y + 290 + i * 4, y + 294 + i * 4, i % 2 ? 0xd8c27c : 0xb9c2c9, S.PLAZA, { base: y, top: y + 314 });
    }
    // 三角顶冠与天线上的“灯光时钟”
    q.mat(0xf0d889, S.TRIM);
    for (const [px, pz] of [[658, 1572], [606, 1575], [630, 1525]]) beam(q, [px, y + 288, pz], [cx, y + 322, cz], 1.4);
    q.mat(0xd9dde0, S.METAL);
    column(q, cx, cz, 1.6, y + 314, y + 330);
    for (let i = 0; i < 4; i++) {
      q.mat(0xffffff, S.BEACON, i);
      column(q, cx, cz, 1.3, y + 330 + i * 9, y + 337 + i * 9);
      q.mat(0xd9dde0, S.METAL);
      column(q, cx, cz, 0.6, y + 337 + i * 9, y + 339 + i * 9);
    }
    column(q, cx, cz, 0.4, y + 366, y + 374);
  },

  jardine(q, y) {
    const { x, z } = SITE.jardine, a = 0.56;
    prism(q, rect(x, z, a, 27, 27), y, y + 8, 0x9d9a92, S.PLAIN);
    prism(q, rect(x, z, a, 22, 22), y + 8, y + 176, 0xc9c6bd, S.JARDINE, { base: y + 8, top: y + 178 });
    prism(q, rect(x, z, a, 19, 19), y + 176, y + 180, 0xaaa79f, S.PLAIN);
  },

  lippo1(q, y, id = 'lippo1') {
    const { x, z, h } = SITE[id], a = 0.66;
    const opt = { base: y, top: y + h };
    prism(q, chamfer(x, z, a, 16, 16, 6), y, y + h, 0x3b5b78, S.GLASS, opt);
    // 凸出的玻璃体块（“树熊抱树”）
    const bands = [[30, 58], [78, 106], [126, 152]];
    bands.forEach(([b0, b1], i) => {
      for (const side of [0, 1, 2, 3]) {
        const b = a + (side * Math.PI) / 2, o = (side + i) % 2 ? 3 : -3;
        const [px, pz] = local(x, z, b)(o, 17);
        prism(q, rect(px, pz, b, 7, 4), y + b0 + (side % 2) * 9, y + b1 + (side % 2) * 9, 0x54809f, S.GLASS, { ...opt, under: true });
      }
    });
    prism(q, chamfer(x, z, a, 12, 12, 4), y + h, y + h + 8, 0x54809f, S.GLASS, opt);
  },
  lippo2(q, y) { BUILD.lippo1(q, y, 'lippo2'); },

  hopewell(q, y) {
    const { x, z } = SITE.hopewell;
    prism(q, circle(x, z, 23), y, y + 204, 0xcfc9bb, S.COMMERCIAL, { base: y, top: y + 216 });
    q.mat(0xb6b0a2, S.PLAIN);
    for (let i = 0; i < 20; i++) {
      const t = (i / 20) * Math.PI * 2;
      column(q, x + Math.cos(t) * 23, z + Math.sin(t) * 23, 0.7, y, y + 204);
    }
    prism(q, circle(x, z, 27), y + 204, y + 209, 0x8a95a0, S.GLASS, { under: true });
    prism(q, circle(x, z, 21), y + 209, y + 214, 0xbab5a8, S.PLAIN);
    prism(q, circle(x, z, 8), y + 214, y + 222, 0x8a95a0, S.GLASS);
    q.mat(0xdddddd, S.METAL);
    column(q, x, z, 0.5, y + 222, y + 236);
  },

  hkcec(q, y) {
    const ring = [495, 1251, 485, 1234, 480, 1213, 482, 1179, 485, 1155, 496, 1120, 508, 1091, 522, 1079, 527, 1055, 538, 1038, 551, 1030, 566, 1031, 582, 1044, 595, 1061, 601, 1079, 614, 1088, 632, 1114, 648, 1148, 655, 1184, 652, 1218, 645, 1246, 629, 1277, 609, 1295, 551, 1300, 531, 1295, 521, 1283];
    const axis = { x: 570, z: 1040 }; // 翼尖朝海
    const wings = [
      [4, 92, 66, 50, 17, 14, 0xe4e9ec],
      [68, 170, 90, 42, 14, 11, 0xd6dde2],
      [150, 262, 78, 34, 8, 7, 0xe4e9ec],
    ];
    const roofAt = ([t0, t1, half, H, sag, lift], px, pz) => {
      const u = (px - axis.x - (pz - axis.z) * 0.08) / half, v = pz - axis.z;
      if (Math.abs(u) > 1) return null;
      const t = (v - t0 - u * u * 16 + 8) / (t1 - t0); // 平面上两翼后掠
      if (t < 0 || t > 1) return null;
      return y + H - sag * u * u + lift * Math.pow(Math.abs(u), 6) + Math.sin(t * Math.PI) * 7 + (1 - t) * 8;
    };
    field(q, bounds(ring), 1, (px, pz) => {
      if (!pointInRings(px, pz, [ring])) return null;
      let top = 1e9;
      for (const w of wings) { const r = roofAt(w, px, pz); if (r !== null) top = Math.min(top, r - 2.6); }
      return [y, top === 1e9 ? y + 24 : Math.max(y + 18, top)];
    }, 0x7fb0bd, S.GLASS, { base: y, top: y + 38, ring });
    prism(q, ring, y, y + 3, 0xc3bfb4, S.PLAIN);
    for (const w of wings) {
      const [t0, t1, half, , , , colour] = w;
      field(q, [axis.x - half - 4, axis.z + t0 - 14, axis.x + half + 24, axis.z + t1 + 14], 1, (px, pz) => {
        const roof = roofAt(w, px, pz);
        return roof === null ? null : [roof - 2.6, roof];
      }, colour, S.METAL, { under: true });
    }
    // 屋脊天窗与支柱
    q.mat(0xbcc6cc, S.METAL);
    for (let v = 24; v < 250; v += 28) {
      for (const u of [-62, 62]) {
        const px = axis.x + u + v * 0.08, pz = axis.z + v + 8;
        const r = wings.map((w) => roofAt(w, px, pz)).find((h) => h !== null);
        if (r && !pointInRings(px, pz, [ring])) column(q, px, pz, 0.8, y, r - 2);
      }
    }
    // 连接旧翼的天桥大厅
    prism(q, rect(575, 1320, 0.1, 30, 22), y + 8, y + 24, 0x8fb4bd, S.GLASS, { under: true });
  },

  bauhinia(q, y) {
    const { x, z } = SITE.bauhinia;
    prism(q, circle(x, z, 16), y, y + 1, 0x8d8a84, S.PLAIN);
    prism(q, circle(x, z, 6), y + 1, y + 2.5, 0x9c3f35, S.PLAIN, { s: 0.5 });
    prism(q, circle(x, z, 3), y + 2.5, y + 4, 0xb4554a, S.PLAIN, { s: 0.5 });
    q.mat(0xf2c14e, S.GOLD);
    column(q, x, z, 0.75, y + 4, y + 6.5);
    for (let i = 0; i < 5; i++) {
      const t = (i / 5) * Math.PI * 2;
      for (let k = 0; k < 8; k++) {
        const r = 0.8 + k * 0.45, b = t + k * 0.09, w = 0.5 + Math.sin((k / 7) * Math.PI) * 0.8;
        q.obox(x + Math.cos(b) * r, z + Math.sin(b) * r, b, 0.3, w, y + 6 + k * 0.3, y + 6.8 + k * 0.38);
      }
      beam(q, [x, y + 7, z], [x + Math.cos(t + 0.6) * 2, y + 10.5, z + Math.sin(t + 0.6) * 2], 0.3);
    }
    for (const [dx, colour] of [[-9, 0xde2a1c], [9, 0xc9353f]]) {
      q.mat(0xdfe3e6, S.METAL);
      column(q, x + dx, z + 10, 0.15, y, y + 22);
      q.mat(colour, S.PLAIN);
      q.box(x + dx + 0.15, y + 18, z + 9.9, x + dx + 6.2, y + 22, z + 10.1);
      q.mat(dx < 0 ? 0xffdd33 : 0xffffff, S.PLAIN);
      q.box(x + dx + (dx < 0 ? 0.9 : 2.4), y + (dx < 0 ? 20.3 : 19.2), z + 9.8, x + dx + (dx < 0 ? 2.1 : 4), y + (dx < 0 ? 21.5 : 20.8), z + 10.2);
    }
  },

  tamar(q, y) {
    const { x, z } = SITE.tamar, a = 0.27;
    const at = local(x, z, a);
    for (const u of [-34, 34]) {
      const [px, pz] = at(u, 0);
      prism(q, rect(px, pz, a, 15, 35), y, y + 108, 0x9fbfc9, S.GLASS, { base: y, top: y + 130 });
      prism(q, rect(...at(u + Math.sign(u) * 17, 0), a, 2.5, 35), y, y + 130, 0xdfe2df, S.CIVIC, { base: y, top: y + 130 });
    }
    prism(q, rect(x, z, a, 49, 35), y + 108, y + 130, 0xb8d0d6, S.GLASS, { base: y, top: y + 130, under: true });
    prism(q, rect(x, z, a, 52, 37), y + 130, y + 133, 0xe6e8e4, S.PLAIN);
    prism(q, rect(...at(0, 48), a, 58, 16), y, y + 9, 0xcfd2cd, S.CIVIC);
    prism(q, rect(...at(0, 48), a, 54, 13), y + 9, y + 10, 0x5f8a48, S.ROOF);
  },

  pla(q, y) {
    const { x, z } = SITE.pla, a = 0.26;
    const opt = { base: y, top: y + 113, under: true };
    prism(q, rect(x, z, a, 17, 17), y, y + 10, 0xbdb8ac, S.CIVIC, opt);
    prism(q, rect(x, z, a, 9, 9), y + 10, y + 24, 0xd2cec3, S.PLAIN, opt);
    for (let i = 0; i < 4; i++) prism(q, rect(x, z, a, 11 + i * 2.6, 11 + i * 2.6), y + 24 + i * 3, y + 27 + i * 3, 0xd8d4c8, S.PLAIN, opt);
    prism(q, rect(x, z, a, 17, 17), y + 36, y + 110, 0xc9c4b6, S.COMMERCIAL, opt);
    prism(q, rect(x, z, a, 14, 14), y + 110, y + 113, 0xaaa598, S.PLAIN, opt);
    q.mat(0xff3b25, S.LAMP);
    column(q, x, z, 2.2, y + 113, y + 114);
  },

  peak(q, y) {
    const { x, z } = SITE.peak, a = 0.05;
    const at = local(x, z, a);
    prism(q, rect(x, z, a, 34, 17), y - 6, y + 12, 0xb0ab9f, S.PODIUM);
    for (const u of [-13, 13]) {
      const [px, pz] = at(u, 0);
      prism(q, rect(px, pz, a, 4.5, 9), y + 12, y + 30, 0xa8b4bc, S.GLASS, { base: y, top: y + 45 });
    }
    const bowl = (hu, hv, b0, b1, curve, colour, style) => {
      field(q, bounds(rect(x, z, a, hu, hv)), 1, (px, pz) => {
        if (!pointInRings(px, pz, [rect(x, z, a, hu, hv)])) return null;
        const u = ((px - x) * Math.cos(a) + (pz - z) * Math.sin(a)) / hu;
        return [y + b0 + curve * 1.25 * u * u, y + b1 + curve * u * u];
      }, colour, style, { under: true, base: y, top: y + 45, ring: rect(x, z, a, hu, hv) });
    };
    bowl(34, 14, 23, 33, 11, 0x8fb0c2, S.GLASS);
    bowl(37, 16, 33, 35, 11, 0xd9dde0, S.METAL);
    bowl(30, 12, 21, 23, 11, 0xd9dde0, S.METAL);
  },

  icc(q, y) {
    const { x, z } = SITE.icc, a = 0.78;
    const opt = { base: y, top: y + 484 };
    [[0, 8, 34], [8, 18, 32], [18, 34, 30.5], [34, 390, 28.5], [390, 440, 27.5], [440, 462, 26.5]].forEach(([b0, b1, h]) => {
      prism(q, notched(x, z, a, h, 6), y + b0, y + b1, 0x9db6cc, S.ICC, opt);
    });
    // 四面向上延伸的“帆”形顶冠
    for (let i = 0; i < 4; i++) {
      const b = a + (i * Math.PI) / 2;
      const [px, pz] = local(x, z, b)(0, 24.5);
      prism(q, rect(px, pz, b, 19, 1.6), y + 462, y + 478, 0xc3d6e6, S.ICC, opt);
      prism(q, rect(px, pz, b, 13, 1.6), y + 478, y + 484, 0xc3d6e6, S.ICC, opt);
      q.mat(0xf1f7fc, S.TRIM);
      q.obox(...local(x, z, b)(0, 26.4), b, 13, 0.4, y + 483.5, y + 485);
    }
    prism(q, rect(x, z, a, 14, 14), y + 462, y + 468, 0x76879a, S.METAL);
  },

  clock(q, y) {
    const { x, z } = SITE.clock, a = 0.72;
    q.mat(0xc9c1ae, S.PLAIN);
    q.obox(x, z, a, 5.2, 5.2, y, y + 4);
    q.mat(0xa04b37, S.BRICK);
    q.obox(x, z, a, 4, 4, y + 4, y + 28);
    q.mat(0xd9d2bf, S.PLAIN);
    for (const h of [10, 16, 22, 28]) q.obox(x, z, a, 4.35, 4.35, y + h, y + h + 0.75);
    q.mat(0xa04b37, S.BRICK);
    q.obox(x, z, a, 3.6, 3.6, y + 28.75, y + 35);
    for (let i = 0; i < 4; i++) {
      const b = a + (i * Math.PI) / 2;
      const dial = (u, v, hu, h0, h1, style, colour) => {
        q.mat(colour, style);
        q.obox(...local(x, z, b)(u, v), b, hu, 0.12, y + h0, y + h1);
      };
      dial(0, -3.72, 1.6, 29.6, 34.2, S.CLOCK, 0xfbf3da);
      dial(0, -3.72, 2.2, 30.6, 33.2, S.CLOCK, 0xfbf3da);
      dial(0, -3.9, 0.12, 31.8, 33.8, S.PLAIN, 0x1b1b1b);
      dial(0.6, -3.9, 0.7, 31.7, 32.05, S.PLAIN, 0x1b1b1b);
      // 窗洞
      for (const h of [6, 12, 18, 24]) {
        q.mat(0x2a333d, S.PLAIN);
        q.obox(...local(x, z, b)(0, -4.02), b, 0.7, 0.1, y + h, y + h + 2.6);
      }
    }
    q.mat(0xd9d2bf, S.PLAIN);
    q.obox(x, z, a, 4.4, 4.4, y + 35, y + 36);
    for (let i = 0; i < 4; i++) column(q, ...local(x, z, a + (i * Math.PI) / 2)(2.6, 2.6), 0.4, y + 36, y + 40);
    for (let i = 0; i < 4; i++) {
      q.mat(0x8c8577, S.METAL);
      q.obox(x, z, a, 3.2 - i * 0.7, 3.2 - i * 0.7, y + 40 + i * 0.8, y + 40.8 + i * 0.8);
    }
    q.mat(0x555a60, S.METAL);
    column(q, x, z, 0.15, y + 43, y + 50);
  },

  cultural(q, y) {
    const ring = [213, -19, 215, 13, 247, 21, 265, 28, 277, 38, 284, 49, 304, 88, 346, 85, 338, -5, 321, -27];
    const ax = 0.64, az = 0.77; // 主轴：西北 → 东南
    const mid = (262 * ax + 8 * az);
    field(q, bounds(ring), 1, (px, pz) => {
      if (!pointInRings(px, pz, [ring])) return null;
      const t = Math.min(1, Math.abs(px * ax + pz * az - mid) / 82);
      return [y, y + 15 + 34 * Math.pow(t, 2.1)];
    }, 0xd8b49c, S.TILE, { base: y, top: y + 52, ring });
    // 檐口白边
    field(q, bounds(ring), 1, (px, pz) => {
      if (!pointInRings(px, pz, [ring])) return null;
      const t = Math.min(1, Math.abs(px * ax + pz * az - mid) / 82), h = y + 15 + 34 * Math.pow(t, 2.1);
      const inner = [[3, 0], [-3, 0], [0, 3], [0, -3]].every(([dx, dz]) => pointInRings(px + dx, pz + dz, [ring]));
      return inner ? null : [h, h + 1];
    }, 0xf0e4d6, S.TRIM);
    // 外廊柱列
    q.mat(0xe2cdbb, S.PLAIN);
    for (let k = 0; k < 12; k++) {
      const px = 214 + k * 3.2, pz = -20 - k * 0.55;
      column(q, px * 1 + k * 6, pz, 0.7, y, y + 9);
    }
    q.box(212, y + 9, -30, 322, y + 10, -20);
  },

  space(q, y) {
    const { x, z } = SITE.space;
    prism(q, circle(x, z, 27), y, y + 5, 0xd9d4c6, S.CIVIC);
    field(q, [x - 23, z - 23, x + 23, z + 23], 1, (px, pz) => {
      const r = Math.hypot(px - x, pz - z) / 22;
      return r > 1 ? null : [y + 5, y + 6 + Math.sqrt(1 - r * r) * 21];
    }, 0xe9e1cd, S.TILE);
    prism(q, rect(x + 45, z - 16, 0.08, 24, 17), y, y + 11, 0xcfc8b8, S.CIVIC);
  },

  peninsula(q, y) {
    const { x, z } = SITE.peninsula, a = -0.06;
    const u = poly(x, z + 8, a, [[-43, -28], [43, -28], [43, 36], [17, 36], [17, -2], [-17, -2], [-17, 36], [-43, 36]]);
    prism(q, u, y, y + 32, 0xe8d9b4, S.HERITAGE, { base: y, top: y + 40 });
    prism(q, u, y + 32, y + 33, 0xf4ead2, S.PLAIN);
    for (const du of [-30, 30]) prism(q, rect(x + du, z + 12, a, 12, 30), y + 33, y + 40, 0xe2d2ac, S.HERITAGE, { base: y + 33, top: y + 40 });
    prism(q, rect(x, z - 14, a, 28, 13), y + 33, y + 115, 0xe6d6b0, S.HOTEL, { base: y, top: y + 115 });
    prism(q, rect(x, z - 14, a, 30, 14), y + 112, y + 114, 0xf2e8cf, S.PLAIN, { under: true });
    prism(q, circle(x, z - 14, 10), y + 115, y + 117, 0x8b9096, S.ROOF);
    prism(q, circle(x, z + 26, 7), y, y + 1.5, 0x4aa9cf, S.PLAIN);
  },

  rosewood(q, y) {
    const { x, z } = SITE.rosewood, a = 0.04;
    const opt = { base: y, top: y + 270 };
    prism(q, chamfer(x, z, a, 26, 31, 11), y, y + 210, 0x8c8577, S.HOTEL, opt);
    prism(q, chamfer(x, z, a, 24, 29, 11), y + 210, y + 252, 0x8c8577, S.HOTEL, opt);
    prism(q, chamfer(x, z, a, 21, 25, 10), y + 252, y + 268, 0x9fb0bd, S.GLASS, opt);
    q.mat(0xc8c0ae, S.METAL);
    for (let k = -22; k <= 22; k += 7.3) {
      q.obox(...local(x, z, a)(k * 0.65, -31.3), a, 0.5, 0.5, y, y + 210);
      q.obox(...local(x, z, a)(k * 0.65, 31.3), a, 0.5, 0.5, y, y + 210);
    }
  },

  stars(q, y) {
    const path = [[560, 84], [592, 112], [665, 108], [742, 104], [800, 45], [826, 12], [872, -40], [892, -70]];
    let i = 0;
    for (let k = 0; k + 1 < path.length; k++) {
      const [ax, az] = path[k], [bx, bz] = path[k + 1], len = Math.hypot(bx - ax, bz - az);
      for (let t = 4; t < len; t += 9, i++) {
        const px = ax + ((bx - ax) * t) / len, pz = az + ((bz - az) * t) / len;
        const ang = Math.atan2(bz - az, bx - ax);
        q.mat(0x2b2d31, S.PLAIN);
        q.obox(px, pz, ang, 0.6, 0.6, y, y + 0.25);
        q.mat(0xf0c34a, S.GOLD);
        q.obox(px, pz, ang, 0.4, 0.14, y + 0.25, y + 0.5);
        q.obox(px, pz, ang + Math.PI / 2, 0.4, 0.14, y + 0.25, y + 0.5);
        if (i % 3 === 0) {
          q.mat(0x3b4048, S.METAL);
          column(q, px - 3, pz - 3, 0.12, y, y + 4.2);
          q.mat(0xfff0c8, S.LAMP);
          column(q, px - 3, pz - 3, 0.35, y + 4.2, y + 4.7);
        }
      }
    }
    // 李小龙铜像
    const [x, z] = [700, 100];
    q.mat(0x76716a, S.PLAIN);
    q.box(x - 1.2, y, z - 1.2, x + 1.2, y + 1.2, z + 1.2);
    q.mat(0x9b6b35, S.METAL);
    const at = (dx, dy, dz, w, h, d) => q.box(x + dx, y + 1.2 + dy, z + dz, x + dx + w, y + 1.2 + dy + h, z + dz + d);
    at(-0.75, 0, -0.1, 0.35, 1.1, 0.35); at(0.3, 0, 0.2, 0.35, 1.1, 0.35);
    at(-0.5, 1.05, -0.05, 1, 0.35, 0.5); at(-0.45, 1.4, 0, 0.9, 1, 0.45);
    at(-1.3, 2, 0.05, 0.9, 0.25, 0.25); at(0.4, 1.9, 0.2, 0.7, 0.25, 0.25);
    at(-1.4, 2, -0.3, 0.25, 0.25, 0.45); at(-0.25, 2.45, 0, 0.5, 0.55, 0.45);
  },

  mplus(q, y) {
    const { x, z } = SITE.mplus;
    prism(q, rect(x, z + 2, 0.02, 62, 62), y, y + 12, 0x77808a, S.GLASS);
    prism(q, rect(x, z + 2, 0.02, 64, 64), y + 12, y + 24, 0x5d6660, S.CIVIC, { under: true });
    prism(q, rect(x, z + 2, 0.02, 58, 58), y + 24, y + 25, 0x5c8548, S.ROOF);
    q.mat(0x454f4a, S.CIVIC, 9, y + 24, 66);
    q.obox(x, z + 40, 0.02, 55, 9, y + 24, y + 90);
    // 朝向维港的 LED 幕墙
    q.mat(0x1b2226, S.SCREEN);
    q.obox(x, z + 49.3, 0.02, 54, 0.25, y + 27, y + 87);
  },

  palace(q, y) {
    const { x, z } = SITE.palace, a = 0.0;
    prism(q, rect(x, z + 8, a, 82, 58), y, y + 3, 0xbab3a5, S.PLAIN);
    // 上宽下窄
    for (let k = 0; k < 13; k++) {
      const t = k / 12, hu = 40 + 18 * t * t, hv = 33 + 16 * t * t;
      prism(q, chamfer(x, z, a, hu, hv, 9), y + 3 + k * 2.8, y + 3 + (k + 1) * 2.8, k < 3 ? 0x8d7654 : 0xc09552, k < 3 ? S.GLASS : S.GOLD, { base: y, top: y + 40, under: true });
    }
    prism(q, chamfer(x, z, a, 61, 52, 10), y + 39.4, y + 41.4, 0xd8b46a, S.GOLD, { under: true });
    prism(q, rect(x, z, a, 22, 15), y + 41.4, y + 46, 0xc89a45, S.GOLD);
    q.mat(0x6b2a20, S.PLAIN);
    q.obox(x, z + 34, a, 8, 1, y + 3, y + 14);
  },

  xiqu(q, y) {
    const { x, z } = SITE.xiqu;
    for (let k = 0; k < 12; k++) {
      const t = k / 11, bulge = Math.sin(t * Math.PI) * 4;
      prism(q, chamfer(x, z, 0.02, 34 + bulge, 32 + bulge, 16), y + k * 3, y + (k + 1) * 3, 0xb7b1a6, S.METAL, { base: y, top: y + 36, under: true });
    }
    // 竖向鳍片与灯笼开口
    q.mat(0xd9d3c4, S.METAL);
    for (let i = 0; i < 56; i++) {
      const t = (i / 56) * Math.PI * 2;
      const r = 38 / Math.max(Math.abs(Math.cos(t)), Math.abs(Math.sin(t)), 0.78 * (Math.abs(Math.cos(t)) + Math.abs(Math.sin(t))));
      column(q, x + Math.cos(t) * r, z + Math.sin(t) * r, 0.5, y, y + 36 + Math.abs(Math.sin(t * 2)) * 3);
    }
    q.mat(0xffb257, S.LAMP);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) q.obox(x + sx * 27.5, z + sz * 25.5, Math.atan2(sz, sx) + Math.PI / 2, 7, 0.6, y, y + 9);
  },

  wkstation(q, y) {
    const { x, z } = SITE.wkstation;
    const ring = poly(x, z, -0.12, [[-105, -40], [-60, -105], [70, -100], [110, -20], [95, 75], [20, 105], [-75, 90]]);
    prism(q, ring, y, y + 10, 0x86a3b0, S.GLASS);
    const roof = (px, pz) => {
      const u = (px - x) / 110, v = (pz - z) / 105;
      return y + 14 + 17 * Math.exp(-((u + 0.1) ** 2 * 3 + (v - 0.35) ** 2 * 6)) + 7 * Math.sin(u * 5 + v * 2) * Math.cos(v * 3.5);
    };
    field(q, bounds(ring), 2, (px, pz) => (pointInRings(px, pz, [ring]) ? [y + 10, roof(px, pz)] : null), 0xc4ccd1, S.METAL, { under: true, ring });
    // 屋顶步道与绿化
    field(q, bounds(ring), 2, (px, pz) => {
      if (!pointInRings(px, pz, [ring])) return null;
      const h = Math.round(roof(px, pz) / 2) * 2;
      return Math.sin(px * 0.09 + pz * 0.05) > 0.55 ? [h, h + 2] : null;
    }, 0x5a8a45, S.FOLIAGE);
  },

  coliseum(q, y) {
    const { x, z } = SITE.coliseum, a = 0.09;
    prism(q, rect(x, z + 6, a, 100, 62), y, y + 8, 0xb7b0a3, S.PODIUM);
    for (let k = 0; k < 10; k++) {
      const h = 27 + k * 3.4;
      prism(q, chamfer(x, z, a, h, h, 7), y + 8 + k * 3, y + 11 + k * 3, k % 3 === 1 ? 0x9a4a3c : 0xd8d2c4, k % 3 === 1 ? S.PLAIN : S.TILE, { under: true });
    }
    prism(q, chamfer(x, z, a, 56, 56, 7), y + 38, y + 41, 0x8d929a, S.ROOF);
    prism(q, rect(x, z, a, 24, 24), y + 41, y + 44, 0xaab0b6, S.ROOF);
  },

  tstpier(q, y) {
    // 天星码头入口标识与候船廊
    const x = 92, z = 40;
    q.mat(0x1f6b4a, S.PLAIN);
    for (const dx of [-12, -4, 4, 12]) column(q, x + dx, z, 0.3, y, y + 5);
    q.box(x - 14, y + 5, z - 3, x + 14, y + 6, z + 3);
    q.mat(0xf4f1e6, S.TRIM);
    q.box(x - 8, y + 6, z - 0.3, x + 8, y + 7.6, z + 0.3);
  },

  cenpier(q, y) {
    const x = -652, z = 772, a = 0.38;
    q.mat(0xd9d6c2, S.HERITAGE, 5, y, 30);
    q.obox(x, z, a, 4.5, 4.5, y + 8, y + 24);
    for (let i = 0; i < 4; i++) {
      const b = a + (i * Math.PI) / 2;
      q.mat(0xfbf3da, S.CLOCK);
      q.obox(...local(x, z, b)(0, -4.6), b, 2, 0.12, y + 19, y + 23);
      q.mat(0x1b1b1b, S.PLAIN);
      q.obox(...local(x, z, b)(0, -4.8), b, 0.15, 0.1, y + 21, y + 22.7);
      q.obox(...local(x, z, b)(0.55, -4.8), b, 0.6, 0.1, y + 20.9, y + 21.2);
    }
    for (let i = 0; i < 4; i++) {
      q.mat(0x46705d, S.METAL);
      q.obox(x, z, a, 5 - i * 1.3, 5 - i * 1.3, y + 24 + i * 1.2, y + 25.2 + i * 1.2);
    }
    q.mat(0x555a60, S.METAL);
    column(q, x, z, 0.15, y + 29, y + 34);
  },

  wheel(q, y) {
    const { x, z } = SITE.wheel;
    q.mat(0xe8eaec, S.METAL);
    for (const s of [-3, 3]) {
      for (const dx of [-13, 13]) beam(q, [x + dx, y, z + s], [x, y + 32, z + s], 1.1);
    }
    q.mat(0x8d9096, S.PLAIN);
    q.box(x - 18, y, z - 7, x + 18, y + 1.5, z + 7);
  },
};

export function buildLandmarks(builder) {
  const out = [];
  for (const [id, fn] of Object.entries(BUILD)) {
    const site = SITE[id];
    const type = builder.typeAt(site.x, site.z);
    const y = type === G.WATER ? 3 : Math.round(builder.groundTop(site.x, site.z, 1, type));
    const q = new QuadBuffer(8192);
    fn(q, y);
    out.push({ id, y, mesh: q.finish() });
  }
  return out;
}

// 摩天轮转盘（以轮心为原点，位于 XY 平面）
export function buildWheel() {
  const q = new QuadBuffer(2048);
  const R = 27;
  for (const s of [-1.6, 1.6]) {
    q.mat(0xf4f6f8, S.TRIM);
    for (let i = 0; i < 96; i++) {
      const t = (i / 96) * Math.PI * 2, x = Math.cos(t) * R, y = Math.sin(t) * R;
      q.box(x - 0.6, y - 0.6, s - 0.3, x + 0.6, y + 0.6, s + 0.3);
    }
    q.mat(0xc9cdd2, S.METAL);
    for (let i = 0; i < 20; i++) {
      const t = (i / 20) * Math.PI * 2;
      beam(q, [0, 0, s], [Math.cos(t) * R, Math.sin(t) * R, s], 0.35);
    }
  }
  q.mat(0x555b62, S.METAL);
  q.box(-2, -2, -3.4, 2, 2, 3.4);
  return q.finish();
}
