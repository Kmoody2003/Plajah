import { keepTier } from './keep';
// The landmarks every reference shot is composed around: a snow-capped volcano far up the valley beside the
// low sun, the castle keep on its own hill in the middle distance (stone ishigaki base, white plaster tiers,
// dark kawara roofs, corner turrets), and layered forested hills between, so the valley never ends in open sea.
// The haze (look.ts) turns all of it into the soft, warm silhouettes of the shots.
import * as THREE from 'three/webgpu';
import { positionLocal, positionWorld, normalWorld, mix, smoothstep, vec3, float, sin, atan, color, texture, vec2, normalMap, attribute, abs } from 'three/tsl';
import { pbr, triplanarMaterial } from './core/materials';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

function hash2(x: number, z: number) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x: number, z: number) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, z: number) => vnoise(x, z) * 0.5 + vnoise(x * 2.1, z * 2.1) * 0.27 + vnoise(x * 4.3, z * 4.3) * 0.14 + vnoise(x * 8.7, z * 8.7) * 0.09;

export interface TreeAt { x: number; y: number; z: number; h: number }
export interface Landmarks { group: THREE.Group; castle: THREE.Group; castleAt: THREE.Vector3; mountainAt: THREE.Vector3;
  /** Umbrella-pine spots for the forest: full 3D on the valley walls, impostors beyond. */
  treeNear: TreeAt[]; treeFar: TreeAt[] }

export function buildLandmarks(o: { compact?: boolean; inner: { xMin: number; xMax: number; zMin: number; zMax: number }; heightAt: (x: number, z: number) => number }): Landmarks {
  const group = new THREE.Group(); group.name = 'landmarks';
  const { inner } = o;

  // ── The volcano: Fuji's concave profile on a dense radial mesh, cut by erosion gullies that deepen toward the
  //    summit; aerial rock on the flanks, forest at the foot, snow lying in the gullies below the snow line ──
  const mountainAt = new THREE.Vector3(-420, 0, 4300);
  const H = 980, R = 3400;
  {
    const RINGS = o.compact ? 64 : 110, SEGS = o.compact ? 160 : 320;
    const pos = new Float32Array((RINGS + 1) * (SEGS + 1) * 3), gul = new Float32Array((RINGS + 1) * (SEGS + 1));
    const ridged = (v: number) => 1 - Math.abs(2 * v - 1);
    for (let j = 0; j <= RINGS; j++) {
      // rings packed toward the summit, where the gullies are (and where the eye goes)
      const t = j / RINGS, r = R * (1 - Math.pow(t, 0.8) * 0.955);
      const y0 = H * Math.pow(1 - r / R, 2.2), up = y0 / H;
      for (let i = 0; i <= SEGS; i++) {
        const a = (i / SEGS) * Math.PI * 2;
        // gullies: ridged noise round the cone, finer and deeper toward the top, wandering with height
        const wob = fbm(Math.cos(a) * 3 + up * 2, Math.sin(a) * 3) * 1.4;
        const g1 = ridged(vnoise(a * 18 + wob, up * 3)), g2 = ridged(vnoise(a * 47 + wob * 2, up * 7 + 3));
        const cut = Math.pow(Math.max(0, 1 - (g1 * 0.65 + g2 * 0.35)), 1.6);          // 1 in a gully floor
        const depth = (18 + 70 * up) * Math.min(1, up * 3.2);                          // none at the foot
        const rr = r * (1 + 0.012 * (fbm(a * 4, up * 4) - 0.5)) - cut * depth * 0.6;
        const yy = y0 - cut * depth * 0.5 + (j === RINGS ? -35 * fbm(a * 5, 1) : 0) + 6 * (fbm(a * 30, up * 20) - 0.5) * up;
        const k = j * (SEGS + 1) + i;
        pos.set([Math.cos(a) * rr, yy, Math.sin(a) * rr], k * 3); gul[k] = cut;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < RINGS; j++) for (let i = 0; i < SEGS; i++) { const k = j * (SEGS + 1) + i, k2 = k + SEGS + 1; idx.push(k, k2, k + 1, k + 1, k2, k2 + 1); }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); mg.setAttribute('gully', new THREE.BufferAttribute(gul, 1));
    mg.setIndex(idx); mg.computeVertexNormals();
    const RK = pbr('aerial_rocks_02'), GR = pbr('aerial_grass_rock');
    const mm = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, side: THREE.DoubleSide });
    const ly: N = positionLocal.y, gully: N = attribute('gully', 'float');
    const ang: N = atan(positionLocal.z, positionLocal.x);
    // rock projected round the cone (angle × height), so the strata run with the slope
    const uvR: N = vec2(ang.mul(R / 140), ly.div(90));
    const rock: N = texture(RK.diff, uvR).rgb.mul(vec3(0.62, 0.6, 0.6));
    const foot: N = texture(GR.diff, positionLocal.xz.div(260)).rgb.mul(vec3(0.7, 0.85, 0.66));
    // the snow line, ragged; snow reaches lower down the gullies and leaves the ridges bare near its edge
    const line: N = float(H * 0.58).add(sin(ang.mul(23)).mul(28)).add(sin(ang.mul(7).add(1.3)).mul(34)).sub(gully.mul(120));
    const snow: N = smoothstep(line.sub(18), line.add(30), ly);
    const snowCol: N = mix(vec3(0.86, 0.88, 0.92), vec3(0.97, 0.96, 0.94), smoothstep(H * 0.6, H, ly));
    const lower: N = mix(foot, rock, smoothstep(H * 0.12, H * 0.3, ly));
    mm.colorNode = mix(lower.mul(gully.mul(-0.25).add(1)), snowCol, snow);
    mm.normalNode = normalMap(texture(RK.nor, uvR));
    const mountain = new THREE.Mesh(mg, mm);
    mountain.position.copy(mountainAt);
    group.add(mountain);
  }

  // ── Far land: forested hills ringing the play area and climbing toward the mountain. One mesh whose grid is
  //    packed near the valley (metres between vertices) and loose at the horizon (tens of metres), shaped by
  //    eroded (ridged) noise, painted with aerial grass-over-rock and bare rock on the steeps. ─────────────
  const fx = 9000, seg = o.compact ? 200 : 300, FC = new THREE.Vector2(0, 300), half = fx / 2, WP = 2.0;
  const warp = (u: number) => Math.sign(u) * Math.pow(Math.abs(u), WP) * half;         // grid → world (u in −1…1)
  const unwarp = (w: number) => Math.sign(w) * Math.pow(Math.min(1, Math.abs(w) / half), 1 / WP);
  const castleAt = new THREE.Vector3(62, 0, 400);   // on the sightline up the street, left of the mountain (the street shot)
  const ridgedFbm = (x: number, z: number) => { let v = 0, a = 0.5, f = 1; for (let k = 0; k < 5; k++) { const n = 1 - Math.abs(2 * vnoise(x * f, z * f) - 1); v += n * n * a; a *= 0.5; f *= 2.03; } return v; };
  const farHeight = (x: number, z: number) => {
    const ox = Math.max(0, inner.xMin + 2 - x, x - inner.xMax + 2), oz = Math.max(0, z - inner.zMax + 2);
    const out = Math.hypot(ox, oz);
    if (!(z > -470 && out > 0)) return -30;   // (the coast: river.ts COAST_DZ)
    const ridge = Math.min(1, out / 160);
    const axis = Math.abs(x + 0.0977 * z), side = THREE.MathUtils.smoothstep(axis, 160 + z * 0.06, 700 + z * 0.12);
    // big forms, eroded ridges on the slopes, small relief everywhere
    const big = 190 * fbm(x / 900, z / 900) + 120 * ridgedFbm(x / 700, z / 700) * side;
    let y = (6 + 26 * fbm(x / 220, z / 220) + side * big + 9 * (fbm(x / 48, z / 48) - 0.5) + 3 * (vnoise(x / 13, z / 13) - 0.5)) * ridge
      + o.heightAt(THREE.MathUtils.clamp(x, inner.xMin, inner.xMax), THREE.MathUtils.clamp(z, inner.zMin, inner.zMax)) * (1 - ridge);
    y *= THREE.MathUtils.smoothstep(z, -470, -360);
    const dc = Math.hypot(x - castleAt.x, z - castleAt.z);
    return Math.max(y * (dc < 220 ? THREE.MathUtils.smoothstep(dc, 60, 220) : 1), dc < 140 ? 46 * (1 - THREE.MathUtils.smoothstep(dc, 70, 140)) : 0);
  };
  const fg = new THREE.PlaneGeometry(2, 2, seg, seg); fg.rotateX(-Math.PI / 2);
  const fp = fg.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < fp.count; i++) {
    const x = warp(fp.getX(i)) + FC.x, z = warp(fp.getZ(i)) + FC.y;
    fp.setXYZ(i, x, farHeight(x, z), z);
  }
  fg.computeVertexNormals();
  {
    const GR = pbr('aerial_grass_rock'), RK = pbr('aerial_rocks_02'), FG = pbr('forrest_ground_01');
    const fm = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
    const pw: N = positionWorld, n: N = normalWorld;
    const uvA: N = pw.xz.div(90), uvB: N = pw.xz.div(23);
    // grass-over-rock at two scales (kills the tiling), forest floor in the hollows, rock on the steeps
    const grass: N = texture(GR.diff, uvA).rgb.mul(texture(GR.diff, uvB).rgb.mul(0.6).add(0.55)).mul(vec3(0.5, 0.62, 0.42));   // under forest: dark
    const forest: N = texture(FG.diff, pw.xz.div(14)).rgb.mul(vec3(0.5, 0.62, 0.42));
    const uvS: N = mix(vec2(pw.z, pw.y), vec2(pw.x, pw.y), smoothstep(0.4, 0.7, abs(n.z))).div(40);
    const rock: N = texture(RK.diff, uvS).rgb.mul(0.8);
    const macro: N = texture(GR.diff, pw.xz.div(1100)).rgb.dot(vec3(0.33, 0.33, 0.33)).mul(0.9).add(0.55);
    const steep: N = smoothstep(0.82, 0.6, n.y);
    const hollow: N = smoothstep(30, 0, pw.y).mul(0.6);
    fm.colorNode = mix(mix(grass, forest, hollow), rock, steep).mul(macro);
    fm.normalNode = normalMap(mix(texture(GR.nor, uvA).rgb, texture(RK.nor, uvS).rgb, steep));
    const farLand = new THREE.Mesh(fg, fm); farLand.receiveShadow = false;
    group.add(farLand);
  }
  castleAt.y = 46;
  // the far land's height where it is actually drawn (bilinear on the warped grid), for placing things on it
  const farAt = (x: number, z: number) => {
    const gx = (unwarp(x - FC.x) + 1) / 2 * seg, gz = (unwarp(z - FC.y) + 1) / 2 * seg;
    const i0 = Math.max(0, Math.min(seg - 1, Math.floor(gx))), j0 = Math.max(0, Math.min(seg - 1, Math.floor(gz)));
    const tx = gx - i0, tz = gz - j0, at = (i: number, j: number) => fp.getY(j * (seg + 1) + i);
    return (at(i0, j0) * (1 - tx) + at(i0 + 1, j0) * tx) * (1 - tz) + (at(i0, j0 + 1) * (1 - tx) + at(i0 + 1, j0 + 1) * tx) * tz;
  };
  const inside = (x: number, z: number) => x > inner.xMin + 1 && x < inner.xMax - 1 && z < inner.zMax - 1 && z > inner.zMin;
  const groundY = (x: number, z: number) => (inside(x, z) ? o.heightAt(x, z) : farAt(x, z));
  const slope = (x: number, z: number, r = 4) => Math.hypot(groundY(x + r, z) - groundY(x - r, z), groundY(x, z + r) - groundY(x, z - r)) / (2 * r);

  // ── The town beyond: a carpet of roofs from the valley head to the castle hill (the shots' sea of roofs) ──
  {
    const bodyG = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const pr = new THREE.Shape(); pr.moveTo(-0.62, 0); pr.lineTo(-.26,.23); pr.lineTo(-.04,.47); pr.lineTo(-.04,.55); pr.lineTo(.04,.55); pr.lineTo(.04,.47); pr.lineTo(.26,.23); pr.lineTo(0.62, 0); pr.lineTo(-0.62, 0);
    const roofG = new THREE.ExtrudeGeometry(pr, { depth: 1.12, bevelEnabled: false }).translate(0, 0, -0.56).rotateY(Math.PI / 2);
    const MAXN = 900;
    // seen from the hilltop and down the street: plaster walls over a dark timber skirt, tiled kawara roofs
    const PL = pbr('painted_plaster_wall'), RT = pbr('grey_roof_tiles');
    const bodyMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const pw: N = positionWorld;
    const skirt: N = smoothstep(.32, .36, positionLocal.y).oneMinus();   // the lower third of each house (unit box)
    const wood = pbr('japanese_wooden_wall');
    const facade = vec2(pw.x.add(pw.z), pw.y);
    const boards = texture(wood.diff, facade.div(2.3)).rgb;
    const shade = smoothstep(.78, 1, positionLocal.y).mul(.52).oneMinus();
    bodyMat.colorNode = mix(texture(PL.diff, vec2(pw.x.add(pw.z), pw.y).div(3)).rgb, boards, skirt).mul(shade);
    const roofMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55 });
    roofMat.colorNode = texture(RT.diff, pw.xz.div(2.2)).rgb.mul(vec3(0.5, 0.53, 0.6));
    roofMat.normalNode = normalMap(texture(RT.nor, pw.xz.div(2.2)));
    const bodies = new THREE.InstancedMesh(bodyG, bodyMat, MAXN);
    const roofs = new THREE.InstancedMesh(roofG, roofMat, MAXN);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const walls = [0xe6dccb, 0xd9cdb6, 0x6a4a32, 0x5a3e2a, 0xeee6d6].map((c) => new THREE.Color(c));
    let n = 0;
    for (let gz = 150; gz < 560 && n < MAXN; gz += 8.5) for (let gx = -260; gx < 300 && n < MAXN; gx += 8.5) {
      if (Math.round(gz / 8.5) % 4 === 0 || Math.round(gx / 8.5) % 5 === 0) continue;   // streets
      const x = gx + (hash2(gx, gz) - 0.5) * 3, z = gz + (hash2(gz, gx) - 0.5) * 3;
      if (inside(x, z)) continue;
      const dc = Math.hypot(x - castleAt.x, z - castleAt.z);
      if (dc < 120) continue;                                  // the castle's own hill and moat
      if (Math.abs(x + 0.0977 * z) > 230 + (z - 150) * 0.15) continue;   // the town fills the valley floor
      if (hash2(x * 3, z * 7) < 0.18 || slope(x, z) > 0.32) continue;
      const w = 5 + hash2(x, z * 2) * 4, d = 4.5 + hash2(z, x * 2) * 2.5, h = 3 + (hash2(x * 5, z) < 0.5 ? 0 : 2.2);
      const yaw = (hash2(gx * 0.1, gz * 0.1) < 0.5 ? 0 : Math.PI / 2) + 0.08 * (hash2(x, z) - 0.5);
      const y = groundY(x, z) - 0.3;
      q.setFromAxisAngle(up, yaw);
      m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, d)); bodies.setMatrixAt(n, m4);
      bodies.setColorAt(n, walls[(hash2(x * 9, z * 3) * walls.length) | 0]);
      m4.compose(new THREE.Vector3(x, y + h, z), q, new THREE.Vector3(w + 1.2, 2.4 + hash2(x, z * 5) * 0.8, d + 1)); roofs.setMatrixAt(n, m4);
      n++;
    }
    bodies.count = roofs.count = n;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    bodies.computeBoundingSphere(); roofs.computeBoundingSphere();
    group.add(bodies, roofs);
  }

  // ── Pines (the shots' umbrella pines): spots for the ez-tree forest (core/forest.ts, planted by chapter1):
  //    full 3D trees on the valley walls, baked impostors on the far hills and round the castle ──────────
  const treeNear: { x: number; y: number; z: number; h: number }[] = [], treeFar: { x: number; y: number; z: number; h: number }[] = [];
  {
    const MAXP = 30000;
    let n = 0, far = false;
    const plant = (x: number, z: number, s: number) => {
      if (n >= MAXP) return;
      (far ? treeFar : treeNear).push({ x, y: groundY(x, z) - 0.3, z, h: s * 1.05 });
      n++;
    };
    // the valley walls inside the play area (bare slopes in the first pass)
    // the hillsides in view of the city: dense woods (Ravencrest's standard), stands with the odd clearing
    // (east: the whole wall up to the play area's edge; the clearings are thinned stands, not bare ground — bare,
    // the hazy slopes read as flat pale slabs from the forest road)
    for (let z = -450; z < 175; z += 2.1) for (const sd of [-1, 1]) for (let k = 0; k < (sd > 0 ? 9 : 6); k++) {
      const x = sd > 0 ? 45 + hash2(z, k * 7 + sd) * 78 : -(162 + hash2(z, k * 7 + sd) * 22);
      if (hash2(x, z + k) < (fbm(x / 40, z / 40) < 0.3 ? 0.68 : 0.22)) continue;
      plant(x, z + (hash2(k, z) - 0.5) * 2.5, (sd > 0 ? 9 : 7) + hash2(x * 2, z) * (sd > 0 ? 7 : 6));
    }
    // the hills outside, thick where they rise, thin on the valley floor
    far = true;
    for (let i = 0; i < 110000 && n < MAXP; i++) {
      const x = (hash2(i, 1.7) - 0.5) * 2400, z = -440 + hash2(2.3, i) * 1900;
      if (inside(x, z) || Math.hypot(x - castleAt.x, z - castleAt.z) < 80) continue;
      const y = groundY(x, z); if (y < 4) continue;
      const axis = Math.abs(x + 0.0977 * z);
      if (axis < 200 && hash2(i, 9) < 0.85) continue;          // the town's valley floor
      if (fbm(x / 260, z / 260) < 0.36) continue;              // clearings: the forest grows in stands, not evenly
      plant(x, z, 9 + hash2(i, 3) * 9);
    }
    // round the castle hill
    // the castle ring stays impostors (400 m out)
    for (let i = 0; i < 160; i++) { const a = i * 2.4, r = 90 + hash2(i, 5) * 60; plant(castleAt.x + Math.cos(a) * r, castleAt.z + Math.sin(a) * r, 8 + hash2(i, 8) * 5); }
  }

  // ── The castle keep: ishigaki base, five white tiers under flared kawara roofs, two turrets ──────────
  const T = pbr('grey_roof_tiles');
  // photoreal pass (Flow Castle_of_Otsu-no-ura_view): the ishigaki in real stone relief, the tiers in rough lime
  // plaster with grey rain streaks run down from each eave, the boarding weathered dark (core/materials triplanar:
  // cavity, anti-tiling and relief)

  const stone = triplanarMaterial('japanese_stone_wall', { metresPerTile: 5.2, tint: 0xbcb6b0, bump: 2.2 }).clone();
  // Mineral staining at the foot of the battered walls, in castle-local metres.
  const damp = smoothstep(0, 5, positionLocal.y).oneMinus();
  stone.colorNode = (stone.colorNode as N).mul(mix(vec3(1), vec3(.51, .58, .47), damp));
  const plaster = triplanarMaterial('painted_plaster_wall', { metresPerTile: 2.6, desat: 0.5, cavity: 0.3, bump: 0.6 }).clone();
  {
    // the scan averages ~0.67 grey: lift it to the lime white of the refs (~0.78), a touch warm
    const base: N = (plaster.colorNode as N).mul(vec3(1.17, 1.16, 1.12) as N);
    // streaks: thin vertical runs, densest just under each tier's eave (the tiers are ~5–6 m: a sawtooth in height)
    const run: N = sin(positionWorld.x.add(positionWorld.z).mul(5.3)).mul(sin(positionWorld.x.sub(positionWorld.z).mul(2.1))).mul(0.5).add(0.5);
    const under: N = positionWorld.y.mul(1 / 5.6).fract().oneMinus().pow(3);
    plaster.colorNode = base.mul(attribute('eaveLight', 'float')).mul(mix(float(1), vec3(0.7, 0.69, 0.68), run.mul(under).mul(0.4)));
  }
  const roof = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
  // Rotate tile rows with each hip. Use the scan's packed AO and roughness
  // instead of one uniform highlight across every tile and mortar joint.
  const roofUV = mix(positionLocal.xz, vec2(positionLocal.z, positionLocal.x.negate()),
    abs(normalWorld.x).greaterThan(abs(normalWorld.z)).select(1, 0)).div(3.4);
  const channels = texture(T.ard, roofUV);
  roof.colorNode = texture(T.diff, roofUV).rgb.mul(vec3(.48, .55, .62));
  roof.normalNode = normalMap(texture(T.nor, roofUV));
  roof.aoNode = channels.r;
  roof.roughnessNode = channels.g.clamp(.32, .91);
  const timber = triplanarMaterial('japanese_wooden_wall', { metresPerTile: 1.8, tint: 0xd8d0c8 });   // charred yakisugi boarding
  void vec2;
  const castle = new THREE.Group(); castle.name = 'castle';
  const base = new THREE.Mesh(new THREE.CylinderGeometry(24, 33, 16, 4, 1), stone); base.rotation.y = Math.PI / 4; base.position.y = 8; castle.add(base);
  let y = 16;
  [[30, 26, 7.5, 3.2], [25, 21, 6.5, 2.8], [20, 17, 6, 2.5], [15, 13, 5.5, 2.2], [11, 10, 5, 2]].forEach(([w, d, h, e]) => { keepTier(castle, plaster, timber, roof, w, d, h, y, e, w === 11); y += h + 2.4; });
  for (const [tx, tz] of [[-38, 22], [36, 30], [-30, -34]]) {
    const t = new THREE.Group();
    const b2 = new THREE.Mesh(new THREE.CylinderGeometry(8, 11, 9, 4, 1), stone); b2.rotation.y = Math.PI / 4; b2.position.y = 4.5; t.add(b2);
    keepTier(t, plaster, timber, roof, 11, 9, 6, 9, 1.7, true);
    t.position.set(tx, 0, tz); castle.add(t);
  }
  castle.position.copy(castleAt);
  castle.rotation.y = Math.PI + 0.25;   // the keep's face toward the town
  group.add(mergeByMaterial(castle, plaster));   // keep and turrets → one draw per material
  return { group, castle, castleAt, mountainAt, treeNear, treeFar };
}

/** Bake a built group into one mesh per material (its own transform kept): a few draw calls instead of one a piece. */
function mergeByMaterial(root: THREE.Object3D, plaster: THREE.Material) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), m4 = new THREE.Matrix4();
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material)) return;
    const g = m.geometry.clone().applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld));
    // Preserve shared roof vertices and hard box edges through batching.
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    if (m.material === plaster && !g.attributes.eaveLight) {
      g.setAttribute('eaveLight', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
    }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    (by.get(m.material) ?? by.set(m.material, []).get(m.material)!).push(g);
  });
  const out = new THREE.Group(); out.name = root.name;
  out.position.copy(root.position); out.quaternion.copy(root.quaternion); out.scale.copy(root.scale);
  for (const [mat, list] of by) {
    const g = mergeGeometries(list, false); if (!g) continue;
    const mesh = new THREE.Mesh(g, mat); mesh.castShadow = false; mesh.receiveShadow = true; out.add(mesh);
  }
  return out;
}
