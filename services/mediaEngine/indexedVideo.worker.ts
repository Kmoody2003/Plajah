import { Input, ALL_FORMATS, BlobSource, UrlSource, VideoSampleSink, type VideoSample } from 'mediabunny';
import { FrameRingCache } from './frameRingCache';

// Hot LRU ring of decoded hardware VideoSamples (36 frames ≈ 1.2–1.5s @ 24–30fps).
// Turning 1-frame reverse nudges, JKL reverse shuttle, and loop boundaries into
// sub-millisecond cache hits instead of keyframe re-seeks.
const RING_CAPACITY = 36;
const LOOKAHEAD_FRAMES = 3;

let input: Input | null = null, sink: VideoSampleSink | null = null;
let iterator: AsyncGenerator<VideoSample, void, unknown> | null = null;
let streamHeadTs = -Infinity;
let firstTime = 0;
let nominalFrameDur = 1 / 30;
const ring = new FrameRingCache<VideoSample>(RING_CAPACITY);

async function resetIterator() {
  try { await iterator?.return(); } catch { /* ignore */ }
  iterator = null;
  streamHeadTs = -Infinity;
}

async function clearFrames() {
  ring.clear();
  await resetIterator();
}

async function pullNextSample(): Promise<VideoSample | null> {
  if (!iterator) return null;
  const res = await iterator.next();
  if (res.done || !res.value) return null;
  const sample = res.value;
  if (sample.duration && sample.duration > 0.004 && sample.duration < 0.25) {
    nominalFrameDur = sample.duration;
  }
  streamHeadTs = Math.max(streamHeadTs, sample.timestamp);
  ring.put(sample);
  return sample;
}

async function frameAt(time: number) {
  if (!sink) throw new Error('Source not open');
  const target = Math.max(0, time) + firstTime;

  // Fast path 1: instant hit in the decoded ring buffer (reverse step, pause, scrub jitter, short loop).
  const hit = ring.get(target, Math.max(0.08, nominalFrameDur * 2));
  if (hit) {
    // Keep sequential look-ahead warm while playing forward through the ring.
    if (iterator && target + nominalFrameDur * LOOKAHEAD_FRAMES > streamHeadTs) {
      await pullNextSample();
    }
    return hit.toVideoFrame();
  }

  // Fast path 2: sequential forward decode without restarting the iterator.
  const canContinueForward =
    iterator !== null &&
    streamHeadTs > -Infinity &&
    target >= streamHeadTs - 1e-4 &&
    target - streamHeadTs <= 0.65;

  if (!canContinueForward) {
    await resetIterator();
    // When seeking backward slightly (reverse shuttle), decode from ~0.4s before target
    // so the ring immediately populates preceding frames for subsequent backward steps!
    const startAt = Math.max(firstTime, target - nominalFrameDur * 0.5);
    iterator = sink.samples(startAt);
  }

  // Advance until the ring covers target (plus 1 lookahead frame to know exact end boundary).
  let guard = 0;
  let lastPulled: VideoSample | null = null;
  while (guard++ < 64) {
    const s = await pullNextSample();
    if (!s) break;
    lastPulled = s;
    if (s.timestamp > target + nominalFrameDur * 0.5) break;
  }

  // Warm one additional lookahead frame when streaming sequentially.
  if (lastPulled && lastPulled.timestamp <= target + nominalFrameDur) {
    await pullNextSample();
  }

  const resolved = ring.get(target, Math.max(0.12, nominalFrameDur * 3)) || lastPulled;
  return resolved?.toVideoFrame() || null;
}

// Client permits one outstanding request. Serial processing prevents decoder races.
let chain = Promise.resolve();
self.onmessage = (event: MessageEvent) => {
  const message = event.data;
  chain = chain.then(async () => {
    if (message.type === 'open') {
      await clearFrames(); input?.dispose();
      const source = message.blob ? new BlobSource(message.blob, { maxCacheSize: 16 * 1024 * 1024 })
        : new UrlSource(message.url, { maxCacheSize: 16 * 1024 * 1024, parallelism: 2, getRetryDelay: n => n < 2 ? 0.5 : null });
      input = new Input({ formats: ALL_FORMATS, source });
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error('No supported indexed video decoder');
      if (await track.getRotation()) throw new Error('Rotated source uses compatibility playback');
      const color = await track.getColorSpace();
      // Canvas adapter currently targets SDR. Never silently label that path HDR.
      if (color.transfer && !['bt709', 'iec61966-2-1', 'smpte170m'].includes(color.transfer)) throw new Error('Unsupported transfer function uses compatibility renderer until float output migration');
      firstTime = await track.getFirstTimestamp();
      sink = new VideoSampleSink(track, { hardwareAcceleration: 'prefer-hardware' });
      self.postMessage({ type: 'ready', color });
    } else if (message.type === 'frame') {
      const frame = await frameAt(message.time);
      if (frame) (self as any).postMessage({ type: 'frame', id: message.id, time: message.time, frame, stats: ring.stats() }, [frame]);
      else self.postMessage({ type: 'frame', id: message.id, time: message.time, frame: null, stats: ring.stats() });
    } else if (message.type === 'dispose') {
      await clearFrames();
      input?.dispose();
      input = null;
      sink = null;
    }
  }).catch(error => {
    ring.clear();
    input?.dispose(); input = null; sink = null; iterator = null;
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  });
};
