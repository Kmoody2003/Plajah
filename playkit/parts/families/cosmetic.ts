// Cosmetics: a pauldron (shoulder armour) and a clasp / amulet. Hard-surface only; cloth and anything worn
// skin-tight stay with the character pipeline.
//
// Pauldron frame: the shoulder socket at the origin, +Y up, +X outward from the neck, +Z forward. Built for the
// LEFT shoulder; the game mirrors X for the right (manifest `mirrorX`).
// Clasp / amulet frame: front face toward +Z, +Y up, worn at the `neck` (amulet bail) or `chest` (cloak clasp).
import { add, circle, norm, rotAxis, scale } from '../math';
import { extrude, lathe, piece, place, sweep, torus } from '../mesh';
import type { CollisionShape, PartFamily, Piece, Socket, V2, V3 } from '../types';
import { PALETTE_PARAM, gem, glow, num, pal, runeRow, runesParam, str } from './common';

/** A domed shell with real thickness: revolve the outer arc down and the inner arc back up. */
function dome(R: number, th: number, cover: number, n: number, segs: number) {
  const prof: V2[] = [];
  const a1 = (Math.PI / 2) * cover;
  for (let i = 0; i <= n; i++) { const a = (a1 * i) / n; prof.push([i === 0 ? 0 : Math.sin(a) * R, Math.cos(a) * R]); }
  for (let i = n; i >= 0; i--) { const a = (a1 * i) / n; prof.push([i === 0 ? 0 : Math.sin(a) * (R - th), Math.cos(a) * (R - th) - th * 0.2]); }
  return lathe(prof, segs);
}

export const PAULDRON: PartFamily = {
  id: 'pauldron', version: 1, label: 'Pauldron', category: 'cosmetic', budget: 'cosmetic',
  blurb: 'Shoulder armour: a domed cop with overlapping lames, rim trim, rivets and optional spikes.',
  words: ['pauldron', 'spaulder', 'shoulder', 'shoulderguard', 'shoulder guard', 'shoulder plate'],
  requiredSockets: ['shoulder'],
  symmetry: 'z',
  params: [
    { key: 'size', label: 'Size', kind: 'number', min: 0.1, max: 0.26, step: 0.005, def: 0.16, unit: 'm' },
    { key: 'lames', label: 'Lames', kind: 'number', min: 0, max: 4, step: 1, def: 2 },
    { key: 'flare', label: 'Flare', kind: 'number', min: 0, max: 0.6, step: 0.05, def: 0.25 },
    { key: 'spikes', label: 'Spikes', kind: 'number', min: 0, max: 3, step: 1, def: 0 },
    { key: 'trim', label: 'Rim trim', kind: 'bool', def: true },
    runesParam(2, 6),
    PALETTE_PARAM,
  ],
  name: p => `Pauldron${num(p, 'spikes') ? ', spiked' : ''}`,
  generate(p, ctx) {
    const S = num(p, 'size'), lames = num(p, 'lames'), flare = num(p, 'flare');
    const metal = pal(p).metal, trim = pal(p).trim;
    const pieces: Piece[] = [];
    const tilt = -0.35 - flare * 0.4;
    const sx = 1.1, sz = 0.92;
    const at = (sh: ReturnType<typeof dome>) => place(sh, { s: [sx, 0.75, sz], r: [0, 0, tilt], t: [S * 0.15, 0, 0] });
    pieces.push(piece('cop', metal, at(dome(S, 0.006, 0.78, ctx.seg(8, 4), ctx.seg(18, 8)))));
    if (p.trim) {
      const a1 = (Math.PI / 2) * 0.78;
      const rim = place(torus(Math.sin(a1) * (S - 0.003), 0.0045, ctx.seg(20, 8), ctx.seg(5, 4)), { t: [0, Math.cos(a1) * (S - 0.003), 0] });
      pieces.push(piece('rim', trim, place(rim, { s: [sx, 0.75, sz], r: [0, 0, tilt], t: [S * 0.15, 0, 0] })));
    }
    // lames: curved plates hanging below the cop on the outside of the arm
    const m = ctx.seg(10, 4);
    for (let k = 0; k < lames; k++) {
      const R = S * (0.72 + 0.06 * k) * (1 + flare * 0.3), y = -S * (0.32 + 0.2 * k), h = S * 0.17;
      const span = Math.PI * 0.62;
      const path: V3[] = Array.from({ length: m + 1 }, (_, i) => { const a = -span + (2 * span * i) / m; return [Math.cos(a) * R + S * 0.1, y - Math.abs(a) * S * 0.04, Math.sin(a) * R * 0.95] as V3; });
      pieces.push(piece(`lame-${k}`, metal, sweep(path, () => [[-0.0035, -h / 2], [0.0035, -h / 2], [0.0035, h / 2], [-0.0035, h / 2]], { up: [0, 1, 0] })));
      for (const s of [1, -1]) {
        const e = path[s > 0 ? m : 0];
        pieces.push(piece(`rivet-${k}-${s > 0 ? 'f' : 'b'}`, trim, place(lathe([[0, 0], [0.006, 0.001], [0.004, 0.005], [0, 0.006]], 6), { r: [0, 0, -Math.PI / 2], t: [e[0] + 0.002, e[1], e[2] * 0.97] }), { minor: true }));
      }
    }
    // spikes up the crest
    const nsp = num(p, 'spikes');
    for (let k = 0; k < nsp; k++) {
      const z = nsp === 1 ? 0 : (-0.5 + k / (nsp - 1)) * S * 0.9;
      const lift = Math.sqrt(Math.max(0, S * S - z * z)) * 0.75;
      pieces.push(piece(`spike-${k}`, trim, place(lathe([[0, 0], [S * 0.07, 0.004], [0, S * (0.38 - 0.08 * Math.abs(z / S))]], ctx.seg(8, 4)), { r: [0, 0, tilt * 0.6], t: [S * 0.18, lift - 0.004, z] })));
    }
    const runes = num(p, 'runes');
    if (runes > 0) {
      // a row round the outer face of the cop, following the dome's own surface
      const onCop = (a: number, phi: number) => {
        const tw = (v: V3): V3 => rotAxis(v, [0, 0, 1], tilt);
        const pos = add(tw([Math.sin(a) * Math.cos(phi) * S * sx, Math.cos(a) * S * 0.75, Math.sin(a) * Math.sin(phi) * S * sz]), [S * 0.15, 0, 0]);
        const nrm = tw([Math.sin(a) * Math.cos(phi) / sx, Math.cos(a) / 0.75, Math.sin(a) * Math.sin(phi) / sz]);
        const down = tw([Math.cos(a) * Math.cos(phi) * sx, -Math.sin(a) * 0.75, Math.cos(a) * Math.sin(phi) * sz]);
        return { pos, nrm, down };
      };
      const cell = S * 0.13;
      for (let k = 0; k < runes; k++) {
        const c = onCop(0.62, (k - (runes - 1) / 2) * 0.3);
        pieces.push(...runeRow(ctx, { origin: add(c.pos, scale(norm(c.down), -cell * 0.45)), along: c.down, normal: c.nrm, count: 1, cell, mat: glow(p) }));
      }
    }
    const sockets: Socket[] = [{ name: 'shoulder', kind: 'shoulder', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] }];
    const collision: CollisionShape[] = []; // the builder fits a box to the plates
    return { pieces, sockets, collision };
  },
};

const SHAPES = ['round', 'shield', 'diamond', 'star'];

function medallionOutline(shape: string, R: number, n: number): V2[] {
  if (shape === 'diamond') return [[0, R * 1.2], [-R * 0.8, 0], [0, -R * 1.2], [R * 0.8, 0]];
  if (shape === 'star') return Array.from({ length: 10 }, (_, i) => { const a = Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 ? R * 0.48 : R; return [Math.cos(a) * r, Math.sin(a) * r] as V2; });
  if (shape === 'shield') {
    // left flank curves down to the point, then mirror up the right flank
    const left = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [-R * 0.9 * Math.cos((Math.PI / 2) * t) ** 0.8, R * 0.85 - (R * 0.85 + R * 1.05) * t ** 1.4] as V2; });
    const right = left.slice(0, -1).reverse().map(([x, y]) => [-x, y] as V2);
    return [[R * 0.9, R * 0.85], ...left, ...right.slice(0, -1)];
  }
  return circle(Math.max(8, n * 2), R).map(([x, y]) => [x, y] as V2);
}

export const CLASP: PartFamily = {
  id: 'clasp', version: 1, label: 'Clasp / amulet', category: 'cosmetic', budget: 'cosmetic',
  blurb: 'A cloak clasp (two medallions and a chain) or an amulet on a bail; round, shield, diamond or star.',
  words: ['clasp', 'brooch', 'amulet', 'pendant', 'medallion', 'talisman', 'necklace', 'cloak pin', 'fibula'],
  requiredSockets: ['chest'],
  symmetry: 'x',
  params: [
    { key: 'style', label: 'Style', kind: 'choice', options: ['clasp', 'amulet'], def: 'clasp' },
    { key: 'shape', label: 'Shape', kind: 'choice', options: SHAPES, def: 'round' },
    { key: 'size', label: 'Size', kind: 'number', min: 0.025, max: 0.12, step: 0.005, def: 0.045, unit: 'm' },
    { key: 'gem', label: 'Centre gem', kind: 'bool', def: true },
    runesParam(0, 8),
    PALETTE_PARAM,
  ],
  name: p => `${str(p, 'shape')[0].toUpperCase()}${str(p, 'shape').slice(1)} ${str(p, 'style')}`,
  generate(p, ctx) {
    const R = num(p, 'size') / 2, shape = str(p, 'shape'), clasp = str(p, 'style') === 'clasp';
    const metal = pal(p).trim === 'iron' ? pal(p).metal : pal(p).trim;
    const pieces: Piece[] = [];
    const depth = Math.max(0.005, R * 0.18);
    const n = ctx.seg(10, 4);
    const medallion = (cx: number, tag: string) => {
      pieces.push(piece(`plate${tag}`, metal, place(extrude(medallionOutline(shape, R, n), depth, Math.min(0.0018, depth * 0.3)), { t: [cx, 0, 0] })));
      if (p.gem) {
        const g = R * 0.38;
        pieces.push(piece(`gem${tag}`, gem(p), place(lathe([[0, 0], [g, 0.0005], [g * 0.75, g * 0.35], [0, g * 0.5]], ctx.seg(8, 6)), { r: [Math.PI / 2, 0, 0], t: [cx, 0, depth / 2 - 0.0004] })));
      }
      const runes = num(p, 'runes');
      if (runes > 0 && shape === 'round') {
        for (let k = 0; k < runes; k++) {
          const a = Math.PI / 2 - (k / runes) * Math.PI * 2;
          const rr = R * 0.72;
          pieces.push(...runeRow(ctx, { origin: [cx + Math.cos(a) * rr, Math.sin(a) * rr, depth / 2], along: [-Math.sin(a), Math.cos(a), 0], normal: [0, 0, 1], count: 1, cell: R * 0.3, mat: glow(p) }));
        }
      }
    };
    let collision: CollisionShape[];
    const sockets: Socket[] = [];
    if (clasp) {
      const off = R * 1.9;
      medallion(off, '-l'); medallion(-off, '-r');
      // chain: alternating links between the medallions
      const links = 3, linkR = (off * 2 - R * 1.6) / (links * 1.55);
      for (let k = 0; k < links; k++) {
        const x = -((links - 1) / 2) * linkR * 1.55 + k * linkR * 1.55;
        pieces.push(piece(`link-${k}`, metal, place(torus(linkR * 0.62, Math.max(0.0012, R * 0.06), ctx.seg(12, 6), ctx.seg(5, 4)), { s: [1.25, 1, 0.8], r: k % 2 ? [0, 0, 0] : [Math.PI / 2, 0, 0], t: [x, -R * 0.2, 0] })));
      }
      sockets.push({ name: 'chest', kind: 'chest', pos: [0, 0, -depth / 2], up: [0, 1, 0], fwd: [0, 0, 1] });
      collision = [{ type: 'box', center: [0, 0, 0], half: [off + R * 1.05, R * 1.25, depth / 2 + 0.006] }];
    } else {
      medallion(0, '');
      const bailY = (shape === 'diamond' ? R * 1.2 : shape === 'shield' ? R * 0.85 : R) + R * 0.22;
      pieces.push(piece('bail', metal, place(torus(R * 0.22, Math.max(0.0015, R * 0.07), ctx.seg(12, 6), ctx.seg(5, 4)), { r: [0, 0, Math.PI / 2], t: [0, bailY, 0] })));
      sockets.push({ name: 'neck', kind: 'neck', pos: [0, bailY + R * 0.2, 0], up: [0, 1, 0], fwd: [0, 0, 1] });
      sockets.push({ name: 'chest', kind: 'chest', pos: [0, 0, -depth / 2], up: [0, 1, 0], fwd: [0, 0, 1] });
      collision = [{ type: 'box', center: [0, R * 0.12, 0], half: [R * 1.02, R * 1.3, depth / 2 + 0.006] }];
    }
    return { pieces, sockets, collision };
  },
};
