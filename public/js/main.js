// 地平线之路 · 主程序
import * as THREE from 'three';
import { G } from './core/shared.js'; import { clamp, lerp, sat, smooth } from './core/noise.js';
import { World } from './game/world.js'; import { Router, buildEvents, trackOf } from './game/router.js'; import { Net, F } from './game/net.js'; import { P2P, P2PSocket } from './game/p2p.js'; import { Input } from './game/input.js'; import { Audio } from './game/audio.js'; import { Fx, PT } from './game/fx.js'; import { Traffic } from './game/traffic.js'; import { Profile } from './game/profile.js'; import { Car } from './game/car.js'; import { Activities } from './game/activities.js'; import { Race, botCfg } from './game/race.js'; import { Rig, VIEWS } from './game/camera.js'; import { Skill } from './game/skill.js'; import { Destruct } from './game/destruct.js';
import { Hud, h, esc } from './ui/hud.js'; import { WorldMap } from './ui/map.js'; import { Menu, LOGO } from './ui/menu.js'; import { ic } from './ui/icons.js';
import { CARS, CAR } from './car/specs.js'; import { CarSim } from './car/physics.js'; import { CarModel } from './car/carmodel.js'; import { AI_NAMES } from './game/ai.js';

const DT = 1 / 240, UI = document.getElementById('ui'), CANVAS = document.getElementById('gl');

class Game {
  constructor() { this.started = false; this.cars = new Map(); this.players = new Map(); this.room = null; this.race = null; this.gps = null; this.thumbs = {}; this.gone = new Set(); this.acc = 0; this.sendT = 0; this.head = 'auto'; }
  get isHost() { return !this.room || this.room.host === this.net.id; }


  lightMode() { return this.pf.d.set.lightMode || 'sunset'; }
  setLight(mode) {
    this.pf.d.set.lightMode = mode;
    this.pf.save();
    this.sky.first = true;
    this.world.post.exp = null;
    document.querySelectorAll('[data-light]').forEach(b=>{
      const sel=b.dataset.light===mode;
      b.classList.toggle('on',sel);
      b.setAttribute('aria-pressed',String(sel));
    });
  }
  // A separate preview car sits above the bay. Never move the physics car to frame the menu.
  coastPreview(on) {
    if (this.showcar) {
      this.showcar.model.dispose();
      this.showcar = null;
      this.jump = 1;
    }
    if(!on) return;
    const car = this.showcar = new Car(this,'display',this.pf.netCar(),{up:this.pf.car.up});
    const r=this.router.roads[this.router.byId.get('windy')].p;
    const i=3*Math.floor(r.length/3*.755), yaw=Math.atan2(r[i+3]-r[i],r[i+5]-r[i+2]);
    car.sim.place(r[i]+Math.cos(yaw)*1.6,r[i+2]-Math.sin(yaw)*1.6,yaw,r[i+1]+.8);
    car.sim.in.hand=car.sim.in.brk=1; for(let n=0;n<360;n++) car.sim.step(1/240);
    car.hold(); car.render(1,0); car.model.lod(1); car.model.lights(1,0,0);
    this.jump=1; this.pan=0;
  }
  async boot() {
    const ld = h(`<div id="load">${LOGO()}<div class="bar"><i></i></div><p>正在连接世界…</p></div>`); document.body.append(ld); const bar = ld.querySelector('i'), tx = ld.querySelector('p'); const prog = (p, t) => { bar.style.width = (p * 100).toFixed(0) + '%'; if (t) tx.textContent = t; };
    try {
      this.pf = new Profile(); const w = this.world = await new World().load(CANVAS, prog); this.W = w.W; this.scene = w.scene; this.ground = w.ground; this.sky = w.sky; this.camera = w.cam;
      prog(.95, '规划赛道'); this.router = new Router(this.W); this.events = buildEvents(this.router);
      this.audio = new Audio(); this.input = new Input(); this.fx = new Fx(this.scene); this.traffic = new Traffic(this.W, this.ground, this.scene);
      this.net = new Net(P2P ? () => new P2PSocket() : (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); this.wire(); this.skill = new Skill(this);
      this.destruct = new Destruct(this); this.act = new Activities(this); this.map = new WorldMap(this); this.hud = new Hud(this, UI); this.menu = new Menu(this, UI); this.rig = new Rig(this.camera, this.ground, CANVAS); this.rig.mode = this.pf.d.set.cam | 0;
      this.sky.setSeason('summer'); this.sky.setWeather('clear'); this.spawn(); this.quality(); this.applySet();
      this.input.cb = (a, e) => this.action(a, e); addEventListener('pointerdown', () => this.audio.init(), { once: true }); addEventListener('keydown', () => this.audio.init(), { once: true }); addEventListener('beforeunload', () => { this.savePos(); this.pf.flush(); }); document.addEventListener('visibilitychange', () => { this.last = 0; });
      prog(.97, '拍摄沿途风景'); await this.shoot(); this.net.connect(this.me4()).catch(() => {}); if (!P2P) fetch('/api/status').then((r) => r.json()).then((s) => { this.lan = s.lan; }).catch(() => {});
      prog(1, '准备出发'); this.menu.home(); this.rig.snap(); this.last = 0; const loop = (t) => { requestAnimationFrame(loop); try { this.frame(t); } catch (e) { if (!this.err) { this.err = e; console.error(e); } } }; requestAnimationFrame(loop); setTimeout(() => ld.classList.add('out'), 250); setTimeout(() => ld.remove(), 1100);
      const rm = new URLSearchParams(location.search).get('room'); if (rm) { this.start('join', false, rm.toUpperCase()).catch((e) => { this.menu.show('net'); this.hud.toast('无法加入房间', e.message, 'users'); }); }
    } catch (e) { console.error(e); tx.className = 'err'; tx.textContent = /webgl/i.test(e.message) ? '浏览器未能启用 WebGL2，请使用最新版 Chrome / Edge / Firefox，并在设置中打开硬件加速。' : '启动失败：' + e.message; }
  }
  // 首次载入时用引擎实拍推荐赛道与地标缩略图
  async shoot() {
    const w = this.world, c = this.camera, cv = document.createElement('canvas'); cv.width = 264; cv.height = 150; const x = cv.getContext('2d'); const shot = (id, p, t, fov = 50) => { const gy = this.ground.at(p[0], p[2], 1e9, {}).h; c.position.set(p[0], Math.max(p[1], gy + 1.6), p[2]); c.lookAt(...t); c.fov = fov; c.updateProjectionMatrix(); w.settle(); w.sky.first = true; w.post.exp = null; for (let i = 0; i < 2; i++) w.frame(.016, c.position, 0); const W = CANVAS.width, H = CANVAS.height, r = Math.max(cv.width / W, cv.height / H); x.drawImage(CANVAS, (cv.width - W * r) / 2, (cv.height - H * r) / 2, W * r, H * r); this.thumbs[id] = cv.toDataURL('image/jpeg', .82); };
    this.act.beams.visible = false; this.sky.tod = 17.4; const along = (id, eid, f, up, back = 26) => { const t = trackOf(this.router, this.events.find((e) => e.id === eid)), i = t.id(Math.round(t.n * f)), j = t.id(i + 14), s = back / 26; shot(id, [t.x[i] - t.tx[i] * back + t.tz[i] * 7 * s, t.y[i] + up, t.z[i] - t.tz[i] * back - t.tx[i] * 7 * s], [t.x[j], t.y[j], t.z[j]], 58); };
    const L = [['lake', .36, 16, 40], ['cliff', .72, 13, 34], ['forest', .3, 6, 22], ['coast', .55, 12, 34], ['canyon', .32, 9, 28], ['ringrace', .2, 20, 40], ['nlrace', .3, 14, 34], ['drag', .3, 12, 30]]; for (const [id, f, up, b] of L) { along(id, id, f, up, b); await new Promise((r) => setTimeout(r, 0)); }
    for (const [id, d, a, up, ty, fov] of [['obs', 95, .9, 26, 10, 46], ['castle', 150, 2.4, 40, 16, 44], ['windy', 210, 2.2, 46, 18, 46], ['canyon', 190, .5, 44, 6, 52]]) { const l = this.act.places.find((q) => q.id === id), y = this.ground.terrain(l.x, l.z); shot(id === 'canyon' ? 'canyon_l' : id, [l.x + Math.cos(a) * d, y + up, l.z + Math.sin(a) * d], [l.x, y + ty, l.z], fov); await new Promise((r) => setTimeout(r, 0)); } this.act.beams.visible = true; w.sky.first = true; w.post.exp = null;
  }

  // ---------- 车辆 ----------
  spawn() {
    const p = this.pf.d, cfg = this.pf.netCar(); this.me = new Car(this, 'player', cfg, { name: p.name, id: 'me', up: this.pf.car.up }); this.cars.set('me:0', this.me); let s = p.pos; if (!s || !Number.isFinite(s[0] + s[1] + s[2])) { s = this.bay(0); this.atBay = true; } this.me.sim.place(s[0], s[1], s[2], s[3] ?? 1e9); this.me.hold(); this.me.render(1, 0); this.audio.setCar(this.me.spec); }
  // 新车手的起点；联机时第 k 位依次排在前方约 14 米，避免叠在一起
  bay(k) { const r = this.router.roads[this.router.byId.get('windy')], p = r.p, n = p.length / 3, i = Math.round(n * .706 + k * 14 / r.ds) * 3, a = Math.atan2(-(p[i + 3] - p[i]), -(p[i + 5] - p[i + 2])), o = 1.83; return [p[i] + Math.cos(a) * o, p[i + 2] - Math.sin(a) * o, a, p[i + 1] + 1]; }
  savePos() { const s = this.me?.sim; if (s && !this.race && s.R[4] > .7) { this.pf.d.pos = [s.pos[0], s.pos[2], s.yaw, s.pos[1] + 1].map((v) => Math.round(v * 100) / 100); this.pf.save(); } }
  applyCar(swap) {
    const p = this.pf, cfg = p.netCar(), m = this.me; if (cfg.id !== m.spec.id) { const s = m.sim, st = [s.pos[0], s.pos[2], s.yaw, s.pos[1] + 1.5]; m.dispose(); const c = this.me = new Car(this, 'player', cfg, { name: p.d.name, id: m.id, up: p.car.up }); this.cars.set(m.key, c); c.sim.place(...st); c.hold(); c.render(1, 0); c.hidden = m.hidden; this.audio.setCar(c.spec); this.applySet(); this.rig.snap(); }
    else { m.cfg = cfg; m.model.apply(cfg); m.up = p.car.up; const keep = m.sim.wh.map((q) => q.tw); m.sim.setSpec(m.spec, m.up); m.sim.wh.forEach((q, i) => { q.tw = keep[i]; }); } this.net.send({ t: 'car', car: cfg, lvl: p.level }); const me = this.players.get(this.net.id); if (me) { me.car = cfg; me.lvl = p.level; }
  }
  setPreview(id) {
    const p = this.pf, cfg = p.netCar(id); if (this.preview?.id === id) { this.preview.cfg = cfg; this.preview.model.apply(cfg); return; } this.preview?.model.dispose(); const model = new CarModel(CAR[id], cfg); this.scene.add(model.group); const f = this.garageSpot(); model.group.position.set(f.x, f.y, f.z); model.group.rotation.y = f.yaw; this.preview = { id, cfg, model }; }
  garageSpot() { if (!this._gs) { const r = this.router.roads[this.router.byId.get('lookout2')], n = r.p.length / 3; let b = null; for (let i = 6; i < n - 6; i++) { const k = i * 3, tx = r.p[k + 3] - r.p[k - 3], tz = r.p[k + 5] - r.p[k - 1], g = Math.abs(r.p[k + 4] - r.p[k - 2]) / Math.hypot(tx, tz); const e = r.p[k + 1] / 40 - g * 60; if (!b || e > b.e) b = { e, x: r.p[k], y: r.p[k + 1], z: r.p[k + 2], yaw: Math.atan2(-tx, -tz) }; } b.y = this.ground.at(b.x, b.z, b.y + 1, {}).h; this._gs = b; } return this._gs; }
  carOf(id, slot, s) {
    const key = id + ':' + slot; let c = this.cars.get(key); const spec = CARS[s.car] || CARS[0]; if (c && (c.spec !== spec || (slot && c.paint !== s.paint))) { this.drop(key); c = null; } if (c) return c; const p = this.players.get(id); if (!p) return null; const cfg = slot ? botCfg(spec, s.paint) : { ...p.car, id: spec.id }; c = new Car(this, 'remote', cfg, { id, slot, name: slot ? this.botName(slot) : p.name }); c.paint = s.paint; c.lvl = p.lvl; this.cars.set(key, c); if (p.dmg?.[slot]) this.destruct.netDmg(c, p.dmg[slot], true); return c; }
  botName(slot) { return AI_NAMES[((this.raceMsg?.id || 0) * 3 + slot - 1) % AI_NAMES.length]; }
  drop(key) { const c = this.cars.get(key); if (!c) return; c.dispose(); this.audio.remote(key, null, false); this.cars.delete(key); }
  teleport(x, z, yaw, y) { if (this.race && this.race.state !== 'done') return this.hud.toast('比赛中无法传送', '完成或退出赛事后再试', 'pin'); this.repair(); if (yaw == null) { const q = this.router.nearest(x, z), r = this.router.roads[q.r].p, i = Math.min(q.i, r.length / 3 - 2) * 3; yaw = Math.atan2(-(r[i + 3] - r[i]), -(r[i + 5] - r[i + 2])); x = r[i]; z = r[i + 2]; y = r[i + 1] + 1; } this.warp(x, z, yaw, y); }
  warp(x, z, yaw, y) { this.me.sim.place(x, z, yaw, y ?? 1e9); for (const c of this.cars.values()) if (c.kind === 'remote') c.ghost = performance.now() + 3000; this.me.hold(); this.me.render(1, 0); this.skill.clear(); this.fx.clear(); this.rig.snap(); this.fade = 1; this.jump = 1; }
  // ---------- 维修 ----------
  repair(c = this.me) { this.fix = null; if (c?.sim?.crush.any || c?.sim?.crush.limped) { c.sim.repair(); this.destruct.debris.forget(c.key); return true; } return false; }
  repairCost() { const k = this.me.sim.crush.total(); return this.race || k < .004 ? 0 : Math.min(this.pf.d.cr, Math.max(50, Math.round(k * 8 * Math.sqrt(this.me.spec.price || 2e4) / 10) * 10)); }
  startFix() { const s = this.me.sim; if (this.fix) return; if (!s.crush.any) return this.hud.flash('车辆完好'); if (s.speed > 1.5) return this.hud.flash('先停车再维修'); this.fix = { t: 0, d: this.race && this.race.state !== 'done' ? 3 : 1.5 }; this.audio.smash('metal', .4); }
  fixing(dt) { const f = this.fix, s = this.me.sim; if (!f) return; if (s.speed > 2.5) { this.fix = null; this.hud.flash('维修中断'); return; } f.t += dt; if ((f.n = (f.n || 0) - dt) < 0) { f.n = .32; this.audio.smash('metal', .18 + Math.random() * .2); } if (f.t < f.d) return; const c = this.repairCost(); this.repair(); if (c) { this.pf.d.cr -= c; this.pf.save(); } this.audio.ui('good'); this.hud.flash(c ? `维修完成 · −${c.toLocaleString()} 金币` : '维修完成'); }
  resetCar() { const s = this.me.sim, r = this.race; if (s.crush.any && s.dm > 1) { s.crush.limp(); s.mech(); s.dmgV = (s.dmgV || 0) + 1; } this.skill.clear(); if (r && r.state !== 'done') { const t = r.t, i = this.me.ri; this.warp(t.x[i], t.z[i], Math.atan2(-t.tx[i], -t.tz[i]), t.y[i] + 1); return; } const q = this.router.nearest(s.pos[0], s.pos[2]), p = this.router.roads[q.r].p, i = Math.min(q.i, p.length / 3 - 2) * 3; let yaw = Math.atan2(-(p[i + 3] - p[i]), -(p[i + 5] - p[i + 2])); if (Math.cos(yaw - s.yaw) < 0) yaw += Math.PI; this.warp(p[i], p[i + 2], yaw, p[i + 1] + 1); }

  // ---------- 联机 ----------
  me4() { return { name: this.pf.d.name, car: this.pf.netCar(), lvl: this.pf.level }; }
  hello() { this.net.hello = this.me4(); this.net.send({ t: 'hello', ...this.net.hello }); const p = this.players.get(this.net.id); if (p) p.name = this.pf.d.name; }
  wire() {
    const n = this.net, on = (t, f) => n.handle(t, f);
    on('room', (m) => { for (const k of [...this.cars.keys()]) if (this.cars.get(k).kind === 'remote') this.drop(k); this.room = m; this.players = new Map(m.players.map((p) => [p.id, p])); this.cars.delete(this.me.key); this.me.id = n.id; this.cars.set(this.me.key, this.me); if (this.atBay && !this.started) { const k = m.players.findIndex((p) => p.id === n.id); if (k > 0) this.warp(...this.bay(k)); } this.setEnv(m.env, true); for (const e of m.fx || []) this.destruct.apply(e, true); this.destruct.resend(); this.wait?.ok(); if (m.players.length > 1) this.hud.toast('已加入房间 ' + m.code, `当前 ${m.players.length} 名车手`, 'users'); this.menuSync(); });
    on('err', (m) => { if (this.wait) this.wait.no(new Error(m.m)); else this.hud.toast('提示', m.m, 'chat'); });
    on('join', ({ p, host }) => { this.players.set(p.id, p); this.room.host = host; this.hud.chat('', `${p.name} 加入了房间`, 1); this.audio.ui('good'); this.menuSync(); });
    on('leave', ({ id, host }) => { const p = this.players.get(id); this.players.delete(id); this.room.host = host; for (const k of [...this.cars.keys()]) if (k.startsWith(id + ':')) this.drop(k); this.race?.quit.add(id); this.hud.chat('', `${p?.name || '车手'} 离开了房间`, 1); if (host === n.id) this.hud.chat('', '你现在是房主', 1); this.menuSync(); });
    on('car', ({ id, car, lvl }) => { const p = this.players.get(id); if (!p) return; p.car = car; p.lvl = lvl; const c = this.cars.get(id + ':0'); if (c && c.kind === 'remote') { if (c.spec.id !== car.id) this.drop(c.key); else { c.model.apply(car); c.lvl = lvl; } } });
    on('state', ({ id, s }) => { const c = this.carOf(id, s.slot, s); if (c?.net) c.net.push(s, n.now); }); on('link', () => this.menuSync()); on('code', ({ code }) => { if (this.room) this.room.code = code; this.menuSync(); });
    on('dmg', ({ id, s, d }) => { const p = this.players.get(id); if (!p) return; (p.dmg ||= {})[s] = d; const c = this.cars.get(id + ':' + s); if (c?.kind === 'remote') this.destruct.netDmg(c, d, false); }); on('fx', (m) => { for (const e of m.e) this.destruct.apply(e, false); });
    on('env', (m) => this.setEnv(m.env)); on('chat', (m) => { this.hud.chat(m.name, m.m); this.audio.ui('click'); });
    on('race.invite', (m) => this.menu.invite(m)); on('race.reply', (m) => { const p = this.players.get(m.id); if (p && m.id !== n.id) this.hud.chat('', `${p.name} ${m.ok ? '接受了赛事邀请' : '拒绝了赛事邀请'}`, 1); });
    on('race.cancel', (m) => { this.menu.uninvite(); this.hud.toast('赛事已取消', m.why, 'flag'); }); on('race.start', (m) => this.beginRace(m)); on('race.finish', (m) => { const r = this.race; if (r && m.id !== n.id) { r.fin.set(m.id, m.time); this.hud.chat('', `${m.name} 已冲线`, 1); } }); on('race.quit', (m) => { if (m.id !== n.id) this.race?.quit.add(m.id); }); on('race.end', (m) => this.endRace(m));
    on('down', () => { const why = P2P ? '房主已离开，或连接中断' : '与服务器的连接已断开'; this.wait?.no(new Error(why)); const code = this.room?.code; for (const k of [...this.cars.keys()]) if (this.cars.get(k).kind === 'remote') this.drop(k); if (this.race) { this.stopRace(); this.hud.toast('赛事已中断', why, 'flag'); } if (this.started) this.hud?.chat('', P2P ? why + '，正在恢复房间…' : '连接已断开，正在重连…', 1); this.reconnect(code); });
  }
  reconnect(code, n = 0) { clearTimeout(this.rt); this.rt = setTimeout(async () => { try { await this.net.connect(this.me4()); if (this.started) { const e = this.env, env = e && { tod: this.tod, weather: e.weather, season: e.season, auto: e.auto, speed: e.rate * 100 }; let back = true; try { await this.enter({ t: 'join', code, claim: true, env }); } catch { back = false; await this.enter({ t: 'create', pub: false, env }); } this.hud.chat('', !P2P ? '已重新连接' : !back ? '未能回到原房间，已转为单人房间' : this.isHost ? '你已接替为房主，房间号不变' : '已回到房间', 1); } } catch { this.reconnect(code, n + 1); } }, Math.min(8000, 700 * 1.7 ** n)); }
  enter(msg) { return new Promise((ok, no) => { this.wait?.no(new Error('已取消')); const t = setTimeout(() => this.wait?.no(new Error('服务器没有响应')), P2P ? 90e3 : 6000), end = (f) => (v) => { clearTimeout(t); this.wait = null; f(v); }; this.wait = { ok: end(ok), no: end(no) }; this.net.send(msg); }); }
  async start(mode, keep, code) {
    this.audio.init(); if (!this.net.ready) { clearTimeout(this.rt); await this.net.connect(this.me4()); } if (this.race) this.stopRace();
    if (mode === 'solo') { if (!this.room) await this.enter({ t: 'create', pub: false }); } else await this.menu.busy(mode === 'join' ? `正在加入房间 ${code}` : mode === 'quick' ? '正在寻找公开房间' : '正在创建房间', this.enter(mode === 'quick' ? { t: 'quick' } : mode === 'join' ? { t: 'join', code } : { t: 'create', pub: mode === 'public' }));
    const first = !this.started; this.started = true; if (!keep) this.menu.close(); if (first) { this.rig.snap(); if (this.pf.isNew) setTimeout(() => this.hud.toast('欢迎来到地平线', '按 M 打开地图，跟随光柱前往第一场赛事', 'flag', 1), 1500); }
  }
  menuSync() { if (this.menu.open && this.menu.tab === 'net') this.menu.draw(); }
  setEnv(e, now) { this.env = e; if (this.sky.wname !== e.weather) this.sky.setWeather(e.weather); if (this.sky.season !== e.season) this.sky.setSeason(e.season); if (now) this.sky.first = true; }
  // ---------- 赛事 ----------
  beginRace(m) {
    for (const p of this.players.values()) p.dmg = {}; for (const c of this.cars.values()) if (c.kind === 'remote' && !c.slot) this.destruct.netDmg(c, '', true);
    this.menu.uninvite(); if (!this.events.some((e) => e.id === m.race)) { if (m.grid.includes(this.net.id)) this.net.send({ t: 'race.quit' }); this.hud.toast('赛事不可用', '双方版本不一致，请刷新页面', 'flag'); return; } if (!m.grid.includes(this.net.id)) { this.raceMsg = m; this.hud.chat('', '一场赛事开始了，你可以继续自由漫游', 1); return; } if (this.race) this.stopRace(); this.menu.closeDlg?.(); this.menu.dlg = null; if (this.menu.open) this.menu.close(); if (this.photo) this.setPhoto(false); this.raceMsg = m; this.skill.clear(); this.skill.race = 0; this.gps = null; for (const k of [...this.cars.keys()]) { const c = this.cars.get(k); if (c.slot && c.kind === 'remote') this.drop(k); }
    this.repair(); this.race = new Race(this, m); this.applySet(); this.warpView(); this.traffic.on = false; const e = this.race.e; this.hud.toast(e.name, `${(this.race.t.len / 1000).toFixed(1)} km · ${this.race.laps > 1 ? this.race.laps + ' 圈 · ' : ''}准备发车`, 'flag');
  }
  warpView() { this.me.hold(); for (const b of this.race.bots) b.hold(); this.rig.snap(); this.rig.mode = this.rig.mode; this.fade = 1; this.jump = 1; }
  endRace(m) { const r = this.race; if (!r || m.id !== r.id) return; for (const q of m.results) q.name ||= this.players.get(q.id)?.name; if (r.state !== 'done') r.finish(null); const o = r.settle(m.results), wait = Math.max(0, 1900 - (performance.now() - (r.doneAt || 0))); setTimeout(() => { const cur = this.race === r || !this.race; if (this.race === r) this.stopRace(); if (cur) this.menu.results(o); if (o.up) this.levelUp(); this.checkAch(); }, wait); }
  stopRace() { this.race?.dispose(); this.race = null; this.hud.raceOff(); this.applySet(); }
  quitRace() { const r = this.race; if (!r) return; if (r.state !== 'done') r.finish(null); }
  // ---------- 奖励 ----------
  reward(cr, xp, title, sub, icon) { const up = this.pf.add(cr, xp); if (title) { this.hud.toast(title, sub ? sub : '', icon); this.audio.ui('good'); } if (up) this.levelUp(); this.checkAch(); }
  levelUp() { const c = 2000 + this.pf.level * 500; this.pf.d.cr += c; this.pf.save(); this.hud.toast(`等级提升 Lv.${this.pf.level}`, `${this.pf.title} · 奖励 ${c.toLocaleString()} 金币`, 'star', 1); }
  checkAch() { for (const a of this.pf.checkAch(this.act.totals)) { this.pf.d.cr += 3000; this.hud.toast('成就解锁 · ' + a.name, a.sub + ' · +3,000 金币', 'trophy', 1); } }
  foundCar(id) { const s = CAR[id], own = this.pf.own(id); if (own) { this.reward(s.price * .3, 1500, '稀有车辆', `已拥有 ${s.name}，折算为金币`, 'barn'); return; } this.pf.d.cars[id] = { cfg: {}, up: {} }; this.pf.add(0, 1500); this.audio.ui('good'); this.menu.foundCar(s); this.checkAch(); }
  setGps(x, z, name) { this.gps = { x, z, name, track: this.router.gps(this.me.pos.x, this.me.pos.z, x, z), t: 0, i: 0 }; const t = this.gps.track; this.hud.toast('导航已开始', `${name || '自定义地点'} · ${t ? (t.len / 1000).toFixed(1) + ' km' : ''}`, 'pin'); }
  navigate(dt) { const g = this.gps; if (!g || (g.t -= dt) > 0) return; g.t = .25; const p = this.me.pos; if (Math.hypot(g.x - p.x, g.z - p.z) < 28) { this.gps = null; this.hud.toast('已到达目的地', g.name || '', 'pin'); return; } if (g.track) { g.i = g.track.locate(p.x, p.z, g.i, 60); if (g.track.d > 70 && this.me.v.length() > 2 && (g.re = (g.re || 0) + 1) > 6) { g.re = 0; g.track = this.router.gps(p.x, p.z, g.x, g.z); g.i = 0; } } }

  // ---------- 设置与操作 ----------
  quality() { this.world.quality(this.pf.d.set.q); }
  applySet() { const s = this.pf.d.set, a = this.audio; a.vol = { master: s.master, sfx: s.sfx, music: s.music }; a.apply(); this.me.sim.assist = { abs: s.abs, tcs: s.tcs, stab: s.stab, auto: s.auto }; for (const c of [this.me, ...(this.race?.bots || [])]) { const q = c.sim, b = c !== this.me; q.dm = s.dmg; q.dk = b ? .4 : 1; q.hard = !b && s.dmg > 1; if (!s.dmg && q.crush.any) q.repair(); else q.mech(); } this.traffic.on = !!s.traffic && !this.race && !this.preview; this.hud.hint(); }
  onMenu(open, tab) { this.input.enabled = !open; this.input.k = {}; this.hud.show(!open && !this.photo); const g = open && tab === 'garage', bay=open&&tab==='home'; if (g && !this.race) this.repair(); this.coastPreview(bay); this.act.beams.visible=!bay; if (!g && this.preview) { this.preview.model.dispose(); this.preview = null; this.jump = 1; } this.traffic.on = !!this.pf.d.set.traffic && !this.race && !g && !bay; this.me.hidden = g || bay; this.rig.orb.on = g || !!this.photo || (open && tab === 'home'); if (g) { if (!this.gsOn) { Object.assign(this.rig.orb, { yaw: 2.5, pit: .14, d: 6.6, fov: 42, ty: 0 }); this.jump = 1; } } else if (tab === 'home' && open) Object.assign(this.rig.orb, { yaw: 2.325, pit: .108, d: 6.75 + (this.me.spec.L-4.25)*.78, fov: 40, ty: .44 }); this.gsOn = g; this.rig.snap(); this.rig.fov = null; }
  setPhoto(v) { this.photo = v; this.rig.orb.on = v; this.hud.show(!v); this.ph?.remove(); if (!v) { this.rig.snap(); this.rig.fov = null; return; } const o = this.rig.orb; Object.assign(o, { yaw: 2.6, pit: .12, d: 6.5, fov: 45, ty: 0 }); const e = this.ph = h(`<div class="pn photo"><b>${ic('cam', 18)} 拍照模式</b><label>视野 <input type="range" min="18" max="90" value="45" data-k="fov"></label><label>高度 <input type="range" min="-.4" max="3" step=".05" value="0" data-k="ty"></label><button class="btn p sm" data-s>保存照片</button><button class="btn sm" data-x>退出 P</button></div>`); UI.append(e); e.querySelectorAll('input').forEach((i) => { i.oninput = () => { o[i.dataset.k] = +i.value; }; }); e.querySelector('[data-x]').onclick = () => this.setPhoto(false); e.querySelector('[data-s]').onclick = () => { this.snap = 1; }; }
  action(a, e) {
    const M = this.menu, H = this.hud; if (H.chatting) return; if (a === 'menu') { if (this.photo) return this.setPhoto(false); if (M.dlg) return M.closeDlg(); if (M.open) { if (M.tab === 'home') return; return this.started ? M.close() : M.home(); } return this.race && this.race.state !== 'done' ? M.pause() : M.show('map'); }
    if (!this.started) return; if (a === 'map') { if (this.photo || M.dlg) return; if (M.open) return M.close(); return this.race && this.race.state !== 'done' ? M.pause() : M.show('map'); } if (a === 'players') { if (M.open) { if (M.tab === 'net') M.close(); else M.show('net'); } else if (!this.race) M.show('net'); return; }
    if (a === 'accept') { if (M.dlg) return M.closeDlg(); if (M.accept?.()) return; if (!M.open && this.act.mark && !this.race) { M.group = this.act.mark.ev; M.ev = M.group[0]; M.fl = { c: 'all', m: 'all' }; M.show('race'); } return; } if (M.open) return;
    if (a === 'camera' && !this.photo) { this.rig.mode = (this.rig.mode + 1) % VIEWS.length; this.pf.d.set.cam = this.rig.mode; this.pf.save(); this.rig.snap(); this.rig.fov = null; H.flash(VIEWS[this.rig.mode]); } else if (a === 'reset') this.resetCar(); else if (a === 'fix' && !this.photo) this.startFix(); else if (a === 'photo') { if (!this.race) this.setPhoto(!this.photo); } else if (a === 'lights') { this.head = { auto: 'on', on: 'off', off: 'auto' }[this.head]; H.flash({ auto: '车灯：自动', on: '车灯：开启', off: '车灯：关闭' }[this.head]); } else if (a === 'chat') { e?.preventDefault?.(); this.input.k = {}; H.chatOpen(true); } else if (a === 'up' && !this.me.sim.assist.auto) this.me.sim.in.up = 1; else if (a === 'down' && !this.me.sim.assist.auto) this.me.sim.in.down = 1;
  }

  // ---------- 主循环 ----------
  frame(t) {
    if (!this.last) this.last = t - 16; const raw = t - this.last; this.last = t; const dt = clamp(raw / 1000, .001, .1), me = this.me, s = me.sim, race = this.race, net = this.net, w = this.world, M = this.menu; if (this.started && !M.open) w.tune(raw); const env = this.env; /* tod 是房间时间；sky.tod 会被本机光照锁定，不能拿去同步 */ if (env) this.tod = this.sky.tod = ((env.tod0 + (net.now - env.t0) / 1000 * env.rate) % 24 + 24) % 24; const light=this.lightMode();
    this.sky.grade=light;
    if(light!=='live') this.sky.tod=light==='sunset'?18.58:15.3;
    else if(!env) this.sky.tod=8.6;
    const frozen = this.photo && this.players.size < 2;
    // 输入
    const drive = this.started && !M.open && !this.photo && !(race && race.state === 'grid'); this.input.drive(s, dt, drive); if (race?.state === 'done') { s.in.nitro = 0; }
    // 物理：玩家与本机 AI
    const local = [me, ...(race?.bots || [])], WR = this.destruct.wrecks; if (!frozen) { const oth = []; for (const c of [...this.cars.values(), ...WR]) if (c.vis || c.sim) { const b = c.body(); oth.push({ ...b, c }); } for (const b of race?.bots || []) { const d = b.drv, gap = me.prog - b.prog, el = race.elapsed; const fin = b.prog >= race.D; let k = 1 + clamp(gap / 900, -.05, .06); if (race.mode === 'chase') k = clamp(1 + gap / 1500, .8, 1.02); if (fin) k = .5; if (fin && !race.t.closed && b.prog > race.D + 2) d.go = 0; d.update(dt, oth.filter((o) => o.c !== b), k, 1 - G.uWet.value * .28 - this.ground.snow * .3); }
      this.acc = Math.min(this.acc + dt, .1); let n = 0; while (this.acc >= DT) { this.acc -= DT; n++; for (const c of local) { c.hold(); c.sim.step(DT); } for (const c of WR) { c.hold(); if (!c.asleep) c.sim.step(DT); } if (n % 2 === 0 || this.acc < DT) this.collide(DT * 2, local); } this.destruct.wreckTick(dt); this.fixing(dt); }
    const a = this.acc / DT; for (const c of this.cars.values()) c.render(c.sim ? a : 1, dt); for (const c of WR) c.render(a, dt); for (const [k, c] of this.cars) if (c.kind === 'remote' && c.slot && c.net.stale > 4) this.drop(k);
    this.flags(me, race); for (const b of race?.bots || []) { race.adv(b); this.flags(b, race); }
    // 相机
    const cam = this.camera, orb = this.rig.orb, home = M.open && M.tab === 'home'; let focus = me.pos;
    if(home && this.showcar){
      this.pan+=dt;
      orb.yaw += Math.cos(this.pan*.20)*.016*dt;
      this.rig.update(dt,this.showcar,null);
      focus=this.showcar.pos;
    } else if (this.preview) { const p = this.preview.model.group, tg = { pos: p.position, q: p.quaternion, v: new THREE.Vector3(), spec: CAR[this.preview.id], d: me.d, model: this.preview.model, steer: 0 }; orb.yaw += dt * .1; this.preview.model.lights(G.uNight.value > .4 ? 1 : 0, 0, 0); this.preview.model.lod(5); this.rig.update(dt, tg, null); focus = p.position; } else { if (home) orb.yaw += dt * .035; if (race && race.state === 'grid' && race.elapsed < -3300) { orb.on = true; orb.d = 8.5; orb.pit = .16; orb.fov = 48; orb.ty = .2; orb.yaw = 2.7 + (race.elapsed + 7000) * .00022; this.intro = 1; } else if (this.intro) { this.intro = 0; orb.on = false; this.rig.snap(); this.rig.fov = null; } this.rig.update(dt, me, this.input); }
    if (home || this.preview) cam.setViewOffset(innerWidth, innerHeight, innerWidth * (home ? (innerWidth/innerHeight<1.25 ? -.116 : -.147) : .025), home ? -innerHeight * .035 : 0, innerWidth, innerHeight); else if (cam.view?.enabled) cam.clearViewOffset(); cam.updateProjectionMatrix(); if (this.jump) { this.jump = 0; w.settle(); }
    const cock = this.rig.inside && !M.open && !this.photo; if (cock !== this.cock) { this.cock = cock; me.model.setCockpit(cock); } me.model.u.uIn.value = cock ? Math.max(.02, this.sky.envE || 0) : 0; if (cock) me.model.drawDash(Math.round(me.v.length() * 3.6), s.gear < 0 ? 'R' : Math.round(me.v.length()*3.6)<1 && s.in.thr<.05 ? 'N' : s.ev ? 'D' : s.gear, s.rpm, s.s.rl, lerp(3, .7, G.uNight.value)); this.fx.noRain = false;
    // 玩法
    if (this.started && !frozen) { this.skill.update(dt, me, this.nearCars()); this.act.update(dt, me, !!race); race?.update(dt); this.navigate(dt); const st = this.pf.d.st, v = me.v.length(); st.dist += v * dt; if (v * 3.6 > st.top && s.on > 1) st.top = v * 3.6; if ((this.svT = (this.svT || 0) + dt) > 6) { this.svT = 0; this.savePos(); this.checkAch(); } if (me.pos.y < -.9 || (this.ground.water(me.pos.x, me.pos.z) > me.pos.y + .2 && s.on < 4 && me.pos.y < this.ground.terrain(me.pos.x, me.pos.z) + 2)) { if ((this.sink = (this.sink || 0) + dt) > .9) { this.sink = 0; this.hud.toast('车辆落水', '已送回最近的道路', 'wave'); this.resetCar(); } } else this.sink = 0; if (s.R[4] < .25 && s.speed < 1.5) { if ((this.flip = (this.flip || 0) + dt) > 2.5) { this.flip = 0; this.resetCar(); } } else this.flip = 0; }
    // 车流、特效
    const bl = []; for (const c of [...this.cars.values(), ...WR]) if (c.vis) bl.push({ x: c.pos.x, z: c.pos.z, v: c.v.length() }); if (!frozen) this.traffic.update(net.now / 1000 % 864000, dt, cam.position, bl, G.uNight.value); this.effects(dt, [...local, ...WR.filter((c) => !c.asleep)]); if (!frozen) this.destruct.update(dt); this.lamp4(me);
    const sk = this.sky; if (!frozen) this.fx.update(dt, cam, this.rig.vel, sk.w.rain, sk.snowing);
    // 声音
    const mute = !this.started || M.open; const f = cam.getWorldDirection(this._f ||= new THREE.Vector3()); this.audio.listener(cam.position, f); this.audio.update(s, { mute, inside: this.rig.inside, wet: G.uWet.value, rain: sk.snowing ? 0 : sk.w.rain, horn: this.input.hornOn && !mute, scrape: me.scrV || 0 }); this.voices(mute);
    // 上报
    if (this.players.size > 1 && (this.sendT -= dt) <= 0) { this.sendT = Math.max(-.02, this.sendT) + .05; const nt = net.now >>> 0; net.report(local.map((c) => c.state(nt))); }
    const v = me.v.length(), blur = M.open || this.photo || document.hidden ? 0 : smooth(20, 90, v) * .055 + (s.nitroOn ? .03 : 0); this.fade = Math.max(0, (this.fade || 0) - dt * 2.6); w.post.final.uniforms.fade.value = 1 - this.fade; 
    const hero=this.showcar||this.preview||me;
    const shell=hero.model.group, dims=hero.spec||CAR[hero.id];
    const along=(this._along ||= new THREE.Vector3()).set(0,0,1).applyQuaternion(shell.quaternion);
    G.uFocus.value.copy(shell.position);
    G.uFootprint.value.set(along.x,along.z,dims.W*.5,dims.L*.5);
    w.frame(dt, focus, blur); if (this.snap) { this.snap = 0; this.savePhoto(); } this.hud.update(dt);
  }
  collide(dt, local) {
    const D = this.destruct, me = this.me, sims = [...local, ...D.wrecks]; // 遍历中新升级的社会车辆从下一轮开始结算
    for (const c of sims) { if (c.asleep) continue; let f = c.sim.collide(dt, D.env); if (this.traffic.on) f = Math.max(f, this.traffic.hit(c.sim, dt)); const H = c.sim.hits; if (H.length) D.hits(c, H); if (f > 1) this.impact(c, f, H); }
    const far = (a, b) => { const p = a.sim.pos, x = p[0] - (b.sim ? b.sim.pos[0] : b.pos.x), z = p[2] - (b.sim ? b.sim.pos[2] : b.pos.z); return x * x + z * z > 42; }, rem = [...this.cars.values()].filter((c) => c.vis && !c.sim), all = [...local, ...D.wrecks], now = performance.now();
    for (const o of rem) { const q = o.gp ||= [NaN, 0]; if (!(Math.hypot(o.pos.x - q[0], o.pos.z - q[1]) < 12)) o.ghost = now + (Number.isNaN(q[0]) ? 4000 : 3000); q[0] = o.pos.x; q[1] = o.pos.z; } // 刚出现或刚传送来的玩家先不碰撞，分开后恢复
    for (let i = 0; i < all.length; i++) {
      const A = all[i]; for (let j = i + 1; j < all.length; j++) { const o = all[j]; if ((A.asleep && o.asleep) || far(A, o)) continue; const a = A.sim.hits.length, b = o.sim.hits.length, f = CarSim.pair(A.sim, this.bodyOf(A), o.sim, this.bodyOf(o)); if (f <= 0) continue; D.wake(A); D.wake(o); D.hits(A, A.sim.hits.slice(a)); if (A === me) this.impact(me, f, A.sim.hits); else if (o === me) this.impact(me, f, o.sim.hits.slice(b)); }
      if (A.asleep) continue; for (const o of rem) { const fr = far(A, o); if (o.ghost) { if (A === me && fr && now > o.ghost) o.ghost = 0; if (o.ghost) continue; } if (fr) continue; const n = A.sim.hits.length, f = A.sim.hitCar(this.bodyOf(o), 1); if (f > 0) { D.hits(A, A.sim.hits.slice(n)); if (A === me && f > .8) this.impact(me, f, A.sim.hits.slice(n)); } }
    }
    for (const c of all) c.scr = Math.max(c.scr || 0, c.sim.scrape || 0);
  }
  bodyOf(c) { const b = c.body(); if (c.sim) { const s = c.sim, l = Math.hypot(s.R[2], s.R[8]) || 1; b.x = s.pos[0]; b.y = s.pos[1]; b.z = s.pos[2]; b.fx = -s.R[2] / l; b.fz = -s.R[8] / l; b.vx = s.v[0]; b.vz = s.v[2]; } return b; }
  impact(c, f, H) { const now = performance.now(); if (c !== this.me || now - (this.hitT || 0) < 130 || f <= 1.6) return; let h = H[0]; for (const q of H) if (q.f > h.f) h = q; this.hitT = now; this.audio.crash(f, h?.k); this.rig.shake = Math.min(1.8, this.rig.shake + f * .07); this.input.rumble(f / 14, 120 + f * 8); this.skill.crash(f); }
  flags(c, race) { const s = c.sim, i = s.in, n = this.head === 'on' || (this.head === 'auto' && (this.sky.elev < .05 || this.sky.w.gray > .5)); const run = this.started || c !== this.me; c.flags = (n && run ? F.head : 0) | ((i.brk > .08 && s.gear > 0) || (i.hand && s.speed < 1) ? F.brake : 0) | (s.gear < 0 && run ? F.rev : 0) | (s.nitroOn ? F.nitro : 0) | (c === this.me && this.input.hornOn ? F.horn : 0) | (s.slip > .5 ? F.smoke : 0) | (race ? F.race : 0) | (s.on ? F.ground : 0); let r = 0; for (const q of s.wh) if (q.on && q.surf > 0 && q.surf < 6) r += .25; c.rough = r * sat(s.speed / 25); }
  nearCars() { const o = []; if (this.traffic.on) for (const c of this.traffic.near) if (c.o) o.push({ k: 't' + c.id, ...c.o }); for (const c of this.cars.values()) if (c !== this.me && c.vis) { const b = c.body(); b.k = c.key; o.push(b); } return o; }
  effects(dt, local) {
    const X = this.fx, wet = G.uWet.value, snow = this.ground.snow, cp = this.camera.position, V = this._v ||= new THREE.Vector3(); for (const c of local) { if (c.pos.distanceTo(cp) > 260 || c.hidden) continue; const s = c.sim; s.wh.forEach((q, i) => X.wheel(c.key + i, q, s.v[0], s.v[2], dt, wet, snow)); }
    for (const c of this.cars.values()) { if (!c.vis || c.hidden || c.pos.distanceTo(cp) > 160) continue; const nit = c.flags & F.nitro; if (nit) for (const e of c.model.g.ex || []) { V.set(e[0], e[1], e[2] + .06).applyQuaternion(c.q).add(c.model.group.position); const f = c.fwd(this._w ||= new THREE.Vector3()); for (let k = 0; k < 2; k++) { const r = Math.random() * .03; X.add(PT.flame, V.x + c.v.x * dt * k * .5, V.y, V.z + c.v.z * dt * k * .5, c.v.x * 1.05 - f.x * 3, c.v.y, c.v.z * 1.05 - f.z * 3, .03 + r, .07, .03, 1.6, 3.6, 12, .8); } } if (c.kind === 'remote' && c.flags & F.smoke && Math.random() < dt * 40) { const f = c.fwd(this._w ||= new THREE.Vector3()); X.add(PT.smoke, c.pos.x - f.x * 1.3 + (Math.random() - .5) * 1.4, c.pos.y - .3, c.pos.z - f.z * 1.3 + (Math.random() - .5) * 1.4, c.v.x * .25, .8, c.v.z * .25, 1.4, .3, 1.9, .72, .73, .75, .22, .25); } }
  }
  lamp4(c) { const l = this.world.lamp, on = c.flags & F.head && !c.hidden && !this.preview; const gl = c.crush.glass, k = on ? lerp(160, 520, G.uNight.value) * (2 - (gl[4] > 1) - (gl[5] > 1)) / 2 : 0; l.intensity = k; if (!on) return; const V = this._l ||= new THREE.Vector3(); V.set(0, .66, -c.spec.L / 2 - .1).applyQuaternion(c.q).add(c.model.group.position); l.position.copy(V); V.set((c.steer || 0) * 7, -.35, -c.spec.L / 2 - 26).applyQuaternion(c.q).add(c.model.group.position); l.target.position.copy(V); l.target.updateMatrixWorld(); l.updateMatrixWorld(); }
  voices(mute) { const cp = this.camera.position, L = [...this.cars.values()].filter((c) => c !== this.me).map((c) => [c.pos.distanceTo(cp), c]).sort((a, b) => a[0] - b[0]); L.forEach(([d, c], i) => { const on = i < 5 && d < 170 && c.vis && !mute; const e = this.audio.remote(c.key, c.spec, on); e?.set(Math.max(850, c.rpm * c.spec.rl), c.sim ? c.sim.in.thr : c.flags & F.brake ? 0 : .75, .5, c.pos.x, c.pos.z, c.pos.y); }); }
  savePhoto() { CANVAS.toBlob((b) => { if (!b) return; const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = `地平线之路_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 4000); this.audio.ui('good'); }, 'image/png'); }
}
const game = new Game(); window.HW = game; game.boot();
