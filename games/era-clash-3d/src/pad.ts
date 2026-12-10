// Xbox / standard-mapping gamepad for the 3D campaign. One map, built so a fight flows without reaching:
//
//   Left stick   move              L3 (click)   run on / off (a toggle: click again to walk)
//   Right stick  camera            R3 (click)   swing the camera behind Haru
//   X            punch             Y            kick
//   RT           katana            LT (hold)    block · a press just before the blow lands is a perfect block
//   B            roll / evade      A            jump
//   RB           interact · grab · throw        LB + RB      super (full meter)
//   D-pad ↑ → ↓  stance high / mid / low        D-pad ←      the Guiding Petals (once the shrine grants them)
//   View         map               Menu         pause
//   While someone speaks, A / X / B moves the scene on. Rumble on blows given and taken (off in Controls).
// Menus are driven by menuNav.ts (D-pad / stick, A confirm, B back, Menu resume); this file only acts in play.
import type * as THREE from 'three/webgpu';
import type { Action } from './binds';

export interface PadHooks {
  stick: THREE.Vector2;
  look(dYaw: number, dPitch: number): void;
  setRun(on: boolean): void;
  recenter(): void;
  press(a: Action): void;
  release(a: Action): void;
  pause(): void;
  map(): void;
  guide(): void;
  /** True when Haru is under the player's hand (playing, nothing open over the field). */
  playing(): boolean;
  /** A spoken scene is up: A / X / B advance it. */
  telling(): boolean;
  tellNext(): void;
  /** The map is open: B / View close it. */
  mapOpen(): boolean;
}

const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const RUMBLE_KEY = 'eraclash3d.rumble';

export class Pad {
  /** 'pad' once a pad button or stick moves; 'keys' again on a key or a mouse press. Drives the on-screen hints. */
  device: 'pad' | 'keys' = 'keys';
  running = false;
  rumbleOn = (() => { try { return localStorage.getItem(RUMBLE_KEY) !== '0'; } catch { return true; } })();
  onDevice: ((d: 'pad' | 'keys') => void) | null = null;
  onRun: ((on: boolean) => void) | null = null;
  private prev: boolean[] = [];
  private held = new Set<Action>();
  private superArmed = false;

  constructor(private h: PadHooks) {
    const toKeys = () => this.setDevice('keys');
    addEventListener('keydown', toKeys, true);
    addEventListener('mousedown', toKeys, true);
    addEventListener('gamepadconnected', () => this.setDevice('pad'));
  }
  setRumble(on: boolean) { this.rumbleOn = on; try { localStorage.setItem(RUMBLE_KEY, on ? '1' : '0'); } catch { /* */ } }
  private setDevice(d: 'pad' | 'keys') { if (this.device === d) return; this.device = d; this.onDevice?.(d); }
  private pad(): Gamepad | null { try { return [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.connected) ?? null; } catch { return null; } }

  /** A short shake on the pad: strong 0…1 for the heavy motor, ms long. */
  rumble(strong: number, ms = 120, weak = strong * 0.6) {
    if (!this.rumbleOn || this.device !== 'pad') return;
    const act = (this.pad() as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    act?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => {});
  }

  /** Once a frame. */
  poll() {
    const pad = this.pad();
    if (!pad) { this.releaseAll(); return; }
    const b = (i: number) => { const x = pad.buttons[i]; return !!x && (x.pressed || x.value > 0.45); };
    const edge = (i: number) => b(i) && !this.prev[i];
    const up = (i: number) => !b(i) && !!this.prev[i];
    const ax = (i: number) => { const v = pad.axes[i] ?? 0; return Math.abs(v) > 0.16 ? v : 0; };
    const any = pad.buttons.some((x) => x?.pressed) || [0, 1, 2, 3].some((i) => Math.abs(pad.axes[i] ?? 0) > 0.4);
    if (any) this.setDevice('pad');

    if (this.h.telling()) {
      if (edge(B.A) || edge(B.X) || edge(B.B)) this.h.tellNext();
      this.h.stick.set(0, 0);
      this.save(pad); return;
    }
    if (this.h.mapOpen()) {
      if (edge(B.B) || edge(B.VIEW)) this.h.map();
      this.save(pad); return;
    }
    if (!this.h.playing()) { this.releaseAll(); this.save(pad); return; }

    // move: a dead zone scaled back to 0…1 so a light push walks slowly and the edge is full speed
    const lx = ax(0), ly = ax(1), m = Math.hypot(lx, ly);
    const k = m > 0 ? Math.min(1, (m - 0.16) / 0.8) / m : 0;
    this.h.stick.set(lx * k, -ly * k);
    // run: L3 toggles; it stays on until L3 again (stopping doesn't drop it)
    if (edge(B.L3)) { this.running = !this.running; this.h.setRun(this.running); this.onRun?.(this.running); this.rumble(0.15, 40); }
    // camera: a curve so small pushes are fine aim and the edge turns quickly
    const rx = ax(2), ry = ax(3);
    if (rx || ry) this.h.look(-Math.sign(rx) * rx * rx * 0.075, -Math.sign(ry) * ry * ry * 0.04);
    if (edge(B.R3)) this.h.recenter();

    // the fight
    if (edge(B.X)) this.h.press('punch');
    if (edge(B.Y)) this.h.press('kick');
    if (edge(B.RT)) this.h.press('blade');
    if (edge(B.B)) this.h.press('roll');
    if (edge(B.A)) this.h.press('jump');
    this.hold('block', b(B.LT));
    // LB + RB: super. RB alone interacts (on press, unless LB is already held).
    if (b(B.LB) && b(B.RB) && (edge(B.LB) || edge(B.RB)) && !this.superArmed) { this.superArmed = true; this.h.press('super'); }
    else if (edge(B.RB) && !b(B.LB)) this.h.press('grab');
    if (!b(B.LB) && !b(B.RB)) this.superArmed = false;
    if (edge(B.UP)) this.h.press('stanceHigh');
    if (edge(B.RIGHT)) this.h.press('stanceMid');
    if (edge(B.DOWN)) this.h.press('stanceLow');
    if (edge(B.LEFT)) this.h.guide();
    if (edge(B.VIEW)) this.h.map();
    if (edge(B.MENU)) this.h.pause();
    void up;
    this.save(pad);
  }
  private hold(a: Action, on: boolean) {
    if (on && !this.held.has(a)) { this.held.add(a); this.h.press(a); }
    else if (!on && this.held.has(a)) { this.held.delete(a); this.h.release(a); }
  }
  private releaseAll() { for (const a of this.held) this.h.release(a); this.held.clear(); }
  private save(pad: Gamepad) { for (let i = 0; i < pad.buttons.length; i++) { const x = pad.buttons[i]; this.prev[i] = !!x && (x.pressed || x.value > 0.45); } }
}

/** A coloured button glyph, as on the pad. */
export const glyph = (k: 'A' | 'B' | 'X' | 'Y' | 'LB' | 'RB' | 'LT' | 'RT' | 'L3' | 'R3' | 'VIEW' | 'MENU' | 'DPAD' | 'LS' | 'RS') => `<span class="gp gp-${k}">${({ VIEW: '⧉', MENU: '≡', DPAD: '✚' } as Record<string, string>)[k] ?? k}</span>`;

/** The pad's whole layout, for the hint line and the Controls panel. */
export const PAD_ROWS: [string, string][] = [
  [glyph('LS'), 'Move'], [glyph('L3'), 'Run on / off (click the stick)'], [glyph('RS'), 'Camera'], [glyph('R3'), 'Camera behind Haru'],
  [glyph('X'), 'Punch'], [glyph('Y'), 'Kick'], [glyph('RT'), 'Katana'], [glyph('LT'), 'Block (hold) · perfect block just before the blow'],
  [glyph('B'), 'Roll / evade'], [glyph('A'), 'Jump'], [glyph('RB'), 'Interact · grab · throw'], [`${glyph('LB')}+${glyph('RB')}`, 'Super (full meter)'],
  [`${glyph('DPAD')} ↑ → ↓`, 'Stance: high / middle / low'], [`${glyph('DPAD')} ←`, 'Guiding Petals (after the shrine)'],
  [glyph('VIEW'), 'Map'], [glyph('MENU'), 'Pause'],
];
export function padHint() {
  return `${glyph('LS')} move · ${glyph('L3')} run · ${glyph('X')} punch · ${glyph('Y')} kick · ${glyph('RT')} katana · ${glyph('LT')} block · ${glyph('B')} roll · ${glyph('A')} jump · ${glyph('RB')} interact · ${glyph('LB')}+${glyph('RB')} super · ${glyph('MENU')} pause`;
}
