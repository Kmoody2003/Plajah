// Pulse 8.3 — Pure Audio File Playback Deck & Rotation State Machine.
//
// Deterministic, DOM-free queue, interleave scheduler, and equal-power crossfade math so local
// audio files (browser folder/file picker, drag-and-drop, or localhost dev folder) spin seamlessly
// alongside Pulse 8.3's live generative broadcast.

export type FileDeckMode = 'off' | 'on-demand' | 'interleave' | 'folder-only';

export type FileDeckSource = 'live-pulse' | 'file-deck';

export interface FileDeckTrack {
  id: string;
  title: string;
  filename: string;
  url: string;
  sourceKind: 'blob' | 'local-url';
  durationSec?: number;
  sizeBytes?: number;
  folderName?: string;
  addedAt: number;
}

export interface FileDeckState {
  mode: FileDeckMode;
  tracks: FileDeckTrack[];
  currentTrackId: string | null;
  playing: boolean;
  activeSource: FileDeckSource;
  /** In 'interleave' mode, cue one audio file after this many live Pulse tracks (1..8). */
  interleaveEvery: number;
  liveTracksSinceFile: number;
  shuffle: boolean;
  loop: boolean;
  /** Equal-power crossfade duration in seconds (0.5..12). */
  crossfadeSec: number;
  /** File deck output trim gain (0..1.25). */
  gain: number;
  /** Recently played track IDs (most recent last) to avoid immediate shuffle repeats. */
  recentIds: string[];
}

export interface FileDeckPreferences {
  mode: FileDeckMode;
  interleaveEvery: number;
  shuffle: boolean;
  loop: boolean;
  crossfadeSec: number;
  gain: number;
}

export const FILE_DECK_PREFS_KEY = 'plajah:pulse:fileDeckPrefs:v1';

export const SUPPORTED_AUDIO_EXTENSIONS = [
  '.mp3',
  '.wav',
  '.flac',
  '.ogg',
  '.m4a',
  '.aac',
  '.opus',
  '.webm',
] as const;

export function isSupportedAudioFilename(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  return SUPPORTED_AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Clean human-readable track title from an audio filename. */
export function parseTrackTitleFromFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? filename;
  const noExt = base.replace(/\.[^.]+$/, '');
  const noTrackNum = noExt.replace(/^\s*\d{1,3}\s*[-._)]\s*/, '');
  const spaced = noTrackNum.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return spaced || noExt.trim() || 'Untitled Track';
}

/** Normalized stem used to detect numbered duplicate copies (e.g., `apex elohim.mp3` & `apex elohim 2.mp3`). */
export function normalizedDuplicateStem(filename: string): string {
  return parseTrackTitleFromFilename(filename)
    .toLowerCase()
    .replace(/\s*\(\d+\)\s*$/, '')
    .replace(/\s+\d+$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function createFileDeckState(partial: Partial<FileDeckState> = {}): FileDeckState {
  return {
    mode: partial.mode ?? 'interleave',
    tracks: partial.tracks ? [...partial.tracks] : [],
    currentTrackId: partial.currentTrackId ?? null,
    playing: partial.playing ?? false,
    activeSource: partial.activeSource ?? 'live-pulse',
    interleaveEvery: clamp(Math.round(partial.interleaveEvery ?? 2), 1, 8),
    liveTracksSinceFile: Math.max(0, Math.round(partial.liveTracksSinceFile ?? 0)),
    shuffle: partial.shuffle ?? false,
    loop: partial.loop ?? true,
    crossfadeSec: clamp(partial.crossfadeSec ?? 4, 0.5, 12),
    gain: clamp(partial.gain ?? 0.92, 0, 1.25),
    recentIds: partial.recentIds ? [...partial.recentIds] : [],
  };
}

export function addTracksToDeck(
  state: FileDeckState,
  incoming: FileDeckTrack[],
  opts: { dedupeBySizeAndStem?: boolean; replace?: boolean } = {},
): { state: FileDeckState; added: number; skippedDuplicates: number } {
  const baseTracks = opts.replace ? [] : [...state.tracks];
  const seenIds = new Set(baseTracks.map((t) => t.id));
  const seenSizeStem = new Set(
    baseTracks
      .filter((t) => typeof t.sizeBytes === 'number' && t.sizeBytes > 0)
      .map((t) => `${t.sizeBytes}:${normalizedDuplicateStem(t.filename)}`),
  );

  let added = 0;
  let skippedDuplicates = 0;
  for (const raw of incoming) {
    if (!isSupportedAudioFilename(raw.filename)) continue;
    if (seenIds.has(raw.id)) {
      skippedDuplicates++;
      continue;
    }
    if (opts.dedupeBySizeAndStem && typeof raw.sizeBytes === 'number' && raw.sizeBytes > 0) {
      const sig = `${raw.sizeBytes}:${normalizedDuplicateStem(raw.filename)}`;
      if (seenSizeStem.has(sig)) {
        skippedDuplicates++;
        continue;
      }
      seenSizeStem.add(sig);
    }
    seenIds.add(raw.id);
    baseTracks.push({
      ...raw,
      title: raw.title?.trim() || parseTrackTitleFromFilename(raw.filename),
    });
    added++;
  }

  const keepCurrent =
    !opts.replace && state.currentTrackId && baseTracks.some((t) => t.id === state.currentTrackId)
      ? state.currentTrackId
      : baseTracks[0]?.id ?? null;

  return {
    state: {
      ...state,
      tracks: baseTracks,
      currentTrackId: keepCurrent,
      recentIds: opts.replace ? [] : state.recentIds.filter((id) => seenIds.has(id)),
    },
    added,
    skippedDuplicates,
  };
}

export function removeTrackFromDeck(state: FileDeckState, trackId: string): FileDeckState {
  const idx = state.tracks.findIndex((t) => t.id === trackId);
  if (idx < 0) return state;
  const tracks = state.tracks.filter((t) => t.id !== trackId);
  const wasCurrent = state.currentTrackId === trackId;
  const nextCurrent = wasCurrent
    ? tracks[Math.min(idx, tracks.length - 1)]?.id ?? null
    : state.currentTrackId;
  return {
    ...state,
    tracks,
    currentTrackId: nextCurrent,
    playing: wasCurrent && tracks.length === 0 ? false : state.playing,
    activeSource: wasCurrent && tracks.length === 0 ? 'live-pulse' : state.activeSource,
    recentIds: state.recentIds.filter((id) => id !== trackId),
  };
}

export function clearFileDeck(state: FileDeckState): FileDeckState {
  return {
    ...state,
    tracks: [],
    currentTrackId: null,
    playing: false,
    activeSource: 'live-pulse',
    liveTracksSinceFile: 0,
    recentIds: [],
  };
}

export function reorderTrackInDeck(state: FileDeckState, trackId: string, direction: -1 | 1): FileDeckState {
  const idx = state.tracks.findIndex((t) => t.id === trackId);
  if (idx < 0) return state;
  const target = idx + direction;
  if (target < 0 || target >= state.tracks.length) return state;
  const tracks = [...state.tracks];
  const [moved] = tracks.splice(idx, 1);
  tracks.splice(target, 0, moved);
  return { ...state, tracks };
}

export function getCurrentDeckTrack(state: FileDeckState): FileDeckTrack | null {
  if (!state.tracks.length) return null;
  if (!state.currentTrackId) return state.tracks[0];
  return state.tracks.find((t) => t.id === state.currentTrackId) ?? state.tracks[0];
}

export function markTrackPlayed(state: FileDeckState, trackId: string): FileDeckState {
  const maxRecent = Math.max(1, Math.min(8, state.tracks.length - 1));
  const recentIds = [...state.recentIds.filter((id) => id !== trackId), trackId].slice(-maxRecent);
  return {
    ...state,
    currentTrackId: trackId,
    playing: true,
    activeSource: 'file-deck',
    liveTracksSinceFile: 0,
    recentIds,
  };
}

/** Select the next (or previous) track respecting shuffle without immediate repeats and loop flag. */
export function pickNextDeckTrack(
  state: FileDeckState,
  opts: { rng?: () => number; direction?: 1 | -1; allowCurrentIfOnly?: boolean } = {},
): FileDeckTrack | null {
  const { tracks } = state;
  if (!tracks.length) return null;
  if (tracks.length === 1) {
    if (opts.allowCurrentIfOnly === false && !state.loop && state.currentTrackId === tracks[0].id) {
      return null;
    }
    return tracks[0];
  }

  const direction = opts.direction ?? 1;
  if (state.shuffle && direction === 1) {
    const rng = opts.rng ?? Math.random;
    const recentSet = new Set(state.recentIds);
    if (state.currentTrackId) recentSet.add(state.currentTrackId);
    let candidates = tracks.filter((t) => !recentSet.has(t.id));
    if (!candidates.length) {
      candidates = tracks.filter((t) => t.id !== state.currentTrackId);
    }
    if (!candidates.length) candidates = tracks;
    const pick = Math.floor(clamp(rng(), 0, 0.999999) * candidates.length);
    return candidates[pick] ?? candidates[0];
  }

  const curIdx = state.currentTrackId ? tracks.findIndex((t) => t.id === state.currentTrackId) : -1;
  if (curIdx < 0) return tracks[0];
  const nextIdx = curIdx + direction;
  if (nextIdx >= 0 && nextIdx < tracks.length) return tracks[nextIdx];
  if (!state.loop) return null;
  return tracks[(nextIdx + tracks.length) % tracks.length];
}

export function shouldInterleaveFileTrack(state: FileDeckState): boolean {
  return (
    state.mode === 'interleave' &&
    state.tracks.length > 0 &&
    state.activeSource === 'live-pulse' &&
    state.liveTracksSinceFile >= state.interleaveEvery
  );
}

/**
 * Called at each live Pulse track handover (when a generative song finishes or transitions).
 * In `interleave` mode, counts completed live tracks and cues the next rotation audio file once
 * `interleaveEvery` is reached.
 */
export function onLiveTrackBoundary(
  state: FileDeckState,
  opts: { rng?: () => number } = {},
): { shouldSwitchToFile: boolean; nextTrack: FileDeckTrack | null; state: FileDeckState } {
  if (state.mode !== 'interleave' || state.tracks.length === 0 || state.activeSource !== 'live-pulse') {
    return { shouldSwitchToFile: false, nextTrack: null, state };
  }
  const incremented: FileDeckState = {
    ...state,
    liveTracksSinceFile: state.liveTracksSinceFile + 1,
  };
  if (!shouldInterleaveFileTrack(incremented)) {
    return { shouldSwitchToFile: false, nextTrack: null, state: incremented };
  }
  // Pick the first unplayed track on initial interleave, otherwise advance cleanly.
  const nextTrack =
    state.recentIds.length === 0 && !state.shuffle
      ? getCurrentDeckTrack(incremented) ?? incremented.tracks[0]
      : pickNextDeckTrack(incremented, { rng: opts.rng, direction: 1 });
  if (!nextTrack) {
    return { shouldSwitchToFile: false, nextTrack: null, state: incremented };
  }
  return {
    shouldSwitchToFile: true,
    nextTrack,
    state: markTrackPlayed(incremented, nextTrack.id),
  };
}

/**
 * Called when the active file deck track nears its crossfade-out window or reaches `ended`.
 * Returns whether to crossfade back to Live Pulse or spin straight into the next audio file.
 */
export function onFileTrackEnded(
  state: FileDeckState,
  opts: { rng?: () => number } = {},
): { action: 'return-to-live' | 'play-next-file'; nextTrack: FileDeckTrack | null; state: FileDeckState } {
  if (state.mode === 'folder-only' && state.tracks.length > 0) {
    const nextTrack = pickNextDeckTrack(state, { rng: opts.rng, direction: 1, allowCurrentIfOnly: state.loop });
    if (nextTrack) {
      return {
        action: 'play-next-file',
        nextTrack,
        state: markTrackPlayed(state, nextTrack.id),
      };
    }
  }
  return {
    action: 'return-to-live',
    nextTrack: null,
    state: {
      ...state,
      playing: false,
      activeSource: 'live-pulse',
      liveTracksSinceFile: 0,
    },
  };
}

export function setFileDeckMode(state: FileDeckState, mode: FileDeckMode): FileDeckState {
  return {
    ...state,
    mode,
    liveTracksSinceFile: mode === 'interleave' ? 0 : state.liveTracksSinceFile,
  };
}

export function setFileDeckSettings(
  state: FileDeckState,
  patch: Partial<Pick<FileDeckState, 'interleaveEvery' | 'shuffle' | 'loop' | 'crossfadeSec' | 'gain'>>,
): FileDeckState {
  return {
    ...state,
    interleaveEvery:
      patch.interleaveEvery !== undefined ? clamp(Math.round(patch.interleaveEvery), 1, 8) : state.interleaveEvery,
    shuffle: patch.shuffle !== undefined ? Boolean(patch.shuffle) : state.shuffle,
    loop: patch.loop !== undefined ? Boolean(patch.loop) : state.loop,
    crossfadeSec: patch.crossfadeSec !== undefined ? clamp(patch.crossfadeSec, 0.5, 12) : state.crossfadeSec,
    gain: patch.gain !== undefined ? clamp(patch.gain, 0, 1.25) : state.gain,
  };
}

/** Equal-power crossfade gains at progress `t01` in [0..1]: `outGain^2 + inGain^2 === 1`. */
export function equalPowerCrossfadeGains(t01: number): { outGain: number; inGain: number } {
  const t = clamp(t01, 0, 1);
  const angle = t * Math.PI * 0.5;
  return {
    outGain: Math.cos(angle),
    inGain: Math.sin(angle),
  };
}

/** Build a Float32Array equal-power gain curve from `fromGain` to `toGain` (for `setValueCurveAtTime`). */
export function buildEqualPowerCurve(fromGain: number, toGain: number, steps = 64): Float32Array {
  const n = Math.max(2, Math.round(steps));
  const curve = new Float32Array(n);
  const fadingIn = toGain >= fromGain;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const { outGain, inGain } = equalPowerCrossfadeGains(t);
    curve[i] = fadingIn
      ? fromGain + (toGain - fromGain) * inGain
      : toGain + (fromGain - toGain) * outGain;
  }
  return curve;
}

export function formatDeckTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const whole = Math.floor(sec);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function serializeDeckPreferences(state: FileDeckState): string {
  const prefs: FileDeckPreferences = {
    mode: state.mode,
    interleaveEvery: state.interleaveEvery,
    shuffle: state.shuffle,
    loop: state.loop,
    crossfadeSec: state.crossfadeSec,
    gain: state.gain,
  };
  return JSON.stringify(prefs);
}

export function parseDeckPreferences(raw: string | null | undefined): Partial<FileDeckPreferences> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as Partial<FileDeckPreferences>;
    const out: Partial<FileDeckPreferences> = {};
    if (v.mode === 'off' || v.mode === 'on-demand' || v.mode === 'interleave' || v.mode === 'folder-only') {
      out.mode = v.mode;
    }
    if (typeof v.interleaveEvery === 'number' && Number.isFinite(v.interleaveEvery)) {
      out.interleaveEvery = clamp(Math.round(v.interleaveEvery), 1, 8);
    }
    if (typeof v.shuffle === 'boolean') out.shuffle = v.shuffle;
    if (typeof v.loop === 'boolean') out.loop = v.loop;
    if (typeof v.crossfadeSec === 'number' && Number.isFinite(v.crossfadeSec)) {
      out.crossfadeSec = clamp(v.crossfadeSec, 0.5, 12);
    }
    if (typeof v.gain === 'number' && Number.isFinite(v.gain)) {
      out.gain = clamp(v.gain, 0, 1.25);
    }
    return out;
  } catch {
    return {};
  }
}

export function loadStoredDeckPreferences(): Partial<FileDeckPreferences> {
  try {
    if (typeof localStorage === 'undefined') return {};
    return parseDeckPreferences(localStorage.getItem(FILE_DECK_PREFS_KEY));
  } catch {
    return {};
  }
}

export function saveStoredDeckPreferences(state: FileDeckState): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(FILE_DECK_PREFS_KEY, serializeDeckPreferences(state));
  } catch {
    /* ignore storage quota / private mode */
  }
}
