// 3D Tournament Air Hockey Table inside the Blue Lantern Lounge:
// Perforated glossy acrylic ice surface, brushed aluminum rebound rails, walnut & brass cabinet,
// reactive LED edge strips, arched steel gantry scoreboard, sculpted mallets, velocity trail & sparks.

import * as THREE from 'three';
import { AIR_HOCKEY_SPEC, type AirHockeyState } from '../../../playkit/physics/airHockey';
import type { ParlorMaterials } from '../../../playkit/tabletop/parlorKit';

export interface MalletTheme {
  id: string;
  bodyColor: number;
  ringColor: number;
  knobColor: number;
}

export interface RinkTheme {
  id: string;
  iceTop: string;
  iceEdge: string;
  centerLine: string;
  zoneLine: string;
  jetColor: string;
  puckColor: number;
  puckRimColor: number;
  ledIdleHex: number;
  trailHex: number;
}

export const MALLET_THEMES: Record<string, MalletTheme> = {
  'mallet-cobalt': {
    id: 'mallet-cobalt',
    bodyColor: 0x1c58b8,
    ringColor: 0xf2c94c,
    knobColor: 0x123b82,
  },
  'mallet-gold': {
    id: 'mallet-gold',
    bodyColor: 0xd49c3a,
    ringColor: 0xfff0c4,
    knobColor: 0x8f6218,
  },
  'mallet-obsidian': {
    id: 'mallet-obsidian',
    bodyColor: 0x1e222a,
    ringColor: 0xe63946,
    knobColor: 0x12151a,
  },
};

export const RINK_THEMES: Record<string, RinkTheme> = {
  'rink-classic': {
    id: 'rink-classic',
    iceTop: '#f3f7fc',
    iceEdge: '#dfe9f4',
    centerLine: '#d62839',
    zoneLine: '#1d6fd6',
    jetColor: 'rgba(95, 118, 145, 0.25)',
    puckColor: 0xe82538,
    puckRimColor: 0xff7082,
    ledIdleHex: 0x38d6ff,
    trailHex: 0xff5a6e,
  },
  'rink-midnight': {
    id: 'rink-midnight',
    iceTop: '#dce7f5',
    iceEdge: '#b8cbe4',
    centerLine: '#ff3864',
    zoneLine: '#38b6ff',
    jetColor: 'rgba(42, 66, 108, 0.28)',
    puckColor: 0xf5b82e,
    puckRimColor: 0xffe699,
    ledIdleHex: 0x7b61ff,
    trailHex: 0xffd24c,
  },
  'rink-emerald': {
    id: 'rink-emerald',
    iceTop: '#eaf7f1',
    iceEdge: '#cde8dc',
    centerLine: '#c92a38',
    zoneLine: '#0e7a48',
    jetColor: 'rgba(38, 92, 68, 0.25)',
    puckColor: 0xf2c94c,
    puckRimColor: 0xfff2ba,
    ledIdleHex: 0x32e098,
    trailHex: 0x62f2b4,
  },
};

export interface AirHockeyTableRig {
  group: THREE.Group;
  gantryGroup: THREE.Group;
  icePlaneMesh: THREE.Mesh;
  applyTheme: (malletId: string, rinkId: string) => void;
  flashLed: (mode: 'hit' | 'bank' | 'goal', duration?: number) => void;
  spawnSparks: (x: number, z: number, intensity: number, gold?: boolean) => void;
  updateScoreboard: (
    leftScore: number,
    rightScore: number,
    statusText: string,
    leftName?: string,
    rightName?: string,
  ) => void;
  syncVisuals: (state: AirHockeyState, dt: number, nowMs: number) => void;
  setGantryVisible: (visible: boolean) => void;
  dispose: () => void;
}

/** Paint a crisp 1024x2048 perforated acrylic tournament air hockey playing surface. */
function paintRinkCanvas(canvas: HTMLCanvasElement, theme: RinkTheme): void {
  const W = canvas.width;
  const H = canvas.height;
  const g = canvas.getContext('2d')!;

  // Smooth frosted acrylic radial sheen
  const bg = g.createRadialGradient(W * 0.5, H * 0.5, 40, W * 0.5, H * 0.5, H * 0.58);
  bg.addColorStop(0, theme.iceTop);
  bg.addColorStop(1, theme.iceEdge);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Subtle corner shadow vignette near rails
  g.strokeStyle = 'rgba(20, 32, 52, 0.14)';
  g.lineWidth = 28;
  g.strokeRect(14, 14, W - 28, H - 28);

  // Subtle Blue Lantern center-ice watermark emblem
  g.save();
  g.translate(W * 0.5, H * 0.5);
  g.strokeStyle = 'rgba(29, 111, 214, 0.16)';
  g.lineWidth = 10;
  g.beginPath();
  g.arc(0, 0, 178, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = 'rgba(29, 111, 214, 0.08)';
  g.beginPath();
  g.arc(0, 0, 152, 0, Math.PI * 2);
  g.fill();
  g.font = '800 44px "Outfit", system-ui, sans-serif';
  g.fillStyle = 'rgba(22, 60, 120, 0.18)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('BLUE LANTERN', 0, -24);
  g.font = '700 28px "Outfit", system-ui, sans-serif';
  g.fillText('TOURNAMENT', 0, 26);
  g.restore();

  // Blue attack zone lines (z = +/- 0.42 m -> y = 0.5 +/- 0.42/2.14)
  const zOffsetPx = (0.42 / AIR_HOCKEY_SPEC.length) * H;
  g.fillStyle = theme.zoneLine;
  g.fillRect(0, H * 0.5 - zOffsetPx - 10, W, 20);
  g.fillRect(0, H * 0.5 + zOffsetPx - 10, W, 20);

  // Red center line
  g.fillStyle = theme.centerLine;
  g.fillRect(0, H * 0.5 - 9, W, 18);

  // Center face-off ring & dot
  g.strokeStyle = theme.centerLine;
  g.lineWidth = 10;
  g.beginPath();
  g.arc(W * 0.5, H * 0.5, 132, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = theme.centerLine;
  g.beginPath();
  g.arc(W * 0.5, H * 0.5, 22, 0, Math.PI * 2);
  g.fill();

  // Four corner face-off circles & dots
  const spotX = [W * 0.25, W * 0.75];
  const spotY = [H * 0.22, H * 0.78];
  for (const sx of spotX) {
    for (const sy of spotY) {
      g.strokeStyle = theme.centerLine;
      g.lineWidth = 7;
      g.beginPath();
      g.arc(sx, sy, 88, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = theme.centerLine;
      g.beginPath();
      g.arc(sx, sy, 14, 0, Math.PI * 2);
      g.fill();
    }
  }

  // Goal creases at both ends (radius ~0.22 m)
  const creaseR = (0.215 / AIR_HOCKEY_SPEC.width) * W;
  const drawCrease = (cy: number, startA: number, endA: number) => {
    g.save();
    g.beginPath();
    g.arc(W * 0.5, cy, creaseR, startA, endA);
    g.closePath();
    g.fillStyle = 'rgba(29, 111, 214, 0.12)';
    g.fill();
    g.strokeStyle = theme.centerLine;
    g.lineWidth = 10;
    g.stroke();
    g.restore();
  };
  drawCrease(0, 0, Math.PI);
  drawCrease(H, Math.PI, Math.PI * 2);

  // Fine tournament grid of air-jet micro-perforations across the playing surface!
  g.fillStyle = theme.jetColor;
  const step = 32;
  for (let y = 16; y < H; y += step) {
    for (let x = 16; x < W; x += step) {
      g.beginPath();
      g.arc(x, y, 2.2, 0, Math.PI * 2);
      g.fill();
    }
  }
}

/** Paint the arched overhead gantry LED digital scoreboard texture (512x192). */
function paintGantryScoreboard(
  canvas: HTMLCanvasElement,
  leftScore: number,
  rightScore: number,
  statusText: string,
  leftName = 'YOU',
  rightName = 'HOUSE',
): void {
  const W = canvas.width;
  const H = canvas.height;
  const g = canvas.getContext('2d')!;

  g.fillStyle = '#090c14';
  g.fillRect(0, 0, W, H);

  // Subtle LED matrix grid lines
  g.strokeStyle = 'rgba(255,255,255,0.035)';
  g.lineWidth = 1;
  for (let y = 0; y < H; y += 6) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }

  // Cyan top/bottom glowing LED bezel lines
  g.fillStyle = '#38d6ff';
  g.fillRect(10, 8, W - 20, 3);
  g.fillRect(10, H - 11, W - 20, 3);

  // Header marquee
  g.font = '700 18px "Outfit", system-ui, sans-serif';
  g.fillStyle = '#8ccfff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(statusText.toUpperCase(), W / 2, 30);

  // Player labels
  g.font = '700 18px "Outfit", system-ui, sans-serif';
  g.fillStyle = '#dce8ff';
  g.fillText(leftName.slice(0, 8).toUpperCase(), 110, 58);
  g.fillText(rightName.slice(0, 8).toUpperCase(), W - 110, 58);

  // Recessed LED score boxes
  const drawDigitBox = (cx: number, val: number, glowCol: string) => {
    g.fillStyle = '#05070c';
    g.fillRect(cx - 72, 76, 144, 88);
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.lineWidth = 2;
    g.strokeRect(cx - 72, 76, 144, 88);

    // Ghost dim 88 segments
    g.font = '800 72px ui-monospace, "Cascadia Mono", Consolas, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,0.05)';
    g.fillText('88', cx, 124);

    // Lit neon digits
    g.save();
    g.shadowColor = glowCol;
    g.shadowBlur = 18;
    g.fillStyle = glowCol;
    g.fillText(String(val).padStart(2, '0'), cx, 124);
    g.restore();
  };

  drawDigitBox(110, leftScore, '#5ce1ff');
  drawDigitBox(W - 110, rightScore, '#ff5c77');

  // Center separator colon
  g.fillStyle = '#f2c94c';
  g.beginPath();
  g.arc(W / 2, 108, 5, 0, Math.PI * 2);
  g.arc(W / 2, 136, 5, 0, Math.PI * 2);
  g.fill();
}

/** Build a sculpted ergonomic tournament striker mallet using LatheGeometry. */
function buildMalletMesh(theme: MalletTheme): {
  group: THREE.Group;
  bodyMat: THREE.MeshPhysicalMaterial;
  ringMat: THREE.MeshStandardMaterial;
  knobMat: THREE.MeshPhysicalMaterial;
} {
  const R = AIR_HOCKEY_SPEC.malletRadius;
  const group = new THREE.Group();

  // Dark green/charcoal felt glide pad on bottom
  const feltMat = new THREE.MeshStandardMaterial({ color: 0x1b2420, roughness: 0.96 });
  const felt = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.95, R * 0.95, 0.003, 36), feltMat);
  felt.position.y = 0.0015;
  group.add(felt);

  // Outer flanged rim & recessed dish profile
  const bodyPts = [
    [0.012, 0.003],
    [R * 0.99, 0.003],
    [R, 0.009],
    [R * 0.97, 0.017],
    [R * 0.84, 0.019],
    [R * 0.74, 0.012],
    [0.018, 0.012],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: theme.bodyColor,
    roughness: 0.16,
    metalness: 0.12,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
  });
  const body = new THREE.Mesh(new THREE.LatheGeometry(bodyPts, 40), bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Metallic accent trim ring around dish lip
  const ringMat = new THREE.MeshStandardMaterial({
    color: theme.ringColor,
    metalness: 0.86,
    roughness: 0.22,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.89, 0.0028, 10, 40), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.0185;
  group.add(ring);

  // Ergonomic waisted center grip knob
  const knobPts = [
    [0.022, 0.011],
    [0.016, 0.026],
    [0.019, 0.044],
    [0.021, 0.053],
    [0.014, 0.060],
    [0.001, 0.062],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const knobMat = new THREE.MeshPhysicalMaterial({
    color: theme.knobColor,
    roughness: 0.18,
    metalness: 0.1,
    clearcoat: 0.78,
  });
  const knob = new THREE.Mesh(new THREE.LatheGeometry(knobPts, 28), knobMat);
  knob.castShadow = true;
  group.add(knob);

  return { group, bodyMat, ringMat, knobMat };
}

/** Build the complete 3D Air Hockey table, gantry scoreboard, LEDs, mallets, puck, trail & sparks. */
export function buildAirHockeyTable(
  materials: ParlorMaterials,
  floorY: number,
): AirHockeyTableRig {
  const S = AIR_HOCKEY_SPEC;
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  let activeRinkTheme = RINK_THEMES['rink-classic'];

  // ---- 1. Glossy Perforated Acrylic Playing Surface (y = 0) ----
  const rinkCanvas = document.createElement('canvas');
  rinkCanvas.width = 1024;
  rinkCanvas.height = 2048;
  paintRinkCanvas(rinkCanvas, activeRinkTheme);

  const rinkTex = new THREE.CanvasTexture(rinkCanvas);
  rinkTex.colorSpace = THREE.SRGBColorSpace;
  rinkTex.anisotropy = 8;
  disposables.push(rinkTex);

  const iceMat = new THREE.MeshPhysicalMaterial({
    map: rinkTex,
    roughness: 0.11,
    metalness: 0.04,
    clearcoat: 0.92,
    clearcoatRoughness: 0.08,
  });
  disposables.push(iceMat);

  const icePlaneMesh = new THREE.Mesh(new THREE.PlaneGeometry(S.width, S.length), iceMat);
  icePlaneMesh.rotation.x = -Math.PI / 2;
  icePlaneMesh.position.y = 0;
  icePlaneMesh.receiveShadow = true;
  group.add(icePlaneMesh);

  // ---- 2. Brushed Aluminum Rebound Rails + Walnut & Brass Outer Cabinet ----
  const alumMat = new THREE.MeshStandardMaterial({
    color: 0xd0d7e2,
    metalness: 0.88,
    roughness: 0.24,
  });
  const darkSlotMat = new THREE.MeshStandardMaterial({
    color: 0x090b10,
    roughness: 0.85,
  });
  const ledMat = new THREE.MeshBasicMaterial({
    color: activeRinkTheme.ledIdleHex,
  });
  disposables.push(alumMat, darkSlotMat, ledMat);

  const railH = 0.044;
  const alumThick = 0.024;
  const woodRailW = 0.095;
  const apronH = 0.21;
  const outerW = S.width + (alumThick + woodRailW) * 2;
  const outerL = S.length + (alumThick + woodRailW) * 2;

  // Under-table cabinet body box
  const cabinetBody = new THREE.Mesh(
    new THREE.BoxGeometry(outerW - 0.04, apronH, outerL - 0.04),
    materials.darkWood,
  );
  cabinetBody.position.y = -apronH / 2 - 0.005;
  cabinetBody.castShadow = true;
  cabinetBody.receiveShadow = true;
  group.add(cabinetBody);

  // Decorative brass horizontal band wrapping the walnut apron
  const brassBand = new THREE.Mesh(
    new THREE.BoxGeometry(outerW - 0.025, 0.016, outerL - 0.025),
    materials.brass,
  );
  brassBand.position.y = -0.11;
  group.add(brassBand);

  // Left & Right rails (brushed aluminum inner + LED edge strip + polished walnut outer)
  for (const sx of [-1, 1]) {
    const innerRail = new THREE.Mesh(
      new THREE.BoxGeometry(alumThick, railH, S.length + alumThick * 2),
      alumMat,
    );
    innerRail.position.set(sx * (S.halfWidth + alumThick / 2), railH / 2 - 0.004, 0);
    innerRail.castShadow = true;
    innerRail.receiveShadow = true;
    group.add(innerRail);

    // Reactive LED strip nestled along inner aluminum lip
    const ledStrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.004, 0.008, S.length - 0.02),
      ledMat,
    );
    ledStrip.position.set(sx * (S.halfWidth + 0.001), 0.016, 0);
    group.add(ledStrip);

    // Polished walnut outer bumper rail
    const outerRail = new THREE.Mesh(
      new THREE.BoxGeometry(woodRailW, railH + 0.012, outerL),
      materials.tableWood,
    );
    outerRail.position.set(
      sx * (S.halfWidth + alumThick + woodRailW / 2),
      (railH + 0.012) / 2 - 0.008,
      0,
    );
    outerRail.castShadow = true;
    outerRail.receiveShadow = true;
    group.add(outerRail);
  }

  // Top & Bottom end rails with recessed 0.26 m goal mouth openings & chrome posts!
  const sideSpan = S.halfWidth - S.goalHalfWidth;
  for (const sz of [-1, 1]) {
    // Left and right solid end-rail segments flanking the goal mouth
    for (const sx of [-1, 1]) {
      const segX = sx * (S.goalHalfWidth + sideSpan / 2);
      const endAlum = new THREE.Mesh(
        new THREE.BoxGeometry(sideSpan, railH, alumThick),
        alumMat,
      );
      endAlum.position.set(segX, railH / 2 - 0.004, sz * (S.halfLength + alumThick / 2));
      endAlum.castShadow = true;
      group.add(endAlum);

      const endLed = new THREE.Mesh(
        new THREE.BoxGeometry(sideSpan - 0.02, 0.008, 0.004),
        ledMat,
      );
      endLed.position.set(segX, 0.016, sz * (S.halfLength + 0.001));
      group.add(endLed);

      // Chrome goal-post corner guards
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(S.goalPostRadius, S.goalPostRadius, railH + 0.004, 14),
        alumMat,
      );
      post.position.set(sx * S.goalHalfWidth, railH / 2 - 0.003, sz * S.halfLength);
      group.add(post);
    }

    // Outer walnut end cap with recessed goal trough
    const outerEnd = new THREE.Mesh(
      new THREE.BoxGeometry(S.width + alumThick * 2, railH + 0.012, woodRailW),
      materials.tableWood,
    );
    outerEnd.position.set(
      0,
      (railH + 0.012) / 2 - 0.008,
      sz * (S.halfLength + alumThick + woodRailW / 2),
    );
    outerEnd.castShadow = true;
    group.add(outerEnd);

    // Recessed dark goal slot mouth + subtle glow bar inside slot
    const goalVoid = new THREE.Mesh(
      new THREE.BoxGeometry(S.goalWidth - 0.006, 0.036, 0.085),
      darkSlotMat,
    );
    goalVoid.position.set(0, 0.016, sz * (S.halfLength + 0.044));
    group.add(goalVoid);

    const goalOverhang = new THREE.Mesh(
      new THREE.BoxGeometry(S.goalWidth + 0.04, 0.014, 0.06),
      materials.brass,
    );
    goalOverhang.position.set(0, railH + 0.004, sz * (S.halfLength + 0.03));
    group.add(goalOverhang);

    // Corner brass caps
    for (const sx of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.018, 0.115), materials.brass);
      cap.position.set(
        sx * (outerW / 2 - 0.055),
        railH + 0.006,
        sz * (outerL / 2 - 0.055),
      );
      group.add(cap);
    }
  }

  // ---- 3. Sculpted Heavy Cabinet Legs & Brass Leveling Feet (resting on floorY = -0.82) ----
  const legTopY = -apronH;
  const legH = Math.max(0.2, legTopY - floorY);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * (outerW / 2 - 0.11);
      const lz = sz * (outerL / 2 - 0.14);
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.056, 0.042, legH - 0.03, 14),
        materials.darkWood,
      );
      leg.position.set(lx, floorY + 0.03 + (legH - 0.03) / 2, lz);
      leg.castShadow = true;
      leg.receiveShadow = true;
      group.add(leg);

      const foot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.046, 0.054, 0.032, 16),
        materials.brass,
      );
      foot.position.set(lx, floorY + 0.016, lz);
      group.add(foot);
    }
  }
  // Crossbar stretchers between legs
  for (const sz of [-1, 1]) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(outerW - 0.26, 0.045, 0.045),
      materials.darkWood,
    );
    bar.position.set(0, floorY + 0.22, sz * (outerL / 2 - 0.14));
    group.add(bar);
  }

  // ---- 4. Overhead Arched Brushed-Steel Gantry Scoreboard spanning center ice ----
  const gantryGroup = new THREE.Group();
  const gantrySpanX = S.halfWidth + alumThick + woodRailW * 0.52;
  const gantryTopY = 0.72;

  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.028, gantryTopY - 0.04, 16),
      alumMat,
    );
    post.position.set(sx * gantrySpanX, (gantryTopY - 0.04) / 2 + 0.02, 0);
    post.castShadow = true;
    gantryGroup.add(post);

    const mount = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.04, 0.09), materials.brass);
    mount.position.set(sx * gantrySpanX, 0.046, 0);
    gantryGroup.add(mount);

    // Curved elbow into top truss
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.025, 14, 12), alumMat);
    elbow.position.set(sx * gantrySpanX, gantryTopY - 0.01, 0);
    gantryGroup.add(elbow);
  }

  // Top arched brushed-steel bridge beam
  const topBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, gantrySpanX * 2, 16),
    alumMat,
  );
  topBeam.rotation.z = Math.PI / 2;
  topBeam.position.set(0, gantryTopY, 0);
  gantryGroup.add(topBeam);

  // Double-sided glowing LED Scoreboard housing suspended in center of gantry
  const scoreCanvas = document.createElement('canvas');
  scoreCanvas.width = 512;
  scoreCanvas.height = 192;
  paintGantryScoreboard(scoreCanvas, 0, 0, 'BLUE LANTERN ARENA');
  const scoreTex = new THREE.CanvasTexture(scoreCanvas);
  scoreTex.colorSpace = THREE.SRGBColorSpace;
  scoreTex.anisotropy = 4;
  disposables.push(scoreTex);

  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.21, 0.072), materials.lacquer);
  housing.position.set(0, gantryTopY - 0.01, 0);
  gantryGroup.add(housing);

  const housingTrim = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.228, 0.056), materials.brass);
  housingTrim.position.set(0, gantryTopY - 0.01, 0);
  gantryGroup.add(housingTrim);

  const ledScreenMat = new THREE.MeshBasicMaterial({ map: scoreTex });
  disposables.push(ledScreenMat);
  for (const sz of [1, -1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.19), ledScreenMat);
    face.position.set(0, gantryTopY - 0.01, sz * 0.038);
    if (sz === -1) face.rotation.y = Math.PI;
    gantryGroup.add(face);
  }

  // Under-gantry cool arena downlight strip illuminating center ice
  const gantryLightBar = new THREE.Mesh(
    new THREE.BoxGeometry(0.52, 0.008, 0.022),
    new THREE.MeshBasicMaterial({ color: 0xdff6ff }),
  );
  gantryLightBar.position.set(0, gantryTopY - 0.12, 0);
  gantryGroup.add(gantryLightBar);

  group.add(gantryGroup);

  // ---- 5. Sculpted 3D Striker Mallets ----
  const mallet0 = buildMalletMesh(MALLET_THEMES['mallet-cobalt']);
  const mallet1 = buildMalletMesh({
    id: 'foe',
    bodyColor: 0xb81e2c,
    ringColor: 0xf4ede0,
    knobColor: 0x7a121c,
  });
  group.add(mallet0.group, mallet1.group);

  // ---- 6. Beveled Resin Puck + Soft Shadow + Dynamic Neon Velocity Trail ----
  const puckGroup = new THREE.Group();
  const pR = S.puckRadius;
  const puckPts = [
    [0.001, 0.0005],
    [pR * 0.96, 0.0005],
    [pR, 0.0025],
    [pR, 0.0072],
    [pR * 0.92, 0.0092],
    [pR * 0.72, 0.0092],
    [pR * 0.68, 0.0078],
    [0.001, 0.0078],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const puckMat = new THREE.MeshPhysicalMaterial({
    color: activeRinkTheme.puckColor,
    roughness: 0.18,
    metalness: 0.08,
    clearcoat: 0.85,
  });
  const puckRimMat = new THREE.MeshBasicMaterial({
    color: activeRinkTheme.puckRimColor,
  });
  disposables.push(puckMat, puckRimMat);

  const puckMesh = new THREE.Mesh(new THREE.LatheGeometry(puckPts, 36), puckMat);
  puckMesh.castShadow = true;
  puckMesh.receiveShadow = true;
  puckGroup.add(puckMesh);

  const puckRing = new THREE.Mesh(new THREE.TorusGeometry(pR * 0.78, 0.0016, 8, 32), puckRimMat);
  puckRing.rotation.x = Math.PI / 2;
  puckRing.position.y = 0.0094;
  puckGroup.add(puckRing);

  const puckShadow = new THREE.Mesh(
    new THREE.CircleGeometry(pR * 1.15, 24),
    new THREE.MeshBasicMaterial({ color: 0x050912, transparent: true, opacity: 0.25, depthWrite: false }),
  );
  puckShadow.rotation.x = -Math.PI / 2;
  puckShadow.position.y = 0.0006;
  puckGroup.add(puckShadow);
  group.add(puckGroup);

  // Dynamic neon velocity trail behind fast puck
  const TRAIL_LEN = 18;
  const trailHistory: Array<{ x: number; z: number }> = [];
  const trailPos = new Float32Array(TRAIL_LEN * 2 * 3);
  const trailIdx: number[] = [];
  for (let i = 0; i < TRAIL_LEN - 1; i++) {
    trailIdx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setIndex(trailIdx);
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3).setUsage(THREE.DynamicDrawUsage));
  const trailMat = new THREE.MeshBasicMaterial({
    color: activeRinkTheme.trailHex,
    transparent: true,
    opacity: 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false;
  trailMesh.visible = false;
  disposables.push(trailGeo, trailMat);
  group.add(trailMesh);

  // ---- 7. Pooled Impact Spark Bursts ----
  interface Spark {
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    maxLife: number;
  }
  const SPARK_COUNT = 28;
  const sparkGeo = new THREE.BoxGeometry(0.005, 0.005, 0.024);
  const sparks: Spark[] = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    const sm = new THREE.MeshBasicMaterial({
      color: 0xffd86b,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const m = new THREE.Mesh(sparkGeo, sm);
    m.visible = false;
    group.add(m);
    disposables.push(sm);
    sparks.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.25 });
  }
  disposables.push(sparkGeo);

  // Reactive LED state
  let ledFlashMode: 'idle' | 'hit' | 'bank' | 'goal' = 'idle';
  let ledFlashTimer = 0;
  let ledFlashDuration = 0.25;
  const idleCol = new THREE.Color(activeRinkTheme.ledIdleHex);
  const hitCol = new THREE.Color(0xffd24c);
  const goalColA = new THREE.Color(0xff3b5c);
  const goalColB = new THREE.Color(0xffd24c);
  const tmpCol = new THREE.Color();

  return {
    group,
    gantryGroup,
    icePlaneMesh,
    applyTheme(malletId, rinkId) {
      const mTheme = MALLET_THEMES[malletId] ?? MALLET_THEMES['mallet-cobalt'];
      mallet0.bodyMat.color.setHex(mTheme.bodyColor);
      mallet0.ringMat.color.setHex(mTheme.ringColor);
      mallet0.knobMat.color.setHex(mTheme.knobColor);

      activeRinkTheme = RINK_THEMES[rinkId] ?? RINK_THEMES['rink-classic'];
      paintRinkCanvas(rinkCanvas, activeRinkTheme);
      rinkTex.needsUpdate = true;
      puckMat.color.setHex(activeRinkTheme.puckColor);
      puckRimMat.color.setHex(activeRinkTheme.puckRimColor);
      trailMat.color.setHex(activeRinkTheme.trailHex);
      idleCol.setHex(activeRinkTheme.ledIdleHex);
    },
    flashLed(mode, duration = mode === 'goal' ? 1.15 : 0.28) {
      ledFlashMode = mode;
      ledFlashTimer = duration;
      ledFlashDuration = duration;
    },
    spawnSparks(x, z, intensity, gold = true) {
      const count = Math.min(12, Math.max(4, Math.round(intensity * 3.5)));
      let spawned = 0;
      for (const sp of sparks) {
        if (sp.life > 0) continue;
        const ang = Math.random() * Math.PI * 2;
        const spd = 0.7 + Math.random() * 1.8 * Math.min(2, intensity);
        sp.vx = Math.cos(ang) * spd;
        sp.vy = 0.45 + Math.random() * 0.9;
        sp.vz = Math.sin(ang) * spd;
        sp.maxLife = 0.16 + Math.random() * 0.16;
        sp.life = sp.maxLife;
        sp.mesh.position.set(x, 0.014, z);
        sp.mesh.visible = true;
        const mat = sp.mesh.material as THREE.MeshBasicMaterial;
        mat.color.setHex(gold ? (Math.random() > 0.35 ? 0xffd86b : 0xffffff) : 0x5ce1ff);
        mat.opacity = 1;
        spawned++;
        if (spawned >= count) break;
      }
    },
    updateScoreboard(leftScore, rightScore, statusText, leftName, rightName) {
      paintGantryScoreboard(scoreCanvas, leftScore, rightScore, statusText, leftName, rightName);
      scoreTex.needsUpdate = true;
    },
    syncVisuals(state, dt, nowMs) {
      // Mallet positions + subtle swing-lean physics feel
      const m0 = state.mallets[0];
      const m1 = state.mallets[1];
      mallet0.group.position.set(m0.x, 0, m0.z);
      mallet0.group.rotation.z = THREE.MathUtils.clamp(-m0.vx * 0.02, -0.09, 0.09);
      mallet0.group.rotation.x = THREE.MathUtils.clamp(m0.vz * 0.02, -0.09, 0.09);

      mallet1.group.position.set(m1.x, 0, m1.z);
      mallet1.group.rotation.z = THREE.MathUtils.clamp(-m1.vx * 0.02, -0.09, 0.09);
      mallet1.group.rotation.x = THREE.MathUtils.clamp(m1.vz * 0.02, -0.09, 0.09);

      // Puck transform & neon velocity trail
      puckGroup.visible = state.puck.active;
      if (state.puck.active) {
        puckGroup.position.set(state.puck.x, 0, state.puck.z);
        puckMesh.rotation.y += state.puck.spin * dt;

        const speed = Math.hypot(state.puck.vx, state.puck.vz);
        if (speed > 1.35) {
          trailHistory.unshift({ x: state.puck.x, z: state.puck.z });
          if (trailHistory.length > TRAIL_LEN) trailHistory.pop();
        } else if (trailHistory.length > 0) {
          trailHistory.pop();
        }

        if (trailHistory.length >= 2) {
          trailMesh.visible = true;
          trailMat.opacity = THREE.MathUtils.clamp((speed - 1.1) * 0.14, 0.08, 0.62);
          for (let i = 0; i < TRAIL_LEN; i++) {
            const idx = Math.min(i, trailHistory.length - 1);
            const cur = trailHistory[idx];
            const prev = trailHistory[Math.max(0, idx - 1)];
            const next = trailHistory[Math.min(trailHistory.length - 1, idx + 1)];
            const dx = next.x - prev.x;
            const dz = next.z - prev.z;
            const len = Math.hypot(dx, dz) || 1;
            const taper = (1 - i / (TRAIL_LEN - 1)) * S.puckRadius * 0.78;
            const nx = (-dz / len) * taper;
            const nz = (dx / len) * taper;
            const off = i * 6;
            trailPos[off] = cur.x + nx;
            trailPos[off + 1] = 0.004;
            trailPos[off + 2] = cur.z + nz;
            trailPos[off + 3] = cur.x - nx;
            trailPos[off + 4] = 0.004;
            trailPos[off + 5] = cur.z - nz;
          }
          trailGeo.attributes.position.needsUpdate = true;
        } else {
          trailMesh.visible = false;
        }
      } else {
        trailHistory.length = 0;
        trailMesh.visible = false;
      }

      // Update reactive LED rail strips
      if (ledFlashTimer > 0) {
        ledFlashTimer = Math.max(0, ledFlashTimer - dt);
        const u = ledFlashTimer / Math.max(0.01, ledFlashDuration);
        if (ledFlashMode === 'goal') {
          const strobe = Math.sin(nowMs * 0.028) * 0.5 + 0.5;
          tmpCol.copy(goalColA).lerp(goalColB, strobe);
          ledMat.color.copy(tmpCol);
        } else {
          tmpCol.copy(idleCol).lerp(hitCol, u);
          ledMat.color.copy(tmpCol);
        }
      } else {
        const pulse = 0.86 + Math.sin(nowMs * 0.0032) * 0.14;
        ledMat.color.copy(idleCol).multiplyScalar(pulse);
      }

      // Update spark burst particles
      for (const sp of sparks) {
        if (sp.life <= 0) continue;
        sp.life -= dt;
        if (sp.life <= 0) {
          sp.mesh.visible = false;
          continue;
        }
        sp.vy -= 4.8 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y = Math.max(0.004, sp.mesh.position.y + sp.vy * dt);
        sp.mesh.position.z += sp.vz * dt;
        sp.mesh.rotation.y = Math.atan2(sp.vx, sp.vz);
        const mat = sp.mesh.material as THREE.MeshBasicMaterial;
        mat.opacity = sp.life / sp.maxLife;
      }
    },
    setGantryVisible(visible) {
      gantryGroup.visible = visible;
    },
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
