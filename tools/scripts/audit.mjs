// 巡游镜头不穿楼、地标“步行前往”落点合法，并截取各分镜中点
export default async ({ page, settle, shot }) => {
  await settle(1000);
  const tour = await page.evaluate(async () => {
    const { SHOTS } = await import('./js/main.js');
    const { pointInRings } = await import('./js/world/chunk.js');
    const b = window.__app.world.builder;
    return SHOTS.map((s) => {
      let hits = 0;
      for (let i = 0; i <= 60; i++) {
        const [x, y, z] = s.from.map((v, k) => v + (s.to[k] - v) * (i / 60));
        if (b.buildings.some((o) => x >= o.x0 - 2 && x <= o.x1 + 2 && z >= o.z0 - 2 && z <= o.z1 + 2 && y < o.base + o.h + 2 && pointInRings(x, z, o.rings))) hits++;
        else if (y < b.heightAt(x, z) + 3) hits++;
      }
      return `${s.title}:${hits}`;
    });
  });
  console.log('巡游穿模采样数', tour.join('  '));
  const walks = await page.evaluate(async () => {
    const { LANDMARK_SITES } = await import('./js/world/sites.js');
    const app = window.__app, bad = [];
    for (const s of LANDMARK_SITES.filter((v) => v.label !== false)) {
      app.walkToSite(s.id);
      const p = app.controls.pos, t = app.world.typeAt(p.x, p.z);
      const solid = app.world.solidsAt(p.x, p.z, []);
      let inside = false;
      for (let i = 0; i < solid.length; i += 2) if (solid[i] < p.y + 1.6 && solid[i + 1] > p.y + 0.2) inside = true;
      if (t === 0 || t === 20 || inside) bad.push(`${s.id}(类型${t}${inside ? ',在实体内' : ''})`);
    }
    return bad;
  });
  console.log('步行落点异常', walks.length ? walks.join(' ') : '无');
  const n = await page.evaluate(async () => {
    const { SHOTS } = await import('./js/main.js');
    window.__app.setMode('tour');
    return SHOTS.length;
  });
  for (let i = 0; i < n; i++) {
    await page.evaluate((k) => { const c = window.__app.controls; c.tour.i = k; c.tour.t = c.tour.shots[k].dur * 0.45; window.__app.env.hour = c.tour.shots[k].hour; window.__app.ui.caption(c.tour.shots[k].title); }, i);
    await settle(1200);
    await page.evaluate((k) => { const c = window.__app.controls; c.tour.i = k; c.tour.t = c.tour.shots[k].dur * 0.5; }, i);
    await page.waitForTimeout(100);
    await shot(`tour-${i + 1}`);
  }
  await page.keyboard.press('Digit1');
  await page.evaluate(() => { const a = window.__app; a.env.hour = 14; a.walkTo('temple'); a.controls.lookPitch = -0.12; });
  await settle(3000);
  await shot('35-people');
  await page.evaluate(() => { const a = window.__app; a.env.hour = 17.2; a.ride('star'); a.boats.ferries.star.wait = 0; });
  await settle(9000);
  await shot('36-ferry');
};
