// Standardized Plajah Virtual Xbox-Style Touch Controller for Era Clash 3D.
// Replaces the legacy ad-hoc floating buttons with Plajah's unified Xbox controller layout:
//   - Left Thumb Zone:   Virtual Analog Left Thumbstick (LS, outer-ring Sprint) + LT (Kick) / LB (Guard)
//   - Right Thumb Zone:  Xbox ABXY Diamond (A Jump, B Roll, X Strike, Y Blade) + RB (Action) / RT (Super / Draw)
//   - Utility Pills:     VIEW (Map) · MENU (Pause)
//   - Open-Area Drag:    Smooth 3D camera orbit (or harpoon/bow reticle aiming while AimThrow is active)
// Automatically hides whenever a physical keyboard/mouse or hardware gamepad connects.

import {
  getActiveInputMode,
  installInputModeDetector,
} from '../../../playkit/platform/mobileStandard';
import {
  createPlajahTouchController,
  type ControllerSchemeTier,
  type CustomControllerScheme,
} from '../../../playkit/platform/plajahTouchController';
import type { Action } from './binds';

export interface TouchDeps {
  /** Analog move: x right, y forward, magnitude 0..1 (player.stick). */
  stick: { set(x: number, y: number): unknown };
  setRun(on: boolean): void;
  /** Camera look in radians this frame (player.look). */
  look(dYaw: number, dPitch: number): void;
  /** Optional aim-reticle nudge when harpoon/bow aiming is active. */
  aimLook?(dYaw: number, dPitch: number): void;
  /** Returns true when interactive harpoon/bow aiming is active. */
  isAiming?(): boolean;
  /** Cancel aiming (e.g. B button while aiming). */
  cancelAim?(): void;
  press(a: Action): void;
  release(a: Action): void;
  pause(): void;
  map?(): void;
  /** Developer tier (defaults to 'standard', enforcing Plajah's unified Xbox touch layout). */
  tier?: ControllerSchemeTier;
  customScheme?: CustomControllerScheme | null;
}

/** Does this device take touch first (a phone or tablet, not a touchscreen laptop)? */
export const touchFirst = () =>
  typeof matchMedia === 'function' &&
  matchMedia('(pointer: coarse)').matches &&
  !matchMedia('(any-pointer: fine)').matches;

export function mountTouch(d: TouchDeps) {
  installInputModeDetector();

  let active = false;
  let aimingNow = false;
  let superReadyNow = false;

  const ctrl = createPlajahTouchController({
    gameId: 'era-clash-3d',
    layout: 'overlay',
    theme: 'eraclash',
    tier: d.tier ?? 'standard',
    customScheme: d.customScheme ?? null,
    stickLabel: 'LS',
    sprintThreshold: 0.88,
    stickDeadzone: 0.10,
    initialVisible: false,
    zIndex: 18,
    onStick: (s) => {
      d.stick.set(s.x, s.y);
      d.setRun(s.sprint);
    },
    enableLookPad: true,
    shouldCaptureLook: (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('#prologue, #story, #pause, #binds, #end, #worldMap, button, a, input, select')) {
        return false;
      }
      return true;
    },
    onLook: (dx, dy) => {
      if (d.isAiming?.() && d.aimLook) {
        d.aimLook(-dx * 0.0046, -dy * 0.0038);
      } else {
        d.look(-dx * 0.0055, -dy * 0.004);
      }
    },
    buttons: {
      // Authentic Xbox ABXY Diamond
      A: {
        label: 'JUMP',
        haptic: 'light',
        onDown: () => d.press('jump'),
        onUp: () => d.release('jump'),
      },
      B: {
        label: 'ROLL',
        haptic: 'light',
        onDown: () => {
          if (d.isAiming?.() && d.cancelAim) d.cancelAim();
          else d.press('roll');
        },
        onUp: () => d.release('roll'),
      },
      X: {
        label: 'STRIKE',
        haptic: 'medium',
        onDown: () => d.press('punch'),
        onUp: () => d.release('punch'),
      },
      Y: {
        label: 'BLADE',
        haptic: 'medium',
        onDown: () => d.press('blade'),
        onUp: () => d.release('blade'),
      },
      // Left Shoulders (Guard + Kick)
      LB: {
        label: 'GUARD',
        haptic: 'light',
        onDown: () => d.press('block'),
        onUp: () => d.release('block'),
      },
      LT: {
        label: 'KICK',
        haptic: 'medium',
        onDown: () => d.press('kick'),
        onUp: () => d.release('kick'),
      },
      // Right Shoulders (Contextual Action + Super / Throw)
      RB: {
        label: 'ACTION',
        accent: 'gold',
        haptic: 'medium',
        onDown: () => d.press('grab'),
        onUp: () => d.release('grab'),
      },
      RT: {
        label: 'SUPER',
        accent: 'danger',
        haptic: 'impact',
        onDown: () => {
          if (d.isAiming?.()) d.press('blade');
          else if (superReadyNow) d.press('super');
          else d.press('blade');
        },
        onUp: () => {
          if (d.isAiming?.()) d.release('blade');
        },
      },
      // Utility center pills
      VIEW: {
        label: 'MAP',
        haptic: 'light',
        onTap: () => d.map?.(),
      },
      MENU: {
        label: 'PAUSE',
        haptic: 'light',
        onTap: () => d.pause(),
      },
    },
  });

  function compactOfferLabel(raw?: string | null): string {
    if (!raw) return 'ACTION';
    if (/harpoon|grapple/i.test(raw)) return 'HARPOON';
    if (/alight|torch|fire/i.test(raw)) return 'TORCH';
    if (/board|climb|scale/i.test(raw)) return 'BOARD';
    if (/ashore|land/i.test(raw)) return 'LAND';
    if (/free|cut/i.test(raw)) return 'FREE';
    if (/throw/i.test(raw)) return 'THROW';
    if (/lift|take/i.test(raw)) return 'LIFT';
    if (/talk|speak/i.test(raw)) return 'SPEAK';
    return 'ACTION';
  }

  return {
    controller: ctrl,
    get enabled() {
      return getActiveInputMode() === 'touch';
    },
    /** Call each frame: syncs visibility, Super glow, contextual Action label, and AimThrow controls. */
    sync(playing: boolean, superReady: boolean, actionOfferLabel?: string | null, isAiming = false) {
      superReadyNow = superReady;
      if (playing !== active) {
        active = playing;
        ctrl.setVisible(active);
        if (!active) {
          d.stick.set(0, 0);
          d.setRun(false);
          d.release('block');
        }
      }
      if (isAiming !== aimingNow) {
        aimingNow = isAiming;
        ctrl.setButtonState('B', { label: isAiming ? 'SWIM' : 'ROLL' });
        ctrl.setButtonState('RT', {
          label: isAiming ? 'THROW' : superReady ? 'SUPER' : 'HEAVY',
          ready: isAiming || superReady,
        });
      } else {
        ctrl.setButtonState('RT', {
          label: isAiming ? 'THROW' : superReady ? 'SUPER' : 'HEAVY',
          ready: isAiming || superReady,
        });
      }
      ctrl.setButtonState('RB', {
        label: isAiming ? 'THROW' : compactOfferLabel(actionOfferLabel),
        ready: Boolean(actionOfferLabel) && !isAiming,
      });
    },
  };
}
