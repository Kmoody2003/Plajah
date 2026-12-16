// games/rift-realm/src/studio/liveVibeRuntime.ts
//
// Live Vibe & Multiplayer Co-Build bridge inside Rift Realm Play viewport.
// When launched from Plajah Game Studio (?studio=1), subscribes to `attachStudioLiveChannel`:
//   - Applies `setPhysics`, `setLook` (exposure, fog, weather, STAGE_VISUAL_PRESETS), `putInstance`,
//     `removeInstance`, `putPath`, and `batch` Ops live with ZERO iframe reload!
//   - Renders smoothly interpolated multiplayer Co-Builder / Player avatars from `peerStates`.
//   - Streams the local player's position & yaw back up (`playerPose`) at ~15 Hz so friends see you live.

import * as THREE from 'three/webgpu';
import {
  attachStudioLiveChannel,
  GAME_SOURCE,
  type CoBuildRole,
  type PeerAvatarState,
} from '../../../../services/gamestudio/runtime';
import type { Op } from '../../../../services/gamestudio/ops';
import {
  DEFAULT_PHYSICS,
  effectivePhysics,
  type GameLevel,
  type LevelPhysics,
  type Look,
  type WeatherKind,
} from '../../../../services/gamestudio/schema';
import { STAGE_VISUAL_PRESETS } from '../../../../playkit/render/pipeline';
import type { CollisionWorld } from '../collision';
import type { PlayerController } from '../player';
import { instanceGroup } from './prefabs';
import { addStudioPaths } from './projectHook';

export interface LiveVibeDeps {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGPURenderer;
  arenaGroup: THREE.Group;
  collision: CollisionWorld;
  player: PlayerController;
  initialLevel?: GameLevel | null;
  onToast?: (msg: string, color?: string) => void;
}

export interface LiveVibeHandle {
  /** Current simulation time scale multiplier (from LevelPhysics.timeScale). */
  getTimeScale(): number;
  /** Call once per rendered frame to animate peer avatars and stream local player pose. */
  update(dt: number): void;
  /** Manually apply a studio op (also used by unit tests). */
  applyOp(op: Op, authorName?: string): void;
  /** Clean up listeners and temporary scene groups. */
  dispose(): void;
}

interface PeerVisual {
  group: THREE.Group;
  halo: THREE.Mesh;
  targetPos: THREE.Vector3;
  targetYaw: number;
  role: CoBuildRole;
  phase: number;
}

const ROLE_COLOR: Record<CoBuildRole, number> = {
  host: 0xfbbf24,
  builder: 0x38bdf8,
  player: 0x4ade80,
};

const WEATHER_FOG: Record<WeatherKind, { color: number; density: number }> = {
  clear: { color: 0x1e293b, density: 0.0025 },
  rain: { color: 0x162436, density: 0.011 },
  snow: { color: 0x94a3b8, density: 0.013 },
  storm: { color: 0x0b1020, density: 0.019 },
  'neon-mist': { color: 0x1c0b2e, density: 0.016 },
};

function createPeerAvatar(role: CoBuildRole): PeerVisual {
  const group = new THREE.Group();
  const accent = ROLE_COLOR[role] ?? 0x38bdf8;

  const bodyMat = new THREE.MeshStandardNodeMaterial({ color: 0x1e2433, roughness: 0.38, metalness: 0.55 });
  const glowMat = new THREE.MeshBasicNodeMaterial({ color: accent });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 6, 12), bodyMat);
  torso.position.y = 0.85;
  torso.userData.noCollide = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), bodyMat);
  head.position.y = 1.62;
  head.userData.noCollide = true;
  group.add(head);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.14), glowMat);
  visor.position.set(0, 1.63, -0.2);
  visor.userData.noCollide = true;
  group.add(visor);

  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.035, 8, 24), glowMat);
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 2.05;
  halo.userData.noCollide = true;
  group.add(halo);

  group.userData.noCollide = true;
  return { group, halo, targetPos: new THREE.Vector3(), targetYaw: 0, role, phase: Math.random() * Math.PI * 2 };
}

export function createLiveVibeRuntime(deps: LiveVibeDeps): LiveVibeHandle {
  const inStudio = typeof window !== 'undefined'
    && new URLSearchParams(window.location.search).get('studio') === '1'
    && window.parent !== window;

  const liveProps = new THREE.Group();
  liveProps.name = 'studio-vibe-live-props';
  deps.arenaGroup.add(liveProps);

  const livePaths = new THREE.Group();
  livePaths.name = 'studio-vibe-live-paths';
  livePaths.userData.noCollide = true;
  deps.arenaGroup.add(livePaths);

  const peerRoot = new THREE.Group();
  peerRoot.name = 'studio-vibe-peers';
  peerRoot.userData.noCollide = true;
  deps.scene.add(peerRoot);

  const peers = new Map<number, PeerVisual>();
  const propMap = new Map<string, THREE.Object3D>();
  let currentPhysics: Required<LevelPhysics> = deps.initialLevel
    ? effectivePhysics(deps.initialLevel)
    : { ...DEFAULT_PHYSICS };
  let poseTimer = 0;

  const syncPhysicsToPlayer = () => {
    const gravScale = Math.max(0.05, Math.min(4.0, Math.abs(currentPhysics.gravity) / 9.81));
    deps.player.vibePhysics = {
      gravityScale: gravScale,
      playerSpeedMult: Math.max(0.2, Math.min(4.0, currentPhysics.playerSpeedMult)),
      jumpMult: Math.max(0.2, Math.min(4.0, currentPhysics.jumpMult)),
      bounciness: Math.max(0, Math.min(0.95, currentPhysics.bounciness)),
    };
  };

  const applyLookPatch = (look: Look) => {
    if (look.exposure !== undefined && Number.isFinite(look.exposure)) {
      deps.renderer.toneMappingExposure = look.exposure;
    }
    if (look.far !== undefined && Number.isFinite(look.far)) {
      deps.camera.far = Math.max(40, look.far);
      deps.camera.updateProjectionMatrix();
    }

    let fogColor: number | null = null;
    let fogDensity: number | null = null;

    if (look.preset && look.preset in STAGE_VISUAL_PRESETS) {
      const preset = STAGE_VISUAL_PRESETS[look.preset];
      fogColor = preset.fogTintHex;
      if (look.exposure === undefined) deps.renderer.toneMappingExposure = preset.exposure;
    }
    if (look.weather && look.weather in WEATHER_FOG) {
      const wf = WEATHER_FOG[look.weather];
      fogColor = fogColor ?? wf.color;
      fogDensity = wf.density;
    }
    if (look.fogDensity !== undefined && Number.isFinite(look.fogDensity)) {
      fogDensity = 0.001 + look.fogDensity * 0.035;
    }

    if (fogColor !== null || fogDensity !== null) {
      const existing = deps.scene.fog;
      const colorHex = fogColor ?? (existing instanceof THREE.FogExp2 || existing instanceof THREE.Fog ? existing.color.getHex() : 0x141824);
      const density = fogDensity ?? (existing instanceof THREE.FogExp2 ? existing.density : 0.006);
      deps.scene.fog = new THREE.FogExp2(colorHex, density);
    }
  };

  const applySingleOp = (op: Op, authorName?: string): boolean => {
    let needsCollisionRebuild = false;
    switch (op.op) {
      case 'batch': {
        for (const sub of op.ops) {
          if (applySingleOp(sub, authorName)) needsCollisionRebuild = true;
        }
        if (authorName) deps.onToast?.(`${authorName.toUpperCase()} · ${op.label.toUpperCase()}`, '#38bdf8');
        else deps.onToast?.(op.label.toUpperCase(), '#38bdf8');
        return needsCollisionRebuild;
      }
      case 'setPhysics': {
        const patch = op.physics;
        currentPhysics = {
          gravity: patch.gravity === undefined ? currentPhysics.gravity : patch.gravity,
          timeScale: patch.timeScale === undefined ? currentPhysics.timeScale : patch.timeScale,
          playerSpeedMult: patch.playerSpeedMult === undefined ? currentPhysics.playerSpeedMult : patch.playerSpeedMult,
          jumpMult: patch.jumpMult === undefined ? currentPhysics.jumpMult : patch.jumpMult,
          bounciness: patch.bounciness === undefined ? currentPhysics.bounciness : patch.bounciness,
        };
        syncPhysicsToPlayer();
        deps.onToast?.(`VIBE PHYSICS · G=${currentPhysics.gravity.toFixed(1)} · SPD=${currentPhysics.playerSpeedMult.toFixed(1)}×`, '#38bdf8');
        return false;
      }
      case 'setLook': {
        applyLookPatch(op.look);
        const tag = op.look.weather ?? op.look.preset ?? 'LOOK UPDATED';
        deps.onToast?.(`VIBE LOOK · ${String(tag).toUpperCase()}`, '#c084fc');
        return false;
      }
      case 'putInstance': {
        const existing = propMap.get(op.instance.id);
        if (existing) liveProps.remove(existing);
        const mesh = instanceGroup(op.instance);
        liveProps.add(mesh);
        propMap.set(op.instance.id, mesh);
        needsCollisionRebuild = true;
        return needsCollisionRebuild;
      }
      case 'removeInstance': {
        const existing = propMap.get(op.instanceId);
        if (existing) {
          liveProps.remove(existing);
          propMap.delete(op.instanceId);
          needsCollisionRebuild = true;
        }
        return needsCollisionRebuild;
      }
      case 'putPath': {
        addStudioPaths(livePaths, [op.path], (x, z, y) => deps.collision.groundAt(x, z, y, 40));
        return false;
      }
      default:
        return false;
    }
  };

  const handleOp = (op: Op, authorName?: string) => {
    const rebuild = applySingleOp(op, authorName);
    if (rebuild) deps.collision.rebuild();
  };

  const handlePeers = (list: PeerAvatarState[]) => {
    const seen = new Set<number>();
    for (const p of list) {
      seen.add(p.seat);
      let vis = peers.get(p.seat);
      if (!vis || vis.role !== p.role) {
        if (vis) peerRoot.remove(vis.group);
        vis = createPeerAvatar(p.role);
        vis.group.position.set(p.pos[0], p.pos[1], p.pos[2]);
        vis.group.rotation.y = p.yaw;
        peerRoot.add(vis.group);
        peers.set(p.seat, vis);
      }
      vis.targetPos.set(p.pos[0], p.pos[1], p.pos[2]);
      vis.targetYaw = p.yaw;
    }
    for (const [seat, vis] of [...peers.entries()]) {
      if (!seen.has(seat)) {
        peerRoot.remove(vis.group);
        peers.delete(seat);
      }
    }
  };

  // Apply initial physics/look from the studio project immediately on boot
  syncPhysicsToPlayer();
  if (deps.initialLevel?.look) applyLookPatch(deps.initialLevel.look);

  const unsubscribe = inStudio
    ? attachStudioLiveChannel({
        onLiveOp: (op, _seq, authorName) => handleOp(op, authorName),
        onPeerStates: handlePeers,
      })
    : () => {};

  return {
    getTimeScale: () => Math.max(0.05, Math.min(5.0, currentPhysics.timeScale)),
    applyOp: handleOp,
    update(dt: number) {
      const alpha = Math.min(1, dt * 12);
      for (const vis of peers.values()) {
        vis.group.position.lerp(vis.targetPos, alpha);
        vis.group.rotation.y += (vis.targetYaw - vis.group.rotation.y) * alpha;
        vis.phase += dt * 3.0;
        vis.halo.position.y = 2.05 + Math.sin(vis.phase) * 0.08;
      }

      if (inStudio) {
        poseTimer += dt;
        if (poseTimer >= 1 / 15) {
          poseTimer = 0;
          const pos = deps.player.object.position;
          window.parent.postMessage(
            {
              source: GAME_SOURCE,
              type: 'playerPose',
              pos: [Math.round(pos.x * 100) / 100, Math.round(pos.y * 100) / 100, Math.round(pos.z * 100) / 100],
              yaw: Math.round(deps.player.bodyYaw * 1000) / 1000,
              action: deps.player.climbing ? 'climb' : deps.player.swimming ? 'swim' : deps.player.crouched ? 'crouch' : 'move',
            },
            '*',
          );
        }
      }
    },
    dispose() {
      unsubscribe();
      deps.arenaGroup.remove(liveProps);
      deps.arenaGroup.remove(livePaths);
      deps.scene.remove(peerRoot);
      peers.clear();
      propMap.clear();
    },
  };
}
