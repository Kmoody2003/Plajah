// playkit/render/nativeSceneSync.ts
//
// Desktop Ultra Phase A2 — WebGPU -> NVRHI Binary Scene-Sync Stream Protocol ("PKS2").
// Byte-exact little-endian framing matching:
//   - native/plajah-playkit-native/include/playkit_scene_sync.h
//   - native/plajah-playkit-native/src/scene_sync.cpp
//   - windows-native/Plajah.WinUI/NativePlaykitHost.cs
//
// Lets Playkit WebGPU/Three.js scenes stream camera matrices (including prevViewProj + Halton
// sub-pixel jitter for DLSS 4 / FSR 3.1 / XeSS 2 motion vectors), environment/weather uniforms,
// PBR materials, mesh asset refs, instance transforms, and dynamic lights to PlajahPlaykitNative.exe
// in compact delta packets (< 2 KB steady-state per frame).

export const SCENE_SYNC_MAGIC = 0x504b5332; // "PKS2"
export const SCENE_SYNC_VERSION = 1;

export const SCENE_SYNC_FLAG_DELTA = 1 << 0;
export const SCENE_SYNC_FLAG_CAMERA = 1 << 1;
export const SCENE_SYNC_FLAG_ENVIRONMENT = 1 << 2;

export const enum SceneSyncOp {
  SetCamera = 0x01,
  SetEnvironment = 0x02,
  UpsertMaterial = 0x03,
  UpsertMeshRef = 0x04,
  UpsertInstance = 0x05,
  RemoveInstance = 0x06,
  UpsertLight = 0x07,
  RemoveLight = 0x08,
}

export type Mat4Array = ArrayLike<number>;
export type Vec3Tuple = readonly [number, number, number];
export type Vec4Tuple = readonly [number, number, number, number];

export interface SyncCameraState {
  viewProj: Mat4Array;
  prevViewProj: Mat4Array;
  cameraPos: Vec3Tuple;
  jitter: readonly [number, number];
}

export interface SyncEnvironmentState {
  sunDir: Vec3Tuple;
  sunIntensity: number;
  sunColor: Vec3Tuple;
  exposure: number;
  fogColor: Vec3Tuple;
  fogDensity: number;
  ambientTop: Vec3Tuple;
  wetness: number;
  ambientGround: Vec3Tuple;
  timeSec: number;
}

export interface SyncMaterialDesc {
  materialId: number;
  albedo: Vec4Tuple;
  emissive: Vec3Tuple;
  roughness: number;
  metalness: number;
  clearcoat: number;
  anisotropy: number;
  flags: number;
}

export interface SyncMeshRefDesc {
  meshId: number;
  vertexCount: number;
  assetUri: string;
}

export interface SyncInstanceDesc {
  instanceId: number;
  meshId: number;
  materialId: number;
  worldMatrix: Mat4Array;
}

export interface SyncLightDesc {
  lightId: number;
  lightType: 0 | 1 | 2; // 0=point, 1=spot, 2=rect
  pos: Vec3Tuple;
  color: Vec3Tuple;
  intensity: number;
  range: number;
  spotAngle: number;
}

export type SceneSyncCommand =
  | { op: SceneSyncOp.SetCamera; camera: SyncCameraState }
  | { op: SceneSyncOp.SetEnvironment; env: SyncEnvironmentState }
  | { op: SceneSyncOp.UpsertMaterial; material: SyncMaterialDesc }
  | { op: SceneSyncOp.UpsertMeshRef; mesh: SyncMeshRefDesc }
  | { op: SceneSyncOp.UpsertInstance; instance: SyncInstanceDesc }
  | { op: SceneSyncOp.RemoveInstance; instanceId: number }
  | { op: SceneSyncOp.UpsertLight; light: SyncLightDesc }
  | { op: SceneSyncOp.RemoveLight; lightId: number };

export interface DecodedSceneSyncPacket {
  version: number;
  flags: number;
  frameIndex: number;
  commands: SceneSyncCommand[];
}

const HEADER_BYTES = 16;
const CMD_PREFIX_BYTES = 4;
const CAMERA_PAYLOAD_BYTES = 148;
const ENV_PAYLOAD_BYTES = 80;
const MAT_PAYLOAD_BYTES = 52;
const INST_PAYLOAD_BYTES = 76;
const LIGHT_PAYLOAD_BYTES = 44;

const textEnc = new TextEncoder();
const textDec = new TextDecoder();

/** Halton radical-inverse sequence (base 2 and 3) for temporal upscaler sub-pixel jitter. */
export function halton(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = Math.max(1, index | 0);
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/** Sub-pixel NDC jitter for DLSS 4 / FSR 3.1 / XeSS 2 (16-sample Halton 2,3 phase). */
export function haltonJitterNdc(frameIndex: number, renderWidth: number, renderHeight: number): [number, number] {
  const phase = (frameIndex % 16) + 1;
  const jx = (halton(phase, 2) - 0.5) * (2.0 / Math.max(1, renderWidth));
  const jy = (halton(phase, 3) - 0.5) * (2.0 / Math.max(1, renderHeight));
  return [jx, jy];
}

function writeMat4(dv: DataView, off: number, m: Mat4Array): number {
  for (let i = 0; i < 16; i++) {
    dv.setFloat32(off + i * 4, Number.isFinite(m[i]) ? m[i] : (i % 5 === 0 ? 1 : 0), true);
  }
  return off + 64;
}

function readMat4(dv: DataView, off: number): [number[], number] {
  const out = new Array<number>(16);
  for (let i = 0; i < 16; i++) out[i] = dv.getFloat32(off + i * 4, true);
  return [out, off + 64];
}

function mat4Close(a: Mat4Array, b: Mat4Array, eps = 1e-5): boolean {
  for (let i = 0; i < 16; i++) {
    if (Math.abs((a[i] ?? 0) - (b[i] ?? 0)) > eps) return false;
  }
  return true;
}

/** Encode a batch of scene-sync commands into a byte-exact PKS2 packet. */
export function encodeSceneSyncPacket(
  frameIndex: number,
  commands: readonly SceneSyncCommand[],
  opts: { isDelta?: boolean } = {},
): Uint8Array {
  let flags = opts.isDelta ? SCENE_SYNC_FLAG_DELTA : 0;
  const encodedMeshUris = new Map<number, Uint8Array>();

  let totalBytes = HEADER_BYTES;
  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i];
    totalBytes += CMD_PREFIX_BYTES;
    switch (cmd.op) {
      case SceneSyncOp.SetCamera:
        flags |= SCENE_SYNC_FLAG_CAMERA;
        totalBytes += CAMERA_PAYLOAD_BYTES;
        break;
      case SceneSyncOp.SetEnvironment:
        flags |= SCENE_SYNC_FLAG_ENVIRONMENT;
        totalBytes += ENV_PAYLOAD_BYTES;
        break;
      case SceneSyncOp.UpsertMaterial:
        totalBytes += MAT_PAYLOAD_BYTES;
        break;
      case SceneSyncOp.UpsertMeshRef: {
        const uriBytes = textEnc.encode(cmd.mesh.assetUri.slice(0, 512));
        encodedMeshUris.set(i, uriBytes);
        totalBytes += 8 + uriBytes.byteLength;
        break;
      }
      case SceneSyncOp.UpsertInstance:
        totalBytes += INST_PAYLOAD_BYTES;
        break;
      case SceneSyncOp.RemoveInstance:
        totalBytes += 4;
        break;
      case SceneSyncOp.UpsertLight:
        totalBytes += LIGHT_PAYLOAD_BYTES;
        break;
      case SceneSyncOp.RemoveLight:
        totalBytes += 4;
        break;
    }
  }

  const buf = new Uint8Array(totalBytes);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, SCENE_SYNC_MAGIC, true);
  dv.setUint16(4, SCENE_SYNC_VERSION, true);
  dv.setUint16(6, flags, true);
  dv.setUint32(8, frameIndex >>> 0, true);
  dv.setUint32(12, commands.length >>> 0, true);

  let off = HEADER_BYTES;
  for (let i = 0; i < commands.length; i++) {
    const cmd = commands[i];
    dv.setUint8(off, cmd.op);
    dv.setUint8(off + 1, 0);

    switch (cmd.op) {
      case SceneSyncOp.SetCamera: {
        dv.setUint16(off + 2, CAMERA_PAYLOAD_BYTES, true);
        off += CMD_PREFIX_BYTES;
        off = writeMat4(dv, off, cmd.camera.viewProj);
        off = writeMat4(dv, off, cmd.camera.prevViewProj);
        dv.setFloat32(off, cmd.camera.cameraPos[0], true);
        dv.setFloat32(off + 4, cmd.camera.cameraPos[1], true);
        dv.setFloat32(off + 8, cmd.camera.cameraPos[2], true);
        dv.setFloat32(off + 12, cmd.camera.jitter[0], true);
        dv.setFloat32(off + 16, cmd.camera.jitter[1], true);
        off += 20;
        break;
      }
      case SceneSyncOp.SetEnvironment: {
        dv.setUint16(off + 2, ENV_PAYLOAD_BYTES, true);
        off += CMD_PREFIX_BYTES;
        const e = cmd.env;
        dv.setFloat32(off, e.sunDir[0], true);
        dv.setFloat32(off + 4, e.sunDir[1], true);
        dv.setFloat32(off + 8, e.sunDir[2], true);
        dv.setFloat32(off + 12, e.sunIntensity, true);
        dv.setFloat32(off + 16, e.sunColor[0], true);
        dv.setFloat32(off + 20, e.sunColor[1], true);
        dv.setFloat32(off + 24, e.sunColor[2], true);
        dv.setFloat32(off + 28, e.exposure, true);
        dv.setFloat32(off + 32, e.fogColor[0], true);
        dv.setFloat32(off + 36, e.fogColor[1], true);
        dv.setFloat32(off + 40, e.fogColor[2], true);
        dv.setFloat32(off + 44, e.fogDensity, true);
        dv.setFloat32(off + 48, e.ambientTop[0], true);
        dv.setFloat32(off + 52, e.ambientTop[1], true);
        dv.setFloat32(off + 56, e.ambientTop[2], true);
        dv.setFloat32(off + 60, e.wetness, true);
        dv.setFloat32(off + 64, e.ambientGround[0], true);
        dv.setFloat32(off + 68, e.ambientGround[1], true);
        dv.setFloat32(off + 72, e.ambientGround[2], true);
        dv.setFloat32(off + 76, e.timeSec, true);
        off += ENV_PAYLOAD_BYTES;
        break;
      }
      case SceneSyncOp.UpsertMaterial: {
        dv.setUint16(off + 2, MAT_PAYLOAD_BYTES, true);
        off += CMD_PREFIX_BYTES;
        const m = cmd.material;
        dv.setUint32(off, m.materialId >>> 0, true);
        dv.setFloat32(off + 4, m.albedo[0], true);
        dv.setFloat32(off + 8, m.albedo[1], true);
        dv.setFloat32(off + 12, m.albedo[2], true);
        dv.setFloat32(off + 16, m.albedo[3], true);
        dv.setFloat32(off + 20, m.emissive[0], true);
        dv.setFloat32(off + 24, m.emissive[1], true);
        dv.setFloat32(off + 28, m.emissive[2], true);
        dv.setFloat32(off + 32, m.roughness, true);
        dv.setFloat32(off + 36, m.metalness, true);
        dv.setFloat32(off + 40, m.clearcoat, true);
        dv.setFloat32(off + 44, m.anisotropy, true);
        dv.setUint32(off + 48, m.flags >>> 0, true);
        off += MAT_PAYLOAD_BYTES;
        break;
      }
      case SceneSyncOp.UpsertMeshRef: {
        const uriBytes = encodedMeshUris.get(i)!;
        const payloadLen = 8 + uriBytes.byteLength;
        dv.setUint16(off + 2, payloadLen, true);
        off += CMD_PREFIX_BYTES;
        dv.setUint32(off, cmd.mesh.meshId >>> 0, true);
        dv.setUint32(off + 4, cmd.mesh.vertexCount >>> 0, true);
        buf.set(uriBytes, off + 8);
        off += payloadLen;
        break;
      }
      case SceneSyncOp.UpsertInstance: {
        dv.setUint16(off + 2, INST_PAYLOAD_BYTES, true);
        off += CMD_PREFIX_BYTES;
        dv.setUint32(off, cmd.instance.instanceId >>> 0, true);
        dv.setUint32(off + 4, cmd.instance.meshId >>> 0, true);
        dv.setUint32(off + 8, cmd.instance.materialId >>> 0, true);
        off = writeMat4(dv, off + 12, cmd.instance.worldMatrix);
        break;
      }
      case SceneSyncOp.RemoveInstance: {
        dv.setUint16(off + 2, 4, true);
        off += CMD_PREFIX_BYTES;
        dv.setUint32(off, cmd.instanceId >>> 0, true);
        off += 4;
        break;
      }
      case SceneSyncOp.UpsertLight: {
        dv.setUint16(off + 2, LIGHT_PAYLOAD_BYTES, true);
        off += CMD_PREFIX_BYTES;
        const l = cmd.light;
        dv.setUint32(off, l.lightId >>> 0, true);
        dv.setUint32(off + 4, l.lightType >>> 0, true);
        dv.setFloat32(off + 8, l.pos[0], true);
        dv.setFloat32(off + 12, l.pos[1], true);
        dv.setFloat32(off + 16, l.pos[2], true);
        dv.setFloat32(off + 20, l.color[0], true);
        dv.setFloat32(off + 24, l.color[1], true);
        dv.setFloat32(off + 28, l.color[2], true);
        dv.setFloat32(off + 32, l.intensity, true);
        dv.setFloat32(off + 36, l.range, true);
        dv.setFloat32(off + 40, l.spotAngle, true);
        off += LIGHT_PAYLOAD_BYTES;
        break;
      }
      case SceneSyncOp.RemoveLight: {
        dv.setUint16(off + 2, 4, true);
        off += CMD_PREFIX_BYTES;
        dv.setUint32(off, cmd.lightId >>> 0, true);
        off += 4;
        break;
      }
    }
  }

  return buf;
}

/** Decode and strictly validate a PKS2 binary packet (throws on corrupt/truncated input). */
export function decodeSceneSyncPacket(bytes: Uint8Array): DecodedSceneSyncPacket {
  if (bytes.byteLength < HEADER_BYTES) {
    throw new Error('PKS2 packet truncated (< 16 bytes)');
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic !== SCENE_SYNC_MAGIC) {
    throw new Error(`Invalid PKS2 magic: 0x${magic.toString(16)}`);
  }
  const version = dv.getUint16(4, true);
  if (version !== SCENE_SYNC_VERSION) {
    throw new Error(`Unsupported PKS2 version: ${version}`);
  }
  const flags = dv.getUint16(6, true);
  const frameIndex = dv.getUint32(8, true);
  const commandCount = dv.getUint32(12, true);

  const commands: SceneSyncCommand[] = [];
  let off = HEADER_BYTES;
  for (let i = 0; i < commandCount; i++) {
    if (off + CMD_PREFIX_BYTES > bytes.byteLength) {
      throw new Error(`PKS2 command ${i} header out of bounds`);
    }
    const op = dv.getUint8(off) as SceneSyncOp;
    const payloadLen = dv.getUint16(off + 2, true);
    off += CMD_PREFIX_BYTES;
    if (off + payloadLen > bytes.byteLength) {
      throw new Error(`PKS2 command ${i} payload out of bounds`);
    }
    const end = off + payloadLen;

    switch (op) {
      case SceneSyncOp.SetCamera: {
        if (payloadLen !== CAMERA_PAYLOAD_BYTES) throw new Error('Invalid SetCamera payload size');
        const [viewProj, o1] = readMat4(dv, off);
        const [prevViewProj, o2] = readMat4(dv, o1);
        commands.push({
          op,
          camera: {
            viewProj,
            prevViewProj,
            cameraPos: [dv.getFloat32(o2, true), dv.getFloat32(o2 + 4, true), dv.getFloat32(o2 + 8, true)],
            jitter: [dv.getFloat32(o2 + 12, true), dv.getFloat32(o2 + 16, true)],
          },
        });
        break;
      }
      case SceneSyncOp.SetEnvironment: {
        if (payloadLen !== ENV_PAYLOAD_BYTES) throw new Error('Invalid SetEnvironment payload size');
        commands.push({
          op,
          env: {
            sunDir: [dv.getFloat32(off, true), dv.getFloat32(off + 4, true), dv.getFloat32(off + 8, true)],
            sunIntensity: dv.getFloat32(off + 12, true),
            sunColor: [dv.getFloat32(off + 16, true), dv.getFloat32(off + 20, true), dv.getFloat32(off + 24, true)],
            exposure: dv.getFloat32(off + 28, true),
            fogColor: [dv.getFloat32(off + 32, true), dv.getFloat32(off + 36, true), dv.getFloat32(off + 40, true)],
            fogDensity: dv.getFloat32(off + 44, true),
            ambientTop: [dv.getFloat32(off + 48, true), dv.getFloat32(off + 52, true), dv.getFloat32(off + 56, true)],
            wetness: dv.getFloat32(off + 60, true),
            ambientGround: [dv.getFloat32(off + 64, true), dv.getFloat32(off + 68, true), dv.getFloat32(off + 72, true)],
            timeSec: dv.getFloat32(off + 76, true),
          },
        });
        break;
      }
      case SceneSyncOp.UpsertMaterial: {
        if (payloadLen !== MAT_PAYLOAD_BYTES) throw new Error('Invalid UpsertMaterial payload size');
        commands.push({
          op,
          material: {
            materialId: dv.getUint32(off, true),
            albedo: [
              dv.getFloat32(off + 4, true),
              dv.getFloat32(off + 8, true),
              dv.getFloat32(off + 12, true),
              dv.getFloat32(off + 16, true),
            ],
            emissive: [
              dv.getFloat32(off + 20, true),
              dv.getFloat32(off + 24, true),
              dv.getFloat32(off + 28, true),
            ],
            roughness: dv.getFloat32(off + 32, true),
            metalness: dv.getFloat32(off + 36, true),
            clearcoat: dv.getFloat32(off + 40, true),
            anisotropy: dv.getFloat32(off + 44, true),
            flags: dv.getUint32(off + 48, true),
          },
        });
        break;
      }
      case SceneSyncOp.UpsertMeshRef: {
        if (payloadLen < 8) throw new Error('Invalid UpsertMeshRef payload size');
        const meshId = dv.getUint32(off, true);
        const vertexCount = dv.getUint32(off + 4, true);
        const assetUri = textDec.decode(bytes.subarray(off + 8, end));
        commands.push({ op, mesh: { meshId, vertexCount, assetUri } });
        break;
      }
      case SceneSyncOp.UpsertInstance: {
        if (payloadLen !== INST_PAYLOAD_BYTES) throw new Error('Invalid UpsertInstance payload size');
        const instanceId = dv.getUint32(off, true);
        const meshId = dv.getUint32(off + 4, true);
        const materialId = dv.getUint32(off + 8, true);
        const [worldMatrix] = readMat4(dv, off + 12);
        commands.push({ op, instance: { instanceId, meshId, materialId, worldMatrix } });
        break;
      }
      case SceneSyncOp.RemoveInstance: {
        if (payloadLen !== 4) throw new Error('Invalid RemoveInstance payload size');
        commands.push({ op, instanceId: dv.getUint32(off, true) });
        break;
      }
      case SceneSyncOp.UpsertLight: {
        if (payloadLen !== LIGHT_PAYLOAD_BYTES) throw new Error('Invalid UpsertLight payload size');
        commands.push({
          op,
          light: {
            lightId: dv.getUint32(off, true),
            lightType: dv.getUint32(off + 4, true) as 0 | 1 | 2,
            pos: [dv.getFloat32(off + 8, true), dv.getFloat32(off + 12, true), dv.getFloat32(off + 16, true)],
            color: [dv.getFloat32(off + 20, true), dv.getFloat32(off + 24, true), dv.getFloat32(off + 28, true)],
            intensity: dv.getFloat32(off + 32, true),
            range: dv.getFloat32(off + 36, true),
            spotAngle: dv.getFloat32(off + 40, true),
          },
        });
        break;
      }
      case SceneSyncOp.RemoveLight: {
        if (payloadLen !== 4) throw new Error('Invalid RemoveLight payload size');
        commands.push({ op, lightId: dv.getUint32(off, true) });
        break;
      }
      default:
        throw new Error(`Unknown PKS2 opcode: 0x${Number(op).toString(16)}`);
    }
    off = end;
  }

  return { version, flags, frameIndex, commands };
}

/**
 * Stateful differential SceneSync encoder.
 * Tracks previously synced meshes, materials, instances, lights, and camera ViewProj so
 * steady-state frames transmit only changed transforms & camera matrices.
 */
export class SceneSyncEncoder {
  private frameIndex = 0;
  private prevViewProj: number[] | null = null;
  private meshes = new Map<number, string>();
  private materials = new Map<number, string>();
  private instances = new Map<number, SyncInstanceDesc>();
  private lights = new Map<number, string>();
  private pending: SceneSyncCommand[] = [];
  private sentInitial = false;

  upsertMesh(mesh: SyncMeshRefDesc): void {
    const key = `${mesh.vertexCount}|${mesh.assetUri}`;
    if (this.meshes.get(mesh.meshId) === key) return;
    this.meshes.set(mesh.meshId, key);
    this.pending.push({ op: SceneSyncOp.UpsertMeshRef, mesh });
  }

  upsertMaterial(material: SyncMaterialDesc): void {
    const key = JSON.stringify(material);
    if (this.materials.get(material.materialId) === key) return;
    this.materials.set(material.materialId, key);
    this.pending.push({ op: SceneSyncOp.UpsertMaterial, material });
  }

  upsertInstance(instance: SyncInstanceDesc): void {
    const prev = this.instances.get(instance.instanceId);
    if (
      prev &&
      prev.meshId === instance.meshId &&
      prev.materialId === instance.materialId &&
      mat4Close(prev.worldMatrix, instance.worldMatrix)
    ) {
      return;
    }
    const copy: SyncInstanceDesc = {
      ...instance,
      worldMatrix: Array.from(instance.worldMatrix),
    };
    this.instances.set(instance.instanceId, copy);
    this.pending.push({ op: SceneSyncOp.UpsertInstance, instance: copy });
  }

  removeInstance(instanceId: number): void {
    if (!this.instances.delete(instanceId)) return;
    this.pending.push({ op: SceneSyncOp.RemoveInstance, instanceId });
  }

  upsertLight(light: SyncLightDesc): void {
    const key = JSON.stringify(light);
    if (this.lights.get(light.lightId) === key) return;
    this.lights.set(light.lightId, key);
    this.pending.push({ op: SceneSyncOp.UpsertLight, light });
  }

  removeLight(lightId: number): void {
    if (!this.lights.delete(lightId)) return;
    this.pending.push({ op: SceneSyncOp.RemoveLight, lightId });
  }

  setEnvironment(env: SyncEnvironmentState): void {
    this.pending.push({ op: SceneSyncOp.SetEnvironment, env });
  }

  /** Commit one rendered frame (automatically injects prevViewProj + Halton jitter). */
  commitFrame(opts: {
    viewProj: Mat4Array;
    cameraPos: Vec3Tuple;
    renderWidth: number;
    renderHeight: number;
    enableJitter?: boolean;
  }): Uint8Array {
    const idx = ++this.frameIndex;
    const vp = Array.from(opts.viewProj);
    const prevVp = this.prevViewProj ?? vp;
    const jitter: [number, number] = opts.enableJitter === false
      ? [0, 0]
      : haltonJitterNdc(idx, opts.renderWidth, opts.renderHeight);

    const cmds: SceneSyncCommand[] = [
      {
        op: SceneSyncOp.SetCamera,
        camera: { viewProj: vp, prevViewProj: prevVp, cameraPos: opts.cameraPos, jitter },
      },
      ...this.pending,
    ];
    this.pending.length = 0;
    this.prevViewProj = vp;
    const isDelta = this.sentInitial;
    this.sentInitial = true;
    return encodeSceneSyncPacket(idx, cmds, { isDelta });
  }

  /** Reset diff tracking so the next commit retransmits a full snapshot (e.g. after native restart). */
  reset(): void {
    this.prevViewProj = null;
    this.meshes.clear();
    this.materials.clear();
    this.instances.clear();
    this.lights.clear();
    this.pending.length = 0;
    this.sentInitial = false;
  }
}

/** Fast browser/Node-safe base64 encoder for WebView2 JSON bridge transport. */
export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
