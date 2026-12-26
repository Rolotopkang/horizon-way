// 车损面板：俯视车身图，按部位着色；停稳后提示维修
const col = (v) => (v < .03 ? '#ffffff30' : `hsl(${Math.round(52 * (1 - Math.min(1, v)))} 96% ${58 - 6 * v}%)`);
export class DamagePanel {
  constructor(game, root) {
    this.g = game; const e = this.el = document.createElement('div'); e.className = 'h-dmg'; e.setAttribute('role', 'status');
    e.innerHTML = '<svg viewBox="0 0 60 112" aria-hidden="true"><path data-k="f" d="M13 22Q14 6 30 5Q46 6 47 22L42 26Q30 21 18 26Z"/><path data-k="b" d="M13 92Q14 106 30 107Q46 106 47 92L42 88Q30 91 18 88Z"/><path data-k="l" d="M12 25L17 29V85L12 89Z"/><path data-k="r" d="M48 25L43 29V85L48 89Z"/><path data-k="t" d="M20 44Q30 39 40 44V76Q30 80 20 76Z"/><rect data-k="e" x="24" y="27" width="12" height="9" rx="2"/><rect data-w="0" x="5" y="17" width="5" height="15" rx="2"/><rect data-w="1" x="50" y="17" width="5" height="15" rx="2"/><rect data-w="2" x="5" y="80" width="5" height="15" rx="2"/><rect data-w="3" x="50" y="80" width="5" height="15" rx="2"/></svg><div><b></b><span></span><i><u></u></i></div>';
    root.append(e); this.z = {}; e.querySelectorAll('[data-k]').forEach((q) => { this.z[q.dataset.k] = q; }); this.w = [...e.querySelectorAll('[data-w]')]; this.b = e.querySelector('b'); this.s = e.querySelector('span'); this.u = e.querySelector('u'); this.key = '';
  }
  draw() {
    const g = this.g, s = g.me.sim, c = s.crush, k = s.dm ? c.total() : 0, on = k > .012; if (on !== this.on) { this.on = on; this.el.classList.toggle('on', on); } if (!on) return; const fix = g.fix, stop = s.speed < 1.5, cost = g.repairCost(), key = [c.ver, stop, cost, fix ? fix.t.toFixed(1) : ''].join(); if (key === this.key) return; this.key = key;
    const z = c.zones(); for (const q of ['f', 'b', 'l', 'r', 't']) this.z[q].style.fill = col(z[q]); this.z.e.style.fill = col(z.eng); this.z.e.setAttribute('y', c.mid ? 77 : 27); this.w.forEach((q, i) => { q.style.fill = z.off[i] ? 'none' : z.flat[i] ? '#ff3348' : col(z.wd[i]); q.style.stroke = z.off[i] ? '#ff3348' : 'none'; });
    this.b.textContent = `损伤 ${Math.max(1, Math.round(k * 100))}%`; this.s.textContent = fix ? '维修中…' : stop ? `按 F 维修${cost ? ' · ' + cost.toLocaleString() + ' 金币' : ''}` : z.off.some((v) => v) ? '车轮脱落' : z.flat.some((v) => v) ? '轮胎漏气' : z.eng > .35 ? '动力受损' : '停车后可维修'; this.u.style.width = fix ? Math.min(100, fix.t / fix.d * 100) + '%' : '0';
  }
}
