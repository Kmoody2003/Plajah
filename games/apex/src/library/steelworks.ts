import * as THREE from 'three';
import { Kit, PAL, mat, seeded } from './kit';

/**
 * Steelworks pieces for the Ironworks (Kenne's North Harbor Circuit II): the plant a race runs through, code-built and sized from real integrated works.
 * Ironmaking (blast furnace with hot-blast stoves, downcomer and dust catcher, coke oven battery with quench tower), steelmaking (BOF shop), rolling
 * (hot strip mill shed with a roof monitor), raw materials (stockpiles, stacker-reclaimer, grab ship unloader), finishing (Goliath gantry crane over coil
 * storage), works railway (torpedo ladle car, slag pot car, coil car, ore car, switcher), utilities (cooling tower, gas holder, chimney, water tower,
 * transformer yard, fuel tanks) and the gate side (gatehouse, weighbridge, offices, canteen), plus yard clutter and race furniture.
 * Every piece: metres, centred on its footprint, standing on y = 0, front toward +z, built from the shared kit palette (src/library/kit.ts) so
 * mergeByMaterial folds a whole district into a handful of draws. Returns a THREE.Group named `lib:<id>`; `userData` carries hook points (local).
 */

// a small shared palette: few materials, so the district merges to few draws
const M = {
  shell: () => mat(0x5d5a57, 0.62, 0.55),            // blast furnace / stove shell (heat-darkened steel)
  rust: () => mat(PAL.rust, 0.8, 0.35),
  frame: () => mat(PAL.darkSteel, 0.6, 0.5),
  galv: () => mat(PAL.galvanized, 0.5, 0.5),
  clad: () => mat(0x6f7c86, 0.65, 0.35),             // blue-grey profiled cladding
  cladLight: () => mat(PAL.corrugated, 0.7, 0.35),
  roof: () => mat(PAL.roofDark, 0.6, 0.4),
  conc: () => mat(PAL.concrete, 0.88),
  darkConc: () => mat(PAL.darkConcrete, 0.92),
  brick: () => mat(PAL.brick, 0.9),
  refractory: () => mat(0x6b5446, 0.9),
  yellow: () => mat(PAL.safetyYellow, 0.6, 0.3),
  red: () => mat(PAL.red, 0.6),
  white: () => mat(PAL.white, 0.6, 0.3),
  black: () => mat(PAL.black, 0.7, 0.4),
  glass: () => mat(PAL.glass, 0.2, 0.3),
  orange: () => mat(0xd8641e, 0.55, 0.25),
  blue: () => mat(0x2f5f8f, 0.55, 0.45),
  hot: () => mat(0xff7a1a, 0.5, 0, 0xff6a10),         // glowing slag / hot metal (emissive)
  lamp: () => mat(0xfff1c8, 0.4, 0, 0xffe2a0),
};

function addMesh(k: Kit, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, shadow = true): THREE.Mesh {
  const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.set(rx, ry, rz); me.castShadow = shadow; me.receiveShadow = true; k.g.add(me); return me;
}

// ---------- ironmaking ----------

/**
 * Blast furnace complex: the furnace (hearth, bosh, stack, top with uptakes) in its steel structure, the bustle pipe, three hot-blast stoves in a row on
 * local -x with their chimney, the hot-blast main, the downcomer from the top to the dust catcher on +x, and the cast house on +z.
 * userData.charge: the furnace top's charging point (the conveyor ends there); userData.tapLine: z of the ladle track under the cast house.
 * Footprint about x -50..34, z -16..38.
 */
export function blastFurnace(seed = 1): THREE.Group {
  const k = new Kit('lib:blast-furnace');
  const shell = M.shell(), frame = M.frame(), refr = M.refractory(), conc = M.conc();
  k.slab(0, 0, 0, 22, 1.2, 22, conc);
  k.cyl(0, 1.2, 0, 7.4, 6, refr, 20);                                       // hearth
  k.cyl(0, 7.2, 0, 7.4, 6, shell, 20, 8.2);                                 // bosh
  k.cyl(0, 13.2, 0, 8.2, 20, shell, 20, 5.6);                               // stack
  k.cyl(0, 33.2, 0, 5.6, 4, shell, 18, 3.4);                                // top cone
  k.cyl(0, 37.2, 0, 3.4, 3, frame, 14);                                     // top hopper / bell house
  for (let a = 0; a < 4; a++) { const ang = a * Math.PI / 2 + Math.PI / 4; k.beam([Math.cos(ang) * 3.4, 38, Math.sin(ang) * 3.4], [Math.cos(ang) * 2, 46, Math.sin(ang) * 2], 0.7, shell); }   // uptakes
  k.sphere(0, 46.5, 0, 2.2, shell, 12);
  // structure: four corner towers with platforms every 8 m
  for (const [x, z] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) k.slab(x, 1.2, z, 0.9, 42, 0.9, frame);
  for (let y = 9; y < 44; y += 8) { k.slab(0, y, -10, 21, 0.35, 1.6, frame); k.slab(0, y, 10, 21, 0.35, 1.6, frame); k.slab(-10, y, 0, 1.6, 0.35, 21, frame); k.slab(10, y, 0, 1.6, 0.35, 21, frame); }
  const ring = new THREE.TorusGeometry(10.5, 0.9, 8, 28); ring.rotateX(Math.PI / 2); addMesh(k, ring, shell, 0, 12, 0);   // bustle pipe
  for (let a = 0; a < 12; a++) { const ang = a * Math.PI / 6; k.beam([Math.cos(ang) * 10, 12, Math.sin(ang) * 10], [Math.cos(ang) * 7.6, 7.5, Math.sin(ang) * 7.6], 0.28, shell); }   // tuyere stocks
  // downcomer: from the top across to the dust catcher on +x, then the dirty-gas main down
  k.beam([1.5, 46, 0], [24, 30, 0], 1.3, shell);
  k.cyl(26, 10, 0, 5, 14, shell, 16);                                       // dust catcher
  k.cyl(26, 4, 0, 1.2, 6, shell, 12, 5);                                    // its cone
  k.dome(26, 24, 0, 5, 3, shell);
  for (const [x, z] of [[22, -4], [30, -4], [22, 4], [30, 4]]) k.slab(x, 0, z, 0.8, 11, 0.8, frame);
  k.beam([26, 27, 0], [26, 33, 0], 1.0, shell); k.beam([26, 33, 0], [33, 33, -12], 1.0, shell);   // to the gas cleaning (off the piece's -z edge)
  // three hot-blast stoves on -x, their chimney behind, the hot-blast main into the bustle pipe
  const stoves = [-22, -31, -40];
  for (const x of stoves) { k.cyl(x, 0, -2, 4.3, 34, shell, 18); k.dome(x, 34, -2, 4.3, 3.2, shell); k.slab(x, 0, -2, 10, 1, 10, conc); }
  k.cylX(-29, 12, 4.5, 1.1, 26, shell, 12);                                 // hot-blast main
  k.beam([-16, 12, 4.5], [-10.5, 12, 1], 1.0, shell);
  k.cyl(-31, 0, -12, 2.6, 58, conc, 14, 1.9);                               // stove chimney
  k.cyl(-31, 54, -12, 2.0, 4, M.red(), 14, 1.9);
  // cast house: a steel shed round the furnace front, its roof stepped, the tap-hole floor raised
  k.slab(0, 0, 22, 44, 16, 26, M.cladLight());
  k.gable(0, 16, 22, 26.6, 44.6, 3.2, M.roof(), Math.PI / 2);              // (gable: w across the ridge, d along it; a quarter turn puts the ridge on x)
  k.slab(0, 0, 35.1, 30, 9, 0.3, M.black());                                 // the open ladle-track bay (dark)
  for (const x of [-14, 0, 14]) k.slab(x, 16, 22, 2, 7, 2, frame);         // fume extraction hoods
  k.cylX(0, 21, 22, 1.2, 40, M.galv(), 10);                                 // fume duct
  k.slab(-24, 0, 26, 6, 3.2, 8, M.cladLight());                             // control cabin
  // the skip / conveyor landing at the top on -z
  k.slab(0, 37.2, -6.5, 6, 3, 5, frame);
  k.g.userData.charge = [0, 39, -9];
  k.g.userData.tapLine = 33;                                                 // local z of the ladle track through the cast house bay
  k.g.userData.seed = seed;
  return k.g;
}

/** Coke oven battery: a long brick block of ovens (door frames on both faces), the charging deck with its car rails, the coal tower at one end (local -x),
 *  the battery stack behind it, and the quench tower over the quench track at the far end (+x). Length `len` along local x. */
export function cokeOvenBattery(seed = 1, len = 100): THREE.Group {
  const k = new Kit('lib:coke-oven-battery'), brick = M.brick(), frame = M.frame(), conc = M.conc(), black = M.black();
  k.slab(0, 0, 0, len, 1.5, 18, conc);                                      // the regenerator base
  k.slab(0, 1.5, 0, len, 7, 14, brick);                                     // the ovens
  k.slab(0, 8.5, 0, len + 0.4, 0.6, 15, conc);                              // the top deck
  const doors = Math.floor(len / 2.4);
  for (let i = 0; i < doors; i++) { const x = -len / 2 + 1.2 + i * 2.4; for (const s of [-1, 1]) k.slab(x, 1.6, s * 7.1, 0.55, 6.6, 0.35, i % 2 ? black : frame); }   // buckstays and doors
  for (const s of [-3.4, 3.4]) k.slab(0, 9.1, s, len, 0.2, 0.25, M.galv());   // charging car rails
  k.slab(-len / 2 + 22, 9.3, 0, 8, 4, 12, M.yellow());                       // the larry (charging) car
  for (let i = 0; i < 8; i++) k.cyl(-len / 2 + 8 + i * (len - 16) / 7, 9.1, 5.2, 0.5, 2.4, frame, 8);   // ascension pipes
  k.cylX(0, 12, 5.2, 0.9, len - 6, frame, 10);                              // the gas collecting main
  // coal tower (-x end)
  k.slab(-len / 2 - 9, 0, 0, 14, 34, 14, conc); k.slab(-len / 2 - 9, 34, 0, 15, 1, 15, frame);
  // battery stack behind
  k.cyl(-len / 2 + 6, 0, -14, 3.2, 72, brick, 16, 2.4);
  k.cyl(-len / 2 + 6, 70, -14, 2.5, 2, M.red(), 16, 2.4);
  // quench tower (+x end, over the quench track on +z)
  k.slab(len / 2 + 12, 0, 6, 12, 26, 12, conc);
  k.slab(len / 2 + 12, 26, 6, 9, 6, 9, M.darkConc());
  k.slab(len / 2 + 12, 0, 12.05, 6, 7, 0.2, black);
  k.g.userData.quench = [len / 2 + 12, 32, 6];
  k.g.userData.coalIn = [-len / 2 - 9, 34, 0];
  return k.g;
}

// ---------- steelmaking and rolling ----------

/** Basic oxygen furnace shop: the tall converter aisle, the lower charging aisle in front (+z), the off-gas stack behind and a flux bunker; ladle bay doors
 *  on the front. About 64 x 44 m, the stack 72 m. */
export function bofShop(seed = 1): THREE.Group {
  const k = new Kit('lib:bof-shop'), clad = M.clad(), roof = M.roof(), frame = M.frame();
  k.slab(0, 0, -6, 64, 44, 26, clad); k.gable(0, 44, -6, 26.6, 64.6, 4, roof, Math.PI / 2);          // converter aisle
  k.slab(0, 0, 13, 64, 26, 14, M.cladLight()); k.gable(0, 26, 13, 14.6, 64.6, 2.5, roof, Math.PI / 2);   // charging aisle
  for (const x of [-20, 0, 20]) k.slab(x, 0, 20.05, 9, 14, 0.3, M.black());                         // ladle bay doors
  for (let x = -30; x <= 30; x += 7.5) k.slab(x, 0, 20.1, 0.6, 26, 0.5, frame);                     // columns on the front
  k.slab(0, 30, -19.1, 50, 2, 0.3, M.glass());                                                      // clerestory
  k.cyl(18, 0, -26, 2.6, 72, M.conc(), 14, 2.0); k.cyl(18, 68, -26, 2.1, 4, M.red(), 14, 2.0);      // off-gas stack
  k.beam([14, 46, -10], [18, 52, -24], 1.4, M.shell());                                             // the hood duct into the stack
  k.slab(-24, 44, -12, 9, 10, 9, M.galv());                                                         // flux bunker on the roof
  k.g.userData.ladleDoor = [0, 0, 21];
  return k.g;
}

/** Hot strip mill / finishing mill shed: long and low along local x (`len`), `w` wide, eaves at `h`, a gable roof with a continuous roof monitor (raised
 *  louvred ridge), pilasters every 12 m, truck and rail doors on the front (+z) long side, reheat furnace stacks at the -x end. */
export function rollingMill(seed = 1, len = 240, w = 42, h = 18): THREE.Group {
  const r = seeded(seed), k = new Kit('lib:rolling-mill'), clad = M.clad(), roof = M.roof(), frame = M.frame(), black = M.black();
  k.slab(0, 0, 0, len, h, w, clad);
  k.gable(0, h, 0, w + 0.6, len + 0.6, w * 0.12, roof, Math.PI / 2);
  k.slab(0, h + w * 0.12 - 1.2, 0, len - 8, 3.2, 6, M.cladLight());                // roof monitor
  k.slab(0, h + w * 0.12 - 0.2, 0, len - 8.2, 1.2, 6.2, black);                    // its louvres
  k.gable(0, h + w * 0.12 + 2, 0, 7.2, len - 7.4, 0.9, roof, Math.PI / 2);
  const bays = Math.floor(len / 12);
  for (let b = 0; b <= bays; b++) { const x = -len / 2 + b * (len / bays); for (const s of [-1, 1]) k.slab(x, 0, s * (w / 2 + 0.2), 0.6, h, 0.5, frame); }
  k.slab(0, h * 0.72, w / 2 + 0.06, len - 4, 1.4, 0.1, M.glass());               // high glazing band
  k.slab(0, h * 0.72, -w / 2 - 0.06, len - 4, 1.4, 0.1, M.glass());
  // doors on the front: truck doors and a rail door every ~48 m
  const doors: number[] = [];
  for (let x = -len / 2 + 24; x < len / 2 - 10; x += 48) { k.slab(x, 0, w / 2 + 0.3, 6.5, 7, 0.3, M.darkConc()); doors.push(x); }
  // reheat furnace end (-x): stacks and a lower annex
  k.slab(-len / 2 - 9, 0, 0, 18, 12, w * 0.8, M.cladLight());
  for (const z of [-8, 8]) { k.cyl(-len / 2 - 9, 12, z, 1.6, 30 + r() * 6, M.conc(), 12, 1.3); k.cyl(-len / 2 - 9, 40, z, 1.4, 2.5, M.red(), 12, 1.3); }
  k.g.userData.doors = doors.map((x) => [x, w / 2 + 0.3]);
  return k.g;
}

// ---------- raw materials ----------

/** a stockpile mound along local x: `len` long, `w` wide at the toe, `h` high, its ends coned; follows a ground under it via `yAt(x, z)` (local, may be null) */
export function stockPile(len: number, w: number, h: number, color: number, yAt?: (lx: number, lz: number) => number): THREE.Mesh {
  // a windrow as a stacker builds it: the material at its angle of repose (~36 deg) on both flanks and both hipped ends, a flat ridge along the top,
  // the surface roughened by noise (lumps, slips, bucket scars); a heightfield over the footprint, one mesh
  const slope = Math.tan((36 * Math.PI) / 180), H = Math.min(h, (w / 2 - 1.2) * slope);
  const step = 1.6, nx = Math.max(8, Math.ceil(len / step)), nz = Math.max(6, Math.ceil(w / step));
  const hash = (a: number, b: number): number => { const v = Math.sin(a * 127.1 + b * 311.7 + color * 0.0001) * 43758.5453; return v - Math.floor(v); };
  const vnoise = (x: number, z: number): number => {
    const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
    return (a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz) * 2 - 1;
  };
  const pos: number[] = [], idx: number[] = [], uv: number[] = [];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const x = -len / 2 + (i / nx) * len, z = -w / 2 + (j / nz) * w;
    const edge = Math.min(len / 2 - Math.abs(x), w / 2 - Math.abs(z));                       // distance in from the toe (the hipped ends fall at the same angle)
    let y = Math.min(H, edge * slope);
    if (edge > 0.01) y += (vnoise(x / 7, z / 7) * 0.55 + vnoise(x / 2.6, z / 2.6) * 0.3) * Math.min(1.2, y * 0.25 + 0.15);
    const y0 = yAt ? yAt(x, z) : 0;
    pos.push(x, y0 + Math.max(0, y) - (edge <= 0.01 ? 0.4 : 0), z); uv.push(x / 6, z / 6);
  }
  const row = nz + 1;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) { const a = i * row + j, b = a + 1, c = a + row, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const me = new THREE.Mesh(g, mat(color, 0.98)); me.castShadow = me.receiveShadow = true; me.name = 'stockpile';
  return me;
}

/** a rail-mounted stacker-reclaimer: the portal on two rails `gauge` apart (along local z), the slewing tower, a bucket-wheel boom out toward +x and the
 *  counterweight boom toward -x; the yard belt runs beside it */
export function stackerReclaimer(seed = 1, boom = 38): THREE.Group {
  const k = new Kit('lib:stacker-reclaimer'), y = M.yellow(), frame = M.frame(), gauge = 7;
  for (const s of [-1, 1]) for (const z of [-5, 5]) { k.slab(s * gauge / 2, 0, z, 1.2, 1.2, 3, frame); k.slab(s * gauge / 2 * 0.7, 1.2, z * 0.7, 0.8, 7, 0.8, y); }
  k.slab(0, 7.5, 0, gauge + 1.5, 1.2, 9, y);
  k.cyl(0, 8.7, 0, 3, 3, y, 14);
  k.slab(0, 11.7, 0, 6, 4, 6, M.white());                                     // the cab house
  k.beam([2, 10, 0], [boom, 6, 0], 0.9, y); k.beam([2, 14, 0], [boom * 0.55, 18, 0], 0.35, frame); k.beam([boom * 0.55, 18, 0], [boom, 7, 0], 0.3, frame);
  k.slab(boom * 0.5, 7.6, 1.6, boom - 4, 0.6, 1.6, M.black());               // boom belt
  const wheel = new THREE.CylinderGeometry(3.4, 3.4, 1.2, 14); wheel.rotateX(Math.PI / 2); addMesh(k, wheel, y, boom + 1, 5.5, 0);
  k.beam([-2, 11, 0], [-18, 9, 0], 0.7, y); k.slab(-19, 6, 0, 4, 4, 4, M.conc());   // counterweight
  k.g.userData.gauge = gauge;
  return k.g;
}

/** a grab ship unloader on quay rails (`gauge` apart across local x... legs along local x), its girder reaching out over the water toward +z, the trolley
 *  and grab, and the receiving hopper on the land side feeding the quay belt */
export function grabUnloader(seed = 1): THREE.Group {
  const k = new Kit('lib:grab-unloader'), blue = M.blue(), frame = M.frame(), gauge = 18, H = 34;
  for (const x of [-7, 7]) for (const z of [-gauge / 2, gauge / 2]) { k.slab(x, 0, z, 1.6, H, 1.6, blue); k.slab(x, 0, z, 2.6, 1.3, 3.4, frame); }
  for (const z of [-gauge / 2, gauge / 2]) k.slab(0, H * 0.5, z, 15.6, 1.4, 1.4, blue);
  for (const x of [-3.5, 3.5]) k.slab(x, H, 6, 1.2, 2.6, 66, blue);           // girder: from 27 m inland out 39 m over the water
  k.slab(0, H + 2.6, -20, 8, 6, 10, M.white());                               // machinery house
  k.beam([0, H + 2.6, -6], [0, H + 14, -6], 0.6, blue);
  for (const z of [-24, 30]) k.beam([0, H + 14, -6], [0, H + 2.6, z], 0.12, frame);
  k.slab(0, H - 3, 26, 6, 3, 6, M.yellow());                                  // trolley
  k.beam([0, H - 3, 26], [0, H - 16, 26], 0.05, frame); k.slab(0, H - 19.5, 26, 3, 3.4, 3, M.yellow());   // grab
  // receiving hopper on the land side, under the girder
  k.slab(0, 9, -2, 9, 5, 9, M.galv()); for (const x of [-4, 4]) for (const z of [-6, 2]) k.slab(x, 0, z, 0.6, 9, 0.6, frame);
  k.cyl(0, 6, -2, 2.5, 3, M.galv(), 10, 4.5);
  k.g.userData.hopper = [0, 8, -2];
  return k.g;
}

// ---------- finishing and dispatch ----------

/** a Goliath gantry crane over coil storage: two leg frames on rails `span` apart (across local x), the box girder, the trolley and its coil tong */
export function gantryCrane(seed = 1, span = 32, h = 16): THREE.Group {
  const k = new Kit('lib:gantry-crane'), y = M.yellow(), frame = M.frame();
  for (const s of [-1, 1]) {
    const x = s * span / 2;
    k.slab(x, 0, 0, 1.4, 1.2, 9, frame);                                     // end carriage on the rail
    k.beam([x, 1.2, -3.8], [x * 0.98, h, 0], 0.55, y); k.beam([x, 1.2, 3.8], [x * 0.98, h, 0], 0.55, y);
  }
  k.slab(0, h, 0, span + 6, 2.2, 2.8, y);                                     // box girder
  k.slab(0, h + 2.2, 0, 1.2, 0.6, 2.6, frame);
  const tx = (seeded(seed)() - 0.5) * span * 0.6;
  k.slab(tx, h - 0.4, 0, 4, 2.6, 4, M.orange());                              // trolley
  k.slab(tx - 5.5, h - 3.6, 2.4, 3, 2.6, 2.4, M.glass());                     // cab
  for (const dx of [-0.8, 0.8]) k.beam([tx + dx, h - 0.4, 0], [tx + dx, h - 7, 0], 0.04, frame);
  k.slab(tx, h - 8.5, 0, 2.4, 1.5, 1.2, frame);                               // coil tong
  return k.g;
}

/** a coil and slab yard's stock as instanced meshes: `coils` [x, y, z, yaw] (eye horizontal along yaw), `slabs` [x, y, z, yaw] stacks of 6 */
export function coilStock(coils: number[][], slabs: number[][]): THREE.Group {
  const g = new THREE.Group(); g.name = 'lib:coil-stock';
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3(), col = new THREE.Color();
  if (coils.length) {
    const geo = new THREE.CylinderGeometry(0.95, 0.95, 1.35, 14); geo.rotateZ(Math.PI / 2);
    const im = new THREE.InstancedMesh(geo, mat(0xb9bcbe, 0.35, 0.85), coils.length);
    coils.forEach(([x, y, z, yaw], i) => { im.setMatrixAt(i, m4.compose(p.set(x, y + 0.95, z), q.setFromEuler(e.set(0, yaw, 0)), sc)); im.setColorAt(i, col.setHSL(0.58, 0.04, 0.55 + ((i * 7919) % 13) / 60)); });
    im.castShadow = im.receiveShadow = true; im.name = 'steel-coils'; g.add(im);
  }
  if (slabs.length) {
    const geo = new THREE.BoxGeometry(9.5, 0.25, 1.6);
    const im = new THREE.InstancedMesh(geo, mat(0x6a5a50, 0.8, 0.4), slabs.length * 6);
    let n = 0;
    for (const [x, y, z, yaw] of slabs) for (let t = 0; t < 6; t++) im.setMatrixAt(n++, m4.compose(p.set(x, y + 0.2 + t * 0.27, z), q.setFromEuler(e.set(0, yaw + (t % 2 ? 0.01 : -0.01), 0)), sc));
    im.castShadow = im.receiveShadow = true; im.name = 'steel-slabs'; g.add(im);
  }
  return g;
}

// ---------- works railway rolling stock (along local z, wheels on y = 0: stand them on the railhead) ----------

/** torpedo ladle car: the refractory-lined cigar on two bogie groups, its pouring mouth on top; about 26 m */
export function torpedoCar(seed = 1): THREE.Group {
  const k = new Kit('lib:torpedo-car'), shell = M.shell(), dark = M.black();
  k.slab(0, 0.9, 0, 3.0, 0.5, 24, dark);
  for (const z of [-9, -4, 4, 9]) { k.slab(0, 0.2, z, 2.6, 0.8, 3, dark); for (const s of [-1, 1]) k.cylX(s * 1.15, 0.45, z, 0.45, 0.16, dark, 10); }
  k.cylZ(0, 3.1, 0, 1.9, 12, shell, 16);
  const cone = new THREE.CylinderGeometry(1.9, 0.7, 5, 16); cone.rotateX(Math.PI / 2); addMesh(k, cone, shell, 0, 3.1, 8.5); const c2 = cone.clone(); c2.rotateY(Math.PI); addMesh(k, c2, shell, 0, 3.1, -8.5);
  k.cyl(0, 4.6, 0, 0.9, 0.9, M.refractory(), 12);
  if (seed % 3 === 0) k.cyl(0, 5.4, 0, 0.7, 0.1, M.hot(), 12);              // a full one, still glowing at the mouth
  return k.g;
}

/** slag pot car: a steel bowl on a short car */
export function slagPotCar(seed = 1): THREE.Group {
  const k = new Kit('lib:slag-pot-car'), dark = M.black();
  k.slab(0, 0.9, 0, 3.0, 0.5, 8, dark);
  for (const z of [-2.6, 2.6]) for (const s of [-1, 1]) k.cylX(s * 1.15, 0.45, z, 0.45, 0.16, dark, 10);
  k.cyl(0, 1.4, 0, 1.6, 2.8, M.shell(), 14, 2.6);
  if (seed % 2) k.cyl(0, 4.15, 0, 2.4, 0.08, M.hot(), 14);
  return k.g;
}

/** coil car: a flatcar with coils in cradles under sliding hoods (one hood open) */
export function coilCar(seed = 1): THREE.Group {
  const k = new Kit('lib:coil-car'), dark = M.black();
  k.slab(0, 1.0, 0, 3.0, 0.4, 16, dark);
  for (const z of [-5.6, 5.6]) { k.slab(0, 0.3, z, 2.6, 0.7, 2.4, dark); for (const dz of [-0.9, 0.9]) for (const s of [-1, 1]) k.cylX(s * 1.2, 0.45, z + dz, 0.45, 0.16, dark, 10); }
  k.slab(0, 1.4, -3.8, 3.1, 2.6, 7.4, M.red());                              // hood
  for (const z of [1.4, 4.6]) k.cylX(0, 2.4, z, 0.95, 1.35, mat(0xb9bcbe, 0.35, 0.85), 14);
  return k.g;
}

/** a short ore car (iron ore jenny): a heavy low hopper */
export function oreCar(seed = 1): THREE.Group {
  const k = new Kit('lib:ore-car'), dark = M.black();
  k.slab(0, 0.95, 0, 3.0, 0.35, 7.4, dark);
  for (const z of [-2.4, 2.4]) for (const s of [-1, 1]) k.cylX(s * 1.15, 0.45, z, 0.45, 0.16, dark, 10);
  k.slab(0, 1.3, 0, 3.0, 2.2, 7.0, M.rust());
  k.slab(0, 3.4, 0, 2.6, 0.3, 6.4, mat(0x7a3a22, 0.97));                     // the ore heaped in it
  return k.g;
}

/** a works switcher (shunting) locomotive: about 14 m, end cab, orange with safety stripes */
export function switcherLoco(seed = 1): THREE.Group {
  const k = new Kit('lib:switcher'), o = M.orange(), dark = M.black();
  k.slab(0, 1.1, 0, 3.0, 0.35, 14, dark);
  k.slab(0, 1.45, -1.6, 2.4, 2.4, 9.4, o);
  k.slab(0, 1.45, 4.9, 3.0, 3.4, 3.4, o); k.slab(0, 4.85, 4.9, 3.1, 0.3, 3.6, dark);
  k.slab(0, 3.3, 6.65, 2.4, 1.0, 0.06, M.glass());
  for (const z of [-4.5, 4.5]) { k.slab(0, 0.3, z, 2.7, 0.8, 3.4, dark); for (const dz of [-0.9, 0.9]) for (const s of [-1, 1]) k.cylX(s * 1.2, 0.5, z + dz, 0.5, 0.16, dark, 12); }
  for (const z of [-7.1, 7.1]) k.slab(0, 0.9, z, 3.0, 0.5, 0.1, M.yellow());
  k.cyl(0, 3.85, -3, 0.25, 1.2, dark, 8);
  return k.g;
}

// ---------- utilities ----------

/** a natural-draught cooling tower (hyperboloid shell on a ring of legs), `h` high, `r` base radius; a steam plume hook at the top */
export function coolingTower(h = 46, r = 19): THREE.Group {
  const k = new Kit('lib:cooling-tower'), conc = M.conc();
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10, y = 3 + t * (h - 3), waist = 0.62 + 0.38 * Math.pow(Math.abs(t - 0.72) / 0.72, 1.6); pts.push(new THREE.Vector2(r * waist * (t > 0.72 ? 0.9 : 1), y)); }
  addMesh(k, new THREE.LatheGeometry(pts, 28), conc, 0, 0, 0);
  const inner = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p.x - 0.35, p.y)), 28); inner.scale(-1, 1, 1); addMesh(k, inner, M.darkConc(), 0, 0, 0, 0, 0, 0, false);
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; k.beam([Math.cos(a) * r * 1.02, 0, Math.sin(a) * r * 1.02], [Math.cos(a + 0.2) * r, 3.2, Math.sin(a + 0.2) * r], 0.35, conc); }
  k.cyl(0, 0, 0, r * 0.98, 1.0, M.darkConc(), 24);                           // the pond
  k.g.userData.plume = [0, h, 0, r * 0.62];
  return k.g;
}

/** a waterless gas holder (BF gas): a tall polygonal steel drum with columns and a domed top */
export function gasHolder(r = 18, h = 44): THREE.Group {
  const k = new Kit('lib:gas-holder');
  k.cyl(0, 0, 0, r, h, M.cladLight(), 20); k.dome(0, h, 0, r, r * 0.18, M.roof());
  for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; k.slab(Math.cos(a) * (r + 0.3), 0, Math.sin(a) * (r + 0.3), 0.6, h + 1, 0.6, M.frame()); }
  for (let y = 11; y < h; y += 11) k.cyl(0, y, 0, r + 0.6, 0.3, M.frame(), 20);
  k.beam([r + 0.6, 0, 0], [r * 0.4, h + r * 0.15, 0], 0.15, M.yellow());     // stair
  return k.g;
}

/** a tall concrete chimney with red and white warning bands at the top; `plume` hook at the top */
export function chimney(h = 90, r = 3.6): THREE.Group {
  const k = new Kit('lib:chimney');
  k.cyl(0, 0, 0, r, h - 8, M.conc(), 16, r * 0.7);
  for (let i = 0; i < 4; i++) k.cyl(0, h - 8 + i * 2, 0, r * 0.7, 2, i % 2 ? M.white() : M.red(), 16, r * 0.7);
  k.cyl(0, h - 4, 0, r * 0.78, 0.4, M.frame(), 16);
  k.g.userData.plume = [0, h, 0, r * 0.7];
  return k.g;
}

/** an elevated water tank (works fire water): a tank on four braced legs */
export function waterTower(h = 28): THREE.Group {
  const k = new Kit('lib:water-tower'), frame = M.frame();
  for (const [x, z] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) { k.beam([x, 0, z], [x * 0.75, h, z * 0.75], 0.35, frame); k.slab(x, 0, z, 1.4, 0.5, 1.4, M.conc()); }
  for (let y = 6; y < h; y += 7) { const s = 4 - (y / h); k.beam([-s, y, -s], [s, y, s], 0.12, frame); k.beam([s, y, -s], [-s, y, s], 0.12, frame); }
  k.cyl(0, h, 0, 6, 7, M.galv(), 18); k.dome(0, h + 7, 0, 6, 1.4, M.galv());
  k.cyl(0, 0, 0, 0.5, h, M.galv(), 8);
  return k.g;
}

/** a transformer yard: gravel pad, three main transformers with radiators and bushings, the incoming line gantry, a control kiosk; fenced (posts only) */
export function transformerYard(w = 34, d = 26): THREE.Group {
  const k = new Kit('lib:transformer-yard'), frame = M.galv();
  k.slab(0, 0, 0, w, 0.15, d, mat(PAL.ballast, 1));
  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + 7 + i * 10;
    k.slab(x, 0.15, 2, 4.5, 4, 3.2, mat(0x5f6b5c, 0.6, 0.3));
    for (const s of [-1, 1]) k.slab(x + s * 3, 0.15, 2, 1.2, 3.4, 3, mat(0x5f6b5c, 0.6, 0.3));
    for (const dx of [-1.2, 0, 1.2]) k.cyl(x + dx, 4.15, 2, 0.18, 2, M.white(), 8);
  }
  for (const x of [-w / 2 + 3, w / 2 - 3]) k.slab(x, 0, -d / 2 + 3, 0.5, 14, 0.5, frame);
  k.slab(0, 13.5, -d / 2 + 3, w - 5, 0.5, 0.5, frame);
  k.slab(w / 2 - 5, 0, d / 2 - 4, 6, 3, 4, M.cladLight());
  for (let x = -w / 2; x <= w / 2; x += 3) for (const s of [-1, 1]) k.slab(x, 0, s * d / 2, 0.1, 2.4, 0.1, frame);
  for (let z = -d / 2; z <= d / 2; z += 3) for (const s of [-1, 1]) k.slab(s * w / 2, 0, z, 0.1, 2.4, 0.1, frame);
  for (const s of [-1, 1]) { k.slab(0, 2.3, s * d / 2, w, 0.08, 0.08, frame); k.slab(s * w / 2, 2.3, 0, 0.08, 0.08, d, frame); }
  return k.g;
}

/** horizontal fuel / oxygen tanks on saddles in a bund: `n` tanks along local x */
export function fuelTanks(n = 3, len = 16, r = 1.8): THREE.Group {
  const k = new Kit('lib:fuel-tanks'), w = n * (r * 2 + 2.4) + 3;
  for (let i = 0; i < n; i++) { const z = -w / 2 + 3 + r + i * (r * 2 + 2.4); k.cylX(0, r + 0.9, z, r, len, M.white(), 14); for (const x of [-len / 3, len / 3]) k.slab(x, 0, z, 1, 1.2, r * 1.6, M.conc()); }
  for (const s of [-1, 1]) { k.slab(0, 0, s * w / 2, len + 4, 0.9, 0.4, M.conc()); k.slab(s * (len / 2 + 2), 0, 0, 0.4, 0.9, w, M.conc()); }
  return k.g;
}

// ---------- the gate side ----------

/** security gatehouse: a booth between an in and an out lane under a canopy, barrier arms, bollards (lanes along local z) */
export function gatehouse(): THREE.Group {
  const k = new Kit('lib:gatehouse');
  k.slab(0, 0, 0, 3.4, 3, 5, M.white()); k.slab(0, 1.2, 0, 3.5, 1.2, 4.2, M.glass()); k.slab(0, 3, 0, 4, 0.3, 5.6, M.frame());
  k.slab(0, 5.4, 0, 16, 0.5, 10, M.galv());
  for (const x of [-7.5, 7.5]) for (const z of [-4.5, 4.5]) k.cyl(x, 0, z, 0.22, 5.4, M.frame(), 8);
  for (const s of [-1, 1]) { k.slab(s * 2.2, 0, s * 3.2, 0.4, 1.1, 0.4, M.frame()); k.slab(s * 4.8, 1.0, s * 3.2, 5.2, 0.12, 0.12, s > 0 ? M.red() : M.white()); }
  for (const s of [-1, 1]) for (const z of [-2.5, 2.5]) k.cyl(s * 1.9, 0, z, 0.15, 1, M.yellow(), 8);
  return k.g;
}

/** a truck weighbridge: a steel deck flush in a concrete pit with kerbs, and the weigh office beside it (deck along local z) */
export function weighbridge(): THREE.Group {
  const k = new Kit('lib:weighbridge');
  k.slab(0, 0, 0, 3.6, 0.12, 20, M.galv()); for (const s of [-1, 1]) k.slab(s * 2.05, 0, 0, 0.3, 0.25, 20, M.yellow());
  k.slab(6, 0, 0, 4, 3, 5, M.white()); k.slab(6, 1.3, 0, 4.1, 1.0, 3.6, M.glass()); k.slab(6, 3, 0, 4.6, 0.25, 5.6, M.frame());
  return k.g;
}

/** works offices: `storeys` floors of ribbon windows, a flat roof with plant, an entrance canopy and three flagpoles on the front (+z) */
export function worksOffice(w = 44, d = 16, storeys = 3): THREE.Group {
  const k = new Kit('lib:works-office'), h = storeys * 3.6;
  k.slab(0, 0, 0, w, h, d, mat(0xd8d6cf, 0.8));
  for (let i = 0; i < storeys; i++) for (const s of [-1, 1]) k.slab(0, 1.1 + i * 3.6, s * (d / 2 + 0.03), w - 2, 1.6, 0.1, M.glass());
  k.slab(0, h, 0, w + 0.4, 0.6, d + 0.4, M.darkConc());
  k.slab(-w / 4, h + 0.6, 0, 6, 2, 4, M.galv());
  k.slab(0, 0, d / 2 + 2, 8, 0.25, 4, M.frame()); k.slab(0, 3.2, d / 2 + 2, 9, 0.3, 4.4, M.frame());
  for (const x of [-3, 0, 3]) k.cyl(x, 0, d / 2 + 6, 0.08, 10, M.galv(), 6);
  k.slab(0, 0, d / 2 + 0.05, 2.2, 2.4, 0.1, M.glass());                        // the door (2.4 m)
  return k.g;
}

/** works canteen: single storey, big windows, a roof plant and a smoking shelter */
export function canteen(w = 26, d = 14): THREE.Group {
  const k = new Kit('lib:canteen');
  k.slab(0, 0, 0, w, 4.2, d, mat(0xc9b9a0, 0.85));
  k.slab(0, 0.9, d / 2 + 0.03, w - 3, 2.4, 0.1, M.glass());
  k.slab(0, 4.2, 0, w + 0.6, 0.4, d + 0.6, M.darkConc());
  k.slab(w / 4, 4.6, 0, 4, 1.6, 3, M.galv());
  k.slab(-w / 2 - 3, 2.6, d / 2 - 2, 4, 0.15, 3, M.galv()); for (const [x, z] of [[-w / 2 - 4.8, d / 2 - 3.3], [-w / 2 - 1.2, d / 2 - 3.3]]) k.cyl(x, 0, z, 0.06, 2.6, M.frame(), 6);
  k.slab(-w / 4, 0, d / 2 + 0.05, 1.8, 2.3, 0.1, M.frame());                  // the door
  return k.g;
}

// ---------- yard vehicles and clutter ----------

/** a forklift (heavy, coil ram) */
export function forklift(seed = 1): THREE.Group {
  const k = new Kit('lib:forklift'), y = M.yellow(), dark = M.black();
  k.slab(0, 0.4, 0, 2.0, 1.4, 3.6, y); k.slab(0, 1.8, -0.4, 1.8, 0.12, 2.0, dark);
  for (const [x, z] of [[-0.9, 1.3], [0.9, 1.3], [-0.9, 1.0], [0.9, 1.0]]) k.slab(x, 1.8, z - 1.2, 0.1, 0.1, 0.1, dark);
  for (const x of [-0.8, 0.8]) k.slab(x, 0, 1.9, 0.14, 3.4, 0.2, dark);
  k.slab(0, 0.3, 2.3, 0.2, 0.2, 1.6, M.galv());                               // coil ram
  for (const z of [-1.2, 1.2]) for (const s of [-1, 1]) k.cylX(s * 0.95, 0.45, z, 0.45, 0.35, dark, 10);
  for (const [x, z] of [[-0.85, -1.3], [0.85, -1.3], [-0.85, 0.5], [0.85, 0.5]]) k.slab(x, 1.8, z, 0.08, 0.5, 0.08, dark);
  return k.g;
}

/** a semi-trailer truck along local z (cab at +z), loaded with coils or slabs, or empty */
export function semiTruck(seed = 1, load: 'coils' | 'slabs' | 'none' = 'coils'): THREE.Group {
  const r = seeded(seed), k = new Kit('lib:semi-truck'), dark = M.black();
  const cab = [0xa8322b, 0x2f5f8f, 0xf1f1ee, 0x2e5b3c, 0xd9a52a][Math.floor(r() * 5)];
  k.slab(0, 0.9, 7.2, 2.5, 2.9, 2.4, mat(cab, 0.45, 0.3)); k.slab(0, 2.2, 8.45, 2.2, 1.0, 0.06, M.glass());
  k.slab(0, 0.7, 5.4, 1.2, 0.4, 2.2, dark);
  k.slab(0, 1.1, -2, 2.5, 0.35, 13, mat(0x5c6066, 0.6, 0.4));
  for (const z of [7.6, 5, 4]) for (const s of [-1, 1]) k.cylX(s * 1.1, 0.5, z, 0.5, 0.35, dark, 10);
  for (const z of [-6.5, -7.7]) for (const s of [-1, 1]) k.cylX(s * 1.1, 0.5, z, 0.5, 0.35, dark, 10);
  if (load === 'coils') for (const z of [-5, -1.5, 2]) k.cylX(0, 2.4, z, 0.95, 1.35, mat(0xb9bcbe, 0.35, 0.85), 14);
  else if (load === 'slabs') for (let t = 0; t < 3; t++) k.slab(0, 1.45 + t * 0.27, -2, 1.6, 0.25, 9.5, mat(0x6a5a50, 0.8, 0.4));
  return k.g;
}

/** a parked car body as one geometry (along local z), for instancing */
export function carGeometry(): THREE.BufferGeometry {
  const a = new THREE.BoxGeometry(1.8, 0.75, 4.4); a.translate(0, 0.62, 0);
  const b = new THREE.BoxGeometry(1.6, 0.6, 2.3); b.translate(0, 1.27, -0.2);
  const pos: number[] = [], idx: number[] = [], nrm: number[] = [], uv: number[] = [];
  for (const g of [a, b]) {
    const o = pos.length / 3;
    pos.push(...(g.getAttribute('position').array as Float32Array)); nrm.push(...(g.getAttribute('normal').array as Float32Array)); uv.push(...(g.getAttribute('uv').array as Float32Array));
    const ix = g.getIndex()!.array; for (let q = 0; q < ix.length; q++) idx.push(ix[q] + o);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

/** a hazard sign on a post: yellow board with a black band (facing +z) */
export function hazardSign(): THREE.Group {
  const k = new Kit('lib:hazard-sign');
  k.cyl(0, 0, 0, 0.05, 2.2, M.galv(), 6); k.slab(0, 1.6, 0.06, 0.9, 0.9, 0.04, M.yellow()); k.slab(0, 1.92, 0.09, 0.7, 0.12, 0.02, M.black()); k.slab(0, 1.6, 0.09, 0.12, 0.45, 0.02, M.black());
  return k.g;
}

// ---------- race furniture for an industrial street circuit ----------

/** a temporary scaffold grandstand: `rows` stepped rows `len` long (along local x), the front (+z) to the track, a canopy on scaffold posts, a crowd
 *  (instanced blocks) on most seats */
export function grandstand(seed = 1, len = 60, rows = 10): THREE.Group {
  const r = seeded(seed), k = new Kit('lib:grandstand'), frame = M.galv(), step = 0.85, rise = 0.45, depth = rows * step;
  for (let i = 0; i < rows; i++) { const z = depth / 2 - i * step - step / 2; k.slab(0, 1.2 + i * rise, z, len, 0.12, step, mat(0x37414a, 0.7, 0.3)); k.slab(0, 1.2 + i * rise + 0.12, z - step * 0.25, len, 0.4, 0.06, M.blue()); }
  for (let x = -len / 2; x <= len / 2 + 0.01; x += 5) for (let i = 0; i <= rows; i += 2) { const z = depth / 2 - i * step; k.slab(x, 0, z, 0.1, 1.2 + i * rise, 0.1, frame); }
  const top = 1.2 + rows * rise;
  for (let x = -len / 2; x <= len / 2 + 0.01; x += 10) k.slab(x, 0, -depth / 2, 0.15, top + 4, 0.15, frame);
  k.slab(0, top + 4, -depth / 2 + depth * 0.45, len + 1, 0.25, depth * 0.95, mat(0xf1f1ee, 0.7, 0.1));
  for (const s of [-1, 1]) k.slab(s * len / 2, 0, 0, 0.1, top, depth, mat(0x2a3b5a, 0.7, 0.1));   // end sheeting
  k.slab(0, 0, depth / 2 + 0.3, len, 1.1, 0.06, M.galv());                     // front rail
  // the crowd: small coloured blocks on ~80 % of the seats, one instanced draw
  const pals = [0xb73a2e, 0x2a5d8f, 0xe8c12c, 0xf1f1ee, 0x2e5b3c, 0x222222, 0xd8641e];
  const cells: number[][] = [];
  for (let i = 0; i < rows; i++) for (let x = -len / 2 + 0.4; x < len / 2 - 0.3; x += 0.6) if (r() < 0.8) cells.push([x, 1.2 + i * rise + 0.12, depth / 2 - i * step - step * 0.55, pals[Math.floor(r() * pals.length)]]);
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.75, 0.32), mat(0xffffff, 0.8), cells.length), m4 = new THREE.Matrix4(), c = new THREE.Color();
  cells.forEach(([x, y, z, col], i) => { im.setMatrixAt(i, m4.makeTranslation(x, y + 0.38, z)); im.setColorAt(i, c.setHex(col)); });
  im.name = 'grandstand-crowd'; k.g.add(im);
  return k.g;
}

/** a marshal post: an orange-and-white cabin on a low platform with a flag stand and a post number board; front (+z) to the track */
export function marshalPost(): THREE.Group {
  const k = new Kit('lib:marshal-post');
  k.slab(0, 0, 0, 3.2, 0.4, 2.6, M.conc());
  k.slab(0, 0.4, -0.3, 2.6, 2.2, 1.8, M.orange()); k.slab(0, 2.6, -0.3, 3.0, 0.15, 2.4, M.white());
  k.slab(0, 1.3, 0.62, 2.0, 0.8, 0.05, M.glass());
  k.cyl(1.4, 0.4, 0.9, 0.05, 2.6, M.galv(), 6); k.slab(1.75, 2.5, 0.9, 0.7, 0.45, 0.02, M.yellow());
  k.slab(-1.4, 2.75, 0.5, 0.8, 0.55, 0.06, M.white());
  return k.g;
}
