// Pulse 8.3 composition audit (docs/pulse/pulse-composition-plan.md §5).
//
// Generates N tracks per style headless and prints what a producer would hear wrong:
//   • clash%      held lead notes (>= half a beat) that rub against the harmony: not a sounding chord
//                 tone, and a semitone from the bass or from the chord's 3rd/5th, or a tritone from the bass.
//                 Added 9ths/11ths in the voicing are NOT counted as rubs (that is colour, not a clash).
//   • strong%     lead notes on strong 16ths (0/4/8/12) that are chord tones.
//   • hooks       distinct Drop-1 hook fingerprints (rhythm + intervals) across the N seeds.
//   • progs       distinct progressions across the N seeds.
//   • lead/drop   average lead notes per drop bar.
//   • range       average lead range in semitones (drop 1).
//
// Usage:  npx tsx scripts/pulse/audit.ts [seedsPerStyle=12] [styleId,...] [--legacy] [--json out.json]

import { generatePulseTrack, makeStandalonePlan, type PulseTrack } from '../../services/pulse/trackGenerator';
import { PULSE_STYLES } from '../../services/pulse/styles';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const jsonIdx = args.indexOf('--json');
const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : undefined;
const pos = args.filter((a, i) => !a.startsWith('--') && (jsonIdx < 0 || i !== jsonIdx + 1));
const seedsPerStyle = Number(pos[0] ?? 12);
const only = pos[1] ? new Set(pos[1].split(',')) : null;
const composer: 'written' | 'legacy' = args.includes('--legacy') ? 'legacy' : 'written';

const pc = (m: number) => ((m % 12) + 12) % 12;
const dist = (a: number, b: number) => { const d = Math.abs(pc(a) - pc(b)); return Math.min(d, 12 - d); };

export interface StyleAudit {
  style: string;
  clashPct: number;
  strongChordTonePct: number;
  distinctHooks: number;
  distinctProgs: number;
  leadPerDropBar: number;
  rangeSemis: number;
}

function sounding(track: PulseTrack, seat: string[], beat: number) {
  return track.notes.filter((n) => seat.includes(n.seat) && n.beat <= beat + 0.02 && n.beat + n.len > beat + 0.02);
}

export function auditTrack(track: PulseTrack) {
  const leads = track.notes.filter((n) => n.seat === 'lead');
  let held = 0, clash = 0, strong = 0, strongCt = 0;
  for (const n of leads) {
    const harm = sounding(track, ['harmony', 'pad'], n.beat);
    const bassNotes = sounding(track, ['bass'], n.beat);
    // With no bass playing (intro, build, breakdown), the lowest sounding chord note is the bass.
    const lowNotes = bassNotes.length ? bassNotes : harm;
    const bass = lowNotes.length ? lowNotes.reduce((a, b) => (a.midi < b.midi ? a : b)).midi : undefined;
    const chordPcs = new Set(harm.map((h) => pc(h.midi)));
    if (bass !== undefined) chordPcs.add(pc(bass));
    const isChordTone = chordPcs.has(pc(n.midi));
    const step = Math.round((n.beat % 4) * 4);
    if (step % 4 === 0 && chordPcs.size) { strong++; if (isChordTone) strongCt++; }
    if (n.len < 0.5 || !chordPcs.size) continue;
    held++;
    if (isChordTone) continue;
    let rub = false;
    if (bass !== undefined) {
      if (dist(n.midi, bass) === 1 || dist(n.midi, bass) === 6) rub = true;
      // 3rd and 5th above the bass that are actually sounding
      for (const p of chordPcs) {
        const iv = pc(p - bass);
        if ((iv === 3 || iv === 4 || iv === 7) && dist(n.midi, p) === 1) rub = true;
      }
    } else {
      for (const p of chordPcs) if (dist(n.midi, p) === 1) rub = true;
    }
    if (rub) clash++;
  }
  const drop1 = track.sections.find((s) => s.section === 'drop');
  const dropBars = track.sections.filter((s) => s.section === 'drop').reduce((a, s) => a + s.bars, 0);
  const inDrops = leads.filter((n) => track.sections.some((s) => s.section === 'drop' && n.beat >= s.startBar * 4 && n.beat < (s.startBar + s.bars) * 4));
  const d1 = drop1 ? leads.filter((n) => n.beat >= drop1.startBar * 4 && n.beat < (drop1.startBar + drop1.bars) * 4) : [];
  // Fingerprint: first 12 drop-1 notes as (16th position in bar, interval from previous note)
  const fp = d1.slice(0, 12).map((n, i) => `${Math.round((n.beat % 4) * 4)}:${i ? n.midi - d1[i - 1].midi : 0}`).join(',');
  const range = d1.length ? Math.max(...d1.map((n) => n.midi)) - Math.min(...d1.map((n) => n.midi)) : 0;
  return { held, clash, strong, strongCt, fp, prog: track.progression.romanDisplay, leadInDrops: inDrops.length, dropBars, range };
}

export function auditStyle(styleId: string, seeds: number, mode: 'written' | 'legacy' = 'written'): StyleAudit {
  let held = 0, clash = 0, strong = 0, strongCt = 0, lead = 0, bars = 0, range = 0;
  const fps = new Set<string>();
  const progs = new Set<string>();
  for (let s = 1; s <= seeds; s++) {
    const t = generatePulseTrack(makeStandalonePlan({ seed: (s * 2654435761) >>> 0, styleId: styleId as never }), { composer: mode });
    const a = auditTrack(t);
    held += a.held; clash += a.clash; strong += a.strong; strongCt += a.strongCt;
    lead += a.leadInDrops; bars += a.dropBars; range += a.range;
    fps.add(a.fp); progs.add(a.prog);
  }
  return {
    style: styleId,
    clashPct: held ? Math.round((1000 * clash) / held) / 10 : 0,
    strongChordTonePct: strong ? Math.round((100 * strongCt) / strong) : 0,
    distinctHooks: fps.size,
    distinctProgs: progs.size,
    leadPerDropBar: bars ? Math.round((10 * lead) / bars) / 10 : 0,
    rangeSemis: Math.round(range / seeds),
  };
}

const isMain = process.argv[1] && /audit\.ts$/.test(process.argv[1].replace(/\\/g, '/'));
if (isMain) {
  const rows = PULSE_STYLES.filter((s) => !only || only.has(s.id)).map((s) => auditStyle(s.id, seedsPerStyle, composer));
  console.table(rows);
  const avg = (k: keyof StyleAudit) => Math.round((10 * rows.reduce((a, r) => a + (r[k] as number), 0)) / rows.length) / 10;
  console.log(`${composer} composer  seeds/style=${seedsPerStyle}  avg clash ${avg('clashPct')}%  strong chord tones ${avg('strongChordTonePct')}%  hooks ${avg('distinctHooks')}/${seedsPerStyle}  progs ${avg('distinctProgs')}/${seedsPerStyle}`);
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2));
}
