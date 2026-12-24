// Terrain rendering: chunked LOD mesh with photo-texture splatting, a distant ring, GPU grass, and water.
import * as THREE from 'three';
import { clamp } from './util.js';

const GROUND = { // base, rock, dirt texture sets with scale, tint and look
  stadium: { base: 'dirt', rock: 'dirt', dirt: 'dirt', sb: 0.16, sr: 0.16, sd: 0.21, tb: [0.8, 0.72, 0.64], tr: [0.85, 0.75, 0.65], rock0: 0.9, rock1: 1.2 },
  alpine: { base: 'forest', rock: 'moss', dirt: 'dirt', sb: 0.17, sr: 0.07, sd: 0.2, tb: [0.7, 0.74, 0.5], tr: [0.8, 0.72, 0.66], rock0: 0.24, rock1: 0.4, over: 'grass', alt: 1 },
  desert: { base: 'sand', rock: 'sand', dirt: 'dirt', sb: 0.11, sr: 0.045, sd: 0.2, tb: [0.93, 0.68, 0.5], tr: [0.86, 0.45, 0.3], rock0: 0.16, rock1: 0.34, strata: 1 },
  forest: { base: 'forest', rock: 'moss', dirt: 'dirt', sb: 0.17, sr: 0.08, sd: 0.2, tb: [0.66, 0.74, 0.44], tr: [0.72, 0.74, 0.68], rock0: 0.27, rock1: 0.42, over: 'grass' },
  dunes: { base: 'snow', rock: 'snow', dirt: 'sand', sb: 0.13, sr: 0.13, sd: 0.13, tb: [0.82, 0.63, 0.44], tr: [0.76, 0.57, 0.4], rock0: 0.5, rock1: 0.9, ripple: 1 },
  snow: { base: 'snow', rock: 'moss', dirt: 'dirt', sb: 0.1, sr: 0.07, sd: 0.2, tb: [0.9, 0.95, 1.03], tr: [0.6, 0.62, 0.66], rock0: 0.24, rock1: 0.38, sparkle: 1 },
};

export function noiseTexture(size = 256) {
  const d = new Uint8Array(size * size * 4); let s = 12345; const r = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let c = 0; c < 4; c++) { // tileable value-noise octaves
    const acc = new Float32Array(size * size); let amp = 1, tot = 0;
    for (let f = 4 << (c & 1); f <= 128; f *= 2) { const g = new Float32Array(f * f).map(r); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const u = x / size * f, v = y / size * f, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const G = (p, q) => g[(q % f) * f + p % f]; acc[y * size + x] += amp * ((G(i, j) * (1 - a) + G(i + 1, j) * a) * (1 - b) + (G(i, j + 1) * (1 - a) + G(i + 1, j + 1) * a) * b); } tot += amp; amp *= 0.55; }
    for (let i = 0; i < acc.length; i++) d[i * 4 + c] = clamp((acc[i] / tot - 0.5) * 1.9 + 0.5) * 255;
  }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

export function terrainMaterial(world, tex, noise) {
  const g = GROUND[world.venue.ground], t = world.venue.tint, m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const v3 = a => new THREE.Vector3(...a);
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tB: { value: tex[g.base] }, tBn: { value: tex[g.base + '_n'] }, tR: { value: tex[g.rock] }, tRn: { value: tex[g.rock + '_n'] }, tD: { value: tex[g.dirt] }, tDn: { value: tex[g.dirt + '_n'] }, tN: { value: noise }, uS: { value: v3([g.sb, g.sr, g.sd]) }, cB: { value: v3(g.tb) }, cR: { value: v3(g.tr) }, cD: { value: v3(t) }, uRock: { value: new THREE.Vector2(g.rock0, g.rock1) }, uHw: { value: world.venue.width } });
    if (g.over) s.uniforms.tO = { value: tex[g.over] };
    if (g.alt) { const P = world.path, z = world.venue.zones, y = h => P.y0 + (P.y1 - P.y0) * h; s.uniforms.tW = { value: tex.snow }; s.uniforms.tWn = { value: tex.snow_n }; s.uniforms.uZ = { value: new THREE.Vector4(y(z[0]), y(z[1]), y(0.44), y(0.82)) }; } // pavement top, snowline, treeline, solid snow
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aSplat; varying vec4 vS; varying vec3 vP; varying vec3 vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=aSplat; vP=position; vN=normal.xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vS; varying vec3 vP; varying vec3 vN; uniform sampler2D tB,tBn,tR,tRn,tD,tDn,tN; uniform vec3 uS,cB,cR,cD; uniform vec2 uRock; uniform float uHw; ${g.over ? 'uniform sampler2D tO;' : ''} ${g.alt ? 'uniform sampler2D tW,tWn; uniform vec4 uZ;' : ''}
      vec3 gN; float gRough;`)
      .replace('#include <map_fragment>', `
      vec3 wn=normalize(vN); vec2 uv=vP.xz; float dist=length(vViewPosition); float nearF=1.-smoothstep(30.,140.,dist);
      vec4 n1=texture2D(tN,uv*.021), n2=texture2D(tN,uv*.0037), n3=texture2D(tN,uv*.11);
      // base layer: two scales mixed so tiling never lines up
      vec3 b0=texture2D(tB,uv*uS.x).rgb, b1=texture2D(tB,uv.yx*uS.x*.23+.31).rgb; vec3 cb=mix(b0,b1,.25+.5*n1.r);
      ${g.over ? 'vec3 ov=mix(texture2D(tO,uv*.12).rgb,texture2D(tO,uv.yx*.031).rgb,.4); cb=mix(cb*1.05,ov*vec3(.92,1.0,.9),smoothstep(.36,.62,n1.g*.6+n2.r*.5)*smoothstep(.1,.9,vS.b));' : ''}
      cb*=cB*(.78+.44*n2.g); vec3 nb=texture2D(tBn,uv*uS.x).xyz*2.-1.;
      ${g.ripple ? 'float rp=sin((uv.x*.8+uv.y*.35)*9.+n1.r*9.+n3.g*2.5); nb.xy+=vec2(.8,.35)*rp*.22*nearF*(1.-vS.r); cb*=1.+rp*.035*nearF;' : ''}
      ${g.alt ? `float bare=smoothstep(uZ.z-24.,uZ.z+20.,vP.y+(n1.g-.5)*46.); vec3 scree=mix(texture2D(tR,uv*.09).rgb,texture2D(tR,uv.yx*.023).rgb,.4)*cR*vec3(1.04,.96,.88); cb=mix(cb,scree,bare);` : ''}
      // rock on steep faces, projected from the side
      float slope=1.-wn.y; vec2 ru=abs(wn.x)>abs(wn.z)?vP.zy:vP.xy; vec3 cr=mix(texture2D(tR,ru*uS.y).rgb,texture2D(tR,ru*uS.y*.21+.2).rgb,.4)*cR; vec3 nr=texture2D(tRn,ru*uS.y).xyz*2.-1.;
      ${g.strata ? 'float st=sin(vP.y*1.15+n1.r*2.2)*.5+.5, st2=sin(vP.y*4.3+n1.g*3.); cr*=mix(vec3(.72,.62,.6),vec3(1.18,1.06,.98),st)*(1.+st2*.09);' : ''}
      float wR=smoothstep(uRock.x,uRock.y,slope+(n1.b-.5)*.16)*(1.-vS.r);
      // track dirt with wheel-worn grooves running along the lane
      float lat=(vS.g*2.-1.)*uHw; float gv=sin(lat*5.2+n1.a*7.+n2.b*5.), gv2=sin(lat*13.+n1.r*11.);
      vec3 d0=texture2D(tD,uv*uS.z).rgb,d1=texture2D(tD,uv.yx*uS.z*.27+.13).rgb; vec3 cd=mix(d0,d1,.3+.4*n1.b)*cD; vec3 nd=texture2D(tDn,uv*uS.z).xyz*2.-1.;
      float inLane=smoothstep(1.,.82,abs(vS.g*2.-1.)*1.05); float worn=inLane*(1.-smoothstep(.0,.75,abs(abs(vS.g*2.-1.)-.28)*2.4));
      cd*=mix(1.12,.78,worn*(.45+.4*n1.g)); cd*=1.+(gv*.055+gv2*.03)*inLane*nearF; cd*=.86+.32*n3.r;
      nd.xy+=vec2(gv*.16+gv2*.1,0.)*inLane*nearF;
      float wD=smoothstep(.3,.7,vS.r+(n3.g-.5)*.55*(1.-abs(vS.r*2.-1.)));
      ${g.alt ? `float lm=lat/uHw*2.; // -1..1 across the road
      float pv=1.-smoothstep(uZ.x-1.2,uZ.x+1.2,vP.y+(n3.r-.5)*2.4), pEdge=smoothstep(.42,.58,vS.r); float ag=texture2D(tD,uv*.9).g, crack=smoothstep(.035,.0,abs(n3.a-.5))*smoothstep(.5,.75,n1.g)*nearF;
      vec3 asph=vec3(.088,.09,.095)*(.55+1.15*ag)*(.82+.36*n1.b)*(1.-.55*crack); float aw=fwidth(lat)+.01, yl=smoothstep(.055+aw,.055,abs(abs(lat)-.16)), wl=smoothstep(.075+aw,.075,abs(abs(lat)-uHw*.5+.75)); float wear=.55+.45*smoothstep(.25,.5,n3.b);
      asph=mix(asph,vec3(.62,.4,.05),yl*wear); asph=mix(asph,vec3(.62,.62,.6),wl*wear); cd=mix(cd,asph,pv); nd=mix(nd,vec3((ag-.4)*.5,(n3.g-.5)*.2,1.),pv); wD=mix(wD,pEdge,pv);
      vec3 sn=mix(texture2D(tW,uv*.1).rgb,texture2D(tW,uv.yx*.026+.4).rgb,.45)*vec3(.9,.95,1.03), snn=texture2D(tWn,uv*.1).xyz*2.-1.; float sl=vP.y+(n1.r-.5)*26.+(n3.g-.5)*7.;
      float wS=smoothstep(uZ.y-7.,uZ.y+9.,sl), wSr=smoothstep(uZ.y-5.,uZ.y+4.,vP.y+(n3.g-.5)*7.+(1.-worn)*3.); vec3 pack=sn*mix(.9,.66,worn*(.5+.5*n1.g))*(1.+(gv*.05+gv2*.03)*inLane*nearF); pack=mix(pack,cd,smoothstep(.62,.8,n3.a*.6+worn*.3)*.45); cd=mix(cd,pack,wSr); nd=mix(nd,snn,wSr*.7);
      float hold=wS*(1.-smoothstep(.34,.52,slope+(n1.b-.5)*.2)); cb=mix(cb,sn,wS); nb=mix(nb,snn,wS); wR*=1.-hold;` : 'float pv=0.;'}
      vec3 col=mix(cb,cr,wR); col=mix(col,cd,wD); vec3 tn=mix(mix(nb,nr,wR),nd,wD);
      col*=mix(.5,1.12,vS.a); col*=.92+.16*n2.a;
      gN=normalize(wn+vec3(tn.x,0.,-tn.y)*(.85*nearF+.25)*mix(1.,1.15,wD));
      gRough=mix(mix(.93,.86,wR),mix(mix(.96,.74,worn*n1.g),.8,pv),wD); ${g.sparkle ? 'float sp=step(.988,fract(sin(dot(floor(uv*38.),vec2(12.9898,78.233)))*43758.5453))*(1.-wD)*(1.-wR)*nearF; gRough=mix(gRough,.12,sp); gRough=mix(gRough,.7,(1.-wD)*(1.-wR)*.6);' : ''}
      diffuseColor.rgb=col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;').replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);');
  };
  m.customProgramCacheKey = () => 'terrain-' + world.venue.ground; return m;
}

const C = 64; // cells per chunk side
let indexSets = null;
function lodIndices() { // shared index buffers for 3 LODs, each with a skirt to hide cracks
  if (indexSets) return indexSets; const W = C + 1, S0 = W * W;
  indexSets = [1, 2, 4].map(st => {
    const ix = []; for (let j = 0; j < C; j += st) for (let i = 0; i < C; i += st) { const a = j * W + i, b = a + st, c = a + st * W, d = c + st; ix.push(a, c, b, b, c, d); }
    const edge = [i => i, i => C * W + i, i => i * W, i => i * W + C];
    for (let e = 0; e < 4; e++) for (let i = 0; i < C; i += st) { const a = edge[e](i), b = edge[e](i + st), sa = S0 + e * W + i, sb = S0 + e * W + i + st; if (e === 0 || e === 3) ix.push(a, b, sa, b, sb, sa); else ix.push(a, sa, b, b, sa, sb); }
    return new THREE.BufferAttribute(new Uint16Array(ix), 1);
  }); return indexSets;
}

export class Terrain {
  constructor(world, tex, noise) {
    const hf = world.hf; this.group = new THREE.Group(); this.mat = terrainMaterial(world, tex, noise); this.chunks = []; const L = lodIndices(), W = C + 1, n = W * W + 4 * W, nor = { x: 0, y: 0, z: 0 };
    for (let cj = 0; cj < hf.nz / C; cj++) for (let ci = 0; ci < hf.nx / C; ci++) {
      const p = new Float32Array(n * 3), no = new Int8Array(n * 4), sp = new Uint8Array(n * 4);
      const put = (v, i, j, drop) => { const gi = ci * C + i, gj = cj * C + j, k = gj * hf.w + gi, x = hf.ox + gi * hf.cell, z = hf.oz + gj * hf.cell; p[v * 3] = x; p[v * 3 + 1] = hf.h[k] - drop; p[v * 3 + 2] = z; hf.normal(x, z, nor, hf.cell * 0.9); no[v * 4] = nor.x * 127; no[v * 4 + 1] = nor.y * 127; no[v * 4 + 2] = nor.z * 127; for (let c = 0; c < 4; c++) sp[v * 4 + c] = hf.splat[k * 4 + c]; };
      for (let j = 0; j <= C; j++) for (let i = 0; i <= C; i++) put(j * W + i, i, j, 0);
      for (let i = 0; i <= C; i++) { put(W * W + i, i, 0, 1.4); put(W * W + W + i, i, C, 1.4); put(W * W + 2 * W + i, 0, i, 1.4); put(W * W + 3 * W + i, C, i, 1.4); }
      const geos = L.map(ix => { const g = new THREE.BufferGeometry(); g.setIndex(ix); return g; }), A = [['position', p, 3, false], ['normal', no, 4, true], ['aSplat', sp, 4, true]].map(([nm, a, s, z]) => [nm, new THREE.BufferAttribute(a, s, z)]);
      for (const g of geos) for (const [nm, a] of A) g.setAttribute(nm, a);
      geos[0].computeBoundingSphere(); geos[0].computeBoundingBox(); geos[1].boundingSphere = geos[2].boundingSphere = geos[0].boundingSphere;
      const m = new THREE.Mesh(geos[0], this.mat); m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); this.chunks.push({ m, geos, x: geos[0].boundingSphere.center.x, z: geos[0].boundingSphere.center.z });
    }
    this.size = C * hf.cell; if (world.outdoor) this.group.add(this.ring(world));
  }
  ring(world) { // coarse land out to the horizon
    const N = 72, S = 6200, p = [], no = [], sp = [], ix = [], half = 384; const warp = t => { const s = Math.sign(t), a = Math.abs(t); return s * (a * half * 1.6 + a ** 3 * (S / 2 - half * 1.6)); };
    const H = (x, z) => world.base(x, z) - (Math.max(Math.abs(x), Math.abs(z)) < half + 10 ? 9 : 0);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const x = warp(i / N * 2 - 1), z = warp(j / N * 2 - 1), e = 14 + Math.hypot(x, z) * 0.02, dx = H(x - e, z) - H(x + e, z), dz = H(x, z - e) - H(x, z + e), l = 1 / Math.hypot(dx, 2 * e, dz); p.push(x, H(x, z), z); no.push(dx * l, 2 * e * l, dz * l); sp.push(0, 0.5, 1, 0.85); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; const inside = [a, b, c, d].every(v => Math.max(Math.abs(p[v * 3]), Math.abs(p[v * 3 + 2])) < half - 12); if (!inside) ix.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(no, 3)); g.setAttribute('aSplat', new THREE.Float32BufferAttribute(sp, 4)); g.setIndex(ix); const m = new THREE.Mesh(g, this.mat); m.frustumCulled = false; return m;
  }
  update(cam, q) { for (const c of this.chunks) { const d = Math.hypot(cam.x - c.x, cam.z - c.z) / this.size, l = d < 1.35 * q ? 0 : d < 3 * q ? 1 : 2; const g = c.geos[l]; if (c.m.geometry !== g) c.m.geometry = g; } }
  dispose() { for (const c of this.chunks) c.geos.forEach(g => g.dispose()); this.mat.dispose(); }
}

export function heightTexture(world) {
  const hf = world.hf, d = new Float32Array(hf.h.length * 4); for (let i = 0; i < hf.h.length; i++) { d[i * 4] = hf.h[i]; d[i * 4 + 1] = hf.splat[i * 4 + 2] / 255 * (world.climb ? clamp((0.46 - world.climb(hf.h[i])) * 9) : 1); }
  const t = new THREE.DataTexture(d, hf.w, hf.nz + 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t;
}

/** Grass that lives entirely on the GPU: a patch of tufts wraps around the camera and samples the heightmap. */
export class Grass {
  constructor(world, hTex, noise, kind, count, sun) {
    const hf = world.hf, R = 34, look = { forest: { a: 0x47601f, b: 0x93a04a, h: 0.42, w: 0.5 }, desert: { a: 0x8a7446, b: 0xc7ab70, h: 0.3, w: 0.45 }, dunes: { a: 0x7d7b45, b: 0xcbbb7a, h: 0.62, w: 0.5 } }[kind];
    const g = new THREE.InstancedBufferGeometry(), pos = [], uv = [], ix = [], blades = 7; let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let b = 0; b < blades; b++) { const a = r() * 6.28, ox = (r() - 0.5) * 0.34, oz = (r() - 0.5) * 0.34, l = 0.25 + r() * 0.4, h = 0.6 + r() * 0.55, w = 0.022 + r() * 0.014, dx = Math.cos(a), dz = Math.sin(a), k = pos.length / 3; for (const [t, ww] of [[0, 1], [0.55, 0.75], [1, 0]]) for (const e of ww ? [-1, 1] : [0]) { pos.push(ox + dx * l * t * t - dz * w * e * ww, h * t * (1 - 0.18 * t), oz + dz * l * t * t + dx * w * e * ww); uv.push(b / blades, t); } ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(ix); // without normals three compiles the flat-shaded variant
    const off = new Float32Array(count * 4); for (let i = 0; i < count; i++) { off[i * 4] = r(); off[i * 4 + 1] = r(); off[i * 4 + 2] = r() * 6.28; off[i * 4 + 3] = r(); } g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); g.instanceCount = count;
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }); this.u = { uCam: { value: new THREE.Vector2() }, uTime: { value: 0 }, tH: { value: hTex }, tN: { value: noise }, uHf: { value: new THREE.Vector4(hf.ox, hf.oz, hf.cell, R) }, uA: { value: new THREE.Color(look.a) }, uB: { value: new THREE.Color(look.b) }, uHW: { value: new THREE.Vector2(look.h, look.w) } };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 aOff; uniform vec2 uCam,uHW; uniform float uTime; uniform sampler2D tH,tN; uniform vec4 uHf; varying vec2 vG; varying float vSh;
        vec2 hAt(vec2 p){ vec2 q=(p-uHf.xy)/uHf.z; ivec2 i=ivec2(floor(q)); vec2 f=q-vec2(i); vec2 a=texelFetch(tH,i,0).rg,b=texelFetch(tH,i+ivec2(1,0),0).rg,c=texelFetch(tH,i+ivec2(0,1),0).rg,d=texelFetch(tH,i+ivec2(1,1),0).rg; return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
        .replace('#include <begin_vertex>', `float D=uHf.w*2.; vec2 c=aOff.xy*D; vec2 wp=c+floor((uCam-c)/D+.5)*D; vec2 h=hAt(wp); vec4 nn=texture2D(tN,wp*.012);
          float ds=length(wp-uCam), keep=smoothstep(.35,.62,nn.r*.7+aOff.w*.42)*step(.55,h.y)*(1.-smoothstep(uHf.w*.72,uHf.w*.98,ds));
          float sc=keep*(.65+.7*aOff.w); float cs=cos(aOff.z),sn=sin(aOff.z); vec3 q=position*vec3(uHW.y*2.,uHW.x,uHW.y*2.)*sc; vec3 transformed=vec3(q.x*cs-q.z*sn,q.y,q.x*sn+q.z*cs);
          float wind=sin(uTime*1.7+wp.x*.35+wp.y*.27)*.5+sin(uTime*3.9+wp.x*1.1)*.2; transformed.xz+=vec2(.09,.05)*wind*uv.y*uv.y*sc; transformed+=vec3(wp.x,h.x-.02,wp.y); vG=vec2(uv.y,aOff.w); vSh=nn.g;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vG; varying float vSh; uniform vec3 uA,uB;').replace('#include <map_fragment>', 'diffuseColor.rgb=mix(uA*.55,mix(uA,uB,.35+.65*vG.y),vG.x)*(.75+.5*vSh);').replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
    };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
  }
  update(cam, fwd, t) { this.u.uCam.value.set(cam.x + fwd.x * 24, cam.z + fwd.z * 24); this.u.uTime.value = t; }
}

export function makeWater(world, hTex, noise) {
  const hf = world.hf, u = { uTime: { value: 0 }, tH: { value: hTex }, tN: { value: noise }, uHf: { value: new THREE.Vector4(hf.ox, hf.oz, hf.cell, hf.nx) } };
  const m = new THREE.MeshStandardMaterial({ color: 0x2b4a56, roughness: 0.16, metalness: 0.1, envMapIntensity: 1.2 });
  m.onBeforeCompile = s => { Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform float uTime; uniform sampler2D tH,tN; uniform vec4 uHf; vec3 gN; float gF;').replace('#include <map_fragment>', `
      vec2 p=vP.xz; float t=uTime; vec4 a=texture2D(tN,p*.021+vec2(t*.012,t*.004)),b=texture2D(tN,p.yx*.053-vec2(t*.017,0.)),c=texture2D(tN,p*.0051+t*.002); vec2 g=(a.rg-.5)*.42+(b.gb-.5)*.3+(c.rg-.5)*.25; float far=smoothstep(60.,900.,length(vViewPosition)); g*=1.-.65*far; gN=normalize(vec3(g.x,1.,g.y));
      vec2 q=(p-uHf.xy)/uHf.z; float dep=6.; if(q.x>1.&&q.y>1.&&q.x<uHf.w-1.&&q.y<uHf.w-1.){ ivec2 i=ivec2(floor(q)); vec2 f=q-vec2(i); dep=-mix(mix(texelFetch(tH,i,0).r,texelFetch(tH,i+ivec2(1,0),0).r,f.x),mix(texelFetch(tH,i+ivec2(0,1),0).r,texelFetch(tH,i+ivec2(1,1),0).r,f.x),f.y); }
      float wave=sin(dep*2.6+t*1.1+a.r*4.); gF=smoothstep(.75,.98,wave*.5+.5+(b.r-.5)*.5)*smoothstep(3.6,.2,dep)*.8+smoothstep(.35,.0,dep+(a.g-.5)*.3); gF=clamp(gF,0.,1.);
      diffuseColor.rgb=mix(mix(vec3(.24,.4,.38),vec3(.035,.085,.11),smoothstep(0.,3.5,dep)),vec3(.92,.9,.88),gF);`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(.14,.9,gF);').replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);'); };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000).rotateX(-Math.PI / 2), m); mesh.position.y = world.venue.water; mesh.update = t => { u.uTime.value = t; }; return mesh;
}
