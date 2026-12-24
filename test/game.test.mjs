import test from 'node:test';
import assert from 'node:assert/strict';
import { VENUES, venueById } from '../public/js/venues.js';
import { buildWorld, surfaceAt } from '../public/js/world.js';
import { Vehicle, Driver, collide, STEP } from '../public/js/physics.js';
import { ATVS } from '../public/js/specs.js';
import { scoreLanding, jumpScore, fmt, ordinal, SERIES } from '../public/js/modes.js';

for (const venue of VENUES.filter(v => !v.open)) test(`rivals can lap ${venue.name}`, () => {
  const w = buildWorld(venue), P = w.path, n = 4, rs = [];
  for (let i = 0; i < n; i++) { const v = new Vehicle(ATVS[i], w), s = w.gridSlot(i, n); v.reset(s.x, s.z, s.yaw, s.k); v.ai = true; rs.push({ v, d: new Driver(0.5, i + 1), prog: 0, crashes: 0 }); }
  const vs = rs.map(r => r.v); let t = 0;
  while (t < 170 && rs.some(r => r.prog < P.len)) {
    for (const r of rs) r.d.drive(r.v, vs, t, 0.95);
    for (let q = 0; q < 4; q++) { for (const v of vs) v.step(STEP); for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) collide(vs[i], vs[j]); t += STEP; }
    for (const r of rs) { const k = P.nearest(r.v.p.x, r.v.p.z, r.v.k); let d = k - r.v.k; if (d > P.n / 2) d -= P.n; if (d < -P.n / 2) d += P.n; r.prog += d * P.ds; r.v.k = k; for (const e of r.v.events) if (e.type === 'crash') r.crashes++; r.v.events.length = 0; assert.ok(Number.isFinite(r.v.p.x + r.v.p.y + r.v.p.z)); if (r.v.crashed > 2) { r.v.reset(P.x[k], P.z[k], Math.atan2(P.tx[k], P.tz[k]), k); } }
  }
  for (const r of rs) { assert.ok(r.prog >= P.len, `finished a lap (${r.prog | 0} of ${P.len | 0} m)`); assert.ok(r.crashes <= 1, `${r.crashes} crashes`); }
});

test("Pike's Peak climbs from pavement to dirt to snow in about three minutes", () => {
  const v0 = venueById('pikespeak'), w = buildWorld(v0), P = w.path, seen = [], v = new Vehicle(ATVS[0], w), s = w.gridSlot(0, 1), d = new Driver(0.45, 1); let t = 0, crashes = 0;
  assert.equal(v0.alt[1] - v0.alt[0], 10000); for (let i = 200; i < P.n - 200; i += 40) assert.ok(P.y[i] > P.y[i - 80] - 3.2, 'no real downhill');
  v.reset(s.x, s.z, s.yaw, s.k); v.ai = true;
  while (t < 260 && v.k * P.ds < P.goalS) { d.drive(v, [], t, 0.95); v.step(STEP); v.step(STEP); t += STEP * 2; v.k = P.nearest(v.p.x, v.p.z, v.k); for (const e of v.events) if (e.type === 'crash') crashes++; v.events.length = 0; const g = surfaceAt(v0, w.climb(P.y[v.k]), {}), n = g.pave > 0.9 ? 'pavement' : g.snow > 0.9 ? 'snow' : g.dirt > 0.9 ? 'dirt' : null; if (n && !seen.includes(n)) seen.push(n); }
  assert.deepEqual(seen, ['pavement', 'dirt', 'snow']); assert.ok(t > 160 && t < 205, `${t | 0} seconds`); assert.equal(crashes, 0);
});

function jump(input, stop = Infinity) { // hit the first kicker at Skyline flat out, then hold the input
  const w = buildWorld(venueById('skyline')), r = w.ramps[0], v = new Vehicle(ATVS[0], w); v.reset(r.x - Math.sin(r.yaw) * 34, r.z - Math.cos(r.yaw) * 34, r.yaw); v.input.gas = 1;
  for (let i = 0; i < 1200 && v.air < 0.12; i++) v.step(STEP); assert.ok(v.air >= 0.12, 'left the ramp'); v.events.length = 0; v.input.gas = 0; v.step(STEP);
  for (let i = 0; i < 700; i++) { Object.assign(v.input, i * STEP < stop && Math.abs(v.flip) < 5.4 ? input : { steer: 0, lean: 0, gas: 0, brake: 0 }); v.step(STEP); const e = v.events.find(q => q.type === 'land' || q.type === 'crash'); if (e) return e; }
  throw new Error('never came down');
}
test('a level jump lands clean', () => { const e = jump({}, 0); assert.equal(e.type, 'land'); assert.equal(e.flips, 0); assert.ok(e.dist > 15); });
test('holding back does a backflip', () => { const e = jump({ lean: -1 }); assert.equal(e.type, 'land'); assert.equal(e.flips, 1); assert.equal(e.back, true); });
test('a light or brief pull only trims the nose', () => { for (const e of [jump({ lean: -0.7 }), jump({ lean: 0.7 }), jump({ lean: -1 }, 0.3)]) { assert.equal(e.type, 'land'); assert.equal(e.flips, 0); } });
test('a steering jab settles back onto the track', () => {
  const w = buildWorld(venueById('redmesa')), P = w.path, v = new Vehicle(ATVS[0], w), s = w.gridSlot(0, 1); v.reset(s.x, s.z, s.yaw, s.k); v.assist = true; v.v.copy(v.fwd).multiplyScalar(15);
  for (let t = 0; t < 2.5; t += STEP) { v.input.gas = 0.4; v.input.steer = t > 0.2 && t < 0.6 ? 1 : 0; v.step(STEP); v.k = P.nearest(v.p.x, v.p.z, v.k); }
  assert.ok(Math.abs(P.lateral(v.k, v.p.x, v.p.z)) < P.hw[v.k], 'still on the track');
});
test('the quad is too heavy to whip round on a short push', () => { const e = jump({ steer: 1 }, 0.5); assert.equal(e.type, 'land'); assert.equal(e.spins, 0); });
test('half a flip ends on your head', () => assert.equal(jump({ lean: -1 }, 0.95).type, 'crash'));
test('gas plus stick up in the air is a Superman, and must be released to land', () => { const e = jump({ lean: 1, gas: 1 }, 0.6); assert.equal(e.type, 'land'); assert.equal(e.tricks[0].name, 'Superman'); assert.equal(jump({ lean: 1, gas: 1 }).type, 'crash'); });
test('combos multiply and repeats fade', () => { const e = { tricks: [{ name: 'Superman', hold: 0.5 }], flips: 1, back: true, spins: 0, air: 2, clean: true, dist: 30, peak: 7 }, seen = new Map(), a = scoreLanding(e, seen), b = scoreLanding(e, seen); assert.equal(a.mult, 2); assert.ok(b.total < a.total); assert.ok(jumpScore(e, a) > a.total); });
test('formatting and season', () => { assert.equal(fmt(65.5), '1:05.50'); assert.equal(ordinal(1), '1st'); assert.equal(ordinal(11), '11th'); for (const id of SERIES) assert.ok(venueById(id)); });
test('a long engine loop keeps its level and does not repeat the short one', async () => {
  const { unloop } = await import('../public/js/enginesynth.js'), sr = 32000, n = 40000, cyc = 100, d = new Float32Array(n).map((_, i) => { const t = (i * cyc / n) % 1, c = Math.floor(i * cyc / n); return Math.sin(6.283 * t * 3 + Math.sin(c * 7.7)) * Math.exp(-t * 3) * (1 + 0.2 * Math.sin(6.283 * i / n)); });
  const y = unloop(d, cyc, 9, sr, 3); assert.ok(Math.abs(y.length / sr - 9) < 0.1); const lv = []; for (let i = 0; i + 4000 <= y.length; i += 4000) { let s = 0; for (let k = 0; k < 4000; k++) s += y[i + k] ** 2; lv.push(Math.sqrt(s / 4000)); }
  assert.ok(Math.max(...lv) / Math.min(...lv) < 1.15, 'level'); let xy = 0, xx = 0; for (let i = 0; i < n; i++) { xy += y[i] * y[i + n]; xx += y[i] ** 2; } assert.ok(xy / xx < 0.97, 'no exact repeat');
});
test('dust never reaches the graphics chip with an invalid opacity or size', async () => {
  const { Particles } = await import('../public/js/fx.js'), P = new Particles({ add() {} }, 0x886644);
  for (let f = 0; f < 900; f++) { if (f % 2) P.puff(0, 1, 0, 0, 0, 0, 0.6, 0.2); if (f % 5 === 0) P.emit(0, 5, 0, 0, 0, 0, 0.05, 0, 0.7, 1, 1); P.update(1 / 60 + (f % 7) * 0.004, { height: () => 0 }, 800); for (const b of [P.a, P.p, P.c]) assert.ok(b.every(Number.isFinite), 'frame ' + f); }
});
