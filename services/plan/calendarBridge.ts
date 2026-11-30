// Plajah Plan ⇄ The Post Man calendar — one picture of your time.
//   • Plan tasks with a date show on the Post Man calendar as the "Plan" layer (tap → the task in Plan).
//   • Post Man events (yours, Google, meetings, org calendars) show inside Plan's Calendar view, and the
//     scout reads them to set up the work they imply (services/plan/scout.ts).
// Pure: shapes only. The Post Man's CalendarEvent type is mirrored structurally so this file needs no Firebase.

import { fromYmd, type PlanProject, type PlanTask } from './model';

/** What Plan needs to know about a calendar event (a subset of services/postman/calendarService CalendarEvent). */
export interface CalEventLike {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  notes?: string;
  location?: string;
  layer: string;
  source?: string;
  sourceKey?: string;
  readOnly?: boolean;
  kindLabel?: string;
}

/** A Post Man event as Plan draws it: a read-only chip on a day. */
export interface PlanCalChip { id: string; title: string; ymd: string; time: string | null; layer: string; allDay: boolean; start: number }

const pad = (n: number) => String(n).padStart(2, '0');
const ymdOf = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const hhmmOf = (t: number) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** Layers Plan shows from the Post Man (others' releases etc. stay in the Post Man). */
export const PLAN_VISIBLE_LAYERS = new Set(['mine', 'google', 'events', 'learning', 'worship']);
/** Layers the scout reads for work to set up — only the person's own time, never other people's releases. */
export const SCOUT_LAYERS = new Set(['mine', 'google', 'learning']);

export function calEventsToChips(events: CalEventLike[]): PlanCalChip[] {
  return events
    .filter(e => PLAN_VISIBLE_LAYERS.has(e.layer))
    .map(e => ({ id: e.id, title: e.title, ymd: ymdOf(e.start), time: e.allDay ? null : hhmmOf(e.start), layer: e.layer, allDay: e.allDay, start: e.start }))
    .sort((a, b) => a.start - b.start);
}

/** Plan tasks → Post Man "plan" layer events. Done tasks and undated tasks stay in Plan. */
export function planTasksToCalEvents(tasks: PlanTask[], projects: PlanProject[], uid?: string): Array<CalEventLike & { open: { kind: 'navigate'; target: string; params: Record<string, string> } }> {
  const proj = new Map(projects.filter(p => !p.deleted).map(p => [p.id, p]));
  return tasks
    .filter(t => !t.deleted && t.dueDate && t.status !== 'done' && (!uid || t.ownerUid === uid || t.assigneeUids.includes(uid)))
    .map(t => {
      const day = fromYmd(t.dueDate!);
      let start = day.getTime(), end = start + 86_400_000, allDay = true;
      if (t.dueTime) { const [h, m] = t.dueTime.split(':').map(Number); start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime(); end = start + 30 * 60_000; allDay = false; }
      const p = t.projectId ? proj.get(t.projectId) : undefined;
      return {
        id: `plan:${t.id}`, title: t.title, start, end, allDay, layer: 'plan', source: 'platform', readOnly: true,
        sourceKey: `plan:${t.id}`, kindLabel: p ? `Plan · ${p.name}` : 'Plan',
        notes: [t.progress?.label, t.notes].filter(Boolean).join('\n') || undefined,
        open: { kind: 'navigate' as const, target: 'PLAN', params: { taskId: t.id } },
      };
    });
}

/** Stable key the scout stamps on a project so one event is only ever set up once (deleted projects count). */
export const calSourceKey = (e: Pick<CalEventLike, 'id' | 'sourceKey'>) => `cal:${(e.sourceKey ?? e.id).replace(/[^A-Za-z0-9_:.-]/g, '_').slice(0, 190)}`;
