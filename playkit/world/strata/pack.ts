// A small pack can be served by a range-capable CDN or a plain static host.
//
// Delivery rules (browser first, any silicon, any network):
//   - Until the host has answered once, reads are serialised: if it ignores Range and sends the whole file (200), every queued read
//     reuses that one body instead of downloading it again.
//   - Once a 206 proves the host serves ranges, reads run in parallel (up to `maxParallel`). Over HTTP/2 or HTTP/3 they share one
//     connection, so a cold tower costs one round trip, not one per queued tower.
//   - Identical ranges already in flight are shared, never fetched twice.
//   - Each read carries a priority: a swap the camera is waiting for goes out as `high`, a speculative prefetch as `low`
//     (Fetch Priority; browsers without it ignore the hint). High reads jump the queue ahead of waiting low ones.
//   - Round-trip time and throughput are tracked (EWMA) so callers can prefetch far enough ahead to hide them (`leadSeconds`).
//   - With `persist` (a Cache Storage name), every range read is kept on the device: a returning player streams towers from disk,
//     not the network. Keys carry the pack URL, which the build content-hashes, so a re-baked pack never serves stale bytes; ranges of
//     any other pack URL in that cache are deleted the first time it opens. Storage errors (quota, private mode) just skip the cache.
export type PackPriority = 'high' | 'low';

interface Waiting { run: () => void; priority: PackPriority }

export class StrataPack {
  private whole?: Uint8Array;
  private controller = new AbortController();
  /** unknown until the host answers: true after a 206, false after a 200 */
  private ranges?: boolean;
  private active = 0;
  private waiting: Waiting[] = [];
  private inFlight = new Map<string, Promise<Uint8Array>>();
  bytesReceived = 0;
  requests = 0;
  cacheHits = 0;
  /** what the ranges hold: the bake's raw layout, or PJS2 wire bytes (packCodec.ts) that need unpacking */
  encoding: 'raw' | 'pjs2-deflate-raw' = 'raw';
  private cacheReady?: Promise<Cache | undefined>;
  /** smoothed time to first byte, ms (starts at a cautious 150 ms until measured) */
  latencyMs = 150;
  /** smoothed transfer rate, bytes per ms (starts at ~2 MB/s until measured) */
  bytesPerMs = 2000;

  constructor(private url: string, private size: number, private request: typeof fetch = fetch.bind(globalThis),
    readonly maxParallel = 4, private persist?: string) {}

  /** rangesSupported: undefined before the first answer */
  get rangesSupported(): boolean | undefined { return this.ranges; }

  /** seconds a read of `count` bytes is expected to take on this connection, from the live estimates */
  leadSeconds(count: number): number {
    if (this.whole) return 0;
    return (this.latencyMs + count / Math.max(1, this.bytesPerMs)) / 1000;
  }

  read(offset: number, count: number, priority: PackPriority = 'high'): Promise<Uint8Array> {
    if (this.controller.signal.aborted) return Promise.reject(Error('Disposed pack'));
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(count) || offset < 0 || count <= 0 || offset + count > this.size)
      return Promise.reject(RangeError('Invalid geometry range'));
    const end = offset + count - 1;
    if (this.whole) return Promise.resolve(this.whole.subarray(offset, end + 1));
    const key = offset + ':' + count;
    const shared = this.inFlight.get(key);
    if (shared) return shared;
    const task = this.fromCache(offset, end, count).then(hit => hit ?? this.schedule(priority)
      .then(release => this.fetchRange(offset, end, count, priority).finally(release))
      .then(bytes => { void this.toCache(offset, end, bytes); return bytes; }));
    this.inFlight.set(key, task);
    const forget = () => { if (this.inFlight.get(key) === task) this.inFlight.delete(key); };
    task.then(forget, forget);
    return task;
  }

  private rangeKey(offset: number, end: number): string {
    return this.url + (this.url.includes('?') ? '&' : '?') + 'pjr=' + offset + '-' + end;
  }
  private cache(): Promise<Cache | undefined> {
    if (!this.persist || typeof caches === 'undefined') return Promise.resolve(undefined);
    return this.cacheReady ??= caches.open(this.persist).then(async c => {
      const mine = new Request(this.url).url;
      for (const k of await c.keys()) if (k.url.replace(/[?&]pjr=[^&]*$/, '') !== mine) void c.delete(k);
      return c;
    }).catch(() => undefined);
  }
  private async fromCache(offset: number, end: number, count: number): Promise<Uint8Array | undefined> {
    const c = await this.cache();
    if (!c || this.whole) return undefined;
    try {
      const hit = await c.match(this.rangeKey(offset, end));
      if (!hit) return undefined;
      const bytes = new Uint8Array(await hit.arrayBuffer());
      if (bytes.length !== count) { void c.delete(this.rangeKey(offset, end)); return undefined; }
      this.cacheHits++;
      return bytes;
    } catch { return undefined; }
  }
  private async toCache(offset: number, end: number, bytes: Uint8Array): Promise<void> {
    const c = await this.cache();
    if (!c) return;
    try { await c.put(this.rangeKey(offset, end), new Response(bytes.slice())); } catch { /* quota or private mode: stream from the network */ }
  }

  /** resolves with a release function once a slot is free: 1 slot until ranges are proven, then maxParallel */
  private schedule(priority: PackPriority): Promise<() => void> {
    return new Promise(resolve => {
      const run = () => {
        this.active++;
        let done = false;
        resolve(() => { if (done) return; done = true; this.active--; this.pump(); });
      };
      if (this.active < this.limit()) run();
      else if (priority === 'high') {
        // ahead of every waiting low read, behind earlier high ones
        const i = this.waiting.findIndex(w => w.priority === 'low');
        this.waiting.splice(i < 0 ? this.waiting.length : i, 0, { run, priority });
      } else this.waiting.push({ run, priority });
    });
  }
  private limit(): number { return this.ranges === true ? Math.max(1, this.maxParallel) : 1; }
  private pump(): void {
    while (this.waiting.length && this.active < this.limit()) this.waiting.shift()!.run();
  }

  private async fetchRange(offset: number, end: number, count: number, priority: PackPriority): Promise<Uint8Array> {
    if (this.controller.signal.aborted) throw Error('Disposed pack');
    if (this.whole) return this.whole.subarray(offset, end + 1);
    const timer = AbortSignal.timeout(8000);
    const started = performance.now();
    this.requests++;
    const init: RequestInit & { priority?: PackPriority } = {
      headers: { Range: 'bytes=' + offset + '-' + end },
      signal: AbortSignal.any([this.controller.signal, timer]),
      priority,
    };
    const response = await this.request(this.url, init);
    const firstByte = performance.now();
    if (response.status !== 200 && response.status !== 206) throw Error('Geometry HTTP ' + response.status);
    if (response.status === 206 && response.headers.get('content-range') !== 'bytes ' + offset + '-' + end + '/' + this.size)
      throw Error('Mismatched geometry range');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (this.controller.signal.aborted) throw Error('Disposed pack');
    this.bytesReceived += bytes.length;
    if (bytes.length !== (response.status === 206 ? count : this.size)) throw Error('Incomplete geometry');
    this.observe(firstByte - started, performance.now() - firstByte, bytes.length);
    if (response.status === 206) {
      if (this.ranges !== true) { this.ranges = true; this.pump(); }
      return bytes;
    }
    this.ranges = false;
    this.whole = bytes;
    return bytes.subarray(offset, end + 1);
  }

  private observe(ttfb: number, transfer: number, bytes: number): void {
    if (!(ttfb >= 0)) return;
    const k = this.requests <= 1 ? 1 : 0.3;
    this.latencyMs += (ttfb - this.latencyMs) * k;
    // small bodies arrive in one packet and say nothing about bandwidth
    if (bytes >= 32 * 1024 && transfer > 0.5) this.bytesPerMs += (bytes / transfer - this.bytesPerMs) * k;
  }

  dispose() {
    this.controller.abort();
    this.whole = undefined;
    // wake anything queued so it rejects instead of hanging
    const queued = this.waiting; this.waiting = [];
    for (const w of queued) w.run();
  }
}
