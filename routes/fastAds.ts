// A station's own advertising: orders, where every spot goes, proof that it aired, invoices and the books.
//
//   GET  /api/fast/:ownerId/ads                    everything the ad desk shows (owner or platform admin)
//   PUT  /api/fast/:ownerId/ads/book               { rev, book }: orders, spots, rules. Places the spots and saves both
//   POST /api/fast/:ownerId/ads/invoices           { order, period, rev }: an invoice for what aired
//   POST /api/fast/:ownerId/ads/invoices/:id       { do: 'pay' | 'back' | 'void' | 'lost' | 'sent' | 'billing', … }
//   POST /api/fast/:ownerId/ads/sign               { do: 'send' | 'again' | 'stop', kind, ref, … }: an order or affidavit to sign online
//   GET  /api/fast/:ownerId/ads/signed/:kind/:ref  the document as it was signed
//   POST /api/fast/:ownerId/ads/close              { through }: closes the books up to a day
//   GET  /api/fast/:ownerId/ads/log                the playout server, with the channel key: which spots to play when
//   POST /api/fast/:ownerId/ads/log                the same: what it wrote down as aired
//   GET  /api/fast/:ownerId/ads/air                everybody: the spots of the next hours, for players that draw the breaks
//
// Storage, all server only (default deny, so no Firestore rule): fastAds/{owner} the book, fastAds/{owner}~log~{month}
// placements, fastAds/{owner}~air~{month} proof, fastAds/{owner}~money the ledger's head, fastAdInvoices, fastAdEntries,
// fastAdSigns which envelope of Tela Sign belongs to which order or invoice (routes/telaSign.ts holds the envelopes).
// Every document holds one JSON text. A change writes everything it touches in one commit, or nothing.
import express from 'express';
import type { FastChannelSchedule } from '../types';
import type { JournalEntry } from '../services/books/model';
import { closedThrough, newBooksId, ISO_DATE } from '../services/books/ledger';
import { filmReversal, sealFilmEntry } from '../services/film/posting';
import { AHEAD_DAYS, KINDS, LOCK_MS, NO_AIR, RULES, addDays, breaksOf, emptyBook, mergeAir, orderTrouble, plan, startOf, type Air, type Book, type Placed, type Plan } from '../services/fast/adSales';
import { invoiceEntry, invoiceOf, lostEntry, newLedger, paymentEntry, periodOf, readyToBill, type Invoice, type Ledger, type Payment } from '../services/fast/adMoney';
import { zonedDateKey } from '../services/fast/voteSchedule';
import { PAPER_FIELDS, affidavitText, orderTerms, orderText, type AdSign, type PaperKind } from '../services/fast/adPapers';
import { checkSeal, type SignOffice } from './telaSign';
import { sha256Hex, verifyAudit, type Envelope, type SignatureMark } from '../services/tela/sign/signCore';

export interface AdDoc { text: string; /** The document's version; undefined when there is none. */ v?: string }
export interface AdWrite { coll: string; id: string; owner: string; text: string; /** Only if the document is still this version; null: only if there is none; undefined: whatever is there. */ was?: string | null }
export interface AdStore {
  /** Throws when it cannot be read: "could not read" must never look like "nothing there". */
  get: (coll: string, id: string) => Promise<AdDoc | null>;
  list: (coll: string, owner: string) => Promise<Array<{ id: string } & AdDoc>>;
  /** All or nothing. False: somebody else was first. */
  commit: (w: AdWrite[]) => Promise<boolean>;
}
export interface FastAdsDeps {
  authMiddleware: any; limiter: any; isAdmin: (req: any) => Promise<boolean>; store: AdStore; schedule: (ownerId: string) => Promise<FastChannelSchedule | null>;
  /** Is this the channel's own key (routes/fastLiveFeed.ts)? */
  keyOk: (ownerId: string, authorization: string) => Promise<boolean>;
  /** An invoice in Plajah Billing. */
  billing: (id: string) => Promise<Record<string, any> | null>; now?: () => number;
  /** Signing online. Without it, papers are printed and signed by hand. */
  sign?: SignOffice; /** False when it could not be sent, or email is not set up. */
  mail?: (to: string, m: { subject: string; heading: string; lines: string[]; ctaLabel: string; ctaUrl: string; footerNote: string }, replyTo?: string) => Promise<boolean>; origin?: () => string;
}
class No extends Error { constructor(public status: number, message: string) { super(message); } }
const BOOKS = 'fastAds', INVOICES = 'fastAdInvoices', ENTRIES = 'fastAdEntries', SIGNS = 'fastAdSigns'; const OWNER_RE = /^[A-Za-z0-9_-]{1,120}$/; const MOST = 900_000;
const busy = () => new No(409, 'Somebody else changed this a moment ago. It has been read again: look, then decide.');

const str = (v: unknown, n = 200) => (typeof v === 'string' ? v.trim().slice(0, n) : ''); const int = (v: unknown, lo: number, hi: number, or: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : or; };
const list = (v: unknown, n: number): any[] => (Array.isArray(v) ? v.slice(0, n).filter((x) => x && typeof x === 'object') : []); const opt = <T extends object>(o: T): T => { for (const k of Object.keys(o) as Array<keyof T>) if (o[k] === undefined || (o[k] as any) === '') delete o[k]; return o; };
const web = (v: unknown) => { const u = str(v, 2000); return /^https:\/\//.test(u) || /^\/[^/]/.test(u) ? u : ''; }; const date = (v: unknown) => (ISO_DATE.test(str(v)) ? str(v) : '');
/** Whatever was sent, as a book the rest can trust. */
export function cleanBook(raw: any, uid: string, was: Book, now: number): Book {
  const r = raw && typeof raw === 'object' ? raw : {}; const R = r.rules ?? {}, L = R.late ?? {}; const id = (v: unknown) => str(v, 60).replace(/[^A-Za-z0-9_-]/g, '');
  const settled: Book['settled'] = {}; for (const [k, s] of Object.entries<any>(r.settled ?? {})) { if (!/^[0-9a-z]{1,12}$/.test(k) || !['aired', 'missed', 'waived', 'again'].includes(s?.how)) continue; settled[k] = was.settled[k]?.how === s.how ? was.settled[k] : opt({ how: s.how, at: now, by: uid, why: str(s.why, 300) }); }
  return opt<Book>({
    advertisers: list(r.advertisers, 2000).map((a) => opt({ id: id(a.id), name: str(a.name, 120), kind: KINDS.includes(a.kind) ? a.kind : 'Other', person: str(a.person, 120), email: str(a.email, 200), phone: str(a.phone, 40), address: str(a.address, 500), crmId: id(a.crmId), billingId: id(a.billingId) })).filter((a) => a.id && a.name),
    spots: list(r.spots, 4000).map((s) => opt({ id: id(s.id), who: id(s.who), title: str(s.title, 160), sec: int(s.sec, 1, 600, 30), code: str(s.code, 40), video: str(s.video, 200), url: web(s.url), from: date(s.from), until: date(s.until), off: s.off === true || undefined })).filter((s) => s.id && s.who && s.title),
    orders: list(r.orders, 3000).map((o) => opt({ id: id(o.id), no: str(o.no, 20), who: id(o.who), name: str(o.name, 160), state: ['draft', 'on', 'stopped'].includes(o.state) ? o.state : 'draft', first: date(o.first), last: date(o.last), po: str(o.po, 80), terms: int(o.terms, 0, 180, 30), tax: o.tax ? Math.min(50, Math.max(0, Number(o.tax) || 0)) : undefined, agency: Number(o.agency?.pct) > 0 ? { name: str(o.agency.name, 120), pct: Math.min(50, Number(o.agency.pct)) } : undefined,
      lines: list(o.lines, 40).map((l) => opt({ id: id(l.id), spots: (Array.isArray(l.spots) ? l.spots : []).slice(0, 20).map(id), n: int(l.n, 0, 2000, 0), per: ['day', 'week', 'order'].includes(l.per) ? l.per : 'day', days: [...new Set<number>((Array.isArray(l.days) ? l.days : []).filter((d: any) => Number.isInteger(d) && d >= 0 && d < 7))].sort(), from: int(l.from, 0, 86_400, 0), to: int(l.to, 0, 86_400, 86_400), cents: int(l.cents, 0, 1e9, 0), not: Array.isArray(l.not) && l.not.length ? l.not.filter(Number.isFinite).slice(-200) : undefined })) })).filter((o) => o.id && o.no),
    rules: { rival: int(R.rival, 0, 240, RULES.rival), same: int(R.same, 0, 720, RULES.same), leave: int(R.leave, 0, 120, RULES.leave), again: R.again === 'ask' ? 'ask' : 'auto', againDays: int(R.againDays, 0, 90, RULES.againDays), late: { kinds: (Array.isArray(L.kinds) ? L.kinds : RULES.late.kinds).filter((k: any) => KINDS.includes(k)), from: int(L.from, 0, 86_400, RULES.late.from), to: int(L.to, 0, 86_400, RULES.late.to) } },
    settled, crm: id(r.crm), seller: opt({ name: str(r.seller?.name, 160), address: str(r.seller?.address, 500), email: str(r.seller?.email, 200), phone: str(r.seller?.phone, 40), payTo: str(r.seller?.payTo, 800) }),
  });
}

interface Saved { book: Book; rev: number; /** The next placement's number. */ n: number; short: Plan['short']; owed: string[]; /** What the plan was made from. */ from: string }
const months = (first: string, last: string) => { const out: string[] = []; for (let m = first.slice(0, 7); m <= last.slice(0, 7) && out.length < 40; m = addDays(`${m}-28`, 7).slice(0, 7)) out.push(m); return out; };

export function createFastAdsRouter(d: FastAdsDeps) {
  const r = express.Router(); const clock = d.now ?? Date.now; const J = <T,>(x: AdDoc | null, or: T): T => (x ? JSON.parse(x.text) : or);
  const name = (o: string, what: string) => `${o}~${what}`;
  const put = (coll: string, id: string, owner: string, data: unknown, was?: string | null): AdWrite => { const text = JSON.stringify(data); if (Buffer.byteLength(text) > MOST) throw new No(413, 'This is more than one station’s ad desk can hold. Take out old orders first.'); return { coll, id, owner, text, was }; };

  async function load(o: string) {
    const sched = await d.schedule(o); const tz = sched?.timezone || 'UTC'; const now = clock(), today = zonedDateKey(now, tz); const top = await d.store.get(BOOKS, o); const s = J<Saved>(top, { book: emptyBook(), rev: 0, n: 1, short: [], owed: [], from: '' });
    // Three months back: far enough for a late invoice and everything a new place may still be owed for.
    const ms = months(addDays(`${today.slice(0, 7)}-15`, -92), addDays(today, AHEAD_DAYS + 1)); const [logs, airs] = await Promise.all(['log', 'air'].map((w) => Promise.all(ms.filter((m) => w === 'log' || m <= today.slice(0, 7)).map(async (m) => ({ m, doc: await d.store.get(BOOKS, name(o, `${w}~${m}`)) })))));
    const placed = logs.flatMap((l) => J<Placed[]>(l.doc, [])); const air = airs.reduce((a, l) => mergeAir(a, J<Air>(l.doc, NO_AIR)), NO_AIR);
    return { o, sched, tz, now, today, top, s, logs, placed, air };
  }
  type All = Awaited<ReturnType<typeof load>>;
  /** Places the spots again and gives back what has to be written, or nothing when nothing changed. */
  function replan(a: All, book: Book, force = false): { next: Saved; placed: Placed[]; writes: AdWrite[] } {
    // From where the last plan can still differ: the schedule, the day, the proof and the book itself.
    const from = `${a.sched?.lastUpdated ?? 0}|${a.today}|${a.air.cover.length}|${a.air.cover[a.air.cover.length - 1]?.[1] ?? 0}|${Object.keys(a.air.aired).length}`;
    if (!force && a.s.from === from) return { next: a.s, placed: a.placed, writes: [] };
    let n = a.s.n; const breaks = a.sched ? breaksOf(a.sched, a.now - 13 * 3_600_000, a.now + AHEAD_DAYS * 86_400_000) : [];
    // A schedule that cannot be read must not throw every order out of its breaks.
    const p: Plan = breaks.length ? plan(book, a.placed, breaks, a.air, a.now, a.tz, () => (n++).toString(36)) : { placed: a.placed, short: a.s.short, owed: a.s.owed };
    const next: Saved = { book, rev: a.s.rev + 1, n, short: p.short, owed: p.owed, from }; const writes = [put(BOOKS, a.o, a.o, next, a.top?.v ?? null)]; const by = new Map<string, Placed[]>(a.logs.map((l) => [l.m, []]));
    for (const x of p.placed) by.get(periodOf(x.brk, a.tz))?.push(x);
    for (const l of a.logs) { const w = put(BOOKS, name(a.o, `log~${l.m}`), a.o, by.get(l.m), l.doc?.v ?? null); if (w.text !== (l.doc?.text ?? '[]')) writes.push(w); }
    return { next, placed: p.placed, writes };
  }
  /** Up to date with the schedule and the proof. Losing a race here is fine: the other one did the same work. */
  async function fresh(o: string) { const a = await load(o); if (!a.s.book.orders.length || !a.sched) return a; const x = replan(a, a.s.book); if (!x.writes.length) return a; if (await d.store.commit(x.writes)) return load(o); return load(o); }

  // ---- money: every change is one commit of the invoice, the sealed entry and the ledger's head
  const ledgerOf = async (a: All) => { const doc = await d.store.get(BOOKS, name(a.o, 'money')); return { doc, l: J<Ledger>(doc, newLedger((a.sched as any)?.channelName || 'Station')) }; };
  const invoicesOf = async (o: string) => (await d.store.list(INVOICES, o)).map((x) => ({ inv: JSON.parse(x.text) as Invoice, v: x.v, id: x.id }));
  const today0 = (a: All, wanted: unknown) => { const x = date(wanted) || a.today; if (x > a.today) throw new No(400, 'That day has not come yet.'); return x; };
  async function post(a: All, m: Awaited<ReturnType<typeof ledgerOf>>, inv: Invoice, v: string | null, entries: JournalEntry[], uid: string, more: AdWrite[] = []): Promise<Invoice> {
    let l = m.l; const w: AdWrite[] = [];
    for (const e of entries) { const s = sealFilmEntry(l, e, uid, a.now); if (!s.ok) throw new No(400, s.error!); l = { ...l, head: s.value.head }; w.push(put(ENTRIES, name(a.o, e.id), a.o, s.value.entry, null)); }
    w.push(put(INVOICES, name(a.o, inv.id), a.o, inv, v)); if (entries.length) w.push(put(BOOKS, name(a.o, 'money'), a.o, l, m.doc?.v ?? null)); if (!(await d.store.commit([...w, ...more]))) throw busy(); m.l = l; return inv;
  }
  const paid = (i: Invoice): Invoice => { const p = i.payments.reduce((n, x) => n + (x.back ? 0 : x.cents), 0); return { ...i, paid: p, state: p >= i.total ? 'paid' : 'open' }; };
  /** Paid online through Plajah Billing: written into the station's own books once. */
  async function online(a: All, l: Awaited<ReturnType<typeof invoicesOf>>, uid: string) {
    for (const x of l.filter((y) => y.inv.billing && y.inv.state === 'open').slice(0, 20)) {
      const b = await d.billing(x.inv.billing!).catch(() => null); const got = Math.round(Number(b?.amountPaid || 0) * 100) - x.inv.payments.filter((p) => p.how === 'online').reduce((n, p) => n + p.cents, 0); const cents = Math.min(got, x.inv.total - x.inv.paid); if (!(cents > 0)) continue;
      const m = await ledgerOf(a); const p: Payment = { id: newBooksId('pay'), at: a.now, date: a.today, cents, how: 'online', ref: str(b?.number, 40) || undefined, entry: '' }; p.entry = `je_${p.id}`;
      try { x.inv = await post(a, m, paid({ ...x.inv, payments: [...x.inv.payments, p] }), x.v!, [paymentEntry(x.inv, p, a.now)], uid); } catch (e) { if (!(e instanceof No)) throw e; }
    }
  }

  /** While a customer can still pay online, nothing else may settle the invoice: it would be paid twice. */
  const shut = async (i: Invoice, what: string) => { if (!i.billing) return; const x = await d.billing(i.billing); if (x && !['VOID', 'UNCOLLECTIBLE'].includes(x.status)) throw new No(409, what); };
  const go = (f: (req: any, res: any) => Promise<any>) => async (req: any, res: any) => { try { res.set('Cache-Control', 'no-store'); res.json(await f(req, res)); } catch (e: any) { if (!(e instanceof No)) console.error('[fast-ads]', req.method, req.path, e?.message); res.status(e instanceof No ? e.status : 503).json({ error: e instanceof No ? e.message : 'Plajah could not reach the ad desk. Nothing was changed.' }); } };
  const mine = async (req: any, res: any, next: any) => { if (!OWNER_RE.test(req.params.ownerId)) return res.status(400).json({ error: 'That is not a channel.' }); try { if (req.uid === req.params.ownerId || await d.isAdmin(req)) return next(); } catch { /* not known: no */ } res.status(403).json({ error: 'Only the owner of the channel can see its ad desk.' }); };
  const machine = async (req: any, res: any, next: any) => { const o = String(req.params.ownerId); try { if (OWNER_RE.test(o) && await d.keyOk(o, String(req.headers.authorization || ''))) return next(); } catch { return res.status(503).json({ error: 'The channel key could not be checked.' }); } res.status(403).json({ error: 'That is not the key of this channel.' }); };

  // ---- signing online: the envelope in Tela Sign is what counts; here is only which one belongs to what, and how it stands
  const stationOf = (a: All) => a.s.book.seller?.name || (a.sched as any)?.channelName || 'Station';
  const termsOf = (a: All, o: Book['orders'][number], currency: string) => { const lines = orderTerms(o, a.s.book, (a.sched as any)?.channelName || 'Station', a.tz, currency); return { lines, hash: sha256Hex(lines.join('\n')) }; };
  const signId = (o: string, kind: string, ref: string) => name(o, `${kind}~${ref}`);
  const asKept = (s: AdSign, e: Envelope): AdSign => {
    const p = e.signers[0], said = e.audit.find((x) => x.event === 'declined'), seen = e.audit.find((x) => x.event === 'viewed'); const state = ({ draft: 'draft', sent: 'sent', completed: 'signed', declined: 'declined', voided: 'stopped', expired: 'expired' } as const)[e.status];
    return opt({ ...s, state, opened: seen?.at, signedAt: p.signedAt, why: said?.detail, final: e.finalHash, sealed: p.seal ? true : undefined });
  };
  /** How they stand now. When Tela Sign cannot be read, what was last known is shown; it is looked at again next time. */
  async function signsOf(o: string): Promise<Array<{ s: AdSign; v: string; id: string }>> {
    const l = (await d.store.list(SIGNS, o)).map((x) => ({ s: JSON.parse(x.text) as AdSign, v: x.v!, id: x.id })); if (!d.sign) return l;
    await Promise.all(l.filter((x) => x.s.state === 'sent' || x.s.state === 'draft').slice(0, 40).map(async (x) => { try {
      const e = await d.sign!.read(x.s.env); if (!e) return; const s = asKept(x.s, e); if (JSON.stringify(s) === JSON.stringify(x.s)) return; x.s = s; await d.store.commit([put(SIGNS, x.id, o, s, x.v)]);
    } catch (e: any) { console.error('[fast-ads] signing', e?.message); } })); return l;
  }
  /** What is out for signing and no longer stands is taken back. It must not undo the change itself, so a failure is only written down; the envelope runs out by itself. */
  async function calledOff(o: string, uid: string, gone: (s: AdSign) => boolean) {
    if (!d.sign) return; for (const x of await signsOf(o).catch(() => [])) if (x.s.state === 'sent' && gone(x.s)) try { await d.sign.stop(x.s.env, uid, 'No longer needed'); } catch (e: any) { console.error('[fast-ads] take back', e?.message); }
  }
  /** Tela Sign says somebody signed or declined. The reference alone proves nothing, so the ad desk's own note has to name the same envelope. */
  async function onMove(e: Envelope) {
    if (!e.ref?.startsWith('ads:')) return; const id = e.ref.slice(4), doc = await d.store.get(SIGNS, id); if (!doc) return; const was = JSON.parse(doc.text) as AdSign; if (was.env !== e.id) return; const o = id.split('~')[0], s = asKept(was, e); await d.store.commit([put(SIGNS, id, o, s, doc.v ?? null)]);
    const p = e.signers[0], to = J<Saved | null>(await d.store.get(BOOKS, o), null)?.book.seller?.email;
    if (s.state === 'signed') await mail(p.email, { subject: `Your signed copy: ${e.title}`, heading: 'Your signed copy', lines: [`Hello ${p.name},`, `You signed “${e.title}” for ${e.sender.name}.`, 'Your copy is at this link. You can print it or save it.'], ctaLabel: 'Open my copy', ctaUrl: d.sign!.link(e.id, p.id), footerNote: FOOT }, to);
    if (to && to.toLowerCase() !== p.email && ['signed', 'declined'].includes(s.state)) await mail(to, { subject: `${s.state === 'signed' ? 'Signed' : 'Declined'}: ${e.title}`, heading: `${p.name} ${s.state === 'signed' ? 'has signed' : 'did not sign'}`, lines: [e.title, s.why ? `The reason: “${s.why.slice(0, 500)}”` : ''], ctaLabel: 'Open Plajah', ctaUrl: d.origin?.() || 'https://plajah.com', footerNote: 'Sent because this address is on your station’s invoices.' });
  }
  const FOOT = 'Sent with Tela Sign on Plajah because the sender put in this address. If you did not expect it, do not sign it and ask them another way.';
  const mail = async (to: string, m: Parameters<NonNullable<FastAdsDeps['mail']>>[1], reply?: string) => { try { return !!(await d.mail?.(to, m, reply)); } catch { return false; } };
  const paperName = (s: AdSign, a: All, l: Invoice[]) => (s.kind === 'order' ? `advertising order ${a.s.book.orders.find((x) => x.id === s.ref)?.no ?? ''}` : `affidavit for invoice ${l.find((x) => x.id === s.ref)?.no ?? ''}`).trim();
  const invite = (s: AdSign, what: string, a: All) => mail(s.who.email, { subject: `${stationOf(a)}: please sign ${what}`, heading: `${stationOf(a)} asks you to sign`, lines: [`Hello ${s.who.name},`, `Here is ${what}. Read it, then sign with your finger, your mouse or your name.`, 'The link is only for you. Do not pass it on.'], ctaLabel: 'Read and sign', ctaUrl: d.sign!.link(s.env, 'signer'), footerNote: FOOT }, a.s.book.seller?.email);

  const own = [d.limiter, d.authMiddleware, mine, express.json({ limit: '2mb' })];
  async function desk(o: string, uid: string) {
    const a = await fresh(o); const [l, sg] = await Promise.all([invoicesOf(o), signsOf(o)]); await online(a, l, uid); const m = await ledgerOf(a); const entries = (await d.store.list(ENTRIES, o)).map((x) => JSON.parse(x.text) as JournalEntry);
    return { rev: a.s.rev, book: a.s.book, short: a.s.short, owed: a.s.owed, placed: a.placed, air: a.air, now: a.now, tz: a.tz, invoices: l.map((x) => x.inv).sort((x, y) => y.made - x.made), ledger: m.l, entries: entries.sort((x, y) => (x.seq ?? 0) - (y.seq ?? 0)), signing: !!d.sign?.ready(),
      signs: sg.map(({ s }) => { const x = s.kind === 'order' && s.state !== 'draft' ? a.s.book.orders.find((y) => y.id === s.ref) : undefined; return { ...s, changed: !!x && termsOf(a, x, m.l.currency).hash !== s.terms }; }) };
  }

  r.get('/api/fast/:ownerId/ads', ...own, go(async (req) => desk(req.params.ownerId, req.uid)));
  r.put('/api/fast/:ownerId/ads/book', ...own, go(async (req) => {
    const o = req.params.ownerId, a = await load(o); if (Number(req.body?.rev) !== a.s.rev) throw busy(); const book = cleanBook(req.body?.book, req.uid, a.s.book, a.now); if (!a.sched && book.orders.some((x) => x.state === 'on')) throw new No(409, 'This channel has no saved schedule to put spots in yet. Publish one first.');
    for (const x of book.orders) if (x.state === 'on') { const no = orderTrouble(x, book); if (no) throw new No(400, `${x.name || x.no}: ${no}`); }
    // What has aired, or is on an invoice, has to be explainable for years.
    for (const was of a.s.book.orders) if (!book.orders.some((x) => x.id === was.id) && a.placed.some((p) => p.order === was.id && p.brk < a.now + LOCK_MS)) throw new No(400, `${was.name} has aired already. Stop it instead of taking it out.`);
    for (const x of book.orders) if (x.state === 'draft' && a.placed.some((p) => p.order === x.id && p.brk < a.now + LOCK_MS)) throw new No(400, `${x.name} has aired already. Stop it instead.`);
    for (const was of a.s.book.spots) if (!book.spots.some((x) => x.id === was.id) && a.placed.some((p) => p.spot === was.id && p.brk < a.now + LOCK_MS)) throw new No(400, `${was.title} has aired already. Switch it off instead of taking it out.`);
    if (new Set(book.orders.map((x) => x.no)).size !== book.orders.length) throw new No(400, 'Two orders have the same number.');
    const x = a.sched ? replan(a, book, true) : { writes: [put(BOOKS, o, o, { ...a.s, book, rev: a.s.rev + 1 }, a.top?.v ?? null)] }; if (!(await d.store.commit(x.writes))) throw busy(); await calledOff(o, req.uid, (y) => y.kind === 'order' && !book.orders.some((z) => z.id === y.ref && z.state !== 'stopped')); return desk(o, req.uid);
  }));
  r.post('/api/fast/:ownerId/ads/invoices', ...own, go(async (req) => {
    const o = req.params.ownerId, a = await fresh(o); const period = str(req.body?.period, 7); if (!/^\d{4}-\d\d$/.test(period) || period > a.today.slice(0, 7)) throw new No(400, 'Which month?'); if (!a.sched) throw new No(503, 'The channel’s schedule could not be read. Try again.');
    const m = await ledgerOf(a), l = await invoicesOf(o); const x = readyToBill(a.s.book, a.placed, a.air, l.map((y) => y.inv), period, a.tz, a.now).find((y) => y.order.id === req.body?.order);
    if (!x || !x.runs.length) throw new No(400, 'Nothing that aired is waiting for an invoice.'); if (x.unknown.length) throw new No(400, 'Some spots have no proof yet. Say whether they aired first.'); if (!x.over) throw new No(400, 'This month is not over yet.'); if (x.total <= 0) throw new No(400, 'These spots were free, so there is nothing to bill.');
    m.l = { ...m.l, seq: m.l.seq + 1 }; const inv = invoiceOf(x, a.s.book, a.air, String(m.l.seq).padStart(4, '0'), a.tz, a.now);
    // The ledger's head is in the same commit and only from the version read here, so two people can never bill one airing twice.
    await post(a, m, inv, null, [invoiceEntry(inv, m.l, a.now)], req.uid); return { ...(await desk(o, req.uid)), made: inv.id };
  }));
  r.post('/api/fast/:ownerId/ads/invoices/:id', ...own, go(async (req) => {
    const o = req.params.ownerId, a = await load(o), m = await ledgerOf(a); const doc = await d.store.get(INVOICES, name(o, str(req.params.id, 80).replace(/[^A-Za-z0-9_-]/g, ''))); if (!doc) throw new No(404, 'That invoice is not here.'); const i = JSON.parse(doc.text) as Invoice; const b = req.body ?? {}, v = doc.v!;
    if (i.state === 'void') throw new No(409, 'This invoice is void.');
    switch (b.do) {
      case 'pay': {
        if (i.state !== 'open') throw new No(409, 'This invoice is settled.'); await shut(i, 'This one can be paid online. Mark it paid in Plajah Billing, and it is written down here by itself.'); const cents = Number(b.cents); if (!Number.isSafeInteger(cents) || cents <= 0) throw new No(400, 'Put in how much was paid.'); if (cents > i.total - i.paid) throw new No(400, 'That is more than is still to pay.');
        if (b.id && i.payments.some((p) => p.id === b.id)) break; const p: Payment = { id: /^[A-Za-z0-9_-]{6,60}$/.test(b.id) ? b.id : newBooksId('pay'), at: a.now, date: today0(a, b.date), cents, how: str(b.how, 40) || 'check', ref: str(b.ref, 60) || undefined, entry: '' }; p.entry = `je_${p.id}`;
        await post(a, m, paid({ ...i, payments: [...i.payments, p] }), v, [paymentEntry(i, p, a.now)], req.uid); break;
      }
      case 'back': case 'void': {
        const entryId = b.do === 'void' ? i.entry : i.payments.find((p) => p.id === b.payment && !p.back)?.entry; if (!entryId) throw new No(404, 'That payment is not here.'); if (b.do === 'void' && (i.paid || i.state !== 'open')) throw new No(409, 'Something was paid on it already. Take the payment back first.');
        if (b.do === 'back' && i.state === 'lost') throw new No(409, 'This invoice was written off.');
        if (b.do === 'void') await shut(i, 'Void it in Plajah Billing first, so that nobody can still pay it.');
        const e = await d.store.get(ENTRIES, name(o, entryId)); if (!e) throw new No(503, 'Its entry in the books could not be read.'); const back = filmReversal(JSON.parse(e.text), a.today, req.uid, a.now);
        await post(a, m, b.do === 'void' ? { ...i, state: 'void' } : paid({ ...i, payments: i.payments.map((p) => (p.id === b.payment ? { ...p, back: back.id } : p)) }), v, [back], req.uid); if (b.do === 'void') await calledOff(o, req.uid, (y) => y.kind === 'affidavit' && y.ref === i.id); break;
      }
      case 'lost': if (i.state !== 'open') throw new No(409, 'This invoice is settled.'); await shut(i, 'Void it in Plajah Billing first, so that nobody can still pay it.'); await post(a, m, { ...i, state: 'lost' }, v, [lostEntry(i, a.today, a.now)], req.uid); break;
      case 'sent': await post(a, m, { ...i, sent: { at: a.now, how: str(b.how, 40) || 'by hand' } }, v, [], req.uid); break;
      case 'billing': {
        if (i.state !== 'open' || i.paid) throw new No(409, 'Something was paid on this invoice already.'); await shut(i, 'This invoice is in Plajah Billing already.');
        const x = await d.billing(str(b.billing, 200)); if (!x || ![`USER:${o}`, `BUSINESS:${a.s.book.crm ?? ''}`, `BUSINESS:${o}`].includes(x.entityKey)) throw new No(400, 'That is not one of this station’s invoices.'); if (Math.round(Number(x.total) * 100) !== i.total) throw new No(400, 'The invoice in Plajah Billing is for another amount.');
        await post(a, m, { ...i, billing: str(b.billing, 200), ...(x.status !== 'DRAFT' ? { sent: { at: a.now, how: 'online' } } : {}) }, v, [], req.uid); break;
      }
      default: throw new No(400, 'The ad desk does not know that request.');
    }
    return desk(o, req.uid);
  }));
  r.post('/api/fast/:ownerId/ads/sign', ...own, go(async (req) => {
    const o = req.params.ownerId, b = req.body ?? {}, kind = str(b.kind) as PaperKind, ref = str(b.ref, 80).replace(/[^A-Za-z0-9_-]/g, ''); if (!['order', 'affidavit'].includes(kind) || !ref) throw new No(400, 'What should be signed?');
    if (!d.sign?.ready()) throw new No(503, 'Signing online is not switched on on this server yet. Print it and sign by hand.'); const office = d.sign;
    const id = signId(o, kind, ref), doc = await d.store.get(SIGNS, id), a = await load(o), invoices = (await invoicesOf(o)).map((x) => x.inv); let was = doc ? (JSON.parse(doc.text) as AdSign) : null;
    if (was) { const e = await office.read(was.env); if (e) was = asKept(was, e); } const what = was && paperName(was, a, invoices);
    if (b.do === 'stop') {
      if (was?.state !== 'sent') throw new No(409, 'Nobody is asked to sign this right now.'); let e: Envelope; try { e = await office.stop(was.env, req.uid, 'Taken back by the station'); } catch { throw new No(409, 'It could not be taken back. It may just have been signed: look again.'); }
      await d.store.commit([put(SIGNS, id, o, asKept(was, e), doc!.v ?? null)]); return desk(o, req.uid);
    }
    if (b.do === 'again') {
      if (was?.state !== 'sent') throw new No(409, 'Nobody is asked to sign this right now.'); if (was.who.here) { if (was.by !== req.uid) throw new No(403, `Only ${was.who.name} can sign this one, from their own Plajah account.`); return { ...(await desk(o, req.uid)), link: office.link(was.env, 'signer') }; }
      if (was.mailed && a.now - was.mailed < 60_000) throw new No(429, 'It was sent less than a minute ago. Give it a moment to arrive.'); const mailed = await invite(was, what!, a); if (mailed) await d.store.commit([put(SIGNS, id, o, { ...was, mailed: a.now }, doc!.v ?? null)]);
      return { ...(await desk(o, req.uid)), mailed, ...(mailed ? {} : { link: office.link(was.env, 'signer') }) };
    }
    if (b.do !== 'send') throw new No(400, 'The ad desk does not know that request.');
    const who: AdSign['who'] = opt({ name: str(b.name, 120), title: str(b.title, 80), email: str(b.email, 200).toLowerCase(), here: b.here === true && kind === 'affidavit' ? true : undefined }); if (!who.name) throw new No(400, 'Say who signs it.'); if (!/^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(who.email)) throw new No(400, 'Put in the email address of the person who signs.');
    if (was?.state === 'sent') throw new No(409, `${was.who.name} is asked to sign it already. Take that back first.`);
    let title = '', text = '', terms = '';
    if (kind === 'affidavit') {
      const i = invoices.find((x) => x.id === ref); if (!i) throw new No(404, 'That invoice is not here.'); if (i.state === 'void') throw new No(409, 'This invoice is void.'); if (was?.state === 'signed') throw new No(409, 'This affidavit is signed already.');
      title = `Affidavit of performance, invoice ${i.no}`; text = affidavitText(i, a.s.book.seller, (a.sched as any)?.channelName || 'Station', a.tz, who);
    } else {
      const x = a.s.book.orders.find((y) => y.id === ref); if (!x) throw new No(404, 'Save the order first.'); if (x.state === 'stopped') throw new No(409, 'This order is stopped.'); const no = orderTrouble(x, a.s.book); if (no) throw new No(400, no);
      const t = termsOf(a, x, (await ledgerOf(a)).l.currency); terms = t.hash; if (was?.state === 'signed' && was.terms === terms) throw new No(409, 'This order is signed already, and nothing in it has changed.');
      title = `Advertising order ${x.no}`; text = orderText(t.lines, a.s.book.advertisers.find((y) => y.id === x.who)?.name ?? 'the advertiser', who);
    }
    const last = text.split('\f').length; let e: Envelope;
    try {
      e = await office.draft({ title, docType: `advertising ${kind}`, text, ref: `ads:${id}`, sender: { id: req.uid, name: stationOf(a) }, fields: PAPER_FIELDS.map((f) => ({ ...f, signerId: 'signer', page: last, required: true })), expiresInDays: 30,
        signers: [{ id: 'signer', name: who.name, email: who.email, role: 'signer', order: 1, ...(who.here ? { auth: 'plajah_account' as const, uid: req.uid } : { auth: 'email_link' as const }), ...(kind === 'order' ? { consumer: true } : {}) }] });
    } catch (x: any) { throw new No(400, String(x?.message || 'Tela Sign could not take it.')); }
    // Written down before anybody is asked, so nothing can be out for signing that the ad desk does not know of. Two people at once: one of them stops here.
    let s: AdSign = { kind, ref, who, env: e.id, state: 'draft', terms, made: a.now, by: req.uid, mailed: 0, ...(was ? { old: [...(was.old ?? []), { env: was.env, state: was.state, at: was.signedAt ?? was.made, name: was.who.name }].slice(-20) } : {}) };
    if (!(await d.store.commit([put(SIGNS, id, o, s, doc?.v ?? null)]))) throw busy();
    try { s = asKept(s, await office.send(e.id)); } catch (x: any) { throw new No(503, 'It could not be sent to sign. Nobody was asked. Try again.'); }
    const mailed = !who.here && await invite(s, paperName(s, a, invoices), a); if (mailed) s.mailed = a.now; const now = await d.store.get(SIGNS, id); if (now) await d.store.commit([put(SIGNS, id, o, s, now.v)]);
    return { ...(await desk(o, req.uid)), mailed, ...(mailed ? {} : { link: office.link(e.id, 'signer') }) };
  }));
  r.get('/api/fast/:ownerId/ads/signed/:kind/:ref', ...own, go(async (req) => {
    const doc = await d.store.get(SIGNS, signId(req.params.ownerId, str(req.params.kind), str(req.params.ref, 80))); const s = doc && (JSON.parse(doc.text) as AdSign); const e = s && await d.sign?.read(s.env); if (!e || e.status !== 'completed') throw new No(404, 'There is no signed copy of this.');
    // The proof has to hold today, not only when it was signed.
    if (!verifyAudit(e).ok || sha256Hex(e.body?.text ?? '') !== e.docHash) throw new No(409, 'This signed copy does not match its own record any more. Do not use it: ask Plajah to look at it.');
    const origin = (d.origin?.() || 'https://plajah.com').replace(/\/$/, '');
    return { text: e.body!.text, title: e.title, docHash: e.docHash, finalHash: e.finalHash, origin, marks: e.signers.map((p) => opt({ name: p.name, at: p.signedAt, mark: e.fields.find((f) => f.signerId === p.id && f.type === 'signature')?.value as SignatureMark | undefined, sealed: p.seal && checkSeal(e, p.id, origin) ? true : undefined })) };
  }));
  r.post('/api/fast/:ownerId/ads/close', ...own, go(async (req) => {
    const o = req.params.ownerId, a = await load(o), m = await ledgerOf(a); const through = date(req.body?.through); if (!through || through >= a.today) throw new No(400, 'Only days that are over can be closed.'); const c = closedThrough({ closes: m.l.closes } as any); if (c && through <= c) throw new No(400, `The books are closed up to ${c} already.`);
    if (!(await d.store.commit([put(BOOKS, name(o, 'money'), o, { ...m.l, closes: [...m.l.closes, { id: newBooksId('close'), through, at: a.now, by: req.uid }] }, m.doc?.v ?? null)]))) throw busy(); return desk(o, req.uid);
  }));

  // ---- the playout server
  r.get('/api/fast/:ownerId/ads/log', d.limiter, machine, go(async (req) => {
    const a = await fresh(req.params.ownerId); const from = a.now - 3 * 3_600_000, l = a.placed.filter((p) => p.brk >= from && p.brk < a.now + 9 * 86_400_000); const use = new Set(l.map((p) => p.spot));
    return { at: a.now, spots: Object.fromEntries(a.s.book.spots.filter((s) => use.has(s.id)).map((s) => [s.id, { title: s.title, sec: s.sec, video: s.video, url: s.url }])), placed: l.map((p) => [p.id, p.spot, p.brk, p.at, p.sec]) };
  }));
  r.post('/api/fast/:ownerId/ads/log', d.limiter, machine, express.json({ limit: '1mb' }), go(async (req) => {
    const o = req.params.ownerId; const b = req.body ?? {}; const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x); const now = clock();
    // The proof is only ever about the past, and about spots this server was given.
    const cover = (Array.isArray(b.cover) ? b.cover : []).filter((c: any) => Array.isArray(c) && num(c[0]) && num(c[1]) && c[0] < c[1] && c[1] <= now + 60_000 && c[0] > now - 60 * 86_400_000).slice(0, 200) as Air['cover']; const a = await load(o); if (!a.sched) throw new No(503, 'The schedule could not be read. Send it again.'); const known = new Map(a.placed.map((p) => [p.id, p])); const aired: Air['aired'] = {};
    for (const [k, v] of Object.entries<any>(b.aired ?? {})) { const p = known.get(k); if (p && Array.isArray(v) && num(v[0]) && num(v[1]) && v[0] <= now + 60_000 && Math.abs(v[0] - startOf(p)) < 12 * 3_600_000) aired[k] = [Math.round(v[0]), Math.min(p.sec + 1, Math.max(0, v[1]))]; }
    const by = new Map<string, Air>(); const at = (m: string) => { let x = by.get(m); if (!x) by.set(m, (x = { cover: [], aired: {} })); return x; }; for (const [k, v] of Object.entries(aired)) at(periodOf(v[0], a.tz)).aired[k] = v; for (const c of cover) at(periodOf(c[1], a.tz)).cover.push(c);
    const w: AdWrite[] = []; for (const [m, x] of by) { const id = name(o, `air~${m}`), doc = await d.store.get(BOOKS, id); const n = put(BOOKS, id, o, mergeAir(J<Air>(doc, NO_AIR), x), doc?.v ?? null); if (n.text !== doc?.text) w.push(n); }
    if (w.length && !(await d.store.commit(w))) throw busy(); if (w.length) await fresh(o); return { ok: true };
  }));

  // ---- players that put the breaks together themselves
  const aired = new Map<string, { at: number; body: Promise<any> }>();
  r.get('/api/fast/:ownerId/ads/air', async (req, res) => {
    const o = String(req.params.ownerId); if (!OWNER_RE.test(o)) return res.status(400).json({ breaks: {} }); let k = aired.get(o);
    if (!k || clock() - k.at > 60_000) {
      if (aired.size > 500) aired.clear();
      const body = (async () => {
        const top = await d.store.get(BOOKS, o); if (!top) return { breaks: {} }; const { book } = J<Saved>(top, null as any); if (!book.orders.some((x) => x.state === 'on')) return { breaks: {} }; const now = clock(), tz = (await d.schedule(o))?.timezone || 'UTC';
        const l = (await Promise.all([...new Set([periodOf(now - 600_000, tz), periodOf(now + 6 * 3_600_000, tz)])].map(async (m) => J<Placed[]>(await d.store.get(BOOKS, name(o, `log~${m}`)), [])))).flat(); const spots = new Map(book.spots.map((s) => [s.id, s])); const breaks: Record<string, Array<{ url: string; title: string; sec: number }>> = {};
        for (const p of l) { const s = spots.get(p.spot); if (s?.url && p.brk > now - 600_000 && p.brk < now + 6 * 3_600_000) (breaks[p.brk] ??= []).push({ url: s.url, title: s.title, sec: p.sec }); } return { breaks };
      })().catch(() => ({ breaks: {} })); k = { at: clock(), body }; aired.set(o, k);
    }
    res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'public, max-age=60').json(await k.body);
  });
  return { router: r, onMove };
}
