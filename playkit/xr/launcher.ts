import {
  DEFAULT_MODE_STORAGE_KEY,
  detectHeadsetExperience,
  saveViewMode,
} from './detect';
import type {
  DetectHeadsetOptions,
  HeadsetDetectionResult,
  XrViewMode,
} from './detect';

export interface PlaykitXrLauncherOptions extends DetectHeadsetOptions {
  /** Container element for the auto-detected headset mode bar (defaults to `document.body`). */
  mount?: HTMLElement;
  /**
   * Show the mode chooser even when no headset is detected (useful on dedicated VR pages).
   * Default: false (auto-shows ONLY when a headset / WebXR runtime is detected).
   */
  alwaysShow?: boolean;
  /** Initial 3D-movie stereo depth strength in [0, 1]. Default: 0.65. */
  initialDepthStrength?: number;
  /** Called whenever the player chooses one of the viewing modes (Immersive, 180°, 360°, 2D+3D Depth, Regular). */
  onSelectMode: (mode: XrViewMode) => Promise<void> | void;
  /** Called when the player adjusts the 3D-movie depth slider. */
  onDepthChange?: (strength: number) => void;
}

export interface PlaykitXrLauncherHandle {
  readonly detection: HeadsetDetectionResult;
  readonly activeMode: XrViewMode;
  readonly depthStrength: number;
  readonly visible: boolean;
  setActiveMode: (mode: XrViewMode) => void;
  setPresenting: (presenting: boolean) => void;
  setDepthStrength: (strength: number) => void;
  dispose: () => void;
}

export interface PlajahXrHostBridgeMessage {
  type: 'plajah.xr.detected' | 'plajah.xr.modeChanged';
  isHeadsetCapable: boolean;
  isStandaloneHeadset: boolean;
  chipClass: string;
  chipLabel: string;
  activeMode: XrViewMode;
  availableModes: XrViewMode[];
}

function postHostXrMessage(msg: PlajahXrHostBridgeMessage): void {
  if (typeof window === 'undefined' || !window.parent || window.parent === window) {
    return;
  }
  try {
    window.parent.postMessage(msg, window.location.origin);
  } catch {
    // ignore cross-origin host
  }
}

/**
 * Universal auto-detecting XR mode bar for any Playkit / Plajah game.
 *
 * - Automatically detects when running on an XR headset (Quest Browser, Android XR Chrome,
 *   Quest Link, or dev `iwer`) without inspecting user-agent strings.
 * - Offers Immersive, 180°, 360°, 2D + 3D Depth (with depth slider), and Regular.
 * - Stays completely invisible on regular non-headset browsers unless `alwaysShow: true`.
 * - Notifies the Plajah host shell (`IframeGameFrame` / `GamePlayerView`) via `postMessage`.
 */
export async function attachPlaykitXrLauncher(
  options: PlaykitXrLauncherOptions,
): Promise<PlaykitXrLauncherHandle> {
  const detection = await detectHeadsetExperience(options);
  let activeMode: XrViewMode = detection.initialMode;
  let depthStrength = Math.min(
    1,
    Math.max(
      0,
      options.initialDepthStrength ?? detection.hardware.cinema.defaultDepthStrength,
    ),
  );
  let presenting = false;

  const shouldRenderUi = Boolean(options.alwaysShow || detection.isHeadsetCapable);

  const announceHost = (type: 'plajah.xr.detected' | 'plajah.xr.modeChanged') => {
    postHostXrMessage({
      type,
      isHeadsetCapable: detection.isHeadsetCapable,
      isStandaloneHeadset: detection.isStandaloneHeadset,
      chipClass: detection.hardware.chipClass,
      chipLabel: detection.hardware.label,
      activeMode,
      availableModes: detection.availableModes
        .filter((m) => m.available)
        .map((m) => m.id),
    });
  };
  announceHost('plajah.xr.detected');

  let rootEl: HTMLDivElement | null = null;
  let depthRowEl: HTMLDivElement | null = null;
  let depthInputEl: HTMLInputElement | null = null;
  let depthLabelEl: HTMLSpanElement | null = null;
  const modeButtons = new Map<XrViewMode, HTMLButtonElement>();

  const syncButtons = () => {
    for (const [modeId, btn] of modeButtons) {
      const selected = modeId === activeMode;
      btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
      btn.style.background = selected
        ? 'linear-gradient(135deg, #6b0099, #d40055)'
        : 'rgba(255, 255, 255, 0.08)';
      btn.style.borderColor = selected
        ? '#00daf3'
        : 'rgba(208, 188, 255, 0.22)';
    }
    if (depthRowEl) {
      const showDepth =
        activeMode === 'stereo-2d' || activeMode === 'cinema-180';
      depthRowEl.style.display = showDepth ? 'flex' : 'none';
    }
    if (depthInputEl) {
      depthInputEl.value = String(Math.round(depthStrength * 100));
    }
    if (depthLabelEl) {
      depthLabelEl.textContent = `${Math.round(depthStrength * 100)}%`;
    }
    if (rootEl) {
      rootEl.style.display = presenting ? 'none' : 'flex';
    }
  };

  const selectMode = async (mode: XrViewMode) => {
    activeMode = mode;
    saveViewMode(mode, options.storageKey ?? DEFAULT_MODE_STORAGE_KEY);
    syncButtons();
    announceHost('plajah.xr.modeChanged');
    await options.onSelectMode(mode);
  };

  if (shouldRenderUi && typeof document !== 'undefined') {
    const mount = options.mount ?? document.body;
    rootEl = document.createElement('div');
    rootEl.dataset.plajahXrLauncher = 'true';
    rootEl.style.cssText = [
      'position:fixed',
      'bottom:18px',
      'left:50%',
      'transform:translateX(-50%)',
      'z-index:10020',
      'display:flex',
      'flex-direction:column',
      'gap:8px',
      'padding:10px 14px',
      'border-radius:16px',
      'background:rgba(13,10,20,0.92)',
      'border:1px solid rgba(208,188,255,0.28)',
      'box-shadow:0 10px 32px rgba(0,0,0,0.55)',
      'backdrop-filter:blur(10px)',
      'color:#f5f2fa',
      'font-family:system-ui,-apple-system,Segoe UI,sans-serif',
      'max-width:calc(100vw - 24px)',
      'pointer-events:auto',
    ].join(';');

    const topRow = document.createElement('div');
    topRow.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:11px;color:#b8aecb;';
    const badge = document.createElement('span');
    badge.style.cssText = 'font-weight:700;color:#00daf3;letter-spacing:0.04em;text-transform:uppercase;';
    badge.textContent = detection.isHeadsetCapable
      ? 'Headset Detected · Choose View'
      : 'XR Preview Modes';
    const chipTag = document.createElement('span');
    chipTag.style.cssText = 'font-family:ui-monospace,Consolas,monospace;color:#d0bcff;';
    chipTag.textContent = detection.hardware.chipClass;
    topRow.append(badge, chipTag);
    rootEl.appendChild(topRow);

    const btnRow = document.createElement('div');
    btnRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';

    for (const desc of detection.availableModes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.xrMode = desc.id;
      btn.disabled = !desc.available;
      btn.title = desc.description;
      btn.textContent = desc.shortLabel;
      btn.style.cssText = [
        'appearance:none',
        'border:1px solid rgba(208,188,255,0.22)',
        'border-radius:999px',
        'padding:8px 14px',
        'font-size:13px',
        'font-weight:700',
        'color:#ffffff',
        'background:rgba(255,255,255,0.08)',
        desc.available ? 'cursor:pointer' : 'cursor:not-allowed;opacity:0.4',
      ].join(';');
      btn.addEventListener('click', () => {
        if (!btn.disabled) void selectMode(desc.id);
      });
      modeButtons.set(desc.id, btn);
      btnRow.appendChild(btn);
    }
    rootEl.appendChild(btnRow);

    depthRowEl = document.createElement('div');
    depthRowEl.style.cssText =
      'display:none;align-items:center;gap:10px;font-size:12px;color:#d0bcff;';
    const depthText = document.createElement('span');
    depthText.textContent = '3D Depth';
    depthInputEl = document.createElement('input');
    depthInputEl.type = 'range';
    depthInputEl.min = '0';
    depthInputEl.max = '100';
    depthInputEl.step = '5';
    depthInputEl.value = String(Math.round(depthStrength * 100));
    depthInputEl.style.cssText = 'flex:1;accent-color:#00daf3;cursor:pointer;';
    depthLabelEl = document.createElement('span');
    depthLabelEl.style.cssText =
      'font-family:ui-monospace,Consolas,monospace;min-width:36px;text-align:right;';
    depthInputEl.addEventListener('input', () => {
      depthStrength = Number(depthInputEl!.value) / 100;
      if (depthLabelEl) depthLabelEl.textContent = `${Math.round(depthStrength * 100)}%`;
      options.onDepthChange?.(depthStrength);
    });
    depthRowEl.append(depthText, depthInputEl, depthLabelEl);
    rootEl.appendChild(depthRowEl);

    mount.appendChild(rootEl);
    syncButtons();
  }

  const onHostMessage = (ev: MessageEvent) => {
    if (ev.origin !== window.location.origin) return;
    const data = ev.data as { type?: string; mode?: XrViewMode; depthStrength?: number } | null;
    if (!data) return;
    if (data.type === 'plajah.xr.setMode' && data.mode) {
      void selectMode(data.mode);
    } else if (
      data.type === 'plajah.xr.setDepth' &&
      typeof data.depthStrength === 'number'
    ) {
      depthStrength = Math.min(1, Math.max(0, data.depthStrength));
      syncButtons();
      options.onDepthChange?.(depthStrength);
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('message', onHostMessage);
  }

  return {
    detection,
    get activeMode() {
      return activeMode;
    },
    get depthStrength() {
      return depthStrength;
    },
    get visible() {
      return Boolean(rootEl && !presenting);
    },
    setActiveMode(mode: XrViewMode) {
      activeMode = mode;
      syncButtons();
    },
    setPresenting(next: boolean) {
      presenting = next;
      syncButtons();
    },
    setDepthStrength(strength: number) {
      depthStrength = Math.min(1, Math.max(0, strength));
      syncButtons();
    },
    dispose() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('message', onHostMessage);
      }
      rootEl?.remove();
      rootEl = null;
    },
  };
}
