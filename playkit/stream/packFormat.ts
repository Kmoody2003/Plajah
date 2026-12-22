// playkit/stream/packFormat.ts
//
// PJPK: the Plajah streaming pack. One immutable file per game build, served from B2 through Bunny with HTTP
// byte ranges, plus a tiny pointer (stream.json, no-cache) that carries the whole index. Shared by the builder
// (Node), the browser runtime and the tests: pure TypeScript, no DOM, no Node imports.
//
// Why a pack instead of loose files:
//   - one request opens the game: the pointer has the index, the next request streams the whole boot lane
//     as ONE contiguous range, and each asset is handed to the game the moment its last byte lands.
//   - after boot, files are laid out by world cell, so "load what is near the player" is a few large ranges,
//     not hundreds of small requests (Ravencrest: 139 requests to first frame).
//   - every entry carries a content hash, so a new build only downloads entries whose hash changed (delta
//     updates on any browser and any CDN; no Compression-Dictionary support needed).
//   - the pack name is its own hash, so the CDN caches it forever and a bad deploy can never serve stale bytes.
//
// Layout of <hash>.pjpk: raw entry payloads back to back, in lane order, each lane padded to PAGE bytes so the
// edge can cache aligned slices. No header in the pack itself: the pointer is the header.

export const PJPK_SCHEMA = 1 as const;
/** lane alignment: Bunny/B2 cache and range-slice efficiently on aligned boundaries */
export const PAGE = 64 * 1024;

export const enum Codec { None = 0, Gzip = 1 }

/** [path, offset, storedBytes, rawBytes, codec, hash, lane] — arrays keep a 5k-entry index small */
export type PackEntryTuple = [string, number, number, number, Codec, string, number];

export interface PackEntry {
  path: string;
  offset: number;
  stored: number;
  raw: number;
  codec: Codec;
  /** first 128 bits of SHA-256 over the RAW bytes, hex */
  hash: string;
  lane: number;
}

export type LaneKind = 'boot' | 'cell' | 'rest';

export interface PackLane {
  id: string;            // "boot", "cell:3,-2", "rest"
  kind: LaneKind;
  start: number;         // byte range in the pack, [start, end)
  end: number;
  /** world-space cell centre for cell lanes (x, z) */
  center?: [number, number];
}

export interface PackPointer {
  schema: typeof PJPK_SCHEMA;
  gameId: string;
  build: string;          // pack hash, also the file name
  /** pack URL relative to the pointer */
  pack: string;
  bytes: number;
  cellSize?: number;
  lanes: PackLane[];
  entries: PackEntryTuple[];
}

export function entryFromTuple(t: PackEntryTuple): PackEntry {
  return { path: t[0], offset: t[1], stored: t[2], raw: t[3], codec: t[4], hash: t[5], lane: t[6] };
}

export function tupleFromEntry(e: PackEntry): PackEntryTuple {
  return [e.path, e.offset, e.stored, e.raw, e.codec, e.hash, e.lane];
}

/** Bare web path: no origin, no query, no leading slash. Same rule as services/gamePackages normPath. */
export function packPath(p: string): string {
  let s = p.replace(/\\/g, '/');
  const q = s.search(/[?#]/); if (q >= 0) s = s.slice(0, q);
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '');
  try { s = decodeURI(s); } catch { /* keep as is */ }
  return s.replace(/^\/+/, '');
}

export function cellKey(x: number, z: number, cellSize: number): string {
  return `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;
}

export function alignUp(n: number, page = PAGE): number {
  return Math.ceil(n / page) * page;
}

/** Extensions whose bytes are already entropy-coded: gzip would only cost decode time. */
const PRECOMPRESSED = /\.(jpe?g|png|webp|avif|ktx2|basis|mp4|webm|m4a|mp3|ogg|opus|woff2|zip|gz|br|zst|dsgz)$/i;
export function shouldTryGzip(path: string): boolean {
  return !PRECOMPRESSED.test(path);
}

export interface ByteRange { start: number; end: number; entries: PackEntry[] }

/**
 * Coalesces wanted entries into few HTTP ranges. Entries closer than `gap` bytes share a range (the wasted gap
 * costs less than a round trip); a range never grows past `maxRange` so one request can't starve the others.
 */
export function coalesce(entries: PackEntry[], gap = 48 * 1024, maxRange = 8 * 1024 * 1024): ByteRange[] {
  const sorted = [...entries].sort((a, b) => a.offset - b.offset);
  const out: ByteRange[] = [];
  for (const e of sorted) {
    const last = out[out.length - 1];
    const end = e.offset + e.stored;
    if (last && e.offset - last.end <= gap && end - last.start <= maxRange) {
      last.end = Math.max(last.end, end);
      last.entries.push(e);
    } else {
      out.push({ start: e.offset, end, entries: [e] });
    }
  }
  return out;
}

/** Order lanes by how soon the player needs them: boot, then cells nearest the focus point, then rest. */
export function laneOrder(lanes: PackLane[], focus?: [number, number]): number[] {
  const idx = lanes.map((_, i) => i);
  const rank = (l: PackLane) => (l.kind === 'boot' ? -1 : l.kind === 'rest' ? Number.MAX_SAFE_INTEGER
    : focus && l.center ? Math.hypot(l.center[0] - focus[0], l.center[1] - focus[1]) : 1e12);
  return idx.sort((a, b) => rank(lanes[a]) - rank(lanes[b]));
}

export function validatePointer(p: PackPointer): string[] {
  const errs: string[] = [];
  if (p.schema !== PJPK_SCHEMA) errs.push(`schema ${p.schema}`);
  if (!/^[0-9a-f]{16,64}$/.test(p.build)) errs.push('build is not a hash');
  const seen = new Set<string>();
  for (const t of p.entries) {
    const e = entryFromTuple(t);
    if (seen.has(e.path)) errs.push(`duplicate ${e.path}`);
    seen.add(e.path);
    const lane = p.lanes[e.lane];
    if (!lane) { errs.push(`${e.path}: lane ${e.lane} missing`); continue; }
    if (e.offset < lane.start || e.offset + e.stored > lane.end) errs.push(`${e.path}: outside lane ${lane.id}`);
    if (e.offset + e.stored > p.bytes) errs.push(`${e.path}: past end of pack`);
  }
  return errs;
}
