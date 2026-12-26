// 房间逻辑：状态转发 / 赛事裁判 / 昼夜天气同步。Node 服务器与房主浏览器（Web Worker）共用这一份。
// ws 只需提供 readyState / bufferedAmount / send / close，与 WebSocket 同形。
export const STATE = 48, MAX_PLAYERS = 8, TICK = 25;
const WEATHERS = ['clear', 'cloudy', 'rain', 'fog', 'storm'], SEASONS = ['spring', 'summer', 'autumn', 'winter'], ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const now = () => Date.now(), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const num = (v, a, b, d) => (Number.isFinite(+v) ? Math.min(b, Math.max(a, +v)) : d);
export const newCode = () => Array.from({ length: 5 }, () => ABC[Math.random() * ABC.length | 0]).join('');
const send = (c, o) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(o)); };
const cast = (r, o, ex) => { const m = JSON.stringify(o); for (const c of r.players) if (c !== ex && c.ws.readyState === 1) c.ws.send(m); };
const pub = (c) => ({ id: c.id, name: c.name, car: c.car, lvl: c.lvl, dmg: c.dmg }), envNow = (r) => ({ ...r.env });
const sanitizeCar = (o) => { o = o && typeof o === 'object' ? o : {}; return { id: clean(o.id, 16) || 'gt', c: num(o.c, 0, 0xffffff, 0xd8232a) | 0, c2: num(o.c2, 0, 0xffffff, 0x111111) | 0, f: num(o.f, 0, 3, 0) | 0, rim: num(o.rim, 0, 9, 0) | 0, livery: num(o.livery, 0, 9, 0) | 0, plate: clean(o.plate, 8) }; };

// 破坏同步：车损是定长 base64；场景事件为 ['p'|'l'|'t', 编号, vx, vz] 或 ['r', 路, 侧, 段, 9 个位移]
const FX_KEEP = 180e3, FX_MAX = 240, int = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const fxKey = (e) => {
  if (!Array.isArray(e)) return null;
  if (e[0] === 'r') return e.length === 13 && int(e[1], 0, 4095) && int(e[2], 1, 2) && int(e[3], 0, 65535) && e.slice(4).every((v) => int(v, 0, 255)) ? `r${e[1]},${e[2]},${e[3]}` : null;
  return (e[0] === 'p' || e[0] === 'l' || e[0] === 't') && e.length === 4 && int(e[1], 0, 4e6) && int(e[2], -99, 99) && int(e[3], -99, 99) ? e[0] + e[1] : null;
};
const fxNow = (r) => { const t = now() - FX_KEEP, o = []; for (const [k, v] of r.fx) if (v[0] < t) r.fx.delete(k); else o.push(v[1]); return o; };

export class Lobby {
  // single：玩家直连模式，只有这一个房间号，且只有房主自己的连接能创建；grace：首位真人冲线后的宽限时间下限
  constructor({ single = null, grace = 90e3 } = {}) { this.single = single; this.grace = grace; this.rooms = new Map(); this.clients = new Set(); this.nextId = 1; this.timers = []; }
  run() {
    this.timers = [setInterval(() => this.snapshot(), TICK), setInterval(() => { for (const c of this.clients) c.budget = Math.min(200, c.budget + 80); }, 1000), setInterval(() => this.weather(), 5000)];
    return this;
  }
  connect(ws, owner = true) {
    const c = { id: this.nextId++, ws, owner, name: '', car: sanitizeCar(), lvl: 1, dmg: {}, room: null, state: null, budget: 200 }; this.clients.add(c);
    return {
      message: (d) => {
        if (--c.budget < 0) return;
        if (typeof d !== 'string') { // [n][n*STATE] 自己 + 由本机模拟的 AI
          if (!c.room || d.length < 1 || d.length > 1 + 8 * STATE || (d.length - 1) % STATE) return;
          c.state = Uint8Array.from(d); return;
        }
        let m; try { m = JSON.parse(d); } catch { return; }
        if (m && typeof m.t === 'string' && Object.hasOwn(H, m.t) && (c.name || m.t === 'hello' || m.t === 'ping')) { try { H[m.t].call(this, c, m); } catch (e) { console.error('消息处理错误', m.t, e.message); } }
      },
      close: () => { this.leave(c); this.clients.delete(c); },
    };
  }
  snapshot() {
    for (const r of this.rooms.values()) {
      if (r.players.length < 2) { for (const p of r.players) p.state = null; continue; }
      for (const p of r.players) if (p.state) { const l = p.state.length + 4, o = new Uint8Array(l + 2), v = new DataView(o.buffer); v.setUint16(0, l, true); v.setUint32(2, p.id, true); o.set(p.state, 6); p.out = o; p.state = null; } else p.out = null;
      for (const p of r.players) {
        if (p.ws.readyState !== 1 || p.ws.bufferedAmount > 65536) continue;
        let n = 0; for (const q of r.players) if (q !== p && q.out) n += q.out.length; if (!n) continue;
        const b = new Uint8Array(n); n = 0; for (const q of r.players) if (q !== p && q.out) { b.set(q.out, n); n += q.out.length; } p.ws.send(b);
      }
    }
  }
  weather() { // 动态天气
    const t = now(); for (const r of this.rooms.values()) if (r.env.auto && t > r.nextWeather) { const w = ['clear', 'clear', 'cloudy', 'cloudy', 'rain', 'fog', 'storm'].filter((x) => x !== r.env.weather); r.env.weather = w[Math.random() * w.length | 0]; r.nextWeather = t + (4 + Math.random() * 4) * 60e3; cast(r, { t: 'env', env: envNow(r), now: t }); }
  }
  // ---------- 房间 ----------
  make(isPublic) {
    let c = this.single; if (!c) do c = newCode(); while (this.rooms.has(c));
    const r = { code: c, public: isPublic, players: [], host: null, race: null, fx: new Map(), env: { tod0: 9.5, t0: now(), rate: 24 / (40 * 60), weather: 'clear', season: 'summer', auto: true }, nextWeather: now() + 5 * 60e3 };
    this.rooms.set(r.code, r); return r;
  }
  rename(code) { const r = this.rooms.get(this.single); this.single = code; if (!r) return; this.rooms.delete(r.code); r.code = code; this.rooms.set(code, r); cast(r, { t: 'code', code }); }
  leave(c) {
    const r = c.room; if (!r) return;
    c.room = null; c.state = null; r.players = r.players.filter((p) => p !== c);
    if (!r.players.length) { if (r.race) clearTimeout(r.race.timer); this.rooms.delete(r.code); return; }
    if (r.host === c) r.host = r.players[0];
    cast(r, { t: 'leave', id: c.id, host: r.host.id });
    if (r.race) { r.race.accepted.delete(c.id); r.race.racers = r.race.racers.filter((x) => x.id !== c.id || x.time != null); if (r.race.state === 'invite' && r.race.by === c.id) this.cancelRace(r, '发起者已离开'); else this.checkRaceDone(r); }
  }
  join(c, r) {
    if (c.room === r) { send(c, { t: 'err', m: '你已经在这个房间里了' }); return; } if (r.players.length >= MAX_PLAYERS) { send(c, { t: 'err', m: '房间已满（最多 8 人）' }); return; }
    this.leave(c); c.room = r; r.players.push(c); if (!r.host) r.host = c;
    send(c, { t: 'room', code: r.code, public: r.public, host: r.host.id, you: c.id, players: r.players.map(pub), env: envNow(r), now: now(), fx: fxNow(r), race: r.race && r.race.state === 'running' ? { id: r.race.id } : null });
    cast(r, { t: 'join', p: pub(c), host: r.host.id }, c);
  }
  // ---------- 赛事 ----------
  cancelRace(r, why) { if (!r.race) return; clearTimeout(r.race.timer); r.race = null; cast(r, { t: 'race.cancel', why }); }
  startRace(r) {
    const R = r.race; if (!R || R.state !== 'invite') return; clearTimeout(R.timer);
    const ids = r.players.filter((p) => R.accepted.has(p.id)).map((p) => p.id);
    if (!ids.length) return this.cancelRace(r, '无人参加');
    // 随机发车位，AI 排在前面让玩家有超车乐趣
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0;[ids[i], ids[j]] = [ids[j], ids[i]]; }
    for (const p of r.players) p.dmg = {}; R.state = 'running'; R.startAt = now() + 7000; R.racers = ids.map((id) => ({ id, time: null }));
    cast(r, { t: 'race.start', id: R.id, race: R.race, laps: R.laps, ai: R.ai, diff: R.diff, by: R.by, grid: ids, startAt: R.startAt, now: now() });
    R.timer = setTimeout(() => this.endRace(r), 25 * 60e3);
  }
  endRace(r) { const R = r.race; if (!R) return; clearTimeout(R.timer); r.race = null; cast(r, { t: 'race.end', id: R.id, results: R.racers.concat(R.bots || []).sort((a, b) => (a.time ?? 1e12) - (b.time ?? 1e12)) }); }
  checkRaceDone(r) { const R = r.race; if (R && R.state === 'running' && R.racers.every((x) => x.time != null || x.out)) this.endRace(r); }
}

function applyEnv(e, m) {
  const t = now(); if (Number.isFinite(m.tod)) { e.tod0 = num(m.tod, 0, 24, 12); e.t0 = t; }
  if (WEATHERS.includes(m.weather)) e.weather = m.weather; if (SEASONS.includes(m.season)) e.season = m.season; if (typeof m.auto === 'boolean') e.auto = m.auto;
  if (Number.isFinite(m.speed)) { e.tod0 = (e.tod0 + (t - e.t0) / 1000 * e.rate) % 24; e.t0 = t; e.rate = num(m.speed, 0, 40, 1) * 24 / (40 * 60); }
}

// 消息处理；this 为 Lobby，c 为发送者
const H = {
  hello(c, m) { c.name = clean(m.name, 14) || '车手' + c.id; c.car = sanitizeCar(m.car); c.lvl = num(m.lvl, 1, 999, 1) | 0; send(c, { t: 'hi', id: c.id, now: now() }); },
  create(c, m) { if (this.single && (!c.owner || this.rooms.size)) return; const r = this.make(!!m.pub); if (m.env && typeof m.env === 'object') applyEnv(r.env, m.env); this.join(c, r); },
  quick(c) { if (this.single) return; let best = null; for (const r of this.rooms.values()) if (r.public && r !== c.room && r.players.length < MAX_PLAYERS && (!best || r.players.length > best.players.length)) best = r; if (!best && c.room?.public) return send(c, { t: 'err', m: '你已经在公开房间里了' }); this.join(c, best || this.make(true)); },
  join(c, m) { const r = this.rooms.get(clean(m.code, 8).toUpperCase()); if (!r) return send(c, { t: 'err', m: '找不到该房间，请检查房间号' }); this.join(c, r); },
  ping(c, m) { send(c, { t: 'pong', c: m.c, s: now() }); },
  chat(c, m) { const s = clean(m.m, 80); if (s && c.room) cast(c.room, { t: 'chat', id: c.id, name: c.name, m: s }); },
  car(c, m) { c.car = sanitizeCar(m.car); c.lvl = num(m.lvl, 1, 999, c.lvl) | 0; if (c.room) cast(c.room, { t: 'car', id: c.id, car: c.car, lvl: c.lvl }, c); },
  dmg(c, m) {
    if (!c.room || !int(m.s, 0, 7) || typeof m.d !== 'string' || m.d.length > 160 || !/^[A-Za-z0-9+/=]*$/.test(m.d)) return;
    if (m.d) c.dmg[m.s] = m.d; else delete c.dmg[m.s]; cast(c.room, { t: 'dmg', id: c.id, s: m.s, d: m.d }, c);
  },
  fx(c, m) {
    const r = c.room; if (!r || !Array.isArray(m.e)) return; const e = [], t = now();
    for (const q of m.e.slice(0, 12)) { const k = fxKey(q); if (!k) continue; r.fx.delete(k); r.fx.set(k, [t, q]); e.push(q); }
    while (r.fx.size > FX_MAX) r.fx.delete(r.fx.keys().next().value); if (e.length) cast(r, { t: 'fx', e }, c);
  },
  env(c, m) {
    const r = c.room; if (!r) return; if (r.host !== c) return send(c, { t: 'err', m: '只有房主可以调整世界环境' });
    applyEnv(r.env, m); if (WEATHERS.includes(m.weather)) r.nextWeather = now() + 8 * 60e3;
    cast(r, { t: 'env', env: envNow(r), now: now() });
  },
  'race.invite'(c, m) {
    const r = c.room; if (!r) return; if (r.race) return send(c, { t: 'err', m: '房间内已有赛事进行中' });
    r.race = { id: this.nextId++, state: 'invite', race: clean(m.race, 24), laps: num(m.laps, 1, 20, 1) | 0, ai: num(m.ai, 0, 7, 5) | 0, diff: num(m.diff, 0, 3, 1) | 0, by: c.id, accepted: new Set([c.id]), declined: new Set(), racers: [], bots: null };
    const R = r.race; if (r.players.length === 1) return this.startRace(r);
    R.until = now() + 15000; R.timer = setTimeout(() => this.startRace(r), 15000);
    cast(r, { t: 'race.invite', id: R.id, race: R.race, laps: R.laps, ai: R.ai, by: c.id, name: c.name, until: R.until, now: now() });
  },
  'race.reply'(c, m) { const r = c.room, R = r?.race; if (!R || R.state !== 'invite') return; if (m.ok) { R.accepted.add(c.id); R.declined.delete(c.id); } else { R.declined.add(c.id); R.accepted.delete(c.id); if (c.id === R.by) return this.cancelRace(r, '发起者取消了赛事'); } cast(r, { t: 'race.reply', id: c.id, ok: !!m.ok }); if (R.accepted.size + R.declined.size >= r.players.length) this.startRace(r); },
  'race.go'(c) { const R = c.room?.race; if (R && R.state === 'invite' && R.by === c.id) this.startRace(c.room); },
  'race.finish'(c, m) {
    const r = c.room, R = r?.race; if (!R || R.state !== 'running') return; const x = R.racers.find((q) => q.id === c.id); if (!x || x.time != null) return;
    x.time = Math.max(1000, num(m.time, 0, 36e5, 36e5)); x.name = c.name; cast(r, { t: 'race.finish', id: c.id, name: c.name, time: x.time });
    // 首位真人冲线后给其他人留出宽限时间，避免有人挂机把整个房间卡住
    if (!R.grace) { R.grace = 1; clearTimeout(R.timer); R.timer = setTimeout(() => this.endRace(r), clamp(x.time * .6, this.grace, 300e3)); R.timer.unref?.(); }
    this.checkRaceDone(r);
  },
  'race.bots'(c, m) { const R = c.room?.race; if (!R || R.by !== c.id || !Array.isArray(m.bots)) return; R.bots = m.bots.slice(0, 7).map((b) => ({ bot: 1, name: clean(b.name, 14), time: Number.isFinite(b.time) ? b.time : null })); },
  'race.quit'(c) { const r = c.room, R = r?.race; if (!R) return; if (R.state === 'invite') return H['race.reply'].call(this, c, { ok: false }); const x = R.racers.find((q) => q.id === c.id); if (x && x.time == null) { x.out = 1; x.name = c.name; cast(r, { t: 'race.quit', id: c.id }); this.checkRaceDone(r); } },
};
