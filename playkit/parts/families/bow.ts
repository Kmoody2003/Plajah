// Bows: longbow, recurve, composite. Frame: grip at the origin, limbs along ±Y, the arrow flies toward +Z, the
// string sits behind on -Z. Limb width runs across X.
import { circle, roundRect } from '../math';
import { bevelBox, lathe, piece, place, sweep } from '../mesh';
import type { CollisionShape, PartFamily, Piece, Socket, V3 } from '../types';
import { PALETTE_PARAM, glow, num, pal, runeRow, runesParam, str } from './common';

const STYLES = ['longbow', 'recurve', 'composite'];

export const BOW: PartFamily = {
  id: 'bow', version: 1, label: 'Bow', category: 'weapon', budget: 'large',
  blurb: 'Longbows, recurves and composite bows with a wrapped grip, arrow rest and string.',
  words: ['bow', 'longbow', 'recurve', 'shortbow', 'warbow'],
  requiredSockets: ['grip', 'back', 'tip'],
  symmetry: 'x',
  params: [
    { key: 'span', label: 'Span (tip to tip)', kind: 'number', min: 0.8, max: 1.9, step: 0.01, def: 1.4, unit: 'm' },
    { key: 'style', label: 'Style', kind: 'choice', options: STYLES, def: 'recurve' },
    { key: 'limbWidth', label: 'Limb width', kind: 'number', min: 0.02, max: 0.06, step: 0.002, def: 0.036, unit: 'm' },
    { key: 'bend', label: 'Limb bend', kind: 'number', min: 0.04, max: 0.2, step: 0.005, def: 0.09, unit: 'm' },
    { key: 'limbs', label: 'Limbs made of', kind: 'choice', options: ['wood_light', 'wood_dark', 'bone', 'metal'], def: 'wood_dark' },
    runesParam(4, 10),
    PALETTE_PARAM,
  ],
  name: p => `${str(p, 'style')[0].toUpperCase()}${str(p, 'style').slice(1)}, ${Math.round(num(p, 'span') * 100)} cm`,
  generate(p, ctx) {
    const span = num(p, 'span'), half = span / 2, lw = num(p, 'limbWidth') / 2, bend = num(p, 'bend');
    const style = str(p, 'style');
    const limbMat = str(p, 'limbs') === 'metal' ? pal(p).metal : str(p, 'limbs') === 'wood_light' && style === 'composite' ? 'bone' : str(p, 'limbs');
    const riserH = 0.1 + span * 0.04;
    const pieces: Piece[] = [];
    const lt = lw * 0.42;

    // a limb from the riser to the tip; the tip pulls back toward the string, a recurve flips forward at the end
    const zAt = (t: number) => {
      const base = -bend * t * t;
      if (style === 'recurve') return base + (t > 0.78 ? bend * 0.5 * ((t - 0.78) / 0.22) ** 2 : 0);
      if (style === 'composite') return base - bend * 0.35 * Math.sin(Math.PI * t);
      return base;
    };
    const n = ctx.seg(16, 5);
    const y0 = riserH * 0.45;
    const path: V3[] = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [0, y0 + t * (half - y0), zAt(t)] as V3; });
    const limb = sweep(path, (_i, t) => roundRect(lw * (1 - 0.55 * t), lt * (1 - 0.35 * t), lt * 0.45 * (1 - 0.35 * t), 1), { up: [0, 0, 1] });
    pieces.push(piece('limb-upper', limbMat, limb));
    pieces.push(piece('limb-lower', limbMat, place(limb, { s: [1, -1, 1] })));
    // nock caps
    const tip: V3 = path[n];
    for (const s of [1, -1]) pieces.push(piece(`nock-${s > 0 ? 'top' : 'bottom'}`, pal(p).trim, place(lathe([[0, -0.012], [lw * 0.55, -0.01], [lw * 0.55, 0.012], [0, 0.02]], ctx.seg(8, 4)), { s: [1, s, 1], t: [0, s * tip[1], tip[2]] }), { minor: true }));

    // riser, grip wrap, arrow rest
    const rd = lt * 1.2;
    pieces.push(piece('riser', style === 'composite' ? pal(p).metal : limbMat, bevelBox(lw * 1.05, riserH / 2 + 0.01, rd, 0.004)));
    pieces.push(piece('grip', 'leather', place(lathe([[0, -0.05], [lw * 1.12, -0.05], [lw * 1.2, 0], [lw * 1.12, 0.05], [0, 0.05]], ctx.seg(10, 6)), { s: [1, 1, (rd * 1.15) / (lw * 1.2)] })));
    pieces.push(piece('rest', pal(p).trim, place(bevelBox(0.006, 0.004, 0.012, 0.0015), { t: [0, 0.058, rd + 0.008] }), { minor: true }));

    // string: straight, tip to tip, behind the limbs
    const sr = 0.0016;
    pieces.push(piece('string', 'string', sweep([[0, -tip[1], tip[2] - 0.004], [0, tip[1], tip[2] - 0.004]], () => circle(ctx.seg(6, 4), sr), { up: [0, 0, 1] })));

    const runes = num(p, 'runes');
    if (runes > 0) {
      const cell = Math.min(0.02, lw * 1.1);
      const count = Math.min(runes, Math.floor((half - y0) * 0.5 / (cell * 1.25)));
      pieces.push(...runeRow(ctx, { origin: [0, y0 + 0.03, zAt(0.05) + lt * 0.98], along: [0, 1, 0], normal: [0, 0, 1], count, cell, mat: glow(p) }));
    }

    const sockets: Socket[] = [
      { name: 'grip', kind: 'grip', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      { name: 'back', kind: 'back', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      { name: 'nock', kind: 'tip', pos: [0, 0.06, tip[2] - 0.004], up: [0, 0, 1], fwd: [0, 1, 0] },
      { name: 'tip', kind: 'tip', pos: [0, 0.06, lt * 1.2 + 0.02], up: [0, 0, 1], fwd: [0, 1, 0] },
    ];
    const zs = path.map(q => q[2]);
    const zMin = Math.min(...zs, tip[2] - 0.006) - lt, zMax = Math.max(...zs, lt * 1.2 + 0.02) + lt;
    const collision: CollisionShape[] = [
      { type: 'box', center: [0, 0, (zMin + zMax) / 2], half: [lw * 1.25, half + 0.02, (zMax - zMin) / 2 + 0.01] },
    ];
    return { pieces, sockets, collision };
  },
};
