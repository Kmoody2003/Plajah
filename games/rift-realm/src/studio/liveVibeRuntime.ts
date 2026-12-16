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
  type BehaviorHudSnapshot,
  type CoBuildRole,
  type PeerAvatarState,
} from '../../../../services/gamestudio/runtime';
import { BehaviorSandbox, type SandboxPlayer } from '../../../../services/gamestudio/behaviorSandbox';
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
  /** Reset the active multiplayer game-mode round. */
  resetRound(): void;
  /** Latest multiplayer behavior HUD state (if any mode is active). */
  getBehaviorHud(): BehaviorHudSnapshot | null;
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

  const modeRoot = new THREE.Group();
  modeRoot.name = 'studio-vibe-modes';
  modeRoot.userData.noCollide = true;
  deps.scene.add(modeRoot);

  // Reusable 3D mode visuals (King of the Hill beacon, Floor Is Lava magma plane, Jump Pads, Orbs)
  const hillGroup = new THREE.Group();
  hillGroup.visible = false;
  const hillRingMat = new THREE.MeshBasicNodeMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.78 });
  const hillBeamMat = new THREE.MeshBasicNodeMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.14, side: THREE.DoubleSide });
  const hillRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 10, 48), hillRingMat);
  hillRing.rotation.x = Math.PI / 2;
  hillRing.position.y = 0.2;
  const hillBeam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 9, 32, 1, true), hillBeamMat);
  hillBeam.position.y = 4.5;
  hillGroup.add(hillRing, hillBeam);
  modeRoot.add(hillGroup);

  const lavaMat = new THREE.MeshBasicNodeMaterial({ color: 0xff4500, transparent: true, opacity: 0.62, side: THREE.DoubleSide });
  const lavaPlane = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), lavaMat);
  lavaPlane.rotation.x = -Math.PI / 2;
  lavaPlane.visible = false;
  modeRoot.add(lavaPlane);

  const padMeshes = new Map<string, THREE.Mesh>();
  const orbMeshes = new Map<string, THREE.Mesh>();
  const padGeo = new THREE.CylinderGeometry(1, 1.15, 0.24, 18);
  const padMat = new THREE.MeshBasicNodeMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
  const orbGeo = new THREE.OctahedronGeometry(0.58, 0);
  const orbMat = new THREE.MeshBasicNodeMaterial({ color: 0xfbbf24 });

  const peers = new Map<number, PeerVisual>();
  const peerMeta = new Map<number, PeerAvatarState>();
  const propMap = new Map<string, THREE.Object3D>();
  let currentPhysics: Required<LevelPhysics> = deps.initialLevel
    ? effectivePhysics(deps.initialLevel)
    : { ...DEFAULT_PHYSICS };
  let poseTimer = 0;
  let hudTimer = 0;
  let modeClock = 0;
  let lastHud: BehaviorHudSnapshot | null = null;
  let lastHudKey = '';

  const postHud = (hud: BehaviorHudSnapshot | null, force = false) => {
    lastHud = hud;
    if (!inStudio) return;
    const key = hud ? JSON.stringify(hud) : 'null';
    if (!force && key === lastHudKey) return;
    lastHudKey = key;
    window.parent.postMessage({ source: GAME_SOURCE, type: 'behaviorHud', hud }, '*');
  };

  const sandbox = new BehaviorSandbox({
    applyImpulse: (seat, [ix, iy, iz]) => {
      if (seat === -1) deps.player.applyVibeImpulse(ix, iy, iz);
    },
    setPhysics: (patch) => {
      currentPhysics = {
        gravity: patch.gravity === undefined ? currentPhysics.gravity : patch.gravity,
        timeScale: patch.timeScale === undefined ? currentPhysics.timeScale : patch.timeScale,
        playerSpeedMult: patch.playerSpeedMult === undefined ? currentPhysics.playerSpeedMult : patch.playerSpeedMult,
        jumpMult: patch.jumpMult === undefined ? currentPhysics.jumpMult : patch.jumpMult,
        bounciness: patch.bounciness === undefined ? currentPhysics.bounciness : patch.bounciness,
      };
      syncPhysicsToPlayer();
    },
    setLook: (patch) => applyLookPatch(patch),
    spawnEntity: (id, prefab, pos) => {
      const existing = propMap.get(id);
      if (existing) liveProps.remove(existing);
      const mesh = instanceGroup({ id, prefab, pos, rot: [0, 0, 0], scale: [1, 1, 1] });
      liveProps.add(mesh);
      propMap.set(id, mesh);
      deps.collision.rebuild();
    },
    despawnEntity: (id) => {
      const existing = propMap.get(id);
      if (existing) {
        liveProps.remove(existing);
        propMap.delete(id);
        deps.collision.rebuild();
      }
    },
    toast: (msg, color) => deps.onToast?.(msg, color),
  });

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
          gravity: 'gravity' in patch ? (patch.gravity ?? DEFAULT_PHYSICS.gravity) : currentPhysics.gravity,
          timeScale: 'timeScale' in patch ? (patch.timeScale ?? DEFAULT_PHYSICS.timeScale) : currentPhysics.timeScale,
          playerSpeedMult: 'playerSpeedMult' in patch ? (patch.playerSpeedMult ?? DEFAULT_PHYSICS.playerSpeedMult) : currentPhysics.playerSpeedMult,
          jumpMult: 'jumpMult' in patch ? (patch.jumpMult ?? DEFAULT_PHYSICS.jumpMult) : currentPhysics.jumpMult,
          bounciness: 'bounciness' in patch ? (patch.bounciness ?? DEFAULT_PHYSICS.bounciness) : currentPhysics.bounciness,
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
      case 'putBehavior': {
        const res = sandbox.putBehavior(op.behavior);
        if (res.ok) deps.onToast?.(`MODE LIVE · ${op.behavior.name.toUpperCase()}`, '#fbbf24');
        postHud(sandbox.getPrimaryHud(), true);
        return false;
      }
      case 'removeBehavior': {
        sandbox.removeBehavior(op.behaviorId);
        postHud(sandbox.getPrimaryHud(), true);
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
      peerMeta.set(p.seat, p);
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
        peerMeta.delete(seat);
      }
    }
  };

  // Apply initial physics/look/behaviors from the studio project immediately on boot
  syncPhysicsToPlayer();
  if (deps.initialLevel?.look) applyLookPatch(deps.initialLevel.look);
  if (deps.initialLevel?.behaviors?.length) {
    sandbox.setBehaviors(deps.initialLevel.behaviors);
    postHud(sandbox.getPrimaryHud(), true);
  }

  const unsubscribe = inStudio
    ? attachStudioLiveChannel({
        onLevel: (level) => {
          currentPhysics = effectivePhysics(level);
          syncPhysicsToPlayer();
          if (level.look) applyLookPatch(level.look);
          sandbox.setBehaviors(level.behaviors ?? []);
          postHud(sandbox.getPrimaryHud(), true);
        },
        onLiveOp: (op, _seq, authorName) => handleOp(op, authorName),
        onPeerStates: handlePeers,
        onResetRound: () => {
          sandbox.resetRound();
          postHud(sandbox.getPrimaryHud(), true);
        },
      })
    : () => {};

  const syncModeVisuals = (dt: number) => {
    modeClock += dt;
    const v = sandbox.getVisuals();

    // King of the Hill glowing beacon
    if (v.hillZone) {
      hillGroup.visible = true;
      hillGroup.position.set(v.hillZone.center[0], v.hillZone.center[1], v.hillZone.center[2]);
      hillRing.scale.set(v.hillZone.radius, v.hillZone.radius, 1);
      hillBeam.scale.set(v.hillZone.radius, 1, v.hillZone.radius);
      const col = v.hillZone.contested ? 0xf97316 : v.hillZone.holderSeat !== null ? 0xfbbf24 : 0x38bdf8;
      hillRingMat.color.setHex(col);
      hillBeamMat.color.setHex(col);
      hillBeamMat.opacity = 0.12 + Math.sin(modeClock * 4) * 0.04;
    } else {
      hillGroup.visible = false;
    }

    // Floor Is Lava rising molten plane
    if (v.lavaY !== undefined && v.lavaY !== null) {
      lavaPlane.visible = true;
      lavaPlane.position.y = v.lavaY;
      lavaMat.opacity = 0.56 + Math.sin(modeClock * 5) * 0.07;
    } else {
      lavaPlane.visible = false;
    }

    // Jump Pad discs
    const seenPads = new Set<string>();
    for (const pad of v.pads) {
      seenPads.add(pad.id);
      let m = padMeshes.get(pad.id);
      if (!m) {
        m = new THREE.Mesh(padGeo, padMat);
        modeRoot.add(m);
        padMeshes.set(pad.id, m);
      }
      m.position.set(pad.pos[0], pad.pos[1] + 0.14, pad.pos[2]);
      m.scale.set(pad.radius, 1 + Math.sin(modeClock * 6) * 0.15, pad.radius);
    }
    for (const [id, m] of [...padMeshes.entries()]) {
      if (!seenPads.has(id)) {
        modeRoot.remove(m);
        padMeshes.delete(id);
      }
    }

    // Floating energy orbs
    const seenOrbs = new Set<string>();
    for (const orb of v.orbs) {
      seenOrbs.add(orb.id);
      let m = orbMeshes.get(orb.id);
      if (!m) {
        m = new THREE.Mesh(orbGeo, orbMat);
        modeRoot.add(m);
        orbMeshes.set(orb.id, m);
      }
      m.position.set(orb.pos[0], orb.pos[1] + Math.sin(modeClock * 3.5 + orb.pos[0]) * 0.28, orb.pos[2]);
      m.rotation.y = modeClock * 2.2;
    }
    for (const [id, m] of [...orbMeshes.entries()]) {
      if (!seenOrbs.has(id)) {
        modeRoot.remove(m);
        orbMeshes.delete(id);
      }
    }

    // Highlight IT peer halo in Tag mode
    for (const [seat, vis] of peers.entries()) {
      const mat = vis.halo.material as THREE.MeshBasicNodeMaterial;
      if (v.itSeat === seat) {
        mat.color.setHex(0xef4444);
        const pulse = 1.25 + Math.sin(modeClock * 10) * 0.18;
        vis.halo.scale.set(pulse, pulse, pulse);
      } else {
        mat.color.setHex(ROLE_COLOR[vis.role] ?? 0x38bdf8);
        vis.halo.scale.set(1, 1, 1);
      }
    }
  };

  return {
    getTimeScale: () => Math.max(0.05, Math.min(5.0, currentPhysics.timeScale)),
    applyOp: handleOp,
    resetRound: () => {
      sandbox.resetRound();
      postHud(sandbox.getPrimaryHud(), true);
    },
    getBehaviorHud: () => lastHud,
    update(dt: number) {
      const alpha = Math.min(1, dt * 12);
      for (const vis of peers.values()) {
        vis.group.position.lerp(vis.targetPos, alpha);
        vis.group.rotation.y += (vis.targetYaw - vis.group.rotation.y) * alpha;
        vis.phase += dt * 3.0;
        vis.halo.position.y = 2.05 + Math.sin(vis.phase) * 0.08;
      }

      // Tick Sandboxed Multiplayer Behaviors against local player + synced peers
      if (sandbox.listBehaviors().length > 0) {
        const pPos = deps.player.object.position;
        const players: SandboxPlayer[] = [
          { seat: -1, name: 'You', pos: [pPos.x, pPos.y, pPos.z], yaw: deps.player.bodyYaw, isLocal: true },
        ];
        for (const [seat, vis] of peers.entries()) {
          const meta = peerMeta.get(seat);
          players.push({
            seat,
            name: meta?.name ?? `Peer ${seat + 1}`,
            pos: [vis.group.position.x, vis.group.position.y, vis.group.position.z],
            yaw: vis.group.rotation.y,
          });
        }
        const hud = sandbox.tick(dt, players);
        syncModeVisuals(dt);
        hudTimer += dt;
        if (hudTimer >= 0.2 || hud?.winnerName !== lastHud?.winnerName) {
          hudTimer = 0;
          postHud(hud);
        }
      } else if (hillGroup.visible || lavaPlane.visible || padMeshes.size || orbMeshes.size) {
        syncModeVisuals(dt);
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
      deps.scene.remove(modeRoot);
      peers.clear();
      peerMeta.clear();
      propMap.clear();
      padMeshes.clear();
      orbMeshes.clear();
    },
  };
}
