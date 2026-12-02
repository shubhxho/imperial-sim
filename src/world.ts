import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildings, roads, areas, Building, Part, Pt, pointInRing } from './osm';
import { LANDMARKS, LANDMARK_KEYS, Landmark } from './landmarks';

export const nightUniform = { value: 0 };

export function makeBuildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightUniform;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWPos; varying vec3 vWN; uniform float uNight;
float hash21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float winLit = 0.0;
{
  float wall = 1.0 - step(0.5, abs(vWN.y));
  float roof = step(0.5, vWN.y);
  float u = dot(vWPos.xz, vec2(-vWN.z, vWN.x));
  vec2 cell = vec2(u / 3.2, vWPos.y / 3.5);
  vec2 f = fract(cell); vec2 id = floor(cell);
  float inWin = wall * step(0.18, f.x) * step(f.x, 0.82) * step(0.28, f.y) * step(f.y, 0.82) * step(0.6, vWPos.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.22, 0.29), inWin * 0.75);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.31, 0.33), roof * 0.7);
  winLit = inWin * step(0.55, hash21(id + floor(vWPos.xz * 0.37 * abs(vWN.zx)))) * uNight;
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.78, 0.45) * winLit * 1.1;');
  };
  return m;
}

const toShape = (outer: Pt[], holes: Pt[][]) => {
  const s = new THREE.Shape(outer.map((p) => new THREE.Vector2(p.x, -p.z)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map((p) => new THREE.Vector2(p.x, -p.z))));
  return s;
};

function colorFor(b: Building, lm?: Landmark): THREE.Color {
  const t = b.tags.building;
  if (lm?.id === 'queens-tower') return new THREE.Color(0xc9a77a);
  if (lm?.context) return new THREE.Color(0xd7c7a5);
  if (lm) return new THREE.Color(0xb5503a); // Imperial landmarks: brick red
  if (t === 'university') return new THREE.Color(0xa86a52);
  if (t === 'dormitory' || t === 'kindergarten') return new THREE.Color(0xb88a6a);
  if (t === 'apartments' || t === 'residential' || t === 'house' || t === 'terrace') return new THREE.Color(0xdcd2bd);
  if (t === 'church' || t === 'public') return new THREE.Color(0xcfc4aa);
  return new THREE.Color(0xc4bdb0);
}

export function buildingGeometry(b: Building, height: number, color: THREE.Color): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const p of b.parts) {
    let g: THREE.BufferGeometry;
    try { g = new THREE.ExtrudeGeometry(toShape(p.outer, p.holes), { depth: height, bevelEnabled: false }); } catch { continue; }
    g.rotateX(-Math.PI / 2);
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = color.r; c[i * 3 + 1] = color.g; c[i * 3 + 2] = color.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    out.push(g);
  }
  return out;
}

export interface LandmarkRuntime {
  lm: Landmark;
  mesh?: THREE.Mesh;
  edges?: THREE.LineSegments;
  anchor: THREE.Vector3; // label anchor in world space
  front: THREE.Vector3; // a safe place to stand / look from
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
  isBlocked(x: number, z: number): boolean;
}

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

const ROAD_W: Record<string, number> = { residential: 7, unclassified: 8, tertiary: 8, secondary: 9, service: 4.5, living_street: 5, pedestrian: 5, footway: 2.4, path: 2.2, steps: 2.4, cycleway: 2.4, track: 3 };
const ROAD_C: Record<string, number> = { pedestrian: 0xb9b2a2, footway: 0xb4ada0, path: 0xa39d8c, steps: 0x9c978c, cycleway: 0x8d7f7a };

function ribbon(pts: Pt[], w: number, y: number): THREE.BufferGeometry | null {
  const pos: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
    if (L < 0.05) continue;
    const nx = (-dz / L) * (w / 2), nz = (dx / L) * (w / 2);
    // extend slightly to hide seams between segments
    const ex = (dx / L) * 0.4, ez = (dz / L) * 0.4;
    const p0 = [a.x - ex + nx, y, a.z - ez + nz], p1 = [a.x - ex - nx, y, a.z - ez - nz], p2 = [b.x + ex - nx, y, b.z + ez - nz], p3 = [b.x + ex + nx, y, b.z + ez + nz];
    pos.push(...p0, ...p2, ...p1, ...p0, ...p3, ...p2); // CCW seen from above (+y)
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function flatMat(color: number, off: number) {
  return new THREE.MeshStandardMaterial({ color, roughness: 1, polygonOffset: true, polygonOffsetFactor: -off, polygonOffsetUnits: -off });
}

export function buildWorld(scene: THREE.Scene): World {
  const group = new THREE.Group();
  scene.add(group);
  const bmat = makeBuildingMaterial();

  // Ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a9a94, roughness: 1 }));
  ground.receiveShadow = true;
  group.add(ground);

  // Grass / gardens
  const grassGeos: THREE.BufferGeometry[] = [];
  for (const a of areas) {
    if (a.ring.length < 3) continue;
    try {
      const g = new THREE.ShapeGeometry(toShape(a.ring, [])).rotateX(-Math.PI / 2);
      g.deleteAttribute('uv'); g.translate(0, 0.03, 0);
      grassGeos.push(g);
    } catch { /* skip */ }
  }
  const grass = new THREE.Mesh(mergeGeometries(grassGeos, false)!, flatMat(0x5f8f47, 1));
  grass.receiveShadow = true;
  group.add(grass);

  // Roads and paths, merged by colour class
  const byColor = new Map<number, THREE.BufferGeometry[]>();
  const order = (t: string) => (ROAD_C[t] ? 1 : 0);
  const sorted = [...roads].sort((a, b) => order(a.tags.highway) - order(b.tags.highway));
  for (const r of sorted) {
    const t = r.tags.highway;
    if (!(t in ROAD_W)) continue;
    const w = r.tags.width ? Math.min(parseFloat(r.tags.width) || ROAD_W[t], 14) : ROAD_W[t];
    const col = ROAD_C[t] ?? 0x3b3e43;
    const g = ribbon(r.pts, w, ROAD_C[t] ? 0.07 : 0.05);
    if (!g) continue;
    if (!byColor.has(col)) byColor.set(col, []);
    byColor.get(col)!.push(g);
  }
  for (const [col, gs] of byColor) {
    const m = new THREE.Mesh(mergeGeometries(gs, false)!, flatMat(col, col === 0x3b3e43 ? 2 : 3));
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
    let geoms: THREE.BufferGeometry[];
    if (lm?.id === 'queens-tower') {
      // OSM height is 87.5 m. Decorative cone roof on top (not in OSM): shaft + cap = 87.5 m.
      // Simplified shape: OSM footprint as a plinth, a slimmer shaft (scaled 0.6) and a pyramid cap.
      const sc = (k: number): Building => ({ ...b, parts: b.parts.map((p) => ({ holes: [], outer: p.outer.map((q) => ({ x: b.cx + (q.x - b.cx) * k, z: b.cz + (q.z - b.cz) * k })) })) });
      const base = buildingGeometry(b, 14, colorFor(b, lm));
      const shaft = buildingGeometry(sc(0.6), height - 9, colorFor(b, lm));
      shaft.forEach((g) => g.translate(0, 0, 0));
      geoms = [...base, ...shaft];
      const cap = new THREE.ConeGeometry(Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.6 * 0.62, 9, 4);
      cap.rotateY(Math.PI / 4); cap.translate(b.cx, height - 9 + 4.5, b.cz);
      cap.deleteAttribute('uv');
      const n = cap.getAttribute('position').count;
      const c = new Float32Array(n * 3).fill(0.45);
      cap.setAttribute('color', new THREE.BufferAttribute(c, 3));
      geoms.push(cap.toNonIndexed());
    } else geoms = buildingGeometry(b, height, colorFor(b, lm));
    if (!geoms.length) continue;
    if (!(b.tags.building === 'roof' || b.tags.building === 'canopy' || b.tags.building === 'construction') && !(b.tags.layer && parseInt(b.tags.layer) < 0)) solids.push(b);
    if (lm) {
      if (!lmMeshGeos.has(lm.id)) lmMeshGeos.set(lm.id, []);
      lmMeshGeos.get(lm.id)!.push(...geoms);
      // runtime built once per landmark (first key)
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

  // Area & road landmarks (no mesh; label + info)
  for (const l of LANDMARKS.filter((x) => x.kind !== 'building')) {
    let anchor = new THREE.Vector3(), size = 40;
    if (l.kind === 'area') {
      const a = areas.find((x) => x.id === l.areaId);
      if (!a) continue;
      const cx = a.ring.reduce((s, p) => s + p.x, 0) / a.ring.length, cz = a.ring.reduce((s, p) => s + p.z, 0) / a.ring.length;
      anchor.set(cx, 3, cz);
      size = Math.max(...a.ring.map((p) => Math.hypot(p.x - cx, p.z - cz))) * 1.6;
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

  // Collision query
  const solidsFast = solids.filter((b) => b.height > 1);
  const isBlocked = (x: number, z: number) => {
    for (const b of solidsFast) {
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      for (const p of b.parts) {
        if (pointInRing(x, z, p.outer) && !p.holes.some((h) => pointInRing(x, z, h))) return true;
      }
    }
    return false;
  };

  // Landmark standing spots: ring of candidates around footprint, nearest to Queen's Lawn centre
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

  // Trees (decorative): scattered inside grass/garden polygons, away from Queen's Lawn centre
  const rand = rng(7);
  const treePos: Pt[] = [];
  for (const a of areas) {
    if (a.ring.length < 3) continue;
    const xs = a.ring.map((p) => p.x), zs = a.ring.map((p) => p.z);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
    const area = (maxX - minX) * (maxZ - minZ);
    const want = Math.min(40, Math.floor(area / (a.tags.name === "Queen's Lawn" ? 1200 : 220)));
    let tries = 0;
    while (want > 0 && treePos.length < 1500 && tries++ < want * 12) {
      const x = minX + rand() * (maxX - minX), z = minZ + rand() * (maxZ - minZ);
      if (!pointInRing(x, z, a.ring) || isBlocked(x, z)) continue;
      if (a.tags.name === "Queen's Lawn") { // keep the lawn open: only near its edge
        let dmin = 1e9; for (const p of a.ring) dmin = Math.min(dmin, Math.hypot(p.x - x, p.z - z));
        if (dmin > 10) continue;
      }
      treePos.push({ x, z });
    }
  }
  const trunk = new THREE.CylinderGeometry(0.2, 0.28, 3, 6).translate(0, 1.5, 0);
  const crown = new THREE.IcosahedronGeometry(2.6, 1).translate(0, 5.2, 0);
  const trunkM = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x5b4332 }), treePos.length);
  const crownM = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 1, flatShading: true }), treePos.length);
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pp = new THREE.Vector3();
  treePos.forEach((t, i) => {
    const s = 0.8 + rand() * 0.6;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28);
    mtx.compose(pp.set(t.x, 0, t.z), q, sc.set(s, s, s));
    trunkM.setMatrixAt(i, mtx); crownM.setMatrixAt(i, mtx);
    crownM.setColorAt(i, new THREE.Color().setHSL(0.27 + rand() * 0.06, 0.45, 0.28 + rand() * 0.1));
  });
  trunkM.castShadow = crownM.castShadow = true;
  group.add(trunkM, crownM);

  return { group, solidMesh: bm, landmarks, minor, solids, treeCount: treePos.length, isBlocked };
}
