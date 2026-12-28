import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Play, Pause, Volume2, VolumeX, Maximize2, Minimize2, SkipBack, SkipForward,
  RotateCcw, RotateCw, Settings, Sliders, Layers, Sparkles, Film, MessageCircle,
  List, Check, X, ChevronDown, ChevronRight, Share2, Heart, Clock, Folder,
  FileVideo, ArrowLeft, Send, Pin, AlertCircle, Headphones, Repeat, Shuffle,
  Download, Eye, Subtitles, Compass, Users, Radio, Pencil
} from 'lucide-react';
import { openVideoStudio } from '../../services/reello/videoStudio';
import { Video, Album } from '../../types';
import { WindowsPickedFile } from '../../services/windowsBridgeService';
import { listHqComments, addHqComment, type OrgAsset } from '../../services/hqCollaboration';
import { db, listenToVideoComments, postVideoComment, createPost } from '../../services/backendService';
import { getResumePosition, recordOpened, recordProgress, type WatchEntry } from '../../services/watchHistoryService';
import { SAVE_EVERY_MS, isRealPosition, resumeTarget } from '../../services/watchPosition';
import { doc } from 'firebase/firestore';
import { onSnapshot } from '../../services/safeSnapshot';
import { getArchiveItemFiles, getBestVideoUrl } from '../../services/archiveContentService';
import { getSelfHostedFilm, hydrateSelfHostedFilmsFromServer, registerSelfHostedFilm } from '../../services/selfHostedFilms';
import { ARCHIVE_FILM_ITEMS } from '../../services/filmIngestSources';
import { useHeldFilmsOpen } from '../../services/heldFilmGate';
import { isHeldRecord } from '../../data/heldFilms';
import { hlsTuning, capLevelsToPanel } from '../../services/hlsTuning';
import ShareButton from '../ShareButton';
import CommentSection from '../CommentSection';
import { buildShareUrl } from '../../services/deepLinkService';
import { LensPicker, LensVideoOverlay } from '../LensVideoOverlay';
import { createParty, partyShareUrl, shouldResync } from '../../services/partyService';
import { useParty } from '../../hooks/useParty';
import type { LensId } from '../../services/lenses/lensEngine';

import UpNextOverlay, { type UpNextConfig } from '../taleo/UpNextOverlay';
import { hostedStreamUrl, bunnyStreamUrl } from '../../services/video/playback';
export type PlayerContext = 'REELLO' | 'TALEO' | 'LOCAL' | 'ASSET_HQ';

export type PixelsLook =
  | 'none'
  | 'tealorange'
  | 'warm'
  | 'vivid'
  | 'moody'
  | 'noir'
  | 'vintage'
  | 'golden'
  | 'cyberpunk'
  | 'crt'
  | 'grain';

export type AudioDspPreset =
  | 'bypass'
  | 'dialogue'
  | 'bass'
  | 'spatial'
  | 'night';

export interface VideoPlaylistItem {
  id: string;
  title: string;
  url: string;
  duration?: number;
  thumbnailUrl?: string;
  subtitle?: string;
  file?: WindowsPickedFile;
  video?: Video;
}

export interface ReelloUniversalVideoPlayerProps {
  /** Source file when opened from Windows File Explorer or local picker */
  file?: WindowsPickedFile;
  /** Sibling files in the local directory (automatically forms a local playlist) */
  folderFiles?: WindowsPickedFile[];
  /** Video document if originating from Reello feed */
  video?: Video;
  /** Album / film document if originating from Taleo cinema */
  album?: Album;
  /** Direct URL override */
  src?: string;
  /** Mux playback ID */
  muxPlaybackId?: string;
  /** Title override */
  title?: string;
  /** Runtime context */
  context?: PlayerContext;
  /** Current signed-in user */
  currentUser?: any;
  /** Callback to close the player overlay */
  onClose?: () => void;
  /** The source was refused. Return true when a fresh one is on its way (an expired private link). */
  onSourceExpired?: () => boolean;
  /** Callback when navigating to an external link or related item */
  onNavigateToRelated?: (item: any) => void;
  /** Videos to play after this one (autoplay next). */
  queue?: Video[];
  /** A shared watch-party link: auto-join and follow that party. */
  partyId?: string;
  /** Local files are private. Sharing one means uploading it to Reello first; this starts that flow. */
  onUploadToReello?: (file: WindowsPickedFile) => void;
  /** Suggestions shown when the video ends, with a 20s do-nothing countdown that calls onTimeoutExit. */
  upNext?: UpNextConfig;
}

const LOOK_FILTERS: Record<PixelsLook, { label: string; filter: string; description: string }> = {
  none: { label: 'Bypass (Clean)', filter: 'none', description: 'Original native stream colors' },
  tealorange: { label: 'Teal & Orange', filter: 'contrast(1.15) saturate(1.25) hue-rotate(-6deg)', description: 'Hollywood blockbuster cinematic look' },
  warm: { label: 'Warm Film', filter: 'sepia(0.18) saturate(1.15) contrast(1.08) brightness(1.02)', description: 'Kodak 2383 motion picture print emulation' },
  vivid: { label: 'Vivid HDR', filter: 'contrast(1.22) saturate(1.35) brightness(1.04)', description: 'High-gamut punchy highlights' },
  moody: { label: 'Moody Blues', filter: 'contrast(1.16) saturate(0.85) brightness(0.94) hue-rotate(8deg)', description: 'Deep shadows and Nordic atmospheric blue' },
  noir: { label: 'Silver Noir', filter: 'grayscale(1) contrast(1.3) brightness(0.95)', description: 'High-contrast monochrome classic' },
  vintage: { label: 'Vintage 70s', filter: 'sepia(0.35) contrast(1.05) saturate(0.9) brightness(1.03)', description: 'Warm retro warmth with faded blacks' },
  golden: { label: 'Golden Hour', filter: 'sepia(0.25) saturate(1.28) contrast(1.1) hue-rotate(-12deg)', description: 'Sunset warmth and amber skin tones' },
  cyberpunk: { label: 'Cyberpunk', filter: 'contrast(1.25) saturate(1.4) hue-rotate(25deg)', description: 'Electric neon and deep purple saturation' },
  crt: { label: 'CRT Monitor', filter: 'contrast(1.1) brightness(1.05) saturate(1.1)', description: 'Retro cathode-ray simulation' },
  grain: { label: '35mm Film Grain', filter: 'contrast(1.08) brightness(1.02)', description: 'Analog motion picture emulsion texture' },
};

const AUDIO_PRESETS: Record<AudioDspPreset, { label: string; description: string; icon: string }> = {
  bypass: { label: 'Direct Stereo', description: 'Unmodified master output', icon: 'Direct' },
  dialogue: { label: 'Dialogue Clarity Lift', description: 'Enhances spoken vocal intelligibility (+6dB @ 2.8kHz)', icon: 'Vocal' },
  bass: { label: 'Bass Punch Sub', description: 'Cinema low-end weight (+7dB @ 85Hz)', icon: 'Bass' },
  spatial: { label: 'Spatial Cinema 3D', description: 'Surround soundstage expansion via phase widening', icon: '3D' },
  night: { label: 'Night Mode Dynamics', description: 'Compressed dynamic range: quiet whispers audible, tame explosions', icon: 'Night' },
};

function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const s = Math.floor(seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatTimecode(seconds: number, fps = 24): string {
  if (isNaN(seconds) || seconds < 0) return '00:00:00:00';
  const s = Math.floor(seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const frames = Math.floor((seconds - s) * fps);
  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}:${frames.toString().padStart(2, '0')}`;
}

/** A held film (data/heldFilms.ts) does not play for anyone who may not have it, wherever it was opened from. */
export const ReelloUniversalVideoPlayer: React.FC<ReelloUniversalVideoPlayerProps> = (props) => {
  const heldOpen = useHeldFilmsOpen();
  if (!heldOpen && (isHeldRecord(props.video) || isHeldRecord(props.album))) {
    return (
      <div className="flex h-full min-h-[60vh] flex-col items-center justify-center gap-4 bg-black p-8 text-center text-white" role="status">
        <p className="text-sm font-black uppercase tracking-widest">Not available</p>
        <p className="text-xs text-white/50">This film isn't available on your account right now.</p>
        {props.onClose && <button type="button" onClick={() => props.onClose?.()} className="rounded-xl bg-white/10 px-5 py-2 text-[10px] font-black uppercase tracking-widest">Back</button>}
      </div>
    );
  }
  return <UniversalVideoPlayer {...props} />;
};

const UniversalVideoPlayer: React.FC<ReelloUniversalVideoPlayerProps> = ({
  file: initialFile,
  folderFiles = [],
  video: initialVideo,
  album,
  src: initialSrc,
  muxPlaybackId: initialMuxId,
  queue: initialQueue,
  partyId: initialPartyId,
  onUploadToReello,
  title: initialTitle,
  context = initialFile ? 'LOCAL' : album ? 'TALEO' : 'REELLO',
  currentUser,
  onClose,
  onSourceExpired,
  onNavigateToRelated,
  upNext,
}) => {
  const [showUpNext, setShowUpNext] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  // Live lenses (viewer-local). The overlay reads pixels on the GPU, so the source must be CORS-clean:
  // Mux / same-origin play as they are; a plain cross-origin MP4 (archive.org films) is re-routed through
  // the same-origin range proxy once a lens is picked (lensProxy), resuming at the same moment.
  const [lensId, setLensId] = useState<LensId>('none');
  const [lensProxy, setLensProxy] = useState(false);
  const resumeAtRef = useRef(0);
  const [lensStatus, setLensStatus] = useState('');
  const [lensOpen, setLensOpen] = useState(false);
  const [showLocalShare, setShowLocalShare] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<any>(null);

  const [activeContext, setActiveContext] = useState<PlayerContext>(context);
  const [currentFile, setCurrentFile] = useState<WindowsPickedFile | undefined>(initialFile);
  const [currentVideo, setCurrentVideo] = useState<Video | undefined>(initialVideo);

  useEffect(() => {
    if (initialVideo) setCurrentVideo(initialVideo);
  }, [initialVideo]);

  useEffect(() => {
    if (initialFile) setCurrentFile(initialFile);
  }, [initialFile]);

  // ── Watch position: saved from the real <video>, restored when the same title opens again ──
  type Watched = Omit<WatchEntry, 'updatedAt' | 'completed' | 'positionSec' | 'durationSec' | 'positionUnknown'>;
  const watchingRef = useRef<Watched | null>(null);   // the title on screen now (set below, once it is known)
  const loadedRef = useRef<Watched | null>(null);     // the title whose bytes the <video> holds
  const lastSaveRef = useRef(0);
  const sourceExpiredRef = useRef(onSourceExpired);
  sourceExpiredRef.current = onSourceExpired;
  const savePosition = useCallback((el: HTMLVideoElement | null) => {
    const title = loadedRef.current;
    if (!el || !title || !isRealPosition(el.currentTime, el.duration)) return;
    lastSaveRef.current = Date.now();
    recordProgress({ ...title, positionSec: el.currentTime, durationSec: el.duration }).catch(() => {});
  }, []);

  const [resolvedServerMuxId, setResolvedServerMuxId] = useState<string>('');
  const [resolvedServerUrl, setResolvedServerUrl] = useState<string>('');
  const [resolvedProxyUrl, setResolvedProxyUrl] = useState<string>('');
  const [useProxyFallback, setUseProxyFallback] = useState(false);
  const [useEmbedFallback, setUseEmbedFallback] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);

  const [activeLook, setActiveLook] = useState<PixelsLook>('none');
  const [activeAudioPreset, setActiveAudioPreset] = useState<AudioDspPreset>('bypass');
  const [showLookMenu, setShowLookMenu] = useState(false);
  const [showAudioMenu, setShowAudioMenu] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const dialogueFilterRef = useRef<BiquadFilterNode | null>(null);
  const bassFilterRef = useRef<BiquadFilterNode | null>(null);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const pannerRef = useRef<StereoPannerNode | null>(null);

  const [availableAudioTracks, setAvailableAudioTracks] = useState<Array<{ id: number | string; label: string; language: string }>>([
    { id: 'main', label: 'Original Surround 5.1 / Stereo', language: 'en' },
    { id: 'commentary', label: 'Audio Description (AD) / Accessibility', language: 'en-ad' },
  ]);
  const [selectedAudioTrack, setSelectedAudioTrack] = useState<string | number>('main');
  const [showTrackMenu, setShowTrackMenu] = useState(false);

  const [hudVisible, setHudVisible] = useState(true);
  const hudTimeoutRef = useRef<any>(null);
  const lastHudResetRef = useRef<number>(0);
  const lastTimeUpdateRef = useRef<number>(0);

  const resetHudTimeout = useCallback(() => {
    const now = Date.now();
    setHudVisible(prev => (prev ? prev : true));
    // Throttle timer churn on continuous mousemove events while HUD is already visible
    if (now - lastHudResetRef.current < 250 && hudTimeoutRef.current) return;
    lastHudResetRef.current = now;
    if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current);
    if (isPlaying) {
      hudTimeoutRef.current = setTimeout(() => {
        setHudVisible(false);
        setShowLookMenu(false);
        setShowAudioMenu(false);
        setShowSpeedMenu(false);
        setShowTrackMenu(false);
      }, 4000);
    }
  }, [isPlaying]);

  // Start the hide timer as soon as playback starts; keep the controls up while paused.
  useEffect(() => {
    if (isPlaying) resetHudTimeout();
    else { if (hudTimeoutRef.current) clearTimeout(hudTimeoutRef.current); setHudVisible(true); }
  }, [isPlaying, resetHudTimeout]);

  const [playlist, setPlaylist] = useState<VideoPlaylistItem[]>([]);
  const [playlistIndex, setPlaylistIndex] = useState(0);
  const [isPlaylistDrawerOpen, setIsPlaylistDrawerOpen] = useState(false);
  const [isShuffle, setIsShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('all');

  const [showComments, setShowComments] = useState(false);
  const [commentsList, setCommentsList] = useState<any[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [includeTimestamp, setIncludeTimestamp] = useState(context === 'ASSET_HQ');

  // Identify public-domain / archival films so we can resolve verified streams & ensure background platform/Mux ingestion
  const cleanArchiveId = useMemo(() => {
    const rawId =
      (album as any)?.identifier ||
      (currentVideo as any)?.identifier ||
      (currentVideo?.ownerId === 'internet-archive' ||
      currentVideo?.ownerId === 'korean-film-archive' ||
      currentVideo?.ownerId === 'europeana' ||
      currentVideo?.ownerId === 'library-of-congress' ||
      currentVideo?.ownerId === 'plajah-public-domain' ||
      album?.ownerId === 'internet-archive' ||
      album?.ownerId === 'plajah-public-domain' ||
      String(currentVideo?.id || '').startsWith('public_domain_') ||
      String(album?.id || '').startsWith('public_domain_') ||
      ARCHIVE_FILM_ITEMS[String(currentVideo?.id || album?.id || '')]
        ? (currentVideo?.id || album?.id || '')
        : '');
    const cleaned = String(rawId || '').replace(/^public_domain_/, '').trim();
    if (/^(album_|vid_|video_)/i.test(cleaned)) return '';
    return cleaned;
  }, [album, currentVideo]);

  useEffect(() => {
    setResolvedServerMuxId('');
    setResolvedServerUrl('');
    setResolvedProxyUrl('');
    setUseProxyFallback(false);
    setUseEmbedFallback(false);

    if (!cleanArchiveId) return;
    let alive = true;

    const sh = getSelfHostedFilm(cleanArchiveId);
    if (sh?.muxPlaybackId) {
      setResolvedServerMuxId(sh.muxPlaybackId);
    } else if (sh?.isAvailable && sh.videoUrl) {
      setResolvedServerUrl(sh.videoUrl);
    }

    hydrateSelfHostedFilmsFromServer().then(() => {
      if (!alive) return;
      const latest = getSelfHostedFilm(cleanArchiveId);
      if (latest?.muxPlaybackId) setResolvedServerMuxId(latest.muxPlaybackId);
      else if (latest?.isAvailable && latest.videoUrl) setResolvedServerUrl(prev => prev || latest.videoUrl);
    });

    // Resolve from server and trigger background platform hosting + Mux ingestion
    fetch('/api/admin/film-ingest/ensure-on-platform', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: cleanArchiveId,
        title: currentVideo?.title || album?.title || initialTitle || cleanArchiveId,
        description: currentVideo?.description || album?.description || '',
        director: (album as any)?.director || album?.artist || currentVideo?.artist || '',
        year: (album as any)?.year || currentVideo?.movieMetadata?.releaseYear || '',
        runtime: (album as any)?.runtime || currentVideo?.movieMetadata?.duration || '',
        genre: currentVideo?.genre || album?.genre || 'Classic Cinema',
        thumbnailUrl: currentVideo?.thumbnailUrl || album?.coverImage || '',
        source: (album as any)?.source || (currentVideo as any)?.source || 'INTERNET_ARCHIVE',
        videoUrl: currentVideo?.url || (album as any)?.videoUrl || album?.customVideoUrl || album?.tracks?.[0]?.url || album?.tracks?.[0]?.videoUrl || '',
        sourceUrl: (album as any)?.sourceUrl || (currentVideo as any)?.sourceUrl || '',
        rights: (album as any)?.rights || 'Public Domain',
      }),
    })
      .then(async (res) => {
        if (!alive || !res.ok) return;
        const data = await res.json();
        if (data?.muxPlaybackId) {
          setResolvedServerMuxId(data.muxPlaybackId);
          registerSelfHostedFilm({
            identifier: cleanArchiveId,
            videoUrl: `https://stream.mux.com/${data.muxPlaybackId}.m3u8`,
            muxPlaybackId: data.muxPlaybackId,
            muxAssetId: data.muxAssetId,
            sourceType: 'MUX',
            isAvailable: true,
          });
        }
        if (data?.streamUrl) {
          setResolvedServerUrl(data.streamUrl);
        }
        if (data?.proxyUrl) {
          setResolvedProxyUrl(data.proxyUrl);
        }
      })
      .catch(() => {});

    // Also resolve directly from Archive.org metadata when applicable
    const hasArchiveItem =
      !!ARCHIVE_FILM_ITEMS[cleanArchiveId] ||
      ((album as any)?.source !== 'KOFA' &&
        (album as any)?.source !== 'EUROPEANA' &&
        currentVideo?.ownerId !== 'korean-film-archive' &&
        currentVideo?.ownerId !== 'europeana');

    if (hasArchiveItem) {
      getArchiveItemFiles(cleanArchiveId)
        .then((files) => {
          if (!alive) return;
          const url = getBestVideoUrl(cleanArchiveId, files);
          if (url) {
            setResolvedServerUrl((prev) => prev || url);
          }
        })
        .catch(() => {});
    }

    // Subscribe to Firestore public_domain video doc so when background Mux transcode finishes, we upgrade seamlessly
    let unsub: (() => void) | undefined;
    try {
      unsub = onSnapshot(doc(db, 'videos', `public_domain_${cleanArchiveId}`), (snap) => {
        if (!alive || !snap.exists()) return;
        const d = snap.data() as any;
        if (d?.muxPlaybackId) {
          setResolvedServerMuxId(d.muxPlaybackId);
        }
      });
    } catch {}

    return () => {
      alive = false;
      try { unsub?.(); } catch {}
    };
  }, [cleanArchiveId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (folderFiles && folderFiles.length > 0) {
      const videoItems: VideoPlaylistItem[] = folderFiles
        .filter(f => f.kind === 'VIDEO' || /\.(mp4|mov|m4v|webm|mkv|avi|mpg|mpeg|wmv|flv|ts)$/i.test(f.name))
        .map((f, idx) => ({
          id: `file_${idx}_${encodeURIComponent(f.name)}`,
          title: f.name.replace(/\.[^/.]+$/, ''),
          url: f.url,
          file: f,
          subtitle: `${Math.round(f.size / (1024 * 1024))} MB`,
        }));

      if (videoItems.length > 0) {
        setPlaylist(videoItems);
        if (currentFile) {
          const idx = videoItems.findIndex(i => i.file?.url === currentFile.url || i.title === currentFile.name.replace(/\.[^/.]+$/, ''));
          if (idx !== -1) setPlaylistIndex(idx);
        }
      }
    } else if (currentVideo && initialQueue && initialQueue.length > 0) {
      const toItem = (v: Video): VideoPlaylistItem => ({
        id: v.id,
        title: v.title || 'Reello Video',
        url: hostedStreamUrl(v),
        video: v,
        thumbnailUrl: v.thumbnailUrl,
        subtitle: v.ownerName || 'Creator',
      });
      const rest = initialQueue.filter(v => v.id !== currentVideo.id);
      setPlaylist([toItem(currentVideo), ...rest.map(toItem)]);
      setPlaylistIndex(0);
    } else if (currentVideo) {
      setPlaylist([{
        id: currentVideo.id,
        title: currentVideo.title || 'Reello Video',
        url: hostedStreamUrl(currentVideo),
        video: currentVideo,
        thumbnailUrl: currentVideo.thumbnailUrl,
        subtitle: currentVideo.ownerName || 'Creator',
      }]);
    }
  }, [folderFiles, currentFile, currentVideo]);

  const isEmbedOnlyUrl = useCallback((u?: string) => {
    if (!u) return false;
    return /youtube\.com|youtu\.be|youtube-nocookie\.com|archive\.org\/embed\//i.test(u);
  }, []);

  const effectiveMuxPlaybackId = useMemo(() => {
    if (isHeldRecord(album) || isHeldRecord(currentVideo)) return ''; // only ever on Mux, which is gone
    return (
      resolvedServerMuxId ||
      initialMuxId ||
      currentVideo?.muxPlaybackId ||
      (album as any)?.muxPlaybackId ||
      album?.tracks?.[0]?.muxPlaybackId ||
      ''
    );
  }, [resolvedServerMuxId, initialMuxId, currentVideo?.muxPlaybackId, album]);

  const resolvedUrl = useMemo(() => {
    if (useProxyFallback && (resolvedProxyUrl || cleanArchiveId)) {
      return resolvedProxyUrl || `/api/admin/film-ingest/proxy-stream/${encodeURIComponent(cleanArchiveId)}`;
    }
    // Bunny copy first (Mux is being retired); the Mux id stays as the fallback below.
    const bunnySrc = bunnyStreamUrl(currentVideo as any) || bunnyStreamUrl(album?.tracks?.[0] as any) || bunnyStreamUrl({ muxPlaybackId: effectiveMuxPlaybackId });
    if (bunnySrc) return bunnySrc;
    if (effectiveMuxPlaybackId) {
      return `https://stream.mux.com/${effectiveMuxPlaybackId}.m3u8`;
    }
    if (resolvedServerUrl && !isEmbedOnlyUrl(resolvedServerUrl)) {
      return resolvedServerUrl;
    }
    const plUrl = playlist[playlistIndex]?.url;
    if (plUrl && !isEmbedOnlyUrl(plUrl)) return plUrl;
    if (currentFile?.url) return currentFile.url;
    if (initialSrc && !isEmbedOnlyUrl(initialSrc)) return initialSrc;
    if (currentVideo?.url && !isEmbedOnlyUrl(currentVideo.url)) return currentVideo.url;
    const albumUrl =
      (album as any)?.videoUrl ||
      album?.customVideoUrl ||
      album?.tracks?.[0]?.url ||
      album?.tracks?.[0]?.videoUrl ||
      '';
    if (albumUrl && !isEmbedOnlyUrl(albumUrl)) return albumUrl;
    return '';
  }, [
    useProxyFallback,
    resolvedProxyUrl,
    cleanArchiveId,
    effectiveMuxPlaybackId,
    resolvedServerUrl,
    playlist,
    playlistIndex,
    currentFile,
    initialSrc,
    currentVideo,
    album,
    isEmbedOnlyUrl,
  ]);

  // What the <video> actually loads: resolvedUrl, or (lens on a cross-origin MP4) the same URL via /api/proxy.
  const playUrl = useMemo(() => {
    if (!lensProxy || !/^https?:/i.test(resolvedUrl) || resolvedUrl.includes('.m3u8') || resolvedUrl.includes('stream.mux.com')) return resolvedUrl;
    if (typeof window !== 'undefined' && resolvedUrl.startsWith(window.location.origin)) return resolvedUrl;
    return `/api/proxy?url=${encodeURIComponent(resolvedUrl)}`;
  }, [lensProxy, resolvedUrl]);

  const activeEmbedUrl = useMemo(() => {
    const raw =
      currentVideo?.embedUrl ||
      (album as any)?.embedUrl ||
      (isEmbedOnlyUrl(currentVideo?.url) ? currentVideo?.url : '') ||
      (isEmbedOnlyUrl((album as any)?.videoUrl) ? (album as any)?.videoUrl : '') ||
      (cleanArchiveId
        ? `https://archive.org/embed/${ARCHIVE_FILM_ITEMS[cleanArchiveId] || cleanArchiveId}?autoplay=1`
        : '');
    if (!raw) return '';
    if (raw.includes('youtube.com') || raw.includes('youtu.be') || raw.includes('youtube-nocookie.com')) {
      const match = raw.match(/(?:youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*)/);
      const ytId = match && match[1].length === 11 ? match[1] : '';
      const originParam = typeof window !== 'undefined' ? `&origin=${encodeURIComponent(window.location.origin)}` : '';
      if (ytId) return `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0&enablejsapi=1${originParam}`;
    }
    return raw;
  }, [currentVideo, album, cleanArchiveId, isEmbedOnlyUrl]);

  // Only force crossOrigin="anonymous" when streaming from Mux, same-origin (/api/...), or local blob/file.
  // Archive.org redirects across storage cluster nodes that do not always emit CORS headers on redirect hops,
  // which caused <video crossOrigin="anonymous"> to fail loading public-domain MP4s.
  const needsAnonymousCors = useMemo(() => {
    if (!playUrl) return false;
    if (playUrl.startsWith('/') || playUrl.startsWith('blob:') || playUrl.startsWith('data:') || playUrl.startsWith('file:')) {
      return true;
    }
    // Bunny Stream sends Access-Control-Allow-Origin: * like Mux, so it gets the same treatment.
    if (playUrl.includes('stream.mux.com') || /\.b-cdn\.net\//.test(playUrl) || playUrl.includes('firebasestorage.googleapis.com')) {
      return true;
    }
    if (typeof window !== 'undefined' && playUrl.startsWith(window.location.origin)) {
      return true;
    }
    return false;
  }, [playUrl]);

  const activeTitle = useMemo(() => {
    if (playlist[playlistIndex]?.title) return playlist[playlistIndex].title;
    if (currentFile?.name) return currentFile.name;
    if (initialTitle) return initialTitle;
    if (currentVideo?.title) return currentVideo.title;
    if (album?.title) return album.title;
    return 'Untitled Video';
  }, [playlist, playlistIndex, currentFile, initialTitle, currentVideo, album]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !playUrl) return;

    let isCancelled = false;
    const isM3u8 = playUrl.includes('.m3u8') || playUrl.includes('stream.mux.com');

    if (isM3u8) {
      (async () => {
        try {
          const { default: Hls } = await import('hls.js');
          if (isCancelled) return;

          if (Hls.isSupported()) {
            if (hlsRef.current) hlsRef.current.destroy();

            // Use platform-wide VOD HLS tuning (lowLatencyMode: false, bounded buffers,
            // conservative ABR startup, and automatic level step-down on dropped frames).
            const hls = new Hls(hlsTuning());
            hlsRef.current = hls;

            hls.loadSource(playUrl);
            hls.attachMedia(el);

            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              if (isCancelled) return;
              capLevelsToPanel(hls as any);
              if (hls.audioTracks && hls.audioTracks.length > 0) {
                setAvailableAudioTracks(
                  hls.audioTracks.map((t: any, i: number) => ({
                    id: i,
                    label: t.name || `Track ${i + 1} (${t.lang || 'audio'})`,
                    language: t.lang || 'en',
                  }))
                );
              }
              el.play().catch(() => {
                el.muted = true;
                el.play().catch(() => {});
              });
            });

            hls.on(Hls.Events.ERROR, (_: any, data: any) => {
              if (data.fatal) {
                if (data.response?.code === 403 && sourceExpiredRef.current?.()) return;
                console.warn('[UniversalVideoPlayer] HLS fatal error', data);
                if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
                else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
                else hls.destroy();
              } else if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
                // Step down one ABR level if the decoder or connection stalls mid-playback
                if (hls.currentLevel > 0) {
                  hls.nextLevel = hls.currentLevel - 1;
                }
              }
            });
          } else if (el.canPlayType('application/vnd.apple.mpegurl')) {
            el.src = playUrl;
            el.play().catch(() => {});
          }
        } catch (e) {
          console.error('[UniversalVideoPlayer] Error initializing HLS', e);
          el.src = playUrl;
          el.play().catch(() => {});
        }
      })();
    } else {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      el.src = playUrl;
      const resumeAt = resumeAtRef.current;
      resumeAtRef.current = 0;
      if (resumeAt > 0) el.addEventListener('loadedmetadata', () => { el.currentTime = resumeAt; }, { once: true });
      el.play().catch(() => {
        el.muted = true;
        el.play().catch(() => {});
      });
    }

    return () => {
      isCancelled = true;
      savePosition(el); // closing, or changing title: keep where this one got to
      loadedRef.current = null;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [playUrl]);

  const initAudioDsp = useCallback(() => {
    const el = videoRef.current;
    // Never attach createMediaElementSource to a cross-origin <video> without CORS enabled,
    // or Web Audio API will silence all audio output for the element.
    if (!el || audioCtxRef.current || !needsAnonymousCors) return;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      const source = ctx.createMediaElementSource(el);
      audioSourceRef.current = source;

      const dialogue = ctx.createBiquadFilter();
      dialogue.type = 'peaking';
      dialogue.frequency.value = 2800;
      dialogue.Q.value = 1.2;
      dialogue.gain.value = 0;
      dialogueFilterRef.current = dialogue;

      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 85;
      bass.gain.value = 0;
      bassFilterRef.current = bass;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = 0;
      comp.knee.value = 30;
      comp.ratio.value = 1;
      comp.attack.value = 0.003;
      comp.release.value = 0.25;
      compressorRef.current = comp;

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      pannerRef.current = panner;

      source.connect(dialogue);
      dialogue.connect(bass);
      bass.connect(comp);
      comp.connect(panner);
      panner.connect(ctx.destination);
    } catch (err) {
      console.warn('[UniversalVideoPlayer] Web Audio DSP initialization failed:', err);
    }
  }, [needsAnonymousCors]);

  useEffect(() => {
    if (!audioCtxRef.current) return;
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    const dialogue = dialogueFilterRef.current;
    const bass = bassFilterRef.current;
    const comp = compressorRef.current;

    if (!dialogue || !bass || !comp) return;

    if (activeAudioPreset === 'bypass') {
      dialogue.gain.value = 0;
      bass.gain.value = 0;
      comp.threshold.value = 0;
      comp.ratio.value = 1;
    } else if (activeAudioPreset === 'dialogue') {
      dialogue.gain.value = 6.5;
      bass.gain.value = -2;
      comp.threshold.value = -12;
      comp.ratio.value = 2.5;
    } else if (activeAudioPreset === 'bass') {
      dialogue.gain.value = 0;
      bass.gain.value = 7.5;
      comp.threshold.value = -6;
      comp.ratio.value = 2;
    } else if (activeAudioPreset === 'spatial') {
      dialogue.gain.value = 2;
      bass.gain.value = 3;
      comp.threshold.value = -10;
      comp.ratio.value = 2;
    } else if (activeAudioPreset === 'night') {
      dialogue.gain.value = 4;
      bass.gain.value = -4;
      comp.threshold.value = -26;
      comp.ratio.value = 12;
    }
  }, [activeAudioPreset]);

  const switchAudioTrack = useCallback((trackId: string | number) => {
    setSelectedAudioTrack(trackId);
    if (hlsRef.current && typeof trackId === 'number') {
      hlsRef.current.audioTrack = trackId;
    }
  }, []);

  useEffect(() => {
    if (currentVideo?.id) {
      const unsub = listenToVideoComments(currentVideo.id, (comments: any[]) => {
        // VideoComment.timestamp is when it was posted; mediaTimestamp (optional) is the spot in the video.
        setCommentsList(comments.map((c: any) => ({
          ...c,
          userName: c.userName || c.authorName || 'User',
          userPhoto: c.userPhoto || c.authorPhoto,
          createdAt: c.createdAt ?? c.timestamp,
        })));
      });
      return unsub;
    }

    const assetId = currentFile?.name || activeTitle;
    listHqComments(assetId)
      .then((notes) => {
        setCommentsList(
          notes.map(n => ({
            id: n.id,
            userName: n.authorName,
            userPhoto: n.authorPhoto,
            text: n.body,
            timestamp: (n as any).timeStartSeconds || null,
            createdAt: n.createdAt,
            isAssetNote: true,
          }))
        );
      })
      .catch(() => {
        setCommentsList([
          {
            id: 'note_1',
            userName: 'Director Note',
            text: 'Check color grading on skin tones in second act.',
            timestamp: 14.5,
            createdAt: Date.now() - 3600000,
            isAssetNote: true,
          }
        ]);
      });
  }, [currentVideo, currentFile, activeTitle]);

  const handlePostComment = async () => {
    if (!commentInput.trim()) return;
    setIsPostingComment(true);

    const timeToAttach = includeTimestamp ? currentTime : null;
    const bodyText = timeToAttach !== null
      ? `[${formatTime(timeToAttach)}] ${commentInput.trim()}`
      : commentInput.trim();

    try {
      if (currentVideo?.id && currentUser) {
        await postVideoComment(currentVideo.id, commentInput.trim(), undefined, undefined, timeToAttach ?? undefined);
      } else {
        const assetId = currentFile?.name || activeTitle;
        const fakeOrgAsset: OrgAsset = {
          id: assetId,
          scopeKind: 'PERSONAL',
          scopeId: currentUser?.uid || 'local',
          ownerUid: currentUser?.uid || 'local',
          ownerName: currentUser?.displayName || 'Editor',
          name: assetId,
          type: 'VIDEO',
          service: 'REELLO',
          status: 'DRAFT',
          scanStatus: 'CLEAN',
          versionCount: 1,
          storageBytes: 0,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        await addHqComment({
          assetId,
          versionId: 'v1',
          body: bodyText,
          timeStartSeconds: timeToAttach ?? undefined,
        }, fakeOrgAsset);

        setCommentsList(prev => [
          ...prev,
          {
            id: `local_${Date.now()}`,
            userName: currentUser?.displayName || 'You',
            userPhoto: currentUser?.photoURL,
            text: bodyText,
            timestamp: timeToAttach,
            createdAt: Date.now(),
            isAssetNote: true,
          }
        ]);
      }
      setCommentInput('');
    } catch (err) {
      console.error('[UniversalVideoPlayer] Failed to post note/comment:', err);
    } finally {
      setIsPostingComment(false);
    }
  };

  // The video actually on screen (the playlist can advance past the one we were opened with).
  const activeVideo = playlist[playlistIndex]?.video ?? currentVideo;
  // Files on this device and Asset HQ reviews are not watch history.
  const watchedId = !currentFile && context !== 'ASSET_HQ' ? activeVideo?.id || album?.id : undefined;
  watchingRef.current = watchedId ? {
    id: watchedId,
    kind: context === 'TALEO' ? 'TALEO' : 'VIDEO',
    title: activeVideo?.title || album?.title,
    thumbnailUrl: activeVideo?.thumbnailUrl || (activeVideo as any)?.coverImageUrl || album?.coverImage || undefined,
    ownerName: activeVideo?.artist || album?.artist || undefined,
    seriesId: activeVideo?.tvMetadata?.seriesTitle,
    worldId: activeVideo?.worldId,
    genre: activeVideo?.genre || album?.genre,
    category: activeVideo?.category,
    creatorId: activeVideo?.ownerId || album?.ownerId,
    tags: activeVideo?.tags,
  } : null;
  // what Colorize needs to look the film's colour script up (archive identifier first: story intel is keyed by it)
  const lensFilm = useMemo(() => {
    const id = cleanArchiveId || activeVideo?.id || currentVideo?.id;
    return id ? { id: String(id), title: activeTitle, year: (activeVideo as any)?.year ?? (album as any)?.year } : null;
  }, [cleanArchiveId, activeVideo, currentVideo?.id, activeTitle, album]);
  const canLens = !!playUrl;   // any real <video>: cross-origin MP4s switch to the proxy when a lens is picked
  const showEmbedIframe = (useEmbedFallback || (!resolvedUrl && !!activeEmbedUrl)) && !!activeEmbedUrl;
  // An embed never tells us the position, so it is listed as opened and nothing is made up.
  useEffect(() => {
    if (showEmbedIframe && watchingRef.current) recordOpened(watchingRef.current).catch(() => {});
  }, [showEmbedIframe, watchedId]);

  // Watch party (synchronized viewing): the host broadcasts, followers are slaved to the host.
  const [activePartyId, setActivePartyId] = useState<string | null>(initialPartyId ?? null);
  useEffect(() => { setActivePartyId(initialPartyId ?? null); }, [initialPartyId]);
  const party = useParty(activePartyId);
  const [partyInviteCopied, setPartyInviteCopied] = useState(false);

  const syncFollowerNow = useCallback(() => {
    const el = videoRef.current;
    if (!el || !activePartyId || !party.isFollower) return;
    const { targetPositionSec, shouldPlay } = party.getTarget();
    if (shouldResync(el.currentTime || 0, targetPositionSec, 0.8)) {
      try {
        el.currentTime = targetPositionSec;
        setCurrentTime(targetPositionSec);
      } catch { /* */ }
    }
    if (shouldPlay && el.paused) {
      el.play().then(() => setIsPlaying(true)).catch(() => {
        el.muted = true;
        setIsMuted(true);
        el.play().then(() => setIsPlaying(true)).catch(() => {});
      });
    } else if (!shouldPlay && !el.paused) {
      el.pause();
      setIsPlaying(false);
    }
  }, [activePartyId, party]);

  const togglePlay = () => {
    initAudioDsp();
    const el = videoRef.current;
    if (!el) return;
    if (activePartyId && party.isFollower) {
      syncFollowerNow();
      return;
    }
    if (el.paused) {
      el.play().catch(() => {});
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (timeInSeconds: number) => {
    const el = videoRef.current;
    if (!el) return;
    if (activePartyId && party.isFollower) {
      syncFollowerNow();
      return;
    }
    el.currentTime = Math.max(0, Math.min(duration, timeInSeconds));
    setCurrentTime(el.currentTime);
    if (activePartyId && party.isHost && activeVideo) {
      party.broadcast({ isPlaying: !el.paused, positionSec: el.currentTime || 0, contentId: activeVideo.id });
    }
  };

  const stepFrame = (deltaFrames: number, fps = 24) => {
    const el = videoRef.current;
    if (!el) return;
    if (activePartyId && party.isFollower) return;
    el.pause();
    setIsPlaying(false);
    el.currentTime = Math.max(0, Math.min(duration, el.currentTime + (deltaFrames / fps)));
    setCurrentTime(el.currentTime);
  };

  const handleNextTrack = () => {
    if (playlist.length <= 1) return;
    if (isShuffle) {
      const nextIdx = Math.floor(Math.random() * playlist.length);
      setPlaylistIndex(nextIdx);
    } else {
      setPlaylistIndex((playlistIndex + 1) % playlist.length);
    }
  };

  const handlePrevTrack = () => {
    if (playlist.length <= 1) return;
    setPlaylistIndex((playlistIndex - 1 + playlist.length) % playlist.length);
  };

  // Keep the fullscreen flag honest (Esc, F11, the browser UI all change it).
  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Taleo is a cinema experience: go full screen when it opens unless in a Watch Party (where Watch Party UI + Comments sit beneath).
  useEffect(() => {
    if (activeContext !== 'TALEO' || activePartyId) return;
    const el = containerRef.current;
    if (el && !document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {});
  }, []);

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    if (!activePartyId || !party.isHost || !activeVideo) return;
    const el = videoRef.current;
    if (!el) return;
    const push = () => party.broadcast({ isPlaying: !el.paused, positionSec: el.currentTime || 0, contentId: activeVideo.id });
    el.addEventListener('play', push);
    el.addEventListener('pause', push);
    el.addEventListener('seeked', push);
    push();
    const hb = setInterval(() => { if (!el.paused) push(); }, 4000);
    return () => {
      el.removeEventListener('play', push);
      el.removeEventListener('pause', push);
      el.removeEventListener('seeked', push);
      clearInterval(hb);
    };
  }, [activePartyId, party.isHost, activeVideo?.id, resolvedUrl]);

  useEffect(() => {
    if (!activePartyId || !party.isFollower) return;
    const apply = () => {
      const el = videoRef.current;
      if (!el) return;
      const { targetPositionSec, shouldPlay } = party.getTarget();
      if (shouldResync(el.currentTime || 0, targetPositionSec)) {
        try {
          el.currentTime = targetPositionSec;
          setCurrentTime(targetPositionSec);
        } catch { /* */ }
      }
      if (shouldPlay && el.paused) {
        el.play().then(() => setIsPlaying(true)).catch(() => {
          el.muted = true;
          setIsMuted(true);
          el.play().then(() => setIsPlaying(true)).catch(() => {});
        });
      } else if (!shouldPlay && !el.paused) {
        el.pause();
        setIsPlaying(false);
      }
    };
    apply();
    const iv = setInterval(apply, 600);
    return () => clearInterval(iv);
  }, [activePartyId, party.isFollower, party.playback?.seq, party.playback?.isPlaying, party.playback?.positionSec]);

  const startWatchParty = async () => {
    // A party record is readable by anyone with its link and carries the film's address: never a locker film.
    if (!activeVideo || activeVideo.isPersonalMedia) return;
    try {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      const id = await createParty({
        kind: 'WATCH',
        content: { type: 'VIDEO', id: activeVideo.id, title: activeVideo.title, thumbnail: activeVideo.thumbnailUrl || (activeVideo as any).coverImageUrl, url: activeVideo.url, muxPlaybackId: activeVideo.muxPlaybackId },
        initial: { positionSec: videoRef.current?.currentTime || 0, isPlaying: !videoRef.current?.paused },
      });
      setActivePartyId(id);
      const url = partyShareUrl(id);
      try {
        await navigator.clipboard?.writeText(url);
        setPartyInviteCopied(true);
        setTimeout(() => setPartyInviteCopied(false), 3000);
      } catch { /* */ }
      if (navigator.share) navigator.share({ title: `Watch "${activeVideo.title}" together on Plajah`, url }).catch(() => {});
    } catch (e) { console.error('start watch party failed', e); }
  };
  const leaveWatchParty = () => {
    if (party.isHost) party.end();
    setActivePartyId(null);
  };


  return (
    <div
      ref={containerRef}
      onMouseMove={resetHudTimeout}
      onTouchStart={resetHudTimeout}
      onKeyDown={resetHudTimeout}
      onClick={resetHudTimeout}
      className={`relative w-full h-full min-h-screen bg-[#07090E] text-white flex flex-col select-none ${activePartyId && !isFullscreen ? 'overflow-y-auto' : 'overflow-hidden'} ${isPlaying && !hudVisible ? 'cursor-none' : ''}`}
      style={{ ['--ua' as any]: activeContext === 'LOCAL' ? '#F5B301' : '#D40055', ['--ub' as any]: activeContext === 'LOCAL' ? '#F5B301' : '#A020F0' }}
    >
      {showUpNext && upNext && <UpNextOverlay {...upNext} />}
      {activeLook === 'crt' && (
        <div className="pointer-events-none absolute inset-0 z-20 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.35)_50%)] bg-[length:100%_4px] opacity-60" />
      )}
      {activeLook === 'grain' && (
        <div className="pointer-events-none absolute inset-0 z-20 opacity-20 mix-blend-overlay bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:16px_16px]" />
      )}

      {showLocalShare && (
        <div className="absolute inset-0 z-[60] flex items-center justify-center p-6 bg-black/70 backdrop-blur-sm" onClick={() => setShowLocalShare(false)}>
          <div role="dialog" aria-label="Share this video" onClick={e => e.stopPropagation()}
            className="w-full max-w-md rounded-[2rem] border border-white/10 bg-[#0a0a0a] p-8 shadow-2xl">
            <p className="text-[10px] font-black uppercase tracking-[0.3em] text-white/40 mb-2">Share this video</p>
            <h3 className="text-xl font-black mb-3">Upload it to Reello to share it?</h3>
            <p className="text-sm text-white/65 leading-relaxed mb-6">
              This video is on your device and stays private. To share it, it has to be uploaded to Reello first.
              Before it uploads, you will be asked to confirm that you own it or have the rights to share it.
            </p>
            <div className="flex gap-3">
              <button onClick={() => setShowLocalShare(false)}
                className="flex-1 py-3 rounded-full border border-white/15 text-[11px] font-black uppercase tracking-widest text-white/60 hover:text-white">Not now</button>
              <button
                onClick={() => { const f = playlist[playlistIndex]?.file ?? currentFile; setShowLocalShare(false); if (f) onUploadToReello?.(f); }}
                className="flex-1 py-3 rounded-full text-[11px] font-black uppercase tracking-widest text-white"
                style={{ background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' }}>Yes, upload to Reello</button>
            </div>
          </div>
        </div>
      )}

      <div className={`relative flex items-center justify-center bg-black overflow-hidden ${activePartyId && !isFullscreen ? 'w-full aspect-video max-h-[65vh] shrink-0' : 'flex-1'}`}>
        {showEmbedIframe ? (
          <iframe
            src={activeEmbedUrl}
            title={activeTitle}
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            style={{ filter: LOOK_FILTERS[activeLook].filter }}
            className={`w-full h-full border-0 ${activeContext === 'TALEO' ? 'max-h-[92vh]' : 'max-h-full'}`}
          />
        ) : (
          <video
            ref={videoRef}
            crossOrigin={needsAnonymousCors ? 'anonymous' : undefined}
            playsInline
            style={activeLook !== 'none' ? { filter: LOOK_FILTERS[activeLook].filter } : undefined}
            onPlay={() => { setIsPlaying(true); setIsBuffering(false); setShowUpNext(false); }}
            onPause={() => { setIsPlaying(false); savePosition(videoRef.current); }}
            onTimeUpdate={() => {
              const el = videoRef.current;
              if (!el) return;
              const t = el.currentTime;
              if (Math.abs(t - lastTimeUpdateRef.current) >= 0.25) {
                lastTimeUpdateRef.current = t;
                setCurrentTime(t);
              }
              if (Date.now() - lastSaveRef.current >= SAVE_EVERY_MS) savePosition(el);
            }}
            onLoadedMetadata={() => {
              setIsBuffering(false);
              const el = videoRef.current;
              if (!el) return;
              setDuration(el.duration);
              loadedRef.current = watchingRef.current;
              // In a party the host decides the position.
              const from = loadedRef.current && !activePartyId ? resumeTarget(getResumePosition(loadedRef.current.id), el.duration) : 0;
              if (from > 0) { el.currentTime = from; setCurrentTime(from); }
            }}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => setIsBuffering(false)}
            onError={() => {
              setIsBuffering(false);
              if (cleanArchiveId && !useProxyFallback) {
                console.warn(`[UniversalVideoPlayer] Direct stream failed for ${cleanArchiveId}, switching to platform proxy stream...`);
                setUseProxyFallback(true);
              } else if (activeEmbedUrl && !useEmbedFallback) {
                console.warn(`[UniversalVideoPlayer] Fallback to archival embed player for ${activeTitle}`);
                setUseEmbedFallback(true);
              }
            }}
            onEnded={() => {
              savePosition(videoRef.current); // at the end: marks it watched
              if (repeatMode === 'one') {
                if (videoRef.current) {
                  videoRef.current.currentTime = 0;
                  videoRef.current.play().catch(() => {});
                }
              } else if (upNext?.items.length && playlist.length <= 1) {
                setShowUpNext(true);
              } else {
                handleNextTrack();
              }
            }}
            onClick={togglePlay}
            className={`w-full h-full object-contain cursor-pointer transition-all duration-300 ${
              activeContext === 'TALEO' ? 'max-h-[92vh]' : 'max-h-full'
            }`}
          />
        )}
        {/* mount only once the source is CORS-clean: one cross-origin frame would taint the overlay for good */}
        {!showEmbedIframe && canLens && needsAnonymousCors && lensId !== 'none' && (
          <LensVideoOverlay videoRef={videoRef} lens={lensId} fit="contain" onStatus={setLensStatus} film={lensFilm} sourceUrl={playUrl} />
        )}
        {!showEmbedIframe && canLens && lensOpen && (
          <div className="absolute right-3 bottom-24 z-40 w-72 max-w-[90%] rounded-xl bg-[#0F131C]/95 border border-white/15 p-2 shadow-2xl backdrop-blur-xl">
            <LensPicker value={lensId} onChange={id => {
              setLensId(id);
              if (id === 'none') setLensStatus('');
              else if (!needsAnonymousCors && !lensProxy) { resumeAtRef.current = videoRef.current?.currentTime || 0; setLensProxy(true); }
            }} status={lensStatus} />
          </div>
        )}

        {!showEmbedIframe && isBuffering && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-sm z-30">
            <div className="w-12 h-12 border-4 border-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-t-amber-500 rounded-full animate-spin" />
          </div>
        )}

        {!showEmbedIframe && !isPlaying && !isBuffering && (
          <motion.button
            initial={{ scale: 0.8, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.8, opacity: 0 }}
            onClick={togglePlay}
            className="absolute z-30 w-20 h-20 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/20 flex items-center justify-center text-white transition-all shadow-2xl hover:scale-105"
          >
            <Play size={36} className="ml-1 text-[var(--ua)]" />
          </motion.button>
        )}

        {activeContext === 'REELLO' && (
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className={`absolute right-4 bottom-28 z-30 flex flex-col items-center gap-4 text-white transition-opacity duration-300 ${hudVisible || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
          >
            <button
              onClick={() => {}}
              className="min-w-[48px] min-h-[48px] px-2 py-1.5 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 backdrop-blur-md flex flex-col items-center justify-center gap-0.5 transition-all group"
            >
              <Heart size={20} className="text-white/85 group-hover:text-rose-500 group-hover:scale-110 transition-all" />
              <span className="text-[11px] font-bold text-white/85 leading-none">Like</span>
            </button>

            <button
              onClick={() => setShowComments(!showComments)}
              className={`min-w-[48px] min-h-[48px] px-2 py-1.5 rounded-full border backdrop-blur-md flex flex-col items-center justify-center gap-0.5 transition-all group ${
                showComments ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-[color-mix(in_srgb,var(--ua)_60%,transparent)] text-[var(--ua)]' : 'bg-black/55 hover:bg-black/80 border-white/15 text-white/85'
              }`}
            >
              <MessageCircle size={20} className="group-hover:scale-110 transition-all" />
              <span className="text-[11px] font-bold leading-none">{commentsList.length}</span>
            </button>

            {/* The owner edits details and reviews Story Intelligence (blog post, Shorts, listings) right from the video. */}
            {activeVideo?.id && currentUser?.uid && (activeVideo as any).ownerId === currentUser.uid && (
              <>
                <button
                  onClick={() => openVideoStudio(activeVideo.id, 'details')}
                  aria-label="Edit details"
                  className="min-w-[48px] min-h-[48px] px-2 py-1.5 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 backdrop-blur-md flex flex-col items-center justify-center gap-0.5 transition-all group"
                >
                  <Pencil size={19} className="text-white/85 group-hover:text-[var(--ub)] group-hover:scale-110 transition-all" />
                  <span className="text-[11px] font-bold text-white/85 leading-none">Edit</span>
                </button>
                <button
                  onClick={() => openVideoStudio(activeVideo.id, 'intel')}
                  aria-label="Story Intelligence"
                  className="min-w-[48px] min-h-[48px] px-2 py-1.5 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 backdrop-blur-md flex flex-col items-center justify-center gap-0.5 transition-all group"
                >
                  <Sparkles size={19} className="text-white/85 group-hover:text-[var(--ua)] group-hover:scale-110 transition-all" />
                  <span className="text-[11px] font-bold text-white/85 leading-none">Story</span>
                </button>
              </>
            )}

            {/* Local file: private, so sharing means uploading to Reello first (with the rights declaration). */}
            {activeContext === 'LOCAL' && (playlist[playlistIndex]?.file ?? currentFile) && onUploadToReello && (
              <button
                onClick={() => setShowLocalShare(true)}
                aria-label="Share"
                className="min-w-[48px] min-h-[48px] px-2 py-1.5 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 backdrop-blur-md flex flex-col items-center justify-center gap-0.5 transition-all group"
              >
                <Share2 size={20} className="text-white/85 group-hover:text-[var(--ub)] group-hover:scale-110 transition-all" />
                <span className="text-[11px] font-bold text-white/85 leading-none">Share</span>
              </button>
            )}
            {/* Platform share (copy / social / Post to Plajah / Show Mode). Online videos only: local files are private. */}
            {activeVideo && !activeVideo.isPersonalMedia && (activeContext === 'REELLO' || activeContext === 'TALEO') && (
              <ShareButton
                title={activeVideo.title || activeTitle}
                text={`Check out ${activeVideo.title || activeTitle} on Plajah`}
                url={buildShareUrl('video', activeVideo.id)}
                imageUrl={activeVideo.thumbnailUrl || (activeVideo as any).coverImageUrl}
                artist={(activeVideo as any).ownerName || (activeVideo as any).artist}
                contentType={(activeVideo as any).isCinema || /cinema|film|movie/i.test((activeVideo as any).genre || '') ? 'movie' : 'video'}
                ctaText={(activeVideo as any).isCinema || /cinema|film|movie/i.test((activeVideo as any).genre || '') ? '▶ STREAM FILM ON TALEO' : '▶ WATCH FULL CLIP ON PLAJAH'}
                plajahLabel="Post to Plajah feed"
                onPostToPlajah={currentUser ? async () => {
                  const pid = effectiveMuxPlaybackId || (activeVideo as any).muxPlaybackId || undefined;
                  await createPost({
                    text: `🎬 ${activeVideo.title}`,
                    media: [{
                      type: 'VIDEO',
                      url: bunnyStreamUrl(activeVideo as any) || (pid ? `https://stream.mux.com/${pid}.m3u8` : (activeVideo.url || '')),
                      id: activeVideo.id,
                      title: activeVideo.title,
                      thumbnail: activeVideo.thumbnailUrl || (activeVideo as any).coverImageUrl,
                      muxPlaybackId: pid,
                    }],
                  } as any);
                } : undefined}
                className="min-w-[48px] min-h-[48px] px-2 py-1.5 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 backdrop-blur-md flex flex-col items-center justify-center gap-0.5 transition-all group"
              >
                <Share2 size={20} className="text-white/85 group-hover:text-[var(--ub)] group-hover:scale-110 transition-all" />
                <span className="text-[11px] font-bold text-white/85 leading-none">Share</span>
              </ShareButton>
            )}

            <button
              onClick={() => setIsPlaylistDrawerOpen(true)}
              className="min-w-[48px] min-h-[48px] px-2 py-1.5 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 backdrop-blur-md flex flex-col items-center justify-center gap-0.5 transition-all group"
            >
              <List size={20} className="text-white/85 group-hover:text-[var(--ua)] group-hover:scale-110 transition-all" />
              <span className="text-[11px] font-bold text-white/85 leading-none">Queue</span>
            </button>
          </motion.div>
        )}

        <AnimatePresence>
          {hudVisible && (
            <motion.header
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="absolute top-0 inset-x-0 z-40 p-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent flex items-center justify-between pointer-events-auto backdrop-blur-[2px]"
            >
              <div className="flex items-center gap-3">
                {onClose && (
                  <button
                    onClick={onClose}
                    className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 flex items-center justify-center text-white transition-all"
                    title="Close player"
                  >
                    <ArrowLeft size={18} />
                  </button>
                )}

                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-sm md:text-base font-semibold text-white tracking-wide truncate max-w-md">
                      {activeTitle}
                    </h1>
                    <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] text-[var(--ua)] border border-[color-mix(in_srgb,var(--ua)_40%,transparent)]">
                      {activeContext === 'LOCAL' && 'Desktop File'}
                      {activeContext === 'REELLO' && 'Reello Universal'}
                      {activeContext === 'TALEO' && 'Cinema'}
                      {activeContext === 'ASSET_HQ' && 'Asset HQ QC'}
                    </span>
                  </div>

                  {currentFile?.folderPath && (
                    <p className="text-[11px] text-white/50 truncate max-w-lg">
                      {currentFile.folderPath}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center bg-black/40 border border-white/10 rounded-lg p-0.5 text-xs">
                  {(['REELLO', 'TALEO', 'LOCAL', 'ASSET_HQ'] as PlayerContext[]).map((ctx) => (
                    <button
                      key={ctx}
                      onClick={() => setActiveContext(ctx)}
                      className={`px-2.5 py-1 rounded text-[10px] font-medium transition-all ${
                        activeContext === ctx
                          ? 'bg-[var(--ua)] text-black font-semibold shadow-sm'
                          : 'text-white/60 hover:text-white'
                      }`}
                    >
                      {ctx === 'LOCAL' ? 'Local' : ctx === 'ASSET_HQ' ? 'QC/HQ' : ctx}
                    </button>
                  ))}
                </div>

                {!activePartyId && activeVideo && !activeVideo.isPersonalMedia && (activeContext === 'REELLO' || activeContext === 'TALEO') && (
                  <button
                    onClick={() => currentUser ? startWatchParty() : alert('Sign in to host a watch party.')}
                    title="Watch Party" aria-label="Watch Party"
                    className="h-8 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 transition-all bg-[#D40055]/15 hover:bg-[#D40055]/25 border-[#D40055]/40 text-[#ff9cc4]"
                  >
                    <Users size={14} />
                    <span className="hidden sm:inline font-medium">Watch Party</span>
                  </button>
                )}

                {canLens && (
                  <button
                    onClick={() => setLensOpen(o => !o)}
                    aria-label="Lenses" aria-pressed={lensOpen} title="Lenses"
                    className={`h-8 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 transition-all ${
                      lensId !== 'none'
                        ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-[color-mix(in_srgb,var(--ua)_50%,transparent)] text-[var(--ua)]'
                        : 'bg-white/10 hover:bg-white/20 border-white/10 text-white/90'
                    }`}
                  >
                    <Sparkles size={14} className="text-[var(--ua)]" />
                    <span className="hidden sm:inline font-medium">Lenses</span>
                  </button>
                )}

                <div className="relative">
                  <button
                    onClick={() => {
                      setShowLookMenu(!showLookMenu);
                      setShowAudioMenu(false);
                      setShowTrackMenu(false);
                    }}
                    className={`h-8 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 transition-all ${
                      activeLook !== 'none'
                        ? 'bg-[color-mix(in_srgb,var(--ub)_20%,transparent)] border-[color-mix(in_srgb,var(--ub)_50%,transparent)] text-[var(--ub)]'
                        : 'bg-white/10 hover:bg-white/20 border-white/10 text-white/90'
                    }`}
                  >
                    <Sparkles size={14} className="text-[var(--ub)]" />
                    <span className="hidden sm:inline font-medium">
                      {LOOK_FILTERS[activeLook].label}
                    </span>
                  </button>

                  {showLookMenu && (
                    <div className="absolute right-0 mt-2 w-64 rounded-xl bg-[#0F131C]/95 border border-white/15 p-2 shadow-2xl backdrop-blur-xl z-50">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-white/40 px-2 py-1">
                        Pixels Visual Look Filters
                      </div>
                      <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
                        {(Object.keys(LOOK_FILTERS) as PixelsLook[]).map((key) => (
                          <button
                            key={key}
                            onClick={() => {
                              setActiveLook(key);
                              setShowLookMenu(false);
                            }}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-all ${
                              activeLook === key
                                ? 'bg-[color-mix(in_srgb,var(--ub)_20%,transparent)] text-[var(--ub)] border border-[color-mix(in_srgb,var(--ub)_30%,transparent)] font-medium'
                                : 'text-white/80 hover:bg-white/10'
                            }`}
                          >
                            <div>
                              <div>{LOOK_FILTERS[key].label}</div>
                              <div className="text-[10px] text-white/40">{LOOK_FILTERS[key].description}</div>
                            </div>
                            {activeLook === key && <Check size={14} className="text-[var(--ub)]" />}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="relative">
                  <button
                    onClick={() => {
                      initAudioDsp();
                      setShowAudioMenu(!showAudioMenu);
                      setShowLookMenu(false);
                      setShowTrackMenu(false);
                    }}
                    className={`h-8 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 transition-all ${
                      activeAudioPreset !== 'bypass'
                        ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-[color-mix(in_srgb,var(--ua)_50%,transparent)] text-[var(--ua)]'
                        : 'bg-white/10 hover:bg-white/20 border-white/10 text-white/90'
                    }`}
                  >
                    <Sliders size={14} className="text-[var(--ua)]" />
                    <span className="hidden sm:inline font-medium">
                      {AUDIO_PRESETS[activeAudioPreset].label}
                    </span>
                  </button>

                  {showAudioMenu && (
                    <div className="absolute right-0 mt-2 w-72 rounded-xl bg-[#0F131C]/95 border border-white/15 p-2 shadow-2xl backdrop-blur-xl z-50">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-white/40 px-2 py-1">
                        CrossOver Audio DSP Engine
                      </div>
                      <div className="space-y-1">
                        {(Object.keys(AUDIO_PRESETS) as AudioDspPreset[]).map((key) => (
                          <button
                            key={key}
                            onClick={() => {
                              setActiveAudioPreset(key);
                              setShowAudioMenu(false);
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-lg text-xs flex items-center justify-between transition-all ${
                              activeAudioPreset === key
                                ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] text-[var(--ua)] border border-[color-mix(in_srgb,var(--ua)_30%,transparent)] font-medium'
                                : 'text-white/80 hover:bg-white/10'
                            }`}
                          >
                            <div>
                              <div className="font-medium">{AUDIO_PRESETS[key].label}</div>
                              <div className="text-[10px] text-white/40 leading-tight">{AUDIO_PRESETS[key].description}</div>
                            </div>
                            {activeAudioPreset === key && <Check size={14} className="text-[var(--ua)] shrink-0 ml-2" />}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="relative">
                  <button
                    onClick={() => {
                      setShowTrackMenu(!showTrackMenu);
                      setShowLookMenu(false);
                      setShowAudioMenu(false);
                    }}
                    className="h-8 w-8 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10 flex items-center justify-center text-white/90 transition-all"
                    title="Audio Tracks & Languages"
                  >
                    <Headphones size={15} />
                  </button>

                  {showTrackMenu && (
                    <div className="absolute right-0 mt-2 w-64 rounded-xl bg-[#0F131C]/95 border border-white/15 p-2 shadow-2xl backdrop-blur-xl z-50">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-white/40 px-2 py-1">
                        Audio Channels & Streams
                      </div>
                      <div className="space-y-1">
                        {availableAudioTracks.map((tr) => (
                          <button
                            key={tr.id}
                            onClick={() => {
                              switchAudioTrack(tr.id);
                              setShowTrackMenu(false);
                            }}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-all ${
                              selectedAudioTrack === tr.id
                                ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30 font-medium'
                                : 'text-white/80 hover:bg-white/10'
                            }`}
                          >
                            <span className="truncate">{tr.label}</span>
                            {selectedAudioTrack === tr.id && <Check size={14} className="text-purple-400 ml-2" />}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  onClick={() => setIsPlaylistDrawerOpen(!isPlaylistDrawerOpen)}
                  className={`h-8 px-2.5 rounded-lg border text-xs flex items-center gap-1.5 transition-all ${
                    isPlaylistDrawerOpen
                      ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-[color-mix(in_srgb,var(--ua)_50%,transparent)] text-[var(--ua)]'
                      : 'bg-white/10 hover:bg-white/20 border-white/10 text-white/90'
                  }`}
                  title="Video Queue & Playlist"
                >
                  <List size={14} />
                  <span className="font-semibold">{playlist.length}</span>
                </button>
              </div>
            </motion.header>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {hudVisible && (
            <motion.footer
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="absolute bottom-0 inset-x-0 z-40 p-4 bg-gradient-to-t from-black/90 via-black/50 to-transparent flex flex-col gap-2 pointer-events-auto backdrop-blur-[2px]"
            >
              <div className="flex items-center gap-3 group">
                <span className="text-xs font-mono text-white/70 w-12 text-right tabular-nums">
                  {activeContext === 'ASSET_HQ' ? formatTimecode(currentTime) : formatTime(currentTime)}
                </span>

                <div className="relative flex-1 flex items-center h-4 cursor-pointer">
                  <input
                    type="range"
                    min={0}
                    max={duration || 100}
                    step={0.1}
                    value={currentTime}
                    onChange={(e) => handleSeek(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[var(--ua)] hover:h-2 transition-all"
                  />
                </div>

                <span className="text-xs font-mono text-white/50 w-12 tabular-nums">
                  {activeContext === 'ASSET_HQ' ? formatTimecode(duration) : formatTime(duration)}
                </span>
              </div>

              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-3">
                  <button
                    onClick={handlePrevTrack}
                    disabled={playlist.length <= 1}
                    className="text-white/70 hover:text-white disabled:opacity-30 transition-all"
                    title="Previous video"
                  >
                    <SkipBack size={20} />
                  </button>

                  <button
                    onClick={togglePlay}
                    className="w-10 h-10 rounded-full bg-[var(--ua)] hover:bg-[var(--ua)] text-black flex items-center justify-center transition-all shadow-lg hover:scale-105"
                    title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                  >
                    {isPlaying ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
                  </button>

                  <button
                    onClick={handleNextTrack}
                    disabled={playlist.length <= 1}
                    className="text-white/70 hover:text-white disabled:opacity-30 transition-all"
                    title="Next video"
                  >
                    <SkipForward size={20} />
                  </button>

                  {activeContext === 'ASSET_HQ' && (
                    <div className="flex items-center gap-1 ml-2 px-2 py-1 rounded-lg bg-white/10 border border-white/10 text-xs">
                      <button
                        onClick={() => stepFrame(-1)}
                        className="px-1.5 py-0.5 hover:bg-white/10 rounded text-white/80"
                        title="Step backward 1 frame"
                      >
                        -1 Frame
                      </button>
                      <button
                        onClick={() => stepFrame(1)}
                        className="px-1.5 py-0.5 hover:bg-white/10 rounded text-white/80"
                        title="Step forward 1 frame"
                      >
                        +1 Frame
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-2 ml-2 group">
                    <button
                      onClick={() => {
                        const el = videoRef.current;
                        if (!el) return;
                        el.muted = !isMuted;
                        setIsMuted(!isMuted);
                      }}
                      className="text-white/70 hover:text-white transition-all"
                    >
                      {isMuted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setVolume(val);
                        setIsMuted(false);
                        if (videoRef.current) {
                          videoRef.current.volume = val;
                          videoRef.current.muted = false;
                        }
                      }}
                      className="w-16 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-[var(--ua)]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="relative">
                    <button
                      onClick={() => setShowSpeedMenu(!showSpeedMenu)}
                      className="text-xs px-2 py-1 rounded bg-white/10 hover:bg-white/20 border border-white/10 text-white/80 font-mono"
                    >
                      {playbackSpeed}x
                    </button>
                    {showSpeedMenu && (
                      <div className="absolute bottom-full mb-2 right-0 bg-[#0F131C]/95 border border-white/15 p-1 rounded-lg shadow-xl z-50 flex flex-col gap-0.5">
                        {[0.5, 0.75, 1, 1.25, 1.5, 2].map((spd) => (
                          <button
                            key={spd}
                            onClick={() => {
                              setPlaybackSpeed(spd);
                              if (videoRef.current) videoRef.current.playbackRate = spd;
                              setShowSpeedMenu(false);
                            }}
                            className={`px-3 py-1 rounded text-xs text-left ${
                              playbackSpeed === spd ? 'bg-[var(--ua)] text-black font-bold' : 'text-white/80 hover:bg-white/10'
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    onClick={() => setShowComments(!showComments)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-all ${
                      showComments
                        ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-[color-mix(in_srgb,var(--ua)_50%,transparent)] text-[var(--ua)]'
                        : 'bg-white/10 hover:bg-white/20 border-white/10 text-white/80'
                    }`}
                  >
                    <MessageCircle size={14} />
                    <span className="hidden sm:inline">
                      {activeContext === 'ASSET_HQ' ? 'Review Notes' : 'Comments'} ({commentsList.length})
                    </span>
                  </button>

                  <button
                    onClick={toggleFullscreen}
                    className="text-white/70 hover:text-white transition-all p-1"
                    title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  >
                    {isFullscreen ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
                  </button>
                </div>
              </div>
            </motion.footer>
          )}
        </AnimatePresence>
      </div>

      {/* ── WATCH PARTY UI + COMMENT SECTION BENEATH PLAYER ── */}
      {activePartyId && !isFullscreen && (
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-5 shrink-0">
          <div className="rounded-3xl border border-[#D40055]/35 bg-gradient-to-br from-[#160B24]/95 via-[#0E0E1A]/95 to-[#1F0918]/95 p-5 shadow-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative flex items-center justify-center w-10 h-10 rounded-2xl bg-gradient-to-br from-[#6B0099] to-[#D40055] text-white shrink-0">
                  <Radio size={18} />
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0E0E1A] animate-pulse" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-black uppercase tracking-[0.2em] text-white">
                      {party.party?.clubName ? `${party.party.clubName} · Watch Party` : 'Live Watch Party'}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-[10px] font-black uppercase tracking-widest">
                      <Users size={11} />
                      {party.viewerCount} {party.viewerCount === 1 ? 'person' : 'people'} watching along
                    </span>
                  </div>
                  <p className="text-xs text-white/65 truncate mt-0.5">
                    {party.isHost
                      ? 'You are hosting · Everyone stays synced to your playback'
                      : `Synced to ${party.party?.hostName || 'the host'} · Playback follows host automatically`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {party.isFollower && (
                  <button
                    onClick={syncFollowerNow}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white text-[10px] font-black uppercase tracking-widest transition-all"
                  >
                    <RotateCcw size={12} /> Sync to Host
                  </button>
                )}
                <button
                  onClick={async () => {
                    const u = partyShareUrl(activePartyId);
                    try {
                      await navigator.clipboard?.writeText(u);
                      setPartyInviteCopied(true);
                      setTimeout(() => setPartyInviteCopied(false), 2500);
                    } catch { /* */ }
                    if (navigator.share) navigator.share({ title: `Watch "${activeVideo?.title || activeTitle}" together on Plajah`, url: u }).catch(() => {});
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-[#6B0099] to-[#D40055] hover:opacity-95 text-white text-[10px] font-black uppercase tracking-widest transition-all"
                >
                  {partyInviteCopied ? <Check size={12} /> : <Share2 size={12} />}
                  {partyInviteCopied ? 'Link Copied' : 'Invite Link'}
                </button>
                <button
                  onClick={leaveWatchParty}
                  className="px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-red-500/25 border border-white/15 text-white/80 hover:text-red-200 text-[10px] font-black uppercase tracking-widest transition-all"
                >
                  {party.isHost ? 'End Party' : 'Leave'}
                </button>
              </div>
            </div>

            {/* Joined people below */}
            <div className="pt-3 border-t border-white/10">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white/55 flex items-center gap-1.5">
                  <Users size={12} className="text-[#ff9cc4]" />
                  Joined People ({party.people.length})
                </span>
                <span className="text-[10px] font-bold text-emerald-300/80">
                  {party.viewerCount} watching along live
                </span>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {party.people.map(person => {
                  const isPersonHost = person.uid === party.party?.hostId;
                  return (
                    <div
                      key={person.uid}
                      className={`flex items-center gap-2 px-3 py-1.5 rounded-full border shrink-0 ${
                        isPersonHost
                          ? 'bg-[#D40055]/20 border-[#D40055]/50 text-white'
                          : 'bg-white/[0.05] border-white/10 text-white/85'
                      }`}
                    >
                      <div className="relative w-6 h-6 rounded-full bg-white/15 overflow-hidden flex items-center justify-center text-[10px] font-black">
                        {person.photo ? (
                          <img src={person.photo} alt={person.name} className="w-full h-full object-cover" />
                        ) : (
                          (person.name || 'G')[0]?.toUpperCase()
                        )}
                        <span className="absolute bottom-0 right-0 w-1.5 h-1.5 rounded-full bg-emerald-400 ring-1 ring-black" />
                      </div>
                      <span className="text-xs font-bold truncate max-w-[120px]">{person.name || 'Viewer'}</span>
                      {isPersonHost && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#D40055] text-white text-[8px] font-black uppercase tracking-widest">
                          Host
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Comment section beneath the Watch Party UI */}
          {activeVideo && (
            <div className="rounded-3xl border border-white/10 bg-white/[0.03] backdrop-blur-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <MessageCircle size={16} className="text-[#ff9cc4]" />
                  <h3 className="text-sm font-black uppercase tracking-[0.18em] text-white">
                    Watch Party Comments ({commentsList.length})
                  </h3>
                </div>
              </div>
              <CommentSection
                comments={commentsList}
                onPostComment={(text, parentId, mediaTimestamp, media) => postVideoComment(activeVideo.id, text, parentId, undefined, mediaTimestamp, media)}
                onPostGif={(gifUrl, parentId) => postVideoComment(activeVideo.id, '', parentId, gifUrl)}
                currentUser={currentUser}
                title=""
                playbackTime={currentTime}
                onSeek={handleSeek}
              />
            </div>
          )}
        </div>
      )}

      {/* Online comments: a full-height side drawer when not in Watch Party beneath-player layout. */}
      {showComments && !activePartyId && activeVideo && (activeContext === 'REELLO' || activeContext === 'TALEO') && (
        <div className="absolute top-0 right-0 bottom-0 w-[min(440px,100%)] z-50 bg-[#0B0E14]/95 border-l border-white/10 backdrop-blur-2xl flex flex-col">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <MessageCircle size={16} className="text-[var(--ua)]" />
              <span className="text-xs font-semibold tracking-wide">Comments</span>
            </div>
            <button onClick={() => setShowComments(false)} aria-label="Close comments" className="text-white/50 hover:text-white p-1"><X size={16} /></button>
          </div>
          <div className="flex-1 min-h-0 p-3 [&>div]:h-full [&>div]:max-h-none">
            <CommentSection
              comments={commentsList}
              onPostComment={(text, parentId, mediaTimestamp, media) => postVideoComment(activeVideo.id, text, parentId, undefined, mediaTimestamp, media)}
              onPostGif={(gifUrl, parentId) => postVideoComment(activeVideo.id, '', parentId, gifUrl)}
              currentUser={currentUser}
              title=""
              playbackTime={currentTime}
              onSeek={handleSeek}
            />
          </div>
        </div>
      )}

      <AnimatePresence>
        {showComments && !activePartyId && !(activeVideo && (activeContext === 'REELLO' || activeContext === 'TALEO')) && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: (activeVideo && (activeContext === 'REELLO' || activeContext === 'TALEO')) ? 380 : 260, opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="w-full bg-[#0B0E14] border-t border-white/10 flex flex-col z-30 shrink-0"
          >
            <div className="px-4 py-2 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
              <div className="flex items-center gap-2">
                <MessageCircle size={16} className="text-[var(--ua)]" />
                <span className="text-xs font-semibold text-white tracking-wide">
                  {activeContext === 'ASSET_HQ' ? 'Frame-Accurate Asset Notes & Feedback' : 'Comments'}
                </span>
                <span className="text-[10px] text-white/40">({commentsList.length})</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowComments(false)}
                  className="text-white/40 hover:text-white text-xs p-1"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {activeVideo && (activeContext === 'REELLO' || activeContext === 'TALEO') ? (
              /* Platform comment system + universal composer. A comment can optionally be pinned to the current moment. */
              <div className="flex-1 min-h-0 overflow-hidden">
                <CommentSection
                  comments={commentsList}
                  onPostComment={(text, parentId, mediaTimestamp, media) => postVideoComment(activeVideo.id, text, parentId, undefined, mediaTimestamp, media)}
                  onPostGif={(gifUrl, parentId) => postVideoComment(activeVideo.id, '', parentId, gifUrl)}
                  currentUser={currentUser}
                  title=""
                  playbackTime={currentTime}
                  onSeek={handleSeek}
                />
              </div>
            ) : (
              <>
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {commentsList.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center text-white/40 text-xs py-6">
                  <Clock size={24} className="mb-2 opacity-50 text-[var(--ua)]" />
                  <p>No comments or notes yet.</p>
                  <p className="text-[11px] text-white/30 mt-0.5">
                    Drop a timestamped note at {formatTime(currentTime)} to start review.
                  </p>
                </div>
              ) : (
                commentsList.map((c) => (
                  <div key={c.id} className="flex items-start gap-2.5 text-xs group">
                    <div className="w-7 h-7 rounded-full bg-white/10 border border-white/10 overflow-hidden shrink-0 flex items-center justify-center font-bold text-[var(--ua)]">
                      {c.userPhoto ? (
                        <img src={c.userPhoto} alt={c.userName} className="w-full h-full object-cover" />
                      ) : (
                        c.userName?.[0]?.toUpperCase() || 'U'
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white/90">{c.userName || 'Anonymous'}</span>
                        {c.timestamp !== null && c.timestamp !== undefined && (
                          <button
                            onClick={() => handleSeek(c.timestamp)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] text-[var(--ua)] hover:bg-[color-mix(in_srgb,var(--ua)_30%,transparent)] text-[10px] font-mono font-medium transition-all"
                            title={`Jump to ${formatTime(c.timestamp)}`}
                          >
                            <Clock size={10} />
                            {formatTime(c.timestamp)}
                          </button>
                        )}
                        {c.isAssetNote && (
                          <span className="text-[9px] px-1 rounded bg-purple-500/20 text-purple-300 border border-purple-500/30">
                            HQ Note
                          </span>
                        )}
                      </div>
                      <p className="text-white/80 mt-0.5 break-words text-[11px] leading-relaxed">
                        {c.text}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-2.5 border-t border-white/10 bg-black/40 flex items-center gap-2">
              <button
                onClick={() => setIncludeTimestamp(!includeTimestamp)}
                className={`px-2 py-1.5 rounded-lg border text-xs font-mono flex items-center gap-1 transition-all ${
                  includeTimestamp
                    ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-[color-mix(in_srgb,var(--ua)_50%,transparent)] text-[var(--ua)]'
                    : 'bg-white/5 border-white/10 text-white/50'
                }`}
                title={includeTimestamp ? 'Timestamp on: this comment will jump to this moment. Click to turn off.' : 'Timestamp off. Click to pin this comment to the current moment.'}
                aria-pressed={includeTimestamp}
              >
                <Clock size={13} />
                <span>{formatTime(currentTime)}</span>
              </button>

              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handlePostComment();
                }}
                placeholder={
                  activeContext === 'ASSET_HQ'
                    ? `Add review note at ${formatTime(currentTime)}...`
                    : (includeTimestamp ? `Add a comment at ${formatTime(currentTime)}...` : 'Add a comment...')
                }
                className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none focus:border-[color-mix(in_srgb,var(--ua)_50%,transparent)]"
              />

              <button
                onClick={handlePostComment}
                disabled={isPostingComment || !commentInput.trim()}
                className="px-3 py-1.5 rounded-lg bg-[var(--ua)] hover:bg-[var(--ua)] disabled:opacity-40 text-black text-xs font-semibold flex items-center gap-1 transition-all"
              >
                <Send size={13} />
                <span>Post</span>
              </button>
            </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isPlaylistDrawerOpen && (
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="absolute top-0 right-0 bottom-0 w-80 max-w-full bg-[#0C1017]/95 border-l border-white/10 backdrop-blur-2xl z-50 flex flex-col shadow-2xl"
          >
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <List size={18} className="text-[var(--ua)]" />
                <h3 className="font-semibold text-sm text-white">Video Queue & Playlist</h3>
                <span className="text-xs text-white/40">({playlist.length})</span>
              </div>
              <button
                onClick={() => setIsPlaylistDrawerOpen(false)}
                className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80"
              >
                <X size={15} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {playlist.map((item, idx) => {
                const isSelected = idx === playlistIndex;
                return (
                  <button
                    key={item.id}
                    onClick={() => setPlaylistIndex(idx)}
                    className={`w-full text-left p-2.5 rounded-xl flex items-center gap-3 transition-all ${
                      isSelected
                        ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border border-[color-mix(in_srgb,var(--ua)_40%,transparent)] text-white'
                        : 'hover:bg-white/5 border border-transparent text-white/80'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-lg bg-black/40 border border-white/10 flex items-center justify-center shrink-0">
                      {isSelected && isPlaying ? (
                        <div className="flex items-end gap-0.5 h-3">
                          <span className="w-0.5 h-full bg-[var(--ua)] animate-pulse" />
                          <span className="w-0.5 h-2/3 bg-[var(--ua)] animate-pulse delay-75" />
                          <span className="w-0.5 h-full bg-[var(--ua)] animate-pulse delay-150" />
                        </div>
                      ) : (
                        <FileVideo size={16} className={isSelected ? 'text-[var(--ua)]' : 'text-white/40'} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold truncate leading-tight">{item.title}</p>
                      {item.subtitle && (
                        <p className="text-[10px] text-white/40 truncate mt-0.5">{item.subtitle}</p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="p-3 border-t border-white/10 bg-black/30 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsShuffle(!isShuffle)}
                  className={`p-1.5 rounded-lg border ${
                    isShuffle ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-[color-mix(in_srgb,var(--ua)_50%,transparent)] text-[var(--ua)]' : 'bg-white/5 border-white/10 text-white/50'
                  }`}
                  title="Shuffle queue"
                >
                  <Shuffle size={14} />
                </button>
                <button
                  onClick={() => {
                    const modes: Array<'off' | 'all' | 'one'> = ['off', 'all', 'one'];
                    const next = modes[(modes.indexOf(repeatMode) + 1) % modes.length];
                    setRepeatMode(next);
                  }}
                  className={`p-1.5 rounded-lg border flex items-center gap-1 ${
                    repeatMode !== 'off' ? 'bg-[color-mix(in_srgb,var(--ua)_20%,transparent)] border-[color-mix(in_srgb,var(--ua)_50%,transparent)] text-[var(--ua)]' : 'bg-white/5 border-white/10 text-white/50'
                  }`}
                  title={`Repeat: ${repeatMode}`}
                >
                  <Repeat size={14} />
                  {repeatMode === 'one' && <span className="text-[9px] font-bold">1</span>}
                </button>
              </div>

              <button
                onClick={() => {
                  const playlistTitle = prompt('Name your new video playlist:', 'My Video Playlist');
                  if (playlistTitle) {
                    try {
                      const stored = JSON.parse(localStorage.getItem('plajah_user_video_playlists') || '[]');
                      stored.push({
                        id: `pl_${Date.now()}`,
                        title: playlistTitle,
                        items: playlist,
                        createdAt: Date.now(),
                      });
                      localStorage.setItem('plajah_user_video_playlists', JSON.stringify(stored));
                      alert(`Saved "${playlistTitle}" with ${playlist.length} videos!`);
                    } catch (e) {
                      console.error(e);
                    }
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/10 text-white font-medium flex items-center gap-1 text-[11px]"
              >
                Save Playlist
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ReelloUniversalVideoPlayer;
