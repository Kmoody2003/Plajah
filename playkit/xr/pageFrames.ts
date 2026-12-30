/**
 * requestAnimationFrame stops during a VR session, and everything on a page that waits for a frame stops with it. This routes it once for the whole page:
 * outside a session the browser drives it as always; while a session holds it, the session's own frames do (`pump`).
 */
const waiting = new Map<number, FrameRequestCallback>();
let ids = 0, asked = 0, held = 0, installed = false;
let native: typeof window.requestAnimationFrame;

function ask(): void { if (held || asked) return; const run = ++ids; asked = run; native((t) => { if (asked !== run) return; asked = 0; if (!held) pageFrames.pump(t); }); }

let clock: number | null = null, sameSince = 0, lastRun = 0;
/**
 * A headset stops the clock of the page's own animations during a session (a Quest 3S does, 2026-12-28), so a cover that fades out stays solid for ever: hidden
 * behind a race, it hung in front of the pause menu as a black wall. While the clock stands still, the session's frames move the animations on, ten times a second.
 */
export function runFades(t: number, doc: Pick<Document, 'getAnimations' | 'timeline'> = document): void {
  const now = doc.timeline?.currentTime as number | null;
  if (now !== clock) { clock = now; sameSince = lastRun = t; return; }                       // the browser runs them itself
  if (t - sameSince < 150 || t - lastRun < 100) return;
  const by = Math.min(1000, t - lastRun); lastRun = t;
  for (const a of doc.getAnimations()) {
    if (a.playState !== 'running') continue;
    const end = Number(a.effect?.getComputedTiming().endTime ?? Infinity); if (!Number.isFinite(end)) continue;       // one that goes round for ever has nothing to arrive at
    try { const to = Number(a.currentTime ?? 0) + by; if (to >= end) a.finish(); else a.currentTime = to; } catch { /* taken off the page meanwhile */ }
  }
}

export const pageFrames = {
  install(): void {
    if (installed) return; installed = true;
    native = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (f) => { waiting.set(++ids, f); ask(); return ids; };
    window.cancelAnimationFrame = (id) => { waiting.delete(id); };
  },
  /** a session drives the page from now on */
  hold(): void { held++; },
  /** the browser drives it again; a frame asked for before the session may never come, so it is asked for anew */
  release(): void { held = Math.max(0, held - 1); asked = 0; if (waiting.size) ask(); },
  pump(t: number): void {
    for (const [id, f] of [...waiting]) { if (!waiting.delete(id)) continue; try { f(t); } catch (e) { reportError(e); } }      // one that was cancelled by another is left out
    if (held) runFades(t);
    if (waiting.size) ask();
  },
};
