// Child activity history: what the child's session writes, what the parent report reads back, and the
// one-off move off the public users doc. Firestore is an in-memory stand-in; who may touch these paths is
// covered by scripts/testPrivacyRules.mjs.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { migrateUserActivity, type MigrationIO } from '../services/childActivityCore';

const db = new Map<string, any>();
const local = new Map<string, string>();
(globalThis as any).window = globalThis;
(globalThis as any).localStorage = {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => void local.set(k, v),
  removeItem: (k: string) => void local.delete(k),
};

const mockModule = (path: string, namedExports: Record<string, unknown>) =>
  mock.module(path.startsWith('.') ? new URL(path, import.meta.url).href : path, { namedExports });

mockModule('firebase/firestore', {
  doc: (_db: unknown, ...p: string[]) => p.join('/'),
  getDoc: async (path: string) => ({ data: () => structuredClone(db.get(path)) }),
  setDoc: async (path: string, data: any) => void db.set(path, structuredClone(data)),
  collection: () => null, query: () => null, where: () => null, limit: () => null,
  getDocs: async () => ({ empty: true, docs: [] }),
});
mockModule('../services/firebase.ts', { db: {} });
mockModule('../services/contentSafety.ts', { categoryForView: (v: string) => (v === 'GAMES' ? 'games' : 'learning') });
mockModule('../services/handwritingProgressService.ts', { loadHandwritingProgress: async () => null });
mockModule('../services/readingQuestService.ts', { loadReadingProgress: async () => null });
mockModule('../services/languageQuestService.ts', { loadLanguageProgress: async () => null });
mockModule('../services/voca/vocaStats.ts', { loadLocal: () => null, loadCloudSafe: async () => null });
mockModule('../services/assignmentTemplateService.ts', { fetchChildWork: async () => null });

const svc = await import('../services/childActivityService');
const KID = 'child_abc_1';
const child = { uid: KID, displayName: 'Kid', createdAt: 1 } as any;

test("what the child records is private, and reaches the parent's report on another device", async () => {
  await svc.recordChildActivityEvent(KID, { view: 'VOCA' });
  await svc.recordChildActivityEvent(KID, { view: 'GAMES', status: 'blocked', detail: 'Section restricted' });
  await svc.recordChildScreenTimeTick(KID, 'GAMES', 0.5);

  assert.deepEqual([...db.keys()].sort(), [`users/${KID}/childActivity/log`, `users/${KID}/childActivity/screenTime`]);
  local.clear(); // the parent's device has no local copy

  const report = await svc.loadChildActivityReport('parent', child);
  assert.equal(report.screenTime.totalMins, 0.5);
  assert.equal(report.screenTime.byCategory.games, 0.5);
  assert.equal(report.entries.length, 2);
  const blocked = report.entries.find(e => e.action === 'blocked_attempt')!;
  assert.equal(blocked.flaggedReason, 'Section restricted');
  assert.ok(report.entries.every(e => Number.isFinite(e.timestamp) && e.title));

  await svc.clearChildActivityHistory(KID);
  assert.equal((await svc.loadChildActivityReport('parent', child)).entries.length, 0);
});

const legacy = () => ({
  displayName: 'Kid',
  childActivityLog: [{ id: 'old', at: 5, view: 'GAMES', status: 'blocked', title: 'Blocked', detail: 'Why', category: 'games' }],
  screenTimeSummary: { date: '2026-01-02', totalMins: 7, byCategory: { games: 7 }, updatedAt: 9 },
});
function memoryIO(docs: Map<string, any>, failWrites = ''): MigrationIO {
  return {
    get: async p => structuredClone(docs.get(p)) ?? null,
    patch: async (p, data) => {
      if (failWrites && p.endsWith(failWrites)) return false;
      const next = { ...docs.get(p), ...structuredClone(data) };
      for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
      docs.set(p, next);
      return true;
    },
  };
}

test('migration: a dry run writes nothing', async () => {
  const docs = new Map([['users/k', legacy()]]);
  assert.equal(await migrateUserActivity(memoryIO(docs), 'k', legacy(), false), 'would-move');
  assert.deepEqual([...docs.keys()], ['users/k']);
  assert.deepEqual(docs.get('users/k'), legacy());
});

test('migration: moves both fields, keeps newer private data, and can be rerun', async () => {
  const docs = new Map<string, any>([
    ['users/k', legacy()],
    ['users/k/childActivity/log', { entries: [{ id: 'new', timestamp: 10, title: 'N', category: 'learning', action: 'view_opened' }] }],
  ]);
  const io = memoryIO(docs);
  assert.equal(await migrateUserActivity(io, 'k', legacy(), true), 'moved');
  assert.deepEqual(docs.get('users/k'), { displayName: 'Kid' });
  const entries = docs.get('users/k/childActivity/log').entries;
  assert.deepEqual(entries.map((e: any) => e.id), ['new', 'old']);
  assert.equal(entries[1].flaggedReason, 'Why');
  assert.equal(docs.get('users/k/childActivity/screenTime').dateKey, '2026-01-02');
  assert.equal(await migrateUserActivity(io, 'k', docs.get('users/k'), true), 'none');
});

test('migration: the public copy stays if a private write fails', async () => {
  for (const failing of ['/log', '/screenTime']) {
    const docs = new Map([['users/k', legacy()]]);
    assert.equal(await migrateUserActivity(memoryIO(docs, failing), 'k', legacy(), true), 'failed');
    assert.deepEqual(docs.get('users/k'), legacy());
  }
});
