export default async ({ page, settle, shot }) => {
  await settle(1000);
  await page.evaluate(() => { const a = window.__app; a.env.hour = 19.3; a.walkTo('temple'); a.controls.lookPitch = 0.02; });
  await settle(4000);
  await shot('final-temple');
  await page.evaluate(() => window.__app.setMode('tour'));
  await page.evaluate(() => { const c = window.__app.controls; c.tour.i = 1; c.tour.t = 7; window.__app.env.hour = 17.25; window.__app.ui.caption(c.tour.shots[1].title); });
  await settle(2500);
  await shot('final-tour');
  await page.setViewportSize({ width: 390, height: 780 });
  await page.keyboard.press('Digit1');
  await page.evaluate(() => { window.__app.env.hour = 17.3; window.__app.flyTo('tst', true); window.__app.engine.resize(); });
  await settle(3000);
  await shot('final-mobile');
};
