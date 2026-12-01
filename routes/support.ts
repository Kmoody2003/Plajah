// Plajah Support — Aria answers, Support Desk files and triages, the owner handles what Aria may not.
//
// People (signed in, guests included):
//   POST /chat                 {ticketId?, text, context?}   new ticket or a reply on one of yours → {ticket, reply}
//   GET  /mine                                               your tickets, newest first
//   GET  /mine/:id                                           one ticket (marks Aria's/owner's replies read)
//   POST /mine/:id/resolve     {solved: true}                you confirm it's fixed
// Signed out (rate-limited):
//   POST /guest                {email, name?, text, context?} a ticket from someone who can't sign in → {ref, reply}
// Owner / platform admins:
//   GET  /admin/queue?view=active|done                       tickets + counts
//   GET  /admin/tickets/:id                                  full ticket incl. trace (marks read)
//   POST /admin/tickets/:id/reply  {text, internal?, status?, giveBackToAria?}
//   POST /admin/tickets/:id/update {status?, priority?, category?}
//   GET  /admin/kb · PUT /admin/kb {articles}                help articles Aria answers from
//   GET  /admin/intake                                       user bug reports + login failures not yet ticketed
//   POST /admin/intake/ticket  {kind: 'error'|'login', id}   make a ticket from one
//
// State: `supportTickets/{id}`, `supportDesk/kb`, `supportDesk/usage` — server-only docs (no client rule
// matches them). Every Aria action goes through crewPolicy.checkAction('support_desk', …).
//
// Mounted in server.ts as: app.use('/api/support', apiLimiter, express.json({ limit: '96kb' }), createSupportRouter({...}))
import { Router, type Request, type Response } from 'express';
import { fsGet, fsPatch, fsQuery, fsSet, verifyIdTokenDetailed } from '../services/firebaseAdminRest';
import { checkAction } from '../services/crew/crewPolicy';
import { createGeminiLane, geminiConfigured, laneModel, type LaneFn } from '../services/ai/geminiLane';
import { ariaReply } from '../services/support/ariaSupport';
import { STARTER_ARTICLES, cleanArticles } from '../services/support/knowledge';
import {
  addMessage, applyModelHints, byUpdatedDesc, cleanContext, cleanText, createTicket, escalate, message, normalizeTicket,
  ownerReply, setStatus, ticketDoc, toView, userReply,
} from '../services/support/ticketCore';
import { priorityRank } from '../services/support/triage';
import type { HelpArticle, SupportTicket, TicketCategory, TicketPriority, TicketStatus } from '../services/support/supportTypes';

export interface SupportStore {
  get(path: string): Promise<Record<string, any> | null>;
  patch(path: string, data: Record<string, unknown>): Promise<boolean>;
  /** Replace the whole document (tickets are written whole so cleared fields really clear). */
  set(path: string, data: Record<string, unknown>): Promise<boolean>;
  query(collection: string, filters: { field: string; value: string | number | boolean; op?: 'EQUAL' | 'ARRAY_CONTAINS' | 'LESS_THAN_OR_EQUAL' }[], limit?: number, orderBy?: { field: string; direction: 'ASCENDING' | 'DESCENDING' }): Promise<Array<{ id: string; data: Record<string, any> }>>;
}
const adminStore: SupportStore = { get: fsGet, patch: fsPatch, set: fsSet, query: (c, f, l, o) => fsQuery(c, f, l, o) };

export interface Caller { uid: string; email: string; name: string; anonymous: boolean }

export interface SupportDeps {
  store?: SupportStore;
  caller?: (req: Request) => Promise<Caller | null>;
  isAdmin?: (req: Request) => Promise<boolean>;
  /** Aria's model. Defaults to the cloud text lane when configured; without one she replies from rules + articles. */
  model?: LaneFn | null;
  /** Tell the owner about an escalated ticket (in-app notification + email in server.ts). Fire-and-forget. */
  alertOwner?: (t: SupportTicket) => Promise<void> | void;
  /** Tell a person the owner replied on their ticket. Fire-and-forget. */
  notifyUser?: (uid: string, t: SupportTicket) => Promise<void> | void;
  now?: () => number;
  rand?: () => number;
}

const SUPPORT_MODEL_ENV = 'SUPPORT_AI_MODEL';
const DAILY_MODEL_CALLS = Number(process.env.SUPPORT_MODEL_DAILY || 2000);
const badId = (s: string) => !s || s.length > 64 || /[\/.]/.test(s);
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;

async function tokenCaller(req: Request): Promise<Caller | null> {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return null;
  const t = await verifyIdTokenDetailed(h.slice(7));
  if (!t) return null;
  return { uid: t.uid, email: String((t as any).email || ''), name: String((t as any).name || ''), anonymous: !!t.isAnonymous };
}

function windowLimiter(max: number, windowMs: number) {
  const hits = new Map<string, { start: number; n: number }>();
  return (key: string, now: number) => {
    const h = hits.get(key);
    if (!h || now - h.start > windowMs) { hits.set(key, { start: now, n: 1 }); if (hits.size > 5000) hits.delete(hits.keys().next().value as string); return true; }
    if (h.n >= max) return false;
    h.n += 1; return true;
  };
}

const STATUSES: TicketStatus[] = ['open', 'waiting_on_you', 'waiting_on_owner', 'resolved', 'closed'];
const PRIORITIES: TicketPriority[] = ['urgent', 'high', 'normal', 'low'];
const CATEGORIES: TicketCategory[] = ['bug', 'login', 'account', 'billing', 'content', 'safety', 'copyright', 'feature', 'question', 'other'];

/** Owner work first: held by the owner, then urgency, then unread, then most recent. */
export function queueOrder(a: SupportTicket, b: SupportTicket): number {
  return (Number(b.holder === 'owner') - Number(a.holder === 'owner'))
    || (priorityRank(b.priority) - priorityRank(a.priority))
    || (Number(b.unreadForOwner) - Number(a.unreadForOwner))
    || byUpdatedDesc(a, b);
}

export function createSupportRouter(deps: SupportDeps = {}): Router {
  const r = Router();
  const store = deps.store || adminStore;
  const caller = deps.caller || tokenCaller;
  const isAdmin = deps.isAdmin || (async () => false);
  const now = deps.now || Date.now;
  const model: LaneFn | null = deps.model !== undefined ? deps.model
    : geminiConfigured() ? createGeminiLane({ model: laneModel(SUPPORT_MODEL_ENV), temperature: 0.4, timeoutMs: 15_000 }) : null;
  const perUser = windowLimiter(30, 10 * 60_000);
  const perUserDay = windowLimiter(200, 86_400_000);
  const guestPerIp = windowLimiter(5, 60 * 60_000);
  const fail = (res: Response, status: number, error: string) => res.status(status).json({ error });
  const ipOf = (req: Request) => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  const fire = (p: unknown) => { Promise.resolve(p).catch(() => {}); };

  const loadTicket = async (id: string) => (badId(id) ? null : normalizeTicket(id, await store.get(`supportTickets/${id}`)));
  const saveTicket = (t: SupportTicket) => store.set(`supportTickets/${t.id}`, ticketDoc(t));

  async function loadArticles(): Promise<{ articles: HelpArticle[]; isDefault: boolean }> {
    const d = await store.get('supportDesk/kb').catch(() => null);
    return Array.isArray(d?.articles) ? { articles: d!.articles, isDefault: false } : { articles: STARTER_ARTICLES, isDefault: true };
  }

  /** One model call from today's shared budget. */
  async function takeModelCall(): Promise<boolean> {
    if (!model) return false;
    const day = new Date(now()).toISOString().slice(0, 10);
    const u = await store.get('supportDesk/usage').catch(() => null);
    const used = u?.day === day ? Number(u.calls) || 0 : 0;
    if (used >= DAILY_MODEL_CALLS) return false;
    await store.patch('supportDesk/usage', { day, calls: used + 1 }).catch(() => false);
    return true;
  }

  /** Aria answers the newest message on `t` and records it. */
  async function answer(t: SupportTicket, latest: string) {
    const wasHolder = t.holder;
    const articles = (await loadArticles()).articles;
    const allowModel = t.holder === 'aria' && checkAction('support_desk', 'answer_users').ok && await takeModelCall();
    const { reply, hints } = await ariaReply({ ticket: t, latest, articles, model, allowModel });
    if (hints) applyModelHints(t, hints);
    if (reply.escalated && t.holder !== 'owner') escalate(t, reply.escalated, now());
    addMessage(t, message('aria', reply.text, now(), { by: reply.by, ...(reply.cites.length ? { cites: reply.cites } : {}) }));
    if (t.holder === 'aria' && t.status === 'open' && reply.askResolved) setStatus(t, 'waiting_on_you', now());
    if (wasHolder !== 'owner' && t.holder === 'owner' && deps.alertOwner) fire(deps.alertOwner(t));
    return reply;
  }

  // ── People ────────────────────────────────────────────────────────────────

  r.post('/chat', async (req, res) => {
    const who = await caller(req);
    if (!who) return fail(res, 401, 'Sign in first — or use “Can’t sign in?” to reach us without an account.');
    const text = cleanText(req.body?.text);
    if (text.length < 2) return fail(res, 400, 'Tell me what’s going on.');
    const t0 = now();
    if (!perUser(who.uid, t0) || !perUserDay(who.uid, t0)) return fail(res, 429, 'That’s a lot of messages in a short time — give it a few minutes and try again.');
    if (!checkAction('support_desk', 'file_ticket').ok) return fail(res, 503, 'Support is paused right now.');

    let t: SupportTicket | null = null;
    const ticketId = cleanText(req.body?.ticketId, 64);
    if (ticketId) {
      t = await loadTicket(ticketId);
      if (!t || t.uid !== who.uid) return fail(res, 404, 'Ticket not found.');
      if (t.status === 'closed') return fail(res, 409, 'This ticket is closed — start a new one and I’ll pick it up.');
      userReply(t, text, t0);
    } else {
      t = createTicket({
        uid: who.uid, email: who.email || cleanText(req.body?.email, 200), name: who.name, text,
        context: cleanContext(req.body?.context), source: 'chat', now: t0, rand: deps.rand,
      }).ticket;
      if (t.holder === 'owner' && deps.alertOwner) fire(deps.alertOwner(t));
    }
    const reply = await answer(t, text);
    if (!(await saveTicket(t))) return fail(res, 502, 'I couldn’t save that — please try again.');
    res.json({ ticket: toView(t), reply });
  });

  r.get('/mine', async (req, res) => {
    const who = await caller(req);
    if (!who) return fail(res, 401, 'Sign in first.');
    const rows = await store.query('supportTickets', [{ field: 'uid', value: who.uid }], 100);
    const tickets = rows.map(x => normalizeTicket(x.id, x.data)).filter(Boolean) as SupportTicket[];
    tickets.sort(byUpdatedDesc);
    res.json({ tickets: tickets.slice(0, 50).map(toView) });
  });

  r.get('/mine/:id', async (req, res) => {
    const who = await caller(req);
    if (!who) return fail(res, 401, 'Sign in first.');
    const t = await loadTicket(String(req.params.id));
    if (!t || t.uid !== who.uid) return fail(res, 404, 'Ticket not found.');
    if (t.unreadForUser) { t.unreadForUser = false; await store.patch(`supportTickets/${t.id}`, { unreadForUser: false }); }
    res.json({ ticket: toView(t) });
  });

  r.post('/mine/:id/resolve', async (req, res) => {
    const who = await caller(req);
    if (!who) return fail(res, 401, 'Sign in first.');
    const t = await loadTicket(String(req.params.id));
    if (!t || t.uid !== who.uid) return fail(res, 404, 'Ticket not found.');
    if (req.body?.solved !== true) return fail(res, 400, 'Send solved: true, or just reply to keep it open.');
    if (t.active) {
      addMessage(t, message('system', 'You marked this solved.', now()));
      addMessage(t, message('aria', 'Glad that’s sorted. If it comes back, reply here and it reopens with everything we already know.', now(), { by: 'rules' }));
      t.unreadForUser = false;
      setStatus(t, 'resolved', now());
      if (!(await saveTicket(t))) return fail(res, 502, 'Could not save. Try again.');
    }
    res.json({ ticket: toView(t) });
  });

  r.post('/guest', async (req, res) => {
    const t0 = now();
    if (!guestPerIp(ipOf(req), t0)) return fail(res, 429, 'Too many requests from here — try again in an hour.');
    const email = cleanText(req.body?.email, 200);
    const text = cleanText(req.body?.text);
    if (!EMAIL_RE.test(email)) return fail(res, 400, 'Add an email so a person can write back to you.');
    if (text.length < 5) return fail(res, 400, 'Tell us what’s going on.');
    const { ticket: t } = createTicket({
      uid: null, email, name: cleanText(req.body?.name, 120), text, context: cleanContext(req.body?.context),
      source: 'guest', now: t0, rand: deps.rand,
    });
    // A guest can't come back to this chat, so it always goes to a person; Aria first answers what she can now.
    const escalatedAtCreate = t.holder === 'owner';
    const reply = await answer(t, text); // alerts the owner itself if Aria hands it over here
    let alert = escalatedAtCreate;
    if (t.holder !== 'owner') { escalate(t, 'not_sure', t0, 'Signed-out request — reply by email.'); alert = true; }
    if (!(await saveTicket(t))) return fail(res, 502, 'We couldn’t save that — please try again.');
    if (alert && deps.alertOwner) fire(deps.alertOwner(t));
    res.json({ ref: t.ref, reply: { ...reply, text: `${reply.text}\n\nYour reference is ${t.ref}. A person will write back to ${email}.` } });
  });

  // ── Owner / platform admins ───────────────────────────────────────────────

  async function adminGuard(req: Request, res: Response): Promise<Caller | null> {
    const who = await caller(req);
    if (!who || who.anonymous) { fail(res, 401, 'Sign in first.'); return null; }
    if (!(await isAdmin(req))) { fail(res, 403, 'Platform admins only.'); return null; }
    return who;
  }

  r.get('/admin/queue', async (req, res) => {
    if (!(await adminGuard(req, res))) return;
    const done = req.query.view === 'done';
    const rows = await store.query('supportTickets', [{ field: 'active', value: !done }], 300);
    const tickets = rows.map(x => normalizeTicket(x.id, x.data)).filter(Boolean) as SupportTicket[];
    tickets.sort(done ? byUpdatedDesc : queueOrder);
    const active = done ? [] : tickets;
    const counts = done ? undefined : {
      active: active.length,
      withOwner: active.filter(t => t.holder === 'owner').length,
      urgent: active.filter(t => t.priority === 'urgent').length,
      unread: active.filter(t => t.unreadForOwner).length,
      withAria: active.filter(t => t.holder === 'aria').length,
    };
    // The list carries no trace text; open a ticket for that.
    res.json({ tickets: tickets.slice(0, 200).map(t => ({ ...t, context: { view: t.context.view, feature: t.context.feature, platform: t.context.platform }, messages: t.messages.slice(-1) })), counts, model: !!model });
  });

  r.get('/admin/tickets/:id', async (req, res) => {
    if (!(await adminGuard(req, res))) return;
    const t = await loadTicket(String(req.params.id));
    if (!t) return fail(res, 404, 'Ticket not found.');
    if (t.unreadForOwner) { t.unreadForOwner = false; await store.patch(`supportTickets/${t.id}`, { unreadForOwner: false }); }
    res.json({ ticket: t });
  });

  r.post('/admin/tickets/:id/reply', async (req, res) => {
    if (!(await adminGuard(req, res))) return;
    const t = await loadTicket(String(req.params.id));
    if (!t) return fail(res, 404, 'Ticket not found.');
    const text = cleanText(req.body?.text);
    if (!text) return fail(res, 400, 'Write a reply.');
    const status = STATUSES.includes(req.body?.status) ? req.body.status as TicketStatus : undefined;
    const internal = req.body?.internal === true;
    ownerReply(t, text, now(), { status, internal, giveBackToAria: req.body?.giveBackToAria === true });
    if (!(await saveTicket(t))) return fail(res, 502, 'Could not save. Try again.');
    if (!internal && t.uid && deps.notifyUser) fire(deps.notifyUser(t.uid, t));
    res.json({ ticket: t });
  });

  r.post('/admin/tickets/:id/update', async (req, res) => {
    if (!(await adminGuard(req, res))) return;
    const t = await loadTicket(String(req.params.id));
    if (!t) return fail(res, 404, 'Ticket not found.');
    const b = req.body || {};
    if (b.status !== undefined) { if (!STATUSES.includes(b.status)) return fail(res, 400, 'Unknown status.'); setStatus(t, b.status, now()); }
    if (b.priority !== undefined) { if (!PRIORITIES.includes(b.priority)) return fail(res, 400, 'Unknown priority.'); t.priority = b.priority; }
    if (b.category !== undefined) { if (!CATEGORIES.includes(b.category)) return fail(res, 400, 'Unknown category.'); t.category = b.category; }
    if (b.holder === 'aria' || b.holder === 'owner') t.holder = b.holder;
    t.updatedAt = now();
    if (!(await saveTicket(t))) return fail(res, 502, 'Could not save. Try again.');
    res.json({ ticket: t });
  });

  r.get('/admin/kb', async (req, res) => {
    if (!(await adminGuard(req, res))) return;
    res.json(await loadArticles());
  });

  r.put('/admin/kb', async (req, res) => {
    if (!(await adminGuard(req, res))) return;
    const c = cleanArticles(req.body?.articles, now());
    if (!c.ok) return fail(res, 400, c.reason!);
    if (!(await store.patch('supportDesk/kb', { articles: c.articles, updatedAt: now() }))) return fail(res, 502, 'Could not save. Try again.');
    res.json({ articles: c.articles, isDefault: false });
  });

  r.get('/admin/intake', async (req, res) => {
    if (!(await adminGuard(req, res))) return;
    const t = now();
    const recent = { field: 'createdAt', value: t + 60_000, op: 'LESS_THAN_OR_EQUAL' as const };
    const desc = { field: 'createdAt', direction: 'DESCENDING' as const };
    const [errs, logins] = await Promise.all([
      store.query('errorReports', [recent], 300, desc).catch(() => []),
      store.query('loginIssues', [recent], 50, desc).catch(() => []),
    ]);
    const items = [
      ...errs.filter(e => e.data.source === 'user-report' && !e.data.ticketId).slice(0, 50).map(e => ({
        kind: 'error' as const, id: e.id, at: Number(e.data.createdAt) || 0, text: String(e.data.userMessage || e.data.message || '').slice(0, 500),
        who: String(e.data.userName || e.data.userEmail || 'Signed-in user'), view: String(e.data.currentView || ''), feature: String(e.data.context || ''),
      })),
      ...logins.filter(e => !e.data.ticketId).map(e => ({
        kind: 'login' as const, id: e.id, at: Number(e.data.createdAt) || 0, text: `${e.data.provider || 'sign-in'} failed: ${String(e.data.code || e.data.message || '').slice(0, 300)}`,
        who: String(e.data.email || 'Signed out'), view: 'sign-in', feature: '',
      })),
    ].sort((a, b) => b.at - a.at);
    res.json({ items });
  });

  r.post('/admin/intake/ticket', async (req, res) => {
    if (!(await adminGuard(req, res))) return;
    const kind = req.body?.kind === 'login' ? 'login' : req.body?.kind === 'error' ? 'error' : null;
    const id = cleanText(req.body?.id, 128);
    if (!kind || badId(id)) return fail(res, 400, 'kind and id are required.');
    const col = kind === 'login' ? 'loginIssues' : 'errorReports';
    const src = await store.get(`${col}/${id}`);
    if (!src) return fail(res, 404, 'Report not found.');
    if (src.ticketId) return fail(res, 409, 'Already a ticket.');
    const text = kind === 'login'
      ? `Sign-in failed with ${src.provider || 'a sign-in method'}: ${src.code || ''} ${src.message || ''}`.trim()
      : String(src.userMessage || src.message || 'Bug report');
    const { ticket: t } = createTicket({
      uid: src.userId ? String(src.userId) : null, email: String(src.userEmail || src.email || ''), name: String(src.userName || ''),
      text, source: 'intake', now: now(), rand: deps.rand, intakeRef: `${col}/${id}`,
      context: cleanContext({ view: src.currentView, url: src.url, userAgent: src.userAgent, viewport: src.viewport, feature: src.context, traceText: src.traceText, netFailures: src.netFailures }),
    });
    if (t.holder !== 'owner') escalate(t, 'not_sure', now(), 'Made from an earlier report.');
    if (!(await saveTicket(t))) return fail(res, 502, 'Could not save. Try again.');
    await store.patch(`${col}/${id}`, { ticketId: t.id });
    res.json({ ticket: t });
  });

  return r;
}
