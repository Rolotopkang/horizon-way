// 地平线之路 · 自建服务器：静态文件 + WebSocket。房间逻辑在 public/js/game/lobby.js，与在线直连版共用
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Lobby } from './public/js/game/lobby.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url)), PUB = path.join(ROOT, 'public'), THREE_DIR = path.join(ROOT, 'node_modules', 'three');
const PORT = +(process.env.PORT || process.argv[2] || 3000);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

const server = http.createServer((req, res) => {
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  if (p === '/api/status') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ rooms: lobby.rooms.size, players: lobby.clients.size, lan: lanIps() })); return; }
  let base = PUB, rel = p === '/' ? '/index.html' : p;
  if (p.startsWith('/three/')) { base = THREE_DIR; rel = p.slice(6); }
  const file = path.normalize(path.join(base, rel));
  if (file !== base && !file.startsWith(base + path.sep)) { res.writeHead(403).end(); return; }
  fs.stat(file, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('404'); return; }
    const ext = path.extname(file), etag = `"${st.size}-${st.mtimeMs | 0}"`;
    const h = { 'content-type': MIME[ext] || 'application/octet-stream', etag, 'cache-control': base === THREE_DIR ? 'public, max-age=86400' : 'no-cache', 'x-content-type-options': 'nosniff' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, h).end(); return; }
    const s = fs.createReadStream(file); s.on('error', () => res.destroy());
    if (/\.(js|css|html|json|svg)$/.test(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { h['content-encoding'] = 'gzip'; res.writeHead(200, h); s.pipe(zlib.createGzip({ level: 5 })).pipe(res); }
    else { h['content-length'] = st.size; res.writeHead(200, h); s.pipe(res); }
  });
});

// ---------- 联机 ----------
const lobby = new Lobby({ grace: +process.env.HW_GRACE_MS || undefined }).run();
const lanIps = () => Object.values(os.networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws) => {
  const h = lobby.connect(ws); ws.alive = true; ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (d, bin) => h.message(bin ? d : d.toString())); ws.on('close', h.close); ws.on('error', () => {});
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 20000);

server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `端口 ${PORT} 已被占用，请关闭占用程序，或用 "node server.js 3001" 换一个端口` : e); process.exit(1); });
server.listen(PORT, () => {
  console.log(`\n  地平线之路 HORIZON WAY 已启动\n\n  本机游玩:   http://localhost:${PORT}`);
  for (const l of Object.values(os.networkInterfaces())) for (const a of l) if (a.family === 'IPv4' && !a.internal) console.log(`  局域网联机: http://${a.address}:${PORT}`);
  console.log('\n  好友打开局域网地址，输入同一个房间号即可一起驾驶。按 Ctrl+C 关闭。\n');
});
