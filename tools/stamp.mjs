// 部署时运行：把仓库名、提交号与下载文件的 SHA-256 写进 public/js/boot.js，启用镜像下载
// 用法：node tools/stamp.mjs <拥有者/仓库> <完整提交号>
import fs from 'node:fs';
import crypto from 'node:crypto';

const [repo, ref] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '') || !/^[0-9a-f]{40}$/.test(ref || '')) throw new Error('用法：node tools/stamp.mjs <拥有者/仓库> <完整提交号>');

const files = ['vendor/three.module.min.js', ...['ground', 'height', 'far', 'light', 'city'].map((n) => `data/${n}.bin`)];
const sha256 = Object.fromEntries(files.map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(`public/${f}`)).digest('hex')]));

const target = 'public/js/boot.js';
const source = fs.readFileSync(target, 'utf8');
const marker = /const BUILD = .*; \/\/ @stamp/;
if (!marker.test(source)) throw new Error(`${target} 缺少 @stamp 标记`);
fs.writeFileSync(target, source.replace(marker, `const BUILD = ${JSON.stringify({ repo, ref, sha256 })}; // @stamp`));
console.log(`已启用镜像下载：${repo}@${ref.slice(0, 7)}`);
