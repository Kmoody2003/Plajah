// services/make/cloudHistory.ts — Make history saved to the account (users/{uid}/makeRuns/{runId}), so Photos ›
// Made and "Recent makes" are the same on every device. Results made on this PC are local blob:/data: URLs, so
// they are uploaded to the user's storage (users/{uid}/make/) before the run is written. Signed out: this
// device only (localStorage), same as before.
import { collection, doc, limit, onSnapshot, orderBy, query, setDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { localHistory, memoryHistory, type MakeHistory } from './history';
import { uploadForCloud } from './executors';
import type { MakeOutput, MakeRun } from './types';

const MAX_RUNS = 200;
const isLocalUrl = (u: string) => u.startsWith('blob:') || u.startsWith('data:');
// Paused-for-a-pick runs count as settled: they are saved too, and saved again when they continue.
const finished = (r: MakeRun) => !Object.values(r.status).includes('running');

export function cloudHistory(): MakeHistory {
  const local = localHistory();
  const mem = memoryHistory();
  const uploaded = new Map<string, Promise<string>>();   // local url → storage url
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let uid: string | null = null;
  let unsub: (() => void) | null = null;

  const listen = (u: string | null) => {
    unsub?.(); unsub = null; uid = u;
    if (!u) return;
    const q = query(collection(db, 'users', u, 'makeRuns'), orderBy('createdAt', 'desc'), limit(MAX_RUNS));
    unsub = onSnapshot(q, snap => { snap.docs.forEach(d => { void mem.put(d.data() as MakeRun); }); }, () => { /* offline / rules: keep what we have */ });
  };
  auth.onAuthStateChanged(u => {
    listen(u?.uid ?? null);
    if (u) void local.list().then(rs => rs.forEach(r => { void mem.put(r); })); // show this device's runs straight away
  });

  const toCloud = async (o: MakeOutput): Promise<MakeOutput> => {
    if (!isLocalUrl(o.url)) return o;
    if (!uploaded.has(o.url)) uploaded.set(o.url, uploadForCloud(o));
    return { ...o, url: await uploaded.get(o.url)! };
  };

  const save = async (run: MakeRun) => {
    const u = uid;
    if (!u) return;
    const outputs = await Promise.all(run.outputs.map(o => toCloud(o).catch(() => o)));
    const clean = JSON.parse(JSON.stringify({ ...run, outputs: outputs.filter(o => !isLocalUrl(o.url)) })); // Firestore rejects undefined
    await setDoc(doc(db, 'users', u, 'makeRuns', run.id), clean);
  };

  return {
    async list() { return uid ? mem.list() : local.list(); },
    subscribe(fn) {
      const a = mem.subscribe(r => { if (uid) fn(r); });
      const b = local.subscribe(r => { if (!uid) fn(r); });
      return () => { a(); b(); };
    },
    async put(run) {
      if (!uid) return local.put(run);
      await mem.put(run);
      void local.put(run); // device copy too: works offline and before the makeRuns rule is deployed
      // Write once the run settles (it updates many times while running); a star/pick change saves too.
      clearTimeout(timers.get(run.id));
      if (finished(run)) timers.set(run.id, setTimeout(() => { timers.delete(run.id); void save(run).catch(() => {}); }, 800));
    },
  };
}
