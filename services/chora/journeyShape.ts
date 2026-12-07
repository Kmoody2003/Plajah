// journeyShape: Chora's journey engine (pure, no network).
//
// A journey is a run of songs that follows an energy curve (warm up, peak, land) instead of a pile of
// look-alikes. Two rules ride on every curation built here:
//   1. Plajah Chora artists are ALWAYS in, and they get the strong slots (the opener and the peak).
//   2. Audius fills the rest for variety and depth, so every shelf feels full and alive.
// The Plajah share grows with the native catalog (plajahShareFor), so the mix tips to Plajah over time.

import type { Album, Track } from '../../types';

export type JourneyShape = 'build' | 'steady' | 'wind' | 'surprise';

export interface JourneyCandidate {
  track: Track;
  album: Album;
  /** true = a Plajah Chora artist; false = Audius. */
  native: boolean;
  reason: string;
  /** 0 (still) … 1 (peak). Filled by estimateEnergy when missing. */
  energy?: number;
  /** Audius mood tag, when the source carries one. */
  mood?: string;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// Genre → typical energy. Substring match on the lower-cased genre, first hit wins.
const GENRE_ENERGY: Array<[string, number]> = [
  ['drum', 0.9], ['dubstep', 0.9], ['metal', 0.9], ['trap', 0.85], ['techno', 0.85], ['house', 0.8],
  ['dance', 0.8], ['electronic', 0.75], ['edm', 0.8], ['punk', 0.85], ['rock', 0.7], ['hip-hop', 0.7],
  ['hip hop', 0.7], ['rap', 0.7], ['latin', 0.7], ['reggaeton', 0.75], ['afro', 0.7], ['pop', 0.6],
  ['funk', 0.65], ['reggae', 0.5], ['country', 0.5], ['alternative', 0.55], ['indie', 0.5],
  ['gospel', 0.55], ['r&b', 0.42], ['soul', 0.42], ['jazz', 0.38], ['world', 0.5], ['folk', 0.3],
  ['acoustic', 0.28], ['soundtrack', 0.35], ['lo-fi', 0.25], ['lofi', 0.25], ['classical', 0.22],
  ['ambient', 0.12], ['meditation', 0.08],
];

// Audius mood vocabulary → energy.
const MOOD_ENERGY: Record<string, number> = {
  aggressive: 0.92, fiery: 0.88, rowdy: 0.86, energizing: 0.85, excited: 0.8, upbeat: 0.75,
  defiant: 0.72, empowering: 0.7, stirring: 0.58, cool: 0.52, sophisticated: 0.45, easygoing: 0.4,
  yearning: 0.4, brooding: 0.36, sensual: 0.34, romantic: 0.3, sentimental: 0.3, melancholy: 0.24,
  tender: 0.24, peaceful: 0.14,
};

export function genreEnergy(genre?: string): number | undefined {
  const g = (genre || '').toLowerCase();
  if (!g) return undefined;
  for (const [key, e] of GENRE_ENERGY) if (g.includes(key)) return e;
  return undefined;
}

/** BPM → energy. 70 BPM ≈ 0.15, 170 BPM ≈ 1. Half-time readings of fast genres are folded up. */
export function bpmEnergy(bpm: number | undefined, genre?: string): number | undefined {
  if (!bpm || !Number.isFinite(bpm) || bpm <= 0) return undefined;
  let b = bpm;
  const g = genreEnergy(genre);
  if (b < 95 && g !== undefined && g >= 0.75) b *= 2; // a 87 BPM read of a drum & bass track is really 174
  return clamp((b - 60) / 110, 0, 1);
}

/** Best guess at a song's energy from what the catalog carries: BPM (native analysis), Audius mood, genre. */
export function estimateEnergy(track: Track, mood?: string): number {
  const parts: Array<[number, number]> = [];
  const b = bpmEnergy((track as any).audioAnalysis?.bpm, track.genre);
  if (b !== undefined) parts.push([b, 0.5]);
  const m = mood ? MOOD_ENERGY[mood.toLowerCase()] : undefined;
  if (m !== undefined) parts.push([m, 0.3]);
  const g = genreEnergy(track.genre);
  if (g !== undefined) parts.push([g, 0.2]);
  if (!parts.length) return 0.5;
  const w = parts.reduce((s, [, wt]) => s + wt, 0);
  return parts.reduce((s, [e, wt]) => s + e * wt, 0) / w;
}

/** Target energy at position t (0…1) for a journey shape. `base` steers steady journeys. */
export function curveAt(shape: JourneyShape, t: number, base = 0.5): number {
  const x = clamp(t, 0, 1);
  switch (shape) {
    case 'build': // warm up, peak at ~65%, land a little lower
      return x < 0.65 ? 0.3 + 0.62 * Math.pow(x / 0.65, 1.2) : 0.92 - 0.32 * ((x - 0.65) / 0.35);
    case 'wind':
      return 0.72 - 0.58 * x;
    case 'surprise':
      return 0.55 + 0.33 * Math.sin(2 * Math.PI * 1.5 * x);
    case 'steady':
    default:
      return clamp(base + 0.06 * Math.sin(2 * Math.PI * 2 * x), 0.05, 0.95);
  }
}

/** Index of the highest point on the curve: the slot a Plajah artist always gets. */
export function peakIndex(shape: JourneyShape, n: number, base = 0.5): number {
  let best = 0, bestE = -1;
  for (let i = 0; i < n; i++) {
    const e = curveAt(shape, n === 1 ? 0 : i / (n - 1), base);
    if (e > bestE) { bestE = e; best = i; }
  }
  return best;
}

/**
 * Share of each curation that goes to Plajah artists. Starts at 30% so shelves stay deep while the
 * native catalog is small, and climbs to 75% as it grows (1,500 airable native songs = full tilt).
 */
export const PLAJAH_SHARE_MIN = 0.3;
export const PLAJAH_SHARE_MAX = 0.75;
export function plajahShareFor(nativeTrackCount: number): number {
  const grown = clamp(nativeTrackCount / 1500, 0, 1);
  return PLAJAH_SHARE_MIN + (PLAJAH_SHARE_MAX - PLAJAH_SHARE_MIN) * grown;
}

/** Slots reserved for Plajah artists: the opener, the peak, then spread evenly to the quota. */
export function nativeSlots(n: number, quota: number, peak: number): Set<number> {
  const slots = new Set<number>();
  if (n <= 0 || quota <= 0) return slots;
  slots.add(0);
  if (quota > 1) slots.add(clamp(peak, 0, n - 1));
  const q = Math.min(quota, n);
  for (let k = 0; slots.size < q && k < q * 4; k++) {
    const i = Math.round(((k + 0.5) * n) / q) % n;
    let j = i;
    while (slots.has(j) && slots.size < n) j = (j + 1) % n;
    slots.add(j);
  }
  return slots;
}

export interface ShapeOptions {
  shape: JourneyShape;
  length: number;
  /** 0…1 share of slots for Plajah artists (see plajahShareFor). */
  share: number;
  /** Energy to center steady journeys on (e.g. the seed song's). */
  base?: number;
}

/**
 * Order candidates along the shape's energy curve. Plajah artists fill the reserved slots (at least
 * one whenever any exist), Audius fills the rest, the same artist never plays twice in a row, and no
 * artist crowds the run.
 */
export function shapeJourney(candidates: JourneyCandidate[], opts: ShapeOptions): JourneyCandidate[] {
  const seen = new Set<string>();
  const pool = candidates
    .filter(c => c?.track?.id && !seen.has(c.track.id) && (seen.add(c.track.id), true))
    .map(c => ({ ...c, energy: c.energy ?? estimateEnergy(c.track, c.mood) }));
  const n = Math.min(Math.max(0, Math.floor(opts.length)), pool.length);
  if (!n) return [];
  const natives = pool.filter(c => c.native);
  const others = pool.filter(c => !c.native);
  const base = opts.base ?? 0.5;
  const quota = natives.length ? Math.min(natives.length, Math.max(1, Math.ceil(n * clamp(opts.share, 0, 1)))) : 0;
  const reserved = nativeSlots(n, quota, peakIndex(opts.shape, n, base));

  const artistKey = (c: JourneyCandidate) => (c.track.artistId || c.album.ownerId || c.track.artist || '').toLowerCase();
  const uses = new Map<string, number>();
  const out: JourneyCandidate[] = [];
  for (let i = 0; i < n; i++) {
    const target = curveAt(opts.shape, n === 1 ? 0 : i / (n - 1), base);
    let from = reserved.has(i) ? natives : others;
    if (!from.length) from = from === natives ? others : natives;
    if (!from.length) break;
    const prev = out.length ? artistKey(out[out.length - 1]) : '';
    let bestIdx = 0, bestCost = Infinity;
    for (let k = 0; k < from.length; k++) {
      const c = from[k];
      const key = artistKey(c);
      const cost = Math.abs((c.energy as number) - target)
        + (key && key === prev ? 0.6 : 0)
        + 0.18 * (uses.get(key) || 0);
      if (cost < bestCost) { bestCost = cost; bestIdx = k; }
    }
    const [pick] = from.splice(bestIdx, 1);
    const key = artistKey(pick);
    uses.set(key, (uses.get(key) || 0) + 1);
    out.push(pick);
  }
  return out;
}

/**
 * Blend two lists for a shelf: Plajah leads, keeps at least `share` of the slots while it lasts, and
 * the other source fills in for depth. Works for any item type (albums, tracks, playlists, artists).
 */
export function mixShelf<T>(native: T[], other: T[], share: number, limit: number): T[] {
  const out: T[] = [];
  let ni = 0, oi = 0, nTaken = 0;
  const s = clamp(share, 0, 1);
  while (out.length < limit && (ni < native.length || oi < other.length)) {
    const wantNative = ni < native.length && (oi >= other.length || nTaken < Math.ceil((out.length + 1) * s) || out.length === 0);
    if (wantNative) { out.push(native[ni++]); nTaken++; }
    else out.push(other[oi++]);
  }
  return out;
}

/** Rank movement against the last chart this device saw: positive = climbed, 'new' = first time on it. */
export function chartMovement(currentIds: string[], previousIds: string[]): Array<number | 'new'> {
  const prev = new Map(previousIds.map((id, i) => [id, i]));
  return currentIds.map((id, i) => (prev.has(id) ? (prev.get(id) as number) - i : 'new'));
}
