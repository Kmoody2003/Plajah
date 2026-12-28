// adPapers — a station's orders and affidavits as documents that are signed online with Tela Sign. Pure.
//
// What a person signs is plain text, kept word for word: pages parted by a form feed, with room for the signature at the
// foot of the last one. Titles never carry what an advertiser typed, because Tela Sign refuses some kinds of document by
// their title (an order for a divorce lawyer's advert is not a divorce paper).
import { money, sums, type Invoice } from './adMoney';
import { spotsIn, worth, type Book, type Order, type Seller } from './adSales';

export type PaperKind = 'order' | 'affidavit';
export interface AdSign {
  kind: PaperKind; /** The order's or the invoice's id. */ ref: string; who: { name: string; title?: string; email: string; /** Signs from the Plajah account that sent it. */ here?: boolean };
  env: string; state: 'draft' | 'sent' | 'signed' | 'declined' | 'stopped' | 'expired'; /** What was agreed, to see later whether the order still says the same. */ terms: string;
  made: number; by: string; /** When the last email left; 0 when it could not be sent. */ mailed: number; opened?: number; signedAt?: number; why?: string; final?: string; /** Confirmed with a fingerprint, face or Windows Hello. */ sealed?: boolean;
  /** Earlier ones for the same order or invoice. */ old?: Array<{ env: string; state: AdSign['state']; at: number; name: string }>;
}
export const PAPER_FIELDS = [{ id: 'sign', type: 'signature' as const, label: 'Signature', x: 7, y: 83, w: 46, h: 8 }, { id: 'date', type: 'date_signed' as const, label: 'Date', x: 62, y: 83, w: 28, h: 8 }];

const WIDE = 58, LINES = 21, LAST = 15;
const high = (l: string) => Math.max(1, Math.ceil(l.length / WIDE));
/** Fills pages that also fit on a phone; the last one leaves room for the signature. */
export function paged(body: string[], close: string[]): string {
  const pages: string[][] = [[]]; let n = 0; const put = (l: string, most: number) => { if (n + high(l) > most && n) { pages.push([]); n = 0; } if (l || n) { pages[pages.length - 1].push(l); n += high(l); } };
  for (const l of body) put(l, LINES); if (n + close.reduce((a, l) => a + high(l), 0) > LAST) { pages.push([]); n = 0; }
  for (const l of close) put(l, LAST); return pages.map((p) => p.join('\n').trimEnd()).join('\f');
}
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
const at = (s: number) => new Date(Date.UTC(2026, 0, 1) + s * 1000).toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
const many = (n: number) => `${n} ${n === 1 ? 'spot' : 'spots'}`; const one = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim(); const zone = (tz: string) => tz.replace(/_/g, ' '); const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const person = (w: AdSign['who']) => [one(w.name), one(w.title)].filter(Boolean).join(', ');

export function affidavitText(i: Invoice, seller: Seller | undefined, station: string, tz: string, who: AdSign['who']): string {
  const name = one(seller?.name || station), hand = i.runs.filter((r) => r[5]).length;
  const when = (ms: number) => new Date(ms).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return paged([
    'AFFIDAVIT OF PERFORMANCE', '', name, `For ${one(i.who)}`, `Order ${one(i.orderNo)}, ${one(i.name)}`, ...(i.po ? [`Their reference ${one(i.po)}`] : []), `Goes with invoice ${i.no}`, `Spots aired: ${i.runs.length}. All times: ${zone(tz)}`, '',
    ...i.runs.map(([, ms, sec, title, code, by]) => `${when(ms)}${by ? ' *' : ''}  ${[one(title), one(code)].filter(Boolean).join(', ')}, ${sec.toFixed(1)} s`),
  ], [
    '', hand === i.runs.length ? 'The times were confirmed by the station by hand.' : 'The times were written down by the station’s playout server as each spot aired.', ...(hand && hand < i.runs.length ? ['Times marked * are planned times. The server has no record for them; the station confirmed them by hand.'] : []), '',
    `I state that the spots listed here were broadcast by ${name} on the dates and at the times shown, according to the station’s records.`, '', `Signed for ${name} by ${person(who)}`,
  ]);
}

/** What the advertiser agrees to, without who signs it. */
export function orderTerms(o: Order, book: Book, station: string, tz: string, currency = 'USD'): string[] {
  const a = book.advertisers.find((x) => x.id === o.who), m = (c: number) => money(c, currency); const gross = worth(o), t = sums(o, gross), n = o.lines.reduce((x, l) => x + spotsIn(l, o), 0); const r = book.rules;
  const lines = o.lines.flatMap((l) => {
    const spots = l.spots.map((id) => book.spots.find((s) => s.id === id)).filter((s) => !!s); const every = l.days.length === 7 ? 'every day' : l.days.map((d) => DAYS[d]).join(', ');
    return [`${l.n} ${l.per === 'day' ? 'a day' : l.per === 'week' ? 'a week' : 'in all'}, ${every}, ${l.from === 0 && l.to >= 86_400 ? 'any time' : `${at(l.from)} to ${at(l.to)}`}`, `   ${spots.map((s) => `${one(s!.title)} (${s!.sec} s)`).join(', ')}`, `   ${many(spotsIn(l, o))} at ${l.cents ? m(l.cents) : 'no charge'}`];
  });
  return [
    `Station: ${one(book.seller?.name || station)}`, `Advertiser: ${one(a?.name)}`, ...(o.agency?.name ? [`Agency: ${one(o.agency.name)}`] : []), ...(o.po ? [`Reference: ${one(o.po)}`] : []), `Order ${one(o.no)}, ${one(o.name)}`, `From ${day(o.first)} to ${day(o.last)}, ${zone(tz)} time`, '', ...lines, '',
    `${many(n)}: ${m(gross)}`, ...(t.agency ? [`Agency commission, ${o.agency!.pct}%: −${m(t.agency)}`] : []), ...(t.tax ? [`Tax, ${o.tax}%: ${m(t.tax)}`] : []), `Total if every spot airs: ${m(t.total)}`, o.terms ? `Invoices are to be paid within ${o.terms} days.` : 'Invoices are to be paid at once.', '',
    `Only spots that air are billed. A spot that does not air${r.againDays ? ` may get a new place, up to ${r.againDays} days after the order ends` : ' is not replaced after the order ends'}.`,
  ];
}
export const orderText = (terms: string[], advertiser: string, who: AdSign['who']): string => paged(['ADVERTISING ORDER', '', ...terms], ['', `I order the spots described here for ${one(advertiser)}, at the prices and on the terms shown, and I may do so on its behalf.`, '', `Signed for ${one(advertiser)} by ${person(who)}`]);
