// 体素网格化：四边形缓冲、高度场（区间）网格器、三维体素栅格与贪心合并
// 顶点格式（16 字节）：
//   Int16×4  位置 xyz + 立面横向坐标 u（单位 0.25 m）
//   Uint8×4  颜色 rgb + 材质风格
//   Uint8×4  墙面真实朝向 / 随机种子 / 基底高度÷2 / 顶部高度÷2

const TAU = Math.PI * 2;

export class QuadBuffer {
  constructor(cap = 1024) {
    this.n = 0;
    this.cap = cap;
    this.pos = new Int16Array(cap * 16);
    this.col = new Uint8Array(cap * 16);
    this.dat = new Uint8Array(cap * 16);
    this.colour = 0xffffff;
    this.style = 9;
    this.seed = 0;
    this.base = 0;
    this.top = 0;
    this.frame = null; // (mx, mz) => {ox, oz, tx, tz, u0, a}
  }

  mat(colour, style, seed = 0, base = 0, top = 0) {
    this.colour = colour;
    this.style = style;
    this.seed = seed & 255;
    this.base = Math.max(0, Math.min(255, Math.round(base / 2)));
    this.top = Math.max(0, Math.min(255, Math.round(top / 2)));
    return this;
  }

  grow() {
    const cap = this.cap * 2;
    for (const [k, C] of [['pos', Int16Array], ['col', Uint8Array], ['dat', Uint8Array]]) {
      const a = new C(cap * 16);
      a.set(this[k]);
      this[k] = a;
    }
    this.cap = cap;
  }

  // 任意四点，逆时针朝外；n = 0:+x 1:-x 2:+y 3:-y 4:+z 5:-z，-1 为斜面
  quad(n, p) {
    if (this.n >= this.cap) this.grow();
    const o = this.n * 16;
    const r = (this.colour >> 16) & 255, g = (this.colour >> 8) & 255, b = this.colour & 255;
    let f = null, ang = 0, ox = 0, oz = 0, tx = 0, tz = 0, u0 = 0;
    if (n !== 2 && n !== 3) {
      if (this.frame) f = this.frame((p[0] + p[3] + p[6] + p[9]) / 4, (p[2] + p[5] + p[8] + p[11]) / 4);
      if (f) ({ ox, oz, tx, tz, u0, a: ang } = f);
      else if (n === 0) { tz = -1; ang = 0; }
      else if (n === 1) { tz = 1; ang = Math.PI; }
      else if (n === 4) { tx = 1; ang = Math.PI / 2; }
      else { tx = -1; ang = -Math.PI / 2; }
    }
    const a8 = Math.round((((ang % TAU) + TAU) % TAU) / TAU * 256) & 255;
    for (let v = 0; v < 4; v++) {
      const k = o + v * 4;
      const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
      this.pos[k] = Math.round(x * 4);
      this.pos[k + 1] = Math.round(y * 4);
      this.pos[k + 2] = Math.round(z * 4);
      this.pos[k + 3] = Math.round((u0 + (x - ox) * tx + (z - oz) * tz) * 4);
      this.col[k] = r; this.col[k + 1] = g; this.col[k + 2] = b; this.col[k + 3] = this.style;
      this.dat[k] = a8; this.dat[k + 1] = this.seed; this.dat[k + 2] = this.base; this.dat[k + 3] = this.top;
    }
    this.n++;
  }

  face(n, x0, y0, z0, x1, y1, z1) {
    switch (n) {
      case 0: return this.quad(0, [x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1]);
      case 1: return this.quad(1, [x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0]);
      case 2: return this.quad(2, [x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0]);
      case 3: return this.quad(3, [x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1]);
      case 4: return this.quad(4, [x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1]);
      default: return this.quad(5, [x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0]);
    }
  }

  // faces 位掩码：1:+x 2:-x 4:+y 8:-y 16:+z 32:-z
  box(x0, y0, z0, x1, y1, z1, faces = 63) {
    for (let n = 0; n < 6; n++) if (faces & (1 << n)) this.face(n, x0, y0, z0, x1, y1, z1);
  }

  // 绕 y 轴旋转的盒子，中心 (cx, cz)，半长 hu（沿 ang）半宽 hv
  obox(cx, cz, ang, hu, hv, y0, y1) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const pt = (u, v) => [cx + u * c - v * s, cz + u * s + v * c];
    const a = pt(-hu, -hv), b = pt(hu, -hv), d = pt(hu, hv), e = pt(-hu, hv);
    const side = (p, q) => this.quad(-1, [q[0], y0, q[1], p[0], y0, p[1], p[0], y1, p[1], q[0], y1, q[1]]);
    side(a, b); side(b, d); side(d, e); side(e, a);
    this.quad(2, [e[0], y1, e[1], d[0], y1, d[1], b[0], y1, b[1], a[0], y1, a[1]]);
    this.quad(3, [a[0], y0, a[1], b[0], y0, b[1], d[0], y0, d[1], e[0], y0, e[1]]);
  }

  finish() {
    if (!this.n) return null;
    let x0 = 32767, y0 = 32767, z0 = 32767, x1 = -32768, y1 = -32768, z1 = -32768;
    for (let k = 0; k < this.n * 16; k += 4) {
      const x = this.pos[k], y = this.pos[k + 1], z = this.pos[k + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    return { n: this.n, pos: this.pos.slice(0, this.n * 16), col: this.col.slice(0, this.n * 16), dat: this.dat.slice(0, this.n * 16), box: [x0, y0, z0, x1, y1, z1] };
  }
}

export const transferList = (mesh) => (mesh ? [mesh.pos.buffer, mesh.col.buffer, mesh.dat.buffer] : []);

// ------------------------------------------------------------------ 区间网格器
// 每个格子占据竖直区间 [bot, top]；top <= bot 视为空。mat 为材质键，paint(q, key) 设置材质。
export function meshSpans(q, { w, d, x0, z0, s, top, bot, mat, paint, margin = 0, bottomFaces = false, skirt = 0 }) {
  const filled = (i, j) => i >= 0 && j >= 0 && i < w && j < d && top[j * w + i] > bot[j * w + i];

  const greedy = (arr, up) => {
    const used = new Uint8Array(w * d);
    const ok = (i, j, v, m) => { const k = j * w + i; return !used[k] && filled(i, j) && arr[k] === v && mat[k] === m; };
    for (let j = margin; j < d - margin; j++) {
      for (let i = margin; i < w - margin; i++) {
        const k = j * w + i;
        if (used[k] || !filled(i, j)) continue;
        const v = arr[k], m = mat[k];
        let a = 1;
        while (i + a < w - margin && ok(i + a, j, v, m)) a++;
        let b = 1;
        grow: while (j + b < d - margin) {
          for (let u = 0; u < a; u++) if (!ok(i + u, j + b, v, m)) break grow;
          b++;
        }
        for (let y = 0; y < b; y++) used.fill(1, (j + y) * w + i, (j + y) * w + i + a);
        paint(q, m);
        q.face(up ? 2 : 3, x0 + i * s, v, z0 + j * s, x0 + (i + a) * s, v, z0 + (j + b) * s);
      }
    }
  };
  greedy(top, true);
  if (bottomFaces) greedy(bot, false);

  for (const [n, di, dj] of [[0, 1, 0], [1, -1, 0], [4, 0, 1], [5, 0, -1]]) {
    const alongZ = di !== 0;
    const lines = alongZ ? w : d, len = alongZ ? d : w;
    for (let part = 0; part < (bottomFaces ? 2 : 1); part++) {
      for (let l = margin; l < lines - margin; l++) {
        const outer = skirt && l === ((di || dj) > 0 ? lines - margin - 1 : margin);
        let start = -1, lo = 0, hi = 0, key = 0;
        for (let t = margin; t <= len - margin; t++) {
          let a = 0, b = 0, m = 0;
          if (t < len - margin) {
            const i = alongZ ? l : t, j = alongZ ? t : l;
            if (filled(i, j)) {
              const k = j * w + i;
              m = mat[k];
              if (!filled(i + di, j + dj)) {
                if (part === 0) { a = bot[k]; b = top[k]; }
              } else {
                const o = (j + dj) * w + i + di;
                if (part === 0) { if (top[k] > top[o]) { a = Math.max(top[o], bot[k]); b = top[k]; } }
                else if (bot[k] < bot[o]) { a = bot[k]; b = Math.min(bot[o], top[k]); }
                // 区块边缘加裙边，遮住不同精度之间的缝隙
                if (outer && part === 0) { b = top[k]; a = Math.min(b > a ? a : b, top[k] - skirt); }
              }
            }
          }
          if (start >= 0 && (a !== lo || b !== hi || m !== key || b <= a)) {
            const p = l * s;
            paint(q, key);
            if (alongZ) q.face(n, x0 + p, lo, z0 + start * s, x0 + p + s, hi, z0 + t * s);
            else q.face(n, x0 + start * s, lo, z0 + p, x0 + t * s, hi, z0 + p + s);
            start = -1;
          }
          if (start < 0 && b > a) { start = t; lo = a; hi = b; key = m; }
        }
      }
    }
  }
}

// ------------------------------------------------------------------ 体素栅格
export class VoxelGrid {
  constructor(x0, y0, z0, w, h, d, s = 1) {
    Object.assign(this, { x0, y0, z0, w, h, d, s });
    this.v = new Uint8Array(w * h * d);
  }

  set(i, j, k, m) {
    if (i >= 0 && j >= 0 && k >= 0 && i < this.w && j < this.h && k < this.d) this.v[(j * this.d + k) * this.w + i] = m;
  }

  // palette[m] = [colour, style, seed]
  mesh(q, palette, base, top) {
    const unit = this.s;
    const dim = [this.w, this.h, this.d];
    const origin = [this.x0, this.y0, this.z0];
    const stride = [1, this.w * this.d, this.w];
    const lo = [0, 0, 0], hi = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      const u = axis === 0 ? 2 : 0, v = axis === 1 ? 2 : 1;
      const du = dim[u], dv = dim[v], su = stride[u], sv = stride[v], sa = stride[axis];
      const mask = new Uint8Array(du * dv);
      for (let side = 0; side < 2; side++) {
        const n = axis * 2 + side;
        const step = side === 0 ? 1 : -1;
        for (let a = 0; a < dim[axis]; a++) {
          let any = false;
          const edge = a + step < 0 || a + step >= dim[axis];
          for (let b = 0; b < dv; b++) {
            let p = a * sa + b * sv;
            for (let c = 0; c < du; c++, p += su) {
              const m = this.v[p];
              const show = m && (edge || !this.v[p + step * sa]) ? m : 0;
              mask[b * du + c] = show;
              if (show) any = true;
            }
          }
          if (!any) continue;
          for (let b = 0; b < dv; b++) {
            for (let c = 0; c < du;) {
              const m = mask[b * du + c];
              if (!m) { c++; continue; }
              let cw = 1;
              while (c + cw < du && mask[b * du + c + cw] === m) cw++;
              let ch = 1;
              grow: while (b + ch < dv) {
                for (let t = 0; t < cw; t++) if (mask[(b + ch) * du + c + t] !== m) break grow;
                ch++;
              }
              for (let y = 0; y < ch; y++) mask.fill(0, (b + y) * du + c, (b + y) * du + c + cw);
              lo[axis] = origin[axis] + a * unit; hi[axis] = lo[axis] + unit;
              lo[u] = origin[u] + c * unit; hi[u] = origin[u] + (c + cw) * unit;
              lo[v] = origin[v] + b * unit; hi[v] = origin[v] + (b + ch) * unit;
              const pal = palette[m];
              q.mat(pal[0], pal[1], pal[2] || 0, base, top);
              q.face(n, lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]);
              c += cw;
            }
          }
        }
      }
    }
  }
}

export const hash2 = (x, y, s = 0) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
