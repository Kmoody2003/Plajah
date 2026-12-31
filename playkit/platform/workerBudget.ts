// playkit/platform/workerBudget.ts
//
// Hardware-aware Web Worker pool sizing & native desktop priority bridge shared across every Playkit game
// (PJBuildPool, LevelLoader, KTX2/asset workers, physics/AI offload). No three.js here.

export type WorkerPoolKind = 'build' | 'level' | 'ktx' | 'general';

export interface WindowsHardwareSnapshot {
  platform?: 'windows';
  nativeDesktop?: boolean;
  isArm64?: boolean;
  logicalCores?: number;
  totalMemMb?: number;
}

interface AndroidHardwareHint {
  cpuCores?: number;
  bigCoreCount?: number;
  primeCoreCount?: number;
  totalMemMb?: number;
  lowMemory?: boolean;
}

function readWindowProp<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  for (const w of [window, window.parent, window.top]) {
    try {
      const v = (w as unknown as Record<string, unknown>)?.[key];
      if (v && typeof v === 'object') return v as T;
    } catch { /* cross-origin parent */ }
  }
  return null;
}

export function readWindowsHardware(): WindowsHardwareSnapshot | null {
  return readWindowProp<WindowsHardwareSnapshot>('__plajahWindowsHardware');
}

function isMobileHost(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (readWindowProp<AndroidHardwareHint>('__plajahAndroidHardware')) return true;
  const ua = navigator.userAgent || '';
  return /Android|iPhone|iPad|iPod|Mobile|Silk|Quest|OculusBrowser|Android XR/i.test(ua);
}

function isLeanTvOrConsoleHost(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /AFT[A-Z0-9]+|FireTV|TCL|BeyondTV|PerceeTV|Android TV|GoogleTV|SmartTV|Smart-TV|Tizen|Web0S|webOS|BRAVIA|Xbox One|PlayStation 4|PLAYSTATION 4/i.test(ua);
}

function isQuestHost(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /OculusBrowser|Meta Quest|Quest\s*(2|3|3S|Pro)|Pacific|Android XR/i.test(ua);
}

function isCurrentGenConsoleHost(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Xbox Series [XS]|PlayStation 5|PLAYSTATION 5/i.test(ua);
}

/**
 * Recommended Web Worker count for a Playkit subsystem, balancing multi-core CPU throughput against
 * leaving prime/big cores free for the render thread, XR compositor, and browser GPU/compositor processes.
 */
export function workerBudget(kind: WorkerPoolKind): number {
  const winHw = readWindowsHardware();
  const andHw = readWindowProp<AndroidHardwareHint>('__plajahAndroidHardware');
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const cores = Math.max(1, winHw?.logicalCores ?? andHw?.cpuCores ?? nav?.hardwareConcurrency ?? 4);
  const memGb = winHw?.totalMemMb
    ? winHw.totalMemMb / 1024
    : andHw?.totalMemMb
      ? andHw.totalMemMb / 1024
      : (nav?.deviceMemory ?? (isLeanTvOrConsoleHost() ? 2 : isMobileHost() ? 6 : 16));
  const leanTv = isLeanTvOrConsoleHost();
  const quest = isQuestHost();
  const currentGenConsole = isCurrentGenConsoleHost();
  const lowMem = Boolean(andHw?.lowMemory) || memGb <= 4 || leanTv;
  const mobile = isMobileHost();

  // Ultra-low TV sticks / TCL Android TVs / Xbox One / PS4: strict 1-worker ceiling prevents OOM & thread starvation
  if (leanTv || memGb <= 2.5) return 1;

  // Meta Quest standalone headsets: reserve big cores strictly for XR compositor & 72/90 Hz render thread
  if (quest) {
    if (kind === 'build') return Math.max(1, Math.min(2, Math.floor(cores / 3)));
    return 1;
  }

  // Current-gen consoles (Xbox Series X|S, PlayStation 5): Edge/WebKit browser runs in an app CPU slice
  if (currentGenConsole) {
    if (kind === 'build') return Math.max(2, Math.min(4, Math.floor(cores / 2)));
    return 2;
  }

  if (kind === 'build') {
    // PJWorld geometry merge + meshopt clustering workers
    if (lowMem || cores <= 3) return 1;
    if (mobile) {
      const perfCores = (andHw?.bigCoreCount ?? 0) + (andHw?.primeCoreCount ?? 0);
      const target = perfCores > 0 ? perfCores - 1 : Math.floor(cores / 2) - 1;
      return Math.max(2, Math.min(4, target));
    }
    // Native Windows desktop / high-core desktop browser: scale up to 8 workers (leaves cores for main + GPU/D3D12)
    const cap = winHw?.nativeDesktop ? 8 : 6;
    return Math.max(2, Math.min(cap, Math.floor((cores - 2) / 2)));
  }

  if (kind === 'level') {
    // Compiled WorldPack (.pjwb) decode + placement workers
    if (lowMem || cores <= 3) return 1;
    if (mobile) return Math.max(1, Math.min(2, Math.floor(cores / 4)));
    return Math.max(2, Math.min(4, Math.floor(cores / 4)));
  }

  if (kind === 'ktx') {
    if (lowMem || cores <= 3) return 1;
    if (mobile) return Math.max(1, Math.min(2, Math.floor(cores / 4)));
    return Math.max(2, Math.min(4, Math.floor(cores / 3)));
  }

  if (lowMem || cores <= 3) return 1;
  return mobile ? Math.min(3, Math.max(1, Math.floor(cores / 3))) : Math.min(4, Math.max(2, Math.floor(cores / 4)));
}

/**
 * Ask the native Windows WinUI/WebView2 host (if running inside the Plajah Windows app) to disable
 * Windows EcoQoS power throttling and boost process scheduling priority while a game is active.
 * Gracefully no-ops in browsers and on non-Windows platforms.
 */
export function requestWindowsGamePriority(active: boolean, gameId?: string): boolean {
  if (typeof window === 'undefined') return false;
  const payload = JSON.stringify({ type: 'SET_GAME_PRIORITY', active, gameId: gameId ?? 'playkit' });
  for (const w of [window, window.parent, window.top]) {
    try {
      const wv = (w as unknown as { chrome?: { webview?: { postMessage?: (msg: string) => void } } })?.chrome?.webview;
      if (typeof wv?.postMessage === 'function') {
        wv.postMessage(payload);
        return true;
      }
    } catch { /* cross-origin parent */ }
  }
  return false;
}
