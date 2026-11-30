// Plajah Drive — your files and your organization's shared files, Dropbox-style, with Content HQ's
// asset record on every file.
//   Rail:  My Drive · Recent · Starred · Shared with me · each org Drive · Trash · asset shelves
//          (All assets, Brand kit, In review, Approved, Rights expiring) · storage meter.
//   Main:  breadcrumb (drop on a crumb to move there), search across the Drive, sort, list/grid
//          with image thumbnails, multi-select (click, Ctrl/⌘, Shift, checkboxes, Ctrl+A), drag
//          items onto folders to move, right-click menu, bulk bar, upload files or whole folders.
//   Side:  details + asset panel (status, tags, notes, brand kit, rights, credits).
//   Dialogs: share (people + links), move, preview with previous/next, delete forever.
// Everything goes through a DriveApi (services/drive/client.ts), so the lab runs the same view on
// an in-memory fake.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDownAZ, ArrowLeft, Award, Check, ChevronDown, ChevronRight, Clock, CloudUpload, Download, Eye, Folder, FolderInput, FolderPlus, FolderUp, HardDrive, Info, LayoutGrid, List, Loader2, MoreHorizontal, Palette, Pencil, RotateCcw, Search, Share2, ShieldAlert, Star, Tag, Trash2, Users, X, ClipboardCheck, BadgeCheck, Inbox, Plus, Sparkles } from 'lucide-react';
import {
  ASSET_STATUSES, ASSET_STATUS_LABEL, formatBytes,
  type DriveApi, type DriveItem, type DriveItemPatch, type DriveScope, type DriveShare, type DriveUsage, type DriveViewQuery,
} from '../../services/drive/client';
import { TransferPreviewModal, canPreview, type PreviewFile } from '../files/TransferFilePreview';
import DriveShareDialog from './DriveShareDialog';
import DriveDetailsPanel from './DriveDetailsPanel';
import { CreativeProjectsPanel } from '../creative/CreativeProjectsPanel';
import { DAY, StatusChip, Thumb, iconFor, isImage, when } from './driveUi';

export interface DriveOrg { id: string; name: string }

interface Props {
  api: DriveApi;
  orgs?: DriveOrg[];
  onBack?: () => void;
  onAddStorage?: (org?: string) => void;
  /** Open on a place other than My Drive (e.g. 'shared' from a share email). */
  initialPlace?: 'shared' | 'recent' | 'starred' | 'assets' | 'projects';
}

type Upload = { key: string; name: string; size: number; sent: number; status: 'up' | 'done' | 'error' | 'cancelled'; error?: string; ctrl: AbortController };

/** Where the main pane is. Folder/trash/views belong to the selected Drive (mine or an org's). */
type Place =
  | { k: 'folder' }
  | { k: 'trash' }
  | { k: 'recent' }
  | { k: 'starred' }
  | { k: 'search' }
  | { k: 'assets'; shelf: Shelf }
  | { k: 'shared' }
  | { k: 'sharedIn'; shareId: string; name: string }
  /** Every Tela doc, Chora Studio project, Fabula film… the person owns (components/creative/CreativeProjectsPanel). */
  | { k: 'projects' };

type Shelf = 'all' | 'brand' | 'review' | 'approved' | 'expiring';
const SHELVES: Array<{ id: Shelf; label: string; icon: any; q: Partial<DriveViewQuery> }> = [
  { id: 'all', label: 'All assets', icon: Award, q: {} },
  { id: 'brand', label: 'Brand kit', icon: Palette, q: { brandKit: true } },
  { id: 'review', label: 'In review', icon: ClipboardCheck, q: { status: 'IN_REVIEW' } },
  { id: 'approved', label: 'Approved', icon: BadgeCheck, q: { status: 'APPROVED' } },
  { id: 'expiring', label: 'Rights expiring', icon: ShieldAlert, q: { expiring: true } },
];
const TYPES: Array<{ id: string; label: string }> = [
  { id: '', label: 'All types' }, { id: 'image', label: 'Images' }, { id: 'video', label: 'Video' }, { id: 'audio', label: 'Audio' },
  { id: 'pdf', label: 'PDFs' }, { id: 'doc', label: 'Documents' }, { id: 'archive', label: 'Archives' },
];

type SortKey = 'name' | 'updated' | 'size';
const DRAG_MIME = 'application/x-plajah-drive';

function usageState(u: DriveUsage | null): string {
  if (!u) return 'ok';
  return typeof u.state === 'string' ? u.state : u.state.state;
}

/** Walk a dropped folder (DataTransferItem entries) into files with their relative paths. */
async function filesFromDrop(dt: DataTransfer): Promise<Array<{ file: File; path: string }>> {
  const entries = Array.from(dt.items ?? []).map(i => (i as any).webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length || entries.every((e: any) => e.isFile)) return Array.from(dt.files).map(f => ({ file: f, path: f.name }));
  const out: Array<{ file: File; path: string }> = [];
  const walk = async (entry: any, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const file: File = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, path: prefix + file.name });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch: any[] = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const e of batch) await walk(e, `${prefix}${entry.name}/`);
      }
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

export default function PlajahDrive({ api, orgs = [], onBack, onAddStorage, initialPlace }: Props) {
  const [org, setOrg] = useState<string | undefined>(undefined);
  const [place, setPlace] = useState<Place>(() => (initialPlace === 'assets' ? { k: 'assets', shelf: 'all' } : initialPlace ? { k: initialPlace } as Place : { k: 'folder' }));
  const [parent, setParent] = useState<string | null>(null);
  const [items, setItems] = useState<DriveItem[]>([]);
  const [path, setPath] = useState<Array<{ id: string; name: string }>>([]);
  const [usage, setUsage] = useState<DriveUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [layout, setLayout] = useState<'list' | 'grid'>(() => { try { return (localStorage.getItem('drive.layout') as 'grid') || 'list'; } catch { return 'list'; } });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 });
  const [query, setQuery] = useState('');
  const [typeF, setTypeF] = useState('');
  const [statusF, setStatusF] = useState('');
  const [tagF, setTagF] = useState('');
  const [allTags, setAllTags] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [menu, setMenu] = useState<null | { id: string; x?: number; y?: number }>(null);
  const [newMenu, setNewMenu] = useState(false);
  const [sortMenu, setSortMenu] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [moving, setMoving] = useState<DriveItem[] | null>(null);
  const [sharing, setSharing] = useState<DriveItem | null>(null);
  const [tagging, setTagging] = useState<DriveItem[] | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<DriveItem[] | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [dragging, setDragging] = useState(false);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sharedShares, setSharedShares] = useState<Array<DriveShare & { item: DriveItem }>>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const reqSeq = useRef(0);

  const scope: DriveScope = org ? { kind: 'o', orgId: org } : { kind: 'u' };
  const driveName = org ? (orgs.find(o => o.id === org)?.name ?? 'Organization') : 'My Drive';
  const isFolder = place.k === 'folder';
  const isTrash = place.k === 'trash';
  const isShared = place.k === 'shared' || place.k === 'sharedIn';
  const readOnly = isShared || isTrash;
  const flat = place.k === 'recent' || place.k === 'starred' || place.k === 'search' || place.k === 'assets';
  const hasSharing = !!api.share;
  const hasViews = !!api.view;

  const load = useCallback(async () => {
    const seq = ++reqSeq.current;
    if (place.k === 'projects') { setLoading(false); setError(null); return; }
    setLoading(true); setError(null);
    try {
      let res: { items: DriveItem[]; path: Array<{ id: string; name: string }> };
      if (place.k === 'shared') {
        const s = await api.sharedWithMe!();
        if (seq !== reqSeq.current) return;
        setSharedShares(s);
        res = { items: s.map(x => x.item), path: [] };
      } else if (place.k === 'sharedIn') {
        const r = await api.openShared!(place.shareId, parent);
        res = { items: r.items, path: r.path };
      } else if (flat) {
        const q: DriveViewQuery = place.k === 'assets'
          ? { view: 'assets', ...SHELVES.find(s => s.id === place.shelf)!.q, type: typeF || undefined, tag: tagF || undefined, ...(statusF ? { status: statusF } : {}), q: query.trim() || undefined }
          : place.k === 'search' ? { view: 'search', q: query.trim(), type: typeF || undefined, tag: tagF || undefined, status: statusF || undefined }
          : { view: place.k };
        const r = await api.view!(org, q);
        if (seq !== reqSeq.current) return;
        setAllTags(r.tags);
        res = { items: r.items, path: [] };
      } else {
        res = await api.list(org, isTrash ? null : parent, isTrash);
      }
      const u = isShared ? null : await api.usage(org).catch(() => null);
      if (seq !== reqSeq.current) return;
      setItems(res.items); setPath(res.path); if (!isShared) setUsage(u); setClosed(false);
      setSelected(prev => new Set([...prev].filter(id => res.items.some(i => i.id === id))));
    } catch (e: any) {
      if (seq !== reqSeq.current) return;
      if (e?.code === 'drive_off') setClosed(true);
      else setError(e?.message ?? 'Couldn’t open Drive.');
      setItems([]);
    } finally { if (seq === reqSeq.current) setLoading(false); }
  }, [api, org, parent, place, flat, isTrash, isShared, typeF, statusF, tagF, query]);

  // Searching re-runs after a short pause in typing; everything else immediately.
  useEffect(() => {
    if (place.k === 'search' || place.k === 'assets') { const t = setTimeout(() => void load(), 220); return () => clearTimeout(t); }
    void load();
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem('drive.layout', layout); } catch { /* private mode */ } }, [layout]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3200); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    const close = () => { setMenu(null); setNewMenu(false); setSortMenu(false); };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const go = (o: string | undefined, p: Place = { k: 'folder' }) => {
    setOrg(o); setPlace(p); setParent(null); setSelected(new Set()); setDetails(null);
    if (p.k !== 'search' && p.k !== 'assets') { setQuery(''); setTypeF(''); setStatusF(''); setTagF(''); }
  };
  const openFolder = (id: string | null) => { setParent(id); setSelected(new Set()); };
  /** New folder from anywhere: outside a folder view it starts at the top of the open Drive. */
  const startNewFolder = () => { if (!isFolder) go(isShared ? undefined : org); setNaming(true); };

  const shown = useMemo(() => {
    const list = [...items];
    if (place.k === 'recent' || place.k === 'shared') return list;
    const cmp = (a: DriveItem, b: DriveItem) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      const v = sort.key === 'size' ? a.size - b.size : sort.key === 'updated' ? a.updatedAt - b.updatedAt : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      return v * sort.dir;
    };
    return list.sort(cmp);
  }, [items, sort, place.k]);
  const byId = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);
  const selItems = useMemo(() => shown.filter(i => selected.has(i.id)), [shown, selected]);
  const detailItem = details ? byId.get(details) ?? null : null;

  async function act<T>(fn: () => Promise<T>, done?: string) {
    try { await fn(); if (done) setToast(done); await load(); }
    catch (e: any) { setToast(e?.message ?? 'Something went wrong.'); }
  }

  const shareIdFor = (it: DriveItem) => (place.k === 'sharedIn' ? place.shareId : sharedShares.find(s => s.itemId === it.id)?.id);
  const getUrl = useCallback(async (it: DriveItem, inline = true) => {
    if (isShared) { const sid = place.k === 'sharedIn' ? place.shareId : sharedShares.find(s => s.itemId === it.id)?.id; return api.sharedDownloadUrl!(sid!, it.id, inline); }
    return api.downloadUrl(org, it.id, inline);
  }, [api, org, isShared, place, sharedShares]);
  const thumbUrl = useCallback((it: DriveItem) => getUrl(it, true), [getUrl]);

  async function download(list: DriveItem[]) {
    const files = list.filter(i => i.kind === 'file');
    if (!files.length) { setToast('Folders download one file at a time for now — open the folder and select its files.'); return; }
    for (const it of files) {
      try {
        const url = await getUrl(it, false);
        const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; a.download = it.name; document.body.appendChild(a); a.click(); a.remove();
        await new Promise(r => setTimeout(r, 350)); // browsers drop rapid-fire downloads
      } catch (e: any) { setToast(e?.message ?? `Couldn’t get ${it.name}.`); }
    }
  }

  const open = (it: DriveItem) => {
    if (it.kind === 'folder') {
      if (place.k === 'shared') { const sid = shareIdFor(it); if (sid) { setPlace({ k: 'sharedIn', shareId: sid, name: it.name }); setParent(null); setSelected(new Set()); } return; }
      if (flat) { setPlace({ k: 'folder' }); setQuery(''); }
      openFolder(it.id);
      return;
    }
    if (canPreview(it.name, it.mime ?? '')) setPreview(it.id); else void download([it]);
  };

  /* ── selection ─────────────────────────────────────────────────────────────── */
  const clickRow = (e: React.MouseEvent, it: DriveItem) => {
    if (renaming) return;
    if (window.matchMedia('(pointer: coarse)').matches && !selected.size && !(e.target as HTMLElement).closest('.pd-check-cell')) { if (!isTrash) open(it); return; }
    if (e.shiftKey && anchor) {
      const a = shown.findIndex(i => i.id === anchor), b = shown.findIndex(i => i.id === it.id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelected(new Set(shown.slice(lo, hi + 1).map(i => i.id)));
      return;
    }
    if (e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('.pd-check-cell')) {
      setSelected(prev => { const n = new Set(prev); if (n.has(it.id)) n.delete(it.id); else n.add(it.id); return n; });
      setAnchor(it.id);
      return;
    }
    setSelected(new Set([it.id])); setAnchor(it.id);
    if (details) setDetails(it.id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"]') || preview || sharing || moving || confirm || tagging) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setSelected(new Set(shown.map(i => i.id))); }
      else if (e.key === 'Escape') { setSelected(new Set()); setDetails(null); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selItems.length && !readOnly && !flat) { e.preventDefault(); void trashMany(selItems); }
      else if (e.key === 'Delete' && selItems.length && flat) { e.preventDefault(); void trashMany(selItems); }
      else if (e.key === 'F2' && selItems.length === 1 && !readOnly) { e.preventDefault(); setRenaming(selItems[0].id); }
      else if (e.key === 'Enter' && selItems.length === 1 && !isTrash) { e.preventDefault(); open(selItems[0]); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* ── bulk actions ─────────────────────────────────────────────────────────── */
  async function each(list: DriveItem[], fn: (it: DriveItem) => Promise<unknown>, done: (n: number) => string) {
    let ok = 0; const errs: string[] = [];
    for (const it of list) { try { await fn(it); ok++; } catch (e: any) { errs.push(`${it.name}: ${e?.message ?? 'failed'}`); } }
    setToast(errs.length ? errs[0] + (errs.length > 1 ? ` (+${errs.length - 1} more)` : '') : done(ok));
    setSelected(new Set());
    await load();
  }
  const trashMany = (list: DriveItem[]) => each(list, it => api.trash(org, it.id), n => `Moved ${n === 1 ? `“${list[0].name}”` : `${n} items`} to the trash`);
  const restoreMany = (list: DriveItem[]) => each(list, it => api.restore(org, it.id), n => `Restored ${n} ${n === 1 ? 'item' : 'items'}`);
  const moveMany = (list: DriveItem[], to: string | null, toName: string) => {
    const movable = list.filter(it => it.id !== to && it.parentId !== to);
    if (!movable.length) return Promise.resolve();
    return each(movable, it => api.update(org, it.id, { parentId: to }), n => `Moved ${n === 1 ? `“${movable[0].name}”` : `${n} items`} to ${toName}`);
  };
  const starMany = (list: DriveItem[], on: boolean) => each(list, it => api.star!(org, it.id, on), n => (on ? `Starred ${n}` : `Removed ${n} from Starred`));
  const patchOne = async (it: DriveItem, patch: DriveItemPatch) => {
    try {
      const next = await api.update(org, it.id, patch);
      setItems(prev => prev.map(x => (x.id === it.id ? { ...x, ...next, where: x.where } : x)));
      if (patch.tags) setAllTags(prev => [...new Set([...prev, ...patch.tags!])].sort((a, b) => a.localeCompare(b)));
    } catch (e: any) { setToast(e?.message ?? 'Couldn’t save that.'); }
  };
  const toggleStar = async (it: DriveItem) => {
    try {
      const next = await api.star!(org, it.id, !it.starred);
      if (place.k === 'starred' && !next.starred) setItems(prev => prev.filter(x => x.id !== it.id));
      else setItems(prev => prev.map(x => (x.id === it.id ? { ...x, starred: next.starred } : x)));
    } catch (e: any) { setToast(e?.message ?? 'Couldn’t star that.'); }
  };

  /* ── uploads (files or whole folders) ─────────────────────────────────────── */
  function startUploads(list: Array<{ file: File; parentId: string | null }>) {
    const sc = scope;
    for (const { file: f, parentId } of list) {
      if (!f.size) continue;
      const u: Upload = { key: `${f.name}-${f.size}-${Math.random().toString(36).slice(2)}`, name: f.name, size: f.size, sent: 0, status: 'up', ctrl: new AbortController() };
      setUploads(prev => [...prev, u]);
      const patch = (p: Partial<Upload>) => setUploads(prev => prev.map(x => (x.key === u.key ? { ...x, ...p } : x)));
      api.upload(sc, f, parentId, sent => patch({ sent }), u.ctrl.signal)
        .then(() => { patch({ status: 'done', sent: f.size }); void load(); })
        .catch((e: any) => patch(e?.name === 'AbortError' ? { status: 'cancelled' } : { status: 'error', error: e?.message ?? 'Upload failed' }));
    }
  }

  /** Make the folders a dropped/picked folder needs (reusing ones already there), then upload into them. */
  async function uploadTree(files: Array<{ file: File; path: string }>) {
    // From Recent, Starred, assets, Trash or Shared, uploads land at the top of the open Drive.
    const base = isFolder ? parent : null;
    if (!isFolder) go(isShared ? undefined : org);
    const made = new Map<string, string | null>([['', base]]);
    const existing = new Map<string, DriveItem[]>();
    const childrenOf = async (pid: string | null) => {
      const k = pid ?? '';
      if (!existing.has(k)) existing.set(k, (await api.list(org, pid)).items.filter(i => i.kind === 'folder'));
      return existing.get(k)!;
    };
    const ensure = async (dir: string): Promise<string | null> => {
      if (made.has(dir)) return made.get(dir)!;
      const cut = dir.lastIndexOf('/');
      const up = await ensure(cut < 0 ? '' : dir.slice(0, cut));
      const name = dir.slice(cut + 1);
      const found = (await childrenOf(up)).find(f => f.name === name);
      const id = found ? found.id : (await api.createFolder(org, name, up)).id;
      made.set(dir, id);
      return id;
    };
    try {
      const plan: Array<{ file: File; parentId: string | null }> = [];
      for (const { file, path: p } of files) {
        const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
        plan.push({ file, parentId: await ensure(dir) });
      }
      if (made.size > 1) void load();
      startUploads(plan);
    } catch (e: any) { setToast(e?.message ?? 'Couldn’t make those folders.'); }
  }

  /* ── drag and drop ────────────────────────────────────────────────────────── */
  const dragIds = (e: React.DragEvent): string[] | null => {
    try { const raw = e.dataTransfer.getData(DRAG_MIME); return raw ? JSON.parse(raw) : null; } catch { return null; }
  };
  const onItemDragStart = (e: React.DragEvent, it: DriveItem) => {
    if (readOnly) { e.preventDefault(); return; }
    const ids = selected.has(it.id) ? [...selected] : [it.id];
    if (!selected.has(it.id)) setSelected(new Set([it.id]));
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };
  const folderDropProps = (target: { id: string | null; name: string }, key: string) => (readOnly || flat ? {} : {
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(DRAG_MIME)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'move'; setDropOn(key); } },
    onDragLeave: () => setDropOn(d => (d === key ? null : d)),
    onDrop: (e: React.DragEvent) => {
      const ids = dragIds(e);
      if (!ids) return;
      e.preventDefault(); e.stopPropagation(); setDropOn(null);
      if (ids.includes(target.id ?? '')) return;
      void moveMany(ids.map(id => byId.get(id)).filter(Boolean) as DriveItem[], target.id, target.name);
    },
  });

  const onRootDrop = async (e: React.DragEvent) => {
    e.preventDefault(); dragDepth.current = 0; setDragging(false);
    if (e.dataTransfer.types.includes(DRAG_MIME)) return;
    if (!e.dataTransfer.files?.length) return;
    void uploadTree(await filesFromDrop(e.dataTransfer));
  };

  const state = usageState(usage);
  const used = usage ? usage.liveBytes + usage.trashBytes : 0;
  const pct = usage && usage.allowance ? Math.min(100, (used / usage.allowance) * 100) : 0;
  const activeUploads = uploads.filter(u => u.status === 'up').length;

  /* ── rail ─────────────────────────────────────────────────────────────────── */
  const railItem = (key: string, active: boolean, Icon: any, label: string, onClick: () => void, drop?: { id: string | null; name: string }) => (
    <button key={key} onClick={onClick} className={`pd-rail-item ${active ? 'is-active' : ''} ${dropOn === `rail:${key}` ? 'is-drop' : ''}`}
      {...(drop ? folderDropPropsAny(drop, `rail:${key}`) : {})}>
      <Icon size={17} strokeWidth={1.9} /><span className="truncate">{label}</span>
    </button>
  );
  // Rail drops always target that Drive's top level (only when it's the open Drive).
  function folderDropPropsAny(target: { id: string | null; name: string }, key: string) {
    if (readOnly) return {};
    return {
      onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(DRAG_MIME)) { e.preventDefault(); setDropOn(key); } },
      onDragLeave: () => setDropOn(d => (d === key ? null : d)),
      onDrop: (e: React.DragEvent) => {
        const ids = dragIds(e); if (!ids) return; e.preventDefault(); setDropOn(null);
        void moveMany(ids.map(id => byId.get(id)).filter(Boolean) as DriveItem[], target.id, target.name);
      },
    };
  }

  const rail = (
    <aside className="pd-rail">
      <div className="pd-rail-top">
        <div className="pd-brand">
          {onBack && <button className="pd-icon-btn" onClick={onBack} aria-label="Back"><ArrowLeft size={18} /></button>}
          <span className="pd-brand-mark"><HardDrive size={16} /></span><span>Drive</span>
        </div>
        {!closed && (
          <div className="pd-new">
            <button className="pd-new-btn" aria-haspopup="menu" aria-expanded={newMenu} onClick={e => { e.stopPropagation(); setNewMenu(!newMenu); setSortMenu(false); setMenu(null); }}>
              <Plus size={16} strokeWidth={2.6} />New
            </button>
            {newMenu && (
              <div className="pd-menu" onClick={e => e.stopPropagation()} role="menu">
                <button role="menuitem" onClick={() => { setNewMenu(false); startNewFolder(); }}><FolderPlus size={15} />New folder</button>
                <div className="pd-menu-sep" />
                <button role="menuitem" disabled={state === 'blocked'} onClick={() => { setNewMenu(false); fileInput.current?.click(); }}><CloudUpload size={15} />Upload files</button>
                <button role="menuitem" disabled={state === 'blocked'} onClick={() => { setNewMenu(false); folderInput.current?.click(); }}><FolderUp size={15} />Upload a folder</button>
                {!isFolder && <div className="px-3 pt-1 pb-1.5 text-[11.5px] text-white/40">Goes to the top of {isShared ? 'My Drive' : driveName}</div>}
              </div>
            )}
          </div>
        )}
      </div>
      <nav className="pd-rail-nav">
        {railItem('me', !org && isFolder, HardDrive, 'My Drive', () => go(undefined), !org && (isFolder || flat) ? { id: null, name: 'My Drive' } : undefined)}
        {railItem('projects', place.k === 'projects', Sparkles, 'Projects', () => go(undefined, { k: 'projects' }))}
        {hasViews && railItem('recent', place.k === 'recent', Clock, 'Recent', () => go(org, { k: 'recent' }))}
        {hasViews && railItem('starred', place.k === 'starred', Star, 'Starred', () => go(org, { k: 'starred' }))}
        {hasSharing && railItem('shared', isShared, Inbox, 'Shared with me', () => go(undefined, { k: 'shared' }))}
        {orgs.map(o => railItem(o.id, org === o.id && isFolder, Users, o.name, () => go(o.id), org === o.id && (isFolder || flat) ? { id: null, name: o.name } : undefined))}
        {railItem('trash', isTrash, Trash2, 'Trash', () => go(org, { k: 'trash' }))}
      </nav>
      {hasViews && (
        <nav className="pd-rail-nav">
          <div className="pd-rail-label">Assets{org ? ` · ${driveName}` : ''}</div>
          {SHELVES.map(s => railItem(`shelf-${s.id}`, place.k === 'assets' && place.shelf === s.id, s.icon, s.label, () => go(org, { k: 'assets', shelf: s.id })))}
        </nav>
      )}
      {usage && !isShared && (
        <div className="pd-meter">
          <div className="flex items-baseline justify-between text-[12px]">
            <span className="text-white/80 font-medium">{driveName}</span>
            <span className="text-white/45 tabular-nums">{pct < 1 && used > 0 ? '<1' : Math.round(pct)}%</span>
          </div>
          <div className="pd-meter-bar"><div className={`pd-meter-fill is-${state}`} style={{ width: `${Math.max(pct, used > 0 ? 1 : 0)}%` }} /></div>
          <div className="text-[12px] text-white/55 tabular-nums">{formatBytes(used)} of {formatBytes(usage.allowance)}</div>
          {usage.staff && !org && <div className="pd-meter-extra text-[11px] text-[#D0BCFF]/80">Plajah staff · no hard limits</div>}
          {usage.trashBytes > 0 && <div className="pd-meter-extra text-[11px] text-white/40">Trash holds {formatBytes(usage.trashBytes)}</div>}
          {state !== 'ok' && (
            <div className={`pd-meter-note is-${state}`}>
              {state === 'warn' && 'Almost full.'}
              {state === 'grace' && 'Over your space. Uploads keep working for a short grace period.'}
              {state === 'blocked' && 'Full. New uploads are paused; nothing is deleted.'}
            </div>
          )}
          {onAddStorage && !usage.staff && <button className="pd-link" onClick={() => onAddStorage(org)}>Add storage</button>}
        </div>
      )}
    </aside>
  );

  /* ── item menu (⋯ and right-click) ────────────────────────────────────────── */
  const menuFor = (it: DriveItem) => {
    const many = selected.has(it.id) && selected.size > 1 ? selItems : [it];
    const one = many.length === 1;
    const close = () => setMenu(null);
    const pos = menu?.x !== undefined ? { position: 'fixed' as const, left: Math.min(menu.x, window.innerWidth - 220), top: Math.min(menu.y!, window.innerHeight - 380), right: 'auto' } : undefined;
    return (
      <div className="pd-menu" style={pos} onClick={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()} role="menu">
        {isTrash ? <>
          <button role="menuitem" onClick={() => { close(); void restoreMany(many); }}><RotateCcw size={15} />Restore{one ? '' : ` ${many.length}`}</button>
          <button role="menuitem" className="is-danger" onClick={() => { close(); setConfirm(many); }}><Trash2 size={15} />Delete forever</button>
        </> : <>
          {one && <button role="menuitem" onClick={() => { close(); open(it); }}>{it.kind === 'folder' ? <><Folder size={15} />Open</> : <><Eye size={15} />Preview</>}</button>}
          {many.some(i => i.kind === 'file') && <button role="menuitem" onClick={() => { close(); void download(many); }}><Download size={15} />Download{one ? '' : ` ${many.filter(i => i.kind === 'file').length} files`}</button>}
          {!readOnly && one && hasSharing && <button role="menuitem" onClick={() => { close(); setSharing(it); }}><Share2 size={15} />Share…</button>}
          {!readOnly && api.star && <button role="menuitem" onClick={() => { close(); void (one ? toggleStar(it) : starMany(many, !many.every(i => i.starred))); }}><Star size={15} />{(one ? it.starred : many.every(i => i.starred)) ? 'Remove from Starred' : 'Add to Starred'}</button>}
          {!readOnly && <div className="pd-menu-sep" />}
          {!readOnly && one && <button role="menuitem" onClick={() => { close(); setRenaming(it.id); }}><Pencil size={15} />Rename</button>}
          {!readOnly && <button role="menuitem" onClick={() => { close(); setMoving(many); }}><FolderInput size={15} />Move to…</button>}
          {!readOnly && many.some(i => i.kind === 'file') && <button role="menuitem" onClick={() => { close(); setTagging(many.filter(i => i.kind === 'file')); }}><Tag size={15} />Tag…</button>}
          {one && !isShared && <button role="menuitem" onClick={() => { close(); setDetails(it.id); }}><Info size={15} />Details & asset info</button>}
          {!readOnly && <div className="pd-menu-sep" />}
          {!readOnly && <button role="menuitem" className="is-danger" onClick={() => { close(); void trashMany(many); }}><Trash2 size={15} />Move to trash</button>}
        </>}
      </div>
    );
  };

  const nameCell = (it: DriveItem) => {
    const Icon = iconFor(it);
    if (renaming === it.id) {
      return (
        <form className="flex items-center gap-2 min-w-0 flex-1" onClick={e => e.stopPropagation()} onSubmit={e => {
          e.preventDefault();
          const v = String(new FormData(e.currentTarget).get('n') ?? '').trim();
          setRenaming(null);
          if (v && v !== it.name) void act(() => api.update(org, it.id, { name: v }));
        }}>
          <Icon size={18} className={it.kind === 'folder' ? 'text-[#D0BCFF] shrink-0' : 'text-white/55 shrink-0'} />
          <input name="n" autoFocus defaultValue={it.name} className="pd-input flex-1 min-w-0" onBlur={e => e.currentTarget.form?.requestSubmit()}
            onKeyDown={e => { if (e.key === 'Escape') setRenaming(null); }}
            onFocus={e => { const dot = it.kind === 'file' ? it.name.lastIndexOf('.') : -1; e.currentTarget.setSelectionRange(0, dot > 0 ? dot : it.name.length); }} />
        </form>
      );
    }
    return (
      <span className="flex items-center gap-3 min-w-0">
        <Thumb item={it} getUrl={layout === 'list' && isImage(it) ? thumbUrl : undefined} className="pd-mini-thumb"
          fallback={<Icon size={18} className={it.kind === 'folder' ? 'text-[#D0BCFF]' : 'text-white/55'} />} />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="truncate">{it.name}</span>
            {it.starred && <Star size={12} className="text-amber-300 shrink-0" fill="currentColor" />}
            {!!it.shared && <Users size={12} className="text-[#D0BCFF]/85 shrink-0" aria-label="Shared" />}
            {it.brandKit && <Palette size={12} className="text-fuchsia-300/80 shrink-0" aria-label="Brand kit" />}
          </span>
          {(flat && it.where !== undefined) && <span className="block text-[11.5px] text-white/38 truncate">in {it.where || driveName}</span>}
          {it.status && <span className="pd-inline-status"><StatusChip status={it.status} /></span>}
        </span>
        {it.scan === 'infected' && <span className="pd-chip is-danger">Blocked</span>}
      </span>
    );
  };

  const menuButton = (it: DriveItem) => (
    <div className="relative">
      <button className="pd-icon-btn" aria-label={`Actions for ${it.name}`} onClick={e => { e.stopPropagation(); setMenu(menu?.id === it.id && menu.x === undefined ? null : { id: it.id }); }}>
        <MoreHorizontal size={17} />
      </button>
      {menu?.id === it.id && menu.x === undefined && menuFor(it)}
    </div>
  );

  const rowProps = (it: DriveItem) => ({
    onClick: (e: React.MouseEvent) => { e.stopPropagation(); clickRow(e, it); },
    onDoubleClick: () => !isTrash && open(it),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (!selected.has(it.id)) { setSelected(new Set([it.id])); setAnchor(it.id); }
      setMenu({ id: it.id, x: e.clientX, y: e.clientY });
    },
    draggable: !readOnly && renaming !== it.id,
    onDragStart: (e: React.DragEvent) => onItemDragStart(e, it),
    onDragEnd: () => setDropOn(null),
    ...(it.kind === 'folder' ? folderDropProps({ id: it.id, name: it.name }, `item:${it.id}`) : {}),
  });

  /* ── main ─────────────────────────────────────────────────────────────────── */
  const crumbs: Array<{ id: string | null; name: string; click?: () => void }> =
    place.k === 'trash' ? [{ id: null, name: 'Trash' }]
    : place.k === 'recent' ? [{ id: null, name: 'Recent' }]
    : place.k === 'starred' ? [{ id: null, name: 'Starred' }]
    : place.k === 'search' ? [{ id: null, name: `Search ${driveName}` }]
    : place.k === 'assets' ? [{ id: null, name: SHELVES.find(s => s.id === place.shelf)!.label }]
    : place.k === 'shared' ? [{ id: null, name: 'Shared with me' }]
    : place.k === 'projects' ? [{ id: null, name: 'Projects' }]
    : place.k === 'sharedIn' ? [{ id: null, name: 'Shared with me', click: () => go(undefined, { k: 'shared' }) }, ...path.map((p, i) => ({ ...p, click: () => openFolder(i === 0 ? null : p.id) }))]
    : [{ id: null, name: driveName }, ...path];

  const allChecked = shown.length > 0 && shown.every(i => selected.has(i.id));
  const colDate = isTrash ? 'Deletes' : place.k === 'shared' ? 'Shared' : 'Modified';
  const dateOf = (it: DriveItem) => (isTrash && it.purgeAt ? `in ${Math.max(0, Math.ceil((it.purgeAt - Date.now()) / DAY))} days`
    : place.k === 'shared' ? when(sharedShares.find(s => s.itemId === it.id)?.createdAt ?? it.updatedAt) : when(it.updatedAt));

  const emptyState = () => {
    if (isTrash) return <><Trash2 size={36} className="text-white/40" /><h2>Trash is empty</h2><p>Deleted files stay here for 30 days and still count toward your space.</p></>;
    if (place.k === 'shared') return <><Inbox size={36} className="text-white/40" /><h2>Nothing shared with you yet</h2><p>When someone shares a file or folder with your email address, it shows up here.</p></>;
    if (place.k === 'recent') return <><Clock size={36} className="text-white/40" /><h2>No recent files</h2><p>Files you add or change show up here.</p></>;
    if (place.k === 'starred') return <><Star size={36} className="text-white/40" /><h2>No starred items</h2><p>Star the files and folders you come back to, and find them here.</p></>;
    if (place.k === 'search') return query.trim() ? <><Search size={36} className="text-white/40" /><h2>No matches</h2><p>Nothing in {driveName} matches “{query}”. Search looks at names, tags, notes and credits.</p></>
      : <><Search size={36} className="text-white/40" /><h2>Search {driveName}</h2><p>Type a name, tag, note or credit.</p></>;
    if (place.k === 'assets') return <><Award size={36} className="text-white/40" /><h2>No assets here yet</h2><p>{place.shelf === 'all' ? 'Every file in your Drive is an asset — upload some to see them here.' : 'Open a file’s details to set its status, tags, brand kit and rights.'}</p></>;
    return <><CloudUpload size={40} className="text-[#D0BCFF]/85" /><h2>Drop files or folders here</h2><p>Or use Upload. Big files go up in pieces, so a dropped connection doesn’t start you over.</p>
      <button className="pd-btn is-primary" onClick={() => fileInput.current?.click()}><CloudUpload size={16} />Upload files</button></>;
  };

  const body = place.k === 'projects' ? (
    <div className="px-2 pb-6"><CreativeProjectsPanel /></div>
  ) : closed ? (
    <div className="pd-empty">
      <HardDrive size={40} className="text-[#D0BCFF]/85" />
      <h2>Drive is almost here</h2>
      <p>Store, share and send files of any size, for you and your organization. We’ll let you know when it opens.</p>
    </div>
  ) : error ? (
    <div className="pd-empty"><AlertTriangle size={36} className="text-amber-300" /><h2>Couldn’t open Drive</h2><p>{error}</p><button className="pd-btn" onClick={() => void load()}>Try again</button></div>
  ) : loading && !items.length ? (
    <div className="pd-empty"><Loader2 size={28} className="animate-spin text-white/50" /></div>
  ) : !shown.length && !naming ? (
    <div className="pd-empty">{emptyState()}</div>
  ) : layout === 'list' ? (
    <div className="pd-table" role="table" aria-multiselectable="true">
      <div className="pd-row is-head" role="row">
        <span role="columnheader" className="pd-check-cell" onClick={e => { e.stopPropagation(); setSelected(allChecked ? new Set() : new Set(shown.map(i => i.id))); }}>
          <span className={`pd-box ${allChecked ? 'is-on' : selected.size ? 'is-some' : ''}`}>{allChecked && <Check size={12} strokeWidth={3} />}</span>
        </span>
        <button role="columnheader" className="pd-th" onClick={() => setSort(s => ({ key: 'name', dir: s.key === 'name' ? (-s.dir as 1 | -1) : 1 }))}>Name{sort.key === 'name' && <ChevronDown size={13} className={sort.dir < 0 ? 'rotate-180' : ''} />}</button>
        <span role="columnheader" className="pd-col-status">Status</span>
        <button role="columnheader" className="pd-th pd-col-size" onClick={() => setSort(s => ({ key: 'size', dir: s.key === 'size' ? (-s.dir as 1 | -1) : -1 }))}>Size{sort.key === 'size' && <ChevronDown size={13} className={sort.dir < 0 ? '' : 'rotate-180'} />}</button>
        <button role="columnheader" className="pd-th pd-col-date" onClick={() => setSort(s => ({ key: 'updated', dir: s.key === 'updated' ? (-s.dir as 1 | -1) : -1 }))}>{colDate}{sort.key === 'updated' && <ChevronDown size={13} className={sort.dir < 0 ? '' : 'rotate-180'} />}</button>
        <span />
      </div>
      {naming && newFolderRow()}
      {shown.map(it => (
        <div key={it.id} role="row" aria-selected={selected.has(it.id)} {...rowProps(it)}
          className={`pd-row ${selected.has(it.id) ? 'is-selected' : ''} ${dropOn === `item:${it.id}` ? 'is-drop' : ''} ${details === it.id ? 'is-detail' : ''}`}>
          <span role="cell" className="pd-check-cell"><span className={`pd-box ${selected.has(it.id) ? 'is-on' : ''}`}>{selected.has(it.id) && <Check size={12} strokeWidth={3} />}</span></span>
          <span role="cell" className="min-w-0 flex">{nameCell(it)}</span>
          <span role="cell" className="pd-col-status"><StatusChip status={it.status} /></span>
          <span role="cell" className="pd-col-size tabular-nums">{it.kind === 'file' ? formatBytes(it.size) : '—'}</span>
          <span role="cell" className="pd-col-date">{dateOf(it)}</span>
          <span role="cell" className="flex justify-end">{menuButton(it)}</span>
        </div>
      ))}
    </div>
  ) : (
    <div className="pd-grid">
      {naming && <div className="pd-tile">{newFolderRow(true)}</div>}
      {shown.map(it => {
        const Icon = iconFor(it);
        return (
          <div key={it.id} {...rowProps(it)} aria-selected={selected.has(it.id)}
            className={`pd-tile ${selected.has(it.id) ? 'is-selected' : ''} ${dropOn === `item:${it.id}` ? 'is-drop' : ''}`}>
            <div className="relative">
              <Thumb item={it} getUrl={isImage(it) ? thumbUrl : undefined} className="pd-tile-art"
                fallback={<Icon size={38} strokeWidth={1.4} className={it.kind === 'folder' ? 'text-[#D0BCFF]' : 'text-white/50'} />} />
              <span className="pd-check-cell pd-tile-check"><span className={`pd-box ${selected.has(it.id) ? 'is-on' : ''}`}>{selected.has(it.id) && <Check size={12} strokeWidth={3} />}</span></span>
              {it.starred && <Star size={14} className="pd-tile-star" fill="currentColor" />}
              {it.status && <span className="pd-tile-status"><StatusChip status={it.status} /></span>}
            </div>
            <div className="flex items-center gap-1 min-w-0">
              <div className="min-w-0 flex-1">{renaming === it.id ? nameCell(it) : <div className="truncate text-[13px]">{it.name}</div>}
                <div className="text-[11px] text-white/40 tabular-nums truncate">{it.kind === 'file' ? formatBytes(it.size) : 'Folder'}{flat && it.where ? ` · ${it.where}` : ''}</div></div>
              {menuButton(it)}
            </div>
          </div>
        );
      })}
    </div>
  );

  function newFolderRow(compact?: boolean) {
    return (
      <form className={compact ? 'flex flex-col gap-2 p-1' : 'pd-row'} onSubmit={e => {
        e.preventDefault();
        const v = String(new FormData(e.currentTarget).get('n') ?? '').trim();
        setNaming(false);
        if (v) void act(() => api.createFolder(org, v, parent), `Created ${v}`);
      }}>
        {!compact && <span />}
        <span className="flex items-center gap-3 min-w-0">
          <Folder size={18} className="text-[#D0BCFF] shrink-0" />
          <input name="n" autoFocus defaultValue="New folder" onFocus={e => e.currentTarget.select()} className="pd-input flex-1 min-w-0"
            onKeyDown={e => { if (e.key === 'Escape') setNaming(false); }} onBlur={e => e.currentTarget.form?.requestSubmit()} />
        </span>
      </form>
    );
  }

  const searching = place.k === 'search';
  const showFilters = searching || place.k === 'assets';
  const previewFiles: PreviewFile[] = shown.filter(i => i.kind === 'file').map(i => ({ fileId: i.id, name: i.name, size: i.size, mime: i.mime ?? '' }));

  return (
    <div className="pd-shell"><div className="pd-root"
      onClick={() => { if (!renaming) setSelected(new Set()); }}
      onDragEnter={e => { if (!isFolder || !e.dataTransfer.types.includes('Files')) return; e.preventDefault(); dragDepth.current++; setDragging(true); }}
      onDragOver={e => { if (isFolder && e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }}
      onDrop={e => void onRootDrop(e)}>
      <style>{CSS}</style>
      {rail}
      <main className="pd-main">
        <header className="pd-top" onClick={e => e.stopPropagation()}>
          <nav className="pd-crumbs" aria-label="Folder path">
            {crumbs.map((c, i) => (
              <React.Fragment key={`${c.id ?? 'root'}-${i}`}>
                {i > 0 && <ChevronRight size={15} className="text-white/30 shrink-0" />}
                <button className={`pd-crumb ${i === crumbs.length - 1 ? 'is-here' : ''} ${dropOn === `crumb:${i}` ? 'is-drop' : ''}`}
                  onClick={() => (c.click ? c.click() : openFolder(c.id))} disabled={i === crumbs.length - 1}
                  {...(isFolder && i < crumbs.length - 1 ? folderDropProps({ id: c.id, name: c.name }, `crumb:${i}`) : {})}>{c.name}</button>
              </React.Fragment>
            ))}
          </nav>
          <div className="pd-tools">
            {!isShared && hasViews && (
              <label className={`pd-search ${searching ? 'is-on' : ''}`}><Search size={15} className="text-white/40" />
                <input value={query} placeholder={place.k === 'assets' ? 'Search these assets' : `Search ${driveName}`}
                  onChange={e => { const v = e.target.value; setQuery(v); if (place.k !== 'assets') { if (v.trim() && !searching) { setPlace({ k: 'search' }); setSelected(new Set()); } if (!v && searching) setPlace({ k: 'folder' }); } }}
                  onKeyDown={e => { if (e.key === 'Escape') { setQuery(''); if (searching) setPlace({ k: 'folder' }); } }} />
                {query && <button className="pd-icon-btn !w-6 !h-6" aria-label="Clear search" onClick={() => { setQuery(''); if (searching) setPlace({ k: 'folder' }); }}><X size={13} /></button>}
              </label>
            )}
            <div className="relative">
              <button className="pd-btn is-icon" aria-label="Sort" title="Sort" onClick={e => { e.stopPropagation(); setSortMenu(!sortMenu); }}><ArrowDownAZ size={16} /></button>
              {sortMenu && (
                <div className="pd-menu" onClick={e => e.stopPropagation()} role="menu">
                  {([['name', 'Name'], ['updated', 'Last modified'], ['size', 'Size']] as Array<[SortKey, string]>).map(([k, l]) => (
                    <button key={k} role="menuitemradio" aria-checked={sort.key === k} onClick={() => { setSort(s => ({ key: k, dir: s.key === k ? (-s.dir as 1 | -1) : k === 'name' ? 1 : -1 })); setSortMenu(false); }}>
                      <span className="w-4">{sort.key === k && <Check size={14} />}</span>{l}{sort.key === k && <span className="ml-auto text-white/40 text-[12px]">{sort.dir > 0 ? (k === 'name' ? 'A→Z' : 'oldest') : (k === 'name' ? 'Z→A' : 'newest')}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="pd-seg" role="group" aria-label="Layout">
              <button className={layout === 'list' ? 'is-on' : ''} onClick={() => setLayout('list')} aria-label="List"><List size={16} /></button>
              <button className={layout === 'grid' ? 'is-on' : ''} onClick={() => setLayout('grid')} aria-label="Grid"><LayoutGrid size={16} /></button>
            </div>
            {!isShared && !closed && (
              <button className={`pd-btn is-icon ${details ? 'is-active' : ''}`} aria-label="Details" title="Details & asset info" disabled={!details && selItems.length !== 1}
                onClick={() => setDetails(details ? null : selItems[0]?.id ?? null)}><Info size={16} /></button>
            )}
            <input ref={fileInput} type="file" multiple hidden onChange={e => { if (e.target.files) void uploadTree(Array.from(e.target.files).map(f => ({ file: f, path: f.name }))); e.target.value = ''; }} />
            <input ref={folderInput} type="file" multiple hidden {...{ webkitdirectory: '', directory: '' } as any}
              onChange={e => { if (e.target.files) void uploadTree(Array.from(e.target.files).map(f => ({ file: f, path: (f as any).webkitRelativePath || f.name }))); e.target.value = ''; }} />
          </div>
        </header>

        {showFilters && (
          <div className="pd-filters" onClick={e => e.stopPropagation()}>
            <select className="pd-select" value={typeF} onChange={e => setTypeF(e.target.value)} aria-label="Type">{TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
            {!(place.k === 'assets' && (place.shelf === 'review' || place.shelf === 'approved')) && (
              <select className="pd-select" value={statusF} onChange={e => setStatusF(e.target.value)} aria-label="Status">
                <option value="">Any status</option>{ASSET_STATUSES.map(s => <option key={s} value={s}>{ASSET_STATUS_LABEL[s]}</option>)}
              </select>
            )}
            {allTags.length > 0 && (
              <div className="pd-tag-row">
                <Tag size={13} className="text-white/35 shrink-0" />
                {allTags.slice(0, 24).map(t => (
                  <button key={t} className={`pd-chip-sugg ${tagF.toLowerCase() === t.toLowerCase() ? 'is-on' : ''}`} onClick={() => setTagF(tagF.toLowerCase() === t.toLowerCase() ? '' : t)}>{t}</button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="pd-content">
          <div className="pd-body-wrap">
            <section className="pd-body">
              {isFolder && !org && !parent && <div className="px-2 pt-1" onClick={e => e.stopPropagation()}><CreativeProjectsPanel compact limit={5} onSeeAll={() => go(undefined, { k: 'projects' })} /></div>}
              {body}
            </section>
            {selItems.length > 0 && (
              <div className="pd-bulk" onClick={e => e.stopPropagation()} role="toolbar" aria-label="Selected items">
                <button className="pd-icon-btn" onClick={() => setSelected(new Set())} aria-label="Clear selection"><X size={16} /></button>
                <span className="text-[13.5px] font-semibold mr-2">{selItems.length} selected</span>
                {isTrash ? <>
                  <button className="pd-btn is-small" onClick={() => void restoreMany(selItems)}><RotateCcw size={14} />Restore</button>
                  <button className="pd-btn is-small is-danger" onClick={() => setConfirm(selItems)}><Trash2 size={14} />Delete forever</button>
                </> : <>
                  {selItems.length === 1 && hasSharing && !readOnly && <button className="pd-btn is-small" onClick={() => setSharing(selItems[0])}><Share2 size={14} />Share</button>}
                  {selItems.some(i => i.kind === 'file') && <button className="pd-btn is-small" onClick={() => void download(selItems)}><Download size={14} />Download</button>}
                  {!readOnly && <button className="pd-btn is-small" onClick={() => setMoving(selItems)}><FolderInput size={14} />Move</button>}
                  {!readOnly && api.star && <button className="pd-btn is-small" onClick={() => void starMany(selItems, !selItems.every(i => i.starred))}><Star size={14} />{selItems.every(i => i.starred) ? 'Unstar' : 'Star'}</button>}
                  {!readOnly && selItems.some(i => i.kind === 'file') && <button className="pd-btn is-small" onClick={() => setTagging(selItems.filter(i => i.kind === 'file'))}><Tag size={14} />Tag</button>}
                  {!readOnly && <button className="pd-btn is-small is-danger-ghost" onClick={() => void trashMany(selItems)}><Trash2 size={14} />Trash</button>}
                </>}
              </div>
            )}
          </div>
          {detailItem && !isShared && (
            <div onClick={e => e.stopPropagation()} className="pd-details-wrap">
              <DriveDetailsPanel item={detailItem} readOnly={isTrash} getUrl={thumbUrl} allTags={allTags}
                onPatch={p => patchOne(detailItem, p)} onClose={() => setDetails(null)}
                onShare={hasSharing && !isTrash ? () => setSharing(detailItem) : undefined}
                onPreview={() => setPreview(detailItem.id)} onDownload={() => void download([detailItem])}
                onStar={api.star && !isTrash ? () => void toggleStar(detailItem) : undefined} />
            </div>
          )}
        </div>
      </main>

      {menu && menu.x !== undefined && byId.get(menu.id) && menuFor(byId.get(menu.id)!)}

      {dragging && <div className="pd-drop"><CloudUpload size={44} /><div>Drop to upload to <b>{crumbs[crumbs.length - 1].name}</b></div><div className="text-[13px] opacity-75">Folders keep their structure</div></div>}

      {uploads.length > 0 && (
        <div className="pd-tray" role="status" onClick={e => e.stopPropagation()}>
          <div className="pd-tray-head">
            <span>{activeUploads ? `Uploading · ${uploads.length - activeUploads} of ${uploads.length} done` : 'Uploads finished'}</span>
            {!activeUploads && <button className="pd-icon-btn" onClick={() => setUploads([])} aria-label="Close uploads"><X size={16} /></button>}
          </div>
          <div className="pd-tray-list">
            {uploads.map(u => (
              <div key={u.key} className="pd-tray-item">
                <div className="flex items-center gap-2 min-w-0">
                  {u.status === 'done' ? <Check size={15} className="text-emerald-400 shrink-0" /> : u.status === 'error' ? <AlertTriangle size={15} className="text-rose-400 shrink-0" /> : u.status === 'cancelled' ? <X size={15} className="text-white/40 shrink-0" /> : <Loader2 size={15} className="animate-spin text-[#D0BCFF] shrink-0" />}
                  <span className="truncate flex-1 text-[13px]">{u.name}</span>
                  {u.status === 'up' && <button className="pd-icon-btn" onClick={() => u.ctrl.abort()} aria-label={`Cancel ${u.name}`}><X size={14} /></button>}
                </div>
                {u.status === 'up' && <div className="pd-meter-bar"><div className="pd-meter-fill is-ok" style={{ width: `${u.size ? (u.sent / u.size) * 100 : 0}%` }} /></div>}
                <div className="text-[11px] text-white/45 tabular-nums">
                  {u.status === 'error' ? u.error : u.status === 'cancelled' ? 'Cancelled' : u.status === 'done' ? formatBytes(u.size) : `${formatBytes(u.sent)} of ${formatBytes(u.size)}`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {moving && <MoveDialog api={api} org={org} items={moving} rootName={driveName} onClose={() => setMoving(null)}
        onMove={(to, toName) => { const list = moving; setMoving(null); void moveMany(list, to, toName); }} />}

      {sharing && api.share && <div onClick={e => e.stopPropagation()}><DriveShareDialog api={api} org={org} item={sharing} onClose={() => setSharing(null)} onChanged={() => void load()} /></div>}

      {tagging && <div onClick={e => e.stopPropagation()}><TagDialog items={tagging} allTags={allTags} onClose={() => setTagging(null)}
        onApply={(add, remove) => { const list = tagging; setTagging(null); void each(list, it => api.update(org, it.id, { tags: [...new Set([...(it.tags ?? []).filter(t => !remove.includes(t)), ...add])] }), n => `Tagged ${n} ${n === 1 ? 'file' : 'files'}`); }} /></div>}

      {preview && byId.get(preview) && (
        <div onClick={e => e.stopPropagation()}>
          <TransferPreviewModal files={previewFiles} startId={preview} onClose={() => setPreview(null)}
            getUrl={f => getUrl(byId.get(f.fileId)!, true)} onDownload={f => void download([byId.get(f.fileId)!])} />
        </div>
      )}

      {confirm && (
        <div className="pd-modal-back" onClick={e => { e.stopPropagation(); setConfirm(null); }}>
          <div className="pd-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="pd-confirm-title">
            <h3 id="pd-confirm-title">{confirm.length === 1 ? `Delete “${confirm[0].name}” forever?` : `Delete ${confirm.length} items forever?`}</h3>
            <p>{confirm.some(i => i.kind === 'folder') ? 'Folders and everything in them will be erased.' : confirm.length === 1 ? 'The file will be erased.' : 'These files will be erased.'} This can’t be undone.</p>
            <div className="flex justify-end gap-2 mt-5">
              <button className="pd-btn" onClick={() => setConfirm(null)}>Cancel</button>
              <button className="pd-btn is-danger" onClick={() => { const list = confirm; setConfirm(null); void each(list, it => api.deleteForever(org, it.id), n => `Deleted ${n} ${n === 1 ? 'item' : 'items'} forever`); }}>Delete forever</button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="pd-toast" role="status">{toast}</div>}
    </div></div>
  );
}

/** Pick a destination folder, one level at a time. */
function MoveDialog({ api, org, items, rootName, onClose, onMove }: { api: DriveApi; org?: string; items: DriveItem[]; rootName: string; onClose: () => void; onMove: (to: string | null, name: string) => void }) {
  const [at, setAt] = useState<string | null>(null);
  const [folders, setFolders] = useState<DriveItem[]>([]);
  const [path, setPath] = useState<Array<{ id: string; name: string }>>([]);
  const [making, setMaking] = useState(false);
  const moving = new Set(items.map(i => i.id));
  const reload = useCallback(() => {
    let live = true;
    api.list(org, at).then(r => { if (live) { setFolders(r.items.filter(i => i.kind === 'folder' && !moving.has(i.id))); setPath(r.path); } }).catch(() => {});
    return () => { live = false; };
  }, [api, org, at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(reload, [reload]);
  const here = items.every(i => i.parentId === at);
  const hereName = at ? path[path.length - 1]?.name ?? 'folder' : rootName;
  return (
    <div className="pd-modal-back" onClick={e => { e.stopPropagation(); onClose(); }}>
      <div className="pd-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="pd-move-title">
        <h3 id="pd-move-title">{items.length === 1 ? `Move “${items[0].name}”` : `Move ${items.length} items`}</h3>
        <div className="pd-crumbs mt-3">
          {[{ id: null as string | null, name: rootName }, ...path].map((c, i) => (
            <React.Fragment key={c.id ?? 'root'}>{i > 0 && <ChevronRight size={14} className="text-white/30" />}<button className="pd-crumb" onClick={() => setAt(c.id)}>{c.name}</button></React.Fragment>
          ))}
        </div>
        <div className="pd-move-list">
          {making && (
            <form className="pd-move-item" onSubmit={async e => {
              e.preventDefault(); const v = String(new FormData(e.currentTarget).get('n') ?? '').trim(); setMaking(false);
              if (v) { const f = await api.createFolder(org, v, at).catch(() => null); if (f) setAt(f.id); }
            }}>
              <Folder size={16} className="text-[#D0BCFF]" /><input name="n" autoFocus defaultValue="New folder" onFocus={e => e.currentTarget.select()} className="pd-input flex-1" onKeyDown={e => e.key === 'Escape' && setMaking(false)} />
            </form>
          )}
          {folders.length ? folders.map(f => (
            <button key={f.id} className="pd-move-item" onClick={() => setAt(f.id)}><Folder size={16} className="text-[#D0BCFF]" /><span className="truncate flex-1 text-left">{f.name}</span><ChevronRight size={15} className="text-white/30" /></button>
          )) : !making && <div className="text-[13px] text-white/40 p-3">No folders here.</div>}
        </div>
        <div className="flex items-center gap-2 mt-4">
          <button className="pd-btn is-ghost" onClick={() => setMaking(true)}><FolderPlus size={15} />New folder</button>
          <span className="flex-1" />
          <button className="pd-btn" onClick={onClose}>Cancel</button>
          <button className="pd-btn is-primary" disabled={here} onClick={() => onMove(at, hereName)}>Move here</button>
        </div>
      </div>
    </div>
  );
}

/** Add or remove tags on several files at once. */
function TagDialog({ items, allTags, onClose, onApply }: { items: DriveItem[]; allTags: string[]; onClose: () => void; onApply: (add: string[], remove: string[]) => void }) {
  const counts = new Map<string, number>();
  for (const it of items) for (const t of it.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  const [add, setAdd] = useState<string[]>([]);
  const [remove, setRemove] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const push = (raw: string) => { const t = raw.trim().replace(/\s+/g, ' ').slice(0, 40); setDraft(''); if (t && !add.includes(t)) { setAdd([...add, t]); setRemove(remove.filter(x => x !== t)); } };
  const sugg = allTags.filter(t => !add.includes(t) && (!draft || t.toLowerCase().includes(draft.toLowerCase()))).slice(0, 12);
  return (
    <div className="pd-modal-back" onClick={onClose}>
      <div className="pd-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="pd-tag-title">
        <h3 id="pd-tag-title">Tag {items.length === 1 ? `“${items[0].name}”` : `${items.length} files`}</h3>
        {counts.size > 0 && (
          <div className="mt-3">
            <div className="text-[12px] text-white/45 mb-1.5">On these files now — click to remove</div>
            <div className="flex flex-wrap gap-1.5">
              {[...counts].map(([t, n]) => (
                <button key={t} className={`pd-chip-sugg ${remove.includes(t) ? 'is-struck' : 'is-on'}`} onClick={() => setRemove(remove.includes(t) ? remove.filter(x => x !== t) : [...remove, t])}>
                  {t}{items.length > 1 ? ` · ${n}` : ''}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="text-[12px] text-white/45 mt-4 mb-1.5">Add tags</div>
        <div className="pd-chips-input">
          {add.map(t => <span key={t} className="pd-chip-tag"><Tag size={11} />{t}<button onClick={() => setAdd(add.filter(x => x !== t))} aria-label={`Remove ${t}`}><X size={11} /></button></span>)}
          <input autoFocus value={draft} placeholder="Type a tag, press Enter" onChange={e => { const v = e.target.value; if (v.endsWith(',')) push(v.slice(0, -1)); else setDraft(v); }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (draft.trim()) push(draft); else onApply(add, remove); } }} />
        </div>
        {sugg.length > 0 && <div className="flex flex-wrap gap-1 mt-2">{sugg.map(s => <button key={s} className="pd-chip-sugg" onClick={() => push(s)}>{s}</button>)}</div>}
        <div className="flex justify-end gap-2 mt-5">
          <button className="pd-btn" onClick={onClose}>Cancel</button>
          <button className="pd-btn is-primary" disabled={!add.length && !remove.length && !draft.trim()} onClick={() => onApply(draft.trim() ? [...add, draft.trim()] : add, remove)}>Apply</button>
        </div>
      </div>
    </div>
  );
}

const CSS = `
/* Plajah design language (styles/plajah-ds.css): #020202 ground, white glass, purple→magenta CTA, Outfit labels. */
.pd-shell,.pd-root,.pd-modal-back,.pd-toast,.pd-drop,.pd-tray{
  --d-purple:var(--pj-purple,#6B0099);--d-magenta:var(--pj-magenta,#D40055);--d-orange:var(--pj-orange,#FF8C00);--d-cyan:var(--pj-cyan,#00DAF3);--d-lilac:var(--pj-lilac,#D0BCFF);
  --d-grad:var(--pj-grad-brand,linear-gradient(135deg,#6B0099 0%,#D40055 100%));
  --d-glow:0 6px 22px rgba(212,0,85,.34);
  --d-g1:rgba(255,255,255,.04);--d-g2:rgba(255,255,255,.07);--d-g3:rgba(255,255,255,.10);--d-g4:rgba(255,255,255,.14);
  --d-line:rgba(255,255,255,.09);--d-line2:rgba(255,255,255,.15);
  --d-sel:rgba(212,0,85,.13);--d-sel-line:rgba(212,0,85,.55);
  --d-sheet:rgba(16,11,20,.97);
  --d-blur:blur(18px) saturate(180%);
  --d-display:"Outfit","Space Grotesk",system-ui,sans-serif;
  --d-body:"Inter",system-ui,sans-serif;
}
.pd-shell{flex:1 1 auto;width:100%;height:100%;min-height:0;display:flex;container-type:inline-size}
.pd-root{position:relative;flex:1 1 auto;min-width:0;min-height:0;display:flex;background:#020202;color:#ECEAF0;font-family:var(--d-body);color-scheme:dark;isolation:isolate}
.pd-root::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(900px 420px at 12% -8%,rgba(107,0,153,.20),transparent 60%),radial-gradient(700px 380px at 100% 0%,rgba(212,0,85,.10),transparent 60%)}
.pd-crumbs,.pd-rail,.pd-row.is-head{user-select:none}
.pd-rail{width:252px;flex-shrink:0;border-right:1px solid var(--d-line);display:flex;flex-direction:column;padding:16px 12px;gap:16px;background:rgba(255,255,255,.025);backdrop-filter:var(--d-blur);overflow-y:auto}
.pd-brand{display:flex;align-items:center;gap:10px;font-family:var(--d-display);font-weight:800;font-size:20px;letter-spacing:-.02em;padding:2px 6px;color:#fff}
.pd-brand-mark{width:30px;height:30px;border-radius:10px;display:grid;place-items:center;background:var(--d-grad);box-shadow:var(--d-glow);color:#fff}
.pd-rail-top{display:flex;flex-direction:column;align-items:flex-start;gap:14px}
.pd-new{position:relative;padding-left:4px}
.pd-new-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:38px;padding:0 18px 0 14px;border-radius:9999px;background:var(--d-grad);box-shadow:0 4px 16px rgba(212,0,85,.28);color:#fff;font-family:var(--d-display);font-weight:700;font-size:14px;letter-spacing:.01em;transition:transform .12s,box-shadow .12s,filter .12s}
.pd-new-btn:hover:not(:disabled){filter:brightness(1.08);box-shadow:0 8px 28px rgba(212,0,85,.45)}
.pd-new-btn:active:not(:disabled){transform:scale(.98)}
.pd-new-btn:disabled{opacity:.5;cursor:not-allowed}
.pd-new .pd-menu{left:4px;right:auto;top:44px;min-width:210px}
.pd-rail-nav{display:flex;flex-direction:column;gap:2px}
.pd-rail-label{font-family:var(--d-display);font-size:10.5px;text-transform:uppercase;letter-spacing:.32em;color:var(--d-orange);font-weight:700;padding:4px 12px 8px}
.pd-rail-item{display:flex;align-items:center;gap:11px;height:38px;padding:0 12px;border-radius:9999px;font-size:14px;font-weight:500;color:rgba(255,255,255,.66);text-align:left;min-width:0;transition:background .12s,color .12s}
.pd-rail-item:hover{background:var(--d-g2);color:#fff}
.pd-rail-item.is-active{background:linear-gradient(135deg,rgba(107,0,153,.42),rgba(212,0,85,.24));color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.pd-rail-item.is-drop,.pd-crumb.is-drop{background:rgba(212,0,85,.26);color:#fff;box-shadow:inset 0 0 0 1.5px var(--d-magenta)}
.pd-meter{margin-top:auto;display:flex;flex-direction:column;gap:8px;padding:14px;border-radius:20px;background:var(--d-g1);border:1px solid var(--d-line)}
.pd-meter-bar{height:6px;border-radius:99px;background:var(--d-g2);overflow:hidden}
.pd-meter-fill{height:100%;border-radius:99px;transition:width .3s}
.pd-meter-fill.is-ok{background:var(--d-grad)}.pd-meter-fill.is-warn{background:#F59E0B}.pd-meter-fill.is-grace{background:var(--d-orange)}.pd-meter-fill.is-blocked{background:#EF4444}
.pd-meter-note{font-size:12px;line-height:1.4;padding:8px 10px;border-radius:12px}
.pd-meter-note.is-warn{background:rgba(245,158,11,.14);color:#FCD34D}.pd-meter-note.is-grace{background:rgba(255,140,0,.14);color:#FFC680}.pd-meter-note.is-blocked{background:rgba(239,68,68,.14);color:#FCA5A5}
.pd-link{font-size:13px;color:var(--d-lilac);text-align:left;font-weight:600}.pd-link:hover{text-decoration:underline}
.pd-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}
.pd-top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 24px;border-bottom:1px solid var(--d-line);flex-wrap:wrap}
.pd-crumbs{display:flex;align-items:center;gap:4px;min-width:0;overflow:hidden}
.pd-crumb{font-family:var(--d-display);font-size:15px;font-weight:600;padding:4px 9px;border-radius:9999px;color:rgba(255,255,255,.55);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px}
.pd-crumb:hover:not(:disabled){background:var(--d-g2);color:#fff}
.pd-crumb.is-here{color:#fff;font-weight:800;font-size:22px;letter-spacing:-.02em}
.pd-tools{display:flex;align-items:center;gap:8px}
.pd-search{display:flex;align-items:center;gap:8px;height:38px;padding:0 6px 0 14px;border-radius:9999px;background:var(--d-g1);border:1px solid var(--d-line)}
.pd-search.is-on,.pd-search:focus-within{border-color:rgba(255,140,0,.6);background:var(--d-g2)}
.pd-search input{background:transparent;outline:none;font-size:13.5px;width:200px;color:#fff}
.pd-seg{display:flex;border-radius:9999px;background:var(--d-g1);border:1px solid var(--d-line);padding:3px}
.pd-seg button{width:32px;height:30px;display:grid;place-items:center;border-radius:9999px;color:rgba(255,255,255,.5)}
.pd-seg button.is-on{background:var(--d-g4);color:#fff}
.pd-btn{display:inline-flex;align-items:center;gap:7px;height:38px;padding:0 16px;border-radius:9999px;font-family:var(--d-display);font-size:13.5px;font-weight:700;background:var(--d-g2);border:1px solid var(--d-line);color:#fff;white-space:nowrap;transition:background .12s,filter .12s}
.pd-btn:hover:not(:disabled){background:var(--d-g3)}
.pd-btn:disabled{opacity:.45;cursor:not-allowed}
.pd-btn.is-icon{width:38px;padding:0;justify-content:center}
.pd-btn.is-active{background:rgba(212,0,85,.18);border-color:var(--d-sel-line);color:#fff}
.pd-btn.is-small{height:32px;padding:0 12px;font-size:12.5px;gap:6px}
.pd-btn.is-ghost{background:transparent;border-color:transparent;color:var(--d-lilac)}.pd-btn.is-ghost:hover:not(:disabled){background:rgba(208,188,255,.08)}
.pd-btn.is-primary{background:var(--d-grad);border-color:transparent;color:#fff;box-shadow:var(--d-glow)}.pd-btn.is-primary:hover:not(:disabled){filter:brightness(1.08);background:var(--d-grad)}
.pd-btn.is-danger{background:#EF4444;border-color:#EF4444}.pd-btn.is-danger:hover:not(:disabled){background:#F05252}
.pd-btn.is-danger-ghost{color:#FCA5A5}.pd-btn.is-danger-ghost:hover:not(:disabled){background:rgba(239,68,68,.14)}
.pd-icon-btn{width:32px;height:32px;display:grid;place-items:center;border-radius:9999px;color:rgba(255,255,255,.55);flex-shrink:0}
.pd-icon-btn:hover:not(:disabled){background:var(--d-g3);color:#fff}
.pd-icon-btn.is-starred{color:var(--d-orange)}
.pd-filters{display:flex;align-items:center;gap:8px;padding:10px 24px;border-bottom:1px solid var(--d-line);flex-wrap:wrap}
.pd-tag-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}
.pd-select{height:34px;border-radius:9999px;background:#120D16;border:1px solid var(--d-line);color:#fff;font-size:13px;padding:0 12px;outline:none}
.pd-select:focus{border-color:var(--d-orange)}
/* Floats over the list so selecting never shifts rows under the pointer. */
.pd-body-wrap{position:relative;flex:1;min-width:0;min-height:0;display:flex}
.pd-bulk{position:absolute;left:50%;bottom:22px;transform:translateX(-50%);z-index:45;width:max-content;display:flex;align-items:center;gap:6px;padding:7px 10px 7px 8px;border-radius:9999px;background:var(--d-sheet);backdrop-filter:var(--d-blur);border:1px solid var(--d-line2);box-shadow:0 18px 44px rgba(0,0,0,.6),0 0 0 1px rgba(212,0,85,.18);flex-wrap:wrap;justify-content:center;max-width:calc(100% - 32px)}
.pd-content{flex:1;min-height:0;display:flex}
.pd-body{flex:1;min-width:0;overflow:auto;padding:10px 24px 120px}
.pd-table{display:flex;flex-direction:column}
.pd-row{display:grid;grid-template-columns:28px minmax(0,1fr) 128px 96px 120px 40px;align-items:center;gap:10px;min-height:52px;padding:0 10px;border-radius:16px;font-size:14px;cursor:default;user-select:none}
.pd-row:not(.is-head):hover{background:var(--d-g1)}
.pd-row.is-selected,.pd-row.is-selected:hover{background:var(--d-sel)}
.pd-row.is-detail{box-shadow:inset 3px 0 0 var(--d-magenta)}
.pd-row.is-drop,.pd-tile.is-drop{background:rgba(212,0,85,.24)!important;box-shadow:inset 0 0 0 1.5px var(--d-magenta)}
.pd-row.is-head{min-height:40px;font-family:var(--d-display);font-size:11px;text-transform:uppercase;letter-spacing:.14em;color:rgba(255,255,255,.4);font-weight:700;border-bottom:1px solid var(--d-line);border-radius:0;margin-bottom:6px}
.pd-th{display:inline-flex;align-items:center;gap:3px;text-align:left;font-weight:700;text-transform:inherit;letter-spacing:inherit}.pd-th:hover{color:#fff}
.pd-col-size,.pd-col-date{color:rgba(255,255,255,.48);font-size:13px}
.pd-check-cell{display:grid;place-items:center;height:100%;cursor:pointer}
.pd-box{width:18px;height:18px;border-radius:6px;border:1.5px solid rgba(255,255,255,.3);display:grid;place-items:center;color:#fff;opacity:0;transition:opacity .12s}
.pd-row:hover .pd-box,.pd-tile:hover .pd-box,.pd-box.is-on,.pd-box.is-some,.pd-row.is-head .pd-box{opacity:1}
.pd-box.is-on{background:var(--d-grad);border-color:transparent}
.pd-box.is-some{border-color:var(--d-magenta);background:linear-gradient(var(--d-magenta),var(--d-magenta)) center/8px 2px no-repeat}
.pd-mini-thumb{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;flex-shrink:0;overflow:hidden;background:var(--d-g1)}
.pd-mini-thumb img{width:100%;height:100%;object-fit:cover}
.pd-status{font-family:var(--d-display);font-size:11px;font-weight:700;padding:3px 9px;border-radius:99px;white-space:nowrap;display:inline-block;letter-spacing:.01em}
.pd-status.is-draft{background:var(--d-g2);color:rgba(255,255,255,.72)}
.pd-status.is-in_review{background:rgba(245,158,11,.15);color:#FCD34D}
.pd-status.is-changes_requested{background:rgba(255,140,0,.16);color:#FFB866}
.pd-status.is-approved{background:rgba(6,214,160,.15);color:#5EEAC4}
.pd-status.is-delivered{background:rgba(0,218,243,.14);color:#7EEFFB}
.pd-status.is-archived{background:rgba(148,163,184,.12);color:#CBD5E1}
.pd-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(176px,1fr));gap:14px;padding-top:12px}
.pd-tile{border-radius:22px;background:var(--d-g1);border:1px solid var(--d-line);padding:10px;display:flex;flex-direction:column;gap:9px;user-select:none;transition:background .12s,border-color .12s,transform .12s}
.pd-tile:hover{background:var(--d-g2);border-color:var(--d-line2)}
.pd-tile.is-selected{background:var(--d-sel);border-color:var(--d-sel-line)}
.pd-tile-art{aspect-ratio:4/3;border-radius:14px;background:rgba(0,0,0,.4);display:grid;place-items:center;overflow:hidden}
.pd-tile-art img{width:100%;height:100%;object-fit:cover}
.pd-tile-check{position:absolute;top:7px;left:7px;width:24px;height:24px}
.pd-tile-check .pd-box{background-color:rgba(2,2,2,.6)}.pd-tile-check .pd-box.is-on{background:var(--d-grad)}
.pd-tile-star{position:absolute;top:9px;right:9px;color:var(--d-orange);filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}
.pd-tile-status{position:absolute;bottom:7px;left:7px}
.pd-tile-status .pd-status{background-color:rgba(2,2,2,.8);backdrop-filter:blur(8px);box-shadow:0 1px 3px rgba(0,0,0,.4)}
.pd-inline-status{display:none;margin-top:3px}
.pd-input{background:rgba(0,0,0,.4);border:1px solid var(--d-orange);border-radius:12px;padding:6px 10px;font-size:14px;color:#fff;outline:none}
.pd-field,.pd-textarea{width:100%;background:rgba(0,0,0,.35);border:1px solid var(--d-line);border-radius:14px;padding:6px 11px;font-size:13px;color:#fff;outline:none}
.pd-field{height:34px}
.pd-field:focus,.pd-textarea:focus{border-color:var(--d-orange)}
.pd-field:disabled,.pd-textarea:disabled{opacity:.6}
.pd-textarea{resize:vertical;line-height:1.45}
.pd-menu{position:absolute;right:0;top:42px;z-index:40;min-width:210px;padding:6px;border-radius:18px;background:var(--d-sheet);backdrop-filter:var(--d-blur);border:1px solid var(--d-line2);box-shadow:0 18px 44px rgba(0,0,0,.6)}
.pd-menu button{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;border-radius:12px;font-size:13.5px;color:rgba(255,255,255,.86);text-align:left;white-space:nowrap}
.pd-menu button:hover{background:var(--d-g3);color:#fff}
.pd-menu button.is-danger{color:#FCA5A5}
.pd-menu button:disabled{opacity:.4;cursor:not-allowed;background:none}
.pd-menu-sep{height:1px;background:var(--d-line);margin:5px 8px}
.pd-chip{font-size:11px;padding:2px 8px;border-radius:99px}.pd-chip.is-danger{background:rgba(239,68,68,.15);color:#FCA5A5}
.pd-chip-tag{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:3px 4px 3px 9px;border-radius:99px;background:rgba(208,188,255,.13);color:#EDE5FF}
.pd-chip-tag button{display:grid;place-items:center;width:16px;height:16px;border-radius:99px;color:rgba(237,229,255,.7)}.pd-chip-tag button:hover{background:rgba(255,255,255,.15);color:#fff}
.pd-chip-sugg{font-size:12px;padding:4px 11px;border-radius:99px;background:var(--d-g1);color:rgba(255,255,255,.75);border:1px solid var(--d-line)}
.pd-chip-sugg:hover{background:var(--d-g3);color:#fff}
.pd-chip-sugg.is-on{background:rgba(212,0,85,.18);border-color:var(--d-sel-line);color:#fff}
.pd-chip-sugg.is-struck{text-decoration:line-through;opacity:.55}
.pd-chips-input{display:flex;flex-wrap:wrap;gap:5px;align-items:center;min-height:42px;padding:5px 10px;border-radius:16px;background:rgba(0,0,0,.35);border:1px solid var(--d-line);cursor:text}
.pd-chips-input:focus-within{border-color:var(--d-orange)}
.pd-chips-input.is-compact{min-height:36px;padding:4px 7px}
.pd-chips-input input{flex:1;min-width:110px;background:transparent;outline:none;font-size:13.5px;color:#fff;padding:3px 2px}
.pd-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:10px;padding:90px 20px;color:rgba(255,255,255,.55)}
.pd-empty h2{font-family:var(--d-display);font-size:24px;font-weight:800;letter-spacing:-.02em;color:#fff;margin-top:6px}
.pd-empty p{max-width:420px;font-size:14px;line-height:1.55}
.pd-empty .pd-btn{margin-top:8px}
.pd-drop{position:fixed;inset:12px;z-index:60;border:2px dashed var(--d-magenta);border-radius:28px;background:rgba(40,0,40,.72);backdrop-filter:blur(6px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:#fff;font-family:var(--d-display);font-weight:700;font-size:17px;pointer-events:none}
.pd-tray{position:fixed;right:20px;bottom:20px;z-index:50;width:340px;max-height:50vh;display:flex;flex-direction:column;border-radius:24px;background:var(--d-sheet);backdrop-filter:var(--d-blur);border:1px solid var(--d-line2);box-shadow:0 18px 50px rgba(0,0,0,.6);overflow:hidden}
.pd-tray-head{display:flex;align-items:center;justify-content:space-between;padding:12px 12px 12px 16px;font-family:var(--d-display);font-size:14px;font-weight:700;border-bottom:1px solid var(--d-line)}
.pd-tray-list{overflow:auto;padding:6px}
.pd-tray-item{display:flex;flex-direction:column;gap:5px;padding:8px}
.pd-modal-back{position:fixed;inset:0;z-index:70;background:rgba(0,0,0,.6);backdrop-filter:blur(4px);display:grid;place-items:center;padding:16px}
.pd-modal{width:100%;max-width:440px;max-height:calc(100vh - 32px);overflow:auto;border-radius:28px;background:var(--d-sheet);backdrop-filter:var(--d-blur);border:1px solid var(--d-line2);box-shadow:0 30px 80px rgba(0,0,0,.65);padding:24px;color:#ECEAF0}
.pd-modal.is-wide{max-width:560px}
.pd-modal h3{font-family:var(--d-display);font-size:20px;font-weight:800;letter-spacing:-.015em;color:#fff}
.pd-modal p{font-size:14px;color:rgba(255,255,255,.6);margin-top:8px;line-height:1.5}
.pd-move-list{margin-top:12px;height:260px;overflow:auto;border-radius:18px;background:rgba(0,0,0,.35);border:1px solid var(--d-line);padding:5px}
.pd-move-item{display:flex;align-items:center;gap:10px;width:100%;padding:9px 12px;border-radius:12px;font-size:14px}
.pd-move-item:hover{background:var(--d-g2)}
.pd-share-sec{margin-top:18px;padding-top:16px;border-top:1px solid var(--d-line)}
.pd-share-h{display:flex;align-items:center;gap:7px;font-family:var(--d-display);font-size:14px;font-weight:700;margin-bottom:10px;flex-wrap:wrap}
.pd-share-list{margin-top:10px;display:flex;flex-direction:column;gap:2px}
.pd-share-list li{display:flex;align-items:center;gap:10px;padding:7px 8px;border-radius:14px}
.pd-share-list li:hover{background:var(--d-g1)}
.pd-avatar{width:32px;height:32px;border-radius:99px;display:grid;place-items:center;background:var(--d-grad);color:#fff;font-family:var(--d-display);font-size:13px;font-weight:800;flex-shrink:0}
.pd-avatar.is-link{background:rgba(0,218,243,.14);color:var(--d-cyan)}
.pd-link-field{width:100%;background:transparent;font-size:13px;color:#EDE5FF;outline:none;text-overflow:ellipsis}
.pd-link-opts{display:flex;flex-direction:column;gap:10px;margin-top:8px;padding:14px;border-radius:20px;background:rgba(0,0,0,.3);border:1px solid var(--d-line)}
.pd-link-opts label:not(.pd-check){display:grid;grid-template-columns:90px 1fr;align-items:center;gap:10px;font-size:13px;color:rgba(255,255,255,.65)}
.pd-check{display:flex;align-items:center;gap:8px;font-size:13px;color:rgba(255,255,255,.8);cursor:pointer}
.pd-check input{accent-color:var(--d-magenta);width:15px;height:15px}
.pd-details-wrap{display:flex;min-height:0}
.pd-details{width:340px;flex-shrink:0;border-left:1px solid var(--d-line);background:rgba(255,255,255,.025);backdrop-filter:var(--d-blur);display:flex;flex-direction:column;min-height:0}
.pd-details-head{display:flex;align-items:center;justify-content:space-between;padding:14px 12px 8px 18px}
.pd-details-head>span{font-family:var(--d-display);color:var(--d-orange)!important;letter-spacing:.32em!important;font-size:10.5px!important;font-weight:700!important}
.pd-details-body{flex:1;overflow:auto;padding:4px 18px 40px;display:flex;flex-direction:column;gap:12px}
.pd-details-body>*{flex-shrink:0}
.pd-details-art{aspect-ratio:16/10;border-radius:20px;background:rgba(0,0,0,.4);display:grid;place-items:center;overflow:hidden;border:1px solid var(--d-line)}
.pd-details-art img{width:100%;height:100%;object-fit:contain}
.pd-details-name{font-family:var(--d-display);font-size:18px;font-weight:800;letter-spacing:-.015em;line-height:1.3;word-break:break-word;color:#fff}
.pd-facts{display:grid;grid-template-columns:82px 1fr;gap:8px 10px;font-size:12.5px;padding:14px 0;border-top:1px solid var(--d-line);border-bottom:1px solid var(--d-line)}
.pd-facts dt{color:rgba(255,255,255,.42)}.pd-facts dd{color:rgba(255,255,255,.86);min-width:0;word-break:break-word}
.pd-asset{display:flex;flex-direction:column;gap:10px}
.pd-asset-h{display:flex;align-items:center;gap:7px;font-family:var(--d-display);font-size:10.5px;text-transform:uppercase;letter-spacing:.32em;color:var(--d-orange);font-weight:700}
.pd-field-row{display:flex;align-items:center;gap:10px;font-size:12.5px;color:rgba(255,255,255,.5)}
.pd-field-row>span{width:68px;flex-shrink:0}
.pd-field-row.is-top{align-items:flex-start}.pd-field-row.is-top>span{padding-top:8px}
.pd-field-row .pd-select{flex:1}
.pd-check.is-row{padding-left:78px}
.pd-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:180;padding:11px 18px;border-radius:9999px;background:var(--d-sheet);backdrop-filter:var(--d-blur);border:1px solid var(--d-line2);color:#fff;font-family:var(--d-display);font-size:13.5px;font-weight:600;box-shadow:0 12px 34px rgba(0,0,0,.55);max-width:calc(100vw - 32px)}
@container (max-width:1100px){ .pd-col-status{display:none} .pd-inline-status{display:block} .pd-row{grid-template-columns:28px minmax(0,1fr) 96px 120px 40px} }
/* Narrow layout follows the drive's own width (it sits inside Files panes), not the window. */
@container (max-width:760px){
  .pd-root{flex-direction:column}
  .pd-rail{width:auto;border-right:0;border-bottom:1px solid var(--d-line);padding:10px 12px;gap:8px;overflow:visible}
  .pd-rail-top{flex-direction:row;align-items:center;gap:10px}
  .pd-rail-top .pd-brand{flex:1}
  .pd-new{flex-shrink:0}
  .pd-new{padding-left:0}
  .pd-new-btn{height:36px;padding:0 16px 0 12px;font-size:13.5px}
  .pd-new .pd-menu{left:auto;right:0;top:42px;min-width:210px}
  .pd-rail-nav{flex-direction:row;overflow-x:auto;gap:4px}
  .pd-rail-label{display:none}
  .pd-rail-item{flex-shrink:0;height:34px;padding:0 13px}
  .pd-meter{margin-top:0;padding:8px 12px;gap:5px;border-radius:16px}
  .pd-top{padding:10px 16px}
  .pd-crumb.is-here{font-size:18px}
  .pd-tools{width:100%;flex-wrap:wrap}
  .pd-search{flex:1;min-width:150px}.pd-search input{width:100%}
  .pd-hide-sm{display:none}
  .pd-body{padding:6px 12px 140px}
  .pd-row{grid-template-columns:24px minmax(0,1fr) 68px 36px}
  .pd-box{opacity:1}
  .pd-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .pd-tile-art{aspect-ratio:16/10}
  .pd-meter-extra{display:none}
  .pd-meter{flex-direction:row;flex-wrap:wrap;align-items:center;column-gap:10px}
  .pd-meter>.flex{flex:1 1 100%}
  .pd-meter-bar{flex:1 1 100%}
  .pd-col-date{display:none}
  .pd-tray{left:16px;right:16px;width:auto;bottom:16px}
  .pd-bulk{bottom:14px;max-width:calc(100% - 16px);border-radius:24px}
  .pd-crumb{max-width:130px}
  .pd-details-wrap{position:fixed;inset:0;z-index:65;background:rgba(0,0,0,.55);justify-content:flex-end}
  .pd-details{width:min(360px,100%);background:#0A070D}
}
`;
