/**
 * Fabula Mobile & Foldable responsive layout classifier and SMPTE timecode helpers.
 * Pure, dependency-free module safe for both browser and Node unit tests.
 */

export type FabulaViewportMode =
  | 'phone-portrait'
  | 'phone-landscape'
  | 'foldable'
  | 'desktop';

export type FoldablePosture = 'book' | 'tabletop';

export interface FabulaViewportInfo {
  mode: FabulaViewportMode;
  width: number;
  height: number;
  isTouchLayout: boolean;
  isCompact: boolean;
}

/**
 * Classifies a viewport `(width, height)` into Fabula's four responsive shapes:
 * - `phone-portrait`: narrow portrait screens (`width < 760` and `height >= width`)
 * - `phone-landscape`: wide low-height phone screens (`width > height` and (`width < 760` or (`width <= 1024` and `height <= 540`)))
 * - `foldable`: unfolded foldable / mid-width two-pane screens (`760 <= width <= 1024` and `height > 540`)
 * - `desktop`: full desktop NLE workspace (`width > 1024`)
 */
export function classifyFabulaViewport(width: number, height: number): FabulaViewportMode {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'desktop';
  }
  if (width > 1024) {
    return 'desktop';
  }
  if (width < 760) {
    return height >= width ? 'phone-portrait' : 'phone-landscape';
  }
  // 760 <= width <= 1024
  if (height <= 540 && width > height) {
    return 'phone-landscape';
  }
  return 'foldable';
}

export function getFabulaViewportInfo(width: number, height: number): FabulaViewportInfo {
  const mode = classifyFabulaViewport(width, height);
  return {
    mode,
    width,
    height,
    isTouchLayout: mode !== 'desktop',
    isCompact: mode === 'phone-portrait' || mode === 'phone-landscape',
  };
}

/** Whether a frame rate supports SMPTE drop-frame numbering (29.97 / 59.94). */
export function isDropFrameCapable(fps: number): boolean {
  if (!Number.isFinite(fps) || fps <= 0) return false;
  return Math.abs(fps - 29.97) < 0.05 || Math.abs(fps - 59.94) < 0.05;
}

/**
 * Formats seconds into SMPTE timecode `HH:MM:SS:FF` (NDF) or `HH:MM:SS;FF` (DF).
 * Matches Fabula's desktop `fmtTc` convention exactly.
 */
export function formatFabulaTimecode(
  seconds: number,
  fps = 24,
  dropFrame = false,
  compact = false,
): string {
  const safeSec = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 24;
  const drop = Boolean(dropFrame) && isDropFrameCapable(safeFps);
  const base = drop ? (safeFps > 40 ? 60 : 30) : Math.max(1, Math.round(safeFps));
  const exactRate = drop ? (base * 1000) / 1001 : safeFps;

  let fn = Math.max(0, Math.round(safeSec * exactRate));
  if (drop) {
    const dc = base === 60 ? 4 : 2;
    const fp10 = base * 600 - dc * 9;
    const fpm = base * 60 - dc;
    const d = Math.floor(fn / fp10);
    const m = fn % fp10;
    fn += dc * 9 * d + (m > dc ? dc * Math.floor((m - dc) / fpm) : 0);
  }

  const fr = fn % base;
  const sec = Math.floor(fn / base) % 60;
  const min = Math.floor(fn / (base * 60)) % 60;
  const hr = Math.floor(fn / (base * 3600));
  const sep = drop ? ';' : ':';
  const pad = (n: number) => String(n).padStart(2, '0');

  if (compact && hr === 0) {
    return `${pad(min)}:${pad(sec)}${sep}${pad(fr)}`;
  }
  return `${pad(hr)}:${pad(min)}:${pad(sec)}${sep}${pad(fr)}`;
}

/** Formats a timeline ruler tick `MM:SS`. */
export function formatRulerTick(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const min = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(min).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Evaluates FCC CEA-608 / broadcast caption health metrics for mobile QC pills.
 */
export interface MobileCaptionQcSummary {
  maxCps: number;
  maxLineChars: number;
  shortGapCount: number;
  cpsOk: boolean;
  lineLenOk: boolean;
}

export function evaluateMobileCaptionQc(
  cues: Array<{ startSec: number; endSec: number; text: string }>,
  fps = 29.97,
  minGapFrames = 2,
): MobileCaptionQcSummary {
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : 29.97;
  const sorted = [...cues].sort((a, b) => a.startSec - b.startSec);
  let maxCps = 0;
  let maxLineChars = 0;
  let shortGapCount = 0;

  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    const clean = (c.text || '').replace(/<[^>]+>/g, '');
    const lines = clean.split('\n');
    for (const line of lines) {
      if (line.trim().length > maxLineChars) {
        maxLineChars = line.trim().length;
      }
    }
    const chars = clean.replace(/\s+/g, ' ').trim().length;
    const dur = Math.max(0.05, c.endSec - c.startSec);
    const cps = chars / dur;
    if (cps > maxCps) maxCps = cps;

    if (i < sorted.length - 1) {
      const next = sorted[i + 1];
      const gapFrames = Math.round((next.startSec - c.endSec) * safeFps);
      if (gapFrames > 0 && gapFrames < minGapFrames) {
        shortGapCount += 1;
      }
    }
  }

  return {
    maxCps: Math.round(maxCps),
    maxLineChars,
    shortGapCount,
    cpsOk: maxCps <= 20,
    lineLenOk: maxLineChars <= 32,
  };
}
