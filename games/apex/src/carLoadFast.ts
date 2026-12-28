/**
 * carLoadFast.ts — the heavy sums of building a textured car, cheap, and the pacing that gives each stage of a rival's build a frame of its own.
 *
 * Measured 2026-12-24 (a drive on the Grand Circuit's streets while the grid's cars came in): rivals whose files were already in memory were built back to
 * back on resolved promises, with no frame between them: one six-second freeze. A third of it was four ray casts per car (Raycaster walks every triangle
 * through Vector3s), a tenth the sort behind a median of bytes.
 */
import * as THREE from 'three';

/** the nearest hit's world z, or null: Raycaster.intersectObjects(meshes, false)[0].point.z for plain (not skinned, not morphed) meshes */
export function firstHitZ(meshes: THREE.Mesh[], origin: THREE.Vector3, dir: THREE.Vector3, far: number): number | null {
  const inv = new THREE.Matrix4(), o = new THREE.Vector3(), d = new THREE.Vector3(), p = new THREE.Vector3();
  let best = Infinity, bestZ: number | null = null;
  for (const m of meshes) {
    const geo = m.geometry, pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined, mat = m.material as THREE.Material;
    if (!pos || !mat) continue;
    let P: ArrayLike<number> = pos.array;
    if ((pos as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute || pos.normalized || pos.itemSize !== 3) {
      const f = new Float64Array(pos.count * 3); for (let i = 0; i < pos.count; i++) { f[i * 3] = pos.getX(i); f[i * 3 + 1] = pos.getY(i); f[i * 3 + 2] = pos.getZ(i); } P = f;
    }
    inv.copy(m.matrixWorld).invert(); o.copy(origin).applyMatrix4(inv); d.copy(dir).transformDirection(inv);
    const ox = o.x, oy = o.y, oz = o.z, dx = d.x, dy = d.y, dz = d.z, I = geo.index?.array, dr = geo.drawRange;
    const from = Math.max(0, dr.start), to = Math.min(I ? I.length : pos.count, dr.start + dr.count), cull = mat.side === THREE.FrontSide, flip = mat.side === THREE.BackSide;
    for (let t = from; t + 2 < to; t += 3) {
      const a = (I ? I[t] : t) * 3, b = (I ? I[t + 1] : t + 1) * 3, c = (I ? I[t + 2] : t + 2) * 3;
      const ax = P[a], ay = P[a + 1], az = P[a + 2], e1x = P[b] - ax, e1y = P[b + 1] - ay, e1z = P[b + 2] - az, e2x = P[c] - ax, e2y = P[c + 1] - ay, e2z = P[c + 2] - az;
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      let dn = dx * nx + dy * ny + dz * nz, s: number;
      if (dn > 0) { if (cull) continue; s = 1; } else if (dn < 0) { if (flip) continue; s = -1; dn = -dn; } else continue;
      const qx = ox - ax, qy = oy - ay, qz = oz - az;
      const u = s * (dx * (qy * e2z - qz * e2y) + dy * (qz * e2x - qx * e2z) + dz * (qx * e2y - qy * e2x)); if (u < 0) continue;
      const v = s * (dx * (e1y * qz - e1z * qy) + dy * (e1z * qx - e1x * qz) + dz * (e1x * qy - e1y * qx)); if (v < 0 || u + v > dn) continue;
      const q = -s * (qx * nx + qy * ny + qz * nz); if (q < 0) continue;
      p.set(ox + dx * q / dn, oy + dy * q / dn, oz + dz * q / dn).applyMatrix4(m.matrixWorld);
      const dist = p.distanceTo(origin); if (dist <= far && dist < best) { best = dist; bestZ = p.z; }
    }
  }
  return bestZ;
}

/** the upper median of bytes counted into 256 bins: what sorting them and taking [n >> 1] gives (0 for none) */
export function byteMedian(bins: Uint32Array, n: number): number {
  let left = n >> 1;
  if (n) for (let i = 0; i < 256; i++) { if (left < bins[i]) return i; left -= bins[i]; }
  return 0;
}

const nextFrame = (): Promise<void> => new Promise((done) => {
  let over = false; const end = (): void => { if (!over) { over = true; clearTimeout(late); setTimeout(done, 0); } };
  const late = setTimeout(end, 120);                                            // a hidden tab has no frames: the build still finishes
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(end); else end();
});
/** the player's own car is built in one go where it is waited for (a loading screen), and in stages while the menu behind which it loads is in use */
export const playerCarPace = { on: false };
const line: { rank: number; go: () => void }[] = [];
let serving = false;
/** Wait for one's turn: every caller, whichever car it builds, goes through one after another, a few milliseconds' worth in a frame. (One a frame, however small, made twelve cars
 *  wait for hundreds of frames: at the start of a race they were still not in when the show about them had ended.) */
export function ownFrame(rank = 0): Promise<void> { return new Promise((go) => { line.push({ rank, go }); if (!serving) void serve(); }); }
/** the same line, but ahead of the cars: the reporter the show opens on, and the player's own figure */
export const personFrame = (): Promise<void> => ownFrame(1);
/** steps taken and what they cost, for the timing tools */
export const lineStats = { who: 'car' as 'car' | 'person', person: { n: 0, ms: 0, max: 0 }, car: { n: 0, ms: 0, max: 0 }, waited: 0 };
/** who goes next: the highest rank, and of equals the one who came first. The reporter (1), the player's car (0.5), a car that only has to be finished (0), then the grid one car after
 *  another (carRank). Cars and people in turn was tried (2026-12-27): the reporter was twenty seconds late, eleven cars were half made and none was done at the green light */
export function nextInLine(q: readonly { rank: number }[]): number { let k = 0; for (let i = 1; i < q.length; i++) if (q[i].rank > q[k].rank) k = i; return k; }
let carSerial = 0;
/** the next car's place in the line */
export const carRank = (): number => -(++carSerial) / 1000;
/** the player's own figure: it sits in the car, so the first rivals go before it */
export const figureRank = (): number => -(carSerial + 3.5) / 1000;
async function serve(): Promise<void> {
  serving = true;
  while (line.length) { const w0 = performance.now(); await turn(); lineStats.waited += performance.now() - w0; const k = nextInLine(line); lineStats.who = line[k].rank === 1 ? 'person' : 'car'; line.splice(k, 1)[0].go(); void hear(); }
  serving = false;
}
/** when the step just let go stopped working. It runs in this same task, between these hops; the message that follows may only be heard after a frame has been drawn and
 *  shaders built, and that was all counted as the step's own (22 s for 5.5 s of work): each frame's allowance was gone after one step, and the cars waited behind the people */
async function hear(): Promise<void> { for (let i = 0; i < 24; i++) { await null; stepEnd = performance.now(); } }
/** set by the game: whether a step may run in this frame, how long the last one took (region.ts, its shared allowance), and what the steps of one frame may take together */
export const framePace: { may: (() => boolean) | null; spent: ((ms: number) => void) | null; perFrame: number } = { may: null, spent: null, perFrame: 3 };
const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel();
let stepAt = 0, stepEnd = 0, frameUsed = Infinity, heard: (() => void) | null = null;
if (channel) {
  channel.port1.onmessage = (): void => { const ms = Math.max(0, stepEnd - stepAt); frameUsed += ms; { const s = lineStats[lineStats.who]; s.n++; s.ms += ms; if (ms > s.max) s.max = ms; } framePace.spent?.(ms); const h = heard; heard = null; h?.(); };
  for (const p of [channel.port1, channel.port2]) (p as unknown as { unref?(): void }).unref?.();
}
let running: Promise<void> | null = null;                                       // the step let through last, until it has been timed
async function turn(): Promise<void> {
  if (running) await running;
  // a new frame since the last step? then its allowance is new too
  if (frameNow() !== frameAt || frameUsed >= framePace.perFrame || (framePace.may && !framePace.may())) { do await nextFrame(); while (framePace.may && !framePace.may()); frameUsed = 0; frameAt = frameNow(); }
  if (channel) { running = new Promise((r) => { heard = r; }); stepAt = stepEnd = performance.now(); channel.port2.postMessage(0); }      // heard right after the step that starts now
}
let frameAt = -1;
/** the page's own frame clock where there is one: the same all through a frame */
const frameNow = (): number => (typeof document === 'undefined' ? 0 : Number(document.timeline?.currentTime ?? 0));
