// 用真实键鼠事件检查漫游操作
export default async ({ page, settle, shot }) => {
  let failed = 0;
  const check = (name, ok, detail = '') => {
    console.log(ok ? '通过' : '失败', name, detail);
    if (!ok) failed++;
  };
  const state = () => page.evaluate(() => {
    const c = window.__app.controls;
    return { mode: c.mode, x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.lookYaw, fly: c.fly, boat: !!c.boat, tour: !!c.tour, dist: c.dist, oyaw: c.yaw, tx: c.target.x, tz: c.target.z };
  });
  const hold = async (keys, ms) => {
    for (const k of keys) await page.keyboard.down(k);
    await page.waitForTimeout(ms);
    for (const k of keys) await page.keyboard.up(k);
  };
  await settle(1500);

  // 沙盘：拖动旋转、滚轮缩放、右键平移
  let a = await state();
  await page.mouse.move(700, 500);
  await page.mouse.down();
  await page.mouse.move(900, 520, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  let b = await state();
  check('沙盘拖动旋转', Math.abs(b.oyaw - a.oyaw) > 0.5, `${a.oyaw.toFixed(2)} → ${b.oyaw.toFixed(2)}`);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(900);
  let c = await state();
  check('滚轮缩放', c.dist < b.dist * 0.9, `${b.dist.toFixed(0)} → ${c.dist.toFixed(0)}`);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(700, 560, { steps: 8 });
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(900);
  let d = await state();
  check('右键平移', Math.hypot(d.tx - c.tx, d.tz - c.tz) > 60);

  // 步行
  await page.evaluate(() => window.__app.walkTo('nathan'));
  await settle(2500);
  a = await state();
  await hold(['KeyW'], 2000);
  b = await state();
  const walked = Math.hypot(b.x - a.x, b.z - a.z);
  check('W 行走', walked > 4 && walked < 9, `${walked.toFixed(1)} m / 2 s`);
  await hold(['ShiftLeft', 'KeyW'], 2000);
  c = await state();
  const ran = Math.hypot(c.x - b.x, c.z - b.z);
  check('Shift 快跑', ran > walked * 1.8, `${ran.toFixed(1)} m / 2 s`);
  await page.keyboard.down('Space');
  await page.waitForTimeout(330);
  d = await state();
  await page.keyboard.up('Space');
  check('空格跳跃', d.y - c.y > 0.6, `+${(d.y - c.y).toFixed(2)} m`);
  await page.waitForTimeout(900);
  check('落回地面', Math.abs((await state()).y - c.y) < 0.6);

  // 撞墙：朝楼里走不应穿入实体
  await page.evaluate(() => { window.__app.controls.lookYaw += Math.PI / 2; });
  await hold(['ShiftLeft', 'KeyW'], 5000);
  const inside = await page.evaluate(() => {
    const { controls: k, world } = window.__app;
    const s = world.solidsAt(k.pos.x, k.pos.z, []);
    for (let i = 0; i < s.length; i += 2) if (s[i] < k.pos.y + 1.6 && s[i + 1] > k.pos.y + 0.1) return s;
    return null;
  });
  check('建筑碰撞不穿模', inside === null, JSON.stringify(inside));
  await shot('33-collide');

  // 飞行
  a = await state();
  await page.keyboard.press('KeyF');
  await hold(['Space'], 1800);
  b = await state();
  check('F 飞行并上升', b.fly && b.y - a.y > 25, `+${(b.y - a.y).toFixed(0)} m`);
  await hold(['KeyC'], 900);
  c = await state();
  check('C 下降', c.y < b.y - 8);
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(3500);
  d = await state();
  check('退出飞行后落地', !d.fly && d.y < c.y - 3, `y=${d.y.toFixed(1)}`);

  // 天星小轮：码头登船 → 航行 → 上岸
  await page.evaluate(() => {
    const app = window.__app, f = app.boats.ferries.star;
    f.d = 0; f.dir = 1; f.wait = 60; f.v = 0;
    app.walkAt(80, 58, 2.6);
  });
  await settle(2500);
  const prompt = await page.locator('#prompt').textContent();
  check('码头出现登船提示', /登上/.test(prompt || ''), prompt);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(500);
  check('E 登船', (await state()).boat);
  await page.evaluate(() => { window.__app.boats.ferries.star.wait = 0; });
  a = await state();
  await page.waitForTimeout(9000);
  b = await state();
  check('随船移动', Math.hypot(b.x - a.x, b.z - a.z) > 25, `${Math.hypot(b.x - a.x, b.z - a.z).toFixed(0)} m`);
  await page.evaluate(() => { const f = window.__app.boats.ferries.star; f.d = f.path.len - 4; });
  await page.waitForTimeout(2500);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(500);
  c = await state();
  const land = await page.evaluate(([x, z]) => window.__app.world.typeAt(x, z), [c.x, c.z]);
  check('E 上岸', !c.boat && land !== 0, `类型 ${land} @ ${c.x.toFixed(0)},${c.z.toFixed(0)}`);

  // 模式键与巡游
  await page.keyboard.press('Digit1');
  await page.waitForTimeout(600);
  check('1 回到沙盘', (await state()).mode === 'orbit');
  await page.keyboard.press('Digit3');
  await page.waitForTimeout(2500);
  check('3 进入巡游', (await state()).tour);
  await page.mouse.click(700, 500);
  await page.waitForTimeout(600);
  check('点击退出巡游', !(await state()).tour);
  await page.keyboard.press('KeyG');
  await page.waitForTimeout(300);
  check('G 打开数字孪生', await page.locator('#twin').isVisible());
  await page.keyboard.press('KeyG');
  await page.locator('#quality').selectOption('low');
  await page.waitForTimeout(1500);
  await page.locator('#quality').selectOption('ultra');
  await settle(3000);
  await shot('34-ultra');
  console.log(failed ? `${failed} 项失败` : '全部通过');
};
