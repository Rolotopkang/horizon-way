// 生成可放在任意静态托管（GitHub Pages 等）上的版本，输出到 dist/。没有服务器，联机走玩家直连。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'dist'), at = (...p) => path.join(ROOT, ...p);
fs.rmSync(OUT, { recursive: true, force: true });
const put = (rel, data) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
fs.cpSync(at('public'), OUT, { recursive: true });
// 第三方库：three 用压缩版，PeerJS 只在联机时加载
for (const f of ['three.module.min.js', 'three.core.min.js']) put('vendor/three/' + f, fs.readFileSync(at('node_modules/three/build', f)));
put('vendor/three/LICENSE', fs.readFileSync(at('node_modules/three/LICENSE')));
put('vendor/peerjs.min.js', fs.readFileSync(at('node_modules/peerjs/dist/peerjs.min.js'), 'utf8').replace(/\n?\/\/# sourceMappingURL.*\s*$/, '\n')); put('vendor/peerjs.LICENSE', fs.readFileSync(at('node_modules/peerjs/LICENSE')));

// 页面：相对路径、直连标记、预加载、内容安全策略（房主可能是陌生人，它发来的数据也不能在页面里执行脚本）
const map = JSON.stringify({ imports: { three: './vendor/three/three.module.min.js' } }), hash = crypto.createHash('sha256').update(map).digest('base64');
const csp = `default-src 'none'; script-src 'self' 'sha256-${hash}'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://0.peerjs.com wss://0.peerjs.com; base-uri 'none'; form-action 'none'`;
const walk = (d) => fs.readdirSync(at('public', d), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(`${d}/${f.name}`) : [`${d}/${f.name}`])), skip = /\/(host|gen\.worker)\.js$/;
for (const f of walk('js')) for (const m of fs.readFileSync(at('public', f), 'utf8').matchAll(/from '(three\/[^']+)'/g)) throw new Error(`${f} 用到了未打包的模块 ${m[1]}`);
const pre = [...walk('js').filter((f) => !skip.test(f)), 'vendor/three/three.module.min.js', 'vendor/three/three.core.min.js'];
let html = fs.readFileSync(at('public/index.html'), 'utf8'); const im = /<script type="importmap">.*?<\/script>/s; if (!im.test(html)) throw new Error('index.html 里找不到 importmap');
html = html.replace(im, () => `<script type="importmap">${map}</script>\n${pre.map((p) => `<link rel="modulepreload" href="./${p}">`).join('\n')}`)
  .replace('<meta charset="utf-8">', (m) => `${m}\n<meta http-equiv="Content-Security-Policy" content="${csp}">\n<meta name="hw-net" content="p2p">\n<meta name="description" content="地平线之路 HORIZON WAY：网页版多人联机开放世界赛车，打开即玩，把房间号发给好友就能一起驾驶。">`);
put('index.html', html); put('.nojekyll', '');
let n = 0, b = 0; for (const f of fs.readdirSync(OUT, { recursive: true, withFileTypes: true })) if (f.isFile()) { n++; b += fs.statSync(path.join(f.parentPath, f.name)).size; }
console.log(`dist/ 已生成：${n} 个文件，${(b / 1e6).toFixed(2)} MB`);
