// Where a station's ad desk is kept (routes/fastAds.ts): one JSON text a document, read with its version and written back
// only over that version, several documents in one commit. A failed read throws; it never looks like an empty desk.
import type { AdStore } from '../../routes/fastAds';
import { dbIdFor } from '../opsCollections';

const ROOT = 'https://firestore.googleapis.com/v1'; const base = (coll: string) => `projects/gen-lang-client-0665118474/databases/${dbIdFor(coll)}/documents`;
export function firestoreAdStore(headers: () => Promise<Record<string, string>>, ask: typeof fetch = fetch): AdStore {
  const H = async () => ({ ...(await headers()), 'Content-Type': 'application/json' }); const text = (x: any) => ({ text: String(x.fields?.json?.stringValue ?? 'null'), v: x.updateTime as string });
  const well = async (r: Response, what: string) => { if (!r.ok) throw new Error(`${what}: ${r.status}`); return r.json() as Promise<any>; };
  return {
    get: async (coll, id) => { const r = await ask(`${ROOT}/${base(coll)}/${coll}/${encodeURIComponent(id)}`, { headers: await H(), signal: AbortSignal.timeout(15_000) }); return r.status === 404 ? null : text(await well(r, `read ${coll}`)); },
    list: async (coll, owner) => {
      const out: Array<{ id: string; text: string; v: string }> = []; let after: string | null = null;
      for (let n = 0; n < 40; n++) {
        const q: any = { from: [{ collectionId: coll }], where: { fieldFilter: { field: { fieldPath: 'owner' }, op: 'EQUAL', value: { stringValue: owner } } }, orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }], limit: 300, ...(after ? { startAt: { values: [{ referenceValue: after }], before: false } } : {}) };
        const got = (await well(await ask(`${ROOT}/${base(coll)}:runQuery`, { method: 'POST', headers: await H(), body: JSON.stringify({ structuredQuery: q }), signal: AbortSignal.timeout(20_000) }), `list ${coll}`)).filter((x: any) => x.document);
        for (const x of got) out.push({ id: x.document.name.split('/').pop(), ...text(x.document) }); if (got.length < 300) return out; after = got[got.length - 1].document.name;
      }
      throw new Error(`list ${coll}: too many`);
    },
    commit: async (w) => {
      if (!w.length) return true; const coll = w[0].coll; if (w.some((x) => dbIdFor(x.coll) !== dbIdFor(coll))) throw new Error('one commit, one database');
      const writes = w.map((x) => ({ update: { name: `${base(x.coll)}/${x.coll}/${x.id}`, fields: { json: { stringValue: x.text }, owner: { stringValue: x.owner } } }, ...(x.was === undefined ? {} : { currentDocument: x.was === null ? { exists: false } : { updateTime: x.was } }) }));
      const r = await ask(`${ROOT}/${base(coll)}:commit`, { method: 'POST', headers: await H(), body: JSON.stringify({ writes }), signal: AbortSignal.timeout(25_000) }); if (r.ok) return true;
      const e: any = await r.json().catch(() => null); if (r.status === 409 || r.status === 404 || e?.error?.status === 'FAILED_PRECONDITION' || e?.error?.status === 'ABORTED') return false; throw new Error(`commit ${coll}: ${r.status}`);
    },
  };
}
