// The fish of the Apex region: a Great Lakes coast with a harbour, a river through the city, creeks, inland kettle lakes and marshes. Real freshwater species of
// the upper Great Lakes, with the habitats they live in, the hours they feed, the lures they take, their size range and how hard they fight.
// Pure data and maths (no three.js), shared by the game and the tests.

export type Habitat = 'greatlake' | 'harbor' | 'surf' | 'river' | 'creek' | 'lake' | 'marsh';
export type Lure = 'worm' | 'spinner' | 'crankbait' | 'spoon' | 'fly';
type Hours = 'day' | 'dawnDusk' | 'night' | 'any';

export interface Species {
  id: string; name: string;
  /** how common the fish is in each habitat (0..1, relative) */
  habitats: Partial<Record<Habitat, number>>;
  kg: [number, number]; cm: [number, number];
  /** how hard it pulls (0..1) and how long it can fight at full size (s) */
  power: number; stamina: number;
  /** how often it makes a run when hooked (0..1) */
  runs: number;
  hours: Hours;
  lures: Partial<Record<Lure, number>>;
  /** credits a kilo when kept */
  value: number;
  /** protected: always released (scores, never sold) */
  release?: boolean;
  /** a spawning run: in these habitats the fish is only there in these months (1-12) */
  run?: { habitats: Habitat[]; months: number[] };
  note: string;
}

export const LURES: Record<Lure, { name: string; moving: boolean; note: string }> = {
  worm: { name: 'Worm & bobber', moving: false, note: 'Sit still and wait for the bobber to dip' },
  spinner: { name: 'Inline spinner', moving: true, note: 'A steady retrieve: flashes for bass and trout' },
  crankbait: { name: 'Crankbait', moving: true, note: 'Dives on the retrieve: bass, walleye, pike' },
  spoon: { name: 'Casting spoon', moving: true, note: 'Long casts, wobbles deep: salmon, lake trout, pike' },
  fly: { name: 'Fly', moving: false, note: 'Drifts light on the current: trout in the creeks' },
};

export const SPECIES: Species[] = [
  { id: 'yellow_perch', name: 'Yellow Perch', habitats: { harbor: 1, greatlake: 0.7, lake: 0.8, surf: 0.5, river: 0.3 }, kg: [0.1, 0.6], cm: [15, 35], power: 0.2, stamina: 6, runs: 0.1, hours: 'day', lures: { worm: 1, spinner: 0.5, spoon: 0.3, crankbait: 0.2 }, value: 60, note: 'Schools off the piers. Where there is one, there are fifty.' },
  { id: 'bluegill', name: 'Bluegill', habitats: { lake: 1, marsh: 0.9, river: 0.3, creek: 0.2 }, kg: [0.05, 0.5], cm: [10, 28], power: 0.18, stamina: 5, runs: 0.1, hours: 'day', lures: { worm: 1, fly: 0.7, spinner: 0.4 }, value: 40, note: 'Sunfish of the weed beds. Fights well above its size.' },
  { id: 'black_crappie', name: 'Black Crappie', habitats: { lake: 0.8, marsh: 0.6, river: 0.4 }, kg: [0.1, 1.2], cm: [15, 40], power: 0.25, stamina: 7, runs: 0.15, hours: 'dawnDusk', lures: { worm: 0.8, spinner: 0.7, crankbait: 0.3 }, value: 55, note: 'Papery mouth: go easy or the hook pulls out.' },
  { id: 'largemouth_bass', name: 'Largemouth Bass', habitats: { lake: 1, marsh: 1, river: 0.4, harbor: 0.3 }, kg: [0.4, 4.5], cm: [25, 60], power: 0.65, stamina: 16, runs: 0.45, hours: 'dawnDusk', lures: { crankbait: 1, spinner: 0.8, worm: 0.6 }, value: 45, note: 'Ambush hunter in the lily pads. Jumps and shakes its head.' },
  { id: 'smallmouth_bass', name: 'Smallmouth Bass', habitats: { river: 1, harbor: 0.8, greatlake: 0.7, surf: 0.5, lake: 0.4, creek: 0.3 }, kg: [0.3, 3], cm: [25, 55], power: 0.75, stamina: 18, runs: 0.5, hours: 'day', lures: { spinner: 1, crankbait: 0.9, worm: 0.5 }, value: 50, note: 'Bronze, rocky water, pound for pound the hardest fighter here.' },
  { id: 'walleye', name: 'Walleye', habitats: { river: 0.9, greatlake: 0.8, harbor: 0.7, lake: 0.5 }, kg: [0.5, 6], cm: [35, 75], power: 0.55, stamina: 14, runs: 0.3, hours: 'night', lures: { crankbait: 1, worm: 0.7, spoon: 0.5 }, value: 70, note: 'Glassy eyes made for low light. Best after dark.' },
  { id: 'northern_pike', name: 'Northern Pike', habitats: { marsh: 1, lake: 0.8, river: 0.6, harbor: 0.4 }, kg: [1, 12], cm: [45, 110], power: 0.8, stamina: 20, runs: 0.6, hours: 'day', lures: { spoon: 1, spinner: 0.9, crankbait: 0.8 }, value: 30, note: 'All teeth. Hits a spoon like a train.' },
  { id: 'muskellunge', name: 'Muskellunge', habitats: { lake: 0.25, river: 0.25, marsh: 0.15 }, kg: [4, 25], cm: [80, 140], power: 1, stamina: 32, runs: 0.75, hours: 'day', lures: { crankbait: 1, spoon: 0.7 }, value: 25, note: 'The fish of ten thousand casts.' },
  { id: 'lake_trout', name: 'Lake Trout', habitats: { greatlake: 0.6 }, kg: [1.5, 15], cm: [45, 100], power: 0.8, stamina: 24, runs: 0.4, hours: 'day', lures: { spoon: 1, crankbait: 0.5 }, value: 35, note: 'Cold, deep water. Cast long off the breakwall.' },
  { id: 'chinook_salmon', name: 'Chinook Salmon', habitats: { greatlake: 0.5, harbor: 0.5, river: 0.45 }, kg: [3, 16], cm: [60, 110], power: 1, stamina: 30, runs: 0.8, hours: 'dawnDusk', lures: { spoon: 1, crankbait: 0.8 }, value: 30, run: { habitats: ['river'], months: [8, 9, 10] }, note: 'King salmon. Runs up the river in the fall; strips line like nothing else.' },
  { id: 'coho_salmon', name: 'Coho Salmon', habitats: { greatlake: 0.5, harbor: 0.5, surf: 0.4, river: 0.3 }, kg: [1.5, 6], cm: [45, 75], power: 0.85, stamina: 20, runs: 0.7, hours: 'dawnDusk', lures: { spoon: 1, spinner: 0.8 }, value: 40, run: { habitats: ['river'], months: [9, 10, 11] }, note: 'Silver salmon. Acrobatic, often clears the water.' },
  { id: 'steelhead', name: 'Steelhead', habitats: { river: 0.7, surf: 0.5, creek: 0.4, harbor: 0.3 }, kg: [2, 9], cm: [50, 85], power: 0.95, stamina: 24, runs: 0.75, hours: 'dawnDusk', lures: { spinner: 0.8, fly: 0.8, spoon: 0.7, worm: 0.5 }, value: 40, note: 'Lake-run rainbow trout. Chrome bright and never gives up.' },
  { id: 'brook_trout', name: 'Brook Trout', habitats: { creek: 1 }, kg: [0.1, 1.5], cm: [15, 40], power: 0.4, stamina: 9, runs: 0.3, hours: 'dawnDusk', lures: { fly: 1, spinner: 0.7, worm: 0.6 }, value: 90, note: 'Native char of cold creeks. Red spots, blue halos.' },
  { id: 'brown_trout', name: 'Brown Trout', habitats: { creek: 0.7, river: 0.5, surf: 0.3 }, kg: [0.3, 7], cm: [25, 75], power: 0.6, stamina: 16, runs: 0.45, hours: 'night', lures: { fly: 0.8, spinner: 0.8, crankbait: 0.6 }, value: 60, note: 'Wary. The big ones come out at night.' },
  { id: 'channel_catfish', name: 'Channel Catfish', habitats: { river: 1, lake: 0.6, harbor: 0.5, marsh: 0.4 }, kg: [0.5, 9], cm: [35, 90], power: 0.7, stamina: 18, runs: 0.35, hours: 'night', lures: { worm: 1 }, value: 35, note: 'Hunts by smell along the bottom. Bait and patience after dark.' },
  { id: 'common_carp', name: 'Common Carp', habitats: { marsh: 0.8, river: 0.6, lake: 0.6, harbor: 0.6 }, kg: [1, 14], cm: [40, 90], power: 0.75, stamina: 26, runs: 0.5, hours: 'day', lures: { worm: 1 }, value: 10, note: 'Slow, heavy, stubborn. Long fights.' },
  { id: 'lake_whitefish', name: 'Lake Whitefish', habitats: { greatlake: 0.5, surf: 0.4, harbor: 0.3 }, kg: [0.7, 3], cm: [35, 60], power: 0.45, stamina: 12, runs: 0.2, hours: 'day', lures: { worm: 0.6, spoon: 0.5, fly: 0.3 }, value: 80, note: 'The Great Lakes table fish. Soft mouth.' },
  { id: 'freshwater_drum', name: 'Freshwater Drum', habitats: { harbor: 0.6, greatlake: 0.5, river: 0.5 }, kg: [0.5, 4], cm: [30, 60], power: 0.6, stamina: 13, runs: 0.25, hours: 'any', lures: { worm: 1, crankbait: 0.4 }, value: 15, note: 'Grunts when you land it. Locals call it a sheepshead.' },
  { id: 'lake_sturgeon', name: 'Lake Sturgeon', habitats: { river: 0.06, greatlake: 0.05 }, kg: [9, 45], cm: [100, 190], power: 1, stamina: 45, runs: 0.5, hours: 'any', lures: { worm: 1 }, value: 0, release: true, note: 'An ancient fish that can live a hundred years. Protected: photo and release.' },
];

export const speciesById = (id: string): Species | undefined => SPECIES.find((s) => s.id === id);

/** how strongly a fish feeds at this hour (0.35 off-peak .. 1 at peak) */
export function hourFactor(h: Hours, hour: number): number {
  const near = (c: number, w: number): number => { const d = Math.min(Math.abs(hour - c), 24 - Math.abs(hour - c)); return Math.max(0, 1 - d / w); };
  const k = h === 'any' ? 1 : h === 'day' ? Math.max(near(13, 6), 0) : h === 'night' ? near(1, 5) : Math.max(near(6.5, 2.5), near(19.5, 2.5));
  return 0.35 + 0.65 * k;
}

export interface Conditions { hour: number; month: number; rain: number }

/** each species' chance of being the one that bites, for a habitat, lure and conditions (unnormalised) */
export function biteWeights(habitat: Habitat, lure: Lure, c: Conditions): { s: Species; w: number }[] {
  const out: { s: Species; w: number }[] = [];
  for (const s of SPECIES) {
    let w = (s.habitats[habitat] ?? 0) * (s.lures[lure] ?? 0);
    if (w <= 0) continue;
    if (s.run && s.run.habitats.includes(habitat) && !s.run.months.includes(c.month)) w *= 0.04;
    w *= hourFactor(s.hours, c.hour);
    out.push({ s, w });
  }
  return out;
}

/** how lively a spot is: the summed weights, used for the bite rate */
export function spotRichness(habitat: Habitat, lure: Lure, c: Conditions): number {
  return biteWeights(habitat, lure, c).reduce((a, b) => a + b.w, 0);
}

/** a fish's size: most are small, a few are trophies. r in 0..1 */
export function sizeFor(s: Species, r: number): { kg: number; cm: number; frac: number; trophy: boolean } {
  const frac = Math.pow(r, 2.2);
  const kg = s.kg[0] + (s.kg[1] - s.kg[0]) * frac;
  const cm = s.cm[0] + (s.cm[1] - s.cm[0]) * Math.cbrt(frac);
  return { kg: Math.round(kg * 100) / 100, cm: Math.round(cm), frac, trophy: frac > 0.8 };
}
