// Plajah Plan — the scout, running in the app. Watches your Post Man calendar (your events + Google) and your
// Plan (meeting action items, tasks without a project). When something there is real work Plajah can start,
// it sets it up by itself (Plan setting "Start the work…", on by default): the Plan project, its tasks, and the
// apps — then says what it did, with Open and Undo. Less certain finds are offered, never forced.
//
// Mounted once in App.tsx for signed-in people. Limits: at most 3 automatic set-ups per pass, only for
// events in the next 14 days; everything else waits as a suggestion.

import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../../services/firebase';
import { scout, type ScoutFind } from '../../services/plan/scout';
import type { CalEventLike } from '../../services/plan/calendarBridge';
import { planApi } from './planClient';
import { loadPlanState, openPlanLink, PLAN_CHANGED_EVENT, setUpFind, undoSetup, type SetupResult } from './workLauncher';
import './companion.css';

const AUTO_PER_PASS = 3;
const AUTO_WITHIN_DAYS = 14;
const DISMISSED_KEY = 'plajah:planScout:dismissed';

type Toast =
  | { kind: 'done'; r: SetupResult }
  | { kind: 'offer'; find: ScoutFind };

function dismissed(): Set<string> { try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]')); } catch { return new Set(); } }
function dismiss(key: string) { const s = dismissed(); s.add(key); try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...s].slice(-400))); } catch { /* private mode */ } }

export default function PlanScoutHost() {
  const [uid, setUid] = useState<string | null>(auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.uid : null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const events = useRef<CalEventLike[]>([]);
  const running = useRef(false);
  const timer = useRef<number | null>(null);

  useEffect(() => onAuthStateChanged(auth, u => setUid(u && !u.isAnonymous ? u.uid : null)), []);

  const pass = useCallback(async () => {
    if (!uid || running.current) return;
    const api = planApi(); if (!api) return;
    running.current = true;
    try {
      const prefs = await api.getPrefs?.(Intl.DateTimeFormat().resolvedOptions().timeZone).then(r => r.prefs).catch(() => null);
      const state = await loadPlanState();
      const now = new Date();
      const skip = dismissed();
      const finds = scout({ events: events.current, state, now, uid }).filter(f => !skip.has(f.key));
      const soon = (f: ScoutFind) => !f.from.when || (new Date(f.from.when).getTime() - now.getTime()) / 86_400_000 <= AUTO_WITHIN_DAYS;
      let n = 0;
      for (const f of finds) {
        if (prefs?.autoSetup !== false && f.auto && soon(f) && n < AUTO_PER_PASS) {
          n++;
          try {
            const r = await setUpFind(f, { state: await loadPlanState() });
            setToasts(t => [...t, { kind: 'done', r }]);
          } catch (e) { console.warn('[plan scout] set-up failed', e); }
        } else if (f.kit.confidence >= 0.6) {
          setToasts(t => (t.some(x => x.kind === 'offer' && x.find.key === f.key) ? t : [...t, { kind: 'offer', find: f }]));
        }
      }
    } finally { running.current = false; }
  }, [uid]);

  const schedule = useCallback((ms = 2500) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void pass(), ms);
  }, [pass]);

  // Your own calendar events, live (anything that writes them — Post Man, meeting scheduler, imports).
  useEffect(() => {
    if (!uid) return;
    let stop = () => {};
    let alive = true;
    void import('../../services/postman/calendarService').then(cal => {
      if (!alive) return;
      stop = cal.listenMyEvents(list => {
        const google = events.current.filter(e => e.layer === 'google');
        events.current = [...list, ...google];
        schedule();
      });
      // Google Calendar (if connected) — best effort, every 15 minutes.
      const pull = () => {
        const from = Date.now() - 86_400_000, to = Date.now() + 45 * 86_400_000;
        void cal.fetchGoogleEvents(from, to).then(g => { events.current = [...events.current.filter(e => e.layer !== 'google'), ...g.events]; schedule(); }).catch(() => {});
      };
      pull();
      const t = window.setInterval(pull, 15 * 60_000);
      const prev = stop; stop = () => { prev(); window.clearInterval(t); };
    });
    const onPlan = () => schedule(4000);
    window.addEventListener(PLAN_CHANGED_EVENT, onPlan);
    const t = window.setInterval(() => schedule(0), 10 * 60_000);
    return () => { alive = false; stop(); window.removeEventListener(PLAN_CHANGED_EVENT, onPlan); window.clearInterval(t); if (timer.current) window.clearTimeout(timer.current); };
  }, [uid, schedule]);

  const drop = (i: number) => setToasts(t => t.filter((_, j) => j !== i));
  const top = toasts[0];
  if (!uid || !top) return null;
  if (top.kind === 'done') {
    const { r } = top;
    return (
      <div className="pjc-toast" role="status">
        <span>Set up <b>{r.project.name}</b>{r.opened.length ? `: ${r.opened.join(', ')}` : ''}{r.failed.length ? ` (couldn’t start ${r.failed.length})` : ''}.</span>
        {r.links[0] && <button type="button" className="go" onClick={() => { openPlanLink(r.links[0]); drop(0); }}>Open</button>}
        <button type="button" onClick={() => { void undoSetup(r.project.id); drop(0); }}>Undo</button>
        <button type="button" aria-label="Dismiss" onClick={() => drop(0)}>✕</button>
      </div>
    );
  }
  const { find } = top;
  return (
    <div className="pjc-toast" role="status">
      <span><b>{find.from.label}</b> looks like work: {find.kit.why.toLowerCase()}.</span>
      <button type="button" className="go" onClick={() => {
        drop(0);
        void setUpFind(find, { open: true }).then(r => setToasts(t => [...t, { kind: 'done', r }])).catch(e => console.warn('[plan scout]', e));
      }}>Start it</button>
      <button type="button" onClick={() => { dismiss(find.key); drop(0); }}>Not now</button>
    </div>
  );
}
