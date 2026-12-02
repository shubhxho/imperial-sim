import raw from '../data/osm.json';

export interface Pt { x: number; z: number }
export interface Part { outer: Pt[]; holes: Pt[][] }
export interface Building {
  key: string; // "way/123" | "relation/123"
  tags: Record<string, string>;
  parts: Part[];
  cx: number; cz: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
  height: number;
  heightSource: 'tag' | 'levels' | 'default';
  levels?: number;
}
export interface Road { id: number; tags: Record<string, string>; pts: Pt[]; nodes: string[] }
export interface Area { id: number; tags: Record<string, string>; ring: Pt[] }

// Local metric projection around the campus centre (x east, z south, metres).
const LAT0 = 51.4985, LON0 = -0.1750;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KZ = 110574;
export const project = (lat: number, lon: number): Pt => ({ x: (lon - LON0) * KX, z: -(lat - LAT0) * KZ });

export const LEVEL_HEIGHT = 3.5; // metres per OSM building:level – an estimate
export const DEFAULT_HEIGHT = 10; // for buildings with neither height nor levels – an estimate

type G = { lat: number; lon: number };
interface El { type: string; id: number; tags: Record<string, string>; geometry?: G[]; nodes?: number[]; members?: { role: string; geometry?: G[] }[] }
const els = (raw as unknown as { elements: El[] }).elements;
export const osmTimestamp = (raw as unknown as { osm3s?: { timestamp_osm_base?: string } }).osm3s?.timestamp_osm_base ?? '';

function cleanRing(g: G[]): Pt[] {
  const pts = g.map((p) => project(p.lat, p.lon));
  const out: Pt[] = [];
  for (const p of pts) { const l = out[out.length - 1]; if (!l || Math.hypot(l.x - p.x, l.z - p.z) > 0.01) out.push(p); }
  if (out.length > 1) { const a = out[0], b = out[out.length - 1]; if (Math.hypot(a.x - b.x, a.z - b.z) < 0.01) out.pop(); }
  return out;
}

function joinRings(ways: G[][]): G[][] {
  const rings: G[][] = [];
  const pool = ways.map((w) => w.slice());
  const same = (a: G, b: G) => Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lon - b.lon) < 1e-9;
  while (pool.length) {
    let cur = pool.pop()!;
    let guard = 0;
    while (!same(cur[0], cur[cur.length - 1]) && guard++ < 200) {
      const end = cur[cur.length - 1];
      const i = pool.findIndex((w) => same(w[0], end) || same(w[w.length - 1], end));
      if (i < 0) break;
      const w = pool.splice(i, 1)[0];
      cur = same(w[0], end) ? cur.concat(w.slice(1)) : cur.concat(w.slice(0, -1).reverse());
    }
    if (same(cur[0], cur[cur.length - 1]) && cur.length >= 4) rings.push(cur);
  }
  return rings;
}

export function pointInRing(x: number, z: number, r: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function finish(key: string, tags: Record<string, string>, parts: Part[]): Building | null {
  parts = parts.filter((p) => p.outer.length >= 3);
  if (!parts.length) return null;
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9, sx = 0, sz = 0, n = 0;
  for (const p of parts) for (const q of p.outer) { minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x); minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z); sx += q.x; sz += q.z; n++; }
  let height = DEFAULT_HEIGHT, heightSource: Building['heightSource'] = 'default';
  const h = parseFloat(tags.height ?? '');
  const lv = parseFloat(tags['building:levels'] ?? '');
  if (isFinite(h) && h > 0) { height = h; heightSource = 'tag'; }
  else if (isFinite(lv) && lv > 0) { height = lv * LEVEL_HEIGHT; heightSource = 'levels'; }
  return { key, tags, parts, cx: sx / n, cz: sz / n, minX, maxX, minZ, maxZ, height, heightSource, levels: isFinite(lv) ? lv : undefined };
}

export const buildings: Building[] = [];
export const roads: Road[] = [];
export const areas: Area[] = [];

for (const e of els) {
  if (e.type === 'way' && e.tags?.building && e.geometry) {
    const b = finish('way/' + e.id, e.tags, [{ outer: cleanRing(e.geometry), holes: [] }]);
    if (b) buildings.push(b);
  } else if (e.type === 'relation' && e.tags?.building && e.members) {
    const outers = joinRings(e.members.filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry!));
    const inners = joinRings(e.members.filter((m) => m.role === 'inner' && m.geometry).map((m) => m.geometry!)).map(cleanRing);
    const parts: Part[] = outers.map((o) => ({ outer: cleanRing(o), holes: [] }));
    for (const h of inners) {
      const host = parts.find((p) => pointInRing(h[0].x, h[0].z, p.outer));
      if (host) host.holes.push(h);
    }
    const b = finish('relation/' + e.id, e.tags, parts);
    if (b) buildings.push(b);
  } else if (e.type === 'way' && e.tags?.highway && e.geometry) {
    if (e.tags.tunnel === 'yes' || e.tags.tunnel === 'building_passage' || parseInt(e.tags.layer ?? '0') < 0) continue;
    roads.push({ id: e.id, tags: e.tags, pts: e.geometry.map((p) => project(p.lat, p.lon)), nodes: e.geometry.map((p) => `${p.lat},${p.lon}`) });
  } else if (e.type === 'way' && e.geometry && (e.tags?.landuse === 'grass' || e.tags?.leisure === 'garden' || e.tags?.leisure === 'park' || e.tags?.leisure === 'pitch')) {
    areas.push({ id: e.id, tags: e.tags, ring: cleanRing(e.geometry) });
  }
}

export const buildingByKey = new Map(buildings.map((b) => [b.key, b]));

export function bounds() {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const b of buildings) { minX = Math.min(minX, b.minX); maxX = Math.max(maxX, b.maxX); minZ = Math.min(minZ, b.minZ); maxZ = Math.max(maxZ, b.maxZ); }
  for (const r of roads) for (const p of r.pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z); }
  return { minX, maxX, minZ, maxZ };
}
