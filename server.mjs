// 零依赖静态服务器：node server.mjs [端口] [--lan]，--lan 时对局域网开放
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const ARGS = process.argv.slice(2);
const PORT = Number(ARGS.find((a) => /^\d+$/.test(a)) || process.env.PORT || 8123);
const HOST = ARGS.includes('--lan') ? '0.0.0.0' : '127.0.0.1';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.bin': 'application/octet-stream' };
const cache = new Map();

function serve(req, res) {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('not found'); return; }
    const ext = path.extname(file);
    const headers = {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      // 允许 SharedArrayBuffer，让多个生成线程共享地表栅格
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    };
    if ((ext === '.js' || ext === '.css' || ext === '.html') && /gzip/.test(req.headers['accept-encoding'] || '')) {
      const key = file + st.mtimeMs;
      if (!cache.has(key)) cache.set(key, zlib.gzipSync(fs.readFileSync(file)));
      res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip' }).end(cache.get(key));
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    pipeline(fs.createReadStream(file), res, () => {});
  });
}

http.createServer((req, res) => {
  // 畸形请求（如 /% 或 %00）只回 400，不能让服务退出
  try { serve(req, res); } catch { if (!res.headersSent) res.writeHead(400); res.end(); }
}).listen(PORT, HOST, () => {
  console.log(`维港体素沙盘：http://127.0.0.1:${PORT}`);
  if (HOST !== '0.0.0.0') return;
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`局域网访问（${name}）：http://${a.address}:${PORT}`);
  }
});
