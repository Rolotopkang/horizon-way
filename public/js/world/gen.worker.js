import { generateWorld } from './gen.js';
self.onmessage = () => {
  const w = generateWorld((p, t) => self.postMessage({ p, t }));
  const tr = [w.H.buffer, w.biome.buffer, w.norm.buffer, w.trees.buffer, w.treeIdx.buffer, w.far.h.buffer, w.map.px.buffer];
  for (const r of w.roads) tr.push(r.p.buffer, r.bridge.buffer, r.nd.buffer, r.rail.buffer);
  self.postMessage({ world: w }, tr);
};
