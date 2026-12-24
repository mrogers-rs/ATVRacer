// One outing at a venue: builds the scene, runs physics, rules, camera, effects and HUD.
import * as THREE from 'three';
import { buildWorld, surfaceAt } from './world.js';
import { Terrain, Grass, makeWater, heightTexture } from './terrain.js';
import { Stage } from './stage.js';
import { Scenery } from './scenery.js';
import { Venue3D } from './stadium.js';
import { Particles, Tracks, makeSnow } from './fx.js';
import { Vehicle, Driver, collide, STEP, WHEELS } from './physics.js';
import { Quad } from './quad.js';
import { ATVS, PAINTS, RIVALS } from './specs.js';
import { MODES, RIVAL_MODES, DIFFICULTY, scoreLanding, jumpScore, fmt, ordinal } from './modes.js';
import { clamp, damp, lerp, angleDiff } from './util.js';

const V3 = THREE.Vector3, _v = new V3(), _w = new V3(), tick = () => new Promise(r => setTimeout(r));
export class Session {
  constructor(app, cfg) { this.app = app; this.cfg = cfg; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(66, 0.5, 0.12, 6000); this.t = 0; this.acc = 0; this.state = 'intro'; this.clock = 0; this.shake = 0; this.seen = new Map(); this.score = 0; this.jumps = []; this.msgT = 0; this.camYaw = 0; this.camP = new V3(); this.look = new V3(); this.airF = 0; }

  async build(progress) {
    const { app, cfg } = this, v = cfg.venue, R = app.renderer, q = app.quality; progress(0.1, 'Shaping the track'); await tick();
    const w = this.world = buildWorld(v); this.surf = {}; progress(0.35, 'Loading ground'); const G = { alpine: ['forest', 'moss', 'dirt', 'grass', 'snow'], stadium: ['dirt'], desert: ['sand', 'dirt'], forest: ['forest', 'moss', 'dirt', 'grass'], dunes: ['snow', 'sand'], snow: ['snow', 'moss', 'dirt'] }[v.ground], names = new Set(G.flatMap(n => [n, n + '_n'])); if (w.outdoor) for (const n of ['bark', ...(v.biome === 'dunes' ? ['sand', 'sand_n'] : [])]) names.add(n);
    const [tex, sky] = await Promise.all([app.textures([...names]), app.sky(v.sky)]); const noise = app.noise; progress(0.5, 'Packing dirt'); await tick();
    this.stage = new Stage(R, this.scene, v, sky, q > 0.7 ? 2048 : 1024); this.terrain = new Terrain(w, tex, noise); this.scene.add(this.terrain.group); await tick();
    if (w.outdoor) { this.hTex = heightTexture(w); const kind = { alpine: 'forest', forest: 'forest', desert: 'desert', dunes: 'dunes' }[v.biome]; if (kind) { this.grass = new Grass(w, this.hTex, noise, kind, Math.round((kind === 'forest' ? 7500 : 2600) * q)); this.scene.add(this.grass.mesh); } if (v.water !== undefined) { this.water = makeWater(w, this.hTex, noise); this.scene.add(this.water); } progress(0.65, 'Planting trackside'); await tick(); this.scenery = new Scenery(R, this.scene, w, tex, this.stage, q); }
    progress(0.78, w.outdoor ? 'Setting out hay bales' : 'Filling the stands'); await tick(); this.dress = new Venue3D(this.scene, w, this.stage, q, noise); if (v.snowfall) { this.snow = makeSnow(); this.scene.add(this.snow); }
    const lit = v.sky === 'night' ? 0.4 : v.sky === 'sunset' ? 0.72 : 0.82; this.dustC = new THREE.Color(v.dust).multiplyScalar(lit); this.fx = new Particles(this.scene, this.dustC); this.snowC = new THREE.Color(0xe6edf5).multiplyScalar(lit); this.dirtC = new THREE.Color(...v.tint).multiply(new THREE.Color(0x8a6448)).multiplyScalar(lit);
    this.fx.clod = v.biome === 'dunes' ? this.dustC.clone().multiplyScalar(0.8) : this.dirtC; progress(0.86, 'Lining up riders'); await tick(); this.spawn(); this.tracks = new Tracks(this.scene, this.racers.length * 2, 130, v.biome === 'snow');
    this.aspect(app.w / app.h); this.frameCam(1, true); R.compile(this.scene, this.cam); progress(0.94, 'Warming up engines'); await tick(); if (app.audio.ctx) await app.audio.start(this.player.spec, v, this.racers.slice(1).map(r => r.v.spec)); progress(1, 'Ready');
  }
  spawn() {
    const { cfg, world: w } = this, field = RIVAL_MODES.has(cfg.mode), n = field ? 6 : 1; this.racers = []; const d = DIFFICULTY[cfg.difficulty], slot = field ? [2, 1, 3, 0, 4, 5] : [0];
    for (let i = 0; i < n; i++) {
      const me = i === 0, spec = me ? cfg.atv : ATVS[(i + 1 + (cfg.round || 0)) % 4], rv = RIVALS[(i - 1 + 6) % 6], paint = me ? cfg.paint : PAINTS[rv.paint], v = new Vehicle(spec, w), s = w.gridSlot(slot[i], n);
      v.reset(s.x, s.z, s.yaw, s.k); const quad = new Quad(spec.style, paint, me ? spec.number : rv.number, { hero: me, sponsor: ['REDLINE', 'TORQ', 'HOLESHOT', 'GRITWORKS', 'NORTHFORK', 'PINIT'][i] }).addTo(this.scene); if (w.venue.biome === 'snow') quad.mat.userData.dirtCol.value.set(0xaab2ba); else quad.mat.userData.dirtCol.value.setRGB(w.venue.tint[0] * 0.34, w.venue.tint[1] * 0.27, w.venue.tint[2] * 0.21);
      const start = -(((w.path.finishS / w.path.ds - s.k) % w.path.n + w.path.n) % w.path.n) * w.path.ds; const r = { v, quad, me, name: me ? 'You' : rv.name, prog: start, base: start, lap: 0, done: 0, out: false, off: 0, lapStart: 0, best: null, laps: [], dirt: 0 };
      if (!me) { v.ai = true; r.driver = new Driver(clamp(d.skill + (i - 3) * 0.06, 0, 1), i * 1.37 + cfg.venue.seed); r.react = 0.05 + ((i * 7) % 5) * 0.07; } this.racers.push(r);
    }
    this.me = this.racers[0]; this.player = this.me.v; this.player.assist = !this.freeRoam; this.laps = cfg.laps || cfg.venue.laps; this.camYaw = this.player.yaw; this.trail = [];
    if (cfg.mode === 'freestyle') this.left = 120; if (cfg.mode === 'knockout') this.left = 40;
    if (cfg.mode === 'trial') { this.ghostData = this.app.store.ghost(cfg.venue.id); this.rec = []; if (this.ghostData) this.makeGhost(); }
  }
  makeGhost() { if (!this.ghost) this.ghost = new Quad(this.cfg.atv.style, ['#cfe4ee', '#9fb8c4', '#3b4a52'], 0, { hero: false, ghost: true, sponsor: 'GHOST' }).addTo(this.scene); this.ghost.st = { p: new V3(), q: new THREE.Quaternion(), comp: [0.1, 0.1, 0.1, 0.1], spin: [0, 0, 0, 0], steer: 0, input: {}, speed: 15, air: 0 }; }
  aspect(a) { this.cam.aspect = a; this.cam.fov = a > 0.7 ? 60 : 67; this.cam.updateProjectionMatrix(); }

  // ---- main update ----
  update(dt) {
    const { app } = this; this.t += dt; const live = this.state === 'go' || this.state === 'done', P = this.player;
    if (this.state === 'intro') { this.clock += dt; if (this.clock > 2.6) { this.state = 'count'; this.clock = 0; this.n = 3; this.say('3', 0.8); app.audio.tone(440, 0.16); } }
    else if (this.state === 'count') { this.clock += dt; const k = 3 - Math.floor(this.clock / 0.85); if (k !== this.n) { this.n = k; if (k > 0) { this.say(String(k), 0.7); app.audio.tone(440, 0.16); } else { this.say('Go', 0.8); app.audio.tone(880, 0.5); app.audio.play('clunk', 0.7, 0.6); app.audio.cheer(0.7); this.dress.cheer(0.6); this.state = 'go'; this.clock = 0; } } }
    if (live) this.clock += this.state === 'go' ? dt : 0;
    if (P.air > 0) { this.airT = P.air; this.airAt = this.t; } app.input.read(P.input, dt); if (this.auto) this.drive(this.me); if (this.state === 'done') { this.coast(); } if (!live) { P.input.steer *= 0.5; }
    this.acc = Math.min(this.acc + dt, 0.06); const vs = this.racers.filter(r => !r.out).map(r => r.v); let n = 0;
    while (this.acc >= STEP) { this.acc -= STEP; n++; if (n % 3 === 1) for (const r of this.racers) if (r.driver && !r.out) this.drive(r);
      for (const v of vs) if (live) v.step(STEP); else this.hold(v); for (let i = 0; i < vs.length; i++) for (let j = 0; j < i; j++) { const h = collide(vs[i], vs[j]); if (h > 2.5 && (i === 0 || j === 0)) { app.audio.play('clunk', clamp(h / 12, 0.1, 0.5)); this.shake = Math.max(this.shake, 0.12); } } }
    for (const r of this.racers) { if (live && !r.out) this.progress(r, dt); this.events(r); }
    if (this.state === 'go') this.rules(dt);
    this.dress.update(dt, this.t, vs, (v, s) => { if (v === P) { app.audio.play('thud', clamp(s / 30, 0.1, 0.5), 1.5); this.shake = Math.max(this.shake, 0.1); } });
    this.effects(dt, vs); for (const r of this.racers) { if (r.out) { r.quad.visible = false; continue; } const far = r.me ? 0 : _v.subVectors(r.v.p, this.cam.position).length(); r.quad.sync(r.v, dt, this.world.hf); r.shade = far < (r.shade ? 62 : 52); /* the gap stops a rider at the limit from blinking; both limits lie past the shadow map's edge */ r.quad.group.traverse(o => { if (o.isMesh) o.castShadow = r.shade; }); r.quad.rider.mesh.castShadow = r.shade; r.quad.mat.userData.dirt.value = r.dirt; if (!r.me) { const ahead = _v.subVectors(r.v.p, this.cam.position).dot(_w.subVectors(P.p, this.cam.position).normalize()); r.quad.mat.userData.fade.value = this.state !== 'intro' && far < 5.4 && ahead > 0 ? clamp((far - 3.1) / 2.3, 0.1, 1) : 1; } }
    this.ghostStep(); this.frameCam(dt); const c = this.cam.position, f = this.cam.getWorldDirection(_v); this.stage.update(P.p, _w.set(f.x, 0, f.z).normalize()); this.terrain.update(c, app.quality); this.grass?.update(c, _w, this.t); this.water?.update(this.t); this.scenery?.update(c, this.t); if (this.snow) { this.snow.update(this.t, c, app.pxH); if (this.world.climb) this.snow.visible = this.ground(P.p.y).snow > 0.6; } this.fx.update(dt, this.world.hf, app.pxH * 0.9); this.tracks.flush(); app.audio.update(P, this.racers.slice(1).map(r => r.v), this.cam, dt, this.t); this.hud(dt);
  }
  hold(v) { const y = this.world.hf.height(v.p.x, v.p.z); v.v.set(0, 0, 0); v.comp.fill(0.1 + 0.012 * v.rpm * Math.sin(this.t * 60)); v.steer = damp(v.steer, v.input.steer, 11, STEP); v.rpm = damp(v.rpm, 0.16 + v.input.gas * (0.62 + 0.15 * Math.sin(this.t * 9)), 7, STEP); v.p.y = Math.max(v.p.y, y); if (v.ai) v.input.gas = this.state === 'count' ? (Math.sin(this.t * 5 + v.p.x) > 0 ? 1 : 0) : 0; }
  coast() { const v = this.player; this.drive(this.me); v.input.gas *= v.speed < 9 ? 1 : 0; }
  drive(r) { const P = this.player, d = DIFFICULTY[this.cfg.difficulty]; if (!r.driver) r.driver = new Driver(0.7, 2); if (r.react > 0 && this.state === 'go' && this.clock < r.react) { r.v.input.gas = 0; return; } const gap = r.me ? 0 : clamp((this.me.prog - r.prog) / 160, -0.07, 0.07); r.driver.drive(r.v, this.racers.filter(q => !q.out).map(q => q.v), this.t, (r.me ? 1 : d.boost) + gap); if (!r.me) r.v.input.gas *= clamp(d.boost + 0.02 + gap, 0.72, 1); if (r.done && !r.me) r.v.input.gas *= 0.5; }

  progress(r, dt) {
    const { path: P } = this.world, v = r.v, free = this.freeRoam; if (v.crashed > 2.1) { this.respawn(r, free); return; }
    const k = P.nearest(v.p.x, v.p.z, free ? -1 : v.k); let d = k - v.k; if (d > P.n / 2) d -= P.n; if (d < -P.n / 2) d += P.n; v.k = k; if (free) return; r.prog += d * P.ds;
    const lat = Math.abs(P.lateral(k, v.p.x, v.p.z)), lim = P.hw[k] + (this.world.outdoor ? 16 : 5.5), dist = Math.hypot(P.x[k] - v.p.x, P.z[k] - v.p.z), away = Math.max(lat, dist) > lim; r.off = away ? r.off + dt : Math.max(0, r.off - dt * 2);
    if (r.me && away && r.off > 0.8 && this.state === 'go') this.say('Back to the track', 0.4, 'small warn'); if (r.off > (r.me ? 3 : 2)) { this.respawn(r); return; }
    const al = v.fwd.x * P.tx[k] + v.fwd.z * P.tz[k]; r.wrong = al < -0.35 && v.speed > 3 ? (r.wrong || 0) + dt : 0; if (r.me && r.wrong > 1.1) this.say('Wrong way', 0.4, 'small warn');
    if (!r.me && !r.done && v.v.length() < 1.2) { r.stuck = (r.stuck || 0) + dt; if (r.stuck > 2.5) this.respawn(r); } else r.stuck = 0;
    const lap = Math.floor(r.prog / P.lap) + 1; if (lap > r.lap && !r.done) { if (r.lap > 0) { const t = this.clock - r.lapStart; r.laps.push(t); r.best = Math.min(r.best ?? 1e9, t); } r.lap = lap; r.lapStart = this.clock; if (r.me) this.onLap(); if (!r.me && r.lap > this.laps && this.raceMode) r.done = this.clock; }
  }
  get freeRoam() { return this.cfg.mode === 'free' || this.cfg.mode === 'freestyle' || this.cfg.mode === 'bigair'; }
  get raceMode() { return this.cfg.mode === 'race' || this.cfg.mode === 'series'; }
  respawn(r, inPlace) {
    const v = r.v, P = this.world.path, B = this.world.bounds; if (inPlace && Math.abs(v.p.x) < B.hx - 3 && Math.abs(v.p.z) < B.hz - 3 && this.world.hf.height(v.p.x, v.p.z) > (this.world.venue.water ?? -99) + 0.3) { v.reset(v.p.x, v.p.z, v.yaw); } else { let k = P.wrap(v.k - (r.me ? 4 : 0)); for (const f of P.features) { const s = k * P.ds; if (s > f.s && s < f.s + f.len) { k = P.wrap(Math.round((f.s - 14) / P.ds)); break; } } let d = k - v.k; if (d > P.n / 2) d -= P.n; if (d < -P.n / 2) d += P.n; if (!this.freeRoam) r.prog += d * P.ds; v.reset(P.x[k], P.z[k], Math.atan2(P.tx[k], P.tz[k]), k); v.v.copy(v.fwd).multiplyScalar(5); }
    r.off = 0; r.stuck = 0; if (r.me) { this.camYaw = v.yaw; this.app.flash(); }
  }
  manualReset() { if (this.state === 'go') this.respawn(this.me, this.freeRoam && !this.player.crashed && this.player.v.length() < 3 ? false : this.freeRoam); }
  onLap() {
    const m = this.me, md = this.cfg.mode; if (m.lap === 1) { if (md === 'trial') this.startRec(); return; } this.app.audio.cheer(0.5); this.dress.cheer(0.4); const last = m.laps[m.laps.length - 1];
    if (md === 'trial') { const best = this.app.store.best(this.cfg.venue.id); const nb = !best || last < best; this.say(fmt(last), 1.6, 'small'); this.trickMsg(nb ? 'New best lap' : `+${(last - best).toFixed(2)} to best`, '', !nb); if (nb) { this.app.store.setBest(this.cfg.venue.id, last, this.rec); this.ghostData = this.rec; if (!this.ghost) this.makeGhost(); } if (this.world.path.open) { this.runTime = last; this.runBest = nb; m.done = this.clock; this.finish(); return; } this.startRec(); return; }
    if (this.raceMode) { if (m.lap > this.laps) { m.done = this.clock; this.finish(); } else if (m.lap === this.laps) { this.say('Final lap', 1.2, 'small'); this.app.audio.tone(660, 0.3); } }
  }
  startRec() { this.rec = []; this.recT = 0; this.lapT0 = this.clock; }
  ghostStep() { if (this.cfg.mode !== 'trial' || this.lapT0 === undefined) return; const t = this.clock - this.lapT0, v = this.player; if (t >= this.recT && this.rec.length < 14000) { this.recT += 0.1; this.rec.push(...[v.p.x, v.p.y, v.p.z].map(x => +x.toFixed(2)), ...[v.q.x, v.q.y, v.q.z, v.q.w].map(x => +x.toFixed(3))); } const g = this.ghostData, G = this.ghost; if (!g || !G) return; const f = t / 0.1, i = Math.floor(f) * 7, u = f % 1; if (i + 13 >= g.length) { G.visible = false; return; } G.visible = true; G.st.p.set(lerp(g[i], g[i + 7], u), lerp(g[i + 1], g[i + 8], u), lerp(g[i + 2], g[i + 9], u)); G.st.q.set(g[i + 3], g[i + 4], g[i + 5], g[i + 6]).slerp(new THREE.Quaternion(g[i + 10], g[i + 11], g[i + 12], g[i + 13]), u); G.st.spin = G.st.spin.map(s => s + 1); G.sync(G.st, 1 / 60, this.world.hf); }

  order() { return [...this.racers].sort((a, b) => (a.out - b.out) || (a.done && b.done ? a.done - b.done : a.done ? -1 : b.done ? 1 : b.prog - a.prog)); }
  rules(dt) {
    const md = this.cfg.mode;
    if (md === 'freestyle') { this.left -= dt; if (this.left <= 0 && (this.player.air < 0.05 || this.left < -3)) this.finish(); }
    if (md === 'knockout') { this.left -= dt; if (this.left < 5 && Math.ceil(this.left) !== this.beep) { this.beep = Math.ceil(this.left); if (this.beep > 0) this.app.audio.tone(520, 0.12); }
      if (this.left <= 0) { const o = this.order().filter(r => !r.out), l = o[o.length - 1]; this.app.audio.play('horn', 0.5); l.place = o.length; if (l.me) { this.finish(); return; } l.out = true; l.outT = this.clock; if (o.length === 2) { this.me.place = 1; this.finish(); return; } this.say(`${l.name} is out`, 1.6, 'small'); this.left = 30; this.app.audio.cheer(0.5); } }
  }
  finish() {
    if (this.state === 'done') return; this.state = 'done'; this.app.audio.play('horn', 0.45); this.app.audio.cheer(1.2); this.dress.cheer(1); const res = this.result(); this.say(res.head, 2.2, res.head.length > 5 ? 'small' : ''); setTimeout(() => { if (this.app.session === this) this.app.results(res); }, 2300);
  }
  result() {
    const md = this.cfg.mode, r = { mode: md, head: 'Finish' };
    if (this.raceMode) { const P = this.world.path, o = this.order(); r.table = o.map((q, i) => ({ place: i + 1, name: q.name, me: q.me, number: q.quad, time: q.done || this.clock + (this.laps * P.lap - q.prog) / Math.max(9, q.prog / this.clock) })); r.table.sort((a, b) => a.time - b.time).forEach((q, i) => { q.place = i + 1; }); r.place = r.table.find(q => q.me).place; r.best = this.me.best; r.climb = P.open; r.head = ordinal(r.place); }
    else if (md === 'trial') { r.time = this.runTime; r.best = this.app.store.best(this.cfg.venue.id); r.record = this.runBest; r.head = 'Summit'; }
    else if (md === 'knockout') { r.place = this.me.place; r.head = r.place === 1 ? 'Last one standing' : 'Knocked out'; }
    else if (md === 'freestyle' || md === 'bigair') { r.score = md === 'bigair' ? this.jumps.reduce((a, j) => a + j.pts, 0) : this.score; r.jumps = this.jumps; r.bestCombo = this.bestCombo; const key = md + ':' + this.cfg.venue.id; r.record = this.app.store.high(key, r.score); r.medal = r.score >= (md === 'bigair' ? 14000 : 45000) ? 'Gold' : r.score >= (md === 'bigair' ? 9000 : 24000) ? 'Silver' : r.score >= (md === 'bigair' ? 5500 : 10000) ? 'Bronze' : null; r.head = 'Time'; if (md === 'bigair') r.head = 'That is five'; }
    return r;
  }

  events(r) {
    const { app } = this, me = r.me, v = r.v;
    for (const e of v.events) {
      if (e.type === 'land') {
        const big = clamp(e.impact / 14, 0, 1); for (let i = 0; i < 4 + big * 12; i++) { const a = Math.random() * 6.28; this.puff(v.p.x, v.p.y - 0.35, v.p.z, v.v.x * 0.3 + Math.cos(a) * 3 * big, 0.6 + big, v.v.z * 0.3 + Math.sin(a) * 3 * big, 0.5 + big * 0.5, 0.22 + big * 0.2, 1.1); }
        if (me) { app.audio.play('thud', 0.25 + big * 0.75, 1.1 - big * 0.25); if (big > 0.35) app.audio.play('clunk', big * 0.3, 0.8); this.shake = Math.max(this.shake, big * 0.4); app.buzz(big * 40); if (this.state === 'go') this.scoreJump(e); } else { const d = v.p.distanceTo(this.cam.position); if (d < 25) app.audio.play('thud', 0.3 * big / (1 + d / 6), 1); } }
      else if (e.type === 'crash') { for (let i = 0; i < 16; i++) this.puff(v.p.x, v.p.y - 0.2, v.p.z, v.v.x * 0.4 + (Math.random() - 0.5) * 5, 1.4, v.v.z * 0.4 + (Math.random() - 0.5) * 5, 0.7, 0.4, 1.4); if (me) { app.audio.play('crash', 0.8, 0.95); this.shake = 0.6; app.buzz(120); if (this.state === 'go') this.trickMsg(e.why === 'trick' ? 'Hung it too long' : 'Wipeout', v.airTricks.length ? 'Trick lost' : '', true); this.dress.cheer(0.4); app.audio.cheer(0.35); if (this.cfg.mode === 'bigair' && this.airT > 1.2 && this.t - this.airAt < 0.35 && this.state === 'go') this.addJump(0, 'Crashed'); } }
      else if (me && e.type === 'bump') { app.audio.play('thud', clamp(e.speed / 14, 0.15, 0.8), 1.2); app.audio.play('clunk', clamp(e.speed / 20, 0.1, 0.5), 0.9); this.shake = Math.max(this.shake, clamp(e.speed / 25, 0, 0.4)); }
      else if (me && e.type === 'scrape') { if (this.t - (this.scr || 0) > 0.14) { this.scr = this.t; app.audio.play('clunk', clamp(e.speed / 22, 0.05, 0.45), 0.7 + Math.random() * 0.5); } }
      else if (me && e.type === 'pop') app.audio.play('whoosh', 0.25 + e.power * 0.3, 1.2); else if (me && e.type === 'trick') { app.audio.play('whoosh', 0.45, 0.9); this.trickMsg(e.name, ''); } else if (me && e.type === 'shift') app.audio.play('clunk', 0.07, 2.1);
    } v.events.length = 0;
  }
  scoreJump(e) {
    const s = scoreLanding(e, this.seen); if (this.cfg.mode === 'bigair') { if (e.air > 1.2) { const p = jumpScore(e, s); this.addJump(p, `${e.dist.toFixed(0)} m`, s.parts); } return; }
    if (s.total < 100 || !s.parts.length) return; const show = this.cfg.mode === 'freestyle' || this.cfg.mode === 'free'; if (this.cfg.mode === 'freestyle') { this.score += s.total; if (s.total > (this.bestCombo?.total || 0)) this.bestCombo = s; }
    this.trickMsg(s.parts.join(' + '), show || s.parts.length ? `${s.total.toLocaleString('en-US')}${s.mult > 1 ? ` (x${s.mult})` : ''}${s.clean ? ', clean landing' : ''}` : ''); const g = clamp(s.total / 5000, 0.15, 0.9); this.app.audio.cheer(g); this.dress.cheer(g);
  }
  addJump(pts, note, parts = []) { if (this.jumps.length >= 5) return; this.jumps.push({ pts, note, parts }); this.trickMsg(`${note}${parts.length ? ' ' + parts.join(' + ') : ''}`, `Jump ${this.jumps.length} of 5: ${pts.toLocaleString('en-US')}`, !pts); if (pts) { this.app.audio.cheer(clamp(pts / 4000, 0.2, 1)); this.dress.cheer(clamp(pts / 4000, 0.2, 1)); } if (this.jumps.length === 5) setTimeout(() => this.state === 'go' && this.app.session === this && this.finish(), 1500); }

  /** What the ground is at height y: null away from the mountain. */
  ground(y) { return this.world.climb ? surfaceAt(this.cfg.venue, this.world.climb(y), this.surf) : null; }
  puff(x, y, z, vx, vy, vz, size, al, life, kind = 0) { const g = this.ground(y), c = g ? (g.snow > 0 ? (this.mixC ||= new THREE.Color()).copy(this.dustC).lerp(this.snowC, g.snow) : null) : this.world.venue.biome === 'snow' ? (this.world.hf.splatAt(x, z, 0) > 0.5 ? this.dirtC : this.snowC) : null; if (g && this.world.hf.splatAt(x, z, 0) > 0.5) al *= 1 - g.pave * 0.85; const r = Math.random; this.fx.emit(x + (r() - 0.5) * 0.4, y, z + (r() - 0.5) * 0.4, vx + (r() - 0.5), vy + r() * 0.5, vz + (r() - 0.5), size, size * 2.2, life * (0.7 + r() * 0.6), al, kind, c); }
  effects(dt, vs) {
    const wet = this.world.venue.biome === 'forest' ? 0.45 : this.world.venue.kind === 'stadium' ? 0.55 : 1; let i = -1;
    for (const r of this.racers) { i++; const v = r.v; if (r.out) continue; const g = this.ground(v.p.y), loose = g ? 1 - g.pave * 0.88 : 1; v.loose = loose; const sp = v.v.length(), d2 = v.p.distanceToSquared(this.cam.position); r.dirt = Math.min(0.8, r.dirt + dt * (v.grounded ? sp * 0.00042 + v.wheelspin * 0.004 : 0));
      for (let n = 2; n < 4; n++) { const W = WHEELS[n], on = v.hit[n] && !v.crashed; _w.set(W.x, -0.45, W.z).applyQuaternion(v.q).add(v.p); this.tracks.add(i * 2 + n - 2, _w.x, _w.z, on ? (g ? loose * (1 - g.snow * 0.35) : 1) : 0, 0.22, this.world.hf); if (!on || d2 > 3600) continue; const throwP = clamp(v.wheelspin * 0.9 + v.slip * 0.12 + (v.input.gas > 0.5 && sp > 3 ? 0.28 : 0)); if (r.me && Math.random() < dt * 60 * throwP * loose * loose * 0.62) this.fx.roost(v, _w, 0.4 + throwP * 0.6, this.world.hf, g && g.snow > Math.random() ? this.snowC : undefined); if (!r.me) { if (Math.random() < dt * 15 * clamp(sp / 16 + v.slip * 0.15 + v.wheelspin)) this.puff(_w.x, _w.y + 0.2, _w.z, v.v.x * 0.3, 0.5, v.v.z * 0.3, 0.4 + sp * 0.014, (0.03 + throwP * 0.03) * wet, 1.6, 0.25); } else if (Math.random() < dt * 30 * clamp(sp / 16 + v.slip * 0.15 + v.wheelspin) * (d2 < 900 ? 1 : 0.5)) this.puff(_w.x, _w.y + 0.12, _w.z, v.v.x * 0.22 - v.fwd.x * 1.5, 0.5 + throwP * 0.5, v.v.z * 0.22 - v.fwd.z * 1.5, 0.34 + sp * 0.016, (0.1 + throwP * 0.17) * wet, 1.5); }
    }
  }

  frameCam(dt, snap) {
    const v = this.player, c = this.cam, hv = Math.hypot(v.v.x, v.v.z), hf = this.world.hf; let want = hv > 4 ? Math.atan2(v.v.x, v.v.z) : v.yaw; if (hv > 4 && v.speed < -1) want = v.yaw; else if (!v.crashed && v.air < 0.1) want += clamp(angleDiff(v.yaw, want), -0.6, 0.6) * 0.5;
    this.camYaw += angleDiff(want, this.camYaw) * (snap ? 1 : 1 - Math.exp(-(v.air > 0.1 ? 2.2 : 5.2) * dt)); this.airF = damp(this.airF, v.air > 0.25 ? 1 : 0, 3.2, dt);
    if (this.state === 'intro' || snap) { const u = clamp(this.clock / 2.6), e = u * u * (3 - 2 * u), a = v.yaw + Math.PI + (1 - e) * 2.35, d = lerp(5.4, 5.3, e), h = lerp(0.95, 2.35, e); this.camP.set(v.p.x + Math.sin(a) * d, v.p.y + h, v.p.z + Math.cos(a) * d); this.look.set(v.p.x + v.fwd.x * 2.6 * e, v.p.y + 0.55, v.p.z + v.fwd.z * 2.6 * e); this.camYaw = v.yaw; }
    else { const s = Math.sin(this.camYaw), k = Math.cos(this.camYaw), fall = this.fallF = damp(this.fallF || 0, v.crashed ? 1 : 0, 3, dt), dist = 5.1 + hv * 0.034 + this.airF * 1.5 + fall * 3.4, h = 2.2 + this.airF * 0.75 + fall * 1.3; _v.set(v.p.x - s * dist, v.p.y + h, v.p.z - k * dist); this.camP.x = _v.x; this.camP.z = _v.z; this.camP.y = damp(this.camP.y, _v.y, v.air > 0.1 ? 7 : 9, dt); this.camP.y = clamp(this.camP.y, _v.y - 1.6, _v.y + 1.6); const up = Math.max(0, hf.height(_v.x, _v.z) + 0.95 - _v.y); this.look.lerp(_v.set(v.p.x + s * 3.1, v.p.y + 0.62 + up * 0.55 - this.airF * 0.5, v.p.z + k * 3.1), 1 - Math.exp(-22 * dt)); }
    const B = this.world.bounds; if (!this.world.outdoor) { this.camP.x = clamp(this.camP.x, -B.hx + 0.6, B.hx - 0.6); this.camP.z = clamp(this.camP.z, -B.hz + 0.6, B.hz - 0.6); } this.camP.y = Math.max(this.camP.y, hf.height(this.camP.x, this.camP.z) + 0.95);
    c.position.copy(this.camP); this.shake = Math.max(0, this.shake - dt * 1.5); const rough = v.grounded && this.state === 'go' ? clamp(hv / 30) * 0.012 : 0, a = this.shake * 0.3 + rough; if (a) { c.position.x += Math.sin(this.t * 71) * a * 0.4; c.position.y += Math.sin(this.t * 93) * a; }
    c.lookAt(this.look); c.rotateZ(-v.steer * clamp(hv / 26) * 0.03); const base = c.aspect > 0.7 ? 60 : 67, fov = base + clamp(hv / 30) * 9; if (Math.abs(fov - c.fov) > 0.05) { c.fov = damp(c.fov, fov, 4, dt); c.updateProjectionMatrix(); } c.updateMatrixWorld();
  }

  say(t, sec, cls = '') { this.app.ui.message(t, sec, cls); }
  trickMsg(a, b, bad) { this.app.ui.trick(a, b, bad); }
  hud() {
    const u = this.app.ui, md = this.cfg.mode, m = this.me, v = this.player; let clock = this.clock, sub = '', pos = '', lap = ['', ''];
    if (this.state === 'intro' || this.state === 'count') clock = 0; if (RIVAL_MODES.has(md)) { const o = this.order(); pos = [m.place || o.indexOf(m) + 1, '/' + o.filter(r => !r.out).length]; }
    if (this.raceMode) lap = ['Lap', `${clamp(m.lap, 1, this.laps)}/${this.laps}`]; else if (md === 'knockout') { lap = ['Out in', Math.max(0, Math.ceil(this.left)) + 's']; } else if (md === 'trial') { clock = this.lapT0 !== undefined ? this.clock - this.lapT0 : 0; const b = this.app.store.best(this.cfg.venue.id); sub = b ? 'Best ' + fmt(b) : ''; lap = ['Lap', Math.max(1, m.lap)]; } else if (md === 'freestyle') { clock = Math.max(0, this.left); lap = ['Score', this.score.toLocaleString('en-US')]; } else if (md === 'bigair') lap = ['Jump', `${Math.min(5, this.jumps.length + 1)}/5`]; if (md === 'bigair') sub = this.jumps.reduce((a, j) => a + j.pts, 0).toLocaleString('en-US') + ' pts';
    if (this.world.climb) { const [a, b] = this.cfg.venue.alt; lap = ['Altitude ft', Math.round((a + (m.done ? 1 : clamp(this.world.climb(this.world.path.y[v.k]))) * (b - a)) / 5) * 5]; lap[1] = lap[1].toLocaleString('en-US'); }
    u.hud({ pos, clock: md === 'free' ? '' : fmt(clock, 1), sub, lap, speed: Math.round(Math.abs(v.v.length()) * 2.237), rpm: v.rpm, air: v.air > 0.22 && !v.crashed, map: this });
  }
  render() { this.app.renderer.render(this.scene, this.cam); }
  dispose() { this.app.audio.stop(); for (const r of this.racers || []) r.quad.dispose(); this.ghost?.dispose(); this.terrain?.dispose(); this.scenery?.dispose(this.scene); this.dress?.dispose(this.scene); this.fx?.dispose(); this.tracks?.dispose(); this.stage?.dispose(); this.hTex?.dispose(); this.grass?.mesh.geometry.dispose(); this.water?.geometry.dispose(); this.snow?.geometry.dispose(); this.app.renderer.renderLists.dispose(); }
}
