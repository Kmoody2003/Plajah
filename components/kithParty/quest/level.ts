/**
 * Kith Quest — level format + builder + the three authored stages.
 * Levels are built with a cursor-based builder (flat / gap / up / down / rise / plat …) rather than
 * hand-typed ASCII, so jump distances and step heights stay inside the movement envelope
 * (see MOVE in sim.ts and the reachability test in tests/kithQuest.test.ts).
 */

export const TILE = 32;

export const T = {
 EMPTY: 0, SOLID: 1, ONEWAY: 2, SLOPE_UP: 3, SLOPE_DOWN: 4, BRICK: 5, BOX: 6, USED: 7, SPIKES: 8, CRUMBLE: 9,
 /** Swimmable water (not solid). Nori swims like a fish; Fenn walks on the surface. */
 WATER: 10,
 /** Solid ice: slippery underfoot (Fenn is sure-footed). */
 ICE: 11,
 /** Molten pool: bounces you out with a sting, like spikes. */
 LAVA: 12,
 /** Cracked stone: solid until a Ground Pound (or Bram's roll) breaks it. Hides the deep routes. */
 CRACKED: 13,
} as const;
export type TileCode = typeof T[keyof typeof T];

export type Biome = 'moss' | 'falls' | 'keep' | 'sunbloom' | 'starwell' | 'lagoon' | 'frost' | 'orchard' | 'dream' | 'ember' | 'cloud' | 'heart';
export type ZoneMood = 'calm' | 'energy' | 'danger';
export type BossKind = 'warden' | 'sovereign' | 'weaver' | 'hush';

export type EntKind =
 | 'mote' | 'seed' | 'petal' | 'spark' | 'checkpoint' | 'goal' | 'spring' | 'boostR' | 'boostL' | 'sign'
 | 'walker' | 'hopper' | 'flyer' | 'turret' | 'thornback' | 'beetle' | 'wisp' | 'briar' | 'sentinel'
 | 'lantern' | 'bashNode' | 'platH' | 'platV' | 'boss'
 /** Route collectibles: Sun Feathers on the sky route, Tide Shells on the deep route; a chest closes each route. */
 | 'feather' | 'shell' | 'chest'
 /** Rising warm air: lifts gliders (data = column height in tiles). */
 | 'updraft';

/** The three ways through a stage. Main = the lantern road, sky = high perches, deep = the hidden under-route. */
export type Route = 'main' | 'sky' | 'deep';
export const ROUTE_INFO: Record<Route, {name: string; token: string; color: string; reward: string}> = {
 main: {name: 'Lantern Road', token: 'Motes', color: '#bff8ff', reward: 'The Lantern Gate'},
 sky: {name: 'Skyward Route', token: 'Sun Feathers', color: '#ffd76a', reward: 'Sky Chest: +1 life and a story page'},
 deep: {name: 'Deep Route', token: 'Tide Shells', color: '#7ff0e0', reward: 'Deep Chest: +5 sparks, a petal and a story page'},
};

export interface EntDef { kind: EntKind; x: number; y: number; data?: number; }

/** What a bloom box gives when opened (indexed by tile index in LevelDef.boxes). */
export type BoxPrize = 'mote' | 'motes5' | 'petal' | 'spark' | 'seed';

export interface LevelDef {
 id: string; name: string; subtitle: string; biome: Biome;
 w: number; h: number; tiles: Uint8Array;
 ents: EntDef[]; signs: string[];
 boxes: Record<number, BoxPrize>;
 start: { x: number; y: number };
 /** Boss arena (tile columns) and identity for stages with a boss. */
 arena?: { c0: number; c1: number };
 bossKind?: BossKind;
 bossName?: string;
 /** Music zones: from column c onward the score plays this mood (see quest/score.ts). */
 moods: { c: number; mood: ZoneMood }[];
 par: number;
 /** Which written score family plays here (0 Glowmoss, 1 Cascade, 2 Lanternkeep). */
 musicTheme?: number;
 /** One storybook line shown on the title card and stage select. */
 story?: string;
 /** Story pages found in the route chests (index by chest data: 1 sky, 2 deep). */
 lore?: Partial<Record<Route, string>>;
}

class Builder {
 t: Uint8Array; ents: EntDef[] = []; signs: string[] = []; boxes: Record<number, BoxPrize> = {};
 x = 0; g: number; start = { x: 64, y: 0 }; moods: { c: number; mood: ZoneMood }[] = [{ c: 0, mood: 'calm' }];
 constructor(public w: number, public h: number, ground: number) { this.t = new Uint8Array(w * h); this.g = ground; }
 set(c: number, r: number, v: number) { if (c >= 0 && c < this.w && r >= 0 && r < this.h) this.t[r * this.w + c] = v; return this; }
 get(c: number, r: number) { return c >= 0 && c < this.w && r >= 0 && r < this.h ? this.t[r * this.w + c] : 0; }
 fill(c0: number, c1: number, r0: number, r1: number, v: number) { for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) this.set(c, r, v); return this; }
 col(c: number, top: number) { for (let r = top; r < this.h; r++) this.set(c, r, T.SOLID); return this; }
 /** Flat ground for n columns at the current height. */
 flat(n: number) { for (let i = 0; i < n; i++) this.col(this.x + i, this.g); this.x += n; return this; }
 gap(n: number) { this.x += n; return this; }
 /** 45° slope rising to the right over n columns. */
 up(n: number) { for (let i = 0; i < n; i++) { this.set(this.x, this.g - 1, T.SLOPE_UP); this.col0(this.x, this.g); this.g--; this.x++; } return this; }
 /** 45° slope falling to the right over n columns. */
 down(n: number) { for (let i = 0; i < n; i++) { this.set(this.x, this.g, T.SLOPE_DOWN); this.col0(this.x, this.g + 1); this.g++; this.x++; } return this; }
 private col0(c: number, top: number) { for (let r = top; r < this.h; r++) this.set(c, r, T.SOLID); }
 /** Change ground height by dh tiles (positive = higher). Next flat() makes the wall/cliff. */
 rise(dh: number) { this.g -= dh; return this; }
 /** Row of tiles `above` tiles over the current ground starting dc columns from the cursor. */
 plat(dc: number, above: number, len: number, code: number = T.ONEWAY) { for (let i = 0; i < len; i++) this.set(this.x + dc + i, this.g - above, code); return this; }
 /** Absolute-column platform at absolute row. */
 platAt(c: number, r: number, len: number, code: number = T.ONEWAY) { for (let i = 0; i < len; i++) this.set(c + i, r, code); return this; }
 box(dc: number, above: number, prize: BoxPrize = 'mote') { const c = this.x + dc, r = this.g - above; this.set(c, r, T.BOX); this.boxes[r * this.w + c] = prize; return this; }
 boxAt(c: number, r: number, prize: BoxPrize = 'mote') { this.set(c, r, T.BOX); this.boxes[r * this.w + c] = prize; return this; }
 /** Entity standing on the ground (or `above` tiles over it), dc columns from the cursor. */
 ent(kind: EntKind, dc: number, above = 0, data?: number) { this.ents.push({ kind, x: (this.x + dc) * TILE + TILE / 2, y: (this.g - above) * TILE, data }); return this; }
 entAt(kind: EntKind, c: number, r: number, data?: number) { this.ents.push({ kind, x: c * TILE + TILE / 2, y: r * TILE, data }); return this; }
 motes(dc: number, above: number, n: number, arc = 0) {
  for (let i = 0; i < n; i++) { const k = n > 1 ? i / (n - 1) : .5; this.ent('mote', dc + i, above + arc * 4 * k * (1 - k)); }
  return this;
 }
 /** Music changes to `mood` from the cursor (+dc columns) onward. */
 mood(mood: ZoneMood, dc = 0) { this.moods.push({ c: this.x + dc, mood }); return this; }
 sign(dc: number, text: string) { this.signs.push(text); return this.ent('sign', dc, 0, this.signs.length - 1); }
 begin(dc: number) { this.start = { x: (this.x + dc) * TILE + TILE / 2, y: this.g * TILE }; return this; }
 /** Fill every EMPTY cell in a rectangle with water. */
 pool(c0: number, c1: number, r0: number, r1: number) { for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) if (this.get(c, r) === T.EMPTY) this.set(c, r, T.WATER); return this; }
 /** A liquid basin of n columns: a pit `depth` tiles deep with a floor, filled with water (or lava) up to `fill` tiles under the rim. */
 basin(n: number, depth: number, liquid: number = T.WATER, fill = 1) {
  const c0 = this.x, floor = this.g + depth;
  for (let i = 0; i < n; i++) this.col(this.x + i, floor);
  for (let i = 0; i < n; i++) for (let r = this.g + fill; r < floor; r++) this.set(this.x + i, r, liquid);
  this.x += n; void c0; return this;
 }
 /** Turn the top `k` ground rows of columns [c0, c1] into another solid (ice, cracked stone). */
 skin(c0: number, c1: number, code: number, k = 1) {
  for (let c = c0; c <= c1; c++) { let r = 0; while (r < this.h && this.get(c, r) !== T.SOLID) r++; for (let i = 0; i < k && r + i < this.h; i++) if (this.get(c, r + i) === T.SOLID) this.set(c, r + i, code); }
  return this;
 }
 /**
  * Sky route over columns [c0, c1]: a spring at c0 launches onto a chain of high perches `above` tiles over the
  * highest ground in the span. Each perch carries a Sun Feather; the last holds the Sky Chest. Returns the perch row.
  */
 sky(c0: number, c1: number, above = 7, opts: {feathers?: number; seed?: boolean; foes?: EntKind[]; spring?: boolean} = {}) {
  let top = this.h;
  for (let c = c0; c <= c1; c++) { let r = 0; while (r < this.h && this.get(c, r) === T.EMPTY) r++; top = Math.min(top, r); }
  const row = top - above, nPerch = Math.max(3, Math.floor((c1 - c0 - 2) / 7));
  if (opts.spring !== false) { let r = 0; while (r < this.h && this.get(c0, r) === T.EMPTY) r++; this.entAt('spring', c0, r); }
  const feathers = opts.feathers ?? 8;
  let placed = 0;
  for (let i = 0; i < nPerch; i++) {
   const pc = c0 + 1 + Math.round(i * (c1 - c0 - 5) / Math.max(1, nPerch - 1)), pr = row + (i % 3 === 1 ? -1 : i % 3 === 2 ? 1 : 0);
   this.platAt(pc, pr, 4);
   const want = Math.round((i + 1) * feathers / nPerch) - placed;
   for (let k = 0; k < want; k++) this.entAt('feather', pc + 1 + (k % 3), pr - 1 - Math.floor(k / 3));
   placed += want;
   if (i === nPerch - 1) this.entAt('chest', pc + 2, pr, 1);
   if (opts.seed && i === Math.floor(nPerch / 2)) this.entAt('seed', pc + 2, pr - 3);
   const foe = opts.foes?.[i % (opts.foes?.length || 1)];
   if (foe && i > 0 && i < nPerch - 1) this.entAt(foe, pc + 2, pr - 3);
  }
  return row;
 }
 /**
  * Flat ground for n columns with the Deep Route carved underneath: a cracked-stone lid at the start
  * (Ground Pound through it), a tunnel `tall` tiles high, Tide Shells along the floor, the Deep Chest and a spring
  * under an open shaft at the far end that throws you back up to the road.
  */
 deep(n: number, opts: {tall?: number; shells?: number; water?: boolean; seed?: boolean; foes?: EntKind[]} = {}) {
  const c0 = this.x, g = this.g, tall = opts.tall ?? 4, top = g + 3, floor = top + tall;
  this.flat(n);
  for (let c = c0; c < c0 + n; c++) this.col(c, g);
  // tunnel
  for (let c = c0 + 2; c < c0 + n - 1; c++) for (let r = top; r < floor; r++) this.set(c, r, opts.water && r > top ? T.WATER : T.EMPTY);
  // entry shaft under a cracked lid
  for (let r = g; r < top; r++) for (const c of [c0 + 2, c0 + 3]) this.set(c, r, r === g ? T.CRACKED : T.EMPTY);
  // exit shaft (open) + spring on the tunnel floor
  for (let r = g; r < top; r++) for (const c of [c0 + n - 3, c0 + n - 2]) this.set(c, r, T.EMPTY);
  this.entAt('spring', c0 + n - 3, floor);
  const shells = opts.shells ?? 8;
  for (let i = 0; i < shells; i++) this.entAt('shell', c0 + 5 + Math.round(i * (n - 11) / Math.max(1, shells - 1)), floor - (i % 2 ? 2 : 1));
  this.entAt('chest', c0 + n - 6, floor, 2);
  if (opts.seed) this.entAt('seed', c0 + Math.floor(n / 2), floor - 1);
  (opts.foes || []).forEach((f, i) => this.entAt(f, c0 + 7 + Math.round((i + .5) * (n - 16) / opts.foes!.length), floor));
  // little stone pillars to hop over so the tunnel isn't just a corridor
  for (let c = c0 + 9; c < c0 + n - 9; c += 9) this.set(c, floor - 1, T.SOLID);
  return { c0, c1: c0 + n - 1, floor };
 }
 /** Pad the rest of the level with a wall so nothing walks off the right edge. */
 close() { for (let c = this.x; c < this.w; c++) this.col(c, 0); return this; }
 /** Trim the unused right edge (keeps a 2-column wall) so the progress bar and camera end at the goal. */
 trimmed() {
  const W = Math.min(this.w, this.x + 2), t = new Uint8Array(W * this.h);
  for (let r = 0; r < this.h; r++) for (let c = 0; c < W; c++) t[r * W + c] = c >= this.x ? T.SOLID : this.t[r * this.w + c];
  // boxes are keyed by tile index: re-key them for the new width
  const boxes: Record<number, BoxPrize> = {};
  for (const k of Object.keys(this.boxes)) { const i = +k, r = Math.floor(i / this.w), c = i % this.w; boxes[r * W + c] = this.boxes[i]; }
  return { w: W, tiles: t, boxes };
 }
}

/* ------------------------------------------------------------------ */
/* Stage 1 — Glowmoss Hollow: the basics, slopes, momentum, springs.   */
/* ------------------------------------------------------------------ */
function glowmoss(): LevelDef {
 const b = new Builder(250, 26, 20);
 b.fill(0, 0, 0, 25, T.SOLID);
 b.x = 1;
 b.begin(3).flat(18);
 b.sign(-15, '← → to run. Press Jump (Space / Z / Ⓐ) — hold it to jump higher.');
 b.motes(-9, 1, 5);
 b.box(-4, 4, 'mote').box(-3, 4, 'motes5').box(-2, 4, 'mote');
 b.ent('walker', -1);
 b.flat(8).sign(-6, 'Land on enemies to bop them. Thistlebugs hate that.');
 b.ent('walker', -2);
 b.gap(3).flat(6).motes(-5, 2, 4, 1);
 b.up(3).flat(5).ent('hopper', -2);
 b.gap(4).flat(10).sign(-9, 'Press X / Ⓧ to lash. Lash lanterns for sparks; Special (C / Ⓨ) spends sparks.');
 b.ent('lantern', -6, 1, 0).ent('lantern', -3, 1, 1);
 b.ent('walker', -1);
 b.box(-8, 4, 'spark').plat(-5, 4, 3).motes(-5, 5, 3);
 // momentum valley
 b.mood('energy').down(4).flat(4).sign(-3, 'Hold ↓ while running to roll — rolling smashes foes and builds speed downhill.');
 b.ent('walker', -1);
 b.flat(6).motes(-6, 1, 6);
 b.up(4).flat(6);
 b.ent('checkpoint', -4);
 b.mood('calm').flat(4).ent('spring', -2).sign(-4, 'Springs! Hold Jump in the air to glide down slowly.');
 b.platAt(b.x - 4, b.g - 9, 5).entAt('seed', b.x - 2, b.g - 9);
 b.motes(-2, 4, 1).motes(-2, 6, 1).motes(-2, 8, 1);
 b.flat(4).gap(5).flat(4);
 b.mood('energy', -3).ent('boostR', -2).sign(-4, 'Boost pads send you flying. Keep moving to build top speed.');
 b.flat(16).motes(-14, 1, 12);
 b.ent('walker', -6).ent('walker', -3);
 b.up(2).flat(6).ent('flyer', -2, 4);
 b.sign(-5, 'Press Jump again in mid-air for a second jump.');
 b.mood('calm').rise(4).flat(8).motes(-6, 1, 4);
 b.ent('hopper', -2);
 b.gap(5).flat(3).gap(5).flat(10);
 b.motes(-16, 3, 3, 1).ent('checkpoint', -7);
 // brick vault with a hidden seed
 b.fill(b.x - 4, b.x - 1, b.g - 4, b.g - 4, T.BRICK);
 b.fill(b.x - 4, b.x - 4, b.g - 3, b.g - 1, T.BRICK).fill(b.x - 1, b.x - 1, b.g - 3, b.g - 1, T.BRICK);
 b.entAt('seed', b.x - 3, b.g - 1).motes(-2, 1, 1).motes(-2, 2, 1);
 b.flat(6).sign(-5, 'Bricks crumble to a lash or a roll. Bloom boxes open from below.');
 b.box(-3, 4, 'petal');
 b.mood('danger').down(3).flat(8).ent('turret', -2).ent('walker', -5);
 b.up(3).flat(4);
 b.mood('energy').gap(3).flat(2).gap(3).flat(2).gap(3).flat(10);
 b.motes(-20, 3, 2).motes(-15, 3, 2);
 b.ent('hopper', -6).ent('hopper', -3);
 b.down(3).flat(10).ent('boostR', -9).motes(-8, 1, 7);
 b.up(5).flat(6).plat(-4, 5, 4);
 b.box(-3, 8, 'seed');
 b.ent('flyer', -2, 5);
 b.mood('calm').flat(12).motes(-10, 1, 3).ent('goal', -4);
 b.close();
 return {
  id: 'glowmoss', name: 'Glowmoss Hollow', subtitle: 'A lantern-lit wood at the edge of the Kithlands.', biome: 'moss',
  w: b.w, h: b.h, tiles: b.t, ents: b.ents, signs: b.signs, boxes: b.boxes, start: b.start, moods: b.moods, par: 150,
 };
}

/* ------------------------------------------------------------------ */
/* Stage 2 — Cascade Spires: wall jumps, dash, bash, moving platforms. */
/* ------------------------------------------------------------------ */
function cascade(): LevelDef {
 const b = new Builder(270, 40, 34);
 b.fill(0, 0, 0, 39, T.SOLID);
 b.x = 1;
 b.begin(3).flat(14).motes(-8, 1, 5);
 b.sign(-12, 'Hug a wall while falling to slide. Press Jump to kick off it.');
 // wall-jump shaft: overhang pillar + cliff
 const pillar = b.x + 2;
 b.flat(6);
 b.fill(pillar, pillar + 1, b.g - 13, b.g - 4, T.SOLID);
 b.motes(1, 4, 1).motes(1, 7, 1).motes(1, 10, 1);
 b.rise(12).flat(10);
 b.ent('checkpoint', -8);
 b.sign(-6, 'Dash (Shift / V / Ⓡ) — one burst per jump. Dash + double jump crosses wide gaps.');
 b.motes(-1, 1, 1);
 b.mood('energy').gap(8).flat(6).motes(-14, 2, 6, 1);
 b.ent('turret', -1);
 b.gap(7).flat(8).ent('walker', -3);
 // waterfall drop with moving platforms
 b.down(4).flat(4);
 const wy = b.g;
 b.gap(18);
 b.entAt('platH', b.x - 15, wy - 1, 3).entAt('platV', b.x - 8, wy - 1, 3);
 b.motes(-15, 3, 3).motes(-8, 6, 1);
 b.mood('calm', 2).flat(8).ent('hopper', -3);
 b.ent('checkpoint', -6);
 b.sign(-4, 'Near a glowing bash lantern or an enemy shot, press Dash to BASH: hold a direction and launch.');
 // bash chasm
 const cy = b.g;
 b.mood('energy').gap(26);
 b.entAt('bashNode', b.x - 22, cy - 4).entAt('bashNode', b.x - 14, cy - 6).entAt('bashNode', b.x - 6, cy - 5);
 b.motes(-18, 7, 3).motes(-10, 8, 3);
 b.entAt('seed', b.x - 14, cy - 10);
 b.flat(10).ent('flyer', -4, 4).ent('walker', -2);
 // turret gallery: bash the spores back
 b.mood('danger').rise(3).flat(4).sign(-3, 'Bash a spore shot to fling it back — and launch yourself the other way.');
 b.flat(12).ent('turret', -2).ent('turret', -8);
 b.platAt(b.x - 10, b.g - 4, 4).motes(-10, 5, 4).box(-5, 8, 'seed');
 b.ent('checkpoint', -12);
 // crumble bridge over spikes
 const sy = b.g;
 b.gap(14);
 for (let c = b.x - 14; c < b.x; c++) { b.set(c, sy + 2, T.SPIKES); b.col(c, sy + 3); }
 b.platAt(b.x - 14, sy, 14, T.CRUMBLE);
 b.motes(-12, 2, 10);
 b.flat(6);
 // second shaft (higher), seed on top ledge
 b.mood('calm');
 const p2 = b.x + 3;
 b.flat(7);
 b.fill(p2, p2, b.g - 15, b.g - 4, T.SOLID);
 b.rise(14).flat(8).ent('checkpoint', -6);
 b.platAt(p2 - 4, b.g - 4, 3).entAt('seed', p2 - 3, b.g - 4);
 b.ent('flyer', -2, 3);
 b.down(4).flat(4).gap(6).flat(3).gap(6).flat(5);
 b.ent('hopper', -2);
 b.mood('energy').down(4).flat(6).ent('boostR', -5).flat(14).motes(-14, 1, 12).ent('walker', -4).ent('walker', -2);
 b.up(3).flat(5).ent('turret', -2);
 b.gap(9).flat(12).motes(-20, 3, 6, 1);
 b.ent('goal', -4);
 b.close();
 return {
  id: 'cascade', name: 'Cascade Spires', subtitle: 'Mist, falling water and stone needles that climb into the clouds.', biome: 'falls',
  w: b.w, h: b.h, tiles: b.t, ents: b.ents, signs: b.signs, boxes: b.boxes, start: b.start, moods: b.moods, par: 210,
 };
}

/* ------------------------------------------------------------------ */
/* Stage 3 — Lanternkeep: candles, thornbacks, the Hollow Warden.      */
/* ------------------------------------------------------------------ */
function lanternkeep(): LevelDef {
 const b = new Builder(240, 26, 20);
 b.fill(0, 0, 0, 25, T.SOLID);
 b.x = 1;
 b.begin(3).flat(16);
 b.sign(-13, 'Thornbacks can’t be bopped. Lash them, roll into them, or throw sparks.');
 for (let i = 0; i < 4; i++) b.ent('lantern', -14 + i * 3, 2, i % 2);
 b.ent('thornback', -2);
 b.flat(6).plat(-5, 3, 4).plat(-2, 6, 4).motes(-2, 7, 4);
 b.gap(4).flat(8).ent('flyer', -4, 4).ent('lantern', -6, 2, 1).ent('lantern', -2, 2, 0);
 // spike corridor with one-way stairs
 const sy = b.g;
 b.mood('danger', -2).gap(12);
 for (let c = b.x - 12; c < b.x; c++) { b.set(c, sy + 1, T.SPIKES); b.col(c, sy + 2); }
 b.platAt(b.x - 11, sy - 2, 3).platAt(b.x - 7, sy - 3, 3).platAt(b.x - 3, sy - 2, 3);
 b.motes(-10, 3, 2).motes(-6, 4, 2).motes(-2, 3, 2);
 b.entAt('seed', b.x - 6, sy - 7);
 b.flat(8).ent('checkpoint', -5).ent('thornback', -2).mood('energy', -6);
 // brick wall
 b.fill(b.x, b.x + 1, b.g - 4, b.g - 1, T.BRICK);
 b.flat(10).ent('lantern', -6, 2, 0).ent('turret', -2);
 b.rise(3).flat(8).ent('hopper', -3).box(-6, 4, 'spark').box(-5, 4, 'petal');
 b.down(3).flat(6).ent('walker', -2);
 b.gap(5).flat(4).gap(5).flat(8);
 b.ent('flyer', -10, 5).ent('flyer', -4, 4);
 b.ent('thornback', -3);
 // high route with a seed
 b.platAt(b.x - 6, b.g - 4, 3).platAt(b.x - 2, b.g - 7, 3).platAt(b.x + 2, b.g - 10, 3).entAt('seed', b.x + 3, b.g - 10);
 b.mood('danger').flat(10).ent('lantern', -6, 2, 1).ent('thornback', -2).sign(-8, 'Something old stirs at the top of the keep…');
 b.rise(2).flat(6).ent('checkpoint', -4);
 b.rise(2).flat(4).ent('turret', -2);
 b.gap(4).flat(6).ent('thornback', -2).ent('lantern', -5, 2, 1);
 b.fill(b.x - 3, b.x - 3, b.g - 1, b.g - 1, T.BRICK);
 b.entAt('seed', b.x - 3, b.g - 1);
 b.flat(6).ent('checkpoint', -3).ent('lantern', -5, 2, 0).ent('lantern', -1, 2, 1);
 // boss arena
 const c0 = b.x;
 b.flat(36);
 const c1 = b.x - 1;
 b.platAt(c0 + 6, b.g - 4, 4).platAt(c1 - 9, b.g - 4, 4).platAt(c0 + 15, b.g - 7, 6);
 b.ent('boss', -18, 6);
 b.ent('lantern', -33, 2, 1).ent('lantern', -3, 2, 0);
 b.close();
 b.fill(c0 - 1, c0 - 1, 0, b.g - 6, T.SOLID);
 return {
  id: 'lanternkeep', name: 'Lanternkeep', subtitle: 'A candlelit fortress where the Hollow Warden keeps the last flame.', biome: 'keep',
  w: b.w, h: b.h, tiles: b.t, ents: b.ents, signs: b.signs, boxes: b.boxes, start: b.start,
  arena: { c0, c1 }, bossKind: 'warden', bossName: 'THE HOLLOW WARDEN', moods: b.moods, par: 240,
 };
}

/* ------------------------------------------------------------------ */
/* Stage 4 — Sunbloom Canopy: golden updrafts, beetles, Gale Sovereign.*/
/* ------------------------------------------------------------------ */
function sunbloom(): LevelDef {
 const b = new Builder(280, 34, 28);
 b.fill(0, 0, 0, 33, T.SOLID);
 b.x = 1;
 b.begin(3).flat(18);
 b.sign(-15, 'Mossback Beetles wear stone-hard shells. Roll (↓) or Lash (X) to crack them open!');
 b.motes(-11, 1, 5).ent('beetle', -3);
 b.up(3).flat(12).ent('briar', -6).box(-4, 4, 'motes5').plat(-9, 4, 4).motes(-9, 5, 3);
 b.mood('energy').gap(4).flat(8).ent('wisp', -3, 5).ent('hopper', -5);
 // sunlit bash gorge with Seed 1 hovering in the updraft canopy
 const cy = b.g;
 b.gap(20);
 b.entAt('bashNode', b.x - 16, cy - 3).entAt('bashNode', b.x - 10, cy - 6).entAt('bashNode', b.x - 4, cy - 4);
 b.motes(-14, 6, 4).entAt('seed', b.x - 10, cy - 10);
 b.flat(12).ent('checkpoint', -9).ent('beetle', -4).ent('lantern', -7, 2, 1);
 // rolling flower hill + spring launch to Seed 2
 b.mood('calm').down(5).flat(4).ent('boostR', -3).flat(18).motes(-16, 1, 10).ent('walker', -6).ent('briar', -3);
 b.up(4).flat(10).ent('spring', -6).plat(-7, 8, 5).ent('seed', -5, 8);
 b.mood('danger').gap(5).flat(10).ent('wisp', -4, 5).ent('flyer', -7, 4).ent('checkpoint', -8);
 b.fill(b.x, b.x + 1, b.g - 4, b.g - 1, T.BRICK);
 b.flat(10).ent('sentinel', -4, 4).ent('lantern', -7, 2, 0);
 // wind gorge with moving raft & crumble bridge over thorns
 const wy = b.g;
 b.gap(16);
 for (let c = b.x - 16; c < b.x; c++) { b.set(c, wy + 2, T.SPIKES); b.col(c, wy + 3); }
 b.entAt('platH', b.x - 14, wy - 1, 3).platAt(b.x - 7, wy - 2, 3, T.CRUMBLE);
 b.motes(-13, 3, 3).motes(-7, 4, 3).boxAt(b.x - 6, wy - 6, 'spark');
 b.flat(10).ent('briar', -6).ent('beetle', -3).plat(-7, 4, 4).plat(-2, 8, 4).ent('seed', 0, 8);
 b.mood('energy').rise(3).flat(8).ent('checkpoint', -5).ent('lantern', -3, 2, 1).ent('lantern', -1, 2, 0).sign(-6, 'The wind gathers at the high shrine. Ready your bash!');
 const c0 = b.x;
 b.flat(36);
 const c1 = b.x - 1;
 b.platAt(c0 + 6, b.g - 4, 4).platAt(c1 - 9, b.g - 4, 4).platAt(c0 + 15, b.g - 7, 6);
 b.ent('boss', -18, 6).ent('bashNode', -31, 5).ent('bashNode', -5, 5);
 b.close();
 b.fill(c0 - 1, c0 - 1, 0, b.g - 6, T.SOLID);
 return {
  id: 'sunbloom', name: 'Sunbloom Canopy', subtitle: 'Gilded sky terraces where the Gale Sovereign rides the summer thermal.', biome: 'sunbloom',
  w: b.w, h: b.h, tiles: b.t, ents: b.ents, signs: b.signs, boxes: b.boxes, start: b.start,
  arena: { c0, c1 }, bossKind: 'sovereign', bossName: 'THE GALE SOVEREIGN', moods: b.moods, par: 245,
 };
}

/* ------------------------------------------------------------------ */
/* Stage 5 — Starwell Sanctuary: crystal depths, sentinels, Umbra Weaver. */
/* ------------------------------------------------------------------ */
function starwell(): LevelDef {
 const b = new Builder(285, 36, 30);
 b.fill(0, 0, 0, 35, T.SOLID);
 b.x = 1;
 b.begin(3).flat(14);
 b.sign(-11, 'Starwell Sanctuary — Bash crystal bolts back at Astral Sentinels and the Umbra Weaver.');
 b.motes(-9, 1, 5).ent('wisp', -3, 5);
 b.flat(8).ent('briar', -5).ent('sentinel', -2, 4);
 // wall-jump crystal chimney up to Seed 1
 const pillar = b.x + 2;
 b.flat(7);
 b.fill(pillar, pillar + 1, b.g - 13, b.g - 4, T.SOLID);
 b.motes(1, 4, 1).motes(1, 7, 1).motes(1, 10, 1);
 b.rise(12).flat(10).ent('checkpoint', -7);
 b.platAt(pillar - 4, b.g - 4, 3).entAt('seed', pillar - 3, b.g - 4);
 b.mood('energy').down(4).flat(6).ent('boostR', -5).flat(16).motes(-14, 1, 10).ent('beetle', -6).ent('thornback', -2);
 // crystal basin bash cascade
 const cy = b.g;
 b.gap(22);
 for (let c = b.x - 22; c < b.x; c++) { b.set(c, cy + 2, T.SPIKES); b.col(c, cy + 3); }
 b.entAt('bashNode', b.x - 18, cy - 4).entAt('bashNode', b.x - 11, cy - 6).entAt('bashNode', b.x - 4, cy - 4);
 b.platAt(b.x - 13, cy - 2, 4).motes(-12, 5, 4);
 b.flat(10).ent('checkpoint', -7).ent('lantern', -4, 2, 1).ent('wisp', -2, 5);
 b.mood('danger').gap(5).flat(6).ent('briar', -3).box(-3, 5, 'seed');
 b.down(3).flat(10).ent('sentinel', -3, 4).ent('beetle', -7).plat(-8, 4, 4).motes(-8, 5, 4);
 b.fill(b.x, b.x + 1, b.g - 4, b.g - 1, T.BRICK);
 b.flat(10).ent('hopper', -6).ent('turret', -2).box(-5, 4, 'spark').box(-4, 4, 'petal');
 // moving sanctuary lifts + Seed 3 above
 const sy = b.g;
 b.gap(16);
 b.entAt('platH', b.x - 13, sy - 1, 3).entAt('platV', b.x - 6, sy - 2, 3);
 b.platAt(b.x - 7, sy - 9, 4).entAt('seed', b.x - 5, sy - 9);
 b.mood('calm').flat(10).ent('checkpoint', -7).ent('lantern', -5, 2, 0).ent('lantern', -3, 2, 1).ent('lantern', -1, 2, 0).sign(-6, 'Beyond this threshold waits the Umbra Weaver. Rekindle the final star!');
 b.mood('danger');
 const c0 = b.x;
 b.flat(38);
 const c1 = b.x - 1;
 b.platAt(c0 + 6, b.g - 4, 4).platAt(c1 - 9, b.g - 4, 4).platAt(c0 + 16, b.g - 8, 6);
 b.ent('boss', -19, 6).ent('lantern', -34, 2, 1).ent('lantern', -4, 2, 0).ent('bashNode', -19, 10);
 b.close();
 b.fill(c0 - 1, c0 - 1, 0, b.g - 6, T.SOLID);
 return {
  id: 'starwell', name: 'Starwell Sanctuary', subtitle: 'A sunken crystal abbey where the Umbra Weaver guards the sleeping stars.', biome: 'starwell',
  w: b.w, h: b.h, tiles: b.t, ents: b.ents, signs: b.signs, boxes: b.boxes, start: b.start,
  arena: { c0, c1 }, bossKind: 'weaver', bossName: 'THE UMBRA WEAVER', moods: b.moods, par: 255,
 };
}


/* ================================================================== */
/* Worlds 6–12 — every stage has three ways through:                   */
/*   the Lantern Road (main), the Skyward Route (springs to high        */
/*   perches, Sun Feathers, Sky Chest) and the Deep Route (Ground Pound */
/*   a cracked lid, Tide Shells, Deep Chest). One Star Seed per route.  */
/* ================================================================== */
const POUND_SIGN = 'Cracked stone hides the Deep Route. Ground Pound through it: hold ↓ and press Dash in the air.';
function out(b: Builder, base: Omit<LevelDef, 'w' | 'h' | 'tiles' | 'ents' | 'signs' | 'boxes' | 'start' | 'moods'>): LevelDef {
 b.flat(10); // run-out after the Lantern Gate so a flying finish still lands on it
 const t = b.trimmed();
 return { ...base, w: t.w, h: b.h, tiles: t.tiles, ents: b.ents, signs: b.signs, boxes: t.boxes, start: b.start, moods: b.moods };
}

/* Stage 6 — Tidepearl Lagoon: swimming, coral bash lanterns, rafts. */
function lagoon(): LevelDef {
 const b = new Builder(340, 34, 22);
 b.fill(0, 0, 0, 33, T.SOLID);
 b.x = 1;
 b.begin(3).flat(16);
 b.sign(-13, 'Tidepearl Lagoon! Dive in and tap Jump to swim. Jump at the surface to leap back out. Nori swims like a fish.');
 b.motes(-9, 1, 5);
 b.basin(9, 5).motes(-7, -2, 5);
 b.flat(8).ent('hopper', -3).box(-5, 4, 'motes5');
 const sky0 = b.x + 1;
 b.flat(10).ent('walker', -3).sign(-8, 'A spring! It throws you up to the Skyward Route. Sun Feathers wait up there.');
 b.mood('energy').basin(14, 6).motes(-12, -3, 6, 1);
 b.entAt('flyer', b.x - 7, b.g - 3);
 b.flat(10).ent('checkpoint', -7);
 b.sky(sky0, b.x - 2, 7, { seed: true, foes: ['flyer'] });
 b.mood('calm').flat(5).sign(-3, POUND_SIGN);
 b.deep(46, { water: true, seed: true, foes: ['flyer', 'flyer'] });
 b.ent('walker', -32).ent('hopper', -20).motes(-40, 1, 6).motes(-16, 1, 4).ent('lantern', -26, 2, 1);
 b.flat(8).ent('checkpoint', -5).sign(-3, 'Bash the coral lanterns to skip across, or swim the long way round.');
 const cy = b.g;
 b.mood('energy').basin(22, 7);
 b.entAt('bashNode', b.x - 18, cy - 3).entAt('bashNode', b.x - 11, cy - 5).entAt('bashNode', b.x - 4, cy - 3);
 b.motes(-18, 5, 3).motes(-11, 7, 3).motes(-20, -4, 8);
 b.flat(10).ent('turret', -2).ent('walker', -6);
 const ry = b.g;
 b.basin(16, 5);
 b.mood('danger', -16).entAt('platH', b.x - 12, ry - 1, 3).entAt('platV', b.x - 5, ry - 1, 2).motes(-12, 3, 4);
 b.mood('calm').flat(12).ent('checkpoint', -9).ent('hopper', -4).box(-6, 4, 'seed').box(-5, 4, 'petal');
 b.mood('energy').ent('boostR', -2).flat(16).motes(-14, 1, 10).ent('walker', -5);
 b.basin(5, 4).up(3).flat(6).ent('flyer', -3, 4);
 b.down(3).flat(14).motes(-12, 1, 4).ent('goal', -4);
 return out(b, {
  id: 'lagoon', name: 'Tidepearl Lagoon', subtitle: 'Warm shallows, coral lanterns and pearl-light under the waves.', biome: 'lagoon', par: 230, musicTheme: 1,
  story: 'The tide carried the second shard of the Heartflame into the lagoon. The pearl-fish have been guarding it, glowing softly so it never feels alone.',
  lore: { sky: 'Story page: the gulls say the Hush is not a monster at all — just a quiet so lonely it forgot how to listen.', deep: 'Story page: under the lagoon, the oldest pearl hums the first lullaby the Kith ever learned.' },
 });
}

/* Stage 7 — Frostfern Peaks: ice, crumbling ice bridges, a chimney climb. */
function frost(): LevelDef {
 const b = new Builder(340, 34, 22);
 b.fill(0, 0, 0, 33, T.SOLID);
 b.x = 1;
 b.begin(3).flat(14);
 b.sign(-11, 'Frostfern Peaks. Ice is slippery — ease off early to stop. Fenn never slips.');
 b.motes(-8, 1, 5);
 const i0 = b.x; b.flat(12); b.skin(i0, b.x - 1, T.ICE);
 b.ent('walker', -3).motes(-10, 1, 6);
 b.up(3).flat(5).down(3);
 const sky0 = b.x + 1;
 b.flat(8).ent('beetle', -3);
 b.mood('energy').gap(4).flat(6);
 b.skin(b.x - 6, b.x - 1, T.ICE);
 b.gap(4).flat(10).ent('checkpoint', -7);
 b.sky(sky0, b.x - 2, 7, { seed: true, foes: ['wisp'] });
 const sy = b.g;
 b.mood('danger').gap(12);
 for (let c = b.x - 12; c < b.x; c++) { b.set(c, sy + 2, T.SPIKES); b.col(c, sy + 3); }
 b.platAt(b.x - 12, sy, 12, T.CRUMBLE);
 b.motes(-10, 2, 8);
 b.mood('calm').flat(6).sign(-4, POUND_SIGN);
 b.deep(44, { seed: true, foes: ['walker', 'beetle'] });
 b.ent('briar', -30).ent('walker', -16).motes(-38, 1, 6).ent('lantern', -24, 2, 0);
 b.flat(8).ent('checkpoint', -5);
 const pillar = b.x + 2;
 b.flat(7);
 b.fill(pillar, pillar + 1, b.g - 13, b.g - 4, T.SOLID);
 b.motes(1, 4, 1).motes(1, 7, 1).motes(1, 10, 1);
 b.rise(12).flat(10).ent('checkpoint', -7);
 b.platAt(pillar - 4, b.g - 4, 3).entAt('seed', pillar - 3, b.g - 4);
 b.ent('wisp', -3, 5);
 b.mood('energy').down(4).flat(6);
 b.skin(b.x - 6, b.x - 1, T.ICE);
 b.ent('boostR', -5).flat(16).motes(-14, 1, 10).ent('beetle', -5);
 b.down(4).flat(6).gap(4).flat(4).gap(4).flat(10).ent('hopper', -4);
 b.mood('calm').down(4).flat(12).ent('goal', -4);
 return out(b, {
  id: 'frost', name: 'Frostfern Peaks', subtitle: 'Glittering ice slopes under a ribbon of aurora.', biome: 'frost', par: 240, musicTheme: 1,
  story: 'High in the peaks the Hush has frozen the lantern-bells mid-ring. Every icicle still holds a note, waiting for a warm paw to set it free.',
  lore: { sky: 'Story page: the aurora is the sky remembering every lantern ever lit. It shines brightest for the ones still lost.', deep: 'Story page: Fenn was born on the coldest night of the year, and laughed so warmly the snow forgot to bite.' },
 });
}

/* Stage 8 — Clockwork Orchard: gear lifts, boost lanes, brick vaults. */
function orchard(): LevelDef {
 const b = new Builder(340, 34, 22);
 b.fill(0, 0, 0, 33, T.SOLID);
 b.x = 1;
 b.begin(3).flat(14);
 b.sign(-11, 'The Clockwork Orchard. Ride the brass gear-lifts. Tavi can lash a lantern to grapple straight to it.');
 b.motes(-8, 1, 5).box(-4, 4, 'motes5');
 const sky0 = b.x + 1;
 b.flat(10).ent('walker', -4).box(-6, 4, 'spark');
 const ly = b.g;
 b.gap(14);
 b.entAt('platH', b.x - 11, ly - 1, 3).motes(-11, 3, 4);
 b.flat(10).ent('hopper', -3).ent('checkpoint', -7);
 b.sky(sky0, b.x - 2, 7, { seed: true, foes: ['flyer'] });
 b.fill(b.x - 4, b.x - 1, b.g - 4, b.g - 4, T.BRICK);
 b.mood('energy').flat(4).ent('boostR', -2).flat(18).motes(-16, 1, 12).ent('walker', -8).ent('walker', -4);
 b.up(3).flat(4).sign(-3, 'Bash from lantern to lantern across the chasm.');
 const cy = b.g;
 b.gap(18);
 b.entAt('bashNode', b.x - 14, cy - 3).entAt('bashNode', b.x - 8, cy - 5).entAt('bashNode', b.x - 3, cy - 3);
 b.motes(-14, 6, 3).motes(-8, 8, 2);
 b.flat(8).ent('checkpoint', -5);
 b.mood('calm').down(3).flat(4).sign(-2, POUND_SIGN);
 b.deep(48, { seed: true, foes: ['walker', 'hopper'] });
 b.ent('turret', -28).ent('walker', -14).motes(-40, 1, 6).box(-22, 4, 'petal');
 b.flat(6).ent('checkpoint', -4);
 b.entAt('platV', b.x - 2, b.g - 1, 4);
 b.mood('danger').rise(4).flat(10).ent('turret', -2);
 // brick vault with a Star Seed
 b.fill(b.x - 8, b.x - 5, b.g - 4, b.g - 4, T.BRICK);
 b.fill(b.x - 8, b.x - 8, b.g - 3, b.g - 1, T.BRICK).fill(b.x - 5, b.x - 5, b.g - 3, b.g - 1, T.BRICK);
 b.entAt('seed', b.x - 7, b.g - 1);
 b.mood('energy').down(4).flat(4).gap(4).flat(3).gap(4).flat(10).ent('hopper', -3).ent('flyer', -6, 4);
 b.mood('calm').flat(10).motes(-8, 1, 4).ent('goal', -4);
 return out(b, {
  id: 'orchard', name: 'Clockwork Orchard', subtitle: 'Brass gears hum between blossom trees that tick like clocks.', biome: 'orchard', par: 230, musicTheme: 0,
  story: 'Tavi’s grandmother built the orchard so the blossoms would always open on time. Without the Heartflame the gears have slowed to a sleepy tick.',
  lore: { sky: 'Story page: every blossom here is a tiny clock. When they all chime together, the orchard sings the hour.', deep: 'Story page: the root cellar keeps one spare gear for every Kith, just in case a friend ever needs fixing.' },
 });
}

/* Stage 9 — Dreamtide Marsh: bog pools, lily crumble pads, wisps, moon bridges. */
function dream(): LevelDef {
 const b = new Builder(340, 34, 22);
 b.fill(0, 0, 0, 33, T.SOLID);
 b.x = 1;
 b.begin(3).flat(14);
 b.sign(-11, 'Dreamtide Marsh. Lily pads sink if you linger. Luma’s moon hop hangs in the air a little longer.');
 b.motes(-8, 1, 5).ent('wisp', -3, 5);
 const ly = b.g;
 b.basin(12, 4);
 b.platAt(b.x - 10, ly, 2, T.CRUMBLE).platAt(b.x - 5, ly, 2, T.CRUMBLE).motes(-10, 2, 2).motes(-5, 2, 2);
 const sky0 = b.x + 1;
 b.flat(10).ent('walker', -3);
 b.mood('danger').basin(12, 4);
 b.platAt(b.x - 9, ly, 2, T.CRUMBLE).platAt(b.x - 4, ly, 2, T.CRUMBLE);
 b.flat(10).ent('checkpoint', -7).ent('sentinel', -3, 4);
 b.sky(sky0, b.x - 2, 8, { seed: true, foes: ['wisp'] });
 b.mood('calm').flat(6).sign(-4, POUND_SIGN);
 b.deep(46, { water: true, seed: true, foes: ['flyer'] });
 b.ent('briar', -30).ent('wisp', -18, 5).motes(-40, 1, 6).ent('lantern', -24, 2, 1);
 b.flat(8).ent('checkpoint', -5).sign(-3, 'Bash across the moon-lanterns — or wade through the bog below.');
 const cy = b.g;
 b.mood('energy').basin(24, 5);
 b.entAt('bashNode', b.x - 20, cy - 3).entAt('bashNode', b.x - 13, cy - 6).entAt('bashNode', b.x - 6, cy - 3);
 b.motes(-20, 6, 3).motes(-13, 9, 3).motes(-22, -3, 10);
 b.flat(10).ent('hopper', -4).ent('briar', -7);
 b.box(-6, 4, 'seed');
 b.mood('danger').up(3).flat(8).ent('sentinel', -4, 4).ent('thornback', -2);
 b.down(3).basin(6, 4).flat(8).ent('wisp', -4, 5);
 b.mood('calm').flat(12).motes(-10, 1, 5).ent('checkpoint', -10).ent('goal', -4);
 return out(b, {
  id: 'dream', name: 'Dreamtide Marsh', subtitle: 'A moonlit bog where the will-o’-wisps dream out loud.', biome: 'dream', par: 245, musicTheme: 0,
  story: 'Every dream the Kithlands ever had drifts down into this marsh. The Hush has made them forget the way home, so they wander as wisps.',
  lore: { sky: 'Story page: Luma reads the moon like a storybook. Tonight it says: “the Heartflame is not gone, only sleeping.”', deep: 'Story page: sunk in the bog lies a lantern no one has ever lit. Some say it is waiting for the bravest wish.' },
 });
}

/* Stage 10 — Emberforge Caldera: lava pools, heat updrafts, turrets and thornbacks. */
function ember(): LevelDef {
 const b = new Builder(340, 34, 22);
 b.fill(0, 0, 0, 33, T.SOLID);
 b.x = 1;
 b.begin(3).flat(14);
 b.sign(-11, 'Emberforge Caldera. Lava stings and bounces you out. Hold Jump over the heat vents to ride the warm air.');
 b.motes(-8, 1, 5);
 b.basin(3, 4, T.LAVA, 2).flat(8).ent('walker', -3);
 b.basin(4, 4, T.LAVA, 2).flat(6);
 const sky0 = b.x + 1;
 b.flat(10).ent('thornback', -3).ent('lantern', -7, 2, 0);
 b.mood('danger').basin(16, 6, T.LAVA, 3);
 for (const dc of [-14, -9, -4]) b.entAt('updraft', b.x + dc, b.g + 3, 9);
 b.fill(b.x - 11, b.x - 11, b.g + 2, b.g + 6, T.SOLID).fill(b.x - 6, b.x - 6, b.g + 2, b.g + 6, T.SOLID);
 b.motes(-14, 4, 3).motes(-9, 6, 3).motes(-4, 4, 3);
 b.mood('calm').flat(10).ent('checkpoint', -7);
 b.sky(sky0, b.x - 2, 7, { seed: true, foes: ['flyer'] });
 b.flat(4).ent('turret', -2);
 b.mood('energy').basin(3, 4, T.LAVA, 2).flat(4).basin(3, 4, T.LAVA, 2).flat(8).ent('walker', -3).ent('walker', -6);
 const sy = b.g;
 b.gap(12);
 for (let c = b.x - 12; c < b.x; c++) { b.set(c, sy + 3, T.LAVA); b.set(c, sy + 4, T.LAVA); b.col(c, sy + 5); }
 b.platAt(b.x - 12, sy, 12, T.CRUMBLE);
 b.motes(-10, 2, 8);
 b.mood('calm').flat(6).sign(-4, POUND_SIGN);
 b.deep(46, { seed: true, foes: ['beetle', 'walker'] });
 b.ent('thornback', -30).ent('turret', -18).motes(-40, 1, 6);
 b.flat(8).ent('checkpoint', -5);
 b.fill(b.x, b.x + 1, b.g - 4, b.g - 1, T.BRICK);
 b.mood('energy').flat(10).ent('hopper', -3).box(-6, 4, 'seed').box(-5, 4, 'petal');
 b.basin(16, 6, T.LAVA, 3);
 for (const dc of [-14, -9, -4]) b.entAt('updraft', b.x + dc, b.g + 3, 9);
 b.motes(-14, 5, 3).motes(-4, 5, 3);
 b.flat(8).ent('turret', -2).ent('thornback', -5);
 b.mood('calm').flat(12).motes(-10, 1, 5).ent('checkpoint', -10).ent('goal', -4);
 return out(b, {
  id: 'ember', name: 'Emberforge Caldera', subtitle: 'A smithy-volcano where the lantern-glass was first poured.', biome: 'ember', par: 250, musicTheme: 2,
  story: 'Every lantern on the road was blown from glass in this forge. The forge-fire still burns — but without the Heartflame it has forgotten who it was warming.',
  lore: { sky: 'Story page: Tutto flew here once as a chick, singed a feather, and decided it looked rather grand. That is why Tutto’s wings are the colour of embers.', deep: 'Story page: Bram’s grandfather carried the anvil down here on his back. It took him a week, and he hummed the whole way.' },
 });
}

/* Stage 11 — Cloudharp Heights: cloud bridges, updrafts over open sky, springs. */
function cloud(): LevelDef {
 const b = new Builder(340, 34, 22);
 b.fill(0, 0, 0, 33, T.SOLID);
 b.x = 1;
 b.begin(3).flat(14);
 b.sign(-11, 'Cloudharp Heights. The wind strings sing when you ride them — hold Jump in the updrafts to rise.');
 b.motes(-8, 1, 5).ent('flyer', -4, 4);
 b.gap(5);
 b.entAt('updraft', b.x - 3, b.h - 1, 14);
 b.flat(8).ent('walker', -3);
 const sky0 = b.x + 1;
 b.flat(8).ent('hopper', -3);
 b.mood('energy').gap(9);
 b.entAt('updraft', b.x - 7, b.h - 1, 14).entAt('updraft', b.x - 3, b.h - 1, 14);
 b.motes(-8, 4, 6, 2);
 b.flat(10).ent('checkpoint', -7);
 b.sky(sky0, b.x - 2, 8, { seed: true, foes: ['flyer', 'wisp'] });
 b.up(3).flat(4).ent('spring', -2).plat(-2, 8, 6).motes(-1, 9, 4);
 b.flat(6).ent('wisp', -3, 5);
 b.down(3).flat(4).sign(-2, POUND_SIGN);
 b.mood('calm').deep(46, { seed: true, foes: ['walker', 'hopper'] });
 b.ent('flyer', -30, 4).ent('walker', -16).motes(-40, 1, 6);
 b.flat(8).ent('checkpoint', -5);
 const py = b.g;
 b.mood('energy').gap(16);
 b.entAt('platH', b.x - 13, py - 1, 3).entAt('updraft', b.x - 5, b.h - 1, 14).motes(-13, 3, 4);
 b.mood('danger', -10).flat(10).ent('turret', -2).box(-6, 4, 'seed').box(-5, 4, 'spark');
 b.gap(4).flat(4).gap(4).flat(10).ent('flyer', -6, 4).ent('hopper', -3);
 b.mood('calm').flat(12).motes(-10, 1, 5).ent('checkpoint', -10).ent('goal', -4);
 return out(b, {
  id: 'cloud', name: 'Cloudharp Heights', subtitle: 'Cloud bridges strung like harp strings above the world.', biome: 'cloud', par: 235, musicTheme: 1,
  story: 'Pippa says the clouds up here are made of every celebration that ever floated away. The wind plays them like a harp — when it remembers to.',
  lore: { sky: 'Story page: at the very top of the sky there is a door. Nobody has opened it. Everybody has knocked.', deep: 'Story page: Zippi once raced a thunderstorm across these clouds. The storm says it was a tie. Zippi disagrees.' },
 });
}

/* Stage 12 — The Heartflame: everything you've learned, then the Hush. */
function heart(): LevelDef {
 const b = new Builder(360, 34, 22);
 b.fill(0, 0, 0, 33, T.SOLID);
 b.x = 1;
 b.begin(3).flat(14);
 b.sign(-11, 'The Heartflame. Every road you walked leads here. Light it again.');
 for (let i = 0; i < 4; i++) b.ent('lantern', -13 + i * 3, 2, i % 2);
 b.basin(8, 5).motes(-6, -2, 4);
 const sky0 = b.x + 1;
 b.flat(10).ent('thornback', -3);
 b.mood('energy').basin(4, 4, T.LAVA, 2);
 const i0 = b.x; b.flat(10); b.skin(i0, b.x - 1, T.ICE); b.ent('beetle', -4);
 const cy = b.g;
 b.gap(16);
 b.entAt('bashNode', b.x - 12, cy - 4).entAt('bashNode', b.x - 5, cy - 5).motes(-12, 7, 3);
 b.flat(10).ent('checkpoint', -7);
 b.sky(sky0, b.x - 2, 8, { seed: true, foes: ['wisp', 'flyer'] });
 b.mood('danger').flat(6).sign(-4, POUND_SIGN);
 b.deep(46, { water: true, seed: true, foes: ['flyer', 'flyer'] });
 b.ent('sentinel', -30, 4).ent('thornback', -16).motes(-40, 1, 6);
 b.flat(8).ent('checkpoint', -5);
 b.mood('energy').basin(14, 6, T.LAVA, 3);
 for (const dc of [-12, -6]) b.entAt('updraft', b.x + dc, b.g + 3, 9);
 b.motes(-12, 5, 3).motes(-6, 5, 3);
 b.flat(10).ent('turret', -2).box(-6, 4, 'seed').box(-5, 4, 'petal');
 b.rise(2).flat(6).ent('checkpoint', -4).ent('lantern', -5, 2, 1).ent('lantern', -2, 2, 0);
 b.mood('danger').sign(0, 'The Hush is waiting. It is only lonely — but it will not let go of the light without a fight.');
 const c0 = b.x;
 b.flat(38);
 const c1 = b.x - 1;
 b.platAt(c0 + 6, b.g - 4, 4).platAt(c1 - 9, b.g - 4, 4).platAt(c0 + 16, b.g - 8, 6);
 b.ent('boss', -19, 6).ent('lantern', -34, 2, 1).ent('lantern', -4, 2, 0).ent('bashNode', -31, 6).ent('bashNode', -6, 6);
 b.fill(c0 - 1, c0 - 1, 0, b.g - 6, T.SOLID);
 return out(b, {
  id: 'heart', name: 'The Heartflame', subtitle: 'The great lantern at the end of the road, and the quiet that swallowed it.', biome: 'heart', par: 300, musicTheme: 2,
  arena: { c0, c1 }, bossKind: 'hush', bossName: 'THE HUSH',
  story: 'At the end of the Lantern Road the Heartflame waits under a hush so deep that even the stars hold their breath. Bring every light you found.',
  lore: { sky: 'Story page: the Hush was once the silence between two notes of a lullaby. Silence is not bad — it only needs the music back.', deep: 'Story page: when the Heartflame burns, every Kith can hear every other Kith, no matter how far apart they wander.' },
 });
}

export const LEVELS: (() => LevelDef)[] = [glowmoss, cascade, lanternkeep, sunbloom, starwell, lagoon, frost, orchard, dream, ember, cloud, heart];
export const LEVEL_INFO = [
 { id: 'glowmoss', name: 'Glowmoss Hollow', subtitle: 'Run, jump, roll and glide through a lantern-lit wood.', biome: 'moss' as Biome },
 { id: 'cascade', name: 'Cascade Spires', subtitle: 'Wall jumps, dashes and bash lanterns over the falls.', biome: 'falls' as Biome },
 { id: 'lanternkeep', name: 'Lanternkeep', subtitle: 'A candlelit fortress and the Hollow Warden.', biome: 'keep' as Biome },
 { id: 'sunbloom', name: 'Sunbloom Canopy', subtitle: 'Gilded sky terraces, wind gorges and the Gale Sovereign.', biome: 'sunbloom' as Biome },
 { id: 'starwell', name: 'Starwell Sanctuary', subtitle: 'Crystal depths, astral guardians and the Umbra Weaver.', biome: 'starwell' as Biome },
 { id: 'lagoon', name: 'Tidepearl Lagoon', subtitle: 'Swim the shallows, bash the coral lanterns, dive the flooded grotto.', biome: 'lagoon' as Biome },
 { id: 'frost', name: 'Frostfern Peaks', subtitle: 'Slippery ice, crumbling bridges and an aurora climb.', biome: 'frost' as Biome },
 { id: 'orchard', name: 'Clockwork Orchard', subtitle: 'Gear-lifts, boost lanes and blossom canopies.', biome: 'orchard' as Biome },
 { id: 'dream', name: 'Dreamtide Marsh', subtitle: 'Sinking lily pads, wandering wisps and moon-lanterns.', biome: 'dream' as Biome },
 { id: 'ember', name: 'Emberforge Caldera', subtitle: 'Lava pools, heat vents to glide on and the old forge.', biome: 'ember' as Biome },
 { id: 'cloud', name: 'Cloudharp Heights', subtitle: 'Updrafts over open sky and cloud bridges that sing.', biome: 'cloud' as Biome },
 { id: 'heart', name: 'The Heartflame', subtitle: 'Everything you learned — then the Hush.', biome: 'heart' as Biome },
];
/** Worlds group the stages on the select screen. */
export const WORLDS = [
 { name: 'The Lantern Road', stages: [0, 1, 2, 3, 4] },
 { name: 'Beyond the Lanterns', stages: [5, 6, 7, 8, 9, 10, 11] },
];
export const buildLevel = (i: number) => LEVELS[Math.max(0, Math.min(LEVELS.length - 1, i))]();

export const tileAt = (L: LevelDef, c: number, r: number) => (c < 0 || c >= L.w) ? T.SOLID : (r < 0 || r >= L.h) ? T.EMPTY : L.tiles[r * L.w + c];

/** Music zone at a pixel x (last marker at or before that column). */
export function moodAt(L: LevelDef, x: number): ZoneMood {
 const c = Math.floor(x / TILE);
 let m: ZoneMood = 'calm';
 for (const z of L.moods) if (z.c <= c) m = z.mood;
 return m;
}
