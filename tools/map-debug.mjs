// 开发工具：在 Node 中生成世界并输出俯视图 PNG + 路网诊断
import { generateWorld } from '../public/js/world/gen.js';
import { HALF, SIZE, CATS, ROAD_TYPES } from '../public/js/world/layout.js';
import zlib from 'node:zlib'; import fs from 'node:fs';
export function png(w, h, rgba) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(8); o.writeUInt32BE(d.length); const e = Buffer.alloc(4); e.writeUInt32BE(crc(b)); return Buffer.concat([o.subarray(0, 4), b, e]); };
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
}
const w = generateWorld((p, t) => process.stdout.write(`\r${(p * 100) | 0}% ${t}        `));
console.log(`\n生成 ${w.ms}ms 道路${w.roads.length} 路口${w.nodes.length} 街区${w.blocks.length} 建筑${w.buildings.length} 树${w.treeCount}`);
const N = w.map.n, px = w.map.px;
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const dot = (x, z, r, c) => { const u = (x + HALF) / SIZE * N, v = (z + HALF) / SIZE * N; for (let j = Math.floor(v - r); j <= v + r; j++) for (let i = Math.floor(u - r); i <= u + r; i++) if (i >= 0 && j >= 0 && i < N && j < N) { const q = (j * N + i) * 4; px[q] = c[0]; px[q + 1] = c[1]; px[q + 2] = c[2]; } };
for (const b of w.buildings) dot(b.x, b.z, .6, [235, 235, 240]);
for (const r of w.roads) { const c = r.grid ? [70, 72, 78] : hex(CATS[r.cat].color); for (let i = 0; i < r.p.length / 3; i++) dot(r.p[i * 3], r.p[i * 3 + 2], r.grid ? .4 : r.type === 'highway' ? 1.4 : .9, r.bridge[i] ? [255, 255, 255] : c); }
fs.mkdirSync(new URL('../.tmp/', import.meta.url), { recursive: true });
fs.writeFileSync(new URL('../.tmp/map.png', import.meta.url), png(N, N, px));
const cnt={};for(const b of w.buildings)cnt[b.style]=(cnt[b.style]||0)+1;console.log('style',cnt,'每街区',w.buildings.filter(b=>b.style!=4).length/w.blocks.length,'最高',Math.max(...w.buildings.map(b=>b.h)));
let total = 0;
for (const r of w.roads) if (!r.grid) { const n = r.p.length / 3; let mg = 0, br = 0, minR = 1e9; for (let i = 1; i < n; i++) mg = Math.max(mg, Math.abs(r.p[i * 3 + 1] - r.p[i * 3 - 2]) / r.ds); for (let i = 0; i < n; i++) br += r.bridge[i]; for (let i = 3; i < n - 3; i++) { const g = (k) => [r.p[k * 3], r.p[k * 3 + 2]], a = g(i - 3), b = g(i), c = g(i + 3); const A = Math.hypot(b[0] - a[0], b[1] - a[1]), B = Math.hypot(c[0] - b[0], c[1] - b[1]), C = Math.hypot(c[0] - a[0], c[1] - a[1]), ar = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; if (ar > 1e-4) minR = Math.min(minR, A * B * C / (4 * ar)); } total += n * r.ds; console.log(r.id.padEnd(9), r.type.padEnd(9), `${(n * r.ds / 1000).toFixed(2)}km`, `最大坡度${(mg * 100).toFixed(1)}%`, `最小半径${minR.toFixed(0)}m`, `桥${(br * r.ds).toFixed(0)}m`, `高程${Math.min(...[...r.p].filter((_, i) => i % 3 === 1)).toFixed(0)}~${Math.max(...[...r.p].filter((_, i) => i % 3 === 1)).toFixed(0)}`); }
console.log('主干路总长', (total / 1000).toFixed(1), 'km');
let bad = 0; for (const n of w.nodes) { const a = w.roads[n.a], b = w.roads[n.b], d = Math.abs(a.p[n.ia * 3 + 1] - b.p[n.ib * 3 + 1]); if (d > .06) { bad++; if (bad < 12) console.log('路口高差', a.id, b.id, d.toFixed(2)); } } console.log('路口高差超标', bad);
