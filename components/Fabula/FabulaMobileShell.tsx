import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChevronRight,
  Columns2,
  Download,
  Film,
  FolderOpen,
  Layers,
  ListVideo,
  Maximize2,
  Mic,
  Minimize2,
  Monitor,
  Music,
  Palette,
  Pause,
  Play,
  Plus,
  Radio,
  Redo2,
  Scissors,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Trash2,
  Tv2,
  Type,
  Undo2,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  classifyFabulaViewport,
  evaluateMobileCaptionQc,
  formatFabulaTimecode,
  formatRulerTick,
  type FabulaViewportMode,
  type FoldablePosture,
} from '../../services/fabula/mobileLayout';
import {
  applyCuesToTrack,
  captionRate,
  cuesOfTrack,
  splitCue,
} from './captions/captionClips';
import {
  frameToSec,
  secToFrame,
  sortCues,
  type CaptionCue,
} from '../../services/crossover/captions';
import {
  DEFAULT_DELIVER,
  applyPreset,
  normalize as normalizeDeliver,
  planDelivery,
  type DeliverRange,
  type DeliverSettings,
} from '../../services/fabula/deliver';
import { renderQueue } from '../../services/fabula/renderQueue';
import { useRenderQueue } from './deliver/DeliverPage';
import {
  type RemoteCommand,
  type RemotePeerInfo,
  type RemoteSessionState,
  type RemoteTransportStatus,
} from '../../services/fabula/secondScreenRemote';
import FabulaSecondScreen from './FabulaSecondScreen';

export function useFabulaViewport(): {
  mode: FabulaViewportMode;
  width: number;
  height: number;
} {
  const read = () => {
    if (typeof window === 'undefined') {
      return { mode: 'desktop' as FabulaViewportMode, width: 1440, height: 900 };
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    return { mode: classifyFabulaViewport(w, h), width: w, height: h };
  };
  const [vp, setVp] = useState(read);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onResize = () => setVp(read());
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return vp;
}

export type MobileToolId =
  | 'trim'
  | 'split'
  | 'audio'
  | 'captions'
  | 'fx'
  | 'color'
  | 'text'
  | 'deliver'
  | 'media';

export type CaptionStylePreset = 'clean' | 'broadcast' | 'bold';

export interface MobileLookOption {
  id: string;
  name: string;
  sw: string[];
  filter: string;
}

export interface FabulaMobileShellProps {
  viewportMode: Exclude<FabulaViewportMode, 'desktop'>;
  /** Projects index from Fabula */
  projectsIndex: any[];
  /** Currently open production (or null on projects screen) */
  prod: any | null;
  /** Active timeline container (edit or scene) */
  container: any | null;
  page: string;
  onSetPage: (p: string) => void;
  onOpenProject: (id: string, opts?: any) => void;
  onCreateProject: (title: string, type: string, aspect: string) => Promise<void> | void;
  onNewEdit: () => void;

  /** Core timeline state */
  clips: any[];
  tracks: any[];
  markers: Array<{ id: string; t: number; label?: string; color?: string }>;
  playhead: number;
  durationSec: number;
  playing: boolean;
  fps: number;
  dropFrame: boolean;
  aspect: string;
  resolution: { w: number; h: number };
  saveState: string;
  selClipId: string | null;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  looks: MobileLookOption[];
  activeLookId: string | null;
  baseSubFx: any;
  makeId: () => string;

  /** Program preview node rendered by Fabula.jsx (keeps full WebGPU/Video/Title/Caption fidelity) */
  programMonitorNode: React.ReactNode;

  /** Editing callbacks wired to Fabula.jsx */
  onTogglePlay: () => void;
  onSeek: (t: number) => void;
  onJumpEdit: (dir: -1 | 1) => void;
  onSelectClip: (id: string | null) => void;
  onApplyClips: (next: any[], label?: string) => void;
  onUpdateClip: (id: string, patch: Record<string, any>) => void;
  onUpdateFx: (id: string, patch: Record<string, any>) => void;
  onBladeAtPlayhead: () => void;
  onLiftDelete: () => void;
  onRippleDelete: () => void;
  onDetachAudio: (clipId: string) => void;
  onDuplicateSel: () => void;
  onAddMarker: (color?: string, label?: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onZoomChange: (nextZoom: number) => void;
  onAddTitle: (text?: string, style?: string) => void;
  onOpenLowerThirds: () => void;
  onAddCaptionTrack: () => string;
  onTranscribe: () => void;
  onSetLook: (lookId: string | null) => void;
  onInsertAsset: (asset: any) => void;
  onImportFiles: () => void;
  onPublishBlob: (blob: Blob, name: string) => void;
  onRequestDesktopView: () => void;
  ping: (msg: string) => void;

  /** Second-Screen host/companion state */
  hostCode: string | null;
  hostStatus: RemoteTransportStatus;
  hostPeers: RemotePeerInfo[];
  onStartHosting: (code: string) => void;
  onStopHosting: () => void;
  localRemoteState: RemoteSessionState;
  onLocalRemoteCommand: (cmd: RemoteCommand) => void;
  initialSecondScreenCode?: string;
}

const TOOL_DOCK: Array<{ id: MobileToolId; label: string; icon: React.ReactNode }> = [
  { id: 'trim', label: 'Trim', icon: <SlidersHorizontal size={18} /> },
  { id: 'split', label: 'Split', icon: <Scissors size={18} /> },
  { id: 'audio', label: 'Audio', icon: <Music size={18} /> },
  { id: 'captions', label: 'Captions', icon: <Subtitles size={18} /> },
  { id: 'fx', label: 'FX', icon: <Sparkles size={18} /> },
  { id: 'color', label: 'Color', icon: <Palette size={18} /> },
  { id: 'text', label: 'Text', icon: <Type size={18} /> },
  { id: 'deliver', label: 'Deliver', icon: <Download size={18} /> },
];

const CAPTION_PRESETS: Array<{
  id: CaptionStylePreset;
  label: string;
  previewStyle: React.CSSProperties;
}> = [
  {
    id: 'clean',
    label: 'Clean',
    previewStyle: {
      background: 'rgba(0,0,0,0.68)',
      color: '#FFFFFF',
      fontFamily: "'Inter', system-ui, sans-serif",
      fontWeight: 600,
      borderRadius: 6,
    },
  },
  {
    id: 'broadcast',
    label: 'Broadcast',
    previewStyle: {
      background: '#000000',
      color: '#FFFFFF',
      fontFamily: "'JetBrains Mono', ui-monospace, monospace",
      fontWeight: 500,
      borderRadius: 2,
    },
  },
  {
    id: 'bold',
    label: 'Bold',
    previewStyle: {
      background: 'rgba(107,0,153,0.9)',
      color: '#FFFFFF',
      fontFamily: "'Outfit', system-ui, sans-serif",
      fontWeight: 800,
      borderRadius: 8,
      textTransform: 'uppercase',
      letterSpacing: '0.04em',
    },
  },
];

const WAVEFORM_BARS = [
  10, 18, 26, 20, 30, 14, 28, 22, 16, 12, 24, 30, 18, 14, 26, 32, 16, 10, 22, 28,
  20, 14, 26, 18, 12, 24, 30, 16, 12, 22, 28, 20, 14, 26, 18, 16, 30, 22, 12, 20,
];

export const FabulaMobileShell: React.FC<FabulaMobileShellProps> = (p) => {
  const isPortrait = p.viewportMode === 'phone-portrait';
  const isLandscape = p.viewportMode === 'phone-landscape';
  const isFoldable = p.viewportMode === 'foldable';

  const queueSnap = useRenderQueue();
  const activeJobs = queueSnap.jobs.filter(
    (j) => j.status === 'rendering' || j.status === 'encoding' || j.status === 'queued',
  );

  // Navigation screens: 'projects' | 'editor' | 'pair'
  const [screen, setScreen] = useState<'projects' | 'editor' | 'pair'>(() => {
    if (p.initialSecondScreenCode) return 'pair';
    if (p.page === 'productions' || !p.prod) return 'projects';
    return 'editor';
  });

  useEffect(() => {
    if (p.prod && p.page === 'edit' && screen === 'projects') {
      setScreen('editor');
    }
  }, [p.prod, p.page]);

  // Projects view state
  const [projFilter, setProjFilter] = useState<'all' | 'shared' | 'delivering' | 'templates'>('all');
  const [projSearchOpen, setProjSearchOpen] = useState(false);
  const [projSearch, setProjSearch] = useState('');
  const [newProjModal, setNewProjModal] = useState(false);
  const [newProjTitle, setNewProjTitle] = useState('');
  const [newProjAspect, setNewProjAspect] = useState<'16:9' | '9:16' | '2.39:1' | '1:1'>('16:9');
  const [newProjType, setNewProjType] = useState<'film' | 'tv-series'>('film');

  // Editor state
  const [activeSheet, setActiveSheet] = useState<MobileToolId | null>(null);
  const [foldInspectorTab, setFoldInspectorTab] = useState<MobileToolId>('captions');
  const [foldPosture, setFoldPosture] = useState<FoldablePosture>('book');
  const [fullscreenMonitor, setFullscreenMonitor] = useState(false);
  const [captionPreset, setCaptionPreset] = useState<CaptionStylePreset>('broadcast');
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [newTitleText, setNewTitleText] = useState('Lower third · Speaker');
  const [newTitleStyle, setNewTitleStyle] = useState<'modern' | 'classic' | 'minimal'>('modern');

  // Deliver sheet state
  const [deliverFormat, setDeliverFormat] = useState<'mp4' | 'prores' | 'webm' | 'wav'>('mp4');
  const [deliverRes, setDeliverRes] = useState<'1920x1080' | '3840x2160' | '1080x1920'>('1920x1080');
  const [deliverFps, setDeliverFps] = useState<'24' | '30' | '60'>('30');
  const [deliverRange, setDeliverRange] = useState<DeliverRange>('all');
  const [burnCaptions, setBurnCaptions] = useState<boolean>(true);
  const [exportName, setExportName] = useState<string>('');

  // Timeline scrub & pinch-zoom refs
  const tlScrollRef = useRef<HTMLDivElement | null>(null);
  const pinchDistRef = useRef<number | null>(null);
  const pinchZoomRef = useRef<number>(p.zoom);
  const trimDragRef = useRef<{
    clipId: string;
    edge: 'left' | 'right';
    startX: number;
    origStart: number;
    origDur: number;
    origSrcIn: number;
  } | null>(null);

  const pxPerSec = Math.max(24, Math.min(180, 52 * p.zoom));
  const tlTotalSec = Math.max(20, p.durationSec + 8);
  const tlWidthPx = Math.max(360, Math.round(tlTotalSec * pxPerSec));

  const selClip = useMemo(
    () => p.clips.find((c) => c.id === p.selClipId) || null,
    [p.clips, p.selClipId],
  );

  // Caption track + cues (synced directly to Fabula's subtitle clips!)
  const subTracks = useMemo(() => p.tracks.filter((t) => t.type === 'subtitle'), [p.tracks]);
  const capTrackId = subTracks[0]?.id || null;
  const capRate = useMemo(() => captionRate(p.fps || 29.97, p.dropFrame), [p.fps, p.dropFrame]);
  const cues = useMemo(
    () => (capTrackId ? cuesOfTrack(p.clips, capTrackId) : []),
    [p.clips, capTrackId],
  );
  const liveCue = useMemo(
    () => cues.find((c) => p.playhead >= c.startSec && p.playhead < c.endSec) || null,
    [cues, p.playhead],
  );
  const activeCue = useMemo(
    () => cues.find((c) => c.id === selectedCueId) || liveCue || cues[0] || null,
    [cues, selectedCueId, liveCue],
  );
  const capQc = useMemo(() => evaluateMobileCaptionQc(cues, p.fps || 29.97, 2), [cues, p.fps]);

  const commitCues = useCallback(
    (nextCues: CaptionCue[], label: string) => {
      const tid = capTrackId || p.onAddCaptionTrack();
      const nextClips = applyCuesToTrack(
        p.clips,
        tid,
        sortCues(nextCues),
        p.makeId,
        p.baseSubFx,
      );
      p.onApplyClips(nextClips, label);
    },
    [capTrackId, p],
  );

  const patchCue = useCallback(
    (id: string, patch: Partial<CaptionCue>, label = 'Updated caption') => {
      commitCues(
        cues.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        label,
      );
    },
    [cues, commitCues],
  );

  const addCueAtPlayhead = useCallback(() => {
    const start = frameToSec(secToFrame(p.playhead, capRate), capRate);
    const nextCue = cues.find((c) => c.startSec > start + 0.05);
    const end = Math.min(start + 2.8, nextCue ? nextCue.startSec : start + 2.8);
    const id = p.makeId();
    const cue: CaptionCue = {
      id,
      startSec: start,
      endSec: Math.max(start + frameToSec(12, capRate), end),
      text: 'New caption line',
      mode: 'popon',
    };
    commitCues([...cues, cue], 'Added caption cue');
    setSelectedCueId(id);
  }, [p, capRate, cues, commitCues]);

  const splitActiveCue = useCallback(() => {
    if (!activeCue) return;
    const at =
      p.playhead > activeCue.startSec + 0.08 && p.playhead < activeCue.endSec - 0.08
        ? frameToSec(secToFrame(p.playhead, capRate), capRate)
        : (activeCue.startSec + activeCue.endSec) / 2;
    const pair = splitCue(activeCue, at, p.makeId);
    if (!pair) {
      p.ping('Cue is too short to split.');
      return;
    }
    commitCues(
      cues.flatMap((c) => (c.id === activeCue.id ? pair : [c])),
      'Split caption cue',
    );
    setSelectedCueId(pair[1].id);
  }, [activeCue, p, capRate, cues, commitCues]);

  // Deliver settings computation (wired directly to Fabula's deliver planner + renderQueue)
  const deliverSettings: DeliverSettings = useMemo(() => {
    let base: DeliverSettings = { ...DEFAULT_DELIVER };
    if (deliverFormat === 'prores') base = applyPreset(base, 'prores-422');
    else if (deliverFormat === 'webm') base = applyPreset(base, 'vp9-web');
    else if (deliverFormat === 'wav') base = applyPreset(base, 'wav-24');
    else base = applyPreset(base, 'h264-master');

    return normalizeDeliver({
      ...base,
      resolution: deliverFormat === 'wav' ? 'timeline' : deliverRes,
      fps: deliverFps,
    });
  }, [deliverFormat, deliverRes, deliverFps]);

  const deliverPlan = useMemo(
    () =>
      planDelivery(deliverSettings, {
        w: p.resolution.w || 1920,
        h: p.resolution.h || 1080,
        fps: p.fps || 30,
        drop: p.dropFrame,
      }),
    [deliverSettings, p.resolution, p.fps, p.dropFrame],
  );

  const handleQueueExport = () => {
    if (!p.clips.length) {
      p.ping('Add a clip to the timeline before exporting.');
      return;
    }
    const filteredClips = burnCaptions
      ? p.clips
      : p.clips.filter((c) => c.kind !== 'subtitle');
    const seqTitle = (exportName || p.container?.title || p.prod?.title || 'Fabula Cut').trim();
    const lut =
      (p.prod?.design?.luts || []).find((l: any) => l.id === p.prod?.design?.activeLutId) || null;
    const jobs = renderQueue.add({
      sequence: seqTitle,
      settings: deliverSettings,
      timeline: {
        w: p.resolution.w || 1920,
        h: p.resolution.h || 1080,
        fps: p.fps || 30,
        drop: p.dropFrame,
      },
      clips: filteredClips,
      mediaPool: p.prod?.mediaPool || [],
      trackSettings: p.container?.timeline?.trackSettings || {},
      cubeLut: lut,
      palette: p.prod?.pixelsConfig?.colorPalette || [],
      range: deliverRange,
      end: Math.max(0.5, p.durationSec),
      markers: p.markers,
      fileName: seqTitle,
      presetLabel: `${deliverFormat.toUpperCase()} · ${deliverRes === '3840x2160' ? '4K' : deliverRes === '1080x1920' ? '9:16' : '1080p'} · ${deliverFps}fps${burnCaptions ? ' · CC' : ''}`,
    });
    void renderQueue.start();
    p.ping(`Export queued (${jobs.length} job) · ${deliverPlan.summary}`);
  };

  // Timeline touch interactions (scrub, pinch-zoom, trim handles)
  const scrubFromClientX = useCallback(
    (clientX: number) => {
      const el = tlScrollRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const x = clientX - rect.left + el.scrollLeft;
      const t = Math.max(0, x / pxPerSec);
      p.onSeek(t);
    },
    [pxPerSec, p],
  );

  const handleTimelineTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchDistRef.current = Math.hypot(dx, dy);
      pinchZoomRef.current = p.zoom;
    }
  };

  const handleTimelineTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchDistRef.current != null) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scale = dist / Math.max(10, pinchDistRef.current);
      const next = Math.max(0.3, Math.min(3.5, +(pinchZoomRef.current * scale).toFixed(2)));
      p.onZoomChange(next);
    }
  };

  const handleTimelineTouchEnd = () => {
    pinchDistRef.current = null;
  };

  const startTrimDrag = (
    e: React.PointerEvent,
    clip: any,
    edge: 'left' | 'right',
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    trimDragRef.current = {
      clipId: clip.id,
      edge,
      startX: e.clientX,
      origStart: clip.start,
      origDur: clip.duration,
      origSrcIn: clip.srcIn || 0,
    };
  };

  const moveTrimDrag = (e: React.PointerEvent) => {
    const drag = trimDragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dt = (e.clientX - drag.startX) / pxPerSec;
    if (drag.edge === 'right') {
      const nextDur = Math.max(0.2, drag.origDur + dt);
      p.onUpdateClip(drag.clipId, { duration: +nextDur.toFixed(3) });
    } else {
      const clampedDt = Math.max(-drag.origStart, Math.min(drag.origDur - 0.2, dt));
      p.onUpdateClip(drag.clipId, {
        start: +(drag.origStart + clampedDt).toFixed(3),
        duration: +(drag.origDur - clampedDt).toFixed(3),
        srcIn: Math.max(0, +(drag.origSrcIn + clampedDt).toFixed(3)),
      });
    }
  };

  const endTrimDrag = (e: React.PointerEvent) => {
    if (!trimDragRef.current) return;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    trimDragRef.current = null;
  };

  // Filtered projects for Projects View
  const filteredProjects = useMemo(() => {
    const q = projSearch.trim().toLowerCase();
    return (p.projectsIndex || []).filter((item) => {
      if (projFilter === 'shared' && !item.sharedFrom) return false;
      if (projFilter === 'delivering' && !activeJobs.some((j) => j.sequence === item.title)) {
        return false;
      }
      if (projFilter === 'templates' && !String(item.title || '').toLowerCase().includes('promo')) {
        return false;
      }
      if (q && !String(item.title || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [p.projectsIndex, projFilter, projSearch, activeJobs]);

  const featuredProject = useMemo(() => {
    if (p.prod) {
      return {
        id: p.prod.id,
        title: p.prod.title || 'Untitled Project',
        aspect: p.aspect,
        fps: p.fps,
        tracksCount: p.tracks.length,
        durationTc: formatFabulaTimecode(p.durationSec, p.fps, p.dropFrame),
        isCurrent: true,
      };
    }
    const first = filteredProjects[0] || p.projectsIndex[0];
    if (!first) return null;
    return {
      id: first.id,
      title: first.title || 'Untitled Project',
      aspect: first.aspect || '16:9',
      fps: first.fps || 30,
      tracksCount: first.tracksCount || 4,
      durationTc: first.duration ? formatFabulaTimecode(first.duration, 30, false) : '00:00:30:00',
      isCurrent: false,
    };
  }, [p.prod, p.aspect, p.fps, p.tracks.length, p.durationSec, p.dropFrame, filteredProjects, p.projectsIndex]);

  // Tool trigger handler
  const handleSelectTool = (toolId: MobileToolId) => {
    if (toolId === 'split') {
      p.onBladeAtPlayhead();
      p.ping('Split at playhead');
      return;
    }
    if (isFoldable) {
      setFoldInspectorTab(toolId);
    } else {
      setActiveSheet((cur) => (cur === toolId ? null : toolId));
    }
  };

  // Track rows grouped into the 4 clean mobile lanes (T1, V1, A1, CC)
  const titleClips = useMemo(
    () => p.clips.filter((c) => c.kind === 'title'),
    [p.clips],
  );
  const videoClips = useMemo(
    () =>
      p.clips.filter(
        (c) =>
          c.kind !== 'title' &&
          c.kind !== 'subtitle' &&
          !String(c.trackId || '').startsWith('a'),
      ),
    [p.clips],
  );
  const audioClips = useMemo(
    () => p.clips.filter((c) => String(c.trackId || '').startsWith('a')),
    [p.clips],
  );
  const captionClips = useMemo(
    () => p.clips.filter((c) => c.kind === 'subtitle'),
    [p.clips],
  );

  // Ruler ticks every 2s or 4s depending on zoom
  const tickStepSec = pxPerSec >= 75 ? 1 : pxPerSec >= 42 ? 2 : 4;
  const rulerTicks = useMemo(() => {
    const out: number[] = [];
    for (let t = 0; t <= tlTotalSec; t += tickStepSec) {
      out.push(t);
    }
    return out;
  }, [tlTotalSec, tickStepSec]);

  // ── Reusable Sheet / Inspector Pane Renderer ───────────────────────────────
  const renderToolPanelContent = (tool: MobileToolId, inModalSheet: boolean) => {
    if (tool === 'captions') {
      const presetStyle =
        CAPTION_PRESETS.find((cp) => cp.id === captionPreset)?.previewStyle ||
        CAPTION_PRESETS[1].previewStyle;
      const frameStep = frameToSec(1, capRate);

      return (
        <div className="fm-sheet-body fm-captions-body">
          {/* Header matches Captions.dc.html */}
          <div className="fm-sheet-hdr">
            {inModalSheet && (
              <button
                type="button"
                className="fm-icon-btn"
                aria-label="Close captions"
                onClick={() => setActiveSheet(null)}
              >
                <ArrowLeft size={18} />
              </button>
            )}
            <div className="fm-sheet-hdr-copy">
              <div className="fm-eyebrow">CAPTIONS</div>
              <div className="fm-sheet-title">CC1 · English</div>
            </div>
            <span className="fm-chip-outline">FCC 608</span>
            {inModalSheet && (
              <button
                type="button"
                className="fm-cta-sm"
                onClick={() => setActiveSheet(null)}
              >
                Done
              </button>
            )}
          </div>

          {/* 608 Safe Preview (dark stage) */}
          <div className="fm-cap-preview pj-dark-stage" data-keep-dark="true">
            <div className="fm-cap-safe-grid">
              <div className="fm-cap-lines">
                {(activeCue?.text || 'No cue at playhead — tap Add cue below')
                  .split('\n')
                  .map((line, i) => (
                    <span key={i} style={presetStyle}>
                      {i === 0 && activeCue?.speaker ? `${activeCue.speaker.toUpperCase()}: ` : ''}
                      {line}
                    </span>
                  ))}
              </div>
            </div>
            <span className="fm-cap-badge">608 SAFE · ROW 14–15</span>
          </div>

          {/* Live QC Pills */}
          <div className="fm-qc-row">
            <div className={`fm-qc-pill ${capQc.cpsOk ? 'ok' : 'warn'}`}>
              {capQc.maxCps || 0} cps · {capQc.cpsOk ? 'ok' : 'fast'}
            </div>
            <div className={`fm-qc-pill ${capQc.lineLenOk ? 'ok' : 'warn'}`}>
              {capQc.lineLenOk ? '≤ 32 chars / line' : `${capQc.maxLineChars} chars / line`}
            </div>
            <div className={`fm-qc-pill ${capQc.shortGapCount === 0 ? 'ok' : 'warn'}`}>
              {capQc.shortGapCount === 0
                ? 'Gaps ok'
                : `${capQc.shortGapCount} gap < 2 frames`}
            </div>
          </div>

          {/* Style Presets: Clean / Broadcast / Bold */}
          <div className="fm-pill-strip" role="group" aria-label="Caption style preset">
            {CAPTION_PRESETS.map((pr) => (
              <button
                key={pr.id}
                type="button"
                className={`fm-seg-pill ${captionPreset === pr.id ? 'on' : ''}`}
                onClick={() => setCaptionPreset(pr.id)}
              >
                {pr.label}
              </button>
            ))}
          </div>

          {/* Editable Timed Cues List */}
          <div className="fm-cue-list">
            {cues.length === 0 ? (
              <div className="fm-empty-inline">
                No timed captions yet. Tap <strong>Add cue here</strong> or <strong>Transcribe</strong>.
              </div>
            ) : (
              cues.map((cue) => {
                const isSelected = activeCue?.id === cue.id;
                const startTc = formatFabulaTimecode(cue.startSec, p.fps, p.dropFrame, true);
                const endTc = formatFabulaTimecode(cue.endSec, p.fps, p.dropFrame, true);
                const dur = Math.max(0.1, cue.endSec - cue.startSec).toFixed(1);

                if (isSelected) {
                  return (
                    <div key={cue.id} className="fm-cue-card active">
                      <div className="fm-cue-card-top">
                        <span className="fm-mono fm-cue-range">
                          {startTc} → {endTc} · {dur} s
                        </span>
                        <input
                          type="text"
                          className="fm-speaker-input"
                          placeholder="SPEAKER"
                          value={cue.speaker || ''}
                          onChange={(e) => patchCue(cue.id, { speaker: e.target.value || undefined })}
                        />
                      </div>

                      <label className="fm-cue-label">
                        <span>Caption text · {cue.text.split('\n').length} line(s)</span>
                        <textarea
                          rows={2}
                          value={cue.text}
                          onChange={(e) => patchCue(cue.id, { text: e.target.value })}
                        />
                      </label>

                      {/* 608 Presentation Modes */}
                      <div className="fm-pill-strip">
                        {([
                          ['popon', 'Pop-on'],
                          ['rollup', 'Roll-up'],
                          ['painton', 'Paint-on'],
                        ] as const).map(([mId, mLabel]) => (
                          <button
                            key={mId}
                            type="button"
                            className={`fm-seg-pill ${(cue.mode || 'popon') === mId ? 'on' : ''}`}
                            onClick={() => patchCue(cue.id, { mode: mId })}
                          >
                            {mLabel}
                          </button>
                        ))}
                      </div>

                      {/* Frame-accurate timing nudges & playhead sync */}
                      <div className="fm-nudge-row">
                        <button
                          type="button"
                          className="fm-nudge-btn"
                          aria-label="Start one frame earlier"
                          onClick={() =>
                            patchCue(cue.id, {
                              startSec: Math.max(0, cue.startSec - frameStep),
                            })
                          }
                        >
                          −1f
                        </button>
                        <button
                          type="button"
                          className="fm-nudge-btn"
                          aria-label="Start one frame later"
                          onClick={() =>
                            patchCue(cue.id, {
                              startSec: Math.min(cue.endSec - frameStep, cue.startSec + frameStep),
                            })
                          }
                        >
                          +1f
                        </button>
                        <button
                          type="button"
                          className="fm-nudge-wide"
                          onClick={() => {
                            if (p.playhead > cue.startSec + 0.08) {
                              patchCue(cue.id, { endSec: p.playhead }, 'Set caption out at playhead');
                            } else {
                              p.onSeek(cue.startSec);
                            }
                          }}
                        >
                          Set out at playhead
                        </button>
                        <button
                          type="button"
                          className="fm-nudge-btn"
                          aria-label="Split cue"
                          title="Split cue"
                          onClick={splitActiveCue}
                        >
                          <Scissors size={15} />
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <button
                    key={cue.id}
                    type="button"
                    className="fm-cue-row"
                    onClick={() => {
                      setSelectedCueId(cue.id);
                      p.onSelectClip(cue.id);
                      p.onSeek(cue.startSec);
                    }}
                  >
                    <div className="fm-mono fm-cue-tc">
                      <div>{startTc}</div>
                      <div>{endTc}</div>
                    </div>
                    <div className="fm-cue-text">
                      {cue.speaker && <span className="fm-cue-spk">{cue.speaker}: </span>}
                      {cue.text || '(empty cue)'}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Captions Footer Actions */}
          <div className="fm-sheet-footer">
            <button type="button" className="fm-btn-glass" onClick={p.onTranscribe}>
              <Mic size={16} /> Transcribe rest
            </button>
            <button type="button" className="fm-btn-glass" onClick={addCueAtPlayhead}>
              <Plus size={16} /> Add cue here
            </button>
          </div>
        </div>
      );
    }

    if (tool === 'deliver') {
      return (
        <div className="fm-sheet-body">
          <div className="fm-sheet-hdr">
            {inModalSheet && (
              <button
                type="button"
                className="fm-icon-btn"
                aria-label="Close export"
                onClick={() => setActiveSheet(null)}
              >
                <X size={18} />
              </button>
            )}
            <div className="fm-sheet-hdr-copy">
              <div className="fm-eyebrow">DELIVER &amp; EXPORT</div>
              <div className="fm-sheet-title">{p.prod?.title || 'Current Sequence'}</div>
            </div>
          </div>

          <div className="fm-panel-scroll">
            <label className="fm-field">
              <span>Output file name</span>
              <input
                type="text"
                placeholder={p.container?.title || p.prod?.title || 'Fabula Cut'}
                value={exportName}
                onChange={(e) => setExportName(e.target.value)}
              />
            </label>

            <div className="fm-group">
              <div className="fm-group-lbl">Format</div>
              <div className="fm-pill-grid-2">
                {([
                  ['mp4', 'MP4 · H.264'],
                  ['prores', 'MOV · ProRes'],
                  ['webm', 'WebM · VP9'],
                  ['wav', 'WAV · Audio'],
                ] as const).map(([id, lab]) => (
                  <button
                    key={id}
                    type="button"
                    className={`fm-choice-pill ${deliverFormat === id ? 'on' : ''}`}
                    onClick={() => setDeliverFormat(id)}
                  >
                    {lab}
                  </button>
                ))}
              </div>
            </div>

            {deliverFormat !== 'wav' && (
              <>
                <div className="fm-group">
                  <div className="fm-group-lbl">Resolution</div>
                  <div className="fm-pill-strip">
                    {([
                      ['1920x1080', '1080p'],
                      ['3840x2160', '4K UHD'],
                      ['1080x1920', '9:16 Vertical'],
                    ] as const).map(([id, lab]) => (
                      <button
                        key={id}
                        type="button"
                        className={`fm-choice-pill ${deliverRes === id ? 'on' : ''}`}
                        onClick={() => setDeliverRes(id)}
                      >
                        {lab}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="fm-group">
                  <div className="fm-group-lbl">Frame Rate</div>
                  <div className="fm-pill-strip">
                    {(['24', '30', '60'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        className={`fm-choice-pill ${deliverFps === f ? 'on' : ''}`}
                        onClick={() => setDeliverFps(f)}
                      >
                        {f} fps
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="fm-group">
              <div className="fm-group-lbl">Range</div>
              <div className="fm-pill-strip">
                {([
                  ['all', 'Whole cut'],
                  ['markers', 'By markers'],
                ] as const).map(([id, lab]) => (
                  <button
                    key={id}
                    type="button"
                    className={`fm-choice-pill ${deliverRange === id ? 'on' : ''}`}
                    disabled={id === 'markers' && p.markers.length === 0}
                    onClick={() => setDeliverRange(id)}
                  >
                    {lab}
                  </button>
                ))}
              </div>
            </div>

            <label className="fm-toggle-row">
              <div>
                <div className="fm-toggle-title">Caption burn-in</div>
                <div className="fm-toggle-sub">
                  Render {cues.length} caption cue{cues.length === 1 ? '' : 's'} into output video
                </div>
              </div>
              <input
                type="checkbox"
                checked={burnCaptions}
                onChange={(e) => setBurnCaptions(e.target.checked)}
              />
            </label>

            <div className="fm-plan-box">
              <div className="fm-eyebrow">EXPORT SUMMARY</div>
              <div className="fm-mono fm-plan-text">{deliverPlan.summary}</div>
            </div>

            {queueSnap.jobs.length > 0 && (
              <div className="fm-group">
                <div className="fm-group-lbl">Render Queue ({queueSnap.jobs.length})</div>
                <div className="fm-queue-list">
                  {queueSnap.jobs.map((job) => (
                    <div key={job.id} className="fm-queue-row">
                      <div className="fm-queue-info">
                        <div className="fm-queue-name">{job.fileName}</div>
                        <div className="fm-mono fm-queue-sub">
                          {job.status.toUpperCase()} · {Math.round(job.pct || 0)}%
                        </div>
                      </div>
                      {job.status === 'done' && job.result?.blob && (
                        <button
                          type="button"
                          className="fm-chip-outline"
                          onClick={() => p.onPublishBlob(job.result!.blob!, job.fileName)}
                        >
                          Publish
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="fm-sheet-footer">
            <button type="button" className="fm-cta-wide" onClick={handleQueueExport}>
              <Download size={17} /> Export &amp; Add to Queue
            </button>
          </div>
        </div>
      );
    }

    if (tool === 'trim') {
      return (
        <div className="fm-sheet-body">
          <div className="fm-sheet-hdr">
            {inModalSheet && (
              <button type="button" className="fm-icon-btn" onClick={() => setActiveSheet(null)}>
                <X size={18} />
              </button>
            )}
            <div className="fm-sheet-hdr-copy">
              <div className="fm-eyebrow">CLIP EDIT &amp; TRIM</div>
              <div className="fm-sheet-title">{selClip ? selClip.label || selClip.kind : 'Select a clip on timeline'}</div>
            </div>
          </div>
          <div className="fm-panel-scroll">
            {selClip ? (
              <>
                <div className="fm-plan-box">
                  <div className="fm-mono fm-plan-text">
                    In {formatFabulaTimecode(selClip.start, p.fps, p.dropFrame, true)} · Dur{' '}
                    {selClip.duration.toFixed(2)}s
                  </div>
                </div>
                <div className="fm-pill-grid-2">
                  <button
                    type="button"
                    className="fm-choice-pill"
                    onClick={() =>
                      p.onUpdateClip(selClip.id, {
                        duration: Math.max(0.2, +(selClip.duration - 0.25).toFixed(2)),
                      })
                    }
                  >
                    Trim Out −0.25s
                  </button>
                  <button
                    type="button"
                    className="fm-choice-pill"
                    onClick={() =>
                      p.onUpdateClip(selClip.id, {
                        duration: +(selClip.duration + 0.25).toFixed(2),
                      })
                    }
                  >
                    Extend Out +0.25s
                  </button>
                  <button type="button" className="fm-choice-pill" onClick={p.onBladeAtPlayhead}>
                    <Scissors size={15} /> Split at Playhead
                  </button>
                  <button type="button" className="fm-choice-pill" onClick={p.onDuplicateSel}>
                    <Layers size={15} /> Duplicate
                  </button>
                  <button
                    type="button"
                    className="fm-choice-pill"
                    onClick={() => p.onDetachAudio(selClip.id)}
                  >
                    <Music size={15} /> Detach Audio
                  </button>
                  <button
                    type="button"
                    className="fm-choice-pill fm-danger-pill"
                    onClick={p.onRippleDelete}
                  >
                    <Trash2 size={15} /> Ripple Delete
                  </button>
                </div>
              </>
            ) : (
              <div className="fm-empty-inline">
                Tap any clip on the timeline to reveal its orange trim handles and clip actions.
              </div>
            )}
          </div>
        </div>
      );
    }

    if (tool === 'audio') {
      const vol = selClip?.fx?.vol ?? 1;
      const fadeIn = selClip?.fx?.fadeIn ?? 0;
      const fadeOut = selClip?.fx?.fadeOut ?? 0;
      return (
        <div className="fm-sheet-body">
          <div className="fm-sheet-hdr">
            {inModalSheet && (
              <button type="button" className="fm-icon-btn" onClick={() => setActiveSheet(null)}>
                <X size={18} />
              </button>
            )}
            <div className="fm-sheet-hdr-copy">
              <div className="fm-eyebrow">AUDIO MIX</div>
              <div className="fm-sheet-title">{selClip ? selClip.label || 'Selected clip' : 'Select clip for audio'}</div>
            </div>
          </div>
          <div className="fm-panel-scroll">
            {selClip ? (
              <>
                <label className="fm-slider-field">
                  <div>
                    <span><Volume2 size={14} /> Gain / Volume</span>
                    <span className="fm-mono">{Math.round(vol * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={vol}
                    onChange={(e) => p.onUpdateFx(selClip.id, { vol: parseFloat(e.target.value) })}
                  />
                </label>
                <label className="fm-slider-field">
                  <div>
                    <span>Fade In</span>
                    <span className="fm-mono">{fadeIn.toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.1}
                    value={fadeIn}
                    onChange={(e) => p.onUpdateFx(selClip.id, { fadeIn: parseFloat(e.target.value) })}
                  />
                </label>
                <label className="fm-slider-field">
                  <div>
                    <span>Fade Out</span>
                    <span className="fm-mono">{fadeOut.toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.1}
                    value={fadeOut}
                    onChange={(e) => p.onUpdateFx(selClip.id, { fadeOut: parseFloat(e.target.value) })}
                  />
                </label>
                <button
                  type="button"
                  className="fm-choice-pill"
                  onClick={() => p.onDetachAudio(selClip.id)}
                >
                  <Music size={15} /> Detach Audio to Track
                </button>
              </>
            ) : (
              <div className="fm-empty-inline">Tap a video or audio clip on the timeline to adjust levels and fades.</div>
            )}
          </div>
        </div>
      );
    }

    if (tool === 'color') {
      const bri = selClip?.fx?.bri ?? 1;
      const con = selClip?.fx?.con ?? 1;
      const sat = selClip?.fx?.sat ?? 1;
      return (
        <div className="fm-sheet-body">
          <div className="fm-sheet-hdr">
            {inModalSheet && (
              <button type="button" className="fm-icon-btn" onClick={() => setActiveSheet(null)}>
                <X size={18} />
              </button>
            )}
            <div className="fm-sheet-hdr-copy">
              <div className="fm-eyebrow">COLOR &amp; LOOKS</div>
              <div className="fm-sheet-title">Project Grade</div>
            </div>
          </div>
          <div className="fm-panel-scroll">
            <div className="fm-group">
              <div className="fm-group-lbl">Film Looks</div>
              <div className="fm-look-grid">
                <button
                  type="button"
                  className={`fm-look-card ${!p.activeLookId ? 'on' : ''}`}
                  onClick={() => p.onSetLook(null)}
                >
                  <div className="fm-look-swatches">
                    <span style={{ background: '#333' }} />
                    <span style={{ background: '#777' }} />
                    <span style={{ background: '#bbb' }} />
                  </div>
                  <span>Neutral</span>
                </button>
                {p.looks.map((lk) => (
                  <button
                    key={lk.id}
                    type="button"
                    className={`fm-look-card ${p.activeLookId === lk.id ? 'on' : ''}`}
                    onClick={() => p.onSetLook(lk.id)}
                  >
                    <div className="fm-look-swatches">
                      {lk.sw.slice(0, 3).map((hex, i) => (
                        <span key={i} style={{ background: hex }} />
                      ))}
                    </div>
                    <span>{lk.name}</span>
                  </button>
                ))}
              </div>
            </div>
            {selClip && (
              <>
                <label className="fm-slider-field">
                  <div>
                    <span>Exposure</span>
                    <span className="fm-mono">{Math.round(bri * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={1.8}
                    step={0.02}
                    value={bri}
                    onChange={(e) => p.onUpdateFx(selClip.id, { bri: parseFloat(e.target.value) })}
                  />
                </label>
                <label className="fm-slider-field">
                  <div>
                    <span>Contrast</span>
                    <span className="fm-mono">{Math.round(con * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={1.8}
                    step={0.02}
                    value={con}
                    onChange={(e) => p.onUpdateFx(selClip.id, { con: parseFloat(e.target.value) })}
                  />
                </label>
                <label className="fm-slider-field">
                  <div>
                    <span>Saturation</span>
                    <span className="fm-mono">{Math.round(sat * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={sat}
                    onChange={(e) => p.onUpdateFx(selClip.id, { sat: parseFloat(e.target.value) })}
                  />
                </label>
              </>
            )}
          </div>
        </div>
      );
    }

    if (tool === 'fx') {
      const op = selClip?.fx?.op ?? 1;
      const sc = selClip?.fx?.sc ?? 1;
      const blur = selClip?.fx?.blur ?? 0;
      return (
        <div className="fm-sheet-body">
          <div className="fm-sheet-hdr">
            {inModalSheet && (
              <button type="button" className="fm-icon-btn" onClick={() => setActiveSheet(null)}>
                <X size={18} />
              </button>
            )}
            <div className="fm-sheet-hdr-copy">
              <div className="fm-eyebrow">TRANSFORM &amp; FX</div>
              <div className="fm-sheet-title">{selClip ? selClip.label || 'Clip FX' : 'Select a clip'}</div>
            </div>
          </div>
          <div className="fm-panel-scroll">
            {selClip ? (
              <>
                <label className="fm-slider-field">
                  <div>
                    <span>Opacity</span>
                    <span className="fm-mono">{Math.round(op * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={op}
                    onChange={(e) => p.onUpdateFx(selClip.id, { op: parseFloat(e.target.value) })}
                  />
                </label>
                <label className="fm-slider-field">
                  <div>
                    <span>Scale / Reframe</span>
                    <span className="fm-mono">{Math.round(sc * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.5}
                    step={0.05}
                    value={sc}
                    onChange={(e) => p.onUpdateFx(selClip.id, { sc: parseFloat(e.target.value) })}
                  />
                </label>
                <label className="fm-slider-field">
                  <div>
                    <span>Blur</span>
                    <span className="fm-mono">{blur.toFixed(0)}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={24}
                    step={1}
                    value={blur}
                    onChange={(e) => p.onUpdateFx(selClip.id, { blur: parseFloat(e.target.value) })}
                  />
                </label>
              </>
            ) : (
              <div className="fm-empty-inline">Tap a video or title clip to adjust opacity, zoom reframe, and blur.</div>
            )}
          </div>
        </div>
      );
    }

    if (tool === 'text') {
      return (
        <div className="fm-sheet-body">
          <div className="fm-sheet-hdr">
            {inModalSheet && (
              <button type="button" className="fm-icon-btn" onClick={() => setActiveSheet(null)}>
                <X size={18} />
              </button>
            )}
            <div className="fm-sheet-hdr-copy">
              <div className="fm-eyebrow">TITLES &amp; GRAPHICS</div>
              <div className="fm-sheet-title">Add to Playhead</div>
            </div>
          </div>
          <div className="fm-panel-scroll">
            <label className="fm-field">
              <span>Title text</span>
              <input
                type="text"
                value={newTitleText}
                onChange={(e) => setNewTitleText(e.target.value)}
              />
            </label>
            <div className="fm-pill-strip">
              {(['modern', 'classic', 'minimal'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`fm-choice-pill ${newTitleStyle === st ? 'on' : ''}`}
                  onClick={() => setNewTitleStyle(st)}
                >
                  {st[0].toUpperCase() + st.slice(1)}
                </button>
              ))}
            </div>
            <div className="fm-pill-grid-2">
              <button
                type="button"
                className="fm-choice-pill on"
                onClick={() => {
                  p.onAddTitle(newTitleText, newTitleStyle);
                  if (inModalSheet) setActiveSheet(null);
                }}
              >
                <Plus size={15} /> Add Title Clip
              </button>
              <button
                type="button"
                className="fm-choice-pill"
                onClick={() => {
                  p.onOpenLowerThirds();
                  if (inModalSheet) setActiveSheet(null);
                }}
              >
                <Sparkles size={15} /> Lower Thirds Gallery
              </button>
            </div>
          </div>
        </div>
      );
    }

    // Media Bin Sheet
    const pool = p.prod?.mediaPool || [];
    return (
      <div className="fm-sheet-body">
        <div className="fm-sheet-hdr">
          {inModalSheet && (
            <button type="button" className="fm-icon-btn" onClick={() => setActiveSheet(null)}>
              <X size={18} />
            </button>
          )}
          <div className="fm-sheet-hdr-copy">
            <div className="fm-eyebrow">MEDIA BIN</div>
            <div className="fm-sheet-title">{pool.length} Assets</div>
          </div>
          <button type="button" className="fm-chip-outline" onClick={p.onImportFiles}>
            <Plus size={14} /> Import
          </button>
        </div>
        <div className="fm-panel-scroll">
          {pool.length === 0 ? (
            <div className="fm-empty-inline">No media imported yet. Tap Import to add video, audio, or stills.</div>
          ) : (
            <div className="fm-media-list">
              {pool.map((asset: any) => (
                <div key={asset.id} className="fm-media-row">
                  <div className="fm-media-icon">
                    {asset.type === 'audio' ? <Music size={16} /> : <Film size={16} />}
                  </div>
                  <div className="fm-media-info">
                    <div className="fm-media-name">{asset.name}</div>
                    <div className="fm-mono fm-media-sub">
                      {(asset.type || 'media').toUpperCase()} · {asset.duration ? `${Number(asset.duration).toFixed(1)}s` : '—'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="fm-chip-outline"
                    onClick={() => {
                      p.onInsertAsset(asset);
                      p.ping(`Inserted ${asset.name}`);
                    }}
                  >
                    + Cut
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── Reusable Multi-Track Touch Timeline ────────────────────────────────────
  const renderTouchTimeline = () => (
    <div
      className="fm-tl-wrap"
      onTouchStart={handleTimelineTouchStart}
      onTouchMove={handleTimelineTouchMove}
      onTouchEnd={handleTimelineTouchEnd}
    >
      {/* Left Fixed Track Headers */}
      <div className="fm-tl-rail">
        <div className="fm-tl-rail-top" />
        <div className="fm-tl-lane-lbl" style={{ height: 30 }}>T1</div>
        <div className="fm-tl-lane-lbl" style={{ height: 56 }}>V1</div>
        <div className="fm-tl-lane-lbl" style={{ height: 44 }}>A1</div>
        <div className="fm-tl-lane-lbl" style={{ height: 32 }}>CC</div>
      </div>

      {/* Scrollable Timeline Content */}
      <div className="fm-tl-scroll" ref={tlScrollRef}>
        <div className="fm-tl-inner" style={{ width: tlWidthPx }}>
          {/* Interactive Ruler */}
          <div
            className="fm-tl-ruler"
            onPointerDown={(e) => {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              scrubFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1 || e.pointerType === 'touch') {
                scrubFromClientX(e.clientX);
              }
            }}
          >
            {rulerTicks.map((t) => (
              <span
                key={t}
                className="fm-tl-tick"
                style={{ left: Math.round(t * pxPerSec) }}
              >
                {formatRulerTick(t)}
              </span>
            ))}
            {p.markers.map((m) => (
              <span
                key={m.id}
                className="fm-tl-marker"
                title={m.label || formatFabulaTimecode(m.t, p.fps, p.dropFrame, true)}
                style={{
                  left: Math.round(m.t * pxPerSec) - 5,
                  background: m.color || '#FF8C00',
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  p.onSeek(m.t);
                }}
              />
            ))}
          </div>

          {/* T1 Title Lane */}
          <div className="fm-tl-lane" style={{ height: 30 }}>
            {titleClips.map((c) => {
              const selected = p.selClipId === c.id;
              return (
                <div
                  key={c.id}
                  className={`fm-clip fm-clip-title ${selected ? 'sel' : ''}`}
                  style={{
                    left: Math.round(c.start * pxPerSec),
                    width: Math.max(44, Math.round(c.duration * pxPerSec)),
                  }}
                  onClick={() => p.onSelectClip(selected ? null : c.id)}
                >
                  <span>{c.label || c.text || 'Title'}</span>
                </div>
              );
            })}
          </div>

          {/* V1 Video Lane (with magnified orange trim handles when selected) */}
          <div className="fm-tl-lane" style={{ height: 56 }}>
            {videoClips.map((c) => {
              const selected = p.selClipId === c.id;
              return (
                <div
                  key={c.id}
                  className={`fm-clip fm-clip-video ${selected ? 'sel' : ''}`}
                  style={{
                    left: Math.round(c.start * pxPerSec),
                    width: Math.max(54, Math.round(c.duration * pxPerSec)),
                  }}
                  onClick={() => p.onSelectClip(selected ? null : c.id)}
                >
                  <div className="fm-clip-filmstrip" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className="fm-clip-label">{c.label || 'Video clip'}</div>
                  {selected && (
                    <>
                      <div
                        className="fm-trim-handle left"
                        title="Drag to trim in-point"
                        onPointerDown={(e) => startTrimDrag(e, c, 'left')}
                        onPointerMove={moveTrimDrag}
                        onPointerUp={endTrimDrag}
                        onPointerCancel={endTrimDrag}
                      >
                        <i />
                      </div>
                      <div
                        className="fm-trim-handle right"
                        title="Drag to trim out-point"
                        onPointerDown={(e) => startTrimDrag(e, c, 'right')}
                        onPointerMove={moveTrimDrag}
                        onPointerUp={endTrimDrag}
                        onPointerCancel={endTrimDrag}
                      >
                        <i />
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* A1 Audio Lane */}
          <div className="fm-tl-lane" style={{ height: 44 }}>
            {audioClips.map((c) => {
              const selected = p.selClipId === c.id;
              return (
                <div
                  key={c.id}
                  className={`fm-clip fm-clip-audio ${selected ? 'sel' : ''}`}
                  style={{
                    left: Math.round(c.start * pxPerSec),
                    width: Math.max(48, Math.round(c.duration * pxPerSec)),
                  }}
                  onClick={() => p.onSelectClip(selected ? null : c.id)}
                >
                  <div className="fm-wave" aria-hidden="true">
                    {WAVEFORM_BARS.map((h, i) => (
                      <span key={i} style={{ height: `${Math.min(100, h * 2.5)}%` }} />
                    ))}
                  </div>
                  <span className="fm-clip-audio-lbl">{c.label || 'Audio'}</span>
                </div>
              );
            })}
          </div>

          {/* CC Captions Lane */}
          <div className="fm-tl-lane" style={{ height: 32 }}>
            {captionClips.map((c) => {
              const selected = p.selClipId === c.id || activeCue?.id === c.id;
              return (
                <div
                  key={c.id}
                  className={`fm-clip fm-clip-cc ${selected ? 'sel' : ''}`}
                  style={{
                    left: Math.round(c.start * pxPerSec),
                    width: Math.max(48, Math.round(c.duration * pxPerSec)),
                  }}
                  onClick={() => {
                    p.onSelectClip(c.id);
                    setSelectedCueId(c.id);
                    p.onSeek(c.start);
                  }}
                >
                  <span>{c.text || c.label || 'Caption'}</span>
                </div>
              );
            })}
          </div>

          {/* Orange Playhead Line */}
          <div
            className="fm-playhead"
            style={{ left: Math.round(p.playhead * pxPerSec) }}
          >
            <span className="fm-playhead-cap" />
          </div>
        </div>
      </div>

      {/* Zoom Scale Controls Overlay */}
      <div className="fm-tl-zoom">
        <button
          type="button"
          aria-label="Zoom out timeline"
          onClick={() => p.onZoomChange(Math.max(0.3, +(p.zoom - 0.25).toFixed(2)))}
        >
          <ZoomOut size={14} />
        </button>
        <span className="fm-mono">{Math.round(p.zoom * 100)}%</span>
        <button
          type="button"
          aria-label="Zoom in timeline"
          onClick={() => p.onZoomChange(Math.min(3.5, +(p.zoom + 0.25).toFixed(2)))}
        >
          <ZoomIn size={14} />
        </button>
      </div>
    </div>
  );

  // ── Reusable Program Preview Box ───────────────────────────────────────────
  const isVerticalAspect = p.aspect === '9:16' || p.aspect === '4:5';
  const renderPreviewBox = (extraClass = '') => (
    <div
      className={`fm-preview pj-dark-stage ${isVerticalAspect ? 'vertical' : ''} ${extraClass}`}
      data-keep-dark="true"
      onClick={p.onTogglePlay}
    >
      <div className="fm-preview-stage">{p.programMonitorNode}</div>
      <div className="fm-preview-badge">PROGRAM</div>
      <button
        type="button"
        className="fm-preview-fs"
        aria-label={fullscreenMonitor ? 'Exit full screen preview' : 'Full screen preview'}
        onClick={(e) => {
          e.stopPropagation();
          setFullscreenMonitor((v) => !v);
        }}
      >
        {fullscreenMonitor ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
    </div>
  );

  // ── Reusable Transport Strip ───────────────────────────────────────────────
  const renderTransportStrip = (compactRow = false) => (
    <div className={`fm-transport ${compactRow ? 'compact' : ''}`}>
      <div className="fm-tc-block">
        <div className="fm-mono fm-tc-now">
          {formatFabulaTimecode(p.playhead, p.fps, p.dropFrame)}
        </div>
        <div className="fm-mono fm-tc-dur">
          of {formatFabulaTimecode(p.durationSec, p.fps, p.dropFrame)}
        </div>
      </div>
      <button
        type="button"
        className="fm-icon-btn fm-ghost"
        aria-label="Previous edit"
        onClick={() => p.onJumpEdit(-1)}
      >
        <SkipBack size={18} />
      </button>
      <button
        type="button"
        className="fm-play-orange"
        aria-label={p.playing ? 'Pause' : 'Play'}
        onClick={p.onTogglePlay}
      >
        {p.playing ? <Pause size={20} /> : <Play size={20} />}
      </button>
      <button
        type="button"
        className="fm-icon-btn fm-ghost"
        aria-label="Next edit"
        onClick={() => p.onJumpEdit(1)}
      >
        <SkipForward size={18} />
      </button>
      <button
        type="button"
        className="fm-icon-btn fm-marker-btn"
        aria-label="Add marker"
        onClick={() => {
          p.onAddMarker('#FF8C00');
          p.ping('Marker added');
        }}
      >
        <Bookmark size={16} />
      </button>
    </div>
  );

  // ── Screen 3: Second-Screen Companion / Pairing Hub ────────────────────────
  if (screen === 'pair') {
    return (
      <div className="fm-root">
        <style>{MOBILE_SHELL_CSS}</style>
        <FabulaSecondScreen
          initialCode={p.initialSecondScreenCode || ''}
          hostCode={p.hostCode}
          hostStatus={p.hostStatus}
          hostPeers={p.hostPeers}
          onStartHosting={p.onStartHosting}
          onStopHosting={p.onStopHosting}
          onBack={() => setScreen(p.prod ? 'editor' : 'projects')}
        />
      </div>
    );
  }

  // ── Screen 1: Mobile Projects View (matches Projects.dc.html) ──────────────
  if (screen === 'projects') {
    return (
      <div className="fm-root">
        <style>{MOBILE_SHELL_CSS}</style>

        <header className="fm-proj-hdr">
          <div className="fm-proj-hdr-top">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="fm-eyebrow">FABULA</div>
              <h1 className="fm-proj-h1">Projects</h1>
            </div>
            <button
              type="button"
              className="fm-icon-btn"
              aria-label="Search projects"
              onClick={() => setProjSearchOpen((v) => !v)}
            >
              <Search size={18} />
            </button>
            <button
              type="button"
              className={`fm-icon-btn ${p.hostCode ? 'fm-paired-dot' : ''}`}
              aria-label="Pair a second screen"
              onClick={() => setScreen('pair')}
            >
              <Tv2 size={18} />
            </button>
          </div>

          {projSearchOpen && (
            <div className="fm-search-bar">
              <Search size={15} />
              <input
                type="text"
                placeholder="Search projects…"
                value={projSearch}
                onChange={(e) => setProjSearch(e.target.value)}
                autoFocus
              />
              {projSearch && (
                <button type="button" aria-label="Clear search" onClick={() => setProjSearch('')}>
                  <X size={15} />
                </button>
              )}
            </div>
          )}

          <div className="fm-filter-row" role="tablist">
            {([
              ['all', 'All'],
              ['shared', 'Shared'],
              ['delivering', 'Delivering'],
              ['templates', 'Templates'],
            ] as const).map(([id, lab]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={projFilter === id}
                className={`fm-filter-pill ${projFilter === id ? 'on' : ''}`}
                onClick={() => setProjFilter(id)}
              >
                {lab}
              </button>
            ))}
          </div>
        </header>

        <div className="fm-proj-body">
          {/* ONE Gradient CTA on Projects View: New project */}
          <div className="fm-proj-cta-bar">
            <button
              type="button"
              className="fm-cta-wide"
              onClick={() => setNewProjModal(true)}
            >
              <Plus size={18} /> New project
            </button>
          </div>

          {/* Featured Hero Card */}
          {featuredProject && (
            <div className="fm-hero-card">
              <div
                className="fm-hero-art pj-dark-stage"
                data-keep-dark="true"
                onClick={() => {
                  if (featuredProject.isCurrent) {
                    p.onSetPage('edit');
                    setScreen('editor');
                  } else {
                    p.onOpenProject(featuredProject.id);
                    p.onSetPage('edit');
                    setScreen('editor');
                  }
                }}
              >
                <div className="fm-hero-sun" />
                <div className="fm-hero-scrim" />
                <div className="fm-hero-sync">
                  <span className="fm-sync-dot" />
                  {p.saveState === 'saving' ? 'Syncing…' : 'Synced · cloud ready'}
                </div>
                <div className="fm-hero-meta">
                  <div className="fm-hero-title">{featuredProject.title}</div>
                  <div className="fm-mono fm-hero-sub">
                    {featuredProject.durationTc} · {featuredProject.aspect} · {featuredProject.fps} fps · {featuredProject.tracksCount} tracks
                  </div>
                </div>
              </div>
              <div className="fm-hero-actions">
                <button
                  type="button"
                  className="fm-btn-glass fm-btn-grow"
                  onClick={() => {
                    if (!featuredProject.isCurrent) p.onOpenProject(featuredProject.id);
                    p.onSetPage('edit');
                    setScreen('editor');
                  }}
                >
                  Continue editing <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  className="fm-icon-btn"
                  aria-label="Open second screen"
                  onClick={() => setScreen('pair')}
                >
                  <Radio size={17} />
                </button>
              </div>
            </div>
          )}

          {/* Recent Projects List */}
          <div className="fm-section-hdr">
            <span className="fm-eyebrow">RECENT</span>
            <button
              type="button"
              className="fm-chip-outline"
              onClick={p.onRequestDesktopView}
              title="Switch to full desktop NLE layout"
            >
              Desktop UI
            </button>
          </div>

          <div className="fm-proj-list">
            {filteredProjects.length === 0 ? (
              <div className="fm-empty-inline">
                No matching projects yet. Tap <strong>New project</strong> above to begin cutting.
              </div>
            ) : (
              filteredProjects.map((item) => {
                const job = activeJobs.find((j) => j.sequence === item.title);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="fm-proj-row"
                    onClick={() => {
                      p.onOpenProject(item.id, { shared: !!item.sharedFrom });
                      p.onSetPage('edit');
                      setScreen('editor');
                    }}
                  >
                    <div className="fm-proj-thumb pj-dark-stage" data-keep-dark="true">
                      <Film size={18} />
                    </div>
                    <div className="fm-proj-info">
                      <div className="fm-proj-name">{item.title || 'Untitled'}</div>
                      <div className="fm-mono fm-proj-meta">
                        {item.aspect || '16:9'} · {item.type === 'tv-series' ? 'Series' : 'Film'}
                        {item.sceneCount ? ` · ${item.sceneCount} scenes` : ''}
                      </div>
                    </div>
                    {job ? (
                      <span className="fm-badge-orange">Render {Math.round(job.pct || 0)}%</span>
                    ) : item.sharedFrom ? (
                      <span className="fm-badge-ok">Shared</span>
                    ) : (
                      <span className="fm-badge-muted">Draft</span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Bottom Nav matching Projects.dc.html */}
        <nav className="fm-bottom-nav" aria-label="Fabula navigation">
          <button type="button" className="on" onClick={() => setScreen('projects')}>
            <Film size={19} />
            <span>Projects</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (p.prod) {
                setScreen('editor');
                setActiveSheet('media');
              } else {
                p.ping('Open or create a project first.');
              }
            }}
          >
            <FolderOpen size={19} />
            <span>Media</span>
          </button>
          <button
            type="button"
            className="fm-nav-queue"
            onClick={() => {
              if (p.prod) {
                setScreen('editor');
                setActiveSheet('deliver');
              } else {
                p.ping('Open a project to view its render queue.');
              }
            }}
          >
            <ListVideo size={19} />
            <span>Queue</span>
            {activeJobs.length > 0 && <i className="fm-nav-dot" />}
          </button>
          <button type="button" onClick={() => setScreen('pair')}>
            <Tv2 size={19} />
            <span>Pair</span>
          </button>
        </nav>

        {/* New Project Modal Sheet */}
        {newProjModal && (
          <div className="fm-sheet-backdrop" onClick={() => setNewProjModal(false)}>
            <div className="fm-sheet fm-sheet-compact" onClick={(e) => e.stopPropagation()}>
              <div className="fm-sheet-handle" />
              <div className="fm-sheet-hdr">
                <div className="fm-sheet-hdr-copy">
                  <div className="fm-eyebrow">NEW PROJECT</div>
                  <div className="fm-sheet-title">Create Timeline</div>
                </div>
                <button type="button" className="fm-icon-btn" onClick={() => setNewProjModal(false)}>
                  <X size={18} />
                </button>
              </div>
              <div className="fm-panel-scroll">
                <label className="fm-field">
                  <span>Project title</span>
                  <input
                    type="text"
                    placeholder="Sunday Service · Highlights"
                    value={newProjTitle}
                    onChange={(e) => setNewProjTitle(e.target.value)}
                    autoFocus
                  />
                </label>
                <div className="fm-group">
                  <div className="fm-group-lbl">Aspect Ratio</div>
                  <div className="fm-pill-grid-2">
                    {([
                      ['16:9', '16:9 Widescreen'],
                      ['9:16', '9:16 Vertical'],
                      ['2.39:1', '2.39:1 Cinema'],
                      ['1:1', '1:1 Square'],
                    ] as const).map(([a, lab]) => (
                      <button
                        key={a}
                        type="button"
                        className={`fm-choice-pill ${newProjAspect === a ? 'on' : ''}`}
                        onClick={() => setNewProjAspect(a)}
                      >
                        {lab}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="fm-group">
                  <div className="fm-group-lbl">Format</div>
                  <div className="fm-pill-strip">
                    <button
                      type="button"
                      className={`fm-choice-pill ${newProjType === 'film' ? 'on' : ''}`}
                      onClick={() => setNewProjType('film')}
                    >
                      Film / Cut
                    </button>
                    <button
                      type="button"
                      className={`fm-choice-pill ${newProjType === 'tv-series' ? 'on' : ''}`}
                      onClick={() => setNewProjType('tv-series')}
                    >
                      Series / Episodic
                    </button>
                  </div>
                </div>
              </div>
              <div className="fm-sheet-footer">
                <button
                  type="button"
                  className="fm-cta-wide"
                  disabled={!newProjTitle.trim()}
                  onClick={async () => {
                    await p.onCreateProject(newProjTitle.trim(), newProjType, newProjAspect);
                    setNewProjTitle('');
                    setNewProjModal(false);
                    setScreen('editor');
                  }}
                >
                  <Check size={17} /> Create &amp; Start Cutting
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Screen 2: Editor (Portrait | Landscape | Foldable Book/Tabletop) ───────
  const saveDotColor =
    p.saveState === 'saving'
      ? '#FF8C00'
      : p.saveState === 'error'
        ? '#EF4444'
        : '#06D6A0';
  const saveLabel =
    p.saveState === 'saving'
      ? 'Saving…'
      : p.saveState === 'offline'
        ? 'Offline · saved'
        : 'Saved · synced';

  return (
    <div className={`fm-root fm-mode-${p.viewportMode}`}>
      <style>{MOBILE_SHELL_CSS}</style>

      {/* Top Bar (matches EditorPortrait.dc.html + adds Redo, 2nd-Screen pair & Foldable posture) */}
      <header className="fm-ed-hdr">
        <button
          type="button"
          className="fm-icon-btn fm-ghost"
          aria-label="Back to projects"
          onClick={() => setScreen('projects')}
        >
          <ArrowLeft size={19} />
        </button>

        <div className="fm-ed-title-wrap">
          <div className="fm-ed-title">{p.prod?.title || 'Fabula Cut'}</div>
          <div className="fm-ed-sync">
            <span className="fm-sync-dot" style={{ background: saveDotColor }} />
            <span>{saveLabel}</span>
            {p.hostPeers.length > 0 && <span className="fm-paired-pill">· 2nd Screen live</span>}
          </div>
        </div>

        {isFoldable && (
          <button
            type="button"
            className="fm-chip-outline"
            title="Toggle Book two-pane or Tabletop jog mode"
            onClick={() => setFoldPosture((cur) => (cur === 'book' ? 'tabletop' : 'book'))}
          >
            {foldPosture === 'book' ? <Monitor size={14} /> : <Columns2 size={14} />}
            <span>{foldPosture === 'book' ? 'Tabletop' : 'Book'}</span>
          </button>
        )}

        <button
          type="button"
          className="fm-icon-btn fm-ghost"
          aria-label="Undo"
          disabled={!p.canUndo}
          onClick={p.onUndo}
        >
          <Undo2 size={18} />
        </button>

        {!isPortrait && (
          <button
            type="button"
            className="fm-icon-btn fm-ghost"
            aria-label="Redo"
            disabled={!p.canRedo}
            onClick={p.onRedo}
          >
            <Redo2 size={18} />
          </button>
        )}

        <button
          type="button"
          className={`fm-icon-btn fm-ghost ${p.hostCode ? 'fm-paired-dot' : ''}`}
          aria-label="Second screen pairing"
          onClick={() => setScreen('pair')}
        >
          <Tv2 size={18} />
        </button>

        {/* ONE Gradient CTA on Editor screen */}
        <button
          type="button"
          className="fm-cta-sm"
          onClick={() => handleSelectTool('deliver')}
        >
          Export
        </button>
      </header>

      {/* Fullscreen Preview Overlay */}
      {fullscreenMonitor && (
        <div className="fm-fs-overlay pj-dark-stage" data-keep-dark="true">
          {renderPreviewBox('fm-preview-full')}
          <div className="fm-fs-bar">{renderTransportStrip(true)}</div>
        </div>
      )}

      {/* ── FOLDABLE TABLETOP MODE: Monitor top half, Jog/Shuttle/Markers bottom half ── */}
      {isFoldable && foldPosture === 'tabletop' && (
        <div className="fm-tabletop">
          <div className="fm-tabletop-top">{renderPreviewBox('fm-preview-grow')}</div>
          <div className="fm-tabletop-hinge">
            <span className="fm-eyebrow">TABLETOP · HINGE CONTROLLER</span>
          </div>
          <div className="fm-tabletop-bottom">
            <FabulaSecondScreen
              compact
              localState={p.localRemoteState}
              onLocalCommand={p.onLocalRemoteCommand}
              initialTab="jog"
            />
          </div>
        </div>
      )}

      {/* ── FOLDABLE BOOK TWO-PANE MODE (~760–1024px): Preview + Inspector above full-width timeline ── */}
      {isFoldable && foldPosture === 'book' && (
        <div className="fm-fold-book">
          <div className="fm-fold-upper">
            <div className="fm-fold-left">
              {renderPreviewBox('fm-preview-grow')}
              {renderTransportStrip(true)}
            </div>
            <div className="fm-fold-right">
              <div className="fm-fold-tabs" role="tablist">
                {([
                  ['captions', 'Captions'],
                  ['trim', 'Clip'],
                  ['audio', 'Audio'],
                  ['color', 'Color'],
                  ['fx', 'FX'],
                  ['text', 'Text'],
                  ['media', 'Media'],
                  ['deliver', 'Deliver'],
                ] as const).map(([id, lab]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={foldInspectorTab === id}
                    className={foldInspectorTab === id ? 'on' : ''}
                    onClick={() => setFoldInspectorTab(id)}
                  >
                    {lab}
                  </button>
                ))}
              </div>
              <div className="fm-fold-pane">
                {renderToolPanelContent(foldInspectorTab, false)}
              </div>
            </div>
          </div>

          <div className="fm-fold-lower">
            <div className="fm-quick-tray">
              <button type="button" onClick={p.onBladeAtPlayhead}>Split at playhead</button>
              <button type="button" onClick={() => setFoldInspectorTab('media')}>+ Media</button>
              <button type="button" disabled={!selClip} onClick={p.onRippleDelete}>Ripple delete</button>
              <button type="button" disabled={!selClip} onClick={p.onLiftDelete}>Delete</button>
              <button type="button" onClick={() => p.onAddMarker('#FF8C00')}>+ Marker</button>
              <button type="button" onClick={p.onNewEdit}>New edit</button>
            </div>
            {renderTouchTimeline()}
          </div>
        </div>
      )}

      {/* ── PHONE LANDSCAPE MODE: Side-by-side Preview left + Timeline & quick tools right ── */}
      {isLandscape && (
        <div className="fm-landscape">
          <div className="fm-land-left">
            {renderPreviewBox('fm-preview-grow')}
            {renderTransportStrip(true)}
          </div>
          <div className="fm-land-right">
            <div className="fm-quick-tray">
              <button type="button" onClick={p.onBladeAtPlayhead}>Split</button>
              <button type="button" onClick={() => setActiveSheet('trim')}>Trim</button>
              <button type="button" onClick={() => setActiveSheet('captions')}>Captions</button>
              <button type="button" onClick={() => setActiveSheet('audio')}>Audio</button>
              <button type="button" onClick={() => setActiveSheet('color')}>Color</button>
              <button type="button" onClick={() => setActiveSheet('fx')}>FX</button>
              <button type="button" onClick={() => setActiveSheet('text')}>Text</button>
              <button type="button" onClick={() => setActiveSheet('media')}>Media</button>
            </div>
            {renderTouchTimeline()}
          </div>
        </div>
      )}

      {/* ── PHONE PORTRAIT MODE (matches EditorPortrait.dc.html) ── */}
      {isPortrait && (
        <div className="fm-portrait">
          <div className="fm-port-preview">{renderPreviewBox()}</div>
          {renderTransportStrip(false)}
          <div className="fm-port-tl">{renderTouchTimeline()}</div>

          {/* Contextual Quick Action Tray */}
          <div className="fm-quick-tray">
            <button type="button" onClick={p.onBladeAtPlayhead}>Split at playhead</button>
            <button type="button" onClick={() => setActiveSheet('trim')}>Trim</button>
            <button type="button" onClick={() => setActiveSheet('media')}>+ Media</button>
            <button type="button" disabled={!selClip} onClick={p.onRippleDelete}>Ripple delete</button>
            <button type="button" disabled={!selClip} onClick={p.onLiftDelete}>Delete</button>
            <button type="button" disabled={!p.canRedo} onClick={p.onRedo}>Redo</button>
          </div>

          {/* Bottom Scrollable Tool Dock */}
          <nav className="fm-dock" aria-label="Editor tools">
            {TOOL_DOCK.map((t) => {
              const isOn = activeSheet === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={isOn}
                  className={`fm-dock-btn ${isOn ? 'on' : ''}`}
                  onClick={() => handleSelectTool(t.id)}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      )}

      {/* Slide-Up Bottom Sheet for Portrait & Landscape */}
      {!isFoldable && activeSheet && (
        <div className="fm-sheet-backdrop" onClick={() => setActiveSheet(null)}>
          <div
            className={`fm-sheet ${activeSheet === 'captions' || activeSheet === 'deliver' ? 'tall' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="fm-sheet-handle" />
            {renderToolPanelContent(activeSheet, true)}
          </div>
        </div>
      )}
    </div>
  );
};

const MOBILE_SHELL_CSS = `
.fm-root {
  --fm-bg: var(--bg-color, #020202);
  --fm-s1: var(--pj-surface, rgba(255,255,255,0.05));
  --fm-s2: var(--pj-surface-2, rgba(255,255,255,0.09));
  --fm-bd: var(--pj-border, rgba(255,255,255,0.10));
  --fm-fg: var(--pj-text, #FFFFFF);
  --fm-fg2: var(--pj-text-2, rgba(255,255,255,0.72));
  --fm-fg3: var(--pj-text-muted, rgba(255,255,255,0.56));
  --fm-eb: var(--pj-accent-ink, #FF8C00);
  --fm-ok: #06D6A0;
  --fm-ok-bg: rgba(6,214,160,0.12);
  --fm-warn: #F59E0B;
  --fm-warn-bg: rgba(245,158,11,0.14);
  --fm-lil: #D0BCFF;
  --fm-tl: #0B0A0F;
  --fm-bar: rgba(12,12,16,0.94);
  --fm-field: rgba(0,0,0,0.38);
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--fm-bg);
  color: var(--fm-fg);
  font-family: 'Inter', system-ui, sans-serif;
  overflow: hidden;
  -webkit-tap-highlight-color: transparent;
}
body.theme-light .fm-root,
body.theme-pastel .fm-root {
  --fm-bg: var(--bg-color, #F8FAFC);
  --fm-s1: rgba(255,255,255,0.92);
  --fm-s2: rgba(15,23,42,0.06);
  --fm-bd: rgba(15,23,42,0.11);
  --fm-ok: #047857;
  --fm-ok-bg: rgba(4,120,87,0.10);
  --fm-warn: #92400E;
  --fm-warn-bg: rgba(245,158,11,0.16);
  --fm-lil: #5B21B6;
  --fm-tl: #EEF2F7;
  --fm-bar: rgba(255,255,255,0.96);
  --fm-field: #F1F5F9;
}
.fm-mono { font-family: 'JetBrains Mono', ui-monospace, monospace; }
.fm-eyebrow {
  font: 700 10px/1 'Outfit', system-ui, sans-serif;
  letter-spacing: 0.26em;
  text-transform: uppercase;
  color: var(--fm-eb);
}
.fm-icon-btn {
  min-width: 44px;
  min-height: 44px;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: var(--fm-s1);
  color: var(--fm-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  position: relative;
}
.fm-icon-btn.fm-ghost {
  border-color: transparent;
  background: transparent;
}
.fm-icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.fm-icon-btn.fm-paired-dot::after {
  content: '';
  position: absolute;
  top: 8px;
  right: 8px;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #00DAF3;
  box-shadow: 0 0 8px #00DAF3;
}
.fm-cta-sm {
  height: 40px;
  padding: 0 16px;
  border-radius: 999px;
  border: 0;
  background: var(--pj-grad-brand, linear-gradient(135deg, #6B0099, #D40055));
  color: #FFFFFF !important;
  font: 600 13px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(212,0,85,0.34);
  flex-shrink: 0;
}
.fm-cta-wide {
  width: 100%;
  min-height: 46px;
  padding: 0 20px;
  border-radius: 999px;
  border: 0;
  background: var(--pj-grad-brand, linear-gradient(135deg, #6B0099, #D40055));
  color: #FFFFFF !important;
  font: 600 14px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(212,0,85,0.35);
}
.fm-cta-wide:disabled { opacity: 0.4; cursor: not-allowed; }
.fm-btn-glass {
  min-height: 44px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: var(--fm-s1);
  color: var(--fm-fg);
  font: 600 13px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  cursor: pointer;
}
.fm-btn-grow { flex: 1; }
.fm-chip-outline {
  min-height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: var(--fm-s1);
  color: var(--fm-fg);
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
}
.fm-sync-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--fm-ok);
  display: inline-block;
  flex-shrink: 0;
}

/* ── Projects View ── */
.fm-proj-hdr {
  padding: 18px 18px 10px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex-shrink: 0;
}
.fm-proj-hdr-top { display: flex; align-items: center; gap: 8px; }
.fm-proj-h1 {
  margin: 5px 0 0;
  font: 800 30px/1 'Outfit', system-ui, sans-serif;
  letter-spacing: -0.02em;
}
.fm-search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
  color: var(--fm-fg3);
}
.fm-search-bar input {
  flex: 1;
  border: 0;
  background: transparent;
  color: var(--fm-fg);
  font-size: 14px;
  outline: none;
}
.fm-search-bar button {
  border: 0;
  background: transparent;
  color: var(--fm-fg3);
  cursor: pointer;
  display: flex;
}
.fm-filter-row {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}
.fm-filter-row::-webkit-scrollbar { display: none; }
.fm-filter-pill {
  flex: 0 0 auto;
  height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: transparent;
  color: var(--fm-fg2);
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  cursor: pointer;
}
.fm-filter-pill.on {
  border-color: transparent;
  background: var(--fm-fg);
  color: var(--fm-bg);
}
.fm-proj-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.fm-proj-cta-bar { display: flex; }
.fm-hero-card {
  border-radius: 24px;
  overflow: hidden;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
}
.fm-hero-art {
  height: 154px;
  position: relative;
  background: linear-gradient(155deg, #241038 0%, #12091A 65%, #09060E 100%);
  cursor: pointer;
  overflow: hidden;
}
.fm-hero-sun {
  position: absolute;
  right: 36px;
  top: 26px;
  width: 62px;
  height: 62px;
  border-radius: 999px;
  background: radial-gradient(circle, #FF8C00 0%, #B44816 70%, transparent 100%);
  opacity: 0.85;
}
.fm-hero-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(to top, rgba(0,0,0,0.84) 0%, transparent 65%);
}
.fm-hero-sync {
  position: absolute;
  left: 14px;
  top: 12px;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(0,0,0,0.58);
  color: #FFFFFF;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font: 600 11px/1 'Inter', system-ui, sans-serif;
}
.fm-hero-meta {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 12px;
  color: #FFFFFF;
}
.fm-hero-title {
  font: 700 18px/1.15 'Outfit', system-ui, sans-serif;
}
.fm-hero-sub {
  font-size: 11px;
  color: rgba(255,255,255,0.75);
  margin-top: 3px;
}
.fm-hero-actions {
  padding: 12px;
  display: flex;
  gap: 8px;
}
.fm-section-hdr {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.fm-proj-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fm-proj-row {
  width: 100%;
  text-align: left;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 10px;
  border-radius: 16px;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
  color: var(--fm-fg);
  cursor: pointer;
}
.fm-proj-thumb {
  width: 72px;
  height: 48px;
  border-radius: 10px;
  background: linear-gradient(135deg, #1E132E, #0F1D2C);
  color: rgba(255,255,255,0.62);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.fm-proj-info { flex: 1; min-width: 0; }
.fm-proj-name {
  font: 600 14px/1.25 'Outfit', system-ui, sans-serif;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fm-proj-meta {
  font-size: 11px;
  color: var(--fm-fg3);
  margin-top: 2px;
}
.fm-badge-orange {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: rgba(255,140,0,0.16);
  color: var(--fm-eb);
  display: inline-flex;
  align-items: center;
  font: 600 11px/1 'Inter', system-ui, sans-serif;
  flex-shrink: 0;
}
.fm-badge-ok {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--fm-ok-bg);
  color: var(--fm-ok);
  display: inline-flex;
  align-items: center;
  font: 600 11px/1 'Inter', system-ui, sans-serif;
  flex-shrink: 0;
}
.fm-badge-muted {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--fm-s2);
  color: var(--fm-fg2);
  display: inline-flex;
  align-items: center;
  font: 600 11px/1 'Inter', system-ui, sans-serif;
  flex-shrink: 0;
}
.fm-bottom-nav {
  height: 74px;
  padding: 0 10px 10px;
  box-sizing: border-box;
  border-top: 1px solid var(--fm-bd);
  background: var(--fm-bar);
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: center;
  flex-shrink: 0;
}
.fm-bottom-nav button {
  min-height: 52px;
  border: 0;
  background: transparent;
  color: var(--fm-fg3);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font: 600 10.5px/1 'Outfit', system-ui, sans-serif;
  cursor: pointer;
  position: relative;
}
.fm-bottom-nav button.on { color: var(--fm-fg); }
.fm-nav-dot {
  position: absolute;
  top: 6px;
  right: 26%;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #FF8C00;
}

/* ── Editor Header ── */
.fm-ed-hdr {
  padding: 8px 10px 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  border-bottom: 1px solid var(--fm-bd);
  background: var(--fm-bar);
  flex-shrink: 0;
}
.fm-ed-title-wrap { flex: 1; min-width: 0; }
.fm-ed-title {
  font: 600 14px/1.2 'Outfit', system-ui, sans-serif;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fm-ed-sync {
  font: 500 11px/1.3 'Inter', system-ui, sans-serif;
  color: var(--fm-fg3);
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 2px;
}
.fm-paired-pill {
  color: #00DAF3;
  font-weight: 600;
}

/* ── Preview Monitor ── */
.fm-preview {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: 225px;
  border-radius: 16px;
  overflow: hidden;
  background: #0D0914;
  border: 1px solid rgba(255,255,255,0.08);
  cursor: pointer;
}
.fm-preview.vertical {
  aspect-ratio: 9 / 16;
  max-height: 250px;
  margin: 0 auto;
  width: auto;
}
.fm-preview.fm-preview-grow {
  aspect-ratio: auto;
  max-height: none;
  flex: 1;
  min-height: 150px;
}
.fm-preview.fm-preview-full {
  aspect-ratio: auto;
  max-height: none;
  flex: 1;
  border-radius: 0;
  border: 0;
}
.fm-preview-stage {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.fm-preview-stage .monitor {
  width: 100%;
  height: 100%;
  padding: 0 !important;
  margin: 0 !important;
  background: transparent !important;
  display: flex !important;
  align-items: center;
  justify-content: center;
}
.fm-preview-stage .monitor .transport { display: none !important; }
.fm-preview-stage .monitor .screen {
  max-width: 100% !important;
  max-height: 100% !important;
  width: 100% !important;
  height: 100% !important;
  border-radius: 0 !important;
  border: 0 !important;
}
.fm-preview-badge {
  position: absolute;
  left: 10px;
  top: 10px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: rgba(0,0,0,0.62);
  color: #FFFFFF;
  display: inline-flex;
  align-items: center;
  font: 700 9.5px/1 'Outfit', system-ui, sans-serif;
  letter-spacing: 0.16em;
  pointer-events: none;
  z-index: 8;
}
.fm-preview-fs {
  position: absolute;
  right: 8px;
  top: 8px;
  width: 36px;
  height: 36px;
  border-radius: 999px;
  border: 0;
  background: rgba(0,0,0,0.56);
  color: #FFFFFF;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 8;
}
.fm-fs-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: #020202;
  display: flex;
  flex-direction: column;
}
.fm-fs-bar {
  padding: 10px 14px;
  background: rgba(12,12,16,0.92);
  border-top: 1px solid rgba(255,255,255,0.1);
}

/* ── Transport Strip ── */
.fm-transport {
  padding: 8px 12px 6px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.fm-transport.compact {
  padding: 6px 8px;
}
.fm-tc-block { flex: 1; min-width: 0; }
.fm-tc-now {
  font-size: 16px;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1;
}
.fm-tc-dur {
  font-size: 10.5px;
  color: var(--fm-fg3);
  margin-top: 3px;
}
.fm-play-orange {
  width: 50px;
  height: 50px;
  border-radius: 999px;
  border: 0;
  background: #FF8C00;
  color: #1A0E00 !important;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(255,140,0,0.36);
  flex-shrink: 0;
}
.fm-marker-btn { color: var(--fm-eb); }

/* ── Multi-Track Touch Timeline ── */
.fm-tl-wrap {
  flex: 1;
  min-height: 166px;
  position: relative;
  display: flex;
  background: var(--fm-tl);
  border-top: 1px solid var(--fm-bd);
  border-bottom: 1px solid var(--fm-bd);
  overflow: hidden;
  touch-action: pan-x pan-y;
}
.fm-tl-rail {
  width: 32px;
  flex-shrink: 0;
  border-right: 1px solid var(--fm-bd);
  display: flex;
  flex-direction: column;
  background: var(--fm-tl);
  z-index: 4;
}
.fm-tl-rail-top {
  height: 24px;
  border-bottom: 1px solid var(--fm-bd);
}
.fm-tl-lane-lbl {
  display: flex;
  align-items: center;
  justify-content: center;
  font: 700 9px/1 'Outfit', system-ui, sans-serif;
  letter-spacing: 0.08em;
  color: var(--fm-fg3);
}
.fm-tl-scroll {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  position: relative;
}
.fm-tl-inner {
  position: relative;
  min-height: 100%;
  padding-bottom: 6px;
}
.fm-tl-ruler {
  height: 24px;
  position: relative;
  border-bottom: 1px solid var(--fm-bd);
  font: 500 9.5px/24px 'JetBrains Mono', ui-monospace, monospace;
  color: var(--fm-fg3);
  cursor: ew-resize;
  touch-action: none;
}
.fm-tl-tick {
  position: absolute;
  top: 0;
  padding-left: 4px;
  border-left: 1px solid var(--fm-bd);
  pointer-events: none;
}
.fm-tl-marker {
  position: absolute;
  top: 5px;
  width: 10px;
  height: 13px;
  clip-path: polygon(0 0, 100% 0, 100% 68%, 50% 100%, 0 68%);
  cursor: pointer;
}
.fm-tl-lane {
  position: relative;
  margin-top: 3px;
}
.fm-clip {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: 9px;
  box-sizing: border-box;
  cursor: pointer;
  user-select: none;
}
.fm-clip-title {
  background: #D0BCFF;
  color: #2B1A55;
  font: 600 11px/28px 'Outfit', system-ui, sans-serif;
  padding: 0 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fm-clip-title.sel { box-shadow: 0 0 0 2px #FF8C00; }
.fm-clip-video {
  background: #4A1A6B;
  color: #F3E8FF;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 3px;
}
.fm-clip-video.sel {
  background: #6B0099;
  color: #FFFFFF;
  box-shadow: 0 0 0 2px #FF8C00;
  z-index: 3;
}
.fm-clip-filmstrip {
  display: flex;
  gap: 2px;
  height: 31px;
}
.fm-clip-filmstrip span {
  flex: 1;
  border-radius: 5px;
  background: rgba(20, 10, 34, 0.52);
}
.fm-clip-label {
  font: 600 10.5px/1 'Outfit', system-ui, sans-serif;
  padding: 2px 5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fm-trim-handle {
  position: absolute;
  top: 5px;
  bottom: 5px;
  width: 16px;
  border-radius: 8px;
  background: #FF8C00;
  display: flex;
  align-items: center;
  justify-content: center;
  touch-action: none;
  cursor: ew-resize;
  z-index: 5;
}
.fm-trim-handle.left { left: -9px; }
.fm-trim-handle.right { right: -9px; }
.fm-trim-handle i {
  width: 2.5px;
  height: 16px;
  border-radius: 2px;
  background: #1A0E00;
}
.fm-clip-audio {
  background: rgba(0,218,243,0.16);
  border: 1px solid rgba(0,218,243,0.45);
  overflow: hidden;
  display: flex;
  align-items: center;
  padding: 0 6px;
}
.fm-clip-audio.sel { box-shadow: 0 0 0 2px #FF8C00; }
.fm-wave {
  position: absolute;
  inset: 6px;
  display: flex;
  align-items: center;
  gap: 2px;
  opacity: 0.65;
  pointer-events: none;
}
.fm-wave span {
  flex: 1;
  min-width: 2px;
  border-radius: 2px;
  background: #00B8CE;
}
.fm-clip-audio-lbl {
  position: relative;
  font: 600 10px/1 'Outfit', system-ui, sans-serif;
  color: var(--fm-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fm-clip-cc {
  background: rgba(255,140,0,0.18);
  border: 1px solid rgba(255,140,0,0.55);
  color: var(--fm-fg);
  font: 500 10.5px/30px 'Inter', system-ui, sans-serif;
  padding: 0 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fm-clip-cc.sel {
  background: rgba(255,140,0,0.32);
  border-color: #FF8C00;
}
.fm-playhead {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: #FF8C00;
  pointer-events: none;
  z-index: 6;
}
.fm-playhead-cap {
  position: absolute;
  left: -6px;
  top: 0;
  width: 14px;
  height: 10px;
  border-radius: 0 0 7px 7px;
  background: #FF8C00;
}
.fm-tl-zoom {
  position: absolute;
  right: 8px;
  bottom: 8px;
  z-index: 7;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 999px;
  background: var(--fm-bar);
  border: 1px solid var(--fm-bd);
  font-size: 10px;
  color: var(--fm-fg2);
}
.fm-tl-zoom button {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  border: 0;
  background: transparent;
  color: var(--fm-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

/* ── Quick Context Tray & Bottom Tool Dock ── */
.fm-quick-tray {
  height: 50px;
  padding: 0 10px;
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
  flex-shrink: 0;
}
.fm-quick-tray::-webkit-scrollbar { display: none; }
.fm-quick-tray button {
  flex: 0 0 auto;
  height: 36px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: var(--fm-s1);
  color: var(--fm-fg);
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  white-space: nowrap;
  cursor: pointer;
}
.fm-quick-tray button:disabled { opacity: 0.35; cursor: not-allowed; }
.fm-dock {
  height: 76px;
  padding: 0 8px 10px;
  box-sizing: border-box;
  border-top: 1px solid var(--fm-bd);
  background: var(--fm-bar);
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
  flex-shrink: 0;
}
.fm-dock::-webkit-scrollbar { display: none; }
.fm-dock-btn {
  flex: 0 0 64px;
  height: 54px;
  border: 0;
  border-radius: 16px;
  background: transparent;
  color: var(--fm-fg3);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font: 600 10.5px/1 'Outfit', system-ui, sans-serif;
  cursor: pointer;
}
.fm-dock-btn.on {
  background: var(--fm-s2);
  color: var(--fm-fg);
}

/* ── Portrait / Landscape / Foldable Layouts ── */
.fm-portrait {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.fm-port-preview {
  padding: 8px 12px 0;
  flex-shrink: 0;
}
.fm-port-tl {
  flex: 1;
  min-height: 168px;
  display: flex;
}
.fm-landscape {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(250px, 44%) minmax(0, 1fr);
  gap: 8px;
  padding: 6px 8px;
}
.fm-land-left,
.fm-land-right {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.fm-fold-book {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.fm-fold-upper {
  flex: 1 1 56%;
  min-height: 220px;
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(300px, 0.95fr);
  gap: 10px;
  padding: 10px 12px;
}
.fm-fold-left {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.fm-fold-right {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-radius: 20px;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
  overflow: hidden;
}
.fm-fold-tabs {
  display: flex;
  gap: 4px;
  padding: 8px;
  border-bottom: 1px solid var(--fm-bd);
  overflow-x: auto;
  scrollbar-width: none;
  flex-shrink: 0;
}
.fm-fold-tabs::-webkit-scrollbar { display: none; }
.fm-fold-tabs button {
  flex: 0 0 auto;
  height: 34px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: transparent;
  color: var(--fm-fg3);
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  cursor: pointer;
}
.fm-fold-tabs button.on {
  border-color: transparent;
  background: var(--fm-fg);
  color: var(--fm-bg);
}
.fm-fold-pane {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.fm-fold-lower {
  flex: 0 0 42%;
  min-height: 220px;
  display: flex;
  flex-direction: column;
}
.fm-tabletop {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.fm-tabletop-top {
  flex: 1 1 46%;
  min-height: 0;
  padding: 10px 12px 6px;
  display: flex;
}
.fm-tabletop-hinge {
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-top: 1px solid var(--fm-bd);
  border-bottom: 1px solid var(--fm-bd);
  background: var(--fm-bar);
  flex-shrink: 0;
}
.fm-tabletop-bottom {
  flex: 1 1 54%;
  min-height: 0;
  overflow-y: auto;
}

/* ── Bottom Sheets & Tool Panels ── */
.fm-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 600;
  background: rgba(0,0,0,0.58);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}
.fm-sheet {
  width: 100%;
  max-width: 560px;
  max-height: 82vh;
  background: var(--fm-bg);
  border-top-left-radius: 26px;
  border-top-right-radius: 26px;
  border: 1px solid var(--fm-bd);
  border-bottom: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 -16px 48px rgba(0,0,0,0.45);
}
.fm-sheet.tall { height: 86vh; }
.fm-sheet.fm-sheet-compact { max-height: 76vh; }
.fm-sheet-handle {
  width: 40px;
  height: 4px;
  border-radius: 999px;
  background: var(--fm-bd);
  margin: 10px auto 4px;
  flex-shrink: 0;
}
.fm-sheet-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.fm-sheet-hdr {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--fm-bd);
  flex-shrink: 0;
}
.fm-sheet-hdr-copy { flex: 1; min-width: 0; }
.fm-sheet-title {
  font: 600 16px/1.2 'Outfit', system-ui, sans-serif;
  margin-top: 3px;
}
.fm-panel-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.fm-sheet-footer {
  padding: 10px 14px 16px;
  border-top: 1px solid var(--fm-bd);
  background: var(--fm-bar);
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}
.fm-sheet-footer .fm-btn-glass { flex: 1; }

/* ── Captions Sheet (matches Captions.dc.html) ── */
.fm-cap-preview {
  margin: 10px 14px 0;
  height: 126px;
  border-radius: 16px;
  position: relative;
  background: linear-gradient(160deg, #1A0E26, #0A0710);
  overflow: hidden;
  flex-shrink: 0;
}
.fm-cap-safe-grid {
  position: absolute;
  inset: 10%;
  border: 1px solid rgba(255,140,0,0.42);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding-bottom: 4px;
}
.fm-cap-lines {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}
.fm-cap-lines span {
  font-size: 12px;
  line-height: 1.3;
  padding: 1px 7px;
  max-width: 100%;
}
.fm-cap-badge {
  position: absolute;
  left: 10px;
  top: 8px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  background: rgba(0,0,0,0.62);
  color: #FFFFFF;
  display: inline-flex;
  align-items: center;
  font: 700 9.5px/1 'Outfit', system-ui, sans-serif;
  letter-spacing: 0.14em;
}
.fm-qc-row {
  padding: 8px 14px 2px;
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}
.fm-qc-pill {
  flex: 1;
  height: 28px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  font: 600 11px/1 'Inter', system-ui, sans-serif;
  white-space: nowrap;
}
.fm-qc-pill.ok { background: var(--fm-ok-bg); color: var(--fm-ok); }
.fm-qc-pill.warn { background: var(--fm-warn-bg); color: var(--fm-warn); }
.fm-pill-strip {
  display: flex;
  gap: 6px;
  padding: 6px 14px 0;
  flex-shrink: 0;
}
.fm-panel-scroll .fm-pill-strip { padding: 0; }
.fm-seg-pill {
  flex: 1;
  height: 36px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: transparent;
  color: var(--fm-fg2);
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  cursor: pointer;
}
.fm-seg-pill.on {
  border-color: transparent;
  background: var(--fm-fg);
  color: var(--fm-bg);
}
.fm-cue-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fm-cue-row {
  width: 100%;
  text-align: left;
  padding: 10px 12px;
  border-radius: 16px;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
  color: var(--fm-fg);
  display: flex;
  gap: 10px;
  align-items: center;
  cursor: pointer;
}
.fm-cue-tc {
  flex: 0 0 68px;
  font-size: 10.5px;
  line-height: 1.45;
  color: var(--fm-fg3);
}
.fm-cue-text {
  flex: 1;
  font-size: 13.5px;
  line-height: 1.4;
}
.fm-cue-spk {
  color: var(--fm-lil);
  font-weight: 600;
}
.fm-cue-card.active {
  padding: 12px;
  border-radius: 22px;
  background: var(--fm-s1);
  border: 1.5px solid #FF8C00;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.fm-cue-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.fm-cue-range {
  flex: 1;
  font-size: 10.5px;
  color: var(--fm-fg2);
}
.fm-speaker-input {
  width: 96px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  border: 0;
  background: rgba(208,188,255,0.18);
  color: var(--fm-lil);
  font: 600 11px/1 'Inter', system-ui, sans-serif;
  text-align: center;
  outline: none;
}
.fm-cue-label {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.fm-cue-label span {
  font: 600 11px/1 'Inter', system-ui, sans-serif;
  color: var(--fm-fg3);
}
.fm-cue-label textarea {
  resize: none;
  border-radius: 12px;
  border: 1px solid var(--fm-bd);
  background: var(--fm-field);
  color: var(--fm-fg);
  font: 500 14px/1.45 'JetBrains Mono', ui-monospace, monospace;
  padding: 8px 10px;
  outline: none;
}
.fm-cue-label textarea:focus { border-color: #FF8C00; }
.fm-nudge-row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.fm-nudge-btn {
  min-width: 44px;
  height: 40px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: transparent;
  color: var(--fm-fg);
  font: 700 12px/1 'JetBrains Mono', ui-monospace, monospace;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.fm-nudge-wide {
  flex: 1;
  height: 40px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: transparent;
  color: var(--fm-fg);
  font: 600 12px/1 'Outfit', system-ui, sans-serif;
  cursor: pointer;
}

/* ── Forms, Sliders, Deliver & Media ── */
.fm-group { display: flex; flex-direction: column; gap: 7px; }
.fm-group-lbl {
  font: 700 10.5px/1 'Outfit', system-ui, sans-serif;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--fm-fg3);
}
.fm-field { display: flex; flex-direction: column; gap: 6px; }
.fm-field span { font: 600 12px/1 'Outfit', system-ui, sans-serif; color: var(--fm-fg3); }
.fm-field input {
  height: 44px;
  padding: 0 14px;
  border-radius: 12px;
  border: 1px solid var(--fm-bd);
  background: var(--fm-field);
  color: var(--fm-fg);
  font-size: 14px;
  outline: none;
}
.fm-field input:focus { border-color: #FF8C00; }
.fm-pill-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.fm-choice-pill {
  min-height: 44px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--fm-bd);
  background: var(--fm-s1);
  color: var(--fm-fg);
  font: 600 12.5px/1 'Outfit', system-ui, sans-serif;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
}
.fm-choice-pill.on {
  border-color: #FF8C00;
  background: rgba(255,140,0,0.16);
  color: var(--fm-fg);
}
.fm-choice-pill:disabled { opacity: 0.35; cursor: not-allowed; }
.fm-danger-pill {
  border-color: rgba(239,68,68,0.45);
  background: rgba(239,68,68,0.12);
  color: #F87171;
}
.fm-toggle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 16px;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
}
.fm-toggle-title { font: 600 13.5px/1.2 'Outfit', system-ui, sans-serif; }
.fm-toggle-sub { font-size: 11.5px; color: var(--fm-fg3); margin-top: 2px; }
.fm-toggle-row input { width: 20px; height: 20px; accent-color: #FF8C00; }
.fm-plan-box {
  padding: 12px 14px;
  border-radius: 14px;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fm-plan-text { font-size: 12px; color: var(--fm-fg2); }
.fm-queue-list,
.fm-media-list { display: flex; flex-direction: column; gap: 8px; }
.fm-queue-row,
.fm-media-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
}
.fm-queue-info,
.fm-media-info { flex: 1; min-width: 0; }
.fm-queue-name,
.fm-media-name {
  font: 600 13px/1.25 'Outfit', system-ui, sans-serif;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fm-queue-sub,
.fm-media-sub { font-size: 11px; color: var(--fm-fg3); margin-top: 2px; }
.fm-media-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--fm-s2);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--fm-eb);
  flex-shrink: 0;
}
.fm-slider-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--fm-s1);
  border: 1px solid var(--fm-bd);
}
.fm-slider-field > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font: 600 12.5px/1 'Outfit', system-ui, sans-serif;
}
.fm-slider-field input[type="range"] {
  width: 100%;
  accent-color: #FF8C00;
}
.fm-look-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.fm-look-card {
  padding: 10px;
  border-radius: 14px;
  border: 1px solid var(--fm-bd);
  background: var(--fm-s1);
  color: var(--fm-fg);
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
  font: 600 11.5px/1.2 'Outfit', system-ui, sans-serif;
  cursor: pointer;
}
.fm-look-card.on { border-color: #FF8C00; }
.fm-look-swatches { display: flex; gap: 4px; width: 100%; }
.fm-look-swatches span { flex: 1; height: 12px; border-radius: 4px; }
.fm-empty-inline {
  padding: 24px 12px;
  text-align: center;
  font-size: 13px;
  line-height: 1.5;
  color: var(--fm-fg3);
}
`;

export default FabulaMobileShell;
