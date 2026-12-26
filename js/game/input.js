// 键盘 + 手柄输入
import { clamp } from '../core/noise.js';
export const KEYS = { KeyW: 'thr', ArrowUp: 'thr', KeyS: 'brk', ArrowDown: 'brk', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'hand', ShiftLeft: 'nitro', ShiftRight: 'nitro', KeyN: 'nitro' };
export const ACTIONS = { KeyC: 'camera', KeyR: 'reset', KeyF: 'fix', KeyM: 'map', Escape: 'menu', KeyH: 'horn', KeyL: 'lights', KeyP: 'photo', KeyT: 'chat', Enter: 'accept', KeyE: 'up', KeyQ: 'down', KeyX: 'accept2', KeyB: 'look', Tab: 'players' };
export class Input {
  constructor() {
    this.k = {}; this.steer = 0; this.thr = 0; this.brk = 0; this.cb = null; this.enabled = true; this.pad = null; this.padPrev = []; this.look = [0, 0]; this.hornOn = false; this.back = false;
    addEventListener('keydown', (e) => { if (e.target.matches?.('input,textarea')) return; const a = ACTIONS[e.code]; if (KEYS[e.code] || a || e.code === 'Tab') { if (!e.ctrlKey && !e.metaKey) e.preventDefault(); } if (KEYS[e.code]) this.k[KEYS[e.code]] = 1; /* 开关菜单会清空按键，一直按着时靠重复事件恢复 */ if (e.repeat) return; if (a === 'horn') this.hornOn = true; if (a === 'look') this.back = true; if (a) this.cb?.(a, e); });
    addEventListener('keyup', (e) => { if (KEYS[e.code]) this.k[KEYS[e.code]] = 0; if (e.code === 'KeyH') this.hornOn = false; if (e.code === 'KeyB') this.back = false; if (e.code === 'Tab') this.cb?.('playersUp', e); }); addEventListener('blur', () => { this.k = {}; this.hornOn = false; this.back = false; });
  }
  poll() { const g = (navigator.getGamepads?.() || []); this.pad = null; for (const p of g) if (p && p.connected && p.mapping === 'standard') { this.pad = p; break; } if (!this.pad) return; const b = this.pad.buttons.map((x) => x.pressed), pr = this.padPrev; const tap = (i, a) => { if (b[i] && !pr[i]) this.cb?.(a, { pad: 1, preventDefault() {} }); }; tap(3, 'camera'); tap(8, 'map'); tap(9, 'menu'); tap(12, 'lights'); tap(2, 'accept'); tap(5, 'up'); tap(4, 'down'); tap(13, 'reset'); tap(14, 'fix'); this.padPrev = b; }
  // 写入车辆控制；返回手柄/键盘最终值
  drive(sim, dt, on = true) {
    this.poll(); const k = on && this.enabled ? this.k : {}, p = on && this.enabled ? this.pad : null; const vf = sim.vf, av = Math.abs(vf); let thr = k.thr ? 1 : 0, brk = k.brk ? 1 : 0, hand = k.hand ? 1 : 0, nitro = k.nitro ? 1 : 0; const t = (k.right ? 1 : 0) - (k.left ? 1 : 0); let analog = false;
    if (p) { const ax = p.axes[0], d = Math.abs(ax) < .09 ? 0 : (Math.abs(ax) - .09) / .91 * Math.sign(ax); if (d || !t) { if (Math.abs(d) > .001) { this.steer = Math.sign(d) * Math.pow(Math.abs(d), 1.35); analog = true; } } thr = Math.max(thr, p.buttons[7]?.value || 0); brk = Math.max(brk, p.buttons[6]?.value || 0); if (p.buttons[0]?.pressed) hand = 1; if (p.buttons[1]?.pressed) nitro = 1; this.look = [Math.abs(p.axes[2]) > .15 ? p.axes[2] : 0, Math.abs(p.axes[3]) > .15 ? p.axes[3] : 0]; }
    if (!analog) { const up = 3.6 - Math.min(2.0, av * .028), rate = t === 0 ? 5.5 : Math.sign(t) !== Math.sign(this.steer) && this.steer !== 0 ? 8 : up; this.steer += clamp(t - this.steer, -rate * dt, rate * dt); }
    this.thr += clamp(thr - this.thr, -9 * dt, 6 * dt); this.brk += clamp(brk - this.brk, -12 * dt, 7 * dt); const I = sim.in; I.fast = analog ? 1 : 0; I.steer = this.steer; I.hand = hand; I.nitro = nitro;
    if (brk > .1 && vf < .8 && !thr) sim.wantRev = true; else if (thr > .05 && sim.wantRev && vf > -1.5) sim.wantRev = false; if (sim.wantRev) { if (thr > .05) { I.thr = 0; I.brk = this.thr; } else { I.thr = this.brk * .8; I.brk = 0; } } else { I.thr = this.thr; I.brk = this.brk; } if (!on) { I.thr = 0; I.brk = 1; I.steer = 0; I.nitro = 0; sim.wantRev = false; }
  }
  rumble(s, l = 80) { const a = this.pad?.vibrationActuator; a?.playEffect?.('dual-rumble', { duration: l, strongMagnitude: clamp(s, 0, 1), weakMagnitude: clamp(s * .7, 0, 1) }).catch(() => {}); }
}
