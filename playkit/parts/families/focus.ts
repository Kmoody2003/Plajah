// Foci: wands and staves that channel a spell. Frame: grip at the origin, +Y up the shaft to the head, the
// spell leaves from the `tip` socket at the head's centre.
import { circle } from '../math';
import { extrude, lathe, piece, place, sweep, torus } from '../mesh';
import type { CollisionShape, PartFamily, Piece, Socket, V2, V3 } from '../types';
import { PALETTE_PARAM, gem, glow, num, pal, runeRow, runesParam, str } from './common';

const HEADS = ['crystal', 'cage', 'crescent', 'orb'];

/** A lobed shaft section: `lobes` ridges, turned by `turn` radians. */
function lobed(r: number, lobes: number, n: number, turn: number, depth: number): V2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const rr = r * (1 - depth + depth * Math.cos(lobes * a) ** 2);
    return [Math.cos(a + turn) * rr, Math.sin(a + turn) * rr] as V2;
  });
}

export const FOCUS: PartFamily = {
  id: 'focus', version: 1, label: 'Focus (wand / staff)', category: 'weapon', budget: 'hand',
  blurb: 'Wands and staves: twisted or plain shaft, crystal, cage, crescent or orb head.',
  words: ['staff', 'stave', 'wand', 'rod', 'scepter', 'sceptre', 'focus', 'crook', 'cane'],
  requiredSockets: ['grip', 'tip'],
  symmetry: 'x',
  params: [
    { key: 'length', label: 'Length', kind: 'number', min: 0.28, max: 2, step: 0.01, def: 1.6, unit: 'm' },
    { key: 'head', label: 'Head', kind: 'choice', options: HEADS, def: 'crystal' },
    { key: 'headSize', label: 'Head size', kind: 'number', min: 0.03, max: 0.3, step: 0.005, def: 0.12, unit: 'm' },
    { key: 'shaft', label: 'Shaft', kind: 'choice', options: ['wood_dark', 'wood_light', 'bone', 'metal'], def: 'wood_dark' },
    { key: 'twist', label: 'Twist (turns)', kind: 'number', min: 0, max: 4, step: 0.25, def: 1.5 },
    runesParam(3, 8),
    PALETTE_PARAM,
  ],
  budgetFor: p => num(p, 'length') >= 0.9 ? 'large' : 'hand',
  name: p => `${num(p, 'length') < 0.6 ? 'Wand' : 'Staff'} (${str(p, 'head')}), ${Math.round(num(p, 'length') * 100)} cm`,
  generate(p, ctx) {
    const L = num(p, 'length'), S = Math.min(num(p, 'headSize'), L * 0.3), head = str(p, 'head');
    const staff = L >= 0.6;
    const shaftMat = str(p, 'shaft') === 'metal' ? pal(p).metal : str(p, 'shaft');
    const trim = pal(p).trim;
    const r0 = staff ? 0.016 + L * 0.002 : 0.008 + L * 0.008;
    const yBot = staff ? -L * 0.42 : -L * 0.18, yTop = yBot + L - S * 1.1;
    const pieces: Piece[] = [];

    // shaft: lobed section, twisted along its length, closing to a ferrule point
    const n = ctx.seg(staff ? 18 : 10, 5), ring = ctx.seg(12, 6) * 2;
    const turns = num(p, 'twist') * Math.PI * 2;
    const path: V3[] = Array.from({ length: n + 1 }, (_, i) => [0, yBot + (i / n) * (yTop - yBot), 0] as V3);
    pieces.push(piece('shaft', shaftMat, sweep(path, (_i, t) => lobed(r0 * (0.75 + 0.25 * Math.min(1, t * 3)) * (1 - 0.15 * t), 3, ring, turns * t, turns ? 0.18 : 0), { up: [0, 0, 1] }), { asym: turns !== 0 }));
    pieces.push(piece('ferrule', trim, lathe([[0, yBot - 0.03], [r0 * 0.8, yBot - 0.012], [r0 * 0.95, yBot + 0.02], [0, yBot + 0.025]], ctx.seg(10, 5))));
    pieces.push(piece('collar', trim, lathe([[0, yTop - 0.03], [r0 * 1.35, yTop - 0.03], [r0 * 1.5, yTop], [r0 * 1.2, yTop + 0.012], [0, yTop + 0.012]], ctx.seg(12, 6))));

    const hy = yTop + S * 0.55;
    let headShape: CollisionShape = { type: 'sphere', center: [0, hy, 0], r: S * 0.6 };
    const crystal = (h: number, w: number, y: number) => lathe([[0, y - h * 0.35], [w, y], [w * 0.8, y + h * 0.35], [0, y + h * 0.65]], 6);
    if (head === 'crystal') {
      pieces.push(piece('crystal', gem(p), crystal(S * 1.1, S * 0.32, hy - S * 0.1)));
      for (const s of [1, -1]) pieces.push(piece('shard', gem(p), place(crystal(S * 0.5, S * 0.13, 0), { r: [0, 0, s * 0.5], t: [s * S * 0.28, hy - S * 0.25, 0] }), { minor: true }));
      headShape = { type: 'capsule', a: [0, hy - S * 0.485 + S * 0.34, 0], b: [0, hy + S * 0.615 - S * 0.34, 0], r: S * 0.34 };
    } else if (head === 'cage') {
      pieces.push(piece('core', gem(p), crystal(S * 0.8, S * 0.25, hy)));
      const tines = 4, m = ctx.seg(10, 4);
      for (let k = 0; k < tines; k++) {
        const a = (k / tines) * Math.PI * 2 + Math.PI / 4;
        const tp: V3[] = Array.from({ length: m + 1 }, (_, i) => {
          const t = i / m, r = r0 * 1.2 + Math.sin(Math.PI * t) * S * 0.42;
          return [Math.cos(a) * r, yTop + t * S * 1.05, Math.sin(a) * r] as V3;
        });
        pieces.push(piece(`tine-${k}`, trim, sweep(tp, (_i, t) => circle(ctx.seg(6, 4), 0.0055 * (1 - 0.5 * t)), { up: [0, 1, 0] })));
      }
      const Rt = r0 * 1.2 + S * 0.42;
      headShape = { type: 'cylinder', center: [0, yTop + S * 0.525, 0], halfHeight: S * 0.53, r: Rt * 0.85 };
    } else if (head === 'crescent') {
      const m = ctx.seg(14, 5), R = S * 0.62, w = S * 0.16;
      const outline: V2[] = [];
      for (let i = 0; i <= m; i++) { const a = Math.PI * (0.1 + 0.8 * (i / m)); outline.push([-Math.cos(a) * R, Math.sin(a) * R * 1.05]); }
      for (let i = m; i >= 0; i--) { const a = Math.PI * (0.18 + 0.64 * (i / m)); outline.push([-Math.cos(a) * (R - w), Math.sin(a) * (R - w) * 0.85 + w * 0.6]); }
      pieces.push(piece('crescent', pal(p).metal, place(extrude(outline, 0.014, 0.0025), { r: [0, Math.PI / 2, 0], t: [0, yTop - S * 0.1, 0] })));
      pieces.push(piece('orb', glow(p), lathe(Array.from({ length: 7 }, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / 6; return [i === 0 || i === 6 ? 0 : Math.cos(a) * S * 0.14, yTop + S * 0.5 + Math.sin(a) * S * 0.14] as V2; }), ctx.seg(10, 6))));
      headShape = { type: 'box', center: [0, yTop + S * 0.4, 0], half: [0.012, S * 0.55, R + 0.01] };
    } else {
      const m = ctx.seg(10, 5);
      pieces.push(piece('orb', glow(p), lathe(Array.from({ length: m + 1 }, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / m; return [i === 0 || i === m ? 0 : Math.cos(a) * S * 0.42, hy + Math.sin(a) * S * 0.42] as V2; }), ctx.seg(14, 6))));
      pieces.push(piece('halo', trim, place(torus(S * 0.5, S * 0.035, ctx.seg(20, 8), ctx.seg(6, 4)), { r: [Math.PI / 2, 0, 0], t: [0, hy, 0] })));
      headShape = { type: 'sphere', center: [0, hy, 0], r: S * 0.5 };
    }

    const runes = Math.min(num(p, 'runes'), Math.floor((yTop - 0.06 - (staff ? 0.12 : 0.04)) / (r0 * 1.5)));
    if (runes > 0) pieces.push(...runeRow(ctx, { origin: [r0 * 0.78, yTop - 0.05 - r0 * 1.3, 0], along: [0, -1, 0], normal: [1, 0, 0], count: runes, cell: r0 * 1.2, mat: glow(p), mirror: true }));

    const sockets: Socket[] = [
      { name: 'grip', kind: 'grip', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      ...(staff ? [{ name: 'grip_off', kind: 'grip_off' as const, pos: [0, -L * 0.25, 0] as V3, up: [0, 1, 0] as V3, fwd: [0, 0, 1] as V3 }] : []),
      staff ? { name: 'back', kind: 'back', pos: [0, (yBot + yTop) / 2, 0], up: [0, 1, 0], fwd: [0, 0, 1] }
        : { name: 'hip', kind: 'hip', pos: [0, 0, 0], up: [0, -1, 0], fwd: [0, 0, 1] },
      { name: 'tip', kind: 'tip', pos: [0, head === 'crescent' ? yTop + S * 0.5 : hy, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
    ];
    const collision: CollisionShape[] = [{ type: 'capsule', a: [0, yBot - 0.02, 0], b: [0, yTop, 0], r: r0 * 1.6 }, headShape];
    return { pieces, sockets, collision };
  },
};
