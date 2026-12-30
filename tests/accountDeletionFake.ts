// A small in-memory Firestore, file store and Stripe for the account deletion tests. Nothing here can reach real data.
import type { Deps, Match, Request, Receipt, Row, Store } from '../services/accountDeletion/job';

type Doc = Record<string, any>;
export function fakeWorld(seed: { prod?: Record<string, Doc>; ops?: Record<string, Doc>; files?: string[]; subs?: Array<{ id: string; payer: string; to?: string; ending?: boolean; ended?: boolean }> }) {
  const dbs: Record<string, Map<string, Doc>> = { prod: new Map(Object.entries(structuredClone(seed.prod ?? {}))), ops: new Map(Object.entries(structuredClone(seed.ops ?? {}))) };
  const files = new Set(seed.files ?? []), subs = structuredClone(seed.subs ?? []), marked = new Set<string>();
  const world = {
    dbs, files, subs, clock: 1_800_000_000_000, mails: [] as Array<{ to: string; kind: string }>, staff: [] as string[], retired: [] as string[], films: [] as string[], vault: [] as string[],
    signIns: new Set<string>(), locked: new Set<string>(), requests: new Map<string, { data: Request; version: string }>(), receipts: new Map<string, Receipt>(),
    /** Throw from the nth store call on: a crash or an outage. */ failAfter: Infinity, calls: 0, failOn: null as null | ((op: string, where: string) => boolean),
  };
  const hit = (op: string, where: string) => { world.calls++; if (world.calls > world.failAfter || world.failOn?.(op, where)) throw new Error(`outage: ${op} ${where}`); };
  const row = (path: string, data: Doc): Row => ({ path, id: path.split('/').pop()!, data: structuredClone(data) });
  const page = (rows: Row[], key: (r: Row) => string, after: string | null, n: number) => rows.sort((a, b) => (key(a) < key(b) ? -1 : 1)).filter(r => after === null || key(r) > after).slice(0, n);
  const fits = (id: string, x: Doc, m: Match) => ('all' in m ? true : 'prefix' in m ? id.startsWith(m.prefix) : m.field === '@id' ? id === m.value : m.op === 'has' ? Array.isArray(x[m.field]) && x[m.field].includes(m.value) : x[m.field] === m.value);
  const store: Store = {
    dbs: ['prod', 'ops'],
    async find(db, c, m, after, n) { hit('find', c); return page([...dbs[db]].filter(([p, x]) => p.startsWith(`${c}/`) && p.split('/').length === 2 && fits(p.split('/')[1], x, m)).map(([p, x]) => row(p, x)), r => r.id, after, n); },
    async findGroup(db, g, f, v, after, n) { hit('group', g); return page([...dbs[db]].filter(([p, x]) => p.split('/').at(-2) === g && x[f] === v).map(([p, x]) => row(p, x)), r => r.path, after, n); },
    async get(db, p) { hit('get', p); const x = dbs[db].get(p); return x ? row(p, x) : null; },
    async roots(db) { hit('roots', db); return [...new Set([...dbs[db].keys()].map(p => p.split('/')[0]))]; },
    async children(db, p) { hit('children', p); return [...new Set([...dbs[db].keys()].filter(k => k.startsWith(`${p}/`)).map(k => k.slice(p.length + 1).split('/')[0]))]; },
    async list(db, c, n, after = null) { hit('list', c); return [...new Set([...dbs[db].keys()].filter(k => k.startsWith(`${c}/`)).map(k => `${c}/${k.slice(c.length + 1).split('/')[0]}`))].sort().filter(p => !after || p > `${c}/${after}`).slice(0, n).map(p => row(p, dbs[db].get(p) ?? {})); },
    async remove(db, p) { hit('remove', p); dbs[db].delete(p); },
    async patch(db, p, set, unset = []) { hit('patch', p); const x = dbs[db].get(p); if (!x) return; Object.assign(x, structuredClone(set)); for (const u of unset) { const o = u.slice(0, -1).reduce((a: any, k) => a?.[k], x); if (o) delete o[u.at(-1)!]; } },
    async rewrite(db, p, fn) { hit('rewrite', p); const x = dbs[db].get(p); if (x) dbs[db].set(p, structuredClone(fn(structuredClone(x)))); },
    async take(db, p, f, v) { hit('take', p); const x = dbs[db].get(p); if (x && Array.isArray(x[f])) x[f] = x[f].filter((y: unknown) => y !== v); },
    async move(db, a, b) { hit('move', a); if (dbs[db].has(b)) throw new Error('exists'); const x = dbs[db].get(a); if (!x) return; dbs[db].set(b, x); dbs[db].delete(a); },
  };
  let n = 0;
  const deps: Deps = {
    store,
    files: {
      named: v => [...JSON.stringify(v ?? null).matchAll(/file:([^"\s]+)/g)].map(m => m[1]),
      removeOwned: async (uid, p) => p.split('/').includes(uid) && files.delete(p),
      folder: async prefix => ({ paths: [...files].filter(f => f.startsWith(prefix)), next: null }),
      remove: async p => { files.delete(p); },
      removeVault: async k => { world.vault.push(k); },
      removeFilm: async g => { world.films.push(g); },
    },
    plans: {
      pause: async uid => { for (const s of subs) if ((s.payer === uid || s.to === uid) && !s.ending && !s.ended) { s.ending = true; marked.add(s.id); } return [...marked]; },
      resume: async (_u, ids) => { for (const s of subs) if (ids.includes(s.id)) delete s.ending; },
      end: async uid => { const x = subs.filter(s => s.payer === uid && !s.ended); x.forEach(s => { s.ended = true; }); return x.length; },
      active: async uid => subs.filter(s => s.payer === uid && !s.ended).length,
    },
    requests: {
      get: async uid => structuredClone(world.requests.get(uid) ?? null),
      put: async (uid, data, version) => { const cur = world.requests.get(uid); if ((cur?.version ?? null) !== version) return false; const v = String(++n); world.requests.set(uid, { data: structuredClone(data), version: v }); return v; },
      remove: async uid => { world.requests.delete(uid); }, receipt: async (c, x) => { world.receipts.set(c, structuredClone(x)); },
    },
    signIn: { lock: async uid => { world.locked.add(uid); }, remove: async uid => { world.signIns.delete(uid); }, exists: async uid => world.signIns.has(uid) },
    retireChannel: async uid => { if (!world.retired.includes(uid)) world.retired.push(uid); },
    askNetworks: async () => 0, disconnect: async () => 0, clinics: async () => [], tellStaff: async (_u, why) => { world.staff.push(why); },
    mail: async (to, kind) => { world.mails.push({ to, kind }); }, now: () => world.clock, newCode: () => `code-${++n}`,
  };
  return { world, deps };
}
