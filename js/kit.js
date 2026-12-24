// Shared "uber" material and a geometry builder that packs many parts into one draw call.
// Each vertex carries a palette index; colour, roughness and metalness come from per-vehicle uniforms.
import * as THREE from 'three';

export const PAL = ['paint', 'paint2', 'black', 'frame', 'alloy', 'steel', 'rubber', 'seat', 'jersey', 'pants', 'glove', 'boot', 'helmet', 'lens', 'lamp', 'cast', 'spring', 'cloth', 'sole', 'tail', 'plate'];
export const P = Object.fromEntries(PAL.map((n, i) => [n, i]));

const M4 = THREE.Matrix4, V3 = THREE.Vector3;
export class Builder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.pal = []; this.idx = []; }
  /** Add a BufferGeometry. m: Matrix4 or [x,y,z]; mirror: also add a copy reflected in x. */
  add(g, pal, m, mirror) {
    if (Array.isArray(m)) m = new M4().makeTranslation(...m);
    if (m) g = g.clone().applyMatrix4(m);
    const p = g.attributes.position, n = g.attributes.normal, ix = g.index, base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) { this.pos.push(p.getX(i), p.getY(i), p.getZ(i)); this.nor.push(n.getX(i), n.getY(i), n.getZ(i)); this.uv.push(0, 0); this.pal.push(P[pal]); }
    const c = ix ? ix.count : p.count; for (let i = 0; i < c; i++) this.idx.push(base + (ix ? ix.getX(i) : i));
    if (mirror) this.reflect(base, this.idx.length - c);
    return this;
  }
  reflect(v0, i0) {
    const v1 = this.pos.length / 3, i1 = this.idx.length, off = v1 - v0;
    for (let i = v0; i < v1; i++) { this.pos.push(-this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]); this.nor.push(-this.nor[i * 3], this.nor[i * 3 + 1], this.nor[i * 3 + 2]); this.uv.push(this.uv[i * 2], this.uv[i * 2 + 1]); this.pal.push(this.pal[i]); }
    for (let i = i0; i < i1; i += 3) this.idx.push(this.idx[i] + off, this.idx[i + 2] + off, this.idx[i + 1] + off);
  }
  /** Add a sculpted mesh. Builder.reduce, when set by the bake tool, simplifies it first. */
  sculpt(s, pal, detail = 1) {
    if (Builder.reduce) s = Builder.reduce(s, detail);
    const base = this.pos.length / 3; for (let i = 0; i < s.pos.length / 3; i++) { this.uv.push(0, 0); this.pal.push(P[pal]); }
    for (const v of s.pos) this.pos.push(v); for (const v of s.nor) this.nor.push(v); for (const i of s.idx) this.idx.push(base + i); return this;
  }
  tube(pts, r, pal, mirror, seg = 0, rad = 8) { const c = new THREE.CatmullRomCurve3(pts.map(p => new V3(...p)), false, 'catmullrom', 0.3); return this.add(new THREE.TubeGeometry(c, seg || Math.max(2, (pts.length - 1) * 5), r, rad), pal, null, mirror); }
  rod(a, b, r, pal, mirror, rad = 8, r2 = r) { const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), L = d.length(); const m = new M4().compose(A.clone().add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()), new V3(1, 1, 1)); return this.add(new THREE.CylinderGeometry(r2, r, L, rad), pal, m, mirror); }
  box(c, s, pal, mirror, rot = [0, 0, 0]) { return this.add(new THREE.BoxGeometry(...s), pal, new M4().compose(new V3(...c), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new V3(1, 1, 1)), mirror); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('aPal', new THREE.Float32BufferAttribute(this.pal, 1));
    g.setIndex(this.idx); g.computeBoundingSphere(); return g;
  }
}

const lin = h => new THREE.Color(h);
/** kit: { paint:[a,b,c], decals:CanvasTexture } */
export function uberMaterial(kit, decals, opts = {}) {
  const [a, b, c] = kit.paint, dark = new THREE.Color(c).getHSL({}).l < 0.3 ? c : '#17171a';
  const col = { paint: a, paint2: b, black: '#141416', frame: kit.frame || '#1c1c20', alloy: '#b9bcc0', steel: '#8b8d90', rubber: '#1a1919', seat: '#1b1b1d', jersey: a, pants: dark === c ? '#e9e6e0' : dark, glove: '#1d1d20', boot: '#ece9e3', helmet: b, lens: '#2b1a10', lamp: '#e8eef2', cast: '#54565a', spring: a, cloth: '#1e1e22', sole: '#232323', tail: '#a10d0d', plate: '#f6f4ee' };
  if (kit.gear) Object.assign(col, kit.gear);
  const rough = { paint: 0.3, paint2: 0.32, black: 0.55, frame: 0.38, alloy: 0.34, steel: 0.3, rubber: 0.88, seat: 0.7, jersey: 0.86, pants: 0.82, glove: 0.8, boot: 0.5, helmet: 0.2, lens: 0.06, lamp: 0.1, cast: 0.5, spring: 0.35, cloth: 0.9, sole: 0.85, tail: 0.25, plate: 0.45 };
  const metal = { alloy: 1, steel: 1, cast: 0.85, frame: 0.3, lens: 0.75, lamp: 0.4 };
  const pal = PAL.map(n => { const q = lin(col[n]); return new THREE.Vector4(q.r, q.g, q.b, rough[n]); }), met = PAL.map(n => metal[n] || 0);
  const m = new THREE.MeshStandardMaterial({ map: decals, roughness: 1, metalness: 1, envMapIntensity: 1, ...opts });
  m.userData.dirt = { value: 0 }; m.userData.fade = { value: 1 }; m.userData.dirtCol = { value: new THREE.Color(0x6b4a30) };
  m.onBeforeCompile = s => {
    s.uniforms.uPal = { value: pal }; s.uniforms.uMet = { value: met }; s.uniforms.uDirt = m.userData.dirt; s.uniforms.uFade = m.userData.fade; s.uniforms.uDirtCol = m.userData.dirtCol;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPal; varying float vPal; varying vec3 vRest; varying vec3 vRestN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPal=aPal; vRest=position; vRestN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <map_pars_fragment>', `#include <map_pars_fragment>
      varying float vPal; varying vec3 vRest; varying vec3 vRestN; uniform vec4 uPal[21]; uniform float uMet[21]; uniform float uDirt,uFade; uniform vec3 uDirtCol; float kDirt;
      // decals are projected per pixel from the rest pose; explicit gradients keep mip selection stable across zone edges
      vec4 decal(int pi, vec3 r, vec3 n, vec3 dx, vec3 dy){
        vec2 c; vec4 z; vec3 ax=vec3(1.); bool side=false; float sg=n.x>0.?-1.:1.;
        if(pi==20) return texture2D(map,vMapUv);
        if(pi==0){ if(r.y>1.) return vec4(0.); if(abs(n.x)>.62){ side=true; c=vec2((r.z-.2)/.72*sg+.5,(.88-r.y)/.46); z=n.x>0.?vec4(768,0,256,256):vec4(512,0,256,256); vec2 g=vec2(256./.72,256./.46)/1024.; if(any(lessThan(c,vec2(.02)))||any(greaterThan(c,vec2(.98)))) return vec4(0.); return textureGrad(map,(z.xy+c*z.zw)/1024.,vec2(dx.z*sg,-dx.y)*g,vec2(dy.z*sg,-dy.y)*g); }
          if(n.y<.2) return vec4(0.); c=vec2(.5-r.x/1.4,.5-r.z/2.); vec2 g=vec2(.5/1.4,.25); if(any(lessThan(c,vec2(.01)))||any(greaterThan(c,vec2(.99)))) return vec4(0.); return textureGrad(map,c*.5,-dx.xz*g,-dy.xz*g); }
        if(pi==8){ float b=n.z<0.?1.:-1.; c=vec2(.5-r.x*b/.5,(1.5-r.y)/.62); if(any(lessThan(c,vec2(.01)))||any(greaterThan(c,vec2(.99)))) return vec4(0.); z=vec4(b>0.?256.:0.,512,256,512); vec2 g=vec2(.5,.5/.62); return textureGrad(map,(z.xy+c*z.zw)/1024.,vec2(-dx.x*b,-dx.y)*g,vec2(-dy.x*b,-dy.y)*g); }
        if(pi==9){ if(n.x*r.x<0.||abs(n.x)<.25) return vec4(0.); c=vec2(r.z*sg/.3+.5,(.98-r.y)/.76); z=vec4(n.x>0.?768.:512.,512,256,512); vec2 g=vec2(.25/.3,.5/.76); if(any(lessThan(c,vec2(.02)))||any(greaterThan(c,vec2(.98)))) return vec4(0.); return textureGrad(map,(z.xy+c*z.zw)/1024.,vec2(dx.z*sg,-dx.y)*g,vec2(dy.z*sg,-dy.y)*g); }
        if(pi==12){ c=vec2((r.z-.04)*sg/.42+.5,(1.79-r.y)/.27); z=vec4(768,n.x>0.?384:256,256,128); vec2 g=vec2(.25/.42,.125/.27); if(any(lessThan(c,vec2(.02)))||any(greaterThan(c,vec2(.98)))||abs(n.x)<.3) return vec4(0.); return textureGrad(map,(z.xy+c*z.zw)/1024.,vec2(dx.z*sg,-dx.y)*g,vec2(dy.z*sg,-dy.y)*g); }
        return vec4(0.); }
      float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
      float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}`)
      .replace('#include <map_fragment>', `int pi=int(vPal+.5); vec4 pc=uPal[pi]; vec4 dc=decal(pi,vRest,normalize(vRestN),dFdx(vRest),dFdy(vRest)); diffuseColor.rgb*=mix(pc.rgb,dc.rgb/max(dc.a,.001),dc.a);
        if(uFade<1.){ vec2 fc=floor(gl_FragCoord.xy); if(fract(52.9829189*fract(dot(fc,vec2(.06711056,.00583715))))>uFade) discard; } kDirt=0.; if(uDirt>0.){ float nn=n3(vRest*7.)*.6+n3(vRest*31.)*.4; kDirt=smoothstep(1.02-uDirt*1.05,1.35-uDirt*.8,nn+.42*(1.-smoothstep(.1,1.15,vRest.y))); kDirt*=pi==13?.25:.88; diffuseColor.rgb=mix(diffuseColor.rgb,uDirtCol*(.55+nn*.6),kDirt);} `)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(pc.a,.95,kDirt); if(pi==8||pi==9) roughnessFactor=.85;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=uMet[pi]*(1.-kDirt);')
      // woven cloth and knobby rubber micro-relief
      .replace('#include <normal_fragment_maps>', `if(pi==8||pi==9||pi==17){ vec3 q=vRest*vec3(1.,1.6,1.)*16.; float e=.12; float b0=n3(q); vec3 gg=vec3(n3(q+vec3(e,0,0))-b0,n3(q+vec3(0,e,0))-b0,n3(q+vec3(0,0,e))-b0)/e; normal=normalize(normal-(viewMatrix*vec4(gg,0.)).xyz*.16); }`);
  };
  m.customProgramCacheKey = () => 'uber' + (opts.transparent ? 't' : '');
  return m;
}

/** Decal sheet, 1024². Zones: top of bodywork, shroud R/L, jersey front/back, number plate, helmet R/L, pants R/L. */
export function decalSheet(paint, number, sponsor = 'REDLINE') {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d'), [a, b, k] = paint;
  const poly = (col, pts) => { g.fillStyle = col; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); };
  const text = (t, x, y, px, col, stroke, rot = 0) => { g.save(); g.translate(x, y); g.rotate(rot); g.font = `italic 900 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; if (stroke) { g.lineWidth = px * 0.16; g.strokeStyle = stroke; g.lineJoin = 'round'; g.strokeText(t, 0, 0); } g.fillStyle = col; g.fillText(t, 0, 0); g.restore(); };
  const zone = (x, y, w, h, fn) => { g.save(); g.beginPath(); g.rect(x + 3, y + 3, w - 6, h - 6); g.clip(); g.translate(x, y); fn(); g.restore(); };
  const num = String(number);
  zone(0, 0, 512, 512, () => {
    for (const s of [-1, 1]) { const X = x => 256 + s * x;
      poly(b, [[X(62), 28], [X(104), 34], [X(208), 176], [X(166), 186]]); poly(k, [[X(110), 38], [X(122), 42], [X(222), 172], [X(212), 175]]);
      poly(b, [[X(92), 432], [X(206), 338], [X(214), 368], [X(104), 462]]); poly(k, [[X(108), 470], [X(216), 380], [X(217), 393], [X(116), 478]]);
      text(sponsor, X(138), 108, 27, a, null, s * 0.95); text(num, X(156), 398, 46, k, null, s * -0.7); }
    poly(k, [[230, 26], [282, 26], [272, 150], [240, 150]]); poly(b, [[220, 26], [225, 26], [236, 150], [232, 150]]); poly(b, [[292, 26], [287, 26], [276, 150], [280, 150]]);
  });
  for (const m of [0, 1]) {
    const X = (x, w) => m ? w - x : x;
    zone(m ? 768 : 512, 0, 256, 256, () => { const q = p => p.map(([x, y]) => [X(x, 256), y]); poly(b, q([[18, 96], [180, 46], [244, 84], [226, 150], [120, 142], [40, 150]])); poly(k, q([[40, 158], [120, 150], [224, 158], [206, 186], [116, 172], [64, 178]])); text(sponsor, X(136, 256), 112, 44, a, null, m ? 0.12 : -0.12); });
    zone(768, m ? 384 : 256, 256, 128, () => { const q = p => p.map(([x, y]) => [X(x, 256), y]); poly(a, q([[0, 26], [96, 8], [186, 22], [96, 40], [40, 74], [0, 96]])); poly(k, q([[0, 102], [44, 80], [100, 46], [196, 26], [206, 32], [108, 58], [56, 92], [0, 120]])); text(num, X(66, 256), 34, 34, b); });
    zone(m ? 768 : 512, 512, 256, 512, () => { const q = p => p.map(([x, y]) => [X(x, 256), y]); poly(a, q([[70, 20], [170, 20], [206, 300], [96, 260]])); poly(k, q([[178, 20], [196, 20], [230, 300], [214, 302]])); text(sponsor, X(140, 256), 150, 62, b, null, m ? -1.44 : 1.44); poly(k, [[40, 296], [216, 296], [224, 404], [32, 404]]); });
    zone(m ? 256 : 0, 512, 256, 512, () => {
      poly(b, [[52, 0], [204, 0], [196, 56], [128, 108], [60, 56]]); poly(k, [[50, 62], [128, 122], [206, 62], [206, 80], [128, 142], [50, 80]]);
      poly(k, [[0, 398], [128, 350], [256, 398], [256, 420], [128, 372], [0, 420]]); poly(b, [[0, 428], [128, 380], [256, 428], [256, 512], [0, 512]]);
      if (m) { text(num, 128, 236, 170, b, k); text(sponsor, 128, 56, 34, k); } else { text(sponsor, 128, 300, 58, b, k); text(num, 128, 46, 44, k); }
    });
  }
  zone(512, 256, 256, 256, () => { poly('#f6f4ee', [[0, 0], [256, 0], [256, 256], [0, 256]]); poly(a, [[0, 210], [256, 210], [256, 256], [0, 256]]); text(num, 128, 114, 170, '#121214'); text(sponsor, 128, 233, 34, '#f6f4ee'); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.flipY = false; t.premultiplyAlpha = true; return t;
}
