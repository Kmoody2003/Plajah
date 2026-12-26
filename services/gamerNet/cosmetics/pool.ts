// Pool's part of the locker: cues, cloths, ball sets and table finishes, and what each one asks for. Pure data and rules, no React and no three.js, so the game, the Parlor locker and the
// account route share it. Everything is earned by playing and nothing here changes how a ball rolls. What a match is worth is decided elsewhere: these are looks only.

export type PoolKind = 'cue' | 'cloth' | 'balls' | 'table';
export const POOL_KINDS: ReadonlyArray<[PoolKind, string]> = [['cue', 'Cues'], ['cloth', 'Cloths'], ['balls', 'Ball sets'], ['table', 'Table wood']];
export type PoolNeed = { t: 'start' } | { t: 'lessons'; n: number } | { t: 'stars'; n: number } | { t: 'beat'; who: string } | { t: 'wins'; n: number } | { t: 'online'; n: number };
export interface PoolItem { id: string; kind: PoolKind; name: string; about: string; need: PoolNeed; /** Two or three colours that say what it looks like. */ look: string[] }

/** Lesson and challenge ids (games/pool/src/school.ts; tests keep the two lists the same). */
export const POOL_LESSONS = ['aim', 'ghost', 'stop', 'follow', 'draw', 'pace', 'side', 'bank', 'break', 'rules'] as const;
export const POOL_CHALLENGES = ['c.leave', 'c.long', 'c.rail', 'c.thin', 'c.combo', 'c.bank', 'c.two', 'c.jump', 'c.kick', 'c.break', 'c.three', 'c.six'] as const;
export const POOL_FOES: Record<string, string> = { junie: 'Junie Bell', otis: 'Otis Marsh', carmen: 'Carmen Vale', deacon: 'Deacon Price' };
/** Each of them brings their own cue: beat them and one like it is yours. */
export const FOE_CUE: Record<string, string> = { junie: 'lantern', otis: 'conservatory', carmen: 'chrome', deacon: 'deacon' };

export const POOL_ITEMS: ReadonlyArray<PoolItem> = [
  { id: 'house', kind: 'cue', name: 'House cue', about: 'Maple, ebony points, linen wrap.', need: { t: 'start' }, look: ['#dcb981', '#1c0f0b', '#8e1f22'] },
  { id: 'lantern', kind: 'cue', name: 'Blue Lantern', about: 'Midnight lacquer with gold fans.', need: { t: 'beat', who: 'junie' }, look: ['#e2c793', '#0d2150', '#d4a640'] },
  { id: 'rosewood', kind: 'cue', name: 'Rosewood', about: 'Red wood, pearl points, leather wrap.', need: { t: 'lessons', n: 10 }, look: ['#e0bf8b', '#5b1a16', '#efe8d8'] },
  { id: 'conservatory', kind: 'cue', name: 'Conservatory', about: 'Green stain and brass rings.', need: { t: 'beat', who: 'otis' }, look: ['#e0c08a', '#123d2b', '#c99b45'] },
  { id: 'chrome', kind: 'cue', name: 'Motor City', about: 'Pale ash, graphite and red pinstripes.', need: { t: 'beat', who: 'carmen' }, look: ['#e9d8b4', '#23272d', '#d3281f'] },
  { id: 'deacon', kind: 'cue', name: 'The Deacon', about: 'Black all the way down, gold inlay.', need: { t: 'beat', who: 'deacon' }, look: ['#33281f', '#0b0a0a', '#e3b64f'] },
  { id: 'green', kind: 'cloth', name: 'Green', about: 'The club standard.', need: { t: 'start' }, look: ['#25634c'] },
  { id: 'blue', kind: 'cloth', name: 'Blue', about: 'Tournament blue.', need: { t: 'start' }, look: ['#24598a'] },
  { id: 'wine', kind: 'cloth', name: 'Wine', about: 'Deep red, like the curtains.', need: { t: 'start' }, look: ['#74202f'] },
  { id: 'camel', kind: 'cloth', name: 'Camel', about: 'Warm tan, easy on the eyes.', need: { t: 'stars', n: 6 }, look: ['#8d6a3c'] },
  { id: 'slate', kind: 'cloth', name: 'Slate', about: 'Charcoal grey. The balls glow on it.', need: { t: 'wins', n: 5 }, look: ['#3a4048'] },
  { id: 'violet', kind: 'cloth', name: 'Violet', about: 'Plajah’s own.', need: { t: 'stars', n: 18 }, look: ['#4a2f7d'] },
  { id: 'classic', kind: 'balls', name: 'Classic', about: 'The set everyone knows.', need: { t: 'start' }, look: ['#f2b705', '#1746a8', '#d3281f'] },
  { id: 'tour', kind: 'balls', name: 'Tour', about: 'Brighter colours, thin black number rings.', need: { t: 'lessons', n: 5 }, look: ['#ffd21a', '#ff5fa2', '#19b3a6'] },
  { id: 'marble', kind: 'balls', name: 'Marble', about: 'Veined like polished stone.', need: { t: 'stars', n: 12 }, look: ['#d9a520', '#27509c', '#a52a2a'] },
  { id: 'deco', kind: 'balls', name: 'Deco', about: 'Gold rings, rich dark colours.', need: { t: 'stars', n: 26 }, look: ['#c78f1a', '#12306e', '#d9b25a'] },
  { id: 'walnut', kind: 'table', name: 'Walnut', about: 'As the club built it.', need: { t: 'start' }, look: ['#4a2c1b', '#9e6b35'] },
  { id: 'cherry', kind: 'table', name: 'Cherry', about: 'Red-brown with a pale inlay.', need: { t: 'wins', n: 3 }, look: ['#6d2a19', '#d8b27a'] },
  { id: 'ebony', kind: 'table', name: 'Ebony', about: 'Near black with a brass line.', need: { t: 'wins', n: 12 }, look: ['#17110f', '#c9962f'] },
  { id: 'ash', kind: 'table', name: 'Silver ash', about: 'Cool grey wood. For winners of online matches.', need: { t: 'online', n: 3 }, look: ['#77716a', '#2a2622'] },
];
export const poolItem = (id: string | undefined, kind: PoolKind): PoolItem => POOL_ITEMS.find((i) => i.kind === kind && i.id === id) ?? POOL_ITEMS.find((i) => i.kind === kind)!;

export interface PoolProgress { lessons: string[]; /** Best stars for each challenge. */ stars: Record<string, number>; /** Matches won: by opponent, plus `online`. */ wins: Record<string, number>; worn: Partial<Record<PoolKind, string>>; /** When something was last put on; the newest choice wins across devices. */ at: number }
export const blankPool = (): PoolProgress => ({ lessons: [], stars: {}, wins: {}, worn: {}, at: 0 });
const whole = (v: unknown, max: number): number => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; }, bag = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const FOES = [...Object.keys(POOL_FOES), 'online'];

/** Only what we know, within bounds. */
export function cleanPool(raw: unknown): PoolProgress {
  const o = bag(raw), s = bag(o.stars), w = bag(o.wins), k = bag(o.worn), out = blankPool(); out.lessons = POOL_LESSONS.filter((id) => Array.isArray(o.lessons) && o.lessons.includes(id));
  for (const id of POOL_CHALLENGES) { const n = whole(s[id], 3); if (n) out.stars[id] = n; } for (const id of FOES) { const n = whole(w[id], 100_000); if (n) out.wins[id] = n; } for (const [kind] of POOL_KINDS) if (typeof k[kind] === 'string' && POOL_ITEMS.some((i) => i.kind === kind && i.id === k[kind])) out.worn[kind] = k[kind] as string; out.at = whole(o.at, Number.MAX_SAFE_INTEGER); return out;
}
/** Two devices: progress only grows, and the newest choice of looks is worn. */
export function mergePool(a: unknown, b: unknown): PoolProgress {
  const x = cleanPool(a), y = cleanPool(b), top = (p: Record<string, number>, q: Record<string, number>): Record<string, number> => { const r = { ...p }; for (const [k, n] of Object.entries(q)) r[k] = Math.max(r[k] ?? 0, n); return r; }, last = y.at > x.at ? y : x;
  return cleanPool({ lessons: [...x.lessons, ...y.lessons], stars: top(x.stars, y.stars), wins: top(x.wins, y.wins), worn: last.worn, at: last.at });
}
export const poolStars = (p: PoolProgress): number => Object.values(p.stars).reduce((a, b) => a + b, 0), poolWins = (p: PoolProgress): number => Object.values(p.wins).reduce((a, b) => a + b, 0);
/** How far along: [have, need]. */
export function poolToward(n: PoolNeed, p: PoolProgress): [number, number] { return n.t === 'start' ? [1, 1] : n.t === 'lessons' ? [p.lessons.length, n.n] : n.t === 'stars' ? [poolStars(p), n.n] : n.t === 'beat' ? [p.wins[n.who] ?? 0, 1] : n.t === 'online' ? [p.wins.online ?? 0, n.n] : [poolWins(p), n.n]; }
export const poolOwned = (i: PoolItem, p: PoolProgress): boolean => { const [a, b] = poolToward(i.need, p); return a >= b; };
export function poolAsk(n: PoolNeed): string { return n.t === 'start' ? 'Yours from the start' : n.t === 'lessons' ? (n.n === POOL_LESSONS.length ? 'Finish every lesson' : `Finish ${n.n} lessons`) : n.t === 'stars' ? `Earn ${n.n} challenge stars` : n.t === 'beat' ? `Beat ${POOL_FOES[n.who]}` : n.t === 'online' ? `Win ${n.n} online matches` : `Win ${n.n} matches`; }
/** What is really on the table: something chosen but not earned falls back to the house set. */
export const poolWorn = (p: PoolProgress): Record<PoolKind, PoolItem> => Object.fromEntries(POOL_KINDS.map(([k]) => { const i = poolItem(p.worn[k], k); return [k, poolOwned(i, p) ? i : poolItem(undefined, k)]; })) as Record<PoolKind, PoolItem>;
/** What `after` has that `before` had not. */
export const poolNew = (before: PoolProgress, after: PoolProgress): PoolItem[] => POOL_ITEMS.filter((i) => poolOwned(i, after) && !poolOwned(i, before));
