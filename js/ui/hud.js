// 驾驶 HUD：转速表、小地图、赛事面板、排行、技巧连击、通知、聊天
import { ic, stars } from './icons.js'; import { fmt, DRIFT_BASE, driftGoal } from '../game/race.js'; import { clamp, sat } from '../core/noise.js'; import { WEATHER, SEASON } from '../world/sky.js'; import { CATS } from '../world/layout.js'; import { MODES } from '../game/router.js'; import { DamagePanel } from './damage-panel.js';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); export { esc };
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; }; export { h };
const ARC = (r, a0, a1) => { const p = (a) => [100 + Math.cos(a) * r, 100 + Math.sin(a) * r].map((v) => v.toFixed(2)); return `M${p(a0)}A${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}`; }, A0 = Math.PI * .78, A1 = Math.PI * 2;
export class Hud {
  constructor(game, root) {
    this.g = game; this.el = h(`<div id="hud"><div class="h-top"><div class="chip env"></div><div class="chip prof"></div></div>
<div class="h-map"><canvas width="512" height="512"></canvas><div class="distance"></div><div class="road"></div></div>
<div class="h-dash"><svg viewBox="0 0 200 200" aria-hidden="true">
    <path class="bg" d="${ARC(94, A0, A1)}"/>
    <path class="rv" d="${ARC(94, A0, A1)}" pathLength="100"/>
    <path class="red" d="${ARC(94, A0 + (A1 - A0) * .90, A1)}"/>
    <g class="tk"></g>
    <text class="rpm" x="100" y="52">RPM × 1000</text>
    <circle cx="100" cy="100" r="20.5"/>
    <path class="needle" d="M121 98.3L196 99.4V100.6L121 101.7Z"/>
    <path class="nb" d="M72 188H146"/>
    <path class="nv" d="M72 188H146" pathLength="100"/>
    <path class="bolt" d="M65 182L59 189H62L61 194L67 187H64Z"/>
  </svg><div class="gear">N</div><div class="spd">0</div><div class="u">KM/H</div><div class="as"><i>ABS</i><i>TCS</i><i>ESP</i></div></div>
<div class="h-race"></div><div class="h-board"></div><div class="h-skill"></div><div class="h-note"></div><div class="h-mid"></div><div class="h-warn"></div><div class="h-mark"></div><div class="h-hint"></div><div class="h-chat"><div class="log"></div><input maxlength="80" placeholder="按 Enter 发送，Esc 取消"></div><div class="h-tags"></div><div class="h-stat"></div></div>`); root.append(this.el); const q = (s) => this.el.querySelector(s); this.q = { env: q('.env'), prof: q('.prof'), map: q('canvas'), road: q('.road'), rv: q('.rv'), nv: q('.nv'), gear: q('.gear'), spd: q('.spd'), as: [...this.el.querySelectorAll('.as i')], race: q('.h-race'), board: q('.h-board'), skill: q('.h-skill'), note: q('.h-note'), mid: q('.h-mid'), warn: q('.h-warn'), mark: q('.h-mark'), hint: q('.h-hint'), chat: q('.h-chat'), log: q('.log'), inp: q('.h-chat input'), tags: q('.h-tags'), stat: q('.h-stat'), dash: q('.h-dash') }; 
    this.q.ticks = q('.tk');
    this.q.needle = q('.needle');
    this.q.distance = q('.distance');
    this.dmg = new DamagePanel(game, this.el); this.tagEl = new Map(); this.c = {}; this.nq = []; this.hint();
    this.q.inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { const v = this.q.inp.value.trim(); if (v) game.net.send({ t: 'chat', m: v }); this.chatOpen(false); } else if (e.key === 'Escape') this.chatOpen(false); }); this.q.mark.addEventListener('click', () => game.action('accept'));
  }
  set(k, v) { if (this.c[k] !== v) { this.c[k] = v; return true; } return false; } txt(k, v) { if (this.set(k, v)) this.q[k].textContent = v; } html(k, v) { if (this.set(k, v)) this.q[k].innerHTML = v; }

  // Calibrate the sweep to the current engine, including the 18,000 rpm EV.
  dial(limit) {
    const step = limit > 11000 ? 2000 : 1000;
    let ticks = '';
    for (let rpm = 0; rpm <= limit; rpm += step / 5) {
      const major = rpm % step === 0, a = A0 + (A1 - A0) * rpm / limit;
      const x = Math.cos(a), y = Math.sin(a), r = major ? 86 : 90;
      ticks += '<line class="' + (major ? 'major' : 'minor') +
        '" x1="' + (100 + x * 94) + '" y1="' + (100 + y * 94) +
        '" x2="' + (100 + x * r) + '" y2="' + (100 + y * r) + '"/>';
      if (major) ticks += '<text x="' + (100 + x * 78) + '" y="' + (100 + y * 78) +
        '" fill="' + (rpm >= .9 * limit ? '#ff5264' : '#fff') + '">' + rpm / 1000 + '</text>';
    }
    this.q.ticks.innerHTML = ticks;
  }
  guide(g) {
    const r = g.race, gps = g.gps, t = gps?.track, p = g.me.pos;
    let meters, icon;
    if (r && r.cp < r.K && r.state !== 'done') {
      meters = r.cpDist(r.cp) - g.me.prog;
      icon = 'flag';
    } else if (!r && gps) {
      const direct = Math.hypot(gps.x - p.x, gps.z - p.z);
      meters = t ? Math.max(t.len - gps.i * t.ds, direct) : direct;
      icon = 'pin';
    }
    if (!Number.isFinite(meters)) return this.html('distance', '');
    const label = meters >= 1000 ? (meters / 1000).toFixed(1) + ' km' : Math.max(0, Math.round(meters)) + ' m';
    this.html('distance', ic(icon, 17, icon) + label);
  }
  hint() { const on = this.g.pf.d.set.hint; this.q.hint.innerHTML = on ? '<b>快捷提示</b>' + [['W', '加速'], ['S', '刹车'], ['空格', '漂移'], ['Shift', '氮气'], ['C', '切换视角'], ['R', '复位'], ['F', '维修'], ['M', '地图']].map(([k, n]) => `<span><kbd>${k}</kbd>${n}</span>`).join('') : ''; }
  show(v) { this.el.classList.toggle('off', !v); }
  update(dt) {
    const g = this.g, me = g.me, s = me.sim, kmh = Math.round(me.v.length() * 3.6), k = sat(s.rpm / s.s.rl); 
    if (this.set('limit', s.s.rl)) this.dial(s.s.rl);
    if (this.set('spd', kmh)) {
      const zeros = kmh < 10 ? '00' : kmh < 100 ? '0' : '';
      this.q.spd.innerHTML = '<span>' + zeros + '</span>' + kmh;
    }
    if (this.set('moving', kmh > 25)) this.q.hint.classList.toggle('moving', kmh > 25);
    const angle = ((A0 + k * (A1 - A0)) * 180 / Math.PI).toFixed(2);
    if (this.set('angle', angle)) this.q.needle.setAttribute('transform', 'rotate(' + angle + ' 100 100)');
     this.txt('gear', s.gear < 0 ? 'R' : kmh < 1 && s.in.thr < .05 ? 'N' : s.ev ? 'D' : String(s.gear)); this.q.rv.style.strokeDashoffset = 100 - k * 100; if (this.set('hot', k > .9)) this.q.dash.classList.toggle('hot', k > .9); this.q.nv.style.strokeDashoffset = 100 - s.nitro * 100; if (this.set('nit', !!s.nitroOn)) this.q.dash.classList.toggle('nit', !!s.nitroOn); const as = `${s.absOn && kmh > 8 ? 1 : 0}${s.tcsOn ? 1 : 0}${Math.abs(s.vs) > 3 && s.assist.stab ? 1 : 0}`; if (this.set('as', as)) this.q.as.forEach((e, i) => { e.className = as[i] === '1' ? 'on' : ''; });
    if ((this.mt = (this.mt || 0) - dt) < 0) { this.mt = 1 / 30; g.map.mini(this.q.map, 1 / 30); } if ((this.st = (this.st || 0) - dt) < 0) { this.st = .2; this.guide(g); this.dmg.draw(); const y = g.sky, h0 = y.tod | 0, m = (y.tod % 1) * 60 | 0; this.html('env', `${ic({ clear: 'sun', cloudy: 'cloud', rain: y.snowing ? 'snow' : 'rain', storm: y.snowing ? 'snow' : 'storm', fog: 'fog' }[y.wname] || 'sun', 17)}<b>${String(h0).padStart(2, '0')}:${String(m).padStart(2, '0')}</b><span>${y.snowing && (y.wname === 'rain' || y.wname === 'storm') ? '降雪' : WEATHER[y.wname]?.name}</span><em>${SEASON[y.season]?.name}</em>`); const p = g.pf; this.html('prof', `<b>${esc(p.d.name)}</b><span class="lv">Lv.${p.level}</span><i class="bar"><u style="width:${(p.lvlProg * 100).toFixed(0)}%"></u></i><span class="cr">${ic('coin', 15)}${p.d.cr.toLocaleString()}</span>`); const o = g.ground.road(me.pos.x, me.pos.z, me.pos.y + 1, this._r ||= {}); this.html('road', o.road && o.d < 8 ? `<i style="background:${o.road.grid ? '#c9d4de' : CATS[o.road.cat]?.color}"></i>${esc(o.road.name)}` : '<i></i>野外'); const N = g.net; if (g.players.size > 1 || g.room) this.html('stat', g.room ? `${ic('users', 13)} ${g.players.size}/8 · 房间 ${g.room.code} · ${N.ready ? N.ws.hosting ? ({ on: '你是房主', reg: '正在登记房间…', off: '未登记，好友暂时无法加入' })[N.ws.link] : Math.round(N.rtt) + ' ms' : '重连中…'}` : ''); }
    this.skill(); this.tags(); if (this.wT > 0 && (this.wT -= dt) <= 0) { this.q.warn.classList.remove('on'); this.c.warn = null; }
  }
  skill() { const k = this.g.skill, e = this.q.skill; if (k.pts > 40) { this.html('skill', `<b>${Math.round(k.pts * k.mult).toLocaleString()}</b><span>${k.name}</span><em>×${k.mult.toFixed(1)}</em><i style="width:${sat(k.t / 1.6) * 100}%"></i>`); e.classList.add('on'); } else e.classList.remove('on'); }
  tags() { const g = this.g, c = g.camera, seen = new Set(), w = innerWidth, H = innerHeight, v = this._v ||= c.position.clone(); if (!g.photo && !g.menu.open) for (const q of g.cars.values()) { if (q === g.me || !q.vis || !q.name) continue; v.copy(q.pos); v.y += q.spec.H + .35; const d = v.distanceTo(c.position); if (d > (q.slot ? 160 : 1200)) continue; v.project(c); if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) continue; seen.add(q.key); let e = this.tagEl.get(q.key); if (!e) { e = h('<div class="tag"></div>'); this.q.tags.append(e); this.tagEl.set(q.key, e); } const tx = `${esc(q.name)}<small>${d > 100 ? Math.round(d) + ' m' : q.slot ? '' : 'Lv.' + (q.lvl || 1)}</small>`; if (e._t !== tx) { e._t = tx; e.innerHTML = tx; e.className = 'tag' + (q.slot ? ' bot' : ''); } e.style.transform = `translate(-50%,-100%) translate(${(v.x * .5 + .5) * w}px,${(-v.y * .5 + .5) * H}px)`; e.style.opacity = d > 900 ? .4 : 1; } for (const [k, e] of this.tagEl) if (!seen.has(k)) { e.remove(); this.tagEl.delete(k); } }
  toast(t, sub, icon = 'pin', big) { this.nq.push([t, sub, icon, big]); if (this.nq.length > 5) this.nq.splice(0, 1); this.pump(); }
  pump() { if (this.busy || !this.nq.length) return; this.busy = 1; const [t, s, i, big] = this.nq.shift(), e = h(`<div class="note ${big ? 'big' : ''}"><span class="ni">${ic(i, 24)}</span><div><b>${esc(t)}</b><span>${esc(s || '')}</span></div></div>`); this.q.note.append(e); setTimeout(() => e.classList.add('out'), big ? 3800 : 2500); setTimeout(() => { e.remove(); this.busy = 0; this.pump(); }, big ? 4150 : 2850); }
  warn(t) { this.wT = .5; if (this.set('warn', t)) { this.q.warn.textContent = t; this.q.warn.classList.add('on'); } }
  count(v) { const e = h(`<div class="cnt ${v === 'GO!' ? 'go' : ''}">${v}</div>`); this.q.mid.append(e); setTimeout(() => e.remove(), 950); }
  split(el, d) { const e = h(`<div class="split"><b>${fmt(el)}</b>${d == null ? '' : `<span class="${d < 0 ? 'g' : 'r'}">${d < 0 ? '−' : '+'}${(Math.abs(d) / 1000).toFixed(2)}</span>`}</div>`); this.q.mid.append(e); setTimeout(() => e.remove(), 1700); }
  trap(v, st, t, old) { this.g.audio.ui(st ? 'good' : 'click'); const e = h(`<div class="split trap"><small>测速 · ${esc(t.name)}</small><b>${v.toFixed(1)}<i>km/h</i></b><span class="sr">${stars(st)}</span>${v > old && old ? '<em>新纪录</em>' : ''}</div>`); this.q.mid.append(e); setTimeout(() => e.remove(), 2600); }
  zone(v, st, t, old) { this.g.audio.ui(st ? 'good' : 'click'); const e = h(`<div class="split trap"><small>漂移区 · ${esc(t.name)}</small><b>${v.toLocaleString()}<i>分</i></b><span class="sr">${stars(st)}</span>${v > old && old ? '<em>新纪录</em>' : ''}</div>`); this.q.mid.append(e); setTimeout(() => e.remove(), 2800); }
  mark(m) { if (!this.set('mark', m)) return; this.q.mark.classList.toggle('on', !!m); if (m) this.q.mark.innerHTML = `<i style="background:${CATS[m.cat].color}"></i><div><b>${esc(m.ev[0].name)}</b><span>${m.ev.length} 项赛事 · ${[...new Set(m.ev.map((e) => MODES[e.mode].name))].join(' / ')}</span></div><kbd>Enter</kbd>`; }
  race(r, L, el) {
    const g = this.g, i = L.findIndex((q) => q.me), pos = i + 1, md = MODES[r.mode].name, pr = clamp(g.me.prog / r.D, 0, 1), lap = clamp(1 + Math.floor(Math.max(0, g.me.prog + (r.e.closed ? 0 : 0)) / (r.t.closed ? r.t.len : 1e9)), 1, r.laps); let big = '', sm = ''; if (r.mode === 'race') { big = `<b class="pos">${pos}<sup>/${L.length}</sup></b>`; } else if (r.mode === 'drift') { const G2 = driftGoal(r.e), st = G2.filter((v) => r.score >= v).length; big = `<b class="pos sc">${Math.round(r.score).toLocaleString()}</b>`; sm = `<span>${st < 3 ? '下一目标 ' + G2[st].toLocaleString() : '全部达成'} ${stars(st)}</span>`; } else if (r.mode === 'chase') { big = `<b class="pos sc">${r.gap == null ? '--' : Math.max(0, r.gap - 4 | 0)}<sup>m</sup></b>`; sm = `<span class="hold"><u style="width:${sat(r.hold / 2.5) * 100}%"></u>贴近目标并保持 2.5 秒</span>`; } else big = `<b class="pos sc">${stars(r.medal(1, Math.max(el, 0)))}</b>`;
    const t = r.state === 'done' ? (r.mode === 'drift' ? el : r.time) : Math.max(0, el); const left = r.mode === 'drift' ? Math.max(0, r.cap * 1000 - Math.max(0, el)) : null; this.html('race', `<div class="rn">${esc(r.e.name)}<em>${md}</em></div><div class="rb">${big}<div class="ri"><span>圈数 <b>${lap}/${r.laps}</b></span><span>检查点 <b>${Math.min(r.cp, r.K)}/${r.K}</b></span></div></div><div class="rt">${left != null && r.state !== 'done' ? '剩余 ' + fmt(left) : fmt(t)}</div>${sm}${r.best && r.mode !== 'drift' ? `<div class="rp">个人最佳 ${fmt(r.best.t)}</div>` : r.mode === 'time' ? `<div class="rp">参考时间 ${fmt(r.par)}</div>` : ''}<div class="pb"><i style="width:${pr * 100}%"></i></div>`);
    if ((this.bt = (this.bt || 0) + 1) % 6 === 0 || r.state !== 'run') { const lead = L[0]; this.html('board', L.length < 2 ? '' : L.map((q, k) => `<div class="${q.me ? 'me' : q.bot ? '' : 'pl'}"><i>${k + 1}</i><span>${esc(q.name)}</span><em>${q.time != null ? fmt(q.time) : q === lead ? '领先' : r.mode === 'chase' ? '' : '+' + Math.max(0, lead.prog - q.prog).toFixed(0) + 'm'}</em></div>`).join('')); } }
  flash(t) { this.fl?.remove(); const e = this.fl = h(`<div class="flash">${esc(t)}</div>`); this.q.mid.append(e); setTimeout(() => e.remove(), 1300); }
  raceOff() { this.html('race', ''); this.html('board', ''); }
  finish(r, t) { const e = h(`<div class="cnt fin">${t == null ? '挑战失败' : r.mode === 'chase' ? '成功追上！' : '完成！'}</div>`); this.q.mid.append(e); setTimeout(() => e.remove(), 2600); }
  chatOpen(v) { this.chatting = v; this.q.chat.classList.toggle('open', v); if (v) { this.q.inp.value = ''; this.q.inp.focus(); } else this.q.inp.blur(); }
  chat(n, m, sys) { const e = h(`<div class="${sys ? 'sys' : ''}">${n ? `<b>${esc(n)}</b> ` : ''}${esc(m)}</div>`); this.q.log.append(e); while (this.q.log.children.length > 8) this.q.log.firstChild.remove(); setTimeout(() => e.classList.add('old'), 9000); }
}
