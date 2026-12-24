import * as THREE from 'three';
import { loadModels } from './models.js';
import { noiseTexture } from './terrain.js';
import { Stage } from './stage.js';
import { Quad, idleState } from './quad.js';
import { Session } from './session.js';
import { Audio } from './audio.js';
import { Input } from './input.js';
import { UI } from './ui.js';
import { ATVS, PAINTS, RIVALS } from './specs.js';
import { VENUES, venueById } from './venues.js';
import { SERIES, POINTS, DIFFICULTY } from './modes.js';
import { clamp } from './util.js';

const $ = s => document.querySelector(s);
class Store { // per-browser records; everything still works if storage is blocked
  constructor() { this.m = {}; try { this.m = JSON.parse(localStorage.getItem('atvracer') || '{}'); } catch { /* storage unavailable */ } }
  save() { try { localStorage.setItem('atvracer', JSON.stringify(this.m)); } catch { /* full or blocked */ } }
  get settings() { return this.m.settings || {}; } set settings(s) { this.m.settings = s; this.save(); }
  best(v) { return this.m.lap?.[v] || null; } setBest(v, t, g) { (this.m.lap ||= {})[v] = t; try { localStorage.setItem('atvracer-ghost-' + v, JSON.stringify(g)); } catch { /* skip the ghost */ } this.save(); }
  ghost(v) { try { return JSON.parse(localStorage.getItem('atvracer-ghost-' + v)); } catch { return null; } }
  score(k) { return this.m.hi?.[k] || 0; } high(k, s) { if (s > this.score(k)) { (this.m.hi ||= {})[k] = s; this.save(); return true; } return false; }
}

class App {
  constructor() {
    this.store = new Store(); this.settings = { difficulty: 'Pro', muted: false, quality: 'Auto', atv: 0, paint: 0, ...this.store.settings }; if (!DIFFICULTY[this.settings.difficulty]) this.settings.difficulty = 'Pro'; this.settings.atv = clamp(this.settings.atv | 0, 0, ATVS.length - 1); this.settings.paint = clamp(this.settings.paint | 0, 0, PAINTS.length - 1);
    this.renderer = new THREE.WebGLRenderer({ canvas: $('#view'), antialias: true, powerPreference: 'high-performance' }); const r = this.renderer; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.toneMapping = THREE.ACESFilmicToneMapping; r.setClearColor(0x1a110d);
    this.audio = new Audio(); this.audio.muted = this.settings.muted; this.input = new Input($('#app')); this.ui = new UI(this); this.tex = new Map(); this.mode = 'home'; this.pr = 1; this.ms = 16; this.pending = { mode: 'race', venue: VENUES[0] }; this.phone = matchMedia('(pointer:coarse)').matches; this.applyQuality(); this.resize();
    addEventListener('resize', () => this.resize()); new ResizeObserver(() => this.resize()).observe($('#app')); document.addEventListener('visibilitychange', () => { if (document.hidden) { if (this.session && this.mode === 'play') this.pause(); this.audio.suspend(true); } else if (this.mode !== 'pause') this.audio.suspend(false); });
    for (const t of ['pointerdown', 'pointerup', 'touchend', 'click']) addEventListener(t, () => this.audio.unlock(), { capture: true, passive: true }); addEventListener('keydown', e => { this.audio.unlock(); if (this.mode === 'play') { if (e.code === 'KeyR') this.session.manualReset(); if (e.code === 'KeyP' || e.code === 'Escape') this.pause(); } else if (this.mode === 'pause' && (e.code === 'KeyP' || e.code === 'Escape')) this.action('resume'); });
    r.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); $('#loadText').textContent = 'Graphics were interrupted. Reload the page to continue.'; $('#load').classList.remove('off'); });
  }
  applyQuality() { const q = this.settings.quality; this.quality = q === 'High' ? 1 : q === 'Low' ? 0.45 : this.phone ? 0.75 : 1; this.maxPR = Math.min(devicePixelRatio || 1, q === 'High' ? 2 : q === 'Low' ? 1 : this.phone ? 1.7 : 1.5); this.pr = this.maxPR; }
  resize() { const e = $('#app'), w = e.clientWidth || 360, h = e.clientHeight || 640; this.w = w; this.h = h; this.renderer.setPixelRatio(this.pr); this.renderer.setSize(w, h, false); this.pxH = h * this.pr; this.session?.aspect(w / h); if (this.garage) { this.garage.cam.aspect = w / h; this.garage.cam.updateProjectionMatrix(); } }
  adapt(dt) { // trade resolution for frame rate when set to Auto
    if (this.settings.quality !== 'Auto') return; this.ms += (dt * 1000 - this.ms) * 0.03; this.adT = (this.adT || 0) + dt; if (this.adT < 1.6) return; this.adT = 0; let p = this.pr; if (this.ms > 23) p *= 0.86; else if (this.ms < 17.4) p *= 1.07; p = clamp(p, Math.min(0.62, this.maxPR), this.maxPR); if (Math.abs(p - this.pr) > 0.03) { this.pr = p; this.resize(); } }
  progress = (v, t) => { $('#load i').style.transform = `scaleX(${v})`; if (t) $('#loadText').textContent = t; };
  flash() { const f = $('#flash'); f.style.transition = 'none'; f.style.opacity = 1; requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transition = ''; f.style.opacity = 0; })); }
  buzz(ms) { if (ms > 12) try { navigator.vibrate?.(Math.round(ms)); } catch { /* unsupported */ } }
  loadTex(url, srgb, wrap = true) { if (!this.tex.has(url)) this.tex.set(url, new THREE.TextureLoader().loadAsync(url).then(t => { if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(this.phone ? 4 : 8, this.renderer.capabilities.getMaxAnisotropy()); return t; })); return this.tex.get(url); }
  async textures(names) { const o = {}; await Promise.all(names.map(async n => { o[n] = await this.loadTex(`assets/tex/${n}.webp`, !n.endsWith('_n')); })); return o; }
  async sky(n) { const t = await this.loadTex(`assets/sky/${n}.webp`, false, false); t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t; }

  async init() {
    this.progress(0.1, 'Unloading the trailer'); this.audio.preload(); const fonts = Promise.all(['900 italic 20px', '800 italic 20px', '700 20px', '600 20px'].map(f => document.fonts.load(f + ' "Barlow Condensed"').catch(() => {}))); await Promise.all([loadModels(), fonts, this.textures(['dirt', 'dirt_n']), this.sky('sunset')]); this.progress(0.8, 'Fuelling up'); this.noise = noiseTexture(); await this.makeGarage(); this.progress(1, 'Ready'); this.ui.gate(); this.last = performance.now(); this.renderer.setAnimationLoop(t => this.frame(t)); setTimeout(() => $('#load').classList.add('off'), 120);
  }
  async makeGarage() { // menu backdrop: your quad on packed dirt at sundown
    const s = new THREE.Scene(), v = { ...venueById('saltwind'), kind: 'outdoor', fog: [0xb08a86, 0.02] }, t = await this.textures(['dirt', 'dirt_n']); const st = new Stage(this.renderer, s, v, await this.sky('sunset'), 2048); st.dome.material.uniforms.uHaze.value = 0.12; const g = new THREE.PlaneGeometry(240, 240, 1, 1), u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, u.getX(i) * 52, u.getY(i) * 52); const fl = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t.dirt, normalMap: t.dirt_n, normalScale: new THREE.Vector2(1.6, 1.6), color: 0xdcae88, roughness: 0.96 })); fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; s.add(fl); const cam = new THREE.PerspectiveCamera(36, this.w / this.h, 0.1, 6000); this.garage = { s, st, cam, a: 0.8, state: idleState() }; this.garage.state.sit = 0; this.refreshQuad(); }
  refreshQuad() { const g = this.garage, a = ATVS[this.settings.atv]; g.quad?.dispose(); g.quad = new Quad(a.style, PAINTS[this.settings.paint], a.number, { hero: true }).addTo(g.s); g.quad.mat.userData.dirt.value = 0.12; }
  frame(now) {
    const dt = clamp((now - this.last) / 1000, 0.001, 0.1); this.last = now;
    if (this.mode === 'play') { this.adapt(dt); this.session.update(Math.min(dt, 0.05)); this.session.render(); } else if (this.mode === 'pause' || this.mode === 'busy') { if (this.session && this.mode === 'pause' && this.dirtyView) { this.session.render(); this.dirtyView = false; } }
    else if (this.mode === 'results') { this.session.update(Math.min(dt, 0.05)); this.session.render(); }
    else { const g = this.garage, ride = this.mode === 'ride', T = now / 1000; g.a += dt * (ride ? 0.42 : 0.1); g.state.steer = Math.sin(T * 0.6) * 0.35; g.state.steerAng = g.state.steer * 0.5; g.quad.sync(g.state, dt, null); const A = ride ? g.a : 0.72 + Math.sin(g.a) * 0.22, D = ride ? 7.6 : 8.1, wide = Math.max(1, 0.56 / g.cam.aspect); g.cam.position.set(Math.sin(A) * D * wide, ride ? 1.9 : 1.05, Math.cos(A) * D * wide); g.cam.lookAt(0, ride ? 0.28 : 0.42, 0); const oy = ride ? clamp((800 - this.h) / 1700, 0.02, 0.1) : 0.115; g.cam.setViewOffset(this.w, this.h, 0, this.h * oy, this.w, this.h); g.st.update(g.quad.group.position, { x: 0, z: 0 }); this.renderer.toneMappingExposure = 1.05; this.renderer.render(g.s, g.cam); }
  }
  saveSettings() { this.store.settings = this.settings; }
  action(a, v) {
    const s = this.settings, p = this.pending, u = this.ui;
    switch (a) {
      case 'soundon': case 'soundoff': s.muted = a === 'soundoff'; this.audio.setMuted(s.muted); this.saveSettings(); if (!s.muted) this.audio.rev(ATVS[s.atv]); u.home(); break;
      case 'mode': p.mode = v; this.series = null; if (v === 'series') { this.series = { round: 0, pts: new Map([['You', 0], ...RIVALS.slice(0, 5).map(r => [r.name, 0])]) }; p.venue = venueById(SERIES[0]); this.mode = 'ride'; u.ride(); } else { this.mode = 'venue'; u.venues(v); } break;
      case 'venue': p.venue = venueById(v); this.mode = 'ride'; u.ride(); break;
      case 'back': if (this.mode === 'ride' && p.mode !== 'series') { this.mode = 'venue'; u.venues(p.mode); } else { this.mode = 'home'; u.home(); } break;
      case 'how': this.mode = 'venue'; u.how(); break;
      case 'atv': s.atv = (s.atv + +v + ATVS.length) % ATVS.length; s.paint = PAINTS.findIndex(q => q.join() === ATVS[s.atv].colors.join()); if (s.paint < 0) s.paint = 0; this.saveSettings(); this.refreshQuad(); u.ride(); break;
      case 'paint': s.paint = +v; this.saveSettings(); this.refreshQuad(); u.ride(); break;
      case 'diff': { const k = Object.keys(DIFFICULTY); s.difficulty = k[(k.indexOf(s.difficulty) + 1) % k.length]; this.saveSettings(); u.home(); break; }
      case 'quality': { const k = ['Auto', 'High', 'Low']; s.quality = k[(k.indexOf(s.quality) + 1) % 3]; this.applyQuality(); this.resize(); this.saveSettings(); u.home(); break; }
      case 'sound': s.muted = !s.muted; this.audio.setMuted(s.muted); this.saveSettings(); this.mode === 'pause' ? u.paused() : u.home(); break;
      case 'go': this.play(); break;
      case 'resume': this.mode = 'play'; u.menuEl.hidden = true; u.showHud(true); this.input.enabled = true; this.last = performance.now(); this.audio.suspend(false); break;
      case 'restart': this.play(); break;
      case 'next': p.venue = venueById(SERIES[this.series.round]); this.play(); break;
      case 'quit': this.session?.dispose(); this.session = null; this.series = null; this.input.enabled = false; this.audio.suspend(false); this.audio.stop(); u.showHud(false); this.mode = 'home'; u.home(); break;
    }
  }
  async play() {
    if (this.mode === 'busy') return; this.mode = 'busy'; const p = this.pending, s = this.settings; this.audio.suspend(false); $('#load').classList.remove('off'); this.progress(0, 'Loading ' + p.venue.name); this.ui.menuEl.hidden = true; this.ui.showHud(false); this.session?.dispose(); this.session = null; await new Promise(r => setTimeout(r, 60));
    const ses = new Session(this, { mode: p.mode, venue: p.venue, atv: ATVS[s.atv], paint: PAINTS[s.paint], difficulty: s.difficulty, round: this.series?.round || 0, laps: p.mode === 'series' ? (p.venue.kind === 'stadium' ? 2 : 1) : 0 });
    try { this.session = ses; await ses.build(this.progress); } catch (e) { console.error(e); ses.dispose(); this.session = null; this.progress(0, 'That venue failed to load. Reload the page to try again.'); return; }
    this.input.clear(); this.input.enabled = true; this.ms = 16; this.adT = -2; this.ui.showHud(true); this.mode = 'play'; this.last = performance.now(); $('#load').classList.add('off'); if (document.hidden) this.pause();
  }
  pause() { if (this.mode !== 'play') return; this.mode = 'pause'; this.dirtyView = true; this.input.enabled = false; this.input.clear(); this.audio.suspend(true); this.ui.showHud(false); this.ui.paused(); }
  results(r) { this.mode = 'results'; this.input.enabled = false; this.input.clear(); this.ui.showHud(false); if (this.series) { for (const q of r.table) this.series.pts.set(q.name, (this.series.pts.get(q.name) || 0) + POINTS[q.place - 1]); this.series.round++; } this.ui.results(r, this.series); }
}
const app = new App(); window.__app = app;
app.init().catch(e => { console.error(e); $('#loadText').textContent = 'Could not start 3D graphics on this device.'; });
