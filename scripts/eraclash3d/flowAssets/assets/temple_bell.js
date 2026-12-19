// The temple's watch bell in its bell house (shōrō), from "Temple bell hanging in tower" and the temple-bell material
// sheet: a bronze bonshō (1.25 m tall, 0.74 m across) hung from the tie beam, the shumoku striker log on two ropes,
// four splayed posts on stone footings, two tiers of tie beams, bracket blocks and a hipped-gable roof of wood
// shingles with flared eaves. 3.0 m between the posts, 5.2 m to the ridge. Nodes: house, bell (marker strike),
// striker (marker pivot).
import { V, THREE, Builder, mat, box, cyl, sphere, tube, torus, curve, lathe, extrude, marker, lerp } from '../lib.js';
export const VIEWS = [{ yaw: 0, elev: 3 }, { yaw: 90, elev: 3 }, { yaw: 35, elev: 10 }];
export function build() {
  const B = new Builder();
  const M = { bronze: mat('bronze', { map: 'bell_bronze', tile: 0.6, rough: 0.5, metal: 0.85 }), wood: mat('wood', { map: 'bell_wood', tile: [0.4, 1.2], color: 0xa07a68, rough: 0.8 }),
    dark: mat('beam', { map: 'bell_wood', tile: 0.8, color: 0x7a5a50, rough: 0.8 }), shingle: mat('shingle', { map: 'bell_shingle', tile: 0.9, rough: 0.9 }),
    rope: mat('rope', { map: 'bell_rope', tile: 0.08, rough: 0.95 }), log: mat('log', { map: 'bell_log', tile: [0.5, 0.8], rough: 0.8 }), stone: mat('stone', { map: 'bell_stone', tile: 0.5, rough: 0.95 }) };
  const S = 1.5, PH = 3.55, lean = 0.06;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    B.add('house', box(0.5, 0.22, 0.5).translate(sx * (S + lean * 1.5), 0.11, sz * (S + lean * 1.5)), M.stone);
    const g = cyl(0.13, 0.11, PH, 12); g.translate(0, PH / 2, 0); g.rotateX(-sz * lean * 0.6).rotateZ(sx * lean * 0.6);
    B.add('house', g.translate(sx * (S + lean * 1.4), 0.2, sz * (S + lean * 1.4)), M.wood);
  }
  // low rails (koshinuki) and the tie beams, two tiers; the cross beam the bell hangs from
  for (const [y, h] of [[0.75, 0.16], [2.95, 0.24], [3.45, 0.22]]) for (const ax of [0, 1]) for (const s of [-1, 1]) {
    const L = 2 * S + 0.8; const g = box(ax ? 0.16 : L, h, ax ? L : 0.16);
    B.add('house', g.translate(ax ? s * (S + lean * 0.4) : 0, y, ax ? 0 : s * (S + lean * 0.4)), M.dark);
  }
  B.add('house', box(0.24, 0.3, 2 * S).translate(0, 3.25, 0), M.dark);
  // bracket blocks on the post heads, the eave purlins
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const k of [0, 1]) B.add('house', box(0.3, 0.14, 0.3).translate(sx * S, 3.62 + k * 0.16, sz * S), M.wood);
  for (const s of [-1, 1]) { B.add('house', box(2 * S + 1.2, 0.14, 0.16).translate(0, 3.9, s * (S + 0.35)), M.dark); B.add('house', box(0.16, 0.14, 2 * S + 1.2).translate(s * (S + 0.35), 3.9, 0), M.dark); }
  // the roof: four hipped slopes with flared eaves (a curved section), a short gable and ridge on top
  const roof = (w, d, h, flare) => {
    const g = new THREE.BufferGeometry(), pos = [], uv = [], idx = [];
    const N = 10, rows = 6;
    // a hipped roof as a grid of rings from the eave (r=0) up to the ridge (r=1)
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, y = h * (t * 0.7 + 0.3 * t * t) - flare * Math.pow(1 - t, 2) * 0.0;
      const ww = lerp(w / 2, 0.25, t), dd = lerp(d / 2, d * 0.18, t), lift = flare * Math.pow(1 - t, 3);
      const ring = [[-ww, -dd], [ww, -dd], [ww, dd], [-ww, dd]];
      for (let s = 0; s < 4; s++) for (let i = 0; i < N; i++) {
        const a = ring[s], b = ring[(s + 1) % 4], k = i / N, x = lerp(a[0], b[0], k), z = lerp(a[1], b[1], k);
        const corner = Math.pow(Math.abs(k - 0.5) * 2, 4);   // eaves curl up at the corners
        pos.push(x, y + lift * (0.3 + corner), z); uv.push((s % 2 ? z : x), t * h * 1.6);
      }
    }
    const R = 4 * N;
    for (let j = 0; j < rows; j++) for (let i = 0; i < R; i++) { const a = j * R + i, b = j * R + (i + 1) % R, c = a + R, d2 = b + R; idx.push(a, b, c, b, d2, c); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  };
  B.add('house', roof(2 * S + 2.4, 2 * S + 2.2, 1.6, 0.5).translate(0, 3.98, 0), M.shingle);
  B.add('house', roof(2 * S + 2.3, 2 * S + 2.1, 1.6, 0.5).translate(0, 3.9, 0), M.dark);
  B.add('house', box(1.6, 0.22, 0.3).translate(0, 5.62, 0), M.dark);
  B.add('house', extrude([[-0.7, 0], [0.7, 0], [0, 0.5]], 0.06).translate(0, 5.12, 0.55), M.wood);
  B.add('house', extrude([[-0.7, 0], [0.7, 0], [0, 0.5]], 0.06).translate(0, 5.12, -0.55), M.wood);
  // the bell: the lathe of a bonshō (lip, body, shoulder, crown), the dragon loop, four bands of bosses, strike seat
  const bh = 1.4, br = 0.55, top = 3.1;
  const prof = [[0.0, 0.03], [br * 0.92, 0.03], [br, 0.0], [br * 1.02, 0.08], [br * 0.97, 0.25], [br * 0.93, 0.6], [br * 0.92, 0.95], [br * 0.86, 1.1], [br * 0.6, 1.2], [0.0, 1.22]].map(([r, y]) => [r, y * bh / 1.22]);
  B.add('bell', lathe(prof, 40).translate(0, top - bh - 0.18, 0), M.bronze);
  for (const y of [0.35, 0.8]) B.add('bell', torus(br * 0.95, 0.018, 6, 40).rotateX(Math.PI / 2).translate(0, top - bh - 0.18 + y, 0), M.bronze);
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; B.add('bell', box(0.018, 0.6, 0.02).translate(0, 0.3, br * 0.93).rotateY(a).translate(0, top - bh + 0.42, 0), M.bronze);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const aa = a + 0.35 + j * 0.2; B.add('bell', sphere(0.022, 6, 4).translate(Math.sin(aa) * br * 0.93, top - 0.55 + i * 0.1 - 0.18, Math.cos(aa) * br * 0.93), M.bronze); } }
  B.add('bell', cyl(0.07, 0.07, 0.02, 16).rotateZ(Math.PI / 2).translate(br * 1.0, top - bh - 0.18 + 0.32, 0), M.bronze);
  B.add('bell', torus(0.12, 0.04, 8, 16, Math.PI).translate(0, top - 0.12, 0), M.bronze);
  // the striker: a log hung on two ropes from the beam, level with the strike seat
  const sy = top - bh - 0.18 + 0.32, sx0 = 0.55;
  B.add('striker', cyl(0.1, 0.1, 1.6, 14).rotateZ(Math.PI / 2).translate(sx0 + 0.8, sy, 0), M.log);
  for (const x of [sx0 + 0.25, sx0 + 1.3]) B.add('striker', cyl(0.012, 0.012, 3.0 - sy, 5).translate(x, (3.0 + sy) / 2, 0), M.rope);
  B.add('striker', tube(curve([[sx0 + 1.6, sy, 0], [sx0 + 1.75, sy - 0.4, 0.05], [sx0 + 1.7, sy - 1.0, 0.1]], 10), 0.014, 5), M.rope);
  const root = B.build('temple_bell');
  marker(root.getObjectByName('bell'), 'strike', V(br, sy, 0));
  marker(root.getObjectByName('striker'), 'pivot', V(sx0 + 0.8, 3.0, 0));
  return root;
}
