// Pulse 8.3 — Dual-Element Web Audio File Deck Player.
//
// Streams local audio files (blob: URLs from browser folder/file picker or localhost HTTP Range
// stream URLs) directly into `DjDeckMixer.fileBus` -> `master` -> `analyser`.
// Uses two permanently bound HTMLAudioElements (Slot A & Slot B) so switching between audio files
// uses real equal-power crossfades and switching between live Pulse and audio files uses zero-click
// equal-power crossfades on `DjDeckMixer.liveBus` / `fileBus`.

import type { DjDeckMixer } from './djDeckMixer';
import { buildEqualPowerCurve, type FileDeckTrack } from './fileDeck';

interface AudioSlot {
  el: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  trackId: string | null;
  approachingFired: boolean;
}

export interface FileDeckPlayerCallbacks {
  onTimeUpdate?: (currentTime: number, duration: number, paused: boolean) => void;
  /** Fired once when remaining time reaches `crossfadeSec` so interleave/folder-only can fade early. */
  onApproachingEnd?: (trackId: string, remainingSec: number) => void;
  onEnded?: (trackId: string) => void;
  onError?: (trackId: string | null, message: string) => void;
}

export class PulseFileDeckPlayer {
  private readonly mixer: DjDeckMixer;
  private readonly callbacks: FileDeckPlayerCallbacks;
  private readonly slots: [AudioSlot, AudioSlot];
  private activeSlotIdx: 0 | 1 = 0;
  private crossfadeSec = 4;
  private fadeOutTimers: number[] = [];
  private disposed = false;

  constructor(mixer: DjDeckMixer, callbacks: FileDeckPlayerCallbacks = {}) {
    this.mixer = mixer;
    this.callbacks = callbacks;
    this.slots = [this.createSlot(0), this.createSlot(1)];
  }

  private createSlot(slotIndex: 0 | 1): AudioSlot {
    const el = document.createElement('audio');
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    const source = this.mixer.ctx.createMediaElementSource(el);
    const gain = this.mixer.ctx.createGain();
    gain.gain.value = slotIndex === 0 ? 1.0 : 0.0;
    source.connect(gain).connect(this.mixer.fileBus);

    const slot: AudioSlot = {
      el,
      source,
      gain,
      trackId: null,
      approachingFired: false,
    };

    el.addEventListener('timeupdate', () => {
      if (this.disposed || this.activeSlot !== slot) return;
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      const cur = Number.isFinite(el.currentTime) ? el.currentTime : 0;
      this.callbacks.onTimeUpdate?.(cur, dur, el.paused);
      if (
        !slot.approachingFired &&
        slot.trackId &&
        dur > Math.max(4, this.crossfadeSec + 1.5) &&
        !el.paused &&
        dur - cur <= this.crossfadeSec
      ) {
        slot.approachingFired = true;
        this.callbacks.onApproachingEnd?.(slot.trackId, Math.max(0.2, dur - cur));
      }
    });

    el.addEventListener('loadedmetadata', () => {
      if (this.disposed || this.activeSlot !== slot) return;
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      this.callbacks.onTimeUpdate?.(el.currentTime || 0, dur, el.paused);
    });

    el.addEventListener('ended', () => {
      if (this.disposed || this.activeSlot !== slot) return;
      if (slot.trackId && !slot.approachingFired) {
        this.callbacks.onEnded?.(slot.trackId);
      }
    });

    el.addEventListener('error', () => {
      if (this.disposed || this.activeSlot !== slot || !el.src) return;
      const code = el.error?.code;
      const msg =
        code === 4
          ? 'Unsupported or unreadable audio file.'
          : code === 2
            ? 'Could not load audio stream.'
            : 'Audio file playback error.';
      this.callbacks.onError?.(slot.trackId, msg);
    });

    return slot;
  }

  private get activeSlot(): AudioSlot {
    return this.slots[this.activeSlotIdx];
  }

  private get standbySlot(): AudioSlot {
    return this.slots[this.activeSlotIdx === 0 ? 1 : 0];
  }

  private scheduleSlotCleanup(el: HTMLAudioElement, delayMs: number): void {
    const id = window.setTimeout(() => {
      this.fadeOutTimers = this.fadeOutTimers.filter((t) => t !== id);
      if (!this.disposed) {
        try {
          el.pause();
        } catch {
          /* ignore */
        }
      }
    }, Math.max(60, Math.round(delayMs)));
    this.fadeOutTimers.push(id);
  }

  /** Play `track`, smoothly crossfading either from live Pulse or from the currently playing file. */
  async playTrack(
    track: FileDeckTrack,
    opts: { crossfadeSec: number; targetGain: number; startAtSec?: number } = { crossfadeSec: 4, targetGain: 0.92 },
  ): Promise<boolean> {
    if (this.disposed) return false;
    this.crossfadeSec = Math.max(0.5, opts.crossfadeSec);
    if (this.mixer.ctx.state === 'suspended') {
      await this.mixer.ctx.resume().catch(() => {});
    }

    const comingFromFile = this.mixer.fileDeckActive && !this.activeSlot.el.paused && Boolean(this.activeSlot.trackId);
    const outSlot = this.activeSlot;
    const inSlot = comingFromFile ? this.standbySlot : this.activeSlot;
    const nextSlotIdx: 0 | 1 = comingFromFile ? (this.activeSlotIdx === 0 ? 1 : 0) : this.activeSlotIdx;

    inSlot.trackId = track.id;
    inSlot.approachingFired = false;
    inSlot.el.src = track.url;
    inSlot.el.currentTime = Math.max(0, opts.startAtSec ?? 0);

    const now = this.mixer.ctx.currentTime + 0.015;
    const dur = Math.max(0.25, opts.crossfadeSec);

    if (comingFromFile) {
      inSlot.gain.gain.cancelScheduledValues(now);
      inSlot.gain.gain.setValueAtTime(0, now);
    } else {
      inSlot.gain.gain.cancelScheduledValues(now);
      inSlot.gain.gain.setValueAtTime(1, now);
      outSlot.gain.gain.cancelScheduledValues(now);
      if (outSlot !== inSlot) outSlot.gain.gain.setValueAtTime(0, now);
    }

    try {
      await inSlot.el.play();
    } catch (err) {
      this.callbacks.onError?.(track.id, String((err as Error)?.message ?? err));
      return false;
    }

    this.activeSlotIdx = nextSlotIdx;

    if (comingFromFile) {
      const fadeNow = this.mixer.ctx.currentTime + 0.015;
      try {
        outSlot.gain.gain.cancelScheduledValues(fadeNow);
        inSlot.gain.gain.cancelScheduledValues(fadeNow);
        outSlot.gain.gain.setValueCurveAtTime(buildEqualPowerCurve(outSlot.gain.gain.value, 0, 48), fadeNow, dur);
        inSlot.gain.gain.setValueCurveAtTime(buildEqualPowerCurve(0, 1, 48), fadeNow, dur);
      } catch {
        outSlot.gain.gain.setTargetAtTime(0, fadeNow, dur * 0.35);
        inSlot.gain.gain.setTargetAtTime(1, fadeNow, dur * 0.35);
      }
      this.mixer.setFileDeckGain(opts.targetGain);
      this.scheduleSlotCleanup(outSlot.el, dur * 1000 + 140);
    } else {
      this.mixer.crossfadeToFileDeck(dur, opts.targetGain);
    }

    const duration = Number.isFinite(inSlot.el.duration) ? inSlot.el.duration : 0;
    this.callbacks.onTimeUpdate?.(inSlot.el.currentTime || 0, duration, false);
    return true;
  }

  /** Crossfade smoothly back to live generative Pulse and pause the audio file once faded out. */
  returnToLive(crossfadeSec = this.crossfadeSec): void {
    if (this.disposed) return;
    const dur = Math.max(0.2, crossfadeSec);
    this.mixer.crossfadeToLivePulse(dur);
    const active = this.activeSlot;
    active.approachingFired = true;
    this.scheduleSlotCleanup(active.el, dur * 1000 + 140);
    this.callbacks.onTimeUpdate?.(active.el.currentTime || 0, Number.isFinite(active.el.duration) ? active.el.duration : 0, true);
  }

  pause(): void {
    if (this.disposed) return;
    this.activeSlot.el.pause();
    const dur = Number.isFinite(this.activeSlot.el.duration) ? this.activeSlot.el.duration : 0;
    this.callbacks.onTimeUpdate?.(this.activeSlot.el.currentTime || 0, dur, true);
  }

  async resume(): Promise<void> {
    if (this.disposed || !this.activeSlot.el.src) return;
    if (this.mixer.ctx.state === 'suspended') {
      await this.mixer.ctx.resume().catch(() => {});
    }
    await this.activeSlot.el.play().catch(() => {});
    const dur = Number.isFinite(this.activeSlot.el.duration) ? this.activeSlot.el.duration : 0;
    this.callbacks.onTimeUpdate?.(this.activeSlot.el.currentTime || 0, dur, this.activeSlot.el.paused);
  }

  seek(sec: number): void {
    if (this.disposed) return;
    const el = this.activeSlot.el;
    const dur = Number.isFinite(el.duration) ? el.duration : 0;
    if (dur <= 0) return;
    const next = Math.max(0, Math.min(dur - 0.1, sec));
    el.currentTime = next;
    // Allow approaching-end fade to re-trigger if the listener scrubbed earlier than the fade window.
    if (dur - next > this.crossfadeSec + 0.5) {
      this.activeSlot.approachingFired = false;
    }
    this.callbacks.onTimeUpdate?.(next, dur, el.paused);
  }

  setGain(gain: number): void {
    if (this.disposed) return;
    this.mixer.setFileDeckGain(gain);
  }

  setCrossfadeSec(sec: number): void {
    this.crossfadeSec = Math.max(0.5, Math.min(12, sec));
  }

  getPosition(): { currentTime: number; duration: number; paused: boolean } {
    const el = this.activeSlot.el;
    return {
      currentTime: Number.isFinite(el.currentTime) ? el.currentTime : 0,
      duration: Number.isFinite(el.duration) ? el.duration : 0,
      paused: el.paused,
    };
  }

  dispose(): void {
    this.disposed = true;
    for (const id of this.fadeOutTimers) clearTimeout(id);
    this.fadeOutTimers = [];
    for (const slot of this.slots) {
      try {
        slot.el.pause();
        slot.el.removeAttribute('src');
        slot.el.load();
        slot.source.disconnect();
        slot.gain.disconnect();
      } catch {
        /* ignore */
      }
    }
  }
}

/** Revoke blob: URLs safely for tracks removed from the deck. */
export function revokeTrackBlobUrls(tracks: FileDeckTrack[]): void {
  for (const t of tracks) {
    if (t.sourceKind === 'blob' && t.url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(t.url);
      } catch {
        /* ignore */
      }
    }
  }
}

/** Convert browser FileList / File[] (from folder picker or drag-and-drop) into `FileDeckTrack[]`. */
export function filesToDeckTracks(files: ArrayLike<File>, now = Date.now()): FileDeckTrack[] {
  const list: FileDeckTrack[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (!f) continue;
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const folderName = rel.includes('/') ? rel.split('/')[0] : undefined;
    const id = `blob:${now}:${i}:${f.size}:${f.name}`;
    list.push({
      id,
      title: f.name,
      filename: f.name,
      url: URL.createObjectURL(f),
      sourceKind: 'blob',
      sizeBytes: f.size,
      folderName,
      addedAt: now + i,
    });
  }
  return list;
}
