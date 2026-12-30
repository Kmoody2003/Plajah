// Public proof for any Plajah record (docs/PLAJAH_IDENTIFIER_LEDGER_BLUEPRINT.md, section 2.2).
//
// Records stay on Plajah. Only fingerprints are gathered, about once an hour, into a Merkle tree; the tree's root goes
// into a small "epoch file", and that file's SHA-256 is timestamped in Bitcoin through OpenTimestamps. No coin, wallet,
// fee or personal data is involved. Anyone holding a record, its path and the .ots file can check it without Plajah.
//
// Shared on purpose: research uses it first, and other ledgers (licences, athlete records) can join by calling
// `queue(hash)` with their own entry hashes. The pure half also runs in the browser.
import { canonical, sha256Hex } from '../museion/ledger';
import type { CommitWrite } from '../firebaseAdminRest';

const hex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], x => parseInt(x, 16));
const join = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const sha = async (b: Uint8Array) => unhex(await sha256Hex(b.slice().buffer as ArrayBuffer));
export const isHash = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

// ── Merkle tree (RFC 6962 prefixes, so a leaf can never pass for a branch) ───
export interface PathStep { side: 'L' | 'R'; hash: string }
const leafOf = async (h: string) => hex(await sha(join(Uint8Array.of(0), unhex(h))));
const nodeOf = async (l: string, r: string) => hex(await sha(join(Uint8Array.of(1), unhex(l), unhex(r))));

export async function merkle(leaves: string[]): Promise<{ root: string; paths: PathStep[][] }> {
  if (!leaves.length || !leaves.every(isHash)) throw new Error('merkle needs SHA-256 leaves');
  const paths: PathStep[][] = leaves.map(() => []);
  let row = await Promise.all(leaves.map(async (h, i) => ({ hash: await leafOf(h), under: [i] })));
  while (row.length > 1) {
    const next: typeof row = [];
    for (let i = 0; i < row.length; i += 2) {
      const l = row[i], r = row[i + 1];
      if (!r) { next.push(l); continue; } // an odd one out moves up unchanged
      for (const k of l.under) paths[k].push({ side: 'R', hash: r.hash });
      for (const k of r.under) paths[k].push({ side: 'L', hash: l.hash });
      next.push({ hash: await nodeOf(l.hash, r.hash), under: [...l.under, ...r.under] });
    }
    row = next;
  }
  return { root: row[0].hash, paths };
}
export async function climb(leaf: string, path: PathStep[]): Promise<string> {
  let h = await leafOf(leaf);
  for (const s of path) h = s.side === 'L' ? await nodeOf(s.hash, h) : await nodeOf(h, s.hash);
  return h;
}

// ── OpenTimestamps proofs ────────────────────────────────────────────────────
export type Attestation = { kind: 'PENDING'; uri: string } | { kind: 'BITCOIN'; height: number } | { kind: 'OTHER'; tag: string; payload: Uint8Array };
export interface Stamp { msg: Uint8Array; atts: Attestation[]; ops: { op: number; arg?: Uint8Array; next: Stamp }[] }
const PENDING = '83dfe30d2ef90c8e', BITCOIN = '0588960d73d71901';
const MAGIC = unhex('004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294');

class Reader {
  i = 0;
  constructor(private b: Uint8Array) {}
  byte() { if (this.i >= this.b.length) throw new Error('timestamp ended early'); return this.b[this.i++]; }
  take(n: number) { if (n < 0 || this.i + n > this.b.length) throw new Error('timestamp ended early'); return this.b.slice(this.i, this.i += n); }
  uint() { let v = 0, m = 1; for (let k = 0; k < 7; k++) { const x = this.byte(); v += (x & 127) * m; if (x < 128) return v; m *= 128; } throw new Error('number too large'); }
  bytes(max: number) { const n = this.uint(); if (n > max) throw new Error('field too long'); return this.take(n); }
}
const uint = (v: number) => { const o: number[] = []; do { const x = v % 128; v = Math.floor(v / 128); o.push(v ? x | 128 : x); } while (v); return Uint8Array.from(o); };
const varbytes = (b: Uint8Array) => join(uint(b.length), b);

async function apply(op: number, msg: Uint8Array, arg?: Uint8Array) {
  if (op === 0x08) return sha(msg);
  if (op === 0xf0) return join(msg, arg!);
  if (op === 0xf1) return join(arg!, msg);
  throw new Error(`timestamp step 0x${op.toString(16)} is not supported`);
}
async function readStamp(r: Reader, msg: Uint8Array, depth: number): Promise<Stamp> {
  if (depth > 256 || msg.length > 4096) throw new Error('timestamp too deep');
  const s: Stamp = { msg, atts: [], ops: [] };
  const item = async (tag: number) => {
    if (tag === 0) {
      const t = hex(r.take(8)), payload = r.bytes(8192), p = new Reader(payload);
      s.atts.push(t === PENDING ? { kind: 'PENDING', uri: new TextDecoder().decode(p.bytes(1000)) } : t === BITCOIN ? { kind: 'BITCOIN', height: p.uint() } : { kind: 'OTHER', tag: t, payload });
    } else {
      const arg = tag === 0xf0 || tag === 0xf1 ? r.bytes(4096) : undefined;
      s.ops.push({ op: tag, arg, next: await readStamp(r, await apply(tag, msg, arg), depth + 1) });
    }
  };
  let tag = r.byte();
  while (tag === 0xff) { await item(r.byte()); tag = r.byte(); }
  await item(tag);
  return s;
}
/** Reads a calendar's reply for a digest. Every hash step is recomputed here, never trusted. */
export const parseStamp = (bytes: Uint8Array, digest: string) => readStamp(new Reader(bytes), unhex(digest), 0);

export function writeStamp(s: Stamp): Uint8Array {
  const items = [
    ...s.atts.map(a => join(Uint8Array.of(0), a.kind === 'PENDING' ? join(unhex(PENDING), varbytes(varbytes(new TextEncoder().encode(a.uri)))) : a.kind === 'BITCOIN' ? join(unhex(BITCOIN), varbytes(uint(a.height))) : join(unhex(a.tag), varbytes(a.payload)))),
    ...s.ops.map(o => join(Uint8Array.of(o.op), o.arg ? varbytes(o.arg) : new Uint8Array(), writeStamp(o.next))),
  ];
  return join(...items.map((x, i) => (i < items.length - 1 ? join(Uint8Array.of(0xff), x) : x)));
}
/** Adds everything known in `b` to `a`. Both must be about the same message. */
export function mergeStamp(a: Stamp, b: Stamp): Stamp {
  if (hex(a.msg) !== hex(b.msg)) throw new Error('timestamps are about different things');
  const key = (x: Attestation) => JSON.stringify(x.kind === 'OTHER' ? [x.tag, hex(x.payload)] : x);
  const ops = a.ops.map(o => ({ ...o }));
  for (const o of b.ops) {
    const same = ops.find(x => x.op === o.op && hex(x.arg ?? new Uint8Array()) === hex(o.arg ?? new Uint8Array()));
    if (same) same.next = mergeStamp(same.next, o.next); else ops.push(o);
  }
  return { msg: a.msg, atts: [...a.atts, ...b.atts.filter(x => !a.atts.some(y => key(x) === key(y)))], ops };
}
export function attestations(s: Stamp): { att: Attestation; at: Stamp }[] { return [...s.atts.map(att => ({ att, at: s })), ...s.ops.flatMap(o => attestations(o.next))]; }
/** A standard .ots file, readable by any OpenTimestamps tool. */
export const otsFile = (s: Stamp) => join(MAGIC, uint(1), Uint8Array.of(0x08), s.msg, writeStamp(s));

// ── What is stored ───────────────────────────────────────────────────────────
export interface Epoch {
  n: number; at: number; count: number; root: string;
  /** Exact text of the epoch file, and its SHA-256: the thing Bitcoin commits to. */
  file: string; digest: string; ots: string; status: 'WAITING' | 'CONFIRMED'; checkedAt: number; block?: { height: number; time: number };
}
export interface PublicProof { hash: string; state: 'OPEN' | 'WAITING' | 'CONFIRMED'; path?: PathStep[]; epoch?: Omit<Epoch, 'ots'> }
/** Checks everything that can be checked without the Bitcoin chain. */
export async function proofHolds(p: PublicProof): Promise<boolean> {
  if (!p.epoch || !p.path) return false;
  return (await climb(p.hash, p.path)) === p.epoch.root && (await sha256Hex(p.epoch.file)) === p.epoch.digest && JSON.parse(p.epoch.file).root === p.epoch.root;
}

export interface ProofStore {
  get: (path: string) => Promise<{ data: Record<string, any>; updateTime: string } | null>;
  commit: (writes: CommitWrite[]) => Promise<{ ok: boolean; conflict: boolean }>;
  find: (collection: string, field: string, value: string) => Promise<{ id: string; data: Record<string, any> }[]>;
}
export interface Calendars {
  submit: (digest: string) => Promise<Uint8Array[]>;
  /** null = the calendar has nothing newer yet. */
  upgrade: (uri: string, commitment: string) => Promise<Uint8Array | null>;
  /** The Merkle root and time of a Bitcoin block, in the byte order explorers display. */
  block: (height: number) => Promise<{ merkleRoot: string; time: number } | null>;
}
const LEAVES = 'proofLeaves', EPOCHS = 'proofEpochs', HEAD = 'proofState/head';
const EVERY = 3_600_000, RECHECK = 1_800_000, PER_EPOCH = 400; // a Firestore commit holds at most 500 writes
const epochPath = (n: number) => `${EPOCHS}/${String(n).padStart(8, '0')}`;
const b64 = (b: Uint8Array) => btoa(Array.from(b, x => String.fromCharCode(x)).join(''));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** Three separate operators, so one being down never holds up a timestamp. */
const POOL = ['https://a.pool.opentimestamps.org', 'https://a.pool.eternitywall.com', 'https://ots.btc.catallaxy.com'];
/** Replies name the calendar to ask later. Only ever follow the known public ones. */
const KNOWN = /^https:\/\/([a-z0-9-]+\.)*(opentimestamps\.org|eternitywall\.com|catallaxy\.com)$/;
const ask = async (url: string, init: RequestInit = {}) => { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000), redirect: 'error' }); return r.ok ? r : null; };
export const publicCalendars: Calendars = {
  submit: async digest => (await Promise.all(POOL.map(async c => {
    try { const r = await ask(`${c}/digest`, { method: 'POST', headers: { Accept: 'application/vnd.opentimestamps.v1' }, body: unhex(digest) as any }); return r && new Uint8Array(await r.arrayBuffer()); } catch { return null; }
  }))).filter((x): x is Uint8Array => !!x && x.length < 10_000),
  upgrade: async (uri, commitment) => {
    if (!KNOWN.test(uri)) return null;
    try { const r = await ask(`${uri}/timestamp/${commitment}`, { headers: { Accept: 'application/vnd.opentimestamps.v1' } }); return r && new Uint8Array(await r.arrayBuffer()); } catch { return null; }
  },
  block: async height => {
    for (const base of ['https://blockstream.info/api', 'https://mempool.space/api']) try {
      const id = (await (await ask(`${base}/block-height/${height}`))?.text())?.trim();
      const b: any = isHash(id) ? await (await ask(`${base}/block/${id}`))?.json() : null;
      if (isHash(b?.merkle_root)) return { merkleRoot: b.merkle_root, time: b.timestamp * 1000 };
    } catch { /* try the next one */ }
    return null;
  },
};

/** Used outside production, so a laptop or a test never adds to the real public record. */
export const noCalendars: Calendars = { submit: async () => [], upgrade: async () => null, block: async () => null };

export function createProofs(o: { store: ProofStore; now?: () => number; calendars?: Calendars }) {
  const { store } = o, now = o.now ?? Date.now, cal = o.calendars ?? (process.env.NODE_ENV === 'production' ? publicCalendars : noCalendars);
  let busy = false, nextLook = 0;

  /** Add to the same commit as the record itself, so nothing is recorded without also waiting for proof. */
  const queue = (hash: string): CommitWrite => { if (!isHash(hash)) throw new Error('not a hash'); return { path: `${LEAVES}/${hash}`, data: { hash, at: now(), state: 'OPEN' } }; };

  /** Seals everything waiting into one epoch. Does nothing if the calendars can't be reached; the next look retries. */
  const close = async (): Promise<number | null> => {
    const head = await store.get(HEAD), last = head?.data ?? { n: 0, digest: '', at: 0 }, t = now();
    if (t - last.at < EVERY) return null;
    const open = (await store.find(LEAVES, 'state', 'OPEN')).slice(0, PER_EPOCH);
    if (!open.length) return null;
    const { root, paths } = await merkle(open.map(x => x.data.hash)), n = last.n + 1;
    const file = canonical({ what: 'plajah-proof-epoch', v: 1, epoch: n, at: t, count: open.length, root, previous: last.digest }), digest = await sha256Hex(file);
    let stamp: Stamp | null = null;
    for (const reply of await cal.submit(digest)) try { const s = await parseStamp(reply, digest); stamp = stamp ? mergeStamp(stamp, s) : s; } catch (e: any) { console.warn('[proof] unreadable calendar reply:', e?.message); }
    if (!stamp) return null;
    const epoch: Epoch = { n, at: t, count: open.length, root, file, digest, ots: b64(writeStamp(stamp)), status: 'WAITING', checkedAt: t };
    const done = await store.commit([
      { path: epochPath(n), data: epoch as any, mustNotExist: true }, // two servers can't both close epoch n
      { path: HEAD, data: { n, digest, at: t }, ...(head ? { updateTime: head.updateTime } : { mustNotExist: true }) },
      ...open.map((x, i) => ({ path: `${LEAVES}/${x.data.hash}`, data: { ...x.data, state: 'SEALED', epoch: n, path: paths[i] } })),
    ]);
    return done.ok ? n : null;
  };

  /** Bitcoin takes a few hours. Fetch the finished proof, and only call it confirmed once it matches the block itself. */
  const confirm = async () => {
    for (const { data } of (await store.find(EPOCHS, 'status', 'WAITING')).slice(0, 5)) {
      const e = data as Epoch, t = now();
      if (t - e.checkedAt < RECHECK) continue;
      let stamp = await parseStamp(unb64(e.ots), e.digest);
      for (const { att, at } of attestations(stamp)) if (att.kind === 'PENDING') {
        const more = await cal.upgrade(att.uri, hex(at.msg));
        if (more) try { const add = await parseStamp(more, hex(at.msg)); at.ops = mergeStamp(at, add).ops; at.atts = mergeStamp(at, add).atts; } catch { /* unreadable: keep what we have */ }
      }
      let block: Epoch['block'];
      for (const { att, at } of attestations(stamp)) if (att.kind === 'BITCOIN' && !block) {
        const b = await cal.block(att.height);
        if (b && b.merkleRoot === hex(at.msg.slice().reverse())) block = { height: att.height, time: b.time };
      }
      await store.commit([{ path: epochPath(e.n), data: { ...e, ots: b64(writeStamp(stamp)), checkedAt: t, ...(block ? { status: 'CONFIRMED', block } : {}) } as any }]);
    }
  };
  /** Safe to call on any request: looks at most once every five minutes and never throws. */
  const tick = async () => {
    if (busy || now() < nextLook) return;
    busy = true; nextLook = now() + 300_000;
    try { await close(); await confirm(); } catch (e: any) { console.warn('[proof]', e?.message || e); } finally { busy = false; }
  };
  const proofOf = async (hash: string): Promise<PublicProof | null> => {
    const l = isHash(hash) ? await store.get(`${LEAVES}/${hash}`) : null;
    if (!l) return null;
    if (l.data.state === 'OPEN') return { hash, state: 'OPEN' };
    const { ots, ...epoch } = (await store.get(epochPath(l.data.epoch)))!.data as Epoch;
    return { hash, state: epoch.status, path: l.data.path, epoch };
  };
  const ots = async (n: number) => { const e = Number.isInteger(n) && n > 0 ? await store.get(epochPath(n)) : null; return e && { file: e.data.file as string, ots: otsFile(await parseStamp(unb64(e.data.ots), e.data.digest)) }; };
  return { queue, close, confirm, tick, proofOf, ots };
}
export type Proofs = ReturnType<typeof createProofs>;
