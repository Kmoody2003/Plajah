// playkit/world/pjworld/ranges.ts
//
// Space inside a fixed buffer for pieces that come and go (a streamed world's pages). First fit, lowest address first; freed neighbours join up.
// No three.js here.

export class Ranges {
  /** free runs as [start, length], sorted by start, never touching */
  private free: [number, number][];
  private usedCount = 0;

  constructor(readonly capacity: number) { this.free = capacity > 0 ? [[0, capacity]] : []; }

  get used(): number { return this.usedCount; }
  /** one past the highest taken index (0 when empty): lets GPU culling skip freed tail space */
  get high(): number {
    if (this.usedCount === 0) return 0;
    const last = this.free[this.free.length - 1];
    return last && last[0] + last[1] === this.capacity ? last[0] : this.capacity;
  }
  /** the longest run that can still be taken */
  get largest(): number { let m = 0; for (const f of this.free) if (f[1] > m) m = f[1]; return m; }

  /** start of a run of `n`, or -1 when no free run is long enough. A run of 0 takes nothing and starts at 0. */
  take(n: number): number {
    if (n <= 0) return 0;
    for (let i = 0; i < this.free.length; i++) {
      const f = this.free[i];
      if (f[1] < n) continue;
      const at = f[0];
      if (f[1] === n) this.free.splice(i, 1); else { f[0] += n; f[1] -= n; }
      this.usedCount += n; return at;
    }
    return -1;
  }

  give(start: number, n: number): void {
    if (n <= 0) return;
    let i = 0; while (i < this.free.length && this.free[i][0] < start) i++;
    const before = this.free[i - 1], after = this.free[i];
    if ((before && before[0] + before[1] > start) || (after && start + n > after[0]) || start < 0 || start + n > this.capacity) throw new Error(`Ranges: ${start}+${n} is not a taken run`);
    const joinsBefore = before && before[0] + before[1] === start, joinsAfter = after && start + n === after[0];
    if (joinsBefore && joinsAfter) { before[1] += n + after[1]; this.free.splice(i, 1); }
    else if (joinsBefore) before[1] += n;
    else if (joinsAfter) { after[0] = start; after[1] += n; }
    else this.free.splice(i, 0, [start, n]);
    this.usedCount -= n;
  }
}
