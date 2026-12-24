// World generation: path sampling, jump profiles, heightfield baking, obstacles. No rendering here.
import { clamp, lerp, smooth, rng, makeNoise } from './util.js';

export class Heightfield {
  constructor(nx, nz, cell) {
    this.nx = nx; this.nz = nz; this.cell = cell;
    this.ox = -nx * cell / 2; this.oz = -nz * cell / 2;
    this.w = nx + 1;
    this.h = new Float32Array((nx + 1) * (nz + 1));
    this.splat = new Uint8Array(this.h.length * 4); // dirt, lateral, vegetation, occlusion
  }
  height(x, z) {
    let fx = (x - this.ox) / this.cell, fz = (z - this.oz) / this.cell;
    fx = clamp(fx, 0, this.nx - 0.001); fz = clamp(fz, 0, this.nz - 0.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * this.w + i, h = this.h;
    // same triangle split as the render mesh, so wheels sit exactly on the drawn surface
    return u + v < 1 ? h[k] + (h[k + 1] - h[k]) * u + (h[k + this.w] - h[k]) * v
      : h[k + this.w + 1] + (h[k + this.w] - h[k + this.w + 1]) * (1 - u) + (h[k + 1] - h[k + this.w + 1]) * (1 - v);
  }
  normal(x, z, out, e = 0.35) {
    const dx = this.height(x - e, z) - this.height(x + e, z), dz = this.height(x, z - e) - this.height(x, z + e);
    const l = 1 / Math.hypot(dx, 2 * e, dz);
    out.x = dx * l; out.y = 2 * e * l; out.z = dz * l; return out;
  }
  splatAt(x, z, c) {
    const i = clamp(Math.round((x - this.ox) / this.cell), 0, this.nx), j = clamp(Math.round((z - this.oz) / this.cell), 0, this.nz);
    return this.splat[(j * this.w + i) * 4 + c] / 255;
  }
}

const DS = 0.5;

function polyPath(v) {
  // rounded polygon: returns dense points and the straight spans
  const P = v.poly, n = P.length, pts = [], spans = [];
  const seg = [];
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
    const ax = a[0] - b[0], az = a[1] - b[1], cx = c[0] - b[0], cz = c[1] - b[1];
    const la = Math.hypot(ax, az), lc = Math.hypot(cx, cz);
    const ua = [ax / la, az / la], uc = [cx / lc, cz / lc];
    const ang = Math.acos(clamp(ua[0] * uc[0] + ua[1] * uc[1], -1, 1));
    const t = b[2] / Math.tan(ang / 2);
    seg.push({ b, ua, uc, t, r: b[2], ang });
  }
  const start = v.startStraight ?? 0;
  for (let q = 0; q < n; q++) {
    const i = (q + start) % n;
    const A = seg[i], B = seg[(i + 1) % n];
    const p0 = [A.b[0] + A.uc[0] * A.t, A.b[1] + A.uc[1] * A.t], p1 = [B.b[0] + B.ua[0] * B.t, B.b[1] + B.ua[1] * B.t];
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), m = Math.max(1, Math.round(L / 0.25));
    const i0 = pts.length;
    for (let k = 0; k < m; k++) pts.push([lerp(p0[0], p1[0], k / m), lerp(p0[1], p1[1], k / m)]);
    spans.push({ i0, i1: pts.length, id: i });
    // arc round corner B
    const bis = [B.ua[0] + B.uc[0], B.ua[1] + B.uc[1]], bl = Math.hypot(...bis), d = B.r / Math.sin(B.ang / 2);
    const cc = [B.b[0] + bis[0] / bl * d, B.b[1] + bis[1] / bl * d];
    let a0 = Math.atan2(p1[1] - cc[1], p1[0] - cc[0]);
    const e = [B.b[0] + B.uc[0] * B.t, B.b[1] + B.uc[1] * B.t];
    let a1 = Math.atan2(e[1] - cc[1], e[0] - cc[0]), da = a1 - a0;
    if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
    const am = Math.max(2, Math.round(Math.abs(da) * B.r / 0.25));
    for (let k = 0; k < am; k++) { const g = a0 + da * k / am; pts.push([cc[0] + Math.cos(g) * B.r, cc[1] + Math.sin(g) * B.r]); }
  }
  return { pts, spans };
}

function splinePath(v) {
  const P = v.pts, n = P.length, pts = [], at = i => v.open ? P[clamp(i, 0, n - 1)] : P[(i + n) % n];
  for (let i = 0; i < (v.open ? n - 1 : n); i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    const m = Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / 0.25);
    for (let k = 0; k < m; k++) {
      const t = k / m, t2 = t * t, t3 = t2 * t;
      const f = q => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3);
      pts.push([f(0), f(1)]);
    }
  }
  return { pts, spans: null };
}

// Jump profiles. Each returns { len, f(x) } where f gives height at distance x into the feature.
const ramp = (x, L, h) => h * Math.pow(clamp(x / L), 1.55);
const land = (x, L, h) => h * (1 - smooth(0, 1, x / L) * 0.35 - 0.65 * clamp(x / L));
const table = (up, flat, down, h) => ({ len: up + flat + down, up, f: x => x < up ? ramp(x, up, h) : x < up + flat ? h : land(x - up - flat, down, h) });
const gapJump = (up, gap, down, h, mid = 0.25) => ({
  len: up + 1 + gap + 1 + down, up,
  f: x => x < up ? ramp(x, up, h) : x < up + 1 ? h : x < up + 1 + gap ? h * (mid + (1 - mid) * Math.pow(Math.abs((x - up - 1) / gap * 2 - 1), 2.2)) : x < up + gap + 2 ? h : land(x - up - gap - 2, down, h),
});
const bumps = (n, pitch, h) => ({ len: n * pitch, f: x => h * Math.pow(Math.sin(Math.PI * x / pitch), 2), slow: true });
const FEATURES = {
  table: k => table(8 * k, 9 * k, 10 * k, 2.5 * k), double: k => gapJump(6.5 * k, 7.5 * k, 9 * k, 2.1 * k), triple: k => gapJump(8 * k, 15 * k, 11 * k, 2.7 * k, 0.35),
  single: k => table(6 * k, 1, 7 * k, 1.6 * k), rollers: k => bumps(3, 8.5 * k, 1.1 * k), whoops: k => bumps(7, 4.4, 0.62),
  finish: k => table(8.5 * k, 10 * k, 11 * k, 2.9 * k), big: k => table(9 * k, 12 * k, 12 * k, 3.9 * k),
};

function buildPath(v, base) {
  const { pts, spans } = v.poly ? polyPath(v) : splinePath(v);
  // resample evenly
  const cum = [0]; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const len = cum[pts.length - (v.open ? 1 : 0)], n = Math.round(len / DS), ds = len / n;
  const F = () => new Float32Array(n), p = { n, ds, len, x: F(), z: F(), y: F(), tx: F(), tz: F(), k: F(), feat: F(), hw: F(), vmax: F(), features: [] };
  for (let i = 0, j = 0; i < n; i++) {
    const s = i * ds; while (cum[j + 1] < s && j < pts.length - 2) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1), a = pts[j], b = pts[(j + 1) % pts.length];
    p.x[i] = lerp(a[0], b[0], t); p.z[i] = lerp(a[1], b[1], t);
  }
  const W = v.open ? i => clamp(i, 0, n - 1) : i => ((i % n) + n) % n; p.wrap = W; p.open = !!v.open;
  for (let i = 0; i < n; i++) { const a = W(i - 2), b = W(i + 2), dx = p.x[b] - p.x[a], dz = p.z[b] - p.z[a], l = Math.hypot(dx, dz); p.tx[i] = dx / l; p.tz[i] = dz / l; }
  const raw = F();
  for (let i = 0; i < n; i++) { const a = W(i - 6), b = W(i + 6); raw[i] = (p.tz[a] * p.tx[b] - p.tx[a] * p.tz[b]) / (12 * ds); } // + = turning left (towards +x when heading +z)
  for (let i = 0; i < n; i++) { let s = 0; for (let k = -8; k <= 8; k++) s += raw[W(i + k)]; p.k[i] = s / 17; }

  // features
  const place = (s, f, type) => {
    p.features.push({ s, len: f.len, type, up: f.up });
    for (let i = Math.floor(s / ds); i <= Math.ceil((s + f.len) / ds); i++) { const x = i * ds - s; if (x >= 0 && x <= f.len) p.feat[W(i)] = Math.max(p.feat[W(i)], f.f(x)); }
  };
  let finishS = 0;
  if (spans) {
    for (const sp of spans) {
      const list = v.straights[sp.id] || []; const s0 = cum[sp.i0], s1 = cum[sp.i1];
      const isStart = list[0] === 'start', items = list.filter(t => t !== 'start').map(t => [t, FEATURES[t](1)]);
      const from = s0 + (isStart ? 32 : 5), to = s1 - 7; let total = items.reduce((a, b) => a + b[1].len, 0);
      while (items.length && total > to - from) total -= items.pop()[1].len;
      const g = (to - from - total) / (items.length + 1); let s = from + Math.min(g, 14);
      for (const [t, f] of items) { place(s, f, t); s += f.len + g; }
      if (isStart) finishS = s0 + 14;
    }
  } else {
    const r = rng(v.seed * 77), mix = v.open ? ['table', 'rollers', 'single', 'whoops', 'table', 'single', 'rollers', 'double'] : ['table', 'double', 'rollers', 'table', 'triple', 'single', 'whoops', 'big'];
    let s = v.open ? len * 0.4 : 48, q = (r() * 8) | 0;
    while (s < len - (v.open ? 200 : 60)) {
      const f = FEATURES[mix[q % 8]](v.open ? 1 : 1.25); let ok = true;
      for (let d = -14; d < f.len + (v.open ? 34 : 20); d += 2) if (Math.abs(p.k[W(Math.round((s + d) / ds))]) > (v.open ? 0.0115 : 0.0125)) { ok = false; break; }
      if (ok) { place(s, f, mix[q % 8]); s += f.len + (v.open ? 80 : 34) + r() * 30; q++; } else s += 4;
    }
    finishS = v.open ? 34 : 16;
  }
  p.finishS = finishS; p.goalS = v.open ? len - 60 : finishS + len; p.lap = p.goalS - finishS; // metres from start line to finish line
  // widths and elevation
  for (let i = 0; i < n; i++) p.hw[i] = v.width / 2 * (1 + clamp(Math.abs(p.k[i]) * 5, 0, 0.22));
  if (v.kind === 'outdoor') {
    let y = F(); for (let i = 0; i < n; i++) y[i] = base(p.x[i], p.z[i]);
    for (let pass = 0; pass < 3; pass++) { const R = Math.round(16 / ds), o = F(); let s = 0; for (let k = -R; k <= R; k++) s += y[W(k)]; for (let i = 0; i < n; i++) { o[i] = s / (2 * R + 1); s += y[W(i + R + 1)] - y[W(i - R)]; } y = o; }
    p.y.set(y); if (v.open) climbProfile(p, v);
  }
  // speed hints for the AI: corner limit, then a braking pass
  for (let i = 0; i < n; i++) p.vmax[i] = clamp(Math.sqrt(12.5 * (p.grip ? p.grip[i] : v.grip || 1) / Math.max(Math.abs(p.k[i]), 0.004)), 8, 34);
  for (const f of p.features) if (f.type === 'whoops' || f.type === 'rollers') for (let s = f.s - 2; s < f.s + f.len; s += ds) { const i = W(Math.round(s / ds)); p.vmax[i] = Math.min(p.vmax[i], f.type === 'whoops' ? 14 : 16); }
  if (v.open) for (let i = 0; i < n; i++) p.vmax[i] = Math.min(p.vmax[i], Math.max(0.6, Math.sqrt(2 * 5 * Math.max(0, len - 12 - i * ds)))); // roll to a stop on the summit
  for (let pass = 0; pass < 2; pass++) for (let i = n - 1; i >= 0; i--) p.vmax[i] = Math.min(p.vmax[i], Math.sqrt(p.vmax[W(i + 1)] ** 2 + 2 * 8 * ds));
  p.nearest = (x, z, hint = -1, span = 24) => {
    let best = 1e9, bi = 0;
    if (hint >= 0) { for (let k = -span; k <= span; k++) { const i = W(hint + k), d = (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2; if (d < best) { best = d; bi = i; } } }
    else for (let i = 0; i < n; i += 2) { const d = (p.x[i] - x) ** 2 + (p.z[i] - z) ** 2; if (d < best) { best = d; bi = i; } }
    return bi;
  };
  // signed lateral offset, + = left of travel
  p.lateral = (i, x, z) => (x - p.x[i]) * p.tz[i] - (z - p.z[i]) * p.tx[i];
  return p;
}

/** Road height for a point-to-point climb: always uphill, eased over hairpins, level at the start and the summit. */
function climbProfile(p, v) {
  const { n, ds } = p, y0 = p.y[0], rise = v.rise; let sum = 0;
  for (let i = 0; i < n; i++) { const at = i * ds; sum += (1 + 0.22 * Math.sin(at / 63)) * smooth(25, 110, at) * smooth(p.len - 25, p.len - 110, at); p.y[i] = sum; }
  for (let i = 0; i < n; i++) p.y[i] = y0 + p.y[i] / sum * rise;
  p.y0 = p.y[Math.round(p.finishS / ds)]; p.y1 = p.y[Math.round(p.goalS / ds)]; p.grip = new Float32Array(n);
  for (let i = 0; i < n; i++) p.grip[i] = surfaceGrip(v, (p.y[i] - p.y0) / (p.y1 - p.y0));
}
/** Pavement, dirt and snow weights at a share h of the climb. */
export function surfaceAt(v, h, out) { const [a, b] = v.zones; out.snow = smooth(b - 0.012, b + 0.03, h); out.pave = 1 - smooth(a - 0.004, a + 0.008, h); out.dirt = Math.max(0, 1 - out.snow - out.pave); return out; }
const sf = {}, surfaceGrip = (v, h) => { surfaceAt(v, h, sf); return sf.pave * 1.14 + sf.dirt + sf.snow * 0.76; };

function makeBase(v, N) {
  if (v.kind === 'stadium') return () => 0;
  const far = (x, z, a, start = 330) => { const r = Math.hypot(x, z), m = smooth(start, 1100, r); return m > 0 ? m * a * (0.35 + N.ridge(x * 0.0016 + 5, z * 0.0016 - 3, 5)) : 0; };
  switch (v.biome) {
    case 'desert': return (x, z) => {
      const low = N.fbm(x * 0.006, z * 0.006, 4) * 9 + N.fbm(x * 0.03, z * 0.03, 3) * 1.1;
      const m = N.fbm(x * 0.0042 + 40, z * 0.0042 + 7, 3) + N(x * 0.03, z * 0.03) * 0.05 + smooth(300, 700, Math.hypot(x, z)) * 0.3;
      const cap = 30 + 24 * N(x * 0.0035 + 9, z * 0.0035);
      const mesa = (smooth(0.2, 0.235, m) * 0.55 + smooth(0.27, 0.3, m) * 0.45) * cap + smooth(0.05, 0.2, m) * 7;
      return low + mesa + far(x, z, 60, 500);
    };
    case 'alpine': return (x, z) => {
      const r = Math.hypot(x, z), rough = N.fbm(x * 0.012, z * 0.012, 5) * 17 * smooth(20, 110, r) + N.fbm(x * 0.05, z * 0.05, 3) * 2.2;
      const cone = 236 * (1 - smooth(-60, 430, r)) ** 1.1 + 14 * N(x * 0.006, z * 0.006);
      return cone + rough + N.fbm(x * 0.003, z * 0.003, 4) * 26 * smooth(330, 700, r) + far(x, z, 260, 700);
    };
    case 'forest': return (x, z) => N.fbm(x * 0.0052, z * 0.0052, 5) * 21 + N.fbm(x * 0.028, z * 0.028, 3) * 1.6 + far(x, z, 210);
    case 'dunes': return (x, z) => {
      const wx = x + N(x * 0.01, z * 0.01) * 26, wz = z + N(x * 0.012 + 9, z * 0.012) * 20;
      const saw = t => { t -= Math.floor(t); return t < 0.68 ? smooth(0, 0.68, t) : 1 - smooth(0.68, 1, t); };
      const d = saw((wx * 0.8 + wz * 0.35) / 62) * (4.5 + 4 * N(x * 0.007, z * 0.007 + 30)) + saw((wx * 0.5 - wz * 0.9) / 31) * 1.5;
      const land = 7 + N.fbm(x * 0.005, z * 0.005, 3) * 6 + d;
      const sea = smooth(230, 330, x + N(z * 0.01, 3) * 22);
      return lerp(land, -5, sea) + far(x, z, 45, 420) * (1 - sea);
    };
    default: return (x, z) => N.fbm(x * 0.0046, z * 0.0046, 5) * 28 + N.fbm(x * 0.024, z * 0.024, 3) * 1.5 + far(x, z, 330);
  }
}

export function buildWorld(v) {
  const N = makeNoise(v.seed), base = makeBase(v, N), path = buildPath(v, base), outdoor = v.kind === 'outdoor';
  const hf = outdoor ? new Heightfield(768, 768, 1) : new Heightfield(448, 320, 0.5);
  const { w, nx, nz, cell, ox, oz } = hf, total = hf.h.length;
  const near = new Float32Array(total).fill(1e9), idx = new Int32Array(total).fill(-1);
  const R = path.open ? 64 : v.width / 2 + (outdoor ? 26 : 9);
  for (let i = 0; i < path.n; i++) {
    const px = path.x[i], pz = path.z[i];
    const i0 = Math.max(0, Math.floor((px - R - ox) / cell)), i1 = Math.min(nx, Math.ceil((px + R - ox) / cell)), j0 = Math.max(0, Math.floor((pz - R - oz) / cell)), j1 = Math.min(nz, Math.ceil((pz + R - oz) / cell));
    if (i % (outdoor ? 2 : 1)) continue;
    for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) { const dx = ox + k * cell - px, dz = oz + j * cell - pz, d = dx * dx + dz * dz, q = j * w + k; if (d < near[q]) { near[q] = d; idx[q] = i; } }
  }
  // Switchbacks run close together, so between them the ground follows a distance-weighted mix of every nearby stretch of road.
  let mixY = null, mixW = null;
  if (path.open) {
    mixY = new Float32Array(total); mixW = new Float32Array(total);
    for (let i = 0; i < path.n; i += 8) { const px = path.x[i], pz = path.z[i], i0 = Math.max(0, Math.floor((px - R - ox) / cell)), i1 = Math.min(nx, Math.ceil((px + R - ox) / cell)), j0 = Math.max(0, Math.floor((pz - R - oz) / cell)), j1 = Math.min(nz, Math.ceil((pz + R - oz) / cell)); for (let j = j0; j <= j1; j++) for (let k = i0; k <= i1; k++) { const dx = ox + k * cell - px, dz = oz + j * cell - pz, d = dx * dx + dz * dz + 4; if (d > R * R) continue; const q = j * w + k, t = (1 / d - 1 / (R * R)) ** 2; mixW[q] += t; mixY[q] += t * path.y[i]; } }
  }
  const ramps = v.ramps || (path.open ? [] : null) || [];
  if (outdoor) { // free-ride kickers away from the race line
    const r = rng(v.seed * 5); let tries = 0;
    while (ramps.length < 14 && tries++ < 600 && !v.ramps && !path.open) {
      const x = (r() - 0.5) * 600, z = (r() - 0.5) * 600, a = r() * 6.28; let ok = base(x, z) > 2 || v.biome !== 'dunes';
      for (let t = -10; ok && t < 70; t += 6) { const qx = x + Math.sin(a) * t, qz = z + Math.cos(a) * t, i = path.nearest(qx, qz); if (Math.hypot(path.x[i] - qx, path.z[i] - qz) < 24 || Math.abs(qx) > 335 || Math.abs(qz) > 335 || Math.abs(base(qx, qz) - base(x, z)) > 5) ok = false; }
      if (ok) ramps.push({ x, z, a, w: 8, up: 10, h: 3.4, gap: 12, down: 14 });
    }
  }
  const rampH = (x, z) => {
    let best = 0, dirt = 0;
    for (const r of ramps) {
      const s = Math.sin(r.a), c = Math.cos(r.a), dx = x - r.x, dz = z - r.z, f = dx * s + dz * c, l = Math.abs(dx * c - dz * s), L = r.up + r.gap + r.down;
      if (f < -4 || f > L + 4 || l > r.w) continue;
      const side = 1 - smooth(r.w / 2, r.w / 2 + 2.2, l);
      const h = f < 0 ? 0 : f < r.up ? ramp(f, r.up, r.h) : f < r.up + r.gap ? r.h * 0.94 : f < L ? r.h * 0.94 * (1 - (f - r.up - r.gap) / r.down) : 0;
      best = Math.max(best, h * side); dirt = Math.max(dirt, side * smooth(-4, 0, f) * (1 - smooth(L, L + 4, f)));
    }
    rampH.dirt = dirt; return best;
  };
  for (let j = 0; j <= nz; j++) for (let k = 0; k <= nx; k++) {
    const q = j * w + k, x = ox + k * cell, z = oz + j * cell; let h = base(x, z), dirt = 0, lat = 0.5, veg = 1;
    const i = idx[q];
    if (i >= 0) {
      const d = path.lateral(i, x, z), ad = Math.sqrt(near[q]), hw = path.hw[i], kk = path.k[i];
      const fl = path.open ? smooth(R - 2, hw + 14, ad) : outdoor ? smooth(hw + 26, hw + 2, ad) : 1;
      const wob = N(x * 0.45, z * 0.45) * 0.05 + N(x * 0.13, z * 0.13) * 0.09;
      const edge = 1 - smooth(hw - 0.4, hw + 2.1, ad);
      const pv = path.open ? 1 - surfaceAt(v, (path.y[i] - path.y0) / (path.y1 - path.y0), sf).pave : 1; // pavement is smooth, with no berms or groove
      let road = path.y[i]; if (mixY && mixW[q] > 0) road = lerp(road, mixY[q] / mixW[q], smooth(hw + 1, hw + 7, ad));
      let t = road + path.feat[i] * edge + wob * edge * (0.12 + 0.88 * pv);
      // berm on the outside of corners, plus a small shoulder both sides
      const out = -Math.sign(kk) * d, b = clamp(Math.abs(kk) * 22, 0, 1);
      t += pv * b * 1.75 * smooth(hw * 0.25, hw + 0.4, out) * (1 - smooth(hw + 0.9, hw + 3.2, out));
      t += pv * 0.16 * smooth(hw - 0.8, hw + 0.4, ad) * (1 - smooth(hw + 0.6, hw + 2.2, ad));
      // worn racing groove
      t -= pv * 0.07 * (1 - smooth(0, hw * 0.55, Math.abs(d + Math.sign(kk) * hw * 0.2 * b)));
      h = lerp(h, t, fl);
      dirt = 1 - smooth(hw - 0.3, hw + 1.5, ad); lat = clamp(d / (hw * 2) + 0.5); veg = smooth(hw + 0.8, hw + 5, ad);
    }
    if (!outdoor) { dirt = Math.max(dirt, 0.25 + 0.2 * N(x * 0.08, z * 0.08)); h += N(x * 0.3, z * 0.3) * 0.03; veg = 0; }
    if (ramps.length) { const rh = rampH(x, z); if (rh > 0) { h += rh; } if (rampH.dirt > 0) { dirt = Math.max(dirt, rampH.dirt); veg *= 1 - rampH.dirt; } }
    hf.h[q] = h;
    hf.splat[q * 4] = clamp(dirt) * 255; hf.splat[q * 4 + 1] = lat * 255; hf.splat[q * 4 + 2] = veg * 255;
  }
  // cheap occlusion from local curvature
  for (let j = 0; j <= nz; j++) for (let k = 0; k <= nx; k++) {
    const q = j * w + k, a = 3; const g = (jj, kk) => hf.h[clamp(jj, 0, nz) * w + clamp(kk, 0, nx)];
    const c = (g(j - a, k) + g(j + a, k) + g(j, k - a) + g(j, k + a)) / 4 - hf.h[q];
    hf.splat[q * 4 + 3] = clamp(0.8 - c * 0.45 / cell ** 0.5, 0.25, 1) * 255;
  }
  const climbOf = y => (y - path.y0) / (path.y1 - path.y0);
  for (let i = 0; i < path.n; i++) path.y[i] = hf.height(path.x[i], path.z[i]);
  if (path.open) { path.y0 = path.y[path.wrap(Math.round(path.finishS / path.ds))]; path.y1 = path.y[path.wrap(Math.round(path.goalS / path.ds))]; }

  const world = { venue: v, path, hf, base, noise: N, ramps, outdoor, grip: v.grip || 1, props: [], hash: new Map() };
  world.climb = path.open ? climbOf : null; world.gripAt = path.open ? y => surfaceGrip(v, climbOf(y)) : () => world.grip;
  world.bounds = outdoor ? { hx: 352, hz: 352 } : { hx: v.floor[0], hz: v.floor[1] };
  if (outdoor) scatter(world);
  for (const o of world.props) if (o.r) { const key = ((o.x + 512) >> 3) * 4096 + ((o.z + 512) >> 3); (world.hash.get(key) || world.hash.set(key, []).get(key)).push(o); }
  world.near = (x, z, fn) => { const a = (x + 512) >> 3, b = (z + 512) >> 3; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = world.hash.get((a + i) * 4096 + b + j); if (l) for (const o of l) fn(o); } };
  /** Grid slot i of n on the start line. */
  world.gridSlot = (i, n) => {
    const s = path.finishS - 9, k = path.wrap(Math.round(s / path.ds)), off = ((n - 1) / 2 - i) * Math.min(1.75, (path.hw[k] * 2 - 1.6) / n);
    const x = path.x[k] + path.tz[k] * off, z = path.z[k] - path.tx[k] * off;
    return { x, z, y: hf.height(x, z), yaw: Math.atan2(path.tx[k], path.tz[k]), k };
  };
  return world;
}

function scatter(w) {
  const { venue: v, path, hf, noise: N } = w, r = rng(v.seed * 13), n = { x: 0, y: 0, z: 0 };
  const add = (count, kind, clear, test, make) => {
    for (let i = 0; i < count; i++) {
      const x = (r() - 0.5) * 752, z = (r() - 0.5) * 752;
      if (hf.splatAt(x, z, 2) < 0.98 || hf.splatAt(x, z, 0) > 0.05) continue;
      hf.normal(x, z, n, 1.5); const y = hf.height(x, z); if (!test(x, y, z, n)) continue;
      const pi = path.nearest(x, z), d = Math.hypot(path.x[pi] - x, path.z[pi] - z); if (d < path.hw[pi] + clear) continue;
      w.props.push({ kind, x, y, z, rot: r() * 6.28, ...make(r, d) });
    }
  };
  if (v.biome === 'forest') {
    add(5200, 'pine', 4.5, (x, y, z, n) => n.y > 0.8 && N(x * 0.012, z * 0.012) + r() * 0.8 > 0.12, r => { const s = 0.7 + r() * 0.75; return { s, r: 0.32 * s }; });
    add(900, 'leafy', 5, (x, y, z, n) => n.y > 0.86 && N(x * 0.012 + 50, z * 0.012) > 0.05, r => { const s = 0.7 + r() * 0.6; return { s, r: 0.3 * s }; });
    add(700, 'rock', 2.5, (x, y, z, n) => n.y > 0.7, r => { const s = 0.3 + r() ** 3 * 2.2; return { s, r: s > 0.7 ? s * 0.75 : 0 }; });
    add(1700, 'bush', 1.4, (x, y, z, n) => n.y > 0.8, r => ({ s: 0.5 + r() * 0.8 }));
  } else if (v.biome === 'alpine') { // pines thin out to a treeline, then bare rock, then snow
    const line = (x, z) => 0.42 + N(x * 0.01, z * 0.01) * 0.12;
    add(6500, 'pine', 4.5, (x, y, z, n) => n.y > 0.68 && w.climb(y) + r() * 0.25 < line(x, z), r => { const s = 0.7 + r() * 0.75; return { s, r: 0.32 * s }; });
    add(1500, 'snowpine', 4.5, (x, y, z, n) => { const c = w.climb(y); return n.y > 0.66 && c > 0.5 && c + r() * 0.2 < 0.8; }, r => { const s = 0.45 + r() * 0.5; return { s, r: 0.32 * s }; });
    add(1100, 'bush', 1.4, (x, y, z, n) => n.y > 0.72 && w.climb(y) < line(x, z) + 0.06, r => ({ s: 0.5 + r() * 0.7 }));
    add(2000, 'rock', 2.8, (x, y, z, n) => n.y > 0.5 && r() < 0.25 + w.climb(y), r => { const s = 0.3 + r() ** 3 * 3; return { s, r: s > 0.7 ? s * 0.75 : 0 }; });
  } else if (v.biome === 'desert') {
    add(900, 'cactus', 3, (x, y, z, n) => n.y > 0.9, r => { const s = 0.7 + r() * 0.7; return { s, r: 0.28 * s }; });
    add(1500, 'rock', 2.5, (x, y, z, n) => n.y > 0.55, r => { const s = 0.3 + r() ** 3 * 3.4; return { s, r: s > 0.7 ? s * 0.75 : 0 }; });
    add(3200, 'scrub', 1.2, (x, y, z, n) => n.y > 0.8, r => ({ s: 0.5 + r() * 0.8 }));
  } else if (v.biome === 'dunes') {
    add(1500, 'dunegrass', 1.5, (x, y, z, n) => y > 1.6 && N(x * 0.02, z * 0.02) > 0, r => ({ s: 0.7 + r() * 0.8 }));
    add(260, 'palm', 4, (x, y, z, n) => y > 1.6 && n.y > 0.9 && N(x * 0.011 + 7, z * 0.011) > 0.02, r => { const s = 0.8 + r() * 0.5; return { s, r: 0.24 }; });
    add(160, 'rock', 3, (x, y) => y < 6, r => { const s = 0.5 + r() ** 2 * 2.2; return { s, r: s > 0.7 ? s * 0.75 : 0 }; });
  } else {
    add(3600, 'snowpine', 4.5, (x, y, z, n) => n.y > 0.78 && N(x * 0.011, z * 0.011) + r() * 0.7 > 0.18, r => { const s = 0.65 + r() * 0.8; return { s, r: 0.32 * s }; });
    add(700, 'rock', 2.5, (x, y, z, n) => n.y > 0.6, r => { const s = 0.4 + r() ** 3 * 3; return { s, r: s > 0.7 ? s * 0.75 : 0 }; });
  }
}
