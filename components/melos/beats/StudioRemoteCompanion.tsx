/**
 * StudioRemoteCompanion — MEKA Wireless MIDI Pads Controller, Pairing Flow,
 * and Second-Screen Companion (Mixer / Pads / Transport & Markers / Lyrics & Chords)
 * for Chora Studio.
 *
 * Implements Claude's approved Pair, Controller (dark & light), and Second-Screen
 * designs with Plajah's two-tier rule (theme-reactive chrome + matte #0A0A0D
 * instrument slabs protected by `data-keep-dark="true"`).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Square, Circle, X, Copy, Check, Wifi, SlidersHorizontal, Grid2x2,
  ListMusic, Music2, Repeat, Timer, Undo2, Sparkles, Radio, Smartphone, RefreshCw,
} from 'lucide-react';
import {
  WirelessStudioLink,
  computeTouchVelocity,
  computeTapTimingOffsetMs,
  formatPairingCode,
  generateQrMatrix,
  isValidPairingCode,
  normalizePairingCode,
  type MixerStateMessage,
  type StudioLinkStatus,
  type VelocityCurve,
  type VelocityMode,
} from '../../../services/melos/wirelessStudioLink';
import type { StudioRemoteHostApi } from './useStudioRemote';
import { DARK_CHROME, GROUP_COLORS, LIGHT_CHROME, readIsLightChrome, type StudioChromePalette } from './theme';

export type RemoteCompanionInitialTab = 'host' | 'join';
type ActiveSurface = 'pair' | 'controller' | 'companion';
type CompanionTab = 'mixer' | 'pads' | 'transport' | 'lyrics';

const DEFAULT_PAD_NAMES = [
  'Kick Low', 'Kick Tight', 'Rim', 'Clap Wide',
  'Snare Dry', 'Snare Velvet', 'Hat Closed', 'Hat Open',
  'Tom Hi', 'Tom Lo', 'Shaker', 'Ride',
  'Perc Wood', 'Vox Chop', 'Sub 808', 'Crash',
];

const REPEAT_OPTIONS: Array<{ label: string; beats: number }> = [
  { label: 'Repeat Off', beats: 0 },
  { label: 'Repeat 1/8', beats: 0.5 },
  { label: 'Repeat 1/16', beats: 0.25 },
  { label: 'Repeat 1/32', beats: 0.125 },
];

const CHORD_INTERVALS: number[][] = [
  [0, 4, 7], [2, 5, 9], [4, 7, 11], [5, 9, 12], [7, 11, 14], [9, 12, 16], [11, 14, 17],
];

function useChromePalette(): StudioChromePalette {
  const [light, setLight] = useState<boolean>(() => readIsLightChrome());
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const sync = () => setLight(readIsLightChrome());
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return light ? LIGHT_CHROME : DARK_CHROME;
}

function formatClock(beats: number): string {
  const b = Math.max(0, beats);
  const bar = Math.floor(b / 4) + 1;
  const beat = Math.floor(b % 4) + 1;
  const six = Math.floor((b % 1) * 4) + 1;
  return `${String(bar).padStart(3, '0')}.${beat}.${six}`;
}

function transportBadgeText(st: StudioLinkStatus | null): string {
  if (!st) return 'Offline';
  if (st.transport === 'webrtc') return 'Direct · WebRTC';
  if (st.transport === 'local') return 'Direct · Local';
  if (st.transport === 'relay') return 'Relay · Firestore';
  if (st.transport === 'connecting') return 'Connecting…';
  return 'Disconnected';
}

const QrSvg: React.FC<{ payload: string; size?: number }> = ({ payload, size = 148 }) => {
  const matrix = useMemo(() => generateQrMatrix(payload || 'https://plajah.com'), [payload]);
  const n = matrix.length;
  const pad = 2;
  const total = n + pad * 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      shapeRendering="crispEdges"
      className="rounded-[18px] bg-white shrink-0"
      aria-label="Pairing QR code"
    >
      <rect width={total} height={total} fill="#FFFFFF" />
      {matrix.map((row, r) =>
        row.map((dark, c) =>
          dark ? <rect key={`${r}-${c}`} x={c + pad} y={r + pad} width={1} height={1} fill="#0B0B10" /> : null,
        ),
      )}
    </svg>
  );
};

interface StudioRemoteCompanionProps {
  open: boolean;
  initialTab?: RemoteCompanionInitialTab;
  initialCode?: string | null;
  projectName: string;
  activeGroupIndex: number;
  hostApi: StudioRemoteHostApi;
  onClose: () => void;
}

export const StudioRemoteCompanion: React.FC<StudioRemoteCompanionProps> = ({
  open,
  initialTab = 'host',
  initialCode,
  projectName,
  activeGroupIndex,
  hostApi,
  onClose,
}) => {
  const pal = useChromePalette();
  const [surface, setSurface] = useState<ActiveSurface>('pair');
  const [pairTab, setPairTab] = useState<RemoteCompanionInitialTab>(initialTab);
  const [joinCode, setJoinCode] = useState<string>(() => normalizePairingCode(initialCode || ''));
  const [joinRole, setJoinRole] = useState<'controller' | 'companion'>('controller');
  const [copied, setCopied] = useState(false);

  // Client (Controller / 2nd-Screen) link & mirrored host state
  const clientLinkRef = useRef<WirelessStudioLink | null>(null);
  const [clientStatus, setClientStatus] = useState<StudioLinkStatus | null>(null);
  const [remoteState, setRemoteState] = useState<MixerStateMessage | null>(null);

  // Controller performance controls
  const [bank, setBank] = useState(0);
  const [velMode, setVelMode] = useState<VelocityMode>('pressure');
  const [velCurve, setVelCurve] = useState<VelocityCurve>('medium');
  const [repeatIdx, setRepeatIdx] = useState(0);
  const [keysMode, setKeysMode] = useState(false);
  const [exprMode, setExprMode] = useState<'strips' | 'xy'>('strips');
  const [companionTab, setCompanionTab] = useState<CompanionTab>('mixer');
  const [lastHitInfo, setLastHitInfo] = useState<{ pad: number; vel: number }>({ pad: 0, vel: 112 });
  const [activePads, setActivePads] = useState<Record<number, number>>({});
  const [xyPos, setXyPos] = useState<{ x: number; y: number }>({ x: 0.62, y: 0.36 });
  const [bendVal, setBendVal] = useState(0);
  const [modVal, setModVal] = useState(0.38);

  // Pair setup feel test & 8-tap timing check
  const [showSetupExtras, setShowSetupExtras] = useState(false);
  const [testVel, setTestVel] = useState(96);
  const [tapErrors, setTapErrors] = useState<number[]>([]);
  const lastTapAtRef = useRef<number | null>(null);
  const tapTempoRef = useRef<number[]>([]);
  const pointerToPadRef = useRef<Map<number, { pad: number; note: number }>>(new Map());

  // Sync incoming ?studioPair=CODE or initial tab when modal opens
  useEffect(() => {
    if (!open) return;
    if (initialCode) {
      setJoinCode(normalizePairingCode(initialCode));
      setPairTab('join');
    } else {
      setPairTab(initialTab);
    }
  }, [open, initialCode, initialTab]);

  // Auto-open a host room slot when viewing the Host tab
  useEffect(() => {
    if (open && surface === 'pair' && pairTab === 'host' && !hostApi.hosting) {
      void hostApi.startHost();
    }
  }, [open, surface, pairTab, hostApi]);

  // Clean up client link on unmount
  useEffect(() => () => {
    void clientLinkRef.current?.stop();
    clientLinkRef.current = null;
  }, []);

  const disconnectClient = useCallback(async () => {
    if (clientLinkRef.current) {
      await clientLinkRef.current.stop();
      clientLinkRef.current = null;
    }
    setClientStatus(null);
    setRemoteState(null);
    setSurface('pair');
  }, []);

  const connectClient = useCallback(async (role: 'controller' | 'companion') => {
    const clean = normalizePairingCode(joinCode);
    if (!isValidPairingCode(clean)) return;
    if (clientLinkRef.current) {
      await clientLinkRef.current.stop();
      clientLinkRef.current = null;
    }
    const link = new WirelessStudioLink({
      role,
      roomCode: clean,
      projectName,
      onStatus: (s) => setClientStatus(s),
      onMessage: (_peerId, msg) => {
        if (msg.type === 'mixer_state') setRemoteState(msg);
      },
    });
    clientLinkRef.current = link;
    await link.start();
    setClientStatus(link.getStatus());
    setSurface(role);
  }, [joinCode, projectName]);

  const sendPadDown = useCallback((padLocal: number, e: React.PointerEvent) => {
    e.preventDefault();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const yRatio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
    const { velocity } = computeTouchVelocity({
      yRatio,
      pressure: e.pressure,
      pointerType: e.pointerType,
      mode: velMode,
      curve: velCurve,
      fixedVelocity: 100,
    });
    const note = keysMode ? 48 + bank * 12 + padLocal : 36 + bank * 16 + padLocal;
    pointerToPadRef.current.set(e.pointerId, { pad: keysMode ? -1 : padLocal, note });
    setLastHitInfo({ pad: padLocal, vel: velocity });
    setActivePads((prev) => ({ ...prev, [padLocal]: velocity }));
    clientLinkRef.current?.sendNoteOn(keysMode ? -1 : padLocal, note, velocity, { bank });
  }, [bank, keysMode, velCurve, velMode]);

  const sendPadUp = useCallback((padLocal: number, e: React.PointerEvent) => {
    const held = pointerToPadRef.current.get(e.pointerId);
    if (!held) return;
    pointerToPadRef.current.delete(e.pointerId);
    setActivePads((prev) => {
      const next = { ...prev };
      delete next[padLocal];
      return next;
    });
    clientLinkRef.current?.sendNoteOff(held.pad, held.note, { bank });
  }, [bank]);

  const cycleRepeat = useCallback(() => {
    setRepeatIdx((prev) => {
      const next = (prev + 1) % REPEAT_OPTIONS.length;
      clientLinkRef.current?.sendTransport('repeat', { repeatRate: REPEAT_OPTIONS[next].beats });
      return next;
    });
  }, []);

  const cycleVelMode = useCallback(() => {
    setVelMode((m) => (m === 'pressure' ? 'position' : m === 'position' ? 'fixed' : 'pressure'));
  }, []);

  const updateXy = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / Math.max(1, r.height)));
    setXyPos({ x: nx, y: ny });
    clientLinkRef.current?.sendCc(74, Math.round(nx * 127), { label: 'Cutoff' });
    clientLinkRef.current?.sendCc(91, Math.round(ny * 127), { label: 'Reverb' });
  }, []);

  const copyPairingLink = useCallback(() => {
    if (!hostApi.pairingUrl) return;
    void navigator.clipboard?.writeText(hostApi.pairingUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }, [hostApi.pairingUrl]);

  const handleTapCheck = useCallback(() => {
    const now = performance.now();
    if (lastTapAtRef.current !== null) {
      const targetInterval = 60000 / Math.max(40, remoteState?.bpm || 92);
      const dt = now - lastTapAtRef.current;
      const err = Math.round(dt - targetInterval);
      if (Math.abs(err) <= 400) {
        setTapErrors((prev) => [...prev, err].slice(-8));
      }
    }
    lastTapAtRef.current = now;
  }, [remoteState?.bpm]);

  const handleCompanionTapTempo = useCallback(() => {
    const now = performance.now();
    tapTempoRef.current = tapTempoRef.current.filter((t) => now - t < 3000);
    tapTempoRef.current.push(now);
    if (tapTempoRef.current.length >= 3) {
      let sum = 0;
      for (let i = 1; i < tapTempoRef.current.length; i++) sum += tapTempoRef.current[i] - tapTempoRef.current[i - 1];
      const bpm = Math.max(20, Math.min(300, Math.round((60000 / (sum / (tapTempoRef.current.length - 1))) * 10) / 10));
      clientLinkRef.current?.sendTransport('bpm', { bpm });
    }
  }, []);

  const auditionChord = useCallback((degreeIdx: number) => {
    const intervals = CHORD_INTERVALS[degreeIdx % CHORD_INTERVALS.length];
    const base = 60;
    for (const semi of intervals) clientLinkRef.current?.sendNoteOn(-1, base + semi, 96);
    setTimeout(() => {
      for (const semi of intervals) clientLinkRef.current?.sendNoteOff(-1, base + semi);
    }, 520);
  }, []);

  if (!open) return null;

  const padNames = remoteState?.padNames?.length === 16 ? remoteState.padNames : DEFAULT_PAD_NAMES;
  const activeRtt = clientStatus?.rttMs;
  const timingOffsetMs = computeTapTimingOffsetMs(tapErrors);

  // ── 1. FULL-SCREEN MEKA WIRELESS MIDI PADS CONTROLLER ──────────────────────
  if (surface === 'controller') {
    const isRunning = remoteState?.running ?? false;
    const isRec = remoteState?.recording ?? false;
    return (
      <div
        className="fixed inset-0 z-[150] flex flex-col gap-2.5 p-3.5 pb-[max(18px,env(safe-area-inset-bottom))] overflow-y-auto select-none"
        style={{
          background: `${pal.washCyan}, ${pal.bg}`,
          color: pal.fg,
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
      >
        {/* Top connection status pill */}
        <div
          className="flex items-center gap-2.5 px-3 py-2 rounded-full shrink-0"
          style={{ background: pal.g1, border: `1px solid ${pal.bd}` }}
        >
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{
              background: clientStatus?.transport === 'relay' ? '#F59E0B' : pal.ok,
              boxShadow: `0 0 10px ${clientStatus?.transport === 'relay' ? 'rgba(245,158,11,0.7)' : 'rgba(6,214,160,0.7)'}`,
            }}
          />
          <div className="flex-1 min-w-0 leading-tight">
            <div className="text-[13px] font-bold truncate" style={{ fontFamily: 'Outfit, sans-serif' }}>
              {remoteState?.projectName || projectName} · Studio
            </div>
            <div className="text-[11px] truncate" style={{ color: pal.fg3 }}>
              {transportBadgeText(clientStatus)}
              {activeRtt !== null && activeRtt !== undefined ? ` · ${Math.round(activeRtt)} ms` : ''}
              {isRec ? ' · recording your hits' : ' · wireless MIDI pads'}
            </div>
          </div>
          <button
            onClick={() => setSurface('companion')}
            className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold shrink-0"
            style={{ background: pal.g2, border: `1px solid ${pal.bd2}`, color: pal.fg }}
          >
            2nd Screen
          </button>
          <button
            onClick={() => { void disconnectClient(); }}
            className="min-h-[36px] px-3 rounded-full text-[12px] font-semibold shrink-0"
            style={{ background: 'transparent', border: `1px solid ${pal.bd2}`, color: pal.fg2 }}
          >
            Leave
          </button>
        </div>

        {/* Transport row (>=44px touch targets) */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            aria-label="Stop"
            onClick={() => clientLinkRef.current?.sendTransport('stop')}
            className="w-11 h-11 rounded-full grid place-items-center shrink-0"
            style={{ background: pal.g2, border: `1px solid ${pal.bd2}`, color: pal.fg }}
          >
            <Square size={14} fill="currentColor" />
          </button>
          <button
            aria-label={isRunning ? 'Pause' : 'Play'}
            onClick={() => clientLinkRef.current?.sendTransport(isRunning ? 'stop' : 'play')}
            className="w-[54px] h-11 rounded-full grid place-items-center shrink-0 border-0"
            style={{ background: '#FF8C00', color: '#140800' }}
          >
            <Play size={16} fill="currentColor" />
          </button>
          <button
            aria-label="Record"
            onClick={() => clientLinkRef.current?.sendTransport('record')}
            className="w-11 h-11 rounded-full grid place-items-center shrink-0"
            style={{
              background: isRec ? 'rgba(239,68,68,0.22)' : pal.g1,
              border: `1px solid ${isRec ? 'rgba(239,68,68,0.7)' : pal.bd2}`,
              color: '#EF4444',
            }}
          >
            <Circle size={14} fill="currentColor" />
          </button>
          <span className="flex-1 text-center text-[18px] font-bold tabular-nums">
            {formatClock(remoteState?.beats ?? 0)}
          </span>
          <span className="text-[13px] font-bold tabular-nums px-2" style={{ color: pal.cyan }}>
            {Math.round(remoteState?.bpm ?? 120)}
          </span>
        </div>

        {/* Bank A/B/C/D pills + live velocity readout */}
        <div className="flex items-center gap-1.5 shrink-0">
          {(['A', 'B', 'C', 'D'] as const).map((letter, idx) => {
            const active = bank === idx;
            const c = GROUP_COLORS[idx];
            return (
              <button
                key={letter}
                onClick={() => setBank(idx)}
                className="min-h-[40px] min-w-[46px] px-3 rounded-full text-[13px] font-bold flex items-center justify-center gap-1.5"
                style={{
                  fontFamily: 'Outfit, sans-serif',
                  background: active ? `${c}29` : pal.g1,
                  border: `1px solid ${active ? `${c}99` : pal.bd}`,
                  color: pal.fg,
                }}
              >
                <span className="w-2 h-2 rounded-full" style={{ background: c }} />
                {letter}
              </button>
            );
          })}
          <span className="flex-1" />
          <span className="text-[12px] tabular-nums" style={{ color: pal.fg3 }}>
            Pad {lastHitInfo.pad + 1} · vel {lastHitInfo.vel}
          </span>
        </div>

        {/* Matte #0A0A0D 4×4 ultra-responsive 16-pad grid (stays dark in light theme) */}
        <div
          data-keep-dark="true"
          className="pj-dark-stage grid grid-cols-4 gap-2 w-full max-w-[520px] mx-auto shrink-0"
          role="group"
          aria-label="MEKA Wireless MIDI Pads"
        >
          {Array.from({ length: 16 }, (_, cell) => {
            const rowFromTop = Math.floor(cell / 4);
            const col = cell % 4;
            const padLocal = (3 - rowFromTop) * 4 + col;
            const v = activePads[padLocal] || 0;
            const frac = v / 127;
            return (
              <button
                key={cell}
                onPointerDown={(e) => sendPadDown(padLocal, e)}
                onPointerUp={(e) => sendPadUp(padLocal, e)}
                onPointerCancel={(e) => sendPadUp(padLocal, e)}
                className="relative h-[86px] sm:h-[96px] rounded-[20px] flex flex-col justify-between items-start p-2.5 text-left overflow-hidden transition-transform active:scale-[0.97]"
                style={{
                  touchAction: 'none',
                  background: v
                    ? `linear-gradient(160deg, rgba(255,140,0,${(0.45 + frac * 0.55).toFixed(2)}), rgba(212,0,85,0.84))`
                    : '#111116',
                  border: v ? '1px solid rgba(255,255,255,0.72)' : '1px solid rgba(255,255,255,0.12)',
                  boxShadow: v ? '0 0 0 3px rgba(255,140,0,0.22), 0 10px 26px rgba(212,0,85,0.34)' : 'none',
                  color: 'rgba(255,255,255,0.9)',
                }}
              >
                <span className="text-[10px] font-bold tabular-nums text-white/55">
                  {String(padLocal + 1).padStart(2, '0')}
                </span>
                <span className="text-[11px] font-semibold leading-tight line-clamp-2 relative z-10">
                  {keysMode ? `Note ${48 + bank * 12 + padLocal}` : padNames[padLocal]}
                </span>
                <span
                  className="absolute left-0 right-0 bottom-0 pointer-events-none transition-all duration-75"
                  style={{ height: `${Math.round(frac * 100)}%`, background: 'rgba(255,255,255,0.18)' }}
                />
              </button>
            );
          })}
        </div>

        {/* Expression slab: BEND + MOD->TONE OR XY Filter/Reverb Glass Pad */}
        <div data-keep-dark="true" className="pj-dark-stage w-full max-w-[520px] mx-auto shrink-0">
          {exprMode === 'strips' ? (
            <div className="flex gap-2">
              <div
                onPointerDown={(e) => {
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  const r = e.currentTarget.getBoundingClientRect();
                  const b = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
                  setBendVal(b);
                  clientLinkRef.current?.sendPitchBend(b);
                }}
                onPointerMove={(e) => {
                  if (e.buttons === 0 && e.pressure === 0) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  const b = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
                  setBendVal(b);
                  clientLinkRef.current?.sendPitchBend(b);
                }}
                onPointerUp={() => { setBendVal(0); clientLinkRef.current?.sendPitchBend(0); }}
                onPointerCancel={() => { setBendVal(0); clientLinkRef.current?.sendPitchBend(0); }}
                className="flex-1 h-[58px] rounded-[18px] relative overflow-hidden cursor-ew-resize"
                style={{ touchAction: 'none', background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
              >
                <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, transparent, rgba(212,0,85,0.35) 50%, transparent)' }} />
                <div
                  className="absolute top-2 bottom-2 w-1 -ml-0.5 rounded-full bg-white"
                  style={{ left: `${((bendVal + 1) * 50).toFixed(1)}%` }}
                />
                <span className="absolute left-2.5 top-2 text-[9px] font-bold tracking-[0.3em] text-white/60">BEND</span>
              </div>
              <div
                onPointerDown={(e) => {
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  const r = e.currentTarget.getBoundingClientRect();
                  const m = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                  setModVal(m);
                  clientLinkRef.current?.sendCc(1, Math.round(m * 127), { label: 'Mod' });
                }}
                onPointerMove={(e) => {
                  if (e.buttons === 0 && e.pressure === 0) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  const m = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                  setModVal(m);
                  clientLinkRef.current?.sendCc(1, Math.round(m * 127), { label: 'Mod' });
                }}
                className="flex-1 h-[58px] rounded-[18px] relative overflow-hidden cursor-ew-resize"
                style={{ touchAction: 'none', background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
              >
                <div
                  className="absolute left-0 top-0 bottom-0"
                  style={{ width: `${Math.round(modVal * 100)}%`, background: 'linear-gradient(90deg, rgba(0,218,243,0.15), rgba(0,218,243,0.52))' }}
                />
                <span className="absolute left-2.5 top-2 text-[9px] font-bold tracking-[0.3em] text-white/60">MOD → TONE</span>
              </div>
            </div>
          ) : (
            <div
              onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); updateXy(e); }}
              onPointerMove={(e) => { if (e.buttons > 0 || e.pressure > 0) updateXy(e); }}
              className="h-[118px] rounded-[22px] relative overflow-hidden cursor-crosshair"
              style={{ touchAction: 'none', background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.14)' }}
            >
              <div
                className="absolute inset-0"
                style={{
                  background: `radial-gradient(150px 100px at ${Math.round(xyPos.x * 100)}% ${Math.round((1 - xyPos.y) * 100)}%, rgba(0,218,243,0.38), transparent 70%), radial-gradient(180px 120px at 26% 78%, rgba(107,0,153,0.45), transparent 70%)`,
                }}
              />
              <div
                className="absolute inset-0"
                style={{
                  backgroundImage: 'linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)',
                  backgroundSize: '36px 36px',
                }}
              />
              <div
                className="absolute w-7 h-7 -ml-3.5 -mt-3.5 rounded-full border-2 border-white pointer-events-none"
                style={{
                  left: `${(xyPos.x * 100).toFixed(1)}%`,
                  top: `${((1 - xyPos.y) * 100).toFixed(1)}%`,
                  boxShadow: '0 0 0 6px rgba(0,218,243,0.22), 0 0 22px rgba(0,218,243,0.75)',
                }}
              />
              <span className="absolute left-3 top-2.5 text-[9px] font-bold tracking-[0.3em] text-white/60">XY GLASS · FILTER / REVERB</span>
              <span className="absolute right-3 bottom-2 text-[11px] tabular-nums text-white/65">
                X Cutoff {Math.round(xyPos.x * 100)} · Y Space {Math.round(xyPos.y * 100)}
              </span>
            </div>
          )}
        </div>

        {/* Performance pills (>=44px touch height) */}
        <div className="flex flex-wrap gap-1.5 w-full max-w-[520px] mx-auto shrink-0">
          <button
            onClick={cycleRepeat}
            className="min-h-[44px] px-3.5 rounded-full text-[12px] font-bold"
            style={{
              background: repeatIdx > 0 ? 'rgba(255,140,0,0.14)' : pal.g1,
              border: `1px solid ${repeatIdx > 0 ? 'rgba(255,140,0,0.55)' : pal.bd}`,
              color: repeatIdx > 0 ? pal.eyebrow : pal.fg2,
            }}
          >
            {REPEAT_OPTIONS[repeatIdx].label}
          </button>
          <button
            onClick={cycleVelMode}
            className="min-h-[44px] px-3.5 rounded-full text-[12px] font-semibold"
            style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
          >
            {velMode === 'pressure' ? 'Pressure vel' : velMode === 'position' ? 'Position vel' : 'Fixed 100'}
          </button>
          <button
            onClick={() => setExprMode((m) => (m === 'strips' ? 'xy' : 'strips'))}
            className="min-h-[44px] px-3.5 rounded-full text-[12px] font-semibold"
            style={{
              background: exprMode === 'xy' ? 'rgba(0,218,243,0.14)' : pal.g1,
              border: `1px solid ${exprMode === 'xy' ? 'rgba(0,218,243,0.55)' : pal.bd}`,
              color: exprMode === 'xy' ? pal.cyan : pal.fg2,
            }}
          >
            {exprMode === 'xy' ? 'XY Glass' : 'Bend + Mod'}
          </button>
          <button
            onClick={() => setKeysMode((k) => !k)}
            className="min-h-[44px] px-3.5 rounded-full text-[12px] font-semibold"
            style={{
              background: keysMode ? pal.g3 : pal.g1,
              border: `1px solid ${keysMode ? pal.bd2 : pal.bd}`,
              color: keysMode ? pal.fg : pal.fg2,
            }}
          >
            Keys
          </button>
          <button
            onClick={() => clientLinkRef.current?.sendTransport('undo')}
            className="min-h-[44px] px-3.5 rounded-full text-[12px] font-semibold flex items-center gap-1"
            style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
          >
            <Undo2 size={13} /> Undo hit
          </button>
        </div>

        <p className="text-[11px] text-center mt-auto pt-1" style={{ color: pal.fg3 }}>
          Screen stays on while linked · sound plays on the studio, not this phone
        </p>
      </div>
    );
  }

  // ── 2. FULL-SCREEN SECOND-SCREEN COMPANION (MIXER / PADS / TRANSPORT / LYRICS) ─
  if (surface === 'companion') {
    const tracks = remoteState?.tracks?.length ? remoteState.tracks : [
      { id: 'group:0', name: 'Drums', color: '#FF8C00', kind: 'group' as const, gainDb: 0, pan: 0, mute: false, solo: false, level: 0.68 },
      { id: 'group:1', name: 'Bass', color: '#D40055', kind: 'group' as const, gainDb: -2, pan: 0, mute: false, solo: false, level: 0.56 },
      { id: 'group:2', name: 'Synth', color: '#00DAF3', kind: 'group' as const, gainDb: -3, pan: 0, mute: false, solo: false, level: 0.42 },
      { id: 'group:3', name: 'Vocals', color: '#D0BCFF', kind: 'group' as const, gainDb: -1, pan: 0, mute: false, solo: false, level: 0.35 },
      { id: 'master', name: 'Master', color: '#06D6A0', kind: 'master' as const, gainDb: 0, pan: 0, mute: false, solo: false, level: 0.72 },
    ];
    const currentBar = remoteState?.bar ?? 1;
    const lyrics = remoteState?.lyrics ?? [];
    const chords = remoteState?.chords ?? ['I', 'ii', 'iii', 'IV', 'V', 'vi', 'vii°'];
    const markers = remoteState?.markers ?? [
      { id: 'm1', title: 'Intro', startBeats: 0, color: '#6B0099' },
      { id: 'm2', title: 'Verse A', startBeats: 16, color: '#6B0099' },
      { id: 'm3', title: 'Chorus', startBeats: 48, color: '#D40055' },
      { id: 'm4', title: 'Outro', startBeats: 80, color: '#00DAF3' },
    ];
    const isRunning = remoteState?.running ?? false;
    const isRec = remoteState?.recording ?? false;

    return (
      <div
        className="fixed inset-0 z-[150] flex flex-col overflow-hidden select-none"
        style={{
          background: `${pal.washPurple}, ${pal.bg}`,
          color: pal.fg,
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
      >
        {/* Persistent companion top bar */}
        <div
          className="flex items-center gap-2.5 px-3.5 py-2.5 shrink-0"
          style={{ borderBottom: `1px solid ${pal.bd}`, background: pal.g1 }}
        >
          <span
            className="w-2.5 h-2.5 rounded-full shrink-0"
            style={{ background: clientStatus?.transport === 'relay' ? '#F59E0B' : pal.ok }}
          />
          <div className="flex-1 min-w-0 leading-tight">
            <div className="text-[13px] font-extrabold truncate" style={{ fontFamily: 'Outfit, sans-serif' }}>
              <span style={{ background: 'linear-gradient(135deg,#B84DFF,#D40055)', WebkitBackgroundClip: 'text', color: 'transparent' }}>
                CHORA
              </span>{' '}
              2ND SCREEN · {remoteState?.projectName || projectName}
            </div>
            <div className="text-[11px] truncate" style={{ color: pal.fg3 }}>
              {transportBadgeText(clientStatus)}
              {activeRtt !== null && activeRtt !== undefined ? ` · ${Math.round(activeRtt)} ms` : ''}
              {' · '}Room {formatPairingCode(clientStatus?.roomCode || joinCode)}
            </div>
          </div>
          <button
            onClick={() => setSurface('controller')}
            className="min-h-[38px] px-3 rounded-full text-[12px] font-semibold shrink-0"
            style={{ background: pal.g2, border: `1px solid ${pal.bd2}`, color: pal.fg }}
          >
            Full Pads
          </button>
          <button
            onClick={() => { void disconnectClient(); }}
            className="min-h-[38px] px-3 rounded-full text-[12px] font-semibold shrink-0"
            style={{ background: 'transparent', border: `1px solid ${pal.bd2}`, color: pal.fg2 }}
          >
            Leave
          </button>
        </div>

        {/* Companion main body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
          {companionTab === 'mixer' && (
            <div className="h-full flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold tracking-[0.38em] uppercase" style={{ color: pal.eyebrow }}>
                  LIVE MIXER · TOUCH FADERS
                </span>
                <span className="text-[12px] tabular-nums" style={{ color: pal.fg3 }}>
                  {formatClock(remoteState?.beats ?? 0)} · {Math.round(remoteState?.bpm ?? 120)} BPM
                </span>
              </div>
              <div
                data-keep-dark="true"
                className="pj-dark-stage flex-1 min-h-[340px] flex gap-2.5 overflow-x-auto pb-2"
              >
                {tracks.map((tr) => {
                  const norm = Math.max(0, Math.min(1, (tr.gainDb + 48) / 54));
                  const lvlPct = Math.round(Math.max(0, Math.min(1, tr.level ?? 0)) * 100);
                  const updateFader = (e: React.PointerEvent<HTMLDivElement>) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const frac = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / Math.max(1, rect.height)));
                    const gainDb = Math.round((-48 + frac * 54) * 10) / 10;
                    clientLinkRef.current?.sendMixerSet({ targetId: tr.id, kind: tr.kind, gainDb });
                    setRemoteState((prev) => prev ? {
                      ...prev,
                      tracks: prev.tracks.map((x) => (x.id === tr.id ? { ...x, gainDb } : x)),
                    } : prev);
                  };
                  return (
                    <div
                      key={tr.id}
                      className="w-[78px] shrink-0 rounded-[20px] p-2.5 flex flex-col items-center gap-2"
                      style={{ background: '#0A0A0D', border: `1px solid ${tr.solo ? 'rgba(0,218,243,0.6)' : 'rgba(255,255,255,0.12)'}` }}
                    >
                      <span className="w-6 h-1.5 rounded-full" style={{ background: tr.color }} />
                      <span className="text-[10px] font-mono tabular-nums text-white/60">
                        {tr.gainDb >= 0 ? `+${tr.gainDb.toFixed(1)}` : tr.gainDb.toFixed(1)}dB
                      </span>
                      {/* Touch vertical fader track */}
                      <div
                        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); updateFader(e); }}
                        onPointerMove={(e) => { if (e.buttons > 0 || e.pressure > 0) updateFader(e); }}
                        className="flex-1 w-full relative flex justify-center gap-1.5 py-2 cursor-ns-resize"
                        style={{ touchAction: 'none' }}
                      >
                        <div className="w-2 rounded-full bg-white/10 relative overflow-hidden">
                          <div
                            className="absolute left-0 right-0 bottom-0"
                            style={{
                              height: `${tr.mute ? 0 : lvlPct}%`,
                              background: 'linear-gradient(0deg, #06D6A0, #06D6A0 70%, #FF8C00)',
                            }}
                          />
                        </div>
                        <div className="w-1.5 rounded-full bg-white/15" />
                        <div
                          className="absolute left-1/2 -translate-x-1/2 w-10 h-5 rounded-md bg-[#ECECF2] shadow-md pointer-events-none"
                          style={{ bottom: `calc(${Math.round(norm * 84)}% + 4px)` }}
                        />
                      </div>
                      {/* Pan mini-slider for arrangement tracks */}
                      {tr.kind === 'track' && (
                        <input
                          type="range"
                          min={-100}
                          max={100}
                          value={Math.round((tr.pan ?? 0) * 100)}
                          onChange={(e) => {
                            const pan = Number(e.target.value) / 100;
                            clientLinkRef.current?.sendMixerSet({ targetId: tr.id, kind: tr.kind, pan });
                          }}
                          aria-label={`${tr.name} pan`}
                          className="w-full accent-[#00DAF3]"
                        />
                      )}
                      {tr.kind !== 'master' ? (
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => clientLinkRef.current?.sendMixerSet({ targetId: tr.id, kind: tr.kind, mute: !tr.mute })}
                            className="w-8 h-8 rounded-lg text-[11px] font-bold"
                            style={{ background: tr.mute ? '#F59E0B' : 'rgba(255,255,255,0.1)', color: tr.mute ? '#140800' : '#fff' }}
                          >
                            M
                          </button>
                          <button
                            onClick={() => clientLinkRef.current?.sendMixerSet({ targetId: tr.id, kind: tr.kind, solo: !tr.solo })}
                            className="w-8 h-8 rounded-lg text-[11px] font-bold"
                            style={{ background: tr.solo ? '#00DAF3' : 'rgba(255,255,255,0.1)', color: tr.solo ? '#051518' : '#fff' }}
                          >
                            S
                          </button>
                        </div>
                      ) : (
                        <div className="h-8 grid place-items-center text-[10px] font-bold tracking-widest text-[#06D6A0]">OUT</div>
                      )}
                      <span className="text-[11px] font-semibold text-white/85 truncate max-w-full">{tr.name}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {companionTab === 'pads' && (
            <div className="max-w-[560px] mx-auto flex flex-col gap-3">
              <div className="flex items-center gap-1.5">
                {(['A', 'B', 'C', 'D'] as const).map((letter, idx) => (
                  <button
                    key={letter}
                    onClick={() => setBank(idx)}
                    className="min-h-[40px] px-3.5 rounded-full text-[12px] font-bold flex items-center gap-1.5"
                    style={{
                      fontFamily: 'Outfit, sans-serif',
                      background: bank === idx ? `${GROUP_COLORS[idx]}29` : pal.g1,
                      border: `1px solid ${bank === idx ? GROUP_COLORS[idx] : pal.bd}`,
                      color: pal.fg,
                    }}
                  >
                    <span className="w-2 h-2 rounded-full" style={{ background: GROUP_COLORS[idx] }} />
                    {letter}
                  </button>
                ))}
                <span className="flex-1" />
                <button
                  onClick={cycleRepeat}
                  className="min-h-[40px] px-3 rounded-full text-[12px] font-bold"
                  style={{
                    background: repeatIdx > 0 ? 'rgba(255,140,0,0.14)' : pal.g1,
                    border: `1px solid ${repeatIdx > 0 ? 'rgba(255,140,0,0.55)' : pal.bd}`,
                    color: repeatIdx > 0 ? pal.eyebrow : pal.fg2,
                  }}
                >
                  {REPEAT_OPTIONS[repeatIdx].label}
                </button>
              </div>
              <div data-keep-dark="true" className="pj-dark-stage grid grid-cols-4 gap-2">
                {Array.from({ length: 16 }, (_, cell) => {
                  const padLocal = (3 - Math.floor(cell / 4)) * 4 + (cell % 4);
                  const v = activePads[padLocal] || 0;
                  return (
                    <button
                      key={cell}
                      onPointerDown={(e) => sendPadDown(padLocal, e)}
                      onPointerUp={(e) => sendPadUp(padLocal, e)}
                      onPointerCancel={(e) => sendPadUp(padLocal, e)}
                      className="h-[82px] rounded-[18px] p-2.5 flex flex-col justify-between items-start text-left"
                      style={{
                        touchAction: 'none',
                        background: v ? 'linear-gradient(160deg, rgba(255,140,0,0.92), rgba(212,0,85,0.82))' : '#111116',
                        border: v ? '1px solid rgba(255,255,255,0.75)' : '1px solid rgba(255,255,255,0.12)',
                        color: '#fff',
                      }}
                    >
                      <span className="text-[10px] text-white/50 tabular-nums">{String(padLocal + 1).padStart(2, '0')}</span>
                      <span className="text-[11px] font-semibold truncate max-w-full">{padNames[padLocal]}</span>
                    </button>
                  );
                })}
              </div>
              <div
                data-keep-dark="true"
                onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); updateXy(e); }}
                onPointerMove={(e) => { if (e.buttons > 0 || e.pressure > 0) updateXy(e); }}
                className="pj-dark-stage h-[108px] rounded-[20px] relative overflow-hidden cursor-crosshair"
                style={{ touchAction: 'none', background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
              >
                <div
                  className="absolute inset-0"
                  style={{
                    background: `radial-gradient(140px 90px at ${Math.round(xyPos.x * 100)}% ${Math.round((1 - xyPos.y) * 100)}%, rgba(0,218,243,0.36), transparent 70%)`,
                  }}
                />
                <div
                  className="absolute w-6 h-6 -ml-3 -mt-3 rounded-full border-2 border-white pointer-events-none"
                  style={{ left: `${xyPos.x * 100}%`, top: `${(1 - xyPos.y) * 100}%`, boxShadow: '0 0 18px rgba(0,218,243,0.8)' }}
                />
                <span className="absolute left-3 top-2.5 text-[9px] font-bold tracking-[0.3em] text-white/60">XY FILTER / REVERB</span>
                <span className="absolute right-3 bottom-2 text-[11px] text-white/60 tabular-nums">
                  Cutoff {Math.round(xyPos.x * 100)}% · Space {Math.round(xyPos.y * 100)}%
                </span>
              </div>
            </div>
          )}

          {companionTab === 'transport' && (
            <div className="max-w-[540px] mx-auto flex flex-col gap-5 py-2">
              <div
                data-keep-dark="true"
                className="pj-dark-stage rounded-[24px] p-5 text-center"
                style={{ background: '#0A0A0D', border: '1px solid rgba(255,255,255,0.12)' }}
              >
                <div className="text-[10px] font-bold tracking-[0.42em] text-[#FF8C00] mb-1">BAR · BEAT · 16TH</div>
                <div className="text-[46px] font-extrabold tabular-nums text-white leading-none" style={{ fontFamily: 'Outfit, sans-serif' }}>
                  {formatClock(remoteState?.beats ?? 0)}
                </div>
                <div className="text-[13px] text-white/60 mt-2">
                  {Math.round(remoteState?.bpm ?? 120)} BPM · {remoteState?.keyLabel || 'F minor'}
                </div>
              </div>

              {/* Giant tactile transport controls */}
              <div className="grid grid-cols-5 gap-2">
                <button
                  onClick={() => clientLinkRef.current?.sendTransport('stop')}
                  className="h-14 rounded-full grid place-items-center"
                  style={{ background: pal.g2, border: `1px solid ${pal.bd2}`, color: pal.fg }}
                  aria-label="Stop"
                >
                  <Square size={18} fill="currentColor" />
                </button>
                <button
                  onClick={() => clientLinkRef.current?.sendTransport(isRunning ? 'stop' : 'play')}
                  className="col-span-2 h-14 rounded-full flex items-center justify-center gap-2 font-bold text-[15px] border-0"
                  style={{ background: '#FF8C00', color: '#140800', fontFamily: 'Outfit, sans-serif' }}
                >
                  <Play size={18} fill="currentColor" /> {isRunning ? 'Pause' : 'Play'}
                </button>
                <button
                  onClick={() => clientLinkRef.current?.sendTransport('record')}
                  className="h-14 rounded-full grid place-items-center"
                  style={{
                    background: isRec ? 'rgba(239,68,68,0.2)' : pal.g1,
                    border: `1px solid ${isRec ? '#EF4444' : pal.bd2}`,
                    color: '#EF4444',
                  }}
                  aria-label="Record"
                >
                  <Circle size={18} fill="currentColor" />
                </button>
                <button
                  onClick={() => clientLinkRef.current?.sendTransport('loop')}
                  className="h-14 rounded-full grid place-items-center"
                  style={{
                    background: remoteState?.loopOn ? 'rgba(0,218,243,0.16)' : pal.g1,
                    border: `1px solid ${remoteState?.loopOn ? 'rgba(0,218,243,0.6)' : pal.bd2}`,
                    color: remoteState?.loopOn ? pal.cyan : pal.fg2,
                  }}
                  aria-label="Loop"
                >
                  <Repeat size={18} />
                </button>
              </div>

              {/* Tempo + Metronome row */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => clientLinkRef.current?.sendTransport('bpm', { bpm: Math.max(20, (remoteState?.bpm ?? 120) - 1) })}
                  className="h-11 w-11 rounded-full font-bold text-[18px]"
                  style={{ background: pal.g1, border: `1px solid ${pal.bd2}`, color: pal.fg }}
                >
                  −
                </button>
                <button
                  onClick={handleCompanionTapTempo}
                  className="flex-1 h-11 rounded-full text-[13px] font-bold"
                  style={{ background: pal.g2, border: `1px solid ${pal.bd2}`, color: pal.fg }}
                >
                  Tap Tempo ({Math.round(remoteState?.bpm ?? 120)} BPM)
                </button>
                <button
                  onClick={() => clientLinkRef.current?.sendTransport('bpm', { bpm: Math.min(300, (remoteState?.bpm ?? 120) + 1) })}
                  className="h-11 w-11 rounded-full font-bold text-[18px]"
                  style={{ background: pal.g1, border: `1px solid ${pal.bd2}`, color: pal.fg }}
                >
                  +
                </button>
                <button
                  onClick={() => clientLinkRef.current?.sendTransport('metronome')}
                  className="h-11 px-4 rounded-full text-[12px] font-bold flex items-center gap-1.5"
                  style={{
                    background: remoteState?.metronomeOn ? 'rgba(0,218,243,0.16)' : pal.g1,
                    border: `1px solid ${remoteState?.metronomeOn ? 'rgba(0,218,243,0.55)' : pal.bd2}`,
                    color: remoteState?.metronomeOn ? pal.cyan : pal.fg2,
                  }}
                >
                  <Timer size={15} /> Click
                </button>
              </div>

              {/* Song markers jump grid */}
              <div>
                <div className="text-[10px] font-bold tracking-[0.42em] uppercase mb-2" style={{ color: pal.eyebrow }}>
                  SECTION MARKERS · TAP TO JUMP
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {markers.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => clientLinkRef.current?.sendTransport('bar', { beats: m.startBeats })}
                      className="min-h-[48px] px-4 rounded-2xl flex items-center justify-between text-left"
                      style={{ background: pal.g1, border: `1px solid ${pal.bd2}`, color: pal.fg }}
                    >
                      <span className="flex items-center gap-2 font-bold text-[13px]" style={{ fontFamily: 'Outfit, sans-serif' }}>
                        <span className="w-2.5 h-2.5 rounded-full" style={{ background: m.color }} />
                        {m.title}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums" style={{ color: pal.fg3 }}>
                        Bar {Math.floor(m.startBeats / 4) + 1}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {companionTab === 'lyrics' && (
            <div className="max-w-[560px] mx-auto flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
                    PROMPTER · BAR {currentBar}
                  </div>
                  <div className="text-[20px] font-extrabold" style={{ fontFamily: 'Outfit, sans-serif' }}>
                    {remoteState?.projectName || projectName} · {remoteState?.keyLabel || 'F minor'}
                  </div>
                </div>
                <button
                  onClick={() => clientLinkRef.current?.sendTransport(isRunning ? 'stop' : 'play')}
                  className="w-12 h-11 rounded-full grid place-items-center border-0"
                  style={{ background: '#FF8C00', color: '#140800' }}
                  aria-label="Play or pause"
                >
                  {isRunning ? <Square size={15} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
                </button>
              </div>

              {/* Synced Lyrics sheet */}
              <div
                className="rounded-[24px] p-5 flex flex-col gap-3 min-h-[240px]"
                style={{ background: pal.g1, border: `1px solid ${pal.bd}` }}
              >
                {lyrics.length > 0 ? (
                  lyrics.map((line) => {
                    const active = line.bar + 1 === currentBar;
                    return (
                      <button
                        key={line.id}
                        onClick={() => clientLinkRef.current?.sendTransport('bar', { bar: line.bar + 1 })}
                        className="text-left p-2.5 rounded-2xl transition-all"
                        style={{
                          background: active ? 'rgba(255,140,0,0.14)' : 'transparent',
                          border: active ? '1px solid rgba(255,140,0,0.45)' : '1px solid transparent',
                        }}
                      >
                        <div className="text-[10px] font-mono tabular-nums mb-0.5" style={{ color: active ? pal.eyebrow : pal.fg3 }}>
                          BAR {line.bar + 1}
                        </div>
                        <div
                          className="leading-snug"
                          style={{
                            fontFamily: 'Outfit, sans-serif',
                            fontSize: active ? 22 : 16,
                            fontWeight: active ? 800 : 500,
                            color: active ? pal.fg : pal.fg2,
                          }}
                        >
                          {line.text}
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <div className="py-10 text-center flex flex-col items-center gap-2">
                    <Music2 size={28} style={{ color: pal.eyebrow }} />
                    <div className="text-[15px] font-bold" style={{ fontFamily: 'Outfit, sans-serif' }}>
                      No lyric lines on this song yet
                    </div>
                    <p className="text-[12px] max-w-xs" style={{ color: pal.fg3 }}>
                      Lyrics added in the main Chora Studio timeline or composer sync here bar-by-bar automatically.
                    </p>
                  </div>
                )}
              </div>

              {/* Auditionable diatonic chord palette */}
              <div>
                <div className="text-[10px] font-bold tracking-[0.42em] uppercase mb-2" style={{ color: pal.eyebrow }}>
                  DIATONIC CHORDS · TAP TO AUDITION ON HOST
                </div>
                <div data-keep-dark="true" className="pj-dark-stage grid grid-cols-7 gap-1.5 p-2 rounded-[20px] bg-[#0A0A0D] border border-white/12">
                  {chords.slice(0, 7).map((ch, idx) => (
                    <button
                      key={`${ch}-${idx}`}
                      onClick={() => auditionChord(idx)}
                      className="min-h-[48px] rounded-xl text-[13px] font-bold text-white bg-[#17171C] hover:bg-[#D40055]/30 active:bg-[#FF8C00] active:text-[#140800] border border-white/10 transition-colors"
                      style={{ fontFamily: 'Outfit, sans-serif' }}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom 4-tab Companion Dock (>=56px touch targets) */}
        <nav
          aria-label="Second screen modes"
          className="grid grid-cols-4 shrink-0 px-2 pt-1.5 pb-[max(14px,env(safe-area-inset-bottom))]"
          style={{ borderTop: `1px solid ${pal.bd}`, background: pal.dock }}
        >
          {([
            { id: 'mixer', label: 'Mixer', icon: <SlidersHorizontal size={20} /> },
            { id: 'pads', label: 'Pads', icon: <Grid2x2 size={20} /> },
            { id: 'transport', label: 'Transport', icon: <ListMusic size={20} /> },
            { id: 'lyrics', label: 'Lyrics', icon: <Music2 size={20} /> },
          ] as Array<{ id: CompanionTab; label: string; icon: React.ReactNode }>).map((t) => {
            const active = companionTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setCompanionTab(t.id)}
                className="min-h-[48px] flex flex-col items-center justify-center gap-1 text-[11px]"
                style={{ color: active ? pal.cyan : pal.fg3, fontWeight: active ? 700 : 600 }}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    );
  }

  // ── 3. PAIR / HOST / JOIN MODAL (Claude's Pair.dc.html) ────────────────────
  const hostCode = hostApi.status?.roomCode || '------';
  const hostPeers = hostApi.status?.peers || [];
  const validJoin = isValidPairingCode(joinCode);

  return (
    <div
      className="fixed inset-0 z-[150] grid place-items-center p-4 overflow-y-auto"
      style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(12px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] rounded-[28px] p-5 sm:p-6 flex flex-col gap-4 shadow-2xl"
        style={{
          background: pal.isLight ? '#FFFFFF' : '#121118',
          border: `1px solid ${pal.bd2}`,
          color: pal.fg,
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-2.5">
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
              WIRELESS PADS &amp; 2ND SCREEN
            </div>
            <h2 className="text-[20px] font-extrabold leading-tight mt-0.5" style={{ fontFamily: 'Outfit, sans-serif' }}>
              {pairTab === 'host' ? 'Play from your phone' : 'Link to a Chora Studio'}
            </h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close pairing dialog"
            className="w-10 h-10 rounded-full grid place-items-center shrink-0"
            style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Mode switch pill */}
        <div
          className="grid grid-cols-2 gap-1 p-1 rounded-full"
          style={{ background: pal.g2, border: `1px solid ${pal.bd}` }}
        >
          <button
            onClick={() => setPairTab('host')}
            className="min-h-[40px] rounded-full text-[13px] font-bold flex items-center justify-center gap-1.5"
            style={{
              background: pairTab === 'host' ? pal.g3 : 'transparent',
              color: pairTab === 'host' ? pal.fg : pal.fg3,
            }}
          >
            <Radio size={14} /> Host this studio
          </button>
          <button
            onClick={() => setPairTab('join')}
            className="min-h-[40px] rounded-full text-[13px] font-bold flex items-center justify-center gap-1.5"
            style={{
              background: pairTab === 'join' ? pal.g3 : 'transparent',
              color: pairTab === 'join' ? pal.fg : pal.fg3,
            }}
          >
            <Smartphone size={14} /> Use as controller
          </button>
        </div>

        {pairTab === 'host' ? (
          <>
            {/* QR + 6-digit pairing code */}
            <div className="flex flex-col sm:flex-row gap-4 items-center">
              <QrSvg payload={hostApi.pairingUrl || `https://plajah.com/?studioPair=${hostCode}`} size={146} />
              <div className="flex-1 flex flex-col gap-2 items-center sm:items-start text-center sm:text-left">
                <span className="text-[13px]" style={{ color: pal.fg2 }}>
                  Scan with your phone camera, or enter
                </span>
                <div
                  className="text-[34px] font-extrabold tracking-[0.12em] tabular-nums leading-none"
                  style={{ fontFamily: 'Outfit, sans-serif' }}
                >
                  {formatPairingCode(hostCode)}
                </div>
                <span className="text-[11px]" style={{ color: pal.fg3 }}>
                  {transportBadgeText(hostApi.status)}
                  {hostApi.status?.rttMs != null ? ` · ${Math.round(hostApi.status.rttMs)} ms` : ' · waiting for device'}
                </span>
                <div className="flex flex-wrap gap-2 mt-1">
                  <button
                    onClick={copyPairingLink}
                    className="min-h-[40px] px-4 rounded-full text-[12px] font-bold text-white flex items-center gap-1.5 border-0"
                    style={{
                      fontFamily: 'Outfit, sans-serif',
                      background: 'linear-gradient(135deg, #6B0099, #D40055)',
                      boxShadow: '0 6px 22px rgba(212,0,85,0.34)',
                    }}
                  >
                    {copied ? <Check size={14} /> : <Copy size={14} />}
                    {copied ? 'Link copied' : 'Copy pairing link'}
                  </button>
                  <button
                    onClick={() => { void hostApi.startHost(); }}
                    className="min-h-[40px] px-3.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5"
                    style={{ background: pal.g1, border: `1px solid ${pal.bd2}`, color: pal.fg2 }}
                  >
                    <RefreshCw size={13} /> New code
                  </button>
                </div>
              </div>
            </div>

            {/* Connected devices */}
            <div className="flex flex-col gap-2">
              <span className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
                CONNECTED DEVICES ({hostPeers.length})
              </span>
              {hostPeers.length === 0 ? (
                <div
                  className="flex items-center gap-2.5 px-3.5 py-3 rounded-2xl text-[13px]"
                  style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg3 }}
                >
                  <Wifi size={15} style={{ color: pal.cyan }} />
                  Open the link on your phone or tablet (or another tab) to pair instantly.
                </div>
              ) : (
                hostPeers.map((peer) => (
                  <div
                    key={peer.id}
                    className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl"
                    style={{ background: pal.g1, border: `1px solid ${pal.bd}` }}
                  >
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: pal.ok }} />
                    <span className="text-[13px] font-semibold flex-1 truncate">{peer.deviceName}</span>
                    <span className="text-[11px] uppercase tracking-wider" style={{ color: pal.fg3 }}>
                      {peer.role === 'companion' ? '2nd Screen' : 'Wireless Pads'}
                    </span>
                    <span className="text-[12px] font-mono tabular-nums font-bold" style={{ color: pal.cyan }}>
                      {peer.rttMs !== null ? `${Math.round(peer.rttMs)} ms` : 'linked'}
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* Host routing toggles (matching Pair.dc.html) */}
            <div className="flex flex-col gap-2.5 text-[13px] pt-1" style={{ borderTop: `1px solid ${pal.bd}` }}>
              <label className="flex items-center gap-3 cursor-pointer min-h-[38px]">
                <span className="flex-1" style={{ color: pal.fg2 }}>Phone hits record into this session</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hostApi.recordHits}
                  onClick={() => hostApi.setRecordHits(!hostApi.recordHits)}
                  className="w-11 h-6 rounded-full relative transition-colors border-0"
                  style={{ background: hostApi.recordHits ? '#D40055' : pal.g3 }}
                >
                  <span
                    className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all"
                    style={{ left: hostApi.recordHits ? '22px' : '2px' }}
                  />
                </button>
              </label>

              <div className="flex items-center gap-2.5 min-h-[38px]">
                <span className="flex-1" style={{ color: pal.fg2 }}>Also send as MIDI out (to another DAW)</span>
                {hostApi.midiPorts.length > 0 && (
                  <select
                    value={hostApi.selectedMidiPort || ''}
                    onChange={(e) => hostApi.setSelectedMidiPort(e.target.value || null)}
                    className="h-8 px-2 rounded-lg text-[11px] max-w-[140px]"
                    style={{ background: pal.g2, border: `1px solid ${pal.bd2}`, color: pal.fg }}
                  >
                    <option value="">All MIDI outs ({hostApi.midiPorts.length})</option>
                    {hostApi.midiPorts.map((port) => (
                      <option key={port.id} value={port.id}>{port.name}</option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={hostApi.midiOutOn}
                  onClick={() => hostApi.setMidiOutOn(!hostApi.midiOutOn)}
                  className="w-11 h-6 rounded-full relative transition-colors border-0 shrink-0"
                  style={{ background: hostApi.midiOutOn ? '#D40055' : pal.g3 }}
                >
                  <span
                    className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all"
                    style={{ left: hostApi.midiOutOn ? '22px' : '2px' }}
                  />
                </button>
              </div>

              <div className="flex items-center gap-2.5 min-h-[30px]">
                <span className="flex-1" style={{ color: pal.fg2 }}>Phone plays</span>
                <span className="text-[12px]" style={{ color: pal.fg3 }}>
                  MEKA Group {['A', 'B', 'C', 'D'][activeGroupIndex] || 'A'} (follows selection)
                </span>
              </div>
            </div>
          </>
        ) : (
          /* Join tab */
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-[10px] font-bold tracking-[0.42em] uppercase" style={{ color: pal.eyebrow }}>
                6-CHARACTER STUDIO CODE
              </label>
              <input
                value={formatPairingCode(joinCode)}
                onChange={(e) => setJoinCode(normalizePairingCode(e.target.value))}
                placeholder="482 913"
                inputMode="text"
                autoCapitalize="characters"
                className="h-14 rounded-2xl px-4 text-center text-[28px] font-extrabold tracking-[0.16em] tabular-nums outline-none"
                style={{
                  fontFamily: 'Outfit, sans-serif',
                  background: pal.g1,
                  border: `1px solid ${validJoin ? 'rgba(0,218,243,0.65)' : pal.bd2}`,
                  color: pal.fg,
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => setJoinRole('controller')}
                className="p-3.5 rounded-2xl text-left flex flex-col gap-1"
                style={{
                  background: joinRole === 'controller' ? 'rgba(212,0,85,0.14)' : pal.g1,
                  border: `1px solid ${joinRole === 'controller' ? 'rgba(212,0,85,0.6)' : pal.bd}`,
                }}
              >
                <span className="text-[14px] font-bold" style={{ fontFamily: 'Outfit, sans-serif' }}>MEKA Wireless Pads</span>
                <span className="text-[11px]" style={{ color: pal.fg3 }}>16 velocity pads, repeat, bend/mod &amp; XY glass</span>
              </button>
              <button
                onClick={() => setJoinRole('companion')}
                className="p-3.5 rounded-2xl text-left flex flex-col gap-1"
                style={{
                  background: joinRole === 'companion' ? 'rgba(0,218,243,0.14)' : pal.g1,
                  border: `1px solid ${joinRole === 'companion' ? 'rgba(0,218,243,0.6)' : pal.bd}`,
                }}
              >
                <span className="text-[14px] font-bold" style={{ fontFamily: 'Outfit, sans-serif' }}>2nd-Screen Companion</span>
                <span className="text-[11px]" style={{ color: pal.fg3 }}>Touch mixer, pads, transport markers &amp; lyrics</span>
              </button>
            </div>

            {/* Optional Feel + Timing Check accordion (from Pair.dc.html steps 3 & 4) */}
            <button
              onClick={() => setShowSetupExtras((v) => !v)}
              className="min-h-[40px] px-3.5 rounded-full text-[12px] font-semibold flex items-center justify-between"
              style={{ background: pal.g1, border: `1px solid ${pal.bd}`, color: pal.fg2 }}
            >
              <span className="flex items-center gap-1.5">
                <Sparkles size={13} style={{ color: pal.eyebrow }} />
                Pad feel ({velMode} · {velCurve}) &amp; timing check
              </span>
              <span>{showSetupExtras ? 'Hide' : 'Tune'}</span>
            </button>

            {showSetupExtras && (
              <div className="flex flex-col gap-3 p-3.5 rounded-2xl" style={{ background: pal.g1, border: `1px solid ${pal.bd}` }}>
                <div className="flex gap-1.5">
                  {(['pressure', 'position', 'fixed'] as VelocityMode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => setVelMode(m)}
                      className="flex-1 min-h-[38px] rounded-full text-[12px] font-semibold capitalize"
                      style={{
                        background: velMode === m ? 'rgba(212,0,85,0.18)' : pal.g2,
                        border: `1px solid ${velMode === m ? 'rgba(212,0,85,0.6)' : pal.bd}`,
                        color: pal.fg,
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  <div
                    data-keep-dark="true"
                    onPointerDown={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      const res = computeTouchVelocity({
                        yRatio: (e.clientY - r.top) / Math.max(1, r.height),
                        pressure: e.pressure,
                        pointerType: e.pointerType,
                        mode: velMode,
                        curve: velCurve,
                      });
                      setTestVel(res.velocity);
                    }}
                    className="pj-dark-stage w-20 h-20 rounded-2xl grid place-items-center text-[22px] font-extrabold text-white shrink-0 cursor-pointer"
                    style={{
                      touchAction: 'none',
                      fontFamily: 'Outfit, sans-serif',
                      background: `linear-gradient(0deg, rgba(212,0,85,${(0.35 + (testVel / 127) * 0.55).toFixed(2)}), rgba(255,140,0,0.22))`,
                      border: '1px solid rgba(255,255,255,0.38)',
                    }}
                  >
                    {testVel}
                  </div>
                  <div className="flex-1 flex flex-col gap-1.5">
                    <div className="text-[12px]" style={{ color: pal.fg2 }}>Test pad · velocity curve</div>
                    <div className="flex gap-1.5">
                      {(['soft', 'medium', 'hard'] as VelocityCurve[]).map((c) => (
                        <button
                          key={c}
                          onClick={() => setVelCurve(c)}
                          className="h-8 px-3 rounded-full text-[11px] font-semibold capitalize"
                          style={{
                            background: velCurve === c ? pal.g3 : 'transparent',
                            border: `1px solid ${velCurve === c ? pal.bd2 : pal.bd}`,
                            color: pal.fg,
                          }}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-2" style={{ borderTop: `1px solid ${pal.bd}` }}>
                  <button
                    onClick={handleTapCheck}
                    className="min-h-[40px] px-4 rounded-full text-[12px] font-bold text-[#140800] border-0"
                    style={{ background: '#FF8C00' }}
                  >
                    Tap click ({tapErrors.length}/8)
                  </button>
                  <div className="flex-1 flex gap-1">
                    {Array.from({ length: 8 }, (_, i) => (
                      <span
                        key={i}
                        className="flex-1 h-2 rounded-full"
                        style={{ background: i < tapErrors.length ? '#06D6A0' : pal.g3 }}
                      />
                    ))}
                  </div>
                  <span className="text-[11px] font-mono tabular-nums" style={{ color: pal.fg3 }}>
                    {timingOffsetMs >= 0 ? `+${timingOffsetMs}` : timingOffsetMs} ms
                  </span>
                </div>
              </div>
            )}

            <button
              disabled={!validJoin}
              onClick={() => { void connectClient(joinRole); }}
              className="h-[50px] rounded-full text-[15px] font-bold text-white border-0 disabled:opacity-40"
              style={{
                fontFamily: 'Outfit, sans-serif',
                background: 'linear-gradient(135deg, #6B0099, #D40055)',
                boxShadow: '0 6px 22px rgba(212,0,85,0.34)',
              }}
            >
              {joinRole === 'controller' ? 'Connect pads' : 'Open 2nd Screen'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
