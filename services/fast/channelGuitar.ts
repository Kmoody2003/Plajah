// Which guitar the FAST music channels play: FULGUR, the physically modeled electric guitar with
// lab-simulated tube amps (param block 3100), on the seats that were LYRA's older guitar patches.
//
// Same rule as the channel basses (channelBass.ts): FULGUR plays only in builds that carry it
// (instrumentFactory INSTRUMENTS); otherwise, and on the TV-native tier, the style's own seat plays
// as `fallback`. The server and the player make the same choice from the same code. Pure: no audio.

import { INSTRUMENTS } from '../melos/beats/instrumentFactory';

export interface ChannelGuitarChoice {
  /** Which seat of the style the guitar takes. */
  seat: 'harmony' | 'lead' | 'uniqueSolo';
  /** FULGUR preset ids (instruments/fulgur/presets.ts); one is drawn per song. */
  presets: string[];
  credit: string;
}

/** Pulse 8.3, by style id. Nylon/flamenco seats stay on LYRA: FULGUR is an electric guitar.
 *  Only presets that render live in a Hybrid phrase budget (<= ~0.35x real time per stem, measured). */
export const PULSE_GUITAR: Record<string, ChannelGuitarChoice[]> = {
  'funk-disco': [{ seat: 'harmony', presets: ['funk-scratch', 'funk-chicken-pick'], credit: 'FULGUR funk guitar' }],
  'french-house': [
    { seat: 'harmony', presets: ['funk-scratch', 'funk-chicken-pick'], credit: 'FULGUR disco guitar' },
    { seat: 'uniqueSolo', presets: ['blues-texas-single', 'lead-singing-neck'], credit: 'FULGUR single-coil lead' },
  ],
  'neo-soul': [{ seat: 'lead', presets: ['funk-neosoul-neck', 'jazz-semi-warm'], credit: 'FULGUR neo-soul guitar' }],
  'trap-soul': [{ seat: 'uniqueSolo', presets: ['clean-arpeggio-shimmer', 'funk-neosoul-neck'], credit: 'FULGUR clean guitar' }],
  // The crunch stacks (classic-crunch-stack, hot-rod, drop-D) render at ~0.65x real time per stem,
  // which alone pushes a live song off Hybrid; the tweed breakup drives at ~0.2x.
  'rock-drive': [{ seat: 'harmony', presets: ['blues-tweed-breakup'], credit: 'FULGUR rhythm guitar' }],
  afrobeats: [{ seat: 'harmony', presets: ['clean-glass-single', 'funk-chicken-pick'], credit: 'FULGUR highlife guitar' }],
  'anime-jpop': [{ seat: 'uniqueSolo', presets: ['lead-singing-neck', 'blues-chime-lead'], credit: 'FULGUR singing lead guitar' }],
  kpop: [{ seat: 'uniqueSolo', presets: ['clean-arpeggio-shimmer', 'funk-neosoul-neck'], credit: 'FULGUR shimmer guitar' }],
};

export function guitarAvailable(installed: readonly { type: string; ready?: boolean }[] = INSTRUMENTS): boolean {
  return installed.some((d) => d.type === 'fulgur' && d.ready !== false);
}

/** The FULGUR seats for a song: [{ seat, preset, credit }], or [] when the style has none / no FULGUR. */
export function pulseGuitarsFor(
  styleId: string,
  seed: number,
  installed?: readonly { type: string; ready?: boolean }[],
): Array<{ seat: ChannelGuitarChoice['seat']; preset: string; credit: string }> {
  const choices = PULSE_GUITAR[styleId];
  if (!choices || !guitarAvailable(installed)) return [];
  return choices.map((c, i) => ({
    seat: c.seat,
    preset: c.presets[((Math.imul((seed + i * 0x632be5ab) ^ 0x27d4eb2f, 2654435761) >>> 0) % c.presets.length)],
    credit: c.credit,
  }));
}
