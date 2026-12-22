export default async ({ page, settle, shot }) => {
  page.on('response', (r) => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url()); });
  await page.reload();
  await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
  await page.evaluate(() => { window.__app.engine.lockScale = true; });
  const go = async (name, fn, arg, wait = 2500) => {
    await page.evaluate(fn, arg);
    await settle(wait);
    await shot(name);
  };
  await go('16-ferry', () => { const a = window.__app; a.env.hour = 17.4; a.ride('star'); a.boats.ferries.star.wait = 0; a.controls.lookYaw = 0; }, null, 14000);
  await go('17-rain', () => { const a = window.__app; a.setWeather('rain'); a.env.hour = 19; a.walkTo('nathan'); }, null, 9000);
  await go('18-typhoon', () => { const a = window.__app; a.setWeather('typhoon'); a.env.hour = 15; a.flyTo('tst', true); }, null, 7000);
  await go('19-haze-morning', () => { const a = window.__app; a.setWeather('haze'); a.env.hour = 7.6; a.flyTo('classic', true); }, null, 7000);
  await page.evaluate(() => { const a = window.__app; a.setWeather('clear'); a.env.hour = 16.4; a.env.update(0); });
  for (const [name, id] of [['20-boc', 'boc'], ['21-hkcec', 'hkcec'], ['22-icc', 'icc'], ['23-palace', 'palace'], ['24-cultural', 'cultural']]) {
    await go(name, (i) => window.__app.ui.select(i, true), id, 4500);
  }
  await go('25-tour', () => { document.getElementById('card').hidden = true; window.__app.setMode('tour'); }, null, 7000);
};
