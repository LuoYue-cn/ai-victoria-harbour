export default async ({ page, settle, shot }) => {
  const go = async (name, fn, arg, wait = 2500) => {
    await page.evaluate(fn, arg);
    await settle(wait);
    await shot(name);
  };
  await go('26-twin', () => { const a = window.__app; a.env.hour = 16.5; a.flyTo('overview', true); a.twin.toggle(true); }, null, 4000);
  await settle(500);
  await page.mouse.click(560, 560);
  await page.waitForTimeout(800);
  await shot('27-twin-pick');
  await go('28-ferry', () => { const a = window.__app; a.twin.toggle(false); a.twin.clear(); document.getElementById('card').hidden = true; a.env.hour = 17.2; a.ride('star'); a.boats.ferries.star.wait = 0; }, null, 16000);
  await go('29-hkcec', () => { const a = window.__app; a.env.hour = 16.4; a.ui.select('hkcec', true); }, null, 4500);
  await go('30-boc', () => { window.__app.ui.select('boc', true); }, null, 4500);
  await go('31-temple-shops', () => { const a = window.__app; document.getElementById('card').hidden = true; a.env.hour = 19.3; a.walkTo('mongkok'); a.controls.lookYaw += 0.9; a.controls.lookPitch = 0; }, null, 3500);
  await go('32-clock', () => { const a = window.__app; a.env.hour = 17; a.walkTo('clock'); }, null, 3500);
};
