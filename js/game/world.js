// 世界装配：后台线程生成 → 渲染器、天空、地形、道路、建筑、植被、地标；统一每帧更新与画质控制
import * as THREE from 'three';
import { G } from '../core/shared.js'; import { buildTextures } from '../core/textures.js'; import { Post } from '../core/post.js';
import { Sky } from '../world/sky.js'; import { Terrain } from '../world/terrain.js'; import { Water } from '../world/water.js'; import { Ground } from '../world/ground.js'; import { Roads } from '../world/roads.js'; import { Buildings } from '../world/buildings.js'; import { Vegetation } from '../world/vegetation.js'; import { Landmarks } from '../world/landmarks.js';

export const QUALITY = {
  low: { pr: 1, scale: .7, samples: 0, shadow: [1024, 1024, 1024], tree: 90, bloom: true, veg: .6 },
  med: { pr: 1, scale: .88, samples: 2, shadow: [2048, 1024, 1024], tree: 120, bloom: true, veg: .8 },
  high: { pr: 1.25, scale: 1, samples: 4, shadow: [2048, 2048, 2048], tree: 150, bloom: true, veg: 1 },
  ultra: { pr: 2, scale: 1, samples: 4, shadow: [4096, 4096, 2048], tree: 200, bloom: true, veg: 1 },
};
const wait = () => new Promise((r) => setTimeout(r, 0));

export class World {
  async load(canvas, onProgress) {
    const W = this.W = await new Promise((ok, no) => {
      const k = new Worker(new URL('../world/gen.worker.js', import.meta.url), { type: 'module' });
      k.onerror = (e) => no(new Error('世界生成失败：' + (e.message || '后台线程无法启动')));
      k.onmessage = (e) => { if (e.data.world) { ok(e.data.world); k.terminate(); } else onProgress(e.data.p * .7, e.data.t); };
      k.postMessage(0);
    });
    onProgress(.72, '编译渲染器'); await wait();
    const R = this.R = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: false });
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; R.info.autoReset = false;
    const T = buildTextures(); G.uNoise.value = T.noise; G.uGround.value = T.ground; G.uGroundN1.value = T.groundN1; G.uGroundN2.value = T.groundN2; G.uAsphalt.value = T.asphalt; G.uWaves.value = T.waves;
    const scene = this.scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xffffff, 1, 2); scene.environmentIntensity = 1.5;
    this.cam = new THREE.PerspectiveCamera(60, 1, .25, 30000);
    const step = async (p, t, f) => { onProgress(p, t); await wait(); return f(); };
    this.sky = await step(.75, '点亮天空', () => new Sky(R, scene));
    this.ground = new Ground(W);
    this.terr = await step(.78, '铺设地形', () => new Terrain(W, scene));
    this.water = new Water(scene, this.terr);
    this.roads = await step(.82, '铺设道路', () => new Roads(W, this.ground, scene));
    this.buildings = await step(.86, '建造城市', () => new Buildings(W, this.ground, scene));
    this.veg = await step(.9, '种植森林', () => new Vegetation(W, scene, R));
    this.marks = await step(.94, '竖立地标', () => new Landmarks(W, this.ground, scene));
    this.marks.addBeacons([...this.buildings.beacons, ...this.roads.beacons]);
    // 玩家大灯：始终存在，避免灯光数量变化导致重新编译
    this.lamp = new THREE.SpotLight(0xfff1d8, 0, 130, .62, .75, 1.35); scene.add(this.lamp, this.lamp.target);
    this.post = new Post(R, scene, this.cam); this.adapt = 1; this.slow = 0; this.quality('high');
    this.trunks = (x, z, r, out) => this.veg.trunks(x, z, r, out);
    return this;
  }
  quality(name) {
    const q = this.q = QUALITY[name] || QUALITY.high; this.adapt = 1; this.post.samples = q.samples; this.post.bloomOn = q.bloom; G.uTreeNear.value = q.tree; this.veg.density = q.veg; this.veg.last?.set(1e9, 0, 0);
    this.sky.lights.forEach((l, i) => { if (l.shadow.mapSize.x !== q.shadow[i]) { l.shadow.mapSize.setScalar(q.shadow[i]); l.shadow.map?.dispose(); l.shadow.map = null; } });
    this.resize(true);
  }
  resize(force) {
    const w = innerWidth, h = innerHeight, pr = Math.min(this.q.pr, devicePixelRatio || 1); if (!w || !h) return; if (!force && w === this.w && h === this.h && pr === this.pr) return;
    this.w = w; this.h = h; this.pr = pr; this.R.setPixelRatio(pr); this.R.setSize(w, h, false); this.post.scale = this.q.scale * this.adapt; this.post.resize(w * pr, h * pr); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  // 自适应分辨率：持续低于约 45 帧时降低内部渲染分辨率
  tune(ms) { if (ms > 110) return; this.avg = this.avg ? this.avg * .95 + ms * .05 : ms; if (document.hidden) return; this.slow = this.avg > 22 ? this.slow + ms : 0; if (this.slow > 2500 && this.adapt > .55) { this.adapt = Math.max(.55, this.adapt - .12); this.slow = 0; this.avg = 17; this.resize(true); } }
  syncGround() { const g = this.ground; g.wet = G.uWet.value; g.snow = G.uSnow.value; g.snowLine = G.uSnowLine.value; }
  // 画面切换到新地点时把近处地形一次性补齐
  settle() { this.cam.updateMatrixWorld(); for (let i = 0; i < 60 && this.terr.update(this.cam.position, 24); i++); }
  frame(dt, focus, blur) {
    const c = this.cam; this.resize(); c.updateMatrixWorld(); G.uCam.value.copy(c.position); this.terr.update(c.position, 4); this.water.update(c.position); this.veg.update(c.position, c); this.sky.update(dt, c, focus); this.syncGround(); this.roads.update(c.position, G.uNight.value); this.marks.update(G.uTime.value, G.uNight.value, c.position); this.R.info.reset(); this.post.render(dt, this.sky.exposure(), blur);
  }
}
