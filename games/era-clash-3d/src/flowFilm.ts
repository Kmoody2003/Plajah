// flowFilm.ts — the opening as a film cut from Kenne's Google Flow clips (?intro=film), to set beside the in-engine
// opening. Each of the 13 beats (docs/era-clash-3d-flow-performance.md I01–I13) is one 8 s mp4: Sayo speaking her
// line on camera for 2.5 s, then the action shot under her voice, the action clip's own sound mixed beneath.
// The beats are cut offline (scripts/eraclash3d/flowFilm.sh) into public/games/era-clash/3d/assets/film/.

import { LINES, SAYO_INTRO_IDS } from './narration';

const BASE = '/games/era-clash/3d/assets/film/';

/** Sayo's lines, shown as captions; the voice is in the clips. */
export const FILM_LINES = SAYO_INTRO_IDS.map((id) => LINES[id].text);

/** ?intro=film: Kenne's Flow film alone, full screen (the default is the side-by-side, compareWanted). */
export function filmWanted(params: URLSearchParams): boolean {
  return params.get('intro') === 'film';
}

// the film started by main.ts the moment the Chronicle ends, before the campaign chunk has booted (it needs no GPU)
let earlyFilm: Promise<() => void> | null = null;
export function startEarlyFilm(): void { earlyFilm ??= playFlowFilm(); }
export function takeEarlyFilm(): Promise<() => void> | null { const f = earlyFilm; earlyFilm = null; return f; }

/**
 * Plays the 13 beats back to back over the page; resolves when the last one ends or the player skips (Esc, Enter,
 * Space, the pad's B, or the button). Two video elements alternate so the next beat is already buffered at each cut.
 * The film's last frame stays up until the caller runs the returned close(), once the game's first frame is drawn:
 * that frame takes seconds, and closing first left the screen black meanwhile.
 */
export function playFlowFilm(): Promise<() => void> {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.id = 'flowFilm';
    root.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#000;display:flex;align-items:center;justify-content:center';
    const mk = () => {
      const v = document.createElement('video');
      v.playsInline = true; v.preload = 'auto';
      v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0';
      root.appendChild(v);
      return v;
    };
    const vids = [mk(), mk()];
    const cap = document.createElement('div');
    cap.style.cssText = 'position:absolute;left:8vw;right:8vw;bottom:7vh;text-align:center;color:#f6ecd8;font:500 clamp(16px,2.1vw,28px)/1.35 Georgia,serif;text-shadow:0 2px 6px #000,0 0 18px #000;transition:opacity .3s';
    root.appendChild(cap);
    const skipBtn = document.createElement('button');
    skipBtn.textContent = 'Skip ›';
    skipBtn.style.cssText = 'position:absolute;right:3vw;top:3vh;min-height:44px;padding:10px 20px;border:1px solid #f0c46aaa;border-radius:6px;background:#000a;color:#f6ecd8;font:600 15px system-ui,sans-serif;cursor:pointer';
    root.appendChild(skipBtn);
    document.body.appendChild(root);

    let idx = -1, ended = false, padRaf = 0;
    const src = (i: number) => `${BASE}I${String(i + 1).padStart(2, '0')}.mp4`;
    const end = () => {
      if (ended) return;
      ended = true;
      cancelAnimationFrame(padRaf);
      removeEventListener('keydown', onKey, true);
      for (const v of vids) v.pause();
      skipBtn.remove(); cap.textContent = 'Entering Otsu-no-ura…'; cap.style.opacity = '0.75';
      resolve(() => {
        root.style.transition = 'opacity .6s ease'; root.style.opacity = '0';
        window.setTimeout(() => { for (const v of vids) { v.removeAttribute('src'); v.load(); } root.remove(); }, 650);
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); end(); }
    };
    addEventListener('keydown', onKey, true);
    skipBtn.addEventListener('click', end);
    const padPoll = () => {
      for (const p of navigator.getGamepads?.() ?? []) if (p?.buttons[1]?.pressed) { end(); return; }
      padRaf = requestAnimationFrame(padPoll);
    };
    padRaf = requestAnimationFrame(padPoll);

    const next = () => {
      if (ended) return;
      idx++;
      if (idx >= FILM_LINES.length) { end(); return; }
      const cur = vids[idx % 2], other = vids[(idx + 1) % 2];
      if (!cur.src) cur.src = src(idx);
      cur.style.opacity = '1'; other.style.opacity = '0';
      other.pause();
      cap.textContent = FILM_LINES[idx];
      // advance once per beat: on 'ended', or at the last frame (a clip whose audio runs past its picture can sit at
      // its end without ever firing 'ended')
      const beat = idx;
      const advance = () => { if (beat === idx) next(); };
      cur.onended = advance;
      cur.onerror = advance;   // a missing beat is skipped, never a stall
      cur.ontimeupdate = () => { if (cur.duration && cur.currentTime >= cur.duration - 0.08) advance(); };
      void cur.play().catch(() => {
        // autoplay with sound refused (no gesture yet): play muted rather than stop the film
        cur.muted = true; void cur.play().catch(next);
      });
      // buffer the following beat in the hidden element
      if (idx + 1 < FILM_LINES.length) { other.src = src(idx + 1); other.load(); }
    };
    next();
  });
}

/**
 * The opening as played (the default; also ?intro=compare): the Flow edit and the in-engine film side by side, under
 * the early-development-build notice, so players see where the game is and what it's aiming at, and say so.
 */
export function compareWanted(params: URLSearchParams): boolean {
  const m = params.get('intro');
  return m === null || m === 'compare' || m === 'compare-live';
}

/** The banner over the side-by-side, and the small mark that stays in a corner while playing. */
export const EARLY_BUILD = {
  title: 'EARLY DEVELOPMENT BUILD',
  line: 'You’re playing a work in progress: models, animation, speed and story are all still being built. Tell us what you think.',
  mark: 'Early development build · work in progress',
};

/**
 * The in-engine opening pre-rendered (eraclash3d.renderOpening → film/engine/E01…E13.mp4): played back in the right
 * half instead of the live engine, so it is there from the first frame and at full quality on any machine.
 * ?intro=compare-live keeps the live engine.
 */
export async function engineClipsReady(params: URLSearchParams): Promise<boolean> {
  if (params.get('intro') === 'compare-live') return false;
  try {
    const r = await fetch(`${BASE}engine/E13.mp4`, { method: 'HEAD' });
    return r.ok && (r.headers.get('content-type') ?? '').includes('video');
  } catch { return false; }
}

/**
 * The side-by-side started from main.ts the moment the Chronicle ends, before the campaign chunk has booted (it loads
 * the heroes first, 20-30 s): the Flow edit needs no GPU, so nothing waits on that. campaign.ts adopts it in enter().
 */
let early: Promise<{ cmp: FlowCompare; prerendered: boolean }> | null = null;
export function startEarlyCompare(params: URLSearchParams): void {
  early ??= engineClipsReady(params).then((prerendered) => ({ cmp: playFlowCompare({ engineClips: prerendered }), prerendered }));
}
export function takeEarlyCompare(): Promise<{ cmp: FlowCompare; prerendered: boolean }> | null {
  const e = early; early = null; return e;
}

export interface FlowCompare {
  /** Resolves when the Flow edit's last beat ends or the player skips. */
  readonly done: Promise<void>;
  readonly ended: boolean;
  /** The beat the Flow side is on, and its clip's length (s). */
  readonly beat: number;
  readonly dur: number;
  /** Called as each Flow beat starts (the engine side follows it). */
  onBeat: ((i: number, dur: number) => void) | null;
  /** The engine's loading progress, shown in its half until it joins. */
  loading(pct: number, msg?: string): void;
  /** The engine is ready: its frame, halved, takes the right half. */
  engineIn(canvas: HTMLCanvasElement | null): void;
  /** This beat's set isn't built in the engine yet. */
  note(unbuilt: boolean): void;
  close(): void;
}

/**
 * The opening as it starts the moment the Chronicle ends: the Flow edit plays at once in the left half, with its own
 * sound (Sayo's voice once, from the Flow takes), while the engine finishes loading the valley in the background,
 * its progress in the right half. When the engine is ready, its film joins at the beat the Flow edit is on and
 * follows it beat by beat (campaign.ts wires onBeat to opening.followBeat).
 */
/** Beats (0-based) whose set isn't built in-engine yet: the pre-render shows the stand-in there (opening.ts `insert`). */
const ENGINE_UNBUILT = new Set<number>();   // every Flow shot has its in-engine twin now (flowTwins.ts)

export function playFlowCompare(opts: { engineClips?: boolean } = {}): FlowCompare {
  const root = document.createElement('div');
  root.id = 'introCompare';
  root.style.cssText = 'position:fixed;inset:0;z-index:9999;pointer-events:none;color:#f6ecd8;font:600 clamp(11px,1.05vw,15px)/1.3 system-ui,sans-serif';
  const bodyBg = document.body.style.background;
  document.body.style.background = '#000';
  // both halves are the engine's own frame halved (50vw × 50vh, whatever the window's shape)
  const panel = 'position:absolute;top:25vh;width:50vw;height:50vh;overflow:hidden';
  const left = document.createElement('div'); left.style.cssText = `${panel};left:0;background:#000`;
  const mk = () => {
    const v = document.createElement('video');
    v.playsInline = true; v.preload = 'auto';
    v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0';
    left.appendChild(v);
    return v;
  };
  const vids = [mk(), mk()];
  const cap = document.createElement('div');
  cap.style.cssText = 'position:absolute;left:4%;right:4%;bottom:5%;text-align:center;font:500 clamp(12px,1.3vw,20px)/1.35 Georgia,serif;text-shadow:0 2px 6px #000,0 0 14px #000';
  left.appendChild(cap);
  const right = document.createElement('div');
  right.style.cssText = `${panel};left:50vw;background:#000;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:10px;font-weight:500`;
  const ldMsg = document.createElement('div'); ldMsg.textContent = 'Loading the valley…';
  const ldBar = document.createElement('div'); ldBar.style.cssText = 'width:40%;height:3px;background:#ffffff22;border-radius:2px;overflow:hidden';
  const ldFill = document.createElement('div'); ldFill.style.cssText = 'height:100%;width:0;background:#f0c46a;transition:width .4s';
  ldBar.appendChild(ldFill); right.append(ldMsg, ldBar);
  // pre-rendered engine film: a second muted pair, kept in step with the Flow side
  const evids: HTMLVideoElement[] = [];
  if (opts.engineClips) {
    ldMsg.remove(); ldBar.remove();
    for (let k = 0; k < 2; k++) {
      const v = document.createElement('video');
      v.playsInline = true; v.preload = 'auto'; v.muted = true;
      v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0';
      right.appendChild(v); evids.push(v);
    }
  }
  const tag = (text: string, x: string, sub: string) => {
    const t = document.createElement('div');
    t.style.cssText = `position:absolute;left:${x};width:50vw;top:calc(25vh - 3.6em);text-align:center;letter-spacing:.08em`;
    t.innerHTML = `<span style="background:#000c;border:1px solid #f0c46a99;border-radius:4px;padding:4px 10px">${text}</span><div style="margin-top:6px;font-weight:400;opacity:.8;letter-spacing:0">${sub}</div>`;
    root.appendChild(t);
  };
  const early = document.createElement('div');
  early.style.cssText = 'position:absolute;left:50%;top:4vh;transform:translateX(-50%);width:min(760px,86vw);text-align:center;background:#000c;border:1px solid #f0c46acc;border-radius:8px;padding:10px 16px';
  early.innerHTML = `<div style="color:#f0c46a;letter-spacing:.14em">${EARLY_BUILD.title}</div><div style="margin-top:4px;font-weight:400;opacity:.9">${EARLY_BUILD.line}</div>`;
  root.appendChild(early);
  tag('FLOW EDIT', '0', 'Google Flow clips');
  tag('IN-ENGINE', '50vw', 'potential in-game look, if the models get good enough');
  const unbuilt = document.createElement('div');
  unbuilt.style.cssText = 'position:absolute;left:50vw;width:50vw;top:calc(75vh - 3em);text-align:center;opacity:0;transition:opacity .3s';
  unbuilt.innerHTML = '<span style="background:#000c;padding:5px 12px;border-radius:4px">this set isn\'t built in-engine yet</span>';
  const skipBtn = document.createElement('button');
  skipBtn.textContent = 'Skip ›';
  skipBtn.style.cssText = 'position:absolute;right:3vw;top:3vh;pointer-events:auto;min-height:44px;padding:10px 20px;border:1px solid #f0c46aaa;border-radius:6px;background:#000a;color:#f6ecd8;font:600 15px system-ui,sans-serif;cursor:pointer';
  root.append(left, right, unbuilt, skipBtn);
  document.body.appendChild(root);

  let idx = -1, ended = false, padRaf = 0, canvas: HTMLCanvasElement | null = null, canvasWas = '';
  let resolveDone = () => {};
  const done = new Promise<void>((r) => { resolveDone = r; });
  const src = (i: number) => `${BASE}I${String(i + 1).padStart(2, '0')}.mp4`;
  const esrc = (i: number) => `${BASE}engine/E${String(i + 1).padStart(2, '0')}.mp4`;
  const ctl: FlowCompare = {
    done,
    get ended() { return ended; },
    get beat() { return Math.max(0, idx); },
    get dur() { const v = vids[Math.max(0, idx) % 2]; return v.duration || 8; },
    onBeat: null,
    loading(pct, msg) { ldFill.style.width = `${pct}%`; if (msg) ldMsg.textContent = msg; },
    engineIn(c) {
      canvas = c; canvasWas = c?.style.transform ?? '';
      if (c) { c.style.transformOrigin = '50% 50%'; c.style.transform = 'translateX(25vw) scale(0.5)'; }
      right.style.transition = 'opacity .6s'; right.style.opacity = '0';
    },
    note(u) { unbuilt.style.opacity = u && right.style.opacity === '0' ? '1' : '0'; },
    close() {
      if (canvas) canvas.style.transform = canvasWas;
      document.body.style.background = bodyBg;
      root.style.transition = 'opacity .6s ease'; root.style.opacity = '0';
      window.setTimeout(() => { for (const v of [...vids, ...evids]) { v.removeAttribute('src'); v.load(); } root.remove(); }, 650);
    },
  };
  const end = () => {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(padRaf);
    removeEventListener('keydown', onKey, true);
    for (const v of [...vids, ...evids]) v.pause();
    skipBtn.remove(); cap.textContent = 'Entering Otsu-no-ura…'; cap.style.opacity = '0.75';
    resolveDone();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); e.stopImmediatePropagation(); end(); }
  };
  addEventListener('keydown', onKey, true);
  skipBtn.addEventListener('click', end);
  const padPoll = () => {
    for (const p of navigator.getGamepads?.() ?? []) if (p?.buttons[1]?.pressed) { end(); return; }
    padRaf = requestAnimationFrame(padPoll);
  };
  padRaf = requestAnimationFrame(padPoll);
  const next = () => {
    if (ended) return;
    idx++;
    if (idx >= FILM_LINES.length) { end(); return; }
    const cur = vids[idx % 2], other = vids[(idx + 1) % 2];
    if (!cur.src) cur.src = src(idx);
    cur.style.opacity = '1'; other.style.opacity = '0';
    other.pause();
    cap.textContent = FILM_LINES[idx];
    const beat = idx;
    const advance = () => { if (beat === idx) next(); };
    cur.onended = advance;
    cur.onerror = advance;
    const ecur = evids[idx % 2], eother = evids[(idx + 1) % 2];
    if (ecur) {
      if (!ecur.src) ecur.src = esrc(idx);
      ecur.currentTime = 0; ecur.style.opacity = '1'; eother.style.opacity = '0'; eother.pause();
      unbuilt.style.opacity = ENGINE_UNBUILT.has(idx) ? '1' : '0';
      void ecur.play().catch(() => {});
    }
    cur.ontimeupdate = () => {
      if (cur.duration && cur.currentTime >= cur.duration - 0.08) advance();
      // the engine clip is rendered to the Flow clip's length: hold it on the Flow side's clock
      if (ecur && beat === idx && Math.abs(ecur.currentTime - cur.currentTime) > 0.12) ecur.currentTime = cur.currentTime;
    };
    void cur.play().catch(() => { cur.muted = true; void cur.play().catch(next); });
    ctl.onBeat?.(idx, cur.duration || 8);
    if (idx + 1 < FILM_LINES.length) { other.src = src(idx + 1); other.load(); if (eother) { eother.src = esrc(idx + 1); eother.load(); } }
  };
  next();
  return ctl;
}
