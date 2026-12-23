// Era Clash first playthroughs. 2D = the fighter hub (public/games/era-clash/index.html, plain JS, loads the
// prebuilt public/games/shared/plajah-playthrough.js). 3D = Falling Petal, the Haru quest brawler (games/era-clash-3d).
import type { PlaythroughScript } from '../coach';

export const ERA_CLASH_2D_PLAYTHROUGH: PlaythroughScript = {
  game: 'era-clash-2d', version: 'v1', title: 'Era Clash', accent: '#f43f5e', placement: 'below-hud',
  intro: { title: 'First fight', body: 'Learn the basics against a real opponent. The fight keeps going while you learn — skip any time.' },
  steps: [
    { id: 'move', title: 'Move', body: 'Step in and out of range.', kbm: ['A', 'D'], pad: ['Left stick'], touch: ['◀ ▶'], until: 'move' },
    { id: 'jump', title: 'Jump', body: 'Hop over low attacks.', kbm: ['W'], pad: ['Stick up'], touch: ['JUMP'], until: 'jump' },
    { id: 'punch', title: 'Punch', body: 'Fast and safe. Hold a direction for hooks and uppercuts.', kbm: ['F'], pad: ['X', 'Heavy: Y'], touch: ['PUNCH'], until: 'punch', count: 2 },
    { id: 'kick', title: 'Kick', body: 'Longer reach, a little slower.', kbm: ['G'], pad: ['A', 'Heavy: B'], touch: ['KICK'], until: 'kick', count: 2 },
    { id: 'block', title: 'Block', body: 'Hold to block. Block just as a hit lands to parry.', kbm: ['Hold S'], pad: ['Hold LT'], touch: ['BLOCK'], until: 'block_hit', hint: 'Hold block while your opponent attacks.', timeoutMs: 60_000 },
    { id: 'dash', title: 'Dash', body: 'Close the gap in a blink.', kbm: ['E'], pad: ['Right stick'], touch: ['DASH'], until: 'dash' },
    { id: 'special', title: 'Special move', body: 'Each fighter has signature specials.', kbm: ['R', 'T', 'C', 'V'], pad: ['RB + a direction'], touch: ['SPECIAL'], until: 'special' },
    { id: 'ko', title: 'Win the round', body: 'Empty their health bar. Full meter + Punch & Kick = super.', until: ['round_won', 'round_end'], timeoutMs: 180_000 },
  ],
  outro: { title: 'Ready for the Tales.', body: 'How to Play on the menu has every move. Add ?tutorial=1 to replay this.' },
};

export const ERA_CLASH_3D_PLAYTHROUGH: PlaythroughScript = {
  game: 'era-clash-3d', version: 'v1', title: 'Falling Petal', accent: '#f472b6', placement: 'side', compactAfterMs: 6000,
  steps: [
    { id: 'move', title: 'Move', body: 'Haru runs with Shift (or click the left stick to toggle running).', kbm: ['W', 'A', 'S', 'D'], pad: ['Left stick', 'Click L3 to run'], touch: ['Stick'], until: 'move' },
    { id: 'punch', title: 'Punch', body: 'Chain punches for a combo.', kbm: ['Left mouse', 'J'], pad: ['X'], touch: ['PUNCH'], until: 'punch', count: 2 },
    { id: 'kick', title: 'Kick', body: 'Mix kicks into the chain.', kbm: ['Right mouse', 'K'], pad: ['Y'], touch: ['KICK'], until: 'kick' },
    { id: 'blade', title: 'Katana', body: 'Heavy, wide cuts.', kbm: ['E', 'Middle mouse'], pad: ['RT'], touch: ['BLADE'], until: 'blade' },
    { id: 'block', title: 'Block', body: 'Hold to block. Time it as the hit lands for a perfect block.', kbm: ['Hold Q'], pad: ['Hold LT'], touch: ['BLOCK'], until: 'block' },
    { id: 'roll', title: 'Roll', body: 'Roll through attacks.', kbm: ['C'], pad: ['B'], touch: ['ROLL'], until: 'roll' },
    { id: 'combo', title: 'Land a combo', body: 'Hit an enemy 3 times without getting hit.', until: 'combo3', hint: 'Get close and alternate punch and kick.', timeoutMs: 120_000 },
    { id: 'super', title: 'Super', body: 'When the meter is full, unleash it.', kbm: ['F'], pad: ['LB + RB'], touch: ['SUPER'], until: ['super', 'super_empty'], hint: 'Land hits to fill the meter.', timeoutMs: 120_000 },
  ],
};
