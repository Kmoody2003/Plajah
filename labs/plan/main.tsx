// Plan lab: the real Plajah Plan workspace on an in-memory server (same sync logic as routes/plan.ts).
//   npx vite --config plan-lab.vite.config.mjs -> http://127.0.0.1:3252/plan-lab.html
// Example data only. The lab panel can cut the "network" and send Tela print signals.
// window.__plan exposes { store, server, offline(bool) } for checks.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import PlanWorkspace from '../../components/plan/PlanWorkspace';
import { PlanStore, type PlanApi } from '../../services/plan/store';
import { addComment, applyPlanOps, deleteComment, listComments, loadPlanState, toggleCheer, type PlanOrgLookup, type PlanStorage } from '../../services/plan/sync';
import { deptSpaceId, orgSpaceId } from '../../services/plan/spaces';
import { readPrefs, writePrefs } from '../../services/plan/notifyServer';
import { addDays, blankProject, blankTask, toYmd, type PlanPerson } from '../../services/plan/model';
import { emitPlanSignal, type PlanSignal } from '../../services/plan/signals';
import { WorkStatusStrip } from '../../components/plan/WorkStatusStrip';
import { AddToPlanButton } from '../../components/plan/AddToPlanButton';
import { addToPlan } from '../../services/plan/addToPlan';
import { applyWorkSignal, getWorkStatus } from '../../services/plan/sync';
import { calEventsToChips, type CalEventLike, type PlanCalChip } from '../../services/plan/calendarBridge';
import { inferWorkKit } from '../../services/plan/intent';
import { planDocsFor, scout } from '../../services/plan/scout';
import { CompanionCard } from '../../components/plan/PlanCompanionCard';
import type { PlanLink, PlanProject } from '../../services/plan/model';
import { LabTelaPanel } from './telaPanel';

const UID = 'lab-kenne';
const mem = new Map<string, any>();
const server: PlanStorage = {
  get: async p => mem.get(p) ?? null,
  set: async (p, d) => { mem.set(p, JSON.parse(JSON.stringify(d))); return true; },
  remove: async p => mem.delete(p),
  query: async (c, field, value, op = 'EQUAL') => [...mem.entries()]
    .filter(([k, v]) => k.startsWith(c + '/') && (op === 'ARRAY_CONTAINS' ? (v[field] || []).includes(value) : v[field] === value)).map(([, v]) => v),
};
// Example org: Great Faith (Kenne owns it) with Youth and Finance departments.
const ORG = {
  name: 'Great Faith', creatorId: UID, itAdminUids: [UID], admins: [], staffUids: ['uDana'],
  ministries: [{ id: 'youth', name: 'Youth', kind: 'DEPARTMENT', headUids: ['uDana'] }, { id: 'worship', name: 'Worship', kind: 'DEPARTMENT', headUids: ['uKeisha'] }, { id: 'fin', name: 'Finance', kind: 'DEPARTMENT', headUids: [] }],
  departmentUids: { youth: ['uDana'] },
};
const orgs: PlanOrgLookup = {
  org: async id => (id === 'gfLab' ? ORG : null),
  membership: async (_o, uid) => (uid === UID ? { status: 'ACTIVE', userId: UID, ministryIds: [] } : null),
  orgsOf: async uid => (uid === UID ? ['gfLab'] : []),
};
let offline = false;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const api: PlanApi = {
  state: async () => { await wait(120); if (offline) throw new Error('offline'); return loadPlanState(UID, server, orgs); },
  sync: async ops => { await wait(220); if (offline) throw new Error('offline'); await applyPlanOps(UID, ops, server, orgs); return loadPlanState(UID, server, orgs); },
  comments: async id => { await wait(80); return { comments: await listComments(UID, id, server, orgs) }; },
  addComment: async (id, text) => { await wait(120); return { comment: await addComment(UID, { name: 'Kenne' }, id, text, server, orgs) }; },
  deleteComment: async id => { await wait(80); await deleteComment(UID, id, server, orgs); return {}; },
  cheer: async id => { await wait(80); return { cheerUids: await toggleCheer(UID, id, server, orgs) }; },
  getPrefs: async () => ({ prefs: await readPrefs(UID, server) }),
  setPrefs: async p => ({ prefs: await writePrefs(UID, p, server) }),
};

// ── example plan ──
const today = new Date();
const d = (n: number) => toYmd(addDays(today, n));
const now = Date.now();
const easter = blankProject(UID, { id: 'pEasterLab001', name: 'Easter 2027', color: 'magenta', order: 1 });
const youth = blankProject(UID, { id: 'pYouthLab0001', name: 'Youth Retreat', color: 'cyan', order: 2 });
const film = blankProject(UID, { id: 'pFilmLab00001', name: 'Revelation II', color: 'purple', order: 3 });
const P = (name: string, uid?: string): PlanPerson => ({ name, ...(uid ? { uid } : {}) });
const seed = [
  blankTask(UID, { id: 'tLab000000001', title: 'Confirm sound tech for Easter rehearsal', projectId: easter.id, dueDate: d(-1), people: [P('Marcus Hill')], priority: 'high' }),
  blankTask(UID, { id: 'tLab000000002', title: 'Send final cut to Pastor for review', projectId: film.id, dueDate: d(-1), status: 'doing' }),
  blankTask(UID, {
    id: 'tLab000000003', title: 'Print 400 Easter programs', projectId: easter.id, dueDate: d(0), people: [P('Dana Moore')],
    source: { kind: 'tela', id: 'telaEasterProgram', label: 'Tela · Easter program' }, progress: { stage: 'approved', label: 'Approved by Pastor', at: now - 3600e3 }, doneWhen: 'delivered',
    checklist: [{ id: 'cLab0000001', text: 'Final proof', done: true }, { id: 'cLab0000002', text: 'Send to Copy Corner', done: false }],
  }),
  blankTask(UID, { id: 'tLab000000004', title: 'Choir slides loaded in Stage', projectId: easter.id, dueDate: d(0), dueTime: '18:30', people: [P('Keisha Grant')], status: 'doing' }),
  blankTask(UID, { id: 'tLab000000005', title: 'Book the cabins for youth retreat', projectId: youth.id, dueDate: d(2), people: [P('Dana Moore')], status: 'waiting' }),
  blankTask(UID, { id: 'tLab000000006', title: 'Grocery run', dueDate: d(3) }),
  blankTask(UID, { id: 'tLab000000007', title: 'Color pass on scene 14', projectId: film.id, dueDate: d(4), people: [P('Marcus Hill')] }),
  blankTask(UID, { id: 'tLab000000008', title: 'Permission slips for retreat', projectId: youth.id, dueDate: d(9), people: [P('Dana Moore'), P('Keisha Grant')] }),
  blankTask(UID, { id: 'tLab000000009', title: 'Write the Advent devotional', dueDate: null }),
  blankTask(UID, { id: 'tLab000000010', title: 'Rent the projector', projectId: youth.id, status: 'done', doneAt: now - 86400e3 }),
];
// Shared Spaces: the whole church and the Youth department, a task Dana assigned to Kenne from her own plan,
// and a project a guest speaker's team shared with Kenne.
const youthSpace = deptSpaceId('gfLab', 'youth'), churchSpace = orgSpaceId('gfLab');
const advent = blankProject('uDana', { id: 'pAdventLab01', name: 'Advent series', color: 'lilac', spaceId: churchSpace, order: 4 });
const lockIn = blankProject('uDana', { id: 'pLockInLab01', name: 'Youth lock-in', color: 'cyan', spaceId: youthSpace, order: 5 });
const guest = blankProject('uGuest', { id: 'pGuestLab001', name: 'Guest speaker visit', color: 'orange', spaceId: 'u_uGuest', members: [{ uid: UID, name: 'Kenne', role: 'editor' }], memberUids: [UID], order: 6 });
seed.push(
  blankTask('uDana', { id: 'tLab000000011', title: 'Pick Advent candle readers', projectId: advent.id, spaceId: churchSpace, dueDate: d(1), people: [P('Keisha Grant', 'uKeisha')], commentCount: 2, cheerUids: ['uKeisha'] }),
  blankTask('uDana', { id: 'tLab000000012', title: 'Order pizza for the lock-in', projectId: lockIn.id, spaceId: youthSpace, dueDate: d(5), people: [P('Dana Moore', 'uDana')] }),
  blankTask('uDana', { id: 'tLab000000013', title: 'Approve the lock-in permission form', spaceId: 'u_uDana', dueDate: d(0), people: [P('Kenne', UID)], assigneeUids: [UID] }),
  blankTask('uGuest', { id: 'tLab000000014', title: 'Send hotel details to the speaker', projectId: guest.id, spaceId: 'u_uGuest', dueDate: d(2) }),
);
mem.set('planComments/cLabComment01', { id: 'cLabComment01', taskId: 'tLab000000011', spaceId: churchSpace, authorUid: 'uKeisha', authorName: 'Keisha Grant', text: 'I can ask the Johnson family for week one.', createdAt: now - 3 * 3600e3 });
mem.set('planComments/cLabComment02', { id: 'cLabComment02', taskId: 'tLab000000011', spaceId: churchSpace, authorUid: 'uDana', authorName: 'Dana Moore', text: 'Perfect. Youth can take week three.', createdAt: now - 2 * 3600e3 });
for (const p of [advent, lockIn, guest]) mem.set(`planProjects/${p.id}`, p);
seed.forEach((t, i) => { t.order = i * 1024; });
for (const p of [easter, youth, film]) mem.set(`planProjects/${p.id}`, p);
for (const t of seed) mem.set(`planTasks/${t.id}`, t);

const DIRECTORY: PlanPerson[] = [P('Dana Moore', 'uDana'), P('Daniel Okafor', 'uDaniel'), P('Marcus Hill', 'uMarcus'), P('Keisha Grant', 'uKeisha'), P('Pastor James Reed', 'uJames'), P('Adaeze Nwosu', 'uAda')];
const searchPeople = async (q: string) => { await wait(90); const s = q.toLowerCase(); return DIRECTORY.filter(p => p.name.toLowerCase().split(' ').some(w => w.startsWith(s)) || p.name.toLowerCase().startsWith(s)); };

try { localStorage.removeItem(`pjplan:v1:${UID}`); } catch { /* fresh lab each load */ }
const store = new PlanStore(UID, api, { flushDelayMs: 400 });
(window as any).__plan = { store, server: mem, offline: (v: boolean) => { offline = v; window.dispatchEvent(new Event(v ? 'offline' : 'online')); } };

const PRINT_STAGES: [string, string][] = [['sent_to_printer', 'Sent to Copy Corner (email)'], ['printing', 'Copy Corner is printing'], ['printed', 'Printed · 400 copies'], ['delivered', 'Delivered to the church office']];

function LabPanel() {
  const [off, setOff] = useState(false);
  const [i, setI] = useState(0);
  return (
    <div style={{ position: 'fixed', left: 12, bottom: 12, zIndex: 100, display: 'flex', gap: 8, flexWrap: 'wrap', padding: 8, borderRadius: 16, background: 'rgba(20,20,28,.85)', border: '1px solid rgba(255,255,255,.12)', font: '600 12px Outfit, sans-serif', color: '#fff' }}>
      <span style={{ alignSelf: 'center', opacity: .6, letterSpacing: '.16em', textTransform: 'uppercase', fontSize: 10 }}>Lab</span>
      <button type="button" id="lab-offline" onClick={() => { setOff(!off); (window as any).__plan.offline(!off); }} style={btn}>{off ? 'Go online' : 'Go offline'}</button>
      <button type="button" id="lab-print" disabled={i >= PRINT_STAGES.length} style={btn}
        onClick={() => { const [stage, label] = PRINT_STAGES[i]; emitPlanSignal({ sourceKind: 'tela', sourceId: 'telaEasterProgram', stage, label, proofUrl: 'https://plajah.com/tela' }); setI(i + 1); }}>
        {i < PRINT_STAGES.length ? `Tela print: ${PRINT_STAGES[i][1]}` : 'Print run complete'}
      </button>
    </div>
  );
}
const btn: React.CSSProperties = { height: 30, padding: '0 12px', borderRadius: 999, border: '1px solid rgba(255,255,255,.18)', background: 'rgba(255,255,255,.08)', color: '#fff', cursor: 'pointer', font: 'inherit' };

// A stand-in Tela doc bar: the real WorkStatusStrip + "+ Plan" on the lab server.
const labWork = {
  work: (kind: string, id: string) => getWorkStatus(UID, kind, id, server, orgs),
  report: async (sig: PlanSignal) => { emitPlanSignal(sig); await applyWorkSignal(UID, sig, server, orgs); await store.pull(); },
  add: async (input: any) => { await addToPlan(UID, api, input); },
};
function LabTelaBar() {
  return (
    <div id="lab-tela" style={{ position: 'fixed', right: 12, bottom: 12, zIndex: 100, display: 'flex', gap: 10, alignItems: 'center', padding: '8px 12px', borderRadius: 16, background: 'linear-gradient(180deg,#140D20,#0E0A16)', border: '1px solid rgba(255,255,255,.12)', color: '#fff', font: '600 12px Outfit, sans-serif' }}>
      <span style={{ opacity: .6, letterSpacing: '.16em', textTransform: 'uppercase', fontSize: 10 }}>Tela</span>
      <span>Easter program</span>
      <WorkStatusStrip kind="tela" id="telaEasterProgram" title="Easter program" api={labWork} />
      <AddToPlanButton title="Ask Pastor to approve the program by Fri" input={{ source: { kind: 'tela', id: 'telaEasterProgram', label: 'Tela · Easter program' } }} add={labWork.add} />
    </div>
  );
}

// ── Post Man calendar stand-in: the scout reads these and sets up the work (lab adapters fake the app ids) ──
const at = (n: number, h: number) => { const x = addDays(today, n); x.setHours(h, 0, 0, 0); return x.getTime(); };
const POSTMAN: CalEventLike[] = [
  { id: 'evStory', title: 'Write the screenplay "Night Harbor" + develop characters', notes: 'characters: Mara, Eli and Warden', start: at(4, 19), end: at(4, 21), allDay: false, layer: 'mine' },
  { id: 'evAlbum', title: 'Album session: Kingdom Come', notes: 'songs: Rise, Undertow, Glass House, Morning Light', start: at(9, 13), end: at(9, 17), allDay: false, layer: 'google' },
  { id: 'evSong', title: 'Co-write "Glass House" in D minor, 84 bpm', start: at(2, 15), end: at(2, 17), allDay: false, layer: 'mine' },
  { id: 'evDentist', title: 'Dentist', start: at(1, 9), end: at(1, 10), allDay: false, layer: 'mine' },
  { id: 'evRehearsal', title: 'Choir rehearsal', start: at(3, 18), end: at(3, 20), allDay: false, layer: 'worship' },
];
const LAB_APPS: Record<string, [string, string]> = {
  'tela-screenplay': ['tela', 'Script'], 'tela-characters': ['tela', 'Characters'], 'tela-manuscript': ['tela', 'Manuscript'], 'fabula-project': ['fabula', 'Fabula project'],
  'chora-song': ['chora', 'Song · staff pad'], 'chora-album': ['chora', 'Album'],
};
const labLink = (kind: string, n: number): PlanLink => ({ app: LAB_APPS[kind]?.[0] ?? 'tela', kind, id: `lab_${kind}_${n}`, label: LAB_APPS[kind]?.[1] ?? kind, createdAt: Date.now() });
let opened: PlanLink | null = null;
function setUpLab(evId: string): string | null {
  const finds = scout({ events: POSTMAN.filter(e => e.id === evId), state: store.state, now: new Date(), uid: UID });
  const find = finds.find(f => f.key === `cal:${evId}`);
  if (!find) return null;
  const { project, tasks } = planDocsFor(find, UID, store.state);
  project.links = find.kit.launches.map((l, i) => labLink(l.kind, i));
  store.putProject(project);
  tasks.forEach(t => store.putTask(t));
  return project.id;
}
(window as any).__plan.setUp = setUpLab;
(window as any).__plan.scout = () => scout({ events: POSTMAN, state: store.state, now: new Date(), uid: UID });

function LabApp() {
  const [focus, setFocus] = useState<{ projectId?: string | null; at: number } | null>(null);
  const [companion, setCompanion] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const [telaFor, setTelaFor] = useState<string | null>(null);
  const tela = React.useMemo(() => ({ open: (id: string) => setTelaFor(id) }), []);
  const [, bump] = useState(0);
  React.useEffect(() => store.subscribe(() => bump(n => n + 1)), []);
  const chips = calEventsToChips(POSTMAN);
  const byId = new Map(POSTMAN.map(e => [e.id, e]));
  const isWork = (c: PlanCalChip) => (c.layer === 'mine' || c.layer === 'google') && !!inferWorkKit({ title: c.title, notes: byId.get(c.id)?.notes });
  const proj: PlanProject | undefined = companion ? store.state.projects[companion] : undefined;
  return (
    <>
      <PlanWorkspace store={store} firstName="Kenne" searchPeople={searchPeople} calendarChips={chips} chipIsWork={isWork}
        onCalendarChip={c => { const id = setUpLab(c.id); if (id) { setFocus({ projectId: id, at: Date.now() }); setCompanion(id); } }}
        onOpenLink={l => { opened = l; (window as any).__plan.opened = l; }} focus={focus} tela={tela} />
      {telaFor && <LabTelaPanel store={store} projectId={telaFor} onClose={() => setTelaFor(null)} />}
      {proj && !proj.deleted && (
        <div id="lab-companion">
          <CompanionCard project={proj} tasks={Object.values(store.state.tasks).filter(t => t.projectId === proj.id && !t.deleted)} app="tela" open={open} setOpen={setOpen}
            onClose={() => setCompanion(null)} onToggle={async t => store.updateTask(t.id, t.status === 'done' ? { status: 'next', doneAt: null } : { status: 'done', doneAt: Date.now() })}
            onOpenLink={l => { opened = l; (window as any).__plan.opened = l; }} onOpenPlan={id => setFocus({ projectId: id, at: Date.now() })} />
        </div>
      )}
    </>
  );
}
void opened;

createRoot(document.getElementById('root')!).render(
  <>
    <LabApp />
    <LabPanel />
    <LabTelaBar />
  </>,
);
