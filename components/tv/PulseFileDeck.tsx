// Pulse 8.3 — Collapsible Audio File Playback Deck UI for Channel 8.3 (PulsePlayer).
//
// Lets listeners load any local folder or audio files (Browse Folder, Add Files, Drag & Drop, or
// one-click localhost folder scan in local dev) and spin them alongside Pulse 8.3's live generative
// broadcast with equal-power Web Audio crossfading.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PulseBroadcast } from '../../services/fast/pulseBroadcast';
import {
  addTracksToDeck,
  clearFileDeck,
  createFileDeckState,
  formatDeckTime,
  getCurrentDeckTrack,
  loadStoredDeckPreferences,
  markTrackPlayed,
  onFileTrackEnded,
  onLiveTrackBoundary,
  pickNextDeckTrack,
  removeTrackFromDeck,
  reorderTrackInDeck,
  saveStoredDeckPreferences,
  setFileDeckMode,
  setFileDeckSettings,
  type FileDeckMode,
  type FileDeckState,
  type FileDeckTrack,
} from '../../services/pulse/fileDeck';
import {
  PulseFileDeckPlayer,
  filesToDeckTracks,
  revokeTrackBlobUrls,
} from '../../services/pulse/fileDeckAudio';

export interface ActiveFileDeckInfo {
  active: boolean;
  playing: boolean;
  title: string;
  folderName?: string;
  currentTime: number;
  duration: number;
  mode: FileDeckMode;
}

interface PulseFileDeckProps {
  station: PulseBroadcast | null;
  onActiveChange?: (info: ActiveFileDeckInfo) => void;
}

const MODE_LABELS: { id: FileDeckMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'on-demand', label: 'On-Demand' },
  { id: 'interleave', label: 'Interleave' },
  { id: 'folder-only', label: 'Folder Only' },
];

const isLocalhostUi = (): boolean => {
  try {
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '::1';
  } catch {
    return false;
  }
};

export const PulseFileDeck: React.FC<PulseFileDeckProps> = ({ station, onActiveChange }) => {
  const [open, setOpen] = useState(false);
  const [deck, setDeck] = useState<FileDeckState>(() => createFileDeckState(loadStoredDeckPreferences()));
  const [pos, setPos] = useState({ currentTime: 0, duration: 0, paused: true });
  const [status, setStatus] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [localPath, setLocalPath] = useState('');
  const [busyScan, setBusyScan] = useState(false);

  const deckRef = useRef(deck);
  deckRef.current = deck;
  const playerRef = useRef<PulseFileDeckPlayer | null>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const canUseLocalApi = isLocalhostUi();

  const updateDeck = useCallback((updater: (prev: FileDeckState) => FileDeckState) => {
    setDeck((prev) => {
      const next = updater(prev);
      deckRef.current = next;
      saveStoredDeckPreferences(next);
      return next;
    });
  }, []);

  const playSpecificTrack = useCallback(async (track: FileDeckTrack) => {
    const player = playerRef.current;
    if (!player) {
      setStatus('Start Pulse audio first, then play a track.');
      return;
    }
    setStatus(null);
    const cur = deckRef.current;
    updateDeck((prev) => markTrackPlayed(prev, track.id));
    const ok = await player.playTrack(track, {
      crossfadeSec: cur.crossfadeSec,
      targetGain: cur.gain,
    });
    if (!ok) {
      updateDeck((prev) => ({ ...prev, playing: false, activeSource: 'live-pulse' }));
    }
  }, [updateDeck]);

  const returnToLivePulse = useCallback(() => {
    const player = playerRef.current;
    const cur = deckRef.current;
    player?.returnToLive(cur.crossfadeSec);
    updateDeck((prev) => ({
      ...prev,
      playing: false,
      activeSource: 'live-pulse',
      liveTracksSinceFile: 0,
    }));
    setStatus('Crossfading back to Live Pulse 8.3…');
    window.setTimeout(() => setStatus((s) => (s?.startsWith('Crossfading back') ? null : s)), 2600);
  }, [updateDeck]);

  const handleTrackEndTransition = useCallback(() => {
    const cur = deckRef.current;
    if (cur.activeSource !== 'file-deck') return;
    const res = onFileTrackEnded(cur);
    deckRef.current = res.state;
    setDeck(res.state);
    if (res.action === 'play-next-file' && res.nextTrack) {
      void playerRef.current?.playTrack(res.nextTrack, {
        crossfadeSec: res.state.crossfadeSec,
        targetGain: res.state.gain,
      });
    } else {
      playerRef.current?.returnToLive(res.state.crossfadeSec);
    }
  }, []);

  // Attach PulseFileDeckPlayer to the active PulseBroadcast's shared DjDeckMixer.
  useEffect(() => {
    if (!station) return;
    const player = new PulseFileDeckPlayer(station.audioMixer, {
      onTimeUpdate: (currentTime, duration, paused) => {
        setPos({ currentTime, duration, paused });
      },
      onApproachingEnd: () => {
        handleTrackEndTransition();
      },
      onEnded: () => {
        handleTrackEndTransition();
      },
      onError: (_trackId, msg) => {
        setStatus(msg);
      },
    });
    playerRef.current = player;

    const prevBoundary = station.onTrackBoundary;
    station.onTrackBoundary = (nextTrack, set) => {
      prevBoundary?.(nextTrack, set);
      const res = onLiveTrackBoundary(deckRef.current);
      if (res.state !== deckRef.current) {
        deckRef.current = res.state;
        setDeck(res.state);
      }
      if (res.shouldSwitchToFile && res.nextTrack) {
        void player.playTrack(res.nextTrack, {
          crossfadeSec: res.state.crossfadeSec,
          targetGain: res.state.gain,
        });
      }
    };

    return () => {
      station.onTrackBoundary = prevBoundary;
      player.dispose();
      playerRef.current = null;
    };
  }, [station, handleTrackEndTransition]);

  // Revoke any remaining blob URLs on unmount.
  useEffect(() => {
    return () => {
      revokeTrackBlobUrls(deckRef.current.tracks);
    };
  }, []);

  // Keep parent informed so PulsePlayer's lower-third & WebGL visualiser react to the playing file.
  const currentTrack = getCurrentDeckTrack(deck);
  useEffect(() => {
    onActiveChange?.({
      active: deck.activeSource === 'file-deck',
      playing: deck.activeSource === 'file-deck' && !pos.paused,
      title: currentTrack?.title ?? '',
      folderName: currentTrack?.folderName,
      currentTime: pos.currentTime,
      duration: pos.duration,
      mode: deck.mode,
    });
  }, [deck.activeSource, deck.mode, currentTrack?.title, currentTrack?.folderName, pos.currentTime, pos.duration, pos.paused, onActiveChange]);

  const ingestFiles = useCallback((files: FileList | File[]) => {
    const built = filesToDeckTracks(files);
    if (!built.length) {
      setStatus('No supported audio files found (.mp3, .wav, .flac, .ogg, .m4a).');
      return;
    }
    let addedCount = 0;
    let dupCount = 0;
    updateDeck((prev) => {
      const res = addTracksToDeck(prev, built, { dedupeBySizeAndStem: true });
      addedCount = res.added;
      dupCount = res.skippedDuplicates;
      return res.state;
    });
    setStatus(
      addedCount > 0
        ? `Loaded ${addedCount} track${addedCount === 1 ? '' : 's'}${dupCount ? ` (${dupCount} duplicate skipped)` : ''}.`
        : 'All selected files are already in the deck.',
    );
  }, [updateDeck]);

  const loadLocalFolder = useCallback(async (endpoint: string, body?: Record<string, unknown>) => {
    setBusyScan(true);
    setStatus(null);
    try {
      const res = await fetch(endpoint, {
        method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({} as any));
      if (!res.ok) {
        setStatus(data.error || 'Could not scan local folder.');
        return;
      }
      const now = Date.now();
      const tracks: FileDeckTrack[] = (data.tracks || []).map((t: any, i: number) => ({
        id: `local:${data.token}:${t.id}`,
        title: t.title,
        filename: t.filename,
        url: t.url,
        sourceKind: 'local-url',
        sizeBytes: t.sizeBytes,
        folderName: t.folderName || data.folderName,
        addedAt: now + i,
      }));
      if (!tracks.length) {
        setStatus('No supported audio files found in that folder.');
        return;
      }
      revokeTrackBlobUrls(deckRef.current.tracks);
      updateDeck((prev) => addTracksToDeck(prev, tracks, { replace: true, dedupeBySizeAndStem: false }).state);
      setStatus(
        `Loaded ${tracks.length} tracks from ${data.folderName}${data.skippedDuplicates ? ` (${data.skippedDuplicates} duplicate skipped)` : ''}.`,
      );
    } catch {
      setStatus('Local folder endpoint unavailable — use Browse Folder or drag files in.');
    } finally {
      setBusyScan(false);
    }
  }, [updateDeck]);

  const stepTrack = useCallback((dir: 1 | -1) => {
    const next = pickNextDeckTrack(deckRef.current, { direction: dir, allowCurrentIfOnly: true });
    if (next) void playSpecificTrack(next);
  }, [playSpecificTrack]);

  const togglePlayPause = useCallback(() => {
    const cur = deckRef.current;
    if (!cur.tracks.length) return;
    if (cur.activeSource !== 'file-deck') {
      const target = getCurrentDeckTrack(cur) ?? cur.tracks[0];
      if (target) void playSpecificTrack(target);
      return;
    }
    if (pos.paused) {
      void playerRef.current?.resume();
      updateDeck((p) => ({ ...p, playing: true }));
    } else {
      playerRef.current?.pause();
      updateDeck((p) => ({ ...p, playing: false }));
    }
  }, [playSpecificTrack, pos.paused, updateDeck]);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer?.files?.length) ingestFiles(e.dataTransfer.files);
  };

  const fileActive = deck.activeSource === 'file-deck';

  return (
    <div className="absolute top-6 left-6 z-20 pointer-events-auto flex flex-col items-start gap-2 max-w-[calc(100%-3rem)]">
      {/* Compact launcher pill */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-medium text-white/90 backdrop-blur-md border transition-colors"
        style={{
          background: fileActive ? 'rgba(22, 10, 38, 0.85)' : 'rgba(8, 6, 18, 0.65)',
          borderColor: fileActive ? 'rgba(60, 231, 255, 0.6)' : 'rgba(255, 255, 255, 0.16)',
        }}
        aria-expanded={open}
      >
        <span
          className="inline-block w-2 h-2 rounded-full"
          style={{
            background: fileActive ? '#3CE7FF' : deck.tracks.length ? '#FF2BD6' : 'rgba(255,255,255,0.4)',
            boxShadow: fileActive ? '0 0 10px #3CE7FF' : undefined,
          }}
        />
        <span>{fileActive ? `File Deck · ${currentTrack?.title ?? 'Playing'}` : 'File Deck'}</span>
        {deck.tracks.length > 0 && (
          <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] tabular-nums">{deck.tracks.length}</span>
        )}
      </button>

      {open && (
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className="w-[348px] max-w-[calc(100vw-3rem)] max-h-[72vh] flex flex-col rounded-2xl bg-black/80 backdrop-blur-xl border text-white shadow-2xl overflow-hidden"
          style={{ borderColor: dragOver ? '#3CE7FF' : 'rgba(255,255,255,0.16)' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
            <div>
              <div className="text-[10px] tracking-[0.18em] uppercase text-cyan-300/80">Pulse 8.3 · Audio File Deck</div>
              <div className="text-[12px] text-white/75">
                {fileActive ? 'On Air: Local Audio File' : 'On Air: Live Generative Pulse'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close File Deck"
              className="w-7 h-7 rounded-full grid place-items-center text-white/70 hover:text-white hover:bg-white/10"
            >
              ×
            </button>
          </div>

          {/* File / Folder loaders */}
          <div className="p-3 border-b border-white/10 space-y-2">
            <input
              ref={folderInputRef}
              type="file"
              multiple
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              {...({ webkitdirectory: '', directory: '' } as any)}
              accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.opus"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) ingestFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={filesInputRef}
              type="file"
              multiple
              accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.opus"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) ingestFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="flex-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-medium"
              >
                Browse Folder
              </button>
              <button
                type="button"
                onClick={() => filesInputRef.current?.click()}
                className="flex-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-medium"
              >
                Add Audio Files
              </button>
              {canUseLocalApi && (
                <button
                  type="button"
                  disabled={busyScan}
                  onClick={() => { void loadLocalFolder('/api/pulse/deck/default'); }}
                  className="w-full rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50"
                  style={{ background: 'linear-gradient(90deg, rgba(139,92,246,0.75), rgba(255,43,214,0.75))' }}
                >
                  {busyScan ? 'Scanning folder…' : 'Load Apex Elohim Folder (Local)'}
                </button>
              )}
            </div>

            {canUseLocalApi && (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={localPath}
                  onChange={(e) => setLocalPath(e.target.value)}
                  placeholder="Or paste local folder path…"
                  className="flex-1 min-w-0 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1 text-[11px] text-white placeholder:text-white/35 focus:outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  disabled={busyScan || !localPath.trim()}
                  onClick={() => { void loadLocalFolder('/api/pulse/deck/scan', { folderPath: localPath.trim() }); }}
                  className="rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 px-2.5 py-1 text-[11px]"
                >
                  Load
                </button>
              </div>
            )}

            {/* Mode selector */}
            <div className="grid grid-cols-4 gap-1 pt-0.5">
              {MODE_LABELS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    updateDeck((p) => setFileDeckMode(p, m.id));
                    if (m.id === 'off' && deckRef.current.activeSource === 'file-deck') {
                      returnToLivePulse();
                    }
                  }}
                  className="rounded-md px-1.5 py-1 text-[10px] font-medium transition-colors"
                  style={{
                    background: deck.mode === m.id ? 'rgba(60,231,255,0.22)' : 'rgba(255,255,255,0.06)',
                    border: deck.mode === m.id ? '1px solid rgba(60,231,255,0.55)' : '1px solid transparent',
                    color: deck.mode === m.id ? '#3CE7FF' : 'rgba(255,255,255,0.75)',
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Settings row */}
            <div className="flex items-center justify-between gap-2 text-[10px] text-white/70">
              {deck.mode === 'interleave' && (
                <label className="flex items-center gap-1">
                  <span>Every</span>
                  <select
                    value={deck.interleaveEvery}
                    onChange={(e) => updateDeck((p) => setFileDeckSettings(p, { interleaveEvery: Number(e.target.value) }))}
                    className="rounded bg-white/10 px-1 py-0.5 text-white text-[10px]"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n} className="bg-[#120d22]">{n} Pulse</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="flex items-center gap-1">
                <span>Fade {deck.crossfadeSec.toFixed(1)}s</span>
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={0.5}
                  value={deck.crossfadeSec}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    playerRef.current?.setCrossfadeSec(v);
                    updateDeck((p) => setFileDeckSettings(p, { crossfadeSec: v }));
                  }}
                  className="w-16 accent-cyan-400"
                />
              </label>
              <label className="flex items-center gap-1">
                <span>Vol</span>
                <input
                  type="range"
                  min={0.2}
                  max={1.15}
                  step={0.05}
                  value={deck.gain}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    playerRef.current?.setGain(v);
                    updateDeck((p) => setFileDeckSettings(p, { gain: v }));
                  }}
                  className="w-14 accent-fuchsia-400"
                />
              </label>
            </div>
          </div>

          {/* Active transport */}
          <div className="px-3 py-2.5 border-b border-white/10 space-y-2 bg-white/[0.03]">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold truncate">
                  {currentTrack ? currentTrack.title : 'Drop audio files or load a folder'}
                </div>
                <div className="text-[10px] text-white/45 tabular-nums">
                  {formatDeckTime(pos.currentTime)} / {formatDeckTime(pos.duration)}
                </div>
              </div>
              {fileActive && (
                <button
                  type="button"
                  onClick={returnToLivePulse}
                  className="shrink-0 rounded-full bg-fuchsia-500/25 hover:bg-fuchsia-500/40 border border-fuchsia-400/45 px-2.5 py-1 text-[10px] font-semibold text-fuchsia-200"
                >
                  Back to Live
                </button>
              )}
            </div>

            <input
              type="range"
              min={0}
              max={Math.max(1, pos.duration || 1)}
              step={0.25}
              value={Math.min(pos.currentTime, pos.duration || 1)}
              disabled={!fileActive || pos.duration <= 0}
              onChange={(e) => playerRef.current?.seek(Number(e.target.value))}
              className="w-full h-1.5 accent-cyan-400 disabled:opacity-35"
              aria-label="Seek track position"
            />

            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!deck.tracks.length}
                  onClick={() => stepTrack(-1)}
                  className="rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 px-2 py-1 text-[11px]"
                  title="Previous track"
                >
                  ⏮
                </button>
                <button
                  type="button"
                  disabled={!deck.tracks.length}
                  onClick={togglePlayPause}
                  className="rounded-lg bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-400/40 disabled:opacity-35 px-3 py-1 text-[11px] font-semibold text-cyan-100"
                >
                  {fileActive && !pos.paused ? '❚❚ Pause' : '▶ Play Deck'}
                </button>
                <button
                  type="button"
                  disabled={!deck.tracks.length}
                  onClick={() => stepTrack(1)}
                  className="rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 px-2 py-1 text-[11px]"
                  title="Next track"
                >
                  ⏭
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateDeck((p) => setFileDeckSettings(p, { shuffle: !p.shuffle }))}
                  className="rounded-lg px-2 py-1 text-[10px]"
                  style={{
                    background: deck.shuffle ? 'rgba(60,231,255,0.22)' : 'rgba(255,255,255,0.08)',
                    color: deck.shuffle ? '#3CE7FF' : 'rgba(255,255,255,0.65)',
                  }}
                >
                  Shuffle
                </button>
                <button
                  type="button"
                  onClick={() => updateDeck((p) => setFileDeckSettings(p, { loop: !p.loop }))}
                  className="rounded-lg px-2 py-1 text-[10px]"
                  style={{
                    background: deck.loop ? 'rgba(60,231,255,0.22)' : 'rgba(255,255,255,0.08)',
                    color: deck.loop ? '#3CE7FF' : 'rgba(255,255,255,0.65)',
                  }}
                >
                  Loop
                </button>
                {deck.tracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (deckRef.current.activeSource === 'file-deck') returnToLivePulse();
                      revokeTrackBlobUrls(deckRef.current.tracks);
                      updateDeck((p) => clearFileDeck(p));
                    }}
                    className="rounded-lg bg-white/8 hover:bg-red-500/30 px-2 py-1 text-[10px] text-white/65"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
            {status && <div className="text-[10px] text-cyan-200/85">{status}</div>}
          </div>

          {/* Scrollable Tracklist */}
          <div className="overflow-y-auto divide-y divide-white/5 max-h-[240px]">
            {deck.tracks.length === 0 ? (
              <div className="px-3.5 py-6 text-center text-[11px] text-white/45">
                Drag and drop `.mp3` / `.wav` / `.flac` files here, or click <b>Browse Folder</b>.
              </div>
            ) : (
              deck.tracks.map((t, i) => {
                const isCur = t.id === deck.currentTrackId;
                const isPlayingRow = isCur && fileActive && !pos.paused;
                return (
                  <div
                    key={t.id}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 hover:bg-white/8 transition-colors"
                    style={{ background: isCur && fileActive ? 'rgba(60,231,255,0.12)' : undefined }}
                  >
                    <button
                      type="button"
                      onClick={() => { void playSpecificTrack(t); }}
                      className="flex-1 min-w-0 text-left flex items-center gap-2"
                    >
                      <span className="text-[10px] w-4 text-center text-white/45 tabular-nums">
                        {isPlayingRow ? '▶' : i + 1}
                      </span>
                      <span className="truncate text-[11.5px] text-white/90">{t.title}</span>
                    </button>
                    <button
                      type="button"
                      disabled={i === 0}
                      onClick={() => updateDeck((p) => reorderTrackInDeck(p, t.id, -1))}
                      className="text-[10px] text-white/45 hover:text-white disabled:opacity-20 px-1"
                      title="Move up"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={i === deck.tracks.length - 1}
                      onClick={() => updateDeck((p) => reorderTrackInDeck(p, t.id, 1))}
                      className="text-[10px] text-white/45 hover:text-white disabled:opacity-20 px-1"
                      title="Move down"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (t.id === deckRef.current.currentTrackId && deckRef.current.activeSource === 'file-deck') {
                          returnToLivePulse();
                        }
                        revokeTrackBlobUrls([t]);
                        updateDeck((p) => removeTrackFromDeck(p, t.id));
                      }}
                      className="text-[11px] text-white/40 hover:text-red-300 px-1"
                      title="Remove track"
                    >
                      ×
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PulseFileDeck;
