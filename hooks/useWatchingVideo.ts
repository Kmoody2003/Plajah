import { useEffect, useState } from 'react';

/**
 * True while the person is actually WATCHING a video somewhere in the app: an unmuted <video>
 * that is playing, on screen and big enough to be the thing they're looking at.
 *
 * Muted autoplay (theme backgrounds, hover previews, rail art) does not count, and neither does
 * anything inside the ad rail itself ([data-pj-ad-rail]) — otherwise an ad would hide its own rail.
 * Embedded iframes (YouTube, Twitch) can't be observed; views that host them retract the rail by view.
 */
const MIN_WIDTH = 240;
const OFF_GRACE_MS = 8000;

function isWatched(v: HTMLVideoElement): boolean {
  if (v.paused || v.ended || v.muted || v.volume === 0) return false;
  if (v.closest('[data-pj-ad-rail]')) return false;
  const r = v.getBoundingClientRect();
  return r.width >= MIN_WIDTH && r.bottom > 0 && r.top < window.innerHeight;
}

export function useWatchingVideo(): boolean {
  const [watching, setWatching] = useState(false);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let raf = 0;
    let offTimer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const any = Array.from(document.querySelectorAll('video')).some(isWatched);
        if (any) {
          clearTimeout(offTimer); offTimer = undefined;
          setWatching(true);
        } else if (!offTimer) {
          // Grace period: a quick pause, a seek or a channel change must not make the layout
          // jump back and forth.
          offTimer = setTimeout(() => { offTimer = undefined; setWatching(false); }, OFF_GRACE_MS);
        }
      });
    };
    const evs = ['play', 'playing', 'pause', 'ended', 'volumechange', 'emptied'];
    evs.forEach(e => document.addEventListener(e, check, true));
    // A watched video can also leave the page by unmounting (no pause event) — recheck now and then.
    const t = setInterval(check, 4000);
    check();
    return () => {
      evs.forEach(e => document.removeEventListener(e, check, true));
      clearInterval(t);
      clearTimeout(offTimer);
      cancelAnimationFrame(raf);
    };
  }, []);
  return watching;
}
