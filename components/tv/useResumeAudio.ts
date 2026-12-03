import { useEffect, useState } from 'react';

/** Browsers hold a new AudioContext until a gesture (a channel opened from a link has had none).
 *  Resumes on the first tap or key and reports whether the viewer still needs to be asked. */
export function useResumeAudio(ctx: AudioContext | null): boolean {
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!ctx) return;
    const check = () => setWaiting(ctx.state === 'suspended');
    const resume = () => { if (ctx.state === 'suspended') void ctx.resume().catch(() => {}); };
    // A short grace so an allowed autoplay never flashes the hint.
    const timer = window.setTimeout(check, 800);
    ctx.addEventListener('statechange', check);
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
    return () => {
      window.clearTimeout(timer);
      ctx.removeEventListener('statechange', check);
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
    };
  }, [ctx]);
  return waiting;
}
