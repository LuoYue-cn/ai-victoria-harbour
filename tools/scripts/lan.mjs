// 经局域网地址访问：桌面与触屏（--touch）两种情形
export default async ({ page, settle, shot }) => {
  await settle(1500);
  const info = await page.evaluate(() => ({ url: location.origin, isolated: crossOriginIsolated, quality: window.__app.engine.qualityName, workers: window.__app.world.workers.length, touch: !!window.__app.isTouch }));
  console.log(JSON.stringify(info));
  await page.evaluate(() => window.__app.walkTo('nathan'));
  await settle(2500);
  const pos = () => page.evaluate(() => { const c = window.__app.controls; return [c.pos.x, c.pos.z, c.lookYaw]; });
  const a = await pos();
  if (info.touch) {
    console.log('摇杆可见', await page.locator('#stick').isVisible(), '按钮可见', await page.locator('#t-use').isVisible());
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) });
    const r = await page.locator('#stick').boundingBox();
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    await touch('touchStart', [[cx, cy]]);
    await touch('touchMove', [[cx, cy - 45]]);
    await page.waitForTimeout(2000);
    await touch('touchEnd', []);
    const b = await pos();
    console.log('摇杆行走', Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(1), 'm');
    await touch('touchStart', [[500, 200]]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [[500 - i * 20, 200]]);
    await touch('touchEnd', []);
    console.log('拖动环顾转角', Math.abs((await pos())[2] - b[2]).toFixed(2), 'rad');
    await shot('lan-touch-walk');
    await page.evaluate(() => window.__app.setMode('orbit'));
    await page.waitForTimeout(1500);
    console.log('沙盘模式摇杆隐藏', !(await page.locator('#stick').isVisible()));
    await shot('lan-touch-orbit');
  } else {
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(2000);
    await page.keyboard.up('KeyW');
    const b = await pos();
    console.log('键盘行走', Math.hypot(b[0] - a[0], b[1] - a[1]).toFixed(1), 'm');
    await shot('lan-desktop');
  }
};
