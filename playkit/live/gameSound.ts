// The game's own sound for its stream, whichever way the game makes it: Web Audio graphs and plain media elements.
// Call watchGameSound() before the game makes any sound. It changes nothing until a stream asks for the sound.
// Other players' voices are NOT game sound: their audio context is marked with keepOffStream() and never enters.
const PRIVATE = '__plajahPrivate';
const ends = new Map<AudioContext, Set<WeakRef<AudioNode>>>(), media = new Set<WeakRef<HTMLMediaElement>>();
let on = false, plug: ((node: AudioNode) => void) | null = null, plugEl: ((el: HTMLMediaElement) => void) | null = null;

export const keepOffStream = (ctx: BaseAudioContext): void => { (ctx as unknown as Record<string, boolean>)[PRIVATE] = true; };
const isPrivate = (ctx: BaseAudioContext): boolean => !!(ctx as unknown as Record<string, boolean>)[PRIVATE];

export function watchGameSound(): void {
  if (on || typeof AudioNode === 'undefined') return; on = true;
  const connect = AudioNode.prototype.connect as (...a: unknown[]) => unknown;
  AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
    const r = connect.apply(this, a), to = a[0];
    if (to instanceof AudioDestinationNode && this.context instanceof AudioContext) {
      let s = ends.get(this.context); if (!s) ends.set(this.context, s = new Set());
      for (const w of s) if (!w.deref()) s.delete(w);
      s.add(new WeakRef(this)); if (plug && !isPrivate(this.context)) plug(this);
    }
    return r;
  } as typeof AudioNode.prototype.connect;
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    let known = false; for (const w of media) { const e = w.deref(); if (!e) media.delete(w); else if (e === this) known = true; }
    if (!known) media.add(new WeakRef(this));
    const p = play.call(this); plugEl?.(this); return p;
  };
}

/** Everything the game plays, into `out` (a node of the stream's own context), until the returned function is called. */
export function tapGameSound(ctx: AudioContext, out: AudioNode): () => void {
  const taps = new Map<AudioContext, MediaStreamAudioDestinationNode>(), joined = new Map<AudioContext, Set<AudioNode>>(), els = new Map<HTMLMediaElement, AudioNode>(), undo: Array<() => void> = [];
  plug = node => {
    const c = node.context as AudioContext; if (c === ctx || c.state === 'closed') return;
    let t = taps.get(c);
    if (!t) { t = c.createMediaStreamDestination(); taps.set(c, t); joined.set(c, new Set()); const s = ctx.createMediaStreamSource(t.stream); s.connect(out); undo.push(() => s.disconnect()); }
    const j = joined.get(c)!; if (j.has(node)) return; j.add(node);
    try { node.connect(t); undo.push(() => { try { node.disconnect(t!); } catch { /* already gone */ } }); } catch { /* a node from a closed graph */ }
  };
  plugEl = el => {
    // Voices from calls arrive as live streams (srcObject), often on muted elements: never those.
    if (els.has(el) || el.muted || el.srcObject) return;
    const cap = (el as unknown as { captureStream?: () => MediaStream }).captureStream; if (!cap) return;
    const go = (): void => {
      try { const st = cap.call(el), join = (): void => { if (els.has(el) || !st.getAudioTracks().length || !plugEl) return; const s = ctx.createMediaStreamSource(st), v = ctx.createGain(); v.gain.value = el.volume; s.connect(v).connect(out); els.set(el, v); const vol = (): void => { v.gain.value = el.muted ? 0 : el.volume; }; el.addEventListener('volumechange', vol); undo.push(() => { s.disconnect(); v.disconnect(); el.removeEventListener('volumechange', vol); }); };
        join(); st.addEventListener('addtrack', join); undo.push(() => st.removeEventListener('addtrack', join)); } catch { /* protected or cross-site sound stays out */ }
    };
    if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true });
  };
  for (const [c, s] of ends) if (!isPrivate(c)) for (const w of s) { const n = w.deref(); if (n) plug(n); }
  for (const w of media) { const e = w.deref(); if (e && !e.paused) plugEl(e); }
  return () => { plug = plugEl = null; for (const f of undo) f(); };
}
