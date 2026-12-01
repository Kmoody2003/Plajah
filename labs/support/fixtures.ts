// Support lab: the real routes/support.ts router on an in-memory store with a few sample tickets and
// earlier reports. Loaded by support-lab.vite.config.mjs (ssrLoadModule). Sign-in is faked: the bearer
// token IS the uid; "kenne" is the platform admin.
import express from 'express';
import { createSupportRouter, type SupportDeps } from '../../routes/support';
import { createTicket, ownerReply, ticketDoc, addMessage, message, setStatus } from '../../services/support/ticketCore';
import { repairEnvFor, seedRepairWorld } from './repairWorld';

const HOUR = 3_600_000;

export function labApp(opts: { model?: SupportDeps['model'] } = {}) {
  const docs = new Map<string, Record<string, any>>();
  const now = Date.now();
  const put = (t: ReturnType<typeof createTicket>['ticket']) => docs.set(`supportTickets/${t.id}`, ticketDoc(t));

  // lab_user: one answered by the owner, one solved by Aria.
  const a = createTicket({ uid: 'lab_user', email: 'ann@example.com', name: 'Ann', text: 'I was charged twice for Plajah+ this month', source: 'chat', now: now - 26 * HOUR,
    context: { view: 'SETTINGS', platform: 'web', traceText: '14:02:11 view SETTINGS\n14:02:19 click Plans & billing\n14:02:20 net GET /api/billing/mine 200' } }).ticket;
  addMessage(a, message('aria', 'Anything involving money is checked by a person, never by me alone — I’ve handed this to Plajah’s owner with everything you told me, so you won’t have to explain it again.', now - 26 * HOUR + 2000, { by: 'rules' }));
  ownerReply(a, 'You’re right — the second charge was a duplicate. I’ve refunded it; it shows on your card in a few days.', now - 3 * HOUR);
  put(a);
  const b = createTicket({ uid: 'lab_user', email: 'ann@example.com', name: 'Ann', text: 'How do I add a passkey?', source: 'chat', now: now - 72 * HOUR }).ticket;
  addMessage(b, message('aria', 'This might help — Sign in with a passkey: Add one in Settings → Account & Security → Passkeys while you are signed in.', now - 72 * HOUR + 2000, { by: 'rules', cites: ['passkeys'] }));
  setStatus(b, 'resolved', now - 71 * HOUR);
  b.unreadForUser = false;
  put(b);
  // Someone else's urgent ticket for the admin queue.
  const c = createTicket({ uid: 'u_marcus', email: 'marcus@example.com', name: 'Marcus', text: 'Someone hacked my account and changed my email', source: 'chat', now: now - 40 * 60_000,
    context: { view: 'FEED', platform: 'android', netFailures: ['POST /api/auth/session 401'], traceText: '…' } }).ticket;
  put(c);
  const d = createTicket({ uid: 'u_grace', email: 'grace@example.com', name: 'Grace', text: 'The Tela editor goes blank when I paste an image', source: 'chat', now: now - 2 * HOUR, context: { view: 'TELA', platform: 'windows-app' } }).ticket;
  addMessage(d, message('aria', 'Thanks for telling me. I’ve filed this with the app’s recent activity attached, so whoever fixes it can see what happened. What were you trying to do when it went wrong, and what did you expect to happen?', now - 2 * HOUR + 2000, { by: 'rules' }));
  put(d);
  docs.set('errorReports/er_1', { source: 'user-report', userMessage: 'Upload stuck at 99% on my sermon video', userName: 'Pastor James', userId: 'u_james', createdAt: now - 5 * HOUR, currentView: 'VIDEO_MANAGER', traceText: 'net PUT /upload 504' });
  docs.set('loginIssues/li_1', { provider: 'google', code: 'auth/popup-blocked', email: 'dee@example.com', createdAt: now - 7 * HOUR });

  // The Fixer: lab_user has two files in their Drive trash and a Film plan that says canceled while "Stripe" says active.
  // Try: "I deleted my Easter sermon from my drive, can I get it back?" or "I upgraded to the film plan but it still shows canceled".
  seedRepairWorld(docs, 'lab_user', now);
  const notices: string[] = [];
  const app = express();
  app.use('/api/support', express.json(), createSupportRouter({
    caller: async req => {
      const h = req.headers.authorization;
      if (!h?.startsWith('Bearer ')) return null;
      const uid = h.slice(7);
      return { uid, email: `${uid}@example.com`, name: uid === 'lab_user' ? 'Ann' : uid, anonymous: false };
    },
    isAdmin: async req => req.headers.authorization === 'Bearer kenne',
    model: opts.model ?? null,
    repairEnv: repairEnvFor(docs, 'lab_user', () => Date.now()),
    alertOwner: t => { notices.push(`owner alert ${t.ref}`); },
    notifyUser: (uid, t) => { notices.push(`notify ${uid} ${t.ref}`); },
    store: {
      get: async p => (docs.has(p) ? structuredClone(docs.get(p)!) : null),
      patch: async (p, data) => { docs.set(p, { ...(docs.get(p) || {}), ...structuredClone(data) }); return true; },
      set: async (p, data) => { docs.set(p, structuredClone(data)); return true; },
      query: async (col, filters, limit = 50) => [...docs.entries()]
        .filter(([k, v]) => k.startsWith(`${col}/`) && filters.every(f => (f.op === 'LESS_THAN_OR_EQUAL' ? v[f.field] <= f.value : v[f.field] === f.value)))
        .slice(0, limit).map(([k, v]) => ({ id: k.slice(col.length + 1), data: structuredClone(v) })),
    },
  }));
  app.get('/api/support-lab/notices', (_req, res) => res.json({ notices }));
  return { app, docs, notices };
}
