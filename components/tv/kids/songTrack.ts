// The recorded songs and background beds. A song that cannot be played falls back to the synth tune.
import type { Beat } from '../../../services/kids/types';
import { SONG_TIMINGS } from '../../../services/kids/songTimings';
import { fadeVolume, tempoOf, timingFromLines, type TakeTiming } from '../../../services/kids/songSync';
import { BEDS, pickTake } from '../../../services/kids/songTakes';

type SongBeat = Extract<Beat, { k: 'song' }>;

export class SongTrack {
  private el: HTMLAudioElement | null = null;
  private take: TakeTiming | null = null;
  private at = -1;          // beat index the take was picked for
  private stalled = 0;
  private last = -1;
  private tempo = 0;
  private written = new WeakMap<SongBeat, TakeTiming>();
  private muted = false;

  setMuted(muted: boolean) { this.muted = muted; if (this.el) this.el.muted = muted; }

  get recorded() { return !!this.take; }
  get over() { return !!this.el && !!this.take && (this.el.ended || this.el.currentTime >= this.take.seconds); }

  /** pick one of the saved takes for this beat; asking again for the same beat keeps the same take */
  load(index: number, b: SongBeat) {
    if (this.at === index) return;
    this.unload();
    this.at = index;
    const pick = b.song ? pickTake(b.song) : null;
    if (!pick) return;
    this.take = SONG_TIMINGS[pick.clip];
    this.tempo = tempoOf(this.take, b.bpm);
    this.el = new Audio(pick.file);
    this.el.preload = 'auto';
    this.el.muted = this.muted;
  }

  play(from: number) {
    if (!this.el) return;
    if (from > 0) this.el.currentTime = from;
    this.stalled = 0;
    const el = this.el;
    void el.play().catch(() => { if (this.el === el) this.drop(); });
  }

  /** where the recording is; null once it has been given up on (missing file, blocked, or stuck loading) */
  time(dt: number): number | null {
    if (!this.el || this.el.error) { this.drop(); return null; }
    const now = this.el.currentTime;
    this.stalled = now === this.last && !this.el.ended ? this.stalled + dt : 0;
    this.last = now;
    if (this.take) this.el.volume = fadeVolume(this.take, now);
    if (this.stalled > 5) { this.drop(); return null; }
    return now;
  }

  timing(b: SongBeat): TakeTiming {
    if (this.take) return this.take;
    let t = this.written.get(b);
    if (!t) this.written.set(b, (t = timingFromLines(b.lines, b.bpm)));
    return t;
  }

  bpm(b: SongBeat) { return this.take ? this.tempo : b.bpm; }
  pause() { this.el?.pause(); }
  private drop() { this.el?.pause(); this.el = null; this.take = null; }
  unload() { this.drop(); this.at = -1; this.last = -1; this.stalled = 0; }
}

/** one quiet looping bed under the talking; songs play without it */
export class BedTrack {
  private el: HTMLAudioElement | null = null;
  private name = '';
  private muted = false;

  setMuted(muted: boolean) { this.muted = muted; if (this.el) this.el.muted = muted; }

  play(name: keyof typeof BEDS, volume: number) {
    if (this.name !== name) {
      this.el?.pause();
      this.name = name;
      this.el = new Audio(`/kids/beds/${name}.mp3`);
      this.el.loop = true;
      this.el.muted = this.muted;
    }
    if (!this.el) return;
    this.el.volume = volume;
    void this.el.play().catch(() => {});      // silence is fine; the show goes on
  }

  pause() { this.el?.pause(); }
}
