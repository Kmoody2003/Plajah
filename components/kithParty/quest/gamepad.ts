/**
 * Kith Quest controller support (standard-mapping gamepads: Xbox, PlayStation, Switch Pro, 8BitDo…).
 * - Uses whichever pad was touched last, so a second controller or a reconnect just works.
 * - Radial dead zone with rescale: small stick drift is ignored, full tilt still reaches 1.
 * - Rumble through the Gamepad vibration actuator where the browser has one (Chrome/Edge).
 * - Menu navigation: stick / d-pad moves focus between buttons, Ⓐ presses, Ⓑ goes back, Start pauses.
 */
import {useEffect, useRef, useState, type RefObject} from 'react';

// standard mapping button indices
export const PAD = {A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15} as const;

export interface PadFrame {
 x: number; y: number;
 jump: boolean; attack: boolean; dash: boolean; special: boolean; pound: boolean;
 start: boolean; back: boolean;
 id: string;
}

const DEAD = .22;
function radial(x: number, y: number): [number, number] {
 const m = Math.hypot(x, y);
 if (m < DEAD) return [0, 0];
 const k = Math.min(1, (m - DEAD) / (1 - DEAD)) / m;
 return [x * k, y * k];
}

let activeIndex = -1;
let lastStamp = 0;
const pressed = (p: Gamepad, i: number) => { const b = p.buttons[i]; return !!b && (b.pressed || b.value > .5); };

/** The pad the player is actually using: the one with the newest input timestamp that has a button or stick engaged. */
export function activePad(): Gamepad | null {
 if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
 const pads = [...navigator.getGamepads()].filter((p): p is Gamepad => !!p && p.connected);
 if (!pads.length) { activeIndex = -1; return null; }
 for (const p of pads) {
  const busy = p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > .5);
  if (busy && p.timestamp >= lastStamp) { activeIndex = p.index; lastStamp = p.timestamp; }
 }
 return pads.find(p => p.index === activeIndex) || pads[0];
}

export function readPad(): PadFrame | null {
 const p = activePad();
 if (!p) return null;
 const [sx, sy] = radial(p.axes[0] || 0, p.axes[1] || 0);
 const dx = (pressed(p, PAD.RIGHT) ? 1 : 0) - (pressed(p, PAD.LEFT) ? 1 : 0);
 const dy = (pressed(p, PAD.DOWN) ? 1 : 0) - (pressed(p, PAD.UP) ? 1 : 0);
 return {
  x: dx || sx, y: dy || sy,
  jump: pressed(p, PAD.A),
  attack: pressed(p, PAD.X),
  dash: pressed(p, PAD.B) || pressed(p, PAD.RB) || pressed(p, PAD.RT),
  special: pressed(p, PAD.Y) || pressed(p, PAD.LB),
  pound: pressed(p, PAD.LT),
  start: pressed(p, PAD.START),
  back: pressed(p, PAD.BACK),
  id: p.id,
 };
}

type Rumble = 'tap' | 'hurt' | 'die' | 'pound' | 'boss' | 'chest' | 'clear';
const RUMBLE: Record<Rumble, [number, number, number]> = {
 // duration ms, strong (low) motor, weak (high) motor
 tap: [40, 0, .35], hurt: [140, .45, .6], die: [380, .8, .5], pound: [110, .7, .2], boss: [90, .5, .3], chest: [220, .2, .7], clear: [500, .35, .55],
};
let rumbleOn = true;
export function setRumble(on: boolean) { rumbleOn = on; }
export function rumble(kind: Rumble) {
 if (!rumbleOn) return;
 const p = activePad() as (Gamepad & {vibrationActuator?: {playEffect?: (t: string, o: object) => Promise<unknown>}}) | null;
 const [duration, strongMagnitude, weakMagnitude] = RUMBLE[kind];
 p?.vibrationActuator?.playEffect?.('dual-rumble', {duration, strongMagnitude, weakMagnitude, startDelay: 0}).catch(() => { /* unsupported */ });
}

/** Friendly controller name for the "connected" toast. */
export function padName(id: string) {
 const s = id.toLowerCase();
 if (/xbox|xinput|045e/.test(s)) return 'Xbox controller';
 if (/dualsense|dualshock|playstation|054c/.test(s)) return 'PlayStation controller';
 if (/pro controller|switch|057e/.test(s)) return 'Switch Pro controller';
 if (/8bitdo/.test(s)) return '8BitDo controller';
 return 'Controller';
}

/** True while the player's last input came from a gamepad (switches on-screen prompts to pad glyphs). */
export function usePadActive(): [boolean, string | null] {
 const [on, setOn] = useState(false);
 const [toast, setToast] = useState<string | null>(null);
 useEffect(() => {
  let raf = 0, t: number | undefined;
  const conn = (e: GamepadEvent) => { setOn(true); setToast(`${padName(e.gamepad.id)} connected`); window.clearTimeout(t); t = window.setTimeout(() => setToast(null), 2600); };
  const disc = (e: GamepadEvent) => { setToast(`${padName(e.gamepad.id)} disconnected`); window.clearTimeout(t); t = window.setTimeout(() => setToast(null), 2600); if (!activePad()) setOn(false); };
  const kb = () => setOn(false);
  const tick = () => { raf = requestAnimationFrame(tick); const p = activePad(); if (p && (p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > .5))) setOn(true); };
  raf = requestAnimationFrame(tick);
  window.addEventListener('gamepadconnected', conn); window.addEventListener('gamepaddisconnected', disc);
  window.addEventListener('keydown', kb); window.addEventListener('pointerdown', kb);
  return () => { cancelAnimationFrame(raf); window.clearTimeout(t); window.removeEventListener('gamepadconnected', conn); window.removeEventListener('gamepaddisconnected', disc); window.removeEventListener('keydown', kb); window.removeEventListener('pointerdown', kb); };
 }, []);
 return [on, toast];
}

const FOCUSABLE = 'button:not(:disabled), [role="radio"]:not([aria-disabled="true"]), a[href]';

function visible(el: HTMLElement) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }

/** Move focus to the nearest focusable element in a direction (spatial navigation). */
function moveFocus(root: HTMLElement, dx: number, dy: number) {
 const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
 if (!all.length) return;
 const cur = document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement : null;
 if (!cur) { focusEl(all.find(e => e.dataset.padDefault !== undefined) || all[0]); return; }
 const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
 let best: HTMLElement | null = null, bestScore = Infinity;
 for (const el of all) {
  if (el === cur) continue;
  const b = el.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
  const vx = bx - ax, vy = by - ay;
  const along = vx * dx + vy * dy;
  if (along <= 4) continue;
  const across = Math.abs(vx * dy - vy * dx);
  const score = along + across * 2.2;
  if (score < bestScore) { bestScore = score; best = el; }
 }
 if (best) focusEl(best);
}
function focusEl(el: HTMLElement) {
 el.focus({preventScroll: false, focusVisible: true} as FocusOptions);
 el.scrollIntoView({block: 'nearest', inline: 'nearest'});
}

/**
 * Pad-driven menu navigation for a screen. Stick / d-pad moves focus (with key-repeat),
 * Ⓐ clicks the focused control, Ⓑ calls onBack, Start calls onStart (or presses Ⓐ when not given).
 */
export function usePadMenu(root: RefObject<HTMLElement | null>, opts: {enabled: boolean; onBack?: () => void; onStart?: () => void}) {
 const o = useRef(opts); o.current = opts;
 useEffect(() => {
  if (!opts.enabled) return;
  let raf = 0, held: {dx: number; dy: number; next: number} | null = null;
  // swallow whatever was held when the menu opened (so the jump that cleared a stage doesn't click "Next")
  let prevA = true, prevB = true, prevS = true;
  const tick = (now: number) => {
   raf = requestAnimationFrame(tick);
   const p = activePad(), el = root.current;
   if (!p || !el || !o.current.enabled) return;
   const [sx, sy] = radial(p.axes[0] || 0, p.axes[1] || 0);
   let dx = (pressed(p, PAD.RIGHT) ? 1 : 0) - (pressed(p, PAD.LEFT) ? 1 : 0), dy = (pressed(p, PAD.DOWN) ? 1 : 0) - (pressed(p, PAD.UP) ? 1 : 0);
   if (!dx && !dy) { if (Math.abs(sx) > .55 && Math.abs(sx) >= Math.abs(sy)) dx = Math.sign(sx); else if (Math.abs(sy) > .55) dy = Math.sign(sy); }
   if (dx || dy) {
    if (!held || held.dx !== dx || held.dy !== dy) { moveFocus(el, dx, dy); held = {dx, dy, next: now + 380}; }
    else if (now >= held.next) { moveFocus(el, dx, dy); held.next = now + 120; }
   } else held = null;
   const A = pressed(p, PAD.A), B = pressed(p, PAD.B), S = pressed(p, PAD.START);
   if (A && !prevA) {
    const f = document.activeElement instanceof HTMLElement && el.contains(document.activeElement) ? document.activeElement : null;
    if (f) { f.click(); rumble('tap'); } else moveFocus(el, 0, 1);
   }
   if (B && !prevB) o.current.onBack?.();
   if (S && !prevS) { if (o.current.onStart) o.current.onStart(); else { const f = document.activeElement; if (f instanceof HTMLElement && el.contains(f)) f.click(); } }
   prevA = A; prevB = B; prevS = S;
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
 }, [opts.enabled, root]);
}

/** Button glyphs for prompts. */
export const GLYPH = {jump: 'Ⓐ', attack: 'Ⓧ', dash: 'Ⓑ', special: 'Ⓨ', pound: 'LT', pause: '☰'};
