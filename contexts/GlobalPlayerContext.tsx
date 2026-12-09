import React, { createContext, useContext, useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { platformAudio } from '../services/mediaEngine/audioRuntime';
import { Track, Album, Video } from '../types';
import { doc, increment, setDoc, updateDoc } from 'firebase/firestore';
import { db, fetchAllPublicAlbums } from '../services/backendService';
import { diagnoseAudioUrl, createDecodeAudioPlayer, type DecodedAudioPlayer } from '../services/audioFormatService';
import { detectDolbySupport, isLikelyAtmosUrl } from '../services/dolbyDetection';
import { saveProgress } from '../services/episodeProgressService';
import { getCachedMedia } from '../services/offlineStorageService';
import { getOrComputeAnalysis, getCachedAnalysis } from '../services/djAnalysis';
import { hasRealSlides } from '../services/slideshow';
import { getPlatformInfo } from '../hooks/usePlatform';

/** A phone or tablet, explicitly NOT a television.
 *
 *  The audio graph is restricted on handhelds to protect background playback, and that
 *  restriction was previously expressed as a bare `/Android/i` UA test — which silently swept up
 *  every Android TV, since their user agents contain "Android" too. Anything gating on "is this a
 *  handheld" must go through this, never a fresh UA regex. */
const isPhoneNotTv = (): boolean => {
  if (getPlatformInfo().isTV) return false;
  return /iPad|iPhone|iPod|Android/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
};
import { trackStart, trackProgress, trackComplete } from '../services/contentMetrics';
import { skipOnTV } from '../services/tvCapabilities';
import Hls from 'hls.js';
import { peekTrackStream, prefetchTrackStreams, pickStreamUrl, getQuality as getAudioQuality, enqueueTranscode, enqueueAlbumTranscodes, getTrackStream } from '../services/choraStreamService';
import { attachPlaybackHealth, configurePlaybackHealth, getSummary as getHealthSummary, getEvents as getHealthEvents, reset as resetHealth } from '../services/playbackHealth';
import { auth as fbAuth } from '../services/firebase';
import { canPlayFull, PREVIEW_SECONDS, MUSIC_LOCKED_EVENT } from '../services/musicAccess';
import { recordListen } from '../services/listenHistoryService';
import { createAdvanceGuard, type AdvanceReason } from '../services/playbackAdvanceGuard';
import { showPlayerToast } from '../services/playerToast';
import { buildRadioQueue, type UpNextItem } from '../services/musicRecommender';
import { FxChainHost, newInstance, type FxInstance } from '../services/melos/beats/fx/devices';

export const isAudiobookMedia = (album?: Album | null, track?: Track | null): boolean => {
  if (!album && !track) return false;
  const albumGenre = album?.genre?.toLowerCase() || '';
  const trackGenre = track?.genre?.toLowerCase() || '';
  const kind = (track as any)?.kind;
  const subType = album?.subType;
  const type = album?.type;
  return (
    type === 'BOOK' ||
    subType === 'AUDIOBOOK' ||
    albumGenre === 'audiobook' ||
    albumGenre === 'spoken word' ||
    albumGenre === 'interview' ||
    trackGenre === 'audiobook' ||
    trackGenre === 'spoken word' ||
    trackGenre === 'interview' ||
    kind === 'AUDIOBOOK' ||
    kind === 'INTERVIEW' ||
    !!(album as any)?.isAudiobook ||
    !!(track as any)?.isAudiobook ||
    (track as any)?.collection === 'LibriVox' ||
    (track as any)?.id?.startsWith('ia_librivox') ||
    (track as any)?.artist === 'LibriVox' ||
    (album as any)?.artist === 'LibriVox'
  );
};

interface GlobalPlayerProgressContextType {
  currentTime: number;
  duration: number;
  seek: (time: number) => void;
  skipSeconds: (deltaSeconds: number) => void;
}

interface GlobalPlayerContextType {
  currentTrack: Track | null;
  currentAlbum: Album | null;
  currentVideo: Video | null;
  isPlaying: boolean;
  volume: number;
  audioSource: 'LIBRARY' | 'RADIO' | 'VIDEO' | null;
  repeatMode: 'OFF' | 'ONE' | 'ALL';
  setRepeatMode: (mode: 'OFF' | 'ONE' | 'ALL') => void;
  isShuffle: boolean;
  setIsShuffle: (val: boolean) => void;
  /** Pre-selected next track (respects shuffle / repeat) so the UI can highlight it. */
  nextTrackId: string | null;
  /** Cross-catalog "up next" radio: when an album ends, keep playing — native Chora
   *  artists first, Audius filling behind. On by default; a UI toggle can disable it. */
  autoRadio: boolean;
  setAutoRadio: (v: boolean) => void;
  /** Preview of the next radio pick (for an "Up Next" chip). Null until an album nears its end. */
  upNext: { title: string; artist: string; cover?: string; native: boolean } | null;
  playTrack: (track: Track, album: Album | null, source: 'LIBRARY' | 'RADIO' | 'VIDEO', startAt?: number, forceReload?: boolean) => void;
  playVideo: (video: Video) => void;
  setVideoElement: (el: HTMLVideoElement | null) => void;
  setYtPlayer: (player: any | null) => void;
  setCurrentVideo: (video: Video | null) => void;
  setCurrentTrack: (track: Track | null) => void;
  pause: () => void;
  resume: () => void;
  togglePlay: () => void;
  setVolume: (volume: number) => void;
  next: () => void;
  prev: () => void;
  /** DJ scratch on the streaming audio: begin on pointer-down, feed time deltas (s) on move, end on up. */
  beginScratch: () => void;
  scratchBy: (deltaSeconds: number) => void;
  endScratch: () => void;
  analyser: AnalyserNode | null;
  /** Mobile-only: open a passive captureStream tap so the analyser is actually fed (visualizers
   *  react) without rerouting the element and losing background playback. No-op on desktop and
   *  best-effort where captureStream is unsupported. Call it when you need reactivity (e.g. a Mix). */
  ensureAnalyserTap: () => void;
  /** The shared, always-unlocked AudioContext. DJ mode + FX build their nodes on THIS
   *  (never a separate context) so audio can't get stuck suspended. Ensures + resumes it. */
  getAudioContext: () => AudioContext | null;
  /** Drive the DJ carry-over filter on the streaming path (0.5 = dry). Persists after DJ exit. */
  setDjFilter: (value: number) => void;
  /** Kill switch — reset the track to its natural dry state (no DJ FX). */
  resetAudioFx: () => void;
  /** Whether DJ FX are currently coloring the stream (for the Kill button's active state). */
  isFxActive: boolean;
  /** Chora Live Fun FX: 'lofi' | 'chipmunk' | 'radio' | 'boost' | null */
  activeLiveFx: 'lofi' | 'chipmunk' | 'radio' | 'boost' | null;
  liveFxParams: Record<string, number>;
  toggleLiveFx: (type: 'lofi' | 'chipmunk' | 'radio' | 'boost') => void;
  setLiveFxParam: (key: string, val: number) => void;
  clearLiveFx: () => void;
  isFrequencyVisualizerEnabled: boolean;
  setIsFrequencyVisualizerEnabled: (val: boolean) => void;
  visualizerType: 'FLOW' | 'PAINT';
  setVisualizerType: (t: 'FLOW' | 'PAINT') => void;
  isSlideshowActive: boolean;
  setIsSlideshowActive: (val: boolean) => void;
  /** Explicit fullscreen modal takeover for slideshow. Only true on deliberate user action. */
  isFullscreenSlideshowActive: boolean;
  setIsFullscreenSlideshowActive: (val: boolean) => void;
  /** The TV FX Stage (audio-reactive visualizer) fullscreen takeover. */
  isTvFxActive: boolean;
  setIsTvFxActive: (val: boolean) => void;
  /** True when the slideshow was started by the creator's toggle rather than by the listener.
   *  Ambient surfaces (nano back face, album backdrop) honor it; the full-screen takeover
   *  does not — nobody asked for that, so it stays an explicit choice. */
  isSlideshowAuto: boolean;
  isNanoView: boolean;
  setIsNanoView: (val: boolean) => void;
  isNanoDocked: boolean;
  setIsNanoDocked: (val: boolean) => void;
  isUserActive: boolean;
  setIsUserActive: (val: boolean) => void;
  nanoPosition: { x: number; y: number };
  setNanoPosition: (pos: { x: number; y: number }) => void;
  snapReset: () => void;
  theme: 'LIGHT' | 'DARK' | 'PASTEL' | 'PLAJAH' | 'BIG_SCREEN' | 'PHONE' | 'ETHEREAL' | 'NEBULA' | 'CITRUS';
  setTheme: (theme: 'LIGHT' | 'DARK' | 'PASTEL' | 'PLAJAH' | 'BIG_SCREEN' | 'PHONE' | 'ETHEREAL' | 'NEBULA' | 'CITRUS') => void;
  isBigScreen: boolean;
  isTVMode: boolean;
  setIsTVMode: (val: boolean) => void;
  isPhoneMode: boolean;
  isShrunk: boolean;
  setIsShrunk: (val: boolean) => void;
  isMinimized: boolean;
  setIsMinimized: (val: boolean) => void;
  transportForced: boolean;
  setTransportForced: (val: boolean) => void;
  isThreeDEnabled: boolean;
  setIsThreeDEnabled: (val: boolean) => void;
  isSpatialAudioEnabled: boolean;
  setSpatialAudioEnabled: (val: boolean) => void;
  spatialMode: 'off' | 'orbit' | 'reactive';
  setSpatialMode: (mode: 'off' | 'orbit' | 'reactive') => void;
  dolbySupport: { ec3: boolean; ac4: boolean; atmos: boolean };
  isAtmosActive: boolean;
  toggleFullScreen: () => void;
  toggleAppFullScreen: () => void;
  view: string;
  setView: (view: string) => void;
  isMiniPlayerActive: boolean;
  setIsMiniPlayerActive: (val: boolean) => void;
  incrementPlayCount: (id: string, type: 'TRACK' | 'VIDEO') => Promise<void>;
  clearMedia: () => void;
  activateVideoSource: (video: Video) => void;
  isPlayerExpanded: boolean;
  setIsPlayerExpanded: (val: boolean) => void;
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
  skipSeconds: (deltaSeconds: number) => void;
  sleepTimerMinutes: number | null;
  setSleepTimer: (minutes: number | null) => void;
  isAudiobook: boolean;
}

import { isStationAlbum, nextInRotation } from '../services/radioEngine';

const GlobalPlayerContext = createContext<GlobalPlayerContextType | undefined>(undefined);
const GlobalPlayerProgressContext = createContext<GlobalPlayerProgressContextType | undefined>(undefined);

// ── Media Session (lock screen + Android Auto / CarPlay / Bluetooth AVRCP) ──
// Cars read the OS media session for title/artist/artwork/progress. It has to be
// populated with an ABSOLUTE artwork URL and multiple sizes, and the position +
// playback state kept in sync, or head units show nothing or a frozen scrubber.
const toAbsoluteUrl = (u?: string | null): string | undefined => {
  if (!u) return undefined;
  try { return new URL(u, window.location.origin).href; } catch { return u || undefined; }
};
const artworkMimeType = (u?: string): string => {
  const m = (u || '').split('?')[0].toLowerCase();
  if (m.endsWith('.png')) return 'image/png';
  if (m.endsWith('.webp')) return 'image/webp';
  if (m.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
};
const updateMediaMetadata = (track: Track, album: Album | null) => {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const src = toAbsoluteUrl(track.images?.[0] || (track as any).albumCover || album?.coverImage);
  const type = artworkMimeType(src);
  const artwork = src
    ? ['96x96', '128x128', '256x256', '384x384', '512x512'].map(sizes => ({ src, sizes, type }))
    : [];
  const base = {
    title: track.title || 'Unknown Title',
    artist: album?.artist || track.artist || 'Unknown Artist',
    album: album?.title || (track as any).albumTitle || '',
  };
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ ...base, artwork });
  } catch {
    // Some head units reject unreachable artwork and drop the whole payload — retry without it.
    try { navigator.mediaSession.metadata = new MediaMetadata(base); } catch { /* unsupported */ }
  }
};
const setSessionPlaybackState = (state: 'playing' | 'paused' | 'none') => {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  try { navigator.mediaSession.playbackState = state; } catch { /* */ }
};
const setSessionPosition = (audio: HTMLAudioElement | null) => {
  if (!audio || typeof navigator === 'undefined' || !('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
  const d = audio.duration, p = audio.currentTime, rate = audio.playbackRate || 1;
  if (!isFinite(d) || d <= 0 || !isFinite(p) || p < 0 || p > d) return;
  try { navigator.mediaSession.setPositionState({ duration: d, position: p, playbackRate: rate }); } catch { /* */ }
};

/** Tells the native Media3 service whether the WebView <audio> is playing, so it can hold a foreground
 *  service + wake/wifi locks. Without that the OS freezes the WebView/network shortly after the screen
 *  goes off and the NEXT segment/track can't be fetched. No-op off Android, and on an older APK whose
 *  native plugin predates the method. */
const setNativePlaybackActive = (active: boolean, track: Track | null, album: Album | null) => {
  try {
    const plajahNative = (window as any).Capacitor?.Plugins?.PlajahNativeAudio;
    if (!plajahNative?.setPlaybackActive) return;
    const pending = plajahNative.setPlaybackActive({
      active,
      title: track?.title || 'Plajah Chora',
      artist: album?.artist || track?.artist || 'Now Playing',
    });
    Promise.resolve(pending).catch(() => {});
  } catch { /* plugin missing on this build */ }
};

const syncToNativeAudioPlugin = (track: Track | null, album: Album | null, isPlaying: boolean) => {
  if (!track) return;
  const plajahNative = (window as any).Capacitor?.Plugins?.PlajahNativeAudio;
  if (!plajahNative?.syncTrackInfo) return;
  const src = toAbsoluteUrl(track.images?.[0] || (track as any).albumCover || album?.coverImage);
  const streamUrl = (track as any).audioUrl || (track as any).streamUrl || (track as any).url;
  try {
    plajahNative.syncTrackInfo({
      title: track.title || 'Unknown Title',
      artist: album?.artist || track.artist || 'Unknown Artist',
      album: album?.title || (track as any).albumTitle || 'Plajah Chora',
      artworkUrl: src || null,
      durationMs: track.duration ? track.duration * 1000 : 0,
      isPlaying,
      streamUrl: streamUrl || null,
    });
  } catch {
    // ignore
  }
};

export const GlobalPlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [currentAlbum, setCurrentAlbum] = useState<Album | null>(null);
  const [currentVideo, setCurrentVideo] = useState<Video | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolumeState] = useState(0.8);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [audioSource, setAudioSource] = useState<'LIBRARY' | 'RADIO' | 'VIDEO' | null>(null);
  // A tuned-in Plajah station: finite songs in a rotation (unlike a live internet radio stream, which
  // also plays as 'RADIO' but has no end). Station songs get the same end-of-track safety nets as music.
  const stationPlay = audioSource === 'RADIO' && isStationAlbum(currentAlbum);
  const [repeatMode, setRepeatMode] = useState<'OFF' | 'ONE' | 'ALL'>('OFF');
  const [isShuffle, setIsShuffle] = useState(false);
  const [isFxActive, setIsFxActive] = useState(false);   // DJ FX (filter) currently coloring the stream
  const [activeLiveFx, setActiveLiveFx] = useState<'lofi' | 'chipmunk' | 'radio' | 'boost' | null>(null);
  const [liveFxParams, setLiveFxParams] = useState<Record<string, number>>({});
  const [nextTrackId, setNextTrackId] = useState<string | null>(null);
  const shuffleOrderRef = useRef<string[]>([]); // stable shuffled id order so the "next" pick doesn't jitter
  // ── Cross-catalog "up next" radio (native Chora artists first, Audius fill) ──
  const [autoRadio, setAutoRadio] = useState(true);
  const autoRadioRef = useRef(true);
  useEffect(() => { autoRadioRef.current = autoRadio; }, [autoRadio]);
  const [upNext, setUpNext] = useState<{ title: string; artist: string; cover?: string; native: boolean } | null>(null);
  const radioQueueRef = useRef<UpNextItem[]>([]);
  const radioFillingRef = useRef(false);
  const radioActivePlayRef = useRef(false);
  const switchingToRadioTrackRef = useRef(false);
  const sessionPlayedRef = useRef<Set<string>>(new Set()); // track ids heard this session (avoid repeats)
  const nextRef = useRef<() => void>(() => {}); // set to next() so early-defined callbacks can advance
  // Every automatic/external "go to the next track" signal passes through this guard (see
  // services/playbackAdvanceGuard.ts): one advance per track instance, external commands de-duplicated,
  // failure skips chain-limited so a dead network can never run through the queue.
  const advanceGuardRef = useRef(createAdvanceGuard());
  // Wall-clock of the last playTrack() — the `ended-fallback` poll ignores the first seconds, when the
  // element can still report the PREVIOUS track as ended while the new source is being attached.
  const trackStartedAtRef = useRef(0);
  // Abandons the active transcoded HLS stream for the track's original file (set per playTrack).
  const bailHlsRef = useRef<(() => boolean) | null>(null);
  /** The single entry point for advancing the queue from anything other than a direct UI tap. */
  const requestAdvance = useCallback((reason: AdvanceReason, armedInstance?: number): boolean => {
    const verdict = advanceGuardRef.current.claim(reason, armedInstance);
    if (!verdict.ok) {
      if (verdict.why === 'failure-chain-limit') {
        // A track that would not load was already skipped once. Do NOT keep walking the queue on a
        // dead network — stop and say so; the listener can retry when they are back online.
        intendedPlayingRef.current = false;
        try { audioRef.current.pause(); } catch { /* */ }
        setIsPlaying(false);
        showPlayerToast("Can't load the next track right now. Check your connection, then press play.");
      }
      return false;
    }
    nextRef.current?.();
    return true;
  }, []);
  const [isFrequencyVisualizerEnabled, setIsFrequencyVisualizerEnabled] = useState(true);
  const [visualizerType, setVisualizerType] = useState<'FLOW' | 'PAINT'>('FLOW');
  const [isSlideshowActive, setSlideshowActiveRaw] = useState(false);
  const [isFullscreenSlideshowActive, setIsFullscreenSlideshowActive] = useState(false);
  const [isTvFxActive, setIsTvFxActive] = useState(false);
  const [isSlideshowAuto, setIsSlideshowAuto] = useState(false);
  // Every explicit listener toggle drops the auto marker — once they've chosen, the choice is
  // theirs and the creator's default stops speaking for them.
  const setIsSlideshowActive = useCallback((val: boolean) => {
    setIsSlideshowAuto(false);
    setSlideshowActiveRaw(val);
  }, []);
  const [playbackRate, setPlaybackRateState] = useState<number>(1.0);
  const playbackRateRef = useRef<number>(1.0);
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);
  const sleepTimerRef = useRef<any>(null);
  const [isNanoView, setIsNanoView] = useState(true);
  const [isNanoDocked, setIsNanoDocked] = useState(true);
  const [isUserActive, setIsUserActive] = useState(true);
  const [nanoPosition, setNanoPosition] = useState({ x: 20, y: window.innerHeight - 300 });
  const [theme, setTheme] = useState<'LIGHT' | 'DARK' | 'PASTEL' | 'PLAJAH' | 'BIG_SCREEN' | 'PHONE' | 'ETHEREAL' | 'NEBULA' | 'CITRUS'>('DARK');
  const [view, setView] = useState('DASHBOARD');
  const [audioElement, setAudioElement] = useState(() => {
    const a = new Audio();
    a.setAttribute('x-webkit-airplay', 'allow');
    a.setAttribute('playsinline', '');
    a.preload = 'auto';
    return a;
  });
  // A television starts in TV mode.
  //
  // This was a manual toggle defaulting to false, so on a real TV it stayed OFF and the player
  // fell through to the phone/desktop layouts — which is why album views arrived as phone UI on
  // a 4K panel. The dedicated big-screen layout has existed all along (PlayerView branches on
  // isTVMode); nothing was driving it. A viewer can still turn it off, but the DEFAULT should
  // follow the hardware.
  const [isTVMode, setIsTVMode] = useState(() => getPlatformInfo().isTV);
  const [isMiniPlayerActive, setIsMiniPlayerActive] = useState(false);
  const [isPlayerExpanded, setIsPlayerExpanded] = useState(false);
  const [isPhoneMode, setIsPhoneMode] = useState(false);
  const [isShrunk, setIsShrunk] = useState(true);
  // The nano controller LOADS COLLAPSED. It only wakes when there's actually something to
  // control (playback starting, or the user loading an asset) — an empty player shouldn't
  // occupy the screen on arrival.
  const [isMinimized, setIsMinimized] = useState(true);
  // When true, the mobile transport bar is shown even on non-music views (revealed by a
  // double-tap of the Chora nav icon or a swipe-up on the persistent now-playing pill).
  const [transportForced, setTransportForced] = useState(false);
  const [isThreeDEnabled, setIsThreeDEnabled] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playCountedTrackRef = useRef<string | null>(null);
  const lastProgressSaveRef = useRef(0);
  const ytPlayerRef = useRef<any | null>(null);
  const stateRef = useRef({ repeatMode, isShuffle, currentAlbum, currentTrack, currentVideo, isPlaying, audioSource, currentTime, ytPlayer: null as any });
  const audioRef = useRef<HTMLAudioElement>(audioElement);
  const choraHistoryRef = useRef(0);
  // Lazy: `useRef(new Audio())` built (and dropped) a fresh HTMLAudioElement on every render.
  const preloaderAudioRef = useRef<HTMLAudioElement | null>(null);
  const hlsRef = useRef<Hls | null>(null); // active hls.js instance (transcoded HLS streams)
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  // Bumped when the analyser is first created so the context value re-publishes it — otherwise
  // consumers (album FX Stage, Mix Pixels stage) keep the null captured at first render and their
  // visualizers sit on "Loading…" until some unrelated state change happens to rebuild the memo.
  const [analyserEpoch, setAnalyserEpoch] = useState(0);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  // Mobile-only PASSIVE analyser tap (captureStream → MediaStreamSource → analyser). Kept
  // separate from sourceRef because it does NOT reroute the element's output, so it can coexist
  // with native background playback. See ensureAnalyserTap.
  const tapSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  // DJ filter carried over into the streaming path (transparent by default). Lets DJ FX keep
  // running after you exit DJ mode, and the Kill button resets it to a dry/natural sound.
  const djFilterRef = useRef<BiquadFilterNode | null>(null);
  // Chora Live Fun FX engine (Melos Web Audio FX host)
  const liveFxChainRef = useRef<FxChainHost | null>(null);
  const activeLiveFxInstanceRef = useRef<FxInstance | null>(null);
  // Fallback decode player for formats the <audio> element can't handle (24-bit WAV, AIFF, etc.)
  const decodedPlayerRef = useRef<DecodedAudioPlayer | null>(null);
  const usingDecodeFallbackRef = useRef(false);
  // Blob: URL currently assigned to the audio element from the offline cache (revoked on track change).
  const playbackBlobRef = useRef<string | null>(null);
  const revokePlaybackBlob = () => {
    if (playbackBlobRef.current) {
      try { URL.revokeObjectURL(playbackBlobRef.current); } catch { /* */ }
      playbackBlobRef.current = null;
    }
  };
  // Gapless prewarm: near the end of a track we fetch the NEXT track's bytes into a blob so the
  // hand-off is instant instead of a cold network fetch (the cause of the inter-track gap/stutter,
  // especially in the Android WebView). Bounded + connection-aware so it never starves the playing
  // stream — the reason an earlier eager preloader was removed. `warmingRef` is the in-flight fetch.
  const prewarmRef = useRef<{ url: string; blob: string } | null>(null);
  const warmingRef = useRef<{ url: string; ctrl: AbortController } | null>(null);
  const warmAttemptRef = useRef<{ url: string; at: number }>({ url: '', at: 0 });
  const discardPrewarm = () => {
    if (warmingRef.current) { try { warmingRef.current.ctrl.abort(); } catch { /* */ } warmingRef.current = null; }
    if (prewarmRef.current) { try { URL.revokeObjectURL(prewarmRef.current.blob); } catch { /* */ } prewarmRef.current = null; }
  };
  const pannerRef = useRef<PannerNode | null>(null);
  const bypassGainRef = useRef<GainNode | null>(null);
  const pannerInputGainRef = useRef<GainNode | null>(null);
  const spatialAnimRef = useRef<number>(0);
  const [isSpatialAudioEnabled, setIsSpatialAudioEnabledState] = useState(false);
  const [spatialMode, setSpatialModeState] = useState<'off' | 'orbit' | 'reactive'>('off');
  const dolbySupport = useMemo(() => detectDolbySupport(), []);
  const [isAtmosActive, setIsAtmosActive] = useState(false);
  const contextRef = useRef<GlobalPlayerContextType | null>(null);
  const wakeLockRef = useRef<any>(null);
  // Playback resilience: our INTENDED state vs. what the element actually did. A pause
  // that fires while we still intend to play = an interruption (audio-focus loss, device
  // handoff, AudioContext suspend) → we recover it. A user/OS pause clears the intent
  // first, so it's respected.
  const intendedPlayingRef = useRef(false);
  // Set once a silent-output recovery swapped the element: never route the replacement through
  // a MediaElementSource again (that routing is what produced the silence).
  const mesDisabledRef = useRef(false);
  const silenceWatch = useRef({ flat: 0, lastT: -1, stuck: 0, recoveries: 0, healthy: 0 });
  const resumeRecoveryRef = useRef<{ tries: number; timer: any }>({ tries: 0, timer: null });
  // Invalidates asynchronous fallback work from an older play request. Without this guard, a
  // slow decode/error recovery could finish after a newer request and start a second source,
  // producing the progressively louder, recursive-sounding overlap listeners reported.
  const playbackRequestRef = useRef(0);

  useEffect(() => {
    audioRef.current = audioElement;
    // Keep audio element in the DOM so mobile browsers don't garbage-collect it
    if (!document.getElementById('__plajah_audio__')) {
      audioElement.id = '__plajah_audio__';
      audioElement.style.display = 'none';
      document.body.appendChild(audioElement);
    }
  }, [audioElement]);

  // Request wake lock while playing so the OS doesn't suspend the tab
  useEffect(() => {
    const acquireWakeLock = async () => {
      if (!('wakeLock' in navigator)) return;
      try {
        wakeLockRef.current = await (navigator as any).wakeLock.request('screen');
      } catch (_) {}
    };
    const releaseWakeLock = () => {
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
    // Re-acquire on visibility change (lock screen releases wake lock)
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isPlaying) {
        acquireWakeLock();
      }
    };
    if (isPlaying) {
      acquireWakeLock();
    } else {
      releaseWakeLock();
    }
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      releaseWakeLock();
    };
  }, [isPlaying]);

  // Backfill precomputed audio analysis (waveform peaks + beat grid) for the playing track.
  // Deferred + guarded so it never touches the playback hot path: it decodes on an OFFLINE
  // context (no effect on live output) and persists once per track, so the waveform + DJ decks
  // populate instantly on subsequent plays. Universal — covers older tracks with no analysis.
  useEffect(() => {
    const t = currentTrack;
    if (!t?.url || getCachedAnalysis(t)) return;
    // Never on a TV, and never in the native APK: computing this decodes the WHOLE track on an
    // offline AudioContext (CPU-heavy). On a phone that means the device runs hot — reported when
    // streaming from Audius, whose tracks never carry precomputed analysis, so every play here
    // triggered a full on-device decode (native Chora tracks skip it because their analysis is
    // cached at upload). The waveform falls back to its synthetic render on these surfaces; the DJ
    // decks (which need real peaks) do their own decode on demand. Biggest lever for cool, smooth
    // playback on TV + phone.
    // Phone browsers too: a 10 MB MP3 decodes to ~200 MB of transient heap, which is enough to get
    // the tab killed on a 4–6 GB phone.
    const plat = getPlatformInfo();
    if (plat.isTV || plat.isNative || plat.isMobile) return;
    let cancelled = false;
    const id = setTimeout(() => { if (!cancelled) getOrComputeAnalysis(t).catch(() => {}); }, 4000);
    return () => { cancelled = true; clearTimeout(id); };
  }, [currentTrack?.id]);

  const initAudioContext = useCallback(() => {
    if (!audioContextRef.current) {
      const AudioContextClass = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        const ctx = platformAudio.getContext();
        audioContextRef.current = ctx;
        // Auto-resume: the OS can suspend the context on a device change / audio-route
        // switch (headphones, Bluetooth) mid-song. Without this the audio goes silent
        // even though the element is "playing". Bring it back whenever we intend to play.
        ctx.addEventListener?.('statechange', () => {
          if (ctx.state === 'suspended' && intendedPlayingRef.current) ctx.resume().catch(() => {});
        });
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        // High-responsiveness tuning for desktop and mobile:
        // 0.62 provides sharp, immediate transient response on drum kicks and synth drops,
        // eliminating the sluggish 0.80 lag while maintaining smooth visual decay.
        analyser.smoothingTimeConstant = 0.62;
        // Expanded dynamic range (-85 dB to -15 dB) captures quiet nuances and prevents
        // saturation/flatness on modern mastered audio.
        analyser.minDecibels = -85;
        analyser.maxDecibels = -15;
        analyserRef.current = analyser;
        setAnalyserEpoch(e => e + 1); // re-publish the now-live analyser to consumers
        // DJ carry-over filter — starts transparent (lowpass wide open), so it's inert until
        // DJ mode or setDjFilter drives it. Sits first in the bypass path.
        const djFilter = ctx.createBiquadFilter();
        djFilter.type = 'lowpass';
        djFilter.frequency.value = 20000;
        djFilterRef.current = djFilter;
        // Chora Live Fun FX host
        if (!liveFxChainRef.current) {
          liveFxChainRef.current = new FxChainHost(ctx);
        }
        // Panner for Eclipsa spatial audio — only active when an Eclipsa track is playing
        const panner = ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = 1;
        panner.rolloffFactor = 1;
        panner.coneInnerAngle = 360;
        panner.coneOuterAngle = 0;
        panner.coneOuterGain = 0;
        panner.positionX.value = 0;
        panner.positionY.value = 0;
        panner.positionZ.value = -1;
        pannerRef.current = panner;
        // Gain nodes to route audio around the panner for non-Eclipsa files
        const bypassGain = ctx.createGain();
        bypassGain.gain.value = 1; // default: bypass active (transparent path)
        bypassGainRef.current = bypassGain;
        const pannerInputGain = ctx.createGain();
        pannerInputGain.gain.value = 0; // default: panner path muted
        pannerInputGainRef.current = pannerInputGain;
      }
    }
    // Always attempt to resume if called (usually in response to user interaction)
    if (audioContextRef.current?.state === 'suspended') {
      audioContextRef.current.resume();
    }
  }, []);

  // Shared audio engine accessor for DJ mode / FX: ensure the ONE context exists + is
  // resumed, and return it. Building deck/FX nodes on this (never a fresh AudioContext)
  // is what keeps DJ audio from getting stuck suspended.
  const getAudioContext = useCallback((): AudioContext | null => {
    initAudioContext();
    if (audioContextRef.current?.state === 'suspended') audioContextRef.current.resume().catch(() => {});
    return audioContextRef.current;
  }, [initAudioContext]);

  // Drive the carry-over filter on the streaming path (DJ convention: 0.5 = off/dry,
  // <0.5 = low-pass sweep, >0.5 = high-pass sweep). Persists after DJ mode closes.
  const setDjFilter = useCallback((value: number) => {
    const f = djFilterRef.current;
    const active = Math.abs(value - 0.5) > 0.02;
    if (f) {
      if (!active) { f.type = 'lowpass'; f.frequency.value = 20000; }
      else if (value < 0.5) { f.type = 'lowpass'; f.frequency.value = 180 + value * 2 * 3600; }
      else { f.type = 'highpass'; f.frequency.value = (value - 0.5) * 2 * 7200; }
    }
    setIsFxActive(active);
  }, []);

  // Chora Live Fun FX actions
  const toggleLiveFx = useCallback((type: 'lofi' | 'chipmunk' | 'radio' | 'boost') => {
    initAudioContext();
    setActiveLiveFx(prev => {
      if (prev === type) {
        activeLiveFxInstanceRef.current = null;
        setLiveFxParams({});
        liveFxChainRef.current?.setChain([]);
        return null;
      } else {
        const inst = newInstance(type);
        activeLiveFxInstanceRef.current = inst;
        setLiveFxParams(inst.params);
        liveFxChainRef.current?.setChain([inst]);
        return type;
      }
    });
  }, [initAudioContext]);

  const setLiveFxParam = useCallback((key: string, val: number) => {
    setLiveFxParams(prev => {
      const next = { ...prev, [key]: val };
      if (activeLiveFxInstanceRef.current) {
        activeLiveFxInstanceRef.current.params[key] = val;
        liveFxChainRef.current?.setChain([{ ...activeLiveFxInstanceRef.current }]);
      }
      return next;
    });
  }, []);

  const clearLiveFx = useCallback(() => {
    setActiveLiveFx(null);
    setLiveFxParams({});
    activeLiveFxInstanceRef.current = null;
    liveFxChainRef.current?.setChain([]);
  }, []);

  // Kill switch — return the track to its natural, dry state (no DJ FX, no Live Fun FX). Safe on all platforms.
  const resetAudioFx = useCallback(() => {
    const f = djFilterRef.current;
    if (f) { f.type = 'lowpass'; f.frequency.value = 20000; }
    setIsFxActive(false);
    clearLiveFx();
  }, [clearLiveFx]);

  // Recover from a spurious pause (interruption / device handoff) while we still intend
  // to play. Backs off and gives up after a handful of tries so a real, persistent
  // interruption (a phone call, headphones unplugged and left out) doesn't loop forever.
  const scheduleResumeRecovery = useCallback(() => {
    const rr = resumeRecoveryRef.current;
    if (rr.timer) return;
    if (stateRef.current.audioSource === 'VIDEO' || usingDecodeFallbackRef.current) return;
    // 6 tries capped at 2s spent the whole budget in ~7 seconds, so any outage longer than a
    // brief hiccup — a tunnel, a Wi-Fi handover, a laptop waking — left the track silently
    // stopped with nothing left to restart it. Longer ceiling, more attempts, and the 'online'
    // listener below re-arms this the moment connectivity actually returns.
    if (rr.tries >= 12) { rr.tries = 0; return; }
    const delay = Math.min(10000, 300 * (rr.tries + 1));
    rr.timer = setTimeout(() => {
      rr.timer = null;
      const audio = audioRef.current;
      if (!intendedPlayingRef.current || !audio || audio.ended) { rr.tries = 0; return; }
      if (!audio.paused) { rr.tries = 0; return; } // already recovered
      if (audioContextRef.current?.state === 'suspended') audioContextRef.current.resume().catch(() => {});
      rr.tries += 1;
      audio.play().then(() => { rr.tries = 0; }).catch(() => { scheduleResumeRecovery(); });
    }, delay);
  }, []);

  const connectAudioSource = useCallback((force = false) => {
    // Disable Web Audio API connections on PHONES to allow background playback
    // (mobile browsers block or suspend Web Audio in the background).
    //
    // A television is not a phone. This check used to be a bare UA regex, and an Android TV's
    // user agent contains "Android" — so every TV was treated as a phone, the analyser was never
    // connected, and nothing else fed it either. That is why Plajah Pixels visuals rendered on
    // the TV but never moved to the music: the FFT was all zeros. getPlatformInfo() already draws
    // this distinction correctly (isMobile there is `!isTV && …`), so use it rather than
    // re-deriving it from the UA and getting it wrong a second time.
    if (isPhoneNotTv() && !force) return;
    if (mesDisabledRef.current) return;

    const audio = audioRef.current;
    if (audioContextRef.current && analyserRef.current && !sourceRef.current) {
      try {
        const source = audioContextRef.current.createMediaElementSource(audio);
        // The DJ carry-over filter sits first in the (default) bypass path; transparent by
        // default so it changes nothing until driven. The spatial path is left untouched.
        const head: AudioNode = djFilterRef.current ?? source;
        if (djFilterRef.current) source.connect(djFilterRef.current);
        const liveFx = liveFxChainRef.current;
        let postFxNode: AudioNode = head;
        if (liveFx) {
          head.connect(liveFx.input);
          postFxNode = liveFx.output;
        }
        if (pannerRef.current && bypassGainRef.current && pannerInputGainRef.current) {
          // Dual-path graph — only the active path carries audio:
          // Bypass path (default): source → [djFilter] → [liveFx] → bypassGain → analyser → destination
          // Spatial path (Eclipsa): source → pannerInputGain → panner → analyser → destination
          postFxNode.connect(bypassGainRef.current);
          source.connect(pannerInputGainRef.current);
          bypassGainRef.current.connect(analyserRef.current);
          pannerInputGainRef.current.connect(pannerRef.current);
          pannerRef.current.connect(analyserRef.current);
        } else {
          postFxNode.connect(analyserRef.current);
        }
        analyserRef.current.connect(platformAudio.output('chora'));
        sourceRef.current = source;
      } catch (e) {
        console.warn('Audio Context source connection failed (likely already connected):', e);
      }
    }
  }, []);

  // Feed the analyser on MOBILE without breaking background playback. connectAudioSource() is a
  // no-op on mobile — routing the element through a MediaElementSource makes the OS suspend the
  // audio in the background — so the analyser is otherwise fed silence and every visualizer (the
  // Mix Pixels stage, the album FX Stage) sits frozen. This is a PASSIVE tap: captureStream()
  // mirrors the element's live output into a MediaStreamSource → analyser, WITHOUT connecting to
  // destination, so the element keeps playing to the system output natively (background-safe).
  // Best-effort and idempotent: unsupported (older iOS) or CORS-tainted media simply yields no tap
  // and the visuals degrade to their previous non-reactive state — never a regression, never audio
  // loss. Consumers should call this when they actually need reactivity (e.g. opening a Mix).
  const ensureAnalyserTap = useCallback((force = false) => {
    const onTv = getPlatformInfo().isTV;
    const isPhone = isPhoneNotTv();

    // If already routed or tapped, only proceed if forced (e.g. signal is flat/silent)
    if (!force && (sourceRef.current || tapSourceRef.current)) return;

    initAudioContext();
    const ctx = audioContextRef.current;
    const analyser = analyserRef.current;
    const audio = audioRef.current;
    if (!ctx || !analyser || !audio) return;

    // Desktop: first attempt connectAudioSource if not connected yet
    if (!isPhone && !sourceRef.current && !force) {
      connectAudioSource();
      if (sourceRef.current) return;
    }

    // Passive tap via captureStream (works on Desktop, Windows WebView2, and Mobile):
    // Mirrors audio PCM directly to the analyser, immune to CORS-induced silence.
    const capture: (() => MediaStream) | undefined =
      (audio as any).captureStream || (audio as any).mozCaptureStream;
    if (capture) {
      try {
        const stream = capture.call(audio) as MediaStream;
        if (stream && stream.getAudioTracks().length > 0) {
          if (tapSourceRef.current) {
            try { tapSourceRef.current.disconnect(); } catch (_) {}
            tapSourceRef.current = null;
          }
          const src = ctx.createMediaStreamSource(stream);
          src.connect(analyser); // tap → analyser ONLY; never → destination
          tapSourceRef.current = src;
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          return;
        }
      } catch (e) {
        console.warn('[Plajah Audio] analyser tap unavailable:', e);
      }
    }

    // Direct audio graph fallback. NEVER on a phone: routing the element through a
    // MediaElementSource mid-playback is what mutes Android tracks (CORS / platform-HLS silence,
    // suspended context in the background). Visuals degrade; audio must not.
    if (isPhone || mesDisabledRef.current) return;
    connectAudioSource(true);
  }, [initAudioContext, connectAudioSource]);

  // Global click listener to resume AudioContext (critical for mobile browsers)
  useEffect(() => {
    const handleGlobalInteraction = () => {
      if (audioContextRef.current?.state === 'suspended') {
        audioContextRef.current.resume();
      }
    };
    window.addEventListener('click', handleGlobalInteraction);
    window.addEventListener('touchstart', handleGlobalInteraction);
    return () => {
      window.removeEventListener('click', handleGlobalInteraction);
      window.removeEventListener('touchstart', handleGlobalInteraction);
    };
  }, []);

  // Continuous reactivity watchdog: when isPlaying is true, ensure AudioContext stays active
  // and ensureAnalyserTap / connectAudioSource stays connected with active live signal.
  useEffect(() => {
    if (!isPlaying) return;
    // A quiet passage reads as "flat" on the low bins, and re-tapping the element (captureStream +
    // a new MediaStreamSource) in the middle of a song is audible as a sudden processing change on
    // desktop. So a flat reading only re-taps when nothing is routed at all, and at most twice.
    let forcedTaps = 0;
    const checkInterval = setInterval(() => {
      const ctx = audioContextRef.current;
      if (ctx?.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      try {
        const an = analyserRef.current;
        const audio = audioRef.current;
        if (!sourceRef.current && !tapSourceRef.current) {
          ensureAnalyserTap();
        } else if (an && audio && !audio.paused && audio.currentTime > 0.4) {
          // Verify analyser has actual audio signal rather than flat zeros
          const testBuf = new Uint8Array(32);
          an.getByteFrequencyData(testBuf);
          let sum = 0;
          for (let i = 0; i < 32; i++) sum += testBuf[i];
          if (sum === 0 && !sourceRef.current && forcedTaps < 2) {
            // Signal is flat despite audio actively playing (e.g. CORS block or stale graph).
            // With a live MediaElementSource graph, flat just means quiet; the playback-health
            // watchdog below handles genuine silence.
            forcedTaps++;
            ensureAnalyserTap(true);
          }
        }
      } catch { /* ignore */ }
    }, 2000);
    return () => clearInterval(checkInterval);
  }, [isPlaying, ensureAnalyserTap]);

  // Playback-health watchdog (music only). Detects the two failure shapes behind "plays a song,
  // advances, then plays the next ones SILENTLY":
  //  (a) element reports playing but currentTime is frozen (decoder/stream wedge) -> reload at
  //      the same position (or kick hls.js);
  //  (b) clock advances but the Web-Audio graph carries nothing (MediaElementSource over a CORS-
  //      blocked / platform-HLS source, or a context the OS keeps suspended) -> resume the
  //      context, and if still flat, swap to a fresh un-routed element and never route again.
  useEffect(() => {
    if (!isPlaying || audioSource === 'VIDEO' || (audioSource === 'RADIO' && !stationPlay)) return;
    const w = silenceWatch.current;
    // Recoveries are PER TRACK. They used to live across the whole session, so four unrelated
    // hiccups hours apart ended in a spurious "giving up on this track, advancing" mid-song.
    w.flat = 0; w.lastT = -1; w.stuck = 0; w.recoveries = 0; w.healthy = 0;
    const watchedTrackId = stateRef.current.currentTrack?.id;
    const armedInstance = advanceGuardRef.current.current();
    const id = setInterval(() => {
      const audio = audioRef.current;
      if (!audio || audio.paused || audio.ended || !intendedPlayingRef.current || usingDecodeFallbackRef.current) { w.stuck = 0; w.flat = 0; return; }
      if (!stateRef.current.currentTrack) return;
      // The track changed under us (the effect is about to be torn down) — never act for the old one.
      if (stateRef.current.currentTrack.id !== watchedTrackId) return;
      const t = audio.currentTime;
      const title = stateRef.current.currentTrack.title;
      const advancing = Math.abs(t - w.lastT) >= 0.05;
      w.lastT = t;
      if (!advancing) {
        w.stuck++;
        // Never got going (still at the very start) vs frozen mid-song. A track that will not start
        // is escalated quickly — the listener is sitting in silence — a wedge mid-song after 4s, and
        // real buffering on a slow link gets 12s.
        const neverStarted = t < 0.5;
        const limit = neverStarted
          ? (w.recoveries === 0 ? 3 : w.recoveries === 1 ? 3 : 5)
          : (audio.readyState >= 3 ? 2 : 6);
        // No `!document.hidden` gate: this compares MEDIA time between ticks, so a throttled
        // background timer cannot fake a stall — only audio that truly did not move can. With the
        // screen off is exactly when a dropped segment/track fetch must be recovered.
        if (w.stuck >= limit) {
          w.stuck = 0; w.recoveries++;
          console.warn(`[Plajah Audio] watchdog: "${title}" ${neverStarted ? 'not starting' : `frozen at ${t.toFixed(1)}s`} (readyState ${audio.readyState}); recovery #${w.recoveries}`);
          if (audioContextRef.current?.state === 'suspended') audioContextRef.current.resume().catch(() => {});
          // Escalation, ONE track at most:
          //   1. kick the loader   2. (HLS) abandon the transcode for the original file / reload
          //   3. nothing worked -> skip a single track with a visible notice (chain-limited, so a
          //      dead network pauses instead of running through the queue).
          if (w.recoveries >= 3) {
            console.warn('[Plajah Audio] watchdog: giving up on this track');
            w.recoveries = 0;
            showPlayerToast(`Couldn't load "${title}". Skipping to the next track.`);
            requestAdvance('stream-failed', armedInstance);
            return;
          }
          try {
            if (hlsRef.current && !neverStarted && audio.readyState < 3 && navigator.onLine !== false) {
              // Mid-song HLS underrun: hls.js is still fetching on a slow link. Nudge the loader
              // only — recoverMediaError() would flush the buffer we are waiting to fill, and
              // bailing to the original file swaps a 256k stream for a multi-megabit master on
              // the very connection that just failed to keep up. Don't spend the escalation
              // budget either; hls.js's own error handler decides when the stream is dead.
              w.recoveries--;
              hlsRef.current.startLoad();
            } else if (hlsRef.current && w.recoveries === 1) {
              hlsRef.current.startLoad();
              if (!neverStarted) hlsRef.current.recoverMediaError();
            } else if (hlsRef.current && bailHlsRef.current) {
              bailHlsRef.current();                       // fall back to the track's original URL
            } else {
              const at = t; audio.load(); audio.addEventListener('loadedmetadata', () => { try { if (at > 0.5) audio.currentTime = at; } catch { /* */ } }, { once: true });
            }
            audio.play().catch(() => {});
          } catch { /* */ }
        }
        return;
      }
      w.stuck = 0;
      // Genuinely advancing for ~10s: the failure budget for this track is fresh again.
      if (++w.healthy >= 5) { w.healthy = 0; w.recoveries = 0; }
      // (b) routed through Web Audio but the analyser sees nothing while time advances
      const an = analyserRef.current;
      if (!sourceRef.current || !an || hlsRef.current || t < 3) { w.flat = 0; return; }
      const ctx = audioContextRef.current;
      if (ctx && ctx.state !== 'running') { ctx.resume().catch(() => {}); w.flat = 0; return; }
      const buf = new Uint8Array(an.frequencyBinCount);
      an.getByteFrequencyData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i];
      if (sum > 0) { w.flat = 0; return; }
      if (++w.flat < 4) return; // ~8s of flat output
      w.flat = 0;
      console.warn(`[Plajah Audio] watchdog: "${title}" advancing but Web Audio output is silent; dropping MediaElementSource routing`);
      mesDisabledRef.current = true;
      const old = audio;
      const fresh = new Audio();
      fresh.volume = old.volume;
      try { fresh.playbackRate = playbackRateRef.current || 1; } catch { /* */ }
      if (old.crossOrigin) fresh.crossOrigin = old.crossOrigin;
      fresh.src = old.currentSrc || old.src;
      fresh.addEventListener('loadedmetadata', () => { try { fresh.currentTime = t; } catch { /* */ } }, { once: true });
      try { old.pause(); old.removeAttribute('src'); old.load(); } catch { /* */ }
      sourceRef.current = null;
      audioRef.current = fresh;
      setAudioElement(fresh);
      fresh.play().catch(() => {});
    }, 2000);
    return () => clearInterval(id);
  }, [isPlaying, audioSource, stationPlay, currentTrack?.id]);

  useEffect(() => {
    stateRef.current = { repeatMode, isShuffle, currentAlbum, currentTrack, currentVideo, isPlaying, audioSource, currentTime, ytPlayer: ytPlayerRef.current };
  }, [repeatMode, isShuffle, currentAlbum, currentTrack, currentVideo, isPlaying, audioSource, currentTime]);

  // ── Next-track selection (shuffle / repeat aware) ──────────────────────────
  // Pre-selects the upcoming track so both auto-advance AND the UI (green glow)
  // agree on what plays next — even in shuffle, the "next" is stable, not re-rolled.
  const pickNextId = React.useCallback((): string | null => {
    const st = stateRef.current;
    const album = st.currentAlbum, cur = st.currentTrack;
    if (!album || !cur || !album.tracks?.length) return null;
    const tracks = album.tracks;
    if (st.repeatMode === 'ONE') return cur.id;
    // While actively advancing through the cross-catalog radio queue, each track plays once
    // before stepping to the next recommended item (native Chora or Audius) in radioQueueRef.
    if (radioActivePlayRef.current) return null;
    if (st.isShuffle) {
      let order = shuffleOrderRef.current;
      if (order.indexOf(cur.id) === -1) {
        const rest = tracks.map(t => t.id).filter(id => id !== cur.id);
        for (let k = rest.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [rest[k], rest[j]] = [rest[j], rest[k]]; }
        order = shuffleOrderRef.current = [cur.id, ...rest];
      }
      const i = order.indexOf(cur.id);
      if (i !== -1 && i < order.length - 1) return order[i + 1];
      // Exhausted the bag → reshuffle the rest (never repeat current back-to-back).
      const rest = tracks.map(t => t.id).filter(id => id !== cur.id);
      if (!rest.length) return st.repeatMode === 'ALL' ? cur.id : null;
      for (let k = rest.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [rest[k], rest[j]] = [rest[j], rest[k]]; }
      shuffleOrderRef.current = [cur.id, ...rest];
      return rest[0];
    }
    const idx = tracks.findIndex(t => t.id === cur.id);
    if (idx !== -1 && idx < tracks.length - 1) return tracks[idx + 1].id;
    if (st.repeatMode === 'ALL') return tracks[0].id;
    return null;
  }, []);

  // Refresh the exposed nextTrackId whenever the pick could change.
  useEffect(() => {
    if (!isShuffle) shuffleOrderRef.current = [];
    setNextTrackId(pickNextId());
  }, [currentTrack?.id, currentAlbum?.id, repeatMode, isShuffle, pickNextId]);

  const syncUpNextFromQueue = React.useCallback(() => {
    const f = radioQueueRef.current[0];
    setUpNext(f ? {
      title: f.track.title,
      artist: f.track.artist || f.album.artist || '',
      cover: f.track.albumCover || f.album.coverImage,
      native: f.native,
    } : null);
  }, []);

  // ── Radio: prefetch a native-first "up next" queue as an album nears its end, so the
  //    hand-off is seamless. Also record what's been heard (to avoid repeats). ──
  const fillRadio = React.useCallback(async (opts?: { append?: boolean }): Promise<UpNextItem[]> => {
    if (radioFillingRef.current || !autoRadioRef.current) return radioQueueRef.current;
    const st = stateRef.current;
    if (st.audioSource === 'VIDEO' || !st.currentTrack) return radioQueueRef.current;
    if (!opts?.append && radioQueueRef.current.length > 0) {
      syncUpNextFromQueue();
      return radioQueueRef.current;
    }
    radioFillingRef.current = true;
    try {
      const exclude = new Set<string>(sessionPlayedRef.current);
      for (const existing of radioQueueRef.current) exclude.add(existing.track.id);
      const q = await buildRadioQueue(st.currentTrack, st.currentAlbum, exclude, { limit: 20 });
      if (opts?.append && radioQueueRef.current.length > 0) {
        const seen = new Set(radioQueueRef.current.map(x => x.track.id));
        for (const item of q) {
          if (!seen.has(item.track.id)) {
            seen.add(item.track.id);
            radioQueueRef.current.push(item);
          }
        }
      } else {
        radioQueueRef.current = q;
      }
      syncUpNextFromQueue();
      return radioQueueRef.current;
    } catch {
      /* radio is best-effort — playback just stops as before */
      return radioQueueRef.current;
    } finally {
      radioFillingRef.current = false;
    }
  }, [syncUpNextFromQueue]);

  // Record plays + prefetch/maintain radio when the current track is the album's last (or during radio playback).
  useEffect(() => {
    if (currentTrack?.id) sessionPlayedRef.current.add(currentTrack.id);
    if (autoRadio && currentTrack && audioSource !== 'VIDEO' && !isAudiobookMedia(currentAlbum, currentTrack) && pickNextId() === null) {
      if (radioQueueRef.current.length > 0) {
        syncUpNextFromQueue();
        if (radioQueueRef.current.length < 4) {
          fillRadio({ append: true });
        }
      } else {
        fillRadio();
      }
    } else {
      setUpNext(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrack?.id, currentAlbum?.id, repeatMode, autoRadio]);

  const setYtPlayer = useCallback((player: any | null) => {
    ytPlayerRef.current = player;
    stateRef.current.ytPlayer = player;
  }, []);

  const pause = useCallback(() => {
    // Explicit user/OS pause — clear intent FIRST so the pause event isn't treated as an
    // interruption and auto-recovered.
    intendedPlayingRef.current = false;
    if (resumeRecoveryRef.current.timer) { clearTimeout(resumeRecoveryRef.current.timer); resumeRecoveryRef.current.timer = null; }
    if (stateRef.current.audioSource === 'VIDEO') {
      if (ytPlayerRef.current && typeof ytPlayerRef.current.pauseVideo === 'function') {
        ytPlayerRef.current.pauseVideo();
      } else if (videoRef.current) {
        videoRef.current.pause();
      }
    } else if (usingDecodeFallbackRef.current && decodedPlayerRef.current) {
      decodedPlayerRef.current.pause();
    } else {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  }, []);

  const resume = useCallback(() => {
    initAudioContext();
    intendedPlayingRef.current = true;
    resumeRecoveryRef.current.tries = 0;
    const audio = audioRef.current;
    if (audioContextRef.current?.state === 'suspended') audioContextRef.current.resume();
    if (stateRef.current.audioSource === 'VIDEO') {
      if (ytPlayerRef.current && typeof ytPlayerRef.current.playVideo === 'function') {
        ytPlayerRef.current.playVideo();
        setIsPlaying(true);
      } else if (videoRef.current && videoRef.current.isConnected && videoRef.current.src) {
        videoRef.current.play().catch(e => {
          if (e.name === 'AbortError' || e.message?.includes('interrupted')) return;
          console.error("Video resume failed:", e);
        });
        setIsPlaying(true);
      }
    } else if (usingDecodeFallbackRef.current && decodedPlayerRef.current) {
      decodedPlayerRef.current.play().then(() => setIsPlaying(true)).catch(e => console.error("Decode fallback resume failed:", e));
    } else {
      audio.play().catch(e => {
        if (e.name === 'AbortError' || e.message?.includes('interrupted')) return;
        console.error("Audio resume failed:", e);
      });
      setIsPlaying(true);
      connectAudioSource();
    }
  }, [initAudioContext, connectAudioSource]);

  const setVideoElement = React.useCallback((el: HTMLVideoElement | null) => {
    videoRef.current = el;
  }, []);

  const fadeOutAudio = React.useCallback(async () => {
    const audio = audioRef.current;
    if (!audio || audio.paused) return;
    const startVolume = audio.volume;
    const steps = 10;
    for (let i = 0; i <= steps; i += 1) {
      audio.volume = startVolume * (1 - i / steps);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    audio.pause();
    audio.volume = startVolume;
  }, []);

  // Prewarm the NEXT track's bytes into a blob near the end of the current one, so the hand-off is
  // instant. Bounded (skips >60MB originals — those are what the transcode pipeline fixes) and
  // connection-aware (skips Save-Data / 2G) so it never starves the playing stream. Self-dedupes, so
  // it's safe to call every animation frame in the last few seconds.
  const warmNextTrack = React.useCallback(async () => {
    const st = stateRef.current;
    if (st.audioSource !== 'LIBRARY' || !st.currentAlbum || !st.currentTrack) return;
    if (typeof navigator === 'undefined' || navigator.onLine === false) return;
    // The current track is streaming via hls.js (MSE), which is still fetching segments right up to
    // the end. A parallel multi-MB fetch of the next ORIGINAL competes with those segment requests
    // and stalls the current song's tail — exactly the "drops out going into the next track" report.
    // hls.js hands the next transcoded track off gaplessly on its own; for a not-yet-transcoded next
    // track a brief cold-start gap is a lesser evil than starving the stream we're still playing.
    if (hlsRef.current) return;
    const conn: any = (navigator as any).connection;
    if (conn && (conn.saveData || /(^|-)2g/.test(conn.effectiveType || ''))) return; // don't burn a metered/slow link
    const tracks = st.currentAlbum.tracks;
    const idx = tracks.findIndex(t => t.id === st.currentTrack!.id);
    let nextTrack: Track | null = null;
    if (!radioActivePlayRef.current) {
      if (idx !== -1 && idx < tracks.length - 1) nextTrack = tracks[idx + 1];
      else if (st.repeatMode === 'ALL' && tracks.length) nextTrack = tracks[0];
    }
    if (!nextTrack && autoRadioRef.current && radioQueueRef.current[0]?.track) {
      nextTrack = radioQueueRef.current[0].track;
    }
    if (!nextTrack?.url) return;
    // If the next track has a ready transcoded stream, hls.js/native HLS buffers it ahead on its own —
    // no need to prewarm the (unused) original file.
    if (pickStreamUrl(peekTrackStream(nextTrack.id), getAudioQuality())) return;   // a usable stream (not merely 'ready' on a shell that can't reach it)
    const nextUrl = nextTrack.url;
    if (prewarmRef.current?.url === nextUrl || warmingRef.current?.url === nextUrl) return; // already warm/warming
    // This is called from the animation-frame tick (~16x/s) for the last 20s. Without a memory of
    // "tried, skipped/failed", every early return below (huge original, HEAD blocked, 4xx) cleared
    // the in-flight marker and the NEXT frame fired the same HEAD request again — a few hundred
    // requests in 20s competing with the stream that is still playing. Remember the outcome.
    const warmAttempt = warmAttemptRef.current;
    if (warmAttempt.url === nextUrl && Date.now() - warmAttempt.at < 60_000) return;
    // Only warm when the CURRENT track is comfortably buffered: if the playing stream has not got a
    // healthy runway yet, a parallel download is exactly what would starve it.
    const cur = audioRef.current;
    try {
      if (cur && cur.readyState >= 1 && isFinite(cur.duration)) {
        const b = cur.buffered; let runway = 0;
        for (let i = 0; i < b.length; i++) if (b.start(i) <= cur.currentTime + 0.5 && b.end(i) >= cur.currentTime) runway = b.end(i) - cur.currentTime;
        const remaining = cur.duration - cur.currentTime;
        if (runway < Math.min(8, remaining - 0.5)) return;     // not yet buffered ahead — try again next frame
      }
    } catch { /* buffered ranges unavailable — fall through */ }
    discardPrewarm();
    warmAttemptRef.current = { url: nextUrl, at: Date.now() };
    const ctrl = new AbortController();
    warmingRef.current = { url: nextUrl, ctrl }; // synchronous re-entry guard (set before any await)
    // A phone on a cellular link gets a much smaller ceiling than a desktop on Wi-Fi.
    const maxBytes = (isPhoneNotTv() ? 25 : 60) * 1024 * 1024;
    try {
      // Already downloaded for offline → use that blob directly, no network.
      const cached = await getCachedMedia(nextUrl).catch(() => null);
      if (cached) { prewarmRef.current = { url: nextUrl, blob: cached }; return; }
      // Skip huge originals (hi-res WAV) — warming them would starve the stream + blow memory.
      let bytes = 0;
      try { const head = await fetch(nextUrl, { method: 'HEAD', signal: ctrl.signal, priority: 'low' } as RequestInit); bytes = parseInt(head.headers.get('content-length') || '0', 10) || 0; } catch { /* HEAD may be blocked */ }
      if (bytes > maxBytes) return;
      // Unknown size (HEAD blocked) on a phone: don't gamble a full-file download.
      if (!bytes && isPhoneNotTv()) return;
      const res = await fetch(nextUrl, { signal: ctrl.signal, priority: 'low' } as RequestInit);
      if (!res.ok || ctrl.signal.aborted) return;
      const blob = await res.blob();
      if (ctrl.signal.aborted) return;
      prewarmRef.current = { url: nextUrl, blob: URL.createObjectURL(blob) };
    } catch { /* aborted or failed — the cold path still works */ }
    finally { if (warmingRef.current?.ctrl === ctrl) warmingRef.current = null; }
  }, []);

  const playTrack = React.useCallback(async (track: Track, album: Album | null, source: 'LIBRARY' | 'RADIO' | 'VIDEO', startAt?: number, forceReload?: boolean) => {
    const playbackRequest = ++playbackRequestRef.current;
    // New track instance: re-arms the advance guard (one advance per instance) and drops any
    // signal that was armed for the previous track.
    advanceGuardRef.current.begin();
    trackStartedAtRef.current = Date.now();
    bailHlsRef.current = null;
    let audio = audioRef.current;
    const isNewTrack = forceReload || stateRef.current.currentTrack?.id !== track.id || stateRef.current.audioSource === 'VIDEO';

    if (switchingToRadioTrackRef.current) {
      switchingToRadioTrackRef.current = false;
      radioActivePlayRef.current = true;
    } else {
      const changedAlbum = stateRef.current.currentAlbum?.id !== album?.id;
      if (radioActivePlayRef.current || changedAlbum) {
        radioQueueRef.current = [];
      }
      radioActivePlayRef.current = false;
    }

    initAudioContext();
    intendedPlayingRef.current = true;
    resumeRecoveryRef.current.tries = 0;

    stateRef.current.currentTrack = track;
    stateRef.current.currentAlbum = album;
    stateRef.current.audioSource = source;
    stateRef.current.isPlaying = true;

    if (isNewTrack) {
      setSpatialAudioEnabled(!!track.isEclipsa);
      // Detect Atmos: explicit flag on track, or URL pattern suggests EC-3
      const trackIsAtmos = !!(track.isAtmos || isLikelyAtmosUrl(track.url ?? ''));
      setIsAtmosActive(trackIsAtmos && dolbySupport.atmos);
    }

    if (source !== 'VIDEO') {
      // Tear down any previous decode fallback player
      if (decodedPlayerRef.current) {
        try { decodedPlayerRef.current.stop(); } catch (_) {}
        decodedPlayerRef.current = null;
        usingDecodeFallbackRef.current = false;
      }

      // A song saved from Pulse 8.3 has no audio file: it plays from its project, printed at full
      // quality as it plays (services/pulse/savedSongs.ts SavedSongPlayer). It rides the same slot as
      // the decode fallback, so pause, resume, seek and stop already reach it.
      const pulseSong = (track as any).pulseSong;
      if (isNewTrack && !track.url && pulseSong?.ticket) {
        audio.pause();
        setCurrentTrack(track); setCurrentAlbum(album); setCurrentVideo(null); setAudioSource(source);
        setIsPlaying(false); setCurrentTime(0);
        const ctx = audioContextRef.current;
        if (!ctx) return;
        try {
          const { openSavedPulseSong } = await import('../services/pulse/savedSongs');
          const player = await openSavedPulseSong(pulseSong, track.title, ctx, analyserRef.current ?? ctx.destination);
          if (playbackRequest !== playbackRequestRef.current) { player.stop(); return; }
          decodedPlayerRef.current = player;
          usingDecodeFallbackRef.current = true;
          setDuration(player.duration);
          player.onEnded(() => {
            setIsPlaying(false);
            if (stateRef.current.repeatMode === 'ONE') player.play(0).then(() => setIsPlaying(true)).catch(() => {});
            else setTimeout(() => { requestAdvance('ended'); }, 0);
          });
          updateMediaMetadata(track, album);
          await player.play(startAt && startAt > 0 ? startAt : 0);
          if (playbackRequest !== playbackRequestRef.current || decodedPlayerRef.current !== player || !intendedPlayingRef.current) return;
          setIsPlaying(true);
          setSessionPlaybackState('playing');
        } catch (e) {
          console.error(`[Plajah Audio] Could not play the saved Pulse song "${track.title}":`, e);
          setIsPlaying(false);
        }
        return;
      }

      if (isNewTrack) {
        // Catch missing/empty URLs immediately — never assign '' to audio.src
        if (!track.url) {
          console.error(`[Plajah Audio] Track "${track.title}" has no URL. Nothing to play.`);
          diagnoseAudioUrl('').catch(() => {});
          setCurrentTrack(track); setCurrentAlbum(album); setAudioSource(source);
          setIsPlaying(false);
          return;
        }

        const isExternal = track.url.startsWith('http') && !track.url.includes(window.location.host);
        // Prefer a READY transcoded stream (AAC HLS / progressive / FLAC) over the original when
        // online — the fix for the stutter. Falls back to track.url for anything not yet transcoded,
        // so this is dormant + safe until the pipeline has produced streams. Synchronous cache peek
        // keeps the first play inside the autoplay gesture.
        const stream = (typeof navigator === 'undefined' || navigator.onLine !== false) ? peekTrackStream(track.id) : null;
        const streamPick = pickStreamUrl(stream, getAudioQuality());
        // Always tear down a prior hls.js instance when the track changes.
        if (hlsRef.current) { try { hlsRef.current.destroy(); } catch { /* */ } hlsRef.current = null; }
        try {
          revokePlaybackBlob();
          if (streamPick) {
            discardPrewarm();
            audio.crossOrigin = 'anonymous'; // served with permissive CORS
            if (streamPick.isHls) {
              // Prefer hls.js (MSE) wherever it exists. Android WebView/Chrome answer canPlayType('maybe')
              // and then play HLS through the PLATFORM MediaPlayer, which Web Audio cannot tap: a
              // MediaElementSource on such an element outputs SILENCE (transcoded tracks mute while
              // untranscoded WAV tracks sound fine -> 'audio comes back 2-3 songs later'). Native
              // HLS is now only for engines without MSE (iOS Safari).
              if (!Hls.isSupported() && audio.canPlayType('application/vnd.apple.mpegurl')) {
                if (audio.src !== streamPick.url) audio.src = streamPick.url;   // native HLS (Safari/iOS)
              } else if (Hls.isSupported()) {
                audio.removeAttribute('src');
                // Buffer generously so a brief congestion/roam blip is ridden out of the buffer
                // instead of surfacing as a stall: two minutes of 256k AAC is under 4 MB, and on a
                // phone moving between cells that headroom is the difference between a seamless
                // song and a dropout. backBufferLength keeps a little behind us for instant
                // scrub-back without re-fetching.
                const hls = new Hls({ maxBufferLength: 120, maxMaxBufferLength: 180, backBufferLength: 30, enableWorker: true });
                // A "fatal" hls.js error is usually NOT terminal. A dropped segment request or a
                // buffer-append hiccup — a lift, a Wi-Fi roam, a moment of congestion — arrives
                // here as fatal, and tearing the player down on the first one is why music
                // stopped mid-song at random. Try what hls.js is built to recover from first,
                // and only fall back to the original master once recovery is genuinely spent.
                let netRetries = 0, mediaRetries = 0;
                let everBuffered = false;   // has this stream delivered even ONE segment yet?
                const bailToOriginal = (): boolean => {
                  // Only ever act for the stream that is still the live one — a late timer/handler
                  // from a previous track's hls.js must not hijack the track playing now.
                  if (hlsRef.current !== hls || playbackRequest !== playbackRequestRef.current) return false;
                  try { hls.destroy(); } catch { /* */ }
                  hlsRef.current = null;
                  bailHlsRef.current = null;
                  const at = audio.currentTime || 0;
                  try {
                    audio.src = track.url!;
                    // Resume where the stream died rather than restarting the song.
                    const seek = () => { try { if (at > 0.5) audio.currentTime = at; } catch { /* */ } audio.removeEventListener('loadedmetadata', seek); };
                    audio.addEventListener('loadedmetadata', seek);
                    audio.play().catch(() => {});
                  } catch { /* */ }
                  return true;
                };
                bailHlsRef.current = bailToOriginal;
                // A successful segment means the connection is healthy again — clear the retry
                // budget so INDEPENDENT blips spread across a long track don't accumulate into a
                // bail-to-WAV. (Without this, six lifetime blips killed the stream on track 8.)
                hls.on(Hls.Events.FRAG_BUFFERED, () => { netRetries = 0; mediaRetries = 0; everBuffered = true; });
                hls.on(Hls.Events.ERROR, (_evt, data) => {
                  if (!data?.fatal) return;
                  // A stream that has never delivered a single segment is not "a blip on a healthy
                  // connection" — the manifest/first segment itself can't be fetched (wrong origin,
                  // 404, blocked). Retrying that for ~10s of silence helps nobody: one quick retry,
                  // then straight to the track's original file.
                  if (!everBuffered && data.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries >= 1) {
                    bailToOriginal();
                    return;
                  }
                  // Once the stream HAS delivered, a network error means the connection is struggling,
                  // not that the stream is bad. Bailing to the original master then is the worst
                  // move available — it's a WAV/FLAC at several times the bitrate, so a weak link
                  // that hiccuped on 256k AAC goes choppy and then drops out entirely. Keep
                  // retrying the stream (FRAG_BUFFERED resets the budget when it recovers).
                  if (data.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < (everBuffered ? 30 : 6)) {
                    netRetries++;
                    // Back OFF before resuming (mirrors the live-stream path): a network that just
                    // dropped a segment needs a beat, and hammering startLoad() in a tight loop
                    // burns the retry budget in one blip and drops us to the WAV. hls.js stays
                    // alive across this — the buffer keeps playing while we wait.
                    setTimeout(() => { try { hls.startLoad(); } catch { /* */ } }, Math.min(4000, 500 * netRetries));
                    return;
                  }
                  if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRetries < 2) {
                    mediaRetries++;
                    try {
                      // First a plain recover; a second failure usually means a codec swap is needed.
                      if (mediaRetries === 1) hls.recoverMediaError();
                      else { hls.swapAudioCodec(); hls.recoverMediaError(); }
                      return;
                    } catch { /* fall through to bail */ }
                  }
                  bailToOriginal();
                });
                hls.loadSource(streamPick.url);
                hls.attachMedia(audio);
                hlsRef.current = hls;
              } else if (audio.src !== streamPick.url) { audio.src = streamPick.url; }
            } else if (audio.src !== streamPick.url) {
              audio.src = streamPick.url; // progressive low/flac rendition
            }
          } else if (/\.m3u8(\?|$)/i.test(track.url)) {
            // ── raw HLS source (live radio stations, external streams) ──
            // Same treatment the transcode pipeline gets, for URLs that arrive already-HLS.
            // NOTE: canPlayType('application/vnd.apple.mpegurl') is NOT a reliable native-HLS
            // test — Chromium answers "maybe" and then fails with DEMUXER_ERROR_COULD_NOT_PARSE.
            // So try hls.js FIRST wherever it's supported, and only fall back to a native src.
            discardPrewarm();
            audio.crossOrigin = 'anonymous';
            if (Hls.isSupported()) {
              audio.removeAttribute('src');
              const hls = new Hls({ maxBufferLength: 30, enableWorker: true });
              // Same reasoning as the transcoded path above, but a live stream has no original
              // file to fall back to — recovery is the only option, so it retries harder and
              // keeps trying on network errors rather than giving the listener silence.
              let liveNet = 0, liveMedia = 0;
              hls.on(Hls.Events.ERROR, (_evt, data) => {
                if (!data?.fatal) return;
                if (data.type === Hls.ErrorTypes.NETWORK_ERROR && liveNet < 6) {
                  liveNet++;
                  // Back off a little — a station that dropped out needs a moment, and hammering
                  // startLoad() in a tight loop just burns battery on a phone or a TV.
                  setTimeout(() => { try { hls.startLoad(); } catch { /* */ } }, Math.min(4000, 400 * liveNet));
                  return;
                }
                if (data.type === Hls.ErrorTypes.MEDIA_ERROR && liveMedia < 2) {
                  liveMedia++;
                  try {
                    if (liveMedia === 1) hls.recoverMediaError();
                    else { hls.swapAudioCodec(); hls.recoverMediaError(); }
                    return;
                  } catch { /* fall through */ }
                }
                try { hls.destroy(); } catch { /* */ }
                hlsRef.current = null;
              });
              hls.loadSource(track.url);
              hls.attachMedia(audio);
              hlsRef.current = hls;
            } else if (audio.src !== track.url) {
              audio.src = track.url;   // Safari/iOS play HLS natively
            }
          } else {
            // ── original-file path (no transcode yet) ──
            if (isExternal) audio.crossOrigin = 'anonymous'; else audio.removeAttribute('crossorigin');
            let playbackUrl = track.url;
            // Gapless: if we prewarmed exactly this track, play the ready blob instantly (no cold fetch).
            if (prewarmRef.current?.url === track.url) {
              playbackBlobRef.current = prewarmRef.current.blob;
              playbackUrl = prewarmRef.current.blob;
              prewarmRef.current = null;
            } else {
              discardPrewarm();
              if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                try { const cached = await getCachedMedia(track.url); if (cached) { playbackBlobRef.current = cached; playbackUrl = cached; } }
                catch { /* fall back to network URL */ }
              }
            }
            if (audio.src !== playbackUrl) {
              audio.src = playbackUrl;
              // DO NOT call audio.load() — breaks iOS background sequential playback
            }
          }
        } catch (e) {
          console.error("Audio src assignment failed:", e);
        }

        // Audiobook resume position: if not explicitly supplied, check localStorage bookmark
        let targetStart = startAt;
        if ((!targetStart || targetStart <= 1) && isAudiobookMedia(album, track)) {
          try {
            const saved = localStorage.getItem(`plajah_book_pos_${album?.id}_${track.id}`) ||
                          localStorage.getItem(`plajah_book_pos_${track.id}`);
            if (saved) {
              const num = parseFloat(saved);
              if (num > 5) targetStart = num;
            }
          } catch { /* best-effort */ }
        }

        // Resume: seek to the requested start position once metadata is available.
        if (targetStart && targetStart > 1) {
          const applySeek = () => { try { audio.currentTime = targetStart!; } catch { /* */ } };
          if (audio.readyState >= 1) applySeek();
          else audio.addEventListener('loadedmetadata', applySeek, { once: true });
        }
      }

      /**
       * Fallback: fetch + AudioContext.decodeAudioData for formats the
       * <audio> element can't handle (24/32-bit WAV, AIFF, ALAC, etc.)
       */
      const tryDecodeFallback = async (url: string) => {
        if (playbackRequest !== playbackRequestRef.current) return;
        const ctx = audioContextRef.current;
        if (!ctx) return;
        // Prefer an already-resolved offline blob so decode-fallback formats play offline too.
        if (playbackBlobRef.current) url = playbackBlobRef.current;
        else {
          try { const cached = await getCachedMedia(track.url); if (cached) { playbackBlobRef.current = cached; url = cached; } } catch { /* */ }
        }
        console.warn(`[Plajah Audio] Attempting AudioContext.decodeAudioData() fallback for "${track.title}"`);
        try {
          const destination = analyserRef.current ?? ctx.destination;
          const player = await createDecodeAudioPlayer(url, ctx, destination);
          if (playbackRequest !== playbackRequestRef.current) {
            try { player.stop(); } catch { /* stale request never becomes audible */ }
            return;
          }
          if (decodedPlayerRef.current && decodedPlayerRef.current !== player) {
            try { decodedPlayerRef.current.stop(); } catch { /* */ }
          }
          decodedPlayerRef.current = player;
          usingDecodeFallbackRef.current = true;
          player.onEnded(() => {
            setIsPlaying(false);
            // Auto-advance through the SAME radio-aware next() (in-album → cross-catalog radio),
            // so the decode-fallback path doesn't dead-end at the album's last track.
            if (stateRef.current.repeatMode === 'ONE') {
              player.play(0).catch(() => {});
            } else {
              setTimeout(() => { requestAdvance('ended'); }, 0);
            }
          });
          if (playbackRequest !== playbackRequestRef.current) return;
          await player.play(0);
          setIsPlaying(true);
          console.info(`[Plajah Audio] Decode fallback playing "${track.title}" (${player.duration.toFixed(1)}s)`);
        } catch (decodeErr) {
          console.error(`[Plajah Audio] Decode fallback also failed for "${track.title}":`, decodeErr);
          diagnoseAudioUrl(url).catch(() => {});
        }
      };

      const attemptPlay = () => {
        // Resume AudioContext first so it doesn't silently swallow playback
        const ctx = audioContextRef.current;
        const doPlay = () => {
          try {
            if (playbackRateRef.current && playbackRateRef.current !== 1.0) {
              audio.playbackRate = playbackRateRef.current;
            }
          } catch { /* */ }
          const playPromise = audio.play();
          if (playPromise !== undefined) {
            playPromise.catch(async (e) => {
              if (e.name === 'AbortError' || e.message?.includes('interrupted')) return;
              if (playbackRequest !== playbackRequestRef.current) return;
              console.error('[Plajah Audio] Native play failed:', e.name, e.message, 'URL:', track.url);

              // Run diagnostics to explain the failure
              diagnoseAudioUrl(track.url || '').catch(() => {});

              // Tier 2: try AudioContext.decodeAudioData (handles 24-bit WAV, AIFF, etc.).
              // NOT on a TV: decoding a whole master is ~250 MB of live heap on a 2 GB box, which
              // OOM-evicts the very decoder we are trying to feed. A TV goes straight to a fresh,
              // bare element — the path that plays smoothly there.
              if (track.url && !getPlatformInfo().isTV) {
                await tryDecodeFallback(track.url);
                return;
              }

              // Tier 3: fresh <audio> element without Web Audio wrapping (strips CORS/context lock)
              if (sourceRef.current) {
                try { sourceRef.current.disconnect(); } catch (_) {}
                sourceRef.current = null;
              }
              const newAud = new Audio();
              newAud.volume = audio.volume;
              newAud.src = track.url || '';
              try { newAud.playbackRate = playbackRateRef.current; } catch { /* */ }
              if (playbackRequest !== playbackRequestRef.current) return;
              try { audio.pause(); audio.removeAttribute('src'); } catch { /* */ }
              audioRef.current = newAud;
              setAudioElement(newAud);
              newAud.play().catch(pErr => {
                if (pErr.name === 'AbortError' || pErr.message?.includes('interrupted')) return;
                console.error("[Plajah Audio] All playback attempts failed:", pErr.message || pErr);
              });
            });
          }
        };

        if (ctx && ctx.state === 'suspended') {
          ctx.resume().then(doPlay).catch(doPlay);
        } else {
          doPlay();
        }
      };

      // Also attach onerror for cases where the element loads but errors out
      audio.onerror = async () => {
        if (!track.url) return;
        const err = audio.error;
        console.error(`[Plajah Audio] HTMLAudioElement error for "${track.title}": code=${err?.code} msg=${err?.message}`);
        // Offline safety net: if the network URL failed but we have a cached copy, swap it in.
        // Covers the "falsely online" case (navigator.onLine true but the fetch actually failed).
        if (!playbackBlobRef.current) {
          try {
            const cached = await getCachedMedia(track.url);
            if (cached && audio.src !== cached) {
              playbackBlobRef.current = cached;
              audio.src = cached;
              audio.play().catch(() => {});
              return;
            }
          } catch { /* */ }
        }
        diagnoseAudioUrl(track.url).catch(() => {});
        // Attempt decode fallback on load error too
        if (!usingDecodeFallbackRef.current) {
          await tryDecodeFallback(track.url);
        }
      };

      attemptPlay();
      connectAudioSource();
      
      // Initialize preloader to implicitly fetch the next track's bytes.
      // Desktop only — on mobile a second <audio> contends for the single audio-focus
      // slot and can interrupt the playing track, so we let the browser buffer natively.
      const isMobileDevice = /iPad|iPhone|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (!isMobileDevice && album && source === 'LIBRARY') {
        const idx = album.tracks.findIndex(t => t.id === track.id);
        let nextSrc = null;
        if (idx !== -1 && idx < album.tracks.length - 1) {
          nextSrc = album.tracks[idx + 1].url;
        } else if (stateRef.current.repeatMode === 'ALL' && album.tracks.length > 0) {
          nextSrc = album.tracks[0].url;
        }
        if (nextSrc) {
          // Warm the next track's connection + metadata only — NOT a full 'auto' download.
          // Eagerly downloading the whole next file competed with the playing stream on
          // cellular/in-car and starved it, causing the track to stall at random points.
          if (!preloaderAudioRef.current) preloaderAudioRef.current = new Audio();
          preloaderAudioRef.current.src = nextSrc;
          preloaderAudioRef.current.preload = 'metadata';
          preloaderAudioRef.current.load();
        }
      }
      
      updateMediaMetadata(track, album);
      setSessionPlaybackState('playing');
    } else if (source === 'VIDEO') {
      audio.pause();
    }
    
    setCurrentTrack(track);
    setCurrentAlbum(album);
    setCurrentVideo(null);
    setAudioSource(source);
    setIsPlaying(true);
  }, []);

  const playVideo = React.useCallback((video: Video) => {
    initAudioContext();
    const startVideo = async () => {
      // Always stop every audio/video source before switching — do not rely on
      // audioSource state because clearMedia() may have already nulled it out.
      if (stateRef.current.audioSource !== 'VIDEO' && stateRef.current.isPlaying) {
        await fadeOutAudio().catch(console.error);
      } else {
        audioRef.current.pause();
      }
      // Stop YouTube player unconditionally
      if (ytPlayerRef.current) {
        try { ytPlayerRef.current.stopVideo?.(); } catch (_) {}
      }
      // Pause and release the current video element unconditionally so its
      // audio track is terminated before the new element starts.
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.removeAttribute('src');
        try { videoRef.current.load(); } catch (_) {}
      }
      setCurrentVideo(video);
      setCurrentTrack(null);
      setCurrentAlbum(null);
      setAudioSource('VIDEO');
      setIsPlaying(true);
    };
    startVideo();
  }, [fadeOutAudio, initAudioContext]);

  const snapReset = () => {};
  
  const toggleFullScreen = useCallback(() => {
    if (videoRef.current) {
      const el = videoRef.current as any;
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) {
          el.requestFullscreen().catch(err => console.error(err));
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen();
        }
      }
    }
  }, []);

  const toggleAppFullScreen = useCallback(() => {
    const el = document.documentElement as any;
    
    // Check if native fullscreen is supported
    const isFullscreenSupported = document.fullscreenEnabled || (document as any).webkitFullscreenEnabled;
    
    if (!isFullscreenSupported) {
      // Fallback for iOS Safari which doesn't support document fullscreen
      if (document.body.classList.contains('mobile-fullscreen')) {
        document.body.classList.remove('mobile-fullscreen');
      } else {
        document.body.classList.add('mobile-fullscreen');
      }
      return;
    }

    if (!document.fullscreenElement && !(document as any).webkitFullscreenElement) {
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(err => console.log(err));
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
      } else if ((document as any).webkitExitFullscreen) {
        (document as any).webkitExitFullscreen();
      }
    }
  }, []);

  // Count a play after 15 s of continuous listening to avoid inflating skips
  useEffect(() => {
    if (!currentTrack || audioSource === 'VIDEO') return;
    const trackId = currentTrack.id;
    if (playCountedTrackRef.current === trackId) return;

    const timer = setTimeout(() => {
      if (stateRef.current.currentTrack?.id === trackId && stateRef.current.isPlaying) {
        playCountedTrackRef.current = trackId;
        const album = stateRef.current.currentAlbum;
        // Counted server-side. The direct writes that used to live here were BOTH being denied:
        // the track_stats rule permits only ['playCount'] to change and this also sent
        // lastPlayed, while the albums rule requires the document owner — so a listener who
        // wasn't the artist could never increment it. Both failures were swallowed by
        // .catch(() => {}), which is why play counts looked real but were near zero.
        trackStart(trackId, 'track', (album as any)?.ownerId);
        if (album?.id) trackStart(album.id, 'album', (album as any)?.ownerId);
      }
    }, 15000);

    return () => clearTimeout(timer);
  }, [currentTrack?.id, audioSource]);

  const incrementPlayCount = async (id: string, type: 'TRACK' | 'VIDEO') => {
    // Delegated to the 15-second effect above; kept for API compatibility
  };

  const seek = useCallback((time: number) => {
    if (stateRef.current.audioSource === 'VIDEO') {
      if (ytPlayerRef.current && typeof ytPlayerRef.current.seekTo === 'function') {
        ytPlayerRef.current.seekTo(time, true);
        setCurrentTime(time);
      } else if (videoRef.current) {
        videoRef.current.currentTime = time;
      }
    } else if (usingDecodeFallbackRef.current && decodedPlayerRef.current) {
      // Decoded and saved-Pulse players seek by restarting at the new spot (a paused one stays paused).
      const p = decodedPlayerRef.current;
      if (intendedPlayingRef.current) p.play(time).catch(() => {});
      else if ((p as any).seekTo) (p as any).seekTo(time);
      else { p.pause(); void p.play(time).then(() => p.pause()).catch(() => {}); }
      setCurrentTime(time);
    } else {
      audioRef.current.currentTime = time;
      setSessionPosition(audioRef.current);
    }
  }, []);

  const skipSeconds = useCallback((deltaSeconds: number) => {
    if (stateRef.current.audioSource === 'VIDEO') {
      if (ytPlayerRef.current && typeof ytPlayerRef.current.getCurrentTime === 'function' && typeof ytPlayerRef.current.seekTo === 'function') {
        const cur = ytPlayerRef.current.getCurrentTime() || 0;
        const dur = ytPlayerRef.current.getDuration() || 0;
        const nextTime = Math.max(0, Math.min(dur || Infinity, cur + deltaSeconds));
        ytPlayerRef.current.seekTo(nextTime, true);
        setCurrentTime(nextTime);
      } else if (videoRef.current) {
        const cur = videoRef.current.currentTime;
        const dur = videoRef.current.duration || Infinity;
        const nextTime = Math.max(0, Math.min(dur, cur + deltaSeconds));
        videoRef.current.currentTime = nextTime;
      }
    } else {
      const audio = audioRef.current;
      if (audio) {
        const cur = audio.currentTime;
        const dur = audio.duration || Infinity;
        const nextTime = Math.max(0, Math.min(dur, cur + deltaSeconds));
        audio.currentTime = nextTime;
        setCurrentTime(nextTime);
        setSessionPosition(audio);
      }
    }
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    playbackRateRef.current = rate;
    setPlaybackRateState(rate);
    const audio = audioRef.current;
    if (audio) {
      audio.playbackRate = rate;
    }
    if (ytPlayerRef.current && typeof ytPlayerRef.current.setPlaybackRate === 'function') {
      ytPlayerRef.current.setPlaybackRate(rate);
    }
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
    setSessionPosition(audio);
  }, []);

  const setSleepTimer = useCallback((minutes: number | null) => {
    setSleepTimerMinutes(minutes);
    if (sleepTimerRef.current) {
      clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }
    if (minutes && minutes > 0) {
      sleepTimerRef.current = setTimeout(() => {
        pause();
        setSleepTimerMinutes(null);
      }, minutes * 60 * 1000);
    }
  }, [pause]);

  const isAudiobook = useMemo(() => isAudiobookMedia(currentAlbum, currentTrack), [currentAlbum, currentTrack]);


  const next = React.useCallback(() => {
    if (stateRef.current.audioSource === 'VIDEO') return;
    const album = stateRef.current.currentAlbum;
    // A tuned-in station (Plajah FM or an artist station) is a broadcast, not a playlist: the next
    // song stays a RADIO play (so the station page keeps following it), the rotation wraps at the end
    // like a 24/7 loop, and it never wanders off into the cross-catalog "up next".
    if (album && stateRef.current.currentTrack && stateRef.current.audioSource === 'RADIO' && isStationAlbum(album)) {
      const t = nextInRotation(album.tracks, stateRef.current.currentTrack.id);
      if (t) { playTrack(t, album, 'RADIO', undefined, t.id === stateRef.current.currentTrack.id); return; }
      pause();
      return;
    }
    if (album && stateRef.current.currentTrack) {
      const nid = pickNextId();                       // shuffle / repeat aware
      const t = nid ? album.tracks.find(x => x.id === nid) : null;
      if (t) { playTrack(t, album, 'LIBRARY'); return; }
      // Album exhausted → keep the music going with cross-catalog radio (never for spoken-word / audiobooks).
      if (autoRadioRef.current && !isAudiobookMedia(album, stateRef.current.currentTrack)) {
        const item = radioQueueRef.current.shift();
        if (item) {
          syncUpNextFromQueue();
          switchingToRadioTrackRef.current = true;
          playTrack(item.track, item.album, 'LIBRARY');
          if (radioQueueRef.current.length < 4) void fillRadio({ append: true });
          return;
        }
        // Nothing prefetched in time — fetch immediately and continue seamlessly into radio
        void fillRadio().then(q => {
          const first = q.shift();
          if (first && autoRadioRef.current) {
            syncUpNextFromQueue();
            switchingToRadioTrackRef.current = true;
            playTrack(first.track, first.album, 'LIBRARY');
          } else {
            pause();
          }
        });
        return;
      }
      pause();
    }
  }, [playTrack, pause, pickNextId, fillRadio, syncUpNextFromQueue]);
  useEffect(() => { nextRef.current = next; }, [next]);

  const prev = React.useCallback(() => {
    if (stateRef.current.audioSource === 'VIDEO') return;
    if (stateRef.current.currentTime > 3) {
      seek(0);
      return;
    }
    if (stateRef.current.currentAlbum && stateRef.current.currentTrack) {
      const idx = stateRef.current.currentAlbum.tracks.findIndex(t => t.id === stateRef.current.currentTrack?.id);
      if (idx > 0) {
        playTrack(stateRef.current.currentAlbum.tracks[idx - 1], stateRef.current.currentAlbum, 'LIBRARY');
      } else {
        seek(0);
      }
    }
  }, [playTrack, seek]);

  // ── Scratch (DJ) — drive the streaming <audio> like a jog wheel. Drag maps to a
  //    time delta (scrub) + a playback-rate pitch bend, so you hear the record move.
  const scratchRef = useRef({ active: false, wasPlaying: false });
  const beginScratch = React.useCallback(() => {
    const audio = audioRef.current;
    if (!audio || stateRef.current.audioSource === 'VIDEO') return;
    scratchRef.current.active = true;
    scratchRef.current.wasPlaying = !audio.paused;
    try { audio.playbackRate = 1; } catch { /* */ }
  }, []);
  const scratchBy = React.useCallback((deltaSeconds: number) => {
    const audio = audioRef.current;
    if (!audio || !scratchRef.current.active) return;
    const dur = audio.duration || 0;
    const next = Math.max(0, Math.min(dur ? dur - 0.06 : 0, (audio.currentTime || 0) + deltaSeconds));
    try {
      audio.currentTime = next;
      audio.playbackRate = Math.min(4, Math.max(0.25, 0.3 + Math.abs(deltaSeconds) * 26)); // faster drag = higher pitch
      if (audio.paused) audio.play().catch(() => {});
    } catch { /* */ }
  }, []);
  const endScratch = React.useCallback(() => {
    const audio = audioRef.current;
    scratchRef.current.active = false;
    if (!audio) return;
    try { audio.playbackRate = 1; } catch { /* */ }
    if (scratchRef.current.wasPlaying) { intendedPlayingRef.current = true; audio.play().catch(() => {}); }
    else audio.pause();
  }, []);

  // `reason` says WHICH signal noticed the track is over (the element's `ended` event, the near-end
  // stall watchdog, or the visibility-safe poll). Several can notice the same ending; the advance
  // guard lets exactly one of them move the queue.
  const handleTrackEnd = useCallback((reason: AdvanceReason = 'ended') => {
    const state = stateRef.current;
    if (state.repeatMode !== 'ONE' && state.audioSource !== 'VIDEO') {
      if (!advanceGuardRef.current.claim(reason).ok) return;      // someone already advanced this track
      // Reaching the end is the clearest completion signal there is — record it before any
      // repeat/advance logic changes the current track out from under us.
      if (state.currentTrack?.id) {
        trackComplete(state.currentTrack.id, 'track', undefined, (state.currentAlbum as any)?.ownerId);
      }
    } else if (state.currentTrack?.id && state.audioSource !== 'VIDEO') {
      trackComplete(state.currentTrack.id, 'track', undefined, (state.currentAlbum as any)?.ownerId);
    }
    if (state.repeatMode === 'ONE') {
      if (state.audioSource === 'VIDEO') {
        seek(0);
        resume();
      } else {
        const audio = audioRef.current;
        audio.currentTime = 0;
        audio.play().catch(e => {
          if (e.name === 'AbortError' || e.message?.includes('interrupted')) return;
          console.error("End-of-track replay failed:", e);
        });
      }
    } else {
      next();
    }
  }, [next, seek, resume]);
  // The DOM `ended` listener / YouTube poll call this with no (or an Event) argument.
  const onEnded = useCallback(() => handleTrackEnd('ended'), [handleTrackEnd]);
  const handleTrackEndRef = useRef(handleTrackEnd); handleTrackEndRef.current = handleTrackEnd;

  const togglePlay = useCallback(() => {
    if (stateRef.current.isPlaying) pause();
    else resume();
  }, [pause, resume]);

  const setVolume = (v: number) => {
    setVolumeState(v);
    audioRef.current.volume = v;
    if (videoRef.current) videoRef.current.volume = v;
  };

  // Track YouTube Player Progress
  useEffect(() => {
    let interval: any;
    if (isPlaying && (audioSource === 'VIDEO' || audioSource === 'RADIO')) {
      interval = setInterval(() => {
        if (ytPlayerRef.current && typeof ytPlayerRef.current.getCurrentTime === 'function') {
          try {
            const time = ytPlayerRef.current.getCurrentTime();
            const dur = ytPlayerRef.current.getDuration();
            if (dur > 0) setDuration(dur);
            
            setCurrentTime(time);
            stateRef.current.currentTime = time;

            // Check if ended (state 0)
            if (typeof ytPlayerRef.current.getPlayerState === 'function' && ytPlayerRef.current.getPlayerState() === 0) {
              onEnded();
            }
          } catch (e) {
            // Silently fail to avoid "Script error" in global handler
            if (process.env.NODE_ENV === 'development') {
              console.warn("YouTube poll error:", e);
            }
          }
        } else if (videoRef.current && audioSource === 'VIDEO') {
          const time = videoRef.current.currentTime;
          setCurrentTime(time);
          stateRef.current.currentTime = time;
          if (videoRef.current.duration) setDuration(videoRef.current.duration);
          
          if (videoRef.current.ended) {
            onEnded();
          }
        }
      }, 500);
    }
    return () => clearInterval(interval);
  }, [isPlaying, audioSource, currentVideo, onEnded]);

  // Smooth, stall-proof clock for AUDIO playback (music/podcasts).
  // The browser's `timeupdate` event fires irregularly and can stall for seconds
  // under main-thread load (this player runs several rAF audio visualizers), which
  // froze synced lyrics mid-song and then jumped them out of sync. Driving the
  // clock from requestAnimationFrame against audio.currentTime keeps the lyrics and
  // scrubber progressing continuously. (Video/Radio use the YouTube poll above.)
  const stallRef = useRef({ lastT: -1, since: 0 });
  useEffect(() => {
    if (!isPlaying || audioSource === 'VIDEO' || (audioSource === 'RADIO' && !stationPlay)) return;
    let raf = 0;
    let lastUpdate = 0;
    stallRef.current = { lastT: -1, since: 0 };
    const tick = (now: number) => {
      const audio = audioRef.current;
      const decoded = usingDecodeFallbackRef.current ? decodedPlayerRef.current : null;
      if (decoded) {
        // The decode fallback and saved Pulse songs play outside the <audio> element.
        const t = decoded.currentTime();
        stateRef.current.currentTime = t;
        if (now - lastUpdate >= 60) { lastUpdate = now; setCurrentTime(prev => (Math.abs(prev - t) >= 0.03 ? t : prev)); }
      } else if (audio && !audio.paused && !audio.ended) {
        const t = audio.currentTime;
        stateRef.current.currentTime = t;              // exact, every frame
        // End-of-track stall watchdog. A raw WAV on a memory-pressured TV can freeze a beat before
        // the end (currentTime stops, paused=false, ended=false, no error) and never fire 'ended',
        // so the album stops mid-way and never advances. If the clock hasn't moved for ~3.5s while
        // "playing" and we're within 8s of the end, treat it as ended and advance.
        const dur = audio.duration;
        if (Math.abs(t - stallRef.current.lastT) < 0.02) {
          if (!stallRef.current.since) stallRef.current.since = now;
          // This is a FOREGROUND memory-stall heuristic (a WAV freezing near the end on a
          // memory-pressured TV). It must never fire while the tab is hidden — a throttled
          // background rAF makes `now` jump and can look like a stall, which would wrongly
          // advance/restart a track playing on the lock screen. And a natively-looping element
          // (repeat-ONE) is never "stuck at the end", so exclude it too. Also EXCLUDE hls.js/MSE:
          // a near-end HLS buffer underrun is normal and RECOVERABLE (hls.js owns that buffer), so
          // treating it as "ended" here skips content and can double-advance if the real `ended`
          // then fires when the last segment lands — jump the album forward by two tracks.
          else if (now - stallRef.current.since > 3500 && dur && isFinite(dur) && dur - t < 8 && !audio.loop && !document.hidden && !hlsRef.current) {
            stallRef.current = { lastT: -1, since: 0 };
            // Same advance guard as the real `ended` event: if that event (or the poll) already moved
            // the queue for this track, this is a no-op instead of a second skip.
            handleTrackEndRef.current('stall-watchdog');
            raf = requestAnimationFrame(tick);
            return;
          }
        } else {
          stallRef.current.lastT = t; stallRef.current.since = 0;
        }
        if (now - lastUpdate >= 60) {                  // ~16fps state updates: smooth + cheap
          lastUpdate = now;
          setCurrentTime(prev => (Math.abs(prev - t) >= 0.03 ? t : prev));
          // Gapless: once we're within ~20s of the end, prewarm the next track's bytes so the
          // hand-off is instant. Self-dedupes + bounded, so this cheap call is safe here.
          if (dur && isFinite(dur) && dur - t <= 20 && dur - t > 0.3) warmNextTrack();
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, audioSource, stationPlay]);

  // Visibility-safe end-of-track fallback. The `ended` event is the primary signal, and the rAF
  // watchdog above is a foreground-only safety net (rAF is suspended when the screen is off). If the
  // WebView drops or delays the `ended` event while backgrounded, nothing would advance the queue
  // until the user came back. This low-rate poll (setInterval keeps running with audio playing) and
  // the visibility/focus hooks catch that case. They go through the same advance guard, so when the
  // real `ended` DID fire this is a no-op rather than a second skip.
  useEffect(() => {
    const check = () => {
      const audio = audioRef.current;
      const st = stateRef.current;
      if (!audio || !intendedPlayingRef.current || !st.currentTrack) return;
      if (st.audioSource === 'VIDEO' || (st.audioSource === 'RADIO' && !isStationAlbum(st.currentAlbum)) || usingDecodeFallbackRef.current) return;
      if (!audio.ended || audio.loop) return;
      // The element can still report the PREVIOUS track as ended for a moment after playTrack() while
      // the new source is attached — only trust `ended` once this track has had time to load, and
      // only when the clock really sits at the end of what is loaded.
      if (Date.now() - trackStartedAtRef.current < 3000) return;
      const dur = audio.duration;
      if (!isFinite(dur) || dur <= 0 || audio.currentTime < dur - 1.5) return;
      handleTrackEndRef.current('ended-fallback');
    };
    const id = setInterval(check, 1500);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
    };
  }, []);

  // Lets code OUTSIDE the player (the service-worker update path in index.tsx) ask "is music playing
  // right now?" so it never reloads the page — which would kill playback and drop the queue — while
  // someone is listening with the screen off.
  useEffect(() => {
    (window as any).__plajahAudioActive = () => {
      try {
        const a = audioRef.current;
        return !!(intendedPlayingRef.current || (a && !a.paused && !a.ended));
      } catch { return false; }
    };
    return () => { try { delete (window as any).__plajahAudioActive; } catch { /* */ } };
  }, []);

  // Repeat-ONE loops at the MEDIA layer, not via JS. The browser replays the already-buffered
  // track seamlessly and — the fix — keeps looping when the screen is locked. The old path
  // (onEnded → currentTime = 0 → play()) stuttered there: with the tab backgrounded the re-issued
  // play() races and the progressive stream re-buffers from zero on throttled background network,
  // so a locked, repeating track "went in and out like a bad connection". Native loop has no JS
  // timing dependency and doesn't re-fetch, so the loop is silent-seam and background-safe.
  // Scoped to element-driven audio: HLS/MSE (hls.js owns its buffer) and video keep the JS path.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.loop = repeatMode === 'ONE' && audioSource !== 'VIDEO' && audioSource !== 'RADIO' && !hlsRef.current;
  }, [repeatMode, audioSource, currentTrack?.id]);

  // Release any prewarmed next-track blob + in-flight warm on unmount (no leaks).
  useEffect(() => () => { discardPrewarm(); if (hlsRef.current) { try { hlsRef.current.destroy(); } catch { /* */ } hlsRef.current = null; } }, []);

  // When an album loads, warm the transcoded-stream cache for its tracks so play is HLS, not the
  // cold original. This is ESPECIALLY important on TV: the synchronous peek at play time is the
  // only thing standing between a track and the raw WAV master, and a WAV on this SoC both
  // pressures memory AND stalls near the end without firing `ended` — so it stops mid-album and
  // never advances. The prefetch is just cheap Firestore getDocs (one per track, cached+deduped);
  // it was wrongly gated off TV, which meant the TV never used the transcodes at all.
  useEffect(() => {
    const ids = currentAlbum?.tracks?.map(t => t.id).filter(Boolean) as string[] | undefined;
    if (ids?.length) prefetchTrackStreams(ids);
    // Re-run on every track change too: it only re-reads entries that have expired, and a long
    // session would otherwise outlive the cache and quietly fall back to the raw masters.
  }, [currentAlbum?.id, currentTrack?.id]); // eslint-disable-line

  // Honor the creator's "Slideshow" toggle. `isSlideshowEnabled` is set in the uploader but was
  // read by nothing, so turning it on had no effect anywhere — the nano player stayed on its cover
  // face and the album view kept the plain backdrop. Now it opens the album ON the slideshow.
  //
  // Keyed on album id so this fires once per release: the listener can still flip back to the
  // cover/visualizer, and that choice sticks until they move to a different album.
  useEffect(() => {
    if (!currentAlbum) return;
    // Only auto-start when there are real images to show — falling back to a lone cover image
    // would be a "slideshow" of one frame, which just hides the cover art behind a worse version.
    const on = !!currentAlbum.isSlideshowEnabled && hasRealSlides(currentAlbum, currentAlbum.tracks);
    setSlideshowActiveRaw(on);
    setIsSlideshowAuto(on);
  }, [currentAlbum?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // (Removed 2026-10-08: a TV-only effect that auto-started the slideshow after 20s of playback. On
  // the TV it took over the whole screen while people browsed Chora with music on. The slideshow is
  // now started only on purpose — the player bar's Slideshow control.)

  // Live quality switch: when the listener changes their audio-quality tier (data/high/lossless),
  // re-resolve the CURRENTLY-playing track at the new tier and seek back to where they were — but
  // only when a ready transcoded stream exists (otherwise quality is moot, it's the original file)
  // and only while actually playing, so a paused track just picks up the new tier on next play.
  useEffect(() => {
    const onQualityChanged = () => {
      const s = stateRef.current;
      if (!s.currentTrack || s.audioSource === 'VIDEO' || !s.isPlaying) return;
      const ready = peekTrackStream(s.currentTrack.id);
      if (!ready || ready.status !== 'ready') return;
      const at = Math.max(0, s.currentTime || 0);
      playTrack(s.currentTrack, s.currentAlbum, s.audioSource as 'LIBRARY' | 'RADIO', at, true);
    };
    window.addEventListener('chora:quality-changed', onQualityChanged);
    return () => window.removeEventListener('chora:quality-changed', onQualityChanged);
  }, [playTrack]);

  // Feed the retention curve. Only newly-covered ground is ever reported (contentMetrics
  // dedupes by decile), so this is safe to run on the normal progress tick and a listener
  // scrubbing back and forth cannot inflate anything.
  useEffect(() => {
    const t = stateRef.current.currentTrack;
    if (!t?.id || audioSource === 'VIDEO') return;
    const dur = duration || (t as any)?.duration || 0;
    if (!(dur > 0) || !isPlaying) return;
    trackProgress(t.id, 'track', currentTime, dur, (stateRef.current.currentAlbum as any)?.ownerId);
  }, [currentTime, isPlaying, duration, audioSource]);

  // Connectivity returning is the single best moment to retry: the retry ladder may already have
  // given up, and without this the track stays stopped until the listener notices and presses
  // play. Also covers a laptop waking or a phone leaving a dead zone.
  useEffect(() => {
    const onOnline = () => {
      const audio = audioRef.current;
      if (!intendedPlayingRef.current || !audio || audio.ended || !audio.paused) return;
      resumeRecoveryRef.current.tries = 0;   // fresh budget: the cause of the failure is gone
      scheduleResumeRecovery();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [scheduleResumeRecovery]);

  // Console helper for triggering + backfilling transcodes on production (source .ts files aren't
  // served in a prod build, so `import()` fails — use these instead). Reuses the app's auth token.
  //   await __chora.transcodeCurrentAlbum()        // the album playing now
  //   await __chora.transcode('<trackId>','<masterUrl>')
  //   await __chora.getStream('<trackId>')          // inspect status
  //   await __chora.backfillEverything()            // the WHOLE public catalog (leave tab open)
  // Give the health monitor its two lookups. Injected rather than imported inside that module so
  // it stays free of the Firebase client (and unit-testable).
  useEffect(() => {
    configurePlaybackHealth({
      getQuality: () => getAudioQuality(),
      getTranscodeStatus: async (trackId: string) => {
        const s = await getTrackStream(trackId);
        return !!s && s.status === 'ready';
      },
    });
  }, []);

  useEffect(() => {
    (window as any).__chora = {
      transcode: (trackId: string, srcUrl: string) => enqueueTranscode(trackId, srcUrl),
      // Admin-only helper for the transcode backfill: returns a fresh ID token so a controlled
      // script can call the Cloud Run transcode endpoint DIRECTLY, bypassing Firebase Hosting's
      // 60 s rewrite timeout (each transcode runs ~150 s, so a Hosting-routed call always
      // "fails" at 60 s even though the job completes). Same token the app already sends.
      getToken: () => fbAuth.currentUser?.getIdToken(),
      transcodeCurrentAlbum: () => enqueueAlbumTranscodes((stateRef.current.currentAlbum?.tracks as any) || []),
      backfillAlbum: (tracks: any[]) => enqueueAlbumTranscodes(tracks),
      getStream: (trackId: string) => getTrackStream(trackId),
      // Backfill the entire public catalogue. Each track transcodes fully before the next
      // (the endpoint is synchronous), so this is slow but safe — it won't stampede the server.
      // Re-runnable: already-ready/processing tracks are skipped, so you can stop and resume.
      backfillEverything: async () => {
        const albums = await fetchAllPublicAlbums();
        const music = (albums || []).filter((a: any) =>
          a && a.type !== 'BOOK' && Array.isArray(a.tracks) && a.tracks.length);
        const totalTracks = music.reduce((n: number, a: any) => n + a.tracks.length, 0);
        console.log(`%c[chora backfill] ${music.length} albums · ~${totalTracks} tracks. Keep this tab open — each track transcodes fully before the next, so this can take a while.`, 'color:#FF8C00;font-weight:bold');
        let processed = 0;
        for (let i = 0; i < music.length; i++) {
          const a = music[i];
          const n = await enqueueAlbumTranscodes(a.tracks);
          processed += n;
          console.log(`[chora backfill] (${i + 1}/${music.length}) "${a.title || a.id}" — +${n} · running total ${processed}`);
        }
        console.log(`%c[chora backfill] DONE — ${processed} tracks transcoded across ${music.length} albums.`, 'color:#22c55e;font-weight:bold');
        return processed;
      },
    };
    return () => { try { delete (window as any).__chora; } catch { /* */ } };
  }, []);

  // Playback diagnostics, on production, from the console — the counterpart to __chora.
  //   __choraHealth.report()     // human-readable session summary
  //   __choraHealth.summary()    // the same numbers as an object
  //   __choraHealth.events()     // every stall with its full context
  //   __choraHealth.coverage()   // how much of the catalogue is actually transcoded
  //   __choraHealth.reset()
  useEffect(() => {
    (window as any).__choraHealth = {
      summary: () => getHealthSummary(),
      events: () => getHealthEvents(),
      reset: () => resetHealth(),
      report: () => {
        const s = getHealthSummary();
        const mins = (s.playedSeconds / 60).toFixed(1);
        console.log(`%c[chora health] ${s.stallCount} drop(s) over ${mins} min of listening`,
          'color:#FF8C00;font-weight:bold');
        if (!s.stallCount) {
          console.log('  No dropouts recorded this session. Play the track that stutters, then run this again.');
          return s;
        }
        console.log(`  rate            ${s.stallsPerHour}/hour · ${(s.stalledRatio * 100).toFixed(2)}% of playing time silent`);
        console.log(`  total silence   ${(s.totalStalledMs / 1000).toFixed(1)}s`);
        console.log(`  by source       ${JSON.stringify(s.bySourceKind)}`);
        console.log(`  untranscoded    ${s.untranscodedStalls} of ${s.stallCount}`);
        if (s.worstTrack) console.log(`  worst track     "${s.worstTrack.title || s.worstTrack.trackId}" (${s.worstTrack.stalls})`);
        // Say what the numbers mean, so a report doesn't need a second round trip to interpret.
        if (s.untranscodedStalls > s.stallCount / 2) {
          console.log('%c  → Mostly UNTRANSCODED tracks. These stream as raw masters with no HLS\n' +
                      '    resilience. Fix: __chora.transcodeCurrentAlbum() (or backfillEverything()).',
            'color:#22c55e');
        } else if (s.recent.every(e => e.bufferedAhead === 0)) {
          console.log('%c  → Every stall ran the buffer to zero: starvation, i.e. delivery is not\n' +
                      '    keeping up. Look at connection and CDN, not the decoder.', 'color:#22c55e');
        } else {
          console.log('%c  → Stalls occurred WITH buffer in hand, which is not starvation —\n' +
                      '    suspect decode/CPU or the element being interrupted.', 'color:#22c55e');
        }
        console.table(s.recent.map(e => ({
          track: e.trackTitle, at: `${e.position.toFixed(0)}s`, silent: `${e.durationMs}ms`,
          buffered: `${e.bufferedAhead.toFixed(1)}s`, source: e.sourceKind,
          transcoded: e.transcoded, net: e.effectiveType, recovered: e.recovered,
        })));
        return s;
      },
      // Transcode coverage across the public catalogue. The leading suspect for drops is a track
      // that was never transcoded, and until now there was no way to ask how many of those exist.
      coverage: async () => {
        const albums = await fetchAllPublicAlbums();
        const music = (albums || []).filter((a: any) => a && a.type !== 'BOOK' && Array.isArray(a.tracks) && a.tracks.length);
        const rows: { album: string; trackId: string; title: string }[] = [];
        for (const a of music) for (const t of a.tracks) if (t?.id) rows.push({ album: a.title || a.id, trackId: t.id, title: t.title });
        console.log(`%c[chora coverage] checking ${rows.length} tracks across ${music.length} albums…`, 'color:#FF8C00');

        // Resolve with bounded concurrency. Sequentially awaiting one Firestore read per track
        // takes minutes on a real catalogue and reports nothing until it finishes, which makes
        // the diagnostic useless exactly when it matters. 12 at a time is well within the SDK's
        // connection budget and turns this into seconds.
        let ready = 0, missing = 0, processing = 0, done = 0;
        const notReady: typeof rows = [];
        const queue = rows.slice();
        const worker = async () => {
          for (;;) {
            const row = queue.shift();
            if (!row) return;
            const s = await getTrackStream(row.trackId).catch(() => null);
            if (s?.status === 'ready') ready++;
            else { (s?.status === 'processing' ? processing++ : missing++); notReady.push(row); }
            if (++done % 100 === 0) console.log(`[chora coverage] ${done}/${rows.length}…`);
          }
        };
        await Promise.all(Array.from({ length: Math.min(12, rows.length) }, worker));

        const total = ready + missing + processing;
        console.log(`%c[chora coverage] ${ready}/${total} transcoded (${total ? ((ready / total) * 100).toFixed(1) : '0'}%) · ${missing} missing · ${processing} processing`,
          'color:#FF8C00;font-weight:bold');
        if (missing) console.log('%c  → Those "missing" tracks stream as raw masters and are the ones that stutter.\n' +
          '    Fix: __chora.backfillEverything() (slow but resumable), or backfillAlbum(tracks) for one.', 'color:#22c55e');
        if (notReady.length) console.table(notReady.slice(0, 50));
        return { total, ready, missing, processing, notReady };
      },
    };
    return () => { try { delete (window as any).__choraHealth; } catch { /* */ } };
  }, []);

  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', resume);
      navigator.mediaSession.setActionHandler('pause', pause);
      navigator.mediaSession.setActionHandler('previoustrack', prev);
      navigator.mediaSession.setActionHandler('nexttrack', () => { requestAdvance('media-session'); });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
         if (details.seekTime !== undefined) seek(details.seekTime);
      });
      try {
        navigator.mediaSession.setActionHandler('seekbackward', (d) => { const a = audioRef.current; seek(Math.max(0, a.currentTime - (d.seekOffset || 10))); });
        navigator.mediaSession.setActionHandler('seekforward', (d) => { const a = audioRef.current; seek(Math.min(a.duration || Infinity, a.currentTime + (d.seekOffset || 10))); });
      } catch { /* some browsers don't support these actions */ }
    }
    return () => {
      if ('mediaSession' in navigator) {
        navigator.mediaSession.setActionHandler('play', null);
        navigator.mediaSession.setActionHandler('pause', null);
        navigator.mediaSession.setActionHandler('previoustrack', null);
        navigator.mediaSession.setActionHandler('nexttrack', null);
        navigator.mediaSession.setActionHandler('seekto', null);
        try {
          navigator.mediaSession.setActionHandler('seekbackward', null);
          navigator.mediaSession.setActionHandler('seekforward', null);
        } catch { /* */ }
      }
    };
  }, [resume, pause, prev, next, seek, requestAdvance]);

  // Sync metadata and playback status with native Android Media3 foreground service
  useEffect(() => {
    if (currentTrack) {
      updateMediaMetadata(currentTrack, currentAlbum);
      syncToNativeAudioPlugin(currentTrack, currentAlbum, isPlaying);
    }
    // Foreground-service keep-alive follows the real playing state (also when the track is cleared).
    setNativePlaybackActive(!!currentTrack && isPlaying && audioSource !== 'VIDEO', currentTrack, currentAlbum);
  }, [currentTrack, currentAlbum, isPlaying, audioSource]);

  // Remote controls: Bluetooth AVRCP / Car Stereo / Fire TV / Silk remote commands
  useEffect(() => {
    const plajahNative = (window as any).Capacitor?.Plugins?.PlajahNativeAudio;
    let removeListener: (() => void) | undefined;
    if (plajahNative?.addListener) {
      // The raw Capacitor.Plugins bridge does not always return a Promise from addListener (the legacy
      // bridge returns a plain handle or nothing). Calling .then on it threw "addListener(...).then is
      // not a function" and took the whole app to the System Interruption screen on Android.
      try {
        const pending = plajahNative.addListener('onRemoteCommand', (data: { command: string }) => {
          if (data?.command === 'next') {
            requestAdvance('remote-command');
          } else if (data?.command === 'previous') {
            prev();
          } else if (data?.command === 'playPause') {
            togglePlay();
          }
        });
        Promise.resolve(pending).then((handle: any) => {
          if (handle?.remove) removeListener = () => handle.remove();
        }).catch(() => {});
      } catch { /* plugin not available on this device */ }
    }

    const handleTvPlayPause = () => togglePlay();
    const handleTvNext = () => { requestAdvance('tv-remote'); };
    const handleTvPrev = () => prev();

    window.addEventListener('tv:media-play-pause', handleTvPlayPause);
    window.addEventListener('tv:media-next', handleTvNext);
    window.addEventListener('tv:media-prev', handleTvPrev);

    return () => {
      removeListener?.();
      window.removeEventListener('tv:media-play-pause', handleTvPlayPause);
      window.removeEventListener('tv:media-next', handleTvNext);
      window.removeEventListener('tv:media-prev', handleTvPrev);
    };
  }, [next, prev, togglePlay, requestAdvance]);

  // Recent listens: count a play once a LIBRARY track has been audible ~20s (timer clears on pause/track change).
  useEffect(() => {
    if (!isPlaying || !currentTrack || audioSource !== 'LIBRARY' || currentAlbum?.subType === 'PODCAST' || currentTrack.podcastMetadata) return;
    const t = window.setTimeout(() => {
      if (!canPlayFull(currentTrack, currentAlbum, fbAuth.currentUser?.uid)) return;
      recordListen(fbAuth.currentUser?.uid, currentTrack, currentAlbum);
    }, 20000);
    return () => window.clearTimeout(t);
  }, [isPlaying, currentTrack?.id, audioSource]);

  useEffect(() => {
    const audio = audioRef.current;

    const isPodcastNow = () => {
      const tr = stateRef.current.currentTrack, al = stateRef.current.currentAlbum;
      return !!tr && (al?.subType === 'PODCAST' || !!tr.podcastMetadata);
    };
    const persistProgress = () => {
      const tr = stateRef.current.currentTrack;
      if (tr && isPodcastNow() && audio.currentTime > 0) saveProgress(tr.id, audio.currentTime, audio.duration || 0);
    };

    const onTimeUpdate = () => {
      const time = audio.currentTime;
      stateRef.current.currentTime = time;
      // A track that has really been playing for a few seconds clears the failure-skip chain.
      if (time > 5) advanceGuardRef.current.markHealthy();

      // Priced release, not bought: the listener hears a PREVIEW_SECONDS preview, then we stop and ask
      // the app to offer the buy flow. Locker copies, radio and the artist's own plays are exempt.
      if (time >= PREVIEW_SECONDS && stateRef.current.audioSource === 'LIBRARY') {
        const lockedTrack = stateRef.current.currentTrack, lockedAlbum = stateRef.current.currentAlbum;
        if (!canPlayFull(lockedTrack, lockedAlbum, fbAuth.currentUser?.uid)) {
          intendedPlayingRef.current = false;
          audio.pause();
          audio.currentTime = 0;
          window.dispatchEvent(new CustomEvent(MUSIC_LOCKED_EVENT, { detail: { track: lockedTrack, album: lockedAlbum } }));
          return;
        }
      }

      setCurrentTime(prev => {
        if (Math.abs(prev - time) >= 0.05 || time === 0) {
          return time;
        }
        return prev;
      });

      // Persist podcast-episode progress (throttled ~5s) so listeners can resume where they left off.
      if (isPodcastNow() && time > 0) {
        const now = Date.now();
        if (now - lastProgressSaveRef.current > 5000) { lastProgressSaveRef.current = now; persistProgress(); }
      }
    };
    const onDurationChange = () => { setDuration(audio.duration); setSessionPosition(audio); };
    const onPlay = () => { setIsPlaying(true); setSessionPlaybackState('playing'); setSessionPosition(audio); resumeRecoveryRef.current.tries = 0; };
    const onPause = () => {
      setIsPlaying(false); persistProgress(); setSessionPlaybackState('paused'); // capture latest position on pause
      // If we didn't ask to pause and the track isn't over, this is an interruption — recover.
      if (intendedPlayingRef.current && !audio.ended) scheduleResumeRecovery();
    };
    const onStalled = () => { if (intendedPlayingRef.current && audio.paused && !audio.ended) scheduleResumeRecovery(); };
    const onError = (e: any) => {
      if (!audio.src || audio.src === window.location.href) return;

      // hls.js drives the element through MSE, so audio.src is a detached blob: URL and hls.js
      // owns error recovery (see playTrack's Hls.Events.ERROR handler: retry → bail to original).
      // The element-swap recovery below would copy that dead MSE blob URL into a fresh <audio>
      // while hls.js stays attached to the OLD element — silence mid-song, and the track never
      // reaches 'ended' so the album stops and won't advance. Let hls.js handle its own errors.
      if (hlsRef.current) return;

      const errorMsg = audio.error ?
        `Code: ${audio.error.code}, Message: ${audio.error.message}` : 
        (e.message || "Unknown Audio Error");

      console.error("Global Audio Error Event:", errorMsg, "Source:", audio.src);

      if (stateRef.current.currentTrack && (audio.crossOrigin === "anonymous" || audio.src.includes('/api/proxy'))) {
        const newAudio = new Audio();
        newAudio.volume = audio.volume;
        newAudio.src = audio.src;
        newAudio.currentTime = audio.currentTime;
        
        audio.pause();
        audio.src = "";
        audio.load();

        setAudioElement(newAudio);
        
        newAudio.play().catch(pErr => {
          if (pErr.name === 'AbortError' || pErr.message?.includes('interrupted')) return;
          console.error("Recovery playback failed:", pErr.message || pErr);
        });
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('stalled', onStalled);
    audio.addEventListener('error', onError);
    audio.addEventListener('ended', onEnded);

    // Measure what the listener actually hears. Nothing above catches a buffer underrun — the
    // element stays "playing", raises no error, and recovers on its own — which is exactly the
    // dropout people report. Passive: it observes and records, never touches playback.
    const detachHealth = attachPlaybackHealth(audio, () => ({
      trackId: stateRef.current.currentTrack?.id ?? null,
      title: stateRef.current.currentTrack?.title ?? null,
    }));

    return () => {
      detachHealth();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('stalled', onStalled);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('ended', onEnded);
    };
  }, [audioElement, onEnded, scheduleResumeRecovery]);

  useEffect(() => {
    if ('mediaSession' in navigator && currentTrack && currentAlbum) {
      const imageUrl = currentTrack.images?.[0] || currentTrack.albumCover || currentAlbum.coverImage;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentAlbum.artist || currentTrack.artist || 'Unknown Artist',
        album: currentAlbum.title || currentTrack.albumTitle || 'Unknown Album',
        artwork: imageUrl ? [
          { src: imageUrl, sizes: '96x96', type: 'image/jpeg' },
          { src: imageUrl, sizes: '128x128', type: 'image/jpeg' },
          { src: imageUrl, sizes: '192x192', type: 'image/jpeg' },
          { src: imageUrl, sizes: '256x256', type: 'image/jpeg' },
          { src: imageUrl, sizes: '384x384', type: 'image/jpeg' },
          { src: imageUrl, sizes: '512x512', type: 'image/jpeg' },
        ] : []
      });
    }
  }, [currentTrack, currentAlbum]);

  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    }
  }, [isPlaying]);

  useEffect(() => {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', () => {
        resume();
        navigator.mediaSession.playbackState = 'playing';
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        pause();
        navigator.mediaSession.playbackState = 'paused';
      });
      navigator.mediaSession.setActionHandler('previoustrack', prev);
      navigator.mediaSession.setActionHandler('nexttrack', () => { requestAdvance('media-session'); });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) seek(details.seekTime);
      });
    }
  }, [resume, pause, prev, next, seek, requestAdvance]);

  useEffect(() => {
    if ('mediaSession' in navigator && currentTrack && duration > 0 && currentTime >= 0) {
      try {
        navigator.mediaSession.setPositionState({
          duration: duration,
          playbackRate: 1.0,
          position: currentTime
        });
      } catch (e) {
        // Some browsers might throw if data is inconsistent
      }
    }
  }, [currentTrack, duration, currentTime]);

  const setSpatialMode = useCallback((mode: 'off' | 'orbit' | 'reactive') => {
    setSpatialModeState(mode);
    setIsSpatialAudioEnabledState(mode !== 'off');

    const panner = pannerRef.current;
    const bypassGain = bypassGainRef.current;
    const pannerInputGain = pannerInputGainRef.current;
    cancelAnimationFrame(spatialAnimRef.current);

    if (mode === 'off') {
      if (bypassGain) bypassGain.gain.value = 1;
      if (pannerInputGain) pannerInputGain.gain.value = 0;
      if (panner) { panner.positionX.value = 0; panner.positionY.value = 0; panner.positionZ.value = -1; }
      return;
    }

    // Activate panner path
    if (bypassGain) bypassGain.gain.value = 0;
    if (pannerInputGain) pannerInputGain.gain.value = 1;

    if (!panner) return;

    if (mode === 'orbit') {
      let angle = 0;
      const tick = () => {
        angle += 0.008;
        panner.positionX.value = Math.sin(angle) * 3;
        panner.positionY.value = Math.sin(angle * 0.5) * 0.5;
        panner.positionZ.value = Math.cos(angle) * 3;
        spatialAnimRef.current = requestAnimationFrame(tick);
      };
      tick();
    } else if (mode === 'reactive') {
      // Music-reactive HRTF: bass controls depth, treble drives rotation speed,
      // mid lifts/lowers the source, beat pulses the source toward the listener.
      let angle = 0;
      let beatDecay = 0;
      let lastBass = 0;
      const data = new Uint8Array(2048);
      const tick = () => {
        const analyser = analyserRef.current;
        if (analyser) {
          analyser.getByteFrequencyData(data);
          let bass = 0, mid = 0, treble = 0;
          for (let i = 0; i < 5; i++) bass += data[i];
          for (let i = 8; i < 24; i++) mid += data[i];
          for (let i = 40; i < 80; i++) treble += data[i];
          bass = (bass / 5) / 255;
          mid = (mid / 16) / 255;
          treble = (treble / 40) / 255;

          // Beat onset — pulse source toward listener
          if (bass > lastBass * 1.3 && bass > 0.25) beatDecay = 1.0;
          else beatDecay = Math.max(0, beatDecay - 0.05);
          lastBass = bass;

          // Rotation speed proportional to treble energy
          angle += 0.004 + treble * 0.014;
          const dist = 1.2 + (1 - bass) * 2;    // bass energy pulls closer
          const height = mid * 1.5 - 0.5;         // mid lifts the source
          const beatPush = beatDecay * -1.8;       // beat kicks source forward

          panner.positionX.value = Math.sin(angle) * dist;
          panner.positionZ.value = Math.cos(angle) * dist + beatPush;
          panner.positionY.value = height;
        }
        spatialAnimRef.current = requestAnimationFrame(tick);
      };
      tick();
    }
  }, []);

  // Backward-compat shim — existing code calls setSpatialAudioEnabled(bool)
  const setSpatialAudioEnabled = useCallback((val: boolean) => {
    setSpatialMode(val ? 'orbit' : 'off');
  }, [setSpatialMode]);

  // Registers a video as the active source without touching videoRef.current.
  // Safe to call from VideoPlayer's mount effect — doesn't clear the video element's src.
  const activateVideoSource = useCallback((video: Video) => {
    // Video takes over playback, so the music path must be fully silenced, not just paused.
    // A bare pause() left intendedPlayingRef set, so onPause treated it as an interruption and
    // the resume-recovery (or a still-attached hls.js / decode fallback / in-flight playTrack)
    // restarted the last music track on top of the film's audio.
    intendedPlayingRef.current = false;
    if (resumeRecoveryRef.current.timer) { clearTimeout(resumeRecoveryRef.current.timer); resumeRecoveryRef.current.timer = null; }
    resumeRecoveryRef.current.tries = 0;
    playbackRequestRef.current += 1; // abandon any async play/fallback work still in flight
    stateRef.current.audioSource = 'VIDEO';
    stateRef.current.currentTrack = null;
    stateRef.current.currentAlbum = null;
    if (decodedPlayerRef.current) {
      try { decodedPlayerRef.current.stop(); } catch (_) {}
      decodedPlayerRef.current = null;
      usingDecodeFallbackRef.current = false;
    }
    if (hlsRef.current) { try { hlsRef.current.destroy(); } catch { /* */ } hlsRef.current = null; }
    discardPrewarm();
    const audio = audioRef.current;
    audio.pause();
    audio.removeAttribute('src');
    try { audio.load(); } catch (_) {}
    try { ytPlayerRef.current?.stopVideo?.(); } catch (_) {}
    setCurrentVideo(video);
    setCurrentTrack(null);
    setCurrentAlbum(null);
    setAudioSource('VIDEO');
    setIsPlaying(true);
  }, []);

  const clearMedia = useCallback(() => {
    intendedPlayingRef.current = false;
    if (resumeRecoveryRef.current.timer) { clearTimeout(resumeRecoveryRef.current.timer); resumeRecoveryRef.current.timer = null; }
    // Stop YouTube player
    if (ytPlayerRef.current) {
      try { ytPlayerRef.current.stopVideo?.(); } catch (_) {}
    }
    // Stop and release the HTML video element so its audio track is fully terminated
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.removeAttribute('src');
      try { videoRef.current.load(); } catch (_) {}
    }
    // Stop music audio element
    audioRef.current.pause();
    setCurrentTrack(null);
    setCurrentAlbum(null);
    setCurrentVideo(null);
    setAudioSource(null);
    setIsPlaying(false);
  }, []);

  // Blueprint Thread 3: ONE watch/listen-history model serves Reello, Taleo AND Chora.
  // Record listening progress (throttled) so "Continue listening" works like Continue Watching.
  useEffect(() => {
    if (!isPlaying || !currentTrack || audioSource === 'VIDEO' || audioSource === 'RADIO') return;
    const save = async () => {
      const audio = audioRef.current;
      const positionSec = audio?.currentTime || 0;
      const durationSec = audio?.duration || 0;
      if (!(positionSec > 5 && durationSec > 0)) return;
      choraHistoryRef.current = Date.now();
      try {
        const { recordProgress } = await import('../services/watchHistoryService');
        await recordProgress({
          id: currentTrack.id,
          kind: 'CHORA',
          albumId: currentAlbum?.id,
          title: currentTrack.title,
          thumbnailUrl: currentAlbum?.coverImage || currentTrack.albumCover || undefined,
          ownerName: (currentAlbum as any)?.artistName || (currentTrack as any)?.artist || undefined,
          positionSec, durationSec,
        });
      } catch { /* best-effort */ }
    };
    const iv = setInterval(save, 15000);
    return () => { clearInterval(iv); void save(); };   // also save on pause / track change
  }, [isPlaying, currentTrack?.id, audioSource]); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist audiobook bookmark in localStorage periodically and on pause/unmount
  useEffect(() => {
    if (!isPlaying || !currentTrack || !isAudiobook) return;
    const saveBookmark = () => {
      const audio = audioRef.current;
      const pos = audio?.currentTime || stateRef.current.currentTime || 0;
      const dur = audio?.duration || 0;
      if (pos > 5 && dur > 0) {
        try {
          localStorage.setItem(`plajah_book_pos_${currentTrack.id}`, String(pos));
          if (currentAlbum?.id) {
            localStorage.setItem(`plajah_book_pos_${currentAlbum.id}_${currentTrack.id}`, String(pos));
          }
        } catch { /* best-effort */ }
      }
    };
    const interval = setInterval(saveBookmark, 5000);
    return () => {
      clearInterval(interval);
      saveBookmark();
    };
  }, [isPlaying, currentTrack?.id, currentAlbum?.id, isAudiobook]);

  const contextValue: GlobalPlayerContextType = useMemo(() => ({
    currentTrack, currentAlbum, currentVideo, isPlaying, volume, audioSource, repeatMode, setRepeatMode,
    isShuffle, setIsShuffle, nextTrackId, autoRadio, setAutoRadio, upNext,
    playTrack, playVideo, setVideoElement, setYtPlayer, setCurrentVideo, setCurrentTrack, pause, resume, togglePlay, setVolume, next, prev, beginScratch, scratchBy, endScratch,
    analyser: analyserRef.current, ensureAnalyserTap, getAudioContext, setDjFilter, resetAudioFx, isFxActive,
    activeLiveFx, liveFxParams, toggleLiveFx, setLiveFxParam, clearLiveFx,
    isFrequencyVisualizerEnabled, setIsFrequencyVisualizerEnabled, visualizerType, setVisualizerType, isSlideshowActive, setIsSlideshowActive, isFullscreenSlideshowActive, setIsFullscreenSlideshowActive, isTvFxActive, setIsTvFxActive, isSlideshowAuto,
    isNanoView, setIsNanoView, isNanoDocked, setIsNanoDocked, isUserActive, setIsUserActive, nanoPosition, setNanoPosition, snapReset, theme, setTheme, isBigScreen: theme === 'BIG_SCREEN',
    isTVMode, setIsTVMode, isPhoneMode, isShrunk, setIsShrunk, isMinimized, setIsMinimized, transportForced, setTransportForced, isThreeDEnabled, setIsThreeDEnabled,
    isSpatialAudioEnabled, setSpatialAudioEnabled,
    spatialMode, setSpatialMode, dolbySupport, isAtmosActive,
    toggleFullScreen, toggleAppFullScreen, view, setView, isMiniPlayerActive, setIsMiniPlayerActive, incrementPlayCount, clearMedia, activateVideoSource,
    isPlayerExpanded, setIsPlayerExpanded,
    playbackRate, setPlaybackRate, skipSeconds, sleepTimerMinutes, setSleepTimer, isAudiobook,
  }), [
    currentTrack, currentAlbum, currentVideo, isPlaying, volume, audioSource, repeatMode, setRepeatMode,
    isShuffle, setIsShuffle, nextTrackId, autoRadio, setAutoRadio, upNext,
    playTrack, playVideo, setVideoElement, setYtPlayer, setCurrentVideo, setCurrentTrack, pause, resume, togglePlay, setVolume, next, prev, beginScratch, scratchBy, endScratch,
    ensureAnalyserTap, getAudioContext, setDjFilter, resetAudioFx, isFxActive,
    activeLiveFx, liveFxParams, toggleLiveFx, setLiveFxParam, clearLiveFx,
    isFrequencyVisualizerEnabled, setIsFrequencyVisualizerEnabled, visualizerType, setVisualizerType, isSlideshowActive, setIsSlideshowActive, isFullscreenSlideshowActive, setIsFullscreenSlideshowActive, isTvFxActive, setIsTvFxActive, isSlideshowAuto,
    isNanoView, setIsNanoView, isNanoDocked, setIsNanoDocked, isUserActive, setIsUserActive, nanoPosition, setNanoPosition, snapReset, theme, setTheme,
    isTVMode, setIsTVMode, isPhoneMode, isShrunk, setIsShrunk, isMinimized, setIsMinimized, transportForced, setTransportForced, isThreeDEnabled, setIsThreeDEnabled,
    isSpatialAudioEnabled, setSpatialAudioEnabled,
    spatialMode, setSpatialMode, dolbySupport, isAtmosActive,
    view, setView, isMiniPlayerActive, setIsMiniPlayerActive, incrementPlayCount, clearMedia, activateVideoSource,
    isPlayerExpanded, setIsPlayerExpanded, analyserEpoch,
    playbackRate, setPlaybackRate, skipSeconds, sleepTimerMinutes, setSleepTimer, isAudiobook,
  ]);

  const progressValue: GlobalPlayerProgressContextType = useMemo(() => ({
    currentTime,
    duration,
    seek,
    skipSeconds,
  }), [currentTime, duration, seek, skipSeconds]);

  return (
    <GlobalPlayerContext.Provider value={contextValue}>
      <GlobalPlayerProgressContext.Provider value={progressValue}>
        {children}
      </GlobalPlayerProgressContext.Provider>
    </GlobalPlayerContext.Provider>
  );
};

export const useGlobalPlayer = () => {
  const context = useContext(GlobalPlayerContext);
  const progress = useContext(GlobalPlayerProgressContext);
  if (context === undefined || progress === undefined) {
    throw new Error('useGlobalPlayer must be used within a GlobalPlayerProvider');
  }
  // To prevent breaking existing consumers, we return the combined object.
  // BUT: components that only need static data should use useGlobalPlayerState()
  // and components that only need progress should use useGlobalPlayerProgress()
  return { ...context, ...progress };
};

export const useGlobalPlayerState = () => {
  const context = useContext(GlobalPlayerContext);
  if (context === undefined) {
    throw new Error('useGlobalPlayerState must be used within a GlobalPlayerProvider');
  }
  return context;
};

/** Same as useGlobalPlayerState, but null outside the provider (e.g. the local-media shell). */
export const useOptionalGlobalPlayerState = () => useContext(GlobalPlayerContext) ?? null;

export const useGlobalPlayerProgress = () => {
  const context = useContext(GlobalPlayerProgressContext);
  if (context === undefined) {
    throw new Error('useGlobalPlayerProgress must be used within a GlobalPlayerProvider');
  }
  return context;
};
