/** Riding a train: which one to take, where the coach is on the line, and what is out of the windows. Pure (tests/railRide.test.ts). */
import type { RailLine, RailNetwork, Train } from '../sim/rail';
import { sampleAt } from '../sim/geom';
import { profileModeAt, profileY, type RailProfile } from '../sim/railProfile';

/** the coach you ride is the one in the middle: a train that turns round at the end of its line keeps it where it is */
export const RIDE_CAR = 2;
export interface CoachPose { x: number; y: number; z: number; yaw: number; pitch: number }
/** the middle of the coach, as metres along the line */
export const coachAt = (t: Pick<Train, 's' | 'dir' | 'carLen'>): number => t.s - t.dir * (RIDE_CAR + 0.5) * t.carLen;

/** where the coach stands at `s` along the line, looking the way `sense` runs: hung between its two bogies, so it takes curves and grades without corners */
export function coachPose(P: RailProfile, s: number, sense: 1 | -1, lane: number, out: CoachPose): CoachPose {
  const c = (v: number): number => Math.max(0, Math.min(P.len, v)), f = sampleAt(P.pts, P.cum, c(s + sense * 8.5)), r = sampleAt(P.pts, P.cum, c(s - sense * 8.5)), fy = profileY(P, c(s + sense * 8.5)), ry = profileY(P, c(s - sense * 8.5));
  const fx = f.x - f.dz * lane, fz = f.z + f.dx * lane, rx = r.x - r.dz * lane, rz = r.z + r.dx * lane;
  out.x = (fx + rx) / 2; out.z = (fz + rz) / 2; out.y = (fy + ry) / 2; out.yaw = Math.atan2(fx - rx, fz - rz); out.pitch = -Math.atan2(fy - ry, Math.hypot(fx - rx, fz - rz) || 1);
  return out;
}

/** the tunnel alongside, as metres ahead of the coach (from, to) within `reach`; null in the open. The nearest one, if there are two. */
export function boreBeside(P: RailProfile, s: number, sense: 1 | -1, reach = 45): [number, number] | null {
  const far = (r: [number, number]): number => Math.max(0, r[0], -r[1]);
  let best: [number, number] | null = null, a: number | null = null;
  for (let d = -reach; d <= reach + 5; d += 5) {
    const q = s + sense * d, on = d <= reach && q >= 0 && q <= P.len && profileModeAt(P, q) === 'tunnel';
    if (on) a ??= d; else if (a !== null) { const r: [number, number] = [a, d - 5]; if (!best || far(r) < far(best)) best = r; a = null; }
  }
  return best && [best[0] <= -reach ? -1e4 : best[0] - 2.5, best[1] >= reach ? 1e4 : best[1] + 2.5];
}
/** how much of the coach is out in the open, 0 to 1 */
export const openAir = (bore: [number, number] | null): number => (bore ? 1 - Math.max(0, Math.min(11, bore[1]) - Math.max(-11, bore[0])) / 22 : 1);

export const rideable = (t: Train, line: RailLine): boolean => t.kind === 'passenger' && !!t.trip && !line.city && !t.manual && !(t.layover > 0);
/** passenger trains you could sit in now, best ride first: the mountain lines, moving, with a good way still to go */
export function bestTrains(net: Pick<RailNetwork, 'lines'>, trains: Train[], now: number): Train[] {
  const score = (t: Train): number => { const l = net.lines[t.line], left = t.trip!.arr[t.trip!.arr.length - 1] - now; return (l.scenic ? 1000 : 0) + (t.state === 'run' ? 300 : -Math.min(300, t.dwell)) + Math.min(900, left) * 0.8; };
  return trains.filter((t) => rideable(t, net.lines[t.line])).sort((a, b) => score(b) - score(a));
}
