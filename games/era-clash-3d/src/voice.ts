// Spoken voice for the campaign: the Narrator (Lady Sayo) and Haru. Lines live in narration.ts; the
// recorded clips sit in public/games/era-clash/3d/assets/voice/<id>.mp3 with voice.json listing the ones that
// exist. A line without a clip still shows its subtitle for as long as it would take to say, so the story reads
// the same before every clip is recorded. There is no device speech fallback: system voices change from
// machine to machine (the Opus rule).
//
// Includes an acoustic speech-envelope word aligner so both the Read Prologue and in-engine `#sub` highlight
// every word in real time locked to `AudioContext.currentTime` (immune to GPU/main-thread hiccups).
import { INTRO_IDS, LINES, NARRATOR, type Line } from './narration';

const BASE = '/games/era-clash/3d/assets/voice/';
const INTRO_SET = new Set<string>(INTRO_IDS);

export interface WordTiming {
  text: string;
  start: number;
  end: number;
  sentence: number;
  breakLevel: 0 | 1 | 2;
}

export interface WordCue {
  startIdx: number;
  endIdx: number;
  start: number;
  end: number;
  words: WordTiming[];
}

export interface PlaybackState {
  id: string;
  elapsed: number;
  duration: number;
  words: WordTiming[];
  activeWord: number;
  isAudioClock: boolean;
}

interface RawToken {
  text: string;
  weight: number;
  pauseWeight: number;
  sentence: number;
  breakLevel: 0 | 1 | 2;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function estimateWordWeight(word: string): number {
  const core = word.replace(/[^A-Za-zÀ-ÿĀ-ž0-9'-]/g, '');
  if (!core) return 0.28; // standalone punctuation such as "—"
  const lower = core.toLowerCase();
  const vowelGroups = lower.match(/[aeiouyāēīōūàáâäèéêëìíîïòóôöùúûü]+/g);
  let syl = vowelGroups ? vowelGroups.length : 1;
  if (lower.length > 3 && lower.endsWith('e') && !/(?:le|ee|oe|ye|ae)$/.test(lower) && syl > 1) syl -= 1;
  syl = Math.max(1, syl);
  // Blend syllable count with consonant/character length so names like "Otsu-no-ura" or "Takamine" pace accurately
  return syl * 0.92 + core.length * 0.16;
}

function tokenizeText(text: string): RawToken[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  let sentence = 0;
  return parts.map((w) => {
    const clean = w.replace(/["'”’)\]]+$/g, '');
    const isDash = /^[—–-]+$/.test(w);
    const isSentenceEnd = /[.!?]$/.test(clean);
    const isClauseEnd = !isSentenceEnd && (isDash || /[,;:—–]$/.test(clean));
    const breakLevel: 0 | 1 | 2 = isSentenceEnd ? 2 : isClauseEnd ? 1 : 0;
    const tok: RawToken = {
      text: w,
      weight: estimateWordWeight(w),
      pauseWeight: breakLevel === 2 ? 2.5 : breakLevel === 1 ? 1.15 : 0,
      sentence,
      breakLevel,
    };
    if (isSentenceEnd) sentence++;
    return tok;
  });
}

function fallbackDuration(text: string): number {
  const tokens = tokenizeText(text);
  const units = tokens.reduce((acc, t) => acc + t.weight + t.pauseWeight * 0.55, 0);
  return Math.max(1.8, units * 0.175 + 0.55);
}

/**
 * Align every word of `text` to an AudioBuffer's speech envelope (or clean fallback cadence when `buf` is null).
 * Anchors sentence breaks to real acoustic pauses detected in the waveform so multi-sentence narration never drifts.
 */
export function alignWords(text: string, buf: AudioBuffer | null, fallbackSec?: number): WordTiming[] {
  const tokens = tokenizeText(text);
  if (!tokens.length) return [];

  const totalDur = buf && buf.duration > 0.2 ? buf.duration : Math.max(1.6, fallbackSec ?? fallbackDuration(text));

  if (!buf || buf.duration <= 0.25 || buf.length < 256) {
    return distributeFallback(tokens, 0.08, Math.max(0.5, totalDur - 0.12));
  }

  // 1. Compute 20 ms RMS amplitude envelope (stride-2 for < 2 ms runtime on 30 s clips)
  const sr = buf.sampleRate;
  const data = buf.getChannelData(0);
  const hopSec = 0.02;
  const hop = Math.max(1, Math.round(sr * hopSec));
  const nFrames = Math.max(1, Math.floor(data.length / hop));
  const raw = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    const start = f * hop;
    const end = Math.min(data.length, start + hop);
    let sum = 0;
    let count = 0;
    for (let i = start; i < end; i += 2) {
      const v = data[i];
      sum += v * v;
      count++;
    }
    raw[f] = Math.sqrt(sum / Math.max(1, count));
  }

  // 3-frame smoothing removes single plosive dips while preserving real breath pauses
  const env = new Float32Array(nFrames);
  for (let f = 0; f < nFrames; f++) {
    const a = raw[Math.max(0, f - 1)];
    const b = raw[f];
    const c = raw[Math.min(nFrames - 1, f + 1)];
    env[f] = (a + b * 2 + c) * 0.25;
  }

  // Adaptive speech threshold from noise floor (p15) and speech body (p80)
  const sorted = Float32Array.from(env).sort();
  const p15 = sorted[Math.floor(nFrames * 0.15)] ?? 0;
  const p80 = sorted[Math.floor(nFrames * 0.8)] ?? 0.05;
  const thresh = Math.max(p15 * 2.2, p80 * 0.11, 0.007);

  let startF = 0;
  while (startF < nFrames - 1 && env[startF] < thresh) startF++;
  let endF = nFrames - 1;
  while (endF > startF + 1 && env[endF] < thresh) endF--;

  const speechStart = Math.max(0, (startF - 1) * hopSec);
  const speechEnd = Math.min(totalDur, (endF + 2) * hopSec);
  if (speechEnd - speechStart < 0.35) {
    return distributeFallback(tokens, 0.08, Math.max(0.5, totalDur - 0.12));
  }

  // Cumulative active-speech energy per frame (words advance mainly during active speech, hold across breaths)
  const cumActive = new Float32Array(nFrames + 1);
  for (let f = 0; f < nFrames; f++) {
    const active = env[f] >= thresh ? 1.0 : 0.06;
    cumActive[f + 1] = cumActive[f] + active;
  }
  const activeBetween = (t0: number, t1: number) => {
    const f0 = Math.max(0, Math.min(nFrames, Math.floor(t0 / hopSec)));
    const f1 = Math.max(f0, Math.min(nFrames, Math.ceil(t1 / hopSec)));
    return Math.max(0.01, cumActive[f1] - cumActive[f0]);
  };
  const timeAtActiveFrac = (t0: number, t1: number, frac: number) => {
    const f0 = Math.max(0, Math.min(nFrames - 1, Math.floor(t0 / hopSec)));
    const f1 = Math.max(f0 + 1, Math.min(nFrames, Math.ceil(t1 / hopSec)));
    const base = cumActive[f0];
    const span = cumActive[f1] - base;
    if (span <= 0.001) return t0 + (t1 - t0) * frac;
    const target = base + span * Math.max(0, Math.min(1, frac));
    let lo = f0;
    let hi = f1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cumActive[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const f = Math.max(f0, Math.min(f1 - 1, lo - 1));
    const step = Math.max(1e-5, cumActive[f + 1] - cumActive[f]);
    const sub = Math.max(0, Math.min(1, (target - cumActive[f]) / step));
    return Math.max(t0, Math.min(t1, (f + sub) * hopSec));
  };

  // 2. Detect acoustic pauses (>= 0.14 s) inside [speechStart, speechEnd]
  interface Pause { start: number; end: number; mid: number; dur: number }
  const pauses: Pause[] = [];
  let inPause = false;
  let pStart = 0;
  for (let f = startF; f <= endF; f++) {
    const silent = env[f] < thresh;
    if (silent && !inPause) {
      inPause = true;
      pStart = f;
    } else if (!silent && inPause) {
      inPause = false;
      const dur = (f - pStart) * hopSec;
      if (dur >= 0.14) {
        const s = pStart * hopSec;
        const e = f * hopSec;
        pauses.push({ start: s, end: e, mid: (s + e) * 0.5, dur });
      }
    }
  }

  // 3. Find sentence boundaries (indices i where token[i].breakLevel === 2 and i < tokens.length - 1)
  const sentBreaks: number[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    if (tokens[i].breakLevel === 2) sentBreaks.push(i);
  }

  // Expected normalized cumulative speech-weight position for each token index
  const cumWeight = new Float32Array(tokens.length + 1);
  for (let i = 0; i < tokens.length; i++) {
    const pauseW = i < tokens.length - 1 ? tokens[i].pauseWeight * 0.7 : 0;
    cumWeight[i + 1] = cumWeight[i] + tokens[i].weight + pauseW;
  }
  const totalWeight = Math.max(0.01, cumWeight[tokens.length]);

  // Anchor sentence breaks monotonically to detected acoustic pauses via clean DP
  const anchored = new Map<number, Pause>();
  if (sentBreaks.length && pauses.length) {
    const totalActive = activeBetween(speechStart, speechEnd);
    const pauseNorm = pauses.map((p) => activeBetween(speechStart, p.mid) / totalActive);
    const expNorm = sentBreaks.map((idx) => cumWeight[idx + 1] / totalWeight);

    const B = sentBreaks.length;
    const P = pauses.length;
    const NEG = -1e9;
    // dp[b][p] = best score matching breaks 0..b where break b matches pause p (or p = P meaning unmatched)
    const dp: number[][] = Array.from({ length: B }, () => new Array(P + 1).fill(NEG));
    const prev: number[][] = Array.from({ length: B }, () => new Array(P + 1).fill(-1));

    const matchScore = (b: number, p: number) => {
      const diff = Math.abs(pauseNorm[p] - expNorm[b]);
      if (diff > 0.22) return NEG;
      return Math.min(pauses[p].dur, 1.3) * 2.4 - diff * 7.5 + 0.35;
    };

    for (let p = 0; p < P; p++) dp[0][p] = matchScore(0, p);
    dp[0][P] = 0; // unmatched option

    for (let b = 1; b < B; b++) {
      // Unmatched break b
      let bestPrev = NEG;
      let bestIdx = -1;
      for (let q = 0; q <= P; q++) {
        if (dp[b - 1][q] > bestPrev) { bestPrev = dp[b - 1][q]; bestIdx = q; }
      }
      dp[b][P] = bestPrev;
      prev[b][P] = bestIdx;

      // Matched break b -> pause p (must be strictly after any previously matched pause)
      for (let p = 0; p < P; p++) {
        const sc = matchScore(b, p);
        if (sc <= NEG * 0.5) continue;
        // Can follow any earlier pause q < p, or follow unmatched (but check last matched pause before b)
        let bp = NEG;
        let bi = -1;
        for (let q = 0; q < p; q++) {
          if (dp[b - 1][q] > bp) { bp = dp[b - 1][q]; bi = q; }
        }
        // Also allow following unmatched b-1 if its last real pause < p
        if (dp[b - 1][P] > bp) {
          let lastReal = -1;
          let curB = b - 1;
          let curQ = P;
          while (curB >= 0 && curQ === P) {
            curQ = prev[curB][curQ];
            curB--;
          }
          if (curQ >= 0 && curQ < P) lastReal = curQ;
          if (lastReal < p) { bp = dp[b - 1][P]; bi = P; }
        }
        if (bp > NEG * 0.5) {
          dp[b][p] = bp + sc;
          prev[b][p] = bi;
        }
      }
    }

    // Backtrack best assignment
    let bestLast = NEG;
    let curP = P;
    for (let p = 0; p <= P; p++) {
      if (dp[B - 1][p] > bestLast) { bestLast = dp[B - 1][p]; curP = p; }
    }
    for (let b = B - 1; b >= 0; b--) {
      if (curP >= 0 && curP < P) anchored.set(sentBreaks[b], pauses[curP]);
      curP = prev[b][curP];
      if (curP < 0) break;
    }
  }

  // 4. Build contiguous token segments delimited by anchored sentence pauses
  interface Seg { startTok: number; endTok: number; startTime: number; endTime: number }
  const segments: Seg[] = [];
  let segTok0 = 0;
  let segT0 = speechStart;
  for (const idx of sentBreaks) {
    const p = anchored.get(idx);
    if (!p) continue;
    segments.push({ startTok: segTok0, endTok: idx, startTime: segT0, endTime: Math.max(segT0 + 0.08, p.start) });
    segTok0 = idx + 1;
    segT0 = Math.min(speechEnd - 0.05, p.end);
  }
  segments.push({ startTok: segTok0, endTok: tokens.length - 1, startTime: segT0, endTime: speechEnd });

  // 5. Distribute words inside each segment using cumulative active speech energy (and sub-pauses if any)
  const out: WordTiming[] = new Array(tokens.length);
  for (const seg of segments) {
    // Also check if an unanchored clause break inside a long segment matches a clear acoustic pause
    const subSegs: Seg[] = [];
    const clauseBreaks: number[] = [];
    for (let i = seg.startTok; i < seg.endTok; i++) {
      if (tokens[i].breakLevel >= 1) clauseBreaks.push(i);
    }
    const segPauses = pauses.filter((p) => p.start > seg.startTime + 0.15 && p.end < seg.endTime - 0.15 && p.dur >= 0.16);
    if (clauseBreaks.length && segPauses.length) {
      let sTok = seg.startTok;
      let sTime = seg.startTime;
      const segWTotal = Math.max(0.01, cumWeight[seg.endTok + 1] - cumWeight[seg.startTok]);
      const segATotal = activeBetween(seg.startTime, seg.endTime);
      let minP = 0;
      for (const cb of clauseBreaks) {
        const expF = (cumWeight[cb + 1] - cumWeight[seg.startTok]) / segWTotal;
        let bestP = -1;
        let bestScore = -1e9;
        for (let pi = minP; pi < segPauses.length; pi++) {
          const pf = activeBetween(seg.startTime, segPauses[pi].mid) / segATotal;
          const diff = Math.abs(pf - expF);
          if (diff > 0.18) continue;
          const sc = Math.min(segPauses[pi].dur, 0.8) * 2.0 - diff * 8.0;
          if (sc > bestScore) { bestScore = sc; bestP = pi; }
        }
        if (bestP >= 0) {
          const p = segPauses[bestP];
          subSegs.push({ startTok: sTok, endTok: cb, startTime: sTime, endTime: Math.max(sTime + 0.05, p.start) });
          sTok = cb + 1;
          sTime = Math.min(seg.endTime - 0.05, p.end);
          minP = bestP + 1;
        }
      }
      subSegs.push({ startTok: sTok, endTok: seg.endTok, startTime: sTime, endTime: seg.endTime });
    } else {
      subSegs.push(seg);
    }

    for (const sub of subSegs) {
      let sumW = 0;
      for (let i = sub.startTok; i <= sub.endTok; i++) {
        const intraPause = i < sub.endTok ? tokens[i].pauseWeight * 0.45 : 0;
        sumW += tokens[i].weight + intraPause;
      }
      sumW = Math.max(0.01, sumW);
      let acc = 0;
      for (let i = sub.startTok; i <= sub.endTok; i++) {
        const f0 = acc / sumW;
        const wSpan = tokens[i].weight;
        const f1 = (acc + wSpan) / sumW;
        const intraPause = i < sub.endTok ? tokens[i].pauseWeight * 0.45 : 0;
        acc += wSpan + intraPause;
        const t0 = timeAtActiveFrac(sub.startTime, sub.endTime, f0);
        const t1 = Math.max(t0 + 0.04, timeAtActiveFrac(sub.startTime, sub.endTime, f1));
        out[i] = {
          text: tokens[i].text,
          start: t0,
          end: t1,
          sentence: tokens[i].sentence,
          breakLevel: tokens[i].breakLevel,
        };
      }
    }
  }

  return out;
}

function distributeFallback(tokens: RawToken[], startSec: number, endSec: number): WordTiming[] {
  const span = Math.max(0.4, endSec - startSec);
  let total = 0;
  for (let i = 0; i < tokens.length; i++) {
    total += tokens[i].weight + (i < tokens.length - 1 ? tokens[i].pauseWeight * 0.55 : 0);
  }
  total = Math.max(0.01, total);
  let acc = 0;
  return tokens.map((tok, i) => {
    const s = startSec + (acc / total) * span;
    const e = startSec + ((acc + tok.weight) / total) * span;
    acc += tok.weight + (i < tokens.length - 1 ? tok.pauseWeight * 0.55 : 0);
    return { text: tok.text, start: s, end: Math.max(s + 0.05, e), sentence: tok.sentence, breakLevel: tok.breakLevel };
  });
}

/** Group word timings into natural 1–2 sentence visual caption windows (never splitting mid-word). */
export function groupWordCues(words: WordTiming[], maxChars = 135): WordCue[] {
  if (!words.length) return [];
  // Split first by sentence
  const sentences: { startIdx: number; endIdx: number; chars: number }[] = [];
  let s0 = 0;
  let chars = 0;
  for (let i = 0; i < words.length; i++) {
    chars += words[i].text.length + (i > s0 ? 1 : 0);
    const isLast = i === words.length - 1;
    if (isLast || words[i + 1].sentence !== words[i].sentence) {
      sentences.push({ startIdx: s0, endIdx: i, chars });
      s0 = i + 1;
      chars = 0;
    }
  }
  // Merge adjacent short sentences so each cue holds a balanced 1–2 line cinematic phrase
  const merged: { startIdx: number; endIdx: number; chars: number }[] = [];
  for (const s of sentences) {
    const prev = merged[merged.length - 1];
    if (prev && prev.chars + 1 + s.chars <= maxChars) {
      prev.endIdx = s.endIdx;
      prev.chars += 1 + s.chars;
    } else {
      merged.push({ ...s });
    }
  }
  // If any single sentence is still very long (> maxChars * 1.35), split cleanly at a clause break near the middle
  const finalRanges: { startIdx: number; endIdx: number }[] = [];
  for (const m of merged) {
    if (m.chars > maxChars * 1.35 && m.endIdx - m.startIdx > 8) {
      const mid = (m.startIdx + m.endIdx) >> 1;
      let splitAt = -1;
      let bestDist = Infinity;
      for (let i = m.startIdx + 3; i <= m.endIdx - 3; i++) {
        if (words[i].breakLevel >= 1) {
          const d = Math.abs(i - mid);
          if (d < bestDist) { bestDist = d; splitAt = i; }
        }
      }
      if (splitAt > m.startIdx) {
        finalRanges.push({ startIdx: m.startIdx, endIdx: splitAt });
        finalRanges.push({ startIdx: splitAt + 1, endIdx: m.endIdx });
        continue;
      }
    }
    finalRanges.push({ startIdx: m.startIdx, endIdx: m.endIdx });
  }
  return finalRanges.map(({ startIdx, endIdx }) => {
    const slice = words.slice(startIdx, endIdx + 1);
    return {
      startIdx,
      endIdx,
      start: slice[0].start,
      end: slice[slice.length - 1].end,
      words: slice,
    };
  });
}

/** Return the index of the word currently being spoken at `elapsed` seconds (-1 before speech onset). */
export function findActiveWord(words: WordTiming[], elapsed: number): number {
  if (!words.length) return -1;
  // Subtle 40 ms visual lead makes karaoke highlighting feel locked to the human ear
  const t = elapsed + 0.04;
  if (t < words[0].start) return -1;
  let lo = 0;
  let hi = words.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (words[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export class Voice {
  private have = new Set<string>();
  private bufs = new Map<string, Promise<AudioBuffer | null>>();
  private timingCache = new Map<string, Promise<{ duration: number; words: WordTiming[] }>>();
  private listed: Promise<void>;
  private queue: { line: Line; resolve: () => void; prio: number; gapMs: number }[] = [];
  private cur: {
    src: AudioBufferSourceNode | null;
    timer: number;
    line: Line;
    prio: number;
    resolve: () => void;
    audioStartAt: number | null;
    wallStartAt: number;
    duration: number;
    words: WordTiming[];
  } | null = null;
  private said = new Set<string>();
  private sub: HTMLDivElement;
  private subWordEls: HTMLSpanElement[] = [];
  private subCues: WordCue[] = [];
  private subCueIdx = -1;
  private subWordIdx = -2;
  private subRaf = 0;
  private bus: GainNode;
  /** Called with true while someone speaks, false after: the music ducks under the voice. */
  onSpeaking: ((on: boolean) => void) | null = null;
  /** Called the moment a specific line begins to display/sound (used to trigger live story props like Chen's silver fish!). */
  onLineStart: ((id: string) => void) | null = null;
  /** When each line last began to sound (performance.now), for scenes that measure their pacing. */
  readonly startedAt = new Map<string, number>();
  subtitles = true;
  private lastBark = 0;
  /** true from the moment a line is taken off the queue (even while its clip loads) until it ends */
  private busy = false;
  private gen = 0;

  constructor(private actx: AudioContext, out: AudioNode) {
    this.bus = actx.createGain(); this.bus.gain.value = 1.15; this.bus.connect(out);
    this.sub = document.createElement('div'); this.sub.id = 'sub';
    document.body.appendChild(this.sub);
    this.listed = fetch(BASE + 'voice.json')
      .then((r) => (r.ok ? r.json() : { lines: [] }))
      .then((m: { lines?: string[] }) => { for (const id of m.lines ?? []) this.have.add(id); })
      .catch(() => {});
  }

  get speaking() { return this.busy; }
  hasClip(id: string) { return this.have.has(id); }

  private async load(id: string): Promise<AudioBuffer | null> {
    await this.listed;
    if (!this.have.has(id)) return null;
    let p = this.bufs.get(id);
    if (!p) {
      p = fetch(BASE + id + '.mp3')
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => this.actx.decodeAudioData(b))
        .catch(() => null);
      this.bufs.set(id, p);
    }
    return p;
  }

  /** Warm the clips (and acoustic word timings) a scene is about to need. */
  preload(ids: string[]) {
    for (const id of ids) void this.getTimings(id);
  }

  /** A clip's length in seconds once decoded (null when the line has none), for scenes timed to their lines. */
  async clipSec(id: string): Promise<number | null> {
    return (await this.load(id))?.duration ?? null;
  }

  /** Acoustic word-level timings and true duration for any line in narration.ts (cached once decoded). */
  getTimings(id: string): Promise<{ duration: number; words: WordTiming[] }> {
    let p = this.timingCache.get(id);
    if (!p) {
      const text = LINES[id]?.text ?? '';
      p = this.load(id).then((buf) => {
        const duration = buf && buf.duration > 0.2 ? buf.duration : fallbackDuration(text);
        const words = alignWords(text, buf, duration);
        return { duration, words };
      });
      this.timingCache.set(id, p);
    }
    return p;
  }

  /** Exact live playback clock and active word index for the line currently sounding (locked to actx.currentTime). */
  playbackState(): PlaybackState | null {
    const c = this.cur;
    if (!c) return null;
    const isAudioClock = Boolean(c.src && c.audioStartAt !== null && this.actx.state === 'running');
    const rawElapsed = isAudioClock
      ? Math.max(0, this.actx.currentTime - c.audioStartAt!)
      : Math.max(0, (performance.now() - c.wallStartAt) / 1000);
    const elapsed = Math.min(c.duration + 0.25, rawElapsed);
    return {
      id: c.line.id,
      elapsed,
      duration: c.duration,
      words: c.words,
      activeWord: findActiveWord(c.words, elapsed),
      isAudioClock,
    };
  }

  /**
   * Say a line. `once`: never again this run. Priority: 2 story (queued, never cut), 1 guidance (queued behind
   * story; dropped if a story line is waiting), 0 a combat bark (dropped when anything else is speaking, and at
   * most one every 9 s). `gapMs`: post-line breath before advancing queue (default 260 ms; pass 0 for cutscenes).
   */
  say(id: string, o: { once?: boolean; prio?: 0 | 1 | 2; gapMs?: number } = {}): Promise<void> {
    const line = LINES[id]; if (!line) return Promise.resolve();
    const prio = o.prio ?? (line.who === 'Haru' && line.bark ? 0 : 2);
    const gapMs = o.gapMs ?? 260;
    if (o.once && this.said.has(id)) return Promise.resolve();
    if (prio === 0) {
      const now = performance.now();
      if (this.busy || this.queue.length || now - this.lastBark < 9000) return Promise.resolve();
      this.lastBark = now;
    }
    if (prio === 1 && this.queue.some((q) => q.prio === 2)) return Promise.resolve();
    this.said.add(id);
    return new Promise((resolve) => {
      this.queue.push({ line, resolve, prio, gapMs });
      if (!this.busy) void this.next();
    });
  }

  /** Stop everything (the story card's Skip, leaving a scene). */
  hush() {
    for (const q of this.queue) q.resolve();
    this.queue.length = 0;
    this.gen++; this.busy = false;
    if (this.cur) {
      try { this.cur.src?.stop(); } catch { /* */ }
      clearTimeout(this.cur.timer);
      const r = this.cur.resolve;
      this.cur = null;
      r();
    }
    this.showSub(null, []);
    this.onSpeaking?.(false);
  }

  private async next() {
    if (this.busy) return;   // one voice at a time: never start a line while another is loading or playing
    const q = this.queue.shift();
    if (!q) { this.cur = null; this.showSub(null, []); this.onSpeaking?.(false); return; }
    this.busy = true;
    const gen = this.gen;
    const [buf, timed] = await Promise.all([this.load(q.line.id), this.getTimings(q.line.id)]);
    if (gen !== this.gen) { q.resolve(); return; }   // hushed while the clip loaded

    // Attempt quick audio unlock if suspended (resolves in ~2 ms when user gesture exists, caps at 70 ms otherwise)
    if (this.actx.state === 'suspended') {
      await Promise.race([
        this.actx.resume().catch(() => {}),
        new Promise<void>((r) => window.setTimeout(r, 70)),
      ]);
      if (gen !== this.gen) { q.resolve(); return; }
    }

    const now = performance.now();
    this.startedAt.set(q.line.id, now);
    this.onSpeaking?.(true);
    this.onLineStart?.(q.line.id);

    const done = () => {
      if (this.cur?.line !== q.line) return;
      clearTimeout(this.cur.timer);
      this.cur = null;
      const advance = () => {
        if (gen !== this.gen) return;
        this.busy = false;
        void this.next();
      };
      if (q.gapMs <= 0) {
        this.busy = false;
        q.resolve();
        if (gen === this.gen && !this.busy && this.queue.length) void this.next();
        else if (gen === this.gen && !this.busy) { this.showSub(null, []); this.onSpeaking?.(false); }
      } else {
        q.resolve();
        window.setTimeout(advance, q.gapMs);
      }
    };

    let src: AudioBufferSourceNode | null = null;
    let audioStartAt: number | null = null;
    const duration = timed.duration;
    let ms = Math.max(1600, duration * 1000 + 200);

    if (buf && this.actx.state === 'running') {
      src = this.actx.createBufferSource();
      src.buffer = buf;
      src.connect(this.bus);
      audioStartAt = this.actx.currentTime;
      src.start();
      src.onended = done;
      ms = buf.duration * 1000 + 1800;   // safety net if onended never comes
    }

    this.cur = {
      src,
      timer: window.setTimeout(done, ms),
      line: q.line,
      prio: q.prio,
      resolve: q.resolve,
      audioStartAt,
      wallStartAt: now,
      duration,
      words: timed.words,
    };
    this.showSub(q.line, timed.words);
  }

  private speakerLabel(l: Line): { cls: 'h' | 'n' | 'r' | 'c'; label: string } {
    if (l.who === 'Haru') return { cls: 'h', label: 'HARU' };
    if (l.who === 'Roland') return { cls: 'r', label: 'ROLAND' };
    if (l.who === 'Chen') return { cls: 'c', label: 'CHEN' };
    if (INTRO_SET.has(l.id)) return { cls: 'n', label: 'THE CHRONICLE' };
    return { cls: 'n', label: `LADY ${NARRATOR.name.toUpperCase()}` };
  }

  private renderSubCue(l: Line, cue: WordCue) {
    const { cls, label } = this.speakerLabel(l);
    const spans = cue.words.map((w, idx) => `<span class="w" data-i="${cue.startIdx + idx}">${escapeHtml(w.text)}</span>`).join(' ');
    this.sub.innerHTML = `<b class="${cls}">${label}</b><span class="sub-words">${spans}</span>`;
    this.subWordEls = Array.from(this.sub.querySelectorAll<HTMLSpanElement>('.w'));
    this.subWordIdx = -2;
  }

  private showSub(l: Line | null, words: WordTiming[]) {
    if (this.subRaf) { cancelAnimationFrame(this.subRaf); this.subRaf = 0; }
    this.subWordEls = [];
    this.subCues = [];
    this.subCueIdx = -1;
    this.subWordIdx = -2;
    if (!l || !this.subtitles) { this.sub.classList.remove('on'); return; }
    this.subCues = groupWordCues(words, 130);
    if (!this.subCues.length) {
      const { cls, label } = this.speakerLabel(l);
      this.sub.innerHTML = `<b class="${cls}">${label}</b>${escapeHtml(l.text)}`;
      this.sub.classList.add('on');
      return;
    }
    this.subCueIdx = 0;
    this.renderSubCue(l, this.subCues[0]);
    this.sub.classList.add('on');
    this.tickSub();
  }

  private tickSub = () => {
    const pb = this.playbackState();
    const cur = this.cur;
    if (!pb || !cur || !this.subtitles || !this.subCues.length) { this.subRaf = 0; return; }

    // Switch sentence cue cleanly on the exact word boundary
    const wi = pb.activeWord;
    let cueIdx = this.subCueIdx;
    if (wi >= 0) {
      for (let ci = 0; ci < this.subCues.length; ci++) {
        if (wi >= this.subCues[ci].startIdx && wi <= this.subCues[ci].endIdx) { cueIdx = ci; break; }
      }
    }
    if (cueIdx !== this.subCueIdx && cueIdx >= 0 && cueIdx < this.subCues.length) {
      this.subCueIdx = cueIdx;
      this.renderSubCue(cur.line, this.subCues[cueIdx]);
    }

    if (wi !== this.subWordIdx) {
      this.subWordIdx = wi;
      const cue = this.subCues[this.subCueIdx];
      if (cue) {
        const localNow = wi - cue.startIdx;
        for (let i = 0; i < this.subWordEls.length; i++) {
          const el = this.subWordEls[i];
          const isPast = wi >= 0 && i < localNow;
          const isNow = wi >= 0 && i === localNow;
          el.classList.toggle('w-done', isPast);
          el.classList.toggle('w-now', isNow);
        }
      }
    }
    this.subRaf = requestAnimationFrame(this.tickSub);
  };
}
