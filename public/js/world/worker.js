// 区块生成线程
import { CityBuilder } from './chunk.js';
import { transferList } from './voxel.js';

let builder;
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    builder = new CityBuilder({
      ground: new Uint8Array(m.ground),
      height: new Int16Array(m.height),
      city: JSON.parse(new TextDecoder().decode(m.city)),
    });
    self.postMessage({ type: 'ready' });
    return;
  }
  const out = builder.build(m.cx, m.cz, m.lod);
  const transfer = transferList(out.mesh);
  if (out.signs) transfer.push(out.signs.buffer);
  if (out.collision) transfer.push(...Object.values(out.collision).map((a) => a.buffer));
  self.postMessage({ type: 'chunk', cx: m.cx, cz: m.cz, lod: m.lod, ...out }, transfer);
};
