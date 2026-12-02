// The salt mine in the world: the shaft head on the surface (a headframe, the hoist house, and a decline portal a car drives into), and 366 m below,
// the workings built from the layout in saltMine.ts: salt walls in grey and white beds round every pillar, the floor (dirt, paved on the start
// straight and in the haul yard), the ceiling, rubble berms, the lagoon and its waterfall, halite crystals, glowing iridescent crystal clusters and
// geodes, the machines, the hazards, the lamps, and the race (countdown, laps, the HUD). Under ground the car stands on the mine floor and the
// walls hold it; the cage at the shaft station takes it back up.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  buildMine, ceilAt, floorAt, pushOut, sdfAt, surfaceAt, courseIndex, MineRace, MineRivals, CAGE, DEPTH, NX, NZ, RES, X0, Z0,
  type Equip, type MineLayout, type RaceEvent, type Rival,
} from './saltMine';

export interface MineHost {
  scene: THREE.Scene;
  banner: (text: string, kind: string, ms?: number) => void;
  grant: (credits: number, xp: number) => void;
  discover: (key: string) => boolean;
  hudRoot: HTMLElement;
  collide: (strength: number) => void;           // a hit: the sound and the shake
}
export interface CarLike { pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; speedMps: number; angularVel: number; verticalVel: number }

const BEST_KEY = 'apex.saltmine.best';

function hash3(x: number, y: number, z: number): number { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); }
function noise(x: number, y: number, z: number): number {                       // value noise, smooth
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number) => hash3(xi + dx, yi + dy, zi + dz);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v), l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

const BANDS = [0x9b5cff, 0xff4fd8, 0x38e8ff, 0x2fffb0, 0xffb347, 0x6d8bff];       // the glowing crystals' colours (each band shimmers round its hue)

export class SaltMine {
  readonly m: MineLayout;
  readonly world = new THREE.Group();          // the workings, under the city
  readonly head = new THREE.Group();           // the shaft head, on the surface
  underground = false;
  private built = false;
  private race: MineRace | null = null;
  private rivals: MineRivals | null = null;
  private rivalCars: THREE.Group[] = [];
  private finishPos = 0;
  private countdown = 0;
  private hud: HTMLDivElement | null = null;
  private lamps: THREE.Vector3[] = [];
  private lampLights: THREE.PointLight[] = [];
  private glowMats: { mat: THREE.MeshPhysicalMaterial; hsl: THREE.HSL; phase: number }[] = [];
  private fallTex: THREE.Texture[] = [];
  private mist: THREE.Sprite[] = [];
  private truck: THREE.Object3D | null = null;
  private truckT = 0;
  private solids: { x: number; z: number; r: number }[] = [];           // machines and rubble (circles)
  private chunks: { mesh: THREE.Mesh; vy: number; landed: boolean; r: number }[] = [];
  private fallen = new Set<number>();
  private chunkGeo = new THREE.DodecahedronGeometry(1, 0);
  private chunkMat = new THREE.MeshStandardMaterial({ color: 0xd9d3c6, roughness: 0.8, flatShading: true });
  private best = Number(localStorage.getItem(BEST_KEY) ?? 'Infinity');
  private idx = -1;
  private saved: { sun: number; hemi: number; env: number; bg: THREE.Color | THREE.Texture | null; fog: THREE.Fog | THREE.FogExp2 | null } | null = null;
  private exitT = 0;

  constructor(private host: MineHost, readonly base: THREE.Vector3, readonly portal: { x: number; z: number; y: number; yaw: number }) {
    this.m = buildMine();
    this.world.name = 'salt-mine'; this.world.position.copy(base); this.world.visible = false;
    this.head.name = 'salt-mine-head';
    host.scene.add(this.world, this.head);
    this.buildHead();
  }

  // ---------- the surface: headframe, hoist house, decline portal ----------
  private buildHead(): void {
    const p = this.portal, g = this.head;
    g.position.set(p.x, p.y, p.z); g.rotation.y = p.yaw;
    const steel = new THREE.MeshStandardMaterial({ color: 0x8a2f22, roughness: 0.7, metalness: 0.5 });
    const conc = new THREE.MeshStandardMaterial({ color: 0x9b968c, roughness: 0.95 });
    const tin = new THREE.MeshStandardMaterial({ color: 0x6f7a7c, roughness: 0.6, metalness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x060606, roughness: 1 });
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    // the decline portal: a concrete box over the ramp mouth, the opening facing +z (local)
    box(16, 1, 14, conc, 0, 7.5, -2); box(1.2, 7.5, 14, conc, -7.4, 3.75, -2); box(1.2, 7.5, 14, conc, 7.4, 3.75, -2); box(16, 7.5, 1, conc, 0, 3.75, -8.5);
    box(13.6, 7, 0.2, dark, 0, 3.4, -7.9);
    box(3.4, 1.1, 0.3, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.4, map: canvasTex(512, 160, (c) => {
      c.fillStyle = '#f2c230'; c.fillRect(0, 0, 512, 160); c.fillStyle = '#111'; c.font = 'bold 54px Outfit, Arial'; c.textAlign = 'center';
      c.fillText('PLAJAH SALT CO.', 256, 70); c.font = 'bold 34px Outfit, Arial'; c.fillText('No. 2 SHAFT · DECLINE', 256, 122);
    }) }), 0, 8.6, 5.2);
    // the headframe: two lattice legs leaning in, a cross head and the sheave wheels, behind the portal
    const leg = (x: number, lean: number) => { const o = box(0.9, 24, 0.9, steel, x, 12, -18); o.rotation.z = lean; };
    leg(-5, -0.12); leg(5, 0.12); leg(-4, -0.08); leg(4, 0.08);
    for (let y = 4; y < 22; y += 4) box(10 - y * 0.35, 0.35, 0.35, steel, 0, y, -18);
    box(6, 1.2, 3, steel, 0, 24.2, -18);
    for (const x of [-1.6, 1.6]) { const w = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.18, 8, 28), steel); w.position.set(x, 25.6, -18); w.rotation.y = Math.PI / 2; g.add(w); }
    // the hoist house
    box(14, 9, 10, tin, -16, 4.5, -18); box(14.6, 0.6, 10.6, conc, -16, 9.2, -18);
    box(2, 14, 2, conc, -21, 7, -21);                                                // the stack
  }

  /** near the portal mouth, driving in: go down */
  atPortal(x: number, z: number): boolean {
    const dx = x - this.portal.x, dz = z - this.portal.z, c = Math.cos(this.portal.yaw), s = Math.sin(this.portal.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;                               // into the head's own frame
    return Math.abs(lx) < 6.5 && lz < 2 && lz > -6;
  }
  /** the point in front of the portal, facing out (where a car comes back up) */
  exitPose(): { x: number; z: number; yaw: number } {
    const f = [Math.sin(this.portal.yaw), Math.cos(this.portal.yaw)];
    return { x: this.portal.x + f[0] * 14, z: this.portal.z + f[1] * 14, yaw: this.portal.yaw };
  }

  // ---------- the workings ----------
  private build(): void {
    if (this.built) return; this.built = true;
    const m = this.m, W = this.world;
    // the floor and the ceiling: one 2 m grid each, only where the workings are
    const G = 2, gx = Math.floor(NX * RES / G), gz = Math.floor(NZ * RES / G);
    const live = (i: number, j: number) => { const x = X0 + i * G, z = Z0 + j * G; return sdfAt(m, x + 1, z + 1) > -2.5; };
    const floorPos: number[] = [], floorCol: number[] = [], ceilPos: number[] = [], ceilCol: number[] = [], idx: number[] = [];
    const vid = new Int32Array((gx + 1) * (gz + 1)).fill(-1); let nv = 0;
    const dirt = new THREE.Color(0x8d8273), paved = new THREE.Color(0x3c3c3e), wet = new THREE.Color(0x4b4740), saltC = new THREE.Color(0xcfc9bd), tmp = new THREE.Color();
    const vert = (i: number, j: number): number => {
      const k = j * (gx + 1) + i; if (vid[k] >= 0) return vid[k];
      const x = X0 + i * G, z = Z0 + j * G, f = floorAt(x, z), c = ceilAt(x, z);
      floorPos.push(x, f, z); ceilPos.push(x, c, z);
      tmp.copy(surfaceAt(x, z) === 'paved' ? paved : dirt).lerp(wet, f < -2 ? 0.6 : 0).multiplyScalar(0.85 + 0.3 * noise(x * 0.3, 0, z * 0.3));
      floorCol.push(tmp.r, tmp.g, tmp.b);
      tmp.copy(saltC).multiplyScalar(0.7 + 0.35 * noise(x * 0.12, 3, z * 0.12)); ceilCol.push(tmp.r, tmp.g, tmp.b);
      vid[k] = nv++; return vid[k];
    };
    for (let j = 0; j < gz; j++) for (let i = 0; i < gx; i++) {
      if (!live(i, j)) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
      idx.push(a, d, b, b, d, c);
    }
    const mk = (pos: number[], col: number[], flip: boolean, rough: number) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setIndex(flip ? idx.map((_, q) => idx[q - (q % 3) + (2 - (q % 3))]) : idx.slice()); g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough })); mesh.receiveShadow = true; return mesh;
    };
    const floor = mk(floorPos, floorCol, false, 0.95); floor.name = 'mine-floor'; W.add(floor);
    const ceil = mk(ceilPos, ceilCol, true, 0.9); ceil.name = 'mine-ceiling'; W.add(ceil);
    // the walls: marching squares round the open raster, each edge stood up from below the floor to above the ceiling, the face roughened with
    // noise and coloured in the grey and white beds of rock salt; no wall at a berm (the rubble is drawn) or at the lagoon (the water is)
    const open = (i: number, j: number) => (i < 0 || j < 0 || i >= NX || j >= NZ ? 0 : m.open[j * NX + i]);
    const bermAt = (x: number, z: number) => m.berms.some((b) => Math.abs(x - b.x) <= b.w / 2 + 0.6 && Math.abs(z - b.z) <= b.d / 2 + 0.6);
    const lagoonAt = (x: number, z: number) => Math.hypot(x - m.lagoon.x, z - m.lagoon.z) < m.lagoon.r * 1.15;
    const wp: number[] = [], wc: number[] = [];
    const cx = (i: number) => X0 + (i + 0.5) * RES, cz = (j: number) => Z0 + (j + 0.5) * RES;
    const seg = (ax: number, az: number, bx: number, bz: number) => {
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      // which side is open: step a metre each way along the normal
      let nx = -(bz - az), nz = bx - ax; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
      if (sdfAt(m, mx + nx, mz + nz) < sdfAt(m, mx - nx, mz - nz)) { nx = -nx; nz = -nz; [ax, az, bx, bz] = [bx, bz, ax, az]; }
      if (bermAt(mx - nx, mz - nz) || lagoonAt(mx - nx * 0.5, mz - nz * 0.5)) return;
      const fA = floorAt(ax + nx, az + nz) - 0.4, fB = floorAt(bx + nx, bz + nz) - 0.4, cA = ceilAt(ax + nx, az + nz) + 0.4, cB = ceilAt(bx + nx, bz + nz) + 0.4;
      const rows = Math.max(2, Math.ceil(Math.max(cA - fA, cB - fB) / 1.5));
      const P = (x: number, z: number, y: number, n: [number, number]): number[] => { const d = (noise(x * 0.35, y * 0.35, z * 0.35) - 0.5) * 1.1 + (noise(x * 1.3, y * 1.3, z * 1.3) - 0.5) * 0.35; return [x - n[0] * d, y, z - n[1] * d]; };
      const col = (y: number, x: number, z: number) => { const band = 0.5 + 0.5 * Math.sin(y * 1.6 + noise(x * 0.05, 0, z * 0.05) * 6); const v = 0.55 + 0.32 * band + 0.1 * noise(x * 0.8, y * 0.8, z * 0.8); const grime = Math.max(0, 1 - (y - floorAt(x, z)) / 1.6) * 0.35; return [v * (0.98 - grime), v * (0.95 - grime), v * (0.9 - grime)]; };
      for (let r = 0; r < rows; r++) {
        const t0 = r / rows, t1 = (r + 1) / rows;
        const yA0 = fA + (cA - fA) * t0, yA1 = fA + (cA - fA) * t1, yB0 = fB + (cB - fB) * t0, yB1 = fB + (cB - fB) * t1;
        const q = [P(ax, az, yA0, [nx, nz]), P(bx, bz, yB0, [nx, nz]), P(bx, bz, yB1, [nx, nz]), P(ax, az, yA1, [nx, nz])];
        for (const k of [0, 1, 2, 0, 2, 3]) { wp.push(...q[k]); wc.push(...col(q[k][1], q[k][0], q[k][2])); }
      }
    };
    for (let j = -1; j < NZ; j++) for (let i = -1; i < NX; i++) {
      const a = open(i, j), b = open(i + 1, j), c = open(i + 1, j + 1), d = open(i, j + 1);
      const k = a | (b << 1) | (c << 2) | (d << 3); if (k === 0 || k === 15) continue;
      const x0 = cx(i), z0 = cz(j), x1 = cx(i + 1), z1 = cz(j + 1), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      const T: [number, number] = [mx, z0], R: [number, number] = [x1, mz], B: [number, number] = [mx, z1], L: [number, number] = [x0, mz];
      const S: Record<number, [number, number][][]> = { 1: [[L, T]], 2: [[T, R]], 3: [[L, R]], 4: [[R, B]], 5: [[L, T], [R, B]], 6: [[T, B]], 7: [[L, B]], 8: [[B, L]], 9: [[B, T]], 10: [[T, R], [B, L]], 11: [[B, R]], 12: [[R, L]], 13: [[R, T]], 14: [[T, L]] };
      for (const [p, q] of S[k]) seg(p[0], p[1], q[0], q[1]);
    }
    const wg0 = new THREE.BufferGeometry(); wg0.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg0.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3));
    const wg = mergeVertices(wg0, 0.02); wg.computeVertexNormals();
    const walls = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide })); walls.name = 'mine-walls'; walls.receiveShadow = true; W.add(walls);
    // berms: heaps of broken salt across the closed drifts
    const rubble = new THREE.MeshStandardMaterial({ color: 0xbdb5a6, roughness: 0.9, flatShading: true });
    const bermRocks: THREE.Matrix4[] = [], o = new THREE.Object3D();
    for (const b of m.berms) {
      const n = Math.round((b.w * b.d) / 3);
      for (let q = 0; q < n; q++) {
        const x = b.x + (hash3(q, b.x, 1) - 0.5) * b.w, z = b.z + (hash3(q, b.z, 2) - 0.5) * b.d, s = 0.8 + hash3(q, b.x, b.z) * 1.4;
        o.position.set(x, floorAt(x, z) + s * 0.5 + hash3(b.x, q, 3) * 1.6, z); o.rotation.set(hash3(q, 1, 1) * 3, hash3(q, 2, 2) * 3, 0); o.scale.setScalar(s); o.updateMatrix(); bermRocks.push(o.matrix.clone());
      }
      const tape = new THREE.Mesh(new THREE.BoxGeometry(b.w > b.d ? b.w : 0.05, 0.12, b.w > b.d ? 0.05 : b.d), new THREE.MeshStandardMaterial({ color: 0xff3020, emissive: 0x801008 }));
      tape.position.set(b.x, floorAt(b.x, b.z) + 3.4, b.z); W.add(tape);
    }
    const bm = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), rubble, bermRocks.length); bermRocks.forEach((mm, i) => bm.setMatrixAt(i, mm)); W.add(bm);
    this.buildWater(); this.buildCrystals(); this.buildEquipment(); this.buildLamps(); this.buildSigns();
    W.add(new THREE.HemisphereLight(0xe6dccb, 0x3a3328, 0.55));
  }

  private buildWater(): void {
    const m = this.m, L = m.lagoon, F = m.falls, W = this.world;
    const water = new THREE.Mesh(new THREE.CircleGeometry(L.r * 1.18, 56).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0c3540, emissive: 0x05242c, roughness: 0.06, metalness: 0.3, transparent: true, opacity: 0.9 }));
    water.position.set(L.x, L.level, L.z); water.name = 'mine-lagoon'; W.add(water);
    // shore boulders round the water's edge (the car stops at them)
    const rock = new THREE.MeshStandardMaterial({ color: 0x9d968a, roughness: 0.85, flatShading: true });
    const geo = new THREE.DodecahedronGeometry(1, 0), mats: THREE.Matrix4[] = [], o = new THREE.Object3D();
    for (let a = 0; a < Math.PI * 2; a += 0.09) {
      const r = L.r * (1 + 0.08 * Math.sin(5 * a)) + 0.6, x = L.x + Math.cos(a) * r, z = L.z + Math.sin(a) * r, s = 0.5 + hash3(a, 1, 2) * 0.9;
      if (sdfAt(m, x, z) < -3) continue;
      o.position.set(x, floorAt(x, z) + s * 0.3, z); o.rotation.set(a, a * 2, 0); o.scale.set(s, s * 0.7, s); o.updateMatrix(); mats.push(o.matrix.clone());
    }
    const im = new THREE.InstancedMesh(geo, rock, mats.length); mats.forEach((mm, i) => im.setMatrixAt(i, mm)); W.add(im);
    // the waterfall: two sheets of streaming water from a crack in the roof, mist at the foot
    const dir = Math.atan2(L.x - F.x, L.z - F.z), h = F.top - L.level;
    for (const [w, speed, op] of [[F.w, 1.6, 0.75], [F.w * 0.6, 2.4, 0.55]] as [number, number, number][]) {
      const t = canvasTex(64, 256, (c) => { c.fillStyle = 'rgba(0,0,0,0)'; c.clearRect(0, 0, 64, 256); for (let q = 0; q < 70; q++) { const x = Math.random() * 64, a = 0.25 + Math.random() * 0.6; c.fillStyle = `rgba(225,245,255,${a})`; c.fillRect(x, Math.random() * 256, 1 + Math.random() * 2.5, 30 + Math.random() * 120); } });
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, h / 10); (t as THREE.Texture & { speed?: number }).userData = { speed };
      this.fallTex.push(t);
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 1, 12), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide, color: 0xd8f2ff }));
      const pa = sheet.geometry.attributes.position as THREE.BufferAttribute;
      for (let q = 0; q < pa.count; q++) { const yy = pa.getY(q), tt = (h / 2 - yy) / h; pa.setZ(q, tt * tt * 3.5); }          // it arcs out from the rock as it falls
      sheet.position.set(F.x + Math.sin(dir) * 1.2, L.level + h / 2, F.z + Math.cos(dir) * 1.2); sheet.rotation.y = dir; W.add(sheet);
    }
    const mistTex = canvasTex(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(235,248,255,0.55)'); g.addColorStop(1, 'rgba(235,248,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); });
    for (let q = 0; q < 7; q++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, depthWrite: false, opacity: 0.6 }));
      s.position.set(F.x + Math.sin(dir) * (3 + q), L.level + 1 + q * 0.4, F.z + Math.cos(dir) * (3 + q)); s.scale.setScalar(6 + q); this.mist.push(s); W.add(s);
    }
    const blue = new THREE.PointLight(0x6fd8ff, 40, 70, 1.6); blue.position.set(L.x, L.level + 6, L.z); W.add(blue);
  }

  private buildCrystals(): void {
    const m = this.m, W = this.world, o = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), ax = new THREE.Vector3();
    // halite: clusters of white cubes
    const halite: THREE.Matrix4[] = [];
    const prism = new THREE.CylinderGeometry(0.16, 0.24, 1, 6).translate(0, 0.5, 0);
    const tip = new THREE.ConeGeometry(0.16, 0.38, 6).translate(0, 1.19, 0);
    const crystalGeo = mergeGeos([prism, tip]);
    const bands: THREE.Matrix4[][] = BANDS.map(() => []);
    const geodeInner: THREE.Matrix4[] = [];
    for (const c of m.crystals) {
      if (c.kind === 'halite') {
        for (let k = 0; k < 3; k++) {
          const s = c.s * (0.5 + hash3(c.x, k, 1) * 0.6);
          o.position.set(c.x - c.nx * 0.3 + (hash3(k, c.z, 2) - 0.5) * 1.2, c.y + s * 0.3 + k * 0.3, c.z - c.nz * 0.3 + (hash3(c.x, c.z, k) - 0.5) * 1.2);
          o.rotation.set(hash3(k, 1, c.x) * 0.8, hash3(k, 2, c.z) * 3, hash3(k, 3, c.y) * 0.8); o.scale.setScalar(s); o.updateMatrix(); halite.push(o.matrix.clone());
        }
      } else if (c.kind === 'glow') {
        const band = Math.floor(c.hue * BANDS.length) % BANDS.length, n = 4 + Math.floor(hash3(c.x, c.z, 9) * 4);
        for (let k = 0; k < n; k++) {
          ax.set(c.nx * 0.8 + (hash3(k, c.x, 4) - 0.5) * 0.9, 0.55 + hash3(k, c.z, 5) * 0.6, c.nz * 0.8 + (hash3(k, c.y, 6) - 0.5) * 0.9).normalize();
          q.setFromUnitVectors(up, ax); o.quaternion.copy(q);
          const s = c.s * (0.5 + hash3(k, c.x, c.z) * 0.9);
          o.position.set(c.x - c.nx * 0.4 + (hash3(k, 7, c.x) - 0.5) * 0.8, Math.max(c.y, floorAt(c.x, c.z) + 0.1), c.z - c.nz * 0.4 + (hash3(k, 8, c.z) - 0.5) * 0.8);
          o.scale.set(s * 0.9, s * (1.2 + hash3(k, 9, c.y) * 1.4), s * 0.9); o.updateMatrix(); bands[band].push(o.matrix.clone());
        }
      } else {
        // a geode: a rough grey shell opening out of the wall, lined with violet crystals pointing in
        const shell = new THREE.Group(), r = c.s;
        const outer = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6b645a, roughness: 1, side: THREE.FrontSide }));
        const inner = new THREE.Mesh(new THREE.SphereGeometry(r * 0.93, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5a2a8a, emissive: 0x2a0a50, roughness: 0.3, side: THREE.BackSide }));
        const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.96, r * 0.07, 6, 24), new THREE.MeshStandardMaterial({ color: 0xe8e2f0, roughness: 0.4 })); rim.rotation.x = Math.PI / 2;
        shell.add(outer, inner, rim);
        q.setFromUnitVectors(up, new THREE.Vector3(-c.nx, 0, -c.nz)); shell.quaternion.copy(q);      // the dome into the wall, the opening facing out
        shell.position.set(c.x + c.nx * 0.2, c.y, c.z + c.nz * 0.2); W.add(shell); shell.updateMatrixWorld();
        for (let k = 0; k < 46; k++) {
          const th = hash3(k, c.x, 1) * Math.PI * 2, ph = hash3(k, c.z, 2) * Math.PI * 0.45;
          const lp = new THREE.Vector3(Math.cos(th) * Math.sin(ph), Math.cos(ph), Math.sin(th) * Math.sin(ph)).multiplyScalar(r * 0.9);
          const wpnt = lp.clone().applyQuaternion(q).add(shell.position);
          ax.copy(lp).negate().normalize().applyQuaternion(q); o.quaternion.setFromUnitVectors(up, ax);
          o.position.copy(wpnt); const s = r * (0.08 + hash3(k, 3, c.x) * 0.1); o.scale.set(s * 2, s * 4, s * 2); o.updateMatrix(); geodeInner.push(o.matrix.clone());
        }
      }
    }
    const hm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshPhysicalMaterial({ color: 0xf3efe6, roughness: 0.18, clearcoat: 0.8, transparent: true, opacity: 0.88 }), halite.length);
    halite.forEach((mm, i) => hm.setMatrixAt(i, mm)); hm.name = 'mine-halite'; W.add(hm);
    bands.forEach((list, b) => {
      if (!list.length) return;
      const col = new THREE.Color(BANDS[b]);
      const mat = new THREE.MeshPhysicalMaterial({ color: col, emissive: col, emissiveIntensity: 1.5, roughness: 0.1, metalness: 0.1, iridescence: 1, iridescenceIOR: 1.8, iridescenceThicknessRange: [120, 520], clearcoat: 1, transparent: true, opacity: 0.93 });
      const im = new THREE.InstancedMesh(crystalGeo, mat, list.length); list.forEach((mm, i) => im.setMatrixAt(i, mm)); im.name = 'mine-glow-crystals'; W.add(im);
      const hsl = { h: 0, s: 0, l: 0 }; col.getHSL(hsl); this.glowMats.push({ mat, hsl, phase: b * 1.3 });
    });
    if (geodeInner.length) {
      const gm = new THREE.InstancedMesh(crystalGeo, new THREE.MeshPhysicalMaterial({ color: 0xb87cff, emissive: 0x7a3cff, emissiveIntensity: 1.1, roughness: 0.12, iridescence: 0.8, transparent: true, opacity: 0.95 }), geodeInner.length);
      geodeInner.forEach((mm, i) => gm.setMatrixAt(i, mm)); W.add(gm);
    }
    // the grotto glows: two coloured lights among the crystals
    const G = m.caverns.find((c) => c.kind === 'grotto')!;
    for (const [dx, dz, c] of [[-14, 6, 0xb070ff], [14, -8, 0x40f0ff]] as [number, number, number][]) { const l = new THREE.PointLight(c, 60, 60, 1.5); l.position.set(G.x + dx, floorAt(G.x, G.z) + 6, G.z + dz); W.add(l); }
  }

  private buildEquipment(): void {
    const W = this.world;
    for (const e of this.m.equip) {
      const g = makeMachine(e);
      g.position.set(e.x, floorAt(e.x, e.z), e.z); g.rotation.y = e.yaw; W.add(g);
      const along = (d: number, r: number) => this.solids.push({ x: e.x + Math.sin(e.yaw) * d, z: e.z + Math.cos(e.yaw) * d, r });
      if (e.kind === 'haul') { along(-3.6, 2.9); along(0, 2.9); along(3.6, 2.9); }
      else if (e.kind === 'loader' || e.kind === 'miner') { along(-3, 2.2); along(0, 2.2); along(3, 2.2); }
      else if (e.kind === 'bolter' || e.kind === 'bowser') { along(-2, 2); along(2, 2); }
      else if (e.kind === 'lights') along(0, 1.3);
    }
    for (const h of this.m.hazards) {
      if (h.kind === 'rubble') {
        const g = new THREE.Group(); const mat = new THREE.MeshStandardMaterial({ color: 0xcfc8ba, roughness: 0.85, flatShading: true });
        for (let k = 0; k < 7; k++) { const r = new THREE.Mesh(this.chunkGeo, mat), s = h.r * (0.35 + hash3(k, h.x, 1) * 0.5); r.scale.setScalar(s); r.position.set((hash3(k, 2, h.z) - 0.5) * h.r, s * 0.6, (hash3(k, 3, h.x) - 0.5) * h.r); g.add(r); }
        g.position.set(h.x, floorAt(h.x, h.z), h.z); W.add(g); this.solids.push({ x: h.x, z: h.z, r: h.r });
      } else if (h.kind === 'brine') {
        const p = new THREE.Mesh(new THREE.CircleGeometry(h.r, 28).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x23272a, roughness: 0.03, metalness: 0.4, transparent: true, opacity: 0.8 }));
        p.position.set(h.x, floorAt(h.x, h.z) + 0.04, h.z); W.add(p);
      } else if (h.kind === 'truck') {
        this.truck = makeMachine({ kind: 'haul', x: h.x, z: h.z, yaw: Math.PI / 2 }); this.truck.name = 'mine-moving-truck'; W.add(this.truck);
        const beacon = new THREE.PointLight(0xffa020, 18, 18, 1.8); beacon.position.set(0, 6.4, 0); this.truck.add(beacon);
      }
    }
  }

  private buildLamps(): void {
    const c = this.m.course.xz, W = this.world, mats: THREE.Matrix4[] = [], o = new THREE.Object3D();
    for (let i = 0; i < c.length; i += 8) {                                         // a caged lamp in the roof every 16 m along the line
      const [x, z] = c[i], y = Math.min(ceilAt(x, z) - 0.4, floorAt(x, z) + 9);
      this.lamps.push(new THREE.Vector3(x, y - 0.3, z));
      o.position.set(x, y, z); o.updateMatrix(); mats.push(o.matrix.clone());
    }
    const im = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.16, 0.5, 4, 8).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffd7a0, emissiveIntensity: 3 }), mats.length);
    mats.forEach((mm, i) => im.setMatrixAt(i, mm)); W.add(im);
    for (let k = 0; k < 6; k++) { const l = new THREE.PointLight(0xffd29a, 26, 26, 1.7); this.lampLights.push(l); W.add(l); }   // moved to the lamps nearest the car each frame
    const cage = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: 0x3d4a52, metalness: 0.6, roughness: 0.5 });
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 7, 0.3), steel); p.position.set(dx, 3.5, dz); cage.add(p); }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.3, 6.6), steel); roof.position.y = 7; cage.add(roof);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), new THREE.MeshBasicMaterial({ map: canvasTex(400, 100, (g) => { g.fillStyle = '#0d5f2a'; g.fillRect(0, 0, 400, 100); g.fillStyle = '#fff'; g.font = 'bold 44px Outfit, Arial'; g.textAlign = 'center'; g.fillText('CAGE ▲ SURFACE', 200, 66); }) }));
    sign.position.set(0, 7.8, 3.4); cage.add(sign);
    cage.position.set(CAGE.x, floorAt(CAGE.x, CAGE.z), CAGE.z); W.add(cage);
    const green = new THREE.PointLight(0x40ff80, 20, 20, 1.8); green.position.set(CAGE.x, floorAt(CAGE.x, CAGE.z) + 5, CAGE.z); W.add(green);
  }

  private buildSigns(): void {
    const m = this.m, W = this.world;
    const arrow = (right: boolean) => canvasTex(256, 80, (g) => {
      g.fillStyle = '#111'; g.fillRect(0, 0, 256, 80); g.fillStyle = '#ff9a1a';
      for (let k = 0; k < 4; k++) { const x = 30 + k * 56; g.beginPath(); if (right) { g.moveTo(x, 10); g.lineTo(x + 34, 40); g.lineTo(x, 70); g.lineTo(x + 16, 70); g.lineTo(x + 50, 40); g.lineTo(x + 16, 10); } else { g.moveTo(x + 50, 10); g.lineTo(x + 16, 40); g.lineTo(x + 50, 70); g.lineTo(x + 34, 70); g.lineTo(x, 40); g.lineTo(x + 34, 10); } g.fill(); }
    });
    const texR = arrow(true), texL = arrow(false);
    const nodes = m.course.xz;
    for (let i = 0; i < nodes.length; i += 3) {                                     // where the line turns hard, a chevron board on the wall ahead
      const a = nodes[(i - 4 + nodes.length) % nodes.length], b = nodes[i], c = nodes[(i + 4) % nodes.length];
      const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], cr = u[0] * v[1] - u[1] * v[0], dot = u[0] * v[0] + u[1] * v[1];
      if (Math.atan2(Math.abs(cr), dot) < 0.5) continue;
      const lu = Math.hypot(u[0], u[1]); let x = b[0], z = b[1];
      for (let s = 0; s < 30 && sdfAt(m, x, z) > 0.6; s++) { x += u[0] / lu; z += u[1] / lu; }
      if (sdfAt(m, x, z) > 1.5) continue;
      if (W.children.some((ch) => ch.userData.chev && Math.hypot(ch.position.x - x, ch.position.z - z) < 10)) continue;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.3), new THREE.MeshBasicMaterial({ map: cr < 0 ? texR : texL }));
      board.position.set(x - (u[0] / lu) * 0.7, floorAt(x, z) + 2.2, z - (u[1] / lu) * 0.7); board.rotation.y = Math.atan2(-u[0], -u[1]); board.userData.chev = true; W.add(board);
    }
    // the start gantry
    const st = m.start, gy = floorAt(st.x, st.z);
    const gantry = new THREE.Mesh(new THREE.PlaneGeometry(15, 2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, map: canvasTex(768, 100, (g) => {
      for (let k = 0; k < 24; k++) for (let r = 0; r < 4; r++) { g.fillStyle = (k + r) % 2 ? '#fff' : '#000'; g.fillRect(k * 32, r * 25, 32, 25); }
      g.fillStyle = 'rgba(0,0,0,.72)'; g.fillRect(150, 10, 468, 80); g.fillStyle = '#ffd34a'; g.font = 'bold 48px Outfit, Arial'; g.textAlign = 'center'; g.fillText('SALT MINE GRAND PRIX', 384, 66);
    }) }));
    gantry.position.set(st.x, gy + 5.6, st.z); gantry.rotation.y = st.yaw; W.add(gantry);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(15, 1.2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: canvasTex(256, 32, (g) => { for (let k = 0; k < 16; k++) for (let r = 0; r < 2; r++) { g.fillStyle = (k + r) % 2 ? '#eee' : '#111'; g.fillRect(k * 16, r * 16, 16, 16); } }) }));
    line.position.set(st.x, gy + 0.03, st.z); line.rotation.y = st.yaw + Math.PI / 2; W.add(line);
  }

  // ---------- under ground ----------
  /** under the mine's footprint (the ground override only applies there) */
  covers(x: number, z: number): boolean { return Math.abs(x - this.base.x) < 215 && Math.abs(z - this.base.z) < 185; }
  /** the mine floor in world height, while under ground */
  ground(x: number, z: number): number { return this.base.y + floorAt(x - this.base.x, z - this.base.z); }
  surface(x: number, z: number): 'asphalt' | 'gravel' { return surfaceAt(x - this.base.x, z - this.base.z) === 'paved' ? 'asphalt' : 'gravel'; }

  /** go down: build the workings the first time, the car to the start, the race from a countdown */
  enter(car: CarLike): void {
    this.build();
    this.world.visible = true; this.underground = true;
    const st = this.m.start, back = 7;
    car.pos.set(this.base.x + st.x - Math.sin(st.yaw) * back, 0, this.base.z + st.z - Math.cos(st.yaw) * back);
    car.pos.y = this.ground(car.pos.x, car.pos.z) + 0.5;
    car.yaw = st.yaw; car.vel.set(0, 0, 0); car.speedMps = 0; car.angularVel = 0; car.verticalVel = 0;
    this.race = new MineRace(this.m, 3); this.countdown = 3.4; this.idx = -1; this.fallen.clear(); this.clearChunks(); this.exitT = 0;
    this.rivals = new MineRivals(this.m, 3); this.finishPos = 0; this.placeRivals();
    if (this.host.discover('saltmine')) this.host.banner('DISCOVERED · THE SALT MINE · 1,200 FT UNDER THE CITY', 'gold', 4200);
    else this.host.banner('DESCENDING 1,200 FT · PLAJAH SALT MINE', 'gold', 2600);
    this.showHud(true);
  }
  /** come back up: the car out in front of the portal */
  leave(car: CarLike, groundAt: (x: number, z: number) => number): void {
    this.underground = false; this.world.visible = false; this.race = null; this.rivals = null; this.showHud(false); this.clearChunks();
    const e = this.exitPose();
    car.pos.set(e.x, groundAt(e.x, e.z) + 0.6, e.z); car.yaw = e.yaw; car.vel.set(0, 0, 0); car.speedMps = 0; car.angularVel = 0; car.verticalVel = 0;
    this.host.banner('BACK AT THE SURFACE', 'gold', 1800);
  }
  stop(): void { if (this.underground) { this.underground = false; this.world.visible = false; this.race = null; this.rivals = null; this.showHud(false); this.clearChunks(); } }

  /** each frame under ground, after the car has moved: the walls, the machines, the hazards, the race; returns 'up' when the cage takes it back */
  step(dt: number, car: CarLike, now: number): 'up' | null {
    const bx = this.base.x, bz = this.base.z;
    let lx = car.pos.x - bx, lz = car.pos.z - bz;
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
    // the walls: three circles along the car
    let hit = 0;
    for (const off of [-1.45, 0, 1.45]) {
      const cx = lx + fx * off, cz = lz + fz * off, r = pushOut(this.m, cx, cz, 1.15);
      if (r.n) { lx += r.x - cx; lz += r.z - cz; hit = Math.max(hit, this.bounce(car, r.n[0], r.n[1])); }
      for (const s of this.solids) {
        const dx = cx - s.x, dz = cz - s.z, d = Math.hypot(dx, dz), min = s.r + 1.15;
        if (d < min && d > 1e-3) { lx += (dx / d) * (min - d); lz += (dz / d) * (min - d); hit = Math.max(hit, this.bounce(car, dx / d, dz / d)); }
      }
      // the rivals: two circles along each car; contact shoves both and costs the rival a moment
      for (const r of this.rivals?.rivals ?? []) for (const ro of [-1.4, 1.4]) {
        const rx = r.x + Math.sin(r.yaw) * ro, rz = r.z + Math.cos(r.yaw) * ro, dx = cx - rx, dz = cz - rz, d = Math.hypot(dx, dz), min = 2.3;
        if (d < min && d > 1e-3) {
          lx += (dx / d) * (min - d) * 0.6; lz += (dz / d) * (min - d) * 0.6; r.lane -= this.rivalSide(r, dx / d, dz / d) * (min - d) * 0.4;
          const rel = (car.vel.x - Math.sin(r.yaw) * r.v) * (dx / d) + (car.vel.z - Math.cos(r.yaw) * r.v) * (dz / d);
          if (rel < 0) { car.vel.x -= 1.1 * rel * (dx / d); car.vel.z -= 1.1 * rel * (dz / d); car.speedMps = Math.hypot(car.vel.x, car.vel.z); hit = Math.max(hit, Math.min(1, -rel / 14)); r.bump = 0.8; }
        }
      }
    }
    // the haul truck shuttles out across the corner and back, waiting at each end
    const tk = this.m.hazards.find((h) => h.kind === 'truck');
    if (tk && this.truck && tk.a && tk.b) {
      this.truckT += dt; const T = 26, ph = (this.truckT % T) / T;
      const k = ph < 0.35 ? ph / 0.35 : ph < 0.5 ? 1 : ph < 0.85 ? 1 - (ph - 0.5) / 0.35 : 0, e = k * k * (3 - 2 * k);
      const tx = tk.a[0] + (tk.b[0] - tk.a[0]) * e, tz = tk.a[1] + (tk.b[1] - tk.a[1]) * e;
      this.truck.position.set(tx, floorAt(tx, tz), tz); this.truck.rotation.y = Math.PI / 2;
      for (const off of [-3.6, 0, 3.6]) {
        const sx = tx + off, dx = lx - sx, dz = lz - tz, d = Math.hypot(dx, dz);
        if (d < 4.1 && d > 1e-3) { lx += (dx / d) * (4.1 - d); lz += (dz / d) * (4.1 - d); hit = Math.max(hit, this.bounce(car, dx / d, dz / d) + 0.3); }
      }
    }
    car.pos.x = bx + lx; car.pos.z = bz + lz;
    if (hit > 0.05) this.host.collide(Math.min(1, hit));
    // brine: the tyres lose the road, washboard: it shakes
    for (const h of this.m.hazards) {
      const d = Math.hypot(lx - h.x, lz - h.z);
      if (h.kind === 'brine' && d < h.r) { car.vel.multiplyScalar(1 - 0.9 * dt); car.angularVel += (Math.sin(now * 0.011) * 0.9) * dt * Math.min(1, car.speedMps / 12); }
      if (h.kind === 'saltfall' && d < h.r + 30 && !this.fallen.has(h.x * 7 + h.z)) this.dropSalt(h.x, h.z, lx, lz, fx, fz);
    }
    this.stepChunks(dt, lx, lz, car);
    // the race
    if (this.race) {
      if (this.countdown > 0) {
        const before = Math.ceil(this.countdown); this.countdown -= dt; const after = Math.ceil(this.countdown);
        if (after !== before && after > 0) this.host.banner(String(after), 'gold', 700);
        if (this.countdown <= 0) this.host.banner('GO!', 'gold', 900);
      } else {
        for (const e of this.race.step(dt, lx, lz)) this.onRace(e);
        if (this.rivals) {
          const pi = courseIndex(this.m, lx, lz, this.idx);
          this.rivals.step(dt, { p: this.race.progress(), lane: this.rivals.laneOf(lx, lz, pi), v: car.speedMps });
        }
      }
    }
    this.placeRivals(now);
    if (this.race?.done) { this.exitT += dt; }
    this.idx = courseIndex(this.m, lx, lz, this.idx);
    this.updateHud();
    this.animate(dt, now, lx, lz);
    // the cage: drive in and it takes you up
    if (Math.hypot(lx - CAGE.x, lz - CAGE.z) < CAGE.r && (this.race?.done || this.countdown <= 0) && car.speedMps < 8) return 'up';
    return null;
  }

  /** which side of the rival's line a push comes from (+1: from its left) */
  private rivalSide(r: Rival, nx: number, nz: number): number { return Math.sign(nx * -Math.cos(r.yaw) + nz * Math.sin(r.yaw)) || 1; }

  /** the rivals' cars where the race has them: on the mine floor, nosed along the line, wheels turning */
  private placeRivals(now = 0): void {
    const rv = this.rivals; if (!rv) { for (const g of this.rivalCars) g.visible = false; return; }
    rv.rivals.forEach((r, k) => {
      let g = this.rivalCars[k];
      if (!g) { g = makeRivalCar(r.color, r.name); this.rivalCars[k] = g; this.world.add(g); }
      g.visible = true;
      const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
      const yf = floorAt(r.x + fx * 1.4, r.z + fz * 1.4), yb = floorAt(r.x - fx * 1.4, r.z - fz * 1.4);
      g.position.set(r.x, (yf + yb) / 2, r.z); g.rotation.set(0, r.yaw, 0); g.rotateX(-Math.atan2(yf - yb, 2.8));
      const spin = (g.userData.spin = ((g.userData.spin as number) ?? 0) + r.v * 0.016 / 0.36);
      for (const w of g.userData.wheels as THREE.Object3D[]) w.rotation.x = spin;
      const beacon = g.userData.beacon as THREE.Mesh | undefined; if (beacon) beacon.visible = Math.floor(now / 350) % 2 === 0;
    });
  }

  /** take the speed into a wall out of the car, a little back the other way; returns how hard it was */
  private bounce(car: CarLike, nx: number, nz: number): number {
    const vn = car.vel.x * nx + car.vel.z * nz;
    if (vn >= 0) return 0;
    car.vel.x -= (1.35 * vn) * nx; car.vel.z -= (1.35 * vn) * nz;
    car.vel.multiplyScalar(0.92); car.speedMps = Math.hypot(car.vel.x, car.vel.z);
    return Math.min(1, -vn / 18);
  }

  private onRace(e: RaceEvent): void {
    if (e.kind === 'lap') {
      const t = fmt(e.time);
      this.host.banner(`LAP ${e.lap} · ${t}${e.best ? ' · BEST LAP' : ''}`, 'gold', 2200);
      this.fallen.clear();                                                               // the roof can come down again next lap
    } else if (e.kind === 'finish') {
      const record = e.best < this.best;
      if (record) { this.best = e.best; localStorage.setItem(BEST_KEY, String(e.best)); }
      const pos = this.finishPos = this.rivals ? this.rivals.position(0, true, e.total) : 1, of = 1 + (this.rivals?.rivals.length ?? 0);
      this.host.banner(`FINISHED ${ordinal(pos)} OF ${of} · ${fmt(e.total)} · BEST LAP ${fmt(e.best)}${record ? ' · MINE RECORD' : ''} · THE CAGE TAKES YOU UP`, 'gold', 5600);
      const purse = [900, 600, 450, 300][pos - 1] ?? 300;
      this.host.grant(purse + (record ? 400 : 0), (record ? 160 : 90) + (pos === 1 ? 60 : 0));
    } else if (e.kind === 'wrong') this.host.banner('WRONG WAY', 'red', 1200);
  }

  /** the roof lets go ahead of the car: salt chunks drop across the drift a second or two before it gets there */
  private dropSalt(hx: number, hz: number, lx: number, lz: number, fx: number, fz: number): void {
    this.fallen.add(hx * 7 + hz);
    for (let k = 0; k < 9; k++) {
      const ahead = 14 + hash3(k, hx, performance.now() % 97) * 22, side = (hash3(k, hz, 1) - 0.5) * 11;
      const x = lx + fx * ahead + fz * side, z = lz + fz * ahead - fx * side;
      if (sdfAt(this.m, x, z) < 1) continue;
      const r = 0.45 + hash3(k, 4, hx) * 0.65, mesh = new THREE.Mesh(this.chunkGeo, this.chunkMat);
      mesh.scale.setScalar(r); mesh.position.set(x, ceilAt(x, z) - 0.6, z); mesh.rotation.set(k, k * 2, k * 3); this.world.add(mesh);
      this.chunks.push({ mesh, vy: -hash3(k, 5, hz) * 3, landed: false, r });
    }
  }
  private stepChunks(dt: number, lx: number, lz: number, car: CarLike): void {
    for (const c of this.chunks) {
      if (c.landed) continue;
      c.vy -= 9.8 * dt; c.mesh.position.y += c.vy * dt; c.mesh.rotation.x += dt * 3;
      const f = floorAt(c.mesh.position.x, c.mesh.position.z) + c.r * 0.6;
      const carY = car.pos.y - this.base.y;
      if (Math.hypot(c.mesh.position.x - lx, c.mesh.position.z - lz) < 1.6 + c.r && c.mesh.position.y < carY + 1.6 && c.mesh.position.y > carY) {
        car.vel.multiplyScalar(0.62); this.host.collide(0.7); c.vy = 2; c.mesh.position.x += Math.sign(c.mesh.position.x - lx || 1) * 1.5;
      }
      if (c.mesh.position.y <= f) { c.mesh.position.y = f; c.landed = true; this.solids.push({ x: c.mesh.position.x, z: c.mesh.position.z, r: c.r * 0.9 }); }
    }
  }
  private clearChunks(): void {
    for (const c of this.chunks) { this.world.remove(c.mesh); const i = this.solids.findIndex((s) => s.x === c.mesh.position.x && s.z === c.mesh.position.z); if (i >= 0) this.solids.splice(i, 1); }
    this.chunks.length = 0;
  }

  private animate(dt: number, now: number, lx: number, lz: number): void {
    for (const t of this.fallTex) t.offset.y += dt * ((t as THREE.Texture & { userData: { speed: number } }).userData.speed ?? 1.6) / 10;
    this.mist.forEach((s, k) => { const ph = now * 0.0006 + k; s.material.opacity = 0.35 + 0.2 * Math.sin(ph); s.scale.setScalar(6 + k + Math.sin(ph * 0.7) * 1.5); });
    for (const g of this.glowMats) {                                                     // the crystals shimmer: each band drifts round its hue and breathes
      const t = now * 0.0007 + g.phase;
      g.mat.emissive.setHSL((g.hsl.h + 0.06 * Math.sin(t) + 1) % 1, g.hsl.s, g.hsl.l);
      g.mat.emissiveIntensity = 1.2 + 0.5 * Math.sin(t * 1.7);
    }
    // the lamp lights go to the lamps nearest the car
    const near = this.lamps.map((p, i) => ({ i, d: (p.x - lx) ** 2 + (p.z - lz) ** 2 })).sort((a, b) => a.d - b.d);
    this.lampLights.forEach((l, k) => { const p = this.lamps[near[k]?.i ?? 0]; l.position.copy(p); });
    void dt;
  }

  // ---------- light: under ground the sun and the sky stay up top ----------
  /** before the frame is drawn: dim the world's sun, sky light and environment; returns the undo for after */
  dimWorld(sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, scene: THREE.Scene): () => void {
    const s = sun.intensity, h = hemi.intensity, env = (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity ?? 1, fog = scene.fog;
    sun.intensity = 0; hemi.intensity = h * 0.06; (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = env * 0.12; scene.fog = null;
    return () => { sun.intensity = s; hemi.intensity = h; (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity = env; scene.fog = fog; };
  }

  private showHud(on: boolean): void {
    if (on && !this.hud) {
      const st = document.createElement('style'); st.textContent = `.mn-hud{position:absolute;top:14px;left:50%;transform:translateX(-50%);display:flex;gap:18px;align-items:center;padding:8px 18px;border-radius:14px;background:rgba(8,8,10,.62);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.12);font:600 14px Outfit,system-ui,sans-serif;color:#eee;pointer-events:none;letter-spacing:.04em}.mn-hud b{color:#ffd34a;font-weight:800}.mn-hud .t{font-variant-numeric:tabular-nums;font-size:18px;color:#fff}`;
      document.head.appendChild(st);
      this.hud = document.createElement('div'); this.hud.className = 'mn-hud'; this.host.hudRoot.appendChild(this.hud);
    }
    if (this.hud) this.hud.style.display = on ? 'flex' : 'none';
  }
  private updateHud(): void {
    if (!this.hud || !this.race) return;
    const r = this.race, lapT = r.done ? r.laps[r.laps.length - 1] ?? 0 : Math.max(0, r.t - r.lapStart);
    const of = 1 + (this.rivals?.rivals.length ?? 0), pos = r.done ? this.finishPos : this.rivals ? this.rivals.position(r.progress()) : 1;
    this.hud.innerHTML = `<span><b>SALT MINE GP</b></span><span>POS <b>${pos}</b>/${of}</span><span>LAP ${Math.min(r.totalLaps, r.lap + 1)}/${r.totalLaps}</span><span class="t">${this.countdown > 0 ? '–' : fmt(lapT)}</span><span>BEST ${Number.isFinite(r.bestLap) ? fmt(r.bestLap) : Number.isFinite(this.best) ? fmt(this.best) : '—'}</span>${r.done ? '<span>drive to the <b>CAGE</b> to go up</span>' : ''}`;
  }
}

const fmt = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const ordinal = (n: number): string => n + (n === 1 ? 'ST' : n === 2 ? 'ND' : n === 3 ? 'RD' : 'TH');

/** a mine crew's race buggy: a tube-frame body in the driver's colour, a roll cage, big dirt tyres, a light bar and the amber mine beacon */
function makeRivalCar(color: number, name: string): THREE.Group {
  const g = new THREE.Group(); g.name = 'mine-rival:' + name;
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1b1b1e, roughness: 0.8 });
  const tube = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.5, metalness: 0.6 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.95 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1cc, emissiveIntensity: 4 });
  const tail = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2010, emissiveIntensity: 2.5 });
  const amber = new THREE.MeshStandardMaterial({ color: 0x664000, emissive: 0xffa000, emissiveIntensity: 5 });
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
  box(1.9, 0.5, 3.6, paint, 0, 0.75, 0);                       // the tub
  box(1.7, 0.3, 1.1, paint, 0, 0.95, 1.35);                    // the nose
  box(1.5, 0.12, 1.6, dark, 0, 1.06, -0.3);                    // the seats under the cage
  for (const [x, z] of [[-0.75, 0.5], [0.75, 0.5], [-0.75, -1.1], [0.75, -1.1]]) box(0.08, 1.0, 0.08, tube, x, 1.5, z);   // the cage posts
  box(1.58, 0.08, 0.08, tube, 0, 2.0, 0.5); box(1.58, 0.08, 0.08, tube, 0, 2.0, -1.1);
  box(0.08, 0.08, 1.68, tube, -0.75, 2.0, -0.3); box(0.08, 0.08, 1.68, tube, 0.75, 2.0, -0.3);
  box(1.3, 0.14, 0.18, lamp, 0, 2.08, 0.5);                    // the light bar
  for (const x of [-0.6, 0.6]) { box(0.34, 0.2, 0.06, lamp, x, 0.92, 1.92); box(0.3, 0.14, 0.06, tail, x, 0.86, -1.82); }
  g.userData.beacon = box(0.22, 0.18, 0.22, amber, 0, 2.18, -1.1);
  const wheels: THREE.Object3D[] = [];
  const wg = new THREE.CylinderGeometry(0.46, 0.46, 0.36, 14); wg.rotateZ(Math.PI / 2);
  for (const [x, z] of [[-1.05, 1.25], [1.05, 1.25], [-1.05, -1.25], [1.05, -1.25]]) { const w = new THREE.Mesh(wg, tyre); w.position.set(x, 0.46, z); w.castShadow = true; g.add(w); wheels.push(w); }
  g.userData.wheels = wheels;
  return g;
}

function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  for (const g0 of list) { const g = g0.index ? g0.toNonIndexed() : g0; g.computeVertexNormals(); pos.push(...(g.attributes.position.array as Float32Array)); nor.push(...(g.attributes.normal.array as Float32Array)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}

/** the mine's machines, built from boxes and wheels: a haul truck, a scoop loader, a continuous miner, a roof bolter, a fuel bowser, a light tower, a conveyor */
export function makeMachine(e: Equip): THREE.Group {
  const g = new THREE.Group(); g.name = 'mine-' + e.kind;
  const yel = new THREE.MeshStandardMaterial({ color: 0xe8a21a, roughness: 0.55, metalness: 0.2 }), dark = new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.7, metalness: 0.3 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.95 }), glass = new THREE.MeshStandardMaterial({ color: 0x1a2a33, roughness: 0.1, metalness: 0.5 });
  const dust = new THREE.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 1 });
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rx = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); return o; };
  const wheel = (r: number, w: number, x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 18).rotateZ(Math.PI / 2), tyre); o.position.set(x, y, z); o.castShadow = true; g.add(o); const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, w + 0.05, 10).rotateZ(Math.PI / 2), yel); hub.position.copy(o.position); g.add(hub); };
  const lamp = (x: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.1), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2cc, emissiveIntensity: 2.5 })); o.position.set(x, y, z); g.add(o); };
  switch (e.kind) {
    case 'haul':
      box(2.6, 0.9, 9.6, dark, 0, 1.6, 0);
      box(4.6, 2.2, 6.6, yel, 0, 3.4, -1.3, -0.04); box(4.6, 0.25, 2.2, yel, 0, 4.55, 3.0);              // the dump bed and its canopy over the cab
      box(4.2, 1.2, 6.0, dust, 0, 4.4, -1.4);                                                            // a load of salt
      box(1.6, 1.6, 1.7, yel, -1.3, 3.0, 3.2); box(1.5, 0.8, 0.05, glass, -1.3, 3.3, 4.06);
      box(2.6, 1.8, 1.4, yel, 0.4, 2.3, 4.3); box(2.2, 0.9, 0.06, dark, 0.4, 2.3, 5.01);                    // the engine and its grille
      for (const x of [-2.05, 2.05]) { wheel(1.2, 0.9, x, 1.2, 3.1); wheel(1.2, 0.9, x, 1.2, -2.9); wheel(1.2, 0.9, x * 0.62, 1.2, -2.9); }
      lamp(-0.8, 2.9, 5.05); lamp(1.6, 2.9, 5.05);
      break;
    case 'loader':
      box(2.6, 1.3, 8.6, yel, 0, 1.4, 0); box(3.0, 1.0, 1.4, dark, 0, 0.9, 4.9); box(1.4, 1.2, 1.4, dark, -0.8, 2.6, -0.8);
      for (const x of [-1.45, 1.45]) { wheel(0.85, 0.7, x, 0.85, 2.6); wheel(0.85, 0.7, x, 0.85, -2.6); }
      lamp(-1, 1.9, 4.2); lamp(1, 1.9, 4.2);
      break;
    case 'miner': {
      box(3.2, 1.6, 9.5, new THREE.MeshStandardMaterial({ color: 0x3d6f8e, roughness: 0.6 }), 0, 1.2, 0); box(1.2, 0.9, 7, dark, 0, 2.3, -1.5);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 3.6, 16).rotateZ(Math.PI / 2), dark); drum.position.set(0, 1.4, 5.3); g.add(drum);
      for (let k = 0; k < 40; k++) { const a = (k / 40) * Math.PI * 8, b = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 5), yel); b.position.set(-1.7 + (k / 40) * 3.4, 1.4 + Math.cos(a) * 1.05, 5.3 + Math.sin(a) * 1.05); b.lookAt(-1.7 + (k / 40) * 3.4 + 0, 1.4 + Math.cos(a) * 3, 5.3 + Math.sin(a) * 3); b.rotateX(Math.PI / 2); g.add(b); }
      lamp(-1.4, 1.9, 4.6); lamp(1.4, 1.9, 4.6);
      break;
    }
    case 'bolter':
      box(2.4, 1.4, 7, new THREE.MeshStandardMaterial({ color: 0xd2541c, roughness: 0.6 }), 0, 1.1, 0);
      for (const x of [-0.7, 0.7]) { box(0.25, 4.2, 0.25, dark, x, 3.6, 2.6); box(0.6, 0.12, 1.2, yel, x, 5.75, 2.6); }
      for (const x of [-1.3, 1.3]) { wheel(0.6, 0.5, x, 0.6, 2.2); wheel(0.6, 0.5, x, 0.6, -2.2); }
      break;
    case 'bowser': {
      box(2.4, 1.6, 2.2, yel, 0, 1.8, 2.8); box(2.0, 0.7, 0.05, glass, 0, 2.2, 3.92);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 4.6, 18).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe9e9e6, roughness: 0.4, metalness: 0.3 })); tank.position.set(0, 2.1, -0.9); g.add(tank);
      box(2.3, 0.3, 4.7, new THREE.MeshStandardMaterial({ color: 0xc8202a }), 0, 2.1, -0.9);
      for (const x of [-1.15, 1.15]) { wheel(0.6, 0.45, x, 0.6, 2.6); wheel(0.6, 0.45, x, 0.6, -2.4); }
      break;
    }
    case 'lights': {
      box(1.6, 0.8, 2.6, yel, 0, 0.8, 0); box(0.18, 6.5, 0.18, dark, 0, 4.4, 0);
      for (const x of [-0.6, 0.6]) for (const y of [7.5, 8.1]) lamp(x, y, 0.15);
      const l = new THREE.PointLight(0xfff0d0, 30, 34, 1.6); l.position.set(0, 7.6, 1.2); g.add(l);
      break;
    }
    case 'conveyor': {
      const L = e.len ?? 200;
      box(1.4, 0.25, L, dark, 0, 3.9, 0); box(1.1, 0.06, L, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }), 0, 4.06, 0);
      for (let z = -L / 2; z <= L / 2; z += 8) { box(0.15, 3.9, 0.15, dark, -7.0, 1.95, z); box(0.15, 3.9, 0.15, dark, 7.0, 1.95, z); box(14.2, 0.15, 0.15, dark, 0, 3.8, z); }
      for (let z = -L / 2; z < L / 2; z += 2.3) { const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.35, 0), dust); s.position.set((Math.sin(z) * 0.2), 4.25, z); s.scale.set(1, 0.6, 1.4); g.add(s); }
      break;
    }
  }
  return g;
}
