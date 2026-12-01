// Plajah Plan — client store. Cloud is the source of truth (every signed-in device sees the same plan);
// the local copy is only an offline buffer and a fast first paint:
//   • edits apply at once, are saved to this device, and queue for the server;
//   • the queue flushes when online (debounced), and on reconnect;
//   • the freshest server copy is pulled on open, on focus, on reconnect and every 30 s;
//   • pending local edits win over the server copy until the server has them.
// Signed out ("guest") plans stay on this device only, and the UI says so.

import {
  emptyPlanState, mergeDocs, type PlanComment, type PlanOp, type PlanProject, type PlanState, type PlanTask,
} from './model';
import type { PlanSpace } from './spaces';
import type { PlanPrefs } from './digest';
import { applySignal, PLAN_SIGNAL_EVENT, type PlanSignal } from './signals';

export interface PlanServerState { tasks: PlanTask[]; projects: PlanProject[]; spaces?: PlanSpace[] }
export interface PlanApi {
  state(): Promise<PlanServerState>;
  sync(ops: PlanOp[]): Promise<PlanServerState>;
  comments?(taskId: string): Promise<{ comments: PlanComment[] }>;
  addComment?(taskId: string, text: string): Promise<{ comment: PlanComment }>;
  deleteComment?(commentId: string): Promise<unknown>;
  cheer?(taskId: string): Promise<{ cheerUids: string[] }>;
  getPrefs?(timeZone: string): Promise<{ prefs: PlanPrefs }>;
  setPrefs?(prefs: Partial<PlanPrefs>): Promise<{ prefs: PlanPrefs }>;
  signal?(sig: PlanSignal): Promise<unknown>;
  work?(kind: string, id: string): Promise<{ stage: string | null; label: string | null; at: number | null; proofUrl?: string; tasks: PlanTask[] }>;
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
    const j = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(j?.error ?? `HTTP ${r.status}`), { status: r.status });
    // A 200 that isn't JSON (a web page from a server without the Plan routes) is not an empty plan.
    if (!j || typeof j !== 'object') throw Object.assign(new Error('Plan is not available on this server.'), { status: 503 });
    return j as T;
  }
  return {
    state: () => call('GET', '/state'),
    sync: ops => call('POST', '/sync', { ops }),
    comments: id => call('GET', `/tasks/${encodeURIComponent(id)}/comments`),
    addComment: (id, text) => call('POST', `/tasks/${encodeURIComponent(id)}/comments`, { text }),
    deleteComment: id => call('DELETE', `/comments/${encodeURIComponent(id)}`),
    cheer: id => call('POST', `/tasks/${encodeURIComponent(id)}/cheer`, {}),
    getPrefs: tz => call('GET', `/prefs?tz=${encodeURIComponent(tz)}`),
    setPrefs: prefs => call('POST', '/prefs', { prefs }),
    signal: sig => call('POST', '/signal', sig),
    work: (kind, id) => call('GET', `/work/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`),
  };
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
  /** Spaces this person can plan in (personal first). Signed out: just the personal one. */
  spaces: PlanSpace[];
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
    this.spaces = [{ id: `u_${uid}`, kind: 'personal', name: 'My plan' }];
    this.loadLocal();
  }
  private readonly flushDelay: number;

  // ── subscription ──
  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  onSignalFinished(fn: (finished: PlanTask[], sig: PlanSignal) => void): () => void { this.signalListeners.add(fn); return () => this.signalListeners.delete(fn); }
  private emit() { for (const fn of this.listeners) fn(); }
  get pendingCount() { return this.pending.size; }

  // ── local buffer ──
  /** Newest version of each doc this store has held (kept after a doc is dropped, so an old local copy can't bring it back). */
  private seen = new Map<string, number>();
  private noteSeen() {
    for (const t of Object.values(this.state.tasks)) this.seen.set(`task:${t.id}`, Math.max(this.seen.get(`task:${t.id}`) ?? 0, t.updatedAt ?? 0));
    for (const p of Object.values(this.state.projects)) this.seen.set(`project:${p.id}`, Math.max(this.seen.get(`project:${p.id}`) ?? 0, p.updatedAt ?? 0));
  }
  private loadLocal() {
    try {
      const raw = this.kv.getItem(this.key);
      if (!raw) return;
      const j = JSON.parse(raw);
      this.state = { tasks: j.tasks ?? {}, projects: j.projects ?? {} };
      if (Array.isArray(j.spaces) && j.spaces.length) this.spaces = j.spaces;
      for (const op of (j.pending ?? []) as PlanOp[]) this.pending.set(opKey(op), op);
      this.noteSeen();
    } catch { /* corrupt cache: start clean, the server copy fills in */ }
  }
  /**
   * Take in what another store for this person saved on this device since (e.g. Plan was open while this one sat idle).
   * Only versions newer than any this store has held come in — with their unsent edits — so edits this store already
   * sent, or docs it dropped, never come back. Call before using a store that may have gone stale.
   */
  reloadLocal(): boolean {
    let raw: string | null = null;
    try { raw = this.kv.getItem(this.key); } catch { return false; }
    if (!raw) return false;
    let j: any; try { j = JSON.parse(raw); } catch { return false; }
    this.noteSeen();
    const bar = (kind: string, id: string) => this.seen.get(`${kind}:${id}`) ?? 0;
    let changed = false;
    const merge = <T extends { id: string; updatedAt: number }>(kind: string, mine: Record<string, T>, theirs: Record<string, T> | undefined) => {
      let out = mine;
      for (const [id, d] of Object.entries(theirs ?? {})) {
        if (!d || (d.updatedAt ?? 0) <= bar(kind, id)) continue;
        if (out === mine) out = { ...mine };
        out[id] = d; changed = true;
      }
      return out;
    };
    const tasks = merge('task', this.state.tasks, j.tasks), projects = merge('project', this.state.projects, j.projects);
    for (const op of (j.pending ?? []) as PlanOp[]) {
      if (!this.api || (op.doc.updatedAt ?? 0) <= bar(op.kind, op.doc.id)) continue;
      this.pending.set(opKey(op), op); changed = true;
    }
    if (!changed) return false;
    this.state = { tasks, projects };
    this.noteSeen();
    this.emit();
    if (this.pending.size) this.scheduleFlush();
    return true;
  }
  private saveLocal() {
    this.reloadLocal();   // two stores can share this device's copy (Plan + Tela's quiet one): never overwrite newer docs
    this.noteSeen();
    try { this.kv.setItem(this.key, JSON.stringify({ tasks: this.state.tasks, projects: this.state.projects, spaces: this.spaces, pending: [...this.pending.values()] })); }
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

  // ── digest + alert settings (server-side, so they follow the person to every device) ──
  async prefs(): Promise<PlanPrefs | null> {
    if (!this.api?.getPrefs) return null;
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Detroit'; } catch { return 'America/Detroit'; } })();
    return (await this.api.getPrefs(tz)).prefs;
  }
  async savePrefs(p: Partial<PlanPrefs>): Promise<PlanPrefs | null> {
    if (!this.api?.setPrefs) return null;
    return (await this.api.setPrefs(p)).prefs;
  }

  // ── comments + cheers (need a connection; the server owns these counts) ──
  async comments(taskId: string): Promise<PlanComment[]> {
    if (!this.api?.comments) return [];
    return (await this.api.comments(taskId)).comments;
  }
  async addComment(taskId: string, text: string): Promise<PlanComment> {
    if (!this.api?.addComment) throw new Error('Sign in to comment.');
    const { comment } = await this.api.addComment(taskId, text);
    const t = this.state.tasks[taskId];
    if (t) this.state = { ...this.state, tasks: { ...this.state.tasks, [taskId]: { ...t, commentCount: (t.commentCount || 0) + 1 } } };
    this.emit();
    return comment;
  }
  async deleteComment(taskId: string, commentId: string): Promise<void> {
    if (!this.api?.deleteComment) return;
    await this.api.deleteComment(commentId);
    const t = this.state.tasks[taskId];
    if (t) this.state = { ...this.state, tasks: { ...this.state.tasks, [taskId]: { ...t, commentCount: Math.max(0, (t.commentCount || 0) - 1) } } };
    this.emit();
  }
  async cheer(taskId: string): Promise<string[]> {
    const t = this.state.tasks[taskId];
    const mine = t?.cheerUids?.includes(this.uid);
    const optimistic = t ? (mine ? t.cheerUids.filter(x => x !== this.uid) : [...(t.cheerUids || []), this.uid]) : [];
    if (t) { this.state = { ...this.state, tasks: { ...this.state.tasks, [taskId]: { ...t, cheerUids: optimistic } } }; this.emit(); }
    if (!this.api?.cheer) return optimistic;
    try {
      const { cheerUids } = await this.api.cheer(taskId);
      const now = this.state.tasks[taskId];
      if (now) { this.state = { ...this.state, tasks: { ...this.state.tasks, [taskId]: { ...now, cheerUids } } }; this.emit(); }
      return cheerUids;
    } catch (e) {
      if (t) { this.state = { ...this.state, tasks: { ...this.state.tasks, [taskId]: t } }; this.emit(); }
      throw e;
    }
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

  /** `answered`: ops the server just ruled on — its copy wins for those, even if the local one is newer. */
  private mergeServer(server: PlanServerState, answered: Set<string> = new Set()) {
    if (Array.isArray(server.spaces) && server.spaces.length) this.spaces = server.spaces;
    // The server sends everything this person can see. Shared docs that stopped coming (access removed)
    // are dropped; personal ones stay (they are this person's own and may just be unsynced).
    const seenT = new Set((server.tasks ?? []).map(t => t.id)), seenP = new Set((server.projects ?? []).map(p => p.id));
    const own = `u_${this.uid}`;
    const keepT = Object.fromEntries(Object.entries(this.state.tasks).filter(([id, t]) => seenT.has(id) || t.spaceId === own || this.pending.has(`task:${id}`)));
    const keepP = Object.fromEntries(Object.entries(this.state.projects).filter(([id, p]) => seenP.has(id) || p.spaceId === own || this.pending.has(`project:${id}`)));
    let tasks = mergeDocs(keepT, server.tasks ?? []);
    let projects = mergeDocs(keepP, server.projects ?? []);
    for (const t of server.tasks ?? []) if (answered.has(`task:${t.id}`)) tasks[t.id] = t;
    for (const p of server.projects ?? []) if (answered.has(`project:${p.id}`)) projects[p.id] = p;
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
      const answered = new Set<string>();
      for (const op of batch) { const cur = this.pending.get(opKey(op)); if (cur && cur.doc.updatedAt === op.doc.updatedAt) { this.pending.delete(opKey(op)); answered.add(opKey(op)); } }
      this.mergeServer(res, answered);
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
