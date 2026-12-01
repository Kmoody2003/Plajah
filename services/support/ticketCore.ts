/**
 * Support tickets — the state rules. Pure functions over a SupportTicket; the router loads, calls these,
 * and saves. Safe in node tests.
 */
import { escalationLine, maxPriority, refineCategory, triage, type Triage } from './triage';
import type {
  EscalationReason, MessageFrom, SupportTicket, TicketContext, TicketMessage, TicketRepair, TicketRepairView, TicketStatus, TicketView,
} from './supportTypes';

/** How long the person may undo a Fixer repair themselves (repairs.ts REPAIR_LIMITS.undoWindowMs). */
export const REPAIR_UNDO_WINDOW_MS = 30 * 86_400_000;
export function repairView(r: TicketRepair, now: number): TicketRepairView {
  const { undo, ...rest } = r;
  return { ...rest, canUndo: r.status === 'applied' && now - r.appliedAt < REPAIR_UNDO_WINDOW_MS };
}

export const MAX_MESSAGES = 120;
export const MAX_MESSAGE_CHARS = 4000;
/** After this many messages from the person without a fix, Aria hands over instead of looping. */
export const REPEAT_LIMIT = 6;

const REF_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O/1/I
export function newTicketIds(now: number, rand: () => number = Math.random): { id: string; ref: string } {
  let ref = '';
  for (let i = 0; i < 5; i++) ref += REF_ALPHABET[Math.floor(rand() * REF_ALPHABET.length)];
  return { id: `t${now.toString(36)}${ref.toLowerCase()}`, ref: `S-${ref}` };
}

export const cleanText = (v: unknown, max = MAX_MESSAGE_CHARS) =>
  String(v ?? '').replace(/\u0000/g, '').replace(/\r\n/g, '\n').trim().slice(0, max);

export function cleanContext(raw: any): TicketContext {
  if (!raw || typeof raw !== 'object') return {};
  const s = (v: unknown, n: number) => (v == null ? undefined : String(v).slice(0, n) || undefined);
  return {
    view: s(raw.view, 80), url: s(raw.url, 500), userAgent: s(raw.userAgent, 300), viewport: s(raw.viewport, 20),
    feature: s(raw.feature, 40), traceText: s(raw.traceText, 8000), appVersion: s(raw.appVersion, 40), platform: s(raw.platform, 40),
    netFailures: Array.isArray(raw.netFailures) ? raw.netFailures.slice(-25).map((x: unknown) => String(x).slice(0, 300)) : undefined,
  };
}

/** A short subject from the first message (until Aria or the owner gives a better one). */
export function subjectFrom(text: string): string {
  const first = text.split(/[\n.!?]/).map(x => x.trim()).find(Boolean) || 'Support request';
  return first.length > 70 ? `${first.slice(0, 67).trimEnd()}…` : first;
}

let msgSeq = 0;
export function message(from: MessageFrom, text: string, at: number, extra: Partial<TicketMessage> = {}): TicketMessage {
  msgSeq = (msgSeq + 1) % 1e6;
  return { id: `m${at.toString(36)}${msgSeq.toString(36)}`, from, text: cleanText(text), at, ...extra };
}

/** Append, keeping the first message (the original report) and the most recent ones. */
export function addMessage(t: SupportTicket, m: TicketMessage): void {
  t.messages.push(m);
  if (t.messages.length > MAX_MESSAGES) t.messages = [t.messages[0], ...t.messages.slice(-(MAX_MESSAGES - 1))];
  t.updatedAt = Math.max(t.updatedAt, m.at);
  if ((m.from === 'aria' || m.from === 'owner') && !m.internal) {
    t.unreadForUser = true;
    if (!t.firstResponseAt) t.firstResponseAt = m.at;
  }
  if (m.from === 'user') t.unreadForOwner = t.holder === 'owner';
}

export function setStatus(t: SupportTicket, status: TicketStatus, now: number): void {
  t.status = status;
  t.active = status !== 'resolved' && status !== 'closed';
  if (!t.active) t.resolvedAt = now; else delete t.resolvedAt;
  t.updatedAt = Math.max(t.updatedAt, now);
}

export function createTicket(o: {
  uid: string | null; email: string; name: string; text: string; context?: TicketContext;
  source: SupportTicket['source']; now: number; rand?: () => number; intakeRef?: string;
}): { ticket: SupportTicket; triage: Triage } {
  const text = cleanText(o.text);
  const tri = triage(text);
  const { id, ref } = newTicketIds(o.now, o.rand);
  const ticket: SupportTicket = {
    id, ref, uid: o.uid, email: cleanText(o.email, 200), name: cleanText(o.name, 120),
    subject: subjectFrom(text), category: o.context?.feature && !tri.escalate && tri.category === 'other' ? 'feature' : tri.category,
    priority: tri.priority, status: 'open', active: true, holder: 'aria',
    messages: [], context: o.context || {}, unreadForUser: false, unreadForOwner: false,
    createdAt: o.now, updatedAt: o.now, source: o.source, ...(o.intakeRef ? { intakeRef: o.intakeRef } : {}),
  };
  addMessage(ticket, message('user', text, o.now));
  if (tri.escalate) escalate(ticket, tri.escalate, o.now);
  return { ticket, triage: tri };
}

/** Hand the ticket to a person. Never downgrades an existing escalation's urgency. */
export function escalate(t: SupportTicket, reason: EscalationReason, now: number, note = ''): void {
  if (!t.escalation) t.escalation = { reason, at: now, note: cleanText(note, 500) };
  t.holder = 'owner';
  delete t.repairOffer; // a person holds it now: the Fixer changes nothing on its own
  t.unreadForOwner = true;
  if (['self_harm', 'child_safety', 'account_takeover'].includes(reason)) t.priority = 'urgent';
  else if (['safety', 'money', 'legal', 'copyright'].includes(reason)) t.priority = maxPriority(t.priority, 'high');
  setStatus(t, 'waiting_on_owner', now);
}

/** A new message from the person. Re-triages it: a later message can raise priority or escalate. */
export function userReply(t: SupportTicket, text: string, now: number): Triage {
  const clean = cleanText(text);
  addMessage(t, message('user', clean, now));
  t.unreadForUser = false;
  const tri = triage(clean);
  t.priority = maxPriority(t.priority, tri.priority);
  if (t.category === 'other' && tri.category !== 'other') t.category = tri.category;
  if (tri.escalate && t.holder !== 'owner') escalate(t, tri.escalate, now);
  else if (t.holder === 'owner') { setStatus(t, 'waiting_on_owner', now); t.unreadForOwner = true; }
  else setStatus(t, 'open', now);
  return tri;
}

export function userMessageCount(t: SupportTicket): number {
  return t.messages.filter(m => m.from === 'user').length;
}

/** Apply a model's suggestions to an ordinary (not escalated) ticket. */
export function applyModelHints(t: SupportTicket, hints: { category?: unknown; subject?: unknown }): void {
  if (t.escalation) return;
  const refined = refineCategory({ category: t.category, priority: t.priority }, hints.category);
  t.category = refined.category;
  const subj = cleanText(hints.subject, 80);
  if (subj && userMessageCount(t) <= 2) t.subject = subj;
}

/** The owner (or later a support hire) replies or leaves an internal note. */
export function ownerReply(t: SupportTicket, text: string, now: number, opts: { status?: TicketStatus; internal?: boolean; giveBackToAria?: boolean } = {}): void {
  addMessage(t, message('owner', text, now, { by: 'person', ...(opts.internal ? { internal: true } : {}) }));
  t.unreadForOwner = false;
  if (opts.giveBackToAria) t.holder = 'aria';
  if (opts.status) setStatus(t, opts.status, now);
  else if (!opts.internal) setStatus(t, 'waiting_on_you', now);
}

export function whereLine(t: SupportTicket): string {
  if (t.status === 'resolved') return 'Solved. Reply if it comes back and it reopens.';
  if (t.status === 'closed') return 'Closed.';
  if (t.status === 'waiting_on_you') return 'Waiting on your reply.';
  if (t.holder === 'owner') {
    return t.priority === 'urgent'
      ? 'With Plajah’s owner — marked urgent, read first.'
      : 'With Plajah’s owner. Plajah is a small team, so a reply can take a day or two.';
  }
  return 'Aria is working on it.';
}

/** What the person may see: no internal notes, no trace, no contact fields. */
export function toView(t: SupportTicket, now: number = Date.now()): TicketView {
  return {
    id: t.id, ref: t.ref, subject: t.subject, category: t.category, status: t.status, holder: t.holder,
    messages: t.messages.filter(m => !m.internal).map(({ internal, ...m }) => m),
    unread: t.unreadForUser, createdAt: t.createdAt, updatedAt: t.updatedAt, where: whereLine(t),
    ...(t.repairOffer && t.holder === 'aria' && t.active ? { repairOffer: t.repairOffer } : {}),
    ...(t.repairs?.length ? { repairs: t.repairs.map(r => repairView(r, now)) } : {}),
  };
}

/** Lists show the newest activity first; urgent owner work first in the queue. */
export const byUpdatedDesc = (a: { updatedAt: number }, b: { updatedAt: number }) => b.updatedAt - a.updatedAt;

/** Normalise a stored doc into a ticket (tolerates missing fields from older writes). */
export function normalizeTicket(id: string, raw: Record<string, any> | null | undefined): SupportTicket | null {
  if (!raw || typeof raw !== 'object') return null;
  const status: TicketStatus = ['open', 'waiting_on_you', 'waiting_on_owner', 'resolved', 'closed'].includes(raw.status) ? raw.status : 'open';
  return {
    id, ref: String(raw.ref || id), uid: raw.uid ? String(raw.uid) : null, email: String(raw.email || ''), name: String(raw.name || ''),
    subject: String(raw.subject || 'Support request'), category: raw.category || 'other', priority: raw.priority || 'normal',
    status, active: status !== 'resolved' && status !== 'closed', holder: raw.holder === 'owner' ? 'owner' : 'aria',
    escalation: raw.escalation || undefined,
    messages: Array.isArray(raw.messages) ? raw.messages.slice(-MAX_MESSAGES) : [],
    context: raw.context && typeof raw.context === 'object' ? raw.context : {},
    unreadForUser: raw.unreadForUser === true, unreadForOwner: raw.unreadForOwner === true,
    createdAt: Number(raw.createdAt) || 0, updatedAt: Number(raw.updatedAt) || 0,
    firstResponseAt: raw.firstResponseAt || undefined, resolvedAt: raw.resolvedAt || undefined,
    source: raw.source === 'guest' || raw.source === 'intake' ? raw.source : 'chat', intakeRef: raw.intakeRef || undefined,
    repairOffer: raw.repairOffer && typeof raw.repairOffer === 'object' && raw.repairOffer.repairId ? raw.repairOffer : undefined,
    repairs: Array.isArray(raw.repairs) ? raw.repairs.filter((r: any) => r && r.id && r.repairId).slice(-20) : undefined,
  };
}

/** A ticket as a Firestore-safe plain object (no undefined values). */
export function ticketDoc(t: SupportTicket): Record<string, unknown> {
  return JSON.parse(JSON.stringify(t));
}

export { escalationLine };
