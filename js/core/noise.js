// 纯 JS 噪声与数学工具（主线程 / Worker / Node 通用，不依赖 three）
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const hypot = (x, y) => Math.sqrt(x * x + y * y);

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash2(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const PERM = new Uint8Array(512);
const GX = new Float32Array(256), GY = new Float32Array(256);
{
  const r = rng(20261);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
  for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2; GX[i] = Math.cos(a); GY[i] = Math.sin(a); }
}
// 梯度噪声，约 [-1,1]
export function noise(x, y) {
  const fx = Math.floor(x), fy = Math.floor(y);
  const X = fx & 255, Y = fy & 255;
  const dx = x - fx, dy = y - fy;
  const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10), v = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
  const a = PERM[X] + Y, b = PERM[X + 1] + Y;
  const g00 = PERM[a], g10 = PERM[b], g01 = PERM[a + 1], g11 = PERM[b + 1];
  const n00 = GX[g00] * dx + GY[g00] * dy;
  const n10 = GX[g10] * (dx - 1) + GY[g10] * dy;
  const n01 = GX[g01] * dx + GY[g01] * (dy - 1);
  const n11 = GX[g11] * (dx - 1) + GY[g11] * (dy - 1);
  const x0 = n00 + (n10 - n00) * u, x1 = n01 + (n11 - n01) * u;
  return (x0 + (x1 - x0) * v) * 1.5;
}
export function fbm(x, y, oct) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x, y); n += a; a *= 0.5; const t = x * 1.6 - y * 1.2; y = x * 1.2 + y * 1.6; x = t; }
  return s / n;
}
export function ridged(x, y, oct) { // [0,1]，山脊
  let s = 0, a = 0.5, n = 0, w = 1;
  for (let i = 0; i < oct; i++) {
    let v = 1 - Math.abs(noise(x, y)); v *= v; v *= w; w = sat(v * 1.6);
    s += a * v; n += a; a *= 0.5;
    const t = x * 1.6 - y * 1.2 + 7.3; y = x * 1.2 + y * 1.6 + 3.1; x = t;
  }
  return s / n;
}

// 点到多边形有符号距离（内部为正）
export function polyDist(poly, x, z) {
  let best = 1e18, inside = false, bi = 0, bt = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const ax = poly[j][0], az = poly[j][1], bx = poly[i][0], bz = poly[i][1];
    const ex = bx - ax, ez = bz - az, wx = x - ax, wz = z - az;
    const t = sat((wx * ex + wz * ez) / (ex * ex + ez * ez + 1e-9));
    const qx = wx - ex * t, qz = wz - ez * t, d = qx * qx + qz * qz;
    if (d < best) { best = d; bi = j; bt = t; }
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  polyDist.i = bi; polyDist.t = bt;
  const r = Math.sqrt(best);
  return inside ? r : -r;
}
