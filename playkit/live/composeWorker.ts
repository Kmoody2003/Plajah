// Builds the stream's picture on its own thread: game frames and camera frames in, one steady picture out. The game's thread never waits for it.
import { cover, type Box, type Layout } from './layouts';
type Msg = { t: 'start'; game: ReadableStream<VideoFrame>; out: WritableStream<VideoFrame>; w: number; h: number; fps: number; layout: Layout } | { t: 'cam'; cam: ReadableStream<VideoFrame> | null } | { t: 'set'; fps?: number; layout?: Layout } | { t: 'stop' };
const S = self as unknown as { onmessage: ((e: MessageEvent<Msg>) => void) | null; postMessage(m: unknown): void; close(): void };
let cv: OffscreenCanvas, g: OffscreenCanvasRenderingContext2D, layout: Layout, fps = 30, last: VideoFrame | null = null, face: VideoFrame | null = null, writer: WritableStreamDefaultWriter<VideoFrame> | null = null;
let next = 0, sent = 0, dropped = 0, camTurn = 0, fresh = false, timer = 0;

function put(f: VideoFrame, b: Box, mirror = false): void {
  const x = b.x * cv.width, y = b.y * cv.height, w = b.w * cv.width, h = b.h * cv.height, [sx, sy, sw, sh] = cover(f.displayWidth, f.displayHeight, w, h);
  g.save();
  if (b.round) { g.beginPath(); g.roundRect(x, y, w, h, b.round * Math.min(w, h)); g.clip(); }
  if (mirror) { g.translate(x * 2 + w, 0); g.scale(-1, 1); }
  g.drawImage(f, sx, sy, sw, sh, x, y, w, h); g.restore();
}
function draw(): void {
  const now = performance.now();
  if (!writer || !last || now < next - 2) return;
  // A still window sends no new frames: repeat it a few times a second so the camera keeps moving and viewers' players keep going.
  if (!fresh && now < next + (face ? 0 : 150)) return;
  next = Math.max(now, next + 1000 / fps); if (next - now > 1000 / fps) next = now + 1000 / fps;
  if ((writer.desiredSize ?? 1) <= 0) { dropped++; return; }    // the encoder is behind: skip rather than queue, so the stream never falls behind live
  const camBig = !!layout.cam && layout.cam.w * layout.cam.h > layout.game.w * layout.game.h;
  if (layout.game.w < 1 || layout.game.h < 1) { g.fillStyle = '#0d0015'; g.fillRect(0, 0, cv.width, cv.height); }
  if (camBig && face) put(face, layout.cam!, true);
  put(last, camBig && !face ? { x: 0, y: 0, w: 1, h: 1 } : layout.game);
  if (!camBig && face && layout.cam) put(face, layout.cam, true);
  const f = new VideoFrame(cv, { timestamp: Math.round(now * 1000), duration: Math.round(1e6 / fps) });
  sent++; fresh = false; writer.write(f).catch(() => undefined).finally(() => f.close());
}
async function pump(r: ReadableStream<VideoFrame>, take: (f: VideoFrame) => void, live: () => boolean): Promise<void> {
  const rd = r.getReader();
  try { for (;;) { const { value, done } = await rd.read(); if (done || !value) return; if (!live()) { value.close(); void rd.cancel(); return; } take(value); } } catch { /* the track ended */ }
}
S.onmessage = e => {
  const m = e.data;
  if (m.t === 'start') {
    cv = new OffscreenCanvas(m.w, m.h); g = cv.getContext('2d', { alpha: false, desynchronized: true })!; g.imageSmoothingQuality = 'medium';
    fps = m.fps; layout = m.layout; writer = m.out.getWriter();
    void pump(m.game, f => { last?.close(); last = f; fresh = true; draw(); }, () => !!writer);
    timer = setInterval(() => { draw(); }, 16) as unknown as number;
    setInterval(() => { S.postMessage({ t: 'stats', sent, dropped }); sent = dropped = 0; }, 1000);
  } else if (m.t === 'cam') {
    const mine = ++camTurn; face?.close(); face = null;
    if (m.cam) void pump(m.cam, f => { face?.close(); face = f; }, () => mine === camTurn && !!writer);
  } else if (m.t === 'set') { if (m.fps) fps = m.fps; if (m.layout) layout = m.layout; }
  else { clearInterval(timer); camTurn++; const w = writer; writer = null; last?.close(); face?.close(); last = face = null; void w?.close().catch(() => undefined).finally(() => S.close()); }
};
