/**
 * Fixture library — tables, chairs, staging, bars, lounge, decor — with real footprints and rental price ranges.
 *
 * Footprints are the furniture's own size in ft. `clearance` is the chair/service zone a planner keeps around it
 * (a round with chairs needs ~2 ft beyond the top for the chair plus ~1.5 ft to push back). Prices are per-unit
 * per-event US national rental ranges [economy, standard, premium] in USD as of PRICES_ASOF, gathered from
 * published 2025-2026 rental-house price lists; edit per market. They are estimates, not quotes.
 */

export const PRICES_ASOF = '2026-11';

export type FixtureCategory =
  | 'TABLE' | 'CHAIR' | 'STAGE' | 'DANCE' | 'BAR' | 'SERVICE' | 'LOUNGE' | 'AV' | 'DECOR' | 'CEREMONY' | 'UTILITY';

export type FixtureShape = 'ROUND' | 'RECT' | 'SERPENTINE';

export interface Fixture {
  id: string;
  name: string;
  category: FixtureCategory;
  shape: FixtureShape;
  /** Width (x) and depth (y) in ft. Rounds: w = d = diameter. */
  w: number;
  d: number;
  /** Height in ft for the 3D view. */
  h: number;
  /** Comfortable seats / max seats for tables. */
  seats?: number;
  maxSeats?: number;
  /** Extra ring (ft) on every side for chairs + push-back (tables) or service (bars/buffets). */
  clearance: number;
  /** Per-unit rental [economy, standard, premium] USD. */
  price: [number, number, number];
  /** Scalable footprints (stage decks, dance floor) are priced per sq ft instead. */
  pricePerSqFt?: [number, number, number];
  /** Tables: linen sizing input (diameter, or width × length of the top). */
  top?: { kind: 'ROUND'; diameter: number; heightIn: number } | { kind: 'RECT'; widthIn: number; lengthIn: number; heightIn: number };
  /** 3D/2D tint when no linen is set. */
  color: string;
  note?: string;
}

const T = (f: Omit<Fixture, 'category'>): Fixture => ({ category: 'TABLE', ...f });

export const FIXTURES: Fixture[] = [
  // ── Rounds (30" high). Seating per industry charts: 48"=6, 60"=8 (10 tight), 66"=10, 72"=10 (12 tight). ──
  T({ id: 'round_36', name: '36" Round', shape: 'ROUND', w: 3, d: 3, h: 2.5, seats: 4, maxSeats: 4, clearance: 3.5, price: [8, 12, 18], top: { kind: 'ROUND', diameter: 36, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'round_48', name: '48" Round', shape: 'ROUND', w: 4, d: 4, h: 2.5, seats: 6, maxSeats: 6, clearance: 3.5, price: [9, 13, 20], top: { kind: 'ROUND', diameter: 48, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'round_60', name: '60" Round', shape: 'ROUND', w: 5, d: 5, h: 2.5, seats: 8, maxSeats: 10, clearance: 3.5, price: [10, 14, 22], top: { kind: 'ROUND', diameter: 60, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'round_66', name: '66" Round', shape: 'ROUND', w: 5.5, d: 5.5, h: 2.5, seats: 10, maxSeats: 10, clearance: 3.5, price: [12, 16, 24], top: { kind: 'ROUND', diameter: 66, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'round_72', name: '72" Round', shape: 'ROUND', w: 6, d: 6, h: 2.5, seats: 10, maxSeats: 12, clearance: 3.5, price: [12, 17, 26], top: { kind: 'ROUND', diameter: 72, heightIn: 30 }, color: '#8a7357' }),
  // ── Rectangles / banquet ──
  T({ id: 'banquet_6', name: '6\' Banquet (30")', shape: 'RECT', w: 6, d: 2.5, h: 2.5, seats: 6, maxSeats: 8, clearance: 3, price: [8, 11, 16], top: { kind: 'RECT', widthIn: 30, lengthIn: 72, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'banquet_8', name: '8\' Banquet (30")', shape: 'RECT', w: 8, d: 2.5, h: 2.5, seats: 8, maxSeats: 10, clearance: 3, price: [9, 12, 18], top: { kind: 'RECT', widthIn: 30, lengthIn: 96, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'classroom_6', name: '6\' Classroom (18")', shape: 'RECT', w: 6, d: 1.5, h: 2.5, seats: 3, maxSeats: 3, clearance: 2.5, price: [8, 11, 15], top: { kind: 'RECT', widthIn: 18, lengthIn: 72, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'classroom_8', name: '8\' Classroom (18")', shape: 'RECT', w: 8, d: 1.5, h: 2.5, seats: 4, maxSeats: 4, clearance: 2.5, price: [9, 12, 16], top: { kind: 'RECT', widthIn: 18, lengthIn: 96, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'farm_8', name: '8\' Farm Table (40")', shape: 'RECT', w: 8, d: 3.33, h: 2.5, seats: 8, maxSeats: 10, clearance: 3, price: [65, 95, 150], top: { kind: 'RECT', widthIn: 40, lengthIn: 96, heightIn: 30 }, color: '#6b4f33', note: 'Usually left bare (no linen); runner only.' }),
  T({ id: 'king_8', name: '8\' King Table (48")', shape: 'RECT', w: 8, d: 4, h: 2.5, seats: 8, maxSeats: 10, clearance: 3, price: [28, 45, 80], top: { kind: 'RECT', widthIn: 48, lengthIn: 96, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'square_60', name: '60" Square', shape: 'RECT', w: 5, d: 5, h: 2.5, seats: 8, maxSeats: 8, clearance: 3.5, price: [18, 26, 45], top: { kind: 'RECT', widthIn: 60, lengthIn: 60, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'serpentine', name: 'Serpentine (quarter)', shape: 'SERPENTINE', w: 7, d: 4, h: 2.5, seats: 5, maxSeats: 6, clearance: 3, price: [22, 30, 45], color: '#8a7357' }),
  T({ id: 'sweetheart', name: 'Sweetheart Table (4\')', shape: 'RECT', w: 4, d: 2.5, h: 2.5, seats: 2, maxSeats: 2, clearance: 3, price: [15, 25, 60], top: { kind: 'RECT', widthIn: 30, lengthIn: 48, heightIn: 30 }, color: '#8a7357' }),
  T({ id: 'highboy_30', name: '30" Highboy (cocktail)', shape: 'ROUND', w: 2.5, d: 2.5, h: 3.5, seats: 4, maxSeats: 4, clearance: 2.5, price: [10, 14, 22], top: { kind: 'ROUND', diameter: 30, heightIn: 42 }, color: '#8a7357', note: '42" bar height; spandex or tied linen.' }),
  T({ id: 'lowboy_30', name: '30" Lowboy (café)', shape: 'ROUND', w: 2.5, d: 2.5, h: 2.5, seats: 2, maxSeats: 4, clearance: 3, price: [9, 12, 18], top: { kind: 'ROUND', diameter: 30, heightIn: 30 }, color: '#8a7357' }),

  // ── Chairs (footprints include the seat; table clearance covers push-back) ──
  { id: 'chair_folding', name: 'White folding chair', category: 'CHAIR', shape: 'RECT', w: 1.5, d: 1.5, h: 2.8, clearance: 0, price: [1.75, 2.75, 4], color: '#f2f2f2' },
  { id: 'chair_padded', name: 'Padded folding chair', category: 'CHAIR', shape: 'RECT', w: 1.5, d: 1.5, h: 2.8, clearance: 0, price: [2.5, 3.5, 5], color: '#2b2b2b' },
  { id: 'chair_banquet', name: 'Hotel banquet stack chair', category: 'CHAIR', shape: 'RECT', w: 1.5, d: 1.6, h: 3, clearance: 0, price: [2, 3, 4.5], color: '#4a3b5c', note: 'Usually provided by hotels; budget chair covers.' },
  { id: 'chair_chiavari', name: 'Chiavari chair (with cushion)', category: 'CHAIR', shape: 'RECT', w: 1.33, d: 1.5, h: 3, clearance: 0, price: [5, 8, 12], color: '#c9a227' },
  { id: 'chair_crossback', name: 'Cross-back (X-back) chair', category: 'CHAIR', shape: 'RECT', w: 1.5, d: 1.6, h: 3, clearance: 0, price: [6, 9, 14], color: '#6b4f33' },
  { id: 'chair_ghost', name: 'Ghost (clear acrylic) chair', category: 'CHAIR', shape: 'RECT', w: 1.5, d: 1.6, h: 3, clearance: 0, price: [7, 11, 16], color: '#dfe7ef' },
  { id: 'chair_wishbone', name: 'Wishbone chair', category: 'CHAIR', shape: 'RECT', w: 1.6, d: 1.7, h: 2.6, clearance: 0, price: [10, 14, 20], color: '#a07850' },
  { id: 'barstool', name: 'Bar stool', category: 'CHAIR', shape: 'ROUND', w: 1.4, d: 1.4, h: 2.5, clearance: 0, price: [8, 12, 18], color: '#333333' },

  // ── Staging and dance (priced per sq ft; footprint is scalable) ──
  { id: 'stage_deck', name: 'Stage (4×8 deck sections)', category: 'STAGE', shape: 'RECT', w: 16, d: 12, h: 2, clearance: 3, price: [0, 0, 0], pricePerSqFt: [2, 3, 5], color: '#1f1f2a', note: 'Includes skirting, steps, ADA ramp on request. 4×8 decks: 32 sq ft each.' },
  { id: 'dance_floor', name: 'Dance floor (3×3 panels)', category: 'DANCE', shape: 'RECT', w: 18, d: 18, h: 0.1, clearance: 2, price: [0, 0, 0], pricePerSqFt: [2, 3.25, 6], color: '#e8e2d5', note: 'Parquet/white/black; LED and vinyl wraps price higher. Trim edges included.' },
  { id: 'riser', name: 'Riser (head table)', category: 'STAGE', shape: 'RECT', w: 24, d: 6, h: 1, clearance: 2, price: [0, 0, 0], pricePerSqFt: [2, 3, 5], color: '#1f1f2a' },

  // ── Bars / service ──
  { id: 'bar_6', name: '6\' Portable bar', category: 'BAR', shape: 'RECT', w: 6, d: 2.5, h: 3.5, clearance: 5, price: [125, 200, 450], color: '#3b2a1f', note: 'Clearance: 3-4 ft bartender well behind, ~5 ft queue in front.' },
  { id: 'bar_8', name: '8\' Portable bar', category: 'BAR', shape: 'RECT', w: 8, d: 2.5, h: 3.5, clearance: 5, price: [150, 260, 550], color: '#3b2a1f' },
  { id: 'buffet_line', name: 'Buffet line (2× 8\' tables)', category: 'SERVICE', shape: 'RECT', w: 16, d: 2.5, h: 2.5, clearance: 5, price: [30, 45, 70], color: '#8a7357', note: 'Double-sided buffet serves ~100-120 guests per line in ~20 min.' },
  { id: 'station', name: 'Food station (6\')', category: 'SERVICE', shape: 'RECT', w: 6, d: 2.5, h: 2.5, clearance: 5, price: [15, 25, 45], color: '#8a7357' },
  { id: 'cake_table', name: 'Cake table (48" round)', category: 'SERVICE', shape: 'ROUND', w: 4, d: 4, h: 2.5, clearance: 3, price: [12, 20, 60], color: '#8a7357' },
  { id: 'gift_table', name: 'Gift / card table (6\')', category: 'SERVICE', shape: 'RECT', w: 6, d: 2.5, h: 2.5, clearance: 3, price: [10, 14, 20], color: '#8a7357' },
  { id: 'registration', name: 'Registration / escort-card table (8\')', category: 'SERVICE', shape: 'RECT', w: 8, d: 2.5, h: 2.5, clearance: 4, price: [10, 14, 20], color: '#8a7357' },
  { id: 'coffee_station', name: 'Coffee / beverage station', category: 'SERVICE', shape: 'RECT', w: 6, d: 2.5, h: 2.5, clearance: 4, price: [15, 25, 40], color: '#8a7357' },

  // ── Lounge ──
  { id: 'sofa', name: 'Lounge sofa', category: 'LOUNGE', shape: 'RECT', w: 7, d: 3, h: 2.8, clearance: 2, price: [120, 200, 400], color: '#d8cfc4' },
  { id: 'armchair', name: 'Lounge armchair', category: 'LOUNGE', shape: 'RECT', w: 3, d: 3, h: 2.8, clearance: 1.5, price: [60, 95, 180], color: '#d8cfc4' },
  { id: 'coffee_table', name: 'Coffee table', category: 'LOUNGE', shape: 'RECT', w: 4, d: 2, h: 1.5, clearance: 1, price: [35, 55, 110], color: '#6b4f33' },
  { id: 'ottoman', name: 'Ottoman / pouf', category: 'LOUNGE', shape: 'ROUND', w: 2, d: 2, h: 1.5, clearance: 1, price: [25, 40, 75], color: '#d8cfc4' },

  // ── AV / entertainment ──
  { id: 'dj_booth', name: 'DJ booth', category: 'AV', shape: 'RECT', w: 6, d: 2.5, h: 3.5, clearance: 4, price: [75, 150, 400], color: '#111111', note: 'Needs a dedicated 20A circuit within 25 ft.' },
  { id: 'band_area', name: 'Band area', category: 'AV', shape: 'RECT', w: 20, d: 12, h: 0.1, clearance: 3, price: [0, 0, 0], color: '#151520', note: 'Typical 5-8 piece band footprint; ~20 sq ft per musician plus drums.' },
  { id: 'screen', name: 'Projection screen + projector', category: 'AV', shape: 'RECT', w: 10, d: 1.5, h: 9, clearance: 6, price: [250, 450, 900], color: '#dddddd', note: 'First row ≥ 2× screen height away; last row ≤ 6-8× screen height.' },
  { id: 'podium', name: 'Podium / lectern + mic', category: 'AV', shape: 'RECT', w: 2, d: 2, h: 4, clearance: 2, price: [50, 85, 175], color: '#3b2a1f' },
  { id: 'photo_booth', name: 'Photo booth (10×10 zone)', category: 'AV', shape: 'RECT', w: 10, d: 10, h: 8, clearance: 2, price: [450, 750, 1500], color: '#252535', note: 'Open-air booth incl. attendant, ~4 hrs.' },
  { id: 'uplight', name: 'LED uplight', category: 'AV', shape: 'ROUND', w: 0.8, d: 0.8, h: 0.6, clearance: 0, price: [15, 25, 45], color: '#a855f7', note: 'One every 6-10 ft of wall for even wash.' },

  // ── Decor / ceremony ──
  { id: 'arch', name: 'Ceremony arch / backdrop', category: 'CEREMONY', shape: 'RECT', w: 8, d: 2, h: 8, clearance: 4, price: [75, 175, 600], color: '#e0d6c0' },
  { id: 'aisle_runner', name: 'Aisle runner (50 ft)', category: 'CEREMONY', shape: 'RECT', w: 3, d: 50, h: 0.02, clearance: 0, price: [40, 75, 250], color: '#f7f3ea' },
  { id: 'pipe_drape', name: 'Pipe & drape (10 ft section)', category: 'DECOR', shape: 'RECT', w: 10, d: 0.5, h: 10, clearance: 0, price: [25, 45, 90], color: '#f4efe6', note: 'Priced per 10 linear ft, 8-16 ft high.' },
  { id: 'plant', name: 'Potted greenery', category: 'DECOR', shape: 'ROUND', w: 2, d: 2, h: 5, clearance: 0.5, price: [25, 45, 120], color: '#3f7d4e' },
  { id: 'column_floral', name: 'Floral pedestal', category: 'DECOR', shape: 'ROUND', w: 1.5, d: 1.5, h: 4, clearance: 0.5, price: [45, 90, 250], color: '#e7c6cf' },

  // ── Utility ──
  { id: 'coat_check', name: 'Coat check rack', category: 'UTILITY', shape: 'RECT', w: 6, d: 2, h: 6, clearance: 3, price: [40, 60, 100], color: '#555555' },
  { id: 'trash_station', name: 'Waste / recycling station', category: 'UTILITY', shape: 'RECT', w: 3, d: 1.5, h: 3, clearance: 1, price: [10, 20, 35], color: '#555555' },
];

const BY_ID = new Map(FIXTURES.map(f => [f.id, f]));

export function fixture(id: string): Fixture {
  const f = BY_ID.get(id);
  if (!f) throw new Error(`Unknown fixture: ${id}`);
  return f;
}
export const hasFixture = (id: string) => BY_ID.has(id);
export const fixturesIn = (cat: FixtureCategory) => FIXTURES.filter(f => f.category === cat);

/** Free-text → fixture id ("72 inch rounds", "chiavari", "farm tables"). Used by the agent's local parser. */
export function matchFixture(text: string): Fixture | null {
  const t = text.toLowerCase();
  const inch = t.match(/(\d{2})\s*(?:"|in(?:ch)?|”)/);
  if (inch && /round|table/.test(t)) {
    const f = BY_ID.get(`round_${inch[1]}`); if (f) return f;
  }
  const table: [RegExp, string][] = [
    [/high\s*-?boy|cocktail table|highboy|high top/, 'highboy_30'], [/low\s*-?boy|caf[eé]/, 'lowboy_30'],
    [/farm/, 'farm_8'], [/king/, 'king_8'], [/serpentine/, 'serpentine'], [/sweetheart/, 'sweetheart'],
    [/classroom/, 'classroom_8'], [/(?:8|eight)\s*(?:'|ft|foot).*banquet|banquet/, 'banquet_8'], [/square/, 'square_60'],
    [/chiavari/, 'chair_chiavari'], [/cross\s*-?back|x-?back/, 'chair_crossback'], [/ghost|acrylic/, 'chair_ghost'],
    [/wishbone/, 'chair_wishbone'], [/padded/, 'chair_padded'], [/folding/, 'chair_folding'], [/stool/, 'barstool'],
    [/dance\s*floor/, 'dance_floor'], [/stage/, 'stage_deck'], [/riser/, 'riser'], [/bar\b|bars\b/, 'bar_8'],
    [/buffet/, 'buffet_line'], [/station/, 'station'], [/cake/, 'cake_table'], [/gift|card table/, 'gift_table'],
    [/registration|check-?in|escort/, 'registration'], [/coffee station|beverage/, 'coffee_station'],
    [/sofa|couch|lounge/, 'sofa'], [/armchair/, 'armchair'], [/ottoman|pouf/, 'ottoman'], [/dj/, 'dj_booth'],
    [/band/, 'band_area'], [/screen|projector/, 'screen'], [/podium|lectern/, 'podium'], [/photo\s*booth/, 'photo_booth'],
    [/uplight/, 'uplight'], [/arch|backdrop/, 'arch'], [/aisle runner/, 'aisle_runner'], [/drape/, 'pipe_drape'],
    [/plant|greenery/, 'plant'], [/pedestal|floral column/, 'column_floral'], [/coat/, 'coat_check'],
  ];
  for (const [re, id] of table) if (re.test(t)) return BY_ID.get(id)!;
  if (/round/.test(t)) return BY_ID.get('round_60')!;
  return null;
}
