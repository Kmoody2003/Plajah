// AmboVisualizerThumb — the picture on a visualizer card in Ambo's library.
//
// Reuses Pixels' existing preview machinery rather than building another:
//   · GEN_GLSL generators → GeneratorPreviewTile (shared fxPreview WebGL2 context, live)
//   · Shadertoy shaders   → shaderThumbs still (IndexedDB-cached) + live
//                           ShaderPreviewTile while hovered
//   · everything else (Flux 3D, Studio GL presets, Milkdrop) → one still,
//     rendered through the SAME layer source the monitors use
//     (snapshotVisualizer), queued one at a time and only when on screen.
// A visualizer that cannot render says so on the card instead of showing black.

import React, { useEffect, useRef, useState } from 'react';
import type { AmboMediaSourceItem } from './AmboMediaBin';
import { GeneratorPreviewTile, ShaderPreviewTile } from '../plajahPixels/components/ShaderPreviewTile';
import { hasGenerator } from '../plajahPixels/engine/core/generators';
import { getShaderThumb, peekShaderThumb } from '../plajahPixels/ui/shaderThumbs';
import { fluxStrip } from '../plajahPixels/ui/vizStills';
import { AmboPoster } from './AmboPoster';
import { SQUARE_SNAPSHOT_PX } from './AmboSquareThumb';
import { normalizeGeneratorMode, snapshotVisualizer } from '../../services/ambo/layerSources';

// ── Sequential snapshot queue (one GL context at a time) ─────────────────────
const snapCache = new Map<string, string | null>();
/** Cache key includes the raster size so a size change never serves a stale crop. */
const snapKey = (mode: string) => `${mode}@${SQUARE_SNAPSHOT_PX}`;
type Job = { mode: string; done: (url: string | null) => void; cancelled: boolean };
const queue: Job[] = [];
let running = false;

// Stills persist on disk: building one costs a GL context, a shader compile and up to 90 frames,
// which stalled Stage every launch while the Visualizers tab filled in. Bump THUMB_VERSION when
// the looks change enough that old stills would mislead.
const THUMB_VERSION = 1;
const IDB_NAME = 'plajah-stage-viz-thumbs';
const IDB_STORE = 'snaps';
let dbP: Promise<IDBDatabase | null> | null = null;
let diskLoaded: Promise<void> | null = null;
function openThumbDb(): Promise<IDBDatabase | null> {
  if (dbP) return dbP;
  dbP = new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbP;
}
const diskKey = (key: string) => `v${THUMB_VERSION}:${key}`;
function loadDiskThumbs(): Promise<void> {
  if (diskLoaded) return diskLoaded;
  diskLoaded = openThumbDb().then(db => new Promise<void>(resolve => {
    if (!db) { resolve(); return; }
    try {
      const prefix = diskKey('');
      const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).openCursor();
      req.onsuccess = () => {
        const cur = req.result;
        if (!cur) { resolve(); return; }
        const k = String(cur.key);
        if (k.startsWith(prefix) && typeof cur.value === 'string' && !snapCache.has(k.slice(prefix.length))) snapCache.set(k.slice(prefix.length), cur.value);
        cur.continue();
      };
      req.onerror = () => resolve();
    } catch { resolve(); }
  }));
  return diskLoaded;
}
function saveDiskThumb(key: string, url: string) {
  void openThumbDb().then(db => {
    try { db?.transaction(IDB_STORE, 'readwrite').objectStore(IDB_STORE).put(url, diskKey(key)); } catch { /* quota */ }
  });
}
/** Let a frame or two through between stills so building them never stacks into one long stall. */
const breathe = () => new Promise<void>(r => {
  const ric = (globalThis as any).requestIdleCallback as undefined | ((cb: () => void, o?: { timeout: number }) => void);
  if (ric) ric(() => r(), { timeout: 400 }); else setTimeout(r, 60);
});

async function pump() {
  if (running) return;
  running = true;
  try {
    await loadDiskThumbs();
    while (queue.length) {
      const job = queue.shift()!;
      if (job.cancelled) continue;
      const key = snapKey(job.mode);
      if (snapCache.has(key)) { job.done(snapCache.get(key) ?? null); continue; }
      let url: string | null = null;
      // A card must never stay blank: retry a failed render (longer timeout) before giving up.
      for (let attempt = 0; attempt < 2 && !url; attempt++) {
        try { url = await snapshotVisualizer({ kind: 'GENERATOR', mode: job.mode }, SQUARE_SNAPSHOT_PX, SQUARE_SNAPSHOT_PX, 6 + attempt * 4, 15000 + attempt * 10000); } catch { url = null; }
      }
      snapCache.set(key, url);
      if (url) saveDiskThumb(key, url);
      job.done(url);
      await breathe();
    }
  } finally {
    running = false;
  }
}

function requestSnapshot(mode: string, done: (url: string | null) => void): () => void {
  const key = snapKey(mode);
  if (snapCache.has(key)) { done(snapCache.get(key) ?? null); return () => {}; }
  const job: Job = { mode, done, cancelled: false };
  queue.push(job);
  void pump();
  return () => { job.cancelled = true; };
}

const fill: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', display: 'block' };

const Unavailable: React.FC<{ text: string }> = ({ text }) => (
  <div className="absolute inset-x-0 bottom-1 flex justify-center pointer-events-none">
    <span className="px-1.5 py-0.5 rounded bg-black/70 text-[8px] font-semibold text-white/60">{text}</span>
  </div>
);

/** Visible-on-screen flag (with a margin) so off-screen cards cost nothing. */
function useOnScreen<T extends Element>(): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setOn(true); return; }
    const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) setOn(true); }, { rootMargin: '200px' });
    io.observe(el);
    // Belt and braces: IntersectionObserver does not deliver in some hosts
    // (background/hidden documents, embedded panes). Fall back to a geometry check.
    const timer = setTimeout(() => {
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || 0, vw = window.innerWidth || 0;
      if (r.width > 0 && r.bottom > -200 && r.top < vh + 200 && r.right > -200 && r.left < vw + 200) setOn(true);
    }, 1200);
    return () => { io.disconnect(); clearTimeout(timer); };
  }, []);
  return [ref, on];
}

export const AmboVisualizerThumb: React.FC<{ item: AmboMediaSourceItem; hovered?: boolean }> = ({ item, hovered }) => {
  const isShader = item.kind === 'SHADER';
  const shaderSrc = isShader ? (item.src || item.mode || '') : '';
  const mode = isShader ? '' : normalizeGeneratorMode(item.mode);
  const liveGen = !isShader && (hasGenerator(mode) || !!fluxStrip(mode));
  const [boxRef, onScreen] = useOnScreen<HTMLDivElement>();
  const shaderKey = `ambo-viz:${item.id}`;
  const [still, setStill] = useState<string | null>(() => (isShader ? peekShaderThumb(shaderKey, shaderSrc) : (snapCache.get(snapKey(mode)) ?? null)));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!onScreen || still || failed || liveGen) return;
    let cancelled = false;
    if (isShader) {
      if (!shaderSrc) { setFailed(true); return; }
      getShaderThumb(shaderKey, shaderSrc).then(url => {
        if (cancelled) return;
        if (url) setStill(url); else setFailed(true);
      });
      return () => { cancelled = true; };
    }
    const cancel = requestSnapshot(mode, url => {
      if (cancelled) return;
      if (url) setStill(url); else setFailed(true);
    });
    return () => { cancelled = true; cancel(); };
  }, [onScreen, still, failed, liveGen, isShader, shaderSrc, shaderKey, mode]);

  return (
    <div ref={boxRef} style={{ ...fill, background: item.gradient || '#120a1f' }} aria-label={`${item.name} preview`}>
      {liveGen && onScreen && <GeneratorPreviewTile mode={mode} />}
      {still && <img src={still} alt="" draggable={false} style={fill} />}
      {isShader && hovered && shaderSrc && !failed && <ShaderPreviewTile id={shaderKey} src={shaderSrc} />}
      {!still && !liveGen && !failed && onScreen && <Unavailable text="Rendering…" />}
      {failed && <AmboPoster label={item.name} gradient={item.gradient || 'linear-gradient(135deg,#2a1647,#0d0a18)'} />}
      {failed && <Unavailable text={isShader ? "Shader won't compile here" : 'Preview unavailable'} />}
    </div>
  );
};

export default AmboVisualizerThumb;
