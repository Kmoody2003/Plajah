// Opus 8.4 — indoor hall architecture: real mouldings, coffers, balustrades and per-hall character,
// dressed in the photoreal surface kit (hallSurfaces.ts).
//
// Shared shoebox: side walls' inner faces at x = ±10.85, back wall at z = -12.05, rear wall at
// z = 23.1, flat ceiling at y = 13.2 (the abbey has a ribbed vault instead). The stage, risers,
// screen and seats come from venueStageBuilder.ts / orchestraHallStage.ts and are not touched.
//
// Everything here goes through one SurfaceMerger, so a hall is ~8-12 draw calls however many
// rosettes, balusters and pipes it has. Lights and chandeliers stay in venueStageBuilder.ts.

import * as THREE from 'three';
import type { ConcertHallSpec } from './concertVenues';
import {
  SurfaceMerger, surfaceMaterial, flutedShaft, baluster, rosette, framePieces, projectBoxUV,
} from './hallSurfaces';

type Style = 'classic' | 'vineyard' | 'modern' | 'abbey';
const STYLE: Record<string, Style> = {
  'orchestra-hall-detroit': 'classic',
  'musikverein-goldener-saal': 'classic',
  'palais-garnier-paris': 'classic',
  'suntory-vineyard-tokyo': 'vineyard',
  'elbtower-glass-hamburg': 'modern',
  'cathedral-nave-salzburg': 'abbey',
};
/** Halls with a pipe organ flanking the screen, and the metal of its façade pipes. */
const ORGAN: Record<string, 'tin' | 'gilt'> = {
  'orchestra-hall-detroit': 'tin',
  'musikverein-goldener-saal': 'gilt',
  'cathedral-nave-salzburg': 'tin',
};

const XW = 10.85;          // inner face of the side walls
const ZB = -12.05;         // inner face of the back wall
const ZR = 23.1;           // inner face of the rear wall
const YC = 13.2;           // ceiling
const HALL_LEN = ZR - ZB;
const HALL_MID = (ZR + ZB) / 2;

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function ih2(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function stainedGlassTexture(): THREE.CanvasTexture {
  // A lancet of small leaded panes, pointed head cut out with alpha.
  const w = 128, h = 384;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const r = rng(7);
  // Mostly deep blues with ruby and amber accents, as in old glass; panes are irregular quads so
  // it reads as leaded glass, not a pixel grid.
  const palette = ['#16307a', '#1d3f8f', '#24408a', '#17306a', '#2a4f9a', '#8a1f2c', '#a8322c', '#d6a23a', '#2f6b4a', '#5a2d7a'];
  const weights = [3, 3, 3, 2, 2, 1.4, 1, 0.8, 0.6, 0.6];
  const pick = () => { let t = r() * weights.reduce((a, b) => a + b, 0); for (let i = 0; i < weights.length; i++) { t -= weights[i]; if (t <= 0) return palette[i]; } return palette[0]; };
  const cols = 5, rows = 16;
  const jx = (i: number, j: number) => (i === 0 || i === cols ? 0 : (ih2(i, j) - 0.5) * 9);
  const jy = (i: number, j: number) => (j === 0 || j === rows ? 0 : (ih2(j + 50, i) - 0.5) * 9);
  const P = (i: number, j: number): [number, number] => [(i / cols) * w + jx(i, j), (j / rows) * h + jy(i, j)];
  const panes: Array<[number, number][]> = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)];
      panes.push(q);
      g.fillStyle = pick();
      g.beginPath(); g.moveTo(q[0][0], q[0][1]); for (const v of q.slice(1)) g.lineTo(v[0], v[1]); g.closePath(); g.fill();
      // uneven thickness of old glass: a soft streak of light in each pane
      g.globalAlpha = 0.12 + r() * 0.15;
      g.fillStyle = '#ffffff';
      g.beginPath(); g.ellipse((q[0][0] + q[2][0]) / 2 + (r() - 0.5) * 8, (q[0][1] + q[2][1]) / 2, 5 + r() * 6, 3 + r() * 4, r() * 3, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  }
  // a central medallion and a band of figure-like shapes so it is not a pure grid
  g.fillStyle = '#e8d6a0';
  g.beginPath(); g.arc(w / 2, h * 0.38, 26, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#8a1f2c';
  g.beginPath(); g.arc(w / 2, h * 0.38, 16, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#121014';
  g.lineWidth = 3;
  for (const q of panes) { g.beginPath(); g.moveTo(q[0][0], q[0][1]); for (const v of q.slice(1)) g.lineTo(v[0], v[1]); g.closePath(); g.stroke(); }
  // light falls off toward the edges of the opening
  const vg = g.createRadialGradient(w / 2, h * 0.45, 10, w / 2, h * 0.45, h * 0.6);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = vg; g.fillRect(0, 0, w, h);
  g.lineWidth = 6;
  g.beginPath(); g.arc(w / 2, h * 0.38, 26, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 8;
  g.strokeRect(0, 0, w, h);
  // pointed (equilateral) head: clear everything outside two arcs
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = '#000'; // opaque: destination-in keeps alpha * this fill's alpha
  g.beginPath();
  g.moveTo(0, h);
  g.lineTo(0, w * 0.86);
  g.arc(w, w * 0.86, w, Math.PI, Math.PI * 1.333, false);
  g.arc(0, w * 0.86, w, Math.PI * 1.667, 0, false);
  g.lineTo(w, h);
  g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface HallInterior {
  /** Textures this hall owns (the stained glass); the surface kit's textures are shared. */
  ownedTextures: THREE.Texture[];
  /** Emissive bits (sconce bulbs) that should dim with the house lights. */
  glowMats: THREE.MeshBasicMaterial[];
}

export function buildHallInterior(hall: ConcertHallSpec, group: THREE.Group, hallFloor: THREE.Mesh): HallInterior {
  const style = STYLE[hall.id] ?? 'classic';
  const m = new SurfaceMerger();
  const ownedTextures: THREE.Texture[] = [];
  const glowMats: THREE.MeshBasicMaterial[] = [];

  // ── materials ──
  const wallKind = style === 'abbey' ? 'stone' : style === 'vineyard' ? 'cedar' : style === 'modern' ? 'acoustic' : 'plaster';
  const wall = surfaceMaterial(wallKind, style === 'abbey' ? 0xb9ac97 : style === 'modern' ? 0xece8e0 : hall.primaryWallHex);
  const ceil = style === 'classic'
    ? surfaceMaterial('plaster', new THREE.Color(hall.primaryWallHex).multiplyScalar(0.8).getHex())
    : wall;
  const wood = surfaceMaterial(style === 'vineyard' ? 'cedar' : 'wood', hall.secondaryTrimHex);
  const gilt = surfaceMaterial('gilt', hall.accentMetalHex);
  const velvet = surfaceMaterial('velvet', hall.velvetHex, { side: THREE.DoubleSide });
  const stone = style === 'abbey' ? wall : surfaceMaterial('stone', 0xb9ac97);
  const tin = surfaceMaterial('tin', ORGAN[hall.id] === 'gilt' ? hall.accentMetalHex : 0xd4d4d0);
  const glow = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
  glowMats.push(glow);
  const exitGlow = new THREE.MeshBasicMaterial({ color: 0x2fd46a });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xdfe8ec, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.4,
  });

  // Carpet under the audience (the floor mesh belongs to the builder; it gets the material + UVs).
  const carpet = surfaceMaterial('carpet', new THREE.Color(hall.velvetHex).multiplyScalar(0.7).getHex());
  projectBoxUV(hallFloor.geometry, carpet.userData.tileM as number);
  (hallFloor.material as THREE.Material).dispose();
  hallFloor.material = carpet;

  // ── shell ──
  m.box(wall, 0.6, 14.2, HALL_LEN + 1.2, -(XW + 0.3), 7.1, HALL_MID);
  m.box(wall, 0.6, 14.2, HALL_LEN + 1.2, XW + 0.3, 7.1, HALL_MID);
  // the abbey's vault rises to ~16.2 m, so its end walls go up to close it
  const endH = style === 'abbey' ? 17 : 14.2;
  m.box(wall, 22.3, endH, 0.6, 0, endH / 2, ZB - 0.3);
  m.box(wall, 22.3, endH, 0.6, 0, endH / 2, ZR + 0.3);
  if (style !== 'abbey') m.box(ceil, 21.7, 0.3, HALL_LEN, 0, YC + 0.15, HALL_MID);

  // Acoustic wings beside the stage (all halls): now panelled, with a gilt or steel edge.
  for (const side of [-1, 1]) {
    const wingMat = style === 'modern' ? wall : wood;
    m.box(wingMat, 0.35, 11.4, 11.8, side * 9.1, 6.0, -6.5, side * -0.18);
    if (style === 'classic') {
      for (let k = 0; k < 4; k++) {
        const lz = -6.5 + (k - 1.5) * 2.8;
        const wx = side * 9.1 + Math.sin(side * -0.18) * (lz + 6.5) - side * 0.2;
        framePieces(m, gilt, 2.3, 8.6, 0.09, 0.05, wx, 6.2, lz, side * -0.18 - side * Math.PI / 2);
      }
    }
  }

  // ── wainscot, dado, skirting (classic & abbey get stone plinth instead) ──
  if (style === 'classic') {
    for (const side of [-1, 1]) {
      const x = side * (XW - 0.03);
      m.box(wood, 0.06, 2.4, HALL_LEN, x, 1.2, HALL_MID);
      for (let z = ZB + 1.0; z < ZR - 0.6; z += 1.7) framePieces(m, wood, 1.4, 1.7, 0.08, 0.1, side * (XW - 0.08), 1.25, z, side * -Math.PI / 2);
      m.box(gilt, 0.16, 0.1, HALL_LEN, side * (XW - 0.08), 2.45, HALL_MID);
      m.box(wood, 0.12, 0.2, HALL_LEN, side * (XW - 0.06), 0.1, HALL_MID);
    }
    m.box(wood, 22, 2.4, 0.06, 0, 1.2, ZR - 0.03);
    m.box(gilt, 22, 0.1, 0.16, 0, 2.45, ZR - 0.08);
  } else if (style === 'abbey') {
    for (const side of [-1, 1]) m.box(stone, 0.35, 0.9, HALL_LEN, side * (XW - 0.17), 0.45, HALL_MID);
  }

  // ── cornice and frieze (not in the modern hall) ──
  if (style !== 'modern' && style !== 'abbey') {
    const trimMat = style === 'vineyard' ? wood : gilt;
    for (const side of [-1, 1]) {
      const x = side * XW;
      m.box(wood, 0.12, 0.55, HALL_LEN, x - side * 0.06, 11.95, HALL_MID);
      m.box(trimMat, 0.22, 0.07, HALL_LEN, x - side * 0.11, 12.25, HALL_MID);
      m.box(wall, 0.3, 0.28, HALL_LEN, x - side * 0.15, 12.45, HALL_MID);
      m.box(wall, 0.5, 0.22, HALL_LEN, x - side * 0.25, 12.7, HALL_MID);
      m.box(trimMat, 0.6, 0.06, HALL_LEN, x - side * 0.3, 12.84, HALL_MID);
      m.box(wall, 0.72, 0.3, HALL_LEN, x - side * 0.36, 13.02, HALL_MID);
    }
    for (const z of [ZB, ZR]) {
      const dz = z === ZB ? 1 : -1;
      m.box(wall, 21.7, 0.28, 0.3, 0, 12.45, z + dz * 0.15);
      m.box(wall, 21.7, 0.22, 0.5, 0, 12.7, z + dz * 0.25);
      m.box(trimMat, 21.7, 0.06, 0.6, 0, 12.84, z + dz * 0.3);
      m.box(wall, 21.7, 0.3, 0.72, 0, 13.02, z + dz * 0.36);
    }
  }

  // ── coffered ceiling ──
  if (style === 'classic' || style === 'vineyard') {
    const beamMat = style === 'vineyard' ? wood : ceil;
    const nx = 9, nz = 14;
    const sx = (2 * XW - 1.4) / nx, sz = (HALL_LEN - 1.4) / nz;
    const x0 = -XW + 0.7, z0 = ZB + 0.7;
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * sx;
      m.box(beamMat, 0.34, 0.42, HALL_LEN - 1.4, x, YC - 0.21, HALL_MID);
      if (style === 'classic') m.box(gilt, 0.12, 0.03, HALL_LEN - 1.4, x, YC - 0.43, HALL_MID);
    }
    for (let j = 0; j <= nz; j++) {
      const z = z0 + j * sz;
      m.box(beamMat, 2 * XW - 1.4, 0.42, 0.34, 0, YC - 0.21, z);
      if (style === 'classic') m.box(gilt, 2 * XW - 1.4, 0.03, 0.12, 0, YC - 0.43, z);
    }
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const cx = x0 + (i + 0.5) * sx, cz = z0 + (j + 0.5) * sz;
        // a stepped inner frame in each coffer, and a rosette at its heart
        const iw = sx - 0.34 - 0.36, id = sz - 0.34 - 0.36;
        m.box(beamMat, iw, 0.12, 0.14, cx, YC - 0.07, cz - id / 2);
        m.box(beamMat, iw, 0.12, 0.14, cx, YC - 0.07, cz + id / 2);
        m.box(beamMat, 0.14, 0.12, id, cx - iw / 2, YC - 0.07, cz);
        m.box(beamMat, 0.14, 0.12, id, cx + iw / 2, YC - 0.07, cz);
        if (style === 'classic') m.add(gilt, rosette(0.3), cx, YC - 0.01, cz);
      }
    }
  }

  // ── modern hall: milled acoustic skin, ribs and floating reflector clouds ──
  if (style === 'modern') {
    for (const side of [-1, 1]) {
      for (let z = -10; z <= 18; z += 2.2) {
        m.box(wall, 0.45, 12.6, 0.9, side * 10.35, 6.4, z, side * Math.sin(z * 0.35) * 0.32);
      }
    }
  }
  if (style === 'modern' || style === 'vineyard') {
    const cloudMat = style === 'vineyard' ? wood : wall;
    for (const [cx, cy, cz, w, d] of [[0, 10.6, -5.8, 12.5, 3.2], [0, 11.2, -1.6, 14.2, 3.0], [0, 11.6, 3.2, 15.0, 2.8]] as const) {
      // a thick reflector with a slim reveal line along its edge
      m.box(cloudMat, w, 0.34, d, cx, cy, cz, 0, 0.08);
      m.box(cloudMat, w - 0.3, 0.06, d - 0.3, cx, cy - 0.2, cz, 0, 0.08);
    }
  }

  // ── vineyard terraces ──
  if (style === 'vineyard') {
    for (const side of [-1, 1]) {
      for (let b = 0; b < 5; b++) {
        const x = side * (9.5 - b * 0.15), y = 2.8 + b * 1.4, z = -3.0 + b * 4.5, ry = side * -0.16;
        m.box(wood, 1.9, 1.15, 5.4, x, y, z, ry);
        m.box(gilt, 1.95, 0.06, 5.5, x, y + 0.6, z, ry);
        m.box(glass, 0.04, 0.8, 5.4, x - side * 0.95, y + 1.0, z, ry);
      }
    }
  }

  // ── classic: fluted pilasters, upper-wall panels, loge boxes, drapes, proscenium ──
  if (style === 'classic') {
    const colMat = hall.id === 'musikverein-goldener-saal' ? gilt : wood;
    for (const side of [-1, 1]) {
      const x = side * 10.45;
      for (let z = -10.5; z <= 18.5; z += 4.8) {
        m.box(wood, 0.8, 2.4, 0.8, x, 1.2, z);                        // pedestal
        m.box(gilt, 0.86, 0.08, 0.86, x, 2.44, z);
        m.add(colMat, new THREE.CylinderGeometry(0.4, 0.42, 0.22, 24), x, 2.59, z);   // torus-ish base
        m.add(colMat, flutedShaft(0.3, 9.1, 14), x, 7.25, z);
        m.add(gilt, new THREE.CylinderGeometry(0.4, 0.3, 0.45, 24), x, 12.0, z);      // bell of the capital
        m.box(gilt, 0.9, 0.16, 0.9, x, 12.3, z);                      // abacus
        // sconce on the pilaster face
        m.box(gilt, 0.06, 0.06, 0.4, x - side * 0.4, 9.6, z);
        m.add(glow, new THREE.SphereGeometry(0.09, 10, 8), x - side * 0.62, 9.75, z);
      }
      for (let z = -8.1; z <= 16; z += 4.8) {
        framePieces(m, gilt, 3.4, 2.6, 0.1, 0.06, side * (XW - 0.04), 10.0, z, side * -Math.PI / 2);
        framePieces(m, wood, 3.0, 2.2, 0.08, 0.05, side * (XW - 0.03), 10.0, z, side * -Math.PI / 2);
      }

      // Loge boxes: parapet with framed velvet panels, gilt rails, partitions and soffits.
      for (const boxY of [4.2, 7.6]) {
        const zc = 9.2, len = 17.5;
        m.box(velvet, 0.26, 1.0, len, side * 9.55, boxY, zc);
        m.box(gilt, 0.36, 0.1, len + 0.1, side * 9.55, boxY + 0.55, zc);
        m.box(gilt, 0.34, 0.08, len + 0.1, side * 9.55, boxY - 0.5, zc);
        m.box(wood, 0.3, 0.32, len, side * 9.55, boxY - 0.72, zc);
        for (let z = zc - len / 2 + 0.95; z < zc + len / 2; z += 1.75) {
          framePieces(m, gilt, 1.45, 0.72, 0.05, 0.04, side * (9.55 - 0.15), boxY, z, side * -Math.PI / 2);
        }
        m.box(wall, 1.8, 0.24, len, side * 10.2, boxY - 0.55, zc);          // deck
        for (let z = zc - len / 2; z <= zc + len / 2 + 0.01; z += 2.92) {
          m.box(wall, 1.3, 2.3, 0.1, side * 10.2, boxY + 0.7, z);          // partitions
          m.box(gilt, 0.08, 2.3, 0.14, side * 9.58, boxY + 0.7, z);
        }
        m.add(glow, new THREE.SphereGeometry(0.06, 8, 6), side * 10.6, boxY + 1.6, zc - 5);
        m.add(glow, new THREE.SphereGeometry(0.06, 8, 6), side * 10.6, boxY + 1.6, zc + 5);
      }

      // Drapes: a gathered velvet curtain with real folds and a gilt tieback.
      const folds = new THREE.PlaneGeometry(1.9, 11.2, 48, 8);
      const fp = folds.getAttribute('position');
      for (let i = 0; i < fp.count; i++) {
        const fx = fp.getX(i), fy = fp.getY(i);
        const gather = 1 - 0.45 * Math.exp(-Math.pow((fy + 1.2) / 1.6, 2));  // pinched at the tieback
        fp.setX(i, fx * gather);
        fp.setZ(i, Math.sin(fx * 9.5 + Math.sin(fy * 0.3) * 0.6) * 0.11 * (0.6 + 0.4 * gather));
      }
      folds.computeVertexNormals();
      m.add(velvet, folds, side * 8.95, 6.0, -0.35);
      m.add(gilt, new THREE.TorusGeometry(0.42, 0.05, 8, 20), side * 8.95, 4.8, -0.25, Math.PI / 2, 0, 0, 1, 1, 0.6);
    }
    // Proscenium arch (gilt) with a keystone and a frieze above.
    m.add(gilt, new THREE.TorusGeometry(9.1, 0.36, 14, 64, Math.PI), 0, 7.8, -0.4, 0, 0, 0, 1, 0.52, 1);
    m.add(wood, new THREE.TorusGeometry(9.1, 0.18, 8, 64, Math.PI), 0, 7.8, -0.62, 0, 0, 0, 1.03, 0.54, 1);
    m.box(gilt, 0.9, 1.1, 0.5, 0, 12.45, -0.4);
    m.box(wood, 19.6, 0.6, 0.4, 0, 12.75, -0.6);
  }

  // ── abbey: clustered piers, lancet windows and a ribbed pointed vault ──
  if (style === 'abbey') {
    const glassTex = stainedGlassTexture();
    ownedTextures.push(glassTex);
    const glassMat = new THREE.MeshBasicMaterial({ map: glassTex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
    glassMat.userData.keepUV = true;
    const spring = 10.6, W = XW, R = 1.25 * W, k = 0.42;
    const vaultY = (x: number) => {
      const cx = x < 0 ? -W + R : W - R;
      return spring + k * Math.sqrt(Math.max(0, R * R - (x - cx) * (x - cx)));
    };
    for (const side of [-1, 1]) {
      for (let z = -9.5; z <= 21; z += 5.2) {
        const x = side * 10.3;
        m.box(stone, 0.7, spring, 0.7, x, spring / 2, z);
        for (const [ox, oz] of [[-0.38, 0], [0.38, 0], [0, -0.38], [0, 0.38]]) {
          m.add(stone, new THREE.CylinderGeometry(0.17, 0.19, spring - 1.0, 14), x + ox, (spring - 1.0) / 2 + 0.9, z + oz);
        }
        m.box(stone, 1.3, 0.9, 1.3, x, 0.45, z);
        m.add(stone, new THREE.CylinderGeometry(0.75, 0.55, 0.5, 20), x, spring - 0.05, z);
        if (z + 2.6 < 22) {
          // lancet window with a stone surround
          m.add(glassMat, new THREE.PlaneGeometry(2.2, 6.6), side * 10.82, 6.9, z + 2.6, 0, side * -Math.PI / 2, 0);
          framePieces(m, stone, 2.7, 7.1, 0.25, 0.3, side * 10.72, 6.9, z + 2.6, side * -Math.PI / 2);
        }
      }
    }
    // the vault web
    const nx = 48, nz = 40;
    const pos: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = -W + (2 * W * i) / nx, z = ZB + (HALL_LEN * j) / nz;
        pos.push(x, vaultY(x), z);
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
    }
    const web = new THREE.BufferGeometry();
    web.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    web.setIndex(idx);
    web.computeVertexNormals();
    m.add(stone, web, 0, 0, 0);
    // transverse ribs over each pier pair, and the ridge rib
    for (let z = -9.5; z <= 21; z += 5.2) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 32; i++) { const x = -W + 0.45 + ((2 * W - 0.9) * i) / 32; pts.push(new THREE.Vector3(x, vaultY(x) - 0.12, z)); }
      m.add(stone, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.2, 8, false), 0, 0, 0);
    }
    m.box(stone, 0.34, 0.3, HALL_LEN, 0, vaultY(0) - 0.15, HALL_MID);
    // boss stones where the ribs cross the ridge
    for (let z = -9.5; z <= 21; z += 5.2) m.add(gilt, rosette(0.32), 0, vaultY(0) - 0.3, z);
    // pointed proscenium arch in stone
    const arch: THREE.Vector3[] = [];
    for (let i = 0; i <= 32; i++) { const x = -8.8 + (17.6 * i) / 32; arch.push(new THREE.Vector3(x, 1.2 + (vaultY(x * 1.23) - spring) * 1.15 + 7.4, -0.5)); }
    m.add(stone, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arch), 48, 0.32, 10, false), 0, 0, 0);
    for (const side of [-1, 1]) {
      const legTop = arch[side < 0 ? 0 : arch.length - 1].y;
      m.add(stone, new THREE.CylinderGeometry(0.34, 0.4, legTop, 16), side * 8.8, legTop / 2, -0.5);
      m.box(stone, 1.0, 0.5, 1.0, side * 8.8, 0.25, -0.5);
    }
  }

  // ── pipe organ flanking the screen ──
  const organ = ORGAN[hall.id];
  if (organ) {
    for (const side of [-1, 1]) {
      const x0 = side * 6.15, x1 = side * 9.6;
      const caseW = Math.abs(x1 - x0) + 0.4, caseX = (x0 + x1) / 2;
      m.box(wood, caseW, 3.0, 0.7, caseX, 1.5, ZB + 0.4);              // case below the pipes
      m.box(gilt, caseW + 0.1, 0.1, 0.8, caseX, 3.02, ZB + 0.42);
      const n = 15;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        const x = x0 + (x1 - x0) * t;
        // pipes rise toward the outside in a gentle arc, with a small tower every fifth pipe
        const tower = i % 5 === 4 ? 0.8 : 0;
        const h = 2.4 + 3.6 * Math.pow(t, 1.3) + tower;
        const r = 0.065 + 0.07 * t;
        m.add(tin, new THREE.ConeGeometry(r, 0.45, 14, 1, true), x, 3.05 + 0.225, ZB + 0.45, Math.PI); // foot
        m.add(tin, new THREE.CylinderGeometry(r, r, h, 16, 1, true), x, 3.5 + h / 2, ZB + 0.45);
        m.box(wood, r * 1.2, r * 0.9, 0.02, x, 3.5 + r * 2.2, ZB + 0.45 + r);                        // mouth
      }
      m.box(wood, caseW, 0.3, 0.6, caseX, 10.45, ZB + 0.35);          // crown moulding over the flat
    }
  }

  // ── rear balconies: balustrades, padded rail, framed fascia; glass in the modern hall ──
  for (const [tierY, tierZ] of [[4.2, 15.8], [7.8, 18.0]] as const) {
    m.box(wall, 20.6, 0.45, 7.2, 0, tierY - 0.5, tierZ + 3.4);
    if (style === 'modern') {
      m.add(glass, new THREE.BoxGeometry(20.4, 1.05, 0.03), 0, tierY + 0.05, tierZ);
      m.box(tin, 20.5, 0.06, 0.12, 0, tierY + 0.6, tierZ);
      m.box(wall, 20.6, 0.4, 0.3, 0, tierY - 0.9, tierZ);
    } else if (style === 'vineyard') {
      m.box(wood, 20.4, 1.1, 0.3, 0, tierY + 0.02, tierZ);
      m.box(gilt, 20.5, 0.06, 0.34, 0, tierY + 0.6, tierZ);
    } else {
      const railMat = style === 'abbey' ? stone : gilt;
      m.box(style === 'abbey' ? stone : wood, 20.4, 0.24, 0.4, 0, tierY - 0.42, tierZ);
      for (let x = -9.95; x <= 9.96; x += 0.33) m.add(style === 'abbey' ? stone : gilt, baluster(), x, tierY - 0.3, tierZ, 0, 0, 0, 1, 0.86, 1);
      m.box(railMat, 20.5, 0.12, 0.34, 0, tierY + 0.5, tierZ);
      m.box(velvet, 20.4, 0.1, 0.26, 0, tierY + 0.6, tierZ);
      m.box(style === 'abbey' ? stone : wood, 20.4, 0.5, 0.3, 0, tierY - 0.98, tierZ);
      if (style === 'classic') {
        for (let x = -9.2; x <= 9.3; x += 2.3) framePieces(m, gilt, 2.0, 0.4, 0.04, 0.04, x, tierY - 0.98, tierZ - 0.16, 0);
      }
    }
    // soffit downlights under each tier
    for (let x = -8; x <= 8.1; x += 4) m.add(glow, new THREE.CylinderGeometry(0.1, 0.1, 0.02, 12), x, tierY - 0.74, tierZ + 1.5);
  }

  // ── rear wall: doors with frames and lit exit signs ──
  for (const side of [-1, 1]) {
    const dx = side * 6.0;
    m.box(style === 'abbey' ? stone : wood, 1.9, 2.7, 0.08, dx, 1.35, ZR - 0.04);
    framePieces(m, style === 'classic' ? gilt : wood, 2.2, 2.9, 0.14, 0.1, dx, 1.45, ZR - 0.06, Math.PI);
    m.box(gilt, 0.04, 0.3, 0.04, dx - 0.15, 1.2, ZR - 0.12);
    m.box(gilt, 0.04, 0.3, 0.04, dx + 0.15, 1.2, ZR - 0.12);
    m.add(exitGlow, new THREE.BoxGeometry(0.55, 0.2, 0.04), dx, 3.15, ZR - 0.1);
  }

  m.build(group, `hall_${hall.id}`);
  return { ownedTextures, glowMats };
}
