// Procedural ATV: chassis and bodywork, steering assembly, wheels, suspension. y = 0 is ground at rest.
import * as THREE from 'three';
import { Builder } from './kit.js';
import { smin, smax, ell, box, polygonize } from './sdf.js';
import { clamp } from './util.js';
const V3 = THREE.Vector3, M4 = THREE.Matrix4;

export const GRIP = { x: 0.37, y: 1.035, z: 0.3 }, PEG = { x: 0.3, y: 0.355, z: 0.02 }, STEER_PIVOT = [0, 0.62, 0.42], STEER_AXIS = new V3(0, 0.9, -0.42).normalize();
const STYLES = {
  sport: { nose: 0, flare: 0, tail: 0, tank: 1 }, light: { nose: 0.05, flare: -0.03, tail: 0.05, tank: 0.9 },
  bigbore: { nose: -0.03, flare: 0.025, tail: -0.02, tank: 1.1 }, utility: { nose: -0.1, flare: 0.06, tail: -0.05, tank: 1.18, rack: true },
};

function bodywork(b, st, cell) {
  const T = Math.max(0.0085, cell * 0.75), ax = Math.abs;
  // front clip: bonnet flowing into swept fenders over each front wheel
  const front = (x, y, z) => {
    const X = ax(x), n = st.nose;
    let hood = ell(X, y, z, 0, 0.755 - (z - 0.45) * 0.16, 0.6, 0.2, 0.085, 0.4 + n);
    hood = smin(hood, box(X, y, z, 0.1, 0.79 - (z - 0.4) * 0.28, 0.48, 0.09, 0.03, 0.28, 0.03), 0.08);
    // fender: a thin shell of an ellipse arched over the wheel, lifted outward
    const cy = 0.3 + (X - 0.25) * 0.06, dy = (y - cy) / 0.47, dz = (z - 0.6) / 0.5, rr = Math.hypot(dy, dz);
    let f = Math.abs(rr - 1) * 0.47 - T;
    const w = 0.6 + st.flare - Math.pow(ax(z - 0.62) / 0.62, 2) * 0.14; // plan outline tapers at the tips
    f = smax(f, X - w, 0.03); f = smax(f, 0.14 - X, 0.03); f = smax(f, 0.555 - y + (z > 0.62 ? 0.0 : -0.06), 0.03); f = smax(f, z - 0.99 - n + X * 0.24, 0.04);
    let d = smin(hood, f, 0.09);
    d = smax(d, -(ell(X, y, z, 0, 0.62, 0.55, 0.17, 0.1, 0.38)), 0.02); // hollow underside
    d = smax(d, -box(X, y, z, 0.155, 0.75, 0.9 + n, 0.06, 0.026, 0.07, 0.02), 0.012); // lamp recess
    return smax(d, -box(X, y, z, 0.42, 0.79, 0.46, 0.05, 0.05, 0.012, 0.01), 0.01); // cooling slot
  };
  b.sculpt(polygonize(front, [-0.72, 0.42, -0.02], [0.72, 0.96, 1.12], cell), 'paint');
  // tank cover and radiator shrouds
  const mid = (x, y, z) => {
    const X = ax(x); let d = ell(X, y, z, 0, 0.8, 0.12, 0.155 * st.tank, 0.1, 0.27);
    let s = smax(ax(X - 0.2 - (y - 0.7) * 0.18 - (z - 0.1) * 0.12) - T * 1.1, box(X, y, z, 0.2, 0.68 - (z - 0.2) * 0.12, 0.2, 0.12, 0.125, 0.26, 0.05), 0.025);
    s = smax(s, -(y - 0.52 - (0.2 - z) * 0.35), 0.03); return smin(d, s, 0.05);
  };
  b.sculpt(polygonize(mid, [-0.36, 0.44, -0.24], [0.36, 0.96, 0.54], cell), 'paint');
  // rear clip: broad fenders kicking up at the tail
  const rear = (x, y, z) => {
    const X = ax(x), cy = 0.3 + (X - 0.2) * 0.03, rr = Math.hypot((y - cy) / 0.455, (z + 0.6) / 0.46);
    let f = Math.abs(rr - 1) * 0.455 - T; const w = 0.62 + st.flare - Math.pow(ax(z + 0.6) / 0.6, 2) * 0.16;
    f = smax(f, X - w, 0.03); f = smax(f, 0.1 - X, 0.03); f = smax(f, 0.5 - y + (z < -0.7 ? 0.08 : -0.04), 0.03);
    let t = box(X, y, z, 0, 0.75 - (z + 0.6) * 0.14 + st.tail * 0.4, -0.68, 0.2 - (z + 0.6) * -0.08, 0.035, 0.32, 0.03); // tail section
    return smax(smin(f, t, 0.08), -ell(X, y, z, 0, 0.62, -0.6, 0.18, 0.09, 0.3), 0.02);
  };
  b.sculpt(polygonize(rear, [-0.74, 0.4, -1.12], [0.74, 0.96, 0.0], cell), 'paint');
  // seat
  const seat = (x, y, z) => { const X = ax(x), top = 0.835 + Math.pow(clamp((-z - 0.1) / 0.6), 2) * 0.05 + Math.pow(clamp((z + 0.05) / 0.25), 2) * 0.03; let d = box(X, y, z, 0, top - 0.05, -0.3, 0.13 - clamp((z + 0.2) / 0.4) * 0.045, 0.05, 0.43, 0.045); return d + Math.sin(z * 95) * 0.0011 * (z < -0.05 ? 1 : 0); };
  b.sculpt(polygonize(seat, [-0.18, 0.7, -0.8], [0.18, 0.96, 0.18], cell), 'seat');
}

function chassis(st, hero) {
  const b = new Builder(), seg = hero ? 10 : 6;
  bodywork(b, st, hero ? 0.0085 : 0.017);
  // frame rails and cradle
  b.tube([[0.13, 0.4, 0.68], [0.14, 0.3, 0.4], [0.15, 0.27, 0], [0.14, 0.32, -0.32]], 0.016, 'frame', true, 12, seg);
  b.tube([[0.1, 0.66, 0.66], [0.1, 0.72, 0.36], [0.1, 0.7, 0], [0.12, 0.69, -0.45], [0.12, 0.72, -0.86]], 0.015, 'frame', true, 14, seg);
  b.rod([0.13, 0.4, 0.68], [0.1, 0.66, 0.62], 0.015, 'frame', true, seg); b.rod([0.14, 0.32, -0.32], [0.12, 0.69, -0.4], 0.016, 'frame', true, seg); b.rod([0.145, 0.27, 0.12], [0.1, 0.7, 0.3], 0.013, 'frame', true, seg);
  b.rod([0.12, 0.35, -0.3], [0.12, 0.69, -0.72], 0.012, 'frame', true, seg);
  b.rod([-0.13, 0.4, 0.68], [0.13, 0.4, 0.68], 0.015, 'frame', false, seg); b.rod([-0.14, 0.32, -0.32], [0.14, 0.32, -0.32], 0.015, 'frame', false, seg);
  // front bumper, skid plate, grab bar
  b.tube([[0.12, 0.38, 0.7], [0.13, 0.42, 1.0], [0.1, 0.58, 1.09], [0, 0.6, 1.1]], 0.014, 'alloy', true, 12, seg); b.tube([[0.12, 0.62, 0.68], [0.12, 0.6, 0.98], [0.1, 0.58, 1.09]], 0.012, 'alloy', true, 8, seg);
  b.box([0, 0.255, 0.18], [0.26, 0.008, 0.86], 'alloy'); b.box([0, 0.36, 0.86], [0.23, 0.2, 0.008], 'alloy', false, [-0.45, 0, 0]);
  b.tube([[0.12, 0.7, -0.84], [0.13, 0.735, -1.02], [0.08, 0.76, -1.1], [0, 0.765, -1.11]], 0.013, 'alloy', true, 12, seg);
  // nerf bars with heel guards and pegs
  b.tube([[0.15, 0.3, 0.3], [0.36, 0.31, 0.3], [0.5, 0.32, 0.2], [0.5, 0.33, -0.22], [0.34, 0.32, -0.3], [0.15, 0.32, -0.28]], 0.016, 'alloy', true, 26, seg);
  for (let i = 0; i < (hero ? 6 : 3); i++) { const z = 0.22 - i * (hero ? 0.085 : 0.17); b.rod([0.18, 0.31, z], [0.49, 0.32, z], 0.006, 'black', true, 5); }
  b.box([PEG.x, PEG.y - 0.025, PEG.z], [0.15, 0.022, 0.065], 'steel', true); if (hero) for (let i = 0; i < 5; i++) b.box([PEG.x - 0.06 + i * 0.03, PEG.y - 0.008, PEG.z], [0.007, 0.018, 0.06], 'steel', true);
  // engine: crankcase, cylinder with fins, head, clutch cover, carb, airbox, radiator
  const cyl = (r, w, x, y, z, pal, n = 16, r2 = r) => b.add(new THREE.CylinderGeometry(r, r2, w, hero ? n : 8), pal, new M4().makeRotationZ(Math.PI / 2).setPosition(x, y, z));
  b.box([0, 0.4, 0.02], [0.24, 0.2, 0.32], 'cast'); cyl(0.105, 0.3, 0, 0.4, 0.08, 'cast'); cyl(0.088, 0.33, 0, 0.4, 0.08, 'alloy'); cyl(0.07, 0.3, 0, 0.42, -0.1, 'cast'); cyl(0.02, 0.345, 0, 0.4, 0.08, 'steel');
  const heads = st.rack ? [[-0.42, 0.08], [0.55, -0.03]] : [[0.22, 0.1]];
  for (const [tilt, z] of heads) { const m = new M4().makeRotationX(tilt).setPosition(0, 0.5, z); for (let i = 0; i < (hero ? 8 : 4); i++) b.add(new THREE.BoxGeometry(0.17, 0.007, 0.17), 'cast', m.clone().multiply(new M4().makeTranslation(0, 0.02 + i * (hero ? 0.017 : 0.034), 0))); b.add(new THREE.BoxGeometry(0.13, 0.17, 0.13), 'cast', m.clone().multiply(new M4().makeTranslation(0, 0.08, 0))); b.add(new THREE.BoxGeometry(0.16, 0.05, 0.15), 'alloy', m.clone().multiply(new M4().makeTranslation(0, 0.17, 0))); }
  b.box([0, 0.57, 0.47], [0.27, 0.2, 0.035], 'black', false, [-0.15, 0, 0]); if (hero) for (let i = 0; i < 9; i++) b.box([0, 0.488 + i * 0.021, 0.489 - i * 0.003], [0.25, 0.003, 0.012], 'alloy');
  b.rod([0, 0.55, -0.02], [0, 0.57, -0.16], 0.032, 'black'); b.box([0, 0.6, -0.26], [0.17, 0.13, 0.18], 'black');
  // exhaust: header sweeping to a high-mounted silencer
  b.tube([[-0.02, 0.6, 0.2], [-0.05, 0.5, 0.33], [-0.16, 0.42, 0.3], [-0.19, 0.44, 0.05], [-0.17, 0.52, -0.25], [-0.19, 0.6, -0.48]], 0.021, 'steel', false, 36, hero ? 12 : 6);
  b.rod([-0.19, 0.595, -0.46], [-0.225, 0.675, -0.98], 0.058, 'alloy', false, hero ? 20 : 8, 0.054); b.rod([-0.189, 0.59, -0.44], [-0.19, 0.597, -0.475], 0.04, 'black', false, 12, 0.06); b.rod([-0.224, 0.672, -0.965], [-0.228, 0.681, -1.025], 0.056, 'black', false, 14, 0.036); b.rod([-0.228, 0.681, -1.02], [-0.229, 0.684, -1.04], 0.026, 'steel', false, 10);
  // shock towers, lamps, plate
  b.tube([[0.1, 0.66, 0.62], [0.19, 0.66, 0.6]], 0.014, 'frame', true, 2, seg);
  b.add(new THREE.SphereGeometry(0.058, 14, 8).scale(1, 0.42, 0.5), 'lamp', new M4().makeTranslation(0.155, 0.748, 0.905 + st.nose), true); b.box([0, 0.74, -1.0], [0.13, 0.03, 0.02], 'tail');
  // rear number plate
  const pl = new THREE.PlaneGeometry(0.2, 0.2); const k0 = b.uv.length; b.add(pl, 'plate', new M4().makeRotationY(Math.PI).setPosition(0, 0.64, -1.045)); plateUV(b, k0, true);
  if (st.rack) {
    for (const [z0, z1, y, w] of [[0.4, 0.98, 0.895, 0.4], [-1.02, -0.55, 0.9, 0.42]]) { b.tube([[-w, y, z0], [w, y, z0]], 0.013, 'black', false, 2, seg); b.tube([[-w, y, z1], [w, y, z1]], 0.013, 'black', false, 2, seg); b.rod([w, y, z0], [w, y, z1], 0.013, 'black', true, seg); for (let i = -2; i <= 2; i++) b.rod([i * w / 3, y, z0], [i * w / 3, y, z1], 0.009, 'black', false, 6); b.rod([w * 0.6, y, z0 + 0.06], [w * 0.5, y - 0.16, z0 + 0.08], 0.012, 'black', true, 6); b.rod([w * 0.6, y, z1 - 0.06], [w * 0.5, y - 0.16, z1 - 0.08], 0.012, 'black', true, 6); }
    b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 14), 'black', new M4().makeRotationZ(Math.PI / 2).setPosition(0, 0.47, 1.0));
  }
  return b.geometry();
}
function plateUV(b, from) { const q = [[0, 0], [1, 0], [0, 1], [1, 1]]; for (let i = 0; i < 4; i++) { b.uv[from + i * 2] = (518 + q[i][0] * 244) / 1024; b.uv[from + i * 2 + 1] = (262 + q[i][1] * 244) / 1024; } }

function steering(hero) { // modelled in chassis space, recentred on the steering pivot
  const b = new Builder(), s = hero ? 10 : 6, { x, y, z } = GRIP;
  b.rod([0, 0.5, 0.48], [0, 0.93, 0.31], 0.018, 'steel', false, s);
  b.tube([[0, 0.965, 0.33], [0.1, 0.97, 0.33], [0.19, 1.02, 0.325], [x, y, z]], 0.0125, 'alloy', true, 16, s);
  b.rod([0.14, 1.0, 0.33], [-0.14, 1.0, 0.33], 0.008, 'alloy', false, s); b.box([0, 0.99, 0.332], [0.17, 0.05, 0.055], 'paint2'); b.box([0, 0.945, 0.32], [0.09, 0.035, 0.05], 'alloy');
  b.rod([x - 0.065, y - 0.004, z + 0.006], [x + 0.065, y + 0.003, z - 0.006], 0.0185, 'rubber', true, s); b.rod([x - 0.075, y - 0.005, z + 0.007], [x - 0.065, y - 0.004, z + 0.006], 0.027, 'rubber', true, s); b.rod([x + 0.063, y, z], [x + 0.073, y, z - 0.006], 0.022, 'alloy', true, s);
  b.rod([x - 0.11, y - 0.005, z + 0.03], [x + 0.05, y - 0.012, z + 0.062], 0.0055, 'alloy', true, 6); b.box([x - 0.115, y - 0.004, z + 0.018], [0.035, 0.032, 0.04], 'black', true);
  // front plate and hand guards
  const k0 = b.uv.length; b.add(new THREE.PlaneGeometry(0.2, 0.19), 'plate', new M4().makeRotationX(-0.42).setPosition(0, 0.94, 0.4)); plateUV(b, k0); b.box([0, 0.94, 0.394], [0.21, 0.2, 0.008], 'black', false, [-0.42, 0, 0]);
  b.tube([[x + 0.075, y, z], [x + 0.06, y - 0.005, z + 0.09], [x - 0.06, y - 0.01, z + 0.12], [x - 0.13, y - 0.02, z + 0.05]], 0.009, 'black', true, 14, 6);
  const g = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI, 0.7, 1.5).scale(0.1, 0.05, 0.04); b.add(g, 'black', new M4().makeTranslation(x - 0.02, y - 0.005, z + 0.085), true);
  if (hero) { b.tube([[x - 0.12, y, z + 0.03], [0.14, 1.06, 0.42], [0.05, 0.9, 0.45], [0.05, 0.7, 0.48]], 0.0045, 'black', true, 18, 5); }
  const geo = b.geometry(); geo.translate(-STEER_PIVOT[0], -STEER_PIVOT[1], -STEER_PIVOT[2]); return geo;
}

function wheel(front, hero) { // axle along x, outer face +x
  const b = new Builder(), R = front ? 0.27 : 0.255, w = front ? 0.165 : 0.255, rim = front ? 0.135 : 0.118, n = hero ? 40 : 18;
  const prof = [], h = w / 2, sw = R - 0.022;
  for (const [r, x] of [[rim, h * 0.78], [rim + 0.012, h * 0.92], [rim + (sw - rim) * 0.35, h * 1.05], [rim + (sw - rim) * 0.7, h * 1.02], [sw * 0.975, h * 0.88], [sw, h * 0.6], [sw + 0.004, 0], [sw, -h * 0.6], [sw * 0.975, -h * 0.88], [rim + (sw - rim) * 0.7, -h * 1.02], [rim + (sw - rim) * 0.35, -h * 1.05], [rim + 0.012, -h * 0.92], [rim, -h * 0.78]]) prof.push(new THREE.Vector2(r, x));
  const rz = new M4().makeRotationZ(-Math.PI / 2); b.add(new THREE.LatheGeometry(prof, n), 'rubber', rz);
  // tread lugs
  const N = hero ? (front ? 22 : 20) : 12, rows = front ? [[-0.36, 0.2, 0], [0, 0.26, 0.5], [0.36, 0.2, 0]] : [[-0.4, 0.17, 0], [-0.14, 0.2, 0.5], [0.14, 0.2, 0.5], [0.4, 0.17, 0]];
  for (let i = 0; i < N; i++) for (const [x, ww, ph] of rows) { const a = (i + ph) / N * Math.PI * 2, m = new M4().makeRotationX(a).multiply(new M4().makeTranslation(x * w, sw + 0.008, 0)).multiply(new M4().makeRotationY(x * (front ? 0 : 1.1))); b.add(new THREE.BoxGeometry(ww * w, 0.032, 0.034), 'rubber', m); }
  if (hero) for (let i = 0; i < N; i++) for (const s of [-1, 1]) { const a = (i + 0.5) / N * Math.PI * 2; b.add(new THREE.BoxGeometry(0.022, 0.05, 0.028), 'rubber', new M4().makeRotationX(a).multiply(new M4().makeTranslation(s * h * 0.97, sw * 0.955, 0)).multiply(new M4().makeRotationZ(-s * 0.5))); }
  // rim: rolled barrel, dished centre with spokes, hub, beadlock bolts
  const V = (r, x) => new THREE.Vector2(r, x), barrel = [V(rim * 0.99, h * 0.82), V(rim * 0.92, h * 0.8), V(rim * 0.88, h * 0.5), V(rim * 0.86, -h * 0.6), V(rim * 0.98, -h * 0.82)];
  b.add(new THREE.LatheGeometry(barrel, n), 'alloy', rz); b.add(new THREE.LatheGeometry(barrel.slice().reverse().map(p => V(p.x + 0.004, p.y)), n), 'black', rz);
  b.add(new THREE.TorusGeometry(rim * 0.99, 0.008, 6, n), 'alloy', new M4().makeRotationY(Math.PI / 2).setPosition(h * 0.84, 0, 0));
  const face = h * 0.42; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; b.add(new THREE.BoxGeometry(0.014, rim * 0.62, 0.042), 'alloy', new M4().makeRotationX(a).multiply(new M4().makeTranslation(face, rim * 0.6, 0)).multiply(new M4().makeRotationZ(-0.12))); }
  b.add(new THREE.CylinderGeometry(0.042, 0.05, 0.05, 14), 'steel', rz.clone().setPosition(face, 0, 0)); b.add(new THREE.CylinderGeometry(0.016, 0.018, 0.04, 8), 'black', rz.clone().setPosition(face + 0.04, 0, 0));
  if (hero) for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; b.add(new THREE.CylinderGeometry(0.005, 0.005, 0.01, 6), 'black', new M4().makeRotationX(a).multiply(new M4().makeTranslation(h * 0.87, rim * 0.985, 0)).multiply(rz)); }
  // brake disc and caliper side
  b.add(new THREE.CylinderGeometry(rim * 0.66, rim * 0.66, 0.006, n), 'steel', rz.clone().setPosition(-h * 0.5, 0, 0));
  return b.geometry();
}

function arm() { // unit A-arm along +z, root width 1 at z=0
  const b = new Builder(); for (const y of [0.0, 0.16]) { b.rod([0.17, y, 0], [0, y * 0.75, 1], 0.012, 'frame', false, 7); b.rod([-0.17, y, 0], [0, y * 0.75, 1], 0.012, 'frame', false, 7); } b.box([0, 0.06, 1], [0.05, 0.16, 0.05], 'cast'); b.rod([-0.06, 0.08, 0.05], [-0.08, 0.06, 1], 0.008, 'steel', false, 6); return b.geometry();
}
function shock(hero) { // unit length along +y
  const b = new Builder(); b.rod([0, 0, 0], [0, 0.55, 0], 0.014, 'steel', false, 8); b.rod([0, 0.45, 0], [0, 1, 0], 0.026, 'alloy', false, 10);
  class Helix extends THREE.Curve { getPoint(t, o = new V3()) { const a = t * Math.PI * 2 * 7; return o.set(Math.cos(a) * 0.036, 0.12 + t * 0.7, Math.sin(a) * 0.036); } }
  b.add(new THREE.TubeGeometry(new Helix(), hero ? 110 : 40, 0.0065, hero ? 6 : 4), 'spring'); return b.geometry();
}
function swingarm(hero) { // pivot at origin, axle at z = -0.32
  const b = new Builder(), s = hero ? 10 : 6; b.tube([[0.09, 0, 0], [0.11, 0.01, -0.14], [0.08, 0, -0.32]], 0.02, 'alloy', true, 10, s); b.rod([-0.36, 0, -0.32], [0.36, 0, -0.32], 0.018, 'steel', false, s); b.rod([-0.11, 0, -0.32], [0.11, 0, -0.32], 0.045, 'cast', false, 14);
  const rz = new M4().makeRotationZ(Math.PI / 2); b.add(new THREE.CylinderGeometry(0.085, 0.085, 0.007, hero ? 28 : 12), 'steel', rz.clone().setPosition(0.14, 0, -0.32)); b.add(new THREE.CylinderGeometry(0.08, 0.08, 0.006, hero ? 28 : 12), 'steel', rz.clone().setPosition(-0.15, 0, -0.32));
  b.rod([0.14, 0.083, -0.32], [0.14, 0.03, 0.1], 0.006, 'black', false, 5); b.rod([0.14, -0.083, -0.32], [0.14, -0.02, 0.1], 0.006, 'black', false, 5); return b.geometry();
}

/** All mesh recipes, evaluated by tools/bake-models.mjs into assets/models.bin. */
export function atvRecipes(hero) {
  const o = { steer: () => steering(hero), wf: () => wheel(true, hero), wr: () => wheel(false, hero), arm, shock: () => shock(hero), swing: () => swingarm(hero) };
  for (const k of Object.keys(STYLES)) o['body_' + k] = () => chassis(STYLES[k], hero); return o;
}
