import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sparkles, Video, Image, Trash2, X, Wand2, RefreshCw, Layers2, FolderOpen, Box, Monitor, Eye, Download, Send, Loader2 } from 'lucide-react';
import { AmboLedWallCanvas } from '../scripture/AmboLedWallCanvas';
import PixelsWatchFolderLoopDeck from './components/PixelsWatchFolderLoopDeck';
import { uploadVideo, createVideoPlaylist, postToFeed, auth } from '../../services/backendService';
import ClipLauncher from './components/ClipLauncher';
import type { LauncherLayer } from './components/ClipLauncher';
import PostProcessLayer from './components/PostProcessLayer';
import ShaderPanel, { SHADER_LIBRARY } from './components/ShaderPanel';
import type { LibrarySource } from './ui/LibraryRail';
import { UniversalLibraryPanel } from '../shared/UniversalLibrary/UniversalLibraryPanel';
import type { Three3DConfig } from './components/ThreeScene';
import { LottieLayer, HtmlLayer, FpsMeter, LayersPanel, OverlayState } from './components/ExtraLayers';
import MatteLayer, { MatteSettings } from './components/MatteLayer';
import MattePanel from './components/MattePanel';
import { MatteEngine } from './engine/matting/matteEngine';
import { MidiController, MidiStatusHud } from './components/MidiController';
import MotionCouncilPanel from '../motion/council/MotionCouncilPanel';
import { PIXELS_APPLY_KINDS, pixelsTargetFrameRate } from '../../services/motion/council/motionApply';
import { InspectorProvider } from './ui/shell';
import GlobalLighting from './components/GlobalLighting';
import SegmentationLayer from './components/SegmentationLayer';
import TextOverlay, { TEXT_FONTS, ensureFontLoaded } from './components/TextOverlay';
import ProgramOutView from './components/ProgramOutView';
import MediaPreloader from './components/MediaPreloader';
import { makeSharedAnalyser } from './engine/sharedAnalyser';
import { setRecording as setProxyRecordingGate } from './engine/core/proxyCache';
import TimelineMode from './components/TimelineMode';
import { exportPixelsToFabula, PixelsScene, PixelsCut } from '../../services/fabulaBridge';
import { snapshotFromColumn } from './engine/timeline/sceneTimeline';
import GLCompositorView from './components/GLCompositorView';
import WorkerCompositorView from './components/WorkerCompositorView';
import CaptionsOverlay from './components/CaptionsOverlay';
import ColorPaletteEditor from './components/ColorPaletteEditor';
import { getSilentAnalyser } from './engine/silentAnalyser';
import { VisualizationConfig, VisualizerMode, AudioState, BackgroundMedia, BlendMode, isStudioMode, isFluxMode } from './types';
import { generateVideoLoop, LiveLyricsSession } from './services/geminiService';
import { saveProject, loadProject, saveProjectToCloud, listCloudProjects, loadCloudProject, deleteCloudProject } from './services/projectService';
import { usePixelsProject } from './usePixelsProject';
import { PIXELS_COEDIT_KIND, type PixelsLook, type PixelsProjectDoc } from './pixelsProjectDoc';
import { CollabDock } from '../collab/CollabDock';
import { LookDecks, LookSource, WordDecks, hasLook, useDecks, withWords, type LookState } from './ui/LookPicture';
import { LookSliders, LookWall, Slide, SongBar, Tempo, WordsPanel, lineAt, paletteLook, useWaveform, type Listen } from './ui/PlayParts';
import { OPENING, lookId, lookName, type LookItem } from './ui/looks';
import { TOOLS, type Tool } from './ui/tools';
import type { Overlays, ProgramState } from './components/ProgramOutView';
import './ui/pixels.css';

const DEFAULT_CONFIG: VisualizationConfig = {
    name: "Midnight Neon",
    mode: VisualizerMode.Stage,
    targetFrameRate: 60,
    gpuGenerators: false,
    unifyOverlays: false,
    workerCompositor: false,
    gradeBrightness: 1, gradeContrast: 1, gradeSaturation: 1, gradeGamma: 1,
    colorPalette: ["#FF00CC", "#3333FF", "#00CCFF", "#FFFFFF"],
    smoothingTimeConstant: 0.8,
    minDecibels: -90,
    maxDecibels: -10,
    fftSize: 2048,
    sensitivity: 1.5,
    glowIntensity: 15,
    speed: 1.0,
    enableBlur: true,
    blurStrength: 0.8,
    blendMode: 'screen',
    backgroundOpacity: 1.0,
    backgroundPulseIntensity: 0.5,
    enableBackgroundRotation: true,
    backgroundRotationInterval: 4,
    enableParallax: true,
    enableMosaic: false,
    mosaicIntensity: 0.5,
    mosaicShiftIntensity: 0.5,
    enableLayer2: true,
    layer2Opacity: 0.6,
    layer2BlendMode: 'screen',
    particleCount: 50,
    particleLifespan: 1.5,
    particleTurbulence: 0.5,
    particleGlow: 10,
    emitters: [{ id: 'center', x: 0.5, y: 0.5 }],
    enableSlicing: false,
    sliceCount: 6,
    sliceRotation: 0,
    enableSliceShadow: false,
    enableSliceAutomation: false,
    sliceAutomationInterval: 2,
    sliceRotationBeatPattern: undefined,
    sliceRotationRange: 45,
    slicePush: 0,
    slicePushMusicDriven: false,
    slicePushOscDriven: false,
    enableLighting: false, // stage lighting is opt-in — its moving wash is not what a session should open on
    lightingIntensity: 1.0,
    enableBeams: true,
    lightColor: '#FFCC00',
    beamCount: 3,
    beamStrobeOnBeat: false,
    enable3dDepth: false,
    depthParallaxIntensity: 0.4,
    cameraFlyThrough: true,
    cameraFlySpeed: 1.0,
    enableSegmentation: false,
    depthLayerGap: 80,
    enableBassShake: false,
    bassShakeIntensity: 1.0,
    bassShakeInterval: 4,
    luminanceThreshold: 0.5,
    lumBassBrightness: 1.0,
    lumMidColorCycle: 0.5,
    lumTrebleFlicker: 0.5,
    enableText: false,
    textContent: "Your words here",
    textColor: "#FFFFFF",
    textSize: 120,
    textOutline: false,
    textShatter: false,
    textShatterIntensity: 1.0,
    textFont: 'Outfit',
    textGradient: false,
    textGradientColors: ['#FF00CC', '#00CCFF'],
    textGradientAngle: 0,
    textVowelReactor: false,
    textVowelEffect: 'glow' as const,
    textConsonantReactor: false,
    textConsonantEffect: 'shake' as const,
    textReactorIntensity: 1.0,
    textPhysics: 'none' as const,
    textPhysicsIntensity: 1.0,
    enableCaptions: false,
    enableLiveCaptions: false,
    captionsSyncMode: 'beat',
    captionsText: "READY TO SYNC",
    captionsSpeed: 4,
    captionsSize: 50,
    captionsColorShiftIntensity: 1.0,
    captionsSensitivity: 1.5
};

/**
 * Platform bridge — when Plajah Pixels is launched from a track/album/playlist,
 * the platform's GLOBAL player owns the audio. Pixels adopts the platform's
 * shared AnalyserNode (Web Audio allows only one MediaElementSource per <audio>),
 * mirrors the transport into its own audioState, and slaves its controls to the
 * platform. No audio is ever created or re-loaded here → playback is seamless.
 */
export interface PlajahPixelsPlatformBridge {
    analyser: AnalyserNode | null;
    isPlaying: boolean;
    currentTime: number;
    duration: number;
    volume: number;
    togglePlay: () => void;
    seek: (time: number) => void;
    setVolume: (v: number) => void;
    next: () => void;
    prev: () => void;
    tracklist: { id: string; title: string; artist?: string }[];
    currentTrackId: string | null;
    onSelectTrack: (id: string) => void;
    mediaImages: string[];     // album art + slideshow + current-track images
    currentCaption: string;    // active lyric line from the platform's caption system
    hasCaptions: boolean;      // whether the current track has lyrics/time-coded captions
    lrcLyrics?: string;        // full LRC-formatted lyrics for time-sync mode
    currentTrackTitle: string; // current track name → auto-fills the text overlay
    title?: string;            // album / playlist title
    onClose: () => void;
}

interface OnAir { look: LookState; layers: LauncherLayer[]; matte: MatteSettings; overlay: Overlays; bg1: BackgroundMedia[]; bg2: BackgroundMedia[]; words: number }
type Shape = 'wide' | 'led' | 'tall';
const SHAPES: [Shape, string][] = [['wide', 'Main 16:9'], ['led', 'LED wall 32:9'], ['tall', 'Tall 9:16']];
const SIZES: Record<Shape, [number, number]> = { wide: [1920, 1080], led: [3840, 1080], tall: [1080, 1920] };
const FADES: [string, number][] = [['Cut', 0], ['1 s', 1], ['3 s', 3]];
const NO_LAYERS: LauncherLayer[] = [];
/** Settings about this computer, not the picture: they apply to Preview and Live alike. */
const BOTH = ['targetFrameRate', 'gpuGenerators', 'unifyOverlays', 'workerCompositor', 'enableLiveCaptions'] as const;
const easy = (c: VisualizationConfig): VisualizationConfig => ({ ...c, enableBlur: false, enableMosaic: false, enableLayer2: false, enableBassShake: false, particleCount: Math.min(c.particleCount, 30), glowIntensity: Math.min(c.glowIntensity, 5) });
/** Two looks with the same key are the same picture with its controls moved, so no fade is needed. */
const pictureKey = (l: LookState) => [l.milk && 'milk', l.notes && 'notes', l.three && l.three.scene + l.three.variant, l.mode, l.src].filter(Boolean).join('|');
const wordsOf = (c: VisualizationConfig) => JSON.stringify(Object.entries(c).filter(([k]) => k.startsWith('text') || k === 'enableText').sort());

const App: React.FC<{ platform?: PlajahPixelsPlatformBridge; onExit?: () => void; initialMode?: VisualizerMode }> = ({ platform, onExit, initialMode }) => {
    // Program-out popup mode: render only visualizer, no UI
    const isProgramOut = typeof window !== 'undefined'
        && new URLSearchParams(window.location.search).get('programOut') === '1';

    const audioContextRef = useRef<AudioContext | null>(null);
    const analyserRef = useRef<AnalyserNode | null>(null);
    // The RAW analyser node (for audio-graph wiring); analyserRef holds the
    // per-frame-cached wrapper that every render layer reads from. See
    // sharedAnalyser.ts — one FFT read per frame instead of one per layer.
    const rawAnalyserRef = useRef<AnalyserNode | null>(null);
    const frameClockRef = useRef<{ id: number }>({ id: 0 });
    // Point analyserRef at a shared per-frame wrapper around `real`. Wrapping only
    // when the underlying node identity changes keeps the cache stable.
    const setVizAnalyser = useCallback((real: AnalyserNode | null) => {
        if (rawAnalyserRef.current === real) return;
        rawAnalyserRef.current = real;
        analyserRef.current = real ? makeSharedAnalyser(real, frameClockRef.current) : null;
    }, []);
    const audioElRef = useRef<HTMLAudioElement | null>(null);
    const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
    const liveSessionRef = useRef<LiveLyricsSession | null>(null);
    // Virtual time ref for LRC sync in platform mode — keeps currentTime in sync with the platform player
    const platformTimeRef = useRef<{ currentTime: number }>({ currentTime: 0 });

    const [config, setConfig] = useState<VisualizationConfig>(() => ({ ...DEFAULT_CONFIG, mode: initialMode ?? OPENING[1], ...(platform ? { enableText: true, textFrom: 'title' as const } : null) }));
    const [audioState, setAudioState] = useState<AudioState>({ isPlaying: false, currentTime: 0, duration: 0, volume: 0.8 });
    const [bgMedia1, setBgMedia1] = useState<BackgroundMedia[]>([
        { url: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1200", type: "image", id: "default-gradient-base" },
        { url: "https://images.unsplash.com/photo-1550745165-9bc0b252726f?q=80&w=1200", type: "image", id: "default-cyberpunk-base" }
    ]);
    const [bgMedia2, setBgMedia2] = useState<BackgroundMedia[]>([
        { url: "https://images.unsplash.com/photo-1541701494587-cb58502866ab?q=80&w=1200", type: "image", id: "default-stars-overlay" },
        { url: "https://images.unsplash.com/photo-1508739773434-c26b3d09e071?q=80&w=1200", type: "image", id: "default-misty-overlay" }
    ]);
    const [isGeneratingVideo, setIsGeneratingVideo] = useState(false);

    // ─── Studio engine UI ───
    // Play is the simple screen. Perform adds the clip grid and every tool, around the same pictures.
    const [pixMode, setPixMode] = useState<'play' | 'perform'>('play');
    const [playTab, setPlayTab] = useState<'look' | 'words'>('look');
    const [tool, setTool] = useState<Tool>('Looks');
    const [findTool, setFindTool] = useState('');
    const [libraryOpen, setLibraryOpen] = useState(false);
    const [shape, setShape] = useState<Shape>('wide');
    const [black, setBlack] = useState(false);
    const [dockEl, setDockEl] = useState<HTMLDivElement | null>(null);
    const pageRef = useRef<HTMLDivElement>(null);
    const [showWatchFolderDeck, setShowWatchFolderDeck] = useState(false); // Watch folder random loop player
    // The real composite: the full ordered layer stack emitted by the ClipLauncher.
    const [liveLayers, setLiveLayers] = useState<LauncherLayer[]>([]);
    const liveLayersRef = useRef<LauncherLayer[]>([]);
    useEffect(() => { liveLayersRef.current = liveLayers; }, [liveLayers]);
    // Anticipated upcoming column for locked 60fps preloading (Step 8)
    const [upcomingCol, setUpcomingCol] = useState<number | null>(null);
    // Layers loaded from a project, pushed back into the launcher on importToken bump.
    const [importLayers, setImportLayers] = useState<LauncherLayer[] | null>(null);
    const [importToken, setImportToken] = useState(0);
    // Milkdrop (butterchurn) — overlaid ON TOP of the visualizer (composited, not exclusive).
    const [milkdrop, setMilkdrop] = useState(false);
    const [milkdropIdx, setMilkdropIdx] = useState(0);
    const [milkdropMeta, setMilkdropMeta] = useState<{ count: number; name: string }>({ count: 0, name: '' });
    const [milkdropThumbnails, setMilkdropThumbnails] = useState<Record<string, string>>({});
    // Blend mode for the milkdrop overlay layer — set by clip launcher FX layer blend.
    const [milkdropBlendMode, setMilkdropBlendMode] = useState<string>('screen');
    const [milkdropLayerOpacity, setMilkdropLayerOpacity] = useState<number>(0.8);
    // Custom GLSL (Shadertoy-style) layer — active source, editor visibility, errors.
    /* Pixels sources its background generator from what the user picks in the library on the left.
       Starts on the user's chosen mode (or Stage), ready to react immediately to audio. */
    const [shaderSrc, setShaderSrc] = useState<string | null>(null);
    const [shaderStart, setShaderStart] = useState(() => performance.now());
    const [libraryGeneratorMode, setLibraryGeneratorMode] = useState<VisualizerMode | null>(initialMode ?? OPENING[1]);
    // iParam0..3 for the look on the canvas. Owned here so the Library rail, the inspector and
    // ShaderLayer all read one source; seeded from the selected work's declared defaults.
    const [shaderParams, setShaderParams] = useState<number[]>([0.5, 0.5, 0.5, 0.5]);
    const [shaderError, setShaderError] = useState<string | null>(null);
    // Synthesia-style MIDI falling-notes scene (driven by live MIDI input).
    const [midiNotes, setMidiNotes] = useState(false);
    // 3D mode (React Three Fiber) — null = off.
    const [three3d, setThree3d] = useState<Three3DConfig | null>(null);
    // Overlay layers (Lottie + HTML/URL) and the matte layer.
    const [overlay, setOverlay] = useState({
        lottieUrl: '', lottieOn: false, lottieOpacity: 0.9,
        htmlUrl: '', htmlOn: false, htmlOpacity: 0.9, htmlInteractive: false,
    });
    const [matteSettings, setMatteSettings] = useState<MatteSettings>({ mode: 'none', thresh: 0.30, scale: 1.0, react: true });
    // Eco eases the load on Live without touching the settings themselves.
    const [eco, setEco] = useState(false);

    // ── Preview and Live ────────────────────────────────────────────────────────
    // Everything you touch changes the Preview. Live is a copy made when you press Take, or it follows along
    // when "Straight to screens" is on. Settings about the machine rather than the picture always apply to both.
    const edit = useMemo<LookState>(() => ({
        config, src: shaderSrc, start: shaderStart, params: shaderParams, mode: libraryGeneratorMode,
        milk: milkdrop, milkIdx: milkdropIdx, milkBlend: milkdropBlendMode, milkOpacity: milkdropLayerOpacity, notes: midiNotes, three: three3d,
    }), [config, shaderSrc, shaderStart, shaderParams, libraryGeneratorMode, milkdrop, milkdropIdx, milkdropBlendMode, milkdropLayerOpacity, midiNotes, three3d]);
    const staged: OnAir = { look: edit, layers: liveLayers, matte: matteSettings, overlay, bg1: bgMedia1, bg2: bgMedia2, words: 0 };
    const stagedRef = useRef(staged); stagedRef.current = staged;
    const [air, setAir] = useState<OnAir>(() => ({ ...staged, layers: [], look: { ...edit, mode: initialMode ?? OPENING[0] } }));
    const [straight, setStraight] = useState(false);
    const [fade, setFade] = useState(1);
    const take = useCallback(() => { const n = stagedRef.current; setAir(a => ({ ...n, words: wordsOf(a.look.config) === wordsOf(n.look.config) ? a.words : a.words + 1 })); }, []);
    // Take after the next render, once whatever was just picked or opened is in the Preview.
    const [takeNext, setTakeNext] = useState(0), touched = useRef(false);
    useEffect(() => { if (takeNext) take(); }, [takeNext, take]);
    const toggleStraight = (on: boolean) => { take(); setStraight(on); };
    const onAir = straight ? staged : air;
    const airConfig = useMemo(() => { const c = { ...onAir.look.config }; for (const k of BOTH) (c as any)[k] = config[k]; return eco ? easy(c) : c; }, [onAir.look.config, config, eco]);
    const airLook = useMemo<LookState>(() => ({ ...onAir.look, config: airConfig }), [onAir.look, airConfig]);
    const picKey = pictureKey(airLook), fadeMs = fade * 1000;
    const pictures = useDecks(airLook, picKey, fadeMs), words = useDecks(airLook, straight ? 'straight' : String(air.words), fadeMs);
    // A look that fills the screen hides the clips, so they rest while it is on.
    const fills = !!(airLook.src || (airLook.mode && (isFluxMode(airLook.mode) || isStudioMode(airLook.mode)))) && !airLook.milk && !airLook.notes && !airLook.three;
    const [covered, setCovered] = useState(false);
    useEffect(() => { if (!fills) { setCovered(false); return; } const t = setTimeout(() => setCovered(true), fadeMs + 700); return () => clearTimeout(t); }, [fills, fadeMs]);
    const airLayers = covered ? NO_LAYERS : onAir.layers;
    /** A change that belongs on both pictures, such as the lyrics of a new song. */
    const setBoth = useCallback((f: (c: VisualizationConfig) => VisualizationConfig) => { setConfig(f); setAir(a => ({ ...a, look: { ...a.look, config: f(a.look.config) } })); }, []);

    // ── Output: record · fullscreen/dismiss · program-out window ────────────────
    const rootRef = useRef<HTMLDivElement>(null);
    const [uiHidden, setUiHidden] = useState(false);
    // ── 3D Depth / Parallax camera ────────────────────────────────────────────
    const depthMouseRef  = useRef({ x: 0, y: 0 });
    const depthSmoothRef = useRef({ x: 0, y: 0 });
    const depthBgRef     = useRef<HTMLDivElement>(null);
    const depthVizRef    = useRef<HTMLDivElement>(null);
    const depthFgRef     = useRef<HTMLDivElement>(null);
    const depthRafRef    = useRef<number | null>(null);
    // Live refs — read each rAF frame so sliders update instantly without restarting the loop
    const depthParallaxRef  = useRef(airConfig.depthParallaxIntensity ?? 0.4);
    const cameraFlyRef      = useRef(airConfig.cameraFlyThrough ?? true);
    const cameraFlySpeedRef = useRef(airConfig.cameraFlySpeed ?? 1.0);
    useEffect(() => { depthParallaxRef.current  = airConfig.depthParallaxIntensity ?? 0.4; }, [airConfig.depthParallaxIntensity]);
    useEffect(() => { cameraFlyRef.current      = airConfig.cameraFlyThrough ?? true;       }, [airConfig.cameraFlyThrough]);
    useEffect(() => { cameraFlySpeedRef.current = airConfig.cameraFlySpeed ?? 1.0;          }, [airConfig.cameraFlySpeed]);

    useEffect(() => {
        if (!airConfig.enable3dDepth) {
            [depthBgRef, depthVizRef, depthFgRef].forEach(r => {
                if (r.current) r.current.style.transform = '';
            });
            return;
        }
        const onMove = (e: MouseEvent) => {
            depthMouseRef.current = {
                x: (e.clientX / window.innerWidth - 0.5) * 2,
                y: (e.clientY / window.innerHeight - 0.5) * 2,
            };
        };
        window.addEventListener('mousemove', onMove, { passive: true });

        const t0 = performance.now();
        let bassBuf: Uint8Array | null = null; // reused each frame — no per-frame alloc
        const tick = () => {
            const sm = depthSmoothRef.current;
            sm.x += (depthMouseRef.current.x - sm.x) * 0.07;
            sm.y += (depthMouseRef.current.y - sm.y) * 0.07;

            // Read live from refs — slider changes apply on the very next frame
            const flySpeed = cameraFlySpeedRef.current;
            const t = (performance.now() - t0) * 0.001 * flySpeed;
            const driftX = cameraFlyRef.current ? Math.sin(t * 0.11) * 0.28 + Math.sin(t * 0.07) * 0.12 : 0;
            const driftY = cameraFlyRef.current ? Math.sin(t * 0.09 + 1.2) * 0.16 : 0;
            const camX = sm.x * 0.5 + driftX;
            const camY = sm.y * 0.5 + driftY;
            const str = depthParallaxRef.current * 48;

            let bass = 0;
            if (analyserRef.current) {
                if (!bassBuf || bassBuf.length !== analyserRef.current.frequencyBinCount)
                    bassBuf = new Uint8Array(analyserRef.current.frequencyBinCount);
                const buf = bassBuf;
                analyserRef.current.getByteFrequencyData(buf);
                for (let i = 0; i < 4; i++) bass += buf[i];
                bass /= (4 * 255);
            }
            const breathe = 1 + bass * 0.025 + Math.sin(t * 0.19) * 0.012;

            if (depthBgRef.current)
                depthBgRef.current.style.transform =
                    `translate(${-camX * str * 0.5}px,${-camY * str * 0.5}px) scale(${breathe * 1.04})`;
            if (depthVizRef.current)
                depthVizRef.current.style.transform =
                    `translate(${-camX * str * 0.12}px,${-camY * str * 0.12}px) scale(${breathe})`;
            if (depthFgRef.current)
                depthFgRef.current.style.transform =
                    `translate(${camX * str * 0.35}px,${camY * str * 0.35}px) scale(${breathe * 0.97})`;

            depthRafRef.current = requestAnimationFrame(tick);
        };
        depthRafRef.current = requestAnimationFrame(tick);

        return () => {
            window.removeEventListener('mousemove', onMove);
            if (depthRafRef.current) cancelAnimationFrame(depthRafRef.current);
        };
    }, [airConfig.enable3dDepth]); // only restart when depth mode itself toggles

    // Always-on frame clock — one tick per displayed frame. The shared analyser
    // wrapper reads it to recompute the FFT at most once per frame no matter how
    // many layers ask for the spectrum.
    useEffect(() => {
        let raf = 0;
        const tick = () => { frameClockRef.current.id++; raf = requestAnimationFrame(tick); };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);
    const programOutRef = useRef<Window | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [showRenderPanel, setShowRenderPanel] = useState(false);

    // ── Live cut-list (for Pixels → Fabula export) — each scene launch during a
    //    live session is timestamped relative to the first launch. ──
    const cutListRef = useRef<{ col: number; t: number }[]>([]);
    const cutSessionStartRef = useRef<number>(0);
    const handleSceneLaunch = useCallback((col: number) => {
        const now = performance.now();
        if (!cutSessionStartRef.current) cutSessionStartRef.current = now;
        cutListRef.current.push({ col, t: (now - cutSessionStartRef.current) / 1000 });
        if (cutListRef.current.length > 4000) cutListRef.current.shift(); // safety cap
    }, []);

    // exportToFabula is defined further down (after the audio-state declarations it reads).
    const recRef = useRef<{ recorder: MediaRecorder; stream: MediaStream } | null>(null);
    // The live GPU composite canvas — captured directly for drop-free recording.
    const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
    // Recording: a 2D canvas onto which we composite EVERY visible canvas in the
    // Pixels root each frame, so Fast recording captures the FULL output (GL
    // composite + DOM overlays), not just one layer.
    const recordCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const recordRafRef = useRef<number>(0);
    const recordStartRef = useRef<number>(0);      // perf.now() at record start
    const recordedDurationRef = useRef<number>(0); // seconds, set on stop → upload timer
    // Recording mode: false = Fast (GPU canvas, drop-free, composite only);
    // true = Full (screen capture, includes DOM overlays but heavier).
    const [recordFull, setRecordFull] = useState(false);
    const recordFullRef = useRef(false);
    useEffect(() => { recordFullRef.current = recordFull; }, [recordFull]);

    // ── Save modal state ──────────────────────────────────────────────────────────
    const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
    const [showSaveModal, setShowSaveModal] = useState(false);
    const [reelloSending, setReelloSending] = useState(false);
    const [reelloProgress, setReelloProgress] = useState(0);
    const [reelloSuccess, setReelloSuccess] = useState(false);
    const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);

    const [recSize, setRecSize] = useState<[number, number] | null>(null);
    const shapeRef = useRef(shape); shapeRef.current = shape;
    const blackRef = useRef(black); blackRef.current = black;
    /** Live as one flat picture: every canvas in order, with its fade, colour and blend. */
    const paintLive = useCallback((g: CanvasRenderingContext2D, w: number, h: number) => {
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.filter = 'none';
        g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
        if (blackRef.current) return;
        for (const plane of [depthBgRef.current, depthVizRef.current, depthFgRef.current]) plane?.querySelectorAll('canvas').forEach(c => {
            if (!c.width || !c.height || c.closest('[aria-hidden]')) return;
            let alpha = 1, filter = 'none', mix = 'normal';
            for (let e: HTMLElement | null = c; e && e !== plane; e = e.parentElement) {
                const cs = getComputedStyle(e);
                if (cs.display === 'none' || cs.visibility === 'hidden') return;
                alpha *= parseFloat(cs.opacity || '1');
                if (cs.filter !== 'none') filter = cs.filter;
                if (cs.mixBlendMode !== 'normal') mix = cs.mixBlendMode;
            }
            g.globalAlpha = alpha; g.filter = filter;
            g.globalCompositeOperation = mix === 'normal' ? 'source-over' : mix === 'plus-lighter' ? 'lighter' : mix as GlobalCompositeOperation;
            try { g.drawImage(c, 0, 0, w, h); } catch { /* a picture from another site */ }
        });
        g.filter = 'none';
    }, []);
    // While recording, Live is laid out at full size and shown scaled down to fit its place.
    useEffect(() => {
        const el = rootRef.current, box = el?.parentElement; if (!el || !box) return;
        if (!recSize || uiHidden) { el.style.width = el.style.height = el.style.transform = ''; return; }
        const fit = () => { const k = Math.min(box.clientWidth / recSize[0], box.clientHeight / recSize[1]); el.style.width = recSize[0] + 'px'; el.style.height = recSize[1] + 'px'; el.style.transform = `scale(${k}) translate(-50%, -50%)`; };
        fit(); const ro = new ResizeObserver(fit); ro.observe(box); return () => ro.disconnect();
    }, [recSize, uiHidden]);

    const stopRecording = useCallback(() => {
        if (recordRafRef.current) { cancelAnimationFrame(recordRafRef.current); recordRafRef.current = 0; }
        const r = recRef.current; if (!r) return;
        try { r.recorder.stop(); } catch { /* */ }
        recRef.current = null; setIsRecording(false); setRecSize(null);
        if (recordFullRef.current) setUiHidden(false);
    }, []);

    const startRecording = useCallback(async () => {
        try {
            // a) Video source. PREFER capturing the GPU composite canvas directly
            //    (canvas.captureStream) — it's already on the GPU, so this is
            //    drop-free and avoids the getDisplayMedia screen-grab + software
            //    readback that tanked performance. Falls back to tab capture only
            //    if the compositor canvas isn't available (WebGL2 unsupported).
            //    NOTE: canvas capture records the composite; DOM overlays (text,
            //    lighting) join once they move into the compositor.
            let videoStream: MediaStream;
            let usedCanvas = false;
            const glCanvas = glCanvasRef.current;
            const root = rootRef.current;
            if (glCanvas && (glCanvas as any).captureStream && !recordFullRef.current && root) {
                // Everything on Live, painted into one canvas at full size whatever size it is shown at here.
                const [w, h] = SIZES[shapeRef.current];
                setRecSize([w, h]);
                await new Promise(r => setTimeout(r, 120));
                const rec = document.createElement('canvas');
                rec.width = w; rec.height = h;
                recordCanvasRef.current = rec;
                const rctx = rec.getContext('2d')!;
                let lastDraw = 0;
                const drawAll = () => {
                    const now = performance.now();
                    if (now - lastDraw >= 32) { lastDraw = now; paintLive(rctx, w, h); }    // 30 a second
                    recordRafRef.current = requestAnimationFrame(drawAll);
                };
                drawAll();
                videoStream = (rec as any).captureStream(30);
                usedCanvas = true;
            } else {
                setUiHidden(true);      // the whole tab is recorded, so let Live fill it
                videoStream = await (navigator.mediaDevices as any).getDisplayMedia({
                    video: { frameRate: { ideal: 60, max: 60 }, width: { ideal: 3840 }, height: { ideal: 2160 } },
                    audio: false,
                    preferCurrentTab: true,
                });
                try {
                    const vt = videoStream.getVideoTracks()[0];
                    await vt?.applyConstraints({ frameRate: 60, width: { ideal: 3840 }, height: { ideal: 2160 } });
                } catch { /* track may not support constraints — keep defaults */ }
            }

            // b) Capture audio directly from the AnalyserNode (raw, unprocessed)
            let combinedStream = videoStream;
            if (analyserRef.current) {
                const audioCtx = analyserRef.current.context as AudioContext;
                const destNode = audioCtx.createMediaStreamDestination();
                analyserRef.current.connect(destNode);
                audioDestRef.current = destNode;
                combinedStream = new MediaStream([
                    ...videoStream.getVideoTracks(),
                    ...destNode.stream.getAudioTracks(),
                ]);
            }

            // c) Codec priority: H.264 High-profile MP4 (universal, hardware NVENC/QSV)
            //    → VP9 WebM → fallback. NO HEVC — isTypeSupported can report hvc1 true
            //    on NVIDIA but the encoder then fails at runtime, firing onstop the
            //    instant you hit Record (the save dialog popping at "start"). User
            //    confirmed H.264 is the target anyway.
            const codecs = [
                'video/mp4;codecs=avc1.640034,mp4a.40.2',      // H.264 High 5.2
                'video/mp4;codecs=avc1.4d0034,mp4a.40.2',      // H.264 Main 5.2
                'video/mp4;codecs=avc1,mp4a.40.2',
                'video/mp4',
                'video/webm;codecs=vp9,opus',
                'video/webm;codecs=vp8,opus',
                'video/webm',
            ];
            const mime = codecs.find(c => MediaRecorder.isTypeSupported(c)) ?? 'video/webm';

            const chunks: Blob[] = [];
            const recorder = new MediaRecorder(combinedStream, {
                mimeType: mime,
                videoBitsPerSecond: 18_000_000, // ~18 Mbps @ 1080p30 — eases the software encoder (no NVENC on the Arc) so recording doesn't tank the live render
                audioBitsPerSecond: 320_000,    // transparent (AAC/Opus)
            });

            const cleanupStreams = () => {
                setProxyRecordingGate(false); // resume background proxy transcodes
                if (recordRafRef.current) { cancelAnimationFrame(recordRafRef.current); recordRafRef.current = 0; }
                if (audioDestRef.current && analyserRef.current) {
                    try { analyserRef.current.disconnect(audioDestRef.current); } catch { /* */ }
                    audioDestRef.current = null;
                }
                videoStream.getTracks().forEach(t => t.stop());
            };

            recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
            recorder.onerror = (ev) => {
                console.warn('[Plajah Pixels] MediaRecorder error:', (ev as any).error);
                cleanupStreams();
                recRef.current = null; setIsRecording(false); setRecSize(null);
            };
            recorder.onstop = () => {
                const blob = new Blob(chunks, { type: mime });
                recordedDurationRef.current = Math.max(0, (performance.now() - recordStartRef.current) / 1000);
                cleanupStreams();
                // Only surface the save dialog for a REAL recording. A near-empty blob
                // means the recorder failed/stopped instantly — don't pop a save prompt.
                if (blob.size < 2048) {
                    console.warn('[Plajah Pixels] recording produced no data — not saving.');
                    return;
                }
                setRecordedBlob(blob);
                setShowSaveModal(true);
                setReelloSuccess(false);
                setReelloProgress(0);
            };

            // Only auto-stop when the SCREEN-share track ends (user clicked the
            // browser's "stop sharing"). For canvas capture this listener could fire
            // spuriously the instant the compositor canvas resizes its buffer — which
            // instantly stopped the recording and popped the save dialog at "start".
            if (!usedCanvas) videoStream.getVideoTracks()[0]?.addEventListener('ended', () => stopRecording());
            recorder.start(100); // 100ms timeslice for reliability
            recordStartRef.current = performance.now();
            recRef.current = { recorder, stream: combinedStream };
            setIsRecording(true);
            setProxyRecordingGate(true); // pause background proxy transcodes while recording
        } catch (e) { console.warn('[Plajah Pixels] recording failed/cancelled:', e); setRecSize(null); if (recordFullRef.current) setUiHidden(false); }
    }, [stopRecording]);

    const toggleRecord = useCallback(() => { isRecording ? stopRecording() : startRecording(); }, [isRecording, startRecording, stopRecording]);

    // ── Recording save modal handlers ─────────────────────────────────────────────
    const handleDownloadRecording = useCallback(() => {
        if (!recordedBlob) return;
        const ext = recordedBlob.type.includes('mp4') ? 'mp4' : 'webm';
        const url = URL.createObjectURL(recordedBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `plajah-pixels-${Date.now()}.${ext}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 8000);
    }, [recordedBlob]);

    const handleSendToReello = useCallback(async () => {
        if (!recordedBlob || !auth.currentUser) return;
        setReelloSending(true);
        setReelloProgress(0);
        try {
            const trackTitle = platform?.currentTrackTitle || platform?.title;
            const videoTitle = trackTitle ? `Plajah Pixels — ${trackTitle}` : 'Plajah Pixels Visual';
            const ext = recordedBlob.type.includes('mp4') ? 'mp4' : 'webm';
            const file = new File([recordedBlob], `plajah-pixels.${ext}`, { type: recordedBlob.type });

            // Poster thumbnail from the live composite so the entry isn't a black
            // void while Mux transcodes (also confirms the visual actually rendered).
            let thumbnailFile: File | undefined;
            try {
                const c = recordCanvasRef.current ?? glCanvasRef.current;
                if (c && c.width > 0) {
                    const durl = c.toDataURL('image/jpeg', 0.72);
                    const tb = await (await fetch(durl)).blob();
                    thumbnailFile = new File([tb], 'thumb.jpg', { type: 'image/jpeg' });
                }
            } catch { /* tainted canvas (cross-origin clip) — skip the poster */ }

            const vid = await uploadVideo(
                { file, title: videoTitle, isPrivate: false,
                  duration: recordedDurationRef.current || undefined,
                  thumbnailFile } as any,
                (p: number) => setReelloProgress(p),
            );

            const displayName = auth.currentUser.displayName || 'Plajah';
            const playlistTitle = `${displayName} Plajah Pixels`;
            await createVideoPlaylist({ title: playlistTitle, videoIds: [(vid as any).id], isPublic: true } as any);

            // Announce the share to the feed.
            try {
                await postToFeed({
                    authorId: auth.currentUser.uid,
                    authorName: displayName,
                    authorPhoto: auth.currentUser.photoURL || '',
                    type: 'VIDEO',
                    content: `${displayName} just shared a video to Reello from Plajah Pixels`,
                    title: videoTitle,
                    videoId: (vid as any).id,
                    videoUrl: (vid as any).url || undefined,
                    shareCount: 0,
                } as any);
            } catch (e) { console.warn('[Plajah Pixels] feed announce failed:', e); }

            setReelloSuccess(true);
        } catch (err) {
            console.error('[Plajah Pixels] Send to Reello failed:', err);
        } finally {
            setReelloSending(false);
        }
    }, [recordedBlob, platform]);

    const handleDismissSaveModal = useCallback(() => {
        setShowSaveModal(false);
        setRecordedBlob(null);
        setReelloSuccess(false);
        setReelloProgress(0);
    }, []);

    const enterFullscreen = useCallback(async (screen?: any) => {
        const el = rootRef.current; if (!el) return;
        try { await (el.requestFullscreen as any)(screen ? { screen } : undefined); } catch { /* */ }
    }, []);

    const buildProgramOutUrl = () =>
        window.location.origin + window.location.pathname +
        (window.location.search ? window.location.search + '&programOut=1' : '?programOut=1') +
        window.location.hash;

    // Open a dedicated program-output popup window (visualizer only, no UI).
    // Syncs config in real-time via BroadcastChannel.
    const openProgramOut = useCallback(() => {
        const existing = programOutRef.current;
        if (existing && !existing.closed) {
            existing.focus();
            return;
        }
        const sw = window.screen.availWidth;
        const sh = window.screen.availHeight;
        const w = window.open(
            buildProgramOutUrl(),
            'PlajahProgramOut',
            `width=${sw},height=${sh},left=0,top=0,menubar=no,toolbar=no,location=no,status=no,scrollbars=no,resizable=yes`,
        );
        if (!w) { alert('Popup blocked — allow popups for this site to use Program Output'); return; }
        programOutRef.current = w;
    }, []);

    // Open program output on an external display and fullscreen it there.
    // Uses Window Management API to position on the secondary screen.
    const sendToDisplay = useCallback(async () => {
        const url = buildProgramOutUrl();
        try {
            const w: any = window;
            if (w.getScreenDetails) {
                const details = await w.getScreenDetails();
                const ext: any = details.screens.find((s: any) => !s.isPrimary) ?? details.currentScreen;
                const existing = programOutRef.current;
                if (existing && !existing.closed) existing.close();
                const popup = window.open(
                    url,
                    'PlajahProgramOut',
                    `width=${ext.availWidth},height=${ext.availHeight},left=${ext.availLeft},top=${ext.availTop},menubar=no,toolbar=no,location=no,status=no,scrollbars=no,resizable=yes`,
                );
                if (!popup) { alert('Popup blocked — allow popups for this site to use Program Output'); return; }
                programOutRef.current = popup;
                // Request fullscreen inside popup once loaded
                popup.addEventListener('load', () => {
                    try { popup.document.documentElement.requestFullscreen?.(); } catch { /* */ }
                }, { once: true });
                return;
            }
        } catch { /* permission denied / unsupported → fall through */ }
        // Fallback: open popup on current screen and request fullscreen
        const existing = programOutRef.current;
        if (existing && !existing.closed) { existing.focus(); try { existing.document.documentElement.requestFullscreen?.(); } catch { /* */ } return; }
        const sw = window.screen.availWidth;
        const sh = window.screen.availHeight;
        const popup = window.open(url, 'PlajahProgramOut', `width=${sw},height=${sh},left=0,top=0,menubar=no,toolbar=no,location=no,status=no,scrollbars=no,resizable=yes`);
        if (!popup) { alert('Popup blocked — allow popups for this site to use Program Output'); return; }
        programOutRef.current = popup;
        popup.addEventListener('load', () => { try { popup.document.documentElement.requestFullscreen?.(); } catch { /* */ } }, { once: true });
    }, [enterFullscreen]);

    // ── The song: its name and the line being sung ──
    const [audioFileName, setAudioFileName] = useState<string | undefined>(undefined);
    const [listen, setListen] = useState<Listen>(platform ? 'platform' : 'file');
    const fromPlatform = !!platform && listen === 'platform';
    const songTitle = listen === 'mic' ? 'Live input' : fromPlatform ? platform!.currentTrackTitle : (audioFileName ?? '').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
    const lyric = config.captionsSyncMode === 'lrc' ? lineAt(config.captionsText, audioState.currentTime) : fromPlatform ? platform!.currentCaption : '';

    // ── External-display feed ───────────────────────────────────────────────
    // Expose the live analyser so the program-out window (a separate, same-origin
    // window) can read it back via window.opener — Web Audio nodes can't cross a
    // BroadcastChannel, but reading getByteFrequencyData cross-window is fine.
    useEffect(() => {
        (window as any).__plajahPixelsGetAnalyser = () => analyserRef.current;
        (window as any).__plajahPixelsGetCompositeCanvas = () => glCanvasRef.current;
        return () => {
            try { delete (window as any).__plajahPixelsGetAnalyser; } catch { /* */ }
            try { delete (window as any).__plajahPixelsGetCompositeCanvas; } catch { /* */ }
        };
    }, []);

    // Broadcast the full program STATE (composite layers + config + the global
    // override flags) to any open program-out window, and answer its initial
    // REQUEST_STATE so a freshly-opened window catches up immediately.
    useEffect(() => {
        const ch = new BroadcastChannel('plajah-program-out');
        // Clips from this computer's files only exist in this window, so the other one leaves them out.
        const layers = airLayers.map(l => ({ ...l, clips: l.clips.map(c => (c && c.mediaUrl?.startsWith('blob:') ? { ...c, mediaUrl: undefined } : c)) }));
        const payload: ProgramState & { type: 'STATE' } = {
            type: 'STATE', layers, isPlaying: audioState.isPlaying, picKey, wordsKey: straight ? 'straight' : String(air.words), fadeMs, black, title: songTitle, line: lyric,
            // Each window counts time from its own start, so the look's start travels as a time of day.
            look: { ...airLook, start: airLook.start + performance.timeOrigin }, overlay: onAir.overlay, albumUrl: platform?.mediaImages?.[0],
            bgMedia1: onAir.bg1, bgMedia2: onAir.bg2,
        };
        const send = () => { try { ch.postMessage(payload); } catch { /* unclonable → ignore */ } };
        ch.onmessage = (e) => { if (e.data?.type === 'REQUEST_STATE') send(); };
        send();
        return () => ch.close();
    }, [airLook, airLayers, onAir.overlay, onAir.bg1, onAir.bg2, audioState.isPlaying, picKey, air.words, straight, fadeMs, black, songTitle, lyric, platform?.mediaImages]);
    // Where the song is, for timed lyrics on the second screen.
    useEffect(() => { const ch = new BroadcastChannel('plajah-program-out'); ch.postMessage({ type: 'TIME', t: audioState.currentTime }); ch.close(); }, [audioState.currentTime]);

    // A change from the clip grid. A scene there takes over from the look.
    const applyLook = useCallback((patch: Partial<VisualizationConfig>) => {
        if (patch.mode !== undefined) clearLook();
        setConfig(prev => ({ ...prev, ...patch }));
    }, []);  // eslint-disable-line react-hooks/exhaustive-deps
    const clearLook = useCallback(() => { touched.current = true; setLibraryGeneratorMode(null); setShaderSrc(null); setMilkdrop(false); setMidiNotes(false); setThree3d(null); }, []);

    /* What the spine should call the thing on screen. Resolved from the source
       itself, so applyShaderLook and every other caller keep their signatures. */
    const activeShader = useMemo(
        () => (shaderSrc ? SHADER_LIBRARY.find(s => s.src === shaderSrc) : undefined),
        [shaderSrc],
    );

    // Put a work on the canvas from the Library rail. Seeds iParam0..3 from the work's own
    // declared defaults so the controls start where the author intended, and restarts the shader
    // clock so the piece begins at its beginning rather than mid-animation.
    const selectLook = useCallback((src: string) => {
        const work = SHADER_LIBRARY.find(w => w.src === src);
        setLibraryGeneratorMode(null); setShaderError(null);
        setShaderSrc(src);
        setShaderStart(performance.now());
        setMidiNotes(false); setMilkdrop(false); setThree3d(null);
        setShaderParams([
            work?.params?.[0]?.def ?? 0.5, work?.params?.[1]?.def ?? 0.5,
            work?.params?.[2]?.def ?? 0.5, work?.params?.[3]?.def ?? 0.5,
        ]);
    }, []);

    // Every library pick lands here. A look is one of three things, and choosing one clears the
    // others — only one thing is ON the canvas at a time. This is the single door the deck's own
    // browser used to be a second, duplicate copy of.
    const applySource = useCallback((source: LibrarySource) => {
        touched.current = true;
        if (source.kind === 'shader') { selectLook(source.src); return; }
        if (source.kind === 'generator') {
            setShaderSrc(null); setMilkdrop(false); setThree3d(null); setMidiNotes(false);
            setLibraryGeneratorMode(source.mode);
            setConfig(prev => ({ ...prev, mode: source.mode }));
            return;
        }
        // milkdrop
        setLibraryGeneratorMode(null);
        setShaderSrc(null); setThree3d(null); setMidiNotes(false);
        setMilkdropIdx(source.index);
        setMilkdrop(true);
    }, [selectLook]);

    const applyShaderLook = useCallback((src: string) => applySource({ kind: 'shader', src }), [applySource]);
    const pickLook = useCallback((l: LookItem) => { if (lookId(stagedRef.current.look) !== l.id) applySource(l.source); }, [applySource]);
    const goLook = useCallback((l: LookItem) => { pickLook(l); setTakeNext(n => n + 1); }, [pickLook]);
    const tune = useCallback((patch: Partial<VisualizationConfig>) => { touched.current = true; setConfig(prev => ({ ...prev, ...patch })); }, []);
    const [showFps, setShowFps] = useState(false);
    const [perfMode, setPerfMode] = useState(false); // manual "eco" reductions
    const [perfAuto, setPerfAuto] = useState(false); // adaptive auto-scaler
    const perfEngagedRef = useRef(false); // are the reductions currently applied?
    const overlayState: OverlayState = { ...overlay, set: (patch) => setOverlay(o => ({ ...o, ...patch })) };

    const applyPerf = useCallback((on: boolean) => { perfEngagedRef.current = on; setEco(on); }, []);

    // Perf button cycles Off → Eco (manual) → Auto (adaptive) → Off.
    const togglePerfMode = useCallback(() => {
        if (!perfMode && !perfAuto) { setPerfMode(true); applyPerf(true); }
        else if (perfMode) { setPerfMode(false); setPerfAuto(true); /* auto effect takes over */ }
        else { setPerfAuto(false); }
    }, [perfMode, perfAuto, applyPerf]);

    // Adaptive auto-scaler — watch frame time and engage the reductions only when
    // FPS is sustained below target, releasing when there's headroom again.
    // Hysteresis (slow→engage after 1.5s, fast→release after 3s) avoids thrashing.
    useEffect(() => {
        if (!perfAuto) { applyPerf(false); return; }
        let raf = 0, last = performance.now(), acc = 0, n = 0, lowMs = 0, highMs = 0;
        const tick = () => {
            const now = performance.now(); acc += now - last; last = now; n++;
            if (acc >= 500) {
                const fps = 1000 / (acc / n); acc = 0; n = 0;
                const target = config.targetFrameRate || 60;
                if (fps < target - 12) { lowMs += 500; highMs = 0; }
                else if (fps > target - 3) { highMs += 500; lowMs = 0; }
                else { lowMs = 0; highMs = 0; }
                if (!perfEngagedRef.current && lowMs >= 1500) applyPerf(true);
                else if (perfEngagedRef.current && highMs >= 3000) applyPerf(false);
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [perfAuto, config.targetFrameRate, applyPerf]);
    const matteEngineRef = useRef<MatteEngine | null>(null);
    if (!matteEngineRef.current) matteEngineRef.current = new MatteEngine();

    // Sync MIDI triggers with audio playback state
    useEffect(() => {
        const handleMidiPlayPause = (e: Event) => {
            const action = (e as CustomEvent).detail;
            if (!audioElRef.current) return;
            if (action === 'play') {
                audioElRef.current.play();
                setAudioState(s => ({ ...s, isPlaying: true }));
            } else if (action === 'pause') {
                audioElRef.current.pause();
                setAudioState(s => ({ ...s, isPlaying: false }));
            }
        };

        const handleVolumeChangeStatus = (e: Event) => {
            const v = (e as CustomEvent).detail;
            setAudioState(s => ({ ...s, volume: v }));
        };

        const handleMusicPause = () => {
            setAudioState(s => ({ ...s, isPlaying: false }));
        };

        window.addEventListener('plajah-midi-play-pause', handleMidiPlayPause);
        window.addEventListener('plajah-volume-change', handleVolumeChangeStatus);
        window.addEventListener('plajah-music-pause', handleMusicPause);
        return () => {
            window.removeEventListener('plajah-midi-play-pause', handleMidiPlayPause);
            window.removeEventListener('plajah-volume-change', handleVolumeChangeStatus);
            window.removeEventListener('plajah-music-pause', handleMusicPause);
        };
    }, []);

    // MIDI pad P13 (Note 73) → toggle / advance Milkdrop engine from the controller
    useEffect(() => {
        const handleToggle = () => setMilkdrop(v => !v);
        const handleNext   = () => setMilkdropIdx(i => i + 1);
        window.addEventListener('plajah-milkdrop-toggle', handleToggle);
        window.addEventListener('plajah-milkdrop-next',   handleNext);
        return () => {
            window.removeEventListener('plajah-milkdrop-toggle', handleToggle);
            window.removeEventListener('plajah-milkdrop-next',   handleNext);
        };
    }, []);
    const [aiVideoPrompt, setAiVideoPrompt] = useState("");
    const [aiRefImage, setAiRefImage] = useState<string | null>(null);
    const [isLiveLyricsActive, setIsLiveLyricsActive] = useState(false);
    const audioBlobUrlRef = useRef<string | undefined>(undefined); // current audio blob URL for project save
    // Mirrors audioBlobUrlRef as state so the project doc notices a new audio source.
    const [audioSrcUrl, setAudioSrcUrl] = useState<string | undefined>(undefined);

    // Export the current Pixels session (scenes + live cut-list + the loaded audio) to Fabula.
    const exportToFabula = useCallback(async () => {
        const layers = liveLayersRef.current;
        const COLS = 8;
        const scenes: PixelsScene[] = [];
        for (let c = 0; c < COLS; c++) {
            const has = layers.some(l => l && !l.bypassed && !l.muted && l.clips?.[c] && l.clips[c].type !== 'empty');
            if (has) scenes.push({ key: `col-${c}`, name: `Scene ${c + 1}`, snapshot: snapshotFromColumn(layers, c, `Scene ${c + 1}`) });
        }
        if (!scenes.length) { console.warn('[Pixels→Fabula] no scenes to export'); return; }
        const cuts: PixelsCut[] = cutListRef.current
            .filter(x => scenes.some(s => s.key === `col-${x.col}`))
            .map(x => ({ sceneKey: `col-${x.col}`, t: x.t }));
        // Carry the session's loaded audio onto Fabula's A1 track.
        const audioUrl = audioBlobUrlRef.current;
        const songDur = audioState.duration || 0;
        const song = audioUrl ? { name: audioFileName || platform?.currentTrackTitle || 'Session Audio', url: audioUrl, duration: songDur || undefined } : undefined;
        const cutsEnd = cuts.length ? cuts[cuts.length - 1].t + 4 : scenes.length * 4;
        const totalDuration = Math.max(cutsEnd, songDur);
        try {
            await exportPixelsToFabula({
                title: platform?.title ? `${platform.title} — Pixels` : 'Pixels Session',
                scenes, cuts, totalDuration, fps: 30,
                palette: config.colorPalette,
                song,
            });
            window.dispatchEvent(new CustomEvent('OPEN_FABULA'));
        } catch (e) {
            console.warn('[Pixels→Fabula] export failed', e);
        }
    }, [platform, config.colorPalette, audioFileName, audioState.duration]);
    const [isSaving, setIsSaving] = useState(false);
    const [saveSuccess, setSaveSuccess] = useState(false);
    const [showCloudProjects, setShowCloudProjects] = useState(false);
    const [cloudProjects, setCloudProjects] = useState<import('./services/projectService').CloudProjectMeta[]>([]);
    const [cloudProjectsLoading, setCloudProjectsLoading] = useState(false);
    const [isLedWallModalOpen, setIsLedWallModalOpen] = useState(false);

    // ── Audio context setup (shared between file upload and project load) ───────
    const fileAnalyserRef = useRef<AnalyserNode | null>(null), micRef = useRef<{ stream: MediaStream; ctx: AudioContext } | null>(null);
    const [songNote, setSongNote] = useState('');
    const ensureAudioContext = () => {
        if (audioContextRef.current) { setVizAnalyser(fileAnalyserRef.current); return; }
        audioContextRef.current = new AudioContext();
        const rawAnalyser = audioContextRef.current.createAnalyser();
        audioElRef.current = new Audio();
        const source = audioContextRef.current.createMediaElementSource(audioElRef.current);
        sourceRef.current = source;
        // Wire the audio graph with the RAW node, then expose the cached wrapper.
        source.connect(rawAnalyser);
        rawAnalyser.connect(audioContextRef.current.destination);
        fileAnalyserRef.current = rawAnalyser;
        setVizAnalyser(rawAnalyser);
        audioElRef.current.ontimeupdate = () => setAudioState(s => ({ ...s, currentTime: audioElRef.current?.currentTime || 0 }));
        audioElRef.current.volume = audioState.volume;
        audioElRef.current.onended = () => setAudioState(s => ({ ...s, isPlaying: false }));
        audioElRef.current.onerror = () => { setSongNote('That file could not be played. Try an MP3, WAV or M4A.'); setAudioState(s => ({ ...s, isPlaying: false })); };
        audioElRef.current.onloadedmetadata = () => setAudioState(s => ({ ...s, duration: audioElRef.current?.duration || 0 }));
    };

    const stopMic = () => { micRef.current?.stream.getTracks().forEach(t => t.stop()); micRef.current?.ctx.close().catch(() => {}); micRef.current = null; };
    useEffect(() => stopMic, []);  // eslint-disable-line react-hooks/exhaustive-deps
    /** Choose what the picture listens to: a file, the Plajah player, or this computer's microphone or line in. */
    const changeListen = async (to: Listen) => {
        setSongNote('');
        if (to === 'mic') {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
                const ctx = new AudioContext(), a = ctx.createAnalyser(); ctx.createMediaStreamSource(stream).connect(a);
                stopMic(); micRef.current = { stream, ctx };
                if (!platform || listen === 'file') { audioElRef.current?.pause(); setAudioState(s => ({ ...s, isPlaying: false })); }
                setVizAnalyser(a); setListen('mic');
            } catch { setSongNote('Pixels could not hear a microphone or line in. Check that one is connected and allowed, then try again.'); }
            return;
        }
        stopMic();
        if (to === 'platform' && platform) { audioElRef.current?.pause(); setVizAnalyser(platform.analyser); setAudioState({ isPlaying: platform.isPlaying, currentTime: platform.currentTime, duration: platform.duration, volume: platform.volume }); }
        else setVizAnalyser(fileAnalyserRef.current);
        setListen(to);
    };
    const handleUpload = (file: File) => {
        setSongNote(''); setAudioFileName(file.name); stopMic(); setListen('file');
        const trackName = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
        if (trackName) pixelsProject.nameProject(trackName);
        if (platform) { if (platform.isPlaying) platform.togglePlay(); setBoth(c => ({ ...c, enableCaptions: false, captionsSyncMode: 'beat' })); }
        ensureAudioContext();
        audioContextRef.current!.resume().catch(() => {});
        if (audioBlobUrlRef.current?.startsWith('blob:')) URL.revokeObjectURL(audioBlobUrlRef.current);
        const blobUrl = URL.createObjectURL(file);
        audioBlobUrlRef.current = blobUrl;
        setAudioSrcUrl(blobUrl);
        audioElRef.current!.src = blobUrl;
        audioElRef.current!.play().catch(() => { /* onerror says why */ });
        setAudioState(s => ({ ...s, isPlaying: true, currentTime: 0, duration: 0 }));
    };

    const loadAudioFromUrl = (url: string, filename?: string) => {
        if (filename) setAudioFileName(filename);
        ensureAudioContext();
        if (audioBlobUrlRef.current?.startsWith('blob:') && audioBlobUrlRef.current !== url)
            URL.revokeObjectURL(audioBlobUrlRef.current);
        audioBlobUrlRef.current = url;
        setAudioSrcUrl(url);
        audioElRef.current!.src = url;
        audioElRef.current!.pause();
        setAudioState(s => ({ ...s, isPlaying: false }));
    };

    const handleVolumeChange = (v: number) => {
        if (audioElRef.current) {
            audioElRef.current.volume = v;
        }
        setAudioState(s => ({ ...s, volume: v }));
    };

    const handleTogglePlay = () => {
        if (!audioElRef.current) return;
        if (audioState.isPlaying) {
            audioElRef.current.pause();
            setAudioState(s => ({ ...s, isPlaying: false }));
        } else {
            audioElRef.current.play();
            setAudioState(s => ({ ...s, isPlaying: true }));
        }
    };

    // ─── Platform bridge: adopt the global player's analyser + transport ───────
    // Co-update the ref + state on every platform change so the render reliably
    // re-reads the (initially null → live) analyser. We never create audio here.
    // Keyed on the primitive transport values (NOT the bridge object, which is a
    // fresh identity every render) so this only fires on real transport changes.
    useEffect(() => {
        if (!platform || !fromPlatform) return;
        setVizAnalyser(platform.analyser);
        setAudioState({
            isPlaying: platform.isPlaying,
            currentTime: platform.currentTime,
            duration: platform.duration,
            volume: platform.volume,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [platform?.analyser, platform?.isPlaying, platform?.currentTime, platform?.duration, platform?.volume]);

    // Auto-load album art + slideshow + track images into the media layer.
    // Keyed on the stable image-set identity so it doesn't reset every render.
    useEffect(() => {
        if (!platform) return;
        const imgs = (platform.mediaImages || []).filter(Boolean);
        if (imgs.length) {
            setBgMedia1(imgs.map((url, i) => ({ url, type: 'image' as const, id: `pp-media-${i}` })));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [platform?.mediaImages]);

    // ─── Shared captions ───────────────────────────────────────────────────────
    // Drive the captions overlay from the platform's caption system.
    // When the track has time-coded LRC lyrics, use LRC sync mode (exact timing).
    // Otherwise fall back to the active single-line from getActiveCaption.
    useEffect(() => {
        if (!platform) return;
        if (platform.lrcLyrics) {
            setBoth(prev => prev.captionsText === platform.lrcLyrics ? prev : {
                ...prev, captionsText: platform.lrcLyrics!, captionsSyncMode: 'lrc',
            });
        } else {
            setBoth(prev => prev.captionsText === platform.currentCaption ? prev : {
                ...prev, captionsText: platform.currentCaption, captionsSyncMode: 'beat',
            });
        }
    }, [platform?.lrcLyrics, platform?.currentCaption]);

    // Turn the overlay on/off with the track's caption availability.
    // Do NOT set enableLiveCaptions here — that controls Gemini transcription (manual opt-in only).
    useEffect(() => {
        if (!platform) return;
        setBoth(prev => ({ ...prev, enableCaptions: platform.hasCaptions }));
    }, [platform?.hasCaptions]);

    // Keep platform time ref in sync — used by CaptionsOverlay for LRC timing in platform mode.
    useEffect(() => {
        if (platform) {
            platformTimeRef.current.currentTime = platform.currentTime;
        }
    }, [platform?.currentTime]);

    // Preload all Google Fonts when the text tab is opened
    useEffect(() => {
        if (playTab === 'words' || (pixMode === 'perform' && tool === 'Words')) {
            TEXT_FONTS.forEach(f => { if (f.gfUrl) ensureFontLoaded(f.name); });
        }
    }, [playTab, pixMode, tool]);

    // Effective transport: slave to the platform when bridged, else self-driven.
    const effTogglePlay = () => (fromPlatform ? platform!.togglePlay() : handleTogglePlay());
    const effVolumeChange = (v: number) => { if (fromPlatform) platform!.setVolume(v); else handleVolumeChange(v); };
    const effSeek = (t: number) => {
        if (fromPlatform) platform!.seek(t);
        else if (audioElRef.current) { audioElRef.current.currentTime = t; setAudioState(s => ({ ...s, currentTime: t })); }
    };

    // Live Lyrics / Streaming Connection
    useEffect(() => {
        if (config.enableLiveCaptions && audioState.isPlaying && audioContextRef.current && sourceRef.current) {
            if (!liveSessionRef.current) {
                // Live lyrics go through the server-minted ephemeral token now
                // (routes/veo.ts); the only client-side requirement is being signed in.
                if (!auth.currentUser) {
                    setIsLiveLyricsActive(false);
                    return;
                }
                liveSessionRef.current = new LiveLyricsSession();
                
                liveSessionRef.current.connect(
                    audioContextRef.current,
                    sourceRef.current,
                    (transcript, isComplete) => {
                        if (transcript) {
                            setBoth(prev => ({ ...prev, captionsText: transcript }));
                        }
                    }
                ).then(() => {
                    setIsLiveLyricsActive(true);
                }).catch(err => {
                    console.error("Failed to connect Gemini Live Session:", err);
                    setIsLiveLyricsActive(false);
                });
            }
        } else {
            if (liveSessionRef.current) {
                liveSessionRef.current.disconnect();
                liveSessionRef.current = null;
                setIsLiveLyricsActive(false);
            }
        }

        return () => {
            if (liveSessionRef.current) {
                liveSessionRef.current.disconnect();
                liveSessionRef.current = null;
                setIsLiveLyricsActive(false);
            }
        };
    }, [config.enableLiveCaptions, audioState.isPlaying]);

    // Handle Custom Ambient Media Upload
    const handleBgUpload = (e: React.ChangeEvent<HTMLInputElement>, layerNum: 1 | 2) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            const url = URL.createObjectURL(file);
            const type: 'image' | 'video' = file.type.startsWith('video/') ? 'video' : 'image';
            const newMedia: BackgroundMedia = { url, type, id: Date.now().toString() };
            if (layerNum === 1) {
                setBgMedia1(prev => [newMedia, ...prev]);
            } else {
                setBgMedia2(prev => [newMedia, ...prev]);
            }
        }
    };

    // Generate Background Video Loop using Veo via geminiService
    const handleGenerateVideo = async () => {
        if (!aiVideoPrompt.trim() || !aiRefImage) return;
        setIsGeneratingVideo(true);
        try {
            // Mine file components
            const base64Data = aiRefImage.split(',')[1];
            const mimeType = aiRefImage.split(';')[0].split(':')[1];
            
            const videoUrl = await generateVideoLoop(base64Data, mimeType, aiVideoPrompt);
            const newMedia: BackgroundMedia = {
                url: videoUrl,
                type: 'video',
                id: `veo-${Date.now()}`
            };
            setBgMedia1(prev => [newMedia, ...prev]);
            setAiVideoPrompt("");
            setAiRefImage(null);
        } catch (err) {
            console.error("AI Video Generation Failed:", err);
        } finally {
            setIsGeneratingVideo(false);
        }
    };

    // Helper for reference image selection
    const handleRefImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const reader = new FileReader();
            reader.onload = (event) => {
                if (event.target?.result) {
                    setAiRefImage(event.target.result as string);
                }
            };
            reader.readAsDataURL(e.target.files[0]);
        }
    };

    // ─── Project document: autosave (IndexedDB + creative cloud) + live co-editing ─────
    const pixelsLook = useMemo<PixelsLook>(() => ({
        shaderSrc, shaderParams, libraryGeneratorMode: libraryGeneratorMode ?? null, milkdrop, milkdropIdx, midiNotes, three3d,
    }), [shaderSrc, shaderParams, libraryGeneratorMode, milkdrop, milkdropIdx, midiNotes, three3d]);
    const pixelsAudio = useMemo(() => ({ name: audioFileName, url: audioSrcUrl }), [audioFileName, audioSrcUrl]);
    /** Put a saved look back in the Preview. */
    const restoreLook = (patch: Partial<PixelsLook>) => {
        if ('shaderSrc' in patch) { setShaderSrc(patch.shaderSrc ?? null); setShaderStart(performance.now()); }
        if (patch.shaderParams) setShaderParams(patch.shaderParams);
        if ('libraryGeneratorMode' in patch) setLibraryGeneratorMode(patch.libraryGeneratorMode as VisualizerMode);
        if (patch.milkdrop !== undefined) setMilkdrop(patch.milkdrop);
        if (patch.milkdropIdx !== undefined) setMilkdropIdx(patch.milkdropIdx);
        if (patch.midiNotes !== undefined) setMidiNotes(patch.midiNotes);
        if ('three3d' in patch) setThree3d(patch.three3d ?? null);
    };
    const pixelsProject = usePixelsProject({
        enabled: !isProgramOut,
        fresh: !!initialMode,
        platformMode: !!platform,
        live: { config, bgMedia1, bgMedia2, layers: liveLayers, look: pixelsLook, audio: pixelsAudio },
        target: {
            setConfig,
            setBgMedia1,
            setBgMedia2,
            importLayers: (layers) => { setImportLayers(layers); setImportToken(t => t + 1); },
            setLook: (patch) => {
                restoreLook(patch);
                if (!touched.current) setTakeNext(n => n + 1);   // the last session comes back as it was, on Live too
            },
            loadAudio: ({ url, name }) => loadAudioFromUrl(url, name),
            setAudioName: setAudioFileName,
        },
    });
    const [collabOpen, setCollabOpen] = useState(false);

    // ─── Project Save / Load ──────────────────────────────────────────────────
    const handleSaveProject = async () => {
        setIsSaving(true);
        try {
            const audioBlobUrl = audioBlobUrlRef.current;
            const layers = liveLayersRef.current;
            // Always save locally as .plajah file (includes embedded audio + clips)
            await saveProject(config, bgMedia1, bgMedia2, audioFileName, audioBlobUrl, layers, pixelsLook);
            // If signed in, also save to cloud profile (audio goes to Firebase Storage)
            const uid = auth.currentUser?.uid;
            if (uid) {
                // Capture a thumbnail from the output canvas (best-effort)
                let thumbnail: string | undefined;
                try {
                    const c = document.createElement('canvas'); c.width = 480; c.height = 270;
                    await new Promise(r => requestAnimationFrame(r));
                    paintLive(c.getContext('2d')!, 480, 270);
                    thumbnail = c.toDataURL('image/jpeg', 0.6);
                } catch { /* skip thumbnail on cross-origin canvas */ }
                await saveProjectToCloud(uid, config, bgMedia1, bgMedia2, audioFileName, audioBlobUrl, thumbnail, liveLayersRef.current, pixelsLook);
            }
            setSaveSuccess(true);
            setTimeout(() => setSaveSuccess(false), 2500);
        } catch (err) {
            console.error('[PlajahPixels] Save failed:', err);
        } finally {
            setIsSaving(false);
        }
    };

    const handleOpenCloudProjects = async () => {
        const uid = auth.currentUser?.uid;
        if (!uid) return;
        setShowCloudProjects(true);
        setCloudProjectsLoading(true);
        try {
            const projects = await listCloudProjects(uid);
            setCloudProjects(projects);
        } catch (err) {
            console.error('[PlajahPixels] Cloud list failed:', err);
        } finally {
            setCloudProjectsLoading(false);
        }
    };

    const handleLoadCloudProject = async (projectId: string) => {
        const uid = auth.currentUser?.uid;
        if (!uid) return;
        try {
            const loaded = await loadCloudProject(uid, projectId);
            pixelsProject.startNewProject(loaded.projectName);
            setConfig(loaded.config);
            if (loaded.look) restoreLook(loaded.look); else clearLook();   // an older show was its clips and settings
            setTakeNext(n => n + 1);
            setBgMedia1(loaded.bgMedia1);
            setBgMedia2(loaded.bgMedia2);
            if (loaded.layers) { setImportLayers(loaded.layers as LauncherLayer[]); setImportToken(t => t + 1); }
            if (loaded.audioBlobUrl) loadAudioFromUrl(loaded.audioBlobUrl, loaded.audioFileName);
            else if (loaded.audioFileName) setAudioFileName(loaded.audioFileName);
            setShowCloudProjects(false);
        } catch (err) {
            console.error('[PlajahPixels] Cloud load failed:', err);
            alert('Could not load project from cloud.');
        }
    };

    const handleDeleteCloudProject = async (projectId: string) => {
        const uid = auth.currentUser?.uid;
        if (!uid) return;
        try {
            await deleteCloudProject(uid, projectId);
            setCloudProjects(prev => prev.filter(p => p.id !== projectId));
        } catch (err) {
            console.error('[PlajahPixels] Cloud delete failed:', err);
        }
    };

    const handleLoadProject = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files?.[0]) return;
        try {
            const loaded = await loadProject(e.target.files[0]);
            pixelsProject.startNewProject(loaded.projectName);
            setConfig(loaded.config);
            if (loaded.look) restoreLook(loaded.look); else clearLook();   // an older show was its clips and settings
            setTakeNext(n => n + 1);
            setBgMedia1(loaded.bgMedia1);
            setBgMedia2(loaded.bgMedia2);
            if (loaded.layers) { setImportLayers(loaded.layers as LauncherLayer[]); setImportToken(t => t + 1); }
            if (loaded.audioBlobUrl) loadAudioFromUrl(loaded.audioBlobUrl, loaded.audioFileName);
            else if (loaded.audioFileName) setAudioFileName(loaded.audioFileName);
        } catch (err) {
            console.error('[PlajahPixels] Load failed:', err);
            alert('Could not load project file. Make sure it is a valid .plajah file.');
        }
        e.target.value = '';
    };

    const peaks = useWaveform(audioSrcUrl);
    const keepThumb = useCallback((name: string, url: string) => setMilkdropThumbnails(prev => prev[name] ? prev : { ...prev, [name]: url }), []);
    const setParam = useCallback((i: number, v: number) => { touched.current = true; setShaderParams(p => p.map((x, k) => k === i ? v : x)); }, []);
    // Esc ends a whole-tab recording, whose controls are hidden.
    useEffect(() => { if (!isRecording || !recordFull) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') stopRecording(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [isRecording, recordFull, stopRecording]);

    // The second-display window shows only the picture.
    if (isProgramOut) return <ProgramOutView />;

    const vizAnalyser = analyserRef.current ?? getSilentAnalyser();    // looks move before any song plays
    const liveHasLook = hasLook(airLook);
    // "Draw everything on one surface" can only take in the clips; a chosen look stays its own picture above them.
    const unify = !!airConfig.unifyOverlays && !liveHasLook;
    const work = shaderSrc ? activeShader : undefined;
    const perform = pixMode === 'perform';
    const say = straight ? 'The same as Live while edits go straight to the screens.' : '';
    const time = fromPlatform ? (platformTimeRef as any) : audioElRef;
    const found = findTool.trim() ? (Object.keys(TOOLS) as Tool[]).flatMap(t => [t, ...TOOLS[t]].filter(n => n.toLowerCase().includes(findTool.trim().toLowerCase())).map(n => ({ t, n }))).slice(0, 12) : [];
    const close = platform?.onClose ?? onExit;

    /** What sits in front of the look: light, effects, words, lyrics. */
    const front = (cfg: VisualizationConfig, id: string, text: React.ReactNode) => <>
        <GlobalLighting id={id + 'global-lighting'} config={cfg} analyser={analyserRef.current} isPlaying={audioState.isPlaying} />
        <PostProcessLayer analyser={analyserRef.current} config={cfg} />
        {text}
        <CaptionsOverlay id={id + 'captions-overlay'} config={cfg.textFrom === 'lyrics' && cfg.enableText ? { ...cfg, enableCaptions: false } : cfg} analyser={analyserRef.current} isPlaying={audioState.isPlaying} audioRef={time} />
    </>;
    const overlays = (o: Overlays) => <>
        {o.htmlOn && o.htmlUrl && <HtmlLayer src={o.htmlUrl} opacity={o.htmlOpacity} interactive={o.htmlInteractive} />}
        {o.lottieOn && o.lottieUrl && <LottieLayer src={o.lottieUrl} opacity={o.lottieOpacity} />}
    </>;
    const matte = (m: MatteSettings, id: string) => <MatteLayer id={id} analyser={analyserRef.current} engine={matteEngineRef.current!} settings={m} />;
    const liveBack = <>
        {vizAnalyser && <LookDecks decks={pictures} analyser={vizAnalyser} isPlaying={audioState.isPlaying} albumUrl={platform?.mediaImages?.[0]} onMilkMeta={setMilkdropMeta} onMilkThumb={keepThumb} />}
        {matte(onAir.matte, 'matte-layer')}
    </>;
    const liveFront = front(airConfig, '', <WordDecks decks={words} analyser={analyserRef.current} isPlaying={audioState.isPlaying} title={songTitle} line={lyric} />);
    const slides = (list: [string, keyof VisualizationConfig, number, number, number][]) => list.map(([n, k, a, b, d]) => <Slide key={k} label={n} say={String(+Number(config[k] ?? d).toFixed(2))} min={a} max={b} step={(b - a) / 100} value={Number(config[k] ?? d)} onChange={v => tune({ [k]: v })} />);
    const flip = (label: string, k: 'gpuGenerators' | 'unifyOverlays' | 'workerCompositor', why: string) => <button className="px-b" title={why} aria-pressed={!!config[k]} onClick={() => tune({ [k]: !config[k] })}>{label}</button>;
    const Side = (title: string, body: React.ReactNode) => <section className="px-panel px-side"><h3>{title}</h3>{body}</section>;

    return (
        <InspectorProvider docking={perform} el={dockEl}>
        <div className="px-root">
        <div ref={pageRef} id="plajah-pixels-root" className="px"><div className="px-page">

        <header className="px-row">
            <h1>Pixels</h1>
            <div role="group" aria-label="Screen" className="px-modes">
                <button className="px-b" aria-pressed={!perform} onClick={() => setPixMode('play')}>Play</button>
                <button className="px-b" aria-pressed={perform} onClick={() => setPixMode('perform')}>Perform</button>
            </div>
            <div role="group" aria-label="Shape of the screens" className="px-row px-only-wide" style={{ gap: 6 }}>
                {SHAPES.map(([k, n]) => <button key={k} className="px-b" aria-pressed={shape === k} disabled={isRecording} onClick={() => setShape(k)}>{n}</button>)}
            </div>
            {showFps && <span className="px-fps"><FpsMeter /></span>}
            <div className="px-row" style={{ marginLeft: 'auto', gap: 8 }}>
                <Tempo />
                <button className={'px-b' + (black ? ' hot' : '')} aria-pressed={black} onClick={() => setBlack(b => !b)}>{black ? 'Bring it back' : 'Blackout'}</button>
                <button className="px-b px-only-wide" onClick={openProgramOut}><Monitor size={17} />Second display</button>
                {close && <button className="px-b round" aria-label="Close Pixels" onClick={close}><X size={18} /></button>}
            </div>
        </header>

        <SongBar title={songTitle} playing={audioState.isPlaying} at={audioState.currentTime} length={audioState.duration} volume={audioState.volume} peaks={listen === 'file' ? peaks : null}
            listen={listen} hasSong={fromPlatform || !!audioSrcUrl} note={songNote}
            tracks={platform?.tracklist ?? []} trackId={platform?.currentTrackId ?? null} onTrack={id => platform?.onSelectTrack(id)}
            onLoad={handleUpload} onToggle={effTogglePlay} onSeek={effSeek} onVolume={effVolumeChange} onListen={changeListen}
            onPrev={fromPlatform && platform!.tracklist.length > 1 ? platform!.prev : undefined} onNext={fromPlatform && platform!.tracklist.length > 1 ? platform!.next : undefined}
            recording={isRecording} onRecord={toggleRecord} />

        <main className={`px-main ${pixMode}${uiHidden ? ' bare' : ''}`}>
            <div className="px-screens">
                <section className="px-mon px-pv" aria-label="Preview">
                    <header><i aria-hidden /><h2>Preview</h2><span className="px-quiet">Only you see this</span><b>{lookName(edit, milkdropMeta.name)}</b></header>
                    <div className="px-glass"><div className="px-out" data-shape={shape}>
                        {straight ? <p className="px-same">{say}</p> : !uiHidden && <>
                            {(!hasLook(edit) || milkdrop || midiNotes) && <GLCompositorView key="pv" layers={liveLayers} analyser={vizAnalyser} config={config} isPlaying={audioState.isPlaying} bgSlice={config.enableSlicing ? { mediaList1: bgMedia1, mediaList2: bgMedia2 } : null} gpuGenerators={config.gpuGenerators} />}
                            {vizAnalyser && <LookSource key={pictureKey(edit)} look={edit} analyser={vizAnalyser} isPlaying={audioState.isPlaying} albumUrl={platform?.mediaImages?.[0]} onError={setShaderError} onMilkMeta={setMilkdropMeta} onMilkThumb={keepThumb} />}
                            {matte(matteSettings, 'pv-matte')}
                            {front(config, 'pv-', <TextOverlay id="pv-text" config={withWords(config, songTitle, lyric)} analyser={analyserRef.current} isPlaying={audioState.isPlaying} />)}
                            {overlays(overlay)}
                        </>}
                    </div></div>
                </section>

                <div className="px-take">
                    <button className="px-go" onClick={take} disabled={straight}>Take</button>
                    <div role="group" aria-label="How fast Live changes" className="px-three">{FADES.map(([n, v]) => <button key={n} className="px-b" aria-pressed={fade === v} onClick={() => setFade(v)}>{n}</button>)}</div>
                    <label className="px-check"><input type="checkbox" checked={straight} onChange={e => toggleStraight(e.target.checked)} />Straight to screens</label>
                </div>

                <section className="px-mon px-live" aria-label="Live">
                    <header><i aria-hidden /><h2>Live</h2><span className="px-quiet">On the screens</span><b>{lookName(airLook, milkdropMeta.name)}</b></header>
                    <div className="px-glass"><div ref={rootRef} className={'px-out' + (recSize && !uiHidden ? ' rec' : '')} data-shape={shape}>
                        {/* The clip grid's layers, as one picture */}
                        <div ref={depthBgRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden', isolation: 'isolate' }}>
                            {airConfig.workerCompositor && !unify
                                ? <WorkerCompositorView key="worker" layers={airLayers} analyser={vizAnalyser} config={airConfig} />
                                : <GLCompositorView key="main" layers={airLayers} analyser={vizAnalyser} config={airConfig} isPlaying={audioState.isPlaying}
                                    bgSlice={airConfig.enableSlicing && !covered ? { mediaList1: onAir.bg1, mediaList2: onAir.bg2 } : null} gpuGenerators={airConfig.gpuGenerators}
                                    onCanvas={c => { glCanvasRef.current = c; }} overlays={unify ? <>{liveBack}{liveFront}</> : undefined} upcomingCol={upcomingCol} />}
                        </div>
                        {/* Keep every clip decoded, so a scene starts at once */}
                        <MediaPreloader layers={liveLayers} upcomingCol={upcomingCol} />
                        <div ref={depthVizRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>{!unify && liveBack}</div>
                        <div ref={depthFgRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>{!unify && liveFront}{overlays(onAir.overlay)}</div>
                        {airConfig.enable3dDepth && airConfig.enableSegmentation && <SegmentationLayer sourceSelector="#px-bg" useMediaPipe interval={100} luminanceThreshold={0.52} />}
                        <div className="px-black" style={{ opacity: black ? 1 : 0 }} />
                    </div></div>
                </section>
            </div>

            {/* The grid stays loaded in Play too, so scenes that change by themselves keep going */}
            <section className="px-clips" aria-label="Clips">
                <ClipLauncher
                    config={config} onApply={applyLook} onFire={clearLook}
                    dock={perform ? dockEl : null} dockTab={tool === 'Auto' || tool === 'Music' ? 'auto' : tool === 'Looks' || tool === 'Media' ? 'clip' : null}
                    onLayersChange={setLiveLayers} onUpcomingColChange={setUpcomingCol} onSceneLaunch={handleSceneLaunch}
                    importLayers={importLayers} importToken={importToken}
                    onSetLayerMedia={() => {}} onLayerShader={() => {}}
                    bgMedia1={bgMedia1} bgMedia2={bgMedia2} shaderLibrary={SHADER_LIBRARY} onApplyShader={applyShaderLook}
                    onSyncSceneAuto={interval => setConfig(prev => ({ ...prev, enableBackgroundRotation: true, backgroundRotationInterval: Math.min(20, interval) }))}
                    analyser={analyserRef.current}
                    milkdrop={{
                        enabled: milkdrop, name: milkdropMeta.name, count: milkdropMeta.count, idx: milkdropIdx,
                        onToggle: () => {},     // a Milkdrop clip is drawn as a clip, never as the look
                        onPrev: () => setMilkdropIdx(i => i - 1), onNext: () => setMilkdropIdx(i => i + 1),
                        onRandom: () => setMilkdropIdx(Math.floor(Math.random() * (milkdropMeta.count || 1))), onSetIdx: setMilkdropIdx,
                        onSetBlendMode: setMilkdropBlendMode, onSetOpacity: setMilkdropLayerOpacity, thumbnails: milkdropThumbnails,
                    }}
                />
            </section>

            {!perform && <section className="px-panel px-ctl" aria-label="Controls">
                <div role="group" aria-label="What to change" className="px-row" style={{ gap: 8 }}>
                    <button className="px-b" aria-pressed={playTab === 'look'} onClick={() => setPlayTab('look')}>Look</button>
                    <button className="px-b" aria-pressed={playTab === 'words'} onClick={() => setPlayTab('words')}>Words</button>
                    <span className="px-quiet">{straight ? 'Changes show on the screens at once.' : 'Changes show in Preview. Press Take to send them.'}</span>
                </div>
                {playTab === 'look'
                    ? <LookSliders config={config} tune={tune} names={work?.params} params={shaderParams} onParam={setParam} usesPalette={paletteLook(libraryGeneratorMode)} />
                    : <WordsPanel config={config} tune={tune} songTitle={songTitle} hasLyrics={config.captionsSyncMode === 'lrc' || !!lyric} />}
            </section>}
            {!perform && <LookWall pv={lookId(edit)} live={lookId(airLook)} milkThumbs={milkdropThumbnails} onPick={pickLook} onGo={goLook} scroller={pageRef} onOwn={() => { setPixMode('perform'); setTool('Looks'); setTimeout(() => dockEl?.scrollIntoView({ behavior: 'smooth' }), 80); }} />}

            {perform && <section className="px-tools" aria-label="Tools">
                <div className="px-row">
                    <h2 style={{ fontSize: 22 }}>Tools</h2>
                    <div style={{ position: 'relative', flex: '0 1 300px' }}>
                        <input className="px-field" type="search" aria-label="Find any control" placeholder="Find any control" value={findTool} onChange={e => setFindTool(e.target.value)} />
                        {findTool.trim() && <div className="px-found">{found.map(({ t, n }) => <button key={t + n} onClick={() => { setTool(t); setFindTool(''); }}><b>{n}</b><span>{t}</span></button>)}{!found.length && <p className="px-quiet">Nothing by that name. Try blur, lyrics or MIDI.</p>}</div>}
                    </div>
                    <span className="px-quiet">{straight ? 'Changes show on the screens at once.' : 'Changes show in Preview until you press Take.'}</span>
                </div>
                <div role="group" aria-label="Tools" className="px-tabs">{(Object.keys(TOOLS) as Tool[]).map(t => <button key={t} className="px-b" aria-pressed={t === tool} title={TOOLS[t].join(', ')} onClick={() => setTool(t)}>{t}</button>)}</div>
                <div className="px-dock" ref={setDockEl}>
                    {tool === 'Words' && Side('Words', <WordsPanel config={config} tune={tune} songTitle={songTitle} hasLyrics={config.captionsSyncMode === 'lrc' || !!lyric} />)}
                    {tool === 'Looks' && <>
                        {Side(lookName(edit, milkdropMeta.name), <LookSliders config={config} tune={tune} names={work?.params} params={shaderParams} onParam={setParam} usesPalette={paletteLook(libraryGeneratorMode)} />)}
                        {Side('Milkdrop and falling notes', <><div className="px-row">
                            <button className="px-b" aria-pressed={milkdrop} onClick={() => { const n = !milkdrop; clearLook(); setMilkdrop(n); }}>Milkdrop</button>
                            <button className="px-b" disabled={!milkdrop} onClick={() => setMilkdropIdx(i => i - 1)}>Previous</button><button className="px-b" disabled={!milkdrop} onClick={() => setMilkdropIdx(i => i + 1)}>Next</button>
                            <button className="px-b" disabled={!milkdrop} onClick={() => setMilkdropIdx(Math.floor(Math.random() * (milkdropMeta.count || 1)))}>Random</button>
                            <button className="px-b" aria-pressed={midiNotes} title="Notes fall as you play a MIDI keyboard" onClick={() => { const n = !midiNotes; clearLook(); setMidiNotes(n); }}>Falling MIDI notes</button></div>
                            <button className="px-b" onClick={() => setLibraryOpen(true)}>Open the Plajah library</button></>)}
                        <section className="px-panel px-side"><h3>Water and forest in 3D</h3><div className="space-y-4">
                            {/* Enable / disable 3D */}
                            <button
                                onClick={() => setThree3d(c => {
                                    if (c) return null;
                                    setLibraryGeneratorMode(null);
                                    setShaderSrc(null); setMilkdrop(false); setMidiNotes(false);
                                    return { scene: 'water', variant: 'night', camera: 'orbit-slow' };
                                })}
                                className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${three3d ? 'bg-sky-600/40 border-sky-400/50 text-white' : 'bg-white/5 border-white/10 text-white/60 hover:bg-sky-600/20 hover:border-sky-500/30 hover:text-white'}`}
                            >
                                <Box className="w-4 h-4" /> {three3d ? '3D Active — Click to Exit' : 'Enter 3D Mode'}
                            </button>

                            {/* Scene picker */}
                            <div>
                                <p className="text-[8px] font-black uppercase tracking-widest mb-2" style={{ color: 'rgba(14,165,233,0.6)' }}>Scene</p>
                                <div className="grid grid-cols-2 gap-2">
                                    {([['water', 'Water 🌊', 'Reflective ocean with album art float'], ['forest', 'Forest 🌲', 'Trees react to audio beats']] as const).map(([s, label, desc]) => (
                                        <button key={s}
                                            onClick={() => {
                                                if (!three3d) { setLibraryGeneratorMode(null); setShaderSrc(null); setMilkdrop(false); setMidiNotes(false); }
                                                setThree3d(c => c ? { ...c, scene: s } : { scene: s, variant: 'night', camera: 'orbit-slow' });
                                            }}
                                            className="flex flex-col items-center gap-1 p-3 rounded-xl border transition-all text-left"
                                            style={{
                                                background: three3d?.scene === s ? 'rgba(14,165,233,0.2)' : 'rgba(255,255,255,0.03)',
                                                border: three3d?.scene === s ? '1px solid rgba(14,165,233,0.5)' : '1px solid rgba(255,255,255,0.08)',
                                                color: three3d?.scene === s ? '#fff' : 'rgba(255,255,255,0.55)',
                                            }}
                                        >
                                            <span className="text-[10px] font-black uppercase tracking-wide w-full">{label}</span>
                                            <span className="text-[7px] text-white/30 leading-snug w-full">{desc}</span>
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* Variant (water only) */}
                            {(three3d?.scene === 'water' || !three3d) && (
                                <div>
                                    <p className="text-[8px] font-black uppercase tracking-widest mb-2" style={{ color: 'rgba(14,165,233,0.6)' }}>Time of Day</p>
                                    <div className="grid grid-cols-3 gap-1.5">
                                        {([['day', '☀️ Day'], ['night', '🌙 Night'], ['park', '🎡 Park']] as const).map(([v, label]) => (
                                            <button key={v}
                                                onClick={() => setThree3d(c => c ? { ...c, variant: v } : { scene: 'water', variant: v, camera: 'orbit-slow' })}
                                                className="py-2 rounded-lg text-[9px] font-black uppercase tracking-widest border transition-all"
                                                style={{
                                                    background: three3d?.variant === v ? 'rgba(14,165,233,0.2)' : 'rgba(255,255,255,0.03)',
                                                    border: three3d?.variant === v ? '1px solid rgba(14,165,233,0.5)' : '1px solid rgba(255,255,255,0.08)',
                                                    color: three3d?.variant === v ? '#7dd3fc' : 'rgba(255,255,255,0.45)',
                                                }}
                                            >{label}</button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Camera */}
                            <div>
                                <p className="text-[8px] font-black uppercase tracking-widest mb-2" style={{ color: 'rgba(14,165,233,0.6)' }}>Camera</p>
                                <div className="grid grid-cols-2 gap-1.5">
                                    {([['orbit-slow', '🔄 Slow Orbit'], ['orbit-fast', '⚡ Fast Orbit'], ['dolly', '🎬 Dolly'], ['static', '📷 Static']] as const).map(([cam, label]) => (
                                        <button key={cam}
                                            onClick={() => setThree3d(c => c ? { ...c, camera: cam } : { scene: 'water', variant: 'night', camera: cam })}
                                            className="py-2 rounded-lg text-[9px] font-black uppercase tracking-widest border transition-all"
                                            style={{
                                                background: three3d?.camera === cam ? 'rgba(14,165,233,0.2)' : 'rgba(255,255,255,0.03)',
                                                border: three3d?.camera === cam ? '1px solid rgba(14,165,233,0.5)' : '1px solid rgba(255,255,255,0.08)',
                                                color: three3d?.camera === cam ? '#7dd3fc' : 'rgba(255,255,255,0.45)',
                                            }}
                                        >{label}</button>
                                    ))}
                                </div>
                            </div>

                            {/* Info */}
                            <p className="text-[7px] leading-relaxed" style={{ color: 'rgba(255,255,255,0.2)' }}>
                                Drag canvas to orbit · Scroll to zoom · Scene reacts to live audio.{'\n'}
                                {three3d?.scene === 'water'
                                    ? 'Album art floats on the water and reflects. Waves & splashes pulse to the beat.'
                                    : 'Trees sway with the song. Ground pulses on kicks. Highs shift leaf color.'}
                            </p>

                        </div></section>
                        <section data-part><ShaderPanel active={!!shaderSrc} error={shaderError} onApply={applyShaderLook} onOff={() => { setShaderSrc(null); setShaderError(null); }} /></section>
                    </>}
                    {tool === 'Controllers' && <section data-part className="px-hud"><MidiStatusHud config={config} /></section>}
                    {tool === 'Effects' && Side('Glow', slides([['Glow', 'glowIntensity', 0, 50, 15]]))}
                    {tool === 'Colour' && Side('Grade', <>{slides([['Brightness', 'gradeBrightness', 0, 2, 1], ['Contrast', 'gradeContrast', 0, 2, 1], ['Saturation', 'gradeSaturation', 0, 2, 1], ['Gamma', 'gradeGamma', .4, 2.4, 1]])}<button className="px-b" onClick={() => tune({ gradeBrightness: 1, gradeContrast: 1, gradeSaturation: 1, gradeGamma: 1 })}>Back to as made</button></>)}
                    {tool === 'Media' && <>
                        {Side('A folder that plays by itself', <><p className="px-quiet">Point Pixels at a folder and it plays the loops in it at random.</p><button className="px-b" onClick={() => setShowWatchFolderDeck(true)}>Choose a folder</button></>)}
                        <section data-part><LayersPanel state={overlayState} /></section>
                        <section data-part className="px-matte"><MattePanel engine={matteEngineRef.current!} settings={matteSettings} setSettings={setMatteSettings} visible onClose={() => {}} /></section>
                    </>}
                    {tool === 'Auto' && <>
                        {!straight && Side('Reaching the screens', <><p className="px-quiet">Clips that change by themselves show in Preview. Turn this on and they play on the screens.</p><label className="px-check"><input type="checkbox" checked={straight} onChange={e => toggleStraight(e.target.checked)} />Straight to screens</label></>)}
                        <section data-part><h3>Motion Council</h3><MotionCouncilPanel supports={PIXELS_APPLY_KINDS}
                            initial={{ ask: 'How should this set build into the drop?', medium: 'vj-loop', delivery: config.targetFrameRate === 60 ? 'web' : 'broadcast' }}
                            onApply={a => { if (a.kind !== 'fps') return false; setConfig(prev => ({ ...prev, targetFrameRate: pixelsTargetFrameRate(a.fps) })); return true; }} /></section>
                    </>}
                    {tool === 'Timeline' && Side('Timeline', <><p className="px-quiet">Lay your scenes on the song's waveform, snap them to the beat and render a video.</p><div className="px-row"><button className="px-b" onClick={() => setShowRenderPanel(true)}>Open the timeline</button><button className="px-b" onClick={exportToFabula}>Send to Fabula</button></div></>)}
                    {tool === 'Screens' && <>
                        {Side('Second display', <><p className="px-quiet">Live, on its own, in a window for the projector or wall.</p><div className="px-row"><button className="px-b" onClick={openProgramOut}>Open the window</button><button className="px-b" onClick={sendToDisplay}>Fill the other display</button></div></>)}
                        {Side('This display', <div className="px-row"><button className="px-b" onClick={() => enterFullscreen()}>Live, full screen</button><button className="px-b" onClick={() => setUiHidden(true)}>Hide the controls</button></div>)}
                        {Side('Shape of the screens', <div className="px-row">{SHAPES.map(([k, n]) => <button key={k} className="px-b" aria-pressed={shape === k} disabled={isRecording} onClick={() => setShape(k)}>{n}</button>)}</div>)}
                        {Side('LED walls and signs', <><p className="px-quiet">Map panels, and drive Samsung signage.</p><button className="px-b" onClick={() => setIsLedWallModalOpen(true)}>Open LED wall and signage</button></>)}
                    </>}
                    {tool === 'Show' && <>
                        {Side('Your show', <div className="px-row">
                            <button className="px-b" disabled={isSaving} onClick={handleSaveProject}>{isSaving ? 'Saving' : saveSuccess ? 'Saved' : 'Save show'}</button>
                            <label className="px-b">Open show<input type="file" accept=".plajah" onChange={handleLoadProject} /></label>
                            {auth.currentUser && <button className="px-b" onClick={handleOpenCloudProjects}>Cloud shows</button>}
                            {pixelsProject.doc && <button className="px-b" onClick={() => setCollabOpen(v => !v)}>Work together and history</button>}</div>)}
                        {Side('Recording', <><p className="px-quiet">{recordFull ? 'Records this whole tab, web pages included. The controls hide while it runs. Press Esc to stop.' : 'Records Live at full size, with words, light and effects. Web page and Lottie layers are left out.'}</p><button className="px-b" aria-pressed={recordFull} disabled={isRecording} onClick={() => setRecordFull(v => !v)}>Record with everything on screen</button></>)}
                        {Side('Speed', <><div className="px-row"><button className="px-b" aria-pressed={showFps} onClick={() => setShowFps(v => !v)}>Speed meter</button><button className="px-b" title="Off, always, or only when the picture slows down" onClick={togglePerfMode}>{perfAuto ? 'Ease the load: when needed' : perfMode ? 'Ease the load: always' : 'Ease the load: off'}</button></div>
                            <p className="px-quiet">For the clip grid, on this computer:</p><div className="px-row">
                            {flip('Draw clips on the graphics chip', 'gpuGenerators', 'Uses the chip for the clip looks that support it')}{flip('Draw everything on one surface', 'unifyOverlays', 'Clips, words and light in one picture')}{flip('Draw clips on their own thread', 'workerCompositor', 'Keeps the controls quick while many clips play')}</div></>)}
                    </>}
                            {(['Music', 'Show'] as Tool[]).includes(tool) && (
<div className="px-parts">
                                    {/* Smoothing Slider */}
                                    <div data-part hidden={tool !== 'Music'}>
                                        <div className="flex justify-between text-xs text-white/60 mb-1">
                                            <span>Smoothing Time</span>
                                            <span className="font-mono text-[#FF8C00]">{config.smoothingTimeConstant}</span>
                                        </div>
                                        <input 
                                            type="range" 
                                            min="0" 
                                            max="0.95" 
                                            step="0.05"
                                            value={config.smoothingTimeConstant}
                                            onChange={e => setConfig(prev => ({ ...prev, smoothingTimeConstant: parseFloat(e.target.value) }))}
                                            className="pj-range pj-range--dense w-full"
                                        />
                                    </div>

                                    {/* FFT Size */}
                                    <div data-part hidden={tool !== 'Music'}>
                                        <label className="text-xs text-white/50 block mb-1">Audio Buffer FFT Size</label>
                                        <select 
                                            value={config.fftSize}
                                            onChange={e => setConfig(prev => ({ ...prev, fftSize: parseInt(e.target.value) }))}
                                            className="w-full bg-black/60 border border-white/10 rounded-lg p-2 text-white text-xs outline-none focus:border-purple-500"
                                        >
                                            {[256, 512, 1024, 2048, 4096, 8192].map(size => (
                                                <option key={size} value={size} className="bg-zinc-900">{size}</option>
                                            ))}
                                        </select>
                                    </div>

                                    {/* Sensitivity */}
                                    <div data-part hidden={tool !== 'Music'}>
                                        <div className="flex justify-between text-xs text-white/60 mb-1">
                                            <span>Waveform Sensitivity</span>
                                            <span className="font-mono text-[#FF8C00]">{config.sensitivity}x</span>
                                        </div>
                                        <input 
                                            type="range" 
                                            min="0.1" 
                                            max="3.0" 
                                            step="0.1"
                                            value={config.sensitivity}
                                            onChange={e => setConfig(prev => ({ ...prev, sensitivity: parseFloat(e.target.value) }))}
                                            className="pj-range pj-range--dense w-full"
                                        />
                                    </div>

                                    {/* Frame rate Limit */}
                                    <div data-part hidden={tool !== 'Show'}>
                                        <label className="text-xs text-white/50 block mb-1">Target Frame Rate</label>
                                        <div className="flex gap-2">
                                            {[30, 60].map(fps => (
                                                <button
                                                    key={fps}
                                                    onClick={() => setConfig(prev => ({ ...prev, targetFrameRate: fps as 30 | 60 }))}
                                                    className={`flex-1 py-1.5 rounded-lg border text-xs font-mono transition-all ${config.targetFrameRate === fps ? 'border-purple-500 bg-purple-500/20 text-[#FF8C00]' : 'border-white/10 text-white/60 hover:text-white'}`}
                                                >
                                                    {fps} FPS
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Speed */}
                                    <div data-part hidden={tool !== 'Music'}>
                                        <div className="flex justify-between text-xs text-white/60 mb-1">
                                            <span>Wave Generation Speed</span>
                                            <span className="font-mono text-[#FF8C00]">{config.speed}x</span>
                                        </div>
                                        <input 
                                            type="range" 
                                            min="0.1" 
                                            max="3.0" 
                                            step="0.1"
                                            value={config.speed}
                                            onChange={e => setConfig(prev => ({ ...prev, speed: parseFloat(e.target.value) }))}
                                            className="pj-range pj-range--dense w-full"
                                        />
                                    </div>
                                </div>
                            )}

                            {tool === 'Colour' && (
<div data-part className="space-y-4">
                                    <h3 className="text-xs font-semibold text-white/60 tracking-wider">Palette</h3>
                                    <p className="text-xs text-white/40">Add, delete, or choose from your dynamic multi-colored reactive palette.</p>
                                    
                                    <ColorPaletteEditor 
                                        colors={config.colorPalette}
                                        onChange={colors => setConfig(prev => ({ ...prev, colorPalette: colors }))}
                                    />
                                </div>
                            )}

                            {(['Effects', 'Shapes', 'Music', 'Auto'] as Tool[]).includes(tool) && (
<div className="px-parts">
                                    {/* Blur Properties */}
                                    <div data-part hidden={tool !== 'Effects'} className="space-y-3">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-white/60">Glow Soft Blur</span>
                                            <input 
                                                type="checkbox" 
                                                checked={config.enableBlur}
                                                onChange={e => setConfig(prev => ({ ...prev, enableBlur: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>
                                        {config.enableBlur && (
                                            <div>
                                                <div className="flex justify-between text-xs text-white/60 mb-1">
                                                    <span>Blur Strength</span>
                                                    <span className="font-mono text-[#FF8C00]">{config.blurStrength}</span>
                                                </div>
                                                <input 
                                                    type="range" 
                                                    min="0.1" 
                                                    max="2.0" 
                                                    step="0.1"
                                                    value={config.blurStrength}
                                                    onChange={e => setConfig(prev => ({ ...prev, blurStrength: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            </div>
                                        )}
                                    </div>

                                    {/* Particle Settings */}
                                    <div data-part hidden={tool !== 'Shapes'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-4">
                                        <span className="text-xs font-medium text-[#FF8C00] block">Particles System</span>
                                        <div>
                                            <div className="flex justify-between text-xs text-white/60 mb-1">
                                                <span>Emitter Count</span>
                                                <span className="font-mono text-[#FF8C00]">{config.particleCount}</span>
                                            </div>
                                            <input 
                                                type="range" 
                                                min="10" 
                                                max="300" 
                                                step="10"
                                                value={config.particleCount}
                                                onChange={e => setConfig(prev => ({ ...prev, particleCount: parseInt(e.target.value) }))}
                                                className="pj-range pj-range--dense w-full"
                                            />
                                        </div>

                                        <div>
                                            <div className="flex justify-between text-xs text-white/60 mb-1">
                                                <span>Average Lifespan</span>
                                                <span className="font-mono text-[#FF8C00]">{config.particleLifespan}s</span>
                                            </div>
                                            <input 
                                                type="range" 
                                                min="0.5" 
                                                max="5.0" 
                                                step="0.1"
                                                value={config.particleLifespan}
                                                onChange={e => setConfig(prev => ({ ...prev, particleLifespan: parseFloat(e.target.value) }))}
                                                className="pj-range pj-range--dense w-full"
                                            />
                                        </div>
                                    </div>

                                    {/* Lyrics Phonetic Visual Drive */}
                                    <div data-part hidden={tool !== 'Music'} className="p-3 bg-purple-900/10 rounded-xl border border-purple-500/20 space-y-3">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-purple-300 font-medium">Phonetic Lyric Visual Drive</span>
                                            <input 
                                                type="checkbox" 
                                                checked={config.enableLyricsVisualDrive || false}
                                                onChange={e => setConfig(prev => ({ ...prev, enableLyricsVisualDrive: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>
                                        <p className="text-[11px] text-white/40">Phonetic vowel and consonant structures of current lyrics will dynamically morph geometric visual nodes and multipliers.</p>
                                        {config.enableLyricsVisualDrive && (
                                            <div>
                                                <div className="flex justify-between text-xs text-white/60 mb-1">
                                                    <span>Phonetic Mod Strength</span>
                                                    <span className="font-mono text-[#FF8C00]">{config.lyricsDriveStrength || 1.0}x</span>
                                                </div>
                                                <input 
                                                    type="range" 
                                                    min="0.1" 
                                                    max="3.0" 
                                                    step="0.1"
                                                    value={config.lyricsDriveStrength || 1.0}
                                                    onChange={e => setConfig(prev => ({ ...prev, lyricsDriveStrength: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            </div>
                                        )}
                                    </div>

                                    {/* 12 Post-Processing Visual Matrices */}
                                    <div data-part hidden={tool !== 'Effects'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-4">
                                        <span className="text-xs font-semibold text-[#FF8C00] block">Picture effects</span>
                                        
                                        {/* Effect 1: Chromatic Aberration */}
                                        <div className="space-y-2 border-b border-white/5 pb-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-white/70">1. Chromatic Aberration</span>
                                                <input 
                                                    type="checkbox" 
                                                    checked={config.enableChroma || false}
                                                    onChange={e => setConfig(prev => ({ ...prev, enableChroma: e.target.checked }))}
                                                    className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                />
                                            </div>
                                            {config.enableChroma && (
                                                <input 
                                                    type="range" min="1" max="30" step="1"
                                                    value={config.chromaAmount || 10}
                                                    onChange={e => setConfig(prev => ({ ...prev, chromaAmount: parseInt(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            )}
                                        </div>

                                        {/* Effect 2: Analog VHS Scanlines */}
                                        <div className="space-y-2 border-b border-white/5 pb-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-white/70">2. TV VHS Scanlines</span>
                                                <input 
                                                    type="checkbox" 
                                                    checked={config.enableVhs || false}
                                                    onChange={e => setConfig(prev => ({ ...prev, enableVhs: e.target.checked }))}
                                                    className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                />
                                            </div>
                                            {config.enableVhs && (
                                                <input 
                                                    type="range" min="0.1" max="1.0" step="0.05"
                                                    value={config.vhsIntensity || 0.4}
                                                    onChange={e => setConfig(prev => ({ ...prev, vhsIntensity: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            )}
                                        </div>

                                        {/* Effect 3: Digital VGA Glitch */}
                                        <div className="space-y-2 border-b border-white/5 pb-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-white/70">3. VGA Jitter Glitch</span>
                                                <input 
                                                    type="checkbox" 
                                                    checked={config.enableGlitch || false}
                                                    onChange={e => setConfig(prev => ({ ...prev, enableGlitch: e.target.checked }))}
                                                    className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                />
                                            </div>
                                            {config.enableGlitch && (
                                                <input 
                                                    type="range" min="0.1" max="1.0" step="0.05"
                                                    value={config.glitchIntensity || 0.5}
                                                    onChange={e => setConfig(prev => ({ ...prev, glitchIntensity: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            )}
                                        </div>

                                        {/* Effect 4: Zoom Bloom Blur */}
                                        <div className="space-y-2 border-b border-white/5 pb-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-white/70">4. Radial Zoom Bloom</span>
                                                <input 
                                                    type="checkbox" 
                                                    checked={config.enableZoomBlur || false}
                                                    onChange={e => setConfig(prev => ({ ...prev, enableZoomBlur: e.target.checked }))}
                                                    className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                />
                                            </div>
                                            {config.enableZoomBlur && (
                                                <input 
                                                    type="range" min="0.1" max="1.5" step="0.05"
                                                    value={config.zoomBlurIntensity || 0.5}
                                                    onChange={e => setConfig(prev => ({ ...prev, zoomBlurIntensity: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            )}
                                        </div>

                                        {/* Effect 5: Retro Film Noise */}
                                        <div className="space-y-2 border-b border-white/5 pb-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-white/70">5. Digital Film Grain</span>
                                                <input 
                                                    type="checkbox" 
                                                    checked={config.enableNoise || false}
                                                    onChange={e => setConfig(prev => ({ ...prev, enableNoise: e.target.checked }))}
                                                    className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                />
                                            </div>
                                            {config.enableNoise && (
                                                <input 
                                                    type="range" min="0.1" max="1.0" step="0.05"
                                                    value={config.noiseIntensity || 0.3}
                                                    onChange={e => setConfig(prev => ({ ...prev, noiseIntensity: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            )}
                                        </div>

                                        {/* Effect 6: Sine Wave distorted Warp */}
                                        <div className="space-y-2 border-b border-white/5 pb-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-white/70">6. Sinusoidal Wave Warp</span>
                                                <input 
                                                    type="checkbox" 
                                                    checked={config.enableWaveWarp || false}
                                                    onChange={e => setConfig(prev => ({ ...prev, enableWaveWarp: e.target.checked }))}
                                                    className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                />
                                            </div>
                                            {config.enableWaveWarp && (
                                                <input 
                                                    type="range" min="0.1" max="1.5" step="0.05"
                                                    value={config.waveWarpIntensity || 0.5}
                                                    onChange={e => setConfig(prev => ({ ...prev, waveWarpIntensity: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            )}
                                        </div>

                                        {/* Effect 7: Neon Boarding Outline */}
                                        <div className="space-y-2 border-b border-white/5 pb-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-white/70">7. Radiant Neon Outline</span>
                                                <input 
                                                    type="checkbox" 
                                                    checked={config.enableNeon || false}
                                                    onChange={e => setConfig(prev => ({ ...prev, enableNeon: e.target.checked }))}
                                                    className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                />
                                            </div>
                                            {config.enableNeon && (
                                                <input 
                                                    type="range" min="0.1" max="1.5" step="0.05"
                                                    value={config.neonContourIntensity || 0.5}
                                                    onChange={e => setConfig(prev => ({ ...prev, neonContourIntensity: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            )}
                                        </div>

                                        {/* Effect 8: Mirror Reflections */}
                                        <div className="space-y-2 border-b border-white/5 pb-2">
                                            <div className="flex justify-between items-center text-xs">
                                                <span className="text-white/70">8. Mirror Multi-Reflection</span>
                                                <input 
                                                    type="checkbox" 
                                                    checked={config.enableMirror || false}
                                                    onChange={e => setConfig(prev => ({ ...prev, enableMirror: e.target.checked }))}
                                                    className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                />
                                            </div>
                                            {config.enableMirror && (
                                                <select 
                                                    value={config.mirrorCount || 2}
                                                    onChange={e => setConfig(prev => ({ ...prev, mirrorCount: parseInt(e.target.value) }))}
                                                    className="w-full bg-black border border-white/10 rounded-lg p-1.5 text-white text-xs outline-none"
                                                >
                                                    <option value={2}>2 Slices (Vertical Mirror)</option>
                                                    <option value={4}>4 Slices (Quadrant Mirror)</option>
                                                </select>
                                            )}
                                        </div>

                                        {/* Effect 9: Inversion Strobe Flash */}
                                        <div className="flex justify-between items-center text-xs border-b border-white/5 pb-2">
                                            <span className="text-white/70">9. Inversion Strobe Flasher</span>
                                            <input 
                                                type="checkbox" 
                                                checked={config.enableInvertStrobe || false}
                                                onChange={e => setConfig(prev => ({ ...prev, enableInvertStrobe: e.target.checked }))}
                                                className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                            />
                                        </div>

                                        {/* Effect 10: Thermal heat signature */}
                                        <div className="flex justify-between items-center text-xs border-b border-white/5 pb-2">
                                            <span className="text-white/70">10. Thermal Heat-map Tinting</span>
                                            <input 
                                                type="checkbox" 
                                                checked={config.enableThermal || false}
                                                onChange={e => setConfig(prev => ({ ...prev, enableThermal: e.target.checked }))}
                                                className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                            />
                                        </div>

                                        {/* Effect 11 & 12: Integrated Shard Mosaic & Automated Slices */}
                                        <div className="text-[11px] text-white/40 pt-1 leading-relaxed">
                                            Note: Integrated effects <span className="text-purple-300">11 (Shard Mosaic Grid)</span> and <span className="text-purple-300">12 (Dynamic Slice Automated Cutouts)</span> are fully custom-tuned on the Stage or Post FX panels.
                                        </div>
                                    </div>

                                    {/* Blend Overlay */}
                                    <div data-part hidden={tool !== 'Effects'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-3">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-white/60">Activate Blend Overlay</span>
                                            <input 
                                                type="checkbox" 
                                                checked={config.enableLayer2}
                                                onChange={e => setConfig(prev => ({ ...prev, enableLayer2: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>
                                        {config.enableLayer2 && (
                                            <>
                                                <div>
                                                    <div className="flex justify-between text-xs text-white/60 mb-1">
                                                        <span>Overlay Transparency</span>
                                                        <span className="font-mono text-[#FF8C00]">{config.layer2Opacity}</span>
                                                    </div>
                                                    <input 
                                                        type="range" 
                                                        min="0" 
                                                        max="1" 
                                                        step="0.05"
                                                        value={config.layer2Opacity}
                                                        onChange={e => setConfig(prev => ({ ...prev, layer2Opacity: parseFloat(e.target.value) }))}
                                                        className="pj-range pj-range--dense w-full"
                                                    />
                                                </div>
                                                <div>
                                                    <label className="text-xs text-white/50 block mb-1">Blend Overlay Mode</label>
                                                    <select 
                                                        value={config.layer2BlendMode}
                                                        onChange={e => setConfig(prev => ({ ...prev, layer2BlendMode: e.target.value as BlendMode }))}
                                                        className="w-full bg-black/60 border border-white/10 rounded-lg p-2 text-white text-xs outline-none"
                                                    >
                                                        {['normal', 'screen', 'overlay', 'difference', 'multiply', 'exclusion'].map(bm => (
                                                            <option key={bm} value={bm} className="bg-zinc-900">{bm}</option>
                                                        ))}
                                                    </select>
                                                </div>

                                                {/* Music-Driven Blending and Oscillator Section */}
                                                <div className="border-t border-white/5 pt-3 mt-3 space-y-3">
                                                    <div className="flex justify-between items-center text-xs">
                                                        <span className="text-purple-300 font-medium">LFO / Music-Driven Blending</span>
                                                        <input 
                                                            type="checkbox" 
                                                            checked={config.enableL2BlendDrive || false}
                                                            onChange={e => setConfig(prev => ({ ...prev, enableL2BlendDrive: e.target.checked }))}
                                                            className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                        />
                                                    </div>

                                                    {config.enableL2BlendDrive && (
                                                        <div className="space-y-3 pl-2 border-l border-purple-500/30">
                                                            <div>
                                                                <label className="text-[10px] text-white/40 block mb-1">Oscillator Wave Type</label>
                                                                <select 
                                                                    value={config.l2OscillatorType || 'sine'}
                                                                    onChange={e => setConfig(prev => ({ ...prev, l2OscillatorType: e.target.value as any }))}
                                                                    className="w-full bg-black/60 border border-white/10 rounded-lg p-1.5 text-white text-xs outline-none"
                                                                >
                                                                    <option value="sine" className="bg-zinc-900">Sine Wave (Smooth)</option>
                                                                    <option value="square" className="bg-zinc-900">Square Wave (Glitched Step)</option>
                                                                    <option value="triangle" className="bg-zinc-900">Triangle Wave (Linear)</option>
                                                                    <option value="sawtooth" className="bg-zinc-900">Sawtooth Wave (Sweep)</option>
                                                                </select>
                                                            </div>

                                                            <div className="grid grid-cols-2 gap-2">
                                                                <div>
                                                                    <div className="flex justify-between text-[10px] text-white/40 mb-1">
                                                                        <span>LFO Speed (Hz)</span>
                                                                        <span className="text-[#FF8C00] font-mono">{config.l2OscillatorFreq !== undefined ? config.l2OscillatorFreq : 1.0}</span>
                                                                    </div>
                                                                    <input 
                                                                        type="range"
                                                                        min="0.1"
                                                                        max="8"
                                                                        step="0.1"
                                                                        value={config.l2OscillatorFreq !== undefined ? config.l2OscillatorFreq : 1.0}
                                                                        onChange={e => setConfig(prev => ({ ...prev, l2OscillatorFreq: parseFloat(e.target.value) }))}
                                                                        className="pj-range pj-range--dense w-full"
                                                                    />
                                                                </div>
                                                                <div>
                                                                    <div className="flex justify-between text-[10px] text-white/40 mb-1">
                                                                        <span>Freq Music Mod</span>
                                                                        <span className="text-[#FF8C00] font-mono">{config.l2OscillatorMusicMod !== undefined ? config.l2OscillatorMusicMod : 0.0}</span>
                                                                    </div>
                                                                    <input 
                                                                        type="range"
                                                                        min="0"
                                                                        max="5"
                                                                        step="0.1"
                                                                        value={config.l2OscillatorMusicMod !== undefined ? config.l2OscillatorMusicMod : 0.0}
                                                                        onChange={e => setConfig(prev => ({ ...prev, l2OscillatorMusicMod: parseFloat(e.target.value) }))}
                                                                        className="pj-range pj-range--dense w-full"
                                                                    />
                                                                </div>
                                                            </div>

                                                            <div className="grid grid-cols-2 gap-2">
                                                                <div>
                                                                    <label className="text-[10px] text-white/40 block mb-1">Music Signal Range</label>
                                                                    <select 
                                                                        value={config.l2MusicDriveRange || 'bass'}
                                                                        onChange={e => setConfig(prev => ({ ...prev, l2MusicDriveRange: e.target.value as any }))}
                                                                        className="w-full bg-black/60 border border-white/10 rounded-lg p-1.5 text-white text-xs outline-none"
                                                                    >
                                                                        <option value="bass" className="bg-zinc-900">Bass (Low)</option>
                                                                        <option value="mids" className="bg-zinc-900">Mids (Voice)</option>
                                                                        <option value="treble" className="bg-zinc-900">Treble (High)</option>
                                                                        <option value="overall" className="bg-zinc-900">Overall Level</option>
                                                                    </select>
                                                                </div>
                                                                <div>
                                                                    <label className="text-[10px] text-white/40 block mb-1">Music Drive Mode</label>
                                                                    <select 
                                                                        value={config.l2MusicDriveMode || 'opacity'}
                                                                        onChange={e => setConfig(prev => ({ ...prev, l2MusicDriveMode: e.target.value as any }))}
                                                                        className="w-full bg-black/60 border border-white/10 rounded-lg p-1.5 text-white text-xs outline-none"
                                                                    >
                                                                        <option value="opacity" className="bg-zinc-900">Modulate Overlay Opacity</option>
                                                                        <option value="crossover" className="bg-zinc-900">Crossfade layers</option>
                                                                    </select>
                                                                </div>
                                                            </div>

                                                            <div>
                                                                <div className="flex justify-between text-[10px] text-white/40 mb-1">
                                                                    <span>Direct Music Amplitude Multiplier</span>
                                                                    <span className="text-[#FF8C00] font-mono">{config.l2MusicDriveStrength !== undefined ? config.l2MusicDriveStrength : 0.5}</span>
                                                                </div>
                                                                <input 
                                                                    type="range"
                                                                    min="0"
                                                                    max="2"
                                                                    step="0.05"
                                                                    value={config.l2MusicDriveStrength !== undefined ? config.l2MusicDriveStrength : 0.5}
                                                                    onChange={e => setConfig(prev => ({ ...prev, l2MusicDriveStrength: parseFloat(e.target.value) }))}
                                                                    className="pj-range pj-range--dense w-full"
                                                                />
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Compositing Music Drive Section */}
                                                <div className="border-t border-white/5 pt-3 space-y-3">
                                                    <div className="flex justify-between items-center text-xs">
                                                        <span className="text-purple-300 font-medium">Reactive Compositing Blends</span>
                                                        <input 
                                                            type="checkbox" 
                                                            checked={config.l2CompMusicDrive || false}
                                                            onChange={e => setConfig(prev => ({ ...prev, l2CompMusicDrive: e.target.checked }))}
                                                            className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                        />
                                                    </div>

                                                    {config.l2CompMusicDrive && (
                                                        <div className="space-y-3 pl-2 border-l border-purple-500/30">
                                                            <div className="grid grid-cols-2 gap-2">
                                                                <div>
                                                                    <label className="text-[10px] text-white/40 block mb-1">Compositing Signal Range</label>
                                                                    <select 
                                                                        value={config.l2CompMusicRange || 'bass'}
                                                                        onChange={e => setConfig(prev => ({ ...prev, l2CompMusicRange: e.target.value as any }))}
                                                                        className="w-full bg-black/60 border border-white/10 rounded-lg p-1.5 text-white text-xs outline-none"
                                                                    >
                                                                        <option value="bass" className="bg-zinc-900">Bass (Low)</option>
                                                                        <option value="mids" className="bg-zinc-900">Mids (Voice)</option>
                                                                        <option value="treble" className="bg-zinc-900">Treble (High)</option>
                                                                        <option value="overall" className="bg-zinc-900">Overall Level</option>
                                                                    </select>
                                                                </div>
                                                                <div>
                                                                    <div className="flex justify-between text-[10px] text-white/40 mb-1">
                                                                        <span>Composite Threshold</span>
                                                                        <span className="text-[#FF8C00] font-mono">{config.l2CompDriveThreshold !== undefined ? config.l2CompDriveThreshold : 0.5}</span>
                                                                    </div>
                                                                    <input 
                                                                        type="range"
                                                                        min="0.1"
                                                                        max="1.0"
                                                                        step="0.05"
                                                                        value={config.l2CompDriveThreshold !== undefined ? config.l2CompDriveThreshold : 0.5}
                                                                        onChange={e => setConfig(prev => ({ ...prev, l2CompDriveThreshold: parseFloat(e.target.value) }))}
                                                                        className="pj-range pj-range--dense w-full"
                                                                    />
                                                                </div>
                                                            </div>
                                                            <div className="text-[10px] text-white/30 italic">
                                                                Swaps composition blend modes during music peaks exceeding threshold.
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* Scene Automation */}
                                    <div data-part hidden={tool !== 'Auto'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-3">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-white/60">Scene Automation</span>
                                            <input 
                                                type="checkbox" 
                                                checked={config.enableBackgroundRotation}
                                                onChange={e => setConfig(prev => ({ ...prev, enableBackgroundRotation: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>
                                        {config.enableBackgroundRotation && (
                                            <div className="space-y-3">
                                                {/* On Beat Interval Option */}
                                                <div className="flex justify-between items-center text-xs border-t border-white/5 pt-2">
                                                    <span className="text-white/50">On-Beat Synchronized Cycle</span>
                                                    <input 
                                                        type="checkbox" 
                                                        checked={config.enableRotationOnBeat || false}
                                                        onChange={e => setConfig(prev => ({ ...prev, enableRotationOnBeat: e.target.checked }))}
                                                        className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                    />
                                                </div>

                                                {/* Music Governed option */}
                                                <div className="flex justify-between items-center text-xs">
                                                    <span className="text-white/50">Govern Cycle by Music Intensity</span>
                                                    <input 
                                                        type="checkbox" 
                                                        checked={config.rotationMusicGovern || false}
                                                        onChange={e => setConfig(prev => ({ ...prev, rotationMusicGovern: e.target.checked }))}
                                                        className="w-3.5 h-3.5 accent-purple-500 cursor-pointer"
                                                    />
                                                </div>

                                                {/* Standard time-range cycle slider or bars cycle selector */}
                                                {(!config.enableRotationOnBeat && !config.rotationMusicGovern) ? (
                                                    <div>
                                                        <div className="flex justify-between text-[11px] text-white/40 mb-1">
                                                            <span>Time Cycle Interval</span>
                                                            <span className="font-mono text-[#FF8C00]">{config.backgroundRotationInterval || 4} seconds</span>
                                                        </div>
                                                        <input 
                                                            type="range" 
                                                            min="1" 
                                                            max="20" 
                                                            step="1"
                                                            value={config.backgroundRotationInterval || 4}
                                                            onChange={e => setConfig(prev => ({ ...prev, backgroundRotationInterval: parseInt(e.target.value) }))}
                                                            className="pj-range pj-range--dense w-full"
                                                        />
                                                    </div>
                                                ) : (
                                                    <div>
                                                        <label className="text-[10px] text-white/40 block mb-1">Beat Bar Interval (Synchronization)</label>
                                                        <select 
                                                            value={config.rotationBeatBars || 4}
                                                            onChange={e => setConfig(prev => ({ ...prev, rotationBeatBars: parseInt(e.target.value) as any }))}
                                                            className="w-full bg-black/60 border border-white/10 rounded-lg p-2 text-white text-xs outline-none"
                                                        >
                                                            <option value={2} className="bg-zinc-900">2 Bars (Fast Swaps)</option>
                                                            <option value={4} className="bg-zinc-900">4 Bars (Standard)</option>
                                                            <option value={8} className="bg-zinc-900">8 Bars (Extended)</option>
                                                            <option value={12} className="bg-zinc-900">12 Bars (Chill Mix)</option>
                                                            <option value={16} className="bg-zinc-900">16 Bars (Deep Lounge)</option>
                                                        </select>
                                                        <div className="text-[9px] text-white/30 mt-1 italic">
                                                            {config.rotationMusicGovern ? "Switches when cumulative sound energy matches bar capacity." : "Switches precisely after specified bar beat count."}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {(['Shapes', 'Stage'] as Tool[]).includes(tool) && (
<div className="px-parts">
                                    {/* Slicing Controls */}
                                    <div data-part hidden={tool !== 'Shapes'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-4">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-[#FF8C00] font-medium">Stage Mirror Slicing</span>
                                            <input 
                                                type="checkbox" 
                                                checked={config.enableSlicing}
                                                onChange={e => setConfig(prev => ({ ...prev, enableSlicing: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>
                                        {config.enableSlicing && (
                                            <>
                                                <div>
                                                    <div className="flex justify-between text-xs text-white/60 mb-1">
                                                        <span>Slice Slices Count</span>
                                                        <span className="font-mono text-[#FF8C00]">{config.sliceCount}</span>
                                                    </div>
                                                    <input 
                                                        type="range" 
                                                        min="2" 
                                                        max="24" 
                                                        step="1"
                                                        value={config.sliceCount}
                                                        onChange={e => setConfig(prev => ({ ...prev, sliceCount: parseInt(e.target.value) }))}
                                                        className="pj-range pj-range--dense w-full"
                                                    />
                                                </div>
                                                <div>
                                                    <div className="flex justify-between text-xs text-white/60 mb-1">
                                                        <span>Sector Rotation angle</span>
                                                        <span className="font-mono text-[#FF8C00]">{config.sliceRotation}°</span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min="0"
                                                        max="360"
                                                        step="5"
                                                        value={config.sliceRotation}
                                                        onChange={e => setConfig(prev => ({ ...prev, sliceRotation: parseInt(e.target.value) }))}
                                                        className="pj-range pj-range--dense w-full"
                                                    />
                                                </div>
                                                <div>
                                                    <div className="flex justify-between text-xs text-white/60 mb-1">
                                                        <span>Slice Push</span>
                                                        <span className="font-mono text-[#FF8C00]">{((config.slicePush ?? 0) * 100).toFixed(0)}%</span>
                                                    </div>
                                                    <input
                                                        type="range" min="0" max="1" step="0.01"
                                                        value={config.slicePush ?? 0}
                                                        onChange={e => setConfig(prev => ({ ...prev, slicePush: parseFloat(e.target.value) }))}
                                                        className="pj-range pj-range--dense w-full"
                                                    />
                                                    <div className="flex gap-4 mt-2">
                                                        <label className="flex items-center gap-1.5 text-xs text-white/50 cursor-pointer">
                                                            <input type="checkbox" checked={config.slicePushMusicDriven ?? false} onChange={e => setConfig(prev => ({ ...prev, slicePushMusicDriven: e.target.checked }))} className="accent-purple-500" />
                                                            Freq drive (per-slice)
                                                        </label>
                                                        <label className="flex items-center gap-1.5 text-xs text-white/50 cursor-pointer">
                                                            <input type="checkbox" checked={config.slicePushOscDriven ?? false} onChange={e => setConfig(prev => ({ ...prev, slicePushOscDriven: e.target.checked }))} className="accent-purple-500" />
                                                            LFO wave
                                                        </label>
                                                    </div>
                                                </div>

                                                {/* Rotation snap beat pattern */}
                                                <div>
                                                    <div className="flex justify-between text-xs text-white/60 mb-2">
                                                        <span>Rotation Snap Pattern</span>
                                                        <span className="font-mono text-[#FF8C00] text-[10px]">{config.sliceRotationBeatPattern ?? 'off'}</span>
                                                    </div>
                                                    <div className="flex gap-1.5">
                                                        {(['off', '2', '4', '8', 'random'] as const).map(p => (
                                                            <button
                                                                key={p}
                                                                onClick={() => setConfig(prev => ({ ...prev, sliceRotationBeatPattern: p === 'off' ? undefined : p }))}
                                                                className="flex-1 py-1 rounded text-[9px] font-black uppercase transition-all"
                                                                style={{
                                                                    background: (config.sliceRotationBeatPattern ?? 'off') === p ? 'rgba(139,92,246,0.3)' : 'rgba(255,255,255,0.04)',
                                                                    border: (config.sliceRotationBeatPattern ?? 'off') === p ? '1px solid rgba(139,92,246,0.6)' : '1px solid rgba(255,255,255,0.08)',
                                                                    color: (config.sliceRotationBeatPattern ?? 'off') === p ? '#c084fc' : 'rgba(255,255,255,0.3)',
                                                                }}
                                                            >{p === 'off' ? 'OFF' : p === 'random' ? 'RND' : `${p}B`}</button>
                                                        ))}
                                                    </div>
                                                    {config.sliceRotationBeatPattern && (
                                                        <div className="mt-2">
                                                            <div className="flex justify-between text-[10px] text-white/40 mb-1"><span>Rotation range</span><span className="text-[#FF8C00] font-mono">±{config.sliceRotationRange ?? 45}°</span></div>
                                                            <input type="range" min="5" max="180" step="5"
                                                                value={config.sliceRotationRange ?? 45}
                                                                onChange={e => setConfig(prev => ({ ...prev, sliceRotationRange: parseInt(e.target.value) }))}
                                                                className="pj-range pj-range--dense w-full"
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* Concert Stage Lighting */}
                                    <div data-part hidden={tool !== 'Stage'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-4">
                                        <div className="flex justify-between items-center">
                                            <span className="text-xs font-medium text-[#FF8C00]">Concert Stage Lighting</span>
                                            <input
                                                type="checkbox"
                                                checked={config.enableBeams}
                                                onChange={e => setConfig(prev => ({ ...prev, enableBeams: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>

                                        {config.enableBeams && (
                                            <>
                                                {/* Fixture count */}
                                                <div>
                                                    <div className="flex justify-between text-[10px] text-white/50 mb-1.5">
                                                        <span>Fixtures</span>
                                                        <span className="text-[#FF8C00] font-mono">{config.beamCount ?? 3}</span>
                                                    </div>
                                                    <div className="flex gap-1">
                                                        {[1, 2, 3, 4, 5, 6].map(n => (
                                                            <button key={n}
                                                                onClick={() => setConfig(prev => ({ ...prev, beamCount: n }))}
                                                                className="flex-1 py-1.5 rounded text-[9px] font-black transition-all"
                                                                style={{
                                                                    background: (config.beamCount ?? 3) === n ? 'rgba(139,92,246,0.3)' : 'rgba(255,255,255,0.04)',
                                                                    border: (config.beamCount ?? 3) === n ? '1px solid rgba(139,92,246,0.6)' : '1px solid rgba(255,255,255,0.08)',
                                                                    color: (config.beamCount ?? 3) === n ? '#c084fc' : 'rgba(255,255,255,0.3)',
                                                                }}
                                                            >{n}</button>
                                                        ))}
                                                    </div>
                                                </div>

                                                {/* Intensity */}
                                                <div>
                                                    <div className="flex justify-between text-[10px] text-white/50 mb-1">
                                                        <span>Intensity</span>
                                                        <span className="text-[#FF8C00] font-mono">{config.lightingIntensity?.toFixed(1)}</span>
                                                    </div>
                                                    <input type="range" min="0" max="2" step="0.05"
                                                        value={config.lightingIntensity}
                                                        onChange={e => setConfig(prev => ({ ...prev, lightingIntensity: parseFloat(e.target.value) }))}
                                                        className="pj-range pj-range--dense w-full"
                                                    />
                                                </div>

                                                {/* Beat strobe */}
                                                <div className="flex justify-between items-center text-xs">
                                                    <span className="text-white/60">Strobe on Beat</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={config.beamStrobeOnBeat ?? false}
                                                        onChange={e => setConfig(prev => ({ ...prev, beamStrobeOnBeat: e.target.checked }))}
                                                        className="w-4 h-4 accent-purple-500 cursor-pointer"
                                                    />
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* 3D Depth Mode */}
                                    <div data-part hidden={tool !== 'Shapes'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-4">
                                        <div className="flex justify-between items-center">
                                            <span className="text-xs font-medium text-cyan-400">3D Depth Mode</span>
                                            <input
                                                type="checkbox"
                                                checked={config.enable3dDepth ?? false}
                                                onChange={e => setConfig(prev => ({ ...prev, enable3dDepth: e.target.checked }))}
                                                className="w-4 h-4 accent-cyan-500 cursor-pointer"
                                            />
                                        </div>

                                        {config.enable3dDepth && (
                                            <>
                                                <p className="text-[9px] text-white/30 leading-relaxed">
                                                    Separates layers into depth planes. Mouse drives camera parallax. Background recedes, overlays push forward.
                                                </p>

                                                {/* Parallax intensity */}
                                                <div>
                                                    <div className="flex justify-between text-[10px] text-white/50 mb-1">
                                                        <span>Parallax Depth</span>
                                                        <span className="text-cyan-400 font-mono">{Math.round((config.depthParallaxIntensity ?? 0.4) * 100)}%</span>
                                                    </div>
                                                    <input type="range" min="0" max="1" step="0.05"
                                                        value={config.depthParallaxIntensity ?? 0.4}
                                                        onChange={e => setConfig(prev => ({ ...prev, depthParallaxIntensity: parseFloat(e.target.value) }))}
                                                        className="pj-range pj-range--dense pj-range--signal w-full"
                                                    />
                                                </div>

                                                {/* Camera fly-through */}
                                                <div className="flex justify-between items-center text-xs">
                                                    <span className="text-white/60">Camera Fly-Through</span>
                                                    <input
                                                        type="checkbox"
                                                        checked={config.cameraFlyThrough ?? true}
                                                        onChange={e => setConfig(prev => ({ ...prev, cameraFlyThrough: e.target.checked }))}
                                                        className="w-4 h-4 accent-cyan-500 cursor-pointer"
                                                    />
                                                </div>

                                                {config.cameraFlyThrough && (
                                                    <div>
                                                        <div className="flex justify-between text-[10px] text-white/50 mb-1">
                                                            <span>Drift Speed</span>
                                                            <span className="text-cyan-400 font-mono">{config.cameraFlySpeed?.toFixed(1) ?? '1.0'}×</span>
                                                        </div>
                                                        <input type="range" min="0.1" max="3" step="0.1"
                                                            value={config.cameraFlySpeed ?? 1.0}
                                                            onChange={e => setConfig(prev => ({ ...prev, cameraFlySpeed: parseFloat(e.target.value) }))}
                                                            className="pj-range pj-range--dense pj-range--signal w-full"
                                                        />
                                                    </div>
                                                )}

                                                {/* Auto-segmentation */}
                                                <div className="border-t border-white/5 pt-3 space-y-2">
                                                    <div className="flex justify-between items-center text-xs">
                                                        <span className="text-white/60">Auto Segmentation</span>
                                                        <input
                                                            type="checkbox"
                                                            checked={config.enableSegmentation ?? false}
                                                            onChange={e => setConfig(prev => ({ ...prev, enableSegmentation: e.target.checked }))}
                                                            className="w-4 h-4 accent-cyan-500 cursor-pointer"
                                                        />
                                                    </div>
                                                    {config.enableSegmentation && (
                                                        <p className="text-[8px] text-white/30 leading-relaxed">
                                                            Loads MediaPipe (~6MB) to extract subjects from background. Falls back to luminance-based separation for non-person content.
                                                        </p>
                                                    )}
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* Bass shake */}
                                    <div data-part hidden={tool !== 'Stage'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-4">
                                        <span className="text-xs font-medium text-[#FF8C00] block">Camera Shake</span>
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-white/60">Enable Bass Camera Shake</span>
                                            <input
                                                type="checkbox"
                                                checked={config.enableBassShake}
                                                onChange={e => setConfig(prev => ({ ...prev, enableBassShake: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>

                                        {config.enableBassShake && (
                                            <div>
                                                <div className="flex justify-between text-xs text-white/60 mb-1">
                                                    <span>Bass Shock Intensity</span>
                                                    <span className="font-mono text-[#FF8C00]">{config.bassShakeIntensity}</span>
                                                </div>
                                                <input
                                                    type="range"
                                                    min="0.1"
                                                    max="3.0"
                                                    step="0.1"
                                                    value={config.bassShakeIntensity}
                                                    onChange={e => setConfig(prev => ({ ...prev, bassShakeIntensity: parseFloat(e.target.value) }))}
                                                    className="pj-range pj-range--dense w-full"
                                                />
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {(['Words'] as Tool[]).includes(tool) && (
<div className="px-parts">
                                    {/* Text Overlay — full style gallery */}
                                    <div data-part hidden={tool !== 'Words'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-4">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-[#FF8C00] font-medium">Graphic Text Overlays</span>
                                            <input
                                                type="checkbox"
                                                checked={config.enableText}
                                                onChange={e => setConfig(prev => ({ ...prev, enableText: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>

                                        {config.enableText && (
                                            <div className="space-y-4">
                                                {/* Content + Size */}
                                                <div className="space-y-2">
                                                    <input
                                                        type="text"
                                                        value={config.textContent}
                                                        onChange={e => setConfig(prev => ({ ...prev, textContent: e.target.value }))}
                                                        placeholder="Display text…"
                                                        className="w-full bg-black/50 border border-white/10 rounded-lg p-2 text-white text-xs outline-none focus:border-purple-500"
                                                    />
                                                    <div className="flex items-center gap-2">
                                                        <span className="text-[10px] text-white/40 shrink-0">Size</span>
                                                        <input
                                                            type="range" min="40" max="240" step="4"
                                                            value={config.textSize}
                                                            onChange={e => setConfig(prev => ({ ...prev, textSize: parseInt(e.target.value) }))}
                                                            className="pj-range pj-range--dense flex-1"
                                                        />
                                                        <span className="text-[10px] font-mono text-[#FF8C00] w-10 text-right">{config.textSize}px</span>
                                                    </div>
                                                </div>

                                                {/* ── Style Presets ── */}
                                                <div>
                                                    <p className="text-[10px] text-white/40 uppercase tracking-widest mb-2">Style Presets</p>
                                                    <div className="grid grid-cols-5 gap-1">
                                                        {[
                                                            { label: 'Clean', patch: { textFont: 'Inter', textGradient: false, textColor: '#FFFFFF', textOutline: false } },
                                                            { label: 'Neon', patch: { textFont: 'Orbitron', textGradient: false, textColor: '#00FFFF', textOutline: false } },
                                                            { label: 'Fire', patch: { textFont: 'Anton', textGradient: true, textGradientColors: ['#FFE060', '#FF2400'], textGradientAngle: 90 } },
                                                            { label: 'Ice', patch: { textFont: 'Rajdhani', textGradient: true, textGradientColors: ['#FFFFFF', '#00CCFF'], textGradientAngle: 270 } },
                                                            { label: 'Gold', patch: { textFont: 'Bebas Neue', textGradient: true, textGradientColors: ['#FFD700', '#B8860B'], textGradientAngle: 90 } },
                                                            { label: 'Chrome', patch: { textFont: 'Exo 2', textGradient: true, textGradientColors: ['#E8E8E8', '#888888'], textGradientAngle: 90 } },
                                                            { label: 'Retro', patch: { textFont: 'VT323', textGradient: false, textColor: '#FF6B35', textOutline: false } },
                                                            { label: 'Mono', patch: { textFont: 'Share Tech Mono', textGradient: false, textColor: '#00FF41', textOutline: false } },
                                                            { label: 'Rainbow', patch: { textFont: 'Bebas Neue', textGradient: true, textGradientColors: ['#FF00CC', '#00CCFF'], textGradientAngle: 0 } },
                                                            { label: 'Ghost', patch: { textFont: 'Inter', textGradient: false, textColor: '#FFFFFF', textOutline: true } },
                                                        ].map(({ label, patch }) => (
                                                            <button
                                                                key={label}
                                                                onClick={() => setConfig(prev => ({ ...prev, ...patch }))}
                                                                className="h-7 text-[9px] font-black uppercase tracking-wide rounded-lg bg-white/5 border border-white/10 hover:bg-[#FF8C00]/20 hover:border-purple-500/50 text-white/60 hover:text-white transition-all"
                                                            >
                                                                {label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>

                                                {/* ── Font Gallery ── */}
                                                <div>
                                                    <p className="text-[10px] text-white/40 uppercase tracking-widest mb-2">Font</p>
                                                    <div className="grid grid-cols-4 gap-1">
                                                        {TEXT_FONTS.map(f => (
                                                            <button
                                                                key={f.name}
                                                                onClick={() => setConfig(prev => ({ ...prev, textFont: f.name }))}
                                                                style={{ fontFamily: f.name }}
                                                                className={`h-8 text-[11px] font-bold rounded-lg border transition-all truncate px-1 ${
                                                                    (config.textFont || 'Inter') === f.name
                                                                        ? 'bg-purple-600/40 border-purple-500/60 text-white'
                                                                        : 'bg-white/5 border-white/10 text-white/60 hover:bg-white/10 hover:text-white'
                                                                }`}
                                                            >
                                                                {f.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>

                                                {/* ── Color / Gradient ── */}
                                                <div>
                                                    <div className="flex items-center justify-between mb-2">
                                                        <p className="text-[10px] text-white/40 uppercase tracking-widest">Fill</p>
                                                        <button
                                                            onClick={() => setConfig(prev => ({ ...prev, textGradient: !prev.textGradient }))}
                                                            className={`text-[9px] font-black uppercase px-2 py-0.5 rounded transition-all ${config.textGradient ? 'bg-purple-600/40 text-purple-300' : 'bg-white/10 text-white/50 hover:bg-white/20'}`}
                                                        >
                                                            {config.textGradient ? 'Gradient' : 'Solid'}
                                                        </button>
                                                    </div>
                                                    {!config.textGradient ? (
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                type="color"
                                                                value={config.textColor}
                                                                onChange={e => setConfig(prev => ({ ...prev, textColor: e.target.value }))}
                                                                className="w-10 h-8 rounded cursor-pointer border border-white/10 bg-black/30"
                                                            />
                                                            <span className="text-[10px] font-mono text-white/40">{config.textColor}</span>
                                                            <div className="flex items-center gap-2 ml-auto">
                                                                <label className="flex items-center gap-1.5 text-[10px] text-white/50 cursor-pointer">
                                                                    <input type="checkbox" checked={config.textOutline} onChange={e => setConfig(prev => ({ ...prev, textOutline: e.target.checked }))} className="accent-purple-500" />
                                                                    Outline
                                                                </label>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="space-y-2">
                                                            <div className="flex gap-2">
                                                                <input
                                                                    type="color"
                                                                    value={config.textGradientColors?.[0] || '#FF00CC'}
                                                                    onChange={e => setConfig(prev => ({ ...prev, textGradientColors: [e.target.value, prev.textGradientColors?.[1] || '#00CCFF'] }))}
                                                                    className="flex-1 h-8 rounded cursor-pointer border border-white/10"
                                                                />
                                                                <input
                                                                    type="color"
                                                                    value={config.textGradientColors?.[1] || '#00CCFF'}
                                                                    onChange={e => setConfig(prev => ({ ...prev, textGradientColors: [prev.textGradientColors?.[0] || '#FF00CC', e.target.value] }))}
                                                                    className="flex-1 h-8 rounded cursor-pointer border border-white/10"
                                                                />
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-[10px] text-white/40 shrink-0">Angle</span>
                                                                <input
                                                                    type="range" min="0" max="360" step="15"
                                                                    value={config.textGradientAngle ?? 0}
                                                                    onChange={e => setConfig(prev => ({ ...prev, textGradientAngle: parseInt(e.target.value) }))}
                                                                    className="pj-range pj-range--dense flex-1"
                                                                />
                                                                <span className="text-[10px] font-mono text-[#FF8C00] w-8 text-right">{config.textGradientAngle ?? 0}°</span>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* ── Audio Reactors ── */}
                                                <div>
                                                    <p className="text-[10px] text-white/40 uppercase tracking-widest mb-2">Audio Reactors</p>
                                                    <div className="space-y-2">
                                                        {/* Vowel reactor */}
                                                        <div className={`p-2 rounded-lg border transition-all ${config.textVowelReactor ? 'bg-purple-900/20 border-purple-500/30' : 'bg-white/[0.03] border-white/8'}`}>
                                                            <div className="flex items-center justify-between mb-1.5">
                                                                <label className="flex items-center gap-2 text-[10px] text-white/60 cursor-pointer">
                                                                    <input type="checkbox" checked={!!config.textVowelReactor} onChange={e => setConfig(prev => ({ ...prev, textVowelReactor: e.target.checked }))} className="accent-purple-500" />
                                                                    <span className={config.textVowelReactor ? 'text-purple-300' : ''}>Vowel Reactor</span>
                                                                    <span className="text-[8px] text-white/25">mid-freq</span>
                                                                </label>
                                                            </div>
                                                            {config.textVowelReactor && (
                                                                <div className="flex gap-1 flex-wrap">
                                                                    {(['scale', 'glow', 'color', 'float'] as const).map(ef => (
                                                                        <button key={ef} onClick={() => setConfig(prev => ({ ...prev, textVowelEffect: ef }))}
                                                                            className={`text-[8px] uppercase font-black px-2 py-0.5 rounded transition-all ${config.textVowelEffect === ef ? 'bg-purple-600/50 text-white' : 'bg-white/5 text-white/40 hover:bg-white/10'}`}>
                                                                            {ef}
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                        {/* Consonant reactor */}
                                                        <div className={`p-2 rounded-lg border transition-all ${config.textConsonantReactor ? 'bg-pink-900/20 border-pink-500/30' : 'bg-white/[0.03] border-white/8'}`}>
                                                            <div className="flex items-center justify-between mb-1.5">
                                                                <label className="flex items-center gap-2 text-[10px] text-white/60 cursor-pointer">
                                                                    <input type="checkbox" checked={!!config.textConsonantReactor} onChange={e => setConfig(prev => ({ ...prev, textConsonantReactor: e.target.checked }))} className="accent-pink-500" />
                                                                    <span className={config.textConsonantReactor ? 'text-pink-300' : ''}>Consonant Reactor</span>
                                                                    <span className="text-[8px] text-white/25">high-freq</span>
                                                                </label>
                                                            </div>
                                                            {config.textConsonantReactor && (
                                                                <div className="flex gap-1 flex-wrap">
                                                                    {(['shake', 'blur', 'scatter', 'glitch'] as const).map(ef => (
                                                                        <button key={ef} onClick={() => setConfig(prev => ({ ...prev, textConsonantEffect: ef }))}
                                                                            className={`text-[8px] uppercase font-black px-2 py-0.5 rounded transition-all ${config.textConsonantEffect === ef ? 'bg-pink-600/50 text-white' : 'bg-white/5 text-white/40 hover:bg-white/10'}`}>
                                                                            {ef}
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </div>
                                                        {/* Reactor intensity */}
                                                        {(config.textVowelReactor || config.textConsonantReactor) && (
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-[10px] text-white/40 shrink-0">Intensity</span>
                                                                <input type="range" min="0.1" max="3" step="0.1"
                                                                    value={config.textReactorIntensity ?? 1}
                                                                    onChange={e => setConfig(prev => ({ ...prev, textReactorIntensity: parseFloat(e.target.value) }))}
                                                                    className="pj-range pj-range--dense flex-1" />
                                                                <span className="text-[10px] font-mono text-[#FF8C00] w-6 text-right">{(config.textReactorIntensity ?? 1).toFixed(1)}×</span>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>

                                                {/* ── Physics ── */}
                                                <div>
                                                    <p className="text-[10px] text-white/40 uppercase tracking-widest mb-2">Physics</p>
                                                    <div className="grid grid-cols-3 gap-1 mb-2">
                                                        {(['none', 'float', 'wave', 'bounce', 'scatter', 'elastic'] as const).map(ph => (
                                                            <button key={ph} onClick={() => setConfig(prev => ({ ...prev, textPhysics: ph }))}
                                                                className={`h-7 text-[9px] font-black uppercase rounded-lg border transition-all ${
                                                                    (config.textPhysics || 'none') === ph
                                                                        ? 'bg-cyan-600/40 border-cyan-500/50 text-cyan-300'
                                                                        : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10'
                                                                }`}>
                                                                {ph}
                                                            </button>
                                                        ))}
                                                    </div>
                                                    {(config.textPhysics && config.textPhysics !== 'none') && (
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] text-white/40 shrink-0">Force</span>
                                                            <input type="range" min="0.1" max="3" step="0.1"
                                                                value={config.textPhysicsIntensity ?? 1}
                                                                onChange={e => setConfig(prev => ({ ...prev, textPhysicsIntensity: parseFloat(e.target.value) }))}
                                                                className="pj-range pj-range--dense pj-range--signal flex-1" />
                                                            <span className="text-[10px] font-mono text-cyan-400 w-6 text-right">{(config.textPhysicsIntensity ?? 1).toFixed(1)}×</span>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* ── Shatter ── */}
                                                <div className="flex items-center justify-between">
                                                    <label className="flex items-center gap-2 text-[10px] text-white/50 cursor-pointer">
                                                        <input type="checkbox" checked={config.textShatter} onChange={e => setConfig(prev => ({ ...prev, textShatter: e.target.checked }))} className="accent-purple-500" />
                                                        Shatter on Beat
                                                    </label>
                                                    {config.textShatter && (
                                                        <input type="range" min="0.1" max="3" step="0.1"
                                                            value={config.textShatterIntensity}
                                                            onChange={e => setConfig(prev => ({ ...prev, textShatterIntensity: parseFloat(e.target.value) }))}
                                                            className="pj-range pj-range--dense w-20" />
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Sync Lyrics & Captions */}
                                    <div data-part hidden={tool !== 'Words'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-4">
                                        <div className="flex justify-between items-center text-xs">
                                            <span className="text-[#FF8C00] font-medium">Lyrics on screen</span>
                                            <input 
                                                type="checkbox" 
                                                checked={config.enableCaptions}
                                                onChange={e => setConfig(prev => ({ ...prev, enableCaptions: e.target.checked }))}
                                                className="w-4 h-4 accent-purple-500 cursor-pointer"
                                            />
                                        </div>
                                        
                                        {config.enableCaptions && (
                                            <>
                                                <div>
                                                    <label className="text-xs text-white/60 block mb-1" htmlFor="px-lyrics">Lyrics. Add times to follow the song, like [00:12] First line</label>
                                                    <textarea
                                                        id="px-lyrics" rows={5}
                                                        value={config.captionsText}
                                                        onChange={e => { const t = e.target.value; setConfig(prev => ({ ...prev, captionsText: t, captionsSyncMode: /\[\d+:\d+/.test(t) ? 'lrc' : 'beat' })); }}
                                                        className="w-full bg-black/50 border border-white/10 rounded-lg p-2 text-white text-xs outline-none focus:border-purple-500"
                                                    />
                                                </div>

                                                {/* Streaming Gemini REAL-TIME Lyrics */}
                                                <div className="pt-2 border-t border-white/15 space-y-2">
                                                    <div className="flex justify-between items-center">
                                                        <span className="text-xs font-semibold text-white/80 flex items-center gap-1.5">
                                                            <Wand2 className="w-3.5 h-3.5 text-[#FF8C00]" />
                                                            Write the lyrics by listening
                                                        </span>
                                                        <span className={`w-2.5 h-2.5 rounded-full ${isLiveLyricsActive ? 'bg-green-500 animate-pulse' : 'bg-white/20'}`} />
                                                    </div>
                                                    <p className="text-[10px] text-white/40">Listens to the song that is playing and writes the words as they are sung.</p>
                                                    
                                                    <button
                                                        onClick={() => setConfig(prev => ({ ...prev, enableLiveCaptions: !prev.enableLiveCaptions }))}
                                                        className={`w-full py-1.5 rounded-lg border text-xs font-medium transition-all ${config.enableLiveCaptions ? 'bg-purple-600 border-purple-500 hover:bg-purple-500 text-white shadow-md' : 'bg-white/5 border-white/10 text-white/60 hover:text-white'}`}
                                                    >
                                                        {config.enableLiveCaptions ? 'Stop listening' : 'Start listening'}
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            )}

                            {tool === 'Controllers' && (
                                <MidiController 
                                    config={config}
                                    setConfig={setConfig}
                                    audioContextRef={audioContextRef}
                                    analyserRef={analyserRef}
                                    audioElRef={audioElRef}
                                    sourceRef={sourceRef}
                                />
                            )}

                            {(['Show', 'Media'] as Tool[]).includes(tool) && (
<div className="px-parts">
                                    {/* AI Generate — present but NOT active yet (coming soon) */}
                                    <div data-part hidden={tool !== 'Media'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-3 opacity-70">
                                        <span className="text-xs font-semibold text-[#FF8C00] flex items-center gap-1.5">
                                            <Video className="w-4 h-4 text-[#FF8C00]" />
                                            AI Generate
                                            <span className="ml-1 px-1.5 py-0.5 rounded-md bg-white/10 text-[8px] font-black uppercase tracking-widest text-white/50">Soon</span>
                                        </span>
                                        <p className="text-[10.5px] text-white/50">Type a prompt to generate an image, or upload an image + prompt to generate a video — then drag the result straight into the clip launcher or download it. <span className="text-white/35">Not active yet.</span></p>

                                        <div>
                                            <label className="text-[11px] text-white/50 block mb-1">Starting Reference Image</label>
                                            <input 
                                                type="file" 
                                                accept="image/*" 
                                                onChange={handleRefImageUpload}
                                                className="w-full text-xs text-white/50 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-white/10 file:text-white hover:file:bg-white/20"
                                            />
                                            {aiRefImage && (
                                                <div className="mt-2 text-xs text-green-400 font-mono">✓ Base64 reference frame ready!</div>
                                            )}
                                        </div>

                                        <div>
                                            <label className="text-[11px] text-white/50 block mb-1">Visual Video Prompt Description</label>
                                            <input 
                                                type="text" 
                                                placeholder="e.g., retro futuristic driving neon grids..."
                                                value={aiVideoPrompt}
                                                onChange={e => setAiVideoPrompt(e.target.value)}
                                                className="w-full bg-black/60 border border-white/10 rounded-lg p-2 text-white text-xs outline-none focus:border-purple-500"
                                            />
                                        </div>

                                        <button
                                            onClick={handleGenerateVideo}
                                            disabled
                                            title="Coming soon — AI generation isn't active yet"
                                            className="w-full py-2 bg-[#FF8C00]/30 text-white/70 rounded-lg text-xs font-medium flex justify-center items-center gap-1.5 cursor-not-allowed"
                                        >
                                            {isGeneratingVideo ? (
                                                <>
                                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                    Generating video loop (~1 min)...
                                                </>
                                            ) : (
                                                <>
                                                    <Wand2 className="w-3.5 h-3.5" />
                                                    Synthesize Background Loop
                                                </>
                                            )}
                                        </button>
                                    </div>

                                    {/* Upload Ambient Backdrop Media assets - Layer 1 */}
                                    <div data-part hidden={tool !== 'Media'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-3">
                                        <div className="flex justify-between items-center">
                                            <span className="text-xs font-semibold text-[#FF8C00] flex items-center gap-1.5">
                                                <Image className="w-4 h-4 text-[#FF8C00]" />
                                                Layer 1 Backdrop Library
                                            </span>
                                            <span className="text-[10px] text-white/40">{bgMedia1.length} Items</span>
                                        </div>
                                        <p className="text-[10.5px] text-white/50">Base backgrounds (Unsplash pictures & MP4 videos).</p>
                                        
                                        <div className="flex gap-2">
                                            <label className="flex-1 cursor-pointer">
                                                <input 
                                                    type="file" 
                                                    accept="image/*,video/mp4" 
                                                    onChange={e => handleBgUpload(e, 1)}
                                                    className="hidden"
                                                />
                                                <div className="bg-white/10 hover:bg-white/15 border border-white/10 rounded-lg p-2 text-xs font-medium text-center transition-all">
                                                    + Add To Layer 1
                                                </div>
                                            </label>
                                            
                                            {bgMedia1.length > 0 && (
                                                <button
                                                    onClick={() => setBgMedia1([])}
                                                    className="p-2 border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 rounded-lg text-red-400 text-xs transition-all"
                                                    title="Clear active layer 1 backgrounds"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            )}
                                        </div>

                                        <div className="space-y-1 max-h-32 overflow-y-auto scrollbar-thin">
                                            {bgMedia1.map((item, index) => (
                                                <div key={item.id} className="flex justify-between items-center text-[10.5px] bg-black/30 border border-white/5 p-2 rounded-lg">
                                                    <span className="truncate max-w-[150px] font-mono whitespace-nowrap text-white/60">
                                                        {item.type.toUpperCase()}: {item.id.includes('default') ? item.id : item.id.substring(0, 10)}
                                                    </span>
                                                    <button 
                                                        onClick={() => setBgMedia1(prev => prev.filter(m => m.id !== item.id))}
                                                        className="text-red-400 hover:text-red-500 p-0.5"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Upload Ambient Backdrop Media assets - Blend Overlay */}
                                    <div data-part hidden={tool !== 'Media'} className="p-3 bg-white/5 rounded-xl border border-white/5 space-y-3">
                                        <div className="flex justify-between items-center">
                                            <span className="text-xs font-semibold text-pink-400 flex items-center gap-1.5">
                                                <Layers2 className="w-4 h-4 text-pink-400" />
                                                Blend Overlay Library
                                            </span>
                                            <span className="text-[10px] text-white/40">{bgMedia2.length} Items</span>
                                        </div>
                                        <p className="text-[10.5px] text-white/50">Blend overlays (Bokehs, particles or lighting effects).</p>

                                        <div className="flex gap-2">
                                            <label className="flex-1 cursor-pointer">
                                                <input
                                                    type="file"
                                                    accept="image/*,video/mp4"
                                                    onChange={e => handleBgUpload(e, 2)}
                                                    className="hidden"
                                                />
                                                <div className="bg-white/10 hover:bg-white/15 border border-white/10 rounded-lg p-2 text-xs font-medium text-center transition-all">
                                                    + Add Blend Overlay
                                                </div>
                                            </label>
                                            
                                            {bgMedia2.length > 0 && (
                                                <button
                                                    onClick={() => setBgMedia2([])}
                                                    className="p-2 border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 rounded-lg text-red-400 text-xs transition-all"
                                                    title="Clear blend overlay library"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            )}
                                        </div>

                                        <div className="space-y-1 max-h-32 overflow-y-auto scrollbar-thin">
                                            {bgMedia2.map((item, index) => (
                                                <div key={item.id} className="flex justify-between items-center text-[10.5px] bg-black/30 border border-white/5 p-2 rounded-lg">
                                                    <span className="truncate max-w-[150px] font-mono whitespace-nowrap text-white/60">
                                                        {item.type.toUpperCase()}: {item.id.includes('default') ? item.id : item.id.substring(0, 10)}
                                                    </span>
                                                    <button 
                                                        onClick={() => setBgMedia2(prev => prev.filter(m => m.id !== item.id))}
                                                        className="text-red-400 hover:text-red-500 p-0.5"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}

                </div>
                {tool === 'Looks' && <LookWall pv={lookId(edit)} live={lookId(airLook)} milkThumbs={milkdropThumbnails} onPick={pickLook} onGo={goLook} scroller={pageRef} />}
            </section>}
        </main>
        </div></div>

        {uiHidden && !(isRecording && recordFull) && <button className="px-b px-back" onClick={() => setUiHidden(false)}><Eye size={16} />Show the controls</button>}
        
        {libraryOpen && <div className="px-library"><button className="px-b" onClick={() => setLibraryOpen(false)}>Close the library</button>
            <UniversalLibraryPanel accent="#00DAF3" side="left" storageKey="pixels.ullib.geo.v1" accepts={['shader', 'gen']} onImport={() => { setLibraryOpen(false); setPixMode('perform'); setTool('Looks'); }}
                onUse={it => { const p = it.preview; if (p.mode === 'shader' && p.shaderSrc) applySource({ kind: 'shader', src: p.shaderSrc }); else if (p.mode === 'gen' && p.genMode) applySource({ kind: 'generator', mode: p.genMode as VisualizerMode }); }} /></div>}
            {/* Cloud Projects Modal */}
            <AnimatePresence>
                {showCloudProjects && (
                    <motion.div
                        key="cloud-projects-backdrop"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[400] flex items-center justify-center"
                        style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(8px)' }}
                        onClick={() => setShowCloudProjects(false)}
                    >
                        <motion.div
                            initial={{ scale: 0.9, opacity: 0, y: 20 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.9, opacity: 0, y: 20 }}
                            className="w-[480px] max-w-[92vw] max-h-[70vh] flex flex-col rounded-2xl overflow-hidden border border-white/10 shadow-2xl"
                            style={{ background: 'rgba(6,6,18,0.98)', backdropFilter: 'blur(32px)' }}
                            onClick={e => e.stopPropagation()}
                        >
                            {/* Header */}
                            <div className="flex items-center justify-between px-5 py-4 border-b border-white/08" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                                <div>
                                    <p className="text-[11px] font-black uppercase tracking-widest text-white/80">My Cloud Projects</p>
                                    <p className="text-[9px] text-white/30 mt-0.5">Saved to your Plajah profile · {auth.currentUser?.displayName || auth.currentUser?.email || 'You'}</p>
                                </div>
                                <button onClick={() => setShowCloudProjects(false)} className="w-7 h-7 flex items-center justify-center rounded-lg text-white/30 hover:text-white hover:bg-white/10 transition-all">
                                    <X className="w-4 h-4" />
                                </button>
                            </div>

                            {/* Content */}
                            <div className="flex-1 overflow-y-auto p-3 space-y-1.5 scrollbar-none">
                                {cloudProjectsLoading ? (
                                    <div className="flex items-center justify-center py-12">
                                        <Loader2 className="w-5 h-5 text-[#FF8C00] animate-spin" />
                                        <span className="text-[10px] text-white/40 ml-2">Loading projects…</span>
                                    </div>
                                ) : cloudProjects.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-12 text-white/25">
                                        <FolderOpen className="w-8 h-8 mb-2" />
                                        <p className="text-[10px] font-black uppercase tracking-widest">No cloud projects yet</p>
                                        <p className="text-[9px] mt-1">Save a project to see it here</p>
                                    </div>
                                ) : cloudProjects.map(p => (
                                    <div key={p.id}
                                        className="flex items-center gap-3 p-3 rounded-xl border border-white/06 hover:border-white/15 hover:bg-white/04 transition-all group cursor-pointer"
                                        onClick={() => handleLoadCloudProject(p.id)}
                                    >
                                        {/* Thumbnail */}
                                        <div className="w-14 h-10 rounded-lg overflow-hidden shrink-0 bg-black/40">
                                            {p.thumbnail
                                                ? <img src={p.thumbnail} className="w-full h-full object-cover" alt="" />
                                                : <div className="w-full h-full flex items-center justify-center"><Sparkles className="w-4 h-4 text-[#FF8C00]/50" /></div>
                                            }
                                        </div>
                                        {/* Info */}
                                        <div className="flex-1 min-w-0">
                                            <p className="text-[11px] font-black text-white truncate">{p.projectName}</p>
                                            <p className="text-[8px] text-white/35 mt-0.5">
                                                {p.mode && <span className="uppercase tracking-widest mr-1.5">{p.mode}</span>}
                                                {p.savedAt && new Date(p.savedAt).toLocaleDateString()}
                                            </p>
                                        </div>
                                        {/* Delete */}
                                        <button
                                            onClick={e => { e.stopPropagation(); handleDeleteCloudProject(p.id); }}
                                            className="w-6 h-6 flex items-center justify-center rounded text-white/20 hover:text-red-400 hover:bg-red-500/10 opacity-0 group-hover:opacity-100 transition-all shrink-0"
                                        >
                                            <Trash2 className="w-3 h-3" />
                                        </button>
                                    </div>
                                ))}
                            </div>

                            {/* Footer */}
                            <div className="px-4 py-3 border-t border-white/06" style={{ borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                                <label className="flex items-center gap-2 text-[9px] text-white/30 hover:text-white/60 cursor-pointer transition-colors">
                                    <FolderOpen className="w-3.5 h-3.5" />
                                    Load from local .plajah file instead
                                    <input type="file" accept=".plajah" onChange={e => { handleLoadProject(e); setShowCloudProjects(false); }} className="hidden" />
                                </label>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>


            {/* ─── Recording Save Modal ──────────────────────────────────────────── */}
            <AnimatePresence>
                {showWatchFolderDeck && (
                    <PixelsWatchFolderLoopDeck
                        onClose={() => setShowWatchFolderDeck(false)}
                        bgMedia1={bgMedia1}
                        setBgMedia1={setBgMedia1}
                    />
                )}
                {showRenderPanel && (
                    <TimelineMode layers={liveLayers} config={config} analyser={analyserRef.current}
                        sessionAudioUrl={audioBlobUrlRef.current} sessionAudioName={audioFileName}
                        onClose={() => setShowRenderPanel(false)} />
                )}
                {showSaveModal && recordedBlob && (
                    <motion.div key="save-modal" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="px-ask" role="dialog" aria-label="Your recording"
                        onClick={e => { if (e.target === e.currentTarget) handleDismissSaveModal(); }}>
                        <div className="px-panel">
                            <h2>Your recording is ready</h2>
                            <p className="px-quiet">{recordedBlob.type.includes('mp4') ? 'MP4' : 'WebM'} video, {(recordedBlob.size / 1024 / 1024).toFixed(1)} MB</p>
                            <button className="px-b white" onClick={handleDownloadRecording}><Download size={17} />Download</button>
                            {auth.currentUser && <button className="px-b" onClick={handleSendToReello} disabled={reelloSending || reelloSuccess}>
                                {reelloSending ? <Loader2 size={17} className="animate-spin" /> : <Send size={17} />}
                                {reelloSuccess ? 'On Reello, in your Plajah Pixels playlist' : reelloSending ? `Sending to Reello${reelloProgress ? ` ${Math.round(reelloProgress)}%` : ''}` : 'Publish on Reello'}</button>}
                            <button className="px-b" onClick={handleDismissSaveModal}>{reelloSuccess ? 'Done' : 'Discard recording'}</button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>


        {/* Live collaboration + version history for the open Pixels project */}
        {pixelsProject.doc && !uiHidden && (
            <CollabDock<PixelsProjectDoc>
                co={pixelsProject.co}
                kind={PIXELS_COEDIT_KIND}
                title={pixelsProject.title}
                doc={pixelsProject.doc}
                localId={pixelsProject.projectId}
                serialize={(d) => JSON.stringify(d)}
                restoreSolo={(json) => pixelsProject.restoreJson(json)}
                top={50}
                pill="none"
                open={collabOpen}
                onOpenChange={setCollabOpen}
            />
        )}

        {/* LED Wall Mapping, Samsung SSSP MDC & Digital Signage Studio Modal */}
        {isLedWallModalOpen && (
            <AmboLedWallCanvas
                isOpen={isLedWallModalOpen}
                onClose={() => setIsLedWallModalOpen(false)}
            />
        )}

        </div>
        </InspectorProvider>
    );
};

export default App;
