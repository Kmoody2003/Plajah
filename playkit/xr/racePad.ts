/**
 * Meta Touch (and any xr-standard) controllers as the pad a Plajah racing game already understands.
 *
 *   right trigger  go              left trigger  brake, then reverse
 *   left stick     steer           right stick   look around
 *   right grip     handbrake       left grip     look back (both while held)
 *   A              change camera   X             put the car back on the track
 *   B              replay          Y             the pause menu, and out of it again
 *   right stick in centre the view and the screen        left stick in  next radio station
 *
 * In menus and replays A, B, X and Y keep their usual meaning (A yes, B back) and the grips step left and right.
 */
type PadLike = Pick<Gamepad, 'axes' | 'buttons'>;
export interface PadSource { handedness: string; gamepad?: PadLike | null }

/**
 * A button means one thing while racing and another in a menu, so one that is still down when the layout changes must not count twice: B opens the replay
 * and would close it again in the same press. It does nothing until it is let go.
 */
export class HeldThrough {
  private racing: boolean | null = null;
  private readonly held = new Set<string>();
  /** the button's value, or 0 while it is held over from the other layout */
  read(hand: string, i: number, v: number): number { const k = hand + i; if (v < 0.3) this.held.delete(k); return this.held.has(k) ? 0 : v; }
  begin(racing: boolean, down: Iterable<string>): void { if (this.racing !== null && this.racing !== racing) for (const k of down) this.held.add(k); this.racing = racing; }
}

const value = (p: PadLike | null, i: number): number => { const b = p?.buttons[i]; return b ? Math.max(b.pressed ? 0.6 : 0, Math.min(1, b.value || 0)) : 0; };
const button = (v: number): GamepadButton => ({ pressed: v > 0.55, touched: v > 0.04, value: v });
/** the thumbstick is axes 2 and 3; 0 and 1 are a touchpad these controllers do not have */
const stick = (p: PadLike | null): [number, number] => (!p ? [0, 0] : p.axes.length >= 4 ? [p.axes[2] || 0, p.axes[3] || 0] : [p.axes[0] || 0, p.axes[1] || 0]);

/** `racing`: the car is being driven right now. Returns null when neither hand holds a controller. */
export function racePad(sources: Iterable<PadSource>, racing: boolean, now = performance.now(), pulse?: (strong: number, weak: number, ms: number) => void, over?: HeldThrough, paused = false): Gamepad | null {
  let l: PadLike | null = null, r: PadLike | null = null;
  for (const s of sources) { const g = s.gamepad; if (!g || g.buttons.length < 4) continue; if (s.handedness === 'left') l = g; else if (s.handedness === 'right') r = g; }
  if (!l && !r) return null;
  const face: [string, PadLike | null, number][] = [['r', r, 4], ['r', r, 5], ['l', l, 4], ['l', l, 5], ['l', l, 1], ['r', r, 1]];
  over?.begin(racing, face.filter(([, p, i]) => value(p, i) >= 0.3).map(([h, , i]) => h + i));
  const [a, bb, x, y, lg, rg] = face.map(([h, p, i]) => { const v = value(p, i); return over ? over.read(h, i, v) : v; });
  const b = new Array<number>(17).fill(0);
  b[7] = value(r, 0); b[6] = value(l, 0);
  if (racing) { b[0] = rg; b[1] = lg; b[3] = a; b[2] = bb; b[8] = x; b[9] = y; b[5] = value(l, 3); } else { b[0] = a; b[1] = bb; b[2] = x; b[paused ? 9 : 3] = y; b[4] = lg; b[5] = rg; }
  b[11] = value(r, 3);
  const ls = stick(l), rs = stick(r);
  return {
    id: 'Meta Touch controllers', index: 98, connected: true, timestamp: now, mapping: 'standard', axes: [ls[0], ls[1], rs[0], rs[1]], buttons: b.map(button),
    vibrationActuator: { playEffect: async (_t: string, p?: GamepadEffectParameters) => { pulse?.(p?.strongMagnitude ?? 0, p?.weakMagnitude ?? 0, p?.duration ?? 60); return 'complete'; }, reset: async () => 'complete' },
  } as unknown as Gamepad;
}
