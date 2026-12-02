import * as THREE from 'three';
import { nightUniform } from './world';

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Sky {
  sun = new THREE.DirectionalLight(0xffffff, 2.5);
  moon = new THREE.DirectionalLight(0x6f86c8, 0);
  hemi = new THREE.HemisphereLight(0xbcd6ff, 0x6b6a60, 0.6);
  dome: THREE.Mesh;
  stars: THREE.Points;
  sunDisc: THREE.Mesh; moonDisc: THREE.Mesh;
  fog: THREE.Fog;
  uTop = { value: new THREE.Color() }; uBot = { value: new THREE.Color() };
  dir = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    this.fog = new THREE.Fog(0xbfd3e6, 250, 1700);
    scene.fog = this.fog;
    scene.add(this.hemi, this.sun, this.sun.target, this.moon);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera; c.left = -220; c.right = 220; c.top = 220; c.bottom = -220; c.near = 10; c.far = 1200;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.6;

    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true,
      uniforms: { top: this.uTop, bot: this.uBot },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec3 vP; uniform vec3 top; uniform vec3 bot;
void main(){
  float h = clamp(normalize(vP).y, 0.0, 1.0);
  gl_FragColor = vec4(mix(bot, top, pow(h, 0.55)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(2800, 24, 16), mat);
    this.dome.renderOrder = -10;
    scene.add(this.dome);

    const sp: number[] = [];
    for (let i = 0; i < 900; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      if (u < 0.02) { i--; continue; }
      sp.push(Math.cos(a) * r * 2600, u * 2600, Math.sin(a) * r * 2600);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 2.5, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    scene.add(this.stars);
    this.sunDisc = new THREE.Mesh(new THREE.CircleGeometry(90, 24), new THREE.MeshBasicMaterial({ color: 0xfff1c9, fog: false, depthWrite: false }));
    this.moonDisc = new THREE.Mesh(new THREE.CircleGeometry(60, 24), new THREE.MeshBasicMaterial({ color: 0xdfe6ff, fog: false, depthWrite: false }));
    scene.add(this.sunDisc, this.moonDisc);
  }

  /** hour in [0,24) */
  update(hour: number, follow: THREE.Vector3, camera: THREE.Camera) {
    const a = ((hour - 6) / 12) * Math.PI; // sunrise 6h, noon 12h, sunset 18h
    this.dir.set(Math.cos(a), Math.sin(a), 0.38).normalize();
    const elev = this.dir.y;
    const day = smooth(-0.08, 0.28, elev);
    const dusk = 1 - smooth(0.0, 0.35, Math.abs(elev)); // strongest near horizon
    const night = 1 - smooth(-0.18, 0.02, elev);

    this.sun.position.copy(follow).addScaledVector(this.dir, 600);
    this.sun.target.position.copy(follow);
    this.sun.intensity = 2.7 * day;
    this.sun.color.setHSL(0.1, 0.5 + 0.4 * dusk, 0.75 - 0.2 * dusk);
    this.sun.castShadow = day > 0.05;
    this.moon.position.copy(follow).addScaledVector(this.dir, -600).add(new THREE.Vector3(0, 900, 0));
    this.moon.target.position.copy(follow); this.moon.target.updateMatrixWorld();
    this.moon.intensity = 0.7 * night;
    this.hemi.intensity = 0.3 + 0.45 * day;
    this.hemi.color.setHSL(0.6, 0.6, 0.55 + 0.25 * day);
    nightUniform.value = night;

    const top = new THREE.Color().lerpColors(new THREE.Color(0x020510), new THREE.Color(0x3d7bd6), day);
    const bot = new THREE.Color().lerpColors(new THREE.Color(0x0a1224), new THREE.Color(0xbcd4ea), day);
    bot.lerp(new THREE.Color(0xff9a5c), dusk * 0.75 * (1 - night * 0.5));
    top.lerp(new THREE.Color(0x35508e), dusk * 0.35);
    this.uTop.value.copy(top); this.uBot.value.copy(bot);
    this.fog.color.copy(bot);
    this.fog.far = 900 + 900 * day;

    this.dome.position.copy(camera.position);
    this.stars.position.copy(camera.position);
    (this.stars.material as THREE.PointsMaterial).opacity = night;
    this.sunDisc.position.copy(camera.position).addScaledVector(this.dir, 2500); this.sunDisc.lookAt(camera.position);
    this.moonDisc.position.copy(camera.position).addScaledVector(this.dir, -2500); this.moonDisc.lookAt(camera.position);
    this.sunDisc.visible = elev > -0.05;
    this.moonDisc.visible = night > 0.2;
    this.renderer.toneMappingExposure = 0.8 + 0.5 * day;
  }
}
