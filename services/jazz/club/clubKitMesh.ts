// The Blue Lantern rooms as three.js meshes, for whoever draws them: the channel's stage (WebGL, clubRoom.ts) and Apex (WebGPU). Geometry comes from the shared
// model (clubKit.ts); the light, the reflections and the drawn surfaces are the files tools/club wrote to public/venues/blue-lantern.

import * as THREE from 'three';
import { CLUB_LM, CLUB_TILE, type ClubKit, type ClubMat } from './clubKit';

/** Where the baked rooms and their surfaces are served from (the site's own public folder: the game reads the same files). */
export const CLUB_ASSETS = '/venues/blue-lantern';

/** How far up each room's house lights are. The bake is of the fixtures at one setting; light adds up in proportion, so turning them up is a multiplication
 *  (of the light map and of the reflections alike). The tall rooms need more of it to read on a screen. */
export const CLUB_HOUSE_GAIN: Record<string, number> = { 'blue-cellar': 1.5, 'crescent-dance-hall': 1.6, 'starlight-ballroom': 2.4, 'marquee-theatre': 2.4 };

export interface ClubBaked {
  /** rows of the light map the pictures hold (the model's light-map v is scaled to it) */
  rows: number;
  /** what full white means in each picture, as radiance off a white surface */
  lightRange: number; stageRange: number; envRange: number;
  /** where the reflections were seen from */
  eye: [number, number, number];
  /** what each surface receives from the house's own fixtures / from the stage spots (uv1) */
  light: THREE.Texture; stage: THREE.Texture | null;
  /** the room all round, from `eye` (2:1) */
  env: THREE.Texture;
}

/** One geometry a surface: position, normal, uv (in repeats of its drawn picture), uv1 (its place in the light map). */
export function clubGeometries(kit: ClubKit, rows: number = CLUB_LM): Partial<Record<ClubMat, THREE.BufferGeometry>> {
  const out: Partial<Record<ClubMat, THREE.BufferGeometry>> = {};
  for (const name of Object.keys(kit.mats) as ClubMat[]) {
    const m = kit.mats[name]; if (!m.idx.length) continue;
    const g = new THREE.BufferGeometry(), [tu, tv] = CLUB_TILE[name], n = m.pos.length / 3, uv = new Float32Array(n * 2), uv1 = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { uv[i * 2] = m.uv[i * 2] / (tu || 1); uv[i * 2 + 1] = m.uv[i * 2 + 1] / (tv || 1); uv1[i * 2] = m.luv[i * 2]; uv1[i * 2 + 1] = (m.luv[i * 2 + 1] * CLUB_LM) / rows; }
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(m.idx, 1) : new THREE.Uint16BufferAttribute(m.idx, 1)); g.computeBoundingSphere(); g.computeBoundingBox();
    out[name] = g;
  }
  return out;
}

const loader = new THREE.TextureLoader();
function picture(url: string, srgb: boolean, repeat: boolean): Promise<THREE.Texture> {
  return loader.loadAsync(url).then((t) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    if (!repeat) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    return t;
  });
}

/** A room's baked light and reflections, or null when they are missing or were baked from another shape of the room (the hash). */
export async function loadClubBaked(id: string, hash: string, opts: { stage?: boolean; base?: string } = {}): Promise<ClubBaked | null> {
  const base = `${opts.base ?? CLUB_ASSETS}/${id}`;
  try {
    const info = await (await fetch(`${base}/room.json`)).json() as { hash: string; rows: number; lightRange: number; stageRange: number; envRange: number; eye: [number, number, number] };
    if (info.hash !== hash) { console.warn(`[club] ${id}: the baked light is of an older model (${info.hash} against ${hash}); rebake with tools/club`); return null; }
    const [light, stage, env] = await Promise.all([picture(`${base}/light.webp`, true, false), opts.stage ? picture(`${base}/stage.webp`, true, false) : null, picture(`${base}/env.webp`, true, false)]);
    light.channel = 1; if (stage) stage.channel = 1;
    env.mapping = THREE.EquirectangularReflectionMapping; env.wrapS = THREE.RepeatWrapping; env.generateMipmaps = true; env.minFilter = THREE.LinearMipmapLinearFilter;   // the game blurs it by level for rough surfaces
    const g = CLUB_HOUSE_GAIN[id] ?? 1;
    return { rows: info.rows, lightRange: info.lightRange * g, stageRange: info.stageRange, envRange: info.envRange * g, eye: info.eye, light, stage, env };
  } catch (e) { console.warn(`[club] ${id}: no baked light`, e); return null; }
}

const surfaces = new Map<string, Promise<{ a: THREE.Texture; n: THREE.Texture }>>();
/** A drawn surface: colour, and normal (x, y in red and green) with roughness in blue. Shared by every room. */
export function loadClubSurface(name: ClubMat, base: string = CLUB_ASSETS): Promise<{ a: THREE.Texture; n: THREE.Texture }> {
  const key = `${base}/${name}`; let p = surfaces.get(key);
  if (!p) {
    const tiled = CLUB_TILE[name][0] > 0;
    p = Promise.all([picture(`${base}/tex/${name}_a.webp`, true, true), picture(`${base}/tex/${name}_n.webp`, false, true)]).then(([a, n]) => {
      if (!tiled) { a.wrapS = a.wrapT = n.wrapS = n.wrapT = THREE.ClampToEdgeWrapping; } else if (!CLUB_TILE[name][1]) { a.wrapT = n.wrapT = THREE.ClampToEdgeWrapping; }
      if (name === 'poster') a.flipY = n.flipY = false;                       // its places on the sheet are counted from the top left: the prints hung upside down
      a.anisotropy = n.anisotropy = 8; return { a, n };
    });
    surfaces.set(key, p);
  }
  return p;
}

// ---------- what is repeated in a room: the chairs and the people in them (the channel and the game draw the same ones) ----------
/** A seated patron, merged: hips, torso, shoulders, head. Origin at the floor under the seat. */
export function clubPatronGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) => {
    g.rotateX(rx);
    g.translate(x, y, z);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  add(new THREE.CapsuleGeometry(0.17, 0.34, 3, 10), 0, 0.82, 0, -0.08);
  add(new THREE.BoxGeometry(0.42, 0.14, 0.24), 0, 1.06, 0);
  add(new THREE.SphereGeometry(0.105, 12, 10), 0, 1.3, 0.02);
  add(new THREE.BoxGeometry(0.34, 0.14, 0.42), 0, 0.5, 0.12);
  add(new THREE.CylinderGeometry(0.06, 0.05, 0.46, 6), 0.09, 0.23, 0.32);
  add(new THREE.CylinderGeometry(0.06, 0.05, 0.46, 6), -0.09, 0.23, 0.32);
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const merged = mergeClubParts(parts);
  merged.computeVertexNormals();
  return merged;
}

/** A deco side chair: round seat, fan back, four legs. Origin on the floor. */
export function clubChairGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) => {
    g.rotateX(rx);
    g.translate(x, y, z);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  add(new THREE.CylinderGeometry(0.21, 0.2, 0.06, 16), 0, 0.46, 0);
  // the back: a curved panel standing on two posts, a rolled rail along its top
  const span = 1.9, t0 = Math.PI - span / 2, inner = new THREE.CylinderGeometry(0.212, 0.198, 0.3, 14, 1, true, t0, span), outer = new THREE.CylinderGeometry(0.23, 0.216, 0.3, 14, 1, true, t0, span);
  const ix = inner.getIndex()!, nn = inner.getAttribute('normal');
  for (let i = 0; i < ix.count; i += 3) { const v = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, v); }
  for (let i = 0; i < nn.count; i++) nn.setXYZ(i, -nn.getX(i), -nn.getY(i), -nn.getZ(i));
  add(inner, 0, 0.75, 0); add(outer, 0, 0.75, 0);
  add(new THREE.TorusGeometry(0.221, 0.013, 6, 14, span).rotateZ(-Math.PI / 2 - span / 2).rotateX(Math.PI / 2).rotateY(Math.PI), 0, 0.9, 0);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.011, 0.011, 0.42, 6), Math.sin(Math.PI + s * span * 0.42) * 0.214, 0.68, Math.cos(Math.PI + s * span * 0.42) * 0.214);
  for (const [x, z] of [[0.14, 0.14], [-0.14, 0.14], [0.14, -0.14], [-0.14, -0.14]]) add(new THREE.CylinderGeometry(0.014, 0.012, 0.45, 5), x, 0.225, z);
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return mergeClubParts(parts);
}

/** Join plain position + normal geometries into one. */
export function mergeClubParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let count = 0;
  for (const p of parts) count += p.getAttribute('position').count;
  const pos = new Float32Array(count * 3);
  const nrm = new Float32Array(count * 3);
  let o = 0;
  for (const p of parts) {
    if (!p.getAttribute('normal')) p.computeVertexNormals();
    pos.set(p.getAttribute('position').array as Float32Array, o * 3);
    nrm.set(p.getAttribute('normal').array as Float32Array, o * 3);
    o += p.getAttribute('position').count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.computeBoundingSphere();
  return g;
}
