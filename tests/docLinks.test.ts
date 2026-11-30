// docLinks.test.ts — "anyone with the link" for Tela docs, and the creative-project index Drive + Content HQ read.
// Run with: npx tsx --test tests/docLinks.test.ts

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { docLinkUrl, isLinkAccess, isLinkToken, linkablePid, withLinkKey } from '../services/tela/share/docLinks';
import { readTelaShareLink } from '../services/tela/share/shareModes';
import { canReadTelaMedia, mediaPidsIn, parseTelaMediaPath } from '../services/telaDocPolicy';
import {
  appFor, CREATIVE_APPS, entryFromFabula, entryFromHead, entryFromScript, filterEntries, melosProductionOf, mergeEntries, renamedJson,
} from '../services/creativeCloud/projectIndex';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';

describe('link tokens and URLs', () => {
  test('tokens are long url-safe strings only', () => {
    assert.ok(isLinkToken(TOKEN));
    assert.ok(!isLinkToken('short'));
    assert.ok(!isLinkToken(`${TOKEN}/..`));
    assert.ok(!isLinkToken(undefined));
  });
  test('access is view or edit', () => {
    assert.ok(isLinkAccess('view') && isLinkAccess('edit'));
    assert.ok(!isLinkAccess('owner') && !isLinkAccess(''));
  });
  test('only Tela project ids can have a link', () => {
    assert.deepEqual(linkablePid('tela__tela_1_abc'), { kind: 'tela', localId: 'tela_1_abc' });
    assert.equal(linkablePid('fabula__x'), null);
    assert.equal(linkablePid('tela__'), null);
    assert.equal(linkablePid('tela__a/b'), null);
    assert.equal(linkablePid('nokind'), null);
  });
  test('the link round-trips through the shared-doc URL reader', () => {
    const url = docLinkUrl('https://plajah.com/', 'tela_1_abc', TOKEN);
    assert.equal(url, `https://plajah.com/?view=tela&doc=tela_1_abc&k=${TOKEN}`);
    assert.deepEqual(readTelaShareLink(new URL(url).search), { localId: 'tela_1_abc', mode: 'view', key: TOKEN });
  });
  test('a bad key is dropped, the rest of the link still reads', () => {
    assert.deepEqual(readTelaShareLink('?view=tela&doc=d1&k=bad'), { localId: 'd1', mode: 'view' });
  });
});

describe('media in a linked document', () => {
  const doc = JSON.stringify({
    a: '/api/tela-media/tela__d1/user/u1/p1.png',
    b: 'https://plajah.com/api/tela-media/tela__d1/org/o1/u1/p2.jpg?v=2',
    c: '/api/tela-media/tela__d1/user/u1/p3.png?k=OLDOLDOLDOLDOLDOLDOLDOLD',
    d: 'https://example.com/plain.png',
  });
  test('every media URL gets the link key, keeping other params and replacing an old key', () => {
    const out = JSON.parse(withLinkKey(doc, TOKEN));
    assert.equal(out.a, `/api/tela-media/tela__d1/user/u1/p1.png?k=${TOKEN}`);
    assert.equal(out.b, `https://plajah.com/api/tela-media/tela__d1/org/o1/u1/p2.jpg?v=2&k=${TOKEN}`);
    assert.equal(out.c, `/api/tela-media/tela__d1/user/u1/p3.png?k=${TOKEN}`);
    assert.equal(out.d, 'https://example.com/plain.png');
  });
  test('rewritten media still parses to the same pids', () => {
    assert.deepEqual(mediaPidsIn(withLinkKey(doc, TOKEN)), mediaPidsIn(doc));
  });
  test('a link lets a signed-out viewer read only the media its document refers to', () => {
    const shared = { ownerId: 'owner', members: { owner: 'owner' }, memberIds: ['owner'] };
    const media = parseTelaMediaPath('tela-media/tela__d1/user/owner/p1.png')!;
    const other = parseTelaMediaPath('tela-media/tela__secret/user/owner/p9.png')!;
    const base = { uid: null, project: shared, org: null, isActiveOrgMember: false, release: null };
    assert.equal(canReadTelaMedia({ ...base, media }), false, 'a shared doc is members-only without the link');
    assert.equal(canReadTelaMedia({ ...base, media, linkMediaPids: ['tela__d1'] }), true);
    assert.equal(canReadTelaMedia({ ...base, media: other, linkMediaPids: ['tela__d1'] }), false, 'the key opens nothing else');
    assert.equal(canReadTelaMedia({ ...base, media, linkMediaPids: null }), false, 'a link turned off opens nothing');
  });
});

describe('creative project index', () => {
  test('creative-cloud heads become entries; app, title and edit time come along', () => {
    const e = entryFromHead({ kind: 'tela', localId: 'tela_1', title: 'Flyer', updatedAt: 200, createdAt: 100, sizeBytes: 42, updatedByDeviceLabel: 'Laptop · Chrome' })!;
    assert.equal(e.key, 'cloud:tela__tela_1');
    assert.equal(e.title, 'Flyer');
    assert.equal(e.updatedAt, 200);
    assert.equal(e.detail, 'Saved from Laptop · Chrome');
    assert.equal(entryFromHead({ kind: 'tela' }), null);
  });
  test('Fabula and Lorea indexes join the same list', () => {
    const f = entryFromFabula({ id: 'p1', title: 'Doc', type: 'documentary', updated: 300, sceneCount: 2 })!;
    assert.equal(f.kind, 'fabula');
    assert.equal(f.detail, 'Documentary · 2 scenes');
    const s = entryFromScript('s1', { title: 'Pilot', updatedAt: { seconds: 5 } })!;
    assert.equal(s.updatedAt, 5000);
  });
  test('merge is newest first and keeps the newer copy of a repeated key', () => {
    const a = entryFromHead({ kind: 'tela', localId: 'x', title: 'Old', updatedAt: 1 })!;
    const b = entryFromHead({ kind: 'tela', localId: 'x', title: 'New', updatedAt: 9 })!;
    const c = entryFromFabula({ id: 'f', title: 'Film', updated: 5 })!;
    assert.deepEqual(mergeEntries([a, c], [b]).map((e) => e.title), ['New', 'Film']);
  });
  test('every listed app opens by id or says it cannot; Tela shares by link', () => {
    assert.equal(CREATIVE_APPS.tela.share, 'link');
    assert.ok(CREATIVE_APPS.tela.open && 'event' in CREATIVE_APPS.tela.open && CREATIVE_APPS.tela.open.event === 'plajah:openTela');
    assert.ok(CREATIVE_APPS.fabula.open && 'fabula' in CREATIVE_APPS.fabula.open);
    assert.ok(CREATIVE_APPS.beats.open && 'event' in CREATIVE_APPS.beats.open && CREATIVE_APPS.beats.open.detail('g1').grooveId === 'g1');
    assert.equal(appFor('mystery-kind').share, 'none');
    assert.equal(appFor('mystery-kind').label, 'Mystery kind');
  });
  test('Chora album ids carry their production', () => {
    assert.equal(melosProductionOf('prod9__proj1'), 'prod9');
    assert.equal(melosProductionOf('_local__proj1'), undefined);
  });
  test('search matches title or app; the Chora filter takes grooves and albums', () => {
    const list = [
      entryFromHead({ kind: 'beats', localId: 'g', title: 'Groove A', updatedAt: 3 })!,
      entryFromHead({ kind: 'melos', localId: 'p__m', title: 'Album', updatedAt: 2 })!,
      entryFromHead({ kind: 'tela', localId: 't', title: 'Poster', updatedAt: 1 })!,
    ];
    assert.equal(filterEntries(list, '', 'chora').length, 2);
    assert.deepEqual(filterEntries(list, 'tela').map((e) => e.title), ['Poster']);
  });
  test('rename writes the name where the project keeps it', () => {
    assert.equal(JSON.parse(renamedJson('{"name":"Groove","bpm":90}', 'Night')!).name, 'Night');
    assert.equal(JSON.parse(renamedJson('{"publishing":{"title":"A"}}', 'B')!).publishing.title, 'B');
    assert.equal(JSON.parse(renamedJson('{"x":1}', 'C')!).title, 'C');
    assert.equal(renamedJson('not json', 'D'), null);
  });
});
