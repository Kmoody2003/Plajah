// Pulse 8.3 — Play the song's samples (sung phrases, designed FX) inside one phrase render.
//
// The samples are buffers, not instrument voices: a few BufferSource nodes per phrase, which costs
// next to nothing next to the stems. A sample that crosses the phrase line is cut there with a 4 ms
// fade and picked up by the next phrase at the same point with a 4 ms fade-in, so the two renders
// cross-fade over identical audio. Stutter edits repeat the phrase's first slice on the grid
// (16ths, then 32nds), which a player can't do live. Buffers are fetched and decoded once per
// session and shared by every phrase (AudioBuffers don't belong to a context).

import { sampleLibrary, sampleUrl, type SampleEntry } from './samples';

export interface PulseSampleEvent {
  /** Absolute beat where the sample's onset lands. */
  beat: number;
  id: string;
  /** Playback rate (pitch and time move together: 2^(semis/12) for a free phrase). */
  rate: number;
  gain: number;
  pan?: number;
  bus: 'vox' | 'fx';
  /** Seconds into the file to start from (after its onset): trims a riser so it ends on the drop. */
  skipSec?: number;
  /** Stop (with a short fade) at this beat. */
  untilBeat?: number;
  reverse?: boolean;
  /** Repeat the first `div` beats `count` times, accelerating to half `div` for the second half. */
  stutter?: { count: number; div: number };
  verb?: number;
  delay?: number;
  /** Why it is here (lab, credits). */
  why?: string;
}

const cache = new Map<string, Promise<AudioBuffer | null>>();
const reversed = new WeakMap<AudioBuffer, AudioBuffer>();

function load(ctx: BaseAudioContext, url: string): Promise<AudioBuffer | null> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((ab) => ctx.decodeAudioData(ab))
      .catch((e) => { console.warn('[pulse] sample load failed', url, e); return null; });
    cache.set(url, p);
  }
  return p;
}

function reverseOf(buf: AudioBuffer): AudioBuffer {
  let r = reversed.get(buf);
  if (!r) {
    r = new AudioBuffer({ numberOfChannels: buf.numberOfChannels, length: buf.length, sampleRate: buf.sampleRate });
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = r.getChannelData(c);
      for (let i = 0, n = src.length; i < n; i++) dst[i] = src[n - 1 - i];
    }
    reversed.set(buf, r);
  }
  return r;
}

export interface SampleRenderCtx {
  off: BaseAudioContext;
  events: PulseSampleEvent[];
  b0: number;
  b1: number;
  spb: number;
  /** Phrase-relative seconds of an absolute beat. */
  at: (beat: number) => number;
  voxBus: AudioNode;
  fxBus: AudioNode;
  verbIn: AudioNode;
  delayIn: AudioNode;
  send: (from: AudioNode, to: AudioNode, amt: number) => void;
  /** Last time (s) the phrase render can hold. */
  endSec: number;
}

const FADE = 0.004;

/** Schedule every sample sounding in [b0, b1). Returns the kinds used (for the phrase stats). */
export async function scheduleSamples(c: SampleRenderCtx): Promise<string[]> {
  const lib = sampleLibrary();
  if (!lib || !c.events.length) return [];
  const byId = new Map(lib.entries.map((e) => [e.id, e]));
  const used: string[] = [];
  const jobs: Array<Promise<void>> = [];

  for (const ev of c.events) {
    const entry: SampleEntry | undefined = byId.get(ev.id);
    if (!entry) continue;
    // Rough span check before loading: the sample's length in beats at this rate.
    const lenBeats = (entry.lengthSec - entry.onsetSec - (ev.skipSec ?? 0)) / ev.rate / c.spb;
    const span = ev.stutter ? ev.stutter.count * ev.stutter.div + lenBeats : lenBeats;
    const end = Math.min(ev.untilBeat ?? Infinity, ev.beat + span);
    if (ev.beat >= c.b1 || end <= c.b0) continue;
    jobs.push(load(c.off, sampleUrl(lib, entry)).then((buf) => {
      if (!buf) return;
      const src0 = ev.reverse ? reverseOf(buf) : buf;
      const bus = ev.bus === 'vox' ? c.voxBus : c.fxBus;
      const out = c.off.createGain();
      out.gain.value = ev.gain;
      let node: AudioNode = out;
      if (ev.pan) {
        const p = c.off.createStereoPanner();
        p.pan.value = ev.pan;
        out.connect(p);
        node = p;
      }
      node.connect(bus);
      if (ev.verb) c.send(node, c.verbIn, ev.verb);
      if (ev.delay) c.send(node, c.delayIn, ev.delay);

      const play = (beat: number, offsetSec: number, durSec: number | null, gain: number) => {
        // The piece of this play that falls inside the phrase.
        const startBeat = Math.max(beat, c.b0);
        const into = (startBeat - beat) * c.spb * ev.rate;
        const tStart = c.at(startBeat);
        const fullSec = durSec ?? (src0.duration - offsetSec) / ev.rate;
        const tEndAbs = c.at(beat) + fullSec; // phrase-relative end of the whole play
        const cutAtLine = (end > c.b1 && (ev.untilBeat === undefined || ev.untilBeat > c.b1)) || tEndAbs > c.at(c.b1) + FADE;
        let tEnd = Math.min(tEndAbs, ev.untilBeat !== undefined ? c.at(Math.min(ev.untilBeat, c.b1)) : tEndAbs);
        if (cutAtLine) tEnd = Math.min(tEnd, c.at(c.b1) + FADE);
        tEnd = Math.min(tEnd, c.endSec);
        if (tEnd <= tStart + 0.002) return;
        const s = c.off.createBufferSource();
        s.buffer = src0;
        s.playbackRate.value = ev.rate;
        const g = c.off.createGain();
        const fadeIn = beat < c.b0 ? FADE : 0.002;
        g.gain.setValueAtTime(0, tStart);
        g.gain.linearRampToValueAtTime(gain, tStart + fadeIn);
        g.gain.setValueAtTime(gain, Math.max(tStart + fadeIn, tEnd - FADE));
        g.gain.linearRampToValueAtTime(0, tEnd);
        s.connect(g).connect(out);
        s.start(tStart, Math.max(0, offsetSec + into));
        s.stop(tEnd + 0.01);
      };

      const onset = (ev.reverse ? Math.max(0, src0.duration - entry.lengthSec) : entry.onsetSec) + (ev.skipSec ?? 0);
      if (ev.stutter) {
        // Beat-repeat: the first slice on the grid, the second half twice as fast, rising in level.
        const { count, div } = ev.stutter;
        let b = ev.beat;
        for (let i = 0; i < count; i++) {
          const d = i < count / 2 ? div : div / 2;
          if (b >= c.b0 - d && b < c.b1) play(b, onset, d * c.spb * 0.86, ev.gain * (0.55 + 0.45 * (i / Math.max(1, count - 1))) / ev.gain);
          b += d;
        }
        if (b < c.b1 && (ev.untilBeat === undefined || b < ev.untilBeat)) play(b, onset, null, 1);
      } else {
        play(ev.beat, onset, null, 1);
      }
      used.push(entry.kind);
    }));
  }
  await Promise.all(jobs);
  return [...new Set(used)];
}
