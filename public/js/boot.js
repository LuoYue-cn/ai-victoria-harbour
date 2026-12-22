// 入口引导（经典脚本）：挑选下载源 → 装好 three 的 import map → 启动应用
// BUILD 在部署时由 tools/stamp.mjs 填入仓库、提交号与校验值；本地运行保持 null，全部从本站读取
(() => {
  const BUILD = null; // @stamp
  const THREE = 'vendor/three.module.min.js';
  // fastly 节点取小文件快、下大文件常卡住，会误赢测速，故不列入
  const CDN = ['gcore.jsdelivr.net', 'testingcf.jsdelivr.net'];

  const sources = [{ name: '本站', url: (path) => path }];
  if (BUILD) {
    sources.unshift(...CDN.map((host) => ({
      name: host,
      // 按提交号引用，内容不会变，也不会读到旧缓存
      url: (path) => (path === THREE ? `https://${host}/npm/three@0.170.0/build/three.module.min.js` : `https://${host}/gh/${BUILD.repo}@${BUILD.ref}/public/${path}`),
    })));
  }

  const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

  // strict：长时间几乎没有进展就放弃这个源
  async function download(source, path, onLoaded, ctl, strict) {
    let got = 0, mark = 0;
    const watch = strict && setInterval(() => {
      if (got - mark < 30e3) ctl.abort(new Error('速度过慢'));
      mark = got;
    }, 10000);
    try {
      const res = await fetch(source.url(path), { signal: ctl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const parts = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        onLoaded?.(got);
      }
      const buf = await new Blob(parts).arrayBuffer();
      const want = BUILD?.sha256[path];
      if (want && hex(await crypto.subtle.digest('SHA-256', buf)) !== want) throw new Error('校验不符');
      return buf;
    } finally {
      clearInterval(watch);
    }
  }

  // 按优先顺序逐个尝试，最后一个源不设速度下限
  async function fetchBytes(path, onLoaded) {
    let error;
    for (let i = 0; i < sources.length; i++) {
      try {
        return await download(sources[i], path, onLoaded, new AbortController(), i < sources.length - 1);
      } catch (e) {
        error = e;
        console.warn(`镜像 ${sources[i].name} 取 ${path} 失败：${e.message}`);
        onLoaded?.(0);
      }
    }
    throw new Error(`下载失败 ${path}（${error.message}）`);
  }

  // 各镜像同时取 three（约 140 KB），最先完整返回的排到最前。
  // 本站（GitHub Pages）常常取小文件很快、下大文件却很慢，所以晚 6 秒才参赛；镜像全部失败则立即上场
  async function race() {
    const ctls = sources.map(() => new AbortController());
    const run = (i) => download(sources[i], THREE, null, ctls[i], true).then((buf) => ({ i, buf }));
    const last = sources.length - 1;
    const mirrors = ctls.slice(0, last).map((_, i) => run(i));
    const turn = new Promise((resolve) => {
      setTimeout(resolve, 6000);
      Promise.any(mirrors).catch(resolve);
    });
    const local = turn.then(() => {
      ctls[last].signal.throwIfAborted();
      return run(last);
    });
    const { i, buf } = await Promise.any([...mirrors, local]);
    ctls.forEach((c, k) => k !== i && c.abort());
    sources.unshift(...sources.splice(i, 1));
    return buf;
  }

  window.__net = { fetchBytes, get source() { return BUILD ? sources[0].name : ''; } };

  async function boot() {
    const status = document.getElementById('load-text');
    let url = `./${THREE}`;
    if (BUILD) {
      status.textContent = '选择下载节点…';
      const code = await race().catch(() => fetchBytes(THREE));
      // 直接执行校验过的内容，不再二次下载
      url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    }
    const map = document.createElement('script');
    map.type = 'importmap';
    map.textContent = JSON.stringify({ imports: { three: url } });
    const app = document.createElement('script');
    app.type = 'module';
    app.src = 'js/main.js';
    document.body.append(map, app);
  }

  boot().catch((e) => {
    console.error(e);
    document.getElementById('load-text').textContent = '启动失败：' + e.message;
  });
})();
