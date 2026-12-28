import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { HELD_FILMS, HELD_FILMS_FROM, isHeldFilm, isHeldRecord, keepsHeldFilms } from '../data/heldFilms';
import { setHeldFilmsOpen } from '../services/heldFilmGate';
import * as catalog from '../services/archiveContentService';
import { CLASSIC_DIRECTORS } from '../data/classicDirectors';
import { ARCHIVE_FILM_ITEMS } from '../services/filmIngestSources';
import { getSelfHostedFilm } from '../services/selfHostedFilms';
import { createAdminFilmIngestRouter } from '../routes/adminFilmIngest';

afterEach(() => setHeldFilmsOpen(true));

test('who keeps the held films', () => {
  const before = HELD_FILMS_FROM - 1, after = HELD_FILMS_FROM;
  assert.equal(keepsHeldFilms(null), false, 'signed out');
  assert.equal(keepsHeldFilms({ createdAt: before }), true, 'an account from before');
  assert.equal(keepsHeldFilms({ createdAt: after }), false, 'a new account');
  assert.equal(keepsHeldFilms({ createdAt: NaN }), false, 'an account with no known date');
  assert.equal(keepsHeldFilms({ createdAt: before, guest: true }), false, 'a guest session');
  assert.equal(keepsHeldFilms({ createdAt: after, admin: true }), true, 'an admin, however new');
});

test('a held film is known by its id, its record id and its archive item', () => {
  assert.ok(isHeldFilm('intl-rashomon-1950') && isHeldFilm('public_domain_intl-rashomon-1950'));
  assert.ok(isHeldFilm(ARCHIVE_FILM_ITEMS['intl-rashomon-1950']));
  assert.ok(isHeldRecord({ id: 'public_domain_intl-ugetsu-1953' }));
  for (const id of ['', undefined, 'vid_123', 'us-plan-9-1957', 'europeana-metropolis-1927']) assert.equal(isHeldFilm(id), false);
});

const lists = () => Object.entries(catalog).filter(([k, v]) => /^(ALL_)?CURATED_/.test(k) && Array.isArray(v)) as [string, any[]][];
const held = () => [...lists().flatMap(([, l]) => l), ...catalog.HALLOWEEN_CURATED_SECTIONS.flatMap(s => s.items), ...catalog.HALLOWEEN_DOUBLE_FEATURES.flatMap(d => d.films)].filter(f => isHeldFilm(f.identifier));

test('the lists lose exactly the held films, and get them back in the same order', async () => {
  const whole = lists().map(([k, l]) => [k, l.map(f => f.identifier ?? f.id)] as const);
  assert.ok(held().length > 40);
  setHeldFilmsOpen(false);
  assert.equal(held().length, 0);
  for (const [k, ids] of whole) assert.deepEqual((catalog as any)[k].map((f: any) => f.identifier ?? f.id), ids.filter(id => !isHeldFilm(id)), k);
  assert.equal(await catalog.fetchArchiveVideoById('intl-rashomon-1950'), null, 'a link does not open it');
  assert.equal(await catalog.fetchArchiveVideoById(ARCHIVE_FILM_ITEMS['intl-rashomon-1950']), null, 'nor a link to the archive item');
  assert.ok(await catalog.fetchArchiveVideoById('us-plan-9-1957'), 'other films still open');
  const playable = () => CLASSIC_DIRECTORS.flatMap(d => d.filmography).filter(w => isHeldFilm(w.platformFilmId)).length;
  assert.equal(playable(), 0, 'a biography offers no way to play one');
  setHeldFilmsOpen(true);
  assert.ok(playable() > 5);
  for (const [k, ids] of whole) assert.deepEqual((catalog as any)[k].map((f: any) => f.identifier ?? f.id), ids, k);
  assert.ok(await catalog.fetchArchiveVideoById('intl-rashomon-1950'));
});

test('for those who keep them, a held film plays from its original file, never from Mux', () => {
  for (const f of catalog.ALL_CURATED_ARCHIVE_FILMS.filter(f => HELD_FILMS.has(f.identifier))) {
    assert.equal(getSelfHostedFilm(f.identifier), undefined);
    assert.doesNotMatch(JSON.stringify(catalog.archiveVideoToAlbum(f)), /stream\.mux\.com/, f.identifier);
  }
});

test('the open server routes hand out no held film', async () => {
  const was = process.env.NODE_ENV; process.env.NODE_ENV = 'production';
  const server = express().use('/f', createAdminFilmIngestRouter()).listen(0);
  try {
    const at = `http://127.0.0.1:${(server.address() as any).port}/f`;
    for (const p of ['resolve', 'stream', 'proxy-stream']) for (const id of ['intl-rashomon-1950', 'public_domain_intl-rashomon-1950', ARCHIVE_FILM_ITEMS['intl-rashomon-1950']])
      assert.equal((await fetch(`${at}/${p}/${id}`)).status, 403, `${p}/${id}`);
    const ask = (identifier: string) => fetch(`${at}/ensure-on-platform`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identifier }) });
    assert.equal((await ask('intl-rashomon-1950')).status, 403);
    assert.equal((await fetch(`${at}/resolve/us-plan-9-1957`)).status, 200);
  } finally { process.env.NODE_ENV = was; server.close(); }
});
