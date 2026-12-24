// Loads the baked geometry pack (assets/models.txt). Regenerate it with: npm run bake
import * as THREE from 'three';
const store = new Map();
export const models = name => { const g = store.get(name); if (!g) throw new Error('Missing model ' + name); return g; };
export async function loadModels(url = new URL('../assets/models.txt', import.meta.url)) {
  const raw = atob((await (await fetch(url)).text()).trim()), bytes = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i); // base64, since some hosts only serve text and images
  const buf = bytes.buffer, dv = new DataView(buf), hl = dv.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))); let o = 4 + hl; o = (o + 3) & ~3; const base = o;
  for (const m of head) {
    const g = new THREE.BufferGeometry(), n = m.verts, at = (T, off, len) => new T(buf, base + off, len);
    const q = at(Int16Array, m.pos, n * 3), p = new Float32Array(n * 3); for (let i = 0; i < p.length; i++) p[i] = q[i] * m.scale; g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(at(Int8Array, m.nor, n * 4), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(at(Uint16Array, m.uv, n * 2), 2, true)); g.setAttribute('aPal', new THREE.BufferAttribute(at(Uint8Array, m.pal, n), 1));
    if (m.si !== undefined) { g.setAttribute('skinIndex', new THREE.BufferAttribute(at(Uint8Array, m.si, n * 4), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(at(Uint8Array, m.sw, n * 4), 4, true)); }
    g.setIndex(new THREE.BufferAttribute(at(m.wide ? Uint32Array : Uint16Array, m.idx, m.count), 1)); g.computeBoundingSphere(); store.set(m.name, g);
  }
}
