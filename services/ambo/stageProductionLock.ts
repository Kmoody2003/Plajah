// services/ambo/stageProductionLock.ts
// Stage Production Lock — prevents accidental click-away to other parts of Plajah
// (sidebar, mobile nav, global shortcuts, notifications, browser Back, or tab close)
// while Stage is in production so operators never drop live output.
//
// Rules:
//   1. Automatically engages the moment ANY Stage output becomes active
//      (Program/Aux/Stage/Key output window, NDI/OMT/SRT network output,
//      Stage MultiCorder recording, or Clean Feed display).
//   2. Operator may also manually engage Production Lock pre-show before outputs start.
//   3. Unlocking requires a deliberate gesture in Stage (Hold-to-Unlock or explicit confirmation).
//   4. If the operator intentionally unlocks while output is still live, auto-lock does NOT
//      immediately fight them; it cleanly re-arms once outputs stop and become active again
//      (or when the operator clicks Re-Lock).
//   5. Synchronizes lock state with the WinUI 3 native desktop host (`STAGE_PRODUCTION_LOCK`)
//      so high-resolution timers and production CPU priority stay pinned while live.

export interface ActiveStageOutputs {
  /** Number of open physical / popup / native output windows (Program, Stage, Key, Aux, etc.). */
  openWindowCount: number;
  /** Number of running NDI / OMT / SRT network outputs (starting, waiting, live, retrying). */
  networkOutputCount: number;
  /** True while Stage Record Mode / MultiCorder is actively recording. */
  multiCorderActive: boolean;
  /** True while an in-app fullscreen Clean Feed / Stage Display overlay is active. */
  cleanFeedActive: boolean;
  /** True while a remote output peer is connected over BroadcastChannel/WebRTC. */
  remotePeerActive?: boolean;
}

export type ProductionLockReason = 'none' | 'auto-output' | 'manual';

export interface StageProductionLockState {
  /** True while Stage navigation lock is enforced across the entire Plajah shell. */
  locked: boolean;
  /** Why the lock is currently engaged. */
  reason: ProductionLockReason;
  /** True when at least one Stage output destination is currently active. */
  outputActive: boolean;
  /** Snapshot of the currently active Stage outputs. */
  outputs: ActiveStageOutputs;
  /** Human-readable badges describing active outputs (e.g. "1 Output Window", "NDI/SRT Live"). */
  activeBadges: string[];
  /** True if the operator deliberately unlocked while outputs remained active. */
  unlockedWhileOutputActive: boolean;
  /** True while Stage (AMBO / AMBO_PRO) is mounted. */
  stageMounted: boolean;
  /** Monotonic counter incremented whenever a click-away / navigation attempt is blocked. */
  blockedCount: number;
  /** Friendly label for the most recent blocked navigation destination. */
  lastBlockedTarget: string | null;
  /** Timestamp (ms) of the most recent blocked navigation attempt (drives UI alert pulse). */
  lastBlockedAt: number;
}

const EMPTY_OUTPUTS: ActiveStageOutputs = {
  openWindowCount: 0,
  networkOutputCount: 0,
  multiCorderActive: false,
  cleanFeedActive: false,
  remotePeerActive: false,
};

/** Pure check: is any Stage live output destination currently active? */
export function hasActiveStageOutput(o: ActiveStageOutputs): boolean {
  return (
    o.openWindowCount > 0 ||
    o.networkOutputCount > 0 ||
    o.multiCorderActive ||
    o.cleanFeedActive ||
    !!o.remotePeerActive
  );
}

/** Pure helper: concise labels for every active Stage output being protected. */
export function activeOutputSummary(o: ActiveStageOutputs): string[] {
  const out: string[] = [];
  if (o.openWindowCount > 0) {
    out.push(o.openWindowCount === 1 ? 'Output Window Live' : `${o.openWindowCount} Output Windows`);
  }
  if (o.networkOutputCount > 0) {
    out.push(o.networkOutputCount === 1 ? 'Network Output Live' : `${o.networkOutputCount} Network Outputs`);
  }
  if (o.multiCorderActive) {
    out.push('MultiCorder REC');
  }
  if (o.cleanFeedActive) {
    out.push('Clean Feed Active');
  }
  if (o.remotePeerActive && o.openWindowCount === 0) {
    out.push('Paired Output Live');
  }
  return out;
}

/** Pure transition check: should navigation from `currentView` to `nextView` be blocked? */
export function shouldBlockStageExit(
  currentView: string,
  nextView: string,
  locked: boolean,
): boolean {
  if (!locked) return false;
  const inStage = currentView === 'AMBO' || currentView === 'AMBO_PRO';
  if (!inStage) return false;
  return nextView !== 'AMBO' && nextView !== 'AMBO_PRO';
}

function sameOutputs(a: ActiveStageOutputs, b: ActiveStageOutputs): boolean {
  return (
    a.openWindowCount === b.openWindowCount &&
    a.networkOutputCount === b.networkOutputCount &&
    a.multiCorderActive === b.multiCorderActive &&
    a.cleanFeedActive === b.cleanFeedActive &&
    !!a.remotePeerActive === !!b.remotePeerActive
  );
}

function postNativeLockState(locked: boolean, outputActive: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const wv = (window as any).chrome?.webview;
    if (wv?.postMessage) {
      wv.postMessage(JSON.stringify({
        type: 'STAGE_PRODUCTION_LOCK',
        locked,
        outputActive,
      }));
    }
  } catch { /* web browser / test env */ }
}

class StageProductionLockController {
  private state: StageProductionLockState = {
    locked: false,
    reason: 'none',
    outputActive: false,
    outputs: { ...EMPTY_OUTPUTS },
    activeBadges: [],
    unlockedWhileOutputActive: false,
    stageMounted: false,
    blockedCount: 0,
    lastBlockedTarget: null,
    lastBlockedAt: 0,
  };

  private listeners = new Set<() => void>();

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  getSnapshot = (): StageProductionLockState => this.state;

  private commit(next: StageProductionLockState): void {
    const prevLocked = this.state.locked;
    const prevActive = this.state.outputActive;
    this.state = next;
    if (prevLocked !== next.locked || prevActive !== next.outputActive) {
      postNativeLockState(next.locked, next.outputActive);
    }
    for (const fn of this.listeners) {
      try { fn(); } catch { /* ignore subscriber error */ }
    }
  }

  /** Called when Stage (`AmboProPresenter`) mounts. */
  markStageMounted(mounted: boolean): void {
    if (this.state.stageMounted === mounted) return;
    if (!mounted) {
      this.commit({
        ...this.state,
        stageMounted: false,
        locked: false,
        reason: 'none',
        outputActive: false,
        outputs: { ...EMPTY_OUTPUTS },
        activeBadges: [],
        unlockedWhileOutputActive: false,
      });
      return;
    }
    this.commit({ ...this.state, stageMounted: true });
  }

  /**
   * Sync the currently active Stage output signals.
   * Automatically engages Production Lock when output transitions from inactive -> active
   * (or whenever output is active and the operator has not explicitly overridden the lock).
   */
  updateActiveOutputs(nextOutputs: ActiveStageOutputs): void {
    const prev = this.state;
    const nowActive = hasActiveStageOutput(nextOutputs);
    const badges = activeOutputSummary(nextOutputs);

    if (sameOutputs(prev.outputs, nextOutputs) && prev.outputActive === nowActive) {
      return;
    }

    let locked = prev.locked;
    let reason = prev.reason;
    let unlockedWhileOutputActive = prev.unlockedWhileOutputActive;

    if (nowActive) {
      // Transitioned inactive -> active, OR active without an intentional unlock override: AUTO-LOCK!
      if (!prev.outputActive) {
        locked = true;
        reason = prev.reason === 'manual' ? 'manual' : 'auto-output';
        unlockedWhileOutputActive = false;
      } else if (!locked && !unlockedWhileOutputActive) {
        locked = true;
        reason = 'auto-output';
      }
    } else {
      // All outputs are now off: clear intentional-unlock override; auto-lock releases cleanly
      // while a manual pre-show lock stays engaged until the operator unlocks it.
      unlockedWhileOutputActive = false;
      if (locked && reason === 'auto-output') {
        locked = false;
        reason = 'none';
      }
    }

    this.commit({
      ...prev,
      outputs: { ...nextOutputs },
      outputActive: nowActive,
      activeBadges: badges,
      locked,
      reason,
      unlockedWhileOutputActive,
    });
  }

  /** Manually engage Production Lock (e.g., pre-show before projector opens, or Re-Lock while live). */
  lockManual(): void {
    const prev = this.state;
    if (prev.locked && prev.reason === 'manual' && !prev.unlockedWhileOutputActive) return;
    this.commit({
      ...prev,
      locked: true,
      reason: 'manual',
      unlockedWhileOutputActive: false,
    });
  }

  /** Deliberately unlock Stage (triggered via Hold-to-Unlock or explicit Unlock confirmation). */
  unlock(): void {
    const prev = this.state;
    if (!prev.locked) return;
    this.commit({
      ...prev,
      locked: false,
      reason: 'none',
      unlockedWhileOutputActive: prev.outputActive,
    });
  }

  /** Record a blocked click-away / navigation attempt so Stage can flash an immediate warning. */
  notifyBlockedNavigation(target?: string): void {
    const prev = this.state;
    this.commit({
      ...prev,
      blockedCount: prev.blockedCount + 1,
      lastBlockedTarget: target || 'another screen',
      lastBlockedAt: Date.now(),
    });
  }

  /** Test / cleanup reset helper. */
  reset(): void {
    this.commit({
      locked: false,
      reason: 'none',
      outputActive: false,
      outputs: { ...EMPTY_OUTPUTS },
      activeBadges: [],
      unlockedWhileOutputActive: false,
      stageMounted: false,
      blockedCount: 0,
      lastBlockedTarget: null,
      lastBlockedAt: 0,
    });
  }
}

export const stageProductionLock = new StageProductionLockController();

/** Fast synchronous predicate used by App.tsx navigation choke points. */
export function isStageProductionLocked(): boolean {
  const s = stageProductionLock.getSnapshot();
  return s.locked && s.stageMounted;
}
