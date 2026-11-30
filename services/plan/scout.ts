// Plajah Plan — the scout. Looks at what's coming (Post Man calendar, meetings, tasks without a project) and
// decides which of them are real work Plajah can start, then shapes the Plan project + tasks for it.
// Pure. The launcher (components/plan/workLauncher.ts) saves them and opens the apps.

import { addDays, blankProject, blankTask, fromYmd, newPlanId, toYmd, type PlanProject, type PlanState, type PlanTask } from './model';
import { calSourceKey, SCOUT_LAYERS, type CalEventLike } from './calendarBridge';
import { AUTO_SETUP_CONFIDENCE, inferWorkKit, type WorkKit } from './intent';

export interface ScoutFind {
  key: string;                  // project sourceKey — 'cal:<event>' or 'task:<taskId>'
  from: { kind: 'calendar' | 'task'; id: string; label: string; when: string | null };
  kit: WorkKit;
  auto: boolean;                // confident enough to set up without asking
}

/** Keys already set up (or set up and then deleted — the person said no, so never again). */
export function handledKeys(state: PlanState): Set<string> {
  const s = new Set<string>();
  for (const p of Object.values(state.projects)) if (p.sourceKey) s.add(p.sourceKey);
  return s;
}

export function scout(opts: { events: CalEventLike[]; state: PlanState; now: Date; horizonDays?: number; uid: string }): ScoutFind[] {
  const { events, state, now, uid } = opts;
  const horizon = now.getTime() + (opts.horizonDays ?? 45) * 86_400_000;
  const since = now.getTime() - 86_400_000;
  const done = handledKeys(state);
  const out: ScoutFind[] = [];
  const seen = new Set<string>();

  for (const e of events) {
    if (!SCOUT_LAYERS.has(e.layer) || e.start < since || e.start > horizon) continue;
    const key = calSourceKey(e);
    if (done.has(key) || seen.has(key)) continue;
    // Recurring events expand to many occurrences with the same id — one project for the series.
    seen.add(key);
    const when = toYmd(new Date(e.start));
    const kit = inferWorkKit({ title: e.title, notes: e.notes, dueDate: when });
    if (kit) out.push({ key, from: { kind: 'calendar', id: e.id, label: e.title, when }, kit, auto: kit.confidence >= AUTO_SETUP_CONFIDENCE });
  }

  // Tasks that arrived without a project (meeting action items, chat "add to plan", quick adds).
  for (const t of Object.values(state.tasks)) {
    if (t.deleted || t.projectId || t.status === 'done' || t.ownerUid !== uid) continue;
    const key = `task:${t.id}`;
    if (done.has(key)) continue;
    const kit = inferWorkKit({ title: t.title, notes: t.notes, dueDate: t.dueDate });
    if (kit) out.push({ key, from: { kind: 'task', id: t.id, label: t.title, when: t.dueDate }, kit, auto: kit.confidence >= AUTO_SETUP_CONFIDENCE });
  }
  return out.sort((a, b) => (a.from.when ?? '9999') < (b.from.when ?? '9999') ? -1 : 1);
}

/** Deterministic project id for a source key (FNV-1a, two lanes). */
export function projectIdFor(uid: string, key: string): string {
  const lane = (seed: number) => { let h = seed >>> 0; for (const ch of `${uid}|${key}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36).padStart(7, '0'); };
  return `pk${lane(2166136261)}${lane(0x9e3779b9)}${lane(0x85ebca6b)}`;
}

/** The Plan project + tasks for a find. When it came from a task, that task joins the project. */
export function planDocsFor(find: ScoutFind, uid: string, state: PlanState, now = Date.now()): { project: PlanProject; tasks: PlanTask[] } {
  const { kit } = find;
  const anchor = find.from.when ? fromYmd(find.from.when) : null;
  const project = blankProject(uid, {
    id: projectIdFor(uid, find.key),   // same event → same project on every device, so two devices can't double it
    name: kit.projectName, color: kit.color, dueDate: find.from.when,
    // kind:id must rebuild the same sourceKey after the server sanitizes it (model.ts) — that is the dedup key
    source: { kind: find.key.split(':')[0], id: find.key.split(':').slice(1).join(':'), label: find.from.label },
    sourceKey: find.key, links: [],
  }, now);
  const today = toYmd(new Date(now));
  const tasks = kit.tasks.map((k, i) => {
    let due: string | null = anchor ? toYmd(addDays(anchor, -(k.before ?? 0))) : null;
    if (due && due < today) due = today;            // never create work that is already late
    return blankTask(uid, {
      id: newPlanId('t'), projectId: project.id, title: k.title, dueDate: due, order: now + i,
      checklist: (k.checklist ?? []).map(text => ({ id: newPlanId('c'), text, done: false })),
      source: { kind: 'kit', label: kit.why, id: `${project.id}:${i}${k.app ? `:${k.app}` : ''}` }, sourceKey: `kit:${project.id}:${i}${k.app ? `:${k.app}` : ''}`,
    }, now);
  });
  if (find.from.kind === 'task') {
    const t = state.tasks[find.from.id];
    if (t) tasks.unshift({ ...t, projectId: project.id, updatedAt: now });
  }
  return { project, tasks };
}
