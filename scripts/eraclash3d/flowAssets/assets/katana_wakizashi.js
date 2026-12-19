// Katana and wakizashi on a two-tier stand (katanakake), from Kenne's Flow sheets "Katana and wakizashi on display"
// and the two material sheets. Real sizes: katana nagasa 70 cm, tsuka 26 cm; wakizashi nagasa 46 cm, tsuka 18 cm.
// Swords lie along x, hilts at -x, edge up (as displayed). Nodes: katana (drawn: blade, habaki, tsuba, tsuka; markers
// grip/base/tip), katana_saya, wakizashi, wakizashi_saya, sageo, stand.
import { THREE, V, Builder, mat, box, cyl, sweep, tube, torus, curve, lathe, extrude, circle, lerp, marker, pivot } from '../lib.js';

export const VIEWS = [{ yaw: 0, elev: 4 }, { yaw: 90, elev: 6 }, { yaw: 28, elev: 14 }];

export function build() {
  const B = new Builder();
  const M = {
    steel: mat('steel', { color: 0xd8dade, rough: 0.18, metal: 1 }),
    lacquer: mat('lacquer', { map: 'kat_lacquer', tile: 0.4, color: 0x707070, rough: 0.38 }),
    cord: mat('cord', { map: 'kat_cord', tile: 0.05, color: 0x5a4632, rough: 0.9 }),
    red: mat('red_cord', { map: 'kat_cord', tile: 0.05, color: 0xffffff, rough: 0.85 }),
    ray: mat('rayskin', { map: 'kat_rayskin', tile: 0.06, color: 0xe8dcb0, rough: 0.6 }),
    tsukaWrap: mat('tsuka', { map: 'kat_tsuka', tile: [0.04, 0.028], rough: 0.85 }),
    iron: mat('iron', { map: 'kat_iron', tile: 0.12, rough: 0.55, metal: 0.7 }),
    tsuba: mat('tsuba', { map: 'kat_tsuba', clamp: true, rough: 0.5, metal: 0.6 }),
    brass: mat('brass', { map: 'kat_brass', tile: 0.1, rough: 0.35, metal: 1 }),
    wood: mat('stand_wood', { map: 'staff_wood', tile: 0.3, color: 0x9a6a58, rough: 0.55 }),
  };

  /** One sword: returns { tipX } — its blade (sori along +y), habaki, tsuba, tsuka; and its saya. */
  const sword = (name, nagasa, tsuka, y, z, sheathed) => {
    const sori = nagasa * 0.026, x0 = -tsuka * 0.5;   // the tsuba sits near x0
    // blade path from the habaki (x0) to the tip, curving up (edge on the convex, lower side when held; here edge up → curve down)
    const N = 40;
    const bp = (t) => V(x0 + t * nagasa, y - Math.sin(t * Math.PI * 0.9) * sori * 0.2 - t * t * sori, z);
    const path = Array.from({ length: N + 1 }, (_, i) => bp(i / N));
    const wid = (t) => lerp(0.031, 0.022, t) * (t > 0.94 ? Math.max(0.05, Math.sqrt((1 - t) / 0.06)) : 1);
    const blade = sweep(path, (i, t) => { const w = wid(t), th = lerp(0.0072, 0.005, t); return [[0, w * 0.5], [th * 0.5, w * 0.05], [0.0008, -w * 0.5], [-0.0008, -w * 0.5], [-th * 0.5, w * 0.05]]; }, { up: V(0, 1, 0) });
    const habaki = box(0.032, 0.036, 0.014).translate(x0 + 0.016, y, z);
    // the tsuba: a round iron guard, and the seppa either side
    const tsubaG = cyl(0.039, 0.039, 0.006, 28).rotateZ(Math.PI / 2).translate(x0 - 0.004, y, z);
    // the face of the tsuba gets the sheet's openwork guard image (planar uv over the disc)
    { const p = tsubaG.attributes.position, uv = tsubaG.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + (p.getZ(i) - z) / 0.08, 0.5 + (p.getY(i) - y) / 0.08); }
    const seppa = [cyl(0.018, 0.018, 0.003, 16).rotateZ(Math.PI / 2).translate(x0 + 0.0005, y, z), cyl(0.018, 0.018, 0.003, 16).rotateZ(Math.PI / 2).translate(x0 - 0.0085, y, z)];
    // the tsuka: an oval core (ray skin) waisted a little, fuchi and kashira caps, the cord wrap crossing in diamonds
    const hx0 = x0 - 0.01, hx1 = hx0 - tsuka;
    const hp = Array.from({ length: 21 }, (_, i) => V(lerp(hx0, hx1, i / 20), y + Math.sin((i / 20) * Math.PI) * -0.002, z));
    const core = sweep(hp, (i, t) => circle(0.0165 * (1 - 0.05 * Math.sin(t * Math.PI)), 16, 0.8, 1));
    const fuchi = cyl(0.0178, 0.0178, 0.014, 16).scale(1, 1, 0.8).rotateZ(Math.PI / 2).translate(hx0 - 0.007, y, z);
    const kashira = sweep([V(hx1 + 0.012, y, z), V(hx1 - 0.002, y, z), V(hx1 - 0.006, y, z)], (i) => circle([0.0178, 0.0178, 0.011][i], 16, 0.8, 1));
    const wraps = [];
    const turns = Math.round(tsuka / 0.026);
    for (const dir of [1, -1]) {
      const pts = [];
      for (let k = 0; k <= turns * 16; k++) {
        const t = k / (turns * 16), a = t * turns * Math.PI * 2 * dir;
        const r = 0.0136 * (1 - 0.06 * Math.sin(t * Math.PI));
        pts.push(V(lerp(hx0 - 0.014, hx1 + 0.012, t), y + Math.cos(a) * r * 0.78, z + Math.sin(a) * r));
      }
      wraps.push(sweep(pts, () => [[-0.0045, -0.0007], [0.0045, -0.0007], [0.0045, 0.0009], [-0.0045, 0.0009]], { up: V(0, 0, 1) }));
    }
    const node = name;
    B.add(node, blade, M.steel); B.add(node, habaki, M.brass); B.add(node, tsubaG, M.tsuba); seppa.forEach((g) => B.add(node, g, M.brass));
    B.add(node, core, M.tsukaWrap); B.add(node, fuchi, M.iron); B.add(node, kashira, M.iron);
    // the saya: follows the blade, a little fuller; the koiguchi mouth and the kojiri cap in horn-black
    const sp = Array.from({ length: 31 }, (_, i) => { const t = i / 30; return bp(t * 1.03).add(V(0.002, 0, 0)); });
    const saya = sweep(sp, (i, t) => circle(1, 16, 0.0118, 0.0185 - t * 0.003));
    const kojiri = sweep([sp[29], sp[30], sp[30].clone().add(V(0.006, 0, 0))], (i) => circle(1, 16, i < 2 ? 0.0122 : 0.008, i < 2 ? 0.0157 : 0.01));
    B.add(`${name}_saya`, saya, M.lacquer); B.add(`${name}_saya`, kojiri, M.iron);
    // the kurikata knob and the sageo: a red cord through it, tied in the display knot and hanging in two tails
    const kx = x0 + 0.09;
    B.add(`${name}_saya`, box(0.014, 0.01, 0.008).translate(kx, y + 0.021, z), M.lacquer);
    // wound three times round the saya just past the stand's upright, a bow of two loops, two tails hanging down
    for (let k = 0; k < 3; k++) B.add('sageo', torus(0.0205, 0.0036, 6, 20).rotateY(Math.PI / 2).rotateZ(0.12 * (k - 1)).translate(kx + 0.004 + k * 0.009, y, z), M.red);
    for (const s of [-1, 1]) B.add('sageo', torus(0.016, 0.0034, 6, 16).rotateX(0.4 * s).translate(kx + 0.013 + s * 0.016, y - 0.03, z + 0.012), M.red);
    B.add('sageo', torus(0.006, 0.004, 6, 10).translate(kx + 0.013, y - 0.024, z + 0.014), M.red);
    for (const [dx, dz, L] of [[-0.006, 0.014, 0.075], [0.012, 0.016, 0.06], [0.026, 0.012, 0.07]]) {
      const tail = curve([[kx + 0.013, y - 0.026, z + 0.014], [kx + 0.013 + dx * 0.6, y - 0.026 - L * 0.5, z + dz], [kx + 0.013 + dx, y - 0.026 - L, z + dz * 1.3]], 10);
      B.add('sageo', tube(tail, 0.003, 6), M.red);
    }
    return { x0, tip: bp(1), hx1 };
  };

  // the stand: two shaped uprights with cradles for both swords, a scalloped stretcher, feet
  const W = 0.40, KY = 0.33, WY = 0.205;   // the katana's and the wakizashi's rest heights
  const up = [[-0.03, 0], [0.03, 0], [0.03, 0.18], [0.022, 0.2], [0.022, 0.215], [0.034, 0.23], [0.034, 0.345], [0.026, 0.36], [0.026, 0.37], [0.0, 0.37],
    [-0.008, 0.355], [-0.008, 0.332], [-0.03, 0.318], [-0.03, 0.235], [-0.012, 0.222], [-0.012, 0.2], [-0.03, 0.19]];
  for (const sx of [-1, 1]) {
    const g = extrude(up.map(([x, y]) => [x * 1, y]), 0.03, { bevel: 0.002 });
    B.add('stand', g.rotateY(Math.PI / 2).translate(sx * W / 2, 0.035, 0), M.wood);
    B.add('stand', box(0.05, 0.035, 0.2).translate(sx * W / 2, 0.0175, 0), M.wood);
  }
  const panel = [[-W / 2, 0], [W / 2, 0], [W / 2, 0.11], [0.1, 0.11], [0.07, 0.085], [0.03, 0.1], [-0.03, 0.1], [-0.07, 0.085], [-0.1, 0.11], [-W / 2, 0.11]];
  B.add('stand', extrude(panel, 0.018, { bevel: 0.002 }).translate(0, 0.04, -0.006), M.wood);
  B.add('stand', box(W + 0.02, 0.022, 0.03).translate(0, 0.046, 0.0), M.wood);

  const k = sword('katana', 0.70, 0.26, KY, 0.0, true);
  const w = sword('wakizashi', 0.46, 0.18, WY, 0.0, true);
  const root = B.build('katana_wakizashi');
  // shift both swords so the stand carries them as the sheet has it (hilts left of the stand, a little over it)
  for (const n of ['katana', 'katana_saya']) root.getObjectByName(n).position.x -= 0.075;
  for (const n of ['wakizashi', 'wakizashi_saya']) root.getObjectByName(n).position.x -= 0.15;
  // grip/base/tip markers for the drawn swords (the game socket reads them)
  const kat = root.getObjectByName('katana'), wak = root.getObjectByName('wakizashi');
  marker(kat, 'katana_base', V(k.x0 + 0.03, KY, 0)); marker(kat, 'katana_tip', k.tip); marker(kat, 'katana_grip', V(k.x0 - 0.06, KY, 0));
  marker(wak, 'wakizashi_base', V(w.x0 + 0.03, WY, 0)); marker(wak, 'wakizashi_tip', w.tip); marker(wak, 'wakizashi_grip', V(w.x0 - 0.05, WY, 0));
  return root;
}
