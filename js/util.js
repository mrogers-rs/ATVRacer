export const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const angleDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Seeded 2D gradient noise in roughly [-1, 1], with fbm and ridged variants. */
export function makeNoise(seed) {
  const r = rng(seed), P = new Uint8Array(512), gx = new Float32Array(256), gy = new Float32Array(256);
  for (let i = 0; i < 256; i++) { P[i] = i; const a = r() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0, t = P[i]; P[i] = P[j]; P[j] = t; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const n = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, X = xi & 255, Y = yi & 255;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = P[P[X] + Y], b = P[P[X + 1] + Y], c = P[P[X] + Y + 1], d = P[P[X + 1] + Y + 1];
    const p = gx[a] * fx + gy[a] * fy, q = gx[b] * (fx - 1) + gy[b] * fy;
    const s = gx[c] * fx + gy[c] * (fy - 1), t = gx[d] * (fx - 1) + gy[d] * (fy - 1);
    const m = p + (q - p) * u, o = s + (t - s) * u;
    return (m + (o - m) * v) * 1.5;
  };
  n.fbm = (x, y, oct = 4, gain = 0.5) => { let a = 1, f = 1, s = 0, w = 0; for (let i = 0; i < oct; i++) { s += a * n(x * f + i * 17.3, y * f - i * 9.1); w += a; a *= gain; f *= 2.03; } return s / w; };
  n.ridge = (x, y, oct = 4) => { let a = 1, f = 1, s = 0, w = 0, prev = 1; for (let i = 0; i < oct; i++) { let v = 1 - Math.abs(n(x * f + i * 31.7, y * f + i * 11.9)); v *= v; s += a * v * prev; w += a; prev = v; a *= 0.5; f *= 2.1; } return s / w; };
  return n;
}
