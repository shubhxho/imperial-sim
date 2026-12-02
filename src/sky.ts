import * as THREE from 'three';
import { nightUniform } from './world';

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const C = (h: number) => new THREE.Color(h);

export class Sky {
  sun = new THREE.DirectionalLight(0xffffff, 2.5);
  moon = new THREE.DirectionalLight(0x7f96d8, 0);
  hemi = new THREE.HemisphereLight(0xbcd6ff, 0x7a6f5a, 0.6);
  dome: THREE.Mesh;
  stars: THREE.Points;
  moonDisc: THREE.Mesh;
  fog: THREE.Fog;
  u = {
    top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, glow: { value: 1 },
    cloudCol: { value: new THREE.Color() }, cloudShade: { value: new THREE.Color() }, time: { value: 0 }, night: { value: 0 },
  };
  dir = new THREE.Vector3();
  night = 0; day = 1; dusk = 0; elev = 1;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    this.fog = new THREE.Fog(0xbfd3e6, 250, 1700);
    scene.fog = this.fog;
    scene.add(this.hemi, this.sun, this.sun.target, this.moon, this.moon.target);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera; c.left = -230; c.right = 230; c.top = 230; c.bottom = -230; c.near = 10; c.far = 1400;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.7; this.sun.shadow.radius = 2.5;

    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vP;
uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir; uniform vec3 sunCol; uniform float glow;
uniform vec3 cloudCol; uniform vec3 cloudShade; uniform float time; uniform float night;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vP);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(bot, mid, smoothstep(0.0, 0.18, h));
  col = mix(col, top, smoothstep(0.12, 0.8, h));
  // sun glow & halo
  float sd = max(dot(d, normalize(sunDir)), 0.0);
  col += sunCol * (pow(sd, 6.0) * 0.28 + pow(sd, 48.0) * 0.55 + pow(sd, 700.0) * 2.5) * glow;
  // clouds
  if (d.y > 0.02) {
    vec2 p = d.xz / (d.y + 0.22) * 1.6 + vec2(time * 0.012, time * 0.006);
    float n = fbm(p);
    float cover = smoothstep(0.50, 0.80, n) * smoothstep(0.02, 0.25, d.y);
    float lightSide = clamp(0.5 + 0.5 * (fbm(p + sunDir.xz * 0.15) - n) * 6.0, 0.0, 1.0);
    vec3 cc = mix(cloudShade, cloudCol, lightSide);
    col = mix(col, cc, cover * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(2800, 32, 20), mat);
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    const sp: number[] = [];
    for (let i = 0; i < 1100; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      if (u < 0.03) { i--; continue; }
      sp.push(Math.cos(a) * r * 2600, u * 2600, Math.sin(a) * r * 2600);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    scene.add(this.stars);
    this.moonDisc = new THREE.Mesh(new THREE.CircleGeometry(60, 28), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.3, 2.6), fog: false, depthWrite: false }));
    scene.add(this.moonDisc);
  }

  /** hour in [0,24) */
  update(hour: number, follow: THREE.Vector3, camera: THREE.Camera, t: number) {
    const a = ((hour - 6) / 12) * Math.PI;
    this.dir.set(Math.cos(a), Math.sin(a), 0.38).normalize();
    const elev = this.dir.y;
    const day = smooth(-0.1, 0.3, elev);
    const dusk = 1 - smooth(0.02, 0.4, Math.abs(elev - 0.04)); // golden hour weight (low sun)
    const night = 1 - smooth(-0.2, 0.0, elev);
    this.night = night; this.day = day; this.dusk = dusk; this.elev = elev;

    this.sun.position.copy(follow).addScaledVector(this.dir, 700);
    this.sun.target.position.copy(follow);
    this.sun.intensity = 2.5 * smooth(-0.04, 0.3, elev);
    const warm = new THREE.Color().lerpColors(C(0xfff4e0), C(0xff9a3c), Math.min(1, dusk * 1.15));
    this.sun.color.copy(warm);
    this.sun.castShadow = elev > 0.02;
    this.moon.position.copy(follow).addScaledVector(this.dir, -700); this.moon.position.y = Math.abs(this.moon.position.y) + 100;
    this.moon.target.position.copy(follow);
    this.moon.intensity = 0.75 * night;
    this.hemi.intensity = 0.25 + 0.3 * day;
    this.hemi.color.lerpColors(C(0x4a5e9a), C(0xbfd9ff), day).lerp(C(0xffc9a0), dusk * 0.4);
    this.hemi.groundColor.lerpColors(C(0x1a1d2c), C(0x8a7a5e), day);
    this.scene.environmentIntensity = 0.1 + 0.22 * day;
    nightUniform.value = night;

    // palettes: night -> golden/dusk -> day
    const top = new THREE.Color().lerpColors(C(0x040a1c), C(0x2f78d8), day).lerp(C(0x5b5aa8), dusk * 0.45);
    const mid = new THREE.Color().lerpColors(C(0x0b1530), C(0x7fb4ec), day).lerp(C(0xf0a07a), dusk * 0.7);
    const bot = new THREE.Color().lerpColors(C(0x111b36), C(0xcfe3f4), day).lerp(C(0xffb066), dusk * 0.85);
    this.u.top.value.copy(top); this.u.mid.value.copy(mid); this.u.bot.value.copy(bot);
    this.u.sunDir.value.copy(this.dir);
    this.u.sunCol.value.copy(warm).multiplyScalar(1.0);
    this.u.glow.value = smooth(-0.12, 0.05, elev) * (1 - night * 0.2);
    this.u.cloudCol.value.lerpColors(C(0x1a2038), C(0xffffff), day).lerp(C(0xffd0a0), dusk * 0.8);
    this.u.cloudShade.value.lerpColors(C(0x0c1224), C(0xa9bad0), day).lerp(C(0xb86b7a), dusk * 0.6);
    this.u.time.value = t; 
    this.fog.color.copy(bot).lerp(mid, 0.25);
    this.fog.near = 300 + 100 * day; this.fog.far = 1100 + 900 * day;

    this.dome.position.copy(camera.position);
    this.stars.position.copy(camera.position);
    (this.stars.material as THREE.PointsMaterial).opacity = night;
    this.moonDisc.position.copy(camera.position).addScaledVector(this.dir, -2500); this.moonDisc.lookAt(camera.position);
    this.moonDisc.visible = night > 0.2 && this.moonDisc.position.y > camera.position.y;
    this.renderer.toneMappingExposure = 0.9 + 0.1 * day;
  }
}
