/**
 * Vendors and prefilled quote requests (RFQs).
 *
 * The materials list (materials.ts, derived from the plan) is split by vendor category — party/event rentals, linen,
 * décor & florals, staging & AV, catering staff — and each slice becomes a quote request prefilled with the event
 * facts (date, venue, address, guest count, load-in / strike windows, floor-plan fingerprint) and line items with
 * exact quantities, sizes and colours. Field set follows the Events Industry Council's APEX Event Specifications
 * Guide (the industry's RFP template; there is no machine-readable RFP standard).
 *
 * Delivery today: Plajah Drive "Send" (emails the vendor a link to the RFQ sheet + crew diagram + CSV) or a
 * prefilled email. Vendors on rental platforms with APIs (Rentman project requests, Current RMS opportunities,
 * Booqable draft orders, Tripleseat leads) can receive it directly once their connector is added — see the docs.
 *
 * Vendor sources: the music-artist vendor book (ArtistProjectManager → Vendors), vendors saved on the plan, and
 * discovery (Google Places via /api/floor-plan/vendors/search).
 */
import { buildBom, type Bom, type BomCategory, type BomLine } from './materials';
import { planFingerprintOf } from './integrity';
import type { FloorPlan } from './model';

export type VendorCategory = 'RENTALS' | 'LINEN' | 'DECOR' | 'FLORAL' | 'STAGING_AV' | 'CATERING' | 'TENT' | 'LIGHTING' | 'PHOTO' | 'ENTERTAINMENT' | 'OTHER';

export const VENDOR_CATEGORY_LABEL: Record<VendorCategory, string> = {
  RENTALS: 'Party & event rentals', LINEN: 'Linen', DECOR: 'Décor & props', FLORAL: 'Florals', STAGING_AV: 'Staging & AV',
  CATERING: 'Catering & staff', TENT: 'Tents', LIGHTING: 'Lighting', PHOTO: 'Photo & video', ENTERTAINMENT: 'DJ / band', OTHER: 'Other',
};

/** Search phrases for discovery (Google Places text search) per category. */
export const VENDOR_SEARCH_TERMS: Record<VendorCategory, string> = {
  RENTALS: 'party and event rental company', LINEN: 'linen rental for events', DECOR: 'event decor and prop rental', FLORAL: 'event florist',
  STAGING_AV: 'event staging and audio visual rental', CATERING: 'event catering', TENT: 'tent rental', LIGHTING: 'event lighting rental',
  PHOTO: 'event photographer', ENTERTAINMENT: 'wedding DJ', OTHER: 'event services',
};

export interface PlanVendor {
  id: string;
  name: string;
  category: VendorCategory;
  email?: string;
  phone?: string;
  website?: string;
  address?: string;
  rating?: number;
  source: 'ARTIST_BOOK' | 'PLAN' | 'DISCOVERY';
  /** Rental platform the vendor runs on, when known (enables a direct connector later). */
  platform?: 'RENTMAN' | 'CURRENT_RMS' | 'BOOQABLE' | 'TRIPLESEAT' | 'GOODSHUFFLE' | 'OTHER';
  notes?: string;
}

export interface QuoteRequestRecord { id: string; vendorId: string; vendorName: string; category: VendorCategory; sentAt: number; via: 'DRIVE_SEND' | 'EMAIL' | 'COPY'; fingerprint: string; lines: number; shareUrl?: string }

/** Which vendor category supplies each materials-list line. */
export function categoryForLine(l: BomLine): VendorCategory | null {
  const n = l.name.toLowerCase();
  const map: Partial<Record<BomCategory, VendorCategory>> = { FURNITURE: 'RENTALS', SEATING: 'RENTALS', LINEN: 'LINEN', TABLETOP: 'RENTALS', STAGING: 'STAGING_AV', AV_LIGHTING: 'STAGING_AV' };
  if (l.category === 'DECOR') return /centerpiece|floral|pedestal|greenery|plant/.test(n) ? 'FLORAL' : 'DECOR';
  if (l.category === 'AV_LIGHTING' && /uplight|lighting/.test(n)) return 'LIGHTING';
  if (l.category === 'AV_LIGHTING' && /dj|band/.test(n)) return 'ENTERTAINMENT';
  if (l.category === 'AV_LIGHTING' && /photo booth/.test(n)) return 'PHOTO';
  if (l.category === 'LABOR') return /server|bartender/.test(n) ? 'CATERING' : 'RENTALS';
  if (l.category === 'FEES') return null;
  return map[l.category] ?? 'OTHER';
}

export interface EventFacts { title: string; startsAt?: number; venueName?: string; address?: string; plannerName?: string; plannerEmail?: string; plannerPhone?: string }

export interface QuoteRequest {
  category: VendorCategory;
  subject: string;
  facts: EventFacts & { guestCount: number; loadIn: string; strike: string; replyBy: string; fingerprint: string; roomName: string; roomSqFt: number };
  lines: { qty: number; unit: string; item: string; spec: string }[];
  notes: string[];
}

const fmtDate = (ms?: number) => (ms ? new Date(ms).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Date TBC');

export function buildQuoteRequest(plan: FloorPlan, category: VendorCategory, facts: EventFacts, bom: Bom = buildBom(plan), now = Date.now()): QuoteRequest {
  const room = plan.rooms.find(r => r.id === plan.primaryRoomId) || plan.rooms[0];
  const area = Math.round(Math.abs(room.polygon.reduce((s, p, i, a) => s + p.x * a[(i + 1) % a.length].y - a[(i + 1) % a.length].x * p.y, 0)) / 2);
  const lines = bom.lines.filter(l => categoryForLine(l) === category).map(l => ({ qty: l.qty, unit: l.unit, item: l.name, spec: l.note || '' }));
  const start = facts.startsAt;
  // Standard windows: load-in from 4 h before doors (6 h for staging/tents), strike within 2 h of the end.
  const loadInH = category === 'STAGING_AV' || category === 'TENT' ? 6 : 4;
  const replyBy = start ? Math.min(start - 21 * 86400_000, now + 7 * 86400_000) : now + 7 * 86400_000;
  const notes = [
    `Floor plan v#${planFingerprintOf(plan)} attached (to scale) — quantities are taken from it.`,
    category === 'LINEN' ? `Linen colour ${plan.brief.linenColor}, fabric ${plan.brief.linenFabric.toLowerCase().replace('_', ' ')}, ${plan.brief.linenDrop.toLowerCase()}-length drop; please confirm sizes against your stock.` : '',
    category === 'RENTALS' ? 'Please include delivery, setup/strike labour and damage waiver as separate lines.' : '',
    category === 'CATERING' ? `${plan.brief.service.toLowerCase().replace('_', ' ')} service for ${plan.brief.guestCount}; staffing counts follow industry ratios — adjust to your standard.` : '',
    'Please quote availability for the date, a line-item price, deposit and cancellation terms.',
  ].filter(Boolean);
  return {
    category,
    subject: `Quote request: ${VENDOR_CATEGORY_LABEL[category]} for ${facts.title} — ${start ? new Date(start).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'date TBC'}`,
    facts: {
      ...facts, guestCount: plan.brief.guestCount, roomName: room.name, roomSqFt: area, fingerprint: planFingerprintOf(plan),
      loadIn: start ? fmtDate(start - loadInH * 3600_000) : `${loadInH} h before doors`, strike: start ? `${fmtDate(start + 6 * 3600_000)} (within 2 h of close)` : 'Within 2 h of close',
      replyBy: new Date(replyBy).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    },
    lines, notes,
  };
}

export function quoteRequestText(q: QuoteRequest, vendorName?: string): string {
  const f = q.facts;
  return [
    `Hello${vendorName ? ` ${vendorName}` : ''},`,
    '',
    `We'd like a quote for ${VENDOR_CATEGORY_LABEL[q.category].toLowerCase()} for the event below.`,
    '',
    `Event: ${f.title}`,
    `Date & time: ${fmtDate(f.startsAt)}`,
    `Venue: ${[f.venueName, f.address].filter(Boolean).join(', ') || 'TBC'} — ${f.roomName}, ~${f.roomSqFt.toLocaleString()} sq ft`,
    `Guests: ${f.guestCount}`,
    `Load-in: ${f.loadIn}`,
    `Strike: ${f.strike}`,
    `Please reply by: ${f.replyBy}`,
    '',
    'Items:',
    ...q.lines.map(l => `  • ${l.qty.toLocaleString()} ${l.unit === 'ea' ? '×' : l.unit} ${l.item}${l.spec ? ` — ${l.spec}` : ''}`),
    '',
    ...q.notes.map(n => `• ${n}`),
    '',
    `Thank you,`,
    [f.plannerName, f.plannerEmail, f.plannerPhone].filter(Boolean).join(' · ') || 'The planning team',
  ].join('\n');
}

export function quoteRequestCsv(q: QuoteRequest): string {
  const esc = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return ['Qty,Unit,Item,Specification,Your unit price,Your total,Available (Y/N)', ...q.lines.map(l => [l.qty, l.unit, l.item, l.spec, '', '', ''].map(esc).join(','))].join('\n');
}

/** A printable one-page RFQ (HTML) — attached to Drive Send alongside the crew diagram and CSV. */
export function quoteRequestHtml(q: QuoteRequest): string {
  const e = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
  const f = q.facts;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${e(q.subject)}</title><style>body{font:12px Helvetica,Arial,sans-serif;color:#111;max-width:780px;margin:24px auto}h1{font-size:18px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:4px 6px;text-align:left}.n{text-align:right}dl{display:grid;grid-template-columns:140px 1fr;gap:2px 10px}dt{color:#666}</style></head><body>
<h1>${e(q.subject)}</h1><dl><dt>Event</dt><dd>${e(f.title)}</dd><dt>Date &amp; time</dt><dd>${e(fmtDate(f.startsAt))}</dd><dt>Venue</dt><dd>${e([f.venueName, f.address].filter(Boolean).join(', ') || 'TBC')} — ${e(f.roomName)}, ~${f.roomSqFt.toLocaleString()} sq ft</dd><dt>Guests</dt><dd>${f.guestCount}</dd><dt>Load-in</dt><dd>${e(f.loadIn)}</dd><dt>Strike</dt><dd>${e(f.strike)}</dd><dt>Reply by</dt><dd>${e(f.replyBy)}</dd><dt>Floor plan</dt><dd>#${e(f.fingerprint)}</dd></dl>
<table><tr><th class="n">Qty</th><th>Unit</th><th>Item</th><th>Specification</th><th class="n">Unit price</th><th class="n">Total</th></tr>${q.lines.map(l => `<tr><td class="n">${l.qty.toLocaleString()}</td><td>${e(l.unit)}</td><td>${e(l.item)}</td><td>${e(l.spec)}</td><td></td><td></td></tr>`).join('')}</table>
<ul>${q.notes.map(n => `<li>${e(n)}</li>`).join('')}</ul></body></html>`;
}

export function mailtoFor(q: QuoteRequest, vendor: Pick<PlanVendor, 'email' | 'name'>): string | null {
  if (!vendor.email) return null;
  const body = quoteRequestText(q, vendor.name);
  // Mail clients cap URL length (~2,000 chars on some); trim the item list and point to the attachment.
  const trimmed = body.length > 1800 ? `${body.slice(0, 1700)}\n…\n(Full item list in the attached quote sheet.)` : body;
  return `mailto:${encodeURIComponent(vendor.email)}?subject=${encodeURIComponent(q.subject)}&body=${encodeURIComponent(trimmed)}`;
}

/** Categories that actually have lines on this plan (what to request quotes for). */
export function categoriesNeeded(plan: FloorPlan, bom: Bom = buildBom(plan)): { category: VendorCategory; lines: number }[] {
  const m = new Map<VendorCategory, number>();
  for (const l of bom.lines) { const c = categoryForLine(l); if (c) m.set(c, (m.get(c) || 0) + 1); }
  return [...m.entries()].map(([category, lines]) => ({ category, lines })).sort((a, b) => b.lines - a.lines);
}

// ── The music-artist vendor book (ArtistProjectManager → Vendors, kept in this browser) ─────────────────────────

const ARTIST_TO_PLANNER: Record<string, VendorCategory> = {
  SOUND: 'STAGING_AV', LIGHTING: 'LIGHTING', CATERING: 'CATERING', TRANSPORT: 'OTHER', SECURITY: 'OTHER', MERCH: 'OTHER',
  FILMING: 'PHOTO', STAGING: 'STAGING_AV', PHOTOGRAPHY: 'PHOTO', RENTALS: 'RENTALS', LINEN: 'LINEN', DECOR: 'DECOR', FLORAL: 'FLORAL', TENT: 'TENT', OTHER: 'OTHER',
};

export function artistBookVendors(raw: string | null): PlanVendor[] {
  let list: any[] = [];
  try { list = JSON.parse(raw || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter(v => v && v.name).map(v => ({
    id: `ab_${v.id}`, name: String(v.name), category: ARTIST_TO_PLANNER[String(v.category)] || 'OTHER',
    email: v.email || undefined, phone: v.phone || undefined, rating: Number(v.rating) || undefined, notes: [v.contact, v.rate, v.notes].filter(Boolean).join(' · ') || undefined,
    source: 'ARTIST_BOOK' as const,
  }));
}
export const ARTIST_BOOK_KEY = 'plajah_pm_vendors_v1';
