// Hafted weapons: axes, hammers, maces on a pole. Frame: grip at the origin, +Y up the haft, the striking face
// toward +Z, flats ±X.
import { clamp } from '../math';
import { bevelBox, extrude, lathe, piece, place, type Shell } from '../mesh';
import type { CollisionShape, PartFamily, Piece, Socket, V2, V3 } from '../types';
import { PALETTE_PARAM, glow, num, pal, runeRow, runesParam, str } from './common';

const HEADS: Record<string, string> = { axe: 'Axe', bearded: 'Bearded axe', double: 'Double axe', hammer: 'War hammer', mace: 'Flanged mace' };

/** The axe bit as a 2D outline: u toward the edge (+Z), v up. */
function bitOutline(S: number, e: number, bearded: boolean, n: number): V2[] {
  const h = S * 0.9;
  const pts: V2[] = [[-e * 0.6, h * 0.26], [e * 0.9, h * 0.2], [S * 0.55, h * 0.34], [S * 0.92, h * 0.6]];
  const bottom = bearded ? -h * 1.05 : -h * 0.6;
  for (let i = 1; i < n; i++) { // convex cutting edge
    const t = i / n, v = h * 0.6 + (bottom - h * 0.6) * t;
    pts.push([S * 0.92 + S * 0.12 * Math.sin(Math.PI * t), v]);
  }
  pts.push([S * (bearded ? 0.8 : 0.92), bottom]);
  if (bearded) pts.push([S * 0.55, -h * 0.6], [e * 1.1, -h * 0.32]);
  else pts.push([S * 0.55, -h * 0.34]);
  pts.push([e * 0.9, -h * 0.2], [-e * 0.6, -h * 0.26]);
  return pts;
}

/** Thin the bit toward its edge (scales x by distance along +Z). */
function taper(sh: Shell, zFrom: number, zTo: number, to: number): Shell {
  const p = [...sh.positions];
  for (let i = 0; i < p.length; i += 3) p[i] *= 1 + (to - 1) * clamp((p[i + 2] - zFrom) / (zTo - zFrom), 0, 1);
  return { positions: p, indices: sh.indices };
}

export const HAFT: PartFamily = {
  id: 'haft', version: 1, label: 'Hafted weapon', category: 'weapon', budget: 'hand',
  blurb: 'Axes, bearded axes, double axes, war hammers and flanged maces on a wooden or metal haft.',
  words: ['axe', 'hatchet', 'tomahawk', 'hammer', 'warhammer', 'maul', 'mace', 'cudgel', 'club', 'haft', 'poleaxe'],
  requiredSockets: ['grip', 'tip'],
  symmetry: 'x',
  params: [
    { key: 'length', label: 'Overall length', kind: 'number', min: 0.35, max: 2, step: 0.01, def: 0.75, unit: 'm' },
    { key: 'head', label: 'Head', kind: 'choice', options: Object.keys(HEADS), def: 'axe' },
    { key: 'headSize', label: 'Head size', kind: 'number', min: 0.08, max: 0.34, step: 0.005, def: 0.15, unit: 'm' },
    { key: 'haft', label: 'Haft', kind: 'choice', options: ['wood_dark', 'wood_light', 'metal'], def: 'wood_dark' },
    { key: 'wrap', label: 'Grip wrap', kind: 'number', min: 0, max: 0.6, step: 0.01, def: 0.18, unit: 'm' },
    { key: 'spike', label: 'Top spike', kind: 'bool', def: false },
    runesParam(3, 8),
    PALETTE_PARAM,
  ],
  budgetFor: p => num(p, 'length') >= 0.9 ? 'large' : 'hand',
  name: p => `${HEADS[str(p, 'head')]}, ${Math.round(num(p, 'length') * 100)} cm`,
  generate(p, ctx) {
    const L = num(p, 'length'), S = num(p, 'headSize'), head = str(p, 'head');
    const metal = pal(p).metal, trim = pal(p).trim;
    const haftMat = str(p, 'haft') === 'metal' ? metal : str(p, 'haft');
    const long = L >= 0.9;
    const rh = 0.013 + L * 0.004;
    const yBot = -(long ? L * 0.3 : Math.min(0.12, L * 0.15)), yTop = L + yBot;
    const yH = yTop - S * 0.45 - (p.spike ? S * 0.35 : 0);
    const pieces: Piece[] = [];
    const segs = ctx.seg(10, 6);

    pieces.push(piece('haft', haftMat, lathe([[0, yBot], [rh * 1.08, yBot], [rh, yBot + 0.02], [rh * 0.92, yTop - 0.004], [0, yTop]], segs)));
    pieces.push(piece('butt', trim, lathe([[0, yBot - 0.022], [rh * 1.3, yBot - 0.016], [rh * 1.3, yBot + 0.012], [0, yBot + 0.016]], segs)));
    const wrap = Math.min(num(p, 'wrap'), (yH - yBot) * 0.6);
    if (wrap > 0.02) pieces.push(piece('wrap', 'leather', lathe([[0, -wrap / 2], [rh * 1.13, -wrap / 2], [rh * 1.13, wrap / 2], [0, wrap / 2]], segs)));
    pieces.push(piece('collar', trim, lathe([[0, yH - S * 0.3], [rh * 1.4, yH - S * 0.3], [rh * 1.4, yH + S * 0.3], [0, yH + S * 0.3]], segs)));

    let headBox: CollisionShape;
    let strike: V3 = [0, yH, S];
    if (head === 'axe' || head === 'bearded' || head === 'double') {
      const th = rh * 2.3;
      const bit = (flip: boolean) => {
        let sh = place(extrude(bitOutline(S, rh * 1.4, head === 'bearded', ctx.seg(8, 3)), th, 0.003), { r: [0, -Math.PI / 2, 0] });
        sh = taper(sh, rh * 1.4, S * 1.04, 0.16);
        return flip ? place(sh, { s: [1, 1, -1] }) : sh;
      };
      pieces.push(piece('head', metal, place(bit(false), { t: [0, yH, 0] })));
      if (head === 'double') pieces.push(piece('head-back', metal, place(bit(true), { t: [0, yH, 0] })));
      const down = head === 'bearded' ? S * 0.95 : S * 0.55, up = S * 0.55;
      headBox = head === 'double'
        ? { type: 'box', center: [0, yH, 0], half: [th / 2 + 0.006, S * 0.56, S * 1.06] }
        : { type: 'box', center: [0, yH + (up - down) / 2, S * 0.47], half: [th / 2 + 0.006, (up + down) / 2, S * 0.6] };
      strike = [0, yH, S * 1.03];
    } else if (head === 'hammer') {
      pieces.push(piece('head', metal, place(bevelBox(S * 0.3, S * 0.3, S * 0.55, S * 0.06), { t: [0, yH, 0] })));
      pieces.push(piece('peen', metal, place(lathe([[0, 0], [S * 0.22, 0], [0, S * 0.5]], ctx.seg(8, 4)), { r: [-Math.PI / 2, 0, 0], t: [0, yH, -S * 0.5] })));
      headBox = { type: 'box', center: [0, yH, -S * 0.225], half: [S * 0.3, S * 0.3, S * 0.78] };
      strike = [0, yH, S * 0.55];
    } else {
      const n = ctx.seg(10, 4), R = S * 0.36;
      const prof: V2[] = Array.from({ length: n + 1 }, (_, i) => { const a = -Math.PI / 2 + (Math.PI * i) / n; return [i === 0 || i === n ? 0 : Math.cos(a) * R, yH + Math.sin(a) * R * 1.25]; });
      pieces.push(piece('bulb', metal, lathe(prof, ctx.seg(12, 6))));
      const fin: V2[] = [[R * 0.4, -S * 0.42], [S * 0.56, -S * 0.2], [S * 0.6, S * 0.18], [R * 0.4, S * 0.48]];
      for (let k = 0; k < 6; k++) pieces.push(piece(`flange-${k}`, trim, place(extrude(fin, 0.008, 0.0015), { r: [0, (k * Math.PI) / 3, 0], t: [0, yH, 0] })));
      headBox = { type: 'sphere', center: [0, yH, 0], r: S * 0.62 };
      strike = [0, yH, S * 0.6];
    }
    if (p.spike) pieces.push(piece('spike', metal, lathe([[0, yTop - 0.01], [rh * 1.2, yTop - 0.005], [0, yTop + S * 0.45]], ctx.seg(8, 4))));

    const runes = Math.min(num(p, 'runes'), Math.floor((yH - S * 0.6 - (wrap / 2 + 0.03)) / (rh * 1.25)));
    if (runes > 0) pieces.push(...runeRow(ctx, { origin: [rh * 0.93, yH - S * 0.4 - rh, 0], along: [0, -1, 0], normal: [1, 0, 0], count: runes, cell: rh * 1.0, mat: glow(p), mirror: true }));

    const sockets: Socket[] = [
      { name: 'grip', kind: 'grip', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      ...(long ? [{ name: 'grip_off', kind: 'grip_off' as const, pos: [0, yBot + 0.07, 0] as V3, up: [0, 1, 0] as V3, fwd: [0, 0, 1] as V3 }] : []),
      long ? { name: 'back', kind: 'back', pos: [0, (yBot + yTop) / 2, 0], up: [0, 1, 0], fwd: [0, 0, 1] }
        : { name: 'hip', kind: 'hip', pos: [0, yH - S * 0.6, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      { name: 'tip', kind: 'tip', pos: strike, up: [0, 0, 1], fwd: [0, 1, 0] },
    ];
    const collision: CollisionShape[] = [{ type: 'capsule', a: [0, yBot, 0], b: [0, p.spike ? yTop + S * 0.3 : yTop, 0], r: rh * 1.6 }, headBox];
    return { pieces, sockets, collision };
  },
};
