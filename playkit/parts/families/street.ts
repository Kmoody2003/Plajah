// Street furniture: the things on a city sidewalk between the kerb and the shopfronts (docs/plajah-3d-asset-pipeline.md §3.8).
// Frame: standing on y = 0, centred, its front (the side a person uses: a bench's seat, a news box's window) toward +Z.
// Built from the building library's materials (b_*), so a city block merges furniture into the draws its buildings
// already make; only the hydrant's red paint is its own. Placement along a street is playkit/parts/street.ts.
import { circle } from '../math';
import { bevelBox, lathe, piece, place, sweep } from '../mesh';
import type { CollisionShape, PartFamily, Piece, Socket, V2, V3 } from '../types';
import { num, str } from './common';
import { posterRect } from '../../materials/signage';

export const STREET_KINDS = ['bench', 'bin', 'hydrant', 'bollard', 'news_box', 'parking_meter', 'bus_shelter', 'bike_rack'] as const;

export const STREET_FURNITURE: PartFamily = {
  id: 'street_furniture', version: 1, label: 'Street furniture', category: 'prop', budget: 'prop',
  blurb: 'Sidewalk furniture: cast-iron benches with timber slats, litter bins, fire hydrants, bollards, news boxes, parking meters, bus shelters and bike racks.',
  words: ['bench', 'park bench', 'bin', 'trash can', 'litter bin', 'hydrant', 'fire hydrant', 'bollard', 'news box', 'newspaper box', 'parking meter', 'bus shelter', 'bus stop', 'bike rack', 'street furniture'],
  requiredSockets: ['ground'],
  symmetry: 'x',
  params: [
    { key: 'kind', label: 'Kind', kind: 'choice', options: [...STREET_KINDS], def: 'bench' },
    { key: 'length', label: 'Length (bench, shelter, rack)', kind: 'number', min: 0.6, max: 6, step: 0.05, def: 1.8, unit: 'm' },
    { key: 'paint', label: 'Paint', kind: 'choice', options: ['green', 'black', 'red'], def: 'green' },
    { key: 'backrest', label: 'Bench backrest', kind: 'bool', def: true },
  ],
  name: (p) => ({ bench: 'Bench', bin: 'Litter bin', hydrant: 'Fire hydrant', bollard: 'Bollard', news_box: 'News box', parking_meter: 'Parking meter', bus_shelter: 'Bus shelter', bike_rack: 'Bike rack' } as Record<string, string>)[str(p, 'kind')] ?? 'Street furniture',
  generate(p, ctx) {
    const kind = str(p, 'kind'), L = num(p, 'length'), full = ctx.detail >= 1, mid = ctx.detail >= 0.5;
    const paint = { green: 'b_shopfront', black: 'b_metal_dark', red: 'b_paint_red' }[str(p, 'paint')] ?? 'b_shopfront';
    const pieces: Piece[] = [];
    const add = (name: string, mat: string, sh: ReturnType<typeof lathe>, minor = false) => pieces.push(piece(name, mat, sh, { minor }));
    const bx = (hx: number, hy: number, hz: number, t: V3, bev = 0.006, r?: V3) => place(bevelBox(hx, hy, hz, bev, full ? 1 : 0), { t, r });
    const seg = (hi: number, lo: number) => ctx.seg(hi, lo);
    const sockets: Socket[] = [{ name: 'ground', kind: 'ground', pos: [0, 0, 0], up: [0, 1, 0], fwd: [0, 0, 1] }];
    const collision: CollisionShape[] = [];
    const boxCol = (hx: number, hy: number, hz: number, y = hy) => collision.push({ type: 'box', center: [0, y, 0], half: [hx, hy, hz] });

    if (kind === 'bench') {
      // two cast-iron end frames, timber slats for the seat and (optionally) the back
      const hl = Math.max(0.6, L) / 2, seatY = 0.45, sd = 0.46, back = !!p.backrest;
      for (const sx of [-1, 1]) {
        const x = sx * (hl - 0.12);
        add('leg', 'b_metal_dark', bx(0.025, seatY / 2, 0.03, [x, seatY / 2, sd / 2 - 0.06]));
        add('leg', 'b_metal_dark', bx(0.025, (back ? 0.82 : seatY) / 2, 0.03, [x, (back ? 0.82 : seatY) / 2, -sd / 2 + 0.06], 0.006, back ? [-0.16, 0, 0] : undefined));
        add('rail', 'b_metal_dark', bx(0.022, 0.025, sd / 2, [x, seatY - 0.06, 0]));
        if (mid) add('arm', 'b_metal_dark', bx(0.03, 0.02, sd / 2 - 0.02, [x, seatY + 0.2, 0.02]));
        if (mid) add('arm-post', 'b_metal_dark', bx(0.02, 0.1, 0.02, [x, seatY + 0.1, sd / 2 - 0.06]), true);
      }
      const n = mid ? 4 : 2, sw = sd / n;
      for (let i = 0; i < n; i++) add('slat', 'b_tank_wood', bx(hl, 0.018, sw / 2 - 0.01, [0, seatY, -sd / 2 + sw * (i + 0.5)], 0.005));
      if (back) for (let i = 0; i < (mid ? 3 : 1); i++) {
        const y = seatY + 0.14 + i * 0.12, z = -sd / 2 + 0.02 - i * 0.02;
        add('back-slat', 'b_tank_wood', bx(hl, mid ? 0.045 : 0.15, 0.016, [0, mid ? y : seatY + 0.26, mid ? z : z - 0.02], 0.005, [-0.16, 0, 0]));
      }
      const top = back ? 0.85 : mid ? seatY + 0.22 : seatY + 0.02;
      boxCol(hl, top / 2, sd / 2 + 0.04);
    } else if (kind === 'bin') {
      // a round litter bin: slatted drum on a base, a domed lid with a side opening (the band), a liner rim
      const r = 0.27, h = 0.86, segs = seg(20, 10);
      add('base', 'b_metal_dark', lathe([[0, 0], [r * 0.92, 0], [r * 0.92, 0.06], [0, 0.06]], segs));
      add('drum', paint, lathe([[0, 0.06], [r, 0.06], [r, h - 0.1], [0, h - 0.1]], segs));
      if (mid) for (const y of [0.16, h - 0.2]) add('hoop', 'b_metal_dark', lathe([[0, y], [r + 0.012, y], [r + 0.012, y + 0.04], [0, y + 0.04]], segs), true);
      add('lid', 'b_metal_dark', lathe([[0, h - 0.1], [r + 0.02, h - 0.1], [r + 0.02, h - 0.04], [r * 0.7, h + 0.04], [0, h + 0.07]], segs));
      boxCol(r + 0.02, (h + 0.07) / 2, r + 0.02);
    } else if (kind === 'hydrant') {
      // a dry-barrel fire hydrant: flange, barrel, bonnet with an operating nut, two hose outlets and the pumper nozzle
      const segs = seg(18, 10), r = 0.11;
      add('flange', 'b_paint_red', lathe([[0, 0], [0.16, 0], [0.16, 0.05], [r, 0.07], [0, 0.07]], segs));
      add('barrel', 'b_paint_red', lathe([[0, 0.07], [r, 0.07], [r * 1.02, 0.42], [r * 1.12, 0.46], [r * 1.12, 0.52], [0, 0.52]], segs));
      add('bonnet', 'b_paint_red', lathe([[0, 0.52], [r * 1.05, 0.52], [r * 0.9, 0.62], [r * 0.5, 0.68], [0, 0.69]], segs));
      add('nut', 'b_metal_dark', place(lathe([[0, 0], [0.025, 0], [0.025, 0.05], [0, 0.05]], 6), { t: [0, 0.68, 0] }));
      for (const sx of [-1, 1]) add('outlet', 'b_paint_red', place(lathe([[0, 0], [0.04, 0], [0.04, 0.07], [0.05, 0.07], [0.05, 0.1], [0, 0.1]], seg(12, 6)), { r: [0, 0, -sx * Math.PI / 2], t: [sx * (r - 0.01), 0.36, 0] }));
      add('pumper', 'b_paint_red', place(lathe([[0, 0], [0.06, 0], [0.06, 0.08], [0.07, 0.08], [0.07, 0.12], [0, 0.12]], seg(12, 6)), { r: [Math.PI / 2, 0, 0], t: [0, 0.38, r - 0.01] }));
      if (mid) for (const sx of [-1, 1]) add('cap-nut', 'b_metal_dark', place(lathe([[0, 0], [0.018, 0], [0.018, 0.03], [0, 0.03]], 6), { r: [0, 0, -sx * Math.PI / 2], t: [sx * (r + 0.09), 0.36, 0] }), true);
      collision.push({ type: 'box', center: [0, 0.365, 0.03], half: [0.235, 0.365, 0.19] });
    } else if (kind === 'bollard') {
      const segs = seg(16, 8);
      add('post', 'b_metal_dark', lathe([[0, 0], [0.09, 0], [0.085, 0.85], [0.06, 0.95], [0, 0.97]], segs));
      if (mid) add('band', 'b_alu', lathe([[0, 0.72], [0.09, 0.72], [0.09, 0.78], [0, 0.78]], segs), true);
      boxCol(0.09, 0.485, 0.09);
    } else if (kind === 'news_box') {
      // a coin-operated newspaper box on four legs: body, sloped window door, coin box on top
      const w = 0.42, d = 0.38, legH = 0.28, bodyH = 0.62;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add('leg', 'b_metal_dark', bx(0.015, legH / 2, 0.015, [sx * (w / 2 - 0.03), legH / 2, sz * (d / 2 - 0.03)]));
      add('body', paint, bx(w / 2, bodyH / 2, d / 2, [0, legH + bodyH / 2, 0], 0.01));
      add('window', 'b_glass', bx(w / 2 - 0.05, bodyH * 0.3, 0.006, [0, legH + bodyH * 0.56, d / 2 + 0.002], 0.002));
      add('coin-box', 'b_alu', bx(w / 2 - 0.08, 0.05, d / 2 - 0.08, [0, legH + bodyH + 0.05, -0.02], 0.008));
      if (mid) add('handle', 'b_alu', bx(0.07, 0.012, 0.015, [0, legH + bodyH * 0.2, d / 2 + 0.012], 0.004), true);
      boxCol(w / 2, (legH + bodyH + 0.1) / 2, d / 2 + 0.02);
    } else if (kind === 'parking_meter') {
      const segs = seg(12, 8);
      add('post', 'b_metal_dark', lathe([[0, 0], [0.04, 0], [0.035, 1.05], [0, 1.05]], segs));
      add('head', 'b_alu', bx(0.1, 0.16, 0.075, [0, 1.22, 0], 0.03));
      add('dome', 'b_glass', bx(0.075, 0.06, 0.008, [0, 1.28, 0.078], 0.004));
      if (mid) add('cap', 'b_metal_dark', bx(0.105, 0.02, 0.08, [0, 1.39, 0], 0.01), true);
      boxCol(0.11, 0.7, 0.08);
    } else if (kind === 'bus_shelter') {
      // three glazed sides under a flat roof on four posts, a lit advertising panel at one end, a perch bench
      const hl = Math.max(2.4, L) / 2, d = 1.4, H = 2.5;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) add('post', 'b_metal_dark', bx(0.04, H / 2, 0.04, [sx * (hl - 0.04), H / 2, sz * (d / 2 - 0.04)]));
      add('roof', 'b_metal_dark', bx(hl + 0.12, 0.06, d / 2 + 0.2, [0, H + 0.06, 0.05], 0.02));
      add('back-glass', 'b_glass', bx(hl - 0.08, (H - 0.3) / 2, 0.008, [0, 0.15 + (H - 0.3) / 2, -d / 2 + 0.04], 0.003));
      for (const sx of [-1, 1]) {
        // backlit poster from the signage atlas (each shelter its own), reading the right way round from outside the shelter
        // the poster is the outer half of the panel; the inner half is its metal back (no mirror-image poster inside)
        const ph = H - 0.5, pd = d - 0.24, px = sx * (hl - 0.04);
        const uvMap = { o: [px, 0.3, -0.04 + pd / 2 * sx] as V3, u: [0, 0, -pd * sx] as V3, v: [0, ph, 0] as V3, rect: posterRect(ctx.rand() * 64 + (sx > 0 ? 3 : 0)) };
        pieces.push(piece('ad-panel', 'b_ad_panel', bx(0.03, ph / 2, pd / 2, [px + sx * 0.03, 0.3 + ph / 2, -0.04], 0.006), { asym: true, uvMap }));
        add('ad-back', 'b_metal_dark', bx(0.03, ph / 2, pd / 2, [px - sx * 0.03, 0.3 + ph / 2, -0.04], 0.006));
        if (mid) add('ad-frame', 'b_alu', bx(0.07, 0.04, d / 2 - 0.1, [sx * (hl - 0.04), H - 0.18, -0.04], 0.01), true);
      }
      add('perch', 'b_alu', bx(hl * 0.7, 0.03, 0.16, [0, 0.62, -d / 2 + 0.24], 0.01));
      if (mid) for (const sx of [-1, 1]) add('perch-arm', 'b_metal_dark', bx(0.02, 0.025, 0.12, [sx * hl * 0.6, 0.57, -d / 2 + 0.17]), true);
      collision.push({ type: 'box', center: [0, H + 0.06, 0.05], half: [hl + 0.12, 0.06, d / 2 + 0.2] });
      collision.push({ type: 'box', center: [0, H / 2, -d / 2 + 0.04], half: [hl, H / 2, 0.06] });
      for (const sx of [-1, 1]) collision.push({ type: 'box', center: [sx * (hl - 0.04), H / 2, 0], half: [0.08, H / 2, d / 2] });
    } else {
      // bike rack: a row of inverted-U hoops on a common base rail
      const n = Math.max(2, Math.round(Math.max(0.9, L) / 0.8)), span = (n - 1) * 0.8, tube = seg(8, 5);
      for (let i = 0; i < n; i++) {
        const x = -span / 2 + i * 0.8, path: V3[] = [];
        const arc: V2[] = [[-0.3, 0], [-0.3, 0.62], ...Array.from({ length: seg(7, 3) }, (_, k) => { const a = Math.PI - (Math.PI * (k + 1)) / (seg(7, 3) + 1); return [Math.cos(a) * 0.3, 0.62 + Math.sin(a) * 0.2] as V2; }), [0.3, 0.62], [0.3, 0]];
        for (const [z, y] of arc) path.push([x, y, z]);
        add('hoop', 'b_alu', sweep(path, () => circle(tube, 0.024), { up: [1, 0, 0] }));
      }
      add('rail', 'b_metal_dark', bx(span / 2 + 0.1, 0.02, 0.04, [0, 0.02, 0]));
      boxCol(span / 2 + 0.1, 0.42, 0.33);
    }
    return { pieces, sockets, collision };
  },
};
