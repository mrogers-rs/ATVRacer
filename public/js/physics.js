// ATV rigid-body simulation: four sprung wheels on a heightfield, arcade-assisted tyres, air control, preload and tricks.
// Body frame: +Z forward, +Y up, +X left. Everything is per unit mass, so forces are accelerations.
import { Vector3, Quaternion } from 'three';
import { clamp, lerp, damp, angleDiff } from './util.js';

export const G = 11, STEP = 1 / 120, COM_H = 0.48;
export const DROOP = -0.32, TRAVEL = 0.3;
export const WHEELS = [
  { x: 0.47, z: 0.62, r: 0.27, front: true }, { x: -0.47, z: 0.62, r: 0.27, front: true },
  { x: 0.46, z: -0.62, r: 0.255 }, { x: -0.46, z: -0.62, r: 0.255 },
];
const HULL = [[0.36, 0.6, 0.36], [-0.36, 0.6, 0.36], [0.5, 0.1, 0.85], [-0.5, 0.1, 0.85], [0.5, 0.2, -0.85], [-0.5, 0.2, -0.85], [0, 0.42, -0.4]];
const I = [0.34, 0.4, 0.24];

export const TRICKS = {
  gas: { none: 'No-Hander', up: 'Superman', down: 'Lazy Boy', left: 'Nac-Nac', right: 'Can-Can' },
  brake: { none: 'No-Footer', up: 'Kiss of Death', down: 'Cordova', left: 'Indian Air', right: 'Heel Clicker' },
};
export const TRICK_POINTS = { 'No-Hander': 500, 'No-Footer': 350, 'Superman': 900, 'Lazy Boy': 750, 'Nac-Nac': 450, 'Can-Can': 400, 'Kiss of Death': 1100, 'Cordova': 800, 'Indian Air': 850, 'Heel Clicker': 600 };

const _n = new Vector3(), _r = new Vector3(), _t = new Vector3(), _pv = new Vector3(), _f = new Vector3(), _s = new Vector3(), _c = new Vector3(), _q = new Quaternion(), _iq = new Quaternion(), _acc = new Vector3(), _tau = new Vector3(), _F = new Vector3();

export class Vehicle {
  constructor(spec, world) {
    this.spec = spec; this.world = world;
    this.p = new Vector3(); this.v = new Vector3(); this.q = new Quaternion(); this.w = new Vector3();
    this.up = new Vector3(0, 1, 0); this.fwd = new Vector3(0, 0, 1); this.left = new Vector3(1, 0, 0);
    this.comp = [0.1, 0.1, 0.1, 0.1]; this.hit = [true, true, true, true]; this.spin = [0, 0, 0, 0]; this.slip = 0; this.wheelspin = 0;
    this.input = { steer: 0, lean: 0, gas: 0, brake: 0 }; this.steer = 0; this.lean = 0; this.flipT = this.whipT = 0; this.assist = false; this.rpm = 0.15; this.gear = 1; this.events = []; this.ai = false;
    this.k = 0; this.prog = 0; this.reset(0, 0, 0);
  }
  reset(x, z, yaw, k) {
    this.p.set(x, this.world.hf.height(x, z) + COM_H + 0.04, z); this.v.set(0, 0, 0); this.w.set(0, 0, 0);
    this.world.hf.normal(x, z, _n, 0.6); this.q.setFromUnitVectors(_t.set(0, 1, 0), _n).multiply(_q.setFromAxisAngle(_t, yaw));
    this.air = 0; this.grounded = 4; this.trick = null; this.trickT = 0; this.preload = 0; this.crashed = 0; this.flip = 0; this.spinY = 0; this.airTricks = []; this.airPeak = 0; this.badT = 0; this.prevGas = this.prevBrake = 1; this.lastAir = 0; this.takeoff = { x, z };
    this.axes(); if (k !== undefined) this.k = k; else this.k = this.world.path.nearest(x, z);
  }
  axes() { this.up.set(0, 1, 0).applyQuaternion(this.q); this.fwd.set(0, 0, 1).applyQuaternion(this.q); this.left.set(1, 0, 0).applyQuaternion(this.q); }
  get speed() { return this.v.dot(this.fwd); }
  get yaw() { return Math.atan2(this.fwd.x, this.fwd.z); }
  emit(type, data = {}) { this.events.push({ type, ...data }); }

  step(dt) {
    const { p, v, q, w, up, fwd, left, spec, world, input } = this, hf = world.hf, grip = world.gripAt(p.y);
    this.axes(); this.steer = damp(this.steer, this.assist && this.grounded && !this.crashed ? this.guide(input.steer) : input.steer, this.ai ? 11 : 8, dt); this.lean = damp(this.lean, input.lean * Math.abs(input.lean) ** 0.6, 7, dt);
    const crashed = this.crashed > 0, vf = v.dot(fwd), sp = Math.abs(vf);
    _acc.set(0, -G, 0); _tau.set(0, 0, 0); // world-space force and torque accumulators
    let contacts = 0, rear = 0, impact = 0, slip = 0;
    const gas = crashed ? 0 : input.gas, brake = crashed ? 0.25 : input.brake;
    const wasAir = this.air;
    const steerAng = this.steer * clamp(0.62 - sp * 0.017, 0.13, 0.62); this.steerAng = steerAng;
    for (let i = 0; i < 4; i++) {
      const W = WHEELS[i];
      _r.set(W.x, DROOP, W.z).applyQuaternion(q); _c.copy(p).add(_r);
      const hg = hf.height(_c.x, _c.z); hf.normal(_c.x, _c.z, _n);
      const pen = W.r - (_c.y - hg) * _n.y, cosA = _n.dot(up);
      let comp = cosA > 0.25 ? pen / Math.max(0.45, cosA) : 0;
      if (pen <= 0 || cosA <= 0.25) { this.hit[i] = false; this.comp[i] = damp(this.comp[i], 0, 9, dt); this.spin[i] += (W.front ? vf : lerp(vf, vf + gas * 14, 0.8)) / W.r * dt; continue; }
      contacts++; if (!W.front) rear++;
      _r.addScaledVector(_n, -W.r); _pv.copy(w).cross(_r).add(v);
      const vn = _pv.dot(_n); impact = Math.max(impact, -vn);
      let N = 27.5 * spec.spring * Math.min(comp, TRAVEL) - vn * (vn < 0 ? 2.3 : 3.1);
      if (comp > TRAVEL) N += 240 * (comp - TRAVEL) - vn * 7;
      N = Math.max(0, N);
      if (comp > 0.37) { p.addScaledVector(_n, (comp - 0.37) * 0.5); const d = v.dot(_n); if (d < 0) v.addScaledVector(_n, -d * 0.3); comp = 0.37; }
      this.hit[i] = true; this.comp[i] = Math.min(comp, TRAVEL);
      _F.copy(_n).multiplyScalar(N); _acc.add(_F); _tau.add(_t.copy(_r).cross(_F));
      // tyre plane
      _f.copy(fwd); if (W.front) _f.addScaledVector(left, Math.tan(steerAng)); _f.addScaledVector(_n, -_f.dot(_n)).normalize(); _s.crossVectors(_n, _f);
      const vl = _pv.dot(_f), vs = _pv.dot(_s), load = 0.5 * N + 0.5 * G / 4, mu = 1.3 * spec.grip * grip;
      let fl = 0;
      if (!W.front) fl += gas * spec.accel * 0.5 * Math.max(0, 1 - Math.pow(Math.max(0, vl) / spec.top, 1.7));
      if (brake) { if (vl > 0.6) fl -= brake * 3.4; else if (!W.front && !crashed) fl -= brake * 2.2 * clamp(1 + vl / 6); }
      fl -= vl * (0.012 + (gas < 0.05 ? 0.07 : 0));
      let fs = -vs * (W.front ? 2.1 : gas > 0.5 && Math.abs(this.steer) > 0.6 ? (this.ai ? 1.45 : 1.65) : 1.85) * (crashed ? 0.4 : 1);
      const lim = mu * load, m = Math.hypot(fl * 0.55, fs); if (m > lim) { const s = lim / m; fl *= lerp(1, s, 0.6); fs *= s; }
      if (!W.front) slip = Math.max(slip, Math.abs(vs));
      _F.copy(_f).multiplyScalar(fl).addScaledVector(_s, fs); _acc.add(_F);
      _r.addScaledVector(up, 0.34); _tau.add(_t.copy(_r).cross(_F)); // raised roll centre keeps cornering upright
      const spinV = W.front ? vl : vl + (gas * clamp(1 - sp / 13) * 9) - (brake > 0.5 && sp > 3 ? vl * 0.85 : 0);
      this.spin[i] += spinV / W.r * dt;
    }
    this.wheelspin = rear ? gas * clamp(1 - sp / 14) : 0; this.slip = rear ? slip : 0;
    const wx = w.dot(left), wy = w.dot(up), wz = w.dot(fwd), T = (axis, a) => _tau.addScaledVector(axis, a);
    if (contacts && !crashed) {
      const frac = contacts / 4, aLat = 13.5 * spec.handling * grip;
      let want = this.steer * Math.min(sp * 0.62, aLat / Math.max(sp, 1), this.ai ? 2.7 : 2.2) * (vf < -0.5 ? -1 : 1);
      if (brake > 0.3 && sp > 6) want *= this.ai ? 1.35 : 1.2;
      T(up, clamp((want - wy) * (this.ai ? 10 : 8), -22, 22) * I[1] * Math.max(0.35, frac));
      T(left, this.lean * 1.2 * (vf > 1 ? 1 : 0.2) - wx * 1.4 * frac); T(fwd, -wz * 1.3 * frac);
      // keep wheelies and stoppies from looping out
      hf.normal(p.x, p.z, _n, 1); const pitch = fwd.dot(_n); if (pitch > 0.5 && vf > 0) T(left, (pitch - 0.5) * 26); if (pitch < -0.45) T(left, (pitch + 0.45) * 26);
      const roll = left.dot(_n); if (Math.abs(roll) > 0.35) T(fwd, -(Math.abs(roll) - 0.35) * Math.sign(roll) * 22);
      // preload: pull back to load the shocks, let go (or push forward) at the lip to pop
      if (input.lean < -0.45 && vf > 3) this.preload = Math.min(1, this.preload + dt * 1.9);
      else if (this.preload > 0) { if (this.preload > 0.25 && contacts >= 2) { v.addScaledVector(up, this.preload * 2.8); this.emit('pop', { power: this.preload }); } this.preload = 0; }
    }
    if (contacts) {
      if (wasAir > 0.28 && !crashed) this.landing(impact, contacts);
      this.air = 0; this.lastAir += dt; if (contacts >= 3) { this.flip = this.spinY = 0; }
    } else {
      if (this.air === 0) { this.takeoff.x = p.x; this.takeoff.z = p.z; this.airPeak = 0; this.airTricks = []; this.flip = this.spinY = 0; if (this.preload > 0.25) { v.addScaledVector(up, this.preload * 1.7); this.emit('pop', { power: this.preload }); } this.preload = 0; }
      this.air += dt; this.lastAir = 0; this.airPeak = Math.max(this.airPeak, p.y - COM_H - hf.height(p.x, p.z));
      if (!crashed) this.airControl(dt, wx, wy, wz, T);
      this.flip += wx * dt; this.spinY += wy * dt;
    }
    if (contacts) this.flipT = this.whipT = 0;
    this.grounded = contacts;
    if (crashed) { this.crashed += dt; w.multiplyScalar(Math.exp(-0.7 * dt)); }
    // integrate
    v.addScaledVector(_acc, dt); v.multiplyScalar(1 - 0.0025 * dt * v.length());
    _iq.copy(q).invert(); _tau.applyQuaternion(_iq); _tau.x /= I[0]; _tau.y /= I[1]; _tau.z /= I[2]; _tau.applyQuaternion(q);
    w.addScaledVector(_tau, dt); const wl = w.length(); if (wl > 14) w.multiplyScalar(14 / wl);
    p.addScaledVector(v, dt);
    _q.set(w.x * dt / 2, w.y * dt / 2, w.z * dt / 2, 0).multiply(q); q.x += _q.x; q.y += _q.y; q.z += _q.z; q.w += _q.w; q.normalize();
    this.axes(); this.hull(dt); this.obstacles(); this.engine(dt, gas, sp, contacts);
    this.trickInput(dt); this.prevGas = input.gas; this.prevBrake = input.brake;
    // stuck on its side
    if (!crashed) { this.badT = up.y < 0.25 && contacts < 3 && v.length() < 7 && this.lastAir + this.badT > 0 && p.y - hf.height(p.x, p.z) < 1.1 ? this.badT + dt : 0; if (this.badT > 0.5) this.crash('roll'); }
    if (!Number.isFinite(p.x + p.y + p.z + q.w)) { const k = this.k, P = world.path; this.reset(P.x[k], P.z[k], Math.atan2(P.tx[k], P.tz[k]), k); }
  }

  /** Player steering help on a track: a gentle pull toward the centre line, and less bite when already turned past it. */
  guide(stick) {
    const { p, world } = this, P = world.path, sp = this.speed, lat = P.lateral(this.k, p.x, p.z), hw = P.hw[this.k]; if (sp < 2.5 || Math.abs(lat) > hw + 9) return stick;
    const k = P.wrap(this.k + Math.round((6 + sp * 0.55) / P.ds)), aim = clamp(lat, -hw, hw) * 0.35, err = angleDiff(Math.atan2(P.x[k] + P.tz[k] * aim - p.x, P.z[k] - P.tx[k] * aim - p.z), this.yaw);
    if (Math.abs(err) > 1.9) return stick; // riding the wrong way: leave it alone
    const M = Math.min(sp * 0.62, 13.5 * this.spec.handling * world.gripAt(p.y) / sp, 2.2), pull = clamp(err * 1.7, -0.24, 0.24) / M;
    let bend = 0; for (let i = 0; i < 4; i++) bend = Math.max(bend, Math.abs(P.k[P.wrap(this.k + Math.round((sp * 0.28 * i) / P.ds))])); const bite = clamp((bend * sp * 1.25 + 0.5) / M, 0.4, 1); // full stick is only as sharp as the corner needs
    const past = stick * err < 0 ? 1 - 0.8 * clamp((Math.abs(err) - 0.06) / 0.35) : 1;
    return clamp(stick * past * bite + pull * (1 - 0.5 * Math.abs(stick)), -1, 1);
  }

  airControl(dt, wx, wy, wz, T) {
    const { input, trick } = this, hold = trick && trick.t > 0.05;
    const lean = hold ? 0 : this.lean, st = hold ? 0 : this.steer;
    // A quad is heavy: angular acceleration is capped, so rotation builds slowly and carries on after you let go.
    const cap = this.ai ? 60 : 8.5, A = x => clamp(x, -cap, cap);
    // the stick only trims (nose up/down, small whip); keeping it at full travel commits to a flip or spin
    this.flipT = !hold && Math.abs(input.lean) > 0.85 ? this.flipT + dt : 0; this.whipT = !hold && Math.abs(input.steer) > 0.85 ? this.whipT + dt : 0;
    const flip = this.flipT > 0.28, whip = !flip && this.whipT > 0.4, air = this.spec.air;
    if (flip) T(this.left, clamp((Math.sign(input.lean) * 4.65 * air ** 0.65 - wx) * 5, -11, 11) * I[0]);
    if (whip) T(this.up, A((Math.sign(input.steer) * 3.1 * air - wy) * 4) * I[1]);
    if (hold) return;
    // self-levelling toward the landing slope
    const { p, v, up, fwd } = this, hf = this.world.hf; let t = 0, y = p.y, vy = v.y;
    while (t < 2.4) { t += 0.08; vy -= G * 0.08; y += vy * 0.08; if (y - COM_H < hf.height(p.x + v.x * t, p.z + v.z * t)) break; }
    hf.normal(p.x + v.x * t, p.z + v.z * t, _n, 1.2);
    _t.crossVectors(up, _n); if (up.dot(_n) < -0.95) _t.copy(this.left);
    const inv = clamp((up.y + 1) / 2, 0.25, 1), gain = (this.ai ? 26 : 17) * inv, soon = clamp(1.5 - t * 0.6, 0.5, 1);
    if (!flip) T(this.left, A((_t.dot(this.left) + lean * 0.22) * gain * soon - wx * 6) * I[0]);
    T(fwd, A((_t.dot(fwd) - st * 0.1) * gain * soon - wz * 6) * I[2]);
    if (!whip) { const hv = Math.hypot(v.x, v.z); if (hv > 3 && up.y > 0.3) T(this.up, A(clamp(angleDiff(Math.atan2(v.x, v.z), this.yaw) + st * 0.3, -1, 1) * 9 - wy * 5) * I[1]); else T(this.up, -wy * 3 * I[1]); }
  }

  trickInput(dt) {
    const { input } = this;
    if (this.trick) {
      const t = this.trick, held = t.btn === 'gas' ? input.gas > 0.4 : input.brake > 0.4;
      t.t = held && this.air > 0 && !this.crashed ? Math.min(1, t.t + dt * 3.6) : Math.max(0, t.t - dt * 4.6);
      if (held) t.hold += dt; else t.done = true;
      if (t.t > 0.75 && !t.scored) { t.scored = true; t.entry = { name: t.name, hold: 0 }; this.airTricks.push(t.entry); this.emit('trick', { name: t.name }); }
      if (t.entry && t.t > 0.75) t.entry.hold += dt;
      if (t.t <= 0 && t.done) this.trick = null;
      return;
    }
    if (this.air < 0.1 || this.crashed || this.ai) return;
    const btn = input.gas > 0.5 && this.prevGas <= 0.5 ? 'gas' : input.brake > 0.5 && this.prevBrake <= 0.5 ? 'brake' : null;
    if (btn) this.startTrick(btn);
  }
  startTrick(btn) {
    const { steer, lean } = this.input;
    const dir = Math.max(Math.abs(steer), Math.abs(lean)) < 0.4 ? 'none' : Math.abs(lean) >= Math.abs(steer) ? (lean > 0 ? 'up' : 'down') : (steer > 0 ? 'left' : 'right');
    this.trick = { btn, dir, name: TRICKS[btn][dir], t: 0.01, hold: 0 };
  }

  landing(impact, contacts) {
    const { p, up, world } = this; world.hf.normal(p.x, p.z, _n, 0.8);
    const align = up.dot(_n), inTrick = this.trick && this.trick.t > 0.42, hv = Math.hypot(this.v.x, this.v.z);
    const back = hv > 5 && (this.fwd.x * this.v.x + this.fwd.z * this.v.z) / hv < -0.2;
    if (align < (this.ai ? 0.25 : 0.58) || (inTrick && !this.ai) || impact > (this.ai ? 26 : 22) || (back && !this.ai)) { this.crash(inTrick ? 'trick' : 'land'); return; }
    const flips = Math.floor(Math.abs(this.flip) / (Math.PI * 2) + 0.28), spins = Math.floor(Math.abs(this.spinY) / (Math.PI * 2) + 0.28);
    const dist = Math.hypot(p.x - this.takeoff.x, p.z - this.takeoff.z);
    this.emit('land', { air: this.air, impact, flips, back: this.flip < 0, spins, dist, peak: this.airPeak, tricks: this.airTricks.slice(), clean: align > 0.93 });
  }

  crash(why) {
    if (this.crashed) return; this.crashed = 0.001; this.trick = null; this.preload = 0;
    this.w.x += (Math.random() - 0.5) * 6; this.w.z += (Math.random() - 0.5) * 7; this.emit('crash', { why, speed: this.v.length() });
  }

  impulse(r, n, jn) { // r world offset, n direction, jn desired delta-v along n at the point
    _t.copy(r).cross(n); const inv = 1 + _t.lengthSq() / 0.32, j = jn / inv; this.v.addScaledVector(n, j); this.w.addScaledVector(_t, j / 0.32);
  }
  hull() {
    const { p, q, v, w, world } = this, hf = world.hf;
    const pts = HULL;
    for (let i = 0; i < pts.length; i++) {
      _r.set(...pts[i]).applyQuaternion(q); _c.copy(p).add(_r); const d = hf.height(_c.x, _c.z) - _c.y; if (d <= 0) continue;
      hf.normal(_c.x, _c.z, _n); p.addScaledVector(_n, d * _n.y * 0.4); _pv.copy(w).cross(_r).add(v); const vn = _pv.dot(_n);
      if (vn < 0) { this.impulse(_r.clone(), _n.clone(), -vn * 1.2); _pv.addScaledVector(_n, -vn); const l = _pv.length(); if (l > 0.1) this.impulse(_r.clone(), _pv.multiplyScalar(-1 / l).clone(), Math.min(l * 0.25, 1.2 + -vn * 0.4)); if (vn < -2.5) this.emit('scrape', { speed: -vn }); }
    }
    if (!this.crashed && this.up.y < 0.45) { _r.set(0, 1.05, -0.1).applyQuaternion(q); if (p.y + _r.y < hf.height(p.x + _r.x, p.z + _r.z) + 0.1) this.crash('head'); }
    const B = world.bounds, m = 0.7;
    for (const [a, h] of [['x', B.hx], ['z', B.hz]]) { const s = Math.sign(p[a]); if (Math.abs(p[a]) > h - m) { p[a] = s * (h - m); if (v[a] * s > 0) { const sp = Math.abs(v[a]); v[a] *= -0.3; if (sp > 2.5) this.emit('bump', { speed: sp }); if (sp > 14 && !this.ai && !world.outdoor) this.crash('wall'); } } }
  }
  obstacles() {
    const { p, v } = this;
    this.world.near(p.x, p.z, o => {
      const dx = p.x - o.x, dz = p.z - o.z, R = o.r + 0.62, d2 = dx * dx + dz * dz; if (d2 > R * R) return;
      if (p.y - 0.4 > o.y + (o.kind === 'rock' ? o.s * 0.8 : 7 * o.s)) return;
      const d = Math.sqrt(d2) || 0.01, nx = dx / d, nz = dz / d; p.x = o.x + nx * R; p.z = o.z + nz * R;
      const vn = v.x * nx + v.z * nz; if (vn < 0) { v.x -= vn * 1.35 * nx; v.z -= vn * 1.35 * nz; if (vn < -2) this.emit('bump', { speed: -vn }); if (vn < -11 && !this.ai) this.crash('hit'); }
    });
  }
  engine(dt, gas, sp, contacts) {
    const t = this.spec.top, ratios = [0.26, 0.42, 0.6, 0.8, 1.04], g = this.gear - 1; let r = sp / (t * ratios[g]);
    this.shift = Math.max(0, (this.shift || 0) - dt);
    if (contacts && !this.shift) { if (r > 0.94 && g < 4) { this.gear++; this.shift = 0.16; this.emit('shift'); } else if (g > 0 && sp < t * ratios[g - 1] * 0.7) { this.gear--; this.shift = 0.12; } }
    const free = 0.16 + gas * 0.84; let target = contacts ? Math.max(r * 0.95, 0.15 + gas * 0.38 * clamp(1 - sp / 9)) + this.wheelspin * 0.16 : free;
    if (this.shift > 0) target *= 0.8;
    this.rpm = damp(this.rpm, clamp(target, 0.14, 1.02), contacts ? 12 : gas > 0.5 ? 9 : 3, dt);
  }
}

/** Soft push-apart between two vehicles. */
export function collide(a, b) {
  const dx = a.p.x - b.p.x, dz = a.p.z - b.p.z, dy = a.p.y - b.p.y, d2 = dx * dx + dz * dz; if (d2 > 1.7 || Math.abs(dy) > 1 || d2 < 1e-6) return 0;
  const d = Math.sqrt(d2), nx = dx / d, nz = dz / d, o = (1.3 - d) / 2; a.p.x += nx * o; a.p.z += nz * o; b.p.x -= nx * o; b.p.z -= nz * o;
  const vn = (a.v.x - b.v.x) * nx + (a.v.z - b.v.z) * nz; if (vn < 0) { const j = -vn * 0.6; a.v.x += nx * j; a.v.z += nz * j; b.v.x -= nx * j; b.v.z -= nz * j; return -vn; } return 0;
}

/** Racing-line driver. Fills v.input. */
export class Driver {
  constructor(skill, seed) { this.skill = skill; this.phase = seed * 2.1; this.lane = ((seed * 0.618) % 1 - 0.5) * 1.2; this.react = 0; }
  drive(v, others, t, boost = 1) {
    const P = v.world.path, sp = Math.max(0, v.speed), inp = v.input;
    const la = Math.round((4.5 + sp * 0.42) / P.ds), k = P.wrap(v.k + la), curv = P.k[P.wrap(v.k + Math.round((sp * 0.7 + 4) / P.ds))];
    let lane = clamp(curv * 26, -0.55, 0.55) + this.lane * 0.55 + Math.sin(t * 0.23 + this.phase) * 0.12;
    for (const o of others) { if (o === v) continue; const dx = o.p.x - v.p.x, dz = o.p.z - v.p.z, f = dx * v.fwd.x + dz * v.fwd.z; if (f > 0.4 && f < 7 && o.speed < sp + 1) { const s = dx * v.left.x + dz * v.left.z; if (Math.abs(s) < 1.7) lane += (s > 0 ? -1 : 1) * 0.45; } }
    lane = clamp(lane, -0.78, 0.78) * (P.hw[k] - 1);
    const tx = P.x[k] + P.tz[k] * lane, tz = P.z[k] - P.tx[k] * lane;
    const err = angleDiff(Math.atan2(tx - v.p.x, tz - v.p.z), v.yaw);
    inp.steer = v.air > 0 ? 0 : clamp(err * 2.6, -1, 1); inp.lean = 0;
    const lim = P.vmax[P.wrap(v.k + Math.round(sp * 0.3 / P.ds))] * (0.9 + this.skill * 0.14) * boost;
    inp.gas = sp < lim ? 1 : 0; inp.brake = sp > lim * 1.1 ? clamp((sp / lim - 1.1) * 4) : 0;
    if (Math.abs(err) > 1.2 && sp > 6) { inp.gas = 0; inp.brake = 0.6; }
  }
}
