// frameClock — one vsync-locked "now" for every animated Stage source.
//
// Templates, scripture, lyrics and Typo backgrounds used to read performance.now() / Date.now()
// at the moment each happened to be drawn. Program, Preview and every output draw one after
// another inside the same frame, so each sampled its animation a little later than the last, and
// how much later wandered frame to frame with main-thread load. Motion sampled at uneven times
// reads as micro-judder even when the frame rate is a perfect 60 — and on a 144 Hz desk display
// paced every other vsync, the error doubled.
//
// LayerRenderer runs each composite inside runAtFrame(rAF timestamp): every source asks
// frameNow() and gets the frame's own timestamp, so animation advances in exact, even vsync
// steps at ANY refresh rate. Outside a composite (an operator click, an update()) it is plain
// performance.now(), so event times and frame times share one timeline.

let current = -1;
/** Latest time handed out between frames. A rAF timestamp is the frame's BEGIN time, so an input
 *  event handled just before the callbacks can be stamped a few ms after it; a frame never reports
 *  a time earlier than an event already stamped, so "time since the take" is never negative. */
let outsideMax = 0;

/** Milliseconds on the performance timeline: the composite's vsync time, or now between frames. */
export function frameNow(): number {
  if (current >= 0) return current > outsideMax ? current : outsideMax;
  const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (t > outsideMax) outsideMax = t;
  return t;
}

/** Seconds, same clock. */
export function frameNowSec(): number { return frameNow() / 1000; }

/**
 * Wall-clock milliseconds for the current frame (for anchors set in Date.now() terms, like the
 * lyric clock): sub-millisecond and vsync-locked, unlike Date.now()'s whole-ms ticks.
 */
export function frameWallMs(): number {
  if (current >= 0 && typeof performance !== 'undefined' && performance.timeOrigin) return performance.timeOrigin + frameNow();
  return Date.now();
}

/** Draw one composite on the frame's clock. Nested calls (a renderer inside a renderer) keep the outer frame. */
export function runAtFrame<T>(frameTs: number, fn: () => T): T {
  const prev = current;
  if (prev < 0) current = frameTs;
  try { return fn(); } finally { current = prev; }
}
