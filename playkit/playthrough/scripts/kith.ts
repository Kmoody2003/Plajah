// Kith Party first playthroughs (components/kithParty). One short script per game; signals come from each
// session's existing per-frame event diff (KithParty.tsx GameSession, TennisSession, KombatSession, QuestSession).
// Keys follow player 1's map; touch labels match the on-screen buttons.
import type { PlaythroughScript } from '../coach';

const ACCENT = '#fbbf24';

export const KITH_CIRCUIT_PLAYTHROUGH: PlaythroughScript = {
  game: 'kith-circuit', version: 'v1', title: 'Kith Circuit', accent: ACCENT,
  steps: [
    { id: 'gas', title: 'Go!', body: 'Hold gas to drive.', kbm: ['↑'], pad: ['RT'], touch: ['GAS'], until: 'gas' },
    { id: 'steer', title: 'Steer', body: 'Lean into the turns.', kbm: ['←', '→'], pad: ['Left stick'], touch: ['Tilt / drag'], until: 'steer' },
    { id: 'drift', title: 'Drift for a boost', body: 'Hold drift through a turn, then let go for a turbo.', kbm: ['Hold Space + steer'], pad: ['Hold A + steer'], touch: ['Hold DRIFT'], until: 'drift_boost', hint: 'Keep the drift going until the sparks change colour.', timeoutMs: 60_000 },
    { id: 'item', title: 'Use an item', body: 'Drive through a box, then use what you got.', kbm: ['Enter'], pad: ['X'], touch: ['ITEM'], until: 'item', hint: 'Item boxes float over the track.', timeoutMs: 75_000 },
    { id: 'lap', title: 'Finish the lap', body: 'Cross the line to start lap 2.', until: 'lap', timeoutMs: 180_000 },
  ],
};

export const KITH_CRYSTALS_PLAYTHROUGH: PlaythroughScript = {
  game: 'kith-crystals', version: 'v1', title: 'Kith Crystals', accent: ACCENT,
  steps: [
    { id: 'move', title: 'Move', body: 'Roam the arena.', kbm: ['Arrows'], pad: ['Left stick'], touch: ['Drag'], until: 'move' },
    { id: 'dash', title: 'Dash', body: 'A quick burst — great for stealing crystals.', kbm: ['Space'], pad: ['A'], touch: ['DASH'], until: 'dash' },
    { id: 'collect', title: 'Grab crystals', body: 'Each one is a point.', until: 'crystal', count: 3, timeoutMs: 60_000 },
    { id: 'bumper', title: 'Mind the bumpers', body: 'Bumpers knock 2 crystals loose. Most crystals in 60 seconds wins.' },
  ],
};

export const KITH_RHYTHM_PLAYTHROUGH: PlaythroughScript = {
  game: 'kith-rhythm', version: 'v1', title: 'Kith Rhythm', accent: ACCENT,
  steps: [
    { id: 'hit', title: 'Hit the notes', body: 'Press the lane as a note reaches the line.', kbm: ['1', '2', '3', '4'], pad: ['D-pad / face buttons'], touch: ['Tap the lanes'], until: 'note_hit', count: 4 },
    { id: 'perfect', title: 'Aim for PERFECT', body: 'Right on the line scores the most.', until: 'note_perfect', hint: 'Listen to the beat rather than watching the note.' },
    { id: 'combo', title: 'Build a combo', body: 'Hit 8 in a row to raise your multiplier.', until: 'combo8', timeoutMs: 75_000 },
  ],
};

export const KITH_TENNIS_PLAYTHROUGH: PlaythroughScript = {
  game: 'kith-tennis', version: 'v1', title: 'Kith Tennis', accent: ACCENT,
  steps: [
    { id: 'move', title: 'Move', body: 'Get into position.', kbm: ['Arrows'], pad: ['Left stick'], touch: ['Drag'], until: 'move' },
    { id: 'serve', title: 'Serve', body: 'Press to toss, press again at the top to strike.', kbm: ['Space', 'Space'], pad: ['A', 'A'], touch: ['TOPSPIN'], until: ['serve', 'receive'], hint: 'When it is your opponent\'s serve, just get ready to return it.' },
    { id: 'rally', title: 'Rally', body: 'Return the ball 3 times.', kbm: ['Space topspin'], pad: ['A'], touch: ['TOPSPIN'], until: 'hit', count: 3, timeoutMs: 120_000 },
    { id: 'shots', title: 'Mix your shots', body: 'Slice stays low, lob goes high. Slice then topspin = drop shot.', kbm: ['Enter slice', 'Shift lob'], pad: ['B slice', 'X lob'], touch: ['SLICE', 'LOB'], until: ['slice', 'lob'] },
    { id: 'point', title: 'Win a point', body: 'Aim away from your opponent.', until: 'point_won', timeoutMs: 180_000 },
  ],
};

export const KITH_KOMBAT_PLAYTHROUGH: PlaythroughScript = {
  game: 'kith-kombat', version: 'v1', title: 'Kith Kombat', accent: ACCENT,
  steps: [
    { id: 'drive', title: 'Drive', body: 'Gas is automatic — just steer.', kbm: ['Arrows'], pad: ['Left stick'], touch: ['Drag'], until: 'steer' },
    { id: 'drift', title: 'Drift', body: 'Swing the back out for tight turns.', kbm: ['Space'], pad: ['A'], touch: ['DRIFT'], until: 'drift' },
    { id: 'item', title: 'Grab and fire an item', body: 'Pick up a box, then fire.', kbm: ['Enter'], pad: ['X'], touch: ['ITEM'], until: 'item', timeoutMs: 60_000 },
    { id: 'hit', title: 'Land a hit', body: 'Three lives each. Last kart rolling wins.', until: 'hit', timeoutMs: 120_000 },
  ],
};

export const KITH_QUEST_PLAYTHROUGH: PlaythroughScript = {
  game: 'kith-quest', version: 'v1', title: 'Kith Quest', accent: '#86efac',
  steps: [
    { id: 'move', title: 'Run', body: 'Head right.', kbm: ['←', '→'], pad: ['Left stick'], touch: ['◀ ▶'], until: 'move' },
    { id: 'jump', title: 'Jump', body: 'Hop up onto the ledge.', kbm: ['Space'], pad: ['A'], touch: ['JUMP'], until: 'jump' },
    { id: 'double_jump', title: 'Double jump', body: 'Jump again in mid-air.', kbm: ['Space', 'Space'], pad: ['A', 'A'], touch: ['JUMP', 'JUMP'], until: 'double_jump' },
    { id: 'lash', title: 'Vine lash', body: 'Whip enemies and swing on hooks.', kbm: ['X'], pad: ['X'], touch: ['LASH'], until: 'lash' },
    { id: 'dash', title: 'Dash', body: 'Zip forward — it breaks cracked walls too.', kbm: ['Shift'], pad: ['B'], touch: ['DASH'], until: 'dash' },
    { id: 'motes', title: 'Collect motes', body: '100 motes earn an extra life.', until: 'mote', count: 5, timeoutMs: 90_000 },
  ],
};
