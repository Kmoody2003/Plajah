// Sparse physical events are replayed only when the playhead crosses them.
// Restoring the live session always applies the entire race, even after a seek.
export class RaceEvents {
  private entries: {t: number; apply: () => void}[] = [];
  private resets = new Map<object, () => void>();
  private cursor = 0;
  add(t: number, target: object, reset: () => void, apply: () => void): void {
    if (!this.resets.has(target)) this.resets.set(target, reset);
    this.entries.push({t,apply});
    this.cursor = this.entries.length;
  }
  seek(t: number): void {
    if (this.cursor && this.entries[this.cursor-1].t > t) {
      for (const reset of this.resets.values()) reset();
      this.cursor = 0;
    }
    while (this.cursor < this.entries.length && this.entries[this.cursor].t <= t)
      this.entries[this.cursor++].apply();
  }
  clear(): void { this.entries.length = this.cursor = 0; this.resets.clear(); }
}
