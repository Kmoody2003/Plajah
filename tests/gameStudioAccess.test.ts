// Plajah Game Studio is admin-only while it's readied; everyone else sees "Coming soon".
import test from 'node:test';
import assert from 'node:assert/strict';
import { quickAccess, fetchStudioAccess } from '../services/gamestudio/access';
import { WORKSPACES } from '../services/workspace/workspaces';
import { ROOM_IDS, parseLaunch } from '../services/build/launch';

const res = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

test('the owner is admin before the server answers; everyone else waits', () => {
  assert.equal(quickAccess('kmoody2003@gmail.com'), 'admin');
  assert.equal(quickAccess('someone@example.com'), 'checking');
  assert.equal(quickAccess(null), 'checking');
});

test('the server decides: admin true opens the Studio, anything else is Coming soon', async () => {
  const tok = async () => 'token';
  assert.equal(await fetchStudioAccess(tok, async () => res(200, { admin: true })), 'admin');
  assert.equal(await fetchStudioAccess(tok, async () => res(200, { admin: false })), 'coming-soon');
  assert.equal(await fetchStudioAccess(tok, async () => res(403, { error: 'no' })), 'coming-soon');
  assert.equal(await fetchStudioAccess(tok, async () => { throw new Error('offline'); }), 'coming-soon');
  assert.equal(await fetchStudioAccess(async () => null, async () => res(200, { admin: true })), 'coming-soon');
});

test('the access request carries the bearer token', async () => {
  let auth = '';
  await fetchStudioAccess(async () => 'abc', async (_u, init) => { auth = String((init?.headers as any)?.Authorization); return res(200, { admin: true }); });
  assert.equal(auth, 'Bearer abc');
});

test('Game Studio is the admin-only workspace, and Build can launch it', () => {
  const gs = WORKSPACES.find(w => w.id === 'game-studio');
  assert.equal(gs?.access, 'admin');
  assert.equal(gs?.name, 'Plajah Game Studio');
  assert.deepEqual(WORKSPACES.filter(w => w.access === 'admin').map(w => w.id), ['game-studio']);
  assert.ok(ROOM_IDS.includes('game'));
  assert.equal(parseLaunch(JSON.stringify({ room: 'game' }))?.room, 'game');
});
