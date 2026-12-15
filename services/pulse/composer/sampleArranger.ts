// Pulse 8.3 — Where the song's samples go (samples.ts, samplePlayback.ts).
//
// The producer's rules, so samples spice a song instead of decorating every bar:
//   • one sung hook per drop, only in a gap the lead leaves (≥ 2 beats of no lead notes)
//   • an ad-lib on the downbeat of a drop (not every drop: a coin per song)
//   • oohs/aahs/hums under the breakdown, in the song's key, sitting back (0.5) with reverb
//   • a run into the end of the build, ending half a beat before the drop
//   • a stutter edit of a vocal slice on the last 2 beats of a build (16ths then 32nds), clean stop
//     half a beat before the drop so the drop lands on silence
//   • risers sized to the build, ending on the drop; an impact on the drop; a downlifter out of the
//     last drop into the breakdown
//   • at most two pieces of ear candy per song, on 16-bar lines
//   • band mixes (jazz, funk, soul) get the voices only, never the club FX
// Everything is drawn from the song seed, so every screen plays the same samples.

import { mulberry32, type PulseNoteEvent, type PulseSectionKind, type PulseFxEvent } from '../algorithms';
import { fitTake, phrasesOf, type SampleKind, type SampleLibrary, type SampleEntry } from '../samples';
import type { PulseSampleEvent } from '../samplePlayback';

export interface SampleSection { section: PulseSectionKind; startBar: number; bars: number; isUnique: boolean }

export interface SampleArrangeInput {
  lib: SampleLibrary;
  sections: SampleSection[];
  notes: PulseNoteEvent[];
  fx: PulseFxEvent[];
  keyPc: number;
  minor: boolean;
  bpm: number;
  seed: number;
  mix: 'club' | 'pop' | 'band';
  /** 0..1: how much this style leans on vocals (pop/house high, techno low). */
  vocalLean: number;
  /** Chopped & screwed treatment: lower deep sultry pitch, stutter chops, and reversed vocal moans! */
  screwed?: boolean;
}

export interface SampleArrangeReport { events: PulseSampleEvent[]; voice: 'female' | 'male' | null; lines: string[] }

const pickOf = <T,>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length) % xs.length];

export function arrangeSamples(inp: SampleArrangeInput): SampleArrangeReport {
  const { lib, sections, notes, keyPc, minor, bpm } = inp;
  const r = mulberry32((inp.seed ^ 0x5a3b_1e07) >>> 0);
  const events: PulseSampleEvent[] = [];
  const lines: string[] = [];
  const spb = 60 / bpm;

  // One singer per song (a duet would need a writer, not a sample pack).
  const hasF = lib.entries.some((e) => e.voice === 'female');
  const hasM = lib.entries.some((e) => e.voice === 'male');
  const voiceRoll = r();
  const voice: 'female' | 'male' | null = hasF && hasM ? (voiceRoll < 0.62 ? 'female' : 'male') : hasF ? 'female' : hasM ? 'male' : null;
  // Draw every coin up front so the draws never depend on what the library holds.
  const coins = { vocals: r(), hook: r(), adlib: r(), bed: r(), run: r(), stutter: r(), candy: r(), riser: r() };

  const fit = (kind: SampleKind, v: 'female' | 'male' | null, salt: number): { pick: ReturnType<typeof fitTake>; } => {
    const groups = [...phrasesOf(lib, kind, v ?? undefined).values()];
    if (!groups.length) return { pick: null };
    // Try the groups starting from a seeded one; take the first that fits the key/tempo.
    const start = Math.floor(mulberry32((inp.seed ^ salt) >>> 0)() * groups.length);
    for (let i = 0; i < groups.length; i++) {
      const p = fitTake(groups[(start + i) % groups.length], keyPc, minor, bpm);
      if (p) return { pick: p };
    }
    return { pick: null };
  };
  const unpitched = (kind: SampleKind, salt: number): SampleEntry | null => {
    const xs = lib.entries.filter((e) => e.kind === kind);
    if (!xs.length) return null;
    return xs[Math.floor(mulberry32((inp.seed ^ salt) >>> 0)() * xs.length)];
  };
  const lenBeats = (e: SampleEntry, rate: number) => (e.lengthSec - e.onsetSec) / rate / spb;

  const drops = sections.filter((s) => s.section === 'drop' && !s.isUnique);
  const builds = sections.filter((s) => s.section === 'build' && !s.isUnique);
  const beds = sections.filter((s) => s.section === 'breakdown' || s.isUnique);
  const useVocals = voice && coins.vocals < 0.35 + 0.6 * inp.vocalLean;

  // Lead note map (beats) to find gaps.
  const leadOn: Array<[number, number]> = notes
    .filter((n) => n.seat === 'lead' || n.seat === 'unique' || n.seat === 'guest')
    .map((n) => [n.beat, n.beat + n.len] as [number, number]);
  const leadFree = (a: number, b: number) => !leadOn.some(([s, e]) => s < b && e > a);

  if (useVocals && voice) {
    const pitchMul = inp.screwed ? 0.78 : 1;
    // ── Sung hook in a lead gap, once per drop (up to two drops) ──
    if (coins.hook < (inp.screwed ? 0.95 : 0.8)) {
      const { pick } = fit('hook', voice, 0x11);
      if (pick) {
        const effRate = pick.rate * pitchMul;
        const len = Math.ceil(lenBeats(pick.entry, effRate));
        let placed = 0;
        for (const d of drops.slice(0, 2)) {
          for (let bar = d.startBar + 3; bar + Math.ceil(len / 4) <= d.startBar + d.bars && placed < 2; bar += 4) {
            const b0 = bar * 4;
            if (leadFree(b0, b0 + len)) {
              events.push({
                beat: b0,
                id: pick.entry.id,
                rate: effRate,
                gain: 0.52,
                bus: 'vox',
                verb: inp.screwed ? 0.34 : 0.22,
                delay: inp.screwed ? 0.24 : 0.14,
                ...(inp.screwed && placed === 1 ? { stutter: { count: 4, div: 0.5 } } : {}),
                why: inp.screwed ? 'chopped & screwed hook in a lead gap' : 'hook in a lead gap',
              });
              placed++;
              break;
            }
          }
        }
        if (placed) lines.push(`Vocal: "${pick.entry.lyric ?? pick.entry.id}"${inp.screwed ? ' (chopped & screwed)' : ''} in the gaps of ${placed} drop${placed > 1 ? 's' : ''}`);
      }
    }
    // ── Ad-lib on a drop downbeat ──
    if (coins.adlib < (inp.screwed ? 0.9 : 0.7)) {
      const { pick } = fit('adlib', voice, 0x22);
      if (pick) {
        const d = drops[drops.length > 1 ? 1 : 0];
        if (d) {
          events.push({
            beat: d.startBar * 4 + 0.02,
            id: pick.entry.id,
            rate: pick.rate * pitchMul,
            gain: 0.46,
            pan: pickOf(r, [-0.28, 0.28]),
            bus: 'vox',
            verb: inp.screwed ? 0.28 : 0.18,
            delay: 0.24,
            ...(inp.screwed ? { stutter: { count: 3, div: 0.25 } } : {}),
            why: inp.screwed ? 'chopped & screwed ad-lib on the drop' : 'ad-lib on the drop',
          });
          lines.push(`Ad-lib: "${pick.entry.lyric ?? pick.entry.id}"${inp.screwed ? ' (screwed)' : ''} on drop ${drops.indexOf(d) + 1}`);
        }
      }
    }
    // ── Oohs under the breakdown (first 8 bars, every 4) + reversed moans when screwed ──
    if (coins.bed < (inp.screwed ? 0.95 : 0.75)) {
      const kind = pickOf(r, ['ooh', 'aah', 'hum'] as SampleKind[]);
      const { pick } = fit(kind, voice, 0x33);
      const alt = pick ?? fit('ooh', voice, 0x34).pick;
      if (alt) {
        // A stack take (one chord tone per file): the whole triad, root + the song's third + fifth,
        // each a little quieter so the chord sits where one voice did.
        const tone = /-(root|min3|maj3|5th)-/.exec(alt.entry.id);
        const stack = tone
          ? (['root', minor ? 'min3' : 'maj3', '5th'] as const)
            .map((t) => lib.entries.find((e) => e.id === alt.entry.id.replace(tone[0], `-${t}-`)))
            .filter((e): e is SampleEntry => Boolean(e))
          : [alt.entry];
        const voices = stack.length ? stack : [alt.entry];
        const g = voices.length > 1 ? 0.22 : 0.32;
        for (const s of beds) {
          const n = Math.min(s.bars, 8);
          for (let k = 0; k < n; k += 4) {
            voices.forEach((e, vi) => events.push({
              beat: (s.startBar + k) * 4,
              id: e.id,
              rate: alt.rate * pitchMul,
              gain: g,
              pan: voices.length > 1 ? [0, -0.3, 0.3][vi] : undefined,
              bus: 'vox',
              verb: 0.44,
              why: inp.screwed ? 'screwed vocal sustain bed' : 'breakdown bed',
            }));
          }
          if (inp.screwed && s.bars >= 4) {
            // Reversed sultry vocal moan sucking out of the stripped breakdown into the build!
            const revEnd = (s.startBar + s.bars) * 4 - 0.5;
            events.push({
              beat: Math.max(s.startBar * 4, revEnd - 2.5),
              id: alt.entry.id,
              rate: alt.rate * 0.82,
              gain: 0.42,
              pan: -0.34,
              reverse: true,
              untilBeat: revEnd,
              bus: 'vox',
              verb: 0.50,
              delay: 0.22,
              why: 'reversed sultry moan',
            });
          }
        }
        if (inp.screwed) {
          for (const d of drops) {
            if (d.bars >= 8) {
              const mid = (d.startBar + 4) * 4;
              events.push({
                beat: mid - 1.75,
                id: alt.entry.id,
                rate: alt.rate * 0.80,
                gain: 0.38,
                pan: 0.36,
                reverse: true,
                untilBeat: mid - 0.5,
                bus: 'vox',
                verb: 0.44,
                why: 'reversed sultry moan into groove switch',
              });
            }
          }
        }
        if (beds.length) lines.push(`Backing ${alt.entry.kind}s under the breakdown${inp.screwed ? ' (screwed + reverse moans)' : voices.length > 1 ? ' (stacked triad)' : ''}`);
      }
    }
    // ── A run into the end of the build ──
    if (coins.run < 0.55 && builds.length) {
      const { pick } = fit('run', voice, 0x44);
      if (pick) {
        const b = builds[builds.length - 1];
        const end = (b.startBar + b.bars) * 4 - 0.5;
        const len = lenBeats(pick.entry, pick.rate);
        if (len < b.bars * 4) {
          events.push({ beat: end - len, id: pick.entry.id, rate: pick.rate, gain: 0.42, bus: 'vox', verb: 0.3, delay: 0.1, untilBeat: end, why: 'run into the drop' });
          lines.push('Vocal run into the last drop');
        }
      }
    }
    // ── Stutter edit on the last two beats of the first build ──
    if (coins.stutter < 0.5 && builds.length && inp.mix !== 'band') {
      const { pick } = fit(pickOf(r, ['chop', 'adlib', 'hook'] as SampleKind[]), voice, 0x55);
      if (pick) {
        const b = builds[0];
        const end = (b.startBar + b.bars) * 4;
        events.push({ beat: end - 2.5, id: pick.entry.id, rate: pick.rate, gain: 0.45, bus: 'vox', stutter: { count: 8, div: 0.25 }, untilBeat: end - 0.5, why: 'stutter edit into the drop' });
        lines.push('Stutter edit into drop 1');
      }
    }
  }

  // ── A spoken DJ drop into a drop (club and pop): its own coin, so it never moves the other picks ──
  if (inp.mix !== 'band' && builds.length && mulberry32((inp.seed ^ 0x5b0c_e11d) >>> 0)() < 0.3) {
    const all = lib.entries.filter((e) => e.kind === 'spoken');
    const mine = all.filter((e) => !voice || e.voice === voice);
    const pool = mine.length ? mine : all;
    if (pool.length) {
      const e = pool[Math.floor(mulberry32((inp.seed ^ 0x6c1d_f22e) >>> 0)() * pool.length)];
      const ranInto = (b: SampleSection) => events.some((x) => x.why === 'run into the drop' && x.beat >= b.startBar * 4 && x.beat < (b.startBar + b.bars) * 4);
      const b = [...builds].reverse().find((x) => !ranInto(x));
      const len = (e.lengthSec - e.onsetSec) / spb;
      if (b && len < b.bars * 4 - 1) {
        const end = (b.startBar + b.bars) * 4 - 0.5;
        events.push({ beat: end - len, id: e.id, rate: 1, gain: 0.42, bus: 'vox', verb: 0.2, delay: 0.18, untilBeat: end, why: 'spoken drop into the drop' });
        lines.push(`DJ drop: "${e.lyric ?? e.id}" into the drop`);
      }
    }
  }

  // ── FX: club and pop only ──
  if (inp.mix !== 'band') {
    const existingRiser = (beat: number) => inp.fx.some((f) => f.kind === 'riser' && f.beat + f.len >= beat - 1 && f.beat < beat);
    if (coins.riser < 0.75) {
      for (const b of builds) {
        const end = (b.startBar + b.bars) * 4;
        // The tonal risers, the one closest to the build's length: a long sampled noise climb is
      // exactly what Kenne heard as a runaway, so noise risers only layer short builds.
      const wantSec = Math.min(b.bars * 4, 16) * spb;
      const pool = lib.entries.filter((x) => x.kind === 'riser' && (!/noise/.test(x.id) || (wantSec <= 6 && x.lengthSec - x.onsetSec <= 4.5)));
      const e = pool.length
        ? pool.slice().sort((x, y) => Math.abs(x.lengthSec - wantSec) - Math.abs(y.lengthSec - wantSec) || (x.id < y.id ? -1 : 1))[Math.floor(mulberry32((inp.seed ^ (0x66 + b.startBar)) >>> 0)() * Math.min(2, pool.length))]
        : null;
        if (!e) break;
        const len = lenBeats(e, 1);
        const want = Math.min(b.bars * 4, 16);
        const skip = Math.max(0, (len - want) * spb);
        // A synth riser already there: the sample layers under it, quieter.
        const gain = existingRiser(end) ? 0.12 : 0.2;
        events.push({ beat: end - Math.min(len, want), id: e.id, rate: 1, gain, bus: 'fx', skipSec: skip, untilBeat: end, verb: 0.2, why: 'riser into the drop' });
      }
      for (const d of drops) {
        const e = unpitched('impact', 0x77 + d.startBar);
        if (e) events.push({ beat: d.startBar * 4, id: e.id, rate: 1, gain: 0.28, bus: 'fx', verb: 0.25, why: 'impact on the drop' });
      }
      const last = drops[drops.length - 1];
      const after = last ? sections[sections.indexOf(last) + 1] : undefined;
      for (const s of beds) {
        const prev = sections[sections.indexOf(s) - 1];
        if (prev?.section !== 'drop') continue;
        const e = unpitched('downlifter', 0x88);
        if (e) events.push({ beat: s.startBar * 4, id: e.id, rate: 1, gain: 0.18, bus: 'fx', verb: 0.3, untilBeat: s.startBar * 4 + 8, why: 'downlifter into the breakdown' });
      }
      void after;
      if (builds.length) lines.push('Designed risers, impacts and downlifters on the arc points');
    }
    // ── Ear candy: at most two, on 16-bar lines inside drops, where the lead rests ──
    if (coins.candy < 0.6) {
      let n = 0;
      for (const d of drops) {
        for (let k = 16; k < d.bars && n < 2; k += 16) {
          const beat = (d.startBar + k) * 4 - 1;
          if (!leadFree(beat, beat + 1)) continue;
          const e = unpitched(pickOf(r, ['candy', 'glitch', 'sweep', 'reverse'] as SampleKind[]), 0x99 + n);
          if (!e) continue;
          events.push({ beat, id: e.id, rate: 1, gain: 0.18, pan: pickOf(r, [-0.45, 0.45, 0]), bus: 'fx', delay: 0.2, untilBeat: beat + 2, why: 'ear candy' });
          n++;
        }
      }
      if (n) lines.push(`${n} piece${n > 1 ? 's' : ''} of ear candy`);
    }
  }

  events.sort((a, b) => a.beat - b.beat);
  return { events, voice: useVocals ? voice : null, lines };
}
