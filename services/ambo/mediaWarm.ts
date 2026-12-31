import { markStageMedia } from './stageSession';
// mediaWarm — pictures and clips loaded BEFORE the take that needs them.
//
// Each window has its own copy of this module: the studio fills it from what is cued in Preview,
// an output window from the studio's CUE messages (see prerollCue in layerSources). A take then
// finds decoded pixels instead of starting a download, which is what makes it land on the next frame.

export interface WarmImage { el: HTMLImageElement; ok: boolean; failed: boolean; usedAt: number }

const IMAGE_MAX = 32;
/** An image kept longer than this is asked for again, so a replaced file does not stay stale all day. */
const IMAGE_TTL_MS = 10 * 60_000;
const images = new Map<string, WarmImage>();

/** The shared element for a picture: already loading or decoded if anything asked for it before. */
export function warmImage(src: string): WarmImage {
  const now = Date.now();
  const hit = images.get(src);
  if (hit && !hit.failed && now - hit.usedAt < IMAGE_TTL_MS) {
    hit.usedAt = now;
    images.delete(src); images.set(src, hit);   // most recently used last
    return hit;
  }
  const el = new Image();
  const w: WarmImage = { el, ok: false, failed: false, usedAt: now };
  el.crossOrigin = 'anonymous';
  el.onload = () => {
    const done = () => { w.ok = true; };
    // Decode off the main thread first, or the frame that shows it pays for the decode.
    if (typeof el.decode === 'function') el.decode().then(done, done); else done();
  };
  el.onerror = () => { w.failed = true; if (images.get(src) === w) images.delete(src); };
  el.src = src;
  images.set(src, w);
  while (images.size > IMAGE_MAX) images.delete(images.keys().next().value as string);
  return w;
}

const VIDEO_MAX = 2;   // each one holds a hardware decoder
const VIDEO_GRACE_MS = 4000;
interface WarmVideo { el: HTMLVideoElement; wantedAt: number }
const videos = new Map<string, WarmVideo>();
let sweep: ReturnType<typeof setTimeout> | null = null;

const isHls = (src: string) => /\.m3u8(\?|#|$)/i.test(src);

function freeVideo(src: string) {
  const v = videos.get(src);
  if (!v) return;
  videos.delete(src);
  try { v.el.removeAttribute('src'); v.el.load(); } catch { /* */ }
}

/** Keep these clips loaded, paused on their first frame. Clips no longer cued are let go shortly after. */
export function warmVideos(want: Array<{ src: string; inSec?: number }>): void {
  if (typeof document === 'undefined') return;
  const now = Date.now();
  for (const { src, inSec } of want.filter(v => v.src && !isHls(v.src)).slice(0, VIDEO_MAX)) {
    const have = videos.get(src);
    if (have) { have.wantedAt = now; continue; }
    const el = markStageMedia(document.createElement('video'));
    el.crossOrigin = 'anonymous';
    el.playsInline = true;
    el.muted = true;
    el.preload = 'auto';
    el.addEventListener('error', () => { if (videos.get(src)?.el === el) videos.delete(src); });
    if (inSec) el.addEventListener('loadedmetadata', () => { try { el.currentTime = inSec; } catch { /* */ } }, { once: true });
    el.src = src;
    videos.set(src, { el, wantedAt: now });
  }
  // Over the limit: oldest cue goes first.
  const byAge = [...videos].sort((a, b) => a[1].wantedAt - b[1].wantedAt);
  while (byAge.length > VIDEO_MAX) freeVideo(byAge.shift()![0]);
  if (sweep) clearTimeout(sweep);
  // The grace period covers a take whose state message is still being handled when the next cue arrives.
  sweep = setTimeout(() => {
    sweep = null;
    for (const [src, v] of [...videos]) if (v.wantedAt < now) freeVideo(src);
  }, VIDEO_GRACE_MS);
}

/** Hand a warmed clip to the source that will play it. It leaves the pool: one owner per element. */
export function takeWarmVideo(src: string): HTMLVideoElement | null {
  const v = videos.get(src);
  if (!v) return null;
  videos.delete(src);
  return v.el.error ? null : v.el;
}

export function mediaWarmStats() {
  return { images: images.size, videos: [...videos].map(([src, v]) => ({ src, readyState: v.el.readyState })) };
}
