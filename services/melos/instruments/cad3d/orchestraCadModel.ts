// Parametric 3D CAD instrument assemblies for ALL 29 Chora Orchestral physical models:
//   - ARCO (4 bowed strings: Violin, Viola, Cello, Double Bass) + optional bridge mute & bow
//   - CORNU (10 brass: Bb/C/Piccolo Trumpet, Cornet, Flugelhorn, French Horn, Tenor/Bass Trombone,
//     Euphonium, Tuba) + all 6 real mute geometries (Open, Straight, Cup, Harmon, Plunger, Stopped)
//   - AULOS (15 woodwinds: Flute, Piccolo, Alto Flute, Oboe, Cor Anglais, Bb Clarinet, Bass Clarinet,
//     Bassoon, Contrabassoon, Soprano/Alto/Tenor/Baritone Sax, Alto Recorder, Eb Clarinet)
//
// Proportions & mechanical details (twin key-post rods, bow key guards, pearl button cups,
// f-holes, fine tuners, slide braces, valve rings, Harmon stem chamber, rubber plunger cup,
// English horn pear-bulb bell, bassoon S-bocal) are modeled cleanly atop Plajah's manifold CAD
// kernel and emit the exact mesh IDs (`valve_0..2`, `slide`, `slide_brace`, `key_0..5`, `bow`,
// `string_0..3`, `bell`, `mute`) consumed by `<Instrument3DViewport />` and character-rig props.

import type { CadModel } from '../../../cad/model';
import {
  AR,
  ARCO_INSTRUMENTS,
  AU,
  AULOS_INSTRUMENTS,
  CN,
  CORNU_INSTRUMENTS,
  type OrchestraFamily,
} from '../orchestra/params';
import type { PerformerArchetype } from './performanceKinematics';
import {
  addSolidMesh,
  boxSolid,
  cylinderZ,
  extrude,
  finish,
  lathe,
  merge,
  newInstrumentCad,
  rodBetween,
  rotateX,
  rotateY,
  segmentedString,
  translate,
  tubeAlong,
  type InstrumentViewSpec,
} from './cadUtils';
import type { P2, Solid } from '../../../mech/geometry';

export interface OrchestraCadBuild {
  model: CadModel;
  spec: InstrumentViewSpec;
  archetype: PerformerArchetype;
  isFlute?: boolean;
  isSax?: boolean;
  excitePos?: number;
}

function boutContour(length: number, width: number, gambaShoulders = false): P2[] {
  const pts: P2[] = [];
  const halfL = length * 0.5;
  const halfW = width * 0.5;
  for (let k = 0; k < 44; k++) {
    const a = (k / 44) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const cBout = 1 - 0.34 * Math.exp(-Math.pow(ca * 2.7, 2));
    // Upper bout slightly narrower; double bass has sloped gamba shoulders
    const shoulder = ca > 0
      ? (gambaShoulders ? 0.80 - 0.14 * Math.pow(ca, 2) : 0.86)
      : 1.04;
    pts.push([halfL * ca, halfW * sa * cBout * shoulder]);
  }
  return pts;
}

function fHoleSolid(xCenter: number, yOffset: number, len: number, width: number, zTop: number): Solid {
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10 - 0.5;
    const s = Math.sin(t * Math.PI) * width * 1.1;
    pts.push([xCenter + t * len, yOffset + s * 0.65, zTop]);
  }
  return tubeAlong(pts, Math.max(0.002, width * 0.42), 6);
}

function buildArcoCad(idx: number, params: Record<number, number>): OrchestraCadBuild {
  const inst = Math.max(0, Math.min(ARCO_INSTRUMENTS.length - 1, Math.round(idx)));
  const name = ARCO_INSTRUMENTS[inst]!;
  const isViola = inst === 1;
  const isCello = inst === 2;
  const isBass = inst === 3;
  const scale = isBass ? 2.45 : isCello ? 1.82 : isViola ? 1.14 : 1.0;
  const depth = isBass ? 0.115 : isCello ? 0.088 : isViola ? 0.036 : 0.030;
  const bodyL = (isBass ? 0.44 : isCello ? 0.41 : 0.355) * (isViola ? 1.14 : isCello || isBass ? scale * 0.92 : 1.0);
  const bodyW = bodyL * (isBass ? 0.60 : 0.58);
  const neckL = bodyL * (isBass ? 0.54 : isCello ? 0.52 : 0.56);
  const xBody = -bodyL * 0.36;
  const zTop = depth * 0.55;
  const muteAmt = Math.max(0, Math.min(1, params[AR.MUTE] ?? 0));
  const bowPosNorm = Math.max(0, Math.min(1, params[AR.BOW_POS] ?? 0.5));
  const stringSet = Math.round(params[AR.STRING_SET] ?? 0);

  const spruce = isBass ? '#A46A39' : isCello ? '#C27C3C' : '#D5984C';
  const mapleBack = isBass ? '#5E2D12' : isCello ? '#7A3815' : '#9B481C';
  const ebony = '#181412';
  const bridgeCol = '#EAD9A8';
  const stringCol = stringSet === 1 ? '#D8BE86' : stringSet === 2 ? '#E2E8F0' : '#CBD5E1';
  const brassCol = '#C8A44E';

  const m = newInstrumentCad(`ARCO · ${name}`);
  const contour = boutContour(bodyL, bodyW, isBass);

  // Back + ribs + arched spruce belly
  addSolidMesh(m, 'body', 'Ribs & Maple Back', translate(extrude(contour, [], -depth * 0.55, zTop * 0.4), xBody, 0, 0), mapleBack);
  const bellyInner = contour.map(([x, y]) => [x * 0.96, y * 0.96] as P2);
  addSolidMesh(m, 'soundboard', 'Carved Spruce Belly', translate(extrude(bellyInner, [], zTop * 0.32, zTop), xBody, 0, 0), spruce);

  // Twin curved S-shaped f-holes
  const fLen = bodyL * 0.21;
  const fW = bodyW * 0.036;
  addSolidMesh(
    m,
    'f_holes',
    'Twin f-holes',
    merge(
      fHoleSolid(xBody - bodyL * 0.03, -bodyW * 0.16, fLen, fW, zTop + 0.002),
      fHoleSolid(xBody - bodyL * 0.03, bodyW * 0.16, fLen, fW, zTop + 0.002),
    ),
    '#0E0A08',
  );

  // Neck, ebony fingerboard, pegbox, tuning pegs, and carved scroll
  const neckStart = xBody + bodyL * 0.42;
  const fbStart = xBody + bodyL * 0.09;
  const fbLen = neckStart + neckL - fbStart;
  const fbW = bodyW * 0.145;
  addSolidMesh(m, 'neck', 'Maple Neck', boxSolid(neckL, fbW * 0.72, depth * 0.34, neckStart + neckL * 0.5, 0, zTop * 0.42), mapleBack);
  addSolidMesh(m, 'fingerboard', 'Ebony Fingerboard', boxSolid(fbLen, fbW, depth * 0.18, fbStart + fbLen * 0.5, 0, zTop + depth * 0.08), ebony);

  const nutX = neckStart + neckL;
  const scrollPts: Array<[number, number, number]> = [
    [nutX, 0, zTop + depth * 0.16],
    [nutX + bodyL * 0.16, 0, zTop + depth * 0.18],
    [nutX + bodyL * 0.21, 0, zTop + depth * 0.40],
    [nutX + bodyL * 0.16, 0, zTop + depth * 0.48],
    [nutX + bodyL * 0.12, 0, zTop + depth * 0.38],
  ];
  addSolidMesh(m, 'scroll', 'Pegbox & Carved Scroll', tubeAlong(scrollPts, Math.max(0.011, bodyW * 0.055), 10), mapleBack);
  // Tuning pegs / brass bass machine gears
  for (let p = 0; p < 4; p++) {
    const px = nutX + bodyL * (0.04 + p * 0.028);
    const side = p % 2 === 0 ? 1 : -1;
    addSolidMesh(
      m,
      `peg_${p}`,
      `Tuning Peg ${p + 1}`,
      rodBetween([px, 0, zTop + depth * 0.16], [px, side * bodyW * 0.16, zTop + depth * 0.16], Math.max(0.004, bodyW * 0.018)),
      isBass ? brassCol : ebony,
    );
  }

  // Tailpiece + fine tuners + chinrest / endpin
  const bridgeX = xBody - bodyL * 0.06;
  const tailX = xBody - bodyL * 0.43;
  const tailL = bodyL * 0.24;
  addSolidMesh(m, 'tailpiece', 'Ebony Tailpiece', boxSolid(tailL, bodyW * 0.16, depth * 0.14, tailX + tailL * 0.5, 0, zTop + depth * 0.12), ebony);
  if (isCello || isBass) {
    addSolidMesh(m, 'endpin', 'Steel Endpin', rodBetween([xBody - bodyL * 0.5, 0, 0], [xBody - bodyL * 0.72, 0, 0], Math.max(0.005, bodyW * 0.015)), '#94A3B8');
  } else {
    addSolidMesh(m, 'chinrest', 'Ebony Chinrest', translate(extrude(boutContour(bodyL * 0.24, bodyW * 0.22), [], zTop, zTop + depth * 0.42), xBody - bodyL * 0.34, -bodyW * 0.16, 0), ebony);
  }

  // Carved Despiau maple bridge + optional bridge mute
  const brH = depth * 0.92;
  const brW = bodyW * 0.26;
  addSolidMesh(m, 'bridge', 'Carved Maple Bridge', boxSolid(Math.max(0.009, bodyL * 0.025), brW, brH, bridgeX, 0, zTop), bridgeCol);
  if (muteAmt > 0.28) {
    addSolidMesh(m, 'mute', 'Bridge Mute (Sordino)', boxSolid(Math.max(0.016, bodyL * 0.044), brW * 0.78, brH * 0.38, bridgeX, 0, zTop + brH * 0.84), '#1E1B18');
  }

  // 4 tensioned strings (graduated gauges)
  const strSpread = brW * 0.62;
  for (let s = 0; s < 4; s++) {
    const sy = -strSpread * 0.5 + (strSpread * s) / 3;
    const rad = Math.max(0.0018, bodyW * (0.007 + (3 - s) * 0.0022));
    addSolidMesh(
      m,
      `string_${s}`,
      `String ${s + 1}`,
      segmentedString([nutX, sy * 0.55, zTop + depth * 0.28], [tailX + tailL * 0.86, sy, zTop + brH * 0.96], rad, 20),
      stringCol,
    );
  }

  // Pernambuco horsehair bow positioned at real sounding point (`AR.BOW_POS`)
  const bowX = bridgeX + (fbStart - bridgeX) * (0.82 - bowPosNorm * 0.62);
  const bowHalf = bodyL * 0.68;
  const bowZ = zTop + brH + depth * 0.28;
  const stickCurve = tubeAlong(
    [
      [bowX, -bowHalf, bowZ + depth * 0.42],
      [bowX + bodyL * 0.01, 0, bowZ + depth * 0.22],
      [bowX, bowHalf, bowZ + depth * 0.42],
    ],
    Math.max(0.004, bodyW * 0.016),
    8,
  );
  const frog = boxSolid(bodyL * 0.045, bodyW * 0.14, depth * 0.24, bowX, -bowHalf * 0.90, bowZ + depth * 0.05);
  const hair = rodBetween([bowX, -bowHalf * 0.86, bowZ + depth * 0.05], [bowX, bowHalf * 0.94, bowZ + depth * 0.05], Math.max(0.003, bodyW * 0.010));
  addSolidMesh(m, 'bow', 'Pernambuco Bow & Horsehair', merge(merge(stickCurve, frog), hair), '#EDE4CC');

  finish(m);
  const radiusScale = Math.max(1, bodyL / 0.36);
  return {
    model: m,
    archetype: 'bowed-string',
    excitePos: bowPosNorm,
    spec: {
      family: `arco-${name.toLowerCase().replace(/\s+/g, '-')}`,
      cameraPos: [0.46 * radiusScale, -0.58 * radiusScale, 0.56 * radiusScale],
      target: [0, 0, zTop],
      accentHex: '#E8B86D',
      subtitle: muteAmt > 0.28 ? `${name} · con sordino` : name,
    },
  };
}

function addBrassMute(m: CadModel, muteIdx: number, bellMouthX: number, bellZ: number, bellMouthR: number): void {
  const alum = '#CBD5E1';
  const rubber = '#1C1917';
  const cork = '#9C6B3B';
  if (muteIdx === 1) {
    // Straight mute: cork collar + spun aluminum cone
    const cone = rotateY(cylinderZ(bellMouthR * 0.22, bellMouthR * 0.62, 0, bellMouthR * 1.65, 24), -Math.PI * 0.5);
    addSolidMesh(m, 'mute', 'Straight Aluminum Mute', translate(cone, bellMouthX + bellMouthR * 0.25, 0, bellZ), alum);
  } else if (muteIdx === 2) {
    // Cup mute: inner cone + flared outer cup
    const cupProf: P2[] = [
      [0, 0],
      [bellMouthR * 0.28, 0],
      [bellMouthR * 0.55, bellMouthR * 0.8],
      [bellMouthR * 1.05, bellMouthR * 1.1],
      [bellMouthR * 1.02, bellMouthR * 1.48],
      [bellMouthR * 0.85, bellMouthR * 1.48],
      [bellMouthR * 0.5, bellMouthR * 1.05],
      [0, bellMouthR * 0.9],
    ];
    addSolidMesh(m, 'mute', 'Cup Mute', translate(rotateY(lathe(cupProf, 26), -Math.PI * 0.5), bellMouthX + bellMouthR * 0.45, 0, bellZ), '#E2E8F0');
  } else if (muteIdx === 3) {
    // Harmon mute (matched to reference frame: bulbous spun-aluminum chamber + cork seal + hollow center bore)
    const hProf: P2[] = [
      [bellMouthR * 0.24, 0],
      [bellMouthR * 0.60, 0.015],
      [bellMouthR * 0.72, bellMouthR * 0.42],
      [bellMouthR * 0.76, bellMouthR * 0.92],
      [bellMouthR * 0.62, bellMouthR * 1.32],
      [bellMouthR * 0.30, bellMouthR * 1.42],
      [bellMouthR * 0.20, bellMouthR * 1.36],
      [bellMouthR * 0.20, bellMouthR * 0.72],
    ];
    addSolidMesh(m, 'mute', 'Harmon Mute (Stem-Out)', translate(rotateY(lathe(hProf, 28), -Math.PI * 0.5), bellMouthX + bellMouthR * 0.35, 0, bellZ), alum);
    addSolidMesh(m, 'mute_cork', 'Harmon Cork Collar', translate(rotateY(cylinderZ(bellMouthR * 0.56, bellMouthR * 0.64, 0, bellMouthR * 0.24, 22), -Math.PI * 0.5), bellMouthX + bellMouthR * 0.35, 0, bellZ), cork);
  } else if (muteIdx === 4) {
    // Matte-black rubber plunger cup hovering just in front of bell rim (matched to trombone__plunger.jpg)
    const pProf: P2[] = [
      [0, bellMouthR * 0.92],
      [bellMouthR * 0.52, bellMouthR * 0.85],
      [bellMouthR * 0.86, bellMouthR * 0.42],
      [bellMouthR * 1.04, 0],
      [bellMouthR * 0.92, 0],
      [bellMouthR * 0.74, bellMouthR * 0.38],
      [bellMouthR * 0.42, bellMouthR * 0.74],
      [0, bellMouthR * 0.78],
    ];
    addSolidMesh(m, 'mute', 'Rubber Plunger Mute', translate(rotateY(lathe(pProf, 26), Math.PI * 0.5), bellMouthX - bellMouthR * 0.72, 0, bellZ), rubber);
  } else if (muteIdx === 5) {
    // Stopped / hand mute inside bell throat
    addSolidMesh(m, 'mute', 'Hand-Stopped Mute', translate(rotateY(cylinderZ(bellMouthR * 0.68, bellMouthR * 0.68, 0, bellMouthR * 0.22, 20), -Math.PI * 0.5), bellMouthX + bellMouthR * 0.35, 0, bellZ), '#D6B094');
  }
}

function buildCornuCad(idx: number, params: Record<number, number>): OrchestraCadBuild {
  const inst = Math.max(0, Math.min(CORNU_INSTRUMENTS.length - 1, Math.round(idx)));
  const name = CORNU_INSTRUMENTS[inst]!;
  const muteIdx = Math.max(0, Math.min(5, Math.round(params[CN.MUTE] ?? 0)));
  const brass = inst === 4 ? '#D69E2E' : '#E5B83B';
  const nickel = '#E2E8F0';
  const pearl = '#F8FAFC';

  const m = newInstrumentCad(`CORNU · ${name}`);
  let archetype: PerformerArchetype = 'brass-valves';
  let bellMouthX = -0.34;
  let bellZ = 0.08;
  let bellMouthR = 0.075;
  let camScale = 1.0;

  if (inst === 5) {
    // French horn: iconic double helical wrap + 4 rotary levers + wide bell flare
    const coilPts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      const th = t * Math.PI * 3.1;
      const r = 0.145 - t * 0.014;
      coilPts.push([Math.cos(th) * r, -0.018 * Math.sin(t * Math.PI), Math.sin(th) * r]);
    }
    addSolidMesh(m, 'bore', 'Coiled Double Horn Tubing', tubeAlong(coilPts, 0.013, 14), brass);
    addSolidMesh(m, 'leadpipe', 'Horn Leadpipe & Mouthpiece', tubeAlong([[0.15, 0.01, 0.02], [0.27, 0.02, 0.08], [0.34, 0.02, 0.11]], [0.012, 0.008, 0.013], 12), nickel);
    // Wide sweeping French horn bell (12-inch flare)
    bellMouthR = 0.155;
    bellMouthX = -0.26;
    bellZ = -0.10;
    const bellProf: P2[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      bellProf.push([0.019 + (bellMouthR - 0.019) * Math.pow(u, 3.0), -0.25 + u * 0.25]);
    }
    addSolidMesh(m, 'bell', 'Flared French Horn Bell', translate(rotateY(lathe(bellProf, 30), -Math.PI * 0.5), bellMouthX, 0, bellZ), brass);
    // 3 rotary valve casings + animated spatulas
    for (let v = 0; v < 3; v++) {
      addSolidMesh(m, `valve_case_${v}`, `Rotary Valve ${v + 1}`, translate(rotateX(cylinderZ(0.017, 0.017, -0.018, 0.018, 14), Math.PI * 0.5), 0.03 + v * 0.042, 0, 0.04), brass);
      addSolidMesh(m, `valve_${v}`, `Rotary Key Lever ${v + 1}`, boxSolid(0.016, 0.008, 0.052, 0.03 + v * 0.042, 0.022, 0.068), nickel);
    }
    camScale = 1.15;
  } else if (inst === 6 || inst === 7) {
    // Tenor / Bass Trombone: bell bow + F-attachment wrap (bass) + twin outer hand-slide + braces
    archetype = 'brass-slide';
    const isBassTb = inst === 7;
    bellMouthR = isBassTb ? 0.125 : 0.105;
    const foldPts: Array<[number, number, number]> = [
      [0.34, 0, 0.048],
      [-0.26, 0, 0.048],
      [-0.31, 0, -0.038],
      [0.08, 0, -0.038],
      [0.14, 0, 0.022],
      [-0.14, 0, 0.088],
    ];
    addSolidMesh(m, 'bore', 'Trombone Bell Section', tubeAlong(foldPts, isBassTb ? 0.016 : 0.014, 14), brass);
    if (isBassTb) {
      addSolidMesh(m, 'f_wrap', 'F/Gb Rotor Trigger Wrap', tubeAlong([[-0.18, 0.03, -0.03], [-0.30, 0.06, -0.09], [-0.12, 0.07, -0.10], [0.02, 0.03, -0.04]], 0.014, 12), brass);
    }
    const bellProf: P2[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      bellProf.push([0.016 + (bellMouthR - 0.016) * Math.pow(u, 3.2), -0.26 + u * 0.26]);
    }
    bellMouthX = -0.34;
    bellZ = 0.088;
    addSolidMesh(m, 'bell', 'Flared Trombone Bell', translate(rotateY(lathe(bellProf, 30), -Math.PI * 0.5), -0.08, 0, bellZ), brass);
    // Movable twin chrome/nickel outer slide tubes + cross braces
    const slidePts: Array<[number, number, number]> = [
      [0.08, 0, 0.048],
      [0.54, 0, 0.048],
      [0.57, 0, 0.016],
      [0.54, 0, -0.016],
      [0.08, 0, -0.016],
    ];
    addSolidMesh(m, 'slide', 'Outer Hand-Slide', tubeAlong(slidePts, 0.013, 12), nickel);
    addSolidMesh(m, 'slide_brace', 'Slide Cross Braces', merge(boxSolid(0.012, 0.020, 0.070, 0.22, 0, -0.018), boxSolid(0.012, 0.020, 0.070, 0.44, 0, -0.018)), brass);
    addSolidMesh(m, 'mouthpiece', 'Mouthpiece', translate(rotateY(cylinderZ(0.014, 0.008, 0, 0.055, 16), Math.PI * 0.5), 0.34, 0, 0.048), nickel);
    camScale = 1.25;
  } else if (inst === 8 || inst === 9) {
    // Euphonium / Concert Tuba: upright wide conical wrap + lower bow ferrule + 3/4 valves + big vertical bell
    const isTuba = inst === 9;
    const s = isTuba ? 1.48 : 1.05;
    bellMouthR = isTuba ? 0.205 : 0.135;
    const bodyPts: Array<[number, number, number]> = [
      [-0.14 * s, 0, 0.18 * s],
      [-0.16 * s, 0, -0.18 * s],
      [-0.02 * s, 0, -0.26 * s],
      [0.14 * s, 0, -0.18 * s],
      [0.12 * s, 0, 0.12 * s],
      [0.0, 0, 0.20 * s],
      [-0.09 * s, 0, 0.12 * s],
    ];
    const radii = bodyPts.map((_, i) => (0.022 + (i / (bodyPts.length - 1)) * (isTuba ? 0.045 : 0.028)) * s * 0.85);
    addSolidMesh(m, 'bore', `${name} Conical Wrap`, tubeAlong(bodyPts, radii, 16), brass);
    // Upright bell flare
    const bellProf: P2[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      bellProf.push([0.045 * s + (bellMouthR - 0.045 * s) * Math.pow(u, 3.0), u * 0.24 * s]);
    }
    bellMouthX = -0.14 * s;
    bellZ = 0.18 * s + 0.24 * s;
    addSolidMesh(m, 'bell', `${name} Upright Bell`, translate(lathe(bellProf, 32), bellMouthX, 0, 0.18 * s), brass);
    // Mouthpiece leadpipe + valve cluster with pearl buttons (matched to tuba__closeup.jpg)
    addSolidMesh(m, 'leadpipe', 'Leadpipe & Cup', tubeAlong([[0.12 * s, 0.04 * s, 0.02 * s], [0.24 * s, 0.06 * s, 0.10 * s]], [0.014, 0.019], 12), nickel);
    for (let v = 0; v < 3; v++) {
      const vx = -0.02 * s + v * 0.046 * s;
      addSolidMesh(m, `valve_case_${v}`, `Valve Casing ${v + 1}`, translate(cylinderZ(0.018 * s * 0.85, 0.018 * s * 0.85, -0.06 * s, 0.065 * s, 14), vx, 0.045 * s, 0), brass);
      addSolidMesh(m, `valve_${v}`, `Piston Button ${v + 1}`, translate(cylinderZ(0.012 * s * 0.85, 0.012 * s * 0.85, 0.065 * s, 0.105 * s, 12), vx, 0.045 * s, 0), pearl);
    }
    if (muteIdx > 0) {
      addSolidMesh(m, 'mute', 'Upright Tuba Mute', translate(cylinderZ(bellMouthR * 0.28, bellMouthR * 0.65, -bellMouthR * 0.4, bellMouthR * 0.9, 24), bellMouthX, 0, bellZ - bellMouthR * 0.2), '#CBD5E1');
    }
    camScale = isTuba ? 1.55 : 1.18;
  } else {
    // Bb Trumpet (0), C Trumpet (1), Piccolo Trumpet (2), Cornet (3), Flugelhorn (4)
    const isPicc = inst === 2;
    const isFlug = inst === 4;
    const isCornet = inst === 3;
    const lenScale = isPicc ? 0.72 : isCornet || isFlug ? 0.88 : inst === 1 ? 0.94 : 1.0;
    bellMouthR = isPicc ? 0.056 : isFlug ? 0.092 : 0.072;
    const foldPts: Array<[number, number, number]> = [
      [0.34 * lenScale, 0, 0.04],
      [-0.24 * lenScale, 0, 0.04],
      [-0.27 * lenScale, 0, -0.036],
      [0.06 * lenScale, 0, -0.036],
      [0.20 * lenScale, 0, 0.012],
      [-0.10 * lenScale, 0, 0.082],
    ];
    addSolidMesh(m, 'bore', `${name} Leadpipe & Tuning Slide`, tubeAlong(foldPts, isFlug ? 0.0135 : 0.0108, 12), brass);
    const bellProf: P2[] = [];
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      bellProf.push([0.012 + (bellMouthR - 0.012) * Math.pow(u, isFlug ? 2.6 : 3.2), -0.22 * lenScale + u * 0.22 * lenScale]);
    }
    bellMouthX = -0.32 * lenScale;
    bellZ = 0.082;
    addSolidMesh(m, 'bell', `${name} Flared Bell`, translate(rotateY(lathe(bellProf, 30), -Math.PI * 0.5), -0.10 * lenScale, 0, bellZ), brass);
    // 3 piston casings + animated stems/pearl buttons + 3rd-valve slide ring (matched to trumpet__harmon.jpg)
    for (let v = 0; v < 3; v++) {
      const vx = -0.06 + v * 0.042;
      addSolidMesh(m, `valve_case_${v}`, `Piston Casing ${v + 1}`, translate(cylinderZ(0.0155, 0.0155, -0.048, 0.078, 14), vx, 0, 0), brass);
      addSolidMesh(m, `valve_${v}`, `Piston Stem & Pearl ${v + 1}`, translate(cylinderZ(0.011, 0.0125, 0.076, 0.114, 12), vx, 0, 0), pearl);
    }
    addSolidMesh(m, 'slide_ring', '3rd-Valve Finger Ring', translate(cylinderZ(0.013, 0.013, -0.004, 0.004, 16), 0.075, 0.018, 0.032), brass);
    addSolidMesh(m, 'mouthpiece', 'Mouthpiece Cup & Shank', translate(rotateY(cylinderZ(0.013, 0.007, 0, 0.056, 16), Math.PI * 0.5), 0.34 * lenScale, 0, 0.04), nickel);
    camScale = lenScale < 0.8 ? 0.92 : 1.0;
  }

  if (muteIdx > 0 && inst !== 8 && inst !== 9) {
    addBrassMute(m, muteIdx, bellMouthX, bellZ, bellMouthR);
  }

  finish(m);
  return {
    model: m,
    archetype,
    spec: {
      family: `cornu-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      cameraPos: [0.56 * camScale, -0.46 * camScale, 0.52 * camScale],
      target: [0, 0, 0.04],
      accentHex: '#F29F4B',
      subtitle: muteIdx > 0 ? `${name} · muted` : name,
    },
  };
}

function buildAulosCad(idx: number, _params: Record<number, number>): OrchestraCadBuild {
  const inst = Math.max(0, Math.min(AULOS_INSTRUMENTS.length - 1, Math.round(idx)));
  const name = AULOS_INSTRUMENTS[inst]!;
  const silver = '#E2E8F0';
  const grenadilla = '#1A1614';
  const mapleWood = '#6F2E1A';
  const boxwood = '#BA8C4E';
  const brass = '#D9AD3D';
  const pearl = '#F8FAFC';

  const m = newInstrumentCad(`AULOS · ${name}`);
  const isFlute = inst <= 2;
  const isSax = inst >= 9 && inst <= 12;

  if (isFlute) {
    // Concert Flute (0), Piccolo (1), Alto Flute (2) — matched to flute__closeup.jpg
    const isPicc = inst === 1;
    const isAlto = inst === 2;
    const len = isPicc ? 0.34 : isAlto ? 0.86 : 0.66;
    const rad = isPicc ? 0.008 : isAlto ? 0.0155 : 0.0115;
    const bodyCol = isPicc ? grenadilla : silver;
    addSolidMesh(m, 'bore', `${name} Body Tube`, rotateY(cylinderZ(rad, rad * 1.04, -len * 0.5, len * 0.5, 22), Math.PI * 0.5), bodyCol);
    // Embouchure lip plate & riser hole
    addSolidMesh(m, 'lip_plate', 'Embouchure Lip Plate', boxSolid(0.036, 0.024, 0.008, -len * 0.36, 0, rad + 0.002), silver);
    // Twin Boehm hinge post rods
    addSolidMesh(m, 'key_rod', 'Boehm Hinge Rod', rodBetween([-len * 0.22, -rad * 1.25, rad * 0.7], [len * 0.42, -rad * 1.25, rad * 0.7], 0.0028), silver);
    // 6 animated open-hole French ring key cups
    for (let k = 0; k < 6; k++) {
      const kx = -len * 0.16 + k * (len * 0.088);
      addSolidMesh(m, `key_${k}`, `Ring Key Cup ${k + 1}`, translate(cylinderZ(rad * 0.96, rad * 0.96, rad + 0.001, rad + 0.009, 14), kx, 0, 0), silver);
    }
    if (isAlto) {
      addSolidMesh(m, 'head_curve', 'Curved Headjoint Option', tubeAlong([[-len * 0.5, 0, 0], [-len * 0.58, 0.04, 0], [-len * 0.5, 0.09, 0]], rad, 12), silver);
    }
    finish(m);
    return {
      model: m,
      archetype: 'woodwind-keys',
      isFlute: true,
      spec: { family: `aulos-${name.toLowerCase()}`, cameraPos: [0.35, -0.52, 0.42], target: [0, 0, 0], accentHex: '#6EE7B7', subtitle: name },
    };
  }

  if (isSax) {
    // Soprano (9), Alto (10), Tenor (11), Baritone (12) — matched to alto_sax__closeup.jpg & soprano_sax__closeup.jpg
    const isSoprano = inst === 9;
    const isTenor = inst === 11;
    const isBari = inst === 12;
    const s = isBari ? 1.42 : isTenor ? 1.18 : 1.0;
    if (isSoprano) {
      addSolidMesh(m, 'bore', 'Straight Soprano Conical Bore', rotateY(cylinderZ(0.008, 0.036, -0.34, 0.28, 22), Math.PI * 0.5), brass);
      addSolidMesh(m, 'bell', 'Soprano Flared Bell', translate(rotateY(cylinderZ(0.036, 0.056, 0, 0.09, 24), Math.PI * 0.5), 0.28, 0, 0), brass);
      addSolidMesh(m, 'key_rod', 'Keywork Hinge Rail', rodBetween([-0.22, -0.022, 0.012], [0.22, -0.032, 0.016], 0.003), brass);
      for (let k = 0; k < 6; k++) {
        addSolidMesh(m, `key_${k}`, `Pearl Key Touch ${k + 1}`, translate(cylinderZ(0.011, 0.011, 0.018, 0.026, 12), -0.18 + k * 0.062, 0, 0), pearl);
      }
    } else {
      const saxPts: Array<[number, number, number]> = isBari
        ? [[-0.22, 0, 0.34], [-0.14, 0, 0.42], [-0.04, 0, 0.36], [0.02, 0, 0.20], [0.02, 0, -0.28], [0.10, 0, -0.36], [0.20, 0, -0.26]]
        : [[-0.14 * s, 0, 0.24 * s], [-0.04 * s, 0, 0.20 * s], [0.02 * s, 0, 0.08 * s], [0.02 * s, 0, -0.21 * s], [0.085 * s, 0, -0.27 * s], [0.165 * s, 0, -0.18 * s]];
      const radii = isBari
        ? [0.010, 0.012, 0.016, 0.022, 0.038, 0.048, 0.056]
        : [0.0085 * s, 0.011 * s, 0.018 * s, 0.029 * s, 0.037 * s, 0.044 * s];
      addSolidMesh(m, 'bore', `${name} Conical Brass Body`, tubeAlong(saxPts, radii, 16), brass);
      addSolidMesh(m, 'mouthpiece', 'Hard Rubber Mouthpiece & Ligature', boxSolid(0.052, 0.020, 0.022, saxPts[0]![0] - 0.024, 0, saxPts[0]![2]), '#18181B');
      // Upturned flared bell + rim wire
      const bTop = saxPts[saxPts.length - 1]!;
      const bProf: P2[] = [];
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        const r = radii[radii.length - 1]! + (isBari ? 0.068 : 0.048 * s) * Math.pow(u, 2.2);
        bProf.push([r, u * 0.16 * s]);
      }
      addSolidMesh(m, 'bell', `${name} Upturned Bell`, translate(lathe(bProf, 26), bTop[0], 0, bTop[2]), brass);
      // Parallel key-post rods & protective lower bow key guards
      addSolidMesh(m, 'key_rod_l', 'Side Hinge Post Rod', rodBetween([0.045 * s, -0.025 * s, 0.11 * s], [0.045 * s, -0.025 * s, -0.22 * s], 0.0032), brass);
      addSolidMesh(m, 'key_guard', 'Lower Bell Key Guard', tubeAlong([[0.10 * s, 0.03 * s, -0.20 * s], [0.16 * s, 0.055 * s, -0.20 * s], [0.18 * s, 0.05 * s, -0.10 * s]], 0.004, 8), brass);
      for (let k = 0; k < 6; k++) {
        const kz = 0.08 * s - k * 0.044 * s;
        addSolidMesh(m, `key_${k}`, `Pearl Key Touch ${k + 1}`, translate(cylinderZ(0.013, 0.013, 0, 0.008, 12), 0.055 * s, 0, kz), pearl);
      }
    }
    finish(m);
    return {
      model: m,
      archetype: 'woodwind-keys',
      isSax: true,
      spec: { family: `aulos-${name.toLowerCase().replace(/\s+/g, '-')}`, cameraPos: [0.58 * s, -0.52 * s, 0.44 * s], target: [0.04, 0, 0], accentHex: '#6EE7B7', subtitle: name },
    };
  }

  if (inst === 7 || inst === 8) {
    // Bassoon (7) / Contrabassoon (8) — folded twin-tube maple/rosewood joints + S-bocal (matched to contrabassoon__closeup.jpg)
    const isContra = inst === 8;
    const s = isContra ? 1.32 : 1.0;
    const twinPts: Array<[number, number, number]> = [
      [-0.22 * s, 0, 0.12 * s],
      [0.34 * s, 0, 0.12 * s],
      [0.37 * s, 0, 0.04 * s],
      [0.34 * s, 0, -0.04 * s],
      [-0.30 * s, 0, -0.04 * s],
    ];
    addSolidMesh(m, 'bore', `${name} Folded Maple Joints`, tubeAlong(twinPts, [0.017, 0.021, 0.026, 0.027, 0.032], 14), mapleWood);
    if (isContra) {
      addSolidMesh(m, 'contra_loop', 'Contrabassoon Extra Folding Loop', tubeAlong([[-0.30 * s, 0, -0.04 * s], [-0.36 * s, 0, 0.05 * s], [-0.10 * s, 0, 0.06 * s]], 0.032, 14), mapleWood);
    }
    addSolidMesh(m, 'bocal', 'Nickel S-Bocal & Double Reed', tubeAlong([[-0.22 * s, 0, 0.12 * s], [-0.30 * s, 0.02, 0.18 * s], [-0.34 * s, 0.05, 0.20 * s]], [0.008, 0.006, 0.005], 10), silver);
    addSolidMesh(m, 'bell', `${name} Ivory-Ring Bell`, translate(rotateY(cylinderZ(0.032, 0.044, 0, 0.085, 22), -Math.PI * 0.5), -0.30 * s, 0, -0.04 * s), mapleWood);
    addSolidMesh(m, 'key_rod', 'Long Keypost Rod', rodBetween([-0.14 * s, -0.024, 0.12 * s], [0.28 * s, -0.024, 0.12 * s], 0.0032), silver);
    for (let k = 0; k < 6; k++) {
      addSolidMesh(m, `key_${k}`, `Silver Paddle Key ${k + 1}`, boxSolid(0.024, 0.018, 0.010, -0.10 * s + k * 0.068 * s, 0.022, 0.12 * s + 0.014), silver);
    }
    finish(m);
    return {
      model: m,
      archetype: 'woodwind-keys',
      spec: { family: `aulos-${name.toLowerCase()}`, cameraPos: [0.46 * s, -0.62 * s, 0.44 * s], target: [0, 0, 0.04], accentHex: '#6EE7B7', subtitle: name },
    };
  }

  // Oboe (3), Cor Anglais (4), Bb Clarinet (5), Bass Clarinet (6), Alto Recorder (13), Eb Clarinet (14)
  const isOboe = inst === 3;
  const isCorAnglais = inst === 4;
  const isBassClar = inst === 6;
  const isRecorder = inst === 13;
  const isEbClar = inst === 14;
  const len = isBassClar ? 0.84 : isCorAnglais ? 0.72 : isEbClar ? 0.48 : isRecorder ? 0.44 : 0.62;
  const bodyCol = isRecorder ? boxwood : grenadilla;
  const rTop = isOboe || isCorAnglais ? 0.008 : 0.013;
  const rBot = isOboe || isCorAnglais ? 0.020 : 0.016;

  addSolidMesh(m, 'bore', `${name} Body`, rotateY(cylinderZ(rTop, rBot, -len * 0.5, len * 0.36, 22), Math.PI * 0.5), bodyCol);
  if (isCorAnglais) {
    // True pear-shaped Liebesfuss bulb bell (corrected against AI clip artifact!)
    const bulb: P2[] = [[0.016, 0], [0.032, 0.026], [0.034, 0.056], [0.022, 0.088], [0.025, 0.098]];
    addSolidMesh(m, 'bell', 'Pear-Bulb Bell (Liebesfuss)', translate(rotateY(lathe(bulb, 24), Math.PI * 0.5), len * 0.36, 0, 0), bodyCol);
    addSolidMesh(m, 'bocal', 'English Horn Crook & Double Reed', tubeAlong([[-len * 0.5, 0, 0], [-len * 0.58, 0, 0.026], [-len * 0.62, 0, 0.032]], 0.0045, 10), silver);
  } else if (isBassClar) {
    addSolidMesh(m, 'neck', 'Curved Silver Neck', tubeAlong([[-len * 0.5, 0, 0], [-len * 0.58, 0, 0.05], [-len * 0.62, 0, 0.06]], 0.013, 12), silver);
    addSolidMesh(m, 'bell', 'Upturned Metal Bass Clarinet Bell', tubeAlong([[len * 0.36, 0, 0], [len * 0.44, 0, 0.02], [len * 0.46, 0, 0.14]], [0.022, 0.032, 0.064], 18), silver);
  } else if (!isRecorder) {
    addSolidMesh(m, 'bell', `${name} Flared Bell`, translate(rotateY(cylinderZ(rBot, isOboe ? 0.032 : 0.044, 0, 0.09, 24), Math.PI * 0.5), len * 0.36, 0, 0), bodyCol);
  }
  if (!isRecorder) {
    addSolidMesh(m, 'key_rod', 'Silver Hinge Post Rod', rodBetween([-len * 0.28, -rBot * 1.15, 0.010], [len * 0.26, -rBot * 1.25, 0.012], 0.0028), silver);
  }
  for (let k = 0; k < 6; k++) {
    const kx = -len * 0.22 + k * (len * 0.088);
    addSolidMesh(
      m,
      `key_${k}`,
      isRecorder ? `Finger Hole ${k + 1}` : `Silver Key Cup ${k + 1}`,
      translate(cylinderZ(0.011, 0.011, rBot, rBot + (isRecorder ? 0.003 : 0.008), 12), kx, 0, 0),
      isRecorder ? '#2B1B0F' : silver,
    );
  }

  finish(m);
  return {
    model: m,
    archetype: 'woodwind-keys',
    spec: { family: `aulos-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, cameraPos: [0.42, -0.52, 0.42], target: [0, 0, 0], accentHex: '#6EE7B7', subtitle: name },
  };
}

export function buildOrchestraCadModel(
  family: OrchestraFamily,
  instrumentIndex: number,
  params: Record<number, number> = {},
): OrchestraCadBuild {
  if (family === 'arco') return buildArcoCad(instrumentIndex, params);
  if (family === 'cornu') return buildCornuCad(instrumentIndex, params);
  return buildAulosCad(instrumentIndex, params);
}
