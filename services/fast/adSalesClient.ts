// The ad desk's way to the server (routes/fastAds.ts), to the station's CRM and to Plajah Billing, and the viewers'
// players' way to the spots of a break. The CRM and Billing are extras: orders, proof and invoices never wait for them.
import type { CrmContact } from '../../types';
import type { JournalEntry } from '../books/model';
import type { Air, Book, Placed, Plan } from './adSales';
import type { Invoice, Ledger } from './adMoney';
import type { AdSign, PaperKind } from './adPapers';
import type { SignedPaper } from '../tela/sign/signedPaper';

export interface DeskState { rev: number; book: Book; short: Plan['short']; owed: string[]; placed: Placed[]; air: Air; now: number; tz: string; invoices: Invoice[]; ledger: Ledger; entries: JournalEntry[]; made?: string;
  /** Can papers be signed online on this server? */ signing?: boolean; signs?: Array<AdSign & { /** The order says something else now. */ changed?: boolean }>; /** After sending: whether the email left, and the link when a person has to pass it on or signs here. */ mailed?: boolean; link?: string }
export interface AdDeskApi { load: () => Promise<DeskState>; book: (rev: number, book: Book) => Promise<DeskState>; bill: (order: string, period: string) => Promise<DeskState>; invoice: (id: string, what: Record<string, unknown>) => Promise<DeskState>; close: (through: string) => Promise<DeskState>;
  sign: (what: { do: 'send' | 'again' | 'stop'; kind: PaperKind; ref: string; name?: string; title?: string; email?: string; here?: boolean }) => Promise<DeskState>; signed: (kind: PaperKind, ref: string) => Promise<SignedPaper> }
export class DeskError extends Error { constructor(message: string, public status: number) { super(message); } }
const signedIn = async () => { const { auth } = await import('../firebase'); const t = await auth.currentUser?.getIdToken(); if (!t) throw new DeskError('Sign in first.', 401); return { Authorization: `Bearer ${t}` }; };
export function adDeskOf(owner: string, headers: () => Promise<Record<string, string>> = signedIn): AdDeskApi {
  const ask = async <T = DeskState,>(method: string, path = '', body?: unknown): Promise<T> => {
    const h = await headers(); let r: Response; try { r = await fetch(`/api/fast/${encodeURIComponent(owner)}/ads${path}`, { method, headers: { ...h, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(45_000) }); } catch { throw new DeskError('Plajah could not be reached. Nothing was changed.', 0); }
    const j: any = await r.json().catch(() => null); if (!r.ok || !j) throw new DeskError(j?.error || 'Plajah could not reach the ad desk. Nothing was changed.', r.status); return j;
  };
  return { load: () => ask('GET'), book: (rev, book) => ask('PUT', '/book', { rev, book }), bill: (order, period) => ask('POST', '/invoices', { order, period }), invoice: (id, what) => ask('POST', `/invoices/${id}`, what), close: (through) => ask('POST', '/close', { through }), sign: (what) => ask('POST', '/sign', what), signed: (kind, ref) => ask<SignedPaper>('GET', `/signed/${kind}/${encodeURIComponent(ref)}`) };
}

export interface StationCrm {
  pages: () => Promise<Array<{ id: string; name: string }>>; contacts: (page: string) => Promise<CrmContact[]>;
  /** The contact of an advertiser, made if there is none. Gives back its id. */
  keep: (page: string, a: Book['advertisers'][number]) => Promise<string>;
  note: (page: string, contact: string, n: { kind: 'sale' | 'email' | 'system'; text: string; cents?: number; paid?: boolean; next?: { text: string; at: number } | null; deal?: number }) => Promise<void>;
}
export function stationCrm(uid: string, displayName?: string): StationCrm {
  const actor = { uid, displayName }; const S = () => import('../crm/crmService'); const read = async (id: string) => { const [{ doc, getDoc }, { opsDb }] = await Promise.all([import('firebase/firestore'), import('../firebase')]); const s = await getDoc(doc(opsDb, 'crmContacts', id)); return s.exists() ? ({ ...(s.data() as CrmContact), id }) : null; };
  return {
    pages: async () => (await (await import('../businessService')).fetchMyBusinessPages()).map((p: any) => ({ id: p.id, name: p.name || p.businessName || p.title || 'My business' })),
    contacts: async (page) => { const { subscribeContacts } = await S(); return new Promise((ok, no) => { let off: (() => void) | undefined, done = false; const end = (f: () => void) => { if (done) return; done = true; f(); setTimeout(() => off?.(), 0); }; off = subscribeContacts(page, (l) => end(() => ok(l)), (e) => end(() => no(e))); setTimeout(() => end(() => no(new Error('slow'))), 15_000); }); },
    keep: async (page, a) => { const { saveContact } = await S(); const was = a.crmId ? await read(a.crmId) : null; if (was && was.businessId !== page) return was.id; const c = await saveContact({ ...(was ? { id: was.id } : { source: 'ad' as const }), businessId: page, name: a.person || a.name, company: a.name, ...(a.email ? { email: a.email } : {}), ...(a.phone ? { phone: a.phone } : {}), tags: [...new Set([...(was?.tags ?? []), 'advertiser'])] }, actor, was); return c.id; },
    note: async (page, id, n) => { const { logActivity, saveContact } = await S(); await logActivity({ businessId: page, contactId: id, kind: n.kind, summary: n.text, ...(n.cents != null ? { amountCents: n.cents } : {}), byUid: uid, byName: displayName }); const was = await read(id); if (!was) return; await saveContact({ id, businessId: page, lastContactAt: Date.now(), ...(n.paid ? { totalSpend: (was.totalSpend || 0) + (n.cents ?? 0) / 100 } : {}), ...(n.deal != null ? { dealValueCents: n.deal } : {}), ...(n.next ? { nextAction: n.next.text, nextActionAt: n.next.at } : {}) }, actor, was); },
  };
}

export interface StationBilling { /** Makes the same invoice in Plajah Billing and sends it: the customer pays the station's own Stripe account. Gives back its id and who the customer is there. */ send: (i: Invoice, a: Book['advertisers'][number] | undefined, page?: string) => Promise<{ id: string; customer: string }>; open: (id: string, page?: string) => Promise<void> }
export function stationBilling(uid: string): StationBilling {
  const who = (page?: string) => (page ? { kind: 'BUSINESS' as const, id: page } : { kind: 'USER' as const, id: uid });
  return {
    send: async (i, a, page) => {
      const { billingApi, saveCustomer } = await import('../billingService'); const e = who(page) as any; if (!i.email && !a?.email) throw new Error('Put in the advertiser’s email address first.');
      const c = await saveCustomer(e, { ...(a?.billingId ? { id: a.billingId } : {}), name: i.who, company: i.who, email: a?.email || i.email }); const { todayISO } = await import('../billingService'); const today = todayISO();
      const made = await billingApi.saveInvoice(e, { customerId: c.id, lines: i.lines.map((l) => ({ description: l.text, quantity: l.n, unitAmount: l.cents / 100, taxable: !!i.tax })), discount: (i.agency?.cents ?? 0) / 100, tax: i.tax / 100, currency: 'usd', issueDate: today, dueDate: i.due > today ? i.due : today, poNumber: i.po, memo: `Invoice ${i.no}, order ${i.orderNo}: ${i.name}` });
      if (Math.round(made.total * 100) !== i.total) throw new Error('Plajah Billing came to another total, so it was not sent.'); return { id: made.id, customer: c.id };
    },
    open: async (id, page) => { const { billingApi } = await import('../billingService'); await billingApi.invoiceAction('send', who(page) as any, id); },
  };
}

// ---- viewers
const breaks = new Map<string, { at: number; list: Promise<Record<string, Array<{ url: string; title: string; sec: number }>>> }>();
/** The sold spots of a break, by the name the players give it: channel|slot|start in seconds. Never throws, and never keeps a break waiting. */
export async function soldSpots(breakKey: string): Promise<Array<{ url: string; title: string; sec: number }>> {
  const l = breakKey.split('|'), owner = l[0], at = Number(l[l.length - 1]) * 1000; if (!owner || !Number.isFinite(at)) return []; let k = breaks.get(owner);
  if (!k || Date.now() - k.at > 60_000) { k = { at: Date.now(), list: fetch(`/api/fast/${encodeURIComponent(owner)}/ads/air`, { signal: AbortSignal.timeout(2500) }).then((r) => (r.ok ? r.json() : null)).then((j: any) => j?.breaks ?? {}).catch(() => ({})) }; breaks.set(owner, k); }
  const all = await k.list; const key = Object.keys(all).find((x) => Math.abs(Number(x) - at) <= 3000); return key ? all[key] : [];
}
