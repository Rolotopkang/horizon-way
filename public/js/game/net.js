// 联机客户端：WebSocket 或玩家直连、时钟同步、48 字节状态编解码、快照插值
import { clamp, lerp } from '../core/noise.js';
import { STATE } from './lobby.js'; export { STATE };
export const F = { head: 1, brake: 2, rev: 4, nitro: 8, horn: 16, smoke: 32, race: 64, ground: 128 };
const q16 = (v) => Math.round(clamp(v, -1, 1) * 32767), i16 = (v) => Math.round(clamp(v, -32767, 32767));
// e: {slot,flags,steer,rpm,t,p[3],q[4],v[3],w[3],car,gear,paint,prog}
export function encode(dv, o, e) {
  dv.setUint8(o, e.slot | 0); dv.setUint8(o + 1, e.flags | 0); dv.setInt8(o + 2, Math.round(clamp(e.steer, -1, 1) * 127)); dv.setUint8(o + 3, Math.round(clamp(e.rpm, 0, 1) * 255)); dv.setUint32(o + 4, e.t >>> 0, true);
  for (let i = 0; i < 3; i++) { dv.setFloat32(o + 8 + i * 4, e.p[i], true); dv.setInt16(o + 28 + i * 2, i16(e.v[i] * 100), true); dv.setInt16(o + 34 + i * 2, i16(e.w[i] * 1000), true); } for (let i = 0; i < 4; i++) dv.setInt16(o + 20 + i * 2, q16(e.q[i]), true);
  dv.setUint8(o + 40, e.car | 0); dv.setInt8(o + 41, e.gear | 0); dv.setUint16(o + 42, e.paint | 0, true); dv.setFloat32(o + 44, e.prog || 0, true);
}
export function decode(dv, o) { const g = (k, s) => dv.getInt16(o + k, true) / s; return { slot: dv.getUint8(o), flags: dv.getUint8(o + 1), steer: dv.getInt8(o + 2) / 127, rpm: dv.getUint8(o + 3) / 255, t: dv.getUint32(o + 4, true), p: [0, 4, 8].map((k) => dv.getFloat32(o + 8 + k, true)), q: [0, 2, 4, 6].map((k) => g(20 + k, 32767)), v: [0, 2, 4].map((k) => g(28 + k, 100)), w: [0, 2, 4].map((k) => g(34 + k, 1000)), car: dv.getUint8(o + 40), gear: dv.getInt8(o + 41), paint: dv.getUint16(o + 42, true), prog: dv.getFloat32(o + 44, true) }; }
const dt32 = (a, b) => ((a - b) | 0); // 32 位毫秒时间差，自动处理回绕
export class Interp {
  constructor() { this.b = []; this.p = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.v = [0, 0, 0]; this.last = null; this.stale = 0; this.lag = null; this.delay = null; }
  // 按实际到达延迟决定回放落后多少：局域网约 0.1 秒，外网随延迟与抖动自动加大，最多 0.5 秒
  at(now, dt) { const w = clamp((this.lag ?? 50) + 60, 100, 500); this.delay = this.delay == null || Math.abs(w - this.delay) > 250 ? w : this.delay + clamp(w - this.delay, -dt * 40, dt * 250); return this.sample(now - this.delay >>> 0); }
  push(s, now) { if (now !== undefined) { const l = dt32(now >>> 0, s.t); if (l > -500 && l < 2000) this.lag = this.lag == null ? l : Math.max(l, this.lag - 1.2); } const B = this.b, l = B[B.length - 1]; if (l && dt32(s.t, l.t) <= 0) return; if (l && Math.hypot(s.p[0] - l.p[0], s.p[1] - l.p[1], s.p[2] - l.p[2]) > 60) B.length = 0; /* 传送 */ B.push(s); if (B.length > 24) B.shift(); this.last = s; }
  sample(t) { // t: 服务器毫秒（uint32）
    const B = this.b, n = B.length; if (!n) return null; let i = n - 1; while (i > 0 && dt32(B[i].t, t) > 0) i--; const a = B[i], c = B[i + 1]; const P = this.p, Q = this.q, V = this.v; const ta = dt32(t, a.t) / 1000;
    if (c && ta >= 0) { const h = Math.max(.001, dt32(c.t, a.t) / 1000), u = clamp(ta / h, 0, 1), u2 = u * u, u3 = u2 * u, h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = 3 * u2 - 2 * u3, h11 = u3 - u2; const far = h > .5; for (let k = 0; k < 3; k++) { P[k] = far ? lerp(a.p[k], c.p[k], u) : h00 * a.p[k] + h10 * h * a.v[k] + h01 * c.p[k] + h11 * h * c.v[k]; V[k] = lerp(a.v[k], c.v[k], u); } const d = a.q[0] * c.q[0] + a.q[1] * c.q[1] + a.q[2] * c.q[2] + a.q[3] * c.q[3] < 0 ? -1 : 1; let l = 0; for (let k = 0; k < 4; k++) { Q[k] = lerp(a.q[k], c.q[k] * d, u); l += Q[k] * Q[k]; } l = 1 / Math.sqrt(l || 1); for (let k = 0; k < 4; k++) Q[k] *= l; this.stale = 0; return u > .5 ? c : a; }
    const e = clamp(ta, 0, .3); this.stale = Math.max(0, ta); for (let k = 0; k < 3; k++) { P[k] = a.p[k] + a.v[k] * e; V[k] = ta > .6 ? 0 : a.v[k]; } const w = a.w, q = a.q, h = e / 2; Q[0] = q[0] + h * (w[0] * q[3] + w[1] * q[2] - w[2] * q[1]); Q[1] = q[1] + h * (w[1] * q[3] + w[2] * q[0] - w[0] * q[2]); Q[2] = q[2] + h * (w[2] * q[3] + w[0] * q[1] - w[1] * q[0]); Q[3] = q[3] + h * (-w[0] * q[0] - w[1] * q[1] - w[2] * q[2]); const l = 1 / Math.hypot(...Q); for (let k = 0; k < 4; k++) Q[k] *= l; return a;
  }
}
export class Net {
  constructor(url) { this.url = url; this.on = {}; this.off = null; this.rtt = 999; this.best = 999; this.pl = new Map(); this.ready = false; this.room = null; this.buf = new ArrayBuffer(1 + 8 * STATE); this.dv = new DataView(this.buf); this.sent = 0; this.retry = 0; }
  handle(t, f) { (this.on[t] ||= []).push(f); return this; } emit(t, m) { for (const f of this.on[t] || []) f(m); }
  get now() { return Date.now() + (this.off || 0); }
  connect(hello) { this.hello = hello; return new Promise((ok, no) => { let done = false; const ws = this.ws = typeof this.url === 'function' ? this.url() : new WebSocket(this.url); ws.binaryType = 'arraybuffer'; const fail = () => { if (!done) { done = true; no(new Error('无法连接服务器')); } }; ws.onerror = fail; ws.onclose = () => { fail(); const was = this.room; this.ready = false; clearInterval(this.pi); if (!this.closing) this.emit('down', { room: was }); this.room = null; }; ws.onopen = () => { this.send({ t: 'hello', ...hello }); this.burst(); this.pi = setInterval(() => this.ping(), 3000); };
    ws.onmessage = (e) => { if (typeof e.data !== 'string') return this.bin(e.data); const m = JSON.parse(e.data); if (m.t === 'hi') { this.id = m.id; this.ready = true; if (this.off == null) this.off = m.now - Date.now(); if (!done) { done = true; ok(this); } } else if (m.t === 'pong') { const r = Date.now() - m.c; this.rtt = this.rtt === 999 ? r : this.rtt * .7 + r * .3; this.best = Math.min(this.best + .4, r); if (r <= this.best + 4) { const o = m.s + r / 2 - Date.now(); this.off = this.synced ? this.off + (o - this.off) * .25 : o; this.synced = true; } return; } else if (m.t === 'sync') { this.off = null; this.synced = false; this.rtt = this.best = 999; this.burst(); return; } /* 直连换了房主，重新对时 */ else if (m.t === 'room') { this.room = m; } else if (m.t === 'code') { if (this.room) this.room.code = m.code; } else if (m.t === 'leave' || m.t === 'join') { if (this.room) this.room.host = m.host; } this.emit(m.t, m); }; }); }
  burst() { for (let i = 0; i < 5; i++) setTimeout(() => this.ping(), i * 90); }
  ping() { this.send({ t: 'ping', c: Date.now() }); }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  bin(ab) { const d = new DataView(ab); let o = 0; while (o + 2 <= ab.byteLength) { const l = d.getUint16(o, true); o += 2; const id = d.getUint32(o, true), n = d.getUint8(o + 4); for (let i = 0; i < n; i++) this.emit('state', { id, s: decode(d, o + 5 + i * STATE) }); o += l; } }
  // 20Hz 上报
  report(ents) { const n = Math.min(8, ents.length); if (this.ws?.readyState !== 1 || !n) return; this.dv.setUint8(0, n); for (let i = 0; i < n; i++) encode(this.dv, 1 + i * STATE, ents[i]); this.ws.send(this.buf.slice(0, 1 + n * STATE)); }
  close() { this.closing = true; this.ws?.close(); clearInterval(this.pi); }
}
