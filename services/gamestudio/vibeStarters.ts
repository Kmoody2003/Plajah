// services/gamestudio/vibeStarters.ts
//
// Wave 2: 5 instant playable creator Vibe starters built strictly on public creator templates
// (`rift-mp-arena` and `kith-circuit`). Every starter is immediately playable, remixable via Aria,
// co-buildable in multiplayer rooms, and publishable to Community Maps — while first-party games
// (Vesselbound, Lexicon, Apex, Era Clash, Ravencrest) remain locked to Plajah.

import { createModeBehavior } from './behaviorSandbox';
import { applyOp, type Op } from './ops';
import { newPath } from './paths';
import { newProjectFor } from './runtime';
import type { GameProject } from './schema';

export interface VibeStarterDef {
  id: string;
  name: string;
  tagline: string;
  runtime: 'rift-mp-arena' | 'kith-circuit';
  badge: string;
  make: () => GameProject;
}

function applyBatch(p: GameProject, ops: Op[]): GameProject {
  let cur = p;
  for (const op of ops) {
    cur = applyOp(cur, op).project;
  }
  return cur;
}

export const VIBE_ARENA_STARTERS: readonly VibeStarterDef[] = [
  {
    id: 'starter-arena-koth',
    name: 'Arena Showdown · King of the Hill',
    tagline: 'Hold the glowing central hill against friends to reach 50 pts.',
    runtime: 'rift-mp-arena',
    badge: 'KOTH',
    make: () => {
      const base = newProjectFor('rift-mp-arena', 'Arena Showdown · KOTH');
      base.fromTemplate = 'rift-mp-arena';
      const lvl = base.levels[0].id;
      return applyBatch(base, [
        { op: 'setLook', levelId: lvl, look: { preset: 'fable-void-sanctum', skyPreset: 'amber-twilight', sunElevation: 12, exposure: 1.08, musicPrompt: 'dark fantasy arena battle 126 bpm' } },
        { op: 'setPhysics', levelId: lvl, physics: { gravity: -9.81, playerSpeedMult: 1.15, jumpMult: 1.25 } },
        { op: 'putBehavior', levelId: lvl, behavior: createModeBehavior('king-of-the-hill', { center: [0, 0, 0], radius: 6.5, targetScore: 50 }) },
      ]);
    },
  },
  {
    id: 'starter-floor-is-lava',
    name: 'Floor Is Lava · Sky-Pillars',
    tagline: 'Lunar jump physics + rising lava wave + kinetic boost pads.',
    runtime: 'rift-mp-arena',
    badge: 'LAVA',
    make: () => {
      const base = newProjectFor('rift-mp-arena', 'Floor Is Lava · Sky-Pillars');
      base.fromTemplate = 'rift-mp-arena';
      const lvl = base.levels[0].id;
      return applyBatch(base, [
        { op: 'setLook', levelId: lvl, look: { preset: 'firstlight-primetime-stadium', weather: 'storm', fogDensity: 0.25, exposure: 1.0, musicPrompt: 'boss industrial lava rush 144 bpm' } },
        { op: 'setPhysics', levelId: lvl, physics: { gravity: -4.8, playerSpeedMult: 1.2, jumpMult: 1.8, bounciness: 0.35 } },
        { op: 'putBehavior', levelId: lvl, behavior: createModeBehavior('floor-is-lava', { targetScore: 60 }) },
        { op: 'putBehavior', levelId: lvl, behavior: createModeBehavior('jump-pad-chaos', { center: [0, 0, 0], radius: 13 }) },
      ]);
    },
  },
  {
    id: 'starter-neon-tag',
    name: 'Neon Tag Playground',
    tagline: 'High-speed midnight arena tag — evade the glowing IT hunter.',
    runtime: 'rift-mp-arena',
    badge: 'TAG',
    make: () => {
      const base = newProjectFor('rift-mp-arena', 'Neon Tag Playground');
      base.fromTemplate = 'rift-mp-arena';
      const lvl = base.levels[0].id;
      return applyBatch(base, [
        { op: 'setLook', levelId: lvl, look: { preset: 'parlor-atelier-3d', skyPreset: 'neon-night', weather: 'neon-mist', fogDensity: 0.32, sunElevation: -12, musicPrompt: 'neon synthwave cyberpunk 126 bpm' } },
        { op: 'setPhysics', levelId: lvl, physics: { gravity: -9.81, playerSpeedMult: 1.55, jumpMult: 1.4 } },
        { op: 'putBehavior', levelId: lvl, behavior: createModeBehavior('tag', { targetScore: 50 }) },
      ]);
    },
  },
  {
    id: 'starter-orb-rush',
    name: 'Orb Rush Collectathon',
    tagline: 'Sunlit bouncy parkour hunt — first player to 12 glowing orbs wins.',
    runtime: 'rift-mp-arena',
    badge: 'ORBS',
    make: () => {
      const base = newProjectFor('rift-mp-arena', 'Orb Rush Collectathon');
      base.fromTemplate = 'rift-mp-arena';
      const lvl = base.levels[0].id;
      return applyBatch(base, [
        { op: 'setLook', levelId: lvl, look: { preset: 'kith-storybook-garden', skyPreset: 'clear-day', weather: 'clear', sunElevation: 54, exposure: 1.12, musicPrompt: 'chill garden lofi bounce 108 bpm' } },
        { op: 'setPhysics', levelId: lvl, physics: { gravity: -6.2, playerSpeedMult: 1.35, jumpMult: 1.65, bounciness: 0.55 } },
        { op: 'putBehavior', levelId: lvl, behavior: createModeBehavior('coin-rush', { center: [0, 0, 0], radius: 18, targetScore: 12 }) },
        { op: 'putBehavior', levelId: lvl, behavior: createModeBehavior('jump-pad-chaos', { center: [0, 0, 0], radius: 15 }) },
      ]);
    },
  },
  {
    id: 'starter-turbo-drift',
    name: 'Turbo Drift Circuit',
    tagline: 'Neon Kith Kart speedway with bouncy drifts & glowing orb pickups.',
    runtime: 'kith-circuit',
    badge: 'KART',
    make: () => {
      const base = newProjectFor('kith-circuit', 'Turbo Drift Circuit');
      base.fromTemplate = 'kith-kart';
      const lvl = base.levels[0].id;
      const track = newPath('track', [
        [28, 0, 0],
        [14, 0, 26],
        [-14, 0, 26],
        [-28, 0, 0],
        [-14, 0, -26],
        [14, 0, -26],
      ], [], true);
      track.width = 11;
      track.surface = 'asphalt';
      track.name = 'Neon Drift Loop';
      return applyBatch(base, [
        { op: 'setLook', levelId: lvl, look: { preset: 'parlor-atelier-3d', weather: 'neon-mist', fogDensity: 0.22, exposure: 1.15, musicPrompt: 'turbo house drift circuit 134 bpm' } },
        { op: 'setPhysics', levelId: lvl, physics: { gravity: -9.81, playerSpeedMult: 1.45, jumpMult: 1.5, bounciness: 0.45 } },
        { op: 'putPath', levelId: lvl, path: track },
        { op: 'putBehavior', levelId: lvl, behavior: createModeBehavior('coin-rush', { center: [0, 0, 0], radius: 22, targetScore: 15 }) },
      ]);
    },
  },
];

export function findVibeStarter(id: string): VibeStarterDef | undefined {
  return VIBE_ARENA_STARTERS.find(s => s.id === id);
}
