// AmboProPresenter — a ProPresenter-style presenter for Ambo, in the Plajah design
// language. Additive: a new surface (AppView 'AMBO_PRO') that leaves the existing
// AmboPresenter/AmboStage untouched. Built on the canonical showModel (Show/Slide/
// LiveStack/LayerRenderer) so what the operator takes composites for real.
//
// Layout mirrors ProPresenter so their operators feel at home: Library + Playlists
// (left), a grouped slide grid (centre, the hero), audience output + media bin +
// outputs (right). Output placement is a choice (right column default, or a top bar).
// Scripture is reachable from the Library/toolbar. Palette is Plajah brand
// (purple→magenta gradient primary, orange = live wire, cyan = preview, gold =
// scripture), with per-group colour rails.

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  ChevronLeft, MonitorPlay, Plus, Pencil, BookOpen, Video, Tv, Radio, Circle, Lock,
  RefreshCw, Settings, Check, Wifi, AlertCircle, Sliders, Copy, Trash2,
  Eye, Play, Layers, Ban, Power, VolumeX, EyeOff, Wand2, ChevronDown, Upload,
  Grid, RotateCcw, Repeat, Shuffle, FolderOpen, SkipForward, Film, X,
  Save, FileText, FilePlus, Download, FolderPlus, ExternalLink, Sparkles,
  Zap, Music, Smartphone, Monitor, LayoutTemplate, Info, HardDrive, Palette, Type as TypeIcon
} from 'lucide-react';
import { AmboSlideDetails, SLIDE_COLORS, slideSourceFile, openInPlajahFiles, revealSlideFile } from './AmboSlideDetails';
import {
  applySlide, clearLayer, newId, LAYER_ORDER, LAYER_LABEL, type LiveStack, type Show, type Slide,
  type SlideLayer, type LayerContent, type PlaylistItem,
} from '../../services/ambo/showModel';
import {
  pickWatchFolder,
  rescanDirectoryHandle,
  type WatchFolderMediaItem,
} from '../../services/mediaEngine/watchFolderLoopService';
import {
  createWatchFolderShow,
  mergeWatchFolderShow,
  getNextLoopDeckSlide,
} from '../../services/ambo/amboLoopDeckService';
import { LayerRenderer } from '../../services/ambo/layerRenderer';
import AmboRoutineHost from './AmboRoutineHost';
import { GENERATOR_ITEMS as ROUTINE_GENERATOR_ITEMS, classifyFile } from '../../services/ambo/mediaLibrary';
import { fetchPersonalPlaylists as fetchRoutinePlaylists } from '../../services/backendService';
import { DEMO_LIBRARY, DEMO_PLAYLIST, slideText } from '../../services/ambo/servicePlanDemo';
import {
  publishAmboLiveOutput, detectScreens, autoDetectOutputResolution,
  type DetectedScreenInfo, type AmboOutput, makeOutput, OutputRouter,
  detectSelfDevice, buildOutputsFromDevices, subscribeToDisplayChanges,
  generatePairingInfo, getActivePairing, flashAllDisplayIdentifiers
} from '../../services/ambo/outputRouter';
import {
  listNativeSources, type NativeSourceInfo,
} from '../../services/mediaEngine/bridge';
import { useDiscoveredSources } from '../../services/mediaEngine/useDiscoveredSources';
import { isWindowsApp, openStudioCleanFeed, closeStudioCleanFeed, onNativeMessage, type NativeDroppedFile } from '../../services/windowsBridgeService';
import {
  type AmboProject,
  createDefaultProject,
} from '../../services/ambo/amboProjectModel';
import {
  loadProject,
  saveProject,
  saveProjectAs,
  getActiveProjectId,
  setActiveProjectId,
  listLocalProjects,
} from '../../services/ambo/amboStorageService';
import { whenAuthKnown } from '../../services/userScope';
import { exportProjectJson, exportProjectBundle, downloadFile } from '../../services/ambo/amboBundleService';
import AmboStageDisplay from './AmboStageDisplay';
import AmboSlideEditor from './AmboSlideEditor';
import AmboScriptureDock, { type ScriptureCue } from './AmboScriptureDock';
import AmboInspector from './AmboInspector';
import AmboRouterReceiver from './AmboRouterReceiver';
import AmboNetworkOutputsPanel from './AmboNetworkOutputsPanel';
import AmboMediaBin, { type AmboMediaSourceItem } from './AmboMediaBin';
import AmboHorizontalMultiview from './AmboHorizontalMultiview';
import AmboTabbedLibrary, { type AmboLibraryTab } from './AmboTabbedLibrary';
import { AmboNewShowModal } from './AmboNewShowModal';
import { AmboProjectSwitcherModal } from './AmboProjectSwitcherModal';
import { AmboImportModal } from './AmboImportModal';
import AmboDJTrackPlayer, { type AmboDJTrack } from './AmboDJTrackPlayer';
import AmboAudioBus, { useAudioBus } from './AmboAudioBus';
import AmboLyricsControl from './AmboLyricsControl';
import { setLiveLyricsPrefs, startLiveLyrics } from '../../services/ambo/liveLyrics';
import { setLyricsProgram } from '../../services/ambo/lyricsProgram';
import { setStageOutputting, isStageBackgrounded } from '../../services/ambo/stageSession';
import AmboPresentationTimeline from './AmboPresentationTimeline';
import { layoutTimeline, clipAtTime } from '../../services/ambo/presentationTimeline';
import { sendPresentationToFabula } from '../../services/ambo/sendPresentationToFabula';
import { lyricsFor } from '../../services/ambo/lyricFeed';
import { startTypoTextDriver, publishScriptureToTypo, setTypoTextDemand } from '../../services/ambo/typoTextDriver';
import { getVizParams, getVizApplyTarget, lastChangedVizMode, subscribeVizParams, numericVizParams } from '../../services/ambo/visualizerParams';
import { prerollCue, prerollImages, prewarmStageLooks, TYPO_PREFIX, prewarmStageVisualizers } from '../../services/ambo/layerSources';
import { ASPECT_PRESETS, aspectLabel, busAspect, busRenderSize, monitorSize, normalizeBus, setBusAspect } from '../../services/ambo/busFormat';
import {
  registerProgramBusCanvas, notifyProgramBusFrame, subscribeProgramBusFollower,
  getProgramBusCanvas, getProgramBusStream, installProgramBusRtcHost,
} from '../../services/ambo/programBus';
import AmboAutoScriptureControl from './AmboAutoScriptureControl';
import AmboOutputFitControl from './AmboOutputFitControl';
import type { FitSpec } from '../../services/ambo/outputFit';
import type { TransformSpec } from '../../services/ambo/showModel';
import { setAutoScriptureSink } from '../../services/ambo/autoScripture';
import AmboMixer from './AmboMixer';
import { amboAudio } from '../../services/ambo/amboAudioEngine';
import { stampScripture } from '../../services/ambo/scriptureLook';
import { stageMultiCorder } from '../../services/ambo/stageMultiCorder';
import StageMultiCorderModal from './StageMultiCorderModal';
import { formatTimecode } from '../../services/transcriptGraphics/mediaTranscriber';
import { stageProductionLock } from '../../services/ambo/stageProductionLock';
import { StageProductionLockControl, StageProductionLockBanner } from './StageProductionLockControl';
import { useNetworkOutputs } from '../../services/ambo/networkOutputsRuntime';

import { bus as audioBus, type BusTrack } from '../../services/ambo/audioBus';
import { setProgramVideoAudible } from '../../services/ambo/audioPriority';
import { AmboLedWallCanvas } from './AmboLedWallCanvas';
import { StageCallers, liveInputsOnAir } from '../../services/ambo/callerAudio';
import { AmboVideoTransportBar } from './AmboVideoTransportBar';
import { AmboSlideStill } from './AmboSlideStill';
import AmboPartyEventModal from './AmboPartyEventModal';
import AmboAnnouncementsStrip, { type AnnouncementMedia } from './AmboAnnouncementsStrip';
import {
  type PartyEventSession, type PartyEventDevice, type EventDeviceDutyType,
  listenToPartyEventSession, listenToEventDevices, broadcastMasterSource,
  setMasterSync, assignDeviceDuty, setDeviceSlaved, setDeviceAudioMute,
  pingDevice, applyPlaylistItemDuties, registerEventDevice,
} from '../../services/ambo/amboPartyEventService';
import { useContextMenu, type MenuNode } from '../ui/ContextMenu';
import { setLastFolderId, lastFolder, openSavedHandle } from '../ui/SavedFolders';
import { auth } from '../../services/backendService';
import { templateById, defaultFields } from '../../services/ambo/slideTemplates/registry';
import { pendingCallShows, acknowledgeCallShow } from '../../services/ambo/liveCallShows';
import { themeById } from '../../services/ambo/slideTemplates/themes';
import { SlideTemplateMenu, ScriptureLookMenu, anchorOf, type MenuAnchor } from './AmboTemplateMenus';
import { AmboDropdownPortal } from './AmboDropdownPortal';
import { SlideThumb } from './AmboTemplateThumbs';
import { renderSlideTemplate } from '../../services/ambo/slideTemplates/canvasRender';
import { thumbFromCanvas } from '../../services/ambo/templateLibrary';
import { mapFieldsToTemplate, fieldsFromText, retemplate, rethemed, slideLabelFor, type TemplateContent } from '../../services/ambo/slideTemplates/convert';
import { nextVerseCue } from '../../services/ambo/scriptureNext';
import { getAutoCueNext } from '../../services/ambo/scriptureAutoCue';
import { applySavedLook } from '../../services/ambo/scriptureLook';
import { noteTemplateUse, slideFieldsFor, type SavedTemplate } from '../../services/ambo/templateLibrary';
import { importFilesIntoTarget, filesFromDataTransfer, moveBefore, insertionIndexFor, dirOf, dropRelPath } from '../../services/ambo/mediaFolders';
import type { ProgramTake } from '../../services/ambo/outputRouter';
import { readCgDragData } from '../../services/fabula/cg/cgLibrary';
import { applyMediaToSlide, slideFromMedia, sourceToDropMedia, playlistItemFromMedia, nativeDropDir, type DropMedia } from '../../services/ambo/mediaDrop';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

/** Stamp the operator's scripture look onto the verse as it goes to the outputs (mesh devices have no shared storage). */
const withScriptureLook = (stack: LiveStack): LiveStack =>
  stack.scripture ? { ...stack, scripture: { ...stack.scripture, content: stampScripture(stack.scripture.content) } } : stack;

function renderTemplateThumbSync(templateId: string, themeId: string, fields: Record<string, string>): string | undefined {
  try {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 270;
    const ctx = c.getContext('2d');
    if (ctx) {
      renderSlideTemplate(ctx, templateId, themeId, fields, c.width, c.height, { t: 2.5, enterP: 1, exitP: 0, reducedMotion: true });
      return thumbFromCanvas(c, 320);
    }
  } catch { /* ignore */ }
  return undefined;
}

interface AmboProPresenterProps {
  onBack?: () => void;
}

// ── Plajah design language ──
const GROUND = 'var(--st-ground, #0A0711)';
const HEADER = 'var(--st-header, rgba(10,7,17,0.72))';
const BRAND = 'linear-gradient(135deg,#6B0099,#D40055)';
const ORANGE = '#FF8C00';   // the live wire
const CYAN = '#00DAF3';     // preview / realtime
const GOLD = '#E3C57E';     // scripture
const LILAC = '#D0BCFF';
const glass = 'var(--st-glass, rgba(255,255,255,0.035))';
const line = 'var(--st-line, rgba(255,255,255,0.09))';
const line2 = 'rgba(255,255,255,0.15)';

/** A live canvas driven by the shared renderer — Program monitors mirror the single Master Program Bus. */
const OutputMonitor = React.memo<{ stack: LiveStack; audio?: boolean; isProgram?: boolean; className?: string; fit?: Partial<FitSpec>; transform?: TransformSpec; take?: ProgramTake; aspect?: number }>(({ stack, audio, isProgram, className, fit, transform, take, aspect }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const shownTakeRef = useRef<number | null>(take?.seq ?? null);
  const rendererRef = useRef<LayerRenderer | null>(null);
  const fitRef = useRef(fit); fitRef.current = fit;
  const transformRef = useRef(transform); transformRef.current = transform;
  const followProgramBus = isProgram ?? (audio !== undefined);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const size = monitorSize(aspect ?? 16 / 9);
    if (followProgramBus && getProgramBusCanvas()) {
      c.width = size.w;
      c.height = size.h;
      return subscribeProgramBusFollower(c);
    }
    const r = new LayerRenderer(c, size);
    // Preview monitors are the operator's: their heavy looks run slower so Program keeps the GPU.
    r.setOptions({ audioEnabled: !!audio, fit: fitRef.current, outputTransform: transformRef.current, role: followProgramBus ? 'program' : 'monitor' });
    r.start();
    rendererRef.current = r;
    return () => { r.dispose(); rendererRef.current = null; };
  }, [audio, followProgramBus]);
  useEffect(() => { rendererRef.current?.setOptions({ fit, outputTransform: transform }); }, [fit, transform]);
  // Preview takes the shape of the bus it previews, re-flowing in place.
  useEffect(() => {
    if (!rendererRef.current || !aspect) return;
    const s = monitorSize(aspect);
    rendererRef.current.resize(s.w, s.h);
  }, [aspect]);
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    if (take && shownTakeRef.current !== take.seq) { r.beginTransition(take); shownTakeRef.current = take.seq; }
    r.setStack(stack);
  }, [stack, take]);
  // A tall or narrow bus keeps its shape inside the panel rather than pushing the panel over.
  return <canvas ref={ref} className={`w-full max-h-[46vh] object-contain block bg-black ${className ?? ''}`} />;
});

/** Full-size look at a deck slide, floating beside the mouse while a card is hovered. It renders the
 *  slide through the real layer renderer (what Program would show), and follows the pointer by moving
 *  its own element, so the presenter never re-renders on mouse move. */
const SlideHoverPeek = React.memo<{ slide: Slide; index: number; aspect: number; at: { x: number; y: number } }>(({ slide, index, aspect, at }) => {
  const ref = useRef<HTMLDivElement>(null);
  const stack = useMemo(() => applySlide({}, slide, Date.now()), [slide]);
  const width = Math.min(460, Math.round(window.innerWidth * 0.4));
  const height = Math.round(width / (aspect || 16 / 9)) + 26;
  const place = useCallback((x: number, y: number) => {
    const el = ref.current;
    if (!el) return;
    const gap = 20;
    let left = x + gap;
    let top = y + gap;
    if (left + width > window.innerWidth - 8) left = x - gap - width;
    if (top + height > window.innerHeight - 8) top = y - gap - height;
    el.style.transform = `translate3d(${Math.max(8, left)}px, ${Math.max(8, top)}px, 0)`;
  }, [width, height]);
  useEffect(() => {
    place(at.x, at.y);
    const mv = (e: MouseEvent) => place(e.clientX, e.clientY);
    window.addEventListener('mousemove', mv);
    return () => window.removeEventListener('mousemove', mv);
  }, [at.x, at.y, place]);
  return (
    <div ref={ref} className="fixed left-0 top-0 z-[9980] pointer-events-none rounded-xl overflow-hidden border border-white/20 bg-black shadow-[0_18px_50px_rgba(0,0,0,0.7)]" style={{ width, willChange: 'transform' }}>
      <OutputMonitor stack={stack} aspect={aspect} />
      <div className="flex items-center gap-1.5 px-2 h-[26px] text-[10.5px] text-white/80 bg-black/85 border-t border-white/10">
        {slide.color && <span className="w-2 h-2 rounded-full flex-none" style={{ background: slide.color }} />}
        <span className="font-mono text-white/45">{index + 1}</span>
        <span className="truncate font-semibold">{slide.label || `Slide ${index + 1}`}</span>
      </div>
    </div>
  );
});

/** The clip a stack plays, as VIDEO content: a VIDEO layer in any slot, or a video slide template's clip. */
function videoOfStack(stack: LiveStack): Extract<LayerContent, { kind: 'VIDEO' }> | null {
  for (const slot of Object.keys(stack) as Array<keyof LiveStack>) {
    const c: any = stack[slot]?.content;
    if (c?.kind === 'VIDEO' && c.src) return c;
    if (c?.kind === 'TELA_TEMPLATE' && templateById(c.templateId)?.media === 'video') {
      const f = c.fields || {};
      const src = String(f.videoUrl || '').trim();
      if (src) return { kind: 'VIDEO', src, loop: false, muted: f.muted === 'true', volume: f.volume ? Number(f.volume) : 1 };
    }
  }
  return null;
}

/** Keep a dropped folder's slides together: by folder, then by name (numbers in natural order). Loose files keep drop order. */
function sortByFolder(media: DropMedia[]): DropMedia[] {
  if (!media.some(m => m.dir)) return media;
  const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  return media.map((m, i) => ({ m, i })).sort((a, b) => {
    if (!a.m.dir || !b.m.dir) return a.i - b.i;
    return cmp(a.m.dir, b.m.dir) || cmp(a.m.name, b.m.name);
  }).map(x => x.m);
}

/** The Media tab's folder drag payload (`ambo-folder`) as DropMedia, subfolders kept. */
function folderPayloadMedia(p: { items: Array<{ name: string; kind: string; src?: string; dir?: string }> }): DropMedia[] {
  return sortByFolder(p.items.flatMap(it => {
    const m = sourceToDropMedia(it);
    return m ? [{ ...m, dir: it.dir || undefined }] : [];
  }));
}

const fmt = (s: number) => {
  const m = Math.floor(s / 60), ss = s % 60;
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
};

function formatElapsedClock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Self-contained 1s toolbar clock so ticking time never re-renders the 5k-line presenter. */
const ToolbarElapsedClock = React.memo<{ getElapsedSec: () => number }>(({ getElapsedSec }) => {
  const [sec, setSec] = useState(() => getElapsedSec());
  useEffect(() => {
    const id = window.setInterval(() => setSec(getElapsedSec()), 1000);
    return () => window.clearInterval(id);
  }, [getElapsedSec]);
  return <span className="font-mono text-[19px] font-semibold tabular-nums">{formatElapsedClock(sec)}</span>;
});

/** Self-contained stage display wrapper so elapsed ticks only re-render while stage display is open. */
const StageDisplayWithClock = React.memo<{
  currentSlide: Slide | null;
  nextSlide: Slide | undefined;
  getElapsedSec: () => number;
  live: boolean;
  onClose: () => void;
}>(({ currentSlide, nextSlide, getElapsedSec, live, onClose }) => {
  const [sec, setSec] = useState(() => getElapsedSec());
  useEffect(() => {
    const id = window.setInterval(() => setSec(getElapsedSec()), 1000);
    return () => window.clearInterval(id);
  }, [getElapsedSec]);
  return (
    <AmboStageDisplay
      currentSlide={currentSlide}
      nextSlide={nextSlide}
      elapsedSec={sec}
      live={live}
      onClose={onClose}
    />
  );
});

type DeckTypeFilter = 'all' | 'lyrics' | 'scripture' | 'media' | 'audio';

function slideMatchesDeckFilter(s: Slide, tf: DeckTypeFilter): boolean {
  if (tf === 'all') return true;
  if (tf === 'lyrics') {
    return s.layers.some(l => l.content.kind === 'LYRICS' || (l.content.kind === 'TELA_TEMPLATE' && (templateById((l.content as TemplateContent).templateId)?.category === 'Worship' || templateById((l.content as TemplateContent).templateId)?.category === 'Lyrics' || (l.content as TemplateContent).templateId.startsWith('audio-')))) || s.group === 'Worship' || s.group === 'Verse 1' || s.group === 'Chorus';
  }
  if (tf === 'scripture') {
    return s.layers.some(l => l.content.kind === 'SCRIPTURE') || s.group === 'Scripture';
  }
  if (tf === 'media') {
    return s.layers.some(l => l.content.kind === 'VIDEO' || l.content.kind === 'IMAGE' || l.content.kind === 'SHADER' || l.content.kind === 'LIVE');
  }
  if (tf === 'audio') {
    return s.layers.some(l => l.content.kind === 'AUDIO') || s.group === 'Audio Assets' || s.group === 'Audio' || Boolean(s.onEnter?.some(a => a.kind === 'AUDIO_PLAY'));
  }
  return true;
}

interface DeckSlideActions {
  suppressCardClickRef: React.MutableRefObject<boolean>;
  draggingSlideRef: React.MutableRefObject<number | null>;
  openEditor: (i: number) => void;
  selectSlide: (i: number) => void;
  beginSlideDrag: (e: React.MouseEvent, from: number, threshold?: number) => void;
  startGripDrag: (e: React.MouseEvent, from: number) => void;
  nudgeSlide: (i: number, delta: -1 | 1) => void;
  hideSlidePeek: () => void;
  peekEnter: (i: number, e: React.MouseEvent) => void;
  peekMove: (e: React.MouseEvent) => void;
  setInsertAt: React.Dispatch<React.SetStateAction<number | null>>;
  setDragOverIndex: React.Dispatch<React.SetStateAction<number | null>>;
  handleDropOnSlide: (e: React.DragEvent, i: number) => void;
  cueSlideToPreview: (s: Slide, idx?: number) => void;
  setSelected: React.Dispatch<React.SetStateAction<number>>;
  take: (s: Slide) => void;
  openTplMenu: (i: number, anchor: MenuAnchor | null) => void;
  renameSlide: (i: number, label: string) => void;
  setRenamingIdx: React.Dispatch<React.SetStateAction<number | null>>;
}

interface DeckSlideCardProps {
  slide: Slide;
  index: number;
  isLive: boolean;
  isSel: boolean;
  isDragOver: boolean;
  isDragging: boolean;
  insertEdge: 'left' | 'right' | null;
  isRenaming: boolean;
  showHeader: boolean;
  showSlideNames: boolean;
  deckGroupingMode: 'sequential' | 'grouped';
  loopBadge: string | null;
  slideMenuBind: (idx: number) => {
    onContextMenu: (e: React.MouseEvent) => void;
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerUp: () => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerCancel: () => void;
  };
  actionsRef: React.MutableRefObject<DeckSlideActions>;
}

/** Memoized slide card: only cards whose own live/selection/drag/content state changes re-render. */
const DeckSlideCard = React.memo<DeckSlideCardProps>(({
  slide: s,
  index: i,
  isLive,
  isSel,
  isDragOver,
  isDragging,
  insertEdge,
  isRenaming,
  showHeader,
  showSlideNames,
  deckGroupingMode,
  loopBadge,
  slideMenuBind,
  actionsRef,
}) => {
  const menuBind = useMemo(() => slideMenuBind(i), [slideMenuBind, i]);
  const meta = useMemo(() => {
    let hasAudio = s.group === 'Audio Assets' || Boolean(s.onEnter?.some(a => a.kind === 'AUDIO_PLAY'));
    let templateName: string | undefined;
    let isScripture = false;
    let hasVisual = false;
    for (const l of s.layers) {
      const k = l.content.kind;
      if (k === 'AUDIO') { hasAudio = true; hasVisual = true; }
      else if (k === 'TELA_TEMPLATE') {
        hasVisual = true;
        if (!templateName) templateName = templateById((l.content as TemplateContent).templateId)?.name;
      } else if (k === 'SCRIPTURE') {
        isScripture = true;
        hasVisual = true;
      } else if (k === 'VIDEO' || k === 'IMAGE') {
        hasVisual = true;
      }
    }
    const sourceFile = slideSourceFile(s);
    const fallbackText = s.layers.length > 0 && !s.thumb && !hasVisual ? slideText(s) : null;
    return { hasAudio, templateName, isScripture, sourceFileName: sourceFile.fileName, fallbackText };
  }, [s]);

  return (
    <>
      {showHeader && (
        <div className="flex items-center gap-2 mt-1.5" style={{ gridColumn: '1 / -1' }}>
          <span className="inline-block w-4 h-[3px] rounded" style={{ background: s.groupColor ?? '#888' }} />
          <span className="text-[10px] font-extrabold uppercase tracking-[0.12em]" style={{ color: s.groupColor ?? '#aaa' }}>{s.group}</span>
        </div>
      )}
      <button
        onClick={(e) => {
          const a = actionsRef.current;
          if (a.suppressCardClickRef.current) return;
          if (e.altKey) {
            e.preventDefault();
            a.openEditor(i);
          } else {
            a.selectSlide(i);
          }
        }}
        onDoubleClick={() => actionsRef.current.openEditor(i)}
        data-ambo-slide={i}
        {...menuBind}
        onMouseDown={e => actionsRef.current.beginSlideDrag(e, i, 6)}
        onContextMenuCapture={() => actionsRef.current.hideSlidePeek()}
        onMouseEnter={e => actionsRef.current.peekEnter(i, e)}
        onMouseMove={e => actionsRef.current.peekMove(e)}
        onMouseLeave={() => actionsRef.current.hideSlidePeek()}
        onDragOver={e => {
          e.preventDefault();
          e.stopPropagation();
          const a = actionsRef.current;
          if (a.draggingSlideRef.current !== null) {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            e.dataTransfer.dropEffect = 'move';
            const nextAt = insertionIndexFor(i, e.clientX - r.left, r.width);
            a.setInsertAt(prev => (prev === nextAt ? prev : nextAt));
          } else {
            a.setDragOverIndex(prev => (prev === i ? prev : i));
          }
        }}
        onDragLeave={() => {
          if (isDragOver) actionsRef.current.setDragOverIndex(null);
        }}
        onDrop={e => {
          e.preventDefault();
          const a = actionsRef.current;
          a.setDragOverIndex(null);
          a.handleDropOnSlide(e, i);
        }}
        className="relative rounded-[10px] overflow-hidden border-2 text-left transition-[transform,border-color,box-shadow,opacity] duration-100 hover:-translate-y-0.5 group cursor-grab active:cursor-grabbing select-none"
        style={{
          contain: 'layout style paint',
          opacity: isDragging ? 0.38 : 1,
          borderColor: isDragOver ? CYAN : isLive ? ORANGE : isSel ? CYAN : line,
          borderStyle: isDragOver ? 'dashed' : 'solid',
          boxShadow: isDragOver
            ? '0 0 24px rgba(0,218,243,0.5)'
            : isLive
            ? '0 0 18px rgba(255,140,0,0.3)'
            : isSel
            ? '0 0 16px rgba(0,218,243,0.25)'
            : 'none',
        }}
      >
        {/* Sequential Order Number Badge (solid translucent fill — avoids per-card backdrop-filter GPU cost) */}
        <span className="absolute top-1.5 left-1.5 z-[4] px-1.5 py-0.5 rounded text-[9px] font-mono font-black text-white/90 bg-black/75 border border-white/20 shadow-md">
          {i + 1}
        </span>
        <span
          className="inline-flex items-center rounded bg-black/75 border border-white/25 text-white/85 text-[11px] leading-none select-none absolute bottom-1.5 left-1.5 z-[6]"
          onClick={e => e.stopPropagation()}
          onDoubleClick={e => e.stopPropagation()}
        >
          <span role="button" title="Move earlier" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); actionsRef.current.nudgeSlide(i, -1); }} className="px-1.5 py-0.5 hover:bg-white/20 cursor-pointer">‹</span>
          <span role="button" title="Drag to move this slide" onMouseDown={e => actionsRef.current.startGripDrag(e, i)} className="px-1.5 py-0.5 border-x border-white/20 hover:bg-white/20 cursor-grab">⠿</span>
          <span role="button" title="Move later" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); actionsRef.current.nudgeSlide(i, 1); }} className="px-1.5 py-0.5 hover:bg-white/20 cursor-pointer">›</span>
        </span>
        {insertEdge === 'left' && <span className="absolute top-0 bottom-0 left-0 w-[4px] z-[8] pointer-events-none" style={{ background: CYAN, boxShadow: '0 0 10px rgba(0,218,243,0.9)' }} />}
        {insertEdge === 'right' && <span className="absolute top-0 bottom-0 right-0 w-[4px] z-[8] pointer-events-none" style={{ background: CYAN, boxShadow: '0 0 10px rgba(0,218,243,0.9)' }} />}
        {!isLive && !isSel && s.groupColor && deckGroupingMode === 'grouped' && <span className="absolute top-0 left-0 right-0 h-[3px] z-[3]" style={{ background: s.groupColor }} />}
        {s.color && <span className="absolute top-0 bottom-0 left-0 w-[5px] z-[3] pointer-events-none" style={{ background: s.color }} title="Colour label" />}
        {isLive && (
          <span className="absolute top-1 right-1.5 z-[3] text-[8px] font-extrabold px-1.5 rounded flex items-center gap-1" style={{ background: ORANGE, color: '#2a1400' }}>
            LIVE {loopBadge && <span className="font-mono">{loopBadge}</span>}
          </span>
        )}
        {!isLive && isSel && <span className="absolute top-1 right-1.5 z-[3] text-[8px] font-extrabold px-1.5 rounded" style={{ background: CYAN, color: '#04222a' }}>PREVIEW</span>}
        {meta.hasAudio && (
          <span className="absolute bottom-1 right-1.5 z-[3] p-1 rounded bg-[#D0BCFF]/20 text-[#D0BCFF]" title="Audio Asset Slide">
            <Music size={11} />
          </span>
        )}
        <div className="aspect-square grid place-items-center px-2 text-center relative overflow-hidden" style={{ background: 'linear-gradient(135deg,#1a0b2e,#06121f)' }}>
          <AmboSlideStill slide={s} className="absolute inset-0 w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20 pointer-events-none" />
          {meta.templateName && (
            <span className="absolute bottom-1 left-1.5 z-[3] max-w-[70%] truncate text-[8px] font-bold px-1.5 py-0.5 rounded shadow-sm" style={{ background: 'rgba(16,12,28,0.85)', border: '1px solid rgba(208,188,255,0.3)', color: LILAC }} title={`Template: ${meta.templateName}`}>
              {meta.templateName}
            </span>
          )}
          <span className="text-[12px] font-semibold text-white leading-tight line-clamp-3 relative z-[2] px-1" style={{ fontFamily: 'Palatino Linotype, Palatino, Georgia, serif', textShadow: '0 1px 8px rgba(0,0,0,0.85), 0 2px 14px rgba(0,0,0,0.95)' }}>
            {s.layers.length === 0
              ? <span className="flex flex-col items-center gap-1 text-white/35 font-sans" data-empty-slide><span className="w-8 h-5 rounded-[3px] border border-dashed border-white/30" /><span className="text-[9.5px] font-bold uppercase tracking-wider">Empty slide</span><span className="text-[9px] font-normal normal-case tracking-normal">Double-click to design</span></span>
              : meta.fallbackText}
          </span>
          {/* Hover Quick Action Buttons */}
          <div className="absolute inset-0 bg-black/65 opacity-0 group-hover:opacity-100 transition-opacity duration-100 flex items-center justify-center gap-1.5 z-[5] p-1 pointer-events-none group-hover:pointer-events-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                actionsRef.current.cueSlideToPreview(s, i);
                actionsRef.current.setSelected(i);
              }}
              className="px-2 py-1 rounded bg-[#00DAF3] text-black font-extrabold text-[10px] shadow hover:brightness-110 active:scale-95 transition-transform"
              title="Cue slide to Preview"
            >
              CUE
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                actionsRef.current.take(s);
              }}
              className="px-2 py-1 rounded bg-[#FF8C00] text-black font-extrabold text-[10px] shadow hover:brightness-110 active:scale-95 transition-transform"
              title="Take slide live to Program"
            >
              TAKE
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                actionsRef.current.openTplMenu(i, anchorOf(e.currentTarget));
              }}
              className="w-6 h-6 grid place-items-center rounded bg-[#D0BCFF]/90 text-[#1a1030] shadow hover:brightness-110 active:scale-95 transition-transform"
              title={meta.isScripture ? "Change this scripture slide's look" : "Change this slide's template"}
              aria-label="Change template"
            >
              <LayoutTemplate size={12} />
            </button>
          </div>
        </div>
        {isRenaming ? (
          <div className="px-1 py-0.5 bg-black/70 border-t border-white/10" data-no-card-drag onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
            <input
              autoFocus
              defaultValue={s.label || ''}
              placeholder={meta.sourceFileName?.replace(/\.[^/.]+$/, '') || `Slide ${i + 1}`}
              onFocus={e => e.currentTarget.select()}
              onKeyDown={e => {
                e.stopPropagation();
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') { e.currentTarget.value = s.label || ''; e.currentTarget.blur(); }
              }}
              onBlur={e => { actionsRef.current.renameSlide(i, e.currentTarget.value); actionsRef.current.setRenamingIdx(null); }}
              className="w-full h-5 px-1 rounded bg-white/10 border border-[#7CC8FF]/60 text-[10px] font-semibold text-white outline-none"
            />
          </div>
        ) : showSlideNames && (
          <div className="px-2 py-1 text-[10px] font-semibold text-white/75 truncate bg-black/55 border-t border-white/10 flex items-center gap-1.5"
            title={`${s.label || `Slide ${i + 1}`}${meta.sourceFileName ? ` · ${meta.sourceFileName}` : ''} (F2 or right-click to rename)`}>
            {s.color && <span className="w-2 h-2 rounded-full flex-none" style={{ background: s.color }} />}
            <span className="truncate">{s.label || `Slide ${i + 1}`}</span>
          </div>
        )}
      </button>
    </>
  );
});

// Simple QR code-like pairing display (uses a text-based code + link)
const PairingPanel = React.memo(({ info, onRefresh }: { info: any; onRefresh: () => void }) => {
  if (!info) return null;
  const [copied, setCopied] = useState(false);
  
  const copyLink = () => {
    navigator.clipboard?.writeText(info.pairingUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  
  return (
    <div className="p-3 bg-black/60 rounded-xl border border-white/10 space-y-2 max-w-xs">
      <div className="text-[10px] font-extrabold uppercase tracking-wider text-white/50">Pair a Device</div>
      
      {/* Big pairing code */}
      <div className="flex items-center justify-center gap-1 py-2">
        {info.pairingCode.split('').map((ch: string, i: number) => (
          <span key={i} className="w-8 h-10 flex items-center justify-center bg-white/10 rounded-lg text-lg font-mono font-bold text-[#00DAF3] border border-[#00DAF3]/30">
            {ch}
          </span>
        ))}
      </div>
      
      {/* Instructions */}
      <p className="text-[10px] text-white/50 text-center">
        Open Plajah on any device and enter this code, or scan the QR code / use the link below
      </p>
      
      {/* Link */}
      <div className="flex items-center gap-1">
        <input
          readOnly
          value={info.pairingUrl}
          className="flex-1 px-2 py-1 rounded bg-white/5 border border-white/10 text-[9px] text-white/60 font-mono truncate"
          onClick={e => (e.target as HTMLInputElement).select()}
        />
        <button
          onClick={copyLink}
          className="px-2 py-1 rounded bg-[#00DAF3]/15 text-[#00DAF3] text-[9px] font-bold hover:bg-[#00DAF3]/25 transition-all"
        >
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      
      {/* Refresh */}
      <button
        onClick={onRefresh}
        className="w-full py-1 rounded bg-white/5 hover:bg-white/10 text-[9px] text-white/40 transition-all"
      >
        Generate New Code
      </button>
      
      {/* Expiry */}
      <div className="text-[8px] text-white/30 text-center">
        Expires in {Math.max(0, Math.round((info.expiresAt - Date.now()) / 60000))} min
      </div>
    </div>
  );
});

const AmboProPresenter: React.FC<AmboProPresenterProps> = ({ onBack }) => {
  const [currentProject, setCurrentProject] = useState<AmboProject>(() => {
    return createDefaultProject('Sunday Gathering', 'USER', 'local-user');
  });
  const [library, setLibrary] = useState<Show[]>(DEMO_LIBRARY);
  const [playlist, setPlaylist] = useState<PlaylistItem[]>(DEMO_PLAYLIST);
  const [autoSaveStatus, setAutoSaveStatus] = useState<'saved' | 'saving' | 'offline' | 'error'>('saved');
  const [isProjectSwitcherOpen, setIsProjectSwitcherOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // File menu & Output settings dropdown state
  const [isFileMenuOpen, setIsFileMenuOpen] = useState(false);
  const [isOutputMenuOpen, setIsOutputMenuOpen] = useState(false);
  const fileMenuBtnRef = useRef<HTMLButtonElement>(null);
  const outputMenuBtnRef = useRef<HTMLButtonElement>(null);
  const pairBtnRef = useRef<HTMLButtonElement>(null);
  const displayPickerBtnRef = useRef<HTMLButtonElement>(null);
  const [isSaveAsModalOpen, setIsSaveAsModalOpen] = useState(false);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [saveAsName, setSaveAsName] = useState('');
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectIsBlank, setNewProjectIsBlank] = useState(false);

  // Open on the live item (the sermon) so the presenter reads as mid-service.
  const initial = playlist.find(p => p.live) ?? playlist[playlist.length - 1] ?? { id: 'pi_fallback', title: 'Default', show: DEMO_LIBRARY[0], plannedSec: 300 };
  const [activeShowId, setActiveShowId] = useState<string>(initial.show.id);
  const activeShow: Show = useMemo(
    () => library.find(s => s.id === activeShowId) ?? initial.show,
    [library, activeShowId, initial.show],
  );
  const slides = activeShow.slides;

  const [live, setLive] = useState<LiveStack>({});
  // Callers (Live Inputs): heard only while a live layer shows them.
  const stageCallers = useRef<StageCallers | null>(null);
  const callersOnAir = liveInputsOnAir(live).join('\n');
  useEffect(() => { const c = stageCallers.current = new StageCallers(); return () => { c.dispose(); stageCallers.current = null; }; }, []);
  useEffect(() => { stageCallers.current?.program(callersOnAir ? callersOnAir.split('\n') : []); }, [callersOnAir]);
  const [liveSlideId, setLiveSlideId] = useState<string | null>(null);
  const [liveSlideObj, setLiveSlideObj] = useState<Slide | null>(null);
  /** The last TAKE to program and its transition — every program renderer dissolves once per take. */
  const [programTake, setProgramTake] = useState<ProgramTake | undefined>(undefined);
  const [selected, setSelected] = useState(2); // preview cursor
  const [placement, setPlacement] = useState<'right' | 'top'>('right');
  const [stageOpen, setStageOpen] = useState(false);
  const [scriptureOpen, setScriptureOpen] = useState(false);
  const [editorIdx, setEditorIdx] = useState<number | null>(null);
  const elapsedRef = useRef(1 * 3600 + 12 * 44);
  const getElapsedSec = useCallback(() => elapsedRef.current, []);
  const [cleanFeedOpen, setCleanFeedOpen] = useState(false);
  const [deckGroupingMode, setDeckGroupingMode] = useState<'sequential' | 'grouped'>('sequential');
  const [deckTypeFilter, setDeckTypeFilter] = useState<'all' | 'lyrics' | 'scripture' | 'media' | 'audio'>('all');
  // Slide name / file name caption under every card, and the slideshow timeline strip (both remembered).
  const [showSlideNames, setShowSlideNames] = useState<boolean>(() => { try { return localStorage.getItem('ambo.deck.names') !== '0'; } catch { return true; } });
  const [showTimeline, setShowTimeline] = useState<boolean>(() => { try { return localStorage.getItem('ambo.deck.timeline') !== '0'; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem('ambo.deck.names', showSlideNames ? '1' : '0'); } catch { /* */ } }, [showSlideNames]);
  useEffect(() => { try { localStorage.setItem('ambo.deck.timeline', showTimeline ? '1' : '0'); } catch { /* */ } }, [showTimeline]);

  // Physical Display & Resolution Auto-Detection
  const [screens, setScreens] = useState<DetectedScreenInfo[]>([]);
  const [targetDisplayIndex, setTargetDisplayIndex] = useState<number>(1);
  const [outputs, setOutputs] = useState<AmboOutput[]>([]);
  // The monitors mirror the Program output's placement, so what the operator sees is what the screen shows.
  const programFit = useMemo(() => outputs.find(o => o.kind === 'PROGRAM')?.fit, [outputs]);
  const programTransform = useMemo(() => outputs.find(o => o.kind === 'PROGRAM')?.transform, [outputs]);

// ── Auto-detect devices & build outputs ──
const [pairingInfo, setPairingInfo] = useState<any>(null);
const [selfDevice, setSelfDevice] = useState<any>(null);

useEffect(() => {
  let cleanup: (() => void)[] = [];
  let mounted = true;
  
  const init = async () => {
    // 1. Detect this device
    const self = await detectSelfDevice();
    if (!mounted) return;
    setSelfDevice(self);
    
    const uid = auth.currentUser?.uid;
    
    if (uid) {
      // 2. Register this device in Firestore (heartbeat)
      const unregister = registerEventDevice();
      cleanup.push(unregister);
      
      // 3. Listen for all devices signed in under this account
      const unsubDevices = listenToEventDevices(uid, (devices) => {
        if (!mounted) return;
        const built = buildOutputsFromDevices(self, devices);
        // Merge with any hardcoded defaults that aren't device-based
        setOutputs(prev => {
          // Keep the built device-based outputs + any manually added outputs
          const manualOutputs = prev.filter(o => !o.deviceTag && !o.id.startsWith('self_') && !o.id.startsWith('mesh_'));
          // Ensure we always have Program, Stage, Stream if not already present
          const hasProgram = built.some(o => o.kind === 'PROGRAM') || manualOutputs.some(o => o.kind === 'PROGRAM');
          const hasStage = built.some(o => o.kind === 'STAGE') || manualOutputs.some(o => o.kind === 'STAGE');
          const hasStream = built.some(o => o.kind === 'STREAM') || manualOutputs.some(o => o.kind === 'STREAM');
          
          const defaults: AmboOutput[] = [];
          if (!hasProgram) defaults.push(makeOutput('PROGRAM', 'Program Out'));
          if (!hasStage) defaults.push(makeOutput('STAGE', 'Stage Display'));
          if (!hasStream) defaults.push(makeOutput('STREAM', 'Stream Bus'));
          
          // Every device heartbeat lands here: what the operator set and what the output windows
          // reported must survive it. Rebuilding from scratch snapped Program back to 1920×1080.
          const merged = [...defaults, ...built].map(o => {
            const was = prev.find(p => p.id === o.id);
            if (!was) return o;
            const size = o.deviceTag === 'MESH_DEVICE' && was.autoDetectDisplay !== false ? { width: o.width, height: o.height, aspectRatio: o.aspectRatio } : {};
            return { ...o, ...was, name: o.name, isOnline: o.isOnline, ...size };
          });
          return [...merged, ...manualOutputs];
        });
      });
      cleanup.push(unsubDevices);
      
      // 4. Generate pairing info for QR code
      const pairing = generatePairingInfo(uid);
      setPairingInfo(pairing);
    } else {
      // Not signed in — use hardcoded defaults
      setOutputs([
        makeOutput('PROGRAM', 'Program Out'),
        makeOutput('KEY', 'Broadcast Key', { alpha: true }),
        makeOutput('STAGE', 'Stage Display'),
        makeOutput('AUX', 'Aux / Overflow'),
        makeOutput('STREAM', 'Stream Bus'),
      ]);
    }
    
    // 5. Subscribe to physical display changes
    const unsubDisplays = subscribeToDisplayChanges(async (screens) => {
      if (!mounted) return;
      // Re-detect and rebuild
      const updatedSelf = await detectSelfDevice();
      setSelfDevice(updatedSelf);
    });
    cleanup.push(unsubDisplays);
  };
  
  init();
  
  return () => {
    mounted = false;
    cleanup.forEach(fn => fn());
  };
}, []);

  // ── Master Controls: Blackout, Program Enable & Modals ──
  const [isBlackout, setIsBlackout] = useState<boolean>(false);
  const [isMasterProgramOn, setIsMasterProgramOn] = useState<boolean>(true);
  const [isNewShowModalOpen, setIsNewShowModalOpen] = useState<boolean>(false);
  const [isLedWallModalOpen, setIsLedWallModalOpen] = useState<boolean>(false);
  const [isMultiCorderOpen, setIsMultiCorderOpen] = useState<boolean>(false);
  const mcSnap = useSyncExternalStore(stageMultiCorder.subscribe, stageMultiCorder.getSnapshot);
  const lockSnap = useSyncExternalStore(stageProductionLock.subscribe, stageProductionLock.getSnapshot);
  const netOutputsMgr = useNetworkOutputs();
  const [showPairing, setShowPairing] = useState(false);

  // Reusable custom media assets in this project
  const handleAddCustomAsset = (asset: AmboMediaSourceItem) => {
    setCurrentProject(prev => {
      const existing = prev.savedAssets || [];
      const updated = [asset, ...existing.filter(a => a.id !== asset.id)];
      return { ...prev, savedAssets: updated };
    });
  };

  const handleRemoveCustomAsset = (assetId: string) => {
    setCurrentProject(prev => {
      const existing = prev.savedAssets || [];
      const updated = existing.filter(a => a.id !== assetId);
      return { ...prev, savedAssets: updated };
    });
  };

  /** 'auto' = match the display. Anything else fixes the Program buses to that ratio. */
  const handleSetAspectRatio = (ratio: string) => {
    const patch = ratio === 'auto' ? { autoDetectDisplay: true } : setBusAspect(ratio);
    if (!patch) return;

    setCurrentProject(prev => ({
      ...prev,
      settings: {
        ...prev.settings,
        aspectRatio: ratio,
      },
    }));

    setOutputs(prev => prev.map(o => {
      if (o.kind === 'PROGRAM') {
        return { ...o, ...patch };
      }
      return o;
    }));
  };

  // Restore and select project
  const handleSelectProject = (prj: AmboProject) => {
    setCurrentProject(prj);
    if (prj.shows && prj.shows.length > 0) setLibrary(prj.shows);
    if (prj.playlist && prj.playlist.length > 0) setPlaylist(prj.playlist);
    if (prj.activeShowId) {
      setActiveShowId(prj.activeShowId);
    } else if (prj.shows && prj.shows[0]) {
      setActiveShowId(prj.shows[0].id);
    }
    if (prj.outputs && prj.outputs.length > 0) {
      setOutputs(prj.outputs.map(normalizeBus));
    } else if (prj.settings?.outputs && prj.settings.outputs.length > 0) {
      setOutputs(prj.settings.outputs.map(normalizeBus));
    }
    if (typeof prj.targetDisplayIndex === 'number') {
      setTargetDisplayIndex(prj.targetDisplayIndex);
    } else if (typeof prj.settings?.targetDisplayIndex === 'number') {
      setTargetDisplayIndex(prj.settings.targetDisplayIndex);
    }
    if (prj.settings?.outputPlacement) {
      setPlacement(prj.settings.outputPlacement);
    }
    if (typeof prj.settings?.isBlackout === 'boolean') {
      setIsBlackout(prj.settings.isBlackout);
    }
    if (typeof prj.settings?.isMasterProgramOn === 'boolean') {
      setIsMasterProgramOn(prj.settings.isMasterProgramOn);
    }
    setActiveProjectId(prj.id);
  };

  // Load active project on mount
  // Presentations must survive app updates and reloads. Wait for the signed-in account to be known first
  // (the saved project is stored under that account's key), fall back to the most recently saved project when
  // the "active" pointer is missing, and don't let auto-save run until the restore attempt is over (it would
  // overwrite the saved shows with the demo ones).
  const restoredRef = useRef(false);
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        await whenAuthKnown();
        let id = getActiveProjectId();
        if (!id) id = (await listLocalProjects())[0]?.id ?? null;
        if (!id) return;
        const prj = await loadProject(id);
        if (prj && !dead) handleSelectProject(prj);
      } catch { /* keep the starter project */ }
      finally { restoredRef.current = true; }
    })();
    return () => { dead = true; };
  }, []);

  // Debounced auto-save hook
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isInitialMount = useRef(true);

  // Latest project snapshot, so a page close / update restart can write the last edits before the debounce fires.
  const snapshotRef = useRef<() => AmboProject>(() => currentProject);
  const dirtyRef = useRef(false);
  useEffect(() => {
    const flush = () => {
      if (!dirtyRef.current || !restoredRef.current) return;
      dirtyRef.current = false;
      void saveProject(snapshotRef.current());
    };
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      flush();
      window.removeEventListener('pagehide', flush);
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (!restoredRef.current) return;   // restore still running: its own state change re-triggers this effect
    dirtyRef.current = true;
    snapshotRef.current = () => ({
      ...currentProject,
      shows: library,
      playlist,
      activeShowId,
      outputs,
      targetDisplayIndex,
      savedAssets: currentProject.savedAssets,
      settings: { ...currentProject.settings, outputs, targetDisplayIndex, outputPlacement: placement, isBlackout, isMasterProgramOn },
      updatedAt: Date.now(),
    });

    setAutoSaveStatus('saving');
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = setTimeout(async () => {
      const updatedProject: AmboProject = {
        ...currentProject,
        shows: library,
        playlist,
        activeShowId,
        outputs,
        targetDisplayIndex,
        savedAssets: currentProject.savedAssets,
        settings: {
          ...currentProject.settings,
          outputs,
          targetDisplayIndex,
          outputPlacement: placement,
          isBlackout,
          isMasterProgramOn,
        },
        updatedAt: Date.now(),
      };
      setCurrentProject(updatedProject);
      dirtyRef.current = false;
      const res = await saveProject(updatedProject);
      if (res.success) {
        setAutoSaveStatus(res.cloudSynced ? 'saved' : 'offline');
      } else {
        dirtyRef.current = true;
        setAutoSaveStatus('error');
      }
    }, 800);

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [library, playlist, activeShowId, outputs, targetDisplayIndex, placement, isBlackout, isMasterProgramOn, currentProject.savedAssets, currentProject.name]);

  // Synchronous manual save
  const handleManualSave = async () => {
    setAutoSaveStatus('saving');
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    const updatedProject: AmboProject = {
      ...currentProject,
      shows: library,
      playlist,
      activeShowId,
      outputs,
      targetDisplayIndex,
      savedAssets: currentProject.savedAssets,
      settings: {
        ...currentProject.settings,
        outputs,
        targetDisplayIndex,
        outputPlacement: placement,
        isBlackout,
        isMasterProgramOn,
      },
      updatedAt: Date.now(),
    };
    setCurrentProject(updatedProject);
    const res = await saveProject(updatedProject);
    if (res.success) {
      setAutoSaveStatus(res.cloudSynced ? 'saved' : 'offline');
      setSaveFeedback('Project & Settings Saved!');
      setTimeout(() => setSaveFeedback(null), 2500);
    } else {
      setAutoSaveStatus('error');
      setSaveFeedback('Save Failed');
      setTimeout(() => setSaveFeedback(null), 2500);
    }
  };

  // Save Project As (Duplicate & Switch)
  const handleSaveProjectAs = async (newName: string) => {
    if (!newName.trim()) return;
    const prjToSave: AmboProject = {
      ...currentProject,
      shows: library,
      playlist,
      activeShowId,
      outputs,
      targetDisplayIndex,
      savedAssets: currentProject.savedAssets,
      settings: {
        ...currentProject.settings,
        outputs,
        targetDisplayIndex,
        outputPlacement: placement,
        isBlackout,
        isMasterProgramOn,
      },
    };
    const copy = await saveProjectAs(prjToSave, newName.trim());
    handleSelectProject(copy);
    setIsSaveAsModalOpen(false);
    setSaveFeedback(`Saved as "${copy.name}"`);
    setTimeout(() => setSaveFeedback(null), 2500);
  };

  // Create New Project
  const handleCreateNewProject = async (name: string, isBlank = false) => {
    const freshName = name.trim() || 'Untitled Presentation';
    const newPrj = createDefaultProject(
      freshName,
      currentProject.scope,
      currentProject.ownerId,
      currentProject.organizationId,
      currentProject.organizationName,
    );
    if (isBlank) {
      const blankShow: Show = {
        id: newId('show'),
        title: 'New Presentation',
        slides: [{
          id: newId('slide'),
          label: 'Slide 1',
          layers: [{
            id: newId('ly'),
            slot: 'slide',
            content: { kind: 'TEXT', blocks: [{ text: 'Presentation Slide', role: 'body' }] },
          }],
        }],
      };
      newPrj.shows = [blankShow];
      newPrj.playlist = [{
        id: newId('pi'),
        title: blankShow.title,
        show: blankShow,
        plannedSec: 300,
      }];
      newPrj.activeShowId = blankShow.id;
    }
    await saveProject(newPrj);
    handleSelectProject(newPrj);
    setIsNewProjectModalOpen(false);
    setSaveFeedback(`Created "${newPrj.name}"`);
    setTimeout(() => setSaveFeedback(null), 2500);
  };

  // Keyboard shortcut Ctrl+S / Cmd+S
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isStageBackgrounded()) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleManualSave();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [library, playlist, activeShowId, outputs, targetDisplayIndex, placement, isBlackout, isMasterProgramOn, currentProject]);

  const handleImportShow = (importedShow: Show) => {
    setLibrary(prev => [importedShow, ...prev]);
    const newPlanItem: PlaylistItem = {
      id: newId('pi'),
      title: importedShow.title,
      show: importedShow,
      plannedSec: importedShow.slides.length * 45,
    };
    setPlaylist(prev => [...prev, newPlanItem]);
    setActiveShowId(importedShow.id);
  };
  useEffect(() => {
    const importLive = (event: Event) => {
      const show = (event as CustomEvent<Show>).detail;
      if (!show?.id?.startsWith('chat_show_') || !Array.isArray(show.slides)) return;
      setLibrary(prev => [show, ...prev.filter(existing => existing.id !== show.id)]);
      setPlaylist(prev => [{ id: `pi_${show.id}`, title: show.title, show, plannedSec: 0 }, ...prev.filter(item => item.show?.id !== show.id)]);
      setActiveShowId(show.id);
      if (auth.currentUser?.uid) acknowledgeCallShow(auth.currentUser.uid, show.id);
    };
    window.addEventListener('ambo:import-live-show', importLive);
    if (auth.currentUser?.uid) pendingCallShows(auth.currentUser.uid).forEach(show => importLive(new CustomEvent('ambo:import-live-show', { detail: show })));
    return () => window.removeEventListener('ambo:import-live-show', importLive);
  }, []);

  const handleImportProject = (importedProject: AmboProject) => {
    handleSelectProject(importedProject);
    saveProject(importedProject);
  };

  // ── LoopDeck & Watch Folder Automation ──
  const [isLoopDeckActive, setIsLoopDeckActive] = useState<boolean>(false);
  const [loopDeckCount, setLoopDeckCount] = useState<number>(1);
  const [loopDeckMode, setLoopDeckMode] = useState<'sequential' | 'random'>('sequential');
  const [currentSlideLoops, setCurrentSlideLoops] = useState<number>(1);
  const [watchFolderName, setWatchFolderName] = useState<string | null>(null);
  const [watchFolderHandle, setWatchFolderHandle] = useState<any | null>(null);

  // Live Native Feeds & NDI Discovery
  const [nativeSources, setNativeSources] = useState<NativeSourceInfo[]>([]);
  const [isScanningNdi, setIsScanningNdi] = useState(false);
  /** Plain-language reason the last scan found no NDI senders (firewall, network, runtime), if any. */
  const [networkDiagnosis, setNetworkDiagnosis] = useState<string | null>(null);
  /** Continuous NDI/OMT/SRT discovery (no scan button needed); `nativeSources` below is fed from it. */
  const discovery = useDiscoveredSources();
  const [newSourceNotice, setNewSourceNotice] = useState<string | null>(null);

  // Inspector & Router Receiver UI States
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [routerReceiverOpen, setRouterReceiverOpen] = useState(false);

  // Preview & Live Source Overrides (for single-click preview vs double-click live)
  const [previewBackgroundOverride, setPreviewBackgroundOverride] = useState<LayerContent | null>(null);
  const [previewScriptureOverride, setPreviewScriptureOverride] = useState<ScriptureCue | null>(null);
  const [previewClearingMask, setPreviewClearingMask] = useState<Set<LayerSlot>>(new Set());
  const [activeBusClearingTarget, setActiveBusClearingTarget] = useState<string>('PROGRAM');
  const [cuedPreviewSourceId, setCuedPreviewSourceId] = useState<string | null>(null);
  // Template menu (change a slide's template / scripture look) + Auto-cue next.
  const [tplMenu, setTplMenu] = useState<{ index: number; anchor: MenuAnchor; fromToolbar?: boolean } | null>(null);
  const tplBtnRef = useRef<HTMLButtonElement>(null);
  const autoCueToken = useRef(0);

  // Drag over target state for visual drop highlighting
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // DJ Per-Track Audio Player State (horizontal waveform, cue points, FX, EQ, loops)
  // ── Player: compact bar ⇄ expanded DJ deck — two views of ONE song ──
  // The DJ deck is the expanded view of the audio playlist's current song (it
  // takes the song over at the same position; nothing restarts). Compact is
  // the default; the DJ buttons on songs open them straight into the deck.
  const [activeDjTrack, setActiveDjTrackState] = useState<AmboDJTrack | null>(null);
  const [playerMode, setPlayerMode] = useState<'compact' | 'expanded'>('compact');
  const busSnap = useAudioBus();
  const busTrack = busSnap.queue[busSnap.index] ?? null;
  useEffect(() => {
    if (playerMode === 'expanded' && busTrack) {
      setActiveDjTrackState(prev => (prev?.id === busTrack.id && (prev as any).__seq === busSnap.loadSeq ? prev : ({ ...busTrack, __seq: busSnap.loadSeq } as AmboDJTrack)));
    } else {
      setActiveDjTrackState(null);
    }
  }, [playerMode, busTrack?.id, busSnap.loadSeq]);
  /** Open a song in the DJ deck (expanded), or collapse to compact with null. */
  const setActiveDjTrack = (track: AmboDJTrack | null) => {
    if (!track) { setPlayerMode('compact'); return; }
    const bt: BusTrack = {
      id: track.id || `t_${track.title}`, title: track.title, artist: track.artist, url: track.url,
      coverImage: track.coverImage, duration: track.duration, key: track.key, bpm: track.bpm,
      category: track.category, timeCodedLyrics: track.timeCodedLyrics,
      source: (track as any).source ?? (track.category === 'Audius' ? 'audius' : 'chora'),
    };
    const cur = audioBus.state.queue[audioBus.state.index];
    const isSame = cur && (cur.id === bt.id || (cur.url && bt.url && cur.url === bt.url) || (cur.title && cur.title === bt.title && cur.artist === bt.artist));
    if (!isSame) {
      audioBus.playNext(bt);
      const idx = audioBus.state.queue.findIndex(t => t.id === bt.id || (t.url && bt.url && t.url === bt.url));
      if (idx >= 0 && idx !== audioBus.state.index) audioBus.jumpTo(idx);
    }
    setPlayerMode('expanded');
  };
  const [isDjLiveOnProgram, setIsDjLiveOnProgram] = useState(false);
  const [isDjCuedInPreview, setIsDjCuedInPreview] = useState(false);
  const [djVisualizerEnabled, setDjVisualizerEnabled] = useState(false);
  const [djVisualizerMode, setDjVisualizerMode] = useState<'SPECTRUM' | 'MILKDROP' | 'SHADER' | 'FLUX'>('SPECTRUM');

  // Party / Event Mode Mesh State (Ambo Central Command)
  const [isPartyModalOpen, setIsPartyModalOpen] = useState(false);
  const [partySession, setPartySession] = useState<PartyEventSession | null>(null);
  const [partyDevices, setPartyDevices] = useState<PartyEventDevice[]>([]);

  useEffect(() => {
    const user = auth?.currentUser;
    if (!user) return;
    const uid = user.uid;
    const unsubSession = listenToPartyEventSession(uid, setPartySession);
    const unsubDevices = listenToEventDevices(uid, setPartyDevices);
    return () => {
      unsubSession();
      unsubDevices();
    };
  }, []);

  const probeDisplays = async () => {
    try {
      const detected = await detectScreens();
      if (detected.length) {
        setScreens(detected);
        const secondary = detected.find(d => !d.primary) ?? detected[0];
        // Keep the operator's (or the saved project's) display while it is still connected.
        setTargetDisplayIndex(prev => (detected.some(d => d.index === prev) ? prev : secondary.index));
        setOutputs(prev => prev.map((o, idx) => {
          if (!o.autoDetectDisplay) return o;
          const targetScreen = idx === 0 ? secondary : (detected[idx] ?? detected[0]);
          return autoDetectOutputResolution(o, [targetScreen]);
        }));
      }
    } catch { }
  };

  const NETWORK_KINDS = ['ndi', 'omt', 'srt'];
  const loadSources = async () => {
    try {
      const list = await listNativeSources();
      // Network feeds come from the discovery manager (it tracks online/offline); keep everything else from the host.
      setNativeSources([...list.filter(s => !NETWORK_KINDS.includes(String(s.kind))), ...discovery.manager.getSnapshot().sources]);
    } catch { }
  };

  // Mirror discovered NDI / OMT / SRT sources into the lists the Inspector, Router, Live Feeds and Media Bin read.
  useEffect(() => {
    setNativeSources(prev => [...prev.filter(s => !NETWORK_KINDS.includes(String(s.kind))), ...discovery.sources]);
    const ndi = discovery.status.ndi;
    setNetworkDiagnosis(discovery.sources.some(s => s.kind === 'ndi' && s.online) || ndi.state === 'unknown' ? null : (ndi.detail ?? null));
  }, [discovery.sources, discovery.status]);

  // Announce sources the moment they appear (and when a listening SRT port gets an encoder).
  useEffect(() => discovery.manager.onEvent(e => {
    if (e.type !== 'added' && e.type !== 'online') return;
    if (e.source.protocol === 'srt' && e.type === 'added' && !e.source.online) return;
    setNewSourceNotice(`${e.source.protocol.toUpperCase()} source ${e.type === 'added' ? 'found' : 'online'}: ${e.source.streamName || e.source.label}`);
  }), [discovery.manager]);
  useEffect(() => {
    if (!newSourceNotice) return;
    const t = setTimeout(() => setNewSourceNotice(null), 4000);
    return () => clearTimeout(t);
  }, [newSourceNotice]);

  /** Manual fallback: force a discovery pass now. */
  const handleScanNdi = async () => {
    setIsScanningNdi(true);
    try { await discovery.rescan(); } finally { setIsScanningNdi(false); }
  };

  useEffect(() => {
    probeDisplays();
    loadSources();
    // A projector plugged in mid-service shows up in the picker without a reload.
    return subscribeToDisplayChanges(() => { void probeDisplays(); });
  }, []);

  // Dedicated Physical Output Router
  const routerRef = useRef<OutputRouter | null>(null);
  if (!routerRef.current) {
    routerRef.current = new OutputRouter(outputs);
  }

  const [isProgramWindowOpen, setIsProgramWindowOpen] = useState(false);
  const [openWindowCount, setOpenWindowCount] = useState(0);
  const [remoteOutputPeer, setRemoteOutputPeer] = useState(false);
  const [isDisplayPickerOpen, setIsDisplayPickerOpen] = useState(false);

  useEffect(() => {
    if (routerRef.current) {
      routerRef.current.outputs = outputs;
    }
  }, [outputs]);

  // Inject DJ Visualizer Background
  useEffect(() => {
    const hasAudioOnProgram = (activeDjTrack || busTrack) && isDjLiveOnProgram;
    if (hasAudioOnProgram && djVisualizerEnabled) {
      const vizLayer: SlideLayer = { 
        id: 'viz_layer', 
        slot: 'background', 
        content: { 
          kind: 'GENERATOR', 
          mode: djVisualizerMode === 'SPECTRUM' ? 'AUDIO_WAVE_SPECTRUM' : djVisualizerMode 
        } 
      };
      setLive(prev => {
        if (!prev.background || prev.background.id === 'viz_layer') {
          return { ...prev, background: vizLayer };
        }
        return prev;
      });
    } else {
      setLive(prev => {
        if (prev.background?.id === 'viz_layer') {
          return { ...prev, background: undefined };
        }
        return prev;
      });
    }
  }, [activeDjTrack, busTrack, isDjLiveOnProgram, djVisualizerEnabled, djVisualizerMode]);

  // ── Unified Effective Live Stack (drives both in-app program monitor & physical outputs) ──
  const effectiveLiveStack = useMemo(() => {
    if (isBlackout) return {};
    if (!isMasterProgramOn) {
      return { ...live, slide: undefined, scripture: undefined, lyrics: undefined, prop: undefined };
    }
    return live;
  }, [live, isBlackout, isMasterProgramOn]);

  // Video priority: tell the audio playlist (and, if the operator chose, every
  // other audio source) whether Program carries a video that's making sound.
  useEffect(() => {
    const audible = Object.values(effectiveLiveStack).some((l: any) => {
      const c = l?.content;
      if (c?.kind === 'VIDEO') return !c.muted && (c.volume ?? 1) > 0;
      // Video slide templates play their own clip (muted / volume live in fields).
      if (c?.kind === 'TELA_TEMPLATE' && templateById(c.templateId)?.media === 'video') {
        const f = c.fields || {};
        return f.muted !== 'true' && (f.volume === undefined || f.volume === '' || Number(f.volume) > 0);
      }
      return false;
    });
    setProgramVideoAudible(audible);
  }, [effectiveLiveStack]);
  // Chora lyric sync — its own slot on Program, driven by AmboLyricsControl.
  const liveLyrics = live.lyrics?.content?.kind === 'LYRICS' ? (live.lyrics.content as Extract<LayerContent, { kind: 'LYRICS' }>) : null;
  const setLyricsLayer = useCallback((c: Extract<LayerContent, { kind: 'LYRICS' }> | null) => {
    setLive(prev => {
      if (!c) {
        if (!prev.lyrics) return prev;
        const { lyrics: _drop, ...rest } = prev;
        return rest;
      }
      return { ...prev, lyrics: { id: 'lyrics_live', slot: 'lyrics', content: c, since: prev.lyrics?.since ?? Date.now() } as any };
    });
  }, []);

  // ── Typographic visualizer text + Song follow (studio-wide, survive tab switches) ──
  useEffect(() => startTypoTextDriver(), []);
  // The verse on Program feeds kinetic type (used when "Send to visualizer" is on).
  const liveScriptureContent = live.scripture?.content.kind === 'SCRIPTURE' ? live.scripture.content : null;
  useEffect(() => { publishScriptureToTypo(liveScriptureContent); }, [liveScriptureContent]);
  // Typographic visualizer up somewhere → playback transcription may run for its words.
  useEffect(() => {
    const isTypo = (c?: LayerContent | null) => c?.kind === 'GENERATOR' && c.mode.startsWith(TYPO_PREFIX);
    setTypoTextDemand(Object.values(live).some(l => isTypo(l?.content)) || isTypo(previewBackgroundOverride));
  }, [live, previewBackgroundOverride]);
  // Parameters panel edits → the matching visualizer on Preview / Program, in place.
  useEffect(() => subscribeVizParams(() => {
    const mode = lastChangedVizMode();
    if (!mode) return;
    const params = getVizParams(mode);
    const shaderParams = numericVizParams(mode);
    const patch = (c: LayerContent): LayerContent =>
      c.kind === 'GENERATOR' && c.mode === mode ? { ...c, params }
      : c.kind === 'SHADER' && c.src === mode ? { ...c, params: shaderParams }
      : c;
    const target = getVizApplyTarget();
    if (target !== 'preview') {
      setLive(prev => {
        const bg = prev.background;
        if (!bg) return prev;
        const next = patch(bg.content);
        return next === bg.content ? prev : { ...prev, background: { ...bg, content: next } };
      });
    }
    if (target !== 'program') {
      setPreviewBackgroundOverride(prev => (prev ? patch(prev) : prev));
    }
  }), []);

  // Build the Ambo mixer up front so every visualizer reads the real mix from
  // the first frame. The playlist must not outlive its controls.
  useEffect(() => { amboAudio.ensure(); return () => { audioBus.release(); setProgramVideoAudible(false); }; }, []);

  // ── Single Authoritative Master Program Bus Engine ──
  // Renders Program Out ONCE for the entire session (surviving multiview collapse,
  // tab switches, and monitor placement changes). Every in-app Program monitor and
  // physical Output Window mirrors this exact canvas/stream so there is never a
  // duplicate generator, shader, or media instance running out of sync.
  const masterBusRendererRef = useRef<LayerRenderer | null>(null);
  const effectiveLiveStackRef = useRef<LiveStack>(effectiveLiveStack);
  effectiveLiveStackRef.current = effectiveLiveStack;
  const stageLiveVideoInputs = useMemo(() => {
    const out: Array<{ id: string; label: string }> = [];
    const seen = new Set<string>();
    for (const s of nativeSources) {
      if (!s?.id || seen.has(s.id)) continue;
      seen.add(s.id);
      out.push({ id: s.id, label: s.label || s.id });
    }
    for (const slot of Object.keys(effectiveLiveStack) as Array<keyof LiveStack>) {
      const content = effectiveLiveStack[slot]?.content as any;
      if (content?.kind === 'LIVE' && content.sourceId && !seen.has(content.sourceId)) {
        seen.add(content.sourceId);
        out.push({ id: content.sourceId, label: content.label || content.sourceId });
      }
    }
    return out;
  }, [nativeSources, effectiveLiveStack]);
  const masterBusTakeSeqRef = useRef<number | null>(programTake?.seq ?? null);
  const pgmOutConfig = useMemo(() => outputs.find(o => o.kind === 'PROGRAM') || outputs[0], [outputs]);
  // Full HD on its short edge: this canvas IS the projector picture. Capping it at
  // 1280 made every Output Window upscale soft text. Generators keep their own 1280
  // cap inside layerSources, so GPU cost only grows for the composite.
  const masterBusSize = useMemo(
    () => busRenderSize(pgmOutConfig?.width || 1920, pgmOutConfig?.height || 1080),
    [pgmOutConfig?.width, pgmOutConfig?.height],
  );
  const programAspect = busAspect(pgmOutConfig);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    const r = new LayerRenderer(c, { w: masterBusSize.w, h: masterBusSize.h });
    r.setOptions({
      audioEnabled: !isBlackout,
      fit: programFit,
      outputTransform: programTransform,
      onFrame: () => notifyProgramBusFrame(),
    });
    r.setStack(withScriptureLook(effectiveLiveStack));
    r.start();
    masterBusRendererRef.current = r;
    prewarmStageLooks(masterBusSize.w, masterBusSize.h);
    const unregBus = registerProgramBusCanvas(c);
    // Program stream ('ambo:audience') is registered lazily inside registerProgramBusCanvas
    // so Stage never burns a 60fps 1080p captureStream copy hook until Switcher/MultiCorder/NDI asks for it.

    const unregRtc = installProgramBusRtcHost(
      () => getProgramBusStream(),
      (m) => {
        setOutputs(prev => prev.map(o => {
          const isMatch = (m.outputId && o.id === m.outputId) || (!m.outputId && o.kind === 'PROGRAM');
          if (!isMatch || o.autoDetectDisplay === false) return o;
          if (o.width === m.width && o.height === m.height && o.aspectRatio === m.aspectRatio) return o;
          return { ...o, width: m.width, height: m.height, aspectRatio: m.aspectRatio };
        }));
      },
    );

    return () => {
      unregRtc();
      unregBus();
      r.dispose();
      masterBusRendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    masterBusRendererRef.current?.resize(masterBusSize.w, masterBusSize.h);
  }, [masterBusSize.w, masterBusSize.h]);

  useEffect(() => {
    masterBusRendererRef.current?.setOptions({
      audioEnabled: !isBlackout,
      fit: programFit,
      outputTransform: programTransform,
      timers: { elapsed: elapsedRef.current },
    });
  }, [isBlackout, programFit, programTransform]);

  useEffect(() => {
    const r = masterBusRendererRef.current;
    if (!r) return;
    if (programTake && masterBusTakeSeqRef.current !== programTake.seq) {
      r.beginTransition(programTake);
      masterBusTakeSeqRef.current = programTake.seq;
    }
    r.setStack(withScriptureLook(effectiveLiveStack));
  }, [effectiveLiveStack, programTake]);

  // Sync Live Stack & output configuration to physical output windows
  useEffect(() => {
    if (!routerRef.current) return;
    routerRef.current.outputs = outputs;
    routerRef.current.send(withScriptureLook(effectiveLiveStack), { elapsed: elapsedRef.current }, programTake);
  }, [effectiveLiveStack, programTake, outputs]);

  // Cleanup output windows and stop orphaned audio on window close or unmount
  useEffect(() => {
    const handleBeforeUnload = () => {
      try {
        routerRef.current?.dispose();
        if (isWindowsApp()) closeStudioCleanFeed();
      } catch {}
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      try {
        routerRef.current?.dispose();
        if (isWindowsApp()) closeStudioCleanFeed();
      } catch {}
    };
  }, []);

  // Track physical window open state + sync Stage Production Lock automatically whenever output is active
  useEffect(() => {
    stageProductionLock.markStageMounted(true);
    return () => stageProductionLock.markStageMounted(false);
  }, []);

  // Idle visualizer prewarmer: pre-loads WebGL2 modules + compiles upcoming show visualizers in
  // the background via KHR_parallel_shader_compile so clicking any visualizer is instant!
  useEffect(() => {
    const modes: string[] = [];
    for (const sl of activeShow?.slides || []) {
      for (const ly of sl.layers || []) {
        const c = ly?.content as any;
        if (c?.kind === 'GENERATOR' && typeof c.mode === 'string') modes.push(c.mode);
      }
    }
    const run = () => { void prewarmStageVisualizers(modes); };
    const ric = (window as any).requestIdleCallback as ((cb: () => void, opts?: { timeout: number }) => number) | undefined;
    const cancelRic = (window as any).cancelIdleCallback as ((id: number) => void) | undefined;
    if (ric) {
      const id = ric(run, { timeout: 1500 });
      return () => { cancelRic?.(id); };
    }
    const t = setTimeout(run, 350);
    return () => clearTimeout(t);
  }, [activeShow?.id]);

  useEffect(() => {
    const syncWindows = () => {
      if (!routerRef.current) return;
      const cnt = routerRef.current.openCount();
      setOpenWindowCount(cnt);
      setIsProgramWindowOpen(cnt > 0);
      setRemoteOutputPeer(routerRef.current.hasRemotePeer());
    };
    syncWindows();
    const timer = setInterval(syncWindows, 1000);
    return () => clearInterval(timer);
  }, []);

  const activeNetOutputCount = useMemo(() => {
    try {
      return netOutputsMgr.getViews().filter(v =>
        v.config.enabled && (v.state === 'live' || v.state === 'starting' || v.state === 'waiting' || v.state === 'retrying' || v.state === 'restarting'),
      ).length;
    } catch {
      return 0;
    }
  }, [netOutputsMgr, netOutputsMgr.getVersion()]);

  useEffect(() => {
    stageProductionLock.updateActiveOutputs({
      openWindowCount: Math.max(openWindowCount, isProgramWindowOpen ? 1 : 0),
      networkOutputCount: activeNetOutputCount,
      multiCorderActive: mcSnap.active,
      cleanFeedActive: cleanFeedOpen || stageOpen,
      remotePeerActive: remoteOutputPeer,
    });
  }, [openWindowCount, isProgramWindowOpen, activeNetOutputCount, mcSnap.active, cleanFeedOpen, stageOpen, remoteOutputPeer]);

  // Stage "in show": while any output carries signal, App keeps this presenter mounted (hidden) when the operator,
  // having unlocked Stage, opens another part of Plajah, and other parts of Plajah stay silent meanwhile (stageSession).
  const stageInShow = isProgramWindowOpen || openWindowCount > 0 || activeNetOutputCount > 0 || mcSnap.active || remoteOutputPeer || !!partySession?.isActive;
  useEffect(() => { setStageOutputting(stageInShow); }, [stageInShow]);
  useEffect(() => () => setStageOutputting(false), []);

  const handleToggleProgramWindow = (forceScreenIndex?: number) => {
    if (!routerRef.current) return;
    const pgm = outputs.find(o => o.kind === 'PROGRAM') || outputs[0];
    if (!pgm) return;

    if (isProgramWindowOpen && forceScreenIndex == null) {
      routerRef.current.closeWindow(pgm.id);
      setIsProgramWindowOpen(false);
      return;
    }

    const screenTarget = forceScreenIndex != null
      ? forceScreenIndex
      : targetDisplayIndex != null
      ? targetDisplayIndex
      : screens.find(s => !s.primary)?.index ?? 1;

    // window.open takes CSS pixels; detectScreens reports device pixels.
    const screenList: Array<{ left: number; top: number; width: number; height: number }> = [];
    for (const s of screens) {
      const k = s.scaleFactor || 1;
      screenList[s.index] = { left: s.left, top: s.top, width: Math.round(s.width / k), height: Math.round(s.height / k) };
    }

    const patchedPgm = { ...pgm, screenIndex: screenTarget };
    setOutputs(prev => prev.map(o => (o.id === pgm.id ? { ...o, screenIndex: screenTarget } : o)));
    // An open browser window would only be focused where it is — move it by reopening on the new display.
    if (isProgramWindowOpen) routerRef.current.closeWindow(pgm.id);
    const success = routerRef.current.openWindow(patchedPgm, screenList);
    if (success) {
      setIsProgramWindowOpen(true);
      // Same stack the program monitor shows — master-off and blackout included.
      routerRef.current.send(withScriptureLook(effectiveLiveStack), { elapsed: elapsedRef.current }, programTake);
    }
  };

  const toggleOutput = (id: string) => {
    setOutputs(prev => prev.map(o => o.id === id ? { ...o, enabled: !o.enabled } : o));
  };

  const setLiveBackgroundInput = (inputId: string, label: string) => {
    setLive(prev => ({
      ...prev,
      background: {
        id: newId(),
        slot: 'background',
        content: {
          kind: 'LIVE',
          inputId,
          label,
        },
      },
    }));
  };

  const handleUpdateSlide = (updated: Slide) => {
    setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : {
      ...sh,
      slides: sh.slides.map(sl => (sl.id !== updated.id ? sl : updated)),
    })));
    if (updated.id === liveSlideId) {
      setLive(prev => applySlide(prev, updated, Date.now()));
      setLiveSlideObj(updated);
    }
  };

  const handleAddSlide = (afterIndex?: number, template?: Partial<Slide>) => {
    const insertAt = afterIndex != null ? afterIndex + 1 : slides.length;
    const prevSlide = afterIndex != null ? slides[afterIndex] : slides[slides.length - 1];
    const newSlide: Slide = {
      id: newId('sl'),
      label: template?.label ?? `Slide ${slides.length + 1}`,
      group: template?.group ?? (prevSlide?.group ?? 'Verse 1'),
      groupColor: template?.groupColor ?? (prevSlide?.groupColor ?? '#6B0099'),
      // A new slide starts EMPTY: no text, no background. The slide editor builds it from there.
      layers: template?.layers ?? [],
      notes: template?.notes,
    };

    setLibrary(libs => libs.map(sh => {
      if (sh.id !== activeShow.id) return sh;
      const nextSlides = [...sh.slides];
      nextSlides.splice(insertAt, 0, newSlide);
      return { ...sh, slides: nextSlides };
    }));
    setSelected(insertAt);
  };

  const handleDuplicateSlide = (index: number) => {
    const src = slides[index];
    if (!src) return;
    const duplicated: Slide = {
      ...src,
      id: newId('sl'),
      label: `${src.label || 'Slide'} (Copy)`,
      layers: src.layers.map(l => ({ ...l, id: newId('ly') })),
    };
    setLibrary(libs => libs.map(sh => {
      if (sh.id !== activeShow.id) return sh;
      const nextSlides = [...sh.slides];
      nextSlides.splice(index + 1, 0, duplicated);
      return { ...sh, slides: nextSlides };
    }));
    setSelected(index + 1);
  };

  const handleDeleteSlide = (index: number) => {
    if (slides.length <= 1) return;
    setLibrary(libs => libs.map(sh => {
      if (sh.id !== activeShow.id) return sh;
      return { ...sh, slides: sh.slides.filter((_, i) => i !== index) };
    }));
    setSelected(prev => Math.max(0, Math.min(prev, slides.length - 2)));
  };

  const handleRouteToSlide = (slideId: string, inputId: string, label: string) => {
    const target = slides.find(s => s.id === slideId);
    if (!target) return;
    const existingBg = target.layers.find(l => l.slot === 'background');
    const newContent: LayerContent = { kind: 'LIVE', inputId, label };
    let newLayers: SlideLayer[];
    if (existingBg) {
      newLayers = target.layers.map(l => l.slot === 'background' ? { ...l, content: newContent } : l);
    } else {
      newLayers = [{ id: newId('ly_bg'), slot: 'background', content: newContent }, ...target.layers];
    }
    handleUpdateSlide({ ...target, layers: newLayers });
  };

  const handlePreviewSource = (item: AmboMediaSourceItem) => {
    setCuedPreviewSourceId(item.inputId || item.mode || item.id);
    if (item.kind === 'LIVE') {
      setPreviewBackgroundOverride({ kind: 'LIVE', inputId: item.inputId || item.id, label: item.name });
    } else if (item.kind === 'GENERATOR') {
      setPreviewBackgroundOverride({ kind: 'GENERATOR', mode: item.mode || 'STUDIO_AURORA', params: getVizParams(item.mode) });
    } else if (item.kind === 'SHADER') {
      setPreviewBackgroundOverride({ kind: 'SHADER', src: item.mode || item.src || '', params: numericVizParams(item.mode || item.src) });
    } else if (item.kind === 'IMAGE') {
      setPreviewBackgroundOverride({ kind: 'IMAGE', src: item.src || '' });
    } else if (item.kind === 'VIDEO') {
      setPreviewBackgroundOverride({
        kind: 'VIDEO',
        src: item.src || '',
        loop: true,
        muted: false,
        volume: 1.0,
      });
    }
  };

  const handleProgramSource = (item: AmboMediaSourceItem) => {
    // A library take is a Program take like any other: it runs the operator's chosen transition
    // (Cross Dissolve by default) instead of cutting the new source in.
    if (item.kind === 'LIVE' || item.kind === 'GENERATOR' || item.kind === 'SHADER' || item.kind === 'IMAGE' || item.kind === 'VIDEO') {
      setProgramTake(prev => ({ seq: (prev?.seq ?? 0) + 1, kind: activeTransition || 'Cross Dissolve', durationSec: transitionDurationSec }));
    }
    if (item.kind === 'LIVE') {
      setLiveBackgroundInput(item.inputId || item.id, item.name);
    } else if (item.kind === 'GENERATOR') {
      setLive(prev => ({
        ...prev,
        background: {
          content: { kind: 'GENERATOR', mode: item.mode || 'STUDIO_AURORA', params: getVizParams(item.mode) },
          since: Date.now(),
        },
      }));
    } else if (item.kind === 'SHADER') {
      setLive(prev => ({
        ...prev,
        background: {
          content: { kind: 'SHADER', src: item.mode || item.src || '', params: numericVizParams(item.mode || item.src) },
          since: Date.now(),
        },
      }));
    } else if (item.kind === 'IMAGE') {
      setLive(prev => ({
        ...prev,
        background: {
          content: { kind: 'IMAGE', src: item.src || '' },
          since: Date.now(),
        },
      }));
    } else if (item.kind === 'VIDEO') {
      setLive(prev => ({
        ...prev,
        background: {
          content: {
            kind: 'VIDEO',
            src: item.src || 'https://assets.mixkit.co/videos/preview/mixkit-clouds-and-blue-sky-2408-large.mp4',
            loop: true,
            muted: false,
            volume: 1.0,
          },
          since: Date.now(),
        },
      }));
    }
  };

  // ── Audio Asset Slide Creation & Drag-and-Drop ──
  const buildAudioSlide = (track: AmboDJTrack): Slide => ({
      id: newId('sl_audio'),
      label: track.title,
      group: 'Audio Assets',
      groupColor: '#D0BCFF',
      layers: [
        {
          id: newId('ly_bg'),
          slot: 'background',
          content: {
            kind: 'GENERATOR',
            mode: 'WAVEFORM',
          },
        },
        {
          id: newId('ly_txt'),
          slot: 'slide',
          content: {
            kind: 'TEXT',
            blocks: [
              { text: track.title, role: 'title' },
              { text: track.artist ? `${track.artist} · Audio Playback` : 'Audio Track Backing', role: 'caption' },
            ],
            style: { align: 'center', valign: 'middle' },
          },
        },
        {
          id: newId('ly_audio'),
          slot: 'overlay',
          content: {
            kind: 'AUDIO',
            src: track.url || '',
            volume: 1.0,
            loop: false,
          },
        },
      ],
      onEnter: [
        { kind: 'AUDIO_PLAY', src: track.url || '', volume: 1.0 },
      ],
      notes: track.key ? `Key: ${track.key} · BPM: ${track.bpm || 128}` : undefined,
  });

  const handleCreateAudioSlide = (track: AmboDJTrack) => {
    const audioSlide = buildAudioSlide(track);
    setLibrary(libs => libs.map(sh => {
      if (sh.id !== activeShow.id) return sh;
      return { ...sh, slides: [...sh.slides, audioSlide] };
    }));
    setSelected(slides.length);
    setActiveDjTrack(track);
  };

  /** A library source as a new slide (null when it can't become one). */
  const buildMediaSourceSlide = (item: AmboMediaSourceItem): Slide | null => {
    let bgContent: LayerContent | null;
    if (item.kind === 'AUDIO' || item.kind === 'LOTTIE') {
      const dm = sourceToDropMedia(item);
      return (dm && slideFromMedia(dm)) || null;
    }
    if (item.kind === 'LIVE') {
      bgContent = { kind: 'LIVE', inputId: item.inputId || item.id, label: item.name };
    } else if (item.kind === 'GENERATOR') {
      bgContent = { kind: 'GENERATOR', mode: item.mode || 'STUDIO_AURORA' };
    } else if (item.kind === 'SHADER') {
      bgContent = { kind: 'SHADER', src: item.mode || item.src || '' };
    } else if (item.kind === 'VIDEO') {
      bgContent = {
        kind: 'VIDEO',
        src: item.src || 'https://assets.mixkit.co/videos/preview/mixkit-clouds-and-blue-sky-2408-large.mp4',
        loop: true,
        muted: false,
        volume: 1.0,
      };
    } else if (item.kind === 'IMAGE') {
      bgContent = {
        kind: 'IMAGE',
        src: item.src || '',
      };
    } else {
      bgContent = null;   // unknown source: an empty slide, not a made-up background
    }
    if (bgContent && (bgContent.kind === 'VIDEO' || bgContent.kind === 'IMAGE') && !bgContent.src) bgContent = null;

    return {
      id: newId('sl_media'),
      label: item.name,
      ...((item.kind === 'VIDEO' || item.kind === 'IMAGE') ? { fileName: item.name, ...(item.filePath ? { filePath: item.filePath } : {}) } : {}),
      group: item.kind === 'VIDEO' ? 'Video Media' : item.kind === 'IMAGE' ? 'Photos' : 'Visualizers',
      groupColor: item.kind === 'VIDEO' ? '#00DAF3' : item.kind === 'IMAGE' ? '#10B981' : '#FF8C00',
      layers: bgContent ? [
        {
          id: newId('ly_bg'),
          slot: 'background',
          content: bgContent,
        },
      ] : [],
    };
  };

  const handleInsertMediaSlide = (item: AmboMediaSourceItem) => {
    const newSlide = buildMediaSourceSlide(item);
    if (!newSlide) return;
    setLibrary(libs => libs.map(sh => {
      if (sh.id !== activeShow.id) return sh;
      return { ...sh, slides: [...sh.slides, newSlide] };
    }));
    setSelected(slides.length);
  };

  // Tela slide template (from the Shows-tab gallery): insert after the selected slide.
  const handleInsertTemplateSlide = (newSlide: Slide) => {
    setLibrary(libs => libs.map(sh => {
      if (sh.id !== activeShow.id) return sh;
      const next = [...sh.slides];
      next.splice(selected >= 0 ? Math.min(selected + 1, next.length) : next.length, 0, newSlide);
      return { ...sh, slides: next };
    }));
    setSelected(prev => (prev >= 0 ? prev + 1 : 0));
  };

  /** Operator-visible note about dropped files (not persisted, unsupported, ...). Clears itself. */
  const [dropNote, setDropNote] = useState<string | null>(null);
  const dropNoteTimer = useRef<number | undefined>(undefined);
  const showDropNote = (msg: string | null) => {
    setDropNote(msg);
    window.clearTimeout(dropNoteTimer.current);
    if (msg) dropNoteTimer.current = window.setTimeout(() => setDropNote(null), 9000);
  };

  /**
   * OS files -> playable media. Files are copied into the configured media folder when there is
   * one (so the asset persists); otherwise they stay blob URLs and the operator is told.
   * Dropped folders are expanded first.
   */
  const mediaFromFiles = async (files: File[]): Promise<DropMedia[]> => {
    if (files.length === 0) return [];
    const imported = await importFilesIntoTarget(files);
    const unsupported = imported.filter(i => !i.kind || i.kind === 'DOC').map(i => i.name);
    const memoryOnly = imported.filter(i => !i.persisted && i.kind && i.kind !== 'DOC');
    const notes: string[] = [];
    if (unsupported.length) notes.push(`Skipped unsupported file${unsupported.length > 1 ? 's' : ''}: ${unsupported.slice(0, 3).join(', ')}${unsupported.length > 3 ? '...' : ''}.`);
    if (memoryOnly.length) notes.push(memoryOnly[0].note || 'Not saved to a folder — these files only last until you reload.');
    showDropNote(notes.length ? notes.join(' ') : null);
    // importFilesIntoTarget is 1:1 with `files`, so each result keeps its dropped-folder path.
    return sortByFolder(imported.map((i, k) => ({ name: i.name, kind: i.kind, url: i.url, dir: dirOf(dropRelPath(files[k]) || '') || undefined })));
  };

  /** Reads an in-app drag payload (media library item / audio track) as DropMedia. */
  const mediaFromPayload = (parsed: any): DropMedia[] => {
    if (parsed?.type === 'ambo-audio' && parsed.track?.url) return [{ name: parsed.track.title || 'Audio', kind: 'AUDIO', url: parsed.track.url }];
    if (parsed?.type === 'ambo-source' && parsed.source) { const m = sourceToDropMedia(parsed.source); return m ? [m] : []; }
    if (parsed?.type === 'ambo-folder' && Array.isArray(parsed.items)) return folderPayloadMedia(parsed);
    return [];
  };

  const insertSlidesAfter = (afterIdx: number, news: Slide[]) => {
    if (news.length === 0) return;
    setLibrary(libs => libs.map(sh => {
      if (sh.id !== activeShow.id) return sh;
      const next = [...sh.slides];
      next.splice(Math.max(0, Math.min(next.length, afterIdx + 1)), 0, ...news);
      return { ...sh, slides: next };
    }));
  };

  // Slide-card reorder (drag a card, drop in the gap). `insertAt` = index the dragged card will land BEFORE.
  const [insertAt, setInsertAt] = useState<number | null>(null);
  const draggingSlideRef = useRef<number | null>(null);
  const reorderSlide = (from: number, insertBefore: number) => {
    const selId = slides[selected]?.id;
    const next = moveBefore(slides, from, insertBefore);
    if (next.every((s, k) => s === slides[k])) return;
    setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: next })));
    const at = selId ? next.findIndex(s => s.id === selId) : -1;
    if (at >= 0) setSelected(at);
  };

  // ── Slide-card mouse drag (the browser's own drag is unreliable inside the Windows app's web view) ──
  // Press anywhere on a card and move a few pixels to pick it up; the grip starts it at once.
  const suppressCardClickRef = useRef(false);
  const dragGhostRef = useRef<HTMLDivElement>(null);
  const [dragGhostIdx, setDragGhostIdx] = useState<number | null>(null);
  const beginSlideDrag = (e: React.MouseEvent, from: number, threshold = 0) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (threshold > 0) {
      if (t.closest('input,textarea,select,[contenteditable="true"],[data-no-card-drag]')) return;
      const btn = t.closest('button');
      if (btn && btn !== e.currentTarget) return; // CUE / TAKE / template buttons on the card
    } else {
      e.preventDefault();
    }
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    const scroller = (e.currentTarget as HTMLElement).parentElement?.closest('.overflow-y-auto, .overflow-auto, .overflow-x-auto') as HTMLElement | null;
    let dragging = false;
    let at: number | null = null;
    let curX = sx, curY = sy;
    let rafId = 0;
    let rectsDirty = true;
    let cachedRects: Array<{ idx: number; left: number; right: number; top: number; bottom: number; width: number }> = [];
    let cachedScrollerRect: DOMRect | null = null;

    const measureRects = () => {
      rectsDirty = false;
      cachedScrollerRect = scroller ? scroller.getBoundingClientRect() : null;
      const nodes = document.querySelectorAll<HTMLElement>('[data-ambo-slide],[data-tl-slide]');
      const list: typeof cachedRects = [];
      for (let k = 0; k < nodes.length; k++) {
        const el = nodes[k];
        const idx = +(el.getAttribute('data-ambo-slide') ?? el.getAttribute('data-tl-slide') ?? '-1');
        if (idx < 0) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        list.push({ idx, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width });
      }
      cachedRects = list;
    };

    const findCached = (x: number, y: number): number | null => {
      if (rectsDirty) measureRects();
      // 1. Direct bounding-box hit (O(N) pure arithmetic, zero layout thrash)
      for (let k = 0; k < cachedRects.length; k++) {
        const r = cachedRects[k];
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          return insertionIndexFor(r.idx, x - r.left, r.width);
        }
      }
      // 2. Nearest card on the same row so grid gaps feel magnetic instead of dead
      let bestIdx: number | null = null;
      let bestDist = Infinity;
      let bestDx = 0;
      let bestWidth = 1;
      for (let k = 0; k < cachedRects.length; k++) {
        const r = cachedRects[k];
        if (y < r.top - 16 || y > r.bottom + 16) continue;
        const cx = r.left + r.width * 0.5;
        const dist = Math.abs(x - cx);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = r.idx;
          bestDx = x - r.left;
          bestWidth = r.width;
        }
      }
      if (bestIdx !== null && bestDist < 220) {
        return insertionIndexFor(bestIdx, Math.max(0, Math.min(bestWidth, bestDx)), bestWidth);
      }
      return null;
    };

    const moveGhost = (x: number, y: number) => {
      if (dragGhostRef.current) {
        dragGhostRef.current.style.transform = `translate3d(${x + 12}px, ${y + 12}px, 0)`;
      }
    };

    const onScrollerScroll = () => { rectsDirty = true; };

    const tick = () => {
      if (!dragging) { rafId = 0; return; }
      moveGhost(curX, curY);
      // Continuous smooth edge auto-scroll at display refresh rate while dragging near edges
      if (scroller) {
        const r = cachedScrollerRect ?? scroller.getBoundingClientRect();
        cachedScrollerRect = r;
        let dx = 0, dy = 0;
        const edge = 48;
        if (curY < r.top + edge && curY >= r.top - 40) {
          dy = -Math.round(4 + 14 * Math.min(1, (r.top + edge - curY) / edge));
        } else if (curY > r.bottom - edge && curY <= r.bottom + 40) {
          dy = Math.round(4 + 14 * Math.min(1, (curY - (r.bottom - edge)) / edge));
        }
        if (curX < r.left + edge && curX >= r.left - 40) {
          dx = -Math.round(4 + 14 * Math.min(1, (r.left + edge - curX) / edge));
        } else if (curX > r.right - edge && curX <= r.right + 40) {
          dx = Math.round(4 + 14 * Math.min(1, (curX - (r.right - edge)) / edge));
        }
        if (dx !== 0 || dy !== 0) {
          scroller.scrollBy(dx, dy);
          rectsDirty = true;
        }
      }
      const v = findCached(curX, curY);
      if (v !== null && v !== at) {
        at = v;
        setInsertAt(v);
      }
      rafId = requestAnimationFrame(tick);
    };

    const start = () => {
      dragging = true;
      hideSlidePeek();
      document.body.style.cursor = 'grabbing';
      document.body.style.userSelect = 'none';
      measureRects();
      scroller?.addEventListener('scroll', onScrollerScroll, { passive: true });
      setDragGhostIdx(from);
      rafId = requestAnimationFrame(tick);
    };
    if (threshold === 0) start();
    const mv = (ev: MouseEvent) => {
      curX = ev.clientX;
      curY = ev.clientY;
      if (!dragging) {
        if (Math.hypot(curX - sx, curY - sy) < threshold) return;
        start();
      }
      ev.preventDefault();
    };
    const cleanup = (commit: boolean) => {
      window.removeEventListener('mousemove', mv);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('blur', onBlur);
      scroller?.removeEventListener('scroll', onScrollerScroll);
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      if (!dragging) return;
      dragging = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setDragGhostIdx(null);
      setInsertAt(null);
      // The click that follows this mouseup must not also select the card.
      suppressCardClickRef.current = true;
      window.setTimeout(() => { suppressCardClickRef.current = false; }, 0);
      if (commit && at !== null) reorderSlide(from, at);
    };
    const up = () => cleanup(true);
    const onBlur = () => cleanup(false);
    window.addEventListener('mousemove', mv);
    window.addEventListener('mouseup', up);
    window.addEventListener('blur', onBlur);
  };
  const startGripDrag = (e: React.MouseEvent, from: number) => beginSlideDrag(e, from, 0);

  // ── Hover peek: the full slide beside the mouse after a short hover ──
  const peekTimerRef = useRef<number | null>(null);
  const peekPosRef = useRef({ x: 0, y: 0 });
  const [slidePeek, setSlidePeek] = useState<{ idx: number; x: number; y: number } | null>(null);
  const hideSlidePeek = () => {
    if (peekTimerRef.current) { window.clearTimeout(peekTimerRef.current); peekTimerRef.current = null; }
    setSlidePeek(null);
  };
  const peekEnter = (i: number, e: React.MouseEvent) => {
    peekPosRef.current = { x: e.clientX, y: e.clientY };
    if (peekTimerRef.current) window.clearTimeout(peekTimerRef.current);
    peekTimerRef.current = window.setTimeout(() => {
      peekTimerRef.current = null;
      if (document.body.style.cursor !== 'grabbing') setSlidePeek({ idx: i, ...peekPosRef.current });
    }, 450);
  };
  const peekMove = (e: React.MouseEvent) => { peekPosRef.current = { x: e.clientX, y: e.clientY }; };
  const peekHandlers = (i: number) => ({
    onMouseEnter: (e: React.MouseEvent) => peekEnter(i, e),
    onMouseMove: peekMove,
    onMouseLeave: hideSlidePeek,
  });

  // ── Rename + colour label (the original file name stays on the slide; see Details) ──
  const [renamingIdx, setRenamingIdx] = useState<number | null>(null);
  const [detailsIdx, setDetailsIdx] = useState<number | null>(null);
  const patchSlideById = (id: string, patch: Partial<Slide>) =>
    setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: sh.slides.map(sl => (sl.id === id ? { ...sl, ...patch } : sl)) })));
  const renameSlide = (i: number, label: string) => {
    const sl = slides[i];
    if (!sl) return;
    const v = label.trim();
    if (v === (sl.label || '')) return;
    // Pin the file the slide came from before its label changes.
    const src = slideSourceFile(sl);
    patchSlideById(sl.id, {
      label: v || undefined,
      ...(src.fileName && !sl.fileName ? { fileName: src.fileName } : {}),
      ...(src.filePath && !sl.filePath ? { filePath: src.filePath } : {}),
    });
  };
  const colorSlide = (i: number, hex: string | undefined) => { const sl = slides[i]; if (sl) patchSlideById(sl.id, { color: hex }); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'F2') return;
      const tgt = e.target as HTMLElement | null;
      if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;
      if (selected >= 0 && selected < slides.length) { e.preventDefault(); setRenamingIdx(selected); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [selected, slides.length]);
  const nudgeSlide = (i: number, delta: -1 | 1) => { if (delta < 0 ? i > 0 : i < slides.length - 1) reorderSlide(i, delta < 0 ? i - 1 : i + 2); };
  const gripBar = (i: number, cls: string) => (
    <span className={`inline-flex items-center rounded bg-black/70 border border-white/25 text-white/85 text-[11px] leading-none select-none ${cls}`} onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
      <span role="button" title="Move earlier" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); nudgeSlide(i, -1); }} className="px-1.5 py-0.5 hover:bg-white/20 cursor-pointer">‹</span>
      <span role="button" title="Drag to move this slide" onMouseDown={e => startGripDrag(e, i)} className="px-1.5 py-0.5 border-x border-white/20 hover:bg-white/20 cursor-grab">⠿</span>
      <span role="button" title="Move later" onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); nudgeSlide(i, 1); }} className="px-1.5 py-0.5 hover:bg-white/20 cursor-pointer">›</span>
    </span>
  );

  /** A whole slide dragged out of the library (template, verse): fresh ids so the same one can be dropped twice. */
  const freshSlide = (raw: Slide): Slide => ({ ...raw, id: newId('slide'), layers: (raw.layers || []).map(l => ({ ...l, id: newId('ly') })) });
  /** A card-reorder ref left over from a drag that never reported its end must not swallow a library drop. */
  const dropIsSlideReorder = (e: React.DragEvent) => {
    if (draggingSlideRef.current !== null && !Array.from(e.dataTransfer.types).includes('application/x-ambo-slide')) draggingSlideRef.current = null;
    return draggingSlideRef.current !== null;
  };

  const [isDraggingOverDeck, setIsDraggingOverDeck] = useState(false);
  /** When the page itself last received OS files — the Windows shell's copy of the same drop is then ignored. */
  const webFileDropAt = useRef(0);

  const handleDropOnPresentationDeck = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOverDeck(false);
    setInsertAt(null);
    if (dropIsSlideReorder(e)) { const from = draggingSlideRef.current!; draggingSlideRef.current = null; reorderSlide(from, slides.length); return; } // card dropped past the last one: move to end
    // Fabula CG graphic → a new slide carrying it (overlay slot for keyed elements, slide slot for full pages).
    const cg = readCgDragData(e.dataTransfer);
    if (cg && cg.ref.graphicId === 'cg:live') {
      // The whole live CG program as a persistent overlay slide (what Fabula / TV Studio take shows on Stage outputs).
      const slide: Slide = { id: newId('slide'), label: 'Fabula CG · Live program', layers: [{ id: newId('ly_cglive'), slot: 'overlay', content: { kind: 'FABULA_CG_LIVE' } }] };
      setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: [...sh.slides, slide] })));
      setSelected(slides.length);
      return;
    }
    if (cg) {
      const slide: Slide = { id: newId('slide'), label: cg.name, layers: [{ id: newId('ly_cg'), slot: cg.category === 'full-page' || cg.category === 'opener' || cg.category === 'end-card' || cg.category === 'countdown' ? 'slide' : 'overlay', content: { kind: 'FABULA_GRAPHIC', ref: cg.ref, label: cg.name } }] };
      setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: [...sh.slides, slide] })));
      setSelected(slides.length);
      return;
    }
    try {
      const dataStr = e.dataTransfer.getData('application/json');
      if (dataStr) {
        const parsed = JSON.parse(dataStr);
        if (parsed.type === 'ambo-slide' && parsed.slide) {
          const s = freshSlide(parsed.slide);
          setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: [...sh.slides, s] })));
          setSelected(slides.length);
          return;
        }
        if (parsed.type === 'ambo-audio' && parsed.track) {
          handleCreateAudioSlide(parsed.track);
          return;
        }
        if (parsed.type === 'ambo-source' && parsed.source) {
          handleInsertMediaSlide(parsed.source);
          return;
        }
        if (parsed.type === 'ambo-folder' && Array.isArray(parsed.items)) {
          // A folder from the Media tab: every file becomes a slide, grouped by its subfolder.
          const newSlides = folderPayloadMedia(parsed).map(slideFromMedia).filter((x): x is Slide => !!x);
          if (newSlides.length > 0) {
            setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: [...sh.slides, ...newSlides] })));
            setSelected(slides.length);
          }
          return;
        }
      }
    } catch { /* not an in-app payload — treat as OS files */ }

    // OS files / folders. filesFromDataTransfer captures the handles synchronously, then awaits.
    webFileDropAt.current = Date.now();
    const pending = filesFromDataTransfer(e.dataTransfer);
    void (async () => {
      try {
        const media = await mediaFromFiles(await pending);
        const newSlides = media.map(slideFromMedia).filter((s): s is Slide => !!s);
        if (newSlides.length > 0) {
          setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: [...sh.slides, ...newSlides] })));
          setSelected(slides.length);
        }
      } catch (err: any) { showDropNote(`Drop failed: ${err?.message || 'could not read the files'}`); }
    })();
  };

  const handleDropOnSlide = (e: React.DragEvent, slideIndex: number) => {
    e.preventDefault();
    e.stopPropagation();
    setInsertAt(null);
    const targetSlide = slides[slideIndex];
    try {
      // Reordering one of our own cards.
      const from = dropIsSlideReorder(e) ? draggingSlideRef.current : null;
      if (from !== null) {
        draggingSlideRef.current = null;
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        reorderSlide(from, insertionIndexFor(slideIndex, e.clientX - rect.left, rect.width));
        return;
      }
      if (!targetSlide) return;

      // Fabula CG graphic dropped on a slide: it rides in the overlay slot (replacing a previous CG there).
      const cg = readCgDragData(e.dataTransfer);
      if (cg) {
        const layer: SlideLayer = cg.ref.graphicId === 'cg:live'
          ? { id: newId('ly_cglive'), slot: 'overlay', content: { kind: 'FABULA_CG_LIVE' } }
          : { id: newId('ly_cg'), slot: 'overlay', content: { kind: 'FABULA_GRAPHIC', ref: cg.ref, label: cg.name } };
        const nextLayers = [...targetSlide.layers.filter(l => !(l.slot === 'overlay' && (l.content.kind === 'FABULA_GRAPHIC' || l.content.kind === 'FABULA_CG_LIVE'))), layer];
        setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: sh.slides.map((sl, i) => (i === slideIndex ? { ...sl, layers: nextLayers } : sl)) })));
        return;
      }

      const dataStr = e.dataTransfer.getData('application/json');
      if (dataStr) {
        const parsed = JSON.parse(dataStr);
        if (parsed.type === 'ambo-slide' && parsed.slide) {
          insertSlidesAfter(slideIndex, [freshSlide(parsed.slide)]);
          setSelected(slideIndex + 1);
          return;
        }
        if (parsed.type === 'ambo-folder' && Array.isArray(parsed.items)) {
          const newSlides = folderPayloadMedia(parsed).map(slideFromMedia).filter((x): x is Slide => !!x);
          if (newSlides.length) insertSlidesAfter(slideIndex, newSlides);
          return;
        }
        if (parsed.type === 'ambo-audio' && parsed.track) {
          const track: AmboDJTrack = parsed.track;
          const audioLayer: SlideLayer = {
            id: newId('ly_audio'),
            slot: 'overlay',
            content: { kind: 'AUDIO', src: track.url || '', volume: 1.0 },
          };
          const newLayers = [...targetSlide.layers.filter(l => l.content.kind !== 'AUDIO'), audioLayer];
          const newActions = [
            ...(targetSlide.onEnter || []).filter(a => a.kind !== 'AUDIO_PLAY'),
            { kind: 'AUDIO_PLAY' as const, src: track.url || '', volume: 1.0 },
          ];
          handleUpdateSlide({ ...targetSlide, layers: newLayers, onEnter: newActions });
          setActiveDjTrack(track);
          return;
        }
        if (parsed.type === 'ambo-source' && parsed.source) {
          const item: AmboMediaSourceItem = parsed.source;
          // Audio / Lottie from the media library: apply to the slide (these used to be silently ignored).
          if (item.kind === 'AUDIO' || item.kind === 'LOTTIE') {
            const m = sourceToDropMedia(item);
            if (!m) return;
            const r = applyMediaToSlide(targetSlide, [m]);
            handleUpdateSlide(r.slide);
            if (item.kind === 'AUDIO') setActiveDjTrack({ id: `audio_${Date.now()}`, title: item.name, artist: 'Media Library', url: m.url, duration: 'Local' });
            return;
          }

          let bgContent: LayerContent;
          if (item.kind === 'LIVE') {
            bgContent = { kind: 'LIVE', inputId: item.inputId || item.id, label: item.name };
          } else if (item.kind === 'GENERATOR') {
            bgContent = { kind: 'GENERATOR', mode: item.mode || 'STUDIO_AURORA' };
          } else if (item.kind === 'SHADER') {
            bgContent = { kind: 'SHADER', src: item.src || item.mode || '' };
          } else if (item.kind === 'VIDEO') {
            bgContent = { kind: 'VIDEO', src: item.src || '', loop: true };
          } else if (item.kind === 'IMAGE') {
            bgContent = { kind: 'IMAGE', src: item.src || '' };
          } else {
            return;
          }

          const existingBg = targetSlide.layers.find(l => l.slot === 'background');
          let newLayers: SlideLayer[];
          if (existingBg) {
            newLayers = targetSlide.layers.map(l => l.slot === 'background' ? { ...l, content: bgContent } : l);
          } else {
            newLayers = [{ id: newId('ly_bg'), slot: 'background', content: bgContent }, ...targetSlide.layers];
          }

          handleUpdateSlide({ ...targetSlide, layers: newLayers });
          return;
        }
      }
    } catch { /* not an in-app payload — fall through to OS files */ }

    if (!targetSlide || !e.dataTransfer.types.includes('Files')) return;
    // OS files: first image/video = this card's background, audio = its cue, the REST become new slides after it.
    webFileDropAt.current = Date.now();
    const pending = filesFromDataTransfer(e.dataTransfer);
    void (async () => {
      try {
        const media = await mediaFromFiles(await pending);
        const r = applyMediaToSlide(targetSlide, media);
        handleUpdateSlide(r.slide);
        insertSlidesAfter(slideIndex, r.extra);
        const audio = media.find(m => m.kind === 'AUDIO');
        if (audio) setActiveDjTrack({ id: `audio_${Date.now()}`, title: audio.name.replace(/\.[^/.]+$/, ''), artist: 'Local Audio File', url: audio.url, duration: 'Local' });
      } catch (err: any) { showDropNote(`Drop failed: ${err?.message || 'could not read the files'}`); }
    })();
  };

  // Windows app: WebView2 never sees an Explorer/desktop drop — the native shell catches it and
  // posts NATIVE_FILES_DROPPED with localmedia.plajah URLs (real paths, so they survive a reload).
  // Each file becomes a new slide after the selected one, like a drop on the deck.
  const nativeDropRef = useRef<(files: NativeDroppedFile[]) => void>(() => {});
  nativeDropRef.current = (files: NativeDroppedFile[]) => {
    if (Date.now() - webFileDropAt.current < 3000) return;
    const media: DropMedia[] = sortByFolder(files.map(f => ({ name: f.name, kind: classifyFile(f.name), url: f.url, dir: nativeDropDir(f), path: f.fullPath || undefined })));
    const newSlides = media.map(slideFromMedia).filter((x): x is Slide => !!x);
    const skipped = media.filter(m => !m.kind || m.kind === 'DOC').map(m => m.name);
    if (skipped.length) showDropNote(`Skipped unsupported file${skipped.length > 1 ? 's' : ''}: ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? '...' : ''}.`);
    if (newSlides.length === 0) return;
    const at = slides.length === 0 ? -1 : Math.min(selected, slides.length - 1);
    insertSlidesAfter(at, newSlides);
    setSelected(at + 1);
  };
  useEffect(() => {
    if (!isWindowsApp()) return;
    return onNativeMessage(msg => {
      if (msg.type !== 'NATIVE_FILES_DROPPED' || !msg.files?.length) return;
      // Dropped over the Media tab: the library links it as a folder instead (see AmboTabbedLibrary).
      const at = typeof msg.x === 'number' && typeof msg.y === 'number' ? document.elementFromPoint(msg.x, msg.y) : null;
      if (at?.closest('[data-ambo-media-drop]')) return;
      nativeDropRef.current(msg.files);
    });
  }, []);

  // Drop media on the service-plan list: each file / library item becomes a plan entry.
  const handleDropOnPlaylist = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    let payload: DropMedia[] = [];
    try {
      const dataStr = e.dataTransfer.getData('application/json');
      if (dataStr) payload = mediaFromPayload(JSON.parse(dataStr));
    } catch { /* ignore */ }
    const pending = payload.length === 0 && e.dataTransfer.types.includes('Files') ? filesFromDataTransfer(e.dataTransfer) : null;
    if (pending) webFileDropAt.current = Date.now();
    void (async () => {
      try {
        const media = pending ? await mediaFromFiles(await pending) : payload;
        const items = media.map(playlistItemFromMedia).filter((p): p is PlaylistItem => !!p);
        if (items.length === 0) return;
        setPlaylist(prev => [...prev, ...items]);
        setLibrary(prev => [...items.map(i => i.show), ...prev]);
        setActiveShowId(items[0].show.id);
      } catch (err: any) { showDropNote(`Drop failed: ${err?.message || 'could not read the files'}`); }
    })();
  };

  /** Send a slide immediately to the Preview monitor with full parity */
  const cueSlideToPreview = (s: Slide, idx?: number) => {
    const slideIdx = idx ?? slides.findIndex(item => item.id === s.id);
    if (slideIdx >= 0) setSelected(slideIdx);
    setPreviewClearingMask(prev => (prev.size === 0 ? prev : new Set())); // fresh cue restores cleared layers
    setPreviewBackgroundOverride(null);
    setPreviewScriptureOverride(null);
    setCuedPreviewSourceId(s.id);

    const audioLayer = s.layers.find(l => l.content.kind === 'AUDIO');
    const audioAction = s.onEnter?.find(a => a.kind === 'AUDIO_PLAY');
    const isSameAudio = activeDjTrack && (
      (audioLayer && audioLayer.content.kind === 'AUDIO' && activeDjTrack.url && activeDjTrack.url === audioLayer.content.src) ||
      (audioAction && audioAction.kind === 'AUDIO_PLAY' && activeDjTrack.url && activeDjTrack.url === audioAction.src) ||
      activeDjTrack.id === `audio_${s.id}`
    );

    if (!isSameAudio) {
      if (audioLayer && audioLayer.content.kind === 'AUDIO') {
        setActiveDjTrack({
          id: `audio_${s.id}`,
          title: s.label || 'Audio Track',
          url: audioLayer.content.src,
        });
        setIsDjCuedInPreview(true);
        setIsDjLiveOnProgram(false);
      } else if (audioAction && audioAction.kind === 'AUDIO_PLAY') {
        setActiveDjTrack({
          id: `audio_${s.id}`,
          title: s.label || 'Audio Track',
          url: audioAction.src,
        });
        setIsDjCuedInPreview(true);
        setIsDjLiveOnProgram(false);
      }
    } else {
      setIsDjCuedInPreview(true);
    }
  };

  const selectSlide = (idx: number) => {
    const targetSlide = slides[idx];
    if (targetSlide) {
      cueSlideToPreview(targetSlide, idx);
    } else {
      setSelected(idx);
    }
  };

  const cueScriptureToPreview = (cue: ScriptureCue) => {
    autoCueToken.current++; // an operator's own cue always beats a pending auto-cue
    setPreviewScriptureOverride(cue);
    setPreviewClearingMask(prev => {
      const next = new Set(prev);
      next.delete('scripture');
      return next;
    });
  };

  // ── Persistent Layout Sizing & Splitters ──
  const [bottomHeight, setBottomHeight] = useState<number>(() => {
    try {
      const v = localStorage.getItem('ambo_layout_bottom_height');
      return v ? Math.max(160, Math.min(600, Number(v))) : 280;
    } catch {
      return 280;
    }
  });

  const [multiviewHeight, setMultiviewHeight] = useState<number>(() => {
    try {
      const v = localStorage.getItem('ambo_layout_multiview_height');
      return v ? Math.max(110, Math.min(360, Number(v))) : 160;
    } catch {
      return 160;
    }
  });

  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const v = localStorage.getItem('ambo_layout_right_width');
      return v ? Math.max(240, Math.min(560, Number(v))) : 300;
    } catch {
      return 300;
    }
  });

  const [multiviewCollapsed, setMultiviewCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ambo_layout_multiview_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const [libraryCollapsed, setLibraryCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ambo_layout_library_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const [activeLibraryTab, setActiveLibraryTab] = useState<AmboLibraryTab>(() => {
    try {
      const v = localStorage.getItem('ambo_layout_active_tab');
      return (v as AmboLibraryTab) || 'scripture';
    } catch {
      return 'scripture';
    }
  });

  // ── Active Transitions & Timing ──

  const [activeTransition, setActiveTransition] = useState<string>(() => {
    try {
      return localStorage.getItem('ambo_active_transition') || 'Cross Dissolve';
    } catch {
      return 'Cross Dissolve';
    }
  });

  const [transitionDurationSec, setTransitionDurationSec] = useState<number>(() => {
    try {
      const v = localStorage.getItem('ambo_transition_duration');
      return v ? Number(v) : 0.8;
    } catch {
      return 0.8;
    }
  });

  const handleSelectTransition = (tx: string) => {
    setActiveTransition(tx);
    try { localStorage.setItem('ambo_active_transition', tx); } catch {}
  };

  const handleChangeTransitionDuration = (sec: number) => {
    setTransitionDurationSec(sec);
    try { localStorage.setItem('ambo_transition_duration', String(sec)); } catch {}
  };

  const updateBottomHeight = (h: number) => {
    const clamped = Math.max(160, Math.min(600, h));
    setBottomHeight(clamped);
    try { localStorage.setItem('ambo_layout_bottom_height', String(clamped)); } catch {}
  };

  const updateMultiviewHeight = (h: number) => {
    const clamped = Math.max(110, Math.min(360, h));
    setMultiviewHeight(clamped);
    try { localStorage.setItem('ambo_layout_multiview_height', String(clamped)); } catch {}
  };

  const updateRightWidth = (w: number) => {
    const clamped = Math.max(240, Math.min(560, w));
    setRightWidth(clamped);
    try { localStorage.setItem('ambo_layout_right_width', String(clamped)); } catch {}
  };

  const toggleMultiviewCollapsed = () => {
    setMultiviewCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('ambo_layout_multiview_collapsed', String(next)); } catch {}
      return next;
    });
  };

  const toggleLibraryCollapsed = () => {
    setLibraryCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('ambo_layout_library_collapsed', String(next)); } catch {}
      return next;
    });
  };

  const handleSelectLibraryTab = (tab: AmboLibraryTab) => {
    setActiveLibraryTab(tab);
    try { localStorage.setItem('ambo_layout_active_tab', tab); } catch {}
  };

  // ── ProPresenter Master Layer Clear Handlers ──
  const clearAll = () => {
    setLive({});
    setLiveSlideId(null);
    setLiveSlideObj(null);
    setActiveDjTrack(null);
    setIsDjLiveOnProgram(false);
    setIsDjCuedInPreview(false);
  };
  // ── Announcements row (department / guest uploads → services/ambo/stageInbox.ts) ──
  const announcementSlideIds = useRef<Record<string, string>>({});
  const announcementSlide = ({ item, url }: AnnouncementMedia): Slide | null => {
    const s = slideFromMedia({ name: item.fileName, kind: item.kind === 'image' ? 'IMAGE' : 'VIDEO', url });
    if (!s) return null;
    // Announcement videos play once (they are a moment, not a loop) unless the note says otherwise.
    const layers = s.layers.map(l => (l.content.kind === 'VIDEO' ? { ...l, content: { ...l.content, loop: false } } : l));
    return { ...s, label: item.title, group: `Announcements · ${item.sourceName}`, groupColor: '#FF8C00', layers };
  };
  const takeAnnouncement = (m: AnnouncementMedia) => {
    const s = announcementSlide(m);
    if (!s) return;
    announcementSlideIds.current[m.item.id] = s.id;
    take(s);
  };
  const stopAnnouncement = (m: AnnouncementMedia) => {
    const sid = announcementSlideIds.current[m.item.id];
    if (sid && liveSlideId === sid) { clearBackground(); setLiveSlideId(null); setLiveSlideObj(null); }
  };
  const addAnnouncementToShow = (m: AnnouncementMedia) => {
    const s = announcementSlide(m);
    if (!s) return;
    setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: [...sh.slides, s] })));
    setSelected(slides.length);
  };
  const sendAnnouncementAudio = ({ item, url }: AnnouncementMedia, autoplay: boolean) => {
    setActiveDjTrack({ id: `ann_${item.id}`, title: item.title, artist: `${item.sourceName} · ${item.uploaderName}`, url, duration: 'Upload', category: 'Announcement' });
    if (autoplay) setTimeout(() => audioBus.play(), 150);
  };
  const stopAnnouncementAudio = ({ item }: AnnouncementMedia) => {
    const cur = audioBus.state.queue[audioBus.state.index];
    if (cur?.id === `ann_${item.id}`) audioBus.pause();
  };

  const clearSlide = () => {
    setLive(prev => clearLayer(prev, 'slide'));
    setLiveSlideId(null);
    setLiveSlideObj(null);
  };
  const clearBackground = () => setLive(prev => clearLayer(prev, 'background'));
  const clearProps = () => setLive(prev => clearLayer(prev, 'prop'));
  const clearScripture = () => setLive(prev => clearLayer(prev, 'scripture'));
  const clearAudio = () => {
    setActiveDjTrack(null);
    setIsDjLiveOnProgram(false);
    setIsDjCuedInPreview(false);
    setLive(prev => {
      const next = clearLayer(prev, 'overlay');
      return clearLayer(next, 'audio' as any);
    });
  };

  // ── Preview Parity Clear Handlers ──
  const clearPreviewAll = () => {
    setPreviewClearingMask(new Set(LAYER_ORDER));
    setPreviewBackgroundOverride(null);
    setPreviewScriptureOverride(null);
    setIsDjCuedInPreview(false);
  };
  const clearPreviewSlide = () => {
    setPreviewClearingMask(prev => {
      const next = new Set(prev);
      next.add('slide');
      return next;
    });
  };
  const clearPreviewBackground = () => {
    setPreviewBackgroundOverride(null);
    setPreviewClearingMask(prev => {
      const next = new Set(prev);
      next.add('background');
      return next;
    });
  };
  const clearPreviewProps = () => {
    setPreviewClearingMask(prev => {
      const next = new Set(prev);
      next.add('prop');
      return next;
    });
  };
  const clearPreviewScripture = () => {
    setPreviewScriptureOverride(null);
    setPreviewClearingMask(prev => {
      const next = new Set(prev);
      next.add('scripture');
      return next;
    });
  };
  const clearPreviewAudio = () => {
    setIsDjCuedInPreview(false);
  };

  // ── Per-Auxiliary Bus Clearing Handlers ──
  const handleClearBusSlot = (busId: string, slot: LayerSlot) => {
    if (busId === 'PROGRAM') {
      if (slot === 'slide') clearSlide();
      else if (slot === 'background') clearBackground();
      else if (slot === 'prop') clearProps();
      else if (slot === 'scripture') clearScripture();
      else setLive(prev => clearLayer(prev, slot));
    } else if (busId === 'PREVIEW') {
      if (slot === 'slide') clearPreviewSlide();
      else if (slot === 'background') clearPreviewBackground();
      else if (slot === 'prop') clearPreviewProps();
      else if (slot === 'scripture') clearPreviewScripture();
    } else {
      routerRef.current?.clearBusLayer(busId, slot);
      setOutputs(prev => prev.map(o => o.id === busId ? { ...o, clearedSlots: [...(routerRef.current?.getBusClearedSlots(busId) || [])] } : o));
    }
  };

  const handleClearBusAll = (busId: string) => {
    if (busId === 'PROGRAM') {
      clearAll();
    } else if (busId === 'PREVIEW') {
      clearPreviewAll();
    } else {
      routerRef.current?.clearBusAll(busId);
      setOutputs(prev => prev.map(o => o.id === busId ? { ...o, clearedSlots: [...(routerRef.current?.getBusClearedSlots(busId) || [])] } : o));
    }
  };

  const handleResetBus = (busId: string) => {
    if (busId === 'PREVIEW') {
      setPreviewClearingMask(new Set());
    } else if (busId !== 'PROGRAM') {
      routerRef.current?.resetBusClearing(busId);
      setOutputs(prev => prev.map(o => o.id === busId ? { ...o, clearedSlots: [] } : o));
    }
  };

  // ── Presentation & Playlist Creation Handlers ──
  const handleCreateShow = (newShow: Show) => {
    setLibrary(prev => [newShow, ...prev]);
    setActiveShowId(newShow.id);
  };

  const handleCreatePlaylistItem = (item: PlaylistItem) => {
    setPlaylist(prev => [...prev, item]);
    setLibrary(prev => [item.show, ...prev]);
    setActiveShowId(item.show.id);
  };

  // Splitter drag handles
  const isResizingMultiviewRef = useRef(false);
  const isResizingBottomRef = useRef(false);
  const isResizingRightRef = useRef(false);
  const dragStartYRef = useRef(0);
  const dragStartHeightRef = useRef(0);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (isResizingMultiviewRef.current) {
        const delta = e.clientY - dragStartYRef.current;
        const dockOffset = libraryCollapsed ? 32 : bottomHeight;
        const maxH = window.innerHeight - 200 - dockOffset;
        const newH = Math.max(110, Math.min(maxH, dragStartHeightRef.current + delta));
        setMultiviewHeight(newH);
      }
      if (isResizingBottomRef.current) {
        const newH = Math.max(160, Math.min(600, window.innerHeight - e.clientY));
        setBottomHeight(newH);
      }
      if (isResizingRightRef.current) {
        const newW = Math.max(260, Math.min(600, window.innerWidth - e.clientX));
        setRightWidth(newW);
      }
    };
    const onMouseUp = () => {
      if (isResizingMultiviewRef.current) {
        isResizingMultiviewRef.current = false;
        try { localStorage.setItem('ambo_layout_multiview_height', String(multiviewHeight)); } catch {}
      }
      if (isResizingBottomRef.current) {
        isResizingBottomRef.current = false;
        try { localStorage.setItem('ambo_layout_bottom_height', String(bottomHeight)); } catch {}
      }
      if (isResizingRightRef.current) {
        isResizingRightRef.current = false;
        try { localStorage.setItem('ambo_layout_right_width', String(rightWidth)); } catch {}
      }
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [bottomHeight, multiviewHeight, rightWidth, libraryCollapsed]);

  const startMultiviewResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingMultiviewRef.current = true;
    dragStartYRef.current = e.clientY;
    dragStartHeightRef.current = multiviewHeight;
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';
  };

  const startBottomResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingBottomRef.current = true;
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';
  };

  const startRightResize = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRightRef.current = true;
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
  };

  const handleInsertScriptureSlide = (newSlide: Slide) => {
    setLibrary(libs => libs.map(sh => {
      if (sh.id !== activeShow.id) return sh;
      const next = [...sh.slides];
      const insertAt = selected >= 0 ? selected + 1 : next.length;
      next.splice(insertAt, 0, newSlide);
      return { ...sh, slides: next };
    }));
    setSelected(prev => (prev >= 0 ? prev + 1 : 0));
  };

  useEffect(() => {
    const t = setInterval(() => {
      elapsedRef.current += 1;
      const timers = { elapsed: elapsedRef.current };
      masterBusRendererRef.current?.setOptions({ timers });
      routerRef.current?.sendTimers(timers);
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const previewSlide = slides[Math.min(selected, slides.length - 1)];
  const previewStack = useMemo(() => {
    let base = previewSlide ? applySlide(live, previewSlide, Date.now()) : { ...live };
    if (previewBackgroundOverride) {
      base = {
        ...base,
        background: {
          id: newId('preview_bg'),
          slot: 'background',
          content: previewBackgroundOverride,
          since: Date.now(),
        },
      };
    }
    if (previewScriptureOverride) {
      base = {
        ...base,
        scripture: {
          content: {
            kind: 'SCRIPTURE',
            refId: previewScriptureOverride.refId,
            translation: previewScriptureOverride.translation,
            lines: previewScriptureOverride.lines,
            reference: previewScriptureOverride.reference,
          },
          since: Date.now(),
        },
      };
    }

    if (previewClearingMask.size > 0) {
      const filtered: LiveStack = {};
      for (const slot of LAYER_ORDER) {
        if (!previewClearingMask.has(slot) && base[slot]) {
          filtered[slot] = base[slot];
        }
      }
      return filtered;
    }
    return base;
  }, [live, previewSlide, previewBackgroundOverride, previewScriptureOverride, previewClearingMask]);

  // Load what may be taken next, here and in every output window, so a take only has to show it:
  // the cue in Preview first, then the slide after it, then the slide after the one on air.
  const cueStacks = useMemo(() => {
    const at = slides.findIndex(x => x.id === liveSlideId);
    const after = [slides[selected + 1], at >= 0 ? slides[at + 1] : undefined];
    return [previewStack, ...after.filter((s, i): s is Slide => !!s && after.indexOf(s) === i).map(s => applySlide({}, s, 0))];
  }, [previewStack, slides, selected, liveSlideId]);
  const showMedia = useMemo(() => {
    const images = new Set<string>(), modes = new Set<string>();
    for (const sl of slides) for (const ly of sl.layers || []) {
      const c = ly.content;
      if (c.kind === 'IMAGE' && c.src && !c.src.startsWith('data:') && images.size < 24) images.add(c.src);
      else if (c.kind === 'GENERATOR') modes.add(c.mode);
    }
    return { images: [...images], modes: [...modes] };
  }, [slides]);
  useEffect(() => {
    // Let a burst of edits or arrow keys settle; the take itself never waits for this.
    const t = setTimeout(() => {
      prerollCue(cueStacks, effectiveLiveStackRef.current, masterBusSize);
      prerollImages(showMedia.images);
      routerRef.current?.cue({ stacks: cueStacks, ...showMedia });
    }, 80);
    return () => clearTimeout(t);
  }, [cueStacks, showMedia, masterBusSize, openWindowCount]);

  // Program wins; otherwise the clip cued in Preview. Looks in EVERY slot and inside
  // video slide templates, so slide videos and Reello/Taleo/Chora clips are all controllable.
  const programVideo = videoOfStack(effectiveLiveStack);
  const previewVideo = videoOfStack(previewStack);
  const isVideoLiveOnProgram = !!programVideo;
  const isVideoCuedInPreview = !!previewVideo;
  const activeVideoContent = (programVideo ?? previewVideo) as Extract<LayerContent, { kind: 'VIDEO' }> | null;

  const activeVideoLabel = isVideoLiveOnProgram
    ? (liveSlideObj?.label || 'Program Video')
    : (previewSlide?.label || 'Preview Video');

  // ── Change a slide's template / theme / scripture look ──
  /** Replace slides in the active show; any slide that is on air is patched live (only the layers that changed). */
  const updateSlides = (fn: (s: Slide) => Slide) => {
    setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: sh.slides.map(fn) })));
    const orig = liveSlideObj;
    const patched = orig ? fn(orig) : null;
    if (orig && patched && patched !== orig) {
      const changed = patched.layers.filter((ly, i) => ly !== orig.layers[i]);
      if (changed.length) setLive(prev => applySlide(prev, { ...patched, layers: changed }, Date.now()));
      setLiveSlideObj(patched);
    }
  };
  const updateSlide = (id: string, fn: (s: Slide) => Slide) => updateSlides(sl => (sl.id === id ? fn(sl) : sl));
  const templateLayerIdx = (sl: Slide) => sl.layers.findIndex(l => l.content.kind === 'TELA_TEMPLATE');
  const slideTexts = (sl: Slide): string[] => sl.layers.flatMap(l => (l.content.kind === 'TEXT' ? l.content.blocks.map(b => b.text) : []));

  const changeSlideTemplate = (index: number, templateId: string, themeId: string) => {
    const tpl = templateById(templateId); const target = slides[index];
    if (!tpl || !target) return;
    updateSlide(target.id, sl => {
      const i = templateLayerIdx(sl);
      const th = themeById(themeId);
      if (i >= 0) {
        const cur = sl.layers[i].content as TemplateContent;
        const oldTpl = templateById(cur.templateId);
        let next = retemplate(cur, templateId);
        if (themeId && next.theme !== themeId) next = rethemed(next, themeId);
        const layers = sl.layers.map((ly, k) => (k === i ? { ...ly, name: `${tpl.name} (${th.name})`, content: next } : ly));
        const regroup = oldTpl && sl.group === oldTpl.category;
        const relabel = oldTpl && (sl.label || '').startsWith(oldTpl.name);
        const thumb = renderTemplateThumbSync(templateId, themeId, next.fields);
        return { ...sl, layers, thumb: thumb || sl.thumb, label: relabel ? slideLabelFor(tpl, next.fields) : sl.label, ...(regroup ? { group: tpl.category } : {}) };
      }
      // A plain text slide becomes a template slide; its words fill the new template.
      const fields = fieldsFromText(slideTexts(sl), templateId);
      const layer = { id: newId('ly_tpl'), slot: 'slide' as const, name: `${tpl.name} (${th.name})`, content: { kind: 'TELA_TEMPLATE' as const, templateId, fields, theme: themeId } };
      const at = sl.layers.findIndex(l => l.content.kind === 'TEXT');
      const layers = at >= 0 ? sl.layers.map((ly, k) => (k === at ? layer : ly)).filter((ly, k) => !(k !== at && ly.content.kind === 'TEXT')) : [...sl.layers, layer];
      const thumb = renderTemplateThumbSync(templateId, themeId, fields);
      return { ...sl, layers, thumb: thumb || sl.thumb };
    });

    const isLyricOrAudio = templateId.startsWith('audio-') || templateId === 'song-title' || tpl.category === 'Audio' || tpl.category === 'Worship';
    if (isLyricOrAudio) {
      const busPlaying = Boolean(busSnap?.playing ?? (typeof audioBus !== 'undefined' ? audioBus.state.playing : false));
      const curTrack = busSnap?.queue[busSnap.index];
      if (busPlaying && curTrack && lyricsFor(curTrack).length > 0) {
        setLyricsProgram({ wantLive: true, source: 'bus' });
      }
    }
  };
  const changeSlideTheme = (index: number, themeId: string) => {
    const target = slides[index]; if (!target) return;
    updateSlide(target.id, sl => {
      const i = templateLayerIdx(sl); if (i < 0) return sl;
      const cur = sl.layers[i].content as TemplateContent;
      const next = rethemed(cur, themeId); if (next === cur) return sl;
      const tpl = templateById(cur.templateId);
      const thumb = renderTemplateThumbSync(cur.templateId, themeId, next.fields);
      return { ...sl, thumb: thumb || sl.thumb, layers: sl.layers.map((ly, k) => (k === i ? { ...ly, name: `${tpl?.name ?? 'Template'} (${themeById(themeId).name})`, content: next } : ly)) };
    });
  };
  const applyThemeToAllSlides = (themeId: string) => {
    updateSlides(sl => {
      const i = templateLayerIdx(sl); if (i < 0) return sl;
      const cur = sl.layers[i].content as TemplateContent;
      const next = rethemed(cur, themeId); if (next === cur) return sl;
      const tpl = templateById(cur.templateId);
      const thumb = renderTemplateThumbSync(cur.templateId, themeId, next.fields);
      return { ...sl, thumb: thumb || sl.thumb, layers: sl.layers.map((ly, k) => (k === i ? { ...ly, name: `${tpl?.name ?? 'Template'} (${themeById(themeId).name})`, content: next } : ly)) };
    });
  };
  /** A saved template (mine / shared / community) lends its template, theme and palette; the slide keeps its words. */
  const applySavedToSlide = (index: number, saved: SavedTemplate) => {
    const target = slides[index]; const base = saved.baseTemplateId && templateById(saved.baseTemplateId);
    if (!target || !base) return;
    const th = themeById(saved.theme);
    updateSlide(target.id, sl => {
      const i = templateLayerIdx(sl);
      const cur: TemplateContent | null = i >= 0 ? (sl.layers[i].content as TemplateContent) : null;
      const carried = cur ? mapFieldsToTemplate(cur.templateId, cur.fields || {}, base.id) : fieldsFromText(slideTexts(sl), base.id);
      const fields: Record<string, string> = { ...carried };
      delete fields.__theme;
      const ov = slideFieldsFor(saved);
      if (ov.__theme) fields.__theme = ov.__theme;
      if (ov.__ground) fields.__ground = ov.__ground;
      const content: TemplateContent = { ...(cur ?? {}), kind: 'TELA_TEMPLATE', templateId: base.id, theme: th.id, fields };
      const layer = { id: i >= 0 ? sl.layers[i].id : newId('ly_tpl'), slot: 'slide' as const, name: `${saved.name} (${th.name})`, content };
      const thumb = saved.thumb || renderTemplateThumbSync(base.id, th.id, fields);
      if (i >= 0) return { ...sl, thumb: thumb || sl.thumb, layers: sl.layers.map((ly, k) => (k === i ? { ...ly, name: layer.name, content } : ly)) };
      const at = sl.layers.findIndex(l => l.content.kind === 'TEXT');
      return { ...sl, thumb: thumb || sl.thumb, layers: at >= 0 ? sl.layers.map((ly, k) => (k === at ? layer : ly)) : [...sl.layers, layer] };
    });
    void noteTemplateUse(saved);
  };
  /** One scripture slide's own look (null = follow the default look again). */
  const changeSlideScriptureLook = (index: number, layoutId: string | null) => {
    const target = slides[index]; if (!target) return;
    updateSlide(target.id, sl => ({
      ...sl,
      layers: sl.layers.map(ly => {
        if (ly.content.kind !== 'SCRIPTURE') return ly;
        const c: any = { ...ly.content };
        if (layoutId) c.layoutId = layoutId; else delete c.layoutId;
        return { ...ly, content: c };
      }),
    }));
  };
  const slideKindOf = (sl: Slide | undefined): 'template' | 'scripture' | 'plain' =>
    !sl ? 'plain' : sl.layers.some(l => l.content.kind === 'TELA_TEMPLATE') ? 'template' : sl.layers.some(l => l.content.kind === 'SCRIPTURE') ? 'scripture' : 'plain';
  const openTplMenu = (index: number, anchor: MenuAnchor | null, fromToolbar = false) => {
    if (index < 0 || index >= slides.length) return;
    setSelected(index);
    setTplMenu({ index, anchor: anchor ?? { x: Math.max(12, window.innerWidth / 2 - 310), y: 110 }, fromToolbar });
  };

  // ── Auto-cue next: when a scripture goes to Program, the verse after it goes into Preview ──
  const autoCueNextAfter = (cue: { reference: string; translation?: string }) => {
    if (!getAutoCueNext()) return;
    const token = ++autoCueToken.current;
    void nextVerseCue(cue).then(next => {
      // Superseded by the operator's own cue, or switched off while we were looking it up.
      if (!next || token !== autoCueToken.current || !getAutoCueNext()) return;
      setPreviewScriptureOverride(next);
      setPreviewClearingMask(prev => { const m = new Set(prev); m.delete('scripture'); return m; });
    }).catch(() => { /* offline and not cached — nothing to cue */ });
  };

  const take = (s: Slide) => {
    // Ensure PROGRAM output exists and is enabled as the primary target
    const programOut = outputs.find(o => o.kind === 'PROGRAM');
    if (programOut && !programOut.enabled) {
      // Auto-enable PROGRAM output on take
      setOutputs(prev => prev.map(o => o.id === programOut.id ? { ...o, enabled: true } : o));
    }

    // When audio is already playing on DJ deck or bus, taking to Program should NEVER
    // restart or duplicate the song. Keep the visual layers while slaving the audio.
    const isAlreadyPlaying = Boolean(
      (busSnap?.deck?.track?.src && (busSnap.deck.playing || isDjPlaying)) ||
      (activeDjTrack?.src && isDjPlaying) ||
      (typeof audioBus !== 'undefined' && audioBus?.state?.deck?.track?.src && (audioBus.state.deck.playing || isDjPlaying))
    );

    const slideToApply: Slide = isAlreadyPlaying
      ? {
          ...s,
          layers: s.layers.filter(l => l.content.kind !== 'AUDIO'),
          onEnter: s.onEnter?.filter(a => a.kind !== 'AUDIO_PLAY' && a.kind !== 'AUDIO_RESTART'),
        }
      : s;

    setLive(prev => applySlide(prev, slideToApply, Date.now()));
    setLiveSlideId(s.id);
    setLiveSlideObj(s);
    setProgramTake(prev => ({ seq: (prev?.seq ?? 0) + 1, kind: activeTransition || 'Cross Dissolve', durationSec: transitionDurationSec }));
    setPreviewBackgroundOverride(null);

    // A scripture slide went live: cue the next scripture — the next scripture slide in the show, else the next verse.
    const scr = s.layers.find(l => l.content.kind === 'SCRIPTURE')?.content;
    if (scr && scr.kind === 'SCRIPTURE' && getAutoCueNext()) {
      const at = slides.findIndex(x => x.id === s.id);
      const following = at >= 0 ? slides[at + 1] : undefined;
      if (following && following.layers.some(l => l.content.kind === 'SCRIPTURE')) { autoCueToken.current++; cueSlideToPreview(following, at + 1); }
      else autoCueNextAfter({ reference: scr.reference ?? '', translation: scr.translation });
    }

    // Automatic lyric transcription feed when taking an audio/lyric slide
    const isLyricOrAudio = s.layers.some(l => {
      if (l.content.kind === 'LYRICS') return true;
      if (l.content.kind === 'TELA_TEMPLATE') {
        const t = (l.content as TemplateContent).templateId;
        return t.startsWith('audio-') || t === 'song-title' || templateById(t)?.category === 'Audio' || templateById(t)?.category === 'Worship';
      }
      return false;
    }) || s.group === 'Worship' || s.group === 'Audio';

    if (isLyricOrAudio) {
      setIsDjLiveOnProgram(true);
      setIsDjCuedInPreview(false);
      setDjVisualizerEnabled(true);
      const isBusPlaying = Boolean(busSnap?.playing ?? (typeof audioBus !== 'undefined' ? audioBus.state.playing : false));
      const curTrack = busSnap?.queue[busSnap.index];
      if (isBusPlaying && curTrack && lyricsFor(curTrack).length > 0) {
        setLyricsProgram({ wantLive: true, source: 'bus' });
      } else if (activeDjTrack && lyricsFor(activeDjTrack).length > 0) {
        setLyricsProgram({ wantLive: true, source: 'dj' });
      }
    }
  };

  // Scripture fires to the scripture LAYER — composites OVER the live slide.
  const fireScripture = (cue: ScriptureCue) => {
    const scriptureSlide: Slide = {
      id: newId('scr'),
      label: cue.reference,
      layers: [{
        id: newId('ly'),
        slot: 'scripture',
        content: { kind: 'SCRIPTURE', refId: cue.refId, translation: cue.translation, lines: cue.lines, reference: cue.reference },
      }],
    };
    setLive(prev => applySlide(prev, scriptureSlide, Date.now()));
    autoCueNextAfter(cue);
  };

  // ── Routines host: the real handlers the scheduler's steps run against ──
  const routineStepSlide = (delta: 1 | -1) => {
    const i = slides.findIndex(x => x.id === liveSlideId);
    const target = slides[Math.min(slides.length - 1, Math.max(0, (i < 0 ? (delta > 0 ? -1 : slides.length) : i) + delta))];
    if (target) take(target);
  };
  const routineHandlers = {
    takeSlide: ({ showId, slideId, index }: { showId?: string; slideId?: string; index?: number }) => {
      const show = showId ? library.find(x => x.id === showId) : undefined;
      if (showId && !show) throw new Error(`Show not found: ${showId}`);
      const pool = show ? show.slides : slides;
      const slide = slideId
        ? (pool.find(x => x.id === slideId) ?? library.flatMap(x => x.slides).find(x => x.id === slideId))
        : pool[index ?? 0];
      if (!slide) throw new Error('Slide not found');
      if (show && show.id !== activeShowId) setActiveShowId(show.id);
      take(slide);
    },
    cueFirstSong: ({ showId, take: goLive }: { showId?: string; take?: boolean }) => {
      const show = showId ? library.find(x => x.id === showId) : library.find(x => x.kind === 'SONG');
      if (!show || !show.slides.length) throw new Error('No song to queue');
      setActiveShowId(show.id);
      setSelected(0);
      if (goLive) take(show.slides[0]);
    },
    startVisualizer: ({ sourceId }: { sourceId: string }) => {
      const gen = ROUTINE_GENERATOR_ITEMS.find(g => g.id === sourceId || (g.content.kind === 'GENERATOR' && g.content.mode === sourceId));
      if (gen && gen.content.kind === 'GENERATOR') handleProgramSource({ id: gen.id, name: gen.name, kind: 'GENERATOR', mode: gen.content.mode });
      else handleProgramSource({ id: sourceId, name: sourceId, kind: 'SHADER', mode: sourceId, src: sourceId });
    },
    clearLayers: ({ slot }: { slot: string }) => {
      if (slot === 'all') clearAll();
      else if (slot === 'slide') clearSlide();
      else setLive(prev => clearLayer(prev, slot as any));
    },
    startCountdown: ({ showId }: { showId?: string }) => { if (showId) routineHandlersRef.current?.takeSlide({ showId, index: 0 }); },
    hideProp: () => clearProps(),
    resolvePlaylist: async ({ playlistId, name }: { playlistId?: string; name?: string }) => {
      const lists: any[] = (await (fetchRoutinePlaylists as any)().catch(() => [])) || [];
      const want = (name || '').trim().toLowerCase();
      const pl = lists.find(l => (playlistId && l.id === playlistId) || (want && (l.title || l.name || '').toLowerCase() === want));
      return (pl?.tracks ?? []).filter((t: any) => t?.url).map((t: any) => ({ id: t.id, title: t.title, artist: t.artist, url: t.url, duration: t.duration, coverImage: t.coverImage || pl.coverImage, source: 'chora' as const }));
    },
  };
  const routineHandlersRef = useRef(routineHandlers);
  routineHandlersRef.current = routineHandlers;
  // Keep the header on screen. Focus, drag-select and scrollIntoView can scroll an overflow:hidden
  // ancestor (or the document) and strand the top bar above the window; nothing here should ever scroll.
  const amboRootRef = useRef<HTMLDivElement>(null);
  // Tell the theme engine this is Stage so its --st-* tokens (light / pastel glass) apply.
  useEffect(() => { document.body.dataset.pjApp = 'stage'; return () => { if (document.body.dataset.pjApp === 'stage') delete document.body.dataset.pjApp; }; }, []);
  useEffect(() => {
    const root = amboRootRef.current;
    const reset = () => {
      if (root && root.scrollTop) root.scrollTop = 0;
      const se = document.scrollingElement;
      if (se && se.scrollTop) se.scrollTop = 0;
      if (window.scrollY) window.scrollTo(0, 0);
    };
    reset();
    root?.addEventListener('scroll', reset, { passive: true });
    window.addEventListener('scroll', reset, { passive: true });
    window.addEventListener('resize', reset);
    return () => { root?.removeEventListener('scroll', reset); window.removeEventListener('scroll', reset); window.removeEventListener('resize', reset); };
  }, []);

  // Transport-bar changes (loop / volume / mute) are written back, so the next take and any re-render
  // keep what the operator set instead of reverting to the clip's original settings.
  const patchVideoContent = (src: string, patch: Record<string, unknown>) => {
    const apply = (c: any) => (c && c.kind === 'VIDEO' && c.src === src ? { ...c, ...patch } : c);
    setLive(prev => {
      let changed = false;
      const next: any = { ...prev };
      for (const slot of Object.keys(prev) as LayerSlot[]) {
        const l: any = (prev as any)[slot];
        if (l && l.content?.kind === 'VIDEO' && l.content.src === src) { next[slot] = { ...l, content: apply(l.content) }; changed = true; }
      }
      return changed ? next : prev;
    });
    setLibrary(libs => libs.map(sh => sh.id !== activeShow.id ? sh : {
      ...sh,
      slides: sh.slides.map(sl => sl.id !== liveSlideId ? sl : { ...sl, layers: sl.layers.map(ly => ({ ...ly, content: apply(ly.content) })) }),
    }));
  };

  // Auto scripture (speech → verse) delivers through the same paths as the operator's hands.
  // Heard giving intent ("tithes and offerings") brings up the show's own Giving slide; with
  // none in the show a Giving template slide is added — and only ever cued, since its
  // placeholder link and QR must not go straight to the wall.
  const isGivingSlide = (sl: Slide) =>
    sl.group === 'Giving'
    || sl.layers.some(l => l.content.kind === 'TELA_TEMPLATE' && templateById((l.content as TemplateContent).templateId)?.category === 'Giving')
    || /\b(?:giving|offering|offertory|tithes?|generosity)\b/i.test(sl.label || '');
  const fireGivingGraphic = (delivery: 'auto' | 'cue'): 'auto' | 'cue' | null => {
    const at = slides.findIndex(isGivingSlide);
    if (at >= 0) {
      if (delivery === 'auto') take(slides[at]); else cueSlideToPreview(slides[at], at);
      return delivery;
    }
    const tpl = templateById('giving');
    if (!tpl) return null;
    const used = slides.flatMap(s => s.layers).find(l => l.content.kind === 'TELA_TEMPLATE')?.content as TemplateContent | undefined;
    const th = themeById(used?.theme);
    const fields = defaultFields(tpl);
    const slide: Slide = {
      id: newId('slide'), label: slideLabelFor(tpl, fields), group: tpl.category,
      layers: [{ id: newId('ly_tpl'), slot: 'slide', name: `${tpl.name} (${th.name})`, content: { kind: 'TELA_TEMPLATE', templateId: tpl.id, fields, theme: th.id } }],
    };
    setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: [...sh.slides, slide] })));
    cueSlideToPreview(slide, slides.length);
    return 'cue';
  };
  const autoScriptureActions = useRef({ fire: fireScripture, cue: cueScriptureToPreview, clear: clearScripture, giving: fireGivingGraphic });
  autoScriptureActions.current = { fire: fireScripture, cue: cueScriptureToPreview, clear: clearScripture, giving: fireGivingGraphic };
  useEffect(() => {
    setAutoScriptureSink({
      fire: c => autoScriptureActions.current.fire(c),
      cue: c => autoScriptureActions.current.cue(c),
      clear: () => autoScriptureActions.current.clear(),
      giving: d => autoScriptureActions.current.giving(d),
    });
    return () => setAutoScriptureSink(null);
  }, []);
  // TAKE sends exactly what the Preview monitor shows: the cued slide (unless it is already on air and only an
  // overlay was cued), a background swapped in Preview, layers cleared in Preview, and a cued scripture on top.
  const takeSelected = () => {
    const bg = previewBackgroundOverride;
    const scr = previewScriptureOverride;
    const cleared = Array.from(previewClearingMask);
    const onlyOverlayCued = !!(scr || bg || cleared.length) && previewSlide?.id === liveSlideId;
    if (previewSlide && !onlyOverlayCued) take(previewSlide);
    else if (bg || cleared.length) setProgramTake(prev => ({ seq: (prev?.seq ?? 0) + 1, kind: activeTransition || 'Cross Dissolve', durationSec: transitionDurationSec }));
    if (bg) {
      setLive(prev => ({ ...prev, background: { content: bg, since: Date.now() } }));
      setPreviewBackgroundOverride(null);
    }
    if (cleared.length) setLive(prev => { const n = { ...prev }; for (const slot of cleared) delete n[slot]; return n; });
    if (scr) fireScripture(scr);
  };

  // ── LoopDeck Advance & Watch Folder Handlers ──
  const handleLoopDeckAdvance = React.useCallback(() => {
    if (!slides || slides.length === 0) return;
    const nextPick = getNextLoopDeckSlide(slides, liveSlideId, loopDeckMode);
    if (nextPick) {
      take(nextPick.slide);
      setCurrentSlideLoops(1);
    }
  }, [slides, liveSlideId, loopDeckMode]);

  // Video loop event listener from LayerSources & DOM video
  useEffect(() => {
    if (!isLoopDeckActive || !liveSlideId) return;

    const onVideoLoop = () => {
      setCurrentSlideLoops(prev => {
        const next = prev + 1;
        if (next > loopDeckCount) {
          handleLoopDeckAdvance();
          return 1;
        }
        return next;
      });
    };

    window.addEventListener('ambo:video-loop', onVideoLoop);
    return () => window.removeEventListener('ambo:video-loop', onVideoLoop);
  }, [isLoopDeckActive, liveSlideId, loopDeckCount, handleLoopDeckAdvance]);

  // Non-video slide loop duration timer
  useEffect(() => {
    if (!isLoopDeckActive || !liveSlideObj) return;
    const hasVideo = liveSlideObj.layers.some(ly => ly.content.kind === 'VIDEO');
    if (hasVideo) return; // Video uses frame-accurate video loop events

    const secPerLoop = liveSlideObj.advanceAfterSec || 5;
    const timer = setInterval(() => {
      setCurrentSlideLoops(prev => {
        const next = prev + 1;
        if (next > loopDeckCount) {
          handleLoopDeckAdvance();
          return 1;
        }
        return next;
      });
    }, secPerLoop * 1000);

    return () => clearInterval(timer);
  }, [isLoopDeckActive, liveSlideObj, loopDeckCount, handleLoopDeckAdvance]);

  // Reset loop counter on manual slide change
  useEffect(() => {
    setCurrentSlideLoops(1);
  }, [liveSlideId]);

  // ── Presentation timeline (timed slideshow) ─────────────────────────────────
  // The strip above the slide grid: each slide's time is its own advanceAfterSec or the
  // presentation's default (8s). Play runs it on Program; the clock is wall time so a
  // trim or default change mid-run simply re-lays the remaining slides.
  const [timelinePlayhead, setTimelinePlayhead] = useState<number | null>(null);
  const [timelineLoop, setTimelineLoop] = useState(false);
  const timelineRun = useRef<{ origin: number; idx: number } | null>(null);
  const timelineLive = useRef({ take, slides, activeShow, loop: timelineLoop });
  timelineLive.current = { take, slides, activeShow, loop: timelineLoop };

  const stopTimeline = useCallback(() => { timelineRun.current = null; setTimelinePlayhead(null); }, []);

  const playTimeline = (fromIndex: number) => {
    if (slides.length === 0) return;
    const i = Math.max(0, Math.min(fromIndex, slides.length - 1));
    const lay = layoutTimeline(slides, activeShow);
    setIsLoopDeckActive(false); // one auto-advance engine at a time
    timelineRun.current = { origin: performance.now() - lay.clips[i].start * 1000, idx: i };
    setSelected(i);
    take(slides[i]);
    setTimelinePlayhead(lay.clips[i].start);
  };

  useEffect(() => {
    if (timelinePlayhead == null) return;
    const tick = setInterval(() => {
      const run = timelineRun.current;
      if (!run) return;
      const { take: takeNow, slides: sl, activeShow: sh, loop } = timelineLive.current;
      const lay = layoutTimeline(sl, sh);
      if (lay.clips.length === 0) { stopTimeline(); return; }
      let t = (performance.now() - run.origin) / 1000;
      if (t >= lay.total) {
        if (!loop) { stopTimeline(); return; }   // stays on the last slide
        run.origin = performance.now();
        t = 0;
      }
      const clip = clipAtTime(lay, t);
      if (clip && clip.index !== run.idx) {
        run.idx = clip.index;
        setSelected(clip.index);
        takeNow(sl[clip.index]);
      }
      setTimelinePlayhead(t);
    }, 100);
    return () => clearInterval(tick);
  }, [timelinePlayhead != null, stopTimeline]);

  // A slide taken by hand mid-run: the clock jumps to that slide and carries on from there.
  useEffect(() => {
    const run = timelineRun.current;
    if (!run || !liveSlideId) return;
    const idx = slides.findIndex(x => x.id === liveSlideId);
    if (idx < 0 || idx === run.idx) return;
    const lay = layoutTimeline(slides, activeShow);
    run.idx = idx;
    run.origin = performance.now() - lay.clips[idx].start * 1000;
  }, [liveSlideId]);

  // Switching presentation ends the run.
  useEffect(() => { stopTimeline(); }, [activeShow.id, stopTimeline]);

  const setPresentationDefaultSec = (sec: number) => {
    setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, timeline: { ...(sh.timeline || {}), defaultSlideSec: sec } })));
  };

  const setSlideDurationSec = (slideId: string, sec: number | undefined) => {
    setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : {
      ...sh,
      slides: sh.slides.map(sl => (sl.id !== slideId ? sl : { ...sl, advanceAfterSec: sec })),
    })));
    if (liveSlideObj?.id === slideId) setLiveSlideObj(prev => (prev ? { ...prev, advanceAfterSec: sec } : prev));
  };

  /** Library / media bin / desktop drop onto the timeline: new slides land at `at`. */
  const handleDropOnTimeline = (e: React.DragEvent, at: number) => {
    setIsDraggingOverDeck(false);
    setInsertAt(null);
    // A slide card dragged down from the grid: reorder, same as dropping it in the grid.
    if (draggingSlideRef.current !== null) { const from = draggingSlideRef.current; draggingSlideRef.current = null; reorderSlide(from, at); return; }
    const place = (news: Slide[]) => {
      if (news.length === 0) return;
      insertSlidesAfter(at - 1, news);
      setSelected(at);
    };
    try {
      const dataStr = e.dataTransfer.getData('application/json');
      if (dataStr) {
        const parsed = JSON.parse(dataStr);
        if (parsed.type === 'ambo-audio' && parsed.track) { place([buildAudioSlide(parsed.track)]); setActiveDjTrack(parsed.track); return; }
        if (parsed.type === 'ambo-source' && parsed.source) { const sl = buildMediaSourceSlide(parsed.source); place(sl ? [sl] : []); return; }
        if (parsed.type === 'ambo-folder' && Array.isArray(parsed.items)) {
          place(folderPayloadMedia(parsed).map(slideFromMedia).filter((x): x is Slide => !!x));
          return;
        }
      }
    } catch { /* not an in-app payload — treat as OS files */ }
    webFileDropAt.current = Date.now();
    const pending = filesFromDataTransfer(e.dataTransfer);
    void (async () => {
      try {
        const media = await mediaFromFiles(await pending);
        place(media.map(slideFromMedia).filter((x): x is Slide => !!x));
      } catch (err: any) { showDropNote(`Drop failed: ${err?.message || 'could not read the files'}`); }
    })();
  };

  const handleSendPresentationToFabula = async () => {
    try {
      setSaveFeedback('Sending to Fabula…');
      const r = await sendPresentationToFabula(activeShow, slides);
      setSaveFeedback(r.skipped ? `Opened in Fabula — ${r.skipped} local file${r.skipped > 1 ? 's' : ''} could not be copied` : `"${activeShow.title}" opened in Fabula`);
    } catch (err: any) {
      setSaveFeedback(`Send to Fabula failed: ${err?.message || 'unknown error'}`);
    }
    setTimeout(() => setSaveFeedback(null), 3500);
  };

  // Watch Folder Connection Handler
  const handleConnectWatchFolder = async () => {
    try {
      const res = await pickWatchFolder();
      if (!res || res.items.length === 0) return;

      const newShow = createWatchFolderShow(res.folderName, res.items, {
        loopCount: loopDeckCount,
        selectionMode: loopDeckMode,
      });

      setLibrary(prev => {
        const filtered = prev.filter(s => s.tags?.includes('watch-folder') ? s.title !== newShow.title : true);
        return [newShow, ...filtered];
      });

      setActiveShowId(newShow.id);
      setWatchFolderName(res.folderName);
      setWatchFolderHandle(res.handle || null);
      setLastFolderId('ambo-loopdeck', res.folderId ?? null); // reconnects on the next launch
      setIsLoopDeckActive(true);

      const firstSlide = loopDeckMode === 'random' && newShow.slides.length > 1
        ? newShow.slides[Math.floor(Math.random() * newShow.slides.length)]
        : newShow.slides[0];

      if (firstSlide) {
        take(firstSlide);
      }
    } catch (e) {
      console.warn('Watch folder connection cancelled or error:', e);
    }
  };

  const handleDisconnectWatchFolder = () => {
    setWatchFolderName(null);
    setWatchFolderHandle(null);
    setLastFolderId('ambo-loopdeck', null);
  };

  // The LoopDeck watch folder comes back on launch (no prompt; if the browser needs a fresh OK,
  // the operator reconnects from the button, which is a click).
  useEffect(() => {
    const saved = lastFolder('ambo-loopdeck');
    if (!saved || saved.kind !== 'handle') return;
    let live = true;
    void (async () => {
      const { handle, permission } = await openSavedHandle(saved.id, false);
      if (!live || !handle || permission !== 'granted') return;
      const { items } = await rescanDirectoryHandle(handle);
      if (!live || items.length === 0) return;
      const show = createWatchFolderShow(saved.name, items, { loopCount: loopDeckCount, selectionMode: loopDeckMode });
      setLibrary(prev => [show, ...prev.filter(s => !(s.tags?.includes('watch-folder') && s.title === show.title))]);
      setWatchFolderName(saved.name);
      setWatchFolderHandle(handle);
    })().catch(() => { /* folder gone — the operator can pick again */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-rescan directory handle for newly dropped media
  useEffect(() => {
    if (!watchFolderHandle) return;
    const interval = setInterval(async () => {
      try {
        const targetShow = library.find(s => s.id === activeShowId);
        if (!targetShow) return;
        const { items: updated, addedCount } = await rescanDirectoryHandle(watchFolderHandle);
        if (addedCount > 0) {
          const merged = mergeWatchFolderShow(targetShow, updated);
          setLibrary(libs => libs.map(sh => sh.id === merged.id ? merged : sh));
        }
      } catch {
        /* best-effort background rescan */
      }
    }, 6000);
    return () => clearInterval(interval);
  }, [watchFolderHandle, library, activeShowId]);

  const openEditor = (i: number) => setEditorIdx(i);
  const editorSlide = editorIdx != null ? slides[editorIdx] : null;
  const boundRef = activeShow.kind === 'SCRIPTURE' ? 'Luke 15:11–24 · KJV' : null;

  // Platform-standard context menus (reusing shared design system useContextMenu primitive)
  const slideMenu = useContextMenu<number>((slideIndex) => {
    const s = slides[slideIndex];
    if (!s) return [];
    return [
      {
        kind: 'header',
        label: `Slide ${slideIndex + 1}: ${s.label || 'Slide'}`,
        swatch: s.groupColor,
      },
      {
        id: 'take',
        label: 'Take Live (Program)',
        icon: <Play size={14} className="text-[#FF8C00]" />,
        shortcut: 'Double-Click',
        onSelect: () => take(s),
      },
      {
        id: 'cue',
        label: 'Cue in Preview',
        icon: <Eye size={14} className="text-[#00DAF3]" />,
        shortcut: 'Click',
        onSelect: () => selectSlide(slideIndex),
      },
      {
        id: 'change-template',
        label: slideKindOf(s) === 'scripture' ? 'Change Scripture Look…' : slideKindOf(s) === 'template' ? 'Change Template…' : 'Apply a Template…',
        icon: <LayoutTemplate size={14} className="text-[#D0BCFF]" />,
        onSelect: () => {
          const el = document.querySelector(`[data-ambo-slide="${slideIndex}"]`);
          window.setTimeout(() => openTplMenu(slideIndex, anchorOf(el)), 0);
        },
      },
      {
        id: 'inspect',
        label: 'Inspect Slide & Layers',
        icon: <Sliders size={14} />,
        onSelect: () => {
          setSelected(slideIndex);
          setInspectorOpen(true);
        },
      },
      {
        id: 'tela',
        label: `Edit in ${CANVAS_BRAND} (Alt+Click)`,
        icon: <Pencil size={14} />,
        shortcut: 'Alt+Click',
        onSelect: () => openEditor(slideIndex),
      },
      { kind: 'separator' },
      {
        id: 'rename',
        label: 'Rename…',
        icon: <TypeIcon size={14} />,
        shortcut: 'F2',
        onSelect: () => setRenamingIdx(slideIndex),
      },
      {
        id: 'color',
        label: 'Colour label',
        icon: <Palette size={14} style={{ color: s.color || undefined }} />,
        submenu: [
          { id: 'color-none', label: 'None', checked: !s.color, onSelect: () => colorSlide(slideIndex, undefined) },
          ...SLIDE_COLORS.map(c => ({
            id: `color-${c.name}`,
            label: <span className="inline-flex items-center gap-2"><span className="inline-block w-3 h-3 rounded-full" style={{ background: c.hex }} />{c.name}</span>,
            checked: s.color === c.hex,
            onSelect: () => colorSlide(slideIndex, c.hex),
          })),
        ],
      },
      {
        id: 'details',
        label: 'Details…',
        icon: <Info size={14} />,
        onSelect: () => setDetailsIdx(slideIndex),
      },
      ...((): MenuNode<number>[] => {
        const fp = slideSourceFile(s).filePath;
        if (!fp) return [];
        return [
          ...(isWindowsApp() ? [{ id: 'explorer', label: 'Show in File Explorer', icon: <FolderOpen size={14} />, onSelect: () => revealSlideFile(fp) }] : []),
          { id: 'plajah-files', label: 'Open in Plajah Files', icon: <HardDrive size={14} />, onSelect: () => openInPlajahFiles(fp) },
        ];
      })(),
      { kind: 'separator' },
      {
        id: 'route',
        label: 'Route NDI / Video...',
        icon: <Radio size={14} className="text-[#7c9ce8]" />,
        onSelect: () => {
          setSelected(slideIndex);
          setRouterReceiverOpen(true);
        },
      },
      { kind: 'separator' },
      {
        id: 'add-below',
        label: 'Add Slide Below',
        icon: <Plus size={14} />,
        onSelect: () => handleAddSlide(slideIndex),
      },
      {
        id: 'add-above',
        label: 'Add Slide Above',
        icon: <Plus size={14} />,
        onSelect: () => handleAddSlide(slideIndex - 1),
      },
      {
        id: 'duplicate',
        label: 'Duplicate Slide',
        icon: <Copy size={14} />,
        shortcut: '⌘D',
        onSelect: () => handleDuplicateSlide(slideIndex),
      },
      { kind: 'separator' },
      {
        id: 'delete',
        label: 'Delete Slide',
        icon: <Trash2 size={14} />,
        danger: true,
        shortcut: '⌫',
        disabled: slides.length <= 1,
        onSelect: () => handleDeleteSlide(slideIndex),
      },
    ];
  });

  // Show library list + service plan rows
  const showListMenu = useContextMenu<Show>(sh => [
    { kind: 'header', label: sh.title },
    { id: 'open', label: 'Open', onSelect: x => setActiveShowId(x.id) },
    { id: 'plan', label: 'Add to the service plan', onSelect: x => setPlaylist(prev => [...prev, { id: newId('pi'), title: x.title, show: x, plannedSec: 300 }]) },
    { id: 'rename', label: 'Rename…', onSelect: x => {
      const title = window.prompt('Rename show:', x.title)?.trim();
      if (title) setLibrary(libs => libs.map(s => (s.id === x.id ? { ...s, title } : s)));
    } },
    { id: 'dup', label: 'Duplicate', onSelect: x => {
      const copy: Show = { ...x, id: newId('show'), title: `${x.title} (copy)`, slides: x.slides.map(s => ({ ...s, id: newId('sl') })) };
      setLibrary(libs => [...libs, copy]);
    } },
    { kind: 'separator' },
    { id: 'delete', label: 'Delete show', danger: true, disabled: library.length <= 1, onSelect: x => {
      if (!window.confirm(`Delete "${x.title}"?`)) return;
      setLibrary(libs => libs.filter(s => s.id !== x.id));
      setPlaylist(prev => prev.filter(p => p.show.id !== x.id));
      if (activeShowId === x.id) { const next = library.find(s => s.id !== x.id); if (next) setActiveShowId(next.id); }
    } },
  ]);
  const planMenu = useContextMenu<PlaylistItem>(pi => {
    const i = playlist.findIndex(p => p.id === pi.id);
    return [
      { kind: 'header', label: pi.title },
      { id: 'open', label: 'Open', onSelect: x => setActiveShowId(x.show.id) },
      { id: 'take', label: 'Take first slide to Program', disabled: !pi.show.slides.length, onSelect: x => { setActiveShowId(x.show.id); if (x.show.slides[0]) take(x.show.slides[0]); } },
      { kind: 'separator' },
      { id: 'up', label: 'Move up', disabled: i <= 0, onSelect: () => setPlaylist(prev => moveBefore(prev, i, i - 1)) },
      { id: 'down', label: 'Move down', disabled: i < 0 || i >= playlist.length - 1, onSelect: () => setPlaylist(prev => moveBefore(prev, i, i + 2)) },
      { kind: 'separator' },
      { id: 'remove', label: 'Remove from plan', danger: true, onSelect: x => setPlaylist(prev => prev.filter(p => p.id !== x.id)) },
    ];
  });

  const canvasMenu = useContextMenu<void>(() => [
    { kind: 'header', label: 'Presentation Options' },
    {
      id: 'add',
      label: '+ Add New Slide',
      icon: <Plus size={14} />,
      onSelect: () => handleAddSlide(),
    },
    {
      id: 'inspect',
      label: 'Open Slide Inspector',
      icon: <Sliders size={14} />,
      onSelect: () => setInspectorOpen(true),
    },
    {
      id: 'router',
      label: 'Open Router Receiver',
      icon: <Radio size={14} className="text-[#7c9ce8]" />,
      onSelect: () => setRouterReceiverOpen(true),
    },
    { kind: 'separator' },
    {
      id: 'scan-ndi',
      label: 'Scan LAN NDI Streams',
      icon: <RefreshCw size={14} className="text-[#7c9ce8]" />,
      onSelect: () => handleScanNdi(),
    },
  ]);

  const liveIdx = slides.findIndex(s => s.id === liveSlideId);
  const nextSlide = liveIdx >= 0 && liveIdx + 1 < slides.length ? slides[liveIdx + 1] : previewSlide;

  // Broadcast Master state to all slaved devices in real-time
  useEffect(() => {
    if (partySession?.isActive) {
      broadcastMasterSource({
        type: 'AMBO_PROGRAM',
        liveStack: isBlackout ? {} : live,
        slide: liveSlideObj,
        nextSlide,
        isPlaying: !isBlackout,
        title: liveSlideObj?.label || 'Program Out Live',
      });
    }
  }, [live, liveSlideObj, nextSlide, isBlackout, partySession?.isActive]);

  // Which layer slots are currently live (for the layer bar).
  const liveSlots = useMemo(() => new Set(Object.keys(live)), [live]);

  const deckFilterCounts = useMemo(() => {
    const counts: Record<DeckTypeFilter, number> = { all: slides.length, lyrics: 0, scripture: 0, media: 0, audio: 0 };
    for (let k = 0; k < slides.length; k++) {
      const sl = slides[k];
      if (slideMatchesDeckFilter(sl, 'lyrics')) counts.lyrics++;
      if (slideMatchesDeckFilter(sl, 'scripture')) counts.scripture++;
      if (slideMatchesDeckFilter(sl, 'media')) counts.media++;
      if (slideMatchesDeckFilter(sl, 'audio')) counts.audio++;
    }
    return counts;
  }, [slides]);

  const deckSlideActionsRef = useRef<DeckSlideActions>(null as unknown as DeckSlideActions);
  deckSlideActionsRef.current = {
    suppressCardClickRef,
    draggingSlideRef,
    openEditor,
    selectSlide,
    beginSlideDrag,
    startGripDrag,
    nudgeSlide,
    hideSlidePeek,
    peekEnter,
    peekMove,
    setInsertAt,
    setDragOverIndex,
    handleDropOnSlide,
    cueSlideToPreview,
    setSelected,
    take,
    openTplMenu,
    renameSlide,
    setRenamingIdx,
  };

  const primaryOut = outputs[0];
  const detectedResolutionText = (primaryOut && primaryOut.width && primaryOut.height)
    ? `${primaryOut.width}×${primaryOut.height}${primaryOut.aspectRatio ? ` (${primaryOut.aspectRatio})` : ''}`
    : '1920×1080 (16:9)';

  const renderOutputPreview = (compact?: boolean) => (
    <div className={compact ? '' : 'p-3.5'} style={{ willChange: 'transform', transform: 'translateZ(0)', backfaceVisibility: 'hidden' }}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: ORANGE }}>● Audience Output</span>
          {cleanFeedOpen && (
            <span className="text-[8px] font-mono px-1 rounded bg-[#FF8C00]/20 text-[#FF8C00]">FEED LIVE</span>
          )}
        </div>
        <span className="font-mono text-[9.5px] text-white/60 bg-white/5 px-1.5 py-0.5 rounded border border-white/10" title="Detected native physical resolution">
          {detectedResolutionText}
        </span>
      </div>
      <div className="rounded-xl overflow-hidden border-2" style={{ borderColor: liveSlideId ? 'rgba(255,140,0,0.75)' : line2, boxShadow: liveSlideId ? '0 0 22px rgba(255,140,0,0.28)' : 'none' }}>
        <OutputMonitor stack={effectiveLiveStack} aspect={programAspect} audio={!isBlackout} fit={programFit} transform={programTransform} take={programTake} />
      </div>
      <div className="flex items-center justify-between mt-3 mb-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: CYAN }}>Preview · Next</span>
          {previewClearingMask.size > 0 && (
            <span className="text-[8px] font-mono px-1 rounded bg-[#00DAF3]/20 text-[#00DAF3]">
              {previewClearingMask.size} CLR
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={clearPreviewAll}
            className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#00DAF3]/15 text-[#00DAF3] hover:bg-[#00DAF3]/25 transition-colors"
            title="Clear all preview layers"
          >
            Clr All
          </button>
          <button
            onClick={clearPreviewSlide}
            className="px-1 py-0.5 rounded text-[9px] text-white/50 hover:text-white transition-colors"
            title="Clear preview slide"
          >
            Slide
          </button>
          <button
            onClick={clearPreviewBackground}
            className="px-1 py-0.5 rounded text-[9px] text-white/50 hover:text-white transition-colors"
            title="Clear preview background"
          >
            BG
          </button>
          <button
            onClick={clearPreviewScripture}
            className="px-1 py-0.5 rounded text-[9px] text-[#E3C57E]/70 hover:text-[#E3C57E] transition-colors"
            title="Clear preview scripture"
          >
            Scr
          </button>
          {previewClearingMask.size > 0 && (
            <button
              onClick={() => handleResetBus('PREVIEW')}
              className="px-1 py-0.5 rounded text-[9px] text-white/40 hover:text-white transition-colors"
              title="Reset preview clearing"
            >
              <RotateCcw size={9} />
            </button>
          )}
        </div>
      </div>
      <div className="rounded-lg overflow-hidden border" style={{ borderColor: 'rgba(0,218,243,0.4)' }}>
        <OutputMonitor stack={previewStack} aspect={programAspect} fit={programFit} transform={programTransform} />
      </div>
    </div>
  );

  return (
    <div ref={amboRootRef} className="pj-stage fixed inset-0 z-[120] flex flex-col overflow-hidden" style={{ background: GROUND }}>
      {/* toolbar — split into 2 rows so controls never collide with native window buttons */}
      <div className="relative z-30 flex-none border-b backdrop-blur-xl" style={{ borderColor: line, background: HEADER }}>
      {/* ── ROW 1: App Bar — identity, menus, project info ── */}
      <header className="flex items-center gap-3 px-4 py-1.5 border-b border-white/[0.04]" style={{ paddingRight: 'calc(max(1rem, 140px))' }}>
        {onBack && (
          <button
            onClick={() => {
              if (lockSnap.locked) {
                stageProductionLock.notifyBlockedNavigation('Exit Stage');
                return;
              }
              onBack();
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              lockSnap.locked
                ? 'text-amber-300/65 bg-amber-500/10 border border-amber-400/25 cursor-not-allowed'
                : 'text-white/70 hover:text-white hover:bg-white/5'
            }`}
            title={lockSnap.locked ? 'Production Lock is active — hold LOCKED to unlock before exiting Stage' : 'Exit Stage'}
          >
            {lockSnap.locked ? <Lock size={13} className="text-amber-300" /> : <ChevronLeft size={16} />}
            <span>Exit</span>
          </button>
        )}
        <div className="flex items-center gap-2.5">
          <span className="w-8 h-8 rounded-lg grid place-items-center text-white font-extrabold text-[15px]" style={{ background: BRAND, boxShadow: '0 6px 22px rgba(212,0,85,0.34)' }}>A</span>
          <div className="leading-tight">
            <div className="font-bold tracking-tight text-[15px]">Stage</div>
            <div className="text-[9.5px] text-white/40 -mt-0.5">MEDIA SERVER</div>
          </div>
        </div>

        {/* ── FILE MENU ── */}
        <div className="relative">
          <button
            ref={fileMenuBtnRef}
            onClick={() => {
              setIsFileMenuOpen(v => !v);
              setIsOutputMenuOpen(false);
              setIsDisplayPickerOpen(false);
              setShowPairing(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
              isFileMenuOpen
                ? 'bg-white/15 text-white border-white/25 shadow-md'
                : 'text-white/80 hover:text-white hover:bg-white/10 border-white/10 bg-white/5'
            }`}
            title="File Menu (Save, Save As, New Project, Import/Export)"
          >
            <FileText size={13} className="text-[#00DAF3]" />
            <span>File</span>
            <ChevronDown size={11} className={`text-white/40 transition-transform ${isFileMenuOpen ? 'rotate-180 text-white' : ''}`} />
          </button>

          <AmboDropdownPortal
            open={isFileMenuOpen}
            anchorRef={fileMenuBtnRef}
            onClose={() => setIsFileMenuOpen(false)}
            className="w-64 bg-[#120d1c] border border-white/15 rounded-xl shadow-2xl p-1.5 text-white overflow-y-auto custom-scrollbar animate-in fade-in duration-100"
          >
              <div className="px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.14em] text-white/40 border-b border-white/10 mb-1">
                Project File
              </div>
              
              <button
                onClick={() => {
                  setIsFileMenuOpen(false);
                  setNewProjectName(`Sunday Service ${new Date().toLocaleDateString()}`);
                  setIsNewProjectModalOpen(true);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/90 hover:text-white hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <FolderPlus size={13} className="text-[#00DAF3]" />
                  <span>New Project...</span>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsFileMenuOpen(false);
                  setIsNewShowModalOpen(true);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/90 hover:text-white hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Plus size={13} className="text-emerald-400" />
                  <span>New Presentation...</span>
                </div>
              </button>

              <div className="w-full h-px bg-white/10 my-1" />

              <button
                onClick={() => {
                  setIsFileMenuOpen(false);
                  handleManualSave();
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/90 hover:text-white hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Save size={13} className="text-emerald-400" />
                  <span>Save</span>
                </div>
                <span className="font-mono text-[9.5px] text-white/40">Ctrl+S</span>
              </button>

              <button
                onClick={() => {
                  setIsFileMenuOpen(false);
                  setSaveAsName(`${currentProject.name} (Copy)`);
                  setIsSaveAsModalOpen(true);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/90 hover:text-white hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Copy size={13} className="text-amber-400" />
                  <span>Save As...</span>
                </div>
              </button>

              <div className="w-full h-px bg-white/10 my-1" />

              <button
                onClick={() => {
                  setIsFileMenuOpen(false);
                  setIsProjectSwitcherOpen(true);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/90 hover:text-white hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <FolderOpen size={13} className="text-[#E3C57E]" />
                  <span>Open / Switch Project...</span>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsFileMenuOpen(false);
                  setIsImportModalOpen(true);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/90 hover:text-white hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Upload size={13} className="text-[#00DAF3]" />
                  <span>Import Presentation...</span>
                </div>
              </button>

              <div className="w-full h-px bg-white/10 my-1" />

              <button
                onClick={() => {
                  setIsFileMenuOpen(false);
                  exportProjectJson(currentProject);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Download size={13} className="text-white/60" />
                  <span>Export JSON (.amboprj)</span>
                </div>
              </button>

              <button
                onClick={() => {
                  setIsFileMenuOpen(false);
                  exportProjectBundle(currentProject);
                }}
                className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Download size={13} className="text-white/60" />
                  <span>Export Bundle (.amboz)</span>
                </div>
              </button>

              <div className="w-full h-px bg-white/10 my-1" />

              <div className="px-2.5 py-1 text-[10px] text-white/50 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Check size={11} className="text-emerald-400" />
                  <span>Auto-Save Enabled</span>
                </span>
                <span className="font-mono text-[9px] text-emerald-400">IndexedDB + Cloud</span>
              </div>
          </AmboDropdownPortal>
        </div>

        {/* ── OUTPUT SETTINGS MENU ── */}
        <div className="relative">
          <button
            ref={outputMenuBtnRef}
            onClick={() => {
              setIsOutputMenuOpen(v => !v);
              setIsFileMenuOpen(false);
              setIsDisplayPickerOpen(false);
              setShowPairing(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
              isOutputMenuOpen
                ? 'bg-[#FF8C00]/25 text-[#FF8C00] border-[#FF8C00]/50 shadow-md ring-1 ring-[#FF8C00]/30'
                : 'text-white/80 hover:text-white hover:bg-white/10 border-white/10 bg-white/5'
            }`}
            title="Output Settings, Multi-screen, Aspect Ratio & LED Wall / Signage Studio"
          >
            <MonitorPlay size={13} className="text-[#FF8C00]" />
            <span>Outputs</span>
            {isProgramWindowOpen && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF8C00] animate-pulse" />
            )}
            <ChevronDown size={11} className={`text-white/40 transition-transform ${isOutputMenuOpen ? 'rotate-180 text-white' : ''}`} />
          </button>

          <AmboDropdownPortal
            open={isOutputMenuOpen}
            anchorRef={outputMenuBtnRef}
            onClose={() => setIsOutputMenuOpen(false)}
            className="w-80 bg-[#120d1c] border border-white/15 rounded-xl shadow-2xl p-2 text-white overflow-y-auto custom-scrollbar animate-in fade-in duration-100 space-y-2"
          >
              {/* PRIMARY PRO FEATURE ENTRY POINT: LED Wall & Digital Signage Studio */}
              <button
                onClick={() => {
                  setIsLedWallModalOpen(true);
                  setIsOutputMenuOpen(false);
                }}
                className="w-full text-left p-2.5 rounded-xl border border-[#FF8C00]/50 bg-gradient-to-r from-[#D40055]/25 via-[#6B0099]/30 to-[#FF8C00]/25 hover:from-[#D40055]/40 hover:to-[#FF8C00]/40 transition-all group flex items-start gap-2.5 shadow-lg"
              >
                <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#00DAF3] to-[#6B0099] flex items-center justify-center text-white shrink-0 shadow-md group-hover:scale-105 transition-transform">
                  <Grid size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-bold text-white group-hover:text-[#00DAF3] transition-colors">
                      LED Wall &amp; Signage Studio
                    </span>
                    <span className="text-[7.5px] font-black uppercase px-1.5 py-0.5 rounded bg-[#FF8C00] text-black">
                      PRO
                    </span>
                  </div>
                  <p className="text-[10px] text-white/60 leading-tight mt-0.5">
                    Pixel pitch auto-mapping, cabinets, Novastar/Brompton, and Samsung SMART Signage sync
                  </p>
                </div>
              </button>

              {/* Program as NDI / OMT / SRT (Windows app) */}
              <AmboNetworkOutputsPanel compact />

              <div className="w-full h-px bg-white/10" />

              {/* Physical Screens & Clean Feed */}
              <div>
                <div className="flex items-center justify-between px-1 mb-1">
                  <span className="text-[9px] font-black uppercase tracking-[0.14em] text-white/40">
                    Physical Displays &amp; Clean Feed
                  </span>
                  <button
                    onClick={probeDisplays}
                    className="text-[8.5px] text-[#00DAF3] hover:underline flex items-center gap-1 font-mono"
                    title="Rescan displays"
                  >
                    <RefreshCw size={9} />
                    <span>Probe</span>
                  </button>
                </div>

                {/* Secondary Display Clean Feed Toggle */}
                <button
                  onClick={() => {
                    handleToggleProgramWindow();
                  }}
                  className={`w-full flex items-center justify-between p-2 rounded-lg border text-xs font-semibold transition-all mb-1.5 ${
                    isProgramWindowOpen
                      ? 'bg-[#FF8C00]/20 text-[#FF8C00] border-[#FF8C00]/50'
                      : 'bg-white/5 text-white/80 hover:bg-white/10 border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Tv size={14} className={isProgramWindowOpen ? 'text-[#FF8C00] animate-pulse' : 'text-white/60'} />
                    <span>Program Out Clean Feed</span>
                  </div>
                  <span className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded ${isProgramWindowOpen ? 'bg-[#FF8C00] text-black' : 'bg-white/10 text-white/50'}`}>
                    {isProgramWindowOpen ? 'ACTIVE' : 'OFF'}
                  </span>
                </button>

                {/* Detected Screens */}
                {screens.length > 0 && (
                  <div className="space-y-1 mb-2">
                    {screens.map(scr => (
                      <button
                        key={scr.index}
                        onClick={() => {
                          setTargetDisplayIndex(scr.index);
                          if (isProgramWindowOpen) {
                            handleToggleProgramWindow(scr.index);
                          }
                        }}
                        className={`w-full text-left px-2 py-1.5 rounded-md text-[11px] font-medium flex items-center justify-between transition-colors ${
                          targetDisplayIndex === scr.index
                            ? 'bg-[#FF8C00]/15 text-[#FF8C00] border border-[#FF8C00]/30'
                            : 'text-white/70 hover:bg-white/5 border border-transparent'
                        }`}
                      >
                        <div className="truncate pr-1">
                          <span className="font-semibold">{scr.label || `Display ${scr.index + 1}`}</span>
                          <span className="text-[9px] text-white/40 ml-1.5 font-mono">
                            {scr.width}×{scr.height} {scr.primary ? '(Primary)' : '(Secondary)'}
                          </span>
                        </div>
                        {targetDisplayIndex === scr.index && <Check size={11} className="text-[#FF8C00]" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="w-full h-px bg-white/10" />

              {/* Aspect Ratio Selector */}
              <div>
                <span className="text-[9px] font-black uppercase tracking-[0.14em] text-white/40 block px-1 mb-1">
                  Program Aspect Ratio
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {(['auto', ...ASPECT_PRESETS] as const).map(ratio => {
                    const isSelected = ratio === 'auto'
                      ? pgmOutConfig?.autoDetectDisplay !== false
                      : pgmOutConfig?.autoDetectDisplay === false && aspectLabel(pgmOutConfig.width || 1920, pgmOutConfig.height || 1080) === ratio;
                    return (
                      <button
                        key={ratio}
                        onClick={() => handleSetAspectRatio(ratio)}
                        className={`py-1 rounded-md text-[10px] font-bold font-mono transition-all border ${
                          isSelected
                            ? 'bg-[#00DAF3]/20 text-[#00DAF3] border-[#00DAF3]/50'
                            : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10 border-white/10'
                        }`}
                      >
                        {ratio === 'auto' ? 'Display' : ratio}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="w-full h-px bg-white/10" />

              {/* Output Channels (Quick Toggles) */}
              <div>
                <span className="text-[9px] font-black uppercase tracking-[0.14em] text-white/40 block px-1 mb-1">
                  Output Channels &amp; Destinations
                </span>
                <div className="space-y-1">
                  {outputs.map(out => (
                    <div
                      key={out.id}
                      onClick={() => toggleOutput(out.id)}
                      className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 cursor-pointer border border-white/10 transition-colors"
                    >
                      <div className="truncate pr-1 leading-tight">
                        <div className="text-[11px] font-semibold text-white flex items-center gap-1.5">
                          <span className={out.enabled ? 'text-[#FF8C00]' : 'text-white/40'}>●</span>
                          <span>{out.name}</span>
                        </div>
                        <div className="text-[8.5px] font-mono text-white/40">
                          {out.width}×{out.height} ({aspectLabel(out.width || 1920, out.height || 1080)}{out.autoDetectDisplay !== false ? ' · display' : ''})
                        </div>
                      </div>
                      <span className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded ${out.enabled ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-white/10 text-white/40'}`}>
                        {out.enabled ? 'ENABLED' : 'MUTED'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="w-full h-px bg-white/10" />

              {/* Master Output Control Shortcuts */}
              <div className="flex items-center gap-1.5 pt-0.5">
                <button
                  onClick={() => setIsBlackout(v => !v)}
                  className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold transition-all flex items-center justify-center gap-1 border ${
                    isBlackout
                      ? 'bg-red-600 text-white border-red-500 shadow-md animate-pulse'
                      : 'bg-white/5 hover:bg-white/10 text-white/80 border-white/15'
                  }`}
                >
                  <EyeOff size={11} />
                  <span>{isBlackout ? 'BLACKOUT ON' : 'Blackout'}</span>
                </button>

                <button
                  onClick={() => setIsMasterProgramOn(v => !v)}
                  className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold transition-all flex items-center justify-center gap-1 border ${
                    isMasterProgramOn
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                      : 'bg-yellow-500/20 text-yellow-400 border-yellow-500/40'
                  }`}
                >
                  <Power size={11} />
                  <span>{isMasterProgramOn ? 'PGM ACTIVE' : 'PGM MUTED'}</span>
                </button>
              </div>
          </AmboDropdownPortal>
        </div>

        {/* ── RECORD MODE & MULTICORDER BUTTON ── */}
        <button
          onClick={() => {
            setIsMultiCorderOpen(true);
            setIsOutputMenuOpen(false);
            setIsFileMenuOpen(false);
            setIsDisplayPickerOpen(false);
            setShowPairing(false);
          }}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all border ${
            mcSnap.active
              ? 'bg-red-600/90 text-white border-red-400 shadow-[0_0_16px_rgba(239,68,68,0.45)]'
              : 'text-white/85 hover:text-white hover:bg-white/10 border-white/10 bg-white/5'
          }`}
          title="Stage Record Mode & MultiCorder — Secondary Record Bus, Per-Output Mixes, Clean Feeds, Switcher ISO, Auto Timecoded Transcription & Fabula Workflow"
        >
          <Circle size={11} className={mcSnap.active ? 'fill-white text-white animate-pulse' : 'fill-red-500 text-red-500'} />
          <span>{mcSnap.active ? `REC ${formatTimecode(mcSnap.durationSec)}` : 'Record'}</span>
          {mcSnap.active && (
            <span className="px-1.5 py-0.2 rounded bg-black/30 font-mono text-[9.5px]">
              {mcSnap.tracks.filter(t => t.active).length}×
            </span>
          )}
        </button>

        {/* ── PRODUCTION LOCK (Auto-locks when output is active; Hold to unlock) ── */}
        <StageProductionLockControl />

        {/* Project Switcher & Workspace Details */}
        <div className="pl-2 ml-1 border-l flex items-center gap-2.5" style={{ borderColor: line }}>
          <button
            onClick={() => setIsProjectSwitcherOpen(true)}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-white/10 text-left transition-colors border border-transparent hover:border-white/10 group cursor-pointer"
            title="Click to switch projects or workspaces"
          >
            <div className="leading-tight">
              <div className="text-[13px] font-bold text-white flex items-center gap-1.5">
                <span className="truncate max-w-[170px]">{currentProject.name}</span>
                <ChevronDown size={12} className="text-white/40 group-hover:text-white transition-colors" />
              </div>
              <div className="text-[10px] text-white/45 flex items-center gap-1">
                {currentProject.scope === 'ORGANIZATION' ? (
                  <span className="text-[#E3C57E] font-medium truncate max-w-[130px]">
                    {currentProject.organizationName || 'Organization'}
                  </span>
                ) : (
                  <span className="text-[#00DAF3] font-medium">Personal Workspace</span>
                )}
                <span>·</span>
                <span>{library.length} shows</span>
              </div>
            </div>
          </button>

          {/* Auto-save Status Indicator */}
          <div
            className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-semibold border transition-all ${
              autoSaveStatus === 'saving'
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                : autoSaveStatus === 'saved'
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                : autoSaveStatus === 'offline'
                ? 'bg-blue-500/10 text-blue-300 border-blue-500/20'
                : 'bg-red-500/10 text-red-300 border-red-500/20'
            }`}
            title={
              autoSaveStatus === 'saving'
                ? 'Auto-saving changes...'
                : autoSaveStatus === 'saved'
                ? 'All changes auto-saved to cloud & local storage'
                : autoSaveStatus === 'offline'
                ? 'Auto-saved locally (offline)'
                : 'Auto-save failed'
            }
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                autoSaveStatus === 'saving'
                  ? 'bg-amber-400 animate-ping'
                  : autoSaveStatus === 'saved'
                  ? 'bg-emerald-400'
                  : autoSaveStatus === 'offline'
                  ? 'bg-blue-400'
                  : 'bg-red-400'
              }`}
            />
            <span>
              {autoSaveStatus === 'saving'
                ? 'Saving'
                : autoSaveStatus === 'saved'
                ? 'Saved'
                : autoSaveStatus === 'offline'
                ? 'Saved Local'
                : 'Error'}
            </span>
          </div>

          {/* Save Flash Feedback */}
          {saveFeedback && (
            <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 animate-in fade-in duration-150">
              <Check size={10} className="text-emerald-400" />
              <span>{saveFeedback}</span>
            </div>
          )}

          {newSourceNotice && (
            <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-bold bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 animate-in fade-in duration-150" role="status">
              <Radio size={10} className="text-cyan-300" />
              <span>{newSourceNotice}</span>
            </div>
          )}

          {/* Quick Import Button */}
          <button
            onClick={() => setIsImportModalOpen(true)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-white/70 hover:text-white hover:bg-white/10 border border-white/10 transition-colors"
            title="Import PowerPoint, PDF, FreeShow, Keynote"
          >
            <Upload size={11} className="text-[#00DAF3]" />
            <span>Import</span>
          </button>
        </div>
        <div className="flex-1" />
      </header>
      {/* ── ROW 2: Transport Bar — bus clearing, stage, scripture, party, program out, clock, TAKE ── */}
      <div className="flex items-center gap-2 px-4 py-1.5">
        {/* ProPresenter Master Layer Clear & Bus Architecture Controls */}
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-xl border border-white/10 bg-black/40">
          <div className="flex items-center gap-1 text-[10px] text-white/50 pr-1 border-r border-white/10">
            <span className="font-bold">BUS:</span>
            <select
              value={activeBusClearingTarget}
              onChange={e => setActiveBusClearingTarget(e.target.value)}
              className="bg-black/60 border border-white/15 rounded px-1.5 py-0.5 text-[10px] font-bold text-white outline-none cursor-pointer"
            >
              <option value="PROGRAM">Program Out</option>
              <option value="PREVIEW">Preview Monitor</option>
              {outputs.filter(o => o.kind !== 'PROGRAM').map(o => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </div>

          <button
            onClick={() => handleClearBusAll(activeBusClearingTarget)}
            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition-all flex items-center gap-1 ${
              activeBusClearingTarget === 'PREVIEW'
                ? 'bg-[#00DAF3]/20 text-[#00DAF3] hover:bg-[#00DAF3]/30 border border-[#00DAF3]/40'
                : Object.keys(live).length > 0
                ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30 border border-red-500/30'
                : 'text-white/40 hover:text-white/70'
            }`}
            title={`Clear All Layers on ${activeBusClearingTarget}`}
          >
            <Ban size={11} />
            <span>Clear All</span>
          </button>
          <div className="w-px h-4 bg-white/10 mx-0.5" />
          <button
            onClick={() => handleClearBusSlot(activeBusClearingTarget, 'slide')}
            className="px-1.5 py-1 rounded text-[10px] font-semibold text-white/50 hover:text-white transition-all"
            title={`Clear Slide on ${activeBusClearingTarget}`}
          >
            Slide
          </button>
          <button
            onClick={() => handleClearBusSlot(activeBusClearingTarget, 'background')}
            className="px-1.5 py-1 rounded text-[10px] font-semibold text-white/50 hover:text-white transition-all"
            title={`Clear Background on ${activeBusClearingTarget}`}
          >
            BG
          </button>
          <button
            onClick={() => handleClearBusSlot(activeBusClearingTarget, 'prop')}
            className="px-1.5 py-1 rounded text-[10px] font-semibold text-white/50 hover:text-white transition-all"
            title={`Clear Lower Thirds / Props on ${activeBusClearingTarget}`}
          >
            Props
          </button>
          <button
            onClick={() => handleClearBusSlot(activeBusClearingTarget, 'scripture')}
            className="px-1.5 py-1 rounded text-[10px] font-semibold text-[#E3C57E]/70 hover:text-[#E3C57E] transition-all"
            title={`Clear Scripture on ${activeBusClearingTarget}`}
          >
            Scripture
          </button>
          <button
            onClick={activeBusClearingTarget === 'PREVIEW' ? clearPreviewAudio : clearAudio}
            className="px-1.5 py-1 rounded text-[10px] font-semibold text-white/40 hover:text-white/70 transition-all"
            title="Clear / Stop Audio"
          >
            <VolumeX size={11} />
          </button>
          {activeBusClearingTarget !== 'PROGRAM' && (
            <button
              onClick={() => handleResetBus(activeBusClearingTarget)}
              className="px-1.5 py-1 rounded text-[10px] font-bold text-[#00DAF3] hover:bg-[#00DAF3]/10 transition-all flex items-center gap-1"
              title="Reset Cleared Layers on this Bus"
            >
              <RotateCcw size={10} />
              <span>Reset</span>
            </button>
          )}
          <div className="w-px h-4 bg-white/10 mx-0.5" />
          {/* Blackout Toggle */}
          <button
            onClick={() => setIsBlackout(v => !v)}
            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-extrabold transition-all flex items-center gap-1 ${
              isBlackout
                ? 'bg-red-600 text-white shadow-[0_0_15px_rgba(239,68,68,0.6)] animate-pulse'
                : 'bg-white/5 hover:bg-white/10 text-white/70 border border-white/10'
            }`}
            title="Master Blackout (Blank Program Out without unloading layers)"
          >
            <EyeOff size={11} />
            <span>BLK</span>
          </button>
          {/* Master Program ON/OFF */}
          <button
            onClick={() => setIsMasterProgramOn(v => !v)}
            className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition-all flex items-center gap-1 ${
              isMasterProgramOn
                ? 'text-emerald-400 bg-emerald-500/15 border border-emerald-500/30'
                : 'text-yellow-400 bg-yellow-500/15 border border-yellow-500/30'
            }`}
            title="Master Program Out Feed Switch"
          >
            <Power size={11} />
            <span>{isMasterProgramOn ? 'PGM ON' : 'PGM OFF'}</span>
          </button>
        </div>

        <button onClick={() => setStageOpen(true)} className="flex items-center gap-1.5 px-3 h-9 rounded-lg text-[13px] font-semibold border" style={{ borderColor: line2, background: glass }}>
          <MonitorPlay size={14} style={{ color: CYAN }} /> Stage
        </button>
        <button onClick={() => setScriptureOpen(true)} className="flex items-center gap-1.5 px-3 h-9 rounded-lg text-[13px] font-semibold border" style={{ borderColor: !!live.scripture ? 'rgba(227,197,126,0.5)' : line2, background: !!live.scripture ? 'rgba(227,197,126,0.12)' : glass }}>
          <BookOpen size={14} style={{ color: GOLD }} /> Scripture
        </button>

        {/* Party / Event Mode Mesh Launcher */}
        <button
          onClick={() => setIsPartyModalOpen(true)}
          className={`flex items-center gap-1.5 px-3 h-9 rounded-lg text-[13px] font-bold border transition-all ${
            partySession?.isActive
              ? 'bg-gradient-to-r from-purple-600/30 to-pink-600/30 border-pink-500/50 text-pink-300 shadow-[0_0_15px_rgba(212,0,85,0.3)] animate-pulse'
              : 'border-white/15 bg-white/5 hover:bg-white/10 text-white/80'
          }`}
          title="Open Party / Event Central Command"
        >
          <Sparkles size={14} className={partySession?.isActive ? 'text-pink-400' : 'text-[#00DAF3]'} />
          <span>{partySession?.isActive ? `Event Mode (${partyDevices.filter(d => d.isOnline).length})` : 'Party / Event Mode'}</span>
        </button>

        {partySession?.isActive && (
          <button
            onClick={() => setMasterSync(!partySession?.masterSyncEngaged)}
            className={`flex items-center gap-1 px-2.5 h-9 rounded-lg text-xs font-black uppercase transition-all ${
              partySession?.masterSyncEngaged
                ? 'bg-[#FF8C00] text-black shadow-md shadow-[#FF8C00]/40 ring-1 ring-[#FF8C00]'
                : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30'
            }`}
            title="Toggle Master Sync (Slave all devices to Master vs Mute/Release to independent duties)"
          >
            <Zap size={13} fill={partySession?.masterSyncEngaged ? 'currentColor' : 'none'} />
            <span>{partySession?.masterSyncEngaged ? 'Sync On' : 'Sync Muted'}</span>
          </button>
        )}
        
        {/* Identify Displays Button */}
        <button
          onClick={() => flashAllDisplayIdentifiers(outputs)}
          className="px-2 py-1.5 h-9 rounded-lg text-[10px] font-bold bg-white/5 text-white/60 hover:bg-white/10 hover:text-white border border-white/10 transition-all flex items-center gap-1"
          title="Flash display names on all outputs for 3 seconds"
        >
          <Monitor size={12} />
          <span>Identify</span>
        </button>

        {/* Pair Device Button */}
        <div className="relative">
          <button
            ref={pairBtnRef}
            onClick={() => {
              setShowPairing(v => !v);
              setIsDisplayPickerOpen(false);
              setIsFileMenuOpen(false);
              setIsOutputMenuOpen(false);
            }}
            className={`px-2 py-1.5 h-9 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 ${
              showPairing
                ? 'bg-[#00DAF3]/20 text-[#00DAF3] border border-[#00DAF3]/40'
                : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white border border-white/10'
            }`}
            title="Pair another device as output"
          >
            <Smartphone size={12} />
            <span>Pair</span>
          </button>
          <AmboDropdownPortal
            open={!!(showPairing && pairingInfo)}
            anchorRef={pairBtnRef}
            onClose={() => setShowPairing(false)}
            align="right"
            className="text-white"
          >
            {pairingInfo && (
              <PairingPanel
                info={pairingInfo}
                onRefresh={() => {
                  const uid = auth.currentUser?.uid;
                  if (uid) setPairingInfo(generatePairingInfo(uid));
                }}
              />
            )}
          </AmboDropdownPortal>
        </div>

        {/* Routines: next scheduled routine + operator windows (scheduler lives in AmboRoutineHost) */}
        <AmboRoutineHost
          handlers={routineHandlers}
          outputs={outputs}
          setOutputs={setOutputs}
          router={routerRef.current}
          activeShow={activeShow}
          slides={slides}
          liveSlideId={liveSlideId}
          liveLabel={liveSlideObj?.label}
          scriptureRef={live.scripture?.content.kind === 'SCRIPTURE' ? live.scripture.content.reference : undefined}
          blackout={isBlackout}
          stepSlide={routineStepSlide}
          fireScripture={fireScripture}
          setBlackout={setIsBlackout}
        />

        {/* Dedicated Physical Program Out Window Control */}
        <div className="relative">
          <button
            ref={displayPickerBtnRef}
            onClick={() => handleToggleProgramWindow()}
            className={`flex items-center gap-1.5 px-3 h-9 rounded-lg text-[13px] font-semibold border transition-all ${
              isProgramWindowOpen
                ? 'bg-[#FF8C00]/20 text-[#FF8C00] border-[#FF8C00]/60 shadow-[0_0_15px_rgba(255,140,0,0.3)] ring-1 ring-[#FF8C00]/40'
                : 'bg-white/5 text-white/80 hover:text-white hover:bg-white/10 border-white/15'
            }`}
            title={
              isProgramWindowOpen
                ? 'Program Out Window is Active. Click to close or change display'
                : 'Open dedicated Program Out Window for video wall, projection, or secondary display'
            }
          >
            <Tv size={14} className={isProgramWindowOpen ? 'text-[#FF8C00] animate-pulse' : 'text-white/60'} />
            <span>Program Out</span>
            {isProgramWindowOpen ? (
              <span className="w-2 h-2 rounded-full bg-[#FF8C00] ml-0.5" />
            ) : (
              <span className="text-[10px] text-white/40 font-mono ml-0.5">2nd Disp</span>
            )}
            <span
              onClick={e => {
                e.stopPropagation();
                setIsDisplayPickerOpen(v => !v);
                setIsFileMenuOpen(false);
                setIsOutputMenuOpen(false);
                setShowPairing(false);
                // Opening the picker is a click, so the browser may ask for multi-screen access here.
                void probeDisplays();
              }}
              className="ml-1 p-0.5 hover:bg-white/10 rounded cursor-pointer"
              title="Choose which display Program Out goes to"
            >
              <ChevronDown size={12} />
            </span>
          </button>

          <AmboDropdownPortal
            open={isDisplayPickerOpen}
            anchorRef={displayPickerBtnRef}
            onClose={() => setIsDisplayPickerOpen(false)}
            className="w-72 bg-[#120d1c] border border-white/15 rounded-xl shadow-2xl p-2 text-white overflow-y-auto custom-scrollbar"
          >
              <div className="flex items-center justify-between px-2 py-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-white/40">Program Out → Display</span>
                <button onClick={() => void probeDisplays()} className="text-[10px] text-[#00DAF3] hover:underline flex items-center gap-1" title="Rescan displays">
                  <RefreshCw size={10} /> Detect
                </button>
              </div>
              {screens.length <= 1 && (
                <div className="mx-1 mb-1 px-2 py-1.5 rounded-lg text-[10.5px] leading-snug text-white/55 bg-white/5">
                  Only one display is visible{screens.length ? '' : ' yet'}. Plug in the projector/TV, then press Detect — Chrome/Edge will ask to allow window management so Stage can place Program Out on it.
                </div>
              )}
              {screens.map(scr => (
                <button
                  key={scr.index}
                  onClick={() => {
                    setTargetDisplayIndex(scr.index);
                    setIsDisplayPickerOpen(false);
                    handleToggleProgramWindow(scr.index);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between transition-colors ${
                    targetDisplayIndex === scr.index ? 'bg-[#FF8C00]/20 text-[#FF8C00]' : 'text-white/70 hover:bg-white/5'
                  }`}
                >
                  <div>
                    <div>{scr.label || `Display ${scr.index + 1}`}</div>
                    <div className="text-[9px] text-white/40">
                      {scr.width}×{scr.height} {scr.primary ? '· Primary' : '· Secondary'}
                    </div>
                  </div>
                  {targetDisplayIndex === scr.index && <Check size={12} />}
                </button>
              ))}
              {(() => {
                // Every other screen output (stage, aux, key…) gets its own display too.
                const others = outputs.filter(o => o.kind !== 'PROGRAM' && o.kind !== 'STREAM' && o.enabled);
                if (!others.length) return null;
                const cssScreens: Array<{ left: number; top: number; width: number; height: number }> = [];
                for (const sc of screens) { const k = sc.scaleFactor || 1; cssScreens[sc.index] = { left: sc.left, top: sc.top, width: Math.round(sc.width / k), height: Math.round(sc.height / k) }; }
                return (
                  <div className="mt-1.5 pt-1.5 border-t border-white/10">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-white/40 px-2 py-1">Other outputs</div>
                    {others.map(o => {
                      const isOpen = !!routerRef.current?.isOpen(o.id);
                      return (
                        <div key={o.id} className="flex items-center gap-1.5 px-2 py-1">
                          <span className="flex-1 min-w-0 truncate text-[11px] text-white/80">{o.name}</span>
                          <select value={o.screenIndex ?? ''}
                            onChange={e => {
                              const idx = e.target.value === '' ? undefined : Number(e.target.value);
                              const next = { ...o, screenIndex: idx };
                              setOutputs(prev => prev.map(x => (x.id === o.id ? next : x)));
                              if (isOpen && routerRef.current) { routerRef.current.closeWindow(o.id); routerRef.current.openWindow(next, cssScreens); }
                            }}
                            className="max-w-[120px] h-6 rounded bg-black/50 border border-white/15 text-[10px] text-white px-1">
                            <option value="" className="bg-[#120d1c]">Window</option>
                            {screens.map(sc => <option key={sc.index} value={sc.index} className="bg-[#120d1c]">{sc.label || `Display ${sc.index + 1}`}</option>)}
                          </select>
                          <button
                            onClick={() => {
                              if (!routerRef.current) return;
                              if (isOpen) routerRef.current.closeWindow(o.id);
                              else if (routerRef.current.openWindow(o, cssScreens)) routerRef.current.send(withScriptureLook(effectiveLiveStack), { elapsed: elapsedRef.current }, programTake);
                              setOutputs(prev => [...prev]);
                            }}
                            className={`h-6 px-2 rounded text-[10px] font-bold border ${isOpen ? 'text-[#FF8C00] border-[#FF8C00]/50 bg-[#FF8C00]/15' : 'text-white/70 border-white/15 hover:bg-white/10'}`}>
                            {isOpen ? 'Close' : 'Open'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
          </AmboDropdownPortal>
        </div>
        <div className="flex-1" />
        <span className="inline-flex items-center gap-2 h-[26px] px-3 rounded-full text-[11.5px] font-bold text-white border" style={{ background: 'rgba(255,140,0,0.14)', borderColor: 'rgba(255,140,0,0.5)', boxShadow: '0 0 22px rgba(255,140,0,0.3)' }}>
          <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: ORANGE }} /> ON AIR
        </span>
        <div className="flex flex-col items-end leading-none">
          <ToolbarElapsedClock getElapsedSec={getElapsedSec} />
          <span className="text-[9px] text-white/40 uppercase tracking-widest">Elapsed</span>
        </div>
        <button onClick={takeSelected} className="h-11 px-6 rounded-xl text-white font-extrabold tracking-wide text-[14.5px]" style={{ background: 'linear-gradient(135deg,#D40055,#FF8C00)', boxShadow: '0 0 22px rgba(255,140,0,0.3)' }}>
          TAKE ▸
        </button>
      </div>
      </div>

      {/* ── LOOPDECK & WATCH FOLDER CONTROL STRIP ── */}
      <div
        className="shrink-0 h-10 px-4 border-b flex items-center justify-between text-xs transition-colors"
        style={{
          borderColor: isLoopDeckActive ? 'rgba(255,140,0,0.35)' : line,
          background: isLoopDeckActive ? 'linear-gradient(90deg, rgba(212,0,85,0.12), rgba(255,140,0,0.08), rgba(0,218,243,0.06))' : 'rgba(10,7,17,0.4)',
        }}
      >
        <div className="flex items-center gap-3">
          {/* Toggle LoopDeck */}
          <button
            onClick={() => setIsLoopDeckActive(v => !v)}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider transition-all border ${
              isLoopDeckActive
                ? 'bg-gradient-to-r from-[#D40055] to-[#FF8C00] text-white border-[#FF8C00]/80 shadow-[0_0_15px_rgba(255,140,0,0.3)]'
                : 'bg-white/5 text-white/60 hover:text-white hover:bg-white/10 border-white/10'
            }`}
            title="Toggle LoopDeck Mode (Auto-advances clips/slides after N loops)"
          >
            <Repeat size={13} className={isLoopDeckActive ? 'animate-spin' : ''} style={{ animationDuration: '6s' }} />
            <span>LoopDeck {isLoopDeckActive ? 'ON' : 'OFF'}</span>
          </button>

          {/* Target Loops Count */}
          <div className="flex items-center gap-1.5 bg-black/40 px-2 py-0.5 rounded-lg border border-white/10 text-white/80">
            <span className="text-[10px] uppercase font-bold text-white/40">Loops:</span>
            <button
              onClick={() => setLoopDeckCount(c => Math.max(1, c - 1))}
              disabled={loopDeckCount <= 1}
              className="w-5 h-5 rounded hover:bg-white/10 disabled:opacity-30 font-bold flex items-center justify-center text-white"
            >
              -
            </button>
            <span className="font-mono font-bold text-cyan-300 px-1">{loopDeckCount}x</span>
            <button
              onClick={() => setLoopDeckCount(c => Math.min(50, c + 1))}
              className="w-5 h-5 rounded hover:bg-white/10 font-bold flex items-center justify-center text-white"
            >
              +
            </button>
          </div>

          {/* Mode: Sequential vs Random */}
          <div className="flex items-center rounded-lg bg-black/40 p-0.5 border border-white/10">
            <button
              onClick={() => setLoopDeckMode('sequential')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all ${
                loopDeckMode === 'sequential'
                  ? 'bg-white/15 text-white border border-white/20'
                  : 'text-white/40 hover:text-white'
              }`}
              title="Sequential Mode: advances slides in order"
            >
              Sequential
            </button>
            <button
              onClick={() => setLoopDeckMode('random')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition-all ${
                loopDeckMode === 'random'
                  ? 'bg-pink-600/30 text-pink-200 border border-pink-500/40 shadow-sm'
                  : 'text-white/40 hover:text-white'
              }`}
              title="Random Selection Mode: every clip is randomly selected after finishing loops"
            >
              <Shuffle size={11} />
              Random
            </button>
          </div>

          {/* Watch Folder Connection */}
          <div className="flex items-center gap-1.5">
            {watchFolderName ? (
              <div className="flex items-center gap-2 bg-purple-950/40 border border-purple-500/40 px-2.5 py-1 rounded-lg text-purple-200 text-xs">
                <Film size={12} className="text-purple-300" />
                <span className="font-semibold truncate max-w-[150px]">📁 {watchFolderName}</span>
                <span className="text-[9px] bg-purple-500/20 px-1.5 py-0.2 rounded text-purple-300 font-mono">WATCHING</span>
                <button
                  onClick={handleDisconnectWatchFolder}
                  className="hover:text-red-400 ml-0.5"
                  title="Disconnect watch folder"
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <button
                onClick={handleConnectWatchFolder}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 hover:text-white text-xs font-medium transition-colors"
                title="Connect Presentation to a Watch Folder on your computer"
              >
                <FolderOpen size={12} className="text-amber-400" />
                <span>Connect Watch Folder</span>
              </button>
            )}
          </div>
        </div>

        {/* Live Loop Status HUD */}
        {isLoopDeckActive && (
          <div className="flex items-center gap-3">
            {liveSlideObj && (
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-white/40 uppercase tracking-widest font-bold">Current Clip:</span>
                <span className="text-xs font-semibold text-white/90 truncate max-w-[140px] font-mono">
                  {liveSlideObj.label || 'Slide'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[11px] font-mono font-bold">
                  Loop {currentSlideLoops} of {loopDeckCount}
                </span>
              </div>
            )}
            <button
              onClick={handleLoopDeckAdvance}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-all"
              title="Immediately advance to next slide / random clip"
            >
              <SkipForward size={12} />
              <span>Next</span>
            </button>
          </div>
        )}
      </div>

      {/* ── ANNOUNCEMENTS ROW (phone uploads from departments, leadership, volunteers, guests) ── */}
      <AmboAnnouncementsStrip
        orgId={currentProject.scope === 'ORGANIZATION' ? currentProject.organizationId : undefined}
        orgName={currentProject.organizationName}
        onTakeVisual={takeAnnouncement}
        onStopVisual={stopAnnouncement}
        onSendAudio={sendAnnouncementAudio}
        onStopAudio={stopAnnouncementAudio}
        onAddToShow={addAnnouncementToShow}
        onLinkOrg={() => setIsProjectSwitcherOpen(true)}
      />

      {/* ── TOP SECTION (Slide Grid + Left Library + Right Monitors/Inspector) ── */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LIBRARY + PLAYLISTS */}
        <aside className="w-56 border-r overflow-y-auto min-w-0 flex-none" style={{ borderColor: line, background: 'rgba(0,0,0,0.18)' }}>
          <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2">
            <span className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/40">Library</span>
            <button
              onClick={() => setIsNewShowModalOpen(true)}
              className="p-1 rounded hover:bg-white/10 text-white/50 hover:text-white transition-colors"
              title="Create New Presentation or Playlist (+)"
            >
              <Plus size={13} />
            </button>
          </div>
          <div className="px-2">
            {library.map(sh => (
              <button key={sh.id} {...showListMenu.bind(sh)} onClick={() => setActiveShowId(sh.id)}
                className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[12.5px] text-left transition-colors"
                style={{ background: sh.id === activeShowId ? glass : 'transparent', color: sh.id === activeShowId ? '#fff' : 'rgba(255,255,255,0.7)', fontWeight: sh.id === activeShowId ? 600 : 400 }}>
                <span className="w-4 text-center text-white/40">{sh.kind === 'SONG' ? '♪' : sh.kind === 'SCRIPTURE' ? '✦' : sh.kind === 'MEDIA' ? '◈' : '▤'}</span>
                <span className="truncate">{sh.title}</span>
              </button>
            ))}
          </div>
          <div className="h-px mx-3 my-2.5" style={{ background: line }} />
          <div className="flex items-center justify-between px-3.5 pb-1.5">
            <span className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/40">Playlist · Sunday</span>
            <button
              onClick={() => setIsNewShowModalOpen(true)}
              className="p-1 rounded hover:bg-white/10 text-white/50 hover:text-white transition-colors"
              title="Add to Playlist (+)"
            >
              <Plus size={12} />
            </button>
          </div>
          <div
            className="px-2 pb-3 ml-3 border-l min-h-[28px]"
            style={{ borderColor: line }}
            onDragOver={e => { if (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('application/json')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
            onDrop={handleDropOnPlaylist}
            title="Drop media here to add it to the plan"
          >
            {playlist.map(pi => (
              <button key={pi.id} {...planMenu.bind(pi)} onClick={() => setActiveShowId(pi.show.id)}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[12px] text-left transition-colors"
                style={{ background: pi.live ? 'linear-gradient(90deg, rgba(255,140,0,0.16), transparent)' : pi.show.id === activeShowId ? glass : 'transparent', color: pi.live ? '#fff' : 'rgba(255,255,255,0.6)', boxShadow: pi.live ? `inset 2px 0 0 ${ORANGE}` : undefined }}>
                <span className="w-1.5 h-1.5 rounded-full flex-none" style={{ background: pi.live ? ORANGE : 'rgba(255,255,255,0.25)', boxShadow: pi.live ? '0 0 8px rgba(255,140,0,0.6)' : undefined }} />
                <span className="truncate flex-1">{pi.title}</span>
                <span className="font-mono text-[9px] text-white/35">{fmt(pi.plannedSec)}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* SLIDE GRID (the hero) */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden" style={{ background: 'radial-gradient(120% 80% at 50% -10%, rgba(107,0,153,0.10), transparent 55%)' }}>
          <div className="flex items-center gap-3 px-4.5 py-3 border-b flex-wrap" style={{ borderColor: line, paddingLeft: 18, paddingRight: 18 }}>
            <div className="leading-tight mr-1">
              <div className="font-semibold text-[18px]" style={{ fontFamily: 'Palatino Linotype, Palatino, Georgia, serif' }}>{activeShow.title}</div>
              <div className="text-[11.5px] text-white/45">{activeShow.author ? `${activeShow.author} · ` : ''}{slides.length} slides</div>
            </div>
            {activeShow.arrangement && (
              <span className="font-mono text-[10px] px-2 py-0.5 rounded" style={{ color: LILAC, background: 'rgba(208,188,255,0.1)', border: '1px solid rgba(208,188,255,0.28)' }}>
                {activeShow.arrangement.join(' · ')}
              </span>
            )}
            <div className="flex-1" />

            {/* Action buttons */}
            <div className="flex items-center gap-2">
              {/* + Add Slide button — inserts in sequential order after the last slide */}
              <button
                onClick={() => handleAddSlide(slides.length - 1)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-white font-bold text-[11px] transition-all hover:brightness-110 shadow-lg"
                style={{ background: BRAND, boxShadow: '0 4px 14px rgba(212,0,85,0.3)' }}
                title="Add a new slide to the end of this presentation (sequential order)"
              >
                <Plus size={13} />
                <span>Add Slide</span>
              </button>

              {/* Template dropdown — change the selected slide's template (or scripture look) with thumbnails */}
              <button
                ref={tplBtnRef}
                onClick={() => { if (tplMenu?.fromToolbar) setTplMenu(null); else openTplMenu(selected, anchorOf(tplBtnRef.current), true); }}
                aria-haspopup="dialog"
                aria-expanded={!!tplMenu?.fromToolbar}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all hover:bg-white/10"
                style={{ borderColor: tplMenu?.fromToolbar ? 'rgba(208,188,255,0.6)' : 'rgba(208,188,255,0.35)', background: 'rgba(208,188,255,0.12)', color: LILAC }}
                title="Change this slide's template — your words carry over"
              >
                <LayoutTemplate size={13} />
                <span className="max-w-[120px] truncate">{(() => {
                  const sl = slides[selected]; const k = slideKindOf(sl);
                  if (k === 'template') { const c = sl!.layers.find(l => l.content.kind === 'TELA_TEMPLATE')!.content as TemplateContent; return templateById(c.templateId)?.name ?? 'Template'; }
                  return k === 'scripture' ? 'Scripture look' : 'Template';
                })()}</span>
                <ChevronDown size={12} />
              </button>

              {/* Router Receiver button */}
              <button
                onClick={() => setRouterReceiverOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all hover:bg-white/10"
                style={{
                  borderColor: 'rgba(124,156,232,0.4)',
                  background: 'rgba(124,156,232,0.12)',
                  color: '#7c9ce8',
                }}
                title="Open Universal Router Receiver for NDI and Video Feeds"
              >
                <Radio size={13} className="text-[#7c9ce8]" />
                <span>Router Receiver</span>
              </button>

              {/* Slide Inspector Toggle */}
              <button
                onClick={() => setInspectorOpen(prev => !prev)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition-all"
                style={{
                  borderColor: inspectorOpen ? CYAN : line,
                  background: inspectorOpen ? 'rgba(0,218,243,0.15)' : glass,
                  color: inspectorOpen ? '#fff' : 'rgba(255,255,255,0.7)',
                }}
                title="Toggle Slide &amp; Layer Inspector"
              >
                <Sliders size={13} className={inspectorOpen ? 'text-[#00DAF3]' : ''} />
                <span>Inspector</span>
              </button>

              {/* Output placement toggle */}
              <span className="inline-flex gap-0.5 p-0.5 rounded-lg border" style={{ borderColor: line, background: glass }} title="Where the audience output shows">
                {(['right', 'top'] as const).map(p => (
                  <button key={p} onClick={() => setPlacement(p)} className="px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize"
                    style={{ background: placement === p ? 'rgba(255,255,255,0.10)' : 'transparent', color: placement === p ? '#fff' : 'rgba(255,255,255,0.5)' }}>
                    {p === 'right' ? '▤ Right' : '▙ Top'}
                  </button>
                ))}
              </span>

              {/* Edit in Tela */}
              <button onClick={() => openEditor(selected)} className="w-8 h-8 grid place-items-center rounded-lg border text-white/60 hover:text-white" style={{ borderColor: line, background: glass }} title={`Edit slide in ${CANVAS_BRAND}`}>
                <Pencil size={14} />
              </button>
            </div>
          </div>

          {multiviewCollapsed && placement === 'top' && (
            <div className="grid gap-3.5 px-4.5 pt-4 pb-1 border-b" style={{ gridTemplateColumns: '1.5fr 1fr', borderColor: line, paddingLeft: 18, paddingRight: 18 }}>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] mb-1.5" style={{ color: ORANGE }}>● Audience Output</div>
                <div className="rounded-xl overflow-hidden border-2" style={{ borderColor: 'rgba(255,140,0,0.75)', boxShadow: '0 0 22px rgba(255,140,0,0.28)' }}>
                  <OutputMonitor stack={effectiveLiveStack} aspect={programAspect} audio={!isBlackout} fit={programFit} transform={programTransform} take={programTake} />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: CYAN }}>Preview · Next</span>
                    {previewClearingMask.size > 0 && (
                      <span className="text-[8px] font-mono px-1 rounded bg-[#00DAF3]/20 text-[#00DAF3]">
                        {previewClearingMask.size} CLR
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={clearPreviewAll}
                      className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[#00DAF3]/15 text-[#00DAF3] hover:bg-[#00DAF3]/25 transition-colors"
                      title="Clear all preview layers"
                    >
                      Clr All
                    </button>
                    <button
                      onClick={clearPreviewSlide}
                      className="px-1 py-0.5 rounded text-[9px] text-white/50 hover:text-white transition-colors"
                      title="Clear preview slide"
                    >
                      Slide
                    </button>
                    <button
                      onClick={clearPreviewBackground}
                      className="px-1 py-0.5 rounded text-[9px] text-white/50 hover:text-white transition-colors"
                      title="Clear preview background"
                    >
                      BG
                    </button>
                    <button
                      onClick={clearPreviewScripture}
                      className="px-1 py-0.5 rounded text-[9px] text-[#E3C57E]/70 hover:text-[#E3C57E] transition-colors"
                      title="Clear preview scripture"
                    >
                      Scr
                    </button>
                    {previewClearingMask.size > 0 && (
                      <button
                        onClick={() => handleResetBus('PREVIEW')}
                        className="px-1 py-0.5 rounded text-[9px] text-white/40 hover:text-white transition-colors"
                        title="Reset preview clearing"
                      >
                        <RotateCcw size={9} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="rounded-xl overflow-hidden border" style={{ borderColor: 'rgba(0,218,243,0.4)' }}>
                  <OutputMonitor stack={previewStack} aspect={programAspect} fit={programFit} transform={programTransform} />
                </div>
              </div>
            </div>
          )}

          <div
            className={`flex-1 overflow-y-auto p-4.5 select-none relative transition-all ${
              isDraggingOverDeck ? 'ring-2 ring-[#00DAF3] bg-[#00DAF3]/5' : ''
            }`}
            style={{ padding: 18 }}
            {...canvasMenu.bind()}
            onDragEnter={e => {
              e.preventDefault();
              if (draggingSlideRef.current === null) setIsDraggingOverDeck(true);
            }}
            onDragOver={e => {
              e.preventDefault();
              if (draggingSlideRef.current !== null) { e.dataTransfer.dropEffect = 'move'; setInsertAt(slides.length); return; }
              e.dataTransfer.dropEffect = 'copy';
              if (!isDraggingOverDeck) setIsDraggingOverDeck(true);
            }}
            onDragLeave={e => {
              // Only clear if leaving the canvas container itself
              if (e.currentTarget === e.target) {
                setIsDraggingOverDeck(false);
              }
            }}
            onDrop={handleDropOnPresentationDeck}
          >
            {dropNote && (
              <div className="sticky top-0 z-40 mb-2 px-3 py-2 rounded-lg text-[11px] flex items-start gap-2 border border-[#FF8C00]/30 bg-[#1a0f05]/95 text-[#FFD9A0]" role="status">
                <span className="flex-1">{dropNote}</span>
                <button type="button" onClick={() => showDropNote(null)} className="text-white/50 hover:text-white" aria-label="Dismiss">x</button>
              </div>
            )}
            {isDraggingOverDeck && (
              <div className="absolute inset-4 rounded-2xl border-2 border-dashed border-[#00DAF3] bg-black/70 backdrop-blur-md z-30 flex flex-col items-center justify-center pointer-events-none gap-2">
                <Video size={36} className="text-[#00DAF3] animate-bounce" />
                <div className="text-white font-bold text-base">Drop Desktop Media to Add Slides</div>
                <div className="text-white/50 text-xs">Supports Videos (.mp4, .mov), Photos (.png, .jpg), and Audio (.mp3, .wav)</div>
              </div>
            )}

            {/* Presentation timeline — timed slideshow strip above the slides. */}
            <AmboPresentationTimeline
              show={activeShow}
              slides={slides}
              selected={selected}
              liveSlideId={liveSlideId}
              playheadSec={timelinePlayhead}
              loop={timelineLoop}
              onToggleLoop={() => setTimelineLoop(v => !v)}
              onPlay={playTimeline}
              onStop={stopTimeline}
              onSelect={setSelected}
              onTake={i => { setSelected(i); if (slides[i]) take(slides[i]); }}
              onSetDefaultSec={setPresentationDefaultSec}
              onSetSlideSec={setSlideDurationSec}
              onReorder={reorderSlide}
              onDropAt={handleDropOnTimeline}
              onSendToFabula={handleSendPresentationToFabula}
              thumbFor={sl => sl.thumb || (() => { const l = sl.layers.find(x => x.content.kind === 'IMAGE'); return l ? (l.content as { src: string }).src : undefined; })()}
            />

            {/* Active Video Transport Bar (Scrubber, Volume, Loop, Restart) */}
            {programVideo && (
              <div className="mb-3 rounded-xl overflow-hidden border border-white/15 shadow-xl flex-none">
                <AmboVideoTransportBar
                  videoContent={programVideo}
                  label={liveSlideObj?.label || 'Program Video'}
                  isLive
                  onUpdateContent={patch => patchVideoContent(programVideo.src, patch)}
                />
              </div>
            )}
            {previewVideo && previewVideo.src !== programVideo?.src && (
              <div className="mb-3 rounded-xl overflow-hidden border border-white/15 shadow-xl flex-none">
                <AmboVideoTransportBar
                  videoContent={previewVideo}
                  label={previewSlide?.label || 'Preview Video'}
                  isLive={false}
                />
              </div>
            )}

            {/* Presentation Deck Toolbar: Sequential Flow vs Group by Type, and Type Filters */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 px-2 py-1.5 rounded-lg border border-white/10 bg-white/[0.03]">
              <div className="flex items-center gap-2">
                <div className="flex items-center rounded-md p-0.5 bg-black/40 border border-white/10 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setDeckGroupingMode('sequential')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition-all ${
                      deckGroupingMode === 'sequential'
                        ? 'bg-[#00DAF3] text-black shadow'
                        : 'text-white/60 hover:text-white'
                    }`}
                    title="Sequential order is the primary presentation flow (1, 2, 3...)"
                  >
                    <span>1 2 3</span>
                    <span>Sequential Flow</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeckGroupingMode('grouped')}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition-all ${
                      deckGroupingMode === 'grouped'
                        ? 'bg-[#D0BCFF] text-black shadow'
                        : 'text-white/60 hover:text-white'
                    }`}
                    title="Organize deck view with grouped section headers"
                  >
                    <span>::</span>
                    <span>Group by Type</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSlideNames(v => !v)}
                  className={`px-2.5 py-1 rounded-md border text-[10px] font-bold transition-all ${showSlideNames ? 'bg-[#00DAF3]/20 border-[#00DAF3]/50 text-[#00DAF3]' : 'border-white/10 text-white/50 hover:text-white'}`}
                  title="Show each slide's name / file name under its card"
                >Names</button>
                <button
                  type="button"
                  onClick={() => setShowTimeline(v => !v)}
                  className={`px-2.5 py-1 rounded-md border text-[10px] font-bold transition-all ${showTimeline ? 'bg-[#FF8C00]/20 border-[#FF8C00]/50 text-[#FF8C00]' : 'border-white/10 text-white/50 hover:text-white'}`}
                  title="Slideshow timeline: slide order, how long each shows, total runtime"
                >Timeline</button>
              </div>

              {/* Type Filter Pills */}
              <div className="flex items-center gap-1">
                {(['all', 'lyrics', 'scripture', 'media', 'audio'] as const).map(tf => {
                  const count = deckFilterCounts[tf];
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setDeckTypeFilter(tf)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold capitalize transition-all ${
                        deckTypeFilter === tf
                          ? 'bg-white/20 text-white shadow-sm border border-white/30'
                          : 'text-white/40 hover:text-white/80'
                      }`}
                    >
                      {tf} <span className="opacity-60 text-[9px]">({count})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Slideshow timeline: drag blocks to reorder, set how long each slide shows (seconds; 0 = manual advance) */}
            {showTimeline && slides.length > 0 && (() => {
              const durOf = (sl: Slide) => sl.advanceAfterSec || 0;
              const total = slides.reduce((a, sl) => a + durOf(sl), 0);
              const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;
              const setDur = (id: string, sec: number | undefined) =>
                setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: sh.slides.map(sl => (sl.id === id ? { ...sl, advanceAfterSec: sec } : sl)) })));
              const nameOf = (sl: Slide, i: number) => sl.label || `Slide ${i + 1}`;
              return (
                <div className="mb-3 rounded-lg border border-white/10 bg-black/30 px-2 pt-1.5 pb-2" onDragOver={e => { if (draggingSlideRef.current !== null) { e.preventDefault(); e.stopPropagation(); } }}
                  onDrop={e => { if (draggingSlideRef.current !== null) { e.preventDefault(); e.stopPropagation(); const from = draggingSlideRef.current; draggingSlideRef.current = null; setInsertAt(null); reorderSlide(from, slides.length); } }}>
                  <div className="flex items-center justify-between mb-1.5 text-[9px] font-bold uppercase tracking-[0.12em] text-white/40">
                    <span>Timeline · drag to reorder</span>
                    <span className="font-mono normal-case tracking-normal text-white/60">{slides.length} slides · {total > 0 ? `${fmt(total)} timed` : 'manual advance'}</span>
                  </div>
                  <div className="flex gap-1 overflow-x-auto custom-scrollbar pb-1">
                    {slides.map((s, i) => {
                      const d = durOf(s);
                      const isLive = s.id === liveSlideId;
                      const isSel = i === selected;
                      return (
                        <div key={s.id}
                          onMouseDown={e => beginSlideDrag(e, i, 6)}
                          {...peekHandlers(i)}
                          onDragOver={e => {
                            if (draggingSlideRef.current === null) return;
                            e.preventDefault(); e.stopPropagation();
                            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                            setInsertAt(insertionIndexFor(i, e.clientX - r.left, r.width));
                          }}
                          onDrop={e => {
                            if (draggingSlideRef.current === null) return;
                            e.preventDefault(); e.stopPropagation();
                            const from = draggingSlideRef.current; draggingSlideRef.current = null;
                            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                            setInsertAt(null);
                            reorderSlide(from, insertionIndexFor(i, e.clientX - r.left, r.width));
                          }}
                          data-tl-slide={i}
                          onClick={() => { if (!suppressCardClickRef.current) selectSlide(i); }}
                          onDoubleClick={() => take(s)}
                          title={`${i + 1}. ${nameOf(s, i)} — click to preview, double-click to take live`}
                          className="relative flex-none rounded-md border cursor-grab active:cursor-grabbing select-none overflow-hidden"
                          style={{
                            width: Math.max(72, Math.min(260, d * 10 || 72)),
                            borderColor: isLive ? ORANGE : isSel ? CYAN : 'rgba(255,255,255,0.14)',
                            background: isLive ? 'rgba(255,140,0,0.16)' : isSel ? 'rgba(0,218,243,0.12)' : 'rgba(255,255,255,0.04)',
                            boxShadow: insertAt === i ? `inset 3px 0 0 ${CYAN}` : insertAt === slides.length && i === slides.length - 1 ? `inset -3px 0 0 ${CYAN}` : undefined,
                          }}>
                          <div className="px-1.5 pt-1 text-[9px] font-mono font-black text-white/80 truncate">{i + 1}{isLive ? ' · LIVE' : ''}</div>
                          <div className="px-1.5 text-[9px] text-white/60 truncate flex items-center gap-1">{s.color && <span className="w-1.5 h-1.5 rounded-full flex-none" style={{ background: s.color }} />}{nameOf(s, i)}</div>
                          <div className="px-1 pt-0.5">{gripBar(i, '')}</div>
                          <div className="px-1 pb-1 pt-0.5 flex items-center gap-0.5" onClick={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}>
                            <input
                              type="number" min={0} max={3600} value={d || ''} placeholder="0"
                              onChange={e => setDur(s.id, +e.target.value > 0 ? Math.min(3600, +e.target.value) : undefined)}
                              className="w-9 bg-black/40 border border-white/10 rounded px-1 text-[9px] font-mono text-white/80"
                              title="Seconds this slide stays up before advancing (0 = manual)"
                            />
                            <span className="text-[8px] text-white/35">sec</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
              {slides.map((s, i) => {
                if (!slideMatchesDeckFilter(s, deckTypeFilter)) return null;
                const isLive = s.id === liveSlideId;
                const prevGroup = i > 0 ? slides[i - 1].group : undefined;
                const showHeader = Boolean(deckGroupingMode === 'grouped' && s.group && s.group !== prevGroup);
                const insertEdge: 'left' | 'right' | null =
                  insertAt === i ? 'left' : insertAt === slides.length && i === slides.length - 1 ? 'right' : null;
                const loopBadge = isLive && isLoopDeckActive ? `(${currentSlideLoops}/${loopDeckCount})` : null;

                return (
                  <DeckSlideCard
                    key={s.id}
                    slide={s}
                    index={i}
                    isLive={isLive}
                    isSel={i === selected}
                    isDragOver={dragOverIndex === i}
                    isDragging={dragGhostIdx === i}
                    insertEdge={insertEdge}
                    isRenaming={renamingIdx === i}
                    showHeader={showHeader}
                    showSlideNames={showSlideNames}
                    deckGroupingMode={deckGroupingMode}
                    loopBadge={loopBadge}
                    slideMenuBind={slideMenu.bind}
                    actionsRef={deckSlideActionsRef}
                  />
                );
              })}
            </div>
          </div>

          {/* layer bar — the media-server identity, ProPresenter-subtle */}
          <div className="flex items-center gap-2 px-4.5 py-2.5 border-t overflow-x-auto flex-none" style={{ borderColor: line, background: 'rgba(0,0,0,0.22)', paddingLeft: 18, paddingRight: 18 }}>
            <span className="text-[9px] uppercase tracking-[0.12em] text-white/40 flex-none">Layers</span>
            {LAYER_ORDER.map(slot => {
              const on = liveSlots.has(slot);
              return (
                <span key={slot} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[10px] flex-none border" style={{ borderColor: on ? line2 : line, background: on ? glass : 'transparent', color: on ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.35)' }}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: slot === 'scripture' ? GOLD : slot === 'background' ? CYAN : slot === 'prop' ? '#D40055' : on ? LILAC : 'rgba(255,255,255,0.2)' }} />
                  {LAYER_LABEL[slot]}
                </span>
              );
            })}
          </div>
        </div>

        {/* RIGHT: only the audience output preview remains here, and only when
            the multiview is collapsed with placement 'right'. The media bin
            moved into the library (Visualizers / Live Feeds tabs) and the
            output toggles into the multiview. */}
        {multiviewCollapsed && placement === 'right' && (
          <>
            <div
              onMouseDown={startRightResize}
              className="w-1.5 hover:w-2 bg-black/60 hover:bg-[#00DAF3]/40 cursor-ew-resize transition-all border-l border-r flex items-center justify-center group flex-none z-10"
              style={{ borderColor: line }}
              title="Drag to resize right panel"
            >
              <div className="w-1 h-12 rounded-full bg-white/20 group-hover:bg-[#00DAF3] transition-colors" />
            </div>
            <aside
              className="border-l overflow-y-auto flex flex-col min-w-0 flex-none"
              style={{ width: `${rightWidth}px`, borderColor: line, background: 'rgba(0,0,0,0.16)' }}
            >
              {renderOutputPreview()}
            </aside>
          </>
        )}

        {/* 4th Column: Slide & Layer Inspector */}
        {inspectorOpen && (
          <AmboInspector
            slide={slides[selected] ?? null}
            onUpdateSlide={handleUpdateSlide}
            onClose={() => setInspectorOpen(false)}
            nativeSources={nativeSources}
            onScanNdi={handleScanNdi}
            isScanningNdi={isScanningNdi}
            onTakeSlide={take}
          />
        )}
      </div>

      {/* ── AUDIO PLAYLIST BUS — independent of the layer stack ── */}
      <AmboAudioBus
        deckOpen={playerMode === 'expanded'}
        onToggleDeck={() => setPlayerMode(m => (m === 'expanded' ? 'compact' : 'expanded'))}
        controlsSlot={<><AmboMixer /><AmboOutputFitControl outputs={outputs} setOutputs={setOutputs} /><AmboAutoScriptureControl /><AmboLyricsControl live={liveLyrics} onSet={setLyricsLayer} /></>} />

      {/* ── BROADCAST PER-TRACK DJ AUDIO PLAYER & HORIZONTAL WAVEFORM ── */}
      {activeDjTrack && (
        <div className="flex-none z-20">
          <AmboDJTrackPlayer
            key={`${activeDjTrack.id || activeDjTrack.title}:${(activeDjTrack as any).__seq ?? 0}`}
            track={activeDjTrack}
            attachedToBus
            onClose={() => {
              setPlayerMode('compact');
              setIsDjLiveOnProgram(false);
              setIsDjCuedInPreview(false);
            }}
            isLiveOnProgram={isDjLiveOnProgram}
            onTakeToProgram={() => {
              setIsDjLiveOnProgram(true);
              setIsDjCuedInPreview(false);
            }}
            isCuedInPreview={isDjCuedInPreview}
            onCueToPreview={() => {
              setIsDjCuedInPreview(true);
            }}
            autoPlay={true}
            visualizerEnabled={djVisualizerEnabled}
            onToggleVisualizer={() => setDjVisualizerEnabled(v => !v)}
            visualizerMode={djVisualizerMode}
            onSetVisualizerMode={setDjVisualizerMode}
          />
        </div>
      )}

      {/* ── DRAGGABLE HORIZONTAL SPLITTER 1 (Resizes Horizontal Multiview) ── */}
      {!multiviewCollapsed && (
        <div
          onMouseDown={startMultiviewResize}
          className="h-1.5 hover:h-2 bg-black/60 hover:bg-[#00DAF3]/40 cursor-ns-resize transition-all border-t border-b flex items-center justify-center group flex-none z-10"
          style={{ borderColor: line }}
          title="Drag to resize Horizontal Multiview"
        >
          <div className="w-12 h-1 rounded-full bg-white/20 group-hover:bg-[#00DAF3] transition-colors" />
        </div>
      )}

      {/* ── INDEPENDENT HORIZONTAL MULTIVIEW PANEL (Resizable on top of media library) ── */}
      <AmboHorizontalMultiview
        liveStack={effectiveLiveStack}
        previewStack={previewStack}
        liveSlide={liveSlideObj}
        previewSlide={previewSlide}
        nextSlide={nextSlide}
        getElapsedSec={getElapsedSec}
        outputs={outputs}
        onToggleOutput={toggleOutput}
        onProbeDisplays={probeDisplays}
        displaysCount={screens.length}
        isCollapsed={multiviewCollapsed}
        onToggleCollapse={toggleMultiviewCollapsed}
        onTakePreview={takeSelected}
        onClearProgram={clearAll}
        onToggleBlackout={() => setIsBlackout(v => !v)}
        height={multiviewHeight}
        isBlackout={isBlackout}
        isMasterProgramOn={isMasterProgramOn}
        activeTransition={activeTransition}
        programTake={programTake}
        partySession={partySession}
        partyDevices={partyDevices}
        onOpenPartyModal={() => setIsPartyModalOpen(true)}
        onToggleMasterSync={() => setMasterSync(!partySession?.masterSyncEngaged)}
        onAssignDeviceDuty={(devId, dutyType) => {
          const dev = partyDevices.find(d => d.deviceId === devId);
          if (dev) {
            let newDuty: any = { dutyType, title: 'Stage Output' };
            if (dutyType === 'AMBO_PROGRAM') newDuty = { dutyType, title: 'Stage Program Out', subtitle: 'Live Audience Feed' };
            else if (dutyType === 'AMBO_STAGE') newDuty = { dutyType, title: 'Stage Confidence', subtitle: 'Speaker Notes & Clock' };
            else if (dutyType === 'CHORA_PLAYLIST') newDuty = { dutyType, title: 'Chora Lounge Mix', subtitle: 'Ambient Music' };
            else if (dutyType === 'REELLO_VIDEO') newDuty = { dutyType, title: 'Reello Highlight Reel', subtitle: 'Video Loop' };
            else if (dutyType === 'AMBIENT_SIGNAGE') newDuty = { dutyType, title: 'Welcome Screen', subtitle: 'Ambient Visualizer' };
            assignDeviceDuty(devId, newDuty);
          }
        }}
        onToggleDeviceSlave={(devId, isSlaved) => setDeviceSlaved(devId, isSlaved)}
        onToggleDeviceMute={(devId, isMuted) => setDeviceAudioMute(devId, isMuted)}
        onPingDevice={(devId) => pingDevice(devId)}
      />

      {/* ── DRAGGABLE HORIZONTAL SPLITTER 2 (Resizes Tabbed Media Library) ── */}
      {!libraryCollapsed && (
        <div
          onMouseDown={startBottomResize}
          className="h-1.5 hover:h-2 bg-black/60 hover:bg-[#00DAF3]/40 cursor-ns-resize transition-all border-t border-b flex items-center justify-center group flex-none z-10"
          style={{ borderColor: line }}
          title="Drag to resize Tabbed Media Library"
        >
          <div className="w-12 h-1 rounded-full bg-white/20 group-hover:bg-[#00DAF3] transition-colors" />
        </div>
      )}

      {/* ── INDEPENDENT TABBED MEDIA LIBRARY PANEL (Docked across the bottom) ── */}
      <div
        className="flex flex-col flex-none min-h-0 overflow-hidden"
        style={{ height: libraryCollapsed ? 'auto' : `${bottomHeight}px` }}
      >
        <AmboTabbedLibrary
          activeTab={activeLibraryTab}
          onSelectTab={handleSelectLibraryTab}
          onPreviewSource={handlePreviewSource}
          onProgramSource={handleProgramSource}
          onFireScripture={fireScripture}
          onCueScripture={cueScriptureToPreview}
          onInsertScriptureSlide={handleInsertScriptureSlide}
          onPlayAudioTrack={track => {
            setActiveDjTrack(track);
            setIsDjLiveOnProgram(false);
            setIsDjCuedInPreview(true);
          }}
          onCueAudioTrack={track => {
            setActiveDjTrack(track);
            setIsDjLiveOnProgram(false);
            setIsDjCuedInPreview(true);
          }}
          onTakeAudioTrack={track => {
            const isSameAsDj = activeDjTrack && (
              activeDjTrack.id === track.id ||
              (activeDjTrack.url && track.url && activeDjTrack.url === track.url) ||
              activeDjTrack.title === track.title
            );
            const cur = audioBus.state.queue[audioBus.state.index];
            const isSameAsBus = cur && (cur.id === track.id || (cur.url && track.url && cur.url === track.url) || cur.title === track.title);
            if (!isSameAsDj && !isSameAsBus) {
              setActiveDjTrack(track);
            }
            setIsDjLiveOnProgram(true);
            setIsDjCuedInPreview(false);
            setDjVisualizerEnabled(true);
            if (lyricsFor(track).length > 0) {
              setLyricsProgram({ wantLive: true, source: isSameAsBus ? 'bus' : 'dj' });
            }
          }}
          onInsertAudioSlide={handleCreateAudioSlide}
          onInsertMediaSlide={handleInsertMediaSlide}
          onInsertFolderSlides={(_name, items) => {
            const newSlides = folderPayloadMedia({ items }).map(slideFromMedia).filter((x): x is Slide => !!x);
            if (newSlides.length === 0) return;
            setLibrary(libs => libs.map(sh => (sh.id !== activeShow.id ? sh : { ...sh, slides: [...sh.slides, ...newSlides] })));
            setSelected(slides.length);
          }}
          currentPlayingAudioId={activeDjTrack?.id}
          nativeSources={nativeSources}
          onScanNdi={handleScanNdi}
          isScanningNdi={isScanningNdi}
          currentLiveInputId={live.background?.content?.kind === 'LIVE' ? live.background.content.inputId : (live.background?.content?.kind === 'GENERATOR' ? live.background.content.mode : live.background?.content?.kind === 'SHADER' ? live.background.content.src : null)}
          currentPreviewInputId={cuedPreviewSourceId}
          shows={library}
          activeShowId={activeShowId}
          onSelectShow={setActiveShowId}
          onInsertTemplateSlide={handleInsertTemplateSlide}
          isScriptureLive={!!live.scripture}
          liveScriptureRef={live.scripture?.content.kind === 'SCRIPTURE' ? live.scripture.content.reference : undefined}
          cuedScriptureRef={previewScriptureOverride?.reference}
          activeTransition={activeTransition}
          transitionDurationSec={transitionDurationSec}
          onSelectTransition={handleSelectTransition}
          onChangeTransitionDuration={handleChangeTransitionDuration}
          isCollapsed={libraryCollapsed}
          onToggleCollapse={toggleLibraryCollapsed}
          className="flex-1 min-h-0"
        />
      </div>

      {/* Universal Router Receiver Modal */}
      <AmboRouterReceiver
        isOpen={routerReceiverOpen}
        onClose={() => setRouterReceiverOpen(false)}
        nativeSources={nativeSources}
        onScanNdi={handleScanNdi}
        isScanningNdi={isScanningNdi}
        networkDiagnosis={networkDiagnosis}
        selectedSlide={slides[selected] ?? null}
        slides={slides}
        onRouteToSlide={handleRouteToSlide}
        onRouteToLive={(id, label) => setLiveBackgroundInput(id, label)}
        onRouteToPreview={(id, label) => handlePreviewSource({ id, name: label, kind: 'LIVE', inputId: id })}
        currentLiveInputId={live.background?.content?.kind === 'LIVE' ? live.background.content.inputId : null}
        currentPreviewInputId={cuedPreviewSourceId}
      />

      {/* Platform-standard Context Menus */}
      {slideMenu.node}
      {slidePeek && slides[slidePeek.idx] && dragGhostIdx === null && (
        <SlideHoverPeek slide={slides[slidePeek.idx]} index={slidePeek.idx} aspect={programAspect} at={slidePeek} />
      )}
      {dragGhostIdx !== null && slides[dragGhostIdx] && (
        <div ref={dragGhostRef} className="fixed left-0 top-0 z-[9995] pointer-events-none w-[132px] rounded-lg overflow-hidden border-2 shadow-2xl" style={{ borderColor: '#7CC8FF', transform: 'translate3d(-9999px,-9999px,0)', willChange: 'transform' }}>
          <div className="relative aspect-video bg-black"><AmboSlideStill slide={slides[dragGhostIdx]} className="absolute inset-0 w-full h-full object-cover" /></div>
          <div className="px-1.5 py-0.5 text-[9.5px] font-semibold text-white bg-black/85 truncate">{dragGhostIdx + 1}. {slides[dragGhostIdx].label || `Slide ${dragGhostIdx + 1}`}</div>
        </div>
      )}
      {detailsIdx !== null && slides[detailsIdx] && (
        <AmboSlideDetails
          slide={slides[detailsIdx]}
          index={detailsIdx}
          onClose={() => setDetailsIdx(null)}
          onRename={label => renameSlide(detailsIdx, label)}
          onColor={hex => colorSlide(detailsIdx, hex)}
        />
      )}
      {canvasMenu.node}
      {showListMenu.node}
      {planMenu.node}

      {/* Template / scripture-look dropdown (toolbar, slide hover button, slide right-click) */}
      {tplMenu && (() => {
        const sl = slides[tplMenu.index];
        if (!sl) return null;
        const kind = slideKindOf(sl);
        const close = () => setTplMenu(null);
        if (kind === 'scripture') {
          const scr = sl.layers.find(l => l.content.kind === 'SCRIPTURE')!.content as Extract<LayerContent, { kind: 'SCRIPTURE' }>;
          const sample = { text: (scr.lines || []).join(' '), reference: scr.reference || '', translation: scr.translation };
          return (
            <ScriptureLookMenu
              anchor={tplMenu.anchor} onClose={close} ignoreRef={tplMenu.fromToolbar ? tplBtnRef : undefined}
              title="Scripture slide look" sub={`${sl.label || scr.reference} — this slide only; “Use default look” follows the Scripture tab`}
              currentId={scr.layoutId} followingDefault={!scr.layoutId} sample={sample.text ? sample : undefined}
              onPick={id => changeSlideScriptureLook(tplMenu.index, id)}
              onFollowDefault={() => changeSlideScriptureLook(tplMenu.index, null)}
              onPickSaved={t => { if (t.look?.layoutId) changeSlideScriptureLook(tplMenu.index, t.look.layoutId); }}
            />
          );
        }
        const tl = sl.layers.find(l => l.content.kind === 'TELA_TEMPLATE');
        const cur = tl && tl.content.kind === 'TELA_TEMPLATE' ? (tl.content as TemplateContent) : null;
        const texts = slideTexts(sl);
        const templateSlides = slides.filter(x => slideKindOf(x) === 'template').length;
        return (
          <SlideTemplateMenu
            anchor={tplMenu.anchor} onClose={close} ignoreRef={tplMenu.fromToolbar ? tplBtnRef : undefined}
            slideLabel={`Slide ${tplMenu.index + 1}${sl.label ? ' · ' + sl.label : ''}`}
            mode={cur ? 'template' : 'plain'}
            current={{ templateId: cur?.templateId, theme: cur?.theme }}
            fieldsFor={id => (cur ? mapFieldsToTemplate(cur.templateId, cur.fields || {}, id) : fieldsFromText(texts, id))}
            onPickTemplate={(id, themeId) => changeSlideTemplate(tplMenu.index, id, themeId)}
            onPickTheme={themeId => changeSlideTheme(tplMenu.index, themeId)}
            onPickSaved={t => applySavedToSlide(tplMenu.index, t)}
            templateSlideCount={templateSlides}
            onApplyThemeToAll={applyThemeToAllSlides}
          />
        );
      })()}

      {stageOpen && (
        <StageDisplayWithClock
          currentSlide={liveSlideObj}
          nextSlide={nextSlide}
          getElapsedSec={getElapsedSec}
          live={!!liveSlideId}
          onClose={() => setStageOpen(false)}
        />
      )}

      {editorSlide && (
        <AmboSlideEditor
          slide={editorSlide}
          boundRef={boundRef}
          onSave={handleUpdateSlide}
          onClose={() => setEditorIdx(null)}
        />
      )}

      {scriptureOpen && (
        <AmboScriptureDock
          scriptureLive={!!live.scripture}
          liveReference={live.scripture?.content.kind === 'SCRIPTURE' ? live.scripture.content.reference : undefined}
          onFire={fireScripture}
          onClear={clearScripture}
          onClose={() => setScriptureOpen(false)}
        />
      )}

      {/* Creation Modal for Presentations & Playlists */}
      <AmboNewShowModal
        isOpen={isNewShowModalOpen}
        onClose={() => setIsNewShowModalOpen(false)}
        onCreateShow={handleCreateShow}
        onCreatePlaylistItem={handleCreatePlaylistItem}
      />

      {/* Universal Presentation & Project Import Modal */}
      <AmboImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportShow={handleImportShow}
        onImportProject={handleImportProject}
      />

      {/* Workspace & Project Switcher Modal */}
      <AmboProjectSwitcherModal
        isOpen={isProjectSwitcherOpen}
        onClose={() => setIsProjectSwitcherOpen(false)}
        activeProject={currentProject}
        onSelectProject={handleSelectProject}
        onOpenImportModal={() => {
          setIsProjectSwitcherOpen(false);
          setIsImportModalOpen(true);
        }}
      />

      {/* Party / Event Mode Central Command Modal */}
      <AmboPartyEventModal
        isOpen={isPartyModalOpen}
        onClose={() => setIsPartyModalOpen(false)}
        session={partySession}
        devices={partyDevices}
        shows={library}
        playlist={playlist}
        onApplyPlaylistDuties={applyPlaylistItemDuties}
      />

      {/* Save Project As Modal */}
      {isSaveAsModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-150">
          <div className="bg-[#120d1c] border border-white/20 rounded-2xl w-full max-w-md p-6 shadow-2xl text-white space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Copy size={18} className="text-amber-400" />
                <h3 className="text-base font-bold">Save Project As</h3>
              </div>
              <button
                onClick={() => setIsSaveAsModalOpen(false)}
                className="text-white/40 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-white/60">
              Save a complete copy of the current project, including all presentations, slides, outputs, settings, and media assets.
            </p>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-white/70 uppercase tracking-wider">
                New Project Name
              </label>
              <input
                type="text"
                value={saveAsName}
                onChange={e => setSaveAsName(e.target.value)}
                placeholder="Enter project name..."
                autoFocus
                onKeyDown={e => {
                  if (e.key === 'Enter' && saveAsName.trim()) {
                    handleSaveProjectAs(saveAsName);
                  }
                }}
                className="w-full bg-black/60 border border-white/20 focus:border-[#00DAF3] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-white/30 outline-none transition-colors"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
              <button
                onClick={() => setIsSaveAsModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white/70 hover:text-white hover:bg-white/10 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleSaveProjectAs(saveAsName)}
                disabled={!saveAsName.trim()}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-[#00DAF3] text-black hover:bg-[#00DAF3]/90 disabled:opacity-40 transition-all shadow-md"
              >
                Save Copy
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Project Modal */}
      {isNewProjectModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-150">
          <div className="bg-[#120d1c] border border-white/20 rounded-2xl w-full max-w-md p-6 shadow-2xl text-white space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <FolderPlus size={18} className="text-[#00DAF3]" />
                <h3 className="text-base font-bold">Create New Project</h3>
              </div>
              <button
                onClick={() => setIsNewProjectModalOpen(false)}
                className="text-white/40 hover:text-white transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-white/70 uppercase tracking-wider">
                Project Name
              </label>
              <input
                type="text"
                value={newProjectName}
                onChange={e => setNewProjectName(e.target.value)}
                placeholder="e.g. Sunday Worship Service"
                autoFocus
                onKeyDown={e => {
                  if (e.key === 'Enter' && newProjectName.trim()) {
                    handleCreateNewProject(newProjectName, newProjectIsBlank);
                  }
                }}
                className="w-full bg-black/60 border border-white/20 focus:border-[#00DAF3] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-white/30 outline-none transition-colors"
              />
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-white/70 uppercase tracking-wider">
                Starter Content
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setNewProjectIsBlank(false)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    !newProjectIsBlank
                      ? 'bg-[#00DAF3]/15 border-[#00DAF3] text-white ring-1 ring-[#00DAF3]/30'
                      : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'
                  }`}
                >
                  <div className="text-xs font-bold text-white">Starter Template</div>
                  <div className="text-[10px] text-white/50 mt-0.5">Worship, Sermon &amp; Announcements shows</div>
                </button>
                <button
                  type="button"
                  onClick={() => setNewProjectIsBlank(true)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    newProjectIsBlank
                      ? 'bg-[#00DAF3]/15 border-[#00DAF3] text-white ring-1 ring-[#00DAF3]/30'
                      : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10'
                  }`}
                >
                  <div className="text-xs font-bold text-white">Blank Project</div>
                  <div className="text-[10px] text-white/50 mt-0.5">Clean canvas with single empty presentation</div>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
              <button
                onClick={() => setIsNewProjectModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white/70 hover:text-white hover:bg-white/10 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => handleCreateNewProject(newProjectName, newProjectIsBlank)}
                disabled={!newProjectName.trim()}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-[#00DAF3] text-black hover:bg-[#00DAF3]/90 disabled:opacity-40 transition-all shadow-md"
              >
                Create Project
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LED Wall Mapping, Samsung SSSP MDC & Digital Signage Studio Modal */}
      {isLedWallModalOpen && (
        <AmboLedWallCanvas
          isOpen={isLedWallModalOpen}
          onClose={() => setIsLedWallModalOpen(false)}
          activeBusId={activeBusClearingTarget}
        />
      )}

      {/* Stage Record Mode & MultiCorder Console */}
      <StageMultiCorderModal
        open={isMultiCorderOpen}
        onClose={() => setIsMultiCorderOpen(false)}
        project={currentProject}
        outputs={outputs}
        getLiveStack={() => withScriptureLook(effectiveLiveStackRef.current)}
        liveVideoInputs={stageLiveVideoInputs}
      />

      {/* Stage Production Lock Blocked-Navigation Alert Banner */}
      <StageProductionLockBanner />
    </div>
  );
};

export default AmboProPresenter;
