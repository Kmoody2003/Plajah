/**
 * requestAnimationFrame stops during a VR session, and everything on a page that waits for a frame stops with it. This routes it once for the whole page:
 * outside a session the browser drives it as always; while a session holds it, the session's own frames do (`pump`).
 */
const waiting = new Map<number, FrameRequestCallback>();
let ids = 0, asked = 0, held = 0, installed = false;
let native: typeof window.requestAnimationFrame;

function ask(): void { if (held || asked) return; const run = ++ids; asked = run; native((t) => { if (asked !== run) return; asked = 0; if (!held) pageFrames.pump(t); }); }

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
    if (waiting.size) ask();
  },
};
