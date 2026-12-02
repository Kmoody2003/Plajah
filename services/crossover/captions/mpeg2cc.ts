// Closed captions INSIDE an MPEG-2 video elementary stream — what broadcast actually carries.
//
// Two carriages, both picture-level user data (start code 0x000001B2):
//   • A/53 "GA94" (ATSC A/53 Part 4, SCTE 20/21 successor): one cc_data() per picture with CEA-608
//     (CC1–CC4) and CEA-708 (DTVCC) triples. Read by ATSC/DVB receivers, playout servers, XDCAM
//     MXF ingest, ffmpeg, Resolve, Premiere, VLC… Used for TS, MXF and program-stream deliverables.
//   • DVD line 21 ("CC" 0x01 0xF8): one block per GOP after the GOP header, two 608 pairs per frame
//     (field 1 = CC1/CC2, field 2 = CC3/CC4). What DVD players feed to the TV's caption decoder.
//
// The bundled ffmpeg can't attach captions to frames it encodes (no injector filter), so the encoder
// writes a plain elementary stream and this module rewrites it: no re-encode, no generation loss.
// It is a streaming transform (push chunks in, get chunks out) so multi-GB programmes never sit in
// memory; it buffers one GOP at a time because DVD data needs the GOP's frame count up front, and
// A/53 data must follow DISPLAY order (pictures are coded I P B B…; temporal_reference fixes that).
// Any caption user data already in the stream is dropped, so re-embedding replaces, never doubles.

import { buildCcFrames, type CcFrames, type MccOptions } from './mcc';
import { decode608, type PairEvent } from './cea608';
import { decode708, type TripleEvent } from './cea708';
import { FRAME_RATES, frameToSec, type FrameRate } from './timecode';
import type { CaptionCue } from './model';

export type CcCarriage = 'a53' | 'dvd';

/** MPEG-2 frame_rate_code → our rate table (drop-frame for the NTSC family, the broadcast default). */
export function rateFromCode(code: number): FrameRate | null {
  const id = ({ 1: '23.976', 2: '24', 3: '25', 4: '29.97df', 5: '30', 6: '50', 7: '59.94df', 8: '60' } as Record<number, string>)[code];
  return id ? FRAME_RATES.find((r) => r.id === id)! : null;
}

/** One A/53 cc_data user-data unit: exactly rate.ccCount triples, padded with DTVCC fillers. */
export function a53UserData(triples: number[], ccCount: number): Uint8Array {
  const n = Math.min(31, ccCount);
  const out = new Uint8Array(4 + 4 + 3 + n * 3 + 1);
  out.set([0, 0, 1, 0xb2, 0x47, 0x41, 0x39, 0x34, 0x03, 0x40 | n, 0xff]);  // 'GA94', type 3, process_cc_data, em_data
  let o = 11;
  for (let i = 0; i < n; i++) {
    if (i * 3 + 2 < triples.length) out.set([triples[i * 3], triples[i * 3 + 1], triples[i * 3 + 2]], o);
    else out.set([0xfa, 0x00, 0x00], o);   // cc_valid = 0 filler
    o += 3;
  }
  out[o] = 0xff;                                                                 // marker_bits
  return out;
}

/** One DVD caption block covering `pairs` (per frame: field 1 pair, field 2 pair) for a GOP. */
export function dvdUserData(pairs: [number, number, number, number][]): Uint8Array {
  const n = Math.min(31, pairs.length);
  const out = new Uint8Array(4 + 5 + n * 6);
  out.set([0, 0, 1, 0xb2, 0x43, 0x43, 0x01, 0xf8, 0x80 | (n << 1)]);            // odd field first, block count
  let o = 9;
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = pairs[i];
    out.set([0xff, a, b, 0xfe, c, d], o);
    o += 6;
  }
  return out;
}

/** Pull the field 1 / field 2 608 pairs out of a frame's cc_data triples (0x80 0x80 = null). */
export function pairsFromTriples(t: number[]): [number, number, number, number] {
  let f1: [number, number] = [0x80, 0x80], f2: [number, number] = [0x80, 0x80];
  let got1 = false, got2 = false;
  for (let i = 0; i + 2 < t.length; i += 3) {
    if (t[i] === 0xfc && !got1) { f1 = [t[i + 1], t[i + 2]]; got1 = true; }
    else if (t[i] === 0xfd && !got2) { f2 = [t[i + 1], t[i + 2]]; got2 = true; }
  }
  return [f1[0], f1[1], f2[0], f2[1]];
}

const isCaptionUserData = (u: Uint8Array) =>
  u[3] === 0xb2 && u.length >= 9 && ((u[4] === 0x47 && u[5] === 0x41 && u[6] === 0x39 && u[7] === 0x34) || (u[4] === 0x43 && u[5] === 0x43 && u[6] === 0x01 && u[7] === 0xf8));

export interface InserterStats {
  rate: FrameRate | null;
  pictures: number;
  gops: number;
  /** Pictures that got caption data (= pictures for A/53; DVD counts frames covered). */
  captioned: number;
  replacedExisting: number;
}

/**
 * Streaming rewriter. `ccFor(rate)` is called once, when the sequence header tells us the stream's
 * frame rate, and returns the cc_data triples for a display-order frame index.
 */
export class Mpeg2CcInserter {
  private tail: Uint8Array = new Uint8Array(0);
  private gop: Uint8Array[] = [];
  private gopPictures = 0;
  private displayBase = 0;
  private triplesAt: ((f: number) => number[]) | null = null;
  readonly stats: InserterStats = { rate: null, pictures: 0, gops: 0, captioned: 0, replacedExisting: 0 };

  constructor(private carriage: CcCarriage, private ccFor: (rate: FrameRate) => (frame: number) => number[]) {}

  /** Feed bytes; returns whatever can already be written out. */
  push(chunk: Uint8Array): Uint8Array[] {
    const buf = new Uint8Array(this.tail.length + chunk.length);
    buf.set(this.tail); buf.set(chunk, this.tail.length);
    const out: Uint8Array[] = [];
    // Start codes: 00 00 01 xx. Units run from one start code to the next.
    let start = -1;
    for (let i = 0; i + 3 < buf.length; i++) {
      if (buf[i + 2] > 1) { i += 2; continue; }          // fast skip: no start code can end here
      if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1) {
        if (start < 0) { if (i > 0) out.push(buf.subarray(0, i)); }   // leading junk passes through
        else this.unit(buf.subarray(start, i), out);
        start = i;
        i += 2;
      }
    }
    this.tail = start < 0 ? buf : buf.subarray(start);
    // A file with no start codes at all: don't hoard it.
    if (start < 0 && this.tail.length > 1 << 20) { out.push(this.tail.subarray(0, this.tail.length - 3)); this.tail = this.tail.subarray(this.tail.length - 3); }
    return out;
  }

  end(): Uint8Array[] {
    const out: Uint8Array[] = [];
    if (this.tail.length) {
      if (this.tail[0] === 0 && this.tail[1] === 0 && this.tail[2] === 1) this.unit(this.tail, out);
      else out.push(this.tail);
    }
    this.tail = new Uint8Array(0);
    this.flushGop(out);
    return out;
  }

  private unit(u: Uint8Array, out: Uint8Array[]) {
    const code = u[3];
    if (code === 0xb3) {                                   // sequence header: rate, and a GOP boundary
      this.flushGop(out);
      const rate = rateFromCode(u[7] & 0x0f);
      if (rate && !this.triplesAt) { this.stats.rate = rate; this.triplesAt = this.ccFor(rate); }
    } else if (code === 0xb8) {                            // GOP header
      this.flushGop(out);
    } else if (code === 0xb7) {                            // sequence end
      this.flushGop(out);
      out.push(u);
      return;
    }
    if (isCaptionUserData(u)) { this.stats.replacedExisting++; return; }
    if (code === 0x00) this.gopPictures++;
    this.gop.push(u);
    // No GOP headers and no sequence headers (unusual): don't let a GOP grow without bound.
    if (this.gopPictures > 300 && code === 0x00) { const last = this.gop.pop()!; this.gopPictures--; this.flushGop(out); this.gop.push(last); this.gopPictures = 1; }
  }

  private flushGop(out: Uint8Array[]) {
    if (!this.gop.length) return;
    const n = this.gopPictures;
    const base = this.displayBase;
    const cc = this.triplesAt;
    if (!cc || !n) { out.push(...this.gop); }
    else if (this.carriage === 'dvd') {
      // After the GOP header (or before the first picture when the GOP has no header).
      const at = this.gop.findIndex((u) => u[3] === 0xb8);
      const insertAt = at >= 0 ? this.gop.findIndex((u, i) => i > at && u[3] !== 0xb5) : this.gop.findIndex((u) => u[3] === 0x00);
      const pairs: [number, number, number, number][] = [];
      for (let f = 0; f < n; f++) pairs.push(pairsFromTriples(cc(base + f)));
      const ud = dvdUserData(pairs);
      for (let i = 0; i < this.gop.length; i++) { if (i === insertAt) out.push(ud); out.push(this.gop[i]); }
      if (insertAt < 0) out.push(ud);
      this.stats.captioned += Math.min(31, n);
    } else {
      const ccCount = this.stats.rate!.ccCount;
      let pending: number | null = null;                   // display index waiting for its first slice
      for (const u of this.gop) {
        const code = u[3];
        if (code === 0x00) {
          const tr = (u[4] << 2) | (u[5] >> 6);            // temporal_reference, 10 bits
          pending = base + tr;
        } else if (pending !== null && code >= 0x01 && code <= 0xaf) {
          // After the picture header + its extensions, before the first slice: where A/53 says.
          out.push(a53UserData(cc(pending), ccCount));
          this.stats.captioned++;
          pending = null;
        }
        out.push(u);
      }
    }
    this.stats.pictures += n;
    if (n) this.stats.gops++;
    this.displayBase += n;
    this.gop = [];
    this.gopPictures = 0;
  }
}

/** Captions → the frame source the inserter wants, at whatever rate the stream turns out to be. */
export function ccSourceFor(cues: CaptionCue[], opts: Omit<MccOptions, 'rateId'> = {}) {
  let made: CcFrames | null = null;
  return {
    ccFor: (rate: FrameRate) => { made = buildCcFrames(cues, { ...opts, rateId: rate.id }); return made.triplesAt; },
    get result() { return made; },
  };
}

/** Whole-buffer convenience (tests, the in-browser pack). */
export function insertCaptionsIntoEs(es: Uint8Array, cues: CaptionCue[], carriage: CcCarriage, opts: Omit<MccOptions, 'rateId'> = {}) {
  const src = ccSourceFor(cues, opts);
  const ins = new Mpeg2CcInserter(carriage, src.ccFor);
  const parts = [...ins.push(es), ...ins.end()];
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return { bytes: out, stats: ins.stats, cc: src.result as CcFrames | null };
}

// ── Read-back ───────────────────────────────────────────────────────────────
// Pulls caption user data back out of an MPEG-2 elementary stream (ours or anyone's), in display
// order, and runs it through the same 608 / 708 decoders the sidecar formats use. This is how the
// app checks every embedded file it writes before calling it done.

export interface EsCaptions {
  rate: FrameRate | null;
  carriage: CcCarriage | null;
  pictures: number;
  /** Pictures (A/53) or frames (DVD) that carried caption data. */
  carried: number;
  cues608: CaptionCue[];
  cues708: CaptionCue[];
  warnings: string[];
}

export class Mpeg2CcReader {
  private tail: Uint8Array = new Uint8Array(0);
  private displayBase = 0;
  private gopPictures = 0;
  private pendingTr: number | null = null;
  private dvdPending: number[][] = [];
  private rate: FrameRate | null = null;
  private carriage: CcCarriage | null = null;
  private pictures = 0;
  private carried = 0;
  /** display frame → triples */
  private frames = new Map<number, number[]>();

  push(chunk: Uint8Array) {
    const buf = new Uint8Array(this.tail.length + chunk.length);
    buf.set(this.tail); buf.set(chunk, this.tail.length);
    let start = -1;
    for (let i = 0; i + 3 < buf.length; i++) {
      if (buf[i + 2] > 1) { i += 2; continue; }
      if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1) {
        if (start >= 0) this.unit(buf.subarray(start, i));
        start = i;
        i += 2;
      }
    }
    this.tail = start < 0 ? buf.subarray(Math.max(0, buf.length - 3)) : buf.subarray(start);
  }

  private gopEnd() {
    // DVD blocks cover the GOP's frames in display order from the GOP's first frame.
    for (const block of this.dvdPending) {
      for (let k = 0; k < block.length / 4; k++) {
        const f = this.displayBase + k;
        this.frames.set(f, [0xfc, block[k * 4], block[k * 4 + 1], 0xfd, block[k * 4 + 2], block[k * 4 + 3]]);
        this.carried++;
      }
    }
    this.dvdPending = [];
    this.displayBase += this.gopPictures;
    this.gopPictures = 0;
  }

  private unit(u: Uint8Array) {
    const code = u[3];
    if (code === 0xb3) {
      this.gopEnd();
      this.rate ??= rateFromCode(u[7] & 0x0f);
    } else if (code === 0xb8) {
      this.gopEnd();
    } else if (code === 0x00) {
      this.pictures++;
      this.gopPictures++;
      this.pendingTr = (u[4] << 2) | (u[5] >> 6);
    } else if (code === 0xb2 && u.length >= 11 && u[4] === 0x47 && u[5] === 0x41 && u[6] === 0x39 && u[7] === 0x34 && u[8] === 0x03) {
      this.carriage ??= 'a53';
      if (!(u[9] & 0x40) || this.pendingTr === null) return;
      const n = u[9] & 0x1f;
      const t: number[] = [];
      for (let k = 0; k < n && 11 + k * 3 + 2 < u.length; k++) t.push(u[11 + k * 3], u[12 + k * 3], u[13 + k * 3]);
      this.frames.set(this.displayBase + this.pendingTr, t);
      this.carried++;
    } else if (code === 0xb2 && u.length >= 9 && u[4] === 0x43 && u[5] === 0x43 && u[6] === 0x01 && u[7] === 0xf8) {
      this.carriage ??= 'dvd';
      const n = (u[8] >> 1) & 0x1f;
      const block: number[] = [];
      for (let k = 0; k < n && 9 + k * 6 + 5 < u.length; k++) {
        const o = 9 + k * 6;
        // Field order inside the pair follows the marker's low bit (1 = odd field = CC1/CC2).
        const odd1 = u[o] & 1;
        const p1 = [u[o + 1], u[o + 2]], p2 = [u[o + 4], u[o + 5]];
        block.push(...(odd1 ? [...p1, ...p2] : [...p2, ...p1]));
      }
      this.dvdPending.push(block);
    }
  }

  end(channel: 1 | 2 = 1): EsCaptions {
    if (this.tail.length >= 4 && this.tail[0] === 0 && this.tail[1] === 0 && this.tail[2] === 1) this.unit(this.tail);
    this.gopEnd();
    const rate = this.rate ?? FRAME_RATES[3];
    const pairs: PairEvent[] = [];
    const triples: TripleEvent[] = [];
    const keys = [...this.frames.keys()].sort((a, b) => a - b);
    for (const f of keys) {
      const sec = frameToSec(f, rate);
      const t = this.frames.get(f)!;
      for (let i = 0; i + 2 < t.length; i += 3) {
        const flags = t[i];
        if (!(flags & 0x04)) continue;
        const type = flags & 0x03;
        if (type === 0) pairs.push({ sec, b1: t[i + 1], b2: t[i + 2] });
        else if (type >= 2) triples.push({ sec, ccType: type, b1: t[i + 1], b2: t[i + 2] });
      }
    }
    const d608 = decode608(pairs, channel === 2 ? 1 : 0);
    const d708 = decode708(triples);
    const warnings = [...d608.warnings, ...d708.warnings];
    if (!this.carriage) warnings.push('No closed captions found in the video stream.');
    return { rate: this.rate, carriage: this.carriage, pictures: this.pictures, carried: this.carried, cues608: d608.cues, cues708: d708.cues, warnings };
  }
}

export function readCaptionsFromEs(es: Uint8Array, channel: 1 | 2 = 1): EsCaptions {
  const r = new Mpeg2CcReader();
  r.push(es);
  return r.end(channel);
}
