// The rooms behind the tables. Real sizes in metres; the camera sits where you would, looking past the table to the
// far wall, with a wide-open lens so the room falls gently out of focus behind the game.
const rng = s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

function kit({ THREE, M, lin, TEX }) {
  const parts = [], lights = [];
  const add = (geo, mat) => parts.push({ geo, mat });
  const box = (w, h, d, x, y, z, mat, ry = 0) => add(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z), mat);
  const cyl = (r0, r1, h, x, y, z, mat, seg = 40) => add(new THREE.CylinderGeometry(r0, r1, h, seg).translate(x, y, z), mat);
  const ball = (r, x, y, z, mat) => add(new THREE.SphereGeometry(r, 28, 20).translate(x, y, z), mat);
  const soft = (w, h, d, r, x, y, z, mat, m4) => { const g = M.slab(w, d, h, r, Math.min(r, h / 2 - .002, .06)); if (m4) g.applyMatrix4(m4); add(g.translate(x, y, z), mat); };
  const light = (x, y, z, r, k, c = [1, .56, .25]) => lights.push({ pos: [x, y, z], r, color: c.map(v => v * k * 3.2) });
  const seen = {}, glow = (c, k, shade) => (seen[c + k + shade] ??= { color: [.7, .6, .45], emit: lin(c).map(v => v * k), lampshade: !!shade, coat: 0 });
  return { parts, lights, add, box, cyl, ball, soft, light, glow };
}

export const rooms = {
  'grand-parlor': ({ THREE, M, lin, TEX, brass }) => {
    const K = kit({ THREE, M, lin, TEX }), { box, cyl, ball, soft, light, glow, add } = K, R = rng(77);
    const walnut = { color: lin('#6b3a1e'), color2: lin('#2a130a'), rough: .24, coat: 1.1, tex: TEX.wood, scale: 1.2 }, dark = { ...walnut, color: lin('#3c1f12'), color2: lin('#170a06') };
    const paint = { color: lin('#1b3a30'), rough: .5, coat: .7, tex: TEX.plaster }, cream = { color: lin('#a08d6c'), rough: .6, coat: .4, tex: TEX.plaster }, onyx = { color: lin('#101312'), color2: lin('#8d8468'), rough: .09, coat: 1.4, tex: TEX.marble, scale: 1.6 };
    const leather = { color: lin('#6e2417'), rough: .34, coat: 1, tex: TEX.leather, scale: .5 }, velvet = { color: lin('#5c0f22'), rough: .8, coat: .3, tex: TEX.felt, scale: .4 };
    const floor = { color: lin('#7a4524'), color2: lin('#3a1c0d'), rough: .16, coat: 1.1, tex: TEX.parquet }, rug = { color: lin('#4d1420'), color2: lin('#b08a4c'), rough: .9, coat: 0, tex: TEX.rug };
    const B = -6, HW = 5.6, H = 3.7;
    box(HW * 2, .1, 12, 0, -.05, -1, floor); add(new THREE.BoxGeometry(6.4, .02, 4.2).translate(0, .012, -2.9), rug);
    box(HW * 2, H, .1, 0, H / 2, B, paint); for (const s of [-1, 1]) box(.1, H, 12, s * HW, H / 2, -1, paint); box(HW * 2, .1, 12, 0, H, -1, cream);
    // Coffered ceiling, crown and brass picture rail.
    for (let x = -4; x <= 4; x += 2) box(.18, .16, 12, x, H - .1, -1, walnut); for (let z = -5; z <= 2; z += 1.75) box(HW * 2, .16, .18, 0, H - .1, z, walnut);
    box(HW * 2, .16, .16, 0, H - .13, B + .1, walnut); box(HW * 2, .025, .04, 0, 2.95, B + .07, brass);
    // Wainscot with raised panels, back and sides.
    box(HW * 2, 1.1, .05, 0, .55, B + .06, walnut); box(HW * 2, .06, .11, 0, 1.12, B + .09, walnut); box(HW * 2, .16, .09, 0, .08, B + .1, dark);
    for (const s of [-1, 1]) { box(.05, 1.1, 12, s * (HW - .06), .55, -1, walnut); box(.11, .06, 12, s * (HW - .09), 1.12, -1, walnut); for (let z = -5.5; z < 2; z += .95) box(.05, .68, .7, s * (HW - .1), .6, z, dark); }
    // Fireplace: stepped onyx, brass edging, a live fire, a sunburst mirror.
    box(2.5, .1, .7, 0, .05, B + .4, onyx); for (const s of [-1, 1]) { box(.42, 1.25, .34, s * .92, .62, B + .22, onyx); box(.16, 1.4, .26, s * 1.2, .7, B + .18, onyx); box(.02, 1.25, .02, s * .72, .62, B + .4, brass); }
    box(2.3, .3, .36, 0, 1.28, B + .23, onyx); box(2.7, .07, .46, 0, 1.46, B + .28, onyx); box(2.72, .015, .47, 0, 1.425, B + .285, brass);
    box(1.42, 1.13, .04, 0, .57, B + .09, { color: [.015, .01, .008], coat: 0 });
    for (let i = 0; i < 5; i++) cyl(.05, .055, .75 - i * .06, 0, 0, 0, dark, 14), K.parts.at(-1).geo.rotateZ(Math.PI / 2 + (R() - .5) * .3).translate((R() - .5) * .2, .19 + i * .055, B + .3 + (i % 2) * .08);
    for (let i = 0; i < 12; i++) { const h = .16 + R() * .32; add(new THREE.ConeGeometry(.05 + R() * .05, h, 14).translate((i - 5.5) * .075, .27 + h / 2, B + .26 + R() * .1), glow('#ff7a22', 9, true)); } light(0, .5, B + .42, .13, 95, [1, .42, .12]);
    cyl(.4, .4, .03, 0, 0, 0, { color: [.9, .88, .82], rough: .03, metal: 1 }, 64); K.parts.at(-1).geo.rotateX(Math.PI / 2).translate(0, 2.25, B + .12); add(new THREE.TorusGeometry(.42, .03, 16, 64).translate(0, 2.25, B + .13), brass);
    for (let i = 0; i < 40; i++) { const l = i % 2 ? .2 : .34, a = i / 40 * Math.PI * 2; add(new THREE.BoxGeometry(.02, l, .015).translate(0, .46 + l / 2, 0).rotateZ(a).translate(0, 2.25, B + .1), brass); }
    for (const s of [-1, 1]) { cyl(.05, .07, .02, s * 1.05, 1.5, B + .3, brass); cyl(.035, .035, .3, s * 1.05, 1.65, B + .3, { color: lin('#e8dcc2'), coat: .6 }); ball(.02, s * 1.05, 1.83, B + .3, glow('#ffb45e', 40)); }
    // Bookcases with real rows of books and lit niches.
    const inks = ['#5a1b1b', '#1d3a34', '#20304f', '#6a4a1c', '#3b2140', '#7a5a34', '#1c1c20', '#7d2f1f', '#33502f'].map(c => ({ color: lin(c), rough: .4, coat: .8, tex: TEX.leather, scale: .6 }));
    for (const s of [-1, 1]) {
      const cx = s * 2.75, w = 1.9; box(w, 2.7, .04, cx, 1.35, B + .1, dark); for (const e of [-1, 1]) box(.09, 2.8, .42, cx + e * w / 2, 1.4, B + .28, walnut); box(w + .3, .12, .5, cx, 2.84, B + .3, walnut); box(w, .5, .42, cx, .25, B + .28, walnut);
      for (let r = 0; r < 5; r++) { const y = .52 + r * .46; box(w, .035, .38, cx, y, B + .28, walnut); let x = cx - w / 2 + .08; while (x < cx + w / 2 - .12) { if (R() < .09) { const o = R(); if (o < .5) { ball(.075, x + .1, y + .1, B + .32, o < .25 ? brass : onyx); } else cyl(.05, .075, .22, x + .1, y + .13, B + .32, o < .75 ? brass : cream); x += .24; continue; } const bw = .028 + R() * .035, bh = .25 + R() * .13, m = inks[(R() * inks.length) | 0]; box(bw * .94, bh, .22, x + bw / 2, y + .018 + bh / 2, B + .27 + R() * .03, m); if (R() < .5) { box(bw * .96, .008, .222, x + bw / 2, y + bh * .8, B + .272 + .015, brass); } x += bw; } }
    }
    // Side walls: tall windows on a blue night, velvet curtains with folds; paintings and sconces opposite.
    for (const z of [-4.2, -1.7]) {
      box(.03, 2.3, 1.3, -HW + .08, 1.95, z, { color: [.1, .1, .1], emit: [.05, .10, .24], coat: 0 }); for (const e of [-.65, 0, .65]) box(.07, 2.3, .05, -HW + .1, 1.95, z + e, walnut); for (const y of [.8, 1.55, 2.3, 3.1]) box(.07, .05, 1.35, -HW + .1, y, z, walnut);
      for (const e of [-1, 1]) for (let i = 0; i < 7; i++) cyl(.05, .062, 3, -HW + .2 + (i % 2) * .045, 1.6, z + e * (.62 + i * .062), velvet, 14); cyl(.025, .025, 2.4, 0, 0, 0, brass); K.parts.at(-1).geo.rotateX(Math.PI / 2).translate(-HW + .22, 3.13, z);
      box(.05, 1.15, 1.5, HW - .09, 2.1, z, brass); box(.06, 1.03, 1.38, HW - .1, 2.1, z, { color: lin('#33503f'), color2: lin('#b5793a'), rough: .4, tex: TEX.marble, scale: .7 });
      cyl(.03, .03, .8, 0, 0, 0, brass); K.parts.at(-1).geo.rotateX(Math.PI / 2).translate(HW - .25, 2.8, z); light(HW - .28, 2.74, z, .05, 90, [1, .6, .3]);
    }
    const sconce = (x, y, z) => { cyl(.015, .015, .25, x, y - .05, z, brass); add(new THREE.CylinderGeometry(.06, .11, .2, 32, 1, true).translate(x, y + .12, z), glow('#ffb765', 3.2, true)); light(x, y + .1, z + .13, .055, 55); };
    for (const s of [-1, 1]) { sconce(s * 1.55, 2.05, B + .2); sconce(s * 4.35, 2.05, B + .2); }
    // Floor lamps, club chairs, side tables with a decanter.
    const chair = (x, z, ry) => { const m = new THREE.Matrix4().makeRotationY(ry), put = (w, h, d, ox, y, oz) => { const v = new THREE.Vector3(ox, 0, oz).applyMatrix4(m); soft(w, h, d, .09, x + v.x, y, z + v.z, leather, m); }; put(.72, .2, .74, 0, .28, 0); put(.7, .14, .66, 0, .44, .03); put(.2, .52, .84, -.45, .12, 0); put(.2, .52, .84, .45, .12, 0); put(1.02, .82, .22, 0, .14, -.42); for (const a of [-.4, .4]) for (const b of [-.34, .34]) { const v = new THREE.Vector3(a, 0, b).applyMatrix4(m); cyl(.03, .02, .13, x + v.x, .065, z + v.z, brass, 16); } };
    chair(-2.7, -3.7, .75); chair(2.7, -3.7, -.75); chair(-4.3, -2.3, 1.15); chair(4.3, -2.3, -1.15);
    const lamp = (x, z, y0, h) => { cyl(.14, .16, .03, x, y0 + .015, z, brass); cyl(.013, .013, h, x, y0 + h / 2, z, brass); add(new THREE.CylinderGeometry(.13, .25, .28, 48, 1, true).translate(x, y0 + h + .05, z), glow('#ffb05a', 3.4, true)); light(x, y0 + h, z, .07, 120); };
    lamp(-3.85, -4.6, 0, 1.55); lamp(3.85, -4.6, 0, 1.55);
    for (const s of [-1, 1]) { cyl(.27, .27, .03, s * 3.5, .56, -3.1, onyx); cyl(.02, .02, .55, s * 3.5, .28, -3.1, brass); cyl(.16, .18, .02, s * 3.5, .01, -3.1, brass); add(M.turned([[0, 0, 'c'], [.065, 0, 'c'], [.075, .03], [.075, .13], [.03, .18], [.022, .23, 'c'], [.03, .24, 'c'], [.026, .30], [0, .31]]).translate(s * 3.5 - .07, .575, -3.1), { color: lin('#b4611b'), rough: .04, coat: 2.2 }); cyl(.035, .03, .08, s * 3.5 + .1, .615, -3.02, { color: lin('#c98a3a'), rough: .04, coat: 2.4 }); }
    // Tiered deco chandelier.
    for (const [r, y, n] of [[.95, 3.02, 18], [.62, 3.2, 12]]) { add(new THREE.TorusGeometry(r, .022, 14, 96).rotateX(Math.PI / 2).translate(0, y, -3.2), brass); for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, x = Math.cos(a) * r, z = -3.2 + Math.sin(a) * r; cyl(.02, .02, .06, x, y + .04, z, brass, 12); ball(.036, x, y + .1, z, glow('#ffc985', 16)); } } cyl(.02, .02, .7, 0, 3.4, -3.2, brass); light(0, 3.0, -3.2, .3, 3.4);
    return { parts: K.parts, lights: K.lights, exposure: 1.35, cam: { pos: [0, 1.62, 2.5], at: [0, 1.62, -6], halfW: .78, focus: 4.2, aperture: .045 } };
  },

  // Blue Lantern Club: a 1940s jazz room, tables in the dark and a gold-lit stage.
  'blue-lantern-club': ({ THREE, M, lin, TEX, brass }) => {
    const K = kit({ THREE, M, lin, TEX }), { box, cyl, ball, light, glow, add } = K, B = -7, HW = 5.6, H = 3.9;
    const walnut = { color: lin('#3b2016'), color2: lin('#140905'), rough: .2, coat: 1.2, tex: TEX.wood, scale: 1.2 }, wall = { color: lin('#14264f'), rough: .5, coat: .7, tex: TEX.plaster }, ceil = { color: lin('#0a1024'), coat: .2 };
    const drape = { color: lin('#1a3a8c'), rough: .8, coat: .3, tex: TEX.felt, scale: .4 }, gold = { color: lin('#b9822f'), rough: .5, coat: .8, tex: TEX.felt, scale: .4 }, lacquer = { color: lin('#0a0a0e'), rough: .06, coat: 2 }, cloth = { color: lin('#d9cfbb'), rough: .8, coat: .2 };
    const floor = { color: lin('#4a2a18'), color2: lin('#1c0d06'), rough: .13, coat: 1.3, tex: TEX.parquet };
    box(HW * 2, .1, 14, 0, -.05, -2, floor); box(HW * 2, H, .1, 0, H / 2, B, wall); for (const s of [-1, 1]) { box(.1, H, 14, s * HW, H / 2, -2, wall); box(.06, 1.05, 14, s * (HW - .06), .52, -2, walnut); box(.09, .05, 14, s * (HW - .08), 1.07, -2, brass); } box(HW * 2, .1, 14, 0, H, -2, ceil);
    // Stage: stepped front with brass lines, a gold curtain between blue ones, a stepped deco arch.
    box(6.4, .45, 2.4, 0, .22, B + 1.2, walnut); box(6.42, .03, 2.42, 0, .47, B + 1.2, lacquer); for (const y of [.12, .24, .36]) box(6.44, .014, 2.43, 0, y, B + 1.2, brass);
    for (let i = 0; i < 62; i++) { const x = -2.9 + i * .095, side = Math.abs(x) > 1.9; cyl(.058, .075, 2.9, x, 1.93, B + .3 + (i % 2) * .05 + (side ? .22 : 0), side ? drape : gold, 14); }
    for (const [w, z, m] of [[3.2, .5, brass], [3.42, .42, lacquer], [3.62, .34, brass]]) { for (const s of [-1, 1]) box(.09, 3.3, .12, s * w, 1.75, B + z, m); box(w * 2 + .09, .1, .12, 0, 3.4 + (w - 3.2) * .5, B + z, m); }
    for (let i = -8; i <= 8; i++) { const a = i / 8 * 1.32; add(new THREE.BoxGeometry(.035, .62 - Math.abs(i) * .012, .03).translate(0, .62, 0).rotateZ(-a).translate(0, 2.75, B + .56), brass); }
    // Band: grand piano, drums, upright bass, microphone.
    const pl = new THREE.Shape(); pl.moveTo(-.72, 0); pl.lineTo(.72, 0); pl.bezierCurveTo(.74, .7, .30, .75, .22, 1.2); pl.bezierCurveTo(.15, 1.6, -.6, 1.65, -.72, 1.2); pl.closePath();
    const pg = d => new THREE.ExtrudeGeometry(pl, { depth: d, bevelEnabled: true, bevelSize: .015, bevelThickness: .015, curveSegments: 24 }).rotateX(-Math.PI / 2);
    add(pg(.28).rotateY(1.15).translate(-1.35, 1.1, B + 1.55), lacquer); add(pg(.02).rotateZ(.62).rotateY(1.15).translate(-1.55, 1.5, B + 1.4), lacquer); for (const [x, z] of [[-1.3, 1.6], [-1.9, 1.05], [-2.3, 1.7]]) cyl(.05, .035, .65, x, .8, B + z, lacquer, 14);
    const drum = { color: lin('#14389a'), rough: .12, coat: 1.6 }, skin = { color: lin('#e6ddc8'), rough: .6, coat: .4 };
    for (const [r, h, x, y, z] of [[.3, .36, 1.5, .82, 1.0], [.17, .2, 1.32, 1.27, 1.0], [.17, .2, 1.68, 1.27, 1.0], [.22, .34, 2.08, .8, 1.2], [.18, .13, 1.0, 1.0, 1.25]]) { const big = r === .3, d = new THREE.CylinderGeometry(r, r, h, 48), e = new THREE.CylinderGeometry(r * .96, r * .96, h + .01, 48), q = new THREE.TorusGeometry(r, .012, 10, 48).rotateX(Math.PI / 2).translate(0, h / 2, 0); for (const [g, m] of [[d, drum], [e, skin], [q, brass]]) add((big ? g.rotateX(Math.PI / 2) : g).translate(x, y, B + z), m); }
    for (const [x, y, r] of [[.95, 1.5, .24], [2.05, 1.55, .27]]) { add(new THREE.CylinderGeometry(.03, r, .025, 48).rotateZ(.16).translate(x, y, B + 1.0), brass); cyl(.008, .008, 1, x, y - .5, B + 1.0, brass, 10); }
    cyl(.01, .01, 1.15, 0, 1.05, B + 2, brass, 12); cyl(.13, .14, .02, 0, .49, B + 2, brass); ball(.045, 0, 1.66, B + 2, brass);
    // Blue lanterns on brass drops, down both sides.
    for (const s of [-1, 1]) for (const [x, y, z] of [[2.1, 2.75, -3.6], [3.7, 2.5, -4.6], [4.5, 2.8, -2.2], [3.0, 3.0, -1.4]]) { cyl(.006, .006, H - y, s * x, (H + y) / 2, z, brass, 8); add(M.turned([[0, -.2, 'c'], [.08, -.2, 'c'], [.15, -.08], [.16, .05], [.09, .17, 'c'], [0, .17]]).translate(s * x, y, z), glow('#3f86ff', 2.6, true)); for (const h of [-.2, .17]) cyl(.092, .092, .025, s * x, y + h, z, brass); }
    for (const s of [-1, 1]) { light(s * 2.1, 2.4, -3.6, .15, 6, [.16, .38, 1]); light(s * 4.4, 2.4, -2.6, .15, 7, [.16, .38, 1]); }
    // Tables in the dark, each with its own little lamp.
    for (const [x, z] of [[-2.2, -3.5], [2.3, -3.4], [-4, -2.6], [4.1, -2.4], [-.1, -4]]) {
      cyl(.42, .42, .03, x, .74, z, cloth); add(new THREE.CylinderGeometry(.42, .5, .5, 48, 1, true).translate(x, .5, z), cloth); cyl(.05, .06, .02, x, .765, z, brass); cyl(.01, .01, .16, x, .84, z, brass, 10); add(new THREE.CylinderGeometry(.055, .1, .11, 32, 1, true).translate(x, .97, z), glow('#ffac52', 4, true)); light(x, .95, z, .04, 34);
      for (const a of [.7, 2.5, 4]) { const cx = x + Math.cos(a) * .72, cz = z + Math.sin(a) * .72; cyl(.2, .19, .05, cx, .46, cz, drape); cyl(.02, .015, .45, cx, .23, cz, brass, 10); add(new THREE.CylinderGeometry(.22, .22, .42, 32, 1, true, 0, 2.6).rotateY(-a - 1.3 + Math.PI / 2 + Math.PI).translate(cx, .7, cz), { ...drape }); }
      for (const a of [1, 3.4]) { cyl(.03, .012, .07, x + Math.cos(a) * .24, .86, z + Math.sin(a) * .24, { color: lin('#d8d8d0'), rough: .03, coat: 2.4 }, 20); cyl(.005, .005, .08, x + Math.cos(a) * .24, .79, z + Math.sin(a) * .24, { color: lin('#d8d8d0'), rough: .03, coat: 2.4 }, 8); }
    }
    light(-1.4, 3.5, B + 2.6, .1, 120, [1, .72, .42]); light(1.6, 3.5, B + 2.6, .1, 120, [1, .72, .42]); light(0, 3.3, B + 1.6, .16, 40, [1, .66, .3]);
    return { parts: K.parts, lights: K.lights, exposure: 1.4, cam: { pos: [0, 1.62, 1.9], at: [0, 1.6, -7], halfW: .78, focus: 4.6, aperture: .04 } };
  },

  // Midnight Express: the dining car, lamps lit, a wet blue city outside the glass.
  'midnight-express': ({ THREE, M, lin, TEX, brass }) => {
    const K = kit({ THREE, M, lin, TEX }), { box, cyl, ball, soft, light, glow, add } = K, R = rng(19), HW = 1.75, H = 2.6, B = -11;
    const maho = { color: lin('#7a2f18'), color2: lin('#2c0d06'), rough: .14, coat: 1.4, tex: TEX.wood, scale: 1.4 }, cream = { color: lin('#c9b48a'), rough: .45, coat: .7, tex: TEX.plaster }, plush = { color: lin('#6d1424'), rough: .8, coat: .3, tex: TEX.felt, scale: .4 }, cloth = { color: lin('#e6dfd0'), rough: .8, coat: .2 }, carpet = { color: lin('#5a1420'), color2: lin('#c09a4c'), rough: .9, coat: 0, tex: TEX.rug };
    box(HW * 2, .1, 14, 0, -.05, -5, carpet); box(HW * 2, H + 1.2, .1, 0, H / 2 + .6, B, maho); box(.8, 2, .06, 0, 1, B + .07, { ...maho, color: lin('#9a4422') }); box(.5, .7, .03, 0, 1.5, B + .11, glow('#ffb863', 1.1, true)); for (const s of [-1, 1]) box(.02, 2, .08, s * .42, 1, B + .08, brass);
    // Vaulted ceiling with brass ribs and glowing deco panels.
    const arc = new THREE.CylinderGeometry(2.3, 2.3, 14, 64, 1, true, -.87, 1.74).rotateX(-Math.PI / 2).translate(0, H - 1.42, -5); add(arc, cream);
    for (let z = -10.5; z < 1.5; z += 1.5) { add(new THREE.TorusGeometry(2.28, .025, 10, 48, 1.74).rotateZ(Math.PI / 2 - .87).translate(0, H - 1.42, z), brass); if (z > -10) { cyl(.2, .14, .06, 0, H + .78, z + .75, brass); cyl(.17, .17, .03, 0, H + .74, z + .75, glow('#ffc47a', 5, true)); } }
    for (const s of [-1, 1]) {
      box(.08, .85, 14, s * HW, .42, -5, maho); box(.12, .05, 14, s * (HW - .03), .87, -5, brass); box(.1, .7, 14, s * HW, 2.44, -5, maho); box(.1, .02, 14, s * (HW - .05), 2.1, -5, brass); box(.32, .02, 14, s * (HW - .16), 2.2, -5, brass);
      for (let z = -10.2; z < 1.5; z += 1.5) {
        box(.1, 1.3, .26, s * HW, 1.45, z, maho); box(.02, 1.05, .1, s * (HW - .06), 1.45, z, brass);
        for (const e of [-1, 1]) for (let i = 0; i < 4; i++) cyl(.024, .032, 1.22, s * (HW - .09 - (i % 2) * .02), 1.49, z + .75 + e * (.36 + i * .042), plush, 12);
        for (let i = 0; i < 9; i++) ball(.05 + R() * .1, s * (HW + 2 + R() * 3), .7 + R() * 1.7, z + R() * 1.5, glow(['#ffb35a', '#ff7d3a', '#7fb4ff', '#ffe0a0'][(R() * 4) | 0], 5));
        // Table for two, linen, lamp, glasses; high-backed plush seats either side.
        const x = s * 1.18, zc = z + .75; box(.95, .04, .72, x, .75, zc, cloth); box(.96, .24, .73, x, .64, zc, cloth); cyl(.05, .06, .02, x + s * .28, .78, zc, brass); cyl(.01, .01, .16, x + s * .28, .86, zc, brass, 10); add(new THREE.CylinderGeometry(.05, .1, .12, 32, 1, true).translate(x + s * .28, .99, zc), glow('#ffb45c', 4.4, true));
        for (const e of [-1, 1]) { soft(.92, .16, .3, .06, x, .4, zc + e * .52, plush); soft(.92, .82, .12, .05, x, .42, zc + e * .69, plush); box(.94, .03, .13, x, 1.25, zc + e * .69, maho); cyl(.1, .1, .008, x - s * .12, .776, zc + e * .2, { color: lin('#f0ece2'), rough: .12, coat: 1.4 }); }
      }
      for (const z of [-.75, -2.25, -3.75, -6.0]) light(s * 1.4, .97, z, .045, 26);
    }
    for (const z of [0, -3, -6.5]) light(0, H + .55, z, .15, 5, [1, .7, .4]);
    return { parts: K.parts, lights: K.lights, exposure: 1.15, cam: { pos: [0, 1.5, 1.2], at: [0, 1.42, -11], halfW: .74, focus: 3.4, aperture: .03, env: 4 } };
  },
};
