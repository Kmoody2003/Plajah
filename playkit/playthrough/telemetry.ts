// Game-side telemetry client for first-party games. Framework-free; every game (standalone Vite engines,
// React games in the app, plain-JS pages) uses this one file. Server half: routes/gameTelemetry.ts.
//
// What it does: batches events, flushes every 20 s and when the tab hides (sendBeacon, text/plain so no CORS
// preflight), samples frame rate every 30 s, reports uncaught errors, and closes the session with its
// visible play time. What it never does: read the account, names, emails, or anything typed by the player.
//
// Off when: the player opted out (localStorage plajah.telemetry = "off" or ?telemetry=off), or the game runs
// on a dev server (localhost / LAN) — there it logs to the console with ?tmdebug instead of sending.

import { TELEMETRY_VERSION } from '../../services/gameTelemetry/core';

export type TmProps = Record<string, string | number | boolean | undefined | null>;

export interface TelemetryOptions {
  game: string;
  build?: string;
  /** Override the ingest URL. Default: same-origin /api/games/telemetry on Plajah hosts, https://plajah.com/… elsewhere. */
  endpoint?: string;
  flushMs?: number;
  /** Frame-rate sampling (default on). `tier` names the quality tier the game picked (low|mid|high|ultra). */
  perf?: false | { sampleMs?: number; tier?: () => string | undefined; scale?: () => number | undefined; /** the live render backend, e.g. 'webgpu' / 'webgl2-fallback' */ backend?: () => string | undefined };
  /** Mode the session starts in (story, race, free_roam…), reported on session_start. */
  mode?: string;
}

export interface Telemetry {
  readonly enabled: boolean;
  readonly session: string;
  track(name: string, props?: TmProps): void;
  flush(useBeacon?: boolean): void;
  /** Elapsed visible play time, seconds. */
  playSeconds(): number;
  stop(): void;
}

const INSTALL_KEY = 'plajah.tm.install';
const OPT_KEY = 'plajah.telemetry';

const rid = () => {
  const c = (globalThis as any).crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, '');
  return Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
};
const ls = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

export function telemetryOptedOut(): boolean {
  if (typeof location !== 'undefined' && /[?&]telemetry=off\b/.test(location.search)) return true;
  return ls.get(OPT_KEY) === 'off';
}
export function setTelemetryOptOut(off: boolean) { ls.set(OPT_KEY, off ? 'off' : 'on'); }

function isDevHost(h: string) {
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(h) || h.endsWith('.localhost') || h.endsWith('.test');
}

function deviceClass(): string {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent;
  if (/SMART-TV|SmartTV|Tizen|Web0S|AFT|CrKey|Roku|BRAVIA|GoogleTV|Android TV/i.test(ua)) return 'tv';
  if (/Xbox|PlayStation|Nintendo/i.test(ua)) return 'console';
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
  if (/Mobi|iPhone|Android/i.test(ua)) return 'phone';
  return 'desktop';
}

function gpuName(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const s = ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    // Keep the GPU family only ("Intel(R) Arc(TM) Graphics", "NVIDIA GeForce RTX 3060") — drop driver strings.
    return s.replace(/^ANGLE \(([^,]+),\s*([^,(]+).*$/, '$2').replace(/\s+Direct3D.*$/i, '').trim().slice(0, 60);
  } catch { return ''; }
}

export function createTelemetry(opts: TelemetryOptions): Telemetry {
  const host = typeof location !== 'undefined' ? location.hostname : '';
  const debug = typeof location !== 'undefined' && (/[?&]tmdebug\b/.test(location.search) || ls.get('plajah.tm.debug') === '1');
  const dev = isDevHost(host) && !/[?&]telemetry=on\b/.test(typeof location !== 'undefined' ? location.search : '');
  const enabled = !telemetryOptedOut() && !dev && typeof window !== 'undefined';
  const endpoint = opts.endpoint
    ?? (/(^|\.)plajah\.com$/.test(host) || /\.run\.app$/.test(host) || /\.web\.app$/.test(host) ? '/api/games/telemetry' : 'https://plajah.com/api/games/telemetry');

  const stored = ls.get(INSTALL_KEY);
  const install: string = stored && /^[A-Za-z0-9_-]{8,64}$/.test(stored) ? stored : rid();
  if (install !== stored) ls.set(INSTALL_KEY, install);
  const session = rid();
  const t0 = performance.now();
  let queue: Array<{ n: string; t: number; p?: Record<string, string | number | boolean> }> = [];
  let visibleMs = 0, visibleSince: number | null = document.visibilityState === 'visible' ? t0 : null;
  let ended = false;

  const playSeconds = () => Math.round((visibleMs + (visibleSince != null ? performance.now() - visibleSince : 0)) / 1000);

  const track = (name: string, props?: TmProps) => {
    if (ended && name !== 'session_end') return;
    let p: Record<string, string | number | boolean> | undefined;
    if (props) for (const [k, v] of Object.entries(props)) if (v !== undefined && v !== null) (p ??= {})[k] = v;
    const ev = { n: name, t: Math.round(performance.now() - t0), p };
    if (debug) console.info('[tm]', opts.game, name, p ?? '');
    if (!enabled) return;
    queue.push(ev);
    if (queue.length >= 150) flush();
  };

  const flush = (useBeacon = false) => {
    if (!enabled || !queue.length) { queue = []; return; }
    const events = queue.splice(0, 200);
    const body = JSON.stringify({ v: TELEMETRY_VERSION, game: opts.game, build: opts.build ?? 'web', install, session, sent: Date.now(), device: deviceClass(), events });
    const blob = new Blob([body], { type: 'text/plain' });
    if (useBeacon && navigator.sendBeacon?.(endpoint, blob)) return;
    fetch(endpoint, { method: 'POST', body: blob, keepalive: true, credentials: 'omit' }).catch(() => { /* telemetry is best-effort */ });
  };

  // ── session lifecycle ──
  // Defer throwaway WebGL GPU string probe off synchronous module eval (and skip completely when telemetry is off)
  // so booting games never pay a multi-second GPU context stall at 6%!
  const emitSessionStart = () => {
    track('session_start', {
      mode: opts.mode, w: window.innerWidth, h: window.innerHeight, dpr: Math.round(devicePixelRatio * 100) / 100,
      lang: navigator.language?.slice(0, 8), gpu: enabled ? gpuName() : '', ref: document.referrer ? new URL(document.referrer).hostname.slice(0, 40) : '',
      embedded: window.parent !== window,
    });
  };
  if (enabled) {
    window.setTimeout(emitSessionStart, 2500);
  } else {
    emitSessionStart();
  }

  const onVis = () => {
    if (document.visibilityState === 'visible') { if (visibleSince == null) visibleSince = performance.now(); }
    else {
      if (visibleSince != null) { visibleMs += performance.now() - visibleSince; visibleSince = null; }
      flush(true);
    }
  };
  const onHide = () => { if (!ended) { ended = true; track('session_end', { sec: playSeconds() }); } flush(true); };
  const onError = (e: ErrorEvent) => track('error', { msg: String(e.message || 'error'), src: `${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}` });
  const onRejection = (e: PromiseRejectionEvent) => track('error', { msg: String((e.reason && (e.reason.message || e.reason)) || 'rejection'), src: 'promise' });
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', onHide);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  const flushTimer = window.setInterval(() => flush(), opts.flushMs ?? 20_000);

  // ── frame-rate sampling: one extra rAF callback, frames only counted while visible ──
  let raf = 0, perfTimer = 0;
  if (opts.perf !== false && enabled) {
    const frames: number[] = [];
    let last = 0;
    const tick = (now: number) => {
      if (last && document.visibilityState === 'visible') { const dt = now - last; if (dt < 1000) frames.push(dt); }
      last = now; raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    perfTimer = window.setInterval(() => {
      if (frames.length < 30) { frames.length = 0; return; }
      const s = frames.splice(0).sort((a, b) => a - b);
      const q = (f: number) => s[Math.min(s.length - 1, Math.floor(s.length * f))];
      track('perf', {
        fps50: Math.round(1000 / q(0.5)), fps5: Math.round(1000 / q(0.95)), ms95: Math.round(q(0.95) * 10) / 10,
        tier: opts.perf ? opts.perf.tier?.() : undefined, scale: opts.perf ? opts.perf.scale?.() : undefined, backend: opts.perf ? opts.perf.backend?.() : undefined,
      });
    }, opts.perf?.sampleMs ?? 30_000);
  }

  const stop = () => {
    onHide();
    clearInterval(flushTimer); clearInterval(perfTimer); cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };

  return { enabled, session, track, flush, playSeconds, stop };
}
