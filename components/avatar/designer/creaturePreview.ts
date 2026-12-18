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
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BRICK_STRIDE, BRICK_VOXELS } from '../../../services/argilla/brickPool';
import { compileRecipe, primsNear, recipeDistance } from '../../../services/argilla/bake';
import type { ClayFieldSnapshot } from '../../../services/argilla/engine';
import { JOINTS, buildAnatomy, parentOf, type Anatomy, type JointName } from '../../../services/argilla/creature/anatomy';
import type { CodexEntry, SurfaceBrief } from '../../../services/argilla/creature/codex';
import { finishCreature, type CreatureModel } from '../../../services/argilla/creature/finish';
import { CreatureMotion, type ClipName } from '../../../services/argilla/creature/motion';
import { buildAnimalAnatomy } from '../../../services/argilla/creature/animalAnatomy';
import {
  buildVertebrateAnimal,
  poseVertebrateAnimal,
  QUAD_JOINTS,
  type BuiltVertebrateAnimal,
} from '../../../services/argilla/creature/vertebrateQuadruped';
import {
  autoRigQuadrupedGlb,
  poseAutoRiggedAnimal,
  AUTO_QUAD_BONES,
  type AutoRiggedAnimal,
} from '../../../playkit/avatar/animalAutoRig';
import {
  AnimalMocapPlayer,
  loadAnimalMocapBundle,
  mapMotionBarToAction,
  type AnimalActionId,
} from '../../../playkit/avatar/animalMocap';
import {
  buildAnimalFurAndHair,
  type AnimalFurHairRig,
} from '../../../playkit/avatar/animalFurHair';
import { InternalAnatomyRig } from '../../../playkit/avatar/internalAnatomy';
import {
  createInitialAnimalPhysiology,
  stepAnimalPhysiology,
  type AnimalBaseSpec,
  type AnimalPhysiologyLiveState,
} from '../../../playkit/character/animalLibrary';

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
  groomCards?: number;
  buildMs: number;
}

export class CreaturePreviewStage {
  readonly root = new THREE.Group();
  private container = new THREE.Group();
  private model: CreatureModel | null = null;
  private vertebrate: BuiltVertebrateAnimal | null = null;
  private autoRigged: AutoRiggedAnimal | null = null;
  private furHair: AnimalFurHairRig | null = null;
  readonly mocapPlayer = new AnimalMocapPlayer();
  private explicitAnimalAction: AnimalActionId | null = null;
  private furEnabled = true;
  private groomEnabled = true;
  private furLengthScale = 1.0;
  private glbCache = new Map<string, THREE.Object3D>();
  private glbLoader = new GLTFLoader();
  private loadSeq = 0;
  private readyPromise: Promise<CreatureBuildStats | null> = Promise.resolve(null);
  private motion: CreatureMotion | null = null;
  private bones = new Map<JointName, THREE.Bone>();
  private skeleton: THREE.Skeleton | null = null;
  private meshes: THREE.SkinnedMesh[] = [];
  private geometry: THREE.BufferGeometry | null = null;
  private texture: THREE.DataTexture | null = null;
  private worldScale = 1;
  private worldYOff = 0;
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
    uBlood: { value: 0 },
    uPulse: { value: 0 },
  };
  readonly organs = new InternalAnatomyRig();
  private xrayAmount = 0;
  private synthHeartPhase = 0;
  private synthBreathPhase = 0;
  activeEntry: CodexEntry | null = null;
  activeAnimal: AnimalBaseSpec | null = null;
  animalPhysiology: AnimalPhysiologyLiveState | null = null;
  lastStats: CreatureBuildStats | null = null;

  constructor(scene: THREE.Scene) {
    this.root.name = 'argilla-creature-stage';
    this.root.visible = false;
    this.root.add(this.container);
    scene.add(this.root);
    // Preload the 529 KB CC0 quadruped mocap library once in the background so every gait switch is instant!
    if (typeof window !== 'undefined') void loadAnimalMocapBundle();
  }

  get active(): boolean {
    return this.root.visible && (!!this.model || !!this.vertebrate || !!this.autoRigged || !!this.activeAnimal);
  }

  /** Set a specific CC0 animal mocap action ('trot', 'prowl', 'graze', 'play-bow', 'sit', 'shake-off', 'kick', 'howl'), or null to track the bottom bar. */
  setAnimalAction(action: AnimalActionId | null): void {
    this.explicitAnimalAction = action;
    if (action) this.mocapPlayer.setAction(action);
  }

  getAnimalAction(motionMode: 'still' | 'walk' | 'run' | 'jump' = 'still'): AnimalActionId {
    return mapMotionBarToAction(motionMode, this.explicitAnimalAction);
  }

  setAnimalSpeed(speed: number): void {
    this.mocapPlayer.speedMultiplier = Math.max(0.35, Math.min(2.0, speed));
  }

  getAnimalSpeed(): number {
    return this.mocapPlayer.speedMultiplier;
  }

  setAnimalFurEnabled(on: boolean): void {
    this.furEnabled = on;
    this.furHair?.setFurEnabled(on);
  }

  setAnimalGroomEnabled(on: boolean): void {
    this.groomEnabled = on;
    this.furHair?.setGroomEnabled(on);
  }

  setAnimalFurLengthScale(scale: number): void {
    this.furLengthScale = Math.max(0.25, Math.min(2.2, scale));
    this.furHair?.setFurLengthScale(this.furLengthScale);
  }

  getAnimalFurState(): { furEnabled: boolean; groomEnabled: boolean; furLengthScale: number; shellCount: number; groomCards: number } {
    return {
      furEnabled: this.furEnabled,
      groomEnabled: this.groomEnabled,
      furLengthScale: this.furLengthScale,
      shellCount: this.furHair?.shellCount ?? 0,
      groomCards: this.furHair?.groomCardCount ?? 0,
    };
  }

  /** Resolves once the currently requested CC0 animal GLB has finished loading and auto-rigging. */
  whenAnimalReady(): Promise<CreatureBuildStats | null> {
    return this.readyPromise;
  }

  private mountAutoRiggedAnimal(spec: AnimalBaseSpec, gltfScene: THREE.Object3D): CreatureBuildStats {
    this.clearStageMeshesOnly();
    this.root.remove(this.container);
    this.container = new THREE.Group();
    this.container.name = `animal-glb-container:${spec.id}`;
    this.root.add(this.container);

    const built = autoRigQuadrupedGlb(gltfScene, spec);
    this.autoRigged = built;
    this.activeEntry = spec.entry;
    this.activeAnimal = spec;
    this.animalPhysiology = createInitialAnimalPhysiology(spec);
    this.geometry = built.geometry;
    this.skeleton = built.skeleton;

    const rootBone = built.bones.get('hips')!;
    this.container.add(rootBone);
    this.container.add(built.mesh);

    // Build and mount Plajah volumetric shell fur + AAA Marschner/Kajiya-Kay hair cards (hairEngine.ts)!
    this.furHair = buildAnimalFurAndHair(built);
    this.furHair.setFurEnabled(this.furEnabled);
    this.furHair.setGroomEnabled(this.groomEnabled);
    this.furHair.setFurLengthScale(this.furLengthScale);
    this.container.add(this.furHair.shellGroup);

    this.root.updateMatrixWorld(true);
    built.skeleton.computeBoneTexture();
    built.skeleton.update();
    this.meshes = [built.mesh];
    this.mocapPlayer.reset(this.explicitAnimalAction ?? 'idle');

    // Mount all 6 live beating/breathing 3D internal organs strictly inside the real sculpted ribcage cavity!
    this.organs.buildForAnimal(
      built.bones as unknown as Map<string, THREE.Bone>,
      built.landmarks.organUnit,
      spec.physiology.isRuminant,
    );

    this.clock = 0;
    this.root.visible = true;
    if (this.xrayAmount > 0.02) {
      this.setXRayCutaway(this.xrayAmount);
    }

    const stats: CreatureBuildStats = {
      name: spec.name,
      vertices: built.vertices,
      triangles: built.triangles,
      bones: AUTO_QUAD_BONES.length,
      muscles: 24,
      furShells: this.furHair.shellCount,
      groomCards: this.furHair.groomCardCount,
      buildMs: built.buildMs,
    };
    this.lastStats = stats;
    return stats;
  }

  private mountProceduralFallbackAnimal(spec: AnimalBaseSpec): CreatureBuildStats {
    this.clearStageMeshesOnly();
    this.root.remove(this.container);
    this.container = new THREE.Group();
    this.container.name = `vertebrate-container:${spec.id}`;
    this.root.add(this.container);

    const built = buildVertebrateAnimal(spec, 90);
    this.vertebrate = built;
    this.activeEntry = spec.entry;
    this.activeAnimal = spec;
    this.animalPhysiology = createInitialAnimalPhysiology(spec);
    this.geometry = built.geometry;
    this.skeleton = built.skeleton;

    const rootBone = built.bones.get('hips')!;
    this.container.add(rootBone);
    this.container.add(built.mesh);
    this.root.updateMatrixWorld(true);
    built.skeleton.computeBoneTexture();
    built.skeleton.update();
    this.meshes = [built.mesh];

    const chestRadius = built.blueprint.withersH * built.blueprint.chestWidthRatio * 0.92;
    this.organs.buildForAnimal(built.bones as unknown as Map<string, THREE.Bone>, chestRadius, spec.physiology.isRuminant);

    this.clock = 0;
    this.root.visible = true;
    if (this.xrayAmount > 0.02) {
      this.setXRayCutaway(this.xrayAmount);
    }

    const stats: CreatureBuildStats = {
      name: spec.name,
      vertices: built.vertices,
      triangles: built.triangles,
      bones: QUAD_JOINTS.length,
      muscles: 28,
      furShells: built.windHair.length,
      buildMs: built.buildMs,
    };
    this.lastStats = stats;
    void buildAnimalAnatomy;
    return stats;
  }

  /**
   * Load, auto-rig, and stage a real CC0 sculpted 3D animal base mesh (`/games/apex/avatar/animals/<id>.glb`),
   * caching parsed meshes in memory for instant subsequent switching and falling back cleanly offline/in Node tests.
   */
  showAnimal(spec: AnimalBaseSpec, onReady?: (stats: CreatureBuildStats) => void): CreatureBuildStats {
    const seq = ++this.loadSeq;

    // Fast path: cached CC0 GLB in memory -> instant synchronous auto-rig & mount!
    const cached = this.glbCache.get(spec.id);
    if (cached) {
      const stats = this.mountAutoRiggedAnimal(spec, cached);
      this.readyPromise = Promise.resolve(stats);
      onReady?.(stats);
      return stats;
    }

    // Browser path: fetch real sculpted CC0 GLB asynchronously (zero procedural flash, race-free!)
    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      this.clearStageMeshesOnly();
      this.activeAnimal = spec;
      this.activeEntry = spec.entry;
      this.animalPhysiology = createInitialAnimalPhysiology(spec);
      this.root.visible = true;

      const url = `/games/apex/avatar/animals/${encodeURIComponent(spec.id)}.glb`;
      const pendingStats: CreatureBuildStats = {
        name: spec.name,
        vertices: 0,
        triangles: 0,
        bones: AUTO_QUAD_BONES.length,
        muscles: 24,
        furShells: 0,
        buildMs: 0,
      };
      this.lastStats = pendingStats;

      this.readyPromise = new Promise<CreatureBuildStats | null>((resolve) => {
        this.glbLoader.load(
          url,
          (gltf) => {
            if (seq !== this.loadSeq) {
              resolve(null);
              return;
            }
            this.glbCache.set(spec.id, gltf.scene);
            const stats = this.mountAutoRiggedAnimal(spec, gltf.scene);
            onReady?.(stats);
            resolve(stats);
          },
          undefined,
          (err) => {
            if (seq !== this.loadSeq) {
              resolve(null);
              return;
            }
            console.warn(`[creaturePreview] CC0 GLB fetch failed for ${spec.id}, using procedural fallback:`, err);
            const stats = this.mountProceduralFallbackAnimal(spec);
            onReady?.(stats);
            resolve(stats);
          },
        );
      });
      return pendingStats;
    }

    // Headless Node test path: synchronous procedural fallback
    const stats = this.mountProceduralFallbackAnimal(spec);
    this.readyPromise = Promise.resolve(stats);
    onReady?.(stats);
    return stats;
  }

  /** Build, skin, paint, and mount a live Argilla Creature / Hybrid / Animal right onto the turntable. */
  showCreature(
    entry: CodexEntry,
    opts: {
      heightMeters?: number;
      eyeColor?: string;
      furShells?: number;
      customAnatomy?: Anatomy;
      animalSpec?: AnimalBaseSpec | null;
    } = {},
  ): CreatureBuildStats {
    const t0 = performance.now();
    this.clear();
    // Always keep container strictly at identity (pos=0, scale=1) by baking world metre scale & floor lift
    // directly into vertex positions, bone offsets & fur length — eliminates all Three.js SkinnedMesh
    // attached bindMatrix vs boneInverse drift across animal switches and X-Ray toggles!
    this.root.remove(this.container);
    this.container = new THREE.Group();
    this.container.name = `animal-container:${entry.id}`;
    this.root.add(this.container);
    this.container.updateMatrixWorld(true);

    const anatomy = opts.customAnatomy ?? buildAnatomy(entry.tune);
    const field = bakeAnatomyToField(anatomy, 16);
    const model = finishCreature(field, anatomy, entry.surface, {
      stride: 2,
      textureSize: 512,
      normalSize: 0,
    });
    this.model = model;
    this.activeEntry = entry;
    this.activeAnimal = opts.animalSpec ?? null;
    this.animalPhysiology = this.activeAnimal ? createInitialAnimalPhysiology(this.activeAnimal) : null;
    this.motion = new CreatureMotion(model.anatomy, entry.motion);

    // Compute exact metre-scale transform BEFORE building geometry & skeleton (feet on y = 0, crown at targetH)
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
    const yOff = -(minY + idleDrop) * scale;
    this.worldScale = scale;
    this.worldYOff = yOff;

    // Bake real world-metre coordinates & fur length directly into BufferGeometry
    const worldPositions = new Float32Array(model.positions.length);
    for (let i = 0; i < model.positions.length; i += 3) {
      worldPositions[i] = model.positions[i] * scale;
      worldPositions[i + 1] = model.positions[i + 1] * scale + yOff;
      worldPositions[i + 2] = model.positions[i + 2] * scale;
    }
    const worldFurLen = new Float32Array(model.furLength.length);
    for (let i = 0; i < model.furLength.length; i++) {
      worldFurLen[i] = model.furLength[i] * scale;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(worldPositions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(model.normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(model.uvs, 2));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(model.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(model.skinWeight, 4));
    geo.setAttribute('aFur', new THREE.BufferAttribute(worldFurLen, 1));
    geo.setAttribute('aFurDir', new THREE.BufferAttribute(model.furDir, 3));
    this.bulge = new Float32Array(worldPositions.length / 3);
    this.bulgeAttr = new THREE.BufferAttribute(this.bulge, 1);
    this.bulgeAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aBulge', this.bulgeAttr);
    geo.setIndex(new THREE.BufferAttribute(model.indices, 1));
    this.geometry = geo;

    const tex = new THREE.DataTexture(model.texture, model.textureSize, model.textureSize, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.texture = tex;

    // Build 33-bone hierarchy directly in world metres (matching worldPositions 1:1!)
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
        bone.position.set((at[0] - pAt[0]) * scale, (at[1] - pAt[1]) * scale, (at[2] - pAt[2]) * scale);
        this.bones.get(pName)!.add(bone);
      } else {
        bone.position.set(at[0] * scale, at[1] * scale + yOff, at[2] * scale);
      }
    }
    const rootBone = this.bones.get('hips')!;
    this.container.add(rootBone);
    this.root.updateMatrixWorld(true);
    const boneInverses: THREE.Matrix4[] = JOINTS.map((name) => {
      const at = model.anatomy.byName[name].at;
      return new THREE.Matrix4().makeTranslation(-at[0] * scale, -(at[1] * scale + yOff), -at[2] * scale);
    });
    const skeleton = new THREE.Skeleton(boneList, boneInverses);
    skeleton.computeBoneTexture();
    skeleton.update();
    this.skeleton = skeleton;

    // Base skin/hide/scale mesh + lightweight shell fur layers when covered in fur
    const shells = model.furReach > 0.004 ? (opts.furShells ?? 8) : 0;
    const identity = new THREE.Matrix4();
    for (let layer = 0; layer <= shells; layer++) {
      const mat = this.buildMaterial(entry.surface, layer, Math.max(1, shells));
      const mesh = new THREE.SkinnedMesh(geo, mat);
      mesh.name = layer === 0 ? `creature:${entry.id}` : `creature:${entry.id}:fur_${layer}`;
      mesh.bindMode = THREE.DetachedBindMode;
      mesh.castShadow = layer === 0;
      mesh.receiveShadow = layer === 0;
      mesh.frustumCulled = false;
      this.container.add(mesh);
      mesh.bind(skeleton, identity);
      this.meshes.push(mesh);
    }

    // Glowing expressive eyes seated directly inside the sculpted eye sockets on the `head` bone (in world metres!)
    const headBone = this.bones.get('head');
    if (headBone) {
      const h = model.anatomy.byName.head;
      const bulk = 0.72 + entry.tune.mass * 0.56;
      const r = (h.radius / Math.max(0.75, bulk)) * scale;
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

    // Mount real 3D internal organs (beating Heart, breathing Lungs, Liver, Rumen/Stomach, Ribcage) inside the skeleton in world metres!
    const chestRadius = (model.anatomy.byName.chest?.radius ?? 0.14) * scale;
    const isRuminant = this.activeAnimal?.physiology.isRuminant ?? false;
    this.organs.buildForAnimal(this.bones, chestRadius * 0.85, isRuminant);

    this.muscleSpring = new Float32Array(model.muscles.length);
    this.muscleVel = new Float32Array(model.muscles.length);
    this.clock = 0;
    this.root.visible = true;
    if (this.xrayAmount > 0.02) {
      this.setXRayCutaway(this.xrayAmount);
    }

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
      shader.uniforms.uBlood = u.uBlood;
      shader.uniforms.uPulse = u.uPulse;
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
      } else {
        shader.fragmentShader = `uniform float uBlood; uniform float uPulse;\n${shader.fragmentShader}`
          .replace('#include <map_fragment>', `#include <map_fragment>
            float flush = clamp(uBlood * (0.85 + uPulse * 0.28), 0.0, 0.65);
            vec3 hemo = vec3(0.86, 0.20, 0.16);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, hemo, 0.42), flush);`);
      }
    };
    material.customProgramCacheKey = () => `avatarlab-creature-${layer > 0 ? 'shell' : 'skin-v2'}`;
    return material;
  }

  /** Toggle translucent X-Ray Anatomy Cutaway to inspect the animal's beating Heart, Lungs, Rumen/Stomach & Ribcage! */
  setXRayCutaway(amount: number): void {
    const amt = Math.max(0, Math.min(0.90, amount));
    this.xrayAmount = amt;
    const on = amt > 0.02;
    this.organs.setVisible(on);
    this.furHair?.setXRayAmount(amt);
    const shellOpacity = on ? Math.max(0.14, 1 - amt * 0.86) : 1;
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      const mat = m.material as THREE.MeshStandardMaterial;
      const isFurShell = i > 0;
      if (on) {
        mat.transparent = true;
        mat.opacity = isFurShell ? Math.max(0.08, shellOpacity * 0.65) : shellOpacity;
        mat.depthWrite = false;
        m.visible = !isFurShell || amt < 0.55;
        m.renderOrder = isFurShell ? 3 : 2;
      } else {
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
        m.visible = true;
        m.renderOrder = 0;
      }
      mat.needsUpdate = true;
    }
  }

  /** Step real CC0 auto-rigged animal OR procedural Argilla gait motion + live physiology, blood perfusion & fur wind. */
  update(dt: number, motionMode: 'still' | 'walk' | 'run' | 'jump', arousal = 0.25, lookAt?: THREE.Vector3, windVec?: THREE.Vector3): void {
    if (!this.active) return;
    if (this.autoRigged && this.activeAnimal) {
      this.clock += dt;
      const targetAction = mapMotionBarToAction(motionMode, this.explicitAnimalAction);
      const effPhysMode: 'still' | 'walk' | 'run' | 'jump' =
        targetAction === 'run' ? 'run'
          : targetAction === 'jump' || targetAction === 'kick' ? 'jump'
            : targetAction === 'walk' || targetAction === 'trot' || targetAction === 'prowl' ? 'walk'
              : 'still';
      let lungInflation = 0.5;
      if (this.animalPhysiology) {
        this.animalPhysiology = stepAnimalPhysiology(this.animalPhysiology, this.activeAnimal, dt, effPhysMode, arousal);
        lungInflation = this.animalPhysiology.lungInflation;
        this.organs.update({
          heartBeatSpike: this.animalPhysiology.heartBeatSpike,
          lungInflation: this.animalPhysiology.lungInflation,
          bloodPerfusion: this.animalPhysiology.bloodPerfusion,
        });
        this.autoRigged.uniforms.uBlood.value = this.animalPhysiology.bloodPerfusion * this.activeAnimal.physiology.skinBloodFlush;
        this.autoRigged.uniforms.uPulse.value = this.animalPhysiology.heartBeatSpike;
      }
      const usedMocap = this.mocapPlayer.update(
        this.autoRigged,
        dt,
        targetAction,
        arousal,
        lungInflation,
        lookAt,
        windVec,
      );
      if (!usedMocap) {
        poseAutoRiggedAnimal(this.autoRigged, this.clock, motionMode, arousal, lungInflation, lookAt, windVec);
      }
      const runSpeed01 =
        targetAction === 'run' ? 1.0
          : targetAction === 'trot' ? 0.65
            : targetAction === 'walk' || targetAction === 'prowl' ? 0.30
              : targetAction === 'jump' || targetAction === 'shake-off' ? 0.85
                : 0.0;
      this.furHair?.update(dt, windVec ?? new THREE.Vector3(), runSpeed01, arousal);
      this.container.updateMatrixWorld(true);
      this.autoRigged.skeleton.update();
      return;
    }
    if (this.vertebrate && this.activeAnimal) {
      this.clock += dt;
      poseVertebrateAnimal(this.vertebrate, this.clock, motionMode, arousal, lookAt, windVec);
      this.container.updateMatrixWorld(true);
      this.vertebrate.skeleton.update();
      if (this.animalPhysiology) {
        this.animalPhysiology = stepAnimalPhysiology(this.animalPhysiology, this.activeAnimal, dt, motionMode, arousal);
        this.organs.update({
          heartBeatSpike: this.animalPhysiology.heartBeatSpike,
          lungInflation: this.animalPhysiology.lungInflation,
          bloodPerfusion: this.animalPhysiology.bloodPerfusion,
        });
        this.vertebrate.uniforms.uBlood.value = this.animalPhysiology.bloodPerfusion * this.activeAnimal.physiology.skinBloodFlush;
        this.vertebrate.uniforms.uPulse.value = this.animalPhysiology.heartBeatSpike;
      }
      return;
    }
    if (!this.motion || !this.model || !this.bulge || !this.bulgeAttr) return;
    this.clock += dt;
    const clip: ClipName =
      motionMode === 'walk' ? 'walk'
        : motionMode === 'run' ? 'run'
          : motionMode === 'jump' ? 'signature'
            : 'idle';
    const s = this.worldScale;
    const yOff = this.worldYOff;
    const pose = this.motion.evaluate({
      clip,
      t: this.clock,
      look: lookAt ? new THREE.Vector3(lookAt.x / s, (lookAt.y - yOff) / s, lookAt.z / s) : null,
      lookAmount: motionMode === 'still' ? 0.45 : 0.2,
      arousal,
    });

    // Write bone rotations & root offset (scaled cleanly in real world metres!)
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
      hips.position.set(
        (restH[0] + pose.hipsOffset.x) * s,
        (restH[1] + pose.hipsOffset.y) * s + yOff,
        (restH[2] + pose.hipsOffset.z) * s,
      );
    }
    this.container.updateMatrixWorld(true);
    this.skeleton?.update();

    // Spring-damped live muscle bulge deformation (scaled cleanly into world metres!)
    this.bulge.fill(0);
    for (let mi = 0; mi < this.model.muscles.length; mi++) {
      const target = pose.muscles[mi] ?? 0;
      const acc = (target - this.muscleSpring[mi]) * 140 - this.muscleVel[mi] * 16;
      this.muscleVel[mi] += acc * dt;
      this.muscleSpring[mi] = Math.max(0, this.muscleSpring[mi] + this.muscleVel[mi] * dt);
      const gain = this.muscleSpring[mi] * 0.022 * s;
      if (gain < 1e-4) continue;
      const m = this.model.muscles[mi];
      for (let k = 0; k < m.verts.length; k++) {
        this.bulge[m.verts[k]] += m.amounts[k] * gain;
      }
    }
    this.bulgeAttr.needsUpdate = true;
    const gustTarget = pose.drag.clone();
    if (windVec) gustTarget.addScaledVector(windVec, 0.14);
    this.uniforms.uGust.value.lerp(gustTarget, Math.min(1, dt * 8));
    this.uniforms.uBristle.value = Math.max(0, Math.min(1, arousal * 0.85));

    // Step veterinary / creature internal physiology (beating heart, breathing lungs, subcutaneous blood perfusion!)
    if (this.activeAnimal && this.animalPhysiology) {
      this.animalPhysiology = stepAnimalPhysiology(this.animalPhysiology, this.activeAnimal, dt, motionMode, arousal);
      this.organs.update({
        heartBeatSpike: this.animalPhysiology.heartBeatSpike,
        lungInflation: this.animalPhysiology.lungInflation,
        bloodPerfusion: this.animalPhysiology.bloodPerfusion,
      });
      this.uniforms.uBlood.value = this.animalPhysiology.bloodPerfusion * this.activeAnimal.physiology.skinBloodFlush;
      this.uniforms.uPulse.value = this.animalPhysiology.heartBeatSpike;
    } else {
      const bpm = motionMode === 'run' ? 145 : motionMode === 'walk' ? 92 : 68;
      this.synthHeartPhase = (this.synthHeartPhase + dt * (bpm / 60) * Math.PI * 2) % (Math.PI * 2);
      this.synthBreathPhase = (this.synthBreathPhase + dt * ((motionMode === 'run' ? 32 : 16) / 60) * Math.PI * 2) % (Math.PI * 2);
      const beat = Math.pow(Math.max(0, Math.sin(this.synthHeartPhase)), 3);
      const lung = 0.5 - 0.5 * Math.cos(this.synthBreathPhase);
      const perf = motionMode === 'run' ? 0.78 : motionMode === 'walk' ? 0.35 : 0.14;
      this.organs.update({ heartBeatSpike: beat, lungInflation: lung, bloodPerfusion: perf });
      this.uniforms.uBlood.value = perf * 0.18;
      this.uniforms.uPulse.value = beat;
    }
  }

  /** Exact world-space bounding box of the active animal/creature (for clean zero-crop studio camera framing). */
  getWorldBounds(): { center: THREE.Vector3; size: THREE.Vector3 } | null {
    if (!this.active || !this.geometry) return null;
    this.geometry.computeBoundingBox();
    const box = this.geometry.boundingBox ? this.geometry.boundingBox.clone() : new THREE.Box3();
    if (this.vertebrate) {
      // Include attachments (horns, hooves, mane, tail plume) so nothing ever gets cropped!
      for (const att of this.vertebrate.attachments) {
        box.expandByObject(att);
      }
    }
    if (box.isEmpty()) return null;
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    return { center, size };
  }

  getDebugSummary(): string {
    if (!this.active || !this.skeleton || !this.meshes.length) {
      return this.activeAnimal ? `mode=glb-loading id=${this.activeAnimal.id}` : 'inactive';
    }
    const bonesMap = this.autoRigged ? this.autoRigged.bones : this.vertebrate ? this.vertebrate.bones : this.bones;
    const hips = bonesMap.get('hips' as any);
    const head = bonesMap.get('head' as any);
    const headIdx = head ? this.skeleton.bones.indexOf(head) : -1;
    const m0 = this.meshes[0];
    const bt = this.skeleton.boneTexture;
    return [
      `mode=${this.autoRigged ? 'glb-autorig' : this.vertebrate ? 'vertebrate' : 'argilla'}`,
      `id=${this.activeAnimal?.id ?? this.activeEntry?.id ?? ''}`,
      `hipsMW=${hips?.matrixWorld.elements[13].toFixed(3)}`,
      `headMW=${head?.matrixWorld.elements[13].toFixed(3)}`,
      `headInv=${headIdx >= 0 ? this.skeleton.boneInverses[headIdx]?.elements[13].toFixed(3) : 'na'}`,
      `bmHeadY=${headIdx >= 0 ? this.skeleton.boneMatrices[headIdx * 16 + 13]?.toFixed(3) : 'na'}`,
      `bm0Y=${this.skeleton.boneMatrices[13]?.toFixed(3)}`,
      `bindY=${m0.bindMatrix.elements[13].toFixed(3)}`,
      `btVer=${bt?.version ?? 'null'}`,
      ...(this.autoRigged ? [`mocap=${this.mocapPlayer.activeAction}`, `shells=${this.furHair?.shellCount ?? 0}`, `cards=${this.furHair?.groomCardCount ?? 0}`] : []),
    ].join(' ');
  }

  setVisible(on: boolean): void {
    if (!on) this.loadSeq++;
    this.root.visible = on && (!!this.model || !!this.vertebrate || !!this.autoRigged || !!this.activeAnimal);
  }

  private clearStageMeshesOnly(): void {
    this.organs.dispose();
    this.furHair?.dispose();
    this.furHair = null;
    if (this.autoRigged) {
      this.autoRigged = null;
    }
    if (this.vertebrate) {
      for (const att of this.vertebrate.attachments) {
        att.removeFromParent();
        att.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
            else (m.material as THREE.Material | undefined)?.dispose();
          }
        });
      }
      this.vertebrate = null;
    }
    this.skeleton?.dispose();
    this.skeleton = null;
    for (const m of this.meshes) {
      (m.material as THREE.Material).dispose();
    }
    this.meshes = [];
    this.geometry?.dispose();
    this.geometry = null;
    this.texture?.dispose();
    this.texture = null;
    this.container.clear();
    this.container.position.set(0, 0, 0);
    this.container.scale.set(1, 1, 1);
    this.container.rotation.set(0, 0, 0);
    this.container.updateMatrixWorld(true);
    this.uniforms.uGust.value.set(0, 0, 0);
    this.uniforms.uBlood.value = 0;
    this.uniforms.uPulse.value = 0;
    this.bones.clear();
    this.model = null;
    this.motion = null;
    this.bulge = null;
    this.bulgeAttr = null;
  }

  clear(): void {
    this.loadSeq++;
    this.clearStageMeshesOnly();
    this.activeEntry = null;
    this.activeAnimal = null;
    this.animalPhysiology = null;
    this.lastStats = null;
    this.root.visible = false;
  }
}
