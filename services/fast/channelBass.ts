// Which bass the FAST music channels play, per genre: the new physical and glitch basses where they
// fit, the BAJO synth bass (which Kenne likes) where it already does the job.
//
//   upright — the physical upright bass (rust/plajah-audio upright.rs, BANDSTAND piece 7: modal
//             stiff string, fingerboard contact, body modes). Jazz: Blue Lantern 8.9's chair
//             `jzBass` and Pulse 8.3's jazz-club style.
//   gravis  — GRAVIS, the physical electric bass (param block 3200): soul, funk, rock, neo-soul,
//             reggae and afrobeat grooves on Pulse 8.3.
//   klasma  — KLASMA, the glitch/bass synth (param block 3300): dubstep, riddim, drum & bass,
//             trap and glitch on Pulse 8.3.
//
// GRAVIS and KLASMA ship as Chora instruments (instrumentFactory INSTRUMENTS). Until a build carries
// one, `engineAvailable` says no and the channel keeps the style's own bass seat, so the song still
// plays — and the claimed Chora project still matches what aired, because the server and the player
// make the same choice from the same code. Pure: no audio, no DOM.

import { INSTRUMENTS } from '../melos/beats/instrumentFactory';

export type ChannelBassEngine = 'upright' | 'gravis' | 'klasma';

export interface ChannelBassChoice {
  engine: ChannelBassEngine;
  /** Preset ids of the engine's own bank (GRAVIS/KLASMA presets.ts); one is drawn per song. */
  presets: string[];
  /** Shown on the lower third and in the Chora project ("Bass — …"). */
  credit: string;
}

/** Is this bass engine in this build? The upright lives in the shared DSP core (BANDSTAND). */
export function engineAvailable(engine: ChannelBassEngine, installed: readonly { type: string; ready?: boolean }[] = INSTRUMENTS): boolean {
  if (engine === 'upright') return true;
  return installed.some((d) => d.type === engine && d.ready !== false);
}

const UPRIGHT: ChannelBassChoice = { engine: 'upright', presets: ['gut-strings'], credit: 'Upright Bass, gut strings (physical)' };

/** Pulse 8.3, by style id. Styles not listed keep their own seat (house/techno/trance BAJO). */
export const PULSE_BASS: Record<string, ChannelBassChoice> = {
  // jazz: the physical upright, same instrument as Blue Lantern's bassist
  'jazz-club': UPRIGHT,
  // bass music: KLASMA
  'dubstep-wobble': { engine: 'klasma', presets: ['wob-classic-18', 'wob-triplet', 'wob-stepped', 'growl-fm-classic'], credit: 'KLASMA wobble' },
  riddim: { engine: 'klasma', presets: ['vowel-riddim-ah', 'wob-gated', 'growl-fm-yoi', 'vowel-chatter'], credit: 'KLASMA riddim' },
  'liquid-dnb': { engine: 'klasma', presets: ['reese-liquid', 'reese-classic', 'reese-sub-heavy', 'reese-wide'], credit: 'KLASMA reese' },
  glitchcore: { engine: 'klasma', presets: ['growl-digital-chew', 'neuro-bitgrind', 'wob-random', 'growl-idm-shard'], credit: 'KLASMA glitch bass' },
  'trap-festival': { engine: 'klasma', presets: ['sub-808-distorted', 'sub-808-punch', 'growl-trap-bark'], credit: 'KLASMA 808' },
  'booty-bass': { engine: 'klasma', presets: ['sub-808-punch', 'sub-808-long'], credit: 'KLASMA 808' },
  'trap-soul': { engine: 'klasma', presets: ['sub-808-slide', 'sub-808-long'], credit: 'KLASMA 808 slide' },
  'future-bass': { engine: 'klasma', presets: ['wob-future-chord', 'growl-glassy', 'sub-warm'], credit: 'KLASMA future bass' },
  'uk-grime': { engine: 'klasma', presets: ['sub-triangle', 'sub-pure', 'growl-snarl-hip'], credit: 'KLASMA sub' },
  // played basslines: GRAVIS
  'funk-disco': { engine: 'gravis', presets: ['funk-thumb-seventies', 'funk-slap-active', 'soul-sixties-flats'], credit: 'GRAVIS electric bass' },
  'neo-soul': { engine: 'gravis', presets: ['neosoul-neck-pocket', 'fusion-fretless-singing'], credit: 'GRAVIS electric bass' },
  'boom-bap': { engine: 'gravis', presets: ['soul-sixties-flats', 'neosoul-neck-pocket'], credit: 'GRAVIS electric bass' },
  'rock-drive': { engine: 'gravis', presets: ['rock-classic-tube-stack', 'punk-pick-drive', 'punk-pick-clean'], credit: 'GRAVIS electric bass' },
  reggaeton: { engine: 'gravis', presets: ['reggae-dub-sub', 'studio-split-coil-di'], credit: 'GRAVIS electric bass' },
  afrobeats: { engine: 'gravis', presets: ['studio-five-string-active', 'reggae-one-drop'], credit: 'GRAVIS electric bass' },
};

/** Blue Lantern 8.9: every stop's bassist is the physical upright (services/opus/orchestraRigs jzBass). */
export const BLUE_LANTERN_BASS: ChannelBassChoice = UPRIGHT;

/** Seat engine ids the channel bass can set on a Pulse seat recipe. */
export const CHANNEL_BASS_ENGINES: readonly ChannelBassEngine[] = ['upright', 'gravis', 'klasma'];

/**
 * The bass a Pulse song plays: { engine, preset, credit } when the style has a new-bass choice and
 * the engine is installed, else null (keep the style's seat). The preset is drawn by the song seed.
 */
export function pulseBassFor(
  styleId: string,
  seed: number,
  installed?: readonly { type: string; ready?: boolean }[],
): { engine: ChannelBassEngine; preset: string; credit: string } | null {
  const choice = PULSE_BASS[styleId];
  if (!choice || !engineAvailable(choice.engine, installed)) return null;
  const preset = choice.presets[((Math.imul(seed ^ 0x5bd1e995, 2246822519) >>> 0) % choice.presets.length)];
  return { engine: choice.engine, preset, credit: choice.credit };
}
