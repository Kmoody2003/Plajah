/**
 * creaturePreview.ts — Live Argilla Creature & Hybrid 3D Stage inside Character Rigger / Avatar Lab.
 *
 * Takes any `CodexEntry` produced by `promptToCharacter.ts` (Werewolf, Wolf, Vampire, Zombie, Troll,
 * Bear, Big Cat, Dragonkin, or any "<animal>-man / <animal>-woman / hybrid" blend), bakes its SDF
 * anatomy on CPU in ~100–250 ms (zero GPU compute stall), runs `finishCreature` to generate the full
 * 33-bone skinned mesh + live muscles + painted texture + fur map, and animates it live with
 * `CreatureMotion` (`idle`, `walk`, `run`, `signature`) + shell fur + real-time muscle bulging!
 */

import * as THREE from 'three';
import { BRICK_STRIDE, BRICK_VOXELS } from '../../../services/argilla/brickPool';
import { compileRecipe, primsNear, recipeDistance } from '../../../services/argilla/bake';
import type { ClayFieldSnapshot } from '../../../services/argilla/engine';
import { JOINTS, buildAnatomy, parentOf, type Anatomy, type JointName } from '../../../services/argilla/creature/anatomy';
import type { CodexEntry, SurfaceBrief } from '../../../services/argilla/creature/codex';
import { finishCreature, type CreatureModel } from '../../../services/argilla/creature/finish';
import { CreatureMotion, type ClipName } from '../../../services/argilla/creature/motion';

/**
 * Fast pure-CPU sparse brick SDF bake from an Argilla `Anatomy` recipe.
 * Uses `grid = 16` (`128³` virtual resolution) and evaluates exact SDF on every `stride = 2` lattice corner
 * (`5³ = 125` samples/brick vs `11³ = 1,331` — ~10× faster!) while keeping `64³` Surface Nets detail
 * so snouts, jaws, ears, necks, muscles, limbs, claws, and tails remain 100% solid and connected.
 */
export function bakeAnatomyToField(anatomy: Anatomy, grid = 16): ClayFieldSnapshot {
  const prims = compileRecipe(anatomy.parts);
  const res = grid * BRICK_VOXELS;
  const voxel = 2 / res;
  const cellSize = 2 / grid;
  const halfDiag = cellSize * Math.sqrt(3) * 0.5;
  const band = voxel * 5;
  const states = new Uint8Array(grid * grid * grid);
  const surfaceCells: number[] = [];
  const nearLists: ReturnType<typeof primsNear>[] = [];

  for (let cz = 0; cz < grid; cz++) {
    const wz = -1 + (cz + 0.5) * cellSize;
    for (let cy = 0; cy < grid; cy++) {
      const wy = -1 + (cy + 0.5) * cellSize;
      for (let cx = 0; cx < grid; cx++) {
        const wx = -1 + (cx + 0.5) * cellSize;
        const idx = cx + grid * (cy + grid * cz);
        const near = primsNear(prims, wx, wy, wz, halfDiag + band * 1.6);
        if (!near.length) {
          states[idx] = 0;
          continue;
        }
        const dCenter = recipeDistance(near, wx, wy, wz);
        if (dCenter < -(halfDiag + band)) {
          states[idx] = 1;
        } else if (dCenter <= halfDiag + band) {
          surfaceCells.push(idx);
          nearLists.push(near);
        }
      }
    }
  }

  const S = BRICK_STRIDE; // 11
  const count = S ** 3;
  const cells = new Uint32Array(surfaceCells);
  const values = new Float32Array(surfaceCells.length * count);
  for (let bi = 0; bi < surfaceCells.length; bi++) {
    const c = surfaceCells[bi];
    const cx = c % grid;
    const cy = Math.floor(c / grid) % grid;
    const cz = Math.floor(c / (grid * grid));
    const near = nearLists[bi];
    const base = bi * count;
    // 1. Evaluate exact SDF on stride-2 lattice points (lz, ly, lx in {1, 3, 5, 7, 9} plus border 0, 10 -> 6³ = 216 max,
    //    and skip 0/10 by clamping to 1/9 so only 5³ = 125 SDF evaluations per brick!)
    for (let lz = 1; lz <= 9; lz += 2) {
      const wz = -1 + ((cz * BRICK_VOXELS + lz - 1) / res) * 2;
      for (let ly = 1; ly <= 9; ly += 2) {
        const wy = -1 + ((cy * BRICK_VOXELS + ly - 1) / res) * 2;
        for (let lx = 1; lx <= 9; lx += 2) {
          const wx = -1 + ((cx * BRICK_VOXELS + lx - 1) / res) * 2;
          const d = recipeDistance(near, wx, wy, wz);
          values[base + lx + S * (ly + S * lz)] = Math.max(-band, Math.min(band, d));
        }
      }
    }
    // 2. Fast linear fill of intermediate even indices (for fieldSampler / normal lookups)
    for (let lz = 1; lz <= 9; lz += 2) {
      for (let ly = 1; ly <= 9; ly += 2) {
        for (let lx = 2; lx <= 8; lx += 2) {
          values[base + lx + S * (ly + S * lz)] = 0.5 * (values[base + (lx - 1) + S * (ly + S * lz)] + values[base + (lx + 1) + S * (ly + S * lz)]);
        }
      }
      for (let ly = 2; ly <= 8; ly += 2) {
        for (let lx = 1; lx <= 9; lx++) {
          values[base + lx + S * (ly + S * lz)] = 0.5 * (values[base + lx + S * ((ly - 1) + S * lz)] + values[base + lx + S * ((ly + 1) + S * lz)]);
        }
      }
    }
    for (let lz = 2; lz <= 8; lz += 2) {
      for (let ly = 1; ly <= 9; ly++) {
        for (let lx = 1; lx <= 9; lx++) {
          values[base + lx + S * (ly + S * lz)] = 0.5 * (values[base + lx + S * (ly + S * (lz - 1))] + values[base + lx + S * (ly + S * (lz + 1))]);
        }
      }
    }
    // Copy outer 1-voxel border from adjacent interior face
    for (let b = 0; b < S; b++) {
      for (let a = 0; a < S; a++) {
        const ca = Math.max(1, Math.min(9, a)), cb = Math.max(1, Math.min(9, b));
        values[base + 0 + S * (a + S * b)] = values[base + 1 + S * (ca + S * cb)];
        values[base + 10 + S * (a + S * b)] = values[base + 9 + S * (ca + S * cb)];
        values[base + a + S * (0 + S * b)] = values[base + ca + S * (1 + S * cb)];
        values[base + a + S * (10 + S * b)] = values[base + ca + S * (9 + S * cb)];
        values[base + a + S * (b + S * 0)] = values[base + ca + S * (cb + S * 1)];
        values[base + a + S * (b + S * 10)] = values[base + ca + S * (cb + S * 9)];
      }
    }
  }
  return { grid, band, states, cells, values };
}

function makeFurStrandTexture(): THREE.DataTexture {
  const S = 128;
  const data = new Uint8Array(S * S);
  const cells = 36;
  let seed = 11;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const jitter = Array.from({ length: cells * cells }, () => [rand(), rand(), 0.55 + rand() * 0.45] as const);
  const span = S / cells;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const gx = x / span, gy = y / span;
    const cx = Math.floor(gx), cy = Math.floor(gy);
    let best = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const ix = (cx + ox + cells) % cells, iy = (cy + oy + cells) % cells;
      const [jx, jy, tall] = jitter[ix + iy * cells];
      const d = Math.hypot(cx + ox + jx - gx, cy + oy + jy - gy);
      best = Math.max(best, tall * Math.max(0, 1 - d / 0.62));
    }
    data[x + y * S] = Math.round(best * 255);
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface CreatureBuildStats {
  name: string;
  vertices: number;
  triangles: number;
  bones: number;
  muscles: number;
  furShells: number;
  buildMs: number;
}

export class CreaturePreviewStage {
  readonly root = new THREE.Group();
  private container = new THREE.Group();
  private model: CreatureModel | null = null;
  private motion: CreatureMotion | null = null;
  private bones = new Map<JointName, THREE.Bone>();
  private meshes: THREE.SkinnedMesh[] = [];
  private geometry: THREE.BufferGeometry | null = null;
  private texture: THREE.DataTexture | null = null;
  private bulge: Float32Array | null = null;
  private bulgeAttr: THREE.BufferAttribute | null = null;
  private muscleSpring = new Float32Array(0);
  private muscleVel = new Float32Array(0);
  private strands = makeFurStrandTexture();
  private clock = 0;
  private uniforms = {
    uGust: { value: new THREE.Vector3() },
    uBristle: { value: 0 },
    uStrands: { value: this.strands as THREE.Texture },
    uStrandScale: { value: 20 },
  };
  activeEntry: CodexEntry | null = null;
  lastStats: CreatureBuildStats | null = null;

  constructor(scene: THREE.Scene) {
    this.root.name = 'argilla-creature-stage';
    this.root.visible = false;
    this.root.add(this.container);
    scene.add(this.root);
  }

  get active(): boolean {
    return this.root.visible && !!this.model;
  }

  /** Build, skin, paint, and mount a live Argilla Creature / Hybrid right onto the turntable. */
  showCreature(entry: CodexEntry, opts: { heightMeters?: number; eyeColor?: string; furShells?: number } = {}): CreatureBuildStats {
    const t0 = performance.now();
    this.clear();
    const anatomy = buildAnatomy(entry.tune);
    const field = bakeAnatomyToField(anatomy, 16);
    const model = finishCreature(field, anatomy, entry.surface, {
      stride: 2,
      textureSize: 512,
      normalSize: 0,
    });
    this.model = model;
    this.activeEntry = entry;
    this.motion = new CreatureMotion(model.anatomy, entry.motion);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(model.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(model.normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(model.uvs, 2));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(model.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(model.skinWeight, 4));
    geo.setAttribute('aFur', new THREE.BufferAttribute(model.furLength, 1));
    geo.setAttribute('aFurDir', new THREE.BufferAttribute(model.furDir, 3));
    this.bulge = new Float32Array(model.positions.length / 3);
    this.bulgeAttr = new THREE.BufferAttribute(this.bulge, 1);
    this.bulgeAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aBulge', this.bulgeAttr);
    geo.setIndex(new THREE.BufferAttribute(model.indices, 1));
    this.geometry = geo;

    const tex = new THREE.DataTexture(model.texture, model.textureSize, model.textureSize, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.texture = tex;

    // Build 33-bone hierarchy matching Argilla's JOINTS order
    this.bones.clear();
    const boneList: THREE.Bone[] = [];
    for (const name of JOINTS) {
      const bone = new THREE.Bone();
      bone.name = name;
      this.bones.set(name, bone);
      boneList.push(bone);
    }
    for (const name of JOINTS) {
      const bone = this.bones.get(name)!;
      const pName = parentOf(name);
      const at = model.anatomy.byName[name].at;
      if (pName) {
        const pAt = model.anatomy.byName[pName].at;
        bone.position.set(at[0] - pAt[0], at[1] - pAt[1], at[2] - pAt[2]);
        this.bones.get(pName)!.add(bone);
      } else {
        bone.position.set(at[0], at[1], at[2]);
      }
    }
    const rootBone = this.bones.get('hips')!;
    this.container.add(rootBone);
    rootBone.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(boneList);

    // Base skin/hide/scale mesh + lightweight shell fur layers when covered in fur
    const shells = model.furReach > 0.004 ? (opts.furShells ?? 8) : 0;
    for (let layer = 0; layer <= shells; layer++) {
      const mat = this.buildMaterial(entry.surface, layer, Math.max(1, shells));
      const mesh = new THREE.SkinnedMesh(geo, mat);
      mesh.name = layer === 0 ? `creature:${entry.id}` : `creature:${entry.id}:fur_${layer}`;
      mesh.castShadow = layer === 0;
      mesh.receiveShadow = layer === 0;
      mesh.frustumCulled = false;
      mesh.bind(skeleton);
      this.container.add(mesh);
      this.meshes.push(mesh);
    }

    // Glowing expressive eyes seated directly inside the sculpted eye sockets on the `head` bone
    const headBone = this.bones.get('head');
    if (headBone) {
      const h = model.anatomy.byName.head;
      const bulk = 0.72 + entry.tune.mass * 0.56;
      const r = h.radius / Math.max(0.75, bulk);
      const eyeMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(opts.eyeColor ?? '#e6a82e'),
        emissive: new THREE.Color(opts.eyeColor ?? '#e6a82e'),
        emissiveIntensity: 0.55,
        roughness: 0.12,
        clearcoat: 1,
      });
      const eyeGeo = new THREE.SphereGeometry(Math.max(0.012, r * 0.10), 14, 10);
      for (const sgn of [-1, 1]) {
        const em = new THREE.Mesh(eyeGeo, eyeMat);
        em.name = sgn < 0 ? 'creatureEyeR' : 'creatureEyeL';
        em.position.set(sgn * r * 0.36, r * 0.08, r * 0.72);
        headBone.add(em);
      }
    }

    // Scale Argilla's -1..1 normalized clay space cleanly onto Avatar Lab's metre-scale turntable (feet at y = 0),
    // accounting for the idle pose's resting hip drop so crouched/stalking hybrids never clip below the floor!
    let minY = Infinity, maxY = -Infinity;
    for (let i = 1; i < model.positions.length; i += 3) {
      const y = model.positions[i];
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const idle0 = this.motion.evaluate({ clip: 'idle', t: 0, arousal: 0.2 });
    const idleDrop = Math.min(0, idle0.hipsOffset.y);
    const spanY = Math.max(0.4, maxY - minY);
    const targetH = opts.heightMeters ?? (entry.tune.quadruped > 0.5 ? 1.15 : 1.92);
    const scale = targetH / spanY;
    this.container.scale.setScalar(scale);
    this.container.position.set(0, -(minY + idleDrop) * scale, 0);

    this.muscleSpring = new Float32Array(model.muscles.length);
    this.muscleVel = new Float32Array(model.muscles.length);
    this.clock = 0;
    this.root.visible = true;

    const stats: CreatureBuildStats = {
      name: entry.name,
      vertices: model.stats.vertices,
      triangles: model.stats.triangles,
      bones: JOINTS.length,
      muscles: model.muscles.length,
      furShells: shells,
      buildMs: Math.round(performance.now() - t0),
    };
    this.lastStats = stats;
    return stats;
  }

  private buildMaterial(surface: SurfaceBrief, layer: number, count: number): THREE.MeshStandardMaterial {
    const shell = layer / Math.max(1, count);
    const material = new THREE.MeshStandardMaterial({
      map: this.texture,
      roughness: surface.roughness,
      metalness: surface.covering === 'scales' ? 0.14 : 0.02,
      side: THREE.FrontSide,
    });
    const u = this.uniforms;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uShell = { value: shell };
      shader.uniforms.uGust = u.uGust;
      shader.uniforms.uBristle = u.uBristle;
      shader.uniforms.uStrands = u.uStrands;
      shader.uniforms.uStrandScale = u.uStrandScale;
      shader.vertexShader = `attribute float aBulge; attribute float aFur; attribute vec3 aFurDir;
        uniform float uShell; uniform vec3 uGust; uniform float uBristle; varying float vFur; varying vec2 vStrandUv;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec3 shellDir = normalize(objectNormal * (1.0 + uBristle) + aFurDir * uShell * 1.15);
          float shellLen = aFur * (1.0 + uBristle * 0.35);
          vec3 bend = (aFurDir * 0.25 + uGust * 0.45 + vec3(0.0, -0.28, 0.0)) * uShell * uShell;
          transformed += objectNormal * aBulge + (shellDir + bend) * shellLen * uShell;
          vFur = aFur; vStrandUv = uv;`);
      if (layer > 0) {
        shader.fragmentShader = `uniform sampler2D uStrands; uniform float uStrandScale; uniform float uShell; varying float vFur; varying vec2 vStrandUv;\n${shader.fragmentShader}`
          .replace('#include <map_fragment>', `#include <map_fragment>
            if (vFur < 0.0015) discard;
            float strand = texture2D(uStrands, vStrandUv * uStrandScale).r;
            if (strand < uShell * 0.94 + 0.07) discard;
            diffuseColor.rgb *= mix(0.42, 1.06, uShell);`);
      }
    };
    material.customProgramCacheKey = () => `avatarlab-creature-${layer > 0 ? 'shell' : 'skin'}`;
    return material;
  }

  /** Step procedural Argilla gait/signature motion + live muscle bulge deformation every frame. */
  update(dt: number, motionMode: 'still' | 'walk' | 'run' | 'jump', arousal = 0.25, lookAt?: THREE.Vector3): void {
    if (!this.active || !this.motion || !this.model || !this.bulge || !this.bulgeAttr) return;
    this.clock += dt;
    const clip: ClipName =
      motionMode === 'walk' ? 'walk'
        : motionMode === 'run' ? 'run'
          : motionMode === 'jump' ? 'signature'
            : 'idle';
    const pose = this.motion.evaluate({
      clip,
      t: this.clock,
      look: lookAt ? this.container.worldToLocal(lookAt.clone()) : null,
      lookAmount: motionMode === 'still' ? 0.45 : 0.2,
      arousal,
    });

    // Write bone rotations & root offset
    for (let i = 0; i < JOINTS.length; i++) {
      const name = JOINTS[i];
      const bone = this.bones.get(name);
      if (!bone) continue;
      const o = i * 4;
      bone.quaternion.set(pose.rotations[o], pose.rotations[o + 1], pose.rotations[o + 2], pose.rotations[o + 3]);
    }
    const hips = this.bones.get('hips');
    if (hips) {
      const restH = this.model.anatomy.byName.hips.at;
      hips.position.set(restH[0] + pose.hipsOffset.x, restH[1] + pose.hipsOffset.y, restH[2] + pose.hipsOffset.z);
    }

    // Spring-damped live muscle bulge deformation
    this.bulge.fill(0);
    for (let mi = 0; mi < this.model.muscles.length; mi++) {
      const target = pose.muscles[mi] ?? 0;
      const acc = (target - this.muscleSpring[mi]) * 140 - this.muscleVel[mi] * 16;
      this.muscleVel[mi] += acc * dt;
      this.muscleSpring[mi] = Math.max(0, this.muscleSpring[mi] + this.muscleVel[mi] * dt);
      const gain = this.muscleSpring[mi] * 0.022;
      if (gain < 1e-4) continue;
      const m = this.model.muscles[mi];
      for (let k = 0; k < m.verts.length; k++) {
        this.bulge[m.verts[k]] += m.amounts[k] * gain;
      }
    }
    this.bulgeAttr.needsUpdate = true;
    this.uniforms.uGust.value.lerp(pose.drag, Math.min(1, dt * 8));
    this.uniforms.uBristle.value = Math.max(0, Math.min(1, arousal * 0.85));
  }

  setVisible(on: boolean): void {
    this.root.visible = on && !!this.model;
  }

  clear(): void {
    for (const m of this.meshes) {
      (m.material as THREE.Material).dispose();
    }
    this.meshes = [];
    this.geometry?.dispose();
    this.geometry = null;
    this.texture?.dispose();
    this.texture = null;
    this.container.clear();
    this.bones.clear();
    this.model = null;
    this.motion = null;
    this.bulge = null;
    this.bulgeAttr = null;
    this.activeEntry = null;
    this.lastStats = null;
    this.root.visible = false;
  }
}
