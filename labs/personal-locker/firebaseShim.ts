// In-memory stand-in for the Firebase SDK, for the personal locker lab. The data lives in the lab server
// (vite.config.mjs), which the real /api/video-host router also uses. ?as=u2 signs in as someone else.
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`/lab/db/${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};
const uid = new URLSearchParams(location.search).get('as') || 'u1';
const user = { uid, displayName: `Lab ${uid}`, email: '', isAnonymous: false, providerData: [], getIdToken: async () => `lab-${uid}` };
const authObj = { currentUser: user, onAuthStateChanged: (cb: any) => { setTimeout(() => cb(user)); return () => {}; }, authStateReady: async () => {} };
export const getAuth = () => authObj;
export const initializeAuth = () => authObj;
export const onAuthStateChanged = (_a: any, cb: any) => authObj.onAuthStateChanged(cb);
export const onIdTokenChanged = onAuthStateChanged;
export const initializeApp = () => ({});
export const getFirestore = () => ({});
export const initializeFirestore = getFirestore;
export const getStorage = () => ({});

const pathOf = (base: any, parts: string[]) => [base?.path, ...parts].filter(Boolean).join('/');
export const collection = (b: any, ...p: string[]) => ({ kind: 'col', path: pathOf(b, p), wh: [] as any[] });
export const doc = (b: any, ...p: string[]) => { const path = pathOf(b, p); return { kind: 'doc', path, id: path.split('/').pop() }; };
export const where = (f: string, op: string, v: unknown) => ({ f, op, v });
export const query = (c: any, ...w: any[]) => ({ ...c, wh: [...c.wh, ...w.filter(x => x?.f)] });
export const orderBy = () => ({});
export const limit = () => ({});
const dsnap = (ref: any, d: any) => ({ id: ref.id, ref, exists: () => d != null, data: () => d ?? undefined });
export const getDoc = async (ref: any) => dsnap(ref, (await api('GET', ref.path)).doc);
export const getDocFromServer = getDoc;
export const getDocs = async (q: any) => {
  const rows = (await api('GET', q.path)).rows as { id: string; data: any }[];
  const docs = rows.filter(r => q.wh.every((w: any) => w.op !== '==' || r.data[w.f] === w.v)).map(r => dsnap({ id: r.id, path: `${q.path}/${r.id}` }, r.data));
  return { docs, empty: !docs.length, size: docs.length, forEach: (f: any) => docs.forEach(f) };
};
const check = (d: any) => { for (const [k, v] of Object.entries(d)) if (v === undefined) throw new Error(`undefined field ${k}`); return d; };
export const setDoc = (ref: any, d: any, o?: any) => api(o?.merge ? 'PATCH' : 'PUT', ref.path, check(d));
export const updateDoc = (ref: any, d: any) => api('PATCH', ref.path, check(d));
export const deleteDoc = (ref: any) => api('DELETE', ref.path);
export const onSnapshot = (ref: any, cb: any) => {
  let last = '';
  const tick = async () => {
    const s: any = ref.kind === 'doc' ? await getDoc(ref) : await getDocs(ref);
    const now = JSON.stringify(ref.kind === 'doc' ? s.data() ?? null : s.docs.map((d: any) => d.data()));
    if (now !== last) { last = now; cb(s); }
  };
  void tick(); const t = setInterval(tick, 1000);
  return () => clearInterval(t);
};
