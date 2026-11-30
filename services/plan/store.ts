// Plajah Plan — client store. Cloud is the source of truth (every signed-in device sees the same plan);
// the local copy is only an offline buffer and a fast first paint:
//   • edits apply at once, are saved to this device, and queue for the server;
//   • the queue flushes when online (debounced), and on reconnect;
//   • the freshest server copy is pulled on open, on focus, on reconnect and every 30 s;
//   • pending local edits win over the server copy until the server has them.
// Signed out ("guest") plans stay on this device only, and the UI says so.

import {
  emptyPlanState, mergeDocs, type PlanOp, type PlanProject, type PlanState, type PlanTask,
} from './model';
import { applySignal, PLAN_SIGNAL_EVENT, type PlanSignal } from './signals';

export interface PlanApi {
  state(): Promise<{ tasks: PlanTask[]; projects: PlanProject[] }>;
  sync(ops: PlanOp[]): Promise<{ tasks: PlanTask[]; projects: PlanProject[] }>;
}

export function createPlanApi(opts: { apiBase?: string; getToken: () => Promise<string | null> }): PlanApi {
  const base = `${opts.apiBase ?? ''}/api/plan`;
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await opts.getToken();
    if (!token) throw Object.assign(new Error('Sign in to sync your plan.'), { status: 401 });
    const r = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error ?? `HTTP ${r.status}`), { status: r.status });
    return j as T;
  }
  return { state: () => call('GET', '/state'), sync: ops => call('POST', '/sync', { ops }) };
}

export type PlanSyncStatus = 'local-only' | 'saved' | 'saving' | 'offline' | 'error';

interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void }
const memoryKv = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); } }; };
function defaultKv(): KV {
  try { if (typeof localStorage !== 'undefined') { localStorage.getItem('x'); return localStorage; } } catch { /* blocked storage */ }
  return memoryKv();
}

const opKey = (op: PlanOp) => `${op.kind}:${op.doc.id}`;

export class PlanStore {
  state: PlanState = emptyPlanState();
  status: PlanSyncStatus;
  lastError: string | null = null;
  private pending = new Map<string, PlanOp>();
  private listeners = new Set<() => void>();
  private signalListeners = new Set<(finished: PlanTask[], sig: PlanSignal) => void>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private flushing = false;
  private readonly key: string;
  private readonly kv: KV;
  private disposers: (() => void)[] = [];

  constructor(readonly uid: string, private readonly api: PlanApi | null, opts: { kv?: KV; flushDelayMs?: number } = {}) {
    this.kv = opts.kv ?? defaultKv();
    this.key = `pjplan:v1:${uid}`;
    this.flushDelay = opts.flushDelayMs ?? 600;
    this.status = api ? 'saved' : 'local-only';
    this.loadLocal();
  }
  private readonly flushDelay: number;

  // ── subscription ──
  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  onSignalFinished(fn: (finished: PlanTask[], sig: PlanSignal) => void): () => void { this.signalListeners.add(fn); return () => this.signalListeners.delete(fn); }
  private emit() { for (const fn of this.listeners) fn(); }
  get pendingCount() { return this.pending.size; }

  // ── local buffer ──
  private loadLocal() {
    try {
      const raw = this.kv.getItem(this.key);
      if (!raw) return;
      const j = JSON.parse(raw);
      this.state = { tasks: j.tasks ?? {}, projects: j.projects ?? {} };
      for (const op of (j.pending ?? []) as PlanOp[]) this.pending.set(opKey(op), op);
    } catch { /* corrupt cache: start clean, the server copy fills in */ }
  }
  private saveLocal() {
    try { this.kv.setItem(this.key, JSON.stringify({ tasks: this.state.tasks, projects: this.state.projects, pending: [...this.pending.values()] })); }
    catch { /* quota or blocked: the server copy still has everything once flushed */ }
  }

  // ── edits ──
  putTask(task: PlanTask) { this.commit({ kind: 'task', doc: { ...task, updatedAt: Math.max(Date.now(), (this.state.tasks[task.id]?.updatedAt ?? 0) + 1) } }); }
  putProject(p: PlanProject) { this.commit({ kind: 'project', doc: { ...p, updatedAt: Math.max(Date.now(), (this.state.projects[p.id]?.updatedAt ?? 0) + 1) } }); }
  updateTask(id: string, patch: Partial<PlanTask>) { const t = this.state.tasks[id]; if (t) this.putTask({ ...t, ...patch }); }
  updateProject(id: string, patch: Partial<PlanProject>) { const p = this.state.projects[id]; if (p) this.putProject({ ...p, ...patch }); }
  deleteTask(id: string) { this.updateTask(id, { deleted: true }); }
  deleteProject(id: string) {
    for (const t of Object.values(this.state.tasks)) if (t.projectId === id && !t.deleted) this.updateTask(t.id, { projectId: null });
    this.updateProject(id, { deleted: true });
  }

  private commit(op: PlanOp) {
    if (op.kind === 'task') this.state = { ...this.state, tasks: { ...this.state.tasks, [op.doc.id]: op.doc } };
    else this.state = { ...this.state, projects: { ...this.state.projects, [op.doc.id]: op.doc } };
    if (this.api) this.pending.set(opKey(op), op);
    this.saveLocal();
    this.emit();
    this.scheduleFlush();
  }

  /** A work signal from another tool (see signals.ts). Returns the tasks it finished. */
  applySignal(sig: PlanSignal): PlanTask[] {
    const { changed, finished } = applySignal(this.state, sig);
    for (const t of changed) this.putTask(t);
    if (finished.length) for (const fn of this.signalListeners) fn(finished, sig);
    return finished;
  }

  // ── server sync ──
  private online() { return typeof navigator === 'undefined' || navigator.onLine !== false; }
  private scheduleFlush() {
    if (!this.api) return;
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => { void this.flush(); }, this.flushDelay);
  }

  private mergeServer(server: { tasks: PlanTask[]; projects: PlanProject[] }) {
    let tasks = mergeDocs(this.state.tasks, server.tasks ?? []);
    let projects = mergeDocs(this.state.projects, server.projects ?? []);
    // anything still waiting to be sent stays as the person left it
    for (const op of this.pending.values()) {
      if (op.kind === 'task') tasks = { ...tasks, [op.doc.id]: op.doc };
      else projects = { ...projects, [op.doc.id]: op.doc };
    }
    this.state = { tasks, projects };
  }

  async flush(): Promise<void> {
    if (!this.api || this.flushing) return;
    if (!this.pending.size) return;
    if (!this.online()) { this.setStatus('offline'); return; }
    this.flushing = true;
    const batch = [...this.pending.values()].slice(0, 50);
    this.setStatus('saving');
    try {
      const res = await this.api.sync(batch);
      // drop only ops that weren't edited again while the request was in flight
      for (const op of batch) { const cur = this.pending.get(opKey(op)); if (cur && cur.doc.updatedAt === op.doc.updatedAt) this.pending.delete(opKey(op)); }
      this.mergeServer(res);
      this.lastError = null;
      this.saveLocal();
      this.setStatus(this.pending.size ? 'saving' : 'saved');
      this.emit();
    } catch (e: any) {
      this.lastError = e?.message ?? 'Sync failed';
      this.setStatus(this.failureStatus(e));
    } finally {
      this.flushing = false;
      if (this.pending.size && this.status === 'saving') this.scheduleFlush();
    }
  }

  async pull(): Promise<void> {
    if (!this.api || !this.online()) { if (this.api) this.setStatus('offline'); return; }
    try {
      const res = await this.api.state();
      this.mergeServer(res);
      this.saveLocal();
      this.lastError = null;
      this.setStatus(this.pending.size ? 'saving' : 'saved');
      this.emit();
      if (this.pending.size) void this.flush();
    } catch (e: any) {
      this.lastError = e?.message ?? 'Couldn’t load';
      this.setStatus(this.failureStatus(e));
    }
  }

  /** No HTTP answer at all (fetch threw) means the network is down, even when the browser says online. */
  private failureStatus(e: any): PlanSyncStatus { return !this.online() || typeof e?.status !== 'number' ? 'offline' : 'error'; }
  private setStatus(s: PlanSyncStatus) { if (this.status !== s) { this.status = s; this.emit(); } }

  /** Start background sync + listen for work signals. Returns a stop function. */
  start(): () => void {
    const onOnline = () => { void this.pull(); };
    const onOffline = () => this.setStatus(this.api ? 'offline' : 'local-only');
    const onFocus = () => { void this.pull(); };
    const onSignal = (e: Event) => { const d = (e as CustomEvent<PlanSignal>).detail; if (d?.sourceKind && d.sourceId && d.stage) this.applySignal(d); };
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
      window.addEventListener('offline', onOffline);
      window.addEventListener('focus', onFocus);
      window.addEventListener(PLAN_SIGNAL_EVENT, onSignal);
      this.disposers.push(() => {
        window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline);
        window.removeEventListener('focus', onFocus); window.removeEventListener(PLAN_SIGNAL_EVENT, onSignal);
      });
    }
    if (this.api) {
      void this.pull();
      this.pollTimer = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void this.pull(); }, 30_000);
    }
    return () => this.stop();
  }

  stop() {
    for (const d of this.disposers.splice(0)) d();
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; void this.flush(); }
  }
}
