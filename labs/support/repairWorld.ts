// An in-memory world for the Fixer (services/support/repairs.ts): a person's Drive (with things in the trash)
// and a store plan whose record says "canceled" while a fake Stripe says "active". Used by tests/support*.ts
// and the support lab. Nothing here talks to Firebase, B2 or Stripe.
import type { LibraryDeps } from '../../services/drive/library';
import type { RepairEnv, StripeSub } from '../../services/support/repairs';

type Doc = Record<string, any>;
const DAY = 86_400_000;

export function seedRepairWorld(docs: Map<string, Doc>, uid: string, now: number): void {
  const ownerKey = `u_${uid}`;
  const owner = { kind: 'u', id: uid };
  docs.set('driveFolders/fold_sermons01', { owner, ownerKey, name: 'Sermons', parentId: null, createdAt: now - 40 * DAY, updatedAt: now - 40 * DAY, trashedAt: null });
  docs.set('driveFiles/file_easter001', { owner, ownerKey, name: 'Easter sermon.mp4', mime: 'video/mp4', size: 734_003_200, parentId: 'fold_sermons01', key: 'k1', createdAt: now - 30 * DAY, updatedAt: now - 3 * DAY, trashedAt: now - 3 * DAY, trashRoot: true });
  docs.set('driveFiles/file_bulletin1', { owner, ownerKey, name: 'Bulletin Dec 1.pdf', mime: 'application/pdf', size: 412_000, parentId: null, key: 'k2', createdAt: now - 9 * DAY, updatedAt: now - 1 * DAY, trashedAt: now - 1 * DAY, trashRoot: true });
  docs.set('driveFiles/file_keepme01', { owner, ownerKey, name: 'Choir list.xlsx', mime: 'application/vnd.ms-excel', size: 22_000, parentId: null, key: 'k3', createdAt: now - 9 * DAY, updatedAt: now - 9 * DAY, trashedAt: null });
  docs.set(`driveUsage/${ownerKey}`, { liveBytes: 22_000, trashBytes: 734_415_200 });
  // A Film plan that Stripe says is active, but the missed webhook left as canceled.
  docs.set(`driveAccounts/${uid}`, {
    base: { plan: 'free' }, plan: 'free', updatedAt: now - 5 * DAY,
    subs: { sub_lab_film1: { status: 'canceled', lines: [{ sku: 'film_plajah', quantity: 1 }], customer: 'cus_lab1', cancelAtPeriodEnd: false, updatedAt: now - 5 * DAY } },
  });
}

/** Stripe as a read-only list. The lab's "Stripe" says the Film plan is active. */
export function fakeStripe(uid: string, now: number, subs?: StripeSub[]) {
  const all: StripeSub[] = subs ?? [{
    id: 'sub_lab_film1', status: 'active', customer: 'cus_lab1', cancel_at_period_end: false,
    current_period_end: Math.floor((now + 20 * DAY) / 1000),
    items: { data: [{ quantity: 1, price: { lookup_key: 'plajah_film_plajah_monthly_v2', recurring: { interval: 'month' } } }] },
    metadata: { type: 'plan_catalog', uid, sku: 'film_plajah' },
  }];
  const calls: string[] = [];
  return {
    calls, subs: all,
    reader: {
      retrieve: async (id: string) => { calls.push(`retrieve ${id}`); return all.find(s => s.id === id) ?? null; },
      listForCustomer: async (c: string) => { calls.push(`list ${c}`); return all.filter(s => (typeof s.customer === 'string' ? s.customer : s.customer?.id) === c); },
    },
  };
}

export function driveDeps(docs: Map<string, Doc>, now: () => number): LibraryDeps {
  let n = 0;
  return {
    store: { get: async p => (docs.has(p) ? structuredClone(docs.get(p)!) : null), set: async (p, d) => { docs.set(p, structuredClone(d)); return true; } },
    s3: () => null,
    personal: async () => ({ plan: 'free', addOnSkus: [] }) as any,
    orgPool: async () => null,
    orgAccess: async () => null,
    inDepartment: async () => false,
    now,
    newId: () => `lab${(++n).toString().padStart(6, '0')}`,
    query: async (col, field, value, limit) => [...docs.entries()]
      .filter(([k, v]) => k.startsWith(`${col}/`) && v[field] === value).slice(0, limit)
      .map(([k, v]) => ({ id: k.slice(col.length + 1), data: structuredClone(v) })),
    remove: async p => docs.delete(p),
  };
}

export function repairEnvFor(docs: Map<string, Doc>, uid: string, now: () => number, opts: { stripe?: ReturnType<typeof fakeStripe> | null; drive?: boolean } = {}): RepairEnv {
  const stripe = opts.stripe === undefined ? fakeStripe(uid, now()) : opts.stripe;
  return {
    store: {
      get: async p => (docs.has(p) ? structuredClone(docs.get(p)!) : null),
      patch: async (p, d) => { docs.set(p, { ...(docs.get(p) || {}), ...structuredClone(d) }); return true; },
    },
    drive: opts.drive === false ? null : driveDeps(docs, now),
    stripe: stripe ? stripe.reader : null,
    now,
  };
}
