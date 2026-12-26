// 程序化纹理：全部运行时生成，无外部素材
import * as THREE from 'three';
import { rng, clamp, lerp, sat, smooth } from './noise.js';

function perlin(seed, period) { // 可平铺梯度噪声
  const r = rng(seed), G = new Float32Array(period * period * 2);
  for (let i = 0; i < period * period; i++) { const a = r() * Math.PI * 2; G[i * 2] = Math.cos(a); G[i * 2 + 1] = Math.sin(a); }
  return (x, y) => {
    const fx = Math.floor(x), fy = Math.floor(y), dx = x - fx, dy = y - fy;
    const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10), v = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
    const w = (i, j, a, b) => { const k = ((((fy + j) % period) + period) % period * period + (((fx + i) % period) + period) % period) * 2; return G[k] * a + G[k + 1] * b; };
    return lerp(lerp(w(0, 0, dx, dy), w(1, 0, dx - 1, dy), u), lerp(w(0, 1, dx, dy - 1), w(1, 1, dx - 1, dy - 1), u), v) * 1.5;
  };
}
export function tileFbm(n, period, oct, seed, gain = .5) { // 返回 n*n，约 [-1,1]
  const out = new Float32Array(n * n); let a = 1, tot = 0, p = period;
  for (let o = 0; o < oct; o++) {
    const f = perlin(seed + o * 17, p); for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) out[k] += a * f(i / n * p, j / n * p);
    tot += a; a *= gain; p *= 2; if (p > n / 2) break;
  }
  for (let k = 0; k < out.length; k++) out[k] /= tot; return out;
}
function worley(n, cells, seed) { // 可平铺 F1,F2
  const r = rng(seed), P = Array.from({ length: cells * cells }, () => [r(), r(), r()]), o1 = new Float32Array(n * n), o2 = new Float32Array(n * n), id = new Float32Array(n * n);
  for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) {
    const x = i / n * cells, y = j / n * cells, ci = Math.floor(x), cj = Math.floor(y); let a = 9, b = 9, q = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const p = P[((cj + v + cells) % cells) * cells + (ci + u + cells) % cells], d = Math.hypot(ci + u + p[0] - x, cj + v + p[1] - y); if (d < a) { b = a; a = d; q = p[2]; } else if (d < b) b = d; }
    o1[k] = a; o2[k] = b; id[k] = q;
  }
  return [o1, o2, id];
}
const tex = (n, data, srgb = false) => { const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
const B = (v) => clamp(Math.round(v * 255), 0, 255);
const nrm = (h, n, k, s) => { const i = k % n, j = (k / n) | 0, l = h[j * n + (i + n - 1) % n], r = h[j * n + (i + 1) % n], u = h[((j + n - 1) % n) * n + i], d = h[((j + 1) % n) * n + i]; const x = (l - r) * s, y = (u - d) * s, m = Math.sqrt(x * x + y * y + 1); return [x / m * .5 + .5, y / m * .5 + .5]; };

export function buildTextures() {
  const T = {}; let n = 512;
  { // 通用噪声 RGBA
    n = 256; const a = tileFbm(n, 4, 6, 1), b = tileFbm(n, 8, 5, 101), c = tileFbm(n, 32, 3, 201), d = tileFbm(n, 5, 6, 301, .62), D = new Uint8Array(n * n * 4);
    for (let k = 0; k < n * n; k++) { D[k * 4] = B(a[k] * .8 + .5); D[k * 4 + 1] = B(b[k] * .8 + .5); D[k * 4 + 2] = B(c[k] * .7 + .5); D[k * 4 + 3] = B(d[k] * .8 + .5); }
    T.noise = tex(n, D);
  }
  { // 地表细节：R 草 G 岩 B 沙纹 A 砾石；对应法线
    n = 512; const g1 = tileFbm(n, 64, 3, 11, .7), g2 = tileFbm(n, 8, 5, 12), r1 = tileFbm(n, 5, 7, 21, .58), [w1, w2] = worley(n, 7, 5), [p1, p2, pid] = worley(n, 40, 6), s1 = tileFbm(n, 4, 3, 31);
    const grass = new Float32Array(n * n), rock = new Float32Array(n * n), sand = new Float32Array(n * n), grav = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) {
      const j = (k / n) | 0, i = k % n; grass[k] = sat(.5 + g1[k] * .55 + g2[k] * .35);
      const cr = smooth(0, .09, w2[k] - w1[k]); rock[k] = sat((.5 + r1[k] * .75 + (w1[k] - .4) * .25) * (.55 + .45 * cr));
      sand[k] = .5 + .5 * Math.sin((j / n * 14 + s1[k] * 1.6 + Math.sin(i / n * Math.PI * 4) * .25) * Math.PI * 2);
      grav[k] = sat((1 - smooth(.15, .62, p1[k])) * (.45 + .6 * pid[k]) + .18 + g1[k] * .15);
    }
    const D = new Uint8Array(n * n * 4), N1 = new Uint8Array(n * n * 4), N2 = new Uint8Array(n * n * 4);
    for (let k = 0; k < n * n; k++) {
      const o = k * 4; D[o] = B(grass[k]); D[o + 1] = B(rock[k]); D[o + 2] = B(sand[k]); D[o + 3] = B(grav[k]);
      const a = nrm(grass, n, k, 2.2), b = nrm(rock, n, k, 5), c = nrm(sand, n, k, 1.1), d = nrm(grav, n, k, 2.6);
      N1[o] = B(a[0]); N1[o + 1] = B(a[1]); N1[o + 2] = B(b[0]); N1[o + 3] = B(b[1]); N2[o] = B(c[0]); N2[o + 1] = B(c[1]); N2[o + 2] = B(d[0]); N2[o + 3] = B(d[1]);
    }
    T.ground = tex(n, D); T.groundN1 = tex(n, N1); T.groundN2 = tex(n, N2);
  }
  { // 沥青：R 骨料明度 G 裂缝/修补 BA 法线
    n = 512; const [p1, , pid] = worley(n, 96, 9), f = tileFbm(n, 6, 6, 41), c1 = tileFbm(n, 5, 5, 43), h = new Float32Array(n * n), D = new Uint8Array(n * n * 4);
    const aggregate = rng(4815);
    for (let k = 0; k < n * n; k++) {
      const stone = (1 - smooth(.056, .66, p1[k])) * (.24 + .76 * pid[k]);
      h[k] = sat(stone * .86 + aggregate() * .14);
    }
    for (let k = 0; k < n * n; k++) {
      const q = nrm(h, n, k, 1.32), j = k * 4;
      D[j] = B(.336 + h[k] * .63 + f[k] * .21 + (aggregate() - .5) * .265);
      D[j + 1] = B((1 - smooth(.001, .023, Math.abs(c1[k]))) * smooth(.015, .28, f[k] + .12));
      D[j + 2] = B(q[0]);
      D[j + 3] = B(q[1]);
    }
    T.asphalt = tex(n, D);
  }
  { // 水面波纹法线（两组频率）
    n = 256; const h = tileFbm(n, 6, 5, 61, .55), g = tileFbm(n, 14, 4, 71, .55), D = new Uint8Array(n * n * 4), a = new Float32Array(n * n), b = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) { a[k] = 1 - Math.abs(h[k]) * 1.3; b[k] = 1 - Math.abs(g[k]) * 1.2; }
    for (let k = 0; k < n * n; k++) { const p = nrm(a, n, k, 7), q = nrm(b, n, k, 5); D[k * 4] = B(p[0]); D[k * 4 + 1] = B(p[1]); D[k * 4 + 2] = B(q[0]); D[k * 4 + 3] = B(q[1]); }
    T.waves = tex(n, D);
  }
  return T;
}
export function canvasTex(w, h, draw, srgb = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
