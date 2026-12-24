// Rider: sculpted gear skinned to 15 bones, posed from joint positions (IK for riding and tricks, verlet ragdoll for crashes).
import * as THREE from 'three';
import { Builder } from './kit.js';
import { smin, smax, ell, box, cap, polygonize } from './sdf.js';
import { clamp, lerp } from './util.js';
import { GRIP, PEG } from './atvmodel.js';
import { models } from './models.js';
const V3 = THREE.Vector3, v3 = (x = 0, y = 0, z = 0) => new V3(x, y, z);

// Joint order used everywhere. L = +x.
const J = ['pelvis', 'chest', 'neck', 'head', 'shL', 'shR', 'elL', 'elR', 'haL', 'haR', 'hipL', 'hipR', 'knL', 'knR', 'anL', 'anR', 'toL', 'toR'];
const j = Object.fromEntries(J.map((n, i) => [n, i]));
const BIND = { pelvis: [0, 0.96, 0], chest: [0, 1.34, 0], neck: [0, 1.49, 0.01], head: [0, 1.63, 0.03], shL: [0.185, 1.42, 0], elL: [0.36, 1.19, -0.03], haL: [0.52, 0.97, 0], hipL: [0.1, 0.92, 0], knL: [0.145, 0.5, 0.03], anL: [0.17, 0.09, -0.02], toL: [0.19, 0.04, 0.15] };
for (const k of Object.keys(BIND)) if (k.endsWith('L')) BIND[k.slice(0, -1) + 'R'] = [-BIND[k][0], BIND[k][1], BIND[k][2]];
const UA = 0.291, FA = 0.274, TH = 0.424, SH = 0.415;
const BONES = ['pelvis', 'chest', 'head', 'uaL', 'uaR', 'faL', 'faR', 'hdL', 'hdR', 'thL', 'thR', 'shL', 'shR', 'ftL', 'ftR'], bi = Object.fromEntries(BONES.map((n, i) => [n, i]));

const T = { a: v3(), b: v3(), c: v3(), d: v3(), e: v3(), f: v3() };
function frame(m, o, dir, hint) { // y along dir, x near hint
  const y = T.a.copy(dir).normalize(), z = T.b.crossVectors(hint, y); if (z.lengthSq() < 1e-6) z.crossVectors(T.c.set(0.3, 0.2, 1), y); z.normalize(); const x = T.c.crossVectors(y, z);
  m.set(x.x, y.x, z.x, o.x, x.y, y.y, z.y, o.y, x.z, y.z, z.z, o.z, 0, 0, 0, 1); return m;
}
const _d = v3(), _h = v3(), _side = v3();
/** Builds 15 bone matrices from 18 joints. thumb: per-hand thumb directions; sole: per-foot lateral hints. */
function boneMatrices(q, thumb, out) {
  const lat = _side.subVectors(q[j.hipL], q[j.hipR]).normalize();
  frame(out[bi.pelvis], q[j.pelvis], _d.subVectors(q[j.chest], q[j.pelvis]), lat);
  _h.subVectors(q[j.shL], q[j.shR]); frame(out[bi.chest], q[j.chest], _d.subVectors(q[j.neck], q[j.chest]), _h);
  frame(out[bi.head], q[j.neck], _d.subVectors(q[j.head], q[j.neck]), _h);
  for (const s of ['L', 'R']) {
    const a = q[j['sh' + s]], e = q[j['el' + s]], h = q[j['ha' + s]], pole = T.d.copy(e).sub(T.e.copy(a).lerp(h, 0.52));
    _d.subVectors(e, a); _h.crossVectors(_d, pole).multiplyScalar(-1); frame(out[bi['ua' + s]], a, _d, _h.lengthSq() > 1e-7 ? _h : lat);
    _d.subVectors(h, e); frame(out[bi['fa' + s]], e, _d, _h.lengthSq() > 1e-7 ? _h : lat); frame(out[bi['hd' + s]], h, _d, thumb[s]);
    const p = q[j['hip' + s]], k = q[j['kn' + s]], n = q[j['an' + s]], t = q[j['to' + s]];
    frame(out[bi['th' + s]], p, _d.subVectors(k, p), lat); frame(out[bi['sh' + s]], k, _d.subVectors(n, k), lat); frame(out[bi['ft' + s]], n, _d.subVectors(t, n), lat);
  }
  return out;
}
const bindJ = J.map(n => v3(...BIND[n])), bindThumb = { L: v3(0, 0, 1), R: v3(0, 0, 1) };
const bindInv = boneMatrices(bindJ, bindThumb, BONES.map(() => new THREE.Matrix4())).map(m => m.clone().invert());

const SEG = { pelvis: ['pelvis', 'pelvis'], chest: ['chest', 'neck'], head: ['neck', 'head'], ua: ['sh', 'el'], fa: ['el', 'ha'], hd: ['ha', 'ha'], th: ['hip', 'kn'], sh: ['kn', 'an'], ft: ['an', 'to'] };
function segDist(b, x, y, z) { const k = b.length === 3 && /[LR]$/.test(b) ? [b.slice(0, 2), b[2]] : b.length === 4 && /[LR]$/.test(b) ? [b.slice(0, 2), b[3]] : [b, '']; const s = SEG[k[0]]; return cap(x, y, z, BIND[s[0] + k[1]], s[0] === s[1] ? [BIND[s[1] + k[1]][0], BIND[s[1] + k[1]][1] + 0.001, BIND[s[1] + k[1]][2]] : BIND[s[1] + k[1]], 0, 0); }

let N3 = (x, y, z) => Math.sin(x * 1.7 + Math.sin(z * 2.3) + y * 0.6) * Math.sin(y * 2.1 + Math.sin(x * 1.9) * 1.3) * Math.cos(z * 1.6 + y);
export function riderGeometry(hero = true) {
  const b = new Builder(), cell = hero ? 0.0085 : 0.015, ax = Math.abs, spans = [];
  const part = (f, min, max, pal, bones, detail = 1, c = cell) => { const v0 = b.pos.length / 3; b.sculpt(polygonize(f, min, max, c), pal, detail); spans.push([v0, b.pos.length / 3, bones]); };
  const B = BIND, up = (n, L, R) => v3(...B[n]);
  // jersey: torso and sleeves with cloth folds gathering at the elbows and waist
  part((x, y, z) => {
    const X = ax(x);
    let d = ell(X, y, z, 0.03, 1.33, 0.0, 0.17, 0.19, 0.125); d = smin(d, ell(X, y, z, 0, 1.1, 0.005, 0.15, 0.2, 0.108), 0.1); d = smin(d, ell(X, y, z, 0.13, 1.42, -0.01, 0.1, 0.075, 0.085), 0.06); d = smin(d, cap(X, y, z, [0, 1.42, 0], [0, 1.51, 0.01], 0.075, 0.062), 0.05);
    let s = cap(X, y, z, B.shL, B.elL, 0.074, 0.058); s = smin(s, cap(X, y, z, B.elL, [0.505, 0.99, -0.002], 0.057, 0.042), 0.03); d = smin(d, s, 0.055);
    return d + N3(x * 22, y * 26, z * 22) * 0.0045 + Math.sin(y * 120 + X * 60 + Math.sin(z * 30) * 2) * 0.0016 * clamp((X - 0.28) / 0.1);
  }, [-0.62, 0.9, -0.2], [0.62, 1.58, 0.2], 'jersey', ['pelvis', 'chest', 'ua', 'fa']);
  // front chest plate over the jersey, with vents
  part((x, y, z) => { const X = ax(x); let t = ell(X, y, z, 0.02, 1.33, 0, 0.17, 0.19, 0.128); t = smin(t, ell(X, y, z, 0, 1.12, 0.005, 0.15, 0.19, 0.11), 0.1); let d = ax(t - 0.018) - 0.01; d = smax(d, box(X, y, z, 0, 1.33, 0.1, 0.118 - clamp((1.33 - y) / 0.12) * 0.035, 0.1, 0.13, 0.035), 0.012); for (const h of [1.29, 1.325, 1.36]) d = smax(d, -box(X, y, z, 0.055, h + (X - 0.05) * 0.25, 0.15, 0.03, 0.0065, 0.1, 0.006), 0.004); return smax(d, 0.03 - z, 0.01); }, [-0.2, 1.17, -0.02], [0.2, 1.5, 0.2], 'black', ['chest', 'pelvis'], 1.5);
  // pants
  part((x, y, z) => {
    const X = ax(x); let d = ell(X, y, z, 0.03, 0.965, -0.012, 0.145, 0.105, 0.122); let l = cap(X, y, z, [0.095, 0.9, -0.005], [0.14, 0.53, 0.025], 0.094, 0.07); l = smin(l, ell(X, y, z, 0.146, 0.5, 0.05, 0.066, 0.085, 0.058), 0.04); l = smin(l, cap(X, y, z, B.knL, [0.162, 0.25, -0.005], 0.064, 0.062), 0.04);
    d = smin(d, l, 0.05); return d + N3(x * 20, y * 21 + 3, z * 20) * 0.0045 + Math.sin(y * 105 + z * 28) * 0.0016 * clamp(1 - ax(y - 0.62) / 0.12) + Math.sin(y * 150) * 0.0014 * clamp(1 - ax(y - 0.88) / 0.05) * (z > 0 ? 1 : 0);
  }, [-0.3, 0.2, -0.2], [0.3, 1.1, 0.2], 'pants', ['pelvis', 'th', 'sh']);
  // belt
  part((x, y, z) => smax(ax(ell(x, y, z, 0, 1.0, -0.005, 0.155, 0.3, 0.124)) - 0.007, ax(y - 1.035) - 0.02, 0.006), [-0.2, 0.98, -0.18], [0.2, 1.09, 0.18], 'cloth', ['pelvis'], 1, cell);
  // boots
  part((x, y, z) => {
    const X = ax(x); let d = cap(X, y, z, [0.158, 0.4, -0.004], [0.17, 0.12, -0.016], 0.073, 0.056); d = smin(d, box(X, y, z, 0.179, 0.062, 0.055, 0.046, 0.042, 0.135, 0.036), 0.05); d = smin(d, box(X, y, z, 0.158, 0.3, 0.05, 0.036, 0.13, 0.02, 0.018), 0.03);
    d = smax(d, y - 0.415, 0.01); const buckle = Math.min(ax(y - 0.33), ax(y - 0.235), ax(y - 0.145)) - 0.011; return d - 0.0035 * (buckle < 0 ? 1 : 0) + (ax(ax(y - 0.19) - 0.05) < 0.004 ? 0.002 : 0);
  }, [-0.27, 0.01, -0.13], [0.27, 0.43, 0.23], 'boot', ['sh', 'ft']);
  part((x, y, z) => { const X = ax(x); let d = box(X, y, z, 0.18, 0.02, 0.048, 0.05, 0.014, 0.14, 0.012); d = smin(d, box(X, y, z, 0.169, 0.034, -0.055, 0.046, 0.028, 0.035, 0.014), 0.01); return d; }, [-0.26, -0.01, -0.13], [0.26, 0.08, 0.22], 'sole', ['ft'], 1, cell);
  part((x, y, z) => { const X = ax(x); let d = 1; for (const h of [0.33, 0.235, 0.145]) d = Math.min(d, box(X, y, z, 0.226 + (0.33 - h) * 0.0, h, 0.012, 0.009, 0.013, 0.028, 0.005)); return d; }, [-0.25, 0.1, -0.05], [0.25, 0.37, 0.07], 'black', ['sh'], 1, hero ? 0.006 : 0.01);
  // gloves: a closed fist, bar axis along z
  part((x, y, z) => {
    const X = ax(x), w = B.haL, dx = 0.535, dy = -0.735, dn = Math.hypot(dx, dy), ux = dx / dn, uy = dy / dn, px = X - w[0], py = y - w[1], u = px * ux + py * uy, n = px * -uy + py * ux; // u along the forearm, n to the back of the hand
    let d = cap(u, n, z, [-0.05, 0, 0], [0.0, 0.004, 0], 0.042, 0.037); d = smin(d, box(u, n, z, 0.045, 0.016, 0, 0.04, 0.022, 0.043, 0.018), 0.03);
    for (let i = 0; i < 4; i++) { const zz = 0.034 - i * 0.022; d = smin(d, cap(u, n, z, [0.085, 0.008, zz], [0.08, -0.028, zz], 0.0125, 0.012), 0.008); d = smin(d, cap(u, n, z, [0.08, -0.028, zz], [0.05, -0.034, zz], 0.012, 0.011), 0.006); }
    return smin(d, cap(u, n, z, [0.03, -0.002, 0.045], [0.066, -0.03, 0.05], 0.015, 0.012), 0.012);
  }, [-0.66, 0.82, -0.07], [0.66, 1.05, 0.08], 'glove', ['fa', 'hd'], 1, hero ? 0.006 : 0.011);
  // helmet: shell, chin bar, peak, eye port
  const H = 1.655, hz = 0.02;
  const shell = (X, y, z) => {
    let d = ell(X, y, z, 0, H, hz - 0.012, 0.122, 0.135, 0.15); d = smin(d, ell(X, y, z, 0, H - 0.06, hz - 0.02, 0.112, 0.1, 0.128), 0.04);
    let chin = cap(X, y, z, [0.09, H - 0.085, hz + 0.03], [0.05, H - 0.098, hz + 0.138], 0.043, 0.038); chin = smin(chin, cap(X, y, z, [0, H - 0.1, hz + 0.152], [0.05, H - 0.098, hz + 0.138], 0.039, 0.038), 0.03); return smin(d, chin, 0.045);
  };
  part((x, y, z) => { const X = ax(x); let d = shell(X, y, z); d = smax(d, -box(X, y, z, 0, H + 0.004, hz + 0.16, 0.097 - clamp((H - y) / 0.05) * 0.012, 0.043, 0.13, 0.03), 0.012); d = smax(d, -box(X, y, z, 0, H - 0.1, hz + 0.19, 0.036, 0.014, 0.02, 0.01), 0.006); d = smax(d, -(y - H + 0.155), 0.015);
    d -= 0.006 * Math.exp(-((X - 0.034) ** 2) / 0.00012) * clamp((y - H - 0.05) / 0.05); d = smax(d, -box(X, y, z, 0.034, H + 0.115, hz + 0.045, 0.011, 0.03, 0.02, 0.006), 0.004); return d; }, [-0.16, H - 0.19, -0.19], [0.16, H + 0.17, 0.27], 'helmet', ['head'], 1, hero ? 0.0065 : 0.012);
  part((x, y, z) => { const X = ax(x), t = (z - 0.06) / 0.2; let d = box(X, y, z, 0, H + 0.107 + t * 0.028 - X * X * 2.6, 0.165, 0.098 - clamp(t) * 0.03, 0.0085, 0.125, 0.007); return smax(d, -box(X, y, z, 0.035, H + 0.12, 0.17, 0.011, 0.04, 0.055, 0.008), 0.005); }, [-0.13, H + 0.05, 0.02], [0.13, H + 0.17, 0.31], 'paint2', ['head'], 1, hero ? 0.006 : 0.011);
  part((x, y, z) => box(ax(x), y, z, 0, H - 0.1, hz + 0.176, 0.04, 0.018, 0.01, 0.008), [-0.06, H - 0.14, hz + 0.14], [0.06, H - 0.06, hz + 0.24], 'black', ['head'], 1, 0.007);
  // goggles: strap, frame, lens; dark inner padding hides the void behind
  part((x, y, z) => { const X = ax(x); return smax(shell(X, y, z) - 0.004, ax(y - H - 0.006 + (z - 0.1) * 0.03) - 0.02, 0.004) + (z > 0.12 ? 1 : 0); }, [-0.15, H - 0.05, -0.19], [0.15, H + 0.05, 0.14], 'cloth', ['head'], 1, cell);
  part((x, y, z) => { const X = ax(x); const s = ell(X, y, z, 0, H + 0.002, hz + 0.02, 0.112, 0.16, 0.125); return smax(ax(s) - 0.012, box(X, y, z, 0, H + 0.003, 0.15, 0.092, 0.045, 0.1, 0.025), 0.006); }, [-0.13, H - 0.07, 0.03], [0.13, H + 0.07, 0.21], 'black', ['head'], 1, hero ? 0.0065 : 0.012);
  part((x, y, z) => { const X = ax(x); const s = ell(X, y, z, 0, H + 0.002, hz + 0.024, 0.113, 0.17, 0.133); return smax(ax(s) - 0.008, box(X, y, z, 0, H + 0.005, 0.16, 0.079, 0.032, 0.1, 0.02), 0.004); }, [-0.12, H - 0.06, 0.05], [0.12, H + 0.06, 0.22], 'lens', ['head'], 1, hero ? 0.0065 : 0.012);
  part((x, y, z) => ell(x, y, z, 0, H - 0.03, hz - 0.01, 0.1, 0.11, 0.125), [-0.12, H - 0.16, -0.15], [0.12, H + 0.1, 0.15], 'cloth', ['head'], 1, 0.03);
  // neck brace
  part((x, y, z) => { const r = Math.hypot(x, (z - 0.0) * 0.92); return smax(Math.hypot(r - 0.108, (y - 1.505 - z * -0.12) * 0.8) - 0.019, 0, 0.001); }, [-0.15, 1.44, -0.17], [0.15, 1.57, 0.17], 'black', ['chest'], 1, cell);

  const g = b.geometry(), n = b.pos.length / 3, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
  for (const [v0, v1, bones] of spans) for (let i = v0; i < v1; i++) {
    const x = b.pos[i * 3], y = b.pos[i * 3 + 1], z = b.pos[i * 3 + 2], s = x >= 0 ? 'L' : 'R', c = [];
    for (const k of bones) { const nm = bi[k] !== undefined ? k : k + s; let d = nm === 'pelvis' ? ax(y - 1.0) * 0.55 + 0.02 + ax(x) * 0.1 : nm === 'chest' ? Math.max(0, 1.28 - y) * 0.6 + ax(x) * 0.42 + 0.012 : segDist(nm, x, y, z); if (nm.startsWith('ua') && y > 1.3 && x * (s === 'L' ? 1 : -1) < 0.12) d += 0.12; if (nm.startsWith('th')) d += Math.max(0, y - 0.93) * 0.8 + (ax(x) < 0.04 ? 0.03 : 0); c.push([bi[nm], 1 / Math.pow(d + 0.012, 4)]); }
    c.sort((p, q) => q[1] - p[1]); const t = c.slice(0, 4).reduce((p, q) => p + q[1], 0); for (let k = 0; k < 4 && k < c.length; k++) { si[i * 4 + k] = c[k][0]; sw[i * 4 + k] = c[k][1] / t; }
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); return g;
}

// Trick poses in chassis space. hands: null keeps the grip. Feet null keeps the peg.
// p = pelvis, a = torso pitch from vertical (+ forward), r = torso roll, l = legs splayed targets.
const POSE = {
  'No-Hander': { p: [0, 1.12, -0.3], a: -0.25, hL: [0.72, 1.72, -0.2], hR: [-0.72, 1.72, -0.2] },
  'Superman': { p: [0, 1.32, -0.72], a: 1.42, fL: [0.14, 1.42, -1.55], fR: [-0.14, 1.34, -1.52] },
  'Lazy Boy': { p: [0, 0.95, -0.32], a: -1.28, hL: [0.42, 1.25, -1.15], hR: [-0.42, 1.25, -1.15], fL: [0.2, 1.12, 0.46], fR: [-0.2, 1.12, 0.46] },
  'Nac-Nac': { p: [-0.32, 1.2, -0.36], a: 0.55, r: 0.25, fL: [-0.62, 0.86, -0.75], fR: null },
  'Can-Can': { p: [0.2, 1.14, -0.24], a: 0.4, r: -0.2, fR: [0.62, 0.98, 0.42], fL: null },
  'No-Footer': { p: [0, 1.06, -0.28], a: 0.45, fL: [0.78, 0.6, 0.14], fR: [-0.78, 0.6, 0.14] },
  'Kiss of Death': { p: [0, 1.88, -0.02], a: 2.75, fL: [0.1, 2.68, 0.08], fR: [-0.1, 2.62, 0.02] },
  'Cordova': { p: [0, 1.36, 0.1], a: -0.95, fL: [0.24, 1.02, 0.5], fR: [-0.24, 1.02, 0.5] },
  'Indian Air': { p: [-0.16, 1.32, -0.62], a: 1.15, r: 0.25, fL: [-0.42, 1.12, -1.3], fR: [0.34, 1.35, -1.28] },
  'Heel Clicker': { p: [0, 1.22, -0.36], a: 0.2, fL: [0.13, 1.34, 0.5], fR: [-0.13, 1.34, 0.5] },
};

/** Two-bone IK: places mid joint, bending toward pole. Clamps end within reach. */
function ik(a, end, l1, l2, pole, mid) {
  const d = T.d.subVectors(end, a); let L = d.length(); const max = (l1 + l2) * 0.995; if (L > max) { d.multiplyScalar(max / L); L = max; end.copy(a).add(d); } d.divideScalar(L || 1);
  const c = clamp((l1 * l1 + L * L - l2 * l2) / (2 * l1 * L || 1), -1, 1), s = Math.sqrt(1 - c * c), pl = T.e.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  mid.copy(a).addScaledVector(d, c * l1).addScaledVector(pl, s * l1);
}

export class Rider {
  constructor(material, hero = true) {
    this.q = J.map(() => v3()); this.bones = BONES.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; return b; });
    this.skeleton = new THREE.Skeleton(this.bones, bindInv.map(m => m.clone()));
    this.mesh = new THREE.SkinnedMesh(models(hero ? 'rider' : 'rider_low'), material); this.mesh.bind(this.skeleton, new THREE.Matrix4()); this.mesh.bindMode = 'detached'; this.mesh.bindMatrixInverse.identity(); this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.mats = BONES.map(() => new THREE.Matrix4()); this.thumb = { L: v3(-1, 0, 0), R: v3(1, 0, 0) }; this.pose = { t: 0, def: null }; this.stand = 0; this.bob = 0; this.look = 0; this.rag = null; this.tl = { L: v3(), R: v3() };
  }
  /** Pose in chassis space from ride state, then push to world through matrix W (chassis to world). */
  ride(st, W, dt) {
    this.rag = null; const q = this.q, k = 1 - Math.exp(-9 * dt);
    const wantStand = st.sit ? 0 : clamp(0.35 + (st.air > 0.05 ? 0.5 : 0) + st.speed * 0.022 - Math.abs(st.steer) * 0.3, 0, 1); this.stand += (wantStand - this.stand) * k; this.bob += ((st.comp - 0.1) * 0.9 - this.bob) * (1 - Math.exp(-14 * dt));
    this.look += (st.steer - this.look) * k; const s = this.stand, L = st.lean, S = this.look;
    const pel = q[j.pelvis].set(S * 0.11, lerp(0.945, 1.075, s) - this.bob * 0.7 - Math.max(0, -L) * 0.05 - st.preload * 0.09, lerp(-0.24, -0.34, s) + L * 0.17 - st.gas * 0.02);
    let a = lerp(0.42, 0.86, s) + L * 0.22 + this.bob * 1.2 + st.preload * 0.2, roll = -S * 0.16;
    const P = POSE[st.trick], w = P ? st.trickT * st.trickT * (3 - 2 * st.trickT) : 0;
    if (P) { pel.lerp(_d.set(...P.p), w); a = lerp(a, P.a, w); roll = lerp(roll, P.r || 0, w); }
    const dir = v3(-Math.sin(roll) * -1 * 1, Math.cos(a), Math.sin(a)); dir.x = -roll; dir.normalize(); const yawT = S * 0.16; const side = v3(1, 0, -yawT).addScaledVector(dir, -v3(1, 0, -yawT).dot(dir)).normalize();
    const place = () => {
      q[j.chest].copy(pel).addScaledVector(dir, 0.38); q[j.neck].copy(pel).addScaledVector(dir, 0.53);
      for (const [n, sg] of [['L', 1], ['R', -1]]) { q[j['sh' + n]].copy(pel).addScaledVector(dir, 0.455).addScaledVector(side, 0.185 * sg); q[j['hip' + n]].copy(pel).addScaledVector(side, 0.1 * sg).addScaledVector(dir, -0.04); }
    };
    place();
    // hands: follow the bars as they turn
    const ca = Math.cos(st.barAngle), sa = Math.sin(st.barAngle);
    for (const [n, sg] of [['L', 1], ['R', -1]]) {
      const gx = GRIP.x * sg, h = q[j['ha' + n]]; h.set(gx * ca + (GRIP.z - 0.33) * sa, GRIP.y + 0.045, GRIP.z - gx * sa - 0.062); // wrist sits just behind the grip
      this.thumb[n].set(-sg * ca, 0, sg * sa); const t = P && P['h' + n]; if (t) h.lerp(_h.set(...t), w);
    }
    // keep gripping hands within reach by sliding the body
    for (let it = 0; it < 3; it++) { let mv = 0; for (const n of ['L', 'R']) { if (P && P['h' + n] && w > 0.05) continue; _d.subVectors(q[j['ha' + n]], q[j['sh' + n]]); const l = _d.length(), m = 0.535; if (l > m) { pel.addScaledVector(_d, (l - m) / l * 0.6); mv = 1; } } if (!mv) break; place(); }
    const fwd = v3(0, 0, 1);
    for (const [n, sg] of [['L', 1], ['R', -1]]) {
      const an = q[j['an' + n]], to = q[j['to' + n]]; an.set(PEG.x * sg, PEG.y + 0.085, PEG.z - 0.05); const t = P && P['f' + n]; if (t) an.lerp(_h.set(...t), w);
      if (P && !t && an.distanceTo(q[j['hip' + n]]) > TH + SH) { /* peg out of reach: ik clamps */ }
      ik(q[j['hip' + n]], an, TH, SH, _h.set(sg * (0.42 + (P ? 0 : Math.max(0, S * sg) * 0.6)), 0.25, 1).lerp(T.f.set(sg * 0.2, 0.6, 1), w), q[j['kn' + n]]);
      const shin = _d.subVectors(an, q[j['kn' + n]]).normalize(); T.f.copy(fwd).addScaledVector(shin, -fwd.dot(shin) * 0.75); if (t) T.f.lerp(_h.copy(shin).multiplyScalar(0.8).add(T.c.set(0, 0.35, 0.4)), w * 0.7); to.copy(an).addScaledVector(T.f.normalize(), 0.17); if (!t || w < 0.3) to.y -= 0.035;
      ik(q[j['sh' + n]], q[j['ha' + n]], UA, FA, _h.set(sg * 0.9, 0.42, -0.62), q[j['el' + n]]);
    }
    // head looks down the trail
    const hd = _d.copy(dir).lerp(_h.set(-S * -0.12, 1, 0.12), P && P.a > 2 ? 0 : 0.72).normalize(); q[j.head].copy(q[j.neck]).addScaledVector(hd, 0.142);
    for (const p of q) p.applyMatrix4(W); for (const n of ['L', 'R']) this.thumb[n].transformDirection(W);
    this.apply(); this.vel = null;
  }
  apply() {
    boneMatrices(this.q, this.thumb, this.mats); for (let i = 0; i < 15; i++) this.bones[i].matrixWorld.copy(this.mats[i]);
    this.mesh.matrixWorld.identity();
  }
  startRagdoll(v, w, com) {
    const L = (a, b) => [j[a], j[b], bindJ[j[a]].distanceTo(bindJ[j[b]])]; const q = this.q;
    this.rag = { prev: q.map(p => p.clone().addScaledVector(_d.copy(v).multiplyScalar(1.05).add(_h.copy(p).sub(com).cross(w).multiplyScalar(-0.5)).add(T.f.set((Math.random() - 0.5) * 1.5, 1.6, (Math.random() - 0.5) * 1.5)), -1 / 120)), acc: 0,
      links: [L('pelvis', 'chest'), L('chest', 'neck'), L('neck', 'head'), L('neck', 'shL'), L('neck', 'shR'), L('shL', 'shR'), L('chest', 'shL'), L('chest', 'shR'), L('pelvis', 'shL'), L('pelvis', 'shR'), L('shL', 'elL'), L('elL', 'haL'), L('shR', 'elR'), L('elR', 'haR'), L('pelvis', 'hipL'), L('pelvis', 'hipR'), L('hipL', 'hipR'), L('chest', 'hipL'), L('chest', 'hipR'), L('hipL', 'knL'), L('knL', 'anL'), L('hipR', 'knR'), L('knR', 'anR'), L('anL', 'toL'), L('anR', 'toR'), L('knL', 'toL'), L('knR', 'toR'), L('head', 'chest')],
      min: [['hipL', 'anL', 0.42], ['hipR', 'anR', 0.42], ['shL', 'haL', 0.2], ['shR', 'haR', 0.2], ['knL', 'knR', 0.16], ['anL', 'anR', 0.14], ['head', 'pelvis', 0.5], ['haL', 'pelvis', 0.22], ['haR', 'pelvis', 0.22], ['knL', 'chest', 0.4], ['knR', 'chest', 0.4]].map(([a, b, d]) => [j[a], j[b], d]) };
  }
  ragdoll(dt, hf) {
    const r = this.rag, q = this.q; if (!r) return; r.acc = Math.min(r.acc + dt, 0.05); const rad = 0.075;
    while (r.acc > 1 / 120) {
      r.acc -= 1 / 120;
      for (let i = 0; i < q.length; i++) { const p = q[i], o = r.prev[i]; _d.subVectors(p, o).multiplyScalar(0.998); if (_d.lengthSq() > 0.06) _d.setLength(0.24); o.copy(p); p.add(_d); p.y -= 11 / 14400; }
      for (let it = 0; it < 6; it++) {
        for (const [a, b, L] of r.links) { _d.subVectors(q[b], q[a]); const l = _d.length() || 1e-5; _d.multiplyScalar((l - L) / l * 0.5); q[a].add(_d); q[b].sub(_d); }
        for (const [a, b, L] of r.min) { _d.subVectors(q[b], q[a]); const l = _d.length() || 1e-5; if (l < L) { _d.multiplyScalar((l - L) / l * 0.5); q[a].add(_d); q[b].sub(_d); } }
      }
      for (let i = 0; i < q.length; i++) { const p = q[i], h = hf.height(p.x, p.z) + rad; if (p.y < h) { p.y = h; const o = r.prev[i]; o.x = lerp(o.x, p.x, 0.16); o.z = lerp(o.z, p.z, 0.16); o.y = lerp(o.y, p.y, 0.7); } }
    }
    for (const n of ['L', 'R']) this.thumb[n].subVectors(q[j.neck], q[j['ha' + n]]).normalize(); this.apply();
  }
}
