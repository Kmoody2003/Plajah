/**
 * garments.ts — clothes built from the body itself. A garment is a fitted layer cut out of the body surface by rules
 * (trunk height, sleeve length, leg length, neckline, open front), pushed out along the normals by its thickness. It
 * keeps the body's skin weights and body-shape blend shapes, so it fits every body, follows every slider and moves
 * with every pose. Skirts and collars are extra geometry on top.
 */
import { neckEdge, neckRing, sewBand, sewCollar, type Collar } from './edgeCollar';
import { followAlong, letOut, openEdges, scraps, smoothAlong, spanAcross, weld } from './edgeTrim';
import * as THREE from 'three';
import { REGION, type BodyMap } from './bodyMap';
import { fabricMaterial, type FabricSpec } from './fabrics';
import { smoothFieldsWasm } from '../../mesh/meshWasm';

export type Slot = 'full' | 'top' | 'outer' | 'bottom' | 'feet' | 'hands';

export interface CutRule {
  /** trunk band covered, as torsoH (0 crotch … 1 neck base); omit = trunk not covered */
  torso?: [number, number];
  /** sleeves to this far along the arm (0 shoulder … 1 wrist); omit / 0 = sleeveless */
  arms?: number;
  /** legs covered from…to along the leg (0 hip … 1 ankle) */
  legs?: [number, number];
  feet?: boolean;
  /** up the shin from the ankle, for boots (legT from this to 1 is covered) */
  shaft?: number;
  hands?: boolean;
  neck?: boolean;
  /** neckline: 'crew' (default), 'v' or 'scoop', depth in torsoH */
  neckline?: { kind: 'crew' | 'v' | 'scoop' | 'mock'; depth?: number };
  /** an open front (jackets, open shirts): half-width of the opening at the chest, metres */
  open?: number;
  /** front-opening silhouette: 'straight' (default open jacket/shirt) or 'blazerV' (single-button V-lapel) */
  openStyle?: 'straight' | 'blazerV';
}

export interface GarmentTemplate {
  id: string;
  slot: Slot;
  cut: CutRule;
  /** how far the layer stands off the skin, metres */
  offset: number;
  /** a boot whose shaft goes under the trouser leg: thin there, or it stands out through it */
  shaftUnder?: boolean;
  /** extra geometry */
  skirt?: { length: number; flare: number; /** torsoH of the band it hangs from (default the cut's top) */ at?: number; /** down to the ankle bone (length ignored) */ toAnkle?: boolean; /** how far above the ankle the hem stops (m, default 0.015) */ hem?: number; /** ease around the legs (m, default 0.012) */ ease?: number };
  /** kimono sleeves (tamoto): the underside of the sleeve hangs this far below the arm, metres, a bag from shoulder to cuff */
  /** torsoH band an obi or belt ties flat: the drape and hang are undone there, easing back over 0.06 either side */
  cinch?: [number, number];
  tamoto?: { depth: number };
  collar?: 'shirt' | 'polo' | 'hood' | 'turtle' | 'blazer' | 'eri';
  /** the eri's width, metres (kimono collar band; default 0.04) */
  eriWidth?: number;
  /** shoes: a flat sole of this thickness, and its colour */
  sole?: number;
  soleColor?: string;
}

export interface GarmentItem {
  id: string;
  name: string;
  template: string;
  fabric: FabricSpec;
  /** where it came from (reference sheet) */
  source?: string;
  tags?: string[];
}

export const TEMPLATES: Record<string, GarmentTemplate> = {
  // tops
  tee: { id: 'tee', slot: 'top', offset: 0.005, cut: { torso: [0.3, 1.0], arms: 0.42 } },
  vtee: { id: 'vtee', slot: 'top', offset: 0.005, cut: { torso: [0.3, 1.0], arms: 0.42, neckline: { kind: 'v', depth: 0.16 } } },
  polo: { id: 'polo', slot: 'top', offset: 0.006, cut: { torso: [0.3, 1.0], arms: 0.4 }, collar: 'polo' },
  longsleeve: { id: 'longsleeve', slot: 'top', offset: 0.006, cut: { torso: [0.3, 1.0], arms: 0.97 } },
  henley: { id: 'henley', slot: 'top', offset: 0.006, cut: { torso: [0.3, 1.0], arms: 0.97, neckline: { kind: 'v', depth: 0.07 } } },
  shirt: { id: 'shirt', slot: 'top', offset: 0.007, cut: { torso: [0.26, 1.0], arms: 0.97 }, collar: 'shirt' },
  shirtRolled: { id: 'shirtRolled', slot: 'top', offset: 0.007, cut: { torso: [0.26, 1.0], arms: 0.68 }, collar: 'shirt' },
  shirtOpen: { id: 'shirtOpen', slot: 'outer', offset: 0.011, cut: { torso: [0.24, 1.0], arms: 0.7, open: 0.07 }, collar: 'shirt' },
  blouse: { id: 'blouse', slot: 'top', offset: 0.007, cut: { torso: [0.32, 1.0], arms: 0.55, neckline: { kind: 'v', depth: 0.1 } } },
  sweater: { id: 'sweater', slot: 'top', offset: 0.009, cut: { torso: [0.3, 1.0], arms: 0.97 } },
  turtleneck: { id: 'turtleneck', slot: 'top', offset: 0.008, cut: { torso: [0.32, 1.0], arms: 0.97, neck: true }, collar: 'turtle' },
  tank: { id: 'tank', slot: 'top', offset: 0.005, cut: { torso: [0.3, 1.0], neckline: { kind: 'scoop', depth: 0.12 } } },
  sportsBra: { id: 'sportsBra', slot: 'top', offset: 0.004, cut: { torso: [0.6, 1.0], neckline: { kind: 'scoop', depth: 0.1 } } },
  jersey: { id: 'jersey', slot: 'top', offset: 0.008, cut: { torso: [0.24, 1.0], arms: 0.4, neckline: { kind: 'v', depth: 0.1 } } },
  hoodie: { id: 'hoodie', slot: 'top', offset: 0.012, cut: { torso: [0.22, 1.0], arms: 0.98 }, collar: 'hood' },
  croppedHoodie: { id: 'croppedHoodie', slot: 'top', offset: 0.012, cut: { torso: [0.5, 1.0], arms: 0.98 }, collar: 'hood' },
  // outerwear
  jacket: { id: 'jacket', slot: 'outer', offset: 0.016, cut: { torso: [0.3, 1.0], arms: 0.99, open: 0.05 }, collar: 'shirt' },
  zipJacket: { id: 'zipJacket', slot: 'outer', offset: 0.015, cut: { torso: [0.28, 1.0], arms: 0.99 }, collar: 'turtle' },
  blazer: { id: 'blazer', slot: 'outer', offset: 0.0145, cut: { torso: [0.2, 1.0], arms: 0.99, open: 0.068, openStyle: 'blazerV' }, collar: 'blazer' },
  coat: { id: 'coat', slot: 'outer', offset: 0.018, cut: { torso: [-0.2, 1.0], arms: 0.99, legs: [0, 0.38], open: 0.05 }, collar: 'shirt' },
  vest: { id: 'vest', slot: 'outer', offset: 0.016, cut: { torso: [0.28, 0.98], open: 0.04 } },
  apron: { id: 'apron', slot: 'outer', offset: 0.02, cut: { torso: [-0.1, 0.9], legs: [0, 0.45] } },
  // bottoms
  jeans: { id: 'jeans', slot: 'bottom', offset: 0.006, cut: { torso: [-1, 0.4], legs: [0, 1.05] } },
  trousers: { id: 'trousers', slot: 'bottom', offset: 0.0065, cut: { torso: [-1, 0.42], legs: [0, 1.06] } },
  cargo: { id: 'cargo', slot: 'bottom', offset: 0.011, cut: { torso: [-1, 0.4], legs: [0, 1.05] } },
  joggers: { id: 'joggers', slot: 'bottom', offset: 0.009, cut: { torso: [-1, 0.42], legs: [0, 0.97] } },
  // Era Clash: wide pleated hakama, full from the seat down, gathered under the suneate just below the knee (lower, the two legs' ease met between the shins) (Haru, Flow cd4a0112)
  hakama: { id: 'hakama', slot: 'bottom', offset: 0.012, cut: { torso: [-1, 0.42], legs: [0, 0.66] } },
  leggings: { id: 'leggings', slot: 'bottom', offset: 0.003, cut: { torso: [-1, 0.44], legs: [0, 0.99] } },
  shorts: { id: 'shorts', slot: 'bottom', offset: 0.008, cut: { torso: [-1, 0.4], legs: [0, 0.42] } },
  denimShorts: { id: 'denimShorts', slot: 'bottom', offset: 0.006, cut: { torso: [-1, 0.38], legs: [0, 0.22] } },
  skirtMini: { id: 'skirtMini', slot: 'bottom', offset: 0.007, cut: { torso: [-1, 0.42], legs: [0, 0.12] }, skirt: { length: 0.36, flare: 0.07 } },
  skirtMidi: { id: 'skirtMidi', slot: 'bottom', offset: 0.007, cut: { torso: [-1, 0.42], legs: [0, 0.12] }, skirt: { length: 0.7, flare: 0.16 } },
  // one-piece
  raceSuit: { id: 'raceSuit', slot: 'full', offset: 0.008, cut: { torso: [-1, 1.0], arms: 0.98, legs: [0, 0.99], neck: true }, collar: 'turtle' },
  coverall: { id: 'coverall', slot: 'full', offset: 0.011, cut: { torso: [-1, 1.0], arms: 0.97, legs: [0, 1.0] }, collar: 'shirt' },
  // Sengoku Japan (Era Clash): the white under-kimono whose collar shows in the kosode's V, and the ankle-length kosode
  // with its hanging tamoto sleeves; the obi is an accessory (accessories.ts 'obi'), tabi + zori one feet garment
  juban: { id: 'juban', slot: 'top', offset: 0.004, cut: { torso: [0.42, 1.0], arms: 0.9, neckline: { kind: 'v', depth: 0.3 } }, collar: 'eri', eriWidth: 0.02,
    // cinched with the kosode over it: draped alone it stood out past the cinched kosode above the obi and showed white
    cinch: [0.44, 0.66] },
  kosode: { id: 'kosode', slot: 'outer', offset: 0.011, cut: { torso: [0.38, 1.0], arms: 0.93, neckline: { kind: 'v', depth: 0.36 } },
    skirt: { length: 0.8, flare: 0, at: 0.75, toAnkle: true, hem: 0.045, ease: 0.004 }, cinch: [0.44, 0.66], tamoto: { depth: 0.17 }, collar: 'eri', eriWidth: 0.042 },
  // feet / hands
  sneaker: { id: 'sneaker', slot: 'feet', offset: 0.009, cut: { feet: true }, sole: 0.022, soleColor: '#f1f0ec' },
  hightop: { id: 'hightop', slot: 'feet', offset: 0.009, cut: { feet: true, shaft: 0.9 }, sole: 0.022, soleColor: '#f1f0ec' },
  boot: { id: 'boot', slot: 'feet', offset: 0.011, cut: { feet: true, shaft: 0.82 }, sole: 0.028, soleColor: '#1c1a18' },
  tallBoot: { id: 'tallBoot', slot: 'feet', offset: 0.011, cut: { feet: true, shaft: 0.6 }, sole: 0.03, soleColor: '#1c1a18' },
  loafer: { id: 'loafer', slot: 'feet', offset: 0.007, cut: { feet: true }, sole: 0.014, soleColor: '#2a1c14' },
  heel: { id: 'heel', slot: 'feet', offset: 0.006, cut: { feet: true }, sole: 0.012, soleColor: '#141414' },
  sandal: { id: 'sandal', slot: 'feet', offset: 0.004, cut: { feet: true }, sole: 0.02, soleColor: '#5a4632' },
  tabi: { id: 'tabi', slot: 'feet', offset: 0.0045, cut: { feet: true, shaft: 0.9 }, sole: 0.014, soleColor: '#c4ad80' },
  raceBoot: { id: 'raceBoot', slot: 'feet', offset: 0.009, shaftUnder: true, cut: { feet: true, shaft: 0.86 }, sole: 0.012, soleColor: '#1a1a1a' },
  gloves: { id: 'gloves', slot: 'hands', offset: 0.004, cut: { hands: true } },
};

/** Which body vertices does a cut rule cover? */
export function coverMask(map: BodyMap, cut: CutRule): Uint8Array {
  const m = new Uint8Array(map.count);
  const { region: R, torsoH: H, armT: A, legT: L, pos } = map;
  const chestZ = map.joints.upperChest?.z ?? 0;
  for (let i = 0; i < map.count; i++) {
    const r = R[i];
    let on = false;
    if ((r === REGION.torso || r === REGION.pelvis) && cut.torso) on = H[i] >= cut.torso[0] && H[i] <= cut.torso[1];
    else if (r === REGION.neck) on = !!cut.neck && H[i] <= 1.12;
    else if (r === REGION.upperArm || r === REGION.forearm) {
      on = (!!cut.arms && A[i] <= cut.arms) || (!!cut.hands && r === REGION.forearm && A[i] >= 0.9);      // a glove has a cuff, under the sleeve's end
      if (!on && cut.torso && r === REGION.upperArm && A[i] < 0.08) on = H[i] >= cut.torso[0] && H[i] <= cut.torso[1];   // the shoulder cap
    } else if (r === REGION.hand) on = !!cut.hands || (!!cut.arms && cut.arms >= 0.99 && A[i] <= 1.03);
    else if (r === REGION.thigh || r === REGION.shin) {
      on = !!cut.legs && L[i] >= cut.legs[0] && L[i] <= cut.legs[1];
      if (!on && cut.shaft !== undefined) on = L[i] >= cut.shaft;
      if (!on && r === REGION.thigh && cut.torso && cut.torso[0] < 0 && L[i] < 0.06) on = true;      // the seat
    } else if (r === REGION.foot) on = !!cut.feet;
    else if (r === REGION.nails) on = (!!cut.hands && A[i] > 0.9) || (!!cut.feet && L[i] > 0.9);
    if (!on) continue;
    const x = pos[i * 3], y = H[i], front = pos[i * 3 + 2] - chestZ > 0;
    if (cut.neckline && cut.neckline.kind !== 'crew' && cut.neckline.kind !== 'mock' && front && (r === REGION.torso || r === REGION.neck)) {
      const d = cut.neckline.depth ?? 0.12;
      const w = cut.neckline.kind === 'v' ? Math.max(0, 1 - Math.abs(x) / 0.075) : Math.max(0, 1 - (x / 0.1) ** 2);
      if (y > 1 - d * w) on = false;
    }
    if (cut.open && front && r === REGION.torso) {
      let halfW: number;
      if (cut.openStyle === 'blazerV') {
        // Tailored single-button blazer V-lapel: meets neatly at waist button (y ≈ 0.44),
        // opens in a sharp V across chest/collarbone, and cuts away subtly toward lower hem.
        const waistY = 0.44;
        if (y >= waistY) {
          const u = Math.min(1, (y - waistY) / (1 - waistY));
          halfW = 0.007 + cut.open * 1.18 * Math.pow(u, 0.88);
        } else {
          const u = Math.min(1, (waistY - y) / Math.max(0.05, waistY - (cut.torso?.[0] ?? 0.2)));
          halfW = 0.007 + 0.024 * Math.pow(u, 1.15);
        }
      } else {
        halfW = cut.open * (0.6 + 0.6 * Math.min(1, Math.max(0, y)));
      }
      if (Math.abs(x) < halfW) on = false;
    }
    m[i] = on ? 1 : 0;
  }
  return m;
}

/** Cut the covered triangles out of the body into a new skinned layer, offset along the normals. */
/** `staticShape`: the body's shape won't change after dressing (a cast avatar whose shape is baked), so the garment
 *  carries one blend shape, `body_static`, the body shapes in use now summed at their weights (weight 1). */
export function buildGarment(map: BodyMap, t: GarmentTemplate, fabric: FabricSpec, staticShape = false): THREE.SkinnedMesh {
  const s = garmentSteps(map, t, fabric, staticShape); let r = s.next(); while (!r.done) r = s.next(); return r.value;
}
/** the same garment a few milliseconds at a time (in one go a jacket held a running game for 0.8 s) */
export function* garmentSteps(map: BodyMap, t: GarmentTemplate, fabric: FabricSpec, staticShape = false): Generator<void, THREE.SkinnedMesh> {
  const body = map.body, g = body.geometry;
  const mask = coverMask(map, t.cut);
  const idx = map.index;
  const remap = new Int32Array(map.count).fill(-1);
  const keep: number[] = [];
  const tris: number[] = [];
  const tailored = t.slot !== 'feet' && t.slot !== 'hands';
  if (tailored) {                                          // a triangle or two cut off from the rest is no cloth: leave the skin there
    const cut: number[] = []; for (let k = 0; k < idx.length; k += 3) if (mask[idx[k]] && mask[idx[k + 1]] && mask[idx[k + 2]]) cut.push(idx[k], idx[k + 1], idx[k + 2]);
    const bit = scraps(cut, weld(map.pos, map.count)); for (let k = 0; k < bit.length; k++) if (bit[k]) mask[cut[k * 3]] = mask[cut[k * 3 + 1]] = mask[cut[k * 3 + 2]] = 0;
  }
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k], b = idx[k + 1], c = idx[k + 2];
    if (!(mask[a] && mask[b] && mask[c])) continue;
    for (const v of [a, b, c]) if (remap[v] < 0) { remap[v] = keep.length; keep.push(v); }
    tris.push(remap[a], remap[b], remap[c]);
  }
  const n = keep.length;
  const geo = new THREE.BufferGeometry();
  const P = g.getAttribute('position') as THREE.BufferAttribute, N = g.getAttribute('normal') as THREE.BufferAttribute;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  // the sole: the lowest part of the foot
  let footMin = Infinity;
  if (t.sole) for (const v of keep) if (map.region[v] === REGION.foot) footMin = Math.min(footMin, P.getY(v));
  for (let j = 0; j < n; j++) {
    const v = keep[j];
    let off = t.offset;
    // looser at the hem and the cuffs, snug at the shoulders and waist band
    if (t.collar === 'blazer') {
      // Tailored blazer follows the body's sculpted waist smoothly while staying strictly clear of inner shells
      off *= 1 + 0.22 * Math.max(0, 0.38 - map.torsoH[v]);
    } else if (t.slot === 'outer' || t.slot === 'top') {
      off *= 1 + 0.4 * Math.max(0, 0.6 - map.torsoH[v]);
    }
    let padY = 0;
    // Structured tailored blazer shoulder pad lift (crisp vertical shoulder line WITHOUT laterally bloating deltoid width!)
    if (t.collar === 'blazer' && (map.region[v] === REGION.torso || (map.region[v] === REGION.upperArm && map.armT[v] < 0.14))) {
      const shBand = Math.max(0, Math.min(1, (map.torsoH[v] - 0.85) / 0.13));
      const upDot = Math.max(0, N.getY(v) - 0.40) / 0.60;
      const shFactor = shBand * upDot;
      if (shFactor > 0.01) {
        padY = 0.0042 * shFactor;
      }
    }
    pos[j * 3] = P.getX(v) + N.getX(v) * off;
    pos[j * 3 + 1] = P.getY(v) + N.getY(v) * off + padY;
    pos[j * 3 + 2] = P.getZ(v) + N.getZ(v) * off;
    if (t.sole && map.region[v] === REGION.foot && P.getY(v) < footMin + 0.025) {
      pos[j * 3 + 1] = Math.min(pos[j * 3 + 1], footMin - t.sole * 0.35);
      pos[j * 3] += Math.sign(P.getX(v) - (map.joints[P.getX(v) >= 0 ? 'leftFoot' : 'rightFoot']?.x ?? 0)) * 0.004;
    }
    nor[j * 3] = N.getX(v); nor[j * 3 + 1] = N.getY(v); nor[j * 3 + 2] = N.getZ(v);
  }
  // open edges, points matched by where they lie on the body (seams shut)
  const same = tailored ? weld(Float32Array.from({ length: n * 3 }, (_, i) => map.pos[keep[(i / 3) | 0] * 3 + i % 3]), n) : null, edges = same && openEdges(tris, same);
  if (same && edges) smoothAlong(pos, edges, same);
  // Cloth is one sheet across a texture seam. Its doubled points smoothed on their own drew apart (a presenter's jacket split 29 mm down the back):
  // everything that smooths works on the first of each pair, and the others are put where it went
  const sheet = same ? tris.map((j) => same[j]) : tris, shut = (f: Float32Array): void => { if (same) for (let j = 0; j < n; j++) { const s = same[j]; if (s !== j) { f[j * 3] = f[s * 3]; f[j * 3 + 1] = f[s * 3 + 1]; f[j * 3 + 2] = f[s * 3 + 2]; } } };
  if (t.slot === 'feet') smoothShoe(pos, tris, n, keep, map);
  else if (t.slot !== 'hands') {                                          // (a glove is skin-tight: draped as loose cloth its thumb shrank 6 mm into the hand)
    const flat = t.cinch ? pos.slice() : null;
    yield* drape(pos, sheet, n, keep, map, P, N, t); yield; hang(pos, sheet, n, keep, map, P, t); shut(pos); yield;
    if (flat && t.cinch) {
      const [lo, hi] = t.cinch;
      for (let j = 0; j < n; j++) {
        const v = keep[j], rg = map.region[v];
        if (rg !== REGION.torso && rg !== REGION.pelvis) continue;
        const h = map.torsoH[v], d = h < lo ? lo - h : h > hi ? h - hi : 0;
        const w = d >= 0.06 ? 0 : 1 - (d / 0.06) * (d / 0.06) * (3 - 2 * d / 0.06);
        if (w <= 0) continue;
        for (let k = 0; k < 3; k++) pos[j * 3 + k] += (flat[j * 3 + k] - pos[j * 3 + k]) * w;
      }
    }
    if (t.tamoto) tamoto(pos, n, keep, map, P, t.tamoto.depth);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (t.sole) {
    // the sole: the bottom band takes the sole colour. The material is white and the vertex colours carry the colour
    // (with a pattern texture the upper stays white so the texture shows).
    const col = new Float32Array(n * 3), sc = new THREE.Color(t.soleColor ?? '#1c1a18');
    const upper = fabric.pattern && fabric.pattern !== 'plain' ? new THREE.Color(1, 1, 1) : new THREE.Color(fabric.color);
    for (let j = 0; j < n; j++) {
      const c = pos[j * 3 + 1] < footMin + t.sole * 0.75 ? sc : upper;
      col[j * 3] = c.r; col[j * 3 + 1] = c.g; col[j * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  for (const name of ['uv', 'skinIndex', 'skinWeight'] as const) {
    const src = g.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!src) continue;
    const Arr = (src.array as any).constructor;
    const out = new Arr(n * src.itemSize);
    for (let j = 0; j < n; j++) for (let c = 0; c < src.itemSize; c++) out[j * src.itemSize + c] = src.array[keep[j] * src.itemSize + c];
    geo.setAttribute(name, new THREE.BufferAttribute(out, src.itemSize, src.normalized));
  }
  if (same && edges) { const si = geo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined, sw = geo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined; if (si && sw && si.itemSize === 4) followAlong(si, sw, edges, same); }
  // body-shape blend shapes only (the face's are not needed on clothes)
  const dict = body.morphTargetDictionary ?? {};
  const names = Object.keys(dict).filter((k) => (k.startsWith('body_') || k.startsWith('sculpt_'))
    && (!staticShape || Math.abs(body.morphTargetInfluences?.[dict[k]] ?? 0) > 1e-5));
  // the shapes' small detail (bust points, navel) is smoothed on the trunk only: arms and legs are thin enough that
  // averaging opposite sides would shrink them, and they carry no such detail
  // Keep vertices adjacent to a torso↔limb seam (armholes & hip/thigh seams) unsmoothed so
  // blendshapes match seamlessly across armhole triangles without tearing or pinching the shoulders!
  const seamPin = new Uint8Array(n);
  for (let k = 0; k < sheet.length; k += 3) {
    const a = sheet[k], b = sheet[k + 1], c = sheet[k + 2];
    const pa = partOf(map, keep[a]), pb = partOf(map, keep[b]), pc = partOf(map, keep[c]);
    if (pa !== pb || pb !== pc || pa !== pc) { seamPin[a] = seamPin[b] = seamPin[c] = 1; }
  }
  yield;
  const partNb = partNeighbours(map, sheet, n, keep);
  // Expand seam pin 1 ring inward on torso so the transition from trunk smoothing to arms/legs is smooth
  const seamRing = Uint8Array.from(seamPin);
  for (let j = 0; j < n; j++) {
    if (!seamPin[j]) continue;
    for (const q of partNb[j]) seamRing[q] = 1;
  }
  const torso = t.slot !== 'feet' && t.slot !== 'hands'
    ? packNeighbours(partNb.map((list, j) => (partOf(map, keep[j]) === 0 && !seamRing[j] ? list : [])))
    : null;
  const shapes = names.map((name) => {
    const src = g.morphAttributes.position![dict[name]] as THREE.BufferAttribute;
    const out = new Float32Array(n * 3);
    for (let j = 0; j < n; j++) for (let c = 0; c < 3; c++) out[j * 3 + c] = src.array[keep[j] * 3 + c];
    return out;
  });
  // where the skin under each point goes for the body being dressed, before any smoothing
  const under = new Float32Array(n * 3);
  if (tailored) names.forEach((k, s) => { const w = body.morphTargetInfluences?.[dict[k]] ?? 0; if (w) for (let i = 0; i < under.length; i++) under[i] += shapes[s][i] * w; });
  // a static shape is worn as one blend shape, the weighted sum of the ones in use (at weight 1): the smoothing is
  // linear, so smoothing the sum once is the same as smoothing each and summing
  const wts = names.map((k) => body.morphTargetInfluences?.[dict[k]] ?? 0);
  if (staticShape && shapes.length) {
    const sum = new Float32Array(n * 3);
    shapes.forEach((f, k) => { const w = wts[k]; for (let i = 0; i < sum.length; i++) sum[i] += f[i] * w; });
    shapes.length = 0; shapes.push(sum);
    names.length = 0; names.push('body_static');
    wts.length = 0; wts.push(1);
  }
  // cloth over a shape doesn't follow its small detail either (the bust's nipples, the navel): relax the shapes too
  // (a few shapes at a time: each is smoothed on its own, so the numbers are the same)
  if (torso) for (let i = 0; i < shapes.length; i += 4) { yield; smoothFields(shapes.slice(i, i + 4), torso, 140); }
  shapes.forEach(shut);
  if (same && edges) for (const f of shapes) smoothAlong(f, edges, same);        // the body's shape moves an edge as evenly as the edge was cut
  if (tailored) {
    // Smoothing each shape for itself can sum to cloth inside the skin (a presenter's chest came through her shirt and jacket): held up against the
    // body as it is now, whatever is too near is let out, and its neighbours with it, so the cloth stays smooth
    const least = t.slot === 'outer' ? t.offset * 0.85 : t.offset * 0.5, out = new Float32Array(n), worn = new Float32Array(n * 3);
    shapes.forEach((f, s) => { const w = wts[s]; if (w) for (let i = 0; i < worn.length; i++) worn[i] += f[i] * w; });
    for (let j = 0; j < n; j++) {
      const v = keep[j]; let d = 0; for (let c = 0; c < 3; c++) d += (pos[j * 3 + c] + worn[j * 3 + c] - (P.array[v * 3 + c] + under[j * 3 + c])) * nor[j * 3 + c];
      out[j] = Math.max(0, Math.min(0.03, least - d));
    }
    letOut(out, tris, same!, 8, 3);
    // (points doubled along a seam go out the same way, or the seam opens)
    const way = new Float32Array(n * 3); for (let j = 0; j < n; j++) for (let c = 0; c < 3; c++) way[same![j] * 3 + c] += nor[j * 3 + c];
    for (let j = 0; j < n; j++) if (out[j]) { const s = same![j] * 3, l = Math.hypot(way[s], way[s + 1], way[s + 2]) || 1; for (let c = 0; c < 3; c++) pos[j * 3 + c] += way[s + c] / l * out[j]; }
    // a suit or a shirt spans the points of a chest (a driver's stood out 1 cm through his). Well inside the garment the skin is not drawn (dress.ts hides it two
    // points in from any edge, and never at the shoulders), so there the cloth may lie a little under where a point of skin would be
    if (t.slot === 'full' || t.slot === 'top') {
      let deep = Uint8Array.from({ length: n }, (_, j) => (edges![same![j]] ? 0 : 1)); for (let r = 0; r < 4; r++) { const next = deep.slice(); for (let k = 0; k < sheet.length; k += 3) if (!(deep[sheet[k]] && deep[sheet[k + 1]] && deep[sheet[k + 2]])) next[sheet[k]] = next[sheet[k + 1]] = next[sheet[k + 2]] = 0; deep = next; }
      const at = new Float32Array(n * 3), dir = new Float32Array(n * 3), slack = new Float32Array(n), move = new Uint8Array(n);
      for (let j = 0; j < n; j++) {
        const v = keep[j], s = same![j] * 3, l = Math.hypot(way[s], way[s + 1], way[s + 2]) || 1; let d = 0;
        for (let c = 0; c < 3; c++) { dir[j * 3 + c] = way[s + c] / l; at[j * 3 + c] = pos[j * 3 + c] + worn[j * 3 + c]; d += (at[j * 3 + c] - P.array[v * 3 + c] - under[j * 3 + c]) * dir[j * 3 + c]; }
        slack[j] = d - least + 0.014; move[j] = partOf(map, v) === 0 && !seamRing[j] && deep[same![j]] && map.torsoH[v] < 0.86 ? 1 : 0;
      }
      const go = spanAcross(at, dir, slack, move, tris, same!); for (let j = 0; j < n; j++) for (let c = 0; c < 3; c++) pos[j * 3 + c] += go[j * 3 + c];
      // ...and is lit as the cloth it now is: with the skin's own normals the points were still drawn on it in light and shade
      const lit = new Float32Array(n * 3);
      for (let k = 0; k < tris.length; k += 3) {
        const [a, b, c] = [tris[k] * 3, tris[k + 1] * 3, tris[k + 2] * 3], ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
        for (let q = 0; q < 3; q++) { const s = same![tris[k + q]] * 3; lit[s] += uy * vz - uz * vy; lit[s + 1] += uz * vx - ux * vz; lit[s + 2] += ux * vy - uy * vx; }
      }
      geo.userData.plainCloth = move;
      for (let j = 0; j < n; j++) if (move[j]) { const s = same![j] * 3, l = Math.hypot(lit[s], lit[s + 1], lit[s + 2]); if (l > 0) for (let c = 0; c < 3; c++) nor[j * 3 + c] = lit[s + c] / l; }
    }
  }
  yield;
  geo.morphAttributes.position = shapes.map((out) => new THREE.BufferAttribute(out, 3));
  geo.morphTargetsRelative = true;
  geo.setIndex(tris);
  const mat = fabricMaterial(fabric); yield;
  if (t.sole) { mat.vertexColors = true; mat.color.set(0xffffff); }
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = `garment:${t.id}`;
  mesh.morphTargetDictionary = Object.fromEntries(names.map((k, i) => [k, i]));
  mesh.morphTargetInfluences = wts;
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.bind(body.skeleton, body.bindMatrix);
  mesh.userData.mask = mask;
  mesh.userData.src = Int32Array.from(keep);              // its body vertex per vertex (soft-body morphs follow through)
  // extras: skirt, collar, folded 3D notched blazer lapels + button, tailored lapel/front-edge piping trim
  if (t.skirt) mesh.add(buildSkirt(map, t, fabric));
  if (t.collar === 'eri') { const c = buildEri(map, t, fabric); if (c) mesh.add(c); }
  else if (t.collar) {
    const J = map.joints.neck, loop = t.collar === 'blazer' && edges && same && J ? neckEdge(pos, edges, same, J) : null, ring = t.collar === 'turtle' && edges && same && J ? neckRing(pos, edges, same, J) : null;
    const c = loop ? buildSewnCollar(map, geo, sewCollar(pos, nor, loop, J!), fabric, names, shapes, wts) : ring ? buildSewnCollar(map, geo, sewBand(pos, ring, J!), fabric, names, shapes, wts) : buildCollar(map, t.collar, fabric, t.offset); if (c) mesh.add(c);
  }
  yield;
  if (t.collar === 'blazer') {
    const lapels = buildBlazerLapels(map, geo, pos, nor, keep, tris, t, fabric, names, shapes, wts);
    if (lapels) { mesh.add(lapels); mesh.userData.hasTailoredLapels = true; }
  }
  yield;
  if (fabric.trimColor && (t.cut.open || t.collar === 'blazer')) {
    const trim = buildLapelTrim(map, geo, pos, nor, keep, tris, t, fabric.trimColor, names, shapes, wts);
    if (trim) { mesh.add(trim); mesh.userData.hasLapelTrim = true; }
  }
  return mesh;
}

/**
 * Cloth bridges, it doesn't cling: relax the garment shell (Laplacian smoothing) so it spans the hollows between chest,
 * belly and hips and stops showing nipples, navel, ribs and the crotch, then push any vertex that sank into the body
 * back out to a minimum standoff. Fitted pieces (leggings, sports bras) barely relax; jackets and coats relax the most.
 * The relaxed shape is the rest pose; the body-shape blend shapes and skinning still apply on top.
 */
function* drape(pos: Float32Array, tris: number[], n: number, keep: number[], map: BodyMap, P: THREE.BufferAttribute, N: THREE.BufferAttribute, t: GarmentTemplate): Generator<void, void> {
  const loose = t.id === 'leggings' || t.id === 'sportsBra' || t.id === 'gloves' ? 2 : t.slot === 'outer' ? 14 : t.slot === 'full' ? 8 : 10;
  const nb = partNeighbours(map, tris, n, keep);
  // boundary vertices (hems, cuffs, necklines) keep their place: the opening must stay where the cut put it
  const edge = new Map<number, number>(), key = (a: number, b: number) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  for (let k = 0; k < tris.length; k += 3) for (let q = 0; q < 3; q++) { const e = key(tris[k + q], tris[k + (q + 1) % 3]); edge.set(e, (edge.get(e) ?? 0) + 1); }
  // edge vertices smooth only along the edge (straight hems and openings, not the zigzag of a triangle cut)
  const isEdge = new Uint8Array(n), enb: number[][] = Array.from({ length: n }, () => []);
  for (const [e, c] of edge) if (c === 1) { const a = Math.floor(e / 1e6), b = e % 1e6; isEdge[a] = isEdge[b] = 1; enb[a].push(b); enb[b].push(a); }
  // the reference surface: the body under the garment, smoothed the same way (cloth rests on the smoothed body,
  // so nipples, navel and other small detail don't print through; the covered skin itself is not drawn)
  const ref = new Float32Array(n * 3), rn = new Float32Array(n * 3);
  for (let j = 0; j < n; j++) { const v = keep[j]; ref[j * 3] = P.getX(v); ref[j * 3 + 1] = P.getY(v); ref[j * 3 + 2] = P.getZ(v); rn[j * 3] = N.getX(v); rn[j * 3 + 1] = N.getY(v); rn[j * 3 + 2] = N.getZ(v); }
  const relax = (arr: Float32Array, iters: number, edges: boolean, taubin = false) => {
    const tmp = new Float32Array(arr.length);
    for (let it = 0; it < iters; it++) {
      // Taubin: alternate a smoothing step and a slightly larger un-shrinking step (tubes keep their radius)
      const lam = taubin ? (it % 2 === 0 ? 0.5 : -0.53) : 0.5;
      tmp.set(arr);
      for (let j = 0; j < n; j++) {
        const list = isEdge[j] ? (edges ? enb[j] : []) : nb[j];
        if (!list.length) continue;
        let x = 0, y = 0, z = 0;
        for (const q of list) { x += arr[q * 3]; y += arr[q * 3 + 1]; z += arr[q * 3 + 2]; }
        const k = list.length;
        tmp[j * 3] = arr[j * 3] + (x / k - arr[j * 3]) * lam; tmp[j * 3 + 1] = arr[j * 3 + 1] + (y / k - arr[j * 3 + 1]) * lam; tmp[j * 3 + 2] = arr[j * 3 + 2] + (z / k - arr[j * 3 + 2]) * lam;
      }
      arr.set(tmp);
    }
  };
  // the same reference for every layer (so layers stay in order); smoothing stays inside each body part
  for (let k = 0; k < 10; k++) { yield; relax(ref, 10, false, true); }
  for (let k = 0; k < 5; k++) { yield; relax(rn, 10, false); }
  // each layer keeps to its own band above the (smoothed) body, so layers never cross: base layers up to 1.3 cm,
  // outerwear from 1.4 cm out
  const outer = t.slot === 'outer';
  const minOff = outer ? Math.max(0.0155, t.offset * 0.95) : t.offset * 0.8;
  const maxOff = outer ? (t.collar === 'blazer' ? 0.036 : 0.05) : Math.min(0.0115, t.offset * 2.2);
  const iters = loose * 5, edgeIters = Math.ceil(loose / 3);
  for (let it = 0; it < iters; it++) {
    if (it % 8 === 0) yield;
    relax(pos, 1, it < edgeIters);
    for (let j = 0; j < n; j++) {
      let nx = rn[j * 3], ny = rn[j * 3 + 1], nz = rn[j * 3 + 2]; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const d = (pos[j * 3] - ref[j * 3]) * nx + (pos[j * 3 + 1] - ref[j * 3 + 1]) * ny + (pos[j * 3 + 2] - ref[j * 3 + 2]) * nz;
      const want = Math.min(maxOff, Math.max(minOff, d));
      if (want !== d) { const f = want - d; pos[j * 3] += nx * f; pos[j * 3 + 1] += ny * f; pos[j * 3 + 2] += nz * f; }
    }
  }
  yield;
  // Stitch cross-part seam rings (armholes / shoulder caps / hip-thigh seams) gently across ALL triangle
  // neighbours so torso & sleeve sides meet smoothly with zero creases or tears!
  const allNb: number[][] = Array.from({ length: n }, () => []);
  const onPartSeam = new Uint8Array(n);
  for (let k = 0; k < tris.length; k += 3) {
    const a = tris[k], b = tris[k + 1], c = tris[k + 2];
    allNb[a].push(b, c); allNb[b].push(a, c); allNb[c].push(a, b);
    const pa = partOf(map, keep[a]), pb = partOf(map, keep[b]), pc = partOf(map, keep[c]);
    if (pa !== pb || pb !== pc || pa !== pc) onPartSeam[a] = onPartSeam[b] = onPartSeam[c] = 1;
  }
  const stitchMask = Uint8Array.from(onPartSeam);
  for (let j = 0; j < n; j++) if (onPartSeam[j]) for (const q of allNb[j]) stitchMask[q] = 1;
  const tmpS = new Float32Array(pos.length);
  for (let it = 0; it < 3; it++) {
    tmpS.set(pos);
    for (let j = 0; j < n; j++) {
      if (!stitchMask[j] || isEdge[j] || !allNb[j].length) continue;
      let sx = 0, sy = 0, sz = 0;
      for (const q of allNb[j]) { sx += pos[q * 3]; sy += pos[q * 3 + 1]; sz += pos[q * 3 + 2]; }
      const cnt = allNb[j].length;
      tmpS[j * 3] = pos[j * 3] + (sx / cnt - pos[j * 3]) * 0.35;
      tmpS[j * 3 + 1] = pos[j * 3 + 1] + (sy / cnt - pos[j * 3 + 1]) * 0.35;
      tmpS[j * 3 + 2] = pos[j * 3 + 2] + (sz / cnt - pos[j * 3 + 2]) * 0.35;
    }
    pos.set(tmpS);
    for (let j = 0; j < n; j++) {
      if (!stitchMask[j]) continue;
      let nx = rn[j * 3], ny = rn[j * 3 + 1], nz = rn[j * 3 + 2]; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const d = (pos[j * 3] - ref[j * 3]) * nx + (pos[j * 3 + 1] - ref[j * 3 + 1]) * ny + (pos[j * 3 + 2] - ref[j * 3 + 2]) * nz;
      if (d < minOff) { const f = minOff - d; pos[j * 3] += nx * f; pos[j * 3 + 1] += ny * f; pos[j * 3 + 2] += nz * f; }
    }
  }
}

/** body part of a vertex for smoothing: trunk, left arm, right arm, left leg, right leg (smoothing never crosses) */
function partOf(map: BodyMap, v: number): number {
  const r = map.region[v], side = map.pos[v * 3] >= 0 ? 0 : 1;
  if (r === REGION.upperArm || r === REGION.forearm || r === REGION.hand || r === REGION.nails) return 1 + side;
  if (r === REGION.thigh || r === REGION.shin || r === REGION.foot) return 3 + side;
  return 0;
}
function partNeighbours(map: BodyMap, tris: number[], n: number, keep: number[]): number[][] {
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (let k = 0; k < tris.length; k += 3) for (let q = 0; q < 3; q++) {
    const a = tris[k + q], b = tris[k + (q + 1) % 3];
    if (partOf(map, keep[a]) !== partOf(map, keep[b])) continue;
    nb[a].push(b); nb[b].push(a);
  }
  return nb;
}

/**
 * Smooth only how far a blend shape moves each point out from the body (its normal part), not which way: averaging
 * whole vectors on a thin limb cancels opposite sides and shrinks it. The sliding part along the surface is kept.
 */
function smoothNormalPart(f: Float32Array, nb: number[][], n: number, iters: number, keep: number[], N: THREE.BufferAttribute): void {
  const s = new Float32Array(n), nx = new Float32Array(n), ny = new Float32Array(n), nz = new Float32Array(n);
  for (let j = 0; j < n; j++) {
    const v = keep[j]; let x = N.getX(v), y = N.getY(v), z = N.getZ(v); const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
    nx[j] = x; ny[j] = y; nz[j] = z;
    s[j] = f[j * 3] * x + f[j * 3 + 1] * y + f[j * 3 + 2] * z;
  }
  const sm = Float32Array.from(s), tmp = new Float32Array(n);
  for (let it = 0; it < iters; it++) {
    tmp.set(sm);
    for (let j = 0; j < n; j++) { if (!nb[j].length) continue; let a = 0; for (const q of nb[j]) a += sm[q]; tmp[j] = sm[j] * 0.5 + (a / nb[j].length) * 0.5; }
    sm.set(tmp);
  }
  for (let j = 0; j < n; j++) { const d = sm[j] - s[j]; f[j * 3] += nx[j] * d; f[j * 3 + 1] += ny[j] * d; f[j * 3 + 2] += nz[j] * d; }
}

/** How loosely each garment hangs off the body (metres of ease at its fullest), and how fast it tapers. */
const EASE: Record<string, number> = {
  tee: 0.012, vtee: 0.012, polo: 0.013, longsleeve: 0.011, henley: 0.012, shirt: 0.015, shirtRolled: 0.015, blouse: 0.016,
  sweater: 0.02, turtleneck: 0.016, tank: 0.003, jersey: 0.018, hoodie: 0.024, croppedHoodie: 0.02,
  shirtOpen: 0.024, jacket: 0.026, zipJacket: 0.024, blazer: 0.018, coat: 0.034, vest: 0.02, apron: 0.03,
  jeans: 0.007, trousers: 0.009, cargo: 0.018, joggers: 0.016, shorts: 0.014, denimShorts: 0.008,
  skirtMini: 0.01, skirtMidi: 0.01, juban: 0.006, kosode: 0.022, hakama: 0.038, raceSuit: 0.01, coverall: 0.022, briefs: 0, bra: 0,
};

/**
 * Hang: cloth falls from where it rests (shoulders and chest for tops, seat and thighs for trousers, the upper arm for
 * sleeves) instead of following every curve beneath. Around each part's axis, in 36 sectors, walking down the axis,
 * the cloth keeps the widest radius above it (less a gentle taper) plus its ease; it is only ever pushed outward.
 * Soft vertical folds ripple where it stands off the body.
 */
function hang(pos: Float32Array, tris: number[], n: number, keep: number[], map: BodyMap, P: THREE.BufferAttribute, t: GarmentTemplate): void {
  const ease = EASE[t.id] ?? 0;
  if (ease <= 0) return;
  // Compute part axes strictly in UNMORPHED `P` space (same space as `pos`!) — previously using morphed
  // `map.joints` against unmorphed `pos` shifted the arm/leg axes off-center and tore/warped sleeves!
  const meanP = (pred: (v: number) => boolean, fallback: THREE.Vector3): THREE.Vector3 => {
    let sx = 0, sy = 0, sz = 0, c = 0;
    for (let i = 0; i < map.count; i++) {
      if (!pred(i)) continue;
      sx += P.getX(i); sy += P.getY(i); sz += P.getZ(i); c++;
    }
    return c >= 3 ? new THREE.Vector3(sx / c, sy / c, sz / c) : fallback.clone();
  };
  const J = map.joints;
  const torsoTop = meanP((i) => map.region[i] === REGION.torso && map.torsoH[i] > 0.88, J.neck);
  const torsoBot = meanP((i) => map.region[i] === REGION.pelvis && map.torsoH[i] < 0.20, J.hips);
  const torsoChest = meanP((i) => map.region[i] === REGION.torso && Math.abs(map.torsoH[i] - 0.72) < 0.06, J.upperChest ?? J.chest);
  const armAxis = (sign: 1 | -1, fbA: THREE.Vector3, fbB: THREE.Vector3) => ({
    a: meanP((i) => map.region[i] === REGION.upperArm && Math.sign(P.getX(i)) === sign && map.armT[i] >= 0.02 && map.armT[i] <= 0.14, fbA),
    b: meanP((i) => (map.region[i] === REGION.forearm || map.region[i] === REGION.hand) && Math.sign(P.getX(i)) === sign && map.armT[i] >= 0.86 && map.armT[i] <= 1.02, fbB),
  });
  const legAxis = (sign: 1 | -1, fbA: THREE.Vector3, fbB: THREE.Vector3) => ({
    a: meanP((i) => map.region[i] === REGION.thigh && Math.sign(P.getX(i)) === sign && map.legT[i] >= 0.04 && map.legT[i] <= 0.16, fbA),
    b: meanP((i) => map.region[i] === REGION.shin && Math.sign(P.getX(i)) === sign && map.legT[i] >= 0.84 && map.legT[i] <= 0.98, fbB),
  });
  const la = armAxis(1, J.leftUpperArm, J.leftHand);
  const ra = armAxis(-1, J.rightUpperArm, J.rightHand);
  const ll = legAxis(1, J.leftUpperLeg, J.leftFoot);
  const rl = legAxis(-1, J.rightUpperLeg, J.rightFoot);

  type Ax = { a: THREE.Vector3; b: THREE.Vector3; from: number; taper: number; folds: boolean; easeScale: number; maxPush: number };
  const isTailoredBlazer = t.collar === 'blazer';
  const axes: Record<number, Ax> = {
    0: {
      a: new THREE.Vector3(torsoBot.x, torsoTop.y, (torsoChest.z + torsoBot.z) / 2),
      b: new THREE.Vector3(torsoBot.x, torsoBot.y - 0.55, (torsoChest.z + torsoBot.z) / 2),
      from: t.slot === 'bottom' ? Math.max(0.05, torsoTop.y - torsoBot.y + 0.02) : Math.max(0.05, torsoTop.y - torsoChest.y),
      taper: isTailoredBlazer ? 0.05 : t.slot === 'outer' ? 0.02 : 0.05,
      folds: !isTailoredBlazer,
      easeScale: isTailoredBlazer ? 0.85 : 1.0,
      maxPush: isTailoredBlazer ? 0.024 : 0.032,
    },
    1: { a: la.a, b: la.b, from: 0.08, taper: 0.14, folds: false, easeScale: isTailoredBlazer ? 0.28 : 0.42, maxPush: isTailoredBlazer ? 0.009 : 0.014 },
    2: { a: ra.a, b: ra.b, from: 0.08, taper: 0.14, folds: false, easeScale: isTailoredBlazer ? 0.28 : 0.42, maxPush: isTailoredBlazer ? 0.009 : 0.014 },
    3: { a: ll.a, b: ll.b, from: 0.12, taper: t.id === 'jeans' ? 0.12 : t.id === 'trousers' ? 0.095 : t.id === 'hakama' ? 0.015 : 0.07, folds: true, easeScale: t.id === 'trousers' ? 0.72 : t.id === 'hakama' ? 1 : 0.85, maxPush: t.id === 'trousers' ? 0.017 : t.id === 'hakama' ? 0.042 : 0.024 },
    4: { a: rl.a, b: rl.b, from: 0.12, taper: t.id === 'jeans' ? 0.12 : t.id === 'trousers' ? 0.095 : t.id === 'hakama' ? 0.015 : 0.07, folds: true, easeScale: t.id === 'trousers' ? 0.72 : t.id === 'hakama' ? 1 : 0.85, maxPush: t.id === 'trousers' ? 0.017 : t.id === 'hakama' ? 0.042 : 0.024 },
  };
  // Identify vertices directly touching an armhole/hip-seam so ease ramps smoothly across part boundaries
  const onSeam = new Uint8Array(n);
  for (let k = 0; k < tris.length; k += 3) {
    const a = tris[k], b = tris[k + 1], c = tris[k + 2];
    const pa = partOf(map, keep[a]), pb = partOf(map, keep[b]), pc = partOf(map, keep[c]);
    if (pa !== pb || pb !== pc || pa !== pc) onSeam[a] = onSeam[b] = onSeam[c] = 1;
  }
  const S = 36;
  const byPart = new Map<number, Array<{ j: number; s: number; sec: number; r: number; u: THREE.Vector3 }>>();
  const v = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    if (onSeam[j]) continue;
    const part = partOf(map, keep[j]), ax = axes[part];
    if (!ax) continue;
    const dir = ax.b.clone().sub(ax.a); const L = dir.length(); if (L < 0.05) continue; dir.normalize();
    v.set(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]).sub(ax.a);
    const sAlong = v.dot(dir);
    const radial = v.clone().addScaledVector(dir, -sAlong);
    const r = radial.length(); if (r < 1e-5) continue;
    const ref = Math.abs(dir.y) > 0.7 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const e1 = ref.clone().addScaledVector(dir, -ref.dot(dir)).normalize(), e2 = new THREE.Vector3().crossVectors(dir, e1);
    const ang = Math.atan2(radial.dot(e2), radial.dot(e1));
    const sec = ((Math.floor(((ang + Math.PI) / (2 * Math.PI)) * S) % S) + S) % S;
    (byPart.get(part) ?? byPart.set(part, []).get(part)!).push({ j, s: sAlong, sec, r, u: radial.divideScalar(r) });
  }
  for (const [part, list] of byPart) {
    const ax = axes[part];
    const partEase = ease * ax.easeScale;
    list.sort((a, b) => a.s - b.s);                   // from the top of the part down
    const env = new Float32Array(S).fill(0), lastS = new Float32Array(S).fill(-1);
    for (const e of list) {
      let want = e.r;
      if (e.s > ax.from) {
        const prev = env[e.sec] > 0 ? env[e.sec] - ax.taper * Math.max(0, e.s - lastS[e.sec]) : e.r;
        want = Math.max(e.r, prev);
      }
      env[e.sec] = Math.max(e.r, want); lastS[e.sec] = e.s;
      const hangK = Math.min(1, Math.max(0, (e.s - ax.from + 0.04) / 0.08));     // eases in below where it rests
      let target = Math.max(e.r, want) + partEase * hangK;
      if (ax.folds && hangK > 0) {
        const angle = (e.sec / S) * Math.PI * 2;
        target += partEase * 0.3 * hangK * Math.sin(angle * 7 + e.s * 9) * Math.sin(angle * 3 + 1.3);
      }
      const push = Math.min(ax.maxPush, Math.max(0, target - e.r));
      pos[e.j * 3] += e.u.x * push; pos[e.j * 3 + 1] += e.u.y * push; pos[e.j * 3 + 2] += e.u.z * push;
    }
  }
}

/**
 * Tamoto: a kimono's sleeve is a long bag, not a tube. The sleeve's underside (and its front and back faces, less) is let
 * down below the arm, deepest from a third of the way along to the cuff; the top of the sleeve stays on the arm. Down is
 * the world's down in the bind (A-) pose, so the bag hangs from the arm the way the sheets draw it; the moved vertices
 * keep their skin weights, so the sleeve still bends at the elbow and swings with the arm.
 */
/** how far below level the arms are in the sheets' A-pose (radians); the poser's relaxArms(TAMOTO_APOSE) */
export const TAMOTO_APOSE = 1.13;
function tamoto(pos: Float32Array, n: number, keep: number[], map: BodyMap, P: THREE.BufferAttribute, depth: number): void {
  const axis = (sign: number) => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(); let ka = 0, kb = 0;
    for (let i = 0; i < map.count; i++) {
      if (Math.sign(P.getX(i)) !== sign) continue;
      if (map.region[i] === REGION.upperArm && map.armT[i] < 0.08) { a.x += P.getX(i); a.y += P.getY(i); a.z += P.getZ(i); ka++; }
      else if (map.region[i] === REGION.forearm && map.armT[i] > 0.9) { b.x += P.getX(i); b.y += P.getY(i); b.z += P.getZ(i); kb++; }
    }
    return ka && kb ? { a: a.divideScalar(ka), b: b.divideScalar(kb) } : null;
  };
  const ax = { 1: axis(1), [-1]: axis(-1) } as Record<number, { a: THREE.Vector3; b: THREE.Vector3 } | null>;
  const v = new THREE.Vector3(), down = new THREE.Vector3(0, -1, 0);
  for (let j = 0; j < n; j++) {
    const i = keep[j], r = map.region[i];
    if (r !== REGION.upperArm && r !== REGION.forearm) continue;
    const A = ax[Math.sign(P.getX(i)) || 1]; if (!A) continue;
    const dir = A.b.clone().sub(A.a); const len = dir.length(); dir.divideScalar(len);
    v.set(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]).sub(A.a);
    const s = v.dot(dir) / len;                                     // 0 shoulder … 1 wrist
    const u = v.addScaledVector(dir, -v.dot(dir)).normalize();     // round the arm
    // the arm's own down (world down with the along-arm part removed): the bag hangs perpendicular to the arm's line
    const dn = down.clone().addScaledVector(dir, -down.dot(dir)).normalize();
    const side = u.dot(dn);                                         // 1 underside, 0 front/back, −1 top
    const w = Math.max(0, Math.min(1, (side + 0.3) / 1.0)) ** 1.4;
    const along = Math.max(0, Math.min(1, (s - 0.06) / 0.3));       // grows out of the armpit, full from a third along
    const d = depth * w * (along * along * (3 - 2 * along));
    // straight down in the A-pose the sheets are drawn in (arms TAMOTO_APOSE below level): in the bind (T-) pose
    // that is partly along the arm and partly below it; the arm's own turn carries it to world down
    const bindDrop = Math.asin(Math.max(-1, Math.min(1, -dir.y)));
    // (0.2 rad short of the A-pose: hung for the full 1.13 the bag tipped outward on Sayo, blue past the art's sleeve hems
    //  front and back and red inside them — the arms as worn sit less steep than the sheet's A-pose)
    const turn = TAMOTO_APOSE - 0.2 - bindDrop;
    const along2 = Math.sin(turn), across = Math.cos(turn);
    pos[j * 3] += (dir.x * along2 + dn.x * across) * d;
    pos[j * 3 + 1] += (dir.y * along2 + dn.y * across) * d;
    pos[j * 3 + 2] += (dir.z * along2 + dn.z * across) * d;
  }
}

/** Neighbour lists packed flat (CSR) over the vertices that have any: the smoothing's inner loop, run 140 times for
 *  each of the body's ~120 blend shapes on every garment, was most of the time it takes to dress an avatar. */
interface PackedNeighbours { active: Int32Array; start: Int32Array; nb: Int32Array }
function packNeighbours(lists: number[][]): PackedNeighbours {
  let m = 0, total = 0;
  for (const l of lists) if (l.length) { m++; total += l.length; }
  const active = new Int32Array(m), start = new Int32Array(m + 1), nb = new Int32Array(total);
  let a = 0, o = 0;
  for (let j = 0; j < lists.length; j++) {
    const l = lists[j];
    if (!l.length) continue;
    active[a] = j; start[a] = o;
    for (let i = 0; i < l.length; i++) nb[o++] = l[i];   // same order as the lists: the sums come out the same
    a++;
  }
  start[m] = o;
  return { active, start, nb };
}

/** Laplacian-smooth per-vertex vec3 fields over the garment's triangles, within each body part (Taubin steps, so
 *  nothing shrinks). Only vertices with neighbours move, and their neighbours are such vertices too, so a field that is
 *  zero on all of them stays zero and is left as it is; the rest are smoothed together, interleaved, so each neighbour
 *  lookup serves every field. Each field comes out exactly as smoothing it alone would leave it. */
function smoothFields(fields: Float32Array[], p: PackedNeighbours, iters: number): void {
  const { active, start, nb } = p, m = active.length;
  const live = fields.filter((f) => {
    for (let a = 0; a < m; a++) { const j = active[a] * 3; if (f[j] !== 0 || f[j + 1] !== 0 || f[j + 2] !== 0) return true; }
    return false;
  });
  const K = live.length, W = K * 3;
  if (!K || !m) return;
  // the active vertices' values, interleaved: vertex a, field k, axis c at (a * K + k) * 3 + c
  let cur = new Float32Array(m * W), nxt = new Float32Array(m * W);
  const slot = new Int32Array(Math.max(...Array.from(active)) + 1);
  for (let a = 0; a < m; a++) slot[active[a]] = a;
  for (let k = 0; k < K; k++) { const f = live[k]; for (let a = 0; a < m; a++) { const j = active[a] * 3, o = a * W + k * 3; cur[o] = f[j]; cur[o + 1] = f[j + 1]; cur[o + 2] = f[j + 2]; } }
  const nbs = new Int32Array(nb.length);
  for (let i = 0; i < nb.length; i++) nbs[i] = slot[nb[i]] * W;
  // the Rust kernel (rust/plajah-mesh, ~3x faster, same bits) once its wasm has loaded; this loop otherwise
  if (smoothFieldsWasm(cur, start, nbs, W, iters)) iters = 0;
  const acc = new Float64Array(W);
  for (let it = 0; it < iters; it++) {
    const lam = it % 2 === 0 ? 0.5 : -0.53;
    for (let a = 0; a < m; a++) {
      const s0 = start[a], s1 = start[a + 1], o = a * W, k = s1 - s0;
      acc.fill(0);
      for (let i = s0; i < s1; i++) { const q = nbs[i]; for (let c = 0; c < W; c++) acc[c] += cur[q + c]; }
      for (let c = 0; c < W; c++) nxt[o + c] = cur[o + c] + (acc[c] / k - cur[o + c]) * lam;
    }
    const t = cur; cur = nxt; nxt = t;
  }
  for (let k = 0; k < K; k++) { const f = live[k]; for (let a = 0; a < m; a++) { const j = active[a] * 3, o = a * W + k * 3; f[j] = cur[o]; f[j + 1] = cur[o + 1]; f[j + 2] = cur[o + 2]; } }
}

/** Shoes: smooth the foot shell into a shoe (no toes), keeping the sole flat and the opening where it is. */
function smoothShoe(pos: Float32Array, tris: number[], n: number, keep: number[], map: BodyMap): void {
  const nb: Array<Set<number>> = Array.from({ length: n }, () => new Set());
  for (let k = 0; k < tris.length; k += 3) { const [a, b, c] = [tris[k], tris[k + 1], tris[k + 2]]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  // only the front of the foot (toes, ball) is smoothed; the heel and the opening keep their shape
  const toesZ = (s: number) => (map.joints[s > 0 ? 'leftToes' : 'rightToes']?.z ?? 0.1) - 0.05;
  const move = keep.map((v, j) => map.region[v] === REGION.foot && pos[j * 3 + 2] > toesZ(pos[j * 3]) - 0.03);
  const tmp = new Float32Array(pos.length);
  for (let it = 0; it < 14; it++) {
    tmp.set(pos);
    for (let j = 0; j < n; j++) {
      if (!move[j] || !nb[j].size) continue;
      let x = 0, y = 0, z = 0;
      for (const q of nb[j]) { x += pos[q * 3]; y += pos[q * 3 + 1]; z += pos[q * 3 + 2]; }
      const k = nb[j].size;
      tmp[j * 3] = pos[j * 3] * 0.4 + (x / k) * 0.6;
      tmp[j * 3 + 1] = Math.max(pos[j * 3 + 1], pos[j * 3 + 1] * 0.4 + (y / k) * 0.6);     // never pushes the sole down
      tmp[j * 3 + 2] = Math.max(pos[j * 3 + 2], pos[j * 3 + 2] * 0.4 + (z / k) * 0.6);     // keeps the toe box length
    }
    pos.set(tmp);
  }
}

/** rigid helper geometry skinned to one bone of the body's skeleton */
function rigid(map: BodyMap, geo: THREE.BufferGeometry, bone: string, mat: THREE.Material, name: string): THREE.SkinnedMesh {
  const n = geo.getAttribute('position').count;
  const bi = Math.max(0, map.boneIndex(bone));
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { si[i * 4] = bi; sw[i * 4] = 1; }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const m = new THREE.SkinnedMesh(geo, mat);
  m.name = name; m.castShadow = true; m.frustumCulled = false;
  m.bind(map.body.skeleton, map.body.bindMatrix);
  return m;
}
export { rigid as rigidPart };

function buildSkirt(map: BodyMap, t: GarmentTemplate, fabric: FabricSpec): THREE.SkinnedMesh {
  // a flared tube from the waist band: its top ring is the body's girth there
  const hips = map.joints.hips, waistH = t.skirt!.at ?? t.cut.torso?.[1] ?? 0.4;
  let rx = 0.15, rz = 0.11, wy = hips.y;
  { let mx = 0, mz = 0, sy = 0, k = 0;
    for (let i = 0; i < map.count; i++) {
      if (map.region[i] !== REGION.pelvis && map.region[i] !== REGION.torso) continue;
      if (Math.abs(map.torsoH[i] - waistH * 0.6) > 0.04) continue;
      mx = Math.max(mx, Math.abs(map.pos[i * 3])); mz = Math.max(mz, Math.abs(map.pos[i * 3 + 2] - hips.z)); sy += map.pos[i * 3 + 1]; k++;
    }
    if (k) { rx = mx + 0.012; rz = mz + 0.015; wy = sy / k; } }
  let L = t.skirt!.length;
  if (t.skirt!.toAnkle) {
    // to the ankle: the lowest shin vertices, a finger above the floor
    let ay = Infinity;
    for (let i = 0; i < map.count; i++) if (map.region[i] === REGION.shin && map.legT[i] > 0.9) ay = Math.min(ay, map.pos[i * 3 + 1]);
    if (Number.isFinite(ay)) L = wy - ay - (t.skirt!.hem ?? 0.015);
  }
  const seg = 48, rows = t.skirt!.toAnkle ? 16 : 10, F = t.skirt!.flare;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  // an ankle-length skirt (a kimono's) falls as a column: each ring as wide as the widest the body gets at or above it
  // (hips, seat, thighs), front and back measured apart, so nothing pokes through and the hem doesn't bell out
  const col = t.skirt!.toAnkle ? (() => {
    const out: Array<{ x: number; f: number; b: number }> = [];
    // centred on the body, not the hips joint (which sits behind the trunk's middle: the robe hung 3 cm too far back)
    let zf0 = -Infinity, zb0 = Infinity;
    for (let i = 0; i < map.count; i++) if ((map.region[i] === REGION.pelvis || map.region[i] === REGION.torso) && Math.abs(map.torsoH[i] - waistH * 0.6) < 0.04) { zf0 = Math.max(zf0, map.pos[i * 3 + 2]); zb0 = Math.min(zb0, map.pos[i * 3 + 2]); }
    const zc0 = Number.isFinite(zf0) ? (zf0 + zb0) / 2 : hips.z;
    let mx = rx, mf = zc0 + rz, mb = zc0 - rz;   // the robe is deeper than the body (the art's falls straight from the obi's depth)
    // a robe falls straight from its sash: its front starts at the sash band (cinch), not the narrower waist below
    for (let i = 0; i < map.count; i++) if (map.region[i] === REGION.torso && map.torsoH[i] > waistH * 0.6 && map.torsoH[i] < waistH * 0.88) mf = Math.max(mf, map.pos[i * 3 + 2] + (t.skirt!.ease ?? 0.012) + 0.006);
    for (let r = 0; r <= rows; r++) {
      const y = wy - (r / rows) * L;
      for (let i = 0; i < map.count; i++) {
        const rg = map.region[i];
        if (rg !== REGION.pelvis && rg !== REGION.torso && rg !== REGION.thigh && rg !== REGION.shin) continue;
        if (Math.abs(map.pos[i * 3 + 1] - y) > 0.02) continue;
        const e = t.skirt!.ease ?? 0.012;
        mx = Math.max(mx, Math.abs(map.pos[i * 3] - hips.x) + e);
        mf = Math.max(mf, map.pos[i * 3 + 2] + e + 0.002); mb = Math.min(mb, map.pos[i * 3 + 2] - e);
      }
      out.push({ x: mx, f: mf, b: mb });
    }
    return out;
  })() : null;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows, y = wy - v * L, grow = 1 + (F / Math.max(rx, rz)) * Math.pow(v, 0.8) + (col ? 0 : 0.25 * v);
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2, wave = 1 + (col ? 0.012 : 0.025) * Math.sin(a * 9) * v;
      if (col) {
        const c = col[r], zc = (c.f + c.b) / 2, zr = (c.f - c.b) / 2;
        pos.push(hips.x + Math.sin(a) * c.x * grow * wave, y, zc + Math.cos(a) * zr * grow * wave);
      } else pos.push(hips.x + Math.sin(a) * rx * grow * wave, y, hips.z + Math.cos(a) * rz * grow * wave);
      uv.push(s / seg * 3, v * 2);
    }
  }
  for (let r = 0; r < rows; r++) for (let s = 0; s < seg; s++) { const a = r * (seg + 1) + s, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mat = fabricMaterial(fabric);
  mat.name = `cloth:skirt:${t.id}`;
  const mesh = rigid(map, geo, 'hips', mat, `skirt:${t.id}`);
  // the same tube as a cloth grid (no seam column): the waist band is sewn on, the hem swings (playkit ClothSim)
  const points: number[] = [], pin: number[] = [], maxDist: number[] = [];
  for (let r = 0; r <= rows; r++) for (let sI = 0; sI < seg; sI++) {
    const k = (r * (seg + 1) + sI) * 3;
    points.push(pos[k], pos[k + 1], pos[k + 2]);
    pin.push(r === 0 ? 1 : 0);
    maxDist.push(0.02 + 0.22 * (r / rows));
  }
  mesh.userData.cloth = { name: `skirt:${t.id}`, material: mat.name, cols: seg, rows: rows + 1, wrapU: true, points, pin, maxDist,
    drive: 2.5, stretch: 2e-6, bend: 4e-4, damping: 1.2, radius: 0.01 };
  return mesh;
}

/** the tailored collar: sewn to the jacket's edge, moved by the jacket's bones and body shapes (edgeCollar.ts) */
function buildSewnCollar(map: BodyMap, garment: THREE.BufferGeometry, c: Collar, fabric: FabricSpec, names: string[], shapes: Float32Array[], wts: number[]): THREE.SkinnedMesh {
  const geo = new THREE.BufferGeometry(), take = (src: ArrayLike<number>, size: number, out: Float32Array | Uint16Array) => { c.from.forEach((j, i) => { for (let k = 0; k < size; k++) out[i * size + k] = src[j * size + k]; }); return out; };
  geo.setAttribute('position', new THREE.BufferAttribute(c.pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(c.uv, 2)); geo.setIndex(c.tris); geo.computeVertexNormals();
  const n = c.from.length, si = garment.getAttribute('skinIndex'), sw = garment.getAttribute('skinWeight');
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(take(si.array, 4, new Uint16Array(n * 4)), 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(take(sw.array, 4, new Float32Array(n * 4)), 4));
  geo.morphAttributes.position = shapes.map((f) => new THREE.BufferAttribute(take(f, 3, new Float32Array(n * 3)), 3)); geo.morphTargetsRelative = true;
  const mat = fabricMaterial(fabric); mat.side = THREE.DoubleSide;
  const m = new THREE.SkinnedMesh(geo, mat); m.name = 'collar:blazer'; m.morphTargetDictionary = Object.fromEntries(names.map((k, i) => [k, i])); m.morphTargetInfluences = [...wts];
  m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.bind(map.body.skeleton, map.body.bindMatrix); return m;
}

function buildCollar(map: BodyMap, kind: NonNullable<GarmentTemplate['collar']>, fabric: FabricSpec, offset: number): THREE.SkinnedMesh | null {
  const neck = map.joints.neck, chest = map.joints.upperChest;
  if (!neck || !chest) return null;
  // neck girth at the base
  let rx = 0.06, rz = 0.06;
  { let mx = 0, mz = 0, k = 0;
    for (let i = 0; i < map.count; i++) if (map.region[i] === REGION.neck && Math.abs(map.pos[i * 3 + 1] - neck.y) < 0.02) { mx = Math.max(mx, Math.abs(map.pos[i * 3] - neck.x)); mz = Math.max(mz, Math.abs(map.pos[i * 3 + 2] - neck.z)); k++; }
    if (k) { rx = mx; rz = mz; } }
  const geo = new THREE.BufferGeometry();
  const pos: number[] = [], idx: number[] = [];
  const seg = 40;
  const ring = (h: number, grow: number, from = 0, to = 1) => { for (let s = 0; s <= seg; s++) { const a = (from + (to - from) * s / seg) * Math.PI * 2; pos.push(neck.x + Math.sin(a) * (rx + offset + grow), neck.y + h, neck.z + Math.cos(a) * (rz + offset + grow)); } };
  if (kind === 'turtle') { ring(-0.015, 0.002); ring(0.032, 0.0); }
  else if (kind === 'blazer') {
    // tailored blazer collar: hugs flush against the nape & shoulder seam (no floating gap behind neck!)
    ring(-0.034, -offset * 0.72, 0.24, 0.76);
    ring(-0.014, -offset * 0.58, 0.24, 0.76);
    ring(-0.026, -offset * 0.22, 0.24, 0.76);
  }
  else if (kind === 'hood') {
    // the hood lying down: a soft roll around the back and sides of the neck
    ring(-0.03, 0.03, 0.18, 0.82); ring(0.0, 0.065, 0.18, 0.82); ring(0.04, 0.05, 0.18, 0.82); ring(0.05, 0.02, 0.18, 0.82);
  } else {
    // shirt / polo: stand snugly at the back, open in front, neat rolled fold (never a wide floating ring)
    const open = kind === 'polo' ? 0.12 : 0.14;
    ring(-0.020, 0.002, open, 1 - open); ring(0.012, 0.005, open, 1 - open); ring(0.000, 0.014, open, 1 - open);
  }
  const rows = pos.length / 3 / (seg + 1);
  for (let r = 0; r < rows - 1; r++) for (let s = 0; s < seg; s++) { const a = r * (seg + 1) + s, b = a + seg + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0).map((_, i) => (i % 2 ? 0.5 : (i / 2) / (seg + 1))), 2));
  geo.setIndex(idx); geo.computeVertexNormals();
  return rigid(map, geo, 'neck', fabricMaterial(fabric), `collar:${kind}`);
}

/**
 * Eri: a kimono's collar band. It stands a little up the back of the neck, comes round to the front and runs down both
 * edges of the V the neckline cut (coverMask's 'v' rule: |x| = 0.075·(1 − (1 − torsoH)/depth)) to where they cross,
 * lying on the body at the garment's offset plus its own thickness; it covers the zigzag a triangle cut leaves. Each
 * vertex takes the skin weights of the body vertex under it, so the band moves with the neck and chest.
 */
function buildEri(map: BodyMap, t: GarmentTemplate, fabric: FabricSpec): THREE.SkinnedMesh | null {
  const depth = t.cut.neckline?.depth ?? 0.3, W = t.eriWidth ?? 0.04, off = t.offset + 0.006;
  const chestZ = map.joints.upperChest?.z ?? 0, neck = map.joints.neck;
  if (!neck) return null;
  const bodyG = map.body.geometry;
  const SI = bodyG.getAttribute('skinIndex') as THREE.BufferAttribute, SW = bodyG.getAttribute('skinWeight') as THREE.BufferAttribute;
  // candidate surface: trunk + neck vertices
  const cand: number[] = [];
  for (let i = 0; i < map.count; i++) if (map.region[i] === REGION.torso || map.region[i] === REGION.neck) cand.push(i);
  // the trunk vertex nearest a (x, torsoH) on the front, or (angle, height) on the back of the neck
  const frontAt = (x: number, h: number) => {
    let best = -1, bd = Infinity;
    for (const i of cand) {
      if (map.pos[i * 3 + 2] - chestZ <= 0) continue;
      const dd = ((map.pos[i * 3] - x) / 0.01) ** 2 + ((map.torsoH[i] - h) / 0.012) ** 2;
      if (dd < bd) { bd = dd; best = i; }
    }
    return best;
  };
  const pts: number[] = [], skI: number[] = [], skW: number[] = [], uv: number[] = [];
  const push = (i: number, extra: number, dy = 0) => {
    pts.push(map.pos[i * 3] + map.normal[i * 3] * (off + extra), map.pos[i * 3 + 1] + map.normal[i * 3 + 1] * (off + extra) + dy, map.pos[i * 3 + 2] + map.normal[i * 3 + 2] * (off + extra));
    for (let c = 0; c < 4; c++) { skI.push(SI.getComponent(i, c)); skW.push(SW.getComponent(i, c)); }
  };
  // one side's path from the back centre of the neck to the crossing: back half-ring, then down the V edge
  const side = (sx: number) => {
    const rows: Array<[number, number, number]> = [];              // [inner vertex, outer vertex, lift]
    // the back of the neck: neck vertices near its base, by angle from the back (0) to the side front (±0.6π)
    const ring = cand.filter((i) => map.region[i] === REGION.neck && Math.abs(map.pos[i * 3 + 1] - neck.y) < 0.03);
    for (let k = 0; k <= 8; k++) {
      const a = Math.PI - (k / 8) * Math.PI * 0.62;                // from straight back round to the front side
      const want = [neck.x + sx * Math.sin(a), neck.z + Math.cos(a)];
      let best = -1, bd = -Infinity;
      for (const i of ring) {
        const dx = map.pos[i * 3] - neck.x, dz = map.pos[i * 3 + 2] - neck.z, l = Math.hypot(dx, dz) || 1;
        const dot = (dx / l) * (want[0] - neck.x) + (dz / l) * (want[1] - neck.z) - Math.abs(map.pos[i * 3 + 1] - neck.y) * 3;
        if (dot > bd) { bd = dot; best = i; }
      }
      if (best >= 0) rows.push([best, best, 1 - k / 8]);
    }
    const n = 18;
    for (let k = 0; k <= n; k++) {
      const h = 1 - depth * (k / n);
      const x = sx * 0.075 * (1 - (1 - h) / depth);
      const inner = frontAt(x, h), outer = frontAt(x + sx * W * 1.15, h);
      if (inner >= 0 && outer >= 0) rows.push([inner, outer, 0]);
    }
    return rows;
  };
  const idx: number[] = [];
  for (const sx of [1, -1]) {
    const rows = side(sx), base = pts.length / 3;
    rows.forEach(([a, b, lift], r) => {
      // at the back the band stands up the neck (inner edge low, outer edge W higher); in front it lies flat
      if (lift > 0) { push(a, 0.002, -0.006 * lift); push(b, 0.004, W * 0.8 * lift); }
      else { push(a, 0.001); push(b, 0.004); }
      uv.push(r / rows.length, 0, r / rows.length, 1);
    });
    for (let r = 0; r < rows.length - 1; r++) {
      const a = base + r * 2;
      if (sx > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  if (!idx.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skW, 4));
  geo.setIndex(idx); geo.computeVertexNormals();
  const mat = fabricMaterial(fabric); mat.side = THREE.DoubleSide;
  const m = new THREE.SkinnedMesh(geo, mat);
  m.name = `collar:eri:${t.id}`; m.castShadow = true; m.frustumCulled = false;
  m.bind(map.body.skeleton, map.body.bindMatrix);
  return m;
}

/**
 * Tailored lapel / front-opening piping trim (e.g. crimson edge piping on a charcoal blazer).
 * Traces the exact open-front boundary of the draped garment mesh on both left and right sides,
 * extruding a crisp 7.5 mm piping ribbon raised 1.6 mm along the garment normals. Inherits exact
 * skin weights and body/sculpt morph targets so it tracks every body archetype and pose seamlessly.
 */
function buildLapelTrim(
  map: BodyMap,
  garmentGeo: THREE.BufferGeometry,
  pos: Float32Array,
  nor: Float32Array,
  keep: number[],
  tris: number[],
  t: GarmentTemplate,
  trimColor: string,
  morphNames: string[],
  morphShapes: Float32Array[],
  morphWeights: number[],
): THREE.SkinnedMesh | null {
  const n = keep.length;
  if (n < 12) return null;

  // Identify open-boundary vertices on the garment mesh
  const edgeCnt = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  for (let k = 0; k < tris.length; k += 3) {
    for (let q = 0; q < 3; q++) {
      const e = key(tris[k + q], tris[k + (q + 1) % 3]);
      edgeCnt.set(e, (edgeCnt.get(e) ?? 0) + 1);
    }
  }
  const isBoundary = new Uint8Array(n);
  for (const [e, c] of edgeCnt) {
    if (c === 1) {
      isBoundary[Math.floor(e / 1e6)] = 1;
      isBoundary[e % 1e6] = 1;
    }
  }

  const chestZ = map.joints.upperChest?.z ?? 0;
  const openLim = Math.max(0.055, (t.cut.open ?? 0.065) * 1.65);
  const torsoMinH = (t.cut.torso?.[0] ?? 0.2) + 0.03;
  const leftVerts: number[] = [];
  const rightVerts: number[] = [];

  for (let j = 0; j < n; j++) {
    if (!isBoundary[j]) continue;
    const v = keep[j];
    if (map.region[v] !== REGION.torso) continue;
    const h = map.torsoH[v];
    if (h < torsoMinH || h > 0.99) continue;
    const x = pos[j * 3], z = pos[j * 3 + 2];
    if (z <= chestZ + 0.015) continue;
    if (Math.abs(x) > openLim) continue;
    if (x >= 0) leftVerts.push(j);
    else rightVerts.push(j);
  }

  // Bucket each side into clean monotonic height bins so the piping ribbon never zigzags across mesh triangles
  const buildSideChain = (verts: number[], sideSign: number): number[] => {
    if (verts.length < 4) return [];
    const sorted = [...verts].sort((a, b) => pos[a * 3 + 1] - pos[b * 3 + 1]);
    const yMin = pos[sorted[0] * 3 + 1];
    const yMax = pos[sorted[sorted.length - 1] * 3 + 1];
    const span = yMax - yMin;
    if (span < 0.08) return [];
    const bins = Math.max(10, Math.min(26, Math.round(span / 0.018)));
    const chain: number[] = [];
    for (let b = 0; b < bins; b++) {
      const b0 = yMin + (b / bins) * span;
      const b1 = yMin + ((b + 1) / bins) * span + 1e-4;
      let best = -1, bestAbsX = Infinity;
      for (const j of sorted) {
        const y = pos[j * 3 + 1];
        if (y < b0 || y > b1) continue;
        // Innermost vertex along the open front opening
        const ax = pos[j * 3] * sideSign;
        if (ax >= -0.004 && ax < bestAbsX) { bestAbsX = ax; best = j; }
      }
      if (best >= 0 && chain[chain.length - 1] !== best) chain.push(best);
    }
    return chain;
  };

  const chains = [
    { side: 1, verts: buildSideChain(leftVerts, 1) },
    { side: -1, verts: buildSideChain(rightVerts, -1) },
  ].filter((c) => c.verts.length >= 4);
  if (!chains.length) return null;

  const srcSi = garmentGeo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const srcSw = garmentGeo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  const totalRingPts = chains.reduce((acc, c) => acc + c.verts.length, 0);
  const outCount = totalRingPts * 2;
  const outPos = new Float32Array(outCount * 3);
  const outNor = new Float32Array(outCount * 3);
  const outUv = new Float32Array(outCount * 2);
  const outSi = srcSi ? new Uint16Array(outCount * 4) : null;
  const outSw = srcSw ? new Float32Array(outCount * 4) : null;
  const outMorphs = morphShapes.map(() => new Float32Array(outCount * 3));
  const outTris: number[] = [];

  const pipeW = 0.0075;
  const liftOut = 0.0018;
  const up = new THREE.Vector3(), nVec = new THREE.Vector3(), across = new THREE.Vector3();
  let vCursor = 0;

  for (const ch of chains) {
    const startIdx = vCursor;
    const len = ch.verts.length;
    for (let i = 0; i < len; i++) {
      const j = ch.verts[i];
      const jPrev = ch.verts[Math.max(0, i - 1)];
      const jNext = ch.verts[Math.min(len - 1, i + 1)];
      up.set(
        pos[jNext * 3] - pos[jPrev * 3],
        pos[jNext * 3 + 1] - pos[jPrev * 3 + 1],
        pos[jNext * 3 + 2] - pos[jPrev * 3 + 2],
      );
      if (up.lengthSq() < 1e-8) up.set(0, 1, 0);
      else up.normalize();
      nVec.set(nor[j * 3], nor[j * 3 + 1], nor[j * 3 + 2]);
      if (nVec.lengthSq() < 1e-8) nVec.set(0, 0, 1);
      else nVec.normalize();
      // Outward lateral vector along the garment fabric away from center opening
      across.crossVectors(nVec, up).normalize();
      if (across.x * ch.side < 0) across.negate();

      const bx = pos[j * 3] + nVec.x * liftOut;
      const by = pos[j * 3 + 1] + nVec.y * liftOut;
      const bz = pos[j * 3 + 2] + nVec.z * liftOut;
      const vFrac = i / Math.max(1, len - 1);

      for (let edgeSide = 0; edgeSide < 2; edgeSide++) {
        const wOff = edgeSide === 0 ? -0.0012 : pipeW;
        const idxOut = vCursor;
        outPos[idxOut * 3] = bx + across.x * wOff;
        outPos[idxOut * 3 + 1] = by + across.y * wOff;
        outPos[idxOut * 3 + 2] = bz + across.z * wOff;
        outNor[idxOut * 3] = nVec.x;
        outNor[idxOut * 3 + 1] = nVec.y;
        outNor[idxOut * 3 + 2] = nVec.z;
        outUv[idxOut * 2] = edgeSide;
        outUv[idxOut * 2 + 1] = vFrac;
        if (srcSi && srcSw && outSi && outSw) {
          for (let c = 0; c < 4; c++) {
            outSi[idxOut * 4 + c] = srcSi.array[j * 4 + c];
            outSw[idxOut * 4 + c] = srcSw.array[j * 4 + c];
          }
        }
        for (let m = 0; m < morphShapes.length; m++) {
          const srcM = morphShapes[m];
          const dstM = outMorphs[m];
          dstM[idxOut * 3] = srcM[j * 3];
          dstM[idxOut * 3 + 1] = srcM[j * 3 + 1];
          dstM[idxOut * 3 + 2] = srcM[j * 3 + 2];
        }
        vCursor++;
      }

      if (i < len - 1) {
        const a = startIdx + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        if (ch.side > 0) outTris.push(a, c, b, b, c, d);
        else outTris.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(outNor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  if (outSi && outSw) {
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(outSi, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(outSw, 4));
  }
  geo.morphAttributes.position = outMorphs.map((arr) => new THREE.BufferAttribute(arr, 3));
  geo.morphTargetsRelative = true;
  geo.setIndex(outTris);

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(trimColor),
    roughness: 0.56,
    metalness: 0.04,
    sheen: 0.45,
    sheenRoughness: 0.5,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.name = `trim:${t.id}`;
  mesh.morphTargetDictionary = Object.fromEntries(morphNames.map((k, i) => [k, i]));
  mesh.morphTargetInfluences = [...morphWeights];
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(map.body.skeleton, map.body.bindMatrix);
  return mesh;
}

/**
 * Folded 3D notched blazer lapels + single tailored waist button.
 * Built directly along the upper V-opening (`torsoH` 0.43..0.97) of the draped blazer mesh,
 * rising +3.6 mm proud with a crisp notched outer profile (`0 -> 34 mm -> notch -> 18 mm`) and
 * inheriting 100% of skin weights and `body_*`/`sculpt_*` morphs so they fit all 21 body archetypes.
 */
function buildBlazerLapels(
  map: BodyMap,
  garmentGeo: THREE.BufferGeometry,
  pos: Float32Array,
  nor: Float32Array,
  keep: number[],
  tris: number[],
  t: GarmentTemplate,
  fabric: FabricSpec,
  morphNames: string[],
  morphShapes: Float32Array[],
  morphWeights: number[],
): THREE.Group | null {
  const n = keep.length;
  if (n < 16) return null;

  const edgeCnt = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? a * 1e6 + b : b * 1e6 + a);
  for (let k = 0; k < tris.length; k += 3) {
    for (let q = 0; q < 3; q++) {
      const e = key(tris[k + q], tris[k + (q + 1) % 3]);
      edgeCnt.set(e, (edgeCnt.get(e) ?? 0) + 1);
    }
  }
  const isBoundary = new Uint8Array(n);
  for (const [e, c] of edgeCnt) {
    if (c === 1) {
      isBoundary[Math.floor(e / 1e6)] = 1;
      isBoundary[e % 1e6] = 1;
    }
  }

  const chestZ = map.joints.upperChest?.z ?? 0;
  const openLim = Math.max(0.06, (t.cut.open ?? 0.068) * 1.65);
  const leftVerts: number[] = [];
  const rightVerts: number[] = [];
  for (let j = 0; j < n; j++) {
    if (!isBoundary[j]) continue;
    const v = keep[j];
    if (map.region[v] !== REGION.torso) continue;
    const h = map.torsoH[v];
    if (h < 0.42 || h > 0.98) continue;
    const x = pos[j * 3], z = pos[j * 3 + 2];
    if (z <= chestZ + 0.018 || Math.abs(x) > openLim) continue;
    if (x >= 0) leftVerts.push(j);
    else rightVerts.push(j);
  }

  const buildChain = (verts: number[], sideSign: number): number[] => {
    if (verts.length < 4) return [];
    const sorted = [...verts].sort((a, b) => pos[a * 3 + 1] - pos[b * 3 + 1]);
    const yMin = pos[sorted[0] * 3 + 1], yMax = pos[sorted[sorted.length - 1] * 3 + 1];
    const span = yMax - yMin;
    if (span < 0.09) return [];
    const bins = 16;
    const chain: number[] = [];
    for (let b = 0; b < bins; b++) {
      const b0 = yMin + (b / bins) * span, b1 = yMin + ((b + 1) / bins) * span + 1e-4;
      let best = -1, bestAx = Infinity;
      for (const j of sorted) {
        const y = pos[j * 3 + 1];
        if (y < b0 || y > b1) continue;
        const ax = pos[j * 3] * sideSign;
        if (ax >= -0.004 && ax < bestAx) { bestAx = ax; best = j; }
      }
      if (best >= 0 && chain[chain.length - 1] !== best) chain.push(best);
    }
    return chain;
  };

  const chains = [
    { side: 1, verts: buildChain(leftVerts, 1) },
    { side: -1, verts: buildChain(rightVerts, -1) },
  ].filter((c) => c.verts.length >= 5);
  if (!chains.length) return null;

  const srcSi = garmentGeo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const srcSw = garmentGeo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  const totalPts = chains.reduce((s, c) => s + c.verts.length, 0);
  // 3 verts across each lapel row: inner crease (0 mm) -> mid puff (+3.8 mm) -> outer notched lapel edge (+2.2 mm)
  const outCount = totalPts * 3;
  const outPos = new Float32Array(outCount * 3);
  const outNor = new Float32Array(outCount * 3);
  const outUv = new Float32Array(outCount * 2);
  const outSi = srcSi ? new Uint16Array(outCount * 4) : null;
  const outSw = srcSw ? new Float32Array(outCount * 4) : null;
  const outMorphs = morphShapes.map(() => new Float32Array(outCount * 3));
  const outTris: number[] = [];

  const up = new THREE.Vector3(), nVec = new THREE.Vector3(), across = new THREE.Vector3();
  let vCursor = 0;

  for (const ch of chains) {
    const startIdx = vCursor;
    const len = ch.verts.length;
    for (let i = 0; i < len; i++) {
      const j = ch.verts[i];
      const jPrev = ch.verts[Math.max(0, i - 1)];
      const jNext = ch.verts[Math.min(len - 1, i + 1)];
      up.set(pos[jNext * 3] - pos[jPrev * 3], pos[jNext * 3 + 1] - pos[jPrev * 3 + 1], pos[jNext * 3 + 2] - pos[jPrev * 3 + 2]);
      if (up.lengthSq() < 1e-8) up.set(0, 1, 0); else up.normalize();
      nVec.set(nor[j * 3], nor[j * 3 + 1], nor[j * 3 + 2]);
      if (nVec.lengthSq() < 1e-8) nVec.set(0, 0, 1); else nVec.normalize();
      across.crossVectors(nVec, up).normalize();
      if (across.x * ch.side < 0) across.negate();

      // Tailored notched lapel width profile: tapers from 4 mm at waist button -> 34 mm peak at u=0.72 -> crisp notch -> 18 mm at collar
      const u = i / Math.max(1, len - 1);
      let lapelW: number;
      if (u < 0.72) {
        lapelW = 0.004 + 0.030 * Math.pow(u / 0.72, 0.78);
      } else if (u < 0.80) {
        // Subtle tailored step-notch indentation
        const nu = (u - 0.72) / 0.08;
        lapelW = 0.034 - 0.014 * Math.sin(nu * Math.PI);
      } else {
        const cu = (u - 0.80) / 0.20;
        lapelW = 0.026 * (1 - 0.35 * cu);
      }

      const bx = pos[j * 3], by = pos[j * 3 + 1], bz = pos[j * 3 + 2];
      const cols: ReadonlyArray<[number, number, number]> = [
        [0.0, 0.0012, 0.0],
        [lapelW * 0.52, 0.0040, 0.5],
        [lapelW, 0.0020, 1.0],
      ];
      for (const [wOff, lift, uvX] of cols) {
        const idxOut = vCursor;
        outPos[idxOut * 3] = bx + across.x * wOff + nVec.x * lift;
        outPos[idxOut * 3 + 1] = by + across.y * wOff + nVec.y * lift;
        outPos[idxOut * 3 + 2] = bz + across.z * wOff + nVec.z * lift;
        outNor[idxOut * 3] = nVec.x; outNor[idxOut * 3 + 1] = nVec.y; outNor[idxOut * 3 + 2] = nVec.z;
        outUv[idxOut * 2] = uvX; outUv[idxOut * 2 + 1] = u;
        if (srcSi && srcSw && outSi && outSw) {
          for (let c = 0; c < 4; c++) {
            outSi[idxOut * 4 + c] = srcSi.array[j * 4 + c];
            outSw[idxOut * 4 + c] = srcSw.array[j * 4 + c];
          }
        }
        for (let m = 0; m < morphShapes.length; m++) {
          outMorphs[m][idxOut * 3] = morphShapes[m][j * 3];
          outMorphs[m][idxOut * 3 + 1] = morphShapes[m][j * 3 + 1];
          outMorphs[m][idxOut * 3 + 2] = morphShapes[m][j * 3 + 2];
        }
        vCursor++;
      }

      if (i < len - 1) {
        const r0 = startIdx + i * 3, r1 = startIdx + (i + 1) * 3;
        if (ch.side > 0) {
          outTris.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1);
          outTris.push(r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
        } else {
          outTris.push(r0, r0 + 1, r1, r0 + 1, r1 + 1, r1);
          outTris.push(r0 + 1, r0 + 2, r1 + 1, r0 + 2, r1 + 2, r1 + 1);
        }
      }
    }
  }

  const grp = new THREE.Group();
  grp.name = `lapels:${t.id}`;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(outNor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  if (outSi && outSw) {
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(outSi, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(outSw, 4));
  }
  geo.morphAttributes.position = outMorphs.map((arr) => new THREE.BufferAttribute(arr, 3));
  geo.morphTargetsRelative = true;
  geo.setIndex(outTris);
  geo.computeVertexNormals();

  const lapelMat = fabricMaterial(fabric);
  lapelMat.side = THREE.DoubleSide;
  const lapelMesh = new THREE.SkinnedMesh(geo, lapelMat);
  lapelMesh.name = `lapel:${t.id}`;
  lapelMesh.morphTargetDictionary = Object.fromEntries(morphNames.map((k, i) => [k, i]));
  lapelMesh.morphTargetInfluences = [...morphWeights];
  lapelMesh.castShadow = true;
  lapelMesh.receiveShadow = true;
  lapelMesh.frustumCulled = false;
  lapelMesh.bind(map.body.skeleton, map.body.bindMatrix);
  grp.add(lapelMesh);

  // Tailored single waist button centered cleanly at the V-convergence (`ch.verts[0]`)
  const jBtn = chains[0].verts[0];
  const btnGeo = new THREE.CylinderGeometry(0.0085, 0.009, 0.0032, 16);
  btnGeo.rotateX(Math.PI / 2);
  btnGeo.translate(0, pos[jBtn * 3 + 1] + 0.004, pos[jBtn * 3 + 2] + 0.0045);
  const btnColor = new THREE.Color(fabric.color).multiplyScalar(0.55);
  const btnMat = new THREE.MeshStandardMaterial({ color: btnColor, roughness: 0.35, metalness: 0.15 });
  grp.add(rigid(map, btnGeo, 'spine', btnMat, `button:${t.id}`));

  return grp;
}
