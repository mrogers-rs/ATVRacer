// Sky dome, sun, shadows, fog and image-based lighting for a venue.
import * as THREE from 'three';
const SUN_U = { day: 0.6, night: 0.05, sunset: 0.65, winter: 0.59 };
export class Stage {
  constructor(renderer, scene, venue, skyTex, shadowSize = 2048) {
    const L = venue.light, dir = new THREE.Vector3(...L.sun).normalize(); this.sunDir = dir; this.scene = scene;
    const fogC = new THREE.Color(venue.fog[0]); scene.fog = new THREE.FogExp2(fogC, venue.fog[1]);
    const az = Math.atan2(dir.x, dir.z) / (Math.PI * 2);
    const u = { tS: { value: skyTex }, uOff: { value: SUN_U[venue.sky] - az }, uFog: { value: fogC.clone().convertLinearToSRGB() }, uLin: { value: 0 }, uHaze: { value: venue.kind === 'stadium' ? 0.1 : 0.2 } };
    const m = new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform sampler2D tS; uniform float uOff,uLin,uHaze; uniform vec3 uFog;
        void main(){ vec3 n=normalize(d); float a=atan(n.x,n.z)*.15915494; float u=fract(a+uOff), u2=fract(a+uOff+.5)-.5; float e=asin(clamp(n.y,-1.,1.))*.63661977; vec2 uv=vec2(abs(dFdx(u))<abs(dFdx(u2))?u:u2,clamp(e,.004,.996));
          vec3 c=textureLod(tS,uv,0.).rgb; c=mix(uFog,c,smoothstep(-.02,uHaze,n.y)*.92+.08*step(.0,n.y)); if(uLin>.5) c=pow(c,vec3(2.2))*(n.y<0.?.55:1.25); gl_FragColor=vec4(c,1.); }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 40, 24), m); this.dome.frustumCulled = false; this.dome.renderOrder = -10; scene.add(this.dome);
    const env = new THREE.Scene(), dm = this.dome.clone(); env.add(dm); u.uLin.value = 1;
    if (venue.sky === 'night') for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(16, 15.5, 14.5), side: 2 })); q.position.set(x * 7, 4.6, z * 5); q.lookAt(0, 0, 0); env.add(q); }
    const pm = new THREE.PMREMGenerator(renderer); this.env = pm.fromScene(env, 0.01); pm.dispose(); u.uLin.value = 0; scene.environment = this.env.texture; scene.environmentIntensity = L.env;
    this.sun = new THREE.DirectionalLight(L.color, L.power); this.sun.castShadow = true; const s = this.sun.shadow; s.mapSize.set(shadowSize, shadowSize); this.range = 30; Object.assign(s.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 220 }); s.bias = -0.0004; s.normalBias = 0.045; s.radius = 2.2; scene.add(this.sun, this.sun.target);
    if (venue.sky === 'night') { this.fill = new THREE.DirectionalLight(0xbcd0ff, 1.3); this.fill.position.set(-0.6, 0.7, -0.5); scene.add(this.fill); }
    this.texel = 60 / shadowSize; this.basis = [new THREE.Vector3(), new THREE.Vector3()]; this.basis[0].crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize(); this.basis[1].crossVectors(dir, this.basis[0]);
    renderer.toneMappingExposure = L.exposure; this.c = new THREE.Vector3();
  }
  update(focus, fwd) { // snap the shadow frustum to texels so edges do not crawl
    const c = this.c.copy(focus); c.x += fwd.x * 16; c.z += fwd.z * 16; for (const b of this.basis) { const d = c.dot(b); c.addScaledVector(b, Math.round(d / this.texel) * this.texel - d); }
    this.sun.target.position.copy(c); this.sun.position.copy(c).addScaledVector(this.sunDir, 110);
  }
  dispose() { this.scene.remove(this.dome, this.sun, this.sun.target); if (this.fill) this.scene.remove(this.fill); this.env.dispose(); this.sun.shadow.map?.dispose(); this.dome.material.dispose(); }
}
