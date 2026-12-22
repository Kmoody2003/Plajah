// playkit/stream/bootTrace.ts
//
// Records what a game really loads, and where, so the pack builder can lay files out in the order a player
// needs them. Runs in dev / playtest builds (and in Game Studio playtests for user games): nobody hand-writes
// a boot list, so first-party and user games get the same layout from the same evidence.
//
//   startBootTrace(gameId)      at page start
//   trace.focus(x, z)           every ~0.5 s from the game loop (player / camera position)
//   trace.markInteractive()     first frame the player can act (the boot lane ends here)
//   trace.export()              JSON for scripts/games/buildStreamPack.ts --trace
//
// Uses the Resource Timing buffer, so <img> texture loads, fetch(), XHR and workers' fetches are all seen.

import { cellKey, packPath } from './packFormat';

export interface BootTrace {
  gameId: string;
  cellSize: number;
  /** paths requested before markInteractive(), in request order */
  boot: string[];
  /** cell key -> paths first requested while the player was in that cell */
  cells: Record<string, string[]>;
  /** ms from navigation start to interactive */
  interactiveMs?: number;
  bootBytes?: number;
}

export interface BootTracer {
  focus(x: number, z: number): void;
  markInteractive(): void;
  export(): BootTrace;
}

export function startBootTrace(gameId: string, cellSize = 256, scope = '/games/'): BootTracer {
  const seen = new Set<string>();
  const trace: BootTrace = { gameId, cellSize, boot: [], cells: {} };
  let interactive = false;
  let cell = '0,0';
  let bootBytes = 0;
  const take = () => {
    const list = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    for (const r of list) {
      let path: string;
      try { const u = new URL(r.name); if (u.origin !== location.origin) continue; path = packPath(u.pathname); } catch { continue; }
      if (!`/${path}`.startsWith(scope) || seen.has(path)) continue;
      seen.add(path);
      if (!interactive) { trace.boot.push(path); bootBytes += r.encodedBodySize || r.transferSize || 0; }
      else (trace.cells[cell] ??= []).push(path);
    }
  };
  // keep the buffer from filling up on big games
  try { performance.setResourceTimingBufferSize(20000); } catch { /* older engines */ }
  return {
    focus(x, z) { take(); cell = cellKey(x, z, cellSize); },
    markInteractive() {
      if (interactive) return;
      take();
      interactive = true;
      trace.interactiveMs = Math.round(performance.now());
      trace.bootBytes = bootBytes;
    },
    export() { take(); return JSON.parse(JSON.stringify(trace)) as BootTrace; },
  };
}

/** Merges several playtest traces: a path is boot if any run needed it before interactive; cells take the earliest. */
export function mergeTraces(traces: BootTrace[]): BootTrace {
  if (!traces.length) throw new Error('no traces');
  const out: BootTrace = { gameId: traces[0].gameId, cellSize: traces[0].cellSize, boot: [], cells: {} };
  const boot = new Set<string>();
  for (const t of traces) for (const p of t.boot) if (!boot.has(p)) { boot.add(p); out.boot.push(p); }
  const owner = new Map<string, string>();
  for (const t of traces) for (const [c, ps] of Object.entries(t.cells)) for (const p of ps) if (!boot.has(p) && !owner.has(p)) owner.set(p, c);
  for (const [p, c] of owner) (out.cells[c] ??= []).push(p);
  return out;
}
