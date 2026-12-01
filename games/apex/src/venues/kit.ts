import * as THREE from 'three';
import { DetailBatch } from '../detailBatch';

// Materials and small builders shared by the venues. Textures are the small JPGs in /games/apex/tex (the 10 MB PNG sets are not worth the download here);
// every material is shared, so each venue costs a handful of draws (canon: batch, share materials).

const TEX = '/games/apex/tex/';
const loader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
function tex(name: string, color = true): THREE.Texture {
  let t = texCache.get(name);
  if (!t) {
    t = loader.load(TEX + name);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    texCache.set(name, t);
  }
  return t;
}

let mats: Record<string, THREE.MeshStandardMaterial> | null = null;
/** the venue materials (built once): ribbons carry UVs in metres / tile, vertex colours tint them */
export function venueMats(): Record<'asphalt' | 'apron' | 'dirt' | 'mud' | 'sand' | 'concrete' | 'paint' | 'wall' | 'steel' | 'roof' | 'glass' | 'grass', THREE.MeshStandardMaterial> {
  if (mats) return mats as ReturnType<typeof venueMats>;
  const m = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial(o);
  mats = {
    asphalt: m({ map: tex('venue_asphalt.jpg'), color: 0xffffff, roughness: 0.86, vertexColors: true }),   // venue_*: neutral-toned copies (tools/make_venue_textures.py)
    apron: m({ map: tex('concrete.jpg'), color: 0xb8b8b2, roughness: 0.9, vertexColors: true }),
    dirt: m({ map: tex('venue_dirt.jpg'), color: 0xffffff, roughness: 0.97, vertexColors: true }),
    mud: m({ map: tex('mud.jpg'), color: 0xe0c8a8, roughness: 0.95, vertexColors: true }),          // churned, matte: a wet sheen read as a glowing plane at golden hour
    sand: m({ map: tex('venue_sand.jpg'), color: 0xffffff, roughness: 0.98, vertexColors: true }),
    concrete: m({ map: tex('concrete.jpg'), color: 0xd8d8d2, roughness: 0.88 }),
    paint: m({ color: 0xffffff, roughness: 0.7, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    wall: m({ color: 0xeeeeea, roughness: 0.6, vertexColors: true }),
    steel: m({ color: 0x8a939a, roughness: 0.45, metalness: 0.7 }),
    roof: m({ color: 0xd9dde0, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide }),
    glass: m({ color: 0x223040, roughness: 0.08, metalness: 0.6, emissive: 0x0a1220 }),
    grass: m({ color: 0x5f7d3a, roughness: 0.95, vertexColors: true }),
  };
  return mats as ReturnType<typeof venueMats>;
}

/** an indexed mesh builder for ribbons and strips: rows of vertices across a path, quads between neighbouring rows and columns */
export class Strip {
  readonly pos: number[] = []; readonly uv: number[] = []; readonly col: number[] = []; readonly idx: number[] = [];
  /** add one row of vertices; returns its first index */
  row(pts: { x: number; y: number; z: number; u: number; v: number; c?: number }[]): number {
    const base = this.pos.length / 3;
    for (const p of pts) {
      this.pos.push(p.x, p.y, p.z); this.uv.push(p.u, p.v);
      const c = new THREE.Color(p.c ?? 0xffffff); this.col.push(c.r, c.g, c.b);
    }
    return base;
  }
  /** join row a to row b (same column count) */
  join(a: number, b: number, cols: number, flip = false): void {
    for (let k = 0; k < cols - 1; k++) {
      const p = a + k, q = a + k + 1, r = b + k, s = b + k + 1;
      if (flip) this.idx.push(p, q, r, q, s, r); else this.idx.push(p, r, q, q, r, s);
    }
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, color = 0xffffff, uvScale = 1): void {
    const base = this.pos.length / 3, cc = new THREE.Color(color);
    for (const [p, u, v] of [[a, 0, 0], [b, 1, 0], [c, 1, 1], [d, 0, 1]] as [THREE.Vector3, number, number][]) { this.pos.push(p.x, p.y, p.z); this.uv.push(u * uvScale * a.distanceTo(b) / 4, v * uvScale * b.distanceTo(c) / 4); this.col.push(cc.r, cc.g, cc.b); }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  mesh(mat: THREE.Material, name: string): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.name = name; m.receiveShadow = true;
    return m;
  }
}

/** a stepped concrete grandstand (no per-seat geometry: blocks of seat colour and seated crowd every few metres), its back wall, a cantilever roof and light masts.
 *  Local frame: the front row runs along x at z = 0 facing -z (towards the action), rows step up and back towards +z. */
export function standBlock(kit: DetailBatch, length: number, rows: number, opts: { roof?: boolean; crowd?: number; seat?: number[]; seed?: number } = {}): { depth: number; height: number } {
  const rise = 0.55, tread = 0.9, depth = rows * tread + 1.2, height = rows * rise + 1.2;
  const seats = opts.seat ?? [0x2b4f8c, 0x2b4f8c, 0xc23a2b, 0xdedede];
  let seed = opts.seed ?? 7;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const crowd = opts.crowd ?? 0.55;
  const people = [0xd9c3a5, 0x3b3b46, 0xb43a32, 0x2d5a8a, 0xe8e2d0, 0x6f8f4a, 0xe0b43a, 0x1e1e22];
  const block = 4.2;
  for (let r = 0; r < rows; r++) {
    const y = 0.6 + r * rise, z = 0.5 + r * tread;
    kit.box(0, y / 2, z, length, y, tread, 0x9c9c96);                                      // the concrete tier (solid to the ground)
    for (let x = -length / 2 + block / 2; x < length / 2; x += block) {
      if (Math.abs(x) < 1.2 || Math.abs(Math.abs(x) - length / 3) < 1.0) continue;          // aisles
      const sec = Math.floor((x + length / 2) / 24);
      kit.box(x, y + 0.22, z + 0.12, block - 0.25, 0.44, 0.5, seats[(sec + (r >> 3)) % seats.length]);
      if (rnd() < crowd) kit.box(x, y + 0.75, z + 0.05, block - 0.6, 0.62, 0.45, people[Math.floor(rnd() * people.length)]);
    }
  }
  kit.box(0, height / 2 + 0.6, depth + 0.2, length + 0.4, height + 1.2, 0.4, 0x8f918c);             // the back wall
  for (const s of [-1, 1]) kit.box(s * (length / 2 + 0.2), height / 2 + 0.3, depth / 2, 0.4, height + 0.6, depth + 0.4, 0x8f918c);
  kit.box(0, 0.5, -0.4, length, 1.0, 0.3, 0xb5b5ae);                                            // the front parapet
  if (opts.roof !== false) {
    const roofY = height + 4.5;
    for (let x = -length / 2; x <= length / 2 + 0.01; x += 12) {
      kit.beam([x, 0, depth + 0.6], [x, roofY, depth + 0.6], 0.5, 0x5b636b);
      kit.beam([x, roofY, depth + 0.6], [x, roofY - 0.8, -1.5], 0.35, 0x5b636b);
    }
    kit.box(0, roofY - 0.3, depth / 2 - 0.5, length + 2, 0.25, depth + 3, 0xc4c9cc, 1);
  }
  return { depth, height };
}

/** a lattice light mast with a lamp head (emissive), base at the origin */
export function lightMast(kit: DetailBatch, h: number, faceYaw: number): void {
  kit.beam([0, 0, 0], [0, h, 0], 0.6, 0x6b7379);
  const c = Math.cos(faceYaw), s = Math.sin(faceYaw);
  kit.box(0, h + 1.4, 0, 6, 2.8, 0.6, 0x2a2f35, 0, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), faceYaw));
  for (let i = -2; i <= 2; i++) for (const y of [h + 0.7, h + 2.1]) kit.box(i * 1.1 * c, y, -i * 1.1 * s, 0.8, 0.8, 0.2, 0xfff4d6, 1, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), faceYaw));
}

/** a sign board with text drawn on a canvas (one material per sign; venues have only a few) */
export function signBoard(text: string, w: number, h: number, bg = '#14001c', fg = '#ffffff', accent = '#ff2d9a'): THREE.Mesh {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = Math.max(64, Math.round(1024 * h / w));
  const g = cv.getContext('2d')!;
  g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = accent; g.fillRect(0, cv.height - Math.max(6, cv.height * 0.08), cv.width, Math.max(6, cv.height * 0.08));
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = cv.height * 0.62; g.font = `800 ${size}px Outfit, Arial, sans-serif`;
  while (g.measureText(text).width > cv.width * 0.92 && size > 10) { size *= 0.92; g.font = `800 ${size}px Outfit, Arial, sans-serif`; }
  g.fillText(text, cv.width / 2, cv.height * 0.47);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  // two faces back to back, so the sign reads the right way round from both sides (one double-sided plane shows its text mirrored from behind)
  const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.35 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); back.rotation.y = Math.PI; back.position.z = -0.02; mesh.add(back);
  mesh.name = 'sign:' + text;
  return mesh;
}

/** place a DetailBatch frame at (x, y, z) facing yaw (the batch's local +z turns to (sin yaw, cos yaw)) */
export function frameAt(kit: DetailBatch, x: number, y: number, z: number, yaw: number): void {
  kit.frame(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
}
