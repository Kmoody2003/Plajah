// Ways to set the table while the feel is being judged. Each one tests a different part of the physics.
import type { BallState, TableShape, rack as Rack } from '../../../playkit/physics/billiards';
interface SetUp { balls: BallState[]; aim: number; /** Where to strike to begin with. */ top?: number; raise?: number }
const at = (id: number, x: number, y: number): BallState => ({ id, x, y, pocket: -1 });
/** Aim that sends ball `o` towards a point: through the spot where the cue ball must be when they touch. */
const through = (c: BallState, o: BallState, px: number, py: number, R: number): number => { const l = Math.hypot(px - o.x, py - o.y), gx = o.x - ((px - o.x) / l) * 2 * R, gy = o.y - ((py - o.y) / l) * 2 * R; return Math.atan2(gy - c.y, gx - c.x); };
export const RACKS = {
  eight: { name: '8-ball rack', say: 'Break when you are ready.', make: (t: TableShape, seed: number, rack: typeof Rack): SetUp => ({ balls: rack(t, 'eight', seed), aim: 0 }) },
  nine: { name: '9-ball rack', say: 'Break when you are ready.', make: (t: TableShape, seed: number, rack: typeof Rack): SetUp => ({ balls: rack(t, 'nine', seed), aim: 0 }) },
  straight: { name: 'Straight in', say: 'Strike the middle to stop, high to follow, low to draw back.', make: (t: TableShape): SetUp => { const o = at(1, 0.62, 0.21), p = t.pockets[1], l = Math.hypot(p.x - o.x, p.y - o.y), c = at(0, o.x - ((p.x - o.x) / l) * 0.62, o.y - ((p.y - o.y) / l) * 0.62); return { balls: [c, o], aim: Math.atan2(o.y - c.y, o.x - c.x) }; } },
  cut: { name: 'Cut shots', say: 'Six balls, six pockets. The line shows the first one.', make: (t: TableShape): SetUp => { const c = at(0, -0.35, 0), o = [at(1, 0.55, 0.3), at(2, 0.5, -0.32), at(3, 0.05, 0.36), at(4, -0.05, -0.38), at(5, -0.85, 0.28), at(6, -0.9, -0.25)]; return { balls: [c, ...o], aim: through(c, o[0], t.pockets[1].x, t.pockets[1].y, t.R) }; } },
  bank: { name: 'Bank shot', say: 'Bank the ball off the long rail into the side.', make: (t: TableShape): SetUp => { const o = at(3, 0.42, 0.05), c = at(0, -0.1, -0.22); return { balls: [c, o], aim: through(c, o, 0.19, t.hy, t.R) }; } },
  frozen: { name: 'Cluster', say: 'Seven balls touching. Open them up.', make: (t: TableShape): SetUp => { const d = 2 * t.R + 1e-5, h = 0.8660254 * d; return { balls: [at(0, -0.55, 0.1), at(1, 0.4, 0), at(2, 0.4 + d, 0), at(3, 0.4 - d, 0), at(4, 0.4 + d / 2, h), at(5, 0.4 - d / 2, h), at(6, 0.4 + d / 2, -h), at(7, 0.4 - d / 2, -h)], aim: Math.atan2(-0.1, 0.95) }; } },
  jump: { name: 'Jump shot', say: 'The cue is raised. Hit firmly to hop the 8.', make: (): SetUp => ({ balls: [at(0, -0.4, 0), at(8, -0.02, 0), at(1, 0.75, 0)], aim: 0, raise: 0.33 }) },
};
export type RackId = keyof typeof RACKS;
