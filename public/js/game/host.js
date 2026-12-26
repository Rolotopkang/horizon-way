// 房主端：在 Web Worker 里运行与 Node 服务器相同的房间逻辑，主线程只负责转发消息。
// 放在 Worker 里，房主切到别的标签页时房间不会因为页面降频而停住。
import { Lobby } from './lobby.js';
let L; const peers = new Map();
onmessage = ({ data: [op, id, x, buffered] }) => {
  if (op === 'init') { L = new Lobby({ single: id }).run(); return; } if (op === 'rename') { L.rename(id); return; }
  if (op === 'open') { const ws = { readyState: 1, bufferedAmount: 0, send(d) { if (this.readyState !== 1) return; if (typeof d === 'string') postMessage([id, d]); else postMessage([id, d.buffer], [d.buffer]); } }; peers.set(id, { ws, h: L.connect(ws, x) }); return; }
  const p = peers.get(id); if (!p) return;
  if (op === 'msg') { p.ws.bufferedAmount = buffered || 0; p.h.message(typeof x === 'string' ? x : new Uint8Array(x)); } else if (op === 'close') { p.ws.readyState = 3; p.h.close(); peers.delete(id); }
};
