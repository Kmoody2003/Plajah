// Device storage for packs, source text and vectors (IndexedDB). Chunks are not stored: they are
// rebuilt from the source text and come out with the same ids. Cloud sync is not built yet.
import type { VectorCache } from './ask';
import type { Pack, SourceDoc } from './types';

export interface GroundingStore extends VectorCache {
  listPacks(ownerUid: string): Promise<Pack[]>;
  savePack(pack: Pack): Promise<void>;
  listDocs(packId: string): Promise<SourceDoc[]>;
  saveDoc(doc: SourceDoc): Promise<void>;
  removeDoc(sourceId: string): Promise<void>;
}

export function memoryStore(): GroundingStore {
  const packs = new Map<string, Pack>();
  const docs = new Map<string, SourceDoc>();
  const vectors = new Map<string, Float32Array>();
  return {
    listPacks: async uid => [...packs.values()].filter(p => p.ownerUid === uid),
    savePack: async p => { packs.set(p.id, structuredClone(p)); },
    listDocs: async packId => [...docs.values()].filter(d => d.source.packId === packId),
    saveDoc: async d => { docs.set(d.source.id, structuredClone(d)); },
    removeDoc: async id => { docs.delete(id); },
    get: async (model, ids) => new Map(ids.flatMap(id => (vectors.has(`${model}|${id}`) ? [[id, vectors.get(`${model}|${id}`)!] as [string, Float32Array]] : []))),
    put: async (model, list) => { for (const [id, v] of list) vectors.set(`${model}|${id}`, v); },
  };
}

const done = <T>(req: IDBRequest<T>) => new Promise<T>((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
const finished = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error); });

/** `scope` is the signed-in uid: one database per account, so packs never cross accounts on a shared device. */
export function indexedDbStore(scope: string): GroundingStore {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise<IDBDatabase>((ok, no) => {
    const req = indexedDB.open(`plajah-grounding:${scope}`, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('packs', { keyPath: 'id' });
      req.result.createObjectStore('docs', { keyPath: 'source.id' }).createIndex('pack', 'source.packId');
      req.result.createObjectStore('vectors');
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => { db = null; no(req.error); };
  }));
  const read = async (name: string) => (await open()).transaction(name).objectStore(name);
  const write = async (name: string, fn: (s: IDBObjectStore) => void) => {
    const tx = (await open()).transaction(name, 'readwrite');
    fn(tx.objectStore(name));
    await finished(tx);
  };
  return {
    listPacks: async uid => ((await done((await read('packs')).getAll())) as Pack[]).filter(p => p.ownerUid === uid),
    savePack: p => write('packs', s => { s.put(p); }),
    listDocs: async packId => (await done((await read('docs')).index('pack').getAll(packId))) as SourceDoc[],
    saveDoc: d => write('docs', s => { s.put(d); }),
    removeDoc: id => write('docs', s => { s.delete(id); }),
    get: async (model, ids) => {
      const s = await read('vectors');
      const found = await Promise.all(ids.map(async id => [id, await done(s.get(`${model}|${id}`))] as const));
      return new Map(found.filter((f): f is [string, Float32Array] => !!f[1]));
    },
    put: (model, list) => write('vectors', s => { for (const [id, v] of list) s.put(v, `${model}|${id}`); }),
  };
}
