/**
 * Materials list (bill of materials) and budget, generated from the layout itself — move a table and the linen
 * count, chair count and dollars move with it. This is the piece planners otherwise rebuild by hand in a
 * spreadsheet for every event.
 *
 * Prices are US national rental ranges (fixtures.ts / fabrics.ts, PRICES_ASOF) × the regional multiplier, in three
 * columns [economy, standard, premium]; luxury applies an uplift on premium. They are planning estimates, not
 * quotes: the export says so and is formatted for a rental company to quote against.
 */
import { FIXTURES, PRICES_ASOF, fixture } from './fixtures';
import { DRESSING, ROUND_CLOTHS, RECT_CLOTHS, fabric, linenFor } from './fabrics';
import { BUDGET_SPLIT, LABOUR, LUXURY_UPLIFT, RATIOS, REGIONS, RENTAL_FEES, TIER_INDEX } from './knowledge';
import { seatsAt } from './layout';
import type { BudgetTier, EventBrief, FloorPlan, PlacedItem } from './model';

export type BomCategory = 'FURNITURE' | 'SEATING' | 'LINEN' | 'TABLETOP' | 'DECOR' | 'STAGING' | 'AV_LIGHTING' | 'LABOR' | 'FEES';
export type Triple = [number, number, number];

export interface BomLine {
  key: string;
  category: BomCategory;
  name: string;
  qty: number;
  unit: string;
  unit3: Triple;
  total3: Triple;
  note?: string;
  /** Item ids on the plan this line counts (click a line → highlight on the plan). */
  itemIds?: string[];
}

export interface Bom {
  lines: BomLine[];
  subtotal3: Triple;
  tax3: Triple;
  contingency3: Triple;
  total3: Triple;
  tierIndex: 0 | 1 | 2;
  /** The planner's tier, region-adjusted, luxury-uplifted. */
  total: number;
  perGuest: number;
  region: { label: string; mult: number; salesTax: number };
  asOf: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const mul = (t: Triple, k: number): Triple => [r2(t[0] * k), r2(t[1] * k), r2(t[2] * k)];
const add3 = (a: Triple, b: Triple): Triple => [r2(a[0] + b[0]), r2(a[1] + b[1]), r2(a[2] + b[2])];
const ceilTo = (n: number, step: number) => Math.ceil(n / step) * step;

/** Linens for non-guest tables (service tables are dressed to the floor). */
const SERVICE_LINEN: Record<string, { label: string; qty: number; price: Triple }> = {
  buffet_line: { label: '90"×156" floor-length (8\' table)', qty: 2, price: [14, 19, 30] },
  station: { label: '90"×132" floor-length (6\' table)', qty: 1, price: [12, 17, 26] },
  gift_table: { label: '90"×132" floor-length (6\' table)', qty: 1, price: [12, 17, 26] },
  registration: { label: '90"×156" floor-length (8\' table)', qty: 1, price: [14, 19, 30] },
  coffee_station: { label: '90"×132" floor-length (6\' table)', qty: 1, price: [12, 17, 26] },
  cake_table: { label: '120" round floor-length (48" table)', qty: 1, price: [12, 18, 28] },
};

export function buildBom(plan: FloorPlan, opts: { tier?: BudgetTier; regionKey?: EventBrief['regionKey'] } = {}): Bom {
  const b = plan.brief;
  const tier = opts.tier ?? b.budgetTier;
  const region = REGIONS[opts.regionKey ?? b.regionKey] || REGIONS.US_NATIONAL;
  const ti = TIER_INDEX[tier];
  const lines: BomLine[] = [];
  const push = (l: Omit<BomLine, 'total3'>) => { if (l.qty > 0) lines.push({ ...l, unit3: mul(l.unit3, region.mult), total3: mul(l.unit3, region.mult * l.qty) }); };
  const items = plan.items;
  const premium = ti >= 1;

  // 1 ─ Furniture, staging, AV by fixture.
  const byFixture = new Map<string, PlacedItem[]>();
  for (const it of items) byFixture.set(it.fixtureId, [...(byFixture.get(it.fixtureId) || []), it]);
  for (const [fid, its] of byFixture) {
    const f = fixture(fid);
    if (f.category === 'CHAIR') continue; // counted with seating below
    if (f.pricePerSqFt) {
      const sqft = its.reduce((n, i) => n + (i.w ?? f.w) * (i.d ?? f.d), 0);
      const cat = f.category === 'DANCE' ? 'STAGING' : f.category === 'AV' ? 'AV_LIGHTING' : 'STAGING';
      push({ key: `fx_${fid}`, category: cat, name: f.name, qty: Math.round(sqft), unit: 'sq ft', unit3: f.pricePerSqFt, note: f.id === 'stage_deck' ? `${Math.ceil(sqft / 32)} × 4'×8' decks, skirting & steps` : f.id === 'dance_floor' ? `${Math.ceil(sqft / 9)} × 3'×3' panels + edge trim` : f.note, itemIds: its.map(i => i.id) });
      continue;
    }
    if (f.id === 'band_area') continue;
    const cat: BomCategory = f.category === 'AV' ? 'AV_LIGHTING' : f.category === 'DECOR' || f.category === 'CEREMONY' || f.category === 'LOUNGE' ? 'DECOR' : 'FURNITURE';
    push({ key: `fx_${fid}`, category: cat, name: f.name, qty: its.length, unit: 'ea', unit3: f.price, note: f.note, itemIds: its.map(i => i.id) });
  }

  // 2 ─ Seating: chairs set at tables + loose chairs in rows; 3% spares (min 2) for late adds and breakage.
  const chairs = new Map<string, { n: number; ids: string[] }>();
  for (const it of items) {
    const f = fixture(it.fixtureId);
    const cid = f.category === 'CHAIR' ? f.id : f.category === 'TABLE' && !f.id.startsWith('highboy') ? (it.chairFixtureId || b.chairFixtureId || 'chair_folding') : null;
    if (!cid) continue;
    const n = f.category === 'CHAIR' ? 1 : seatsAt(it);
    const cur = chairs.get(cid) || { n: 0, ids: [] };
    chairs.set(cid, { n: cur.n + n, ids: [...cur.ids, it.id] });
  }
  for (const [cid, { n, ids }] of chairs) {
    const spares = Math.max(2, Math.ceil(n * 0.03));
    push({ key: `chair_${cid}`, category: 'SEATING', name: fixture(cid).name, qty: n + spares, unit: 'ea', unit3: fixture(cid).price, note: `${n} set + ${spares} spares`, itemIds: ids });
    if (cid === 'chair_banquet' || (cid === 'chair_folding' && ti >= 1)) {
      push({ key: `cover_${cid}`, category: 'LINEN', name: DRESSING.chairCover.name, qty: n + spares, unit: 'ea', unit3: DRESSING.chairCover.price, note: 'Dresses up hotel/folding chairs' });
      if (ti >= 1) push({ key: `sash_${cid}`, category: 'LINEN', name: `${DRESSING.chairSash.name} (${b.accentColor})`, qty: n + spares, unit: 'ea', unit3: DRESSING.chairSash.price });
    }
  }

  // 3 ─ Linens: per guest table, by the size that gives the drop asked for. One spare per size.
  const linens = new Map<string, { qty: number; price: Triple; ids: string[]; drop: number }>();
  for (const it of items) {
    const f = fixture(it.fixtureId);
    if (f.category === 'TABLE') {
      const spec = linenFor(f, it.linen?.drop ?? b.linenDrop, it.linen?.fabric ?? b.linenFabric);
      if (spec.kind === 'NONE') continue;
      const color = it.linen?.color ?? b.linenColor;
      const k = `${spec.label} · ${color}`;
      const cur = linens.get(k) || { qty: 0, price: spec.price, ids: [], drop: spec.dropIn };
      linens.set(k, { ...cur, qty: cur.qty + 1, ids: [...cur.ids, it.id] });
    } else if (SERVICE_LINEN[f.id]) {
      const s = SERVICE_LINEN[f.id];
      const k = `${s.label} · ${b.linenColor}`;
      const cur = linens.get(k) || { qty: 0, price: mul(s.price, fabric(b.linenFabric).multiplier), ids: [], drop: 30 };
      linens.set(k, { ...cur, qty: cur.qty + s.qty, ids: [...cur.ids, it.id] });
    }
  }
  for (const [label, l] of linens) push({ key: `linen_${label}`, category: 'LINEN', name: `Tablecloth ${label}`, qty: l.qty + 1, unit: 'ea', unit3: l.price, note: `${l.qty} + 1 spare · ${l.drop.toFixed(0)}" drop`, itemIds: l.ids });

  // 4 ─ Tabletop and decor per guest/table.
  const guestTables = items.filter(i => fixture(i.fixtureId).category === 'TABLE' && seatsAt(i) > 0 && !fixture(i.fixtureId).id.startsWith('highboy'));
  const seats = guestTables.reduce((n, i) => n + seatsAt(i), 0) + items.filter(i => fixture(i.fixtureId).category === 'CHAIR').length;
  const settings = Math.ceil(Math.max(seats, b.guestCount) * (1 + RATIOS.overage));
  push({ key: 'napkins', category: 'LINEN', name: `${DRESSING.napkin.name} · ${b.accentColor}`, qty: ceilTo(settings, 10), unit: 'ea', unit3: DRESSING.napkin.price, note: `${Math.round(RATIOS.overage * 100)}% overage, rounded to packs of 10` });
  if (b.service === 'PLATED' || b.service === 'FAMILY_STYLE') {
    push({ key: 'place_settings', category: 'TABLETOP', name: DRESSING.placeSetting.name, qty: settings, unit: 'set', unit3: DRESSING.placeSetting.price, note: 'Skip if your caterer includes china & glassware' });
    if (premium) push({ key: 'chargers', category: 'TABLETOP', name: DRESSING.charger.name, qty: settings, unit: 'ea', unit3: DRESSING.charger.price });
  }
  const numbered = items.filter(i => i.tableNumber).length;
  push({ key: 'table_numbers', category: 'TABLETOP', name: DRESSING.tableNumber.name, qty: numbered, unit: 'ea', unit3: DRESSING.tableNumber.price });
  const focal = items.filter(i => ['sweetheart', 'cake_table'].includes(i.fixtureId) || i.label === 'Head table').length;
  push({ key: 'centerpieces', category: 'DECOR', name: `${DRESSING.centerpiece.name} — ${b.theme}`, qty: guestTables.length + focal, unit: 'ea', unit3: DRESSING.centerpiece.price, note: 'Low (<14") or tall (>24") so guests see across', itemIds: guestTables.map(i => i.id) });
  push({ key: 'votives', category: 'DECOR', name: DRESSING.votive.name, qty: guestTables.length + focal, unit: 'set', unit3: DRESSING.votive.price, note: 'Check the venue\'s open-flame rule (enclosed glass usually required)' });
  if (premium || guestTables.some(i => i.fixtureId === 'farm_8' || i.fixtureId === 'king_8')) {
    const runners = guestTables.filter(i => fixture(i.fixtureId).shape === 'RECT').length + (ti >= 2 ? guestTables.length : 0);
    push({ key: 'runners', category: 'LINEN', name: `${DRESSING.runner.name} · ${b.accentColor}`, qty: Math.min(guestTables.length, Math.max(runners, 0)), unit: 'ea', unit3: DRESSING.runner.price });
  }
  if (ti >= 2) push({ key: 'overlays', category: 'LINEN', name: DRESSING.overlay.name, qty: guestTables.length, unit: 'ea', unit3: DRESSING.overlay.price });

  // 5 ─ Labour (event-day staff the layout implies).
  const hours = LABOUR.minHours;
  const servers = b.service === 'NONE' ? 0 : Math.ceil(b.guestCount / (RATIOS.guestsPerServer[b.service] || 30));
  const bars = items.filter(i => fixture(i.fixtureId).category === 'BAR').length;
  const bartenders = bars ? Math.max(bars, Math.ceil(b.guestCount / RATIOS.guestsPerBartender)) : 0;
  const crew = Math.max(2, Math.ceil(items.filter(i => fixture(i.fixtureId).category !== 'CHAIR').length / 25));
  push({ key: 'servers', category: 'LABOR', name: 'Servers', qty: servers * hours, unit: 'staff-hr', unit3: LABOUR.server, note: `${servers} servers × ${hours} hr (${b.service.toLowerCase().replace('_', ' ')}: 1 per ${RATIOS.guestsPerServer[b.service]})` });
  push({ key: 'bartenders', category: 'LABOR', name: 'Bartenders', qty: bartenders * hours, unit: 'staff-hr', unit3: LABOUR.bartender, note: `${bartenders} bartenders × ${hours} hr (1 per ${RATIOS.guestsPerBartender} guests)` });
  push({ key: 'crew', category: 'LABOR', name: 'Setup / strike crew', qty: crew * 4, unit: 'staff-hr', unit3: LABOUR.setupCrew, note: `${crew} crew × 2 hr set + 2 hr strike` });

  // 6 ─ Rental fees.
  const rentalSub = lines.filter(l => l.category !== 'LABOR').reduce((t, l) => add3(t, l.total3), [0, 0, 0] as Triple);
  push({ key: 'delivery', category: 'FEES', name: 'Rental delivery & pickup', qty: 1, unit: 'trip', unit3: RENTAL_FEES.deliveryPickup });
  lines.push({ key: 'setup_fee', category: 'FEES', name: 'Rental setup & breakdown labour', qty: 1, unit: 'lot', unit3: mul(rentalSub, RENTAL_FEES.setupBreakdownShare), total3: mul(rentalSub, RENTAL_FEES.setupBreakdownShare), note: `${RENTAL_FEES.setupBreakdownShare * 100}% of rentals` });
  lines.push({ key: 'damage_waiver', category: 'FEES', name: 'Damage waiver', qty: 1, unit: 'lot', unit3: mul(rentalSub, RENTAL_FEES.damageWaiverShare), total3: mul(rentalSub, RENTAL_FEES.damageWaiverShare), note: `${RENTAL_FEES.damageWaiverShare * 100}% of rentals (typical, often optional)` });

  const subtotal3 = lines.reduce((t, l) => add3(t, l.total3), [0, 0, 0] as Triple);
  const taxable = lines.filter(l => l.category !== 'LABOR').reduce((t, l) => add3(t, l.total3), [0, 0, 0] as Triple);
  const tax3 = mul(taxable, region.salesTax);
  const contingency3 = mul(add3(subtotal3, tax3), 0.1);
  const total3 = add3(add3(subtotal3, tax3), contingency3);
  const total = r2(total3[ti] * (tier === 'LUXURY' ? LUXURY_UPLIFT : 1));
  return { lines, subtotal3, tax3, contingency3, total3, tierIndex: ti, total, perGuest: r2(total / Math.max(1, b.guestCount)), region, asOf: PRICES_ASOF };
}

// ── Budget fit ────────────────────────────────────────────────────────────────────────────────────────────────

export interface Swap { id: string; title: string; detail: string; saves: number; apply: (p: FloorPlan) => FloorPlan }

/** Ranked savings when over budget, each with its real dollar effect (re-priced from the changed plan). */
export function budgetSwaps(plan: FloorPlan): Swap[] {
  const base = buildBom(plan).total;
  const cands: Omit<Swap, 'saves'>[] = [
    { id: 'chairs_folding', title: 'Padded folding chairs instead of ' + fixture(plan.brief.chairFixtureId || 'chair_folding').name.toLowerCase(), detail: 'Biggest per-guest rental line after linens.', apply: p => ({ ...p, brief: { ...p.brief, chairFixtureId: 'chair_padded' }, items: p.items.map(i => (i.chairFixtureId ? { ...i, chairFixtureId: 'chair_padded' } : i)) }) },
    { id: 'fabric_poly', title: 'Polyester linens', detail: `Instead of ${fabric(plan.brief.linenFabric).name.toLowerCase()}; keep the upgrade fabric for sweetheart/cake tables.`, apply: p => ({ ...p, brief: { ...p.brief, linenFabric: 'POLYESTER' } }) },
    { id: 'drop_half', title: 'Half-length linens', detail: 'Smaller cloths; pair with chair covers to hide table legs.', apply: p => ({ ...p, brief: { ...p.brief, linenDrop: 'HALF' } }) },
    { id: 'tier_down', title: 'Step décor down one tier', detail: 'Simpler centerpieces, no chargers or overlays.', apply: p => ({ ...p, brief: { ...p.brief, budgetTier: p.brief.budgetTier === 'LUXURY' ? 'PREMIUM' : p.brief.budgetTier === 'PREMIUM' ? 'STANDARD' : 'ECONOMY' } }) },
    { id: 'tables_10', title: 'Seat 10 at 60" rounds', detail: 'Fewer tables → fewer linens, centerpieces and numbers. Comfortable for buffet, tight for plated.', apply: p => {
      let left = p.brief.guestCount;
      const tables = p.items.filter(i => i.fixtureId === 'round_60' && i.tableNumber).sort((a, b) => (a.tableNumber! - b.tableNumber!));
      const keep = new Set<string>();
      for (const t of tables) { if (left <= 0) break; keep.add(t.id); left -= 10; }
      return { ...p, items: p.items.filter(i => !(i.fixtureId === 'round_60' && i.tableNumber) || keep.has(i.id)).map(i => (keep.has(i.id) ? { ...i, seats: 10 } : i)) };
    } },
    { id: 'no_photo_booth', title: 'Drop the photo booth', detail: 'Or swap for a DIY backdrop + ring light (~$150).', apply: p => ({ ...p, items: p.items.filter(i => i.fixtureId !== 'photo_booth'), brief: { ...p.brief, features: { ...p.brief.features, photoBooth: false } } }) },
    { id: 'uplights_half', title: 'Half the uplights', detail: 'Light the focal wall and corners only.', apply: p => { let k = 0; return { ...p, items: p.items.filter(i => i.fixtureId !== 'uplight' || k++ % 2 === 0) }; } },
  ];
  return cands.map(c => ({ ...c, saves: r2(base - buildBom(c.apply(plan)).total) })).filter(s => s.saves > 1).sort((a, b) => b.saves - a.saves);
}

/** Where the rentals/décor this tool prices sit inside a typical whole-event budget. */
export function budgetContext(plan: FloorPlan) {
  const total = buildBom(plan).total;
  const B = plan.brief.budgetUsd;
  const benchmark = B ? B * (BUDGET_SPLIT.rentalsDecor.share + BUDGET_SPLIT.florals.share) : 0;
  return {
    total, target: B, benchmark,
    split: Object.entries(BUDGET_SPLIT).map(([k, v]) => ({ key: k, share: v.share, usd: B ? Math.round(B * v.share) : 0, note: v.note })),
    status: !B ? 'NO_TARGET' as const : total <= benchmark ? 'ON_TRACK' as const : total <= benchmark * 1.15 ? 'TIGHT' as const : 'OVER' as const,
  };
}

/** CSV a rental company can quote against (estimates labelled as such). */
export function bomCsv(plan: FloorPlan, bom = buildBom(plan)): string {
  const esc = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['Category', 'Item', 'Qty', 'Unit', 'Est. unit (economy)', 'Est. unit (standard)', 'Est. unit (premium)', 'Est. total (selected tier)', 'Notes']];
  for (const l of bom.lines) rows.push([l.category, l.name, String(l.qty), l.unit, ...l.unit3.map(String), String(l.total3[bom.tierIndex]), l.note || '']);
  rows.push(['', 'Sales tax (est.)', '', '', '', '', '', String(bom.tax3[bom.tierIndex]), `${(bom.region.salesTax * 100).toFixed(2)}% ${bom.region.label}`]);
  rows.push(['', 'Contingency', '', '', '', '', '', String(bom.contingency3[bom.tierIndex]), '10%']);
  rows.push(['', 'TOTAL (est.)', '', '', '', '', '', String(bom.total), `Planning estimate, prices as of ${bom.asOf}; not a quote`]);
  return `${plan.brief.title} — materials list\n` + rows.map(r => r.map(esc).join(',')).join('\n');
}

export { FIXTURES, ROUND_CLOTHS, RECT_CLOTHS };
