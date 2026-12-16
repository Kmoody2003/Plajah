// components/kithParty/studioVibeBridge.ts
//
// Wave 1.5 Live Vibe & Studio bridge for Kith Kart (`kith-circuit`).
// Applies Game Studio `level` and live `applyLiveOp` (`setPhysics`, `setLook`, `batch`) straight
// onto Kith Kart's simulation `State` and 3D renderer with zero page reload.

import {
  attachStudioLiveChannel,
  GAME_SOURCE,
  isStudioMessage,
  type BehaviorHudSnapshot,
} from '../../services/gamestudio/runtime';
import { BehaviorSandbox } from '../../services/gamestudio/behaviorSandbox';
import type { Op } from '../../services/gamestudio/ops';
import {
  DEFAULT_PHYSICS,
  effectivePhysics,
  type GameLevel,
  type Look,
  type WeatherKind,
} from '../../services/gamestudio/schema';
import { STAGE_VISUAL_PRESETS } from '../../playkit/render/pipeline';
import type { State } from './engine';

export interface KithVibeLookTarget {
  applyVibeLook?: (look: { exposure?: number; fogColor?: number; fogDensity?: number }) => void;
}

const WEATHER_FOG: Record<WeatherKind, { color: number; density: number }> = {
  clear: { color: 0x2a4566, density: 0.0022 },
  rain: { color: 0x162436, density: 0.009 },
  snow: { color: 0x94a3b8, density: 0.011 },
  storm: { color: 0x0b1020, density: 0.016 },
  'neon-mist': { color: 0x1c0b2e, density: 0.014 },
};

function ensureVibe(state: State): NonNullable<State['vibe']> {
  if (!state.vibe) {
    state.vibe = { gravityScale: 1, speedMult: 1, jumpMult: 1, bounciness: 0, timeScale: 1 };
  }
  return state.vibe;
}

function applyLook(state: State, look: Look, target?: KithVibeLookTarget | null) {
  const v = ensureVibe(state);
  let fogColor: number | undefined;
  let fogDensity: number | undefined;

  if (look.preset && look.preset in STAGE_VISUAL_PRESETS) {
    const p = STAGE_VISUAL_PRESETS[look.preset];
    fogColor = p.fogTintHex;
    v.exposure = look.exposure ?? p.exposure;
  }
  if (look.exposure !== undefined && Number.isFinite(look.exposure)) {
    v.exposure = look.exposure;
  }
  if (look.weather && look.weather in WEATHER_FOG) {
    const wf = WEATHER_FOG[look.weather];
    fogColor = fogColor ?? wf.color;
    fogDensity = wf.density;
  }
  if (look.fogDensity !== undefined && Number.isFinite(look.fogDensity)) {
    fogDensity = 0.001 + look.fogDensity * 0.03;
  }
  if (fogColor !== undefined) v.fogColor = fogColor;
  if (fogDensity !== undefined) v.fogDensity = fogDensity;

  target?.applyVibeLook?.({ exposure: v.exposure, fogColor: v.fogColor, fogDensity: v.fogDensity });
}

function applyLevel(state: State, level: GameLevel, target?: KithVibeLookTarget | null) {
  const ph = effectivePhysics(level);
  const v = ensureVibe(state);
  v.gravityScale = Math.max(0.05, Math.min(4.0, Math.abs(ph.gravity) / Math.abs(DEFAULT_PHYSICS.gravity)));
  v.speedMult = Math.max(0.2, Math.min(3.5, ph.playerSpeedMult));
  v.jumpMult = Math.max(0.2, Math.min(4.0, ph.jumpMult));
  v.bounciness = Math.max(0, Math.min(0.92, ph.bounciness));
  v.timeScale = Math.max(0.1, Math.min(3.0, ph.timeScale));
  if (level.look) applyLook(state, level.look, target);
}

/** Pure/headless applicator for Studio Ops on a Kith Kart simulation State (tested directly in Node). */
export function applyKithStudioOp(
  state: State,
  op: Op,
  target?: KithVibeLookTarget | null,
  sandbox?: BehaviorSandbox | null,
): boolean {
  switch (op.op) {
    case 'batch': {
      let any = false;
      for (const sub of op.ops) {
        if (applyKithStudioOp(state, sub, target, sandbox)) any = true;
      }
      return any;
    }
    case 'setPhysics': {
      const v = ensureVibe(state);
      const ph = op.physics;
      if ('gravity' in ph) v.gravityScale = Math.max(0.05, Math.min(4.0, Math.abs(ph.gravity ?? DEFAULT_PHYSICS.gravity) / 9.81));
      if ('playerSpeedMult' in ph) v.speedMult = Math.max(0.2, Math.min(3.5, ph.playerSpeedMult ?? DEFAULT_PHYSICS.playerSpeedMult));
      if ('jumpMult' in ph) v.jumpMult = Math.max(0.2, Math.min(4.0, ph.jumpMult ?? DEFAULT_PHYSICS.jumpMult));
      if ('bounciness' in ph) v.bounciness = Math.max(0, Math.min(0.92, ph.bounciness ?? DEFAULT_PHYSICS.bounciness));
      if ('timeScale' in ph) v.timeScale = Math.max(0.1, Math.min(3.0, ph.timeScale ?? DEFAULT_PHYSICS.timeScale));
      return true;
    }
    case 'setLook': {
      applyLook(state, op.look, target);
      return true;
    }
    case 'putBehavior': {
      return Boolean(sandbox?.putBehavior(op.behavior).ok);
    }
    case 'removeBehavior': {
      sandbox?.removeBehavior(op.behaviorId);
      return Boolean(sandbox);
    }
    default:
      return false;
  }
}

/**
 * Connect a running Kith Kart session (?studio=1) to Game Studio's live Vibe channel.
 * Safe no-op outside a Studio iframe; returns a cleanup function.
 */
export function attachKithStudioVibe(state: State, target?: KithVibeLookTarget | null): () => void {
  if (typeof window === 'undefined' || window.parent === window) return () => {};
  if (new URLSearchParams(window.location.search).get('studio') !== '1') return () => {};

  const postHud = (hud: BehaviorHudSnapshot | null) => {
    window.parent.postMessage({ source: GAME_SOURCE, type: 'behaviorHud', hud }, '*');
  };

  const sandbox = new BehaviorSandbox({
    applyImpulse: (_seat, [, iy]) => {
      const human = state.players.find(r => r.human);
      if (human && iy > 0) human.hopVy = Math.max(human.hopVy, iy * 0.65);
    },
    setPhysics: (ph) => {
      applyKithStudioOp(state, { op: 'setPhysics', levelId: 'crestfall', physics: ph }, target);
    },
    setLook: (look) => {
      applyLook(state, look, target);
    },
    spawnEntity: () => {},
    despawnEntity: () => {},
    toast: () => {},
  });

  const onLevel = (e: MessageEvent) => {
    if (e.source !== window.parent || !isStudioMessage(e.data) || e.data.type !== 'level') return;
    applyLevel(state, e.data.level, target);
    sandbox.setBehaviors(e.data.level.behaviors ?? []);
    postHud(sandbox.getPrimaryHud());
  };
  window.addEventListener('message', onLevel);

  const offLive = attachStudioLiveChannel({
    onLiveOp: (op) => {
      applyKithStudioOp(state, op, target, sandbox);
      postHud(sandbox.getPrimaryHud());
    },
    onResetRound: () => {
      sandbox.resetRound();
      postHud(sandbox.getPrimaryHud());
    },
  });

  // Tick active Kith Kart Vibe modes at 5 Hz against racer positions
  const tickTimer = window.setInterval(() => {
    if (sandbox.listBehaviors().length === 0 || state.players.length === 0) return;
    const players = state.players.map((r, idx) => ({
      seat: idx,
      name: r.character,
      pos: [r.lane * 12, r.hopY, r.progress * 0.25] as [number, number, number],
      yaw: r.heading,
      isLocal: r.human,
    }));
    postHud(sandbox.tick(0.2, players));
  }, 200);

  window.parent.postMessage(
    {
      source: GAME_SOURCE,
      type: 'ready',
      defaults: {
        module: 'kith-circuit.crestfall',
        name: 'Crestfall Gardens',
        markers: [],
        zones: [],
        look: { exposure: 1.0, far: 480 },
      },
    },
    '*',
  );

  return () => {
    window.clearInterval(tickTimer);
    window.removeEventListener('message', onLevel);
    offLive();
  };
}
