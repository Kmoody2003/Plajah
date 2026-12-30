import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { unzipSync, strFromU8 } from 'fflate';
import { withApi } from './museionReview.test';
import { copyFiles, eventText, fromPieces, osfId, readOsf, toPieces, type OsfCopy, type OsfHead } from '../services/museion/osf';
import { osfAddress } from '../routes/museionOsf';
import { projectPack } from '../services/museion/pack';

const sha = (b: string | Uint8Array) => createHash('sha256').update(b).digest('hex');
const A = 'https://api.osf.io/v2', user = (id: string, name: string, orcid?: string, status = 'VERIFIED') => ({ embeds: { users: { data: { id, attributes: { full_name: name, external_identity: orcid ? { ORCID: { id: orcid, status } } : {} } } } }, relationships: { users: { data: { id } } } });
const who = (u: any, permission: string, bibliographic: boolean, extra = {}) => ({ ...u, attributes: { permission, bibliographic, ...extra } });
const ANA = who(user('ana01', 'Ana Ruiz', '0000-0002-1825-0097'), 'admin', true), BO = who(user('bo002', 'Bo Lee', '0000-0001-5109-3700', 'LINK'), 'write', false), OLD = who({ embeds: { users: { errors: [] } } }, 'read', true, { unregistered_contributor: 'Cy O&#39;Neil' });
const node = (id: string, title: string, parent: string | null, people: any[], next: string | null = null) => ({ id, attributes: { title, description: `About ${title}`, public: true, date_created: '2020-01-02T03:04:05.000000', date_modified: '2021-01-02T03:04:05', tags: ['x'], wiki_enabled: true },
  relationships: { root: { data: { id: 'root1' } }, children: {}, ...(parent ? { parent: { data: { id: parent } } } : {}) }, embeds: { contributors: { data: people, links: { next } }, license: { data: { attributes: { name: 'CC-By' } } }, identifiers: { data: id === 'root1' ? [{ attributes: { category: 'doi', value: '10.17605/OSF.IO/ROOT1' } }] : [] }, files: { data: [{ attributes: { provider: 'osfstorage' } }, ...(id === 'kid01' ? [{ attributes: { provider: 'github' } }] : [])] } } });
const file = (n: string, id: string, body: string, kind = 'file') => ({ attributes: { kind, name: n, materialized_path: `/${n}`, size: body.length, date_modified: '2020-05-05T00:00:00', extra: { hashes: { sha256: sha(body) } } }, links: { upload: `https://files.osf.io/v1/resources/root1/providers/osfstorage/${id}`, html: `https://osf.io/${id.slice(0, 5)}/` }, relationships: { files: { links: { related: { href: `${A}/nodes/root1/files/osfstorage/${id}/` } } } } });
function fakeOsf(change: Record<string, any> = {}) {
  const asked: { url: string; auth?: string }[] = [], evt = (id: string, date: string, action: string, params = {}) => ({ id, attributes: { date, action, params }, embeds: { user: { data: { attributes: { full_name: 'Ana Ruiz' } } } }, relationships: { original_node: { data: { id: 'root1' } } } });
  const root = node('root1', 'Seeds &amp; soil', null, [ANA], `${A}/nodes/root1/contributors/?page=2`), kid = node('kid01', 'Lab two', 'root1', [BO]), deep = node('kid02', 'Lab two, part b', 'kid01', []), other = node('oth01', 'Orphan', 'hidden', []);
  const pages: Record<string, any> = {
    '/nodes/root1/': { data: root }, '/nodes/kid01/': { data: kid }, '/nodes/root1/contributors/': { data: [OLD], links: {} }, '/nodes/': { data: [root, kid, deep, other], links: {} },
    '/nodes/root1/files/osfstorage/': { data: [file('a.csv', 'aaaaaaaaaaaaaaaaaaaaaaaa', 'a,b\n1,2'), file('raw/', 'ffffffffffffffffffffffff', '', 'folder')], links: {} }, '/nodes/root1/files/osfstorage/ffffffffffffffffffffffff/': { data: [file('raw/b.txt', 'bbbbbbbbbbbbbbbbbbbbbbbb', 'bee')], links: {} },
    '/nodes/root1/wikis/': { data: [{ id: 'w1', attributes: { name: 'home', date_modified: '2020-02-02T00:00:00' }, links: { download: `${A}/wikis/wiki1/content/` } }], links: {} }, '/wikis/wiki1/content/': '# Hello',
    '/nodes/root1/logs/': { data: [evt('l2', '2020-03-01T00:00:00', 'osf_storage_file_added', { path: '/a.csv' }), evt('l1', '2020-01-02T00:00:00', 'project_created')], links: {} }, '/nodes/kid01/logs/': { data: [evt('l1', '2020-01-02T00:00:00', 'project_created')], links: {} },
    '/nodes/root1/registrations/': { data: [{ id: 'regis', attributes: { title: 'The plan', date_registered: '2020-02-01T00:00:00' }, embeds: { identifiers: { data: [] } } }], links: {} }, ...change,
  };
  const f = async (url: string, init?: RequestInit) => { const u = new URL(url); asked.push({ url, auth: (init?.headers as any)?.Authorization }); const x = u.hostname === 'api.osf.io' ? pages[u.pathname.replace('/v2', '')] ?? { data: [], links: {} } : new Response('no', { status: 404 }); return typeof x === 'number' ? new Response('{}', { status: x }) : x instanceof Response ? x : new Response(typeof x === 'string' ? x : JSON.stringify(x), { status: 200 }); };
  return { f, asked };
}

test('an OSF address is recognised in every form people paste, and nothing else is', () => {
  for (const s of ['ezcuj', 'osf.io/ezcuj', 'https://osf.io/ezcuj/', 'https://osf.io/ezcuj/wiki/home/', 'https://www.osf.io/ezcuj?view_only=1', '10.17605/OSF.IO/EZCUJ', 'https://doi.org/10.17605/OSF.IO/EZCUJ', ' https://osf.io/project/ezcuj ']) assert.equal(osfId(s), 'ezcuj', s);
  for (const s of ['', 'https://osf.io/preprints/psyarxiv/abcde', 'https://evil.example/ezcuj', 'https://osf.io.evil.example/ezcuj', 'ezcujx']) assert.equal(osfId(s), null, s);
});
test('a project comes with its components, people, files, wiki, history and registered plans', async () => {
  const { f } = fakeOsf(), c = await readOsf('root1', { fetch: f });
  assert.equal(c.title, 'Seeds & soil'); assert.equal(c.doi, '10.17605/OSF.IO/ROOT1'); assert.equal(c.created, Date.UTC(2020, 0, 2, 3, 4, 5));
  assert.deepEqual(c.parts.map(p => p.id), ['root1', 'kid01', 'kid02'], 'a component whose parent we cannot see is not passed off as ours');
  assert.deepEqual(c.people.map(p => [p.name, p.cited, p.orcid]), [['Ana Ruiz', true, '0000-0002-1825-0097'], ["Cy O'Neil", true, undefined], ['Bo Lee', false, undefined]], 'the second page is read, and an unproven ORCID iD is left out');
  assert.deepEqual(c.files.map(x => x.path), ['a.csv', 'raw/b.txt']); assert.equal(c.files[0].sha256, sha('a,b\n1,2')); assert.deepEqual(c.wikis.map(w => [w.name, w.text]), [['Home', '# Hello']]);
  assert.deepEqual(c.events.map(eventText), ['started the project', 'added a.csv'], 'oldest first, and shared entries once'); assert.equal(c.plans[0].title, 'The plan'); assert.match(c.notes.join(), /github/);
  assert.deepEqual((await readOsf('kid01', { fetch: f })).parts.map(p => p.id), ['kid01', 'kid02']);
});
test('a key goes to OSF and nowhere else, and trouble is put in words', async () => {
  const { f, asked } = fakeOsf(); await readOsf('root1', { fetch: f, key: 'k1' }); assert.ok(asked.length > 8 && asked.every(a => a.auth === 'Bearer k1' && a.url.startsWith('https://api.osf.io/')));
  const bad = fakeOsf({ '/nodes/root1/contributors/': { data: [], links: { next: 'https://evil.example/v2/x' } } }); await assert.rejects(readOsf('root1', { fetch: bad.f, key: 'k1' }), /not its own/); assert.ok(bad.asked.every(a => !a.url.includes('evil')));
  await assert.rejects(readOsf('root1', { fetch: fakeOsf({ '/nodes/root1/': 401 }).f }), (e: any) => e.needsKey && /private/.test(e.message)); await assert.rejects(readOsf('root1', { fetch: fakeOsf({ '/nodes/root1/': 404 }).f }), /no project/);
  await assert.rejects(readOsf('root1', { fetch: fakeOsf({ '/nodes/root1/logs/': 429 }).f }), /limits how much/, 'half a project is never passed off as a whole one');
  const part = await readOsf('root1', { fetch: fakeOsf({ '/nodes/root1/wikis/': 404 }).f }); assert.match(part.notes.join(), /Wiki pages in “Seeds & soil” could not be read/); assert.equal(part.files.length, 2);
});
test('a large project asks for a key early, and folders inside folders all come', async () => {
  const deep: Record<string, any> = {}; const id = (i: number) => String(i).padStart(24, 'c'); for (let i = 0; i < 80; i++) deep[`/nodes/root1/files/osfstorage/${id(i)}/`] = { data: [file(`f${i}.txt`, `${'d'.repeat(20)}${1000 + i}`, 'x'), ...(i < 79 ? [file(`d${i + 1}/`, id(i + 1), '', 'folder')] : [])], links: {} }; deep['/nodes/root1/files/osfstorage/'] = { data: [file('d0/', id(0), '', 'folder')], links: {} };
  const a = fakeOsf(deep); await assert.rejects(readOsf('root1', { fetch: a.f }), (e: any) => e.needsKey && /too large/.test(e.message)); assert.ok(a.asked.length <= 61, `${a.asked.length}`); assert.equal((await readOsf('root1', { fetch: fakeOsf(deep).f, key: 'k' })).files.length, 80);
});
test('the copy survives being cut into pieces, whatever the alphabet', () => {
  const c = { title: '😀é'.repeat(150_000), files: [] } as unknown as OsfCopy, p = toPieces(c); assert.ok(p.length > 1); assert.deepEqual(fromPieces(p.map(x => Buffer.from(x, 'utf8').toString('utf8'))), c);
});
test('files are copied into folders, and one that does not match its fingerprint is refused', async () => {
  const c = await readOsf('root1', { fetch: fakeOsf().f }), put: string[] = [], shelf = { room: async () => 1e9, folder: async (n: string, p: string | null) => `${p ?? ''}/${n}`, put: async (f: File, p: string) => { put.push(`${p}/${f.name}`); } }, signal = new AbortController().signal, hash = async (b: ArrayBuffer) => sha(new Uint8Array(b));
  const r = await copyFiles(c, shelf, { signal, hash, fetch: async u => new Response(u.includes('aaaa') ? 'a,b\n1,2' : 'changed') });
  assert.equal(r.files, 1); assert.deepEqual(put, ['/Seeds & soil (from OSF)/Seeds & soil/a.csv']); assert.match(r.missed[0].path, /raw\/b\.txt/); assert.match(r.missed[0].why, /fingerprint/);
  await assert.rejects(copyFiles(c, { ...shelf, room: async () => 3 }, { signal, hash }), /your Drive has 3 bytes free/);
});
test('the relay reads OSF projects and refuses every other address', async () => {
  for (const u of ['https://api.osf.io/v2/nodes/ezcuj/?embed=contributors', 'https://api.osf.io/v2/nodes/?filter[root]=ezcuj', 'https://api.osf.io/v2/nodes/ezcuj/files/osfstorage/553e69248c5e4a219919ea54/', 'https://api.osf.io/v2/wikis/ctw3b/content/']) assert.equal(osfAddress(u, 'api').hostname, 'api.osf.io');
  for (const u of ['http://api.osf.io/v2/nodes/ezcuj/', 'https://api.osf.io.evil.example/v2/nodes/ezcuj/', 'https://a:b@api.osf.io/v2/nodes/ezcuj/', 'https://api.osf.io:444/v2/nodes/ezcuj/', 'https://api.osf.io/v2/users/me/', 'https://api.osf.io/v2/nodes/../users/me/', 'http://169.254.169.254/', 'file:///etc/passwd', '']) assert.throws(() => osfAddress(u, 'api'), /not an OSF address/, u);
  let n = 0, to = 'https://x.compat.objectstorage.us-ashburn-1.oraclecloud.com/f'; const ask = (u: string, k = 'read') => `/osf/${k}?u=${encodeURIComponent(u)}`, F = 'https://files.osf.io/v1/resources/ezcuj/providers/osfstorage/553e69248c5e4a219919ea54';
  await withApi(async call => {
    const u = ask('https://api.osf.io/v2/nodes/ezcuj/'); assert.equal((await call(null, 'GET', u)).status, 401); assert.deepEqual((await call('ada', 'GET', u)).body, { ok: 1 }); await call('ada', 'GET', u); assert.equal(n, 1, 'kept for a few minutes');
    assert.equal((await call('ada', 'GET', ask('https://example.org/'))).status, 400); assert.equal((await call('ada', 'GET', ask(F, 'file'))).body.url, to); to = 'https://evil.example/f'; assert.equal((await call('ada', 'GET', ask(F, 'file'))).status, 502);
  }, {}, { osfFetch: async u => { n++; return u.includes('files.osf.io') ? new Response(null, { status: 302, headers: { location: to } }) : new Response('{"ok":1}', { headers: { 'content-type': 'application/vnd.api+json' } }); } });
});

const head: OsfHead = { id: 'root1', title: 'Seeds & soil', about: '', created: 1e12, modified: 1.1e12, public: true, tags: [], people: [{ id: 'ana01', name: 'Ana Ruiz', cited: true, role: 'admin', orcid: '0000-0002-1825-0097' }] };
const body = (pieces: string[], people: object[] = [{ id: 'bo002', name: 'Bo Lee', cited: false, role: 'write' }]) => ({ title: 'Seeds and soil', question: 'Do seeds change the soil?', discipline: 'earth', origin: { id: 'root1', title: 'Made up', public: true, people, pieces: pieces.map(sha), created: 1e12, modified: 1.1e12, plans: [], notes: [], count: { parts: 3, files: 2, bytes: 11, wikis: 1, events: 2 } } });
test('a brought-in project keeps everyone OSF credits, whatever the browser says, and the record holds', async () => {
  const c = await readOsf('root1', { fetch: fakeOsf().f }), pieces = toPieces(c);
  await withApi(async call => {
    const made = await call('ada', 'POST', '/projects/import', body(pieces)); assert.equal(made.status, 200); const p = made.body.project, at = `/projects/${p.id}`;
    assert.equal(p.origin.title, 'Seeds & soil', 'OSF’s title, not the browser’s'); assert.ok(p.origin.checked); assert.deepEqual(p.origin.people.map((x: any) => x.name), ['Ana Ruiz', 'Bo Lee']); assert.deepEqual(p.ledger.map((e: any) => e.kind), ['STARTED', 'BROUGHT_IN']); assert.equal(p.visibility, 'PRIVATE'); assert.deepEqual(p.plans, [], 'nothing from OSF is passed off as fixed here');
    assert.equal((await call('ada', 'POST', `${at}/import/0`, { text: 'forged' })).status, 400); assert.equal((await call('ben', 'POST', `${at}/import/0`, { text: pieces[0] })).status, 404); assert.equal((await call('ada', 'GET', `${at}/import/0`)).body.text, null);
    assert.equal((await call('ada', 'POST', `${at}/import/0`, { text: pieces[0] })).status, 200); assert.deepEqual(fromPieces([(await call('ada', 'GET', `${at}/import/0`)).body.text]), JSON.parse(JSON.stringify(c)));
    await call('ada', 'POST', `${at}/visibility`, { public: true }); const seen = (await call(null, 'GET', at)).body.project; assert.deepEqual(seen.origin.people.map((x: any) => x.name), ['Ana Ruiz'], 'only the citation is shown to outsiders'); assert.equal((await call(null, 'GET', `${at}/import/0`)).status, 404);
    const now = (await call('ada', 'POST', `${at}/copied`, { files: 2, bytes: 11, missed: 0 })).body.project; assert.equal(now.origin.copied.files, 2);
    const z = unzipSync((await projectPack({ project: now, sources: [], proofs: [], at: 1.8e12, osf: pieces[0] }, async () => null)).bytes); assert.match(strFromU8(z['osf/credits.csv']), /Ana Ruiz/); assert.match(strFromU8(z['osf/files.csv']), /raw\/b\.txt/); assert.match(strFromU8(z['ro-crate-metadata.json']), /isBasedOn/);
    const sealed = JSON.parse(/id="data">(.*?)<\/script>/s.exec(strFromU8(z['record.html']))![1]).sealed, { digestOf } = await import('../services/museion/ledger'), known = new Set(now.ledger.map((e: any) => e.digest)); for (const x of sealed) assert.ok(known.has(await digestOf(x)), 'every sealed thing in the download matches the record'); assert.ok(sealed.length >= 2);
  }, {}, { osf: async () => head });
});
test('a private OSF project says who read it, and a large one arrives whole', async () => {
  const big = ['x'.repeat(199_000), 'é'.repeat(200_000)];
  await withApi(async call => {
    const p = (await call('ada', 'POST', '/projects/import', body(big))).body.project; assert.equal(p.origin.checked, undefined); assert.equal(p.origin.title, 'Made up'); assert.equal((await call('ada', 'POST', `/projects/${p.id}/import/1`, { text: big[1] })).status, 200);
    assert.equal((await call('ada', 'POST', '/projects/import', body([]))).status, 400); assert.equal((await call('ada', 'POST', '/projects/import', { ...body(big), origin: { ...body(big).origin, id: 'https://evil.example' } })).status, 400); assert.equal((await call(null, 'POST', '/projects/import', body(big))).status, 401);
    assert.equal((await call('ada', 'POST', `/projects/${(await call('ada', 'POST', '/projects', { title: 'Plain', question: 'Is this one from here?', discipline: 'earth' })).body.project.id}/copied`, {})).status, 409);
  }, {}, { osf: async () => null });
});
