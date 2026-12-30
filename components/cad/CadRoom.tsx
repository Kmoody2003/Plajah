// CAD & BIM room (Phase 0): open DXF, IFC, STEP, IGES, STL, OBJ, GLB and 3MF; look at
// them in 2D or 3D; layers, model tree, properties, size and print checks; send to a
// Tela document. Plan: docs/CAD_BIM_ENGINEERING_SUITE_PLAN.md.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRoomHost } from '../workspace/roomHost';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Grid, Line, Html } from '@react-three/drei';
import { X, FilePlus, FolderOpen, Armchair, GraduationCap, Home, ClipboardList, Building2, Cog, Factory, Eye, EyeOff, Layers, ListTree, Download, FilePlus2, Ruler, AlertTriangle, CheckCircle2, Box, Square, Crosshair, Scissors, Info, Landmark, MessagesSquare, FileText, Undo2, Activity, Route, Sun, Link2 } from 'lucide-react';
import type { CadModel, CadElement } from '../../services/cad/model';
import { MM_PER_UNIT } from '../../services/cad/model';
import { importCadFile, CAD_ACCEPT, CAD_FORMATS, detectCadFormat } from '../../services/cad/importer';
import { browserEngines } from '../../services/cad/engines';
import { drawingToSvg, writeDxf, flatten2D, drawingFrame, paths2DBounds } from '../../services/cad/dxf';
import { modelToGroup, isZUp } from '../../services/cad/scene';
import { AssemblyTools, PairCheck } from './AssemblyTools';
import { findOverlaps } from '../../services/cad/overlaps';
import { modelStats, type MeshStats } from '../../services/cad/mesh';
import { newDrawing, setLayer } from '../../services/cad/draft';
import DraftView from './DraftView';
import LibraryPanel, { type Placing } from './LibraryPanel';
import SchedulesPanel from './SchedulesPanel';
import { allSchedules, type Table } from '../../services/cad/schedules';
import { runChecks, type Finding } from '../../services/cad/codeCheck';
import { bimTo3D } from '../../services/cad/bim3d';
import { writeIfc } from '../../services/cad/ifcWrite';
import MechPartsPanel from './MechPartsPanel';
import GuidePanel from './guide/GuidePanel';
import { runHomeChecks } from '../../services/cad/guide/homeChecks';
import { PROGRAMS } from '../../services/cad/guide/programs';
import { addLot, addShell } from '../../services/cad/guide/starters';
import type { Level } from '../../services/cad/guide/journey';
import { detectRooms } from '../../services/cad/rooms';
import { itemById, defaultParams, makeBlock } from '../../services/cad/library';
import type { DraftTool } from '../../services/cad/draft';
import { UnderlayPanel, LevelsPanel } from './panels';
import { SunLight, SunPanel, type Sky } from './SunStudy';
import { readRoute } from '../../services/cad/route';
import { SheetsDialog, ScanDialog, Dialog } from './Dialogs';
import { BuildFromDrawing } from './BuildFromDrawing';
const TestIt = React.lazy(() => import('./TestIt')), Handover = React.lazy(() => import('./Handover')), RouteDesigner = React.lazy(() => import('./RouteDesigner')), AssemblyRoom = React.lazy(() => import('./assembly/AssemblyRoom'));
import ReviewPanel from './ReviewPanel';
import DrawingsLibrary from '../drawings/DrawingsLibrary';
import { feetInches } from '../../services/cad/dxf';
import { guidFor, levelsOf, levelView, mergeLevel, nameOf, storeyHeight, withUids } from '../../services/cad/levels';
import { dpiOf, setScale, type Underlay } from '../../services/cad/underlay';
import { compareDrawings, compareModels, type DrawingChanges } from '../../services/cad/compare';
import { newId, type Issue, type IssueCamera } from '../../services/cad/bcf';
import type { ArchiveDrawing } from '../../services/build/launch';
import MakePanel from '../fab/MakePanel';
import { MECH_PARTS, mechModel, mechDefaults, type MechPart } from '../../services/mech/parts';
import { writeStl } from '../../services/mech/geometry';
import { userBlocks, scaleEntities } from '../../services/cad/library';
import { engineById } from '../../services/cad/licences';
import { useToolRail, useToolRunner, useRoomState, AriaToolHint } from '../workspace/useToolRail';
import { ARCH, registerCadTools, cadRoomState, type CadToolDoc } from '../../services/cad/workspaceTools';
import { HOME_PATH } from '../../services/cad/guide/journey';
import { updateProfile } from '../../services/workspace/profileStore';
import { finishPath, setLevel as setProfileLevel } from '../../services/workspace/skillProfile';

registerCadTools();

export interface CadRoomProps {
  onClose?: () => void;
  /** Present when opened from a Tela document: puts a schedule into the document as a table. */
  onSendTable?: (title: string, rows: string[][]) => Promise<void>;
  /** Present when opened from a Tela document. */
  onSendToTela?: (model: CadModel, source: { name: string; bytes: Uint8Array }) => Promise<void>;
  /** Reopen a file (e.g. the original kept on a Tela device). */
  initialFile?: { name: string; bytes: Uint8Array } | null;
  loadInitial?: () => Promise<{ name: string; bytes: Uint8Array }>;
  /** Start with a model made elsewhere, such as one built from a set of drawings. */
  initialModel?: CadModel;
  /** Signed-in user's ID token, for the Maker Exchange and maker terms. */
  getToken?: () => Promise<string | null>;
  /** Simple/Pro from the workspace shell; without it the room keeps its own setting. */
  level?: Level;
  onLevel?: (l: Level) => void;
  /** Open straight into the parts library (Mechanical) or the home guide (Architecture). */
  startWith?: 'parts' | 'guided';
  /** A drawing from the archives to trace, or a scanned object to open. */
  drawing?: ArchiveDrawing;
  /** Open straight into assemblies: true for the start page, or an example's id. */
  assembly?: boolean | string;
}

type ViewDir = 'iso' | 'top' | 'front' | 'right';
const NO_LAYERS = new Set<string>();
const TAB_NAMES = { guide: 'Aria', tree: 'Model', layers: 'Layers', library: 'Library', schedules: 'Schedules', parts: 'Parts', make: 'Make', review: 'Review' };
/** A clip plane across the model: axis in viewer space (y = up), t = 0..1 through the bounds. */
type Section = { axis: 'x' | 'y' | 'z'; t: number };
const C = { bg: '#0d0c12', panel: '#15131d', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.86)', dim: 'rgba(255,255,255,.5)', accent: '#7dd3fc', warm: '#ffb020' };

/** One unit for every axis of a model: metres/feet for buildings, mm/inches for parts. */
const fmtLen = (mm: number, imperial: boolean, large: boolean) => imperial
  ? large ? feetInches(mm / 25.4) : `${(mm / 25.4).toLocaleString(undefined, { maximumFractionDigits: 2 })} in`
  : large ? `${(mm / 1000).toLocaleString(undefined, { maximumFractionDigits: 2 })} m` : `${mm.toLocaleString(undefined, { maximumFractionDigits: 1 })} mm`;
const fmtArea = (mm2: number, imperial: boolean, large: boolean) => imperial
  ? large ? `${(mm2 / 92903.04).toLocaleString(undefined, { maximumFractionDigits: 1 })} ft²` : `${(mm2 / 645.16).toLocaleString(undefined, { maximumFractionDigits: 2 })} in²`
  : large ? `${(mm2 / 1e6).toLocaleString(undefined, { maximumFractionDigits: 2 })} m²` : `${(mm2 / 100).toLocaleString(undefined, { maximumFractionDigits: 1 })} cm²`;
const fmtVol = (mm3: number, imperial: boolean, large: boolean) => imperial
  ? large ? `${(mm3 / 28316846.6).toLocaleString(undefined, { maximumFractionDigits: 2 })} ft³` : `${(mm3 / 16387.064).toLocaleString(undefined, { maximumFractionDigits: 2 })} in³`
  : large ? `${(mm3 / 1e9).toLocaleString(undefined, { maximumFractionDigits: 3 })} m³` : `${(mm3 / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} cm³`;

export default function CadRoom({ onClose, onSendToTela, onSendTable, initialFile, loadInitial, initialModel, getToken, level: shellLevel, onLevel: onShellLevel, startWith, drawing, assembly }: CadRoomProps) {
  const roomHost = useRoomHost();
  // The whole building; the drafting table and every panel that edits lines see one floor of it.
  const [whole, setModel] = useState<CadModel | null>(null);
  const [levelAt, setLevelAt] = useState('');
  const floors = whole?.is2D ? levelsOf(whole) : [], floor = floors.find(l => l.id === levelAt) ?? floors[0], floorId = floor?.id ?? '';
  const model = useMemo(() => (whole && floorId ? levelView(whole, floorId) : whole), [whole, floorId]);
  const below = useMemo(() => { const i = floors.findIndex(l => l.id === floorId); return whole && i > 0 ? levelView(whole, floors[i - 1].id) : null; }, [whole, floorId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [sheetId, setSheetId] = useState<string>(), [dialog, setDialog] = useState<'find' | 'sheets' | 'build' | 'test' | 'cobie' | 'route' | 'assembly' | { scan: File } | null>(assembly ? 'assembly' : null), [asmFile, setAsmFile] = useState<File | null>(null), [asmStart, setAsmStart] = useState(assembly), [changes, setChanges] = useState<DrawingChanges | null>(null);
  const three = useRef<{ camera: THREE.PerspectiveCamera; controls: any; gl: THREE.WebGLRenderer } | null>(null);
  const [source, setSource] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [busy, setBusy] = useState<string>('');
  const [error, setError] = useState('');
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(new Set());
  const [hiddenEls, setHiddenEls] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<'guide' | 'layers' | 'tree' | 'library' | 'schedules' | 'parts' | 'make' | 'review'>('tree');
  // Build guide (Aria): explanation level, and what the person has done this session.
  const [guideLevel, setGuideLevelState] = useState<Level>(() => { try { return localStorage.getItem('plajah.cad.guideLevel') === 'pro' ? 'pro' : 'simple'; } catch { return 'simple'; } });
  const setOwnLevel = (l: Level) => { setGuideLevelState(l); try { localStorage.setItem('plajah.cad.guideLevel', l); } catch { /* storage blocked */ } };
  const level: Level = shellLevel ?? guideLevel;
  const setGuideLevel = (l: Level) => { if (onShellLevel) onShellLevel(l); else setOwnLevel(l); updateProfile(p => setProfileLevel(p, ARCH, l)); };
  const [seen3d, setSeen3d] = useState(false); const [guideAck, setGuideAck] = useState(false);
  const [toolRequest, setToolRequest] = useState<{ tool: DraftTool; n: number } | null>(null);
  const [view, setView] = useState<ViewDir>('iso');
  const [viewNonce, setViewNonce] = useState(0);
  const [imperial, setImperial] = useState(false);
  const [sent, setSent] = useState('');
  const [dragging, setDragging] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  // Drafting: current layer, selection, undo/redo of whole models, and whether it was edited.
  const [currentLayer, setCurrentLayer] = useState('0');
  const [draftSel, setDraftSel] = useState<number[]>([]);
  const undoStack = useRef<CadModel[]>([]); const redoStack = useRef<CadModel[]>([]);
  const [edited, setEdited] = useState(false);
  const [newLayer, setNewLayer] = useState('');
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [showChecks, setShowChecks] = useState(true);
  // Our own BIM view: the plan's walls, openings and rooms as a 3D model (same model the IFC export writes).
  const [view3d, setView3d] = useState(false);
  // Mechanical part being configured (the model shown is generated from it).
  const [part, setPart] = useState<{ def: MechPart; params: Record<string, number | string> } | null>(null);
  const [section, setSection] = useState<Section | null>(null);
  // Under 900 px the side panels become drawers opened from the top bar.
  const narrow = useNarrow(900);
  const [drawer, setDrawer] = useState<'tree' | 'info' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const open = useCallback(async (name: string, bytes: Uint8Array) => {
    setError(''); setSent(''); setSelected(null); setHiddenEls(new Set()); setHiddenLayers(new Set()); setMeasuring(false); setSection(null);
    undoStack.current = []; redoStack.current = []; setEdited(false); setDraftSel([]); setCurrentLayer('0'); setPlacing(null); setView3d(false); setChanges(null); setLevelAt('');
    const fmt = detectCadFormat(name, bytes);
    setBusy(fmt ? `Reading ${CAD_FORMATS[fmt].label}…` : 'Reading…');
    const t0 = performance.now();
    try {
      const m = await importCadFile(name, bytes, browserEngines);
      m.meta.readMs = String(Math.round(performance.now() - t0));
      setModel(m); setSource({ name, bytes }); setTab(m.is2D ? 'layers' : 'tree'); setView(m.is2D ? 'top' : 'iso'); setViewNonce(n => n + 1);
    } catch (e: any) { setError(e?.message || String(e)); }
    finally { setBusy(''); }
  }, []);

  useEffect(() => {
    if (initialModel) { setModel(initialModel); setSource(null); setTab('layers'); setView('iso'); setViewNonce(n => n + 1); }
    else if (initialFile) void open(initialFile.name, initialFile.bytes);
    else if (loadInitial) { setBusy('Loading the original file…'); loadInitial().then(f => open(f.name, f.bytes)).catch(e => { setBusy(''); setError(e?.message || String(e)); }); }
  }, [initialFile, loadInitial, initialModel, open]);

  const PICTURE = /\.(png|jpe?g|webp|gif|bmp|tiff?)$/i;
  /** A picture opens as a sheet to trace or build from; anything else as a CAD file. */
  const onFile = async (f: File) => { if (/\.json$/i.test(f.name)) { setAsmFile(f); setDialog('assembly'); return; } if (PICTURE.test(f.name)) { addPicture(f, null); return; } setPart(null); await open(f.name, new Uint8Array(await f.arrayBuffer())); };
  /** Generate a mechanical part; regenerating keeps the camera where it is. */
  const showPart = (def: MechPart, params: Record<string, number | string>, refit: boolean) => {
    const m = mechModel(def, params); setPart({ def, params }); setModel(m); setSource({ name: `${def.id}.stl`, bytes: writeStl(m.meshes, def.name) }); setEdited(false);
    setError(''); setSent(''); setTab('parts'); setView3d(false); setSection(null); setMeasuring(false); if (refit) { setView('iso'); setViewNonce(n => n + 1); }
  };
  const downloadStl = () => { if (!model) return; const k = MM_PER_UNIT[model.units] || 1; const meshes = model.meshes.map(x => ({ positions: k === 1 ? x.positions : Float32Array.from(x.positions, v => v * k), indices: x.indices })); download(model.name.replace(/\.[^.]+$/, '') + '.stl', writeStl(meshes, model.name) as BlobPart, 'model/stl'); };

  /** The same model as real CAD faces, for other CAD programs. */
  const downloadStep = async () => { if (!model) return; setBusy('Making the STEP file…'); setError(''); setSent(''); try { const [{ askStep, stepSays }, { modelAsm }] = await Promise.all([import('../../services/cad/asm/askStep'), import('../../services/cad/asm/toStep')]), r = await askStep(modelAsm(model, part && !edited ? { id: part.def.id, params: part.params } : null)); download(model.name.replace(/\.[^.]+$/, '') + '.step', r.bytes as BlobPart, 'model/step'); setSent(stepSays(r) || 'STEP file saved.'); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(''); } };

  const startNew = () => {
    setPart(null);
    const m = newDrawing('Drawing.dxf', imperial ? 'in' : 'mm'); setChanges(null); setLevelAt(''); setView3d(false);
    undoStack.current = []; redoStack.current = []; setEdited(true); setDraftSel([]); setCurrentLayer('A-WALL');
    setError(''); setSent(''); setHiddenLayers(new Set()); setModel(m); setSource(null); setTab('layers'); setView('top'); setViewNonce(n => n + 1);
  };
  /** A new drawing with Aria's build guide open on its first step. */
  // Opened from a workspace tab: Mechanical starts in the parts library, Architecture can start in the guide.
  const started = useRef(false);
  useEffect(() => { if (started.current || !startWith || initialFile || loadInitial) return; started.current = true; if (startWith === 'parts') showPart(MECH_PARTS[0], mechDefaults(MECH_PARTS[0]), true); else startGuided(); }); // eslint-disable-line react-hooks/exhaustive-deps
  const startGuided = () => { startNew(); setTab('guide'); setSeen3d(false); setGuideAck(false); if (narrow) setDrawer('tree'); };
  const commit = (next: CadModel) => { if (whole) commitWhole(floorId ? mergeLevel(whole, floorId, next) : next); };
  /** Changes that reach past the floor on the table: floors, the roof, sheets, issues. */
  const commitWhole = (edited: CadModel) => { const next = withUids(edited); if (whole) undoStack.current.push(whole); if (undoStack.current.length > 200) undoStack.current.shift(); redoStack.current = []; setModel(next); setEdited(true); };
  const undo = () => { const prev = undoStack.current.pop(); if (!prev || !whole) return; redoStack.current.push(whole); setModel(prev); setDraftSel([]); if (prev.is2D && !whole.is2D) { setSource(null); setEdited(true); setTab('layers'); setSent('Your drawing is back.'); } };
  const redo = () => { const next = redoStack.current.pop(); if (!next || !whole) return; undoStack.current.push(whole); setModel(next); setDraftSel([]); };
  // The drawing board has its own shortcuts. These cover the 3D views.
  useEffect(() => {
    if (!model || dialog || (model.is2D && !view3d)) return;
    const key = (e: KeyboardEvent) => { const at = e.target as HTMLElement | null, k = e.key.toLowerCase(); if (!(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y') || at?.closest?.('input, textarea, select, [contenteditable]')) return; e.preventDefault(); if (k === 'y' || e.shiftKey) redo(); else undo(); };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  // ── sheets underneath ──
  /** Put a drawing from an archive, or the reader's own picture, under the plan. Its scale is still to be set. */
  const addSheet = async (d: ArchiveDrawing & { own?: boolean }, base: CadModel | null) => {
    setBusy('Getting the drawing…'); setError('');
    try {
      const px = await new Promise<[number, number]>((yes, no) => { const small = d.image ?? (d.full && !/\.tiff?($|\?)/i.test(d.full) ? d.full : undefined); if (!small) { yes(d.size ?? (d.paper ? [Math.max(...d.paper) * 100, Math.min(...d.paper) * 100] : [3600, 2400])); return; } const i = new Image(); i.onload = () => yes([i.naturalWidth, i.naturalHeight]); i.onerror = () => no(new Error('That drawing could not be opened. Try another one.')); i.src = small; });
      const us = /(^|\.)loc\.gov$/.test((() => { try { return new URL(d.full ?? d.image ?? '').hostname; } catch { return ''; } })());
      const m = base ?? { ...newDrawing(`${d.name.replace(/^Sheet \d+ of \d+, /, '').split(', ')[0].replace(/[\\/:*?"<>|]/g, '').slice(0, 80)}.dxf`, us ? 'in' as const : 'mm' as const) }; if (!base && us) setImperial(true);
      const dpi = dpiOf(px, undefined, d.paper), first: Underlay = { id: newId(), name: d.name, full: d.full, image: d.image, px, dpi, at: [0, 0], perPx: 12000 / MM_PER_UNIT[m.units] / Math.max(...px), turn: 0, opacity: 0.7, visible: true, scaled: false, credit: d.credit, rights: d.rights, pageUrl: d.pageUrl, ...(d.own ? { own: true } : {}) };
      // Until the scale is set, show it at 1/4" = 1'-0", the usual scale of a measured plan.
      const u = { ...setScale(first, 48, m.units), scaled: false, scaleNote: undefined }, placed = { ...u, at: [0, u.px[1] * u.perPx] as [number, number] }, next = { ...m, underlays: [...(m.underlays ?? []), placed] };
      if (base) commitWhole(next); else { undoStack.current = []; redoStack.current = []; setPart(null); setChanges(null); setLevelAt(''); setModel(next); setSource(null); setEdited(true); setDraftSel([]); setCurrentLayer('A-WALL'); setHiddenLayers(new Set()); setSent(''); }
      setSheetId(placed.id); setTab('layers'); setView3d(false); setView('top'); setViewNonce(n => n + 1);
    } catch (e: any) { setError(e?.message || String(e)); } finally { setBusy(''); }
  };
  /** A scanned object opens as a model; a drawing goes under the plan. */
  const useDrawing = async (d: ArchiveDrawing, base: CadModel | null) => {
    setDialog(null); if (!d.model) return addSheet(d, base);
    setBusy('Getting the 3D scan…'); setError('');
    try { const r = await fetch(d.model); if (!r.ok) throw new Error('The archive did not send this scan. Try again in a moment.'); const n = `${d.name.replace(/[\\/:*?"<>|]/g, '').slice(0, 80)}.glb`; setPart(null); await open(n, new Uint8Array(await r.arrayBuffer())); setModel(m => (m ? { ...m, meta: { ...m.meta, credit: [d.credit, d.rights].filter(Boolean).join('. '), sourceUrl: d.pageUrl } } : m)); }
    catch (e: any) { setBusy(''); setError(e?.message || String(e)); }
  };
  const buildSheet = whole?.underlays?.find(u => u.id === sheetId) ?? whole?.underlays?.[0];
  const drew = useRef(false);
  useEffect(() => { if (drew.current || !drawing) return; drew.current = true; void useDrawing(drawing, null); }); // eslint-disable-line react-hooks/exhaustive-deps
  /** The full scan has more pixels than the copy shown first. Same place, same size, finer. */
  const sheetSize = useCallback((id: string, s: { w: number; h: number; dpi?: number }) => setModel(m => { const u = m?.underlays?.find(x => x.id === id); if (!m || !u || (u.px[0] === s.w && u.px[1] === s.h)) return m; const k = u.px[0] / s.w; return { ...m, underlays: m.underlays!.map(x => (x.id === id ? { ...x, px: [s.w, s.h], perPx: x.perPx * k, dpi: x.dpi ? x.dpi / k : s.dpi } : x)) }; }), []);
  const setSheets = (list: Underlay[], undoable = true) => { if (!whole) return; const next = { ...whole, underlays: list.length ? list : undefined }; if (undoable) commitWhole(next); else setModel(next); };
  const addPicture = (f: File, base: CadModel | null = whole) => { const url = URL.createObjectURL(f), tif = /\.tiff?$/i.test(f.name); void addSheet({ name: f.name, full: tif ? `${url}#.tif` : url, ...(tif ? {} : { image: url }), credit: '', rights: '', pageUrl: '', own: true }, base); };

  /** Merge the named blocks (and their layers) of another DWG/DXF into this drawing, in this drawing's units. */
  const loadBlocks = async (file: File) => {
    if (!model) return;
    setBusy(`Reading blocks from ${file.name}…`);
    try {
      const src = await importCadFile(file.name, new Uint8Array(await file.arrayBuffer()), browserEngines);
      const k = src.units !== 'unitless' && model.units !== 'unitless' ? MM_PER_UNIT[src.units] / MM_PER_UNIT[model.units] : 1;
      const have = new Set(model.blocks.map(b => b.name));
      // Nested blocks come along too, so inserts inside blocks still resolve.
      const incoming = src.blocks.filter(b => !have.has(b.name)).map(b => ({ ...b, base: [b.base[0] * k, b.base[1] * k, b.base[2] * k] as [number, number, number], entities: scaleEntities(b.entities, k) }));
      const named = userBlocks({ ...src, blocks: incoming }).length;
      if (!named) { setError(`${file.name} has no named blocks${src.warnings.length ? ` (${src.warnings[0]})` : ''}.`); return; }
      const haveLayers = new Set(model.layers.map(l => l.name));
      commit({ ...model, blocks: [...model.blocks, ...incoming], layers: [...model.layers, ...src.layers.filter(l => !haveLayers.has(l.name))] });
      setSent(`Loaded ${named} block${named > 1 ? 's' : ''} from ${file.name}${k !== 1 ? ` (scaled ${src.units} to ${model.units})` : ''}.`);
    } catch (e: any) { setError(e?.message || String(e)); } finally { setBusy(''); }
  };
  const addLayer = () => {
    const name = newLayer.trim().replace(/[<>/\\":;?*|=,]/g, '').slice(0, 64); if (!name || !model || model.layers.some(l => l.name === name)) return;
    commit({ ...model, layers: [...model.layers, { name, color: '#ffffff', visible: true }] }); setCurrentLayer(name); setNewLayer('');
  };

  const stats: MeshStats | null = useMemo(() => model && model.meshes.length ? modelStats(model) : null, [model]);
  // A plan grows as it is drawn, so measure what is on it now.
  const sizeMm = useMemo(() => { if (!model) return [0, 0, 0]; const b = model.is2D ? paths2DBounds(flatten2D(model, { hiddenLayers: new Set() })) : model.bounds; return [0, 1, 2].map(i => (b.max[i] - b.min[i]) * MM_PER_UNIT[model.units]); }, [model]);
  const engine = model ? engineById(model.engine) : undefined;
  const large = Math.max(...sizeMm) >= 5000; // past 5 m, read it in metres / feet
  const isBim = model?.format === 'ifc';
  const u2 = model ? MM_PER_UNIT[model.units] ** 2 : 1; const u3 = model ? MM_PER_UNIT[model.units] ** 3 : 1;
  const routeDesign = useMemo(() => (model && !model.is2D ? readRoute(model.meta.route) : undefined), [model]);
  const saveRoute = async () => { const { writeRouteIfc } = await import('../../services/cad/routeIfc'), { solveRoute } = await import('../../services/cad/route'); download(`${routeDesign!.name.replace(/[\\/:*?"<>|]/g, '') || 'Route'}.ifc`, writeRouteIfc([solveRoute(routeDesign!)]), 'application/x-step'); };
  /** A line picked on the drawing, in metres, to lay a route along. */
  const pickedLine = (): Array<[number, number]> | undefined => { if (!model?.is2D) return undefined; const e = draftSel.map(i => model.entities[i]).find(q => q?.type === 'polyline' || q?.type === 'line'), k = MM_PER_UNIT[model.units] / 1000; const p = e?.type === 'polyline' ? e.points : e?.type === 'line' ? [e.a, e.b] : []; return p.length > 1 ? p.map(q => [+(q[0] * k).toFixed(3), +(q[1] * k).toFixed(3)]) : undefined; };
  const buildTheRoute = async (r: import('../../services/cad/route').Route) => { const { routeModel, buildRoute } = await import('../../services/cad/route'), { writeRouteIfc } = await import('../../services/cad/routeIfc'), made = routeModel(r, buildRoute(r)); setDialog(null); if (whole) { undoStack.current.push(whole); redoStack.current = []; } setPart(null); setModel(made); setSource({ name: `${r.design.name.replace(/[\\/:*?"<>|]/g, '') || 'Route'}.ifc`, bytes: new TextEncoder().encode(writeRouteIfc([r])) }); setEdited(false); setTab('tree'); setView3d(false); setView('iso'); setViewNonce(n => n + 1); setSent(whole ? 'Built in 3D. Undo brings back what was open.' : 'Built in 3D.'); };
  const hasWalls = !!model?.is2D && model.entities.some(e => e.type === 'wall');
  const bim = useMemo(() => view3d && whole && (hasWalls || floors.length > 1) ? bimTo3D(whole) : null, [view3d, whole, hasWalls]); // eslint-disable-line react-hooks/exhaustive-deps
  // The review panel checks the building in 3D even while its plan is on the table.
  const solid = useMemo(() => (bim ?? (tab === 'review' && whole?.is2D && hasWalls ? bimTo3D(whole) : whole && !whole.is2D ? whole : null)), [bim, tab, whole, hasWalls]);
  const in3d = !!bim;
  const [sunOn, setSunOn] = useState(false), sky = useRef<Sky | null>(null), shown3d = bim ?? (model && !model.is2D ? model : null);
  const canTest = !!model && (hasWalls || (!model.is2D && !isBim && model.meshes.length > 0));
  const [review, setReview] = useState(false);
  const spatial = bim ?? model;
  const overlaps = useMemo(() => review && spatial ? findOverlaps(spatial.meshes) : null, [review, spatial]);
  const selectedEl = (bim ?? model)?.elements.find(e => e.id === selected) ?? null;
  // Schedules and checks follow the model: recomputed on every edit, never typed.
  const hasBim = !!model?.is2D && model.entities.some(e => e.type === 'wall' || e.type === 'insert' || e.type === 'room');
  const tables: Table[] = useMemo(() => model?.is2D && hasBim ? allSchedules(model).map(t => (floors.length > 1 && floor ? { ...t, title: `${t.title}, ${floor.name}` } : t)) : [], [model, hasBim, floor?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  const rooms = useMemo(() => model?.is2D && hasWalls ? detectRooms(model.entities) : [], [model, hasWalls]);
  const adaFindings: Finding[] = useMemo(() => model?.is2D && hasBim ? runChecks(model) : [], [model, hasBim]);
  const homeFindings: Finding[] = useMemo(() => model?.is2D && rooms.length ? runHomeChecks(model, rooms) : [], [model, rooms]);
  const findings: Finding[] = useMemo(() => [...adaFindings, ...homeFindings], [adaFindings, homeFindings]);
  const guideProgram = model?.meta.guideProgram ? PROGRAMS.find(x => x.id === model.meta.guideProgram) ?? null : null;
  const guideAccessible = model?.meta.guideAccessible === '1';
  // The guide judges a home by the home checks; wheelchair checks join when the home is meant to be accessible.
  const guideFindings: Finding[] = useMemo(() => guideAccessible ? findings : homeFindings, [guideAccessible, findings, homeFindings]);
  // The drafting rail (components/workspace/useToolRail.tsx): starter tools, plus the ones this drawing
  // calls for or this person has used. DraftView keeps its own "+N" toggle.
  const railDoc = useMemo(() => model?.is2D ? { model, rooms } as CadToolDoc : null, [model, rooms]);
  const toolRail = useToolRail<CadToolDoc>(ARCH, railDoc, draftSel, level, getToken);
  const rail = useMemo(() => railDoc ? { visible: toolRail.visible as Set<DraftTool>, fresh: toolRail.fresh as Map<DraftTool, string> } : null, [railDoc, toolRail.visible, toolRail.fresh]);
  const suggestion = toolRail.suggestion;
  const onToolUsed = useCallback((t: DraftTool) => toolRail.used(t), [toolRail.used]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ask Aria's "Show me" picks a drafting tool, the same way Aria's hint card does.
  // Ask Aria knows the drawing: walls, rooms and sizes, doors and windows, the guide step, failed checks.
  useRoomState(ARCH, useMemo(() => cadRoomState({ model, rooms, findings: guideFindings, guide: { program: guideProgram, seen3d, ack: guideAck }, level: guideLevel, view: in3d ? '3D' : model?.is2D ? '2D drawing' : '3D model' }),
    [model, rooms, guideFindings, guideProgram, seen3d, guideAck, guideLevel, in3d]));
  useToolRunner(ARCH, id => { if (!model?.is2D || in3d) return false; setPlacing(null); setToolRequest(r => ({ tool: id as DraftTool, n: (r?.n ?? 0) + 1 })); return true; });
  const setMeta = (k: string, v: string) => { if (model) commit({ ...model, meta: { ...model.meta, [k]: v } }); };
  const placeItem = (id: string) => { const it = itemById(id); if (!it || !model) return; const params = defaultParams(it); setPlacing({ block: makeBlock(it, params, model.units), layer: it.layer, label: it.name, item: { id: it.id, params } }); };
  const sendTable = async (t: Table) => { if (!onSendTable) return; setBusy(`Adding the ${t.title.toLowerCase()}…`); try { await onSendTable(t.title, [t.columns, ...t.rows]); setSent(`${t.title} added to the document.`); } catch (e: any) { setError(e?.message || String(e)); } finally { setBusy(''); } };

  const toggle = (set: Set<string>, key: string, apply: (s: Set<string>) => void) => { const n = new Set(set); n.has(key) ? n.delete(key) : n.add(key); apply(n); };

  const download = (name: string, data: BlobPart, type: string) => { const url = URL.createObjectURL(new Blob([data], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); };

  const send = async () => {
    if (!model || !onSendToTela || (!source && !edited)) return;
    setBusy('Adding to your document…');
    // An edited drawing (or a new one) is kept as DXF: that file is what reopens later.
    const src = edited || !source ? { name: model.name.replace(/\.[^.]+$/, '') + '.dxf', bytes: new TextEncoder().encode(writeDxf(model, whole ?? model)) } : source;
    try { await onSendToTela(edited ? { ...model, format: 'dxf', name: src.name } : model, src); setSent('Added to the document.'); } catch (e: any) { setError(e?.message || String(e)); } finally { setBusy(''); }
  };

  // ── review ──
  const picked = useMemo(() => {
    if (selectedEl?.guid) return { parts: [selectedEl.guid], name: selectedEl.name };
    if (!model?.is2D || in3d) return { parts: [], name: '' }; const walls = model.entities.filter(e => e.type === 'wall');
    const parts = draftSel.map(i => model.entities[i]).filter(e => e?.type === 'wall').map(e => guidFor(nameOf.wall(floorId, e, walls.indexOf(e as any)))); return { parts, name: parts.length === 1 ? 'the wall you picked' : `${parts.length} walls` };
  }, [selectedEl, model, in3d, draftSel, floorId]);
  // Our own 3D model shares its origin with the IFC file, so a saved view opens in the same place elsewhere.
  const look = async (): Promise<{ camera?: IssueCamera; picture?: Uint8Array }> => {
    const t = three.current; if (!t || !(bim || (model && !model.is2D))) return {};
    const blob = await new Promise<Blob | null>(r => t.gl.domElement.toBlob(r, 'image/png')), picture = blob ? new Uint8Array(await blob.arrayBuffer()) : undefined; if (!bim) return { picture };
    const k = MM_PER_UNIT[bim.units] / 1000, z = (v: THREE.Vector3, s = 1): [number, number, number] => [v.x * s, -v.z * s, v.y * s];
    return { picture, camera: { eye: z(t.camera.position, k), dir: z(t.camera.getWorldDirection(new THREE.Vector3())), up: z(t.camera.up.clone().applyQuaternion(t.camera.quaternion)), fov: Math.round(t.camera.fov) } };
  };
  const showPart3 = (guid: string) => { const e = solid?.elements.find(x => x.guid === guid); if (!e) return; if (whole?.is2D && !view3d) { setView3d(true); setView('iso'); setViewNonce(n => n + 1); } setSelected(e.id); };
  const goIssue = (i: Issue) => {
    if (i.parts[0]) showPart3(i.parts[0]); if (!i.camera || !whole?.is2D || !hasWalls) return; setView3d(true); const c = i.camera, k = 1000 / MM_PER_UNIT[whole.units];
    setTimeout(() => { const t = three.current; if (!t) return; const eye = new THREE.Vector3(c.eye[0] * k, c.eye[2] * k, -c.eye[1] * k), dir = new THREE.Vector3(c.dir[0], c.dir[2], -c.dir[1]).normalize(), far = Math.max(1, t.controls?.target ? eye.distanceTo(t.controls.target) : 1000); t.camera.position.copy(eye); t.controls?.target.copy(eye.clone().add(dir.multiplyScalar(far))); t.controls?.update(); }, view3d ? 0 : 400);
  };
  const compare = async (f: File) => { if (!whole || !model) return {}; const old = await importCadFile(f.name, new Uint8Array(await f.arrayBuffer()), browserEngines); if (old.is2D !== whole.is2D) throw new Error('Compare a plan with a plan, or a model with a model.'); if (!whole.is2D) return { model: compareModels(whole, old) }; const d = compareDrawings(model, floorId ? levelView(old, floorId) : old); setView3d(false); setChanges(d); return { drawing: d }; };
  const overlapIssue = (a: any, b: any) => { if (!whole || !spatial) return; const g = [a, b].map(x => spatial.elements.find(e => e.id === x.elementId)?.guid).filter((x): x is string => !!x); let by = ''; try { by = localStorage.getItem('plajah.cad.author') ?? ''; } catch { /* storage blocked */ } commitWhole({ ...whole, issues: [...(whole.issues ?? []), { id: newId(), title: `${a.name || a.id} overlaps ${b.name || b.id}`, text: 'Found by the overlap check, which compares bounding boxes. Look at it in section before acting.', status: 'Open', kind: 'Clash', by: by || 'Reviewer', at: new Date().toISOString(), parts: g, replies: [] }] }); setTab('review'); };

  // Portal to <body>: inside the app the workspace column is its own stacking context, so a
  // fixed room rendered in place would sit under the app's sidebar.
  return createPortal(
    <div className="fixed inset-0 z-[200] flex flex-col" style={{ background: C.bg, color: C.text, fontFamily: 'Inter, system-ui, sans-serif', colorScheme: 'dark' }}
      onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f) void onFile(f); }}>
      <input ref={fileRef} type="file" accept={`${CAD_ACCEPT},image/*,.tif,.tiff,.json`} className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} data-testid="cad-file-input"/>

      {/* Top bar */}
      <header className="flex items-center gap-2 px-3 h-12 shrink-0 overflow-x-auto cad-bar" style={{ borderBottom: `1px solid ${C.line}`, background: C.panel }}>
        <div className="flex items-center gap-2 pr-3 mr-1" style={{ borderRight: `1px solid ${C.line}` }}>
          <div className="w-7 h-7 rounded-lg grid place-items-center" style={{ background: 'linear-gradient(135deg,#0ea5e9,#6366f1)' }}><Ruler size={15} color="#fff"/></div>
          <div className="leading-tight cad-title"><div className="text-[13px] font-bold">CAD &amp; BIM</div><div className="text-[10px]" style={{ color: C.dim }}>{model ? model.name : 'Open a drawing or model'}</div></div>
        </div>
        <button className="cad-btn" onClick={() => fileRef.current?.click()}><FolderOpen size={14}/><span className="cad-label">Open</span></button>
        <button className="cad-btn" onClick={startNew} data-testid="cad-new"><FilePlus size={14}/><span className="cad-label">New drawing</span></button>
        <button className={`cad-btn${part ? ' cad-on' : ''}`} onClick={() => showPart(part?.def ?? MECH_PARTS[0], part?.params ?? mechDefaults(MECH_PARTS[0]), true)} data-testid="cad-parts-open" title="Standard mechanical parts: fasteners, bearings, gears, framing"><Cog size={14}/><span className="cad-label">Parts</span></button>
        <button className="cad-btn" onClick={() => setDialog('assembly')} data-testid="cad-assembly-open" title="Put parts together with hinges, slides and screws, and see them move"><Link2 size={14}/><span className="cad-label">Assembly</span></button>
        {!routeDesign && <button className="cad-btn" onClick={() => setDialog('route')} title="Lay out a road, railway or bridge" data-testid="cad-route-open"><Route size={14}/><span className="cad-label">Road or rail</span></button>}
        <button className="cad-btn" onClick={() => setDialog('find')} data-testid="cad-archive" title="Historic drawings and 3D scans from the Library of Congress, Wikimedia Commons, the Smithsonian and NASA"><Landmark size={14}/><span className="cad-label">Archives</span></button>
        {model && <>
          {!model.is2D && undoStack.current[undoStack.current.length - 1]?.is2D && <button className="cad-btn" onClick={undo} title="Go back to the drawing this was built from" data-testid="cad-back"><Undo2 size={14}/><span className="cad-label">Back to the drawing</span></button>}
          <div className={`${model.is2D && !in3d ? 'hidden' : 'flex'} items-center rounded-lg overflow-hidden ml-1 shrink-0`} style={{ border: `1px solid ${C.line}` }}>
            {(model.is2D && !in3d ? [] as ViewDir[] : ['iso', 'top', 'front', 'right'] as ViewDir[]).map(v => <button key={v} onClick={() => { setView(v); setViewNonce(n => n + 1); }} className="px-2.5 h-8 text-[11px] font-semibold capitalize" style={{ background: view === v ? 'rgba(125,211,252,.16)' : 'transparent', color: view === v ? C.accent : C.dim }}>{v === 'iso' ? '3D' : model.is2D && !in3d ? 'Fit' : v}</button>)}
          </div>
          <button className="cad-btn" onClick={() => setImperial(x => !x)} title="Switch metric / imperial">{imperial ? 'Imperial' : 'Metric'}</button>
          {(hasWalls || (view3d && model.is2D)) && <button className={`cad-btn${view3d ? ' cad-on' : ''}`} onClick={() => { setView3d(x => !x); if (!view3d) setSeen3d(true); setSelected(null); setSection(null); setMeasuring(false); setView('iso'); setViewNonce(n => n + 1); }} title="See the walls, doors, windows and floors in 3D" data-testid="cad-3d"><Building2 size={14}/><span className="cad-label">{view3d ? 'Plan' : '3D'}</span></button>}
          {hasWalls && <button className="cad-btn" onClick={() => download(model.name.replace(/\.[^.]+$/, '') + '.ifc', writeIfc(whole!), 'application/x-step')} title="Export IFC4 for Revit, ArchiCAD, BIMcollab and other BIM tools" data-testid="cad-ifc"><Download size={14}/><span className="cad-label">IFC</span></button>}
          {hasWalls && <button className="cad-btn" onClick={() => setDialog('cobie')} title="The COBie workbook a building's owner gets at handover: rooms, doors, windows and fittings" data-testid="cad-cobie-open"><Download size={14}/><span className="cad-label">Handover</span></button>}
          {routeDesign && <><button className="cad-btn" onClick={() => setDialog('route')} data-testid="cad-route-edit"><Route size={14}/><span className="cad-label">Edit the route</span></button><button className="cad-btn" onClick={() => void saveRoute()} title="Export IFC 4.3 with the alignment, for Civil 3D, OpenRoads and other BIM tools" data-testid="cad-route-ifc"><Download size={14}/><span className="cad-label">IFC 4.3</span></button></>}
          {!model.is2D && model.meshes.length > 0 && <button className="cad-btn" onClick={downloadStl} title="Export STL (millimetres) for 3D printing or CAM" data-testid="cad-stl"><Download size={14}/><span className="cad-label">STL</span></button>}
          {!model.is2D && model.meshes.length > 0 && <button className="cad-btn" onClick={() => void downloadStep()} disabled={!!busy} title="Export STEP for other CAD programs" data-testid="cad-step"><Download size={14}/><span className="cad-label">STEP</span></button>}
          {(!model.is2D || in3d) && <button className={`cad-btn${measuring ? ' cad-on' : ''}`} onClick={() => setMeasuring(x => !x)} title="Click two points to measure" data-testid="cad-measure"><Crosshair size={14}/><span className="cad-label">Measure</span></button>}
          {(!model.is2D || in3d) && <button className={`cad-btn${section ? ' cad-on' : ''}`} onClick={() => setSection(s => s ? null : { axis: isBim || in3d ? 'y' : 'z', t: 0.5 })} title="Cut the model open" data-testid="cad-section"><Scissors size={14}/><span className="cad-label">Section</span></button>}
          {shown3d && !!shown3d.meshes.length && <button className={`cad-btn${sunOn ? ' cad-on' : ''}`} aria-pressed={sunOn} onClick={() => setSunOn(x => !x)} title="See where the sun and shadows fall, any day of the year" data-testid="cad-sun"><Sun size={14}/><span className="cad-label">Sun</span></button>}
          {section && (!model.is2D || in3d) && <div className="flex items-center gap-1.5 h-8 px-2 rounded-lg shrink-0" style={{ border: `1px solid ${C.line}` }}>
            {(['x', 'y', 'z'] as const).map(a => <button key={a} onClick={() => setSection({ ...section, axis: a })} className="w-6 h-6 rounded text-[11px] font-bold uppercase" style={{ background: section.axis === a ? 'rgba(125,211,252,.16)' : 'transparent', color: section.axis === a ? C.accent : C.dim }} title={a === 'y' ? 'Plan cut (height)' : `Cut along ${a.toUpperCase()}`}>{a}</button>)}
            <input type="range" min={0} max={1} step={0.005} value={section.t} onChange={e => setSection({ ...section, t: +e.target.value })} className="w-28 accent-sky-400" aria-label="Section position" data-testid="cad-section-slider"/>
          </div>}
          <div className="flex-1"/>
          {canTest && <button className="cad-btn" onClick={() => setDialog('test')} title={hasWalls ? 'See this building in wind and shaking' : 'Hold it, push it, and see where it gives way'} data-testid="cad-simulate"><Activity size={14}/><span className="cad-label">Simulate</span></button>}
          {model.is2D && <button className="cad-btn" onClick={() => setDialog('sheets')} title="Lay the drawing out on paper at scale, with a title, scale bars and a north arrow" data-testid="cad-sheets-open"><FileText size={14}/><span className="cad-label">Sheets</span></button>}
          {model.is2D && <button className="cad-btn" onClick={() => download(model.name.replace(/\.[^.]+$/, '') + '.dxf', writeDxf(model, whole!), 'image/vnd.dxf')}><Download size={14}/><span className="cad-label">DXF</span></button>}
          {model.is2D && <button className="cad-btn" onClick={() => download(model.name.replace(/\.[^.]+$/, '') + '.svg', drawingToSvg(model, { hiddenLayers, background: '#ffffff', mono: '#111111' }), 'image/svg+xml')}><Download size={14}/><span className="cad-label">SVG</span></button>}
          {onSendToTela && <button className="cad-btn cad-primary" onClick={() => void send()} disabled={!!busy} data-testid="cad-send"><FilePlus2 size={14}/><span className="cad-label">Add to document</span></button>}
        </>}
        {!model && <div className="flex-1"/>}
        {model && narrow && <>
          <button className={`cad-btn${drawer === 'tree' ? ' cad-on' : ''}`} onClick={() => setDrawer(d => d === 'tree' ? null : 'tree')} aria-label="Model and layers"><ListTree size={14}/></button>
          <button className={`cad-btn${drawer === 'info' ? ' cad-on' : ''}`} onClick={() => setDrawer(d => d === 'info' ? null : 'info')} aria-label="File information"><Info size={14}/></button>
        </>}
        {onClose && <button className="cad-btn" onClick={onClose} aria-label="Close"><X size={15}/></button>}
      </header>

      <div className="flex-1 min-h-0 flex relative">
        {/* Left: layers / tree */}
        {model && (!narrow || drawer === 'tree') && <aside className={narrow ? 'absolute left-0 top-0 bottom-0 z-20 flex flex-col min-h-0 shadow-2xl' : `${tab === 'guide' || tab === 'library' || tab === 'schedules' || tab === 'parts' || tab === 'make' || tab === 'review' || (tab === 'layers' && model.is2D) ? 'w-80' : 'w-64'} shrink-0 flex flex-col min-h-0`} style={{ width: narrow ? 'min(300px, 86vw)' : undefined, borderRight: `1px solid ${C.line}`, background: C.panel }}>
          <div className="flex" style={{ borderBottom: `1px solid ${C.line}` }}>
            {(model.is2D ? (in3d ? ['guide', 'tree', 'layers', 'library', 'schedules', 'make', 'review'] as const : ['guide', 'layers', 'library', 'schedules', 'make', 'review'] as const) : part ? ['parts', 'tree', 'make', 'review'] as const : model.layers.length ? ['tree', 'layers', 'make', 'review'] as const : ['tree', 'make', 'review'] as const).map(t => <button key={t} onClick={() => setTab(t)} title={TAB_NAMES[t]} aria-label={TAB_NAMES[t]} aria-pressed={tab === t} className={`${tab === t ? 'px-2.5' : 'flex-1'} min-w-0 h-10 text-[12px] font-bold flex items-center justify-center gap-1.5`} style={{ color: tab === t ? C.accent : C.dim, borderBottom: tab === t ? `2px solid ${C.accent}` : '2px solid transparent' }}>{t === 'guide' ? <><GraduationCap size={16}/>{tab === t && 'Aria'}</> : t === 'tree' ? <><ListTree size={16}/>{tab === t && 'Model'}</> : t === 'library' ? <><Armchair size={16}/>{tab === t && 'Library'}</> : t === 'parts' ? <><Cog size={16}/>{tab === t && 'Parts'}</> : t === 'make' ? <><Factory size={16}/>{tab === t && 'Make'}</> : t === 'review' ? <><MessagesSquare size={16}/>{tab === t && 'Review'}</> : t === 'schedules' ? <><ClipboardList size={16}/>{tab === t && 'Schedules'}{findings.some(f => f.status === 'fail') ? <span className="ml-0.5 px-1 rounded text-[9px]" style={{ background: '#f8717133', color: '#f87171' }}>{findings.filter(f => f.status === 'fail').length}</span> : null}</> : <><Layers size={16}/>{tab === t && (model.is2D ? 'Layers' : `Layers (${model.layers.length})`)}</>}</button>)}
          </div>
          <div className="flex-1 overflow-auto p-1.5 text-[12px]">
            {tab === 'layers' && model.is2D && whole && <>
              <UnderlayPanel model={whole} active={sheetId} onActive={setSheetId} onChange={setSheets} onTool={t => { if (view3d) setView3d(false); setPlacing(null); setToolRequest(r => ({ tool: t, n: (r?.n ?? 0) + 1 })); if (narrow) setDrawer(null); }} onFind={() => setDialog('find')} onPicture={addPicture} onScan={f => setDialog({ scan: f })} onSee={() => setViewNonce(n => n + 1)} onBuild={id => { setSheetId(id); setDialog('build'); }}/>
              <LevelsPanel whole={whole} at={floorId} onAt={id => { setLevelAt(id); setDraftSel([]); setChanges(null); }} onChange={commitWhole} fmt={d => fmtLen(d * MM_PER_UNIT[whole.units], imperial, true)}/>
              <h3 className="text-[13px] font-bold mt-4 mb-1.5 px-1 text-white">Layers</h3></>}
            {tab === 'layers' && model.is2D && <form className="flex gap-1 px-1 pb-1.5" onSubmit={e => { e.preventDefault(); addLayer(); }}><input value={newLayer} onChange={e => setNewLayer(e.target.value)} placeholder="New layer name" aria-label="New layer name" className="flex-1 min-w-0 h-7 rounded-md bg-white/5 border border-white/10 px-2 text-[11px] text-white"/><button className="cad-btn" style={{ height: 28 }} type="submit" disabled={!newLayer.trim()}>Add</button></form>}
            {tab === 'layers' && (model.layers.length ? model.layers.map(l => {
              const hidden = hiddenLayers.has(l.name) || !l.visible;
              return <div key={l.name} className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-white/5">
                <span className="w-3 h-3 rounded-sm shrink-0" style={{ background: l.color, border: '1px solid rgba(255,255,255,.25)' }}/>
                <button className="flex-1 min-h-6 truncate text-left" style={{ opacity: hidden ? 0.45 : 1, color: model.is2D && currentLayer === l.name ? '#7dd3fc' : undefined, fontWeight: model.is2D && currentLayer === l.name ? 700 : 400 }} onClick={() => model.is2D && setCurrentLayer(l.name)} title={model.is2D ? 'Make this the current layer' : undefined}>{l.name}{model.is2D && currentLayer === l.name ? '  ·  current' : ''}</button>
                <button onClick={() => toggle(hiddenLayers, l.name, setHiddenLayers)} className="w-6 h-6 grid place-items-center shrink-0" style={{ color: C.dim }} aria-label={`Toggle ${l.name}`}>{hidden ? <EyeOff size={13}/> : <Eye size={13}/>}</button>
              </div>;
            }) : <div className="p-3" style={{ color: C.dim }}>No layers in this file.</div>)}
            {tab === 'guide' && model.is2D && <GuidePanel model={model} rooms={rooms} findings={guideFindings} level={level} onLevel={setGuideLevel} onFinished={() => updateProfile(p => finishPath(p, ARCH, HOME_PATH.id))}
              program={guideProgram} onProgram={pr => setMeta('guideProgram', pr.id)} accessible={guideAccessible} onAccessible={on => setMeta('guideAccessible', on ? '1' : '')}
              seen3d={seen3d} ack={guideAck} onAck={() => setGuideAck(true)} imperial={imperial}
              onLot={spec => { commit(addLot(model, spec)); setViewNonce(n => n + 1); }} onShell={(w, d) => { commit(addShell(model, w, d)); setViewNonce(n => n + 1); }}
              onTool={t => { setPlacing(null); setToolRequest(r => ({ tool: t, n: (r?.n ?? 0) + 1 })); }} onPlace={placeItem}
              onView3d={() => { setView3d(true); setSeen3d(true); setSelected(null); setSection(null); setView('iso'); setViewNonce(n => n + 1); }}
              onPickFinding={f => { if (view3d) setView3d(false); if (f.entityIndex !== undefined) setDraftSel([f.entityIndex]); }} placingLabel={placing?.label}/>}
            {tab === 'review' && whole && <ReviewPanel solid={solid} issues={whole.issues ?? []} onIssues={issues => commitWhole({ ...whole, issues: issues.length ? issues : undefined })} picked={picked} look={look} onGo={goIssue} onPart={showPart3} onFile={download} onCompare={compare} onClearCompare={() => setChanges(null)} name={whole.name.replace(/\.[^.]+$/, '')}/>}
            {tab === 'make' && <MakePanel model={model} getToken={getToken}/>}
            {tab === 'parts' && part && <MechPartsPanel current={part.def} params={part.params} onPick={d => showPart(d, mechDefaults(d), true)} onParams={pr => showPart(part.def, pr, false)}/>}
            {tab === 'schedules' && model.is2D && <SchedulesPanel tables={tables} findings={findings} drawingName={model.name} onSendTable={onSendTable ? t => void sendTable(t) : undefined} onPickFinding={f => { if (f.entityIndex !== undefined) setDraftSel([f.entityIndex]); }}/>}
            {tab === 'library' && model.is2D && <LibraryPanel model={model} currentLayer={currentLayer} onPlace={pl => setPlacing(pl)} onLoadBlocks={f => void loadBlocks(f)} placingLabel={placing?.label}/>}
            {tab === 'tree' && <ElementTree model={bim ?? model} hidden={hiddenEls} selected={selected} onSelect={setSelected} onToggle={id => toggle(hiddenEls, id, setHiddenEls)}/>}
          </div>
        </aside>}

        {/* Viewport */}
        <main className="flex-1 min-w-0 relative">
          {model ? (in3d && bim
            ? <ModelView sky={sunOn ? sky : undefined} grab={three} model={bim} hiddenLayers={NO_LAYERS} hiddenEls={hiddenEls} selected={selected} onSelect={setSelected} view={view} nonce={viewNonce} measuring={measuring} section={section} fmt={d => fmtLen(d * MM_PER_UNIT[model.units], imperial, large)}/>
            : model.is2D
            ? <DraftView key={floorId} sheet={sheetId} onSheet={(u, undoable) => setSheets((whole?.underlays ?? []).map(x => (x.id === u.id ? u : x)), undoable)} onSheetSize={sheetSize} below={below} changes={changes} model={model} hiddenLayers={hiddenLayers} currentLayer={model.layers.some(l => l.name === currentLayer) ? currentLayer : '0'} fitNonce={viewNonce}
                fmt={d => fmtLen(d * MM_PER_UNIT[model.units], imperial, large)} fmtArea={a => fmtArea(a * u2, imperial, large)}
                onChange={next => commit(next)} onUndo={undo} onRedo={redo} selection={draftSel} setSelection={setDraftSel}
                layers={model.layers.map(l => l.name)} onSetLayer={layer => { if (draftSel.length) commit(setLayer(model, draftSel, layer)); else setCurrentLayer(layer); }}
                placing={placing} onStopPlacing={() => setPlacing(null)} toolRequest={toolRequest} rail={rail} onToolUsed={onToolUsed} findings={showChecks ? findings : []} showChecks={showChecks} onToggleChecks={() => setShowChecks(x => !x)} failCount={findings.filter(f => f.status === 'fail').length}/>
            : <ModelView sky={sunOn ? sky : undefined} grab={three} model={model} hiddenLayers={hiddenLayers} hiddenEls={hiddenEls} selected={selected} onSelect={setSelected} view={view} nonce={viewNonce} measuring={measuring} section={section} fmt={d => fmtLen(d * MM_PER_UNIT[model.units], imperial, large)}/>)
            : <EmptyState onOpen={() => fileRef.current?.click()} onNew={startNew} onGuided={startGuided} onParts={() => showPart(MECH_PARTS[0], mechDefaults(MECH_PARTS[0]), true)} onAssembly={() => setDialog('assembly')} onArchive={() => setDialog('find')} dragging={dragging}/>}
          {sunOn && shown3d && !!shown3d.meshes.length && (in3d || !model?.is2D) && <SunPanel sky={sky} model={shown3d} onClose={() => setSunOn(false)}/>}
          {busy && <div className="absolute inset-0 grid place-items-center" style={{ background: 'rgba(13,12,18,.6)' }}><div className="px-4 py-2.5 rounded-xl text-[13px] font-semibold" style={{ background: C.panel, border: `1px solid ${C.line}` }} data-testid="cad-busy">{busy}</div></div>}
          {error && <div role="alert" className="absolute top-3 left-1/2 -translate-x-1/2 max-w-[560px] px-4 py-2.5 rounded-xl text-[12px] flex gap-2 items-start" style={{ background: '#2a1416', border: '1px solid rgba(248,113,113,.4)', color: '#fecaca' }}><AlertTriangle size={14} className="shrink-0 mt-0.5"/><span className="flex-1">{error}</span><button onClick={() => setError('')}><X size={13}/></button></div>}
          {suggestion && model.is2D && !in3d && <AriaToolHint tool={suggestion} level={level} testid="cad-aria-hint" onDismiss={toolRail.dismiss} onTry={() => { setPlacing(null); setToolRequest(r => ({ tool: suggestion.id as DraftTool, n: (r?.n ?? 0) + 1 })); }}/>}
          {sent && <div className="absolute top-3 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl text-[12px] flex gap-2 items-center" style={{ background: '#0f2a1d', border: '1px solid rgba(52,211,153,.4)', color: '#a7f3d0' }}><CheckCircle2 size={14}/>{sent}</div>}
        </main>

        {/* Right: info + properties */}
        {model && (!narrow || drawer === 'info') && <aside className={narrow ? 'absolute right-0 top-0 bottom-0 z-20 overflow-auto p-3 text-[12px] space-y-4 shadow-2xl' : 'w-72 shrink-0 overflow-auto p-3 text-[12px] space-y-4'} style={{ width: narrow ? 'min(300px, 86vw)' : undefined, borderLeft: `1px solid ${C.line}`, background: C.panel }} data-testid="cad-info">
          <Section title="File">
            <Row k="Name" v={model.name.replace(/\.[^.]+$/, '')}/>
            <Row k="Format" v={CAD_FORMATS[model.format].label}/>
            <Row k="Read by" v={engine ? `${engine.name} · ${engine.licence}` : model.engine}/>
            {model.meta.credit && <Row k="Credit" v={model.meta.credit}/>}
            {model.meta.schema && <Row k="Schema" v={model.meta.schema}/>}
            {model.meta.version && <Row k="Version" v={model.meta.version}/>}
            <Row k="Units" v={model.units === 'unitless' ? 'Not set in file' : model.units}/>
            {model.meta.readMs && <Row k="Read in" v={`${model.meta.readMs} ms`}/>}
          </Section>
          <Section title="Size">
            <Row k="Width (X)" v={fmtLen(sizeMm[0], imperial, large)}/>
            <Row k={isZUp(model) || model.is2D ? 'Depth (Y)' : 'Height (Y)'} v={fmtLen(sizeMm[1], imperial, large)}/>
            {!model.is2D && <Row k={isZUp(model) ? 'Height (Z)' : 'Depth (Z)'} v={fmtLen(sizeMm[2], imperial, large)}/>}
          </Section>
          <Section title="Contents">
            {model.is2D ? <>
              <Row k="Entities" v={model.entities.length.toLocaleString()}/>
              <Row k="Blocks" v={model.blocks.length.toLocaleString()}/>
            </> : <>
              <Row k="Elements" v={model.elements.length.toLocaleString()}/>
              <Row k="Triangles" v={(stats?.triangles ?? 0).toLocaleString()}/>
            </>}
          </Section>
          {stats && !model.is2D && !isBim && <Section title="Print check">
            <Row k="Closed (watertight)" v={stats.watertight ? 'Yes' : `No · ${stats.openEdges.toLocaleString()} open edges`} good={stats.watertight}/>
            <Row k="Surface area" v={fmtArea(stats.area * u2, imperial, large)}/>
            <Row k="Volume" v={stats.watertight ? fmtVol(stats.volume * u3, imperial, large) : 'Needs a closed mesh'}/>
          </Section>}
          {!model.is2D && !isBim && model.elements.length > 1 && <Section title="Assembly">
            <AssemblyTools model={model} moving={selected} commit={commit} undo={undo} redo={redo}/>
          </Section>}
          {spatial && spatial.meshes.length > 1 && <Section title="Overlap review">
            <button className="cad-btn" onClick={() => setReview(!review)}>{review ? 'Close review' : 'Check all parts'}</button>
            {overlaps && <>
              <p className="my-2">{overlaps.pairs.length} possible overlaps{overlaps.truncated ? ' (partial scan)' : ''}. Bounding boxes include hidden parts. Verify intersections in section view.</p>
              {overlaps.pairs.map(({ a, b, depth }, i) => <div key={i} className="py-1 border-t border-white/10">
                {[a,b].map(part => <button key={part.id} className="block truncate w-full text-left hover:underline" disabled={!part.elementId}
                  onClick={() => setSelected(part.elementId!)}>{part.name || part.id}</button>)}
                <PairCheck a={a} b={b}/>
                <button className="cad-btn my-1" onClick={() => overlapIssue(a, b)}>Make it an issue</button>
                <span style={{ color: C.dim }}>{depth.map(n => fmtLen(n * MM_PER_UNIT[spatial.units], imperial, large)).join(' x ')}</span>
              </div>)}
            </>}
          </Section>}
          {selectedEl && <Section title="Selected">
            <Row k="Class" v={selectedEl.cls}/>
            <Row k="Name" v={selectedEl.name}/>
            {Object.entries(selectedEl.props).map(([set, props]) => <div key={set} className="mt-2">
              <div className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: C.accent }}>{set}</div>
              {Object.entries(props).map(([k, v]) => <Row key={k} k={k} v={v === null ? '—' : String(v)}/>)}
            </div>)}
          </Section>}
          {model.warnings.length > 0 && <Section title="Notes">
            {model.warnings.map((w, i) => <div key={i} className="flex gap-1.5 py-0.5" style={{ color: '#fcd34d' }}><AlertTriangle size={12} className="shrink-0 mt-0.5"/>{w}</div>)}
          </Section>}
        </aside>}
      </div>
      {dialog === 'find' && <Dialog title="Drawings and scans from the archives" onClose={() => setDialog(null)} host={roomHost} testid="cad-find"><div className="flex-1 overflow-auto p-4 md:p-6" style={{ background: 'var(--pj-bg, #0d0c12)' }}><DrawingsLibrary field="architecture" onUse={d => void useDrawing({ name: d.title === d.subject ? d.title : `${d.title}, ${d.subject}`.slice(0, 200), full: d.full, image: d.image, model: d.model, paper: d.paper, size: d.size, credit: d.credit, rights: d.rights, pageUrl: d.pageUrl }, whole?.is2D ? whole : null)}/></div></Dialog>}
      {dialog === 'build' && whole && buildSheet && <BuildFromDrawing sheet={buildSheet} whole={whole} below={below?.entities.some(e => e.type === 'wall') ? { name: floors[floors.findIndex(l => l.id === floorId) - 1].name, walls: below.entities } : undefined} wallHeight={storeyHeight(whole, floorId)} fmt={d => fmtLen(d * MM_PER_UNIT[whole.units], imperial, true)} fmtSmall={d => fmtLen(d * MM_PER_UNIT[whole.units], imperial, false)} host={roomHost} onClose={() => setDialog(null)} onScale={u => { if (u) { setSheets((whole.underlays ?? []).map(x => (x.id === u.id ? u : x))); return; } setDialog(null); setSheetId(buildSheet.id); if (view3d) setView3d(false); setToolRequest(r => ({ tool: 'calibrate', n: (r?.n ?? 0) + 1 })); if (narrow) setDrawer(null); }}
        onWalls={w => { setDialog(null); if (!model) return; commit({ ...model, entities: [...model.entities, ...w], layers: model.layers.some(l => l.name === 'A-WALL') ? model.layers : [...model.layers, { name: 'A-WALL', color: '#ffffff', visible: true }] }); setDraftSel([]); setSent(`Built ${w.length} wall${w.length === 1 ? '' : 's'} from the sheet. Undo takes them out.`); setSeen3d(true); setView3d(true); setView('iso'); setViewNonce(n => n + 1); }}
        onPart={(m, notes) => { setDialog(null); undoStack.current.push(whole); redoStack.current = []; const made = { ...m, meta: { ...m.meta, ...(buildSheet.credit ? { credit: [buildSheet.credit, buildSheet.rights].filter(Boolean).join('. ') } : {}), ...(buildSheet.pageUrl ? { sourceUrl: buildSheet.pageUrl } : {}) }, warnings: [...m.warnings, ...notes] }; setPart(null); setModel(made); setSource({ name: `${m.name.replace(/[\\/:*?"<>|]/g, '')}.stl`, bytes: writeStl(m.meshes, m.name) }); setEdited(false); setTab('tree'); setView3d(false); setView('iso'); setViewNonce(n => n + 1); setSent(notes[0] ?? 'Built from the sheet. Undo brings your drawing back.'); }}/>}
      {dialog === 'test' && whole && model && <React.Suspense fallback={null}><TestIt model={hasWalls ? whole : model} building={hasWalls} imperial={imperial || whole.units === 'in' || whole.units === 'ft'} host={roomHost} onClose={() => setDialog(null)}/></React.Suspense>}
      {dialog === 'cobie' && whole && <React.Suspense fallback={null}><Handover model={whole} host={roomHost} onFile={download} onClose={() => setDialog(null)} onSave={s => { if (s !== whole.meta.handover) { setModel({ ...whole, meta: { ...whole.meta, handover: s } }); setEdited(true); } }}/></React.Suspense>}
      {dialog === 'route' && <React.Suspense fallback={null}><RouteDesigner start={routeDesign} line={pickedLine()} host={roomHost} onClose={() => setDialog(null)} onBuild={r => void buildTheRoute(r)}/></React.Suspense>}
      {dialog === 'assembly' && <React.Suspense fallback={null}><AssemblyRoom host={roomHost} start={asmStart} file={asmFile} model={whole && !whole.is2D ? whole : null} onFile={download} onSendTable={onSendTable} onClose={() => { setDialog(null); setAsmFile(null); setAsmStart(undefined); }} onModel={m => { setDialog(null); setAsmFile(null); setAsmStart(undefined); undoStack.current = whole ? [...undoStack.current, whole] : []; redoStack.current = []; setPart(null); setModel(m); setSource({ name: m.name, bytes: writeStl(m.meshes, m.name) }); setEdited(false); setView3d(false); setSection(null); setTab('tree'); setSelected(null); setView('iso'); setViewNonce(n => n + 1); }}/></React.Suspense>}
      {dialog === 'sheets' && whole && <SheetsDialog model={whole} imperial={imperial || whole.units === 'in' || whole.units === 'ft'} saved={whole.meta.sheet} host={roomHost} onFile={download} onClose={() => setDialog(null)} onSave={s => { if (s !== whole.meta.sheet) { setModel({ ...whole, meta: { ...whole.meta, sheet: s } }); setEdited(true); } }}/>}
      {dialog && typeof dialog === 'object' && whole && <ScanDialog file={dialog.scan} units={whole.units} host={roomHost} onClose={() => setDialog(null)} onPlace={s => { const u: Underlay = { id: newId(), name: dialog.scan.name, full: s.url, image: s.url, px: [s.w, s.h], at: [0, s.h * s.perPx], perPx: s.perPx, turn: 0, opacity: 0.8, visible: true, scaled: true, scaleNote: s.note, credit: '', rights: '', pageUrl: '', own: true }; setDialog(null); setSheets([...(whole.underlays ?? []), u]); setSheetId(u.id); setViewNonce(n => n + 1); }}/>}
      <style>{`.cad-mini{display:grid;place-items:center;width:30px;height:30px;border-radius:7px;color:rgba(255,255,255,.7);flex-shrink:0}.cad-mini:hover{background:rgba(255,255,255,.1);color:#fff}.cad-btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:8px;font-size:12px;font-weight:600;color:rgba(255,255,255,.8);background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1)}.cad-btn:hover{background:rgba(255,255,255,.1);color:#fff}.cad-btn:disabled{opacity:.5}.cad-primary{background:linear-gradient(135deg,#0369a1,#4f46e5);border-color:transparent;color:#fff}.cad-on{background:rgba(125,211,252,.16);border-color:rgba(125,211,252,.45);color:#7dd3fc}.cad-btn{flex-shrink:0}.cad-bar{scrollbar-width:none}.cad-fresh{position:absolute;top:3px;right:3px;width:7px;height:7px;border-radius:50%;background:#c084fc;box-shadow:0 0 8px #c084fc;animation:cad-fresh 1.6s ease-in-out infinite}@keyframes cad-fresh{50%{opacity:.35}}@media (prefers-reduced-motion:reduce){.cad-fresh{animation:none}}.cad-bar::-webkit-scrollbar{display:none}@media (max-width:1560px){.cad-title{display:none}}@media (max-width:899px){.cad-label{display:none}}`}</style>
    </div>,
    roomHost,
  );
}

function useNarrow(px: number) {
  const q = `(max-width: ${px - 1}px)`;
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => { const mq = window.matchMedia(q); const on = () => setNarrow(mq.matches); on(); mq.addEventListener('change', on); return () => mq.removeEventListener('change', on); }, [q]);
  return narrow;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><div className="text-[10px] font-extrabold uppercase tracking-[.12em] mb-1.5" style={{ color: C.dim }}>{title}</div>{children}</section>;
}
function Row({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return <div className="flex justify-between gap-3 py-0.5"><span style={{ color: C.dim }} className="shrink-0">{k}</span><span className="text-right break-words min-w-0" style={{ color: good === undefined ? C.text : good ? '#6ee7b7' : '#fca5a5' }}>{v}</span></div>;
}

function EmptyState({ onOpen, onNew, onGuided, onParts, onAssembly, onArchive, dragging }: { onAssembly: () => void; onArchive: () => void; onOpen: () => void; onNew: () => void; onGuided: () => void; onParts: () => void; dragging: boolean }) {
  const groups = Object.values(CAD_FORMATS).reduce<Record<string, typeof CAD_FORMATS[keyof typeof CAD_FORMATS][]>>((a, f) => { (a[f.family] ??= []).push(f); return a; }, {});
  return <div className="absolute inset-0 grid place-items-center p-6">
    <div className="max-w-[640px] w-full rounded-2xl p-8 text-center" style={{ border: `2px dashed ${dragging ? C.accent : 'rgba(255,255,255,.14)'}`, background: dragging ? 'rgba(125,211,252,.06)' : 'transparent' }}>
      <div className="w-14 h-14 mx-auto rounded-2xl grid place-items-center mb-4" style={{ background: 'linear-gradient(135deg,#0ea5e9,#6366f1)' }}><Box size={26} color="#fff"/></div>
      <div className="text-[18px] font-bold mb-1">Drop a drawing or model here</div>
      <div className="text-[13px] mb-5" style={{ color: C.dim }}>Everything is read on your device. The original file is kept with your document.</div>
      <button className="mx-auto mb-3 flex items-center gap-3 text-left rounded-xl px-4 py-3" style={{ background: 'linear-gradient(135deg,rgba(14,165,233,.16),rgba(168,85,247,.16))', border: '1px solid rgba(125,211,252,.35)' }} onClick={onGuided} data-testid="cad-guided"><Home size={22} style={{ color: '#7dd3fc' }}/><span><span className="block text-[14px] font-bold text-white">Design a home with Aria</span><span className="block text-[12px]" style={{ color: 'rgba(255,255,255,.6)' }}>Step by step, in plain words. No experience needed.</span></span></button>
      <div className="flex gap-2 justify-center flex-wrap"><button className="cad-btn cad-primary" onClick={onOpen}><FolderOpen size={14}/>Choose a file</button><button className="cad-btn" onClick={onNew} data-testid="cad-new-empty"><FilePlus size={14}/>Start a new drawing</button><button className="cad-btn" onClick={onParts} data-testid="cad-parts-empty"><Cog size={14}/>Mechanical parts</button><button className="cad-btn" onClick={onAssembly} data-testid="cad-assembly-empty"><Link2 size={14}/>Put parts together</button><button className="cad-btn" onClick={onArchive} data-testid="cad-archive-empty"><Landmark size={14}/>Trace a historic drawing</button></div>
      <div className="grid grid-cols-2 gap-3 mt-7 text-left">
        {Object.entries(groups).map(([fam, list]) => <div key={fam} className="rounded-xl p-3" style={{ background: 'rgba(255,255,255,.03)', border: `1px solid ${C.line}` }}>
          <div className="text-[10px] font-extrabold uppercase tracking-[.12em] mb-1.5" style={{ color: C.accent }}>{fam}</div>
          {list.map(f => <div key={f.format} className="text-[12px] flex items-center gap-1.5 py-0.5" style={{ color: f.ready ? C.text : C.dim }}>{f.ready ? <CheckCircle2 size={12} color="#6ee7b7"/> : <Square size={12}/>}{f.label}{!f.ready && <span className="text-[10px]">· next</span>}</div>)}
        </div>)}
      </div>
    </div>
  </div>;
}

function ElementTree({ model, hidden, selected, onSelect, onToggle }: { model: CadModel; hidden: Set<string>; selected: string | null; onSelect: (id: string | null) => void; onToggle: (id: string) => void }) {
  const [openCls, setOpenCls] = useState<Set<string>>(new Set());
  const groups = useMemo(() => {
    const g = new Map<string, CadElement[]>();
    for (const e of model.elements) if (e.meshIds.length) { const a = g.get(e.cls) ?? []; a.push(e); g.set(e.cls, a); }
    return [...g.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [model]);
  if (!groups.length) return <div className="p-3" style={{ color: C.dim }}>{model.is2D ? 'Drawings are organised by layer.' : 'No named parts in this file.'}</div>;
  return <>{groups.map(([cls, els]) => {
    const isOpen = openCls.has(cls) || groups.length === 1; const allHidden = els.every(e => hidden.has(e.id));
    return <div key={cls}>
      <div className="flex items-center gap-1.5 px-2 py-1 rounded-md hover:bg-white/5 cursor-pointer" onClick={() => setOpenCls(s => { const n = new Set(s); n.has(cls) ? n.delete(cls) : n.add(cls); return n; })}>
        <span className="text-[10px] w-3" style={{ color: C.dim }}>{isOpen ? '▾' : '▸'}</span>
        <span className="flex-1 truncate font-semibold">{cls.replace(/^Ifc/, '').replace(/([a-z])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`)}</span>
        <span className="text-[10px]" style={{ color: C.dim }}>{els.length}</span>
        <button onClick={e => { e.stopPropagation(); els.forEach(x => { if (hidden.has(x.id) === allHidden) onToggle(x.id); }); }} style={{ color: C.dim }} aria-label={`Toggle all ${cls}`}>{allHidden ? <EyeOff size={13}/> : <Eye size={13}/>}</button>
      </div>
      {isOpen && els.map(e => <div key={e.id} className="flex items-center gap-1.5 pl-6 pr-2 py-0.5 rounded-md cursor-pointer" style={{ background: selected === e.id ? 'rgba(255,176,32,.14)' : undefined }} onClick={() => onSelect(selected === e.id ? null : e.id)}>
        <span className="flex-1 truncate" style={{ opacity: hidden.has(e.id) ? 0.45 : 0.85 }}>{e.name}</span>
        <button onClick={ev => { ev.stopPropagation(); onToggle(e.id); }} className="w-6 h-6 grid place-items-center shrink-0" style={{ color: C.dim }} aria-label={`Toggle ${e.name}`}>{hidden.has(e.id) ? <EyeOff size={12}/> : <Eye size={12}/>}</button>
      </div>)}
    </div>;
  })}</>;
}

// ── 3D model view ───────────────────────────────────────────────────────────

function ModelView({ sky, grab, model, hiddenLayers, hiddenEls, selected, onSelect, view, nonce, measuring, section, fmt }: { /** Sun and shadow, when the sun study is open. */ sky?: React.MutableRefObject<Sky | null>; /** Lets the review panel save and restore a view. */ grab?: React.MutableRefObject<{ camera: THREE.PerspectiveCamera; controls: any; gl: THREE.WebGLRenderer } | null>; model: CadModel; hiddenLayers: Set<string>; hiddenEls: Set<string>; selected: string | null; onSelect: (id: string | null) => void; view: ViewDir; nonce: number; measuring: boolean; section: Section | null; fmt: (d: number) => string }) {
  const group = useMemo(() => modelToGroup(model, { hiddenLayers, hiddenElements: hiddenEls, highlight: selected }), [model, hiddenLayers, hiddenEls, selected]);
  useEffect(() => () => { group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); }, [group]);
  const box = useMemo(() => { const g = modelToGroup(model); g.updateMatrixWorld(true); return new THREE.Box3().setFromObject(g); }, [model]);
  const size = box.getSize(new THREE.Vector3()); const radius = Math.max(size.length() / 2, 1e-3);
  const [pts, setPts] = useState<THREE.Vector3[]>([]);
  useEffect(() => { if (!measuring) setPts([]); }, [measuring]);
  useEffect(() => setPts([]), [model]);
  const dist = pts.length === 2 ? pts[0].distanceTo(pts[1]) : 0;
  return <Canvas role="img" aria-label={`3D view of ${model.name}`} shadows={sky ? 'percentage' : false} data-testid="cad-canvas" camera={{ fov: 40, near: radius / 1000, far: radius * 200 }} gl={{ antialias: true, preserveDrawingBuffer: true }} dpr={[1, 1.75]} onPointerMissed={() => { if (!measuring) onSelect(null); }} style={{ position: 'absolute', inset: 0, background: 'radial-gradient(circle at 50% 40%, #1d1b27, #0a0a0e 75%)', cursor: measuring ? 'crosshair' : undefined }}>
    {sky ? <SunLight sky={sky} model={model} group={group}/> : <><hemisphereLight args={['#ffffff', '#3a3550', 0.9]}/>
    <directionalLight position={[1, 2, 1.5]} intensity={1.6}/>
    <directionalLight position={[-1.5, 0.6, -1]} intensity={0.45}/></>}
    <primitive object={group} onClick={(e: any) => {
      e.stopPropagation();
      if (measuring) { const p = (e.point as THREE.Vector3).clone(); setPts(prev => prev.length >= 2 ? [p] : [...prev, p]); return; }
      const id = e.object?.userData?.elementId; if (id) onSelect(id === selected ? null : id);
    }}/>
    {pts.map((p, i) => <mesh key={i} position={p} renderOrder={10}><sphereGeometry args={[radius * 0.008, 16, 12]}/><meshBasicMaterial color={C.warm} depthTest={false}/></mesh>)}
    {pts.length === 2 && <>
      <Line points={[pts[0], pts[1]]} color={C.warm} lineWidth={2} depthTest={false} renderOrder={10}/>
      <Html position={pts[0].clone().add(pts[1]).multiplyScalar(0.5)} center zIndexRange={[20, 0]}>
        <div data-testid="cad-measure-label" className="px-2 py-1 rounded-md text-[12px] font-bold whitespace-nowrap pointer-events-none" style={{ background: 'rgba(20,16,8,.92)', color: C.warm, border: '1px solid rgba(255,176,32,.4)' }}>{fmt(dist)}</div>
      </Html>
    </>}
    <Grid position={[box.getCenter(new THREE.Vector3()).x, box.min.y - radius * 0.001, box.getCenter(new THREE.Vector3()).z]} args={[radius * 6, radius * 6]} cellSize={niceStep(radius / 10)} sectionSize={niceStep(radius / 10) * 10} cellColor="#2a2838" sectionColor="#3d3a52" fadeDistance={radius * 8} fadeStrength={1.5}/>
    <SectionPlane box={box} section={section}/>
    <CameraRig box={box} view={view} nonce={nonce}/>
    {grab && <Grab to={grab}/>}
  </Canvas>;
}

function Grab({ to }: { to: React.MutableRefObject<{ camera: THREE.PerspectiveCamera; controls: any; gl: THREE.WebGLRenderer } | null> }) {
  const camera = useThree(s => s.camera), controls = useThree(s => s.controls), gl = useThree(s => s.gl);
  useEffect(() => { to.current = { camera: camera as THREE.PerspectiveCamera, controls, gl }; return () => { to.current = null; }; }, [to, camera, controls, gl]); return null;
}

/** Global clip plane: keeps the part of the model below / before the cut. */
function SectionPlane({ box, section }: { box: THREE.Box3; section: Section | null }) {
  const { gl, invalidate } = useThree();
  useEffect(() => {
    if (!section) { gl.clippingPlanes = []; invalidate(); return; }
    const i = section.axis === 'x' ? 0 : section.axis === 'y' ? 1 : 2;
    const at = box.min.getComponent(i) + (box.max.getComponent(i) - box.min.getComponent(i)) * section.t;
    const n = new THREE.Vector3(); n.setComponent(i, -1);
    gl.clippingPlanes = [new THREE.Plane(n, at)];
    invalidate();
    return () => { gl.clippingPlanes = []; };
  }, [gl, box, section, invalidate]);
  return null;
}

const niceStep = (x: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(x, 1e-9))); const n = x / p; return (n < 2 ? 1 : n < 5 ? 2 : 5) * p; };

function CameraRig({ box, view, nonce }: { box: THREE.Box3; view: ViewDir; nonce: number }) {
  const { camera, size } = useThree();
  const controls = useRef<any>(null);
  useEffect(() => {
    const c = box.getCenter(new THREE.Vector3()); const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1e-3);
    // Fit the bounding sphere in the narrower of the two fields of view (portrait phones).
    const cam = camera as THREE.PerspectiveCamera; const vfov = cam.fov * Math.PI / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * cam.aspect);
    const d = r / Math.sin(Math.min(vfov, hfov) / 2) * 1.05;
    const dir = view === 'top' ? new THREE.Vector3(0, 1, 0.0001) : view === 'front' ? new THREE.Vector3(0, 0, 1) : view === 'right' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(1, 0.8, 1.2).normalize();
    camera.position.copy(c.clone().add(dir.multiplyScalar(d))); camera.lookAt(c);
    (camera as THREE.PerspectiveCamera).near = r / 1000; (camera as THREE.PerspectiveCamera).far = r * 200; camera.updateProjectionMatrix();
    if (controls.current) { controls.current.target.copy(c); controls.current.update(); }
  }, [box, view, nonce, camera, size.width, size.height]);
  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.12}/>;
}
