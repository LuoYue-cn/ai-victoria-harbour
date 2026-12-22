// 无头浏览器实测：启动页面、按脚本摆机位截图、收集控制台错误
// 用法：node tools/shoot.mjs <脚本.mjs> [--size=1600x900] [--quality=high]
import { chromium } from 'playwright-core';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const script = args.find((a) => !a.startsWith('--'));
const [width, height] = (opt.size || '1600x900').split('x').map(Number);
const port = opt.port || 8123;

const exe = process.env.CHROME || path.join(os.homedir(), '.cache/ms-playwright/chromium-1255/chrome-linux64/chrome');
const browser = await chromium.launch({ executablePath: fs.existsSync(exe) ? exe : undefined, headless: true, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-frame-rate-limit', '--disable-gpu-vsync', ...(opt.angle ? ['--use-gl=angle', `--use-angle=${opt.angle}`] : [])] });
const page = await browser.newPage({ viewport: { width, height }, ...(opt.touch ? { hasTouch: true, isMobile: true } : {}) });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text().slice(0, 600)}`); });
page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
const t0 = Date.now();
await page.goto(`${opt.url || `http://${opt.host || '127.0.0.1'}:${port}/`}?autostart=1${opt.touch ? '' : `&quality=${opt.quality || 'high'}`}`);
try {
  await page.waitForFunction(() => window.__ready, null, { timeout: 180000 });
  console.log('就绪用时', ((Date.now() - t0) / 1000).toFixed(1), 's');
  await page.evaluate(() => { window.__app.engine.lockScale = true; });
  const { default: run } = await import(pathToFileURL(path.resolve(script)).href);
  // 等待区块细化完成
  const settle = async (ms = 1500) => {
    await page.waitForFunction(() => window.__app.world.stats.pending === 0, null, { timeout: 120000 }).catch(() => console.log('区块仍在生成'));
    await page.waitForTimeout(ms);
  };
  const shot = async (name) => {
    await page.screenshot({ path: `shots/${name}.png` });
    const s = await page.evaluate(() => { const a = window.__app, i = a.engine.renderer.info.render; return `${Math.round(a.engine.fps || 0)}fps ${(i.triangles / 1e6).toFixed(1)}M tris ${i.calls} calls cam=${a.camera.position.toArray().map(Math.round)}`; });
    console.log('截图', name, s);
  };
  await run({ page, settle, shot });
} catch (e) {
  console.log('失败:', e.message);
  await page.screenshot({ path: 'shots/error.png' }).catch(() => {});
}
console.log(logs.slice(0, 20).join('\n'));
await browser.close();
