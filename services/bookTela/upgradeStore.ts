// Browser I/O for the Book <-> Tela upgrade. Everything pure lives in upgrade.ts / bookToTela.ts; this file only
// moves bytes: the author's working Tela doc (telaStore, OPFS-first), the upgrade record incl. the original-chapters
// snapshot (IndexedDB, device-local and author-private), and the published reader bundle (Firestore
// albums/{id}/telaVersions/{versionId}, write-once, rule-gated for paid books).
//
// Offline for readers: published bundles are cached in IndexedDB (immutable per versionId, so the cache never
// goes stale) and are read from the cache first, so a book opened once keeps working without a network.

import type { TelaDoc } from '../../types';
import type { BookSource, BookTelaUpgrade } from './types';
import { createUpgrade, makeBundle, type BookTelaBundle, type VersionStamp } from './upgrade';
import { telaDocToBook } from './bookToTela';
import { bundleFromVersionDoc } from './bundleStorage';
import type { PublishUpdate } from '../bookEditions/policy';
import { CANVAS_BRAND } from '../tela/telaBrand';

export const MAX_BUNDLE_BYTES = 900_000;

// ── IndexedDB (tiny key/value) ───────────────────────────────────────────────

const IDB = 'plajah-book-tela';
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(IDB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('upgrades', { keyPath: 'bookId' }); r.result.createObjectStore('bundles', { keyPath: 'key' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function kv<T>(store: 'upgrades' | 'bundles', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T>((res, rej) => { const rq = fn(db.transaction(store, mode).objectStore(store)); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  } catch { return undefined; }
}

export const saveUpgrade = (u: BookTelaUpgrade) => kv('upgrades', 'readwrite', s => s.put(u));
export const loadUpgrade = (bookId: string) => kv<BookTelaUpgrade | undefined>('upgrades', 'readonly', s => s.get(bookId));
export const deleteUpgrade = (bookId: string) => kv('upgrades', 'readwrite', s => s.delete(bookId));

// ── author flow ──────────────────────────────────────────────────────────────

/** Opt-in upgrade: build the doc, persist doc + record. Never touches the book's chapters. */
export async function upgradeBook(book: BookSource, opts: Parameters<typeof createUpgrade>[1] = {}): Promise<{ upgrade: BookTelaUpgrade; doc: TelaDoc }> {
  const { saveTelaDoc } = await import('../telaStore');
  const r = createUpgrade(book, { ...opts, ownerId: opts.ownerId ?? book.ownerId });
  await saveTelaDoc(r.doc);
  await saveUpgrade(r.upgrade);
  return { upgrade: r.upgrade, doc: r.doc };
}

/** Pull text edits made in Tela back into the book's chapters (the single source of truth is the Tela doc). */
export async function syncFromTela(book: BookSource, upgrade: BookTelaUpgrade) {
  const { loadTelaDoc } = await import('../telaStore');
  const doc = await loadTelaDoc(upgrade.docId);
  if (!doc) return null;
  return { doc, ...telaDocToBook(doc, book) };
}

/**
 * Freeze a version, copy it to Firestore for readers on other devices, and flag the album. `update` says what
 * kind of release this is (correction / minor update / new edition, free or paid) — the server stamps the
 * edition and records it on the ledger (services/bookEditions/policy.ts decides who sees it).
 */
export async function publishBookTela(album: { id: string; ownerId: string; price?: number }, book: BookSource, upgrade: BookTelaUpgrade, label?: string, update?: PublishUpdate | null): Promise<{ ok: boolean; versionId?: string; error?: string }> {
  const [{ loadTelaDoc, publishTelaVersion }, { doc: fsDoc, setDoc, updateDoc, deleteField }, { db, auth }] = await Promise.all([
    import('../telaStore'), import('firebase/firestore'), import('../backendService'),
  ]);
  const user = auth.currentUser;
  if (!user || user.uid !== album.ownerId) return { ok: false, error: 'Only the author can publish this book.' };
  const live = await loadTelaDoc(upgrade.docId);
  if (!live) return { ok: false, error: `The ${CANVAS_BRAND} document for this book is not on this device. Open the book on the device where you upgraded it.` };
  const { ok, version } = await publishTelaVersion({ ...live, updatedAt: Date.now() }, label);
  if (!ok) return { ok: false, error: `Could not store the ${CANVAS_BRAND} version on this device.` };
  const synced = telaDocToBook(version.bundle, book);
  const bundle: BookTelaBundle = makeBundle({ ...book, chapters: synced.chapters }, upgrade, version.bundle, version.versionId, Date.now(), label);
  const bundleJson = JSON.stringify(bundle);
  if (bundleJson.length > MAX_BUNDLE_BYTES) return { ok: false, error: `This book is too large to publish as a ${CANVAS_BRAND} edition (embedded images?). Use uploaded image links instead of pasted image data.` };
  try {
    await setDoc(fsDoc(db, 'albums', album.id, 'telaVersions', version.versionId), { versionId: version.versionId, bookId: book.id, ownerId: user.uid, createdAt: bundle.createdAt, ...(label ? { label } : {}), bundleJson });
    await updateDoc(fsDoc(db, 'albums', album.id), {
      'bookTela.enabled': true, 'bookTela.docId': upgrade.docId, 'bookTela.versionId': version.versionId, 'bookTela.upgradedAt': upgrade.upgradedAt,
      'bookTela.layoutPreference': upgrade.layoutPreference ?? 'AUTO', 'bookTela.enhancementCount': upgrade.enhancements.length,
      // The author's page-turn choice rides on the album (small) so the classic reader and the Tela reader both see it; deleteField when it is back to Auto (Firestore rejects undefined).
      'bookTela.pageTurn': bundle.pageTurn ?? deleteField(),
    });
    // The album's (small) version list — what readers pick from — is written by the server, which owns the
    // edition registry and the ledger. Until it lands the version exists but no reader is routed to it.
    const res = await fetch(`/api/books/${encodeURIComponent(album.id)}/tela-versions/${encodeURIComponent(version.versionId)}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ update: update ?? null }),
    });
    if (!res.ok) return { ok: false, versionId: version.versionId, error: (await res.json().catch(() => null))?.error || 'The edition was saved but could not be released to readers. Publish again to retry.' };
    await saveUpgrade({ ...upgrade, publishedVersionId: version.versionId });
    return { ok: true, versionId: version.versionId };
  } catch (e) { return { ok: false, error: e instanceof Error ? e.message : 'Publish failed.' }; }
}

/** Turn the Tela edition off for readers (classic reader again). Versions stay: buyers pinned to them keep reading. */
export async function disableBookTela(albumId: string): Promise<void> {
  const [{ doc: fsDoc, updateDoc }, { db }] = await Promise.all([import('firebase/firestore'), import('../backendService')]);
  await updateDoc(fsDoc(db, 'albums', albumId), { 'bookTela.enabled': false });
}

// ── reader side ──────────────────────────────────────────────────────────────

const _memBundles = new Map<string, BookTelaBundle>();

/** Register a prebuilt bundle in memory so loadReaderBundle resolves immediately without waiting on network or IndexedDB. */
export function registerMemoryBundle(albumId: string, versionId: string, bundle: BookTelaBundle): void {
  _memBundles.set(`${albumId}:${versionId}`, bundle);
}

async function cacheBundle(albumId: string, versionId: string, json: string) { await kv('bundles', 'readwrite', s => s.put({ key: `${albumId}:${versionId}`, albumId, versionId, json, at: Date.now() })); }

/** Load one immutable bundle (memory, IndexedDB, then network). Returns null when unavailable: caller falls back to the classic reader. */
export async function loadReaderBundle(albumId: string, versionId: string): Promise<BookTelaBundle | null> {
  const key = `${albumId}:${versionId}`;
  const mem = _memBundles.get(key);
  if (mem) return mem;
  const cached = await kv<{ json: string }>('bundles', 'readonly', s => s.get(key));
  if (cached?.json) { try { return JSON.parse(cached.json) as BookTelaBundle; } catch { /* refetch */ } }
  try {
    const [{ doc: fsDoc, getDoc }, { db }] = await Promise.all([import('firebase/firestore'), import('../backendService')]);
    // 1) the version doc (inline bundleJson for classic upgrades, or a manifest). Reading it needs the telaVersions rules; if they are not
    //    deployed (or the read is denied) we do not give up: 2) the SAME manifest is mirrored on the album record, which is publicly readable.
    let got: Awaited<ReturnType<typeof bundleFromVersionDoc>> = null;
    try {
      const snap = await getDoc(fsDoc(db, 'albums', albumId, 'telaVersions', versionId));
      if (snap.exists()) got = await bundleFromVersionDoc(albumId, snap.data() as Record<string, unknown>);
    } catch { /* denied or offline: try the album-record manifest */ }
    if (!got) {
      try {
        const album = await getDoc(fsDoc(db, 'albums', albumId));
        const m = (album.data() as any)?.bookTela?.manifest;
        if (m && typeof m === 'object' && (m as any).versionId === versionId) got = await bundleFromVersionDoc(albumId, m as Record<string, unknown>);
      } catch { /* flat pages */ }
    }
    // Any failure returns null: the flat pages are read instead.
    if (!got) return null;
    await cacheBundle(albumId, versionId, got.json);
    return got.bundle;
  } catch { return null; }
}
