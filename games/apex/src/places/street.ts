// The storefront street, drawn (docs/APEX_REAL_BUSINESSES_PLAN.md). The buildings come from the Playkit building kit; here they become as few
// draws as they can: brick (two kinds), glass, shop interiors and signs keep their own materials, and everything else (stone, painted
// wood, awnings, roofs, window frames) is one merged piece coloured per corner. Far off, one plain piece stands in for all of it.
import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, dot, float, floor, fract, max, min, mix, normalWorld, positionWorld, sin, smoothstep, step, vec3, vec4 } from 'three/tsl';
import { frameUniform as uniform } from '../../../../playkit/render/frameUniform';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildPart, type BuiltPart } from '../../../../playkit/parts/build';
import { archMaterialMaker, partTextureSets } from '../../../../playkit/parts/architecture';
import { primGeometry } from '../../../../playkit/parts/three';
import { linear, MATERIALS } from '../../../../playkit/parts/materials';
import { materialSet, type MaterialTier } from '../../../../playkit/materials/library';
import { SIGN_ASPECT, signRect } from '../../../../playkit/materials/signage';
import type { MeshPrim } from '../../../../playkit/parts/types';
import { frontOf, shopRecipe, type CityLot, type Slot } from './slots';

export interface ShopStreet {
  group: THREE.Group;
  /** each shop's door, for pins and prompts */
  doors: { id: string; x: number; y: number; z: number; yaw: number }[];
  stats: { shops: number; draws: number; triangles: number; ms: number };
  /** once a frame: near, far or hidden by distance; night 0..1 turns the signs and shops up */
  update(eye: { x: number; y: number; z: number }, night?: number): void;
  dispose(): void;
}

/** Beyond FAR the plain stand-in is drawn, beyond GONE nothing: low buildings that far off are behind the city. */
const FAR = 260, GONE = 1400, FOOTING = 1.8;
/* eslint-disable @typescript-eslint/no-explicit-any */
type N = any;

const OWN = new Set(['b_brick_red', 'b_brick_buff', 'b_glass', 'b_sign']);
/** The pictured bricks are larger than real ones: this many times more of them to a metre. */
const BRICKS: Record<string, number> = { b_brick_red: 1.8, b_brick_buff: 1.4 };
/** the top of the shop windows; glass above it belongs to the flats */
const SHOP_TOP = 3.7;
/** Average colours of the pictured surfaces, for the merged piece and the far stand-in. */
const FLAT: Record<string, number> = { b_brick_red: 0x8a4a3a, b_brick_buff: 0xb39a78, b_limestone: 0xb9b09c, b_roof: 0x4a4946, b_glass: 0x2a333a };
/** Sun-faded canvas reads darker than the kit's swatch in full light. */
const AWNING = 0.7;

interface Shop { slot: Slot; /** the building's place in the world */ M: THREE.Matrix4; width: number; face: number; seed: number }

/** The shop's sign: a lit box over the window, wide enough to read from the road. Front, top, bottom and ends; its picture is the shop's cell. */
function signBox(shop: Shop): THREE.BufferGeometry {
  const w = Math.min(4.6, shop.width * 0.56), h = w / SIGN_ASPECT, g = new THREE.BoxGeometry(w, h, 0.22), uv = g.getAttribute('uv'), n = g.getAttribute('normal');
  const [u0, vb, u1, vt] = signRect(shop.slot.shop);
  // the front shows the cell; the thin sides its painted edge
  for (let i = 0; i < uv.count; i++) { const front = n.getZ(i) > 0.5; uv.setXY(i, u0 + (u1 - u0) * (front ? uv.getX(i) : 0.004), vb + (vt - vb) * (front ? uv.getY(i) : 0.5)); }
  g.translate(0, 3.42 + h / 2, shop.face + 0.24); g.applyMatrix4(shop.M);
  return g;
}

function coloured(prim: MeshPrim, slot: Slot): THREE.BufferGeometry {
  const g = primGeometry(prim, THREE) as THREE.BufferGeometry;
  const own = prim.mat.startsWith('b_brick') ? null : prim.mat === 'b_shopfront' ? slot.paint : FLAT[prim.mat] ?? MATERIALS[prim.mat]?.color ?? 0x888888;
  const k = prim.mat.startsWith('b_canvas') ? AWNING : 1, [r, gr, b] = linear(own ?? slot.tint), n = prim.positions.length / 3, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { c[i * 3] = r * k; c[i * 3 + 1] = gr * k; c[i * 3 + 2] = b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const more = BRICKS[prim.mat];
  if (more) g.setAttribute('uv', new THREE.BufferAttribute(prim.uvs.map((v) => v * more), 2));
  return g;
}

/** Splits a piece into the triangles under the shop windows' top and those above. */
function splitAt(g: THREE.BufferGeometry, y: number): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
  const p = g.getAttribute('position'), ix = g.index!, low: number[] = [], high: number[] = [];
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i), b = ix.getX(i + 1), c = ix.getX(i + 2); ((p.getY(a) + p.getY(b) + p.getY(c)) / 3 < y ? low : high).push(a, b, c); }
  const part = (list: number[]) => { if (!list.length) return null; const q = g.clone(); q.setIndex(list); return q; };
  return [part(low), part(high)];
}

/**
 * The shop behind its window: a room worked out per pixel from where you look (floor, ceiling with light strips, side walls, stocked shelves
 * at the back), so it shifts as you walk past. No geometry and no pictures. `room` on each corner: the room's middle along the street,
 * half its width, its floor and a number of its own. All the shops face one way, so one pair of directions serves the street.
 */
function shopWindow(along: THREE.Vector3, inward: THREE.Vector3, origin: THREE.Vector3, night: N): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0x05070a, roughness: 0.06, metalness: 0 });
  const A = vec3(along.x, 0, along.z), I = vec3(inward.x, 0, inward.z), corner: N = attribute('room', 'vec4');
  // the shop's own number comes back whole: blended across a pane it wavers, and the goods would speckle. Below zero: a place to eat
  const room: N = vec4(corner.xyz, abs(corner.w).round()), eats: N = step(corner.w, 0);
  const rel: N = (positionWorld as N).sub(vec3(origin.x, origin.y, origin.z)), V: N = (positionWorld as N).sub(cameraPosition).normalize();
  const x: N = dot(rel, A).sub(room.x), y: N = (positionWorld as N).y.sub(room.z), vx: N = dot(V, A), vy: N = V.y, vz: N = max(dot(V, I), 0.02);
  const H = 3.5, D = 5.2, tz: N = float(D).div(vz);
  const safe = (v: N): N => max(abs(v), 0.0004), tx: N = room.y.sub(x.mul(vx.sign())).max(0).div(safe(vx)), ty: N = mix(y, float(H).sub(y), step(0, vy)).max(0).div(safe(vy));
  const t: N = min(tz, min(tx, ty)), px: N = x.add(vx.mul(t)), py: N = y.add(vy.mul(t)), pz: N = vz.mul(t);
  const back: N = step(tz, min(tx, ty)), side: N = step(tx, min(tz, ty)).mul(float(1).sub(back)), flat: N = float(1).sub(back).sub(side).clamp(0, 1), up: N = step(0, vy);
  const rnd = (v: N): N => fract(sin(v).mul(43758.5453));
  // shelves: rows of goods, each its own width, height and colour, on boards; the wall shows above them
  const across: N = mix(pz, px, back), row: N = floor(py.div(0.46)), inRow: N = fract(py.div(0.46)), item: N = floor(across.div(0.24).add(rnd(row.add(room.w)).mul(3))), h: N = rnd(item.mul(12.99).add(row.mul(78.2)).add(room.w.mul(7.7)));
  const goods: N = step(inRow, h.mul(0.45).add(0.36)).mul(step(0.1, inRow)), kinds: N = mix(mix(vec3(0.42, 0.16, 0.1), vec3(0.62, 0.5, 0.28), fract(h.mul(5.3))), mix(vec3(0.12, 0.24, 0.3), vec3(0.66, 0.62, 0.54), fract(h.mul(9.1))), step(0.5, fract(h.mul(3.7).add(room.w))));
  const wall: N = mix(vec3(0.56, 0.5, 0.4), vec3(0.42, 0.48, 0.46), rnd(room.w.mul(3.1))), board: N = vec3(0.2, 0.13, 0.08);
  const shelf: N = mix(mix(board.mul(0.55), kinds, goods), board, step(inRow, 0.1)), stock: N = mix(wall, shelf, step(py, 2.3).mul(mix(float(1), step(1.38, py), eats)));
  const plank: N = rnd(floor(px.div(0.16)).add(room.w)).mul(0.25).add(0.8), ground: N = vec3(0.3, 0.2, 0.12).mul(plank);
  const strip: N = smoothstep(0.16, 0.1, abs(fract(px.div(2.1)).sub(0.5)).mul(2.1)).mul(step(0.5, pz)), ceil: N = mix(vec3(0.5, 0.48, 0.44), vec3(4.2, 3.7, 2.9), strip);
  // a counter across the middle of the room, in front of the shelves
  const tc: N = float(2.7).div(vz), cy: N = y.add(vy.mul(tc)), cx: N = x.add(vx.mul(tc)), counter: N = step(cy, 1.02).mul(step(0, cy)).mul(step(abs(cx.sub(room.y.mul(0.25))), room.y.mul(mix(float(0.5), float(0.72), eats)))).mul(step(tc, t));
  let c: N = stock.mul(back.add(side.mul(0.8))).add(mix(ground, ceil, up).mul(flat));
  c = mix(c, mix(vec3(0.34, 0.22, 0.13), vec3(0.62, 0.55, 0.45), step(0.95, cy)), counter);
  // brighter under the lights near the front, dimmer at the back and in the corners
  const lit: N = float(1.05).sub(pz.div(D).mul(0.45)).mul(smoothstep(0, 0.5, room.y.sub(abs(px)).max(0)).mul(0.3).add(0.7));
  mat.emissiveNode = c.mul(lit).mul(vec3(1.06, 1, 0.86)).mul(mix(float(0.62), float(0.95), night)).mul(rnd(room.w.mul(1.7)).mul(0.3).add(0.8));
  mat.name = 'shop-window';
  return mat;
}

export async function buildShopStreet(o: {
  lots: Map<CityLot, Slot>;
  groundAt: (it: CityLot) => number;
  tier?: MaterialTier; envIntensity?: number; shadows?: boolean;
  /** hands the frame back between pieces of work */
  rest?: () => Promise<void>;
}): Promise<ShopStreet> {
  const t0 = performance.now(), rest = o.rest ?? (() => new Promise<void>((ok) => setTimeout(ok, 0)));
  const near = new Map<string, THREE.BufferGeometry[]>(), far: THREE.BufferGeometry[] = [], parts: BuiltPart[] = [], doors: ShopStreet['doors'] = [];
  const centre = new THREE.Vector3(), lots = [...o.lots], yaw = lots.length ? frontOf(lots[0][0]).yaw : 0, night = uniform(0);
  const along = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), inward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  for (const [it] of lots) { const f = frontOf(it); centre.add(new THREE.Vector3(f.x, o.groundAt(it), f.z)); }
  centre.divideScalar(Math.max(1, lots.length));
  const add = (key: string, g: THREE.BufferGeometry): void => { (near.get(key) ?? near.set(key, []).get(key)!).push(g); };
  for (const [it, slot] of lots) {
    const f = frontOf(it), part = buildPart(shopRecipe(slot, f), { tier: 'high' }), y = o.groundAt(it);
    parts.push(part);
    const M = new THREE.Matrix4().makeRotationY(f.yaw), back = new THREE.Vector3(0, 0, -part.bounds.max[2]).applyMatrix4(M);
    // the wall's face, not the cornice's, stands on the footprint's front edge
    const lip = part.bounds.max[2] - f.depth / 2;
    M.setPosition(f.x + back.x + Math.sin(f.yaw) * lip, y, f.z + back.z + Math.cos(f.yaw) * lip);
    const shop: Shop = { slot, M, width: f.width, face: f.depth / 2, seed: slot.shop };
    for (const prim of part.lods[0].prims) {
      if (prim.mat === 'b_sign') continue;                      // the kit's board is too small to read from the road
      const g = coloured(prim, slot);
      if (prim.mat === 'b_glass' || prim.mat === 'b_shop_interior') {
        const [low, high] = prim.mat === 'b_glass' ? splitAt(g, SHOP_TOP) : [g, null];
        if (high) add('b_glass', high.applyMatrix4(M));
        if (low) {
          const n = low.getAttribute('position').count, room = new Float32Array(n * 4), mid = (f.x - centre.x) * along.x + (f.z - centre.z) * along.z;
          for (let i = 0; i < n; i++) room.set([mid, f.width / 2 - 0.35, y, (slot.shop + 1) * (slot.eats ? -1 : 1)], i * 4);
          low.setAttribute('room', new THREE.BufferAttribute(room, 4)); add('window', low.applyMatrix4(M));
        }
      } else add(OWN.has(prim.mat) ? prim.mat : 'plain', g.applyMatrix4(M));
    }
    add('b_sign', signBox(shop));
    // a footing under the whole building, so a lot that falls away behind the shop shows stone and not a gap
    const foot = new THREE.BoxGeometry(f.width - 0.1, FOOTING, f.depth - 0.1), fc = linear(0x6f6a60), n = foot.getAttribute('position').count;
    foot.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => fc[i % 3]), 3));
    add('plain', foot.translate(0, 0.05 - FOOTING / 2, 0).applyMatrix4(M));
    for (const prim of part.lods[Math.min(2, part.lods.length - 1)].prims) {
      const g = coloured(prim, slot).applyMatrix4(M);
      if (prim.mat.startsWith('b_brick')) {                      // no picture out here: the brick's average colour under the wash
        const c = g.getAttribute('color'), a = linear(FLAT[prim.mat]);
        for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * a[0], c.getY(i) * a[1], c.getZ(i) * a[2]);
      }
      far.push(g);
    }
    doors.push({ id: slot.id, x: f.x, y, z: f.z, yaw: f.yaw });
    await rest();
  }

  const make = archMaterialMaker(await materialSet(partTextureSets(parts).filter((t) => t === 'brick_red' || t === 'brick_buff' || t === 'glass'), o.tier ?? 'high'), { envMapIntensity: o.envIntensity });
  const plain = new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0 });
  // a little darker at the foot and under ledges, where stone and paint pick up the street
  const foot: N = (positionWorld as N).y.sub(centre.y).div(2.2).clamp(0, 1).mul(0.16).add(0.84), under: N = (normalWorld as N).y.clamp(-1, 0).mul(0.3).add(1);
  plain.colorNode = vec3(attribute('color', 'vec3') as N).mul(foot).mul(under); plain.name = 'shop-plain';
  if (o.envIntensity !== undefined) plain.envMapIntensity = o.envIntensity;

  const group = new THREE.Group(); group.name = 'apex-shop-street';
  const nearG = new THREE.Group(), mats: THREE.Material[] = [plain]; nearG.name = 'shops-near';
  let triangles = 0;
  const mesh = (list: THREE.BufferGeometry[], mat: THREE.Material, name: string, casts: boolean): THREE.Mesh => {
    const g = mergeGeometries(list, false)!; for (const x of list) x.dispose();
    // kept near its own centre: the city's coordinates are thousands of metres, too coarse for a window frame
    g.translate(-centre.x, -centre.y, -centre.z); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = name; m.position.copy(centre); m.updateMatrix(); m.matrixAutoUpdate = false;
    m.castShadow = casts && o.shadows !== false; m.receiveShadow = true;
    return m;
  };
  for (const [key, list] of near) {
    let mat: THREE.Material = plain;
    if (key === 'window') { mat = shopWindow(along, inward, centre, night); mats.push(mat); if (o.envIntensity !== undefined) (mat as N).envMapIntensity = o.envIntensity; }
    else if (key !== 'plain') {
      mat = make(MATERIALS[key]); mats.push(mat);
      if (key.startsWith('b_brick')) (mat as N).colorNode = (mat as N).colorNode.mul(vec3(attribute('color', 'vec3') as N));
      if (key === 'b_glass') (mat as N).emissiveNode = (mat as N).emissiveNode.mul(mix(float(1), float(0.08), night));      // no noon sky in the panes after dark
      if (key === 'b_sign') (mat as N).emissiveNode = (mat as N).colorNode.mul(mix(float(0.12), float(1.1), night));
    }
    const m = mesh(list, mat, `shops-${key}`, key === 'plain' || key.startsWith('b_brick'));
    triangles += m.geometry.index!.count / 3; nearG.add(m);
    await rest();
  }
  const farM = mesh(far, plain, 'shops-far', false); farM.visible = false;
  group.add(nearG, farM);
  group.traverse((q) => { q.matrixWorldAutoUpdate = true; });
  return {
    group, doors, stats: { shops: lots.length, draws: nearG.children.length, triangles, ms: Math.round(performance.now() - t0) },
    update(eye, k = 0) {
      night.value = k;
      const d = Math.hypot(eye.x - centre.x, eye.y - centre.y, eye.z - centre.z);
      nearG.visible = d < FAR; farM.visible = !nearG.visible && d < GONE;
    },
    dispose() { group.removeFromParent(); group.traverse((q) => (q as THREE.Mesh).geometry?.dispose()); for (const m of mats) m.dispose(); },
  };
}
