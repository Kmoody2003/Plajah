/**
 * tuttoMobileLayout — Pure responsive posture classification, foldable two-pane
 * geometry, bottom-sheet detent math, and visualViewport keyboard-inset hooks
 * for Plajah Tutto (formerly Tela) on mobile phones, landscape handsets, and
 * open foldables.
 *
 * Breakpoints (aligned with TelaView's desktop >= 1024px boundary):
 *   - desktop         : width >= 1024
 *   - foldable        : 720 <= width < 1024 && height >= 560  (two-pane, no sheets)
 *   - phone-landscape : width < 1024 && width > height && (width < 720 || height < 560)
 *   - phone-portrait  : everything else (< 720 portrait / compact square)
 */
import { useEffect, useRef, useState } from 'react';

export type TuttoViewportMode =
  | 'phone-portrait'
  | 'phone-landscape'
  | 'foldable'
  | 'desktop';

export type TuttoSheetId = 'layers' | 'style' | 'export' | null;
export type TuttoSheetDetent = 'half' | 'full';
export type TuttoExportFormat = 'PNG' | 'JPG' | 'WEBP' | 'PDF' | 'SVG';
export type TuttoExportScale = 1 | 2 | 3;

export interface TuttoPaneLayout {
  mode: TuttoViewportMode;
  width: number;
  height: number;
  /** True for all < 1024px mobile/foldable shells; false leaves desktop TelaView untouched. */
  isMobileShell: boolean;
  /** True on open foldables (~720–1023px wide, >= 560px tall): canvas left, fixed inspector right. */
  isTwoPane: boolean;
  /** Slim editor top bar height in px. */
  topBarHeight: number;
  /** Dock orientation: bottom floating bar (portrait & foldable), left vertical rail (landscape). */
  dockMode: 'bottom' | 'left-rail' | 'desktop';
  /** Width reserved for the left tool rail in phone-landscape (0 otherwise). */
  leftDockWidth: number;
  /** How Layers / Style / Export present for this posture. */
  sheetPresentation: 'bottom-sheet' | 'right-sheet' | 'right-pane' | 'desktop';
  /** Width of the live canvas pane in px. */
  canvasWidth: number;
  /** Width of the inspector pane (foldable fixed right pane) or side sheet (landscape) in px. */
  inspectorWidth: number;
  /** Optional center hinge/seam gap in px for foldable two-pane splits. */
  hingeGap: number;
}

export interface TuttoKeyboardState {
  keyboardOpen: boolean;
  /** Clamped soft-keyboard inset in CSS px (0 when closed). */
  keyboardHeight: number;
  /** Effective visual viewport height in CSS px. */
  visualViewportHeight: number;
  /** Visual viewport vertical scroll offset in CSS px. */
  offsetTop: number;
  /** Bottom anchor offset (px from layout viewport bottom) for floating accessory bars. */
  accessoryBottom: number;
}

export const TUTTO_DESKTOP_MIN_WIDTH = 1024;
export const TUTTO_FOLDABLE_MIN_WIDTH = 720;
export const TUTTO_FOLDABLE_MIN_HEIGHT = 560;
export const TUTTO_MOBILE_TOPBAR_H = 48;
export const TUTTO_LANDSCAPE_DOCK_W = 56;
export const TUTTO_KEYBOARD_MIN_THRESHOLD_PX = 90;
export const TUTTO_KEYBOARD_MAX_RATIO = 0.72;

const safeDim = (value: number): number =>
  Number.isFinite(value) && value > 0 ? value : 0;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * Classifies a viewport into Tutto's four layout postures.
 * Keeps desktop (`>= 1024px`) strictly separated from the mobile/foldable shell.
 */
export function classifyTuttoViewport(
  width: number,
  height: number,
): TuttoViewportMode {
  const w = safeDim(width);
  const h = safeDim(height);

  if (w >= TUTTO_DESKTOP_MIN_WIDTH) return 'desktop';
  if (w >= TUTTO_FOLDABLE_MIN_WIDTH && h >= TUTTO_FOLDABLE_MIN_HEIGHT) {
    return 'foldable';
  }
  if (w > h && w > 0 && h > 0) {
    return 'phone-landscape';
  }
  return 'phone-portrait';
}

/**
 * Computes two-pane split dimensions, dock placement, and sheet presentation
 * for any viewport size.
 */
export function computeTuttoPaneLayout(
  width: number,
  height: number,
  hingeGap = 0,
): TuttoPaneLayout {
  const w = Math.round(safeDim(width));
  const h = Math.round(safeDim(height));
  const mode = classifyTuttoViewport(w, h);
  const gap = mode === 'foldable' ? Math.max(0, Math.min(48, Math.round(safeDim(hingeGap)))) : 0;

  if (mode === 'desktop') {
    return {
      mode,
      width: w,
      height: h,
      isMobileShell: false,
      isTwoPane: false,
      topBarHeight: TUTTO_MOBILE_TOPBAR_H,
      dockMode: 'desktop',
      leftDockWidth: 0,
      sheetPresentation: 'desktop',
      canvasWidth: w,
      inspectorWidth: 268,
      hingeGap: 0,
    };
  }

  if (mode === 'foldable') {
    // Reserve ~36% for the fixed right inspector pane, clamped cleanly to [276, 360]px
    // while guaranteeing the canvas pane keeps at least 360px.
    const maxInspector = Math.max(240, w - gap - 360);
    const inspectorWidth = clamp(Math.round(w * 0.36), Math.min(276, maxInspector), Math.min(360, maxInspector));
    const canvasWidth = Math.max(0, w - inspectorWidth - gap);
    return {
      mode,
      width: w,
      height: h,
      isMobileShell: true,
      isTwoPane: true,
      topBarHeight: TUTTO_MOBILE_TOPBAR_H,
      dockMode: 'bottom',
      leftDockWidth: 0,
      sheetPresentation: 'right-pane',
      canvasWidth,
      inspectorWidth,
      hingeGap: gap,
    };
  }

  if (mode === 'phone-landscape') {
    const leftDockWidth = TUTTO_LANDSCAPE_DOCK_W;
    const inspectorWidth = clamp(Math.round(w * 0.38), 260, Math.min(340, Math.max(260, w - leftDockWidth - 120)));
    const canvasWidth = Math.max(0, w - leftDockWidth);
    return {
      mode,
      width: w,
      height: h,
      isMobileShell: true,
      isTwoPane: false,
      topBarHeight: TUTTO_MOBILE_TOPBAR_H,
      dockMode: 'left-rail',
      leftDockWidth,
      sheetPresentation: 'right-sheet',
      canvasWidth,
      inspectorWidth,
      hingeGap: 0,
    };
  }

  // phone-portrait
  return {
    mode,
    width: w,
    height: h,
    isMobileShell: true,
    isTwoPane: false,
    topBarHeight: TUTTO_MOBILE_TOPBAR_H,
    dockMode: 'bottom',
    leftDockWidth: 0,
    sheetPresentation: 'bottom-sheet',
    canvasWidth: w,
    inspectorWidth: 0,
    hingeGap: 0,
  };
}

/**
 * Computes slide-up bottom sheet height for 'half' (~54%) and 'full' (~88%) detents,
 * accounting for an open soft keyboard so the sheet header never disappears off-screen.
 */
export function computeSheetHeightPx(
  viewportHeight: number,
  detent: TuttoSheetDetent,
  keyboardHeight = 0,
): number {
  const vh = safeDim(viewportHeight);
  if (vh <= 0) return 320;
  const kb = Math.max(0, Math.min(vh * TUTTO_KEYBOARD_MAX_RATIO, safeDim(keyboardHeight)));
  const usable = Math.max(220, vh - kb - TUTTO_MOBILE_TOPBAR_H);
  const ratio = detent === 'full' ? 0.92 : 0.56;
  const minH = Math.min(260, usable);
  return Math.round(clamp(usable * ratio, minH, usable));
}

/**
 * Pure keyboard inset calculation & clamping from `window.innerHeight` and
 * `window.visualViewport` metrics.
 *
 * - Ignores sub-90px deltas caused by mobile browser URL bar show/hide.
 * - Clamps runaway negative values to 0 and oversized deltas to 72% of layout height
 *   so floating text-formatting bars always remain visible and reachable.
 */
export function clampKeyboardInset(
  layoutHeight: number,
  visualHeight: number,
  offsetTop = 0,
): TuttoKeyboardState {
  const lh = safeDim(layoutHeight);
  const vh = safeDim(visualHeight);
  const top = Number.isFinite(offsetTop) ? Math.max(0, offsetTop) : 0;

  if (lh <= 0 || vh <= 0) {
    return {
      keyboardOpen: false,
      keyboardHeight: 0,
      visualViewportHeight: vh || lh,
      offsetTop: 0,
      accessoryBottom: 0,
    };
  }

  const rawInset = Math.round(lh - vh - top);
  if (rawInset < TUTTO_KEYBOARD_MIN_THRESHOLD_PX) {
    return {
      keyboardOpen: false,
      keyboardHeight: 0,
      visualViewportHeight: Math.round(vh),
      offsetTop: Math.round(top),
      accessoryBottom: 0,
    };
  }

  const maxInset = Math.round(lh * TUTTO_KEYBOARD_MAX_RATIO);
  const keyboardHeight = clamp(rawInset, 0, maxInset);

  return {
    keyboardOpen: keyboardHeight >= TUTTO_KEYBOARD_MIN_THRESHOLD_PX,
    keyboardHeight,
    visualViewportHeight: Math.round(vh),
    offsetTop: Math.round(top),
    accessoryBottom: keyboardHeight,
  };
}

/**
 * Computes a comfortable fit-to-canvas zoom level for mobile/foldable stages.
 */
export function computeFitZoom(
  canvasWidth: number,
  canvasHeight: number,
  frameWidth: number,
  frameHeight: number,
  padding: { x?: number; y?: number } = {},
): number {
  const cw = safeDim(canvasWidth) - safeDim(padding.x ?? 32);
  const ch = safeDim(canvasHeight) - safeDim(padding.y ?? 32);
  const fw = safeDim(frameWidth);
  const fh = safeDim(frameHeight);
  if (cw <= 0 || ch <= 0 || fw <= 0 || fh <= 0) return 0.5;
  const raw = Math.min(cw / fw, ch / fh);
  return Math.round(clamp(raw, 0.15, 2.5) * 100) / 100;
}

export function supportsTransparency(format: TuttoExportFormat): boolean {
  return format === 'PNG' || format === 'WEBP' || format === 'SVG';
}

export function buildExportFilename(
  title: string,
  format: TuttoExportFormat,
  scale: TuttoExportScale = 1,
): string {
  const base =
    (title || 'tutto-design')
      .trim()
      .replace(/[^a-z0-9._-]+/gi, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'tutto-design';
  const ext = format.toLowerCase();
  const scaleTag = (format === 'PNG' || format === 'JPG' || format === 'WEBP') && scale > 1 ? `@${scale}x` : '';
  return `${base}${scaleTag}.${ext}`;
}

// ── React Hooks (browser-guarded for Node test safety) ───────────────────────

function readWindowDims(): { width: number; height: number } {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  return {
    width: window.innerWidth || document.documentElement?.clientWidth || 1280,
    height: window.innerHeight || document.documentElement?.clientHeight || 800,
  };
}

/**
 * Subscribes to window resize and orientation changes to return live Tutto
 * responsive posture & two-pane metrics.
 */
export function useTuttoViewport(): TuttoPaneLayout {
  const [dims, setDims] = useState(readWindowDims);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next = readWindowDims();
        setDims(prev =>
          prev.width === next.width && prev.height === next.height ? prev : next,
        );
      });
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return computeTuttoPaneLayout(dims.width, dims.height);
}

/**
 * Detects soft-keyboard height via `window.visualViewport` so mobile text
 * formatting bars float directly above the phone keyboard.
 */
export function useVisualViewportKeyboard(): TuttoKeyboardState {
  const baselineHeightRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerHeight : 0,
  );
  const lastWidthRef = useRef<number>(
    typeof window !== 'undefined' ? window.innerWidth : 0,
  );

  const measure = (): TuttoKeyboardState => {
    if (typeof window === 'undefined') {
      return {
        keyboardOpen: false,
        keyboardHeight: 0,
        visualViewportHeight: 0,
        offsetTop: 0,
        accessoryBottom: 0,
      };
    }
    const curW = window.innerWidth;
    const curH = window.innerHeight;
    // Reset baseline when device rotates (width changes) or layout grows taller.
    if (Math.abs(curW - lastWidthRef.current) > 40 || curH > baselineHeightRef.current) {
      lastWidthRef.current = curW;
      baselineHeightRef.current = curH;
    }
    const vv = window.visualViewport;
    const layoutH = Math.max(curH, baselineHeightRef.current);
    const visualH = vv ? vv.height : curH;
    const offsetTop = vv ? vv.offsetTop : 0;
    return clampKeyboardInset(layoutH, visualH, offsetTop);
  };

  const [state, setState] = useState<TuttoKeyboardState>(measure);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      const next = measure();
      setState(prev =>
        prev.keyboardOpen === next.keyboardOpen &&
        prev.keyboardHeight === next.keyboardHeight &&
        prev.visualViewportHeight === next.visualViewportHeight &&
        prev.offsetTop === next.offsetTop
          ? prev
          : next,
      );
    };

    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    update();

    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return state;
}
