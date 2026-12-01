// Props: chests and crates, lanterns. Frame: standing on y = 0, +Y up, the front toward +Z.
// Moving parts (a chest lid, a lantern's hoop) are their own group, pivoting at the socket of the same name;
// the game turns the pivot about its local X axis.
import { circle } from '../math';
import { bevelBox, extrude, lathe, piece, place, sweep, torus } from '../mesh';
import type { CollisionShape, PartFamily, Piece, Socket, V2, V3 } from '../types';
import { PALETTE_PARAM, glow, num, pal, runeRow, runesParam, str } from './common';

export const CHEST: PartFamily = {
  id: 'chest', version: 1, label: 'Chest / crate', category: 'prop', budget: 'prop',
  blurb: 'Plank crates, banded chests with a flat or barrel lid, iron strongboxes. The lid is a moving part.',
  words: ['chest', 'crate', 'box', 'coffer', 'strongbox', 'trunk', 'loot chest', 'treasure chest', 'reliquary'],
  requiredSockets: ['ground'],
  symmetry: 'x',
  params: [
    { key: 'style', label: 'Style', kind: 'choice', options: ['chest', 'crate', 'strongbox'], def: 'chest' },
    { key: 'width', label: 'Width', kind: 'number', min: 0.3, max: 1.4, step: 0.01, def: 0.8, unit: 'm' },
    { key: 'depth', label: 'Depth', kind: 'number', min: 0.25, max: 1, step: 0.01, def: 0.5, unit: 'm' },
    { key: 'height', label: 'Height', kind: 'number', min: 0.22, max: 1, step: 0.01, def: 0.48, unit: 'm' },
    { key: 'lid', label: 'Lid', kind: 'choice', options: ['barrel', 'flat'], def: 'barrel' },
    { key: 'bands', label: 'Metal bands', kind: 'number', min: 0, max: 4, step: 1, def: 2 },
    { key: 'lock', label: 'Lock plate', kind: 'bool', def: true },
    { key: 'wood', label: 'Wood', kind: 'choice', options: ['wood_dark', 'wood_light'], def: 'wood_dark' },
    runesParam(0, 6),
    PALETTE_PARAM,
  ],
  name: p => `${str(p, 'style')[0].toUpperCase()}${str(p, 'style').slice(1)}, ${Math.round(num(p, 'width') * 100)} cm`,
  generate(p, ctx) {
    const W = num(p, 'width'), D = num(p, 'depth'), H = num(p, 'height');
    const hx = W / 2, hz = D / 2, style = str(p, 'style');
    const wood = str(p, 'wood'), band = pal(p).trim === 'wood_dark' ? pal(p).metal : pal(p).trim;
    const body = style === 'strongbox' ? pal(p).metal : wood;
    const pieces: Piece[] = [];
    const bb = (x: number, y: number, z: number, bev: number) => bevelBox(x, y, z, bev, ctx.detail >= 1 ? 1 : 0);
    const sockets: Socket[] = [{ name: 'ground', kind: 'ground', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] }];
    const collision: CollisionShape[] = [];
    const bands = num(p, 'bands');
    const bandX = Array.from({ length: bands }, (_, i) => -hx + ((i + 1) * W) / (bands + 1));

    if (style === 'crate') {
      // core, corner posts, face planks, lid planks — one box per board
      pieces.push(piece('core', wood, place(bb(hx - 0.014, H / 2 - 0.014, hz - 0.014, 0.006), { t: [0, H / 2, 0] })));
      for (const sx of [1, -1]) for (const sz of [1, -1]) pieces.push(piece('post', wood, place(bb(0.024, H / 2, 0.024, 0.005), { t: [sx * (hx - 0.024), H / 2, sz * (hz - 0.024)] })));
      const rows = Math.min(5, Math.max(2, Math.round(H / 0.16))), ph = (H - 0.02) / rows;
      for (let r = 0; r < rows; r++) {
        const y = 0.01 + ph * (r + 0.5);
        for (const sz of [1, -1]) pieces.push(piece('plank', wood, place(bb(hx - 0.05, ph / 2 - 0.004, 0.007, 0.003), { t: [0, y, sz * (hz - 0.006)] }), { minor: true }));
        for (const sx of [1, -1]) pieces.push(piece('plank', wood, place(bb(0.007, ph / 2 - 0.004, hz - 0.05, 0.003), { t: [sx * (hx - 0.006), y, 0] }), { minor: true }));
      }
      for (const x of bandX) for (const sz of [1, -1]) pieces.push(piece('bracket', band, place(bb(0.016, H / 2 - 0.02, 0.004, 0.0015), { t: [x, H / 2, sz * (hz + 0.003)] })));
      const lidT = 0.022, cols = Math.max(2, Math.round(W / 0.16)), pw = W / cols;
      for (let c = 0; c < cols; c++) pieces.push(piece('lid-plank', wood, place(bb(pw / 2 - 0.003, lidT / 2, hz, 0.003), { t: [-hx + pw * (c + 0.5), H + lidT / 2, 0] }), { group: 'lid' }));
      sockets.push({ name: 'lid', kind: 'lid', pos: [0, H, -hz], up: [0, 1, 0], fwd: [0, 0, 1] });
      collision.push({ type: 'box', center: [0, (H + lidT) / 2, 0], half: [hx, (H + lidT) / 2, hz + 0.004] });
    } else {
      const hb = H * 0.62, lh = H - hb;
      pieces.push(piece('body', body, place(bb(hx, hb / 2, hz, 0.012), { t: [0, hb / 2, 0] })));
      const lidPieces: Piece[] = [];
      const barrel = style === 'chest' && str(p, 'lid') === 'barrel';
      const arc = (grow: number): V2[] => {
        const m = ctx.seg(12, 4), R = (hz * hz + lh * lh) / (2 * lh), cy = lh - R;
        const a0 = Math.asin(Math.min(1, hz / R));
        const pts: V2[] = [];
        for (let i = 0; i <= m; i++) { const a = -a0 + (2 * a0 * i) / m; pts.push([Math.sin(a) * (R + grow), cy + Math.cos(a) * (R + grow)]); }
        return grow > 0 ? [[hz + grow, -grow * 0.2], ...pts.reverse(), [-hz - grow, -grow * 0.2]] : pts.reverse();
      };
      if (barrel) lidPieces.push(piece('lid', body, place(extrude(arc(0), W, 0.008), { r: [0, Math.PI / 2, 0], t: [0, hb, 0] })));
      else lidPieces.push(piece('lid', body, place(bb(hx + 0.008, lh / 2, hz + 0.008, 0.01), { t: [0, hb + lh / 2, 0] })));
      for (const x of bandX) {
        pieces.push(piece('band', band, place(bb(0.018, hb / 2 + 0.004, hz + 0.005, 0.003), { t: [x, hb / 2, 0] })));
        lidPieces.push(piece('lid-band', band, barrel
          ? place(extrude(arc(0.006), 0.036, 0.003), { r: [0, Math.PI / 2, 0], t: [x, hb, 0] })
          : place(bb(0.018, lh / 2 + 0.004, hz + 0.013, 0.003), { t: [x, hb + lh / 2, 0] })));
      }
      if (p.lock) {
        pieces.push(piece('lock', band, place(bb(0.045, 0.045, 0.006, 0.002), { t: [0, hb - 0.055, hz + 0.004] })));
        pieces.push(piece('keyhole', 'iron', place(bb(0.006, 0.014, 0.003, 0.001), { t: [0, hb - 0.06, hz + 0.011] }), { minor: true }));
        lidPieces.push(piece('hasp', band, place(bb(0.02, 0.035, 0.005, 0.002), { t: [0, hb - 0.005, hz + 0.014] })));
      }
      for (const sx of [1, -1]) for (const sz of [1, -1]) pieces.push(piece('foot', band, place(bb(0.035, 0.012, 0.035, 0.003), { t: [sx * (hx - 0.03), 0.012, sz * (hz - 0.03)] }), { minor: true }));
      const runes = num(p, 'runes');
      if (runes > 0) {
        const cell = Math.min(0.05, hb * 0.28);
        for (let k = 0; k < runes; k++) {
          const x = (k - (runes - 1) / 2) * cell * 1.1;
          if (p.lock && Math.abs(x) < 0.06) continue;
          if (bandX.some(b => Math.abs(b - x) < 0.03)) continue;
          pieces.push(...runeRow(ctx, { origin: [x, hb * 0.3, hz], along: [0, 1, 0], normal: [0, 0, 1], count: 1, cell, mat: glow(p) }));
        }
      }
      for (const lp of lidPieces) lp.group = 'lid';
      pieces.push(...lidPieces);
      sockets.push({ name: 'lid', kind: 'lid', pos: [0, hb, -hz], up: [0, 1, 0], fwd: [0, 0, 1] });
      collision.push({ type: 'box', center: [0, hb / 2, 0], half: [hx + 0.01, hb / 2, hz + 0.012] });
      collision.push({ type: 'box', center: [0, hb + lh / 2, 0], half: [hx + 0.01, lh / 2 + 0.006, hz + 0.014] });
    }
    return { pieces, sockets, collision };
  },
};

export const LANTERN: PartFamily = {
  id: 'lantern', version: 1, label: 'Lantern', category: 'prop', budget: 'prop',
  blurb: 'Hand lanterns: four-post cage, hexagonal or round; glass, a flame and a light socket, a swinging hoop.',
  words: ['lantern', 'lamp', 'light', 'brazier lamp'],
  requiredSockets: ['ground', 'light'],
  symmetry: 'x',
  params: [
    { key: 'style', label: 'Style', kind: 'choice', options: ['cage', 'hex', 'round'], def: 'hex' },
    { key: 'height', label: 'Height', kind: 'number', min: 0.16, max: 0.6, step: 0.01, def: 0.3, unit: 'm' },
    { key: 'radius', label: 'Radius', kind: 'number', min: 0.045, max: 0.16, step: 0.005, def: 0.075, unit: 'm' },
    { key: 'handle', label: 'Handle', kind: 'choice', options: ['hoop', 'ring', 'hook'], def: 'hoop' },
    { key: 'glass', label: 'Glass', kind: 'bool', def: true },
    { key: 'flame', label: 'Flame', kind: 'bool', def: true },
    PALETTE_PARAM,
  ],
  name: p => `${str(p, 'style') === 'hex' ? 'Hexagonal' : str(p, 'style') === 'cage' ? 'Cage' : 'Round'} lantern`,
  generate(p, ctx) {
    const H = num(p, 'height'), r = num(p, 'radius'), style = str(p, 'style');
    const metal = pal(p).trim === 'wood_dark' ? pal(p).metal : pal(p).trim;
    const segs = style === 'hex' ? 6 : style === 'cage' ? 4 : ctx.seg(16, 8);
    const rot = style === 'cage' ? Math.PI / 4 : 0;
    const pieces: Piece[] = [];
    const baseT = 0.03, topY = H * 0.8;
    const turn = (sh: ReturnType<typeof lathe>) => rot ? place(sh, { r: [0, rot, 0] }) : sh;
    pieces.push(piece('base', metal, turn(lathe([[0, 0], [r * 1.1, 0], [r * 1.1, baseT * 0.6], [r * 0.95, baseT], [0, baseT]], segs))));
    if (p.glass) pieces.push(piece('glass', 'glass', turn(lathe([[0, baseT], [r * 0.84, baseT], [r * 0.84, topY], [0, topY]], segs))));
    // posts at the corners (round: three bands instead)
    if (style === 'round') {
      for (const y of [baseT + 0.01, (baseT + topY) / 2, topY - 0.01]) pieces.push(piece('band', metal, place(torus(r * 0.86, 0.004, ctx.seg(16, 8), ctx.seg(5, 4)), { t: [0, y, 0] }), { minor: y !== (baseT + topY) / 2 }));
      for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; pieces.push(piece('post', metal, place(bevelBox(0.004, (topY - baseT) / 2, 0.004, 0.0015), { r: [0, -a, 0], t: [Math.cos(a) * r * 0.87, (baseT + topY) / 2, Math.sin(a) * r * 0.87] }))); }
    } else {
      for (let k = 0; k < segs; k++) {
        const a = rot + (k / segs) * Math.PI * 2;
        pieces.push(piece('post', metal, place(bevelBox(0.006, (topY - baseT) / 2, 0.006, 0.002), { r: [0, -a, 0], t: [Math.cos(a) * r * 0.9, (baseT + topY) / 2, -Math.sin(a) * r * 0.9] })));
      }
    }
    // roof, vent, finial
    pieces.push(piece('roof', metal, turn(lathe([[0, topY], [r * 1.16, topY], [r * 1.16, topY + 0.012], [r * 0.32, topY + H * 0.14], [0, topY + H * 0.15]], segs))));
    const vy = topY + H * 0.14;
    pieces.push(piece('finial', metal, lathe([[0, vy - 0.004], [r * 0.2, vy], [r * 0.16, vy + H * 0.04], [0, vy + H * 0.05]], ctx.seg(8, 6)), { minor: true }));
    const yT = vy + H * 0.05;
    // wick holder and flame
    pieces.push(piece('holder', metal, lathe([[0, baseT], [0.012, baseT], [0.008, baseT + 0.03], [0, baseT + 0.032]], ctx.seg(8, 6))));
    const fy = baseT + 0.032, fr = Math.min(0.014, r * 0.18);
    if (p.flame) pieces.push(piece('flame', 'flame', lathe([[0, fy], [fr, fy + fr * 0.9], [fr * 0.55, fy + fr * 2.2], [0, fy + fr * 3.4]], ctx.seg(10, 6))));

    // handle: a moving part pivoting about X at the top
    const handle: Piece[] = [];
    const hs = handle.push.bind(handle);
    if (str(p, 'handle') === 'hoop') {
      const rh = r * 0.8, m = ctx.seg(14, 6);
      const path: V3[] = Array.from({ length: m + 1 }, (_, i) => { const a = Math.PI - (Math.PI * i) / m; return [Math.cos(a) * rh, yT + Math.sin(a) * rh * 1.1, 0] as V3; });
      hs(piece('hoop', metal, sweep(path, () => circle(ctx.seg(6, 4), 0.0035), { up: [0, 0, 1] })));
    } else if (str(p, 'handle') === 'ring') {
      hs(piece('ring', metal, place(torus(r * 0.3, 0.004, ctx.seg(14, 8), ctx.seg(5, 4)), { r: [Math.PI / 2, 0, 0], t: [0, yT + r * 0.3, 0] })));
    } else {
      const m = ctx.seg(10, 5);
      const path: V3[] = Array.from({ length: m + 1 }, (_, i) => { const t = i / m; return t < 0.45 ? [0, yT + t * r * 1.6, 0] as V3 : [0, yT + 0.72 * r + Math.sin(((t - 0.45) / 0.55) * Math.PI) * r * 0.35, -(1 - Math.cos(((t - 0.45) / 0.55) * Math.PI)) * r * 0.3] as V3; });
      hs(piece('hook', metal, sweep(path, () => circle(ctx.seg(6, 4), 0.0035), { up: [0, 0, 1] })));
    }
    const hTop = str(p, 'handle') === 'hoop' ? r * 0.88 : str(p, 'handle') === 'ring' ? r * 0.6 + 0.004 : r * 1.07;
    for (const h of handle) h.group = 'handle';
    pieces.push(...handle);

    const sockets: Socket[] = [
      { name: 'ground', kind: 'ground', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      { name: 'handle', kind: 'handle', pos: [0, yT, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
      { name: 'light', kind: 'light', pos: [0, fy + fr * 1.5, 0], up: [0, 1, 0], fwd: [0, 0, 1] },
    ];
    const collision: CollisionShape[] = [
      style === 'cage' ? { type: 'box', center: [0, yT / 2, 0], half: [r * 0.83, yT / 2, r * 0.83] } : { type: 'cylinder', center: [0, yT / 2, 0], halfHeight: yT / 2, r: r * 1.16 },
      { type: 'cylinder', center: [0, yT + hTop / 2, 0], halfHeight: hTop / 2 + 0.004, r: str(p, 'handle') === 'ring' ? r * 0.36 : r * 0.85 },
    ];
    return { pieces, sockets, collision };
  },
};
