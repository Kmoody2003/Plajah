// Plan lab: the real Plajah Plan workspace on an in-memory server (same sync logic as routes/plan.ts).
//   npx vite --config plan-lab.vite.config.mjs -> http://127.0.0.1:3252/plan-lab.html
// Example data only. The lab panel can cut the "network" and send Tela print signals.
// window.__plan exposes { store, server, offline(bool) } for checks.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import PlanWorkspace from '../../components/plan/PlanWorkspace';
import { PlanStore, type PlanApi } from '../../services/plan/store';
import { applyPlanOps, loadPlanState, type PlanStorage } from '../../services/plan/sync';
import { addDays, blankProject, blankTask, toYmd, type PlanPerson } from '../../services/plan/model';
import { emitPlanSignal } from '../../services/plan/signals';

const UID = 'lab-kenne';
const mem = new Map<string, any>();
const server: PlanStorage = {
  get: async p => mem.get(p) ?? null,
  set: async (p, d) => { mem.set(p, JSON.parse(JSON.stringify(d))); return true; },
  listByOwner: async (c, uid) => [...mem.entries()].filter(([k, v]) => k.startsWith(c + '/') && v.ownerUid === uid).map(([, v]) => v),
};
let offline = false;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const api: PlanApi = {
  state: async () => { await wait(120); if (offline) throw new Error('offline'); return loadPlanState(UID, server); },
  sync: async ops => { await wait(220); if (offline) throw new Error('offline'); await applyPlanOps(UID, ops, server); return loadPlanState(UID, server); },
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

createRoot(document.getElementById('root')!).render(
  <>
    <PlanWorkspace store={store} firstName="Kenne" searchPeople={searchPeople} />
    <LabPanel />
  </>,
);
