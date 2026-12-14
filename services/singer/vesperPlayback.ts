// Browser side of Vesper's vocals on 8.9: fetch her rendered vocal for a tune and hand it to the
// Opus engine as a stem on the score clock. Missing or slow vocal → the tune plays as written.

import type { AudioStem } from '../opus/opusRendererCore';
import type { ComposedTune } from '../jazz';
import { JAZZ_STYLES } from '../jazz/styles';
import type { ScheduledTune } from '../jazz/plan';
import { vocalFor, vocalUrl, type VocalAssignment } from './jazzVocals';

/** LAME's encoder delay at 24 kHz (1105 samples + decoder 529), which decodeAudioData keeps. */
const MP3_DELAY_SEC = 0.048;
/** Her level against the broadcast-levelled band (vocal mastered to -19 LUFS). */
const VOCAL_GAIN = 1.55;

const cache = new Map<string, Promise<AudioBuffer | null>>();
let decoder: BaseAudioContext | null = null;
function decodeCtx(fallback: BaseAudioContext): BaseAudioContext {
  try { decoder ??= new OfflineAudioContext(1, 1, 24000); } catch { decoder = fallback; }
  return decoder;
}

/** Start (or reuse) the download of a rendition's vocal. Resolves null if it isn't rendered yet. */
export function fetchVesperVocal(key: string, ctx: BaseAudioContext): Promise<AudioBuffer | null> {
  let p = cache.get(key);
  if (!p) {
    p = fetch(vocalUrl(key))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      // decode at her native 24 kHz (half the memory of the page's 48 kHz; the renderer resamples)
      .then((b) => (b ? decodeCtx(ctx).decodeAudioData(b) : null))
      .catch(() => null);
    cache.set(key, p);
    // a miss is retried on a later airing (the render may have landed by then)
    void p.then((buf) => { if (!buf) setTimeout(() => cache.delete(key), 60_000); });
    if (cache.size > 4) cache.delete(cache.keys().next().value as string);
  }
  return p;
}

export interface VesperTake {
  assignment: VocalAssignment;
  stems: AudioStem[];
}

/**
 * Her vocal for this tune, if she sings it and it arrives within `waitMs`. On success the lead horn
 * is laid out of `composed` wherever she sings (mutates composed.events).
 */
export async function vesperTake(tune: ScheduledTune, composed: ComposedTune, ctx: BaseAudioContext, waitMs = 6000): Promise<VesperTake | null> {
  const a = vocalFor(tune);
  if (!a || tune.plan.style === 'intermission') return null;
  const buf = await Promise.race([fetchVesperVocal(a.key, ctx), new Promise<null>((r) => setTimeout(() => r(null), waitMs))]);
  if (!buf) return null;
  const lead = JAZZ_STYLES[tune.plan.style].lead;
  composed.events = composed.events.filter((e) => !(e.rig === lead && a.windows.some(([s, t]) => e.at >= s - 0.05 && e.at < t)));
  const channels = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  return { assignment: a, stems: [{ startSec: -MP3_DELAY_SEC, sampleRate: buf.sampleRate, channels, gain: VOCAL_GAIN }] };
}

/** Warm the cache for a tune that's coming up. */
export function prefetchVesper(tune: ScheduledTune, ctx: BaseAudioContext): void {
  const a = vocalFor(tune);
  if (a) void fetchVesperVocal(a.key, ctx);
}
