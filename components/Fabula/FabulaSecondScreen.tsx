import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Film,
  FolderOpen,
  Monitor,
  Pause,
  Play,
  Radio,
  Redo2,
  Scissors,
  Search,
  SkipBack,
  SkipForward,
  Square,
  Tv2,
  Undo2,
  Unlink,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { formatFabulaTimecode } from '../../services/fabula/mobileLayout';
import {
  MARKER_SWATCHES,
  SHUTTLE_SPEEDS,
  applyJogFramesToPlayhead,
  computeAngleFromCenter,
  computeJogFrameDelta,
  createFabulaRemoteSession,
  formatPairingCode,
  generatePairingCode,
  isValidPairingCode,
  normalizePairingCode,
  type FabulaRemoteSession,
  type RemoteCommand,
  type RemotePeerInfo,
  type RemoteSessionState,
  type RemoteTransportStatus,
} from '../../services/fabula/secondScreenRemote';

export type SecondScreenTab = 'jog' | 'bin' | 'monitor';

export interface FabulaSecondScreenProps {
  /** Pre-filled pairing code (e.g. from `?fabulaRemote=CODE` or active host code). */
  initialCode?: string;
  /** Optional local host code so user can either share this device as host OR pair to another. */
  hostCode?: string | null;
  hostStatus?: RemoteTransportStatus;
  hostPeers?: RemotePeerInfo[];
  onStartHosting?: (code: string) => void;
  onStopHosting?: () => void;
  /** When used inline (e.g., Foldable Tabletop mode) with direct local timeline callbacks instead of remote relay. */
  localState?: RemoteSessionState | null;
  onLocalCommand?: (cmd: RemoteCommand) => void;
  /** Optional initial sub-mode when already connected. */
  initialTab?: SecondScreenTab;
  onBack?: () => void;
  compact?: boolean;
}

const DEFAULT_STATE: RemoteSessionState = {
  projectId: '',
  projectTitle: 'Waiting for Fabula host…',
  sequenceTitle: 'Main Timeline',
  playhead: 0,
  durationSec: 0,
  playing: false,
  rate: 1,
  fps: 29.97,
  dropFrame: true,
  aspect: '16:9',
  activeCaption: '',
  activeSpeaker: '',
  activeClipLabel: '',
  tally: 'idle',
  clipsCount: 0,
  markers: [],
  mediaBin: [],
  updatedAt: 0,
};

export const FabulaSecondScreen: React.FC<FabulaSecondScreenProps> = ({
  initialCode = '',
  hostCode = null,
  hostStatus = 'idle',
  hostPeers = [],
  onStartHosting,
  onStopHosting,
  localState = null,
  onLocalCommand,
  initialTab = 'jog',
  onBack,
  compact = false,
}) => {
  const isDirectLocal = Boolean(localState && onLocalCommand);
  const [roleView, setRoleView] = useState<'join' | 'host'>(hostCode ? 'host' : 'join');
  const [codeInput, setCodeInput] = useState(() => normalizePairingCode(initialCode));
  const [connectedCode, setConnectedCode] = useState<string>(() =>
    isValidPairingCode(initialCode) ? normalizePairingCode(initialCode) : '',
  );
  const [activeTab, setActiveTab] = useState<SecondScreenTab>(initialTab);
  const [remoteState, setRemoteState] = useState<RemoteSessionState>(DEFAULT_STATE);
  const [status, setStatus] = useState<RemoteTransportStatus>('idle');
  const [peers, setPeers] = useState<RemotePeerInfo[]>([]);
  const [markerColor, setMarkerColor] = useState<string>(MARKER_SWATCHES[0].color);
  const [markerLabel, setMarkerLabel] = useState<string>('');
  const [jogFine, setJogFine] = useState(true);
  const [jogWheelAngleDeg, setJogWheelAngleDeg] = useState(0);
  const [jogDeltaReadout, setJogDeltaReadout] = useState<number>(0);
  const [binQuery, setBinQuery] = useState('');
  const [copied, setCopied] = useState(false);
  const [monitorHud, setMonitorHud] = useState(true);
  const [feedback, setFeedback] = useState('');

  const sessionRef = useRef<FabulaRemoteSession | null>(null);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const dragAngleRef = useRef<number | null>(null);
  const dragRemRef = useRef<number>(0);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flash = useCallback((msg: string) => {
    setFeedback(msg);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setFeedback(''), 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  // Connect companion session when connectedCode is set (unless operating in direct local tabletop mode)
  useEffect(() => {
    if (isDirectLocal || !isValidPairingCode(connectedCode)) {
      sessionRef.current?.close();
      sessionRef.current = null;
      return;
    }
    const sess = createFabulaRemoteSession({
      code: connectedCode,
      role: 'companion',
      deviceName: typeof navigator !== 'undefined' && /Mobi|Android|iPhone/i.test(navigator.userAgent)
        ? 'Phone Companion'
        : 'Second Screen',
      onState: (st) => setRemoteState(st),
      onPeerChange: (p) => setPeers(p),
      onStatusChange: (s) => setStatus(s),
    });
    sessionRef.current = sess;
    void sess.sendCommand({ type: 'ping' });
    return () => {
      sess.close();
      sessionRef.current = null;
    };
  }, [connectedCode, isDirectLocal]);

  const effectiveState = isDirectLocal && localState ? localState : remoteState;

  const dispatchCmd = useCallback(
    (cmd: RemoteCommand, feedbackLabel?: string) => {
      if (isDirectLocal && onLocalCommand) {
        onLocalCommand(cmd);
        if (feedbackLabel) flash(feedbackLabel);
        return;
      }
      if (!sessionRef.current) return;
      // Optimistic local playhead scrub feedback for crisp jog feel
      if (cmd.type === 'jog') {
        setRemoteState((cur) => ({
          ...cur,
          playing: false,
          playhead: applyJogFramesToPlayhead(cur.playhead, cmd.frames, cur.fps, cur.durationSec || Infinity),
        }));
      }
      void sessionRef.current.sendCommand(cmd);
      if (feedbackLabel) flash(feedbackLabel);
    },
    [isDirectLocal, onLocalCommand, flash],
  );

  // ── Rotary Jog Wheel pointer handlers ──────────────────────────────────────
  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = wheelRef.current;
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    dragAngleRef.current = computeAngleFromCenter(e.clientX, e.clientY, cx, cy);
    dragRemRef.current = 0;
    setJogDeltaReadout(0);
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragAngleRef.current == null || !wheelRef.current) return;
    const rect = wheelRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const angle = computeAngleFromCenter(e.clientX, e.clientY, cx, cy);
    const deltaRad = angle - dragAngleRef.current;
    dragAngleRef.current = angle;

    const fps = effectiveState.fps || 24;
    const res = computeJogFrameDelta(
      deltaRad,
      dragRemRef.current,
      fps,
      jogFine ? 24 : 96,
      1,
    );
    dragRemRef.current = res.remainder;

    setJogWheelAngleDeg((deg) => deg + (deltaRad * 180) / Math.PI);

    if (res.frames !== 0) {
      setJogDeltaReadout((prev) => prev + res.frames);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(4);
        } catch {
          /* ignore */
        }
      }
      dispatchCmd({ type: 'jog', frames: res.frames });
    }
  };

  const handleWheelPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragAngleRef.current == null) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    dragAngleRef.current = null;
    dragRemRef.current = 0;
  };

  const filteredBin = useMemo(() => {
    const q = binQuery.trim().toLowerCase();
    const list = effectiveState.mediaBin || [];
    if (!q) return list;
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.bin || '').toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q),
    );
  }, [effectiveState.mediaBin, binQuery]);

  const timecode = formatFabulaTimecode(
    effectiveState.playhead,
    effectiveState.fps,
    effectiveState.dropFrame,
  );
  const durationTc = formatFabulaTimecode(
    effectiveState.durationSec,
    effectiveState.fps,
    effectiveState.dropFrame,
  );

  const shareUrl = useMemo(() => {
    const c = hostCode || connectedCode;
    if (!c || typeof window === 'undefined') return '';
    const url = new URL(window.location.href);
    url.searchParams.set('fabulaRemote', c);
    return url.toString();
  }, [hostCode, connectedCode]);

  const copyShare = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* fallback skipped */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const openLocalCompanionWindow = (code: string) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('fabulaRemote', code);
    window.open(url.toString(), `fabula_companion_${code}`, 'width=430,height=844');
  };

  const hostConnected = peers.some((p) => p.role === 'host') || effectiveState.updatedAt > 0;
  const isPairedView = isDirectLocal || isValidPairingCode(connectedCode);

  // ── Program Monitor Mode (chrome-free full-bleed) ──────────────────────────
  if (isPairedView && activeTab === 'monitor') {
    const tallyColor =
      effectiveState.tally === 'recording'
        ? '#EF4444'
        : effectiveState.playing
          ? '#FF8C00'
          : '#06D6A0';
    const tallyLabel =
      effectiveState.tally === 'recording'
        ? 'REC'
        : effectiveState.playing
          ? effectiveState.rate !== 1
            ? `SHUTTLE ${effectiveState.rate}×`
            : 'ON AIR'
          : 'STANDBY';

    return (
      <div
        className="fss-root fss-monitor-full pj-dark-stage"
        data-keep-dark="true"
        onClick={() => setMonitorHud((v) => !v)}
      >
        <style>{SECOND_SCREEN_CSS}</style>
        <div className="fss-mon-stage">
          {effectiveState.activeClipThumb ? (
            <img
              src={effectiveState.activeClipThumb}
              alt={effectiveState.activeClipLabel || 'Program frame'}
              className="fss-mon-img"
            />
          ) : (
            <div className="fss-mon-backdrop">
              <div className="fss-mon-orb" />
              <div className="fss-mon-clip-meta">
                <Film size={28} />
                <span>{effectiveState.activeClipLabel || effectiveState.sequenceTitle || 'PROGRAM FEED'}</span>
              </div>
            </div>
          )}

          {/* Safe-title guide subtle hairline */}
          <div className="fss-mon-safe" aria-hidden="true" />

          {/* Active caption cue in broadcast lower area */}
          {effectiveState.activeCaption && (
            <div className="fss-mon-caption">
              <span>
                {effectiveState.activeSpeaker ? `${effectiveState.activeSpeaker.toUpperCase()}: ` : ''}
                {effectiveState.activeCaption}
              </span>
            </div>
          )}

          {/* Tally indicator (always visible, unobtrusive) */}
          <div className="fss-mon-tally" style={{ borderColor: `${tallyColor}66` }}>
            <span className="fss-dot" style={{ background: tallyColor }} />
            <span>{tallyLabel}</span>
            <span className="fss-mono">{timecode}</span>
          </div>

          {/* Tap-toggled floating HUD */}
          {monitorHud && (
            <div className="fss-mon-hud" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="fss-pill-btn"
                onClick={() => setActiveTab('jog')}
              >
                <ArrowLeft size={16} /> Remote
              </button>
              <div className="fss-mon-hud-center">
                <button
                  type="button"
                  className="fss-icon-btn"
                  aria-label="Previous edit"
                  onClick={() => dispatchCmd({ type: 'jumpEdit', dir: -1 })}
                >
                  <SkipBack size={18} />
                </button>
                <button
                  type="button"
                  className="fss-play-btn"
                  aria-label={effectiveState.playing ? 'Pause' : 'Play'}
                  onClick={() => dispatchCmd({ type: 'togglePlay' })}
                >
                  {effectiveState.playing ? <Pause size={22} /> : <Play size={22} />}
                </button>
                <button
                  type="button"
                  className="fss-icon-btn"
                  aria-label="Next edit"
                  onClick={() => dispatchCmd({ type: 'jumpEdit', dir: 1 })}
                >
                  <SkipForward size={18} />
                </button>
              </div>
              <span className="fss-mon-meta">
                {effectiveState.projectTitle} · {effectiveState.fps} fps
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Pairing Setup View (Host OR Join) ──────────────────────────────────────
  if (!isPairedView) {
    return (
      <div className={`fss-root ${compact ? 'fss-compact' : ''}`}>
        <style>{SECOND_SCREEN_CSS}</style>
        <header className="fss-hdr">
          {onBack && (
            <button type="button" className="fss-icon-btn" aria-label="Back" onClick={onBack}>
              <ArrowLeft size={18} />
            </button>
          )}
          <div className="fss-hdr-title">
            <div className="fss-eyebrow">SECOND SCREEN</div>
            <div className="fss-title">Pair Companion</div>
          </div>
          {onStartHosting && (
            <div className="fss-seg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={roleView === 'host'}
                className={roleView === 'host' ? 'on' : ''}
                onClick={() => setRoleView('host')}
              >
                Host
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={roleView === 'join'}
                className={roleView === 'join' ? 'on' : ''}
                onClick={() => setRoleView('join')}
              >
                Join
              </button>
            </div>
          )}
        </header>

        <div className="fss-body fss-pair-body">
          {roleView === 'host' && onStartHosting ? (
            <div className="fss-card">
              <div className="fss-eyebrow">THIS TIMELINE AS HOST</div>
              <h2 className="fss-h2">Control Fabula from your phone or second screen.</h2>
              <p className="fss-lede">
                Use a phone as a tactile jog wheel, marker pad, clip bin, or clean full-bleed program monitor.
                Syncs instantly on this device and across devices via Plajah Cloud relay.
              </p>

              {hostCode ? (
                <>
                  <div className="fss-code-box">
                    <span className="fss-code-value">{formatPairingCode(hostCode)}</span>
                    <span className="fss-status-chip">
                      <span
                        className="fss-dot"
                        style={{
                          background:
                            hostStatus === 'cloud'
                              ? '#06D6A0'
                              : hostStatus === 'local'
                                ? '#00DAF3'
                                : '#FF8C00',
                        }}
                      />
                      {hostPeers.length > 0
                        ? `${hostPeers.length} companion paired`
                        : hostStatus === 'cloud'
                          ? 'Cloud + Local ready'
                          : 'Local channel ready'}
                    </span>
                  </div>

                  <div className="fss-btn-row">
                    <button
                      type="button"
                      className="fss-btn-secondary"
                      onClick={() => void copyShare(hostCode)}
                    >
                      {copied ? <Check size={16} /> : <Copy size={16} />}
                      {copied ? 'Copied' : 'Copy code'}
                    </button>
                    <button
                      type="button"
                      className="fss-btn-secondary"
                      onClick={() => void copyShare(shareUrl)}
                    >
                      <ExternalLink size={16} /> Copy pair link
                    </button>
                  </div>

                  <div className="fss-btn-row">
                    <button
                      type="button"
                      className="fss-btn-primary"
                      onClick={() => openLocalCompanionWindow(hostCode)}
                    >
                      <Tv2 size={16} /> Open Second Screen Window
                    </button>
                    {onStopHosting && (
                      <button
                        type="button"
                        className="fss-btn-secondary"
                        onClick={onStopHosting}
                      >
                        <Unlink size={16} /> Stop
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  className="fss-btn-primary"
                  onClick={() => onStartHosting(generatePairingCode())}
                >
                  <Radio size={17} /> Generate Pairing Code
                </button>
              )}
            </div>
          ) : (
            <div className="fss-card">
              <div className="fss-eyebrow">CONNECT TO DESKTOP OR HOST</div>
              <h2 className="fss-h2">Enter the 6-character pairing code</h2>
              <p className="fss-lede">
                Open Fabula on your laptop or desktop and tap <strong>2nd Screen</strong> in the header to get a room code.
              </p>

              <label className="fss-field">
                <span>Room code</span>
                <input
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={7}
                  placeholder="K7M9P2"
                  value={codeInput}
                  onChange={(e) => setCodeInput(normalizePairingCode(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && isValidPairingCode(codeInput)) {
                      setConnectedCode(normalizePairingCode(codeInput));
                    }
                  }}
                />
              </label>

              <button
                type="button"
                className="fss-btn-primary"
                disabled={!isValidPairingCode(codeInput)}
                onClick={() => setConnectedCode(normalizePairingCode(codeInput))}
              >
                <Radio size={17} /> Pair Second Screen
              </button>

              {hostCode && (
                <button
                  type="button"
                  className="fss-btn-secondary"
                  onClick={() => setConnectedCode(hostCode)}
                >
                  Connect to this session ({formatPairingCode(hostCode)})
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Paired Companion Workspace (Jog/Markers | Clip Bin | Program Monitor) ──
  return (
    <div className={`fss-root ${compact ? 'fss-compact' : ''}`}>
      <style>{SECOND_SCREEN_CSS}</style>

      {!compact && (
        <header className="fss-hdr">
          {onBack && (
            <button type="button" className="fss-icon-btn" aria-label="Back" onClick={onBack}>
              <ArrowLeft size={18} />
            </button>
          )}
          <div className="fss-hdr-title">
            <div className="fss-eyebrow">
              {isDirectLocal ? 'TABLETOP CONTROLLER' : `PAIRED · ${formatPairingCode(connectedCode)}`}
            </div>
            <div className="fss-title">{effectiveState.projectTitle}</div>
          </div>
          {!isDirectLocal && (
            <button
              type="button"
              className="fss-pill-btn"
              title="Disconnect companion"
              onClick={() => {
                setConnectedCode('');
                setRemoteState(DEFAULT_STATE);
              }}
            >
              {status === 'error' ? <WifiOff size={14} /> : <Wifi size={14} />}
              <span>{hostConnected ? 'Live' : status === 'cloud' ? 'Cloud' : 'Local'}</span>
            </button>
          )}
        </header>
      )}

      {/* Timecode + Tally strip */}
      <div className="fss-tc-strip">
        <div className="fss-tc-main">
          <div className="fss-tc-value">{timecode}</div>
          <div className="fss-tc-sub">
            of {durationTc} · {effectiveState.fps} fps
            {effectiveState.activeClipLabel ? ` · ${effectiveState.activeClipLabel}` : ''}
          </div>
        </div>
        <div className="fss-tc-actions">
          <button
            type="button"
            className="fss-icon-btn"
            aria-label="Undo"
            onClick={() => dispatchCmd({ type: 'undo' }, 'Undo')}
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="fss-icon-btn"
            aria-label="Redo"
            onClick={() => dispatchCmd({ type: 'redo' }, 'Redo')}
          >
            <Redo2 size={17} />
          </button>
        </div>
      </div>

      {/* Mode content */}
      <div className="fss-body">
        {activeTab === 'jog' && (
          <div className="fss-jog-layout">
            {/* Rotary Jog Wheel */}
            <div className="fss-wheel-wrap">
              <div className="fss-wheel-meta">
                <span className="fss-eyebrow">ROTARY JOG</span>
                <button
                  type="button"
                  className="fss-chip-btn"
                  onClick={() => setJogFine((v) => !v)}
                >
                  {jogFine ? 'Fine · 24f/rev' : 'Fast · 96f/rev'}
                </button>
              </div>

              <div
                ref={wheelRef}
                role="slider"
                aria-label="Rotary frame jog wheel"
                aria-valuemin={0}
                aria-valuemax={Math.round(effectiveState.durationSec * (effectiveState.fps || 24))}
                aria-valuenow={Math.round(effectiveState.playhead * (effectiveState.fps || 24))}
                tabIndex={0}
                className="fss-wheel"
                onPointerDown={handleWheelPointerDown}
                onPointerMove={handleWheelPointerMove}
                onPointerUp={handleWheelPointerUp}
                onPointerCancel={handleWheelPointerUp}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') dispatchCmd({ type: 'jog', frames: 1 });
                  if (e.key === 'ArrowLeft') dispatchCmd({ type: 'jog', frames: -1 });
                }}
              >
                <div
                  className="fss-wheel-dial"
                  style={{ transform: `rotate(${jogWheelAngleDeg}deg)` }}
                >
                  {Array.from({ length: 24 }).map((_, i) => (
                    <span
                      key={i}
                      className={`fss-wheel-tick ${i % 6 === 0 ? 'major' : ''}`}
                      style={{ transform: `rotate(${i * 15}deg)` }}
                    />
                  ))}
                  <div className="fss-wheel-dimple" />
                </div>
                <div className="fss-wheel-center">
                  <span className="fss-mono fss-wheel-delta">
                    {jogDeltaReadout === 0
                      ? 'DRAG'
                      : `${jogDeltaReadout > 0 ? '+' : ''}${jogDeltaReadout}f`}
                  </span>
                  <span className="fss-wheel-hint">frame scrub</span>
                </div>
              </div>

              {/* Frame step buttons */}
              <div className="fss-step-row">
                <button
                  type="button"
                  className="fss-pill-btn"
                  onClick={() => dispatchCmd({ type: 'jog', frames: -10 }, '-10f')}
                >
                  -10f
                </button>
                <button
                  type="button"
                  className="fss-pill-btn"
                  onClick={() => dispatchCmd({ type: 'jog', frames: -1 }, '-1f')}
                >
                  -1f
                </button>
                <button
                  type="button"
                  className="fss-pill-btn"
                  onClick={() => dispatchCmd({ type: 'jog', frames: 1 }, '+1f')}
                >
                  +1f
                </button>
                <button
                  type="button"
                  className="fss-pill-btn"
                  onClick={() => dispatchCmd({ type: 'jog', frames: 10 }, '+10f')}
                >
                  +10f
                </button>
              </div>
            </div>

            {/* J / K / L Shuttle Speed Strip */}
            <div className="fss-shuttle-row" role="group" aria-label="Shuttle speed">
              {SHUTTLE_SPEEDS.map((spd) => {
                const isActive =
                  spd === 0
                    ? !effectiveState.playing
                    : effectiveState.playing && effectiveState.rate === spd;
                return (
                  <button
                    key={spd}
                    type="button"
                    className={`fss-shuttle-btn ${isActive ? 'on' : ''}`}
                    onClick={() =>
                      dispatchCmd(
                        spd === 0 ? { type: 'pause' } : { type: 'shuttle', rate: spd },
                        spd === 0 ? 'Paused' : `Shuttle ${spd}×`,
                      )
                    }
                  >
                    {spd === 0 ? 'Pause' : `${spd > 0 ? '+' : ''}${spd}×`}
                  </button>
                );
              })}
            </div>

            {/* Large Transport Bar */}
            <div className="fss-transport-row">
              <button
                type="button"
                className="fss-icon-btn fss-icon-lg"
                aria-label="Previous edit"
                onClick={() => dispatchCmd({ type: 'jumpEdit', dir: -1 }, 'Previous edit')}
              >
                <SkipBack size={20} />
              </button>
              <button
                type="button"
                className="fss-icon-btn fss-icon-lg"
                aria-label="Stop"
                onClick={() => dispatchCmd({ type: 'stop' }, 'Stopped')}
              >
                <Square size={18} />
              </button>
              <button
                type="button"
                className="fss-play-btn fss-play-lg"
                aria-label={effectiveState.playing ? 'Pause' : 'Play'}
                onClick={() => dispatchCmd({ type: 'togglePlay' })}
              >
                {effectiveState.playing ? <Pause size={24} /> : <Play size={24} />}
              </button>
              <button
                type="button"
                className="fss-icon-btn fss-icon-lg"
                aria-label="Next edit"
                onClick={() => dispatchCmd({ type: 'jumpEdit', dir: 1 }, 'Next edit')}
              >
                <SkipForward size={20} />
              </button>
            </div>

            {/* Color-coded Marker + Split Action Pad */}
            <div className="fss-card fss-marker-pad">
              <div className="fss-swatch-row">
                {MARKER_SWATCHES.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    className={`fss-swatch ${markerColor === sw.color ? 'on' : ''}`}
                    onClick={() => setMarkerColor(sw.color)}
                    title={sw.label}
                  >
                    <span className="fss-dot" style={{ background: sw.color }} />
                    <span>{sw.label}</span>
                  </button>
                ))}
              </div>
              <input
                type="text"
                className="fss-marker-input"
                placeholder="Optional marker note…"
                value={markerLabel}
                onChange={(e) => setMarkerLabel(e.target.value)}
              />
              <div className="fss-btn-row">
                <button
                  type="button"
                  className="fss-btn-primary"
                  onClick={() => {
                    dispatchCmd(
                      {
                        type: 'addMarker',
                        color: markerColor,
                        label: markerLabel.trim() || undefined,
                      },
                      'Marker added',
                    );
                    setMarkerLabel('');
                  }}
                >
                  <Bookmark size={16} /> Add Marker
                </button>
                <button
                  type="button"
                  className="fss-btn-secondary"
                  onClick={() => dispatchCmd({ type: 'splitAtPlayhead' }, 'Split at playhead')}
                >
                  <Scissors size={16} /> Split Here
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'bin' && (
          <div className="fss-bin-layout">
            <div className="fss-search">
              <Search size={15} />
              <input
                type="text"
                placeholder="Search project clips…"
                value={binQuery}
                onChange={(e) => setBinQuery(e.target.value)}
              />
            </div>

            {filteredBin.length === 0 ? (
              <div className="fss-empty">
                <FolderOpen size={24} />
                <div>No media assets synced from host yet.</div>
              </div>
            ) : (
              <div className="fss-bin-list">
                {filteredBin.map((asset) => (
                  <div key={asset.id} className="fss-bin-row">
                    <div className="fss-bin-thumb">
                      {asset.thumbUrl ? (
                        <img src={asset.thumbUrl} alt={asset.name} />
                      ) : (
                        <Film size={16} />
                      )}
                    </div>
                    <div className="fss-bin-info">
                      <div className="fss-bin-name">{asset.name}</div>
                      <div className="fss-bin-meta">
                        {asset.type.toUpperCase()} · {asset.duration ? `${asset.duration.toFixed(1)}s` : '—'}
                        {asset.bin ? ` · ${asset.bin}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="fss-pill-btn fss-pill-accent"
                      onClick={() =>
                        dispatchCmd({ type: 'insertClip', assetId: asset.id }, `Inserted ${asset.name}`)
                      }
                    >
                      Insert
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {feedback && <div className="fss-toast">{feedback}</div>}

      {/* Bottom Companion Mode Switcher */}
      {!compact && (
        <nav className="fss-nav" aria-label="Second screen modes">
          <button
            type="button"
            className={activeTab === 'jog' ? 'on' : ''}
            onClick={() => setActiveTab('jog')}
          >
            <Radio size={18} />
            <span>Jog &amp; Markers</span>
          </button>
          <button
            type="button"
            className={activeTab === 'bin' ? 'on' : ''}
            onClick={() => setActiveTab('bin')}
          >
            <FolderOpen size={18} />
            <span>Clip Bin</span>
          </button>
          <button
            type="button"
            className={activeTab === 'monitor' ? 'on' : ''}
            onClick={() => setActiveTab('monitor')}
          >
            <Monitor size={18} />
            <span>Program Monitor</span>
          </button>
        </nav>
      )}
    </div>
  );
};

const SECOND_SCREEN_CSS = `
.fss-root {
  --fss-bg: var(--bg-color, #020202);
  --fss-s1: var(--pj-surface, rgba(255,255,255,0.05));
  --fss-s2: var(--pj-surface-2, rgba(255,255,255,0.09));
  --fss-bd: var(--pj-border, rgba(255,255,255,0.10));
  --fss-fg: var(--pj-text, #FFFFFF);
  --fss-fg2: var(--pj-text-2, rgba(255,255,255,0.72));
  --fss-fg3: var(--pj-text-muted, rgba(255,255,255,0.56));
  --fss-accent: var(--pj-accent-ink, #FF8C00);
  --fss-bar: rgba(12,12,16,0.94);
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  width: 100%;
  background: var(--fss-bg);
  color: var(--fss-fg);
  font-family: 'Inter', system-ui, sans-serif;
  position: relative;
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
}
body.theme-light .fss-root,
body.theme-pastel .fss-root {
  --fss-bg: var(--bg-color, #F8FAFC);
  --fss-s1: rgba(255,255,255,0.88);
  --fss-s2: rgba(15,23,42,0.06);
  --fss-bd: rgba(15,23,42,0.12);
  --fss-bar: rgba(255,255,255,0.96);
}
.fss-compact {
  background: transparent;
}
.fss-hdr {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--fss-bd);
  background: var(--fss-bar);
  flex-shrink: 0;
}
.fss-hdr-title { flex: 1; min-width: 0; }
.fss-eyebrow {
  font: 700 10px/1 'Outfit', system-ui, sans-serif;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--fss-accent);
}
.fss-title {
  font: 700 16px/1.2 'Outfit', system-ui, sans-serif;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 3px;
}
.fss-seg {
  display: inline-flex;
  padding: 3px;
  border-radius: 999px;
  background: var(--fss-s1);
  border: 1px solid var(--fss-bd);
}
.fss-seg button {
  min-height: 36px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--fss-fg3);
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  cursor: pointer;
}
.fss-seg button.on {
  background: var(--fss-fg);
  color: var(--fss-bg);
}
.fss-tc-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--fss-bd);
  flex-shrink: 0;
}
.fss-tc-main { min-width: 0; }
.fss-tc-value {
  font: 700 22px/1 'JetBrains Mono', ui-monospace, monospace;
  letter-spacing: -0.02em;
}
.fss-tc-sub {
  font: 500 11px/1.35 'JetBrains Mono', ui-monospace, monospace;
  color: var(--fss-fg3);
  margin-top: 4px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fss-tc-actions { display: flex; gap: 6px; }
.fss-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.fss-pair-body {
  justify-content: center;
  max-width: 460px;
  width: 100%;
  margin: 0 auto;
  box-sizing: border-box;
}
.fss-card {
  background: var(--fss-s1);
  border: 1px solid var(--fss-bd);
  border-radius: 24px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.fss-h2 {
  margin: 0;
  font: 700 22px/1.15 'Outfit', system-ui, sans-serif;
  letter-spacing: -0.02em;
}
.fss-lede {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--fss-fg2);
}
.fss-code-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 20px 14px;
  border-radius: 18px;
  background: var(--fss-s2);
  border: 1px solid var(--fss-bd);
}
.fss-code-value {
  font: 700 32px/1 'JetBrains Mono', ui-monospace, monospace;
  letter-spacing: 0.14em;
}
.fss-status-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: var(--fss-s1);
  border: 1px solid var(--fss-bd);
  font-size: 12px;
  font-weight: 600;
  color: var(--fss-fg2);
}
.fss-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex-shrink: 0;
}
.fss-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fss-field span {
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  color: var(--fss-fg3);
}
.fss-field input,
.fss-marker-input {
  height: 48px;
  padding: 0 14px;
  border-radius: 14px;
  border: 1px solid var(--fss-bd);
  background: var(--fss-s2);
  color: var(--fss-fg);
  font: 700 20px/1 'JetBrains Mono', ui-monospace, monospace;
  letter-spacing: 0.18em;
  text-align: center;
  outline: none;
}
.fss-marker-input {
  height: 42px;
  font: 500 13px/1.3 'Inter', system-ui, sans-serif;
  letter-spacing: 0;
  text-align: left;
}
.fss-field input:focus,
.fss-marker-input:focus {
  border-color: #FF8C00;
}
.fss-btn-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.fss-btn-primary {
  flex: 1;
  min-height: 46px;
  padding: 0 18px;
  border: 0;
  border-radius: 999px;
  background: var(--pj-grad-brand, linear-gradient(135deg, #6B0099, #D40055));
  color: #FFFFFF !important;
  font: 600 14px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  box-shadow: 0 6px 20px rgba(212,0,85,0.34);
}
.fss-btn-primary:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.fss-btn-secondary {
  flex: 1;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--fss-bd);
  background: var(--fss-s2);
  color: var(--fss-fg);
  font: 600 13px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  cursor: pointer;
}
.fss-icon-btn {
  min-width: 44px;
  min-height: 44px;
  border-radius: 999px;
  border: 1px solid var(--fss-bd);
  background: var(--fss-s1);
  color: var(--fss-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.fss-icon-lg {
  min-width: 50px;
  min-height: 50px;
}
.fss-pill-btn {
  min-height: 40px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid var(--fss-bd);
  background: var(--fss-s1);
  color: var(--fss-fg);
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
}
.fss-pill-accent {
  border-color: rgba(255,140,0,0.45);
  background: rgba(255,140,0,0.14);
  color: var(--fss-accent);
}
.fss-chip-btn {
  min-height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--fss-bd);
  background: var(--fss-s1);
  color: var(--fss-fg2);
  font: 600 11px/1 'JetBrains Mono', ui-monospace, monospace;
  cursor: pointer;
}
.fss-jog-layout {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 480px;
  width: 100%;
  margin: 0 auto;
}
.fss-wheel-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.fss-wheel-meta {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.fss-wheel {
  width: 210px;
  height: 210px;
  border-radius: 999px;
  position: relative;
  background: radial-gradient(circle at 35% 30%, rgba(255,255,255,0.09), rgba(0,0,0,0.28));
  border: 2px solid var(--fss-bd);
  box-shadow: inset 0 4px 18px rgba(0,0,0,0.35), 0 10px 28px rgba(0,0,0,0.28);
  touch-action: none;
  cursor: grab;
  display: flex;
  align-items: center;
  justify-content: center;
}
.fss-wheel:active {
  cursor: grabbing;
  border-color: #FF8C00;
}
.fss-wheel-dial {
  position: absolute;
  inset: 8px;
  border-radius: 999px;
  pointer-events: none;
}
.fss-wheel-tick {
  position: absolute;
  left: 50%;
  top: 4px;
  width: 2px;
  height: 8px;
  margin-left: -1px;
  border-radius: 2px;
  background: var(--fss-fg3);
  opacity: 0.45;
  transform-origin: 50% 93px;
}
.fss-wheel-tick.major {
  height: 13px;
  width: 2.5px;
  opacity: 0.9;
  background: #FF8C00;
}
.fss-wheel-dimple {
  position: absolute;
  left: 50%;
  top: 22px;
  width: 28px;
  height: 28px;
  margin-left: -14px;
  border-radius: 999px;
  background: radial-gradient(circle at 35% 35%, rgba(255,140,0,0.35), rgba(0,0,0,0.45));
  border: 1.5px solid rgba(255,140,0,0.75);
}
.fss-wheel-center {
  width: 86px;
  height: 86px;
  border-radius: 999px;
  background: var(--fss-bg);
  border: 1px solid var(--fss-bd);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  pointer-events: none;
}
.fss-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; }
.fss-wheel-delta {
  font-size: 16px;
  font-weight: 700;
  color: var(--fss-accent);
}
.fss-wheel-hint {
  font-size: 10px;
  color: var(--fss-fg3);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.fss-step-row {
  display: flex;
  gap: 8px;
  justify-content: center;
  width: 100%;
}
.fss-step-row .fss-pill-btn {
  flex: 1;
  font-family: 'JetBrains Mono', ui-monospace, monospace;
}
.fss-shuttle-row {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 6px;
}
.fss-shuttle-btn {
  min-height: 44px;
  border-radius: 999px;
  border: 1px solid var(--fss-bd);
  background: var(--fss-s1);
  color: var(--fss-fg2);
  font: 700 12px/1 'JetBrains Mono', ui-monospace, monospace;
  cursor: pointer;
}
.fss-shuttle-btn.on {
  background: #FF8C00;
  border-color: #FF8C00;
  color: #1A0E00 !important;
}
.fss-transport-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
}
.fss-play-btn {
  width: 52px;
  height: 52px;
  border-radius: 999px;
  border: 0;
  background: #FF8C00;
  color: #1A0E00 !important;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 6px 20px rgba(255,140,0,0.36);
}
.fss-play-lg {
  width: 62px;
  height: 62px;
}
.fss-marker-pad {
  padding: 14px;
  gap: 10px;
}
.fss-swatch-row {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}
.fss-swatch-row::-webkit-scrollbar { display: none; }
.fss-swatch {
  flex: 0 0 auto;
  min-height: 36px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--fss-bd);
  background: transparent;
  color: var(--fss-fg2);
  font: 600 11.5px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.fss-swatch.on {
  background: var(--fss-s2);
  border-color: #FF8C00;
  color: var(--fss-fg);
}
.fss-bin-layout {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 560px;
  width: 100%;
  margin: 0 auto;
}
.fss-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--fss-s1);
  border: 1px solid var(--fss-bd);
  color: var(--fss-fg3);
}
.fss-search input {
  flex: 1;
  border: 0;
  background: transparent;
  color: var(--fss-fg);
  font-size: 14px;
  outline: none;
}
.fss-bin-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fss-bin-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 16px;
  background: var(--fss-s1);
  border: 1px solid var(--fss-bd);
}
.fss-bin-thumb {
  width: 54px;
  height: 38px;
  border-radius: 10px;
  background: #140D1E;
  color: rgba(255,255,255,0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}
.fss-bin-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.fss-bin-info { flex: 1; min-width: 0; }
.fss-bin-name {
  font: 600 13.5px/1.25 'Outfit', system-ui, sans-serif;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fss-bin-meta {
  font: 500 11px/1.35 'JetBrains Mono', ui-monospace, monospace;
  color: var(--fss-fg3);
}
.fss-empty {
  padding: 40px 18px;
  text-align: center;
  color: var(--fss-fg3);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.fss-nav {
  height: 76px;
  padding: 0 8px 12px;
  box-sizing: border-box;
  border-top: 1px solid var(--fss-bd);
  background: var(--fss-bar);
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: center;
  flex-shrink: 0;
}
.fss-nav button {
  min-height: 52px;
  border: 0;
  border-radius: 16px;
  background: transparent;
  color: var(--fss-fg3);
  font: 600 11px/1 'Outfit', system-ui, sans-serif;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
}
.fss-nav button.on {
  color: var(--fss-fg);
  background: var(--fss-s2);
}
.fss-toast {
  position: absolute;
  left: 50%;
  bottom: 86px;
  transform: translateX(-50%);
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(15, 15, 22, 0.92);
  border: 1px solid rgba(255,140,0,0.45);
  color: #FFFFFF;
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  pointer-events: none;
  z-index: 40;
}
/* Full-bleed Program Monitor Mode */
.fss-monitor-full {
  background: #020202 !important;
  color: #FFFFFF !important;
}
.fss-mon-stage {
  position: relative;
  flex: 1;
  width: 100%;
  height: 100%;
  background: #07050C;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.fss-mon-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.fss-mon-backdrop {
  position: relative;
  width: 100%;
  height: 100%;
  background: radial-gradient(circle at 50% 40%, #1F1230 0%, #09060E 70%);
  display: flex;
  align-items: center;
  justify-content: center;
}
.fss-mon-orb {
  position: absolute;
  width: 180px;
  height: 180px;
  border-radius: 999px;
  background: radial-gradient(circle, rgba(255,140,0,0.22), transparent 70%);
}
.fss-mon-clip-meta {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: rgba(255,255,255,0.7);
  font: 600 14px/1.3 'Outfit', system-ui, sans-serif;
}
.fss-mon-safe {
  position: absolute;
  inset: 8%;
  border: 1px dashed rgba(255,255,255,0.14);
  border-radius: 6px;
  pointer-events: none;
}
.fss-mon-caption {
  position: absolute;
  left: 8%;
  right: 8%;
  bottom: 14%;
  display: flex;
  justify-content: center;
  pointer-events: none;
}
.fss-mon-caption span {
  background: rgba(0,0,0,0.84);
  color: #FFFFFF;
  font: 500 15px/1.35 'JetBrains Mono', ui-monospace, monospace;
  padding: 5px 12px;
  border-radius: 6px;
  text-align: center;
  white-space: pre-wrap;
}
.fss-mon-tally {
  position: absolute;
  left: 14px;
  top: 14px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(0,0,0,0.72);
  border: 1px solid rgba(255,255,255,0.18);
  color: #FFFFFF;
  font: 700 11px/1 'Outfit', system-ui, sans-serif;
  letter-spacing: 0.1em;
}
.fss-mon-hud {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 16px;
  padding: 10px 14px;
  border-radius: 20px;
  background: rgba(10,10,15,0.86);
  backdrop-filter: blur(14px);
  border: 1px solid rgba(255,255,255,0.14);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.fss-mon-hud-center {
  display: flex;
  align-items: center;
  gap: 10px;
}
.fss-mon-meta {
  font: 500 11px/1 'JetBrains Mono', ui-monospace, monospace;
  color: rgba(255,255,255,0.7);
}
`;

export default FabulaSecondScreen;
