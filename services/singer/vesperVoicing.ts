import type { PulseTrack } from '../pulse/trackGenerator';
import type { SeatRecipe } from '../pulse/styles';
import { E, env, P } from '../melos/instruments/onda/params';
import { VOLTA } from '../melos/instruments/volta/params';

// The song owns the direction. A preset is chosen only after the players have
// phrased their parts, so its attack, sustain and effects fit the written rhythm.
export function voiceVesperSession(t: PulseTrack) {
  if (!t.vocalist || !t.vocal.length) return;
  const nocturne = t.vocalist.songId === 'ps-neon-prayer';
  const smoky = t.vocalist.voice === 'vesper-smoke';
  const festival = t.style.id === 'vyra-melodic';
  if (!nocturne && !smoky && !festival) return;
  for (const seat of ['harmony','lead','pad','keys'] as const) {
    const part = t.notes.filter(n => n.seat === seat);
    if (!part.length) continue;
    const lengths = part.map(n => n.len * 60 / t.bpm).sort((a,b) => a-b);
    const seconds = lengths[Math.floor(lengths.length / 2)];
    const underVoice = part.filter(n => t.vocal.some(v => n.beat >= v.bar*4 && n.beat < (v.bar+v.bars)*4));
    const old = t.seats[seat];
    // Replace the complete patch including its inserts. A previous engine's
    // parameter numbers and saturation chain are not portable.
    let sound: SeatRecipe | undefined;
    if (seat === 'harmony' && underVoice.length && ['onda','volta','aura'].includes(old.engine)) {
      const compact = seconds < 0.32;
      sound = compact || nocturne ? {
        engine: 'onda', preset: 'Warm Jazz Poly-Keys', credit: 'ONDA (Warm Jazz Poly-Keys)',
        level: 0.54, verbSend: 0.09, delaySend: 0.035, sidechain: 0.27,
        engineParams: [[P.UNISON_WIDTH,0.6],[P.ANALOG_DRIFT,0.19],[env(0,E.RELEASE),compact ? 0.22 : 0.35]],
      } : {
        engine: 'volta', preset: 'volta-neosoul-velvet-poly', credit: 'VOLTA (Velvet Rhodes-Poly)',
        level: 0.52, verbSend: 0.12, delaySend: 0.04, sidechain: 0.24,
      };
    } else if (seat === 'pad' && ['vela','onda','volta','aura'].includes(old.engine) && underVoice.length) {
      const pulse = seconds < 0.2;
      const preset = nocturne || smoky ? 'Pulse Velvet Noir Strings' : 'Wide Warm Pad';
      sound = {
        engine: 'onda', preset, credit: 'ONDA (' + preset + ')', level: pulse ? 0.38 : 0.34,
        verbSend: 0.17, delaySend: 0, sidechain: 0.18,
        engineParams: [[P.UNISON_COUNT,3/15],[P.UNISON_DETUNE,0.12],[P.SUB_LEVEL,0],
          [env(0,E.ATTACK),pulse ? 0.07 : 0.26],[env(1,E.ATTACK),pulse ? 0.09 : 0.3],
          [env(0,E.RELEASE),pulse ? 0.23 : 0.38]],
      };
    } else if (seat === 'lead' && !underVoice.length && ['volta','onda','aura'].includes(old.engine)) {
      const singing = seconds >= 0.42;
      sound = { engine: 'volta', preset: singing ? 'volta-blade-runner-cs80' : 'volta-prog-house-pluck',
        credit: singing ? 'VOLTA (CS-80 Brass)' : 'VOLTA (Progressive House Pluck)',
        level: singing ? 0.47 : 0.44, verbSend: 0.14, delaySend: singing ? 0.13 : 0.065,
        sidechain: 0.23, engineParams: [[VOLTA.WIDTH,0.68],[VOLTA.OTA_DRIFT,0.14]] };
    } else if (seat === 'keys' && old.engine === 'clavis' && underVoice.length && (smoky || nocturne)) {
      sound = { engine: 'clavis', preset: 'nordic-felt-upright', credit: 'CLAVIS (Reykjavik Felt Upright)',
        level: 0.57, verbSend: 0.095, delaySend: 0.01, sidechain: 0.1 };
    }
    if (!sound) continue;
    t.seats[seat] = { ...sound, pan: old.pan };
    t.creditsLine = t.creditsLine.replace(old.credit, sound.credit);
  }
}
