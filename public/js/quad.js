// Assembles one drawable ATV + rider and keeps it in sync with a physics Vehicle.
import * as THREE from 'three';
import { STEER_PIVOT, STEER_AXIS } from './atvmodel.js';
import { models } from './models.js';
import { uberMaterial, decalSheet } from './kit.js';
import { Rider } from './rider.js';
import { COM_H, DROOP, WHEELS } from './physics.js';
import { clamp, damp } from './util.js';

const V3 = THREE.Vector3, _a = new V3(), _b = new V3(), _q = new THREE.Quaternion(), Z = new V3(0, 0, 1), Y = new V3(0, 1, 0);
export class Quad {
  constructor(style, paint, number, { hero = true, sponsor, ghost = false } = {}) {
    this.decals = decalSheet(paint, number, sponsor); this.mat = uberMaterial({ paint }, this.decals, ghost ? { transparent: true, opacity: 0.32, depthWrite: true } : {});
    const geo = n => models(hero ? n : n + '_low'), parts = { body: geo('body_' + style), steer: geo('steer'), wf: geo('wf'), wr: geo('wr'), arm: geo('arm'), shock: geo('shock'), swing: geo('swing') };
    const mk = g => { const m = new THREE.Mesh(g, this.mat); m.castShadow = !ghost; m.receiveShadow = hero && !ghost; return m; };
    this.group = new THREE.Group(); this.chassis = new THREE.Group(); this.group.add(this.chassis); this.chassis.position.y = 0;
    this.body = mk(parts.body); this.chassis.add(this.body);
    this.bars = mk(parts.steer); this.bars.position.set(...STEER_PIVOT); this.chassis.add(this.bars);
    this.wheels = WHEELS.map(w => { const h = new THREE.Group(), m = mk(w.front ? parts.wf : parts.wr); if (w.x < 0) m.rotation.y = Math.PI; h.add(m); h.mesh = m; this.chassis.add(h); return h; });
    this.arms = [1, -1].map(() => { const m = mk(parts.arm); this.chassis.add(m); return m; });
    this.shocks = [1, -1, 0].map(() => { const m = mk(parts.shock); this.chassis.add(m); return m; });
    this.swing = mk(parts.swing); this.swing.position.set(0, 0.36, -0.3); this.chassis.add(this.swing);
    this.rider = new Rider(this.mat, hero); this.rider.mesh.castShadow = !ghost; this.M = new THREE.Matrix4(); this.off = new THREE.Matrix4().makeTranslation(0, -COM_H, 0); this.hero = hero; this.bar = 0; this.lean = 0; this.roll = 0; this.ragged = false; this.body.receiveShadow = !ghost;
  }
  addTo(scene) { scene.add(this.group, this.rider.mesh); this.scene = scene; return this; }
  dispose() { this.scene?.remove(this.group, this.rider.mesh); this.mat.dispose(); this.decals.dispose(); this.rider.skeleton.dispose(); }
  set visible(v) { this.group.visible = this.rider.mesh.visible = v; }
  setPaint(paint, number, sponsor) { const d = decalSheet(paint, number, sponsor), m = uberMaterial({ paint }, d); m.userData.dirt.value = this.mat.userData.dirt.value; this.group.traverse(o => { if (o.isMesh) o.material = m; }); this.rider.mesh.material = m; this.mat.dispose(); this.decals.dispose(); this.mat = m; this.decals = d; }

  /** s: { p, q, comp[4], spin[4], steerAng, input, ... } — a Vehicle or a compatible plain object. */
  sync(s, dt, hf) {
    const i = s.input || {}, g = this.group; g.position.copy(s.p); g.quaternion.copy(s.q); g.updateMatrixWorld(); // group origin = centre of mass
    this.chassis.position.y = -COM_H; const c = s.comp;
    this.bar = damp(this.bar, clamp((s.steer || 0) * 0.42, -0.5, 0.5), 16, dt); this.bars.quaternion.setFromAxisAngle(STEER_AXIS, this.bar);
    this.lean = damp(this.lean, i.lean || 0, 8, dt);
    this.wheels.forEach((h, n) => { const w = WHEELS[n], y = COM_H + DROOP + c[n]; h.position.set(w.x, y, w.z); h.rotation.set(0, w.front ? (s.steerAng || 0) : 0, w.front ? (w.x > 0 ? -1 : 1) * (c[n] - 0.1) * 0.35 : 0); h.mesh.rotation.x = (w.x < 0 ? -1 : 1) * (s.spin[n] % (Math.PI * 2)); });
    const stick = (m, ax, ay, az, bx, by, bz, axis, sc) => { _a.set(ax, ay, az); _b.set(bx, by, bz).sub(_a); const L = _b.length(); m.position.copy(_a); m.quaternion.setFromUnitVectors(axis, _b.normalize()); if (sc) m.scale.set(1, L, 1); else m.scale.z = L; };
    for (let n = 0; n < 2; n++) { const sg = n ? -1 : 1, wy = COM_H + DROOP + c[n]; stick(this.arms[n], 0.12 * sg, 0.36, 0.6, 0.4 * sg, wy, 0.62, Z); stick(this.shocks[n], 0.28 * sg, wy + 0.1 + (0.36 - wy) * 0.35, 0.62, 0.17 * sg, 0.66, 0.6, Y, true); }
    const ry = COM_H + DROOP + (c[2] + c[3]) / 2; this.swing.rotation.set(Math.atan2(0.36 - ry, 0.32) * -1 * -1, 0, 0); this.swing.rotation.x = -Math.atan2(ry - 0.36, 0.32) * -1; stick(this.shocks[2], 0, (0.36 + ry) / 2 + 0.06, -0.5, 0, 0.72, -0.28, Y, true);
    g.updateMatrixWorld(true); this.M.multiplyMatrices(g.matrixWorld, this.off);
    if (s.crashed) { if (!this.ragged) { this.ragged = true; this.rider.startRagdoll(s.v, s.w, s.p); } this.rider.ragdoll(dt, hf); }
    else { this.ragged = false; this.rider.ride({ lean: this.lean, steer: s.steer || 0, speed: Math.abs(s.speed || 0), air: s.air || 0, comp: (c[0] + c[1] + c[2] + c[3]) / 4, gas: i.gas || 0, preload: s.preload || 0, barAngle: this.bar, trick: s.trick?.name, trickT: s.trick?.t || 0, sit: s.sit }, this.M, dt); }
  }
}
export const idleState = (y = COM_H) => ({ p: new V3(0, y, 0), q: new THREE.Quaternion(), comp: [0.1, 0.1, 0.1, 0.1], spin: [0, 0, 0, 0], steer: 0, steerAng: 0, input: {}, speed: 0, air: 0 });
