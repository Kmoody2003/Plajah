// Keyboard state read from queued, timestamped key events instead of whatever is down at the moment a frame looks.
//
// The game used to keep a plain Set of the keys that are down and look at it once a frame. During a stutter (a shader compile, a texture upload, a
// GC) the browser holds the key events back and delivers them all at once before the next frame: a quick tap (down and up inside the stall) left
// the set empty again before any frame looked, so the press was lost; a quick lift and re-press was lost the same way.
//
// FrameKeys is still a Set (every `keys.has(code)` in the game works as before), but:
//   - a key pressed since the last frame stays "down" for that frame even if it was already released: no press is lost;
//   - each key's events carry their timestamps (KeyboardEvent.timeStamp, the performance.now() clock), and `frac(code)` says how much of the
//     interval since the last frame the key was actually held, so a tap inside a 300 ms stall counts as the short tap it was, and a lift-and-repress
//     inside one frame shows as a partial lift, not as "held all along".
// The frame loop calls endFrame(now) once it has read input; the events it covered are then retired.
export class FrameKeys extends Set<string> {
  private fresh = new Set<string>();               // went down since the last frame
  private upLater = new Set<string>();             // went up since the last frame, but after going down in it: removed at endFrame
  private downAt = new Map<string, number>();      // held keys: when they went down
  private heldMs = new Map<string, number>();      // time each key was held in this frame's interval, for presses that have already ended
  private frameT0 = typeof performance !== 'undefined' ? performance.now() : 0;
  /** events seen since the last frame (diagnostics: how many a stall bunched up) */
  eventsThisFrame = 0;

  override add(code: string, t?: number): this {
    const at = t && t > 0 ? t : performance.now();
    this.eventsThisFrame++;
    this.fresh?.add(code);                         // (the Set constructor calls add before the fields exist)
    this.upLater?.delete(code);
    if (this.downAt && !this.downAt.has(code)) this.downAt.set(code, at);
    return super.add(code);
  }

  override delete(code: string, t?: number): boolean {
    if (!super.has(code)) return false;
    const at = t && t > 0 ? t : performance.now();
    this.eventsThisFrame++;
    const d = this.downAt.get(code);
    if (d !== undefined) this.heldMs.set(code, (this.heldMs.get(code) ?? 0) + Math.max(0, at - Math.max(d, this.frameT0)));
    this.downAt.delete(code);
    if (this.fresh.has(code)) { this.upLater.add(code); return true; }   // pressed and released before a frame saw it: the frame still gets it
    return super.delete(code);
  }

  /** everything let go at once (focus lost, a menu): nothing is latched */
  override clear(): void {
    super.clear();
    this.fresh?.clear(); this.upLater?.clear(); this.downAt?.clear(); this.heldMs?.clear();
  }

  /** 0..1: how much of the time since the last frame `code` was held (1 for a key held throughout, a fraction for a tap or a lift inside it) */
  frac(code: string, now = performance.now()): number {
    const span = now - this.frameT0;
    let held = this.heldMs.get(code) ?? 0;
    const d = this.downAt.get(code);
    if (d !== undefined) held += Math.max(0, now - Math.max(d, this.frameT0));
    if (span <= 1) return super.has(code) ? 1 : 0;
    return Math.max(0, Math.min(1, held / span));
  }

  /** the frame has read its input: retire the latched presses and start the next interval */
  endFrame(now = performance.now()): void {
    for (const c of this.upLater) super.delete(c);
    this.upLater.clear(); this.fresh.clear(); this.heldMs.clear();
    this.frameT0 = now;
    this.eventsThisFrame = 0;
  }
}
