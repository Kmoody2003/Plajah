// components/scripture/StageProductionLockControl.tsx
// Top-bar Production Lock control + Blocked-Navigation Guard Banner for Stage.
//
// Features:
//   · Auto-locks the moment any Stage output becomes active (Projector/Output window,
//     NDI/OMT/SRT network output, MultiCorder recording, or Clean Feed).
//   · Prevents accidental single-click unlock via a 1.1-second Hold-to-Unlock gesture
//     (with live animated fill bar) + accessible 2-step Confirm Unlock popover.
//   · Shows an unmistakable warning toast whenever an accidental click-away is blocked.

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Lock, Unlock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { stageProductionLock } from '../../services/ambo/stageProductionLock';

const HOLD_UNLOCK_MS = 1100;

export const StageProductionLockControl: React.FC = () => {
  const snap = useSyncExternalStore(
    stageProductionLock.subscribe,
    stageProductionLock.getSnapshot,
  );

  const [holdPct, setHoldPct] = useState(0);
  const [holding, setHolding] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [alertPulse, setAlertPulse] = useState(false);

  const holdStartRef = useRef<number>(0);
  const holdRafRef = useRef<number>(0);
  const completedHoldRef = useRef<boolean>(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  // Pulse the lock button whenever a click-away attempt is blocked
  useEffect(() => {
    if (!snap.lastBlockedAt) return;
    setAlertPulse(true);
    const t = setTimeout(() => setAlertPulse(false), 1600);
    return () => clearTimeout(t);
  }, [snap.blockedCount, snap.lastBlockedAt]);

  // Close confirm popover on outside click or when unlocked
  useEffect(() => {
    if (!snap.locked) setPopoverOpen(false);
  }, [snap.locked]);

  useEffect(() => {
    if (!popoverOpen) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPopoverOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [popoverOpen]);

  const stopHold = (triggerPopoverIfTap = false) => {
    if (holdRafRef.current) cancelAnimationFrame(holdRafRef.current);
    holdRafRef.current = 0;
    const wasHolding = holding;
    const didComplete = completedHoldRef.current;
    setHolding(false);
    setHoldPct(0);
    completedHoldRef.current = false;
    if (triggerPopoverIfTap && wasHolding && !didComplete && snap.locked) {
      setPopoverOpen((v) => !v);
    }
  };

  const startHold = () => {
    if (!snap.locked) return;
    completedHoldRef.current = false;
    setHolding(true);
    holdStartRef.current = performance.now();
    const step = (now: number) => {
      const pct = Math.min(100, ((now - holdStartRef.current) / HOLD_UNLOCK_MS) * 100);
      setHoldPct(pct);
      if (pct >= 100) {
        completedHoldRef.current = true;
        setHolding(false);
        setHoldPct(0);
        setPopoverOpen(false);
        stageProductionLock.unlock();
        return;
      }
      holdRafRef.current = requestAnimationFrame(step);
    };
    holdRafRef.current = requestAnimationFrame(step);
  };

  useEffect(() => () => {
    if (holdRafRef.current) cancelAnimationFrame(holdRafRef.current);
  }, []);

  if (!snap.locked) {
    return (
      <button
        type="button"
        onClick={() => stageProductionLock.lockManual()}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all border ${
          snap.outputActive
            ? 'bg-amber-500/20 text-amber-300 border-amber-400/50 hover:bg-amber-500/30 animate-pulse'
            : 'text-white/75 hover:text-white hover:bg-white/10 border-white/10 bg-white/5'
        }`}
        title={
          snap.outputActive
            ? 'Live output is active — click to re-engage Production Lock and prevent accidental click-away'
            : 'Engage Production Lock to prevent accidental click-away from Stage (auto-engages when output goes active)'
        }
      >
        <Unlock size={12} className={snap.outputActive ? 'text-amber-300' : 'text-white/60'} />
        <span>{snap.outputActive ? 'Output Live · Re-Lock' : 'Lock'}</span>
      </button>
    );
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          startHold();
        }}
        onPointerUp={() => stopHold(true)}
        onPointerLeave={() => stopHold(false)}
        onPointerCancel={() => stopHold(false)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
            e.preventDefault();
            setPopoverOpen((v) => !v);
          }
        }}
        className={`relative overflow-hidden flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-black tracking-wide transition-all border select-none ${
          alertPulse
            ? 'bg-red-600 text-white border-red-300 ring-2 ring-red-400/80 shadow-[0_0_24px_rgba(239,68,68,0.75)] scale-[1.03]'
            : 'bg-amber-500/20 text-amber-200 border-amber-400/60 hover:bg-amber-500/30 shadow-[0_0_16px_rgba(245,158,11,0.28)]'
        }`}
        title="Production Lock active — navigation away from Stage is blocked to protect live output. Hold for 1.1s or click for unlock menu."
        aria-label="Stage Production Locked — Hold to unlock"
      >
        {/* Hold-to-Unlock progress fill */}
        {holding && holdPct > 0 && (
          <span
            className="absolute inset-y-0 left-0 bg-emerald-400/40 pointer-events-none transition-none"
            style={{ width: `${holdPct}%` }}
          />
        )}
        <Lock size={12} className={`relative z-10 ${alertPulse ? 'text-white' : 'text-amber-300'}`} />
        <span className="relative z-10">
          {holding
            ? 'Hold to Unlock…'
            : snap.reason === 'auto-output'
              ? 'LOCKED · ON AIR'
              : 'LOCKED'}
        </span>
        {!holding && (
          <span className="relative z-10 hidden xl:inline text-[9.5px] font-semibold opacity-75 ml-0.5">
            (Hold)
          </span>
        )}
      </button>

      {/* Accessible 2-step Unlock Confirmation Popover */}
      {popoverOpen && (
        <div className="absolute left-0 top-full mt-2 w-80 rounded-xl border border-amber-400/40 bg-[#140e1f]/98 backdrop-blur-xl shadow-2xl p-3.5 text-white z-[350] space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
                <ShieldCheck size={15} />
              </div>
              <div>
                <div className="text-xs font-black uppercase tracking-wider text-amber-200">
                  Production Lock Active
                </div>
                <div className="text-[10px] text-white/55">
                  {snap.reason === 'auto-output' ? 'Auto-engaged while output is live' : 'Manually engaged'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              className="p-1 rounded-md text-white/40 hover:text-white hover:bg-white/10"
            >
              <X size={13} />
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-white/75">
            Clicking away to other parts of Plajah, browser Back, and tab reload are blocked so you never accidentally drop live output.
          </p>

          {snap.activeBadges.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {snap.activeBadges.map((b) => (
                <span
                  key={b}
                  className="px-2 py-0.5 rounded-full bg-red-500/20 border border-red-400/40 text-red-200 text-[9.5px] font-bold"
                >
                  ● {b}
                </span>
              ))}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1 border-t border-white/10">
            <button
              type="button"
              onClick={() => setPopoverOpen(false)}
              className="flex-1 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-white"
            >
              Stay Locked
            </button>
            <button
              type="button"
              onClick={() => {
                setPopoverOpen(false);
                stageProductionLock.unlock();
              }}
              className="flex-1 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-black uppercase tracking-wide"
            >
              Unlock Stage
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Floating non-blocking guard banner shown briefly whenever an accidental click-away
 * or navigation attempt is blocked while Stage Production Lock is active.
 */
export const StageProductionLockBanner: React.FC = () => {
  const snap = useSyncExternalStore(
    stageProductionLock.subscribe,
    stageProductionLock.getSnapshot,
  );
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!snap.lastBlockedAt || !snap.locked) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 3400);
    return () => clearTimeout(t);
  }, [snap.blockedCount, snap.lastBlockedAt, snap.locked]);

  if (!visible || !snap.locked) return null;

  return (
    <div
      role="alert"
      className="fixed top-14 left-1/2 -translate-x-1/2 z-[450] flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-[#1a1008]/95 border border-amber-400/70 text-amber-100 shadow-[0_14px_44px_rgba(0,0,0,0.75)] backdrop-blur-xl"
    >
      <ShieldAlert size={16} className="text-amber-400 shrink-0" />
      <span className="text-xs font-bold whitespace-nowrap">
        Production Lock blocked leaving Stage — hold <span className="text-amber-300 underline">LOCKED</span> in the top bar to unlock safely.
      </span>
    </div>
  );
};
