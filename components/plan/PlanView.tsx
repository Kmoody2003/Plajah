// App entry for Plajah Plan: picks the signed-in person's cloud-synced plan (or a device-only guest plan)
// and wires @-mention search to Plajah people.
import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '../../services/firebase';
import { createPlanApi, PlanStore } from '../../services/plan/store';
import type { PlanPerson } from '../../services/plan/model';
import { searchUserProfilesSafe } from '../../services/searchUsersSafe';
import PlanWorkspace, { type PlanTelaHooks } from './PlanWorkspace';
import { PlanAvatarContext, type AvatarRenderer } from './PersonAvatar';
import { UserAvatar } from '../avatar/UserAvatar';
import { calEventsToChips, type CalEventLike, type PlanCalChip } from '../../services/plan/calendarBridge';
import { inferWorkKit } from '../../services/plan/intent';
import { openPlanLink, PLAN_CHANGED_EVENT, setUpFromCalendarEvent } from './workLauncher';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

// Every project is a Tela document (services/plan/telaProject.ts). The bridge loads with Tela's store only when used.
const bridge = () => import('./planTela');
const PLAN_TELA: PlanTelaHooks = {
  open: projectId => { void bridge().then(m => m.openPlanProjectInTela(projectId)).then(ok => { if (ok === false) window.alert(`Sign in to open this project in ${CANVAS_BRAND}.`); }); },
  sync: store => {
    let stop: (() => void) | null = null, dead = false;
    void bridge().then(m => { if (!dead) stop = m.syncPlanToTela(store); });
    return () => { dead = true; stop?.(); };
  },
};

function takeFocus(): { taskId?: string | null; projectId?: string | null; at: number } | null {
  try {
    const raw = sessionStorage.getItem('plajah:planFocus');
    if (!raw) return null;
    sessionStorage.removeItem('plajah:planFocus');
    return { ...JSON.parse(raw), at: Date.now() };
  } catch { return null; }
}

/** The Post Man calendar (your events, Google, events/tickets, classes, worship) for Plan's Calendar view. */
function usePostmanEvents(signedIn: boolean): CalEventLike[] {
  const [mine, setMine] = useState<CalEventLike[]>([]);
  const [other, setOther] = useState<CalEventLike[]>([]);
  useEffect(() => {
    if (!signedIn) { setMine([]); setOther([]); return; }
    let alive = true; let stop = () => {};
    void import('../../services/postman/calendarService').then(async cal => {
      if (!alive) return;
      stop = cal.listenMyEvents(list => setMine(list));
      const from = Date.now() - 45 * 86_400_000, to = Date.now() + 120 * 86_400_000;
      const [p, g] = await Promise.all([cal.fetchPlatformFeed(from, to).catch(() => []), cal.fetchGoogleEvents(from, to).catch(() => ({ events: [] as CalEventLike[] }))]);
      if (alive) setOther([...p, ...g.events]);
    });
    return () => { alive = false; stop(); };
  }, [signedIn]);
  return useMemo(() => [...mine, ...other], [mine, other]);
}

const renderAvatar: AvatarRenderer = ({ uid, src, alt, fallback }) => <UserAvatar uid={uid} src={src} alt={alt} fallback={fallback} />;

async function searchPeople(q: string): Promise<PlanPerson[]> {
  const found = await searchUserProfilesSafe(q, 6, { excludeRestricted: true });
  return found
    .map((u: any) => ({ name: String(u.displayName || u.name || u.handle || '').trim(), uid: u.uid || u.id, ...(u.photoURL ? { photoURL: u.photoURL } : {}) }))
    .filter(p => p.name);
}

export default function PlanView({ onBack, apiBase = '' }: { onBack?: () => void; apiBase?: string }) {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  const signedIn = !!user && !user.isAnonymous;
  const store = useMemo(
    () => new PlanStore(
      signedIn ? user!.uid : 'guest',
      signedIn ? createPlanApi({ apiBase, getToken: async () => (auth.currentUser ? auth.currentUser.getIdToken() : null) }) : null,
    ),
    [signedIn ? user!.uid : 'guest', apiBase],
  );
  const first = user?.displayName?.split(/\s+/)[0] ?? null;
  const [focus, setFocus] = useState(takeFocus);
  useEffect(() => {
    const h = () => { const f = takeFocus(); if (f) setFocus(f); };
    window.addEventListener('plajah:openPlan', h);
    const pull = () => { void store.pull().catch(() => {}); };
    window.addEventListener(PLAN_CHANGED_EVENT, pull);
    return () => { window.removeEventListener('plajah:openPlan', h); window.removeEventListener(PLAN_CHANGED_EVENT, pull); };
  }, [store]);
  const events = usePostmanEvents(signedIn);
  const chips = useMemo(() => calEventsToChips(events), [events]);
  const byId = useMemo(() => new Map(events.map(e => [e.id, e])), [events]);
  const chipIsWork = (c: PlanCalChip) => (c.layer === 'mine' || c.layer === 'google' || c.layer === 'learning') && !!inferWorkKit({ title: c.title, notes: byId.get(c.id)?.notes });
  const onChip = (c: PlanCalChip) => {
    const ev = byId.get(c.id);
    if (ev && chipIsWork(c)) {
      void setUpFromCalendarEvent({ ...ev, start: c.start }, { open: false })
        .then(r => { if (r) setFocus({ projectId: r.project.id, at: Date.now() }); else window.alert('That event is already set up in Plan.'); })
        .catch(e => window.alert(e instanceof Error ? e.message : 'That did not work.'));
    } else {
      void import('../../services/postman/postmanIntent').then(m => m.openPostman({ room: 'CALENDAR' }));
    }
  };
  return (
    <PlanAvatarContext.Provider value={renderAvatar}>
      <PlanWorkspace key={store.uid} store={store} firstName={first} searchPeople={signedIn ? searchPeople : undefined} onBack={onBack}
        calendarChips={chips} chipIsWork={chipIsWork} onCalendarChip={onChip} onOpenLink={openPlanLink} focus={focus} tela={signedIn ? PLAN_TELA : undefined} />
    </PlanAvatarContext.Provider>
  );
}
