// playkit/stream/bootPreviews.ts
//
// Small textures first, the originals after the menu. A game ships one bundle of low-resolution twins (scripts/games/buildPreviews.ts).
// Until open() is called, a texture found in the bundle resolves from it; its original downloads after open() and replaces it.
// The final picture is the original file, byte for byte. A path missing from the bundle, or a bundle that fails, loads as it always did.
//
// Bundle: "PJPV", u32 header length, JSON { files: { "<path without leading slash>": [offset, bytes] } }, then the images.

export interface PreviewIndex { files: Record<string, [number, number]> }

export function encodePreviews(images: Map<string, Uint8Array>): Uint8Array {
  const files: PreviewIndex['files'] = {};
  let at = 0;
  for (const [path, data] of images) { files[path] = [at, data.byteLength]; at += data.byteLength; }
  const head = new TextEncoder().encode(JSON.stringify({ files }));
  const out = new Uint8Array(8 + head.byteLength + at);
  out.set([0x50, 0x4a, 0x50, 0x56]);
  new DataView(out.buffer).setUint32(4, head.byteLength, true);
  out.set(head, 8);
  let o = 8 + head.byteLength;
  for (const data of images.values()) { out.set(data, o); o += data.byteLength; }
  return out;
}

export function decodePreviews(buf: ArrayBuffer): Map<string, Uint8Array<ArrayBuffer>> {
  const bytes = new Uint8Array(buf);
  if (bytes.byteLength < 8 || bytes[0] !== 0x50 || bytes[1] !== 0x4a || bytes[2] !== 0x50 || bytes[3] !== 0x56) throw new Error('Not a preview bundle');
  const base = 8 + new DataView(buf).getUint32(4, true);
  if (base > bytes.byteLength) throw new Error('Truncated preview bundle');
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(8, base))) as PreviewIndex;
  const out = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const [path, [offset, size]] of Object.entries(head.files)) {
    if (offset < 0 || size <= 0 || base + offset + size > bytes.byteLength) throw new Error(`Bad preview entry ${path}`);
    out.set(path, bytes.subarray(base + offset, base + offset + size));
  }
  return out;
}

const keyOf = (url: string): string => {
  try { return decodeURIComponent(new URL(url, 'http://x/').pathname).slice(1); } catch { return url; }
};

function limiter(slots: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (active < slots) active++;
    else await new Promise<void>((r) => waiting.push(r));
    try { return await work(); }
    finally { const next = waiting.shift(); if (next) next(); else active--; }
  };
}

export class BootPreviews {
  private files: Promise<Map<string, Uint8Array<ArrayBuffer>>>;
  private release!: () => void;
  private gate = new Promise<void>((r) => { this.release = r; });
  private isOpen = false;
  private pending = new Map<string, Array<(original: Blob) => Promise<void>>>();
  readonly stats = { previews: 0, originals: 0, failed: 0 };

  /** `bundle` is the bundle's bytes on their way; anything wrong with it, or no answer in `timeoutMs`, turns previews off. */
  private loads: ReturnType<typeof limiter>;
  private shows: ReturnType<typeof limiter>;

  constructor(bundle: Promise<ArrayBuffer>, private slots = { load: 12, show: 5 }, timeoutMs = 10000) {
    this.loads = limiter(slots.load);
    this.shows = limiter(slots.show);
    const empty = () => new Map<string, Uint8Array<ArrayBuffer>>();
    this.files = Promise.race([
      bundle.then(decodePreviews).catch(empty),
      new Promise<Map<string, Uint8Array<ArrayBuffer>>>((r) => { const t = setTimeout(() => r(empty()), timeoutMs); (t as { unref?: () => void }).unref?.(); }),
    ]);
  }

  /** The small twin, or null: load the original now (not in the bundle, or the menu is already up). */
  async preview(url: string): Promise<Blob | null> {
    if (this.isOpen) return null;
    const data = (await this.files).get(keyOf(url));
    if (!data || this.isOpen) return null;
    this.stats.previews++;
    return new Blob([data]);
  }

  /** The menu is up: originals may download. */
  open(): void { this.isOpen = true; this.release(); }

  get opened(): Promise<void> { return this.gate; }

  /**
   * After open(): downloads the original once, however many textures want it, and hands it to each `show` (decode and swap).
   * Many download together (compressed, so small in memory), few decode together. Never rejects: on failure the preview stays.
   */
  async upgrade(url: string, load: () => Promise<Blob>, show: (original: Blob) => Promise<void>): Promise<void> {
    const joined = this.pending.get(url);
    if (joined) { joined.push(show); return; }
    const shows = [show];
    this.pending.set(url, shows);
    await this.gate;
    let blob: Blob | null = null;
    try { blob = await this.loads(() => load().catch(load)); } catch { /* counted below */ }
    this.pending.delete(url);                                        // later requests are past open() and load the original themselves
    for (const s of shows) {
      try { if (!blob) throw new Error('no original'); const b = blob; await this.shows(() => s(b)); this.stats.originals++; }
      catch { this.stats.failed++; }
    }
  }
}

let current: BootPreviews | null = null;
export function setBootPreviews(p: BootPreviews | null): void { current = p; }
export function bootPreviews(): BootPreviews | null { return current; }
