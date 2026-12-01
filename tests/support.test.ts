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
  assert.equal(checkAction('support_desk', 'run_repair').ok, false); // phase 2, Fixer only
});

test('escalate keeps the first reason', () => {
  const t = mk('can I talk to a person');
  escalate(t, 'money', NOW + 5);
  assert.equal(t.escalation?.reason, 'asked_for_person');
  assert.equal(t.priority, 'high');
});
