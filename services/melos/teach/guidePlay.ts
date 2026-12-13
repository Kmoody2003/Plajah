// Chora Teach Me to Play — Guide Play engine. Pure and deterministic: it owns the play cursor,
// matches what you play against the target notes, and keeps every scored note as raw data (pitch,
// timing in ms, velocity) for the learner model. No audio, no DOM, no model — the screen and the
// controller lights only read it. Spec: docs/chora/TEACH_ME_TO_PLAY_SPEC.md §1.
//
// Modes
//   wait — the cursor stops at the next note (or chord) until you play it. Beginners.
//   flow — the cursor keeps time; a note is a hit inside the timing window, a miss after it.
// Loop + ramp: play a bar range on repeat; each clean pass nudges the tempo up toward the target.

export type Hand = 'L' | 'R';
export type GuideMode = 'wait' | 'flow';
export type HandsChoice = 'both' | Hand;
export type Grade = 'perfect' | 'good' | 'ok' | 'miss';

export interface GuideNote {
  id: number;
  /** MIDI note number. */
  key: number;
  /** Start and length in beats. */
  start: number;
  len: number;
  hand: Hand;
  /** 1 = thumb … 5 = little finger. */
  finger?: number;
  /** Target velocity 1–127, when the exercise teaches dynamics. */
  vel?: number;
}

export interface NoteResult {
  noteId: number;
  key: number;
  grade: Grade;
  /** Played minus target, ms. Negative = early (rushing). Absent on a miss. */
  timingMs?: number;
  velocity?: number;
  /** Wrong keys pressed while this note was the one waiting. */
  wrong: number[];
}

export interface GuideOptions {
  mode: GuideMode;
  bpm: number;
  hands: HandsChoice;
  /** Beat range to loop, end exclusive. */
  loop?: [number, number];
  /** On a clean loop pass, raise tempo by this fraction (0.05 = 5%) up to `targetBpm`. */
  ramp?: number;
  targetBpm?: number;
  /** Flow-mode hit window, ms either side. */
  windowMs?: number;
  /** Beats of count-in before the first note. */
  leadIn?: number;
}

export interface GuideStats {
  scored: number;
  hits: number;
  misses: number;
  wrongNotes: number;
  accuracy: number;          // 0..1, hits / (scored + wrong notes)
  meanAbsMs: number;
  /** Mean signed timing, ms: negative = rushing, positive = dragging. */
  biasMs: number;
  streak: number;
  bestStreak: number;
  xp: number;
  perfect: number;
  good: number;
  ok: number;
  /** Keys most often missed or played wrong, worst first. */
  troubleKeys: { key: number; count: number }[];
  passes: number;
  cleanPasses: number;
}

export type GuideEvent =
  | { kind: 'hit'; note: GuideNote; grade: Grade; timingMs: number }
  | { kind: 'miss'; note: GuideNote }
  | { kind: 'wrong'; key: number; expected?: GuideNote; octaveOff?: number }
  | { kind: 'pass'; clean: boolean; accuracy: number; bpm: number }
  | { kind: 'done'; stats: GuideStats };

const PERFECT_MS = 35;
const GOOD_MS = 80;
const XP: Record<Grade, number> = { perfect: 10, good: 7, ok: 4, miss: 0 };

export function gradeFor(absMs: number, windowMs: number): Grade {
  if (absMs <= PERFECT_MS) return 'perfect';
  if (absMs <= GOOD_MS) return 'good';
  if (absMs <= windowMs) return 'ok';
  return 'miss';
}

export class GuideSession {
  readonly notes: GuideNote[];
  opts: Required<Omit<GuideOptions, 'loop'>> & { loop?: [number, number] };
  /** Cursor, in beats. Starts negative during the count-in. */
  beat: number;
  bpm: number;
  finished = false;
  /** Results for the current pass, by note id. */
  results = new Map<number, NoteResult>();
  /** Every scored result across passes, for the learner model. */
  history: NoteResult[] = [];
  private wrongCount = 0;
  private streak = 0;
  private bestStreak = 0;
  private xp = 0;
  private passes = 0;
  private cleanPasses = 0;
  private passWrong = 0;
  private trouble = new Map<number, number>();

  constructor(notes: GuideNote[], opts: GuideOptions) {
    this.notes = [...notes].sort((a, b) => a.start - b.start || a.key - b.key);
    this.opts = {
      ramp: 0, targetBpm: opts.bpm, windowMs: 150, leadIn: 4, ...opts,
    };
    this.bpm = opts.bpm;
    this.beat = this.rangeStart() - this.opts.leadIn;
  }

  /** Notes this learner plays (the other hand is played for them). */
  isScored(n: GuideNote): boolean {
    return this.opts.hands === 'both' || n.hand === this.opts.hands;
  }

  rangeStart(): number { return this.opts.loop ? this.opts.loop[0] : 0; }
  rangeEnd(): number {
    if (this.opts.loop) return this.opts.loop[1];
    return this.notes.reduce((m, n) => Math.max(m, n.start + n.len), 0);
  }
  inRange(n: GuideNote): boolean { return n.start >= this.rangeStart() - 1e-6 && n.start < this.rangeEnd() - 1e-6; }

  msPerBeat(): number { return 60000 / this.bpm; }

  /** The earliest scored notes not yet hit or missed (a chord comes back as several). */
  waiting(): GuideNote[] {
    let first: number | null = null;
    const out: GuideNote[] = [];
    for (const n of this.notes) {
      if (!this.isScored(n) || !this.inRange(n) || this.results.has(n.id)) continue;
      if (first === null) first = n.start;
      if (Math.abs(n.start - first) < 1e-6) out.push(n); else break;
    }
    return out;
  }

  /** The chord after `waiting()` — shown dimmer as the look-ahead. */
  upNext(): GuideNote[] {
    const w = this.waiting();
    if (!w.length) return [];
    const after = w[0].start;
    let first: number | null = null;
    const out: GuideNote[] = [];
    for (const n of this.notes) {
      if (!this.isScored(n) || !this.inRange(n) || this.results.has(n.id) || n.start <= after + 1e-6) continue;
      if (first === null) first = n.start;
      if (Math.abs(n.start - first) < 1e-6) out.push(n); else break;
    }
    return out;
  }

  /** Advance the clock. Returns what happened (misses, pass ends). */
  advance(dtMs: number): GuideEvent[] {
    if (this.finished || dtMs <= 0) return [];
    const ev: GuideEvent[] = [];
    let next = this.beat + dtMs / this.msPerBeat();
    if (this.opts.mode === 'wait') {
      const w = this.waiting();
      if (w.length && next > w[0].start) next = w[0].start; // hold at the note
    } else {
      const late = this.opts.windowMs / this.msPerBeat();
      for (const n of this.notes) {
        if (!this.isScored(n) || !this.inRange(n) || this.results.has(n.id)) continue;
        if (n.start + late < next) {
          const r: NoteResult = { noteId: n.id, key: n.key, grade: 'miss', wrong: [] };
          this.record(r);
          ev.push({ kind: 'miss', note: n });
        }
      }
    }
    this.beat = next;
    if (this.beat >= this.rangeEnd() && this.waiting().length === 0) ev.push(...this.endPass());
    return ev;
  }

  /** You pressed a key. `atBeat` defaults to the cursor (pass the event time for accuracy). */
  noteOn(key: number, velocity = 100, atBeat = this.beat): GuideEvent[] {
    if (this.finished) return [];
    const mpb = this.msPerBeat();
    const windowBeats = this.opts.windowMs / mpb;
    let best: GuideNote | null = null;
    let bestD = Infinity;
    const candidates = this.opts.mode === 'wait'
      ? this.waiting()
      : this.notes.filter((n) => this.isScored(n) && this.inRange(n) && !this.results.has(n.id));
    for (const n of candidates) {
      if (n.key !== key) continue;
      const d = Math.abs(n.start - atBeat);
      if (this.opts.mode === 'flow' && d > windowBeats) continue;
      if (d < bestD) { bestD = d; best = n; }
    }
    if (best) {
      // In wait mode the cursor is parked on the note, so timing is how long you took to find it —
      // not a rhythm error. Score it as on time; wait mode teaches the notes, flow mode the time.
      const timingMs = this.opts.mode === 'wait' ? 0 : Math.round((atBeat - best.start) * mpb);
      const grade = gradeFor(Math.abs(timingMs), this.opts.windowMs);
      const pending = this.pendingWrong.get(best.id) ?? [];
      this.pendingWrong.delete(best.id);
      this.record({ noteId: best.id, key: best.key, grade, timingMs, velocity, wrong: pending });
      return [{ kind: 'hit', note: best, grade, timingMs }];
    }
    // Wrong note: pin it on the note you were meant to play.
    const expected = this.waiting()[0] ?? candidates.sort((a, b) => Math.abs(a.start - atBeat) - Math.abs(b.start - atBeat))[0];
    this.wrongCount++;
    this.passWrong++;
    this.streak = 0;
    if (expected) {
      const list = this.pendingWrong.get(expected.id) ?? [];
      list.push(key);
      this.pendingWrong.set(expected.id, list);
      this.trouble.set(expected.key, (this.trouble.get(expected.key) ?? 0) + 1);
    }
    const octaveOff = expected && (key - expected.key) % 12 === 0 ? (key - expected.key) / 12 : undefined;
    return [{ kind: 'wrong', key, expected, octaveOff }];
  }

  private pendingWrong = new Map<number, number[]>();

  private record(r: NoteResult): void {
    if (r.grade === 'miss') {
      const pend = this.pendingWrong.get(r.noteId);
      if (pend) { r.wrong = pend; this.pendingWrong.delete(r.noteId); }
      this.trouble.set(r.key, (this.trouble.get(r.key) ?? 0) + 1);
      this.streak = 0;
    } else {
      this.streak++;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      // Streak bonus: +1 xp per 10 in a row, capped so accuracy still matters most.
      this.xp += XP[r.grade] + Math.min(5, Math.floor(this.streak / 10));
    }
    this.results.set(r.noteId, r);
    this.history.push(r);
  }

  private endPass(): GuideEvent[] {
    const scored = this.notes.filter((n) => this.isScored(n) && this.inRange(n));
    const hits = scored.filter((n) => { const r = this.results.get(n.id); return r && r.grade !== 'miss'; }).length;
    const accuracy = scored.length ? hits / (scored.length + this.passWrong) : 1;
    const clean = hits === scored.length && this.passWrong === 0;
    this.passes++;
    if (clean) this.cleanPasses++;
    const ev: GuideEvent[] = [];
    if (this.opts.loop) {
      if (clean && this.opts.ramp > 0 && this.bpm < this.opts.targetBpm) {
        this.bpm = Math.min(this.opts.targetBpm, Math.round(this.bpm * (1 + this.opts.ramp)));
      }
      ev.push({ kind: 'pass', clean, accuracy, bpm: this.bpm });
      this.results.clear();
      this.pendingWrong.clear();
      this.passWrong = 0;
      this.beat = this.rangeStart() - Math.min(this.opts.leadIn, 2);
    } else {
      ev.push({ kind: 'pass', clean, accuracy, bpm: this.bpm });
      this.finished = true;
      ev.push({ kind: 'done', stats: this.stats() });
    }
    return ev;
  }

  stats(): GuideStats {
    const h = this.history;
    const timed = h.filter((r) => r.grade !== 'miss' && r.timingMs !== undefined);
    const hits = timed.length;
    const misses = h.length - hits;
    const sumAbs = timed.reduce((s, r) => s + Math.abs(r.timingMs!), 0);
    const sum = timed.reduce((s, r) => s + r.timingMs!, 0);
    const by = (g: Grade) => h.filter((r) => r.grade === g).length;
    return {
      scored: h.length,
      hits,
      misses,
      wrongNotes: this.wrongCount,
      accuracy: h.length + this.wrongCount ? hits / (h.length + this.wrongCount) : 0,
      meanAbsMs: hits ? Math.round(sumAbs / hits) : 0,
      biasMs: hits ? Math.round(sum / hits) : 0,
      streak: this.streak,
      bestStreak: this.bestStreak,
      xp: this.xp,
      perfect: by('perfect'),
      good: by('good'),
      ok: by('ok'),
      troubleKeys: [...this.trouble.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count).slice(0, 5),
      passes: this.passes,
      cleanPasses: this.cleanPasses,
    };
  }
}
