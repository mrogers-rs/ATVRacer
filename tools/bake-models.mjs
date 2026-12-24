// Sculpts, simplifies and packs all ATV and rider meshes into assets/models.txt. Run: npm install && npm run bake
import fs from 'node:fs'; import { MeshoptSimplifier as MS } from 'meshoptimizer/simplifier';
import { Builder } from '../public/js/kit.js'; import { atvRecipes } from '../public/js/atvmodel.js'; import { riderGeometry } from '../public/js/rider.js';
await MS.ready;
let err = 0.001, wN = 0.012;
const reduce = (s, detail) => {
  if (s.idx.length < 900) return s;
  const pos = new Float32Array(s.pos), nor = new Float32Array(s.nor), idx = new Uint32Array(s.idx);
  const [out] = MS.simplifyWithAttributes(idx, pos, 3, nor, 3, [wN, wN, wN], null, Math.max(300, Math.floor(idx.length * 0.02 / 3) * 3), err / detail, ['ErrorAbsolute']);
  const map = new Map(), r = { pos: [], nor: [], idx: [] };
  for (const i of out) { let v = map.get(i); if (v === undefined) { v = map.size; map.set(i, v); r.pos.push(...pos.subarray(i * 3, i * 3 + 3)); r.nor.push(...nor.subarray(i * 3, i * 3 + 3)); } r.idx.push(v); }
  return r;
};
Builder.reduce = reduce;
const list = [];
const run = (hero, tag) => { for (const [n, f] of Object.entries(atvRecipes(hero))) list.push([n + tag, f()]); list.push(['rider' + tag, riderGeometry(hero)]); };
run(true, ''); err = 0.0045; wN = 0.02; run(false, '_low');
const head = [], chunks = []; let off = 0; const put = a => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), at = off, pad = (4 - b.length % 4) % 4; chunks.push(b, Buffer.alloc(pad)); off += b.length + pad; return at; };
for (const [name, g] of list) {
  const p = g.attributes.position, n = p.count, scale = 3 / 32767, m = { name, verts: n, scale, count: g.index.count };
  m.pos = put(Int16Array.from(p.array, v => Math.round(v / scale))); const nn = new Int8Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) nn[i * 4 + k] = Math.round(g.attributes.normal.array[i * 3 + k] * 127); m.nor = put(nn);
  m.uv = put(Uint16Array.from(g.attributes.uv.array, v => Math.round(Math.min(1, Math.max(0, v)) * 65535))); m.pal = put(Uint8Array.from(g.attributes.aPal.array));
  if (g.attributes.skinIndex) { m.si = put(g.attributes.skinIndex.array); const w = g.attributes.skinWeight.array, o = new Uint8Array(w.length); for (let i = 0; i < n; i++) { let t = 0; for (let k = 1; k < 4; k++) t += o[i * 4 + k] = Math.round(w[i * 4 + k] * 255); o[i * 4] = 255 - t; } m.sw = put(o); }
  m.wide = n > 65535; m.idx = put(m.wide ? Uint32Array.from(g.index.array) : Uint16Array.from(g.index.array)); head.push(m); console.log(name.padEnd(20), String(g.index.count / 3).padStart(7), 'tris', String(n).padStart(7), 'verts');
}
const h = Buffer.from(JSON.stringify(head)), len = Buffer.alloc(4); len.writeUInt32LE(h.length); const pre = 4 + h.length, pad = Buffer.alloc((4 - pre % 4) % 4);
fs.writeFileSync(new URL('../public/assets/models.txt', import.meta.url), Buffer.concat([len, h, pad, ...chunks]).toString('base64')); console.log('models.txt', ((pre + off) / 1024).toFixed(0) + ' KB');
