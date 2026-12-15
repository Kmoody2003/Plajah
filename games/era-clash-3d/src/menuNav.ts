// D-pad / arrow-key / gamepad steering for the game's menus (story card, pause, end, controls): the way a television
// remote, a console pad, or a keyboard with no mouse reaches every button. Up/Down also scroll the tale.
// It only acts while one of those overlays is open, so it never touches the fight's own controls.

const OVERLAYS = ['#binds', '#pause', '#end', '#story', '#prologue'];   // topmost first
const visible = (el: Element) => (el as HTMLElement).offsetParent !== null || getComputedStyle(el as HTMLElement).position === 'fixed';
const focusables = (root: Element) => Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]')).filter((e) => visible(e) && e.offsetWidth > 0);

function openOverlay(): HTMLElement | null {
  for (const sel of OVERLAYS) {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) continue;
    if (sel === '#prologue') {
      if (!el.classList.contains('out') && getComputedStyle(el).display !== 'none') return el;
      continue;
    }
    if (el.classList.contains('on') || getComputedStyle(el).display !== 'none') return el;
  }
  return null;
}

/** Nearest focusable in a direction, by screen geometry. */
function neighbour(from: HTMLElement, all: HTMLElement[], dir: 'up' | 'down' | 'left' | 'right'): HTMLElement | null {
  const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null, bestScore = Infinity;
  for (const el of all) {
    if (el === from) continue;
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const dx = x - ax, dy = y - ay;
    const along = dir === 'up' ? -dy : dir === 'down' ? dy : dir === 'left' ? -dx : dx;
    if (along <= 2) continue;
    const across = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
    const score = along + across * 2.2;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}

function step(dir: 'up' | 'down' | 'left' | 'right'): boolean {
  const ov = openOverlay(); if (!ov) return false;
  const all = focusables(ov); if (!all.length) return false;
  let cur = document.activeElement as HTMLElement | null;
  if (!cur || !ov.contains(cur)) { (all.find((e) => e.id === 'stGo' || e.id === 'pResume' || e.id === 'endAgain') ?? all[all.length - 1]).focus(); return true; }
  // the tale: Up/Down scroll it first, and only leave it at its ends
  if (cur.id === 'stBody') {
    const max = cur.scrollHeight - cur.clientHeight;
    if (dir === 'down' && cur.scrollTop < max - 2) { cur.scrollBy({ top: Math.round(cur.clientHeight * 0.6), behavior: 'smooth' }); return true; }
    if (dir === 'up' && cur.scrollTop > 2) { cur.scrollBy({ top: -Math.round(cur.clientHeight * 0.6), behavior: 'smooth' }); return true; }
  }
  const next = neighbour(cur, all, dir);
  if (next) { next.focus(); next.scrollIntoView({ block: 'nearest' }); }
  return true;
}

let menuNavMounted = false;
export function mountMenuNav() {
  if (menuNavMounted) return;
  menuNavMounted = true;
  addEventListener('keydown', (e) => {
    const dir = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as const)[e.key as 'ArrowUp'];
    if (dir && !(e.target as HTMLElement)?.matches?.('input, textarea, select') && step(dir)) { e.preventDefault(); e.stopPropagation(); }
    else if ((e.key === 'Enter' || e.key === ' ') && openOverlay()) {
      const cur = document.activeElement as HTMLElement | null;
      if (cur && cur.tagName === 'BUTTON' && openOverlay()!.contains(cur)) { e.preventDefault(); e.stopPropagation(); cur.click(); }
    }
  }, true);

  // gamepad: D-pad and left stick steer (a held direction repeats: 260 ms, then every 110 ms), A confirms,
  // B goes back one level (closes the controls panel, resumes from pause, leaves the story card's tale), Menu
  // resumes, Y skips the narration. A press that opened a menu never also acts inside it: prev always holds
  // the real button state, so only a fresh press counts.
  const prev: Record<string, boolean> = {};
  let last = 0, repeating = false;
  const click = (sel: string) => { const el = document.querySelector<HTMLElement>(sel); if (el && el.offsetParent !== null) { el.click(); return true; } return false; };
  // polled on a timer, not per drawn frame: while shaders warm up behind the story card one frame can take
  // seconds, and a tap that falls between two frames was simply never seen
  const poll = () => {
    let pad: Gamepad | null = null;
    try { pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected) ?? null; } catch { /* */ }
    if (!pad) return;
    const now = performance.now();
    const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
    const btn = (i: number) => !!pad!.buttons[i]?.pressed;
    const held: Record<string, boolean> = {
      up: btn(12) || ay < -0.6, down: btn(13) || ay > 0.6, left: btn(14) || ax < -0.6, right: btn(15) || ax > 0.6,
      ok: btn(0), back: btn(1), skip: btn(3), start: btn(9),
    };
    const ov = openOverlay();
    if (ov) {
      let moved = false;
      for (const k of ['up', 'down', 'left', 'right'] as const) {
        if (!held[k]) continue;
        if (!prev[k]) { step(k); last = now; repeating = false; moved = true; }
        else if (now - last > (repeating ? 110 : 260)) { step(k); last = now; repeating = true; moved = true; }
      }
      void moved;
      if (held.ok && !prev.ok) { const cur = document.activeElement as HTMLElement | null; if (cur?.tagName === 'BUTTON' && ov.contains(cur)) cur.click(); else step('down'); }
      if (held.back && !prev.back) {
        if (ov.id === 'binds') click('#bdDone');
        else if (ov.id === 'pause') click('#pResume');
        else if (ov.id === 'story') (document.getElementById('stGo') as HTMLElement | null)?.focus();
        else if (ov.id === 'prologue') click('#prSkip');
      }
      if (held.start && !prev.start && ov.id === 'pause') click('#pResume');
      if (held.start && !prev.start && ov.id === 'story') click('#stGo');
      if (held.start && !prev.start && ov.id === 'prologue') click('#prSkip');
      if (held.skip && !prev.skip) click('#stSkip');
    }
    Object.assign(prev, held);
  };
  setInterval(poll, 16);

  // when an overlay opens, put focus on its primary button so the D-pad has somewhere to start
  let lastOv: HTMLElement | null = null;
  setInterval(() => {
    const ov = openOverlay();
    if (ov === lastOv) return;
    lastOv = ov;
    if (!ov) return;
    const all = focusables(ov);
    (all.find((e) => e.id === 'prBegin' || e.id === 'stGo' || e.id === 'pResume' || e.id === 'endAgain' || e.id === 'prSkip') ?? all[0])?.focus({ preventScroll: true });
  }, 250);
}
