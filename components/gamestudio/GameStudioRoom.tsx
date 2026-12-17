// Game Studio room (docs/game-studio-unified-plan.md Phases 0–1): the World room over a Game Project.
// Left: the level outline (markers and placed props), the Props palette, or the Story (Story Intelligence). Centre: the game's own World
// view in an iframe (Edit) or the game itself (Play). Right: inspector, look, history and versions.
// Every change goes through services/gamestudio/ops (undo/redo, Aria-ready).
//
// Saves on this device at once and to the creative cloud (kind "game", with version history) when signed in.

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeftRight, Copy, Cpu, Crosshair, Globe2, HardDrive, Spline, Maximize2, MapPin, Library as LibraryIcon, Download, Gamepad2, History as HistoryIcon, Move, Pencil, Play, Redo2, RotateCw, Sparkles, Trash2, Undo2, Upload, X } from 'lucide-react';
import { applyOp, describeOp, History, markerLabel, OpError, type Op } from '../../services/gamestudio/ops';
import { AriaVibeDirector, type VibeTurnResult } from '../../services/gamestudio/ariaVibeDirector';
import { createDesktopLlmVibeAdapter } from '../../services/gamestudio/desktopLlmVibeAdapter';
import { StudioCoBuildClient, type CoBuildSnapshot } from '../../services/gamestudio/coBuildClient';
import { fetchCommunityMap } from '../../services/gamestudio/communityMapsClient';
import { findVibeStarter, VIBE_ARENA_STARTERS } from '../../services/gamestudio/vibeStarters';
import { VibeSoundtrackEngine } from '../../services/gamestudio/vibeSoundtrackBridge';
import { VibeVoiceBridge } from '../../services/gamestudio/vibeVoiceBridge';
import { CommunityMapsDrawer } from './CommunityMapsDrawer';
import { DesktopUltraToggle } from './DesktopUltraToggle';
import { GamePackagesDrawer } from './GamePackagesDrawer';
import { VibeModeOverlay } from './VibeModeOverlay';
import { effectiveLook, effectiveMarkers, effectiveZones, ownsKind, type GameLevel, type GameProject, type Instance, type LevelDefaults, type Marker, type MarkerKind, type ParamValue, type Vec3, type Zone } from '../../services/gamestudio/schema';
import { validateProject } from '../../services/gamestudio/validate';
import { isGameMessage, newProjectFor, RUNTIMES, withRuntimeLevels, runtimeLevel, runtimeUrl, STUDIO_SOURCE, takeOverOp, type BehaviorHudSnapshot, type StudioToGame } from '../../services/gamestudio/runtime';
import { coerceParam, KITS, newInstance, prefabById, resolvedParams, type ParamSpec, type PrefabDef } from '../../services/gamestudio/prefabs';
import { allLevels, goalSentence } from '../../services/gamestudio/story/schema';
import { placeModules, storyNames } from '../../services/gamestudio/story/build';
import { ruleNames } from '../../services/gamestudio/rulePlayer';
import { lexiconProject } from '../../services/gamestudio/projects/lexicon';
import { BEAT_COLOR, RulesPanel, StoryPanel } from './StoryPanel';
import { AriaAssetPanel } from './AriaAssetPanel';
import { STUDIO_ROOMS, type StudioRoomId } from '../../services/gamestudio/rooms';
import { StudioRoomDoor } from './StudioRoomDoor';
import { JobsDrawer } from './JobsDrawer';
import { LibraryDrawer } from './LibraryDrawer';
import { CharactersRoom } from './CharactersRoom';
import { PropsRoom } from './PropsRoom';
import { MotionRoom } from './MotionRoom';
import { LogicRoom } from './LogicRoom';
import type { PlayFrom } from '../../services/gamestudio/playFrom';
import { PATH_DEFAULTS, SURFACE_INFO, clampWidth, newPath, pathSummary, reversePath, surfaceOf } from '../../services/gamestudio/paths';
import { PATH_KINDS, PATH_SURFACES, type LevelPath, type PathKind } from '../../services/gamestudio/schema';
import { gradeSummary, levelGrades, pathGraded, roadClassOf, type GradedPath } from '../../services/gamestudio/grading';
import { ROAD_CLASSES, ROAD_CLASS_INFO, type RoadClass } from '../../services/civil/grade';
import { DEFAULT_SCULPT, SCULPT_INFO, SCULPT_TOOLS, clampSculpt, clearSculptOp, sculptOp, terrainSummary, type SculptTool } from '../../services/gamestudio/sculpt';
import { DEFAULT_BRUSH, MAX_STROKE, clampBrush, eraseOp, scatterOp, type ScatterBrush } from '../../services/gamestudio/scatter';
import { clampScale, isLibraryPrefab, libraryAssetId, libraryAssetsIn, libraryInstance, libraryName, libraryPrefab } from '../../services/gamestudio/libraryPieces';
import { assetBytes, listAssets } from '../../services/gamestudio/library/client';
import type { Asset } from '../../services/gamestudio/library/schema';

/** Sign-in token for Studio jobs (same lazy import StoryPanel uses, so hosts without auth still load). */
const studioToken = async (): Promise<string | null> => { try { return (await (await import('../../services/firebase')).auth.currentUser?.getIdToken()) ?? null; } catch { return null; } };

const CreativeSyncPill = React.lazy(() => import('../creative/CreativeCloudPanels').then(m => ({ default: m.CreativeSyncPill })));
const CreativeVersionHistory = React.lazy(() => import('../creative/CreativeCloudPanels').then(m => ({ default: m.CreativeVersionHistory })));

type Level = 'vibe' | 'simple' | 'pro';
export interface GameStudioRoomProps {
  level?: Level;
  onLevel?: (l: Level) => void;
  onClose?: () => void;
  /** Open this project instead of the last one on this device. */
  initialProject?: GameProject;
  /** Where the game pages are served (a dev server or lab). Default: the shipped build, or the game's dev server in dev. */
  runtimeOrigin?: string | Record<string, string>;
  /** Cloud autosave (default on; labs without sign-in can turn it off). */
  cloud?: boolean;
  /** Platform admin: sees the first-party starters. Everyone else gets only the user templates (Kith Kart). */
  admin?: boolean;
}

export const GAME_CLOUD_KIND = 'game';
const C = { bg: '#0d0c12', bar: '#0a0910', panel: '#15131d', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.88)', dim: 'rgba(255,255,255,.52)', accent: '#38bdf8', warn: '#fbbf24' };
const KIND_TITLE: Record<MarkerKind, string> = { spawn: 'Spawns', enemySpot: 'Enemy spots', controlPoint: 'Control points', pickup: 'Pickups', camera: 'Cameras' };
const KIND_DOT: Record<MarkerKind, string> = { spawn: '#38bdf8', enemySpot: '#ef4444', controlPoint: '#fbbf24', pickup: '#4ade80', camera: '#c084fc' };
const PROP_DOT = '#a78bfa';
const ZONE_DOT = '#4ade80';
const LAST_KEY = 'plajah.gamestudio.last';
const projKey = (id: string) => `plajah.gamestudio.project:${id}`;
type Send = (msg: StudioToGame extends infer M ? (M extends StudioToGame ? Omit<M, 'source'> : never) : never) => void;

/** Games a new project can start from: an empty project on a runtime, or a full starter project (first-party games, dogfood rule). */
/** `firstParty` starters stay locked to first-party development (admins only); users get only the Kith Kart template. */
const STARTERS: { id: string; name: string; firstParty?: boolean; make: () => GameProject }[] = [
  ...VIBE_ARENA_STARTERS.map(s => ({ id: s.id, name: `${s.name} (creator starter)`, make: s.make })),
  { id: 'rift-mp-arena', name: 'Rift Realm · Multiplayer Arena (blank)', make: () => newProjectFor('rift-mp-arena', 'My Rift Multiplayer Arena') },
  { id: 'kith-circuit', name: 'Kith Kart (blank course)', make: () => newProjectFor('kith-circuit', 'My Kith Kart course') },
  { id: 'rift-realm', name: 'Vesselbound (first-party arena shooter)', firstParty: true, make: () => newProjectFor('rift-realm') },
  { id: 'lexicon', name: 'Lexicon: The Unwriting (first-party adventure)', firstParty: true, make: () => ({ ...lexiconProject(), id: `game_${Date.now().toString(36)}` }) },
];

function loadLast(): GameProject | null {
  try {
    const id = localStorage.getItem(LAST_KEY);
    const raw = id && localStorage.getItem(projKey(id));
    if (!raw) return null;
    const p = JSON.parse(raw);
    return validateProject(p).ok ? p : null;
  } catch { return null; }
}

function useHistory(h: History) {
  return useSyncExternalStore(useCallback(fn => h.subscribe(fn), [h]), () => h.project);
}

export default function GameStudioRoom({ level = 'simple', onLevel, onClose, initialProject, runtimeOrigin, cloud = true, admin = false }: GameStudioRoomProps) {
  const starters = admin ? STARTERS : STARTERS.filter(s => !s.firstParty);
  const history = useMemo(() => new History(withRuntimeLevels(initialProject ?? loadLast() ?? newProjectFor('rift-realm'))), [initialProject]);
  const project = useHistory(history);
  const [levelId, setLevelId] = useState(project.startLevel);
  const [vibeMode, setVibeMode] = useState(level === 'vibe');
  const [mode, setMode] = useState<'edit' | 'play'>(level === 'vibe' ? 'play' : 'edit');
  const vibeDirector = useMemo(() => new AriaVibeDirector({ privateLlm: createDesktopLlmVibeAdapter() }), []);
  const [vibeBusy, setVibeBusy] = useState(false);
  const [vibeLast, setVibeLast] = useState<VibeTurnResult | null>(null);
  const [behaviorHud, setBehaviorHud] = useState<BehaviorHudSnapshot | null>(null);
  const [voiceActive, setVoiceActive] = useState(false);
  const voiceRef = useRef<VibeVoiceBridge | null>(null);
  const musicRef = useRef<VibeSoundtrackEngine | null>(null);
  const [musicActive, setMusicActive] = useState(false);
  const [musicLabel, setMusicLabel] = useState('Synthwave · 122 BPM');
  const lastPlayerPosRef = useRef<Vec3>([0, 0, 0]);
  const liveSeqRef = useRef(0);
  const coBuildRef = useRef<StudioCoBuildClient | null>(null);
  const [coBuild, setCoBuild] = useState<CoBuildSnapshot>({
    connected: false, connecting: false, matchId: '', code: '', role: 'host', seat: -1, seq: 0, players: [], voiceRoomId: '', lastError: null,
  });
  // "Play from here": a start picked in the World view (Studio-only; the project's spawns don't change)
  const [playFrom, setPlayFrom] = useState<PlayFrom | null>(null);
  const [pickingStart, setPickingStart] = useState(false);
  const [left, setLeft] = useState<'outline' | 'props' | 'aria'>('outline');
  // The Studio's rooms (services/gamestudio/rooms.ts). World stays mounted while you visit another room.
  const [room, setRoom] = useState<StudioRoomId>('world');
  // Studio jobs (Character Forge, rigging, cut-outs): admin console drawer.
  const [showJobs, setShowJobs] = useState(false);
  const [jobsRunning, setJobsRunning] = useState(0);
  const [showLibrary, setShowLibrary] = useState(false);
  const [showMaps, setShowMaps] = useState(false);
  const [showPackages, setShowPackages] = useState(false);
  const [frameReady, setFrameReady] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  const [tool, setTool] = useState<'move' | 'turn' | 'scale'>('move');
  // Pieces: place one at a time, scatter many with a brush, or rub pieces out
  const [placeMode, setPlaceMode] = useState<'one' | 'scatter' | 'erase'>('one');
  /** Drawing a new path of this kind in the view (click points). */
  const [pathTool, setPathTool] = useState<PathKind | null>(null);
  /** How each graded road came out, as the World view reports it. */
  const [graded, setGraded] = useState<Record<string, Pick<GradedPath, 'steepBefore' | 'steepAfter' | 'maxFill' | 'maxCut'>>>({});
  /** Sculpting the ground in the view with this tool (drag). */
  const [sculptTool, setSculptTool] = useState<SculptTool | null>(null);
  const [sculptSettings, setSculptSettings] = useState({ radius: DEFAULT_SCULPT.radius, strength: DEFAULT_SCULPT.strength });
  const sculptBrush = useMemo(() => sculptTool ? clampSculpt({ tool: sculptTool, ...sculptSettings }) : null, [sculptTool, sculptSettings]);
  const [brushSettings, setBrushSettings] = useState<ScatterBrush>(DEFAULT_BRUSH);
  const brush = useMemo(() => placeMode === 'one' ? null : clampBrush({ ...brushSettings, erase: placeMode === 'erase' }), [placeMode, brushSettings]);
  const [defaults, setDefaults] = useState<Record<string, LevelDefaults>>({});
  const [stats, setStats] = useState<{ frameMs: number; draws: number; triangles: number } | null>(null);
  const [playHooked, setPlayHooked] = useState<boolean | null>(null);
  /** Play: rules that fired, newest last, and how the level ended. `run` restarts the game page. */
  const [playLog, setPlayLog] = useState<string[]>([]);
  const [playEnd, setPlayEnd] = useState<{ result: 'won' | 'lost'; next?: string } | null>(null);
  const [run, setRun] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [showVersions, setShowVersions] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);

  const lvl: GameLevel = project.levels.find(l => l.id === levelId) ?? project.levels[0];
  const def = defaults[lvl.id] ?? null;
  const rt = RUNTIMES[project.runtime.game];
  const kit: PrefabDef[] = KITS[project.runtime.game] ?? [];
  const rl = rt && runtimeLevel(rt, lvl.module.id);
  const dev = !!(import.meta as any).env?.DEV;
  const src = rt && rl ? runtimeUrl(rt, mode === 'edit' ? 'studio' : 'play', rl, { dev, origin: typeof runtimeOrigin === 'string' ? runtimeOrigin : runtimeOrigin?.[rt.id] }) : '';
  const markers = effectiveMarkers(lvl, def);
  const selMarker = markers.find(m => m.id === selected) ?? null;
  const selInst = lvl.instances.find(i => i.id === selected) ?? null;
  const levelPaths = lvl.paths ?? [];
  const selPath = levelPaths.find(t => t.id === selected) ?? null;
  const goalZones = lvl.zones.filter(z => z.kind === 'trigger' && z.box);
  const selZone = goalZones.find(z => z.id === selected) ?? null;

  // save: this device at once, the cloud (with versions) when signed in
  useEffect(() => {
    const t = setTimeout(() => {
      const json = JSON.stringify(project);
      try { localStorage.setItem(projKey(project.id), json); localStorage.setItem(LAST_KEY, project.id); } catch { /* full or blocked */ }
      if (cloud) import('../../services/creativeCloud/cloudStore').then(m => m.scheduleCreativeSync({ kind: GAME_CLOUD_KIND, localId: project.id, title: project.name, json })).catch(() => { /* no cloud here: the device copy stands */ });
    }, 400);
    return () => clearTimeout(t);
  }, [project, cloud]);

  const send: Send = useCallback((msg) => {
    frame.current?.contentWindow?.postMessage({ source: STUDIO_SOURCE, ...msg }, '*');
  }, []);
  // the running page always draws the project's copy of this level
  const names = useMemo(() => ruleNames(lvl.rules, storyNames(project.story ?? null, project)), [lvl, project]);
  const fromHere = mode === 'play' && playFrom ? playFrom : undefined;
  useEffect(() => { send({ type: 'level', level: lvl, names, playFrom: fromHere }); }, [lvl, names, send, fromHere]);
  useEffect(() => { if (mode === 'edit') send({ type: 'pickStart', on: pickingStart }); }, [pickingStart, mode, send]);
  const startPlayFromHere = () => { setRoom('world'); setMode('edit'); setPickingStart(true); };
  useEffect(() => { setSculptTool(null); setPathTool(null); setPlaceMode('one'); setSelected(null); setArmed(null); setStats(null); setPlayHooked(null); setFrameReady(false); setPlayLog([]); setPlayEnd(null); }, [levelId, mode, run]);
  useEffect(() => { send({ type: 'arm', prefab: armed }); if (armed) { setPathTool(null); setSculptTool(null); } }, [armed, send]);
  useEffect(() => { send({ type: 'tool', tool }); }, [tool, send]);
  useEffect(() => { send({ type: 'brush', brush }); }, [brush, send]);
  useEffect(() => { send({ type: 'pathTool', kind: mode === 'edit' ? pathTool : null }); }, [pathTool, mode, send]);
  const drawPath = (k: PathKind) => { setRoom('world'); setPickingStart(false); setArmed(null); setPlaceMode('one'); setSculptTool(null); setPathTool(t => t === k ? null : k); };
  useEffect(() => { send({ type: 'sculpt', brush: mode === 'edit' ? sculptBrush : null }); }, [sculptBrush, mode, send]);
  const pickSculpt = (t: SculptTool) => { setRoom('world'); setPickingStart(false); setArmed(null); setPlaceMode('one'); setPathTool(null); setSculptTool(x => x === t ? null : t); };

  // Clean up adaptive Vibe soundtrack engine on unmount
  useEffect(() => {
    const engine = new VibeSoundtrackEngine();
    musicRef.current = engine;
    return () => {
      engine.dispose();
      musicRef.current = null;
    };
  }, []);

  // Steer adaptive soundtrack live whenever look.musicPrompt changes
  const musicPrompt = lvl.look.musicPrompt;
  useEffect(() => {
    if (!musicRef.current || !musicPrompt) return;
    const spec = musicRef.current.steer(musicPrompt);
    setMusicLabel(spec.label);
  }, [musicPrompt]);

  const apply = useCallback((op: Op, opts?: { remote?: boolean }) => {
    try {
      history.apply(op);
      setNotice(null);
      liveSeqRef.current += 1;
      send({ type: 'applyLiveOp', seq: liveSeqRef.current, op });
      if (!opts?.remote) coBuildRef.current?.broadcastOp(op);
      return true;
    } catch (e) { setNotice(e instanceof OpError ? e.message : String(e)); return false; }
  }, [history, send]);

  const undoLive = useCallback(() => {
    const last = history.entries[history.entries.length - 1];
    if (!last) return;
    if (history.undo()) {
      liveSeqRef.current += 1;
      send({ type: 'applyLiveOp', seq: liveSeqRef.current, op: last.inverse });
      coBuildRef.current?.broadcastOp(last.inverse);
    }
  }, [history, send]);

  // Live multiplayer co-build client (services/realtime 'studio-vibe')
  useEffect(() => {
    const client = new StudioCoBuildClient(
      { apiBase: '', getToken: studioToken },
      {
        onStateChange: setCoBuild,
        onNotice: (msg) => setNotice(msg),
        onPeerStates: (peers) => send({ type: 'peerStates', peers }),
        onSnapshot: (snapProject, ops) => {
          let cur = snapProject;
          for (const entry of ops) {
            try { cur = applyOp(cur, entry.op as Op).project; } catch { /* skip stale */ }
          }
          history.reset(cur);
          setLevelId(cur.startLevel);
          setNotice(`Synced live world "${cur.name}"`);
        },
        onRemoteOp: (op, entry) => {
          try {
            history.apply(op);
            liveSeqRef.current = Math.max(liveSeqRef.current + 1, entry.seq);
            send({ type: 'applyLiveOp', seq: entry.seq, op, authorName: entry.authorName });
          } catch { /* ignore conflicting op */ }
        },
      },
    );
    coBuildRef.current = client;
    // Auto-join if opened with ?vibeCode=XXXXXX, or auto-load a shared community map via ?mapId=...
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('vibeCode');
      const mapId = params.get('mapId');
      if (code) {
        setVibeMode(true);
        setMode('play');
        void client.joinByCode(code).catch((e: any) => setNotice(String(e?.message || e)));
      } else if (mapId) {
        setVibeMode(true);
        setMode('play');
        void fetchCommunityMap(mapId, studioToken)
          .then((full) => {
            if (full.project && validateProject(full.project).ok) {
              history.reset(full.project);
              setLevelId(full.project.startLevel);
              setNotice(`Loaded community map "${full.title}" by ${full.ownerName}`);
            }
          })
          .catch((e: any) => setNotice(String(e?.message || e)));
      }
    } catch { /* non-browser */ }
    return () => {
      client.disconnect();
      coBuildRef.current = null;
      void voiceRef.current?.leave();
    };
  }, [history, send]);

  useEffect(() => {
    voiceRef.current = new VibeVoiceBridge({
      apiBase: '',
      getToken: studioToken,
      onStateChange: (vs) => {
        setVoiceActive(vs.connected);
        if (vs.error) setNotice(vs.error);
      },
    });
    return () => { void voiceRef.current?.leave(); voiceRef.current = null; };
  }, []);

  const runVibePrompt = useCallback(async (promptText: string) => {
    setVibeBusy(true);
    try {
      const res = await vibeDirector.direct({
        prompt: promptText,
        project: history.project,
        levelId: lvl.id,
        anchorPos: lastPlayerPosRef.current,
        targetTier: 'medium',
      });
      setVibeLast(res);
      if (res.ok && res.op) apply(res.op);
      else if (res.errors?.length) setNotice(res.summary);
    } finally {
      setVibeBusy(false);
    }
  }, [apply, history, lvl.id, vibeDirector]);

  /** Edit a marker; the first edit to a marker the level placed takes its whole kind over (one undo step). */
  const editMarker = useCallback((m: Marker, patch: Partial<Marker>) => {
    const cur = history.project.levels.find(l => l.id === lvl.id)!;
    const take = takeOverOp(cur, def, m.kind);
    const upd: Op = { op: 'updateMarker', levelId: lvl.id, markerId: m.id, patch };
    if (!take) { apply(upd); return; }
    // the step reads like the edit itself ("Team A spawn in …: moved to …"), not like the take-over
    let text = `Edited ${markerLabel(m)} in ${lvl.name}`;
    try { text = describeOp(applyOp(history.project, take).project, upd); } catch { /* keep the fallback */ }
    apply({ op: 'batch', label: text, ops: [take, upd] });
  }, [apply, def, history, lvl.id, lvl.name]);

  const editInstance = useCallback((inst: Instance, patch: Partial<Pick<Instance, 'pos' | 'rot' | 'scale' | 'params'>>) => {
    apply({ op: 'putInstance', levelId: lvl.id, instance: { ...inst, ...patch } });
  }, [apply, lvl.id]);

  const takenIds = useCallback(() => {
    const l = history.project.levels.find(x => x.id === lvl.id)!;
    return [...l.markers.map(m => m.id), ...l.instances.map(i => i.id), ...(def?.markers ?? []).map(m => m.id)];
  }, [def, history, lvl.id]);

  const duplicate = useCallback((inst: Instance) => {
    if (isLibraryPrefab(inst.prefab)) {
      const copy: Instance = { ...libraryInstance(libraryAssetId(inst.prefab)!, String(inst.params?.name ?? 'piece'), [inst.pos[0] + 2, inst.pos[1], inst.pos[2] + 2], takenIds()), rot: [...inst.rot] as Instance['rot'], scale: [...inst.scale] as Instance['scale'] };
      if (apply({ op: 'putInstance', levelId: lvl.id, instance: copy })) setSelected(copy.id);
      return;
    }
    const d = prefabById(inst.prefab);
    if (!d) return;
    const copy: Instance = { ...newInstance(d, [inst.pos[0] + 2, inst.pos[1], inst.pos[2] + 2], inst.rot[1], takenIds()), params: { ...inst.params } };
    if (apply({ op: 'putInstance', levelId: lvl.id, instance: copy })) setSelected(copy.id);
  }, [apply, lvl.id, takenIds]);

  const remove = useCallback((id: string) => {
    const cur = history.project.levels.find(l => l.id === lvl.id)!;
    if (cur.instances.some(i => i.id === id)) { apply({ op: 'removeInstance', levelId: lvl.id, instanceId: id }); setSelected(null); return; }
    if ((cur.paths ?? []).some(t => t.id === id)) { apply({ op: 'removePath', levelId: lvl.id, pathId: id }); setSelected(null); return; }
    if (cur.zones.some(z => z.id === id)) { apply({ op: 'removeZone', levelId: lvl.id, zoneId: id }); setSelected(null); return; }
    const m = effectiveMarkers(cur, def).find(x => x.id === id);
    if (!m || m.kind === 'spawn') return; // a game always needs its spawns
    const take = takeOverOp(cur, def, m.kind);
    const del: Op = { op: 'removeMarker', levelId: lvl.id, markerId: id };
    apply(take ? { op: 'batch', label: `Removed ${markerLabel(m)} in ${lvl.name}`, ops: [take, del] } : del);
    setSelected(null);
  }, [apply, def, history, lvl.id, lvl.name]);

  // ── library pieces: models from the asset library, handed to the game page once each ──
  const [libProps, setLibProps] = useState<Asset[] | null>(null);
  const [libErr, setLibErr] = useState<string | null>(null);
  const sentAssets = useRef(new Set<string>());
  useEffect(() => { if (admin && left === 'props' && !libProps) listAssets(studioToken, { kind: 'prop' }).then(r => setLibProps(r.assets)).catch(e => { setLibProps([]); setLibErr(e.message); }); }, [admin, left, libProps]);
  const ensureAssets = useCallback(async (ids: string[]) => {
    for (const id of ids) {
      if (sentAssets.current.has(id)) continue;
      sentAssets.current.add(id);
      try {
        const glb = await assetBytes(studioToken, id);
        const name = libProps?.find(a => a.id === id)?.name ?? lvl.instances.find(i => libraryAssetId(i.prefab) === id)?.params?.name ?? 'Library piece';
        send({ type: 'asset', assetId: id, name: String(name), glb });
      } catch (e: any) { sentAssets.current.delete(id); setNotice(e.message); }
    }
  }, [libProps, lvl.instances, send]);
  useEffect(() => { if (frameReady) ensureAssets(libraryAssetsIn(lvl.instances)); }, [frameReady, lvl.instances, ensureAssets]);
  const armLibrary = async (a: Asset) => {
    if (armed === libraryPrefab(a.id)) { setArmed(null); return; }
    await ensureAssets([a.id]);
    setArmed(libraryPrefab(a.id));
  };

  // messages from the game page
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !isGameMessage(e.data)) return;
      const msg = e.data;
      if (msg.type === 'ready') {
        sentAssets.current.clear(); // a fresh page: send library models again
        setFrameReady(true);
        setDefaults(d => ({ ...d, [lvl.id]: msg.defaults }));
        if (mode === 'play') setPlayHooked(true);
        send({ type: 'level', level: lvl, names, playFrom: mode === 'play' && playFrom ? playFrom : undefined });
        if (mode === 'edit' && pickingStart) send({ type: 'pickStart', on: true });
        send({ type: 'arm', prefab: armed });
        send({ type: 'tool', tool });
        send({ type: 'brush', brush });
        send({ type: 'pathTool', kind: mode === 'edit' ? pathTool : null });
        send({ type: 'sculpt', brush: mode === 'edit' ? sculptBrush : null });
      } else if (msg.type === 'select') setSelected(msg.id);
      else if (msg.type === 'move') {
        const m = effectiveMarkers(lvl, def).find(x => x.id === msg.markerId);
        if (m) editMarker(m, { pos: msg.pos });
      } else if (msg.type === 'moveZone') {
        const z = lvl.zones.find(x => x.id === msg.zoneId);
        if (z?.box) apply({ op: 'putZone', levelId: lvl.id, zone: { ...z, box: { ...z.box, center: [msg.pos[0], msg.pos[1] + z.box.size[1] / 2, msg.pos[2]] } } });
      } else if (msg.type === 'placed') {
        const d = prefabById(msg.prefab);
        const libId = libraryAssetId(msg.prefab);
        if (!d && !libId) return;
        const inst = d ? newInstance(d, msg.pos, 0, takenIds()) : libraryInstance(libId!, libProps?.find(a => a.id === libId)?.name ?? 'Library piece', msg.pos, takenIds());
        if (apply({ op: 'putInstance', levelId: lvl.id, instance: inst })) { setSelected(inst.id); setArmed(null); setLeft('outline'); }
      } else if (msg.type === 'pathDrawn') {
        setPathTool(null);
        const cur = history.project.levels.find(l => l.id === lvl.id)!;
        const t = msg.points.length ? newPath(msg.kind, msg.points, [...takenIds(), ...(cur.paths ?? []).map(x => x.id)], msg.closed) : null;
        if (t && apply({ op: 'putPath', levelId: lvl.id, path: t })) setSelected(t.id);
      } else if (msg.type === 'pathEdit') {
        const t = (history.project.levels.find(l => l.id === lvl.id)!.paths ?? []).find(x => x.id === msg.pathId);
        if (t && msg.points.length >= 2) apply({ op: 'putPath', levelId: lvl.id, path: { ...t, points: msg.points, closed: t.closed && msg.points.length >= 3 } });
      } else if (msg.type === 'graded') {
        setGraded(msg.paths);
      } else if (msg.type === 'sculpted') {
        const op = sculptOp(history.project.levels.find(l => l.id === lvl.id)!, { set: msg.set, ground: msg.ground ?? {} }, msg.tool);
        if (op) apply(op);
      } else if (msg.type === 'scattered') {
        const cur = history.project.levels.find(l => l.id === lvl.id)!;
        const libId = libraryAssetId(msg.prefab);
        const name = libId ? String(libProps?.find(a => a.id === libId)?.name ?? cur.instances.find(i => i.prefab === msg.prefab)?.params?.name ?? 'Library piece') : undefined;
        const r = scatterOp(cur, msg.prefab, msg.points, takenIds(), name);
        if (!r) setNotice('This level holds as many pieces as it can. Rub some out to scatter more.');
        else if (apply(r.op) && r.added < msg.points.length) setNotice(`Scattered ${r.added} of ${msg.points.length}: the level is full.`);
      } else if (msg.type === 'erased') {
        const op = eraseOp(history.project.levels.find(l => l.id === lvl.id)!, msg.ids);
        if (op) apply(op);
      } else if (msg.type === 'transform') {
        const inst = lvl.instances.find(i => i.id === msg.instanceId);
        if (inst) editInstance(inst, { pos: msg.pos, rot: [inst.rot[0], msg.yaw, inst.rot[2]], ...(msg.scale !== undefined && isLibraryPrefab(inst.prefab) ? { scale: [clampScale(msg.scale), clampScale(msg.scale), clampScale(msg.scale)] as Instance['scale'] } : {}) });
      } else if (msg.type === 'playFrom') {
        setPickingStart(false);
        setPlayFrom({ pos: msg.pos, yaw: msg.yaw });
        setMode('play');
      } else if (msg.type === 'stats') setStats({ frameMs: msg.frameMs, draws: msg.draws, triangles: msg.triangles });
      else if (msg.type === 'rule') setPlayLog(l => [...l.slice(-5), msg.sentence]);
      else if (msg.type === 'levelEnd') setPlayEnd({ result: msg.result, next: msg.next });
      else if (msg.type === 'playerPose') {
        lastPlayerPosRef.current = msg.pos;
        coBuildRef.current?.sendAvatarState(msg.pos, msg.yaw, msg.action);
      } else if (msg.type === 'behaviorHud') {
        setBehaviorHud(msg.hud);
      }
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [apply, armed, brush, pathTool, sculptBrush, def, editInstance, editMarker, history, libProps, lvl, mode, names, pickingStart, playFrom, send, takenIds, tool]);

  // Play: a game build without the project hook never says ready; say so instead of pretending.
  useEffect(() => {
    if (mode !== 'play') return;
    const t = setTimeout(() => setPlayHooked(h => h ?? false), 8000);
    return () => clearTimeout(t);
  }, [mode, levelId]);

  // keys: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y undo/redo, P play/edit, W/E move/turn, Ctrl+D duplicate, Del delete, Esc cancel
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA' || t?.tagName === 'SELECT') return;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (ctrl && key === 'z') { e.preventDefault(); e.shiftKey ? history.redo() : undoLive(); }
      else if (ctrl && key === 'y') { e.preventDefault(); history.redo(); }
      else if (ctrl && key === 'd' && selInst) { e.preventDefault(); duplicate(selInst); }
      else if ((key === 'delete' || key === 'backspace') && selected) { e.preventDefault(); remove(selected); }
      else if (key === 'escape') { if (sculptTool) setSculptTool(null); else if (pathTool) setPathTool(null); else if (pickingStart) setPickingStart(false); else if (placeMode === 'erase') setPlaceMode('one'); else if (armed) setArmed(null); else setSelected(null); }
      else if (!ctrl && key === 'b') { setLeft('props'); setPlaceMode(m => m === 'scatter' ? 'one' : 'scatter'); }
      else if (!ctrl && key === 'x') { setLeft('props'); setPlaceMode(m => m === 'erase' ? 'one' : 'erase'); }
      else if (!ctrl && key === 'p' && e.shiftKey) startPlayFromHere();
      else if (!ctrl && key === 'p') { setPlayFrom(null); setMode(m => m === 'edit' ? 'play' : 'edit'); }
      else if (!ctrl && key === 'w') setTool('move');
      else if (!ctrl && key === 'e') setTool('turn');
      else if (!ctrl && key === 'r') setTool('scale');
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [armed, duplicate, history, pathTool, placeMode, remove, selInst, selected, sculptTool, undoLive]);

  const pick = (id: string | null) => { setSelected(id); if (id) send({ type: 'frame', id }); else send({ type: 'select', id: null }); };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${project.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'game'}.plajah-game.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const openProjectJson = (json: string, from: string) => {
    try {
      const p = JSON.parse(json);
      const v = validateProject(p);
      if (!v.ok) { setNotice(`Can't open ${from}: ${v.errors[0].path} ${v.errors[0].message}`); return; }
      history.reset(p); setLevelId(p.startLevel); setSelected(null);
      setNotice(v.warnings.length ? `Opened with ${v.warnings.length} warning(s): ${v.warnings[0].message}` : null);
    } catch (e) { setNotice(`Can't read ${from}: ${(e as Error).message}`); }
  };

  const pro = level === 'pro';
  const look = effectiveLook(lvl, def);
  const hazard = effectiveZones(lvl, def).find(z => z.kind === 'hazardBelow');
  const categories = useMemo(() => [...new Set(kit.map(p => p.category))], [kit]);
  // a level built from the story: which story level it plays, and whether its arena is a stand-in
  const storyLevel = project.story && lvl.id.startsWith('st-') ? allLevels(project.story).find(l => `st-${l.id}` === lvl.id) ?? null : null;
  const standIn = storyLevel && project.story ? placeModules(project.story, project.runtime.game).get(storyLevel.place)?.standIn : false;
  const openLevel = useCallback((id: string) => { if (history.project.levels.some(l => l.id === id)) setLevelId(id); }, [history]);
  const fresh = history.entries.length === 0 && !selected && !armed;
  const gameLevels = project.levels.filter(l => !l.id.startsWith('st-'));
  const storyLevels = project.levels.filter(l => l.id.startsWith('st-'));

  return <div className="fixed inset-0 flex flex-col" style={{ background: C.bg, color: C.text, fontFamily: 'Inter, system-ui, sans-serif' }} data-testid="game-studio">
    {/* top bar */}
    <div className="flex items-center gap-2 px-3 h-12 shrink-0" style={{ background: C.bar, borderBottom: `1px solid ${C.line}` }}>
      <Gamepad2 size={18} style={{ color: C.accent }}/>
      <input aria-label="Project name" value={project.name} onChange={e => { if (e.target.value.trim()) apply({ op: 'setProjectName', name: e.target.value }); }} className="bg-transparent text-[14px] font-bold outline-none w-[170px] px-1 rounded" data-testid="gs-name"/>
      <select aria-label="Start a new game from" value="" onChange={e => { const s = starters.find(x => x.id === e.target.value); if (!s) return; const p = withRuntimeLevels(s.make()); history.reset(p); setLevelId(p.startLevel); setSelected(null); setNotice(`New game from ${s.name}.`); }}
        className="h-8 px-2 rounded-lg text-[12px] outline-none" style={{ background: 'transparent', border: `1px solid ${C.line}`, color: C.dim }} data-testid="gs-starter">
        <option value="">Start from…</option>
        {starters.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {cloud && <div className="shrink-0 whitespace-nowrap"><Suspense fallback={null}><CreativeSyncPill kind={GAME_CLOUD_KIND} localId={project.id}/></Suspense></div>}
      {project.levels.length <= 5 ? <div className="flex gap-1 ml-2 min-w-0 overflow-x-auto" role="tablist" aria-label="Levels">
        {project.levels.map(l => <button key={l.id} role="tab" aria-selected={l.id === lvl.id} onClick={() => setLevelId(l.id)} className="h-8 px-3 rounded-lg text-[12.5px] font-semibold whitespace-nowrap" style={{ background: l.id === lvl.id ? 'rgba(56,189,248,.16)' : 'transparent', border: `1px solid ${l.id === lvl.id ? C.accent : C.line}` }} data-testid={`gs-level-${l.id}`}>{l.name}</button>)}
      </div> : <label className="ml-2 flex items-center gap-2 text-[11.5px] min-w-0" style={{ color: C.dim }}>Level
        <select value={lvl.id} onChange={e => setLevelId(e.target.value)} className="h-8 px-2 rounded-lg text-[12.5px] font-semibold outline-none max-w-[320px]" style={{ background: 'rgba(56,189,248,.12)', border: `1px solid ${C.accent}`, color: C.text }} data-testid="gs-level-picker">
          <optgroup label="Game levels">{gameLevels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>
          {storyLevels.length > 0 && <optgroup label="From the story">{storyLevels.map((l, i) => <option key={l.id} value={l.id}>{i + 1}. {l.name}</option>)}</optgroup>}
        </select>
        <span className="whitespace-nowrap">{project.levels.length} levels</span>
      </label>}
      <div className="flex-1"/>
      <IconBtn label="Undo (Ctrl+Z)" disabled={!history.canUndo} onClick={undoLive} testid="gs-undo"><Undo2 size={15}/></IconBtn>
      <IconBtn label="Redo (Ctrl+Shift+Z)" disabled={!history.canRedo} onClick={() => history.redo()} testid="gs-redo"><Redo2 size={15}/></IconBtn>
      <div className="flex rounded-lg overflow-hidden ml-1" style={{ border: `1px solid ${C.line}` }}>
        <button onClick={() => { setVibeMode(true); setRoom('world'); setMode('play'); }} className="h-8 px-3 flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ background: vibeMode ? 'rgba(56,189,248,.22)' : 'transparent', color: vibeMode ? '#e0f2fe' : undefined }} title="Live Vibe Mode: prompt Aria & invite friends while playing" data-testid="gs-mode-vibe"><Sparkles size={13}/>Vibe</button>
        <button onClick={() => { setVibeMode(false); setMode('edit'); }} className="h-8 px-3 flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ background: !vibeMode && mode === 'edit' ? 'rgba(255,255,255,.1)' : 'transparent', borderLeft: `1px solid ${C.line}` }} data-testid="gs-mode-edit"><Pencil size={13}/>Edit</button>
        <button onClick={() => { setVibeMode(false); setPlayFrom(null); setPickingStart(false); setMode('play'); setRoom('world'); }} className="h-8 px-3 flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ background: !vibeMode && mode === 'play' && !playFrom ? 'rgba(74,222,128,.18)' : 'transparent', borderLeft: `1px solid ${C.line}` }} title="Play from the level's start (P)" data-testid="gs-mode-play"><Play size={13}/>Play</button>
        <button onClick={() => { setVibeMode(false); startPlayFromHere(); }} className="h-8 px-3 flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ background: pickingStart ? 'rgba(56,189,248,.2)' : !vibeMode && mode === 'play' && playFrom ? 'rgba(74,222,128,.18)' : 'transparent', borderLeft: `1px solid ${C.line}` }} title="Play from here: click a spot in the view (Shift+P)" data-testid="gs-play-from-here"><MapPin size={13}/>From here</button>
      </div>
      {cloud && <IconBtn label="Versions" onClick={() => setShowVersions(v => !v)} testid="gs-versions"><HistoryIcon size={15}/></IconBtn>}
      <DesktopUltraToggle gameId={project.runtime.game} onNotice={setNotice}/>
      <button onClick={() => { setShowPackages(v => !v); setShowMaps(false); setShowJobs(false); setShowLibrary(false); }} aria-pressed={showPackages} title="Native HQ game packages & local storage manager" className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px] font-semibold" style={{ border: `1px solid ${showPackages ? C.accent : C.line}`, background: showPackages ? 'rgba(56,189,248,.14)' : 'transparent' }} data-testid="gs-packages-toggle"><HardDrive size={14}/>Packs</button>
      <button onClick={() => { setShowMaps(v => !v); setShowPackages(false); setShowJobs(false); setShowLibrary(false); }} aria-pressed={showMaps} title="Publish or browse player-created multiplayer maps" className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px] font-semibold" style={{ border: `1px solid ${showMaps ? C.accent : C.line}`, background: showMaps ? 'rgba(56,189,248,.14)' : 'transparent' }} data-testid="gs-maps-toggle"><Globe2 size={14}/>Maps</button>
      {admin && <button onClick={() => { setShowJobs(v => !v); setShowLibrary(false); }} aria-pressed={showJobs} title="Studio jobs: Character Forge, rigging, cut-outs" className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px] font-semibold" style={{ border: `1px solid ${showJobs ? C.accent : C.line}`, background: showJobs ? 'rgba(56,189,248,.14)' : 'transparent' }} data-testid="gs-jobs-toggle"><Cpu size={14}/>Jobs{jobsRunning > 0 && <span className="text-[10px] font-black px-1.5 rounded-full" style={{ background: C.accent, color: '#04121a' }}>{jobsRunning}</span>}</button>}
      {admin && <button onClick={() => { setShowLibrary(v => !v); setShowJobs(false); }} aria-pressed={showLibrary} title="Library: characters, props, motions and materials" className="h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-[12px] font-semibold" style={{ border: `1px solid ${showLibrary ? C.accent : C.line}`, background: showLibrary ? 'rgba(56,189,248,.14)' : 'transparent' }} data-testid="gs-library-toggle"><LibraryIcon size={14}/>Library</button>}
      {pro && <>
        <IconBtn label="Export project file" onClick={exportJson} testid="gs-export"><Download size={15}/></IconBtn>
        <IconBtn label="Open project file" onClick={() => fileIn.current?.click()} testid="gs-import"><Upload size={15}/></IconBtn>
        <input ref={fileIn} type="file" accept=".json,application/json" className="hidden" onChange={async e => { const f = e.target.files?.[0]; if (f) openProjectJson(await f.text(), f.name); e.target.value = ''; }}/>
      </>}
      {onLevel && <button onClick={() => onLevel(pro ? 'simple' : 'pro')} className="h-8 px-3 rounded-lg text-[12px] font-semibold ml-1" style={{ border: `1px solid ${C.line}` }} data-testid="gs-level-toggle">{pro ? 'Pro' : 'Simple'}</button>}
      {onClose && <IconBtn label="Close" onClick={onClose}><X size={15}/></IconBtn>}
    </div>

    {/* rooms */}
    <nav className="flex items-center gap-1 px-3 h-10 shrink-0 overflow-x-auto" style={{ background: C.bar, borderBottom: `1px solid ${C.line}`, scrollbarWidth: 'none' }} role="tablist" aria-label="Studio rooms" data-testid="gs-rooms">
      {STUDIO_ROOMS.map(r => { const on = r.id === room; return <button key={r.id} role="tab" aria-selected={on} onClick={() => setRoom(r.id)} className="h-7 px-3 rounded-full text-[12.5px] font-semibold whitespace-nowrap flex items-center gap-1.5" style={{ background: on ? 'rgba(56,189,248,.16)' : 'transparent', border: `1px solid ${on ? C.accent : 'transparent'}`, color: on ? '#fff' : r.status === 'planned' ? C.dim : C.text }} data-testid={`gs-room-${r.id}`}>
        {r.name}{r.status !== 'live' && <span className="text-[9px] font-extrabold uppercase tracking-wider px-1.5 rounded-full" style={{ background: r.status === 'building' ? 'rgba(251,191,36,.16)' : 'rgba(255,255,255,.07)', color: r.status === 'building' ? '#fcd34d' : C.dim }}>{r.status === 'building' ? 'building' : 'soon'}</span>}
      </button>; })}
    </nav>

    <div className="flex-1 min-h-0" style={{ display: room === 'world' ? 'flex' : 'none' }} data-testid="gs-room-world-pane">
      {/* outline / props palette */}
      {mode === 'edit' && <aside className="shrink-0 flex flex-col min-h-0" style={{ width: left === 'aria' ? 324 : 236, background: C.panel, borderRight: `1px solid ${C.line}` }}>
        <div className="flex p-2 gap-1" role="tablist">
          {(['outline', 'props', 'aria'] as const).map(t => <button key={t} role="tab" aria-selected={left === t} onClick={() => setLeft(t)} className="flex-1 h-7 rounded-md text-[12px] font-bold" style={{ background: left === t ? 'rgba(255,255,255,.1)' : 'transparent', color: t === 'aria' ? C.accent : undefined }} data-testid={`gs-tab-${t}`}>{t === 'outline' ? 'Level' : t === 'props' ? 'Pieces' : 'Aria'}</button>)}
        </div>
        {left === 'aria' ? <div className="flex-1 overflow-auto"><AriaAssetPanel levelId={lvl.id} apply={apply}/></div>
        : left === 'outline' ? <div className="flex-1 overflow-auto px-2 pb-2" data-testid="gs-outline">
          <div className="text-[11px] font-bold tracking-[.16em] uppercase px-1 pb-2" style={{ color: C.dim }}>{lvl.name}</div>
          {storyLevel && project.story && <div className="mx-1 mb-3 p-2 rounded-lg text-[11.5px] leading-snug" style={{ background: 'rgba(255,255,255,.03)', border: `1px solid ${C.line}` }} data-testid="gs-story-context">
            <span className="text-[10px] font-bold uppercase px-1.5 py-[1px] rounded mr-1" style={{ background: `${BEAT_COLOR[storyLevel.beat]}26`, color: BEAT_COLOR[storyLevel.beat] }}>{storyLevel.beat}</span>
            <span style={{ color: C.text }}>{goalSentence(storyLevel, project.story)}</span>
            {standIn && <div className="mt-1" style={{ color: C.warn }}>Stand-in arena: {project.story.places.find(p => p.id === storyLevel.place)?.name} is not built yet.</div>}
          </div>}
          {lvl.instances.length > 0 && <section className="mb-3">
            <div className="flex items-center gap-2 px-1 text-[12px] font-bold"><span className="w-2 h-2 rounded-full" style={{ background: PROP_DOT }}/>Props<span style={{ color: C.dim }}>{lvl.instances.length}</span></div>
            <ul className="mt-1">{lvl.instances.map(i => <li key={i.id}><RowBtn on={i.id === selected} onClick={() => pick(i.id)} testid={`gs-item-${i.id}`}>{prefabById(i.prefab)?.name ?? libraryName(i) ?? i.prefab}</RowBtn></li>)}</ul>
          </section>}
          {levelPaths.length > 0 && <section className="mb-3" data-testid="gs-paths">
            <div className="flex items-center gap-2 px-1 text-[12px] font-bold"><Spline size={12} style={{ color: C.accent }}/>Paths<span style={{ color: C.dim }}>{levelPaths.length}</span></div>
            <ul className="mt-1">{levelPaths.map(t => <li key={t.id}><RowBtn on={t.id === selected} onClick={() => pick(t.id)} testid={`gs-path-${t.id}`}>{t.name ?? PATH_DEFAULTS[t.kind].name}</RowBtn></li>)}</ul>
          </section>}
          {goalZones.length > 0 && <section className="mb-3">
            <div className="flex items-center gap-2 px-1 text-[12px] font-bold"><span className="w-2 h-2 rounded-sm" style={{ background: ZONE_DOT }}/>Goal areas<span style={{ color: C.dim }}>{goalZones.length}</span></div>
            <ul className="mt-1">{goalZones.map(z => <li key={z.id}><RowBtn on={z.id === selected} onClick={() => pick(z.id)} testid={`gs-zone-${z.id}`}>{z.name ?? z.id}</RowBtn></li>)}</ul>
          </section>}
          {(['spawn', 'controlPoint', 'enemySpot', 'pickup'] as MarkerKind[]).map(kind => {
            const list = markers.filter(m => m.kind === kind);
            if (!list.length) return null;
            const owned = ownsKind(lvl, kind);
            return <section key={kind} className="mb-3">
              <div className="flex items-center gap-2 px-1 text-[12px] font-bold">
                <span className="w-2 h-2 rounded-full" style={{ background: KIND_DOT[kind] }}/>{KIND_TITLE[kind]}<span style={{ color: C.dim }}>{list.length}</span>
                <span className="ml-auto text-[10.5px] font-semibold" style={{ color: owned ? C.accent : C.dim }} title={owned ? 'Edited in this project' : 'Placed by the level; edit one to take them over'}>{owned ? 'edited' : 'level'}</span>
              </div>
              {owned && pro && <button className="ml-1 mt-0.5 text-[10.5px] underline" style={{ color: C.dim }} onClick={() => apply({ op: 'setMarkersOfKind', levelId: lvl.id, kind, markers: [] })} data-testid={`gs-reset-${kind}`}>Use the level's own again</button>}
              <ul className="mt-1">{(list.length > 6 && !expanded[kind] && !list.slice(4).some(m => m.id === selected) ? list.slice(0, 4) : list).map(m => <li key={m.id}><RowBtn on={m.id === selected} onClick={() => pick(m.id)} testid={`gs-marker-${m.id}`}>{markerLabel(m)}</RowBtn></li>)}</ul>
              {list.length > 6 && <button className="ml-2 mt-0.5 text-[11px] underline" style={{ color: C.dim }} onClick={() => setExpanded(x => ({ ...x, [kind]: !x[kind] }))} data-testid={`gs-more-${kind}`}>{expanded[kind] ? 'Show fewer' : `Show all ${list.length}`}</button>}
            </section>;
          })}
          {hazard && <div className="px-1 text-[12px]" style={{ color: C.dim }}>Hazard floor at {hazard.y} m</div>}
        </div> : <div className="flex-1 overflow-auto px-2 pb-2" data-testid="gs-palette">
          <section className="mb-3" data-testid="gs-sculpt">
            <div className="text-[11px] font-bold tracking-[.14em] uppercase px-1 pb-1" style={{ color: C.dim }}>Sculpt ground</div>
            <div className="grid grid-cols-4 gap-1">{SCULPT_TOOLS.map(t => <button key={t} onClick={() => pickSculpt(t)} title={SCULPT_INFO[t].blurb} className="h-8 rounded-lg text-[12px] font-semibold" style={{ background: sculptTool === t ? 'rgba(74,222,128,.16)' : 'rgba(255,255,255,.03)', border: `1px solid ${sculptTool === t ? SCULPT_DOT[t] : C.line}` }} aria-pressed={sculptTool === t} data-testid={`gs-sculpt-${t}`}>{SCULPT_INFO[t].name}</button>)}</div>
            {sculptTool && <div className="mt-1 pb-1">
              <label className="block px-1 mt-1.5 text-[11.5px]" style={{ color: C.dim }}>
                <span className="flex justify-between"><span>Brush size</span><span style={{ color: C.text }}>{sculptSettings.radius} m</span></span>
                <input type="range" min={1} max={40} step={0.5} value={sculptSettings.radius} onChange={e => setSculptSettings(x => ({ ...x, radius: Number(e.target.value) }))} className="w-full" data-testid="gs-sculpt-radius"/>
              </label>
              <label className="block px-1 mt-1.5 text-[11.5px]" style={{ color: C.dim }}>
                <span className="flex justify-between"><span>Strength</span><span style={{ color: C.text }}>{Math.round(sculptSettings.strength * 100)}%</span></span>
                <input type="range" min={0.05} max={1} step={0.05} value={sculptSettings.strength} onChange={e => setSculptSettings(x => ({ ...x, strength: Number(e.target.value) }))} className="w-full" data-testid="gs-sculpt-strength"/>
              </label>
              <p className="px-1 pt-1 text-[11.5px] leading-snug" style={{ color: C.text }}>{SCULPT_INFO[sculptTool].blurb} Drag on the ground; hold still to keep going. Each stroke is one undo step.</p>
            </div>}
            <div className="flex items-center gap-2 px-1 pt-1 text-[11px]" style={{ color: C.dim }}>
              <span className="flex-1" data-testid="gs-sculpt-summary">{terrainSummary(lvl.terrain)}</span>
              {lvl.terrain && <button className="underline" onClick={() => { const op = clearSculptOp(lvl); if (op) apply(op); }} data-testid="gs-sculpt-clear">Clear</button>}
            </div>
          </section>
          <section className="mb-3" data-testid="gs-draw-path">
            <div className="text-[11px] font-bold tracking-[.14em] uppercase px-1 pb-1" style={{ color: C.dim }}>Draw a path</div>
            <div className="grid grid-cols-2 gap-1">{PATH_KINDS.map(k => <button key={k} onClick={() => drawPath(k)} title={PATH_DEFAULTS[k].blurb} className="h-8 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-1.5" style={{ background: pathTool === k ? 'rgba(56,189,248,.18)' : 'rgba(255,255,255,.03)', border: `1px solid ${pathTool === k ? C.accent : C.line}` }} data-testid={`gs-draw-${k}`}><span className="w-2.5 h-2.5 rounded-sm" style={{ background: `#${PATH_DEFAULTS[k].color.toString(16).padStart(6, '0')}` }}/>{PATH_DEFAULTS[k].name}</button>)}</div>
            {pathTool && <p className="px-1 pt-1.5 text-[11.5px] leading-snug" style={{ color: C.text }}>Click in the view to lay points. Click the first point to close a loop; double-click or Enter to finish.</p>}
            <label className="mt-2 px-1 flex items-start gap-2 text-[12px] cursor-pointer" title="Trails, roads and tracks get a designed grade the way a highway department builds them: never too steep, smoothed, and the ground built up under them with side slopes. The same rules as Plajah Motorsport Apex.">
              <input type="checkbox" className="mt-0.5" checked={levelGrades(lvl)} onChange={e => apply({ op: 'setGradeRoads', levelId: lvl.id, on: e.target.checked })} data-testid="gs-grade-roads"/>
              <span><span className="font-semibold">Grade roads to code</span><span className="block text-[11px] leading-snug" style={{ color: C.dim }}>{levelGrades(lvl) ? 'Max grades, smooth climbs, embankments. Rivers stay as drawn.' : 'Off: paths follow the ground as it is.'}</span></span>
            </label>
          </section>
          <BrushPanel mode={placeMode} setMode={setPlaceMode} brush={brushSettings} setBrush={b => setBrushSettings(clampBrush(b))} library={!!armed && isLibraryPrefab(armed)}/>
          <p className="px-1 pb-2 text-[12px] leading-snug" style={{ color: C.dim }} data-testid="gs-palette-hint">{placeMode === 'erase' ? `Drag over pieces in the view to rub them out${armed ? ' (only the picked kind)' : ''}. One undo puts a whole stroke back.` : placeMode === 'scatter' ? (armed ? 'Drag in the view to paint copies. Each stroke is one undo step.' : 'Pick a piece, then drag in the view to scatter it.') : armed ? 'Click in the view where it goes. Esc cancels.' : 'Pick a piece, then click in the view to place it.'}</p>
          {categories.map(cat => <section key={cat} className="mb-3">
            <div className="text-[11px] font-bold tracking-[.14em] uppercase px-1 pb-1" style={{ color: C.dim }}>{cat}</div>
            {kit.filter(p => p.category === cat).map(p => <button key={p.id} onClick={() => setArmed(a => a === p.id ? null : p.id)} className="w-full text-left p-2 mb-1 rounded-lg" style={{ background: armed === p.id ? 'rgba(167,139,250,.18)' : 'rgba(255,255,255,.03)', border: `1px solid ${armed === p.id ? PROP_DOT : C.line}` }} data-testid={`gs-prefab-${p.id}`}>
              <div className="text-[13px] font-semibold">{p.name}</div>
              <div className="text-[11.5px] leading-snug" style={{ color: C.dim }}>{p.blurb}</div>
            </button>)}
          </section>)}
          {admin && <section className="mb-3" data-testid="gs-palette-library">
            <div className="text-[11px] font-bold tracking-[.14em] uppercase px-1 pb-1" style={{ color: C.dim }}>From your library</div>
            {libErr && <p className="px-1 text-[11.5px]" style={{ color: C.warn }}>{libErr}</p>}
            {libProps && libProps.length === 0 && !libErr && <p className="px-1 text-[11.5px] leading-snug" style={{ color: C.dim }}>Props you make in the Props room show up here.</p>}
            {libProps?.map(a => <button key={a.id} onClick={() => armLibrary(a)} className="w-full text-left p-2 mb-1 rounded-lg" style={{ background: armed === libraryPrefab(a.id) ? 'rgba(167,139,250,.18)' : 'rgba(255,255,255,.03)', border: `1px solid ${armed === libraryPrefab(a.id) ? PROP_DOT : C.line}` }} data-testid={`gs-libpiece-${a.id}`}>
              <div className="text-[13px] font-semibold truncate">{a.name}</div>
              <div className="text-[11.5px] leading-snug" style={{ color: C.dim }}>{a.source.pipeline}{a.versions.length ? ` · v${a.versions[a.versions.length - 1].n}` : ''}</div>
            </button>)}
          </section>}
        </div>}
      </aside>}

      {/* viewport */}
      <main className="flex-1 relative min-w-0">
        {src ? <iframe key={`${src}#${run}`} ref={frame} src={src} title={mode === 'edit' ? 'World view' : 'Play'} className="absolute inset-0 w-full h-full" style={{ border: 0, background: '#04050a' }} allow="autoplay; fullscreen; gamepad" data-testid="gs-frame"/>
          : <div className="absolute inset-0 grid place-items-center" style={{ color: C.dim }}>No runtime for “{project.runtime.game}”.</div>}
        {mode === 'edit' && src && !frameReady && <div className="absolute inset-0 grid place-items-center pointer-events-none" style={{ background: 'rgba(4,5,10,.72)' }} data-testid="gs-loading">
          <div className="text-center px-6">
            <div className="mx-auto w-7 h-7 rounded-full border-2 animate-spin" style={{ borderColor: `${C.accent} transparent ${C.accent} ${C.accent}` }}/>
            <div className="mt-3 text-[13px] font-semibold">Building {rl?.name ?? lvl.name}…</div>
            <div className="mt-1 text-[12px]" style={{ color: C.dim }}>The first open takes a little while; after that it is quick.</div>
          </div>
        </div>}
        {mode === 'edit' && sculptTool && <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-2 rounded-lg text-[12.5px] flex items-center gap-2" style={{ background: 'rgba(8,25,38,.94)', border: `1px solid ${SCULPT_DOT[sculptTool]}` }} data-testid="gs-sculpting">Sculpting · {SCULPT_INFO[sculptTool].name}: drag on the ground.<button onClick={() => setSculptTool(null)} className="underline" style={{ color: C.dim }}>Done</button></div>}
        {mode === 'edit' && pathTool && <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-2 rounded-lg text-[12.5px] flex items-center gap-2" style={{ background: 'rgba(8,25,38,.94)', border: `1px solid ${C.accent}` }} data-testid="gs-drawing-path"><Spline size={13} style={{ color: C.accent }}/>Drawing a {PATH_DEFAULTS[pathTool].name.toLowerCase()}: click to lay points, double-click to finish.<button onClick={() => setPathTool(null)} className="underline" style={{ color: C.dim }}>Cancel</button></div>}
        {mode === 'edit' && pickingStart && <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-2 rounded-lg text-[12.5px] flex items-center gap-2" style={{ background: 'rgba(8,25,38,.94)', border: `1px solid ${C.accent}` }} data-testid="gs-picking-start"><MapPin size={13} style={{ color: C.accent }}/>Click where Play should start. You’ll face the way the camera looks.<button onClick={() => setPickingStart(false)} className="underline" style={{ color: C.dim }}>Cancel</button></div>}
        {mode === 'play' && playFrom && <div className="absolute top-3 right-3 px-3 py-1.5 rounded-lg text-[12px] flex items-center gap-2" style={{ background: 'rgba(10,9,16,.85)', border: `1px solid ${C.line}` }} data-testid="gs-from-here-chip"><MapPin size={12} style={{ color: C.accent }}/>Started from your spot<button onClick={() => { setPlayFrom(null); setRun(r => r + 1); }} className="underline" style={{ color: C.dim }}>Use the level’s start</button></div>}
        {mode === 'play' && playHooked === false && <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-2 rounded-lg text-[12.5px] max-w-[560px] text-center" style={{ background: 'rgba(20,16,8,.92)', border: `1px solid ${C.warn}`, color: '#fde68a' }} data-testid="gs-play-unhooked">
          This build of {rt?.name} doesn't read project edits yet, so Play shows the level's own layout. Your edits are saved and will apply once the game is hooked to the Studio.
        </div>}
        {mode === 'play' && playLog.length > 0 && !playEnd && <div className="absolute left-3 bottom-3 max-w-[420px] px-3 py-2 rounded-lg pointer-events-none" style={{ background: 'rgba(10,9,16,.82)', border: `1px solid ${C.line}` }} data-testid="gs-play-log">
          <div className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: C.dim }}>Rules that ran</div>
          <ul className="mt-1 space-y-0.5">{playLog.map((s, i) => <li key={i} className="text-[12px] leading-snug" style={{ opacity: i === playLog.length - 1 ? 1 : 0.6 }}>{s}</li>)}</ul>
        </div>}
        {mode === 'play' && playEnd && <div className="absolute inset-x-0 bottom-6 flex justify-center" data-testid="gs-play-end">
          <div className="px-4 py-3 rounded-xl flex items-center gap-3" style={{ background: 'rgba(10,9,16,.94)', border: `1px solid ${playEnd.result === 'won' ? '#4ade80' : '#ef4444'}` }}>
            <span className="text-[13px] font-semibold">{playEnd.result === 'won' ? 'Level won.' : 'Level lost.'}</span>
            <button onClick={() => setRun(r => r + 1)} className="h-8 px-3 rounded-lg text-[12.5px] font-semibold" style={{ border: `1px solid ${C.line}` }} data-testid="gs-play-again">Play again</button>
            {playEnd.next && project.levels.some(l => l.id === playEnd.next) && <button onClick={() => setLevelId(playEnd.next!)} className="h-8 px-3 rounded-lg text-[12.5px] font-semibold" style={{ background: 'rgba(74,222,128,.18)', border: '1px solid #4ade80' }} data-testid="gs-play-next">Play next: {project.levels.find(l => l.id === playEnd.next)!.name}</button>}
          </div>
        </div>}
        {stats && mode === 'edit' && pro && <div className="absolute right-2 top-2 px-2 py-1 rounded-md text-[11px] tabular-nums" style={{ background: 'rgba(10,9,16,.8)', border: `1px solid ${C.line}`, color: C.dim }} data-testid="gs-stats">{stats.frameMs.toFixed(1)} ms · {stats.draws} draws · {(stats.triangles / 1000).toFixed(0)}k tris</div>}
        {vibeMode && (
          <VibeModeOverlay
            busy={vibeBusy}
            canUndo={history.canUndo}
            lastResult={vibeLast}
            coBuild={coBuild}
            voiceActive={voiceActive}
            musicActive={musicActive}
            musicLabel={musicLabel}
            behaviorHud={behaviorHud}
            activeBehaviors={lvl.behaviors ?? []}
            onPrompt={runVibePrompt}
            onUndo={undoLive}
            onToggleMusic={() => {
              const engine = musicRef.current;
              if (!engine) return;
              if (!musicActive && lvl.look.musicPrompt) {
                setMusicLabel(engine.steer(lvl.look.musicPrompt).label);
              }
              setMusicActive(engine.setEnabled(!musicActive));
            }}
            onResetRound={() => send({ type: 'resetRound' })}
            onRemoveBehavior={(behaviorId) => apply({ op: 'removeBehavior', levelId: lvl.id, behaviorId })}
            onLoadStarter={(starterId) => {
              const def = findVibeStarter(starterId);
              if (!def) return;
              const nextProj = withRuntimeLevels(def.make());
              history.reset(nextProj);
              setLevelId(nextProj.startLevel);
              setBehaviorHud(null);
              setSelected(null);
              setNotice(`Loaded creator starter "${def.name}".`);
            }}
            onHostRoom={async () => {
              try {
                const { code } = await coBuildRef.current!.hostRoom(history.project);
                setNotice(`Live Co-Build room ready · Code ${code}`);
              } catch (e: any) {
                setNotice(String(e?.message || e));
              }
            }}
            onJoinCode={async (code) => {
              try {
                await coBuildRef.current!.joinByCode(code);
              } catch (e: any) {
                setNotice(String(e?.message || e));
              }
            }}
            onLeaveRoom={() => {
              coBuildRef.current?.disconnect();
              void voiceRef.current?.leave();
              setVoiceActive(false);
            }}
            onSetPeerRole={(seat, role) => coBuildRef.current?.setPeerRole(seat, role)}
            onToggleVoice={() => {
              if (voiceActive) {
                void voiceRef.current?.leave();
              } else if (coBuild.matchId) {
                void voiceRef.current?.join(coBuild.matchId).then(r => {
                  if (r.ok) setNotice('Plajah Game Voice connected for this co-build room.');
                });
              }
            }}
            onOpenRoom={(r) => { setVibeMode(false); setRoom(r); }}
            onOpenMaps={() => setShowMaps(true)}
            onExitVibe={() => { setVibeMode(false); setMode('edit'); }}
          />
        )}
        {notice && <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-2 rounded-lg text-[12.5px]" style={{ background: 'rgba(40,10,10,.92)', border: '1px solid #ef4444' }} role="alert">{notice}</div>}
      </main>

      {/* inspector + look + history + versions */}
      {mode === 'edit' && <aside className="w-[280px] shrink-0 overflow-auto p-3 space-y-4" style={{ background: C.panel, borderLeft: `1px solid ${C.line}` }} data-testid="gs-inspector">
        {showVersions && cloud && <section className="p-2 rounded-lg" style={{ border: `1px solid ${C.line}` }} data-testid="gs-versions-panel">
          <Suspense fallback={<p className="text-[12px]" style={{ color: C.dim }}>Loading versions…</p>}>
            <CreativeVersionHistory kind={GAME_CLOUD_KIND} localId={project.id} title={project.name} getCurrentJson={() => JSON.stringify(history.project)} onRestore={json => openProjectJson(json, 'that version')}/>
          </Suspense>
        </section>}

        {selPath ? <PathPanel t={selPath} pro={pro} levelOn={levelGrades(lvl)} graded={graded[selPath.id]} onChange={t => apply({ op: 'putPath', levelId: lvl.id, path: t })} onDelete={() => remove(selPath.id)} onFrame={() => send({ type: 'frame', id: selPath.id })}/>
          : selInst ? <PropPanel inst={selInst} pro={pro} tool={tool} onTool={setTool} onChange={patch => editInstance(selInst, patch)} onDuplicate={() => duplicate(selInst)} onDelete={() => remove(selInst.id)} onFrame={() => send({ type: 'frame', id: selInst.id })}/>
          : selZone ? <ZonePanel z={selZone} pro={pro} onChange={zone => apply({ op: 'putZone', levelId: lvl.id, zone })} onDelete={() => remove(selZone.id)} onFrame={() => send({ type: 'frame', id: selZone.id })}/>
          : selMarker ? <MarkerPanel m={selMarker} pro={pro} owned={ownsKind(lvl, selMarker.kind)} onChange={patch => editMarker(selMarker, patch)} onFrame={() => send({ type: 'frame', id: selMarker.id })} onDelete={() => remove(selMarker.id)}/>
          : fresh && !pro ? <section data-testid="gs-start">
            <h3 className="text-[14px] font-bold">Start here</h3>
            <p className="mt-1 text-[12px] leading-snug" style={{ color: C.dim }}>This is {lvl.name}, a level you can change. Try one:</p>
            {[
              { t: 'Add a wall or tower', d: 'Pick a piece, then click where it goes.', go: () => setLeft('props'), id: 'props' },
              { t: 'Move where a team starts', d: 'Select a spawn and drag it in the view.', go: () => { setLeft('outline'); const sp = markers.find(m => m.kind === 'spawn'); if (sp) pick(sp.id); }, id: 'spawn' },
              { t: 'Make a game from a story', d: 'Describe an idea; Story Intelligence lays out the levels.', go: () => setRoom('story'), id: 'story' },
            ].map(x => <button key={x.id} onClick={x.go} className="mt-2 w-full text-left p-2 rounded-lg" style={{ background: 'rgba(255,255,255,.03)', border: `1px solid ${C.line}` }} data-testid={`gs-start-${x.id}`}>
              <div className="text-[13px] font-semibold">{x.t}</div>
              <div className="text-[11.5px] leading-snug" style={{ color: C.dim }}>{x.d}</div>
            </button>)}
            <p className="mt-2 text-[11px]" style={{ color: C.dim }}>Everything can be undone (Ctrl+Z).</p>
          </section>
          : <p className="text-[12.5px]" style={{ color: C.dim }}>{pro ? 'Select a marker or prop in the outline or the view. W move, E turn, Ctrl+D duplicate, Del delete.' : 'Click something in the view to change it, or open Props to add walls, towers, stairs and cover. Everything you change can be undone.'}</p>}

        <section>
          <h3 className="text-[11px] font-bold tracking-[.16em] uppercase mb-2" style={{ color: C.dim }}>Look</h3>
          <Slider label="Brightness" min={0.3} max={2} step={0.01} value={look.exposure ?? 1} onChange={v => apply({ op: 'setLook', levelId: lvl.id, look: { exposure: v } })} testid="gs-exposure"/>
          {pro && <Slider label="View distance" unit=" m" min={60} max={1500} step={10} value={look.far ?? 300} onChange={v => apply({ op: 'setLook', levelId: lvl.id, look: { far: v } })} testid="gs-far"/>}
          {(lvl.look.exposure !== undefined || lvl.look.far !== undefined) && <button className="text-[11px] underline" style={{ color: C.dim }} onClick={() => apply({ op: 'setLook', levelId: lvl.id, look: { exposure: undefined, far: undefined } })}>Use the level's own look</button>}
        </section>

        <RulesPanel level={lvl} project={project} apply={apply} pro={pro}/>

        <section>
          <h3 className="text-[11px] font-bold tracking-[.16em] uppercase mb-2" style={{ color: C.dim }}>History</h3>
          {history.entries.length === 0 ? <p className="text-[12px]" style={{ color: C.dim }}>No changes yet.</p>
            : <ol className="space-y-1 text-[12px]" data-testid="gs-history">{history.entries.slice(pro ? -40 : -6).reverse().map((e, i) => <li key={history.entries.length - i} className="leading-snug" style={{ color: i === 0 ? C.text : C.dim }}>{e.label}</li>)}</ol>}
        </section>
      </aside>}
    </div>
    {room === 'story' && <div className="flex-1 min-h-0 overflow-auto" data-testid="gs-room-story-pane">
      <div className="max-w-[760px] mx-auto py-4"><StoryPanel project={project} apply={apply} onOpenLevel={id => { openLevel(id); setRoom('world'); }}/></div>
    </div>}
    {room === 'characters' && admin ? <CharactersRoom getToken={studioToken} level={level === 'pro' ? 'pro' : 'simple'}/>
      : room === 'props' && admin ? <PropsRoom getToken={studioToken} level={level === 'pro' ? 'pro' : 'simple'}/>
      : room === 'motion' && admin ? <MotionRoom getToken={studioToken} level={level === 'pro' ? 'pro' : 'simple'}/>
      : room === 'logic' ? <LogicRoom project={project} level={lvl} apply={apply} uiLevel={level === 'pro' ? 'pro' : 'simple'}/>
      : room !== 'world' && room !== 'story' && <StudioRoomDoor id={room} level={level === 'pro' ? 'pro' : 'simple'} onGo={setRoom}/>}
    {admin && showJobs && <JobsDrawer getToken={studioToken} onClose={() => setShowJobs(false)} onCount={setJobsRunning}/>}
    {admin && showLibrary && <LibraryDrawer getToken={studioToken} onClose={() => setShowLibrary(false)}/>}
    {showPackages && (
      <div className="fixed inset-y-12 right-0 z-30 shadow-2xl">
        <GamePackagesDrawer getToken={studioToken} onClose={() => setShowPackages(false)} onNotice={setNotice}/>
      </div>
    )}
    {showMaps && (
      <CommunityMapsDrawer
        project={project}
        getToken={studioToken}
        onClose={() => setShowMaps(false)}
        onStartCreatorArena={() => {
          const p = newProjectFor('rift-mp-arena', 'My Rift Multiplayer Arena');
          history.reset(p);
          setLevelId(p.startLevel);
          setSelected(null);
          setRoom('world');
          setVibeMode(true);
          setMode('play');
          setShowMaps(false);
          setNotice('Started a new player-created Rift Realm Multiplayer Arena.');
        }}
        onLoadProject={(loaded, opts) => {
          history.reset(loaded);
          setLevelId(loaded.startLevel);
          setSelected(null);
          setRoom('world');
          setVibeMode(true);
          setMode('play');
          setNotice(opts?.label ? `Loaded "${opts.label}"` : `Loaded "${loaded.name}"`);
          if (opts?.hostRoom && coBuildRef.current) {
            void coBuildRef.current.hostRoom(loaded).then(({ code }) => {
              setNotice(`Hosting "${loaded.name}" · Invite code ${code}`);
            }).catch((e: any) => setNotice(String(e?.message || e)));
          }
        }}
      />
    )}
  </div>;
}

/** Pieces palette: place one at a time, scatter with a brush (B), or rub out (X); the brush's size and spacing. */
const SCULPT_DOT: Record<SculptTool, string> = { raise: '#4ade80', lower: '#f97316', smooth: '#38bdf8', flatten: '#facc15' };

function BrushPanel({ mode, setMode, brush, setBrush, library }: { mode: 'one' | 'scatter' | 'erase'; setMode: (m: 'one' | 'scatter' | 'erase') => void; brush: ScatterBrush; setBrush: (b: ScatterBrush) => void; library: boolean }) {
  const modes = [['one', 'Place', 'Click to place one'], ['scatter', 'Scatter', 'Drag to paint many (B)'], ['erase', 'Erase', 'Drag to rub out (X)']] as const;
  const slider = (label: string, key: 'radius' | 'spacing', min: number, max: number, step: number) => <label className="block px-1 mt-1.5 text-[11.5px]" style={{ color: C.dim }}>
    <span className="flex justify-between"><span>{label}</span><span style={{ color: C.text }}>{brush[key]} m</span></span>
    <input type="range" min={min} max={max} step={step} value={brush[key]} onChange={e => setBrush({ ...brush, [key]: Number(e.target.value) })} className="w-full" data-testid={`gs-brush-${key}`}/>
  </label>;
  return <div className="mb-2" data-testid="gs-brush">
    <div className="flex rounded-lg overflow-hidden" style={{ border: `1px solid ${C.line}` }} role="radiogroup" aria-label="How pieces go in">
      {modes.map(([id, name, tip]) => <button key={id} role="radio" aria-checked={mode === id} title={tip} onClick={() => setMode(id)} className="flex-1 h-7 text-[12px] font-semibold" style={{ background: mode === id ? (id === 'erase' ? 'rgba(239,68,68,.2)' : 'rgba(56,189,248,.18)') : 'transparent' }} data-testid={`gs-place-${id}`}>{name}</button>)}
    </div>
    {mode !== 'one' && <div className="mt-1 pb-1">
      {slider('Brush size', 'radius', 1, 20, 0.5)}
      {mode === 'scatter' && <>
        {slider('Space between', 'spacing', 0.5, 10, 0.25)}
        <label className="flex items-center gap-2 px-1 mt-1.5 text-[11.5px]" style={{ color: C.dim }}><input type="checkbox" checked={brush.turn} onChange={e => setBrush({ ...brush, turn: e.target.checked })} data-testid="gs-brush-turn"/>Turn each one a random way</label>
        {library && <label className="block px-1 mt-1.5 text-[11.5px]" style={{ color: C.dim }}>
          <span className="flex justify-between"><span>Size varies</span><span style={{ color: C.text }}>{Math.round(brush.sizeMin * 100)}–{Math.round(brush.sizeMax * 100)}%</span></span>
          <input type="range" min={0} max={0.6} step={0.05} value={Math.round((brush.sizeMax - brush.sizeMin) * 50) / 100} onChange={e => { const v = Number(e.target.value); setBrush({ ...brush, sizeMin: Math.round((1 - v) * 100) / 100, sizeMax: Math.round((1 + v) * 100) / 100 }); }} className="w-full" data-testid="gs-brush-size"/>
        </label>}
        <p className="px-1 mt-1 text-[10.5px]" style={{ color: C.dim }}>Up to {MAX_STROKE} per stroke.</p>
      </>}
    </div>}
  </div>;
}

/** A model from the library placed in the level: move, turn and scale it with the handle or the sliders. */
function LibraryPiecePanel({ inst, pro, tool, onTool, onChange, onDuplicate, onDelete, onFrame }: { inst: Instance; pro: boolean; tool: 'move' | 'turn' | 'scale'; onTool: (t: 'move' | 'turn' | 'scale') => void; onChange: (p: Partial<Pick<Instance, 'pos' | 'rot' | 'scale' | 'params'>>) => void; onDuplicate: () => void; onDelete: () => void; onFrame: () => void }) {
  const setAxis = (i: number, v: number) => { const pos = [...inst.pos] as Instance['pos']; pos[i] = v; onChange({ pos }); };
  const s = inst.scale[0];
  return <section data-testid="gs-libpiece-panel">
    <div className="flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-full" style={{ background: PROP_DOT }}/>
      <h3 className="text-[14px] font-bold flex-1 truncate">{libraryName(inst)}</h3>
      <IconBtn label="Show in view" onClick={onFrame}><Crosshair size={14}/></IconBtn>
      <IconBtn label="Duplicate (Ctrl+D)" onClick={onDuplicate} testid="gs-duplicate"><Copy size={14}/></IconBtn>
      <IconBtn label="Delete (Del)" onClick={onDelete} testid="gs-delete"><Trash2 size={14}/></IconBtn>
    </div>
    <p className="mt-0.5 text-[11px]" style={{ color: C.dim }}>From your library</p>
    <div className="mt-3 flex gap-1.5">
      <IconBtn label="Move (W)" on={tool === 'move'} onClick={() => onTool('move')} testid="gs-tool-move"><Move size={14}/></IconBtn>
      <IconBtn label="Turn (E)" on={tool === 'turn'} onClick={() => onTool('turn')} testid="gs-tool-turn"><RotateCw size={14}/></IconBtn>
      <IconBtn label="Scale (R)" on={tool === 'scale'} onClick={() => onTool('scale')} testid="gs-tool-scale"><Maximize2 size={14}/></IconBtn>
      <span className="self-center text-[11.5px] ml-1" style={{ color: C.dim }}>Drag the handle in the view</span>
    </div>
    {pro && <div className="mt-3 grid grid-cols-3 gap-1.5">{(['X', 'Y', 'Z'] as const).map((a, i) => <Num key={a} label={a} value={inst.pos[i]} step={0.25} onChange={v => setAxis(i, v)} testid={`gs-pos-${a.toLowerCase()}`}/>)}</div>}
    <Slider label="Facing" unit="°" min={-180} max={180} step={1} value={Math.round(inst.rot[1])} onChange={v => onChange({ rot: [inst.rot[0], v, inst.rot[2]] })} testid="gs-facing"/>
    <Slider label="Size" unit="×" min={0.1} max={pro ? 20 : 5} step={0.05} value={s} onChange={v => { const c = clampScale(v); onChange({ scale: [c, c, c] }); }} testid="gs-scale"/>
  </section>;
}

function IconBtn({ label, onClick, disabled, children, testid, on }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; testid?: string; on?: boolean }) {
  return <button aria-label={label} title={label} onClick={onClick} disabled={disabled} aria-pressed={on} className="h-8 w-8 grid place-items-center rounded-lg disabled:opacity-30" style={{ border: `1px solid ${on ? C.accent : C.line}`, background: on ? 'rgba(56,189,248,.14)' : 'transparent' }} data-testid={testid}>{children}</button>;
}

function RowBtn({ on, onClick, children, testid }: { on: boolean; onClick: () => void; children: React.ReactNode; testid?: string }) {
  return <button onClick={onClick} className="w-full text-left px-2 h-7 rounded-md text-[12.5px] truncate" style={{ background: on ? 'rgba(251,191,36,.16)' : 'transparent', color: on ? '#fff' : C.text }} data-testid={testid}>{children}</button>;
}

function PropPanel({ inst, pro, tool, onTool, onChange, onDuplicate, onDelete, onFrame }: { inst: Instance; pro: boolean; tool: 'move' | 'turn' | 'scale'; onTool: (t: 'move' | 'turn' | 'scale') => void; onChange: (p: Partial<Pick<Instance, 'pos' | 'rot' | 'scale' | 'params'>>) => void; onDuplicate: () => void; onDelete: () => void; onFrame: () => void }) {
  const d = prefabById(inst.prefab);
  if (!d && isLibraryPrefab(inst.prefab)) return <LibraryPiecePanel inst={inst} pro={pro} tool={tool} onTool={onTool} onChange={onChange} onDuplicate={onDuplicate} onDelete={onDelete} onFrame={onFrame}/>;
  if (!d) return <p className="text-[12.5px]" style={{ color: C.warn }}>This piece ({inst.prefab}) isn't in this Studio's kit.</p>;
  const params = resolvedParams(d, inst);
  const setParam = (spec: ParamSpec, v: unknown) => onChange({ params: { ...params, [spec.key]: coerceParam(spec, v) } });
  const setAxis = (i: number, v: number) => { const pos = [...inst.pos] as Instance['pos']; pos[i] = v; onChange({ pos }); };
  return <section data-testid="gs-prop-panel">
    <div className="flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-full" style={{ background: PROP_DOT }}/>
      <h3 className="text-[14px] font-bold flex-1 truncate">{d.name}</h3>
      <IconBtn label="Show in view" onClick={onFrame}><Crosshair size={14}/></IconBtn>
      <IconBtn label="Duplicate (Ctrl+D)" onClick={onDuplicate} testid="gs-duplicate"><Copy size={14}/></IconBtn>
      <IconBtn label="Delete (Del)" onClick={onDelete} testid="gs-delete"><Trash2 size={14}/></IconBtn>
    </div>
    <div className="mt-3 flex gap-1.5">
      <IconBtn label="Move (W)" on={tool === 'move'} onClick={() => onTool('move')} testid="gs-tool-move"><Move size={14}/></IconBtn>
      <IconBtn label="Turn (E)" on={tool === 'turn'} onClick={() => onTool('turn')} testid="gs-tool-turn"><RotateCw size={14}/></IconBtn>
      <span className="self-center text-[11.5px] ml-1" style={{ color: C.dim }}>Drag the handle in the view</span>
    </div>
    {pro && <div className="mt-3 grid grid-cols-3 gap-1.5">{(['X', 'Y', 'Z'] as const).map((a, i) => <Num key={a} label={a} value={inst.pos[i]} step={0.25} onChange={v => setAxis(i, v)} testid={`gs-pos-${a.toLowerCase()}`}/>)}</div>}
    <Slider label="Facing" unit="°" min={-180} max={180} step={1} value={Math.round(inst.rot[1])} onChange={v => onChange({ rot: [inst.rot[0], v, inst.rot[2]] })} testid="gs-facing"/>
    {d.params.filter(s => pro || !s.pro).map(s => <ParamControl key={s.key} spec={s} value={params[s.key]} onChange={v => setParam(s, v)}/>)}
  </section>;
}

function ParamControl({ spec, value, onChange }: { spec: ParamSpec; value: ParamValue; onChange: (v: unknown) => void }) {
  const tid = `gs-param-${spec.key}`;
  switch (spec.kind) {
    case 'number': return <Slider label={spec.label} unit={spec.unit} min={spec.min} max={spec.max} step={spec.step} value={value as number} onChange={onChange} testid={tid}/>;
    case 'int': return <Slider label={spec.label} min={spec.min} max={spec.max} step={1} value={value as number} onChange={onChange} testid={tid}/>;
    case 'bool': return <label className="mt-3 flex items-center gap-2 text-[12px]" style={{ color: C.text }}><input type="checkbox" checked={value as boolean} onChange={e => onChange(e.target.checked)} data-testid={tid}/>{spec.label}</label>;
    case 'choice': return <label className="block mt-3 text-[11.5px]" style={{ color: C.dim }}>{spec.label}
      <select value={value as string} onChange={e => onChange(e.target.value)} className="mt-1 w-full h-8 px-2 rounded-md text-[13px] outline-none" style={{ background: '#0d0c12', border: `1px solid ${C.line}`, color: C.text }} data-testid={tid}>
        {spec.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>;
  }
}

/** A trail, road, river or track: what it is, how wide, whether it loops. Its points are moved in the view. */
function PathPanel({ t, pro, levelOn, graded, onChange, onDelete, onFrame }: { t: LevelPath; pro: boolean; levelOn: boolean; graded?: Pick<GradedPath, 'steepBefore' | 'steepAfter' | 'maxFill' | 'maxCut'>; onChange: (t: LevelPath) => void; onDelete: () => void; onFrame: () => void }) {
  const isGraded = pathGraded(t, levelOn);
  const rcls = roadClassOf(t);
  return <section data-testid="gs-path-panel">
    <div className="flex items-center gap-2">
      <Spline size={14} style={{ color: C.accent }}/>
      <h3 className="text-[14px] font-bold flex-1 truncate">{t.name ?? PATH_DEFAULTS[t.kind].name}</h3>
      <IconBtn label="Show in view" onClick={onFrame}><Crosshair size={14}/></IconBtn>
      <IconBtn label="Delete" onClick={onDelete} testid="gs-delete"><Trash2 size={14}/></IconBtn>
    </div>
    <p className="mt-1 text-[11.5px] leading-snug" style={{ color: C.dim }} data-testid="gs-path-summary">{pathSummary(t)} · {t.points.length} points</p>
    <p className="mt-1 text-[11.5px] leading-snug" style={{ color: C.dim }}>Drag a point in the view to move it. Shift+click the line to add a point; Alt+click a point to take it out.</p>
    <div className="mt-3 grid grid-cols-4 gap-1" role="radiogroup" aria-label="Kind of path">{PATH_KINDS.map(k => <button key={k} role="radio" aria-checked={t.kind === k} onClick={() => onChange({ ...t, kind: k })} className="h-7 rounded-md text-[11.5px] font-semibold" style={{ background: t.kind === k ? 'rgba(56,189,248,.18)' : 'transparent', border: `1px solid ${t.kind === k ? C.accent : C.line}` }} data-testid={`gs-path-kind-${k}`}>{PATH_DEFAULTS[k].name}</button>)}</div>
    <label className="block mt-3 text-[11.5px]" style={{ color: C.dim }}>Name
      <input value={t.name ?? ''} placeholder={PATH_DEFAULTS[t.kind].name} onChange={e => onChange({ ...t, name: e.target.value || undefined })} className="mt-1 w-full h-8 px-2 rounded-md text-[13px] outline-none" style={{ background: '#0d0c12', border: `1px solid ${C.line}`, color: C.text }} data-testid="gs-path-name"/>
    </label>
    {t.kind !== 'river' && <div className="mt-3">
      <div className="text-[11.5px] pb-1" style={{ color: C.dim }}>Surface</div>
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="What it's made of">{PATH_SURFACES.map(f => <button key={f} role="radio" aria-checked={surfaceOf(t) === f} title={SURFACE_INFO[f].blurb} onClick={() => onChange({ ...t, surface: f })} className="h-7 rounded-md text-[11px] font-semibold" style={{ background: surfaceOf(t) === f ? 'rgba(56,189,248,.18)' : 'transparent', border: `1px solid ${surfaceOf(t) === f ? C.accent : C.line}` }} data-testid={`gs-path-surface-${f}`}>{SURFACE_INFO[f].name}</button>)}</div>
    </div>}
    <Slider label="Width" unit=" m" min={0.5} max={pro ? 60 : 30} step={0.5} value={t.width} onChange={v => onChange({ ...t, width: clampWidth(v) })} testid="gs-path-width"/>
    {t.kind !== 'river' && rcls && <div className="mt-3 rounded-lg p-2" style={{ border: `1px solid ${C.line}` }} data-testid="gs-path-grade">
      <label className="flex items-start gap-2 text-[12px] cursor-pointer">
        {/* the path's own setting is kept only where it differs from the level's */}
        <input type="checkbox" className="mt-0.5" checked={isGraded} onChange={e => onChange({ ...t, grade: e.target.checked === levelOn ? undefined : e.target.checked })} data-testid="gs-path-grade-on"/>
        <span><span className="font-semibold">Grade to code</span>{t.grade !== undefined && <span className="ml-1 text-[10.5px]" style={{ color: C.dim }}>(this path only)</span>}
          <span className="block text-[11px] leading-snug" style={{ color: C.dim }} data-testid="gs-path-grade-summary">{isGraded ? `${ROAD_CLASS_INFO[rcls].name}: ${graded ? gradeSummary(graded, rcls) : ROAD_CLASS_INFO[rcls].blurb.toLowerCase()}` : 'Follows the ground as it is.'}</span></span>
      </label>
      {isGraded && <div className="mt-2 grid grid-cols-4 gap-1" role="radiogroup" aria-label="Road class">{ROAD_CLASSES.map((c: RoadClass) => <button key={c} role="radio" aria-checked={rcls === c} title={ROAD_CLASS_INFO[c].blurb} onClick={() => onChange({ ...t, roadClass: c })} className="h-7 rounded-md text-[10.5px] font-semibold truncate px-0.5" style={{ background: rcls === c ? 'rgba(56,189,248,.18)' : 'transparent', border: `1px solid ${rcls === c ? C.accent : C.line}` }} data-testid={`gs-path-class-${c}`}>{ROAD_CLASS_INFO[c].name.replace('Country road', 'Country')}</button>)}</div>}
    </div>}
    <div className="mt-3 flex gap-1.5">
      <button disabled={t.points.length < 3} onClick={() => onChange({ ...t, closed: !t.closed })} className="flex-1 h-8 rounded-lg text-[12px] font-semibold disabled:opacity-40" style={{ border: `1px solid ${t.closed ? C.accent : C.line}`, background: t.closed ? 'rgba(56,189,248,.14)' : 'transparent' }} title={t.points.length < 3 ? 'A loop needs three points' : t.kind === 'track' ? 'A circuit: the end joins the start' : 'Join the end back to the start'} data-testid="gs-path-loop">{t.closed ? 'Loop: on' : 'Make a loop'}</button>
      <button onClick={() => onChange(reversePath(t))} className="h-8 px-2.5 rounded-lg text-[12px] font-semibold flex items-center gap-1" style={{ border: `1px solid ${C.line}` }} title={t.kind === 'river' ? 'Flow the other way' : 'Run the other way (which way a race goes)'} data-testid="gs-path-reverse"><ArrowLeftRight size={13}/>Reverse</button>
    </div>
  </section>;
}

function ZonePanel({ z, pro, onChange, onDelete, onFrame }: { z: Zone; pro: boolean; onChange: (z: Zone) => void; onDelete: () => void; onFrame: () => void }) {
  const box = z.box!;
  const setSize = (i: number, v: number) => { const size = [...box.size] as Vec3; size[i] = v; const center = [...box.center] as Vec3; if (i === 1) center[1] = box.center[1] - box.size[1] / 2 + v / 2; onChange({ ...z, box: { center, size } }); };
  return <section data-testid="gs-zone-panel">
    <div className="flex items-center gap-2">
      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: ZONE_DOT }}/>
      <h3 className="text-[14px] font-bold flex-1 truncate">{z.name ?? 'Area'}</h3>
      <IconBtn label="Show in view" onClick={onFrame}><Crosshair size={14}/></IconBtn>
      <IconBtn label="Delete" onClick={onDelete} testid="gs-delete"><Trash2 size={14}/></IconBtn>
    </div>
    <p className="mt-1 text-[11.5px] leading-snug" style={{ color: C.dim }}>Drag the green box in the view to where the player is heading. Reaching it does what the level's rules say.</p>
    <label className="block mt-3 text-[11.5px]" style={{ color: C.dim }}>Name
      <input value={z.name ?? ''} onChange={e => onChange({ ...z, name: e.target.value || undefined })} className="mt-1 w-full h-8 px-2 rounded-md text-[13px] outline-none" style={{ background: '#0d0c12', border: `1px solid ${C.line}`, color: C.text }} data-testid="gs-zone-name"/>
    </label>
    <Slider label="Width" unit=" m" min={1} max={40} step={0.5} value={box.size[0]} onChange={v => setSize(0, v)} testid="gs-zone-w"/>
    <Slider label="Depth" unit=" m" min={1} max={40} step={0.5} value={box.size[2]} onChange={v => setSize(2, v)} testid="gs-zone-d"/>
    {pro && <Slider label="Height" unit=" m" min={1} max={20} step={0.5} value={box.size[1]} onChange={v => setSize(1, v)} testid="gs-zone-h"/>}
  </section>;
}

function MarkerPanel({ m, pro, owned, onChange, onDelete, onFrame }: { m: Marker; pro: boolean; owned: boolean; onChange: (p: Partial<Marker>) => void; onDelete: () => void; onFrame: () => void }) {
  const setAxis = (i: number, v: number) => { const pos = [...m.pos] as Marker['pos']; pos[i] = v; onChange({ pos }); };
  return <section data-testid="gs-marker-panel">
    <div className="flex items-center gap-2">
      <span className="w-2.5 h-2.5 rounded-full" style={{ background: KIND_DOT[m.kind] }}/>
      <h3 className="text-[14px] font-bold flex-1 truncate">{markerLabel(m)}</h3>
      <IconBtn label="Show in view" onClick={onFrame}><Crosshair size={14}/></IconBtn>
      {m.kind !== 'spawn' && <IconBtn label="Delete" onClick={onDelete} testid="gs-delete"><Trash2 size={14}/></IconBtn>}
    </div>
    {!owned && <p className="mt-1 text-[11.5px]" style={{ color: C.dim }}>Placed by the level. Your first change copies all {KIND_TITLE[m.kind].toLowerCase()} into this project.</p>}
    {(m.kind === 'controlPoint' || pro) && <label className="block mt-3 text-[11.5px]" style={{ color: C.dim }}>Name
      <input value={m.name ?? ''} placeholder={markerLabel(m)} onChange={e => onChange({ name: e.target.value || undefined })} className="mt-1 w-full h-8 px-2 rounded-md text-[13px] outline-none" style={{ background: '#0d0c12', border: `1px solid ${C.line}`, color: C.text }} data-testid="gs-marker-name"/>
    </label>}
    {pro && <div className="mt-3 grid grid-cols-3 gap-1.5">{(['X', 'Y', 'Z'] as const).map((a, i) => <Num key={a} label={a} value={m.pos[i]} step={0.1} onChange={v => setAxis(i, v)} testid={`gs-pos-${a.toLowerCase()}`}/>)}</div>}
    {m.kind === 'spawn' && <Slider label="Facing" unit="°" min={-180} max={180} step={1} value={Math.round(((m.yaw ?? 0) * 180) / Math.PI)} onChange={v => onChange({ yaw: (v * Math.PI) / 180 })} testid="gs-yaw"/>}
    {m.kind === 'controlPoint' && <Slider label="Capture radius" unit=" m" min={1} max={20} step={0.5} value={m.radius ?? 4} onChange={v => onChange({ radius: v })} testid="gs-radius"/>}
  </section>;
}

function Num({ label, value, step, onChange, testid }: { label: string; value: number; step: number; onChange: (v: number) => void; testid?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return <label className="text-[10.5px] font-bold" style={{ color: C.dim }}>{label}
    <input type="number" step={step} value={text} onChange={e => { setText(e.target.value); const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v); }} className="mt-0.5 w-full h-8 px-1.5 rounded-md text-[12.5px] tabular-nums outline-none" style={{ background: '#0d0c12', border: `1px solid ${C.line}`, color: C.text }} data-testid={testid}/>
  </label>;
}

function Slider({ label, unit = '', min, max, step, value, onChange, testid }: { label: string; unit?: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; testid?: string }) {
  return <label className="block mt-3 text-[11.5px]" style={{ color: C.dim }}>
    <span className="flex"><span className="flex-1">{label}</span><span className="tabular-nums" style={{ color: C.text }}>{Number.isInteger(step) ? value : value.toFixed(2)}{unit}</span></span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(parseFloat(e.target.value))} className="w-full mt-1" data-testid={testid}/>
  </label>;
}
