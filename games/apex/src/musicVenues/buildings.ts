// The venue buildings: one builder per kind, all from the shared library Kit (so they batch with the rest of the city).
//
// Local space: the footprint is centred on the origin, the front (street side, the doors) faces +z, y = 0 is the
// highest ground under the footprint, and a plinth runs 6 m down so the building never floats on a slope.
// Every venue has a lit name sign and a "live" glow (marquee bulbs, lobby glass, stage wash, lanterns): its own
// materials, not the Kit's shared ones, so lighting one venue up never lights another. setState() drives them
// from the channel's clock (venues.ts) and the time of day.

import * as THREE from 'three';
import { Kit, mat } from '../library/kit';
import { amphitheatreBowl, bench } from '../library/civic';
import type { MusicVenue } from './venues';

export interface VenueBuilding {
  group: THREE.Group;
  /** The door (or gate) in local space, on the street side. */
  door: [number, number];
  /** live: the channel is airing from this room. night: 0 day … 1 night. line: the marquee / sign text. */
  setState(live: boolean, night: number, line: string): void;
}

// ---------- signs: a canvas texture, redrawn only when its text changes ----------
class Sign {
  readonly tex: THREE.CanvasTexture;
  readonly mat: THREE.MeshStandardMaterial;
  private readonly cv: HTMLCanvasElement | OffscreenCanvas;
  private last = '';
  constructor(private readonly w: number, private readonly h: number, private readonly style: { bg: string; ink: string; font: string; border?: string }) {
    this.cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.tex = new THREE.CanvasTexture(this.cv as HTMLCanvasElement);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.mat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6, emissive: 0xffffff, emissiveMap: this.tex, emissiveIntensity: 0.4, map: this.tex });
  }
  draw(lines: string[]): void {
    const key = lines.join('\n');
    if (key === this.last) return;
    this.last = key;
    const c = this.cv.getContext('2d') as CanvasRenderingContext2D;
    const { w, h } = this;
    c.fillStyle = this.style.bg; c.fillRect(0, 0, w, h);
    if (this.style.border) { c.strokeStyle = this.style.border; c.lineWidth = Math.max(4, h * 0.05); c.strokeRect(c.lineWidth, c.lineWidth, w - c.lineWidth * 2, h - c.lineWidth * 2); }
    c.fillStyle = this.style.ink; c.textAlign = 'center'; c.textBaseline = 'middle';
    const n = lines.length;
    lines.forEach((t, i) => {
      let size = Math.floor((h / n) * (i === 0 ? 0.62 : 0.5));
      c.font = `${this.style.font} ${size}px "Outfit", "Arial Narrow", sans-serif`;
      while (size > 10 && c.measureText(t).width > w * 0.9) { size -= 2; c.font = `${this.style.font} ${size}px "Outfit", "Arial Narrow", sans-serif`; }
      c.fillText(t, w / 2, (h / n) * (i + 0.5));
    });
    this.tex.needsUpdate = true;
  }
}

/** a flat sign board facing +z at (x, y, z), its texture already drawn */
function board(g: THREE.Group, s: Sign, x: number, y: number, z: number, w: number, h: number, ry = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), s.mat);
  m.position.set(x, y, z); m.rotation.y = ry; g.add(m); return m;
}

/** an emissive material the venue owns (glass, bulbs, lanterns, washes) */
function glowMat(color: number, base = 0.6): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.25), emissive: color, emissiveIntensity: base, roughness: 0.4 });
}

/** how bright a live glow is: dim when dark, a soft daytime glow, full at night */
function glowLevel(live: boolean, night: number, dark = 0.04, day = 0.9, nightFull = 2.6): number {
  return live ? day + (nightFull - day) * night : dark + 0.25 * night * (dark > 0.1 ? 1 : 0.4);
}

function plinth(k: Kit, w: number, d: number, m: THREE.Material): void { k.slab(0, -6, 0, w + 0.6, 6.15, d + 0.6, m); }

/** a row of marquee bulbs along x at (y, z) */
function bulbs(k: Kit, x0: number, x1: number, y: number, z: number, m: THREE.Material): void {
  for (let x = x0; x <= x1 + 1e-6; x += 0.5) k.sphere(x, y, z, 0.07, m, 6);
}

const BRICK = 0x6b3a2c, LACQUER = 0x0b0b10, LIMESTONE = 0xd8cdb6, STUCCO = 0xe9e3d6, TIMBER = 0x7a5534, DARKWOOD = 0x3d2a1c, SLATE = 0x3b3f46, BRASS = 0xc9a14e, STONE = 0xb8ad98, RED_ROCK = 0xa4553a, LAWN = 0x557a3c;

// ---------- Blue Lantern rooms ----------

/** The Blue Cellar: a brick walk-up downtown, the club in the basement. Black lacquer shopfront, a stair under a canopy, a blue lantern, a blade sign. */
function club(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { w, d } = v, H = 13;
  const brick = mat(BRICK, 0.9), lac = mat(LACQUER, 0.35, 0.2), brass = mat(BRASS, 0.35, 0.8), slate = mat(SLATE, 0.8);
  plinth(k, w, d, slate);
  k.slab(0, 0, 0, w, H, d, brick);
  k.slab(0, 0, d / 2 + 0.05, w, 4.2, 0.3, lac);                                   // the shopfront band
  k.slab(0, H, 0, w + 0.8, 0.7, d + 0.8, mat(0x2a2c30, 0.6));                    // cornice
  for (let fl = 0; fl < 2; fl++) for (let x = -w / 2 + 2.5; x <= w / 2 - 2.5; x += 3.2) k.slab(x, 5.4 + fl * 3.6, d / 2 + 0.02, 1.4, 2.2, 0.1, mat(0x1d2633, 0.15, 0.4));
  const blue = glowMat(0x2f5cff, 0.5), warm = glowMat(0xffb35a, 0.3);
  k.slab(-2.5, 0.2, d / 2 + 0.25, 3.2, 3.0, 0.08, blue);                           // the door glass, blue inside
  k.slab(3.5, 0.6, d / 2 + 0.25, 4.0, 2.6, 0.08, warm);                            // the window to the bar
  // the stair down, under a canopy on brass posts
  k.slab(-2.5, 3.4, d / 2 + 2.0, 4.0, 0.18, 4.0, lac);
  for (const x of [-4.3, -0.7]) k.cyl(x, 0, d / 2 + 3.8, 0.06, 3.4, brass, 8);
  k.cyl(-2.5, 2.4, d / 2 + 3.7, 0.28, 0.6, blue, 10, 0.2);                         // the lantern
  const sign = new Sign(128, 512, { bg: '#060912', ink: '#7fb0ff', font: '800', border: '#2f5cff' });
  const lines = (s: string): string[] => s.split(' ');
  const blade = new THREE.Group(); blade.position.set(w / 2 - 0.3, 8.5, d / 2 + 0.9); k.g.add(blade);
  board(blade, sign, 0.06, 0, 0, 1.4, 5.6, Math.PI / 2); board(blade, sign, -0.06, 0, 0, 1.4, 5.6, -Math.PI / 2);
  const marquee = new Sign(512, 96, { bg: '#05070d', ink: '#cfe0ff', font: '700' });
  board(k.g, marquee, -2.5, 3.0, d / 2 + 4.02, 3.9, 0.72);
  return {
    group: k.g, door: [-2.5, d / 2 + 4.5],
    setState(live, night, line) {
      sign.draw(lines(v.name.replace(/^The /, '').toUpperCase())); marquee.draw([line]);
      const g = glowLevel(live, night); blue.emissiveIntensity = g * 1.4; warm.emissiveIntensity = live ? 0.6 + night : 0.08; sign.mat.emissiveIntensity = live ? 0.8 + 1.6 * night : 0.15; marquee.mat.emissiveIntensity = 0.3 + (live ? 1.2 * night + 0.5 : 0.2 * night);
    },
  };
}

/** The Marquee Theatre: a limestone movie-palace front, a deep marquee with chasing bulbs, a tall blade sign. */
function theatre(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { w, d } = v, H = 19;
  const stone = mat(LIMESTONE, 0.75), dark = mat(0x2a2224, 0.7), brass = mat(BRASS, 0.35, 0.8), lac = mat(LACQUER, 0.4, 0.2);
  plinth(k, w, d, dark);
  k.slab(0, 0, 0, w, H, d, stone);
  k.slab(0, H, d / 2 - 3, w + 1, 1.0, 6, mat(0xbfae8e, 0.7));
  for (let x = -w / 2 + 3; x <= w / 2 - 3; x += 4.5) k.slab(x, 6, d / 2 + 0.25, 0.9, H - 7, 0.5, mat(0xcbbd9f, 0.7));   // pilasters
  const lobby = glowMat(0xffcf8a, 0.4);
  k.slab(0, 0.1, d / 2 + 0.1, w * 0.6, 4.4, 0.1, lobby);                                                                  // lobby doors and glass
  // the marquee: a deep canopy, three faces of text, bulbs round every edge
  const mw = w * 0.72, md = 4.2, my = 5.0, mh = 2.2;
  k.slab(0, my, d / 2 + md / 2, mw, mh, md, lac);
  const bulb = glowMat(0xffe2a0, 0.4);
  for (const y of [my + 0.08, my + mh - 0.08]) bulbs(k, -mw / 2 + 0.2, mw / 2 - 0.2, y, d / 2 + md + 0.06, bulb);
  const marquee = new Sign(1024, 192, { bg: '#f4ecd8', ink: '#1a1012', font: '800' });
  board(k.g, marquee, 0, my + mh / 2, d / 2 + md + 0.02, mw - 0.8, mh - 0.5);
  const blade = new Sign(160, 900, { bg: '#5a0f1e', ink: '#ffe9b0', font: '900', border: '#e6bf62' });
  const bg = new THREE.Group(); bg.position.set(0, my + mh + 6.5, d / 2 + 1.2); k.g.add(bg);
  k.slab(0, my + mh, d / 2 + 1.2, 0.3, 13, 0.3, brass);
  board(bg, blade, 0.1, 0, 0, 2.0, 11.2, Math.PI / 2); board(bg, blade, -0.1, 0, 0, 2.0, 11.2, -Math.PI / 2);
  return {
    group: k.g, door: [0, d / 2 + md + 1.5],
    setState(live, night, line) {
      blade.draw('MARQUEE'.split(''));
      marquee.draw(['BLUE LANTERN 8.9', line]);
      bulb.emissiveIntensity = glowLevel(live, night, 0.03, 1.2, 3.2); lobby.emissiveIntensity = live ? 0.5 + 1.3 * night : 0.05;
      blade.mat.emissiveIntensity = live ? 0.7 + 1.5 * night : 0.12; marquee.mat.emissiveIntensity = live ? 0.5 + 1.1 * night : 0.15;
    },
  };
}

/** Crescent Dance Hall: a pine dance hall by the creek, a porch hung with string lights, the name painted on the gable. */
function danceHall(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { w, d } = v, H = 6.5;
  const pine = mat(TIMBER, 0.85), white = mat(0xe8e2d2, 0.8), roof = mat(0x4a3a30, 0.9), post = mat(0xd8d0bc, 0.8);
  plinth(k, w, d, mat(0x5a4e44, 0.9));
  k.slab(0, 0, 0, w, H, d, pine);
  k.gable(0, H, 0, w + 1.2, d + 1.2, 4.8, roof);
  const gableFront = new THREE.Shape(); gableFront.moveTo(-w / 2, 0); gableFront.lineTo(w / 2, 0); gableFront.lineTo(0, 4.6); gableFront.closePath();
  const gm = new THREE.Mesh(new THREE.ShapeGeometry(gableFront), white); gm.position.set(0, H, d / 2 + 0.64); k.g.add(gm);
  // the porch along the front
  k.slab(0, 0, d / 2 + 2.2, w, 0.4, 4.4, mat(DARKWOOD, 0.9));
  k.slab(0, 3.4, d / 2 + 2.2, w, 0.2, 4.4, roof);
  for (let x = -w / 2 + 0.3; x <= w / 2 - 0.3; x += w / 5) k.cyl(x, 0.4, d / 2 + 4.2, 0.12, 3.0, post, 8);
  const string = glowMat(0xffd38a, 0.3);
  for (let i = 0; i <= 24; i++) { const t = i / 24, x = -w / 2 + 0.3 + t * (w - 0.6), sag = Math.sin(t * Math.PI * 5) ** 2 * 0.35; k.sphere(x, 3.2 - sag, d / 2 + 4.3, 0.08, string, 6); }
  const doors = glowMat(0xffb060, 0.2);
  k.slab(0, 0.4, d / 2 + 0.06, 3.4, 2.8, 0.08, doors);
  for (const x of [-w / 3, w / 3]) k.slab(x, 1.4, d / 2 + 0.06, 2.4, 1.8, 0.08, doors);
  const sign = new Sign(1024, 200, { bg: '#e8e2d2', ink: '#16233f', font: '900' });
  board(k.g, sign, 0, H + 1.3, d / 2 + 0.68, w * 0.62, w * 0.62 * 200 / 1024);
  const board2 = new Sign(512, 128, { bg: '#1a120c', ink: '#ffe0a0', font: '700' });
  board(k.g, board2, 0, 3.0, d / 2 + 4.35, 3.6, 0.9);
  return {
    group: k.g, door: [0, d / 2 + 5.2],
    setState(live, night, line) {
      sign.draw(['CRESCENT DANCE HALL']); board2.draw([line]);
      string.emissiveIntensity = glowLevel(live, night, 0.02, 0.8, 2.4); doors.emissiveIntensity = live ? 0.4 + 1.4 * night : 0.04;
      sign.mat.emissiveIntensity = 0.15 + (live ? 0.5 * night : 0.05); board2.mat.emissiveIntensity = live ? 0.5 + night : 0.12;
    },
  };
}

/** The Starlight Ballroom: white Art Deco, stepped crown, vertical fins, a sunburst over the doors, STARLIGHT down a fin. */
function ballroom(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { w, d } = v, H = 16;
  const stucco = mat(STUCCO, 0.7), trim = mat(0x1a2a52, 0.5, 0.2), brass = mat(BRASS, 0.3, 0.85);
  plinth(k, w, d, mat(0x30343c, 0.8));
  k.slab(0, 0, 0, w, H, d, stucco);
  k.slab(0, H, -2, w - 6, 3, d - 8, stucco); k.slab(0, H + 3, -4, w - 14, 3, d - 16, stucco);   // stepped crown
  for (let x = -w / 2 + 3; x <= w / 2 - 3; x += 3) if (Math.abs(x) > 4.5) k.slab(x, 4.5, d / 2 + 0.3, 0.5, H - 4, 0.6, stucco);   // fins
  k.slab(0, 0, d / 2 + 0.15, w, 0.6, 0.3, trim);
  const glass = glowMat(0x8fb2ff, 0.3), bulb = glowMat(0xfff0c8, 0.3);
  k.slab(0, 0.6, d / 2 + 0.1, 8, 4.0, 0.1, glass);
  // the sunburst: brass rays over the doors
  for (let i = 0; i <= 12; i++) { const a = Math.PI * (i / 12); k.beam([0, 5.2, d / 2 + 0.25], [Math.cos(a) * 4.4, 5.2 + Math.sin(a) * 4.4, d / 2 + 0.25], 0.08, brass); }
  k.slab(0, 4.6, d / 2 + 1.6, 10, 0.35, 3.2, trim);                                               // the canopy
  bulbs(k, -4.8, 4.8, 4.55, d / 2 + 3.25, bulb);
  const fin = new Sign(140, 1000, { bg: '#0d1530', ink: '#bcd2ff', font: '900', border: '#e8c66a' });
  const fg = new THREE.Group(); fg.position.set(0, 13.5, d / 2 + 1.0); k.g.add(fg);
  board(fg, fin, 0, 0, 0, 1.8, 13, 0);
  const marquee = new Sign(768, 128, { bg: '#0d1530', ink: '#fff0c8', font: '700' });
  board(k.g, marquee, 0, 4.25, d / 2 + 3.22, 9.6, 0.6);
  return {
    group: k.g, door: [0, d / 2 + 4.6],
    setState(live, night, line) {
      fin.draw('STARLIGHT'.split('')); marquee.draw([line]);
      glass.emissiveIntensity = live ? 0.6 + 1.6 * night : 0.05; bulb.emissiveIntensity = glowLevel(live, night, 0.03, 1.0, 3.0);
      fin.mat.emissiveIntensity = 0.25 + (live ? 0.6 + 1.4 * night : 0.15 * night); marquee.mat.emissiveIntensity = live ? 0.5 + night : 0.12;
    },
  };
}

// ---------- Opus halls ----------

/** The Tidewave Hall: a glass hall on a stone quay podium, its roof a stack of wave-like plates, the foyer lit through the glass. */
function glassHall(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { w, d } = v;
  const stone = mat(0xc9bfae, 0.8), white = mat(0xf0f0ec, 0.35, 0.1), mull = mat(0x8a9096, 0.3, 0.8);
  plinth(k, w, d, stone);
  k.slab(0, 0, 0, w, 3, d, stone);
  const foyer = glowMat(0xffe0b0, 0.3);
  k.slab(0, 3, 2, w - 6, 15, d - 10, foyer);                                                       // the glazed volume (lit inside)
  for (let x = -(w - 6) / 2; x <= (w - 6) / 2 + 1e-6; x += 3) k.slab(x, 3, d / 2 - 2.9, 0.18, 15, 0.3, mull);
  for (const [x, z] of [[-w / 2 + 2, d / 2], [w / 2 - 2, d / 2], [-w / 2 + 2, -d / 2 + 2], [w / 2 - 2, -d / 2 + 2]]) k.cyl(x, 3, z, 0.35, 16, mull, 10);   // the roof's corner columns
  for (const y of [8, 13]) k.slab(0, y, d / 2 - 2.9, w - 6, 0.2, 0.35, mull);
  // the roof: five plates, each a shallow wave, stepping up toward the river
  for (let i = 0; i < 5; i++) {
    const g = new THREE.PlaneGeometry(w + 4 - i * 6, d + 4 - i * 6, 24, 1); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let j = 0; j < p.count; j++) p.setY(j, Math.sin((p.getX(j) / w) * Math.PI * 2 + i) * 1.4);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, white); m.position.y = 18.4 + i * 1.1; m.castShadow = m.receiveShadow = true; k.g.add(m);
  }
  k.slab(0, 3, d / 2 + 4, w * 0.5, 0.4, 8, white);                                                  // entrance canopy
  for (let i = 0; i < 14; i++) k.slab(0, (i * 3) / 14, d / 2 + 4 + (13 - i) * 0.4, w * 0.5, 0.22, 0.4, stone);   // steps up the podium
  const sign = new Sign(1024, 160, { bg: '#0b1018', ink: '#e8f0ff', font: '800' });
  board(k.g, sign, 0, 2.2, d / 2 + 9.6, 16, 2.5);
  return {
    group: k.g, door: [0, d / 2 + 11],
    setState(live, night, line) {
      sign.draw([v.name.toUpperCase(), line]); foyer.emissiveIntensity = live ? 0.35 + 0.6 * night : 0.04 + 0.08 * night; sign.mat.emissiveIntensity = live ? 0.6 + night : 0.2;
    },
  };
}

/** The Abbey Nave at Saint Aurel: a stone abbey church outside Maple Ridge, a west tower and spire, the rose window glowing when the concert is on. */
function abbey(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { w, d } = v, H = 16;
  const stone = mat(STONE, 0.85), roof = mat(0x3c4148, 0.75, 0.2), dark = mat(0x2d2a26, 0.9);
  plinth(k, w + 14, d, stone);
  k.slab(0, 0, -4, w, H, d - 8, stone);
  k.gable(0, H, -4, w + 1, d - 8, 9, roof);
  k.slab(-w / 2 - 3, 0, -4, 6, 9, d - 16, stone); k.slab(w / 2 + 3, 0, -4, 6, 9, d - 16, stone);   // aisles
  for (let z = -d / 2 + 8; z <= d / 2 - 14; z += 7) for (const s of [-1, 1]) k.slab(s * (w / 2 + 6.4), 0, z, 1.0, 11, 2.2, stone);   // buttresses
  // the west front and tower
  const tz = d / 2 - 6;
  k.slab(0, 0, tz, 12, 34, 12, stone);
  k.cyl(0, 34, tz, 6.6, 18, roof, 8, 0.05);                                                          // the spire
  const rose = glowMat(0xff9a5a, 0.1), lamps = glowMat(0xffd59a, 0.2);
  const rm = new THREE.Mesh(new THREE.CircleGeometry(3.4, 32), rose); rm.position.set(0, 20, tz + 6.05); k.g.add(rm);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.beam([0, 20, tz + 6.1], [Math.cos(a) * 3.4, 20 + Math.sin(a) * 3.4, tz + 6.1], 0.12, dark); }
  k.slab(0, 0, tz + 6.05, 3.6, 6.5, 0.1, lamps);                                                    // the west door, lit
  for (const x of [-2.6, 2.6]) k.cyl(x, 0, tz + 7.4, 0.12, 3.0, dark, 8), k.sphere(x, 3.2, tz + 7.4, 0.3, lamps, 10);
  const sign = new Sign(768, 192, { bg: '#25211c', ink: '#f1e4c8', font: '700', border: '#9a8a6a' });
  board(k.g, sign, 0, 1.4, tz + 10, 4.2, 1.05);
  k.slab(0, 0, tz + 9.9, 4.4, 0.6, 0.2, dark);
  return {
    group: k.g, door: [0, tz + 11],
    setState(live, night, line) {
      sign.draw(['THE ABBEY NAVE', line]); rose.emissiveIntensity = live ? 0.8 + 2.2 * night : 0.04; lamps.emissiveIntensity = live ? 0.6 + 1.6 * night : 0.1 + 0.4 * night; sign.mat.emissiveIntensity = 0.2 + (live ? 0.6 : 0.1) * (0.5 + night);
    },
  };
}

/** The Timber Shed at Fernhollow: an open-sided music shed in the vineyards, the lawn rolling down in front of it. */
function shed(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { w, d } = v;
  const wood = mat(TIMBER, 0.8), roof = mat(0x5b4a3a, 0.85), lawn = mat(LAWN, 1), deck = mat(0x8a6a48, 0.8);
  const sd = d * 0.5, sz = -d / 2 + sd / 2;                                                         // the shed sits at the back, the lawn in front
  k.slab(0, -6, sz, w + 0.6, 6.15, sd + 0.6, wood);
  k.slab(0, 0, sz - sd / 2 + 6, w - 10, 1.4, 10, deck);                                               // the stage
  k.slab(0, 0, sz - sd / 2 + 0.6, w - 6, 12, 1.2, wood);                                              // the back wall (the shell)
  for (let x = -w / 2; x <= w / 2 + 1e-6; x += w / 6) for (const z of [sz - sd / 2, sz + sd / 2]) k.cyl(x, 0, z, 0.45, 11, wood, 10);
  k.gable(0, 11, sz, w + 2, sd + 2, 6, roof, Math.PI / 2);
  k.slab(0, -0.4, d / 4, w, 0.45, d / 2, lawn);                                                       // the lawn
  for (let r = 0; r < 4; r++) for (let x = -w / 2 + 5; x <= w / 2 - 5; x += 4) { const b = bench(); b.position.set(x, 0, sz + sd / 2 + 3 + r * 2.4); k.g.add(b); }
  const wash = glowMat(0xffc07a, 0.1), lanterns = glowMat(0xffd59a, 0.2);
  const wm = new THREE.Mesh(new THREE.PlaneGeometry(w - 8, 10), wash); wm.position.set(0, 6.4, sz - sd / 2 + 1.25); k.g.add(wm);
  for (let x = -w / 2; x <= w / 2 + 1e-6; x += w / 6) k.sphere(x, 9.6, sz + sd / 2 + 0.6, 0.35, lanterns, 10);
  const gate = new Sign(768, 192, { bg: '#2b2016', ink: '#f6e6c0', font: '800' });
  board(k.g, gate, 0, 2.6, d / 2 - 0.5, 6, 1.5);
  for (const x of [-3.2, 3.2]) k.slab(x, 0, d / 2 - 0.6, 0.35, 3.6, 0.35, wood);
  return {
    group: k.g, door: [0, d / 2 + 1],
    setState(live, night, line) {
      gate.draw(['THE TIMBER SHED', line]); wash.emissiveIntensity = live ? 0.4 + 1.5 * night : 0.02; lanterns.emissiveIntensity = glowLevel(live, night, 0.02, 0.6, 2.4); gate.mat.emissiveIntensity = live ? 0.4 + night : 0.12;
    },
  };
}

/** The Forest Stage at Thornwald: a timber stage under a shell of bent laths, log terraces climbing the slope among the giant trees. */
function forestStage(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { w, d } = v;
  const wood = mat(DARKWOOD, 0.85), logs = mat(0x6a4a30, 0.9), deck = mat(0x8a6a48, 0.8);
  const stz = -d / 2 + 8;
  k.slab(0, -4, stz, 24.6, 4.1, 12.6, wood);
  k.slab(0, 0, stz, 24, 1.6, 12, deck);
  for (let i = 0; i < 9; i++) {                                                                       // the lath shell
    const a0 = Math.PI * (0.1 + 0.8 * (i / 8));
    k.beam([Math.cos(a0) * 12, 1.6, stz - 4], [Math.cos(a0) * 6, 1.6 + Math.sin(a0) * 11, stz - 6], 0.18, wood);
  }
  const shellM = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 10, 24, 1, true, Math.PI / 2 + 0.2, Math.PI - 0.4), wood);
  shellM.rotation.x = Math.PI / 2; shellM.position.set(0, 1.6, stz - 6); shellM.scale.set(1, 1, 0.9); shellM.castShadow = true; k.g.add(shellM);
  for (let r = 0; r < 8; r++) { const rad = 14 + r * 3.6, z0 = stz; for (let i = -5; i <= 5; i++) { const a = Math.PI / 2 + i * 0.13; k.cylX(Math.cos(a) * rad, 0.35 + r * 0.55, z0 + Math.sin(a) * rad, 0.35, 3.2, logs, 8); } }
  const wash = glowMat(0xa8d6ff, 0.1), lanterns = glowMat(0xffd59a, 0.2);
  const wm = new THREE.Mesh(new THREE.CircleGeometry(9, 24, 0, Math.PI), wash); wm.position.set(0, 1.7, stz - 5.6); k.g.add(wm);
  for (let i = -3; i <= 3; i++) { k.cyl(i * 5, 0, d / 2 - 1, 0.08, 2.6, wood, 6); k.sphere(i * 5, 2.7, d / 2 - 1, 0.22, lanterns, 8); }
  const sign = new Sign(768, 192, { bg: '#1a1f14', ink: '#e8f0d0', font: '800' });
  board(k.g, sign, 0, 2.2, d / 2 + 0.2, 6, 1.5);
  return {
    group: k.g, door: [0, d / 2 + 1.5],
    setState(live, night, line) {
      sign.draw(['THE FOREST STAGE', line]); wash.emissiveIntensity = live ? 0.4 + 1.4 * night : 0.02; lanterns.emissiveIntensity = glowLevel(live, night, 0.03, 0.6, 2.4); sign.mat.emissiveIntensity = live ? 0.4 + night : 0.12;
    },
  };
}

/** The Redrock Bowl at Ember Mesa: terraces cut into the canyon floor between two red-rock monoliths, a stage at the bottom. */
function bowl(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), { d } = v;
  const rock = mat(RED_ROCK, 0.95), deck = mat(0x5a4a40, 0.8);
  const b = amphitheatreBowl(12, 34, 16); b.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.material = rock; }); k.g.add(b);
  k.slab(0, -2, -4, 22, 2.8, 10, deck);
  // the monoliths: tall, leaning, faceted slabs of sandstone (a dodecahedron stretched and sheared), each its own shape
  for (const [x, z, r, h, lean] of [[-26, -12, 10, 36, 0.12], [26, -8, 12, 44, -0.1], [0, -26, 15, 28, 0.05]] as const) {
    const g = new THREE.DodecahedronGeometry(1, 1), p = g.attributes.position as THREE.BufferAttribute;
    for (let j = 0; j < p.count; j++) { const y = p.getY(j), n = Math.sin(p.getX(j) * 5.1 + x) * 0.12 + Math.cos(p.getZ(j) * 4.3 + z) * 0.1; p.setXYZ(j, p.getX(j) * r * (1 + n) * (1 - 0.35 * Math.max(0, y)), (y + 1) * h / 2 - 3, p.getZ(j) * r * 0.62 * (1 + n)); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, rock); m.position.set(x, 0, z); m.rotation.set(0, x * 0.07, lean); m.castShadow = m.receiveShadow = true; k.g.add(m);
  }
  const wash = glowMat(0xffa86a, 0.1), torches = glowMat(0xffc27a, 0.2);
  const wm = new THREE.Mesh(new THREE.PlaneGeometry(20, 12), wash); wm.position.set(0, 6, -8.9); k.g.add(wm);
  for (let i = -4; i <= 4; i++) { const a = Math.PI / 2 + i * 0.16; k.sphere(Math.cos(a) * 36, 8, Math.sin(a) * 36, 0.3, torches, 8); }
  const sign = new Sign(768, 192, { bg: '#2a140c', ink: '#ffe2c8', font: '800' });
  board(k.g, sign, 0, 2.2, d / 2 - 1.5, 6, 1.5);
  for (const x of [-3.2, 3.2]) k.slab(x, 0, d / 2 - 1.6, 0.4, 3.4, 0.4, rock);
  return {
    group: k.g, door: [0, d / 2],
    setState(live, night, line) {
      sign.draw(['THE REDROCK BOWL', line]); wash.emissiveIntensity = live ? 0.4 + 1.6 * night : 0.02; torches.emissiveIntensity = glowLevel(live, night, 0.02, 0.7, 2.6); sign.mat.emissiveIntensity = live ? 0.4 + night : 0.12;
    },
  };
}

/** The civic opera hall already stands downtown: Orchestra Hall gets only its lit name pylon on the forecourt. */
function operaPylon(v: MusicVenue): VenueBuilding {
  const k = new Kit('venue:' + v.id), slab = mat(0x1a1c22, 0.4, 0.3);
  k.slab(0, -1, 0, 3.6, 7.5, 1.2, slab);
  const sign = new Sign(256, 512, { bg: '#0d0e14', ink: '#f3eadb', font: '800', border: '#d0bcff' });
  board(k.g, sign, 0, 3.6, 0.62, 3.2, 6.2);
  const back = board(k.g, sign, 0, 3.6, -0.62, 3.2, 6.2, Math.PI); void back;
  return {
    group: k.g, door: [0, 2.5],
    setState(live, night, line) { sign.draw(['ORCHESTRA', 'HALL', 'OPUS 8.4', ...line.split(' · ')]); sign.mat.emissiveIntensity = live ? 0.8 + 1.4 * night : 0.25 + 0.3 * night; },
  };
}

export function buildVenue(v: MusicVenue): VenueBuilding {
  switch (v.kind) {
    case 'club': return club(v);
    case 'theatre': return theatre(v);
    case 'dance-hall': return danceHall(v);
    case 'ballroom': return ballroom(v);
    case 'glass-hall': return glassHall(v);
    case 'abbey': return abbey(v);
    case 'shed': return shed(v);
    case 'forest-stage': return forestStage(v);
    case 'bowl': return bowl(v);
    case 'opera': return operaPylon(v);
  }
}
