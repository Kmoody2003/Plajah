// Opus 8.4 — 12 Procedural 3D Architectural Concert Venues (6 Indoor + 6 Outdoor).
//
// Builds swappable architectural environments around Opus's shared stage footprint (`y = 0.85`
// stage deck, risers, rear artwork screen at `z = -11.72`, and 240+ parterre/balcony seats)
// so Opus 8.4 can seamlessly travel to a brand-new concert hall or outdoor amphitheater every
// single hour (or on demand) at locked 60 fps!

import * as THREE from 'three';
import { CONCERT_HALLS, type ConcertHallId, type ConcertHallSpec } from './concertVenues';

export interface BuiltVenueArchitecture {
  hall: ConcertHallSpec;
  group: THREE.Group;
  houseLights: THREE.PointLight[];
  /** Architectural wash uplights (shells, sandstone rocks, pillars, sails) synced to live music + Smart Home! */
  washLights: THREE.PointLight[];
  fixtureGlowMats: THREE.MeshBasicMaterial[];
  dispose: () => void;
}

function makeSkyDomeTexture(topHex: number, horizonHex: number, addGlowBand = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const g = c.getContext('2d')!;
  const top = new THREE.Color(topHex);
  const hor = new THREE.Color(horizonHex);
  const mid = top.clone().lerp(hor, 0.45);
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0.0, `#${top.getHexString()}`);
  grad.addColorStop(0.38, `#${mid.getHexString()}`);
  grad.addColorStop(0.56, `#${hor.getHexString()}`);
  if (addGlowBand) {
    const warm = hor.clone().offsetHSL(0.01, 0.08, 0.08);
    grad.addColorStop(0.64, `#${warm.getHexString()}`);
  }
  grad.addColorStop(0.82, '#090709');
  grad.addColorStop(1.0, '#050406');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCofferedCeilingTexture(baseHex: number, goldHex: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(baseHex);
  const dark = base.clone().multiplyScalar(0.68);
  const gold = new THREE.Color(goldHex);
  g.fillStyle = `#${base.getHexString()}`;
  g.fillRect(0, 0, 512, 512);
  const step = 128;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const px = x * step;
      const py = y * step;
      g.strokeStyle = `#${gold.getHexString()}`;
      g.lineWidth = 4;
      g.strokeRect(px + 8, py + 8, step - 16, step - 16);
      g.fillStyle = `#${dark.getHexString()}`;
      g.fillRect(px + 18, py + 18, step - 36, step - 36);
      g.fillStyle = `#${gold.getHexString()}`;
      g.beginPath();
      g.arc(px + step * 0.5, py + step * 0.5, 8, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStainedGlassTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#6a4dc4');
  grad.addColorStop(0.35, '#d4954e');
  grad.addColorStop(0.68, '#a63a4e');
  grad.addColorStop(1.0, '#3a4a82');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 256);
  // Lead mullions & rosette rings
  g.strokeStyle = '#18141a';
  g.lineWidth = 5;
  g.strokeRect(4, 4, 120, 248);
  g.beginPath();
  g.moveTo(64, 0);
  g.lineTo(64, 256);
  for (let y = 64; y < 256; y += 64) {
    g.moveTo(0, y);
    g.lineTo(128, y);
  }
  g.arc(64, 60, 34, 0, Math.PI * 2);
  g.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addStarfield(group: THREE.Group, count: number, seed: number): void {
  const pos = new Float32Array(count * 3);
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const theta = rnd() * Math.PI * 2;
    const phi = rnd() * Math.PI * 0.44; // Upper sky hemisphere
    const r = 52 + rnd() * 8;
    pos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
    pos[i * 3 + 1] = Math.cos(phi) * r + 2;
    pos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xf6ebd2, size: 0.28, sizeAttenuation: true, transparent: true, opacity: 0.82 });
  group.add(new THREE.Points(geo, mat));
}

function addChandelier(
  group: THREE.Group,
  cx: number,
  cy: number,
  cz: number,
  scale: number,
  goldMat: THREE.Material,
  houseLights: THREE.PointLight[],
  glowMats: THREE.MeshBasicMaterial[],
  bulbColor = 0xffdf9e,
): void {
  const ch = new THREE.Group();
  ch.position.set(cx, cy, cz);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.5, 6), goldMat);
  rod.position.set(0, 1.25, 0);
  const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.88 * scale, 0.055 * scale, 8, 22), goldMat);
  ring1.rotation.x = Math.PI * 0.5;
  const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.52 * scale, 0.04 * scale, 8, 18), goldMat);
  ring2.rotation.x = Math.PI * 0.5;
  ring2.position.set(0, -0.38 * scale, 0);
  const bulbMat = new THREE.MeshBasicMaterial({ color: bulbColor });
  glowMats.push(bulbMat);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.28 * scale, 10, 8), bulbMat);
  core.position.set(0, -0.18 * scale, 0);
  ch.add(rod, ring1, ring2, core);
  for (let b = 0; b < 8; b++) {
    const a = (b / 8) * Math.PI * 2;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.085 * scale, 7, 7), bulbMat);
    globe.position.set(Math.cos(a) * 0.88 * scale, 0.08 * scale, Math.sin(a) * 0.88 * scale);
    ch.add(globe);
  }
  group.add(ch);

  const pLight = new THREE.PointLight(bulbColor, 16, 22, 1.55);
  pLight.position.set(cx, cy - 0.5, cz);
  group.add(pLight);
  houseLights.push(pLight);
}

/** Build the complete swappable 3D architectural stage environment for any of the 12 concert halls! */
export function buildVenueArchitecture(
  hallId: ConcertHallId,
  stageWoodTex: THREE.CanvasTexture,
  stageWoodRough: THREE.CanvasTexture,
  artTexture: THREE.CanvasTexture,
): BuiltVenueArchitecture {
  const hall = CONCERT_HALLS[hallId] ?? CONCERT_HALLS['orchestra-hall-detroit'];
  const group = new THREE.Group();
  group.name = `venue_${hall.id}`;
  const houseLights: THREE.PointLight[] = [];
  const washLights: THREE.PointLight[] = [];
  const fixtureGlowMats: THREE.MeshBasicMaterial[] = [];
  const ownedTextures: THREE.Texture[] = [];

  // Shared core stage materials tinted to this specific venue's wood & architectural palette
  const stageMat = new THREE.MeshPhysicalMaterial({
    map: stageWoodTex,
    roughnessMap: stageWoodRough,
    color: new THREE.Color(hall.stageWoodHex).lerp(new THREE.Color(0xffffff), 0.55),
    roughness: 0.40,
    metalness: 0.04,
    clearcoat: 0.40,
    clearcoatRoughness: 0.28,
  });
  const wallMat = new THREE.MeshStandardMaterial({ color: hall.primaryWallHex, roughness: 0.72, metalness: 0.05 });
  const trimMat = new THREE.MeshStandardMaterial({ color: hall.secondaryTrimHex, roughness: 0.62, metalness: 0.08 });
  const metalMat = new THREE.MeshPhysicalMaterial({
    color: hall.accentMetalHex,
    roughness: 0.22,
    metalness: 0.85,
    clearcoat: 0.25,
  });
  const velvetMat = new THREE.MeshPhysicalMaterial({
    color: hall.velvetHex,
    roughness: 0.86,
    metalness: 0.02,
    sheen: 0.58,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: hall.setting === 'outdoor'
      ? (hall.id === 'tanglewood-shed-berkshires' || hall.id === 'waldbuhne-forest-berlin' ? 0x162417 : 0x241f1c)
      : 0x260e12,
    roughness: 0.94,
  });
  const ebonyMat = new THREE.MeshPhysicalMaterial({ color: 0x0c0b0e, roughness: 0.14, clearcoat: 0.8 });

  // ── 1. Shared Elevated Symphonic Stage Deck, Apron & Tiered Risers ────────
  const hallFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(hall.setting === 'outdoor' ? 96 : 22.8, hall.setting === 'outdoor' ? 96 : 36.5),
    floorMat,
  );
  hallFloor.rotation.x = -Math.PI * 0.5;
  hallFloor.position.set(0, 0, 6.0);
  hallFloor.receiveShadow = true;
  group.add(hallFloor);

  const mainStage = new THREE.Mesh(new THREE.BoxGeometry(17.2, 0.85, 11.4), stageMat);
  mainStage.position.set(0, 0.425, -6.4);
  mainStage.receiveShadow = true;
  group.add(mainStage);

  const apron = new THREE.Mesh(
    new THREE.CylinderGeometry(8.5, 8.5, 0.85, 44, 1, false, -Math.PI * 0.5, Math.PI),
    stageMat,
  );
  apron.scale.set(1.0, 1.0, 0.24);
  apron.position.set(0, 0.425, -0.75);
  apron.receiveShadow = true;
  group.add(apron);

  const apronLip = new THREE.Mesh(new THREE.TorusGeometry(8.55, 0.045, 8, 44, Math.PI), metalMat);
  apronLip.rotation.x = Math.PI * 0.5;
  apronLip.scale.set(1.0, 0.24, 1.0);
  apronLip.position.set(0, 0.86, -0.75);
  group.add(apronLip);

  const windRiser = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.39, 3.0), stageMat);
  windRiser.position.set(0, 0.85 + 0.195, -6.2);
  windRiser.receiveShadow = true;
  group.add(windRiser);

  const brassRiser = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.77, 3.2), stageMat);
  brassRiser.position.set(0, 0.85 + 0.385, -8.8);
  brassRiser.receiveShadow = true;
  group.add(brassRiser);

  const choirLoft = new THREE.Mesh(new THREE.BoxGeometry(14.6, 1.60, 2.2), wallMat);
  choirLoft.position.set(0, 0.85 + 0.80, -11.0);
  choirLoft.receiveShadow = true;
  group.add(choirLoft);

  const choirRail = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.08, 0.08), metalMat);
  choirRail.position.set(0, 3.25, -9.95);
  group.add(choirRail);

  // ── 2. Grand Rear Projected Artwork Wall (Integrated into every venue!) ───
  const screenW = 10.8;
  const screenH = 6.08;
  const screenY = 6.85;
  const screenZ = -11.72;

  const outerFrame = new THREE.Mesh(new THREE.BoxGeometry(screenW + 0.52, screenH + 0.52, 0.24), metalMat);
  outerFrame.position.set(0, screenY, screenZ - 0.14);
  group.add(outerFrame);
  const innerMat = new THREE.Mesh(new THREE.BoxGeometry(screenW + 0.22, screenH + 0.22, 0.26), ebonyMat);
  innerMat.position.set(0, screenY, screenZ - 0.10);
  group.add(innerMat);
  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(screenW, screenH),
    new THREE.MeshBasicMaterial({ map: artTexture }),
  );
  screenMesh.position.set(0, screenY, screenZ + 0.05);
  group.add(screenMesh);

  // ── 3. Synchronized Architectural Wash Uplights (Stage Left & Stage Right) ─
  for (const sx of [-7.4, 7.4]) {
    const wash = new THREE.PointLight(
      new THREE.Color(hall.accentWashRgb[0] / 255, hall.accentWashRgb[1] / 255, hall.accentWashRgb[2] / 255),
      22,
      28,
      1.35,
    );
    wash.position.set(sx, 5.2, -7.8);
    group.add(wash);
    washLights.push(wash);
  }

  // ── 4. Build Distinct Indoor Hall OR Outdoor Amphitheater Architecture! ───
  if (hall.setting === 'indoor') {
    const cofferTex = makeCofferedCeilingTexture(hall.primaryWallHex, hall.accentMetalHex);
    ownedTextures.push(cofferTex);
    const cofferMat = new THREE.MeshStandardMaterial({ map: cofferTex, roughness: 0.52, metalness: 0.18 });

    // Enclosing concert hall shell walls + ceiling
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(22.6, 14.2, 0.6), wallMat);
    backWall.position.set(0, 7.1, -12.35);
    group.add(backWall);

    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(22.6, 36.4), cofferMat);
    ceiling.rotation.x = Math.PI * 0.5;
    ceiling.position.set(0, 13.2, 5.2);
    group.add(ceiling);

    for (const side of [-1, 1]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.6, 14.2, 36.4), wallMat);
      sideWall.position.set(side * 11.15, 7.1, 5.2);
      group.add(sideWall);

      const acousticWing = new THREE.Mesh(new THREE.BoxGeometry(0.35, 11.4, 11.8), trimMat);
      acousticWing.position.set(side * 9.1, 6.0, -6.5);
      acousticWing.rotation.y = side * -0.18;
      group.add(acousticWing);

      // Venue-specific indoor architectural character!
      if (hall.id === 'suntory-vineyard-tokyo') {
        // Warm cedar vineyard terraces & suspended oak acoustic clouds!
        for (let b = 0; b < 5; b++) {
          const terrace = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.15, 5.4), trimMat);
          terrace.position.set(side * (9.5 - b * 0.15), 2.8 + b * 1.4, -3.0 + b * 4.5);
          terrace.rotation.y = side * -0.16;
          group.add(terrace);
          const woodRail = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.12, 5.5), metalMat);
          woodRail.position.set(side * (9.5 - b * 0.15), 3.45 + b * 1.4, -3.0 + b * 4.5);
          woodRail.rotation.y = side * -0.16;
          group.add(woodRail);
        }
      } else if (hall.id === 'elbtower-glass-hamburg') {
        // Sculpted ivory wave-ribbed modern acoustic baffles!
        for (let z = -10; z <= 18; z += 2.2) {
          const rib = new THREE.Mesh(new THREE.BoxGeometry(0.45, 12.6, 0.9), trimMat);
          rib.position.set(side * 10.35, 6.4, z);
          rib.rotation.y = side * Math.sin(z * 0.35) * 0.32;
          group.add(rib);
        }
      } else if (hall.id === 'cathedral-nave-salzburg') {
        // Soaring Gothic/Baroque stone piers + glowing stained-glass lancet windows!
        const glassTex = makeStainedGlassTexture();
        ownedTextures.push(glassTex);
        const glassMat = new THREE.MeshBasicMaterial({ map: glassTex });
        for (let z = -9.5; z <= 16.5; z += 5.2) {
          const pier = new THREE.Mesh(new THREE.BoxGeometry(0.85, 13.0, 0.85), trimMat);
          pier.position.set(side * 10.3, 6.5, z);
          group.add(pier);
          const windowMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 6.2), glassMat);
          windowMesh.position.set(side * 10.75, 7.6, z + 2.6);
          windowMesh.rotation.y = side * -Math.PI * 0.5;
          group.add(windowMesh);
        }
      } else {
        // Classic gilded Grand Concert Hall pilasters, drapes & side loge boxes!
        const drape = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.92, 11.2, 14), velvetMat);
        drape.position.set(side * 8.95, 6.1, -0.4);
        group.add(drape);

        for (let z = -10.5; z <= 18.5; z += 4.8) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 12.2, 14), hall.id === 'musikverein-goldener-saal' ? metalMat : trimMat);
          col.position.set(side * 10.45, 6.4, z);
          group.add(col);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.42, 0.78), metalMat);
          cap.position.set(side * 10.45, 12.45, z);
          group.add(cap);
        }

        for (const boxY of [4.2, 7.6]) {
          const boxFront = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.05, 17.5), velvetMat);
          boxFront.position.set(side * 9.55, boxY, 9.2);
          group.add(boxFront);
          const boxTrim = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 17.6), metalMat);
          boxTrim.position.set(side * 9.55, boxY + 0.54, 9.2);
          group.add(boxTrim);
          const boxFloor = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.24, 17.5), wallMat);
          boxFloor.position.set(side * 10.2, boxY - 0.55, 9.2);
          group.add(boxFloor);
        }
      }
    }

    // Proscenium Arch or Acoustic Cloud Canopy overhead
    if (hall.id === 'suntory-vineyard-tokyo' || hall.id === 'elbtower-glass-hamburg') {
      for (const [cx, cy, cz, w, d] of [
        [0, 10.6, -5.8, 12.5, 3.2],
        [0, 11.2, -1.6, 14.2, 3.0],
        [0, 11.6, 3.2, 15.0, 2.8],
      ] as const) {
        const cloud = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), trimMat);
        cloud.position.set(cx, cy, cz);
        cloud.rotation.x = 0.08;
        group.add(cloud);
      }
    } else {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(9.1, 0.36, 12, 52, Math.PI), metalMat);
      arch.scale.set(1.0, 0.52, 1.0);
      arch.position.set(0, 7.8, -0.4);
      group.add(arch);
    }

    // Rear Curved Dress Circle & Grand Balcony Tiers
    for (const [tierY, tierZ] of [[4.2, 15.8], [7.8, 18.0]] as const) {
      const balcDeck = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.45, 7.2), wallMat);
      balcDeck.position.set(0, tierY - 0.5, tierZ + 3.4);
      group.add(balcDeck);
      const balcFront = new THREE.Mesh(new THREE.BoxGeometry(20.4, 1.15, 0.36), velvetMat);
      balcFront.position.set(0, tierY + 0.05, tierZ);
      group.add(balcFront);
      const balcGold = new THREE.Mesh(new THREE.BoxGeometry(20.5, 0.16, 0.44), metalMat);
      balcGold.position.set(0, tierY + 0.65, tierZ);
      group.add(balcGold);
    }

    // Lighting Fixtures per Indoor Hall
    if (hall.id === 'elbtower-glass-hamburg') {
      // Floating frosted-glass modern acoustic light orbs!
      for (const [ox, oy, oz] of [[-4.8, 9.8, 3.8], [0, 10.2, 4.5], [4.8, 9.8, 3.8], [-3.5, 10.0, 10.5], [3.5, 10.0, 10.5]] as const) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xf4eee4 });
        fixtureGlowMats.push(mat);
        const orb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), mat);
        orb.position.set(ox, oy, oz);
        group.add(orb);
        const pLight = new THREE.PointLight(0xeee8df, 16, 22, 1.5);
        pLight.position.set(ox, oy - 0.4, oz);
        group.add(pLight);
        houseLights.push(pLight);
      }
    } else if (hall.id === 'palais-garnier-paris') {
      // Monumental central salon Grand Chandelier + flanking sconces!
      addChandelier(group, 0, 10.2, 6.2, 1.65, metalMat, houseLights, fixtureGlowMats, 0xffd78a);
      addChandelier(group, -6.2, 9.8, 2.2, 0.78, metalMat, houseLights, fixtureGlowMats, 0xffd080);
      addChandelier(group, 6.2, 9.8, 2.2, 0.78, metalMat, houseLights, fixtureGlowMats, 0xffd080);
      addChandelier(group, 0, 10.8, -4.6, 0.92, metalMat, houseLights, fixtureGlowMats, 0xffdf9e);
    } else {
      for (const [cx, cy, cz] of [
        [0, 10.6, 4.2],
        [0, 10.6, 11.4],
        [-5.6, 10.2, 6.4],
        [5.6, 10.2, 6.4],
        [0, 10.8, -4.8],
      ] as const) {
        addChandelier(group, cx, cy, cz, hall.id === 'musikverein-goldener-saal' ? 1.15 : 1.0, metalMat, houseLights, fixtureGlowMats);
      }
    }
  } else {
    // ── 6 ICONIC OUTDOOR AMPHITHEATERS & PAVILIONS! ─────────────────────────
    const skyTex = makeSkyDomeTexture(
      hall.skyTopHex,
      hall.skyHorizonHex,
      hall.skyMode === 'golden-sunset' || hall.skyMode === 'canyon-alpenglow',
    );
    ownedTextures.push(skyTex);
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(64, 24, 18),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
    );
    group.add(skyDome);

    if (hall.skyMode !== 'golden-sunset') {
      addStarfield(group, 420, hall.id.length * 9137);
    }

    // Subtle open-air balcony support ledges so rear tiered audience seats sit naturally on stone terraces!
    for (const [tierY, tierZ] of [[4.2, 15.8], [7.8, 18.0]] as const) {
      const terrace = new THREE.Mesh(new THREE.BoxGeometry(22.0, 0.55, 7.2), trimMat);
      terrace.position.set(0, tierY - 0.5, tierZ + 3.4);
      group.add(terrace);
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(22.0, 0.85, 0.35), wallMat);
      parapet.position.set(0, tierY - 0.05, tierZ);
      group.add(parapet);
    }

    // Outdoor architectural stage shells & natural landscape horizons per venue!
    if (hall.id === 'hollywood-bowl-shell') {
      // Iconic 4 Concentric Luminous White Acoustic Bandshell Arches!
      const shellWhite = new THREE.MeshStandardMaterial({ color: 0xf0ece4, roughness: 0.48, metalness: 0.05 });
      for (let i = 0; i < 4; i++) {
        const rad = 8.4 + i * 1.45;
        const z = -11.4 + i * 2.55;
        const arch = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.62, 12, 56, Math.PI), shellWhite);
        arch.scale.set(1.05, 0.78, 1.0);
        arch.position.set(0, 1.4, z);
        group.add(arch);
      }
      // Subtle dark rear shell backing behind art screen + distant hills horizon silhouette
      const backShell = new THREE.Mesh(new THREE.CircleGeometry(9.6, 36, 0, Math.PI), shellWhite);
      backShell.position.set(0, 1.4, -12.4);
      group.add(backShell);
      const hillMat = new THREE.MeshStandardMaterial({ color: 0x101424, roughness: 0.96 });
      for (const [hx, hz, rx, ry] of [[-22, -26, 24, 14], [18, -28, 28, 16], [0, -34, 34, 12]] as const) {
        const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), hillMat);
        hill.scale.set(rx, ry, 10);
        hill.position.set(hx, -2, hz);
        group.add(hill);
      }
    } else if (hall.id === 'tanglewood-shed-berkshires') {
      // Soaring open-air Dark-Pine Timber Music Shed pavilion + pine forest silhouette!
      const roof = new THREE.Mesh(new THREE.BoxGeometry(22.4, 0.45, 16.5), wallMat);
      roof.position.set(0, 11.4, -4.5);
      roof.rotation.x = 0.08;
      group.add(roof);
      for (const sx of [-9.4, 9.4]) {
        for (const pz of [-11.5, -5.5, 0.5]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 11.4, 8), trimMat);
          post.position.set(sx, 5.7, pz);
          group.add(post);
        }
      }
      // Lush pine tree forest rim encircling the outdoor lawn!
      const pineMat = new THREE.MeshStandardMaterial({ color: 0x172b1c, roughness: 0.92 });
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.9 });
      for (let i = 0; i < 24; i++) {
        const ang = (i / 24) * Math.PI * 1.45 - Math.PI * 1.22;
        const dist = 22 + (i % 3) * 4.5;
        const tx = Math.cos(ang) * dist;
        const tz = Math.sin(ang) * dist - 4;
        const h = 7.5 + (i % 4) * 2.2;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 3.0, 6), trunkMat);
        trunk.position.set(tx, 1.5, tz);
        const foliage = new THREE.Mesh(new THREE.ConeGeometry(2.4, h, 8), pineMat);
        foliage.position.set(tx, 3.0 + h * 0.45, tz);
        group.add(trunk, foliage);
      }
    } else if (hall.id === 'verona-roman-arena') {
      // Curved Two-Story Ancient Rose-Limestone Amphitheater Arcades + Flickering Torch Braziers!
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0x917c67, roughness: 0.85 });
      const flameMat = new THREE.MeshBasicMaterial({ color: 0xffb24c });
      fixtureGlowMats.push(flameMat);
      const count = 18;
      for (let i = 0; i < count; i++) {
        const ang = -Math.PI * 0.92 + (i / (count - 1)) * Math.PI * 1.84;
        const r = 16.5;
        const ax = Math.sin(ang) * r;
        const az = Math.cos(ang) * r + 2.5;
        if (az < -10.8 && Math.abs(ax) < 8.5) continue; // Keep rear artwork arch framed cleanly!
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.3, 10.8, 1.5), stoneMat);
        pier.position.set(ax, 5.4, az);
        pier.rotation.y = ang;
        group.add(pier);
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.1, 1.5), stoneMat);
        lintel.position.set(ax, 10.6, az);
        lintel.rotation.y = ang;
        group.add(lintel);
        if (i % 2 === 0) {
          const flame = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), flameMat);
          flame.position.set(ax, 11.4, az);
          group.add(flame);
        }
      }
      // Stone rear acoustic arch framing the projected artwork
      const rearArch = new THREE.Mesh(new THREE.TorusGeometry(8.8, 0.75, 8, 40, Math.PI), stoneMat);
      rearArch.scale.set(1.0, 0.62, 1.0);
      rearArch.position.set(0, 6.2, -12.0);
      group.add(rearArch);
    } else if (hall.id === 'red-rocks-canyon') {
      // Towering Sculpted Terracotta-Red Sandstone Monolith Rock Fins flanking the stage!
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a3d28, roughness: 0.90 });
      const rockDark = new THREE.MeshStandardMaterial({ color: 0x662a1d, roughness: 0.92 });
      const fins: Array<[number, number, number, number, number, number, number]> = [
        [-14.5, 8.5, -5.0, 6.5, 22, 14, 0.34],
        [-16.2, 6.5, 8.5, 5.5, 17, 15, 0.28],
        [14.8, 9.2, -4.5, 7.0, 24, 15, -0.32],
        [16.5, 7.0, 9.2, 5.5, 18, 14, -0.26],
        [-8.8, 5.5, -16.5, 8.0, 14, 7.5, 0.14],
        [9.2, 6.0, -16.2, 8.5, 15, 7.5, -0.15],
      ];
      for (let i = 0; i < fins.length; i++) {
        const [rx, ry, rz, sx, sy, sz, rotZ] = fins[i];
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 1), i % 2 === 0 ? rockMat : rockDark);
        rock.scale.set(sx * 0.55, sy * 0.55, sz * 0.55);
        rock.position.set(rx, ry, rz);
        rock.rotation.set(0.15, i * 0.7, rotZ);
        group.add(rock);
      }
      // Open-air weathered steel-and-stone canopy over stage
      const stageRoof = new THREE.Mesh(new THREE.BoxGeometry(18.6, 0.32, 12.2), rockDark);
      stageRoof.position.set(0, 11.2, -6.5);
      group.add(stageRoof);
    } else if (hall.id === 'sydney-harbor-pavilion') {
      // Dramatic Billowing White Architectural Acoustic Sails + Shimmering Moonlit Harbor Water!
      const sailMat = new THREE.MeshPhysicalMaterial({ color: 0xf2f0ea, roughness: 0.32, metalness: 0.08, clearcoat: 0.35 });
      for (const [sx, sy, sz, rad, rotY, rotZ] of [
        [-4.2, 2.2, -6.8, 10.2, 0.28, 0.22],
        [4.2, 2.2, -6.8, 10.2, -0.28, -0.22],
        [0.0, 2.8, -9.2, 11.4, 0.0, 0.0],
      ] as const) {
        const sail = new THREE.Mesh(
          new THREE.SphereGeometry(rad, 20, 14, 0, Math.PI * 0.65, 0, Math.PI * 0.55),
          sailMat,
        );
        sail.scale.set(0.85, 1.15, 0.65);
        sail.position.set(sx, sy, sz);
        sail.rotation.set(-0.22, rotY, rotZ);
        group.add(sail);
      }
      // Shimmering dark moonlit harbor reflection plane behind & around stage!
      const waterMat = new THREE.MeshPhysicalMaterial({
        color: 0x0b1f38,
        roughness: 0.10,
        metalness: 0.62,
        clearcoat: 1.0,
      });
      const harbor = new THREE.Mesh(new THREE.PlaneGeometry(110, 56), waterMat);
      harbor.rotation.x = -Math.PI * 0.5;
      harbor.position.set(0, 0.06, -34);
      group.add(harbor);
      // Distant warm golden harbor skyline lights
      const cityMat = new THREE.MeshBasicMaterial({ color: 0xffd284 });
      fixtureGlowMats.push(cityMat);
      for (let i = -14; i <= 14; i++) {
        const h = 1.4 + ((Math.abs(i * 17) % 5) * 0.9);
        const tower = new THREE.Mesh(new THREE.BoxGeometry(0.9, h, 0.6), new THREE.MeshBasicMaterial({ color: 0x0d1828 }));
        tower.position.set(i * 2.6, h * 0.5, -48);
        group.add(tower);
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.65), cityMat);
        win.position.set(i * 2.6, h * 0.72, -47.9);
        group.add(win);
      }
    } else if (hall.id === 'waldbuhne-forest-berlin') {
      // Sculpted Modern Summer-Dusk Canopy + Encircling Tall Oak & Birch Woodland + Warm Lanterns!
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0xe6e1d5, roughness: 0.55 });
      const canopy = new THREE.Mesh(
        new THREE.CylinderGeometry(9.6, 10.4, 0.35, 32, 1, false, -Math.PI * 0.55, Math.PI * 1.1),
        canopyMat,
      );
      canopy.position.set(0, 10.6, -5.8);
      canopy.rotation.x = 0.09;
      group.add(canopy);

      const leafMat = new THREE.MeshStandardMaterial({ color: 0x162e20, roughness: 0.92 });
      const barkMat = new THREE.MeshStandardMaterial({ color: 0x4b4238, roughness: 0.90 });
      const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffd27a });
      fixtureGlowMats.push(lanternMat);
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2;
        const r = 20 + (i % 3) * 3.5;
        const tx = Math.cos(ang) * r;
        const tz = Math.sin(ang) * r + 2;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 6.2, 6), barkMat);
        trunk.position.set(tx, 3.1, tz);
        const crown = new THREE.Mesh(new THREE.SphereGeometry(2.8 + (i % 3) * 0.7, 9, 8), leafMat);
        crown.position.set(tx, 7.6 + (i % 3) * 1.1, tz);
        group.add(trunk, crown);
        if (i % 3 === 0) {
          const lant = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), lanternMat);
          lant.position.set(tx * 0.78, 3.4, tz * 0.78);
          group.add(lant);
        }
      }
    }

    // Outdoor overhead festoon / amphitheater perimeter lighting towers (subtle, dignified)
    for (const [lx, ly, lz] of [[-9.2, 9.5, 4.5], [9.2, 9.5, 4.5], [0, 10.4, -3.5]] as const) {
      const pLight = new THREE.PointLight(
        new THREE.Color(hall.baseAmbientRgb[0] / 255, hall.baseAmbientRgb[1] / 255, hall.baseAmbientRgb[2] / 255),
        18,
        28,
        1.4,
      );
      pLight.position.set(lx, ly, lz);
      group.add(pLight);
      houseLights.push(pLight);
    }
  }

  return {
    hall,
    group,
    houseLights,
    washLights,
    fixtureGlowMats,
    dispose: () => {
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) (obj as THREE.Mesh).geometry.dispose();
        const m = (obj as THREE.Mesh).material;
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else if (m) m.dispose();
      });
      for (const tex of ownedTextures) tex.dispose();
    },
  };
}
