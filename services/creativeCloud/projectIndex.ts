// services/creativeCloud/projectIndex.ts — one list of everything a person has made in Plajah's creative tools.
//
// Nothing new is written for it: each tool already registers its projects when it saves.
//   creativeProjects/{kind}__{localId}   the creative cloud head every scheduleCreativeSync() keeps (Tela, Chora
//                                        Studio grooves + album projects, Comic, Merch, Argilla, Anima, Pixels,
//                                        Sermon Prep, Slideshow, Newsroom, Light board, Motion, Game, Build Studio…)
//   fabula_projects/{id}                 Fabula's own index (services/fabulaProjects.js)
//   scripts/{id}                         Lorea screenplays
// Drive and Content HQ read the merged list (projectIndexClient.ts), so a new tool only needs to sync through
// cloudStore — and, if it opens by id, an entry in CREATIVE_APPS below.
//
// Pure: no Firebase, no DOM.

import { CANVAS_BRAND } from '../tela/telaBrand';
export type CreativeSource = 'cloud' | 'fabula' | 'script';

export interface CreativeProjectEntry {
  /** Unique across sources: `${source}:${kind}__${localId}`. */
  key: string;
  source: CreativeSource;
  kind: string;
  localId: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  sizeBytes?: number;
  coverUrl?: string;
  /** Short line under the title (device it was saved on, scenes, …). */
  detail?: string;
}

/** How to open one kind of project. `event` is dispatched on window with `detail(localId)`. */
export interface CreativeApp {
  label: string;
  /** Short badge text in lists. */
  badge: string;
  /** Badge colour (Plajah DS accents). */
  color: string;
  /** lucide icon name (driveUi maps it). */
  icon: 'doc' | 'music' | 'film' | 'image' | 'cube' | 'book' | 'shirt' | 'slides' | 'light' | 'game' | 'motion' | 'news' | 'build';
  open?: { event: string; detail: (localId: string) => Record<string, unknown> } | { view: string; params?: (localId: string) => Record<string, unknown> } | { fabula: true };
  /** Sharing: 'link' = Tela's anyone-with-the-link; 'app' = the app's own Share (opens the app). */
  share: 'link' | 'app' | 'none';
}

export const CREATIVE_APPS: Record<string, CreativeApp> = {
  tela: { label: CANVAS_BRAND, badge: 'TELA', color: '#a5b4fc', icon: 'doc', open: { event: 'plajah:openTela', detail: (docId) => ({ docId, returnTo: { label: 'Drive' } }) }, share: 'link' },
  comic: { label: 'Comic', badge: 'COMIC', color: '#fda4af', icon: 'book', open: { view: 'TELA' }, share: 'app' },
  beats: { label: 'Chora Studio', badge: 'CHORA', color: '#f0abfc', icon: 'music', open: { event: 'OPEN_MELOS_BEATS', detail: (grooveId) => ({ grooveId }) }, share: 'app' },
  melos: { label: 'Chora album', badge: 'CHORA', color: '#f0abfc', icon: 'music', open: { event: 'OPEN_MELOS_BEATS', detail: (id) => ({ productionId: melosProductionOf(id) }) }, share: 'app' },
  fabula: { label: 'Fabula', badge: 'FABULA', color: '#fb7185', icon: 'film', open: { fabula: true }, share: 'app' },
  anima: { label: 'Anima', badge: 'ANIMA', color: '#fb7185', icon: 'motion', open: { view: 'FABULA' }, share: 'app' },
  pixels: { label: 'Plajah Pixels', badge: 'PIXELS', color: '#6ee7b7', icon: 'image', open: { view: 'PLAJAH_PIXELS' }, share: 'app' },
  script: { label: 'Lorea screenplay', badge: 'LOREA', color: '#fcd34d', icon: 'book', open: { event: 'plajah:openScript', detail: (scriptId) => ({ scriptId }) }, share: 'app' },
  argilla: { label: 'Argilla 3D', badge: '3D', color: '#93c5fd', icon: 'cube', share: 'none' },
  merch: { label: 'Merch', badge: 'MERCH', color: '#fdba74', icon: 'shirt', share: 'none' },
  'sermon-prep': { label: 'Sermon Prep', badge: 'SERMON', color: '#fcd34d', icon: 'book', share: 'none' },
  slideshow: { label: 'Slideshow', badge: 'SHOW', color: '#a5b4fc', icon: 'slides', share: 'none' },
  newsroom: { label: 'Newsroom', badge: 'NEWS', color: '#cbd5e1', icon: 'news', open: { view: 'JOURNALISM_SCHOOL' }, share: 'none' },
  lightboard: { label: 'Light board', badge: 'LIGHT', color: '#fde68a', icon: 'light', share: 'none' },
  motion: { label: 'Motion capture', badge: 'MOCAP', color: '#99f6e4', icon: 'motion', share: 'none' },
  game: { label: 'Game Studio', badge: 'GAME', color: '#c4b5fd', icon: 'game', share: 'none' },
  'build-studio': { label: 'Build Studio', badge: 'BUILD', color: '#fdba74', icon: 'build', open: { view: 'PLAJAH_BUILD' }, share: 'none' },
};

export const appFor = (kind: string): CreativeApp =>
  CREATIVE_APPS[kind] ?? { label: kind.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), badge: kind.slice(0, 6).toUpperCase(), color: '#cbd5e1', icon: 'doc', share: 'none' };

/** Chora album projects are kept as `${productionId}__${projectId}` (useMasterProject.masterProjectLocalId). */
export function melosProductionOf(localId: string): string | undefined {
  const at = localId.indexOf('__');
  const prod = at > 0 ? localId.slice(0, at) : '';
  return prod && prod !== 'local' && !prod.startsWith('_') ? prod : undefined;
}

const num = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (v && typeof v === 'object') {
    const o = v as { toMillis?: () => number; seconds?: number };
    if (typeof o.toMillis === 'function') return o.toMillis();
    if (typeof o.seconds === 'number') return o.seconds * 1000;
  }
  if (typeof v === 'string') { const t = Date.parse(v); return Number.isFinite(t) ? t : 0; }
  return 0;
};

/** creativeProjects head → entry. Kinds that are only internal plumbing are skipped. */
export function entryFromHead(h: Record<string, any>): CreativeProjectEntry | null {
  const kind = String(h?.kind || '');
  const localId = String(h?.localId || '');
  if (!kind || !localId || HIDDEN_KINDS.has(kind)) return null;
  return {
    key: `cloud:${kind}__${localId}`, source: 'cloud', kind, localId,
    title: String(h.title || 'Untitled'), updatedAt: num(h.updatedAt), createdAt: num(h.createdAt) || num(h.updatedAt),
    ...(Number(h.sizeBytes) > 0 ? { sizeBytes: Number(h.sizeBytes) } : {}),
    ...(typeof h.coverUrl === 'string' && h.coverUrl ? { coverUrl: h.coverUrl } : {}),
    ...(h.updatedByDeviceLabel ? { detail: `Saved from ${String(h.updatedByDeviceLabel)}` } : {}),
  };
}

/** Kinds that sync through the creative cloud but aren't projects a person opens by name. */
const HIDDEN_KINDS = new Set<string>(['settings', 'prefs']);

export function entryFromFabula(r: Record<string, any>): CreativeProjectEntry | null {
  const id = String(r?.id || '');
  if (!id) return null;
  const scenes = Number(r.sceneCount) || 0;
  return {
    key: `fabula:fabula__${id}`, source: 'fabula', kind: 'fabula', localId: id,
    title: String(r.title || 'Untitled'), updatedAt: num(r.updated), createdAt: num(r.createdAt) || num(r.updated),
    detail: [String(r.type || 'film').replace(/^\w/, (c) => c.toUpperCase()), scenes ? `${scenes} scene${scenes === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '),
  };
}

export function entryFromScript(id: string, r: Record<string, any>): CreativeProjectEntry | null {
  if (!id) return null;
  return {
    key: `script:script__${id}`, source: 'script', kind: 'script', localId: id,
    title: String(r?.title || 'Untitled screenplay'), updatedAt: num(r?.updatedAt), createdAt: num(r?.createdAt) || num(r?.updatedAt),
    ...(r?.format ? { detail: String(r.format) } : {}),
  };
}

/** One list, newest first. A key seen twice keeps the newer entry. */
export function mergeEntries(...lists: CreativeProjectEntry[][]): CreativeProjectEntry[] {
  const by = new Map<string, CreativeProjectEntry>();
  for (const e of lists.flat()) {
    const had = by.get(e.key);
    if (!had || e.updatedAt > had.updatedAt) by.set(e.key, e);
  }
  return [...by.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.title.localeCompare(b.title));
}

export function filterEntries(list: CreativeProjectEntry[], q: string, kind?: string): CreativeProjectEntry[] {
  const needle = q.trim().toLowerCase();
  return list.filter((e) => (!kind || e.kind === kind || (kind === 'chora' && (e.kind === 'beats' || e.kind === 'melos')))
    && (!needle || e.title.toLowerCase().includes(needle) || appFor(e.kind).label.toLowerCase().includes(needle)));
}

/** A project's stored JSON with its name changed, for tools whose cloud copy carries the title inside. */
export function renamedJson(json: string, title: string): string | null {
  try {
    const o = JSON.parse(json);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    let hit = false;
    for (const k of ['title', 'name']) if (typeof o[k] === 'string') { o[k] = title; hit = true; }
    if (o.publishing && typeof o.publishing === 'object' && typeof o.publishing.title === 'string') { o.publishing.title = title; hit = true; }
    if (!hit) o.title = title;
    if (typeof o.updatedAt === 'number') o.updatedAt = Date.now();
    return JSON.stringify(o);
  } catch {
    return null;
  }
}
