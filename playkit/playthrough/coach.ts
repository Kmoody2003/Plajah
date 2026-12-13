// Playthrough tutorial runtime — teaches a first-party game by having the player actually do each thing,
// in the live game, one step at a time. Framework-free DOM overlay, so the standalone engines (Rift Realm,
// Era Clash 3D, Apex) and the React games (Kith Party, Firstlight) share it.
//
// A script (playkit/playthrough/scripts/*) is data: steps with the signal(s) that complete them. The game
// calls coach.signal('jump') at the place the action really happens; nothing polls game state.
//
// Rules it keeps (Ravencrest canon "Feel"): never blocks play, never stuck (every step can be skipped, a
// hint appears when a step stalls, and steps can time out to auto-advance), labels follow the input the
// player is actually using (keyboard / gamepad / touch), reduced motion respected, phase changes announced
// once to assistive tech.

export type InputKind = 'kbm' | 'pad' | 'touch';

export interface PlaythroughStep {
  /** Stable id; also the telemetry funnel key (must be listed in services/gameTelemetry/catalog.ts). */
  id: string;
  title: string;
  body: string;
  /** Per-input control labels shown as key chips. */
  kbm?: string[];
  pad?: string[];
  touch?: string[];
  /** Signal name(s) that complete the step — any of them. Omitted = an info step the player continues with a button. */
  until?: string | string[];
  /** How many signals are needed (e.g. 3 hits). Default 1. */
  count?: number;
  /** Show `hint` after this long without completing (default 20 s). */
  hintAfterMs?: number;
  hint?: string;
  /** Auto-advance after this long (marks phase 'skip'), so a broken hook can never trap the player. Default 90 s. */
  timeoutMs?: number;
  /** Only run this step when true at the moment it would start (e.g. a mode check). */
  when?: () => boolean;
}

export interface PlaythroughScript {
  game: string;
  /** Bump when the steps change enough that returning players should see the tutorial again. */
  version: string;
  title: string;
  accent?: string;
  /** Where step cards sit: 'top' (default), 'below-hud' (clear of a top health/score bar), 'bottom', or 'side'
   *  (a narrow card at the right edge, out of the middle of the screen). */
  placement?: 'top' | 'below-hud' | 'bottom' | 'side';
  /** Shrink a step card to its title and keys after this long, so it stops covering play (it grows again on the
   *  next step or a hover). Off when omitted. */
  compactAfterMs?: number;
  /** Fade the whole tutorial out when the player ignores it this long: no step done, no button pressed (default 25 s).
   *  It counts as dismissed, so it never comes back on its own (settings "Show tips again" still can). */
  idleFadeMs?: number;
  /** Gamepad button the player holds to put the tips away (standard mapping; default 11 = R3, the right stick click:
   *  a tap only recenters the camera / guards in our games, so holding it costs nothing) and its label. */
  padDismiss?: { button: number; label: string };
  intro?: { title: string; body: string };
  steps: PlaythroughStep[];
  outro?: { title: string; body: string };
}

export interface CoachOptions {
  script: PlaythroughScript;
  /** Telemetry sink — usually Telemetry.track. */
  track?: (name: string, props?: Record<string, string | number | boolean>) => void;
  /** Where the overlay mounts (default document.body). */
  container?: HTMLElement;
  /** The game can tell the coach which input is live; otherwise it watches key/pointer/gamepad events. */
  input?: () => InputKind | undefined;
  /** Called when the tutorial finishes or is skipped. */
  onFinish?: (result: { skipped: boolean; ms: number }) => void;
  /** Called when a step starts — games use it to stage things (spawn a dummy, show a ring). */
  onStep?: (step: PlaythroughStep, index: number) => void;
}

export interface Coach {
  /** Start if this player has never finished or dismissed this game's tips (or force). Returns whether it started.
   *  Games offer the replay in their settings (reset() + start({ force: true })) and call reset() when the player starts a new game from scratch. */
  start(opts?: { force?: boolean }): boolean;
  signal(name: string, n?: number): void;
  skip(): void;
  /** Hide without recording an outcome (e.g. the game opened its pause menu). */
  setHidden(hidden: boolean): void;
  readonly active: boolean;
  readonly stepId: string | null;
  isDone(): boolean;
  reset(): void;
  destroy(): void;
}

const keyFor = (s: PlaythroughScript) => `plajah.pt.${s.game}.${s.version}`;
/** Once a player finishes or dismisses a game's tips they stay gone, whatever later version of the script ships: only the game's settings
 *  (replay) or a new game from scratch (coach.reset()) bring them back. One flag per game, not per version. */
const gameKeyFor = (s: PlaythroughScript) => `plajah.pt.${s.game}`;
const store = {
  get(k: string) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* */ } },
};

const CSS = `
.pt-root{position:fixed;inset:0;pointer-events:none;z-index:2147483000;font-family:Inter,system-ui,-apple-system,Segoe UI,sans-serif;color:#f5f3ff}
.pt-card{position:absolute;left:50%;top:max(14px,env(safe-area-inset-top));transform:translateX(-50%);width:min(440px,calc(100vw - 24px));
  background:rgba(10,8,20,.82);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.14);
  border-left:4px solid var(--pt-accent,#a78bfa);border-radius:14px;padding:12px 14px 12px 14px;box-shadow:0 10px 30px rgba(0,0,0,.45);pointer-events:none;
  transition:opacity .25s,transform .25s}
.pt-root.pt-below-hud .pt-card.pt-step{top:max(96px,14vh)}
.pt-root.pt-bottom .pt-card.pt-step{top:auto;bottom:max(96px,env(safe-area-inset-bottom))}
.pt-root.pt-side .pt-card.pt-step{left:auto;right:max(14px,env(safe-area-inset-right));top:max(120px,24vh);transform:none;width:min(300px,calc(100vw - 24px))}
.pt-root.pt-side .pt-card.pt-step.pt-hide{transform:translateX(8px)}
.pt-card.pt-compact .pt-body,.pt-card.pt-compact .pt-hint,.pt-card.pt-compact .pt-dots{display:none}
.pt-card.pt-compact{opacity:.72;padding:8px 12px}
.pt-card.pt-compact:hover{opacity:1}
.pt-card.pt-fade{opacity:0;transition:opacity 1.2s}
.pt-card.pt-hide{opacity:0;transform:translate(-50%,-8px);pointer-events:none}
.pt-card.pt-center{top:50%;transform:translate(-50%,-50%);width:min(480px,calc(100vw - 24px));padding:20px}
.pt-top{display:flex;align-items:center;gap:8px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:rgba(245,243,255,.7)}
.pt-top b{color:var(--pt-accent,#a78bfa);font-weight:800}
.pt-dots{display:flex;gap:4px;margin-left:auto}
.pt-dots i{width:6px;height:6px;border-radius:50%;background:rgba(255,255,255,.22)}
.pt-dots i.on{background:var(--pt-accent,#a78bfa)}
.pt-dots i.done{background:rgba(255,255,255,.7)}
.pt-title{font-size:18px;font-weight:800;margin:6px 0 2px;line-height:1.2}
.pt-body{font-size:14px;line-height:1.45;color:rgba(245,243,255,.88)}
.pt-keys{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.pt-keys span{font:700 12px/1 ui-monospace,Consolas,monospace;padding:6px 8px;border-radius:7px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.22);border-bottom-width:3px}
.pt-hint{margin-top:8px;font-size:13px;color:#fde68a;display:none}
.pt-hint.on{display:block}
.pt-count{font-size:12px;color:rgba(245,243,255,.7);margin-top:6px}
.pt-row{display:flex;gap:8px;margin-top:12px;justify-content:flex-end;flex-wrap:wrap}
.pt-btn{pointer-events:auto;cursor:pointer;min-height:36px;padding:8px 14px;border-radius:9px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:inherit;font:600 13px Inter,system-ui,sans-serif}
.pt-btn:hover{background:rgba(255,255,255,.16)}
.pt-btn:focus-visible{outline:2px solid var(--pt-accent,#a78bfa);outline-offset:2px}
.pt-btn.pt-primary{background:var(--pt-accent,#a78bfa);border-color:transparent;color:#120a24}
.pt-skip{pointer-events:auto;position:absolute;top:6px;right:8px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);border-radius:7px;color:rgba(245,243,255,.8);font:600 11px Inter,system-ui,sans-serif;cursor:pointer;padding:4px 6px;letter-spacing:.06em;text-transform:uppercase}
.pt-skip:hover{color:#fff}
.pt-card.pt-step .pt-top{padding-right:92px}
.pt-card.pt-intro .pt-top{padding-right:0}
.pt-check{display:inline-block;margin-left:6px;color:#86efac;animation:pt-pop .35s ease-out}
@keyframes pt-pop{0%{transform:scale(.4);opacity:0}100%{transform:scale(1);opacity:1}}
@media (prefers-reduced-motion:reduce){.pt-card,.pt-check{transition:none;animation:none}}
.pt-skip .pt-ring{display:inline-block;width:10px;height:10px;margin-left:6px;border-radius:50%;vertical-align:-1px;background:conic-gradient(var(--pt-accent,#a78bfa) calc(var(--pt-hold,0)*1turn),rgba(255,255,255,.2) 0)}
.pt-padhint{margin-top:8px;font-size:12px;color:rgba(245,243,255,.7)}
.pt-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
`;

export function createCoach(opts: CoachOptions): Coach {
  const { script } = opts;
  const track = opts.track ?? (() => {});
  const host = opts.container ?? document.body;
  let root: HTMLDivElement | null = null, card: HTMLDivElement | null = null, live: HTMLDivElement | null = null;
  let active = false, hidden = false, idx = -1, got = 0, t0 = 0, stepT0 = 0, completing = false;
  let hintTimer = 0, timeoutTimer = 0, advanceTimer = 0, compactTimer = 0, idleTimer = 0;
  let lastInput: InputKind = matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'kbm';
  const steps = () => script.steps;

  // ── input detection (labels follow what the player is actually using) ──
  const onKey = () => { if (lastInput !== 'kbm') { lastInput = 'kbm'; rerender(); } };
  const onPointer = (e: PointerEvent) => { const k: InputKind = e.pointerType === 'touch' ? 'touch' : 'kbm'; if (k !== lastInput) { lastInput = k; rerender(); } };
  const onPad = () => { if (lastInput !== 'pad') { lastInput = 'pad'; rerender(); } };
  let padPoll = 0;
  const dismissBtn = script.padDismiss?.button ?? 11, dismissLabel = script.padDismiss?.label ?? 'R3';
  const HOLD_MS = 900;
  let holdT0 = 0;
  const setHold = (k: number) => { card?.style.setProperty('--pt-hold', String(k)); };
  const pollPad = () => {
    const pads = navigator.getGamepads?.() ?? [];
    let held = false;
    for (const p of pads) {
      if (!p) continue;
      if (p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > 0.5)) onPad();
      if (p.buttons[dismissBtn]?.pressed) held = true;
    }
    // hold the dismiss button to put the tips away (a controller player has no mouse for the Skip button)
    if (!active || hidden || !held) { if (holdT0) { holdT0 = 0; setHold(0); } return; }
    if (!holdT0) holdT0 = performance.now();
    const k = (performance.now() - holdT0) / HOLD_MS;
    setHold(Math.min(1, k));
    if (k >= 1) { holdT0 = 0; finish(true); }
  };
  const inputKind = (): InputKind => opts.input?.() ?? lastInput;

  const clearTimers = () => { clearTimeout(hintTimer); clearTimeout(timeoutTimer); clearTimeout(advanceTimer); clearTimeout(compactTimer); };

  function mount() {
    if (root) return;
    if (!document.getElementById('pt-style')) {
      const st = document.createElement('style'); st.id = 'pt-style'; st.textContent = CSS; document.head.appendChild(st);
    }
    root = document.createElement('div'); root.className = 'pt-root' + (script.placement && script.placement !== 'top' ? ` pt-${script.placement}` : '');
    root.style.setProperty('--pt-accent', script.accent ?? '#a78bfa');
    card = document.createElement('div'); card.className = 'pt-card pt-hide'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', script.title + ' tutorial');
    live = document.createElement('div'); live.className = 'pt-sr'; live.setAttribute('aria-live', 'polite');
    root.append(card, live); host.appendChild(root);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('gamepadconnected', onPad);
    padPoll = window.setInterval(pollPad, 50);
  }
  function unmount() {
    clearTimers(); clearTimeout(idleTimer); clearInterval(padPoll);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onPointer, true);
    window.removeEventListener('gamepadconnected', onPad);
    root?.remove(); root = card = live = null;
  }
  const announce = (s: string) => { if (live) live.textContent = s; };
  const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

  function button(label: string, primary: boolean, fn: () => void) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pt-btn' + (primary ? ' pt-primary' : ''); b.textContent = label;
    b.addEventListener('click', e => { e.stopPropagation(); b.blur(); poke(); fn(); });
    // A click on a button must not feed the game. Keys are different: the card never takes focus, and a key on a
    // button (one the player tabbed to) still reaches the game, or a focused button would hold the car at the line.
    b.addEventListener('pointerdown', e => e.stopPropagation());
    return b;
  }

  let center: [string, string, HTMLButtonElement[]] | null = null;
  function renderCenter(title: string, body: string, actions: HTMLButtonElement[]) {
    if (!card) return;
    center = [title, body, actions];
    card.className = 'pt-card pt-step pt-intro';                                 // out of the way like a step: never a modal over play
    card.innerHTML = `<div class="pt-top"><b>${esc(script.title)}</b> · Playthrough</div><div class="pt-title">${esc(title)}</div><div class="pt-body">${esc(body)}</div>`;
    const row = document.createElement('div'); row.className = 'pt-row'; row.append(...actions); card.appendChild(row);
    if (inputKind() === 'pad') card.insertAdjacentHTML('beforeend', `<div class="pt-padhint">Hold ${esc(dismissLabel)} to hide tips <span class="pt-ring" style="display:inline-block;width:10px;height:10px;border-radius:50%;vertical-align:-1px;background:conic-gradient(var(--pt-accent,#a78bfa) calc(var(--pt-hold,0)*1turn),rgba(255,255,255,.2) 0)"></span></div>`);
    if (hidden) card.classList.add('pt-hide');
    announce(`${title}. ${body}`);
  }

  function renderStep(justDone = false) {
    const s = steps()[idx];
    if (!card || !s) return;
    const kind = inputKind();
    const keys = (kind === 'pad' ? s.pad : kind === 'touch' ? s.touch : s.kbm) ?? s.kbm ?? [];
    const need = s.count ?? 1;
    const compact = !justDone && !!card.classList.contains('pt-compact');
    card.className = 'pt-card pt-step' + (hidden ? ' pt-hide' : '') + (compact ? ' pt-compact' : '');
    const dots = steps().map((_, i) => `<i class="${i < idx ? 'done' : i === idx ? 'on' : ''}"></i>`).join('');
    card.innerHTML =
      `<div class="pt-top"><b>${idx + 1}/${steps().length}</b> ${esc(script.title)}<span class="pt-dots">${dots}</span></div>` +
      `<div class="pt-title">${esc(s.title)}${justDone ? '<span class="pt-check" aria-hidden="true">✓</span>' : ''}</div>` +
      `<div class="pt-body">${esc(s.body)}</div>` +
      (keys.length ? `<div class="pt-keys">${keys.map(k => `<span>${esc(k)}</span>`).join('')}</div>` : '') +
      (need > 1 ? `<div class="pt-count">${Math.min(got, need)} / ${need}</div>` : '') +
      `<div class="pt-hint">${esc(s.hint ?? '')}</div>`;
    const skip = document.createElement('button'); skip.type = 'button'; skip.className = 'pt-skip'; skip.title = 'Turn the tutorial off';
    if (kind === 'pad') { skip.textContent = `Hold ${dismissLabel} · hide tips`; skip.appendChild(Object.assign(document.createElement('span'), { className: 'pt-ring' })); }
    else skip.textContent = '✕ Skip tips';
    skip.addEventListener('click', e => { e.stopPropagation(); skip.blur(); finish(true); });
    skip.addEventListener('pointerdown', e => e.stopPropagation());
    card.appendChild(skip);
    if (!s.until) { const row = document.createElement('div'); row.className = 'pt-row'; row.append(button('Got it', true, () => complete())); card.appendChild(row); }
  }
  /** the player engaged (a step done, a button): the idle fade starts over */
  function poke() {
    clearTimeout(idleTimer);
    if (!active) return;
    idleTimer = window.setTimeout(() => {
      if (!active || hidden) { poke(); return; }                                  // a paused game is not the player ignoring it
      card?.classList.add('pt-fade');
      // recorded as a skip by finish(): the telemetry catalog has no separate idle event
      window.setTimeout(() => finish(true), 1200);
    }, script.idleFadeMs ?? 25_000);
  }
  function rerender() {
    if (!active) return;
    if (idx >= 0 && idx < steps().length) renderStep();
    else if (center) renderCenter(...center);                                     // the intro / outro: its controller hint follows the live input too
  }

  function begin() {
    t0 = performance.now();
    track('tutorial_start', { version: script.version });
    goto(0);
  }

  function goto(i: number) {
    clearTimers();
    while (i < steps().length && steps()[i].when && !steps()[i].when!()) i++;
    if (i >= steps().length) return outro();
    center = null; idx = i; got = 0; stepT0 = performance.now(); completing = false;
    const s = steps()[idx];
    track('tutorial_step', { step: s.id, phase: 'shown', i: idx });
    card?.classList.remove('pt-compact');   // a new step shows in full
    renderStep();
    if (script.compactAfterMs) compactTimer = window.setTimeout(() => card?.classList.add('pt-compact'), script.compactAfterMs);
    announce(`Step ${idx + 1} of ${steps().length}: ${s.title}. ${s.body}`);
    opts.onStep?.(s, idx);
    if (s.until) {
      hintTimer = window.setTimeout(() => {
        if (!s.hint || !card) return;
        card.querySelector('.pt-hint')?.classList.add('on');
        track('tutorial_step', { step: s.id, phase: 'hint' });
        announce(s.hint);
      }, s.hintAfterMs ?? 20_000);
      timeoutTimer = window.setTimeout(() => complete('skip'), s.timeoutMs ?? 90_000);
    }
  }

  function complete(phase: 'done' | 'skip' = 'done') {
    const s = steps()[idx];
    if (!s || completing) return;
    completing = true;
    clearTimers();
    track('tutorial_step', { step: s.id, phase, ms: Math.round(performance.now() - stepT0) });
    if (phase === 'done' && s.until) {
      renderStep(true);
      const reduce = matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      advanceTimer = window.setTimeout(() => goto(idx + 1), reduce ? 250 : 700);
    } else goto(idx + 1);
  }

  function outro() {
    idx = steps().length;
    if (script.outro) renderCenter(script.outro.title, script.outro.body, [button("Let's go", true, () => finish(false))]);
    else finish(false);
  }

  function finish(skipped: boolean) {
    if (!active) return;
    const ms = Math.round(performance.now() - t0);
    if (skipped && idx >= 0 && idx < steps().length) track('tutorial_step', { step: steps()[idx].id, phase: 'skip', ms: Math.round(performance.now() - stepT0) });
    track('tutorial_done', { skipped, ms, at: idx >= 0 && idx < steps().length ? steps()[idx].id : 'end' });
    store.set(keyFor(script), skipped ? 'skipped' : 'done');
    store.set(gameKeyFor(script), skipped ? 'skipped' : 'done');
    active = false; idx = -1;
    card?.classList.add('pt-hide');
    window.setTimeout(unmount, 300);
    opts.onFinish?.({ skipped, ms });
  }

  return {
    start({ force = false } = {}) {
      const forced = force || (typeof location !== 'undefined' && /[?&]tutorial=1\b/.test(location.search));
      if (active || (!forced && (store.get(keyFor(script)) || store.get(gameKeyFor(script))))) return false;
      active = true; hidden = false; mount(); poke();
      if (script.intro) {
        renderCenter(script.intro.title, script.intro.body, [
          button('Skip', false, () => { t0 = performance.now(); track('tutorial_start', { version: script.version }); finish(true); }),
          button('Show me', true, begin),
        ]);
      } else begin();
      return true;
    },
    signal(name: string, n = 1) {
      if (!active || completing || idx < 0 || idx >= steps().length) return;
      const s = steps()[idx];
      const until = s.until == null ? [] : Array.isArray(s.until) ? s.until : [s.until];
      if (!until.includes(name) || performance.now() - stepT0 < 250) return;   // ignore the press that dismissed the previous step
      got += n;
      poke();
      if (got >= (s.count ?? 1)) complete();
      else renderStep();
    },
    skip() { finish(true); },
    setHidden(h: boolean) { hidden = h; card?.classList.toggle('pt-hide', h); },
    get active() { return active; },
    get stepId() { return active && idx >= 0 && idx < steps().length ? steps()[idx].id : null; },
    isDone() { return !!(store.get(keyFor(script)) || store.get(gameKeyFor(script))); },
    reset() { store.del(keyFor(script)); store.del(gameKeyFor(script)); },
    destroy() { active = false; unmount(); },
  };
}
