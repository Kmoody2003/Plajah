import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateTelaDoc, TELA_SCHEMA_VERSION, isFromNewerBuild, schemaVersionOf } from '../services/tela/migrate';

test('unversioned documents upgrade and gain the fields readers assume', () => {
  const d = migrateTelaDoc<any>({ id: 'a', frames: null, devices: [], updatedAt: 5 });
  assert.equal(d.schemaVersion, TELA_SCHEMA_VERSION);
  assert.deepEqual(d.frames, []);
  assert.deepEqual(d.devices, {});
  assert.equal(d.title, 'Untitled document');
  assert.equal(d.ownerId, 'local');
  assert.equal(d.createdAt, 5);
  assert.equal(d.updatedAt, 5);
});

test('existing content and unknown fields survive', () => {
  const src = { id: 'b', title: 'Essay', ownerId: 'u1', frames: [{ id: 'f' }], devices: { x: { id: 'x', type: 'WRITER' } }, createdAt: 1, updatedAt: 2, futureThing: { keep: true } };
  const d = migrateTelaDoc<any>(src);
  assert.equal(d.title, 'Essay');
  assert.deepEqual(d.frames, [{ id: 'f' }]);
  assert.deepEqual(d.futureThing, { keep: true });
});

test('current documents pass through unchanged', () => {
  const src = { schemaVersion: TELA_SCHEMA_VERSION, id: 'c', title: 't', ownerId: 'o', frames: [], devices: {}, createdAt: 1, updatedAt: 1 };
  assert.equal(migrateTelaDoc(src), src);
});

test('a file from a newer build is not downgraded', () => {
  const src = { schemaVersion: TELA_SCHEMA_VERSION + 3, id: 'd', frames: 'whatever' };
  assert.ok(isFromNewerBuild(src));
  assert.equal(migrateTelaDoc(src), src);
});

test('non-documents are refused', () => {
  assert.throws(() => migrateTelaDoc(null));
  assert.throws(() => migrateTelaDoc([]));
  assert.throws(() => migrateTelaDoc({ frames: [] }));
  assert.equal(schemaVersionOf({ schemaVersion: -2 }), 0);
});
