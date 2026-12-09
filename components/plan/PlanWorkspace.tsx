// Plajah Plan — personal planner (phase 1). Spec: docs/plajah-plan.md.
// Today · List · Board over one set of tasks, a project rail, one-line quick add with @/# cards,
// the finish moment (check, chime, burst), swipe to finish/snooze on touch, and a task drawer.
// Saves to the cloud through /api/plan; works offline and catches up when back online.
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, Menu, Plus, Sun, ListChecks, Columns3, Settings2, CalendarDays, ChevronLeft, ChevronRight, Share2, User, Building2, Users, FileText } from 'lucide-react';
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
import { ShareDialog, TaskTalk } from './Collab';
import { setActivePlanStore } from '../../services/plan/addToPlan';
import { TemplatesDialog, ReuseDialog } from './TemplatesDialog';
import { instantiateTemplate, reuseProject } from '../../services/plan/templates';
import type { PlanSpace } from '../../services/plan/spaces';
import type { PlanPrefs } from '../../services/plan/digest';
import type { PlanLink } from '../../services/plan/model';
import type { PlanCalChip } from '../../services/plan/calendarBridge';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

type View = 'today' | 'list' | 'board' | 'calendar';
export interface PlanWorkspaceProps {
  store: PlanStore;
  /** First name for the greeting. */
  firstName?: string | null;
  searchPeople?: (q: string) => Promise<PlanPerson[]>;
  onBack?: () => void;
  /** Post Man calendar events to draw (read-only) on the Calendar view. */
  calendarChips?: PlanCalChip[];
  /** Tapping one: set up its work, or open it in the Post Man. */
  onCalendarChip?: (chip: PlanCalChip) => void;
  /** Which chips mean work Plan can start (shown with a spark). */
  chipIsWork?: (chip: PlanCalChip) => boolean;
  /** Open a project's linked work (Tela script, Fabula project, Chora album…). */
  onOpenLink?: (l: PlanLink) => void;
  /** Open straight to a task or project (from the Post Man, the companion panel…). */
  focus?: { taskId?: string | null; projectId?: string | null; at: number } | null;
  /** Each project is a Tela document (services/plan/telaProject.ts): open it there, and keep every project's doc current. */
  tela?: PlanTelaHooks;
}
export interface PlanTelaHooks {
  open: (projectId: string) => void;
  /** Start keeping the projects' Tela docs in step with this store; returns a stop function. */
  sync?: (store: PlanStore) => () => void;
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
  const spaces = useSyncExternalStore(sub, () => store.spaces);
  return { state, status, spaces };
}

export default function PlanWorkspace({ store, firstName, searchPeople, onBack, calendarChips, onCalendarChip, chipIsWork, onOpenLink, focus, tela }: PlanWorkspaceProps) {
  const { state, status, spaces } = usePlanState(store);
  const personalId = `u_${store.uid}`;
  const [spaceId, setSpaceId] = useState<string>(() => { try { return sessionStorage.getItem(`pjplan:space:${store.uid}`) || personalId; } catch { return personalId; } });
  const [sharing, setSharing] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);
  const [reuseOpen, setReuseOpen] = useState(false);
  const [cloudPrefs, setCloudPrefs] = useState<PlanPrefs | null>(null);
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

  useEffect(() => { setActivePlanStore(store); const stop = store.start(); return () => { setActivePlanStore(null); stop(); }; }, [store]);
  const telaSync = tela?.sync;
  useEffect(() => (telaSync ? telaSync(store) : undefined), [store, telaSync]);
  useEffect(() => { let live = true; store.prefs().then(p => { if (live) setCloudPrefs(p); }).catch(() => {}); return () => { live = false; }; }, [store]);
  const changePrefs = (patch: Partial<PlanPrefs>) => {
    if (!cloudPrefs) return;
    const next = { ...cloudPrefs, ...patch };
    setCloudPrefs(next);
    store.savePrefs(patch).then(p => p && setCloudPrefs(p)).catch(() => { setCloudPrefs(cloudPrefs); showToast('That setting didn’t save. Try again when you’re online.'); });
  };
  useEffect(() => { try { sessionStorage.setItem('pjplan:view', view); } catch { /* ignore */ } }, [view]);
  useEffect(() => {
    if (!focus) return;
    if (focus.projectId) { setScope(focus.projectId); setView('list'); }
    if (focus.taskId) setOpenId(focus.taskId);
  }, [focus?.at]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { sessionStorage.setItem(`pjplan:space:${store.uid}`, spaceId); } catch { /* ignore */ } }, [spaceId, store.uid]);
  useEffect(() => { if (!spaces.some(s => s.id === spaceId)) setSpaceId(personalId); }, [spaces, spaceId, personalId]);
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
  const spaceById = useMemo(() => Object.fromEntries(spaces.map(s => [s.id, s])), [spaces]);
  const inPersonal = spaceId === personalId;
  const space: PlanSpace = spaceById[spaceId] ?? spaces[0];
  // Projects shared with me directly (their Space isn't one of mine) live under My plan.
  const sharedProjects = useMemo(() => projects.filter(p => !spaceById[p.spaceId]), [projects, spaceById]);
  const spaceProjects = useMemo(() => projects.filter(p => p.spaceId === spaceId), [projects, spaceId]);
  const pickable = inPersonal ? [...spaceProjects, ...sharedProjects] : spaceProjects;
  // My plan = my own tasks + anything assigned to me + tasks in projects shared with me. A shared Space = its tasks.
  const spaceTasks = useMemo(() => (inPersonal
    ? tasks.filter(t => t.spaceId === personalId || t.assigneeUids?.includes(store.uid) || (t.projectId && sharedProjects.some(p => p.id === t.projectId)))
    : tasks.filter(t => t.spaceId === spaceId)), [tasks, inPersonal, personalId, spaceId, sharedProjects, store.uid]);
  const scoped = useMemo(() => (scope ? tasks.filter(t => t.projectId === scope) : spaceTasks), [tasks, scope, spaceTasks]);
  const spaceLabel = (id: string) => { const s = spaceById[id]; return !s ? 'Shared with you' : s.kind === 'personal' ? 'My plan' : s.kind === 'org' ? s.name : `${s.orgName} · ${s.name}`; };
  /** Full edit when the task's Space is mine or it sits in a project shared with me as editor; otherwise only progress. */
  const canEditFully = (t: PlanTask) => !!spaceById[t.spaceId] || !!(t.projectId && projById[t.projectId]?.members?.some(m => m.uid === store.uid && m.role === 'editor'));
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
      const proj = blankProject(uid, { name: p.projectName, spaceId: space?.id ?? personalId, color: PLAN_COLORS[projects.length % PLAN_COLORS.length], order: Date.now() });
      store.putProject(proj);
      projectId = proj.id;
    }
    const t = blankTask(uid, {
      title: p.title, dueDate: p.dueDate ?? (view === 'today' && !scope ? toYmd(today) : null), dueTime: p.dueTime, people: p.people, priority: p.priority,
      projectId, source: { kind: 'quick-add', label: 'Quick add' }, order: Date.now(),
      spaceId: (projectId && (projById[projectId]?.spaceId)) || space?.id || personalId,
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
    const p = blankProject(store.uid, { name, spaceId: space?.id ?? personalId, color: PLAN_COLORS[projects.length % PLAN_COLORS.length], order: Date.now() });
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
          <nav className="pl-nav" aria-label="Spaces">
            <p className="pl-eyebrow" style={{ padding: '0 12px 6px' }}>Spaces</p>
            {spaces.map((s, i) => (
              <React.Fragment key={s.id}>
                {s.kind === 'org' && i > 0 && <p className="pl-space-org">{s.orgName}</p>}
                <button type="button" className={`pl-nav-item${s.kind === 'dept' ? ' sub' : ''}`} aria-current={spaceId === s.id && !scope}
                  onClick={() => { setSpaceId(s.id); setScope(null); setRailOpen(false); }}>
                  {s.kind === 'personal' ? <User size={16} /> : s.kind === 'org' ? <Building2 size={16} /> : <Users size={15} />}
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.kind === 'org' ? 'Everyone' : s.name}</span>
                  <span className="pl-count">{s.id === personalId ? tasks.filter(t => t.status !== 'done' && (t.spaceId === personalId || t.assigneeUids?.includes(store.uid))).length : tasks.filter(t => t.spaceId === s.id && t.status !== 'done').length}</span>
                </button>
              </React.Fragment>
            ))}
          </nav>
          <nav className="pl-nav">
            <p className="pl-eyebrow" style={{ padding: '0 12px 6px' }}>Projects{inPersonal ? '' : ` · ${space?.name ?? ''}`}</p>
            {spaceProjects.map(p => (
              <button type="button" key={p.id} className={`pl-nav-item pc-${p.color}`} aria-current={scope === p.id} onClick={() => { setScope(p.id); setRailOpen(false); }}>
                <span className="pl-dot" /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                <span className="pl-count">{tasks.filter(t => t.projectId === p.id && t.status !== 'done').length}</span>
              </button>
            ))}
            {inPersonal && sharedProjects.length > 0 && <p className="pl-eyebrow" style={{ padding: '10px 12px 6px' }}>Shared with you</p>}
            {inPersonal && sharedProjects.map(p => (
              <button type="button" key={p.id} className={`pl-nav-item pc-${p.color}`} aria-current={scope === p.id} onClick={() => { setScope(p.id); setRailOpen(false); }}>
                <span className="pl-dot" /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                <span className="pl-count">{tasks.filter(t => t.projectId === p.id && t.status !== 'done').length}</span>
              </button>
            ))}
            <button type="button" className="pl-nav-item" id="plan-from-template" onClick={() => { setTplOpen(true); setRailOpen(false); }} style={{ color: 'var(--text-secondary, var(--pl-orange))' }}>
              <Plus size={15} /> From a template
            </button>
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
              {cloudPrefs && (
                <>
                  <label><input type="checkbox" id="plan-pref-assign" checked={cloudPrefs.assignAlerts} onChange={e => changePrefs({ assignAlerts: e.target.checked })} /> Tell me when I’m put on a task</label>
                  <label><input type="checkbox" id="plan-pref-auto" checked={cloudPrefs.autoSetup !== false} onChange={e => changePrefs({ autoSetup: e.target.checked })} /> Start the work my calendar and meetings call for (a story opens a {CANVAS_BRAND} script + Fabula project, a song opens Chora)</label>
                  <div className="pl-digest">
                    <span>Daily digest</span>
                    <select id="plan-pref-digest" aria-label="Daily digest" value={cloudPrefs.digest} onChange={e => changePrefs({ digest: e.target.value as PlanPrefs['digest'] })}>
                      <option value="app">In Plajah</option>
                      <option value="email">In Plajah + email</option>
                      <option value="off">Off</option>
                    </select>
                    {cloudPrefs.digest !== 'off' && (
                      <select id="plan-pref-hour" aria-label="Digest time" value={cloudPrefs.digestHour} onChange={e => changePrefs({ digestHour: Number(e.target.value) })}>
                        {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`}</option>)}
                      </select>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </aside>

        <main className="pl-main">
          <div className="pl-top">
            <button type="button" className="pl-iconbtn pl-menu-btn" aria-label="Projects" onClick={() => setRailOpen(o => !o)}><Menu size={16} /></button>
            {scopeProject ? <h1 className={`pc-${scopeProject.color}`}><span className="pl-dot" style={{ display: 'inline-block', marginRight: 10, verticalAlign: 4 }} />{scopeProject.name}</h1>
              : <h1>{inPersonal ? 'Plan' : spaceLabel(spaceId)}</h1>}
            {scopeProject && (scopeProject.members?.length ?? 0) > 0 && <span className="pl-people">{scopeProject.members.slice(0, 4).map(m => <PersonAvatar key={m.uid} person={m} size={26} />)}</span>}
            {scopeProject && tela && (
              <button type="button" className="pl-secondary" id="plan-open-tela" title={`This project is a ${CANVAS_BRAND} document: write its brief, print or export it, and edit its tasks there`}
                onClick={() => tela.open(scopeProject.id)}><FileText size={12} style={{ verticalAlign: -1, marginRight: 6 }} />Open in {CANVAS_BRAND}</button>
            )}
            {scopeProject && !!spaceById[scopeProject.spaceId] && (
              <button type="button" className="pl-ghost" id="plan-reuse" onClick={() => setReuseOpen(true)}>Run again</button>
            )}
            {scopeProject && !!spaceById[scopeProject.spaceId] && status !== 'local-only' && (
              <button type="button" className="pl-secondary" id="plan-share" onClick={() => setSharing(true)}><Share2 size={12} style={{ verticalAlign: -1, marginRight: 6 }} />Share</button>
            )}
            <span className={`pl-sync ${status}`} title={store.lastError ?? undefined}><i />{SYNC_TEXT[status]}</span>
            <div className="pl-tabs" role="tablist" aria-label="View">
              {([['today', 'Today', Sun], ['list', 'List', ListChecks], ['board', 'Board', Columns3], ['calendar', 'Calendar', CalendarDays]] as const).map(([k, l, Icon]) => (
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
                <p className="pl-eyebrow">{scopeProject ? spaceLabel(scopeProject.spaceId) : inPersonal ? 'Today' : spaceLabel(spaceId)}</p>
                <h2 style={{ margin: '4px 0 0', font: '700 clamp(22px,2.8vw,28px)/1.2 var(--pl-display)', letterSpacing: '-.015em' }}>
                  {scopeProject ? scopeProject.name : inPersonal ? `${greet}${firstName ? `, ${firstName}` : ''}.` : `What ${space?.kind === 'org' ? 'everyone' : 'the team'} is working on`}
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

          {scopeProject && tela && (() => {
            const lines = (scopeProject.brief ?? []).filter(b => b.kind !== 'h1').map(b => b.text.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()).filter(Boolean);
            return (
              <button type="button" className="pl-brief pl-glass" id="plan-brief" onClick={() => tela.open(scopeProject.id)} aria-label={`Open the brief in ${CANVAS_BRAND}`}>
                <span className="pl-eyebrow">Brief · {CANVAS_BRAND}</span>
                <span className="pl-brief-text">{lines.length ? lines.slice(0, 3).join(' · ') : `No brief yet. Write what this project is for in ${CANVAS_BRAND}; everyone on it reads the same page.`}</span>
              </button>
            );
          })()}

          {scopeProject && (scopeProject.links?.length ?? 0) > 0 && (
            <div className="pl-worklinks pl-glass" aria-label="This project’s work in other apps">
              <span className="pl-eyebrow">The work</span>
              {scopeProject.links!.map(l => (
                <button type="button" key={`${l.app}:${l.id}`} className="pl-worklink" onClick={() => onOpenLink?.(l)} disabled={!onOpenLink}>
                  <span className="pl-worklink-app">{APP_NAME[l.app] ?? l.app}</span>{l.label}
                </button>
              ))}
              {scopeProject.source?.label && <span className="pl-hint">from “{scopeProject.source.label}”</span>}
            </div>
          )}

          <QuickAdd projects={pickable} recentPeople={recentPeople} searchPeople={searchPeople} defaultProject={scopeProject} onAdd={addFromQuick} autoFocus={false} />

          {view === 'today' && (
            <TodayView tasks={scoped} leaving={leaving} today={today} projById={projById} colorFor={colorFor}
              onOpen={setOpenId} onFinish={finish} onSnooze={snooze}
              onMoveAllToToday={ids => { for (const id of ids) store.updateTask(id, { dueDate: toYmd(today) }); showToast(`Moved ${ids.length} to today.`); }} />
          )}
          {view === 'list' && <ListView tasks={scoped} today={today} projById={projById} colorFor={colorFor} onOpen={setOpenId} onFinish={finish} onReopen={t => store.updateTask(t.id, { status: 'next', doneAt: null })} />}
          {view === 'calendar' && (
            <CalendarView tasks={scoped} chips={calendarChips ?? []} onChip={onCalendarChip} chipIsWork={chipIsWork} today={today} projById={projById} colorFor={colorFor} onOpen={setOpenId}
              onMoveDate={(t, ymd) => { store.updateTask(t.id, { dueDate: ymd }); showToast(`Moved to ${dueLabel(ymd, today)}.`); }} />
          )}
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
        <TaskDrawer task={openTask} projects={canEditFully(openTask) ? projects.filter(p => p.spaceId === openTask.spaceId) : projects}
          limited={!canEditFully(openTask)}
          spaceName={openTask.spaceId === personalId ? undefined : spaceLabel(openTask.spaceId)}
          talk={<TaskTalk task={openTask} store={store} online={status !== 'local-only'} />}
          onChange={patch => store.updateTask(openTask.id, patch)}
          onFinish={() => finish(openTask)}
          onDelete={() => { const id = openTask.id; store.deleteTask(id); setOpenId(null); showToast('Task deleted.', () => store.updateTask(id, { deleted: false })); }}
          onClose={() => setOpenId(null)} />
      )}

      {tplOpen && (
        <TemplatesDialog spaceName={inPersonal ? 'My plan' : spaceLabel(spaceId)} onClose={() => setTplOpen(false)}
          onCreate={(tpl, anchor) => {
            const { project, tasks: ts } = instantiateTemplate(tpl, anchor, store.uid, space?.id ?? personalId);
            store.putProject(project); for (const t of ts) store.putTask(t);
            setScope(project.id); setView('list');
            if (prefs.sound) chime('big');
            showToast(`${project.name}: ${ts.length} tasks, dated from ${dueLabel(anchor, today)}.`);
          }} />
      )}
      {reuseOpen && scopeProject && (
        <ReuseDialog name={scopeProject.name} onClose={() => setReuseOpen(false)}
          onReuse={anchor => {
            const { project, tasks: ts } = reuseProject(scopeProject, tasks.filter(t => t.projectId === scopeProject.id), anchor, store.uid);
            store.putProject(project); for (const t of ts) store.putTask(t);
            setScope(project.id); showToast(`Copied as ${project.name}.`);
          }} />
      )}
      {sharing && scopeProject && (
        <ShareDialog project={scopeProject} recentPeople={recentPeople} searchPeople={searchPeople} onClose={() => setSharing(false)}
          onSave={members => { store.updateProject(scopeProject.id, { members, memberUids: members.map(m => m.uid) }); showToast(members.length ? `Shared with ${members.length} ${members.length === 1 ? 'person' : 'people'}.` : 'Sharing updated.'); }} />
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
      {t.commentCount > 0 && <span className="pl-pill" title="Comments">💬 {t.commentCount}</span>}
      {t.cheerUids?.length > 0 && <span className="pl-pill" title="Cheers">👏 {t.cheerUids.length}</span>}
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

// ── Calendar ──────────────────────────────────────────────────────────────────────────────────────────
const WEEK_HEAD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const APP_NAME: Record<string, string> = { tela: CANVAS_BRAND, fabula: 'Fabula', chora: 'Chora', build: 'Build', academia: 'Academia', business: 'Business', stage: 'Stage' };

function CalendarView({ tasks, chips, onChip, chipIsWork, onMoveDate, ...c }: RowCommon & {
  tasks: PlanTask[]; chips: PlanCalChip[]; onChip?: (chip: PlanCalChip) => void; chipIsWork?: (chip: PlanCalChip) => boolean; onMoveDate: (t: PlanTask, ymd: string) => void;
}) {
  const [month, setMonth] = useState(() => new Date(c.today.getFullYear(), c.today.getMonth(), 1));
  const [dragId, setDragId] = useState<string | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));          // Monday on or before the 1st
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const weeks = days[35].getMonth() !== month.getMonth() ? 5 : 6;
  const byDay = new Map<string, PlanTask[]>();
  for (const t of tasks) if (t.dueDate && t.status !== 'done') { const a = byDay.get(t.dueDate) ?? []; a.push(t); byDay.set(t.dueDate, a); }
  for (const a of byDay.values()) a.sort(compareTasks);
  const chipsByDay = new Map<string, PlanCalChip[]>();
  for (const e of chips) { const a = chipsByDay.get(e.ymd) ?? []; a.push(e); chipsByDay.set(e.ymd, a); }
  const evChip = (e: PlanCalChip) => {
    const work = chipIsWork?.(e) ?? false;
    return (
      <button type="button" key={`ev:${e.id}:${e.start}`} className={`pl-cal-ev${work ? ' is-work' : ''}`} onClick={() => onChip?.(e)}
        title={work ? `${e.title} — start the work` : `${e.title} (calendar)`}>
        {work && <span aria-hidden="true">✦ </span>}{e.time && <span className="pl-due">{e.time}</span>} {e.title}
      </button>
    );
  };
  const undated = tasks.filter(t => !t.dueDate && t.status !== 'done').sort(compareTasks);
  const todayYmd = toYmd(c.today);
  const drop = (ymd: string) => { const t = tasks.find(x => x.id === dragId); setDragId(null); setOverDay(null); if (t && t.dueDate !== ymd) onMoveDate(t, ymd); };
  const chip = (t: PlanTask) => (
    <button type="button" key={t.id} draggable data-task={t.id} className={`pl-cal-chip pc-${c.colorFor(t)}${dragId === t.id ? ' dragging' : ''}`}
      onDragStart={e => { setDragId(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', t.id); }}
      onDragEnd={() => { setDragId(null); setOverDay(null); }}
      onClick={() => c.onOpen(t.id)} title={t.title}>
      {t.dueTime && <span className="pl-due">{t.dueTime}</span>} {t.title}
    </button>
  );
  return (
    <div className="pl-cal-wrap">
      <div className="pl-cal pl-glass">
        <div className="pl-cal-top">
          <h2>{MONTH_NAMES[month.getMonth()]} <span>{month.getFullYear()}</span></h2>
          <button type="button" className="pl-iconbtn" aria-label="Previous month" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))}><ChevronLeft size={16} /></button>
          <button type="button" className="pl-secondary" onClick={() => setMonth(new Date(c.today.getFullYear(), c.today.getMonth(), 1))}>Today</button>
          <button type="button" className="pl-iconbtn" aria-label="Next month" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))}><ChevronRight size={16} /></button>
        </div>
        <div className="pl-cal-grid" role="grid" aria-label="Month">
          {WEEK_HEAD.map(d => <div key={d} className="pl-cal-head" role="columnheader">{d}</div>)}
          {days.slice(0, weeks * 7).map(d => {
            const ymd = toYmd(d); const items = byDay.get(ymd) ?? []; const evs = chipsByDay.get(ymd) ?? [];
            const out = d.getMonth() !== month.getMonth();
            return (
              <div key={ymd} role="gridcell" aria-label={ymd} data-day={ymd}
                className={`pl-cal-day${out ? ' out' : ''}${ymd === todayYmd ? ' today' : ''}${overDay === ymd ? ' over' : ''}`}
                onDragOver={e => { if (dragId) { e.preventDefault(); setOverDay(ymd); } }}
                onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverDay(o => (o === ymd ? null : o)); }}
                onDrop={e => { e.preventDefault(); drop(ymd); }}>
                <span className="pl-cal-num">{d.getDate()}</span>
                {evs.slice(0, 2).map(evChip)}
                {items.slice(0, 3 - Math.min(evs.length, 2)).map(chip)}
                {(() => { const hidden = items.length + evs.length - Math.min(evs.length, 2) - Math.min(items.length, 3 - Math.min(evs.length, 2)); return hidden > 0 && <span className="pl-hint" style={{ fontSize: 11 }}>+{hidden} more</span>; })()}
              </div>
            );
          })}
        </div>
      </div>
      <aside className="pl-cal-side pl-glass">
        <p className="pl-eyebrow">No date</p>
        <p className="pl-hint" style={{ margin: '4px 0 10px' }}>Drag onto a day to schedule.</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{undated.length ? undated.map(chip) : <span className="pl-hint">Everything has a date.</span>}</div>
      </aside>
    </div>
  );
}
