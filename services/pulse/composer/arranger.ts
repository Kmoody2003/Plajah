// Pulse 8.3 — Arranger: build the track phrase by phrase from the genre grammar (plan §3.3).
//
// Producers write the drop loop, then build every other section from it by taking layers away,
// filtering them, and adding tension. The grammar's form says, for each 8-bar phrase, which layers
// play and how (on / thin / tease / filtered / rising / soft / answer / octave / roll). Restraint now
// comes from the arrangement on purpose, instead of rules inside each instrument's composer.
//
// Drums come from the groove engine. Bass and chords still come from the per-seat composers in
// ../algorithms (fed a drop-like context so they play their main pattern), and the lead plays the
// critic's written hook. Every bar uses its own seeded random stream, so a device-only section can
// never shift what the shared drops sound like.

import {
  composeBarBass,
  composeBarHarmony,
  composeSectionAutomationAndFx,
  mulberry32,
  swungStepBeat,
  type BarContext,
  type PulseAutoPoint,
  type PulseDrumHit,
  type PulseFxEvent,
  type PulseNoteEvent,
  type PulseSectionKind,
  type PulseSeatId,
  type TrackMotif,
} from '../algorithms';
import { placePcInRange, voiceSmoothClubChord, type PulseProgression } from '../harmony';
import type { PulseStyleDef } from '../styles';
import { composeUniqueMomentSection, hookBefore, UNIQUE_MIN_BARS, type UniqueMomentSpec, type UniqueShape } from '../uniqueMoment';
import { fitForm, formBars, type GenreGrammar, type Layer, type LayerMode, type MusicLayer, type PhraseSpec, type SectionSpec } from './grammar';
import { composeGrooveBar } from './grooveEngine';
import type { ThemeTreatment } from './hookWriter';
import { bandStepBeat } from './bandGroove';

export interface ArrangedSection {
  section: PulseSectionKind;
  label: string;
  startBar: number;
  bars: number;
  energyStart: number;
  energyEnd: number;
  /** The listener's own section (any kind: breakdown, verse or the last drop). */
  isUnique: boolean;
}

export interface ArrangeInput {
  grammar: GenreGrammar;
  style: PulseStyleDef;
  motif: TrackMotif;
  seed: number;
  bars: number;
  keyPc: number;
  scaleId: string;
  kickHz: number;
  progression: PulseProgression;
  uniqueMoment: UniqueMomentSpec | null;
  allowDrop2Callback: boolean;
}

export interface ArrangedTrack {
  sections: ArrangedSection[];
  hits: PulseDrumHit[];
  kicks: number[];
  notes: PulseNoteEvent[];
  automation: PulseAutoPoint[];
  fx: PulseFxEvent[];
  /** Layer modes per bar, for the audit and the lab's arrangement view. */
  layerMap: Array<{ section: PulseSectionKind; layers: Partial<Record<Layer, LayerMode>> }>;
}

/** Filter cutoff lane per music layer mode: [phrase start, phrase end]. */
const CUTOFF: Partial<Record<LayerMode, [number, number]>> = {
  on: [0.82, 0.86],
  filtered: [0.22, 0.42],
  tease: [0.3, 0.5],
  rising: [0.3, 0.96],
  swell: [0.55, 0.6],
  pedal: [0.42, 0.42],
  soft: [0.62, 0.62],
  answer: [0.84, 0.86],
  octave: [0.86, 0.9],
};
const LAYER_SEAT: Record<MusicLayer, PulseSeatId> = { bass: 'bass', chords: 'harmony', pad: 'pad', lead: 'lead' };

const clampVel = (v: number) => Math.max(0.08, Math.min(1, v));

export function arrangeTrack(inp: ArrangeInput): ArrangedTrack {
  const { grammar, style, motif, keyPc, scaleId, kickHz, progression, uniqueMoment } = inp;
  let form = fitForm(grammar.form, inp.bars);
  if (uniqueMoment) form = placeUniqueSection(form, uniqueMoment.shape ?? 'breakdown', grammar);

  const sections: ArrangedSection[] = [];
  const hits: PulseDrumHit[] = [];
  const kicks: number[] = [];
  const notes: PulseNoteEvent[] = [];
  const automation: PulseAutoPoint[] = [];
  const fx: PulseFxEvent[] = [];
  const layerMap: ArrangedTrack['layerMap'] = [];

  const bpc = motif.producerArc.barsPerChord;
  let bar = 0;
  let dropCount = 0;
  let prevHarm: number[] | undefined;
  let prevPadA: number[] | undefined;
  let prevPadB: number[] | undefined;
  let prevSwell: number[] | undefined;

  for (const sec of form) {
    const secBars = sec.phrases.reduce((a, p) => a + p.bars, 0);
    const isDrop = sec.section === 'drop';
    if (isDrop) dropCount++;
    const dropNumber = Math.max(1, dropCount);
    sections.push({ section: sec.section, label: sec.label, startBar: bar, bars: secBars, energyStart: sec.energy[0], energyEnd: sec.energy[1], isUnique: Boolean(sec.unique && uniqueMoment) });

    // Section-level tension moves (risers, impacts, master sweeps). The arranger owns per-seat cutoff.
    const macro = composeSectionAutomationAndFx(style, sec.section, bar, secBars, dropCount, kickHz);
    automation.push(...macro.automation.filter((a) => !(a.target === 'cutoff' && a.seat !== 'master')));
    // A played band record (jazz, soul, rock, funk, boom-bap) gets no club ear candy: no risers,
    // sub drops, downlifters or reverse crashes.
    const band = style.mix === 'band';
    if (!band) fx.push(...macro.fx);

    const isUnique = Boolean(sec.unique && uniqueMoment);
    if (isUnique) {
      const perf = composeUniqueMomentSection({ spec: uniqueMoment!, style, startBar: bar, bars: secBars, keyPc, scaleId, hook: hookBefore(notes, bar * 4) });
      notes.push(...perf.notes);
      hits.push(...perf.hits);
    }

    // Drop-2 emotional callback: the device's private soloist returns over the last 8 bars.
    const callback = inp.allowDrop2Callback && uniqueMoment && isDrop && !isUnique && dropCount >= 2 && secBars >= 16;
    const callbackFrom = callback ? secBars - 8 : secBars + 1;
    if (callback) {
      const alignedChords = Array.from({ length: 8 }, (_, i) =>
        progression.chords[Math.floor((bar + callbackFrom + i) / bpc) % progression.chords.length]);
      const perf = composeUniqueMomentSection({
        spec: { ...uniqueMoment!, progression: { ...progression, chords: alignedChords } },
        style,
        startBar: bar + callbackFrom,
        bars: 8,
        keyPc,
        scaleId,
        hook: hookBefore(notes, bar * 4),
        callback: true,
      });
      notes.push(...perf.notes.map((n) => ({ ...n, vel: Math.min(0.88, n.vel * 0.9) })));
    }

    const activeProg = isUnique ? uniqueMoment!.progression : progression;
    const activeBpc = isUnique ? 1 : bpc;
    let barInSection = 0;

    for (const ph of sec.phrases) {
      const phStart = bar;
      phraseAutomation(ph, phStart, automation);
      if (ph.throwAtEnd && !band) fx.push({ kind: 'delayThrow', beat: (phStart + ph.bars) * 4 - 2, len: 2, intensity: 0.72 });
      if (ph.reverseCrashAtEnd && !band) fx.push({ kind: 'reverseCrash', beat: (phStart + ph.bars) * 4 - 4, len: 4, intensity: 0.6 });

      for (let b = 0; b < ph.bars; b++, bar++, barInSection++) {
        const rnd = mulberry32((inp.seed ^ Math.imul(bar + 1, 0x9e3779b1)) >>> 0);
        const frac = barInSection / Math.max(1, secBars - 1);
        const energy = sec.energy[0] + (sec.energy[1] - sec.energy[0]) * frac;
        const keyPc = isUnique ? (inp.keyPc + (uniqueMoment!.keyLift ?? 0)) % 12 : inp.keyPc;
        const chordStep = Math.floor(bar / activeBpc);
        const chord = activeProg.chords[chordStep % activeProg.chords.length];
        const nextChord = activeProg.chords[(chordStep + 1) % activeProg.chords.length];
        layerMap.push({ section: sec.section, layers: ph.layers });

        // Drums
        const g = composeGrooveBar({
          grammar,
          bar,
          barInPhrase: b,
          phraseBars: ph.bars,
          layers: ph.layers,
          grooveId: ph.groove,
          fill: ph.fill,
          crash: ph.crash,
          energy,
          rnd,
        });
        hits.push(...g.hits);
        kicks.push(...g.kicks);

        // Material contexts: real drop indices inside drops, a clean drop-like loop elsewhere.
        // Every seat inherits the grammar's unified swing16 + swing8 so the whole band grooves together.
        const gSw16 = grammar.swing;
        const gSw8 = grammar.swing8 ?? 0;
        const dropCtx: BarContext = isDrop
          ? { bar, barInSection, sectionBars: secBars, section: 'drop', dropNumber, energy, songEnergy: energy, chord, nextChord, keyPc, scaleId, swing: gSw16, swing8: gSw8 }
          : { bar, barInSection: b % 4, sectionBars: 16, section: 'drop', dropNumber, energy: Math.max(energy, 0.85), songEnergy: energy, chord, nextChord, keyPc, scaleId, swing: gSw16, swing8: gSw8 };

        // Bass
        const bassMode = ph.layers.bass ?? 'off';
        if (bassMode === 'pedal') {
          notes.push({ beat: bar * 4, seat: 'bass', midi: placePcInRange(chord.bassPc, 33, 44), vel: 0.55, len: 3.85 });
        } else if (bassMode !== 'off') {
          let bn = composeBarBass(style, motif, dropCtx, rnd);
          if (bassMode === 'tease') {
            // The first note of each half bar, whatever the pattern's rhythm.
            const firstA = bn.find((n) => n.beat - bar * 4 < 2);
            const firstB = bn.find((n) => n.beat - bar * 4 >= 2);
            bn = [firstA, firstB].filter((n): n is PulseNoteEvent => Boolean(n)).map((n) => ({ ...n, vel: n.vel * 0.8 }));
          }
          notes.push(...bn);
        }

        // Chords
        const chordMode = ph.layers.chords ?? 'off';
        if (chordMode === 'swell') {
          const v = voiceSmoothClubChord(chord, 62, prevSwell, { voices: 4, spread: true });
          prevSwell = v;
          for (const m of v) notes.push({ beat: bar * 4, seat: 'harmony', midi: m, vel: 0.5, len: 3.85 });
        } else if (chordMode !== 'off') {
          const h = composeBarHarmony(style, motif, dropCtx, prevHarm, prevPadA);
          prevHarm = h.voicing;
          prevPadA = h.padVoicing;
          notes.push(...h.notes.filter((n) => n.seat === 'harmony'));
        }

        // Pad
        if ((ph.layers.pad ?? 'off') !== 'off') {
          const padCtx: BarContext = { bar, barInSection: b, sectionBars: ph.bars, section: 'breakdown', dropNumber, energy, chord, nextChord, keyPc, scaleId };
          const p = composeBarHarmony(style, motif, padCtx, undefined, prevPadB);
          prevPadB = p.padVoicing;
          notes.push(...p.notes.filter((n) => n.seat === 'pad').map((n) => ({ ...n, vel: n.vel * (isDrop ? 0.7 : 1) })));
        }

        // Lead: the written hook, shaped by the phrase's mode, locked to the unified band groove clock.
        const leadMode = ph.layers.lead ?? 'off';
        if (leadMode !== 'off' && motif.hook && !(callback && barInSection >= callbackFrom) && !isUnique) {
          notes.push(...leadNotes(motif, style, bar, leadMode, isDrop && dropNumber >= 2, themeTreatment(sec.section, leadMode), phStart, ph.bars, gSw16, gSw8));
        }
      }
    }
  }

  // Triplet swing for seats written without `bandStepBeat` (e.g. `unique` soloist notes & swells).
  if (grammar.swing8) {
    const late = grammar.swing8 / 6;
    for (const n of notes) {
      if (n.seat !== 'unique') continue;
      const f = n.beat - Math.floor(n.beat);
      if (Math.abs(f - 0.5) < 0.03) n.beat += late;
    }
  }

  return { sections, hits, kicks, notes, automation, fx, layerMap };
}

/**
 * Give the listener their section, at least UNIQUE_MIN_BARS long, without changing the song's length
 * (the broadcast clock and the DJ mix points stay where they are). The bars come out of the other
 * sections, first drop first, then the longest section that has a phrase to spare.
 */
export function placeUniqueSection(form: SectionSpec[], shape: UniqueShape, grammar: GenreGrammar): SectionSpec[] {
  const out = form.map((s) => ({ ...s, energy: [...s.energy] as [number, number], phrases: s.phrases.map((p) => ({ ...p, layers: { ...p.layers } })) }));
  const total = formBars(out);
  const secBars = (s: SectionSpec) => s.phrases.reduce((a, p) => a + p.bars, 0);

  // 1. The layout never depends on the shape, so every device shares the same bars for every
  //    shared section: the middle slot is always at least UNIQUE_MIN_BARS when uniqueness is on.
  let mid = out.findIndex((s) => s.section === 'breakdown');
  if (mid < 0) mid = out.findIndex((s) => s.section === 'groove');
  if (mid >= 0) {
    const sec = out[mid];
    while (secBars(sec) < UNIQUE_MIN_BARS) {
      const last = sec.phrases[sec.phrases.length - 1];
      const add = Math.min(8, UNIQUE_MIN_BARS - secBars(sec));
      sec.phrases.splice(sec.phrases.length - 1, 0, { ...last, bars: add, layers: { ...last.layers }, fill: 'none', reverseCrashAtEnd: false, throwAtEnd: false });
    }
    // Pay the bars back (first drop first) so the song keeps its length.
    let over = formBars(out) - total;
    let guard = 0;
    while (over > 0 && guard++ < 32) {
      let from = out.findIndex((s, i) => i !== mid && s.section === 'drop' && s.phrases.length > 1);
      if (from < 0) {
        let best = -1, bestBars = 0;
        out.forEach((s, i) => { if (i !== mid && s.phrases.length > 1 && secBars(s) > bestBars) { best = i; bestBars = secBars(s); } });
        from = best;
      }
      if (from < 0) {
        // Song forms at their shortest: drop an optional section whole (the second pre-chorus).
        const opt = out.findIndex((s, i) => i !== mid && s.optional);
        if (opt < 0) break;
        over -= secBars(out[opt]);
        out.splice(opt, 1);
        if (opt < mid) mid--;
        continue;
      }
      const ps = out[from].phrases;
      const k = Math.max(0, ps.length - 2); // keep the section's ending
      if (ps[k].bars - over >= 4) { ps[k] = { ...ps[k], bars: ps[k].bars - over }; over = 0; break; }
      over -= ps[k].bars;
      ps.splice(k, 1);
    }
    if (over < 0) {
      const last = sec.phrases[sec.phrases.length - 1];
      sec.phrases.splice(sec.phrases.length - 1, 0, { ...last, bars: -over, layers: { ...last.layers }, fill: 'none', reverseCrashAtEnd: false, throwAtEnd: false });
    }
  }

  // 2. The shape decides which section is the listener's and what plays in it.
  const lastDrop = out.map((s) => s.section).lastIndexOf('drop');
  if (shape === 'chorus' && lastDrop >= 0 && secBars(out[lastDrop]) >= UNIQUE_MIN_BARS) {
    out[lastDrop] = { ...out[lastDrop], unique: true, label: 'only yours · chorus' };
    return out;
  }
  if (mid < 0) {
    if (lastDrop >= 0) out[lastDrop] = { ...out[lastDrop], unique: true, label: 'only yours · chorus' };
    return out;
  }
  const sec = out[mid];
  if (shape === 'verse') {
    // A verse: the groove, bass and chords run under the soloist at mid energy, same bars as the slot.
    const main = grammar.grooves.find((g) => g.id !== grammar.thinGroove)?.id;
    const bars = secBars(sec);
    const first = Math.min(8, bars - 4);
    out[mid] = {
      section: 'groove',
      label: 'only yours · verse',
      energy: [0.58, 0.74],
      unique: true,
      phrases: [
        { bars: first, groove: main, layers: { kick: 'on', backbeat: 'on', hats: 'thin', perc: 'on', bass: 'on', chords: 'filtered', pad: 'on' }, fill: 'none' },
        { bars: bars - first, groove: main, layers: { kick: 'on', backbeat: 'on', hats: 'on', perc: 'on', bass: 'on', chords: 'on', pad: 'on' }, fill: 'snareFlam', reverseCrashAtEnd: sec.phrases[sec.phrases.length - 1]?.reverseCrashAtEnd },
      ],
    };
  } else {
    out[mid] = { ...sec, section: 'unique', label: 'only yours', unique: true };
  }
  return out;
}

function phraseAutomation(ph: PhraseSpec, startBar: number, automation: PulseAutoPoint[]) {
  const b0 = startBar * 4;
  const b1 = (startBar + ph.bars) * 4 - 0.02;
  for (const layer of ['bass', 'chords', 'pad', 'lead'] as MusicLayer[]) {
    const m = ph.layers[layer];
    const lane = m ? CUTOFF[m] : undefined;
    if (!lane) continue;
    const seat = LAYER_SEAT[layer];
    automation.push({ beat: b0, seat, target: 'cutoff', value: lane[0] }, { beat: b1, seat, target: 'cutoff', value: lane[1] });
  }
}

/**
 * One theme across the song: intros and grooves hint at the hook's head, builds fragment it,
 * breakdowns play it at half speed, drops state it (hookWriter.develop). Anything else plays the
 * hook as written, shaped by its mode.
 */
function themeTreatment(section: string, mode: LayerMode): ThemeTreatment | undefined {
  if ((section === 'intro' || section === 'groove') && mode === 'tease') return 'hint';
  if (section === 'build' && (mode === 'tease' || mode === 'on')) return 'fragment';
  if (section === 'breakdown' && mode === 'soft') return 'augment';
  return undefined;
}

function leadNotes(
  motif: TrackMotif, style: PulseStyleDef, bar: number, mode: LayerMode, isDrop2: boolean,
  treatment?: ThemeTreatment, phraseStart = bar, phraseBars = 8, swing16 = style.swing, swing8 = 0,
): PulseNoteEvent[] {
  // Developed sections carry their own levels; the written hook is scaled by its mode.
  const evs = treatment ? motif.hook!.develop(bar, treatment, phraseStart, phraseBars) : motif.hook!.notesForBar(bar);
  if (!treatment && mode === 'answer' && bar % 4 < 2) return [];
  const list = !treatment && mode === 'tease' ? evs.slice(0, 1) : evs;
  const velScale = treatment ? 1 : mode === 'soft' ? 0.62 : mode === 'tease' ? 0.5 : isDrop2 ? 0.88 : 0.82;
  const out: PulseNoteEvent[] = [];
  for (const ev of list) {
    const beat = bar * 4 + bandStepBeat(ev.step, swing16, swing8);
    let midi = ev.midi;
    if (mode === 'octave' && midi + 12 <= 88) midi += 12;
    if (ev.graceMidi !== undefined && mode !== 'tease') {
      out.push({ beat: beat - 0.12, seat: 'lead', midi: ev.graceMidi + (midi - ev.midi), vel: clampVel(0.5 * velScale), len: 0.11 });
    }
    out.push({
      beat,
      seat: 'lead',
      midi,
      vel: clampVel(ev.vel * velScale),
      len: mode === 'tease' ? Math.min(ev.len, 1) : ev.len,
      ...(ev.slide ? { slide: true } : {}),
      ...(ev.accent ? { accent: true } : {}),
      ...(ev.articulation ? { articulation: ev.articulation } : {}),
      ...(ev.dynamic ? { dynamic: ev.dynamic } : {}),
      ...(ev.slur ? { slur: ev.slur } : {}),
      ...(ev.hairpin ? { hairpin: ev.hairpin } : {}),
    });
  }
  return out;
}
