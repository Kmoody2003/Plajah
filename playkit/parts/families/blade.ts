// Blades: daggers to greatswords. Frame: grip centre at the origin, +Y toward the tip, cutting edges ±Z, flats ±X.
import { circle } from '../math';
import { bevelBox, lathe, piece, place, sweep, torus } from '../mesh';
import type { CollisionShape, PartFamily, Piece, Socket, V2, V3 } from '../types';
import { PALETTE_PARAM, gem, glow, num, pal, runeRow, runesParam, str } from './common';

const SHAPES = ['straight', 'leaf', 'tanto', 'curved'];

function widthAt(shape: string, t: number): number {
  const tip = (from: number, k = 0.8) => t < from ? 1 : Math.max(0, 1 - (t - from) / (1 - from)) ** k;
  switch (shape) {
    case 'leaf': return (0.72 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.05))) * tip(0.72, 0.9);
    case 'tanto': return (1 - 0.05 * t) * tip(0.86, 1);
    default: return (1 - 0.25 * t) * tip(0.8);
  }
}

/** Lens section with an optional fuller: x = flat (thickness), y = edge (width). */
function lens(w: number, th: number, fuller: number): V2[] {
  const f = th * (1 - fuller);
  const half: V2[] = [[0, w], [th * 0.45, w * 0.7], [th * 0.9, w * 0.35], [f, w * 0.12], [f, -w * 0.12], [th * 0.9, -w * 0.35], [th * 0.45, -w * 0.7], [0, -w]];
  return [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y] as V2)];
}

export const BLADE: PartFamily = {
  id: 'blade', version: 1, label: 'Blade', category: 'weapon', budget: 'hand',
  blurb: 'Daggers, swords and greatswords: blade shape, fuller, guard, grip and pommel.',
  words: ['blade', 'dagger', 'knife', 'sword', 'greatsword', 'longsword', 'shortsword', 'sabre', 'saber', 'katana', 'dirk', 'stiletto', 'tanto', 'seax', 'machete'],
  requiredSockets: ['grip', 'sheath', 'tip'],
  symmetry: 'x',
  params: [
    { key: 'length', label: 'Overall length', kind: 'number', min: 0.2, max: 1.8, step: 0.01, def: 0.4, unit: 'm' },
    { key: 'width', label: 'Blade width', kind: 'number', min: 0.015, max: 0.08, step: 0.0025, def: 0.03, unit: 'm' },
    { key: 'shape', label: 'Blade shape', kind: 'choice', options: SHAPES, def: 'leaf' },
    { key: 'blade', label: 'Blade made of', kind: 'choice', options: ['metal', 'bone'], def: 'metal' },
    { key: 'fuller', label: 'Fuller groove', kind: 'bool', def: true },
    { key: 'guard', label: 'Guard', kind: 'choice', options: ['none', 'bar', 'swept', 'disc'], def: 'bar' },
    { key: 'grip', label: 'Grip length', kind: 'number', min: 0.07, max: 0.4, step: 0.01, def: 0.1, unit: 'm' },
    { key: 'pommel', label: 'Pommel', kind: 'choice', options: ['ball', 'spike', 'ring'], def: 'ball' },
    { key: 'gem', label: 'Guard gems', kind: 'bool', def: false },
    runesParam(4, 10),
    PALETTE_PARAM,
  ],
  budgetFor: p => num(p, 'length') >= 1 ? 'large' : 'hand',
  name(p) {
    const L = num(p, 'length');
    const kind = L < 0.46 ? 'dagger' : L < 0.7 ? 'shortsword' : L < 1.0 ? 'sword' : 'greatsword';
    const what = str(p, 'blade') === 'bone' ? `Bone ${kind}` : `${kind[0].toUpperCase()}${kind.slice(1)}`;
    return `${what}, ${Math.round(L * 100)} cm`;
  },
  generate(p, ctx) {
    const L = num(p, 'length'), w0 = num(p, 'width') / 2, gL = Math.min(num(p, 'grip'), L * 0.4);
    const shape = str(p, 'shape'), bone = str(p, 'blade') === 'bone';
    const metal = pal(p).metal, trim = pal(p).trim, bladeMat = bone ? 'bone' : metal;
    const guardKind = str(p, 'guard'), pommel = str(p, 'pommel');
    const pieces: Piece[] = [];
    const rg = 0.0135 + gL * 0.012;

    // grip
    const gy = gL / 2;
    pieces.push(piece('grip', 'leather', lathe([[0, -gy], [rg * 0.9, -gy], [rg * 1.06, -gL * 0.12], [rg * 1.06, gL * 0.12], [rg * 0.9, gy], [0, gy]], ctx.seg(12, 6))));

    // guard
    const guardH = guardKind === 'none' ? 0.008 : guardKind === 'disc' ? 0.016 : 0.022;
    const th0 = w0 * (bone ? 0.32 : 0.2);
    const guardSpan = w0 * 2.2 + 0.018;
    if (guardKind === 'bar') pieces.push(piece('guard', trim, place(bevelBox(th0 + 0.008, guardH / 2, guardSpan, 0.004), { t: [0, gy + guardH / 2, 0] })));
    else if (guardKind === 'swept') {
      const n = ctx.seg(10, 4);
      const path: V3[] = Array.from({ length: n + 1 }, (_, i) => { const z = -guardSpan + (2 * guardSpan * i) / n; return [0, gy + guardH * 0.5 + 0.035 * (z / guardSpan) ** 2, z]; });
      pieces.push(piece('guard', trim, sweep(path, () => circle(ctx.seg(8, 5), 0.0075), { up: [1, 0, 0] })));
      pieces.push(piece('guard-block', trim, place(bevelBox(th0 + 0.007, guardH / 2, w0 + 0.008, 0.003), { t: [0, gy + guardH / 2, 0] })));
    } else if (guardKind === 'disc') {
      const R = w0 * 1.4 + 0.016;
      pieces.push(piece('guard', trim, lathe([[0, gy], [R, gy], [R, gy + guardH], [0, gy + guardH]], ctx.seg(20, 8))));
    } else pieces.push(piece('collar', trim, lathe([[0, gy], [rg * 1.15, gy], [rg * 1.15, gy + guardH], [0, gy + guardH]], ctx.seg(12, 6))));

    // pommel
    let pommelLen = 0;
    if (pommel === 'ball') {
      const r = rg * 1.55, cy = -gy - r * 0.8, n = ctx.seg(8, 4);
      const prof: V2[] = Array.from({ length: n + 1 }, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / n; return [Math.cos(a) * r, cy + Math.sin(a) * r]; });
      prof[0][0] = 0; prof[n][0] = 0;
      pieces.push(piece('pommel', trim, lathe(prof, ctx.seg(12, 6))));
      pommelLen = r * 1.8;
    } else if (pommel === 'spike') {
      pommelLen = 0.05 + gL * 0.1;
      pieces.push(piece('pommel', trim, lathe([[0, -gy + 0.002], [rg * 1.25, -gy - 0.008], [rg * 0.5, -gy - pommelLen * 0.6], [0, -gy - pommelLen]], ctx.seg(10, 5))));
    } else {
      const R = rg * 1.5;
      pieces.push(piece('pommel', trim, place(torus(R, 0.0045, ctx.seg(16, 8), ctx.seg(6, 4)), { r: [0, 0, Math.PI / 2], t: [0, -gy - R * 0.95, 0] })));
      pommelLen = R * 2;
    }

    // blade
    const y0 = gy + guardH;
    const bladeL = Math.max(0.08, L - gL - guardH - pommelLen);
    const fuller = p.fuller && !bone && bladeL > 0.12 ? 0.45 : 0;
    const n = ctx.seg(shape === 'curved' ? 26 : 20, 6);
    const curve = shape === 'curved' ? -0.12 * bladeL : 0;
    const path: V3[] = [];
    for (let i = 0; i <= n; i++) { const t = i / n; path.push([0, y0 + t * bladeL, curve * t * t]); }
    const thAt = (t: number) => th0 * (1 - 0.6 * t);
    pieces.push(piece('blade', bladeMat, sweep(path, (i, t) => i === n ? [[0, 0]] : lens(Math.max(0.0015, w0 * widthAt(shape, t)), thAt(t), fuller), { up: [0, 0, 1] })));

    // guard gems
    if (p.gem && guardKind !== 'none') {
      const g = 0.0055 + w0 * 0.08, x = guardKind === 'disc' ? 0 : th0 + 0.008;
      for (const s of [1, -1]) {
        const at: V3 = guardKind === 'disc' ? [0, y0 - guardH / 2, s * (w0 * 1.4 + 0.016)] : [s * x, y0 - guardH / 2, 0];
        pieces.push(piece('gem', gem(p), place(lathe([[0, -g], [g, 0], [0, g]], 6), { r: guardKind === 'disc' ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2], t: at }), { minor: true }));
      }
    }

    // rune inlays on both flats (on the fuller floor when there is one)
    const cell = Math.min(0.024, fuller ? w0 * 0.34 / 0.35 : w0 * 0.9);
    const maxRunes = Math.floor((bladeL * 0.62) / (cell * 1.25));
    const runes = Math.min(num(p, 'runes'), maxRunes);
    if (runes > 0) {
      const t0 = 0.08;
      const yStart = y0 + bladeL * t0;
      for (let r = 0; r < runes; r++) {
        const t = t0 + (r * cell * 1.25 + cell * 0.45) / bladeL;
        const surf = thAt(t) * (fuller ? 1 - fuller : 1);
        pieces.push(...runeRow(ctx, { origin: [surf - 0.0002, yStart + r * cell * 1.25, curve * t * t], along: [0, 1, 0], normal: [1, 0, 0], count: 1, cell, mat: glow(p), mirror: true }));
      }
    }

    const tipY = y0 + bladeL, tipZ = curve;
    const two = gL >= 0.2;
    const sockets: Socket[] = [
      { name: 'grip', kind: 'grip', pos: [0, two ? gy - 0.05 : 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      ...(two ? [{ name: 'grip_off', kind: 'grip_off' as const, pos: [0, -gy + 0.05, 0] as V3, up: [0, 1, 0] as V3, fwd: [0, 0, 1] as V3 }] : []),
      { name: 'sheath', kind: 'sheath', pos: [0, y0, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      L < 0.7
        ? { name: 'hip', kind: 'hip', pos: [0, y0, 0], up: [0, -1, 0], fwd: [0, 0, 1] }
        : { name: 'back', kind: 'back', pos: [0, y0 + bladeL * 0.25, 0], up: [0, -1, 0], fwd: [0, 0, 1] },
      { name: 'tip', kind: 'tip', pos: [0, tipY, tipZ], up: [0, 1, 0], fwd: [0, 0, 1] },
    ];
    const maxW = w0 * Math.max(...Array.from({ length: 11 }, (_, i) => widthAt(shape, i / 10)));
    const mid: V3 = [0, y0 + bladeL * 0.5, curve * 0.25];
    const collision: CollisionShape[] = [
      { type: 'capsule', a: [0, -gy - pommelLen * 0.5, 0], b: [0, gy, 0], r: Math.max(rg * 1.4, pommelLen * 0.35) },
      { type: 'capsule', a: [0, y0, 0], b: mid, r: maxW },
      { type: 'capsule', a: mid, b: [0, tipY - maxW * 0.6, tipZ * 0.9], r: maxW },
    ];
    if (guardKind !== 'none') collision.push({ type: 'box', center: [0, gy + guardH / 2, 0], half: [th0 + 0.01, guardH / 2 + 0.01, guardKind === 'disc' ? w0 * 1.4 + 0.018 : guardSpan + 0.008] });
    return { pieces, sockets, collision };
  },
};
