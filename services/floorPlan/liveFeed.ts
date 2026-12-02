/**
 * Live feed: the plan's headcount, meals and on-the-day arrivals come from Plajah Evites (RSVPs) and Plajah ticketed
 * events (sales, tiers, check-ins) instead of being typed in.
 *
 * Pure metrics here (testable); fetching lives in liveFeedClient.ts. Planner rules applied:
 *   - "Yes" RSVPs count adults + kids; "maybe" converts at ~50%; waitlist doesn't count until promoted.
 *   - No-shows: free RSVPs 10-20% (we use 12%), paid tickets 3-8% (5%). Seat target = expected arrivals + a small
 *     buffer (2% or 2 seats, whichever is more) for vendors' plus-ones and late adds; never below confirmed paid.
 *   - Event day: checked-in tickets (+ evite "yes" if the host marks arrivals) vs seats and occupant load = room fill.
 * The sources never overwrite a hand-set guest count silently: the panel shows the drift and the planner applies it
 * (or turns on auto-sync, which re-lays-out only AUTO items — locked and hand-placed items stay).
 */
import type { FloorPlan } from './model';
import type { Guest } from './seating';
import { seatsAt } from './layout';

export interface PlanLinks { eviteId?: string; eventId?: string; autoSync?: boolean }

export interface RsvpLite { id: string; name: string; status: 'yes' | 'maybe' | 'no' | 'waitlist'; adults: number; kids: number; answers?: Record<string, string>; note?: string }
export interface QuestionLite { id: string; label: string }
export interface TierLite { id: string; name: string; quantity: number; sold: number; priceCents: number }
export interface AttendeeLite { id: string; name: string; tierId?: string; tierName?: string; quantity?: number; status?: string; checkedInAt?: number }

export interface EviteSnapshot { id: string; title: string; startsAt?: number; venueName?: string; address?: string; capacity?: number | null; rsvps: RsvpLite[]; questions: QuestionLite[] }
export interface TicketSnapshot { id: string; title: string; startsAt?: number; venueName?: string; address?: string; capacity?: number; totalSold: number; tiers: TierLite[]; attendees: AttendeeLite[] }

export interface LiveMetrics {
  confirmed: number;          // yes headcount + tickets sold
  maybes: number;
  waitlist: number;
  declined: number;
  ticketsSold: number;
  ticketCapacity?: number;
  expected: number;           // after maybe conversion and no-shows
  seatTarget: number;
  seatsOnPlan: number;
  seatDelta: number;          // seats on plan − seat target (negative = short)
  checkedIn: number;
  roomFillPct: number | null; // checked-in vs seats (event day)
  meals: Record<string, number>;
  dietary: Record<string, number>;
  byTier: { name: string; sold: number; quantity: number }[];
  kids: number;
  sources: string[];
  updatedAt: number;
}

export const MAYBE_RATE = 0.5;
export const NO_SHOW_FREE = 0.12;
export const NO_SHOW_PAID = 0.05;

const MEAL_Q = /meal|entr[eé]e|dinner|menu|food choice/i;
const DIET_Q = /diet|allerg|restriction|vegan|vegetarian|gluten|kosher|halal/i;

function tally(into: Record<string, number>, key: string | undefined, n: number) {
  const k = (key || '').trim(); if (!k || /^(none|no|n\/a|-)$/i.test(k)) return;
  const label = k.length > 40 ? k.slice(0, 40) : k;
  into[label] = (into[label] || 0) + n;
}

export function computeLiveMetrics(plan: FloorPlan, evite?: EviteSnapshot | null, tickets?: TicketSnapshot | null, now = Date.now()): LiveMetrics {
  const meals: Record<string, number> = {}, dietary: Record<string, number> = {};
  let yes = 0, maybes = 0, waitlist = 0, declined = 0, kids = 0;
  if (evite) {
    const mealQ = evite.questions.find(q => MEAL_Q.test(q.label)), dietQ = evite.questions.find(q => DIET_Q.test(q.label));
    for (const r of evite.rsvps) {
      const n = Math.max(1, (r.adults || 0) + (r.kids || 0));
      if (r.status === 'yes') {
        yes += n; kids += r.kids || 0;
        tally(meals, mealQ ? r.answers?.[mealQ.id] : undefined, Math.max(1, r.adults || 1));
        tally(dietary, dietQ ? r.answers?.[dietQ.id] : undefined, 1);
      } else if (r.status === 'maybe') maybes += n;
      else if (r.status === 'waitlist') waitlist += n;
      else declined += n;
    }
  }
  const ticketsSold = tickets ? Math.max(tickets.totalSold, tickets.attendees.reduce((s, a) => s + (a.quantity || 1), 0)) : 0;
  const checkedIn = tickets ? tickets.attendees.filter(a => a.status === 'USED' || a.checkedInAt).reduce((s, a) => s + (a.quantity || 1), 0) : 0;
  const confirmed = yes + ticketsSold;
  const expected = Math.round(yes * (1 - NO_SHOW_FREE) + maybes * MAYBE_RATE * (1 - NO_SHOW_FREE) + ticketsSold * (1 - NO_SHOW_PAID));
  const seatTarget = Math.max(ticketsSold, expected + Math.max(2, Math.ceil(expected * 0.02)));
  const seatsOnPlan = plan.items.reduce((n, i) => n + seatsAt(i), 0);
  const sources = [evite ? `Evite “${evite.title}”` : '', tickets ? `Tickets “${tickets.title}”` : ''].filter(Boolean);
  return {
    confirmed, maybes, waitlist, declined, ticketsSold, ticketCapacity: tickets?.capacity, expected, seatTarget, seatsOnPlan,
    seatDelta: seatsOnPlan - seatTarget, checkedIn, roomFillPct: checkedIn && seatsOnPlan ? Math.round((checkedIn / seatsOnPlan) * 100) : null,
    meals, dietary, kids, sources, updatedAt: now,
    byTier: (tickets?.tiers || []).map(t => ({ name: t.name, sold: t.sold, quantity: t.quantity })),
  };
}

/** Should the plan follow the feed? Only when the drift is real (≥ 4 seats or 3%), so it doesn't thrash. */
export function needsResync(m: LiveMetrics, plan: FloorPlan): boolean {
  const d = Math.abs(m.seatTarget - plan.brief.guestCount);
  return m.sources.length > 0 && d >= Math.max(4, Math.ceil(plan.brief.guestCount * 0.03));
}

/** Seating guests from RSVPs (each party keeps together; +1s named "<Name> guest") and ticket holders (VIP tiers flagged). */
export function guestsFromFeed(evite?: EviteSnapshot | null, tickets?: TicketSnapshot | null): Guest[] {
  const out: Guest[] = [];
  if (evite) {
    const mealQ = evite.questions.find(q => MEAL_Q.test(q.label));
    for (const r of evite.rsvps.filter(x => x.status === 'yes')) {
      const n = Math.max(1, (r.adults || 0) + (r.kids || 0));
      for (let k = 0; k < n; k++) out.push({
        id: `e_${r.id}_${k}`, name: k === 0 ? r.name : `${r.name} ${k < (r.adults || 1) ? 'guest' : 'child'}${n > 2 ? ` ${k}` : ''}`,
        party: `e_${r.id}`, group: 'Invited guests', meal: k === 0 ? r.answers?.[mealQ?.id || ''] : undefined, child: k >= (r.adults || 1),
        accessible: /wheelchair|mobility|accessib/i.test(r.note || ''),
      });
    }
  }
  if (tickets) for (const a of tickets.attendees) {
    const n = Math.max(1, a.quantity || 1), tier = a.tierName || tickets.tiers.find(t => t.id === a.tierId)?.name || 'Ticket holders';
    for (let k = 0; k < n; k++) out.push({ id: `t_${a.id}_${k}`, name: k === 0 ? a.name : `${a.name} guest ${k}`, party: `t_${a.id}`, group: tier, vip: /vip|sponsor|patron|table/i.test(tier) });
  }
  return out;
}

/** Event details the RFQ / plan should inherit from the linked sources (date, venue, address). */
export function eventFacts(evite?: EviteSnapshot | null, tickets?: TicketSnapshot | null) {
  const s = tickets || evite;
  return s ? { title: s.title, startsAt: s.startsAt, venueName: s.venueName, address: s.address } : null;
}
