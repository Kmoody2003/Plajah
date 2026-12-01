// routes/support.ts over HTTP with fake auth + an in-memory store: who can see which ticket, the guest
// form, owner-only admin routes, alerts, and the model budget.
//   npx tsx --test tests/supportRoutes.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createSupportRouter, type SupportDeps } from '../routes/support';
import { seedRepairWorld, repairEnvFor } from '../labs/support/repairWorld';

type Doc = Record<string, any>;
const NOW = Date.UTC(2026, 11, 1, 15);

function world(model: SupportDeps['model'] = null, opts: { repairs?: boolean } = {}) {
  const docs = new Map<string, Doc>([
    ['errorReports/e1', { source: 'user-report', userMessage: 'Tela lost my page', userId: 'u1', userEmail: 'ann@x.co', createdAt: NOW - 5000, traceText: 'view TELA' }],
    ['errorReports/e2', { source: 'window', message: 'TypeError', createdAt: NOW - 4000 }],
    ['loginIssues/l1', { provider: 'google', code: 'auth/network-request-failed', email: 'bob@x.co', createdAt: NOW - 3000 }],
  ]);
  const alerts: string[] = [];
  const notified: string[] = [];
  let t = NOW;
  const clock = () => (t += 1000);
  if (opts.repairs) seedRepairWorld(docs, 'u1', NOW);
  const deps: SupportDeps = {
    repairEnv: opts.repairs ? repairEnvFor(docs, 'u1', clock) : undefined,
    caller: async req => {
      const h = req.headers.authorization;
      if (!h) return null;
      const uid = h.slice(7);
      return { uid, email: `${uid}@x.co`, name: uid.toUpperCase(), anonymous: uid.startsWith('anon') };
    },
    isAdmin: async req => req.headers.authorization === 'Bearer kenne',
    now: clock,
    model,
    alertOwner: tk => { alerts.push(tk.ref); },
    notifyUser: uid => { notified.push(uid); },
    store: {
      get: async p => docs.get(p) || null,
      patch: async (p, d) => { docs.set(p, { ...(docs.get(p) || {}), ...d }); return true; },
      set: async (p, d) => { docs.set(p, structuredClone(d)); return true; },
      query: async (c, filters, limit = 50) => [...docs.entries()]
        .filter(([k, v]) => k.startsWith(c + '/') && filters.every(f => (f.op === 'LESS_THAN_OR_EQUAL' ? v[f.field] <= f.value : v[f.field] === f.value)))
        .slice(0, limit).map(([k, v]) => ({ id: k.split('/')[1], data: v })),
    },
  };
  return { deps, docs, alerts, notified };
}

async function call(deps: SupportDeps, method: string, path: string, uid: string | null, body?: Doc) {
  const app = express();
  app.use('/api/support', express.json(), createSupportRouter(deps));
  const server = app.listen(0);
  try {
    const port = (server.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/support/${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(uid ? { Authorization: `Bearer ${uid}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() as any };
  } finally { server.close(); }
}

test('chat opens a ticket, replies, and only its owner can see it', async () => {
  const { deps, docs } = world();
  const r = await call(deps, 'POST', 'chat', 'u1', { text: 'How do I cancel my plan?', context: { view: 'SETTINGS', traceText: 'secret trace' } });
  assert.equal(r.status, 200);
  assert.match(r.body.ticket.ref, /^S-/);
  assert.equal(r.body.reply.cites[0], 'plans-cancel');
  assert.equal(r.body.ticket.status, 'waiting_on_you');
  assert.ok(!JSON.stringify(r.body).includes('secret trace'), 'trace leaked to the person');
  const id = r.body.ticket.id;
  assert.equal(docs.get(`supportTickets/${id}`)?.context.traceText, 'secret trace'); // kept for the owner
  assert.equal((await call(deps, 'GET', `mine/${id}`, 'u2')).status, 404);
  assert.equal((await call(deps, 'POST', 'chat', 'u2', { ticketId: id, text: 'hijack' })).status, 404);
  const mine = await call(deps, 'GET', 'mine', 'u1');
  assert.equal(mine.body.tickets.length, 1);
  assert.equal((await call(deps, 'GET', 'mine', 'u2')).body.tickets.length, 0);
  assert.equal((await call(deps, 'POST', 'chat', null, { text: 'hi there' })).status, 401);
});

test('money goes to the owner at once, with an alert; follow-ups just acknowledge', async () => {
  const { deps, alerts } = world(async () => { throw new Error('model must not run on an escalated ticket'); });
  const r = await call(deps, 'POST', 'chat', 'u1', { text: 'I was charged twice, I need a refund' });
  assert.equal(r.body.ticket.holder, 'owner');
  assert.equal(r.body.reply.by, 'rules');
  assert.match(r.body.reply.text, /checked by a person/);
  assert.equal(alerts.length, 1);
  const r2 = await call(deps, 'POST', 'chat', 'u1', { ticketId: r.body.ticket.id, text: 'it was on the 3rd' });
  assert.match(r2.body.reply.text, /added this to your ticket/);
  assert.equal(alerts.length, 1, 'no second alert for the same ticket');
});

test('a grounded model reply is used; an invented one falls back to rules', async () => {
  const good = world(async () => JSON.stringify({ reply: 'Open Settings → Account & Security → Passkeys and add one.', cites: ['passkeys'], category: 'login', needs_person: false, solved: true, subject: 'Add a passkey' }));
  const r = await call(good.deps, 'POST', 'chat', 'u1', { text: 'how do I set up windows hello sign in' });
  assert.equal(r.body.reply.by, 'model');
  assert.equal(r.body.ticket.subject, 'Add a passkey');
  const bad = world(async () => JSON.stringify({ reply: 'Call us at 800-555-0100.', cites: ['passkeys'], needs_person: false, solved: false }));
  const r2 = await call(bad.deps, 'POST', 'chat', 'u1', { text: 'how do I set up windows hello sign in' });
  assert.equal(r2.body.reply.by, 'rules');
  assert.ok(!r2.body.reply.text.includes('800'));
});

test('resolve marks it solved; a reply reopens it', async () => {
  const { deps } = world();
  const r = await call(deps, 'POST', 'chat', 'u1', { text: 'the feed is a blank screen' });
  const id = r.body.ticket.id;
  const s = await call(deps, 'POST', `mine/${id}/resolve`, 'u1', { solved: true });
  assert.equal(s.body.ticket.status, 'resolved');
  const again = await call(deps, 'POST', 'chat', 'u1', { ticketId: id, text: 'it came back' });
  assert.notEqual(again.body.ticket.status, 'resolved');
});

test('guest tickets need an email and always go to a person', async () => {
  const { deps, alerts } = world();
  assert.equal((await call(deps, 'POST', 'guest', null, { email: 'nope', text: 'cannot sign in' })).status, 400);
  const r = await call(deps, 'POST', 'guest', null, { email: 'ann@example.com', text: 'I can’t sign in with my password' });
  assert.equal(r.status, 200);
  assert.match(r.body.ref, /^S-/);
  assert.match(r.body.reply.text, /ann@example\.com/);
  assert.equal(alerts.length, 1);
});

test('admin routes are platform-admin only; the queue puts owner work first', async () => {
  const { deps, notified } = world();
  await call(deps, 'POST', 'chat', 'u1', { text: 'the gallery crashes' });
  const urgent = await call(deps, 'POST', 'chat', 'u2', { text: 'someone hacked my account' });
  assert.equal((await call(deps, 'GET', 'admin/queue', 'u1')).status, 403);
  assert.equal((await call(deps, 'GET', 'admin/queue', 'anon1')).status, 401);
  const q = await call(deps, 'GET', 'admin/queue', 'kenne');
  assert.equal(q.status, 200);
  assert.equal(q.body.tickets[0].id, urgent.body.ticket.id);
  assert.equal(q.body.counts.urgent, 1);
  assert.ok(!JSON.stringify(q.body.tickets).includes('traceText'));
  const id = urgent.body.ticket.id;
  const full = await call(deps, 'GET', `admin/tickets/${id}`, 'kenne');
  assert.equal(full.body.ticket.unreadForOwner, false);
  const note = await call(deps, 'POST', `admin/tickets/${id}/reply`, 'kenne', { text: 'checking sign-in log', internal: true });
  assert.equal(note.status, 200); assert.equal(notified.length, 0);
  await call(deps, 'POST', `admin/tickets/${id}/reply`, 'kenne', { text: 'Locked it down — please reset your password.' });
  assert.deepEqual(notified, ['u2']);
  const seen = await call(deps, 'GET', `mine/${id}`, 'u2');
  assert.ok(!seen.body.ticket.messages.some((m: any) => m.text.includes('sign-in log')), 'internal note leaked');
  assert.ok(seen.body.ticket.messages.some((m: any) => m.from === 'owner'));
  assert.equal((await call(deps, 'POST', `admin/tickets/${id}/update`, 'kenne', { priority: 'meh' })).status, 400);
  assert.equal((await call(deps, 'POST', `admin/tickets/${id}/update`, 'kenne', { status: 'resolved' })).body.ticket.active, false);
});

test('help articles: starter set until saved, then the saved set', async () => {
  const { deps } = world();
  const kb = await call(deps, 'GET', 'admin/kb', 'kenne');
  assert.equal(kb.body.isDefault, true);
  assert.equal((await call(deps, 'PUT', 'admin/kb', 'kenne', { articles: [{ title: 'x' }] })).status, 400);
  const saved = await call(deps, 'PUT', 'admin/kb', 'kenne', { articles: [{ title: 'Streaming lag', body: 'Lower the quality in the player settings.', keywords: 'buffering lag stutter' }] });
  assert.equal(saved.status, 200);
  const r = await call(deps, 'POST', 'chat', 'u1', { text: 'my stream keeps buffering and lag' });
  assert.equal(r.body.reply.cites[0], 'streaming-lag');
  assert.equal((await call(deps, 'PUT', 'admin/kb', 'u1', { articles: [] })).status, 403);
});

test('intake lists untracked user reports + login failures and turns one into a ticket once', async () => {
  const { deps, docs } = world();
  const i = await call(deps, 'GET', 'admin/intake', 'kenne');
  assert.deepEqual(i.body.items.map((x: any) => x.id).sort(), ['e1', 'l1']); // e2 is an automatic error, not a user report
  const made = await call(deps, 'POST', 'admin/intake/ticket', 'kenne', { kind: 'error', id: 'e1' });
  assert.equal(made.status, 200);
  assert.equal(made.body.ticket.uid, 'u1');
  assert.equal(made.body.ticket.context.traceText, 'view TELA');
  assert.equal(docs.get('errorReports/e1')?.ticketId, made.body.ticket.id);
  assert.equal((await call(deps, 'POST', 'admin/intake/ticket', 'kenne', { kind: 'error', id: 'e1' })).status, 409);
  // The person now sees it in their tickets.
  assert.equal((await call(deps, 'GET', 'mine', 'u1')).body.tickets.length, 1);
});

test('Fixer end to end: offer with a dry run, confirm, apply, person undo — logged and limited to the owner of the ticket', async () => {
  const { deps, docs } = world(null, { repairs: true });
  const open = await call(deps, 'POST', 'chat', 'u1', { text: 'I deleted a video from my drive by accident, can I get it back?' });
  assert.equal(open.status, 200);
  const offer = open.body.reply.repairOffer;
  assert.equal(offer?.repairId, 'drive_trash_restore');
  assert.equal(offer.preview.targets.length, 2);
  assert.equal(open.body.ticket.repairOffer.repairId, 'drive_trash_restore');
  const id = open.body.ticket.id;
  assert.equal(docs.get('driveFiles/file_easter001')!.trashedAt > 0, true, 'nothing changes on an offer');

  // Someone else can't preview, apply or undo on this ticket.
  assert.equal((await call(deps, 'POST', `mine/${id}/repairs/preview`, 'u2', { repairId: 'drive_trash_restore' })).status, 404);
  assert.equal((await call(deps, 'POST', `mine/${id}/repairs/apply`, 'u2', { repairId: 'drive_trash_restore', target: 'file_easter001', changes: [] })).status, 404);

  const pv = await call(deps, 'POST', `mine/${id}/repairs/preview`, 'u1', { repairId: 'drive_trash_restore', target: 'file_easter001' });
  assert.equal(pv.status, 200);
  assert.match(pv.body.preview.changes[0], /Easter sermon/);
  // Confirming something other than what the dry run says now is refused and shows the fresh one.
  const stale = await call(deps, 'POST', `mine/${id}/repairs/apply`, 'u1', { repairId: 'drive_trash_restore', target: 'file_easter001', changes: ['something else'] });
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.body.preview.changes, pv.body.preview.changes);
  assert.ok(docs.get('driveFiles/file_easter001')!.trashedAt, 'still in the trash');
  // A repair from the wrong category is refused.
  assert.equal((await call(deps, 'POST', `mine/${id}/repairs/apply`, 'u1', { repairId: 'plan_resync', changes: [] })).status, 409);

  const ap = await call(deps, 'POST', `mine/${id}/repairs/apply`, 'u1', { repairId: 'drive_trash_restore', target: 'file_easter001', changes: pv.body.preview.changes });
  assert.equal(ap.status, 200);
  assert.equal(docs.get('driveFiles/file_easter001')!.trashedAt, null);
  assert.equal(ap.body.ticket.repairs.length, 1);
  assert.equal(ap.body.ticket.repairs[0].canUndo, true);
  assert.equal(ap.body.ticket.repairs[0].undo, undefined, 'undo data stays server-side');
  assert.equal(ap.body.ticket.repairOffer, undefined);
  assert.equal(ap.body.ticket.status, 'waiting_on_you');
  const saved = docs.get(`supportTickets/${id}`)!;
  assert.equal(saved.repairs[0].undo.itemId, 'file_easter001');
  const audits = [...docs.keys()].filter(k => k.startsWith('supportRepairAudit/'));
  assert.equal(audits.length, 1);
  assert.equal(docs.get(audits[0])!.undo.itemId, 'file_easter001');
  assert.equal(docs.get('supportRepairUsage/u1')!.applies, 1);
  assert.equal(docs.get('supportDesk/repairUsage')!.applies, 1);

  const rid = ap.body.ticket.repairs[0].id;
  assert.equal((await call(deps, 'POST', `mine/${id}/repairs/${rid}/undo`, 'u2')).status, 404);
  const un = await call(deps, 'POST', `mine/${id}/repairs/${rid}/undo`, 'u1');
  assert.equal(un.status, 200);
  assert.equal(un.body.ticket.repairs[0].status, 'undone');
  assert.ok(docs.get('driveFiles/file_easter001')!.trashedAt, 'back in the trash');
  assert.equal((await call(deps, 'POST', `mine/${id}/repairs/${rid}/undo`, 'u1')).status, 409, 'undo once');
  assert.equal([...docs.keys()].filter(k => k.startsWith('supportRepairAudit/')).length, 2);
});

test('Fixer: escalated tickets never repair; daily limit; owner undo + repair log are admin-only', async () => {
  const { deps, docs } = world(null, { repairs: true });
  const esc = await call(deps, 'POST', 'chat', 'u1', { text: 'I deleted a video from my drive, I want to talk to a real person' });
  assert.equal(esc.body.reply.repairOffer, undefined);
  assert.equal((await call(deps, 'POST', `mine/${esc.body.ticket.id}/repairs/preview`, 'u1', { repairId: 'drive_trash_restore' })).status, 409);

  const plan = await call(deps, 'POST', 'chat', 'u1', { text: 'I upgraded to the film plan but it still shows canceled' });
  assert.equal(plan.body.reply.repairOffer?.repairId, 'plan_resync');
  const id = plan.body.ticket.id;
  const changes = plan.body.reply.repairOffer.preview.changes;
  // At the daily limit nothing runs.
  docs.set('supportRepairUsage/u1', { day: new Date(NOW).toISOString().slice(0, 10), applies: 5 });
  assert.equal((await call(deps, 'POST', `mine/${id}/repairs/apply`, 'u1', { repairId: 'plan_resync', changes })).status, 409);
  docs.delete('supportRepairUsage/u1');
  const ap = await call(deps, 'POST', `mine/${id}/repairs/apply`, 'u1', { repairId: 'plan_resync', changes });
  assert.equal(ap.status, 200);
  assert.equal(docs.get('driveAccounts/u1')!.subs.sub_lab_film1.status, 'active');
  const rid = ap.body.ticket.repairs[0].id;

  assert.equal((await call(deps, 'GET', 'admin/repairs', 'u1')).status, 403);
  assert.equal((await call(deps, 'POST', `admin/tickets/${id}/repairs/${rid}/undo`, 'u1')).status, 403);
  const log = await call(deps, 'GET', 'admin/repairs', 'kenne');
  assert.equal(log.status, 200);
  assert.equal(log.body.entries[0].repairId, 'plan_resync');
  const adminView = await call(deps, 'GET', `admin/tickets/${id}`, 'kenne');
  assert.ok(adminView.body.ticket.repairs[0].undo.records, 'the owner sees undo data');
  const un = await call(deps, 'POST', `admin/tickets/${id}/repairs/${rid}/undo`, 'kenne');
  assert.equal(un.status, 200);
  assert.equal(un.body.ticket.repairs[0].undoneBy, 'owner');
  assert.equal(docs.get('driveAccounts/u1')!.subs.sub_lab_film1.status, 'canceled');
});

test('Fixer: no repair env means no offers and no repair routes', async () => {
  const { deps } = world();
  const r = await call(deps, 'POST', 'chat', 'u1', { text: 'I deleted a video from my drive by accident, can I get it back?' });
  assert.equal(r.body.reply.repairOffer, undefined);
  assert.equal((await call(deps, 'POST', `mine/${r.body.ticket.id}/repairs/preview`, 'u1', { repairId: 'drive_trash_restore' })).status, 503);
});
