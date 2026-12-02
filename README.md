# imperial-sim

A browser-based 3D simulator of Imperial College London's South Kensington campus (three.js + Vite + TypeScript).

- **Overview mode**: orbit / fly camera (drag, wheel, WASD pan, Q/E up/down).
- **Walk mode**: first-person WASD + mouse look, Shift to run, Space to jump, simple collision with building footprints. `Tab` toggles modes.
- Labelled landmarks with short factual notes (click / hover, or press `E` while walking), a places list, minimap (click to move), day/night slider, and animated students walking along mapped footways.
- Heavy geometry is merged (about 50 draw calls) and people/trees are instanced.

## Data

Layout from **OpenStreetMap contributors**, © OpenStreetMap contributors, available under the
[ODbL](https://opendatacommons.org/licenses/odbl/1-0/). `data/osm.json` is an Overpass extract
(buildings, highways, grass/gardens) for roughly 51.4950–51.5012 N, −0.1795 to −0.1700 W, a slightly wider box
than the core campus so the neighbouring museums are complete. Refresh it with `npm run fetch-osm`.

Approximations (also listed in the in-app About panel): heights come from OSM `height` where present, otherwise
`building:levels` × 3.5 m, otherwise a flat 10 m; a few museum/hall heights are visual estimates; roofs are flat; trees, students and sky are decorative.

## Run

```
npm install
npm run dev      # development
npm run build    # static site in dist/
```

Code is MIT licensed; the OSM-derived data in `data/` stays under ODbL. Not affiliated with Imperial College London.
