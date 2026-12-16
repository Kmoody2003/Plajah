// playkit/render/threeSceneSyncAdapter.ts
//
// Desktop Ultra Phase A2.5 — Drop-in Three.js / WebGPU -> PKS2 Native Scene-Sync Adapter.
// Walks any Playkit Three.js scene graph (Apex, Rift Realm, Era Clash 3D, Ravencrest, Kith Kart)
// and emits compact differential PKS2 packets into PlaykitDesktopUltraBridge (WinUI -> NVRHI).
//
// Uses minimal structural interfaces so it works identically across `three`, `three/webgpu`,
// and headless Node tests with zero runtime Three.js bundle overhead.

import { PlaykitDesktopUltraBridge } from '../platform/bridge';
import {
  SceneSyncEncoder,
  type SyncEnvironmentState,
  type SyncLightDesc,
  type SyncMaterialDesc,
  type Vec3Tuple,
} from './nativeSceneSync';

export interface ThreeColorLike {
  r: number;
  g: number;
  b: number;
}

export interface ThreeVec3Like {
  x: number;
  y: number;
  z: number;
}

export interface ThreeMatrix4Like {
  elements: ArrayLike<number>;
}

export interface ThreeMaterialLike {
  color?: ThreeColorLike;
  emissive?: ThreeColorLike;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  anisotropy?: number;
  opacity?: number;
  alphaTest?: number;
  side?: number; // 2 = THREE.DoubleSide
}

export interface ThreeGeometryLike {
  type?: string;
  attributes?: { position?: { count?: number } };
  userData?: Record<string, unknown>;
}

export interface ThreeObjectLike {
  visible?: boolean;
  type?: string;
  isMesh?: boolean;
  isLight?: boolean;
  isDirectionalLight?: boolean;
  isHemisphereLight?: boolean;
  isPointLight?: boolean;
  isSpotLight?: boolean;
  position?: ThreeVec3Like;
  matrixWorld?: ThreeMatrix4Like;
  geometry?: ThreeGeometryLike;
  material?: ThreeMaterialLike | ThreeMaterialLike[];
  color?: ThreeColorLike;
  groundColor?: ThreeColorLike;
  intensity?: number;
  distance?: number;
  angle?: number;
  userData?: Record<string, unknown>;
  children?: ThreeObjectLike[];
  traverse?: (fn: (obj: ThreeObjectLike) => void) => void;
}

export interface ThreeSceneLike extends ThreeObjectLike {
  fog?: { color?: ThreeColorLike; density?: number; far?: number } | null;
}

export interface ThreeCameraLike {
  position: ThreeVec3Like;
  projectionMatrix: ThreeMatrix4Like;
  matrixWorldInverse: ThreeMatrix4Like;
  updateMatrixWorld?: (force?: boolean) => void;
}

export interface ThreeRendererLike {
  toneMappingExposure?: number;
  domElement?: { width?: number; height?: number };
}

export interface ThreeSceneSyncOptions {
  /** Override packet sink (defaults to PlaykitDesktopUltraBridge.pushSceneSyncPacket). */
  sink?: (packet: Uint8Array) => void;
  /** Enable Halton 2,3 sub-pixel jitter for DLSS 4 / FSR 3.1 / XeSS 2 (default true). */
  enableJitter?: boolean;
  /** Render resolution override (otherwise read from renderer.domElement or 1920x1080). */
  renderWidth?: number;
  renderHeight?: number;
  /** Optional wetness override (0..1) for wet asphalt / rain scenes. */
  wetness?: number;
}

/** Multiply two column-major 4x4 matrices: out = a * b (matches THREE.Matrix4.multiplyMatrices). */
export function multiplyMat4ColMajor(a: ArrayLike<number>, b: ArrayLike<number>): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    const b0 = b[col * 4];
    const b1 = b[col * 4 + 1];
    const b2 = b[col * 4 + 2];
    const b3 = b[col * 4 + 3];
    out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function traverseScene(root: ThreeObjectLike, fn: (obj: ThreeObjectLike) => void): void {
  if (typeof root.traverse === 'function') {
    root.traverse(fn);
    return;
  }
  const stack: ThreeObjectLike[] = [root];
  while (stack.length) {
    const cur = stack.pop()!;
    fn(cur);
    if (cur.children) {
      for (let i = cur.children.length - 1; i >= 0; i--) stack.push(cur.children[i]);
    }
  }
}

function normalize3(x: number, y: number, z: number): Vec3Tuple {
  const len = Math.hypot(x, y, z);
  return len > 1e-5 ? [x / len, y / len, z / len] : [0.3, 0.85, 0.4];
}

export class ThreeSceneSyncAdapter {
  private readonly encoder = new SceneSyncEncoder();
  private readonly sink: (pkt: Uint8Array) => void;
  private readonly enableJitter: boolean;
  private readonly renderWidthOpt?: number;
  private readonly renderHeightOpt?: number;
  private wetness: number;

  private nextMeshId = 1;
  private nextMatId = 1;
  private nextInstId = 1;
  private nextLightId = 1;

  private meshIds = new WeakMap<object, number>();
  private matIds = new WeakMap<object, number>();
  private instIds = new WeakMap<object, number>();
  private lightIds = new WeakMap<object, number>();

  private activeInstIds = new Set<number>();
  private activeLightIds = new Set<number>();
  private lastEnvKey = '';
  private elapsedSec = 0;

  constructor(
    private readonly scene: ThreeSceneLike,
    private readonly camera: ThreeCameraLike,
    private readonly renderer?: ThreeRendererLike | null,
    opts: ThreeSceneSyncOptions = {},
  ) {
    this.sink = opts.sink ?? ((pkt) => { PlaykitDesktopUltraBridge.pushSceneSyncPacket(pkt); });
    this.enableJitter = opts.enableJitter ?? true;
    this.renderWidthOpt = opts.renderWidth;
    this.renderHeightOpt = opts.renderHeight;
    this.wetness = opts.wetness ?? 0;
  }

  setWetness(wetness: number): void {
    this.wetness = Math.max(0, Math.min(1, wetness));
  }

  private idOf(map: WeakMap<object, number>, obj: object, alloc: () => number): number {
    let id = map.get(obj);
    if (id === undefined) {
      id = alloc();
      map.set(obj, id);
    }
    return id;
  }

  /** Capture current scene delta into a binary PKS2 packet without sending it. */
  captureFrame(dt = 1 / 60): Uint8Array {
    this.elapsedSec += Math.max(0, Math.min(0.25, dt));
    this.camera.updateMatrixWorld?.(false);

    const seenInst = new Set<number>();
    const seenLights = new Set<number>();

    let sunDir: Vec3Tuple = [0.3, 0.85, 0.4];
    let sunIntensity = 2.5;
    let sunColor: Vec3Tuple = [1, 0.96, 0.88];
    let ambientTop: Vec3Tuple = [0.25, 0.35, 0.55];
    let ambientGround: Vec3Tuple = [0.12, 0.11, 0.1];

    traverseScene(this.scene, (obj) => {
      if (obj.visible === false) return;

      // Environment lights
      if (obj.isDirectionalLight || obj.type === 'DirectionalLight') {
        if (obj.position) sunDir = normalize3(obj.position.x, obj.position.y, obj.position.z);
        if (typeof obj.intensity === 'number') sunIntensity = obj.intensity;
        if (obj.color) sunColor = [obj.color.r, obj.color.g, obj.color.b];
        return;
      }
      if (obj.isHemisphereLight || obj.type === 'HemisphereLight') {
        if (obj.color) ambientTop = [obj.color.r, obj.color.g, obj.color.b];
        if (obj.groundColor) ambientGround = [obj.groundColor.r, obj.groundColor.g, obj.groundColor.b];
        return;
      }

      // Dynamic point & spot lights
      if (obj.isPointLight || obj.isSpotLight || obj.type === 'PointLight' || obj.type === 'SpotLight') {
        const lightId = this.idOf(this.lightIds, obj, () => this.nextLightId++);
        seenLights.add(lightId);
        const isSpot = Boolean(obj.isSpotLight || obj.type === 'SpotLight');
        const pos = obj.position ? [obj.position.x, obj.position.y, obj.position.z] as Vec3Tuple : [0, 0, 0] as Vec3Tuple;
        const color = obj.color ? [obj.color.r, obj.color.g, obj.color.b] as Vec3Tuple : [1, 1, 1] as Vec3Tuple;
        const desc: SyncLightDesc = {
          lightId,
          lightType: isSpot ? 1 : 0,
          pos,
          color,
          intensity: typeof obj.intensity === 'number' ? obj.intensity : 1,
          range: typeof obj.distance === 'number' && obj.distance > 0 ? obj.distance : 24,
          spotAngle: typeof obj.angle === 'number' ? obj.angle : 0.785,
        };
        this.encoder.upsertLight(desc);
        return;
      }

      // Renderable meshes
      if ((obj.isMesh || obj.type === 'Mesh') && obj.geometry && obj.matrixWorld) {
        if (obj.userData?.nativeSyncIgnore === true) return;
        const meshId = this.idOf(this.meshIds, obj.geometry, () => this.nextMeshId++);
        const vertexCount = obj.geometry.attributes?.position?.count ?? 0;
        const assetUri =
          typeof obj.userData?.assetUri === 'string' && obj.userData.assetUri
            ? obj.userData.assetUri
            : typeof obj.geometry.userData?.assetUri === 'string' && obj.geometry.userData.assetUri
              ? String(obj.geometry.userData.assetUri)
              : `procedural:${obj.geometry.type ?? 'BufferGeometry'}`;
        this.encoder.upsertMesh({ meshId, vertexCount, assetUri });

        const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        const matObj = rawMat ?? {};
        const materialId = this.idOf(this.matIds, matObj, () => this.nextMatId++);
        const emiMul = typeof matObj.emissiveIntensity === 'number' ? matObj.emissiveIntensity : 1;
        const emi: Vec3Tuple = matObj.emissive
          ? [matObj.emissive.r * emiMul, matObj.emissive.g * emiMul, matObj.emissive.b * emiMul]
          : [0, 0, 0];
        let flags = 0;
        if ((matObj.alphaTest ?? 0) > 0) flags |= 1;
        if (matObj.side === 2) flags |= 2;
        if (emi[0] + emi[1] + emi[2] > 0.01) flags |= 4;
        if (this.wetness > 0.25) flags |= 8;

        const matDesc: SyncMaterialDesc = {
          materialId,
          albedo: matObj.color
            ? [matObj.color.r, matObj.color.g, matObj.color.b, matObj.opacity ?? 1]
            : [1, 1, 1, matObj.opacity ?? 1],
          emissive: emi,
          roughness: typeof matObj.roughness === 'number' ? matObj.roughness : 0.5,
          metalness: typeof matObj.metalness === 'number' ? matObj.metalness : 0,
          clearcoat: typeof matObj.clearcoat === 'number' ? matObj.clearcoat : 0,
          anisotropy: typeof matObj.anisotropy === 'number' ? matObj.anisotropy : 0,
          flags,
        };
        this.encoder.upsertMaterial(matDesc);

        const instanceId = this.idOf(this.instIds, obj, () => this.nextInstId++);
        seenInst.add(instanceId);
        this.encoder.upsertInstance({
          instanceId,
          meshId,
          materialId,
          worldMatrix: obj.matrixWorld.elements,
        });
      }
    });

    // Emit removals for meshes/lights that disappeared or became hidden
    for (const prevId of this.activeInstIds) {
      if (!seenInst.has(prevId)) this.encoder.removeInstance(prevId);
    }
    this.activeInstIds = seenInst;

    for (const prevLight of this.activeLightIds) {
      if (!seenLights.has(prevLight)) this.encoder.removeLight(prevLight);
    }
    this.activeLightIds = seenLights;

    // Environment uniform sync (quantized key avoids resending when unchanged)
    const fog = this.scene.fog;
    const fogColor: Vec3Tuple = fog?.color ? [fog.color.r, fog.color.g, fog.color.b] : [0.08, 0.11, 0.16];
    const fogDensity = typeof fog?.density === 'number'
      ? fog.density
      : typeof fog?.far === 'number' && fog.far > 1
        ? 1 / fog.far
        : 0.0025;
    const exposure = typeof this.renderer?.toneMappingExposure === 'number' ? this.renderer.toneMappingExposure : 1.0;

    const env: SyncEnvironmentState = {
      sunDir,
      sunIntensity,
      sunColor,
      exposure,
      fogColor,
      fogDensity,
      ambientTop,
      wetness: this.wetness,
      ambientGround,
      timeSec: this.elapsedSec,
    };
    const envKey = [
      ...sunDir.map(n => n.toFixed(3)),
      sunIntensity.toFixed(2),
      ...sunColor.map(n => n.toFixed(3)),
      exposure.toFixed(3),
      ...fogColor.map(n => n.toFixed(3)),
      fogDensity.toFixed(5),
      this.wetness.toFixed(2),
    ].join('|');
    if (envKey !== this.lastEnvKey) {
      this.lastEnvKey = envKey;
      this.encoder.setEnvironment(env);
    }

    const viewProj = multiplyMat4ColMajor(
      this.camera.projectionMatrix.elements,
      this.camera.matrixWorldInverse.elements,
    );
    const renderWidth = this.renderWidthOpt ?? this.renderer?.domElement?.width ?? 1920;
    const renderHeight = this.renderHeightOpt ?? this.renderer?.domElement?.height ?? 1080;

    return this.encoder.commitFrame({
      viewProj,
      cameraPos: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      renderWidth,
      renderHeight,
      enableJitter: this.enableJitter,
    });
  }

  /** Capture and immediately forward the PKS2 delta packet into NativePlaykitHost. */
  pushFrame(dt = 1 / 60): Uint8Array {
    const pkt = this.captureFrame(dt);
    this.sink(pkt);
    return pkt;
  }

  /** Reset diff caches (call if NativePlaykitHost restarts so the next frame sends a full snapshot). */
  reset(): void {
    this.encoder.reset();
    this.activeInstIds.clear();
    this.activeLightIds.clear();
    this.lastEnvKey = '';
  }
}

export function createThreeSceneSyncAdapter(
  scene: ThreeSceneLike,
  camera: ThreeCameraLike,
  renderer?: ThreeRendererLike | null,
  opts?: ThreeSceneSyncOptions,
): ThreeSceneSyncAdapter {
  return new ThreeSceneSyncAdapter(scene, camera, renderer, opts);
}
