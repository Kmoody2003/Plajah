// Channel 8.9 Blue Lantern: the Art Deco club room, built in code from a ClubVenueSpec.
//
// Architecture: black-lacquer wainscot with brass chevron friezes, stepped and fluted pilasters
// with fan sconces, a stepped tray ceiling with blue cove neon, a curved bandstand with risers,
// a sunburst bandshell of stepped arches (or a theatre proscenium and curtain), a mirrored back
// bar, small round tables with lamps, the audience, and haze.
//
// Cost rules (the band's audio render shares this machine's CPU, and the Opus 8.4 hall stalled on
// per-player soft shadows + DoF): static detail is merged per material through SurfaceMerger
// (one draw call each); repeated props (chairs, patrons, bottles, stools) are InstancedMeshes;
// every lamp, sconce and bulb is emissive with its glow drawn as additive Points, never a real
// light; textures are small canvas paintings (clubTextures.ts).

import * as THREE from 'three';
import { SurfaceMerger, flutedShaft } from '../../opus/hallSurfaces';
import type { ClubVenueSpec } from './clubVenues';
import { riserFrontZ } from './clubVenues';
import {
  bandFrontTexture, chevronTexture, curtainTexture, glowTexture, mirrorEtchTexture, parquetTexture,
  plankFloorTexture, smokeTexture, sunburstTexture,
} from './clubTextures';

export interface ClubRoom {
  spec: ClubVenueSpec;
  group: THREE.Group;
  bounds: { xHalf: number; zBack: number; zFront: number; height: number };
  /** Where patrons sit (world), for camera foregrounds and the clapping bob. */
  tableSpots: THREE.Vector3[];
  /** Centre of the bar counter (world) or null. */
  barCentre: THREE.Vector3 | null;
  /** Dance floor rectangle (x half-width, z from..to) or null. */
  dance: { xHalf: number; z0: number; z1: number } | null;
  /** Per-frame animation of the room's moving parts (mirror ball, fans, haze, bulbs, neon). */
  update(t: number, energy: number, camera: THREE.Camera, beat: number): void;
  /** Tint the neon sign and the bulbs with the stop's accent. */
  setAccent(hex: string): void;
  dispose(): void;
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Half annulus (arch band) in the XY plane, opening downward, extruded `depth` toward +z. */
function archBand(rOuter: number, rInner: number, depth: number, segs = 40): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.absarc(0, 0, rOuter, 0, Math.PI, false);
  s.absarc(0, 0, rInner, Math.PI, 0, true);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: segs });
}

/** Half disc facing +z, with UVs spanning the sunburst picture (centre at the bottom middle). */
function sunburstPanel(r: number): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(r, 48, 0, Math.PI);
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (2 * r) + 0.5, Math.max(0, p.getY(i)) / r * 0.94 + 0.04);
  return g;
}

/** Plane with explicit UV repeat (for friezes on keepUV materials). */
function stripPlane(w: number, h: number, repU: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * repU);
  return g;
}

function std(color: number, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

function keepUV<T extends THREE.Material>(m: T): T {
  m.userData.keepUV = true;
  return m;
}

function tile<T extends THREE.Material>(m: T, metres: number): T {
  m.userData.tileM = metres;
  return m;
}

/** A seated patron, merged: hips, torso, shoulders, head. Origin at the floor under the seat. */
function patronGeometry(): THREE.BufferGeometry {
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
  const merged = mergeList(parts);
  merged.computeVertexNormals();
  return merged;
}

/** A deco side chair: round seat, fan back, four legs. Origin on the floor. */
function chairGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0) => {
    g.rotateX(rx);
    g.translate(x, y, z);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  add(new THREE.CylinderGeometry(0.21, 0.2, 0.06, 16), 0, 0.46, 0);
  const back = new THREE.CylinderGeometry(0.22, 0.22, 0.04, 16, 1, false, -Math.PI * 0.42, Math.PI * 0.84);
  add(back, 0, 0.0, 0, Math.PI / 2);
  parts[parts.length - 1].translate(0, 0.76, -0.17);
  for (const [x, z] of [[0.14, 0.14], [-0.14, 0.14], [0.14, -0.14], [-0.14, -0.14]]) add(new THREE.CylinderGeometry(0.014, 0.012, 0.45, 5), x, 0.225, z);
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  return mergeList(parts);
}

function mergeList(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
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

/** Additive glow points (one draw call for every lamp, sconce and bulb in the room). */
function glowPoints(positions: number[], colors: number[], sizes: number): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const m = new THREE.PointsMaterial({
    size: sizes, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}

function neonSignTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 1024, 192);
  g.font = 'italic 700 112px Georgia, "Times New Roman", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.shadowColor = '#ffffff';
  g.shadowBlur = 26;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 7;
  g.strokeText(text, 512, 100);
  g.shadowBlur = 8;
  g.lineWidth = 3;
  g.strokeText(text, 512, 100);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Build the room. Pass `yieldFn` to spread the work over frames (it is awaited between stages). */
export async function buildClubRoom(spec: ClubVenueSpec, yieldFn: () => Promise<void> = async () => {}): Promise<ClubRoom> {
  const group = new THREE.Group();
  group.name = `ClubRoom:${spec.id}`;
  const P = spec.palette;
  const W = spec.width, H = spec.height;
  const xHalf = W / 2;
  const zBack = -spec.bandD - 0.8;
  const zFront = zBack + spec.length;
  const r = rng(spec.id.length * 7919 + Math.round(W * 13));
  const disposables: Array<{ dispose(): void }> = [];

  // ── materials ────────────────────────────────────────────────────────────────────────────
  const lacquer = tile(std(P.lacquer, 0.14, 0.0, { envMapIntensity: 1.1 }), 2);
  const brass = tile(std(P.brass, 0.3, 1.0, { envMapIntensity: 1.25 }), 1);
  const wall = tile(std(P.wall, 0.86), 2);
  const ceiling = tile(std(P.ceiling, 0.92), 2);
  const floorTex = plankFloorTexture();
  const floor = tile(std(P.floor, 0.42, 0, { map: floorTex, envMapIntensity: 0.6 }), 2.6);
  const parquet = tile(std(0xffffff, 0.3, 0, { map: parquetTexture(), color: new THREE.Color(P.floor).lerp(new THREE.Color(0xffffff), 0.35), envMapIntensity: 0.7 }), 3.2);
  const shellPlaster = tile(std(P.shell, 0.6, 0.15), 2);
  const sunburst = keepUV(std(0xffffff, 0.42, 0.45, { map: sunburstTexture(), envMapIntensity: 0.9 }));
  const chevron = keepUV(std(0xffffff, 0.35, 0.55, { map: chevronTexture(), envMapIntensity: 1.0 }));
  const mirror = keepUV(std(0xb4bcc8, 0.05, 1.0, { roughnessMap: mirrorEtchTexture(), envMapIntensity: 1.5 }));
  const velvet = keepUV(std(P.velvet, 0.95, 0, { map: curtainTexture() }));
  const cove = new THREE.MeshBasicMaterial({ color: spec.cove, toneMapped: false });
  const amber = new THREE.MeshBasicMaterial({ color: 0xffb46a, toneMapped: false });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8, toneMapped: false });
  const tableTop = std(0x0a0a0d, 0.12, 0, { envMapIntensity: 1.2 });
  const darkWood = tile(std(0x2a160c, 0.38, 0, { map: floorTex }), 1.4);
  disposables.push(lacquer, brass, wall, ceiling, floor, parquet, shellPlaster, sunburst, chevron, mirror, velvet, cove, amber, bulbMat, tableTop, darkWood);

  const m = new SurfaceMerger();
  const glowPos: number[] = [];
  const glowCol: number[] = [];
  const glow = (x: number, y: number, z: number, c: THREE.Color, k = 1) => {
    glowPos.push(x, y, z);
    glowCol.push(c.r * k, c.g * k, c.b * k);
  };
  const warm = new THREE.Color(0xffa860);
  const blueC = new THREE.Color(spec.cove);

  // ── floor, walls, ceiling ────────────────────────────────────────────────────────────────
  m.box(floor, W, 0.1, spec.length, 0, -0.05, (zBack + zFront) / 2);
  const wainH = Math.min(1.35, H * 0.34);
  // side walls: lacquer wainscot, upper wall, chevron friezes
  for (const sx of [-1, 1]) {
    const x = sx * (xHalf + 0.1);
    m.box(lacquer, 0.2, wainH, spec.length, x, wainH / 2, (zBack + zFront) / 2);
    m.box(wall, 0.2, H - wainH, spec.length, x, wainH + (H - wainH) / 2, (zBack + zFront) / 2);
    const fr = stripPlane(spec.length, 0.24, spec.length / 1.0);
    m.add(chevron, fr, sx * (xHalf - 0.005), wainH + 0.12, (zBack + zFront) / 2, 0, -sx * Math.PI / 2, 0);
    m.add(brass, new THREE.BoxGeometry(0.04, 0.04, spec.length), sx * (xHalf - 0.01), wainH + 0.26, (zBack + zFront) / 2);
    const top = stripPlane(spec.length, 0.3, spec.length / 1.2);
    m.add(chevron, top, sx * (xHalf - 0.005), H - 0.3, (zBack + zFront) / 2, 0, -sx * Math.PI / 2, 0);
  }
  // back wall (behind the band) and front wall (behind the audience)
  m.box(wall, W + 0.4, H, 0.2, 0, H / 2, zBack - 0.1);
  m.box(lacquer, W + 0.4, wainH, 0.2, 0, wainH / 2, zFront + 0.1);
  m.box(wall, W + 0.4, H - wainH, 0.2, 0, wainH + (H - wainH) / 2, zFront + 0.1);
  // stepped tray ceiling with cove neon in each step
  m.box(ceiling, W + 0.4, 0.1, spec.length, 0, H + 0.05, (zBack + zFront) / 2);
  const steps = H > 5 ? 3 : 1;
  for (let k = 0; k < steps; k++) {
    const inset = 0.5 + k * Math.min(1.6, W * 0.06);
    const drop = (steps - k) * Math.min(0.32, H * 0.04);
    const w = W - inset * 2, l = spec.length - inset * 2;
    const zc = (zBack + zFront) / 2;
    // frame of the step (four soffit bars)
    for (const [bw, bl, bx, bz] of [[w, 0.5, 0, zc - l / 2], [w, 0.5, 0, zc + l / 2], [0.5, l, -w / 2, zc], [0.5, l, w / 2, zc]] as const) {
      m.box(ceiling, bw, drop, bl, bx, H - drop / 2, bz);
    }
    // neon line along the inner lip
    const y = H - drop - 0.012;
    m.box(cove, w - 0.5, 0.025, 0.025, 0, y, zc - l / 2 + 0.26);
    m.box(cove, w - 0.5, 0.025, 0.025, 0, y, zc + l / 2 - 0.26);
    m.box(cove, 0.025, 0.025, l - 0.5, -w / 2 + 0.26, y, zc);
    m.box(cove, 0.025, 0.025, l - 0.5, w / 2 - 0.26, y, zc);
  }
  await yieldFn();

  // ── pilasters: stepped plinth, fluted lacquer shaft, brass stepped capital, fan sconce ───────
  const colR = Math.min(0.26, 0.1 + H * 0.02);
  const colZ0 = 0.6, colZ1 = zFront - 1.6;
  for (let i = 0; i < spec.columns; i++) {
    const z = colZ0 + (spec.columns === 1 ? 0 : (i / (spec.columns - 1)) * (colZ1 - colZ0));
    for (const sx of [-1, 1]) {
      const x = sx * (xHalf - colR * 0.6);
      m.box(lacquer, colR * 3, 0.22, colR * 3, x, 0.11, z);
      m.box(brass, colR * 2.6, 0.06, colR * 2.6, x, 0.25, z);
      const shaftH = H - 0.9;
      m.add(lacquer, flutedShaft(colR, shaftH, 10), x, 0.28 + shaftH / 2, z);
      // stepped capital, three setbacks
      for (let k = 0; k < 3; k++) m.box(brass, colR * (2.2 + k * 0.5), 0.1, colR * (2.2 + k * 0.5), x, H - 0.62 + k * 0.1, z);
      m.box(lacquer, colR * 3.6, H - (H - 0.32), colR * 3.6, x, H - 0.16, z);
      // fan sconce at two thirds height, facing the room
      const sy = Math.min(2.2, H * 0.6);
      const fan = new THREE.CircleGeometry(colR * 1.6, 12, 0, Math.PI);
      m.add(amber, fan, x - sx * (colR + 0.03), sy, z, 0, -sx * Math.PI / 2, 0);
      m.add(brass, new THREE.BoxGeometry(0.03, 0.06, colR * 3.4), x - sx * (colR + 0.02), sy - 0.02, z);
      glow(x - sx * (colR + 0.12), sy + 0.15, z, warm, 0.55);
      glow(x - sx * (colR + 0.06), sy + 0.7, z, warm, 0.18);
    }
  }
  await yieldFn();

  // ── the bandstand: curved deck, risers, brass nosing, footlights ─────────────────────────────
  const bw = spec.bandW, bd = spec.bandD;
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-bw / 2, bd);
  deckShape.lineTo(bw / 2, bd);
  deckShape.lineTo(bw / 2, 0.1);
  deckShape.quadraticCurveTo(0, -0.9, -bw / 2, 0.1);
  deckShape.closePath();
  const deck = new THREE.ExtrudeGeometry(deckShape, { depth: spec.deckH, bevelEnabled: false, curveSegments: 24 });
  deck.rotateX(-Math.PI / 2);
  m.add(lacquer, deck, 0, 0, 0);
  // the deck top in dark wood
  const deckTopShape = deckShape.clone();
  const deckTop = new THREE.ShapeGeometry(deckTopShape, 24);
  deckTop.rotateX(-Math.PI / 2);
  m.add(darkWood, deckTop, 0, spec.deckH + 0.004, 0);
  // brass nosing along the curved front, and footlight bulbs
  const curve = new THREE.QuadraticBezierCurve(new THREE.Vector2(bw / 2, 0.1), new THREE.Vector2(0, -0.9), new THREE.Vector2(-bw / 2, 0.1));
  const nose = curve.getSpacedPoints(32);
  for (let i = 0; i < nose.length - 1; i++) {
    const a = nose[i], b = nose[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    m.add(brass, new THREE.BoxGeometry(len + 0.01, 0.05, 0.05), (a.x + b.x) / 2, spec.deckH - 0.02, -(a.y + b.y) / 2, 0, ang, 0);
    if (i % 2 === 0) {
      m.add(bulbMat, new THREE.SphereGeometry(0.025, 6, 4), a.x, spec.deckH * 0.45, -a.y + 0.01);
      glow(a.x, spec.deckH * 0.45, -a.y + 0.05, warm, 0.25);
    }
  }
  // risers
  for (let t = 1; t <= 3; t++) {
    const zf = riserFrontZ(spec, t);
    const depth = zf + bd;
    if (depth <= 0.3) continue;
    const rw = bw * (0.94 - t * 0.04);
    const y0 = spec.deckH + (t - 1) * spec.riserH;
    m.box(lacquer, rw, spec.riserH, depth, 0, y0 + spec.riserH / 2, zf - depth / 2);
    m.box(darkWood, rw, 0.006, depth, 0, y0 + spec.riserH + 0.003, zf - depth / 2);
    m.box(brass, rw, 0.035, 0.035, 0, y0 + spec.riserH - 0.0175, zf);
    m.box(cove, rw - 0.2, 0.012, 0.012, 0, y0 + 0.02, zf + 0.006);
  }
  // steps up to the stand, stage right
  for (let k = 0; k < 3; k++) m.box(lacquer, 0.9, spec.deckH * ((k + 1) / 3), 0.32, bw / 2 - 0.6, (spec.deckH * ((k + 1) / 3)) / 2, 0.55 - k * 0.32 + 0.32);
  await yieldFn();

  // ── bandshell ───────────────────────────────────────────────────────────────────────────────
  const shellZ = -bd - 0.35;
  const shellTop = spec.shell === 'arches' ? Math.min(H - 0.15 - spec.deckH, bw * 0.58) : spec.shell === 'ballroom' ? Math.min(H - 1.2 - spec.deckH, bw * 0.55) : 0;
  if (spec.shell === 'arches' || spec.shell === 'ballroom') {
    const rings = spec.shell === 'ballroom' ? 6 : 4;
    const R0 = bw * 0.52;
    const sy = shellTop / R0;
    const band = R0 / (rings + 2.2);
    for (let k = 0; k < rings; k++) {
      const ro = R0 - k * band, ri = ro - band * 0.62;
      const z = shellZ - 0.35 + k * 0.12;
      const g = archBand(ro, ri, 0.12);
      g.scale(1, sy, 1);
      m.add(k % 2 ? brass : lacquer, g, 0, spec.deckH, z);
      // neon in the channel between this band and the next
      const neon = new THREE.TorusGeometry(ri - band * 0.19, 0.016, 5, 56, Math.PI);
      neon.scale(1, sy, 1);
      m.add(cove, neon, 0, spec.deckH, z + 0.13);
    }
    const rIn = R0 - rings * band + band * 0.3;
    const panel = sunburstPanel(rIn + band * 0.4);
    panel.scale(1, sy, 1);
    m.add(sunburst, panel, 0, spec.deckH, shellZ - 0.42);
    // shell surround (plaster), filling between the arches and the back wall
    m.box(shellPlaster, bw * 1.25, H, 0.1, 0, H / 2, zBack + 0.06);
    // deco setback fins either side of the shell
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const fh = shellTop * (0.95 - k * 0.16);
        m.box(k % 2 ? brass : lacquer, 0.16, fh, 0.22, sx * (R0 + 0.15 + k * 0.2), spec.deckH + fh / 2, shellZ - 0.3 + k * 0.05);
      }
      m.box(cove, 0.02, shellTop * 0.9, 0.02, sx * (R0 + 0.07), spec.deckH + shellTop * 0.45, shellZ - 0.17);
    }
    if (spec.shell === 'ballroom') {
      // a crown of stepped brass over the shell and a band-name panel
      for (let k = 0; k < 3; k++) m.box(brass, bw * (0.5 - k * 0.12), 0.12, 0.2, 0, spec.deckH + shellTop + 0.1 + k * 0.14, shellZ - 0.35);
    }
  } else {
    // theatre: stepped proscenium towers, header, curtain, marquee bulbs
    const pw = bw + 1.2, ph = Math.min(H * 0.72, 9);
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        const tw = 1.2 - k * 0.3;
        m.box(k === 1 ? brass : lacquer, tw, ph + 1.2 - k * 0.6, 0.6 + k * 0.1, sx * (pw / 2 + tw / 2 - k * 0.05), (ph + 1.2 - k * 0.6) / 2, 0.15 - k * 0.12);
      }
      const fr = stripPlane(0.5, ph, 1);
      fr.rotateZ(Math.PI / 2);
      m.add(chevron, fr, sx * (pw / 2 + 0.35), ph / 2, 0.47);
    }
    m.box(lacquer, pw + 2.4, 1.4, 0.7, 0, ph + 0.7, 0.15);
    const hdr = stripPlane(pw + 2.2, 0.45, (pw + 2.2) / 1.6);
    m.add(chevron, hdr, 0, ph + 0.5, 0.51);
    // curtain behind the band: folds displaced in z
    const cur = new THREE.PlaneGeometry(pw, ph, 96, 1);
    const cp = cur.getAttribute('position');
    const cuv = cur.getAttribute('uv');
    for (let i = 0; i < cp.count; i++) {
      cp.setZ(i, Math.sin((cp.getX(i) / pw) * Math.PI * 24) * 0.09);
      cuv.setX(i, cuv.getX(i) * 6);
    }
    cur.computeVertexNormals();
    m.add(velvet, cur, 0, ph / 2, -bd - 0.25);
    // valance swag
    const val = new THREE.PlaneGeometry(pw, 1.1, 96, 1);
    const vp = val.getAttribute('position');
    const vuv = val.getAttribute('uv');
    for (let i = 0; i < vp.count; i++) {
      vp.setZ(i, Math.sin((vp.getX(i) / pw) * Math.PI * 30) * 0.06);
      if (vp.getY(i) < 0) vp.setY(i, vp.getY(i) - 0.25 * Math.abs(Math.sin((vp.getX(i) / pw) * Math.PI * 5)));
      vuv.setX(i, vuv.getX(i) * 8);
    }
    val.computeVertexNormals();
    m.add(velvet, val, 0, ph - 0.5, -0.1);
    m.box(wall, W + 0.4, H, 0.2, 0, H / 2, -bd - 0.6);
  }
  await yieldFn();

  // ── neon sign (stop accent colour) ──────────────────────────────────────────────────────────
  const signTex = neonSignTexture(spec.name.replace(/^The /, ''));
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0x6aa0ff, toneMapped: false });
  disposables.push(signTex, signMat);
  const signW = Math.min(W * 0.45, 4.2);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signW * 0.1875), signMat);
  if (spec.shell === 'proscenium') sign.position.set(0, Math.min(H * 0.72, 9) + 1.6, 0.52);
  else sign.position.set(0, Math.min(H - 0.35, spec.deckH + shellTop + (spec.shell === 'ballroom' ? 0.9 : 0.3)), shellZ - 0.1);
  if (spec.shell === 'arches' && sign.position.y < spec.deckH + shellTop + 0.1) {
    // low cellar: the sign goes on the left wall over the bar instead
    sign.position.set(-xHalf + 0.02, H - 0.62, zFront - spec.length * 0.42);
    sign.rotation.y = Math.PI / 2;
  }
  group.add(sign);

  // ── the bar: lacquer counter with brass fluting, mirrored back bar, bottles, stools ─────────
  let barCentre: THREE.Vector3 | null = null;
  let bottles: THREE.InstancedMesh | null = null;
  let stools: THREE.InstancedMesh | null = null;
  if (spec.bar) {
    const barLen = Math.min(6.5, spec.length * 0.32);
    const bz = zFront - spec.length * 0.42;
    const bx = -xHalf + 1.55;
    barCentre = new THREE.Vector3(bx, 1.1, bz);
    m.box(lacquer, 0.62, 1.02, barLen, bx, 0.51, bz);
    for (let k = 0; k < Math.floor(barLen / 0.16); k++) m.box(brass, 0.03, 0.86, 0.035, bx + 0.32, 0.5, bz - barLen / 2 + 0.1 + k * 0.16);
    m.box(darkWood, 0.78, 0.05, barLen + 0.1, bx + 0.04, 1.045, bz);
    m.add(brass, new THREE.CylinderGeometry(0.022, 0.022, barLen, 8), bx + 0.46, 0.22, bz, Math.PI / 2, 0, 0);
    m.add(brass, new THREE.CylinderGeometry(0.018, 0.018, barLen, 8), bx + 0.44, 1.09, bz, Math.PI / 2, 0, 0);
    // back bar: mirror panels behind two glass shelves, a stepped arch above
    const mx = -xHalf + 0.03;
    const mirrorGeo = new THREE.PlaneGeometry(barLen, Math.min(1.5, H - 1.6));
    m.add(mirror, mirrorGeo, mx, 1.3 + Math.min(1.5, H - 1.6) / 2, bz, 0, Math.PI / 2, 0);
    m.box(lacquer, 0.5, 0.95, barLen, -xHalf + 0.25, 0.475, bz);
    for (const sy of [1.45, 1.95]) {
      m.box(brass, 0.28, 0.02, barLen - 0.2, -xHalf + 0.17, sy, bz);
      m.box(amber, 0.02, 0.012, barLen - 0.3, -xHalf + 0.3, sy - 0.02, bz);
      glow(-xHalf + 0.35, sy + 0.1, bz - barLen * 0.25, warm, 0.22);
      glow(-xHalf + 0.35, sy + 0.1, bz + barLen * 0.25, warm, 0.22);
    }
    for (let k = 0; k < 3; k++) {
      const aw = barLen * (1.04 - k * 0.14);
      m.box(k % 2 ? brass : lacquer, 0.3, 0.12, aw, -xHalf + 0.15, Math.min(H - 0.2, 1.32 + Math.min(1.5, H - 1.6)) + k * 0.12, bz);
    }
    // bottles: one instanced mesh, amber/green/clear glass, backlit by the shelf strips
    const bottleGeo = new THREE.LatheGeometry([
      [0, 0], [0.04, 0], [0.042, 0.02], [0.042, 0.19], [0.03, 0.23], [0.014, 0.26], [0.014, 0.31], [0, 0.31],
    ].map(([x, y]) => new THREE.Vector2(x, y)), 8);
    const bottleMat = new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.85, envMapIntensity: 1.4 });
    disposables.push(bottleGeo, bottleMat);
    const per = Math.floor((barLen - 0.4) / 0.11);
    bottles = new THREE.InstancedMesh(bottleGeo, bottleMat, per * 2);
    const mt = new THREE.Matrix4();
    const glass = [0x6a3a10, 0x2a4a22, 0xb0b8c0, 0x7a1a14, 0x9a6a2a];
    let n = 0;
    for (const sy of [1.47, 1.97]) {
      for (let k = 0; k < per; k++) {
        const s = 0.85 + r() * 0.35;
        mt.makeScale(s, s * (0.9 + r() * 0.3), s).setPosition(-xHalf + 0.16 + (r() - 0.5) * 0.06, sy, bz - barLen / 2 + 0.25 + k * 0.11);
        bottles.setMatrixAt(n, mt);
        bottles.setColorAt(n, new THREE.Color(glass[Math.floor(r() * glass.length)]));
        n++;
      }
    }
    group.add(bottles);
    // stools
    const stoolParts = [new THREE.CylinderGeometry(0.19, 0.18, 0.08, 14), new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6), new THREE.CylinderGeometry(0.2, 0.22, 0.03, 14)];
    stoolParts[0].translate(0, 0.76, 0);
    stoolParts[1].translate(0, 0.38, 0);
    stoolParts[2].translate(0, 0.015, 0);
    const stoolGeo = mergeList(stoolParts.map((g) => { const ng = g.toNonIndexed(); g.dispose(); for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k); return ng; }));
    const stoolMat = std(0x5a1420, 0.5, 0.3, { envMapIntensity: 1.1 });
    disposables.push(stoolGeo, stoolMat);
    const nStools = Math.floor(barLen / 0.7);
    stools = new THREE.InstancedMesh(stoolGeo, stoolMat, nStools);
    for (let k = 0; k < nStools; k++) {
      mt.makeTranslation(bx + 0.8, 0, bz - barLen / 2 + 0.35 + k * 0.7);
      stools.setMatrixAt(k, mt);
    }
    group.add(stools);
  }
  await yieldFn();

  // ── audience: tables with lamps (or theatre rows), chairs, patrons ─────────────────────────
  const tableSpots: THREE.Vector3[] = [];
  let dance: ClubRoom['dance'] = null;
  const chairSpots: Array<{ x: number; z: number; ry: number }> = [];
  const patronSpots: Array<{ x: number; z: number; ry: number; y: number }> = [];
  if (spec.seating === 'rows') {
    const z0 = 2.6, rowGap = 0.95;
    const rows = Math.floor((zFront - 2.5 - z0) / rowGap);
    for (let i = 0; i < rows; i++) {
      const z = z0 + i * rowGap;
      const curveK = 0.012 * i;
      for (let x = -xHalf + 1.6; x <= xHalf - 1.6; x += 0.56) {
        if (Math.abs(x) < 0.6) continue; // centre aisle
        const zz = z + x * x * curveK * 0.08;
        chairSpots.push({ x, z: zz, ry: Math.PI + Math.atan2(x, zz + 6) * 0.3 });
        if (r() < 0.62) patronSpots.push({ x, z: zz + 0.02, ry: Math.PI + Math.atan2(x, zz + 6) * 0.3, y: 0 });
      }
    }
  } else {
    if (spec.seating === 'dance') {
      const dw = Math.min(spec.bandW * 0.9, W - 5), dl = Math.min(spec.length * 0.3, 9);
      dance = { xHalf: dw / 2, z0: 1.0, z1: 1.0 + dl };
      m.box(parquet, dw, 0.012, dl, 0, 0.006, 1.0 + dl / 2);
      m.box(brass, dw + 0.06, 0.014, 0.05, 0, 0.007, 1.0);
      m.box(brass, dw + 0.06, 0.014, 0.05, 0, 0.007, 1.0 + dl);
      m.box(brass, 0.05, 0.014, dl, -dw / 2, 0.007, 1.0 + dl / 2);
      m.box(brass, 0.05, 0.014, dl, dw / 2, 0.007, 1.0 + dl / 2);
    }
    // tables on a jittered grid, avoiding the dance floor, the bar and the steps
    const cand: Array<[number, number]> = [];
    const gx = W < 9 ? 1.45 : 1.7, gz = 1.75;
    for (let z = 1.6; z < zFront - 1.6; z += gz) {
      for (let x = -xHalf + 1.3; x <= xHalf - 1.2; x += gx) {
        const jx = x + (r() - 0.5) * 0.4, jz = z + (r() - 0.5) * 0.4;
        if (dance && Math.abs(jx) < dance.xHalf + 0.9 && jz > dance.z0 - 0.6 && jz < dance.z1 + 0.6) continue;
        if (barCentre && jx < barCentre.x + 1.25 && Math.abs(jz - barCentre.z) < 3.6) continue;
        if (jz < 1.5 && Math.abs(jx) < spec.bandW / 2) continue;
        // the singer's aisle from the house to the bandstand steps (clubSinger.ts walks it)
        if (Math.abs(jx - (spec.bandW / 2 - 0.15)) < 1.05 && jz < 4.6) continue;
        cand.push([jx, jz]);
      }
    }
    cand.sort((a, b) => a[1] - b[1] + (Math.abs(a[0]) - Math.abs(b[0])) * 0.2);
    const tables = cand.slice(0, spec.tables);
    const lampY = 0.74 + 0.36;
    for (const [x, z] of tables) {
      tableSpots.push(new THREE.Vector3(x, 0.76, z));
      m.add(tableTop, new THREE.CylinderGeometry(0.36, 0.36, 0.03, 24), x, 0.74, z);
      m.add(brass, new THREE.TorusGeometry(0.36, 0.012, 4, 32), x, 0.74, z, Math.PI / 2, 0, 0);
      m.add(lacquer, new THREE.CylinderGeometry(0.035, 0.05, 0.72, 8), x, 0.37, z);
      m.add(brass, new THREE.CylinderGeometry(0.2, 0.22, 0.03, 16), x, 0.015, z);
      // lamp: brass stem, stepped shade (emissive), light pool on the table top
      m.add(brass, new THREE.CylinderGeometry(0.008, 0.012, 0.26, 6), x, 0.88, z);
      m.add(amber, new THREE.CylinderGeometry(0.05, 0.085, 0.1, 12, 1, true), x, lampY - 0.02, z);
      m.add(brass, new THREE.TorusGeometry(0.085, 0.006, 4, 16), x, lampY - 0.07, z, Math.PI / 2, 0, 0);
      glow(x, lampY - 0.03, z, warm, 0.9);
      glow(x, 0.77, z, warm, 0.35);
      // two or three chairs facing the stand
      const nC = r() < 0.4 ? 3 : 2;
      for (let c = 0; c < nC; c++) {
        const a = Math.PI * 0.25 + (c / Math.max(1, nC - 1)) * Math.PI * 0.5 + (nC === 3 ? -0.2 : 0);
        const cx = x + Math.cos(a) * 0.55, cz = z + Math.sin(a) * 0.55;
        const ry = Math.atan2(-(cx - x * 0.3), -(cz + 2));
        chairSpots.push({ x: cx, z: cz, ry });
        if (r() < 0.78) patronSpots.push({ x: cx, z: cz, ry, y: 0 });
      }
    }
  }
  const chairGeo = chairGeometry();
  const chairMat = std(0x120c0a, 0.35, 0.2, { envMapIntensity: 1.0 });
  const chairs = new THREE.InstancedMesh(chairGeo, spec.seating === 'rows' ? std(P.velvet, 0.9) : chairMat, Math.max(1, chairSpots.length));
  disposables.push(chairGeo, chairMat, chairs.material as THREE.Material);
  const mt = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  chairSpots.forEach((c, i) => {
    mt.compose(new THREE.Vector3(c.x, 0, c.z), q.setFromAxisAngle(up, c.ry), one);
    chairs.setMatrixAt(i, mt);
  });
  chairs.count = chairSpots.length;
  group.add(chairs);

  const patronGeo = patronGeometry();
  const patronMat = std(0xffffff, 0.75, 0.05);
  disposables.push(patronGeo, patronMat);
  const patrons = new THREE.InstancedMesh(patronGeo, patronMat, Math.max(1, patronSpots.length));
  const clothes = [0x101014, 0x1a1418, 0x14161e, 0x2a1a20, 0x0e1416, 0x3a2a24, 0x241a3a, 0x3a1420];
  const patronBase: THREE.Matrix4[] = [];
  patronSpots.forEach((p, i) => {
    mt.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(up, p.ry), one.clone().multiplyScalar(0.94 + r() * 0.12));
    patronBase.push(mt.clone());
    patrons.setMatrixAt(i, mt);
    patrons.setColorAt(i, new THREE.Color(clothes[Math.floor(r() * clothes.length)]));
  });
  patrons.count = patronSpots.length;
  group.add(patrons);
  await yieldFn();

  // ── ceiling piece ──────────────────────────────────────────────────────────────────────────
  let mirrorBall: THREE.Mesh | null = null;
  const fans: THREE.Object3D[] = [];
  if (spec.ceilingPiece === 'mirrorBall') {
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xd8dde6, metalness: 1, roughness: 0.08, flatShading: true, envMapIntensity: 1.8 });
    disposables.push(ballMat);
    mirrorBall = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 3), ballMat);
    mirrorBall.position.set(0, H - 1.6, (dance ? (dance.z0 + dance.z1) / 2 : 4));
    group.add(mirrorBall);
    m.add(brass, new THREE.CylinderGeometry(0.01, 0.01, 1.05, 4), 0, H - 0.52, mirrorBall.position.z);
  } else if (spec.ceilingPiece === 'fans') {
    const fanMat = std(0x2a1a10, 0.5, 0.2);
    disposables.push(fanMat);
    for (const fz of [3, 8, 13].filter((z) => z < zFront - 2)) {
      for (const fx of [-W * 0.22, W * 0.22]) {
        const fan = new THREE.Group();
        for (let k = 0; k < 4; k++) {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.012, 0.12), fanMat);
          blade.position.x = 0.36;
          const arm = new THREE.Group();
          arm.rotation.y = (k / 4) * Math.PI * 2;
          arm.add(blade);
          fan.add(arm);
        }
        fan.position.set(fx, H - 0.85, fz);
        group.add(fan);
        fans.push(fan);
        m.add(brass, new THREE.CylinderGeometry(0.012, 0.012, 0.8, 4), fx, H - 0.42, fz);
        m.add(brass, new THREE.CylinderGeometry(0.09, 0.07, 0.14, 10), fx, H - 0.85, fz);
      }
    }
  } else if (spec.ceilingPiece === 'chandelier') {
    // a deco tiered chandelier over the house: stacked glowing rings
    const cz = 9;
    for (let k = 0; k < 4; k++) {
      const rr = 1.6 - k * 0.32;
      m.add(brass, new THREE.TorusGeometry(rr, 0.03, 5, 40), 0, H - 2.4 - k * 0.32, cz, Math.PI / 2, 0, 0);
      m.add(amber, new THREE.TorusGeometry(rr - 0.06, 0.02, 4, 40), 0, H - 2.43 - k * 0.32, cz, Math.PI / 2, 0, 0);
      for (let j = 0; j < 6; j++) glow(Math.cos((j / 6) * Math.PI * 2) * rr, H - 2.45 - k * 0.32, cz + Math.sin((j / 6) * Math.PI * 2) * rr, warm, 0.3);
    }
    m.add(brass, new THREE.CylinderGeometry(0.02, 0.02, 2.2, 5), 0, H - 1.1, cz);
  }

  // marquee bulbs around the proscenium (theatre) or the shell crown (ballroom): chasing Points
  const bulbPos: number[] = [];
  if (spec.shell === 'proscenium') {
    const pw = bw + 1.2, ph = Math.min(H * 0.72, 9);
    const n = 44;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      let x: number, y: number;
      if (t < 0.3) { x = -pw / 2 - 0.05; y = (t / 0.3) * ph; }
      else if (t < 0.7) { x = -pw / 2 + ((t - 0.3) / 0.4) * pw; y = ph + 0.05; }
      else { x = pw / 2 + 0.05; y = ((1 - t) / 0.3) * ph; }
      bulbPos.push(x, y, 0.5);
      m.add(bulbMat, new THREE.SphereGeometry(0.045, 6, 4), x, y, 0.48);
    }
  }
  const bulbCol = new Float32Array(bulbPos.length);
  const bulbs = bulbPos.length ? glowPoints(bulbPos, Array.from(bulbCol), 0.5) : null;
  if (bulbs) group.add(bulbs);

  // ── merge the static architecture, add the glows ───────────────────────────────────────────
  const merged = m.build(group, `club_${spec.id}`);
  for (const mesh of merged) disposables.push(mesh.geometry);
  const glows = glowPoints(glowPos, glowCol, 0.9);
  group.add(glows);
  disposables.push(glows.geometry, glows.material as THREE.Material);
  if (bulbs) disposables.push(bulbs.geometry, bulbs.material as THREE.Material);

  // haze: soft smoke billboards drifting slowly, tinted by the blue
  const smokeMat = new THREE.MeshBasicMaterial({
    map: smokeTexture(), color: new THREE.Color(spec.blue).lerp(new THREE.Color(0xffffff), 0.35), transparent: true,
    opacity: 0.11, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  disposables.push(smokeMat);
  const smoke: Array<{ mesh: THREE.Mesh; x: number; y: number; z: number; ph: number; s: number }> = [];
  const smokeGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(smokeGeo);
  const nSmoke = 7;
  for (let i = 0; i < nSmoke; i++) {
    const s = Math.min(H * 1.2, 2.2 + r() * Math.min(5, W * 0.25));
    const mesh = new THREE.Mesh(smokeGeo, smokeMat);
    mesh.scale.set(s, s, 1);
    const x = (r() - 0.5) * W * 0.8;
    const y = Math.min(H - s * 0.3, spec.deckH + 1.2 + r() * H * 0.3);
    const z = -bd * 0.6 + r() * Math.min(10, spec.length * 0.5);
    mesh.position.set(x, y, z);
    mesh.renderOrder = 5;
    group.add(mesh);
    smoke.push({ mesh, x, y, z, ph: r() * Math.PI * 2, s });
  }

  // band fronts for big band sections are placed by the cast; expose the texture through userData
  group.userData.bandFront = bandFrontTexture();

  const accent = new THREE.Color(0x6aa0ff);
  const tmpQ = new THREE.Quaternion();
  const bobM = new THREE.Matrix4();
  const bobP = new THREE.Vector3();
  const bobQ = new THREE.Quaternion();
  const bobS = new THREE.Vector3();
  let lastBob = -1;

  return {
    spec,
    group,
    bounds: { xHalf, zBack, zFront, height: H },
    tableSpots,
    barCentre,
    dance,
    update(t, energy, camera, beat) {
      if (mirrorBall) mirrorBall.rotation.y = t * 0.25;
      for (const f of fans) f.rotation.y = t * 1.6;
      camera.getWorldQuaternion(tmpQ);
      for (const s of smoke) {
        s.mesh.quaternion.copy(tmpQ);
        s.mesh.position.set(s.x + Math.sin(t * 0.05 + s.ph) * 0.8, s.y + Math.sin(t * 0.07 + s.ph * 1.3) * 0.25, s.z + Math.cos(t * 0.04 + s.ph) * 0.5);
      }
      smokeMat.opacity = 0.08 + 0.05 * energy;
      // neon: a faint hum and the odd flicker
      const flick = Math.sin(t * 31) * Math.sin(t * 7.3) > 0.985 ? 0.55 : 1;
      signMat.color.copy(accent).multiplyScalar((0.9 + 0.1 * Math.sin(t * 2.1)) * flick);
      cove.color.set(spec.cove).multiplyScalar(0.75 + 0.35 * energy);
      if (bulbs) {
        const col = bulbs.geometry.getAttribute('color') as THREE.BufferAttribute;
        const step = Math.floor(t * 5);
        for (let i = 0; i < col.count; i++) {
          const on = (i + step) % 3 === 0 ? 1 : 0.25;
          col.setXYZ(i, on, on * 0.85, on * 0.55);
        }
        col.needsUpdate = true;
      }
      // patrons nod with the beat (a few at a time; updated ~12 times a second)
      const slot = Math.floor(t * 12);
      if (slot !== lastBob && patronBase.length) {
        lastBob = slot;
        const ph = beat * Math.PI * 2;
        for (let i = 0; i < patronBase.length; i++) {
          if ((i * 7) % 3 !== slot % 3) continue;
          patronBase[i].decompose(bobP, bobQ, bobS);
          const nod = (i % 4 === 0 ? 0.012 : 0.005) * (0.4 + energy) * Math.max(0, Math.sin(ph + i));
          bobP.y += nod;
          bobM.compose(bobP, bobQ, bobS);
          patrons.setMatrixAt(i, bobM);
        }
        patrons.instanceMatrix.needsUpdate = true;
      }
    },
    setAccent(hex) {
      accent.set(hex);
      // keep the sign legible: never let it go darker than a mid tone
      const hsl = { h: 0, s: 0, l: 0 };
      accent.getHSL(hsl);
      accent.setHSL(hsl.h, Math.min(1, hsl.s * 1.1), Math.max(0.55, hsl.l));
    },
    dispose() {
      for (const d of disposables) d.dispose();
      chairs.dispose();
      patrons.dispose();
      bottles?.dispose();
      stools?.dispose();
      mirrorBall?.geometry.dispose();
      for (const f of fans) f.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      sign.geometry.dispose();
    },
  };
}
