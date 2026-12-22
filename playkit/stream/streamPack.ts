// playkit/stream/streamPack.ts
//
// Browser runtime for PJPK packs (see packFormat.ts). Every playkit game gets this through openStream() +
// installStream(): the game keeps asking for the web paths it always used and never knows a pack exists.
//
//   open      1 request: stream.json (index). Entries already in the hash cache are served from disk at once.
//   boot      the boot lane as 1-3 byte ranges (or a range the page's inline script already started), read as a
//             stream; each entry resolves the moment its last byte lands and its hash checks out.
//   play      get(path) batches for one tick, coalesces neighbours into large ranges, max N in flight.
//   follow    focus(x, z) re-orders background streaming so the cells around the player come next.
//   frame     frame(ms) from the game loop: background streaming yields while frames run over budget,
//             so streaming never costs the player frame time.
//   update    a new build only fetches entries whose content hash changed (hash-keyed persistent cache).
//
// Reliability: every range has a stall timeout and retries with backoff; every entry is SHA-256 checked (network
// and cache) before the game sees it; a failed entry rejects and installStream() loads the loose file instead;
// repeated failures, a missing pack or an edge that ignores Range on a big pack switch the pack off (degraded):
// from then on every load goes to the loose files, exactly as without a pack. Same bytes either way: the pack
// never changes what the game renders.

import {
  Codec, validatePointer, coalesce, entryFromTuple, laneOrder, packPath, type PackEntry, type PackPointer,
} from './packFormat';

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface StreamOptions {
  fetch?: FetchFn;
  /** CacheStorage bucket for verified entries, keyed by hash; null disables persistence */
  cacheName?: string | null;
  maxInFlight?: number;
  /** ms to collect get() calls before issuing ranges */
  batchMs?: number;
  /** boot lanes over 4 MB are split into this many parallel ranges at entry boundaries (lossy / high-latency links) */
  bootStripes?: number;
  /** Stop eager loading at the last complete entry inside this wire budget. */
  eagerBytes?: number;
  /** stream every lane in priority order after boot (default true); false = on-demand only (metered networks) */
  background?: boolean;
  /** Maximum decoded bytes to speculatively fetch per session. Demand loads are exempt. */
  backgroundBytes?: number;
  /** Soft ceiling for retained decoded file bytes, independent of GPU memory. */
  residentBytes?: number;
  /** SHA-256 check every entry before use (default true) */
  verify?: boolean;
  /** abort a range when no byte arrives for this long (default 10 s) */
  stallMs?: number;
  /** attempts per range (default 3) */
  retries?: number;
  /** if the edge ignores Range, accept a full-body reply only for packs up to this size (default 24 MB) */
  maxFullBody?: number;
  /** failed ranges before the whole pack is switched off (default 4) */
  maxFailures?: number;
  /** background streaming pauses while the frame-time average is above this (ms; default 0 = no gate) */
  frameBudgetMs?: number;
  onProgress?: (p: StreamProgress) => void;
}

export interface StreamProgress {
  bootBytes: number; bootLoaded: number;
  totalBytes: number; loaded: number;
  requests: number; cacheHits: number;
  retries: number; failures: number;
  /** entries rejected for bad bytes (hash, size or gzip) */
  hashErrors: number;
  degraded: boolean;
}

interface Slot {
  entry: PackEntry;
  raw?: Uint8Array;
  checked?: boolean;
  checking?: Promise<void>;
  inflight?: boolean;
  failed?: boolean;
  promise: Promise<Uint8Array>;
  resolve(b: Uint8Array): void;
  reject(e: unknown): void;
  done: boolean;
}

/** A boot-lane fetch the page started before the engine loaded (see bootPrefetchScript()). */
export interface BootPrefetch { controller?: AbortController; start: number; end: number; response: Promise<Response> }

const CACHE_ORIGIN = 'https://pjpk.plajah.local/';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class StreamPack {
  readonly pointer: PackPointer;
  readonly packUrl: string;
  private byPath = new Map<string, Slot>();
  private queue = new Set<Slot>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight = 0;
  private focusAt: [number, number] | undefined;
  private onDrop = new Set<(path: string) => void>();
  onRelease(fn: (path: string) => void) {
    this.onDrop.add(fn);
    return () => this.onDrop.delete(fn);
  }
  private lru = new Map<Slot, number>();
  private retained = 0;
  private evictions = 0;
  private lastFocus?: { x: number; z: number; time: number };
  get residency() { return { bytes: this.retained, files: this.lru.size, evictions: this.evictions }; }

  private touch(slot: Slot) {
    if (!slot.raw) return;
    if (!this.lru.delete(slot)) this.retained += slot.raw.byteLength;
    this.lru.set(slot, slot.raw.byteLength);
  }

  private released = new WeakSet<Slot>();
  private signalIdle?: () => void;
  private bgRunning = false;
  private bgPaused = false;
  private frameEma = 0;
  private fetchFn: FetchFn;
  private cache: Cache | null = null;
  private opts: Required<Omit<StreamOptions, 'fetch' | 'onProgress' | 'cacheName'>> & Pick<StreamOptions, 'onProgress'>;
  readonly progress: StreamProgress;

  constructor(pointer: PackPointer, pointerUrl: string, opts: StreamOptions = {}) {
    this.pointer = pointer;
    this.packUrl = new URL(pointer.pack, pointerUrl).href;
    this.fetchFn = opts.fetch ?? ((i, init) => fetch(i, init));
    this.opts = {
      residentBytes: Math.max(0, opts.residentBytes ?? Infinity),
      eagerBytes: opts.eagerBytes ?? Infinity,
      maxInFlight: opts.maxInFlight ?? 4, batchMs: opts.batchMs ?? 4, bootStripes: opts.bootStripes ?? 3,
      backgroundBytes: opts.backgroundBytes ?? Infinity, background: opts.background ?? true, verify: opts.verify ?? true, stallMs: opts.stallMs ?? 10_000,
      retries: Math.max(1, opts.retries ?? 3), maxFullBody: opts.maxFullBody ?? 24 * 1024 * 1024,
      maxFailures: opts.maxFailures ?? 4, frameBudgetMs: opts.frameBudgetMs ?? 0, onProgress: opts.onProgress,
    };
    const boot = pointer.lanes.find((l) => l.kind === 'boot');
    const limit = (boot?.start ?? 0) + this.opts.eagerBytes;
    const eagerEnd = !boot || boot.end <= limit ? boot?.end : pointer.entries.reduce((end, t) =>
      pointer.lanes[t[6]] === boot && t[1] + t[2] <= limit ? Math.max(end, t[1] + t[2]) : end, boot.start);
    this.progress = {
      bootBytes: boot ? eagerEnd! - boot.start : 0, bootLoaded: 0,
      totalBytes: pointer.entries.reduce((s, t) => s + t[2], 0), loaded: 0, requests: 0, cacheHits: 0,
      retries: 0, failures: 0, hashErrors: 0, degraded: false,
    };
    for (const t of pointer.entries) {
      const entry = entryFromTuple(t);
      this.byPath.set(entry.path, this.newSlot(entry));
    }
  }

  private newSlot(entry: PackEntry): Slot {
    let resolve!: (b: Uint8Array) => void, reject!: (e: unknown) => void;
    const promise = new Promise<Uint8Array>((res, rej) => { resolve = res; reject = rej; });
    promise.catch(() => { /* surfaced through get() */ });
    return { entry, promise, resolve, reject, done: false };
  }

  get degraded(): boolean { return this.progress.degraded; }
  /** true when the pack will serve this path (false once degraded or after the entry failed: load the loose file) */
  has(url: string): boolean {
    if (this.progress.degraded) return false;
    const s = this.byPath.get(packPath(url));
    return !!s && !s.failed;
  }
  entry(url: string): PackEntry | undefined { return this.byPath.get(packPath(url))?.entry; }
  isReady(url: string): boolean { return !!this.byPath.get(packPath(url))?.done; }
  /** bytes already here, without asking the network for them (sync; for URL modifiers) */
  peek(url: string): Uint8Array | undefined { return this.byPath.get(packPath(url))?.raw; }
  /** paths of the boot lane, in pack order */
  bootPaths(): string[] {
    const li = this.pointer.lanes.findIndex((l) => l.kind === 'boot');
    return [...this.byPath.values()].filter((s) => s.entry.lane === li && s.entry.offset + s.entry.stored <= this.pointer.lanes[li].start + this.progress.bootBytes).sort((a, b) => a.entry.offset - b.entry.offset).map((s) => s.entry.path);
  }

  /** Drops a consumed entry's bytes from memory (GPU has them now); a later get() re-reads from cache or edge. */
  release(url: string) {
    const p = packPath(url);
    const s = this.byPath.get(p);
    if (!s || !s.done) return;
    if (this.lru.delete(s)) this.retained -= s.raw!.byteLength;
    const fresh = this.newSlot(s.entry);
    this.released.add(fresh);
    this.byPath.set(p, fresh);
    for (const fn of this.onDrop) fn(p);
  }

  async attachCache(name: string | null | undefined) {
    if (!name || typeof caches === 'undefined') return;
    try { this.cache = await caches.open(name); } catch { this.cache = null; }
  }

  /** Bytes of a packed file, raw (decoded, verified). Rejects for paths not in the pack or that failed. */
  get(url: string): Promise<Uint8Array> {
    const slot = this.byPath.get(packPath(url));
    if (!slot) return Promise.reject(new Error(`not in pack: ${url}`));
    if (this.progress.degraded && !slot.done) return Promise.reject(new Error('pack degraded'));
    if (!slot.done && !slot.failed && !slot.inflight) {
      if (this.cache && !slot.checked) {
        void this.checkCache(slot).then(() => {
          if (!slot.done && !slot.failed) this.enqueue(slot);
        });
      } else this.enqueue(slot);
    }
    if (slot.done) this.touch(slot);
    return slot.promise;
  }

  /** Moves streaming priority to the cells around a world position. */
  focus(x: number, z: number, time = performance.now()) {
    const last = this.lastFocus;
    this.lastFocus = { x, z, time };
    this.focusAt = [x, z];
    if (!last) return;
    const dt = (time - last.time) / 1000;
    const dx = x - last.x, dz = z - last.z;
    const distance = Math.hypot(dx, dz);
    // Ignore camera cuts and long pauses. Look up to two seconds or one cell ahead.
    if (dt < 0.05 || dt > 2 || distance < 1 || distance > 140 * dt) return;
    const lead = Math.min(2 / dt, (this.pointer.cellSize || 256) / distance);
    this.focusAt = [x + dx * lead, z + dz * lead];
  }

  /** Feed the frame time (ms) every frame: background streaming yields while frames run over budget. */
  frame(ms: number) { this.frameEma = this.frameEma ? this.frameEma * 0.9 + ms * 0.1 : ms; }
  /** Hold / release background streaming (e.g. pause during a race start countdown). On-demand gets still run. */
  pauseBackground(on: boolean) { this.bgPaused = on; }

  private checkCache(slot: Slot): Promise<void> {
    return slot.checking ??= this.readCache(slot);
  }

  private async readCache(slot: Slot): Promise<void> {
    const key = CACHE_ORIGIN + slot.entry.hash;
    try {
      const r = await this.cache!.match(key);
      if (!r || slot.done) return;
      const b = new Uint8Array(await r.arrayBuffer());
      if (b.byteLength !== slot.entry.raw || (this.opts.verify && !(await hashOk(b, slot.entry.hash)))) {
        this.progress.hashErrors++;
        await this.cache!.delete(key);
        return;
      }
      if (!slot.done && !slot.failed) {
        this.settle(slot, b, false);
        this.progress.cacheHits++;
      }
    } catch { /* Disk error is a cache miss. */ }
    finally { slot.checked = true; }
  }

  /** Only boot assets block startup. Bound concurrent disk reads and hash jobs. */
  async warmFromCache(): Promise<number> {
    if (!this.cache) return 0;
    const before = this.progress.cacheHits;
    const slots = this.bootPaths().map(p => this.byPath.get(p)!);
    let next = 0;
    const worker = async () => {
      while (next < slots.length) await this.checkCache(slots[next++]);
    };
    await Promise.all(Array.from({ length: Math.min(8, slots.length) }, worker));
    return this.progress.cacheHits - before;
  }

  /**
   * Streams the boot lane. Each entry resolves as soon as its bytes have arrived (and verified), so the game's
   * loaders decode while the tail of the lane is still on the wire. If most of boot is cached, only the missing
   * entries are fetched. `prefetch`: a range the page started before the engine loaded (kept if it matches).
   */
  async boot(prefetch?: BootPrefetch | null): Promise<void> {
    const laneIdx = this.pointer.lanes.findIndex((l) => l.kind === 'boot');
    if (laneIdx < 0 || this.progress.degraded) return;
    const start = this.pointer.lanes[laneIdx].start;
    const lane = { start, end: start + this.progress.bootBytes };
    const slots = this.bootPaths().map(p => this.byPath.get(p)!);
    if (!slots.length || prefetch?.end !== lane.end) prefetch?.controller?.abort();
    const missing = slots.filter((s) => !s.done);
    this.progress.bootLoaded = slots.reduce((a, s) => a + (s.done ? s.entry.stored : 0), 0);
    if (missing.length) {
      const missBytes = missing.reduce((a, s) => a + s.entry.stored, 0);
      if (prefetch && prefetch.start === lane.start && prefetch.end <= lane.end && prefetch.end > prefetch.start) {
        // the page already asked for the lane (or its first part): use it, then fetch the rest; failures retry below
        const covered = missing.filter((s) => s.entry.offset + s.entry.stored <= prefetch.end);
        const rest = missing.filter((s) => s.entry.offset + s.entry.stored > prefetch.end);
        for (const slot of covered) slot.inflight = true;
        this.progress.requests++;
        const restP = rest.length ? Promise.allSettled(rest.map((s) => this.get(s.entry.path))) : Promise.resolve([]);
        try { await this.consume(prefetch.response, prefetch.start, prefetch.end, covered, true, prefetch.controller); }
        catch { /* Retry missing assets below. */ }
        finally { for (const slot of covered) slot.inflight = false; }
        const left = covered.filter((s) => !s.done && !s.failed);
        if (left.length) await Promise.allSettled(left.map((s) => this.get(s.entry.path)));
        await restP;
      } else if (missBytes < (lane.end - lane.start) * 0.6) {
        await Promise.allSettled(missing.map((s) => this.get(s.entry.path)));
      } else {
        const stripes = (lane.end - lane.start) > 4 * 1024 * 1024 ? Math.max(1, this.opts.bootStripes) : 1;
        await Promise.all(stripe(missing, stripes).map((g) =>
          this.streamRange(g[0].entry.offset, g[g.length - 1].entry.offset + g[g.length - 1].entry.stored, g, true)));
      }
    }
    if (this.cache && slots.every(s => s.done)) {
      try { localStorage.setItem('pjpk:boot:' + this.pointer.gameId, this.pointer.build); } catch { /* optional hint */ }
    }
    if (this.opts.background) void this.runBackground();
  }

  private enqueue(slot: Slot) {
    if (slot.inflight) return;
    this.queue.add(slot);
    if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.pump(); }, this.opts.batchMs);
  }

  private pump() {
    if (this.inFlight >= this.opts.maxInFlight || !this.queue.size) return;
    const wanted = [...this.queue].filter((s) => !s.done && !s.inflight && !s.failed);
    this.queue.clear();
    if (this.progress.degraded) { for (const s of wanted) s.reject(new Error('pack degraded')); return; }
    for (const r of coalesce(wanted.map((s) => s.entry))) {
      const slots = r.entries.map((e) => this.byPath.get(e.path)!);
      if (this.inFlight >= this.opts.maxInFlight) { slots.forEach((s) => this.queue.add(s)); continue; }
      void this.streamRange(r.start, r.end, slots, false);
    }
  }

  /** One range with retries; slots still missing after the last attempt fail (the game falls back to loose files). */
  private async streamRange(start: number, end: number, slots: Slot[], isBoot: boolean): Promise<void> {
    this.inFlight++;
    for (const s of slots) { s.inflight = true; this.queue.delete(s); }
    try {
      for (let attempt = 0; attempt < this.opts.retries && !this.progress.degraded; attempt++) {
        const left = slots.filter((s) => !s.done && !s.failed);
        if (!left.length) return;
        if (attempt > 0) { this.progress.retries++; await sleep(250 * 2 ** attempt); }
        // after a partial read, only re-ask for what is still missing
        const from = Math.min(...left.map((s) => s.entry.offset));
        const to = Math.max(...left.map((s) => s.entry.offset + s.entry.stored));
        const ctl = new AbortController();
        this.progress.requests++;
        try {
          const res = this.fetchFn(this.packUrl, { headers: { Range: `bytes=${from}-${to - 1}` }, signal: ctl.signal });
          await this.consume(res, from, to, left, isBoot, ctl);
        } catch (e) {
          if ((e as Error)?.name === 'PackGone') { this.degrade(String((e as Error).message)); break; }
          /* retry */
        }
      }
      const failed = slots.filter((s) => !s.done && !s.failed);
      if (failed.length) {
        this.progress.failures++;
        for (const s of failed) { s.failed = true; s.reject(new Error(`stream failed: ${s.entry.path}`)); }
        if (this.progress.failures >= this.opts.maxFailures) this.degrade('too many failed ranges');
      }
    } finally {
      for (const s of slots) s.inflight = false;
      this.inFlight--;
      if (this.queue.size) this.pump();
      if (!this.inFlight && !this.queue.size) {
        this.signalIdle?.();
        this.signalIdle = undefined;
      }
    }
  }

  /** Reads a range response as a stream and settles entries as their bytes complete. Throws on stall / bad reply. */
  private async consume(resP: Promise<Response>, start: number, end: number, slots: Slot[], isBoot: boolean, ctl?: AbortController): Promise<void> {
    let stall: ReturnType<typeof setTimeout> | undefined;
    const arm = () => { if (stall) clearTimeout(stall); stall = setTimeout(() => ctl?.abort(), this.opts.stallMs); };
    arm();
    try {
      const res = await resP;
      if (res.status === 404 || res.status === 410 || res.status === 416) throw named('PackGone', `pack ${res.status}`);
      if (!res.ok) throw new Error(`pack ${res.status}`);
      let base = start, total = end - start;
      if (res.status !== 206) {
        // the edge ignored Range: acceptable only for a small pack (dev servers); never pull a 200 MB pack
        if (this.pointer.bytes > this.opts.maxFullBody) { ctl?.abort(); throw named('PackGone', 'edge ignores Range'); }
        base = 0; total = this.pointer.bytes;
        slots = [...this.byPath.values()].filter((s) => !s.done && !s.failed);
      } else {
        const cr = res.headers.get('Content-Range');
        const m = cr && /bytes (\d+)-(\d+)\//.exec(cr);
        if (m && (Number(m[1]) !== start || Number(m[2]) !== end - 1)) throw new Error(`range mismatch ${cr}`);
      }
      const buf = new Uint8Array(total);
      let cursor = 0;
      const pending = [...slots].sort((a, b) => a.entry.offset - b.entry.offset);
      let got = 0;
      const settles: Promise<void>[] = [];
      const flush = () => {
        while (cursor < pending.length && pending[cursor].entry.offset + pending[cursor].entry.stored - base <= got) {
          const s = pending[cursor++];
          const o = s.entry.offset - base;
          settles.push(this.decodeAndSettle(s, buf.subarray(o, o + s.entry.stored)));
        }
      };
      const reader = res.body?.getReader();
      if (reader) {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          arm();
          if (got + value.byteLength > total) throw new Error('reply longer than range');
          buf.set(value, got); got += value.byteLength;
          this.progress.loaded += value.byteLength;
          if (isBoot) this.progress.bootLoaded += value.byteLength;
          this.opts.onProgress?.(this.progress);
          flush();
        }
      } else {
        const all = new Uint8Array(await res.arrayBuffer());
        buf.set(all.subarray(0, total)); got = Math.min(all.byteLength, total); this.progress.loaded += got;
        flush();
      }
      await Promise.all(settles);
      if (got < total) throw new Error(`short read ${got}/${total}`);
    } finally {
      if (stall) clearTimeout(stall);
    }
  }

  private async decodeAndSettle(slot: Slot, stored: Uint8Array) {
    if (slot.done) return;
    try {
      const raw = slot.entry.codec === Codec.Gzip ? await gunzip(stored) : stored.slice();
      if (raw.byteLength !== slot.entry.raw) throw new Error('size mismatch');
      if (this.opts.verify && !(await hashOk(raw, slot.entry.hash))) { this.progress.hashErrors++; return; } // left missing: retried
      this.settle(slot, raw, true);
    } catch { this.progress.hashErrors++; /* bad bytes (gzip or size): left missing, the range retry asks again */ }
  }

  private settle(slot: Slot, raw: Uint8Array, persist: boolean) {
    if (slot.done) return;
    slot.done = true;
    slot.raw = raw;
    slot.resolve(raw);
    this.touch(slot);
    while (this.retained > this.opts.residentBytes && this.lru.size) {
      const oldest = this.lru.keys().next().value!;
      this.release(oldest.entry.path);
      this.evictions++;
    }
    if (persist && this.cache) {
      const body = raw as Uint8Array<ArrayBuffer>;
      void this.cache.put(CACHE_ORIGIN + slot.entry.hash, new Response(body)).catch(() => { /* quota: fine, the edge has it */ });
    }
  }

  private degrade(why: string) {
    if (this.progress.degraded) return;
    this.progress.degraded = true;
    console.warn(`[stream] ${this.pointer.gameId}: pack off (${why}); loading loose files`);
    for (const s of this.byPath.values()) if (!s.done) { s.failed = true; s.reject(new Error(`pack degraded: ${why}`)); }
  }

  /** Streams the remaining lanes, nearest cells to the focus first, yielding while frames run over budget. */
  private async runBackground() {
    if (this.bgRunning) return;
    this.bgRunning = true;
    try {
      let remaining = this.opts.backgroundBytes;
      const doneLanes = new Set<number>();
      while (!this.progress.degraded && remaining > 0) {
        // frame-time gate: never compete with a struggling frame
        while (this.bgPaused || this.queue.size || this.inFlight || (this.opts.frameBudgetMs > 0 && this.frameEma > this.opts.frameBudgetMs)) {
          if (this.degraded) return;
          if (this.inFlight) await new Promise<void>(resolve => { this.signalIdle = resolve; });
          else await sleep(this.queue.size ? 10 : 100);
        }
        const order = laneOrder(this.pointer.lanes, this.focusAt).filter((i) => this.pointer.lanes[i].kind !== 'boot' && !doneLanes.has(i));
        if (!order.length) break;
        const li = order[0];
        const slots = [...this.byPath.values()].filter((s) => s.entry.lane === li && !s.done && !s.failed && !this.released.has(s) && !s.inflight)
          .sort((a, b) => a.entry.offset - b.entry.offset);
        if (!slots.length) { doneLanes.add(li); continue; }
        // one ~2 MB slice at a time so a focus change or a slow frame takes effect quickly
        let bytes = 0; const take: Slot[] = [];
        for (const s of slots) {
          if (s.entry.raw > remaining) continue;
          take.push(s);
          remaining -= s.entry.raw;
          bytes += s.entry.stored;
          if (bytes >= 2 * 1024 * 1024) break;
        }
        if (!take.length) { doneLanes.add(li); continue; }
        await Promise.allSettled(take.map((s) => this.get(s.entry.path)));
      }
    } finally { this.bgRunning = false; }
  }
}

function named(name: string, message: string): Error { const e = new Error(message); e.name = name; return e; }

/** Splits offset-sorted slots into k contiguous groups of roughly equal bytes. */
function stripe(slots: Slot[], k: number): Slot[][] {
  const sorted = [...slots].sort((a, b) => a.entry.offset - b.entry.offset);
  const total = sorted.reduce((s, x) => s + x.entry.stored, 0);
  const out: Slot[][] = [[]];
  let acc = 0;
  for (const s of sorted) {
    if (acc >= (total / k) * out.length && out.length < k && out[out.length - 1].length) out.push([]);
    out[out.length - 1].push(s); acc += s.entry.stored;
  }
  return out;
}

async function hashOk(b: Uint8Array, hex: string): Promise<boolean> {
  if (!globalThis.crypto?.subtle) return true; // insecure context (plain http on a LAN IP): size check only
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>));
  let h = '';
  for (let i = 0; i < hex.length / 2; i++) h += d[i].toString(16).padStart(2, '0');
  return h === hex;
}

async function gunzip(b: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('gzip');
  const out = new Response(new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/**
 * Opens a game's stream pack. Resolves null (the game loads loose files exactly as before) when there is no pack
 * or it cannot be read. `pointerResponse`: a stream.json fetch the page already started.
 */
export async function openStream(pointerUrl: string, opts: StreamOptions = {}, pointerResponse?: Promise<Response> | null): Promise<StreamPack | null> {
  const f = opts.fetch ?? ((i: string, init?: RequestInit) => fetch(i, init));
  try {
    const r = await (pointerResponse ?? f(pointerUrl, { cache: 'no-cache' }));
    if (!r.ok) return null;
    const p = await r.json() as PackPointer;
    if (p?.schema !== 1 || !Array.isArray(p.entries) || !Array.isArray(p.lanes) || validatePointer(p).length) return null;
    const pack = new StreamPack(p, new URL(pointerUrl, typeof location !== 'undefined' ? location.href : 'http://localhost/').href, opts);
    await pack.attachCache(opts.cacheName === undefined ? 'plajah-pjpk-v1' : opts.cacheName);
    await pack.warmFromCache();
    return pack;
  } catch (e) {
    console.warn('[stream] no pack, loose files', e);
    return null;
  }
}

const MIME: Record<string, string> = {
  json: 'application/json', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', ktx2: 'image/ktx2',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav', wasm: 'application/wasm',
  js: 'text/javascript', hdr: 'application/octet-stream',
};
/** Content type from the bytes first (packs may store a pixel-identical WebP under a .png path), then the extension. */
export function mimeFor(path: string, b?: Uint8Array): string {
  if (b && b.length >= 12) {
    if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  }
  return MIME[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream';
}

type LoadingManagerLike = { setURLModifier(fn?: (url: string) => string): unknown };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ImageLoaderLike = { prototype: { load: (...args: any[]) => unknown } };

export interface InstallStreamOptions {
  /** THREE.DefaultLoadingManager: URL modifier for loaders that resolve URLs themselves */
  manager?: LoadingManagerLike;
  /** THREE.ImageLoader: <img> texture loads wait for the pack's bytes instead of downloading the loose file too */
  imageLoader?: ImageLoaderLike;
  /** a URL modifier already installed (the HQ package resolver), applied first */
  prevModifier?: (u: string) => string;
  /** hook HTMLImageElement.src so every <img> load (new Image(), any three build) uses the pack (default true) */
  images?: boolean;
  /** while the pack is still opening, only loads under this path wait for it (default '/games/') */
  scope?: string;
}

/**
 * Routes the page's loads through the pack: fetch() for anything packed, three's ImageLoader for <img> textures
 * (served from a blob URL of the verified bytes), and the loading manager's URL modifier as a last resort.
 * Any pack failure falls through to the original request. Call after the package resolver (native HQ packages
 * still win). Returns an uninstall function.
 */
export function installStream(packOrReady: StreamPack | Promise<StreamPack | null>, o: InstallStreamOptions = {}): () => void {
  // The hook can go in before the pack is open (module start): loads under `scope` wait for the pointer
  // (normally already in flight from the inline prefetch), then take the pack or the loose file.
  let pack: StreamPack | null = packOrReady instanceof StreamPack ? packOrReady : null;
  let settledPack = !!pack;
  const ready: Promise<StreamPack | null> = Promise.resolve(packOrReady).then((p) => p, () => null)
    .then((p) => { pack = p; settledPack = true; return p; });
  const scope = o.scope ?? '/games/';
  const inScope = (u: string) => { try { return new URL(u, location.href).pathname.startsWith(scope); } catch { return false; } };
  /** resolves the pack when this url is packed, null when it should load as a loose file */
  const route = (u: string): StreamPack | null | Promise<StreamPack | null> => {
    if (!sameOrigin(u)) return null;
    if (settledPack) return pack && pack.has(u) ? pack : null;
    if (!inScope(u)) return null;
    return ready.then((p) => (p && p.has(u) ? p : null));
  };
  const blobs = new Map<string, string>();
  let detached = false;
  let unsubscribe: (() => boolean) | undefined;
  void ready.then(p => {
    if (detached || !p) return;
    unsubscribe = p.onRelease(path => {
      const url = blobs.get(path);
      if (!url) return;
      blobs.delete(path);
      URL.revokeObjectURL(url);
    });
  });
  const blobFor = (p: string, b: Uint8Array) => {
    let url = blobs.get(p);
    if (!url) { url = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: mimeFor(p, b) })); blobs.set(p, url); }
    return url;
  };
  const { manager, prevModifier, imageLoader } = o;
  manager?.setURLModifier((u) => {
    const v = prevModifier ? prevModifier(u) : u;
    if (v !== u || !sameOrigin(u) || !pack || !pack.has(u)) return v;
    const b = pack.peek(u);
    return b ? blobFor(packPath(u), b) : u;
  });
  const origLoad = imageLoader?.prototype.load;
  if (imageLoader && origLoad) {
    imageLoader.prototype.load = function (this: unknown, url: string, onLoad?: (img: unknown) => void, onProgress?: unknown, onError?: (e: unknown) => void) {
      const r = typeof url === 'string' && !url.startsWith('blob:') && !url.startsWith('data:') ? route(url) : null;
      if (!r) return origLoad.call(this, url, onLoad, onProgress, onError);
      const p = packPath(url);
      void Promise.resolve(r).then((pk) => (pk ? pk.get(url) : Promise.reject(new Error('loose')))).then(
        (b) => origLoad.call(this, blobFor(p, b), onLoad, onProgress, onError),
        () => origLoad.call(this, url, onLoad, onProgress, onError),
      );
      return undefined;
    };
  }
  const orig = window.fetch;
  const bound = orig.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined;
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : request?.url;
    const cache = init?.cache ?? request?.cache;
    const method = init?.method ?? request?.method ?? 'GET';
    const noCache = cache === 'no-store' || cache === 'reload';
    const r = url && !noCache && method === 'GET' && !new Headers(init?.headers ?? request?.headers).has('Range')
      && !(init?.signal ?? request?.signal)?.aborted ? route(url) : null;
    if (r && url) {
      return Promise.resolve(r).then((pk) => {
        if (!pk) return bound(input as RequestInfo, init);
        return pk.get(url).then(
          (b) => new Response(b as Uint8Array<ArrayBuffer>, { status: 200, headers: { 'Content-Type': mimeFor(packPath(url), b), 'X-Plajah-Stream': pk.pointer.build } }),
          () => bound(input as RequestInfo, init),
        );
      });
    }
    return bound(input as RequestInfo, init);
  }) as typeof fetch;
  const imgDesc = o.images !== false && typeof HTMLImageElement !== 'undefined'
    ? Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src') : undefined;
  if (imgDesc?.set && imgDesc.get) {
    const set = imgDesc.set, get = imgDesc.get;
    const pending = new WeakMap<HTMLImageElement, symbol>();
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      configurable: true, enumerable: imgDesc.enumerable,
      get() { return get.call(this); },
      set(v: string) {
        pending.delete(this);
        const r = typeof v === 'string' && !v.startsWith('blob:') && !v.startsWith('data:') ? route(v) : null;
        if (!r) { set.call(this, v); return; }
        const p = packPath(v);
        const now = r instanceof StreamPack ? r.peek(v) : undefined;
        if (now) { set.call(this, blobFor(p, now)); return; }
        const token = Symbol();
        pending.set(this, token);
        void Promise.resolve(r).then((pk) => (pk ? pk.get(v) : Promise.reject(new Error('loose')))).then(
          (b) => { if (pending.get(this) === token) set.call(this, detached ? v : blobFor(p, b)); },
          () => { if (pending.get(this) === token) set.call(this, v); },
        );
      },
    });
  }
  return () => {
    detached = true;
    unsubscribe?.();
    window.fetch = orig;
    if (imgDesc) Object.defineProperty(HTMLImageElement.prototype, 'src', imgDesc);
    manager?.setURLModifier(prevModifier);
    if (imageLoader && origLoad) imageLoader.prototype.load = origLoad;
    for (const u of blobs.values()) URL.revokeObjectURL(u);
  };
}

function sameOrigin(url: string): boolean {
  if (url.startsWith('//')) return false;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) return true;
  return typeof location !== 'undefined' && url.startsWith(`${location.origin}/`);
}

/**
 * Tiny inline script for a game's HTML <head>: starts the pointer fetch and, once it lands, the boot lane range,
 * while the engine bundle is still downloading and parsing. Exposes window.__plajahStream = { pointer, boot }.
 */
export function bootPrefetchScript(pointerUrl: string, eagerBytes = 24 * 1024 * 1024): string {
  return `(function(){try{var u=${JSON.stringify(pointerUrl)};var s=window.__plajahStream={url:u};var pr=fetch(u,{cache:'no-cache'});s.pointer=pr.then(function(r){return r.clone()});s.boot=pr.then(function(r){return r.ok?r.clone().json():null}).then(function(p){if(!p)return null;try{if(localStorage.getItem('pjpk:boot:'+p.gameId)===p.build)return null}catch(_){}var l=null;for(var i=0;i<p.lanes.length;i++)if(p.lanes[i].kind==='boot')l=p.lanes[i];if(!l)return null;var limit=l.start+${eagerBytes};if(l.end>limit){var end=l.start;for(var j=0;j<p.entries.length;j++){var t=p.entries[j],e=t[1]+t[2];if(p.lanes[t[6]]===l&&e<=limit&&e>end)end=e}if(end===l.start)return null;l={start:l.start,end:end}}var pk=new URL(p.pack,new URL(u,location.href)).href;var c=new AbortController(),r=fetch(pk,{signal:c.signal,headers:{Range:'bytes='+l.start+'-'+(l.end-1)}});r.catch(function(){});return{start:l.start,end:l.end,response:r,controller:c}}).catch(function(){return null});s.pointer.catch(function(){});}catch(e){}})();`;
}
