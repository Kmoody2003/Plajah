// adMoney — from spots that aired to an invoice, its proof and the station's books. Pure; whole cents.
//
// Only what aired is billed, and each airing once: an invoice takes every aired spot no invoice has taken yet. The
// books are the same sealed double-entry ledger the rest of Plajah uses (services/books). Plajah writes money down; it
// never holds or moves it: a customer pays the station, by its own Stripe account or any other way.
import type { JournalEntry } from '../books/model';
import { closedThrough, newBooksId } from '../books/ledger';
import { booksFromTemplate } from '../books/templates';
import type { FilmLedgerMeta } from '../film/posting';
import { addDays, startOf, verdict, type Air, type Book, type Order, type Placed } from './adSales';
import { zonedDateKey } from './voteSchedule';

export interface Payment { id: string; at: number; date: string; cents: number; how: string; ref?: string; entry: string; /** Came back: a bounced check, a refund. */ back?: string }
export interface Invoice {
  id: string; no: string; order: string; orderNo: string; name: string; who: string; whoId: string; address?: string; email?: string; po?: string; period: string; made: number; date: string; due: string;
  lines: Array<{ text: string; n: number; cents: number }>; gross: number; agency?: { name: string; pct: number; cents: number }; net: number; taxPct?: number; tax: number; total: number; paid: number;
  state: 'open' | 'paid' | 'void' | 'lost'; /** Every airing on it: placement, moment, seconds, title, code, and whether a person vouched for it. */ runs: Array<[string, number, number, string, string, 0 | 1]>;
  payments: Payment[]; entry: string; sent?: { at: number; how: string }; /** The same invoice in Plajah Billing, where it can be paid online. */ billing?: string;
}
export type Ledger = FilmLedgerMeta & { /** Invoices so far. */ seq: number };
export const GL = { bank: 'a1000', owed: 'a1100', tax: 'a2200', ads: 'a4050', lost: 'a6950' } as const;
export function newLedger(name: string, currency = 'USD'): Ledger {
  const b = booksFromTemplate('business', name, currency);
  return { currency: b.entity.currency, fiscalYearStartMonth: 1, closes: [], head: { seq: 0, hash: '' }, seq: 0, accounts: [...b.accounts, { id: GL.ads, number: '4050', name: 'Advertising', type: 'income' as const, subtype: 'revenue' as const }, { id: GL.lost, number: '6950', name: 'Invoices never paid', type: 'expense' as const, subtype: 'expense' as const }].sort((a, b) => a.number.localeCompare(b.number)) };
}
export const periodOf = (ms: number, tz: string) => zonedDateKey(ms, tz).slice(0, 7);
export const monthEnd = (period: string) => { const [y, m] = period.split('-').map(Number); return addDays(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1); };

export interface Ready { order: Order; period: string; runs: Placed[]; /** Spots nobody can prove yet: they have to be settled first. */ unknown: Placed[]; gross: number; total: number; /** The month, or the order, is over. */ over: boolean }
export function sums(o: Pick<Order, 'agency' | 'tax'>, gross: number) { const agency = Math.round((gross * (o.agency?.pct ?? 0)) / 100), net = gross - agency, tax = Math.round((net * (o.tax ?? 0)) / 100); return { agency, net, tax, total: net + tax }; }
const billedIds = (invoices: Invoice[]) => new Set(invoices.filter((i) => i.state !== 'void').flatMap((i) => i.runs.map((r) => r[0])));
/** Everything that aired up to the end of a month and is on no invoice yet, order by order. */
export function readyToBill(book: Book, placed: Placed[], air: Air, invoices: Invoice[], period: string, tz: string, now: number): Ready[] {
  const done = billedIds(invoices); const by = new Map<string, Ready>(); const last = new Map<string, number>(); const here = periodOf(now, tz);
  for (const p of placed) last.set(p.order, Math.max(last.get(p.order) ?? 0, startOf(p) + p.sec * 1000));
  for (const p of placed) {
    if (done.has(p.id)) continue; if (periodOf(startOf(p), tz) > period) continue; const order = book.orders.find((o) => o.id === p.order); if (!order || order.state === 'draft') continue; const v = verdict(p, air, book.settled, now); if (v !== 'aired' && v !== 'unknown') continue;
    let r = by.get(p.order); if (!r) by.set(p.order, (r = { order, period, runs: [], unknown: [], gross: 0, total: 0, over: period < here || ((last.get(p.order) ?? 0) < now && (order.state === 'stopped' || order.last < zonedDateKey(now, tz))) }));
    if (v === 'aired') { r.runs.push(p); r.gross += p.cents; } else r.unknown.push(p);
  }
  return [...by.values()].map((r) => ({ ...r, total: sums(r.order, r.gross).total })).sort((a, b) => b.total - a.total);
}

export function invoiceOf(r: Ready, book: Book, air: Air, no: string, tz: string, now: number): Invoice {
  const o = r.order, a = book.advertisers.find((x) => x.id === o.who); const spot = new Map(book.spots.map((s) => [s.id, s])); const groups = new Map<string, { text: string; n: number; cents: number }>();
  for (const p of r.runs) { const s = spot.get(p.spot); const k = `${p.sec}|${p.cents}|${p.spot}`; const g = groups.get(k); if (g) g.n++; else groups.set(k, { text: `${s?.title ?? 'Spot'}, ${p.sec} seconds`, n: 1, cents: p.cents }); }
  const m = sums(o, r.gross), today = zonedDateKey(now, tz); const id = `inv_${newBooksId('i')}`;
  return { id, no, order: o.id, orderNo: o.no, name: o.name, who: a?.name ?? 'Advertiser', whoId: o.who, address: a?.address, email: a?.email, po: o.po, period: r.period, made: now, date: today, due: addDays(today, o.terms), lines: [...groups.values()], gross: r.gross, ...(o.agency?.pct ? { agency: { ...o.agency, cents: m.agency } } : {}), net: m.net, ...(o.tax ? { taxPct: o.tax } : {}), tax: m.tax, total: m.total, paid: 0, state: 'open',
    runs: [...r.runs].sort((x, y) => startOf(x) - startOf(y)).map((p) => { const real = air.aired[p.id]; return [p.id, real ? real[0] : startOf(p), real ? real[1] : p.sec, spot.get(p.spot)?.title ?? 'Spot', spot.get(p.spot)?.code ?? '', real ? 0 : 1]; }), payments: [], entry: `je_${id}` };
}
const line = (account: string, debit: number, credit: number) => ({ id: newBooksId('jl'), account, debit, credit });
/** Booked in the month it aired, or today if that month is closed. */
export function invoiceEntry(i: Invoice, l: Ledger, now: number): JournalEntry {
  const end = monthEnd(i.period), closed = closedThrough({ closes: l.closes } as any); const d = end < i.date ? end : i.date;
  return { id: i.entry, date: closed && d <= closed ? i.date : d, memo: `Invoice ${i.no}, ${i.who}: ${i.name}${i.agency ? ` (${i.agency.pct}% to ${i.agency.name || 'the agency'})` : ''}`, ref: i.no, status: 'draft', source: { kind: 'ad-invoice', id: i.id }, createdAt: now, lines: [line(GL.owed, i.total, 0), line(GL.ads, 0, i.net), ...(i.tax ? [line(GL.tax, 0, i.tax)] : [])] };
}
export const paymentEntry = (i: Invoice, p: Payment, now: number): JournalEntry => ({ id: p.entry, date: p.date, memo: `Paid by ${i.who}, ${p.how}${p.ref ? ` ${p.ref}` : ''}`, ref: i.no, status: 'draft', source: { kind: 'ad-payment', id: p.id }, createdAt: now, lines: [line(GL.bank, p.cents, 0), line(GL.owed, 0, p.cents)] });
export const lostEntry = (i: Invoice, date: string, now: number): JournalEntry => ({ id: `je_lost_${i.id}`, date, memo: `Invoice ${i.no} will not be paid, ${i.who}`, ref: i.no, status: 'draft', source: { kind: 'ad-lost', id: i.id }, createdAt: now, lines: [line(GL.lost, i.total - i.paid, 0), line(GL.owed, 0, i.total - i.paid)] });

export interface Owing { now: number; d30: number; d60: number; d90: number; all: number; late: number }
/** What is owed, by how late it is. */
export function owing(invoices: Invoice[], today: string): Owing {
  const r: Owing = { now: 0, d30: 0, d60: 0, d90: 0, all: 0, late: 0 };
  for (const i of invoices) if (i.state === 'open') { const left = i.total - i.paid; const d = Math.round((Date.parse(today) - Date.parse(i.due)) / 86_400_000); r.all += left; if (d > 0) r.late += left; if (d <= 0) r.now += left; else if (d <= 30) r.d30 += left; else if (d <= 60) r.d60 += left; else r.d90 += left; }
  return r;
}

// ---- paper
export const money = (cents: number, currency = 'USD') => (cents / 100).toLocaleString('en-US', { style: 'currency', currency });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
export const monthName = (p: string) => new Date(`${p}-15T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long' });
const when = (ms: number, tz: string) => ({ d: new Date(ms).toLocaleDateString('en-US', { timeZone: tz, weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }), t: new Date(ms).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', second: '2-digit' }) });
export const PAPER_CSS = `@page{margin:18mm 16mm}body{font:13px/1.45 system-ui,'Segoe UI',Arial,sans-serif;max-width:178mm;margin:0 auto}h1{font-size:27px;letter-spacing:-.02em;margin:0 0 4px}.top{display:flex;justify-content:space-between;gap:24px;margin-bottom:26px}.top p,.to p{margin:0;white-space:pre-line}.to{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-bottom:22px}small,.soft{color:#555;font-size:12px}table{width:100%;border-collapse:collapse;margin:0 0 18px;font-variant-numeric:tabular-nums}th{text-align:left;font-size:12px;color:#555;border-bottom:1.5px solid #111;padding:6px 8px 6px 0}td{padding:6px 8px 6px 0;border-bottom:1px solid #ddd;vertical-align:top}tr{break-inside:avoid}thead{display:table-header-group}.r{text-align:right;padding-right:0}.sum{width:auto;min-width:78mm;margin-left:auto}.sum tr:last-child td{font-weight:700;font-size:16px;border-bottom:0;border-top:1.5px solid #111}.sign{break-inside:avoid;display:grid;grid-template-columns:1fr 1fr;gap:34px 28px;margin-top:44px}.sign div{border-top:1px solid #111;padding-top:5px;font-size:12px}`;
const head = (title: string, sub: string, seller: Book['seller'], station: string) => `<div class="top"><div><h1>${esc(title)}</h1><small>${esc(sub)}</small></div><p style="text-align:right"><b>${esc(seller?.name || station)}</b>\n${esc([seller?.address, seller?.phone, seller?.email].filter(Boolean).join('\n'))}</p></div>`;
const facts = (l: Array<[string, unknown]>) => l.filter(([, v]) => v).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join('\n');
export function invoiceHtml(i: Invoice, seller: Book['seller'], station: string, currency = 'USD'): string {
  const m = (c: number) => esc(money(c, currency)); const n = i.lines.reduce((a, l) => a + l.n, 0);
  return `${head(`Invoice ${i.no}`, i.state === 'void' ? 'VOID' : `For spots that aired up to ${day(monthEnd(i.period) < i.date ? monthEnd(i.period) : i.date)}`, seller, station)}<div class="to"><p><b>${esc(i.who)}</b>\n${esc([i.agency?.name && `Through ${i.agency.name}`, i.address, i.email].filter(Boolean).join('\n'))}</p><p>${facts([['Date', day(i.date)], ['To be paid by', day(i.due)], ['Order', `${i.orderNo} ${i.name}`], ['Your reference', i.po]])}</p></div>
<table><thead><tr><th>Spot</th><th class="r">Aired</th><th class="r">Each</th><th class="r">Amount</th></tr></thead><tbody>${i.lines.map((l) => `<tr><td>${esc(l.text)}</td><td class="r">${l.n}</td><td class="r">${l.cents ? m(l.cents) : 'Free'}</td><td class="r">${m(l.n * l.cents)}</td></tr>`).join('')}</tbody></table>
<table class="sum"><tbody>${i.agency || i.tax ? `<tr><td>${n} ${n === 1 ? 'spot' : 'spots'}</td><td class="r">${m(i.gross)}</td></tr>` : ''}${i.agency ? `<tr><td>Agency commission, ${i.agency.pct}%</td><td class="r">−${m(i.agency.cents)}</td></tr>` : ''}${i.tax ? `<tr><td>Tax, ${i.taxPct}%</td><td class="r">${m(i.tax)}</td></tr>` : ''}${i.paid ? `<tr><td>Total</td><td class="r">${m(i.total)}</td></tr><tr><td>Paid</td><td class="r">−${m(i.paid)}</td></tr>` : ''}<tr><td>To pay</td><td class="r">${m(i.state === 'void' ? 0 : i.total - i.paid)}</td></tr></tbody></table>
${seller?.payTo ? `<p style="white-space:pre-line"><b>How to pay</b>\n${esc(seller.payTo)}</p>` : ''}<p class="soft">Only spots that aired are on this invoice. The date and time of each one are on the affidavit that goes with it.</p>`;
}
/** The sworn list of what aired. It is not signed here: a person at the station does that, on paper. */
export function affidavitHtml(i: Invoice, seller: Book['seller'], station: string, tz: string): string {
  const hand = i.runs.filter((r) => r[5]).length;
  return `${head('Affidavit of performance', `Goes with invoice ${i.no}`, seller, station)}<div class="to"><p><b>${esc(i.who)}</b>\n${esc(i.name)}</p><p>${facts([['Order', i.orderNo], ['Your reference', i.po], ['Spots aired', i.runs.length], ['All times', tz.replace(/_/g, ' ')]])}</p></div>
<table><thead><tr><th>Date</th><th>Time</th><th>Spot</th><th>Code</th><th class="r">Seconds</th></tr></thead><tbody>${i.runs.map(([, ms, sec, title, code, by]) => { const w = when(ms, tz); return `<tr><td>${esc(w.d)}</td><td>${esc(w.t)}${by ? ' *' : ''}</td><td>${esc(title)}</td><td>${esc(code)}</td><td class="r">${sec.toFixed(1)}</td></tr>`; }).join('')}</tbody></table>
<p>${hand === i.runs.length ? 'The times above were confirmed by the station by hand.' : 'The times above were written down by the station’s playout server as each spot aired.'}${hand && hand < i.runs.length ? ' Times marked * are the planned times. The server has no record for them; the station confirmed them by hand.' : ''}</p><p>I state that the spots listed here were broadcast by ${esc(seller?.name || station)} on the dates and at the times shown, according to the station’s records.</p>
<div class="sign"><div>Signature</div><div>Date</div><div>Name and title</div><div>Notary, if one is asked for</div></div>`;
}
const cell = (v: unknown) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const csv = (rows: unknown[][]) => `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
export const affidavitCsv = (i: Invoice, tz: string) => csv([['Invoice', 'Order', 'Advertiser', 'Date', 'Time', 'Spot', 'Code', 'Seconds', 'Proof'], ...i.runs.map(([, ms, sec, title, code, by]) => [i.no, i.orderNo, i.who, zonedDateKey(ms, tz), new Date(ms).toLocaleTimeString('en-GB', { timeZone: tz }), title, code, sec, by ? 'station' : 'playout log'])]);
/** One row a line, as accounting programs read them. */
export const journalCsv = (entries: JournalEntry[], l: Ledger) => csv([['Entry', 'Date', 'Account', 'Account name', 'Debit', 'Credit', 'Reference', 'Memo', 'Seal'], ...[...entries].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)).flatMap((e) => e.lines.map((x) => { const a = l.accounts.find((y) => y.id === x.account); return [e.seq, e.date, a?.number, a?.name, x.debit ? (x.debit / 100).toFixed(2) : '', x.credit ? (x.credit / 100).toFixed(2) : '', e.ref, e.memo, e.hash]; }))]);
