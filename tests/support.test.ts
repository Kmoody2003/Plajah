// Plajah Support core: triage rules, ticket state, Aria's reply checks.
//   npx tsx --test tests/support.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { triage, refineCategory, maxPriority } from '../services/support/triage';
import { createTicket, escalate, userReply, ownerReply, toView, setStatus, normalizeTicket, ticketDoc, REPEAT_LIMIT, MAX_MESSAGES, addMessage, message } from '../services/support/ticketCore';
import { ariaReply, checkSupportReply, rulesReply } from '../services/support/ariaSupport';
import { STARTER_ARTICLES, cleanArticles, findArticles } from '../services/support/knowledge';
import { checkAction } from '../services/crew/crewPolicy';
import { FORBIDDEN_ACTIONS } from '../services/crew/crewTypes';
import { charterFor } from '../services/crew/crewRoster';
import { REPAIRS, REPAIR_LIMITS, repairById, repairPolicy, findOffer, fixerReady, repairActionsAllowed, bumpUsage, newRepairRecord, personCanUndo } from '../services/support/repairs';
import { seedRepairWorld, repairEnvFor, fakeStripe } from '../labs/support/repairWorld';

const NOW = Date.UTC(2026, 11, 1, 15);
const seq = () => { let i = 0; return () => ((i++ * 7) % 32) / 32; };
const mk = (text: string, extra: Partial<Parameters<typeof createTicket>[0]> = {}) =>
  createTicket({ uid: 'u1', email: 'a@b.co', name: 'Ann', text, source: 'chat', now: NOW, rand: seq(), ...extra }).ticket;

test('triage escalates the serious things first, whatever else the message says', () => {
  assert.equal(triage('my upload is stuck and honestly I want to kill myself').escalate, 'self_harm');
  assert.equal(triage('someone hacked my account and changed my password and email').escalate, 'account_takeover');
  assert.equal(triage('I was charged twice for Plajah+').escalate, 'money');
  assert.equal(triage('I want a refund').escalate, 'money');
  assert.equal(triage('this user keeps harassing me in comments').escalate, 'safety');
  assert.equal(triage('a channel stole my music and posted it').escalate, 'copyright');
  assert.equal(triage('please delete my account').escalate, 'data_deletion');
  assert.equal(triage('can I talk to a real person').escalate, 'asked_for_person');
  assert.equal(triage('my lawyer will be in touch').escalate, 'legal');
  assert.equal(triage('I want to kill myself').priority, 'urgent');
});

test('triage categorises ordinary requests without escalating', () => {
  assert.deepEqual(triage('the video page is a blank screen'), { category: 'bug', priority: 'normal' });
  assert.equal(triage('I can’t sign in with Google').category, 'login');
  assert.equal(triage('how do I cancel my subscription').category, 'billing');
  assert.equal(triage('my upload is stuck at processing').category, 'content');
  assert.equal(triage('would be nice to have dark mode in Tela').priority, 'low');
  assert.equal(triage('I lost my work in Tela').priority, 'high');
  // Words that merely contain a trigger don't escalate.
  assert.equal(triage('I love the threads feature').escalate, undefined);
});

test('a model may only fill in an "other" category, never touch an escalation', () => {
  assert.equal(refineCategory({ category: 'other', priority: 'normal' }, 'bug').category, 'bug');
  assert.equal(refineCategory({ category: 'login', priority: 'normal' }, 'bug').category, 'login');
  assert.equal(refineCategory({ category: 'safety', priority: 'high', escalate: 'safety' }, 'question').category, 'safety');
  assert.equal(refineCategory({ category: 'other', priority: 'normal' }, 'safety').category, 'other'); // not a model's call
  assert.equal(maxPriority('normal', 'urgent'), 'urgent');
  assert.equal(maxPriority('high', 'low'), 'high');
});

test('createTicket files with a short ref and hands escalations to the owner', () => {
  const t = mk('The music page will not load');
  assert.match(t.ref, /^S-[2-9A-Z]{5}$/);
  assert.equal(t.holder, 'aria'); assert.equal(t.status, 'open'); assert.equal(t.active, true);
  assert.equal(t.subject, 'The music page will not load');
  const e = mk('I was charged twice this month');
  assert.equal(e.holder, 'owner'); assert.equal(e.status, 'waiting_on_owner'); assert.equal(e.priority, 'high');
  assert.equal(e.escalation?.reason, 'money'); assert.equal(e.unreadForOwner, true);
  // A beta feedback pill makes an unclassified message feedback.
  assert.equal(mk('Love the new layout', { context: { feature: 'chora-next' } }).category, 'feature');
});

test('a later message can raise priority or escalate, never lower it', () => {
  const t = mk('how do I change my profile photo');
  assert.equal(t.priority, 'low');
  userReply(t, 'also my uploads are all gone, I lost my work', NOW + 1000);
  assert.equal(t.priority, 'high');
  userReply(t, 'ok thanks', NOW + 2000);
  assert.equal(t.priority, 'high');
  userReply(t, 'actually someone hacked my account', NOW + 3000);
  assert.equal(t.holder, 'owner'); assert.equal(t.priority, 'urgent');
});

test('owner replies, internal notes and what the person may see', () => {
  const t = mk('need a refund please');
  ownerReply(t, 'Checking your charge in Stripe now', NOW + 10, { internal: true });
  assert.equal(t.status, 'waiting_on_owner'); // a note changes nothing for the person
  assert.equal(t.unreadForUser, false);
  ownerReply(t, 'Refunded — you’ll see it in 5–10 days.', NOW + 20);
  assert.equal(t.status, 'waiting_on_you'); assert.equal(t.unreadForUser, true); assert.equal(t.firstResponseAt, NOW + 20);
  const v = toView(t);
  assert.ok(!v.messages.some(m => m.text.includes('Stripe')), 'internal note leaked');
  assert.ok(!('email' in v) && !('context' in v), 'owner-only fields leaked');
  setStatus(t, 'resolved', NOW + 30);
  assert.equal(t.active, false); assert.equal(t.resolvedAt, NOW + 30);
  userReply(t, 'it came back', NOW + 40);
  assert.equal(t.active, true); assert.equal(t.resolvedAt, undefined);
});

test('messages are capped but the original report is kept', () => {
  const t = mk('first report');
  for (let i = 0; i < MAX_MESSAGES + 30; i++) addMessage(t, message('user', `m${i}`, NOW + i));
  assert.equal(t.messages.length, MAX_MESSAGES);
  assert.equal(t.messages[0].text, 'first report');
});

test('normalizeTicket round-trips and tolerates junk', () => {
  const t = mk('something broke');
  const back = normalizeTicket(t.id, ticketDoc(t));
  assert.equal(back?.ref, t.ref); assert.equal(back?.messages.length, 1);
  assert.equal(normalizeTicket('x', null), null);
  assert.equal(normalizeTicket('x', { status: 'weird' })?.status, 'open');
});

test('help articles: matching, cleaning, and only the starter set by default', () => {
  assert.equal(findArticles('how do I cancel my plajah+ plan', STARTER_ARTICLES)[0]?.id, 'plans-cancel');
  assert.equal(findArticles('add a passkey with windows hello', STARTER_ARTICLES)[0]?.id, 'passkeys');
  assert.deepEqual(findArticles('xylophone', STARTER_ARTICLES), []);
  assert.equal(cleanArticles([{ title: 'A', body: '' }], NOW).ok, false);
  const c = cleanArticles([{ title: 'Reset it', body: 'Steps', category: 'nope' }, { id: 'reset-it', title: 'Dup', body: 'x' }], NOW);
  assert.ok(c.ok); assert.equal(c.articles[0].category, 'question'); assert.notEqual(c.articles[0].id, c.articles[1].id);
});

test('a model reply is dropped when it invents numbers/links or claims to be human', () => {
  const t = mk('how do I cancel');
  const arts = STARTER_ARTICLES.filter(a => a.id === 'plans-cancel');
  const good = JSON.stringify({ reply: 'Open Settings → Money → Plans & billing and use Manage.', cites: ['plans-cancel'], category: 'billing', needs_person: false, solved: true, subject: 'Cancel plan' });
  assert.ok(checkSupportReply(good, t, arts));
  const invented = JSON.stringify({ reply: 'Email billing@plajah.com or call 555-0199.', cites: ['plans-cancel'], needs_person: false, solved: false });
  assert.equal(checkSupportReply(invented, t, arts), null);
  const human = JSON.stringify({ reply: 'I’m a real person on the support team, happy to help!', cites: [], needs_person: false, solved: false });
  assert.equal(checkSupportReply(human, t, arts), null);
  assert.equal(checkSupportReply('not json', t, arts), null);
  // A number the person typed (an error code) may be repeated back.
  const t2 = mk('I get error 4031 when I open Drive');
  assert.ok(checkSupportReply(JSON.stringify({ reply: 'Thanks — error 4031 is useful. Which device are you on?', cites: [], needs_person: false, solved: false }), t2, []));
  // "solved" without a cited article is not trusted.
  assert.equal(checkSupportReply(JSON.stringify({ reply: 'Try again later.', cites: [], solved: true }), t2, [])?.solved, false);
});

test('ariaReply: escalated tickets never reach the model; rules fallback is honest', async () => {
  let calls = 0;
  const model = async () => { calls++; return JSON.stringify({ reply: 'ok', cites: [], needs_person: false, solved: false }); };
  const money = mk('refund me now');
  const r1 = await ariaReply({ ticket: money, latest: 'refund me now', articles: STARTER_ARTICLES, model, allowModel: true });
  assert.equal(calls, 0); assert.match(r1.reply.text, /checked by a person/);
  const crisis = mk('I want to end my life');
  const r2 = await ariaReply({ ticket: crisis, latest: 'I want to end my life', articles: STARTER_ARTICLES, model, allowModel: true });
  assert.match(r2.reply.text, /988/); assert.equal(calls, 0);
  // No model: an article match is offered with a "did that fix it" ask.
  const plan = mk('how do I cancel my plan');
  const r3 = await ariaReply({ ticket: plan, latest: 'how do I cancel my plan', articles: STARTER_ARTICLES, model: null, allowModel: false });
  assert.equal(r3.reply.by, 'rules'); assert.equal(r3.reply.cites[0], 'plans-cancel'); assert.equal(r3.reply.askResolved, true);
  // A model that throws falls back to rules.
  const bug = mk('the gallery crashes');
  const r4 = await ariaReply({ ticket: bug, latest: 'the gallery crashes', articles: [], model: async () => { throw new Error('503'); }, allowModel: true });
  assert.equal(r4.reply.by, 'rules'); assert.match(r4.reply.text, /recent activity attached/);
});

test('Aria hands over instead of looping', async () => {
  const t = mk('the editor is weird');
  for (let i = 0; i < REPEAT_LIMIT; i++) userReply(t, `still weird ${i}`, NOW + i + 1);
  const r = await ariaReply({ ticket: t, latest: 'still weird', articles: [], model: null, allowModel: false });
  assert.equal(r.reply.escalated, 'repeat_contact');
  assert.equal(rulesReply(mk('feature idea: more fonts'), 'x', []).escalated, undefined);
});

test('without a model Aria never repeats an article that did not help', async () => {
  const t = mk('how do I cancel my plan');
  addMessage(t, message('aria', 'This might help — …', NOW + 1, { by: 'rules', cites: ['plans-cancel'] }));
  userReply(t, 'That didn’t fix it.', NOW + 2);
  const r = await ariaReply({ ticket: t, latest: 'That didn’t fix it.', articles: STARTER_ARTICLES, model: null, allowModel: false });
  assert.equal(r.reply.escalated, 'not_sure'); // not some loosely related article
  // A follow-up that is itself a new question still gets its article.
  const t2 = mk('how do I cancel my plan');
  addMessage(t2, message('aria', '…', NOW + 1, { by: 'rules', cites: ['plans-cancel'] }));
  userReply(t2, 'ok, and how do I add a passkey with windows hello', NOW + 2);
  const r2 = await ariaReply({ ticket: t2, latest: 'ok, and how do I add a passkey with windows hello', articles: STARTER_ARTICLES, model: null, allowModel: false });
  assert.equal(r2.reply.cites[0], 'passkeys');
});

test('Support Desk charter: may answer and file, never anything forbidden', () => {
  assert.equal(checkAction('support_desk', 'answer_users').ok, true);
  assert.equal(checkAction('support_desk', 'file_ticket').ok, true);
  for (const a of FORBIDDEN_ACTIONS) assert.equal(checkAction('support_desk', a).ok, false, a);
  assert.equal(checkAction('support_desk', 'run_repair').ok, false); // the Fixer's job, not the Support Desk's
});

test('escalate keeps the first reason', () => {
  const t = mk('can I talk to a person');
  escalate(t, 'money', NOW + 5);
  assert.equal(t.escalation?.reason, 'asked_for_person');
  assert.equal(t.priority, 'high');
});

// ── Fixer (phase 2): allow-listed, reversible repairs ─────────────────────────

const fixerWorld = (opts: Parameters<typeof repairEnvFor>[3] = {}) => {
  const docs = new Map<string, Record<string, any>>();
  seedRepairWorld(docs, 'u1', NOW);
  let t = NOW;
  const env = repairEnvFor(docs, 'u1', () => (t += 1000), opts);
  return { docs, env };
};
const dayStr = (ms: number) => new Date(ms).toISOString().slice(0, 10);

test('Fixer: every registered repair is real, plain-worded and does nothing forbidden', () => {
  assert.ok(REPAIRS.length >= 2);
  assert.equal(charterFor('fixer')?.status, 'live');
  assert.equal(fixerReady().ok, true);
  assert.equal(checkAction('fixer', 'run_repair').ok, true);
  for (const a of FORBIDDEN_ACTIONS) assert.equal(checkAction('fixer', a).ok, false, a);
  for (const r of REPAIRS) {
    assert.ok(r.title && r.categories.length && r.actions.length, r.id);
    assert.equal(repairActionsAllowed(r).ok, true, r.id);
    for (const a of r.actions) assert.ok(!/money|charge|refund|payout|delete|setting|permission/.test(a), `${r.id}: ${a}`);
  }
  // A repair that tried to do something forbidden is refused before it runs.
  assert.equal(repairActionsAllowed({ ...REPAIRS[0], actions: ['refund'] }).ok, false);
});

test('Fixer policy: own uid, own ticket, never escalated, right category, within limits', () => {
  const { env } = fixerWorld();
  const repair = repairById('drive_trash_restore');
  const t = mk('I deleted a video from my drive, can I get it back?');
  assert.equal(t.category, 'content');
  assert.equal(repairPolicy({ ticket: t, uid: 'u1', repair, env }).ok, true);
  assert.equal(repairPolicy({ ticket: t, uid: 'u2', repair, env }).ok, false);
  assert.equal(repairPolicy({ ticket: t, uid: 'u1', anonymous: true, repair, env }).ok, false);
  assert.equal(repairPolicy({ ticket: t, uid: 'u1', repair: undefined, env }).ok, false);
  assert.equal(repairPolicy({ ticket: t, uid: 'u1', repair, env: { ...env, drive: null } }).ok, false);
  const billing = mk('my film plan still shows canceled');
  assert.equal(repairPolicy({ ticket: billing, uid: 'u1', repair, env }).ok, false, 'category mismatch');
  const esc = mk('I deleted a video from my drive, can I talk to a real person');
  assert.equal(esc.holder, 'owner');
  assert.match(repairPolicy({ ticket: esc, uid: 'u1', repair, env }).reason!, /person is handling/);
  const now = env.now();
  assert.equal(repairPolicy({ ticket: t, uid: 'u1', repair, env, usage: { user: { day: dayStr(now), applies: REPAIR_LIMITS.perUserDay }, global: null } }).ok, false);
  assert.equal(repairPolicy({ ticket: t, uid: 'u1', repair, env, usage: { user: { day: '2020-01-01', applies: 99 }, global: null } }).ok, true, 'yesterday’s count resets');
  assert.equal(repairPolicy({ ticket: t, uid: 'u1', repair, env, usage: { user: null, global: { day: dayStr(now), applies: REPAIR_LIMITS.globalDay } } }).ok, false);
  t.repairs = Array.from({ length: REPAIR_LIMITS.perTicket }, () => newRepairRecord({ repair: repair!, changes: [], result: 'x', undo: {}, now }));
  assert.equal(repairPolicy({ ticket: t, uid: 'u1', repair, env, usage: { user: null, global: null } }).ok, false);
  assert.deepEqual(bumpUsage({ day: '2020-01-01', applies: 4 }, now), { day: dayStr(now), applies: 1 });
});

test('Fixer drive trash restore: preview writes nothing, apply restores, undo trashes it again', async () => {
  const { docs, env } = fixerWorld();
  const r = repairById('drive_trash_restore')!;
  const before = JSON.stringify([...docs.entries()]);
  const pick = await r.preview('u1', env);
  assert.equal(pick.ok, true);
  assert.deepEqual(pick.targets!.map(x => x.label), ['Bulletin Dec 1.pdf', 'Easter sermon.mp4']); // newest first; only trashed items
  const p = await r.preview('u1', env, 'file_easter001');
  assert.equal(p.target, 'file_easter001');
  assert.match(p.changes[0], /Easter sermon\.mp4.*700 MB.*Sermons/);
  assert.equal(JSON.stringify([...docs.entries()]), before, 'a preview must not write');
  // Another uid only ever sees their own (empty) trash.
  assert.equal((await r.preview('u2', env)).ok, false);
  await assert.rejects(r.apply('u2', env, 'file_easter001'));

  const done = await r.apply('u1', env, 'file_easter001');
  assert.match(done.result, /Easter sermon/);
  assert.equal(docs.get('driveFiles/file_easter001')!.trashedAt, null);
  assert.equal(docs.get('driveFiles/file_easter001')!.parentId, 'fold_sermons01');
  assert.equal(docs.get('driveUsage/u_u1')!.liveBytes, 22_000 + 734_003_200);
  const undone = await r.undo('u1', env, done.undo);
  assert.match(undone.result, /back to the trash/);
  assert.ok(docs.get('driveFiles/file_easter001')!.trashedAt);
  // Empty trash: nothing to offer.
  const empty = fixerWorld();
  for (const k of [...empty.docs.keys()]) if (k.startsWith('driveFiles/')) empty.docs.set(k, { ...empty.docs.get(k)!, trashedAt: null });
  assert.equal((await r.preview('u1', empty.env)).ok, false);
});

test('Fixer plan re-sync: reads Stripe only, writes the person’s own record, undo restores it', async () => {
  const stripe = fakeStripe('u1', NOW);
  const { docs, env } = fixerWorld({ stripe });
  const r = repairById('plan_resync')!;
  const before = structuredClone(docs.get('driveAccounts/u1'));
  const p = await r.preview('u1', env);
  assert.equal(p.ok, true);
  assert.match(p.changes[0], /shows canceled, Stripe says active/);
  assert.ok(p.changes.some(c => /Nothing is charged, cancelled or refunded/.test(c)));
  assert.deepEqual(docs.get('driveAccounts/u1'), before, 'a preview must not write');
  const done = await r.apply('u1', env);
  assert.equal(docs.get('driveAccounts/u1')!.subs.sub_lab_film1.status, 'active');
  assert.ok(stripe.calls.every(c => /^(retrieve|list) /.test(c)), 'only reads');
  assert.equal((await r.preview('u1', env)).ok, false, 'nothing more to fix');
  await r.undo('u1', env, done.undo);
  assert.equal(docs.get('driveAccounts/u1')!.subs.sub_lab_film1.status, 'canceled');
  // Undo is refused once the record changed again (a webhook landed), and for another account's records.
  const again = await r.apply('u1', env);
  docs.set('driveAccounts/u1', { ...docs.get('driveAccounts/u1')!, updatedAt: NOW + 99_999_999 });
  await assert.rejects(r.undo('u1', env, again.undo), /changed since/);
  await assert.rejects(r.undo('u2', env, again.undo), /for your account/);
  // A Stripe subscription that is someone else's is ignored.
  const other = fakeStripe('u1', NOW, [{ ...stripe.subs[0], metadata: { type: 'plan_catalog', uid: 'u9' } }]);
  assert.equal((await r.preview('u1', fixerWorld({ stripe: other }).env)).ok, false);
});

test('Fixer offers: only when words + category fit and the dry run finds something', async () => {
  const { env } = fixerWorld();
  const t = mk('I deleted a video from my drive, can I get it back?');
  const o = await findOffer(t, t.messages[0].text, 'u1', env);
  assert.equal(o?.repairId, 'drive_trash_restore');
  assert.equal(o?.preview.targets?.length, 2);
  assert.equal(await findOffer(mk('how do I add a passkey'), 'how do I add a passkey', 'u1', env), null);
  const esc = mk('my film plan is wrong and I want a refund');
  assert.equal(await findOffer(esc, esc.messages[0].text, 'u1', env), null, 'escalated tickets never repair');
  const plan = mk('I upgraded to the film plan but it still shows canceled');
  assert.equal((await findOffer(plan, plan.messages[0].text, 'u1', env))?.repairId, 'plan_resync');
  t.repairOffer = o!;
  assert.equal(await findOffer(t, 'still gone', 'u1', env), null, 'not offered twice');
});

test('Fixer: the person’s view never carries undo data; undo window', () => {
  const t = mk('I deleted a video from my drive');
  const rec = newRepairRecord({ repair: repairById('drive_trash_restore')!, target: 'f1', changes: ['Bring back x'], result: 'Brought back x', undo: { itemId: 'f1', secret: 'yes' }, now: NOW });
  t.repairs = [rec];
  const v = toView(t, NOW + 1000);
  assert.equal(v.repairs![0].canUndo, true);
  assert.ok(!JSON.stringify(v).includes('secret'));
  assert.equal(toView(t, NOW + REPAIR_LIMITS.undoWindowMs + 1).repairs![0].canUndo, false);
  assert.equal(personCanUndo(rec, NOW + 1), true);
  assert.equal(normalizeTicket(t.id, ticketDoc(t))!.repairs![0].undo.secret, 'yes'); // kept for the owner
  t.repairOffer = { repairId: 'drive_trash_restore', title: 'x', preview: { repairId: 'drive_trash_restore', title: 'x', ok: true, changes: [] }, at: NOW };
  escalate(t, 'money', NOW + 5);
  assert.equal(t.repairOffer, undefined, 'escalating withdraws an offer');
});
