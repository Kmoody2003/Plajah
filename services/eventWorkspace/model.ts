/**
 * Event Workspace — one record per event that ties every Plajah system together, from a kids' party to a 500-guest
 * gala: the invitation (Evites), tickets (ticketed events), production (Event Production), the room booking (Elevate
 * facilities), floor plans (Floor Plan Builder), vendors and quote requests, contracts (Tela Sign), the budget with
 * actuals, the timeline and the run of show. Pure logic here; Firestore lives in store.ts.
 *
 * Principles
 *  - Link, don't copy: the workspace stores ids of the source records; facts (date, venue, headcount) are resolved
 *    from them in a fixed priority order, so editing the invite or the ticketed event updates the workspace.
 *  - Scale-aware: small personal events get the friendly Evite playbook; professional events get planner milestones
 *    (venue contract, vendor RFQs, final count, floor plan to venue, insurance, run of show). Same model, different
 *    template.
 *  - Tasks complete themselves from real data where possible ("invite sent" when the evite is live, "floor plan
 *    approved" when a client approves a version, "quotes requested" when RFQs went out) — the planner only ticks what
 *    the system can't see.
 */
import { EVENT_GUIDES } from '../floorPlan/knowledge';
import type { EventType } from '../floorPlan/model';

export type WorkspaceRole = 'OWNER' | 'PLANNER' | 'CLIENT' | 'VENUE' | 'VENDOR' | 'CREW';
export type EventScale = 'PERSONAL' | 'PROFESSIONAL';
export type WorkspaceStatus = 'PLANNING' | 'CONFIRMED' | 'LIVE' | 'DONE' | 'CANCELLED';

export interface WorkspaceLinks {
  eviteId?: string;
  ticketEventId?: string;
  /** Event Production Studio production id (artist / production side). */
  productionId?: string;
  elevate?: { orgId: string; reservationId: string };
  reviewRoomId?: string;
  chatRoomId?: string;
}

export interface BudgetLine {
  id: string;
  category: string;            // 'Venue', 'Catering', 'Rentals & décor', 'Entertainment', …
  label: string;
  vendor?: string;
  estimateCents: number;
  /** Contracted amount once a quote is accepted. */
  contractCents?: number;
  paidCents: number;
  dueAt?: number;              // next payment due
  /** Kept in sync from the floor plan's materials list (not editable by hand). */
  fromPlan?: boolean;
}

export interface WorkspaceTask {
  id: string;
  title: string;
  area: string;                // Plan · Guests · Place · Food · Fun · Vendors · Day of · After · Legal
  dueAt?: number;
  owner?: string;
  done: boolean;
  doneAt?: number;
  /** Completed by the system from a source (see autoComplete). */
  auto?: AutoRule;
  custom?: boolean;
}

export type AutoRule = 'INVITE_SENT' | 'TICKETS_ON_SALE' | 'VENUE_SET' | 'DATE_SET' | 'PLAN_CREATED' | 'PLAN_APPROVED' | 'PLAN_CHECKS_PASS'
  | 'QUOTES_SENT' | 'HEADCOUNT_FINAL' | 'CONTRACTS_SIGNED' | 'BUDGET_SET' | 'SEATING_DONE';

export interface RunOfShowItem { id: string; at: number; what: string; owner?: string; durationMin?: number }

export interface ContractRef { id: string; envelopeId: string; title: string; party: string; status: 'DRAFT' | 'SENT' | 'COMPLETED' | 'DECLINED' | 'VOIDED' | 'EXPIRED'; amountCents?: number; updatedAt: number }

export interface EventWorkspace {
  id: string;
  ownerUid: string;
  memberUids: string[];
  roles: Record<string, WorkspaceRole>;
  title: string;
  type: EventType;
  scale: EventScale;
  status: WorkspaceStatus;
  startsAt?: number;
  endsAt?: number;
  timezone?: string;
  venue?: { name?: string; address?: string };
  guestTarget?: number;
  budgetTargetCents?: number;
  links: WorkspaceLinks;
  planIds: string[];
  budget: BudgetLine[];
  tasks: WorkspaceTask[];
  runOfShow: RunOfShowItem[];
  contracts: ContractRef[];
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

/** What the linked sources say (fetched by the client; any may be missing). */
export interface SourceFacts {
  evite?: { title?: string; startsAt?: number; endsAt?: number; venueName?: string; address?: string; status?: string; headcount?: number };
  tickets?: { title?: string; startsAt?: number; endsAt?: number; venueName?: string; address?: string; status?: string; sold?: number; capacity?: number };
  production?: { title?: string; date?: string; venue?: string; city?: string; capacity?: number };
  plan?: { guestCount: number; seats: number; checksPass: boolean; approved: boolean; quotesSent: number; estimateCents: number; seatedGuests: number };
  contractsSigned?: number;
}

const PERSONAL_TYPES: EventType[] = ['BIRTHDAY', 'SHOWER', 'GRADUATION', 'OTHER'];

export function defaultScale(type: EventType, guests = 0): EventScale {
  return PERSONAL_TYPES.includes(type) && guests <= 60 ? 'PERSONAL' : 'PROFESSIONAL';
}

const DAY = 86400_000;
const tid = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);

/** Personal timeline (weeks before) — the friendly version the Evite playbooks use, extended with floor plan + rentals. */
const PERSONAL_STEPS: [number, string, string, AutoRule?][] = [
  [6, 'Plan', 'Pick the date and time', 'DATE_SET'],
  [6, 'Place', 'Choose the place', 'VENUE_SET'],
  [5, 'Plan', 'Set a budget', 'BUDGET_SET'],
  [4, 'Guests', 'Send the invite', 'INVITE_SENT'],
  [3, 'Place', 'Sketch the layout (tables, food, fun zone)', 'PLAN_CREATED'],
  [3, 'Food', 'Ask guests about allergies in the RSVP'],
  [2, 'Food', 'Order food, cake and drinks'],
  [2, 'Vendors', 'Reserve rentals (tables, chairs, linens)', 'QUOTES_SENT'],
  [2, 'Fun', 'Plan activities, music and a photo spot'],
  [1, 'Guests', 'Nudge anyone who hasn’t replied'],
  [1, 'Guests', 'Confirm the final headcount', 'HEADCOUNT_FINAL'],
  [0, 'Day of', 'Set up 1–2 hours early'],
  [-1, 'After', 'Send thank-yous and share the photo pool'],
];

/** Professional milestones (weeks before) — what planners run for weddings, galas, corporate events. */
const PRO_STEPS: [number, string, string, AutoRule?][] = [
  [52, 'Plan', 'Set the date, guest estimate and budget', 'BUDGET_SET'],
  [48, 'Place', 'Book the venue and sign its contract', 'VENUE_SET'],
  [40, 'Vendors', 'Book caterer, photographer and entertainment'],
  [30, 'Place', 'Create the floor plan', 'PLAN_CREATED'],
  [26, 'Vendors', 'Request rental, linen and décor quotes', 'QUOTES_SENT'],
  [20, 'Legal', 'Sign vendor contracts', 'CONTRACTS_SIGNED'],
  [16, 'Guests', 'Send invitations / open ticket sales', 'INVITE_SENT'],
  [12, 'Legal', 'Insurance (liability, liquor) and permits'],
  [8, 'Place', 'Floor plan approved by client and venue', 'PLAN_APPROVED'],
  [6, 'Place', 'Floor plan passes fire, ADA and service checks', 'PLAN_CHECKS_PASS'],
  [4, 'Day of', 'Draft the run of show and vendor load-in schedule'],
  [2, 'Guests', 'Final headcount to caterer and rentals', 'HEADCOUNT_FINAL'],
  [2, 'Guests', 'Seating chart and escort cards', 'SEATING_DONE'],
  [1, 'Vendors', 'Confirm every vendor: arrival, contact, balance due'],
  [0, 'Day of', 'Walk the room with the venue manager; check exits'],
  [-1, 'After', 'Settle final invoices, thank vendors, send survey'],
];

export function templateTasks(scale: EventScale, type: EventType, startsAt?: number): WorkspaceTask[] {
  const steps = scale === 'PERSONAL' ? PERSONAL_STEPS : PRO_STEPS;
  const guide = EVENT_GUIDES[type];
  const out: WorkspaceTask[] = steps.map(([w, area, title, auto]) => ({ id: `t-${tid(title)}`, title, area, done: false, auto, dueAt: startsAt ? startsAt - w * 7 * DAY : undefined }));
  // Event-type musts as tasks (e.g. "Dance floor in front of the couple") for professional events.
  if (scale === 'PROFESSIONAL' && guide) for (const m of guide.musts.slice(0, 4)) out.push({ id: `t-must-${tid(m)}`, title: m, area: 'Place', done: false, dueAt: startsAt ? startsAt - 8 * 7 * DAY : undefined });
  return out.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
}

/** Resolve the facts the workspace shows, in priority order: ticketed event › invitation › production › workspace. */
export function resolveFacts(ws: EventWorkspace, src: SourceFacts) {
  const t = src.tickets, e = src.evite, p = src.production;
  const startsAt = t?.startsAt || e?.startsAt || (p?.date ? Date.parse(p.date) || undefined : undefined) || ws.startsAt;
  const venueName = t?.venueName || e?.venueName || p?.venue || ws.venue?.name;
  const address = t?.address || e?.address || (p?.city ? p.city : undefined) || ws.venue?.address;
  const confirmed = (e?.headcount || 0) + (t?.sold || 0);
  return {
    title: ws.title || t?.title || e?.title || p?.title || 'Untitled event',
    startsAt, endsAt: t?.endsAt || e?.endsAt || ws.endsAt, venueName, address,
    confirmed, capacity: t?.capacity || p?.capacity,
    guestTarget: ws.guestTarget || src.plan?.guestCount || (confirmed || undefined),
  };
}

/** Which tasks the system can mark done from the sources. */
export function autoComplete(tasks: WorkspaceTask[], ws: EventWorkspace, src: SourceFacts, now = Date.now()): WorkspaceTask[] {
  const f = resolveFacts(ws, src);
  const met: Record<AutoRule, boolean> = {
    DATE_SET: !!f.startsAt,
    VENUE_SET: !!f.venueName || !!ws.links.elevate,
    BUDGET_SET: !!ws.budgetTargetCents,
    INVITE_SENT: src.evite?.status === 'live' || src.evite?.status === 'closed' || ['PUBLISHED', 'ON_SALE', 'SOLD_OUT'].includes(src.tickets?.status || ''),
    TICKETS_ON_SALE: ['ON_SALE', 'SOLD_OUT'].includes(src.tickets?.status || ''),
    PLAN_CREATED: ws.planIds.length > 0,
    PLAN_APPROVED: !!src.plan?.approved,
    PLAN_CHECKS_PASS: !!src.plan?.checksPass,
    QUOTES_SENT: (src.plan?.quotesSent || 0) > 0,
    HEADCOUNT_FINAL: !!f.startsAt && f.startsAt - now <= 14 * DAY && !!src.plan && src.plan.seats >= (f.guestTarget || 0) && (f.guestTarget || 0) > 0,
    CONTRACTS_SIGNED: (src.contractsSigned || 0) > 0 || ws.contracts.some(c => c.status === 'COMPLETED'),
    SEATING_DONE: (src.plan?.seatedGuests || 0) > 0,
  };
  return tasks.map(t => (t.auto && !t.done && met[t.auto] ? { ...t, done: true, doneAt: now } : t));
}

export interface BudgetRollup { estimateCents: number; contractCents: number; paidCents: number; dueCents: number; targetCents: number; overBy: number; nextDue?: BudgetLine; byCategory: { category: string; estimateCents: number; paidCents: number }[] }

export function budgetRollup(ws: EventWorkspace, now = Date.now()): BudgetRollup {
  const lines = ws.budget;
  const committed = (l: BudgetLine) => l.contractCents ?? l.estimateCents;
  const estimateCents = lines.reduce((n, l) => n + l.estimateCents, 0);
  const contractCents = lines.reduce((n, l) => n + committed(l), 0);
  const paidCents = lines.reduce((n, l) => n + l.paidCents, 0);
  const cats = new Map<string, { estimateCents: number; paidCents: number }>();
  for (const l of lines) { const c = cats.get(l.category) || { estimateCents: 0, paidCents: 0 }; c.estimateCents += committed(l); c.paidCents += l.paidCents; cats.set(l.category, c); }
  const nextDue = lines.filter(l => l.dueAt && l.dueAt >= now - DAY && committed(l) > l.paidCents).sort((a, b) => a.dueAt! - b.dueAt!)[0];
  const targetCents = ws.budgetTargetCents || 0;
  return { estimateCents, contractCents, paidCents, dueCents: Math.max(0, contractCents - paidCents), targetCents, overBy: targetCents ? Math.max(0, contractCents - targetCents) : 0, nextDue, byCategory: [...cats.entries()].map(([category, v]) => ({ category, ...v })) };
}

/** Replace the plan-sourced budget line with the floor plan's current materials estimate (rentals & décor). */
export function syncPlanBudget(ws: EventWorkspace, estimateCents: number): BudgetLine[] {
  const rest = ws.budget.filter(l => !l.fromPlan);
  const prior = ws.budget.find(l => l.fromPlan);
  return [{ id: 'plan-materials', category: 'Rentals & décor', label: 'Floor plan materials (rentals, linens, décor, staff)', estimateCents, contractCents: prior?.contractCents, paidCents: prior?.paidCents || 0, dueAt: prior?.dueAt, fromPlan: true }, ...rest];
}

export interface Readiness { score: number; missing: { label: string; area: string }[]; overdue: WorkspaceTask[]; thisWeek: WorkspaceTask[]; daysToGo: number | null }

export function readiness(ws: EventWorkspace, src: SourceFacts, now = Date.now()): Readiness {
  const f = resolveFacts(ws, src);
  const missing: Readiness['missing'] = [];
  if (!f.startsAt) missing.push({ label: 'Set the date', area: 'Plan' });
  if (!f.venueName) missing.push({ label: 'Choose the venue', area: 'Place' });
  if (!ws.links.eviteId && !ws.links.ticketEventId) missing.push({ label: 'Create the invitation or ticket page', area: 'Guests' });
  if (!ws.planIds.length) missing.push({ label: 'Create the floor plan', area: 'Place' });
  else if (src.plan && !src.plan.checksPass) missing.push({ label: 'Fix floor plan safety / fit issues', area: 'Place' });
  if (src.plan && f.guestTarget && src.plan.seats < f.guestTarget) missing.push({ label: `Seats short: ${src.plan.seats} for ${f.guestTarget}`, area: 'Place' });
  if (!ws.budgetTargetCents) missing.push({ label: 'Set a budget', area: 'Plan' });
  if (ws.scale === 'PROFESSIONAL' && !ws.contracts.some(c => c.status === 'COMPLETED')) missing.push({ label: 'No signed contracts yet', area: 'Legal' });
  const r = budgetRollup(ws, now);
  if (r.overBy > 0) missing.push({ label: `Over budget by $${Math.round(r.overBy / 100).toLocaleString()}`, area: 'Plan' });
  const open = ws.tasks.filter(t => !t.done);
  const overdue = open.filter(t => t.dueAt && t.dueAt < now);
  const thisWeek = open.filter(t => t.dueAt && t.dueAt >= now && t.dueAt - now <= 7 * DAY);
  const doneShare = ws.tasks.length ? ws.tasks.filter(t => t.done).length / ws.tasks.length : 0;
  const score = Math.max(0, Math.min(100, Math.round(doneShare * 60 + (1 - Math.min(1, missing.length / 6)) * 40 - overdue.length * 3)));
  return { score, missing, overdue, thisWeek, daysToGo: f.startsAt ? Math.ceil((f.startsAt - now) / DAY) : null };
}

export function newWorkspace(ownerUid: string, init: { title: string; type: EventType; startsAt?: number; guestTarget?: number; scale?: EventScale; links?: WorkspaceLinks; venue?: EventWorkspace['venue'] }, now = Date.now()): EventWorkspace {
  const scale = init.scale || defaultScale(init.type, init.guestTarget);
  return {
    id: '', ownerUid, memberUids: [ownerUid], roles: { [ownerUid]: 'OWNER' }, title: init.title, type: init.type, scale, status: 'PLANNING',
    startsAt: init.startsAt, guestTarget: init.guestTarget, venue: init.venue, links: init.links || {}, planIds: [],
    budget: [], tasks: templateTasks(scale, init.type, init.startsAt), runOfShow: defaultRunOfShow(init.type, init.startsAt), contracts: [],
    createdAt: now, updatedAt: now,
  };
}

/** A starting run of show anchored to the start time (minutes relative to doors). Planners edit it. */
export function defaultRunOfShow(type: EventType, startsAt?: number): RunOfShowItem[] {
  if (!startsAt) return [];
  const at = (min: number) => startsAt + min * 60_000;
  const wedding: [number, string, string][] = [[-240, 'Rentals & décor load-in', 'Rentals'], [-120, 'Florals and linens set', 'Décor'], [-60, 'Vendor walkthrough; exits clear', 'Planner'], [0, 'Doors / cocktail hour', 'Venue'], [60, 'Grand entrance', 'DJ'], [75, 'Dinner service', 'Catering'], [135, 'Toasts', 'DJ'], [150, 'First dance; dance floor opens', 'DJ'], [210, 'Cake cutting', 'Catering'], [300, 'Last call', 'Bar'], [330, 'Send-off; strike begins', 'Planner']];
  const gala: [number, string, string][] = [[-300, 'Staging & AV load-in', 'AV'], [-180, 'Rentals, linens and décor set', 'Rentals'], [-60, 'Sound check; walkthrough', 'AV'], [0, 'Doors, registration & silent auction', 'Registration'], [60, 'Seating; welcome remarks', 'Emcee'], [75, 'Dinner service', 'Catering'], [120, 'Program & live auction', 'Emcee'], [180, 'Dancing', 'Band'], [240, 'Close; strike', 'Planner']];
  const party: [number, string, string][] = [[-90, 'Set up tables, food and decorations', 'Host'], [0, 'Guests arrive', 'Host'], [45, 'Activities / games', 'Host'], [90, 'Food and cake', 'Host'], [150, 'Goodbyes and favors', 'Host']];
  const rows = type === 'WEDDING' || type === 'QUINCEANERA' || type === 'MITZVAH' ? wedding : type === 'GALA' || type === 'FUNDRAISER' || type === 'CORPORATE' || type === 'CONFERENCE' ? gala : party;
  return rows.map(([m, what, owner], i) => ({ id: `ros-${i}`, at: at(m), what, owner }));
}

export const ROLE_CAN: Record<WorkspaceRole, { edit: boolean; budget: boolean; invite: boolean }> = {
  OWNER: { edit: true, budget: true, invite: true },
  PLANNER: { edit: true, budget: true, invite: true },
  CLIENT: { edit: false, budget: true, invite: false },
  VENUE: { edit: false, budget: false, invite: false },
  VENDOR: { edit: false, budget: false, invite: false },
  CREW: { edit: false, budget: false, invite: false },
};
