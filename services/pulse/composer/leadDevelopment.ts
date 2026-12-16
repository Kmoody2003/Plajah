// Lead development: a drop melody is a phrase, not a one-bar loop.
//
// Measured 2026-12-13: in ~1 in 5 songs the drop's lead repeated one or two bars for the whole drop
// (the legacy per-bar lead writes the same riff every bar). A writer states an idea, answers it,
// sequences it over the chords and cadences at the phrase end. This pass looks at each 8-bar phrase of
// every drop and, where the lead loops with a period of 1 or 2 bars, develops it:
//
//   bars 1–2   statement (as written)
//   bars 3–4   answer: the motif sequenced onto the chord of the bar; bar 4 cadences on a held chord tone
//   bars 5–6   statement with space (every other note of the busy half left out) — the ear rests
//   bars 7–8   climb: sequenced up to the next chord tone above; bar 8 ends with a stepwise pickup that
//              lands on the next phrase's chord
//
// Later phrases of a long drop and later drops add a quiet octave above on the statement bars (lift).
// Every new pitch is re-fitted: strong 16ths to the bar's chord tones, the rest to the scale.
// Notes stay on their own beats (no device-only timing), so shared sections stay identical.

import type { PulseNoteEvent, PulseSectionKind } from '../algorithms';
import type { PulseProgression, ResolvedChord } from '../harmony';
import { scalePitchClasses } from '../../melos/theory';

interface Span { section: PulseSectionKind; startBar: number; bars: number; isUnique?: boolean }

const pc = (m: number) => ((m % 12) + 12) % 12;

function nearestIn(midi: number, pcs: number[], dir: 0 | 1 | -1 = 0): number {
  let best = midi, bestD = 99;
  for (let d = -6; d <= 6; d++) {
    if (dir === 1 && d < 0) continue;
    if (dir === -1 && d > 0) continue;
    if (pcs.includes(pc(midi + d)) && Math.abs(d) < bestD) { best = midi + d; bestD = Math.abs(d); }
  }
  return best;
}

export function developLeads(opts: {
  notes: PulseNoteEvent[];
  sections: Span[];
  progression: PulseProgression;
  barsPerChord: number;
  keyPc: number;
  scaleId: string;
}): { phrasesDeveloped: number } {
  const { notes, sections, progression } = opts;
  const bpc = Math.max(1, opts.barsPerChord);
  const n = Math.max(1, progression.chords.length);
  const chordAt = (bar: number): ResolvedChord => progression.chords[Math.floor(Math.max(0, bar) / bpc) % n];
  const mask = scalePitchClasses(opts.keyPc, opts.scaleId) as unknown as Array<boolean | number>;
  // theory.scalePitchClasses is a 12-slot mask (true = in scale); accept a pc list too
  const scale: number[] = mask.length === 12 && typeof mask[0] === 'boolean' ? mask.flatMap((on, i) => (on ? [i] : [])) : (mask as number[]);
  const fitStrong = (m: number, bar: number) => nearestIn(m, chordAt(bar).pcs);
  const fitWeak = (m: number) => nearestIn(m, scale);

  const leadIdx = new Map<number, number[]>(); // bar → indices into notes
  notes.forEach((e, i) => {
    if (e.seat !== 'lead') return;
    const b = Math.floor(e.beat / 4);
    const l = leadIdx.get(b);
    if (l) l.push(i); else leadIdx.set(b, [i]);
  });
  const barKey = (b: number) => (leadIdx.get(b) ?? []).map((i) => `${notes[i].midi}@${Math.round((notes[i].beat - b * 4) * 4)}`).join(',');

  const remove = new Set<number>();
  const add: PulseNoteEvent[] = [];
  let developed = 0;
  let dropNo = 0;

  for (const s of sections) {
    if (s.section !== 'drop') continue;
    dropNo++;
    if (s.isUnique) continue; // the listener's own section is the soloist's
    for (let p0 = s.startBar, ph = 0; p0 + 8 <= s.startBar + s.bars; p0 += 8, ph++) {
      const keys = Array.from({ length: 8 }, (_, k) => barKey(p0 + k));
      if (!keys[0]) continue;
      const loops1 = keys.every((k) => k === keys[0]);
      const loops2 = keys.every((k, i) => k === keys[i % 2]);
      if (!loops1 && !loops2) {
        // Coherent Long-Arc Development for written hooks (Thematic Commitment Law):
        // NEVER replace or abandon the written melody! Keep 100% of the beloved hook intact and
        // elevate it emotionally across Drop 1 Phrase 2 and Drop 2 with authentic vocal/studio
        // phrasing: soulful grace scoops on climax notes, legato slides on connected steps,
        // subtle harmony bloom ONLY on the peak note of Drop 2 Phrase 2, and clean bar-8 pickups.
        if (dropNo >= 2 || ph >= 1) {
          const phraseNotes: Array<{ bar: number; ev: PulseNoteEvent }> = [];
          for (let k = 0; k < 8; k++) {
            for (const i of leadIdx.get(p0 + k) ?? []) {
              phraseNotes.push({ bar: p0 + k, ev: notes[i] });
            }
          }
          if (phraseNotes.length >= 4) {
            const peakMidi = Math.max(...phraseNotes.map((x) => x.ev.midi));
            let graceAdded = 0;
            let harmonyAdded = 0;
            for (let idx = 0; idx < phraseNotes.length; idx++) {
              const { bar, ev } = phraseNotes[idx];
              const prev = phraseNotes[idx - 1];
              const ch = chordAt(bar);
              // Gentle emotional energy lift on later phrases / Drop 2
              ev.vel = Math.min(1, ev.vel * (dropNo >= 2 ? (ph >= 1 ? 1.07 : 1.04) : 1.02));
              // Legato singing slide on connected stepwise climbs in Drop 2
              if (dropNo >= 2 && prev && Math.abs(ev.midi - prev.ev.midi) >= 1 && Math.abs(ev.midi - prev.ev.midi) <= 3 && ev.beat - prev.ev.beat <= 0.78 && ev.len >= 0.45) {
                ev.slide = true;
              }
              // Expressive vocal/horn grace scoop into a sustained climax/strong chord tone (max 2 per 8-bar phrase)
              if (
                dropNo >= 2 &&
                graceAdded < 2 &&
                ev.len >= 0.55 &&
                ev.midi >= peakMidi - 2 &&
                ev.beat - bar * 4 >= 0.25 &&
                ch.pcs.includes(pc(ev.midi))
              ) {
                const below = nearestIn(ev.midi - 1, scale, -1);
                if (ev.midi - below >= 1 && ev.midi - below <= 2) {
                  add.push({ beat: Math.max(bar * 4, ev.beat - 0.11), seat: 'lead', midi: below, vel: Math.max(0.28, ev.vel * 0.56), len: 0.10 });
                  graceAdded++;
                }
              }
              // Drop-2 final climax: selective warm octave or 6th/3rd harmony bloom ONLY on the single
              // highest accented climax note (never constant shrill +12 spam!)
              if (
                dropNo >= 2 &&
                ph >= 1 &&
                harmonyAdded < 2 &&
                ev.midi === peakMidi &&
                ev.len >= 0.5 &&
                ch.pcs.includes(pc(ev.midi))
              ) {
                const harmMidi = ev.midi + 12 <= 84 ? ev.midi + 12 : nearestIn(ev.midi - 4, ch.pcs, -1);
                if (harmMidi !== ev.midi && harmMidi >= 52 && harmMidi <= 84) {
                  add.push({ ...ev, midi: harmMidi, vel: Math.min(0.62, ev.vel * 0.52), slide: undefined });
                  harmonyAdded++;
                }
              }
            }
            // Bar-8 graceful 2-note stepwise pickup into the next phrase (only if beat 3.5..4.0 is open)
            const lastBar = p0 + 7;
            const bStart = lastBar * 4;
            const tailBusy = phraseNotes.some((x) => x.bar === lastBar && x.ev.beat + x.ev.len > bStart + 3.35);
            if (!tailBusy && lastBar + 1 < s.startBar + s.bars) {
              const nextCh = chordAt(lastBar + 1);
              const anchor = phraseNotes[phraseNotes.length - 1].ev;
              const target = nearestIn(anchor.midi, nextCh.pcs.slice(0, 3), 0);
              const step1 = nearestIn(target - 2, scale, -1);
              const step2 = nearestIn(target - 1, scale, -1);
              if (step1 !== step2 && Math.abs(target - step2) <= 2 && step1 >= 52 && step2 <= 82) {
                add.push(
                  { beat: bStart + 3.50, seat: 'lead', midi: step1, vel: Math.min(0.84, anchor.vel * 0.78), len: 0.22 },
                  { beat: bStart + 3.75, seat: 'lead', midi: step2, vel: Math.min(0.90, anchor.vel * 0.88), len: 0.23, slide: true },
                );
              }
            }
            developed++;
          }
        }
        continue;
      }
      developed++;
      const motifBars = [0, 1].map((k) => (leadIdx.get(p0 + k) ?? []).map((i) => notes[i]));
      const lo = Math.min(...motifBars.flat().map((e) => e.midi));
      const hi = Math.max(...motifBars.flat().map((e) => e.midi));
      const ceil = hi + 7;
      const lift = ph >= 1 || dropNo >= 2;

      for (let k = 2; k < 8; k++) for (const i of leadIdx.get(p0 + k) ?? []) remove.add(i);

      const place = (src: PulseNoteEvent[], bar: number, shift: number, opts2: { thin?: boolean; cadence?: boolean; pickup?: boolean; octave?: boolean }) => {
        const srcBar = Math.floor(src[0]?.beat / 4);
        const out: PulseNoteEvent[] = [];
        src.forEach((e, j) => {
          const off = e.beat - srcBar * 4;
          if (opts2.thin && j % 2 === 1 && off >= 2) return;
          if ((opts2.cadence || opts2.pickup) && off >= 2) return;
          const strong = Math.round(off * 4) % 4 === 0;
          let m = e.midi + shift;
          m = strong ? fitStrong(m, bar) : fitWeak(m);
          m = Math.max(lo - 2, Math.min(ceil, m));
          out.push({ ...e, beat: bar * 4 + off, midi: m });
          if (opts2.octave && strong) out.push({ ...e, beat: bar * 4 + off, midi: m + 12, vel: Math.min(0.6, e.vel * 0.55) });
        });
        if (opts2.cadence) {
          // a held chord tone from beat 3 to the bar's end: the phrase breathes
          const last = out[out.length - 1]?.midi ?? lo;
          const m = Math.max(lo - 2, Math.min(ceil, fitStrong(last, bar)));
          const vel = src[0]?.vel ?? 0.8;
          out.push({ ...(src[0] ?? ({} as PulseNoteEvent)), beat: bar * 4 + 2, midi: m, len: 1.9, vel: Math.min(1, vel * 0.95), slide: undefined });
        }
        if (opts2.pickup) {
          // four 16ths walking by scale step into the next phrase's chord root
          const target = nearestIn((out[out.length - 1]?.midi ?? lo) + 2, chordAt(bar + 1).pcs, 1);
          let m = target;
          const run: number[] = [];
          for (let q = 0; q < 4; q++) { run.unshift(m); m = nearestIn(m - 1, scale, -1); }
          run.forEach((mm, q) => out.push({ ...(src[0] ?? ({} as PulseNoteEvent)), beat: bar * 4 + 3 + q * 0.25, midi: Math.max(lo - 2, Math.min(ceil + 2, mm)), len: 0.22, vel: Math.min(1, (src[0]?.vel ?? 0.8) * (0.8 + q * 0.06)), slide: undefined }));
        }
        return out;
      };

      // How far to move the motif so its first note lands on a chord tone of the target bar.
      const seqShift = (bar: number, up: boolean) => {
        const first = motifBars[0][0]?.midi ?? lo;
        const tgt = nearestIn(first + (up ? 2 : 0), chordAt(bar).pcs, up ? 1 : 0);
        return tgt - first;
      };

      const A = motifBars[0], B = motifBars[1].length ? motifBars[1] : motifBars[0];
      if (lift) for (const i of [...(leadIdx.get(p0) ?? []), ...(leadIdx.get(p0 + 1) ?? [])]) {
        const e = notes[i];
        const off = e.beat - Math.floor(e.beat / 4) * 4;
        if (Math.round(off * 4) % 4 === 0) add.push({ ...e, midi: e.midi + 12, vel: Math.min(0.6, e.vel * 0.55) });
      }
      add.push(...place(A, p0 + 2, seqShift(p0 + 2, false), {}));
      add.push(...place(B, p0 + 3, seqShift(p0 + 3, false), { cadence: true }));
      add.push(...place(A, p0 + 4, 0, { thin: true, octave: lift }));
      add.push(...place(B, p0 + 5, 0, { thin: true }));
      add.push(...place(A, p0 + 6, seqShift(p0 + 6, true), {}));
      add.push(...place(B, p0 + 7, seqShift(p0 + 7, true), { pickup: true }));
    }
  }

  if (developed) {
    const kept = notes.filter((_, i) => !remove.has(i));
    notes.length = 0;
    notes.push(...kept, ...add);
    notes.sort((a, b) => a.beat - b.beat);
  }
  return { phrasesDeveloped: developed };
}
