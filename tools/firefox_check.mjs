// 用系统 Firefox（WebDriver BiDi）验证页面能启动并渲染
// 用法：node --experimental-websocket tools/firefox_check.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 9333;
// snap 版 Firefox 读不到 /tmp，配置目录放在用户目录下
const profile = fs.mkdtempSync(path.join(os.homedir(), 'hk-ff-profile-'));
const ff = spawn('firefox', ['--headless', '--no-remote', '--profile', profile, `--remote-debugging-port=${PORT}`, '--window-size=1600,900'], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
ff.stdout.on('data', (d) => { log += d; });
ff.stderr.on('data', (d) => { log += d; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const connect = () => new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
  ws.onopen = () => resolve(ws);
  ws.onerror = () => reject(new Error('连接失败'));
});

try {
  let ws;
  for (let i = 0; i < 60 && !ws; i++) { await sleep(500); ws = await connect().catch(() => null); }
  if (!ws) throw new Error('Firefox 未启动: ' + log.slice(-600));
  let id = 0;
  const wait = new Map(), errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
    else if (m.method === 'log.entryAdded' && (m.params.level === 'error' || m.params.level === 'warn')) errors.push(m.params.text?.slice(0, 300));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    wait.set(++id, (m) => (m.type === 'error' ? reject(new Error(m.message)) : resolve(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('session.new', { capabilities: {} });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  const { context } = await send('browsingContext.create', { type: 'tab' });
  await send('browsingContext.setViewport', { context, viewport: { width: 1600, height: 900 } });
  await send('browsingContext.navigate', { context, url: `${process.env.APP_URL || 'http://127.0.0.1:8123/'}?autostart=1&quality=medium`, wait: 'complete' });
  const evaluate = async (expression) => (await send('script.evaluate', { expression, target: { context }, awaitPromise: true })).result?.value;
  const t0 = Date.now();
  while (!(await evaluate('!!window.__ready'))) {
    if (Date.now() - t0 > 90000) throw new Error('未就绪: ' + (await evaluate("document.getElementById('load-text').textContent")));
    await sleep(1000);
  }
  console.log('Firefox 就绪用时', ((Date.now() - t0) / 1000).toFixed(1), 's');
  await sleep(8000);
  console.log(await evaluate("`${window.__app.engine.gpu} · ${Math.round(window.__app.engine.fps || 0)} fps · 隔离 ${crossOriginIsolated} · 生成中 ${window.__app.world.stats.pending}`"));
  const shot = await send('browsingContext.captureScreenshot', { context });
  fs.writeFileSync('shots/firefox.png', Buffer.from(shot.data, 'base64'));
  console.log('控制台错误/警告:', errors.length ? '\n' + [...new Set(errors)].slice(0, 8).join('\n') : '无');
} catch (e) {
  console.log('失败:', e.message);
} finally {
  ff.kill('SIGKILL');
  await sleep(500);
  fs.rmSync(profile, { recursive: true, force: true });
}
