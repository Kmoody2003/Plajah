import React, { useEffect, useRef, useState } from 'react';
import { IN_APP, clipUrl, isAndroidApp, playOrder, readLead, rollNextLead, LANDING_CLIPS, type ClipTier } from '../../services/landing/clips';

/**
 * The landing background: the clips in random order, silent, crossfading.
 *
 * Never empty: the lead clip's poster is painted first (index.html already preloaded it), and a
 * clip only takes the screen once the next one can actually play. If it isn't ready when the
 * current clip ends, the current one plays again — or, in the Android app, an APK-bundled clip
 * (instant, no network) takes its place. Save-Data → the poster alone.
 */

/** True crossfade: the new clip fades in on top while the old one keeps playing underneath. */
const FADE_MS = 1200;

const LandingClips: React.FC<{ tier: ClipTier }> = ({ tier }) => {
  const [lead] = useState(readLead);
  // Save-Data → the poster alone. (Reduced motion still plays: Windows turns it on with "animation
  // effects" off, and the background is the page's look — the clips are slow, silent and crossfade.)
  const still = typeof navigator !== 'undefined' && (navigator as any).connection?.saveData === true;
  const vids = [useRef<HTMLVideoElement>(null), useRef<HTMLVideoElement>(null)];
  const [front, setFront] = useState<0 | 1>(0);
  const [under, setUnder] = useState<0 | 1 | null>(null);

  useEffect(() => { rollNextLead(lead); }, [lead]);

  useEffect(() => {
    if (still || !LANDING_CLIPS.length) return;
    const inApp = isAndroidApp();
    const order = playOrder(lead);
    let next = 0;
    let cur: 0 | 1 = 0;
    let switching = false;
    let disposed = false;
    const timers: number[] = [];

    const src = (slug: string) => clipUrl(slug, tier, 'mp4');
    const takeNext = () => order[next++ % order.length];
    const bundled = () => IN_APP[Math.floor(Math.random() * IN_APP.length)];

    // Only ever a few clips in flight: the one on screen, the next one buffering in the hidden
    // player (always "hot"), and — once that's ready — the one after, fetched at low priority into
    // the HTTP cache (the files are cached for a year), so a slow connection has a head start.
    const warmed = new Set<string>();
    const warmAhead = () => {
      const slug = order[next % order.length];
      if (!slug || warmed.has(slug) || (inApp && tier === 'm' && IN_APP.includes(slug))) return;
      warmed.add(slug);
      fetch(src(slug), { priority: 'low' } as RequestInit).catch(() => warmed.delete(slug));
    };

    /** Load the hidden player with the next clip (paused at its first frame, buffering). */
    const prime = (slot: 0 | 1, slug: string) => {
      const v = vids[slot].current; if (!v) return;
      v.dataset.slug = slug;
      v.src = src(slug);
      v.addEventListener('canplaythrough', warmAhead, { once: true });
      v.load();
    };

    const swap = () => {
      if (disposed || switching) return;
      const a = vids[cur].current, bSlot = (cur ^ 1) as 0 | 1, b = vids[bSlot].current;
      if (!a || !b) return;
      if (b.readyState < 3) {
        // Next clip isn't ready. In the app, put a bundled clip in its place (local, instant);
        // either way, keep the current clip playing so the screen never empties.
        if (inApp && !IN_APP.includes(b.dataset.slug || '')) prime(bSlot, bundled());
        a.currentTime = 0; a.play().catch(() => {});
        return;
      }
      switching = true;
      b.currentTime = 0;
      b.play().catch(() => {});
      setUnder(cur);
      cur = bSlot;
      setFront(bSlot);
      timers.push(window.setTimeout(() => {
        setUnder(null);
        a.pause();
        prime((cur ^ 1) as 0 | 1, takeNext());
        switching = false;
      }, FADE_MS + 100));
    };

    const onTime = (slot: 0 | 1) => () => {
      const v = vids[slot].current;
      if (!v || slot !== cur || !v.duration) return;
      if (v.duration - v.currentTime < FADE_MS / 1000) swap();
    };
    const onError = (slot: 0 | 1) => () => {
      if (slot === cur) return;
      prime(slot, inApp ? bundled() : takeNext()); // a clip that won't load is skipped
    };

    const handlers = ([0, 1] as const).map(slot => {
      const v = vids[slot].current!;
      const t = onTime(slot), e = onError(slot), end = () => { if (slot === cur) swap(); };
      v.addEventListener('timeupdate', t); v.addEventListener('error', e); v.addEventListener('ended', end);
      return () => { v.removeEventListener('timeupdate', t); v.removeEventListener('error', e); v.removeEventListener('ended', end); };
    });

    const first = vids[0].current!;
    first.play().catch(() => {});
    prime(1, takeNext());

    return () => { disposed = true; handlers.forEach(h => h()); timers.forEach(clearTimeout); };
  }, [lead, tier, still]);

  const poster = clipUrl(lead, tier, 'webp');
  return (
    <>
      <img src={poster} alt="" className="pj-ld-poster" fetchPriority="high" decoding="async" />
      {!still && [0, 1].map(slot => (
        <video
          key={slot}
          ref={vids[slot]}
          className={`pj-ld-clip${front === slot ? ' is-on' : under === slot ? ' is-under' : ''}`}
          src={slot === 0 ? clipUrl(lead, tier, 'mp4') : undefined}
          data-slug={slot === 0 ? lead : undefined}
          poster={slot === 0 ? poster : undefined}
          muted
          playsInline
          autoPlay={slot === 0}
          preload="auto"
          disablePictureInPicture
          disableRemotePlayback
          aria-hidden
          tabIndex={-1}
        />
      ))}
    </>
  );
};

export default LandingClips;
