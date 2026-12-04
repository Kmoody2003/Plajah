// Opus 8.4 — Live Television Broadcast Host & Auditorium Applause Engine (`broadcastHost.ts`).
//
//   • Six recorded hosts who change every two hours (`hostCast.ts`). The device speech engine is never used: it
//     sounds different on every device. A line with no recording stays on the card, silently.
//   • Announcements are stitched from separate lines (patter, hall, piece name, piece facts); the card shows
//     exactly the lines the voice plays.
//   • Pure Web Audio procedural stereo Auditorium Applause (`triggerHallApplause`).

import { ARIA_PRONUNCIATIONS } from '../aria/ariaSpeech';
import type { ConcertHallId, ConcertHallSpec } from './concertVenues';
import {
  GENERATED_LINES, HALL_PLACES, WORK_LINES, opusHostAt, spokenOf,
  type HostLine, type OpusHost, type WorkLines,
} from './hostCast';
import { HOST_CLIPS } from './hostVoiceLines';
import type { AcousticVenueId, OpusScore } from './types';

export type HostSegmentKind = 'welcome' | 'intro' | 'back-announce' | 'station-id';

export interface HostAnnouncement {
  id: string;
  kind: HostSegmentKind;
  presenter: string;
  eyebrow: string;
  text: string;
  durationMs: number;
  /** recordings to play in order; empty unless every line of `text` has one */
  clips: string[];
}

function pickVariant<T>(seed: number, items: readonly T[]): T {
  return items[Math.abs(seed % items.length)]!;
}

function workLines(score: OpusScore): WorkLines {
  const known = WORK_LINES[score.id];
  if (known) return known;
  if (score.provenance === 'user-symphony' || score.provenance === 'device-symphony') return GENERATED_LINES.premiere;
  return /concerto/i.test(score.title) ? GENERATED_LINES.concerto : GENERATED_LINES.symphony;
}

function hallLine(host: OpusHost, venueId: AcousticVenueId, hallId?: ConcertHallId): HostLine | null {
  const place = HALL_PLACES[hallId ?? venueId];
  return place ? { text: host.hall(place) } : null;
}

function announcement(
  host: OpusHost, id: string, kind: HostSegmentKind, eyebrow: string, lines: (HostLine | null)[],
): HostAnnouncement {
  const said = lines.filter((l): l is HostLine => !!l);
  const takes = said.map((l) => HOST_CLIPS[`${host.id}|${spokenOf(l)}`]);
  const recorded = takes.every(Boolean);
  const text = said.map((l) => l.text).join(' ');
  return {
    id, kind, presenter: host.name, eyebrow, text,
    durationMs: recorded ? takes.reduce((ms, t) => ms + t![1] * 1000 + CLIP_GAP_MS, 1200) : Math.max(8000, text.length * 62),
    clips: recorded ? takes.map((t) => t![0]) : [],
  };
}

const CLIP_GAP_MS = 260;

export function composeWorkIntroAnnouncement(
  score: OpusScore,
  venueId: AcousticVenueId,
  workIndex = 0,
  hallId?: ConcertHallId,
  nowMs = Date.now(),
): HostAnnouncement {
  const host = opusHostAt(nowMs);
  const seed = (score.seed >>> 0) + workIndex;
  const work = workLines(score);
  // every intro places the broadcast; the host's own greeting is on every other work, so it does not wear thin
  const greet = workIndex % 2 === 0;
  return announcement(host, `intro-${score.id}-${workIndex}`, 'intro', 'OPUS 8.4 · COMING UP', [
    greet ? pickVariant(seed, host.openers) : null,
    hallLine(host, venueId, hallId),
    pickVariant(seed, host.comingUp),
    work.name,
    work.about,
  ]);
}

export function composeWorkOutroAnnouncement(
  score: OpusScore,
  _venueId: AcousticVenueId,
  nextScore?: OpusScore | null,
  _hallId?: ConcertHallId,
  nowMs = Date.now(),
): HostAnnouncement {
  const host = opusHostAt(nowMs);
  const seed = score.seed >>> 0;
  return announcement(host, `outro-${score.id}`, 'back-announce', 'OPUS 8.4 · THAT WAS', [
    pickVariant(seed, host.applause),
    pickVariant(seed, host.thatWas),
    workLines(score).name,
    ...(nextScore ? [pickVariant(seed + 1, host.comingUp), workLines(nextScore).name] : [pickVariant(seed, host.closers)]),
  ]);
}

export function composeVenueSwitchAnnouncement(hall: ConcertHallSpec, nowMs = Date.now()): HostAnnouncement {
  const host = opusHostAt(nowMs);
  return announcement(host, `venue-switch-${hall.id}-${nowMs}`, 'station-id', `NEW HALL · ${hall.city.toUpperCase()}`, [
    pickVariant(Math.floor(nowMs / 3_600_000), host.venueSwitch),
    hallLine(host, hall.acousticVenue, hall.id),
  ]);
}

/**
 * Pure Web Audio procedural concert-hall applause synthesizer.
 */
export function triggerHallApplause(
  ctx: AudioContext,
  opts: { durationSec?: number; level?: number; destination?: AudioNode } = {},
): () => void {
  const dur = Math.max(2.0, Math.min(9.0, opts.durationSec ?? 4.8));
  const level = Math.max(0.02, Math.min(0.32, opts.level ?? 0.13));
  const dest = opts.destination ?? ctx.destination;
  const sr = ctx.sampleRate;
  const frames = Math.floor(sr * dur);
  const buf = ctx.createBuffer(2, frames, sr);
  const outL = buf.getChannelData(0);
  const outR = buf.getChannelData(1);

  let s = (Date.now() ^ 0x51a9c3) >>> 0 || 1;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };

  let lpL = 0, lpR = 0, hpL = 0, hpR = 0, prevL = 0, prevR = 0;
  for (let i = 0; i < frames; i++) {
    const t = i / sr;
    const swell = Math.min(1, t / 0.85);
    const fade = t > dur - 1.9 ? Math.max(0, (dur - t) / 1.9) : 1;
    const env = swell * swell * fade * fade;
    const wL = (rand() * 2 - 1) * 0.55;
    const wR = (rand() * 2 - 1) * 0.55;
    lpL += (wL - lpL) * 0.24;
    lpR += (wR - lpR) * 0.24;
    hpL = 0.94 * (hpL + lpL - prevL);
    hpR = 0.94 * (hpR + lpR - prevR);
    prevL = lpL;
    prevR = lpR;
    outL[i] = hpL * env * 0.24;
    outR[i] = hpR * env * 0.24;
  }

  const clapCount = Math.floor(dur * 240);
  for (let c = 0; c < clapCount; c++) {
    const t0 = rand() * (dur - 0.35);
    const swell = Math.min(1, t0 / 0.95);
    const fade = t0 > dur - 1.8 ? Math.max(0, (dur - t0) / 1.8) : 1;
    if (rand() > swell * fade * 1.15) continue;

    const startIdx = Math.floor(t0 * sr);
    const clapLen = Math.floor((0.012 + rand() * 0.022) * sr);
    const pan = rand() * 2 - 1;
    const gL = Math.sqrt((1 - pan) * 0.5);
    const gR = Math.sqrt((1 + pan) * 0.5);
    const amp = (0.045 + rand() * 0.085) * swell * fade;
    const fHz = 850 + rand() * 1400;
    const w = (2 * Math.PI * fHz) / sr;
    const decay = 4.2 / Math.max(1, clapLen);

    for (let k = 0; k < clapLen && startIdx + k < frames; k++) {
      const e = Math.exp(-k * decay) * Math.min(1, k / 18);
      const grain = (0.55 * Math.sin(w * k) + 0.45 * (rand() * 2 - 1)) * e * amp;
      outL[startIdx + k] += grain * gL;
      outR[startIdx + k] += grain * gR;
    }
  }

  const src = ctx.createBufferSource();
  src.buffer = buf;

  const filt = ctx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.value = 3800;

  const gain = ctx.createGain();
  gain.gain.value = level;

  src.connect(filt);
  filt.connect(gain);
  gain.connect(dest);
  src.start();

  return () => {
    try {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, 0.12);
      src.stop(now + 0.45);
    } catch { /* already stopped */ }
  };
}

export interface BroadcastHostCallbacks {
  onAnnouncementStart?: (a: HostAnnouncement) => void;
  onAnnouncementEnd?: (a: HostAnnouncement) => void;
  onDuckAudio?: (ducked: boolean) => void;
}

/** Shows each announcement and, when it is recorded, plays its lines one after another. */
export class OpusBroadcastHost {
  voiceVolume = 0.7;
  private enabled = true;
  private voice: HTMLAudioElement | null = null;
  private activeAnnouncement: HostAnnouncement | null = null;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private gapTimer: ReturnType<typeof setTimeout> | null = null;
  private worksSinceSpoke = 99;
  private readonly cb: BroadcastHostCallbacks;

  constructor(cb: BroadcastHostCallbacks = {}) {
    this.cb = cb;
  }

  get voiceEnabled(): boolean {
    return this.enabled;
  }

  set voiceEnabled(on: boolean) {
    this.enabled = on;
    if (!on && this.voice) {
      this.stopVoice();
      this.cb.onDuckAudio?.(false);
    }
  }

  get currentAnnouncement(): HostAnnouncement | null {
    return this.activeAnnouncement;
  }

  announce(
    a: HostAnnouncement,
    opts: { force?: boolean; speakVoice?: boolean } = {},
  ): boolean {
    if (!opts.force && this.worksSinceSpoke < 1 && a.kind === 'intro') {
      this.worksSinceSpoke++;
      return false;
    }
    this.worksSinceSpoke = 0;
    this.cancel();
    this.activeAnnouncement = a;
    this.cb.onAnnouncementStart?.(a);
    // the fallback that takes the card down even if a recording stalls
    this.scheduleClear(a, a.durationMs + 4000);
    if ((opts.speakVoice ?? true) && this.enabled && a.clips.length && typeof Audio !== 'undefined') {
      this.cb.onDuckAudio?.(true);
      this.play(a, a.clips.map((url) => {
        const el = new Audio(url);
        el.preload = 'auto';
        el.volume = Math.max(0, Math.min(1, this.voiceVolume));
        return el;
      }), 0);
    }
    return true;
  }

  cancel(): void {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    this.stopVoice();
    if (this.activeAnnouncement) {
      const prev = this.activeAnnouncement;
      this.activeAnnouncement = null;
      this.cb.onDuckAudio?.(false);
      this.cb.onAnnouncementEnd?.(prev);
    }
  }

  private play(a: HostAnnouncement, clips: HTMLAudioElement[], n: number): void {
    const el = clips[n];
    const stop = () => {
      this.voice = null;
      this.cb.onDuckAudio?.(false);
      this.scheduleClear(a, 1400);
    };
    if (!el) { stop(); return; }
    this.voice = el;
    el.onended = () => { this.gapTimer = setTimeout(() => this.play(a, clips, n + 1), CLIP_GAP_MS); };
    el.onerror = stop;
    void el.play().catch(() => { if (this.voice === el) stop(); });
  }

  private stopVoice(): void {
    if (this.gapTimer) clearTimeout(this.gapTimer);
    this.gapTimer = null;
    if (this.voice) {
      this.voice.onended = this.voice.onerror = null;
      this.voice.pause();
      this.voice = null;
    }
  }

  private scheduleClear(a: HostAnnouncement, ms: number): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      if (this.activeAnnouncement?.id !== a.id) return;
      this.stopVoice();
      this.cb.onDuckAudio?.(false);
      this.activeAnnouncement = null;
      this.hideTimer = null;
      this.cb.onAnnouncementEnd?.(a);
    }, ms);
  }
}

// ── Device-voice helpers ─────────────────────────────────────────────────────
// Not used by the host, which only plays recordings. Kept because they are exported and covered by tests.

export function prepareBroadcastSpeech(text: string): string {
  let out = text;
  for (const [pattern, spoken] of ARIA_PRONUNCIATIONS) out = out.replace(pattern, spoken);
  return out
    .replace(/\bOp\.\s*(\d+)/g, 'Opus $1')
    .replace(/\bK\.\s*(\d+)/g, 'Kerkel $1')
    .replace(/\bBWV\s*(\d+)/g, 'B W V $1')
    .replace(/\bNo\.\s*(\d+)/g, 'Number $1')
    .replace(/—/g, ', — ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function selectConsistentBroadcastVoice(
  voices: readonly SpeechSynthesisVoice[],
  preferredUri?: string | null,
): SpeechSynthesisVoice | null {
  const exact = preferredUri ? voices.find((v) => v.voiceURI === preferredUri) : undefined;
  if (exact) return exact;
  const score = (v: SpeechSynthesisVoice): number => {
    const lang = (v.lang || '').toLowerCase().replace('_', '-');
    if (!lang.startsWith('en')) return -1000;
    if (/\b(ryan|george|daniel|oliver|arthur|david|mark|guy|christopher|andrew|brian|eric|roger|steffan|liam|connor|william|thomas|james|male)\b/i.test(v.name)) return -500;
    let n = lang === 'en-gb' ? 90 : lang === 'en-ie' ? 75 : lang === 'en-au' || lang === 'en-nz' ? 62 : lang === 'en-za' || lang === 'en-ca' ? 45 : 20;
    if (/(Sonia|Libby|Maisie|Google UK English Female|Serena|Kate|Martha|Stephanie|Fiona|Moira|Hazel|Susan|Natasha|Clara|Emma|Emily)/i.test(v.name)) n += 80;
    if (/(Natural|Online|Neural|Premium|Enhanced)/i.test(v.name)) n += 45;
    if (/(Female|Woman)/i.test(v.name)) n += 25;
    if (/(Zira|Samantha|Jenny|Aria|Ava)/i.test(v.name)) n += 15;
    return n;
  };
  return [...voices].sort((a, b) => score(b) - score(a))[0] ?? null;
}
