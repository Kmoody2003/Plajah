// Channel 8.9 Blue Lantern: the jazz instruments the Opus hall doesn't have, built in code.
// Saxophones (soprano, alto, tenor, baritone), a 1930s–50s drum kit, archtop guitar, tenor banjo,
// vibraphone, a barrelhouse upright piano, ribbon microphones and big-band music stands.
// The Opus models (services/opus/instrumentModels3D.ts) cover trumpet, trombone, tuba, the
// strings, the bass and the grand. Every piece here is a small group of shared-material meshes.
//
// Conventions match orchestraAvatarCast: the player faces +Z, the player's left is +X.

import * as THREE from 'three';
import type { InstrumentMaterialPack } from '../../opus/instrumentModels3D';
import { isPianoBlackKey, pianoMidiToKeyX } from '../../opus/liveNoteTracker';
import { kickLogoTexture } from './clubTextures';

export interface ClubMats extends InstrumentMaterialPack {
  nickel: THREE.Material;
  pearlWhite: THREE.Material;
  pearlBlue: THREE.Material;
  cymbal: THREE.Material;
  vibeBar: THREE.Material;
  felt: THREE.Material;
  tortoise: THREE.Material;
  sunburstWood: THREE.Material;
  bandFront: THREE.Material;
  /** The kick drum's front head, with the Plajah logo. */
  kickLogo: THREE.Material;
}

export function createClubMats(bandFront: THREE.Texture | undefined): ClubMats {
  const phys = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial(p);
  const s = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  return {
    violinWood: phys({ color: 0x8a3a14, roughness: 0.24, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    spruceLight: s({ color: 0xd9b382, roughness: 0.48 }),
    ebonyLacquer: s({ color: 0x0b0a0d, roughness: 0.1, metalness: 0.05, envMapIntensity: 1.3 }),
    ebonyMatte: s({ color: 0x141216, roughness: 0.42, metalness: 0.08 }),
    brass: s({ color: 0xe2b85a, roughness: 0.2, metalness: 1, envMapIntensity: 1.35 }),
    silver: s({ color: 0xdfe4ea, roughness: 0.16, metalness: 1, envMapIntensity: 1.3 }),
    copper: s({ color: 0xc96b33, roughness: 0.22, metalness: 0.9 }),
    calfskin: s({ color: 0xeadec6, roughness: 0.74 }),
    ivory: s({ color: 0xf6f0e2, roughness: 0.3 }),
    woodMaple: s({ color: 0x7c4a24, roughness: 0.34 }),
    standMetal: s({ color: 0x1a1715, roughness: 0.5, metalness: 0.55 }),
    nickel: s({ color: 0xcfd3d8, roughness: 0.22, metalness: 1, envMapIntensity: 1.2 }),
    pearlWhite: s({ color: 0xece6da, roughness: 0.22, metalness: 0.15, envMapIntensity: 1.1 }),
    pearlBlue: s({ color: 0x1d3c8a, roughness: 0.2, metalness: 0.35, envMapIntensity: 1.2 }),
    cymbal: s({ color: 0xc9953e, roughness: 0.26, metalness: 1, envMapIntensity: 1.4, side: THREE.DoubleSide }),
    vibeBar: s({ color: 0xc8ccd2, roughness: 0.3, metalness: 1, envMapIntensity: 1.2 }),
    felt: s({ color: 0x5a1a20, roughness: 0.95 }),
    tortoise: s({ color: 0x3a1a0c, roughness: 0.3 }),
    sunburstWood: s({ color: 0x9a5a22, roughness: 0.28, envMapIntensity: 0.9 }),
    bandFront: s({ color: 0xffffff, roughness: 0.3, metalness: 0.2, map: bandFront ?? null }),
    kickLogo: s({ color: 0xffffff, roughness: 0.62, map: kickLogoTexture() }),
  };
}

/** A tube along `pts` whose radius follows `radii` (one per point). */
function taperedTube(pts: THREE.Vector3[], radii: number[], radial = 10): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = Math.max(8, pts.length * 6);
  const frames = curve.computeFrenetFrames(segs, false);
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = curve.getPointAt(t);
    const fi = t * (radii.length - 1);
    const k = Math.min(radii.length - 2, Math.floor(fi));
    const rr = radii[k] + (radii[k + 1] - radii[k]) * (fi - k);
    const N = frames.normals[i], B = frames.binormals[i];
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const nx = c * N.x + s * B.x, ny = c * N.y + s * B.y, nz = c * N.z + s * B.z;
      pos.push(p.x + rr * nx, p.y + rr * ny, p.z + rr * nz);
      nrm.push(nx, ny, nz);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

function bell(throat: number, mouth: number, len: number, segs = 18): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push(new THREE.Vector2(throat + (mouth - throat) * Math.pow(t, 3.2), t * len));
  }
  pts.push(new THREE.Vector2(mouth * 0.96, len - 0.004));
  return new THREE.LatheGeometry(pts, segs);
}

export type SaxKind = 'soprano' | 'alto' | 'tenor' | 'bari';

export interface SaxModel {
  group: THREE.Group;
  /** Where the hands go, in the sax's own frame (origin at the mouthpiece tip). */
  leftHand: THREE.Vector3;
  rightHand: THREE.Vector3;
  /** Articulating brass key cups / pearl touches driven by live sounding notes! */
  keyCups: THREE.Object3D[];
}

/**
 * A saxophone with its mouthpiece tip at the origin, the body hanging down (−Y) and slightly
 * forward (+Z), the bow at the bottom and the bell rising in front. Soprano is straight.
 */
export function buildSaxophone(mats: ClubMats, kind: SaxKind): SaxModel {
  const g = new THREE.Group();
  g.name = `Sax:${kind}`;
  const keyCups: THREE.Object3D[] = [];
  if (kind === 'soprano') {
    const len = 0.64;
    const body = new THREE.Mesh(taperedTube([new THREE.Vector3(0, -0.05, 0.02), new THREE.Vector3(0, -0.05 - len * 0.5, 0.02 + len * 0.2), new THREE.Vector3(0, -0.05 - len, 0.02 + len * 0.4)], [0.007, 0.014, 0.022]), mats.brass);
    g.add(body);
    const b = new THREE.Mesh(bell(0.022, 0.048, 0.08), mats.brass);
    b.position.set(0, -0.05 - len, 0.02 + len * 0.4);
    b.rotation.x = Math.PI + 0.38;
    g.add(b);
    const mp = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 0.06, 8), mats.ebonyMatte);
    mp.position.set(0, -0.025, 0.008);
    mp.rotation.x = 0.38;
    const lig = new THREE.Mesh(new THREE.CylinderGeometry(0.0082, 0.0092, 0.018, 8), mats.brass);
    lig.position.set(0, -0.036, 0.014);
    lig.rotation.x = 0.38;
    g.add(mp, lig);
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.005, 8), mats.pearlWhite);
      cup.position.set(0, -0.14 - t * 0.34, 0.06 + t * 0.14 + 0.016);
      cup.rotation.x = Math.PI * 0.5;
      cup.userData.baseZ = cup.position.z;
      cup.userData.livePart = true;
      g.add(cup);
      keyCups.push(cup);
    }
    return { group: g, leftHand: new THREE.Vector3(0.0, -0.2, 0.1), rightHand: new THREE.Vector3(0.0, -0.42, 0.18), keyCups };
  }
  const sc = kind === 'alto' ? 1 : kind === 'tenor' ? 1.24 : 1.62;
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x * sc, y * sc, z * sc);
  // neck (crook) from the mouthpiece + octave key lever + cork ferrule
  const neckPts = kind === 'tenor'
    ? [V(0, -0.03, 0.02), V(0, -0.06, 0.08), V(-0.01, -0.12, 0.12), V(-0.02, -0.17, 0.12)]
    : [V(0, -0.03, 0.02), V(0, -0.07, 0.07), V(-0.015, -0.13, 0.1), V(-0.02, -0.16, 0.1)];
  const neck = new THREE.Mesh(taperedTube(neckPts, [0.0065 * sc, 0.008 * sc, 0.01 * sc, 0.012 * sc], 10), mats.brass);
  const octKey = new THREE.Mesh(new THREE.BoxGeometry(0.004 * sc, 0.012 * sc, 0.065 * sc), mats.brass);
  octKey.position.copy(V(-0.005, -0.055, 0.065));
  octKey.rotation.x = 0.45;
  const bodyPts = [V(-0.02, -0.16, 0.1), V(-0.03, -0.34, 0.11), V(-0.04, -0.56, 0.12), V(-0.045, -0.64, 0.15), V(-0.045, -0.655, 0.2), V(-0.04, -0.63, 0.25), V(-0.035, -0.52, 0.27)];
  const body = new THREE.Mesh(taperedTube(bodyPts, [0.014 * sc, 0.019 * sc, 0.026 * sc, 0.03 * sc, 0.032 * sc, 0.034 * sc, 0.037 * sc], 14), mats.brass);
  const b = new THREE.Mesh(bell(0.037 * sc, 0.068 * sc, 0.12 * sc, 22), mats.brass);
  b.position.copy(V(-0.035, -0.52, 0.27));
  b.rotation.x = -0.12;
  // Bell-to-body reinforcement brace + lower key guard bow + thumb hook
  const bellBrace = new THREE.Mesh(new THREE.CylinderGeometry(0.004 * sc, 0.004 * sc, 0.13 * sc, 6), mats.brass);
  bellBrace.rotation.x = Math.PI * 0.5;
  bellBrace.position.copy(V(-0.036, -0.49, 0.19));
  const bowGuard = new THREE.Mesh(new THREE.TorusGeometry(0.036 * sc, 0.003 * sc, 6, 12, Math.PI), mats.brass);
  bowGuard.position.copy(V(-0.015, -0.56, 0.24));
  bowGuard.rotation.y = Math.PI * 0.5;
  g.add(neck, octKey, body, b, bellBrace, bowGuard);
  // Articulating key cups + pearl touches down the front of the body (kept unmerged for live fingering!)
  for (let i = 0; i < 9; i++) {
    const t = i / 8;
    const y = -0.2 - t * 0.36, z = 0.1 + t * 0.02;
    const keyGrp = new THREE.Group();
    keyGrp.position.copy(V(-0.03 - t * 0.012, y, z + 0.024));
    keyGrp.userData.baseZ = keyGrp.position.z;
    keyGrp.userData.livePart = true;
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.011 * sc, 0.011 * sc, 0.006, 10), mats.brass);
    cup.rotation.x = Math.PI / 2;
    keyGrp.add(cup);
    if (i % 2 === 0 || i === 1 || i === 5) {
      const touch = new THREE.Mesh(new THREE.CylinderGeometry(0.0058 * sc, 0.0058 * sc, 0.004, 8), mats.pearlWhite);
      touch.position.z = 0.006 * sc;
      touch.rotation.x = Math.PI / 2;
      keyGrp.add(touch);
    }
    g.add(keyGrp);
    keyCups.push(keyGrp);
  }
  // bari: the loop at the top of the body
  if (kind === 'bari') {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.035 * sc, 0.011 * sc, 6, 16, Math.PI), mats.brass);
    loop.position.copy(V(-0.02, -0.15, 0.08));
    loop.rotation.set(0, Math.PI / 2, 0);
    g.add(loop);
  }
  const mp = new THREE.Mesh(new THREE.CylinderGeometry(0.0075 * sc, 0.011 * sc, 0.07 * sc, 10), mats.ebonyMatte);
  mp.position.copy(V(0, -0.016, 0.012));
  mp.rotation.x = 0.5;
  const ligature = new THREE.Mesh(new THREE.CylinderGeometry(0.0095 * sc, 0.0115 * sc, 0.022 * sc, 10), mats.brass);
  ligature.position.copy(V(0, -0.026, 0.020));
  ligature.rotation.x = 0.5;
  const reed = new THREE.Mesh(new THREE.BoxGeometry(0.008 * sc, 0.042 * sc, 0.002), mats.spruceLight);
  reed.position.copy(V(0, -0.022, 0.006));
  reed.rotation.x = 0.5;
  g.add(mp, ligature, reed);
  return { group: g, leftHand: V(-0.025, -0.25, 0.14), rightHand: V(-0.04, -0.47, 0.15), keyCups };
}

export interface DrumKitModel {
  group: THREE.Group;
  /** Strike points in the kit frame (drummer seated at the origin, facing +Z). */
  snare: THREE.Vector3;
  hat: THREE.Vector3;
  ride: THREE.Vector3;
  tom: THREE.Vector3;
  floorTom: THREE.Vector3;
  crash: THREE.Vector3;
  /** Cymbals that sway when struck (set rotation.z in the poser). */
  rideCymbal: THREE.Object3D;
  crashCymbal: THREE.Object3D;
  hatTop: THREE.Object3D;
  /** Bass drum front head (pulses with the kick). */
  kickHead: THREE.Object3D;
  /** Swinging felt bass-drum beater + foot pedal animated on every `jzKick` note! */
  kickBeater: THREE.Object3D;
  /** Snare, rack tom & floor tom batter heads (subtle flex on stick impact). */
  snareHead: THREE.Object3D;
  tomHead: THREE.Object3D;
  floorTomHead: THREE.Object3D;
}

function drum(mats: ClubMats, shell: THREE.Material, dia: number, depth: number): THREE.Group {
  const g = new THREE.Group();
  const r = dia / 2;
  const sh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, depth, 28, 1, true), shell);
  g.add(sh);
  for (const sy of [-1, 1]) {
    const head = new THREE.Mesh(new THREE.CircleGeometry(r * 0.985, 28), mats.calfskin);
    head.rotation.x = sy > 0 ? -Math.PI / 2 : Math.PI / 2;
    head.position.y = sy * depth / 2;
    g.add(head);
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 5, 28), mats.nickel);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = sy * depth / 2;
    g.add(hoop);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const lug = new THREE.Mesh(new THREE.BoxGeometry(0.014, depth * 0.5, 0.018), mats.nickel);
    lug.position.set(Math.cos(a) * (r + 0.006), 0, Math.sin(a) * (r + 0.006));
    lug.rotation.y = -a;
    g.add(lug);
  }
  return g;
}

function cymbal(mats: ClubMats, dia: number): THREE.Mesh {
  const pts = [new THREE.Vector2(0.0, 0.018), new THREE.Vector2(dia * 0.08, 0.016), new THREE.Vector2(dia * 0.12, 0.008), new THREE.Vector2(dia * 0.5, -0.006)];
  return new THREE.Mesh(new THREE.LatheGeometry(pts, 32), mats.cymbal);
}

function standPole(mats: ClubMats, h: number): THREE.Group {
  const g = new THREE.Group();
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, h, 6), mats.nickel);
  p.position.y = h / 2;
  g.add(p);
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 5), mats.nickel);
    const a = (i / 3) * Math.PI * 2;
    leg.position.set(Math.cos(a) * 0.14, 0.09, Math.sin(a) * 0.14);
    leg.rotation.set(Math.sin(a) * 0.95, 0, -Math.cos(a) * 0.95);
    g.add(leg);
  }
  return g;
}

/** A 1930s–50s four-piece kit in white marine pearl with brass and nickel, plus throne. */
export function buildDrumKit(mats: ClubMats, era: 'twenties' | 'swing' | 'modern'): DrumKitModel {
  const g = new THREE.Group();
  g.name = 'DrumKit';
  const shell = era === 'modern' ? mats.pearlBlue : mats.pearlWhite;
  const kickDia = era === 'twenties' ? 0.71 : 0.56;
  const kick = drum(mats, shell, kickDia, 0.36);
  kick.rotation.x = Math.PI / 2;
  kick.position.set(0.0, kickDia / 2 + 0.02, 0.66);
  g.add(kick);
  // the front head (drum(): shell, back head, hoop, front head, …) faces the room and carries the Plajah logo;
  // the kick's turn and the head's own cancel, so the circle's UVs come out upright
  const kickHead = kick.children[3] as THREE.Mesh;
  kickHead.material = mats.kickLogo;
  // Swinging bass-drum pedal + felt beater behind the batter head (strikes live on every jzKick!)
  const kickBeater = new THREE.Group();
  kickBeater.position.set(0, 0.08, 0.44);
  const beaterRod = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.24, 6), mats.nickel);
  beaterRod.position.set(0, 0.12, 0);
  const beaterHead = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.032, 10), mats.ivory);
  beaterHead.rotation.x = Math.PI * 0.5;
  beaterHead.position.set(0, 0.24, 0.01);
  const pedalPlate = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.012, 0.22), mats.nickel);
  pedalPlate.position.set(0, -0.04, -0.10);
  pedalPlate.rotation.x = 0.16;
  kickBeater.add(beaterRod, beaterHead, pedalPlate);
  g.add(kickBeater);
  const snare = drum(mats, shell, 0.36, 0.14);
  snare.position.set(0.14, 0.62, 0.36);
  snare.rotation.z = -0.08;
  g.add(snare);
  const snareHead = snare.children[3] as THREE.Mesh;
  const sStand = standPole(mats, 0.52);
  sStand.position.set(0.14, 0, 0.36);
  g.add(sStand);
  const tom = drum(mats, shell, 0.3, 0.22);
  tom.position.set(0.06, kickDia + 0.18, 0.6);
  tom.rotation.x = -0.35;
  g.add(tom);
  const tomHead = tom.children[3] as THREE.Mesh;
  const ftom = drum(mats, shell, 0.4, 0.36);
  ftom.position.set(-0.44, 0.44, 0.36);
  g.add(ftom);
  const floorTomHead = ftom.children[3] as THREE.Mesh;
  for (let i = 0; i < 3; i++) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 5), mats.nickel);
    const a = (i / 3) * Math.PI * 2;
    leg.position.set(-0.44 + Math.cos(a) * 0.21, 0.13, 0.36 + Math.sin(a) * 0.21);
    g.add(leg);
  }
  // hi-hat
  const hatStand = standPole(mats, 0.84);
  hatStand.position.set(0.42, 0, 0.38);
  g.add(hatStand);
  const hatBot = cymbal(mats, 0.36);
  hatBot.position.set(0.42, 0.84, 0.38);
  g.add(hatBot);
  const hatTop = cymbal(mats, 0.36);
  hatTop.rotation.x = Math.PI;
  hatTop.position.set(0.42, 0.875, 0.38);
  g.add(hatTop);
  // ride and crash on boom stands
  const rideStand = standPole(mats, 0.92);
  rideStand.position.set(-0.5, 0, 0.7);
  g.add(rideStand);
  const ridePivot = new THREE.Group();
  ridePivot.position.set(-0.46, 0.96, 0.66);
  const ride = cymbal(mats, 0.52);
  ride.rotation.x = 0.12;
  ridePivot.add(ride);
  g.add(ridePivot);
  const crashStand = standPole(mats, 1.06);
  crashStand.position.set(0.5, 0, 0.74);
  g.add(crashStand);
  const crashPivot = new THREE.Group();
  crashPivot.position.set(0.44, 1.1, 0.7);
  const crash = cymbal(mats, 0.42);
  crash.rotation.x = 0.28;
  crashPivot.add(crash);
  g.add(crashPivot);
  if (era === 'twenties') {
    // woodblock and cowbell clamped to the kick hoop
    const wb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.06, 0.07), mats.woodMaple);
    wb.position.set(-0.12, kickDia + 0.08, 0.5);
    g.add(wb);
  }
  // throne
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.08, 18), mats.felt);
  seat.position.set(0, 0.5, -0.02);
  g.add(seat);
  const tp = standPole(mats, 0.46);
  tp.position.set(0, 0, -0.02);
  g.add(tp);
  return {
    group: g,
    snare: new THREE.Vector3(0.14, 0.7, 0.36),
    hat: new THREE.Vector3(0.4, 0.9, 0.34),
    ride: new THREE.Vector3(-0.4, 0.99, 0.6),
    tom: new THREE.Vector3(0.06, kickDia + 0.28, 0.55),
    floorTom: new THREE.Vector3(-0.44, 0.63, 0.36),
    crash: new THREE.Vector3(0.4, 1.13, 0.62),
    rideCymbal: ridePivot,
    crashCymbal: crashPivot,
    hatTop,
    kickHead,
    kickBeater,
    snareHead,
    tomHead,
    floorTomHead,
  };
}

export interface FrettedModel {
  group: THREE.Group;
  /** Neck position at the nut and at the body joint, and the strum point (instrument frame). */
  nut: THREE.Vector3;
  neckJoint: THREE.Vector3;
  strum: THREE.Vector3;
  /** Individually animated strings (6 on archtop, 4 on banjo) that vibrate when plucked/strummed! */
  strings: THREE.Object3D[];
}

/** Archtop guitar (or tenor banjo) held across the lap: body at the origin, neck toward +X (player's left). */
export function buildFretted(mats: ClubMats, kind: 'archtop' | 'banjo'): FrettedModel {
  const g = new THREE.Group();
  g.name = `Fretted:${kind}`;
  const strings: THREE.Object3D[] = [];
  if (kind === 'archtop') {
    const outline = new THREE.Shape();
    outline.moveTo(0, -0.26);
    outline.bezierCurveTo(0.22, -0.26, 0.22, 0.02, 0.13, 0.06);
    outline.bezierCurveTo(0.17, 0.12, 0.16, 0.24, 0, 0.24);
    outline.bezierCurveTo(-0.16, 0.24, -0.17, 0.12, -0.13, 0.06);
    outline.bezierCurveTo(-0.22, 0.02, -0.22, -0.26, 0, -0.26);
    const body = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2 }), mats.sunburstWood);
    body.position.z = -0.04;
    g.add(body);
    for (const fx of [-0.075, 0.075]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.115, 0.004), mats.ebonyMatte);
      f.position.set(fx, -0.04, 0.054);
      f.rotation.z = fx < 0 ? -0.14 : 0.14;
      g.add(f);
    }
    // Floating jazz humbucker pickup, carved ebony bridge, chrome trapeze tailpiece, pickguard & knobs!
    const pickup = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.032, 0.014), mats.nickel);
    pickup.position.set(0, 0.14, 0.056);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.016, 0.018), mats.ebonyMatte);
    bridge.position.set(0, -0.09, 0.056);
    const tailpiece = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.11, 0.008), mats.nickel);
    tailpiece.position.set(0, -0.20, 0.055);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.17, 0.004), mats.tortoise);
    guard.position.set(-0.085, 0.02, 0.062);
    guard.rotation.z = 0.18;
    for (const [kx, ky] of [[-0.08, -0.12], [-0.11, -0.17]]) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.014, 10), mats.ebonyLacquer);
      knob.rotation.x = Math.PI * 0.5;
      knob.position.set(kx, ky, 0.058);
      g.add(knob);
    }
    g.add(pickup, bridge, tailpiece, guard);
  } else {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.07, 28), mats.woodMaple);
    pot.rotation.x = Math.PI / 2;
    const head = new THREE.Mesh(new THREE.CircleGeometry(0.145, 28), mats.calfskin);
    head.position.z = 0.036;
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.008, 6, 28), mats.nickel);
    hoop.position.z = 0.036;
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.008, 0.014), mats.spruceLight);
    bridge.position.set(0, -0.05, 0.044);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.07, 0.008), mats.nickel);
    tail.position.set(0, -0.13, 0.042);
    g.add(pot, head, hoop, bridge, tail);
  }
  // neck along local +Y, then turned so the neck runs to the player's left (+X)
  const neckLen = kind === 'archtop' ? 0.46 : 0.42;
  const neckStart = kind === 'archtop' ? 0.22 : 0.14;
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.05, neckLen, 0.025), mats.woodMaple);
  neck.position.set(0, neckStart + neckLen / 2, 0.035);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.046, neckLen, 0.006), mats.ebonyMatte);
  board.position.set(0, neckStart + neckLen / 2, 0.05);
  // 16 gleaming nickel fret wires along the fingerboard
  for (let f = 0; f < 16; f++) {
    const frac = (1 - Math.pow(2, -(f + 1) / 12)) / 0.65;
    if (frac > 0.98) break;
    const fret = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.0022, 0.0025), mats.nickel);
    fret.position.set(0, neckStart + neckLen * (1 - frac), 0.054);
    g.add(fret);
  }
  const headstock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.018), mats.ebonyLacquer);
  headstock.position.set(0, neckStart + neckLen + 0.08, 0.03);
  headstock.rotation.x = -0.2;
  // Chrome tuning keys on both sides of headstock
  const nStr = kind === 'archtop' ? 6 : 4;
  for (let t = 0; t < nStr; t++) {
    const side = t < nStr / 2 ? -1 : 1;
    const idx = t % (nStr / 2);
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.026, 6), mats.nickel);
    peg.rotation.z = Math.PI * 0.5;
    peg.position.set(side * 0.048, neckStart + neckLen + 0.04 + idx * 0.036, 0.028);
    g.add(peg);
  }
  // Individually vibrating taut steel strings from bridge to nut!
  const strLen = neckStart + neckLen + (kind === 'archtop' ? 0.10 : 0.06);
  const strMidY = (neckStart + neckLen - (kind === 'archtop' ? 0.10 : 0.06)) * 0.5;
  for (let s = 0; s < nStr; s++) {
    const sx = -0.018 + (s / (nStr - 1)) * 0.036;
    const rad = 0.0011 - s * 0.0001;
    const str = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, strLen, 4), mats.silver);
    str.position.set(sx, strMidY, 0.061);
    str.userData.baseX = sx;
    str.userData.livePart = true;
    g.add(str);
    strings.push(str);
  }
  g.add(neck, board, headstock);
  // turn: neck toward +X, tilted up a little
  g.rotation.z = -Math.PI / 2 + 0.38;
  const local = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyEuler(g.rotation);
  const holder = new THREE.Group();
  holder.add(g);
  return {
    group: holder,
    nut: local(0, neckStart + neckLen, 0.06),
    neckJoint: local(0, neckStart + 0.04, 0.06),
    strum: local(0, kind === 'archtop' ? -0.05 : -0.02, 0.07),
    strings,
  };
}

export interface VibesModel {
  group: THREE.Group;
  /** x of a MIDI note's bar (instrument frame, player behind at -Z facing +Z), bar height. */
  barX(midi: number): number;
  barY: number;
  barZ(midi: number): number;
  /** Individually animated aluminium tone bars by MIDI note! */
  barMeshes: Map<number, THREE.Mesh>;
  /** Rotating motor-driven tremolo fan shaft inside the resonators. */
  fanShaft: THREE.Object3D;
  /** Animated damper pedal bar at the base. */
  damperPedal: THREE.Object3D;
}

/** Vibraphone, F3–F6: aluminium bars over gold resonators, motorised fans & pedal! */
export function buildVibes(mats: ClubMats): VibesModel {
  const g = new THREE.Group();
  g.name = 'Vibraphone';
  const lo = 53, hi = 89;
  const width = 1.36;
  const barY = 0.88;
  const white = [0, 2, 4, 5, 7, 9, 11];
  const whites: number[] = [];
  for (let n = lo; n <= hi; n++) if (white.includes(n % 12)) whites.push(n);
  const step = width / whites.length;
  const xOf = (midi: number) => {
    let wi = 0;
    for (let i = 0; i < whites.length; i++) if (whites[i] <= midi) wi = i;
    const isBlack = !white.includes(((midi % 12) + 12) % 12);
    return width / 2 - (wi + (isBlack ? 1 : 0.5)) * step;
  };
  const barMeshes = new Map<number, THREE.Mesh>();
  for (let n = lo; n <= hi; n++) {
    const isBlack = !white.includes(n % 12);
    const len = 0.36 - ((n - lo) / (hi - lo)) * 0.18;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(step * 0.86, 0.012, len), mats.vibeBar);
    const z = isBlack ? 0.16 : -0.06;
    const y = barY + (isBlack ? 0.02 : 0);
    bar.position.set(xOf(n), y, z);
    bar.userData.baseY = y;
    g.add(bar);
    barMeshes.set(n, bar);
    const res = new THREE.Mesh(new THREE.CylinderGeometry(step * 0.3, step * 0.3, 0.2 + len * 0.6, 8), mats.brass);
    res.position.set(xOf(n), barY - 0.12 - len * 0.3, z);
    g.add(res);
  }
  // Rotating motor-driven tremolo pulsator shaft running beneath the tone bars
  const fanShaft = new THREE.Group();
  fanShaft.position.set(0, barY - 0.045, 0.04);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, width, 6), mats.nickel);
  rod.rotation.z = Math.PI * 0.5;
  fanShaft.add(rod);
  for (let i = 0; i < 12; i++) {
    const disc = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.002), mats.brass);
    disc.position.x = -width * 0.45 + (i / 11) * width * 0.9;
    fanShaft.add(disc);
  }
  g.add(fanShaft);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.1, 0.05, 0.62), mats.standMetal);
  frame.position.set(0, barY - 0.5, 0.05);
  const damperPedal = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.022, 0.12), mats.nickel);
  damperPedal.position.set(0, 0.09, -0.08);
  g.add(frame, damperPedal);
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, barY - 0.1, 0.05), mats.standMetal);
    leg.position.set(sx * (width / 2), (barY - 0.1) / 2, 0.05);
    g.add(leg);
  }
  return {
    group: g,
    barX: (m) => xOf(Math.max(lo, Math.min(hi, Math.round(m)))),
    barY,
    barZ: (m) => (white.includes(((Math.round(m) % 12) + 12) % 12) ? -0.06 : 0.16),
    barMeshes,
    fanShaft,
    damperPedal,
  };
}

export interface KeyboardModel {
  group: THREE.Group;
  /** Individually hinged animated 3D keys mapped by MIDI note number! */
  keyPivots: Map<number, THREE.Group>;
  /** Damper / sustain or organ swell expression pedal. */
  damperPedal: THREE.Object3D;
  /** Scale multiplier from Steinway 88-key `pianoMidiToKeyX` to this keyboard's keybed width. */
  keyScaleX: number;
  /** Optional exposed felt hammers (upright / felt piano) or drawbars (Hammond B3). */
  hammers?: Map<number, THREE.Object3D>;
}

/** Helper: build individually hinged white & black 3D keys facing +Z (player sits at +Z facing -Z)
 *  OR facing -Z (Steinway convention: `facingNegZ = true` so bass is +X and treble is -X). */
function buildAnimatedKeybed(
  parent: THREE.Group,
  mats: ClubMats,
  opts: { loMidi: number; hiMidi: number; y: number; zBack: number; scaleX: number; facingNegZ: boolean },
): Map<number, THREE.Group> {
  const keyPivots = new Map<number, THREE.Group>();
  const dirZ = opts.facingNegZ ? -1 : 1;
  const whiteKeyGeo = new THREE.BoxGeometry(0.021 * opts.scaleX, 0.020, 0.145);
  const blackKeyGeo = new THREE.BoxGeometry(0.0124 * opts.scaleX, 0.020, 0.090);
  for (let midi = opts.loMidi; midi <= opts.hiMidi; midi++) {
    const isBlack = isPianoBlackKey(midi);
    // When facing -Z (player at -Z facing +Z), bass is on player's LEFT (+X) -> `-pianoMidiToKeyX`
    const x = (opts.facingNegZ ? -1 : 1) * pianoMidiToKeyX(midi) * opts.scaleX;
    const pivot = new THREE.Group();
    pivot.position.set(x, opts.y + (isBlack ? 0.018 : 0), opts.zBack);
    const mesh = new THREE.Mesh(isBlack ? blackKeyGeo : whiteKeyGeo, isBlack ? mats.ebonyLacquer : mats.ivory);
    mesh.position.set(0, 0, dirZ * (isBlack ? 0.046 : 0.074));
    pivot.add(mesh);
    parent.add(pivot);
    keyPivots.set(midi, pivot);
  }
  return keyPivots;
}

/** Detailed Upright / Felt Piano with 61 individually hinged animated keys, visible hammers & brass pedals! */
export function buildUprightPiano(mats: ClubMats): KeyboardModel {
  const g = new THREE.Group();
  g.name = 'UprightPiano';
  const wood = mats.woodMaple;
  const case_ = new THREE.Mesh(new THREE.BoxGeometry(1.48, 1.24, 0.56), wood);
  case_.position.set(0, 0.62, 0.10);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.045, 0.60), wood);
  top.position.set(0, 1.26, 0.10);
  const keybed = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.06, 0.28), wood);
  keybed.position.set(0, 0.69, -0.28);
  const cheekL = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.09, 0.26), wood);
  cheekL.position.set(0.66, 0.75, -0.28);
  const cheekR = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.09, 0.26), wood);
  cheekR.position.set(-0.66, 0.75, -0.28);
  const fallboard = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.10, 0.03), mats.ebonyLacquer);
  fallboard.position.set(0, 0.80, -0.17);
  // Open front upper frame showing brass harp strings & felt hammer action!
  const harpBack = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.38, 0.02), mats.ebonyMatte);
  harpBack.position.set(0, 1.03, -0.175);
  g.add(case_, top, keybed, cheekL, cheekR, fallboard, harpBack);

  for (let s = 0; s < 14; s++) {
    const sx = -0.54 + (s / 13) * 1.08;
    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.36, 4), mats.brass);
    str.position.set(sx, 1.03, -0.188);
    str.rotation.z = s < 5 ? -0.16 : 0.04;
    g.add(str);
  }
  const hammers = new Map<number, THREE.Object3D>();
  for (let h = 0; h < 18; h++) {
    const midi = 36 + h * 3;
    const hx = -pianoMidiToKeyX(midi) * 0.88;
    const hm = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.036, 0.016), mats.ivory);
    hm.position.set(hx, 0.90, -0.195);
    hm.userData.baseZ = -0.195;
    g.add(hm);
    hammers.set(midi, hm);
  }
  const keyPivots = buildAnimatedKeybed(g, mats, { loMidi: 36, hiMidi: 96, y: 0.735, zBack: -0.18, scaleX: 0.88, facingNegZ: true });
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.64, 10), wood);
    leg.position.set(sx * 0.62, 0.32, -0.34);
    g.add(leg);
  }
  // 3 gleaming brass pedals (rightmost = sustain damper pedal)
  let damperPedal!: THREE.Mesh;
  for (const [px, idx] of [[-0.08, 0], [0, 1], [0.08, 2]] as const) {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.018, 0.14), mats.brass);
    ped.position.set(px, 0.08, -0.22);
    g.add(ped);
    if (idx === 0) damperPedal = ped;
  }
  const bench = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.06, 0.34), wood);
  bench.position.set(0, 0.49, -0.74);
  for (const bx of [-0.32, 0.32]) {
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.46, 0.28), wood);
    bl.position.set(bx, 0.23, -0.74);
    g.add(bl);
  }
  g.add(bench);
  return { group: g, keyPivots, damperPedal, keyScaleX: 0.88, hammers };
}

/** Iconic 1970s Fender Rhodes Suitcase 73 Electric Piano with 73 animated keys, speaker cabinet & sustain rod! */
export function buildRhodesSuitcase(mats: ClubMats): KeyboardModel {
  const g = new THREE.Group();
  g.name = 'RhodesSuitcase73';
  // Black Tolex lower stereo speaker cabinet + silver grille cloth
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.64, 0.46), mats.ebonyMatte);
  cab.position.set(0, 0.34, 0.04);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.10, 0.52, 0.015), mats.silver);
  grille.position.set(0, 0.35, 0.275);
  // Upper piano case + rounded fiberglass harp dome + brushed aluminium faceplate + chrome knobs!
  const upper = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.14, 0.56), mats.ebonyMatte);
  upper.position.set(0, 0.72, -0.04);
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 1.20, 14, 1, false, 0, Math.PI), mats.ebonyLacquer);
  dome.rotation.z = Math.PI * 0.5;
  dome.rotation.y = Math.PI * 0.5;
  dome.scale.set(0.55, 1, 1);
  dome.position.set(0, 0.79, 0.06);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.068, 0.018), mats.nickel);
  rail.position.set(0, 0.815, -0.175);
  for (let k = 0; k < 4; k++) {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.020, 10), mats.ebonyLacquer);
    knob.rotation.x = Math.PI * 0.5;
    knob.position.set(0.46 - k * 0.055, 0.815, -0.19);
    g.add(knob);
  }
  const keyPivots = buildAnimatedKeybed(g, mats, { loMidi: 28, hiMidi: 100, y: 0.742, zBack: -0.18, scaleX: 0.86, facingNegZ: true });
  // Chrome sustain push-rod + pedal box
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.62, 8), mats.nickel);
  rod.position.set(-0.04, 0.38, -0.16);
  const damperPedal = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.025, 0.18), mats.nickel);
  damperPedal.position.set(-0.04, 0.06, -0.22);
  const bench = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.34), mats.ebonyMatte);
  bench.position.set(0, 0.49, -0.74);
  for (const bx of [-0.30, 0.30]) {
    const bl = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.46, 8), mats.nickel);
    bl.position.set(bx, 0.23, -0.74);
    g.add(bl);
  }
  g.add(cab, grille, upper, dome, rail, rod, damperPedal, bench);
  return { group: g, keyPivots, damperPedal, keyScaleX: 0.86 };
}

/** Iconic Hammond B3 Console Organ (dual 61-key manuals, 9 drawbars, swell shoe, bass pedals & Leslie 122)! */
export function buildHammondB3(mats: ClubMats): KeyboardModel {
  const g = new THREE.Group();
  g.name = 'HammondB3';
  const walnut = mats.violinWood;
  // Main carved walnut console + fluted side legs + music desk
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.42, 0.62), walnut);
  body.position.set(0, 0.82, 0.04);
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(1.30, 0.045, 0.66), walnut);
  topCap.position.set(0, 1.05, 0.04);
  for (const sx of [-0.58, 0.58]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.96, 0.58), walnut);
    cheek.position.set(sx, 0.48, 0.02);
    g.add(cheek);
  }
  // 9 metallic harmonic drawbars across the upper rail (classic 888000000 jazz setting!)
  const drawbarPull = [0.06, 0.06, 0.06, 0.01, 0.02, 0.01, 0.01, 0.01, 0.03];
  for (let d = 0; d < 9; d++) {
    const db = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.014, 0.055), d < 2 ? mats.woodMaple : d % 2 === 0 ? mats.ivory : mats.ebonyLacquer);
    db.position.set(0.36 - d * 0.024, 0.96, -0.25 - drawbarPull[d]!);
    g.add(db);
  }
  // Dual 61-key manuals (upper manual = animated live keys; lower manual = accompaniment deck)
  const keyPivots = buildAnimatedKeybed(g, mats, { loMidi: 36, hiMidi: 96, y: 0.84, zBack: -0.18, scaleX: 0.84, facingNegZ: true });
  const lowerBed = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.022, 0.145), mats.ivory);
  lowerBed.position.set(0, 0.745, -0.29);
  g.add(lowerBed);
  // 18 radial walnut bass foot pedals + chrome expression swell shoe (`damperPedal`)!
  for (let p = 0; p < 18; p++) {
    const px = 0.46 - (p / 17) * 0.92;
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.024, 0.34), p % 3 === 1 ? mats.ebonyMatte : walnut);
    ped.position.set(px, 0.04, -0.28);
    g.add(ped);
  }
  const damperPedal = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.028, 0.22), mats.nickel);
  damperPedal.position.set(-0.18, 0.14, -0.22);
  damperPedal.rotation.x = 0.25;
  // Wooden Leslie 122 Rotary Speaker Cabinet tucked right beside the console!
  const leslie = new THREE.Group();
  leslie.position.set(-1.02, 0, 0.12);
  leslie.rotation.y = 0.22;
  const lCab = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.04, 0.50), walnut);
  lCab.position.y = 0.52;
  leslie.add(lCab);
  for (const ly of [0.82, 0.76, 0.70, 0.28, 0.22, 0.16]) {
    const louvre = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.022, 0.02), mats.ebonyMatte);
    louvre.position.set(0, ly, -0.252);
    leslie.add(louvre);
  }
  const bench = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.06, 0.34), walnut);
  bench.position.set(0, 0.52, -0.76);
  for (const bx of [-0.50, 0.50]) {
    const bl = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.50, 0.30), walnut);
    bl.position.set(bx, 0.25, -0.76);
    g.add(bl);
  }
  g.add(body, topCap, damperPedal, leslie, bench);
  return { group: g, keyPivots, damperPedal, keyScaleX: 0.84 };
}

/** A period ribbon microphone (the deco "pill") on a straight stand, head at height h. */
export function buildRibbonMic(mats: ClubMats, h: number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'RibbonMic';
  g.add(standPole(mats, h - 0.08));
  const yoke = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.006, 4, 16, Math.PI), mats.nickel);
  yoke.position.y = h - 0.02;
  g.add(yoke);
  const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.07, 4, 12), mats.nickel);
  head.position.y = h + 0.02;
  g.add(head);
  const grille = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.06, 12, 1, true), mats.ebonyMatte);
  grille.position.y = h + 0.02;
  g.add(grille);
  return g;
}

/** A big-band music stand with a lacquer band front (the deco "BL" monogram). */
export function buildBandStand(mats: ClubMats): THREE.Group {
  const g = new THREE.Group();
  const front = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.03), mats.bandFront);
  front.position.set(0, 0.42, 0.38);
  front.rotation.x = -0.12;
  g.add(front);
  const desk = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.03, 0.2), mats.ebonyLacquer);
  desk.position.set(0, 0.8, 0.3);
  desk.rotation.x = -0.6;
  g.add(desk);
  return g;
}

/** A deco side chair for seated players. */
export function buildPlayerChair(mats: ClubMats): THREE.Group {
  const g = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.19, 0.05, 16), mats.felt);
  seat.position.y = 0.47;
  g.add(seat);
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.3, 0.025), mats.ebonyLacquer);
  back.position.set(0, 0.72, -0.18);
  g.add(back);
  for (const [x, z] of [[0.14, 0.12], [-0.14, 0.12], [0.14, -0.15], [-0.14, -0.15]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.01, 0.46, 5), mats.brass);
    leg.position.set(x, 0.23, z);
    g.add(leg);
  }
  return g;
}

export function disposeGroup(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) m.geometry.dispose();
  });
}
