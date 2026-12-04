// Opus 8.4 — Pure-TypeScript Public-Domain MusicXML Score Bridge.
//
// Parses standard uncompressed MusicXML (`<score-partwise>`) — the exact format published by
// OpenScore (CC0-1.0), MuseScore Open Domain, and IMSLP digital editions — directly into a
// playable `OpusScore` performed by Plajah's acoustic WASM orchestra inside our physical halls.
//
// Zero DOMParser dependency: runs cleanly in Node tests, Web Workers, and browsers alike.

import { fitPitchToRig } from './orchestraRigs';
import type {
  AcousticVenueId,
  OpusArticulation,
  OpusEra,
  OpusEventRole,
  OpusNoteEvent,
  OpusRigId,
  OpusScore,
  PaintingStyleId,
} from './types';

const STEP_PC: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};

const FIFTHS_MAJOR = [
  'C♭ major', 'G♭ major', 'D♭ major', 'A♭ major', 'E♭ major', 'B♭ major', 'F major',
  'C major', 'G major', 'D major', 'A major', 'E major', 'B major', 'F♯ major', 'C♯ major',
];
const FIFTHS_PC = [11, 6, 1, 8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6, 1];

/** Map any orchestral or chamber MusicXML `<part-name>` onto its physical `OPUS_RIGS` chair. */
export function mapPartNameToOpusRig(partName: string, partIndex: number): { rig: OpusRigId; role: OpusEventRole } {
  const n = partName.toLowerCase();
  if (/violin\s*(ii|2|second)/i.test(n)) return { rig: 'violin2', role: 'counter' };
  if (/violin|fiddle|violino/i.test(n)) return { rig: 'violin1', role: 'melody' };
  if (/viola|alto/i.test(n)) return { rig: 'viola', role: 'harmony' };
  if (/cello|violoncello/i.test(n)) return { rig: 'cello', role: 'bass' };
  if (/double\s*bass|contrabass|bass\s*viol/i.test(n)) return { rig: 'contrabass', role: 'bass' };
  if (/piccolo/i.test(n) && !/trumpet/i.test(n)) return { rig: 'piccolo', role: 'melody' };
  if (/flute|flauto/i.test(n)) return { rig: 'flute', role: 'melody' };
  if (/cor\s*anglais|english\s*horn/i.test(n)) return { rig: 'englishHorn', role: 'melody' };
  if (/oboe/i.test(n)) return { rig: 'oboe', role: 'melody' };
  if (/bass\s*clarinet/i.test(n)) return { rig: 'bassClarinet', role: 'bass' };
  if (/clarinet/i.test(n)) return { rig: 'clarinet', role: 'melody' };
  if (/contrabassoon|double\s*bassoon/i.test(n)) return { rig: 'contrabassoon', role: 'bass' };
  if (/bassoon|fagotto/i.test(n)) return { rig: 'bassoon', role: 'bass' };
  if (/horn|corno/i.test(n)) return { rig: 'frenchHorn', role: 'brass' };
  if (/piccolo\s*trumpet/i.test(n)) return { rig: 'piccoloTrumpet', role: 'brass' };
  if (/trumpet|tromba/i.test(n)) return { rig: 'trumpet', role: 'brass' };
  if (/bass\s*trombone/i.test(n)) return { rig: 'bassTrombone', role: 'brass' };
  if (/tuba/i.test(n)) return { rig: 'tuba', role: 'brass' };
  if (/trombone/i.test(n)) return { rig: 'trombone', role: 'brass' };
  if (/celesta/i.test(n)) return { rig: 'celesta', role: 'accompaniment' };
  if (/harpsichord|clavicembalo|cembalo/i.test(n)) return { rig: 'harpsichord', role: 'accompaniment' };
  if (/organ|orgel|orgue/i.test(n)) return { rig: 'pipeOrgan', role: 'harmony' };
  if (/fortepiano/i.test(n)) return { rig: 'fortepiano', role: 'harmony' };
  if (/piano|klavier|pianoforte/i.test(n)) return { rig: 'concertGrand', role: 'harmony' };
  if (/harp|arpa/i.test(n)) return { rig: 'pedalHarp', role: 'accompaniment' };
  if (/lute|guitar|chitarra/i.test(n)) return { rig: 'lute', role: 'accompaniment' };
  if (/timpani|kettle/i.test(n)) return { rig: 'timpani', role: 'percussion' };
  if (/bass\s*drum|gran\s*cassa/i.test(n)) return { rig: 'granCassa', role: 'percussion' };
  if (/snare|side\s*drum/i.test(n)) return { rig: 'concertSnare', role: 'percussion' };
  if (/glockenspiel|chimes|tubular\s*bell/i.test(n)) return { rig: 'glockenspiel', role: 'percussion' };
  if (/tam[\s-]*tam|gong/i.test(n)) return { rig: 'tamTam', role: 'percussion' };
  if (/triangle/i.test(n)) return { rig: 'triangle', role: 'percussion' };
  if (/cymbal|piatti/i.test(n)) return { rig: 'cymbals', role: 'percussion' };
  if (/choir|chorus|chor\b|soprano|alto|tenor|vocal|sing|gesang/i.test(n)) return { rig: 'symphonicChoir', role: 'melody' };
  if (/voice/i.test(n)) return { rig: 'symphonicChoir', role: 'melody' };
  if (/baritone|bass\b/i.test(n)) return { rig: 'cello', role: 'melody' };
  return partIndex === 0 ? { rig: 'concertGrand', role: 'melody' } : { rig: 'stringQuartet', role: 'harmony' };
}

function readTag(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = re.exec(xml);
  return m ? m[1].replace(/<[^>]*>/g, '').trim() : undefined;
}

export interface MusicXmlParseOptions {
  id?: string;
  title?: string;
  composer?: string;
  era?: OpusEra;
  venue?: AcousticVenueId;
  paintingStyle?: PaintingStyleId;
  rightsLabel?: string;
  defaultBpm?: number;
}

// ── Performance markings ─────────────────────────────────────────────────────

/** Dynamic level → velocity. Wide on purpose: the score's own range must survive into the renderer. */
const DYNAMIC_VELOCITY: Record<string, number> = {
  // Phase 3: pp and fff pushed apart (pp 0.22 -> 0.16) so a written pp..ff spans 20+ dB on air.
  pppp: 0.05, ppp: 0.09, pp: 0.16, p: 0.30, mp: 0.46, mf: 0.60, f: 0.75, ff: 0.88, fff: 0.96, ffff: 1.0,
};
/** Accent-type dynamics: a one-note push, the level itself does not change. */
const ACCENT_DYNAMICS: Record<string, number> = { sf: 0.18, sfz: 0.2, sffz: 0.24, fz: 0.18, rfz: 0.14, rf: 0.12, sfp: 0.18 };

/** Tempo words → quarter-note bpm, used only when the score gives no metronome / `<sound tempo>`. */
const TEMPO_WORDS: Array<[RegExp, number]> = [
  [/prestissimo/i, 184], [/presto/i, 168], [/vivacissimo/i, 160], [/vivace/i, 148], [/allegro\s+molto|molto\s+allegro/i, 152],
  [/allegro\s+assai/i, 150], [/allegro\s+(ma\s+)?non\s+troppo/i, 120], [/allegretto/i, 112], [/allegro/i, 132],
  [/moderato/i, 104], [/andantino/i, 84], [/andante/i, 76], [/larghetto/i, 62], [/adagietto/i, 66],
  [/adagio/i, 56], [/lento/i, 52], [/largo/i, 48], [/grave/i, 42], [/maestoso/i, 84], [/tempo\s+di\s+minuetto|menuetto|minuet/i, 120],
  [/scherzo/i, 150],
];

const STRING_RIGS = new Set<OpusRigId>(['violin1', 'violin2', 'viola', 'cello', 'contrabass']);
const FERMATA_STRETCH = 1.85;
const LEAD_IN_SEC = 0.4;

function tempoFromWords(text: string): number | null {
  for (const [re, bpm] of TEMPO_WORDS) if (re.test(text)) return bpm;
  return null;
}

/** Convert a beat-unit tempo (half, dotted quarter, …) into quarter notes per minute. */
function quarterBpm(beatUnit: string, dotted: boolean, perMinute: number): number {
  const unitQn: Record<string, number> = { whole: 4, half: 2, quarter: 1, eighth: 0.5, '16th': 0.25 };
  const qn = (unitQn[beatUnit] ?? 1) * (dotted ? 1.5 : 1);
  return perMinute * qn;
}

interface RawNote {
  part: number;
  rig: OpusRigId;
  role: OpusEventRole;
  midi: number;
  qn: number;
  qnDur: number;
  holdFactor: number;
  baseVel: number;
  accent: number;
  articulation?: OpusArticulation;
  /** Grace notes sit just before the beat, a fixed time in seconds, not in score time. */
  graceSlot?: number;
}

interface TempoMark { qn: number; bpm: number }
interface Stretch { start: number; end: number; factor: number }

/**
 * Piecewise tempo map shared by every part (`<sound tempo>`, metronome marks, tempo words,
 * rit./rall. and fermatas). Converts quarter-note score time into seconds.
 */
class TempoMap {
  private bounds: number[] = [];
  private cum: number[] = [];
  private spq: number[] = [];

  constructor(marks: TempoMark[], stretches: Stretch[], initialBpm: number) {
    const sorted = [...marks].sort((a, b) => a.qn - b.qn);
    const pts = new Set<number>([0]);
    for (const m of sorted) pts.add(Math.max(0, m.qn));
    for (const s of stretches) { pts.add(Math.max(0, s.start)); pts.add(Math.max(0, s.end)); }
    this.bounds = [...pts].sort((a, b) => a - b);
    let acc = 0;
    let mi = 0;
    let bpm = initialBpm;
    for (let i = 0; i < this.bounds.length; i++) {
      const b = this.bounds[i];
      while (mi < sorted.length && sorted[mi].qn <= b + 1e-9) { bpm = sorted[mi].bpm; mi++; }
      let factor = 1;
      for (const s of stretches) if (b >= s.start - 1e-9 && b < s.end - 1e-9) factor *= s.factor;
      const secPerQn = (60 / bpm) * factor;
      this.cum.push(acc);
      this.spq.push(secPerQn);
      const next = this.bounds[i + 1];
      if (next !== undefined) acc += (next - b) * secPerQn;
    }
  }

  sec(qn: number): number {
    const b = this.bounds;
    let lo = 0;
    let hi = b.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (b[mid] <= qn) lo = mid; else hi = mid - 1;
    }
    return this.cum[lo] + (qn - b[lo]) * this.spq[lo];
  }
}

interface MarkupResult {
  dynamicLevel?: number;
  accent?: number;
  wedge?: 'crescendo' | 'diminuendo' | 'stop';
  words: string[];
  soundTempo?: number;
  metronome?: number;
}

function readDirection(body: string): MarkupResult {
  const out: MarkupResult = { words: [] };
  const dyn = /<dynamics[^>]*>([\s\S]*?)<\/dynamics>/i.exec(body);
  if (dyn) {
    const tags = [...dyn[1].matchAll(/<([a-z]+)\s*\/>/gi)].map((m) => m[1].toLowerCase());
    for (const t of tags) {
      if (t === 'fp') { out.dynamicLevel = DYNAMIC_VELOCITY.p; out.accent = DYNAMIC_VELOCITY.f - DYNAMIC_VELOCITY.p; }
      else if (t in DYNAMIC_VELOCITY) out.dynamicLevel = DYNAMIC_VELOCITY[t];
      else if (t in ACCENT_DYNAMICS) { out.accent = ACCENT_DYNAMICS[t]; if (t === 'sfp') out.dynamicLevel = DYNAMIC_VELOCITY.p; }
    }
  }
  const wedge = /<wedge[^>]*type=["'](crescendo|diminuendo|stop)["']/i.exec(body);
  if (wedge) out.wedge = wedge[1].toLowerCase() as MarkupResult['wedge'];
  for (const w of body.matchAll(/<words[^>]*>([\s\S]*?)<\/words>/gi)) {
    const text = w[1].replace(/<[^>]*>/g, '').trim();
    if (text) out.words.push(text);
  }
  const st = /<sound[^>]*\btempo=["']([\d.]+)["']/i.exec(body);
  if (st && Number(st[1]) > 10) out.soundTempo = Number(st[1]);
  const met = /<metronome[^>]*>([\s\S]*?)<\/metronome>/i.exec(body);
  if (met) {
    const unit = readTag(met[1], 'beat-unit') || 'quarter';
    const dotted = /<beat-unit-dot\s*\/>/i.test(met[1]);
    const per = Number(readTag(met[1], 'per-minute'));
    if (per > 10) out.metronome = quarterBpm(unit, dotted, per);
  }
  return out;
}

interface MeasureFlow {
  forward: boolean;
  backward: boolean;
  times: number;
  /** Ending numbers that START at this measure (e.g. [1] or [1, 2]). */
  endingStart: number[] | null;
  /** True when an ending bracket closes at this measure. */
  endingStop: boolean;
  segno: boolean;
  coda: boolean;
  toCoda: boolean;
  daCapo: boolean;
  dalSegno: boolean;
  fine: boolean;
}

function readMeasureFlow(m: string): MeasureFlow {
  const sound = [...m.matchAll(/<sound\b([^>]*)\/?>/gi)].map((x) => x[1]).join(' ');
  const words = [...m.matchAll(/<words[^>]*>([\s\S]*?)<\/words>/gi)].map((x) => x[1].replace(/<[^>]*>/g, '').trim()).join(' | ');
  const backward = /<repeat[^>]*direction=["']backward["']/i.exec(m);
  const timesAttr = backward ? /times=["'](\d+)["']/i.exec(backward[0]) : null;
  const es = /<ending[^>]*number=["']([^"']+)["'][^>]*type=["']start["']|<ending[^>]*type=["']start["'][^>]*number=["']([^"']+)["']/i.exec(m);
  const endingNums = es ? (es[1] ?? es[2]).split(/[,\s]+/).map(Number).filter((n) => n > 0) : null;
  return {
    forward: /<repeat[^>]*direction=["']forward["']/i.test(m),
    backward: Boolean(backward),
    times: timesAttr ? Math.max(2, Number(timesAttr[1])) : 2,
    endingStart: endingNums && endingNums.length ? endingNums : null,
    endingStop: /<ending[^>]*type=["'](stop|discontinue)["']/i.test(m),
    segno: /<segno\s*\/?>/i.test(m) || /\bsegno=/i.test(sound),
    coda: /<coda\s*\/?>/i.test(m) || /\bcoda=/i.test(sound),
    toCoda: /\btocoda=/i.test(sound) || /\bto\s+coda\b/i.test(words),
    daCapo: /\bdacapo=["']yes/i.test(sound) || /\b(d\.\s?c\.|da\s+capo)/i.test(words),
    dalSegno: /\bdalsegno=/i.test(sound) || /\b(d\.\s?s\.|dal\s+segno)/i.test(words),
    fine: /\bfine=/i.test(sound) || /(^|\|)\s*fine\s*($|\|)/i.test(words),
  };
}

/**
 * Expand repeats the way an orchestra plays them: every repeat taken on the first pass, 1st/2nd
 * endings honoured, and after D.C./D.S. the music returns without repeats ("senza replica"),
 * stopping at Fine or jumping to the Coda.
 */
export function measurePlayOrder(measures: string[]): number[] {
  const n = measures.length;
  const flow = measures.map(readMeasureFlow);
  const order: number[] = [];
  const timesDone = new Map<number, number>();
  const segnoIdx = flow.findIndex((f) => f.segno);
  let repeatStart = 0;
  let pass = 1;
  let afterJump = false;
  let i = 0;
  let cameBack = false;
  const limit = n * 6 + 16;

  while (i < n && order.length < limit) {
    const f = flow[i];
    if (f.forward && !cameBack) { repeatStart = i; pass = 1; }
    cameBack = false;

    // An ending this pass does not take: skip to the measure after its bracket closes
    const endingPass = afterJump ? 99 : pass;
    if (f.endingStart && !f.endingStart.includes(endingPass) && !(afterJump && f.endingStart.includes(Math.max(...f.endingStart)) && isLastEnding(flow, i))) {
      let j = i;
      while (j < n - 1 && !flow[j].endingStop) j++;
      i = j + 1;
      continue;
    }

    order.push(i);

    if (f.backward && !afterJump) {
      const done = timesDone.get(i) ?? 1;
      if (done < f.times) {
        timesDone.set(i, done + 1);
        pass = done + 1;
        i = repeatStart;
        cameBack = true;
        continue;
      }
      repeatStart = i + 1;
      pass = 1;
    }
    if (afterJump && f.fine) break;
    if (afterJump && f.toCoda) {
      const codaIdx = flow.findIndex((g, k) => k > i && g.coda);
      if (codaIdx > i) { i = codaIdx; continue; }
    }
    if (!afterJump && (f.daCapo || f.dalSegno)) {
      afterJump = true;
      i = f.dalSegno && segnoIdx >= 0 ? segnoIdx : 0;
      repeatStart = i;
      cameBack = true;
      continue;
    }
    i++;
  }
  return order.length ? order : measures.map((_, k) => k);
}

/** True when the ending starting at `i` is the final one of its group (no later ending before the next plain music). */
function isLastEnding(flow: MeasureFlow[], i: number): boolean {
  let j = i;
  while (j < flow.length - 1 && !flow[j].endingStop) j++;
  return !flow[j + 1]?.endingStart;
}

/**
 * Parse uncompressed MusicXML (`<score-partwise>`) into a complete playable `OpusScore`.
 *
 * Reads what a performer reads, at the exact position it is written:
 *   • `<transpose>` (horns in F, clarinets in B♭/A, trumpets, octave-transposing basses/piccolo) → concert pitch
 *   • repeats, 1st/2nd endings, D.C./D.S. al Fine / al Coda, expanded as an orchestra plays them
 *   • one tempo map shared by every part: `<sound tempo>`, metronome marks, tempo words, rit./rall./a tempo, fermatas
 *   • dynamics ppp–fff, sf/sfz/fz/fp, hairpins and cresc./dim. words, interpolated note by note
 *   • slurs (legato), staccato/staccatissimo/spiccato, accent, marcato, tenuto, tremolo, grace notes
 *   • pizz./arco on string parts (routed to the pizzicato strings chair)
 */
export function parseMusicXmlToOpusScore(xml: string, opts: MusicXmlParseOptions = {}): OpusScore {
  const title = opts.title || readTag(xml, 'movement-title') || readTag(xml, 'work-title') || 'Public-Domain Score';
  const composerMatch = /<creator[^>]*type=["']composer["'][^>]*>([\s\S]*?)<\/creator>/i.exec(xml);
  const composer = opts.composer || (composerMatch ? composerMatch[1].trim() : 'Classical Archive');

  // 1. Part names from `<part-list>`
  const partNames = new Map<string, string>();
  const scorePartRe = /<score-part\s+id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/score-part>/gi;
  let spm: RegExpExecArray | null;
  while ((spm = scorePartRe.exec(xml)) !== null) {
    partNames.set(spm[1], readTag(spm[2], 'part-name') || 'Piano');
  }

  // Initial key & meter
  const fifthsRaw = Number(readTag(xml, 'fifths') ?? 0);
  const fifthsIdx = Math.max(0, Math.min(14, Math.round(fifthsRaw) + 7));
  const modeStr = (readTag(xml, 'mode') || 'major').toLowerCase() === 'minor' ? 'minor' : 'major';
  const keyPc = modeStr === 'minor' ? (FIFTHS_PC[fifthsIdx] + 9) % 12 : FIFTHS_PC[fifthsIdx];
  const keyName = FIFTHS_MAJOR[fifthsIdx] ?? 'C major';
  const beatsNum = Math.max(1, Math.min(16, Number(readTag(xml, 'beats') ?? 4) || 4));
  const beatType = Math.max(1, Math.min(32, Number(readTag(xml, 'beat-type') ?? 4) || 4));

  // Shared timing state collected from every part (deduplicated by position)
  const tempoMarks = new Map<string, TempoMark>();
  const tempoWordMarks = new Map<string, TempoMark>();
  const fermatas = new Map<string, Stretch>();
  const ritSpans: Array<{ start: number; end: number }> = [];
  let firstTempoWord = '';
  const measureStarts: number[] = []; // from the first part, so all parts share barlines
  const measureLens: number[] = [];

  const raw: RawNote[] = [];
  const rigsUsed = new Set<OpusRigId>();
  const partRe = /<part\s+id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/part>/gi;
  const measureRe = /<measure\b[^>]*>([\s\S]*?)<\/measure>/gi;
  const partsRaw = [...xml.matchAll(partRe)].map((m) => ({ id: m[1], measures: [...m[2].matchAll(measureRe)].map((x) => x[1]) }));
  // Performance order of measures: repeats, 1st/2nd endings, D.C./D.S. al Fine / al Coda
  const playOrder = measurePlayOrder(partsRaw[0]?.measures ?? []);
  let partIdx = 0;

  for (const pr of partsRaw) {
    const part = partIdx++;
    const partName = partNames.get(pr.id) || 'Piano';
    const mapped = mapPartNameToOpusRig(partName, part);

    let divisions = 1;
    let transpose = 0;
    let measureQnLen = (beatsNum * 4) / beatType;
    let curDyn = DYNAMIC_VELOCITY.mf;
    let pizz = false;
    let pendingAccent = 0;
    const openSlurs = new Map<string, number>(); // voice → open slur count
    const activeTies = new Map<string, RawNote>();
    const dynMarks: Array<{ qn: number; vel: number; explicit: boolean }> = [{ qn: 0, vel: curDyn, explicit: false }];
    const wedges: Array<{ start: number; end: number; dir: 1 | -1; startVel: number }> = [];
    let openWedge: { start: number; dir: 1 | -1; startVel: number; wordBased: boolean } | null = null;
    let pendingGraces: RawNote[] = [];
    const partNotes: RawNote[] = [];

    const closeWedge = (at: number, endVel?: number) => {
      if (!openWedge) return;
      const target = endVel ?? Math.max(0.08, Math.min(0.98, openWedge.startVel + openWedge.dir * 0.18));
      wedges.push({ start: openWedge.start, end: at, dir: openWedge.dir, startVel: openWedge.startVel });
      if (endVel === undefined) {
        curDyn = target;
        dynMarks.push({ qn: at, vel: target, explicit: false });
      }
      openWedge = null;
    };

    let mIdx = 0; // index into the performance order
    let measureStart = 0;
    for (const srcMeasure of playOrder) {
      const mBody = pr.measures[srcMeasure];
      if (mBody === undefined) { mIdx++; continue; }
      if (part === 0) measureStarts[mIdx] = measureStart;
      else if (measureStarts[mIdx] !== undefined) measureStart = measureStarts[mIdx];

      let pos = 0; // quarter notes from the barline
      let maxPos = 0;
      let lastNoteStart = 0;

      const itemRe = /<(note|backup|forward|direction|attributes)\b[^>]*>([\s\S]*?)<\/\1>|<sound\b([^>]*)\/?>/gi;
      let im: RegExpExecArray | null;
      while ((im = itemRe.exec(mBody)) !== null) {
        const tag = (im[1] || 'sound').toLowerCase();
        const body = im[2] ?? '';
        const here = measureStart + pos;

        if (tag === 'sound') {
          const t = /\btempo=["']([\d.]+)["']/i.exec(im[3] ?? '');
          if (t && Number(t[1]) > 10) {
            const key = here.toFixed(3);
            if (!tempoMarks.has(key)) tempoMarks.set(key, { qn: here, bpm: Number(t[1]) });
          }
          continue;
        }

        if (tag === 'attributes') {
          const divStr = readTag(body, 'divisions');
          if (divStr && Number(divStr) > 0) divisions = Number(divStr);
          const tr = /<transpose[^>]*>([\s\S]*?)<\/transpose>/i.exec(body);
          if (tr) {
            const chromatic = Number(readTag(tr[1], 'chromatic') ?? 0) || 0;
            const octave = Number(readTag(tr[1], 'octave-change') ?? 0) || 0;
            transpose = chromatic + octave * 12;
          }
          const b = Number(readTag(body, 'beats'));
          const bt = Number(readTag(body, 'beat-type'));
          if (b > 0 && bt > 0) measureQnLen = (b * 4) / bt;
          continue;
        }

        if (tag === 'backup' || tag === 'forward') {
          const d = Number(readTag(body, 'duration') ?? 0) / divisions;
          pos = tag === 'backup' ? Math.max(0, pos - d) : pos + d;
          maxPos = Math.max(maxPos, pos);
          continue;
        }

        if (tag === 'direction') {
          const offDiv = Number(readTag(body, 'offset') ?? 0) || 0;
          const at = here + offDiv / divisions;
          const d = readDirection(body);
          if (d.soundTempo || d.metronome) {
            const key = at.toFixed(3);
            if (!tempoMarks.has(key)) tempoMarks.set(key, { qn: at, bpm: d.soundTempo ?? d.metronome! });
          }
          for (const w of d.words) {
            const lw = w.toLowerCase();
            const tw = tempoFromWords(w);
            if (tw) {
              const key = at.toFixed(3);
              if (!tempoWordMarks.has(key)) tempoWordMarks.set(key, { qn: at, bpm: tw });
              if (!firstTempoWord && at < measureQnLen * 2) firstTempoWord = w.replace(/\s+/g, ' ').slice(0, 48);
            }
            if (/\bpizz/.test(lw)) pizz = true;
            if (/\barco\b/.test(lw)) pizz = false;
            if (/\b(rit|rall|ritard|rallent|allargando)/.test(lw)) {
              ritSpans.push({ start: at, end: at + measureQnLen * 2 });
            }
            if (/a\s*tempo|tempo\s*(i|primo|1)\b/.test(lw)) {
              for (const r of ritSpans) if (r.start < at && r.end > at) r.end = at;
            }
            if (/\bcresc/.test(lw) && !openWedge) openWedge = { start: at, dir: 1, startVel: curDyn, wordBased: true };
            if (/\b(dim|decresc|smorz|morendo)/.test(lw) && !openWedge) openWedge = { start: at, dir: -1, startVel: curDyn, wordBased: true };
          }
          if (d.wedge === 'crescendo' || d.wedge === 'diminuendo') {
            if (openWedge) closeWedge(at);
            openWedge = { start: at, dir: d.wedge === 'crescendo' ? 1 : -1, startVel: curDyn, wordBased: false };
          } else if (d.wedge === 'stop') {
            closeWedge(at);
          }
          if (d.dynamicLevel !== undefined) {
            if (openWedge) closeWedge(at, d.dynamicLevel);
            curDyn = d.dynamicLevel;
            dynMarks.push({ qn: at, vel: curDyn, explicit: true });
          }
          if (d.accent) pendingAccent = Math.max(pendingAccent, d.accent);
          continue;
        }

        // ── <note> ──
        const isGrace = /<grace[\s/>]/i.test(body);
        const isChord = /<chord[\s/>]/i.test(body);
        const isRest = /<rest[\s/>]/i.test(body);
        const qnDur = isGrace ? 0 : Number(readTag(body, 'duration') ?? 0) / divisions;
        const start = isChord ? lastNoteStart : pos;
        const voice = readTag(body, 'voice') || '1';
        const notations = /<notations[^>]*>([\s\S]*?)<\/notations>/i.exec(body)?.[1] ?? '';

        // Note-attached dynamics (some editions put them inside <notations>)
        if (notations) {
          const nd = readDirection(notations);
          if (nd.dynamicLevel !== undefined) { curDyn = nd.dynamicLevel; dynMarks.push({ qn: measureStart + start, vel: curDyn, explicit: true }); }
          if (nd.accent) pendingAccent = Math.max(pendingAccent, nd.accent);
        }

        // Slurs (per voice)
        const slurStarts = (notations.match(/<slur[^>]*type=["']start["']/gi) || []).length;
        const slurStops = (notations.match(/<slur[^>]*type=["']stop["']/gi) || []).length;
        const slurOpenBefore = openSlurs.get(voice) ?? 0;
        const underSlur = slurOpenBefore > 0 || slurStarts > 0;
        openSlurs.set(voice, Math.max(0, slurOpenBefore + slurStarts - slurStops));

        if (!isRest && (qnDur > 0.001 || isGrace)) {
          const step = (readTag(body, 'step') || readTag(body, 'display-step'))?.toUpperCase();
          const oct = Number(readTag(body, 'octave') ?? readTag(body, 'display-octave'));
          const alter = Number(readTag(body, 'alter') ?? 0) || 0;
          if (step && step in STEP_PC && Number.isFinite(oct)) {
            const written = (oct + 1) * 12 + STEP_PC[step] + alter;
            const usePizz = pizz && STRING_RIGS.has(mapped.rig);
            const rig: OpusRigId = usePizz ? 'pizzicato' : mapped.rig;
            const midi = fitPitchToRig(written + transpose, rig);
            const absQn = measureStart + start;
            const tieKey = `${voice}:${midi}`;
            const tieStop = /<tie[^>]*type=["']stop["']/i.test(body);
            const tieStart = /<tie[^>]*type=["']start["']/i.test(body);

            // Articulation & length
            const arts = /<articulations[^>]*>([\s\S]*?)<\/articulations>/i.exec(notations)?.[1] ?? '';
            let articulation: OpusArticulation | undefined;
            let holdFactor = 0.94;
            let accent = 0;
            if (/<staccatissimo/i.test(arts)) { articulation = 'staccato'; holdFactor = 0.3; }
            else if (/<spiccato/i.test(arts)) { articulation = 'spiccato'; holdFactor = 0.38; }
            else if (/<staccato/i.test(arts)) { articulation = 'staccato'; holdFactor = /<tenuto/i.test(arts) ? 0.7 : 0.48; }
            else if (/<detached-legato/i.test(arts)) { articulation = 'detache'; holdFactor = 0.78; }
            else if (/<tenuto/i.test(arts)) { holdFactor = 1.0; }
            if (/<strong-accent/i.test(arts)) { articulation = 'sforzando'; accent += 0.14; }
            else if (/<accent/i.test(arts)) { if (!articulation) articulation = 'marcato'; accent += 0.08; }
            if (/<tremolo[^>]*>\s*[2-9]/i.test(notations) || /<tremolo[^>]*type=["'](single|start)["']/i.test(notations)) articulation = 'tremolo';
            if (usePizz) { articulation = 'pizzicato'; holdFactor = Math.min(holdFactor, 0.6); }
            if (!articulation && underSlur) { articulation = 'legato'; holdFactor = 1.0; }
            if (pendingAccent > 0 && !isChord) { accent += pendingAccent; if (!articulation || articulation === 'legato') articulation = 'sforzando'; }
            if (isChord && pendingAccent > 0) accent += pendingAccent;

            const fermata = /<fermata/i.test(notations);
            if (fermata && qnDur > 0) {
              const key = absQn.toFixed(3);
              const prev = fermatas.get(key);
              if (!prev || prev.end < absQn + qnDur) fermatas.set(key, { start: absQn, end: absQn + qnDur, factor: FERMATA_STRETCH });
            }

            if (tieStop && activeTies.has(tieKey)) {
              const prev = activeTies.get(tieKey)!;
              prev.qnDur = absQn + qnDur - prev.qn;
              if (holdFactor >= 0.94) prev.holdFactor = Math.max(prev.holdFactor, 0.97);
              if (!tieStart) activeTies.delete(tieKey);
            } else if (isGrace) {
              const g: RawNote = { part, rig, role: mapped.role, midi, qn: absQn, qnDur: 0, holdFactor: 1, baseVel: curDyn, accent: 0, articulation: 'legato', graceSlot: 0 };
              pendingGraces.push(g);
            } else {
              const n: RawNote = { part, rig, role: mapped.role, midi, qn: absQn, qnDur, holdFactor, baseVel: curDyn, accent, articulation };
              partNotes.push(n);
              rigsUsed.add(rig);
              if (tieStart) activeTies.set(tieKey, n);
              if (pendingGraces.length) {
                // Graces land just before this note, nearest grace closest to the beat
                pendingGraces.forEach((g, k) => {
                  g.qn = absQn;
                  g.graceSlot = pendingGraces.length - k;
                  g.baseVel = curDyn * 0.9;
                  partNotes.push(g);
                  rigsUsed.add(g.rig);
                });
                pendingGraces = [];
              }
            }
          }
        }

        if (!isChord && !isGrace) {
          pendingAccent = 0;
          lastNoteStart = pos;
          pos += qnDur;
          maxPos = Math.max(maxPos, pos);
        }
      }

      const len = Math.max(maxPos, 0.25);
      if (part === 0) measureLens[mIdx] = len;
      measureStart += part === 0 ? len : (measureLens[mIdx] ?? len);
      mIdx++;
    }
    if (openWedge) closeWedge(measureStart);

    // Apply hairpins note by note: interpolate from the level at the start to the level after the end
    dynMarks.sort((a, b) => a.qn - b.qn);
    const levelAfter = (qn: number): number => {
      let v = dynMarks[0].vel;
      for (const m of dynMarks) { if (m.qn <= qn + 1e-6) v = m.vel; else break; }
      return v;
    };
    for (const w of wedges) {
      const endVel = levelAfter(w.end);
      const span = Math.max(1e-3, w.end - w.start);
      for (const n of partNotes) {
        if (n.qn >= w.start - 1e-6 && n.qn < w.end - 1e-6) {
          const frac = (n.qn - w.start) / span;
          n.baseVel = w.startVel + (endVel - w.startVel) * frac;
        }
      }
    }
    raw.push(...partNotes);
  }

  // 2. One tempo map for the whole score
  const explicit = [...tempoMarks.values()];
  const wordOnly = [...tempoWordMarks.values()].filter((w) => !explicit.some((e) => Math.abs(e.qn - w.qn) < 0.01));
  let marks = [...explicit, ...wordOnly].sort((a, b) => a.qn - b.qn);
  // Compound and cut-time meters: tempo words describe the felt beat, not the quarter
  const wordScale = beatType === 8 && beatsNum % 3 === 0 ? 1.5 : beatType === 2 ? 1.6 : 1;
  marks = marks.map((m) => (wordOnly.includes(m) ? { qn: m.qn, bpm: m.bpm * wordScale } : m))
    .map((m) => ({ qn: m.qn, bpm: Math.max(20, Math.min(320, m.bpm)) }));
  const initialBpm = opts.defaultBpm ?? (marks.find((m) => m.qn < 0.01)?.bpm ?? marks[0]?.bpm ?? 88);

  const stretches: Stretch[] = [...fermatas.values()];
  for (const r of ritSpans) {
    // Gradual slowing to ~0.8× in 6 steps over the span
    const steps = 6;
    const span = Math.max(0.5, r.end - r.start);
    for (let k = 0; k < steps; k++) {
      stretches.push({ start: r.start + (span * k) / steps, end: r.start + (span * (k + 1)) / steps, factor: 1 + (0.25 * (k + 1)) / steps });
    }
  }
  const tmap = new TempoMap(marks, stretches, initialBpm);

  // 3. Seconds
  const events: OpusNoteEvent[] = [];
  let maxEndSec = 0;
  for (const n of raw) {
    let at: number;
    let holdSec: number;
    if (n.graceSlot) {
      const start = tmap.sec(n.qn) + LEAD_IN_SEC;
      at = Math.max(0, start - 0.065 * n.graceSlot);
      holdSec = 0.075;
    } else {
      at = tmap.sec(n.qn) + LEAD_IN_SEC;
      holdSec = Math.max(0.05, tmap.sec(n.qn + n.qnDur * n.holdFactor) + LEAD_IN_SEC - at);
    }
    const velocity = Math.max(0.08, Math.min(0.98, n.baseVel + n.accent));
    const ev: OpusNoteEvent = { at, rig: n.rig, note: n.midi, velocity, holdSec, role: n.role, movementIndex: 0 };
    if (n.articulation) ev.articulation = n.articulation;
    events.push(ev);
    maxEndSec = Math.max(maxEndSec, at + holdSec);
  }

  events.sort((a, b) => a.at - b.at || a.note - b.note);
  // One chair, one pitch, one onset is one note: "a 2" unisons, two voices on a shared staff and
  // cello+bass written on one part all arrive doubled. A section already has several players, so
  // the doubling only cost a second voice (and starved the engine) without adding anything.
  for (let i = events.length - 1; i > 0; i--) {
    const a = events[i];
    for (let j = i - 1; j >= 0 && a.at - events[j].at < 0.002; j--) {
      const b = events[j];
      if (b.rig === a.rig && b.note === a.note) {
        b.holdSec = Math.max(b.holdSec, a.holdSec);
        b.velocity = Math.max(b.velocity, a.velocity);
        b.articulation ??= a.articulation;
        events.splice(i, 1);
        break;
      }
    }
  }
  const durationSec = Math.max(4, maxEndSec + 3.2);
  const rigs = [...rigsUsed];
  const tempoMarking = firstTempoWord ? `${firstTempoWord} (♩ = ${Math.round(initialBpm)})` : `♩ = ${Math.round(initialBpm)}`;

  return {
    id: opts.id || `mxl-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`,
    seed: (events.length * 2654435761) >>> 0,
    provenance: 'public-domain',
    title,
    composer,
    era: opts.era ?? 'Classical',
    forces: partNames.size > 0 ? [...new Set(partNames.values())].join(', ') : 'Chamber Ensemble',
    venue: opts.venue ?? 'vienna-salon',
    durationSec,
    keyName,
    keyPc,
    mode: modeStr,
    programmeNote: `Engraved directly from public-domain MusicXML and performed acoustically on Plajah’s physical instruments.`,
    rightsLabel: opts.rightsLabel ?? 'CC0 / Public-Domain MusicXML Score · Performed by Plajah Orchestra',
    movements: [{
      index: 0,
      title: firstTempoWord || 'Complete Score',
      form: 'Public-Domain Engraved Score',
      tempoMarking,
      bpm: initialBpm,
      timeSignature: [beatsNum, beatType],
      keyName,
      keyPc,
      mode: modeStr,
      at: 0,
      end: durationSec,
      rigs,
      sections: [{
        at: LEAD_IN_SEC,
        end: Math.max(1, maxEndSec),
        label: 'Complete Engraved Score',
        insight: 'Performed from the full public-domain score: every dynamic, slur, accent and fermata as written.',
        dynamic: 'mf',
        energy: 0.56,
      }],
      paintingStyle: opts.paintingStyle ?? 'dutch-still-life',
    }],
    events,
  };
}
