// 3D ITTF Table Tennis table, woven net assembly, sculpted 5-ply paddles,
// spinning celluloid ball with dynamic Magnus trail ribbon, bounce rings, and rival posture.

import * as THREE from 'three';
import {
  TT_SPEC,
  type ChallengeTarget,
  type ShotStyle,
  type TableTennisState,
} from '../../../playkit/physics/tableTennis';
import type { ParlorMaterials } from '../../../playkit/tabletop/parlorKit';

export type TableFinishId = 'royal_blue' | 'tournament_emerald' | 'midnight_obsidian';
export type PaddleFinishId = 'classic_walnut' | 'rosewood_pro' | 'blue_lantern_gold';

interface TablePalette {
  base: string;
  edge: string;
  line: string;
  crest: string;
  apron: number;
}

const TABLE_PALETTES: Record<TableFinishId, TablePalette> = {
  royal_blue: {
    base: '#123e7a',
    edge: '#0c2c5a',
    line: '#f5f5f0',
    crest: 'rgba(244, 212, 134, 0.22)',
    apron: 0x161b26,
  },
  tournament_emerald: {
    base: '#0f4c3a',
    edge: '#093427',
    line: '#f4f4ee',
    crest: 'rgba(244, 212, 134, 0.24)',
    apron: 0x151e1b,
  },
  midnight_obsidian: {
    base: '#171b24',
    edge: '#0e1118',
    line: '#e8c468',
    crest: 'rgba(130, 186, 255, 0.24)',
    apron: 0x0e1015,
  },
};

interface PaddlePalette {
  forehand: number;
  backhand: number;
  edgeTape: number;
  handle: number;
  stripe: number;
}

const PADDLE_PALETTES: Record<PaddleFinishId, PaddlePalette> = {
  classic_walnut: {
    forehand: 0xc42228,
    backhand: 0x171a20,
    edgeTape: 0xbfa172,
    handle: 0x6f4022,
    stripe: 0xd29c46,
  },
  rosewood_pro: {
    forehand: 0x9c1626,
    backhand: 0x1f2530,
    edgeTape: 0xd8a84a,
    handle: 0x4c1d18,
    stripe: 0xf0c96d,
  },
  blue_lantern_gold: {
    forehand: 0x1e56a8,
    backhand: 0x12151d,
    edgeTape: 0xe6b850,
    handle: 0x1c1718,
    stripe: 0x6cb8ff,
  },
};

function buildTableTopTexture(palette: TablePalette): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 2048;
  const g = c.getContext('2d')!;

  // Matte tournament surface gradient
  const grad = g.createRadialGradient(512, 1024, 120, 512, 1024, 1180);
  grad.addColorStop(0, palette.base);
  grad.addColorStop(1, palette.edge);
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);

  // Subtle matte anti-glare micro-texture + faint club play wear
  let s = 4119;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 4200; i++) {
    const alpha = 0.015 + rnd() * 0.028;
    g.fillStyle = rnd() < 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    g.fillRect(rnd() * c.width, rnd() * c.height, 2 + rnd() * 3, 2 + rnd() * 3);
  }
  for (let i = 0; i < 120; i++) {
    // Subtle ball bounce chalk speckles near baselines
    const x = 140 + rnd() * 744;
    const y = rnd() < 0.5 ? 160 + rnd() * 520 : 1368 + rnd() * 520;
    g.fillStyle = `rgba(255,255,255,${0.02 + rnd() * 0.035})`;
    g.beginPath();
    g.arc(x, y, 2 + rnd() * 4.5, 0, Math.PI * 2);
    g.fill();
  }

  // Crisp ITTF painted white perimeter lines (20mm ~ 14px)
  const lw = 15;
  g.strokeStyle = palette.line;
  g.lineWidth = lw;
  g.strokeRect(lw * 0.5, lw * 0.5, c.width - lw, c.height - lw);

  // Crisp 3mm white center service line (runs full length for doubles/serve reference)
  g.fillStyle = palette.line;
  g.fillRect(c.width / 2 - 2.5, lw, 5, c.height - lw * 2);

  // Subtle center net shadow band
  const netShadow = g.createLinearGradient(0, c.height / 2 - 36, 0, c.height / 2 + 36);
  netShadow.addColorStop(0, 'rgba(0,0,0,0)');
  netShadow.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  netShadow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = netShadow;
  g.fillRect(0, c.height / 2 - 36, c.width, 72);

  // Subtle Blue Lantern Club typography along the edge
  g.save();
  g.fillStyle = palette.crest;
  g.font = '700 28px Outfit, sans-serif';
  g.textAlign = 'center';
  g.fillText('BLUE LANTERN  ·  ITTF TOURNAMENT', 512, 74);
  g.translate(512, 1974);
  g.rotate(Math.PI);
  g.fillText('BLUE LANTERN  ·  ITTF TOURNAMENT', 0, 0);
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildNetMeshTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);

  // Fine woven mesh grid
  g.strokeStyle = 'rgba(242, 240, 232, 0.72)';
  g.lineWidth = 1.6;
  const step = 10;
  for (let x = 0; x <= c.width; x += step) {
    g.beginPath();
    g.moveTo(x, 18);
    g.lineTo(x, c.height - 4);
    g.stroke();
  }
  for (let y = 18; y <= c.height; y += step) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(c.width, y);
    g.stroke();
  }

  // Crisp woven white canvas top tape (15mm ITTF band)
  g.fillStyle = '#f6f3eb';
  g.fillRect(0, 0, c.width, 19);
  g.fillStyle = 'rgba(20, 24, 32, 0.25)';
  g.fillRect(0, 18, c.width, 2);

  // Bottom hem cord
  g.fillStyle = 'rgba(232, 228, 218, 0.78)';
  g.fillRect(0, c.height - 4, c.width, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.anisotropy = 8;
  return tex;
}

function buildRubberBumpTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#7c7c7c';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#c8c8c8';
  for (let y = 2; y < 128; y += 6) {
    for (let x = (y % 12 === 2 ? 2 : 5); x < 128; x += 6) {
      g.beginPath();
      g.arc(x, y, 1.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}

function buildBallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#faf5e6';
  g.fillRect(0, 0, 256, 128);
  // Subtle equator manufacturing seam
  g.strokeStyle = 'rgba(180, 170, 152, 0.35)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, 64);
  g.lineTo(256, 64);
  g.stroke();
  // Classic 3-star ITTF club stamp so players visibly see spin rotation!
  g.fillStyle = '#d4822a';
  g.font = '700 18px sans-serif';
  g.textAlign = 'center';
  g.fillText('★★★', 68, 56);
  g.font = '700 11px sans-serif';
  g.fillText('BLUE LANTERN', 68, 74);
  g.fillStyle = '#1f4f8f';
  g.beginPath();
  g.arc(196, 64, 9, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSoftCircleTexture(rgb: string, innerAlpha = 0.72): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, `rgba(${rgb},${innerAlpha})`);
  grad.addColorStop(0.55, `rgba(${rgb},${innerAlpha * 0.45})`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface PaddleRig {
  root: THREE.Group;
  foreMat: THREE.MeshStandardMaterial;
  backMat: THREE.MeshStandardMaterial;
  edgeMat: THREE.MeshStandardMaterial;
  handleMat: THREE.MeshStandardMaterial;
  stripeMat: THREE.MeshStandardMaterial;
}

function buildSculptedPaddle(
  rubberBump: THREE.CanvasTexture,
  palette: PaddlePalette,
  walnutTex: THREE.CanvasTexture,
  brassMat: THREE.MeshStandardMaterial,
): PaddleRig {
  const root = new THREE.Group();

  // Authentic ITTF pear-shaped blade outline (150mm wide x 157mm tall)
  const shape = new THREE.Shape();
  shape.moveTo(-0.017, -0.075);
  shape.bezierCurveTo(-0.068, -0.055, -0.082, 0.008, -0.073, 0.052);
  shape.bezierCurveTo(-0.062, 0.095, -0.025, 0.112, 0, 0.112);
  shape.bezierCurveTo(0.025, 0.112, 0.062, 0.095, 0.073, 0.052);
  shape.bezierCurveTo(0.082, 0.008, 0.068, -0.055, 0.017, -0.075);
  shape.closePath();

  const edgeMat = new THREE.MeshStandardMaterial({
    color: palette.edgeTape,
    roughness: 0.44,
    metalness: 0.12,
  });
  const foreMat = new THREE.MeshStandardMaterial({
    color: palette.forehand,
    bumpMap: rubberBump,
    bumpScale: 0.0035,
    roughness: 0.58,
    metalness: 0.04,
  });
  const backMat = new THREE.MeshStandardMaterial({
    color: palette.backhand,
    bumpMap: rubberBump,
    bumpScale: 0.0035,
    roughness: 0.62,
    metalness: 0.05,
  });

  // Laminated 5-ply wood blade core
  const coreGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0065,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.0012,
    bevelSegments: 2,
  });
  coreGeo.translate(0, 0, -0.00325);
  const core = new THREE.Mesh(coreGeo, edgeMat);
  core.castShadow = true;
  root.add(core);

  // Forehand & backhand rubber sheets
  const sheetGeo = new THREE.ShapeGeometry(shape, 24);
  const foreRubber = new THREE.Mesh(sheetGeo, foreMat);
  foreRubber.position.z = 0.0048;
  root.add(foreRubber);

  const backRubber = new THREE.Mesh(sheetGeo, backMat);
  backRubber.rotation.y = Math.PI;
  backRubber.position.z = -0.0048;
  root.add(backRubber);

  // Ergonomic flared walnut handle
  const handleMat = new THREE.MeshStandardMaterial({
    color: palette.handle,
    map: walnutTex,
    roughness: 0.36,
    metalness: 0.05,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: palette.stripe,
    roughness: 0.32,
    metalness: 0.35,
  });

  const handlePts = [
    [0.0165, 0],
    [0.0155, 0.014],
    [0.013, 0.045],
    [0.0122, 0.078],
    [0.014, 0.1],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const handleGeo = new THREE.LatheGeometry(handlePts, 20);
  handleGeo.scale(1.0, 1.0, 0.72);
  const handle = new THREE.Mesh(handleGeo, handleMat);
  handle.position.y = -0.172;
  handle.castShadow = true;
  root.add(handle);

  // Decorative center laminate stripe along handle
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.095, 0.021), stripeMat);
  stripe.position.set(0, -0.123, 0);
  root.add(stripe);

  // Brass butt medallion
  const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.003, 16), brassMat);
  butt.position.y = -0.173;
  root.add(butt);

  return { root, foreMat, backMat, edgeMat, handleMat, stripeMat };
}

export interface TableTennisSceneView {
  group: THREE.Group;
  setTableFinish: (id: TableFinishId) => void;
  setPaddleFinish: (id: PaddleFinishId) => void;
  setRivalAppearance: (visible: boolean, accentHex?: string) => void;
  triggerBounceRipple: (x: number, z: number, colorHex?: number) => void;
  sync: (state: TableTennisState, dt: number) => void;
}

const TRAIL_POINTS = 26;

export function buildTableTennisView(
  materials: ParlorMaterials,
): TableTennisSceneView {
  const group = new THREE.Group();
  const { tableWidth: W, tableLength: L, halfW, halfL, netHeight, netHalfW, tableHeight, ballRadius } = TT_SPEC;

  // ---- 1. ITTF Table Top + Beveled Anodized Aluminum Apron ----
  let tableTex = buildTableTopTexture(TABLE_PALETTES.royal_blue);
  const topMat = new THREE.MeshStandardMaterial({
    map: tableTex,
    roughness: 0.56, // authentic matte anti-glare tournament finish
    metalness: 0.04,
  });
  const apronMat = new THREE.MeshStandardMaterial({
    color: TABLE_PALETTES.royal_blue.apron,
    roughness: 0.34,
    metalness: 0.58,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x242830,
    roughness: 0.36,
    metalness: 0.72,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xd8dce4,
    roughness: 0.18,
    metalness: 0.92,
  });
  const rubberWheelMat = new THREE.MeshStandardMaterial({
    color: 0x15171c,
    roughness: 0.82,
    metalness: 0.05,
  });

  // Playing slab (top surface strictly at y = 0)
  const slabThick = 0.026;
  const topSlab = new THREE.Mesh(new THREE.BoxGeometry(W, slabThick, L), [
    apronMat,
    apronMat,
    topMat,
    apronMat,
    apronMat,
    apronMat,
  ]);
  topSlab.position.y = -slabThick / 2;
  topSlab.receiveShadow = true;
  topSlab.castShadow = true;
  group.add(topSlab);

  // Beveled dark aluminum perimeter apron frame
  const apronH = 0.048;
  const apronThick = 0.018;
  const apronSideGeo = new THREE.BoxGeometry(apronThick, apronH, L + apronThick * 2);
  const apronEndGeo = new THREE.BoxGeometry(W + apronThick * 2, apronH, apronThick);
  for (const sx of [-1, 1]) {
    const sRail = new THREE.Mesh(apronSideGeo, apronMat);
    sRail.position.set(sx * (halfW + apronThick * 0.5 - 0.002), -apronH / 2 - 0.004, 0);
    sRail.castShadow = true;
    group.add(sRail);
    // Brass accent trim along the lower apron edge
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.006, L + 0.01), materials.brass);
    trim.position.set(sx * (halfW + apronThick - 0.001), -apronH - 0.002, 0);
    group.add(trim);
  }
  for (const sz of [-1, 1]) {
    const eRail = new THREE.Mesh(apronEndGeo, apronMat);
    eRail.position.set(0, -apronH / 2 - 0.004, sz * (halfL + apronThick * 0.5 - 0.002));
    eRail.castShadow = true;
    group.add(eRail);
  }

  // ---- 2. Folding Tubular Steel Undercarriage with Locking Casters & Brass Joints ----
  const legTopY = -0.052;
  const legBotY = -tableHeight;
  const legLen = legTopY - legBotY;

  // Outer H-legs near both ends
  for (const sz of [-1, 1]) {
    const lz = sz * (halfL - 0.34);
    for (const sx of [-1, 1]) {
      const lx = sx * (halfW - 0.16);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.042, legLen, 0.042), steelMat);
      leg.position.set(lx, (legTopY + legBotY) / 2, lz);
      leg.castShadow = true;
      group.add(leg);

      // Brass leveler foot cap
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.018, 16), materials.brass);
      foot.position.set(lx, legBotY + 0.009, lz);
      group.add(foot);

      // Diagonal folding strut from outer leg to center carriage
      const strutLen = Math.hypot(lz * 0.72, legLen * 0.62);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, strutLen, 12), steelMat);
      strut.position.set(lx * 0.92, legTopY - legLen * 0.36, lz * 0.52);
      strut.rotation.x = sz * 0.92;
      group.add(strut);

      // Brass hinge bolt at strut joint
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.052, 12), materials.brass);
      pin.rotation.z = Math.PI / 2;
      pin.position.set(lx, legTopY - legLen * 0.52, lz);
      group.add(pin);
    }
    // Crossbar connecting left/right legs
    const xBar = new THREE.Mesh(new THREE.BoxGeometry(W - 0.32, 0.032, 0.032), steelMat);
    xBar.position.set(0, legTopY - legLen * 0.58, lz);
    group.add(xBar);
  }

  // Central wheel-carriage spine & 4 locking swivel casters
  for (const sx of [-1, 1]) {
    const cx = sx * (halfW - 0.24);
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.68), steelMat);
    spine.position.set(cx, legBotY + 0.09, 0);
    group.add(spine);

    for (const cz of [-0.26, 0.26]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.05, 12), materials.brass);
      fork.position.set(cx, legBotY + 0.06, cz);
      group.add(fork);

      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.022, 20), rubberWheelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(cx, legBotY + 0.042, cz);
      group.add(wheel);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.025, 14), chromeMat);
      hub.rotation.z = Math.PI / 2;
      hub.position.set(cx, legBotY + 0.042, cz);
      group.add(hub);
    }

    // Center vertical support column
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.042, legLen - 0.09, 0.042), steelMat);
    col.position.set(cx, (legTopY + legBotY + 0.09) / 2, 0);
    group.add(col);
  }

  // ---- 3. Woven Translucent Net Assembly + Cast Metal Overhanging Clamps ----
  const netTex = buildNetMeshTexture();
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    alphaTest: 0.08,
    side: THREE.DoubleSide,
    roughness: 0.85,
  });
  const netMesh = new THREE.Mesh(new THREE.PlaneGeometry(netHalfW * 2, netHeight), netMat);
  netMesh.position.set(0, netHeight / 2, 0);
  group.add(netMesh);

  // Subtle top tape thickness bar so net top catches overhead lamp light cleanly
  const topTape = new THREE.Mesh(
    new THREE.BoxGeometry(netHalfW * 2, 0.013, 0.0045),
    new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.72 }),
  );
  topTape.position.set(0, netHeight - 0.0065, 0);
  group.add(topTape);

  // Cast metal overhanging clamp posts with brass thumbscrews
  for (const sx of [-1, 1]) {
    const postX = sx * netHalfW;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0095, netHeight + 0.036, 14), steelMat);
    post.position.set(postX, netHeight / 2 - 0.012, 0);
    post.castShadow = true;
    group.add(post);

    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.01, 12, 10), chromeMat);
    cap.position.set(postX, netHeight + 0.006, 0);
    group.add(cap);

    // Overhang arm back to table edge + C-clamp jaw + brass thumbscrew
    const armLen = TT_SPEC.netOverhang + 0.02;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.014, 0.026), steelMat);
    arm.position.set(sx * (halfW + TT_SPEC.netOverhang * 0.5), -0.012, 0);
    group.add(arm);

    const clampJaw = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.055, 0.032), steelMat);
    clampJaw.position.set(sx * (halfW - 0.01), -0.032, 0);
    group.add(clampJaw);

    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.038, 14), materials.brass);
    screw.position.set(sx * (halfW - 0.01), -0.068, 0);
    group.add(screw);
  }

  // ---- 4. Sculpted 3D Paddles (Player 0 & Opponent 1) ----
  const rubberBump = buildRubberBumpTexture();
  const playerPaddle = buildSculptedPaddle(rubberBump, PADDLE_PALETTES.classic_walnut, materials.walnutTex, materials.brass);
  const oppPaddle = buildSculptedPaddle(rubberBump, PADDLE_PALETTES.classic_walnut, materials.walnutTex, materials.brass);
  group.add(playerPaddle.root, oppPaddle.root);

  // ---- 5. Subtle Blue Lantern Club Rival Silhouette across the far end ----
  const rivalGroup = new THREE.Group();
  const rivalCoatMat = new THREE.MeshStandardMaterial({
    color: 0x161922,
    roughness: 0.78,
    metalness: 0.08,
  });
  const rivalAccentMat = new THREE.MeshStandardMaterial({
    color: 0xe89b4a,
    roughness: 0.5,
    metalness: 0.15,
  });
  const rivalSkinMat = new THREE.MeshStandardMaterial({
    color: 0x2c2420,
    roughness: 0.65,
  });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.42, 8, 16), rivalCoatMat);
  torso.position.set(0, 0.18, 0);
  torso.scale.set(1.22, 1, 0.64);
  rivalGroup.add(torso);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 10, 20), rivalAccentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.45, 0.02);
  rivalGroup.add(collar);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), rivalSkinMat);
  head.position.set(0, 0.61, 0.01);
  rivalGroup.add(head);

  // Hat brim (classic jazz club fedora silhouette)
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.18, 0.014, 24), rivalCoatMat);
  brim.position.set(0, 0.69, 0.01);
  brim.rotation.x = 0.08;
  rivalGroup.add(brim);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.125, 0.095, 20), rivalCoatMat);
  crown.position.set(0, 0.74, 0.01);
  rivalGroup.add(crown);

  // Forearm connecting shoulder to opponent paddle
  const rivalArm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.028, 0.42, 12), rivalCoatMat);
  rivalGroup.add(rivalArm);

  // Keep rival silhouette hidden so the clean Blue Lantern neon arch & opponent's sculpted paddle shine unobstructed
  rivalGroup.visible = false;
  rivalGroup.position.set(0, -0.05, -(halfL + 0.72));
  group.add(rivalGroup);

  // ---- 6. Gleaming 40mm Celluloid Ball + Contact Shadow + Dynamic Spin Ribbon ----
  const ballTex = buildBallTexture();
  const ballMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: ballTex,
    roughness: 0.24,
    metalness: 0.02,
    clearcoat: 0.35,
    clearcoatRoughness: 0.25,
  });
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(ballRadius, 24, 18), ballMat);
  ballMesh.castShadow = true;
  group.add(ballMesh);

  // Projected contact shadow disc on table surface
  const shadowMat = new THREE.MeshBasicMaterial({
    map: buildSoftCircleTexture('8,10,16', 0.65),
    transparent: true,
    depthWrite: false,
    opacity: 0.55,
  });
  const shadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.11), shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.0014;
  group.add(shadowDisc);

  // Dynamic spin-colored motion ribbon (26 segments)
  const trailPositions = new Float32Array(TRAIL_POINTS * 2 * 3);
  const trailColors = new Float32Array(TRAIL_POINTS * 2 * 3);
  const trailIndices: number[] = [];
  for (let i = 0; i < TRAIL_POINTS - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    trailIndices.push(a, b, c, b, d, c);
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
  trailGeo.setIndex(trailIndices);
  const trailMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const trailMesh = new THREE.Mesh(trailGeo, trailMat);
  trailMesh.frustumCulled = false;
  group.add(trailMesh);

  const trailHistory: THREE.Vector3[] = Array.from({ length: TRAIL_POINTS }, () => new THREE.Vector3());
  let trailActiveCount = 0;

  // ---- 7. Bounce Ripple Pool & Corner Challenge Targets ----
  interface Ripple {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    active: boolean;
  }
  const ripples: Ripple[] = [];
  const rippleGeo = new THREE.RingGeometry(0.018, 0.032, 28);
  rippleGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xf7c948,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.position.y = 0.0022;
    mesh.visible = false;
    group.add(mesh);
    ripples.push({ mesh, mat, age: 0, active: false });
  }

  // Corner target rings (up to 4)
  const targetMeshes: Array<{ outer: THREE.Mesh; inner: THREE.Mesh }> = [];
  for (let i = 0; i < 4; i++) {
    const outer = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.21, 36).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0xf2c94c,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    const inner = new THREE.Mesh(
      new THREE.CircleGeometry(0.09, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: 0x38e4ff,
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    outer.position.y = 0.0025;
    inner.position.y = 0.0024;
    outer.visible = false;
    inner.visible = false;
    group.add(outer, inner);
    targetMeshes.push({ outer, inner });
  }

  // Ball visual rotation quaternion
  const ballQuat = new THREE.Quaternion();
  const spinAxis = new THREE.Vector3();
  const deltaQuat = new THREE.Quaternion();
  const trailColor = new THREE.Color();
  let pulseClock = 0;

  function styleToColor(style: ShotStyle, out: THREE.Color): void {
    switch (style) {
      case 'topspin':
        out.setHex(0xf7c948); // Gold
        break;
      case 'backspin':
        out.setHex(0x38e4ff); // Cyan
        break;
      case 'smash':
        out.setHex(0xff47b8); // Magenta
        break;
      case 'lob':
        out.setHex(0x88f5a8); // Mint
        break;
      default:
        out.setHex(0xfff1cc); // Warm ivory
        break;
    }
  }

  function updatePaddleMesh(
    rig: PaddleRig,
    side: 0 | 1,
    state: TableTennisState,
  ): void {
    const p = state.paddles[side];
    rig.root.position.set(p.pos.x, p.pos.y, p.pos.z);

    // Forehand vs Backhand orientation smoothly rotates as paddle crosses centerline
    const isForehand = side === 0 ? p.pos.x >= -0.05 : p.pos.x <= 0.05;
    const baseYaw = side === 0 ? (isForehand ? -0.22 : 0.28) : Math.PI + (isForehand ? -0.22 : 0.28);
    const baseRoll = side === 0 ? (isForehand ? -0.35 : 0.42) : (isForehand ? 0.35 : -0.42);

    // Dynamic swing whip animation
    const swingFrac = p.swingTimer / 0.24; // 1 -> 0
    const swingArc = swingFrac > 0 ? Math.sin(swingFrac * Math.PI) : 0;
    const pitchMod =
      p.swingStyle === 'topspin'
        ? -0.58 * swingArc
        : p.swingStyle === 'backspin'
          ? 0.56 * swingArc
          : p.swingStyle === 'smash'
            ? -0.78 * swingArc
            : -0.34 * swingArc;

    const dirSign = side === 0 ? 1 : -1;
    rig.root.rotation.set(
      pitchMod * dirSign + p.tiltX,
      baseYaw + clampNum(p.vel.x * 0.06, -0.35, 0.35) + p.tiltY,
      baseRoll - swingArc * 0.28 * dirSign,
    );
  }

  function clampNum(v: number, lo: number, hi: number): number {
    return v < lo ? lo : v > hi ? hi : v;
  }

  return {
    group,
    setTableFinish(id: TableFinishId) {
      const pal = TABLE_PALETTES[id] ?? TABLE_PALETTES.royal_blue;
      tableTex.dispose();
      tableTex = buildTableTopTexture(pal);
      topMat.map = tableTex;
      topMat.needsUpdate = true;
      apronMat.color.setHex(pal.apron);
    },
    setPaddleFinish(id: PaddleFinishId) {
      const pal = PADDLE_PALETTES[id] ?? PADDLE_PALETTES.classic_walnut;
      playerPaddle.foreMat.color.setHex(pal.forehand);
      playerPaddle.backMat.color.setHex(pal.backhand);
      playerPaddle.edgeMat.color.setHex(pal.edgeTape);
      playerPaddle.handleMat.color.setHex(pal.handle);
      playerPaddle.stripeMat.color.setHex(pal.stripe);
    },
    setRivalAppearance(_visible: boolean, accentHex?: string) {
      rivalGroup.visible = false;
      if (accentHex) rivalAccentMat.color.set(accentHex);
    },
    triggerBounceRipple(x: number, z: number, colorHex = 0xf7c948) {
      const slot = ripples.find((r) => !r.active) ?? ripples[0];
      slot.active = true;
      slot.age = 0;
      slot.mesh.position.set(x, 0.0022, z);
      slot.mesh.scale.setScalar(1);
      slot.mesh.visible = true;
      slot.mat.color.setHex(colorHex);
      slot.mat.opacity = 0.85;
    },
    sync(state: TableTennisState, dt: number) {
      pulseClock += dt;
      const b = state.ball;

      // Sync ball position & physical spin rotation
      ballMesh.position.set(b.pos.x, b.pos.y, b.pos.z);
      const spinSpeed = Math.hypot(b.spin.x, b.spin.y, b.spin.z);
      if (spinSpeed > 0.1 && b.active) {
        spinAxis.set(b.spin.x / spinSpeed, b.spin.y / spinSpeed, b.spin.z / spinSpeed);
        deltaQuat.setFromAxisAngle(spinAxis, Math.min(spinSpeed * dt, 1.4));
        ballQuat.premultiply(deltaQuat);
        ballMesh.quaternion.copy(ballQuat);
      }

      // Projected contact shadow disc on table
      const overTable = Math.abs(b.pos.x) <= halfW + 0.18 && Math.abs(b.pos.z) <= halfL + 0.18 && b.pos.y >= -0.02;
      shadowDisc.visible = overTable;
      if (overTable) {
        const h = Math.max(0, b.pos.y - ballRadius);
        shadowDisc.position.set(b.pos.x, 0.0014, b.pos.z);
        const s = 0.72 + h * 1.4;
        shadowDisc.scale.set(s, s, 1);
        shadowMat.opacity = clampNum(0.62 / (1 + h * 2.8), 0.12, 0.65);
      }

      // Dynamic spin-colored motion ribbon
      if (b.active && (state.phase === 'rally' || state.phase === 'serve_flight')) {
        for (let i = TRAIL_POINTS - 1; i > 0; i--) {
          trailHistory[i].copy(trailHistory[i - 1]);
        }
        trailHistory[0].set(b.pos.x, b.pos.y, b.pos.z);
        trailActiveCount = Math.min(TRAIL_POINTS, trailActiveCount + 1);
      } else {
        trailActiveCount = Math.max(0, trailActiveCount - 2);
      }

      trailMesh.visible = trailActiveCount >= 2;
      if (trailMesh.visible) {
        styleToColor(state.flightStyle, trailColor);
        const posAttr = trailGeo.attributes.position as THREE.BufferAttribute;
        const colAttr = trailGeo.attributes.color as THREE.BufferAttribute;
        for (let i = 0; i < TRAIL_POINTS; i++) {
          const p = trailHistory[Math.min(i, Math.max(0, trailActiveCount - 1))];
          const t = 1 - i / (TRAIL_POINTS - 1);
          const halfWidth = (0.015 + (state.flightStyle === 'smash' ? 0.012 : 0.004)) * t * t;
          const idx = i * 2;
          posAttr.setXYZ(idx, p.x - halfWidth, p.y, p.z);
          posAttr.setXYZ(idx + 1, p.x + halfWidth, p.y, p.z);
          const bright = t * t * (i < trailActiveCount ? 1 : 0);
          colAttr.setXYZ(idx, trailColor.r * bright, trailColor.g * bright, trailColor.b * bright);
          colAttr.setXYZ(idx + 1, trailColor.r * bright, trailColor.g * bright, trailColor.b * bright);
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
      }

      // Sync paddles
      updatePaddleMesh(playerPaddle, 0, state);
      updatePaddleMesh(oppPaddle, 1, state);

      // Sync subtle rival silhouette tracking opponent paddle
      if (rivalGroup.visible) {
        const op = state.paddles[1].pos;
        rivalGroup.position.x += (op.x * 0.72 - rivalGroup.position.x) * Math.min(1, dt * 6);
        rivalGroup.position.y = -0.05 + Math.sin(pulseClock * 2.1) * 0.012;
        rivalGroup.rotation.y = clampNum((op.x - rivalGroup.position.x) * 0.65, -0.35, 0.35);

        // Stretch forearm toward opponent's paddle handle
        const shX = rivalGroup.position.x - 0.16;
        const shY = rivalGroup.position.y + 0.32;
        const shZ = rivalGroup.position.z + 0.06;
        const dx = op.x - shX;
        const dy = op.y - 0.1 - shY;
        const dz = op.z - shZ;
        const len = Math.max(0.15, Math.hypot(dx, dy, dz));
        rivalArm.position.set(
          (shX + op.x) * 0.5 - rivalGroup.position.x,
          (shY + op.y - 0.1) * 0.5 - rivalGroup.position.y,
          (shZ + op.z) * 0.5 - rivalGroup.position.z,
        );
        rivalArm.scale.set(1, len / 0.42, 1);
        rivalArm.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(dx / len, dy / len, dz / len),
        );
      }

      // Update bounce ripples
      for (const r of ripples) {
        if (!r.active) continue;
        r.age += dt;
        const u = r.age / 0.42;
        if (u >= 1) {
          r.active = false;
          r.mesh.visible = false;
        } else {
          r.mesh.scale.setScalar(1 + u * 3.8);
          r.mat.opacity = (1 - u) * 0.8;
        }
      }

      // Update Corner Sniper targets
      const targets: ChallengeTarget[] = state.targets;
      for (let i = 0; i < targetMeshes.length; i++) {
        const tm = targetMeshes[i];
        const spec = targets[i];
        const show = Boolean(spec && spec.active);
        tm.outer.visible = show;
        tm.inner.visible = show;
        if (show && spec) {
          const pulse = 1 + Math.sin(pulseClock * 5.2) * 0.07;
          tm.outer.position.set(spec.x, 0.0025, spec.z);
          tm.inner.position.set(spec.x, 0.0024, spec.z);
          tm.outer.scale.setScalar(pulse);
          tm.inner.scale.setScalar(1.05 - Math.sin(pulseClock * 5.2) * 0.06);
        }
      }
    },
  };
}
