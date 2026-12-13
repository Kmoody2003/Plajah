// Plajah Motorsport Apex first drive. Signals come from games/apex/src/region.ts (stepDrive input read, the
// driving keydown handler, the world map and startDrive). Automatic gearbox, no nitro — so none is taught.
import type { PlaythroughScript } from '../coach';

export const APEX_PLAYTHROUGH: PlaythroughScript = {
  game: 'apex-elohim', version: 'v1', title: 'Plajah Motorsport Apex', accent: '#f97316',
  placement: 'side', compactAfterMs: 6000, idleFadeMs: 20_000,
  intro: { title: 'Your first drive', body: 'Eight quick tips while you drive. Press Show me, or just drive: this fades on its own.' },
  steps: [
    { id: 'throttle', title: 'Throttle', body: 'Get rolling.', kbm: ['W', '↑'], pad: ['RT'], touch: ['GAS'], until: 'throttle', hint: 'The countdown has to finish before the car moves.' },
    { id: 'steer', title: 'Steer', body: 'Smooth inputs keep the tyres gripping.', kbm: ['A', 'D'], pad: ['Left stick'], touch: ['Steer pad'], until: 'steer' },
    { id: 'brake', title: 'Brake', body: 'Brake before the corner, not in it. Hold at a stop to reverse.', kbm: ['S', '↓'], pad: ['LT'], touch: ['BRAKE'], until: 'brake' },
    { id: 'handbrake', title: 'Handbrake', body: 'Flick it at speed to swing the rear around.', kbm: ['Space'], pad: ['A'], touch: ['HAND'], until: 'handbrake', hint: 'Get above 50 km/h, steer, then tap the handbrake.' },
    { id: 'camera', title: 'Camera', body: 'Cycle views — or pick one directly.', kbm: ['C', '1–5'], pad: ['Y'], touch: ['CAM'], until: 'camera' },
    { id: 'reset', title: 'Stuck? Reset', body: 'Puts you back on the road. Use it whenever you need.', kbm: ['R'], pad: ['View'], touch: ['RESET'], until: 'reset', timeoutMs: 30_000 },
    { id: 'map', title: 'The map', body: 'Find festivals, circuits and fast travel.', kbm: ['M'], pad: ['M on keyboard'], touch: ['Map'], until: 'map', timeoutMs: 45_000 },
    { id: 'event', title: 'Start an event', body: 'Exit to the menu and pick a circuit, or drive to a festival site on the map.', kbm: ['Esc'], pad: ['B / menu'], touch: ['EXIT'], until: ['race_start', 'event'], timeoutMs: 120_000 },
  ],
  outro: { title: 'See you on the grid.', body: 'Assists and controls live in Settings. Add ?tutorial=1 to the address to see this again.' },
};
