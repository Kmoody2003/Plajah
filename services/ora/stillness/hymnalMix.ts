// The Music Council's mix pass on the hymnal bus.
//
// Every half-minute or so the runner reads the hymnal bus through the platform's Meter Bridge
// analyser (services/shared/meterAnalyser), turns the frame into the council's MeasuredMix, and asks
// the council for its deterministic, measurement-grounded advice (musicCouncilService.localAdvice,
// judged against the classical profile — wide dynamics, even tone). This file turns that advice into
// small, safe moves on the bus:
//
//   · EQ moves go half-way toward what the council asked for, per pass, so the balance drifts
//     rather than jumps; cuts down to −4 dB, boosts only to +1.5 dB.
//   · The two upper bands (presence, air) may only be CUT. Meditation has no use for a brighter
//     top — a lifted 3.5 or 10 kHz is exactly the "mosquito" the hymnal must never have.
//   · Loudness only ever comes down (the hymnal is set quiet on purpose; the council may tame an
//     over-hot passage but never push it up toward a streaming target).

import type { MusicDeliberation } from '../../melos/council/musicCouncilTypes';
import { COUNCIL_BANDS } from './hymnalSpace';

export interface MixMove {
  /** Council EQ band (Hz) and the new gain there, or a new trim. */
  freq?: number;
  gainDb?: number;
  trimDb?: number;
  who: string;
  text: string;
}

const PERSONA_NAME: Record<string, string> = { MIX: 'Mix Engineer', MASTER: 'Master Engineer', PRODUCER: 'Producer', MUSICIAN: 'Musician', COMPOSER: 'Composer' };
const round = (x: number) => Math.round(x * 4) / 4;

export function planMixMoves(d: MusicDeliberation, bandGain: (freq: number) => number, trimDb: number): MixMove[] {
  const moves: MixMove[] = [];
  for (const m of d.plan) {
    const a = m.apply;
    if (!a) continue;
    const who = `Music Council · ${PERSONA_NAME[m.personaId ?? 'MIX'] ?? 'Mix Engineer'}`;
    if (a.kind === 'eq') {
      const freq = COUNCIL_BANDS.find((f) => f === a.freq);
      if (!freq) continue;
      const now = bandGain(freq);
      const ceiling = freq >= 3500 || freq <= 45 ? 0 : 1.5;  // the top (and the sub) are cut-only
      const next = round(Math.max(-4, Math.min(ceiling, now + a.gainDb * 0.5)));
      if (Math.abs(next - now) < 0.25) continue;
      const hz = freq >= 1000 ? `${freq / 1000} kHz` : `${freq} Hz`;
      moves.push({ freq, gainDb: next, who, text: `${m.text} → ${next > 0 ? '+' : ''}${next} dB at ${hz}.` });
    } else if (a.kind === 'loudness' && a.trimDb < 0) {
      const next = round(Math.max(-9, Math.min(0, trimDb + a.trimDb * 0.5)));
      if (Math.abs(next - trimDb) < 0.25) continue;
      moves.push({ trimDb: next, who, text: `${m.text} → bus trim ${next} dB.` });
    }
  }
  return moves.slice(0, 3);
}
