// streamFps — the live broadcast's frame rate, shared by every stage of the pipeline so they agree:
// camera capture → effects composer → program/recording canvas → relay encoder → origin (and the
// direct WebRTC senders). A mismatch anywhere (e.g. a 24 fps canvas re-timed to 30 fps by ffmpeg)
// duplicates frames on an uneven cadence, which reads as judder/choppiness on the audience side.
//
// 720p is the default resolution everywhere; 30 fps is the default rate, 60 for smooth motion when
// the device + uplink can carry it, 24 for a filmic look or a weak connection.

export type StreamFps = 24 | 30 | 60;
export const STREAM_FPS_OPTIONS: StreamFps[] = [24, 30, 60];
export const STREAM_WIDTH = 1280;
export const STREAM_HEIGHT = 720;

let current: StreamFps = 30;
try {
  const saved = Number(typeof localStorage !== 'undefined' ? localStorage.getItem('plajah.live.fps') : null);
  if (saved === 24 || saved === 30 || saved === 60) current = saved;
} catch { /* storage unavailable */ }

export function getStreamFps(): StreamFps { return current; }
export function setStreamFps(f: StreamFps): void {
  if (!STREAM_FPS_OPTIONS.includes(f)) return;
  current = f;
  try { localStorage.setItem('plajah.live.fps', String(f)); } catch { /* */ }
}
export function isStreamFps(v: unknown): v is StreamFps { return v === 24 || v === 30 || v === 60; }

/** Bitrate multiplier vs a 30 fps baseline (more frames need more bits to stay clean). */
export function fpsBitrateFactor(f: StreamFps = current): number {
  return f >= 60 ? 1.5 : f <= 24 ? 0.85 : 1;
}
