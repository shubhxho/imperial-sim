import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildings, roads, areas, Building, Pt, pointInRing } from './osm';
import { LANDMARKS, Landmark } from './landmarks';

export const nightUniform = { value: 0 };

// ---------- Shader helpers ----------
const NOISE = `
float hash21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash21(i), hash21(i+vec2(1,0)), f.x), mix(hash21(i+vec2(0,1)), hash21(i+vec2(1,1)), f.x), f.y); }`;

function withWorldPos(m: THREE.MeshStandardMaterial, frag: string, extraVertex = '', extraDecl = '') {
  const key = 'wp' + frag.length + extraDecl.length + frag.slice(0, 40);
  m.customProgramCacheKey = () => key;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWN;' + extraDecl)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);' + extraVertex);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWN; uniform float uNight;' + NOISE + (extraDecl.includes('vStyle') ? 'varying float vStyle;' : ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + frag);
    (m as unknown as { _sh: unknown })._sh = sh;
  };
}

const BUILDING_FRAG = `
float winMask = 0.0; float glassF = 0.0; float winLit = 0.0;
{
  float st = vStyle;
  float wall = 1.0 - step(0.5, abs(vWN.y));
  float roof = step(0.5, vWN.y) * (1.0 - step(4.5, st));
  float u = dot(vWPos.xz, vec2(-vWN.z, vWN.x));
  float y = vWPos.y;
  vec3 base = diffuseColor.rgb;
  vec3 winCol = vec3(0.012, 0.025, 0.045);
  vec2 cell = vec2(0.0); vec2 f = vec2(0.0);
  if (st < 0.5) {                       // masonry: brick / terracotta / stone, sash windows with sills
    cell = vec2(u / 3.4, y / 3.7); f = fract(cell);
    float inX = step(0.2, f.x) * step(f.x, 0.8);
    winMask = wall * inX * step(0.24, f.y) * step(f.y, 0.84) * step(0.9, y);
    float sill = wall * step(0.14, f.x) * step(f.x, 0.86) * step(0.17, f.y) * step(f.y, 0.24) * step(0.9, y);
    base = mix(base, vec3(0.78, 0.72, 0.60), sill * 0.9);
    float band = wall * step(0.93, f.y) ;              // thin string-course between floors
    base = mix(base, base * 1.35 + 0.03, band * 0.7);
    winCol = mix(vec3(0.010, 0.022, 0.040), vec3(0.07, 0.13, 0.20), smoothstep(0.84, 0.25, f.y) * 0.6);
  } else if (st < 1.5) {                // glass curtain wall
    cell = vec2(u / 2.4, y / 3.6); f = fract(cell);
    winMask = wall * step(0.05, f.x) * step(f.x, 0.95) * step(0.1, f.y) * step(f.y, 0.9) * step(0.5, y);
    float tint = fract(floor(cell.y) * 0.37 + floor(cell.x) * 0.11);
    winCol = mix(vec3(0.03, 0.10, 0.22), vec3(0.16, 0.38, 0.58), tint * 0.6 + f.y * 0.4);
    glassF = 1.0;
  } else if (st < 2.5) {                // stucco: tall white-framed sashes
    cell = vec2(u / 3.1, y / 3.5); f = fract(cell);
    float inX = step(0.28, f.x) * step(f.x, 0.72);
    winMask = wall * inX * step(0.2, f.y) * step(f.y, 0.86) * step(0.9, y);
    float frame = wall * step(0.22, f.x) * step(f.x, 0.78) * step(0.15, f.y) * step(f.y, 0.9) * (1.0 - winMask);
    base = mix(base, vec3(0.9, 0.88, 0.82), frame * 0.9);
    winCol = vec3(0.012, 0.03, 0.04);
  } else if (st < 3.5) {                // tower: plain stone, slit windows and string courses
    cell = vec2(u / 4.0, y / 11.0); f = fract(cell);
    winMask = wall * step(0.44, f.x) * step(f.x, 0.56) * step(0.3, f.y) * step(f.y, 0.7) * step(8.0, y);
    float band = wall * step(0.92, f.y);
    base = mix(base, base * 0.8, band);
    winCol = vec3(0.01, 0.015, 0.02);
  } else if (st < 4.5) {                // concrete: wide ribbon windows
    cell = vec2(u / 6.5, y / 3.5); f = fract(cell);
    winMask = wall * step(0.04, f.x) * step(f.x, 0.96) * step(0.32, f.y) * step(f.y, 0.72) * step(0.9, y);
    winCol = mix(vec3(0.02, 0.04, 0.07), vec3(0.09, 0.16, 0.24), f.y);
  }
  vec2 id = floor(cell);
  base *= mix(0.72, 1.0, smoothstep(0.0, 5.0, y));         // ground-floor shading
  base *= 1.0 - 0.10 * hash21(id + floor(vWPos.xz * 0.2));   // subtle per-bay variation
  diffuseColor.rgb = mix(base, winCol, winMask);
  vec3 slate = mix(vec3(0.03, 0.033, 0.045), vec3(0.14, 0.15, 0.17), step(0.5, st) * step(st, 1.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, slate + base * 0.06, roof * 0.85);
  float rnd = hash21(id + floor(vWPos.xz * 0.37 * abs(vWN.zx)));
  winLit = winMask * step(0.5, rnd) * uNight;
  winLitCol = mix(vec3(1.0, 0.72, 0.38), vec3(0.75, 0.88, 1.0), step(0.8, hash21(id.yx + 3.7)));
}`;

export function makeBuildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.0 });
  withWorldPos(m, BUILDING_FRAG.replace('float winMask', 'vec3 winLitCol = vec3(1.0); float winMask'), '\nvStyle = aStyle;', '\nattribute float aStyle; varying float vStyle;');
  m.customProgramCacheKey = () => 'building-v2';
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    prev.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.12, winMask * (0.35 + 0.65 * glassF));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.35, winMask * glassF);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += winLitCol * winLit * (0.9 + 0.5 * glassF);');
  };
  return m;
}

// ---------- Building styles & palette ----------
type Style = 'brick' | 'terracotta' | 'stone' | 'glass' | 'concrete' | 'stucco' | 'white';
const STYLE_ID: Record<Style, number> = { brick: 0, terracotta: 0, stone: 0, glass: 1, stucco: 2, white: 2, concrete: 4 };
const PALETTE: Record<Style, number[]> = {
  brick: [0xb5432d, 0xa83a28, 0xc4573a, 0x9c3426, 0xbb4a30, 0xaa4a35],
  terracotta: [0xd89a62, 0xcf8d55, 0xdba873, 0xc98550],
  stone: [0xe3d8bd, 0xd8ccb0, 0xe9dfc8, 0xcfc3a6, 0xdcd0b8],
  glass: [0x7fb2d6, 0x6ea3cb, 0x88bbd9, 0x5f97c4],
  concrete: [0xc2bdb2, 0xb8b5ad, 0xcbc4b4, 0xaeb2b3],
  stucco: [0xf3ead6, 0xefdfc4, 0xf4d9c3, 0xe8e2f0, 0xf1e6b8, 0xf0d6d0, 0xdfeadf],
  white: [0xf4f0e6],
};
const LM_STYLE: Record<string, Style> = {
  sherfield: 'concrete', library: 'concrete', dyson: 'glass', skempton: 'stone', cng: 'brick', huxley: 'brick', blackett: 'concrete',
  rsm: 'brick', business: 'glass', union: 'brick', rch: 'brick', rah: 'brick', 'science-museum': 'stone', nhm: 'terracotta', vna: 'brick',
};
const MODERN = new Set(['Electrical & Electronic Engineering Building', 'Flowers Building', 'Faculty Building', 'Sir Alexander Fleming Building', 'Sir Ernst Chain Building - Wolfson Laboratories', 'Bessemer Building', 'Chemistry Building', 'ACE Extension', 'Imperial Innovations', 'Bone Building', 'Weeks Hall']);

function hashStr(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
const pick = <T,>(a: T[], r: number) => a[Math.floor(r * a.length) % a.length];

function styleFor(b: Building, lm?: Landmark): Style {
  if (lm?.id === 'queens-tower') return 'white';
  if (lm && LM_STYLE[lm.id]) return LM_STYLE[lm.id];
  const t = b.tags.building, r = hashStr(b.key);
  if (MODERN.has(b.tags.name ?? '')) return 'glass';
  if (t === 'university') return pick<Style>(['brick', 'stone', 'concrete', 'brick'], r);
  if (t === 'dormitory' || t === 'kindergarten') return 'brick';
  if (t === 'apartments' || t === 'residential' || t === 'house' || t === 'terrace') return r < 0.25 ? 'brick' : 'stucco';
  if (t === 'church') return 'stone';
  return pick<Style>(['stucco', 'stone', 'concrete', 'brick'], r);
}

function colorFor(b: Building, lm?: Landmark): { color: THREE.Color; style: Style } {
  const style = styleFor(b, lm);
  const r = hashStr(b.key + 'c'), r2 = hashStr(b.key + 'j');
  const c = new THREE.Color(pick(PALETTE[style], r));
  if (lm?.id !== 'queens-tower') { const hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl); c.setHSL(hsl.h + (r2 - 0.5) * 0.02, hsl.s * (0.9 + r2 * 0.2), Math.min(0.92, hsl.l * (0.9 + r * 0.2))); }
  return { color: c, style };
}

const toShape = (outer: Pt[], holes: Pt[][]) => {
  const s = new THREE.Shape(outer.map((p) => new THREE.Vector2(p.x, -p.z)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, -p.z))));
  return s;
};

function setAttrs(g: THREE.BufferGeometry, color: THREE.Color, styleId: number) {
  const n = g.getAttribute('position').count;
  const c = new Float32Array(n * 3), s = new Float32Array(n).fill(styleId);
  for (let i = 0; i < n; i++) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('aStyle', new THREE.BufferAttribute(s, 1));
}

export function buildingGeometry(b: Building, height: number, color: THREE.Color, styleId: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const p of b.parts) {
    let g: THREE.BufferGeometry;
    try { g = new THREE.ExtrudeGeometry(toShape(p.outer, p.holes), { depth: height, bevelEnabled: false }); } catch { continue; }
    g.rotateX(-Math.PI / 2);
    g.deleteAttribute('uv');
    setAttrs(g, color, styleId);
    out.push(g);
  }
  return out;
}

export interface LandmarkRuntime {
  lm: Landmark;
  mesh?: THREE.Mesh;
  edges?: THREE.LineSegments;
  anchor: THREE.Vector3;
  front: THREE.Vector3;
  height: number;
  size: number;
  meta: string;
}

export interface MinorLabel { name: string; anchor: THREE.Vector3; b: Building }

export interface World {
  group: THREE.Group;
  solidMesh: THREE.Mesh;
  landmarks: LandmarkRuntime[];
  minor: MinorLabel[];
  solids: Building[];
  treeCount: number;
  stats: { lamps: number; flowers: number };
  setNight(n: number): void;
  isBlocked(x: number, z: number): boolean;
}

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const ROAD_W: Record<string, number> = { residential: 7, unclassified: 8, tertiary: 8, secondary: 9, service: 4.5, living_street: 5, pedestrian: 5, footway: 2.4, path: 2.2, steps: 2.4, cycleway: 2.4, track: 3 };
const FOOT_C: Record<string, number> = { pedestrian: 0xcdbfa8, footway: 0xc9bfae, path: 0xb9ad98, steps: 0xa89f90, cycleway: 0xb8837a };
const ASPHALT = 0x30333a, PAVING = 0xc2b49c, PAVEMENT = 0xd3cbbb, MARK = 0xf4f1e4;

function ribbon(pts: Pt[], w: number, y: number, ext = 0.4): THREE.BufferGeometry | null {
  const pos: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
    if (L < 0.05) continue;
    const nx = (-dz / L) * (w / 2), nz = (dx / L) * (w / 2);
    const ex = (dx / L) * ext, ez = (dz / L) * ext;
    const p0 = [a.x - ex + nx, y, a.z - ez + nz], p1 = [a.x - ex - nx, y, a.z - ez - nz], p2 = [b.x + ex - nx, y, b.z + ez - nz], p3 = [b.x + ex + nx, y, b.z + ez + nz];
    pos.push(...p0, ...p2, ...p1, ...p0, ...p3, ...p2);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function dashes(pts: Pt[], w: number, y: number, dash = 3, gap = 4): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.1) continue;
    const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
    let s = carry;
    while (s + dash <= L) {
      const g = ribbon([{ x: a.x + ux * s, z: a.z + uz * s }, { x: a.x + ux * (s + dash), z: a.z + uz * (s + dash) }], w, y, 0);
      if (g) parts.push(g);
      s += dash + gap;
    }
    carry = Math.max(0, s - L);
  }
  return parts.length ? mergeGeometries(parts, false) : null;
}

function flatMat(color: number, off: number, rough = 0.95) {
  return new THREE.MeshStandardMaterial({ color, roughness: rough, polygonOffset: true, polygonOffsetFactor: -off, polygonOffsetUnits: -off });
}

function radialTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!; const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildWorld(scene: THREE.Scene): World {
  const group = new THREE.Group();
  scene.add(group);
  const bmat = makeBuildingMaterial();
  const rand = rng(7);

  // Ground (warm paving tone with soft large-scale variation)
  const gmat = new THREE.MeshStandardMaterial({ color: 0x939786, roughness: 1 });
  withWorldPos(gmat, 'diffuseColor.rgb *= 0.88 + 0.22 * vnoise(vWPos.xz * 0.05) + 0.06 * vnoise(vWPos.xz * 0.8);');
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), gmat);
  ground.receiveShadow = true;
  group.add(ground);

  // Grass / gardens: lush two-tone with noise patches and mowing stripes
  const grassGeos: THREE.BufferGeometry[] = [];
  for (const a of areas) {
    if (a.ring.length < 3) continue;
    try {
      const g = new THREE.ShapeGeometry(toShape(a.ring, [])).rotateX(-Math.PI / 2);
      g.deleteAttribute('uv'); g.translate(0, 0.03, 0);
      grassGeos.push(g);
    } catch { /* skip */ }
  }
  const grassMat = flatMat(0xffffff, 1, 1);
  withWorldPos(grassMat, `
    float n1 = vnoise(vWPos.xz * 0.06), n2 = vnoise(vWPos.xz * 0.7);
    vec3 g1 = vec3(0.045, 0.28, 0.035), g2 = vec3(0.17, 0.50, 0.06);
    vec3 gc = mix(g1, g2, clamp(n1 * 0.75 + n2 * 0.25, 0.0, 1.0));
    float stripe = step(0.5, fract((vWPos.x * 0.8 + vWPos.z) * 0.1));
    gc *= 0.92 + 0.08 * stripe;
    diffuseColor.rgb = gc;`);
  const grass = new THREE.Mesh(mergeGeometries(grassGeos, false)!, grassMat);
  grass.receiveShadow = true;
  group.add(grass);

  // Roads: pavement strip, asphalt / paving, footways, dashed centre lines
  const layers = new Map<number, { geos: THREE.BufferGeometry[]; off: number }>();
  const add = (col: number, off: number, g: THREE.BufferGeometry | null) => { if (!g) return; if (!layers.has(col)) layers.set(col, { geos: [], off }); layers.get(col)!.geos.push(g); };
  for (const r of roads) {
    const t = r.tags.highway;
    if (!(t in ROAD_W)) continue;
    const w = r.tags.width ? Math.min(parseFloat(r.tags.width) || ROAD_W[t], 14) : ROAD_W[t];
    const paved = r.tags.surface === 'paving_stones' && !FOOT_C[t];
    if (FOOT_C[t]) { add(FOOT_C[t], 3, ribbon(r.pts, w, 0.07)); continue; }
    if (!paved && r.tags.access !== 'private') add(PAVEMENT, 1, ribbon(r.pts, w + 3.6, 0.045));
    add(paved ? PAVING : ASPHALT, 2, ribbon(r.pts, w, 0.055));
    if (!paved && w >= 7 && r.tags.oneway !== 'yes') add(MARK, 4, dashes(r.pts, 0.16, 0.08));
  }
  for (const [col, { geos, off }] of layers) {
    const m = new THREE.Mesh(mergeGeometries(geos, false)!, flatMat(col, off, col === ASPHALT ? 0.85 : 0.95));
    m.receiveShadow = true;
    group.add(m);
  }

  // Buildings
  const lmByKey = new Map<string, Landmark>();
  for (const l of LANDMARKS) for (const k of l.keys ?? []) lmByKey.set(k, l);
  const merged: THREE.BufferGeometry[] = [];
  const landmarks: LandmarkRuntime[] = [];
  const minor: MinorLabel[] = [];
  const solids: Building[] = [];
  const lmMeshGeos = new Map<string, THREE.BufferGeometry[]>();

  for (const b of buildings) {
    const lm = lmByKey.get(b.key);
    let height = b.height;
    if (lm?.visualHeight && b.heightSource !== 'tag') height = lm.visualHeight;
    const { color, style } = colorFor(b, lm);
    let geoms: THREE.BufferGeometry[];
    if (lm?.id === 'queens-tower') {
      // Simplified: OSM footprint plinth, slimmer shaft (scaled 0.6), pyramid cap. Total = OSM height 87.5 m.
      const sc = (k: number): Building => ({ ...b, parts: b.parts.map((p) => ({ holes: [], outer: p.outer.map((q) => ({ x: b.cx + (q.x - b.cx) * k, z: b.cz + (q.z - b.cz) * k })) })) });
      const base = buildingGeometry(b, 14, color, 2);
      const shaft = buildingGeometry(sc(0.6), height - 9, color, 3);
      geoms = [...base, ...shaft];
      const cap = new THREE.ConeGeometry(Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.6 * 0.62, 9, 4);
      cap.rotateY(Math.PI / 4); cap.translate(b.cx, height - 9 + 4.5, b.cz);
      cap.deleteAttribute('uv');
      const ng = cap.toNonIndexed();
      setAttrs(ng, new THREE.Color(0x3fa58c), 5); // green copper
      geoms.push(ng);
    } else geoms = buildingGeometry(b, height, color, STYLE_ID[style]);
    if (!geoms.length) continue;
    if (!(b.tags.building === 'roof' || b.tags.building === 'canopy' || b.tags.building === 'construction') && !(b.tags.layer && parseInt(b.tags.layer) < 0)) solids.push(b);
    if (lm) {
      if (!lmMeshGeos.has(lm.id)) lmMeshGeos.set(lm.id, []);
      lmMeshGeos.get(lm.id)!.push(...geoms);
      if (!landmarks.find((r) => r.lm === lm)) {
        const lv = b.levels ? `${b.levels} levels (OSM)` : '';
        const tagH = b.heightSource === 'tag' ? b.height : 0;
        const hs = tagH ? `height ${tagH} m (OSM tag)` : lm.visualHeight ? 'height: visual estimate' : `height estimated from ${lv || 'default'}`;
        landmarks.push({ lm, anchor: new THREE.Vector3(b.cx, height + 5, b.cz), front: new THREE.Vector3(), height, size: Math.max(b.maxX - b.minX, b.maxZ - b.minZ), meta: `${b.key} · ${hs}` });
      }
    } else {
      merged.push(...geoms);
      if (b.tags.name && b.tags.building !== 'roof') minor.push({ name: b.tags.name, anchor: new THREE.Vector3(b.cx, height + 3, b.cz), b });
    }
  }

  const bm = new THREE.Mesh(mergeGeometries(merged, false)!, bmat);
  bm.castShadow = true; bm.receiveShadow = true;
  group.add(bm);

  for (const r of landmarks) {
    const gs = lmMeshGeos.get(r.lm.id);
    if (!gs) continue;
    const mesh = new THREE.Mesh(mergeGeometries(gs, false)!, bmat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.lm = r;
    group.add(mesh);
    r.mesh = mesh;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 35), new THREE.LineBasicMaterial({ color: 0x00e5ff, depthTest: false, transparent: true }));
    e.renderOrder = 10; e.visible = false;
    group.add(e);
    r.edges = e;
  }

  for (const l of LANDMARKS.filter((x) => x.kind !== 'building')) {
    const anchor = new THREE.Vector3();
    if (l.kind === 'area') {
      const a = areas.find((x) => x.id === l.areaId);
      if (!a) continue;
      const cx = a.ring.reduce((s, p) => s + p.x, 0) / a.ring.length, cz = a.ring.reduce((s, p) => s + p.z, 0) / a.ring.length;
      anchor.set(cx, 3, cz);
      const size = Math.max(...a.ring.map((p) => Math.hypot(p.x - cx, p.z - cz))) * 1.6;
      landmarks.push({ lm: l, anchor, front: new THREE.Vector3(cx, 0, cz), height: 0, size, meta: `way/${a.id} · polygon from OSM` });
    } else {
      const rs = roads.filter((r) => r.tags.name === l.roadName);
      if (!rs.length) continue;
      const best = rs.reduce((p, c) => (c.pts.length > p.pts.length ? c : p));
      const mid = best.pts[Math.floor(best.pts.length / 2)];
      anchor.set(mid.x, 4, mid.z);
      landmarks.push({ lm: l, anchor, front: new THREE.Vector3(mid.x, 0, mid.z), height: 0, size: 60, meta: `way/${best.id} · ${best.tags.highway} (OSM)` });
    }
  }

  const solidsFast = solids.filter((b) => b.height > 1);
  const isBlocked = (x: number, z: number) => {
    for (const b of solidsFast) {
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      for (const p of b.parts) if (pointInRing(x, z, p.outer) && !p.holes.some((h) => pointInRing(x, z, h))) return true;
    }
    return false;
  };

  const lawn = landmarks.find((l) => l.lm.id === 'queens-lawn')?.anchor ?? new THREE.Vector3();
  for (const r of landmarks) {
    if (r.lm.kind !== 'building') continue;
    let best: THREE.Vector3 | null = null, bd = 1e9;
    for (let rad = r.size * 0.5 + 6; rad < r.size * 0.5 + 60 && !best; rad += 6) {
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2;
        const x = r.anchor.x + Math.cos(ang) * rad, z = r.anchor.z + Math.sin(ang) * rad;
        if (isBlocked(x, z)) continue;
        const d = Math.hypot(x - lawn.x, z - lawn.z);
        if (d < bd) { bd = d; best = new THREE.Vector3(x, 0, z); }
      }
    }
    r.front = best ?? new THREE.Vector3(r.anchor.x + 30, 0, r.anchor.z);
  }

  // ---------- Trees (decorative): varied species/colours ----------
  const treePos: Pt[] = [];
  for (const a of areas) {
    if (a.ring.length < 3) continue;
    const xs = a.ring.map((p) => p.x), zs = a.ring.map((p) => p.z);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const area = (maxX - minX) * (maxZ - minZ);
    const want = Math.min(40, Math.floor(area / (a.tags.name === "Queen's Lawn" ? 1200 : 220)));
    let tries = 0, got = 0;
    while (got < want && treePos.length < 1200 && tries++ < want * 12) {
      const x = minX + rand() * (maxX - minX), z = minZ + rand() * (maxZ - minZ);
      if (!pointInRing(x, z, a.ring) || isBlocked(x, z)) continue;
      if (a.tags.name === "Queen's Lawn") { let dmin = 1e9; for (const p of a.ring) dmin = Math.min(dmin, Math.hypot(p.x - x, p.z - z)); if (dmin > 10) continue; }
      treePos.push({ x, z }); got++;
    }
  }
  const trunk = new THREE.CylinderGeometry(0.2, 0.3, 3.2, 6).translate(0, 1.6, 0);
  const crownGeo = mergeGeometries([
    new THREE.IcosahedronGeometry(2.7, 1).translate(0, 5.3, 0).toNonIndexed(),
    new THREE.IcosahedronGeometry(1.9, 1).translate(1.3, 4.3, 0.6).toNonIndexed(),
    new THREE.IcosahedronGeometry(1.7, 1).translate(-1.2, 4.5, -0.7).toNonIndexed(),
  ].map((g) => { g.deleteAttribute('uv'); return g; }), false)!;
  const trunkM = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x5b4332, roughness: 1 }), treePos.length);
  const crownM = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true }), treePos.length);
  const crowns = [0x3f8a35, 0x4f9a3a, 0x2f7a3c, 0x62a63e, 0x2c6e34, 0xd9812a, 0xc8472f, 0xe58bb0, 0xe9a8c6, 0x8fb53c];
  const weights = [3, 3, 3, 2, 3, 1, 1, 1, 1, 1];
  const pickCrown = () => { let r = rand() * weights.reduce((a, b) => a + b, 0); for (let i = 0; i < crowns.length; i++) { r -= weights[i]; if (r <= 0) return crowns[i]; } return crowns[0]; };
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pp = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  treePos.forEach((t, i) => {
    const s = 0.75 + rand() * 0.7;
    q.setFromAxisAngle(up, rand() * 6.28);
    mtx.compose(pp.set(t.x, 0, t.z), q, sc.set(s, s * (0.9 + rand() * 0.3), s));
    trunkM.setMatrixAt(i, mtx); crownM.setMatrixAt(i, mtx);
    const c = new THREE.Color(pickCrown()); const hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl); c.setHSL(hsl.h + (rand() - 0.5) * 0.03, hsl.s, hsl.l * (0.9 + rand() * 0.2));
    crownM.setColorAt(i, c);
  });
  trunkM.castShadow = crownM.castShadow = true;
  group.add(trunkM, crownM);

  // ---------- Flower beds along grass edges ----------
  const flowerPos: { x: number; z: number }[] = [];
  for (const a of areas) {
    if (a.ring.length < 3 || a.tags.access === 'private') continue;
    for (let i = 0; i < a.ring.length; i++) {
      const p = a.ring[i], n = a.ring[(i + 1) % a.ring.length];
      const L = Math.hypot(n.x - p.x, n.z - p.z); if (L < 4) continue;
      const ux = (n.x - p.x) / L, uz = (n.z - p.z) / L;
      for (let s = 1.5; s < L - 1; s += 1.0 + rand() * 0.8) {
        for (const off of [1.1, 1.8]) {
          // pick whichever side is inside the polygon
          let x = p.x + ux * s - uz * off, z = p.z + uz * s + ux * off;
          if (!pointInRing(x, z, a.ring)) { x = p.x + ux * s + uz * off; z = p.z + uz * s - ux * off; }
          if (!pointInRing(x, z, a.ring) || isBlocked(x, z)) continue;
          flowerPos.push({ x: x + (rand() - 0.5) * 0.5, z: z + (rand() - 0.5) * 0.5 });
        }
      }
    }
  }
  if (flowerPos.length > 5000) flowerPos.length = 5000;
  const flowerM = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.15, 0).translate(0, 0.2, 0), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true }), flowerPos.length);
  const fcols = [0xff4f7b, 0xffd23f, 0xff7a2f, 0xb04bd6, 0xffffff, 0xff2e4d, 0x4fb3ff, 0xffa6c9];
  flowerPos.forEach((f, i) => {
    const s = 0.8 + rand() * 0.8;
    mtx.compose(pp.set(f.x, 0.02, f.z), q.identity(), sc.set(s, s * (0.8 + rand() * 0.6), s));
    flowerM.setMatrixAt(i, mtx);
    flowerM.setColorAt(i, new THREE.Color(fcols[Math.floor(rand() * fcols.length)]));
  });
  group.add(flowerM);

  // ---------- Street lamps with glowing heads and light-pool decals ----------
  const lampPos: Pt[] = [];
  for (const r of roads) {
    const t = r.tags.highway;
    if (!['residential', 'unclassified', 'service', 'pedestrian', 'living_street', 'tertiary'].includes(t) || r.tags.access === 'private') continue;
    const w = ROAD_W[t];
    let side = 1, acc = 14;
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const L = Math.hypot(b.x - a.x, b.z - a.z); if (L < 0.5) continue;
      const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L;
      for (let s = acc; s < L; s += 32) {
        const off = (w / 2 + 1.0) * side; side = -side;
        const x = a.x + ux * s - uz * off, z = a.z + uz * s + ux * off;
        if (!isBlocked(x, z) && lampPos.length < 500) lampPos.push({ x, z });
        acc = s + 32 - L;
      }
      acc = Math.max(0, acc);
    }
  }
  const lampPost = new THREE.CylinderGeometry(0.07, 0.1, 5, 6).translate(0, 2.5, 0);
  const postM = new THREE.InstancedMesh(lampPost, new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.6, metalness: 0.4 }), lampPos.length);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffcf8a });
  const headM = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 6).translate(0, 5.1, 0), headMat, lampPos.length);
  const poolTex = radialTexture();
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: 0xd9953f, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const poolM = new THREE.InstancedMesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2).translate(0, 0.1, 0), poolMat, lampPos.length);
  lampPos.forEach((l, i) => { mtx.makeTranslation(l.x, 0, l.z); postM.setMatrixAt(i, mtx); headM.setMatrixAt(i, mtx); poolM.setMatrixAt(i, mtx); });
  postM.frustumCulled = headM.frustumCulled = poolM.frustumCulled = false;
  group.add(postM, headM, poolM);

  const setNight = (n: number) => {
    headMat.color.setRGB(1.0, 0.8, 0.5).multiplyScalar(0.35 + n * 2.6);
    poolMat.opacity = n * 0.3;
  };
  setNight(0);

  return { group, solidMesh: bm, landmarks, minor, solids, treeCount: treePos.length, stats: { lamps: lampPos.length, flowers: flowerPos.length }, setNight, isBlocked };
}
