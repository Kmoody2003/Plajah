/**
 * Who is on air, who is in a private talk. No media here, only the rules, so they can be tested:
 *   - a caller is on air only while a desk (Stage or the switcher, on this computer or a teammate's) has them on Program, or while
 *     their voice was put on air on purpose (setVoice: a phone-style guest, or a guest who keeps talking when the picture cuts away);
 *   - a private talk and being on air never overlap: taking someone live ends the talk, and nobody live can be pulled into one;
 *   - a caller who leaves is off everything.
 */
export class DeskRules {
  private onDesk = new Map<string, Set<string>>();
  private away = new Map<string, Set<string>>();
  private voices = new Set<string>();
  solo: string | null = null;
  readonly callers = new Set<string>();
  join(id: string): void { this.callers.add(id); }
  leave(id: string): void { this.callers.delete(id); this.voices.delete(id); if (this.solo === id) this.solo = null; for (const m of [this.onDesk, this.away]) for (const s of m.values()) s.delete(id); }
  private known(ids: Iterable<string>): Set<string> { return new Set([...ids].filter(i => this.callers.has(i))); }
  private endTalkIfLive(): void { if (this.solo && this.live(this.solo)) this.solo = null; }
  /** What a desk on this computer has on Program now. */
  program(desk: string, ids: Iterable<string>): void { this.onDesk.set(desk, this.known(ids)); this.endTalkIfLive(); }
  deskGone(desk: string): void { this.onDesk.delete(desk); }
  /** What a teammate's computer has on air. */
  elsewhere(who: string, ids: Iterable<string> | null): void { if (ids) this.away.set(who, this.known(ids)); else this.away.delete(who); this.endTalkIfLive(); }
  setVoice(id: string, on: boolean): void { if (on && this.callers.has(id)) this.voices.add(id); else this.voices.delete(id); this.endTalkIfLive(); }
  voice(id: string): boolean { return this.voices.has(id); }
  /** On air from this computer: the only thing that opens their sound here. */
  liveHere(id: string): boolean { if (this.voices.has(id)) return true; for (const s of this.onDesk.values()) if (s.has(id)) return true; return false; }
  live(id: string): boolean { if (this.liveHere(id)) return true; for (const s of this.away.values()) if (s.has(id)) return true; return false; }
  /** Starts or ends a private talk. False when refused. */
  setSolo(id: string | null): boolean { if (id && (!this.callers.has(id) || this.live(id))) return false; this.solo = id; return true; }
  /** May this caller's sound reach the programme on this computer? */
  audible(id: string): boolean { return this.callers.has(id) && this.liveHere(id) && this.solo !== id; }
  reset(): void { this.callers.clear(); this.voices.clear(); this.away.clear(); this.solo = null; for (const s of this.onDesk.values()) s.clear(); }
}
