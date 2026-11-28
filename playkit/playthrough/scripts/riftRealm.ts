// VESSELBOUND (Rift Realm) first playthrough. Signals are emitted from games/rift-realm/src/main.ts at the line the
// action really fires (see docs/GAME_TELEMETRY.md → "Hook map"). Copy is placeholder-tone; Kenne owns the canon voice.
import type { PlaythroughScript } from '../coach';

export const RIFT_REALM_PLAYTHROUGH: PlaythroughScript = {
  game: 'rift-realm', version: 'v1', title: 'VESSELBOUND', accent: '#7dd3fc',
  intro: { title: 'Wake, vessel.', body: 'A short walk through what this body can do. Every step happens in the real world — skip any time.' },
  steps: [
    { id: 'move', title: 'Move', body: 'Walk the clearing.', kbm: ['W', 'A', 'S', 'D'], pad: ['Left stick'], touch: ['Left thumb: drag'], until: 'move', hint: 'Hold a direction for a moment.' },
    { id: 'look', title: 'Look around', body: 'Turn to take in the Rift.', kbm: ['Mouse'], pad: ['Right stick'], touch: ['Right thumb: drag'], until: 'look', hint: 'Click the game first so it can capture the mouse.' },
    { id: 'jump', title: 'Jump — then jump again', body: 'Jump, and press again in the air for a double jump.', kbm: ['Space', 'Space'], pad: ['A', 'A'], touch: ['JUMP', 'JUMP'], until: 'double_jump', hint: 'Press jump a second time near the top of the first jump.' },
    { id: 'glide', title: 'Open your wings', body: 'Jump and hold it in the air to glide.', kbm: ['Hold Space'], pad: ['Hold A'], touch: ['Hold JUMP'], until: 'glide', hint: 'Jump from something high, then keep holding jump.' },
    { id: 'dash', title: 'Dash', body: 'A burst of speed — and your dodge.', kbm: ['Shift'], pad: ['B'], touch: ['DASH'], until: 'dash' },
    { id: 'fire', title: 'Fire', body: 'Shoot on the beat for stronger hits.', kbm: ['Left mouse'], pad: ['RT'], touch: ['FIRE'], until: 'fire', count: 3, hint: 'Shots land harder when you fire with the music.' },
    { id: 'melee', title: 'Strike up close', body: 'Light and heavy strikes. Guard to block and parry.', kbm: ['F light', 'G heavy', 'Right mouse'], pad: ['X'], touch: ['STRIKE'], until: 'melee', count: 2 },
    { id: 'surge', title: 'Soul Surge', body: 'When resonance is full, release it all at once.', kbm: ['Q'], pad: ['Y'], touch: ['SURGE'], until: ['surge', 'surge_empty'], hint: 'Land hits to build resonance first — the ring around your crosshair fills.', timeoutMs: 120_000 },
    { id: 'grapple', title: 'Grapple', body: 'Aim at a ledge or branch and pull yourself to it.', kbm: ['E'], pad: ['LB'], touch: ['GRAPPLE'], until: 'grapple', hint: 'Look at something above you within reach.' },
    { id: 'forage', title: 'Live off the forest', body: 'Hold to eat what grows here. Some heals. Some does not.', kbm: ['Hold H'], pad: ['Hold D-pad up'], touch: ['Hold EAT'], until: ['forage', 'bag_open'], hint: 'Walk up to a glowing plant or mushroom. Press I to open your bag.', timeoutMs: 75_000 },
  ],
  outro: { title: 'The Rift is open.', body: 'Pause any time for the full controls. Replay this tutorial from the pause menu.' },
};
