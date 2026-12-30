// Every assembly you worked on, kept on this device so closing the tab loses nothing. Each has its own place: starting or
// opening another never writes over it.
import { load, save } from './assembly';
import type { Assembly } from './types';

const open = (): Promise<IDBDatabase> => new Promise((ok, no) => { const r = indexedDB.open('plajah-assembly', 1); r.onupgradeneeded = () => r.result.createObjectStore('kept'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function run<T>(mode: IDBTransactionMode, go: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> { const db = await open(); try { return await new Promise<T>((ok, no) => { const t = db.transaction('kept', mode), r = go(t.objectStore('kept')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); } }
export interface Kept { key: string; name: string; when: number; parts: number; text: string }
export const newKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export async function keep(key: string, asm: Assembly): Promise<boolean> { try { const k: Kept = { key, name: asm.name, when: Date.now(), parts: asm.items.length, text: save(asm) }; await run('readwrite', s => s.put(k, key)); return true; } catch { return false; } }
/** Everything kept, newest first. */
export async function kept(): Promise<Kept[]> { try { return (await run<unknown[]>('readonly', s => s.getAll())).filter((k): k is Kept => !!k && typeof (k as Kept).text === 'string').sort((a, b) => b.when - a.when); } catch { return []; } }
export const reopen = (k: Kept): Assembly => load(k.text);
