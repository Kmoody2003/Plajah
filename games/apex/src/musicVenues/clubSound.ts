// Blue Lantern 8.9 heard inside a game: the channel's own player, picture left off, turned low, and the moment of its clock that is coming out of the speakers.
import { CLUB_VENUES, type ClubVenueId } from '../../../../services/jazz/club/clubVenues';

export interface Heard { at: number; room: ClubVenueId; title: string; band: string; what: string }

/** the channel's sound, and the moment of its clock that is being heard */
export class ClubSound {
  private frame: HTMLIFrameElement | null = null; private level = 0; private lag = 0; private known = false;
  now: Heard | null = null;
  start(origin: string): void {
    if (this.frame) return;
    const f = document.createElement('iframe'); f.src = `${origin}/?venueTv=blue-lantern&ear=1&level=0`; f.allow = 'autoplay'; f.title = 'Blue Lantern 8.9'; f.tabIndex = -1; f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;border:0;opacity:.01;pointer-events:none;z-index:1'; f.onload = () => { const v = this.level; this.level = -1; this.setLevel(v); };
    document.body.append(f); this.frame = f; addEventListener('message', this.hear);
  }
  stop(): void { removeEventListener('message', this.hear); this.frame?.remove(); this.frame = null; this.now = null; this.known = false; this.lag = 0; }
  setLevel(v: number): void { if (v === this.level) return; this.level = v; this.frame?.contentWindow?.postMessage({ type: 'plajah-venue-level', level: v }, '*'); }
  /** what the channel's clock says at the speakers (ms); before the first note, the clock itself */
  clock(dt: number): number {
    if (this.now) { const d = this.now.at - this.got - this.lag; if (!this.known || Math.abs(d) > 0.4e3) { this.lag += d; this.known = true; } else this.lag += d * Math.min(1, dt * 2); }
    return Date.now() + this.lag;
  }
  private got = 0;
  private hear = (e: MessageEvent): void => {
    if (!this.frame || e.source !== this.frame.contentWindow) return; const m = e.data as ({ type?: string } & Partial<Heard>) | null;
    if (m?.type !== 'plajah-venue-heard' || !Number.isFinite(m.at) || !(String(m.room) in CLUB_VENUES)) return;
    this.got = Date.now(); this.now = { at: m.at!, room: m.room!, title: String(m.title ?? ''), band: String(m.band ?? ''), what: String(m.what ?? '') };
  };
}
