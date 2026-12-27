/**
 * ClipLauncher — Resolume-style clip matrix for Plajah Pixels.
 *
 * Layout:
 *   ┌─ scene-launch bar ──────────────────────────────────────────── [⏻] ─┐
 *   │  [Layer N controls] │ clips →  →  →  (scrollable columns)           │
 *   │  [Layer 2 controls] │ clips →  →  →                    │ Right panel│
 *   │  [Layer 1 controls] │ clips →  →  →                    │ (music +   │
 *   │  [+ ADD LAYER]                                          │  settings) │
 *   └─ source browser ───────────────────────────────────────────────────┘
 *
 * Per-clip opacity: drag the dot inside each clip left/right to fade.
 * Per-layer opacity: the horizontal bar in the layer sidebar.
 * Power button: top-right — closes the launcher, returning to fly-drawer mode.
 *
 * Layers (bottom = first rendered, top = last):
 *   Layer 1 (BG)  → onSetLayerMedia(0, ...)
 *   Layer 2 (VIZ) → onApply({mode})
 *   Layer 3 (FX)  → FX toggles + Milkdrop
 *   Layer 4+      → user-added layers
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Play, Upload, Plus, Eye, EyeOff, X, Trash2, Copy } from 'lucide-react';
import { VisualizationConfig, VisualizerMode, BackgroundMedia, BlendMode } from '../types';
import { SCENE_CATALOG, SceneEntry } from '../engine/sceneCatalog';
import { AudioDriverSampler } from '../engine/audioDrivers';
import {
  Mapping, DriverKind, TargetKind, DRIVER_KINDS, TARGET_KINDS,
  isRowTarget, makeMapping, loadMappings, saveMappings,
  sceneRateOptions, defaultRate,
} from '../engine/automationMatrix';
import { MidiEventData } from '../services/midiService';
import { createPortal } from 'react-dom';
import { LookPic, LookWall, Slide } from '../ui/PlayParts';
import type { LookItem } from '../ui/looks';
import { useContextMenu, type MenuNode } from '../../ui/ContextMenu';

// ─── Types ────────────────────────────────────────────────────────────────────

export type ClipType = 'empty' | 'media' | 'generator' | 'milkdrop' | 'color' | 'shader';

export interface LauncherClip {
  id:            string;
  type:          ClipType;
  name:          string;
  color:         string;
  opacity?:      number;  // 0–1, default 1 (per-clip fade)
  // media
  mediaUrl?:     string;
  mediaType?:    'video' | 'image';
  loop?:         boolean;
  // generator
  sceneMode?:    string;
  sceneKind?:    'classic' | 'canvas' | 'gl' | 'three';
  // milkdrop
  milkdropIdx?:  number;
  milkdropName?: string;
  // color fill
  fillColor?:    string;
  // shader
  shaderSrc?:    string;
  params?:       number[];  // iParam0..3 (0–1), only for shader clips
}

export interface LauncherLayer {
  id:            string;
  name:          string;
  blendMode:     string;
  opacity:       number;   // 0–1 (layer-wide fade)
  bypassed:      boolean;
  muted:         boolean;
  clips:         (LauncherClip | null)[];
  activeCol:     number | null;
  autoMode?:     'off' | 'next' | 'random';
  autoInterval?: number;  // seconds, default 4
  /** Play the layer as a beat loop of this length: caught once, then nearly free to show. */
  loopBeats?:    0 | 4 | 8 | 16;
}

export interface MilkdropControls {
  enabled:          boolean;
  name:             string;
  count:            number;
  idx:              number;
  onToggle:         () => void;
  onPrev:           () => void;
  onNext:           () => void;
  onRandom:         () => void;
  onSetIdx:         (i: number) => void;
  /** Called when the FX layer fires a milkdrop clip — sets the CSS blend mode for the layer. */
  onSetBlendMode?:  (mode: string) => void;
  /** Called when the FX layer opacity changes — sets the layer opacity for butterchurn. */
  onSetOpacity?:    (opacity: number) => void;
  thumbnails?:      Record<string, string>;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const BLEND_OPTIONS = ['Normal','Screen','Add','Multiply','Overlay','Lighten','Exclusion','Difference'];
const NUM_COLS      = 8;
const ACCENT_COLORS = ['#FF8C00','#0ea5e9','#10b981','#f59e0b','#ef4444','#ec4899','#06b6d4','#a78bfa'];

function makeDefaultLayers(): LauncherLayer[] {
  // OVERLAY (index 0): bgMedia2 — renders below BG in flex-col-reverse UI (bottommost row)
  const overlay: LauncherLayer = {
    id: 'overlay', name: 'OVERLAY', blendMode: 'Screen', opacity: 0.6, bypassed: false, muted: false,
    clips: Array(NUM_COLS).fill(null),
    activeCol: null, autoMode: 'off', autoInterval: 4,
  };

  // BG (index 1): bgMedia1 base layer
  const bg: LauncherLayer = {
    id: 'bg', name: 'BG', blendMode: 'Normal', opacity: 1, bypassed: false, muted: false,
    clips: Array(NUM_COLS).fill(null),
    activeCol: null, autoMode: 'off', autoInterval: 4,
  };

  const vizScenes: SceneEntry[] = SCENE_CATALOG.slice(0, NUM_COLS);
  const viz: LauncherLayer = {
    id: 'viz', name: 'VIZ', blendMode: 'Screen', opacity: 1, bypassed: false, muted: false,
    clips: vizScenes.map((s, i) => ({
      id:        `viz-default-${i}`,
      type:      'generator' as ClipType,
      name:      s.name,
      color:     ACCENT_COLORS[i % ACCENT_COLORS.length],
      sceneMode: s.mode,
      sceneKind: s.kind,
      opacity:   1,
    })),
    activeCol: 0, autoMode: 'off', autoInterval: 4,
  };

  const fxClips: (LauncherClip | null)[] = [
    { id: 'fx-milk',   type: 'milkdrop',  name: 'MILKDROP', color: '#c084fc', milkdropIdx: 0, opacity: 1 },
    { id: 'fx-milk2',  type: 'milkdrop',  name: 'MILK NEXT',color: '#a855f7', milkdropIdx: 1, opacity: 1 },
    { id: 'fx-glitch', type: 'generator', name: 'GLITCH',   color: '#22d3ee', sceneMode: '__fx_glitch', opacity: 1 },
    { id: 'fx-bass',   type: 'generator', name: 'BASS↑',    color: '#ef4444', sceneMode: '__fx_bass',   opacity: 1 },
    ...Array(NUM_COLS - 4).fill(null),
  ];
  const fx: LauncherLayer = {
    id: 'fx', name: 'FX', blendMode: 'Add', opacity: 0.8, bypassed: false, muted: false,
    clips: fxClips,
    activeCol: null, autoMode: 'off', autoInterval: 4,
  };

  // Order: [overlay, bg, viz, fx] — flex-col-reverse renders overlay at bottom, fx at top
  return [overlay, bg, viz, fx];
}

const MATRIX_KEY = 'plajah-clip-launcher-v2';

const BLEND_MAP: Record<string, string> = {
  normal:     'source-over',
  screen:     'screen',
  add:        'lighter',
  multiply:   'multiply',
  overlay:    'overlay',
  lighten:    'lighten',
  exclusion:  'exclusion',
  difference: 'difference',
};

function loadLayers(): LauncherLayer[] {
  try {
    const raw = sessionStorage.getItem(MATRIX_KEY);
    if (!raw) return makeDefaultLayers();
    let parsed = JSON.parse(raw) as LauncherLayer[];
    // Migration: prepend overlay layer if not present
    if (!parsed.find(l => l.id === 'overlay')) {
      parsed = [
        { id: 'overlay', name: 'OVERLAY', blendMode: 'Screen', opacity: 0.6, bypassed: false, muted: false,
          clips: Array(NUM_COLS).fill(null), activeCol: null, autoMode: 'off', autoInterval: 4 },
        ...parsed,
      ];
    }
    return parsed.map(l => ({
      ...l,
      autoMode:     l.autoMode     ?? 'off',
      autoInterval: l.autoInterval ?? 4,
    }));
  } catch {
    return makeDefaultLayers();
  }
}
function saveLayers(ls: LauncherLayer[]) {
  try {
    const stripped = ls.map(l => ({
      ...l,
      clips: l.clips.map(c => {
        if (!c || c.mediaUrl?.startsWith('blob:')) return c ? { ...c, mediaUrl: undefined } : null;
        return c;
      }),
    }));
    sessionStorage.setItem(MATRIX_KEY, JSON.stringify(stripped));
  } catch { /* ignore */ }
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  config:        VisualizationConfig;
  onApply:       (patch: Partial<VisualizationConfig>) => void;
  milkdrop:      MilkdropControls;
  /** Layer-aware media setter. Routes by layerId: 'bg' → bgMedia1, 'overlay'/others → bgMedia2. */
  onSetLayerMedia: (layerIdx: number, media: BackgroundMedia | null, blendMode?: string, opacity?: number, layerId?: string) => void;
  /** bgMedia1 from studio — auto-synced into BG layer cells so drawer library → clip grid. */
  bgMedia1?:     BackgroundMedia[];
  /** bgMedia2 from studio — auto-synced into OVERLAY layer cells. */
  bgMedia2?:     BackgroundMedia[];
  /** Shader library from ShaderPanel — shown as a SHADERS tab in the source browser. */
  shaderLibrary?: { name: string; src: string; category: string; params?: { name: string; def?: number }[] }[];
  /** Called when user picks a shader from the source browser (fly-drawer / non-cell path). */
  onApplyShader?: (src: string) => void;
  /** Called when a shader clip cell fires or toggles off. src=null means stop. */
  onLayerShader?: (layerIdx: number, src: string | null, blendMode: string, opacity: number, params: number[]) => void;
  /** Called when the params sliders change for an active shader layer. */
  onShaderParamsChange?: (layerIdx: number, params: number[]) => void;
  /**
   * Live driver-bus modulation for a layer (Steps 5a–5b). Sends the modulated
   * opacity (and, later, blend amount) for layer types whose opacity isn't
   * otherwise live-settable. The Studio routes by layerId: 'bg'/'overlay' →
   * BackgroundLayer media multipliers; other ids → shader-layer opacity.
   */
  onLayerModulation?: (layerIdx: number, layerId: string, mod: { opacity?: number; blendAmount?: number }) => void;
  /** Called when user presses SYNC in the AUTO tab to push scene interval to studio config. */
  onSyncSceneAuto?: (interval: number) => void;
  /** Called when the global blend overlay toggle changes — drives config.enableLayer2 in the studio. */
  onSetBlendActive?: (enabled: boolean) => void;
  /** Audio analyser for beat-driven scene automation. */
  analyser?: AnalyserNode | null;
  /** Where the launcher's own controls go in Perform's tools, and which of them to show. */
  dock?: HTMLElement | null;
  dockTab?: 'auto' | 'clip' | null;
  /** A clip was started, so the picture should show the clips. */
  onFire?: () => void;
  /** Emits the full ordered layer stack so the Studio can render it as the real
   *  composite (LayerStack). This is the source of truth for the program output. */
  onLayersChange?: (layers: LauncherLayer[]) => void;
  /** Fired when a scene column is launched (live cut-list recording for Fabula export). */
  onSceneLaunch?: (col: number) => void;
  /** Fired when the anticipated upcoming column changes for locked 60fps preloading (Step 8). */
  onUpcomingColChange?: (col: number | null) => void;
  /** Layers loaded from a saved project; applied whenever importToken changes. */
  importLayers?: LauncherLayer[] | null;
  importToken?: number;
}

// ─── Clip Cell ────────────────────────────────────────────────────────────────

interface CellProps {
  clip:             LauncherClip | null;
  layerIdx:         number;
  colIdx:           number;
  active:           boolean;
  flash:            boolean;
  onActivate:       () => void;
  onDrop:           (file: File) => void;
  onChoose:         () => void;
  thumb?:           string;
  onUpdateOpacity:  (opacity: number) => void;
  onClear?:         () => void;
  onCopyToNext?:    () => void;
}

const ClipCell: React.FC<CellProps> = ({
  clip, layerIdx, colIdx, active, flash, thumb, onActivate, onDrop, onChoose, onUpdateOpacity, onClear, onCopyToNext,
}) => {
  const [dragOver, setDragOver] = useState(false), [hot, setHot] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const padNum = layerIdx * 4 + colIdx, clipOpacity = clip?.opacity ?? 1;
  const menu = useContextMenu<void>(() => {
    const items: MenuNode<void>[] = [
      { id: 'choose', label: clip ? 'Change this clip' : 'Choose a look', icon: <Plus size={14} />, onSelect: onChoose },
      { id: 'replace', label: 'Use a video or picture', icon: <Upload size={14} />, onSelect: () => fileRef.current?.click() },
    ];
    if (clip) {
      items.unshift({ kind: 'header', label: clip.name ?? `Clip ${padNum + 1}` });
      items.push(
        { id: 'copy', label: 'Copy to next scene', icon: <Copy size={14} />, onSelect: () => onCopyToNext?.() },
        { kind: 'separator' },
        { id: 'clear', label: 'Clear cell', danger: true, icon: <Trash2 size={14} />, onSelect: () => onClear?.() },
      );
    }
    return items;
  });
  const item = clip && clipSource(clip), click = clip ? onActivate : onChoose;
  return (
    <div className="pxg-cell" role="button" tabIndex={0} data-on={active} data-drag={dragOver || flash} aria-pressed={active}
      aria-label={clip ? `${clip.name}, scene ${colIdx + 1}` : `Empty, scene ${colIdx + 1}. Choose a look`}
      style={{ width: CELL_W, opacity: clipOpacity < 1 ? 0.4 + clipOpacity * 0.6 : 1 }}
      onClick={click} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); click(); } }}
      onPointerEnter={() => setHot(true)} onPointerLeave={() => setHot(false)}
      {...menu.bind()}
      onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)}
      onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f && /^(video|image)\//.test(f.type)) onDrop(f); }}
    >
      {menu.node}
      {!clip && <span className="add" aria-hidden>+</span>}
      {clip?.type === 'media' && clip.mediaUrl && (clip.mediaType === 'video'
        ? <video src={clip.mediaUrl} className="absolute inset-0 w-full h-full object-cover" muted autoPlay={hot || active} loop playsInline />
        : <img src={clip.mediaUrl} className="absolute inset-0 w-full h-full object-cover" alt="" />)}
      {clip?.type === 'color' && <span className="absolute inset-0" style={{ background: clip.fillColor }} />}
      {item && <LookPic item={item} live={hot} thumb={thumb} />}
      {clip && !item && clip.type === 'generator' && <span className="absolute inset-0" style={{ background: `radial-gradient(90% 90% at 40% 30%, ${clip.color ?? '#6366f1'}, #0c0a14 78%)` }} />}
      {clip && <span className="cap">{clip.name}</span>}
      {clip && colIdx < 4 && layerIdx < 3 && <span className="pad" title={`Pad ${padNum + 1} on a MIDI controller`}>P{padNum + 1}</span>}
      {clip && <input className="op" type="range" min={0} max={100} aria-label={`${clip.name} opacity`} title={`Opacity ${Math.round(clipOpacity * 100)}%`} value={Math.round(clipOpacity * 100)} onClick={e => e.stopPropagation()} onChange={e => onUpdateOpacity(Number(e.target.value) / 100)} />}
      <input ref={fileRef} type="file" accept="video/*,image/*" className="hidden" onClick={e => e.stopPropagation()} onChange={e => { const f = e.target.files?.[0]; if (f) onDrop(f); }} />
    </div>
  );
};

/** The picture for a clip: the same ones the wall of looks uses. */
const clipCache = new WeakMap<LauncherClip, LookItem>();
function clipSource(c: LauncherClip): LookItem | null {
  const had = clipCache.get(c); if (had) return had;
  const source: LookItem['source'] | null = c.type === 'shader' && c.shaderSrc ? { kind: 'shader', src: c.shaderSrc }
    : c.type === 'milkdrop' ? { kind: 'milkdrop', index: c.milkdropIdx ?? 0, name: c.milkdropName ?? c.name }
      : c.type === 'generator' && c.sceneMode && !c.sceneMode.startsWith('__') ? { kind: 'generator', mode: c.sceneMode as VisualizerMode } : null;
  if (!source) return null;
  const item: LookItem = { id: c.id, name: c.name, kind: 'Motion', find: '', source }; clipCache.set(c, item); return item;
}
/** A look from the wall, as a clip for a cell. */
function clipFrom(l: LookItem): LauncherClip {
  const s = l.source, base = { id: l.id, name: l.name, color: ACCENT_COLORS[l.name.length % ACCENT_COLORS.length], opacity: 1 };
  if (s.kind === 'shader') return { ...base, type: 'shader', shaderSrc: s.src, params: [0, 1, 2, 3].map(i => l.work?.params?.[i]?.def ?? 0.5) };
  if (s.kind === 'milkdrop') return { ...base, type: 'milkdrop', milkdropIdx: s.index, milkdropName: s.name };
  return { ...base, type: 'generator', sceneMode: s.mode, sceneKind: SCENE_CATALOG.find(x => x.mode === s.mode)?.kind };
}

/** Choose what goes in a cell: any look, a file, or a plain colour. */
const CellPicker: React.FC<{ where: string; thumbs: Record<string, string>; onPick: (c: LauncherClip) => void; onFile: (f: File) => void; onClose: () => void }> = ({ where, thumbs, onPick, onFile, onClose }) => {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLInputElement>('input[type=search]')?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (l: LookItem) => onPick(clipFrom(l));
  return createPortal(
    <div className="px px-pick" role="dialog" aria-label={`Choose for ${where}`} onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={box} className="px-pickbox">
        <div className="px-row"><h2>{where}</h2><span className="px-quiet">Pick a look, or</span>
          <label className="px-b">Use a video or picture<input type="file" accept="video/*,image/*" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} /></label>
          <label className="px-b">Plain colour<input type="color" defaultValue="#6B0099" style={{ width: 28, height: 28, padding: 0, border: 0, background: 'none' }} onBlur={e => e.target.dataset.set && onPick({ id: 'colour', type: 'color', name: 'Colour', fillColor: e.target.value, color: e.target.value, opacity: 1 })} onChange={e => { e.target.dataset.set = '1'; }} /></label>
          <button className="px-b" onClick={() => onPick({ id: 'fx-glitch', type: 'generator', name: 'Glitch', color: '#22d3ee', sceneMode: '__fx_glitch', opacity: 1 })}>Glitch</button>
          <button className="px-b" onClick={() => onPick({ id: 'fx-bass', type: 'generator', name: 'Bass shake', color: '#ef4444', sceneMode: '__fx_bass', opacity: 1 })}>Bass shake</button>
          <button className="px-b" style={{ marginLeft: 'auto' }} onClick={onClose}>Close</button></div>
        <LookWall pv="" live="" milkThumbs={thumbs} onPick={pick} onGo={() => {}} scroller={box} />
      </div>
    </div>, document.body);
};

// ─── Layer Row ────────────────────────────────────────────────────────────────

interface LayerRowProps {
  layer: LauncherLayer; layerIdx: number; flashedPads: Set<number>; thumbs: Record<string, string>;
  onUpdateLayer: (patch: Partial<LauncherLayer>) => void;
  onUpdateClip: (colIdx: number, patch: Partial<LauncherClip>) => void;
  onFireClip: (colIdx: number) => void;
  onDropMedia: (colIdx: number, file: File) => void;
  onChoose: (colIdx: number) => void;
  onClearClip: (colIdx: number) => void;
  onCopyClip: (colIdx: number) => void;
  onClearRow: () => void;
  onDeleteLayer: () => void;
  isDefaultLayer: boolean;
}

const CELL_W = 136, SIDE_W = 214;
const grid = (n: number): React.CSSProperties => ({ gridTemplateColumns: `${SIDE_W}px repeat(${n}, ${CELL_W}px)` });
const LAYER_COLORS = ['#6366f1','#FF8C00','#06b6d4','#10b981','#f59e0b','#ef4444','#ec4899'];
const AUTO_NAME = { off: 'Auto off', next: 'Auto next', random: 'Auto random' } as const, AUTO_NEXT = { off: 'next', next: 'random', random: 'off' } as const;

const LayerRow: React.FC<LayerRowProps> = ({
  layer, layerIdx, flashedPads, thumbs,
  onUpdateLayer, onUpdateClip, onFireClip, onDropMedia, onChoose, onClearClip, onCopyClip, onClearRow, onDeleteLayer, isDefaultLayer,
}) => {
  const auto = layer.autoMode ?? 'off', loop = layer.loopBeats ?? 0;
  return (
    <div className="pxg-row" style={{ ...grid(layer.clips.length), opacity: layer.muted || layer.bypassed ? .55 : 1 }}>
      <div className="pxg-lay">
        <div><b title={layer.name}>{LAYER_NAMES[layer.name] ?? layer.name}</b><span style={{ display: 'flex' }}>
          <button aria-pressed={layer.muted} aria-label={layer.muted ? 'Show this layer' : 'Hide this layer'} title={layer.muted ? 'Show' : 'Hide'} onClick={() => onUpdateLayer({ muted: !layer.muted })}>{layer.muted ? <EyeOff size={15} /> : <Eye size={15} />}</button>
          <button aria-pressed={layer.bypassed} title="Skip this layer when scenes play" onClick={() => onUpdateLayer({ bypassed: !layer.bypassed })}>Skip</button>
          <button aria-label="Clear every clip in this layer" title="Clear every clip" onClick={onClearRow}><Trash2 size={14} /></button>
          {!isDefaultLayer && <button aria-label="Remove this layer" title="Remove layer" onClick={onDeleteLayer}><X size={14} /></button>}
        </span></div>
        <div><select aria-label="Blend" title="How this layer mixes with the ones below" value={layer.blendMode} onChange={e => onUpdateLayer({ blendMode: e.target.value })}>{BLEND_OPTIONS.map(b => <option key={b}>{b}</option>)}</select>
          <input type="range" aria-label="Layer opacity" title={`Opacity ${Math.round(layer.opacity * 100)}%`} min={0} max={100} value={Math.round(layer.opacity * 100)} onChange={e => onUpdateLayer({ opacity: Number(e.target.value) / 100 })} /></div>
        <div><button aria-pressed={!!loop} title="Record this layer on the beat and loop it, which costs very little to play. Video and picture clips are not affected." onClick={() => { const steps = [0, 4, 8, 16] as const; onUpdateLayer({ loopBeats: steps[(steps.indexOf(loop) + 1) % 4] }); }}>{loop ? `Loop ${loop} beats` : 'Beat loop'}</button>
          <span style={{ display: 'flex', alignItems: 'center' }}><button aria-pressed={auto !== 'off'} title="Change clips by itself: off, next, random" onClick={() => onUpdateLayer({ autoMode: AUTO_NEXT[auto] })}>{AUTO_NAME[auto]}</button>
            {auto !== 'off' && <input type="number" min={1} max={60} aria-label="Seconds between clips" title="Seconds between clips" value={layer.autoInterval ?? 4} onChange={e => onUpdateLayer({ autoInterval: Math.max(1, Math.min(60, Number(e.target.value))) })} />}</span></div>
      </div>
      {layer.clips.map((clip, ci) => (
        <ClipCell key={ci} clip={clip} layerIdx={layerIdx} colIdx={ci} thumb={clip?.milkdropName ? thumbs[clip.milkdropName] : undefined}
          active={!!clip && layer.activeCol === ci && !layer.bypassed && !layer.muted}
          flash={flashedPads.has(layerIdx * 4 + ci) && ci < 4 && layerIdx < 3}
          onActivate={() => onFireClip(ci)} onDrop={f => onDropMedia(ci, f)} onChoose={() => onChoose(ci)}
          onUpdateOpacity={opacity => onUpdateClip(ci, { opacity })} onClear={() => onClearClip(ci)} onCopyToNext={() => onCopyClip(ci)} />
      ))}
    </div>
  );
};
const LAYER_NAMES: Record<string, string> = { OVERLAY: 'Overlay', BG: 'Background', VIZ: 'Looks', FX: 'Effects' };

// ─── Main ClipLauncher ────────────────────────────────────────────────────────

const DEFAULT_LAYER_NAMES = ['BG', 'VIZ', 'FX'];

const ClipLauncher: React.FC<Props> = ({
  config, onApply, milkdrop, onSetLayerMedia,
  bgMedia1, bgMedia2, shaderLibrary, onApplyShader,
  onLayerShader, onShaderParamsChange, onLayerModulation, onSyncSceneAuto, onSetBlendActive, analyser,
  dock, dockTab, onFire, onLayersChange, onSceneLaunch, onUpcomingColChange, importLayers, importToken,
}) => {
  const [layers,        setLayers]        = useState<LauncherLayer[]>(() => loadLayers());

  // Restore layers loaded from a saved project. Keyed on importToken so it only
  // fires on an explicit load (not on every render). Normalizes defaults so an
  // older project missing newer fields still loads cleanly.
  const lastImportRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (importToken == null || importToken === lastImportRef.current) return;
    lastImportRef.current = importToken;
    if (Array.isArray(importLayers) && importLayers.length) {
      setLayers(importLayers.map(l => ({
        ...l,
        autoMode: l.autoMode ?? 'off',
        autoInterval: l.autoInterval ?? 4,
        clips: Array.isArray(l.clips) ? l.clips : Array(NUM_COLS).fill(null),
      })));
    }
  }, [importToken, importLayers]);
  const [mappings,      setMappings]      = useState<Mapping[]>(() => loadMappings());
  const [flashedPads,   setFlashedPads]   = useState<Set<number>>(new Set());
  const [midiActive,    setMidiActive]    = useState(false);
  const [selectedCell,  setSelectedCell]  = useState<{ li: number; ci: number } | null>(null);

  // Global blend overlay toggle — mirrors config.enableLayer2 and controls whether ALL layers blend
  const [globalBlendActive, setGlobalBlendActive] = useState<boolean>(() => config.enableLayer2 ?? true);

  // Scene automation state
  const [sceneAutoMode,     setSceneAutoMode]     = useState<'off' | 'next' | 'random'>('off');
  const [sceneAutoInterval, setSceneAutoInterval] = useState(8); // seconds
  const [sceneAutoTrigger,  setSceneAutoTrigger]  = useState<'time' | 'beat'>('time');
  const [sceneAutoBars,     setSceneAutoBars]     = useState<2 | 4 | 8 | 16>(4); // bars between advances in beat mode
  const sceneAutoColRef      = useRef(0);
  const busSceneColRef       = useRef(0); // driver-bus sequential scene position
  const sceneBeatCounterRef  = useRef(0); // beats counted toward next scene change
  const sceneLastBeatTimeRef = useRef(0); // last beat timestamp for debounce
  // The single column that is currently driving program output (null = nothing launched yet)
  const activeSceneColRef    = useRef<number | null>(null);
  const [picking, setPicking] = useState<{ li: number; ci: number } | null>(null);

  const configRef       = useRef(config);
  const milkRef         = useRef(milkdrop);
  const layersRef       = useRef(layers);
  const mappingsRef     = useRef(mappings);
  const sceneAutoModeRef = useRef(sceneAutoMode);
  // Live driver-bus modulation per layer id (Step 4 writes; Step 5's real composite reads).
  const layerModRef = useRef<Record<string, { opacity?: number; blendAmount?: number }>>({});

  // Helper: sync a media array into a layer row identified by id
  function syncMediaToLayer(
    mediaList: BackgroundMedia[],
    layerId: string,
    color: string,
    setter: React.Dispatch<React.SetStateAction<LauncherLayer[]>>,
  ) {
    setter(prev => {
      const layerIdx = prev.findIndex(l => l.id === layerId);
      if (layerIdx === -1) return prev;
      const layer = prev[layerIdx];
      let changed = false;
      const newClips = [...layer.clips];
      let nextSlot = 0;
      for (const media of mediaList) {
        while (nextSlot < newClips.length && newClips[nextSlot] !== null) nextSlot++;
        if (nextSlot >= newClips.length) break;
        if (newClips.find(c => c?.mediaUrl === media.url || c?.id === media.id)) continue;
        newClips[nextSlot] = {
          id: media.id, type: 'media',
          name: media.id.replace(/^default-/, '').replace(/-/g, ' ').toUpperCase().slice(0, 18),
          color, mediaUrl: media.url, mediaType: media.type, loop: true, opacity: 1,
        };
        changed = true;
        nextSlot++;
      }
      if (!changed) return prev;
      return prev.map((l, i) => i === layerIdx ? { ...l, clips: newClips } : l);
    });
  }

  // Sync bgMedia1 → BG layer, bgMedia2 → OVERLAY layer
  useEffect(() => { if (bgMedia1?.length) syncMediaToLayer(bgMedia1, 'bg', '#6366f1', setLayers); }, [bgMedia1]);
  useEffect(() => { if (bgMedia2?.length) syncMediaToLayer(bgMedia2, 'overlay', '#ec4899', setLayers); }, [bgMedia2]);
  useEffect(() => { configRef.current = config;   }, [config]);
  useEffect(() => { sceneAutoModeRef.current = sceneAutoMode; }, [sceneAutoMode]);
  useEffect(() => { milkRef.current   = milkdrop; }, [milkdrop]);
  useEffect(() => { layersRef.current = layers; saveLayers(layers); onLayersChange?.(layers); }, [layers]);
  useEffect(() => { mappingsRef.current = mappings; saveMappings(mappings); }, [mappings]);

  const colCount  = layers[0]?.clips.length ?? NUM_COLS;
  const preloadRef = useRef<Record<string, HTMLVideoElement>>({});

  // ── Next-Column Preload (Step 8) ─────────────────────────────────────────────
  // Anticipate upcoming column and pre-warm its video decoders for locked 60fps swaps
  const activeCol = activeSceneColRef.current ?? (layers.find(l => l.activeCol != null)?.activeCol ?? null);
  const upcomingCol = activeCol != null ? (activeCol + 1) % colCount : null;

  useEffect(() => {
    onUpcomingColChange?.(upcomingCol);
  }, [upcomingCol, onUpcomingColChange]);

  useEffect(() => {
    if (upcomingCol == null) return;
    const lrs = layersRef.current;
    for (const layer of lrs) {
      const clip = layer.clips[upcomingCol];
      if (clip && clip.type === 'media' && clip.mediaUrl && clip.mediaType === 'video') {
        const url = clip.mediaUrl;
        let el = preloadRef.current[url];
        if (!el) {
          el = document.createElement('video');
          el.crossOrigin = 'anonymous';
          el.src = url;
          el.preload = 'auto';
          el.muted = true;
          el.playsInline = true;
          preloadRef.current[url] = el;
        }
        if (el.readyState < 2) {
          try { el.load(); } catch { /* ignore */ }
        }
      }
    }
  }, [upcomingCol]);

  // ── Global blend toggle ──────────────────────────────────────────────────────
  const toggleBlend = useCallback(() => {
    setGlobalBlendActive(prev => {
      const next = !prev;
      onApply({ enableLayer2: next } as any);
      onSetBlendActive?.(next);
      return next;
    });
  }, [onApply, onSetBlendActive]);

  // ── Fire clip ───────────────────────────────────────────────────────────────
  // forceOn = true → always activate (used by scene launch); false → normal toggle (used by individual cell clicks)
  const fireClip = useCallback((layerIdx: number, colIdx: number, ls?: LauncherLayer[], forceOn = false) => {
    const lrs = ls ?? layersRef.current;
    const layer = lrs[layerIdx];
    if (!layer) return;
    const clip = layer.clips[colIdx];

    const isCurrentlyActive = layer.activeCol === colIdx;
    const willBeActive = forceOn ? true : !isCurrentlyActive;

    setLayers(prev => prev.map((l, li) =>
      li === layerIdx ? { ...l, activeCol: willBeActive ? colIdx : null } : l
    ));

    // Track which cell is selected for the PARAMS panel — only on a manual cell
    // tap (forceOn=false). Automated/scene launches (forceOn) skip this so a drum
    // fill doesn't churn the params panel + re-render every switch.
    if (!forceOn) setSelectedCell({ li: layerIdx, ci: colIdx });

    if (!clip) return;
    if (layer.bypassed || layer.muted) return;
    if (willBeActive) onFire?.();

    const layerBlend    = layer.blendMode.toLowerCase();
    const resolvedBlend = globalBlendActive
      ? ((BLEND_MAP[layerBlend] || layerBlend) as BlendMode)
      : 'normal' as BlendMode;

    if (clip.type === 'generator') {
      if (layer.id === 'fx' && clip.sceneMode === '__fx_glitch') {
        onApply({ enableGlitch: forceOn ? true : !(configRef.current as any).enableGlitch } as any);
      } else if (layer.id === 'fx' && clip.sceneMode === '__fx_bass') {
        onApply({ enableBassShake: forceOn ? true : !(configRef.current as any).enableBassShake } as any);
      } else if (layer.id === 'viz' && clip.sceneMode) {
        onApply({ mode: clip.sceneMode as VisualizerMode, blendMode: resolvedBlend });
      }
    } else if (clip.type === 'milkdrop') {
      if (clip.milkdropIdx !== undefined) milkRef.current.onSetIdx(clip.milkdropIdx);
      if (forceOn) {
        // Scene launch: force ON — only toggle if milkdrop is currently off
        if (!milkRef.current.enabled) milkRef.current.onToggle();
      } else {
        milkRef.current.onToggle();
      }
      milkRef.current.onSetBlendMode?.(resolvedBlend);
      milkRef.current.onSetOpacity?.((clip.opacity ?? 1) * layer.opacity);
    } else if (clip.type === 'media' && clip.mediaUrl) {
      onSetLayerMedia(layerIdx, { url: clip.mediaUrl, type: clip.mediaType ?? 'video', id: clip.id }, resolvedBlend, (clip.opacity ?? 1) * layer.opacity, layer.id);
    } else if (clip.type === 'shader' && clip.shaderSrc) {
      // forceOn: always load shader; else toggle (load if was off, clear if was on)
      const shouldLoad = forceOn ? true : !isCurrentlyActive;
      onLayerShader?.(
        layerIdx,
        shouldLoad ? clip.shaderSrc : null,
        resolvedBlend,
        (clip.opacity ?? 1) * layer.opacity,
        clip.params ?? [0.5, 0.5, 0.5, 0.5],
      );
    } else if (clip.type === 'color' && clip.fillColor) {
      onSetLayerMedia(layerIdx, null, undefined, undefined, layer.id);
    }
  }, [onApply, onSetLayerMedia, onLayerShader, globalBlendActive, onFire]);

  // Stop all program outputs from a column and clear its activeCol across all layers.
  // Called before launching a new scene so the previous column goes dark.
  const clearColumn = useCallback((colIdx: number, lrs: LauncherLayer[]) => {
    lrs.forEach((layer, li) => {
      if (layer.activeCol !== colIdx) return; // layer wasn't driven by this column
      const clip = layer.clips[colIdx];
      if (!clip || layer.bypassed || layer.muted) return;
      if (clip.type === 'shader') {
        onLayerShader?.(li, null, 'normal', 1, [0.5, 0.5, 0.5, 0.5]);
      } else if (clip.type === 'milkdrop') {
        if (milkRef.current.enabled) milkRef.current.onToggle(); // force OFF
      } else if (clip.type === 'media') {
        onSetLayerMedia(li, null, undefined, undefined, layer.id);
      }
      // generators intentionally not cleared — the visualizer mode persists until a new one is set
    });
    setLayers(prev => prev.map(l => ({
      ...l,
      activeCol: l.activeCol === colIdx ? null : l.activeCol,
    })));
  }, [onLayerShader, onSetLayerMedia]);

  // ── Scene launch — exclusive: only ONE column drives program out at a time ──
  const launchScene = useCallback((colIdx: number) => {
    const lrs = layersRef.current;
    const prevCol = activeSceneColRef.current;

    // Tear down the previous scene column before firing the next
    if (prevCol !== null && prevCol !== colIdx) {
      clearColumn(prevCol, lrs);
    }

    // Force-activate every row in the new column (no toggle, always on)
    lrs.forEach((_, li) => fireClip(li, colIdx, lrs, true));

    activeSceneColRef.current = colIdx;
    onSceneLaunch?.(colIdx); // record the cut for the live → Fabula EDL/timeline
  }, [clearColumn, fireClip, onSceneLaunch]);

  // Stable ref so automation effects always call the latest launchScene without
  // listing it as a dependency (which would restart the effect on every fire).
  const launchSceneRef = useRef<(colIdx: number) => void>(() => {});
  useEffect(() => { launchSceneRef.current = launchScene; }, [launchScene]);
  const fireClipRef = useRef<typeof fireClip>(fireClip);
  useEffect(() => { fireClipRef.current = fireClip; }, [fireClip]);

  // Config value refs — beat mode reads these instead of capturing stale closures
  const sceneAutoBarsRef = useRef(sceneAutoBars);
  useEffect(() => { sceneAutoBarsRef.current = sceneAutoBars; }, [sceneAutoBars]);
  const rotationMusicGovernRef = useRef(config.rotationMusicGovern);
  useEffect(() => { rotationMusicGovernRef.current = config.rotationMusicGovern; }, [config.rotationMusicGovern]);

  // ── Row automation timers ────────────────────────────────────────────────────
  // Sequential mode marches through ALL columns left-to-right (same scene order
  // as the launcher grid), so every auto-enabled row stays in the same column.
  // fireClip is accessed via fireClipRef so the interval never restarts on a fire.
  useEffect(() => {
    const intervals: ReturnType<typeof setInterval>[] = [];
    layers.forEach((layer, li) => {
      if (!layer.autoMode || layer.autoMode === 'off') return;
      const ms = (layer.autoInterval ?? 4) * 1000;
      const id = setInterval(() => {
        const lrs = layersRef.current;
        const l = lrs[li];
        if (!l || !l.autoMode || l.autoMode === 'off' || l.bypassed || l.muted) return;
        const cc = lrs[0]?.clips.length ?? NUM_COLS;
        let nextCol: number;
        if (l.autoMode === 'random') {
          const filled = l.clips.map((c, i) => c ? i : -1).filter(i => i >= 0);
          if (filled.length === 0) return;
          nextCol = filled[Math.floor(Math.random() * filled.length)];
        } else {
          // Advance through all columns in scene order (left to right) so all
          // rows cycle in sync with the clip launcher column progression.
          nextCol = ((l.activeCol ?? -1) + 1 + cc) % cc;
          for (let t = 0; t < cc; t++) {
            if (l.clips[nextCol] != null) break;
            nextCol = (nextCol + 1) % cc;
          }
          if (l.clips[nextCol] == null) return; // row has no clips at all
        }
        fireClipRef.current(li, nextCol, lrs);
      }, ms);
      intervals.push(id);
    });
    return () => intervals.forEach(clearInterval);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layers.map(l => `${l.id}:${l.autoMode}:${l.autoInterval}`).join(',')]);

  // ── Scene automation — time mode ────────────────────────────────────────────
  // launchScene is intentionally NOT in deps — we use launchSceneRef to call the
  // latest version without restarting the interval every time it fires a scene.
  useEffect(() => {
    if (sceneAutoMode === 'off' || sceneAutoTrigger !== 'time') return;
    const ms = sceneAutoInterval * 1000;
    const id = setInterval(() => {
      const lrs = layersRef.current;
      const cc = lrs[0]?.clips.length ?? NUM_COLS;
      let nextCol: number;
      if (sceneAutoMode === 'random') {
        // Only pick columns that actually have content
        const nonEmpty = Array.from({ length: cc }, (_, i) => i)
          .filter(c => lrs.some(l => l.clips[c] != null));
        nextCol = nonEmpty.length > 0
          ? nonEmpty[Math.floor(Math.random() * nonEmpty.length)]
          : Math.floor(Math.random() * cc);
      } else {
        // Sequential — advance, skipping empty columns
        let candidate = (sceneAutoColRef.current + 1) % cc;
        for (let t = 0; t < cc; t++) {
          if (lrs.some(l => l.clips[candidate] != null)) break;
          candidate = (candidate + 1) % cc;
        }
        sceneAutoColRef.current = candidate;
        nextCol = candidate;
      }
      launchSceneRef.current(nextCol);
    }, ms);
    return () => clearInterval(id);
  }, [sceneAutoMode, sceneAutoTrigger, sceneAutoInterval]);

  // ── Scene automation — beat mode ─────────────────────────────────────────────
  // Derives live BPM from rolling beat-interval averaging, fires scene changes on
  // exact bar boundaries. Uses launchSceneRef so firing a scene never restarts the
  // effect (which would reset nextSceneAt → infinite stuck-on-scene-0 loop).
  useEffect(() => {
    if (sceneAutoMode === 'off' || sceneAutoTrigger !== 'beat' || !analyser) return;

    const sampler = new AudioDriverSampler();
    let rafId: number;

    // Start the clock immediately — don't wait for a beat to arrive before the
    // first scene fires. Uses sceneAutoBarsRef so bar length updates live, and
    // sampler.bpm so the bar grid tracks the live tempo driver.
    // DRUM-DRIVEN: scene switches fire on KICK/SNARE transients, with the minimum
    // gap shrinking as drum density rises — so a fill rapid-fires switches and the
    // groove relaxes back to ~beat pace. sceneAutoBars sets the groove spacing
    // (beats-between-switches when drums are sparse).
    const beatPeriod = () => 60000 / Math.max(40, sampler.bpm);
    const grooveGap  = () => beatPeriod() * Math.max(1, sceneAutoBarsRef.current);
    const FLOOR_MS   = 90; // hard anti-strobe minimum between switches
    let lastSwitch = performance.now() - 10000;

    const advance = () => {
      const lrs = layersRef.current;
      const cc = lrs[0]?.clips.length ?? NUM_COLS;
      let nextCol: number;
      if (sceneAutoMode === 'random') {
        const nonEmpty = Array.from({ length: cc }, (_, i) => i)
          .filter(c => lrs.some(l => l.clips[c] != null));
        nextCol = nonEmpty.length > 0
          ? nonEmpty[Math.floor(Math.random() * nonEmpty.length)]
          : Math.floor(Math.random() * cc);
      } else {
        let candidate = (sceneAutoColRef.current + 1) % cc;
        for (let t = 0; t < cc; t++) {
          if (lrs.some(l => l.clips[candidate] != null)) break;
          candidate = (candidate + 1) % cc;
        }
        sceneAutoColRef.current = candidate;
        nextCol = candidate;
      }
      launchSceneRef.current(nextCol);
    };

    const tick = () => {
      const now = performance.now();
      sampler.update(analyser, now);  // tempo + kick/snare transients + density

      const transient = sampler.isKick || sampler.isSnare;
      const groove = grooveGap();
      // Drum density (fills ride high) shrinks the gap toward the floor → rapid-fire;
      // sparse groove relaxes it back toward ~beat pace.
      const dynamicGap = Math.max(FLOOR_MS, groove * (1 - sampler.density * 0.9));

      let fire = false;
      if (transient && now - lastSwitch >= dynamicGap) fire = true;   // on the drums
      else if (now - lastSwitch >= groove * 2.5) fire = true;          // slow fallback when beatless

      if (fire) { advance(); lastSwitch = now; }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // sceneAutoBars/rotationMusicGovern/launchScene intentionally excluded — stable
    // refs are used instead so the effect never restarts when those values change.
  }, [sceneAutoMode, sceneAutoTrigger, analyser]);

  // ── Driver bus — scene + row target mappings (Steps 3–4) ──────────────────────
  // A single rAF loop that samples the audio drivers, derives a 0–1 signal per
  // driver, and applies every enabled mapping independently:
  //   • scene targets → advance the active column on the driver's schedule (Step 3)
  //   • row targets   → modulate layer opacity / shader params live (Step 4)
  // Additive to the legacy Scene Automation panel (left untouched, so it can't
  // regress). Restarts only when the *structure* of enabled mappings changes;
  // depth/rate read live from mappingsRef so dragging a slider never resets the
  // scheduling clocks or signal envelopes.
  const mappingKey = mappings
    .filter(m => m.enabled)
    .map(m => `${m.id}:${m.driver}:${m.target}:${m.targetLayerId ?? ''}:${m.targetParamIdx ?? ''}`)
    .join(',');
  useEffect(() => {
    if (!mappingKey) return; // no enabled mappings → bus idle

    const sampler = new AudioDriverSampler();
    let rafId: number;
    let lastNow = performance.now();

    // Shared per-driver signal state — computed once per frame, reused by every mapping.
    let beatEnv  = 0; // decaying pulse: 1 on onset, falls toward 0
    let lfoPhase = 0; // tempo LFO phase, in cycles
    let barPhase = 0; // measure sawtooth, 0–1 across one bar

    // Tempo-grid helpers — effect-scoped so both getSched (initial delay) and tick
    // (rescheduling) can use them. Read sampler.bpm live at call time.
    const beatMs = (beats: number) => (60000 / sampler.bpm) * beats;
    const barMs  = (bars: number)  => (60000 / sampler.bpm) * 4 * bars;

    // Per-mapping state: scene scheduling + last pushed row value (push throttle).
    type Sched = { nextAt: number; beatAcc: number; lastFire: number; lastPush: number };
    const sched = new Map<string, Sched>();
    const getSched = (id: string, now: number): Sched => {
      let s = sched.get(id);
      if (!s) {
        // Don't fire on the first frame — start the clock one cycle out so the
        // user has time to observe and react before the first scene advance.
        const m = mappingsRef.current.find(mp => mp.id === id);
        let initDelay = 0;
        if (m?.target === 'scene') {
          const r = m.rate ?? defaultRate(m.driver);
          if (m.driver === 'measure') initDelay = barMs(r);
          else if (m.driver === 'tempo') initDelay = beatMs(r);
          else initDelay = 2000; // intensity/beat: 2s grace on load
        }
        s = { nextAt: now + initDelay, beatAcc: 0, lastFire: 0, lastPush: -1 };
        sched.set(id, s);
      }
      return s;
    };

    // Advance to the next non-empty column after the bus's current position.
    const advanceScene = () => {
      const lrs = layersRef.current;
      const cc = lrs[0]?.clips.length ?? NUM_COLS;
      let candidate = (busSceneColRef.current + 1) % cc;
      for (let t = 0; t < cc; t++) {
        if (lrs.some(l => l.clips[candidate] != null)) break;
        candidate = (candidate + 1) % cc;
      }
      busSceneColRef.current = candidate;
      launchSceneRef.current(candidate);
    };

    const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastNow) / 1000); // seconds, capped to survive tab stalls
      lastNow = now;
      // Audio-driven values only update with an analyser. Without one, bpm stays at
      // its 120 default (clock drivers keep running) while isBeat/intensity stay 0.
      if (analyser) sampler.update(analyser, now);

      // ── Derive the shared 0–1 driver signals for this frame ──
      if (sampler.isBeat) beatEnv = 1; else beatEnv = Math.max(0, beatEnv - dt * 4); // ~250ms decay
      lfoPhase = (lfoPhase + (sampler.bpm / 60) * dt) % 1;
      const barLenSec = (60 / sampler.bpm) * 4;
      barPhase = (barPhase + dt / barLenSec) % 1;
      const signalFor = (driver: DriverKind): number => {
        if (driver === 'intensity') return sampler.intensity;
        if (driver === 'beat')      return beatEnv;
        if (driver === 'tempo')     return (Math.sin(2 * Math.PI * lfoPhase) + 1) / 2;
        return barPhase; // measure — sawtooth across the bar
      };

      const beatNow = sampler.isBeat;
      const lrs     = layersRef.current;

      for (const m of mappingsRef.current) {
        if (!m.enabled) continue;
        const s = getSched(m.id, now);

        // ── Scene targets (Step 3) ──
        // Respect the legacy "SCENE AUTO" off switch — if it's off, no automation
        // pathway (legacy OR driver matrix) should advance scenes.
        if (m.target === 'scene') {
          if (sceneAutoModeRef.current === 'off') continue;
          const rate = m.rate ?? defaultRate(m.driver);
          let fire = false;
          if (m.driver === 'beat') {
            if (beatNow) { s.beatAcc++; if (s.beatAcc >= rate) { s.beatAcc = 0; fire = true; } }
          } else if (m.driver === 'measure') {
            if (now >= s.nextAt) { fire = true; s.nextAt = now + barMs(rate); }
          } else if (m.driver === 'tempo') {
            if (now >= s.nextAt) { fire = true; s.nextAt = now + beatMs(rate); }
          } else if (m.driver === 'intensity') {
            const threshold = 0.5 + (1 - m.depth) * 0.4; // depth 1 → 0.5, depth 0 → 0.9
            if (sampler.intensity > threshold && (now - s.lastFire) > 250) { fire = true; s.lastFire = now; }
          }
          if (fire) advanceScene();
          continue;
        }

        // ── Row targets (Step 4) ──
        const layerIdx = lrs.findIndex(l => l.id === m.targetLayerId);
        if (layerIdx === -1) continue;
        const layer = lrs[layerIdx];
        if (layer.bypassed || layer.muted) continue;
        const signal     = signalFor(m.driver);
        const activeClip = layer.activeCol != null ? layer.clips[layer.activeCol] : null;

        if (m.target === 'rowParam') {
          // Modulate a shader param around its set base. Live-applicable only to an
          // active shader clip (onShaderParamsChange doesn't reset shader time).
          if (activeClip?.type !== 'shader') continue;
          const idx  = m.targetParamIdx ?? 0;
          const base = activeClip.params?.[idx] ?? 0.5;
          const out  = clamp01(base * (1 - m.depth) + signal * m.depth);
          if (Math.abs(out - s.lastPush) < 0.004) continue; // skip redundant setstates
          s.lastPush = out;
          const newParams = [...(activeClip.params ?? [0.5, 0.5, 0.5, 0.5])];
          newParams[idx] = out;
          onShaderParamsChange?.(layerIdx, newParams);

        } else if (m.target === 'rowOpacity') {
          const base = layer.opacity;
          const out  = clamp01(base * ((1 - m.depth) + m.depth * signal));
          // Record for the real composite (Step 5 reads layerModRef for every layer type).
          layerModRef.current[m.targetLayerId!] = { ...(layerModRef.current[m.targetLayerId!] ?? {}), opacity: out };
          if (Math.abs(out - s.lastPush) < 0.004) continue; // skip redundant pushes
          s.lastPush = out;
          // Route to whichever live surface fits the layer's active clip:
          //   milkdrop → its dedicated opacity setter; everything else → the Studio
          //   modulation pipe (Step 5a), which applies it to shader layers today.
          if (activeClip?.type === 'milkdrop' && milkRef.current.enabled) {
            milkRef.current.onSetOpacity?.(out);
          } else {
            onLayerModulation?.(layerIdx, m.targetLayerId!, { opacity: out });
          }

        } else if (m.target === 'rowBlendAmount') {
          // No blend-amount in the composite yet — recorded for Step 5.
          layerModRef.current[m.targetLayerId!] = { ...(layerModRef.current[m.targetLayerId!] ?? {}), blendAmount: clamp01(signal * m.depth) };
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // Only mappingKey + analyser in deps — depth/rate read live via mappingsRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mappingKey, analyser]);

  // ── Add / remove layer ──────────────────────────────────────────────────────
  const addLayer = useCallback(() => {
    setLayers(prev => {
      const n = prev.length + 1;
      return [...prev, {
        id:        `layer-${Date.now()}`,
        name:      `LAYER ${n}`,
        blendMode: 'Screen',
        opacity:   1,
        bypassed:  false,
        muted:     false,
        clips:     Array(NUM_COLS).fill(null),
        activeCol: null,
      }];
    });
  }, []);

  const deleteLayer = useCallback((li: number) => {
    setLayers(prev => prev.filter((_, i) => i !== li));
  }, []);

  // ── Driver matrix mappings (Step 2: editor state only, not yet live) ──────────
  const addMapping = useCallback(() => {
    setMappings(prev => [...prev, makeMapping({ targetLayerId: layersRef.current[0]?.id })]);
  }, []);
  const updateMapping = useCallback((id: string, patch: Partial<Mapping>) => {
    setMappings(prev => prev.map(m => m.id === id ? { ...m, ...patch } : m));
  }, []);
  const deleteMapping = useCallback((id: string) => {
    setMappings(prev => prev.filter(m => m.id !== id));
  }, []);

  // ── Update single clip field ────────────────────────────────────────────────
  const updateClip = useCallback((li: number, ci: number, patch: Partial<LauncherClip>) => {
    setLayers(prev => prev.map((l, i) =>
      i === li ? {
        ...l,
        clips: l.clips.map((c, ci2) => ci2 === ci && c ? { ...c, ...patch } : c),
      } : l
    ));
  }, []);

  // ── MIDI ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    let flashTimer: ReturnType<typeof setTimeout>;
    let activeTimer: ReturnType<typeof setTimeout>;

    const handler = (e: Event) => {
      const d = (e as CustomEvent).detail as MidiEventData;
      if (!d) return;
      const note = d.note;
      if (note < 60 || note > 75) return;
      const padIdx = note - 60;
      const row    = padIdx >> 2;
      const col    = padIdx % 4;

      setFlashedPads(prev => new Set([...prev, padIdx]));
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => setFlashedPads(new Set()), 180);

      setMidiActive(true);
      clearTimeout(activeTimer);
      activeTimer = setTimeout(() => setMidiActive(false), 800);

      if (row === 3) launchScene(col);
      else           fireClip(row, col);
    };

    window.addEventListener('plajah-midi-note-on', handler);
    return () => {
      window.removeEventListener('plajah-midi-note-on', handler);
      clearTimeout(flashTimer);
      clearTimeout(activeTimer);
    };
  }, [fireClip, launchScene]);

  // ── Layer update ────────────────────────────────────────────────────────────
  const updateLayer = useCallback((li: number, patch: Partial<LauncherLayer>) => {
    setLayers(prev => prev.map((l, i) => i === li ? { ...l, ...patch } : l));
  }, []);

  // ── Drop / assign ───────────────────────────────────────────────────────────
  const dropMedia = useCallback((li: number, ci: number, file: File) => {
    const blobUrl   = URL.createObjectURL(file);
    const mediaType: 'video' | 'image' = file.type.startsWith('video/') ? 'video' : 'image';
    const clipId    = `media-${li}-${ci}-${Date.now()}`;
    const clip: LauncherClip = {
      id: clipId, type: 'media', name: file.name.replace(/\.[^.]+$/, '').slice(0, 18).toUpperCase(),
      color: '#6366f1', mediaUrl: blobUrl, mediaType, loop: true, opacity: 1,
    };
    if (mediaType === 'video' && !preloadRef.current[blobUrl]) {
      const el = document.createElement('video');
      el.src = blobUrl; el.preload = 'auto'; el.muted = true; el.load();
      preloadRef.current[blobUrl] = el;
    }
    setLayers(prev => prev.map((l, i) =>
      i === li ? { ...l, clips: l.clips.map((c, ci2) => ci2 === ci ? clip : c) } : l
    ));
    // Async: encode as data-URL for persistence (survives page refresh + project save)
    // Skip large videos (>20 MB) to avoid crashing localStorage
    if (file.size < 20 * 1024 * 1024) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        setLayers(prev => prev.map((l, i) =>
          i === li ? { ...l, clips: l.clips.map(c => c?.id === clipId ? { ...c, mediaUrl: dataUrl } : c) } : l
        ));
      };
      reader.readAsDataURL(file);
    }
  }, []);

  const assignClip = useCallback((li: number, ci: number, clip: LauncherClip) => {
    setLayers(prev => prev.map((l, i) =>
      i === li ? { ...l, clips: l.clips.map((c, ci2) => ci2 === ci ? { ...clip, id: `${clip.id}-${Date.now()}` } : c) } : l
    ));
  }, []);

  const clearClip = useCallback((li: number, ci: number) => {
    setLayers(prev => prev.map((l, i) =>
      i === li ? { ...l, clips: l.clips.map((c, ci2) => ci2 === ci ? null : c), activeCol: l.activeCol === ci ? -1 : l.activeCol } : l
    ));
  }, []);

  const copyClipToNext = useCallback((li: number, ci: number) => {
    setLayers(prev => {
      const layer = prev[li];
      if (!layer) return prev;
      const clip = layer.clips[ci];
      if (!clip) return prev;
      const nextCi = ci + 1;
      // Extend columns if needed (up to 20)
      const needsExpand = nextCi >= layer.clips.length;
      if (needsExpand && layer.clips.length >= 20) return prev;
      return prev.map((l, i) => {
        if (i !== li) {
          if (needsExpand) return { ...l, clips: [...l.clips, null] };
          return l;
        }
        const newClips = needsExpand ? [...l.clips, { ...clip, id: `${clip.id}-copy-${Date.now()}` }]
          : l.clips.map((c, idx) => idx === nextCi ? { ...clip, id: `${clip.id}-copy-${Date.now()}` } : c);
        return { ...l, clips: newClips };
      });
    });
  }, []);

  const clearRow = useCallback((li: number) => {
    setLayers(prev => prev.map((l, i) =>
      i === li ? { ...l, clips: l.clips.map(() => null), activeCol: null } : l
    ));
  }, []);

  const clearScene = useCallback((ci: number) => {
    setLayers(prev => prev.map(l => ({
      ...l,
      clips: l.clips.map((c, i) => i === ci ? null : c),
      activeCol: l.activeCol === ci ? null : l.activeCol,
    })));
  }, []);

  // Scene right-click menu — the shared design-system primitive (ctx = column).
  const sceneMenu = useContextMenu<number>((col) => [
    { kind: 'header', label: `Scene ${col + 1}` },
    { id: 'launch', label: 'Launch scene', icon: <Play size={14} />, onSelect: (c) => launchScene(c) },
    { kind: 'separator' },
    { id: 'clear', label: 'Clear scene', danger: true, icon: <Trash2 size={14} />, onSelect: (c) => clearScene(c) },
  ] as MenuNode<number>[]);

  const Pickr = ({ value, opts, onChange, label }: { value: string | number; opts: [string | number, string][]; onChange: (v: string) => void; label: string }) =>
    <label className="px-l">{label}<select className="px-field" value={value} onChange={e => onChange(e.target.value)}>{opts.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>;
  const sel = selectedCell, selLayer = sel ? layers[sel.li] : null, selClip = selLayer?.clips[sel!.ci] ?? null;

  const autoPanel = <>
    <section className="px-panel px-side"><h3>Change scenes by itself</h3>
      <div className="px-row">{(['off', 'next', 'random'] as const).map(m => <button key={m} className="px-b" aria-pressed={sceneAutoMode === m} onClick={() => setSceneAutoMode(m)}>{{ off: 'Off', next: 'In order', random: 'Random' }[m]}</button>)}</div>
      <div className="px-row" style={{ alignItems: 'flex-end' }}>
        {Pickr({ label: 'Change', value: sceneAutoTrigger, opts: [['time', 'Every few seconds'], ['beat', 'On the bar']], onChange: v => setSceneAutoTrigger(v as 'time' | 'beat') })}
        {sceneAutoTrigger === 'time' ? <Slide label="Seconds" say={`${sceneAutoInterval}`} min={1} max={60} value={sceneAutoInterval} onChange={setSceneAutoInterval} />
          : Pickr({ label: 'Bars', value: sceneAutoBars, opts: [2, 4, 8, 16].map(b => [b, `${b} bars`]), onChange: v => setSceneAutoBars(Number(v) as 2 | 4 | 8 | 16) })}
      </div>
      {onSyncSceneAuto && <button className="px-b" onClick={() => { if (sceneAutoMode === 'off') setSceneAutoMode('next'); onSyncSceneAuto(sceneAutoInterval); }}>Use this timing for the backgrounds too</button>}
    </section>
    <section className="px-panel px-side"><h3>Let the music move things</h3>
      <p className="px-quiet">Send the beat, the bar or the loudness to a scene change, a layer or a slider.</p>
      {mappings.map(m => { const tk = TARGET_KINDS.find(t => t.id === m.target)!; return (
        <div key={m.id} className="px-map" style={{ opacity: m.enabled ? 1 : .55 }}>
          <div className="px-row" style={{ alignItems: 'flex-end' }}>
            {Pickr({ label: 'From', value: m.driver, opts: DRIVER_KINDS.map(d => [d.id, d.label]), onChange: v => updateMapping(m.id, { driver: v as DriverKind }) })}
            {Pickr({ label: 'To', value: m.target, opts: TARGET_KINDS.map(t => [t.id, t.label]), onChange: v => { const target = v as TargetKind, patch: Partial<Mapping> = { target }; if (isRowTarget(target) && !m.targetLayerId) patch.targetLayerId = layersRef.current[0]?.id; updateMapping(m.id, patch); } })}
            {m.target === 'scene' && m.driver !== 'intensity' && Pickr({ label: 'Every', value: m.rate ?? defaultRate(m.driver), opts: sceneRateOptions(m.driver).map(r => [r, `${r} ${m.driver === 'measure' ? 'bar' : 'beat'}${r > 1 ? 's' : ''}`]), onChange: v => updateMapping(m.id, { rate: Number(v) }) })}
            {tk.needsLayer && Pickr({ label: 'Layer', value: m.targetLayerId ?? '', opts: layers.map(l => [l.id, LAYER_NAMES[l.name] ?? l.name]), onChange: v => updateMapping(m.id, { targetLayerId: v }) })}
            {tk.needsParam && Pickr({ label: 'Slider', value: m.targetParamIdx ?? 0, opts: [1, 2, 3, 4].map(n => [n - 1, `Slider ${n}`]), onChange: v => updateMapping(m.id, { targetParamIdx: Number(v) }) })}
          </div>
          <Slide label="How much" say={`${Math.round(m.depth * 100)}%`} value={Math.round(m.depth * 100)} onChange={v => updateMapping(m.id, { depth: v / 100 })} />
          <div className="px-row"><button className="px-b" aria-pressed={m.enabled} onClick={() => updateMapping(m.id, { enabled: !m.enabled })}>{m.enabled ? 'On' : 'Off'}</button><button className="px-b" onClick={() => deleteMapping(m.id)}>Remove</button></div>
        </div>); })}
      <button className="px-b" onClick={addMapping}>Add a link</button>
    </section>
  </>;

  const clipPanel = <section className="px-panel px-side"><h3>{selClip ? selClip.name : 'The clip you picked'}</h3>
    {!selClip || !sel || !selLayer ? <p className="px-quiet">Click a clip in the grid and its own controls appear here.</p> : <>
      <Slide label="Clip opacity" say={`${Math.round((selClip.opacity ?? 1) * 100)}%`} value={Math.round((selClip.opacity ?? 1) * 100)} onChange={v => updateClip(sel.li, sel.ci, { opacity: v / 100 })} />
      {selClip.type === 'shader' && [0, 1, 2, 3].map(i => { const v = selClip.params?.[i] ?? .5, name = shaderLibrary?.find(w => w.src === selClip.shaderSrc)?.params?.[i]?.name ?? `Slider ${i + 1}`;
        return <Slide key={i} label={name.replace(/^./, x => x.toUpperCase())} say={`${Math.round(v * 100)}%`} value={Math.round(v * 100)} onChange={n => { const params = [0, 1, 2, 3].map(k => k === i ? n / 100 : selClip.params?.[k] ?? .5); updateClip(sel.li, sel.ci, { params }); onShaderParamsChange?.(sel.li, params); }} />; })}
      {selClip.type === 'milkdrop' && <Slide label="Blend time" say={`${((selClip.params?.[0] ?? .5) * 4 + .5).toFixed(1)} s`} value={Math.round((selClip.params?.[0] ?? .5) * 100)} onChange={n => updateClip(sel.li, sel.ci, { params: [n / 100] })} />}
      <div className="px-row"><button className="px-b" onClick={() => setPicking(sel)}>Change clip</button><button className="px-b" onClick={() => clearClip(sel.li, sel.ci)}>Clear cell</button></div>
    </>}
  </section>;

  // ── Render ──────────────────────────────────────────────────────────────
  return <>
    {sceneMenu.node}
    <div className="pxg" aria-label="Clips">
      <div className="pxg-row" style={grid(colCount)}>
        <span className="px-quiet" style={{ alignSelf: 'center', paddingLeft: 10 }}>Click to play</span>
        {Array.from({ length: colCount }, (_, c) => <button key={c} className="pxg-scene" data-on={layers.some(l => l.activeCol === c && !!l.clips[c] && !l.bypassed && !l.muted)} title={`Play everything in scene ${c + 1}. Right-click to clear it.`} onClick={() => launchScene(c)} {...sceneMenu.bind(c)}><Play size={13} fill="currentColor" />Scene {c + 1}</button>)}
      </div>
      {layers.map((layer, li) => (
        <LayerRow key={layer.id} layer={layer} layerIdx={li} flashedPads={flashedPads} thumbs={milkdrop.thumbnails ?? {}}
          onUpdateLayer={patch => updateLayer(li, patch)} onUpdateClip={(ci, patch) => updateClip(li, ci, patch)}
          onFireClip={ci => fireClip(li, ci)} onDropMedia={(ci, f) => dropMedia(li, ci, f)} onChoose={ci => setPicking({ li, ci })}
          onClearClip={ci => clearClip(li, ci)} onCopyClip={ci => copyClipToNext(li, ci)} onClearRow={() => clearRow(li)}
          onDeleteLayer={() => deleteLayer(li)} isDefaultLayer={li < 3} />
      )).reverse()}
    </div>
    <div className="px-row" style={{ marginTop: 10 }}>
      <button className="px-b" onClick={addLayer}>Add a layer</button>
      <button className="px-b" disabled={colCount >= 20} onClick={() => setLayers(prev => prev.map(l => ({ ...l, clips: [...l.clips, null] })))}>Add a scene</button>
      <button className="px-b" aria-pressed={globalBlendActive} title="Mix layers together, or simply stack them" onClick={toggleBlend}>Blend layers</button>
      {midiActive && <span className="px-quiet">MIDI pads P1 to P12 play the clips marked P</span>}
    </div>
    {picking && layers[picking.li] && <CellPicker where={`${LAYER_NAMES[layers[picking.li].name] ?? layers[picking.li].name}, scene ${picking.ci + 1}`} thumbs={milkdrop.thumbnails ?? {}} onClose={() => setPicking(null)}
      onPick={c => { assignClip(picking.li, picking.ci, c); setPicking(null); }} onFile={f => { dropMedia(picking.li, picking.ci, f); setPicking(null); }} />}
    {dock && dockTab && createPortal(dockTab === 'auto' ? autoPanel : clipPanel, dock)}
  </>;
};

export default ClipLauncher;
