// Plajah Plan — personal planner (phase 1). Spec: docs/plajah-plan.md.
// Today · List · Board over one set of tasks, a project rail, one-line quick add with @/# cards,
// the finish moment (check, chime, burst), swipe to finish/snooze on touch, and a task drawer.
// Saves to the cloud through /api/plan; works offline and catches up when back online.
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, Menu, Plus, Sun, ListChecks, Columns3, Settings2 } from 'lucide-react';
import './plan.css';
import {
  addDays, blankProject, blankTask, bucketFor, compareTasks, doneThisWeek, dueLabel, liveProjects, liveTasks, orderBetween,
  PLAN_BUCKET_LABEL, PLAN_COLORS, PLAN_STATUSES, PLAN_STATUS_LABEL, toYmd,
  type PlanBucket, type PlanPerson, type PlanProject, type PlanStatus, type PlanTask,
} from '../../services/plan/model';
import type { ParsedQuickAdd } from '../../services/plan/quickAdd';
import { PlanStore, type PlanSyncStatus } from '../../services/plan/store';
import { burst, chime, pickCheer } from './celebrate';
import { QuickAdd } from './QuickAdd';
import { TaskDrawer } from './TaskDrawer';
import { PersonAvatar } from './PersonAvatar';

type View = 'today' | 'list' | 'board';
export interface PlanWorkspaceProps {
  store: PlanStore;
  /** First name for the greeting. */
  firstName?: string | null;
  searchPeople?: (q: string) => Promise<PlanPerson[]>;
  onBack?: () => void;
}

const CHECK = <svg viewBox="0 0 16 16" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8.5l3.2 3L13 4.5" /></svg>;
const SYNC_TEXT: Record<PlanSyncStatus, string> = {
  saved: 'Saved', saving: 'Saving…', offline: 'Offline · saved on this device', error: 'Not synced yet', 'local-only': 'On this device only',
};

interface Prefs { sound: boolean; party: boolean }
function loadPrefs(): Prefs { try { return { sound: true, party: true, ...JSON.parse(localStorage.getItem('pjplan:prefs') || '{}') }; } catch { return { sound: true, party: true }; } }

function usePlanState(store: PlanStore) {
  const sub = useCallback((fn: () => void) => store.subscribe(fn), [store]);
  const state = useSyncExternalStore(sub, () => store.state);
  const status = useSyncExternalStore(sub, () => store.status);
  return { state, status };
}

export default function PlanWorkspace({ store, firstName, searchPeople, onBack }: PlanWorkspaceProps) {
  const { state, status } = usePlanState(store);
  const [view, setView] = useState<View>(() => (sessionStorage.getItem('pjplan:view') as View) || 'today');
  const [scope, setScope] = useState<string | null>(null);          // project id or null = everything
  const [openId, setOpenId] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Record<string, 'done' | 'gone'>>({});
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [railOpen, setRailOpen] = useState(false);
  const [newProj, setNewProj] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const today = new Date();

  useEffect(() => store.start(), [store]);
  useEffect(() => { try { sessionStorage.setItem('pjplan:view', view); } catch { /* ignore */ } }, [view]);
  useEffect(() => { try { localStorage.setItem('pjplan:prefs', JSON.stringify(prefs)); } catch { /* ignore */ } }, [prefs]);

  const showToast = useCallback((msg: string, undo?: () => void) => {
    setToast({ msg, undo });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), undo ? 5000 : 2800);
  }, []);

  // work signals that finish tasks while Plan is open
  useEffect(() => store.onSignalFinished((done, sig) => {
    if (prefs.sound) chime('small');
    showToast(`${sig.label}: “${done[0].title}” finished itself.`);
  }), [store, prefs.sound, showToast]);

  const tasks = useMemo(() => liveTasks(state), [state]);
  const projects = useMemo(() => liveProjects(state).filter(p => !p.archived), [state]);
  const projById = useMemo(() => Object.fromEntries(projects.map(p => [p.id, p])), [projects]);
  const scoped = useMemo(() => (scope ? tasks.filter(t => t.projectId === scope) : tasks), [tasks, scope]);
  const scopeProject = scope ? projById[scope] ?? null : null;
  useEffect(() => { if (scope && !projById[scope]) setScope(null); }, [scope, projById]);

  const recentPeople = useMemo(() => {
    const m = new Map<string, PlanPerson>();
    for (const t of [...tasks].sort((a, b) => b.updatedAt - a.updatedAt)) for (const p of t.people) { const k = p.uid || p.name.toLowerCase(); if (!m.has(k)) m.set(k, p); }
    return [...m.values()].slice(0, 30);
  }, [tasks]);

  const momentum = doneThisWeek(state, today);
  const open = scoped.filter(t => t.status !== 'done');
  const counts = { overdue: open.filter(t => bucketFor(t, today) === 'overdue').length, today: open.filter(t => bucketFor(t, today) === 'today').length };

  // ── actions ──
  const colorFor = (t: PlanTask) => (t.projectId && projById[t.projectId]?.color) || 'none';
  function cssColor(t: PlanTask): string {
    const probe = document.querySelector(`[data-task="${t.id}"]`) as HTMLElement | null;
    return probe ? getComputedStyle(probe).getPropertyValue('--pc').trim() : '';
  }

  function addFromQuick(p: ParsedQuickAdd) {
    const uid = store.uid;
    let projectId = p.projectId;
    if (!projectId && p.projectName) {
      const proj = blankProject(uid, { name: p.projectName, color: PLAN_COLORS[projects.length % PLAN_COLORS.length], order: Date.now() });
      store.putProject(proj);
      projectId = proj.id;
    }
    const t = blankTask(uid, {
      title: p.title, dueDate: p.dueDate ?? (view === 'today' && !scope ? toYmd(today) : null), dueTime: p.dueTime, people: p.people, priority: p.priority,
      projectId, source: { kind: 'quick-add', label: 'Quick add' }, order: Date.now(),
    });
    store.putTask(t);
    if (prefs.sound) chime('small');
    const where = projectId ? (projById[projectId]?.name ?? p.projectName) : null;
    showToast(where ? `Added to ${where}.` : t.dueDate === toYmd(today) ? 'Added to today.' : 'Added to your plan.');
  }

  function finish(t: PlanTask, origin?: HTMLElement | null) {
    if (t.status === 'done') return;
    const before = { status: t.status, doneAt: t.doneAt };
    const projOpen = t.projectId ? tasks.filter(x => x.projectId === t.projectId && x.status !== 'done') : [];
    const projTotal = t.projectId ? tasks.filter(x => x.projectId === t.projectId).length : 0;
    setLeaving(l => ({ ...l, [t.id]: 'done' }));
    store.updateTask(t.id, { status: 'done', doneAt: Date.now() });
    const el = origin ?? (document.querySelector(`[data-task="${t.id}"] .pl-check`) as HTMLElement | null);
    if (el && prefs.party) { const r = el.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 14, cssColor(t)); }
    setTimeout(() => setLeaving(l => ({ ...l, [t.id]: 'gone' })), 520);
    setTimeout(() => setLeaving(l => { const { [t.id]: _, ...rest } = l; return rest; }), 950);
    const lastOfProject = t.projectId && projOpen.length === 1 && projTotal >= 2;
    if (lastOfProject) {
      setTimeout(() => {
        if (prefs.sound) chime('big');
        if (prefs.party) burst(window.innerWidth / 2, window.innerHeight / 3, 46);
        showToast(`${projById[t.projectId!]?.name ?? 'Project'}: everything’s done 🎉`);
      }, 420);
    } else {
      if (prefs.sound) chime('small');
      showToast(`Done. ${pickCheer()}`, () => store.updateTask(t.id, before));
    }
  }

  function snooze(t: PlanTask) {
    const prev = { dueDate: t.dueDate };
    store.updateTask(t.id, { dueDate: toYmd(addDays(today, 1)) });
    showToast('Moved to tomorrow.', () => store.updateTask(t.id, prev));
  }

  function createProject() {
    const name = newProj.trim();
    if (!name) return;
    const p = blankProject(store.uid, { name, color: PLAN_COLORS[projects.length % PLAN_COLORS.length], order: Date.now() });
    store.putProject(p);
    setNewProj('');
    setScope(p.id);
  }

  const openTask = openId ? state.tasks[openId] : null;
  const greet = today.getHours() < 12 ? 'Good morning' : today.getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className={`pjplan`}>
      <div className={`pl-shell${railOpen ? ' rail-open' : ''}`}>
        <aside className="pl-rail" aria-label="Plan navigation">
          <div className="pl-brand">
            {onBack && <button type="button" className="pl-iconbtn" aria-label="Back" onClick={onBack}><ArrowLeft size={16} /></button>}
            <span className="pl-mark">{CHECK}</span>Plan
          </div>
          <nav className="pl-nav">
            <p className="pl-eyebrow" style={{ padding: '0 12px 6px' }}>My plan</p>
            <button type="button" className="pl-nav-item" aria-current={!scope} onClick={() => { setScope(null); setRailOpen(false); }}>
              <Sun size={16} /> Everything <span className="pl-count">{tasks.filter(t => t.status !== 'done').length}</span>
            </button>
          </nav>
          <nav className="pl-nav">
            <p className="pl-eyebrow" style={{ padding: '0 12px 6px' }}>Projects</p>
            {projects.map(p => (
              <button type="button" key={p.id} className={`pl-nav-item pc-${p.color}`} aria-current={scope === p.id} onClick={() => { setScope(p.id); setRailOpen(false); }}>
                <span className="pl-dot" /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                <span className="pl-count">{tasks.filter(t => t.projectId === p.id && t.status !== 'done').length}</span>
              </button>
            ))}
            <form className="pl-newproj" onSubmit={e => { e.preventDefault(); createProject(); }}>
              <input id="plan-new-project" placeholder="New project" value={newProj} onChange={e => setNewProj(e.target.value)} aria-label="New project name" />
              <button type="submit" className="pl-iconbtn" aria-label="Create project"><Plus size={15} /></button>
            </form>
          </nav>
          <div style={{ marginTop: 'auto' }}>
            <p className="pl-eyebrow" style={{ padding: '0 8px 8px' }}><Settings2 size={11} style={{ verticalAlign: -1 }} /> Feel</p>
            <div className="pl-settings">
              <label><input type="checkbox" id="plan-pref-sound" checked={prefs.sound} onChange={e => setPrefs(p => ({ ...p, sound: e.target.checked }))} /> Sounds</label>
              <label><input type="checkbox" id="plan-pref-party" checked={prefs.party} onChange={e => setPrefs(p => ({ ...p, party: e.target.checked }))} /> Celebrations</label>
            </div>
          </div>
        </aside>

        <main className="pl-main">
          <div className="pl-top">
            <button type="button" className="pl-iconbtn pl-menu-btn" aria-label="Projects" onClick={() => setRailOpen(o => !o)}><Menu size={16} /></button>
            {scopeProject ? <h1 className={`pc-${scopeProject.color}`}><span className="pl-dot" style={{ display: 'inline-block', marginRight: 10, verticalAlign: 4 }} />{scopeProject.name}</h1> : <h1>Plan</h1>}
            <span className={`pl-sync ${status}`} title={store.lastError ?? undefined}><i />{SYNC_TEXT[status]}</span>
            <div className="pl-tabs" role="tablist" aria-label="View">
              {([['today', 'Today', Sun], ['list', 'List', ListChecks], ['board', 'Board', Columns3]] as const).map(([k, l, Icon]) => (
                <button type="button" key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}><Icon size={13} style={{ verticalAlign: -2, marginRight: 6 }} />{l}</button>
              ))}
            </div>
          </div>

          {status === 'local-only' && (
            <div className="pl-banner">You’re signed out, so this plan is saved on this device only. Sign in to keep it on all your devices.</div>
          )}

          {view === 'today' && (
            <div className="pl-hero pl-glass">
              <div>
                <p className="pl-eyebrow">{scopeProject ? 'Project' : 'Today'}</p>
                <h2 style={{ margin: '4px 0 0', font: '700 clamp(22px,2.8vw,28px)/1.2 var(--pl-display)', letterSpacing: '-.015em' }}>
                  {scopeProject ? scopeProject.name : `${greet}${firstName ? `, ${firstName}` : ''}.`}
                </h2>
                <p>{briefLine(open, counts)}</p>
              </div>
              <div className="pl-ring-wrap">
                <svg className="pl-ring" viewBox="0 0 100 100" role="img" aria-label={`${momentum} finished this week`}>
                  <defs><linearGradient id="pl-warm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6B0099" /><stop offset=".55" stopColor="#D40055" /><stop offset="1" stopColor="#FF8C00" /></linearGradient></defs>
                  <circle className="track" cx="50" cy="50" r="40" />
                  <circle className="fill" cx="50" cy="50" r="40" transform="rotate(-90 50 50)" stroke="url(#pl-warm)" strokeDasharray="251.3" strokeDashoffset={251.3 * (1 - Math.min(momentum / 15, 1))} />
                  <text x="50" y="59" textAnchor="middle">{momentum}</text>
                </svg>
                <div className="pl-ring-cap">This week</div>
              </div>
            </div>
          )}

          <QuickAdd projects={projects} recentPeople={recentPeople} searchPeople={searchPeople} defaultProject={scopeProject} onAdd={addFromQuick} autoFocus={false} />

          {view === 'today' && (
            <TodayView tasks={scoped} leaving={leaving} today={today} projById={projById} colorFor={colorFor}
              onOpen={setOpenId} onFinish={finish} onSnooze={snooze}
              onMoveAllToToday={ids => { for (const id of ids) store.updateTask(id, { dueDate: toYmd(today) }); showToast(`Moved ${ids.length} to today.`); }} />
          )}
          {view === 'list' && <ListView tasks={scoped} today={today} projById={projById} colorFor={colorFor} onOpen={setOpenId} onFinish={finish} onReopen={t => store.updateTask(t.id, { status: 'next', doneAt: null })} />}
          {view === 'board' && (
            <BoardView tasks={scoped} today={today} projById={projById} colorFor={colorFor} onOpen={setOpenId}
              onMove={(t, status, order) => {
                if (status === 'done' && t.status !== 'done') { store.updateTask(t.id, { order }); finish({ ...t, order }); return; }
                store.updateTask(t.id, { status, order, ...(status !== 'done' ? { doneAt: null } : {}) });
              }} />
          )}
        </main>
      </div>

      {openTask && !openTask.deleted && (
        <TaskDrawer task={openTask} projects={projects}
          onChange={patch => store.updateTask(openTask.id, patch)}
          onFinish={() => finish(openTask)}
          onDelete={() => { const id = openTask.id; store.deleteTask(id); setOpenId(null); showToast('Task deleted.', () => store.updateTask(id, { deleted: false })); }}
          onClose={() => setOpenId(null)} />
      )}

      <div className={`pl-toast${toast ? ' show' : ''}`} role="status" aria-live="polite">
        <span>{toast?.msg}</span>
        {toast?.undo && <button type="button" onClick={() => { toast.undo!(); setToast(null); }}>Undo</button>}
      </div>
    </div>
  );
}

function briefLine(open: PlanTask[], c: { overdue: number; today: number }): React.ReactNode {
  if (!open.length) return 'Nothing open. Add something below, or enjoy the quiet.';
  const parts: React.ReactNode[] = [];
  parts.push(<React.Fragment key="t">You have <b>{c.today} thing{c.today === 1 ? '' : 's'} today</b></React.Fragment>);
  if (c.overdue) parts.push(<React.Fragment key="o"> and <b>{c.overdue}</b> that need{c.overdue === 1 ? 's' : ''} a new date</React.Fragment>);
  const waiting = open.filter(t => t.status === 'waiting').length;
  return <>{parts}.{waiting ? <> {waiting} waiting on someone else.</> : null}</>;
}

// ── rows ──────────────────────────────────────────────────────────────────────────────────────────────
interface RowCommon { projById: Record<string, PlanProject>; colorFor: (t: PlanTask) => string; today: Date; onOpen: (id: string) => void }

function TaskMeta({ t, projById, today }: { t: PlanTask; projById: Record<string, PlanProject>; today: Date }) {
  const p = t.projectId ? projById[t.projectId] : null;
  const late = t.status !== 'done' && t.dueDate && bucketFor(t, today) === 'overdue';
  const done = t.checklist.filter(i => i.done).length;
  return (
    <div className="pl-meta">
      {p && <span className="pl-proj">{p.name}</span>}
      {t.dueDate && <span className={`pl-due${late ? ' late' : ''}`}>{dueLabel(t.dueDate, today, t.dueTime)}</span>}
      {t.priority === 'urgent' && <span className="pl-pill hot">Urgent</span>}
      {t.priority === 'high' && <span className="pl-pill high">High</span>}
      {t.status === 'waiting' && <span className="pl-pill">Waiting</span>}
      {t.status === 'doing' && <span className="pl-pill">Doing</span>}
      {t.checklist.length > 0 && <span className="pl-pill">{done}/{t.checklist.length}</span>}
      {t.progress && <span className="pl-pill ok">{t.progress.label}</span>}
      {t.source && t.source.kind !== 'quick-add' && !t.progress && <span className="pl-pill">{t.source.label}</span>}
    </div>
  );
}

function TaskRow({ t, leaving, onFinish, onSnooze, ...c }: RowCommon & { t: PlanTask; leaving?: 'done' | 'gone'; onFinish: (t: PlanTask, el?: HTMLElement | null) => void; onSnooze: (t: PlanTask) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; id: number; dx: number; active: boolean } | null>(null);
  const [dx, setDx] = useState(0);
  const isDone = t.status === 'done' || !!leaving;

  // Swipe right to finish, left to move to tomorrow (touch and pen; mouse uses the buttons).
  const down = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || (e.target as HTMLElement).closest('button')) return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0, active: false };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || d.id !== e.pointerId) return;
    const mx = e.clientX - d.x, my = e.clientY - d.y;
    if (!d.active) { if (Math.abs(mx) > 12 && Math.abs(mx) > Math.abs(my) * 1.4) { d.active = true; ref.current?.setPointerCapture(e.pointerId); } else if (Math.abs(my) > 12) { drag.current = null; return; } else return; }
    d.dx = mx; setDx(mx);
  };
  const up = () => {
    const d = drag.current; drag.current = null;
    if (!d?.active) return;
    setDx(0);
    if (d.dx > 90) onFinish(t, ref.current?.querySelector('.pl-check') as HTMLElement);
    else if (d.dx < -90) onSnooze(t);
  };

  return (
    <div ref={ref} data-task={t.id} className={`pl-task pl-glass pc-${c.colorFor(t)}${isDone ? ' done' : ''}${leaving === 'gone' ? ' leaving' : ''}${dx ? ' dragging' : ''}`}
      style={dx ? { transform: `translateX(${dx}px)` } : undefined}
      onClick={e => { if (!(e.target as HTMLElement).closest('button')) c.onOpen(t.id); }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setDx(0); }}>
      {dx !== 0 && <div className="pl-swipe-hint" style={{ opacity: Math.min(Math.abs(dx) / 90, 1), justifyContent: dx > 0 ? 'flex-start' : 'flex-end', color: dx > 0 ? 'var(--pl-ok)' : 'var(--pl-orange)' }}>{dx > 0 ? 'Done' : 'Tomorrow'}</div>}
      <button type="button" className="pl-check" aria-label={`Finish ${t.title}`} onClick={e => onFinish(t, e.currentTarget)}>{CHECK}</button>
      <div style={{ minWidth: 0 }}>
        <div className="pl-title">{t.title}</div>
        <TaskMeta t={t} projById={c.projById} today={c.today} />
      </div>
      <div className="pl-row-actions">
        {bucketFor(t, c.today) === 'overdue' && !isDone && <button type="button" className="pl-ghost" onClick={() => onSnooze(t)}>Tomorrow</button>}
        {t.people.length > 0 && <span className="pl-people">{t.people.slice(0, 3).map(p => <PersonAvatar key={p.uid || p.name} person={p} />)}</span>}
      </div>
    </div>
  );
}

// ── Today ─────────────────────────────────────────────────────────────────────────────────────────────
function TodayView({ tasks, leaving, onFinish, onSnooze, onMoveAllToToday, ...c }: RowCommon & {
  tasks: PlanTask[]; leaving: Record<string, 'done' | 'gone'>;
  onFinish: (t: PlanTask, el?: HTMLElement | null) => void; onSnooze: (t: PlanTask) => void; onMoveAllToToday: (ids: string[]) => void;
}) {
  const visible = tasks.filter(t => t.status !== 'done' || leaving[t.id]).sort(compareTasks);
  if (!visible.length) {
    return (
      <div className="pl-empty pl-glass">
        <p className="pl-eyebrow">All clear</p>
        <h2>Nothing on your plate.</h2>
        <p>Type a task above. Try “Call the venue tomorrow at 10am !high”.</p>
      </div>
    );
  }
  const order: PlanBucket[] = ['overdue', 'today', 'week', 'later', 'someday'];
  return (
    <>
      {order.map(b => {
        const items = visible.filter(t => bucketFor(t, c.today) === b);
        if (!items.length) return null;
        return (
          <section key={b} className={`pl-group ${b}`} aria-label={PLAN_BUCKET_LABEL[b]}>
            <div className="pl-group-h">
              <p className="pl-eyebrow">{PLAN_BUCKET_LABEL[b]}</p><span className="n">{items.length}</span>
              {b === 'overdue' && items.length > 1 && <button type="button" className="pl-ghost act" onClick={() => onMoveAllToToday(items.map(i => i.id))}>Move all to today</button>}
            </div>
            <div className="pl-list">
              {items.map(t => <TaskRow key={t.id} t={t} leaving={leaving[t.id]} onFinish={onFinish} onSnooze={onSnooze} {...c} />)}
            </div>
          </section>
        );
      })}
    </>
  );
}

// ── List ──────────────────────────────────────────────────────────────────────────────────────────────
type SortKey = 'due' | 'title' | 'project' | 'status';
function ListView({ tasks, onFinish, onReopen, ...c }: RowCommon & { tasks: PlanTask[]; onFinish: (t: PlanTask, el?: HTMLElement | null) => void; onReopen: (t: PlanTask) => void }) {
  const [showDone, setShowDone] = useState(false);
  const [sort, setSort] = useState<SortKey>('due');
  const rows = tasks.filter(t => showDone || t.status !== 'done').sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title);
    if (sort === 'project') return (c.projById[a.projectId ?? '']?.name ?? '~').localeCompare(c.projById[b.projectId ?? '']?.name ?? '~') || compareTasks(a, b);
    if (sort === 'status') return PLAN_STATUSES.indexOf(a.status) - PLAN_STATUSES.indexOf(b.status) || compareTasks(a, b);
    return compareTasks(a, b);
  });
  const th = (k: SortKey, l: string) => <th onClick={() => setSort(k)} aria-sort={sort === k ? 'ascending' : 'none'}>{l}{sort === k ? ' ↓' : ''}</th>;
  return (
    <>
      <div className="pl-tools">
        <label><input type="checkbox" id="plan-show-done" checked={showDone} onChange={e => setShowDone(e.target.checked)} /> Show finished</label>
        <span className="pl-hint" style={{ marginLeft: 'auto' }}>{rows.length} task{rows.length === 1 ? '' : 's'}</span>
      </div>
      {rows.length === 0 ? (
        <div className="pl-empty pl-glass"><h2>No tasks here yet.</h2><p>Add one above.</p></div>
      ) : (
        <div className="pl-table-wrap pl-glass">
          <table className="pl-table">
            <thead><tr><th className="c-check" />{th('title', 'Task')}{th('project', 'Project')}{th('due', 'Due')}{th('status', 'Status')}<th>People</th></tr></thead>
            <tbody>
              {rows.map(t => (
                <tr key={t.id} data-task={t.id} className={`pc-${c.colorFor(t)}`} onClick={e => { if (!(e.target as HTMLElement).closest('button')) c.onOpen(t.id); }}>
                  <td className="c-check"><button type="button" className={`pl-check${t.status === 'done' ? ' on' : ''}`} aria-label={t.status === 'done' ? `Reopen ${t.title}` : `Finish ${t.title}`} onClick={e => (t.status === 'done' ? onReopen(t) : onFinish(t, e.currentTarget))}>{CHECK}</button></td>
                  <td style={{ fontWeight: 600, textDecoration: t.status === 'done' ? 'line-through' : undefined, color: t.status === 'done' ? 'var(--pl-sub)' : undefined }}>{t.title}</td>
                  <td>{t.projectId && c.projById[t.projectId] ? <span className="pl-proj">{c.projById[t.projectId].name}</span> : <span className="pl-hint">—</span>}</td>
                  <td><span className={`pl-due${t.status !== 'done' && bucketFor(t, c.today) === 'overdue' ? ' late' : ''}`}>{t.dueDate ? dueLabel(t.dueDate, c.today, t.dueTime) : '—'}</span></td>
                  <td><span className="pl-pill">{PLAN_STATUS_LABEL[t.status]}</span></td>
                  <td><span className="pl-people">{t.people.slice(0, 3).map(p => <PersonAvatar key={p.uid || p.name} person={p} size={24} />)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ── Board ─────────────────────────────────────────────────────────────────────────────────────────────
function BoardView({ tasks, onMove, ...c }: RowCommon & { tasks: PlanTask[]; onMove: (t: PlanTask, status: PlanStatus, order: number) => void }) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ status: PlanStatus; index: number } | null>(null);
  const weekAgo = Date.now() - 7 * 86_400_000;
  const cols = PLAN_STATUSES.map(s => ({
    s, items: tasks.filter(t => t.status === s && (s !== 'done' || (t.doneAt ?? 0) > weekAgo)).sort((a, b) => a.order - b.order || compareTasks(a, b)),
  }));

  function indexAt(col: HTMLElement, y: number): number {
    const cards = [...col.querySelectorAll<HTMLElement>('.pl-bcard:not(.dragging)')];
    const i = cards.findIndex(el => { const r = el.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return i < 0 ? cards.length : i;
  }
  function drop(status: PlanStatus, index: number) {
    const t = tasks.find(x => x.id === dragId); setDragId(null); setOver(null);
    if (!t) return;
    const items = cols.find(c2 => c2.s === status)!.items.filter(x => x.id !== t.id);
    onMove(t, status, orderBetween(items[index - 1]?.order, items[index]?.order));
  }

  return (
    <div className="pl-board">
      {cols.map(({ s, items }) => (
        <div key={s} className={`pl-col pl-glass${over?.status === s ? ' over' : ''}`} data-status={s} aria-label={PLAN_STATUS_LABEL[s]}
          onDragOver={e => { if (!dragId) return; e.preventDefault(); setOver({ status: s, index: indexAt(e.currentTarget, e.clientY) }); }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(o => (o?.status === s ? null : o)); }}
          onDrop={e => { e.preventDefault(); drop(s, indexAt(e.currentTarget, e.clientY)); }}>
          <div className="pl-col-h"><span className="pl-eyebrow">{PLAN_STATUS_LABEL[s]}</span><span>{items.length}</span></div>
          {items.map((t, i) => (
            <React.Fragment key={t.id}>
              {over?.status === s && over.index === i && dragId && <div className="pl-drop-line" />}
              <div className={`pl-bcard pc-${c.colorFor(t)}${dragId === t.id ? ' dragging' : ''}`} data-task={t.id} draggable
                onDragStart={e => { setDragId(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); }}
                onDragEnd={() => { setDragId(null); setOver(null); }}
                onClick={() => c.onOpen(t.id)}
                onKeyDown={e => {
                  // keyboard: Alt+← / Alt+→ moves between columns
                  if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) { if (e.key === 'Enter') c.onOpen(t.id); return; }
                  e.preventDefault();
                  const to = PLAN_STATUSES[PLAN_STATUSES.indexOf(s) + (e.key === 'ArrowRight' ? 1 : -1)];
                  if (to) onMove(t, to, Date.now());
                }}
                tabIndex={0} role="button" aria-label={`${t.title}, ${PLAN_STATUS_LABEL[s]}. Alt+arrow keys move it.`}>
                {t.title}
                <TaskMeta t={t} projById={c.projById} today={c.today} />
                {t.people.length > 0 && <div className="pl-people" style={{ marginTop: 8 }}>{t.people.slice(0, 4).map(p => <PersonAvatar key={p.uid || p.name} person={p} size={24} />)}</div>}
              </div>
            </React.Fragment>
          ))}
          {over?.status === s && over.index === items.length && dragId && <div className="pl-drop-line" />}
          {!items.length && !dragId && <p className="pl-hint" style={{ margin: '8px 4px' }}>{s === 'done' ? 'Finished this week shows here.' : 'Drag tasks here.'}</p>}
        </div>
      ))}
    </div>
  );
}
