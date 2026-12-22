// 各机位帧率与内存占用
export default async ({ page, settle }) => {
  const gpu = await page.evaluate(() => `${window.__app.engine.gpu} · 自动画质 ${window.__app.engine.autoQuality} · 当前 ${window.__app.engine.qualityName} · 隔离 ${crossOriginIsolated}`);
  console.log(gpu);
  const cases = [['全景', () => window.__app.flyTo('overview', true)], ['尖沙咀看中环', () => window.__app.flyTo('tst', true)], ['山顶俯瞰', () => window.__app.flyTo('classic', true)], ['旺角步行', () => window.__app.walkTo('mongkok')], ['星光大道', () => window.__app.walkTo('stars')]];
  for (const [name, fn] of cases) {
    await page.evaluate(fn);
    await settle(1000);
    const r = await page.evaluate(async () => {
      let n = 0;
      const t0 = performance.now();
      await new Promise((done) => { const f = () => { n++; performance.now() - t0 < 4000 ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); });
      const a = window.__app;
      return { fps: (n / (performance.now() - t0)) * 1000, heap: performance.memory?.usedJSHeapSize / 1e6, quads: a.world.stats.quads / 1e6, size: `${a.engine.width}×${a.engine.height}` };
    });
    console.log(name.padEnd(8, '　'), `${r.fps.toFixed(0)} fps`, `JS堆 ${r.heap.toFixed(0)} MB`, `常驻四边形 ${r.quads.toFixed(1)} M`, r.size);
  }
};
