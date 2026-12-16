// Plajah Standard Virtual Xbox-Style Touch Controller
//
// Unified ergonomic touch controller across all Plajah games (Apex, Era Clash 3D,
// Era Clash 2D, Ravencrest, Vesselbound, and third-party web titles):
//   - Left Thumb Zone:   Virtual Analog Left Thumbstick (LS) + curved LT / LB triggers + optional D-Pad
//   - Right Thumb Zone:  Authentic Xbox ABXY Diamond (Y gold, X blue, B red, A green) + curved RB / RT triggers
//   - Utility Pills:     VIEW and MENU buttons cleanly clear of thumb travel
//   - Optional Look Pad: Smooth right-side camera drag layer for 3D games
//
// Developer Tier Policy:
//   - Standard tier ('standard', default): Enforces the Plajah unified Virtual Xbox Controller layout
//     so players share identical muscle memory across every Plajah game.
//   - Pro Developer tier ('pro'): Permits custom controller layout overrides (`customScheme`).

import {
  getActiveInputMode,
  installInputModeDetector,
  PlajahAndroidRuntimeBridge,
  type PlajahInputMode,
} from './mobileStandard';

export type ControllerSchemeTier = 'standard' | 'pro';

export type XboxButtonId =
  | 'A'
  | 'B'
  | 'X'
  | 'Y'
  | 'LB'
  | 'LT'
  | 'RB'
  | 'RT'
  | 'VIEW'
  | 'MENU'
  | 'DPAD_UP'
  | 'DPAD_DOWN'
  | 'DPAD_LEFT'
  | 'DPAD_RIGHT';

export interface PlajahTouchButtonConfig {
  /** Short uppercase action caption shown under/beside the Xbox glyph (e.g. 'JUMP', 'DRIFT', 'GAS'). */
  label: string;
  /** Optional accessibility label (defaults to `${id} ${label}`). */
  ariaLabel?: string;
  /** Highlight accent (e.g. gas trigger, primary action, or super ready). */
  accent?: 'default' | 'primary' | 'danger' | 'gold' | 'cyan';
  /** Start hidden until toggled via `setButtonState`. */
  hidden?: boolean;
  /** Optional haptic strength on press. */
  haptic?: 'light' | 'medium' | 'impact' | 'none';
  /** Fired on pointer down. */
  onDown?: () => void;
  /** Fired on pointer up / cancel / clear. */
  onUp?: () => void;
  /** Fired on pointer down (convenience for tap-only actions). */
  onTap?: () => void;
}

export interface CustomControllerScheme {
  id: string;
  label: string;
  /** Optional CSS rules injected only when `tier === 'pro'`. */
  cssOverrides?: string;
}

export interface ControllerSchemePolicyResult {
  effectiveTier: ControllerSchemeTier;
  customAllowed: boolean;
  appliedSchemeId: string;
  rejectedCustomSchemeId?: string;
}

export function canUseCustomControllerScheme(tier?: ControllerSchemeTier): boolean {
  return tier === 'pro';
}

export function resolveControllerSchemePolicy(
  tier: ControllerSchemeTier = 'standard',
  customScheme?: CustomControllerScheme | null,
): ControllerSchemePolicyResult {
  const customAllowed = canUseCustomControllerScheme(tier);
  if (customScheme && customAllowed) {
    return {
      effectiveTier: 'pro',
      customAllowed: true,
      appliedSchemeId: customScheme.id || 'pro-custom',
    };
  }
  return {
    effectiveTier: tier === 'pro' ? 'pro' : 'standard',
    customAllowed,
    appliedSchemeId: 'plajah-xbox-standard',
    rejectedCustomSchemeId: customScheme && !customAllowed ? customScheme.id : undefined,
  };
}

export interface PlajahTouchButtonPatch {
  label?: string;
  active?: boolean;
  ready?: boolean;
  locked?: boolean;
  hidden?: boolean;
}

export interface PlajahTouchStickState {
  /** -1 (left) to +1 (right) */
  x: number;
  /** -1 (down/back) to +1 (up/forward) */
  y: number;
  /** 0 to 1 vector length */
  mag: number;
  /** True when stick deflection exceeds `sprintThreshold` */
  sprint: boolean;
  /** True while a finger is actively holding the virtual stick */
  active: boolean;
}

export interface PlajahTouchControllerOptions {
  /** Unique game identifier (used for data attributes & analytics). */
  gameId: string;
  /** Layout mode: 'overlay' floats over 3D games (portrait & landscape); 'handheld-bottom' docks beneath 2D portrait frame. */
  layout?: 'overlay' | 'handheld-bottom';
  /** Visual tint matching the game while preserving Plajah standard Xbox geometry. */
  theme?: 'plajah' | 'eraclash' | 'apex';
  /** Developer tier gating custom schemes ('standard' enforces Plajah standard layout; 'pro' allows customScheme). */
  tier?: ControllerSchemeTier;
  /** Optional custom scheme — only applied when `tier === 'pro'`. */
  customScheme?: CustomControllerScheme | null;
  /** Optional container to mount into (defaults to document.body; for handheld-bottom portrait, pass the deck element). */
  mount?: HTMLElement | null;
  /** Left thumbstick label shown faintly on the cap (default 'LS'). */
  stickLabel?: string;
  /** Outer-ring threshold (0..1) where `sprint` latches true (default 0.88). */
  sprintThreshold?: number;
  /** Deadzone (0..0.4) applied to left stick output (default 0.08). */
  stickDeadzone?: number;
  /** Called whenever the virtual left thumbstick moves or releases. */
  onStick?: (stick: PlajahTouchStickState) => void;
  /** Enable full-screen open-area camera drag behind the touch clusters (for 3D games). */
  enableLookPad?: boolean;
  /** Optional predicate deciding whether a pointerdown on the look pad should orbit camera. */
  shouldCaptureLook?: (e: PointerEvent) => boolean;
  /** Called with pointer movement deltas (px) while dragging the look pad. */
  onLook?: (dx: number, dy: number) => void;
  /** Contextual button bindings on the standard Xbox layout. */
  buttons: Partial<Record<XboxButtonId, PlajahTouchButtonConfig>>;
  /** Start visible immediately when in touch mode (default true). */
  initialVisible?: boolean;
  /** Force showing even on non-touch devices (testing/dev preview). */
  forceShow?: boolean;
  /** Optional z-index override (default 24). */
  zIndex?: number;
}

export interface PlajahTouchControllerState {
  stickX: number;
  stickY: number;
  stickMag: number;
  sprint: boolean;
  stickActive: boolean;
  buttons: Record<XboxButtonId, boolean>;
  visible: boolean;
  rendered: boolean;
  tier: ControllerSchemeTier;
  appliedSchemeId: string;
  inputMode: PlajahInputMode;
}

export interface PlajahTouchControllerHandle {
  readonly root: HTMLDivElement;
  readonly policy: ControllerSchemePolicyResult;
  setVisible(visible: boolean): void;
  setLayout(layout: 'overlay' | 'handheld-bottom'): void;
  setButtonState(id: XboxButtonId, patch: PlajahTouchButtonPatch): void;
  setButtonsConfig(updates: Partial<Record<XboxButtonId, Partial<PlajahTouchButtonConfig>>>): void;
  clearInputs(): void;
  getState(): PlajahTouchControllerState;
  dispose(): void;
}

const ALL_BUTTON_IDS: XboxButtonId[] = [
  'A', 'B', 'X', 'Y',
  'LB', 'LT', 'RB', 'RT',
  'VIEW', 'MENU',
  'DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT',
];

const XBOX_GLYPH_LABEL: Record<XboxButtonId, string> = {
  A: 'A',
  B: 'B',
  X: 'X',
  Y: 'Y',
  LB: 'LB',
  LT: 'LT',
  RB: 'RB',
  RT: 'RT',
  VIEW: '⧉',
  MENU: '≡',
  DPAD_UP: '▲',
  DPAD_DOWN: '▼',
  DPAD_LEFT: '◀',
  DPAD_RIGHT: '▶',
};

function injectStandardControllerCss(): void {
  if (typeof document === 'undefined' || document.getElementById('plajah-xbox-touch-css')) return;
  const style = document.createElement('style');
  style.id = 'plajah-xbox-touch-css';
  style.textContent = `
    .pjx-root {
      --pjx-btn: clamp(46px, 12.2vw, 58px);
      --pjx-stick: clamp(104px, 27vw, 128px);
      --pjx-nub: clamp(42px, 11vw, 52px);
      --pjx-bg: rgba(14, 16, 28, 0.56);
      --pjx-border: rgba(255, 255, 255, 0.24);
      --pjx-accent: #00daf3;
      --pjx-text: #f4f7ff;
      --pjx-sub: rgba(232, 240, 255, 0.84);
      --pjx-pad-x: max(12px, var(--pj-safe-left, env(safe-area-inset-left, 0px)));
      --pjx-pad-r: max(12px, var(--pj-safe-right, env(safe-area-inset-right, 0px)));
      --pjx-pad-b: max(12px, var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px)));
      position: fixed;
      inset: 0;
      z-index: 24;
      pointer-events: none;
      user-select: none;
      -webkit-user-select: none;
      touch-action: none;
      font-family: Inter, system-ui, -apple-system, sans-serif;
      color: var(--pjx-text);
      opacity: 1;
      transition: opacity 0.18s ease;
    }
    .pjx-root.pjx-hidden {
      display: none !important;
    }
    .pjx-root[data-theme="eraclash"] {
      --pjx-bg: rgba(18, 12, 7, 0.62);
      --pjx-border: rgba(212, 166, 94, 0.42);
      --pjx-accent: #f0c46a;
      --pjx-text: #f7ebd2;
      --pjx-sub: rgba(244, 224, 184, 0.88);
    }
    .pjx-root[data-theme="apex"] {
      --pjx-bg: rgba(14, 8, 28, 0.58);
      --pjx-border: rgba(0, 218, 243, 0.34);
      --pjx-accent: #ff8c00;
      --pjx-text: #f5f7ff;
      --pjx-sub: rgba(216, 232, 255, 0.86);
    }

    /* Fullscreen look drag layer behind button clusters */
    .pjx-look {
      position: absolute;
      inset: 0;
      z-index: 1;
      pointer-events: auto;
      touch-action: none;
    }

    /* Main left & right ergonomic thumb clusters */
    .pjx-zone {
      position: absolute;
      z-index: 3;
      pointer-events: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .pjx-left {
      left: var(--pjx-pad-x);
      bottom: var(--pjx-pad-b);
      align-items: flex-start;
    }
    .pjx-right {
      right: var(--pjx-pad-r);
      bottom: var(--pjx-pad-b);
      align-items: flex-end;
    }

    /* Shoulders (LT/LB and RB/RT) cleanly arched above Stick and ABXY */
    .pjx-shoulders {
      display: flex;
      align-items: center;
      gap: 7px;
      pointer-events: none;
    }
    .pjx-sh {
      pointer-events: auto;
      touch-action: none;
      min-width: clamp(54px, 14.5vw, 72px);
      height: clamp(34px, 8.6vw, 42px);
      padding: 0 10px;
      border-radius: 13px 13px 10px 10px;
      border: 1.5px solid var(--pjx-border);
      background: var(--pjx-bg);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: var(--pjx-text);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      line-height: 1.05;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.36), inset 0 1px 0 rgba(255, 255, 255, 0.12);
      transition: transform 0.06s ease, background 0.08s ease, border-color 0.08s ease;
    }
    .pjx-sh.pjx-trig {
      border-radius: 16px 16px 10px 10px;
      border-color: color-mix(in srgb, var(--pjx-accent) 55%, rgba(255, 255, 255, 0.25));
      min-width: clamp(60px, 16vw, 80px);
    }
    .pjx-sh .pjx-g {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.08em;
      opacity: 0.92;
    }
    .pjx-sh .pjx-l {
      font-size: 8.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--pjx-sub);
      margin-top: 1px;
      max-width: 72px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Left Thumbstick + optional D-Pad row */
    .pjx-left-deck {
      display: flex;
      align-items: flex-end;
      gap: 10px;
      pointer-events: none;
    }
    .pjx-stick-zone {
      position: relative;
      width: calc(var(--pjx-stick) + 18px);
      height: calc(var(--pjx-stick) + 18px);
      display: grid;
      place-items: center;
      pointer-events: auto;
      touch-action: none;
    }
    .pjx-stick-base {
      position: relative;
      width: var(--pjx-stick);
      height: var(--pjx-stick);
      border-radius: 50%;
      background: radial-gradient(circle at 50% 45%, rgba(255, 255, 255, 0.07), var(--pjx-bg) 68%, rgba(0, 0, 0, 0.45));
      border: 2px solid var(--pjx-border);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.42), inset 0 0 18px rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(6px);
      -webkit-backdrop-filter: blur(6px);
      display: grid;
      place-items: center;
      transition: border-color 0.12s ease, box-shadow 0.12s ease;
    }
    .pjx-stick-base::before {
      content: '';
      position: absolute;
      inset: 14%;
      border-radius: 50%;
      border: 1px dashed rgba(255, 255, 255, 0.16);
      pointer-events: none;
    }
    .pjx-stick-zone.pjx-sprint .pjx-stick-base {
      border-color: var(--pjx-accent);
      box-shadow: 0 0 20px color-mix(in srgb, var(--pjx-accent) 45%, transparent), inset 0 0 14px color-mix(in srgb, var(--pjx-accent) 25%, transparent);
    }
    .pjx-stick-arrows {
      position: absolute;
      inset: 5px;
      pointer-events: none;
      opacity: 0.44;
      font-size: 9px;
      font-weight: 700;
    }
    .pjx-stick-arrows span {
      position: absolute;
      line-height: 1;
    }
    .pjx-stick-arrows .a-u { top: 2px; left: 50%; transform: translateX(-50%); }
    .pjx-stick-arrows .a-d { bottom: 2px; left: 50%; transform: translateX(-50%); }
    .pjx-stick-arrows .a-l { left: 4px; top: 50%; transform: translateY(-50%); }
    .pjx-stick-arrows .a-r { right: 4px; top: 50%; transform: translateY(-50%); }
    .pjx-stick-nub {
      width: var(--pjx-nub);
      height: var(--pjx-nub);
      border-radius: 50%;
      background: radial-gradient(circle at 35% 30%, rgba(255, 255, 255, 0.42), rgba(145, 165, 200, 0.22) 55%, rgba(18, 22, 34, 0.85));
      border: 2px solid rgba(255, 255, 255, 0.65);
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.52), inset 0 1px 4px rgba(255, 255, 255, 0.35);
      display: grid;
      place-items: center;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: rgba(255, 255, 255, 0.82);
      will-change: transform;
      pointer-events: none;
    }
    .pjx-stick-zone.pjx-active .pjx-stick-nub {
      border-color: var(--pjx-accent);
      box-shadow: 0 0 16px color-mix(in srgb, var(--pjx-accent) 60%, transparent), inset 0 1px 4px rgba(255, 255, 255, 0.5);
    }

    /* Optional compact Xbox D-pad beside LS */
    .pjx-dpad {
      position: relative;
      width: 78px;
      height: 78px;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      grid-template-rows: repeat(3, 1fr);
      gap: 2px;
      pointer-events: none;
      margin-bottom: 6px;
    }
    .pjx-dp {
      pointer-events: auto;
      touch-action: none;
      border-radius: 6px;
      border: 1px solid var(--pjx-border);
      background: var(--pjx-bg);
      color: var(--pjx-text);
      font-size: 10px;
      font-weight: 800;
      display: grid;
      place-items: center;
      padding: 0;
      min-height: 0 !important;
    }
    .pjx-dp[data-id="DPAD_UP"] { grid-column: 2; grid-row: 1; }
    .pjx-dp[data-id="DPAD_LEFT"] { grid-column: 1; grid-row: 2; }
    .pjx-dp[data-id="DPAD_RIGHT"] { grid-column: 3; grid-row: 2; }
    .pjx-dp[data-id="DPAD_DOWN"] { grid-column: 2; grid-row: 3; }

    /* Authentic Xbox ABXY Diamond */
    .pjx-abxy {
      position: relative;
      width: calc(var(--pjx-btn) * 2.58);
      height: calc(var(--pjx-btn) * 2.52);
      pointer-events: none;
    }
    .pjx-face {
      position: absolute;
      width: var(--pjx-btn);
      height: var(--pjx-btn);
      border-radius: 50%;
      pointer-events: auto;
      touch-action: none;
      background: var(--pjx-bg);
      border: 2px solid var(--pjx-border);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: var(--pjx-text);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 1px;
      padding: 0;
      min-height: 0 !important;
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.16);
      transition: transform 0.06s ease, box-shadow 0.08s ease, background 0.08s ease;
    }
    /* Ergonomic Xbox diamond positions (slightly tilted to match natural right-thumb arc) */
    .pjx-face[data-id="Y"] { left: 50%; top: 0; transform: translateX(-50%); border-color: rgba(242, 201, 76, 0.78); }
    .pjx-face[data-id="X"] { left: 0; top: 50%; transform: translateY(-50%); border-color: rgba(59, 130, 246, 0.82); }
    .pjx-face[data-id="B"] { right: 0; top: 50%; transform: translateY(-50%); border-color: rgba(239, 68, 68, 0.82); }
    .pjx-face[data-id="A"] { left: 50%; bottom: 0; transform: translateX(-50%); border-color: rgba(34, 197, 94, 0.85); }

    .pjx-face .pjx-g {
      width: 21px;
      height: 21px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 12px;
      font-weight: 900;
      line-height: 1;
      color: #fff;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.55);
    }
    .pjx-face[data-id="A"] .pjx-g { background: #1e9e49; }
    .pjx-face[data-id="B"] .pjx-g { background: #cf342e; }
    .pjx-face[data-id="X"] .pjx-g { background: #2667d4; }
    .pjx-face[data-id="Y"] .pjx-g { background: #d4a017; color: #1a1204; text-shadow: none; }
    .pjx-face .pjx-l {
      font-size: 8.5px;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--pjx-sub);
      line-height: 1;
      max-width: calc(var(--pjx-btn) - 6px);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* Active / Ready / Locked / Accent feedback */
    .pjx-btn.pjx-held,
    .pjx-btn.pjx-active {
      background: color-mix(in srgb, var(--pjx-accent) 44%, rgba(16, 18, 30, 0.78)) !important;
      border-color: #fff !important;
      box-shadow: 0 0 18px color-mix(in srgb, var(--pjx-accent) 68%, transparent);
    }
    .pjx-face[data-id="Y"].pjx-held { transform: translateX(-50%) scale(0.92); }
    .pjx-face[data-id="A"].pjx-held { transform: translateX(-50%) scale(0.92); }
    .pjx-face[data-id="X"].pjx-held { transform: translateY(-50%) scale(0.92); }
    .pjx-face[data-id="B"].pjx-held { transform: translateY(-50%) scale(0.92); }
    .pjx-sh.pjx-held, .pjx-dp.pjx-held, .pjx-util-btn.pjx-held { transform: scale(0.93); }

    .pjx-btn.pjx-ready {
      border-color: #ffe078 !important;
      box-shadow: 0 0 18px rgba(255, 212, 82, 0.72), inset 0 0 10px rgba(255, 212, 82, 0.35);
      animation: pjxPulse 1s ease-in-out infinite alternate;
    }
    @keyframes pjxPulse {
      from { box-shadow: 0 0 8px rgba(255, 212, 82, 0.45); }
      to { box-shadow: 0 0 22px rgba(255, 212, 82, 0.92); }
    }
    .pjx-btn.pjx-locked {
      opacity: 0.38;
      filter: grayscale(0.5);
    }
    .pjx-btn.pjx-btn-hidden {
      display: none !important;
    }
    .pjx-btn[data-accent="primary"] {
      border-color: rgba(34, 197, 94, 0.75);
      background: rgba(16, 48, 28, 0.64);
    }
    .pjx-btn[data-accent="danger"] {
      border-color: rgba(239, 68, 68, 0.75);
      background: rgba(54, 16, 18, 0.62);
    }
    .pjx-btn[data-accent="gold"] {
      border-color: rgba(242, 201, 76, 0.78);
      background: rgba(54, 38, 12, 0.62);
    }
    .pjx-btn[data-accent="cyan"] {
      border-color: rgba(0, 218, 243, 0.72);
      background: rgba(10, 38, 52, 0.62);
    }

    /* Utility center pills (VIEW / MENU) */
    .pjx-util {
      position: absolute;
      left: 50%;
      bottom: max(12px, var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px)));
      transform: translateX(-50%);
      z-index: 4;
      display: flex;
      align-items: center;
      gap: 8px;
      pointer-events: none;
    }
    .pjx-util-btn {
      pointer-events: auto;
      touch-action: none;
      height: 32px;
      min-height: 32px !important;
      padding: 0 11px;
      border-radius: 999px;
      border: 1.5px solid var(--pjx-border);
      background: var(--pjx-bg);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      color: var(--pjx-text);
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
    }

    /* Compact portrait sizing so LS + ABXY never overlap even on 360px wide phones */
    @media (max-width: 480px) and (orientation: portrait) {
      .pjx-root {
        --pjx-btn: clamp(42px, 11.4vw, 50px);
        --pjx-stick: clamp(96px, 26vw, 112px);
        --pjx-nub: clamp(38px, 10.5vw, 46px);
        --pjx-pad-x: max(8px, var(--pj-safe-left, env(safe-area-inset-left, 0px)));
        --pjx-pad-r: max(8px, var(--pj-safe-right, env(safe-area-inset-right, 0px)));
        --pjx-pad-b: max(14px, calc(var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px)) + 8px));
      }
      .pjx-util {
        bottom: calc(var(--pjx-pad-b) + var(--pjx-btn) * 2.52 + 48px);
      }
      .pjx-dpad {
        display: none !important;
      }
    }

    /* Landscape phone sizing: keep vertical profile sleek so the 3D horizon stays wide open */
    @media (max-height: 500px) and (orientation: landscape) {
      .pjx-root {
        --pjx-btn: clamp(44px, 12vh, 54px);
        --pjx-stick: clamp(92px, 27vh, 114px);
        --pjx-nub: clamp(36px, 11vh, 46px);
        --pjx-pad-b: max(8px, var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px)));
      }
      .pjx-sh {
        height: 32px;
        min-width: 54px;
      }
    }

    /* Handheld Bottom Dock mode (used in Era Clash 2D portrait: game sits in upper 16:9 frame, Xbox pad docks below) */
    .pjx-root.pjx-handheld-dock {
      position: relative;
      inset: auto;
      width: 100%;
      height: 100%;
      min-height: 220px;
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 10px var(--pjx-pad-r) max(14px, var(--pj-safe-bottom, env(safe-area-inset-bottom, 0px))) var(--pjx-pad-x);
      box-sizing: border-box;
      background: linear-gradient(180deg, rgba(20, 14, 9, 0.96), rgba(9, 6, 4, 0.99));
      border-top: 1.5px solid rgba(201, 151, 63, 0.32);
    }
    .pjx-root.pjx-handheld-dock .pjx-look {
      display: none;
    }
    .pjx-root.pjx-handheld-dock .pjx-util {
      position: relative;
      left: auto;
      bottom: auto;
      transform: none;
      justify-content: center;
      margin-bottom: 6px;
    }
    .pjx-root.pjx-handheld-dock .pjx-dock-row {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      width: 100%;
      flex: 1 1 auto;
    }
    .pjx-root.pjx-handheld-dock .pjx-zone {
      position: relative;
      left: auto;
      right: auto;
      bottom: auto;
    }
  `;
  document.head.appendChild(style);
}

export function createPlajahTouchController(opts: PlajahTouchControllerOptions): PlajahTouchControllerHandle {
  injectStandardControllerCss();

  const policy = resolveControllerSchemePolicy(opts.tier ?? 'standard', opts.customScheme);
  if (policy.rejectedCustomSchemeId) {
    console.info(
      `[plajah-touch] Custom controller scheme "${policy.rejectedCustomSchemeId}" requires the Pro Developer tier; enforcing Plajah Standard Virtual Xbox Controller.`,
    );
  }

  let customStyleEl: HTMLStyleElement | null = null;
  if (policy.customAllowed && opts.customScheme?.cssOverrides && typeof document !== 'undefined') {
    customStyleEl = document.createElement('style');
    customStyleEl.dataset.plajahCustomScheme = policy.appliedSchemeId;
    customStyleEl.textContent = opts.customScheme.cssOverrides;
    document.head.appendChild(customStyleEl);
  }

  const inputDetector = installInputModeDetector();
  const sprintThreshold = opts.sprintThreshold ?? 0.88;
  const stickDeadzone = opts.stickDeadzone ?? 0.08;

  const buttonConfigs: Partial<Record<XboxButtonId, PlajahTouchButtonConfig>> = { ...opts.buttons };
  const buttonPressed = {} as Record<XboxButtonId, boolean>;
  for (const id of ALL_BUTTON_IDS) buttonPressed[id] = false;
  const buttonEls = new Map<XboxButtonId, HTMLButtonElement>();
  const buttonPointers = new Map<XboxButtonId, number>();

  let wantVisible = opts.initialVisible ?? true;
  let currentLayout: 'overlay' | 'handheld-bottom' = opts.layout ?? 'overlay';
  const stick: PlajahTouchStickState = { x: 0, y: 0, mag: 0, sprint: false, active: false };

  const root = document.createElement('div');
  root.className = 'pjx-root';
  root.dataset.gameId = opts.gameId;
  root.dataset.tier = policy.effectiveTier;
  root.dataset.scheme = policy.appliedSchemeId;
  root.dataset.theme = opts.theme ?? 'plajah';
  root.setAttribute('aria-label', 'Plajah Virtual Xbox Controller');
  if (typeof opts.zIndex === 'number') root.style.zIndex = String(opts.zIndex);

  const lookLayer = document.createElement('div');
  lookLayer.className = 'pjx-look';
  if (!opts.enableLookPad) lookLayer.style.display = 'none';
  root.appendChild(lookLayer);

  const utilRow = document.createElement('div');
  utilRow.className = 'pjx-util';

  const dockRow = document.createElement('div');
  dockRow.className = 'pjx-dock-row';
  dockRow.style.display = 'contents';

  const leftZone = document.createElement('div');
  leftZone.className = 'pjx-zone pjx-left';

  const rightZone = document.createElement('div');
  rightZone.className = 'pjx-zone pjx-right';

  const leftShoulders = document.createElement('div');
  leftShoulders.className = 'pjx-shoulders';
  const rightShoulders = document.createElement('div');
  rightShoulders.className = 'pjx-shoulders';

  const leftDeck = document.createElement('div');
  leftDeck.className = 'pjx-left-deck';

  // Left Analog Thumbstick (LS)
  const stickZone = document.createElement('div');
  stickZone.className = 'pjx-stick-zone';
  const stickBase = document.createElement('div');
  stickBase.className = 'pjx-stick-base';
  const stickArrows = document.createElement('div');
  stickArrows.className = 'pjx-stick-arrows';
  stickArrows.innerHTML = '<span class="a-u">▲</span><span class="a-d">▼</span><span class="a-l">◀</span><span class="a-r">▶</span>';
  const stickNub = document.createElement('div');
  stickNub.className = 'pjx-stick-nub';
  stickNub.textContent = opts.stickLabel ?? 'LS';
  stickBase.append(stickArrows, stickNub);
  stickZone.appendChild(stickBase);
  leftDeck.appendChild(stickZone);

  // Optional compact D-pad
  const hasDpad = Boolean(
    buttonConfigs.DPAD_UP || buttonConfigs.DPAD_DOWN || buttonConfigs.DPAD_LEFT || buttonConfigs.DPAD_RIGHT,
  );
  const dpadEl = document.createElement('div');
  dpadEl.className = 'pjx-dpad';
  if (hasDpad) leftDeck.appendChild(dpadEl);

  leftZone.append(leftShoulders, leftDeck);

  // Authentic Xbox ABXY Diamond
  const abxy = document.createElement('div');
  abxy.className = 'pjx-abxy';
  rightZone.append(rightShoulders, abxy);

  dockRow.append(leftZone, rightZone);
  root.append(utilRow, dockRow);

  const pulseHaptic = (kind: PlajahTouchButtonConfig['haptic'] = 'light'): void => {
    if (kind === 'none') return;
    PlajahAndroidRuntimeBridge.hapticPulse(kind);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(kind === 'impact' ? 18 : kind === 'medium' ? 12 : 7);
      }
    } catch { /* ignore */ }
  };

  const makeButton = (id: XboxButtonId, kind: 'face' | 'shoulder' | 'trigger' | 'util' | 'dpad'): HTMLButtonElement | null => {
    const cfg = buttonConfigs[id];
    if (!cfg) return null;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.id = id;
    if (cfg.accent && cfg.accent !== 'default') btn.dataset.accent = cfg.accent;
    btn.setAttribute('aria-label', cfg.ariaLabel ?? `${id} ${cfg.label}`);

    if (kind === 'face') {
      btn.className = 'pjx-btn pjx-face';
      btn.innerHTML = `<span class="pjx-g">${XBOX_GLYPH_LABEL[id]}</span><span class="pjx-l">${cfg.label}</span>`;
    } else if (kind === 'shoulder' || kind === 'trigger') {
      btn.className = `pjx-btn pjx-sh${kind === 'trigger' ? ' pjx-trig' : ''}`;
      btn.innerHTML = `<span class="pjx-g">${XBOX_GLYPH_LABEL[id]}</span><span class="pjx-l">${cfg.label}</span>`;
    } else if (kind === 'dpad') {
      btn.className = 'pjx-btn pjx-dp';
      btn.textContent = XBOX_GLYPH_LABEL[id];
      btn.title = cfg.label;
    } else {
      btn.className = 'pjx-btn pjx-util-btn';
      btn.innerHTML = `<span class="pjx-g">${XBOX_GLYPH_LABEL[id]}</span><span class="pjx-l">${cfg.label}</span>`;
    }
    if (cfg.hidden) btn.classList.add('pjx-btn-hidden');

    const releaseBtn = (): void => {
      if (!buttonPressed[id]) return;
      buttonPressed[id] = false;
      buttonPointers.delete(id);
      btn.classList.remove('pjx-held');
      buttonConfigs[id]?.onUp?.();
    };

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (btn.classList.contains('pjx-locked')) return;
      buttonPointers.set(id, e.pointerId);
      try { btn.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
      if (!buttonPressed[id]) {
        buttonPressed[id] = true;
        btn.classList.add('pjx-held');
        pulseHaptic(buttonConfigs[id]?.haptic ?? 'light');
        buttonConfigs[id]?.onDown?.();
        buttonConfigs[id]?.onTap?.();
      }
    });
    const onEnd = (e: PointerEvent): void => {
      if (buttonPointers.get(id) === e.pointerId) {
        e.preventDefault();
        releaseBtn();
      }
    };
    btn.addEventListener('pointerup', onEnd);
    btn.addEventListener('pointercancel', onEnd);
    btn.addEventListener('lostpointercapture', releaseBtn);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());

    buttonEls.set(id, btn);
    return btn;
  };

  // Populate standard Xbox layout slots in fixed ergonomic order
  for (const id of ['LT', 'LB'] as XboxButtonId[]) {
    const b = makeButton(id, id === 'LT' ? 'trigger' : 'shoulder');
    if (b) leftShoulders.appendChild(b);
  }
  for (const id of ['RB', 'RT'] as XboxButtonId[]) {
    const b = makeButton(id, id === 'RT' ? 'trigger' : 'shoulder');
    if (b) rightShoulders.appendChild(b);
  }
  for (const id of ['Y', 'X', 'B', 'A'] as XboxButtonId[]) {
    const b = makeButton(id, 'face');
    if (b) abxy.appendChild(b);
  }
  for (const id of ['DPAD_UP', 'DPAD_LEFT', 'DPAD_RIGHT', 'DPAD_DOWN'] as XboxButtonId[]) {
    const b = makeButton(id, 'dpad');
    if (b) dpadEl.appendChild(b);
  }
  for (const id of ['VIEW', 'MENU'] as XboxButtonId[]) {
    const b = makeButton(id, 'util');
    if (b) utilRow.appendChild(b);
  }
  if (!utilRow.childElementCount) utilRow.style.display = 'none';

  // Left Analog Thumbstick pointer handling (forgiving re-center inside left thumb zone)
  let stickPointerId = -1;
  let stickOriginX = 0;
  let stickOriginY = 0;
  let stickMaxR = 46;

  const emitStick = (): void => {
    opts.onStick?.({ ...stick });
  };

  const resetStick = (): void => {
    stickPointerId = -1;
    stick.x = 0;
    stick.y = 0;
    stick.mag = 0;
    stick.sprint = false;
    stick.active = false;
    stickNub.style.transform = '';
    stickBase.style.transform = '';
    stickZone.classList.remove('pjx-active', 'pjx-sprint');
    emitStick();
  };

  const updateStickFromClient = (clientX: number, clientY: number): void => {
    const dx = clientX - stickOriginX;
    const dy = clientY - stickOriginY;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(stickMaxR, dist);
    const angle = dist > 0.001 ? Math.atan2(dy, dx) : 0;
    const nx = Math.cos(angle) * clampedDist;
    const ny = Math.sin(angle) * clampedDist;
    stickNub.style.transform = `translate3d(${nx.toFixed(1)}px, ${ny.toFixed(1)}px, 0)`;

    const rawMag = stickMaxR > 0 ? clampedDist / stickMaxR : 0;
    if (rawMag <= stickDeadzone) {
      stick.x = 0;
      stick.y = 0;
      stick.mag = 0;
      stick.sprint = false;
    } else {
      const shapedMag = Math.min(1, (rawMag - stickDeadzone) / (1 - stickDeadzone));
      stick.x = Math.cos(angle) * shapedMag;
      stick.y = -Math.sin(angle) * shapedMag; // +1 = UP / FORWARD
      stick.mag = shapedMag;
      stick.sprint = rawMag >= sprintThreshold;
    }
    stickZone.classList.toggle('pjx-sprint', stick.sprint);
    emitStick();
  };

  stickZone.addEventListener('pointerdown', (e) => {
    if (stickPointerId !== -1) return;
    e.preventDefault();
    e.stopPropagation();
    stickPointerId = e.pointerId;
    try { stickZone.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    const rect = stickBase.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    stickMaxR = Math.max(30, rect.width * 0.42);
    // Gentle bounded re-anchor (up to ±22px) so landing slightly off center feels effortless
    const offX = Math.max(-22, Math.min(22, e.clientX - cx));
    const offY = Math.max(-22, Math.min(22, e.clientY - cy));
    stickOriginX = cx + offX;
    stickOriginY = cy + offY;
    stickBase.style.transform = `translate3d(${offX.toFixed(1)}px, ${offY.toFixed(1)}px, 0)`;
    stick.active = true;
    stickZone.classList.add('pjx-active');
    updateStickFromClient(e.clientX, e.clientY);
  });
  stickZone.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stickPointerId) return;
    e.preventDefault();
    updateStickFromClient(e.clientX, e.clientY);
  });
  const onStickEnd = (e: PointerEvent): void => {
    if (e.pointerId !== stickPointerId) return;
    e.preventDefault();
    resetStick();
  };
  stickZone.addEventListener('pointerup', onStickEnd);
  stickZone.addEventListener('pointercancel', onStickEnd);
  stickZone.addEventListener('lostpointercapture', resetStick);
  stickZone.addEventListener('contextmenu', (e) => e.preventDefault());

  // Right-half / open-screen look drag layer
  let lookPointerId = -1;
  let lookLastX = 0;
  let lookLastY = 0;

  lookLayer.addEventListener('pointerdown', (e) => {
    if (!opts.enableLookPad || lookPointerId !== -1) return;
    if (e.pointerType !== 'touch') return;
    if (opts.shouldCaptureLook && !opts.shouldCaptureLook(e)) return;
    e.preventDefault();
    lookPointerId = e.pointerId;
    lookLastX = e.clientX;
    lookLastY = e.clientY;
    try { lookLayer.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
  });
  lookLayer.addEventListener('pointermove', (e) => {
    if (e.pointerId !== lookPointerId) return;
    e.preventDefault();
    const dx = e.clientX - lookLastX;
    const dy = e.clientY - lookLastY;
    lookLastX = e.clientX;
    lookLastY = e.clientY;
    opts.onLook?.(dx, dy);
  });
  const onLookEnd = (e: PointerEvent): void => {
    if (e.pointerId !== lookPointerId) return;
    lookPointerId = -1;
  };
  lookLayer.addEventListener('pointerup', onLookEnd);
  lookLayer.addEventListener('pointercancel', onLookEnd);
  lookLayer.addEventListener('lostpointercapture', () => { lookPointerId = -1; });

  const clearInputs = (): void => {
    if (stick.active || stick.mag > 0) resetStick();
    lookPointerId = -1;
    for (const id of ALL_BUTTON_IDS) {
      if (buttonPressed[id]) {
        buttonPressed[id] = false;
        buttonPointers.delete(id);
        buttonEls.get(id)?.classList.remove('pjx-held');
        buttonConfigs[id]?.onUp?.();
      }
    }
  };

  const syncLayoutClass = (): void => {
    const portrait = typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
    const useDocked = currentLayout === 'handheld-bottom' && portrait;
    root.classList.toggle('pjx-handheld-dock', useDocked);
    dockRow.style.display = useDocked ? 'flex' : 'contents';
  };

  let isRendered = false;
  const syncVisibility = (): void => {
    const mode = getActiveInputMode();
    const shouldRender = wantVisible && (Boolean(opts.forceShow) || mode === 'touch');
    isRendered = shouldRender;
    root.classList.toggle('pjx-hidden', !shouldRender);
    if (!shouldRender) clearInputs();
    syncLayoutClass();
  };

  const mountTarget = opts.mount ?? (typeof document !== 'undefined' ? document.body : null);
  mountTarget?.appendChild(root);

  const offInput = inputDetector.onChange(() => syncVisibility());
  const onResize = (): void => syncLayoutClass();
  const onVisChange = (): void => { if (document.hidden) clearInputs(); };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    window.addEventListener('blur', clearInputs);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisChange);
  }
  syncVisibility();

  return {
    root,
    policy,
    setVisible(visible: boolean) {
      wantVisible = visible;
      syncVisibility();
    },
    setLayout(layout: 'overlay' | 'handheld-bottom') {
      currentLayout = layout;
      syncLayoutClass();
    },
    setButtonState(id: XboxButtonId, patch: PlajahTouchButtonPatch) {
      const btn = buttonEls.get(id);
      if (!btn) return;
      if (typeof patch.label === 'string') {
        const lEl = btn.querySelector('.pjx-l');
        if (lEl) lEl.textContent = patch.label;
        if (buttonConfigs[id]) buttonConfigs[id]!.label = patch.label;
      }
      if (typeof patch.active === 'boolean') btn.classList.toggle('pjx-active', patch.active);
      if (typeof patch.ready === 'boolean') btn.classList.toggle('pjx-ready', patch.ready);
      if (typeof patch.locked === 'boolean') {
        btn.classList.toggle('pjx-locked', patch.locked);
        if (patch.locked && buttonPressed[id]) {
          buttonPressed[id] = false;
          btn.classList.remove('pjx-held');
          buttonConfigs[id]?.onUp?.();
        }
      }
      if (typeof patch.hidden === 'boolean') btn.classList.toggle('pjx-btn-hidden', patch.hidden);
    },
    setButtonsConfig(updates: Partial<Record<XboxButtonId, Partial<PlajahTouchButtonConfig>>>) {
      for (const [key, patch] of Object.entries(updates) as [XboxButtonId, Partial<PlajahTouchButtonConfig>][]) {
        if (!patch || !buttonConfigs[key]) continue;
        Object.assign(buttonConfigs[key]!, patch);
        const btn = buttonEls.get(key);
        if (btn && typeof patch.label === 'string') {
          const lEl = btn.querySelector('.pjx-l');
          if (lEl) lEl.textContent = patch.label;
        }
        if (btn && patch.accent) btn.dataset.accent = patch.accent;
        if (btn && typeof patch.hidden === 'boolean') btn.classList.toggle('pjx-btn-hidden', patch.hidden);
      }
    },
    clearInputs,
    getState(): PlajahTouchControllerState {
      return {
        stickX: stick.x,
        stickY: stick.y,
        stickMag: stick.mag,
        sprint: stick.sprint,
        stickActive: stick.active,
        buttons: { ...buttonPressed },
        visible: wantVisible,
        rendered: isRendered,
        tier: policy.effectiveTier,
        appliedSchemeId: policy.appliedSchemeId,
        inputMode: getActiveInputMode(),
      };
    },
    dispose() {
      clearInputs();
      offInput();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', onResize);
        window.removeEventListener('orientationchange', onResize);
        window.removeEventListener('blur', clearInputs);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisChange);
      }
      root.remove();
      customStyleEl?.remove();
    },
  };
}
