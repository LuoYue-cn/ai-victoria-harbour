export default async ({ page, settle, shot }) => {
  const go = async (name, fn, arg, wait = 2800) => {
    await page.evaluate(fn, arg);
    await settle(wait);
    await shot(name);
  };
  await go('10-temple', () => { const a = window.__app; a.env.hour = 19.5; a.walkTo('temple'); });
  await go('11-night-tst', () => { const a = window.__app; a.env.hour = 20.3; a.flyTo('tst', true); });
  await go('12-night-overview', () => { const a = window.__app; a.flyTo('overview', true); });
  await go('13-bluehour-central', () => { const a = window.__app; a.env.hour = 18.15; a.flyTo('central', true); });
  await go('14-show', () => { const a = window.__app; a.flyTo('tst', true); a.toggleShow(); a.env.hour = 20; }, null, 6000);
  await go('15-fireworks', () => { const a = window.__app; a.toggleShow(); a.launchFireworks(); }, null, 7000);
};
