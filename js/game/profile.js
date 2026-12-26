// 玩家存档：金钱、经验、车辆、改装、发现、成就（浏览器本地保存）
import { CARS, CAR } from '../car/specs.js';
const KEY = 'horizon-way.v1';
export const UPS = { engine: { name: '动力总成', sub: '每级 +9% 功率', c: 5200 }, tyre: { name: '轮胎', sub: '每级 +3.5% 抓地', c: 3600 }, weight: { name: '轻量化', sub: '每级 −3.5% 车重', c: 4400 }, brake: { name: '制动', sub: '每级 +10% 制动力', c: 2400 }, susp: { name: '悬挂', sub: '每级 +7% 刚度', c: 2600 } };
export const ACH = [
  { id: 'first', name: '初出茅庐', sub: '完成第一场赛事', f: (p) => p.st.races >= 1 }, { id: 'win5', name: '常胜车手', sub: '赢得 5 场赛事', f: (p) => p.st.wins >= 5 }, { id: 'win20', name: '赛道王者', sub: '赢得 20 场赛事', f: (p) => p.st.wins >= 20 },
  { id: 'drift', name: '漂移大师', sub: '单次漂移 10,000 分', f: (p) => p.st.drift >= 1e4 }, { id: 'v300', name: '破风者', sub: '时速突破 300 公里', f: (p) => p.st.top >= 300 }, { id: 'v400', name: '超越音障的梦', sub: '时速突破 400 公里', f: (p) => p.st.top >= 400 },
  { id: 'km100', name: '公路旅人', sub: '累计行驶 100 公里', f: (p) => p.st.dist >= 1e5 }, { id: 'km1000', name: '千里之行', sub: '累计行驶 1000 公里', f: (p) => p.st.dist >= 1e6 }, { id: 'lm', name: '风景收藏家', sub: '发现全部地标', f: (p, n) => Object.keys(p.lm).length >= n.lm }, { id: 'ch10', name: '寻宝人', sub: '找到 10 个宝箱', f: (p) => Object.keys(p.ch).length >= 10 }, { id: 'chall', name: '宝藏猎人', sub: '找到全部宝箱', f: (p, n) => Object.keys(p.ch).length >= n.ch },
  { id: 'barn', name: '车库考古学', sub: '找到全部稀有车辆', f: (p, n) => Object.keys(p.bn).length >= n.bn }, { id: 'mp', name: '并肩驰骋', sub: '与好友完成一场联机赛事', f: (p) => p.st.mp >= 1 }, { id: 'car5', name: '车库新贵', sub: '拥有 5 辆车', f: (p) => Object.keys(p.cars).length >= 5 }, { id: 'carall', name: '传奇藏家', sub: '拥有全部车辆', f: (p) => Object.keys(p.cars).length >= CARS.length },
];
const TITLES = [[1, '新人车手'], [5, '公路骑士'], [10, '山道行者'], [16, '赛道猎人'], [24, '地平线精英'], [34, '极速宗师'], [50, '地平线传奇']];
const fresh = () => ({ name: '车手' + (100 + Math.random() * 900 | 0), cr: 20000, xp: 0, cur: 'gti', cars: { gti: { cfg: {}, up: {} } }, lm: {}, ch: {}, bn: {}, tr: {}, best: {}, ach: {}, st: { dist: 0, top: 0, drift: 0, races: 0, wins: 0, mp: 0 }, set: { q: 'high', master: .8, sfx: .8, music: .3, hint: 1, line: 1, traffic: 1, dmg: 2, abs: 1, tcs: 1, stab: .55, auto: 1, cam: 0 }, plate: '地平·HW' + (10 + Math.random() * 90 | 0) });
export class Profile {
  constructor() { let d = null; try { d = JSON.parse(localStorage.getItem(KEY)); } catch { /* 隐私模式 */ } const f = fresh(); this.d = d && d.cars ? { ...f, ...d, st: { ...f.st, ...d.st }, set: { ...f.set, ...d.set } } : f; for (const id of Object.keys(this.d.cars)) if (!CAR[id]) delete this.d.cars[id]; if (!this.d.cars[this.d.cur]) { this.d.cars.gti ||= { cfg: {}, up: {} }; this.d.cur = 'gti'; } this.isNew = !d; }
  save() { clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 400); } flush() { try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { /* 存储不可用 */ } }
  get level() { return 1 + Math.floor(Math.sqrt(this.d.xp / 900)); } get lvlProg() { const l = this.level - 1, a = 900 * l * l, b = 900 * (l + 1) * (l + 1); return (this.d.xp - a) / (b - a); } get title() { let t = TITLES[0][1]; for (const [l, n] of TITLES) if (this.level >= l) t = n; return t; }
  own(id) { return this.d.cars[id]; } get car() { return this.d.cars[this.d.cur]; } spec() { return CAR[this.d.cur]; }
  netCar(id = this.d.cur) { const c = this.d.cars[id]?.cfg || {}, s = CAR[id]; return { id, c: c.c ?? s.col, c2: c.c2 ?? 0x101215, f: c.f ?? 0, rim: c.rim ?? 0, livery: c.livery ?? 0, plate: this.d.plate }; }
  add(cr, xp) { const l = this.level; this.d.cr += Math.round(cr); this.d.xp += Math.round(xp); this.save(); return this.level > l; }
  checkAch(n) { const o = []; for (const a of ACH) if (!this.d.ach[a.id] && a.f(this.d, n)) { this.d.ach[a.id] = 1; o.push(a); } if (o.length) this.save(); return o; }
  upCost(k, id = this.d.cur) { const l = this.d.cars[id]?.up[k] || 0; return l >= 3 ? 0 : Math.round(UPS[k].c * (l + 1) * (1 + CAR[id].price / 120000) / 100) * 100; }
}
