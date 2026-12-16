// Pulse 8.3 — How the chords are played (songIdentity.ts `comp`).
//
// The harmony seat played one comping rhythm per genre, so every song of a genre had the same chord
// part. This pass keeps the composer's voicings (they are voice-led) and the chords under them, and
// re-plays each bar in the song's own articulation: piano-house pulses, organ off-beats, pushes that
// anticipate the next chord, a Charleston, broken chords, 16th arps, a strum, gospel pumps, trance
// gates. Drop 2 can switch to a second articulation, and the back half of a long drop lifts (the top
// voice doubles an octave up) — the 16/32-bar arc. When the keys chair comps, it takes a part that
// answers the harmony seat's instead of doubling it.

import { type PulseNoteEvent, type PulseSectionKind } from '../algorithms';
import { bandStepBeat } from './bandGroove';
import type { CompStyle, SongIdentity } from './songIdentity';

export interface CompSection {
  section: PulseSectionKind;
  startBar: number;
  bars: number;
  isUnique: boolean;
}

interface Hit {
  /** 16th step in the bar, or an exact beat. */
  s: number;
  exact?: number;
  len: number;
  acc: number;
  /** Which voices: 'all', 'up' (top 3), 'low' (bottom 2), or an index list (arps; +100 = octave up). */
  v: 'all' | 'up' | 'low' | number[];
  /** Strum direction: stagger the strings. */
  strum?: 'down' | 'up';
  /** Plays the NEXT bar's chord (an anticipation). */
  next?: boolean;
}

function pattern(style: CompStyle, barInPair: number, nVoices: number): Hit[] {
  const n = Math.max(1, nVoices);
  switch (style) {
    case 'block-pulse':
      return [0, 4, 8, 12].map((s, i) => ({ s, len: 0.46, acc: i % 2 === 0 ? 1 : 0.8, v: 'all' as const }));
    case 'offbeat-stab':
      return [2, 6, 10, 14].map((s, i) => ({ s, len: 0.28, acc: i === 1 || i === 3 ? 1 : 0.86, v: 'all' as const }));
    case 'pushed':
      return barInPair === 0
        ? [{ s: 0, len: 1.4, acc: 1, v: 'all' }, { s: 6, len: 0.4, acc: 0.78, v: 'up' }, { s: 10, len: 0.32, acc: 0.82, v: 'up' }]
        : [{ s: 0, len: 0.8, acc: 0.92, v: 'all' }, { s: 3, len: 0.3, acc: 0.7, v: 'up' }, { s: 8, len: 0.4, acc: 0.86, v: 'all' }, { s: 14, len: 1.1, acc: 1, v: 'all', next: true }];
    case 'charleston':
      return barInPair === 0
        ? [{ s: 0, len: 0.9, acc: 1, v: 'all' }, { s: 6, len: 0.42, acc: 0.86, v: 'all' }]
        : [{ s: 0, len: 0.42, acc: 0.9, v: 'up' }, { s: 6, len: 0.42, acc: 0.82, v: 'all' }, { s: 14, len: 0.9, acc: 0.96, v: 'all', next: true }];
    case 'broken': {
      const order = [0, Math.min(2, n - 1), Math.min(1, n - 1), Math.min(3, n - 1), Math.min(2, n - 1), Math.min(1, n - 1), n - 1, Math.min(1, n - 1)];
      return order.map((idx, i) => ({ s: i * 2, len: 0.55, acc: i % 2 === 0 ? 0.95 : 0.72, v: [idx] }));
    }
    case 'arp-up16': {
      const seq: number[] = [];
      for (let o = 0; o < 2; o++) for (let i = 0; i < n; i++) seq.push(i + o * 100);
      return Array.from({ length: 16 }, (_, i) => ({ s: i, len: 0.22, acc: i % 4 === 0 ? 1 : 0.7, v: [seq[(i + barInPair * 16) % seq.length]] }));
    }
    case 'arp-pattern': {
      const seq = [0, Math.min(1, n - 1), 100, Math.min(2, n - 1) + 100, Math.min(2, n - 1), Math.min(1, n - 1), 100 + Math.min(1, n - 1), n - 1];
      return seq.map((idx, i) => ({ s: i * 2, len: 0.42, acc: i % 4 === 0 ? 1 : 0.76, v: [idx] }));
    }
    case 'strum':
      return [
        { s: 0, len: 0.9, acc: 1, v: 'all', strum: 'down' },
        { s: 4, len: 0.5, acc: 0.82, v: 'all', strum: 'down' },
        { s: 6, len: 0.4, acc: 0.6, v: 'up', strum: 'up' },
        { s: 10, len: 0.4, acc: 0.64, v: 'up', strum: 'up' },
        { s: 12, len: 0.5, acc: 0.86, v: 'all', strum: 'down' },
        { s: 14, len: 0.4, acc: 0.62, v: 'up', strum: 'up' },
      ];
    case 'gospel-pump':
      return [
        { s: 0, len: 0.45, acc: 1, v: 'low' }, { s: 2, len: 0.3, acc: 0.72, v: 'up' }, { s: 4, len: 0.3, acc: 0.86, v: 'up' }, { s: 6, len: 0.3, acc: 0.72, v: 'up' },
        { s: 8, len: 0.45, acc: 0.95, v: 'low' }, { s: 10, len: 0.3, acc: 0.72, v: 'up' }, { s: 12, len: 0.3, acc: 0.86, v: 'up' }, { s: 14, len: 0.3, acc: 0.78, v: 'up' },
      ];
    case 'sustain-swell':
      return [{ s: 0, len: 3.86, acc: 0.86, v: 'all' }];
    case 'gate-16': {
      const shape = barInPair === 0 ? '9.6.9.69.6.9.6.9' : '9.69.6.9.69.6.96';
      const out: Hit[] = [];
      for (let i = 0; i < 16; i++) if (shape[i] !== '.') out.push({ s: i, len: 0.17, acc: Number(shape[i]) / 9, v: 'all' });
      return out;
    }
    case 'gate-trance':
      return [0, 3, 6, 8, 11, 14].map((s, i) => ({ s, len: 0.3, acc: i === 0 || i === 3 ? 1 : 0.8, v: 'all' as const }));
    case 'two-four-stab':
      return [{ s: 4, len: 0.26, acc: 1, v: 'all' }, { s: 12, len: 0.26, acc: 1, v: 'all' }, ...(barInPair === 1 ? [{ s: 15, len: 0.2, acc: 0.6, v: 'up' as const }] : [])];
    case 'montuno': {
      const top = n - 1, mid = Math.max(0, n - 2);
      const steps: Array<[number, number[]]> = [[0, [top, top - 100]], [3, [mid]], [4, [top]], [6, [mid]], [8, [top, top - 100]], [11, [mid]], [12, [top]], [14, [mid]]];
      return steps.map(([s, v], i) => ({ s, len: 0.24, acc: i % 2 === 0 ? 0.95 : 0.74, v }));
    }
    case 'funk-chuck':
      // Nile Rodgers 16th-note "chucking": percussive muted wrist scratches alternating with
      // crisp upper-triad 7th/9th disco-funk stabs locking around beat 1 and the upbeats!
      return barInPair === 0
        ? [
            { s: 0, len: 0.22, acc: 0.96, v: 'up', strum: 'down' },
            { s: 2, len: 0.14, acc: 0.45, v: 'up', strum: 'up' },
            { s: 3, len: 0.14, acc: 0.52, v: 'up', strum: 'down' },
            { s: 6, len: 0.26, acc: 0.92, v: 'up', strum: 'up' },
            { s: 9, len: 0.14, acc: 0.48, v: 'up', strum: 'down' },
            { s: 10, len: 0.24, acc: 0.88, v: 'up', strum: 'up' },
            { s: 14, len: 0.28, acc: 0.94, v: 'up', strum: 'down' },
          ]
        : [
            { s: 2, len: 0.24, acc: 0.88, v: 'up', strum: 'up' },
            { s: 4, len: 0.14, acc: 0.50, v: 'up', strum: 'down' },
            { s: 6, len: 0.28, acc: 0.96, v: 'up', strum: 'up' },
            { s: 10, len: 0.14, acc: 0.46, v: 'up', strum: 'down' },
            { s: 12, len: 0.22, acc: 0.84, v: 'up', strum: 'down' },
            { s: 14, len: 0.34, acc: 0.96, v: 'up', strum: 'up', next: true },
          ];
    case 'neo-soul-hammer':
      // D'Angelo / H.E.R. / SZA Neo-Soul guitar & Rhodes hammer-on: lush rolled shell followed by
      // an expressive upper-voice extension accent on step 2 & step 10!
      return [
        { s: 0, len: 1.45, acc: 0.92, v: 'all', strum: 'down' },
        { s: 2, len: 0.72, acc: 0.76, v: [n - 1] },
        { s: 6, len: 0.85, acc: 0.84, v: 'up', strum: 'up' },
        { s: 10, len: 0.95, acc: 0.86, v: 'all', strum: 'down' },
        { s: 12, len: 0.55, acc: 0.72, v: [n - 1] },
        ...(barInPair === 1 ? [{ s: 14, len: 0.9, acc: 0.88, v: 'up' as const, strum: 'down' as const, next: true }] : []),
      ];
    case 'disco-octave': {
      // Giorgio Moroder / Chic / Nu-Disco syncopated low-high octave chord bounce!
      const top = n - 1;
      return [
        { s: 0, len: 0.36, acc: 0.96, v: 'low' },
        { s: 2, len: 0.32, acc: 0.86, v: 'up' },
        { s: 4, len: 0.36, acc: 0.92, v: 'low' },
        { s: 6, len: 0.34, acc: 0.90, v: [top, top + 100] },
        { s: 8, len: 0.36, acc: 0.96, v: 'low' },
        { s: 10, len: 0.32, acc: 0.86, v: 'up' },
        { s: 12, len: 0.36, acc: 0.92, v: 'low' },
        { s: 14, len: 0.36, acc: 0.94, v: 'up', next: barInPair === 1 },
      ];
    }
    case 'stutter-gate': {
      // Fred again.. / Stutter House emotional micro-chopped 16th vocal-chord stutter pattern!
      const shape = barInPair === 0 ? '96.896.8.796.87.' : '968.96.89.68968.';
      const out: Hit[] = [];
      for (let i = 0; i < 16; i++) {
        if (shape[i] !== '.') out.push({ s: i, len: 0.16, acc: Number(shape[i]) / 9, v: i % 4 === 0 ? 'all' : 'up' });
      }
      return out;
    }
    case 'braam-hit':
      // Colossal low-mid cinema horn braam blast on bar 1 + syncopated underground brass stabs on bar 2!
      return barInPair === 0
        ? [{ s: 0, len: 1.9, acc: 1, v: 'low' }, { s: 0, len: 1.9, acc: 0.94, v: 'all' }]
        : [{ s: 6, len: 0.34, acc: 0.92, v: 'all' }, { s: 11, len: 0.42, acc: 0.96, v: 'low' }, { s: 11, len: 0.42, acc: 0.92, v: 'all' }];
    default:
      return [];
  }
}

/** The keys' answer to the harmony seat's part, so the two never double. */
function keysAnswer(c: CompStyle): CompStyle {
  if (c === 'broken' || c === 'arp-pattern' || c === 'arp-up16' || c === 'stutter-gate') return 'sustain-swell';
  if (c === 'sustain-swell' || c === 'gate-16' || c === 'gate-trance' || c === 'braam-hit') return 'broken';
  if (c === 'funk-chuck' || c === 'disco-octave') return 'two-four-stab';
  return 'charleston';
}

export interface CompInput {
  identity: SongIdentity;
  sections: CompSection[];
  notes: PulseNoteEvent[];
  swing: number;
  /** Unified band 8th-note groove bounce / triplet swing (0..1). */
  swing8?: number;
  /** Default hand-roll spread per chord voice (beats) so chord hits breathe like real hands. */
  rollBeats?: number;
  /** Bass music, trap: the keys never comp under the drop. */
  keysInDrops: boolean;
}

export function applyCompStyles(inp: CompInput): { changedBars: number } {
  const { identity: id, sections, swing } = inp;
  if (id.comp === 'keep' && id.compDrop2 === 'keep' && !id.keys?.comps) return { changedBars: 0 };
  const notes = inp.notes;

  // Voicings per bar from what the composer wrote.
  const byBar = new Map<number, PulseNoteEvent[]>();
  for (const n of notes) {
    if (n.seat !== 'harmony') continue;
    const b = Math.floor(n.beat / 4 + 1e-6);
    let a = byBar.get(b);
    if (!a) byBar.set(b, (a = []));
    a.push(n);
  }
  const voicingOf = (bar: number): { v: number[]; vel: number } | null => {
    const ns = byBar.get(bar);
    if (!ns?.length) return null;
    const v = [...new Set(ns.map((n) => n.midi))].sort((a, b) => a - b);
    // A melodic counter-line (one note at a time) is not a chord part: leave it.
    if (v.length < 3) return null;
    return { v: v.slice(-5), vel: Math.max(...ns.map((n) => n.vel)) };
  };

  const drop = new Set<PulseNoteEvent>();
  const add: PulseNoteEvent[] = [];
  let changedBars = 0;
  let dropNo = 0;

  for (const sec of sections) {
    if (sec.section === 'drop') dropNo++;
    const target = sec.section === 'drop' || sec.section === 'groove' || (sec.section === 'outro');
    if (!target || sec.isUnique) continue;
    const style: CompStyle = sec.section === 'drop' && dropNo >= 2 ? id.compDrop2 : id.comp;
    const keysHere = Boolean(id.keys?.comps) && (sec.section === 'groove' || (sec.section === 'drop' && inp.keysInDrops));
    for (let k = 0; k < sec.bars; k++) {
      if (sec.section === 'outro' && k >= sec.bars / 2) break;
      const bar = sec.startBar + k;
      const cur = voicingOf(bar);
      if (!cur) continue;
      const next = voicingOf(bar + 1) ?? cur;
      const lift = sec.bars >= 16 && k >= 8 && sec.section === 'drop';
      const t0 = bar * 4;
  const swing8 = inp.swing8 ?? 0;
  const defaultRoll = inp.rollBeats ?? 0.011;
  const play = (s: CompStyle, seat: 'harmony' | 'keys', velMul: number) => {
        const isTightGate = s === 'gate-16' || s === 'gate-trance' || s === 'stutter-gate';
        const barBreath = [1.0, 0.94, 1.03, 0.97][k % 4];
        for (const h of pattern(s, k % 2, cur.v.length)) {
          const src = h.next && (k % 8 !== 7) ? next : cur;
          const vs = src.v;
          let ms: number[];
          if (h.v === 'all') ms = vs;
          else if (h.v === 'up') ms = vs.slice(-3);
          else if (h.v === 'low') ms = [vs[0] - 12, vs[0]].filter((m) => m >= 36);
          else ms = h.v.map((i) => (i >= 50 ? vs[Math.min(vs.length - 1, i - 100)] + 12 : i < 0 ? vs[Math.min(vs.length - 1, i + 100)] - 12 : vs[Math.min(vs.length - 1, i)]));
          if (lift && (h.s === 0 || h.s === 8) && h.v !== 'low') ms = [...ms, vs[vs.length - 1] + 12];
          const beat = h.exact !== undefined ? t0 + h.exact : t0 + bandStepBeat(h.s, swing, swing8);
          const ordered = h.strum === 'up' ? [...ms].reverse() : ms;
          const roll = ordered.length <= 1 ? 0 : h.strum ? 0.013 : isTightGate ? 0.004 : defaultRoll;
          const vCount = Math.max(1, ordered.length - 1);
          ordered.forEach((m, i) => {
            if (m > 96) return;
            // Real pianist/guitarist hand voicing: warm thumb on bottom, singing top voice brightest!
            const handShade = ordered.length <= 1 ? 1 : 0.88 + (i / vCount) * 0.16;
            const noteBeat = Math.min(t0 + 3.94, beat + i * roll);
            add.push({
              beat: noteBeat,
              seat,
              midi: m,
              vel: Math.max(0.1, Math.min(1, src.vel * h.acc * velMul * barBreath * handShade)),
              len: Math.max(0.12, Math.min(h.len, 4 - (noteBeat - t0) + (h.next ? 1.2 : 0))),
              ...(h.acc >= 0.94 && i === ordered.length - 1 ? { accent: true } : {}),
            });
          });
        }
      };
      if (style !== 'keep') {
        for (const n of byBar.get(bar)!) drop.add(n);
        play(style, 'harmony', keysHere ? 0.86 : 1);
        changedBars++;
      }
      if (keysHere) play(keysAnswer(style === 'keep' ? 'pushed' : style), 'keys', 0.78);
    }
  }
  if (drop.size) {
    const kept = notes.filter((n) => !drop.has(n));
    notes.length = 0;
    notes.push(...kept);
  }
  notes.push(...add);
  return { changedBars };
}
