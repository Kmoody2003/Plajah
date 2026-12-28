// playkit/world/compiler/levelLoader.ts
//
// Playkit's level loader. A level is compiled ahead of time into blocks (blockCodec.ts), one per layer and cell, in a PJPK pack (playkit/stream). The loader brings them in
// around the player, nearest first and a little ahead of where they are heading; a worker opens them; and the game's own code puts them into the world a step at a time,
// inside the frame's allowance. One loader for every version of a game: browser, desktop, phone and headset differ only in the limits handed in.
//
//   const level = await openLevel(pack, { key: BUILT_KEY });            // null: no compiled level, or one made from other data. The game builds the world itself, as before
//   const loader = new LevelLoader(pack, level, [{ name: 'trees', apply(cell, opened) { ... } }], limitsFor(device));
//   each frame:  loader.update(x, z); loader.step(msLeft);
//   behind a curtain:  await loader.near(x, z, 800);                       // everything within 800 m stands
//
// No three.js here.
import { openBlock, type Opened, type OpenReply, type OpenRequest } from './levelWorker';
import type { PlaceSpec } from './placeInstances';

export interface LevelCell { x: number; z: number; /** rows in the block */ n: number }
export interface LevelLayer { cells: Record<string, LevelCell>; /** what the game wants kept with the layer (prototype names, for one) */ info?: Record<string, unknown> }
export interface LevelManifest { schema: 1; gameId: string; level: string; /** fingerprint of the data the level was compiled from */ key: string; /** the files behind the key */ inputs: string[]; /** fingerprint of the code that built it (a warning, not a refusal) */ code?: string; cellSize: number; layers: Record<string, LevelLayer> }
export interface LevelSource { get(path: string): Promise<Uint8Array>; release?(path: string): void; focus?(x: number, z: number): void }

export interface LoaderLimits {
  /** metres round the player to load; Infinity = the whole level in the end */
  reach: number;
  /** cells further than this are taken down again (their layer must have a `drop`); Infinity = never */
  keep: number;
  /** blocks being fetched or opened at the same time */
  ahead: number;
}
/** what a device can hold. A headset or a phone keeps the country near the player; a computer the whole level */
export function limitsFor(d: { phone?: boolean; headset?: boolean; memoryGb?: number }): LoaderLimits {
  if (d.headset) return { reach: 1600, keep: 3600, ahead: 1 };
  if (d.phone || (d.memoryGb ?? 8) < 6) return { reach: 2400, keep: 5200, ahead: 2 };
  return { reach: Infinity, keep: Infinity, ahead: 4 };
}

export interface LayerSink {
  name: string;
  /** have the worker place this layer's copies too */
  place?: PlaceSpec;
  /** 1 = by distance alone; less comes sooner (the far view before the near detail) */
  weight?: number;
  /** put a cell into the world. A generator is run in steps, between which the frame may end */
  apply(cell: LevelCell & { id: string }, opened: Opened): Iterator<unknown> | void;
  drop?(cell: LevelCell & { id: string }): void;
}

export const levelPath = (m: Pick<LevelManifest, 'gameId' | 'level'>, layer: string, cell: string): string => `world/${m.gameId}/${m.level}/${layer}/${cell}.pjwb`;
export const manifestPath = (gameId: string, level: string): string => `world/${gameId}/${level}/level.json`;

/** the level's manifest, or null when there is none or it was compiled from other data than the game was built with */
export async function openLevel(source: LevelSource | null, o: { gameId: string; level: string; key: string }): Promise<LevelManifest | null> {
  if (!source) return null;
  try {
    const m = JSON.parse(new TextDecoder().decode(await source.get(manifestPath(o.gameId, o.level)))) as LevelManifest;
    if (m.schema !== 1 || m.gameId !== o.gameId || m.level !== o.level || !(m.cellSize > 0)) return null;
    if (m.key !== o.key) { console.warn(`[level] ${o.level}: compiled from other data (${m.key} is not ${o.key}); building it here`); return null; }
    return m;
  } catch (e) { console.warn(`[level] ${o.level}: no compiled level`, e); return null; }
}

type State = 'out' | 'coming' | 'open' | 'applying' | 'in' | 'failed';
interface Item { id: string; layer: LayerSink; cell: LevelCell & { id: string }; path: string; state: State; opened?: Opened; job?: Iterator<unknown>; tries: number }

export class LevelLoader {
  private items: Item[] = [];
  private current: Item | null = null;
  private busy = 0;
  private at: [number, number] = [0, 0];
  private last?: { x: number; z: number; t: number };
  private waits: { x: number; z: number; r: number; done: () => void }[] = [];
  private worker?: Worker; private asked = new Map<number, { ok: (o: Opened) => void; no: (e: Error) => void }>(); private nextId = 1;
  private ended = false;
  /** cells that could not be loaded: the game builds those itself */
  readonly failed: { layer: string; cell: LevelCell & { id: string } }[] = [];
  readonly stats = { cells: 0, in: 0, applyMs: 0, longestStepMs: 0, worker: false };

  constructor(private source: LevelSource, private manifest: LevelManifest, layers: LayerSink[], private limits: LoaderLimits = limitsFor({}), o: { worker?: boolean; onFail?: (layer: string, cell: LevelCell & { id: string }) => void } = {}) {
    this.onFail = o.onFail;
    for (const layer of layers) for (const [id, c] of Object.entries(manifest.layers[layer.name]?.cells ?? {})) this.items.push({ id: layer.name + '/' + id, layer, cell: { ...c, id }, path: levelPath(manifest, layer.name, id), state: 'out', tries: 0 });
    this.stats.cells = this.items.length;
    if (o.worker !== false && typeof Worker !== 'undefined') try {
      this.worker = new Worker(new URL('./levelWorker.ts', import.meta.url), { type: 'module', name: 'playkit-level' }); this.stats.worker = true;
      this.worker.onmessage = (e: MessageEvent<OpenReply>) => { const a = this.asked.get(e.data.id); this.asked.delete(e.data.id); if (e.data.opened) a?.ok(e.data.opened); else a?.no(new Error(e.data.error ?? 'could not open the block')); };
      this.worker.onerror = () => { this.worker?.terminate(); this.worker = undefined; this.stats.worker = false; for (const a of this.asked.values()) a.no(new Error('level worker stopped')); this.asked.clear(); };
    } catch { this.worker = undefined; }
  }
  private onFail?: (layer: string, cell: LevelCell & { id: string }) => void;

  /** metres from a place to the cell's square */
  private far(c: LevelCell, x: number, z: number): number { const h = this.manifest.cellSize / 2; return Math.hypot(Math.max(0, Math.abs(c.x - x) - h), Math.max(0, Math.abs(c.z - z) - h)); }

  /** where the player is. Looks two seconds ahead of a moving one; a jump (a restart, a camera cut) is taken as it is */
  update(x: number, z: number, now = performance.now()): void {
    const l = this.last, dt = l ? (now - l.t) / 1000 : 0; this.at = [x, z];
    if (l && dt < 0.2) { if (Math.hypot(x - l.x, z - l.z) > 200) this.last = { x, z, t: now }; } else {
      if (l && dt < 3) { const d = Math.hypot(x - l.x, z - l.z), v = d / dt; if (d > 1 && v < 160) this.at = [x + (x - l.x) / dt * 2, z + (z - l.z) / dt * 2]; }
      this.last = { x, z, t: now };
    }
    this.source.focus?.(x, z); this.pump();
  }

  private rank(i: Item): number { return this.far(i.cell, this.at[0], this.at[1]) * (i.layer.weight ?? 1); }
  /** cells somebody is waiting for come before the player's own surroundings */
  private wanted(i: Item): boolean { return this.waits.some((w) => this.far(i.cell, w.x, w.z) <= w.r); }
  private best(state: State): Item | null {
    let b: Item | null = null, bs = Infinity;
    for (const i of this.items) { if (i.state !== state) continue; const want = this.wanted(i), d = this.rank(i); if (!want && d > this.limits.reach) continue; const s = want ? d - 1e9 : d; if (s < bs) { bs = s; b = i; } }
    return b;
  }

  private pump(): void {
    if (this.ended) return;
    while (this.busy < this.limits.ahead) {
      const i = this.best('out'); if (!i) break;
      i.state = 'coming'; this.busy++;
      void this.source.get(i.path).then((bytes) => this.open(bytes, i.layer.place)).then((o) => { i.opened = o; i.state = 'open'; this.source.release?.(i.path); }, (e) => {
        if (++i.tries < 2) { i.state = 'out'; return; }
        i.state = 'failed'; this.failed.push({ layer: i.layer.name, cell: i.cell }); console.warn('[level] cell not loaded', i.id, e); this.onFail?.(i.layer.name, i.cell);
      }).finally(() => { this.busy--; this.settle(); this.pump(); });
    }
  }
  private open(bytes: Uint8Array, place?: PlaceSpec): Promise<Opened> {
    if (!this.worker) return Promise.resolve().then(() => openBlock(bytes, place));
    const id = this.nextId++, own = bytes.slice();                             // a copy: the bytes may belong to the pack
    return new Promise((ok, no) => { this.asked.set(id, { ok, no }); this.worker!.postMessage({ id, bytes: own, place } satisfies OpenRequest, [own.buffer]); });
  }

  /** put opened cells into the world for up to `ms` (at least one step, so a full frame cannot stop the level for good). Returns the ms used */
  step(ms: number): number {
    if (this.ended) return 0;
    const from = performance.now(); let used = 0;
    do {
      const i = this.current ??= this.best('open'); if (!i) break;
      const t = performance.now();
      try {
        if (i.state === 'open') { i.state = 'applying'; i.job = i.layer.apply(i.cell, i.opened!) ?? undefined; i.opened = undefined; }
        if (!i.job || i.job.next().done) { i.job = undefined; i.state = 'in'; this.stats.in++; this.current = null; this.settle(); }
      } catch (e) { console.error('[level] cell failed', i.id, e); i.job = undefined; i.state = 'failed'; this.failed.push({ layer: i.layer.name, cell: i.cell }); this.current = null; this.settle(); }
      const now = performance.now(); used = now - from; if (now - t > this.stats.longestStepMs) this.stats.longestStepMs = now - t;
    } while (used < ms);
    if (Number.isFinite(this.limits.keep)) this.shed();
    this.stats.applyMs += used; this.pump(); return used;
  }
  private shed(): void {
    for (const i of this.items) if (i.state === 'in' && i.layer.drop && this.far(i.cell, this.at[0], this.at[1]) > this.limits.keep && !this.wanted(i)) { i.layer.drop(i.cell); i.state = 'out'; this.stats.in--; return; }   // one a frame
  }

  private settle(): void {
    for (const w of [...this.waits]) if (this.items.every((i) => i.state === 'in' || i.state === 'failed' || this.far(i.cell, w.x, w.z) > w.r)) { this.waits.splice(this.waits.indexOf(w), 1); w.done(); }
  }
  /** resolves once every cell within r metres of a place stands (or has failed). Whoever waits must keep calling step() */
  near(x: number, z: number, r: number): Promise<void> { return new Promise((done) => { this.waits.push({ x, z, r, done }); this.settle(); this.pump(); }); }
  /** nothing left to load within reach of the player */
  get idle(): boolean { return !this.current && !this.busy && !this.best('out') && !this.best('open'); }
  dispose(): void { this.ended = true; this.worker?.terminate(); this.waits.splice(0).forEach((w) => w.done()); }
}
