// Offline engine synthesis: combustion pulses through an exhaust waveguide, muffler and body resonances.
// Pure functions on Float32Array so they can run in Node tests as well as the browser.
import { rng } from './util.js';

const TYPES = {
  // fire: firing angles in degrees within one cycle; cyc: crank revs per cycle; pipe: seconds of round trip; bright: muffler cutoff
  single: { fire: [0], cyc: 2, pipe: 0.0062, refl: -0.62, bright: 2300, crack: 0.55, body: [92, 185, 410], whine: 0.05 },
  vtwin: { fire: [0, 270], cyc: 2, pipe: 0.0074, refl: -0.58, bright: 1700, crack: 0.42, body: [70, 140, 330], whine: 0.04 },
  twostroke: { fire: [0], cyc: 1, pipe: 0.0041, refl: -0.72, bright: 4300, crack: 0.8, body: [210, 520, 1150], whine: 0.1 },
};

/** One seamless loop at a fixed crank speed. load 1 = on throttle, 0 = overrun. */
export function engineLoop(type, rpm, load, tone, sr, seed = 1) {
  const T = TYPES[type], r = rng(seed), cycle = 60 / rpm * T.cyc, cycles = Math.max(6, Math.round(1.1 / cycle)), n = Math.round(cycles * cycle * sr), x = new Float32Array(n), per = n / cycles, hi = rpm / 9000;
  for (let c = 0; c < cycles; c++) for (const f of T.fire) {
    const miss = load < 0.5 && r() < 0.3 ? 0.25 : 1, amp = (0.82 + r() * 0.36) * miss, at = Math.round((c + f / (360 * T.cyc)) * per + (r() - 0.5) * per * 0.012);
    const tau = (0.0011 + 0.0012 * (1 - hi)) * sr / tone, len = Math.round(tau * 9); // blowdown pulse: fast rise, exponential tail, turbulent hiss on top
    for (let i = 0; i < len; i++) { const k = (at + i + n) % n, e = Math.exp(-i / tau), a = 1 - Math.exp(-i / (0.00013 * sr)); x[k] += amp * a * e * (1 + (r() * 2 - 1) * T.crack * (0.5 + load * 0.7)); }
    if (!load && r() < 0.16) { const p = Math.round(at + per * (0.3 + r() * 0.4)), L = Math.round(0.004 * sr); for (let i = 0; i < L; i++) x[(p + i) % n] += (r() * 2 - 1) * Math.exp(-i / (L * 0.25)) * 0.9; } // overrun pops
  }
  let m = 0; for (const v of x) m += v; m /= n; for (let i = 0; i < n; i++) x[i] -= m;
  // exhaust pipe: comb with an inverted, damped reflection (two passes so the loop closes)
  const D = Math.max(8, Math.round(T.pipe * sr / tone)), y = new Float32Array(n); let lp = 0; for (let p = 0; p < 3; p++) for (let i = 0; i < n; i++) { const b = y[(i - D + n) % n]; lp += (b - lp) * 0.42; y[i] = x[i] + T.refl * lp; }
  const out = new Float32Array(n), biq = (src, f, q, g, type) => { const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, al = Math.sin(w) / (2 * q), cs = Math.cos(w), a0 = 1 + al; let b0, b1, b2; if (type === 'lp') { b0 = b2 = (1 - cs) / 2; b1 = 1 - cs; } else if (type === 'hp') { b0 = b2 = (1 + cs) / 2; b1 = -1 - cs; } else { b0 = al; b1 = 0; b2 = -al; } let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const o = new Float32Array(n); for (let p = 0; p < 2; p++) for (let i = 0; i < n; i++) { const v = (b0 * src[i] + b1 * x1 + b2 * x2 + 2 * cs * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = src[i]; y2 = y1; y1 = v; o[i] = v * g; } return o; };
  const cut = T.bright * tone * (0.55 + 0.75 * hi) * (load ? 1.25 : 0.6), main = biq(biq(y, cut, 0.75, 1, 'lp'), 85 * tone, 0.7, 0.8, 'hp'); for (let i = 0; i < n; i++) out[i] += main[i];
  T.body.forEach((f, k) => { const b = biq(y, f * tone, 3.2, [0.6, 0.7, 0.6][k], 'bp'); for (let i = 0; i < n; i++) out[i] += b[i]; });
  for (const [f, q, g] of [[820, 0.9, 1.5], [1900, 0.8, 1.35], [3800, 0.8, 0.8]]) { const b = biq(y, f * tone, q, g * (load ? 1 : 0.55), 'bp'); for (let i = 0; i < n; i++) out[i] += b[i]; } // presence, so it carries on phone speakers
  // intake roar tied to the cycle, plus gear and valvetrain whine at whole harmonics so the loop stays seamless
  const nz = new Float32Array(n).map(() => r() * 2 - 1), ro = biq(nz, 620 * tone + hi * 700, 1.1, 1, 'bp'), hiss = biq(nz, 3600, 0.9, 1, 'bp'), g1 = cycles * Math.round(T.cyc * 13), g2 = cycles * Math.round(T.cyc * 21);
  for (let i = 0; i < n; i++) { const ph = i / per % 1, suck = 0.35 + 0.65 * Math.max(0, Math.sin(ph * 2 * Math.PI)); out[i] += ro[i] * suck * (0.12 + 0.5 * load) * (0.4 + hi) + hiss[i] * 0.05 * (0.4 + hi) + T.whine * hi * (Math.sin(2 * Math.PI * g1 * i / n) * 0.5 + Math.sin(2 * Math.PI * g2 * i / n) * 0.3); }
  let rms = 0; for (const v of out) rms += v * v; rms = Math.sqrt(rms / n) || 1; const g = 0.27 / rms; for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * g * (load ? 1.35 : 1)) * 0.85; return out;
}

/** Turn a short engine loop into a long one that never settles into a pattern.
 *  d holds `cycles` firing cycles. Short runs of them are re-ordered, joined in step where they match best, then levelled. */
export function unloop(d, cycles, sec, sr, seed = 1) {
  const n = d.length, C = n / cycles, T = Math.max(cycles, Math.round(sec * sr / C)), L = Math.round(T * C), out = new Float32Array(L), X = Math.round(C * 0.5); let a = seed >>> 0;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const at = c => Math.round((((c % cycles) + cycles) % cycles) * C);
  const match = (p, q) => { const i0 = at(p), j0 = at(q); let xy = 0, xx = 1e-9, yy = 1e-9; for (let i = 0; i < X; i += 3) { const x = d[(i0 + i) % n], y = d[(j0 + i) % n]; xy += x * y; xx += x * x; yy += y * y; } return xy / Math.sqrt(xx * yy); };
  let src = 0, pos = 0;
  while (pos < T) {
    let run = 4 + (r() * 8 | 0); if (T - pos - run < 4) run = T - pos; const i0 = at(src), o0 = Math.round(pos * C), len = Math.round((pos + run) * C) - o0;
    for (let i = 0; i < len + X; i++) out[(o0 + i) % L] += d[(i0 + i) % n] * (i < X ? i / X : i >= len ? 1 - (i - len) / X : 1);
    pos += run; const end = src + run; let best = -2, pick = end; if (T - pos > 0) for (let t = 0; t < 7; t++) { const q = r() * cycles | 0; if (Math.abs(q - (end % cycles)) < 2) continue; const m = match(end, q) + (T - pos < 12 ? match(q + T - pos, 0) * 0.5 : 0); if (m > best) { best = m; pick = q; } } src = pick;
  }
  // level slow swells so nothing marks the place where it starts again
  const W = Math.round(Math.max(0.07 * sr, C * 4)), H = W >> 1; let s = 0, tot = 0; const env = new Float32Array(L); for (let i = 0; i < L; i++) tot += out[i] * out[i]; for (let i = -H; i < H; i++) s += out[(i + L) % L] ** 2; for (let i = 0; i < L; i++) { env[i] = Math.sqrt(Math.max(s, 1e-9) / (2 * H)); s += out[(i + H) % L] ** 2 - out[(i - H + L) % L] ** 2; }
  const mean = Math.sqrt(tot / L); let src2 = 0; for (let i = 0; i < n; i++) src2 += d[i] * d[i]; const target = Math.sqrt(src2 / n); for (let i = 0; i < L; i++) out[i] *= target / mean * Math.min(1.6, Math.max(0.6, mean / env[i])); return out;
}
