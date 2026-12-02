// Fetches OSM data for the campus bbox via Overpass and writes data/osm.json
import fs from 'node:fs';
// S,W,N,E: the requested core bbox (51.4975..51.5010, -0.1790..-0.1720) widened a little so
// the Natural History Museum, V&A and Science Museum (context) come out complete.
const BBOX = '51.4950,-0.1795,51.5012,-0.1700';
const q = `[out:json][timeout:60];
(way["building"](${BBOX});
way["highway"](${BBOX});
way["leisure"~"park|garden|pitch"](${BBOX});
way["landuse"="grass"](${BBOX});
way["natural"~"water|wood"](${BBOX});
);
out geom tags;
rel["building"](${BBOX});
out geom;`;
const eps = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
];
const UA = 'imperial-sim/0.1 (https://github.com/shubhxho/imperial-sim)';
for (let round = 0; round < 20; round++) {
  for (const ep of eps) {
    try {
      const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, signal: AbortSignal.timeout(90000) });
      const t = await r.text();
      if (t.startsWith('{')) { const j = JSON.parse(t); if (j.elements?.length) { fs.writeFileSync('data/osm.json', JSON.stringify(j)); console.log('OK', ep, j.elements.length, j.osm3s?.timestamp_osm_base); process.exit(0);} }
      console.log('bad', ep, r.status, t.slice(0, 60).replace(/\n/g, ' '));
    } catch (e) { console.log('err', ep, String(e).slice(0, 80)); }
  }
  await new Promise(r => setTimeout(r, 8000));
}
process.exit(1);
