// Game mode rules and trick scoring. No rendering here, so tests can drive it.
import { TRICK_POINTS } from './physics.js';
import { clamp } from './util.js';
export const MODES = [
  { id: 'race', name: 'Quick Race', text: 'Six riders, one holeshot. Pick any venue.' },
  { id: 'series', name: 'Championship', text: 'Six rounds, points to the last flag.' },
  { id: 'knockout', name: 'Knockout', text: 'Last place goes out on every buzzer.' },
  { id: 'trial', name: 'Time Trial', text: 'Chase your own ghost.' },
  { id: 'freestyle', name: 'Freestyle', text: 'Two minutes. Tricks, flips, combos.' },
  { id: 'bigair', name: 'Big Air', text: 'Five jumps, distance and style.' },
  { id: 'free', name: 'Free Ride', text: 'No clock. Go anywhere.' },
];
export const RIVAL_MODES = new Set(['race', 'series', 'knockout']);
export const SERIES = ['ironworks', 'redmesa', 'sundown', 'timber', 'saltwind', 'frostline'];
export const POINTS = [25, 20, 16, 13, 11, 10];
export const DIFFICULTY = { Rookie: { skill: 0.05, boost: 0.84 }, Pro: { skill: 0.45, boost: 0.95 }, Legend: { skill: 0.95, boost: 1.03 } };

/** Score one landing. seen: Map of trick name to times already landed this run (repeats fade). */
export function scoreLanding(e, seen) {
  const parts = []; let pts = 0;
  for (const t of e.tricks) { const n = seen.get(t.name) || 0, v = Math.round((TRICK_POINTS[t.name] || 300) * (1 + Math.min(1.2, t.hold) * 0.6) * Math.max(0.25, 1 - n * 0.2) / 10) * 10; pts += v; parts.push(t.name); seen.set(t.name, n + 1); }
  if (e.flips) { const nm = (e.flips > 1 ? ['', '', 'Double ', 'Triple '][Math.min(3, e.flips)] : '') + (e.back ? 'Backflip' : 'Frontflip'), n = seen.get(nm) || 0; pts += Math.round((e.back ? 1200 : 1500) * e.flips ** 1.4 * Math.max(0.3, 1 - n * 0.18) / 10) * 10; parts.push(nm); seen.set(nm, n + 1); }
  if (e.spins) { const nm = `${e.spins * 360} Spin`, n = seen.get(nm) || 0; pts += Math.round(1000 * e.spins ** 1.4 * Math.max(0.3, 1 - n * 0.18) / 10) * 10; parts.push(nm); seen.set(nm, n + 1); }
  const mult = Math.max(1, parts.length), air = e.air > 0.9 ? Math.round((e.air - 0.6) * 22) * 10 : 0; if (e.air > 1.6 && !parts.length) parts.push('Big Air');
  let total = pts * mult + air; if (e.clean && pts) total = Math.round(total * 1.15 / 10) * 10; return { total, parts, mult, clean: e.clean };
}
export const jumpScore = (e, trick) => Math.round(clamp(e.dist, 0, 80) * 22 + clamp(e.peak, 0, 14) * 90 + trick.total);
export const fmt = (t, d = 2) => { if (t == null || !Number.isFinite(t)) return '--'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(d).padStart(d ? 3 + d : 2, '0')}`; };
export const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');
