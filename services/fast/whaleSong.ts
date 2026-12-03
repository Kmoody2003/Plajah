// Distant whale song for the Moon Jellies scene, timed to the whales the shader draws.
//
// The shader's schedule (scenescapes.ts, whales()) depends only on the scene's own clock: a passage
// every WHALE_PERIOD seconds, crossing over WHALE_CROSS, with 1, 2, 3 or 5 whales chosen by the
// same hash. This file mirrors it so the sound comes only while whales are passing — more voices
// for a pod — and stays silent through the long empty water between.
//
// The calls themselves are synthesized: slow sine moans with a rising-then-falling glide, a little
// vibrato and a second partial, heavily low-passed and sent mostly to the reverb so they sit far
// away. Quiet by design: something you notice, then aren't sure you heard.

export const WHALE_PERIOD = 160;
export const WHALE_CROSS = 120;

/** GLSL `hash11` from the stillness prelude, in JS. */
function hash11(p: number): number {
  p = (p * 0.1031) % 1; if (p < 0) p += 1;
  p *= p + 33.33;
  p *= p + p;
  const f = p % 1;
  return f < 0 ? f + 1 : f;
}

export interface WhalePassage { index: number; count: number; sinceStart: number }

/** Which passage the scene clock is in, and how many whales are in it. */
export function whalePassageAt(sceneSec: number): WhalePassage {
  const k = Math.floor(sceneSec / WHALE_PERIOD);
  const h = hash11(k * 7.31 + 0.5);
  const count = h < 0.45 ? 1 : h < 0.72 ? 2 : h < 0.9 ? 3 : 5;
  return { index: k, count, sinceStart: sceneSec - k * WHALE_PERIOD };
}

/** True while whales are actually on screen (they enter a little after the passage starts). */
export function whalesVisible(p: WhalePassage): boolean {
  return p.sinceStart > 12 && p.sinceStart < WHALE_CROSS - 6;
}

/** One distant call into `dest`. `level` 0..1. */
export function playWhaleCall(ctx: BaseAudioContext, dest: AudioNode, level: number, rand: () => number = Math.random): void {
  if (level <= 0.001) return;
  const now = ctx.currentTime + 0.05;
  const dur = 2.6 + rand() * 3.2;
  const f0 = 110 + rand() * 200;
  const peak = f0 * (1.25 + rand() * 0.6);
  const end = f0 * (0.6 + rand() * 0.25);

  const out = ctx.createGain();
  out.gain.setValueAtTime(0, now);
  out.gain.linearRampToValueAtTime(0.05 * level, now + dur * 0.3);
  out.gain.setValueAtTime(0.05 * level, now + dur * 0.62);
  out.gain.linearRampToValueAtTime(0, now + dur);

  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 0.4;
  const pan = (ctx as AudioContext).createStereoPanner ? (ctx as AudioContext).createStereoPanner() : null;
  if (pan) pan.pan.value = (rand() - 0.5) * 1.2;

  const vib = ctx.createOscillator(); vib.frequency.value = 3.5 + rand() * 2.5;
  const vibAmt = ctx.createGain(); vibAmt.gain.value = f0 * 0.012;
  vib.connect(vibAmt);

  for (const [mult, amp] of [[1, 1], [2.01, 0.28], [3.02, 0.08]] as const) {
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f0 * mult, now);
    o.frequency.linearRampToValueAtTime(peak * mult, now + dur * 0.42);
    o.frequency.exponentialRampToValueAtTime(end * mult, now + dur);
    vibAmt.connect(o.frequency);
    const g = ctx.createGain(); g.gain.value = amp;
    o.connect(g); g.connect(lp);
    o.start(now); o.stop(now + dur + 0.1);
  }
  vib.start(now); vib.stop(now + dur + 0.1);
  lp.connect(out);
  if (pan) { out.connect(pan); pan.connect(dest); } else out.connect(dest);
  window.setTimeout(() => { try { out.disconnect(); } catch { /* gone */ } }, (dur + 0.6) * 1000);
}
