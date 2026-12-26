// 玩家直连：没有服务器时，房主的浏览器就是服务器。房间号经 PeerJS 公共配对服务互相找到，之后数据走 WebRTC 直连。
// P2PSocket 与 WebSocket 同形，Net 不需要区分。进房前由本地应答；创建房间时启动本机 Worker，加入时连到房主。
import { newCode, STATE } from './lobby.js';
const PREFIX = 'horizonway-1-'; // 联机协议或世界生成有不兼容改动时加一，避免新旧版本互连
const SLOTS = ['OPENA', 'OPENB', 'OPENC', 'OPEND', 'OPENE', 'OPENF']; // 公开房间的固定房间号；随机房间号不含字母 O，不会相撞
const config = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.miwifi.com:3478'] }] };
const MAX_LINKS = 10, BYE = '{"t":"bye"}', wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const P2P = typeof document !== 'undefined' && !!document.querySelector('meta[name="hw-net"][content="p2p"]');

let libP = null;
const lib = () => libP ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('../../vendor/peerjs.min.js', import.meta.url).href; s.onload = () => ok(window.Peer); s.onerror = () => { libP = null; s.remove(); no(new Error('直连组件加载失败，请刷新重试')); }; document.head.append(s); });
// 向配对服务登记一个 ID。ID 被占用时返回 null，说明已有房主
async function register(id) {
  const Peer = await lib();
  return new Promise((ok, no) => {
    const p = new Peer(id, { config, debug: 0 }), end = (f, v) => { clearTimeout(t); p.off('open', open); p.off('error', bad); f(v); }, lost = () => new Error('连不上配对服务，请检查网络后重试');
    const open = () => end(ok, p), bad = (e) => { p.destroy(); e.type === 'unavailable-id' ? end(ok, null) : end(no, lost()); }, t = setTimeout(() => { p.destroy(); end(no, lost()); }, 12000);
    p.on('open', open); p.on('error', bad);
  });
}
const me = () => register('hw-' + crypto.randomUUID());
// 一条直连上的两个通道：可靠有序的走消息；车辆状态走不重传的通道，丢一个包不会卡住后面的
function link(conn, got) {
  let f = null; try { f = conn.peerConnection.createDataChannel('s', { negotiated: true, id: 50, ordered: false, maxRetransmits: 0 }); f.binaryType = 'arraybuffer'; f.onmessage = (e) => got(e.data); } catch { /* 退回到可靠通道 */ }
  conn.on('data', got);
  return { send(d) { if (typeof d === 'string') { if (conn.open) conn.send(d); } else if (f?.readyState === 'open') { if (f.bufferedAmount < 65536) f.send(d); } else if (conn.open) conn.send(d); }, get buffered() { return f?.bufferedAmount || 0; } };
}

// 房主：房间在 Worker 里运行，客人的消息由主线程转发
class Host {
  constructor(sock, code, isPublic) {
    this.sock = sock; this.code = code; this.host = true; this.guests = new Map(); this.n = 0; this.pending = 0; this.peer = null; this.state = 'reg';
    const w = this.w = new Worker(new URL('./host.js', import.meta.url), { type: 'module' });
    w.onerror = (e) => { console.error('房间线程出错', e.message); this.sock.lost(this); };
    w.onmessage = ({ data: [id, d] }) => { if (id === 0) { if (this.sock.up === this) this.sock.got(d); } else this.guests.get(id)?.link.send(d); };
    w.postMessage(['init', code]); w.postMessage(['open', 0, true]); this.send(JSON.stringify(sock.hello)); this.send(JSON.stringify({ t: 'create', pub: isPublic, env: sock.seed }));
    this.iv = setInterval(() => { const t = performance.now(); for (const [id, g] of this.guests) if (t - g.last > 20000) this.drop(id); }, 3000);
  }
  send(d) { this.w.postMessage(['msg', 0, d, 0]); }
  mark(s) { if (this.state !== s) { this.state = s; if (this.sock.up === this) this.sock.tell({ t: 'link', s }); } }
  drop(id) { const g = this.guests.get(id); if (!g) return; this.guests.delete(id); this.w.postMessage(['close', id]); g.conn.close(); }
  // 登记房间号；登记不上时可以先单独游玩，稍后自动重试
  async publish() {
    while (!this.dead) {
      try { const p = await register(PREFIX + this.code); if (this.dead) return p?.destroy(); if (p) return this.serve(p); this.code = newCode(); this.w.postMessage(['rename', this.code]); } catch (e) { if (this.dead) return; console.warn(e.message); this.mark('off'); await wait(8000); }
    }
  }
  serve(peer) {
    this.peer = peer; this.mark('on');
    peer.on('disconnected', () => { if (!this.dead && !peer.destroyed) { this.mark('off'); setTimeout(() => { if (!this.dead && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000); } }); // 与配对服务断线不影响已连上的人
    peer.on('open', () => this.mark('on')); peer.on('error', (e) => { if (e.type !== 'peer-unavailable') console.warn('配对服务', e.type); });
    peer.on('connection', (conn) => {
      if (this.guests.size + this.pending >= MAX_LINKS) return conn.close(); this.pending++; let id = 0, over = false; const done = () => { if (!over) { over = true; this.pending--; } clearTimeout(t); }, t = setTimeout(() => { done(); conn.close(); }, 20000);
      conn.on('open', () => {
        if (over || this.dead) return conn.close(); done(); id = ++this.n; const g = { conn, last: performance.now() }; this.w.postMessage(['open', id, false]);
        g.link = link(conn, (d) => { g.last = performance.now(); if (this.guests.get(id) !== g) return; if (typeof d === 'string') { if (d === BYE) return this.drop(id); if (d.length > 4096) return; } else if (!(d instanceof ArrayBuffer) || d.byteLength > 1 + 8 * STATE) return; this.w.postMessage(['msg', id, d, g.link.buffered]); }); this.guests.set(id, g);
      });
      const gone = () => { done(); if (id) this.drop(id); }; conn.on('close', gone); conn.on('error', gone);
    });
  }
  close() { if (this.dead) return; this.dead = true; clearInterval(this.iv); for (const g of this.guests.values()) g.link.send(BYE); this.w.terminate(); const p = this.peer; if (p) { p.disconnect(); setTimeout(() => p.destroy(), 400); } } // 先告知客人并让出房间号，稍后再断开
}

// 客人：连到房主并发出加入请求，收到房间信息才算成功
class Guest {
  constructor(sock, code) { this.sock = sock; this.code = code; this.queue = []; this.state = 'on'; }
  async open(ms) {
    const peer = this.peer = await me(); if (this.dead) { peer.destroy(); throw new Error('已取消'); }
    await new Promise((ok, no) => {
      const no2 = (m) => { clearTimeout(t); no(new Error(m)); }, t = setTimeout(() => no2('找到了房间，但你们的网络无法直接连通。换个网络（例如关掉手机热点或公司网络）再试'), ms); this.abort = () => no2('已取消');
      peer.on('error', (e) => { if (!this.ready) no2(e.type === 'peer-unavailable' ? `房间 ${this.code} 不存在，或房主已离开` : '连接失败：' + e.type); });
      const conn = peer.connect(PREFIX + this.code, { serialization: 'raw', reliable: true }); this.last = performance.now();
      conn.on('open', () => {
        this.link = link(conn, (d) => {
          this.last = performance.now(); if (this.dead) return; if (d === BYE) return this.ready ? this.sock.lost(this) : no2('房主已离开'); if (this.ready) return this.sock.up === this && this.sock.got(d); if (typeof d !== 'string') return;
          const m = JSON.parse(d); if (m.t === 'err') return no2(m.m); this.queue.push(d); if (m.t === 'room') { clearTimeout(t); this.ready = true; ok(); }
        }); this.send(JSON.stringify(this.sock.hello)); this.send(JSON.stringify({ t: 'join', code: this.code }));
      });
      const gone = () => (this.ready ? this.sock.lost(this) : no2('房主拒绝了连接，或网络无法直连')); conn.on('close', gone); conn.on('error', gone);
    });
    this.iv = setInterval(() => { if (performance.now() - this.last > 8000) this.sock.lost(this); }, 1000);
    return this;
  }
  send(d) { this.link?.send(d); }
  close() { if (this.dead) return; this.dead = true; clearInterval(this.iv); this.abort?.(); this.send(BYE); const p = this.peer; if (p) setTimeout(() => p.destroy(), 300); }
}

export class P2PSocket {
  constructor() { this.readyState = 0; this.up = null; this.trial = null; this.op = 0; this.hello = { t: 'hello' }; addEventListener('pagehide', this.bye = () => this.close()); queueMicrotask(() => { if (!this.readyState) { this.readyState = 1; this.onopen?.(); } }); }
  got(d) { if (this.readyState === 1) this.onmessage?.({ data: d }); }
  tell(o) { this.got(JSON.stringify(o)); }
  get link() { return this.up?.state; } get hosting() { return !!this.up?.host; }
  send(d) {
    if (this.readyState !== 1) return; if (typeof d !== 'string') return this.up?.send(d); const m = JSON.parse(d);
    if (m.t === 'hello') { this.hello = m; if (!this.up) return this.tell({ t: 'hi', id: 0, now: Date.now() }); } else if (m.t === 'ping' && !this.up) return this.tell({ t: 'pong', c: m.c, s: Date.now() }); else if (m.t === 'create' || m.t === 'quick' || m.t === 'join') return void this.go(m); else if (m.t === 'car') Object.assign(this.hello, { car: m.car, lvl: m.lvl });
    this.up?.send(d);
  }
  async go(m) {
    const op = ++this.op, live = () => op === this.op && this.readyState === 1; this.trial?.close(); this.trial = null; this.seed = m.env; // 接替房主时沿用原来的时间与天气
    try { const code = String(m.code || '').toUpperCase(); if (m.t === 'join' && this.up && code === this.up.code) throw new Error('你已经在这个房间里了'); await (m.t === 'create' ? this.create(!!m.pub, live) : m.t === 'quick' ? this.quick(live) : m.claim ? this.claim(code, live) : this.join(code, 20000, live)); } catch (e) { if (live()) this.tell({ t: 'err', m: e.message }); }
  }
  cancel() { this.op++; this.trial?.close(); this.trial = null; }
  adopt(up) { const old = this.up; this.up = up; old?.close(); this.tell({ t: 'sync' }); for (const d of up.queue?.splice(0) || []) this.got(d); }
  open(code, isPublic, peer) { const h = new Host(this, code, isPublic); this.adopt(h); if (peer) h.serve(peer); else h.publish(); }
  async join(code, ms, live) { const g = this.trial = new Guest(this, code); try { await g.open(ms); } catch (e) { g.close(); throw e; } if (!live()) return g.close(); this.trial = null; this.adopt(g); }
  // 抢先登记房间号：成功则自己当房主，已被占用则返回 false
  async take(code, isPublic, live) { const p = await register(PREFIX + code); if (!p) return false; if (!live()) { p.destroy(); return true; } this.open(code, isPublic, p); return true; }
  async create(isPublic, live) {
    if (!isPublic) return this.open(newCode(), false);
    for (const s of SLOTS) if (s !== this.up?.code && await this.take(s, true, live)) return; throw new Error('公开房间数已满，请使用快速匹配或创建私人房间');
  }
  async quick(live) {
    if (SLOTS.includes(this.up?.code)) throw new Error('你已经在公开房间里了');
    for (const s of SLOTS) { if (!live() || await this.take(s, true, live)) return; try { return await this.join(s, 10000, live); } catch (e) { console.warn(s, e.message); } } throw new Error('公开房间都已满或无法连通，请稍后再试');
  }
  // 房主离开后，由最先登记到原房间号的人接替，其余人重新加入
  async claim(code, live) { let err; for (let i = 0; i < 5 && live(); i++) { if (await this.take(code, SLOTS.includes(code), live)) return; try { return await this.join(code, 10000, live); } catch (e) { err = e; await wait(400 + Math.random() * 900); } } throw err; }
  lost(up) { if (up !== this.up) return; this.close(); }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.op++; removeEventListener('pagehide', this.bye); this.trial?.close(); this.up?.close(); this.onclose?.(); }
}
