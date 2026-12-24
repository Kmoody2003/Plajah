// Channel 8.9 — the band. Writes every note of a planned tune (plan.ts) for the Opus renderer.
//
// Each player plays from the chords and the style, bar by bar:
//   drums   — 1920s press rolls, woodblock and choke cymbal; swing ride "spang-a-lang" with the
//             hi-hat on 2 and 4 and a feathered bass drum; brushes; shuffle; bebop chatter and
//             bombs; show-pit two-beat; straight eighths for after hours. Fills close phrases.
//   bass    — two-beat roots and fifths (tuba in the 1920s), walking lines that aim at the next
//             chord, ballad half notes, straight-eighth pop bass for after hours.
//   piano   — stride, blues triplets, Basie plinks, Charleston, bebop comping, ballad voicings.
//   guitar/banjo — four to the bar.
//   horns   — heads written from a motif (A A′ B A), blues riffs in call and response, New Orleans
//             counterpoint (clarinet above, trombone below), big-band sections in drop-2 with
//             brass punches, a sax soli and a shout chorus; solos built on guide tones,
//             enclosures and chromatic passing notes.
// Time: swing per style (where the offbeat lands), each player's pocket ahead of or behind the
// beat, and a few milliseconds of drift. Pure and deterministic for a given plan.

import type { OpusMovement, OpusNoteEvent, OpusEventRole, OpusRigId, OpusScore, OpusSectionMarker } from '../opus/types';
import { OPUS_RIGS } from '../opus/orchestraRigs';
import {
  TAGS, atOrAbove, chordAt, chordName, parseChart, chordPcs, chordScale, gospelJazzVoicing, guideTones, nearest, pc,
  quartalVoicing, rootlessVoicing, sectionVoicing, shellVoicing, tynerFifths,
  type Chord, type ChordBar,
} from './harmony';
import { BEATS_PER_BAR, ENDING_RING_SEC, hashSeed, rng, type SectionKind, type TunePlan, type TuneSection, type SectionTexture, type TextureMember } from './plan';
import { JAZZ_STYLES, RIG_LABEL, type JazzStyle } from './styles';
import { HORN_CHARACTER, POCKET_MS, eraFor, feelClass, hornLagMs, soloOffbeat } from './feel';
import { shoutRiff, writeHead, type MelodyNote } from './heads';
import { dialectFor, improvise, type Dialect, type LineContext, type LineMemory, type LineNote } from './vocab';
import { JAZZ_HORN_FEEL } from '../opus/hornExpression';
import { buildVirtualBandPerformance } from './virtualBandDirector';
import { STRING_CHAIRS, voiceStrings } from './strings';

// ── the bar timeline ──────────────────────────────────────────────────────────────────────────

interface Bar {
  index: number;
  sec: TuneSection;
  secIndex: number;
  /** Bar inside its section. */
  inSec: number;
  /** Bar inside the chorus chart (for phrase position). */
  chartBar: number;
  chords: ChordBar;
  next: Chord;
  /** Chorus number inside a section (solo choruses). */
  chorusNo: number;
  energy: number;
}

const ENERGY: Record<SectionKind, number> = {
  intro: 0.5, verse: 0.38, head: 0.62, ensemble: 0.7, solo: 0.58, soli: 0.7, trade: 0.74, shout: 0.95, headOut: 0.7, rideOut: 0.92, tag: 0.8, cadenza: 0.45, ending: 0.85,
};

function transposeBar(b: ChordBar, k: number): ChordBar {
  if (!k) return b;
  return { chords: b.chords.map((s) => ({ ...s, chord: { ...s.chord, root: pc(s.chord.root + k) } })) };
}

function buildTimeline(plan: TunePlan): Bar[] {
  const bars: Bar[] = [];
  const tonic: ChordBar = { chords: [{ beat: 0, beats: 4, chord: plan.chorus[plan.chorus.length - 1].chords.slice(-1)[0].chord }] };
  // the ending sits on the tonic of the key (lifted if the last section was)
  plan.sections.forEach((sec, si) => {
    for (let k = 0; k < sec.bars; k++) {
      let chart: ChordBar[];
      let at = k;
      if (sec.kind === 'intro') chart = plan.intro;
      else if (sec.kind === 'verse') chart = plan.verse;
      else if (sec.kind === 'tag') {
        const prevShift = plan.sections[si - 1]?.keyShift ?? 0;
        chart = parseChart(TAGS[hashSeed(plan.seed, 'tag') % TAGS.length], pc(plan.keyPc + prevShift));
        at = k % 2;
      }
      else if (sec.kind === 'cadenza') {
        // alone over the dominant, before the band's last chord
        const prevShift = plan.sections[si - 1]?.keyShift ?? 0;
        chart = [{ chords: [{ beat: 0, beats: 4, chord: { root: pc(plan.keyPc + prevShift + 7), quality: '7' as const } }] }];
        at = 0;
      }
      else if (sec.kind === 'ending') {
        const prevShift = plan.sections[si - 1]?.keyShift ?? 0;
        const home = { root: pc(plan.keyPc + prevShift), quality: plan.style === 'intermission' || JAZZ_STYLES[plan.style as keyof typeof JAZZ_STYLES]?.modernHarmony ? '6' as const : 'maj' as const };
        const firstCh = plan.chorus[0]?.chords[0]?.chord;
        const minorHome = plan.form === 'minorBlues' || (firstCh && ['min', 'm7', 'm9', 'm11', 'm6', 'mMaj7'].includes(firstCh.quality));
        chart = [{ chords: [{ beat: 0, beats: 4, chord: minorHome ? { root: home.root, quality: 'm9' } : home }] }];
        at = 0;
        void tonic;
      } else {
        chart = plan.chorus;
        at = (sec.chartOffset + k) % chart.length;
      }
      const L = chart.length;
      const chords = transposeBar(chart[at % L], sec.keyShift);
      bars.push({
        index: sec.startBar + k, sec, secIndex: si, inSec: k, chartBar: at, chords,
        next: chords.chords[0].chord, chorusNo: Math.floor((sec.chartOffset + k) / Math.max(1, plan.chorus.length)),
        energy: ENERGY[sec.kind],
      });
    }
  });
  for (let i = 0; i < bars.length; i++) {
    bars[i].next = (bars[i + 1] ?? bars[i]).chords.chords[0].chord;
    // solos build chorus by chorus; the last chorus of a section leans in
    const b = bars[i];
    if (b.sec.kind === 'solo') b.energy = Math.min(0.85, b.energy + 0.06 * b.chorusNo + 0.08 * (b.inSec / Math.max(1, b.sec.bars)));
  }
  return bars;
}

// ── the session ───────────────────────────────────────────────────────────────────────────────

const ROLE: Partial<Record<OpusRigId, OpusEventRole>> = {
  jzBass: 'bass', jzElecBass: 'bass', jzTuba: 'bass', jzKick: 'percussion', jzSnare: 'percussion', jzBlock: 'percussion', jzRide: 'percussion',
  jzHat: 'percussion', jzCrash: 'percussion', jzTom: 'percussion', jzVibes: 'melody',
  jzPiano: 'accompaniment', jzUpright: 'accompaniment', jzOrgan: 'accompaniment', jzRhodes: 'accompaniment', jzFeltPiano: 'accompaniment',
  jzGuitar: 'accompaniment', jzBanjo: 'accompaniment', jzTrumpets: 'brass', jzTrombones: 'brass', jzSaxes: 'harmony', frenchHorn: 'harmony',
  stringOrchestra: 'melody', violin1: 'melody', violin2: 'harmony', viola: 'harmony', cello: 'harmony',
};

class Session {
  readonly events: OpusNoteEvent[] = [];
  readonly beatSec: number;
  readonly r: () => number;
  constructor(readonly plan: TunePlan, readonly swing: number) {
    this.beatSec = 60 / plan.bpm;
    this.r = rng(hashSeed(plan.seed, 'band'));
    const era = eraFor(plan.style);
    const straight = plan.swing <= 0.53;
    this.hornLag = straight ? 6 : hornLagMs(era, plan.bpm);
    this.hornSwing = straight ? plan.swing : soloOffbeat(era, plan.bpm);
  }
  /** Soloists' downbeat lag (ms) and offbeat placement, measured (feel.ts). */
  readonly hornLag: number;
  readonly hornSwing: number;

  /** Beat position (bar-relative, may exceed 4) → seconds, with swing on the offbeat eighths. */
  time(bar: number, beat: number, straight = false, swing = this.swing): number {
    const whole = Math.floor(beat);
    const f = beat - whole;
    const s = straight ? 0.5 : swing;
    const sw = f < 0.5 ? (f / 0.5) * s : s + ((f - 0.5) / 0.5) * (1 - s);
    return (bar * BEATS_PER_BAR + whole + sw) * this.beatSec;
  }

  note(rig: OpusRigId, midi: number, bar: number, beat: number, lenBeats: number, vel: number, o: { straight?: boolean; role?: OpusEventRole; artic?: OpusNoteEvent['articulation']; fit?: boolean } = {}): void {
    const spec = OPUS_RIGS[rig];
    let n = Math.round(midi);
    if (o.fit !== false) {
      while (n < spec.floor) n += 12;
      while (n > spec.ceiling) n -= 12;
    }
    const drift = (this.r() - 0.5) * 0.012;
    const sw = feelClass(rig) === 'horn' ? this.hornSwing : this.swing;
    const at = Math.max(0, this.time(bar, beat, o.straight, sw) + this.lean(rig, beat) + drift);
    const end = this.time(bar, beat + lenBeats, o.straight, sw);
    this.events.push({
      at,
      rig,
      note: n,
      velocity: Math.max(0.08, Math.min(0.96, vel * (0.94 + this.r() * 0.12))),
      holdSec: Math.max(0.05, end - at - 0.012),
      role: o.role ?? ROLE[rig] ?? 'melody',
      articulation: o.artic,
      movementIndex: 0,
    });
  }

  /**
   * Where this player sits against the beat (seconds). Horns lay their downbeats back and land
   * their offbeats with the cymbal (feel.ts); the rhythm section keeps its own pocket.
   */
  lean(rig: OpusRigId, beat: number): number {
    if (feelClass(rig) !== 'horn') return (POCKET_MS[rig] ?? 0) / 1000;
    const f = beat - Math.floor(beat);
    const w = f < 0.5 ? 1 - f / 0.5 : (f - 0.5) / 0.5;
    return (this.hornLag * (HORN_CHARACTER[rig] ?? 1) * w * w) / 1000;
  }

  chord(rig: OpusRigId, notes: number[], bar: number, beat: number, len: number, vel: number, roll = 0): void {
    notes.forEach((n, i) => this.note(rig, n, bar, beat + i * roll, len - i * roll, vel * (i === notes.length - 1 ? 1.06 : 1)));
  }

  /** The last string voicing, so the next chord is led from it (strings.ts). */
  private strPrev: number[] | null = null;
  /**
   * A chord for the four string sections, each part led to its nearest note. `parts` picks which
   * sections play (0 cellos … 3 1st violins), e.g. [0, 1] for violas and cellos under a melody.
   */
  strings(c: Chord, bar: number, beat: number, len: number, vel: number, top: number, modern: boolean, parts: number[] = [0, 1, 2, 3]): void {
    const v = voiceStrings(c, this.strPrev, top, modern);
    this.strPrev = v;
    for (const k of parts) {
      const prev = this.strHeld[k];
      const start = this.time(bar, beat, true);
      // a common tone stays on the string: the bow carries on instead of re-attacking
      if (prev && prev.note === v[k] && Math.abs(prev.at + prev.holdSec + 0.012 - start) < 0.09 && prev.holdSec < 9) {
        prev.holdSec = Math.max(prev.holdSec, this.time(bar, beat + len, true) - prev.at - 0.012);
        continue;
      }
      // the inner parts sit a touch under the outer ones; the cellos carry the bass. Sections
      // never move as one: each lands a little early or late, breathes across a 4-bar phrase arch,
      // and overlaps slightly so ARCO fires true single-bow legato finger shifts (`slur()`).
      const phraseArch = [0.92, 1.06, 1.14, 0.96][bar & 3];
      const lvl = (k === 3 ? 1.04 : k === 0 ? 1.02 : 0.94) * phraseArch * (0.92 + this.r() * 0.16);
      const late = (this.r() - 0.35) * 0.09;
      // Keep velocity in ARCO's expressive vibrato & wood-resonance singing zone. The soft pads
      // (vel 0.18-0.22) used to land under a 0.30 floor, which flattened the phrase arch and the
      // part balance to one level; the offset keeps both, at the same average level.
      const dynVel = Math.max(0.26, Math.min(0.84, 0.06 + vel * 1.18 * lvl));
      // written legato with slight overlap so ARCO slurs smoothly across chord changes
      this.note(STRING_CHAIRS[k], v[k], bar, beat + late, len - late + 0.06, dynVel, { straight: true, fit: false, artic: 'legato' });
      this.strHeld[k] = this.events[this.events.length - 1];
    }
  }
  private strHeld: (OpusNoteEvent | undefined)[] = [];
}

const isBluesForm = (p: TunePlan) => p.form === 'blues12' || p.form === 'jazzBlues' || p.form === 'minorBlues';
const phraseLen = (p: TunePlan) => (isBluesForm(p) ? 4 : 8);

/** New Orleans breaks: the last two bars of a strain, the band stops and one horn plays alone. */
function isBreak(plan: TunePlan, b: Bar): boolean {
  if (plan.style !== 'nola' || plan.form !== 'strain') return false;
  if (b.sec.kind !== 'ensemble' && b.sec.kind !== 'solo') return false;
  const p = b.chartBar % 16;
  return (p === 14 || p === 15) && b.chorusNo % 2 === 0;
}

/**
 * Stop-time: for the first bars of some solos the band plays only a hit on the downbeat and
 * leaves the soloist out in the open (New Orleans, the tent-show blues, Kansas City).
 */
function isStopTime(plan: TunePlan, b: Bar): boolean {
  if (b.sec.kind !== 'solo' || !(plan.style === 'nola' || plan.style === 'classic-blues' || plan.style === 'kc')) return false;
  if (hashSeed(plan.seed, 'stop', b.sec.startBar) % 3 !== 0) return false;
  return b.inSec < (plan.form === 'strain' ? 8 : 4);
}

// ── drums ─────────────────────────────────────────────────────────────────────────────────────

function drums(s: Session, st: JazzStyle | null, b: Bar, bars: Bar[], hits: Map<number, number[]>): void {
  if (!st) return;
  const plan = s.plan;
  const r = s.r;
  const e = b.energy;
  const i = b.index;
  const pl = phraseLen(plan);
  const lastOfPhrase = (b.chartBar % pl) === pl - 1 && b.sec.kind !== 'ending';
  const sectionStart = b.inSec === 0 && b.sec.kind !== 'intro' && b.sec.kind !== 'verse';
  const brk = isBreak(plan, b);
  const ending = b.sec.kind === 'ending';

  const alone = textureAt(b);
  if (alone && alone.keep.length === 1 && alone.keep[0] === 'drums') {
    // a drum break: the band stops and the drummer builds a bar into the out-chorus
    s.note('jzKick', 36, i, 0, 0.5, 0.5);
    for (let k = 0; k < 6; k++) s.note('jzSnare', 62, i, k / 3, 0.3, 0.22 + 0.04 * k + (k % 3 === 0 ? 0.06 : 0), { straight: true });
    [62, 62, 50, 50, 43, 43].forEach((n, k) => s.note(n === 62 ? 'jzSnare' : 'jzTom', n, i, 2 + k / 3, 0.3, 0.36 + 0.05 * k, { straight: true }));
    s.note('jzKick', 36, i, 3.667, 0.3, 0.6);
    return;
  }
  if (ending) {
    if (b.inSec === 0) {
      s.note('jzKick', 36, i, 0, 2, 0.7);
      s.note('jzCrash', 66, i, 0, 6, plan.style === 'nola' ? 0.62 : 0.66);
      if (st.drums !== 'twenties') s.note('jzSnare', 63, i, 1, 2.5, 0.34); // a roll under the held chord
    } else {
      s.note('jzKick', 36, i, 0, 2, 0.6);
      s.note('jzCrash', 68, i, 0, 4, 0.6);
    }
    return;
  }
  if (sectionStart && b.secIndex > 0) s.note('jzCrash', 66, i, 0, 3, 0.36 + 0.3 * e);
  if (brk) {
    if (b.chartBar % 16 === 14) {
      s.note('jzCrash', 68, i, 0, 0.5, 0.5);
      s.note('jzKick', 36, i, 0, 0.5, 0.55);
    }
    return;
  }
  if (isStopTime(plan, b)) {
    s.note('jzKick', 36, i, 0, 0.5, 0.5);
    s.note(st.drums === 'twenties' ? 'jzCrash' : 'jzSnare', st.drums === 'twenties' ? 64 : 62, i, 0, 0.3, 0.46);
    if (b.inSec % 2 === 1) s.note('jzHat', 78, i, 2, 0.4, 0.3);
    return;
  }
  const bandHits = hits.get(i) ?? [];
  for (const h of bandHits) {
    s.note('jzKick', 36, i, h, 0.5, 0.42 + 0.3 * e);
    if (e > 0.7) s.note('jzSnare', 62, i, h, 0.3, 0.32 + 0.2 * e);
  }

  const fill = lastOfPhrase && (r() < 0.55 + 0.4 * e);
  const ride = (vels: number[]) => {
    const pos = [0, 1, 1.5, 2, 3, 3.5];
    // the bow of the ride; the bell when the band is shouting
    const tip = b.sec.kind === 'shout' || b.sec.kind === 'rideOut' ? 74 : 72;
    pos.forEach((p, k) => s.note('jzRide', tip, i, p, p % 1 ? 0.5 : 1, vels[k] * (0.8 + 0.4 * e)));
  };
  // a fill around the kit: snare, rack tom, floor tom, in triplets over beats 3 and 4
  const tomFill = (lift: number) => {
    const order = [62, 62, 50, 50, 43, 43];
    order.forEach((n, k) => s.note(n === 62 ? 'jzSnare' : 'jzTom', n, i, 2 + k * 0.333, 0.3, 0.28 + 0.05 * k + lift, { straight: true }));
    s.note('jzKick', 36, i, 3.667, 0.3, 0.5);
  };

  switch (st.drums) {
    case 'twenties': {
      for (let q = 0; q < 4; q++) s.note('jzKick', 36, i, q, 0.5, q % 2 === 0 ? 0.32 : 0.22);
      const useBlock = b.sec.kind === 'solo' && b.sec.soloist === 'jzClarinet' || (b.sec.kind === 'intro');
      for (const q of [1, 3]) {
        if (useBlock) {
          s.note('jzBlock', 72, i, q, 0.3, 0.42);
          s.note('jzBlock', 76, i, q + 0.5, 0.3, 0.3);
        } else {
          // press roll: the stick buzzing into the head on 2 and 4, held for an eighth
          s.note('jzSnare', 63, i, q, 0.45, 0.3 + 0.12 * e, { straight: true });
        }
      }
      if (fill || (b.chartBar % pl === pl - 1 && e > 0.8)) s.note('jzCrash', 64, i, 3.5, 0.25, 0.5); // the choke cymbal
      break;
    }
    case 'brushes': {
      // The left hand circles the head and never leaves it: each stroke lifts while the next
      // lands (the holds overlap), one circle a bar at ballad tempos, two above. No two strokes
      // weigh the same, and the stroke into 2 and 4 leans a little.
      const circle = plan.bpm < 92 ? 4 : 2;
      for (let q = 0; q < 4; q += circle) {
        const lean = q === 2 || circle === 4 ? 1.08 : 0.94;
        s.note('jzSnare', 59, i, q + (r() - 0.5) * 0.05, circle + 0.3, (0.13 + 0.08 * e) * lean * (0.82 + 0.36 * r()), { straight: true });
      }
      // the right hand taps 2 and 4, the skip note mostly, now and then a ghost on the "and" of 1 or 3
      for (const q of [1, 3]) {
        s.note('jzSnare', 60, i, q, 0.4, (0.3 + 0.1 * e) * (0.86 + 0.28 * r()));
        if (r() < 0.7) s.note('jzSnare', 60, i, q + 0.5, 0.3, 0.12 + 0.08 * r());
        if (r() < 0.12) s.note('jzSnare', 60, i, q - 0.5, 0.25, 0.09 + 0.05 * r());
      }
      for (let q = 0; q < 4; q++) s.note('jzKick', 36, i, q, 0.4, 0.13);
      s.note('jzHat', 78, i, 1, 0.4, 0.28);
      s.note('jzHat', 78, i, 3, 0.4, 0.28);
      if (fill) for (let k = 0; k < 3; k++) s.note('jzSnare', 60, i, 2 + k * 0.667, 0.3, 0.34 + k * 0.07, { straight: true });
      break;
    }
    case 'shuffle': {
      for (let q = 0; q < 4; q++) {
        s.note('jzRide', 72, i, q, 0.6, 0.38 + (q % 2) * 0.08);
        s.note('jzRide', 72, i, q + 0.5, 0.3, 0.24);
        s.note('jzKick', 36, i, q, 0.4, 0.24);
      }
      s.note('jzSnare', 62, i, 1, 0.4, 0.42 * (0.7 + 0.5 * e));
      s.note('jzSnare', 62, i, 3, 0.4, 0.42 * (0.7 + 0.5 * e));
      s.note('jzHat', 78, i, 1, 0.4, 0.3);
      s.note('jzHat', 78, i, 3, 0.4, 0.3);
      break;
    }
    case 'swing':
    case 'bebop': {
      const light = st.drums === 'bebop' ? 0.85 : 1;
      ride([0.42, 0.5, 0.28, 0.42, 0.52, 0.28].map((v) => v * light));
      s.note('jzHat', 78, i, 1, 0.4, 0.34);
      s.note('jzHat', 78, i, 3, 0.4, 0.34);
      for (let q = 0; q < 4; q++) s.note('jzKick', 36, i, q, 0.4, st.drums === 'bebop' ? 0.09 : 0.17);
      // snare comping: a few swung chatters
      const chat = st.drums === 'bebop' ? 2 + Math.floor(r() * 3) : Math.floor(r() * 2.2);
      for (let k = 0; k < chat; k++) {
        const p = Math.floor(r() * 8) / 2;
        s.note('jzSnare', 62, i, p, 0.3, 0.14 + 0.18 * r() * e);
      }
      if (st.drums === 'bebop' && r() < 0.22 + 0.2 * e) {
        const p = [0.5, 1.5, 2.5, 3.5][Math.floor(r() * 4)];
        s.note('jzKick', 36, i, p, 0.5, 0.5 + 0.2 * e);
        if (r() < 0.4) s.note('jzCrash', 64, i, p, 1.5, 0.34);
      }
      // big band shout: the hi-hat opens on the "and" of 4 and closes on 1
      if (b.sec.kind === 'shout' && st.drums === 'swing' && b.inSec % 2 === 1) s.note('jzHat', 82, i, 3.5, 0.5, 0.3);
      if (fill) tomFill(0.2 * e);
      break;
    }
    case 'show': {
      const four = b.sec.kind !== 'verse';
      for (let q = 0; q < 4; q++) {
        if (q % 2 === 0) s.note('jzKick', 36, i, q, 0.5, 0.36);
        else if (four) s.note('jzSnare', 62, i, q, 0.4, 0.3 + 0.2 * e);
        s.note('jzRide', 72, i, q, 1, (four ? 0.26 : 0.14) + 0.1 * e);
      }
      if (!four) { s.note('jzSnare', 60, i, 1, 0.4, 0.14); s.note('jzSnare', 60, i, 3, 0.4, 0.14); }
      if (fill) tomFill(0.1 * e);
      break;
    }
    case 'straight': {
      for (let k = 0; k < 8; k++) s.note('jzHat', 80, i, k * 0.5, 0.3, k % 2 ? 0.14 : 0.22, { straight: true });
      s.note('jzKick', 36, i, 0, 0.5, 0.34, { straight: true });
      s.note('jzKick', 36, i, 2.5, 0.5, 0.26, { straight: true });
      // late-night lounge: cross-stick on 2 and 4
      s.note('jzSnare', 61, i, 1, 0.4, 0.3, { straight: true });
      s.note('jzSnare', 61, i, 3, 0.4, 0.32, { straight: true });
      if (fill) s.note('jzCrash', 66, i, 3.5, 1, 0.2, { straight: true });
      break;
    }
    case 'hard-bop': {
      // Art Blakey / Blue Note drive: authoritative ride + heavy 2 & 4 chick + gospel backbeat accents + press-roll turnarounds!
      ride([0.46, 0.56, 0.32, 0.46, 0.58, 0.34]);
      s.note('jzHat', 78, i, 1, 0.4, 0.40);
      s.note('jzHat', 78, i, 3, 0.4, 0.42);
      for (let q = 0; q < 4; q++) s.note('jzKick', 36, i, q, 0.4, q % 2 === 0 ? 0.22 : 0.14);
      // Heavy soulful backbeat snare/rim lean on 2 & 4 during heads and shout energy
      if (e >= 0.6) {
        s.note('jzSnare', 62, i, 1, 0.35, 0.24 + 0.16 * e);
        s.note('jzSnare', 62, i, 3, 0.35, 0.28 + 0.18 * e);
      }
      if (r() < 0.35) s.note('jzSnare', 62, i, [0.5, 2.5, 3.5][Math.floor(r() * 3)], 0.3, 0.2 + 0.18 * e);
      // Signature Art Blakey press-roll swell into phrase boundaries!
      if (fill) {
        s.note('jzSnare', 63, i, 2.5, 1.4, 0.44 + 0.18 * e, { straight: true });
        s.note('jzKick', 36, i, 3.5, 0.4, 0.54);
      }
      break;
    }
    case 'elvin': {
      // Elvin Jones / Tony Williams polyrhythmic 3-against-4 cascading ride & rolling triplet snare/tom waves!
      const ridePos = b.inSec % 2 === 0 ? [0, 1, 1.5, 2.5, 3, 3.5] : [0, 0.5, 1.5, 2, 3, 3.5];
      ridePos.forEach((p, k) => s.note('jzRide', e > 0.78 ? 74 : 72, i, p, 0.55, (0.36 + (k % 2 ? 0.12 : 0)) * (0.8 + 0.4 * e)));
      s.note('jzHat', 78, i, 1, 0.4, 0.32);
      s.note('jzHat', 78, i, 3, 0.4, 0.34);
      // Polyrhythmic 3-against-4 kick/snare/tom waves (dotted-quarter / triplet dialogue)
      if (r() < 0.65) s.note('jzKick', 36, i, b.inSec % 2 === 0 ? 0 : 1.5, 0.45, 0.34 + 0.16 * e);
      if (r() < 0.5) s.note('jzKick', 36, i, 2.667, 0.4, 0.30 + 0.14 * e, { straight: true });
      for (let t3 = 0; t3 < 3; t3++) {
        if (r() < 0.34 + 0.22 * e) {
          const voice = t3 === 2 ? 'jzTom' : 'jzSnare';
          s.note(voice, voice === 'jzTom' ? 45 : 62, i, 1 + t3 * 0.667, 0.32, 0.22 + 0.18 * e, { straight: true });
        }
      }
      if (fill) tomFill(0.24 * e);
      break;
    }
    case 'bossa': {
      // Authentic Brazilian Bossa Nova 2-bar cross-stick clave (1, &2, 4 | 2, &3) + soft surdo kick + straight 8th hat!
      for (let k = 0; k < 8; k++) s.note('jzHat', 80, i, k * 0.5, 0.26, k % 2 === 0 ? 0.22 : 0.14, { straight: true });
      // Surdo kick pattern: beat 1, & of 2, beat 3, & of 4 (dotted-quarter heartbeat!)
      s.note('jzKick', 36, i, 0, 0.5, 0.34, { straight: true });
      s.note('jzKick', 36, i, 1.5, 0.4, 0.22, { straight: true });
      s.note('jzKick', 36, i, 2, 0.5, 0.30, { straight: true });
      s.note('jzKick', 36, i, 3.5, 0.4, 0.24, { straight: true });
      // 2-bar Bossa Nova cross-stick clave
      const clave = b.chartBar % 2 === 0 ? [0, 1.5, 3] : [0.5, 2];
      for (const p of clave) s.note('jzSnare', 61, i, p, 0.32, 0.34 + 0.08 * e, { straight: true });
      if (fill) s.note('jzRide', 72, i, 3.5, 0.6, 0.26, { straight: true });
      break;
    }
    case 'funk-fusion': {
      // Harvey Mason / Mike Clark 1970s Jazz-Funk linear 16th hi-hat + crisp backbeat + ghosted funk snare!
      for (let k = 0; k < 16; k++) {
        const open = k === 14 && b.inSec % 2 === 1;
        const velH = k % 4 === 0 ? 0.28 : k % 2 === 0 ? 0.20 : 0.12;
        s.note('jzHat', open ? 82 : 80, i, k * 0.25, open ? 0.42 : 0.18, velH * (0.85 + 0.3 * e), { straight: true });
      }
      // Syncopated funk kick (1, a of 1, & of 2, & of 3)
      for (const p of b.inSec % 2 === 0 ? [0, 0.75, 2.5] : [0, 1.5, 2.5, 3.25]) {
        s.note('jzKick', 36, i, p, 0.38, p === 0 ? 0.52 : 0.38 + 0.1 * e, { straight: true });
      }
      // Crack snare on 2 & 4 + ghosted 16th chatter on e of 2 / a of 3
      s.note('jzSnare', 62, i, 1, 0.32, 0.46 + 0.16 * e, { straight: true });
      s.note('jzSnare', 62, i, 3, 0.32, 0.48 + 0.16 * e, { straight: true });
      s.note('jzSnare', 62, i, 1.75, 0.18, 0.16, { straight: true });
      if (r() < 0.7) s.note('jzSnare', 62, i, 3.75, 0.18, 0.18, { straight: true });
      if (fill) tomFill(0.18 * e);
      break;
    }
    case 'dilla-modern': {
      // J Dilla / Chris Dave / Yussef Dayes unquantized modern jazz pocket:
      // Slightly early swung hats, HEAVY lagged snare/rim (+0.055 beats!), double-flam breathing kick!
      for (let k = 0; k < 8; k++) {
        const hatOff = k % 2 === 1 ? 0.05 : -0.014;
        const open = k === 7 && b.inSec % 2 === 1;
        s.note('jzHat', open ? 82 : 80, i, Math.max(0, k * 0.5 + hatOff), open ? 0.4 : 0.24, k % 2 === 0 ? 0.24 : 0.15, { straight: true });
      }
      // Breathing unquantized kick + occasional double-kick pickup before beat 3
      s.note('jzKick', 36, i, 0, 0.45, 0.46, { straight: true });
      if (b.inSec % 2 === 1) s.note('jzKick', 36, i, 1.72, 0.3, 0.28, { straight: true });
      s.note('jzKick', 36, i, 2.54, 0.42, 0.38, { straight: true });
      // Signature late lagged snare / cross-stick (+0.055 beats = ~33 ms behind at 100 BPM!)
      const snareStroke = e > 0.65 ? 62 : 61;
      s.note('jzSnare', snareStroke, i, 1.055, 0.35, 0.36 + 0.14 * e, { straight: true });
      s.note('jzSnare', snareStroke, i, 3.058, 0.35, 0.38 + 0.14 * e, { straight: true });
      if (r() < 0.45) s.note('jzSnare', 62, i, 2.28, 0.2, 0.16, { straight: true });
      if (fill) {
        s.note('jzTom', 48, i, 3.25, 0.25, 0.34, { straight: true });
        s.note('jzSnare', 62, i, 3.55, 0.3, 0.42, { straight: true });
      }
      break;
    }
  }
  void bars;
}

// ── bass ──────────────────────────────────────────────────────────────────────────────────────

function bass(s: Session, st: JazzStyle | null, b: Bar, mem: { last: number }): void {
  if (!st) return;
  const plan = s.plan;
  const r = s.r;
  const rig = st.bass.rig;
  const i = b.index;
  const lo = rig === 'jzTuba' ? 31 : 31;
  const hi = rig === 'jzTuba' ? 50 : 52;
  const near = (p: number, t: number) => {
    let n = nearest(p, t);
    while (n < lo) n += 12;
    while (n > hi) n -= 12;
    return n;
  };
  const vel = 0.5 + 0.18 * b.energy;
  if (b.sec.kind === 'ending') {
    if (b.inSec === 0) s.note(rig, near(b.chords.chords[0].chord.root, 36), i, 0, 7.5, 0.62);
    return;
  }
  if (isBreak(plan, b)) {
    if (b.chartBar % 16 === 14) s.note(rig, near(b.chords.chords[0].chord.root, 38), i, 0, 0.5, 0.6);
    return;
  }
  if (isStopTime(plan, b)) {
    s.note(rig, near(b.chords.chords[0].chord.root, 38), i, 0, 0.6, 0.62);
    return;
  }
  const feel = st.bass.feel === 'walk' && (b.sec.kind === 'intro' && st.id !== 'bebop') ? 'two-beat' : st.bass.feel;
  const chords = b.chords.chords;
  switch (feel) {
    case 'two-beat':
    case 'ballad': {
      const c1 = chords[0].chord;
      const c2 = chordAt(b.chords, 2);
      const root = near(c1.root, mem.last || 38);
      s.note(rig, root, i, 0, feel === 'ballad' ? 1.9 : 1.3, vel + 0.06);
      const second = c2 !== c1 ? near(c2.root, root) : near(pc(c1.root + (chordPcs(c1).includes(pc(c1.root + 7)) ? 7 : 6)), root - 5);
      if (feel === 'ballad' && r() < 0.4 && c2 === c1) {
        s.note(rig, second, i, 2, 1.0, vel);
        s.note(rig, near(pc(b.next.root + (r() < 0.5 ? 1 : -1)), second), i, 3, 0.9, vel - 0.06);
      } else {
        s.note(rig, second, i, 2, feel === 'ballad' ? 1.9 : 1.3, vel);
      }
      mem.last = second;
      // a walk-up into the next chord now and then (1920s tuba players loved them)
      if (feel === 'two-beat' && b.next.root !== c2.root && r() < 0.3) {
        s.note(rig, near(pc(b.next.root - 1), second), i, 3.5, 0.45, vel - 0.08);
      }
      break;
    }
    case 'walk': {
      const plan4: number[] = [];
      const segs = chords.length === 1 ? [{ c: chords[0].chord, from: 0, n: 4 }] : chords.map((c) => ({ c: c.chord, from: c.beat, n: c.beats }));
      let prev = mem.last || 38;
      segs.forEach((seg, si) => {
        const target = si + 1 < segs.length ? segs[si + 1].c : b.next;
        const root = near(seg.c.root, prev);
        const tgt = near(target.root, root + (r() < 0.5 ? 3 : -3));
        const tones = chordPcs(seg.c);
        const scale = chordScale(seg.c, plan.keyPc, false);
        const line = [root];
        for (let k = 1; k < seg.n; k++) {
          const left = seg.n - k;
          if (left === 1) {
            // approach note: a half step from the target, or its fifth
            const choice = r();
            const ap = choice < 0.55 ? tgt + (tgt > line[k - 1] ? -1 : 1) : choice < 0.8 ? tgt + (r() < 0.5 ? 1 : -1) : near(pc(target.root + 7), tgt);
            line.push(Math.max(lo, Math.min(hi, ap)));
          } else {
            const dir = Math.sign(tgt - line[k - 1]) || (r() < 0.5 ? 1 : -1);
            const pool = (k === 2 ? tones : scale);
            let cand = line[k - 1] + dir;
            for (let step = 0; step < 6; step++, cand += dir) if (pool.includes(pc(cand))) break;
            if (cand < lo || cand > hi) cand = near(tones[Math.floor(r() * tones.length)], line[k - 1]);
            line.push(cand);
          }
        }
        line.forEach((n, k) => plan4.push(n));
        prev = line[line.length - 1];
      });
      // a walking bassist leans on 2 and 4 a touch, lands the downbeat, and now and then lets a
      // passing note go nearly dead (a ghost) or digs one in
      plan4.forEach((n, k) => {
        let v = vel + (k === 0 ? 0.06 : 0) + (k % 2 ? 0.04 : -0.02) + (r() - 0.5) * 0.08;
        const roll = r();
        if (k === 2 && roll < 0.12) v -= 0.2;
        else if (roll > 0.94) v += 0.1;
        s.note(rig, n, i, k, k === 2 && v < vel - 0.12 ? 0.5 : 0.95, Math.max(0.2, v));
      });
      mem.last = plan4[plan4.length - 1];
      break;
    }
    case 'straight': {
      const c1 = chords[0].chord;
      const c2 = chordAt(b.chords, 2);
      const root = near(c1.root, mem.last || 36);
      s.note(rig, root, i, 0, 1.4, vel + 0.05, { straight: true });
      s.note(rig, root + (r() < 0.5 ? 12 : 7), i, 1.5, 0.4, vel - 0.12, { straight: true });
      const r2 = near(c2.root, root);
      s.note(rig, r2, i, 2.5, 0.9, vel, { straight: true });
      s.note(rig, near(pc(b.next.root + (r() < 0.6 ? -1 : 2)), r2), i, 3.5, 0.45, vel - 0.08, { straight: true });
      mem.last = r2;
      break;
    }
    case 'modal-pedal': {
      // Modal / Spiritual bass: hypnotic pedal root & 5th in heads/low energy, surging into walking lines on solo peaks!
      const c1 = chords[0].chord;
      const root = near(c1.root, mem.last || 36);
      if (b.sec.kind === 'solo' && b.energy > 0.68) {
        // Surge into an energized modal walking line
        const scale = chordScale(c1, plan.keyPc, false);
        const fifth = near(pc(c1.root + 7), root + 5);
        const step3 = near(scale[Math.floor(r() * scale.length)], fifth);
        const app = near(pc(b.next.root + (r() < 0.5 ? -1 : 1)), root);
        [root, fifth, step3, app].forEach((n, q) => s.note(rig, n, i, q, 0.92, vel + (q === 0 ? 0.06 : 0)));
        mem.last = app;
      } else {
        // Hypnotic McCoy/Jimmy Garrison pedal bounce: beat 1, & of 2, beat 4!
        const fifth = near(pc(c1.root + 7), root + 4);
        s.note(rig, root, i, 0, 1.45, vel + 0.06);
        s.note(rig, fifth, i, 1.5, 0.95, vel - 0.04);
        s.note(rig, root, i, 2.5, 1.0, vel);
        if (b.next.root !== c1.root) s.note(rig, near(pc(b.next.root - 1), root), i, 3.5, 0.45, vel - 0.06);
        mem.last = root;
      }
      break;
    }
    case 'tumbao-bossa': {
      // Brazilian Bossa Nova / Afro-Cuban bass: root on 1, anticipatory 5th on & of 2, 5th on 3, anticipation into next chord on & of 4!
      const c1 = chords[0].chord;
      const c2 = chordAt(b.chords, 2);
      const root = near(c1.root, mem.last || 38);
      const fifth = near(pc(c1.root + 7), root - 5);
      const r2 = c2 !== c1 ? near(c2.root, root) : fifth;
      s.note(rig, root, i, 0, 1.4, vel + 0.04, { straight: true });
      s.note(rig, r2, i, 1.5, 0.42, vel - 0.1, { straight: true });
      s.note(rig, r2, i, 2, 1.4, vel, { straight: true });
      s.note(rig, near(b.next.root, r2), i, 3.5, 0.45, vel - 0.08, { straight: true });
      mem.last = r2;
      break;
    }
    case 'funk-fusion': {
      // Jaco Pastorius / Paul Jackson 1970s Jazz-Funk syncopated 16th electric bass with octave pops & chromatic pickups!
      const c1 = chords[0].chord;
      const root = near(c1.root, 36);
      const oct = Math.min(hi, root + 12);
      const b7 = near(pc(c1.root + 10), root + 10);
      const fifth = near(pc(c1.root + 7), root + 7);
      s.note(rig, root, i, 0, 0.42, vel + 0.08, { straight: true });
      s.note(rig, oct, i, 0.75, 0.24, vel, { straight: true });
      s.note(rig, b7, i, 1.5, 0.36, vel - 0.04, { straight: true });
      s.note(rig, root, i, 2.0, 0.42, vel + 0.04, { straight: true });
      s.note(rig, fifth, i, 2.75, 0.28, vel - 0.02, { straight: true });
      s.note(rig, b.inSec % 2 === 1 ? near(pc(b.next.root - 1), root) : b7, i, 3.5, 0.42, vel, { straight: true });
      mem.last = root;
      break;
    }
    case 'dilla-sub': {
      // Derrick Hodge / Robert Glasper / Pino Palladino deep Neo-Soul modern jazz electric bass pocket!
      const c1 = chords[0].chord;
      const c2 = chordAt(b.chords, 2);
      const root = near(c1.root, mem.last || 34);
      const fifth = near(pc(c1.root + 7), root + 5);
      const r2 = c2 !== c1 ? near(c2.root, root) : root;
      s.note(rig, root, i, 0.02, 1.65, vel + 0.08, { straight: true });
      if (b.inSec % 2 === 1) s.note(rig, fifth, i, 1.74, 0.45, vel - 0.08, { straight: true });
      s.note(rig, r2, i, 2.54, 0.95, vel + 0.02, { straight: true });
      if (r() < 0.6) s.note(rig, near(pc(b.next.root + (r() < 0.5 ? -1 : 7)), r2), i, 3.6, 0.38, vel - 0.08, { straight: true });
      mem.last = r2;
      break;
    }
  }
}

// ── piano, guitar, banjo ──────────────────────────────────────────────────────────────────────

function comp(s: Session, st: JazzStyle | null, b: Bar, hits: Map<number, number[]>): void {
  const plan = s.plan;
  const r = s.r;
  const i = b.index;
  const rig = st?.comp.rig ?? 'jzPiano';
  const feel = st?.comp.feel ?? 'ballad';
  const modern = st?.modernHarmony ?? true;
  const isKeyRig = (x?: OpusRigId) => x === 'jzPiano' || x === 'jzUpright' || x === 'jzOrgan' || x === 'jzRhodes' || x === 'jzFeltPiano';
  const pianoSolo = b.sec.kind === 'solo' && isKeyRig(b.sec.soloist);
  const vel = 0.34 + 0.18 * b.energy;
  if (b.sec.kind === 'ending') {
    if (b.inSec === 0) {
      const c = b.chords.chords[0].chord;
      s.chord(rig, [atOrAbove(c.root, 36), ...rootlessVoicing(c, 64, modern, 4), atOrAbove(c.root, 72)], i, 0, 7.5, 0.5, 0.03);
    }
    return;
  }
  if (isBreak(plan, b)) return;
  if (isStopTime(plan, b)) {
    const c = b.chords.chords[0].chord;
    s.chord(rig, [atOrAbove(c.root, 40), ...rootlessVoicing(c, 62, modern, 3)], i, 0, 0.5, 0.5);
    return;
  }
  // rhythm guitar or banjo, four to the bar (it keeps going under a piano solo too)
  const strum = () => {
    if (!st?.rhythmGuitar) return;
    const g = st.rhythmGuitar;
    for (let q = 0; q < 4; q++) {
      const c = chordAt(b.chords, q);
      const voicing = g === 'jzBanjo' ? rootlessVoicing(c, 62, false, 4) : shellVoicing(c, 40);
      s.chord(g, voicing, i, q, g === 'jzBanjo' ? 0.4 : 0.5, (q % 2 ? 0.34 : 0.28) + 0.08 * b.energy, 0.008);
    }
  };
  if (pianoSolo) {
    // left hand only under its own solo
    for (const slot of b.chords.chords) {
      s.chord(rig, shellVoicing(slot.chord, 43), i, slot.beat, 1.2, 0.34);
      if (slot.beats >= 4 && r() < 0.6) s.chord(rig, shellVoicing(slot.chord, 43), i, 2.5, 0.6, 0.28);
    }
    strum();
    return;
  }
  const under = b.sec.kind === 'solo' || b.sec.kind === 'trade';
  for (const slot of b.chords.chords) {
    const c = slot.chord;
    const v = rootlessVoicing(c, feel === 'blues-triplets' ? 70 : 62, modern, modern ? 4 : 3);
    const t0 = slot.beat;
    switch (feel) {
      case 'stride': {
        for (let q = 0; q < slot.beats; q++) {
          const beat = t0 + q;
          if (q % 2 === 0) {
            const root = atOrAbove(c.root, 33);
            s.note(rig, q === 0 ? root : atOrAbove(pc(c.root + 7), 36), i, beat, 0.5, vel + 0.04, { fit: false });
            if (q === 0) s.note(rig, root + 12, i, beat, 0.5, vel - 0.06, { fit: false });
          } else {
            s.chord(rig, rootlessVoicing(c, 58, false, 3), i, beat, 0.45, vel - 0.04);
          }
        }
        break;
      }
      case 'blues-triplets': {
        for (let q = 0; q < slot.beats; q++) {
          for (let k = 0; k < 3; k++) {
            s.chord(rig, v.slice(-3), i, t0 + q + k / 3, 0.3, (k === 0 ? vel : vel - 0.12) * (under ? 0.8 : 1));
          }
        }
        const root = atOrAbove(c.root, 33);
        s.note(rig, root, i, t0, 0.9, vel, { fit: false });
        if (slot.beats >= 4) s.note(rig, root + 7, i, t0 + 2, 0.9, vel - 0.05, { fit: false });
        break;
      }
      case 'basie': {
        const n = under ? (r() < 0.45 ? 0 : 1) : 1 + Math.floor(r() * 2);
        for (let k = 0; k < n; k++) {
          const p = t0 + [0.5, 1.5, 1, 2.5, 3][Math.floor(r() * 5)] % slot.beats;
          s.chord(rig, rootlessVoicing(c, 74, modern, 3), i, p, 0.3, vel - 0.04);
        }
        break;
      }
      case 'charleston': {
        s.chord(rig, v, i, t0, 1.0, vel);
        if (slot.beats >= 2) s.chord(rig, v, i, t0 + 1.5, 0.5, vel - 0.04);
        break;
      }
      case 'bebop': {
        const n = 1 + Math.floor(r() * 2);
        for (let k = 0; k < n; k++) {
          const p = t0 + [0, 0.5, 1.5, 2.5][Math.floor(r() * 4)] % slot.beats;
          s.chord(rig, v, i, p, 0.35, vel - 0.02);
        }
        if (slot === b.chords.chords[b.chords.chords.length - 1] && r() < 0.3) {
          s.chord(rig, rootlessVoicing(b.next, 62, modern, 4), i, 3.5, 0.45, vel - 0.06);
        }
        break;
      }
      case 'ballad': {
        s.chord(rig, [atOrAbove(c.root, 36), ...v], i, t0, slot.beats * 0.95, vel - 0.06, 0.04);
        break;
      }
      case 'straight': {
        s.note(rig, atOrAbove(c.root, 36), i, t0, slot.beats * 0.9, vel - 0.1, { straight: true, fit: false });
        s.chord(rig, v, i, t0, Math.min(1.5, slot.beats), vel - 0.06);
        if (slot.beats >= 4) s.chord(rig, v, i, t0 + 2.5, 1.2, vel - 0.12);
        break;
      }
      case 'organ-soul': {
        // Jimmy Smith / Hard Bop Hammond B3 comping: warm held chord cushion + gospel-blues rhythmic stabs!
        s.chord(rig, v, i, t0, Math.min(1.8, slot.beats * 0.85), vel * (under ? 0.82 : 0.96));
        if (slot.beats >= 4) {
          s.chord(rig, v, i, t0 + 1.5, 0.55, vel * 0.86);
          if (r() < 0.65) s.chord(rig, rootlessVoicing(b.next, 62, true, 4), i, t0 + 3.5, 0.45, vel * 0.82);
        }
        break;
      }
      case 'quartal-tyner': {
        // Bill Evans "So What" / McCoy Tyner Modal & Spiritual piano: open-5th left hand + stacked quartal right hand!
        const qv = quartalVoicing(c, 62);
        const lh = tynerFifths(c, 36);
        s.chord(rig, lh, i, t0, Math.min(1.6, slot.beats * 0.7), vel + 0.02);
        s.chord(rig, qv, i, t0, Math.min(1.2, slot.beats * 0.6), vel * (under ? 0.82 : 0.96), 0.015);
        if (slot.beats >= 4) {
          const hitAt = b.inSec % 2 === 0 ? 1.5 : 2.5;
          s.chord(rig, qv, i, t0 + hitAt, 0.85, vel * (under ? 0.78 : 0.92), 0.012);
          if (r() < 0.45) s.chord(rig, lh, i, t0 + 2.5, 1.1, vel - 0.04);
        }
        break;
      }
      case 'bossa-comp': {
        // João Gilberto / Jobim syncopated 2-bar bossa piano/guitar chord pattern!
        const pat = b.chartBar % 2 === 0 ? [0, 1.5, 3] : [0.5, 2, 3.5];
        for (const p of pat) {
          if (p >= slot.beats) continue;
          s.chord(rig, v, i, t0 + p, 0.65, vel * (p === 0 ? 0.95 : 0.82), 0.018);
        }
        break;
      }
      case 'fusion-rhodes': {
        // Herbie Hancock / Chick Corea 1970s Suitcase Rhodes: crisp 16th-funk stabs + lush barking sustain!
        const qv = quartalVoicing(c, 63);
        s.chord(rig, qv, i, t0, 0.85, vel * (under ? 0.84 : 0.98), 0.012);
        if (slot.beats >= 4) {
          s.chord(rig, v, i, t0 + 1.75, 0.45, vel * 0.86);
          s.chord(rig, qv, i, t0 + 2.5, 1.1, vel * 0.88, 0.015);
        }
        break;
      }
      case 'modern-neo': {
        // Robert Glasper / Brad Mehldau / Soulquarian modern Rhodes & Felt Piano: lush rolled m11/maj9 voicings!
        const gv = gospelJazzVoicing(c, 62);
        s.chord(rig, gv, i, t0 + 0.02, Math.min(2.2, slot.beats * 0.92), vel * (under ? 0.82 : 0.94), 0.036);
        if (slot.beats >= 4 && r() < 0.7) {
          s.chord(rig, v, i, t0 + 2.55, 1.25, vel * 0.78, 0.028);
        }
        break;
      }
    }
  }
  strum();
  void hits;
}

// ── melody: the head (heads.ts) ───────────────────────────────────────────────────────────────

function playMelody(s: Session, rig: OpusRigId, mel: MelodyNote[], barOffset: number, chorusBars: number, fromBar: number, toBar: number, opts: { octave?: number; vel?: number; keyShift?: number; chartOffset?: number } = {}): void {
  for (const n of mel) {
    const rel = n.bar - (opts.chartOffset ?? 0);
    if (rel < 0) continue;
    const abs = barOffset + rel;
    if (abs < fromBar || abs >= toBar) continue;
    const m = n.midi + (opts.octave ?? 0) + (opts.keyShift ?? 0);
    if (n.grace !== undefined) s.note(rig, n.grace + (opts.octave ?? 0) + (opts.keyShift ?? 0), abs, Math.max(0, n.beat - 0.12), 0.14, (n.vel - 0.1) * (opts.vel ?? 1), { straight: true });
    s.note(rig, m, abs, n.beat, n.len * 0.92, n.vel * (opts.vel ?? 1));
  }
  void chorusBars;
}

// ── solos ─────────────────────────────────────────────────────────────────────────────────────

/** What a soloist hears: the changes bar by bar, the key, the band's energy, their own range. */
function lineContext(plan: TunePlan, bars: Bar[], rig: OpusRigId, centre: number, blues: boolean): LineContext {
  const spec = OPUS_RIGS[rig];
  const at = (beat: number) => bars[Math.max(0, Math.min(bars.length - 1, Math.floor(beat / 4)))];
  return {
    chordAt: (beat) => { const b = at(beat); return chordAt(b.chords, beat - b.index * 4); },
    keyPc: plan.keyPc,
    blues,
    lo: Math.max(centre - 10, spec.floor + 2),
    hi: Math.min(centre + 12, spec.ceiling - 2),
    centre,
    energyAt: (beat) => at(beat).energy,
  };
}

/** Play a line: grace notes as quick bends, eighths slurred, longer notes slightly detached. */
function playLine(s: Session, rig: OpusRigId, line: LineNote[], velScale = 1): void {
  for (const n of line) {
    const bar = Math.floor(n.at / 4 + 1e-6);
    const beat = n.at - bar * 4;
    if (n.grace !== undefined) s.note(rig, n.grace, bar, Math.max(0, beat - 0.1), 0.12, (n.vel - 0.12) * velScale, { straight: true });
    s.note(rig, n.midi, bar, beat, n.len * (n.len <= 0.5 ? 0.98 : 0.9), n.vel * velScale);
  }
}

/** How busy each stop's soloists play. */
function densityFor(st: JazzStyle | null): number {
  if (!st) return 0.8;
  switch (st.id) {
    case 'bebop': return 1.2;
    case 'hard-bop': return 1.08;
    case 'kc': case 'big-band': case 'fusion': return 1;
    case 'nola': case 'cool': case 'modal': case 'spiritual': return 0.9;
    case 'bossa': case 'modern-jazz': return 0.82;
    case 'after-hours': return 0.7;
    default: return 0.8;
  }
}

// ── New Orleans counterpoint ──────────────────────────────────────────────────────────────────

function clarinetObbligato(s: Session, b: Bar, mem: { prev: number }): void {
  const r = s.r;
  const i = b.index;
  if ((b.chartBar % 4) === 3 && r() < 0.5) return; // breathe
  let t = 0;
  while (t < 4) {
    const c = chordAt(b.chords, t);
    const tones = chordPcs(c);
    const trip = r() < 0.25;
    const step = trip ? 1 / 3 : 0.5;
    const dir = mem.prev > 84 ? -1 : mem.prev < 72 ? 1 : (r() < 0.5 ? 1 : -1);
    let n = mem.prev + dir;
    for (let k = 0; k < 6 && !tones.includes(pc(n)); k++) n += dir;
    s.note('jzClarinet', n, i, t, step * 0.95, 0.4 + (t % 1 === 0 ? 0.05 : 0), trip ? { straight: true } : {});
    mem.prev = n;
    t += step;
  }
}

function tailgate(s: Session, b: Bar, mem: { prev: number }): void {
  const r = s.r;
  const i = b.index;
  for (const slot of b.chords.chords) {
    const c = slot.chord;
    const g = r() < 0.6 ? c.root : guideTones(c)[0];
    let n = nearest(g, mem.prev);
    if (n < 45) n += 12;
    if (n > 62) n -= 12;
    if (r() < 0.45) s.note('jzTrombone', n - 3, i, Math.max(0, slot.beat - 0.25), 0.3, 0.4); // the smear up into it
    s.note('jzTrombone', n, i, slot.beat, Math.min(slot.beats, 2) * 0.9, 0.5);
    if (slot.beats >= 4 && r() < 0.5) s.note('jzTrombone', nearest(pc(c.root + 7), n), i, 2.5, 1.3, 0.46);
    mem.prev = n;
  }
}

// ── big band ──────────────────────────────────────────────────────────────────────────────────

function brassPunches(s: Session, b: Bar, hits: Map<number, number[]>, vel: number): void {
  // Charleston-style hits at the end of every second bar, brass in close position
  const r = s.r;
  if (b.inSec % 2 !== 1) return;
  const pos = r() < 0.5 ? [1.5, 3] : [2.5];
  for (const p of pos) {
    const c = chordAt(b.chords, p);
    const lead = nearest(guideTones(c)[1], 77);
    s.chord('jzTrumpets', sectionVoicing(c, lead, 4, true, false), b.index, p, 0.45, vel);
    s.chord('jzTrombones', sectionVoicing(c, lead - 12, 3, true, false), b.index, p, 0.45, vel - 0.04);
  }
  hits.set(b.index, [...(hits.get(b.index) ?? []), ...pos]);
}

function harmonise(s: Session, rig: OpusRigId, mel: Array<{ bar: number; beat: number; len: number; midi: number; vel: number }>, chordOf: (bar: number, beat: number) => Chord, parts: number, vel: number, drop2 = true, bari = false, tenors = false): void {
  for (const n of mel) {
    const c = chordOf(n.bar, n.beat);
    const v = sectionVoicing(c, n.midi, parts, true, drop2);
    if (tenors && v.length >= 4) {
      // a real sax section: two altos on top, two tenors under them (and the bari below)
      s.chord(rig, v.slice(0, 2), n.bar, n.beat, n.len * 0.9, n.vel * vel);
      s.chord('jzTenor', v.slice(2), n.bar, n.beat, n.len * 0.9, n.vel * vel * 0.72); // the solo chair sits ~5 dB above the section's
    } else {
      s.chord(rig, v, n.bar, n.beat, n.len * 0.9, n.vel * vel);
    }
    if (bari) s.note('jzBari', nearest(c.root, v[v.length - 1] - 7), n.bar, n.beat, n.len * 0.9, n.vel * vel);
  }
}

// ── the tune ──────────────────────────────────────────────────────────────────────────────────

export interface TuneMarker {
  at: number;
  end: number;
  kind: SectionKind;
  label: string;
  soloist?: OpusRigId;
}

export interface ComposedTune {
  events: OpusNoteEvent[];
  markers: TuneMarker[];
  /** Chord names by bar, for the screen. */
  chordNames: string[];
}

export function composeTune(plan: TunePlan): ComposedTune {
  const st = plan.style === 'intermission' ? null : JAZZ_STYLES[plan.style];
  const s = new Session(plan, plan.swing);
  const bars = buildTimeline(plan);
  const hits = new Map<number, number[]>();
  const leadRig: OpusRigId = st?.lead ?? 'jzPiano';
  const leadCentre = st?.sections ? 74 : st?.pit ? 76 : leadRig === 'jzTenor' ? 63 : leadRig === 'jzBari' ? 52 : leadRig === 'jzPiano' ? 74 : 70;
  const head = writeHead(plan, st, leadCentre);
  const shout = st?.sections ? shoutRiff(plan, st, 80) : [];
  const counterRiff = st?.sections ? shoutRiff({ ...plan, seed: (plan.seed ^ 0x5a5) >>> 0 }, st, 68) : [];
  const L = plan.chorus.length;
  const bassMem = { last: 0 };
  const clMem = { prev: 78 };
  const tbMem = { prev: 52 };

  // horn parts by section (whole sections at once, so heads repeat exactly)
  for (const sec of plan.sections) {
    const from = sec.startBar;
    const to = sec.startBar + sec.bars;
    const isHead = sec.kind === 'head' || sec.kind === 'headOut' || sec.kind === 'ensemble' || sec.kind === 'rideOut' || sec.kind === 'shout';
    const loud = sec.kind === 'rideOut' || sec.kind === 'shout' ? 1.18 : 1;
    if (sec.kind === 'verse' && st?.pit) {
      // the verse: strings alone, softly, a fresh line over the verse chords
      const vplan = { ...plan, chorus: plan.verse, form: 'ballad' as const, seed: plan.seed ^ 0x5eed };
      const mel = writeHead(vplan, st, 74).filter((n) => n.bar < plan.verse.length);
      playMelody(s, st.pit.strings, mel, from, plan.verse.length, from, to, { vel: 0.8 });
      continue;
    }
    if (isHead) {
      const passes = Math.ceil((sec.bars + sec.chartOffset) / L);
      for (let p = 0; p < passes; p++) {
        const off = from + p * L - (p === 0 ? 0 : sec.chartOffset);
        const opts = { vel: loud, keyShift: sec.keyShift, chartOffset: p === 0 ? sec.chartOffset : 0 };
        if (st?.sections && sec.kind !== 'shout') {
          // saxes play the tune in four parts with the baritone underneath; brass punches
          const shifted = head.map((n) => ({ ...n, bar: off + n.bar - opts.chartOffset })).filter((n) => n.bar >= from && n.bar < to);
          harmonise(s, 'jzSaxes', shifted, (bar, beat) => chordAt(bars[bar].chords, beat), 4, 0.95, true, true, true);
        } else if (st?.sections && sec.kind === 'shout') {
          // shout: trumpets on top of a riffed tune an octave up, trombones under, saxes answer
          const riff = shout.map((n) => ({ ...n, bar: off + n.bar, vel: Math.min(0.92, n.vel + 0.2) })).filter((n) => n.bar >= from && n.bar < to);
          harmonise(s, 'jzTrumpets', riff, (bar, beat) => chordAt(bars[bar].chords, beat), 4, 1, false);
          harmonise(s, 'jzTrombones', riff.map((n) => ({ ...n, midi: n.midi - 12 })), (bar, beat) => chordAt(bars[bar].chords, beat), 3, 0.92, true);
          for (const n of riff) hits.set(n.bar, [...(hits.get(n.bar) ?? []), n.beat].filter((x) => x % 1 !== 0 || x === 0));
          // the saxes answer the brass with their own riff underneath
          const answer = counterRiff.map((n) => ({ ...n, bar: off + n.bar, vel: Math.min(0.9, n.vel + 0.1) })).filter((n) => n.bar >= from && n.bar < to);
          harmonise(s, 'jzSaxes', answer, (bar, beat) => chordAt(bars[bar].chords, beat), 4, 0.85, true, true, true);
        } else if (st?.pit) {
          playMelody(s, st.pit.strings, head, off, L, from, to, opts);
          playMelody(s, st.pit.second ?? st.pit.strings, head, off, L, from, to, { ...opts, octave: -12, vel: 0.8 });
          playMelody(s, st.pit.winds, head, off, L, from, to, { ...opts, octave: 0, vel: 0.62 });
        } else {
          playMelody(s, leadRig, head, off, L, from, to, opts);
          if (st?.counter?.high === 'jzTrumpet' && (plan.style === 'bebop' || plan.style === 'hard-bop')) {
            playMelody(s, 'jzTrumpet', head, off, L, from, to, { ...opts, vel: 0.9 });
          }
          if (st?.counter?.high === 'jzHarmon' && (plan.style === 'modal' || plan.style === 'modern-jazz')) {
            playMelody(s, 'jzHarmon', head, off, L, from, to, { ...opts, vel: 0.82 });
          }
          if (st?.counter?.low === 'jzTenor' && (plan.style === 'fusion' || plan.style === 'spiritual')) {
            playMelody(s, 'jzTenor', head, off, L, from, to, { ...opts, octave: -12, vel: 0.84 });
          }
        }
      }
    }
    if (sec.kind === 'soli' && st?.sections) {
      // a written sax soli: a bebop-flavoured swing line, harmonised for the section
      const ctx = lineContext(plan, bars, 'jzAlto', 74, isBluesForm(plan));
      const line = improvise(ctx, from * 4, to * 4, 'swing', rng(hashSeed(plan.seed, 'soli')), { prev: 74, lastPhrase: [] }, 1.15);
      const mel = line.map((n) => { const bar = Math.floor(n.at / 4 + 1e-6); return { bar, beat: n.at - bar * 4, len: n.len, midi: n.midi, vel: n.vel }; });
      harmonise(s, 'jzSaxes', mel, (bar, beat) => chordAt(bars[bar].chords, beat), 4, 1.0, true, true, true);
    }
    if (sec.kind === 'solo' || sec.kind === 'trade') {
      // the solo: one long improvised line across the section, in the player's dialect
      const who = sec.soloist ?? leadRig;
      const blues = isBluesForm(plan) || !!st?.blues;
      const ctx = lineContext(plan, bars, who, centreFor(who), blues);
      const dialect: Dialect = dialectFor(plan.style, who, plan.form === 'ballad' || plan.bpm < 84);
      const mem: LineMemory = { prev: centreFor(who), lastPhrase: [] };
      let line = improvise(ctx, from * 4, to * 4, dialect, rng(hashSeed(plan.seed, 'solo', sec.startBar)), mem, densityFor(st));
      if (sec.kind === 'trade') line = line.filter((n) => Math.floor((Math.floor(n.at / 4) - from) / 4) % 2 === 0 && (n.at + n.len) <= (Math.floor((Math.floor(n.at / 4) - from) / 4) * 4 + from + 4) * 4);
      playLine(s, who, line);
    }
    if (sec.texture?.line) {
      // an intro or a cadenza with nobody's part written: the featured player makes one up
      const who = sec.texture.lead;
      const ctx = lineContext(plan, bars, who, centreFor(who), isBluesForm(plan) || !!st?.blues);
      const slow = plan.form === 'ballad' || plan.bpm < 84;
      const dialect: Dialect = dialectFor(plan.style, who, slow || sec.kind === 'cadenza');
      const line = improvise(ctx, from * 4, to * 4, dialect, rng(hashSeed(plan.seed, 'feature', sec.startBar)), { prev: centreFor(who), lastPhrase: [] }, sec.kind === 'cadenza' ? 1.3 : densityFor(st) * 0.8);
      playLine(s, who, line, sec.kind === 'cadenza' ? 0.95 : 0.85);
    }
    if (st?.counter?.high === 'jzClarinet' && plan.style === 'classic-blues' && (sec.kind === 'head' || sec.kind === 'headOut')) {
      // the clarinet answers the cornet's riff in the last two bars of every line
      const ctx = lineContext(plan, bars, 'jzClarinet', 76, true);
      const mem: LineMemory = { prev: 76, lastPhrase: [] };
      for (let line = from; line < to; line += 4) {
        playLine(s, 'jzClarinet', improvise(ctx, (line + 2) * 4 + 0.5, Math.min(to, line + 4) * 4, 'blues', rng(hashSeed(plan.seed, 'fill', line)), mem, 0.9), 0.85);
      }
    }
  }

  // Backgrounds: from a soloist's second chorus the band riffs behind them (saxes in harmony
  // with brass answers in a big band; the other horns in unison in Kansas City).
  const bgRiff = st && (st.sections || plan.style === 'kc') ? shoutRiff({ ...plan, seed: (plan.seed ^ 0xb6) >>> 0 }, st, 68) : [];
  for (const sec of plan.sections) {
    if (sec.kind !== 'solo' || !bgRiff.length) continue;
    // the band lays out behind a piano, guitar or vibes solo (horn riffs would bury it)
    if (sec.soloist && COMP_RIGS.has(sec.soloist)) continue;
    const startChorus = sec.bars > L ? 1 : 0;
    const from = sec.startBar + startChorus * L + (startChorus ? 0 : Math.floor(L / 2));
    const to = sec.startBar + sec.bars;
    for (let off = sec.startBar; off < to; off += L) {
      const notes = bgRiff.map((n) => ({ ...n, bar: off + n.bar, vel: n.vel * 0.55 })).filter((n) => n.bar >= from && n.bar < to);
      if (st?.sections) {
        harmonise(s, 'jzSaxes', notes, (bar, beat) => chordAt(bars[bar].chords, beat), 4, 0.9, true, false);
        for (const n of notes) if (n.len >= 1 && n.beat % 1 !== 0) {
          const c = chordAt(bars[n.bar].chords, n.beat);
          s.chord('jzTrombones', sectionVoicing(c, nearest(guideTones(c)[1], 62), 3, true, false), n.bar, n.beat, 0.45, 0.34);
        }
      } else {
        const others = (st?.soloists ?? []).filter((x) => x !== sec.soloist && feelClass(x) === 'horn').slice(0, 2);
        others.forEach((rig, k) => playMelody(s, rig, notes.map((n) => ({ ...n, midi: n.midi - 12 * k })), 0, L, from, to, { vel: 0.85 }));
      }
    }
  }

  // Tags: the turnaround three times before the last chord; the head's last phrase rides it
  for (const sec of plan.sections) {
    if (sec.kind !== 'tag') continue;
    const tail = head.filter((n) => n.bar >= L - 2);
    for (let off = sec.startBar; off < sec.startBar + sec.bars; off += 2) {
      const notes = tail.map((n) => {
        const bar = off + n.bar - (L - 2);
        const c = chordAt(bars[Math.min(bars.length - 1, bar)].chords, n.beat);
        const strong = n.beat % 1 === 0;
        const midi = strong && !chordPcs(c).includes(pc(n.midi)) ? nearest(guideTones(c)[0], n.midi) : n.midi;
        return { ...n, bar, midi, len: Math.min(n.len, 2) };
      }).filter((n) => n.bar < sec.startBar + sec.bars);
      if (st?.sections) harmonise(s, 'jzSaxes', notes, (bar, beat) => chordAt(bars[bar].chords, beat), 4, 1, true, true, true);
      else if (st?.pit) playMelody(s, st.pit.strings, notes, 0, L, sec.startBar, sec.startBar + sec.bars);
      else playMelody(s, leadRig, notes, 0, L, sec.startBar, sec.startBar + sec.bars);
    }
  }

  // New Orleans breaks: the lead horn alone for two bars
  for (let k = 0; k < bars.length; k++) {
    const b = bars[k];
    if (!isBreak(plan, b) || b.sec.kind !== 'ensemble' || b.chartBar % 16 !== 14) continue;
    const ctx = lineContext(plan, bars, leadRig, centreFor(leadRig), false);
    playLine(s, leadRig, improvise(ctx, b.index * 4, (b.index + 2) * 4, 'trad', rng(hashSeed(plan.seed, 'break', k)), { prev: centreFor(leadRig), lastPhrase: [] }, 1.4));
  }

  for (const b of bars) {
    drums(s, st, b, bars, hits);
    bass(s, st, b, bassMem);
    comp(s, st, b, hits);
    const k = b.sec.kind;
    // New Orleans counterpoint in every ensemble chorus
    if (st?.counter && plan.style === 'nola' && (k === 'head' || k === 'ensemble' || k === 'rideOut' || k === 'headOut') && !isBreak(plan, b)) {
      if (st.counter.high) clarinetObbligato(s, b, clMem);
      if (st.counter.low) tailgate(s, b, tbMem);
    }
    if (st?.counter?.low === 'jzBari' && (k === 'head' || k === 'headOut')) {
      for (const slot of b.chords.chords) s.note('jzBari', nearest(guideTones(slot.chord)[1], 50), b.index, slot.beat, slot.beats * 0.95, 0.38);
    }
    // big band: brass punches behind the head, saxes pad behind solos
    if (st?.sections && (k === 'head' || k === 'headOut' || k === 'tag')) brassPunches(s, b, hits, 0.56 + 0.2 * b.energy);
    if (st?.sections && k === 'solo' && b.chorusNo === 0 && (b.chartBar % 8) >= 4 && !(b.sec.soloist && COMP_RIGS.has(b.sec.soloist))) {
      const c = b.chords.chords[0].chord;
      s.chord('jzSaxes', rootlessVoicing(c, 64, true, 4), b.index, 0, 3.8, 0.3);
    }
    // Broadway: horns pad, brass hits close each phrase
    if (st?.pit && (k === 'head' || k === 'headOut' || k === 'solo' || k === 'tag')) {
      for (const slot of b.chords.chords) s.chord(st.pit.horns, guideTones(slot.chord).map((p) => nearest(p, 58)), b.index, slot.beat, slot.beats * 0.95, 0.32);
      // violas and cellos hold the harmony under the violins' tune (in solos, the whole section, softly)
      if (k === 'solo') for (const slot of b.chords.chords) s.strings(slot.chord, b.index, slot.beat, slot.beats * 0.97, 0.2, 76, !!st.modernHarmony);
      else for (const slot of b.chords.chords) s.strings(slot.chord, b.index, slot.beat, slot.beats * 0.97, 0.3, 62, !!st.modernHarmony, [0, 1]); // under the 2nd violins' octave
      if ((b.chartBar % 8) === 7) {
        const c = chordAt(b.chords, 2.5);
        s.chord('jzTrumpets', sectionVoicing(c, nearest(guideTones(c)[1], 76), 4, true, false), b.index, 2.5, 0.5, 0.6);
        hits.set(b.index, [2.5]);
      }
    }
    // after hours & spiritual climax: a warm string cushion underneath
    if ((plan.style === 'after-hours' && k !== 'intro') || (plan.style === 'spiritual' && (k === 'headOut' || (k === 'solo' && b.energy > 0.72)))) {
      for (const slot of b.chords.chords) s.strings(slot.chord, b.index, slot.beat, slot.beats * 0.98, plan.style === 'spiritual' ? 0.18 : 0.22, 74, true);
    }
    // trades: the drummer's four bars answer the soloist's
    if (k === 'trade' && Math.floor(b.inSec / 4) % 2 === 1) {
      for (let q = 0; q < 8; q++) if (s.r() < 0.7) s.note(s.r() < 0.7 ? 'jzSnare' : 'jzKick', s.r() < 0.5 ? 62 : 36, b.index, q * 0.5, 0.4, 0.3 + 0.35 * s.r());
      if (b.inSec % 4 === 0) s.note('jzCrash', 66, b.index, 0, 2, 0.5);
    }
    if (k === 'solo' && plan.style === 'nola' && (b.sec.soloist ?? leadRig) !== 'jzTrombone') tailgate(s, b, tbMem);
    // the ending: everyone on the last chord
    if (k === 'ending' && b.inSec === 0) {
      const c = b.chords.chords[0].chord;
      const top = nearest(pc(c.root + (st?.modernHarmony ? 9 : 4)), 76);
      if (st?.sections) {
        s.chord('jzTrumpets', sectionVoicing(c, top + 5, 4, true, false), b.index, 0, 7, 0.82);
        s.chord('jzTrombones', sectionVoicing(c, top - 7, 3, true, true), b.index, 0, 7, 0.78);
        s.chord('jzSaxes', sectionVoicing(c, top - 3, 4, true, true), b.index, 0, 7, 0.74);
      } else if (st?.pit) {
        s.strings(c, b.index, 0, 7.5, 0.72, top, true);
        s.chord(st.pit.horns, guideTones(c).map((p) => nearest(p, 58)), b.index, 0, 7.5, 0.6);
      } else if (st) {
        s.note(leadRig, nearest(pc(c.root + (r3(c))), leadCentre), b.index, 0, 7, 0.66);
        if (st.counter?.high) s.note(st.counter.high, nearest(pc(c.root + 7), leadCentre + 7), b.index, 0, 7, 0.5);
        if (st.counter?.low) s.note(st.counter.low, nearest(c.root, 50), b.index, 0, 7, 0.52);
      }
    }
  }

  // solo piano / organ / Rhodes without a bassist: the left hand takes the roots (stride already has them)
  for (const b of bars) {
    const tex = textureAt(b);
    const soloKey = tex && (tex.lead === 'jzPiano' || tex.lead === 'jzUpright' || tex.lead === 'jzOrgan' || tex.lead === 'jzRhodes' || tex.lead === 'jzFeltPiano');
    if (!tex || tex.keep.includes('bass') || !soloKey || st?.comp.feel === 'stride') continue;
    if (b.sec.kind === 'cadenza') continue;
    b.chords.chords.forEach((slot, k) => {
      s.note(tex.lead, atOrAbove(slot.chord.root, 36), b.index, slot.beat, Math.min(slot.beats, 2) * 0.95, 0.46 + (k === 0 ? 0.04 : 0));
      if (slot.beats === 4) s.note(tex.lead, atOrAbove(pc(slot.chord.root + 7), 40), b.index, slot.beat + 2, 1.9, 0.4);
    });
  }

  // the arranger's textures: in a thinned stretch, everyone not named lays out
  const barSec = BEATS_PER_BAR * s.beatSec;
  const kept = s.events.filter((e) => {
    const b = bars[Math.max(0, Math.min(bars.length - 1, Math.floor((e.at + 0.04) / barSec)))];
    const tex = textureAt(b);
    return !tex || tex.keep.some((m) => memberPlays(m, e.rig, tex.lead, st));
  });

  // keep everything inside the tune
  const end = plan.totalBars * BEATS_PER_BAR * s.beatSec + ENDING_RING_SEC;
  const events = kept.filter((e) => e.at < end - 0.2).map((e) => ({ ...e, holdSec: Math.min(e.holdSec, end - e.at) }));
  events.sort((a, b) => a.at - b.at || a.note - b.note);

  const markers: TuneMarker[] = plan.sections.map((sec) => ({
    at: sec.startBar * BEATS_PER_BAR * s.beatSec,
    end: (sec.startBar + sec.bars) * BEATS_PER_BAR * s.beatSec,
    kind: sec.kind,
    label: sec.label,
    soloist: sec.soloist,
  }));
  const chordNames = bars.map((b) => b.chords.chords.map((x) => chordName(x.chord)).join(' '));
  return { events, markers, chordNames };
}

/** The texture over a bar, if the arranger thinned the band there. */
function textureAt(b: Bar): SectionTexture | undefined {
  const tex = b.sec.texture;
  if (!tex) return undefined;
  const n = tex.bars ?? b.sec.bars;
  const inside = tex.atEnd ? b.inSec >= b.sec.bars - n : b.inSec < n;
  return inside ? tex : undefined;
}

const COMP_RIGS = new Set<OpusRigId>(['jzPiano', 'jzUpright', 'jzOrgan', 'jzRhodes', 'jzFeltPiano', 'jzGuitar', 'jzBanjo', 'jzVibes', 'jzElecGuitar', 'stringOrchestra', 'violin1']);

function memberPlays(m: TextureMember, rig: OpusRigId, lead: OpusRigId, st: JazzStyle | null): boolean {
  switch (m) {
    case 'lead': return rig === lead;
    case 'bass': return rig === (st?.bass.rig ?? 'jzBass') || rig === 'jzBass' || rig === 'jzElecBass' || rig === 'jzTuba';
    case 'drums': return ROLE[rig] === 'percussion';
    case 'piano': return rig === 'jzPiano' || rig === 'jzUpright' || rig === 'jzOrgan' || rig === 'jzRhodes' || rig === 'jzFeltPiano';
    case 'comp': return COMP_RIGS.has(rig);
  }
}

function r3(c: Chord): number {
  return chordPcs(c).includes(pc(c.root + 3)) ? 3 : 4;
}

function centreFor(rig: OpusRigId): number {
  switch (rig) {
    case 'jzTenor': return 62;
    case 'jzBari': return 50;
    case 'jzTrombone': return 56;
    case 'jzClarinet': return 76;
    case 'jzSoprano': return 74;
    case 'jzVibes': return 72;
    case 'jzElecGuitar': return 64;
    case 'jzPiano': case 'jzUpright': case 'jzOrgan': case 'jzRhodes': case 'jzFeltPiano': return 74;
    case 'jzAlto': case 'jzVelvet': return 68;
    default: return 70;
  }
}

// ── the score for the Opus engine ─────────────────────────────────────────────────────────────

export function tuneToOpusScore(
  plan: TunePlan,
  composed: ComposedTune = composeTune(plan),
  performanceSalt = 0,
): OpusScore {
  const st = plan.style === 'intermission' ? null : JAZZ_STYLES[plan.style];
  const rigs = [...new Set(composed.events.map((e) => e.rig))];
  const performance = buildVirtualBandPerformance({
    tuneSeed: plan.seed,
    durationSec: plan.durationSec,
    rigs,
    markers: composed.markers.map((m) => ({ at: m.at, label: m.label, leadRig: m.soloist, kind: m.kind })),
    styleId: plan.style,
    isClassical: false,
    performanceSalt,
  });
  const sections: OpusSectionMarker[] = composed.markers.map((m) => ({
    at: m.at, end: m.end, label: m.label,
    insight: m.soloist ? `${RIG_LABEL[m.soloist] ?? 'solo'} solo` : m.kind,
    dynamic: m.kind === 'shout' || m.kind === 'rideOut' ? 'ff' : m.kind === 'verse' ? 'p' : m.kind === 'solo' ? 'mf' : 'f',
    energy: ENERGY[m.kind],
  }));
  const keyName = `${['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'][plan.keyPc]}${plan.form === 'minorBlues' ? ' minor' : ''}`;
  const movement: OpusMovement = {
    index: 0,
    title: plan.title,
    form: plan.form,
    tempoMarking: `♩ = ${Math.round(plan.bpm)}`,
    bpm: plan.bpm,
    timeSignature: [4, 4],
    keyName,
    keyPc: plan.keyPc,
    mode: plan.form === 'minorBlues' ? 'minor' : 'major',
    at: 0,
    end: plan.durationSec,
    rigs,
    sections,
    paintingStyle: 'nocturne-tonalist',
  };
  return {
    id: plan.id,
    seed: plan.seed,
    provenance: 'shared-generative',
    title: plan.title,
    subtitle: st ? `${st.stop} · ${plan.year}` : 'Intermission',
    composer: plan.band,
    year: plan.year ? String(plan.year) : undefined,
    era: 'Romantic',
    forces: rigs.map((r) => RIG_LABEL[r] ?? r).filter((v, k, a) => a.indexOf(v) === k).join(', '),
    venue: plan.venue,
    durationSec: plan.durationSec,
    keyName,
    keyPc: plan.keyPc,
    mode: movement.mode,
    programmeNote: st?.blurb ?? 'The intermission pianist plays until the top of the hour.',
    rightsLabel: 'Composed live by Plajah · original music',
    movements: [movement],
    events: composed.events,
    groove: true,
    hornFeel: plan.style === 'intermission' ? undefined : JAZZ_HORN_FEEL[plan.style],
    performance,
  };
}
