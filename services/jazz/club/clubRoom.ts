// Channel 8.9 Blue Lantern: the Art Deco club room the band plays in.
//
// The room itself is the shared model (clubKit.ts): the same walls, bandstand, bar and fittings Apex lets you walk into, in real metres. Its surfaces are drawn
// pictures at real size, its light is the light of its own fixtures, path-traced once (tools/club) and laid over it as a light map, and what the brass, the lacquer
// and the mirror reflect is the room itself. This file adds what moves or is repeated: chairs, patrons, bottles, stools, the mirror ball, fans, the neon name,
// lamp halos, haze.
//
// Cost rules (the band's audio render shares this machine's CPU): one draw call a surface; repeated props are InstancedMeshes; every lamp, sconce and bulb is
// drawn lit with its halo as additive Points, never a real light (their light on the room is in the bake).

import * as THREE from 'three';
import type { ClubVenueSpec } from './clubVenues';
import { buildClubKit, clubTints, CLUB_EMITTERS, CLUB_LM, type ClubKit, type ClubMat } from './clubKit';
import { mergeClubParts, clubChairGeometry, clubPatronGeometry, clubGeometries, loadClubBaked, loadClubSurface } from './clubKitMesh';
import { bandFrontTexture, glowTexture, smokeTexture } from './clubTextures';

export interface ClubRoom {
  spec: ClubVenueSpec;
  group: THREE.Group;
  /** The shared model this room was drawn from. */
  kit: ClubKit;
  bounds: { xHalf: number; zBack: number; zFront: number; height: number };
  /** Where patrons sit (world), for camera foregrounds and the clapping bob. */
  tableSpots: THREE.Vector3[];
  /** Centre of the bar counter (world) or null. */
  barCentre: THREE.Vector3 | null;
  /** Dance floor rectangle (x half-width, z from..to) or null. */
  dance: { xHalf: number; z0: number; z1: number } | null;
  /** What shiny things in this room reflect: the room itself, as baked (null if the bake is missing). Built on first use. */
  environment(renderer: THREE.WebGLRenderer): { texture: THREE.Texture; intensity: number } | null;
  /** Per-frame animation of the room's moving parts (mirror ball, fans, haze, bulbs, neon). */
  update(t: number, energy: number, camera: THREE.Camera, beat: number): void;
  /** Tint the neon sign and the bulbs with the stop's accent. */
  setAccent(hex: string): void;
  dispose(): void;
}

function std(color: number, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

// How much of each surface is metal, and how strongly it takes the room's reflection.
const METAL: Partial<Record<ClubMat, number>> = { brass: 1, mirror: 1, sunburst: 0.7, chevron: 0.25 };
// The drawn surfaces keep roughness in the blue of their normal picture (so two pictures a surface, not three), and a room's light is in its light map: the
// stage's flat fill lights (sky and key, there for the players) are left off the room, or every wall would be lit twice.
const NORMAL_CHUNK = THREE.ShaderChunk.normal_fragment_maps.replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 );\n\tmapN.z = sqrt( max( 0.0, 1.0 - dot( mapN.xy, mapN.xy ) ) );');
const LIGHTS_CHUNK = THREE.ShaderChunk.lights_fragment_begin.replace(/NUM_DIR_LIGHTS/g, '0').replace(/NUM_HEMI_LIGHTS/g, '0');
function surfaceMaterial(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness;\n#ifdef USE_NORMALMAP\n\troughnessFactor *= texture2D( normalMap, vNormalMapUv ).b;\n#endif')
      .replace('#include <normal_fragment_maps>', NORMAL_CHUNK).replace('#include <lights_fragment_begin>', LIGHTS_CHUNK);
  };
  m.customProgramCacheKey = () => 'clubSurface';
  return m;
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
  const kit = buildClubKit(spec), lay = kit.layout, B = lay.bounds, tints = clubTints(spec);
  const disposables: Array<{ dispose(): void }> = [];
  await yieldFn();

  // ── the room: the shared model, its drawn surfaces, its own light ───────────────────────────
  const names = (Object.keys(kit.mats) as ClubMat[]).filter((n) => kit.mats[n].idx.length);
  const [baked, ...drawn] = await Promise.all([loadClubBaked(spec.id, kit.hash), ...names.map((n) => (CLUB_EMITTERS.includes(n) ? null : loadClubSurface(n).catch(() => null)))]);
  const geos = clubGeometries(kit, baked?.rows ?? CLUB_LM);
  await yieldFn();
  const cove = new THREE.MeshBasicMaterial({ color: spec.cove, toneMapped: false });
  const amber = new THREE.MeshBasicMaterial({ color: 0xffb46a, toneMapped: false });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff0c8, toneMapped: false });
  const lanternMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(spec.blue).lerp(new THREE.Color(0xffffff), 0.45), toneMapped: false });
  disposables.push(cove, amber, bulbMat, lanternMat);
  const lit: Partial<Record<ClubMat, THREE.Material>> = { neon: cove, amber, bulb: bulbMat, lantern: lanternMat };
  names.forEach((name, i) => {
    const geo = geos[name]; if (!geo) return;
    let mat = lit[name];
    if (!mat) {
      const s = drawn[i], t = tints[name];
      const m = surfaceMaterial(new THREE.MeshStandardMaterial({ map: s?.a ?? null, normalMap: s?.n ?? null, roughness: s ? 1 : 0.6, metalness: METAL[name] ?? 0 }));
      m.color.setRGB(t[0], t[1], t[2], THREE.LinearSRGBColorSpace);
      if (baked) { m.lightMap = baked.light; m.lightMapIntensity = Math.PI * baked.lightRange; }
      mat = m; disposables.push(m);
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `club_${spec.id}_${name}`; mesh.receiveShadow = !lit[name]; mesh.matrixAutoUpdate = false;
    group.add(mesh); disposables.push(geo);
  });
  if (baked) disposables.push(baked.light, baked.env);
  await yieldFn();

  const warm = new THREE.Color(0xffa860);
  const glowPos: number[] = [], glowCol: number[] = [];
  for (const g of lay.glows) { glowPos.push(g.p[0], g.p[1], g.p[2]); glowCol.push(warm.r * g.k, warm.g * g.k, warm.b * g.k); }

  // ── neon sign (stop accent colour) ──────────────────────────────────────────────────────────
  const signTex = neonSignTexture(spec.name.replace(/^The /, ''));
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0x6aa0ff, toneMapped: false });
  disposables.push(signTex, signMat);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(lay.sign.w, lay.sign.w * 0.1875), signMat);
  sign.position.set(lay.sign.x, lay.sign.y, lay.sign.z); sign.rotation.y = lay.sign.ry;
  group.add(sign);

  // ── the bar's bottles and stools ────────────────────────────────────────────────────────────
  const mt = new THREE.Matrix4();
  let bottles: THREE.InstancedMesh | null = null;
  let stools: THREE.InstancedMesh | null = null;
  if (lay.bottles.length) {
    const bottleGeo = new THREE.LatheGeometry([
      [0, 0], [0.04, 0], [0.042, 0.02], [0.042, 0.19], [0.03, 0.23], [0.014, 0.26], [0.014, 0.31], [0, 0.31],
    ].map(([x, y]) => new THREE.Vector2(x, y)), 8);
    const bottleMat = new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.85, envMapIntensity: 1.4 });
    disposables.push(bottleGeo, bottleMat);
    bottles = new THREE.InstancedMesh(bottleGeo, bottleMat, lay.bottles.length);
    const glass = [0x6a3a10, 0x2a4a22, 0xb0b8c0, 0x7a1a14, 0x9a6a2a];
    lay.bottles.forEach((b, n) => {
      mt.makeScale(b.s, b.sy, b.s).setPosition(b.x, b.y, b.z);
      bottles!.setMatrixAt(n, mt); bottles!.setColorAt(n, new THREE.Color(glass[b.glass % glass.length]));
    });
    group.add(bottles);
  }
  if (lay.stools.length) {
    const stoolParts = [new THREE.CylinderGeometry(0.19, 0.18, 0.08, 14), new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6), new THREE.CylinderGeometry(0.2, 0.22, 0.03, 14)];
    stoolParts[0].translate(0, 0.76, 0);
    stoolParts[1].translate(0, 0.38, 0);
    stoolParts[2].translate(0, 0.015, 0);
    const stoolGeo = mergeClubParts(stoolParts.map((g) => { const ng = g.toNonIndexed(); g.dispose(); for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k); return ng; }));
    const stoolMat = std(0x5a1420, 0.5, 0.3, { envMapIntensity: 1.1 });
    disposables.push(stoolGeo, stoolMat);
    stools = new THREE.InstancedMesh(stoolGeo, stoolMat, lay.stools.length);
    lay.stools.forEach((s, k) => { mt.makeTranslation(s[0], s[1], s[2]); stools!.setMatrixAt(k, mt); });
    group.add(stools);
  }
  await yieldFn();

  // ── the house: chairs and the people in them ────────────────────────────────────────────────
  const chairGeo = clubChairGeometry();
  const chairMat = spec.seating === 'rows' ? std(spec.palette.velvet, 0.9) : std(0x120c0a, 0.35, 0.2, { envMapIntensity: 1.0 });
  const chairs = new THREE.InstancedMesh(chairGeo, chairMat, Math.max(1, lay.chairs.length));
  disposables.push(chairGeo, chairMat);
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0);
  lay.chairs.forEach((c, i) => {
    mt.compose(new THREE.Vector3(c.x, 0, c.z), q.setFromAxisAngle(up, c.ry), one);
    chairs.setMatrixAt(i, mt);
  });
  chairs.count = lay.chairs.length;
  group.add(chairs);

  const patronGeo = clubPatronGeometry();
  const patronMat = std(0xffffff, 0.75, 0.05);
  disposables.push(patronGeo, patronMat);
  const patrons = new THREE.InstancedMesh(patronGeo, patronMat, Math.max(1, lay.patrons.length));
  const clothes = [0x101014, 0x1a1418, 0x14161e, 0x2a1a20, 0x0e1416, 0x3a2a24, 0x241a3a, 0x3a1420];
  const patronBase: THREE.Matrix4[] = [];
  lay.patrons.forEach((p, i) => {
    mt.compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.ry), one.clone().multiplyScalar(p.scale));
    patronBase.push(mt.clone());
    patrons.setMatrixAt(i, mt);
    patrons.setColorAt(i, new THREE.Color(clothes[p.cloth % clothes.length]));
  });
  patrons.count = lay.patrons.length;
  group.add(patrons);
  await yieldFn();

  // ── what turns overhead ─────────────────────────────────────────────────────────────────────
  let mirrorBall: THREE.Mesh | null = null;
  const fans: THREE.Object3D[] = [];
  if (lay.mirrorBall) {
    const ballMat = new THREE.MeshStandardMaterial({ color: 0xd8dde6, metalness: 1, roughness: 0.08, flatShading: true, envMapIntensity: 1.8 });
    disposables.push(ballMat);
    mirrorBall = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 3), ballMat);
    mirrorBall.position.set(lay.mirrorBall[0], lay.mirrorBall[1], lay.mirrorBall[2]);
    group.add(mirrorBall);
  }
  if (lay.fans.length) {
    const fanMat = std(0x2a1a10, 0.5, 0.2);
    disposables.push(fanMat);
    for (const f of lay.fans) {
      const fan = new THREE.Group();
      for (let k = 0; k < 4; k++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.012, 0.12), fanMat);
        blade.position.x = 0.36;
        const arm = new THREE.Group();
        arm.rotation.y = (k / 4) * Math.PI * 2;
        arm.add(blade);
        fan.add(arm);
      }
      fan.position.set(f[0], f[1], f[2]);
      group.add(fan);
      fans.push(fan);
    }
  }

  // marquee bulbs round the proscenium: chasing Points
  const bulbPos: number[] = [];
  for (const p of lay.marquee) bulbPos.push(p[0], p[1], p[2]);
  const bulbs = bulbPos.length ? glowPoints(bulbPos, Array.from(new Float32Array(bulbPos.length)), 0.5) : null;
  if (bulbs) { group.add(bulbs); disposables.push(bulbs.geometry, bulbs.material as THREE.Material); }

  const glows = glowPoints(glowPos, glowCol, 0.9);
  group.add(glows);
  disposables.push(glows.geometry, glows.material as THREE.Material);

  // haze: soft smoke billboards drifting slowly, tinted by the blue
  const smokeMat = new THREE.MeshBasicMaterial({
    map: smokeTexture(), color: new THREE.Color(spec.blue).lerp(new THREE.Color(0xffffff), 0.35), transparent: true,
    opacity: 0.11, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  disposables.push(smokeMat);
  const smokeGeo = new THREE.PlaneGeometry(1, 1);
  disposables.push(smokeGeo);
  const smoke = lay.smoke.map((s) => {
    const mesh = new THREE.Mesh(smokeGeo, smokeMat);
    mesh.scale.set(s.s, s.s, 1);
    mesh.position.set(s.x, s.y, s.z);
    mesh.renderOrder = 5;
    group.add(mesh);
    return { mesh, ...s };
  });

  // band fronts for big band sections are placed by the cast; expose the texture through userData
  group.userData.bandFront = bandFrontTexture();

  const accent = new THREE.Color(0x6aa0ff);
  const tmpQ = new THREE.Quaternion();
  const bobM = new THREE.Matrix4();
  const bobP = new THREE.Vector3();
  const bobQ = new THREE.Quaternion();
  const bobS = new THREE.Vector3();
  let lastBob = -1;
  let envRT: THREE.WebGLRenderTarget | null = null;

  return {
    spec,
    group,
    kit,
    bounds: B,
    tableSpots: lay.tableSpots.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
    barCentre: lay.barCentre ? new THREE.Vector3(lay.barCentre[0], lay.barCentre[1], lay.barCentre[2]) : null,
    dance: lay.dance,
    environment(renderer) {
      if (!baked) return null;
      if (!envRT) { const pm = new THREE.PMREMGenerator(renderer); envRT = pm.fromEquirectangular(baked.env); pm.dispose(); }
      return { texture: envRT.texture, intensity: baked.envRange };
    },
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
      cove.color.set(spec.cove).multiplyScalar(0.85 + 0.2 * energy);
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
      envRT?.dispose();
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
