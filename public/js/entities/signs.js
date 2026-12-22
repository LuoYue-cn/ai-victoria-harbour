// 街道霓虹招牌：文字图集 + 实例化面片
import * as THREE from 'three';
import { COMMON } from '../render/glsl.js';
import { LAYER } from '../render/engine.js';

const VERTICAL = ['茶餐廳', '麻雀館', '金行', '大藥房', '燒臘飯店', '海鮮酒家', '足浴按摩', '鐘錶珠寶', '涼茶舖', '雲吞麵', '當舖', '電器', '跌打醫館', '髮型屋', '甜品', '冰室', '酒店', '卡拉OK', '眼鏡', '參茸海味', '琴行', '麵家', '火鍋', '找換店', '影音', '車仔麵', '蛇羹', '婚紗', '茶莊', '補習社', '餅家', '打邊爐'];
const HORIZONTAL = ['周記茶餐廳', '喜樂餅家', '新興大藥房', '旺角麻雀', '金龍海鮮酒家', 'KARAOKE', 'HOTEL', 'OPEN 24HR', '恆昌金行', '永利找換', '海角冰室', '勝利燒臘', 'NOODLES', '鴻運火鍋', '珍味甜品', '光明電器', 'BAR & GRILL', '寶華鐘錶', '益生堂藥材', '港式奶茶', '明珠酒樓', 'SAUNA', '街坊腸粉', '陳記車房', '文華理髮', 'COFFEE', '同興雜貨', '晴川粥麵', '月灣餐廳', '雲海茶樓', '阿源牛腩', '深水埗電腦'];
const NEON = ['#ff3b57', '#ff4fc3', '#35e8ff', '#5dff8b', '#ffd23f', '#ff8a2b', '#ffffff', '#7aa2ff', '#ff2e2e'];

function atlas() {
  const size = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const font = '"Noto Sans CJK HK", "Noto Sans HK", "PingFang HK", "Microsoft JhengHei", "Noto Sans CJK TC", sans-serif';
  const panel = (x, y, w, h, i) => {
    const colour = NEON[(i * 5 + 3) % NEON.length];
    const solid = i % 3 === 0;
    g.fillStyle = solid ? ['#b3181f', '#0d5a46', '#12356e', '#8a5a00'][i % 4] : '#0c0a10';
    g.fillRect(x + 4, y + 4, w - 8, h - 8);
    g.strokeStyle = colour;
    g.lineWidth = 6;
    g.strokeRect(x + 11, y + 11, w - 22, h - 22);
    g.fillStyle = solid ? '#fff4d8' : colour;
    g.shadowColor = colour;
    g.shadowBlur = 16;
  };
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  VERTICAL.forEach((text, i) => {
    const w = 128, h = 512, x = (i % 16) * w, y = Math.floor(i / 16) * h;
    panel(x, y, w, h, i);
    const chars = [...text];
    const fs = Math.min(92, 460 / chars.length);
    g.font = `900 ${fs}px ${font}`;
    chars.forEach((c, k) => g.fillText(c, x + w / 2, y + h / 2 + (k - (chars.length - 1) / 2) * fs * 1.06));
    g.shadowBlur = 0;
  });
  HORIZONTAL.forEach((text, i) => {
    const w = 512, h = 128, x = (i % 4) * w, y = 1024 + Math.floor(i / 4) * h;
    panel(x, y, w, h, i + 7);
    g.font = `900 72px ${font}`;
    g.fillText(text, x + w / 2, y + h / 2 + 4, w - 48);
    g.shadowBlur = 0;
  });
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export function makeSignFactory(shared) {
  const material = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...shared, uAtlas: { value: atlas() } },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      in vec3 iPos;
      in vec4 iData; // 朝向, 宽, 高, 图块
      out vec2 vUv;
      out vec3 vWorld;
      flat out float vSeed;
      void main() {
        float c = cos(iData.x), s = sin(iData.x);
        vec3 p = vec3(position.x * iData.y * c + position.z * s, position.y * iData.z, -position.x * iData.y * s + position.z * c);
        vWorld = p + iPos;
        float t = iData.w;
        vec2 size = t < 32.0 ? vec2(0.0625, 0.25) : vec2(0.25, 0.0625);
        vec2 org = t < 32.0 ? vec2(mod(t, 16.0) * 0.0625, floor(t / 16.0) * 0.25) : vec2(mod(t - 32.0, 4.0) * 0.25, 0.5 + floor((t - 32.0) / 4.0) * 0.0625);
        vec2 local = vec2(uv.x, 1.0 - uv.y);
        if (position.z < 0.0) local.x = 1.0 - local.x;
        vec2 a = org + local * size;
        vUv = vec2(a.x, 1.0 - a.y);
        vSeed = fract(sin(dot(iPos.xz, vec2(12.9, 78.2))) * 43758.5);
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      layout(location = 0) out vec4 outColor;
      in vec2 vUv;
      in vec3 vWorld;
      flat in float vSeed;
      uniform sampler2D uAtlas;
      ${COMMON}
      void main() {
        vec3 c = pow(texture(uAtlas, vUv).rgb, vec3(2.2));
        float flicker = vSeed > 0.93 ? 0.55 + 0.45 * step(0.3, fract(sin(floor(uTime * 11.0 + vSeed * 50.0) * 7.31) * 91.7)) : 1.0;
        vec3 day = c * (uAmbient * 0.9 + uSunColor * 0.28);
        vec3 col = mix(day, c * 4.2 * flicker + c * uAmbient, uLights);
        outColor = vec4(applyFog(col, vWorld), 1.0);
      }
    `,
  });
  // 有厚度感的两片面
  const base = new THREE.BufferGeometry();
  const pos = [], uv = [], idx = [];
  for (const [z, flip] of [[0.09, false], [-0.09, true]]) {
    const o = pos.length / 3;
    pos.push(-0.5, -0.5, z, 0.5, -0.5, z, 0.5, 0.5, z, -0.5, 0.5, z);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    if (flip) idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
    else idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  base.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  base.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  base.setIndex(idx);

  return {
    // data: 每个招牌 9 个数 [x, y, z, 朝向, 宽, 高, 图块, 墙面x, 墙面z]
    create(data) {
      const n = data.length / 9;
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      g.setAttribute('position', base.attributes.position);
      g.setAttribute('uv', base.attributes.uv);
      const p = new Float32Array(n * 3), d = new Float32Array(n * 4);
      const box = new THREE.Box3(), v = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        const o = i * 9;
        p.set([data[o], data[o + 1], data[o + 2]], i * 3);
        d.set([data[o + 3], data[o + 4], data[o + 5], data[o + 6]], i * 4);
        box.expandByPoint(v.set(data[o], data[o + 1], data[o + 2]));
      }
      g.setAttribute('iPos', new THREE.InstancedBufferAttribute(p, 3));
      g.setAttribute('iData', new THREE.InstancedBufferAttribute(d, 4));
      g.instanceCount = n;
      box.expandByScalar(6);
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(g, material);
      mesh.layers.set(LAYER.MAIN);
      mesh.matrixAutoUpdate = false;
      return mesh;
    },
    dispose(mesh) {
      mesh.geometry.index = null;
      mesh.geometry.deleteAttribute('position');
      mesh.geometry.deleteAttribute('uv');
      mesh.geometry.dispose();
    },
  };
}
