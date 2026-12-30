// Three assemblies to start from. Each is built with the same steps a person would take, so each is also a check on them.

import { STILL, compose, spin, type Pose, type V3 } from './math';
import { addLib, emptyAssembly, fit, itemOf, defOf, join, link, pointsOf, type JoinAsk } from './assembly';
import type { Assembly, End } from './types';

/** A little builder: names in, ids out. Stops loudly if a step does not work. */
function maker(name: string) {
  let asm: Assembly = emptyAssembly(name);
  const end = (item: string, point: string): End => { const d = defOf(asm, item), p = d && pointsOf(d.shape).find(q => q.id === point); if (!p) throw new Error(`No point ${point} on ${item}`); return { item, point: p }; };
  return {
    add(part: string, params: Record<string, number | string>, label?: string, pose?: Pose) { const r = addLib(asm, part, params, { pose }); asm = r.asm; if (label) asm = { ...asm, items: asm.items.map(i => (i.id === r.id ? { ...i, name: label } : i)) }; return r.id; },
    join(kind: JoinAsk['kind'], a: [string, string], b: [string, string], more: Partial<JoinAsk> = {}) { const r = join(asm, { kind, a: end(...a), b: end(...b), turn: 0, ...more }); if (!r.ok) throw new Error(r.why); asm = r.asm; return r.id; },
    fit(part: string, params: Record<string, number | string>, to: [string, string]) { const r = fit(asm, part, params, end(...to)); if (!r.ok) throw new Error(r.why); asm = r.asm; return r.id; },
    link(ask: Parameters<typeof link>[1]) { const r = link(asm, ask); if (!r.ok) throw new Error(r.why); asm = r.asm; return r.id; },
    get asm() { return asm; }, item: (id: string) => itemOf(asm, id)!,
  };
}

export const FOUR_BAR = { ground: 100, crank: 30, coupler: 90, rocker: 70 };
/** Four bars and four pins. Turn the crank and the rocker swings to and fro. */
export function fourBar(): Assembly {
  const m = maker('Four-bar linkage'), bar = (length: number, label: string, pose?: Pose) => m.add('link-bar', { length }, label, pose), L = FOUR_BAR;
  const base = bar(L.ground, 'Base bar', STILL), crank = bar(L.crank, 'Crank'), rocker = bar(L.rocker, 'Rocker'), coupler = bar(L.coupler, 'Coupler');
  m.join('hinge', [base, 'hole-a-top'], [crank, 'hole-a-bottom'], { name: 'Crank', turn: 1.05 });
  m.join('hinge', [base, 'hole-b-top'], [rocker, 'hole-a-bottom'], { name: 'Rocker', turn: 1.75 });
  m.join('hinge', [crank, 'hole-b-top'], [coupler, 'hole-a-bottom'], { name: 'Crank to coupler', turn: -0.75 });
  m.join('hinge', [rocker, 'hole-b-top'], [coupler, 'hole-b-bottom'], { name: 'Rocker to coupler', turn: undefined });
  for (const [on, hole] of [[base, 'hole-a-bottom'], [base, 'hole-b-bottom'], [crank, 'hole-b-bottom'], [rocker, 'hole-b-bottom']]) { const pin = m.add('round-pin', { d: 6, length: 10 }); m.join('fixed', [on, hole], [pin, 'end-a'], { flip: true }); }
  return m.asm;
}

/** A NEMA 17 turns a lead screw and the carriage slides along two rods. One turn is 8 mm. */
export function linearStage(): Assembly {
  const m = maker('Linear stage'), long = 200, lying: Pose = compose({ t: [0, 0, 30], q: [0, 0, 0, 1] }, { t: [0, 0, 0], q: compose({ t: [0, 0, 0], q: spin([0, 0, 1], Math.PI / 2) }, { t: [0, 0, 0], q: spin([1, 0, 0], Math.PI / 2) }).q });
  const four = (r: number, d: number) => [[r, r], [-r, r], [-r, -r], [r, -r]].map(([x, y]) => `${x} ${y} ${d}`).join('; ');
  const front = m.add('drilled-plate', { w: 100, h: 60, t: 8, holes: `0 0 22.4; -38 0 8; 38 0 8; ${four(15.5, 3.4)}` }, 'Motor plate', lying), motor = m.add('nema17-motor', { body: '48', shaft: 'None' }, 'Motor');
  m.join('fixed', [front, 'hole-1-bottom'], [motor, 'face']); for (let i = 4; i <= 7; i++) m.fit('socket-screw', { size: 'M3', length: 12 }, [front, `hole-${i}-top`]);
  const screw = m.add('lead-screw', { length: long - 4 }, 'Lead screw'), turns = m.join('hinge', [motor, 'shaft'], [screw, 'end-a'], { name: 'Motor turns the screw' });
  const rods = [2, 3].map((h, i) => { const r = m.add('round-rod', { d: '8', length: long }, i ? 'Rod, right' : 'Rod, left'); m.join('fixed', [front, `hole-${h}-bottom`], [r, 'end-a'], { flip: true }); return r; });
  const back = m.add('drilled-plate', { w: 100, h: 60, t: 8, holes: '0 0 22; -38 0 8; 38 0 8' }, 'End plate'); m.join('fixed', [rods[0], 'end-b'], [back, 'hole-2-top'], { flip: true }); m.join('fixed', [rods[1], 'end-b'], [back, 'hole-3-top'], { flip: true });
  const bearing = m.add('ball-bearing', { series: '608' }, 'End bearing'); m.join('fixed', [back, 'hole-1-bottom'], [bearing, 'outside'], { flip: true });
  const car = m.add('drilled-plate', { w: 100, h: 60, t: 24, holes: `0 0 10.2; -38 0 15; 38 0 15; ${four(5.75, 3)}` }, 'Carriage'), bush = [2, 3].map(h => { const b = m.add('linear-bearing', { size: 'LM8UU' }); m.join('fixed', [car, `hole-${h}-bottom`], [b, 'outside'], { flip: true }); return b; });
  const nut = m.add('lead-nut', {}, 'Lead screw nut'); m.join('fixed', [car, 'hole-1-bottom'], [nut, 'flange']); for (let i = 1; i <= 4; i++) m.fit('socket-screw', { size: 'M3', length: 10 }, [nut, `hole-${i}-bottom`]);
  // The slide reads nought with the carriage half way. It may go 65 mm either way.
  const slides = m.join('slider', [rods[0], 'middle'], [bush[0], 'centre'], { name: 'Carriage', flip: true, limits: { minGap: -65, maxGap: 65 } });
  m.join('cylinder', [rods[1], 'middle'], [bush[1], 'centre'], { name: 'Second rod', flip: true, limits: { minTurn: 0, maxTurn: 0, minGap: -65, maxGap: 65 } });
  m.link({ kind: 'screw', a: turns, b: slides }); return m.asm;
}

/** A breadboard, a post you can raise and turn, and a cuvette on top. */
export function opticalPost(): Assembly {
  const m = maker('Optical post'), foot = 0.37 * 25.4, board = m.add('breadboard', { nx: 8, ny: 8 }, 'Breadboard', STILL), base = m.add('post-base', {}, 'Base'), holder = m.add('post-holder', { length: '75' }, 'Post holder'), post = m.add('optical-post', { length: '75' }, 'Post');
  m.join('fixed', [board, 'hole-4-4'], [base, 'bottom']);
  for (const h of ['hole-3-4', 'hole-5-4']) { const w = m.add('washer', { size: 'M6' }), s = m.add('socket-screw', { size: 'M6', length: 16 }); m.join('fixed', [board, h], [w, 'side-bottom'], { gap: foot }); m.join('fixed', [w, 'side-top'], [s, 'head']); }
  m.join('fixed', [base, 'top'], [holder, 'base']); m.fit('socket-screw', { size: 'M6', length: 10 }, [base, 'seat']);
  m.join('cylinder', [holder, 'floor'], [post, 'base'], { name: 'Height and turn', gap: 30, limits: { minGap: 0, maxGap: 55 } });
  const table = m.add('drilled-plate', { w: 40, h: 40, t: 5, holes: '0 0 4.2' }, 'Sample plate'); m.join('fixed', [post, 'top'], [table, 'hole-1-bottom']);
  const cell = m.add('cuvette', {}, 'Cuvette'); m.join('fixed', [table, 'top'], [cell, 'bottom']); return m.asm;
}

export interface Example { id: string; name: string; about: string; make: () => Assembly; /** The joint to try first. */ play: string }
export const EXAMPLES: Example[] = [
  { id: 'four-bar', name: 'Four-bar linkage', about: 'Four bars on pins. Turn the crank and watch the rocker swing.', make: fourBar, play: 'Crank' },
  { id: 'linear-stage', name: 'Linear stage', about: 'A motor and a lead screw push a carriage along two rods.', make: linearStage, play: 'Motor turns the screw' },
  { id: 'optical-post', name: 'Optical post', about: 'A post on a breadboard. Raise it, turn it, hold a sample.', make: opticalPost, play: 'Height and turn' },
];
export type { V3 };
