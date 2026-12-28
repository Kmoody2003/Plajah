// Plajah TV's side of a channel's live feed (routes/fastLiveFeed.ts): play it while it is healthy, and go back to putting
// the schedule together on the device the moment it is not. The viewer never has to know which of the two it is.
import { useEffect, useRef, useState } from 'react';

let known: { at: number; list: Promise<Map<string, string>> } | null = null;
export function liveFeeds(): Promise<Map<string, string>> {
  if (known && Date.now() - known.at < 30_000) return known.list;
  const list = fetch('/api/fast/live-feeds', { signal: AbortSignal.timeout(6000) }).then(r => (r.ok ? r.json() : { feeds: [] }))
    .then((j: any) => new Map<string, string>((j?.feeds || []).filter((f: any) => f?.ownerId && /^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(f.url)).map((f: any) => [f.ownerId, f.url]))).catch(() => new Map<string, string>());
  known = { at: Date.now(), list }; return list;
}

/** Has the picture stood still too long? Say what the clock of the video reads; a paused one never counts. */
export class StillWatch {
  private at = 0; private last = -1;
  constructor(private limitMs = 14_000) {}
  /** True once it should be given up. */
  look(time: number, paused: boolean, now: number): boolean {
    if (paused || time !== this.last || !this.at) { this.last = time; this.at = now; return false; }
    return now - this.at > this.limitMs;
  }
}

/** The address of the channel's live feed, or null: then the schedule plays on the device. */
export function useLiveFeed(ownerId: string | undefined, video: () => HTMLVideoElement | null): { url: string | null; fail: () => void } {
  const [on, setOn] = useState<{ owner: string; url: string } | null>(null); const rest = useRef(0); const look = useRef(video); look.current = video;
  const fail = useRef(() => { rest.current = Date.now() + 90_000; setOn(null); }).current;
  useEffect(() => {
    rest.current = 0; setOn(null); if (!ownerId) return; let live = true;
    const ask = async () => { const url = (await liveFeeds()).get(ownerId); if (!live) return; setOn(was => (!url || Date.now() < rest.current ? null : was?.owner === ownerId && was.url === url ? was : { owner: ownerId, url })); };
    void ask(); const t = setInterval(ask, 30_000); return () => { live = false; clearInterval(t); };
  }, [ownerId]);
  useEffect(() => {
    if (!on) return; const w = new StillWatch();
    const t = setInterval(() => { const v = look.current(); if (document.hidden) { w.look(-2, true, Date.now()); return; } if (w.look(v ? v.currentTime : -1, !!v && v.paused && v.currentTime > 0, Date.now())) fail(); }, 2000);
    return () => clearInterval(t);
  }, [on, fail]);
  return { url: on && on.owner === ownerId ? on.url : null, fail };
}
