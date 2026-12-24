// Who has something to play, and when: the tune's notes by chair, so the director never goes tight on a player who is
// laying out and the cast knows who is waiting for their part. Pure (tests/clubParts.test.ts).

import type { OpusNoteEvent, OpusRigId } from '../../opus/types';

interface Part { at: number[]; /** the latest note end among the notes up to and including this one */ endMax: number[] }

export class TuneParts {
  private readonly by = new Map<OpusRigId, Part>();

  constructor(events: readonly OpusNoteEvent[]) {
    const lists = new Map<OpusRigId, OpusNoteEvent[]>();
    for (const e of events) { let l = lists.get(e.rig); if (!l) lists.set(e.rig, (l = [])); l.push(e); }
    for (const [rig, l] of lists) {
      l.sort((a, b) => a.at - b.at);
      const at: number[] = [], endMax: number[] = []; let m = -Infinity;
      for (const e of l) { at.push(e.at); m = Math.max(m, e.at + Math.max(0.05, e.holdSec || 0.25)); endMax.push(m); }
      this.by.set(rig, { at, endMax });
    }
  }

  /** notes of this chair that start at or before t */
  private upTo(p: Part, t: number): number {
    let lo = 0, hi = p.at.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (p.at[mid] <= t) lo = mid + 1; else hi = mid; }
    return lo;
  }

  /** Does this chair sound at any moment from t0 to t1? */
  sounds(rig: OpusRigId, t0: number, t1: number): boolean {
    const p = this.by.get(rig); if (!p) return false;
    const n = this.upTo(p, t1);
    return n > 0 && p.endMax[n - 1] >= t0;
  }

  soundsAny(rigs: readonly OpusRigId[], t0: number, t1: number): boolean {
    for (const r of rigs) if (this.sounds(r, t0, t1)) return true;
    return false;
  }

  /** Seconds from t to this chair's next note start (Infinity when it has none left). */
  nextIn(rig: OpusRigId, t: number): number {
    const p = this.by.get(rig); if (!p) return Infinity;
    const n = this.upTo(p, t);
    return n < p.at.length ? p.at[n] - t : Infinity;
  }

  /** How many notes this chair starts from t0 to t1. */
  onsets(rig: OpusRigId, t0: number, t1: number): number {
    const p = this.by.get(rig); if (!p) return 0;
    return this.upTo(p, t1) - this.upTo(p, t0 - 1e-9);
  }
}

/** A player is on camera only while they have a part: something sounding from just before now to a few seconds on. */
export const ON_CAMERA = { back: 0.8, ahead: 3.2 };
/** A player rests (lowers the horn, listens, moves with the band) once their last note is this far behind and the next this far ahead. */
export const AT_REST = { back: 1.4, ahead: 1.9 };
