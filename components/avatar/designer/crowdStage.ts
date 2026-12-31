/**
 * crowdStage.ts — Live Plajah Crowd Simulation Stage inside Character Rigger.
 *
 * Bridges the unified `PlajahCrowdSimulation` core, `PlajahCrowdRenderer` (9 constant GPU instanced
 * draw calls), and Plajah Render Stage 4 `packCrowdInstanceBuffer` (64-byte std430 WebGPU layout)
 * right onto the Character Rigger viewport around the user's authored Hero or NPC character!
 */

import * as THREE from 'three';
import {
  CROWD_FORMATION_PRESETS,
  PlajahCrowdSimulation,
  archetypeFromCharacterDoc,
  archetypeFromNpcPreset,
  type CrowdArchetypeSpec,
  type CrowdExportPackage,
  type CrowdFormationPresetId,
  type CrowdStepTelemetry,
  type CrowdWorldEventKind,
} from '../../../playkit/crowd/crowdSimulation';
import { PlajahCrowdRenderer } from '../../../playkit/crowd/crowdRendererThree';
import {
  CROWD_AGENT_STRIDE_BYTES,
  CROWD_AGENT_STRIDE_FLOATS,
  packCrowdInstanceBuffer,
} from '../../../playkit/render/crowdInstancer';
import type { PlajahCharacterDoc } from '../../../playkit/character/holisticRig';

const _camFwd = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();

export interface CrowdStageStartOptions {
  presetId?: CrowdFormationPresetId;
  count?: number;
  includeAuthoredDoc?: PlajahCharacterDoc | null;
  seed?: number;
  heroClearRadiusM?: number;
}

export interface CrowdStageTelemetrySnapshot {
  active: boolean;
  presetId: CrowdFormationPresetId;
  count: number;
  includeAuthored: boolean;
  drawCalls: number;
  gpuBufferBytes: number;
  packedCount: number;
  telemetry: CrowdStepTelemetry | null;
}

export class CrowdPreviewStage {
  readonly group = new THREE.Group();
  private sim: PlajahCrowdSimulation | null = null;
  private renderer: PlajahCrowdRenderer | null = null;
  private groundMesh: THREE.Mesh;
  private groundTex: THREE.CanvasTexture | null = null;
  private gpuScratch = new Float32Array(0);

  active = false;
  presetId: CrowdFormationPresetId = 'race-paddock';
  count = 80;
  includeAuthored = true;
  lastTelemetry: CrowdStepTelemetry | null = null;
  lastPackedCount = 0;

  constructor(parent: THREE.Object3D) {
    this.group.name = 'plajah_crowd_stage';
    this.group.visible = false;

    // Wide architectural crowd floor disc with subtle concentric distance rings (2m, 6m, 12m, 18m)
    const cv = document.createElement('canvas');
    cv.width = cv.height = 512;
    const g = cv.getContext('2d');
    if (g) {
      const grad = g.createRadialGradient(256, 256, 12, 256, 256, 256);
      grad.addColorStop(0, '#2a2234');
      grad.addColorStop(0.35, '#1a1522');
      grad.addColorStop(0.75, '#0e0c14');
      grad.addColorStop(1, '#050408');
      g.fillStyle = grad;
      g.fillRect(0, 0, 512, 512);
      g.strokeStyle = 'rgba(196, 168, 255, 0.14)';
      g.lineWidth = 1.5;
      for (const r of [34, 86, 148, 210]) {
        g.beginPath();
        g.arc(256, 256, r, 0, Math.PI * 2);
        g.stroke();
      }
      this.groundTex = new THREE.CanvasTexture(cv);
      this.groundTex.colorSpace = THREE.SRGBColorSpace;
    }
    const groundGeo = new THREE.CircleGeometry(28, 72);
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.groundTex,
      color: 0xffffff,
      roughness: 0.90,
      metalness: 0.05,
    });
    this.groundMesh = new THREE.Mesh(groundGeo, groundMat);
    this.groundMesh.name = 'plajah_crowd_ground';
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.position.y = -0.004;
    this.groundMesh.receiveShadow = true;
    this.group.add(this.groundMesh);

    parent.add(this.group);
  }

  start(opts: CrowdStageStartOptions = {}): CrowdStageTelemetrySnapshot {
    this.presetId = opts.presetId ?? this.presetId;
    const preset = CROWD_FORMATION_PRESETS.find((p) => p.id === this.presetId) ?? CROWD_FORMATION_PRESETS[0];
    this.count = Math.max(16, Math.min(512, Math.round(opts.count ?? this.count ?? preset.defaultCount)));
    this.includeAuthored = opts.includeAuthoredDoc !== undefined ? Boolean(opts.includeAuthoredDoc) : this.includeAuthored;

    this.renderer?.dispose();
    this.renderer = null;

    const archetypes: CrowdArchetypeSpec[] = [];
    if (opts.includeAuthoredDoc) {
      archetypes.push(archetypeFromCharacterDoc(opts.includeAuthoredDoc));
    }
    for (const id of preset.archetypeIds) {
      archetypes.push(archetypeFromNpcPreset(id));
    }

    const arenaR = Math.min(20, Math.max(10, preset.arenaRadiusM * (this.count > 180 ? 1.05 : 0.78)));
    this.sim = new PlajahCrowdSimulation({
      seed: opts.seed ?? 20260417,
      count: this.count,
      presetId: this.presetId,
      arenaRadiusM: arenaR,
      flowMode: preset.flowMode,
      archetypes,
      heroClearRadiusM: opts.heroClearRadiusM ?? 2.05,
      maxHeroPromotions: 6,
    });

    // Warm up 12 fixed ticks so stride cycles and group lanes are naturally in motion immediately
    for (let i = 0; i < 12; i++) {
      this.lastTelemetry = this.sim.step(1 / 60);
    }

    this.renderer = new PlajahCrowdRenderer(Math.max(64, this.count));
    this.renderer.syncPalettes(this.sim);
    this.renderer.updateFromSimulation(this.sim);
    this.group.add(this.renderer.group);

    const neededFloats = this.count * CROWD_AGENT_STRIDE_FLOATS;
    if (this.gpuScratch.length < neededFloats) {
      this.gpuScratch = new Float32Array(neededFloats);
    }
    const packed = packCrowdInstanceBuffer(this.sim, this.gpuScratch);
    this.lastPackedCount = packed.packedCount;

    this.active = true;
    this.group.visible = true;
    return this.getSnapshot();
  }

  stop(): void {
    this.active = false;
    this.group.visible = false;
    this.renderer?.dispose();
    this.renderer = null;
    this.sim = null;
    this.lastTelemetry = null;
    this.lastPackedCount = 0;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible && this.active;
  }

  triggerEvent(kind: CrowdWorldEventKind, x = 0, z = 0): CrowdStepTelemetry['recentBark'] {
    if (!this.sim) return null;
    this.sim.triggerWorldEvent(kind, x, z, this.sim.arenaRadiusM * 1.25);
    // Advance 1 fixed tick immediately so telemetry (`activeEvent`, initial wavefront state) is fresh on click
    this.lastTelemetry = this.sim.step(1 / 60);
    this.renderer?.updateFromSimulation(this.sim);
    return this.sim.recentBark;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, heroFocusPos: [number, number, number] = [0, 0, 0]): void {
    if (!this.active || !this.sim || !this.renderer || !this.group.visible) return;
    camera.getWorldDirection(_camFwd);
    _camUp.copy(camera.up).applyQuaternion(camera.quaternion).normalize();
    _camRight.crossVectors(_camFwd, _camUp).normalize();

    this.lastTelemetry = this.sim.step(dt, {
      camPos: [camera.position.x, camera.position.y, camera.position.z],
      camForward: [_camFwd.x, _camFwd.y, _camFwd.z],
      camRight: [_camRight.x, _camRight.y, _camRight.z],
      camUp: [_camUp.x, _camUp.y, _camUp.z],
      fovYRad: THREE.MathUtils.degToRad(camera.fov),
      aspect: camera.aspect || 16 / 9,
      heroFocusPos,
    });
    this.renderer.updateFromSimulation(this.sim);
    const packed = packCrowdInstanceBuffer(this.sim, this.gpuScratch);
    this.lastPackedCount = packed.packedCount;
  }

  exportPackage(): CrowdExportPackage | null {
    return this.sim ? this.sim.toExportPackage() : null;
  }

  getSnapshot(): CrowdStageTelemetrySnapshot {
    return {
      active: this.active,
      presetId: this.presetId,
      count: this.count,
      includeAuthored: this.includeAuthored,
      drawCalls: this.active ? 9 : 0,
      gpuBufferBytes: this.lastPackedCount * CROWD_AGENT_STRIDE_BYTES,
      packedCount: this.lastPackedCount,
      telemetry: this.lastTelemetry,
    };
  }

  dispose(): void {
    this.stop();
    this.group.parent?.remove(this.group);
    this.groundMesh.geometry.dispose();
    (this.groundMesh.material as THREE.Material).dispose();
    this.groundTex?.dispose();
  }
}
