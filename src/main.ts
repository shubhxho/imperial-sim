import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildWorld, LandmarkRuntime } from './world';
import { Sky } from './sky';
import { Students } from './students';
import { bounds, buildings, roads, areas, osmTimestamp, LEVEL_HEIGHT, DEFAULT_HEIGHT } from './osm';
import { LANDMARK_KEYS } from './landmarks';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.info.autoReset = false;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 4000);
{ // soft image-based light so glass and stone pick up gentle reflections
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
}
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.2, 0.5, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const world = buildWorld(scene);
const sky = new Sky(scene, renderer);
const students = new Students(scene, 220);
const lms = world.landmarks;
const lmById = new Map(lms.map((l) => [l.lm.id, l]));
const lawn = lmById.get('queens-lawn')!.anchor;
const B = bounds();

// ---------- Camera modes ----------
type Mode = 'orbit' | 'walk';
let mode: Mode = 'orbit';
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true; orbit.dampingFactor = 0.08;
orbit.maxPolarAngle = Math.PI / 2 - 0.02; orbit.minDistance = 8; orbit.maxDistance = 1400;
orbit.target.set(lawn.x, 10, lawn.z);
camera.position.set(lawn.x + 230, 210, lawn.z + 300);
orbit.update();

const walk = { pos: new THREE.Vector3(), yaw: 0, pitch: 0, vy: 0, onGround: true };
const keys = new Set<string>();
const R = 0.45; // player radius

function setMode(m: Mode) {
  if (m === mode) return;
  if (m === 'walk') {
    // stand on the ground under the orbit target (or nearest free spot)
    const t = orbit.target;
    const s = findFree(t.x, t.z);
    walk.pos.set(s.x, 0, s.z);
    const d = new THREE.Vector3().subVectors(orbit.target, camera.position); d.y = 0;
    walk.yaw = Math.atan2(-d.x, -d.z); walk.pitch = 0; walk.vy = 0;
    orbit.enabled = false;
  } else {
    const dir = new THREE.Vector3(Math.sin(walk.yaw), 0, Math.cos(walk.yaw));
    orbit.target.set(walk.pos.x, 5, walk.pos.z);
    camera.position.set(walk.pos.x + dir.x * 70, 60, walk.pos.z + dir.z * 70);
    orbit.enabled = true; orbit.update();
    if (document.pointerLockElement) document.exitPointerLock();
  }
  mode = m;
  $('btn-orbit').classList.toggle('active', m === 'orbit');
  $('btn-walk').classList.toggle('active', m === 'walk');
  $('help-overview').classList.toggle('hidden', m !== 'orbit');
  $('help-walk').classList.toggle('hidden', m !== 'walk');
  $('cross').classList.toggle('hidden', m !== 'walk');
  $('tip').classList.add('hidden');
}

function findFree(x: number, z: number) {
  if (!world.isBlocked(x, z)) return { x, z };
  for (let rad = 4; rad < 120; rad += 4) for (let k = 0; k < 20; k++) {
    const a = (k / 20) * Math.PI * 2, px = x + Math.cos(a) * rad, pz = z + Math.sin(a) * rad;
    if (!world.isBlocked(px, pz)) return { x: px, z: pz };
  }
  return { x, z };
}

function teleportWalk(x: number, z: number, lookAt?: THREE.Vector3) {
  const s = findFree(x, z);
  walk.pos.set(s.x, 0, s.z); walk.vy = 0;
  if (lookAt) walk.yaw = Math.atan2(-(lookAt.x - s.x), -(lookAt.z - s.z));
  walk.pitch = lookAt && lookAt.y > 20 ? 0.35 : 0.05;
}

let fly: { t: number; fromP: THREE.Vector3; fromT: THREE.Vector3; toP: THREE.Vector3; toT: THREE.Vector3 } | null = null;
function flyTo(l: LandmarkRuntime) {
  const toT = new THREE.Vector3(l.anchor.x, Math.max(2, l.height * 0.4), l.anchor.z);
  const dist = Math.max(60, l.size * 1.6 + l.height * 1.1);
  const off = new THREE.Vector3().subVectors(camera.position, orbit.target); off.y = 0;
  if (off.lengthSq() < 1) off.set(1, 0, 1);
  off.normalize().multiplyScalar(dist);
  const toP = new THREE.Vector3(toT.x + off.x, Math.max(25, l.height * 0.7 + 20), toT.z + off.z);
  fly = { t: 0, fromP: camera.position.clone(), fromT: orbit.target.clone(), toP, toT };
}

function go(l: LandmarkRuntime) {
  if (mode === 'walk') teleportWalk(l.front.x, l.front.z, l.anchor);
  else flyTo(l);
}

// ---------- Input ----------
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  const k = e.code;
  keys.add(k);
  if (k === 'Tab') { e.preventDefault(); setMode(mode === 'walk' ? 'orbit' : 'walk'); }
  if (k === 'KeyE' && mode === 'walk' && hovered) showInfo(hovered);
  if (k === 'Space' && mode === 'walk' && walk.onGround) { walk.vy = 5; walk.onGround = false; e.preventDefault(); }
  if (k === 'Escape') { $('about').classList.add('hidden'); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

let dragMoved = 0, down = false;
canvas.addEventListener('pointerdown', (e) => {
  down = true; dragMoved = 0;
  if (mode === 'walk' && !document.pointerLockElement && e.pointerType === 'mouse') canvas.requestPointerLock?.();
});
addEventListener('pointerup', () => { down = false; });
addEventListener('mousemove', (e) => {
  mouse.x = e.clientX; mouse.y = e.clientY;
  if (mode !== 'walk') { if (down) dragMoved += Math.abs(e.movementX) + Math.abs(e.movementY); return; }
  if (document.pointerLockElement || down) {
    walk.yaw -= e.movementX * 0.0024;
    walk.pitch = Math.max(-1.45, Math.min(1.45, walk.pitch - e.movementY * 0.0024));
  }
});
canvas.addEventListener('click', () => {
  if (mode === 'orbit' && dragMoved < 5 && hovered) { showInfo(hovered); }
  else if (mode === 'walk' && hovered && !document.pointerLockElement) showInfo(hovered);
});
const mouse = { x: 0, y: 0 };

// ---------- Info panel & list ----------
let current: LandmarkRuntime | null = null;
function showInfo(l: LandmarkRuntime) {
  current = l;
  $('info-title').textContent = l.lm.name;
  $('info-blurb').textContent = l.lm.blurb;
  $('info-meta').textContent = `Source: OpenStreetMap ${l.meta}`;
  const cls = l.lm.kind === 'building' ? (l.lm.context ? 'ctx' : '') : l.lm.kind;
  $('info').className = 'panel ' + cls;
  $('info-cat').textContent = l.lm.kind === 'area' ? 'Green space' : l.lm.kind === 'road' ? 'Street' : l.lm.context ? 'Neighbouring institution' : 'Imperial College';
  }
$('info-close').onclick = () => $('info').classList.add('hidden');
$('info-fly').onclick = () => { if (current) { if (mode === 'walk') setMode('orbit'); flyTo(current); } };
$('info-walk').onclick = () => { if (current) { setMode('walk'); teleportWalk(current.front.x, current.front.z, current.anchor); } };

const listEl = $('list-items');
const order = ['building', 'area', 'road'];
for (const l of [...lms].sort((a, b) => Number(!!a.lm.context) - Number(!!b.lm.context) || order.indexOf(a.lm.kind) - order.indexOf(b.lm.kind))) {
  const btn = document.createElement('button');
  btn.innerHTML = `<i class="${l.lm.kind === 'building' ? (l.lm.context ? 'ctx' : '') : l.lm.kind}"></i>`;
  btn.append(l.lm.name.replace(' (Abdus Salam Library)', ''));
  btn.onclick = () => { go(l); showInfo(l); };
  listEl.appendChild(btn);
}
$('btn-list').onclick = () => $('list').classList.toggle('hidden');
$('btn-orbit').onclick = () => setMode('orbit');
$('btn-walk').onclick = () => setMode('walk');

// ---------- About ----------
const nBuild = buildings.length, nHeightTag = buildings.filter((b) => b.heightSource === 'tag').length, nLv = buildings.filter((b) => b.heightSource === 'levels').length, nDef = buildings.filter((b) => b.heightSource === 'default').length;
$('about-text').innerHTML = `
<p>A browsable 3D model of Imperial College London's South Kensington campus and its neighbours (Royal Albert Hall, Science Museum, Natural History Museum, V&amp;A).</p>
<h3>Data &amp; attribution</h3>
<p><b>Layout from OpenStreetMap contributors.</b> Building footprints, roads, paths and green areas come from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>, © OpenStreetMap contributors, available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">Open Database Licence (ODbL)</a>. The extract in this app (<code>data/osm.json</code>) is a derived database shared under the same licence. It was fetched through the Overpass API; OSM data timestamp: ${osmTimestamp || 'n/a'}.</p>
<h3>What is approximated</h3>
<ul>
<li>Footprints are as mapped in OSM (${nBuild} buildings loaded). Roofs are flat and facades are procedural windows – no real facade detail.</li>
<li>Heights: ${nHeightTag} buildings use an OSM <code>height</code> tag; ${nLv} are estimated as <code>building:levels</code> × ${LEVEL_HEIGHT} m; ${nDef} have neither and use a flat ${DEFAULT_HEIGHT} m estimate. The Royal Albert Hall, Science Museum, Natural History Museum and V&amp;A have no usable height in OSM, so their heights are visual estimates.</li>
<li>The Queen's Tower uses its OSM height (87.5 m) and footprint as a plinth; the slimmer shaft and pyramid cap are a simplification, not the real design.</li>
<li>Some OSM relations (multipolygons) are used as mapped; courtyards are kept as holes.</li>
<li>Facade colours and materials (brick, terracotta, stone, glass, stucco), flower beds, street lamps, road markings and the sky are artistic choices, not surveyed data. Which building gets which style is a visual judgement, not a record of its real cladding.</li>
<li>Trees, the walking students, sky, and street surfaces are decorative and not real data. Student numbers and routes are not based on any real counts. Ground is flat.</li>
<li>Landmark descriptions are short factual notes; levels, heights and addresses shown come from OSM tags.</li>
<li>Footprints can be outdated or incomplete. Mapped data may differ from the real campus today.</li>
</ul>
<p>Built with three.js and Vite. Code: <a href="https://github.com/shubhxho/imperial-sim" target="_blank" rel="noopener">github.com/shubhxho/imperial-sim</a>. Not affiliated with Imperial College London.</p>`;
$('btn-about').onclick = () => $('about').classList.remove('hidden');
$('about-close').onclick = () => $('about').classList.add('hidden');
$('about').addEventListener('click', (e) => { if (e.target === $('about')) $('about').classList.add('hidden'); });

// ---------- Time of day ----------
const timeEl = $<HTMLInputElement>('time');
let hour = 14, playing = false;
const startHour = new URLSearchParams(location.search).get('t');
if (startHour) hour = parseFloat(startHour) || 14;
timeEl.value = String(hour);
timeEl.oninput = () => { hour = parseFloat(timeEl.value); };
$('btn-play').onclick = () => { playing = !playing; $('btn-play').textContent = playing ? '⏸' : '▶'; };
document.querySelectorAll<HTMLButtonElement>('.chips button').forEach((b) => (b.onclick = () => { hour = parseFloat(b.dataset.h!); timeEl.value = String(hour); }));
function phaseText() { return sky.night > 0.7 ? 'Night' : sky.dusk > 0.45 ? (hour < 12 ? 'Sunrise glow' : 'Golden hour') : sky.day > 0.8 ? 'Daytime' : 'Twilight'; }
function clockText() { const h = Math.floor(hour) % 24, m = Math.floor((hour % 1) * 60); return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'); }

// ---------- Labels ----------
const labelsEl = $('labels');
interface Lab { el: HTMLElement; l?: LandmarkRuntime; pos: THREE.Vector3; tier: 1 | 2; occluded?: boolean }
const labs: Lab[] = [];
for (const l of lms) {
  const el = document.createElement('div');
  el.className = 'lbl ' + (l.lm.kind === 'road' ? 'road' : l.lm.kind === 'area' ? 'area' : l.lm.context ? 'ctx' : '');
  el.textContent = l.lm.name.replace(' (Abdus Salam Library)', '');
  labelsEl.appendChild(el);
  labs.push({ el, l, pos: l.anchor, tier: 1 });
}
for (const m of world.minor) {
  const el = document.createElement('div'); el.className = 'lbl t2'; el.textContent = m.name; labelsEl.appendChild(el);
  labs.push({ el, pos: m.anchor, tier: 2 });
}
const tmp = new THREE.Vector3();
const occRay = new THREE.Raycaster();
const occTargets: THREE.Object3D[] = [world.solidMesh, ...lms.filter((l) => l.mesh).map((l) => l.mesh!)];
let occIdx = 0;
function updateOcclusion() {
  // round-robin: a few labels per frame, result cached on the label
  for (let n = 0; n < 6; n++) {
    const lab = labs[occIdx++ % labs.length];
    const d = camera.position.distanceTo(lab.pos);
    if (d > (mode === 'walk' ? (lab.tier === 1 ? 420 : 110) : 2000)) continue;
    tmp.copy(lab.pos).sub(camera.position).normalize();
    occRay.set(camera.position, tmp); occRay.far = d - 4; occRay.near = 0.3;
    lab.occluded = occRay.intersectObjects(occTargets, false).some((h) => !(lab.l && h.object === lab.l.mesh));
  }
}
function updateLabels() {
  updateOcclusion();
  const w = innerWidth, h = innerHeight;
  const cam = camera.position;
  const shown: { x: number; y: number }[] = [];
  const cand: { lab: Lab; d: number; x: number; y: number }[] = [];
  for (const lab of labs) {
    tmp.copy(lab.pos).project(camera);
    const d = cam.distanceTo(lab.pos);
    const max = mode === 'walk' ? (lab.tier === 1 ? 420 : 110) : (lab.tier === 1 ? 2000 : 0);
    if (tmp.z > 1 || tmp.z < -1 || Math.abs(tmp.x) > 1.05 || Math.abs(tmp.y) > 1.05 || d > max || lab.occluded || (mode === 'orbit' && lab.tier === 2)) { lab.el.style.display = 'none'; continue; }
    cand.push({ lab, d, x: (tmp.x * 0.5 + 0.5) * w, y: (-tmp.y * 0.5 + 0.5) * h });
  }
  cand.sort((a, b) => a.lab.tier - b.lab.tier || a.d - b.d);
  for (const c of cand) {
    const clash = shown.some((s) => Math.abs(s.x - c.x) < (c.lab.tier === 1 ? 120 : 80) && Math.abs(s.y - c.y) < 16);
    if (clash && !(c.lab.l && c.lab.l === hovered)) { c.lab.el.style.display = 'none'; continue; }
    shown.push({ x: c.x, y: c.y });
    c.lab.el.style.display = '';
    c.lab.el.style.transform = `translate(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px) translate(-50%,-100%)`;
    c.lab.el.classList.toggle('hover', !!c.lab.l && c.lab.l === hovered);
  }
}

// ---------- Hover / picking ----------
const ray = new THREE.Raycaster();
ray.far = 1500;
const pickables = lms.filter((l) => l.mesh).map((l) => l.mesh!);
let hovered: LandmarkRuntime | null = null;
function pick() {
  if (mode === 'walk') ray.setFromCamera(new THREE.Vector2(0, 0), camera);
  else ray.setFromCamera(new THREE.Vector2((mouse.x / innerWidth) * 2 - 1, -(mouse.y / innerHeight) * 2 + 1), camera);
  const hit = ray.intersectObjects(pickables, false)[0];
  let h = hit ? (hit.object.userData.lm as LandmarkRuntime) : null;
  if (mode === 'walk' && h && hit.distance > 400) h = null;
  // also allow selecting area/road landmarks via label-less proximity in walk mode
  if (h !== hovered) {
    if (hovered?.edges) hovered.edges.visible = false;
    hovered = h;
    if (h?.edges) h.edges.visible = true;
    canvas.style.cursor = h && mode === 'orbit' ? 'pointer' : '';
    const tip = $('tip');
    if (h) { tip.textContent = h.lm.name + (mode === 'walk' ? '  – press E' : ''); tip.classList.remove('hidden'); } else tip.classList.add('hidden');
  }
  const tip = $('tip');
  if (hovered) {
    if (mode === 'walk') { tip.style.left = innerWidth / 2 + 'px'; tip.style.top = innerHeight / 2 + 'px'; } else { tip.style.left = mouse.x + 'px'; tip.style.top = mouse.y + 'px'; }
  }
}

// ---------- Minimap ----------
const mini = $<HTMLCanvasElement>('mini');
const mctx = mini.getContext('2d')!;
const MM = mini.width, pad = 20;
const mspan = Math.max(B.maxX - B.minX, B.maxZ - B.minZ) + pad * 2;
const mscale = MM / mspan;
const mx = (x: number) => (x - (B.minX + B.maxX) / 2) * mscale + MM / 2;
const mz = (z: number) => (z - (B.minZ + B.maxZ) / 2) * mscale + MM / 2;
const miniBase = document.createElement('canvas'); miniBase.width = miniBase.height = MM;
{
  const c = miniBase.getContext('2d')!;
  c.fillStyle = '#e6e0d2'; c.fillRect(0, 0, MM, MM);
  c.fillStyle = '#7cc46a';
  for (const a of areas) { c.beginPath(); a.ring.forEach((p, i) => (i ? c.lineTo(mx(p.x), mz(p.z)) : c.moveTo(mx(p.x), mz(p.z)))); c.closePath(); c.fill(); }
  c.lineCap = 'round'; c.lineJoin = 'round';
  for (const r of roads) {
    const t = r.tags.highway; const foot = ['footway', 'path', 'steps', 'cycleway', 'pedestrian'].includes(t);
    if (!['residential', 'unclassified', 'service', 'living_street', 'tertiary', 'secondary', 'pedestrian', 'footway', 'path'].includes(t)) continue;
    c.strokeStyle = foot ? '#f4f1ea' : '#ffffff'; c.lineWidth = foot ? 1 : (t === 'service' ? 2 : 4);
    c.beginPath(); r.pts.forEach((p, i) => (i ? c.lineTo(mx(p.x), mz(p.z)) : c.moveTo(mx(p.x), mz(p.z)))); c.stroke();
  }
  for (const b of buildings) {
    const lm = lms.find((l) => l.lm.keys?.includes(b.key));
    c.fillStyle = lm ? (lm.lm.context ? '#e5b94a' : '#d6452d') : (b.tags.building === 'university' ? '#b0705a' : '#b9b3a6');
    for (const p of b.parts) { c.beginPath(); p.outer.forEach((q, i) => (i ? c.lineTo(mx(q.x), mz(q.z)) : c.moveTo(mx(q.x), mz(q.z)))); c.closePath(); c.fill(); }
  }
  c.font = 'bold 15px system-ui'; c.fillStyle = '#222'; c.textAlign = 'center';
}
function drawMini() {
  mctx.drawImage(miniBase, 0, 0);
  mctx.textAlign = 'center'; mctx.font = 'bold 13px system-ui';
  for (const l of lms) {
    if (l.lm.kind === 'road' || l.lm.context || !['queens-tower', 'sherfield', 'library', 'queens-lawn'].includes(l.lm.id)) continue;
    mctx.lineWidth = 3; mctx.strokeStyle = 'rgba(255,255,255,.9)'; mctx.strokeText(l.lm.id === 'queens-tower' ? "Queen's Tower" : l.lm.id === 'queens-lawn' ? "Queen's Lawn" : l.lm.name.split(' ')[0], mx(l.anchor.x), mz(l.anchor.z) - 6); mctx.fillStyle = '#003e74'; mctx.fillText(l.lm.id === 'queens-tower' ? "Queen's Tower" : l.lm.id === 'queens-lawn' ? "Queen's Lawn" : l.lm.name.split(' ')[0], mx(l.anchor.x), mz(l.anchor.z) - 6);
  }
  const p = mode === 'walk' ? walk.pos : orbit.target;
  const yaw = mode === 'walk' ? walk.yaw : Math.atan2(camera.position.x - orbit.target.x, camera.position.z - orbit.target.z);
  mctx.save(); mctx.translate(mx(p.x), mz(p.z)); mctx.rotate(-yaw);
  mctx.fillStyle = 'rgba(0,172,215,.35)'; mctx.beginPath(); mctx.moveTo(0, 0); mctx.arc(0, 0, 36, -Math.PI / 2 - 0.5, -Math.PI / 2 + 0.5); mctx.closePath(); mctx.fill();
  mctx.fillStyle = '#00acd7'; mctx.strokeStyle = '#fff'; mctx.lineWidth = 3;
  mctx.beginPath(); mctx.arc(0, 0, 7, 0, 7); mctx.fill(); mctx.stroke();
  mctx.restore();
}
mini.addEventListener('click', (e) => {
  const r = mini.getBoundingClientRect();
  const px = ((e.clientX - r.left) / r.width) * MM, pz = ((e.clientY - r.top) / r.height) * MM;
  const x = (px - MM / 2) / mscale + (B.minX + B.maxX) / 2, z = (pz - MM / 2) / mscale + (B.minZ + B.maxZ) / 2;
  if (mode === 'walk') teleportWalk(x, z);
  else { const off = new THREE.Vector3().subVectors(camera.position, orbit.target); orbit.target.set(x, 5, z); camera.position.set(x + off.x, Math.max(30, off.y), z + off.z); }
});

// ---------- Walk physics ----------
function stepWalk(dt: number) {
  const fwd = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const side = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 8 : 4.2) * dt;
  const sx = -Math.sin(walk.yaw), sz = -Math.cos(walk.yaw); // forward vector
  let dx = sx * fwd + Math.cos(walk.yaw) * side, dz = sz * fwd - Math.sin(walk.yaw) * side;
  const l = Math.hypot(dx, dz);
  if (l > 0) { dx = (dx / l) * speed; dz = (dz / l) * speed; }
  const inside = world.isBlocked(walk.pos.x, walk.pos.z);
  const ok = (x: number, z: number) => inside || !(world.isBlocked(x + R, z) || world.isBlocked(x - R, z) || world.isBlocked(x, z + R) || world.isBlocked(x, z - R));
  if (ok(walk.pos.x + dx, walk.pos.z)) walk.pos.x += dx;
  if (ok(walk.pos.x, walk.pos.z + dz)) walk.pos.z += dz;
  walk.pos.x = Math.max(B.minX - 60, Math.min(B.maxX + 60, walk.pos.x));
  walk.pos.z = Math.max(B.minZ - 60, Math.min(B.maxZ + 60, walk.pos.z));
  walk.vy -= 14 * dt; walk.pos.y += walk.vy * dt;
  if (walk.pos.y <= 0) { walk.pos.y = 0; walk.vy = 0; walk.onGround = true; }
  camera.position.set(walk.pos.x, walk.pos.y + 1.7, walk.pos.z);
  camera.rotation.set(walk.pitch, walk.yaw, 0, 'YXZ');
}

function stepOrbitKeys(dt: number) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const s = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  const u = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
  if (!f && !s && !u) return;
  const dist = camera.position.distanceTo(orbit.target);
  const v = dist * 0.9 * dt * (keys.has('ShiftLeft') ? 3 : 1);
  const fw = new THREE.Vector3(); camera.getWorldDirection(fw); fw.y = 0; fw.normalize();
  const rt = new THREE.Vector3().crossVectors(fw, camera.up).normalize();
  const d = new THREE.Vector3().addScaledVector(fw, f * v).addScaledVector(rt, s * v); d.y += u * v;
  orbit.target.add(d); camera.position.add(d);
  orbit.target.y = Math.max(0, orbit.target.y);
}

// ---------- Main loop ----------
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const clock = new THREE.Clock();
let pickT = 0, frames = 0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;
  if (playing) { hour = (hour + dt * 0.6) % 24; timeEl.value = String(hour); }
  $('clock').textContent = clockText(); $('phase').textContent = phaseText();

  if (mode === 'walk') stepWalk(dt);
  else {
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / 1.4);
      const e = fly.t * fly.t * (3 - 2 * fly.t);
      camera.position.lerpVectors(fly.fromP, fly.toP, e); orbit.target.lerpVectors(fly.fromT, fly.toT, e);
      if (fly.t >= 1) fly = null;
    } else stepOrbitKeys(dt);
    orbit.update();
  }
  camera.updateMatrixWorld();
  const focus = mode === 'walk' ? walk.pos : orbit.target;
  sky.update(hour, focus, camera, t); world.setNight(sky.night); bloom.strength = 0.12 + 0.3 * sky.night + 0.1 * sky.dusk; bloom.threshold = 1.0 + 0.5 * sky.day * (1 - sky.night);
  students.update(dt, t);

  pickT += dt; if (pickT > 0.06) { pickT = 0; pick(); }
  updateLabels();
  drawMini();
  renderer.info.reset(); composer.render();
  if (frames++ === 2) $('loading').remove();
  requestAnimationFrame(frame);
}
frame();

// Test / debug hook used by the screenshot script
(window as unknown as { __sim: unknown }).__sim = {
  setMode, teleportWalk, flyTo: (id: string) => { const l = lmById.get(id); if (l) { flyTo(l); fly!.t = 1; } }, go: (id: string) => { const l = lmById.get(id); if (l) go(l); },
  walk, camera, orbit, lmById, stats: { buildings: buildings.length, roads: roads.length, areas: areas.length, trees: world.treeCount, students: students.count, landmarks: lms.length, drawCalls: () => renderer.info.render.calls, triangles: () => renderer.info.render.triangles },
  showInfo: (id: string) => { const l = lmById.get(id); if (l) showInfo(l); }, setHour: (h: number) => { hour = h; timeEl.value = String(h); },
  LANDMARK_KEYS,
};
