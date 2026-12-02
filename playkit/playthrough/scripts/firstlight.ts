// Project Firstlight first drive (components/sports/firstlight). Signals from FirstlightGame.tsx handlers and onPlayEnd.
// Copy follows the interface spec: explain what this simulation does, never claim real coaching authority.
import type { PlaythroughScript } from '../coach';

export const FIRSTLIGHT_PLAYTHROUGH: PlaythroughScript = {
  game: 'firstlight', version: 'v1', title: 'Project Firstlight', accent: '#fb923c',
  steps: [
    { id: 'objective', title: 'Your first drive', body: 'Reach the end zone. Cross the gold line to earn a fresh set of downs.' },
    { id: 'snap', title: 'Snap the ball', body: 'The play starts when you snap.', kbm: ['Space'], touch: ['SNAP'], until: 'snap' },
    { id: 'move', title: 'Move in the pocket', body: 'Slide away from pressure. Shift to sprint.', kbm: ['W A S D', 'Arrows'], touch: ['D-pad'], until: 'qb_move', timeoutMs: 20_000 },
    { id: 'read', title: 'Pick a receiver', body: '1 Left · 2 Middle · 3 Right. Look for "OPEN WINDOW".', kbm: ['1', '2', '3'], touch: ['Receiver buttons'], until: ['receiver', 'throw'], timeoutMs: 30_000 },
    { id: 'throw', title: 'Throw', body: 'Space for a bullet, Shift + number for a lob over the defender.', kbm: ['Space', 'Shift + 1/2/3'], touch: ['THROW', 'LOB'], until: ['throw', 'play_end'] },
    { id: 'next', title: 'Next down', body: 'The banner explains how this play resolved. Continue when ready.', kbm: ['Space'], touch: ['Continue'], until: 'next_down', timeoutMs: 45_000 },
    { id: 'first_down', title: 'Move the chains', body: 'Reach the gold line for a first down.', until: ['first_down', 'touchdown'], timeoutMs: 240_000 },
  ],
  outro: { title: 'You\'ve got it.', body: 'The Playbook button has every control. Add ?tutorial=1 to replay this.' },
};
