// The Blue Lantern Pool Room round the table: the traced model, what stands about in it, and the band on the stand beyond the arch.
import * as THREE from 'three';
import { musicianPace } from '../../../services/opus/orchestraAvatarCast';
import * as GPU from 'three/webgpu';
import { attribute, clamp, dot, float, mix, max, normalWorld, normalize, positionGeometry, positionWorld, cameraPosition, pow, reflect, step, texture as tex, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl';
import { CLUB_EMITTERS, type ClubMat } from '../../../services/jazz/club/clubKit';
import { clubChairGeometry, clubGeometries, loadClubSurface } from '../../../services/jazz/club/clubKitMesh';
import { POOL_LOUNGE, POOL_ROOM as P, poolTints } from '../../../services/jazz/club/poolRoomKit';
import { GLOW, METAL, RELIEF, ROUGH } from '../../apex/src/musicVenues/clubInterior';
import type { ClubBand } from '../../apex/src/musicVenues/clubBand';
import { ClubSound } from '../../apex/src/musicVenues/clubSound';
import type { PoolLight } from './light3d';
import { buildTable, walnut } from './table3d';
import type { TableShape } from '../../../playkit/physics/billiards';
import { ballShape, ballSkin } from './balls3d';
/* eslint-disable @typescript-eslint/no-explicit-any */

/** used and cared for: how much of the wear each surface shows */
const GRIME: Partial<Record<ClubMat, number>> = { brick: 0.55, boards: 0.5, darkWood: 0.4, brass: 0.35, felt: 0.12, slate: 0.05, mirror: 0.08, velvet: 0.15 };

/** Build every shader before it is needed: one of each material, eight side by side, whether or not it is in view; then everything else, which finds them ready. */
export async function warmAll(r: GPU.WebGPURenderer, root: THREE.Object3D, eye: THREE.Camera, scene: THREE.Scene): Promise<void> {
  const first = new Map<unknown, THREE.Object3D>(); root.traverseVisible((o) => { const m = (o as THREE.Mesh).material; if (m) for (const k of Array.isArray(m) ? m : [m]) if (!first.has(k)) first.set(k, o); }); const line = [...new Set(first.values())];
  const one = (o: THREE.Object3D): Promise<unknown> => { const kids = o.children, cull = o.frustumCulled; o.children = []; o.frustumCulled = false; const p = r.compileAsync(o, eye, scene); o.children = kids; o.frustumCulled = cull; return p.catch(() => 0); };
  await Promise.all(Array.from({ length: 8 }, async () => { for (let o = line.pop(); o; o = line.pop()) await one(o); })); await r.compileAsync(root, eye, scene).catch(() => 0);
}

/** The board on the wall: tonight's score in chalk. */
function chalkboard(names: [string, string] | null = null, score: [number, number] = [13, 9], race = 0, old?: THREE.CanvasTexture): THREE.CanvasTexture {
  const c = (old?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas'); c.width = 1024; c.height = 648; const g = c.getContext('2d')!; g.fillStyle = '#20282a'; g.fillRect(0, 0, 1024, 648); let s = 7; const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(220,226,222,${0.015 + r() * 0.035})`; g.lineWidth = 20 + r() * 60; g.beginPath(); const x = r() * 1024, y = r() * 648; g.moveTo(x, y); g.quadraticCurveTo(x + 120, y - 60 + r() * 120, x + (r() - 0.3) * 420, y + (r() - 0.5) * 160); g.stroke(); }
  const word = (t: string, x: number, y: number, px: number, a: CanvasTextAlign = 'left', col = 'rgba(238,238,228,.86)'): void => { g.font = `italic 600 ${px}px "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive`; g.textAlign = a; g.fillStyle = col; g.fillText(t, x, y); };
  word('Blue Lantern', 512, 92, 66, 'center', 'rgba(150,190,240,.9)'); word('House table', 512, 152, 38, 'center'); g.strokeStyle = 'rgba(235,235,225,.7)'; g.lineWidth = 4; g.beginPath(); g.moveTo(70, 182); g.lineTo(954, 178); g.moveTo(512, 200); g.lineTo(509, 520); g.stroke();
  if (names) { word(names[0], 290, 262, 58, 'center'); word(names[1], 734, 262, 58, 'center'); } for (const [x, n] of names ? [[names ? 210 : 90, score[0]], [654, score[1]]] : [[90, 13], [560, 9]]) for (let i = 0; i < n; i++) { const k = i % 5, q = Math.floor(i / 5), X = x + (q % 3) * 128, Y = (names ? 330 : 230) + Math.floor(q / 3) * 110; g.lineWidth = 6; g.beginPath(); if (k < 4) { g.moveTo(X + k * 22, Y); g.lineTo(X + k * 22 - 3 + r() * 5, Y + 74); } else { g.moveTo(X - 14, Y + 62); g.lineTo(X + 82, Y + 10); } g.stroke(); }
  word(names && race > 1 ? `First to ${race}` : 'Winner stays on', 512, 604, 46, 'center', 'rgba(244,214,140,.9)'); g.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.28})`; g.fillRect(r() * 1024, r() * 648, 2, 2); } g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#1b2224'; g.fillRect(0, 0, 1024, 648);
  if (old) { old.needsUpdate = true; return old; } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false; return t;
}

/** The band as a picture hung across the front of the stand. Nine players are 550 things to draw, too many for every frame beside a moving table: they are drawn a slice a frame into
 *  a picture as this eye saw them, and the picture is laid back over the same lines of sight, so it stays in place while you turn. */
class BandPicture {
  readonly scene = new THREE.Scene(); readonly sheet: THREE.Mesh; private rt = [0, 1].map(() => new THREE.RenderTarget(8, 8, { type: THREE.HalfFloatType, samples: 4 })); private back = 0; private step = 0; private cam = new THREE.PerspectiveCamera(); private seenFrom = uniform(new THREE.Matrix4()); private node: any; slices = 2; private any = uniform(0);
  constructor(hall: THREE.Object3D, readonly holder = new THREE.Group()) {
    hall.updateMatrixWorld(true); holder.matrixAutoUpdate = false; holder.matrix.copy(hall.matrixWorld); this.scene.add(holder);
    const clip = (this.seenFrom as any).mul(vec4(positionWorld as any, 1)), at = clip.xy.div(clip.w).mul(vec2(0.5, -0.5)).add(0.5), inside = step(0.001, at.x).mul(step(at.x, 0.999)).mul(step(0.001, at.y)).mul(step(at.y, 0.999)), m = new GPU.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }); m.fog = false;
    this.node = tex(this.rt[1].texture, at); m.colorNode = this.node.rgb.div(max(this.node.a, 0.004)); m.opacityNode = this.node.a.mul(inside).mul(this.any); this.sheet = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 4.1), m); this.sheet.position.set(0, 2.35, 0.05); this.sheet.renderOrder = -1; hall.add(this.sheet);
  }
  async warm(r: GPU.WebGPURenderer, o: THREE.Object3D, eye: THREE.Camera): Promise<unknown> {
    // a musician's pictures (skin, hair, cloth) go to the graphics card one a frame: together, in the frame that first showed them, they held the table for 1.7 s
    const pics = new Set<THREE.Texture>(); o.traverse((q) => { const m = (q as THREE.Mesh).material; for (const k of Array.isArray(m) ? m : m ? [m] : []) for (const v of Object.values(k)) if ((v as THREE.Texture | null)?.isTexture && (v as THREE.Texture).version) pics.add(v as THREE.Texture); });
    for (const p of pics) { await new Promise((done) => requestAnimationFrame(done)); r.initTexture(p); }
    r.setRenderTarget(this.rt[0]); const p = r.compileAsync(o, eye, this.scene); r.setRenderTarget(null); return p;
  }
  /** One frame's share of the work: first everybody moves, then they are drawn a slice at a time, then the new picture is shown. */
  turn(r: GPU.WebGPURenderer, eye: THREE.PerspectiveCamera, move: () => void): void {
    if (!this.step) { move(); const c = r.getDrawingBufferSize(new THREE.Vector2()); this.rt[this.back].setSize(c.x, c.y); this.cam.copy(eye, false); this.cam.updateMatrixWorld(true); const all: THREE.Object3D[] = []; this.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite) all.push(o); else if ((o as THREE.Light).isLight) o.layers.enableAll(); }); all.forEach((o, i) => o.layers.set(1 + Math.floor((i * this.slices) / all.length))); this.step = 1; return; }
    this.cam.layers.set(this.step); const clear = r.autoClear, colour = r.getClearColor(new THREE.Color() as any), alpha = r.getClearAlpha(); r.setClearColor(0, 0); r.autoClear = this.step === 1; r.setRenderTarget(this.rt[this.back]); r.render(this.scene, this.cam); r.setRenderTarget(null); r.autoClear = clear; r.setClearColor(colour, alpha);
    if (this.step++ >= this.slices) { this.node.value = this.rt[this.back].texture; this.seenFrom.value.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse); this.any.value = 1; this.back ^= 1; this.step = 0; }
  }
}

export class PoolHall {
  readonly group = new THREE.Group(); readonly sound = new ClubSound();
  private band: ClubBand | null = null; private owed = 0; private others: THREE.Object3D[] = []; private wanted = 0; private live = uniform(1);
  /** the stand is full and playing */ get playing(): boolean { return !!this.band?.seated; }

  static async build(light: PoolLight, shape: TableShape): Promise<PoolHall> {
    const h = new PoolHall(), { kit, B } = light, tints = poolTints(), geos = clubGeometries(kit, B.rows), names = Object.keys(geos) as ClubMat[], g = h.group;
    g.rotation.y = -Math.PI / 2; g.position.set(P.table.z, -P.cloth, 0);
    const grain = walnut(), slate = (h.slate = chalkboard()), flatN = new THREE.DataTexture(new Uint8Array([128, 128, 230, 255]), 1, 1); flatN.needsUpdate = true;
    // the second table is the same table: the plain one it was traced with is taken out of the model
    for (const k of [...names]) { const g2 = geos[k]!, p = g2.attributes.position, ix = g2.index!, keep: number[] = []; for (let i = 0; i < ix.count; i += 3) { let inside = true; for (let j = 0; j < 3; j++) { const v = ix.getX(i + j); if (Math.abs(p.getX(v) - P.second.x) > 0.95 || Math.abs(p.getZ(v) - P.second.z) > 1.6 || p.getY(v) > P.cloth + 0.12 || p.getY(v) < 0.004) { inside = false; break; } } if (!inside || (k === 'felt' && i < 6)) keep.push(ix.getX(i), ix.getX(i + 1), ix.getX(i + 2)); } if (keep.length < ix.count) g2.setIndex(keep); if (keep.length <= (k === 'felt' ? 6 : 0)) names.splice(names.indexOf(k), 1); }
    const pics = await Promise.all(names.map((k) => (CLUB_EMITTERS.includes(k) ? null : k === 'slate' ? { a: slate, n: flatN } : loadClubSurface(k).catch(() => null))));
    names.forEach((k, i) => {
      const m = new GPU.MeshBasicNodeMaterial(), lit = CLUB_EMITTERS.includes(k), metal = METAL[k] ?? 0; m.fog = false;
      // a lamp's glass is brightest where you look straight into it
      const facing = clamp(dot(normalize(normalWorld), normalize(cameraPosition.sub(positionWorld))).abs(), 0, 1) as any;
      m.colorNode = lit ? (vec3(...tints[k]) as any).mul(k === 'amber' ? mix(float(0.75), float(3.0), facing.mul(facing)) : (GLOW[k] ?? 2) * 1.5) : light.surface(k === 'mirror' ? null : pics[i], tints[k], metal, h.live, k === 'mirror' ? 0.24 : ROUGH[k] ?? 0.04, k === 'brick' ? 1.6 : k === 'darkWood' ? 0.35 : RELIEF[k] ?? 1, GRIME[k] ?? 0.3, k === 'darkWood' ? grain : null);
      if (k === 'felt') geos[k]!.setDrawRange(6, Infinity); // the first two triangles are your table's cloth: the game draws that
      const o = new THREE.Mesh(geos[k]!, m); o.frustumCulled = false; g.add(o); if (k !== 'boards') h.others.push(o);
    });
    // what is repeated or shines on its own: the lounge's chairs, the bottles, the second table's balls and lamp, a soft halo at each lamp
    const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), still = (o: THREE.Object3D): void => { g.add(o); h.others.push(o); }, L = kit.layout;
    const simple = (c: any, gloss: number, base = 0.5): GPU.MeshBasicNodeMaterial => { const m = new GPU.MeshBasicNodeMaterial(), v = normalize(cameraPosition.sub(positionWorld)) as any, n = normalize(normalWorld) as any, F = pow(float(1).sub(clamp(dot(n, v), 0, 1)), 4).mul(0.9).add(0.06); m.fog = false; m.colorNode = c.mul(light.room(n, 6).mul(1.2).add(n.y.mul(0.5).add(0.5).mul(base))).add(light.room(reflect(v.negate(), n), 1.5).mul(F).mul(gloss)); return m; };
    const chairs = new THREE.InstancedMesh(clubChairGeometry(), simple(vec3(0.12, 0.06, 0.035), 0.6, 0.16), L.chairs.length); L.chairs.forEach((c, i) => chairs.setMatrixAt(i, mt.compose(new THREE.Vector3(c.x, 0, c.z), q.setFromAxisAngle(up, c.ry), one))); chairs.frustumCulled = false; still(chairs);
    const glass = [0x6a3a10, 0x1e4a22, 0xb8c4c8, 0x7a1a14, 0x9a6a2a];
    // glass: the lit shelf shows through its middle, its sides go dark, it carries a paper label and a foil cap
    const kinds = (rows: number[][]): any => { const a: any = uniformArray(rows.map((q) => new THREE.Vector3(...q))); return a.element(kind); }, kind = (attribute('aKind', 'float') as any).add(0.5).toInt(), bottle = ((): GPU.MeshBasicNodeMaterial => { const c = kinds(glass.map((h) => new THREE.Color(h).toArray())), k = kind.toFloat(), m = new GPU.MeshBasicNodeMaterial(), y = positionGeometry.y as any, v = normalize(cameraPosition.sub(positionWorld)) as any, n = normalize(normalWorld) as any, nv = clamp(dot(n, v), 0, 1).toVar(), paper = step(0.052, y).mul(step(y, 0.128)), foil = step(0.262, y), band = step(0.082, y).mul(step(y, 0.096)), full = step(y, k.mul(0.012).add(0.15)), F = pow(float(1).sub(nv), 4).mul(0.95).add(0.05); m.fog = false;
      const through = light.room(v.negate().add(n.mul(0.45)).normalize(), 2.5).mul(1.5).add(vec3(0.34, 0.22, 0.12)).mul(c.mul(mix(float(1.5), float(0.75), full)).add(0.012)).mul(nv.mul(nv).mul(1.1).add(0.12)), warm = vec3(0.85, 0.6, 0.38).mul(n.y.mul(0.3).add(0.42)).mul(nv.mul(0.6).add(0.4)), label = mix(kinds([[0.62, 0.54, 0.38], [0.7, 0.66, 0.55], [0.16, 0.13, 0.1], [0.66, 0.6, 0.44], [0.1, 0.12, 0.2]]), kinds([[0.35, 0.05, 0.04], [0.05, 0.2, 0.1], [0.6, 0.42, 0.16], [0.06, 0.06, 0.08], [0.62, 0.46, 0.16]]), band).mul(warm), cap = kinds([[0.5, 0.33, 0.12], [0.05, 0.05, 0.05], [0.3, 0.03, 0.03], [0.6, 0.42, 0.14], [0.35, 0.05, 0.06]]).mul(warm);
      m.colorNode = mix(mix(through, label, paper), cap, foil).add(light.room(reflect(v.negate(), n), 1).mul(F).mul(mix(float(1.6), float(0.25), paper))); return m; })();
    { const body = new THREE.LatheGeometry([[0, 0], [0.037, 0], [0.04, 0.006], [0.04, 0.17], [0.036, 0.2], [0.018, 0.235], [0.0135, 0.25], [0.0135, 0.3], [0.016, 0.302], [0.016, 0.318], [0, 0.318]].map(([a, b]) => new THREE.Vector2(a, b)), 20), all = [...kit.bottles, ...L.bottles], im = new THREE.InstancedMesh(body, bottle, all.length); body.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(all.map((b) => b.glass)), 1)); all.forEach((b, i) => im.setMatrixAt(i, mt.makeScale(b.s, b.sy, b.s).setPosition(b.x, b.y, b.z))); im.frustumCulled = false; still(im); }
    { const far = new THREE.Vector3(P.table.z - P.second.z, 0, P.second.x), there = light.forTable(far), s = P.second, skin = ballSkin(there, false), other = buildTable(shape, there), turned = new THREE.Group(); turned.add(other.group, other.lamp); turned.position.set(s.x, P.cloth, s.z); turned.rotation.y = Math.PI / 2; still(turned); [[0.22, 0.5, 1], [-0.31, 0.12, 3], [0.1, -0.42, 6], [-0.12, 0.83, 0], [0.42, -0.8, 5], [-0.44, -0.55, 8], [0.05, 0.1, 2]].forEach(([x, z, c]) => { const o = new THREE.Mesh(ballShape(c, 0.0286, new THREE.Vector3(-z, 0.0286, x)), skin); o.rotation.set(x * 9, z * 7, c); o.position.set(s.x + x, P.cloth + 0.0286, s.z + z); still(o); }); }
    const halo = new GPU.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), d = (uv() as any).sub(vec2(0.5, 0.5)).length().mul(2); halo.colorNode = vec3(1, 0.62, 0.3).mul(pow(clamp(float(1).sub(d), 0, 1), 2.6)).mul(0.34); halo.fog = false;
    const lights: [number, number, number, number][] = [...kit.sconces.map(([x, y, z]): [number, number, number, number] => [x, y, z, 1.0]), ...L.glows.filter((o) => o.k > 0.5).map((o): [number, number, number, number] => [...o.p, o.k * 0.55])];
    for (const [x, y, z, k] of lights) { const s = new THREE.Sprite(halo as any); s.position.set(x, y, z); s.scale.setScalar(k); still(s); }
    h.spots = L.patrons; h.simple = simple; return h;
  }

  private slate: THREE.CanvasTexture | null = null; /** Tonight's score on the board. */ chalk(names: [string, string], score: [number, number], race: number): void { if (this.slate) chalkboard(names, score, race, this.slate); }
  /** From above only the floor is left standing: the ceiling and the walls would be in the way. */
  open(above: boolean): void { for (const o of this.others) o.visible = !above; if (this.pic) this.pic.sheet.visible = !above; }

  /** The band walks on, playing the tune Blue Lantern 8.9 is airing, on the channel's own clock; and people at the tables. */
  async callBand(r: GPU.WebGPURenderer, scene: THREE.Scene, eye: THREE.PerspectiveCamera): Promise<void> {
    if (this.wanted++) return; musicianPace.rest = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0))); const { ClubBand } = await import('../../apex/src/musicVenues/clubBand'), pic = new BandPicture(this.group); if (matchMedia('(pointer: coarse)').matches) pic.slices = 4;
    this.band = new ClubBand((o) => pic.warm(r, o, eye)); this.band.setRoom(POOL_LOUNGE); pic.holder.add(this.band.group); this.band.group.add(new THREE.HemisphereLight(0xffe2c0, 0x2a2430, 1.7)); this.pic = pic;
    // the people at the nearer tables sit still and are lit like the chairs they sit on
    const { seatGuests } = await import('../../apex/src/musicVenues/clubGuests'), near = [...this.spots].sort((a, b) => b.z - a.z).slice(0, 6), guests = await seatGuests(near).catch(() => null); if (!guests) return;
    const cheap = new Map<THREE.Material, THREE.Material>(), plain = (m: THREE.Material): THREE.Material => { let q = cheap.get(m); if (!q) { const s = m as THREE.MeshStandardMaterial, c = s.color ?? new THREE.Color(0.2, 0.2, 0.2), k: any = vec3(c.r, c.g, c.b); const own = (m as any).colorNode; q = this.simple(own ? own.rgb ?? own : s.map ? (tex(s.map, uv()) as any).rgb.mul(k) : k, 0, 0.3); q.side = m.side; q.transparent = m.transparent; q.opacity = m.opacity; q.alphaTest = m.alphaTest; q.depthWrite = m.depthWrite; cheap.set(m, q); } return q; };
    for (const o of guests.children as THREE.Mesh[]) o.material = Array.isArray(o.material) ? o.material.map(plain) : plain(o.material);
    guests.visible = false; this.group.add(guests); await r.compileAsync(guests, eye, scene).catch(() => null); guests.visible = this.others[0]?.visible ?? true; this.others.push(guests);
  }
  spots: { x: number; z: number; ry: number; scale: number }[] = []; private pic: BandPicture | null = null; private pace = 16; private simple!: (c: any, gloss: number, base?: number) => GPU.MeshBasicNodeMaterial;
  /** Once a frame, before the picture is drawn. Nothing is done for the band while the arch is behind you. */
  update(dt: number, r: GPU.WebGPURenderer, eye: THREE.PerspectiveCamera): void {
    this.owed += dt; this.pace += (Math.min(60, dt * 1000) - this.pace) * 0.02; const heard = this.sound.clock(dt), band = this.band, pic = this.pic; if (!band || !pic || !pic.sheet.visible) return; if (this.pace > 20) pic.slices = 4;
    if (this.playing && eye.getWorldDirection(this.dir).x < 0.1) return; pic.turn(r, eye, () => { band.update(this.owed, Date.now(), true, true, heard); this.owed = 0; });
  }
  private dir = new THREE.Vector3();
}
