import test from 'node:test';
import assert from 'node:assert/strict';
import { SPECIES, biteWeights, hourFactor, sizeFor, type Habitat, type Lure } from '../src/fishing/species';
import { classifyWater, type WaterQuery } from '../src/fishing/habitat';
import { FishingSession, type FishInput } from '../src/fishing/fishingGame';
import { Journal } from '../src/fishing/journal';

const DT = 1 / 30;
const DAY = { hour: 13, month: 7, rain: 0 };
const spot = (habitat: Habitat) => ({ habitat, depth: 3, level: 1, widths: { min: 100, max: 400 } });

test('every habitat has fish, and each lure catches something somewhere', () => {
  const hs: Habitat[] = ['greatlake', 'harbor', 'surf', 'river', 'creek', 'lake', 'marsh'];
  for (const h of hs) assert.ok(biteWeights(h, 'worm', DAY).length + biteWeights(h, 'spinner', DAY).length > 0, h);
  for (const l of ['worm', 'spinner', 'crankbait', 'spoon', 'fly'] as Lure[]) assert.ok(hs.some((h) => biteWeights(h, l, DAY).length > 0), l);
  for (const s of SPECIES) { assert.ok(s.kg[0] < s.kg[1] && s.cm[0] < s.cm[1], s.id); assert.ok(Object.keys(s.habitats).length > 0); }
});

test('feeding hours: walleye at night, bass at dawn and dusk; salmon only run the river in the fall', () => {
  assert.ok(hourFactor('night', 1) > hourFactor('night', 13));
  assert.ok(hourFactor('dawnDusk', 6.5) > hourFactor('dawnDusk', 13));
  const king = (m: number) => biteWeights('river', 'spoon', { hour: 6.5, month: m, rain: 0 }).find((b) => b.s.id === 'chinook_salmon')!.w;
  assert.ok(king(9) > king(6) * 10, 'chinook in the river in September, barely in June');
});

test('sizes: mostly small, trophies rare, always inside the species range', () => {
  const s = SPECIES.find((x) => x.id === 'northern_pike')!;
  let trophies = 0;
  for (let i = 0; i < 1000; i++) { const z = sizeFor(s, i / 999); assert.ok(z.kg >= s.kg[0] && z.kg <= s.kg[1] && z.cm >= s.cm[0] && z.cm <= s.cm[1]); if (z.trophy) trophies++; }
  assert.ok(trophies > 20 && trophies < 150, `${trophies} trophies in 1000`);
});

test('water shapes: a narrow channel is a creek, a long ribbon a river, open water off the edge the Great Lake, a closed pond an inland lake', () => {
  const ground = () => 0;
  const q = (water: (x: number, z: number) => boolean): WaterQuery => ({ water: (x, z) => (water(x, z) ? 1 : null), ground });
  assert.equal(classifyWater(0, 0, q((x) => Math.abs(x) < 7))?.habitat, 'creek');
  assert.equal(classifyWater(0, 0, q((x) => Math.abs(x) < 60))?.habitat, 'river');
  assert.equal(classifyWater(0, 30, q((_x, z) => z > 0))?.habitat, 'greatlake');
  assert.equal(classifyWater(0, 0, q((x, z) => Math.hypot(x, z) < 300))?.habitat, 'lake');
  assert.equal(classifyWater(0, 0, { ...q((x) => Math.abs(x) < 60), place: () => 'harbor' })?.habitat, 'harbor');
  assert.equal(classifyWater(500, 0, q((x) => Math.abs(x) < 60)), null, 'dry land is not a spot');
});

/** run one cast with a player strategy; returns how it ended */
function play(sess: FishingSession, reelFor: (s: FishingSession) => number, maxT = 240): string {
  let end = '', t = 0, castHeld = 0;
  while (t < maxT && !end) {
    const inp: FishInput = { cast: false, reel: 0, strike: false };
    if (sess.phase === 'idle' || sess.phase === 'charging') { inp.cast = castHeld < 0.8; castHeld += DT; }
    if (sess.phase === 'waiting') inp.reel = sess.lure === 'worm' ? 0 : 0.6;
    if (sess.phase === 'waiting' && sess.distance < 4) inp.reel = 0;                   // do not reel a moving lure all the way in
    if (sess.phase === 'bite' && sess.phaseT > 0.2) inp.strike = true;
    if (sess.phase === 'fight') inp.reel = reelFor(sess);
    for (const e of sess.step(DT, inp)) if (['landed', 'snap', 'thrown', 'spooled', 'reeledIn'].includes(e.kind)) end = e.kind;
    if (sess.phase === 'waiting' && sess.distance < 4 && sess.lure !== 'worm') sess.distance = 20;   // recast without the walk
    t += DT;
  }
  return end || 'timeout';
}

const smart = (s: FishingSession): number => (s.running ? (s.tension > 0.75 ? 0 : 0.3) : s.tension > 0.85 ? 0.2 : 1);
const cranker = (): number => 1;
const lazy = (): number => 0;

test('a patient player who eases off during runs lands most fish; cranking flat out snaps the big ones; never reeling loses them', () => {
  const tally = (who: (s: FishingSession) => number, h: Habitat, lure: Lure) => {
    const r: Record<string, number> = {};
    for (let i = 0; i < 60; i++) { const k = play(new FishingSession(spot(h), lure, DAY, 100 + i), who); r[k] = (r[k] ?? 0) + 1; }
    return r;
  };
  const smartLake = tally(smart, 'lake', 'crankbait');
  assert.ok((smartLake.landed ?? 0) >= 45, `smart: ${JSON.stringify(smartLake)}`);
  const crankBig = tally(cranker, 'greatlake', 'spoon');                                  // salmon and lake trout
  assert.ok((crankBig.snap ?? 0) >= 15, `cranker vs big fish: ${JSON.stringify(crankBig)}`);
  const lazyRiver = tally(lazy, 'river', 'worm');
  assert.ok((lazyRiver.landed ?? 0) === 0, `never reeling lands nothing: ${JSON.stringify(lazyRiver)}`);
});

test('a moving lure only gets bites while it is retrieved; a worm only while it sits', () => {
  const s = new FishingSession(spot('lake'), 'spinner', DAY, 3);
  s.phase = 'waiting'; s.distance = 1e6;
  let bites = 0;
  for (let t = 0; t < 120; t += DT) if (s.step(DT, { cast: false, reel: 0, strike: false }).some((e) => e.kind === 'bite')) bites++;
  assert.equal(bites, 0, 'a spinner left to sink gets nothing');
  const w = new FishingSession(spot('lake'), 'worm', DAY, 3);
  w.step(DT, { cast: true, reel: 0, strike: false });
  for (let t = 0; t < 1; t += DT) w.step(DT, { cast: t < 0.5, reel: 0, strike: false });
  let seen = false;
  for (let t = 0; t < 300 && !seen; t += DT) seen = w.step(DT, { cast: false, reel: 0, strike: false }).some((e) => e.kind === 'bite');
  assert.ok(seen, 'a worm left alone gets a bite');
});

test('the journal logs species, records and discoveries, and survives a reload', () => {
  let saved: string | null = null;
  const store = { load: () => saved, save: (s: string) => { saved = s; } };
  const j = new Journal(store);
  assert.equal(j.discover('fishing'), true); assert.equal(j.discover('fishing'), false);
  const c = { species: 'walleye', name: 'Walleye', kg: 2, cm: 50, trophy: false, habitat: 'river' as Habitat, released: false, credits: 160, at: 1 };
  assert.deepEqual(j.log(c), { newSpecies: true, record: false });
  assert.deepEqual(j.log({ ...c, kg: 3.1 }), { newSpecies: false, record: true });
  const j2 = new Journal(store);
  assert.equal(j2.data.species.walleye.count, 2); assert.equal(j2.data.species.walleye.bestKg, 3.1);
  assert.equal(j2.pages().find((p) => p.id === 'walleye')!.name, 'Walleye');
  assert.equal(j2.pages().find((p) => p.id === 'muskellunge')!.name, '???');
});
