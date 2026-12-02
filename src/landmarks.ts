// Landmark definitions. Each `blurb` only contains facts I am confident about plus values read
// straight from the OpenStreetMap tags (heights, levels, addresses). No invented numbers.
export interface Landmark {
  id: string;
  name: string;
  kind: 'building' | 'area' | 'road';
  keys?: string[]; // OSM element keys: "way/123" or "relation/123"
  roadName?: string; // for roads: match highway ways by name
  areaId?: number; // OSM way id for areas
  blurb: string;
  context?: boolean; // not part of Imperial (shown for context)
  visualHeight?: number; // estimate used only when OSM has no height/levels
}

export const LANDMARKS: Landmark[] = [
  { id: 'queens-tower', name: "Queen's Tower", kind: 'building', keys: ['way/788526940'],
    blurb: "The Queen's Tower is the only part of the Imperial Institute still standing; the rest of the Institute's buildings were demolished in 1957. Designed by Thomas Collcutt and completed in 1893. OpenStreetMap lists its height as 87.5 m." },
  { id: 'sherfield', name: 'Sherfield Building', kind: 'building', keys: ['way/110085221'],
    blurb: "A central building on the campus that houses the College's central administrative offices. (OSM: 5 levels, SW7 2AZ.)" },
  { id: 'library', name: 'Central Library (Abdus Salam Library)', kind: 'building', keys: ['way/110085233'],
    blurb: "The College's Central Library on the South Kensington campus. The building carries the name of Abdus Salam, the theoretical physicist and Imperial professor who won the 1979 Nobel Prize in Physics." },
  { id: 'dyson', name: 'Dyson School of Design Engineering', kind: 'building', keys: ['way/98631141'],
    blurb: 'Home of the Dyson School of Design Engineering, named after the inventor Sir James Dyson. Address per OpenStreetMap: Exhibition Road. (OSM: 4 levels.)' },
  { id: 'skempton', name: 'Skempton Building', kind: 'building', keys: ['way/110085224'],
    blurb: 'Named after Sir Alec Skempton, a civil engineer and pioneer of soil mechanics who was a professor at Imperial. The building is home to civil engineering. (OSM: 6 levels.)' },
  { id: 'cng', name: 'City & Guilds Building', kind: 'building', keys: ['way/110085228'],
    blurb: "Named for the City & Guilds College, one of Imperial's three historic constituent colleges alongside the Royal College of Science and the Royal School of Mines; it is a core engineering building. (OSM: 6 levels.)" },
  { id: 'huxley', name: 'Huxley Building', kind: 'building', keys: ['relation/37787'],
    blurb: "Named after the biologist T. H. Huxley, who taught at the college's forerunner. It houses the Departments of Computing and Mathematics. Address per OpenStreetMap: 180 Queen's Gate, SW7 5QL. (OSM: 8 levels.)" },
  { id: 'blackett', name: 'Blackett Laboratory', kind: 'building', keys: ['way/6143074'],
    blurb: 'Home of the Department of Physics, named after Patrick Blackett, who won the 1948 Nobel Prize in Physics. Address per OpenStreetMap: Prince Consort Road. (OSM: 6 levels.)' },
  { id: 'rsm', name: 'Royal School of Mines', kind: 'building', keys: ['way/110085215'],
    blurb: "The Royal School of Mines was founded in 1851 as the Government School of Mines and is one of Imperial's historic constituent colleges. Its building is home to Earth Science and Engineering. (OSM: 3 levels.)" },
  { id: 'business', name: 'Imperial College Business School', kind: 'building', keys: ['way/110085223', 'way/158555531'],
    blurb: "The Business School's South Kensington buildings, facing Dangoor Plaza (a pedestrian area mapped in OpenStreetMap). (OSM: 5 levels.)" },
  { id: 'union', name: 'Imperial College Union', kind: 'building', keys: ['way/134451201'],
    blurb: "The students' union building on the campus." },
  { id: 'rch', name: 'Royal College of Music', kind: 'building', keys: ['way/27765400'], context: true,
    blurb: "A neighbouring conservatoire on Prince Consort Road, next to the Royal Albert Hall. Not part of Imperial. (OSM: 4 levels.)" },
  { id: 'rah', name: 'Royal Albert Hall', kind: 'building', keys: ['way/372860405'], context: true, visualHeight: 38,
    blurb: "Opened in 1871, the Royal Albert Hall hosts the BBC Proms, and Imperial's graduation ceremonies are held there. Its height here is a visual estimate; OpenStreetMap has no height tag." },
  { id: 'science-museum', name: 'Science Museum', kind: 'building', keys: ['way/27765411'], context: true, visualHeight: 24,
    blurb: "A national museum on Exhibition Road, a short walk from the campus. Its height here is a visual estimate; OSM tags it with 3 levels, which would understate it." },
  { id: 'nhm', name: 'Natural History Museum', kind: 'building', keys: ['way/24436446'], context: true, visualHeight: 24,
    blurb: 'A national museum on Cromwell Road, near the South Kensington campus. Its height here is a visual estimate; OpenStreetMap has no height tag.' },
  { id: 'vna', name: 'Victoria and Albert Museum', kind: 'building', keys: ['relation/29795'], context: true, visualHeight: 22,
    blurb: 'The V&A, on Cromwell Road, is another of the museums around Exhibition Road. Its height here is a visual estimate; OSM tags it with 4 levels.' },
  { id: 'queens-lawn', name: "Queen's Lawn", kind: 'area', areaId: 98631142,
    blurb: "The large grassed quadrangle at the heart of the campus, in front of the Queen's Tower." },
  { id: 'princes-gardens', name: "Prince's Gardens", kind: 'area', areaId: 4959893,
    blurb: "A garden operated by Imperial College London (per OpenStreetMap), with permissive public access, north of the main campus." },
  { id: 'exhibition-road', name: 'Exhibition Road', kind: 'road', roadName: 'Exhibition Road',
    blurb: 'Named for the Great Exhibition of 1851 and lined with museums and academic institutions. OpenStreetMap tags it with a paving-stone surface, flush kerbs and a 20 mph limit.' },
  { id: 'imperial-college-road', name: 'Imperial College Road', kind: 'road', roadName: 'Imperial College Road',
    blurb: "A street running east–west along the southern edge of the main campus (by its OpenStreetMap geometry). OpenStreetMap tags it as a residential road with a 20 mph limit and perpendicular parking on one side." },
];

export const LANDMARK_KEYS = new Set(LANDMARKS.flatMap((l) => l.keys ?? []));
