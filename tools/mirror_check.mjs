// 验证镜像下载与回退：在内存里给 boot.js 打上标记，再按场景拦截镜像请求
// 用法：先 npm start，再 node tools/mirror_check.mjs（会访问 jsDelivr 与 GitHub 上的已发布数据）
import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = 'LuoYue-cn/ai-victoria-harbour';
const ref = execSync('git rev-parse origin/claude-sonnet-5-6').toString().trim();
const files = ['vendor/three.module.min.js', ...['ground', 'height', 'far', 'light', 'city'].map((n) => `data/${n}.bin`)];
const sha256 = Object.fromEntries(files.map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(`public/${f}`)).digest('hex')]));
const boot = fs.readFileSync('public/js/boot.js', 'utf8').replace(/const BUILD = .*; \/\/ @stamp/, `const BUILD = ${JSON.stringify({ repo, ref, sha256 })};`);

const exe = path.join(os.homedir(), '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome');
const hang = () => {};
// [名称, 拦截的地址, 处理方式, 期望最终使用的源]
const cases = [
  ['镜像正常', null, null, /jsdelivr/],
  ['镜像全部连不上', /jsdelivr\.net/, (route) => route.abort(), /本站/],
  ['镜像一直不响应', /jsdelivr\.net/, hang, /本站/],
  ['选中镜像后数据连接失败', /jsdelivr\.net\/gh\//, (route) => route.abort(), /jsdelivr/],
  ['选中镜像后数据内容被改', /jsdelivr\.net\/gh\//, (route) => route.fulfill({ body: 'bad', headers: { 'access-control-allow-origin': '*' } }), /jsdelivr/],
  ['选中镜像后数据卡住', /jsdelivr\.net\/gh\//, hang, /jsdelivr/],
];
let failed = 0;
for (const [name, pattern, handler, expect] of cases) {
  const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu'] });
  const context = await browser.newContext();
  await context.route('**/js/boot.js', (route) => route.fulfill({ body: boot, contentType: 'text/javascript' }));
  // 本机永远最快，拖慢它才能让镜像在测速中胜出
  await context.route(/127\.0\.0\.1:8123\/vendor\//, async (route) => { await new Promise((r) => setTimeout(r, 6000)); await route.continue().catch(() => {}); });
  if (handler) await context.route(pattern, handler);
  const page = await context.newPage();
  const errors = [], from = { mirror: 0, local: 0 };
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfinished', (r) => { if (r.url().endsWith('.bin')) from[r.url().includes('jsdelivr') ? 'mirror' : 'local']++; });
  const t0 = Date.now();
  await page.goto('http://127.0.0.1:8123/?autostart=1&quality=low');
  const ready = await page.waitForFunction(() => window.__ready, null, { timeout: 240000 }).then(() => true, () => false);
  const source = ready ? await page.evaluate(() => window.__net.source) : await page.locator('#load-text').textContent();
  const buildings = ready ? await page.evaluate(() => window.__app.world.builder.buildings.length) : 0;
  const ok = ready && buildings > 15000 && expect.test(source) && !errors.length;
  console.log(ok ? '通过' : '失败', name, `${((Date.now() - t0) / 1000).toFixed(1)} s`, `three 来自 ${source} · 数据请求完成：镜像 ${from.mirror} / 本站 ${from.local} · 楼宇 ${buildings}`, errors.join(' | '));
  if (!ok) failed++;
  await browser.close();
}
console.log(failed ? `${failed} 项失败` : '全部通过');
