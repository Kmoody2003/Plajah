/**
 * Event Workspace — the one place an event lives, from a backyard birthday to a 500-guest gala.
 * Overview (readiness, what's missing, this week) · Floor plan · Guests (invite + tickets) · Budget · Timeline &
 * run of show · Team · Contracts. Links the existing systems instead of copying them.
 */
import { ComingSoonNote } from '../ui/ComingSoonNote';
import { Suspense, lazy, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, CalendarDays, MapPin, Plus, Users, Wallet, ListChecks, LayoutGrid, Ticket, FileSignature, Gauge, Trash2, CheckCircle2, Circle, AlertTriangle, Loader2, Link2, ExternalLink } from 'lucide-react';
import { autoComplete, budgetRollup, readiness, resolveFacts, syncPlanBudget, defaultScale, ROLE_CAN, type BudgetLine, type EventWorkspace, type SourceFacts, type WorkspaceRole, type WorkspaceTask, type RunOfShowItem } from '../../services/eventWorkspace/model';
import { EVENT_GUIDES } from '../../services/floorPlan/knowledge';
import type { EventType, FloorPlan } from '../../services/floorPlan/model';
import { Btn, Empty, Field, Section, Stat, inputCls, usd } from '../floorPlan/ui';

const FloorPlanBuilder = lazy(() => import('../floorPlan/FloorPlanBuilder'));

type Tab = 'OVERVIEW' | 'PLAN' | 'GUESTS' | 'BUDGET' | 'TIMELINE' | 'TEAM' | 'CONTRACTS';
type WS = EventWorkspace & { revision: number };
const store = () => import('../../services/eventWorkspace/store');
const fmtDate = (ms?: number) => (ms ? new Date(ms).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Date not set');
const toLocalInput = (ms?: number) => { if (!ms) return ''; const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const fromLocalInput = (v: string) => (v ? new Date(v).getTime() : undefined);
const cents = (v: string) => Math.max(0, Math.round((Number(v) || 0) * 100));

export interface EventWorkspaceProps { onBack?: () => void; openId?: string; seed?: { title?: string; type?: EventType; startsAt?: number; guestTarget?: number; eviteId?: string; ticketEventId?: string; productionId?: string } }

export default function EventWorkspaceView({ onBack, openId, seed }: EventWorkspaceProps) {
  const [id, setId] = useState<string | null>(openId || null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    let unsub: (() => void) | undefined;
    import('../../services/firebase').then(({ auth }) => { unsub = auth.onAuthStateChanged(u => setSignedIn(!!u && !u.isAnonymous)); }).catch(() => setSignedIn(false));
    return () => unsub?.();
  }, []);
  if (signedIn === null) return <div className="grid h-full place-items-center text-white/50"><Loader2 className="animate-spin" /></div>;
  if (!signedIn) return <div className="mx-auto max-w-lg p-8"><Empty>Sign in to plan events: one workspace for the invitation, tickets, floor plan, vendors, budget, timeline and contracts.</Empty></div>;
  return id ? <Workspace id={id} onBack={() => (openId && onBack ? onBack() : setId(null))} /> : <EventList onOpen={setId} onBack={onBack} seed={seed} />;
}

// ── List + create ────────────────────────────────────────────────────────────────────────────────────────────

function EventList({ onOpen, onBack, seed }: { onOpen: (id: string) => void; onBack?: () => void; seed?: EventWorkspaceProps['seed'] }) {
  const [items, setItems] = useState<WS[] | null>(null);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({ title: seed?.title || '', type: (seed?.type || 'WEDDING') as EventType, startsAt: seed?.startsAt, guests: seed?.guestTarget || 100 });
  const [sources, setSources] = useState<{ id: string; title: string; kind: 'evite' | 'event'; startsAt?: number; detail: string }[]>([]);
  const [link, setLink] = useState<{ eviteId?: string; ticketEventId?: string }>({ eviteId: seed?.eviteId, ticketEventId: seed?.ticketEventId });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    store().then(s => s.listMyWorkspaces()).then(setItems).catch(e => { setErr(e.message); setItems([]); });
    import('../../services/floorPlan/liveFeedClient').then(m => m.listSources()).then(setSources).catch(() => undefined);
  }, []);
  const create = async () => {
    setBusy(true); setErr('');
    try {
      const s = await store();
      const ws = await s.createWorkspace({ title: form.title.trim() || 'New event', type: form.type, startsAt: form.startsAt, guestTarget: form.guests, links: { ...link, productionId: seed?.productionId } });
      onOpen(ws.id);
    } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(false); }
  };
  const scale = defaultScale(form.type, form.guests);
  return (
    <div className="min-h-full bg-[#08080d] px-4 py-6 text-white sm:px-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <ComingSoonNote className="mb-3 text-white/70">Event workspaces are new. Keep your own copy of guest lists and budgets for now.</ComingSoonNote>
        <div className="flex items-center gap-3">
          {onBack && <button type="button" aria-label="Back" onClick={onBack} className="text-white/50 hover:text-white"><ArrowLeft size={16} /></button>}
          <div><h1 className="text-lg font-black tracking-wide">Events</h1><p className="text-[12px] text-white/45">Every event in one place — invitation, tickets, floor plan, vendors, budget, timeline and contracts.</p></div>
        </div>
        <section className="grid gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 md:grid-cols-[1fr_180px_200px_110px_auto] md:items-end">
          <Field label="Event name"><input className={inputCls} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Harper & Lee Wedding" /></Field>
          <Field label="Type"><select className={inputCls} value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value as EventType }))}>{Object.entries(EVENT_GUIDES).map(([k, g]) => <option key={k} value={k}>{g.label}</option>)}</select></Field>
          <Field label="Date & time"><input type="datetime-local" className={inputCls} value={toLocalInput(form.startsAt)} onChange={e => setForm(f => ({ ...f, startsAt: fromLocalInput(e.target.value) }))} /></Field>
          <Field label="Guests"><input type="number" min={1} className={inputCls} value={form.guests} onChange={e => setForm(f => ({ ...f, guests: Math.max(1, Number(e.target.value) || 1) }))} /></Field>
          <Btn kind="primary" disabled={busy} onClick={create}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Create event</Btn>
          {sources.length > 0 && <div className="md:col-span-5 grid gap-2 md:grid-cols-2">
            <select className={inputCls} value={link.eviteId || ''} onChange={e => { const s = sources.find(x => x.id === e.target.value); setLink(l => ({ ...l, eviteId: e.target.value || undefined })); if (s && !form.title) setForm(f => ({ ...f, title: s.title, startsAt: s.startsAt })); }}><option value="">Link an invitation (optional)</option>{sources.filter(s => s.kind === 'evite').map(s => <option key={s.id} value={s.id}>{s.title} — {s.detail}</option>)}</select>
            <select className={inputCls} value={link.ticketEventId || ''} onChange={e => { const s = sources.find(x => x.id === e.target.value); setLink(l => ({ ...l, ticketEventId: e.target.value || undefined })); if (s && !form.title) setForm(f => ({ ...f, title: s.title, startsAt: s.startsAt })); }}><option value="">Link a ticketed event (optional)</option>{sources.filter(s => s.kind === 'event').map(s => <option key={s.id} value={s.id}>{s.title} — {s.detail}</option>)}</select>
          </div>}
          <p className="md:col-span-5 text-[11px] text-white/40">{scale === 'PERSONAL' ? 'Personal event: a short, friendly checklist.' : 'Professional event: planner milestones — venue contract, vendor quotes, contracts, final count, floor plan approval, run of show.'}</p>
        </section>
        {err && <p role="alert" className="text-[12px] text-red-300">{err}</p>}
        {items === null ? <Loader2 className="animate-spin text-white/40" /> : items.length === 0 ? <Empty>No events yet. Create one above.</Empty> : (
          <ul className="grid gap-3 md:grid-cols-2">{items.map(w => {
            const r = readiness(w, {});
            return (
              <li key={w.id}><button type="button" onClick={() => onOpen(w.id)} className="w-full rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-left hover:border-[#FF8C00]/40">
                <div className="flex items-start justify-between gap-2"><div><div className="text-[14px] font-black">{w.title}</div><div className="text-[11px] text-white/45">{EVENT_GUIDES[w.type]?.label} · {fmtDate(w.startsAt)}</div></div><span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-bold text-white/60">{w.status.toLowerCase()}</span></div>
                <div className="mt-2 flex gap-3 text-[11px] text-white/55"><span>{r.daysToGo != null ? (r.daysToGo >= 0 ? `${r.daysToGo} days to go` : 'Past') : 'No date'}</span><span>{w.tasks.filter(t => t.done).length}/{w.tasks.length} tasks</span><span>{w.planIds.length} plan(s)</span></div>
              </button></li>
            );
          })}</ul>
        )}
      </div>
    </div>
  );
}

// ── One event ────────────────────────────────────────────────────────────────────────────────────────────────

function Workspace({ id, onBack }: { id: string; onBack: () => void }) {
  const [ws, setWs] = useState<WS | null>(null);
  const [uid, setUid] = useState('');
  const [tab, setTab] = useState<Tab>('OVERVIEW');
  const [facts, setFacts] = useState<SourceFacts>({});
  const [plans, setPlans] = useState<{ plan: FloorPlan; revision: number }[]>([]);
  const [err, setErr] = useState('');
  const [stale, setStale] = useState(false);

  useEffect(() => { import('../../services/firebase').then(({ auth }) => setUid(auth.currentUser?.uid || '')); }, []);
  useEffect(() => { let u: (() => void) | undefined; store().then(s => { u = s.watchWorkspace(id, w => { setWs(w); setStale(false); }, e => setErr(e.message)); }); return () => u?.(); }, [id]);
  useEffect(() => { store().then(s => s.loadWorkspacePlans(id)).then(setPlans).catch(() => setPlans([])); }, [id, ws?.planIds.length]);
  useEffect(() => { if (ws) import('../../services/eventWorkspace/sources').then(m => m.gatherFacts(ws, plans.map(p => p.plan))).then(setFacts).catch(() => undefined); }, [ws?.revision, plans]); // eslint-disable-line react-hooks/exhaustive-deps

  const role: WorkspaceRole = (ws && ws.roles[uid]) || 'CREW';
  const can = ROLE_CAN[role];
  const commit = useCallback(async (next: EventWorkspace) => {
    if (!ws) return;
    setErr('');
    try { const s = await store(); await s.saveWorkspace(next, ws.revision); }
    catch (e: any) { if (e?.name === 'StaleWriteError' || /Reload/.test(e?.message)) setStale(true); else setErr(e?.message || String(e)); }
  }, [ws]);

  // Tasks the sources prove done, and the plan's materials estimate in the budget — kept in sync automatically.
  useEffect(() => {
    if (!ws || !can.edit) return;
    const tasks = autoComplete(ws.tasks, ws, facts);
    const changedTasks = tasks.some((t, i) => t.done !== ws.tasks[i].done);
    const planLine = ws.budget.find(l => l.fromPlan);
    const est = facts.plan?.estimateCents;
    const changedBudget = est != null && (!planLine || Math.abs(planLine.estimateCents - est) > 100);
    if (changedTasks || changedBudget) void commit({ ...ws, tasks, budget: changedBudget ? syncPlanBudget(ws, est!) : ws.budget });
  }, [facts]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ws) return <div className="grid h-full place-items-center text-white/50">{err || <Loader2 className="animate-spin" />}</div>;
  const f = resolveFacts(ws, facts);
  const r = readiness(ws, facts);
  const TABS: { key: Tab; label: string; icon: ReactNode }[] = [
    { key: 'OVERVIEW', label: 'Overview', icon: <Gauge size={13} /> }, { key: 'PLAN', label: 'Floor plan', icon: <LayoutGrid size={13} /> },
    { key: 'GUESTS', label: 'Guests', icon: <Ticket size={13} /> }, { key: 'BUDGET', label: 'Budget', icon: <Wallet size={13} /> },
    { key: 'TIMELINE', label: 'Timeline', icon: <ListChecks size={13} /> }, { key: 'TEAM', label: 'Team', icon: <Users size={13} /> },
    { key: 'CONTRACTS', label: 'Contracts', icon: <FileSignature size={13} /> },
  ];

  return (
    <div className="flex h-full min-h-[640px] flex-col bg-[#08080d] text-white">
      <header className="border-b border-white/[0.07] bg-[#0c0c14] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" aria-label="Back" onClick={onBack} className="text-white/50 hover:text-white"><ArrowLeft size={16} /></button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-black">{f.title}</h1>
            <p className="flex flex-wrap gap-3 text-[11px] text-white/50"><span><CalendarDays size={11} className="mr-1 inline" />{fmtDate(f.startsAt)}</span><span><MapPin size={11} className="mr-1 inline" />{f.venueName || 'Venue not set'}</span><span><Users size={11} className="mr-1 inline" />{f.confirmed ? `${f.confirmed} confirmed` : `${f.guestTarget || '—'} expected`}</span></p>
          </div>
          <div className="text-right"><div className="text-[22px] font-black leading-none">{r.daysToGo != null ? Math.max(0, r.daysToGo) : '—'}</div><div className="text-[10px] uppercase tracking-wider text-white/40">days to go</div></div>
          <div className="text-right"><div className={`text-[22px] font-black leading-none ${r.score >= 80 ? 'text-emerald-300' : r.score >= 50 ? 'text-amber-300' : 'text-red-300'}`}>{r.score}</div><div className="text-[10px] uppercase tracking-wider text-white/40">ready</div></div>
        </div>
        <nav className="mt-3 flex gap-1 overflow-x-auto">{TABS.map(t => <button key={t.key} type="button" onClick={() => setTab(t.key)} className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold ${tab === t.key ? 'bg-white text-black' : 'text-white/55 hover:bg-white/[0.06] hover:text-white'}`}>{t.icon}{t.label}</button>)}</nav>
        {stale && <p className="mt-2 rounded-lg bg-amber-400 px-3 py-1 text-[11px] font-bold text-black">Someone else just saved this event — your view has their changes now; redo your last edit.</p>}
        {err && <p role="alert" className="mt-2 text-[11px] text-red-300">{err}</p>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'OVERVIEW' && <Overview ws={ws} facts={facts} onTab={setTab} commit={commit} can={can.edit} />}
        {tab === 'PLAN' && <PlanTab ws={ws} plans={plans} setPlans={setPlans} commit={commit} can={can.edit} f={f} />}
        {tab === 'GUESTS' && <GuestsTab ws={ws} facts={facts} commit={commit} can={can.edit} />}
        {tab === 'BUDGET' && <BudgetTab ws={ws} commit={commit} can={can.budget && can.edit} />}
        {tab === 'TIMELINE' && <TimelineTab ws={ws} commit={commit} can={can.edit} />}
        {tab === 'TEAM' && <TeamTab ws={ws} commit={commit} uid={uid} />}
        {tab === 'CONTRACTS' && <ContractsTab ws={ws} />}
      </div>
    </div>
  );
}

type TabProps = { ws: WS; commit: (n: EventWorkspace) => Promise<void>; can: boolean };

function Overview({ ws, facts, onTab, commit, can }: TabProps & { facts: SourceFacts; onTab: (t: Tab) => void }) {
  const r = readiness(ws, facts); const b = budgetRollup(ws); const f = resolveFacts(ws, facts);
  return (
    <div className="mx-auto grid max-w-5xl gap-5 p-4 md:grid-cols-2">
      <Section title="Details">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Name"><input className={inputCls} disabled={!can} defaultValue={ws.title} onBlur={e => e.target.value !== ws.title && commit({ ...ws, title: e.target.value })} /></Field>
          <Field label="Date & time" hint={facts.tickets?.startsAt || facts.evite?.startsAt ? 'From the linked invitation / tickets' : undefined}><input type="datetime-local" className={inputCls} disabled={!can} defaultValue={toLocalInput(f.startsAt)} onBlur={e => commit({ ...ws, startsAt: fromLocalInput(e.target.value) })} /></Field>
          <Field label="Venue"><input className={inputCls} disabled={!can} defaultValue={ws.venue?.name || f.venueName || ''} onBlur={e => commit({ ...ws, venue: { ...ws.venue, name: e.target.value } })} /></Field>
          <Field label="Address"><input className={inputCls} disabled={!can} defaultValue={ws.venue?.address || f.address || ''} onBlur={e => commit({ ...ws, venue: { ...ws.venue, address: e.target.value } })} /></Field>
          <Field label="Guests expected"><input type="number" className={inputCls} disabled={!can} defaultValue={ws.guestTarget || ''} onBlur={e => commit({ ...ws, guestTarget: Number(e.target.value) || undefined })} /></Field>
          <Field label="Budget ($)"><input type="number" className={inputCls} disabled={!can} defaultValue={ws.budgetTargetCents ? ws.budgetTargetCents / 100 : ''} onBlur={e => commit({ ...ws, budgetTargetCents: cents(e.target.value) || undefined })} /></Field>
        </div>
      </Section>
      <Section title="What's missing">
        {r.missing.length ? <ul className="space-y-1.5">{r.missing.map(m => <li key={m.label} className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1.5 text-[12px]"><AlertTriangle size={12} className="text-amber-300" />{m.label}<span className="ml-auto text-[10px] text-white/35">{m.area}</span></li>)}</ul> : <p className="text-[12px] text-emerald-300">Nothing missing — you're on track.</p>}
      </Section>
      <div className="grid grid-cols-3 gap-2 md:col-span-2">
        <Stat label="Confirmed" value={f.confirmed || '—'} />
        <Stat label="Seats on plan" value={facts.plan?.seats ?? '—'} tone={facts.plan && f.guestTarget ? (facts.plan.seats >= f.guestTarget ? 'good' : 'bad') : undefined} />
        <Stat label="Plan checks" value={facts.plan ? (facts.plan.checksPass ? 'Pass' : 'Issues') : '—'} tone={facts.plan ? (facts.plan.checksPass ? 'good' : 'bad') : undefined} />
        <Stat label="Committed" value={usd(b.contractCents / 100)} tone={b.overBy ? 'bad' : undefined} />
        <Stat label="Paid" value={usd(b.paidCents / 100)} />
        <Stat label="Next due" value={b.nextDue ? `${usd((((b.nextDue.contractCents ?? b.nextDue.estimateCents) - b.nextDue.paidCents)) / 100)} · ${new Date(b.nextDue.dueAt!).toLocaleDateString()}` : '—'} />
      </div>
      <Section title="This week & overdue" right={<button type="button" className="text-[11px] font-bold text-[#FF8C00]" onClick={() => onTab('TIMELINE')}>Timeline →</button>}>
        {[...r.overdue, ...r.thisWeek].length ? <ul className="space-y-1">{[...r.overdue, ...r.thisWeek].slice(0, 8).map(t => <TaskRow key={t.id} t={t} overdue={r.overdue.includes(t)} onToggle={can ? () => commit({ ...ws, tasks: ws.tasks.map(x => (x.id === t.id ? { ...x, done: !x.done, doneAt: Date.now() } : x)) }) : undefined} />)}</ul> : <p className="text-[12px] text-white/45">Nothing due this week.</p>}
      </Section>
      <Section title="Run of show">
        {ws.runOfShow.length ? <ul className="space-y-1 text-[12px]">{ws.runOfShow.slice(0, 8).map(x => <li key={x.id} className="flex gap-2"><span className="w-16 shrink-0 font-mono text-white/50">{new Date(x.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span><span className="text-white/85">{x.what}</span><span className="ml-auto text-white/35">{x.owner}</span></li>)}</ul> : <p className="text-[12px] text-white/45">Set the date to get a starting run of show.</p>}
      </Section>
    </div>
  );
}

function TaskRow({ t, overdue, onToggle }: { t: WorkspaceTask; overdue?: boolean; onToggle?: () => void }) {
  return (
    <li className="flex items-center gap-2 rounded-lg px-1 py-1 text-[12px]">
      <button type="button" disabled={!onToggle || !!t.auto && t.done} aria-label={t.done ? 'Mark not done' : 'Mark done'} onClick={onToggle} className="disabled:opacity-60">{t.done ? <CheckCircle2 size={14} className="text-emerald-400" /> : <Circle size={14} className="text-white/35" />}</button>
      <span className={t.done ? 'text-white/40 line-through' : 'text-white/85'}>{t.title}</span>
      {t.auto && <span className="rounded bg-white/[0.06] px-1 text-[9px] text-white/40" title="Ticks itself from the linked systems">auto</span>}
      <span className={`ml-auto text-[10px] ${overdue ? 'text-red-300' : 'text-white/35'}`}>{t.dueAt ? new Date(t.dueAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''} · {t.area}</span>
    </li>
  );
}

function PlanTab({ ws, plans, setPlans, commit, can, f }: TabProps & { plans: { plan: FloorPlan; revision: number }[]; setPlans: (p: { plan: FloorPlan; revision: number }[]) => void; f: ReturnType<typeof resolveFacts> }) {
  const [current, setCurrent] = useState<string | null>(plans[0]?.plan.id || null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!current && plans[0]) setCurrent(plans[0].plan.id); }, [plans, current]);
  const make = async () => {
    setBusy(true);
    try {
      const [{ starterPlan }, s] = await Promise.all([import('../../services/floorPlan/store'), store()]);
      const p = starterPlan(f.guestTarget && f.guestTarget > 250 ? 'ballroom_grand' : f.guestTarget && f.guestTarget < 60 ? 'hall_small' : 'ballroom_mid', { title: f.title, type: ws.type, guestCount: f.guestTarget || 100 });
      const plan = { ...p, links: { eviteId: ws.links.eviteId, eventId: ws.links.ticketEventId, facts: { title: f.title, startsAt: f.startsAt, venueName: f.venueName, address: f.address } } };
      const rev = await s.saveWorkspacePlan(ws.id, plan, 0);
      setPlans([...plans, { plan, revision: rev }]); setCurrent(plan.id);
      await commit({ ...ws, planIds: [...ws.planIds, plan.id] });
    } finally { setBusy(false); }
  };
  const sel = plans.find(p => p.plan.id === current);
  if (!plans.length) return <div className="mx-auto max-w-lg p-8 space-y-3"><Empty>No floor plan yet. It starts from this event's guest count, type, date and venue, and saves into the event so the whole team sees it on any device.</Empty>{can && <Btn kind="primary" disabled={busy} onClick={make}>{busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Create the floor plan</Btn>}</div>;
  return (
    <div className="flex h-full flex-col">
      {plans.length > 1 && <div className="flex gap-1 border-b border-white/[0.07] px-3 py-1.5">{plans.map(p => <button key={p.plan.id} type="button" onClick={() => setCurrent(p.plan.id)} className={`rounded-md px-2 py-1 text-[10px] font-bold ${current === p.plan.id ? 'bg-white text-black' : 'text-white/55'}`}>{p.plan.name}</button>)}{can && <button type="button" onClick={make} className="text-[10px] font-bold text-[#FF8C00]">+ Plan</button>}</div>}
      {sel && <Suspense fallback={<div className="grid h-full place-items-center"><Loader2 className="animate-spin text-white/40" /></div>}>
        <div className="min-h-[640px] flex-1"><FloorPlanBuilder key={sel.plan.id} initialPlan={sel.plan} workspace={{ id: ws.id, revision: sel.revision, onSaved: (plan, revision) => setPlans(plans.map(x => (x.plan.id === plan.id ? { plan, revision } : x))) }} /></div>
      </Suspense>}
    </div>
  );
}

function GuestsTab({ ws, facts, commit, can }: TabProps & { facts: SourceFacts }) {
  const [sources, setSources] = useState<{ id: string; title: string; kind: 'evite' | 'event'; detail: string }[]>([]);
  useEffect(() => { import('../../services/floorPlan/liveFeedClient').then(m => m.listSources()).then(setSources).catch(() => undefined); }, []);
  const link = (patch: Partial<EventWorkspace['links']>) => commit({ ...ws, links: { ...ws.links, ...patch } });
  return (
    <div className="mx-auto grid max-w-5xl gap-5 p-4 md:grid-cols-2">
      <Section title="Invitation (RSVPs)">
        <select className={inputCls} disabled={!can} value={ws.links.eviteId || ''} onChange={e => link({ eviteId: e.target.value || undefined })}><option value="">Not linked</option>{sources.filter(s => s.kind === 'evite').map(s => <option key={s.id} value={s.id}>{s.title} — {s.detail}</option>)}</select>
        {facts.evite ? <div className="grid grid-cols-2 gap-2"><Stat label="Coming" value={facts.evite.headcount ?? 0} /><Stat label="Status" value={facts.evite.status || '—'} /></div> : <p className="text-[11px] text-white/45">Link the invitation, or create one: <button type="button" className="font-bold text-[#FF8C00]" onClick={() => window.dispatchEvent(new CustomEvent('plajah:createEvent', { detail: {} }))}>Open Evites <ExternalLink size={10} className="inline" /></button></p>}
      </Section>
      <Section title="Tickets">
        <select className={inputCls} disabled={!can} value={ws.links.ticketEventId || ''} onChange={e => link({ ticketEventId: e.target.value || undefined })}><option value="">Not linked</option>{sources.filter(s => s.kind === 'event').map(s => <option key={s.id} value={s.id}>{s.title} — {s.detail}</option>)}</select>
        {facts.tickets ? <div className="grid grid-cols-2 gap-2"><Stat label="Sold" value={facts.tickets.capacity ? `${facts.tickets.sold}/${facts.tickets.capacity}` : facts.tickets.sold ?? 0} /><Stat label="Status" value={(facts.tickets.status || '—').toLowerCase()} /></div> : <p className="text-[11px] text-white/45">Selling tickets? Link the ticketed event to bring sales and check-ins in.</p>}
      </Section>
      <p className="md:col-span-2 text-[11px] text-white/40"><Link2 size={11} className="mr-1 inline" />RSVPs, ticket sales and check-ins also flow into the floor plan's Live tab (seat target, meals, room fill) and the seating chart.</p>
    </div>
  );
}

function BudgetTab({ ws, commit, can }: TabProps) {
  const b = budgetRollup(ws);
  const set = (id: string, patch: Partial<BudgetLine>) => commit({ ...ws, budget: ws.budget.map(l => (l.id === id ? { ...l, ...patch } : l)) });
  const CATS = ['Venue', 'Catering', 'Rentals & décor', 'Florals', 'Entertainment', 'Photo & video', 'Staffing', 'Attire', 'Stationery', 'Transport', 'Permits & insurance', 'Other'];
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        <Stat label="Budget" value={b.targetCents ? usd(b.targetCents / 100) : '—'} /><Stat label="Estimated" value={usd(b.estimateCents / 100)} /><Stat label="Committed" value={usd(b.contractCents / 100)} tone={b.overBy ? 'bad' : undefined} /><Stat label="Paid" value={usd(b.paidCents / 100)} /><Stat label="Still due" value={usd(b.dueCents / 100)} />
      </div>
      {b.overBy > 0 && <p className="text-[12px] text-red-300">Over budget by {usd(b.overBy / 100)}. The floor plan's Materials tab suggests savings that keep the design.</p>}
      <div className="overflow-x-auto rounded-xl border border-white/[0.07]">
        <table className="w-full text-[12px]">
          <thead className="bg-white/[0.04] text-[10px] uppercase tracking-wider text-white/45"><tr><th className="p-2 text-left">Category</th><th className="p-2 text-left">Item</th><th className="p-2 text-left">Vendor</th><th className="p-2 text-right">Estimate</th><th className="p-2 text-right">Contract</th><th className="p-2 text-right">Paid</th><th className="p-2">Due</th><th /></tr></thead>
          <tbody>{ws.budget.map(l => (
            <tr key={l.id} className="border-t border-white/[0.05]">
              <td className="p-1.5"><select className={inputCls} disabled={!can || l.fromPlan} value={l.category} onChange={e => set(l.id, { category: e.target.value })}>{[...new Set([...CATS, l.category])].map(c => <option key={c}>{c}</option>)}</select></td>
              <td className="p-1.5"><input className={inputCls} disabled={!can || l.fromPlan} defaultValue={l.label} onBlur={e => set(l.id, { label: e.target.value })} /></td>
              <td className="p-1.5"><input className={inputCls} disabled={!can} defaultValue={l.vendor || ''} onBlur={e => set(l.id, { vendor: e.target.value || undefined })} /></td>
              <td className="p-1.5 text-right">{l.fromPlan ? <span title="From the floor plan's materials list">{usd(l.estimateCents / 100)}</span> : <input type="number" className={`${inputCls} text-right`} disabled={!can} defaultValue={l.estimateCents / 100} onBlur={e => set(l.id, { estimateCents: cents(e.target.value) })} />}</td>
              <td className="p-1.5"><input type="number" className={`${inputCls} text-right`} disabled={!can} defaultValue={l.contractCents != null ? l.contractCents / 100 : ''} onBlur={e => set(l.id, { contractCents: e.target.value ? cents(e.target.value) : undefined })} /></td>
              <td className="p-1.5"><input type="number" className={`${inputCls} text-right`} disabled={!can} defaultValue={l.paidCents / 100} onBlur={e => set(l.id, { paidCents: cents(e.target.value) })} /></td>
              <td className="p-1.5"><input type="date" className={inputCls} disabled={!can} defaultValue={l.dueAt ? new Date(l.dueAt).toISOString().slice(0, 10) : ''} onBlur={e => set(l.id, { dueAt: e.target.value ? new Date(`${e.target.value}T12:00`).getTime() : undefined })} /></td>
              <td className="p-1.5">{can && !l.fromPlan && <button type="button" aria-label="Remove line" className="text-white/35 hover:text-red-300" onClick={() => commit({ ...ws, budget: ws.budget.filter(x => x.id !== l.id) })}><Trash2 size={12} /></button>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {can && <Btn onClick={() => commit({ ...ws, budget: [...ws.budget, { id: `b-${Date.now().toString(36)}`, category: 'Venue', label: 'New item', estimateCents: 0, paidCents: 0 }] })}><Plus size={12} /> Add line</Btn>}
      <p className="text-[10px] text-white/35">The "Floor plan materials" line follows the plan's live materials estimate (rentals, linens, décor, staff). Enter contract amounts and payments as quotes are accepted.</p>
    </div>
  );
}

function TimelineTab({ ws, commit, can }: TabProps) {
  const [title, setTitle] = useState('');
  const now = Date.now();
  const groups = useMemo(() => {
    const m = new Map<string, WorkspaceTask[]>();
    for (const t of [...ws.tasks].sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity))) { const k = t.dueAt ? new Date(t.dueAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : 'No date'; m.set(k, [...(m.get(k) || []), t]); }
    return [...m.entries()];
  }, [ws.tasks]);
  const setRos = (items: RunOfShowItem[]) => commit({ ...ws, runOfShow: items.sort((a, b) => a.at - b.at) });
  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-4 md:grid-cols-[3fr_2fr]">
      <div className="space-y-4">
        {groups.map(([k, ts]) => <Section key={k} title={k}><ul>{ts.map(t => <TaskRow key={t.id} t={t} overdue={!t.done && !!t.dueAt && t.dueAt < now} onToggle={can ? () => commit({ ...ws, tasks: ws.tasks.map(x => (x.id === t.id ? { ...x, done: !x.done, doneAt: Date.now() } : x)) }) : undefined} />)}</ul></Section>)}
        {can && <form onSubmit={e => { e.preventDefault(); if (!title.trim()) return; commit({ ...ws, tasks: [...ws.tasks, { id: `c-${Date.now().toString(36)}`, title: title.trim(), area: 'Plan', done: false, custom: true, dueAt: ws.startsAt ? ws.startsAt - 7 * 86400_000 : undefined }] }); setTitle(''); }} className="flex gap-2"><input className={inputCls} placeholder="Add a task" value={title} onChange={e => setTitle(e.target.value)} /><Btn type="submit"><Plus size={12} /></Btn></form>}
      </div>
      <Section title="Run of show">
        {!ws.startsAt && <p className="text-[11px] text-white/45">Set the date in Overview to anchor the run of show.</p>}
        <ul className="space-y-1.5">{ws.runOfShow.map(x => (
          <li key={x.id} className="grid grid-cols-[92px_1fr_80px_auto] gap-1">
            <input type="time" className={inputCls} disabled={!can} defaultValue={new Date(x.at).toTimeString().slice(0, 5)} onBlur={e => { const [h, m] = e.target.value.split(':').map(Number); const d = new Date(x.at); d.setHours(h, m); setRos(ws.runOfShow.map(y => (y.id === x.id ? { ...y, at: d.getTime() } : y))); }} />
            <input className={inputCls} disabled={!can} defaultValue={x.what} onBlur={e => setRos(ws.runOfShow.map(y => (y.id === x.id ? { ...y, what: e.target.value } : y)))} />
            <input className={inputCls} disabled={!can} defaultValue={x.owner || ''} placeholder="Owner" onBlur={e => setRos(ws.runOfShow.map(y => (y.id === x.id ? { ...y, owner: e.target.value } : y)))} />
            {can && <button type="button" aria-label="Remove" className="text-white/35 hover:text-red-300" onClick={() => setRos(ws.runOfShow.filter(y => y.id !== x.id))}><Trash2 size={12} /></button>}
          </li>
        ))}</ul>
        {can && ws.startsAt && <Btn onClick={() => setRos([...ws.runOfShow, { id: `r-${Date.now().toString(36)}`, at: (ws.runOfShow[ws.runOfShow.length - 1]?.at || ws.startsAt!) + 30 * 60_000, what: 'New cue' }])}><Plus size={12} /> Add cue</Btn>}
      </Section>
    </div>
  );
}

function TeamTab({ ws, commit, uid }: { ws: WS; commit: (n: EventWorkspace) => Promise<void>; uid: string }) {
  const [add, setAdd] = useState({ uid: '', role: 'PLANNER' as WorkspaceRole });
  const isOwner = uid === ws.ownerUid;
  const canInvite = ROLE_CAN[ws.roles[uid] || 'CREW'].invite;
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <ul className="space-y-1.5">{ws.memberUids.map(m => (
        <li key={m} className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-[12px]">
          <span className="font-mono text-white/70">{m === uid ? 'You' : m}</span>
          <span className="ml-auto rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-bold text-white/60">{(ws.roles[m] || 'CREW').toLowerCase()}</span>
          {isOwner && m !== ws.ownerUid && <button type="button" aria-label="Remove member" className="text-white/35 hover:text-red-300" onClick={async () => { const s = await store(); await commit(s.withoutMember(ws, m)); }}><Trash2 size={12} /></button>}
        </li>
      ))}</ul>
      {canInvite && <div className="grid grid-cols-[1fr_140px_auto] gap-2">
        <input className={inputCls} placeholder="Plajah user ID" value={add.uid} onChange={e => setAdd(a => ({ ...a, uid: e.target.value.trim() }))} />
        <select className={inputCls} value={add.role} onChange={e => setAdd(a => ({ ...a, role: e.target.value as WorkspaceRole }))}>{(['PLANNER', 'CLIENT', 'VENUE', 'VENDOR', 'CREW'] as WorkspaceRole[]).filter(r => isOwner || r !== 'PLANNER').map(r => <option key={r} value={r}>{r.toLowerCase()}</option>)}</select>
        <Btn kind="primary" disabled={!add.uid} onClick={async () => { const s = await store(); await commit(s.withMember(ws, add.uid, add.role)); setAdd({ uid: '', role: 'PLANNER' }); }}><Plus size={12} /> Add</Btn>
      </div>}
      <p className="text-[11px] text-white/40">Planners edit everything; clients see the event and budget; venue, vendors and crew see the event, plan and timeline. Only the owner changes who can edit.</p>
    </div>
  );
}

function ContractsTab({ ws }: { ws: WS }) {
  return (
    <div className="mx-auto max-w-2xl space-y-3 p-4">
      {ws.contracts.length ? <ul className="space-y-1.5">{ws.contracts.map(c => <li key={c.id} className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-[12px]"><FileSignature size={12} className="text-white/45" />{c.title}<span className="text-white/40">· {c.party}</span><span className="ml-auto text-[10px] font-bold text-white/60">{c.status.toLowerCase()}</span></li>)}</ul> : <Empty>Venue, vendor and client contracts for this event will be sent and signed here with Tutto Sign (audit trail, passkey seal, public verification), with deposits tied to the budget.</Empty>}
    </div>
  );
}
