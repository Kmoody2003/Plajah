// massIntentionsCore — Mass intentions and stipends (Catholic), commemoration lists (Orthodox).
//
// Rules (Code of Canon Law; each is a parish/diocese setting with this default — CANONIST GATE before launch):
// - One stipend-bearing ("applied") intention per Mass (c. 948). Extra intentions without a stipend may be
//   remembered, but are not the applied intention.
// - A collective Mass (several stipends, one Mass) only when every donor was told and agreed, at most twice a
//   week per celebrant, and the celebrant keeps only one diocesan stipend; the rest go to the ordinary
//   (decree Mos iugiter, 1991).
// - A priest who celebrates more than once a day keeps one stipend that day (three on Christmas); the others go
//   to purposes the ordinary sets (c. 951).
// - A priest may accept a smaller offering than the diocesan amount (c. 952). Never flagged as an error.
// Money: stipends go straight to the parish's restricted Mass Intentions fund. Plajah never holds them.

import { weekday, addDays, type ISO } from './liturgicalCalendar';

export interface MassSlot { id: string; iso: ISO; time: string; celebrantId: string; collective?: boolean; language?: string }
export interface MassIntention {
  id: string;
  slotId?: string;              // unscheduled when empty
  forName: string;              // "Mary Kowalski"
  deceased: boolean;
  requestedBy: string;          // name shown in the bulletin ("Requested by the Kowalski family")
  stipendCents?: number;        // 0 / undefined = no stipend
  collectiveConsent?: boolean;  // donor agreed to a collective Mass
}
export type IssueCode = 'one-stipend' | 'collective-consent' | 'collective-limit' | 'unknown-slot';
export interface ScheduleIssue { code: IssueCode; slotId?: string; intentionId?: string; message: string }
export interface Forward { celebrantId: string; iso: ISO; cents: number; reason: 'collective' | 'bination' }

const hasStipend = (i: MassIntention) => (i.stipendCents || 0) > 0;
/** Monday-based week key, for "twice a week". */
export function weekKey(iso: ISO): ISO { const wd = weekday(iso); return addDays(iso, -((wd + 6) % 7)); }

export function validateSchedule(slots: MassSlot[], intentions: MassIntention[], opts: { stipendCents: number; collectivePerWeek?: number }): { issues: ScheduleIssue[]; forward: Forward[]; keptCents: Record<string, number> } {
  const issues: ScheduleIssue[] = [];
  const forward: Forward[] = [];
  const kept: Record<string, number> = {};
  const bySlot = new Map<string, MassIntention[]>();
  const slotIds = new Set(slots.map(s => s.id));
  for (const i of intentions) {
    if (!i.slotId) continue;
    if (!slotIds.has(i.slotId)) { issues.push({ code: 'unknown-slot', intentionId: i.id, message: `Intention for ${i.forName} points at a Mass that no longer exists.` }); continue; }
    bySlot.set(i.slotId, [...(bySlot.get(i.slotId) || []), i]);
  }
  const perWeek = new Map<string, number>();
  // What each Mass yields to its celebrant before the per-day rule.
  const dayTakes = new Map<string, { slot: MassSlot; cents: number }[]>();
  for (const s of [...slots].sort((a, b) => (a.iso + a.time).localeCompare(b.iso + b.time))) {
    const paid = (bySlot.get(s.id) || []).filter(hasStipend);
    let take = 0;
    if (s.collective) {
      for (const i of paid) if (!i.collectiveConsent) issues.push({ code: 'collective-consent', slotId: s.id, intentionId: i.id, message: `${i.requestedBy} has not agreed to a collective Mass for ${i.forName}.` });
      const wk = `${s.celebrantId}|${weekKey(s.iso)}`;
      const n = (perWeek.get(wk) || 0) + 1; perWeek.set(wk, n);
      if (n > (opts.collectivePerWeek ?? 2)) issues.push({ code: 'collective-limit', slotId: s.id, message: `More than ${opts.collectivePerWeek ?? 2} collective Masses in one week for this celebrant.` });
      const total = paid.reduce((t, i) => t + (i.stipendCents || 0), 0);
      take = Math.min(total, opts.stipendCents);
      if (total > take) forward.push({ celebrantId: s.celebrantId, iso: s.iso, cents: total - take, reason: 'collective' });
    } else {
      if (paid.length > 1) issues.push({ code: 'one-stipend', slotId: s.id, message: `${paid.length} intentions with a stipend on one Mass. Keep one; move the others to another Mass or mark the Mass collective with every donor's agreement.` });
      take = paid[0]?.stipendCents || 0;
    }
    const k = `${s.celebrantId}|${s.iso}`;
    dayTakes.set(k, [...(dayTakes.get(k) || []), { slot: s, cents: take }]);
  }
  for (const [k, list] of dayTakes) {
    const [celebrantId, iso] = k.split('|');
    const keepN = iso.slice(5) === '12-25' ? 3 : 1;
    const paid = list.filter(x => x.cents > 0);
    paid.slice(0, keepN).forEach(x => { kept[celebrantId] = (kept[celebrantId] || 0) + x.cents; });
    const extra = paid.slice(keepN).reduce((t, x) => t + x.cents, 0);
    if (extra > 0) forward.push({ celebrantId, iso, cents: extra, reason: 'bination' });
  }
  return { issues, forward, keptCents: kept };
}

/** Masses from `fromIso` that have no applied intention yet, soonest first. */
export function openMasses(slots: MassSlot[], intentions: MassIntention[], fromIso: ISO): MassSlot[] {
  const taken = new Set(intentions.filter(i => i.slotId && hasStipend(i)).map(i => i.slotId));
  return slots.filter(s => s.iso >= fromIso && (s.collective || !taken.has(s.id))).sort((a, b) => (a.iso + a.time).localeCompare(b.iso + b.time));
}

/** Bulletin line: "Sat 5:00 PM — † Mary Kowalski (req. by the Kowalski family)". */
export function bulletinLine(slot: MassSlot, list: MassIntention[]): string {
  const day = new Date(slot.iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
  const [h, m] = slot.time.split(':').map(Number);
  const t = `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  const names = list.length ? list.map(i => `${i.deceased ? '† ' : ''}${i.forName}${i.requestedBy ? ` (req. by ${i.requestedBy})` : ''}`).join('; ') : 'For the people of the parish';
  return `${day} ${t} — ${names}`;
}

// ── Orthodox commemoration lists (names read at the Proskomedia and litanies) ──
export interface CommemorationName { name: string; living: boolean; until?: ISO; requestedBy?: string }
/** Living and departed names to read on a date (names with `until` drop off after it). */
export function commemorationList(names: CommemorationName[], iso: ISO): { living: string[]; departed: string[] } {
  const active = names.filter(n => !n.until || n.until >= iso);
  const uniq = (xs: string[]) => [...new Set(xs.map(x => x.trim()).filter(Boolean))];
  return { living: uniq(active.filter(n => n.living).map(n => n.name)), departed: uniq(active.filter(n => !n.living).map(n => n.name)) };
}
