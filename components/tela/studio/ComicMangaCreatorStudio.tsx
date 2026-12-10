/**
 * components/tela/studio/ComicMangaCreatorStudio.tsx
 * 
 * Master Sequential & Storybook Creator Studio for the Tela Document Paradigm.
 * 
 * Dual Architecture:
 * 1. ⚡ MASTER SEQUENTIAL STUDIO (Combining Design 1 Spatial Pro + Design 3 Mangaka Webtoon Desk + Lorea Authoring):
 *    - Graphic novels, Western superhero comics, Shonen/Shojo manga, 4-Koma, and Webtoon vertical scroll streams.
 *    - Lorea comic book & manga authoring integration: chapter script parser, auto-flow speech balloons/captions/SFX
 *      onto panels, character image auto-filling from Character Bible, and one-click Lorea/Fabula handoff import.
 *    - Autodesk Sketchbook & Clip Studio Paint level drawing engine: G-Pen, Maru Pen, 2B pencil, Copic marker,
 *      watercolor wash, airbrush, streamline EMA smoothing (0-95%), perspective vanishing lines (1/2/3 pt),
 *      and real-time symmetry Y-mirror drawing.
 *    - Floating Radial Brush Puck on the canvas for instant brush size/opacity adjustment.
 *    - Authentic Japanese Kanji onomatopoeia stamps (ドーン, ゴゴゴ, バキッ, ズズズ, パチパチ, ガン) with vertical typography.
 *    - 60 LPI Screentone shader overlays (halftone dot matrix, speedlines, radial bursts), B/W Manga vs Color Comic toggle.
 *    - Diagonal slash panel cutter tool for dynamic action panels.
 *    - Pumpkin Patch v4 benchmark parity: procedural cinemagraph weather particles, looping video panels,
 *      voice acting takes via Plajah Audio Core, Ken Burns action camera motions, and a bottom Multi-Track Motion Timeline scrubber.
 *    - In-panel free transforms (zoom, pan, rotation, flip horizontal) and PAI Gallery injection.
 * 
 * 2. 🌟 STORY MAGIC FOLIO (Design 2 Iteration: Specialized Storybook Authoring with Full Document Context Awareness):
 *    - Document Context Awareness: Analyzes active Tela Document story/chapters, detects chapter boundaries,
 *      evaluates reading difficulty tier (Early Reader Ages 3-6, Storybook Ages 7-9, Middle Grade Ages 10-12),
 *      and tracks word counts and narrative pacing.
 *    - Open 2-Page Storybook Folio Spread:
 *      * Left Page: Large picture book illustration with gentle floating starlight/firefly cinemagraph particles,
 *        crayon speech bubble, dropped character stickers, and inking/coloring layer.
 *      * Right Page: Story reading prose editor with chapter titles, typography tuning, and "🎙️ Read Aloud with Warm Voice" narration.
 *      * "✨ Magic Story Wand": Auto-decomposes document chapters into ready-to-render picture book spreads.
 *    - Character Cast & Sticker Bar: Directly pulls characters from the document lore, enabling drag-and-drop
 *      stickers onto illustration spreads with automatic dialogue bubbles and synthesized voice takes.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  BookOpen,
  Sparkles,
  Palette,
  Layers,
  Type,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Wand2,
  User,
  Image as ImageIcon,
  PenTool,
  Compass,
  Eye,
  EyeOff,
  Lock,
  Key,
  FolderPlus,
  Minimize2,
  ArrowLeft,
  Download,
  Film,
  FileText,
  RotateCw,
  FlipHorizontal,
  ZoomIn,
  Move,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Check,
  Plus,
  Trash2,
  Sliders,
  Maximize2,
  MessageSquare,
  HelpCircle,
  LayoutGrid,
  Zap,
  Smile,
  Shield,
  Sun,
  Camera,
  Video,
  Clapperboard,
  Mic,
  Activity,
  Radio,
  Flame,
  CloudRain,
  Scissors,
  RefreshCw,
  Bookmark,
  Sparkle
} from 'lucide-react';

import {
  ComicMangaPage,
  ComicEnginePanel,
  ComicVectorBalloon,
  comicMangaPageEngine,
  NestedPanelDocument,
  PanelAnimationLayer,
  PanelKeyframe,
  createDefaultNestedPanelDoc,
  LAYER_ANIMATION_PRESETS,
  splitPanelHorizontally,
  splitPanelVertically,
  togglePanelDiagonalSlant,
  deleteAndMergePanel,
  generateProceduralPanelPlateSvg,
} from '../../../services/comic/comicMangaPageEngine';
import {
  PANEL_LAYOUT_TEMPLATES,
  LAYOUT_TEMPLATE_LIST,
  SPEECH_BUBBLE_PRESETS,
  SPEECH_BUBBLE_LIST,
  SFX_PRESETS,
  SfxWordPreset,
  SKETCHBOOK_BRUSH_PRESETS,
  SKETCHBOOK_BRUSH_LIST,
  PerspectiveGuideMode,
} from '../../../services/comic/comicMangaTemplateLibrary';
import {
  conveneComicStoryCouncil,
  AudienceTier,
  CouncilSynthesisVerdict,
} from '../../../services/council/comicStoryCouncilBridge';
import {
  decomposeProseToComicBeats,
  buildPageFromStoryBeats,
  exportComicToFountainScreenplay,
  exportComicToFabulaAnimatic,
  pullWorldCastAndLore,
  DEFAULT_PANEL_IMAGE_TRANSFORM,
  PanelImageTransform,
  checkLoreaPendingHandoff,
  consumeLoreaHandoff,
  flowLoreaScriptToPage,
  analyzeStorybookDocumentContext,
  getPlatformShowcaseBooks,
  getPlatformShowcaseComics,
  convertShowcaseBookToStorybookContext,
  convertShowcaseComicToStudioPage,
  convertShowcaseComicToAllStudioPages,
  canAccessPumpkinPatchProject,
  createEmptyBaseTemplateComicMangaPage,
  type StorybookContextAnalysis,
  type StorybookPageSpread,
} from '../../../services/comic/storyIntelligenceBridge';
import {
  comicMangaPageToStudioPage,
  studioPageToComicMangaPage,
} from '../../../services/comic/comicStudioBridge';
import { auth } from '../../../services/firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { CouncilV4GraphicNovelStudioView } from '../../comic/CouncilV4GraphicNovelStudioView';
import {
  CINEMAGRAPH_PRESETS,
  ACTION_MOTION_PRESETS,
  DEFAULT_PANEL_MOTION_CONFIG,
  PanelMotionConfig,
  CinemagraphEffectType,
  PanelActionMotionType,
  PanelMediaType,
  createCinemagraphParticles,
  renderCinemagraphFrame,
  synthesizePanelVoiceTake,
  Particle,
} from '../../../services/comic/panelMotionEngine';
import {
  subscribePaiGenerations,
  type PaiGenerationItem,
} from '../../../services/localAi/paiGenerationHistory';
import { proceduralFoley } from '../../../services/audio/proceduralFoleyEngine';
import { streamlineSmooth, InkPoint } from '../../../services/tela/telaInkEngine';
import { CANVAS_BRAND } from '../../../services/tela/telaBrand';

interface ComicMangaCreatorStudioProps {
  initialProseStory?: string;
  initialTitle?: string;
  onClose?: () => void;
  onInsertIntoTelaDoc?: (page: ComicMangaPage) => void;
  onExportToFabulaVideo?: (animaticShots: any[]) => void;
}

export type PrimaryStudioMode = 'MASTER_SEQUENTIAL' | 'STORY_FOLIO';
export type SequentialViewMode = 'COUNCIL_V4_GRAPHIC_NOVEL' | 'PAGE_GRID' | 'WEBTOON_STREAM';
export type WorkflowComplexityMode = 'GUIDED' | 'PRO';
type StudioTab = 'TEMPLATES' | 'MOTION_CINEMAGRAPH' | 'PANEL_TIMELINE' | 'LOREA_SCRIPT' | 'BUBBLES' | 'SFX' | 'BRUSHES' | 'WORLD_CAST' | 'PAI_GALLERY' | 'STORY_MAGIC' | 'COUNCIL';

// Japanese Manga Onomatopoeia SFX Stamps
const JAPANESE_SFX_STAMPS = [
  { kanji: 'ドーン', romaji: 'DOOON', label: 'Heavy Impact / Climax', color: '#ff3366', extrusion: '#800020' },
  { kanji: 'ゴゴゴ', romaji: 'GOGOGO', label: 'Menacing Rumble', color: '#a855f7', extrusion: '#3b0764' },
  { kanji: 'バキッ', romaji: 'BAKI', label: 'Loud Crack / Punch', color: '#f59e0b', extrusion: '#78350f' },
  { kanji: 'ズズズ', romaji: 'ZUZUZU', label: 'Heavy Drag / Slither', color: '#00daf3', extrusion: '#083344' },
  { kanji: 'パチパチ', romaji: 'PACHI', label: 'Sparks / Applause', color: '#38bdf8', extrusion: '#0c4a6e' },
  { kanji: 'シュッ', romaji: 'SHU', label: 'Rapid Dash / Slice', color: '#22c55e', extrusion: '#052e16' },
  { kanji: 'カッ', romaji: 'KAA', label: 'Blinding Flash', color: '#ffffff', extrusion: '#334155' },
];

// Built-in looping video clips for Video Panels
const DEMO_VIDEO_LOOPS = [
  { id: 'cyber_rain', label: 'Cyber Rain Alley', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4' },
  { id: 'embers_flare', label: 'Floating Embers & Smoke', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4' },
  { id: 'motion_sweep', label: 'Neon City Pulse', url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/WeAreGoingOnBullrun.mp4' },
];

/**
 * Keyframe interpolation helper for timeline animation across panel layers.
 */
function getInterpolatedKeyframe(keyframes: PanelKeyframe[], timeSec: number) {
  if (!keyframes || keyframes.length === 0) return {};
  if (keyframes.length === 1) return keyframes[0].properties;

  const sorted = [...keyframes].sort((a, b) => a.timeSec - b.timeSec);
  if (timeSec <= sorted[0].timeSec) return sorted[0].properties;
  if (timeSec >= sorted[sorted.length - 1].timeSec) return sorted[sorted.length - 1].properties;

  let prev = sorted[0];
  let next = sorted[1];
  for (let i = 0; i < sorted.length - 1; i++) {
    if (timeSec >= sorted[i].timeSec && timeSec <= sorted[i + 1].timeSec) {
      prev = sorted[i];
      next = sorted[i + 1];
      break;
    }
  }

  const span = next.timeSec - prev.timeSec;
  const t = span > 0 ? (timeSec - prev.timeSec) / span : 0;

  const lerp = (a?: number, b?: number) => {
    if (a === undefined && b === undefined) return undefined;
    const v1 = a ?? 1;
    const v2 = b ?? v1;
    return v1 + (v2 - v1) * t;
  };

  return {
    scale: lerp(prev.properties.scale, next.properties.scale),
    x: lerp(prev.properties.x, next.properties.x),
    y: lerp(prev.properties.y, next.properties.y),
    opacity: lerp(prev.properties.opacity, next.properties.opacity),
    shakeIntensity: lerp(prev.properties.shakeIntensity, next.properties.shakeIntensity),
  };
}

export const ComicMangaCreatorStudio: React.FC<ComicMangaCreatorStudioProps> = ({
  initialProseStory = '',
  initialTitle,
  onClose,
  onInsertIntoTelaDoc,
  onExportToFabulaVideo,
}) => {
  const [canSeePumpkinPatch, setCanSeePumpkinPatch] = useState<boolean>(() => canAccessPumpkinPatchProject());
  const resolvedInitialTitle =
    initialTitle ||
    (canSeePumpkinPatch ? 'PUMPKIN PATCH (OCT 2025) — LIVING GRAPHIC NOVEL' : 'Untitled Graphic Novel');

  // ── 1. PRIMARY STUDIO MODES & VIEW MODES ──
  const [studioMode, setStudioMode] = useState<PrimaryStudioMode>('MASTER_SEQUENTIAL');
  const [sequentialView, setSequentialView] = useState<SequentialViewMode>('COUNCIL_V4_GRAPHIC_NOVEL');
  const [workflowComplexity, setWorkflowComplexity] = useState<WorkflowComplexityMode>('PRO');
  const [guidedStep, setGuidedStep] = useState<1 | 2 | 3>(1);
  const [isBlackAndWhite, setIsBlackAndWhite] = useState<boolean>(false);
  const [isScreentoneEnabled, setIsScreentoneEnabled] = useState<boolean>(false);
  const [screentonePattern, setScreentonePattern] = useState<'dots_fine' | 'speed_lines' | 'radial'>('dots_fine');
  const [radialPuckOpen, setRadialPuckOpen] = useState<boolean>(false);
  const [showCouncilDrawer, setShowCouncilDrawer] = useState<boolean>(false);

  // ── 2. AUDIENCE & COUNCIL STATE ──
  const audienceTier: AudienceTier = studioMode === 'STORY_FOLIO' || workflowComplexity === 'GUIDED' ? 'JUNIOR_SCHOOL' : 'PRO_STUDIO';
  const [selectedArtLensId, setSelectedArtLensId] = useState<string>('DARK_NOIR');
  const [councilAdvice, setCouncilAdvice] = useState<CouncilSynthesisVerdict | null>(null);
  const [activeTab, setActiveTab] = useState<StudioTab>('MOTION_CINEMAGRAPH');

  // ── 3. PAGE & MULTI-PAGE ISSUE STATE (Pumpkin Patch V4 only for Kenneth & Brian; Empty Base Template Layout for everyone else) ──
  const [activeLayoutId, setActiveLayoutId] = useState<string>('shonen_dynamic_5');
  const [pages, setPages] = useState<ComicMangaPage[]>(() => {
    if (canAccessPumpkinPatchProject()) {
      try {
        const v4Pages = convertShowcaseComicToAllStudioPages('pumpkin-patch-v4');
        if (v4Pages && v4Pages.length > 0) return v4Pages;
      } catch {}
    }
    return [createEmptyBaseTemplateComicMangaPage(1, false)];
  });
  const [page, setPage] = useState<ComicMangaPage>(() => pages[0]);
  const [activePageIdx, setActivePageIdx] = useState<number>(0);
  const [activePanelIdx, setActivePanelIdx] = useState<number>(0);

  const [selectedBubbleId, setSelectedBubbleId] = useState<string | null>(null);
  const [editingBalloonId, setEditingBalloonId] = useState<string | null>(null);
  const [draggingBalloon, setDraggingBalloon] = useState<{ panelIdx: number; balloonId: string } | null>(null);
  const [draggingStickerId, setDraggingStickerId] = useState<string | null>(null);

  // In-panel image transforms (zoom, pan, rotation, flip)
  const [panelTransforms, setPanelTransforms] = useState<Record<number, PanelImageTransform>>({});

  // ── NESTED TELA PANEL DOCUMENTS & SMART OBJECT STATE ──
  const [deepEditPanelIdx, setDeepEditPanelIdx] = useState<number | null>(null);
  const [nestedPanelDocs, setNestedPanelDocs] = useState<Record<number, NestedPanelDocument>>(() => {
    const docs: Record<number, NestedPanelDocument> = {};
    page.panels.forEach((p, idx) => {
      docs[idx] = createDefaultNestedPanelDoc(p, idx, page.id);
    });
    return docs;
  });
  const [activeLayerId, setActiveLayerId] = useState<string | null>('layer_0_bg');
  const [panelTimelineTime, setPanelTimelineTime] = useState<number>(0);
  const [isPanelTimelinePlaying, setIsPanelTimelinePlaying] = useState<boolean>(false);
  const [autoKeyframe, setAutoKeyframe] = useState<boolean>(true);

  // ── 4. MOTION, CINEMAGRAPH & VIDEO PANEL STATE ──
  const [panelMotions, setPanelMotions] = useState<Record<number, PanelMotionConfig>>({
    0: {
      ...DEFAULT_PANEL_MOTION_CONFIG,
      enabled: true,
      cinemagraphEffect: 'falling_rain',
      actionMotion: 'ken_burns_zoom',
      voiceActingTake: {
        speakerName: 'Detective Silas Vane',
        emotion: 'whisper',
        transcript: 'Down here at the drain level, the air tastes like burnt copper and old lies.',
      },
    },
    1: {
      ...DEFAULT_PANEL_MOTION_CONFIG,
      enabled: true,
      cinemagraphEffect: 'floating_embers',
      actionMotion: 'camera_shake',
    },
  });

  // Cinemagraph Canvas Rendering Refs & Animation Loops
  const cinemagraphCanvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const particlePools = useRef<Record<number, Particle[]>>({});
  const [animatingPanelIdx, setAnimatingPanelIdx] = useState<number | null>(null);

  // Multi-Track Motion Timeline State
  const [timelineCurrentTime, setTimelineCurrentTime] = useState<number>(0);
  const [isTimelinePlaying, setIsTimelinePlaying] = useState<boolean>(false);
  const timelineDuration = 12; // 12 seconds total loop

  // ── 5. DRAWING & INKING ENGINE (Autodesk Sketchbook Parity) ──
  const [activeTool, setActiveTool] = useState<'SELECT' | 'BRUSH' | 'ERASER' | 'BUBBLE' | 'SFX' | 'PAN'>('SELECT');
  const [selectedBrushId, setSelectedBrushId] = useState<string>('g_pen');
  const [brushColor, setBrushColor] = useState<string>('#ffffff');
  const [brushSize, setBrushSize] = useState<number>(4);
  const [brushOpacity, setBrushOpacity] = useState<number>(1.0);
  const [stabilizerSmoothing, setStabilizerSmoothing] = useState<number>(0.75);
  const [perspectiveMode, setPerspectiveMode] = useState<PerspectiveGuideMode>('OFF');

  // Canvas refs per panel for freehand inking
  const canvasRefs = useRef<Record<number, HTMLCanvasElement | null>>({});
  const isDrawingRef = useRef(false);
  const currentStrokePoints = useRef<InkPoint[]>([]);

  // ── 6. LOREA COMIC & MANGA AUTHORING INTEGRATION ──
  const [loreaScriptText, setLoreaScriptText] = useState<string>(
    'PANEL 1: Detective Silas Vane stands in the flooded neon alleyway\nSILAS: Down here at the drain level, the air tastes like burnt copper.\n\nPANEL 2: Close-up on the glowing ocular eye\nSILAS: The orbital ciphers were cracked.\nSFX: BZZZZZT\n\nPANEL 3: Cathedral engines burst open with roaring fire\nCAPTION: Deep in Sector Zero, the chrono-portal ignites.\nSFX: KABOOOM'
  );
  const [loreaHandoffFound, setLoreaHandoffFound] = useState<any>(null);

  // ── 7. STORYBOOK & SEQUENTIAL SHOWCASE LIVING TEMPLATES ──
  const platformStorybooks = getPlatformShowcaseBooks();
  const platformComics = getPlatformShowcaseComics();
  const [selectedStorybookTemplateId, setSelectedStorybookTemplateId] = useState<string>('moon-blanket');
  const [selectedComicTemplateId, setSelectedComicTemplateId] = useState<string>(() =>
    canAccessPumpkinPatchProject() ? 'pumpkin-patch-v4' : 'obsidian-shroud'
  );

  // Sync Pumpkin Patch access when Firebase Auth finishes hydrating or changes user
  useEffect(() => {
    if (!auth) return;
    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      const allowed = canAccessPumpkinPatchProject(firebaseUser);
      setCanSeePumpkinPatch(allowed);
      if (allowed) {
        setPages((prev) => {
          // If still on unmodified empty base template page 1, auto-load Pumpkin Patch V4 for Kenneth or Brian
          const isUnmodifiedBase =
            prev.length === 1 &&
            prev[0].id === 'base_page_1' &&
            prev[0].panels.every((p) => !p.renderedImageUrl && p.balloons.length === 0);
          if (isUnmodifiedBase) {
            const v4Pages = convertShowcaseComicToAllStudioPages('pumpkin-patch-v4');
            if (v4Pages && v4Pages.length > 0) {
              setPage(v4Pages[0]);
              setActivePageIdx(0);
              setSelectedComicTemplateId('pumpkin-patch-v4');
              return v4Pages;
            }
          }
          return prev;
        });
      } else {
        // If user signed out or is not Kenneth/Brian and Pumpkin Patch is currently loaded, reset to empty base template
        setPages((prev) => {
          const isPumpkinLoaded = prev.some((pg) => pg.id?.startsWith('pp_v4_') || pg.title?.toLowerCase().includes('pumpkin patch'));
          if (isPumpkinLoaded) {
            const emptyBase = createEmptyBaseTemplateComicMangaPage(1, false);
            setPage(emptyBase);
            setActivePageIdx(0);
            setSelectedComicTemplateId('obsidian-shroud');
            return [emptyBase];
          }
          return prev;
        });
      }
    });
    return () => unsubAuth();
  }, []);

  const [storyInputText, setStoryInputText] = useState(() => {
    if (initialProseStory) return initialProseStory;
    const defaultBook = platformStorybooks[0];
    return defaultBook?.spreads[0]?.text || 'Moon Blanket';
  });
  const [storybookContext, setStorybookContext] = useState<StorybookContextAnalysis>(() => {
    if (initialProseStory) {
      return analyzeStorybookDocumentContext(initialProseStory, resolvedInitialTitle);
    }
    const defaultBook = platformStorybooks[0];
    return defaultBook ? convertShowcaseBookToStorybookContext(defaultBook) : analyzeStorybookDocumentContext(storyInputText, resolvedInitialTitle);
  });
  const [activeSpreadIndex, setActiveSpreadIndex] = useState<number>(0);
  const [isNarratingStory, setIsNarratingStory] = useState<boolean>(false);
  const [droppedStickers, setDroppedStickers] = useState<
    Array<{ id: string; name: string; emoji: string; quote: string; xPct: number; yPct: number }>
  >(() => {
    const cast = storybookContext.cast;
    if (cast && cast.length >= 2) {
      return [
        { id: 'stk_1', name: cast[0].name, emoji: cast[0].emoji, quote: cast[0].quote, xPct: 32, yPct: 42 },
        { id: 'stk_2', name: cast[1].name, emoji: cast[1].emoji, quote: cast[1].quote, xPct: 62, yPct: 56 },
      ];
    }
    return [
      { id: 'stk_1', name: 'Bramble', emoji: '🐻', quote: 'Snug as a stitch.', xPct: 32, yPct: 42 },
      { id: 'stk_2', name: 'Flit', emoji: '🦋', quote: 'flutter, flutter', xPct: 62, yPct: 56 },
    ];
  });

  // World Cast & PAI Gallery
  const [worldCast, setWorldCast] = useState<any[]>([]);
  const [selectedCharacterName, setSelectedCharacterName] = useState('Detective Silas Vane');
  const [paiItems, setPaiItems] = useState<PaiGenerationItem[]>([]);

  // Audio Playback
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioSpeechActiveId, setAudioSpeechActiveId] = useState<string | null>(null);
  const [voiceVoiceSynthesizing, setVoiceSynthesizing] = useState(false);

  // Convene Council on setting changes
  useEffect(() => {
    const verdict = conveneComicStoryCouncil({
      title: page.title,
      genre: page.stylePreset,
      storyPromptOrProse: storyInputText,
      audienceTier,
      selectedArtLensId,
    });
    setCouncilAdvice(verdict);
  }, [page.title, page.stylePreset, storyInputText, audienceTier, selectedArtLensId]);

  // Load World Cast, PAI Generations & Check Lorea Handoff on mount
  useEffect(() => {
    const { characters } = pullWorldCastAndLore();
    setWorldCast(characters);

    const unsub = subscribePaiGenerations((items) => {
      setPaiItems(items);
    });

    const pending = checkLoreaPendingHandoff();
    if (pending) {
      setLoreaHandoffFound(pending);
    }

    return () => unsub();
  }, []);

  // ── Multi-Track Motion Timeline Playback Loop ──
  useEffect(() => {
    if (!isTimelinePlaying) return;
    const interval = setInterval(() => {
      setTimelineCurrentTime((prev) => {
        const next = Math.round((prev + 0.1) * 10) / 10;
        if (next >= timelineDuration) {
          setIsTimelinePlaying(false);
          return 0;
        }
        // Sync active panel to timeline position
        const targetPanel = Math.floor((next / timelineDuration) * page.panels.length);
        if (targetPanel !== activePanelIdx && targetPanel < page.panels.length) {
          setActivePanelIdx(targetPanel);
          handleTriggerActionPanel(targetPanel);
        }
        return next;
      });
    }, 100);
    return () => clearInterval(interval);
  }, [isTimelinePlaying, timelineDuration, page.panels.length, activePanelIdx]);

  // ── Sync Nested Panel Documents & Multi-Page Issue Array when Page changes ──
  useEffect(() => {
    setNestedPanelDocs((prev) => {
      const next: Record<number, NestedPanelDocument> = { ...prev };
      page.panels.forEach((p, idx) => {
        if (!next[idx]) {
          next[idx] = createDefaultNestedPanelDoc(p, idx, page.id);
        }
      });
      return next;
    });
    setPages((prev) => prev.map((pg, i) => (i === activePageIdx ? page : pg)));
  }, [page, activePageIdx]);

  // ── True Two-Way Ink Persistence: Restore Saved Ink Bitmap when View or Deep Edit Changes ──
  useEffect(() => {
    const timer = setTimeout(() => {
      page.panels.forEach((_, idx) => {
        const doc = nestedPanelDocs[idx];
        const canvas = canvasRefs.current[idx];
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (doc?.inkDataUrl) {
          const img = new Image();
          img.onload = () => {
            ctx.globalCompositeOperation = 'source-over';
            ctx.globalAlpha = 1.0;
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          };
          img.src = doc.inkDataUrl;
        }
      });
    }, 25);
    return () => clearTimeout(timer);
  }, [deepEditPanelIdx, activePageIdx, sequentialView, page.panels.length]);

  // ── Panel Layer Animation Timeline Playback Loop ──
  useEffect(() => {
    if (!isPanelTimelinePlaying) return;
    const currentDoc = deepEditPanelIdx !== null ? nestedPanelDocs[deepEditPanelIdx] : nestedPanelDocs[activePanelIdx];
    const duration = currentDoc?.timelineDurationSec || 4.0;

    const interval = setInterval(() => {
      setPanelTimelineTime((prev) => {
        const next = Math.round((prev + 0.1) * 10) / 10;
        if (next >= duration) {
          return 0; // Loop panel animation!
        }
        return next;
      });
    }, 100);

    return () => clearInterval(interval);
  }, [isPanelTimelinePlaying, deepEditPanelIdx, activePanelIdx, nestedPanelDocs]);

  // ── Escape Key to Exit Deep Edit Mode + Ctrl+Z / Ctrl+Y Ink Undo/Redo ──
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingBalloonId) {
          setEditingBalloonId(null);
        } else if (deepEditPanelIdx !== null) {
          setDeepEditPanelIdx(null);
        }
      }
      const targetPanel = deepEditPanelIdx !== null ? deepEditPanelIdx : activePanelIdx;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const activeTag = document.activeElement?.tagName.toLowerCase();
        if (activeTag !== 'input' && activeTag !== 'textarea') {
          e.preventDefault();
          handleUndoInk(targetPanel);
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        const activeTag = document.activeElement?.tagName.toLowerCase();
        if (activeTag !== 'input' && activeTag !== 'textarea') {
          e.preventDefault();
          handleRedoInk(targetPanel);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [deepEditPanelIdx, activePanelIdx, editingBalloonId, nestedPanelDocs]);

  // ── Cinemagraph Animation Loop ──
  useEffect(() => {
    let animId: number;
    let time = 0;

    const loop = () => {
      time++;
      page.panels.forEach((_, idx) => {
        const motion = panelMotions[idx];
        if (!motion || !motion.enabled || motion.cinemagraphEffect === 'none') return;
        const canvas = cinemagraphCanvasRefs.current[idx];
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (!particlePools.current[idx] || particlePools.current[idx].length === 0) {
          particlePools.current[idx] = createCinemagraphParticles(
            motion.cinemagraphEffect,
            canvas.width,
            canvas.height,
            45
          );
        }

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        renderCinemagraphFrame(
          ctx,
          motion.cinemagraphEffect,
          particlePools.current[idx],
          canvas.width,
          canvas.height,
          motion.cinemagraphIntensity,
          time
        );
      });

      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [page.panels, panelMotions]);

  // ── Multi-Page Comic Issue Manager Handlers ──
  const handleSelectPage = (idx: number) => {
    if (idx < 0 || idx >= pages.length) return;
    setActivePageIdx(idx);
    setPage(pages[idx]);
    setActivePanelIdx(0);
    setDeepEditPanelIdx(null);
  };

  const handleAddPage = () => {
    const basePage = createEmptyBaseTemplateComicMangaPage(pages.length + 1, page.readingDirection === 'rtl');
    const newPage: ComicMangaPage = {
      ...basePage,
      title: `${page.title || resolvedInitialTitle} — Page ${pages.length + 1}`,
      stylePreset: page.stylePreset,
      pageNumber: pages.length + 1,
    };
    const nextPages = [...pages, newPage];
    setPages(nextPages);
    setActivePageIdx(nextPages.length - 1);
    setPage(newPage);
    setActivePanelIdx(0);
    setDeepEditPanelIdx(null);
  };

  const handleDuplicatePage = () => {
    const cloned: ComicMangaPage = {
      ...JSON.parse(JSON.stringify(page)),
      id: `page_${Date.now()}`,
      pageNumber: pages.length + 1,
    };
    const nextPages = [...pages, cloned];
    setPages(nextPages);
    setActivePageIdx(nextPages.length - 1);
    setPage(cloned);
    setActivePanelIdx(0);
  };

  const handleDeletePage = (idx: number) => {
    if (pages.length <= 1) return;
    const nextPages = pages.filter((_, i) => i !== idx).map((pg, i) => ({ ...pg, pageNumber: i + 1 }));
    const nextIdx = Math.max(0, Math.min(activePageIdx, nextPages.length - 1));
    setPages(nextPages);
    setActivePageIdx(nextIdx);
    setPage(nextPages[nextIdx]);
    setActivePanelIdx(0);
  };

  // ── Layout Selection ──
  const handleSelectLayout = (layoutId: string) => {
    setActiveLayoutId(layoutId);
    const tmpl = PANEL_LAYOUT_TEMPLATES[layoutId] || PANEL_LAYOUT_TEMPLATES.grid_6_classic;
    const boxes = tmpl.createBoxes(1.2);

    const newPanels: ComicEnginePanel[] = boxes.map((box, idx) => {
      const existing = page.panels[idx];
      return {
        id: `panel_${Date.now()}_${idx}`,
        panelIndex: idx,
        box,
        cameraShot: existing?.cameraShot || 'medium',
        actionPrompt: existing?.actionPrompt || (idx === 0 ? 'Establishing view of the scene' : 'Action climax beat'),
        environmentPrompt: existing?.environmentPrompt,
        renderedImageUrl: existing?.renderedImageUrl,
        screentone: existing?.screentone || { enabled: isScreentoneEnabled, pattern: screentonePattern, opacity: 0.25 },
        balloons: existing?.balloons || [],
      };
    });

    setPage((prev) => ({
      ...prev,
      layoutId: layoutId as any,
      readingDirection: tmpl.readingDirection,
      panels: newPanels,
    }));
    setActivePanelIdx(0);
  };

  // ── Non-Destructive Panel Split, Merge, Diagonal Slash & Procedural Art Render ──
  const handleSplitHorizontal = (panelIdx: number) => {
    const updated = splitPanelHorizontally(page, panelIdx);
    setPage(updated);
    setActivePanelIdx(panelIdx);
  };

  const handleSplitVertical = (panelIdx: number) => {
    const updated = splitPanelVertically(page, panelIdx);
    setPage(updated);
    setActivePanelIdx(panelIdx);
  };

  const handleApplyDiagonalSlash = (panelIdx: number) => {
    const updated = togglePanelDiagonalSlant(page, panelIdx);
    setPage(updated);
  };

  const handleDeleteMergePanel = (panelIdx: number) => {
    if (page.panels.length <= 1) return;
    const updated = deleteAndMergePanel(page, panelIdx);
    setPage(updated);
    setActivePanelIdx(Math.max(0, panelIdx - 1));
  };

  const handleRenderProceduralPlate = (panelIdx: number) => {
    const target = page.panels[panelIdx];
    if (!target) return;
    const svgDataUrl = generateProceduralPanelPlateSvg({
      prompt: target.actionPrompt || `Panel ${panelIdx + 1} Climax`,
      characterName: selectedCharacterName,
      cameraShot: target.cameraShot,
      stylePreset: page.stylePreset,
      seed: panelIdx + Math.floor(Math.random() * 100),
    });
    const updatedPanels = [...page.panels];
    updatedPanels[panelIdx] = {
      ...target,
      renderedImageUrl: svgDataUrl,
    };
    setPage({ ...page, panels: updatedPanels });
  };

  // ── Lorea Script & Handoff Actions ──
  const handleImportLoreaHandoff = () => {
    const handoff = consumeLoreaHandoff() || loreaHandoffFound;
    if (handoff) {
      if (handoff.script) {
        setLoreaScriptText(handoff.script);
        const updated = flowLoreaScriptToPage(page, handoff.script, handoff.characters || worldCast);
        setPage(updated);
      }
      setLoreaHandoffFound(null);
    }
  };

  const handleFlowLoreaScript = () => {
    const updated = flowLoreaScriptToPage(page, loreaScriptText, worldCast);
    setPage(updated);
  };

  // ── Motion Config Updater ──
  const updatePanelMotion = (panelIdx: number, updates: Partial<PanelMotionConfig>) => {
    setPanelMotions((prev) => {
      const current = prev[panelIdx] || { ...DEFAULT_PANEL_MOTION_CONFIG };
      const updated = { ...current, ...updates };
      if (updates.cinemagraphEffect && updates.cinemagraphEffect !== current.cinemagraphEffect) {
        particlePools.current[panelIdx] = [];
      }
      return { ...prev, [panelIdx]: updated };
    });
  };

  // In-Panel Image Transform handler
  const updateTransform = (panelIdx: number, updates: Partial<PanelImageTransform>) => {
    setPanelTransforms((prev) => ({
      ...prev,
      [panelIdx]: {
        ...(prev[panelIdx] || DEFAULT_PANEL_IMAGE_TRANSFORM),
        ...updates,
      },
    }));
  };

  // ── Trigger Action Panel Choreography ──
  const handleTriggerActionPanel = async (panelIdx: number) => {
    setActivePanelIdx(panelIdx);
    setAnimatingPanelIdx(panelIdx);

    const motion = panelMotions[panelIdx];

    // Foley impact
    try {
      const foleyRes = proceduralFoley.renderFoley({ presetId: 'impact' });
      const foleyAudio = new Audio(URL.createObjectURL(foleyRes.wavBlob));
      await foleyAudio.play();
    } catch {}

    // Voice take playback
    if (motion?.voiceActingTake?.audioUrl) {
      try {
        const audio = new Audio(motion.voiceActingTake.audioUrl);
        await audio.play();
      } catch {}
    } else if (page.panels[panelIdx]?.balloons.length) {
      const b = page.panels[panelIdx].balloons[0];
      try {
        setAudioSpeechActiveId(b.id);
        const res = await synthesizePanelVoiceTake({
          text: b.text,
          speakerName: b.speakerName || selectedCharacterName,
          emotion: 'urgent',
        });
        const audio = new Audio(res.audioUrl);
        audio.onended = () => setAudioSpeechActiveId(null);
        await audio.play();
      } catch {
        setAudioSpeechActiveId(null);
      }
    }

    setTimeout(() => {
      setAnimatingPanelIdx(null);
    }, 2400);
  };

  // ── Synthesize Character Voice Take ──
  const handleSynthesizeVoiceForPanel = async (panelIdx: number, customText?: string) => {
    const panel = page.panels[panelIdx];
    if (!panel) return;
    const textToSpeak = customText || panel.balloons[0]?.text || panel.actionPrompt || 'We have to move now!';

    setVoiceSynthesizing(true);
    try {
      const res = await synthesizePanelVoiceTake({
        text: textToSpeak,
        speakerName: selectedCharacterName,
        emotion: 'urgent',
      });

      updatePanelMotion(panelIdx, {
        voiceActingTake: {
          audioUrl: res.audioUrl,
          speakerName: selectedCharacterName,
          transcript: textToSpeak,
          duration: res.duration,
          synthesizedBlob: res.audioBlob,
        },
      });

      const testAudio = new Audio(res.audioUrl);
      await testAudio.play();
    } catch (e) {
      console.error('Failed synthesizing voice take:', e);
    }
    setVoiceSynthesizing(false);
  };

  // ── Add Speech Bubble ──
  const handleAddBubble = (presetId: string) => {
    const preset = SPEECH_BUBBLE_PRESETS[presetId];
    if (!preset) return;
    const targetIdx = deepEditPanelIdx !== null ? deepEditPanelIdx : activePanelIdx;

    const newBubble: ComicVectorBalloon = {
      id: `bubble_${Date.now()}`,
      type: preset.type,
      text: audienceTier === 'JUNIOR_SCHOOL' ? 'Look at that!' : 'The orbital ciphers were compromised three minutes ago...',
      speakerName: selectedCharacterName,
      xPct: 35,
      yPct: 28,
      tailDirection: 'bottom_left',
    };

    const updated = { ...page, panels: [...page.panels] };
    if (updated.panels[targetIdx]) {
      updated.panels[targetIdx].balloons = [
        ...updated.panels[targetIdx].balloons,
        newBubble,
      ];
      setPage(updated);
      setSelectedBubbleId(newBubble.id);
    }
  };

  // ── Add SFX Stamp ──
  const handleAddSfx = (sfx: SfxWordPreset | (typeof JAPANESE_SFX_STAMPS)[0]) => {
    const word = 'word' in sfx ? sfx.word : sfx.kanji;
    const color = 'defaultColor' in sfx ? sfx.defaultColor : sfx.color;
    const scale = 'defaultScale' in sfx ? sfx.defaultScale : 1.35;
    const targetIdx = deepEditPanelIdx !== null ? deepEditPanelIdx : activePanelIdx;

    const newSfx: ComicVectorBalloon = {
      id: `sfx_${Date.now()}`,
      type: 'sfx',
      text: word,
      xPct: 50,
      yPct: 38,
      sfxColor: color,
      sfxScale: scale,
    };

    const updated = { ...page, panels: [...page.panels] };
    if (updated.panels[targetIdx]) {
      updated.panels[targetIdx].balloons = [
        ...updated.panels[targetIdx].balloons,
        newSfx,
      ];
      setPage(updated);
      setSelectedBubbleId(newSfx.id);
    }
  };

  // ── Direct Balloon / SFX Update, Tail Flip, Delete & Pointer Dragging ──
  const handleUpdateBalloon = (panelIdx: number, balloonId: string, updates: Partial<ComicVectorBalloon>) => {
    const updatedPanels = [...page.panels];
    const panel = updatedPanels[panelIdx];
    if (!panel) return;
    updatedPanels[panelIdx] = {
      ...panel,
      balloons: panel.balloons.map((b) => (b.id === balloonId ? { ...b, ...updates } : b)),
    };
    setPage({ ...page, panels: updatedPanels });
  };

  const handleFlipBalloonTail = (panelIdx: number, balloonId: string) => {
    const panel = page.panels[panelIdx];
    const b = panel?.balloons.find((item) => item.id === balloonId);
    if (!b) return;
    const order: Array<ComicVectorBalloon['tailDirection']> = ['bottom_left', 'bottom_right', 'top_left', 'top_right', 'none'];
    const nextDir = order[(order.indexOf(b.tailDirection || 'bottom_left') + 1) % order.length];
    handleUpdateBalloon(panelIdx, balloonId, { tailDirection: nextDir });
  };

  const handleDeleteBalloon = (panelIdx: number, balloonId: string) => {
    const updatedPanels = [...page.panels];
    const panel = updatedPanels[panelIdx];
    if (!panel) return;
    updatedPanels[panelIdx] = {
      ...panel,
      balloons: panel.balloons.filter((b) => b.id !== balloonId),
    };
    setPage({ ...page, panels: updatedPanels });
    if (selectedBubbleId === balloonId) setSelectedBubbleId(null);
    if (editingBalloonId === balloonId) setEditingBalloonId(null);
  };

  const handleContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>, panelIdx: number) => {
    if (!draggingBalloon || draggingBalloon.panelIdx !== panelIdx) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.max(8, Math.min(92, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const yPct = Math.max(8, Math.min(92, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    handleUpdateBalloon(panelIdx, draggingBalloon.balloonId, { xPct, yPct });
  };

  // ── PAI Gallery Injection ──
  const handleInsertPaiToPanel = (paiItem: PaiGenerationItem) => {
    const targetIdx = deepEditPanelIdx !== null ? deepEditPanelIdx : activePanelIdx;
    const updated = { ...page, panels: [...page.panels] };
    if (updated.panels[targetIdx]) {
      updated.panels[targetIdx].renderedImageUrl = paiItem.mediaUrl;
      updated.panels[targetIdx].actionPrompt = paiItem.prompt;
      setPage(updated);
      setPanelTransforms((prev) => ({
        ...prev,
        [targetIdx]: { ...DEFAULT_PANEL_IMAGE_TRANSFORM },
      }));
    }
  };

  // ── Nested Panel Documents & Timeline Animation Handlers ──
  const handleAddPanelLayer = (panelIdx: number) => {
    const doc = nestedPanelDocs[panelIdx];
    if (!doc) return;
    const newLayerId = `layer_${panelIdx}_custom_${Date.now()}`;
    const newLayer: PanelAnimationLayer = {
      id: newLayerId,
      name: `Layer ${doc.layers.length + 1}: Inks / Effects`,
      type: 'ink',
      visible: true,
      locked: false,
      opacity: 1.0,
      x: 0,
      y: 0,
      scale: 1.0,
      rotation: 0,
      keyframes: [
        { id: `kf_${Date.now()}_0`, timeSec: 0.0, properties: { opacity: 1, scale: 1.0, x: 0, y: 0, shakeIntensity: 0 } },
      ],
    };
    setNestedPanelDocs((prev) => ({
      ...prev,
      [panelIdx]: {
        ...doc,
        layers: [...doc.layers, newLayer],
      },
    }));
    setActiveLayerId(newLayerId);
  };

  const handleToggleLayerVisibility = (panelIdx: number, layerId: string) => {
    const doc = nestedPanelDocs[panelIdx];
    if (!doc) return;
    setNestedPanelDocs((prev) => ({
      ...prev,
      [panelIdx]: {
        ...doc,
        layers: doc.layers.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l)),
      },
    }));
  };

  const handleToggleLayerLock = (panelIdx: number, layerId: string) => {
    const doc = nestedPanelDocs[panelIdx];
    if (!doc) return;
    setNestedPanelDocs((prev) => ({
      ...prev,
      [panelIdx]: {
        ...doc,
        layers: doc.layers.map((l) => (l.id === layerId ? { ...l, locked: !l.locked } : l)),
      },
    }));
  };

  const handleAddKeyframe = (panelIdx: number, layerId: string | null, timeSec: number) => {
    const doc = nestedPanelDocs[panelIdx];
    if (!doc) return;
    const targetLayerId = layerId || doc.layers[0]?.id;
    if (!targetLayerId) return;
    const targetLayer = doc.layers.find((l) => l.id === targetLayerId);
    const currentProps = targetLayer ? getInterpolatedKeyframe(targetLayer.keyframes, timeSec) : {};

    const newKeyframe: PanelKeyframe = {
      id: `kf_${Date.now()}`,
      timeSec: Math.round(timeSec * 10) / 10,
      properties: {
        scale: currentProps.scale ?? 1.05,
        opacity: currentProps.opacity ?? 1.0,
        x: currentProps.x ?? 0,
        y: currentProps.y ?? 0,
        shakeIntensity: currentProps.shakeIntensity ?? 0,
      },
      easing: 'ease_out',
    };

    setNestedPanelDocs((prev) => ({
      ...prev,
      [panelIdx]: {
        ...doc,
        layers: doc.layers.map((l) =>
          l.id === targetLayerId
            ? {
                ...l,
                keyframes: [...l.keyframes.filter((k) => Math.abs(k.timeSec - timeSec) > 0.1), newKeyframe].sort(
                  (a, b) => a.timeSec - b.timeSec
                ),
              }
            : l
        ),
      },
    }));
  };

  // ── Live Auto-Keyframing Property Slider Updater & 1-Click Animation Presets ──
  const handleUpdateLayerKeyframeProperty = (
    panelIdx: number,
    layerId: string | null,
    prop: keyof PanelKeyframe['properties'],
    value: number
  ) => {
    const doc = nestedPanelDocs[panelIdx];
    if (!doc) return;
    const targetLayerId = layerId || doc.layers[0]?.id;
    if (!targetLayerId) return;
    const targetLayer = doc.layers.find((l) => l.id === targetLayerId);
    if (!targetLayer) return;

    const scrubTime = Math.round(panelTimelineTime * 10) / 10;
    const currentProps = getInterpolatedKeyframe(targetLayer.keyframes, scrubTime);

    const updatedKf: PanelKeyframe = {
      id: `kf_${Date.now()}`,
      timeSec: scrubTime,
      properties: {
        scale: currentProps.scale ?? 1.0,
        opacity: currentProps.opacity ?? 1.0,
        x: currentProps.x ?? 0,
        y: currentProps.y ?? 0,
        shakeIntensity: currentProps.shakeIntensity ?? 0,
        [prop]: value,
      },
      easing: 'ease_out',
    };

    setNestedPanelDocs((prev) => ({
      ...prev,
      [panelIdx]: {
        ...doc,
        layers: doc.layers.map((l) =>
          l.id === targetLayerId
            ? {
                ...l,
                keyframes: [...l.keyframes.filter((k) => Math.abs(k.timeSec - scrubTime) > 0.1), updatedKf].sort(
                  (a, b) => a.timeSec - b.timeSec
                ),
              }
            : l
        ),
      },
    }));
  };

  const handleApplyLayerAnimationPreset = (panelIdx: number, layerId: string | null, presetId: string) => {
    const doc = nestedPanelDocs[panelIdx];
    if (!doc) return;
    const targetLayerId = layerId || doc.layers[0]?.id;
    const preset = LAYER_ANIMATION_PRESETS.find((p) => p.id === presetId);
    if (!targetLayerId || !preset) return;

    setNestedPanelDocs((prev) => ({
      ...prev,
      [panelIdx]: {
        ...doc,
        layers: doc.layers.map((l) =>
          l.id === targetLayerId
            ? {
                ...l,
                keyframes: preset.createKeyframes(doc.timelineDurationSec || 4.0),
              }
            : l
        ),
      },
    }));
  };

  // ── Story Magic Folio & Sequential Living Templates Handlers ──
  const handleLoadStorybookTemplate = (bookId: string) => {
    const book = platformStorybooks.find((b) => b.id === bookId);
    if (!book) return;
    setSelectedStorybookTemplateId(bookId);
    const context = convertShowcaseBookToStorybookContext(book);
    setStorybookContext(context);
    setActiveSpreadIndex(0);
    if (context.spreads[0]) {
      setStoryInputText(context.spreads[0].rightPageProse);
    }
    const newStickers = context.cast.slice(0, 3).map((c, i) => ({
      id: `stk_${Date.now()}_${i}`,
      name: c.name,
      emoji: c.emoji,
      quote: c.quote,
      xPct: 25 + i * 25,
      yPct: 45 + (i % 2) * 15,
    }));
    setDroppedStickers(newStickers);
  };

  const handleLoadComicTemplate = (comicId: string) => {
    const comic = platformComics.find((c) => c.id === comicId);
    if (!comic) return;
    setSelectedComicTemplateId(comicId);
    const allLoadedPages = convertShowcaseComicToAllStudioPages(comic);
    if (allLoadedPages && allLoadedPages.length > 0) {
      setPages(allLoadedPages);
      setPage(allLoadedPages[0]);
      setActivePageIdx(0);
    } else {
      const newPage = convertShowcaseComicToStudioPage(comic, 0);
      setPages([newPage]);
      setPage(newPage);
      setActivePageIdx(0);
    }
    setActivePanelIdx(0);
  };


  const handleSpreadChange = (newIdx: number) => {
    if (newIdx < 0 || newIdx >= storybookContext.spreads.length) return;
    setActiveSpreadIndex(newIdx);
    if (storybookContext.spreads[newIdx]) {
      setStoryInputText(storybookContext.spreads[newIdx].rightPageProse);
    }
  };

  const handleMagicStoryWand = () => {
    const analyzed = analyzeStorybookDocumentContext(storyInputText, page.title);
    setStorybookContext(analyzed);
    setActiveSpreadIndex(0);

    // Apply first spread to panel 0
    if (analyzed.spreads[0]) {
      const updatedPanels = [...page.panels];
      if (updatedPanels[0]) {
        updatedPanels[0].actionPrompt = analyzed.spreads[0].leftPageIllustrationPrompt;
        updatedPanels[0].balloons = [
          {
            id: `bubble_st_${Date.now()}`,
            type: 'speech',
            text: analyzed.spreads[0].rightPageProse.slice(0, 90) + '...',
            speakerName: analyzed.spreads[0].featuredCharacters[0] || 'Storybook',
            xPct: 30,
            yPct: 25,
            tailDirection: 'bottom_left',
          },
        ];
      }
      setPage({ ...page, panels: updatedPanels });
    }
  };

  const handleNarrateSpread = async () => {
    const spread = storybookContext.spreads[activeSpreadIndex];
    if (!spread || isNarratingStory) return;
    setIsNarratingStory(true);
    try {
      const res = await synthesizePanelVoiceTake({
        text: spread.rightPageProse,
        speakerName: spread.featuredCharacters[0] || 'Storyteller',
        emotion: spread.suggestedVoiceMood === 'gentle_bedtime' ? 'whisper' : 'cheerful',
      });
      const audio = new Audio(res.audioUrl);
      audio.onended = () => setIsNarratingStory(false);
      await audio.play();
    } catch {
      setIsNarratingStory(false);
    }
  };

  const handleDropSticker = (char: (typeof storybookContext.cast)[0]) => {
    const newSticker = {
      id: `stk_${Date.now()}`,
      name: char.name,
      emoji: char.emoji,
      quote: char.quote,
      xPct: 20 + Math.random() * 50,
      yPct: 30 + Math.random() * 40,
    };
    setDroppedStickers((prev) => [...prev, newSticker]);

    // Synthesize quote
    synthesizePanelVoiceTake({
      text: char.quote,
      speakerName: char.name,
      emotion: 'cheerful',
    }).then((res) => {
      const audio = new Audio(res.audioUrl);
      audio.play().catch(() => {});
    });
  };

  // ── Drawing Events (Autodesk Sketchbook Parity + Two-Way Ink Persistence + Undo/Redo) ──
  const saveCanvasInkSnapshot = (pIdx: number) => {
    const canvas = canvasRefs.current[pIdx];
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    setNestedPanelDocs((prev) => {
      const currentDoc = prev[pIdx] || createDefaultNestedPanelDoc(page.panels[pIdx], pIdx, page.id);
      const prevStack = currentDoc.inkUndoStack || [];
      const nextUndo = currentDoc.inkDataUrl ? [...prevStack.slice(-19), currentDoc.inkDataUrl] : prevStack;
      return {
        ...prev,
        [pIdx]: {
          ...currentDoc,
          inkDataUrl: dataUrl,
          inkUndoStack: nextUndo,
          inkRedoStack: [],
        },
      };
    });
  };

  const handleUndoInk = (pIdx: number) => {
    const doc = nestedPanelDocs[pIdx];
    const canvas = canvasRefs.current[pIdx];
    if (!doc || !canvas) return;
    const undoStack = doc.inkUndoStack || [];
    const redoStack = doc.inkRedoStack || [];
    if (undoStack.length === 0 && !doc.inkDataUrl) return;

    const previousDataUrl = undoStack.length > 0 ? undoStack[undoStack.length - 1] : undefined;
    const nextUndo = undoStack.slice(0, -1);
    const nextRedo = doc.inkDataUrl ? [...redoStack, doc.inkDataUrl] : redoStack;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (previousDataUrl) {
        const img = new Image();
        img.onload = () => {
          ctx.globalCompositeOperation = 'source-over';
          ctx.globalAlpha = 1.0;
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        };
        img.src = previousDataUrl;
      }
    }

    setNestedPanelDocs((prev) => ({
      ...prev,
      [pIdx]: {
        ...doc,
        inkDataUrl: previousDataUrl,
        inkUndoStack: nextUndo,
        inkRedoStack: nextRedo,
      },
    }));
  };

  const handleRedoInk = (pIdx: number) => {
    const doc = nestedPanelDocs[pIdx];
    const canvas = canvasRefs.current[pIdx];
    if (!doc || !canvas) return;
    const redoStack = doc.inkRedoStack || [];
    if (redoStack.length === 0) return;

    const restoredDataUrl = redoStack[redoStack.length - 1];
    const nextRedo = redoStack.slice(0, -1);
    const nextUndo = doc.inkDataUrl ? [...(doc.inkUndoStack || []), doc.inkDataUrl] : doc.inkUndoStack || [];

    const ctx = canvas.getContext('2d');
    if (ctx && restoredDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1.0;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = restoredDataUrl;
    }

    setNestedPanelDocs((prev) => ({
      ...prev,
      [pIdx]: {
        ...doc,
        inkDataUrl: restoredDataUrl,
        inkUndoStack: nextUndo,
        inkRedoStack: nextRedo,
      },
    }));
  };

  const startDrawing = (e: React.PointerEvent<HTMLCanvasElement>, pIdx: number) => {
    if (activeTool !== 'BRUSH' && activeTool !== 'ERASER') return;
    const canvas = canvasRefs.current[pIdx];
    if (!canvas) return;

    isDrawingRef.current = true;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const pressure = e.pressure > 0 ? e.pressure : 0.5;

    currentStrokePoints.current = [{ x, y, pressure, time: Date.now() }];
  };

  const drawMove = (e: React.PointerEvent<HTMLCanvasElement>, pIdx: number) => {
    if (!isDrawingRef.current || (activeTool !== 'BRUSH' && activeTool !== 'ERASER')) return;
    const canvas = canvasRefs.current[pIdx];
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const pressure = e.pressure > 0 ? e.pressure : 0.5;

    currentStrokePoints.current.push({ x, y, pressure, time: Date.now() });

    // Streamline EMA smoothing
    const smoothed = streamlineSmooth(currentStrokePoints.current, stabilizerSmoothing);
    if (smoothed.length < 2) return;

    const brush = SKETCHBOOK_BRUSH_PRESETS[selectedBrushId] || SKETCHBOOK_BRUSH_PRESETS.g_pen;
    ctx.lineWidth = Math.max(1, brushSize * (pressure * (1 - brush.minWidthRatio) + brush.minWidthRatio));
    ctx.lineCap = brush.roundCap ? 'round' : 'square';
    ctx.lineJoin = 'round';

    if (activeTool === 'ERASER') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = brush.blendMode as GlobalCompositeOperation;
      ctx.strokeStyle = brushColor;
      ctx.globalAlpha = brushOpacity;
    }

    const p1 = smoothed[smoothed.length - 2];
    const p2 = smoothed[smoothed.length - 1];

    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();

    // Symmetry Y-mirror drawing
    if (perspectiveMode === 'SYMMETRY_Y') {
      const mX1 = canvas.width - p1.x;
      const mX2 = canvas.width - p2.x;
      ctx.beginPath();
      ctx.moveTo(mX1, p1.y);
      ctx.lineTo(mX2, p2.y);
      ctx.stroke();
    }
  };

  const stopDrawing = (pIdx?: number) => {
    if (isDrawingRef.current && pIdx !== undefined) {
      saveCanvasInkSnapshot(pIdx);
    }
    isDrawingRef.current = false;
    currentStrokePoints.current = [];
  };

  const handleClearDrawing = (pIdx: number) => {
    const canvas = canvasRefs.current[pIdx];
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    saveCanvasInkSnapshot(pIdx);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setNestedPanelDocs((prev) => {
      const doc = prev[pIdx];
      if (!doc) return prev;
      return {
        ...prev,
        [pIdx]: {
          ...doc,
          inkDataUrl: undefined,
        },
      };
    });
  };

  const activeMotion = panelMotions[activePanelIdx] || DEFAULT_PANEL_MOTION_CONFIG;
  const currentSpread = storybookContext.spreads[activeSpreadIndex] || storybookContext.spreads[0];
  const focusedPanelIdx = deepEditPanelIdx !== null ? deepEditPanelIdx : activePanelIdx;
  const focusedPanel = page.panels[focusedPanelIdx] || page.panels[0];
  const selectedBalloonObj = focusedPanel?.balloons.find((b) => b.id === selectedBubbleId) || null;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        backgroundColor: '#090a0f',
        color: '#e2e8f0',
        fontFamily: studioMode === 'STORY_FOLIO' ? '"Comic Sans MS", "Chalkboard", system-ui, sans-serif' : 'Inter, system-ui, sans-serif',
        overflow: 'hidden',
        userSelect: 'none',
        position: 'relative',
      }}
    >
      {/* ── TOP HEADER & PRIMARY MODE SWITCHER ── */}
      <div
        className="glass-toolbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 18px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          background: 'rgba(14, 16, 24, 0.85)',
          backdropFilter: 'blur(16px)',
          zIndex: 30,
        }}
      >
        {/* Brand & Studio Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              padding: '6px',
              borderRadius: '8px',
              background: studioMode === 'STORY_FOLIO' ? 'var(--pj-grad-ember)' : 'var(--pj-grad-brand)',
              color: '#fff',
              boxShadow: '0 4px 12px rgba(107, 0, 153, 0.4)',
            }}
          >
            <BookOpen size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '15px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ letterSpacing: '-0.3px' }}>
                {studioMode === 'STORY_FOLIO'
                  ? '🌟 Story Magic Folio (Storybook Studio)'
                  : '⚡ Master Sequential Studio (Comics, Manga & Webtoons)'}
              </span>
              <span
                style={{
                  fontSize: '10px',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(0, 218, 243, 0.12)',
                  color: 'var(--pj-cyan)',
                  border: '1px solid rgba(0, 218, 243, 0.3)',
                  fontWeight: 600,
                }}
              >
                {canSeePumpkinPatch ? '🎃 Pumpkin Patch v4 Parity' : '✨ Council V4 Base Template'}
              </span>
            </div>
          </div>
        </div>

        {/* Primary Studio Mode Tabs (Unified 1 & 3 vs Design 2 Storybook) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div
            style={{
              display: 'flex',
              backgroundColor: '#07080d',
              padding: '3px',
              borderRadius: '24px',
              border: '1px solid #232838',
            }}
          >
            {/* Mode A: Master Sequential Studio (Combines 1 & 3 + Lorea) */}
            <button
              onClick={() => {
                setStudioMode('MASTER_SEQUENTIAL');
                setActiveTab('MOTION_CINEMAGRAPH');
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '20px',
                fontSize: '11px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                background: studioMode === 'MASTER_SEQUENTIAL' ? 'var(--pj-grad-brand)' : 'transparent',
                color: studioMode === 'MASTER_SEQUENTIAL' ? '#fff' : '#94a3b8',
                boxShadow: studioMode === 'MASTER_SEQUENTIAL' ? '0 2px 10px rgba(212, 0, 85, 0.4)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              <Shield size={13} />
              <span>⚡ Master Sequential Studio</span>
            </button>

            {/* Mode B: Story Magic Folio (Design 2 Dedicated Storybooks) */}
            <button
              onClick={() => {
                setStudioMode('STORY_FOLIO');
                setActiveTab('STORY_MAGIC');
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '20px',
                fontSize: '11px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                background: studioMode === 'STORY_FOLIO' ? 'var(--pj-grad-ember)' : 'transparent',
                color: studioMode === 'STORY_FOLIO' ? '#000' : '#94a3b8',
                boxShadow: studioMode === 'STORY_FOLIO' ? '0 2px 10px rgba(255, 140, 0, 0.4)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              <Smile size={13} />
              <span>🌟 Story Magic Folio</span>
            </button>
          </div>

          {/* Beginner Guided 1-2-3 vs Pro Studio Complexity Toggle */}
          <div
            style={{
              display: 'flex',
              backgroundColor: '#07080d',
              padding: '3px',
              borderRadius: '20px',
              border: '1px solid #232838',
            }}
            title="Switch between Kid/Beginner Guided 1-2-3 Wizard and Full Pro Studio Dock"
          >
            <button
              onClick={() => setWorkflowComplexity('GUIDED')}
              style={{
                padding: '4px 10px',
                borderRadius: '16px',
                fontSize: '10px',
                fontWeight: 800,
                border: 'none',
                cursor: 'pointer',
                backgroundColor: workflowComplexity === 'GUIDED' ? '#22c55e' : 'transparent',
                color: workflowComplexity === 'GUIDED' ? '#000' : '#94a3b8',
              }}
            >
              🌱 Guided 1-2-3
            </button>
            <button
              onClick={() => setWorkflowComplexity('PRO')}
              style={{
                padding: '4px 10px',
                borderRadius: '16px',
                fontSize: '10px',
                fontWeight: 800,
                border: 'none',
                cursor: 'pointer',
                backgroundColor: workflowComplexity === 'PRO' ? '#2563eb' : 'transparent',
                color: workflowComplexity === 'PRO' ? '#fff' : '#94a3b8',
              }}
            >
              🎛️ Pro Studio
            </button>
          </div>

          {/* Lorea Pending Handoff Badge Button */}
          {loreaHandoffFound && (
            <button
              onClick={handleImportLoreaHandoff}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '6px 12px',
                borderRadius: '16px',
                background: 'linear-gradient(135deg, #00daf3 0%, #6b0099 100%)',
                color: '#fff',
                fontSize: '11px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                boxShadow: '0 0 12px rgba(0, 218, 243, 0.5)',
              }}
            >
              <Bookmark size={13} />
              <span>Import Lorea Script!</span>
            </button>
          )}

          {/* Living Comic & Manga Template Selector */}
          {studioMode === 'MASTER_SEQUENTIAL' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: 'rgba(255, 255, 255, 0.06)',
                padding: '3px 10px',
                borderRadius: '16px',
                border: '1px solid rgba(255, 255, 255, 0.12)',
              }}
            >
              <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>⚡ Comic:</span>
              <select
                value={selectedComicTemplateId}
                onChange={(e) => handleLoadComicTemplate(e.target.value)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#fff',
                  fontSize: '11px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  outline: 'none',
                }}
              >
                {platformComics.map((c) => (
                  <option key={c.id} value={c.id} style={{ background: '#12141f', color: '#fff' }}>
                    {c.title} ({c.genre})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Sequential Play Motion Comic */}
          <button
            onClick={() => setIsTimelinePlaying(!isTimelinePlaying)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '6px 14px',
              borderRadius: '6px',
              backgroundColor: isTimelinePlaying ? '#ef4444' : '#22c55e',
              color: '#fff',
              fontWeight: 700,
              fontSize: '11px',
              border: 'none',
              cursor: 'pointer',
              boxShadow: isTimelinePlaying ? '0 0 10px rgba(239, 68, 68, 0.5)' : 'none',
            }}
          >
            {isTimelinePlaying ? <Pause size={14} /> : <Play size={14} />}
            <span>{isTimelinePlaying ? 'Pause Timeline' : 'Play Motion Comic'}</span>
          </button>

          {/* Screenplay Fountain Export */}
          <button
            onClick={() => {
              const sc = exportComicToFountainScreenplay(page);
              const blob = new Blob([sc.fountainText], { type: 'text/plain;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `${page.title.toLowerCase().replace(/\s+/g, '_')}_screenplay.fountain`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            title="Export Hollywood Screenplay (Fountain)"
            style={{
              padding: '6px 10px',
              borderRadius: '6px',
              backgroundColor: '#1b1d28',
              color: '#cbd5e1',
              border: '1px solid #2d3348',
              fontSize: '11px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <FileText size={13} />
            <span>Screenplay</span>
          </button>

          {/* Insert to Tela Document */}
          <button
            onClick={() => onInsertIntoTelaDoc?.(page)}
            style={{
              padding: '6px 14px',
              borderRadius: '6px',
              background: 'var(--pj-grad-brand)',
              color: '#fff',
              fontWeight: 700,
              fontSize: '11px',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 2px 10px rgba(107, 0, 153, 0.4)',
            }}
          >
            <Check size={14} />
            <span>Insert to {CANVAS_BRAND}</span>
          </button>

          {onClose && (
            <button
              onClick={onClose}
              style={{
                background: 'none',
                border: 'none',
                color: '#64748b',
                fontSize: '18px',
                cursor: 'pointer',
                marginLeft: '8px',
              }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* ── SECONDARY SUB-TOOLBAR & MANGA CONTROLS ── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 18px',
          backgroundColor: '#0d0e14',
          borderBottom: '1px solid #1c202d',
          fontSize: '11px',
          zIndex: 20,
          flexWrap: 'wrap',
          gap: '6px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {/* Tool Mode Buttons */}
          <button
            onClick={() => setActiveTool('SELECT')}
            style={{
              padding: '4px 10px',
              borderRadius: '4px',
              backgroundColor: activeTool === 'SELECT' ? '#2563eb' : '#161922',
              color: activeTool === 'SELECT' ? '#fff' : '#94a3b8',
              border: '1px solid #272d3e',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Move size={13} />
            <span>Select / Drag</span>
          </button>

          <button
            onClick={() => setActiveTool('BRUSH')}
            style={{
              padding: '4px 10px',
              borderRadius: '4px',
              backgroundColor: activeTool === 'BRUSH' ? '#2563eb' : '#161922',
              color: activeTool === 'BRUSH' ? '#fff' : '#94a3b8',
              border: '1px solid #272d3e',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <PenTool size={13} />
            <span>Sketchbook Inker</span>
          </button>

          <button
            onClick={() => setActiveTool('ERASER')}
            style={{
              padding: '4px 10px',
              borderRadius: '4px',
              backgroundColor: activeTool === 'ERASER' ? '#2563eb' : '#161922',
              color: activeTool === 'ERASER' ? '#fff' : '#94a3b8',
              border: '1px solid #272d3e',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Scissors size={13} />
            <span>Eraser</span>
          </button>

          {/* Two-Way Ink Undo / Redo Buttons */}
          <button
            onClick={() => handleUndoInk(focusedPanelIdx)}
            title="Undo Ink Stroke (Ctrl+Z)"
            style={{
              padding: '4px 8px',
              borderRadius: '4px',
              backgroundColor: '#161922',
              color: (nestedPanelDocs[focusedPanelIdx]?.inkUndoStack?.length || nestedPanelDocs[focusedPanelIdx]?.inkDataUrl) ? 'var(--pj-cyan)' : '#64748b',
              border: '1px solid #272d3e',
              cursor: 'pointer',
              fontSize: '10px',
              fontWeight: 700,
            }}
          >
            ↩ Undo
          </button>
          <button
            onClick={() => handleRedoInk(focusedPanelIdx)}
            title="Redo Ink Stroke (Ctrl+Y)"
            style={{
              padding: '4px 8px',
              borderRadius: '4px',
              backgroundColor: '#161922',
              color: (nestedPanelDocs[focusedPanelIdx]?.inkRedoStack?.length || 0) > 0 ? 'var(--pj-cyan)' : '#64748b',
              border: '1px solid #272d3e',
              cursor: 'pointer',
              fontSize: '10px',
              fontWeight: 700,
            }}
          >
            ↪ Redo
          </button>

          {/* Inking Controls Bar */}
          {activeTool === 'BRUSH' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: '4px' }}>
              <select
                value={selectedBrushId}
                onChange={(e) => setSelectedBrushId(e.target.value)}
                style={{
                  backgroundColor: '#161922',
                  color: '#fff',
                  border: '1px solid #272d3e',
                  borderRadius: '4px',
                  padding: '3px 6px',
                  fontSize: '11px',
                }}
              >
                {SKETCHBOOK_BRUSH_LIST.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <input
                type="color"
                value={brushColor}
                onChange={(e) => setBrushColor(e.target.value)}
                style={{ width: '22px', height: '22px', border: 'none', background: 'none', cursor: 'pointer' }}
              />

              <span style={{ color: '#94a3b8', fontSize: '10px' }}>Size:</span>
              <input
                type="range"
                min="1"
                max="40"
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                style={{ width: '50px' }}
              />

              <span style={{ color: '#94a3b8', fontSize: '10px' }}>Smooth:</span>
              <input
                type="range"
                min="0"
                max="0.95"
                step="0.05"
                value={stabilizerSmoothing}
                onChange={(e) => setStabilizerSmoothing(Number(e.target.value))}
                style={{ width: '50px' }}
              />

              <select
                value={perspectiveMode}
                onChange={(e) => setPerspectiveMode(e.target.value as PerspectiveGuideMode)}
                style={{
                  backgroundColor: '#161922',
                  color: perspectiveMode !== 'OFF' ? 'var(--pj-cyan)' : '#94a3b8',
                  border: '1px solid #272d3e',
                  borderRadius: '4px',
                  padding: '3px 6px',
                  fontSize: '10px',
                }}
              >
                <option value="OFF">Guides: Off</option>
                <option value="1_POINT">1-Point Perspective</option>
                <option value="2_POINT">2-Point Perspective</option>
                <option value="3_POINT">3-Point Perspective</option>
                <option value="SYMMETRY_Y">Symmetry Mirror (Y-Axis)</option>
              </select>

              <button
                onClick={() => handleClearDrawing(focusedPanelIdx)}
                style={{
                  padding: '3px 6px',
                  borderRadius: '3px',
                  backgroundColor: '#272d3e',
                  color: '#e2e8f0',
                  border: 'none',
                  fontSize: '10px',
                  cursor: 'pointer',
                }}
              >
                Clear Ink
              </button>
            </div>
          )}

          {/* Master Sequential Sub-Switches + Multi-Page Sorter */}
          {studioMode === 'MASTER_SEQUENTIAL' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: '8px', borderLeft: '1px solid #272d3e', paddingLeft: '10px' }}>
              <button
                onClick={() => setSequentialView('COUNCIL_V4_GRAPHIC_NOVEL')}
                style={{
                  padding: '4px 10px',
                  borderRadius: '4px',
                  background: sequentialView === 'COUNCIL_V4_GRAPHIC_NOVEL' ? 'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)' : 'rgba(245, 158, 11, 0.12)',
                  color: sequentialView === 'COUNCIL_V4_GRAPHIC_NOVEL' ? '#000' : '#fbbf24',
                  border: sequentialView === 'COUNCIL_V4_GRAPHIC_NOVEL' ? '1px solid #fbbf24' : '1px solid rgba(245, 158, 11, 0.35)',
                  cursor: 'pointer',
                  fontWeight: 800,
                }}
                title="Council V4 Living Graphic Novel Studio (Multi-Tier Choreography, Double-Click Hand Reframe, Non-Destructive Alt Text Layer, ±60s Frame Scrubber & Video Loops)"
              >
                🎃 Council V4 Living Graphic Novel
              </button>
              <button
                onClick={() => setSequentialView('PAGE_GRID')}
                style={{
                  padding: '4px 8px',
                  borderRadius: '4px',
                  backgroundColor: sequentialView === 'PAGE_GRID' ? '#272d3e' : 'transparent',
                  color: sequentialView === 'PAGE_GRID' ? '#fff' : '#94a3b8',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: sequentialView === 'PAGE_GRID' ? 700 : 500,
                }}
              >
                📄 Page Grid
              </button>
              <button
                onClick={() => setSequentialView('WEBTOON_STREAM')}
                style={{
                  padding: '4px 8px',
                  borderRadius: '4px',
                  backgroundColor: sequentialView === 'WEBTOON_STREAM' ? '#272d3e' : 'transparent',
                  color: sequentialView === 'WEBTOON_STREAM' ? 'var(--pj-cyan)' : '#94a3b8',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: sequentialView === 'WEBTOON_STREAM' ? 700 : 500,
                }}
              >
                📜 Webtoon Stream
              </button>

              <button
                onClick={() => setIsBlackAndWhite(!isBlackAndWhite)}
                style={{
                  padding: '4px 8px',
                  borderRadius: '4px',
                  backgroundColor: isBlackAndWhite ? '#334155' : 'transparent',
                  color: isBlackAndWhite ? '#fff' : '#94a3b8',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                {isBlackAndWhite ? '🏁 B/W Manga' : '🌈 Color'}
              </button>
              <button
                onClick={() => setIsScreentoneEnabled(!isScreentoneEnabled)}
                style={{
                  padding: '4px 8px',
                  borderRadius: '4px',
                  backgroundColor: isScreentoneEnabled ? '#334155' : 'transparent',
                  color: isScreentoneEnabled ? 'var(--pj-cyan)' : '#94a3b8',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                60 LPI Tone
              </button>

              {/* Multi-Page Comic Issue Sorter Pills */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: '6px', borderLeft: '1px solid #272d3e', paddingLeft: '8px' }}>
                {pages.map((pg, pIdx) => (
                  <button
                    key={pg.id}
                    onClick={() => handleSelectPage(pIdx)}
                    style={{
                      padding: '3px 8px',
                      borderRadius: '4px',
                      backgroundColor: activePageIdx === pIdx ? 'var(--pj-cyan)' : '#161922',
                      color: activePageIdx === pIdx ? '#000' : '#cbd5e1',
                      border: '1px solid #272d3e',
                      fontSize: '10px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    Pg {pIdx + 1}
                  </button>
                ))}
                <button
                  onClick={handleAddPage}
                  title="Add New Comic Page to Issue"
                  style={{
                    padding: '3px 7px',
                    borderRadius: '4px',
                    backgroundColor: '#1b2234',
                    color: '#4ade80',
                    border: '1px solid rgba(74, 222, 128, 0.35)',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  + Page
                </button>
                <button
                  onClick={handleDuplicatePage}
                  title="Duplicate Current Page"
                  style={{
                    padding: '3px 7px',
                    borderRadius: '4px',
                    backgroundColor: '#161922',
                    color: '#94a3b8',
                    border: '1px solid #272d3e',
                    fontSize: '10px',
                    cursor: 'pointer',
                  }}
                >
                  Clone
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right Action Quick Triggers: Non-Destructive Panel Split, Merge, Diagonal Slash & Render */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            onClick={() => handleSplitHorizontal(focusedPanelIdx)}
            title="Split Active Panel Horizontally (Non-Destructive)"
            style={{
              padding: '4px 8px',
              borderRadius: '4px',
              backgroundColor: '#1e2230',
              color: '#cbd5e1',
              border: '1px solid #2d3448',
              cursor: 'pointer',
              fontSize: '10px',
              fontWeight: 700,
            }}
          >
            ➗ Split H
          </button>
          <button
            onClick={() => handleSplitVertical(focusedPanelIdx)}
            title="Split Active Panel Vertically (Non-Destructive)"
            style={{
              padding: '4px 8px',
              borderRadius: '4px',
              backgroundColor: '#1e2230',
              color: '#cbd5e1',
              border: '1px solid #2d3448',
              cursor: 'pointer',
              fontSize: '10px',
              fontWeight: 700,
            }}
          >
            ⏸ Split V
          </button>
          <button
            onClick={() => handleApplyDiagonalSlash(focusedPanelIdx)}
            title="Cycle Dynamic Manga Diagonal Action Slash"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 8px',
              borderRadius: '4px',
              backgroundColor: '#1e2230',
              color: '#38bdf8',
              border: '1px solid #2d3448',
              cursor: 'pointer',
              fontSize: '10px',
              fontWeight: 700,
            }}
          >
            <Scissors size={11} />
            <span>Slash /</span>
          </button>
          {page.panels.length > 1 && (
            <button
              onClick={() => handleDeleteMergePanel(focusedPanelIdx)}
              title="Delete & Merge Panel Space into Neighbor"
              style={{
                padding: '4px 7px',
                borderRadius: '4px',
                backgroundColor: '#1e2230',
                color: '#f87171',
                border: '1px solid #2d3448',
                cursor: 'pointer',
                fontSize: '10px',
              }}
            >
              Merge
            </button>
          )}

          <button
            onClick={() => handleRenderProceduralPlate(focusedPanelIdx)}
            title="Generate Procedural Stylized Art Plate for Active Panel"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              borderRadius: '4px',
              background: 'linear-gradient(135deg, #00daf3 0%, #6b0099 100%)',
              color: '#fff',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              fontSize: '10px',
            }}
          >
            <Sparkles size={12} />
            <span>Render Art (P{focusedPanelIdx + 1})</span>
          </button>

          <button
            onClick={() => handleTriggerActionPanel(focusedPanelIdx)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              borderRadius: '4px',
              background: 'linear-gradient(135deg, #d40055 0%, #ff8c00 100%)',
              color: '#fff',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              fontSize: '10px',
            }}
          >
            <Zap size={12} />
            <span>Test Motion (P{focusedPanelIdx + 1})</span>
          </button>
        </div>
      </div>

      {/* ── MAIN STUDIO BODY: 3 COLUMNS ── */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
        {/* LEFT COLUMN: GUIDED 1-2-3 WIZARD OR PRO STUDIO DOCK */}
        <div
          style={{
            width: '340px',
            backgroundColor: '#10121a',
            borderRight: '1px solid #1f2330',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {workflowComplexity === 'GUIDED' ? (
            /* ── BEGINNER / CLASSROOM GUIDED 1-2-3 WIZARD ── */
            <div style={{ flex: 1, overflowY: 'auto', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ padding: '10px', borderRadius: '8px', background: 'linear-gradient(135deg, rgba(34, 197, 94, 0.16), rgba(0, 218, 243, 0.12))', border: '1px solid rgba(34, 197, 94, 0.35)' }}>
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#4ade80' }}>🌱 Guided 1-2-3 Creator Wizard</div>
                <div style={{ fontSize: '10px', color: '#cbd5e1', marginTop: '2px' }}>
                  Make a comic or picture book in 3 easy steps! Switch to <b>Pro Studio</b> anytime for full multi-track controls.
                </div>
              </div>

              {/* Step Switcher Pills */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
                {[
                  { step: 1 as const, label: '1. Story & Cast' },
                  { step: 2 as const, label: '2. Draw & Talk' },
                  { step: 3 as const, label: '3. Animate!' },
                ].map((s) => (
                  <button
                    key={s.step}
                    onClick={() => setGuidedStep(s.step)}
                    style={{
                      padding: '8px 6px',
                      borderRadius: '6px',
                      backgroundColor: guidedStep === s.step ? '#22c55e' : '#161924',
                      color: guidedStep === s.step ? '#000' : '#cbd5e1',
                      border: '1px solid #272d3e',
                      fontSize: '11px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {guidedStep === 1 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#fff' }}>Step 1: Choose a Living Template or Layout</div>
                  <select
                    value={selectedComicTemplateId}
                    onChange={(e) => handleLoadComicTemplate(e.target.value)}
                    style={{ width: '100%', padding: '8px', borderRadius: '6px', backgroundColor: '#151824', color: '#fff', border: '1px solid #272d3e', fontSize: '12px' }}
                  >
                    {platformComics.map((c) => (
                      <option key={c.id} value={c.id}>{c.title} ({c.genre})</option>
                    ))}
                  </select>
                  <button
                    onClick={() => handleRenderProceduralPlate(focusedPanelIdx)}
                    style={{ padding: '10px', borderRadius: '8px', background: 'var(--pj-grad-brand)', color: '#fff', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}
                  >
                    ✨ Generate Artwork for Panel {focusedPanelIdx + 1}
                  </button>
                  <button
                    onClick={() => setGuidedStep(2)}
                    style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#1e293b', color: '#38bdf8', border: '1px solid #334155', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}
                  >
                    Next: Add Speech Bubbles & Draw ▶
                  </button>
                </div>
              )}

              {guidedStep === 2 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#fff' }}>Step 2: Add Speech Bubbles, SFX & Ink</div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <button
                      onClick={() => handleAddBubble('speech_classic')}
                      style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#151824', color: '#fff', border: '1px solid #272d3e', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      💬 Add Speech Bubble
                    </button>
                    <button
                      onClick={() => handleAddSfx(JAPANESE_SFX_STAMPS[0])}
                      style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#151824', color: '#ff3366', border: '1px solid #272d3e', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                    >
                      💥 Stamp ドーン SFX
                    </button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                    <button
                      onClick={() => handleSplitHorizontal(focusedPanelIdx)}
                      style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#151824', color: '#cbd5e1', border: '1px solid #272d3e', fontSize: '11px', cursor: 'pointer' }}
                    >
                      ➗ Split Panel H
                    </button>
                    <button
                      onClick={() => handleSplitVertical(focusedPanelIdx)}
                      style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#151824', color: '#cbd5e1', border: '1px solid #272d3e', fontSize: '11px', cursor: 'pointer' }}
                    >
                      ⏸ Split Panel V
                    </button>
                  </div>
                  <button
                    onClick={() => setDeepEditPanelIdx(focusedPanelIdx)}
                    style={{ padding: '10px', borderRadius: '8px', backgroundColor: 'rgba(0, 218, 243, 0.15)', color: 'var(--pj-cyan)', border: '1px solid var(--pj-cyan)', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}
                  >
                    🔍 Open Panel {focusedPanelIdx + 1} in Full-Page Deep Edit
                  </button>
                  <button
                    onClick={() => setGuidedStep(3)}
                    style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#1e293b', color: '#38bdf8', border: '1px solid #334155', fontWeight: 700, fontSize: '11px', cursor: 'pointer' }}
                  >
                    Next: Bring Panel to Life with Animation & Voice ▶
                  </button>
                </div>
              )}

              {guidedStep === 3 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#fff' }}>Step 3: 1-Click Animation & Voice Acting</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {LAYER_ANIMATION_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() => {
                          handleApplyLayerAnimationPreset(focusedPanelIdx, activeLayerId, preset.id);
                          setIsPanelTimelinePlaying(true);
                        }}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          backgroundColor: '#151824',
                          border: '1px solid #272d3e',
                          color: '#fff',
                          fontSize: '11px',
                          textAlign: 'left',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <span>{preset.emoji} <b>{preset.name}</b></span>
                        <span style={{ fontSize: '9px', color: 'var(--pj-cyan)' }}>Apply ▶</span>
                      </button>
                    ))}
                  </div>
                  <button
                    onClick={() => handleSynthesizeVoiceForPanel(focusedPanelIdx)}
                    style={{ padding: '10px', borderRadius: '8px', backgroundColor: '#16a34a', color: '#fff', border: 'none', fontWeight: 800, fontSize: '12px', cursor: 'pointer' }}
                  >
                    🎙️ Speak Panel {focusedPanelIdx + 1} Aloud
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Tab Navigation Rail */}
              <div
                style={{
                  display: 'flex',
                  overflowX: 'auto',
                  borderBottom: '1px solid #1f2330',
                  backgroundColor: '#0a0b10',
                  padding: '4px',
                  gap: '4px',
                }}
              >
                <button
                  onClick={() => setActiveTab('MOTION_CINEMAGRAPH')}
                  style={{
                    padding: '6px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: activeTab === 'MOTION_CINEMAGRAPH' ? '#212638' : 'transparent',
                    color: activeTab === 'MOTION_CINEMAGRAPH' ? 'var(--pj-magenta)' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  Motion FX
                </button>
                <button
                  onClick={() => setActiveTab('PANEL_TIMELINE')}
                  style={{
                    padding: '6px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: activeTab === 'PANEL_TIMELINE' ? '#212638' : 'transparent',
                    color: activeTab === 'PANEL_TIMELINE' ? 'var(--pj-cyan)' : '#94a3b8',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <FolderPlus size={11} />
                  <span>Layers & TL</span>
                </button>
                <button
                  onClick={() => setActiveTab('LOREA_SCRIPT')}
                  style={{
                    padding: '6px 10px',
                    fontSize: '11px',
                    fontWeight: 700,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: activeTab === 'LOREA_SCRIPT' ? '#212638' : 'transparent',
                    color: activeTab === 'LOREA_SCRIPT' ? 'var(--pj-cyan)' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  Lorea Script
                </button>
                <button
                  onClick={() => setActiveTab('TEMPLATES')}
                  style={{
                    padding: '6px 10px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: activeTab === 'TEMPLATES' ? '#212638' : 'transparent',
                    color: activeTab === 'TEMPLATES' ? '#38bdf8' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  Layouts
                </button>
                <button
                  onClick={() => setActiveTab('BUBBLES')}
                  style={{
                    padding: '6px 10px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: activeTab === 'BUBBLES' ? '#212638' : 'transparent',
                    color: activeTab === 'BUBBLES' ? '#38bdf8' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  Bubbles
                </button>
                <button
                  onClick={() => setActiveTab('SFX')}
                  style={{
                    padding: '6px 10px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: activeTab === 'SFX' ? '#212638' : 'transparent',
                    color: activeTab === 'SFX' ? '#ec4899' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  SFX
                </button>
                <button
                  onClick={() => setActiveTab('PAI_GALLERY')}
                  style={{
                    padding: '6px 10px',
                    fontSize: '11px',
                    fontWeight: 600,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: activeTab === 'PAI_GALLERY' ? '#212638' : 'transparent',
                    color: activeTab === 'PAI_GALLERY' ? '#10b981' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                >
                  PAI
                </button>
              </div>

              {/* Drawer Content */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '14px' }}>
                {/* 1. MOTION, CINEMAGRAPHS & VIDEO PANELS (Pumpkin Patch v4 Parity) */}
                {activeTab === 'MOTION_CINEMAGRAPH' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <Clapperboard size={16} color="var(--pj-magenta)" />
                      <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--pj-magenta)' }}>
                        Panel {focusedPanelIdx + 1} Motion & Cinemagraph
                      </span>
                    </div>

                    {/* Enable Motion Toggle */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px',
                        borderRadius: '6px',
                        backgroundColor: '#151824',
                        border: '1px solid #272d3e',
                      }}
                    >
                      <span style={{ fontSize: '12px', fontWeight: 600 }}>Enable Panel Motion</span>
                      <input
                        type="checkbox"
                        checked={activeMotion.enabled}
                        onChange={(e) => updatePanelMotion(focusedPanelIdx, { enabled: e.target.checked })}
                        style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                      />
                    </div>

                    {/* Media Type Selector (Image vs Looping Video Clip) */}
                    <div>
                      <label style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginBottom: '4px' }}>
                        Media Source:
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                        <button
                          onClick={() => updatePanelMotion(focusedPanelIdx, { mediaType: 'image' })}
                          style={{
                            padding: '6px',
                            borderRadius: '4px',
                            backgroundColor: activeMotion.mediaType === 'image' ? '#2e3549' : '#151824',
                            color: '#fff',
                            border: '1px solid #272d3e',
                            fontSize: '11px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                          }}
                        >
                          <ImageIcon size={13} />
                          <span>Still Image</span>
                        </button>
                        <button
                          onClick={() =>
                            updatePanelMotion(focusedPanelIdx, {
                              mediaType: 'video',
                              videoUrl: activeMotion.videoUrl || DEMO_VIDEO_LOOPS[0].url,
                              enabled: true,
                            })
                          }
                          style={{
                            padding: '6px',
                            borderRadius: '4px',
                            backgroundColor: activeMotion.mediaType === 'video' ? '#2e3549' : '#151824',
                            color: activeMotion.mediaType === 'video' ? '#38bdf8' : '#fff',
                            border: '1px solid #272d3e',
                            fontSize: '11px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                          }}
                        >
                          <Video size={13} />
                          <span>Looping Video</span>
                        </button>
                      </div>
                    </div>

                    {/* Video Preset Clip Selector */}
                    {activeMotion.mediaType === 'video' && (
                      <div>
                        <label style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginBottom: '4px' }}>
                          Looping Video Preset:
                        </label>
                        <select
                          value={activeMotion.videoUrl || DEMO_VIDEO_LOOPS[0].url}
                          onChange={(e) => updatePanelMotion(focusedPanelIdx, { videoUrl: e.target.value, enabled: true })}
                          style={{
                            width: '100%',
                            backgroundColor: '#151824',
                            color: '#fff',
                            border: '1px solid #272d3e',
                            borderRadius: '4px',
                            padding: '6px',
                            fontSize: '11px',
                          }}
                        >
                          {DEMO_VIDEO_LOOPS.map((v) => (
                            <option key={v.id} value={v.url}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Cinemagraph Particle Overlay Preset */}
                    <div>
                      <label style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginBottom: '6px' }}>
                        Cinemagraph Particle Weather:
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                        {CINEMAGRAPH_PRESETS.map((cg) => {
                          const isActive = activeMotion.cinemagraphEffect === cg.id;
                          return (
                            <button
                              key={cg.id}
                              onClick={() =>
                                updatePanelMotion(focusedPanelIdx, {
                                  cinemagraphEffect: cg.id,
                                  cinemagraphIntensity: cg.defaultIntensity,
                                  enabled: true,
                                })
                              }
                              style={{
                                padding: '8px 6px',
                                borderRadius: '6px',
                                backgroundColor: isActive ? 'rgba(212, 0, 85, 0.2)' : '#151824',
                                border: isActive ? '1.5px solid var(--pj-magenta)' : '1px solid #272d3e',
                                color: '#fff',
                                fontSize: '11px',
                                cursor: 'pointer',
                                textAlign: 'left',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                              }}
                            >
                              <span style={{ fontSize: '14px' }}>{cg.emoji}</span>
                              <span style={{ fontWeight: 600 }}>{cg.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Action Motion Camera Choreography */}
                    <div>
                      <label style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginBottom: '4px' }}>
                        Action Camera Motion:
                      </label>
                      <select
                        value={activeMotion.actionMotion}
                        onChange={(e) => updatePanelMotion(focusedPanelIdx, { actionMotion: e.target.value as any, enabled: true })}
                        style={{
                          width: '100%',
                          backgroundColor: '#151824',
                          color: '#fff',
                          border: '1px solid #272d3e',
                          borderRadius: '4px',
                          padding: '6px',
                          fontSize: '11px',
                        }}
                      >
                        <option value="none">No Camera Motion</option>
                        {ACTION_MOTION_PRESETS.map((am) => (
                          <option key={am.id} value={am.id}>
                            {am.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Voice Acting Take Synthesis */}
                    <div
                      style={{
                        backgroundColor: '#151824',
                        border: '1px solid #272d3e',
                        borderRadius: '6px',
                        padding: '10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#22c55e' }}>Voice Acting Take</span>
                        <Mic size={13} color="#22c55e" />
                      </div>
                      <button
                        onClick={() => handleSynthesizeVoiceForPanel(focusedPanelIdx)}
                        disabled={voiceVoiceSynthesizing}
                        style={{
                          padding: '8px',
                          borderRadius: '4px',
                          backgroundColor: '#16a34a',
                          color: '#fff',
                          fontWeight: 600,
                          fontSize: '11px',
                          border: 'none',
                          cursor: voiceVoiceSynthesizing ? 'default' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                      >
                        <Volume2 size={14} />
                        <span>{voiceVoiceSynthesizing ? 'Synthesizing Voice...' : 'Generate Voice Take'}</span>
                      </button>
                      {activeMotion.voiceActingTake?.audioUrl && (
                        <div style={{ fontSize: '10px', color: '#86efac', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Check size={12} />
                          <span>Voice Take Attached ({activeMotion.voiceActingTake.duration}s)</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 1B. PANEL TIMELINE, LIVE KEYFRAME SLIDERS & 1-CLICK ANIMATION PRESETS */}
                {activeTab === 'PANEL_TIMELINE' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <FolderPlus size={15} color="var(--pj-cyan)" />
                        <span style={{ fontWeight: 700, fontSize: '13px', color: '#fff' }}>
                          Panel {focusedPanelIdx + 1} Nested {CANVAS_BRAND} document
                        </span>
                      </div>
                      <button
                        onClick={() => setDeepEditPanelIdx(focusedPanelIdx)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          padding: '4px 8px',
                          borderRadius: '4px',
                          backgroundColor: 'rgba(0, 218, 243, 0.15)',
                          border: '1px solid var(--pj-cyan)',
                          color: 'var(--pj-cyan)',
                          fontSize: '10px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        <Maximize2 size={11} />
                        <span>Deep Edit Canvas</span>
                      </button>
                    </div>

                    {/* Layer Stacks */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>
                          Multi-Track Layers ({nestedPanelDocs[focusedPanelIdx]?.layers.length || 0}):
                        </span>
                        <button
                          onClick={() => handleAddPanelLayer(focusedPanelIdx)}
                          style={{
                            padding: '2px 6px',
                            borderRadius: '3px',
                            backgroundColor: '#1b2030',
                            border: '1px solid #2e364e',
                            color: 'var(--pj-cyan)',
                            fontSize: '9px',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          + Add Layer
                        </button>
                      </div>

                      {(nestedPanelDocs[focusedPanelIdx]?.layers || []).map((layer) => {
                        const isSelected = activeLayerId === layer.id;
                        return (
                          <div
                            key={layer.id}
                            onClick={() => setActiveLayerId(layer.id)}
                            style={{
                              padding: '6px 8px',
                              borderRadius: '6px',
                              backgroundColor: isSelected ? 'rgba(0, 218, 243, 0.12)' : '#141724',
                              border: isSelected ? '1.5px solid var(--pj-cyan)' : '1px solid #232838',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              cursor: 'pointer',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleLayerVisibility(focusedPanelIdx, layer.id);
                                }}
                                style={{ background: 'none', border: 'none', color: layer.visible ? '#38bdf8' : '#64748b', cursor: 'pointer', padding: 0 }}
                              >
                                {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleLayerLock(focusedPanelIdx, layer.id);
                                }}
                                style={{ background: 'none', border: 'none', color: layer.locked ? '#f59e0b' : '#64748b', cursor: 'pointer', padding: 0 }}
                              >
                                <Lock size={12} />
                              </button>
                              <span style={{ fontSize: '11px', fontWeight: 600, color: layer.visible ? '#fff' : '#64748b' }}>
                                {layer.name}
                              </span>
                            </div>
                            <span style={{ fontSize: '9px', padding: '1px 5px', borderRadius: '3px', backgroundColor: '#0d1017', color: 'var(--pj-cyan)' }}>
                              {layer.keyframes.length} kf
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* 1-Click Layer Animation Presets */}
                    <div style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#141724', border: '1px solid #232838', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--pj-magenta)' }}>
                        ⚡ 1-Click Layer Animation Presets:
                      </span>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                        {LAYER_ANIMATION_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            onClick={() => handleApplyLayerAnimationPreset(focusedPanelIdx, activeLayerId, preset.id)}
                            title={preset.description}
                            style={{
                              padding: '5px 6px',
                              borderRadius: '4px',
                              backgroundColor: '#1b2030',
                              border: '1px solid #2e364e',
                              color: '#e2e8f0',
                              fontSize: '10px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              textAlign: 'left',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {preset.emoji} {preset.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Live Auto-Keyframe Property Sliders */}
                    {(() => {
                      const doc = nestedPanelDocs[focusedPanelIdx];
                      const activeLayer = doc?.layers.find((l) => l.id === activeLayerId) || doc?.layers[0];
                      const interp = activeLayer ? getInterpolatedKeyframe(activeLayer.keyframes, panelTimelineTime) : { scale: 1, x: 0, y: 0, opacity: 1, shakeIntensity: 0 };
                      return (
                        <div style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#141724', border: '1px solid #232838', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--pj-cyan)' }}>
                              🔴 Live Keyframe Properties (@ {panelTimelineTime.toFixed(1)}s)
                            </span>
                          </div>
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                              <span>Scale</span>
                              <span>{(interp.scale ?? 1).toFixed(2)}x</span>
                            </div>
                            <input
                              type="range"
                              min="0.5"
                              max="2.0"
                              step="0.05"
                              value={interp.scale ?? 1}
                              onChange={(e) => handleUpdateLayerKeyframeProperty(focusedPanelIdx, activeLayer?.id || null, 'scale', Number(e.target.value))}
                              style={{ width: '100%' }}
                            />
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                                <span>Offset X</span>
                                <span>{Math.round(interp.x ?? 0)}px</span>
                              </div>
                              <input
                                type="range"
                                min="-60"
                                max="60"
                                step="2"
                                value={interp.x ?? 0}
                                onChange={(e) => handleUpdateLayerKeyframeProperty(focusedPanelIdx, activeLayer?.id || null, 'x', Number(e.target.value))}
                                style={{ width: '100%' }}
                              />
                            </div>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                                <span>Offset Y</span>
                                <span>{Math.round(interp.y ?? 0)}px</span>
                              </div>
                              <input
                                type="range"
                                min="-60"
                                max="60"
                                step="2"
                                value={interp.y ?? 0}
                                onChange={(e) => handleUpdateLayerKeyframeProperty(focusedPanelIdx, activeLayer?.id || null, 'y', Number(e.target.value))}
                                style={{ width: '100%' }}
                              />
                            </div>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                                <span>Opacity</span>
                                <span>{Math.round((interp.opacity ?? 1) * 100)}%</span>
                              </div>
                              <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.05"
                                value={interp.opacity ?? 1}
                                onChange={(e) => handleUpdateLayerKeyframeProperty(focusedPanelIdx, activeLayer?.id || null, 'opacity', Number(e.target.value))}
                                style={{ width: '100%' }}
                              />
                            </div>
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', color: '#94a3b8' }}>
                                <span>Impact Shake</span>
                                <span>{(interp.shakeIntensity ?? 0).toFixed(1)}</span>
                              </div>
                              <input
                                type="range"
                                min="0"
                                max="1"
                                step="0.1"
                                value={interp.shakeIntensity ?? 0}
                                onChange={(e) => handleUpdateLayerKeyframeProperty(focusedPanelIdx, activeLayer?.id || null, 'shakeIntensity', Number(e.target.value))}
                                style={{ width: '100%' }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Timeline Transport for Selected Panel */}
                    <div style={{ padding: '8px', borderRadius: '6px', backgroundColor: '#141724', border: '1px solid #232838', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px' }}>
                        <span style={{ color: '#94a3b8' }}>Scrub Time:</span>
                        <span style={{ color: 'var(--pj-cyan)', fontWeight: 700 }}>
                          {panelTimelineTime.toFixed(1)}s / {(nestedPanelDocs[focusedPanelIdx]?.timelineDurationSec || 4.0).toFixed(1)}s
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          onClick={() => setIsPanelTimelinePlaying(!isPanelTimelinePlaying)}
                          style={{
                            flex: 1,
                            padding: '6px',
                            borderRadius: '4px',
                            backgroundColor: isPanelTimelinePlaying ? '#d40055' : '#22c55e',
                            border: 'none',
                            color: '#fff',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                          }}
                        >
                          {isPanelTimelinePlaying ? <Pause size={12} /> : <Play size={12} />}
                          <span>{isPanelTimelinePlaying ? 'Pause' : 'Play Timeline'}</span>
                        </button>
                        <button
                          onClick={() => handleAddKeyframe(focusedPanelIdx, activeLayerId, panelTimelineTime)}
                          style={{
                            flex: 1,
                            padding: '6px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(0, 218, 243, 0.15)',
                            border: '1px solid var(--pj-cyan)',
                            color: 'var(--pj-cyan)',
                            fontSize: '11px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '4px',
                          }}
                        >
                          <Key size={12} />
                          <span>+ Keyframe</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. LOREA SCRIPT & COMIC AUTHORING INTEGRATION */}
                {activeTab === 'LOREA_SCRIPT' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--pj-cyan)' }}>
                        Lorea Script & Lore Bridge
                      </span>
                      {loreaHandoffFound && (
                        <button
                          onClick={handleImportLoreaHandoff}
                          style={{
                            padding: '4px 8px',
                            borderRadius: '4px',
                            backgroundColor: '#00daf3',
                            color: '#000',
                            fontWeight: 700,
                            fontSize: '10px',
                            border: 'none',
                            cursor: 'pointer',
                          }}
                        >
                          Load Handoff
                        </button>
                      )}
                    </div>
                    <p style={{ fontSize: '11px', color: '#94a3b8', lineHeight: 1.4 }}>
                      Parse character scripts from Lorea book excerpts or Fabula scene exports. Auto-flows dialogue,
                      captions, and SFX directly onto panels.
                    </p>
                    <textarea
                      rows={9}
                      value={loreaScriptText}
                      onChange={(e) => setLoreaScriptText(e.target.value)}
                      style={{
                        width: '100%',
                        backgroundColor: '#151824',
                        color: '#e2e8f0',
                        border: '1px solid #272d3e',
                        borderRadius: '6px',
                        padding: '8px',
                        fontSize: '11px',
                        fontFamily: 'monospace',
                      }}
                    />
                    <button
                      onClick={handleFlowLoreaScript}
                      style={{
                        padding: '10px',
                        borderRadius: '6px',
                        background: 'var(--pj-grad-spatial)',
                        color: '#fff',
                        fontWeight: 700,
                        fontSize: '12px',
                        border: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <Sparkles size={14} />
                      <span>Flow Script to Comic Panels</span>
                    </button>
                  </div>
                )}

                {/* 3. LAYOUT TEMPLATES */}
                {activeTab === 'TEMPLATES' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>
                      Panel Layout Templates (20+)
                    </span>
                    {LAYOUT_TEMPLATE_LIST.map((tmpl) => (
                      <div
                        key={tmpl.id}
                        onClick={() => handleSelectLayout(tmpl.id)}
                        style={{
                          padding: '10px',
                          borderRadius: '8px',
                          border: activeLayoutId === tmpl.id ? '2px solid #38bdf8' : '1px solid #232838',
                          backgroundColor: activeLayoutId === tmpl.id ? '#1a2233' : '#151824',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: '13px', color: '#fff', marginBottom: '2px' }}>
                          {tmpl.name}
                        </div>
                        <div style={{ fontSize: '11px', color: '#94a3b8' }}>{tmpl.description}</div>
                      </div>
                    ))}
                  </div>
                )}

                {/* 4. SPEECH BUBBLES */}
                {activeTab === 'BUBBLES' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>
                      Add Bubble to Panel {focusedPanelIdx + 1}:
                    </span>
                    {SPEECH_BUBBLE_LIST.map((b) => (
                      <button
                        key={b.id}
                        onClick={() => handleAddBubble(b.id)}
                        style={{
                          padding: '8px 12px',
                          borderRadius: '6px',
                          backgroundColor: '#151824',
                          border: '1px solid #272d3e',
                          color: '#e2e8f0',
                          fontSize: '12px',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>{b.name}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* 5. ACTION WORDS & SFX (Western & Japanese Manga Kanji) */}
                {activeTab === 'SFX' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <span style={{ fontSize: '11px', color: 'var(--pj-cyan)', fontWeight: 700 }}>
                      Japanese Manga Kanji Onomatopoeia:
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      {JAPANESE_SFX_STAMPS.map((sfx) => (
                        <button
                          key={sfx.kanji}
                          onClick={() => handleAddSfx(sfx)}
                          style={{
                            padding: '8px 6px',
                            borderRadius: '6px',
                            backgroundColor: '#161924',
                            border: '1px solid #272d3e',
                            cursor: 'pointer',
                            textAlign: 'center',
                          }}
                        >
                          <div
                            style={{
                              fontWeight: 900,
                              fontSize: '18px',
                              color: sfx.color,
                              textShadow: `2px 2px 0px ${sfx.extrusion}`,
                            }}
                          >
                            {sfx.kanji}
                          </div>
                          <div style={{ fontSize: '9px', color: '#94a3b8' }}>{sfx.label}</div>
                        </button>
                      ))}
                    </div>

                    <span style={{ fontSize: '11px', color: '#f59e0b', fontWeight: 700, marginTop: '8px' }}>
                      Western Comic SFX Words:
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      {SFX_PRESETS.slice(0, 8).map((sfx) => (
                        <button
                          key={sfx.id}
                          onClick={() => handleAddSfx(sfx)}
                          style={{
                            padding: '8px 6px',
                            borderRadius: '6px',
                            backgroundColor: '#161924',
                            border: '1px solid #272d3e',
                            cursor: 'pointer',
                            textAlign: 'center',
                          }}
                        >
                          <div style={{ fontWeight: 900, fontSize: '14px', color: sfx.defaultColor }}>{sfx.word}</div>
                          <div style={{ fontSize: '9px', color: '#94a3b8' }}>{sfx.meaning}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* 6. PAI GALLERY */}
                {activeTab === 'PAI_GALLERY' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600 }}>
                      Past PAI Generations (Click to Send to Panel {focusedPanelIdx + 1})
                    </span>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                      {paiItems.map((item) => (
                        <div
                          key={item.id}
                          onClick={() => handleInsertPaiToPanel(item)}
                          style={{
                            borderRadius: '6px',
                            overflow: 'hidden',
                            border: '1px solid #272d3e',
                            cursor: 'pointer',
                            backgroundColor: '#161924',
                          }}
                        >
                          <img src={item.mediaUrl} alt={item.prompt} style={{ width: '100%', height: '80px', objectFit: 'cover' }} />
                          <div style={{ padding: '4px', fontSize: '9px', color: '#cbd5e1', maxHeight: '28px', overflow: 'hidden' }}>
                            {item.prompt}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* ── CENTER WORKSPACE: DUAL PARADIGM CANVAS ── */}
        <div
          style={{
            flex: 1,
            backgroundColor: studioMode === 'STORY_FOLIO' ? '#140f1f' : '#07080d',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            position: 'relative',
          }}
        >
          {/* ══════════════════════════════════════════════════════════════════
              PARADIGM 1: MASTER SEQUENTIAL STUDIO (PAGE GRID & WEBTOON STREAM)
             ══════════════════════════════════════════════════════════════════ */}
          {studioMode === 'MASTER_SEQUENTIAL' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              {/* Canvas Scroll Area */}
              <div
                style={{
                  flex: 1,
                  overflow: 'auto',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '24px',
                  filter: isBlackAndWhite ? 'grayscale(100%) contrast(120%)' : 'none',
                }}
              >
                {/* Check if Creator is in Full-Page Deep Edit (Nested Tela Document Page) */}
                {deepEditPanelIdx !== null ? (
                  /* ── FULL-PAGE PANEL DEEP EDIT CANVAS (NESTED TELA DOCUMENT PAGE) ── */
                  (() => {
                    const deepPanel = page.panels[deepEditPanelIdx];
                    if (!deepPanel) return null;
                    const deepDoc = nestedPanelDocs[deepEditPanelIdx] || createDefaultNestedPanelDoc(deepPanel, deepEditPanelIdx, page.id);
                    const deepMotion = panelMotions[deepEditPanelIdx] || DEFAULT_PANEL_MOTION_CONFIG;
                    const deepTransform = panelTransforms[deepEditPanelIdx] || DEFAULT_PANEL_IMAGE_TRANSFORM;

                    // Layer keyframes interpolation based on panelTimelineTime
                    const bgLayer = deepDoc.layers.find((l) => l.type === 'background') || deepDoc.layers[0];
                    const bgKf = bgLayer ? getInterpolatedKeyframe(bgLayer.keyframes, panelTimelineTime) : { scale: 1, opacity: 1, x: 0, y: 0, shakeIntensity: 0 };

                    const inkLayer = deepDoc.layers.find((l) => l.type === 'ink');
                    const inkKf = inkLayer ? getInterpolatedKeyframe(inkLayer.keyframes, panelTimelineTime) : { scale: 1, opacity: 1, x: 0, y: 0, shakeIntensity: 0 };

                    const charLayer = deepDoc.layers.find((l) => l.type === 'character');
                    const charKf = charLayer ? getInterpolatedKeyframe(charLayer.keyframes, panelTimelineTime) : { scale: 1, opacity: 1, x: 0, y: 0, shakeIntensity: 0 };

                    const balloonLayer = deepDoc.layers.find((l) => l.type === 'balloon');
                    const balloonKf = balloonLayer ? getInterpolatedKeyframe(balloonLayer.keyframes, panelTimelineTime) : { scale: 1, opacity: 1, x: 0, y: 0, shakeIntensity: 0 };

                    const sfxLayer = deepDoc.layers.find((l) => l.type === 'sfx_lettering');
                    const sfxKf = sfxLayer ? getInterpolatedKeyframe(sfxLayer.keyframes, panelTimelineTime) : { scale: 1, opacity: 1, x: 0, y: 0, shakeIntensity: 0 };

                    const fxLayer = deepDoc.layers.find((l) => l.type === 'cinemagraph_fx');

                    const shakeTransform = (bgKf.shakeIntensity || 0) > 0
                      ? `translate(${(Math.random() - 0.5) * (bgKf.shakeIntensity || 0) * 6}px, ${(Math.random() - 0.5) * (bgKf.shakeIntensity || 0) * 6}px)`
                      : '';

                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', padding: '10px 14px', gap: '10px' }}>
                        {/* Deep Edit Top Control & Breadcrumbs Bar */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 14px',
                            backgroundColor: '#0c0f18',
                            borderRadius: '8px',
                            border: '1px solid #1e2438',
                            boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
                          }}
                        >
                          {/* Left: Back Button & Breadcrumbs */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <button
                              onClick={() => setDeepEditPanelIdx(null)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '6px 12px',
                                borderRadius: '6px',
                                backgroundColor: '#1b2032',
                                border: '1px solid #2d3652',
                                color: '#fff',
                                fontSize: '11px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                transition: 'all 0.15s ease',
                              }}
                              title="Return to Master Comic Page (Esc)"
                            >
                              <ArrowLeft size={14} />
                              <span>Back to Comic Page</span>
                            </button>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#94a3b8' }}>
                              <span style={{ color: '#cbd5e1' }}>{page.title || 'Master Comic'}</span>
                              <span>›</span>
                              <span>Page {page.pageNumber || 1}</span>
                              <span>›</span>
                              <span style={{ color: 'var(--pj-cyan)', fontWeight: 700 }}>
                                Panel {deepEditPanelIdx + 1} ({deepDoc.title})
                              </span>
                            </div>

                            {/* In-Deep-Edit Panel Filmstrip Switcher (Prev / P1 • P2 • P3 / Next) */}
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                                backgroundColor: '#131726',
                                padding: '3px 6px',
                                borderRadius: '6px',
                                border: '1px solid #262e48',
                              }}
                            >
                              <button
                                onClick={() => {
                                  const prevIdx = Math.max(0, deepEditPanelIdx - 1);
                                  setDeepEditPanelIdx(prevIdx);
                                  setActivePanelIdx(prevIdx);
                                }}
                                disabled={deepEditPanelIdx === 0}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: deepEditPanelIdx === 0 ? '#475569' : '#cbd5e1',
                                  cursor: deepEditPanelIdx === 0 ? 'default' : 'pointer',
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '2px 4px',
                                }}
                                title="Previous Panel in Deep Edit"
                              >
                                ◀
                              </button>
                              {page.panels.map((_, pIdx) => (
                                <button
                                  key={pIdx}
                                  onClick={() => {
                                    setDeepEditPanelIdx(pIdx);
                                    setActivePanelIdx(pIdx);
                                  }}
                                  style={{
                                    padding: '2px 7px',
                                    borderRadius: '4px',
                                    backgroundColor: deepEditPanelIdx === pIdx ? 'var(--pj-cyan)' : 'transparent',
                                    color: deepEditPanelIdx === pIdx ? '#000' : '#94a3b8',
                                    border: 'none',
                                    fontSize: '10px',
                                    fontWeight: 800,
                                    cursor: 'pointer',
                                  }}
                                >
                                  P{pIdx + 1}
                                </button>
                              ))}
                              <button
                                onClick={() => {
                                  const nextIdx = Math.min(page.panels.length - 1, deepEditPanelIdx + 1);
                                  setDeepEditPanelIdx(nextIdx);
                                  setActivePanelIdx(nextIdx);
                                }}
                                disabled={deepEditPanelIdx >= page.panels.length - 1}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: deepEditPanelIdx >= page.panels.length - 1 ? '#475569' : '#cbd5e1',
                                  cursor: deepEditPanelIdx >= page.panels.length - 1 ? 'default' : 'pointer',
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '2px 4px',
                                }}
                                title="Next Panel in Deep Edit"
                              >
                                ▶
                              </button>
                            </div>

                            <div
                              style={{
                                padding: '2px 8px',
                                borderRadius: '4px',
                                backgroundColor: 'rgba(34, 197, 94, 0.1)',
                                border: '1px solid rgba(34, 197, 94, 0.3)',
                                color: '#4ade80',
                                fontSize: '10px',
                                fontWeight: 600,
                              }}
                            >
                              ✨ Live-Synced Smart Object
                            </div>
                          </div>

                          {/* Right: Transport Controls & Inking Tool Bar */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                              onClick={() => setIsPanelTimelinePlaying(!isPanelTimelinePlaying)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '5px',
                                padding: '5px 10px',
                                borderRadius: '5px',
                                backgroundColor: isPanelTimelinePlaying ? '#d40055' : '#16a34a',
                                border: 'none',
                                color: '#fff',
                                fontSize: '11px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              {isPanelTimelinePlaying ? <Pause size={12} /> : <Play size={12} />}
                              <span>{isPanelTimelinePlaying ? 'Pause' : 'Play Timeline'}</span>
                            </button>

                            <span style={{ fontSize: '11px', color: 'var(--pj-cyan)', fontWeight: 700 }}>
                              {panelTimelineTime.toFixed(1)}s / {deepDoc.timelineDurationSec.toFixed(1)}s
                            </span>

                            <div style={{ height: '18px', width: '1px', backgroundColor: '#262d42', margin: '0 4px' }} />

                            <button
                              onClick={() => setActiveTool('SELECT')}
                              style={{
                                padding: '5px 8px',
                                borderRadius: '4px',
                                backgroundColor: activeTool === 'SELECT' ? '#22283a' : 'transparent',
                                border: activeTool === 'SELECT' ? '1px solid var(--pj-cyan)' : '1px solid transparent',
                                color: activeTool === 'SELECT' ? 'var(--pj-cyan)' : '#94a3b8',
                                cursor: 'pointer',
                                fontSize: '11px',
                              }}
                              title="Select / Move Tool"
                            >
                              <Move size={13} />
                            </button>
                            <button
                              onClick={() => setActiveTool('BRUSH')}
                              style={{
                                padding: '5px 8px',
                                borderRadius: '4px',
                                backgroundColor: activeTool === 'BRUSH' ? '#22283a' : 'transparent',
                                border: activeTool === 'BRUSH' ? '1px solid var(--pj-cyan)' : '1px solid transparent',
                                color: activeTool === 'BRUSH' ? 'var(--pj-cyan)' : '#94a3b8',
                                cursor: 'pointer',
                                fontSize: '11px',
                              }}
                              title="Autodesk Inking Brush"
                            >
                              <PenTool size={13} />
                            </button>
                            <button
                              onClick={() => setActiveTool('ERASER')}
                              style={{
                                padding: '5px 8px',
                                borderRadius: '4px',
                                backgroundColor: activeTool === 'ERASER' ? '#22283a' : 'transparent',
                                border: activeTool === 'ERASER' ? '1px solid var(--pj-cyan)' : '1px solid transparent',
                                color: activeTool === 'ERASER' ? 'var(--pj-cyan)' : '#94a3b8',
                                cursor: 'pointer',
                                fontSize: '11px',
                              }}
                              title="Hard Eraser"
                            >
                              <Scissors size={13} />
                            </button>

                            <input
                              type="color"
                              value={brushColor}
                              onChange={(e) => setBrushColor(e.target.value)}
                              style={{ width: '22px', height: '22px', borderRadius: '4px', border: 'none', cursor: 'pointer', background: 'none' }}
                              title="Brush Inking Color"
                            />
                          </div>
                        </div>

                        {/* Deep Edit Main Staging Area: Canvas + Layer Stack */}
                        <div style={{ display: 'flex', flex: 1, minHeight: 0, gap: '16px', alignItems: 'center', justifyContent: 'center' }}>
                          {/* Central High-Res Deep Edit Canvas */}
                          <div
                            onPointerMove={(e) => handleContainerPointerMove(e, deepEditPanelIdx)}
                            onPointerUp={() => setDraggingBalloon(null)}
                            style={{
                              width: '540px',
                              height: '540px',
                              backgroundColor: '#0a0d14',
                              borderRadius: '8px',
                              border: '2px solid var(--pj-cyan)',
                              boxShadow: '0 20px 60px rgba(0, 218, 243, 0.25), 0 0 100px rgba(0,0,0,0.9)',
                              position: 'relative',
                              overflow: 'hidden',
                            }}
                          >
                            {/* Layer 1: Background Plate with Keyframed Transforms */}
                            {bgLayer?.visible && (
                              <div
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  opacity: bgKf.opacity ?? 1,
                                  transform: `${shakeTransform} translate(${(deepTransform.xOffsetPct + (bgKf.x || 0))}%, ${(deepTransform.yOffsetPct + (bgKf.y || 0))}%) scale(${deepTransform.scale * (bgKf.scale || 1)}) rotate(${deepTransform.rotationDeg}deg) scaleX(${deepTransform.flipX ? -1 : 1})`,
                                  transition: isPanelTimelinePlaying ? 'none' : 'transform 0.2s ease',
                                  overflow: 'hidden',
                                }}
                              >
                                {deepMotion.mediaType === 'video' && deepMotion.videoUrl ? (
                                  <video
                                    src={deepMotion.videoUrl}
                                    autoPlay
                                    loop
                                    muted
                                    playsInline
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                  />
                                ) : deepPanel.renderedImageUrl ? (
                                  <img
                                    src={deepPanel.renderedImageUrl}
                                    alt={deepPanel.actionPrompt}
                                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                  />
                                ) : (
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#64748b', gap: '8px' }}>
                                    <ImageIcon size={24} />
                                    <span>{deepPanel.actionPrompt || `Panel ${deepEditPanelIdx + 1} Artwork Plate`}</span>
                                    <button
                                      onClick={() => handleRenderProceduralPlate(deepEditPanelIdx)}
                                      style={{
                                        padding: '6px 12px',
                                        borderRadius: '6px',
                                        background: 'var(--pj-grad-brand)',
                                        color: '#fff',
                                        border: 'none',
                                        fontSize: '11px',
                                        fontWeight: 700,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      ✨ Render Stylized Art Plate
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Layer 2: 60 LPI Screentone Overlay */}
                            {(isScreentoneEnabled || deepPanel.screentone?.enabled) && (
                              <div
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  pointerEvents: 'none',
                                  zIndex: 5,
                                  opacity: 0.25,
                                  backgroundImage:
                                    screentonePattern === 'dots_fine'
                                      ? 'radial-gradient(circle, #000 1.5px, transparent 1.5px)'
                                      : screentonePattern === 'speed_lines'
                                      ? 'repeating-linear-gradient(90deg, #000 0, #000 2px, transparent 2px, transparent 8px)'
                                      : 'radial-gradient(circle, #000 2.5px, transparent 2.5px)',
                                  backgroundSize: screentonePattern === 'speed_lines' ? '12px 100%' : '8px 8px',
                                }}
                              />
                            )}

                            {/* Layer 3: Perspective Guide Overlay */}
                            {perspectiveMode !== 'OFF' && (
                              <svg
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  width: '100%',
                                  height: '100%',
                                  pointerEvents: 'none',
                                  zIndex: 6,
                                  opacity: 0.45,
                                }}
                              >
                                {perspectiveMode === '1_POINT' && (
                                  <>
                                    <line x1="0%" y1="50%" x2="100%" y2="50%" stroke="var(--pj-cyan)" strokeWidth="1" strokeDasharray="4 4" />
                                    <circle cx="50%" cy="50%" r="4" fill="var(--pj-cyan)" />
                                    {[0, 25, 50, 75, 100].map((x) => (
                                      <React.Fragment key={x}>
                                        <line x1="50%" y1="50%" x2={`${x}%`} y2="0%" stroke="var(--pj-cyan)" strokeWidth="0.8" />
                                        <line x1="50%" y1="50%" x2={`${x}%`} y2="100%" stroke="var(--pj-cyan)" strokeWidth="0.8" />
                                      </React.Fragment>
                                    ))}
                                  </>
                                )}
                                {perspectiveMode === 'SYMMETRY_Y' && (
                                  <line x1="50%" y1="0%" x2="50%" y2="100%" stroke="var(--pj-cyan)" strokeWidth="1.5" strokeDasharray="6 4" />
                                )}
                              </svg>
                            )}

                            {/* Layer 4: Cinemagraph Particle Overlay Canvas */}
                            {fxLayer?.visible && deepMotion.enabled && deepMotion.cinemagraphEffect !== 'none' && (
                              <canvas
                                ref={(el) => (cinemagraphCanvasRefs.current[deepEditPanelIdx] = el)}
                                width={540}
                                height={540}
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  width: '100%',
                                  height: '100%',
                                  pointerEvents: 'none',
                                  zIndex: 7,
                                }}
                              />
                            )}

                            {/* Layer 5: Autodesk Sketchbook Inking Canvas (Two-Way Persisted) */}
                            {inkLayer?.visible && (
                              <canvas
                                ref={(el) => (canvasRefs.current[deepEditPanelIdx] = el)}
                                width={540}
                                height={540}
                                onPointerDown={(e) => startDrawing(e, deepEditPanelIdx)}
                                onPointerMove={(e) => drawMove(e, deepEditPanelIdx)}
                                onPointerUp={() => stopDrawing(deepEditPanelIdx)}
                                onPointerLeave={() => stopDrawing(deepEditPanelIdx)}
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  width: '100%',
                                  height: '100%',
                                  pointerEvents: activeTool === 'BRUSH' || activeTool === 'ERASER' ? 'auto' : 'none',
                                  zIndex: 8,
                                  opacity: inkKf.opacity ?? 1,
                                  transform: `translate(${inkKf.x || 0}px, ${inkKf.y || 0}px) scale(${inkKf.scale || 1})`,
                                }}
                              />
                            )}

                            {/* Layer 6: Speech Balloons and Sound Effects (Pointer Draggable + Inline Editable) */}
                            {deepPanel.balloons.map((balloon) => {
                              const isBubbleActive = audioSpeechActiveId === balloon.id;
                              const isSelectedBalloon = selectedBubbleId === balloon.id;
                              const isEditing = editingBalloonId === balloon.id;
                              const isSfx = balloon.type === 'sfx';
                              const isVisible = isSfx ? sfxLayer?.visible !== false : balloonLayer?.visible !== false;
                              if (!isVisible) return null;

                              const layerKf = isSfx ? sfxKf : balloonKf;

                              return (
                                <div
                                  key={balloon.id}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    setSelectedBubbleId(balloon.id);
                                    if (!isEditing) {
                                      setDraggingBalloon({ panelIdx: deepEditPanelIdx, balloonId: balloon.id });
                                    }
                                  }}
                                  onDoubleClick={(e) => {
                                    e.stopPropagation();
                                    setEditingBalloonId(balloon.id);
                                  }}
                                  style={{
                                    position: 'absolute',
                                    left: `${balloon.xPct}%`,
                                    top: `${balloon.yPct}%`,
                                    transform: `translate(-50%, -50%) translate(${layerKf.x || 0}px, ${layerKf.y || 0}px) scale(${layerKf.scale || 1})`,
                                    opacity: layerKf.opacity ?? 1,
                                    zIndex: isSelectedBalloon ? 22 : 10,
                                    cursor: 'grab',
                                    outline: isSelectedBalloon ? '2px dashed var(--pj-cyan)' : 'none',
                                    outlineOffset: '4px',
                                  }}
                                  title="Drag to move • Double-click to edit text inline"
                                >
                                  {isEditing ? (
                                    <input
                                      autoFocus
                                      value={balloon.text}
                                      onChange={(e) => handleUpdateBalloon(deepEditPanelIdx, balloon.id, { text: e.target.value })}
                                      onBlur={() => setEditingBalloonId(null)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') setEditingBalloonId(null);
                                      }}
                                      style={{
                                        padding: '6px 10px',
                                        borderRadius: '8px',
                                        border: '2px solid var(--pj-cyan)',
                                        backgroundColor: '#0f172a',
                                        color: '#fff',
                                        fontSize: '12px',
                                        fontWeight: 700,
                                        minWidth: '140px',
                                      }}
                                    />
                                  ) : isSfx ? (
                                    <div
                                      style={{
                                        fontFamily: 'Impact, sans-serif',
                                        fontSize: `${24 * (balloon.sfxScale || 1)}px`,
                                        fontWeight: 900,
                                        fontStyle: 'italic',
                                        color: balloon.sfxColor || '#ff0055',
                                        textShadow: '3px 3px 0px #000',
                                        letterSpacing: '1px',
                                        transform: 'rotate(-6deg)',
                                      }}
                                    >
                                      {balloon.text}
                                    </div>
                                  ) : (
                                    <div
                                      style={{
                                        backgroundColor: '#ffffff',
                                        color: '#000000',
                                        padding: '8px 14px',
                                        borderRadius: balloon.type === 'thought' ? '20px' : '10px',
                                        border: isBubbleActive ? '2.5px solid #22c55e' : '2px solid #000000',
                                        boxShadow: '0 6px 16px rgba(0,0,0,0.4)',
                                        fontSize: '12px',
                                        fontWeight: 600,
                                        maxWidth: '200px',
                                        lineHeight: 1.3,
                                        textAlign: 'center',
                                      }}
                                    >
                                      {balloon.text}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          {/* Right: Nested Panel Document Layers Inspector (Smart Object Stack) */}
                          <div
                            style={{
                              width: '280px',
                              height: '540px',
                              backgroundColor: '#0c0f18',
                              borderRadius: '8px',
                              border: '1px solid #1e2438',
                              boxShadow: '0 8px 30px rgba(0,0,0,0.6)',
                              display: 'flex',
                              flexDirection: 'column',
                              padding: '12px',
                              gap: '10px',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Layers size={15} color="var(--pj-cyan)" />
                                <span style={{ fontWeight: 700, fontSize: '12px', color: '#fff' }}>
                                  Smart Object Layers
                                </span>
                              </div>
                              <button
                                onClick={() => handleAddPanelLayer(deepEditPanelIdx)}
                                style={{
                                  padding: '3px 7px',
                                  borderRadius: '4px',
                                  backgroundColor: '#1c2236',
                                  border: '1px solid #2f3a5a',
                                  color: 'var(--pj-cyan)',
                                  fontSize: '9px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                + Add Layer
                              </button>
                            </div>

                            {/* 1-Click Animation Presets inside Deep Edit Inspector */}
                            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                              {LAYER_ANIMATION_PRESETS.map((preset) => (
                                <button
                                  key={preset.id}
                                  onClick={() => handleApplyLayerAnimationPreset(deepEditPanelIdx, activeLayerId, preset.id)}
                                  title={preset.description}
                                  style={{
                                    padding: '3px 6px',
                                    borderRadius: '4px',
                                    backgroundColor: '#161b2c',
                                    border: '1px solid #28324e',
                                    color: '#cbd5e1',
                                    fontSize: '9px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {preset.emoji} {preset.name.split(' ')[0]}
                                </button>
                              ))}
                            </div>

                            {/* Layer Stack Items */}
                            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                              {deepDoc.layers.map((layer) => {
                                const isSelected = activeLayerId === layer.id;
                                return (
                                  <div
                                    key={layer.id}
                                    onClick={() => setActiveLayerId(layer.id)}
                                    style={{
                                      padding: '8px 10px',
                                      borderRadius: '6px',
                                      backgroundColor: isSelected ? 'rgba(0, 218, 243, 0.12)' : '#121624',
                                      border: isSelected ? '1.5px solid var(--pj-cyan)' : '1px solid #20263a',
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '4px',
                                      cursor: 'pointer',
                                      transition: 'all 0.15s ease',
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleToggleLayerVisibility(deepEditPanelIdx, layer.id);
                                          }}
                                          style={{ background: 'none', border: 'none', color: layer.visible ? '#38bdf8' : '#64748b', cursor: 'pointer', padding: 0 }}
                                        >
                                          {layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                                        </button>
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleToggleLayerLock(deepEditPanelIdx, layer.id);
                                          }}
                                          style={{ background: 'none', border: 'none', color: layer.locked ? '#f59e0b' : '#64748b', cursor: 'pointer', padding: 0 }}
                                        >
                                          <Lock size={12} />
                                        </button>
                                        <span style={{ fontSize: '11px', fontWeight: 600, color: layer.visible ? '#fff' : '#64748b' }}>
                                          {layer.name}
                                        </span>
                                      </div>
                                      <span style={{ fontSize: '9px', padding: '1px 5px', borderRadius: '3px', backgroundColor: '#090b12', color: 'var(--pj-cyan)' }}>
                                        {layer.keyframes.length} kf
                                      </span>
                                    </div>

                                    {/* Keyframe time markers */}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '9px', color: '#64748b' }}>
                                      <span>Keyframes:</span>
                                      {layer.keyframes.map((kf, ki) => (
                                        <span key={ki} style={{ color: Math.abs(kf.timeSec - panelTimelineTime) < 0.2 ? 'var(--pj-cyan)' : '#94a3b8', fontWeight: 600 }}>
                                          ◆ {kf.timeSec}s
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>

                            {/* Quick Actions */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid #1e2438', paddingTop: '8px' }}>
                              <button
                                onClick={() => handleAddKeyframe(deepEditPanelIdx, activeLayerId, panelTimelineTime)}
                                style={{
                                  width: '100%',
                                  padding: '7px',
                                  borderRadius: '5px',
                                  backgroundColor: 'rgba(0, 218, 243, 0.15)',
                                  border: '1px solid var(--pj-cyan)',
                                  color: 'var(--pj-cyan)',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  gap: '5px',
                                }}
                              >
                                <Key size={12} />
                                <span>+ Keyframe at {panelTimelineTime.toFixed(1)}s</span>
                              </button>

                              <button
                                onClick={() => setDeepEditPanelIdx(null)}
                                style={{
                                  width: '100%',
                                  padding: '7px',
                                  borderRadius: '5px',
                                  backgroundColor: '#181e2e',
                                  border: '1px solid #2b354e',
                                  color: '#cbd5e1',
                                  fontSize: '11px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                Done Editing Panel (Esc)
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : sequentialView === 'COUNCIL_V4_GRAPHIC_NOVEL' ? (
                  <div style={{ width: '100%', height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                    <CouncilV4GraphicNovelStudioView
                      pages={pages.map((pg) => comicMangaPageToStudioPage(pg))}
                      activePageIndex={activePageIdx}
                      onSelectPageIndex={(idx) => handleSelectPage(idx)}
                      onUpdatePage={(updatedStudioPage, idx) => {
                        const targetIdx = idx ?? activePageIdx;
                        const converted = studioPageToComicMangaPage(
                          updatedStudioPage,
                          updatedStudioPage.chapterTitle || page.title
                        );
                        setPages((prev) => prev.map((p, i) => (i === targetIdx ? converted : p)));
                        if (targetIdx === activePageIdx) {
                          setPage(converted);
                        }
                      }}
                      selectedPanelId={page.panels[activePanelIdx]?.id || null}
                      onSelectPanel={(_panelId, panelIdx, pageIdx) => {
                        if (pageIdx !== activePageIdx) {
                          handleSelectPage(pageIdx);
                        }
                        setActivePanelIdx(panelIdx);
                      }}
                      onOpenDeepEditOrInker={(panelIdx, pageIdx) => {
                        if (pageIdx !== activePageIdx) {
                          handleSelectPage(pageIdx);
                        }
                        setActivePanelIdx(panelIdx);
                        setDeepEditPanelIdx(panelIdx);
                      }}
                      bookTitle={page.title || resolvedInitialTitle}
                    />
                  </div>
                ) : sequentialView === 'PAGE_GRID' ? (
                  <div
                    style={{
                      width: '560px',
                      height: '760px',
                      backgroundColor: page.gutterColor || '#ffffff',
                      borderRadius: '4px',
                      boxShadow: '0 25px 70px rgba(0,0,0,0.9)',
                      position: 'relative',
                      overflow: 'hidden',

                    }}
                  >
                    {page.panels.map((panel, idx) => {
                      const box = panel.box;
                      const isSelected = activePanelIdx === idx;
                      const transform = panelTransforms[idx] || DEFAULT_PANEL_IMAGE_TRANSFORM;
                      const motion = panelMotions[idx] || DEFAULT_PANEL_MOTION_CONFIG;
                      const isThisPanelAnimating = animatingPanelIdx === idx;

                      let actionCssTransform = '';
                      if (isThisPanelAnimating) {
                        if (motion.actionMotion === 'ken_burns_zoom') {
                          actionCssTransform = 'scale(1.22) translate(-2%, -2%)';
                        } else if (motion.actionMotion === 'camera_shake') {
                          actionCssTransform = 'translate(4px, -3px) rotate(1deg)';
                        } else if (motion.actionMotion === 'pan_horizontal') {
                          actionCssTransform = 'translate(-8%, 0)';
                        }
                      }

                      return (
                        <div
                          key={panel.id}
                          onClick={() => setActivePanelIdx(idx)}
                          onDoubleClick={() => setDeepEditPanelIdx(idx)}
                          onPointerMove={(e) => handleContainerPointerMove(e, idx)}
                          onPointerUp={() => setDraggingBalloon(null)}
                          style={{
                            position: 'absolute',
                            left: `${box.xPct}%`,
                            top: `${box.yPct}%`,
                            width: `${box.widthPct}%`,
                            height: `${box.heightPct}%`,
                            backgroundColor: '#13151f',
                            border: isSelected ? '2.5px solid var(--pj-magenta)' : '1.5px solid #000000',
                            overflow: transform.clipToPanel ? 'hidden' : 'visible',
                            clipPath: box.clipPolygon || undefined,
                            cursor: activeTool === 'SELECT' ? 'pointer' : 'crosshair',
                            transition: 'all 0.3s ease-out',
                          }}
                        >
                          {/* Nested Tela Document Badge & Deep Edit Action */}
                          <div
                            style={{
                              position: 'absolute',
                              top: '6px',
                              right: '6px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              zIndex: 25,
                            }}
                          >
                            <div
                              style={{
                                padding: '2px 5px',
                                borderRadius: '3px',
                                backgroundColor: 'rgba(8, 10, 16, 0.85)',
                                border: '1px solid rgba(0, 218, 243, 0.4)',
                                color: 'var(--pj-cyan)',
                                fontSize: '8px',
                                fontWeight: 700,
                                backdropFilter: 'blur(4px)',
                              }}
                              title={`Nested ${CANVAS_BRAND} Document Page (Smart Object)`}
                            >
                              📄 P{idx + 1}
                            </div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeepEditPanelIdx(idx);
                              }}
                              style={{
                                padding: '2px 6px',
                                borderRadius: '3px',
                                backgroundColor: isSelected ? 'var(--pj-cyan)' : 'rgba(16, 20, 32, 0.9)',
                                border: '1px solid var(--pj-cyan)',
                                color: isSelected ? '#000' : 'var(--pj-cyan)',
                                fontSize: '8px',
                                fontWeight: 800,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '3px',
                                boxShadow: '0 2px 6px rgba(0,0,0,0.5)',
                              }}
                              title={`Enter Full-Page Deep Edit (Nested ${CANVAS_BRAND} document)`}
                            >
                              <FolderPlus size={9} />
                              <span>Deep Edit</span>
                            </button>
                          </div>

                          {/* Media: Video or Still */}
                          {motion.mediaType === 'video' && motion.videoUrl ? (
                            <video
                              src={motion.videoUrl}
                              autoPlay
                              loop
                              muted
                              playsInline
                              style={{
                                position: 'absolute',
                                inset: 0,
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                                transform: `${actionCssTransform} translate(${transform.xOffsetPct}%, ${transform.yOffsetPct}%) scale(${transform.scale}) rotate(${transform.rotationDeg}deg) scaleX(${transform.flipX ? -1 : 1})`,
                                transition: 'transform 0.5s ease',
                              }}
                            />
                          ) : panel.renderedImageUrl ? (
                            <img
                              src={panel.renderedImageUrl}
                              alt={panel.actionPrompt}
                              style={{
                                position: 'absolute',
                                inset: 0,
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                                transform: `${actionCssTransform} translate(${transform.xOffsetPct}%, ${transform.yOffsetPct}%) scale(${transform.scale}) rotate(${transform.rotationDeg}deg) scaleX(${transform.flipX ? -1 : 1})`,
                                transition: 'transform 0.5s ease',
                              }}
                            />
                          ) : (
                            <div
                              style={{
                                position: 'absolute',
                                inset: 0,
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '12px',
                                color: '#64748b',
                                textAlign: 'center',
                              }}
                            >
                              <ImageIcon size={20} />
                              <span style={{ fontSize: '10px', marginTop: '4px' }}>{panel.actionPrompt || `Panel ${idx + 1}`}</span>
                            </div>
                          )}

                          {/* 60 LPI Screentone Shader Overlay */}
                          {(isScreentoneEnabled || panel.screentone?.enabled) && (
                            <div
                              style={{
                                position: 'absolute',
                                inset: 0,
                                pointerEvents: 'none',
                                zIndex: 5,
                                opacity: 0.25,
                                backgroundImage:
                                  screentonePattern === 'dots_fine'
                                    ? 'radial-gradient(circle, #000 1.5px, transparent 1.5px)'
                                    : screentonePattern === 'speed_lines'
                                    ? 'repeating-linear-gradient(90deg, #000 0, #000 2px, transparent 2px, transparent 8px)'
                                    : 'radial-gradient(circle, #000 2.5px, transparent 2.5px)',
                                backgroundSize: screentonePattern === 'speed_lines' ? '12px 100%' : '8px 8px',
                              }}
                            />
                          )}

                          {/* Perspective Guide Lines Overlay */}
                          {perspectiveMode !== 'OFF' && (
                            <svg
                              style={{
                                position: 'absolute',
                                inset: 0,
                                width: '100%',
                                height: '100%',
                                pointerEvents: 'none',
                                zIndex: 6,
                                opacity: 0.45,
                              }}
                            >
                              {perspectiveMode === '1_POINT' && (
                                <>
                                  <line x1="0%" y1="50%" x2="100%" y2="50%" stroke="var(--pj-cyan)" strokeWidth="1" strokeDasharray="4 4" />
                                  <circle cx="50%" cy="50%" r="4" fill="var(--pj-cyan)" />
                                  {[0, 25, 50, 75, 100].map((x) => (
                                    <React.Fragment key={x}>
                                      <line x1="50%" y1="50%" x2={`${x}%`} y2="0%" stroke="var(--pj-cyan)" strokeWidth="0.8" />
                                      <line x1="50%" y1="50%" x2={`${x}%`} y2="100%" stroke="var(--pj-cyan)" strokeWidth="0.8" />
                                    </React.Fragment>
                                  ))}
                                </>
                              )}
                              {perspectiveMode === 'SYMMETRY_Y' && (
                                <line x1="50%" y1="0%" x2="50%" y2="100%" stroke="var(--pj-cyan)" strokeWidth="1.5" strokeDasharray="6 4" />
                              )}
                            </svg>
                          )}

                          {/* Cinemagraph Particle Overlay Canvas */}
                          {motion.enabled && motion.cinemagraphEffect !== 'none' && (
                            <canvas
                              ref={(el) => (cinemagraphCanvasRefs.current[idx] = el)}
                              width={400}
                              height={400}
                              style={{
                                position: 'absolute',
                                inset: 0,
                                width: '100%',
                                height: '100%',
                                pointerEvents: 'none',
                                zIndex: 7,
                              }}
                            />
                          )}

                          {/* Autodesk Sketchbook Inking Canvas Layer (Two-Way Persisted) */}
                          <canvas
                            ref={(el) => (canvasRefs.current[idx] = el)}
                            width={400}
                            height={400}
                            onPointerDown={(e) => startDrawing(e, idx)}
                            onPointerMove={(e) => drawMove(e, idx)}
                            onPointerUp={() => stopDrawing(idx)}
                            onPointerLeave={() => stopDrawing(idx)}
                            style={{
                              position: 'absolute',
                              inset: 0,
                              width: '100%',
                              height: '100%',
                              pointerEvents: activeTool === 'BRUSH' || activeTool === 'ERASER' ? 'auto' : 'none',
                              zIndex: 8,
                            }}
                          />

                          {/* Speech Bubbles and Sound Effects (Pointer Draggable + Inline Editable) */}
                          {panel.balloons.map((balloon) => {
                            const isBubbleActive = audioSpeechActiveId === balloon.id;
                            const isSelectedBalloon = selectedBubbleId === balloon.id;
                            const isEditing = editingBalloonId === balloon.id;
                            const isSfx = balloon.type === 'sfx';
                            return (
                              <div
                                key={balloon.id}
                                onPointerDown={(e) => {
                                  e.stopPropagation();
                                  setActivePanelIdx(idx);
                                  setSelectedBubbleId(balloon.id);
                                  if (!isEditing) {
                                    setDraggingBalloon({ panelIdx: idx, balloonId: balloon.id });
                                  }
                                }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  setEditingBalloonId(balloon.id);
                                }}
                                style={{
                                  position: 'absolute',
                                  left: `${balloon.xPct}%`,
                                  top: `${balloon.yPct}%`,
                                  transform: 'translate(-50%, -50%)',
                                  zIndex: isSelectedBalloon ? 22 : 10,
                                  cursor: 'grab',
                                  outline: isSelectedBalloon ? '2px dashed var(--pj-cyan)' : 'none',
                                  outlineOffset: '3px',
                                }}
                                title="Drag to move • Double-click to edit text inline"
                              >
                                {isEditing ? (
                                  <input
                                    autoFocus
                                    value={balloon.text}
                                    onChange={(e) => handleUpdateBalloon(idx, balloon.id, { text: e.target.value })}
                                    onBlur={() => setEditingBalloonId(null)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') setEditingBalloonId(null);
                                    }}
                                    style={{
                                      padding: '4px 8px',
                                      borderRadius: '6px',
                                      border: '2px solid var(--pj-cyan)',
                                      backgroundColor: '#0f172a',
                                      color: '#fff',
                                      fontSize: '11px',
                                      fontWeight: 700,
                                      minWidth: '120px',
                                    }}
                                  />
                                ) : isSfx ? (
                                  <div
                                    style={{
                                      fontFamily: 'Impact, sans-serif',
                                      fontSize: `${22 * (balloon.sfxScale || 1)}px`,
                                      fontWeight: 900,
                                      fontStyle: 'italic',
                                      color: balloon.sfxColor || '#ff0055',
                                      textShadow: '3px 3px 0px #000',
                                      letterSpacing: '1px',
                                      transform: 'rotate(-6deg)',
                                    }}
                                  >
                                    {balloon.text}
                                  </div>
                                ) : (
                                  <div
                                    style={{
                                      backgroundColor: '#ffffff',
                                      color: '#000000',
                                      padding: '6px 12px',
                                      borderRadius: balloon.type === 'thought' ? '18px' : '10px',
                                      border: isBubbleActive ? '2.5px solid #22c55e' : '2px solid #000000',
                                      boxShadow: '0 4px 10px rgba(0,0,0,0.3)',
                                      fontSize: '11px',
                                      fontWeight: 600,
                                      maxWidth: '160px',
                                      lineHeight: 1.3,
                                      textAlign: 'center',
                                    }}
                                  >
                                    {balloon.text}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  /* 1B. Webtoon Vertical Infinite-Scroll Stream View */
                  <div style={{ width: '460px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    <div style={{ textAlign: 'center', color: 'var(--pj-cyan)', fontSize: '11px', fontWeight: 700 }}>
                      ⬇️ Webtoon Reading Order: Scroll Down
                    </div>
                    {page.panels.map((panel, idx) => (
                      <div
                        key={panel.id}
                        onClick={() => setActivePanelIdx(idx)}
                        onDoubleClick={() => setDeepEditPanelIdx(idx)}
                        style={{
                          width: '100%',
                          height: '380px',
                          backgroundColor: '#13151f',
                          borderRadius: '8px',
                          border: activePanelIdx === idx ? '2.5px solid var(--pj-cyan)' : '1px solid #232838',
                          position: 'relative',
                          overflow: 'hidden',
                          clipPath: panel.box.clipPolygon || undefined,
                          boxShadow: '0 10px 30px rgba(0,0,0,0.7)',
                        }}
                      >
                        {/* Top-Right Nested Doc Pill & Deep Edit Button */}
                        <div
                          style={{
                            position: 'absolute',
                            top: '10px',
                            right: '10px',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            zIndex: 25,
                          }}
                        >
                          <div
                            style={{
                              padding: '3px 7px',
                              borderRadius: '4px',
                              backgroundColor: 'rgba(8, 10, 16, 0.85)',
                              border: '1px solid rgba(0, 218, 243, 0.4)',
                              color: 'var(--pj-cyan)',
                              fontSize: '9px',
                              fontWeight: 700,
                            }}
                          >
                            📄 Nested Doc P{idx + 1}
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeepEditPanelIdx(idx);
                            }}
                            style={{
                              padding: '3px 8px',
                              borderRadius: '4px',
                              backgroundColor: 'var(--pj-cyan)',
                              border: 'none',
                              color: '#000',
                              fontSize: '9px',
                              fontWeight: 800,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <FolderPlus size={10} />
                            <span>Deep Edit</span>
                          </button>
                        </div>

                        {panel.renderedImageUrl ? (
                          <img src={panel.renderedImageUrl} alt={panel.actionPrompt} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: '#64748b' }}>
                            Webtoon Panel {idx + 1}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Contextual Floating Bubble / SFX HUD when a Balloon is Selected */}
              {selectedBalloonObj && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 14px',
                    backgroundColor: '#111524',
                    borderTop: '1px solid rgba(0, 218, 243, 0.35)',
                    fontSize: '11px',
                    gap: '8px',
                    zIndex: 35,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ color: 'var(--pj-cyan)', fontWeight: 800 }}>
                      {selectedBalloonObj.type === 'sfx' ? '💥 SFX Stamp HUD:' : '💬 Bubble HUD:'}
                    </span>
                    <input
                      type="text"
                      value={selectedBalloonObj.text}
                      onChange={(e) => handleUpdateBalloon(focusedPanelIdx, selectedBalloonObj.id, { text: e.target.value })}
                      style={{
                        backgroundColor: '#090b12',
                        color: '#fff',
                        border: '1px solid #28324e',
                        borderRadius: '4px',
                        padding: '3px 8px',
                        fontSize: '11px',
                        width: '210px',
                      }}
                    />
                    {selectedBalloonObj.type !== 'sfx' ? (
                      <>
                        <select
                          value={selectedBalloonObj.type}
                          onChange={(e) => handleUpdateBalloon(focusedPanelIdx, selectedBalloonObj.id, { type: e.target.value as any })}
                          style={{ backgroundColor: '#090b12', color: '#fff', border: '1px solid #28324e', borderRadius: '4px', padding: '3px 6px', fontSize: '10px' }}
                        >
                          <option value="speech">Speech</option>
                          <option value="thought">Thought Cloud</option>
                          <option value="shout">Spiky Shout</option>
                          <option value="whisper">Whisper Dashed</option>
                          <option value="caption">Caption Box</option>
                        </select>
                        <button
                          onClick={() => handleFlipBalloonTail(focusedPanelIdx, selectedBalloonObj.id)}
                          style={{ padding: '3px 8px', borderRadius: '4px', backgroundColor: '#1b2236', color: '#cbd5e1', border: '1px solid #2d3754', fontSize: '10px', cursor: 'pointer' }}
                        >
                          🔄 Tail ({selectedBalloonObj.tailDirection || 'bottom_left'})
                        </button>
                      </>
                    ) : (
                      <>
                        <input
                          type="color"
                          value={selectedBalloonObj.sfxColor || '#ff0055'}
                          onChange={(e) => handleUpdateBalloon(focusedPanelIdx, selectedBalloonObj.id, { sfxColor: e.target.value })}
                          style={{ width: '22px', height: '22px', border: 'none', background: 'none', cursor: 'pointer' }}
                        />
                        <input
                          type="range"
                          min="0.6"
                          max="2.4"
                          step="0.1"
                          value={selectedBalloonObj.sfxScale || 1.2}
                          onChange={(e) => handleUpdateBalloon(focusedPanelIdx, selectedBalloonObj.id, { sfxScale: Number(e.target.value) })}
                          style={{ width: '65px' }}
                        />
                      </>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      onClick={() => handleSynthesizeVoiceForPanel(focusedPanelIdx, selectedBalloonObj.text)}
                      style={{ padding: '3px 8px', borderRadius: '4px', backgroundColor: '#16a34a', color: '#fff', border: 'none', fontSize: '10px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      🎙️ Speak Bubble
                    </button>
                    <button
                      onClick={() => handleDeleteBalloon(focusedPanelIdx, selectedBalloonObj.id)}
                      style={{ padding: '3px 8px', borderRadius: '4px', backgroundColor: '#7f1d1d', color: '#fecaca', border: 'none', fontSize: '10px', fontWeight: 700, cursor: 'pointer' }}
                    >
                      🗑️ Delete
                    </button>
                  </div>
                </div>
              )}

              {/* Contextual On-Canvas Panel Director Bar */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '6px 14px',
                  backgroundColor: '#0c0e17',
                  borderTop: '1px solid #1b2030',
                  fontSize: '11px',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: 1 }}>
                  <span style={{ fontWeight: 800, color: 'var(--pj-magenta)', whiteSpace: 'nowrap' }}>
                    🎬 P{focusedPanelIdx + 1} Director:
                  </span>
                  <select
                    value={selectedCharacterName}
                    onChange={(e) => setSelectedCharacterName(e.target.value)}
                    style={{ backgroundColor: '#141826', color: '#fff', border: '1px solid #262e45', borderRadius: '4px', padding: '3px 6px', fontSize: '10px', fontWeight: 700 }}
                    title="Character Cast Lock"
                  >
                    <option value="Detective Silas Vane">🔒 Silas Vane</option>
                    <option value="Kaelen Voss">🔒 Kaelen Voss</option>
                    <option value="Bramble Bear">🔒 Bramble Bear</option>
                    {worldCast.map((c, ci) => (
                      <option key={ci} value={c.name}>🔒 {c.name}</option>
                    ))}
                  </select>
                  <select
                    value={focusedPanel?.cameraShot || 'medium'}
                    onChange={(e) => {
                      const updated = { ...page, panels: [...page.panels] };
                      if (updated.panels[focusedPanelIdx]) {
                        updated.panels[focusedPanelIdx].cameraShot = e.target.value as any;
                        setPage(updated);
                      }
                    }}
                    style={{ backgroundColor: '#141826', color: 'var(--pj-cyan)', border: '1px solid #262e45', borderRadius: '4px', padding: '3px 6px', fontSize: '10px', fontWeight: 700 }}
                  >
                    <option value="establishing">Wide Vista</option>
                    <option value="full_shot">Full Shot</option>
                    <option value="medium">Medium Shot</option>
                    <option value="close_up">Close-Up</option>
                    <option value="extreme_close_up">Extreme Close-Up</option>
                    <option value="low_angle_hero">Heroic Low Angle</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Type panel action prompt & click Render Plate..."
                    value={focusedPanel?.actionPrompt || ''}
                    onChange={(e) => {
                      const updated = { ...page, panels: [...page.panels] };
                      if (updated.panels[focusedPanelIdx]) {
                        updated.panels[focusedPanelIdx].actionPrompt = e.target.value;
                        setPage(updated);
                      }
                    }}
                    style={{
                      flex: 1,
                      backgroundColor: '#141826',
                      color: '#fff',
                      border: '1px solid #262e45',
                      borderRadius: '4px',
                      padding: '4px 8px',
                      fontSize: '11px',
                    }}
                  />
                </div>
                <button
                  onClick={() => handleRenderProceduralPlate(focusedPanelIdx)}
                  style={{
                    padding: '4px 12px',
                    borderRadius: '4px',
                    background: 'var(--pj-grad-brand)',
                    color: '#fff',
                    border: 'none',
                    fontSize: '10px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  ✨ Render Art Plate
                </button>
              </div>

              {/* Floating Radial Brush Puck (Clip Studio & Sketchbook Parity) */}
              <div
                onClick={() => setRadialPuckOpen(!radialPuckOpen)}
                style={{
                  position: 'absolute',
                  bottom: '120px',
                  right: '24px',
                  width: '64px',
                  height: '64px',
                  borderRadius: '50%',
                  background: 'radial-gradient(circle, #252a3d 0%, #121520 100%)',
                  border: '2px solid var(--pj-cyan)',
                  boxShadow: '0 8px 24px rgba(0, 218, 243, 0.4)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  zIndex: 40,
                  cursor: 'pointer',
                }}
              >
                <PenTool size={16} color="var(--pj-cyan)" />
                <span style={{ fontSize: '9px', fontWeight: 800, color: '#fff', marginTop: '2px' }}>{brushSize}px</span>
              </div>

              {/* Bottom Multi-Track Timeline: Switches between Panel Layer Timeline & Master Motion Timeline */}
              {deepEditPanelIdx !== null ? (
                /* ── PANEL LAYER ANIMATION TIMELINE ── */
                (() => {
                  const deepDoc = nestedPanelDocs[deepEditPanelIdx] || createDefaultNestedPanelDoc(page.panels[deepEditPanelIdx], deepEditPanelIdx, page.id);
                  const duration = deepDoc.timelineDurationSec || 4.0;

                  return (
                    <div
                      style={{
                        height: '110px',
                        backgroundColor: '#07090f',
                        borderTop: '1px solid #1a2030',
                        display: 'flex',
                        flexDirection: 'column',
                        padding: '6px 16px',
                        gap: '4px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px', color: '#94a3b8' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FolderPlus size={12} color="var(--pj-cyan)" />
                          <span style={{ fontWeight: 700, color: 'var(--pj-cyan)' }}>
                            Panel {deepEditPanelIdx + 1} Layer Animation Timeline
                          </span>
                          <span>
                            {panelTimelineTime.toFixed(1)}s / {duration.toFixed(1)}s
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            onClick={() => handleAddKeyframe(deepEditPanelIdx, activeLayerId, panelTimelineTime)}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--pj-cyan)',
                              fontSize: '10px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '3px',
                            }}
                          >
                            <Key size={11} />
                            <span>+ Keyframe at Scrub</span>
                          </button>
                          <span style={{ fontSize: '10px', color: '#64748b' }}>
                            Active Layer: {deepDoc.layers.find((l) => l.id === activeLayerId)?.name || 'Default'}
                          </span>
                        </div>
                      </div>

                      {/* Multi-Track Scrubber for Nested Layers */}
                      <div
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                          setPanelTimelineTime(Math.round(pct * duration * 10) / 10);
                        }}
                        style={{
                          position: 'relative',
                          flex: 1,
                          backgroundColor: '#10131e',
                          borderRadius: '4px',
                          border: '1px solid #1f2638',
                          cursor: 'pointer',
                          overflow: 'hidden',
                          display: 'flex',
                          flexDirection: 'column',
                        }}
                      >
                        {deepDoc.layers.slice(0, 5).map((l, li) => (
                          <div
                            key={l.id}
                            style={{
                              flex: 1,
                              display: 'flex',
                              alignItems: 'center',
                              borderBottom: li < 4 ? '1px solid #181d2a' : 'none',
                              position: 'relative',
                              backgroundColor: activeLayerId === l.id ? 'rgba(0, 218, 243, 0.05)' : 'transparent',
                            }}
                          >
                            <div style={{ width: '120px', paddingLeft: '8px', fontSize: '9px', fontWeight: 600, color: '#94a3b8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {l.name}
                            </div>
                            <div style={{ flex: 1, position: 'relative', height: '100%' }}>
                              {l.keyframes.map((kf, ki) => (
                                <div
                                  key={ki}
                                  style={{
                                    position: 'absolute',
                                    top: '50%',
                                    left: `${(kf.timeSec / duration) * 100}%`,
                                    transform: 'translate(-50%, -50%) rotate(45deg)',
                                    width: '7px',
                                    height: '7px',
                                    backgroundColor: 'var(--pj-cyan)',
                                    boxShadow: '0 0 5px var(--pj-cyan)',
                                    zIndex: 5,
                                  }}
                                  title={`Keyframe at ${kf.timeSec}s`}
                                />
                              ))}
                            </div>
                          </div>
                        ))}

                        {/* Scrubber Playhead Line */}
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            bottom: 0,
                            left: `${(panelTimelineTime / duration) * 100}%`,
                            width: '2px',
                            backgroundColor: '#ff0055',
                            boxShadow: '0 0 8px #ff0055',
                            zIndex: 10,
                          }}
                        />
                      </div>
                    </div>
                  );
                })()
              ) : (
                /* ── MASTER MOTION COMIC TIMELINE SCRUBBER BAR ── */
                <div
                  style={{
                    height: '70px',
                    backgroundColor: '#0a0b12',
                    borderTop: '1px solid #1c202e',
                    display: 'flex',
                    flexDirection: 'column',
                    padding: '6px 16px',
                    gap: '4px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '10px', color: '#94a3b8' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 700, color: 'var(--pj-cyan)' }}>Motion Timeline</span>
                      <span>
                        {timelineCurrentTime.toFixed(1)}s / {timelineDuration}.0s
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontSize: '10px' }}>Active Beat: Panel {activePanelIdx + 1}</span>
                      <button
                        onClick={() => setDeepEditPanelIdx(activePanelIdx)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--pj-cyan)',
                          fontSize: '10px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '3px',
                        }}
                      >
                        <FolderPlus size={10} />
                        <span>Open Layer TL (P{activePanelIdx + 1})</span>
                      </button>
                    </div>
                  </div>

                  {/* Timeline Scrubber Track */}
                  <div
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      setTimelineCurrentTime(Math.round(pct * timelineDuration * 10) / 10);
                    }}
                    style={{
                      position: 'relative',
                      height: '32px',
                      backgroundColor: '#141724',
                      borderRadius: '4px',
                      border: '1px solid #252b3e',
                      cursor: 'pointer',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Track 1: Panels */}
                    <div style={{ display: 'flex', height: '16px', width: '100%' }}>
                      {page.panels.map((p, idx) => (
                        <div
                          key={p.id}
                          style={{
                            flex: 1,
                            backgroundColor: activePanelIdx === idx ? 'rgba(212, 0, 85, 0.4)' : 'rgba(107, 0, 153, 0.25)',
                            borderRight: '1px solid #2c3348',
                            fontSize: '9px',
                            display: 'flex',
                            alignItems: 'center',
                            paddingLeft: '6px',
                            fontWeight: 700,
                            color: activePanelIdx === idx ? '#fff' : '#94a3b8',
                          }}
                        >
                          P{idx + 1} ({p.cameraShot})
                        </div>
                      ))}
                    </div>

                    {/* Track 2: Dialogue & FX Waveform indicator */}
                    <div style={{ display: 'flex', height: '16px', width: '100%', backgroundColor: '#0e111a' }}>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', paddingLeft: '6px', fontSize: '8px', color: '#86efac' }}>
                        🎙️ Silas Vane (Voice Take)
                      </div>
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', paddingLeft: '6px', fontSize: '8px', color: '#38bdf8' }}>
                        🌧️ Acid Rain FX
                      </div>
                    </div>

                    {/* Playhead Marker */}
                    <div
                      style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        left: `${(timelineCurrentTime / timelineDuration) * 100}%`,
                        width: '2px',
                        backgroundColor: 'var(--pj-cyan)',
                        boxShadow: '0 0 8px var(--pj-cyan)',
                        zIndex: 10,
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              PARADIGM 2: STORY MAGIC FOLIO (CONTEXT-AWARE STORYBOOK STUDIO)
             ══════════════════════════════════════════════════════════════════ */}
          {studioMode === 'STORY_FOLIO' && (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: '16px 24px' }}>
              {/* Top Document Context Awareness Bar */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 14px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  borderRadius: '12px',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  marginBottom: '8px',
                  flexWrap: 'wrap',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <Bookmark size={15} color="var(--pj-orange)" />
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#fff' }}>
                    Document: {storybookContext.documentTitle}
                  </span>
                  <span
                    style={{
                      fontSize: '10px',
                      padding: '2px 8px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(255, 140, 0, 0.2)',
                      color: 'var(--pj-orange)',
                      fontWeight: 700,
                    }}
                  >
                    {storybookContext.readingAgeTier.replace('_', ' ')}
                  </span>

                  {/* Platform Living Storybook Template Selector */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: '6px' }}>
                    <span style={{ fontSize: '11px', color: '#cbd5e1', fontWeight: 600 }}>📚 Living Template:</span>
                    <select
                      value={selectedStorybookTemplateId}
                      onChange={(e) => handleLoadStorybookTemplate(e.target.value)}
                      style={{
                        background: 'rgba(255, 255, 255, 0.08)',
                        border: '1px solid rgba(255, 255, 255, 0.2)',
                        borderRadius: '8px',
                        color: '#fff',
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '3px 8px',
                        cursor: 'pointer',
                        outline: 'none',
                      }}
                    >
                      {platformStorybooks.map((b) => (
                        <option key={b.id} value={b.id} style={{ background: '#12141f', color: '#fff' }}>
                          {b.title} (Ages {b.ageMin}-{b.ageMax} • {b.band})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* License & Medium Badges */}
                  {storybookContext.remixAttribution && (
                    <span
                      style={{
                        fontSize: '10px',
                        padding: '2px 8px',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(34, 197, 94, 0.15)',
                        color: '#4ade80',
                        border: '1px solid rgba(34, 197, 94, 0.3)',
                        fontWeight: 700,
                      }}
                      title={storybookContext.remixAttribution}
                    >
                      CC BY 4.0 Remix
                    </span>
                  )}
                  {storybookContext.medium && (
                    <span
                      style={{
                        fontSize: '10px',
                        padding: '2px 8px',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(168, 85, 247, 0.15)',
                        color: '#c084fc',
                        border: '1px solid rgba(168, 85, 247, 0.3)',
                        fontWeight: 700,
                      }}
                    >
                      {storybookContext.medium}
                    </span>
                  )}
                </div>

                {/* Spread Navigation Controls */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    onClick={() => handleSpreadChange(Math.max(0, activeSpreadIndex - 1))}
                    disabled={activeSpreadIndex === 0}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      backgroundColor: '#271f38',
                      color: '#fff',
                      border: 'none',
                      cursor: activeSpreadIndex === 0 ? 'default' : 'pointer',
                      opacity: activeSpreadIndex === 0 ? 0.4 : 1,
                    }}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span style={{ fontSize: '11px', fontWeight: 700 }}>
                    Spread {activeSpreadIndex + 1} of {storybookContext.spreads.length}
                  </span>
                  <button
                    onClick={() => handleSpreadChange(Math.min(storybookContext.spreads.length - 1, activeSpreadIndex + 1))}
                    disabled={activeSpreadIndex >= storybookContext.spreads.length - 1}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      backgroundColor: '#271f38',
                      color: '#fff',
                      border: 'none',
                      cursor: activeSpreadIndex >= storybookContext.spreads.length - 1 ? 'default' : 'pointer',
                      opacity: activeSpreadIndex >= storybookContext.spreads.length - 1 ? 0.4 : 1,
                    }}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>

              {/* Remix Guidance & Ideas Banner */}
              {storybookContext.remixIdeas && storybookContext.remixIdeas.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '4px 12px',
                    backgroundColor: 'rgba(255, 140, 0, 0.08)',
                    borderRadius: '8px',
                    border: '1px dashed rgba(255, 140, 0, 0.25)',
                    marginBottom: '10px',
                    fontSize: '11px',
                    color: '#fed7aa',
                  }}
                >
                  <Sparkles size={13} color="var(--pj-orange)" />
                  <span style={{ fontWeight: 700, color: 'var(--pj-orange)' }}>Remix Prompts:</span>
                  <span style={{ opacity: 0.9 }}>
                    {storybookContext.remixIdeas.slice(0, 2).join(' • ')}
                  </span>
                </div>
              )}

              {/* Open 2-Page Storybook Folio Spread */}
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <div
                  style={{
                    width: '920px',
                    height: '520px',
                    backgroundColor: '#fffdf7',
                    borderRadius: '16px',
                    boxShadow: '0 25px 80px rgba(0, 0, 0, 0.85)',
                    display: 'flex',
                    overflow: 'hidden',
                    position: 'relative',
                    border: '8px solid #3d2b1f',
                  }}
                >
                  {/* Left Page: Illustration Spread (Draggable Character Stickers) */}
                  <div
                    onPointerMove={(e) => {
                      if (!draggingStickerId) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const xPct = Math.max(10, Math.min(90, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
                      const yPct = Math.max(10, Math.min(85, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
                      setDroppedStickers((prev) =>
                        prev.map((stk) => (stk.id === draggingStickerId ? { ...stk, xPct, yPct } : stk))
                      );
                    }}
                    onPointerUp={() => setDraggingStickerId(null)}
                    style={{
                      flex: 1,
                      backgroundColor: '#12141f',
                      position: 'relative',
                      borderRight: '3px solid #e2d9c8',
                      overflow: 'hidden',
                    }}
                  >
                    <img
                      src={
                        page.panels[0]?.renderedImageUrl ||
                        'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=800&q=80'
                      }
                      alt="Storybook Illustration"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />

                    {/* Starlight / Dust motes cinemagraph particles */}
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'radial-gradient(circle, rgba(255, 230, 150, 0.15) 0%, transparent 80%)',
                        pointerEvents: 'none',
                      }}
                    />

                    {/* Dropped Character Stickers (Pointer Draggable) */}
                    {droppedStickers.map((stk) => (
                      <div
                        key={stk.id}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDraggingStickerId(stk.id);
                        }}
                        style={{
                          position: 'absolute',
                          left: `${stk.xPct}%`,
                          top: `${stk.yPct}%`,
                          transform: 'translate(-50%, -50%)',
                          fontSize: '36px',
                          cursor: 'grab',
                          filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.6))',
                        }}
                        title={`${stk.name}: "${stk.quote}" (Drag to move)`}
                      >
                        {stk.emoji}
                      </div>
                    ))}

                    {/* Storybook Vector Speech Bubble */}
                    <div
                      style={{
                        position: 'absolute',
                        bottom: '24px',
                        left: '24px',
                        right: '24px',
                        backgroundColor: 'rgba(255, 255, 255, 0.95)',
                        color: '#2d1810',
                        padding: '10px 16px',
                        borderRadius: '16px',
                        boxShadow: '0 6px 20px rgba(0,0,0,0.3)',
                        fontSize: '12px',
                        fontWeight: 700,
                        lineHeight: 1.4,
                      }}
                    >
                      {currentSpread?.rightPageProse.slice(0, 95)}...
                    </div>
                  </div>

                  {/* Book Spine Stitch Divider */}
                  <div
                    style={{
                      width: '12px',
                      backgroundColor: '#2b1a10',
                      boxShadow: 'inset 0 0 8px rgba(0,0,0,0.8)',
                    }}
                  />

                  {/* Right Page: Prose Story & Magic Wand */}
                  <div
                    style={{
                      flex: 1,
                      backgroundColor: '#fffdf7',
                      color: '#2b1a10',
                      padding: '28px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      fontFamily: '"Georgia", serif',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#9a7b56', letterSpacing: '2px', fontWeight: 800 }}>
                          {currentSpread?.chapterTitle || 'Chapter One'}
                        </div>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <span style={{ fontSize: '9px', padding: '2px 6px', borderRadius: '4px', background: '#f5e8d0', color: '#68451c', fontWeight: 700 }}>
                            Lorea Folio Craft
                          </span>
                        </div>
                      </div>
                      <h2 style={{ fontSize: '20px', fontWeight: 900, margin: '6px 0 2px 0', color: '#1f130b' }}>
                        {storybookContext.documentTitle.replace(' (Remix)', '')}
                      </h2>
                      {/* Lorea Hand-Drawn Wobbly Rule */}
                      <svg width="110" height="6" viewBox="0 0 110 6" style={{ margin: '4px 0 12px 0', opacity: 0.55 }}>
                        <path d="M0 3 Q28 1, 55 3 T110 3" stroke="#9a7b56" strokeWidth="1.5" fill="none" />
                      </svg>
                      <textarea
                        rows={7}
                        value={currentSpread?.rightPageProse ?? storyInputText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStoryInputText(val);
                          setStorybookContext((prev) => ({
                            ...prev,
                            spreads: prev.spreads.map((s, idx) =>
                              idx === activeSpreadIndex ? { ...s, rightPageProse: val } : s
                            ),
                          }));
                        }}
                        style={{
                          width: '100%',
                          backgroundColor: 'transparent',
                          border: 'none',
                          fontSize: '14px',
                          lineHeight: 1.7,
                          color: '#2b1a10',
                          resize: 'none',
                          outline: 'none',
                          fontFamily: 'inherit',
                        }}
                      />
                    </div>

                    {/* Story Audio Narration & Magic Wand */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        onClick={handleNarrateSpread}
                        disabled={isNarratingStory}
                        style={{
                          flex: 1,
                          padding: '10px 14px',
                          borderRadius: '24px',
                          backgroundColor: '#22c55e',
                          color: '#fff',
                          fontWeight: 700,
                          fontSize: '12px',
                          border: 'none',
                          cursor: isNarratingStory ? 'default' : 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                      >
                        <Volume2 size={16} />
                        <span>{isNarratingStory ? 'Narrating Page...' : '🎙️ Read Aloud with Warm Voice'}</span>
                      </button>

                      <button
                        onClick={handleMagicStoryWand}
                        style={{
                          padding: '10px 18px',
                          borderRadius: '24px',
                          background: 'var(--pj-grad-ember)',
                          color: '#000',
                          fontWeight: 800,
                          fontSize: '12px',
                          border: 'none',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '6px',
                          boxShadow: '0 4px 12px rgba(255, 140, 0, 0.3)',
                        }}
                      >
                        <Wand2 size={15} />
                        <span>✨ Magic Story Wand</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Character Cast & Sticker Bar */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '8px 16px',
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  borderRadius: '14px',
                  marginTop: '12px',
                }}
              >
                <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--pj-orange)' }}>
                  Character Stickers (Click to place on page):
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {storybookContext.cast.map((char) => (
                    <button
                      key={char.name}
                      onClick={() => handleDropSticker(char)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '6px 12px',
                        borderRadius: '20px',
                        backgroundColor: '#261b36',
                        border: '1px solid #3e2e54',
                        color: '#fff',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ fontSize: '16px' }}>{char.emoji}</span>
                      <span>{char.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: INSPECTOR & IN-PANEL AI TRANSFORM CONTROLS */}
        <div
          style={{
            width: '280px',
            backgroundColor: '#10121a',
            borderLeft: '1px solid #1f2330',
            display: 'flex',
            flexDirection: 'column',
            padding: '14px',
            gap: '14px',
            overflowY: 'auto',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 700, fontSize: '13px' }}>
              {studioMode === 'STORY_FOLIO' ? 'Storybook Spread Inspector' : `Panel ${activePanelIdx + 1} Inspector`}
            </span>
          </div>

          {/* Camera Shot Selector */}
          <div>
            <label style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginBottom: '4px' }}>
              Camera Framing:
            </label>
            <select
              value={page.panels[activePanelIdx]?.cameraShot || 'medium'}
              onChange={(e) => {
                const updated = { ...page, panels: [...page.panels] };
                if (updated.panels[activePanelIdx]) {
                  updated.panels[activePanelIdx].cameraShot = e.target.value as any;
                  setPage(updated);
                }
              }}
              style={{
                width: '100%',
                backgroundColor: '#161924',
                color: '#fff',
                border: '1px solid #272d3e',
                borderRadius: '4px',
                padding: '6px',
                fontSize: '11px',
              }}
            >
              <option value="establishing">Establishing Shot (Wide Vista)</option>
              <option value="full_shot">Full Shot (Head-to-Toe)</option>
              <option value="medium">Medium Shot (Waist Up)</option>
              <option value="close_up">Close-Up (Expression)</option>
              <option value="extreme_close_up">Extreme Close-Up (Detail)</option>
              <option value="low_angle_hero">Low Angle Heroic</option>
            </select>
          </div>

          {/* In-Panel Image Transform Controls (Zoom, Pan, Flip) */}
          <div
            style={{
              backgroundColor: '#161924',
              border: '1px solid #272d3e',
              borderRadius: '6px',
              padding: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--pj-cyan)' }}>
              In-Panel Image Transform
            </span>

            {/* Zoom Slider */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#94a3b8' }}>
                <span>Zoom / Scale:</span>
                <span>{(panelTransforms[activePanelIdx]?.scale || 1.0).toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="2.5"
                step="0.1"
                value={panelTransforms[activePanelIdx]?.scale || 1.0}
                onChange={(e) => updateTransform(activePanelIdx, { scale: Number(e.target.value) })}
                style={{ width: '100%' }}
              />
            </div>

            {/* Pan X & Y */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
              <button
                onClick={() =>
                  updateTransform(activePanelIdx, {
                    xOffsetPct: (panelTransforms[activePanelIdx]?.xOffsetPct || 0) - 5,
                  })
                }
                style={{
                  padding: '5px',
                  borderRadius: '4px',
                  backgroundColor: '#202636',
                  color: '#cbd5e1',
                  border: 'none',
                  fontSize: '10px',
                  cursor: 'pointer',
                }}
              >
                ◀ Pan Left
              </button>
              <button
                onClick={() =>
                  updateTransform(activePanelIdx, {
                    xOffsetPct: (panelTransforms[activePanelIdx]?.xOffsetPct || 0) + 5,
                  })
                }
                style={{
                  padding: '5px',
                  borderRadius: '4px',
                  backgroundColor: '#202636',
                  color: '#cbd5e1',
                  border: 'none',
                  fontSize: '10px',
                  cursor: 'pointer',
                }}
              >
                Pan Right ▶
              </button>
            </div>

            {/* Flip Horizontal */}
            <button
              onClick={() =>
                updateTransform(activePanelIdx, {
                  flipX: !(panelTransforms[activePanelIdx]?.flipX || false),
                })
              }
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '6px',
                borderRadius: '4px',
                backgroundColor: '#202636',
                color: '#cbd5e1',
                border: 'none',
                fontSize: '11px',
                cursor: 'pointer',
              }}
            >
              <FlipHorizontal size={13} />
              <span>Flip Character / Shot</span>
            </button>
          </div>

          {/* Action Prompt Description */}
          <div>
            <label style={{ fontSize: '11px', color: '#94a3b8', display: 'block', marginBottom: '4px' }}>
              Panel Story Beat / Action:
            </label>
            <textarea
              rows={3}
              value={page.panels[activePanelIdx]?.actionPrompt || ''}
              onChange={(e) => {
                const updated = { ...page, panels: [...page.panels] };
                if (updated.panels[activePanelIdx]) {
                  updated.panels[activePanelIdx].actionPrompt = e.target.value;
                  setPage(updated);
                }
              }}
              style={{
                width: '100%',
                backgroundColor: '#161924',
                color: '#fff',
                border: '1px solid #272d3e',
                borderRadius: '4px',
                padding: '6px',
                fontSize: '11px',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default ComicMangaCreatorStudio;
