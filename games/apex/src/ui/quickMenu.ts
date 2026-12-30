// Plajah Motorsport Apex: the in-drive quick menu (Start on a controller, Esc on a keyboard).
// Opening it pauses the drive and the race clock (region.ts skips stepDrive while it is open).
// Controller focus and A/B come from DriveInput's menu mode: region.ts reports the menu as an open panel, and
// inputs.ts scopes focus to #quickMenu first. This file only builds the panel and says which action was picked.

import { isGameFullscreen, onGameFullscreenChange, PlajahAndroidRuntimeBridge } from '../../../../playkit/platform/mobileStandard';

export type QuickAction = 'resume' | 'waypoint' | 'restart' | 'fullscreen' | 'leave' | 'settings' | 'exitxr';

export interface QuickMenuOpts {
  /** the race/mode label at the top, e.g. "Ironport Grand Circuit" or "Free roam" */
  title: () => string;
  /** whether Restart makes sense here (free roam has nothing to restart) */
  canRestart: () => boolean;
  /** the game is in a headset's view: the menu offers the way out of it, and leaves out the page's full screen */
  inHeadset?: () => boolean;
  onAction: (a: QuickAction) => void;
  onOpenChange?: (open: boolean) => void;
}

export interface QuickMenu {
  el: HTMLElement;
  open(): void;
  close(): void;
  toggle(): void;
  isOpen(): boolean;
}

const ITEMS: { a: QuickAction; label: string; sub: string }[] = [
  { a: 'resume', label: 'RESUME', sub: 'Back to the drive' },
  { a: 'waypoint', label: 'SET WAYPOINT', sub: 'Pick a spot on the map; the satnav guides you there' },
  { a: 'restart', label: 'RESTART', sub: 'Start this race or mode again from the grid' },
  { a: 'fullscreen', label: 'FULL SCREEN', sub: 'Toggle edge-to-edge full screen display' },
  { a: 'settings', label: 'SETTINGS', sub: 'Graphics, mobile performance, sound, controls' },
  { a: 'exitxr', label: 'EXIT IMMERSIVE', sub: 'Out of the headset view. The race stays paused' },
  { a: 'leave', label: 'LEAVE', sub: 'Back to the map menu' },
];

export function createQuickMenu(o: QuickMenuOpts): QuickMenu {
  const el = document.createElement('div');
  el.id = 'quickMenu';
  el.style.cssText = 'position:fixed;inset:0;z-index:40;display:none;align-items:center;justify-content:flex-start;overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;padding:max(20px,env(safe-area-inset-top)) max(18px,env(safe-area-inset-right)) max(20px,env(safe-area-inset-bottom)) max(24px,min(6vw,48px),env(safe-area-inset-left));background:linear-gradient(90deg,rgba(4,2,10,.88),rgba(4,2,10,.45) 60%,rgba(4,2,10,.15));backdrop-filter:blur(4px);font-family:Outfit,system-ui,sans-serif;color:#fff';
  const col = document.createElement('div');
  col.style.cssText = 'display:flex;flex-direction:column;gap:9px;width:min(380px,calc(100vw - 36px));margin:auto 0';
  const head = document.createElement('div');
  head.innerHTML = '<div style="font:600 10px Outfit;letter-spacing:.3em;color:#ff7ab8">PAUSED</div><div data-t style="font:700 clamp(20px,4vw,24px) Outfit;margin:4px 0 10px"></div>';
  col.appendChild(head);
  let armedAt = -Infinity;
  const disarm = () => {
    armedAt = -Infinity;
    const label = buttons.get('restart')?.querySelector('[data-lbl]');
    if (label) label.textContent = ITEMS.find(i => i.a === 'restart')!.label;
  };
  const buttons = new Map<QuickAction, HTMLButtonElement>();
  for (const it of ITEMS) {
    const b = document.createElement('button');
    b.dataset.a = it.a;
    b.style.cssText = 'text-align:left;padding:12px 18px;min-height:52px;border-radius:18px;border:1px solid rgba(255,255,255,.12);background:rgba(26,0,38,.72);color:#fff;cursor:pointer;touch-action:manipulation;transition:transform .15s cubic-bezier(.2,0,0,1),border-color .15s,background .15s';
    b.innerHTML = `<div data-lbl style="font:700 15px Outfit;letter-spacing:.14em">${it.label}</div><div style="font:400 12px Inter,sans-serif;color:rgba(255,255,255,.62);margin-top:3px">${it.sub}</div>`;
    const lit = (on: boolean): void => { b.style.transform = on ? 'translateX(8px)' : ''; b.style.borderColor = on ? '#ff2d9a' : 'rgba(255,255,255,.12)'; b.style.background = on ? 'rgba(255,45,154,.22)' : 'rgba(26,0,38,.72)'; };
    b.addEventListener('mouseenter', () => lit(true));
    b.addEventListener('mouseleave', () => { if (document.activeElement !== b) lit(false); });
    b.addEventListener('focus', () => lit(true));
    b.addEventListener('blur', () => lit(false));
    if (it.a === 'restart') b.addEventListener('blur', disarm);
    b.onclick = () => {
      if (it.a === 'restart') {
        const now = performance.now();
        if (now-armedAt > 3500) {
          armedAt = now;
          b.querySelector('[data-lbl]')!.textContent = 'CONFIRM RESTART';
          setTimeout(() => { if (armedAt === now) disarm(); },3500);
          return;
        }
        if (now-armedAt < 400) return;
      }
      disarm();
      PlajahAndroidRuntimeBridge.hapticPulse('light'); o.onAction(it.a);
    };
    buttons.set(it.a, b);
    col.appendChild(b);
  }
  const syncFsLabel = (active = isGameFullscreen()): void => {
    const lbl = buttons.get('fullscreen')?.querySelector<HTMLElement>('[data-lbl]');
    if (lbl) lbl.textContent = active ? 'EXIT FULL SCREEN' : 'FULL SCREEN';
  };
  onGameFullscreenChange(syncFsLabel);
  const hint = document.createElement('div');
  hint.className = 'ma-hint-desktop';
  hint.style.cssText = 'margin-top:8px;font:600 10px Outfit;letter-spacing:.16em;color:rgba(255,255,255,.55)';
  hint.textContent = 'Ⓐ SELECT  ·  Ⓑ / START RESUME  ·  ESC RESUME';
  col.appendChild(hint);
  el.appendChild(col);
  document.body.appendChild(el);

  let isOpenNow = false;
  function open(): void {
    if (isOpenNow) return;
    isOpenNow = true;
    (head.querySelector('[data-t]') as HTMLElement).textContent = o.title();
    const r = buttons.get('restart')!;
    r.style.display = o.canRestart() ? '' : 'none';
    const inXr = !!o.inHeadset?.(); buttons.get('exitxr')!.style.display = inXr ? '' : 'none'; buttons.get('fullscreen')!.style.display = inXr ? 'none' : '';
    hint.textContent = inXr ? 'POINT + TRIGGER  SELECT  ·  B OR ☰  RESUME' : 'Ⓐ SELECT  ·  Ⓑ / START RESUME  ·  ESC RESUME';
    syncFsLabel();
    el.style.display = 'flex';
    buttons.get('resume')!.focus({ preventScroll: true });
    o.onOpenChange?.(true);
  }
  function close(): void {
    if (!isOpenNow) return;
    disarm();
    isOpenNow = false;
    el.style.display = 'none';
    (document.activeElement as HTMLElement | null)?.blur?.();
    o.onOpenChange?.(false);
  }
  return { el, open, close, toggle: () => (isOpenNow ? close() : open()), isOpen: () => isOpenNow };
}
