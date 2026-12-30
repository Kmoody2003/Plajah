// The tamper-evident history behind every paper and seal. Each entry carries the hash of the one before it, so
// changing or removing anything breaks every later hash. Runs the same in the browser and on the server.

export interface LedgerEntry { seq: number; at: number; kind: string; by: string; /** the person, whatever their name is today (credit.ts) */ who?: string; digest: string; prev: string; hash: string }

export async function sha256Hex(data: string | ArrayBuffer): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const h = await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** Stable JSON: keys sorted, undefined dropped, so the same content always hashes the same. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(x => canonical(x ?? null)).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
export const digestOf = (content: unknown) => sha256Hex(canonical(content));

export async function append(chain: LedgerEntry[], e: { at: number; kind: string; by: string; who?: string; content: unknown }): Promise<LedgerEntry[]> {
  const prev = chain.length ? chain[chain.length - 1].hash : '';
  const body = { seq: chain.length, at: e.at, kind: e.kind, by: e.by, ...(e.who ? { who: e.who } : {}), digest: await digestOf(e.content), prev };
  return [...chain, { ...body, hash: await digestOf(body) }];
}
/** Index of the first broken entry, or -1 when the whole chain is intact. */
export async function firstBreak(chain: LedgerEntry[]): Promise<number> {
  let prev = '';
  for (let i = 0; i < chain.length; i++) {
    const { hash, ...body } = chain[i];
    if (body.seq !== i || body.prev !== prev || (await digestOf(body)) !== hash) return i;
    prev = hash;
  }
  return -1;
}
