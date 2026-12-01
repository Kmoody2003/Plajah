/**
 * Fixer — allow-listed, reversible repairs on a person's OWN data, run from inside their support ticket.
 *
 * The flow (routes/support.ts):
 *   1. Aria notices a repair fits (category + the person's words) and asks for a dry run: `preview(uid)`.
 *      A preview writes nothing and lists exactly what would change.
 *   2. She offers it in the chat. Nothing happens until the person taps "Fix it".
 *   3. On confirm the preview runs again; if it no longer matches what they saw, they see the new one first.
 *      Then `apply(uid)` runs and returns undo data, which is kept on the ticket (`repairs[]`) and in the
 *      audit log (`supportRepairAudit`).
 *   4. The person or the owner can undo it from the ticket: `undo(uid, undoData)`.
 *
 * Rules every repair runs under (`repairPolicy`):
 *   - checkAction('fixer', 'run_repair') and the Fixer charter is live;
 *   - no repair may list a FORBIDDEN_ACTIONS action: no money, no delete, no settings or permission change;
 *   - only the caller's own uid, only on their own ticket, only personal data (never an org's);
 *   - escalated tickets (or ones a person holds) never repair;
 *   - per-ticket, per-person-per-day and platform-per-day limits.
 *
 * Only repairs that are real against existing code are listed. Left out on purpose:
 *   - resend email verification: an email can't be unsent, and the app already has a resend button;
 *   - re-run a video transcode: costs money per run and can't be undone;
 *   - clear a stuck Drive upload: reservations already expire after 24 h (drive/uploads RESERVATION_TTL_MS),
 *     so there is nothing stuck to clear;
 *   - autosave re-sync: lives in the browser, not on the server.
 *
 * Pure apart from the injected env — safe in node tests and the support lab.
 */
import { checkAction } from '../crew/crewPolicy';
import { charterFor } from '../crew/crewRoster';
import { FORBIDDEN_ACTIONS } from '../crew/crewTypes';
import { listFolder, restoreItem, trashItem, type LibraryDeps } from '../drive/library';
import { applySubscription, entryOf, hasLiveKind, LIVE_STATUSES, targetsFor, type GrantTarget, type StripeSubLike, type SubEntry } from '../payments/planGrants';
import { catalogItem } from '../payments/planCatalog';
import { REPAIR_UNDO_WINDOW_MS } from './ticketCore';
import type { RepairId, RepairOffer, RepairPreview, RepairTarget, SupportTicket, TicketCategory, TicketRepair } from './supportTypes';

type Doc = Record<string, any>;
const DAY = 86_400_000;

export const REPAIR_LIMITS = {
  /** Repairs one person may apply per day. */
  perUserDay: 5,
  /** Repairs on one ticket, ever. */
  perTicket: 3,
  /** Repairs across the platform per day — a runaway loop stops here. */
  globalDay: 300,
  /** How long the person may undo a repair themselves. The owner may undo any time. */
  undoWindowMs: REPAIR_UNDO_WINDOW_MS,
  /** An offer older than this must be previewed again before it can apply. */
  offerTtlMs: 2 * 3600_000,
};

export class RepairError extends Error {
  constructor(msg: string, public status = 409) { super(msg); }
}

export type StripeSub = StripeSubLike & { metadata?: Record<string, string> | null };

/** Read-only view of Stripe. There is deliberately no way to cancel, charge or refund through it. */
export interface StripeSubReader {
  retrieve(id: string): Promise<StripeSub | null>;
  listForCustomer(customer: string): Promise<StripeSub[]>;
}

export interface RepairEnv {
  /** Firestore (server) for plan records. */
  store: { get(path: string): Promise<Doc | null>; patch(path: string, data: Doc): Promise<boolean> };
  /** Drive library deps; null when Drive is off on this server. */
  drive?: LibraryDeps | null;
  stripe?: StripeSubReader | null;
  now: () => number;
}

export interface RepairDef {
  id: RepairId;
  /** Plain words, shown on the offer and in the history. */
  title: string;
  categories: TicketCategory[];
  /** The person's words that make this repair worth a dry run. */
  match: RegExp;
  /** What the repair does, checked against FORBIDDEN_ACTIONS. */
  actions: string[];
  available(env: RepairEnv): boolean;
  preview(uid: string, env: RepairEnv, target?: string): Promise<RepairPreview>;
  apply(uid: string, env: RepairEnv, target?: string): Promise<{ result: string; undo: Doc }>;
  undo(uid: string, env: RepairEnv, undo: Doc): Promise<{ result: string }>;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

const quote = (s: string) => `“${String(s).slice(0, 80)}”`;

export function humanSize(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = b / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} ${units[i]}`;
}

export function ago(ts: number, now: number): string {
  const d = Math.floor((now - ts) / DAY);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${d} days ago`;
}

// ── Repair: bring something back from your Drive trash ────────────────────────

const PERSONAL = { kind: 'u' as const };

async function trashTargets(uid: string, drive: LibraryDeps, now: number): Promise<RepairTarget[]> {
  const { items } = await listFolder(uid, PERSONAL, null, { trash: true }, drive);
  // Show what the person trashed, not every file that went along inside a trashed folder.
  const trashedFolders = new Map(items.filter(i => i.kind === 'folder').map(i => [i.id, i.trashedAt]));
  return items
    .filter(i => !(i.parentId && trashedFolders.has(i.parentId) && trashedFolders.get(i.parentId) === i.trashedAt))
    .sort((a, b) => Number(b.trashedAt) - Number(a.trashedAt))
    .slice(0, 8)
    .map(i => ({
      id: i.id, label: i.name,
      detail: `${i.kind === 'folder' ? 'Folder' : humanSize(i.size)} · trashed ${ago(Number(i.trashedAt), now)}`,
    }));
}

async function destinationOf(drive: LibraryDeps, itemId: string): Promise<string> {
  const doc = (await drive.store.get(`driveFiles/${itemId}`)) || (await drive.store.get(`driveFolders/${itemId}`));
  const parentId = doc?.parentId;
  if (!parentId) return 'the top of your Drive';
  const p = await drive.store.get(`driveFolders/${parentId}`);
  return p && !p.trashedAt ? `your ${quote(p.name)} folder` : 'the top of your Drive (its folder is gone)';
}

const driveTrashRestore: RepairDef = {
  id: 'drive_trash_restore',
  title: 'Bring a file back from your Drive trash',
  categories: ['content', 'bug', 'question', 'other'],
  match: /\b(trash(ed)?|deleted?|lost|missing|gone|disappeared|vanished|restore|recover|undelete|get (it|them) back|bring (it|them) back)\b/i,
  actions: ['read_drive_trash', 'restore_from_trash'],
  available: env => !!env.drive,
  async preview(uid, env, target) {
    const base = { repairId: this.id, title: this.title };
    if (!env.drive) return { ...base, ok: false, reason: 'Drive isn’t on for this server.', changes: [] };
    const targets = await trashTargets(uid, env.drive, env.now());
    if (!targets.length) return { ...base, ok: false, reason: 'Your Drive trash is empty, so what’s missing isn’t there.', changes: [] };
    if (!target) return { ...base, ok: true, changes: [], targets };
    const hit = targets.find(t => t.id === target);
    if (!hit) return { ...base, ok: false, reason: 'That item isn’t in your Drive trash any more.', changes: [], targets };
    const to = await destinationOf(env.drive, hit.id);
    return {
      ...base, ok: true, target: hit.id, targets,
      changes: [
        `Bring back ${quote(hit.label)} (${hit.detail}) to ${to}.`,
        'Its space counts as in use again instead of as trash.',
      ],
    };
  },
  async apply(uid, env, target) {
    if (!env.drive) throw new RepairError('Drive isn’t on for this server.', 503);
    if (!target) throw new RepairError('Pick what to bring back first.', 400);
    const p = await this.preview(uid, env, target);
    if (!p.ok || p.target !== target) throw new RepairError(p.reason || 'That item isn’t in your Drive trash any more.');
    const name = p.targets!.find(t => t.id === target)!.label;
    const r = await restoreItem(uid, PERSONAL, target, env.drive);
    const extra = r.count > 1 ? ` and the ${r.count - 1} item${r.count === 2 ? '' : 's'} inside it` : '';
    return { result: `Brought back ${quote(name)}${extra}.`, undo: { itemId: target, name } };
  },
  async undo(uid, env, undo) {
    if (!env.drive) throw new RepairError('Drive isn’t on for this server.', 503);
    const itemId = String(undo.itemId || '');
    const name = String(undo.name || 'the item');
    try {
      const r = await trashItem(uid, PERSONAL, itemId, env.drive);
      return { result: r.count ? `Moved ${quote(name)} back to the trash.` : `${quote(name)} was already in the trash.` };
    } catch (e: any) {
      if (e?.code === 'not_found') return { result: `${quote(name)} is no longer in your Drive, so there was nothing to undo.` };
      throw e;
    }
  },
};

// ── Repair: re-read Stripe to correct a plan that shows the wrong status ───────
//
// Store plans (Drive, Film, storage add-ons, Plajah Cloud) are granted by the Stripe webhook. If a webhook was
// missed, the record can say "canceled" while Stripe says "active" (or the other way). This re-reads Stripe —
// read only, never a charge, cancel or refund — and writes what Stripe says into the person's OWN records,
// using the same applySubscription the webhook uses. Org plans are an org's data, not the person's: not here.
// A fix that would leave two live base plans is a billing problem and goes to the owner instead.

const PLAN_RECORDS: GrantTarget[] = ['driveAccounts', 'genCloudAccounts'];
const RECORD_LABEL: Partial<Record<GrantTarget, string>> = { driveAccounts: 'Drive', genCloudAccounts: 'Plajah Cloud' };
const DUP_KIND: Partial<Record<GrantTarget, string>> = { driveAccounts: 'film' };

function planName(lines: { sku: string }[]): string {
  const names = lines.map(l => catalogItem(l.sku)?.name).filter(Boolean) as string[];
  return names.length ? names.join(' + ') : 'Your plan';
}
const describe = (e?: Partial<SubEntry> | null) =>
  !e ? 'not on your account' : `${e.status || 'unknown'}${e.cancelAtPeriodEnd && LIVE_STATUSES.includes(String(e.status)) ? ' (ends at period end)' : ''}`;

const sameEntry = (a: Partial<SubEntry> | undefined, b: SubEntry) =>
  !!a && a.status === b.status && !!a.cancelAtPeriodEnd === !!b.cancelAtPeriodEnd
  && JSON.stringify(a.lines || []) === JSON.stringify(b.lines || []);

interface PlanPlan {
  changes: string[];
  held: string[];
  /** record path → the fields to write */
  patches: Map<string, Doc>;
  before: Map<string, Doc | null>;
}

async function planResyncPlan(uid: string, env: RepairEnv): Promise<PlanPlan> {
  const stripe = env.stripe!;
  const now = env.now();
  const paths = PLAN_RECORDS.map(t => [t, `${t}/${uid}`] as const);
  const before = new Map<string, Doc | null>();
  for (const [, p] of paths) before.set(p, await env.store.get(p));

  // Every subscription we know of, plus every subscription on the person's Stripe customers.
  const known = new Set<string>(), customers = new Set<string>();
  for (const d of before.values()) for (const [id, e] of Object.entries((d?.subs && typeof d.subs === 'object' ? d.subs : {}) as Record<string, any>)) {
    if (/^sub_[A-Za-z0-9]+$/.test(id)) known.add(id);
    if (typeof e?.customer === 'string' && e.customer.startsWith('cus_')) customers.add(e.customer);
  }
  const subs = new Map<string, StripeSub>();
  for (const c of [...customers].slice(0, 3)) for (const s of await stripe.listForCustomer(c)) if (s?.id) subs.set(s.id, s);
  for (const id of [...known].slice(0, 10)) if (!subs.has(id)) { const s = await stripe.retrieve(id); if (s?.id) subs.set(s.id, s); }

  const working = new Map<string, Doc | null>(before);
  const patches = new Map<string, Doc>();
  const changes: string[] = [], held: string[] = [];
  for (const sub of subs.values()) {
    const meta = sub.metadata || {};
    if (meta.type !== 'plan_catalog' || meta.uid !== uid) continue; // only the caller's own store plans
    const entry = entryOf(sub, now);
    const wanted = new Set(targetsFor(entry.lines));
    for (const [target, path] of paths) {
      const doc = working.get(path) ?? null;
      const cur: SubEntry | undefined = doc?.subs?.[sub.id];
      if (!wanted.has(target) && !cur) continue;
      if (!cur && !LIVE_STATUSES.includes(entry.status)) continue; // an ended plan we never had: nothing to show
      if (sameEntry(cur, entry)) continue;
      const name = `${planName(entry.lines.length ? entry.lines : cur?.lines || [])} (${RECORD_LABEL[target]})`;
      const kind = DUP_KIND[target];
      if (LIVE_STATUSES.includes(entry.status) && kind && entry.lines.some(l => catalogItem(l.sku)?.kind === kind) && hasLiveKind(doc, [kind], sub.id)) {
        held.push(`${name}: Stripe shows a second live plan of the same kind. That’s a billing question, so Plajah’s owner will look.`);
        continue;
      }
      const next = applySubscription(target, doc, sub.id, entry);
      working.set(path, { ...(doc || {}), ...next });
      patches.set(path, { ...(patches.get(path) || {}), ...next });
      changes.push(`${name}: your account shows ${describe(cur)}, Stripe says ${describe(entry)}. Set it to ${describe(entry)}.`);
    }
  }
  return { changes, held, patches, before };
}

const planResync: RepairDef = {
  id: 'plan_resync',
  title: 'Match your plan to what Stripe says',
  categories: ['billing', 'account', 'content', 'bug'],
  match: /\b(plan|subscription|subscribed|upgrade[ds]?|storage|film|tier|plajah cloud)\b[\s\S]{0,80}\b(wrong|still|missing|not (active|showing|working|there|updated|applied)|shows?|says|free|expired|canceled|cancelled|didn'?t (go through|update|change|apply|work))\b|\b(paid|bought|purchased|upgraded)\b[\s\S]{0,80}\b(but|still|not|isn'?t|doesn'?t|no)\b/i,
  actions: ['read_stripe_subscription', 'correct_plan_record'],
  available: env => !!env.stripe,
  async preview(uid, env) {
    const base = { repairId: this.id, title: this.title };
    if (!env.stripe) return { ...base, ok: false, reason: 'Stripe isn’t connected on this server.', changes: [] };
    const p = await planResyncPlan(uid, env);
    if (!p.changes.length) {
      return { ...base, ok: false, changes: [], reason: p.held.length ? p.held.join(' ') : 'Your plan already matches what Stripe says, so there’s nothing for me to correct.' };
    }
    return { ...base, ok: true, changes: [...p.changes, 'Nothing is charged, cancelled or refunded — this only updates what Plajah shows.', ...p.held] };
  },
  async apply(uid, env) {
    if (!env.stripe) throw new RepairError('Stripe isn’t connected on this server.', 503);
    const p = await planResyncPlan(uid, env);
    if (!p.changes.length) throw new RepairError('Your plan already matches what Stripe says.');
    const records: { path: string; prev: Doc; wrote: number }[] = [];
    for (const [path, patch] of p.patches) {
      const was = p.before.get(path) || {};
      const prev = Object.fromEntries(Object.keys(patch).map(k => [k, was[k] === undefined ? null : was[k]]));
      if (!(await env.store.patch(path, patch))) {
        // Put back what was already written so a half-applied repair never sticks.
        for (const r of records) await env.store.patch(r.path, r.prev);
        throw new RepairError('I couldn’t save the change — nothing was changed.', 502);
      }
      records.push({ path, prev, wrote: Number(patch.updatedAt) || 0 });
    }
    return { result: `Updated your plan to match Stripe: ${p.changes.map(c => c.split(':')[0]).join(', ')}.`, undo: { records } };
  },
  async undo(uid, env, undo) {
    const records: { path: string; prev: Doc; wrote: number }[] = Array.isArray(undo.records) ? undo.records as any : [];
    const allowed = new Set(PLAN_RECORDS.map(t => `${t}/${uid}`));
    if (records.some(r => !allowed.has(r.path))) throw new RepairError('This undo isn’t for your account.', 403);
    // If Stripe (or the owner) changed the record since, putting the old state back would undo THAT. Hand it over instead.
    for (const r of records) {
      const cur = await env.store.get(r.path);
      if (Number(cur?.updatedAt) !== Number(r.wrote)) throw new RepairError('Your plan has changed since this repair, so undoing it now could put back something wrong. Plajah’s owner can sort it out.');
    }
    for (const r of records) if (!(await env.store.patch(r.path, r.prev))) throw new RepairError('I couldn’t save the undo — try again.', 502);
    return { result: 'Put your plan record back the way it was before the repair.' };
  },
};

// ── Registry ─────────────────────────────────────────────────────────────────

export const REPAIRS: readonly RepairDef[] = [driveTrashRestore, planResync];
export const repairById = (id: string): RepairDef | undefined => REPAIRS.find(r => r.id === id);

// ── Policy ───────────────────────────────────────────────────────────────────

export type RepairCheck = { ok: boolean; reason?: string };

/** The Fixer may run repairs at all: charter allows it, charter is live, no repair does anything forbidden. */
export function fixerReady(): RepairCheck {
  const c = checkAction('fixer', 'run_repair');
  if (!c.ok) return c;
  if (charterFor('fixer')?.status !== 'live') return { ok: false, reason: 'The Fixer isn’t switched on yet.' };
  return { ok: true };
}

export function repairActionsAllowed(r: RepairDef): RepairCheck {
  const bad = r.actions.find(a => (FORBIDDEN_ACTIONS as readonly string[]).includes(a));
  return bad ? { ok: false, reason: `No crew member may ${bad.replace(/_/g, ' ')}.` } : { ok: true };
}

export interface UsageDoc { day?: string; applies?: number }
export const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);
export const usedToday = (u: UsageDoc | null | undefined, now: number) => (u?.day === dayOf(now) ? Number(u.applies) || 0 : 0);
export const bumpUsage = (u: UsageDoc | null | undefined, now: number): UsageDoc => ({ day: dayOf(now), applies: usedToday(u, now) + 1 });

/** Whether this ticket may have this repair run on it by `uid`. Limits are checked only when `usage` is given. */
export function repairPolicy(o: {
  ticket: SupportTicket; uid: string; anonymous?: boolean; repair: RepairDef | undefined; env: RepairEnv;
  usage?: { user: UsageDoc | null; global: UsageDoc | null };
}): RepairCheck {
  const ready = fixerReady();
  if (!ready.ok) return ready;
  const { ticket: t, repair: r } = o;
  if (!r) return { ok: false, reason: 'I can’t do that repair.' };
  const allowed = repairActionsAllowed(r);
  if (!allowed.ok) return allowed;
  if (!r.available(o.env)) return { ok: false, reason: 'That repair isn’t available on this server.' };
  if (!o.uid || o.anonymous || t.uid !== o.uid) return { ok: false, reason: 'Repairs only run on your own account, from your own ticket.' };
  if (t.escalation || t.holder === 'owner') return { ok: false, reason: 'A person is handling this ticket, so I won’t change anything myself.' };
  if (!t.active) return { ok: false, reason: 'This ticket is closed. Start a new one and I’ll look again.' };
  if (!r.categories.includes(t.category)) return { ok: false, reason: 'That repair doesn’t fit this problem.' };
  if (o.usage) {
    const now = o.env.now();
    if ((t.repairs || []).length >= REPAIR_LIMITS.perTicket) return { ok: false, reason: 'I’ve already made a few changes on this ticket, so a person should look before I try anything else.' };
    if (usedToday(o.usage.user, now) >= REPAIR_LIMITS.perUserDay) return { ok: false, reason: 'That’s as many repairs as I can run for you today. Try again tomorrow, or ask for a person.' };
    if (usedToday(o.usage.global, now) >= REPAIR_LIMITS.globalDay) return { ok: false, reason: 'Repairs are paused for today. Plajah’s owner has been told.' };
  }
  return { ok: true };
}

/**
 * The repair Aria should offer after the person's latest message, if any: right category, their words match,
 * not already done or on offer on this ticket, and the dry run finds something to change.
 */
export async function findOffer(t: SupportTicket, latest: string, uid: string, env: RepairEnv, repairs: readonly RepairDef[] = REPAIRS): Promise<RepairOffer | null> {
  const text = `${latest} ${t.messages.length <= 2 ? t.subject : ''}`;
  for (const r of repairs) {
    if (!r.match.test(text)) continue;
    if (!repairPolicy({ ticket: t, uid, repair: r, env }).ok) continue;
    if (t.repairOffer?.repairId === r.id) continue;
    if ((t.repairs || []).some(x => x.repairId === r.id && x.status === 'applied')) continue;
    let preview: RepairPreview;
    try { preview = await r.preview(uid, env); } catch { continue; }
    if (!preview.ok) continue;
    return { repairId: r.id, title: r.title, preview, at: env.now() };
  }
  return null;
}

/** Aria's words when she offers a repair. The card under it shows the exact changes. */
export function offerLine(o: RepairOffer): string {
  const what = o.title.charAt(0).toLowerCase() + o.title.slice(1);
  return o.preview.targets && !o.preview.target
    ? `I can help with that myself: ${what}. Pick what you want back below and I’ll show you exactly what changes before anything happens. Nothing changes until you tap Fix it, and you can undo it from this ticket.`
    : `I can fix this myself: ${what}. Here’s exactly what would change — nothing happens until you tap Fix it, and you can undo it from this ticket.`;
}

let seq = 0;
export function newRepairRecord(o: { repair: RepairDef; target?: string; changes: string[]; result: string; undo: Doc; now: number }): TicketRepair {
  seq = (seq + 1) % 1e6;
  return {
    id: `r${o.now.toString(36)}${seq.toString(36)}`, repairId: o.repair.id, title: o.repair.title,
    ...(o.target ? { target: o.target } : {}), changes: o.changes.slice(0, 10), result: o.result,
    status: 'applied', appliedAt: o.now, undo: o.undo,
  };
}

/** May this person (not the owner) still undo it? */
export const personCanUndo = (r: TicketRepair, now: number) => r.status === 'applied' && now - r.appliedAt < REPAIR_LIMITS.undoWindowMs;
