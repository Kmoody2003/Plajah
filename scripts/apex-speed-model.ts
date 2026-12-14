// The chase camera's sense of speed as numbers, for a before/after table: field of view, camera distance/height, pitch, where the horizon
// sits, how fast the road surface beside the car streams down the screen (screen heights per second at the 15%-from-bottom row), how fast
// a roadside post 5 m off the car's line crosses the screen near the edge, the shake in pixels at 720p and the motion-blur shutter.
// usage: npx tsx scripts/apex-speed-model.ts            (the "before" numbers are the 12-13 rig, copied here)
import { MPH, speedFeel, speedView } from '../games/apex/src/speedFeel';

const ASPECT = 16 / 9, PX_H = 720;
interface Rig { vfov: number; dist: number; h: number; ahead: number; aimH: number; shakePx: number; motion: number; streak: number }

function before(mps: number): Rig {
  const fx = Math.max(0, Math.min(1, Math.pow(Math.max(0, Math.min(1, (Math.abs(mps) * MPH - 20) / 105)), 0.7)));
  const mph = Math.abs(mps) * MPH, sm = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
  const danger = sm((mph - 95) / 75);
  const vfov = 54 + 20 * fx + 9 * danger, dist = 6.0 * (1 - 0.14 * fx - 0.06 * danger), h = 2.0 * (1 - 0.18 * fx - 0.08 * danger);
  const shakeM = 0.006 * sm((mph - 50) / 40) + 0.05 * danger;
  const pxPerRad = PX_H / 2 / Math.tan(vfov * Math.PI / 360);
  return { vfov, dist, h, ahead: 15 + 12 * fx, aimH: 1.3, shakePx: shakeM / dist * pxPerRad, motion: 0.18 + 0.32 * fx, streak: fx * 0.026 };
}
function after(mps: number): Rig {
  const sf = speedFeel(mps), v = speedView(0);
  const pxPerRad = PX_H / 2 / Math.tan(sf.fov * Math.PI / 360);
  return { vfov: sf.fov, dist: 6.0 * sf.camDist, h: 2.0 * sf.camH, ahead: v.aheadM + v.aheadFx * sf.fx, aimH: v.aimH - v.aimDrop * sf.fx, shakePx: sf.shakeDeg * Math.PI / 180 * pxPerRad, motion: sf.motion, streak: sf.streak };
}

function measure(r: Rig, mps: number) {
  const pitch = Math.atan2(r.h - r.aimH, r.dist + r.ahead);                     // down, radians
  const t = Math.tan(r.vfov * Math.PI / 360);
  const horizon = 0.5 + Math.tan(pitch) / t / 2;                              // fraction of screen height from the bottom
  // the road row at 15% from the bottom: its depression angle, the ground distance there and the screen speed of the ground through it
  const yN = 0.15 * 2 - 1, ang = pitch + Math.atan(-yN * t);
  const d = r.h / Math.tan(ang);
  const dAng = mps * Math.sin(ang) ** 2 / r.h;                                   // rad/s
  const flow = dAng / Math.cos(ang - pitch) ** 2 / (2 * t);                     // screen heights per second
  // a post 5 m to the side: angle off the view axis when it is 85% of the way to the screen edge, and its speed across the screen there
  const tx = t * ASPECT, xEdge = 0.85, th = Math.atan(xEdge * tx), along = 5 / Math.tan(th);
  const dTh = mps * 5 / (25 + along * along);
  const edgeFlow = dTh / Math.cos(th) ** 2 / (2 * tx);                          // screen widths per second
  return { pitchDeg: +(pitch * 180 / Math.PI).toFixed(1), horizon: +horizon.toFixed(2), roadRowM: +(d - r.dist).toFixed(1), roadFlow: +flow.toFixed(2), postFlow: +edgeFlow.toFixed(2) };
}

const rows: Record<string, unknown>[] = [];
for (const mph of [30, 70, 120]) for (const [name, f] of [['before', before], ['after', after]] as const) {
  const mps = mph / MPH, r = f(mps), m = measure(r, mps);
  rows.push({ mph, rig: name, vfov: +r.vfov.toFixed(1), hfov: +(2 * Math.atan(Math.tan(r.vfov * Math.PI / 360) * ASPECT) * 180 / Math.PI).toFixed(1), distM: +r.dist.toFixed(2), heightM: +r.h.toFixed(2), ...m, shakePx: +r.shakePx.toFixed(2), shutter: +r.motion.toFixed(2), streak: +r.streak.toFixed(3) });
}
console.table(rows);
