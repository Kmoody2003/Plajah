// Lumina: the lakefront city south of Halcyon airport (2026-12-12; the land is grown by tools/grow_south.py, the roads are designed by
// tools/plan_lumina_roads.py -> region/lumina_roads.json). Plain data: the bridge, the skyline and the labels read it. x east, z south, metres.

/** the Lumina Bay Bridge's centre line, north landing to south landing. A1..A2 is one straight line (the suspended spans: anchorage, tower,
 *  main span, tower, anchorage); the approaches curve onto the headlands' 30 m landing benches (grow_south.py PAD_N / PAD_S) */
export const BRIDGE = {
  name: 'Lumina Bay Bridge',
  cp: [[-7250, 5130], [-7330, 5290], [-7385, 5560], [-7321, 5865], [-7230, 6130], [-7020, 6740], [-6929, 7005], [-6760, 7230], [-6350, 7440]] as [number, number][],
  /** indices into cp: anchorages and towers */
  a1: 3, t1: 4, t2: 5, a2: 6,
  landY: 30,
  deckW: 11,            // each deck: three one-way lanes
  gap: 9,               // upper deck surface over the lower one
  ramp: 300,            // at each end the decks run down (upper) / level (lower) onto the bench side by side ...
  splay: 220,           // ... after moving apart sideways from the stacked section
  towerTop: 132,
  medianN: 300,         // the median on Bayfront Drive / the Corniche runs from the landing to just short of where the last exit's loop comes back
  medianS: 214,
  cableX: 9.2,          // the cable planes (and tower legs) either side of the centre line
};

export const PLACES: [string, number, number][] = [
  ['Lumina', -4250, 6250], ['Lumina Bay', -6200, 6300], ['Halcyon Point', -7250, 5000], ['Mont Lumen', -6450, 7950], ['Port Lumen', -5520, 7280],
  ['Bayfront Beach', -6200, 5300], ['Lumina Bay Bridge', -7130, 6430],
];

/** the downtown platform and its grid (the streets themselves are in lumina_roads.json) */
export const CBD = { x0: -4840, x1: -3300, z0: 5520, z1: 7060 };
export const AVENUES_X = [-4450, -4050, -3650];
export const STREETS_Z = [5820, 6130, 6430, 6710, 6995];
export const ESPLANADE_X = -4780;
export const MARINA = { x0: -5720, x1: -5330, z0: 7150, z1: 7400 };
