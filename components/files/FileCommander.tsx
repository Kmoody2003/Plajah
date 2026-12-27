// components/files/FileCommander.tsx — Dual-pane mode for Plajah Files.
//
// Two panes side by side, each showing any place: a folder on this PC, an FTP / FTPES / SFTP / WebDAV / SMB
// location, a NAS share, or Plajah Drive (yours or an org's). Drag files between panes (or press F5 / F6) to
// copy or move them; drag files in from Windows Explorer to upload them; drag onto a folder row to drop
// inside it. Clicking a file previews it from where it lives — server files stream, nothing downloads first.
//
// Keys (in the focused pane): Enter open · Backspace up · Del delete · F2 rename · F5 copy → other pane ·
// F6 move → other pane · F7 new folder · Ctrl+A select all · Tab switch pane.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Download,
  ChevronDown,
  Cloud,
  Copy,
  File as FileIcon,
  Film,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Music,
  Pencil,
  RefreshCw,
  RotateCw,
  Scissors,
  Server,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import type { DriveApi } from '../../services/drive/client';
import { formatBytes } from '../../services/drive/client';
import type { DriveOrg } from '../drive/PlajahDrive';
import {
  parentUnifiedPath,
  sortUnifiedEntries,
  splitBreadcrumbs,
  type ConnectedLocationMeta,
  type StageMediaItem,
  type StorageRoot,
  type UnifiedEntry,
} from '../../services/files/unifiedVfs';
import {
  createAdapter,
  previewItemFor,
  sameSourceFolder,
  sourceDir,
  sourceLabel,
  transferTempDir,
  type PaneSource,
} from '../../services/files/fileSources';
import {
  chooseRoute,
  removeEntries,
  runTransfer,
  type ConflictPolicy,
  type SourceAdapter,
  type TransferMode,
  type TransferProgress,
} from '../../services/files/transferEngine';
import { isWindowsApp } from '../../services/windowsBridgeService';
import { endFilesDrag, peekFilesDrag, readOsDrop, startFilesDrag, takeFilesDrag } from './filesDrag';

type PaneId = 'L' | 'R';

interface PaneState {
  source: PaneSource | null;
  entries: UnifiedEntry[];
  loading: boolean;
  error: string | null;
  selected: Set<string>;
  anchor: string | null;
  filter: string;
  sortBy: 'name' | 'size' | 'modified' | 'type';
  sortAsc: boolean;
}

/** What to send where — kept so a broken transfer can be resumed (also after the app restarts). */
interface TransferSpec {
  src: PaneSource;
  entries: UnifiedEntry[];
  dst: PaneSource;
  dstDir: string;
  mode: TransferMode;
  /** What to do about same-named files, as chosen when the transfer was started. */
  policy?: Exclude<ConflictPolicy, 'resume'>;
  /** Names this transfer has started writing, so a retry only ever touches its own files. */
  ledger?: Record<string, string>;
}

interface TransferJob {
  id: string;
  mode: TransferMode;
  label: string;
  from: string;
  to: string;
  /** 'interrupted' = the app closed or the connection dropped mid-way; Resume picks it up. */
  state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'interrupted';
  spec?: TransferSpec;
  /** Automatic reconnect attempts made so far. */
  attempt?: number;
  progress?: TransferProgress;
  /** Smoothed bytes per second and when the job started running. */
  rate?: number;
  startedAt?: number;
  error?: string;
  run: (isCancelled: () => boolean, onProgress: (p: TransferProgress) => void) => Promise<TransferProgress & { cancelled: boolean }>;
}


const emptyPane = (source: PaneSource | null): PaneState => ({
  source, entries: [], loading: false, error: null, selected: new Set(), anchor: null, filter: '', sortBy: 'name', sortAsc: true,
});

function formatEta(sec: number): string {
  if (!Number.isFinite(sec)) return '';
  if (sec < 60) return `${Math.max(1, Math.round(sec))}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s`;
  return `${Math.floor(sec / 3600)}h ${Math.round((sec % 3600) / 60)}m`;
}

const UNFINISHED_KEY = 'plajah:files-unfinished-transfers';
type SavedJob = { id: string; label: string; from: string; to: string; spec: TransferSpec };
function loadUnfinished(): SavedJob[] {
  try { const v = JSON.parse(localStorage.getItem(UNFINISHED_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function saveUnfinished(list: SavedJob[]) {
  try { if (list.length) localStorage.setItem(UNFINISHED_KEY, JSON.stringify(list.slice(-20))); else localStorage.removeItem(UNFINISHED_KEY); } catch { /* quota */ }
}
/** Errors that mean the link dropped (worth reconnecting and resuming), not "this file is bad". */
export function isConnectionError(msg: string | undefined): boolean {
  return !!msg && /timed? ?out|timeout|connection|socket|reset|closed|network|ECONN|EPIPE|refused|unreachable|abort|broken pipe|\b42[156]\b|transport|disconnect/i.test(msg);
}
/** "Clip.final.mp4" → [0, 10]: the part Explorer pre-selects when renaming (name, not extension). */
export function stemRange(name: string, isDirectory: boolean): [number, number] {
  if (isDirectory) return [0, name.length];
  const dot = name.lastIndexOf('.');
  return dot > 0 ? [0, dot] : [0, name.length];
}

const jobId = () => `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

function entryIcon(e: UnifiedEntry) {
  if (e.isDirectory) return <Folder size={15} className="text-amber-400 shrink-0" />;
  if (e.mediaKind === 'VIDEO') return <Film size={15} className="text-purple-300 shrink-0" />;
  if (e.mediaKind === 'AUDIO') return <Music size={15} className="text-amber-300 shrink-0" />;
  if (e.mediaKind === 'IMAGE') return <ImageIcon size={15} className="text-emerald-300 shrink-0" />;
  return <FileIcon size={15} className="text-sky-300 shrink-0" />;
}

function sourceIcon(s: PaneSource | null, size = 13) {
  if (!s) return <HardDrive size={size} />;
  if (s.kind === 'connector') return <Server size={size} className="text-sky-400" />;
  if (s.kind === 'drive') return <Cloud size={size} className="text-sky-300" />;
  return <HardDrive size={size} className="text-amber-300" />;
}

function sourceKey(s: PaneSource): string {
  if (s.kind === 'local') return `local:${s.root.id}`;
  if (s.kind === 'connector') return `conn:${s.location.id}`;
  return `drive:${s.org || 'u'}`;
}

export interface FileCommanderProps {
  localRoots: StorageRoot[];
  connectors: ConnectedLocationMeta[];
  orgs: DriveOrg[];
  driveApi: DriveApi;
  signedIn: boolean;
  /** Where the left pane starts (usually the folder the single-pane view was showing). */
  initialLeft?: PaneSource | null;
  onPreview: (item: StageMediaItem, playlist: StageMediaItem[], open: boolean) => void;
  flash: (msg: string) => void;
  onAddLocation?: () => void;
  /** The sidebar was clicked while in dual pane: show that place on the side that has focus. */
  navRequest?: { seq: number; source: PaneSource } | null;
}

export const FileCommander: React.FC<FileCommanderProps> = ({
  localRoots, connectors, orgs, driveApi, signedIn, initialLeft, onPreview, flash, onAddLocation, navRequest,
}) => {
  // ── Places a pane can show ──
  const places = useMemo(() => {
    const list: Array<{ group: string; source: PaneSource; label: string }> = [];
    for (const r of localRoots) list.push({ group: isWindowsApp() ? 'This PC' : 'This device', source: { kind: 'local', root: r, path: r.path }, label: r.label });
    if (signedIn) {
      list.push({ group: 'Plajah Drive', source: { kind: 'drive', folderId: null, trail: [{ id: null, name: 'My Drive' }] }, label: 'My Plajah Drive' });
      for (const o of orgs) {
        list.push({ group: 'Plajah Drive', source: { kind: 'drive', org: o.id, orgName: o.name, folderId: null, trail: [{ id: null, name: `${o.name} Drive` }] }, label: `${o.name} Drive` });
      }
    }
    for (const c of connectors) list.push({ group: 'Locations (FTP · SFTP · WebDAV · NAS)', source: { kind: 'connector', location: c, path: c.remoteDir || '/' }, label: c.name });
    return list;
  }, [localRoots, connectors, orgs, signedIn]);

  const defaultRight = useMemo<PaneSource | null>(() => {
    const conn = places.find(p => p.source.kind === 'connector');
    const drive = places.find(p => p.source.kind === 'drive');
    return (conn || drive || places[1] || places[0])?.source || null;
  }, [places]);

  const [panes, setPanes] = useState<Record<PaneId, PaneState>>(() => ({
    L: emptyPane(initialLeft || places[0]?.source || null),
    R: emptyPane(null),
  }));
  const [activePane, setActivePane] = useState<PaneId>('L');
  const [conflict, setConflict] = useState<ConflictPolicy>(() => {
    try { return (localStorage.getItem('plajah:files-conflict') as ConflictPolicy) || 'keepBoth'; } catch { return 'keepBoth'; }
  });
  useEffect(() => { try { localStorage.setItem('plajah:files-conflict', conflict); } catch { /* ignore */ } }, [conflict]);
  const [jobs, setJobs] = useState<TransferJob[]>(() => loadUnfinished().map(sj => ({
    id: sj.id, mode: sj.spec.mode, label: sj.label, from: sj.from, to: sj.to, spec: sj.spec,
    state: 'interrupted' as const, error: 'Stopped before it finished (the app closed or the connection dropped).',
    run: async () => { throw new Error('Press Resume to continue this transfer.'); },
  })));
  const [renaming, setRenaming] = useState<{ pane: PaneId; id: string; draft: string } | null>(null);
  const [dropHint, setDropHint] = useState<{ pane: PaneId; folderId?: string; move: boolean } | null>(null);

  // Fill the right pane once places are known (Drive needs sign-in, roots load async).
  useEffect(() => {
    setPanes(p => {
      let next = p;
      if (!p.L.source && places[0]) next = { ...next, L: emptyPane(places[0].source) };
      if (!p.R.source && defaultRight) next = { ...next, R: emptyPane(defaultRight) };
      return next;
    });
  }, [places, defaultRight]);

  const adapters = useRef(new Map<string, SourceAdapter>());
  const adapterFor = useCallback((s: PaneSource): SourceAdapter => {
    const key = sourceKey(s);
    let a = adapters.current.get(key);
    if (!a) { a = createAdapter(s, { driveApi }); adapters.current.set(key, a); }
    return a;
  }, [driveApi]);
  // A location edited in settings needs a fresh adapter.
  useEffect(() => { adapters.current.clear(); }, [connectors]);

  const patchPane = (id: PaneId, patch: Partial<PaneState> | ((p: PaneState) => Partial<PaneState>)) =>
    setPanes(p => ({ ...p, [id]: { ...p[id], ...(typeof patch === 'function' ? patch(p[id]) : patch) } }));

  // Latest pane state for callbacks that outlive a render (a transfer finishing refreshes both sides).
  const panesRef = useRef(panes);
  panesRef.current = panes;

  const loadSeq = useRef<Record<PaneId, number>>({ L: 0, R: 0 });
  const refresh = useCallback(async (id: PaneId, source?: PaneSource | null) => {
    const src = source ?? panesRef.current[id].source;
    if (!src) return;
    const seq = ++loadSeq.current[id];
    patchPane(id, { loading: true, error: null });
    try {
      let entries: UnifiedEntry[];
      try {
        entries = await adapterFor(src).list(sourceDir(src));
      } catch (err: any) {
        // A dropped server link: reconnect once with a fresh adapter before showing an error.
        if (src.kind !== 'connector' || !isConnectionError(err?.message)) throw err;
        adapters.current.delete(sourceKey(src));
        await new Promise(r => setTimeout(r, 1200));
        if (seq !== loadSeq.current[id]) return;
        entries = await adapterFor(src).list(sourceDir(src));
      }
      if (seq !== loadSeq.current[id]) return;
      patchPane(id, p => ({ entries, loading: false, selected: new Set([...p.selected].filter(x => entries.some(e => e.id === x))) }));
    } catch (err: any) {
      if (seq !== loadSeq.current[id]) return;
      patchPane(id, { entries: [], loading: false, error: err?.message || 'Could not open this folder' });
    }
  }, [adapterFor]);

  const navigate = useCallback((id: PaneId, source: PaneSource) => {
    patchPane(id, { source, entries: [], selected: new Set(), anchor: null, filter: '' });
    void refresh(id, source);
  }, [refresh]);

  useEffect(() => {
    if (navRequest) navigate(activePane, navRequest.source);
  }, [navRequest?.seq]); // eslint-disable-line react-hooks/exhaustive-deps

  // First load of each pane.
  const loadedKey = useRef<Record<PaneId, string>>({ L: '', R: '' });
  useEffect(() => {
    (['L', 'R'] as PaneId[]).forEach(id => {
      const s = panes[id].source;
      if (!s) return;
      const k = `${sourceKey(s)}|${sourceDir(s)}`;
      if (loadedKey.current[id] !== k) { loadedKey.current[id] = k; void refresh(id, s); }
    });
  }, [panes.L.source, panes.R.source]); // eslint-disable-line react-hooks/exhaustive-deps

  const visible = (id: PaneId) => {
    const p = panes[id];
    const q = p.filter.trim().toLowerCase();
    const list = q ? p.entries.filter(e => e.name.toLowerCase().includes(q)) : p.entries;
    return sortUnifiedEntries(list, p.sortBy, p.sortAsc);
  };
  const visibleL = useMemo(() => visible('L'), [panes.L]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibleR = useMemo(() => visible('R'), [panes.R]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibleOf = (id: PaneId) => (id === 'L' ? visibleL : visibleR);
  const selectedOf = (id: PaneId) => visibleOf(id).filter(e => panes[id].selected.has(e.id));
  const other = (id: PaneId): PaneId => (id === 'L' ? 'R' : 'L');

  // ── Navigation inside a pane ──
  const openFolder = (id: PaneId, e: UnifiedEntry) => {
    const s = panes[id].source;
    if (!s) return;
    if (s.kind === 'local') navigate(id, { ...s, path: e.path });
    else if (s.kind === 'connector') navigate(id, { ...s, path: e.path });
    else navigate(id, { ...s, folderId: e.path, trail: [...s.trail, { id: e.path, name: e.name }] });
  };

  const goUp = (id: PaneId) => {
    const s = panes[id].source;
    if (!s) return;
    if (s.kind === 'local') {
      const up = parentUnifiedPath(s.path);
      if (up && up !== s.path && up.toLowerCase().startsWith(s.root.path.toLowerCase().replace(/[\\/]+$/, ''))) navigate(id, { ...s, path: up });
      else if (up && up !== s.path) navigate(id, { ...s, path: up });
    } else if (s.kind === 'connector') {
      const parts = s.path.split('/').filter(Boolean);
      if (!parts.length) return;
      parts.pop();
      navigate(id, { ...s, path: `/${parts.join('/')}` });
    } else if (s.trail.length > 1) {
      const trail = s.trail.slice(0, -1);
      navigate(id, { ...s, trail, folderId: trail[trail.length - 1].id });
    }
  };

  const crumbs = (s: PaneSource): Array<{ label: string; go: () => PaneSource }> => {
    if (s.kind === 'local') return splitBreadcrumbs(s.root.label, s.root.path, s.path).map(c => ({ label: c.label, go: () => ({ ...s, path: c.path }) }));
    if (s.kind === 'connector') {
      const parts = s.path.split('/').filter(Boolean);
      return [{ label: s.location.name, go: () => ({ ...s, path: '/' }) },
        ...parts.map((p, i) => ({ label: p, go: () => ({ ...s, path: `/${parts.slice(0, i + 1).join('/')}` }) }))];
    }
    return s.trail.map((t, i) => ({ label: t.name, go: () => ({ ...s, trail: s.trail.slice(0, i + 1), folderId: t.id }) }));
  };

  // ── Preview (streams from wherever the file lives) ──
  const preview = async (id: PaneId, e: UnifiedEntry, open: boolean) => {
    const s = panes[id].source;
    if (!s || e.isDirectory) return;
    try {
      const item = await previewItemFor(s, e, driveApi);
      // Playlist = the other playable files here; Drive URLs are signed on demand, so only the clicked one.
      const playlist = s.kind === 'drive'
        ? [item]
        : await Promise.all(visibleOf(id).filter(x => !x.isDirectory && x.mediaKind === e.mediaKind).slice(0, 200)
          .map(x => (x.id === e.id ? Promise.resolve(item) : previewItemFor(s, x, driveApi))));
      onPreview(item, playlist, open);
    } catch (err: any) {
      flash(err?.message || `Could not preview ${e.name}`);
    }
  };

  // ── Selection ──
  const clickRow = (id: PaneId, e: UnifiedEntry, ev: React.MouseEvent) => {
    setActivePane(id);
    const list = visibleOf(id);
    patchPane(id, p => {
      const sel = new Set(p.selected);
      if (ev.shiftKey && p.anchor) {
        const a = list.findIndex(x => x.id === p.anchor);
        const b = list.findIndex(x => x.id === e.id);
        if (a >= 0 && b >= 0) {
          if (!(ev.ctrlKey || ev.metaKey)) sel.clear();
          for (let i = Math.min(a, b); i <= Math.max(a, b); i++) sel.add(list[i].id);
        }
        return { selected: sel };
      }
      if (ev.ctrlKey || ev.metaKey) {
        if (sel.has(e.id)) sel.delete(e.id); else sel.add(e.id);
        return { selected: sel, anchor: e.id };
      }
      return { selected: new Set([e.id]), anchor: e.id };
    });
    if (!ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !e.isDirectory) void preview(id, e, false);
  };

  // ── Transfers ──
  const cancelled = useRef(new Set<string>());
  const enqueue = useCallback((job: Omit<TransferJob, 'id' | 'state'>) => {
    setJobs(j => [...j, { ...job, id: jobId(), state: 'queued' }]);
  }, []);

  /** The job body for a spec. Adapters are looked up when it RUNS, so a resume gets a fresh connection. */
  const makeRun = useCallback((spec: TransferSpec, policy: ConflictPolicy): TransferJob['run'] =>
    (isCancelled, onProgress) => runTransfer(adapterFor(spec.src), adapterFor(spec.dst), spec.entries, spec.dstDir, {
      ledger: (spec.ledger ??= {}), firstPolicy: spec.policy,
      mode: spec.mode, conflict: policy, onProgress, isCancelled, getTempDir: transferTempDir,
      // Several files in flight: many small files over FTP or to Drive finish far sooner.
      parallelFiles: 4,
    }), [adapterFor]);

  const transfer = useCallback((
    src: PaneSource, entries: UnifiedEntry[], dst: PaneSource, dstDir: string, mode: TransferMode,
  ) => {
    if (!entries.length) return;
    const srcA = adapterFor(src);
    const dstA = adapterFor(dst);
    if (chooseRoute(srcA, dstA, mode) === 'none') {
      flash(`Can't send files from ${srcA.label} to ${dstA.label} here — open Plajah for Windows for server transfers.`);
      return;
    }
    if (srcA.placeId === dstA.placeId && sourceDir(src) === dstDir && mode === 'move') return; // dropped where it was
    const what = entries.length === 1 ? entries[0].name : `${entries.length} items`;
    const spec: TransferSpec = {
      src, entries, dst, dstDir, mode, policy: conflict === 'resume' ? 'keepBoth' : conflict, ledger: {},
    };
    enqueue({ mode, label: what, from: sourceLabel(src), to: sourceLabel(dst), spec, attempt: 0, run: makeRun(spec, conflict) });
  }, [adapterFor, conflict, enqueue, flash, makeRun]);

  /** Pick a broken / stopped transfer back up: files already across are skipped, partial ones re-sent. */
  const resumeJob = useCallback((id: string, auto = false) => {
    setJobs(js => js.map(j => {
      if (j.id !== id || !j.spec) return j;
      cancelled.current.delete(id);
      // Fresh connections for both ends — the old ones may be dead.
      adapters.current.delete(sourceKey(j.spec.src));
      adapters.current.delete(sourceKey(j.spec.dst));
      return { ...j, state: 'queued', error: undefined, progress: undefined, rate: undefined, attempt: auto ? (j.attempt || 0) + 1 : 0, run: makeRun(j.spec, 'resume') };
    }));
  }, [makeRun]);

  // Unfinished transfers survive a restart (or a crash) so they can be resumed.
  useEffect(() => {
    saveUnfinished(jobs
      .filter(j => j.spec && (j.state === 'queued' || j.state === 'running' || j.state === 'interrupted'))
      .filter(j => j.spec!.entries.length <= 500)
      .map(j => ({ id: j.id, label: j.label, from: j.from, to: j.to, spec: j.spec! })));
  }, [jobs]);

  // One transfer at a time, in order: servers and Drive both prefer that, and the progress bar stays honest.
  const runningRef = useRef(false);
  useEffect(() => {
    if (runningRef.current) return;
    const next = jobs.find(j => j.state === 'queued');
    if (!next) return;
    runningRef.current = true;
    setJobs(js => js.map(j => (j.id === next.id ? { ...j, state: 'running', startedAt: Date.now() } : j)));
    const live = next;
    // Speed: bytes over the last moment, smoothed so the number is readable.
    let lastT = performance.now();
    let lastB = 0;
    let rate = 0;
    const onProgress = (p: TransferProgress) => {
      const t = performance.now();
      const dt = (t - lastT) / 1000;
      if (dt >= 0.5) {
        const inst = Math.max(0, p.bytesDone - lastB) / dt;
        rate = rate ? rate * 0.7 + inst * 0.3 : inst;
        lastT = t;
        lastB = p.bytesDone;
      }
      setJobs(js => js.map(j => (j.id === live.id ? { ...j, progress: p, rate } : j)));
    };
    const MAX_AUTO = 3;
    const autoRetry = (why: string | undefined) => {
      if (!live.spec || !isConnectionError(why) || (live.attempt || 0) >= MAX_AUTO || cancelled.current.has(live.id)) return false;
      const n = (live.attempt || 0) + 1;
      setJobs(js => js.map(j => (j.id === live.id ? { ...j, state: 'interrupted', error: `Connection dropped — reconnecting (try ${n} of ${MAX_AUTO})…` } : j)));
      window.setTimeout(() => resumeJob(live.id, true), 1500 * n);
      return true;
    };
    void live.run(() => cancelled.current.has(live.id), onProgress)
      .then(r => {
        const failed = r.failed.length > 0 && r.filesDone === 0;
        const brokenErr = r.cancelled ? undefined : r.failed.find(f => isConnectionError(f.error))?.error;
        if (brokenErr && autoRetry(brokenErr)) return;
        setJobs(js => js.map(j => (j.id === live.id
          ? { ...j, progress: r, state: r.cancelled ? 'cancelled' : brokenErr && live.spec ? 'interrupted' : failed ? 'failed' : 'done', error: r.failed[0] ? `${r.failed[0].name}: ${r.failed[0].error}` : undefined }
          : j)));
        const verb = live.mode === 'move' ? 'Moved' : 'Copied';
        flash(r.cancelled ? `Stopped — ${r.filesDone} of ${r.filesTotal} file(s) done`
          : r.failed.length ? `${verb} ${r.filesDone} file(s), ${r.failed.length} failed: ${r.failed[0].error}`
          : `${verb} ${live.label} to ${live.to}${r.skipped ? ` (${r.skipped} skipped)` : ''}`);
      })
      .catch((err: any) => {
        if (autoRetry(err?.message)) return;
        const msg = err?.message || String(err);
        setJobs(js => js.map(j => (j.id === live.id ? { ...j, state: live.spec && isConnectionError(msg) ? 'interrupted' : 'failed', error: msg } : j)));
        flash(err?.message || 'Transfer failed');
      })
      .finally(() => {
        runningRef.current = false;
        void refresh('L');
        void refresh('R');
        setJobs(js => [...js]); // wake the runner for the next queued job
      });
  }, [jobs]); // eslint-disable-line react-hooks/exhaustive-deps

  const cancelJob = (id: string) => {
    cancelled.current.add(id); // the running transfer checks this between files
    setJobs(js => js.map(j => (j.id === id && j.state === 'queued' ? { ...j, state: 'cancelled' } : j)));
  };

  const sendSelection = (from: PaneId, mode: TransferMode) => {
    const src = panes[from].source;
    const dst = panes[other(from)].source;
    const sel = selectedOf(from);
    if (!src || !dst) return;
    if (!sel.length) { flash('Select files first'); return; }
    if (sameSourceFolder(src, dst)) { flash('Both panes show the same folder — open another folder on the other side.'); return; }
    transfer(src, sel, dst, sourceDir(dst), mode);
  };

  // ── File operations ──
  const newFolder = async (id: PaneId) => {
    const s = panes[id].source;
    if (!s) return;
    const name = window.prompt('New folder name:')?.trim();
    if (!name) return;
    try {
      await adapterFor(s).mkdir(sourceDir(s), name);
      void refresh(id);
    } catch (err: any) { flash(err?.message || 'Could not make the folder'); }
  };

  const deleteSelection = async (id: PaneId) => {
    const s = panes[id].source;
    const sel = selectedOf(id);
    if (!s || !sel.length) return;
    const where = s.kind === 'local' ? (isWindowsApp() ? ' They go to the Recycle Bin.' : '')
      : s.kind === 'drive' ? ' They go to Drive Trash (restorable for 30 days).'
      : ` This deletes them from ${s.location.name} for good — servers have no recycle bin.`;
    if (!window.confirm(`Delete ${sel.length === 1 ? `“${sel[0].name}”` : `${sel.length} items`}?${where}`)) return;
    const failed = await removeEntries(adapterFor(s), sel, false);
    flash(failed.length ? `${failed.length} could not be deleted: ${failed[0].error}` : `Deleted ${sel.length} item(s)`);
    void refresh(id);
  };

  const slowRenameTimer = useRef<number | undefined>(undefined);
  const cancelSlowRename = () => { window.clearTimeout(slowRenameTimer.current); slowRenameTimer.current = undefined; };
  const armSlowRename = (pane: PaneId, e: UnifiedEntry) => {
    cancelSlowRename();
    // Longer than a double-click, so double-click still opens.
    slowRenameTimer.current = window.setTimeout(() => setRenaming({ pane, id: e.id, draft: e.name }), 520);
  };
  useEffect(() => cancelSlowRename, []);

  const commitRename = async () => {
    if (!renaming) return;
    const { pane, id, draft } = renaming;
    setRenaming(null);
    const s = panes[pane].source;
    const e = panes[pane].entries.find(x => x.id === id);
    if (!s || !e || !draft.trim() || draft.trim() === e.name) return;
    if (/[\\/:*?"<>|]/.test(draft.trim())) { flash('A name can’t contain \\ / : * ? " < > |'); return; }
    if (!e.isDirectory) {
      const ext = (n: string) => { const d = n.lastIndexOf('.'); return d > 0 ? n.slice(d).toLowerCase() : ''; };
      const before = ext(e.name), after = ext(draft.trim());
      if (before !== after && !window.confirm(`Change the extension from “${before || 'none'}” to “${after || 'none'}”?\nThe file may not open the same way.`)) return;
    }
    try {
      await adapterFor(s).rename(e, draft.trim());
      void refresh(pane);
    } catch (err: any) { flash(err?.message || 'Rename failed'); }
  };

  const onPaneKey = (id: PaneId, ev: React.KeyboardEvent) => {
    if (renaming || (ev.target as HTMLElement).tagName === 'INPUT') return;
    const list = visibleOf(id);
    const sel = selectedOf(id);
    switch (ev.key) {
      case 'Tab': ev.preventDefault(); setActivePane(other(id)); document.getElementById(`pj-pane-${other(id)}`)?.focus(); break;
      case 'Enter':
        if (sel[0]) { if (sel[0].isDirectory) openFolder(id, sel[0]); else void preview(id, sel[0], true); }
        break;
      case 'Backspace': ev.preventDefault(); goUp(id); break;
      case 'Delete': void deleteSelection(id); break;
      case 'F2': ev.preventDefault(); if (sel.length === 1) setRenaming({ pane: id, id: sel[0].id, draft: sel[0].name }); break;
      case 'F5': ev.preventDefault(); sendSelection(id, 'copy'); break;
      case 'F6': ev.preventDefault(); sendSelection(id, 'move'); break;
      case 'F7': ev.preventDefault(); void newFolder(id); break;
      case 'ArrowDown': case 'ArrowUp': {
        ev.preventDefault();
        const cur = list.findIndex(x => x.id === panes[id].anchor);
        const nextIdx = Math.max(0, Math.min(list.length - 1, cur + (ev.key === 'ArrowDown' ? 1 : -1)));
        const n = list[nextIdx];
        if (n) {
          patchPane(id, { selected: new Set([n.id]), anchor: n.id });
          document.getElementById(`pj-row-${id}-${n.id}`)?.scrollIntoView({ block: 'nearest' });
          if (!n.isDirectory) void preview(id, n, false);
        }
        break;
      }
      default:
        if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'a') {
          ev.preventDefault();
          patchPane(id, { selected: new Set(list.map(x => x.id)) });
        }
    }
  };

  // ── Drag & drop ──
  const decideMove = (ev: React.DragEvent, dstSource: PaneSource | null) => {
    const drag = peekFilesDrag();
    if (!drag || !dstSource) return false;
    if (ev.shiftKey) return true;
    if (ev.ctrlKey) return false;
    // Like Explorer: moving within the same place, copying between different places.
    return adapterFor(drag.source).placeId === adapterFor(dstSource).placeId;
  };

  const onDragOver = (id: PaneId, ev: React.DragEvent, folder?: UnifiedEntry) => {
    const drag = peekFilesDrag();
    const hasFiles = Array.from(ev.dataTransfer.types).includes('Files');
    if (!drag && !hasFiles) return;
    if (folder && drag?.entries.some(x => x.id === folder.id)) return; // not into itself
    ev.preventDefault();
    ev.stopPropagation();
    const move = decideMove(ev, panes[id].source);
    ev.dataTransfer.dropEffect = move ? 'move' : 'copy';
    if (!dropHint || dropHint.pane !== id || dropHint.folderId !== folder?.id || dropHint.move !== move) {
      setDropHint({ pane: id, folderId: folder?.id, move });
    }
  };

  const onDrop = async (id: PaneId, ev: React.DragEvent, folder?: UnifiedEntry) => {
    ev.preventDefault();
    ev.stopPropagation();
    setDropHint(null);
    const dst = panes[id].source;
    if (!dst) return;
    const dstDir = folder ? folder.path : sourceDir(dst);

    if (peekFilesDrag()) {
      const move = decideMove(ev, dst);
      const p = takeFilesDrag()!;
      transfer(p.source, p.entries, dst, dstDir, move ? 'move' : 'copy');
      return;
    }

    // Files dragged in from Windows Explorer / Finder / the desktop.
    const dropped = await readOsDrop(ev.dataTransfer);
    if (!dropped) return;
    if (dropped.kind === 'paths' && localRoots[0]) {
      // Real paths: copy from disk (whole folders included) with the normal engine.
      transfer({ kind: 'local', root: localRoots[0], path: dropped.folder }, dropped.entries, dst, dstDir, 'copy');
      return;
    }
    if (dropped.kind !== 'files') return;
    const plain = dropped.files;
    // Browser: upload the file contents (folders need the app).
    const dstA = adapterFor(dst);
    if (!dstA.fromBlob) { flash(`Dropping files onto ${dstA.label} needs Plajah for Windows.`); return; }
    if (dropped.skippedFolders) flash('Folders can be dropped in the Plajah app; uploading the files.');
    enqueue({
      mode: 'copy',
      label: plain.length === 1 ? plain[0].name : `${plain.length} files`,
      from: 'your computer',
      to: sourceLabel(dst),
      run: async (isCancelled, onProgress) => {
        const prog: TransferProgress = { filesDone: 0, filesTotal: plain.length, bytesDone: 0, bytesTotal: plain.reduce((a, f) => a + f.size, 0), skipped: 0, failed: [] };
        for (const f of plain) {
          if (isCancelled()) break;
          prog.current = f.name; onProgress({ ...prog });
          const base = prog.bytesDone;
          try {
            await dstA.fromBlob!(f, dstDir, f.name, n => { prog.bytesDone = base + n; onProgress({ ...prog }); });
            prog.filesDone++;
          } catch (err: any) { prog.failed.push({ name: f.name, error: err?.message || String(err) }); }
          prog.bytesDone = base + f.size;
          onProgress({ ...prog });
        }
        return { ...prog, cancelled: isCancelled() };
      },
    });
  };

  // ── Render ──
  const renderPane = (id: PaneId) => {
    const p = panes[id];
    const s = p.source;
    const list = visibleOf(id);
    const isActive = activePane === id;
    const selCount = p.selected.size;
    const hintHere = dropHint?.pane === id && !dropHint.folderId;
    return (
      <section
        id={`pj-pane-${id}`}
        tabIndex={0}
        onFocus={() => setActivePane(id)}
        onKeyDown={ev => onPaneKey(id, ev)}
        data-active={isActive ? '1' : '0'}
        className={`pj-own-theme pj-files-glass flex-1 min-w-0 min-h-0 flex flex-col rounded-2xl outline-none ${
          isActive ? 'ring-1 ring-fuchsia-400/40' : ''
        }`}
      >
        {/* Place picker + path */}
        <div className="px-2 py-1.5 border-b border-white/10 space-y-1.5 shrink-0">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <select
                value={s ? places.findIndex(pl => sourceKey(pl.source) === sourceKey(s)) : -1}
                onChange={ev => {
                  const pl = places[Number(ev.target.value)];
                  if (pl) navigate(id, pl.source);
                  else if (ev.target.value === 'add') onAddLocation?.();
                }}
                className="w-full appearance-none pl-7 pr-6 py-1 rounded-lg bg-black/60 border border-white/15 text-xs font-semibold text-white cursor-pointer focus:outline-none focus:border-amber-400/60"
                title="Choose what this side shows"
              >
                {!s && <option value={-1}>Choose a place…</option>}
                {Array.from(new Set(places.map(pl => pl.group))).map(g => (
                  <optgroup key={g} label={g}>
                    {places.map((pl, i) => (pl.group === g ? <option key={i} value={i}>{pl.label}</option> : null))}
                  </optgroup>
                ))}
                {onAddLocation && <option value="add">+ Add FTP / SFTP / WebDAV / NAS…</option>}
              </select>
              <span className="absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none">{sourceIcon(s)}</span>
              <ChevronDown size={12} className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-white/50" />
            </div>
            <button onClick={() => goUp(id)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer" title="Up one level (Backspace)"><ArrowUp size={13} /></button>
            <button onClick={() => refresh(id)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer" title="Refresh">
              <RefreshCw size={13} className={p.loading ? 'animate-spin text-amber-400' : ''} />
            </button>
            <button onClick={() => newFolder(id)} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer" title="New folder (F7)"><FolderPlus size={13} /></button>
          </div>
          {s && (
            <div className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0 flex items-center gap-0.5 overflow-x-auto text-[11px] text-white/70 whitespace-nowrap">
                {crumbs(s).map((c, i, arr) => (
                  <React.Fragment key={i}>
                    {i > 0 && <span className="text-white/30">/</span>}
                    <button
                      onClick={() => navigate(id, c.go())}
                      onDragOver={ev => { if (peekFilesDrag()) { ev.preventDefault(); ev.dataTransfer.dropEffect = decideMove(ev, s) ? 'move' : 'copy'; } }}
                      onDrop={ev => {
                        if (!peekFilesDrag()) return;
                        ev.preventDefault(); ev.stopPropagation();
                        const target = c.go();
                        const pl = takeFilesDrag()!;
                        transfer(pl.source, pl.entries, target, sourceDir(target), decideMove(ev, target) ? 'move' : 'copy');
                      }}
                      className={`px-1 rounded hover:text-amber-300 hover:bg-white/5 cursor-pointer ${i === arr.length - 1 ? 'text-white font-medium' : ''}`}
                      title="Open — or drop files here"
                    >
                      {c.label}
                    </button>
                  </React.Fragment>
                ))}
              </div>
              <input
                value={p.filter}
                onChange={ev => patchPane(id, { filter: ev.target.value })}
                placeholder="Filter"
                className="w-24 px-2 py-0.5 rounded-md bg-black/50 border border-white/10 text-[11px] focus:outline-none focus:border-amber-400/50"
              />
            </div>
          )}
        </div>

        {/* Listing (drop target for the current folder) */}
        <div
          onDragOver={ev => onDragOver(id, ev)}
          onDragLeave={ev => { if (!ev.currentTarget.contains(ev.relatedTarget as Node)) setDropHint(null); }}
          onDrop={ev => onDrop(id, ev)}
          onClick={ev => { if (ev.target === ev.currentTarget) patchPane(id, { selected: new Set() }); }}
          className={`relative flex-1 min-h-0 overflow-y-auto ${hintHere ? 'ring-2 ring-inset ring-amber-400/60 bg-amber-500/[0.04]' : ''}`}
        >
          {p.error && (
            <div className="m-2 p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 text-[11px] text-red-200 flex items-center justify-between gap-2">
              <span>{p.error}</span>
              <button onClick={() => refresh(id)} className="px-2 py-0.5 rounded bg-red-500/25 hover:bg-red-500/35 cursor-pointer">Retry</button>
            </div>
          )}
          {!s && <div className="p-6 text-center text-xs text-white/45">Pick a place above.</div>}
          {s && !p.loading && !p.error && list.length === 0 && (
            <div className="p-8 text-center text-xs text-white/40 pointer-events-none">
              {p.filter ? 'Nothing matches the filter.' : 'Empty folder — drop files here.'}
            </div>
          )}
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-10 text-[10px] uppercase tracking-wider">
              <tr>
                {(['name', 'modified', 'size'] as const).map(col => (
                  <th
                    key={col}
                    onClick={() => patchPane(id, q => ({ sortBy: col, sortAsc: q.sortBy === col ? !q.sortAsc : col === 'name' }))}
                    className={`py-1.5 px-2 font-semibold cursor-pointer hover:text-white ${col === 'name' ? 'text-left' : col === 'size' ? 'text-right w-20' : 'text-left w-24 hidden xl:table-cell'}`}
                  >
                    {col === 'name' ? 'Name' : col === 'modified' ? 'Modified' : 'Size'}
                    {p.sortBy === col ? (p.sortAsc ? ' ▲' : ' ▼') : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.map(e => {
                const sel = p.selected.has(e.id);
                const folderHint = dropHint?.pane === id && dropHint.folderId === e.id;
                const isRenaming = renaming?.pane === id && renaming.id === e.id;
                return (
                  <tr
                    key={e.id}
                    id={`pj-row-${id}-${e.id}`}
                    draggable={!isRenaming}
                    onDragStart={ev => {
                      if (!s) return;
                      const dragged = sel ? selectedOf(id) : [e];
                      if (!sel) patchPane(id, { selected: new Set([e.id]), anchor: e.id });
                      startFilesDrag(ev, { pane: id, source: s, entries: dragged });
                    }}
                    onDragEnd={() => { endFilesDrag(); setDropHint(null); }}
                    onDragOver={e.isDirectory ? ev => onDragOver(id, ev, e) : undefined}
                    onDrop={e.isDirectory ? ev => onDrop(id, ev, e) : undefined}
                    onClick={ev => clickRow(id, e, ev)}
                    onDoubleClick={() => { cancelSlowRename(); if (e.isDirectory) openFolder(id, e); else void preview(id, e, true); }}
                    data-selected={sel ? '1' : undefined}
                    data-drop={folderHint ? '1' : undefined}
                    className="pj-file-row cursor-default select-none"
                  >
                    <td className="py-1 px-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {entryIcon(e)}
                        {isRenaming ? (
                          <input
                            autoFocus
                            value={renaming!.draft}
                            onChange={ev => setRenaming(r => (r ? { ...r, draft: ev.target.value } : r))}
                            onKeyDown={ev => {
                              ev.stopPropagation();
                              if (ev.key === 'Enter') void commitRename();
                              if (ev.key === 'Escape') setRenaming(null);
                            }}
                            onBlur={() => void commitRename()}
                            onClick={ev => ev.stopPropagation()}
                            onDoubleClick={ev => ev.stopPropagation()}
                            // Like Explorer: the name is selected, the extension is not (it can still be edited).
                            onFocus={ev => { const [a, b] = stemRange(e.name, e.isDirectory); ev.currentTarget.setSelectionRange(a, b); }}
                            spellCheck={false}
                            aria-label={`Rename ${e.name}`}
                            className="pj-file-rename pj-file-name"
                          />
                        ) : (
                          <span
                            className="pj-file-name truncate"
                            title="Click again to rename"
                            onClick={ev => {
                              // Explorer's slow second click: clicking the name of the item that is already the only
                              // selection (in the focused pane) starts a rename, unless a double-click follows.
                              const wasOnly = isActive && p.selected.size === 1 && p.selected.has(e.id);
                              if (wasOnly && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey) armSlowRename(id, e);
                            }}
                          >{e.name}</span>
                        )}
                      </div>
                    </td>
                    <td className="pj-file-meta py-1 px-2 text-white/45 font-mono text-[10px] hidden xl:table-cell whitespace-nowrap">
                      {e.lastModified ? new Date(e.lastModified).toLocaleDateString() : ''}
                    </td>
                    <td className="pj-file-meta py-1 px-2 text-right text-white/55 font-mono text-[10px] whitespace-nowrap">
                      {e.isDirectory ? '' : formatBytes(e.size)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pane footer: selection actions */}
        <div className="px-2 py-1 border-t border-white/10 flex items-center gap-1 text-[10px] text-white/55 shrink-0">
          <span className="mr-auto">
            {p.loading ? 'Loading…' : `${list.length} item(s)`}{selCount ? ` · ${selCount} selected` : ''}
          </span>
          {selCount === 1 && (
            <button
              onClick={() => { const e = selectedOf(id)[0]; if (e) setRenaming({ pane: id, id: e.id, draft: e.name }); }}
              className="px-1.5 py-0.5 rounded hover:bg-white/10 flex items-center gap-1 cursor-pointer" title="Rename (F2)"
            ><Pencil size={11} /> Rename</button>
          )}
          {selCount > 0 && (
            <button onClick={() => deleteSelection(id)} className="px-1.5 py-0.5 rounded hover:bg-red-500/20 text-red-300 flex items-center gap-1 cursor-pointer" title="Delete (Del)">
              <Trash2 size={11} /> Delete
            </button>
          )}
        </div>
      </section>
    );
  };

  const activeJobs = jobs.filter(j => j.state === 'queued' || j.state === 'running');
  const sel = selectedOf(activePane);
  const dir = activePane === 'L' ? '→' : '←';
  // What the transfer button does, in plain words: up to a server / Drive, down to this PC, or across.
  const fromS = panes[activePane].source;
  const toS = panes[other(activePane)].source;
  const xferVerb = fromS?.kind === 'local' && toS && toS.kind !== 'local' ? 'Upload'
    : fromS && fromS.kind !== 'local' && toS?.kind === 'local' ? 'Download' : 'Transfer';
  const XferIcon = xferVerb === 'Upload' ? Upload : xferVerb === 'Download' ? Download : Copy;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Commander toolbar */}
      <div className="px-3 py-1.5 border-b border-white/10 bg-[#0d1018] flex items-center gap-1.5 flex-wrap text-[11px] shrink-0">
        <button
          onClick={() => sendSelection(activePane, 'copy')}
          disabled={!sel.length}
          className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 disabled:opacity-35 flex items-center gap-1 cursor-pointer"
          title={`${xferVerb} the selection to ${toS ? sourceLabel(toS) : 'the other side'} — keeps the originals (F5). Or drag files onto the other side.`}
        >
          <XferIcon size={12} /> {xferVerb} {dir} <span className="text-white/40 font-mono">F5</span>
        </button>
        <button
          onClick={() => sendSelection(activePane, 'move')}
          disabled={!sel.length}
          className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 disabled:opacity-35 flex items-center gap-1 cursor-pointer"
          title="Move the selection to the other side (F6)"
        >
          <Scissors size={12} /> Move {dir} <span className="text-white/40 font-mono">F6</span>
        </button>
        <button
          onClick={() => setPanes(p => ({ L: p.R, R: p.L }))}
          className="px-2 py-1 rounded-lg bg-white/8 hover:bg-white/14 flex items-center gap-1 cursor-pointer"
          title="Swap sides"
        >
          <ArrowLeftRight size={12} /> Swap
        </button>
        <button
          onClick={() => { const s = panes[activePane].source; if (s) navigate(other(activePane), s); }}
          className="px-2 py-1 rounded-lg bg-white/8 hover:bg-white/14 flex items-center gap-1 cursor-pointer"
          title="Show this folder on the other side too"
        >
          <ArrowRight size={12} /> Same folder
        </button>
        <label className="ml-auto flex items-center gap-1 text-white/55">
          If a file exists:
          <select
            value={conflict}
            onChange={e => setConflict(e.target.value as ConflictPolicy)}
            className="px-1.5 py-0.5 rounded-md bg-black/60 border border-white/15 text-white cursor-pointer"
          >
            <option value="keepBoth">Keep both</option>
            <option value="replace">Replace</option>
            <option value="skip">Skip</option>
          </select>
        </label>
        <span className="hidden lg:inline text-white/35">Drag between sides · Shift = move · Ctrl = copy · drop on a folder to put files inside</span>
      </div>

      <div className="flex-1 min-h-0 flex flex-col md:flex-row gap-2 p-2 overflow-hidden">
        {renderPane('L')}
        {renderPane('R')}
      </div>

      {/* Transfer queue */}
      {jobs.length > 0 && (
        <div className="border-t border-white/10 bg-[#0b0d14] max-h-44 overflow-y-auto shrink-0">
          <div className="px-3 py-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-white/45 sticky top-0 bg-[#0b0d14]">
            <span>Transfers {activeJobs.length ? `· ${activeJobs.length} active` : ''}</span>
            <button onClick={() => setJobs(js => js.filter(j => j.state === 'queued' || j.state === 'running' || j.state === 'interrupted'))} className="hover:text-white cursor-pointer">Clear finished</button>
          </div>
          {jobs.slice().reverse().map(j => {
            const pr = j.progress;
            const pct = pr && pr.bytesTotal > 0 ? Math.round((pr.bytesDone / pr.bytesTotal) * 100)
              : pr && pr.filesTotal > 0 ? Math.round((pr.filesDone / pr.filesTotal) * 100) : 0;
            return (
              <div key={j.id} className="px-3 py-1.5 flex items-center gap-2 text-[11px] border-t border-white/[0.04]">
                {j.state === 'running' ? <Loader2 size={13} className="animate-spin text-amber-300 shrink-0" />
                  : j.state === 'done' ? <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
                  : j.state === 'queued' ? <Loader2 size={13} className="text-white/30 shrink-0" />
                  : j.state === 'interrupted' ? <RotateCw size={13} className="text-amber-300 shrink-0" />
                  : <XCircle size={13} className="text-red-400 shrink-0" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    <span className="font-semibold">{j.mode === 'move' ? 'Move' : 'Copy'}</span> {j.label}
                    <span className="text-white/45"> · {j.from} → {j.to}</span>
                  </div>
                  {j.state === 'running' && (
                    <div className="mt-0.5 flex items-center gap-2">
                      <div className="flex-1 h-1 rounded-full bg-white/10 overflow-hidden">
                        <div className="h-full bg-amber-400 transition-[width] duration-300" style={{ width: `${Math.max(3, pct)}%` }} />
                      </div>
                      <span className="text-[10px] text-white/50 font-mono whitespace-nowrap">
                        {pr ? `${pr.filesDone}/${pr.filesTotal} · ${formatBytes(pr.bytesDone)} of ${formatBytes(pr.bytesTotal)}` : 'Starting…'}
                        {j.rate && j.rate > 1024 ? ` · ${formatBytes(j.rate)}/s` : ''}
                        {j.rate && j.rate > 1024 && pr && pr.bytesTotal > pr.bytesDone ? ` · ${formatEta((pr.bytesTotal - pr.bytesDone) / j.rate)} left` : ''}
                      </span>
                    </div>
                  )}
                  {j.state === 'running' && pr?.current && <div className="text-[10px] text-white/40 truncate">{pr.current}</div>}
                  {j.error && j.state !== 'running' && <div className={`text-[10px] truncate ${j.state === 'interrupted' ? 'text-amber-200' : 'text-red-300'}`}>{j.error}</div>}
                </div>
                {j.spec && (j.state === 'interrupted' || j.state === 'failed' || j.state === 'cancelled') && (
                  <button
                    onClick={() => resumeJob(j.id)}
                    className="px-2 py-0.5 rounded-md text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer shrink-0"
                    style={{ background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))' }}
                    title="Pick up where it stopped: files already there are skipped, a half-sent file carries on from its last byte"
                  >
                    <RotateCw size={11} /> Resume
                  </button>
                )}
                {(j.state === 'interrupted' || j.state === 'failed' || j.state === 'cancelled' || j.state === 'done') && (
                  <button onClick={() => setJobs(js => js.filter(x => x.id !== j.id))} className="p-1 rounded hover:bg-white/10 text-white/50 cursor-pointer" title="Dismiss">
                    <X size={12} />
                  </button>
                )}
                {(j.state === 'running' || j.state === 'queued') && (
                  <button onClick={() => cancelJob(j.id)} className="p-1 rounded hover:bg-white/10 text-white/60 cursor-pointer" title="Stop after the current file">
                    <X size={12} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default FileCommander;
