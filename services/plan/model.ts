// Plajah Plan — data model + pure helpers (dates, buckets, merge, sanitizing).
// Spec: docs/plajah-plan.md. Phase 1 = personal Space only; org/department Spaces come in phase 2.
// Shared by the client store (services/plan/store.ts) and the server route (routes/plan.ts).

import { parseSpace, personalSpaceId } from './spaces';

export type PlanStatus = 'next' | 'doing' | 'waiting' | 'done';
export type PlanPriority = 'none' | 'low' | 'high' | 'urgent';
export type PlanColor = 'magenta' | 'cyan' | 'purple' | 'orange' | 'lilac' | 'green';

export const PLAN_STATUSES: PlanStatus[] = ['next', 'doing', 'waiting', 'done'];
export const PLAN_STATUS_LABEL: Record<PlanStatus, string> = { next: 'Up next', doing: 'Doing', waiting: 'Waiting', done: 'Done' };
export const PLAN_PRIORITIES: PlanPriority[] = ['none', 'low', 'high', 'urgent'];
export const PLAN_COLORS: PlanColor[] = ['magenta', 'cyan', 'purple', 'orange', 'lilac', 'green'];

/** Someone named on a task. uid is set when they were picked from Plajah people; typed-only names have none. */
export interface PlanPerson { name: string; uid?: string; photoURL?: string }
export interface PlanCheckItem { id: string; text: string; done: boolean }
/** Where a task came from (a meeting, a Tela doc, a Stage run-of-show…). Phase 1 only fills 'quick-add'. */
export interface PlanSource { kind: string; label: string; url?: string; id?: string }
/** Latest stage the linked work reported ("Sent to printer", "Delivered"). See services/plan/signals.ts. */
export interface PlanProgress { stage: string; label: string; at: number; proofUrl?: string }

/** A real piece of work in another Plajah app that belongs to a project (a Tela script, a Fabula edit, a Chora album). */
export interface PlanLink { app: string; kind: string; id: string; label: string; /** where to open it: a NAVIGATE target + params */ view?: string; params?: Record<string, string>; createdAt: number }

/** One block of a project's brief — the same shape as a Tela Writer block (types.ts TelaBlock), inline HTML limited to strong/em/br/code. */
export interface PlanBriefBlock { id: string; kind: 'h1' | 'h2' | 'p' | 'li'; text: string }

/** Someone a project is shared with (beyond its Space). */
export interface PlanMember { uid: string; name: string; role: 'viewer' | 'editor'; photoURL?: string }

export interface PlanProject {
  id: string;
  ownerUid: string;           // who created it
  spaceId: string;            // 'u_<uid>' personal | 'o:<orgId>' | 'd:<orgId>:<deptId>' (services/plan/spaces.ts)
  /** People it is shared with directly (they may be outside the Space or the org). */
  members: PlanMember[];
  /** Derived from members, for queries. */
  memberUids: string[];
  name: string;
  color: PlanColor;
  dueDate: string | null;     // local 'YYYY-MM-DD'
  archived: boolean;
  order: number;
  /** What started it (a calendar event, a meeting) — `${kind}:${id}` in sourceKey, so it is only set up once. */
  source?: PlanSource | null;
  sourceKey?: string | null;
  /** The work in other apps that belongs to it. */
  links?: PlanLink[];
  /** The project's brief: the Writer blocks of its Tela document (services/plan/telaProject.ts). Kept here so everyone on
   *  the project reads the same brief; the Tela doc is where it is written, printed and exported. */
  brief?: PlanBriefBlock[];
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;          // tombstone so other devices learn about deletes
}

export interface PlanTask {
  id: string;
  ownerUid: string;
  spaceId: string;
  projectId: string | null;
  title: string;
  notes: string;
  status: PlanStatus;
  priority: PlanPriority;
  dueDate: string | null;     // local 'YYYY-MM-DD'
  dueTime: string | null;     // 'HH:MM' 24h
  people: PlanPerson[];
  checklist: PlanCheckItem[];
  source: PlanSource | null;
  /** `${source.kind}:${source.id}` when the task is linked to a specific piece of work (server query key). */
  sourceKey: string | null;
  /** The linked work's latest reported stage. */
  progress: PlanProgress | null;
  /** Stage of the linked work that finishes this task by itself (e.g. 'delivered'). */
  doneWhen: string | null;
  order: number;              // position inside a board column / list (fractional)
  /** Derived from people[].uid: assigned people see the task on their own Today. */
  assigneeUids: string[];
  /** Who cheered the finished task. */
  cheerUids: string[];
  commentCount: number;
  doneAt: number | null;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface PlanState { tasks: Record<string, PlanTask>; projects: Record<string, PlanProject> }
export const emptyPlanState = (): PlanState => ({ tasks: {}, projects: {} });

export type PlanOp = { kind: 'task'; doc: PlanTask } | { kind: 'project'; doc: PlanProject };

export interface PlanComment { id: string; taskId: string; spaceId: string; authorUid: string; authorName: string; authorPhoto?: string; text: string; createdAt: number }

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export function newPlanId(prefix = ''): string {
  let s = '';
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  for (const b of bytes) s += ID_CHARS[b % ID_CHARS.length];
  return prefix + s;
}
export const PLAN_ID_RE = /^[A-Za-z0-9_-]{8,40}$/;

// ── dates (all local-calendar, no time zones stored) ────────────────────────────────────────────────
export const pad2 = (n: number) => String(n).padStart(2, '0');
export const toYmd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
export function fromYmd(s: string): Date { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(d: Date, n: number): Date { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; }
export function daysBetween(fromYmdStr: string, toYmdStr: string): number {
  return Math.round((fromYmd(toYmdStr).getTime() - fromYmd(fromYmdStr).getTime()) / 86_400_000);
}
/** Monday 00:00 of the week containing `now` (the Momentum ring resets then). */
export function weekStart(now: Date): Date { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate()); const back = (d.getDay() + 6) % 7; d.setDate(d.getDate() - back); return d; }

export type PlanBucket = 'overdue' | 'today' | 'week' | 'later' | 'someday';
export const PLAN_BUCKET_LABEL: Record<PlanBucket, string> = {
  overdue: 'Needs a new date', today: 'Today', week: 'This week', later: 'Later', someday: 'Someday',
};
export function bucketFor(task: Pick<PlanTask, 'dueDate'>, today: Date): PlanBucket {
  if (!task.dueDate) return 'someday';
  const diff = daysBetween(toYmd(today), task.dueDate);
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  if (diff < 7) return 'week';
  return 'later';
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${pad2(m)}${ap}` : `${h12}${ap}`;
}
/** "Today", "Tomorrow", "Fri", "Dec 12", "Yesterday", "3 days late" (+ " · 3pm"). */
export function dueLabel(dueDate: string | null, today: Date, dueTime?: string | null): string {
  if (!dueDate) return 'No date';
  const diff = daysBetween(toYmd(today), dueDate);
  let s: string;
  if (diff === 0) s = 'Today';
  else if (diff === 1) s = 'Tomorrow';
  else if (diff === -1) s = 'Yesterday';
  else if (diff < -1) s = `${-diff} days late`;
  else if (diff < 7) s = WEEKDAYS[fromYmd(dueDate).getDay()];
  else { const d = fromYmd(dueDate); s = `${MONTHS[d.getMonth()]} ${d.getDate()}`; if (d.getFullYear() !== today.getFullYear()) s += `, ${d.getFullYear()}`; }
  return dueTime ? `${s} · ${formatTime(dueTime)}` : s;
}

// ── ordering / sorting ───────────────────────────────────────────────────────────────────────────────
const PRIORITY_RANK: Record<PlanPriority, number> = { urgent: 0, high: 1, none: 2, low: 3 };
/** Today-view order: date, then time, then priority, then manual order. */
export function compareTasks(a: PlanTask, b: PlanTask): number {
  const ad = a.dueDate ?? '9999-12-31', bd = b.dueDate ?? '9999-12-31';
  if (ad !== bd) return ad < bd ? -1 : 1;
  const at = a.dueTime ?? '99:99', bt = b.dueTime ?? '99:99';
  if (at !== bt) return at < bt ? -1 : 1;
  const ap = PRIORITY_RANK[a.priority], bp = PRIORITY_RANK[b.priority];
  if (ap !== bp) return ap - bp;
  return a.order - b.order || a.createdAt - b.createdAt;
}
/** Order value that drops an item between two neighbours (either may be missing). */
export function orderBetween(before: number | undefined, after: number | undefined): number {
  if (before === undefined && after === undefined) return Date.now();
  if (before === undefined) return (after as number) - 1024;
  if (after === undefined) return before + 1024;
  return (before + after) / 2;
}

export const liveTasks = (s: PlanState) => Object.values(s.tasks).filter(t => !t.deleted);
export const liveProjects = (s: PlanState) => Object.values(s.projects).filter(p => !p.deleted).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);

/** Things finished since Monday — the Momentum ring. */
export function doneThisWeek(s: PlanState, now: Date): number {
  const since = weekStart(now).getTime();
  return liveTasks(s).filter(t => t.status === 'done' && (t.doneAt ?? 0) >= since).length;
}

// ── merge (last writer wins per document, by updatedAt) ─────────────────────────────────────────────
export function mergeDocs<T extends { updatedAt: number }>(base: Record<string, T>, incoming: Iterable<T & { id: string }> | null | undefined): Record<string, T> {
  const out = { ...base };
  // A malformed server answer merges as nothing rather than crashing every screen that reads the plan.
  if (!incoming || typeof (incoming as any)[Symbol.iterator] !== 'function') return out;
  for (const d of incoming) {
    if (!d || typeof d.id !== 'string') continue;
    const cur = out[d.id];
    if (!cur || (d.updatedAt ?? 0) >= (cur.updatedAt ?? 0)) out[d.id] = d;
  }
  return out;
}

// ── sanitizing (server trusts nothing; client uses the same shape) ──────────────────────────────────
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const ymd = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const hhmm = (v: unknown) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
const num = (v: unknown, dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? v : dflt);
const pick = <T extends string>(v: unknown, list: readonly T[], dflt: T): T => (list.includes(v as T) ? (v as T) : dflt);

const uidList = (v: unknown, max = 50) => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(x)))].slice(0, max) as string[] : []);
/** The Space a doc claims, if it is well-formed; otherwise the owner's personal Space. */
const spaceOf = (raw: any, ownerUid: string) => (parseSpace(raw?.spaceId) ? String(raw.spaceId) : personalSpaceId(ownerUid));

function sanitizeSource(v: any): PlanSource | null {
  return v && typeof v === 'object'
    ? { kind: str(v.kind, 40) || 'other', label: str(v.label, 160), ...(typeof v.id === 'string' && v.id ? { id: str(v.id, 200) } : {}), ...(typeof v.url === 'string' && /^(https:\/\/|\/)/.test(v.url) ? { url: str(v.url, 600) } : {}) }
    : null;
}
const KEYISH = /^[A-Za-z0-9_:.-]{1,200}$/;
function sanitizeLinks(v: unknown, now: number): PlanLink[] {
  if (!Array.isArray(v)) return [];
  const out: PlanLink[] = [];
  for (const l of v.slice(0, 40) as any[]) {
    if (!l || typeof l !== 'object' || !KEYISH.test(String(l.app)) || !KEYISH.test(String(l.kind)) || !KEYISH.test(String(l.id))) continue;
    const params: Record<string, string> = {};
    if (l.params && typeof l.params === 'object') for (const [k, val] of Object.entries(l.params).slice(0, 8)) if (/^[A-Za-z0-9_]{1,40}$/.test(k) && (typeof val === 'string' || typeof val === 'number')) params[k] = String(val).slice(0, 200);
    if (out.some(x => x.app === l.app && x.id === l.id)) continue;
    out.push({ app: String(l.app), kind: String(l.kind), id: String(l.id), label: str(l.label, 160) || String(l.kind), ...(typeof l.view === 'string' && /^[A-Z0-9_]{2,40}$/.test(l.view) ? { view: l.view } : {}), ...(Object.keys(params).length ? { params } : {}), createdAt: num(l.createdAt, now) });
  }
  return out;
}

const BRIEF_KINDS = ['h1', 'h2', 'p', 'li'] as const;
/** Keep only Tela's inline tags (strong/em/br/code), without attributes. */
export function cleanInlineHtml(v: unknown, max = 4000): string {
  return str(v, max * 2)
    .replace(/<(?!\/?(?:strong|em|br|code)\b)[^>]*>/gi, '')
    .replace(/<(\/?)(strong|em|br|code)\b[^>]*>/gi, '<$1$2>')
    .slice(0, max);
}
export function sanitizeBrief(v: unknown): PlanBriefBlock[] {
  if (!Array.isArray(v)) return [];
  // A brief is a page or two; the whole project doc must stay well under Firestore's 1 MB.
  let room = 120_000;
  const out: PlanBriefBlock[] = [];
  for (const b of v.slice(0, 300) as any[]) {
    if (!b || typeof b !== 'object' || room <= 0) continue;
    const text = cleanInlineHtml(b.text).slice(0, room);
    room -= text.length;
    out.push({ id: KEYISH.test(String(b.id)) ? String(b.id) : newPlanId('b'), kind: pick(b.kind, BRIEF_KINDS, 'p'), text });
  }
  return out;
}

export function sanitizeTask(raw: any, ownerUid: string, now = Date.now()): PlanTask | null {
  if (!raw || typeof raw !== 'object' || !PLAN_ID_RE.test(String(raw.id))) return null;
  const status = pick(raw.status, PLAN_STATUSES, 'next');
  const people: PlanPerson[] = (Array.isArray(raw.people) ? raw.people : []).slice(0, 12)
    .map((p: any) => ({ name: str(p?.name, 80).trim(), ...(typeof p?.uid === 'string' && p.uid ? { uid: str(p.uid, 128) } : {}), ...(typeof p?.photoURL === 'string' && /^https:\/\//.test(p.photoURL) ? { photoURL: str(p.photoURL, 600) } : {}) }))
    .filter((p: PlanPerson) => p.name);
  const checklist: PlanCheckItem[] = (Array.isArray(raw.checklist) ? raw.checklist : []).slice(0, 50)
    .map((c: any) => ({ id: PLAN_ID_RE.test(String(c?.id)) ? String(c.id) : newPlanId(), text: str(c?.text, 300), done: c?.done === true }))
    .filter((c: PlanCheckItem) => c.text.trim());
  const src = sanitizeSource(raw.source);
  return {
    id: String(raw.id),
    ownerUid,
    spaceId: spaceOf(raw, ownerUid),
    projectId: raw.projectId && PLAN_ID_RE.test(String(raw.projectId)) ? String(raw.projectId) : null,
    title: str(raw.title, 300).trim() || 'Untitled task',
    notes: str(raw.notes, 10_000),
    status,
    priority: pick(raw.priority, PLAN_PRIORITIES, 'none'),
    dueDate: ymd(raw.dueDate),
    dueTime: hhmm(raw.dueTime),
    people,
    checklist,
    source: src,
    sourceKey: src?.id ? `${src.kind}:${src.id}` : null,
    progress: raw.progress && typeof raw.progress === 'object' && typeof raw.progress.stage === 'string'
      ? { stage: str(raw.progress.stage, 40), label: str(raw.progress.label, 160), at: num(raw.progress.at, now), ...(typeof raw.progress.proofUrl === 'string' && /^(https:\/\/|\/)/.test(raw.progress.proofUrl) ? { proofUrl: str(raw.progress.proofUrl, 600) } : {}) }
      : null,
    doneWhen: typeof raw.doneWhen === 'string' && raw.doneWhen ? str(raw.doneWhen, 40) : null,
    order: num(raw.order, now),
    assigneeUids: uidList(people.map(p => p.uid)),
    cheerUids: uidList(raw.cheerUids, 200),
    commentCount: Math.max(0, Math.floor(num(raw.commentCount, 0))),
    doneAt: status === 'done' ? num(raw.doneAt, now) : null,
    createdAt: num(raw.createdAt, now),
    updatedAt: Math.min(num(raw.updatedAt, now), now + 60_000),   // a skewed clock can't win every future merge
    ...(raw.deleted === true ? { deleted: true } : {}),
  };
}

export function sanitizeProject(raw: any, ownerUid: string, now = Date.now()): PlanProject | null {
  if (!raw || typeof raw !== 'object' || !PLAN_ID_RE.test(String(raw.id))) return null;
  const members: PlanMember[] = (Array.isArray(raw.members) ? raw.members : []).slice(0, 100)
    .filter((m: any) => typeof m?.uid === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(m.uid))
    .map((m: any) => ({ uid: String(m.uid), name: str(m.name, 80).trim() || 'Someone', role: m.role === 'editor' ? 'editor' : 'viewer', ...(typeof m.photoURL === 'string' && /^https:\/\//.test(m.photoURL) ? { photoURL: str(m.photoURL, 600) } : {}) }))
    .filter((m: PlanMember, i: number, all: PlanMember[]) => all.findIndex(x => x.uid === m.uid) === i);
  return {
    id: String(raw.id),
    ownerUid,
    spaceId: spaceOf(raw, ownerUid),
    members,
    memberUids: members.map(m => m.uid),
    name: str(raw.name, 120).trim() || 'Untitled project',
    color: pick(raw.color, PLAN_COLORS, 'magenta'),
    dueDate: ymd(raw.dueDate),
    archived: raw.archived === true,
    order: num(raw.order, now),
    ...(() => { const src = sanitizeSource(raw.source); return src ? { source: src, sourceKey: src.id ? `${src.kind}:${src.id}` : null } : {}; })(),
    ...(Array.isArray(raw.links) && raw.links.length ? { links: sanitizeLinks(raw.links, now) } : {}),
    ...(Array.isArray(raw.brief) && raw.brief.length ? { brief: sanitizeBrief(raw.brief) } : {}),
    createdAt: num(raw.createdAt, now),
    updatedAt: Math.min(num(raw.updatedAt, now), now + 60_000),
    ...(raw.deleted === true ? { deleted: true } : {}),
  };
}

export function blankTask(ownerUid: string, patch: Partial<PlanTask> = {}, now = Date.now()): PlanTask {
  return {
    id: newPlanId('t'), ownerUid, spaceId: personalSpaceId(ownerUid), projectId: null, title: '', notes: '', status: 'next', priority: 'none',
    dueDate: null, dueTime: null, people: [], checklist: [], source: null, sourceKey: null, progress: null, doneWhen: null, order: now,
    assigneeUids: [], cheerUids: [], commentCount: 0, doneAt: null, createdAt: now, updatedAt: now,
    ...patch,
  };
}
export function blankProject(ownerUid: string, patch: Partial<PlanProject> = {}, now = Date.now()): PlanProject {
  return { id: newPlanId('p'), ownerUid, spaceId: personalSpaceId(ownerUid), members: [], memberUids: [], name: '', color: 'magenta', dueDate: null, archived: false, order: now, createdAt: now, updatedAt: now, ...patch };
}
