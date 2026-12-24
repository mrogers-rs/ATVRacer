// Touch stick + pedals, keyboard and gamepad merged into { steer (+left), lean (+forward), gas, brake }.
import { clamp } from './util.js';
const KEYS = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd', Space: 'gas', KeyK: 'gas', KeyX: 'gas', ShiftLeft: 'brake', ShiftRight: 'brake', KeyJ: 'brake', KeyZ: 'brake' };
export class Input {
  constructor(root) {
    this.k = {}; this.sx = 0; this.sy = 0; this.tg = 0; this.tb = 0; this.steer = 0; this.enabled = false; this.pads = new Map();
    this.zone = root.querySelector('#stickZone'); this.base = root.querySelector('#stick'); this.nub = root.querySelector('#nub'); this.gasEl = root.querySelector('#gas'); this.brakeEl = root.querySelector('#brake'); this.stickId = null;
    const mv = e => { const r = this.base.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / (R * 0.72), y = (e.clientY - r.top - R) / (R * 0.88); const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } this.sx = x; this.sy = y; this.paint(); };
    this.zone.addEventListener('pointerdown', e => { e.preventDefault(); this.stickId = e.pointerId; this.zone.setPointerCapture?.(e.pointerId); mv(e); }); this.zone.addEventListener('pointermove', e => { if (e.pointerId === this.stickId) { e.preventDefault(); mv(e); } });
    const up = e => { if (e.pointerId === this.stickId) { this.stickId = null; this.sx = this.sy = 0; this.paint(); } }; for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) this.zone.addEventListener(t, up);
    const pedals = root.querySelector('#pedals'), hit = e => { const a = this.gasEl.getBoundingClientRect(), b = this.brakeEl.getBoundingClientRect(), d = r => Math.hypot(e.clientX - r.left - r.width / 2, (e.clientY - r.top - r.height / 2) * 0.8); return d(a) < d(b) ? 'gas' : 'brake'; }; // a thumb can roll from one pedal to the other
    const sync = () => { this.tg = this.tb = 0; for (const v of this.pads.values()) v === 'gas' ? this.tg = 1 : this.tb = 1; }; pedals.addEventListener('pointerdown', e => { e.preventDefault(); pedals.setPointerCapture?.(e.pointerId); this.pads.set(e.pointerId, hit(e)); sync(); }); pedals.addEventListener('pointermove', e => { if (this.pads.has(e.pointerId)) { this.pads.set(e.pointerId, hit(e)); sync(); } }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) pedals.addEventListener(t, e => { this.pads.delete(e.pointerId); sync(); });
    addEventListener('keydown', e => { const k = KEYS[e.code]; if (k && this.enabled) { this.k[k] = 1; e.preventDefault(); } }); addEventListener('keyup', e => { const k = KEYS[e.code]; if (k) this.k[k] = 0; }); addEventListener('blur', () => this.clear()); root.addEventListener('contextmenu', e => e.preventDefault());
  }
  clear() { this.k = {}; this.sx = this.sy = this.tg = this.tb = 0; this.stickId = null; this.pads.clear(); this.paint(); }
  paint() { this.nub.style.transform = `translate(calc(-50% + ${this.sx * 62}%), calc(-50% + ${this.sy * 62}%))`; }
  read(out, dt) {
    const k = this.k; let x = this.sx, y = this.sy, g = this.tg, b = this.tb; const kx = (k.r || 0) - (k.l || 0), ky = (k.d || 0) - (k.u || 0); if (kx || ky) { x = kx; y = ky; }
    g = Math.max(g, k.gas || 0); b = Math.max(b, k.brake || 0); let pad = null; try { pad = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected); } catch { /* blocked by policy */ }
    if (pad) { const ax = pad.axes, B = n => pad.buttons[n]?.value || 0; if (Math.hypot(ax[0] || 0, ax[1] || 0) > 0.18) { x = ax[0]; y = ax[1]; } if (B(14) || B(15)) x = B(15) - B(14); if (B(12) || B(13)) y = B(13) - B(12); g = Math.max(g, B(0), B(7)); b = Math.max(b, B(2), B(1), B(6)); }
    // four-way feel: the weaker axis fades out so straight pushes stay straight, but diagonals still work
    const dz = v => Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86, ax = Math.abs(x), ay = Math.abs(y); if (ay < ax * 0.75) y = 0; if (ax < ay * 0.35) x = 0; x = dz(x); y = Math.abs(y) < 0.2 ? 0 : (y - Math.sign(y) * 0.2) / 0.8;
    const target = -Math.sign(x) * Math.pow(Math.abs(x), 1.25), rate = kx ? 7 : 16; this.steer += clamp(target - this.steer, -rate * dt, rate * dt); out.steer = this.steer; out.lean = clamp(-y, -1, 1); out.gas = g > 0.12 ? g : 0; out.brake = b > 0.12 ? b : 0; this.gasEl.classList.toggle('on', g > 0.1); this.brakeEl.classList.toggle('on', b > 0.1); return out;
  }
}
