// Plajah Drive library over HTTP: staff space, asset fields, stars, views, sharing with people and
// by link (password, expiry, view-only, folder boundaries). Run: npx tsx --test tests/driveLibrary.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createDriveRouter, type DriveRouteDeps } from '../routes/drive';
import { TiB } from '../services/drive/plans';

type Doc = Record<string, any>;
const NOW = Date.UTC(2026, 11, 1, 12);

function world() {
  const docs = new Map<string, Doc>();
  let n = 0, t = NOW;
  const mails: Array<{ to: string; itemName: string }> = [];
  const deps: DriveRouteDeps = {
    callerUid: async req => (req.headers.authorization ? req.headers.authorization.slice(7) : null),
    callerEmail: async req => (req.headers.authorization ? `${req.headers.authorization.slice(7)}@example.com` : undefined),
    enabled: () => true,
    store: { get: async p => structuredClone(docs.get(p) ?? null), set: async (p, d) => { docs.set(p, structuredClone(d)); return true; } },
    s3: () => ({ endpoint: 'https://s3.us-east-005.backblazeb2.com', region: 'us-east-005', bucket: 'plajah-dev', keyId: 'kid', appKey: 'secret' }),
    personal: async () => ({ plan: 'free', addOnSkus: [] }),
    orgPool: async () => null,
    orgAccess: async () => null,
    inDepartment: async () => false,
    isStaff: async uid => uid === 'staffer1',
    now: () => t,
    newId: () => `id_${String(++n).padStart(8, '0')}`,
    newSecret: () => `secret_${String(++n).padStart(20, '0')}`,
    uidForEmail: async e => (e.endsWith('@example.com') ? e.split('@')[0] : null),
    hashPassword: pw => `h:${pw}`,
    verifyPassword: (pw, stored) => stored === `h:${pw}`,
    notify: async (to, info) => { mails.push({ to: to.email, itemName: info.itemName }); },
    query: async (coll, field, value) => [...docs].filter(([p, d]) => p.startsWith(coll + '/') && d[field] === value).map(([p, d]) => ({ id: p.split('/')[1], data: structuredClone(d) })),
    remove: async p => docs.delete(p),
  };
  const file = (id: string, owner: string, name: string, parentId: string | null, extra: Doc = {}) =>
    docs.set(`driveFiles/${id}`, { owner: { kind: 'u', id: owner }, ownerKey: `u_${owner}`, name, mime: 'image/png', size: 1000, parentId, key: `drive/u/${owner}/${id}/v1`, createdAt: NOW, updatedAt: NOW, trashedAt: null, scan: 'clean', ...extra });
  const folder = (id: string, owner: string, name: string, parentId: string | null) =>
    docs.set(`driveFolders/${id}`, { owner: { kind: 'u', id: owner }, ownerKey: `u_${owner}`, name, parentId, createdAt: NOW, updatedAt: NOW, trashedAt: null });
  return { deps, docs, mails, file, folder, advance: (ms: number) => { t += ms; } };
}

async function call(deps: DriveRouteDeps, method: string, path: string, uid: string | null, body?: Doc, headers: Record<string, string> = {}) {
  const app = express();
  app.use('/api/drive', express.json(), createDriveRouter(deps));
  const server = app.listen(0);
  try {
    const port = (server.address() as AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/drive${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(uid ? { Authorization: `Bearer ${uid}` } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() as Doc };
  } finally { server.close(); }
}

test('Plajah staff get the top plan’s space; everyone else their own plan', async () => {
  const w = world();
  const staff = await call(w.deps, 'GET', '/usage', 'staffer1');
  assert.equal(staff.body.allowance, 10 * TiB);
  assert.equal(staff.body.staff, true);
  const user = await call(w.deps, 'GET', '/usage', 'person01');
  assert.equal(user.body.allowance, 5 * 1024 ** 3);
  assert.equal(user.body.staff, false);
});

test('asset fields: tags, status, rights, brand kit; bad status refused', async () => {
  const w = world();
  w.file('file0001', 'owner001', 'Logo.png', null);
  const r = await call(w.deps, 'PATCH', '/items/file0001', 'owner001', {
    tags: ['Brand', 'brand ', 'Logo', ''], status: 'APPROVED', brandKit: true, description: 'Main mark',
    rights: { owner: 'Grace Church', license: 'All rights reserved', expiresAt: NOW + 5 * 86_400_000, junk: 'x' },
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.item.tags, ['Brand', 'brand', 'Logo']);
  assert.equal(r.body.item.status, 'APPROVED');
  assert.equal(r.body.item.brandKit, true);
  assert.deepEqual(r.body.item.rights, { owner: 'Grace Church', license: 'All rights reserved', expiresAt: NOW + 5 * 86_400_000 });
  assert.equal(w.docs.get('driveFiles/file0001')!.approvedBy, 'owner001');
  assert.equal((await call(w.deps, 'PATCH', '/items/file0001', 'owner001', { status: 'SHIPPED' })).status, 400);
  assert.equal((await call(w.deps, 'PATCH', '/items/file0001', 'other001', { tags: ['x'] })).status, 404);
});

test('stars are per person; views search, filter and skip trashed folders', async () => {
  const w = world();
  w.folder('fold0001', 'owner001', 'Sermons', null);
  w.folder('fold0002', 'owner001', 'Old', null);
  w.file('file0001', 'owner001', 'Easter poster.png', 'fold0001', { tags: ['Easter'], status: 'IN_REVIEW' });
  w.file('file0002', 'owner001', 'Notes.pdf', null, { mime: 'application/pdf', updatedAt: NOW + 10, rights: { expiresAt: NOW + 86_400_000 } });
  w.file('file0003', 'owner001', 'Easter old.png', 'fold0002', { tags: ['Easter'] });
  const old = w.docs.get('driveFolders/fold0002')!; old.trashedAt = NOW;
  await call(w.deps, 'POST', '/items/file0001/star', 'owner001', { on: true });
  const starred = await call(w.deps, 'GET', '/items?view=starred', 'owner001');
  assert.deepEqual(starred.body.items.map((i: Doc) => i.id), ['file0001']);
  assert.equal(starred.body.items[0].where, 'Sermons');
  const search = await call(w.deps, 'GET', '/items?view=search&q=easter', 'owner001');
  assert.deepEqual(search.body.items.map((i: Doc) => i.id), ['file0001']);
  assert.deepEqual(search.body.tags, ['Easter']);
  assert.deepEqual((await call(w.deps, 'GET', '/items?view=assets&status=IN_REVIEW', 'owner001')).body.items.map((i: Doc) => i.id), ['file0001']);
  assert.deepEqual((await call(w.deps, 'GET', '/items?view=assets&type=pdf', 'owner001')).body.items.map((i: Doc) => i.id), ['file0002']);
  assert.deepEqual((await call(w.deps, 'GET', '/items?view=assets&expiring=1', 'owner001')).body.items.map((i: Doc) => i.id), ['file0002']);
  assert.deepEqual((await call(w.deps, 'GET', '/items?view=recent', 'owner001')).body.items.map((i: Doc) => i.id), ['file0002', 'file0001']);
});

test('share with people: email sent, shows in their Shared with me, read-only inside the folder only', async () => {
  const w = world();
  w.folder('fold0001', 'owner001', 'Team', null);
  w.folder('fold0002', 'owner001', 'Inner', 'fold0001');
  w.file('file0001', 'owner001', 'Plan.png', 'fold0002');
  w.file('file0002', 'owner001', 'Private.png', null);
  const made = await call(w.deps, 'POST', '/items/fold0001/shares', 'owner001', { type: 'user', emails: ['friend01@example.com', 'NEW@elsewhere.org', 'friend01@example.com'] });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(made.body.shares.length, 2);
  assert.equal(w.mails.length, 2);
  assert.equal(w.docs.get('driveFolders/fold0001')!.sharedCount, 2);
  assert.equal((await call(w.deps, 'POST', '/items/fold0001/shares', 'owner001', { type: 'user', emails: ['nope'] })).status, 400);

  const mine = await call(w.deps, 'GET', '/shared', 'friend01');
  assert.equal(mine.body.shares.length, 1);
  const sid = mine.body.shares[0].id;
  const top = await call(w.deps, 'GET', `/shared/${sid}/items`, 'friend01');
  assert.deepEqual(top.body.items.map((i: Doc) => i.id), ['fold0002']);
  const inner = await call(w.deps, 'GET', `/shared/${sid}/items?parent=fold0002`, 'friend01');
  assert.deepEqual(inner.body.path.map((p: Doc) => p.id), ['fold0001', 'fold0002']);
  assert.equal((await call(w.deps, 'GET', `/shared/${sid}/files/file0001/download`, 'friend01')).status, 200);
  assert.equal((await call(w.deps, 'GET', `/shared/${sid}/files/file0002/download`, 'friend01')).status, 404, 'outside the shared folder');
  assert.equal((await call(w.deps, 'GET', `/shared/${sid}/items`, 'stranger')).status, 404);

  // Revoke: gone for them, count drops.
  assert.equal((await call(w.deps, 'DELETE', `/shares/${sid}`, 'owner001')).status, 200);
  assert.equal((await call(w.deps, 'GET', `/shared/${sid}/items`, 'friend01')).status, 404);
  assert.equal(w.docs.get('driveFolders/fold0001')!.sharedCount, 1);
});

test('share links: no sign-in, password, expiry, view-only, owner notes hidden', async () => {
  const w = world();
  w.file('file0001', 'owner001', 'Flyer.png', null, { tags: ['secret tag'], description: 'internal' });
  const made = await call(w.deps, 'POST', '/items/file0001/shares', 'owner001', { type: 'link', password: 'open sesame', expiresAt: NOW + 86_400_000, allowDownload: false });
  const token = made.body.shares[0].id;
  assert.equal(made.body.shares[0].hasPassword, true);
  assert.equal((await call(w.deps, 'GET', `/public/${token}`, null)).body.code, 'password_required');
  assert.equal((await call(w.deps, 'GET', `/public/${token}`, null, undefined, { 'x-share-password': 'wrong' })).status, 401);
  const ok = await call(w.deps, 'GET', `/public/${token}`, null, undefined, { 'x-share-password': 'open sesame' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.root.tags, []);
  assert.equal(ok.body.root.description, '');
  const pw = { 'x-share-password': 'open sesame' };
  assert.equal((await call(w.deps, 'GET', `/public/${token}/files/file0001/download?inline=1`, null, undefined, pw)).status, 200, 'preview allowed');
  assert.equal((await call(w.deps, 'GET', `/public/${token}/files/file0001/download`, null, undefined, pw)).body.code, 'view_only');
  w.advance(2 * 86_400_000);
  assert.equal((await call(w.deps, 'GET', `/public/${token}`, null, undefined, pw)).status, 410);
});
