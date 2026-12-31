// Full Console-Grade Gamepad & Touch Input Controller for Plajah Motorsport: Apex.
//
// Supports Xbox, PlayStation DualSense/DualShock, Switch Pro, 8BitDo & generic HID/DirectInput controllers
// across EVERY screen — Map Overview, Circuit Briefings, Settings Audio/Graphics Sliders, Driving,
// Cop Pursuit, Broadcast Replay, Photo Mode, and Post-Race Results — with zero keyboard/mouse required!
//
// Driving controls:
//   Left Stick          Analog steering (smooth center curve, DEAD = 0.10)
//   RT (R2)             Analog throttle (+ DirectInput axis fallback)
//   LT (L2)             Analog brake / reverse (+ DirectInput axis fallback)
//   Right Stick         360° free-look camera (R3 click = recenter)
//   A (Cross)           Handbrake / drift
//   B (Circle)          Hold to look back
//   X (Square)          Instant Broadcast Replay (P)
//   Y (Triangle)        Cycle Camera View (C)
//   LB / RB (L1 / R1)   Previous / Next Chora Radio station ([ / ])
//   D-Pad Up / Down     Racing Line (L) / Photo Mode (K)
//   D-Pad Left / Right  Police Siren (G) / Siren Tone (T)
//   L3                  Police Air Horn (H)
//   View / Back (8)     Reset Car on Track (R)
//   Menu / Start (9)    Open / Close In-Race Settings Mixer (adjust Music/Engine/SFX live!)
//
// On foot (footOn(): out of the car, walking about) the pad changes to the third-person layout of Era Clash / Vesselbound:
//   Left Stick          Move, camera-relative and analog (a light push walks)   → moveX / moveY
//   Right Stick         Turn the camera (R3 swings it in behind)                → lookX / lookY, recenterCam
//   A                   Jump (again in the air: double jump; hold: glide)
//   L3 (click) or RT    Sprint (L3 latches until the stick is let go)           → sprint
//   X                   Use / talk / fish / climb (E)     Y   First / third person (V)
//   D-Pad Left          Back into the vehicle (G)         D-Pad Down   Photo Mode (K)
//   View / Back         Fishing Journal (J)
// The car's buttons (handbrake, look back, replay, camera cycle, reset, horn, racing line) are off while on foot.
//
// Menu / Settings / Map Overview / Results:
//   Left Stick / D-Pad  Navigate cards, buttons, sliders & dropdowns (glowing .gp-focus ring)
//   Left / Right        Adjust focused range slider (Music, Engine, SFX, Solar clock) or cycle dropdown
//   A (Cross)           Activate / Select / START RACE
//   B (Circle)          Close Settings / Back / Return to Map (Escape)
//   Right Stick + LT/RT Orbit & zoom the 3D World Map smoothly
//   Menu / Start        Toggle Settings panel from anywhere

import {
  getActiveInputMode,
  installInputModeDetector,
  PlajahAndroidRuntimeBridge,
} from '../../../playkit/platform/mobileStandard';
import {
  createPlajahTouchController,
  type ControllerSchemeTier,
  type CustomControllerScheme,
  type PlajahTouchControllerHandle,
} from '../../../playkit/platform/plajahTouchController';

export interface DriveAxes {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  /** true when active steering comes from an analog gamepad stick or touch slider (already shaped; avoids double-curving) */
  analogSteer: boolean;
  /** true when throttle/brake come from analog gamepad triggers (RT/LT), vs binary touch/keyboard buttons */
  analogPedals: boolean;
  lookX: number;
  lookY: number;
  /** left stick Y, + pushed forward (live driving only): the flight stick's pitch, the helicopter's cyclic, a skydiver's track */
  stickY: number;
  /** on foot: the left stick, x right / y forward (shaped, 0 in a dead zone) */
  moveX: number;
  moveY: number;
  /** on foot: sprint (L3 latched, or RT held) */
  sprint: boolean;
  mapOrbitX: number;
  mapOrbitY: number;
  mapZoom: number;
  recenterCam: boolean;
  active: boolean;
  connected: boolean;
  padName: string;
}

const DEAD = 0.10;
const TRIG_DEAD = 0.04;
const TRIG_MAX = 0.97;
const shape = (v: number): number => {
  const a = Math.abs(v);
  if (a < DEAD) return 0;
  const t = (a - DEAD) / (1 - DEAD);
  return Math.sign(v) * (t * 0.58 + t * t * t * 0.42);
};
/** Calibrated driving steering curve for analog sticks (responsive off-center without squashing mid-stick travel). */
export const shapeSteerPad = (v: number, dead = 0.08): number => {
  const d = Math.max(0.02, Math.min(0.25, dead));
  const a = Math.abs(v);
  if (a <= d) return 0;
  const t = Math.min(1, (a - d) / (1 - d));
  return Math.sign(v) * (t * 0.78 + t * t * 0.22);
};
/** Calibrated driving steering curve for touch slider (minimal center deadzone, smooth progressive response). */
export const shapeSteerTouch = (v: number): number => {
  const d = 0.04;
  const a = Math.abs(v);
  if (a <= d) return 0;
  const t = Math.min(1, (a - d) / (1 - d));
  return Math.sign(v) * (t * 0.80 + t * t * 0.20);
};
/** Calibrated analog trigger curve (removes resting drift, reaches 100% reliably, smooth trail-braking modulation on brake). */
export const shapeTrigger = (v: number, progressive: number): number => {
  if (v <= TRIG_DEAD) return 0;
  const t = Math.min(1, (v - TRIG_DEAD) / (TRIG_MAX - TRIG_DEAD));
  return t * (1 - progressive) + t * t * progressive;
};

function press(code: string, key?: string): void {
  dispatchEvent(new KeyboardEvent('keydown', { code, key: key ?? code, bubbles: true, cancelable: true }));
}
function release(code: string, key?: string): void {
  dispatchEvent(new KeyboardEvent('keyup', { code, key: key ?? code, bubbles: true, cancelable: true }));
}

function isElementVisible(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
  const st = getComputedStyle(el);
  if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.05) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4;
}

export class DriveInput {
  readonly axes: DriveAxes = {
    throttle: 0, brake: 0, steer: 0, handbrake: false, analogSteer: false, analogPedals: false,
    lookX: 0, lookY: 0, stickY: 0, moveX: 0, moveY: 0, sprint: false, mapOrbitX: 0, mapOrbitY: 0, mapZoom: 0,
    recenterCam: false, active: false, connected: false, padName: '',
  };
  /** Configurable gamepad left-stick steering deadzone (0.04..0.20, default 0.08; persisted in Settings > Driving). */
  stickDeadzone = 0.08;
  private prev: boolean[] = [];
  /** the poller's own last sample (pollPad, every few ms) and the presses it caught since the last tick, with when they happened */
  private polled: boolean[] = [];
  private latched = new Map<number, number>();
  /** the pad poller's timer id */
  readonly pollTimer: number;
  /** press → first action, ms, for the last few presses (the menu probe reads it) */
  readonly pressLatency: number[] = [];
  private pad: Gamepad | null = null;
  private virtualPadProvider: (() => Gamepad | null) | null = null;
  private padFromVirtual = false;
  private lastPadId = '';
  // menu / UI focus & repeat timers
  private focusedEl: HTMLElement | null = null;
  private navRepeatAt = 0;
  private navRepeatN = 0;
  private navLastDir = '';
  private toastEl: HTMLDivElement | null = null;
  private toastHideTimer = 0;
  // touch state (driven by Plajah Standard Virtual Xbox Controller)
  private touch = { gas: 0, brake: 0, hand: false, steer: 0, stickY: 0, moveX: 0, moveY: 0, sprint: false, lookX: 0, lookY: 0 };
  private touchCtrl: PlajahTouchControllerHandle | null = null;
  private lastTouchUiMode: 'drive' | 'foot' | 'replay' | '' = '';
  touchMode = false;
  /** Developer tier for touch controller layout ('standard' enforces Plajah's unified Xbox layout). */
  controllerTier: ControllerSchemeTier = 'standard';
  customControllerScheme: CustomControllerScheme | null = null;

  /** Host state hooks (wired by region.ts) */
  replayOn: () => boolean = () => false;
  drivingOn: () => boolean = () => false;
  /** the player is out of the car on foot: the pad switches to the on-foot layout (see the header) */
  footOn: () => boolean = () => false;
  private sprintLatch = false;
  photoOn: () => boolean = () => false;
  settingsOpen: () => boolean = () => false;
  /** the map menu's own controller navigation (menuStack.nav); returns false when the menu isn't the active screen or didn't use the action */
  menuNav: ((a: 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'prevStack' | 'nextStack') => boolean) | null = null;
  /** LB / RB outside Settings on a page with tabs of its own (the garage): -1 / +1; returns false when it did not use the press */
  tabNav: ((dir: 1 | -1) => boolean) | null = null;
  /** High-priority input activity hook (wired to Playkit WorkPace so background work yields immediately during live steering/braking/UI input). */
  onActivity: ((urgent: boolean, nowMs: number) => void) | null = null;
  toggleSettings: () => void = () => {
    const btn = document.getElementById('settingsBtn') ?? document.querySelector<HTMLElement>('[aria-label="Settings"]');
    btn?.click();
  };

  constructor() {
    this.injectFocusStyles();
    const detector = installInputModeDetector();
    this.touchMode = detector.mode === 'touch';
    if (this.touchMode) this.build();
    detector.onChange((mode) => {
      this.touchMode = mode === 'touch';
      if (this.touchMode) {
        if (!this.touchCtrl) this.build();
      } else {
        this.clearFocus();
        this.resetTouchAxes();
        this.touchCtrl?.setVisible(false);
      }
    });
    window.addEventListener('pointerdown', (e: PointerEvent) => {
      this.onActivity?.(true, performance.now());
      if (e.pointerType === 'touch' && !this.touchCtrl) this.enableTouch();
      // Clear gamepad focus ring if the user switches back to mouse
      if (e.pointerType === 'mouse') this.clearFocus();
    }, { passive: true });
    // Fire TV / TCL / Android TV D-pad remote & hardware back/media key support
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if (!e.isTrusted) return;
      const now = performance.now();
      const k = e.key;
      const c = e.code;
      const isDriveKey = /^(Key[WASD]|Arrow(Up|Down|Left|Right)|Space)$/.test(c);
      if (isDriveKey) this.onActivity?.(true, now);
      if (k === 'MediaPlayPause' || c === 'MediaPlayPause') {
        e.preventDefault();
        this.onActivity?.(true, now);
        this.toggleSettings();
        this.focusPanelSoon();
        return;
      }
      if (k === 'BrowserBack' || k === 'GoBack' || k === 'XF86Back' || c === 'BrowserBack') {
        e.preventDefault();
        this.onActivity?.(true, now);
        if (this.settingsOpen()) {
          this.toggleSettings();
        } else {
          const closeBtn = document.querySelector<HTMLElement>('#brief .x, #briefClose, #shClose, #backBtn');
          if (closeBtn && isElementVisible(closeBtn)) closeBtn.click();
          else press('Escape', 'Escape');
        }
        return;
      }
      const tvUi = typeof document !== 'undefined' && document.documentElement.classList.contains('tv');
      const inMenu = !this.drivingOn() || this.settingsOpen();
      if (tvUi && inMenu) {
        if (k === 'Select' || (k === 'Enter' && this.focusedEl)) {
          e.preventDefault();
          this.onActivity?.(true, now);
          if (!this.menuNav?.('confirm')) this.activateFocused();
        } else if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') {
          const dir = k === 'ArrowUp' ? 'up' : k === 'ArrowDown' ? 'down' : k === 'ArrowLeft' ? 'left' : 'right';
          e.preventDefault();
          this.onActivity?.(true, now);
          if (!this.menuNav?.(dir)) this.moveFocus(dir);
        }
      }
    }, { capture: true });

    addEventListener('gamepadconnected', (e) => {
      const gp = (e as GamepadEvent).gamepad;
      this.lastPadId = gp.id;
      this.showToast(`🎮 Controller Connected · ${this.shortName(gp.id)}`);
    });
    addEventListener('gamepaddisconnected', () => {
      this.lastPadId = '';
      this.showToast('🎮 Controller Disconnected');
    });
    // The pad is polled on a timer, not only once per drawn frame (the Era Clash menuNav way): on the map menu a frame can take 100 ms or more while the
    // world streams and shaders compile, and some screens skip the frame loop entirely (boot, the world map, a compile hold), so a quick tap between two
    // frames was never seen and a menu press waited for the next frame. Every press is latched here with its time; in a menu it acts at once.
    this.pollTimer = window.setInterval(() => this.pollPad(), 8);
  }

  /** Register a live virtual Xbox-standard Gamepad provider (e.g. WebXR Quest Touch Plus controllers). */
  setVirtualGamepadProvider(provider: (() => Gamepad | null) | null): void {
    this.virtualPadProvider = provider;
  }

  /** sample the pad: latch every new press; in a menu (or a panel over the drive) act on it now */
  private pollPad(): void {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) if (p && p.connected) { pad = p; if (p.buttons.some((b) => b.pressed)) break; }
    if (!pad) {
      const vp = this.virtualPadProvider?.() ?? null;
      if (vp && vp.connected) pad = vp;
    }
    if (!pad) return;
    const now = performance.now();
    let fresh = false, held = false;
    for (let i = 0; i < pad.buttons.length; i++) {
      const b = pad.buttons[i], d = !!b?.pressed || (b?.value ?? 0) > 0.55;
      if (d && !this.polled[i]) { this.latched.set(i, now); fresh = true; }
      if (d) held = true;
      this.polled[i] = d;
    }
    const stick = Math.abs(pad.axes[0] ?? 0) > 0.52 || Math.abs(pad.axes[1] ?? 0) > 0.52;
    const driveMove =
      fresh ||
      Math.abs(pad.axes[0] ?? 0) > this.stickDeadzone ||
      (pad.buttons[6]?.value ?? 0) > 0.06 ||
      (pad.buttons[7]?.value ?? 0) > 0.06;
    if (driveMove || held) this.onActivity?.(driveMove, now);
    const menu = !this.drivingOn() || this.settingsOpen();
    if (menu && (fresh || held || stick || this.navLastDir)) this.tick();     // a fresh press, a held direction's repeat, or its release
  }

  private shortName(id: string): string {
    if (/xbox|xinput/i.test(id)) return 'Xbox Controller';
    if (/dualsense|054c.*0ce6/i.test(id)) return 'PlayStation DualSense';
    if (/dualshock|playstation|054c/i.test(id)) return 'PlayStation Controller';
    if (/pro controller|nintendo/i.test(id)) return 'Switch Pro Controller';
    if (/8bitdo/i.test(id)) return '8BitDo Controller';
    return id.replace(/\s*\([^)]*\)/g, '').trim().slice(0, 26) || 'Gamepad';
  }

  private injectFocusStyles(): void {
    if (typeof document === 'undefined' || document.getElementById('apex-gp-style')) return;
    const style = document.createElement('style');
    style.id = 'apex-gp-style';
    style.textContent = `
      .gp-focus {
        outline: 2.5px solid #00daf3 !important;
        outline-offset: 2px !important;
        box-shadow: 0 0 0 4px rgba(0, 218, 243, 0.28), 0 0 18px rgba(0, 218, 243, 0.45) !important;
      }
      #panel .sh-row:has(.gp-focus), #panel .sh-row.gp-focus { background: rgba(0, 218, 243, 0.10); border-radius: 12px; }
      #panel summary.gp-focus { color: #00daf3 !important; }
      #apex-gp-toast {
        position: fixed; left: 18px; bottom: 54px; z-index: 9999;
        padding: 9px 15px; border-radius: 999px;
        background: rgba(10, 14, 24, 0.90); border: 1px solid rgba(0, 218, 243, 0.55);
        color: #eef6ff; font: 700 12px/1.2 Inter, system-ui, sans-serif;
        letter-spacing: 0.04em; backdrop-filter: blur(8px);
        box-shadow: 0 8px 24px rgba(0,0,0,0.45);
        opacity: 0; transform: translateY(8px); transition: opacity .22s ease, transform .22s ease;
        pointer-events: none;
      }
      #apex-gp-toast.show { opacity: 1; transform: translateY(0); }
    `;
    document.head.appendChild(style);
  }

  private showToast(msg: string): void {
    if (typeof document === 'undefined') return;
    if (!this.toastEl) {
      this.toastEl = document.createElement('div');
      this.toastEl.id = 'apex-gp-toast';
      document.body.appendChild(this.toastEl);
    }
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastHideTimer);
    this.toastHideTimer = window.setTimeout(() => {
      this.toastEl?.classList.remove('show');
    }, 3400);
  }

  private resetTouchAxes(): void {
    this.touch.gas = 0;
    this.touch.brake = 0;
    this.touch.hand = false;
    this.touch.steer = 0;
    this.touch.stickY = 0;
    this.touch.moveX = 0;
    this.touch.moveY = 0;
    this.touch.sprint = false;
    this.touch.lookX = 0;
    this.touch.lookY = 0;
  }

  private enableTouch(): void {
    this.touchMode = getActiveInputMode() === 'touch';
    if (!this.touchCtrl) this.build();
  }

  /** something else (a pointer) lights the menu now */
  dropFocus(): void { this.clearFocus(); }
  private clearFocus(): void {
    if (this.focusedEl) {
      this.focusedEl.classList.remove('gp-focus');
      this.focusedEl = null;
    }
  }

  private setFocus(el: HTMLElement | null): void {
    if (this.focusedEl === el) return;
    this.focusedEl?.classList.remove('gp-focus');
    this.focusedEl = el;
    if (el) {
      el.classList.add('gp-focus');
      try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* ok */ }
    }
  }

  private collectFocusable(): HTMLElement[] {
    // Scope focus cleanly to the highest active modal/panel (Settings -> Results -> Briefing -> Menu)
    const quick = document.getElementById('quickMenu');
    const panel = document.getElementById('panel');
    const results = document.querySelector<HTMLElement>('.results-overlay, [data-results-overlay]');
    const brief = document.getElementById('brief');
    const menu = document.getElementById('menu');
    const scope: HTMLElement =
      (panel && isElementVisible(panel)) ? panel :
      (quick && quick.style.display !== 'none') ? quick :
      (results && isElementVisible(results)) ? results :
      (brief && isElementVisible(brief)) ? brief :
      (menu && isElementVisible(menu)) ? menu :
      document.body;

    const nodes = Array.from(scope.querySelectorAll<HTMLElement>(
      'button, a[href], input[type="range"], input[type="checkbox"], select, summary, [role="button"], #mapCards > div, .card, .ev-card, .m-item, .gs-btn, .gs-opt',
    ));
    const list: HTMLElement[] = [];
    for (const el of nodes) {
      if (isElementVisible(el)) list.push(el);
    }
    return list;
  }

  private moveFocus(dir: 'up' | 'down' | 'left' | 'right'): void {
    const list = this.collectFocusable();
    if (!list.length) return;
    if (!this.focusedEl || !list.includes(this.focusedEl)) {
      // Default to primary START button if briefing is visible, otherwise first card / item
      const startBtn = list.find((el) => /\bstart\b|\brace again\b|\bdrive\b/i.test(el.textContent ?? ''));
      const firstCard = list.find((el) => el.classList.contains('ev-card') || el.parentElement?.id === 'mapCards');
      this.setFocus(startBtn ?? firstCard ?? list[0]);
      return;
    }

    // If focused on a range slider, Left/Right smoothly adjusts its value live!
    if ((dir === 'left' || dir === 'right') && this.focusedEl instanceof HTMLInputElement && this.focusedEl.type === 'range') {
      const inp = this.focusedEl;
      const min = parseFloat(inp.min || '0');
      const max = parseFloat(inp.max || '1');
      const step = parseFloat(inp.step || '0.05') || (max - min) / 20;
      const delta = (dir === 'right' ? 1 : -1) * Math.max(step, (max - min) / 25);
      const next = Math.max(min, Math.min(max, parseFloat(inp.value) + delta));
      inp.value = String(Number(next.toFixed(4)));
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    // Native <select> or custom glassSelect (.gs-btn wrapping a hidden <select>)
    if (dir === 'left' || dir === 'right') {
      const linkedSel = this.focusedEl instanceof HTMLSelectElement
        ? this.focusedEl
        : (this.focusedEl.classList.contains('gs-btn') ? this.focusedEl.parentElement?.querySelector('select') ?? null : null);
      if (linkedSel && linkedSel.options.length > 0) {
        const nextIdx = (linkedSel.selectedIndex + (dir === 'right' ? 1 : -1) + linkedSel.options.length) % linkedSel.options.length;
        linkedSel.selectedIndex = nextIdx;
        linkedSel.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
    }

    // Spatial nearest-neighbor navigation in the requested direction, falling back to linear tab order
    const cur = this.focusedEl.getBoundingClientRect();
    const cx = cur.left + cur.width * 0.5;
    const cy = cur.top + cur.height * 0.5;
    let best: HTMLElement | null = null;
    let bestScore = 1e18;
    for (const el of list) {
      if (el === this.focusedEl) continue;
      const r = el.getBoundingClientRect();
      const ex = r.left + r.width * 0.5;
      const ey = r.top + r.height * 0.5;
      const dx = ex - cx;
      const dy = ey - cy;
      const primary = dir === 'down' ? dy : dir === 'up' ? -dy : dir === 'right' ? dx : -dx;
      const perp = Math.abs(dir === 'down' || dir === 'up' ? dx : dy);
      if (primary <= 4) continue;
      const score = primary + perp * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (!best) {
      const idx = list.indexOf(this.focusedEl);
      const step = dir === 'down' || dir === 'right' ? 1 : -1;
      best = list[(idx + step + list.length) % list.length];
    }
    this.setFocus(best);
  }

  /** Settings just opened by Start: put the focus ring on its first control so the pad has somewhere to start (and it is visible) */
  private focusPanelSoon(): void {
    setTimeout(() => {
      if (!this.settingsOpen()) return;
      const list = this.collectFocusable();
      const first = list.find((el) => el.id !== 'shClose') ?? list[0];
      if (first && (!this.focusedEl || !list.includes(this.focusedEl))) this.setFocus(first);
    }, 0);
  }

  /** LB / RB in Settings: the first control of the previous / next section (the .sh-group headings, and the developer tools) */
  private jumpSection(dir: 1 | -1): void {
    const list = this.collectFocusable();
    if (!list.length) return;
    const panel = document.getElementById('panel');
    const heads = panel ? Array.from(panel.querySelectorAll<HTMLElement>('.sh-group, details.sh-dev')) : [];
    if (!heads.length) return;
    const before = (a: Node, b: Node): boolean => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const cur = this.focusedEl && list.includes(this.focusedEl) ? this.focusedEl : list[0];
    let at = -1;
    heads.forEach((h, i) => { if (before(h, cur) || h.contains(cur)) at = i; });
    const target = Math.max(0, Math.min(heads.length - 1, at + dir));
    const h = heads[target];
    const first = list.find((el) => h.contains(el) || before(h, el));
    if (first) this.setFocus(first);
  }

  private activateFocused(): void {
    const list = this.collectFocusable();
    if (!list.length) return;
    if (!this.focusedEl || !list.includes(this.focusedEl)) {
      const startBtn = list.find((el) => /\bstart\b|\brace again\b|\bdrive\b/i.test(el.textContent ?? ''));
      this.setFocus(startBtn ?? list[0]);
    }
    const el = this.focusedEl;
    if (!el) return;
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      el.checked = !el.checked;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el instanceof HTMLSelectElement) {
      if (el.options.length > 0) {
        el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else {
      el.click();
    }
  }

  /** Short dual-motor haptic rumble on the controller (impacts, kerbs, drift, hydroplane) */
  /** the player's rumble strength (Settings), 0..1.5 */
  rumbleScale = 1;
  private braking = false;
  stopFeedback(): void {
    try { void this.pad?.vibrationActuator?.reset?.().catch(() => {}); } catch { /* disconnected */ }
  }
  rumble(strong: number, weak: number, ms: number): void {
    if (this.braking || this.settingsOpen()) return;
    strong *= this.rumbleScale; weak *= this.rumbleScale;
    if (strong < 0.01 && weak < 0.01) return;
    const a = this.pad?.vibrationActuator as (GamepadHapticActuator & { playEffect?: (t: string, p: object) => Promise<unknown> }) | undefined;
    try { a?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }); } catch { /* not supported */ }
  }

  // Start opens / closes the pause menu exactly once per physical press: the press is "held" until Start is up on EVERY connected pad (a controller
  // Edge lists twice, or the 8 ms poller ticking between frames, used to read one press as two: the menu flashed open and shut), and a second
  // toggle inside 300 ms is ignored
  private startHeld = false;
  private startAt = -1e9;
  private startPressed(pad: Gamepad, latched: boolean): boolean {
    let down = !!pad.buttons[9]?.pressed;
    for (const p of (typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [])) if (p && p.connected && p.mapping === 'standard' && p.buttons[9]?.pressed) down = true;
    const now = performance.now();
    const fire = (down || latched) && !this.startHeld && now - this.startAt > 300;
    if (fire) this.startAt = now;
    this.startHeld = down;
    return fire;
  }

  /** The wheel and pedals once more, right before the car is stepped. tick() runs at the start of the frame, and the world's own work comes between
   *  the two: without this the car steered on a stick position that was already several milliseconds old. Buttons stay with tick(). */
  resample(): DriveAxes {
    const ax = this.axes;
    if (!this.liveDriving || this.touchMode || !this.pad) return ax;
    let pad: Gamepad | null = null;
    if (this.padFromVirtual) {
      pad = this.virtualPadProvider?.() ?? null;
    } else {
      const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
      pad = pads[this.pad.index] ?? null;
    }
    if (!pad || !pad.connected || pad.id !== this.pad.id) return ax;
    this.pad = pad;
    const { t, b } = this.pedalsOf(pad);
    const nextSteer = -shapeSteerPad(pad.axes[0] ?? 0, this.stickDeadzone);
    if (Math.abs(nextSteer - ax.steer) > 0.02 || Math.abs(t - ax.throttle) > 0.02 || Math.abs(b - ax.brake) > 0.02 || b > 0.05) {
      this.onActivity?.(true, performance.now());
    }
    ax.throttle = t; ax.brake = b; ax.steer = nextSteer;
    ax.analogPedals = t > 0 || b > 0;
    return ax;
  }

  /** RT/LT triggers + PlayStation/Android/DirectInput axis fallback, calibrated for immediate bite with smooth modulation */
  private pedalsOf(pad: Gamepad): { t: number; b: number } {
    let rawT = pad.buttons[7]?.value ?? (pad.buttons[7]?.pressed ? 1 : 0);
    let rawB = pad.buttons[6]?.value ?? (pad.buttons[6]?.pressed ? 1 : 0);
    if (pad.mapping !== 'standard' && !/xbox|xinput/i.test(pad.id)) {
      if (pad.axes.length >= 6) {
        if (rawT < 0.02 && pad.axes[5] !== undefined) rawT = Math.max(0, (pad.axes[5] + 1) * 0.5);
        if (rawB < 0.02 && pad.axes[4] !== undefined) rawB = Math.max(0, (pad.axes[4] + 1) * 0.5);
      } else if (pad.axes.length >= 5) {
        if (rawT < 0.02 && pad.axes[4] !== undefined) rawT = Math.max(0, (pad.axes[4] + 1) * 0.5);
        if (rawB < 0.02 && pad.axes[3] !== undefined) rawB = Math.max(0, (pad.axes[3] + 1) * 0.5);
      }
    }
    // Snappier brake progression (0.18 vs old 0.35) so corner-entry braking responds immediately on Xbox, DualSense, Quest & Fire TV pads
    return { t: shapeTrigger(rawT, 0.12), b: shapeTrigger(rawB, 0.18) };
  }

  private liveDriving = false;

  private pickActiveGamepad(): Gamepad | null {
    this.padFromVirtual = false;
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    let firstStd: Gamepad | null = null;
    let firstAny: Gamepad | null = null;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      if (!firstAny) firstAny = p;
      if (!firstStd && p.mapping === 'standard') firstStd = p;
      // Prefer whichever connected controller has live input right now
      const moved = p.buttons.some((b) => b.pressed || b.value > 0.15) || p.axes.some((v) => Math.abs(v) > 0.25);
      if (moved) return p;
    }
    const vpad = this.virtualPadProvider?.() ?? null;
    if (vpad && vpad.connected) {
      const vMoved = vpad.buttons.some((b) => b.pressed || b.value > 0.12) || vpad.axes.some((v) => Math.abs(v) > 0.12);
      if (vMoved || (!firstStd && !firstAny)) {
        this.padFromVirtual = true;
        return vpad;
      }
    }
    return firstStd ?? firstAny;
  }

  /** Called once a frame; polls gamepad, drives full UI/menu/settings navigation OR driving/replay controls, and merges touch. */
  tick(): DriveAxes {
    const ax = this.axes;
    const isDriving = this.drivingOn();
    const isReplay = this.replayOn();
    const isPhoto = this.photoOn();
    const isSettings = this.settingsOpen();
    const live = (isDriving || isReplay) && !isSettings;

    let t = 0, b = 0, s = 0, hand = false, analogSteer = false, analogPedals = false, lx = 0, ly = 0, sy = 0, mvx = 0, mvy = 0, sprint = false;
    let mapOrbitX = 0, mapOrbitY = 0, mapZoom = 0, recenterCam = false, active = false;

    this.liveDriving = false;
    const pad = this.pickActiveGamepad();
    this.pad = pad;
    ax.connected = !!pad;
    ax.padName = pad ? this.shortName(pad.id) : '';
    if (pad && pad.id !== this.lastPadId) {
      this.lastPadId = pad.id;
      this.showToast(`🎮 Controller Ready · ${ax.padName}`);
    }

    if (pad) {
      const bt = (i: number): number => (pad.buttons[i] ? pad.buttons[i].value : 0);
      const down = (i: number): boolean => !!pad.buttons[i]?.pressed || bt(i) > 0.55;
      // a press counts if the pad shows it now and did not last tick, or if the poller caught it in between (a tap shorter than a frame)
      const edgeDown = (i: number): boolean => {
        const d = down(i);
        const fired = (d && !this.prev[i]) || this.latched.has(i);
        if (fired) { const at = this.latched.get(i); if (at !== undefined) { this.pressLatency.push(performance.now() - at); if (this.pressLatency.length > 64) this.pressLatency.shift(); } }
        return fired;
      };
      const tapped = (i: number): boolean => this.latched.has(i) && !down(i);

      ({ t, b } = this.pedalsOf(pad));
      const lsX = shape(pad.axes[0] ?? 0);
      const lsSteer = shapeSteerPad(pad.axes[0] ?? 0, this.stickDeadzone);
      const lsY = shape(pad.axes[1] ?? 0);
      lx = shape(pad.axes[2] ?? 0);
      ly = shape(pad.axes[3] ?? 0);

      if (Math.abs(t) + Math.abs(b) + Math.abs(lsSteer) + Math.abs(lsY) + Math.abs(lx) + Math.abs(ly) > 0.02 || pad.buttons.some((x) => x.pressed)) {
        active = true;
      }

      // Start/Menu button (9) ALWAYS toggles Settings from anywhere (except Replay where Start exits Replay!)
      if (!isReplay && this.startPressed(pad, this.latched.has(9))) {
        this.toggleSettings();
        this.focusPanelSoon();
      }

      if (isSettings || (!isDriving && !isReplay)) {
        // ── MENU / MAP OVERVIEW / BRIEFING / SETTINGS / RESULTS CONTROLLER MODE ──
        t = 0; b = 0; s = 0; hand = false;
        if (!isSettings && !isDriving) {
          // Smooth 3D Map Overview orbit & zoom with Right Stick + LT/RT
          mapOrbitX = lx;
          mapOrbitY = ly;
          mapZoom = bt(7) - bt(6);
        }

        const dir: '' | 'up' | 'down' | 'left' | 'right' =
          down(12) || lsY < -0.52 || tapped(12) ? 'up' :
          down(13) || lsY > 0.52 || tapped(13) ? 'down' :
          down(14) || lsX < -0.52 || tapped(14) ? 'left' :
          down(15) || lsX > 0.52 || tapped(15) ? 'right' : '';
        for (let k = 12; k <= 15; k++) if (this.latched.has(k)) edgeDown(k);   // (records the press latency)

        const now = performance.now();
        // the map menu column handles its own stacks (open a stack, step into its cards, back out); other screens use spatial focus
        const menuNav = !isSettings && !isDriving ? this.menuNav : null;
        const nav = (a: 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back' | 'prevStack' | 'nextStack'): boolean => {
          if (!menuNav || !menuNav(a)) return false;
          this.clearFocus();
          return true;
        };
        if (dir) {
          if (dir !== this.navLastDir || now >= this.navRepeatAt) {
            if (!nav(dir)) this.moveFocus(dir);
            const firstPress = dir !== this.navLastDir;
            this.navRepeatN = firstPress ? 0 : this.navRepeatN + 1;
            this.navLastDir = dir;
            // a quick first repeat, then it speeds up the longer the direction is held (fluid scrolling through long lists)
            this.navRepeatAt = now + (firstPress ? 260 : Math.max(55, 120 - this.navRepeatN * 9));
          }
        } else {
          this.navLastDir = '';
          this.navRepeatAt = 0;
        }

        if (edgeDown(0) && !nav('confirm')) this.activateFocused(); // A = Confirm / Start / Toggle
        if (edgeDown(1) && !nav('back')) {
          // B = Close Settings -> Close Briefing -> Escape to Map
          if (isSettings) {
            this.toggleSettings();
          } else {
            const closeBtn = document.querySelector<HTMLElement>('#brief .x, #briefClose, #shClose, #backBtn');
            if (closeBtn && isElementVisible(closeBtn)) closeBtn.click();
            else press('Escape');
          }
        }
        // LB/RB: jump between menu stacks (Circuits, Venues, Modes…); elsewhere the quick station switch
        // LB / RB: in Settings, the previous / next section (Audio, Driving, Graphics…); on the map, jump between menu stacks; elsewhere the radio
        if (edgeDown(4)) { if (isSettings) this.jumpSection(-1); else if (!nav('prevStack') && !this.tabNav?.(-1)) press('BracketLeft', '['); }
        if (edgeDown(5)) { if (isSettings) this.jumpSection(1); else if (!nav('nextStack') && !this.tabNav?.(1)) press('BracketRight', ']'); }
      } else if (isReplay) {
        // ── BROADCAST REPLAY MODE ──
        this.clearFocus();
        if (edgeDown(0)) press('Space', ' ');
        if (edgeDown(3)) press('KeyC', 'c');
        if (edgeDown(1) || edgeDown(9)) press('Escape', 'Escape');
        if (edgeDown(14)) press('ArrowLeft', 'ArrowLeft');
        if (edgeDown(15)) press('ArrowRight', 'ArrowRight');
        if (edgeDown(4)) press('BracketLeft', '[');
        if (edgeDown(5)) press('BracketRight', ']');
        hand = false; t = 0; b = 0; s = 0;
      } else if (isPhoto) {
        // ── PHOTO MODE ──
        this.clearFocus();
        if (edgeDown(1) || edgeDown(13)) press('KeyK', 'k');
        if (edgeDown(0)) {
          const snap = document.querySelector<HTMLElement>('#photoSnap, [data-photo-snap]');
          snap?.click();
        }
        s = -lsX;
        t = 0; b = 0; hand = false;
      } else if (this.footOn()) {
        // ── ON FOOT ── (third-person layout; the car's buttons are off)
        this.clearFocus();
        // the left stick moves: a round dead zone (a diagonal is not cut to an axis), the shape eased like the car's steering
        const r = Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
        if (r > DEAD) { const k = shape(Math.min(1, r)) / r; mvx = (pad.axes[0] ?? 0) * k; mvy = -(pad.axes[1] ?? 0) * k; }
        if (edgeDown(10)) this.sprintLatch = !this.sprintLatch;                      // L3: sprint, until the stick is let go
        if (Math.hypot(mvx, mvy) < 0.2) this.sprintLatch = false;
        sprint = this.sprintLatch || bt(7) > 0.5;                                    // or RT held, as a driver reaches for it
        // the older activities (hunting, hoops, fishing, the mountain) read the car's axes: the same stick, the same way
        t = Math.max(0, mvy); b = Math.max(0, -mvy); s = -mvx; hand = false;
        const sendEdge = (i: number, code: string, key: string): void => {
          const d = down(i);
          if (d !== !!this.prev[i]) { if (d) press(code, key); else release(code, key); }
        };
        sendEdge(0, 'Space', ' ');           // A = Jump (held: glide)
        sendEdge(2, 'KeyE', 'e');            // X = Use
        sendEdge(3, 'KeyV', 'v');            // Y = First / third person
        sendEdge(8, 'KeyJ', 'j');            // View = Journal
        sendEdge(13, 'KeyK', 'k');           // D-Pad Down = Photo Mode
        sendEdge(14, 'KeyG', 'g');           // D-Pad Left = Back in
        sendEdge(4, 'BracketLeft', '[');     // LB / RB = the radio, as in the car
        sendEdge(5, 'BracketRight', ']');
        if (edgeDown(11)) recenterCam = true; // R3 = camera behind
      } else {
        // ── LIVE DRIVING & COP PURSUIT MODE ──
        this.clearFocus();
        s = -lsSteer;
        analogSteer = true;
        this.liveDriving = true;
        if (t > 0 || b > 0) analogPedals = true;
        sy = -lsY;
        hand = down(0);

        // Discrete & hold driving actions
        const sendEdge = (i: number, code: string, key: string, hold = false): void => {
          const d = down(i);
          if (d !== !!this.prev[i]) {
            if (d) press(code, key);
            else if (hold || code === 'Space') release(code, key);
          } else if (!d && tapped(i)) {                                   // pressed and let go between two frames: still a press
            press(code, key);
            if (hold || code === 'Space') release(code, key);
          }
        };
        sendEdge(0, 'Space', ' ');           // A = Handbrake
        sendEdge(1, 'KeyB', 'b', true);      // B = Hold Look Back
        sendEdge(2, 'KeyP', 'p');            // X = Broadcast Replay
        sendEdge(3, 'KeyC', 'c');            // Y = Cycle Camera
        sendEdge(4, 'BracketLeft', '[');     // LB = Previous Chora Radio station
        sendEdge(5, 'BracketRight', ']');    // RB = Next Chora Radio station
        sendEdge(8, 'KeyR', 'r');            // View / Back = Reset Car on Track
        sendEdge(10, 'KeyH', 'h');           // L3 = Police Air Horn
        sendEdge(12, 'KeyL', 'l');           // D-Pad Up = Toggle Racing Line
        sendEdge(13, 'KeyK', 'k');           // D-Pad Down = Photo Mode
        sendEdge(14, 'KeyG', 'g');           // D-Pad Left = Police Siren ON/OFF
        sendEdge(15, 'KeyT', 't');           // D-Pad Right = Siren Tone (Wail/Yelp/Phaser)
        if (edgeDown(11)) recenterCam = true; // R3 = Recenter chase camera
      }

      // Snapshot every button state cleanly once at end of tick
      for (let i = 0; i < Math.max(18, pad.buttons.length); i++) {
        this.prev[i] = this.polled[i] = down(i);     // seen here: the poller must not read the same press again (A on a course card also pressed START)
      }
      this.latched.clear();
    } else {
      this.clearFocus();
    }

    if (this.touchMode) {
      const tt = this.touch;
      if (tt.gas > t) { t = tt.gas; analogPedals = false; }
      if (tt.brake > b) { b = tt.brake; analogPedals = false; }
      if (Math.abs(tt.steer) > Math.abs(s)) { s = tt.steer; analogSteer = true; }
      if (Math.abs(tt.stickY) > Math.abs(sy)) sy = tt.stickY;
      if (tt.hand) hand = true;
      if (Math.abs(tt.lookX) > 0.001 || Math.abs(tt.lookY) > 0.001) {
        lx += tt.lookX;
        ly += tt.lookY;
        tt.lookX *= 0.45;
        tt.lookY *= 0.45;
        if (Math.abs(tt.lookX) < 0.005) tt.lookX = 0;
        if (Math.abs(tt.lookY) < 0.005) tt.lookY = 0;
      }
      if (this.footOn()) {
        if (!mvx && !mvy) { mvx = tt.moveX; mvy = tt.moveY; }
        if (tt.sprint || tt.gas > 0.5) sprint = true;
      }
      if (this.touchCtrl) {
        const showPad = live && !isPhoto;
        this.touchCtrl.setVisible(showPad);
        const uiMode: 'drive' | 'foot' | 'replay' = isReplay ? 'replay' : this.footOn() ? 'foot' : 'drive';
        if (showPad && uiMode !== this.lastTouchUiMode) {
          this.lastTouchUiMode = uiMode;
          if (uiMode === 'replay') {
            this.touchCtrl.setButtonsConfig({
              A: { label: 'PLAY' },
              B: { label: 'EXIT' },
              X: { label: 'REW' },
              Y: { label: 'CAM' },
              LB: { label: 'RADIO ‹' },
              LT: { label: 'REW' },
              RB: { label: 'FWD' },
              RT: { label: 'PLAY' },
              VIEW: { label: 'EXIT' },
              MENU: { label: 'EXIT' },
            });
          } else if (uiMode === 'foot') {
            this.touchCtrl.setButtonsConfig({
              A: { label: 'JUMP' },
              B: { label: 'BACK' },
              X: { label: 'USE' },
              Y: { label: 'VIEW' },
              LB: { label: 'RADIO ‹' },
              LT: { label: 'WALK' },
              RB: { label: 'CAR' },
              RT: { label: 'SPRINT' },
              VIEW: { label: 'CAR' },
              MENU: { label: 'MENU' },
            });
          } else {
            this.touchCtrl.setButtonsConfig({
              A: { label: 'DRIFT' },
              B: { label: 'LOOK' },
              X: { label: 'REPLAY' },
              Y: { label: 'CAM' },
              LB: { label: 'RADIO ‹' },
              LT: { label: 'BRAKE' },
              RB: { label: 'RADIO ›' },
              RT: { label: 'GAS' },
              VIEW: { label: 'RESET' },
              MENU: { label: 'MENU' },
            });
          }
        }
      }
      active = active || tt.gas > 0 || tt.brake > 0 || Math.abs(tt.steer) > 0 || Math.abs(tt.moveX) > 0 || Math.abs(tt.moveY) > 0;
    } else if (this.touchCtrl) {
      this.touchCtrl.setVisible(false);
    }

    ax.throttle = t;
    if (b > 0 && !this.braking) this.stopFeedback();
    this.braking = b > 0;
    ax.brake = b;
    ax.steer = s;
    ax.handbrake = hand;
    ax.analogSteer = analogSteer;
    ax.analogPedals = analogPedals;
    ax.lookX = lx;
    ax.lookY = ly;
    ax.stickY = sy;
    ax.moveX = mvx;
    ax.moveY = mvy;
    ax.sprint = sprint;
    ax.mapOrbitX = mapOrbitX;
    ax.mapOrbitY = mapOrbitY;
    ax.mapZoom = mapZoom;
    ax.recenterCam = recenterCam;
    ax.active = active;
    return ax;
  }

  private build(): void {
    if (this.touchCtrl) return;
    const tap = (code: string, key?: string): void => {
      press(code, key);
      setTimeout(() => release(code, key), 65);
    };
    this.touchCtrl = createPlajahTouchController({
      gameId: 'apex-elohim',
      layout: 'overlay',
      theme: 'apex',
      tier: this.controllerTier,
      customScheme: this.customControllerScheme,
      stickLabel: 'LS',
      stickDeadzone: 0.05,
      sprintThreshold: 0.88,
      initialVisible: false,
      zIndex: 30,
      onStick: (s) => {
        this.touch.steer = -shapeSteerTouch(s.x);
        this.touch.stickY = s.y;
        this.touch.moveX = s.x;
        this.touch.moveY = s.y;
        this.touch.sprint = s.sprint;
        if (Math.abs(s.x) > 0.04 || Math.abs(s.y) > 0.04) this.onActivity?.(true, performance.now());
      },
      enableLookPad: true,
      shouldCaptureLook: (e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('#panel, #quickMenu, #brief, #menu, #transitPanel, button, a, input, select')) {
          return false;
        }
        return this.drivingOn() && !this.settingsOpen() && !this.replayOn() && !this.photoOn();
      },
      onLook: (dx, dy) => {
        this.touch.lookX = Math.max(-1, Math.min(1, dx * 0.045));
        this.touch.lookY = Math.max(-1, Math.min(1, dy * 0.045));
      },
      buttons: {
        // Left triggers/shoulders: Brake/Reverse + Radio Prev
        LT: {
          label: 'BRAKE',
          accent: 'danger',
          haptic: 'light',
          onDown: () => {
            if (this.replayOn()) tap('ArrowLeft', 'ArrowLeft');
            else this.touch.brake = 1;
          },
          onUp: () => { this.touch.brake = 0; },
        },
        LB: {
          label: 'RADIO ‹',
          haptic: 'light',
          onTap: () => tap('BracketLeft', '['),
        },
        // Right triggers/shoulders: Gas/Sprint + Radio Next / Enter Car
        RT: {
          label: 'GAS',
          accent: 'primary',
          haptic: 'light',
          onDown: () => {
            if (this.replayOn()) tap('Space', ' ');
            else this.touch.gas = 1;
          },
          onUp: () => { this.touch.gas = 0; },
        },
        RB: {
          label: 'RADIO ›',
          accent: 'cyan',
          haptic: 'light',
          onTap: () => {
            if (this.replayOn()) tap('ArrowRight', 'ArrowRight');
            else if (this.footOn()) tap('KeyG', 'g');
            else tap('BracketRight', ']');
          },
        },
        // Authentic Xbox ABXY Diamond
        A: {
          label: 'DRIFT',
          haptic: 'medium',
          onDown: () => {
            if (this.replayOn()) { tap('Space', ' '); return; }
            this.touch.hand = true;
            press('Space', ' ');
          },
          onUp: () => {
            this.touch.hand = false;
            release('Space', ' ');
          },
        },
        B: {
          label: 'LOOK',
          haptic: 'light',
          onDown: () => {
            if (this.replayOn() || this.footOn()) { tap('Escape', 'Escape'); return; }
            press('KeyB', 'b');
          },
          onUp: () => {
            if (!this.replayOn() && !this.footOn()) release('KeyB', 'b');
          },
        },
        X: {
          label: 'REPLAY',
          haptic: 'light',
          onTap: () => {
            if (this.replayOn()) tap('ArrowLeft', 'ArrowLeft');
            else if (this.footOn()) tap('KeyE', 'e');
            else tap('KeyP', 'p');
          },
        },
        Y: {
          label: 'CAM',
          haptic: 'light',
          onTap: () => {
            if (this.footOn()) tap('KeyV', 'v');
            else tap('KeyC', 'c');
          },
        },
        // Utility center pills
        VIEW: {
          label: 'RESET',
          haptic: 'light',
          onTap: () => {
            if (this.replayOn()) tap('Escape', 'Escape');
            else if (this.footOn()) tap('KeyG', 'g');
            else tap('KeyR', 'r');
          },
        },
        MENU: {
          label: 'MENU',
          accent: 'cyan',
          haptic: 'light',
          onTap: () => {
            if (this.replayOn()) tap('Escape', 'Escape');
            else this.toggleSettings();
          },
        },
      },
    });
  }
}
