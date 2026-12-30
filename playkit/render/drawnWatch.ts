// playkit/render/drawnWatch.ts
// Has this really been drawn? For a cover (a curtain, a fade) that must not lift before what is behind it is on the screen.
//
// A mesh whose shader or pipeline is still being made is skipped without a word (deferred builds, asyncPipelines), so "it is in the scene and some
// frames went by" says nothing. This listens to the draws the renderer really issues, then waits for the graphics card to finish that frame.
type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Seconds until the renderer really draws the first object `is` accepts in the player's picture; null after `maxMs`. What a player waits for after arriving somewhere: the ground, say */
export async function firstDrawn(rendererIn: object, is: (object: object) => boolean, maxMs = 60_000): Promise<number | null> {
  const backend = (rendererIn as AnyObj).backend as AnyObj | undefined, t0 = performance.now();
  if (typeof backend?.draw !== 'function') return null;
  const own = Object.prototype.hasOwnProperty.call(backend, 'draw'), draw = backend.draw as (...a: unknown[]) => unknown;
  let done!: (s: number | null) => void, over = false; const seen = new Promise<number | null>((r) => { done = r; });
  const watch = function (this: unknown, ro: AnyObj, ...rest: unknown[]): unknown { if (!over && ro?.camera?.isPerspectiveCamera && !ro.camera.isShadowCamera && is(ro.object)) { over = true; done(Math.round(performance.now() - t0) / 1000); } return draw.call(this, ro, ...rest); };
  backend.draw = watch; const timer = setTimeout(() => { over = true; done(null); }, maxMs), s = await seen; clearTimeout(timer);
  if (backend.draw === watch) { if (own) backend.draw = draw; else delete backend.draw; }
  return s;
}
/** Resolves true once every one of `objects` has been drawn and the card is done with it, false after `maxMs`. Renderers it does not know: true at once. */
export async function whenDrawn(rendererIn: object, objects: Iterable<object>, maxMs = 20_000): Promise<boolean> {
  const backend = (rendererIn as AnyObj).backend as AnyObj | undefined, left = new Set(objects);
  if (!backend?.isWebGPUBackend || typeof backend.draw !== 'function' || !left.size) return true;
  const own = Object.prototype.hasOwnProperty.call(backend, 'draw'), draw = backend.draw as (...a: unknown[]) => unknown;
  let done!: (ok: boolean) => void; const all = new Promise<boolean>((r) => { done = r; });
  const watch = function (this: unknown, ro: AnyObj, ...rest: unknown[]): unknown {
    if (left.size && ro?.camera?.isPerspectiveCamera && !ro.camera.isShadowCamera && left.delete(ro.object) && !left.size) done(true);
    return draw.call(this, ro, ...rest);
  };
  backend.draw = watch;
  const timer = setTimeout(() => done(false), maxMs), ok = await all; clearTimeout(timer);
  if (backend.draw === watch) { if (own) backend.draw = draw; else delete backend.draw; }          // (someone listening on top of this one keeps it: it only passes on)
  if (!ok) return false;
  await new Promise((r) => setTimeout(r, 0));                                                       // the frame is handed over at its end
  await Promise.race([(backend.device as AnyObj | undefined)?.queue?.onSubmittedWorkDone?.(), new Promise((r) => setTimeout(r, 4000))]).catch(() => undefined);
  return true;
}
