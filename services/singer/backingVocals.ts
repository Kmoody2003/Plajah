// Vesper's backing vocals and adlibs for a Pulse song: the parts a vocal producer stacks around the
// lead so she sounds like she's inside the song, not reading it.
//
//   double    the chorus sung again (a second performance, nudged a few ms), for width and weight
//   harmony   a line a third-ish above the lead on the chorus and bridge (the chord tone above her)
//   ooh 1–3   a wordless three-part choir holding the chords under the chorus ("ooh") and bridge ("ah")
//   adlib     the answers between her lines: short runs on "oh", "ooh", "yeah", "mm", pentatonic,
//             falling onto a chord tone, above the lead in the gaps she leaves
//
// Each layer is plain SungNote[] on the same timeline as the lead stem (services/singer/pulseSongMusic.ts
// stemLayout), so the stem slices line up. Deterministic per song.

import type { SungNote } from './lyricSetter';
import { parseChart, chordAt, chordPcs, type ChordBar } from '../jazz/harmony';
import type { PulseSongMusic, DanceSection } from './pulseSongMusic';

export type BackingLayer = 'double' | 'harmony' | 'ooh1' | 'ooh2' | 'ooh3' | 'adlib';
export const BACKING_LAYERS: BackingLayer[] = ['double', 'harmony', 'ooh1', 'ooh2', 'ooh3', 'adlib'];

interface Slot { section: DanceSection; startBar: number; bars: number }

const pc = (m: number) => ((m % 12) + 12) % 12;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** Nearest MIDI note at or above `from` whose pitch class is in `pcs`. */
function upTo(pcs: number[], from: number): number {
  for (let m = from; m < from + 12; m++) if (pcs.includes(pc(m))) return m;
  return from;
}

export function backingVocals(opts: { lead: SungNote[]; music: PulseSongMusic; layout: Slot[]; seed: number }): Record<BackingLayer, SungNote[]> {
  const { lead, music, layout } = opts;
  const r = rng(opts.seed ^ 0xbac4);
  const beat = 60 / music.bpm;
  const barSec = 4 * beat;
  const charts: Record<DanceSection, ChordBar[]> = {
    verse: parseChart(music.charts.verse, music.keyPc),
    chorus: parseChart(music.charts.chorus, music.keyPc),
    bridge: parseChart(music.charts.bridge, music.keyPc),
  };
  const slotAt = (t: number) => layout.find((s) => t >= s.startBar * barSec - beat && t < (s.startBar + s.bars) * barSec + beat);
  const chordTones = (t: number): number[] => {
    const s = slotAt(t);
    if (!s) return [];
    const bars = charts[s.section];
    const b = Math.max(0, Math.floor(t / barSec) - s.startBar);
    const beatIn = Math.floor((t / beat) % 4);
    return chordPcs(chordAt(bars[b % bars.length], beatIn));
  };
  const out: Record<BackingLayer, SungNote[]> = { double: [], harmony: [], ooh1: [], ooh2: [], ooh3: [], adlib: [] };
  const inSec = (n: SungNote, ...secs: DanceSection[]) => { const s = slotAt(n.t); return !!s && secs.includes(s.section); };

  // double: the chorus again, a few ms either side (a real second take drifts, it doesn't echo)
  for (const n of lead) if (inSec(n, 'chorus')) out.double.push({ ...n, t: n.t + (r() - 0.5) * 0.024 });

  // harmony: the chord tone above her (3–5 semitones up), same words and rhythm; it rests on the
  // short passing notes so it reads as a line, not a parallel track
  for (const n of lead) {
    if (!inSec(n, 'chorus', 'bridge') || n.dur < 0.14) continue;
    const tones = chordTones(n.t + 0.01);
    if (!tones.length) continue;
    let h = upTo(tones, n.midi + 3);
    if (h - n.midi > 5) h = upTo(tones, n.midi + 2);
    if (h - n.midi > 5 || h - n.midi < 2) h = n.midi + (tones.includes(pc(n.midi + 4)) ? 4 : 3);
    out.harmony.push({ ...n, midi: h > 72 ? h - 12 : h, t: n.t + 0.012 });
  }

  // ooh choir: three voices holding each chord (close voicing around G3–E4), one note per chord
  // change, voice-led; "ooh" under the chorus, "ah" under the bridge
  let prevV = [55, 59, 62];
  for (const s of layout) {
    if (s.section === 'verse') continue;
    const word = s.section === 'chorus' ? 'ooh' : 'ah';
    const bars = charts[s.section];
    for (let b = 0; b < s.bars; b++) {
      const t0 = (s.startBar + b) * barSec;
      const c = chordAt(bars[b % bars.length], 0);
      const prevC = b > 0 ? chordAt(bars[(b - 1) % bars.length], 0) : null;
      const same = !!prevC && prevC.root === c.root && prevC.quality === c.quality && b % 2 === 1;
      const tones = chordPcs(c);
      // each voice moves to the nearest chord tone, voices kept apart
      const v: number[] = [];
      for (const p of prevV) {
        let best = p, bd = 99;
        for (let m = 52; m <= 67; m++) if (tones.includes(pc(m)) && !v.includes(m) && Math.abs(m - p) < bd) { best = m; bd = Math.abs(m - p); }
        v.push(best);
      }
      v.sort((x, y) => x - y);
      if (same) {
        // extend the held notes across the bar line
        for (let k = 0; k < 3; k++) { const L = out[`ooh${k + 1}` as BackingLayer]; const last = L[L.length - 1]; if (last) last.dur += barSec; }
      } else {
        v.forEach((m, k) => out[`ooh${k + 1}` as BackingLayer].push({ t: t0 + 0.03, dur: barSec - 0.2, midi: m, word, onset: true, line: -1 }));
      }
      prevV = v;
    }
  }
  // breathe: shorten each choir note so it ends before the next (the model needs the air)
  for (const k of ['ooh1', 'ooh2', 'ooh3'] as BackingLayer[]) {
    const L = out[k];
    for (let i = 0; i + 1 < L.length; i++) L[i].dur = Math.min(L[i].dur, L[i + 1].t - L[i].t - 0.18);
  }

  // adlibs: after the answering lines (2 and 4) of every section, and after each chorus line in the
  // second half of the song, a run that falls onto a chord tone, above her and in her gap
  const ADLIB_WORDS: Record<DanceSection, string[]> = { verse: ['mm', 'ooh'], chorus: ['oh', 'yeah', 'ooh', 'oh'], bridge: ['ooh', 'ah', 'oh'] };
  // line numbers restart in each section: key lines by section start too
  const lines = new Map<number, SungNote[]>();
  for (const n of lead) {
    const s = slotAt(n.t);
    const key = (s?.startBar ?? 0) * 100 + n.line;
    const l = lines.get(key); if (l) l.push(n); else lines.set(key, [n]);
  }
  const scale = music.mode === 'minor' ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9]; // pentatonic
  const pent = scale.map((x) => pc(music.keyPc + x));
  for (const [li, ns] of lines) {
    const s = slotAt(ns[0].t);
    if (!s) continue;
    const idx = (li % 100) % 4;
    const chorusAll = s.section === 'chorus' && idx % 2 === 0 && r() < 0.5;
    if (idx % 2 === 0 && !chorusAll) continue;
    if (s.section === 'verse' && s.startBar === 0 && idx === 1) continue; // verse 1 stays bare for a while
    const end = ns.reduce((a, n) => Math.max(a, n.t + n.dur), 0);
    const lineEnd = (s.startBar + (idx + 1) * music.barsPerLine) * barSec;
    // the run sits over her held last note and finishes before the next line's pickup
    const runLen = 4 + Math.floor(r() * 4); // 4–7 notes
    const step = r() < 0.5 ? beat / 4 : beat / 3;
    const runEnd = Math.min(lineEnd - beat * 0.35, Math.max(end, lineEnd - beat * 1.2));
    const start = runEnd - runLen * step - beat * 0.6;
    if (start < ns[0].t + beat) continue;
    const top = Math.min(72, Math.max(...ns.map((n) => n.midi)) + 3 + Math.floor(r() * 3));
    // walk down the pentatonic from the top, then land on a chord tone and hold it
    const words = ADLIB_WORDS[s.section];
    const word = words[Math.floor(r() * words.length)];
    let m = upTo(pent, top);
    const run: number[] = [];
    for (let k = 0; k < runLen; k++) {
      run.push(m);
      let d = m - 1;
      while (!pent.includes(pc(d))) d--;
      m = d;
    }
    const land = upTo(chordTones(runEnd), run[run.length - 1] - 1);
    let t = start;
    run.forEach((mm, k) => { out.adlib.push({ t, dur: step * 0.95, midi: mm, word, onset: k === 0, line: -2 }); t += step; });
    out.adlib.push({ t, dur: beat * 0.6, midi: land, word, onset: false, line: -2 });
  }
  return out;
}
