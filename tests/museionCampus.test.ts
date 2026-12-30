import test from 'node:test';
import assert from 'node:assert/strict';
import { approvalNow, cleanDomain, domainsAbove, orcidOf, readOrcid } from '../services/museion/campus';
import { withApi } from './museionReview.test';

const ID = '0000-0002-1825-0097', verify = async (t: string) => (t ? { uid: t, isAnonymous: false, email: `${t.split('_')[0]}@${t.split('_')[1] ?? 'mail.com'}`, emailVerified: !t.startsWith('un'), ...(t.startsWith('sso') ? { provider: 'saml.other' } : {}) } : null);
const orcidRecord = (links: string[]) => ({ person: { name: { 'given-names': { value: 'Josiah' }, 'family-name': { value: 'Carberry' } }, 'researcher-urls': { 'researcher-url': links.map(value => ({ url: { value } })) } }, 'activities-summary': { works: { group: [{ 'work-summary': [{ title: { title: { value: 'On cracked pots' } }, 'publication-date': { year: { value: '2012' } }, 'external-ids': { 'external-id': [{ 'external-id-type': 'doi', 'external-id-relationship': 'self', 'external-id-value': '10.5555/12345680' }] } }] }] } } });

test('ORCID iDs, domains and approval dates are read strictly', () => {
  assert.equal(orcidOf(`https://orcid.org/${ID}`), ID); assert.equal(orcidOf('0000-0002-1825-0098'), ''); assert.equal(orcidOf('0000-0002-1694-233X'), '0000-0002-1694-233X'); assert.equal(orcidOf(''), '');
  assert.equal(cleanDomain('https://www.Example.edu/x?y'), 'example.edu'); assert.equal(cleanDomain('a@eng.example.edu'), 'eng.example.edu'); for (const bad of ['edu', 'a b.edu', 'x..edu', '-a.edu', '../x.edu/', '1.2.3.4']) assert.equal(cleanDomain(bad), '', bad);
  assert.deepEqual(domainsAbove('a.eng.example.edu'), ['a.eng.example.edu', 'eng.example.edu', 'example.edu']);
  const a = { id: 'a', at: 0, by: 'x', kind: 'ETHICS' as const, ref: 'IRB 1', from: '2026-01-01', until: '2026-03-01' }, on = (d: string) => approvalNow(a, Date.parse(d)).tone; assert.equal(on('2025-12-01'), 'quiet'); assert.equal(on('2026-01-01'), 'warn'); assert.equal(on('2026-03-01T20:00:00Z'), 'warn'); assert.equal(on('2026-03-02T00:00:01Z'), 'bad');
  assert.deepEqual(readOrcid(orcidRecord([])).works, [{ title: 'On cracked pots', year: '2012', doi: '10.5555/12345680' }]); assert.deepEqual(readOrcid({}).works, []);
});
test('an ORCID iD is connected only by the person who controls the record, and shows on their past credit', async () => {
  let links: string[] = [];
  await withApi(async call => {
    const id = (await call('ada', 'POST', '/projects', { title: 'Bridge decks', question: 'Do cracks grow faster?', discipline: 'engineering' })).body.project.id;
    assert.equal((await call('ada', 'POST', '/orcid', { id: '0000-0002-1825-0098' })).status, 400);
    const me = (await call('ada', 'POST', '/orcid', { id: ID })).body; assert.equal(me.orcid, null); assert.equal(me.asked, ID);
    assert.equal((await call('ada', 'POST', '/orcid/check', {})).status, 409);
    await call('mal', 'POST', '/orcid', { id: ID }); links = [me.link]; assert.equal((await call('mal', 'POST', '/orcid/check', {})).status, 409, 'someone else’s link does not count');
    assert.equal((await call('ada', 'POST', '/orcid/check', {})).body.orcid, ID); assert.equal((await call('ada', 'GET', '/orcid/works')).body.works.length, 1);
    const mal = (await call('mal', 'GET', '/me')).body; links = [me.link, mal.link]; assert.equal((await call('mal', 'POST', '/orcid/check', {})).status, 409, 'one iD, one account');
    assert.equal((await call('ada', 'GET', `/projects/${id}/mine`)).body.record.person.orcid, ID);
    await call('ada', 'POST', '/orcid/remove', {}); assert.equal((await call('mal', 'POST', '/orcid/check', {})).body.orcid, ID);
    assert.equal((await call('ada', 'GET', '/orcid/start')).status, 404);
  }, {}, { verify, orcid: async () => orcidRecord(links) });
});
test('a campus proves its domain, sees only what a lead shares, and can never touch people, work or credit', async () => {
  const dns: Record<string, string[]> = {};
  await withApi(async (call, { db, clock }) => {
    const c = (await call('dean', 'POST', '/campuses', { name: 'Example University', domain: 'example.edu' })).body.campus; assert.equal(c.proven, false);
    assert.equal((await call('lee_eng.example.edu', 'POST', '/campuses/join', {})).status, 403, 'an unproved campus has nobody');
    assert.equal((await call('dean', 'POST', `/campuses/${c.id}/prove`, { domain: 'example.edu' })).status, 409);
    dns['_plajah.example.edu'] = [c.domains[0].code]; assert.equal((await call('dean', 'POST', `/campuses/${c.id}/prove`, { domain: 'example.edu' })).body.campus.proven, true);
    assert.equal((await call('eve', 'POST', '/campuses', { name: 'Fake', domain: 'example.edu' })).status, 409); assert.equal((await call('eve', 'POST', `/campuses/${c.id}/code`, {})).status, 403);
    assert.equal((await call('un_example.edu', 'POST', '/campuses/join', {})).status, 403, 'an unchecked email'); assert.equal((await call('sso_example.edu', 'POST', '/campuses/join', {})).status, 403, 'another campus’s sign-in'); assert.equal((await call('joe', 'POST', '/campuses/join', {})).status, 403);
    assert.equal((await call('lee_eng.example.edu', 'POST', '/campuses/join', {})).body.campuses[0].name, 'Example University');
    const lead = 'lee_eng.example.edu', id = (await call(lead, 'POST', '/projects', { title: 'Bridge decks', question: 'Do cracks grow faster?', discipline: 'engineering' })).body.project.id, seen = async () => (await call('dean', 'GET', `/campuses/${c.id}/projects`)).body.projects;
    assert.deepEqual(await seen(), []); assert.equal((await call('dean', 'GET', `/projects/${id}`)).status, 404); assert.equal((await call('eve', 'GET', `/campuses/${c.id}/projects`)).status, 403);
    const got = (await call(lead, 'POST', `/projects/${id}/approvals`, { kind: 'ETHICS', ref: 'IRB-1', from: '2026-01-01', until: '2027-02-01' })).body.project, a = got.approvals[0].id; assert.deepEqual(got.people[0].at, ['Example University']);
    assert.equal((await call(lead, 'POST', `/projects/${id}/approvals`, { kind: 'ETHICS', ref: 'IRB-1', from: '2026-02-01', until: '2026-01-01' })).status, 400);
    assert.equal((await call('dean', 'POST', `/campuses/${c.id}/projects/${id}/confirm`, { approval: a })).status, 404);
    await call(lead, 'POST', `/projects/${id}/campus`, { campus: c.id, level: 'SUMMARY' }); assert.equal((await seen())[0].approvals.length, 1); assert.equal((await call('dean', 'GET', `/projects/${id}`)).status, 404);
    assert.equal((await call('dean', 'POST', `/campuses/${c.id}/projects/${id}/confirm`, { approval: a })).status, 200);
    await call(lead, 'POST', `/projects/${id}/campus`, { campus: c.id, level: 'FULL' }); const v = (await call('dean', 'GET', `/projects/${id}`)).body.project; assert.equal(v.role, null); assert.equal(v.approvals[0].confirmed.by, 'Dr dean'); assert.deepEqual(v.tasks, []); assert.equal(v.inviteCode, undefined);
    for (const [w, b] of [['members', { uid: lead, remove: true }], ['logs', { kind: 'NOTE', text: 'hello' }], ['claims', { part: 'SOFTWARE', note: 'me too' }], ['visibility', { public: true }]] as const) assert.equal((await call('dean', 'POST', `/projects/${id}/${w}`, b)).status, 404, w);
    // one officer hands over to another, the old one loses sight, and everything is on the campus's own record
    const mine = (await call('dean', 'GET', '/campuses/mine')).body.campuses[0]; await call('kim', 'POST', '/campuses/office', { code: mine.officeCode }); assert.equal((await call('sam', 'POST', '/campuses/office', { code: mine.officeCode })).status, 404, 'a code works once');
    assert.equal((await call('kim', 'POST', `/campuses/${c.id}/officers`, { name: 'Dr dean', at: mine.officers[0].at })).status, 200); assert.equal((await call('dean', 'GET', `/projects/${id}`)).status, 404); assert.equal((await call('kim', 'GET', `/projects/${id}`)).status, 200);
    await call(lead, 'POST', `/projects/${id}/campus`, { campus: c.id, stop: true }); assert.equal((await call('kim', 'GET', `/projects/${id}`)).status, 404); const gone = (await call('kim', 'GET', `/campuses/${c.id}/projects`)).body.projects[0]; assert.ok(gone.to); assert.equal(gone.people, undefined);
    clock.t += 1000; await call(lead, 'POST', `/campuses/${c.id}/leave`, {}); assert.ok((await call(lead, 'GET', '/me')).body.campuses[0].to, 'the time there stays');
    assert.deepEqual([...db.get(`museionCampuses/${c.id}`).data.ledger].map((e: any) => e.kind), ['CAMPUS_STARTED', 'DOMAIN_PROVEN', 'OFFICER_JOINED', 'OFFICER_LEFT']);
    assert.equal((await call('dean', 'POST', `/campuses/${c.id}/provider`, { provider: 'saml.example' })).status, 403); assert.equal((await call('boss', 'POST', `/campuses/${c.id}/provider`, { provider: 'saml.example' })).status, 200); assert.equal((await call(null, 'GET', '/campuses/find?domain=eng.example.edu')).body.campus.provider, 'saml.example');
  }, {}, { verify, txt: async h => dns[h] ?? [] });
});
