/**
 * Event-planning knowledge base: the rules of thumb professional planners, venue managers and fire marshals use,
 * as data the layout engine, the checker, the agent and the budget all read from one place.
 *
 * Sources are industry conventions (hotel/convention-center catering kits, rental-house seating charts, MPI/ILEA
 * training material) and life-safety code basics (NFPA 101 Life Safety Code / IBC occupant-load factors and exit
 * counts, ADA 2010 Standards for accessible routes). Code values are the model-code defaults; the local fire
 * marshal's posted occupancy and permit always win — the checker says so instead of claiming compliance.
 */
import type { EventStyle, EventType, ServiceStyle, BudgetTier, RegionKey } from './model';

// ── Space per guest (sq ft of usable floor, before stage/dance/bars) ─────────────────────────────────────────
export const SQFT_PER_GUEST: Record<EventStyle, { min: number; ideal: number; note: string }> = {
  BANQUET: { min: 10, ideal: 12.5, note: '60" rounds of 8-10 with service aisles; 72" rounds need ~13.' },
  BANQUET_LONG: { min: 9, ideal: 11, note: 'King/farm table rows; efficient but rows need 5-6 ft between table edges.' },
  CABARET: { min: 14, ideal: 16, note: 'Rounds seated only on the side facing the stage (~2/3 of seats).' },
  THEATER: { min: 6, ideal: 8, note: 'Chairs in rows, 36" row-to-row (back to back).' },
  CEREMONY: { min: 7, ideal: 9, note: 'Theater rows plus a 5-6 ft centre aisle.' },
  CLASSROOM: { min: 15, ideal: 18, note: '18" classroom tables, 2-3 seats per 6 ft, 3.5 ft between rows.' },
  CONFERENCE_U: { min: 25, ideal: 30, note: 'Seats on the outside of the U only.' },
  BOARDROOM: { min: 22, ideal: 25, note: 'One block of tables; best under ~30 people.' },
  HOLLOW_SQUARE: { min: 28, ideal: 32, note: 'Seats on the outside only; open centre.' },
  COCKTAIL: { min: 8, ideal: 10, note: 'Standing reception; 9-10 sq ft is comfortable mingling, 6 is packed.' },
  RECEPTION: { min: 12, ideal: 14, note: 'Seated dinner + mingling space.' },
};

// ── Life safety: occupant-load factors (NFPA 101 Table 7.3.1.2 / IBC 1004.5, net sq ft per person) ───────────
export const OCCUPANT_LOAD_FACTOR = {
  CONCENTRATED_CHAIRS: 7,     // assembly, chairs only (not fixed) — theater/ceremony
  STANDING: 5,                // assembly, standing space
  UNCONCENTRATED_TABLES: 15,  // assembly, tables and chairs — banquets, classroom
};

export function occupantLoadFactor(style: EventStyle): number {
  if (style === 'THEATER' || style === 'CEREMONY') return OCCUPANT_LOAD_FACTOR.CONCENTRATED_CHAIRS;
  if (style === 'COCKTAIL') return OCCUPANT_LOAD_FACTOR.STANDING;
  return OCCUPANT_LOAD_FACTOR.UNCONCENTRATED_TABLES;
}

/** Minimum number of exits by occupant load (NFPA 101 7.4.1.2 / IBC 1006.3.2). */
export function requiredExits(occupants: number): number {
  if (occupants > 1000) return 4;
  if (occupants > 500) return 3;
  if (occupants > 49) return 2;
  return 1;
}

/** Egress width: 0.2 in per occupant for level egress components (doors), minimum 32" clear per door leaf. */
export const EGRESS_IN_PER_OCCUPANT = 0.2;

// ── Clearances (ft) ────────────────────────────────────────────────────────────────────────────────────────────
export const CLEAR = {
  ADA_ROUTE: 3,            // 36" continuous accessible route (ADA 403.5.1); 5 ft turning circle at ends
  ADA_TURN: 5,
  MAIN_AISLE: 5,           // primary aisles for servers with trays / guests two-abreast
  SERVICE_AISLE: 4,        // between table zones for servers
  ROW_SPACING: 3,          // theater rows back to back (seat front to seat front = 36")
  CEREMONY_AISLE: 5.5,
  DOOR_ZONE: 4,            // keep clear in front of every door / exit (44" exit access + swing)
  WALL_TO_TABLE_EDGE: 3,   // chair + push back against a wall
  STAGE_TO_FIRST_TABLE: 6, // sightline / speaker splash
  SCREEN_FIRST_ROW_X_HEIGHT: 2,
  SCREEN_LAST_ROW_X_HEIGHT: 8,
  BAR_QUEUE: 5,
  BUFFET_QUEUE: 5,
};

// ── Service and amenity ratios ────────────────────────────────────────────────────────────────────────────────
export const RATIOS = {
  /** One bar station per this many guests (full bar; beer/wine only can stretch to ~150). */
  guestsPerBar: 100,
  guestsPerBartender: 60,
  /** Double-sided buffet line serves about this many guests in ~20 minutes. */
  guestsPerBuffetLine: 110,
  guestsPerStation: 75,
  /** Servers by service style (guests per server). */
  guestsPerServer: { PLATED: 12, FAMILY_STYLE: 14, BUFFET: 25, STATIONS: 30, HEAVY_APPS: 35, NONE: 0 } as Record<ServiceStyle, number>,
  /** Share of guests on the dance floor at peak, and sq ft per dancer. */
  dancingShare: { WEDDING: 0.45, QUINCEANERA: 0.5, MITZVAH: 0.5, GALA: 0.3, HOLIDAY_PARTY: 0.35, BIRTHDAY: 0.35 } as Partial<Record<EventType, number>>,
  sqftPerDancer: 4.5,
  /** Highboys for cocktail hours: one per 8-10 guests; soft seating for ~25-30% of guests. */
  guestsPerHighboy: 9,
  cocktailSeatedShare: 0.3,
  /** Uplights every N ft of wall perimeter for an even wash. */
  uplightSpacingFt: 8,
  /** Extra place settings / napkins for breakage and vendors. */
  overage: 0.05,
};

export function stageSize(guests: number, band: boolean): { w: number; d: number; h: number } {
  // Rule: 1.5-2 ft of stage height per 100 guests of depth, capped; band stages need ~20 sq ft per musician.
  if (band) return { w: 24, d: 16, h: guests > 300 ? 3 : 2 };
  if (guests <= 100) return { w: 12, d: 8, h: 1 };
  if (guests <= 300) return { w: 16, d: 12, h: 2 };
  return { w: 24, d: 12, h: 3 };
}

export function danceFloorSize(guests: number, type: EventType): { side: number; sqft: number } {
  const share = RATIOS.dancingShare[type] ?? 0.3;
  const sqft = Math.max(144, guests * share * RATIOS.sqftPerDancer);
  // Panels are 3×3 ft; round the side up to a multiple of 3.
  const side = Math.ceil(Math.sqrt(sqft) / 3) * 3;
  return { side, sqft: side * side };
}

// ── Style guide per event type: what pros include by default ──────────────────────────────────────────────────
export interface EventTypeGuide {
  label: string;
  defaultStyle: EventStyle;
  defaultService: ServiceStyle;
  musts: string[];
  layoutTips: string[];
  timelineWeeks: { weeksOut: number; task: string }[];
}

export const EVENT_GUIDES: Record<EventType, EventTypeGuide> = {
  WEDDING: {
    label: 'Wedding reception', defaultStyle: 'RECEPTION', defaultService: 'PLATED',
    musts: ['Sweetheart or head table on the focal wall', 'Dance floor in front of the couple', 'DJ/band beside the dance floor, facing it', 'Cake table visible but out of traffic', 'Escort card / seating chart at the entrance', 'Gift & card table near the entrance, staffed or secured'],
    layoutTips: ['Seat family tables closest to the couple, elders away from speakers.', 'Keep the bar opposite the dance floor so the line never blocks the floor.', 'Leave a clear 5-6 ft path from the kitchen door to every table for plated service.', 'Photographer needs a clear line from the dance floor edge to the couple.'],
    timelineWeeks: [{ weeksOut: 52, task: 'Book venue, set guest count & budget' }, { weeksOut: 40, task: 'Book caterer, photographer, band/DJ' }, { weeksOut: 26, task: 'Rentals hold: tables, chairs, linens, dance floor' }, { weeksOut: 8, task: 'Final floor plan to venue & caterer' }, { weeksOut: 2, task: 'Final count; lock seating chart & rental quantities' }, { weeksOut: 0, task: 'Load-in per diagram; walk egress with venue manager' }],
  },
  GALA: {
    label: 'Gala / fundraiser', defaultStyle: 'BANQUET', defaultService: 'PLATED',
    musts: ['Stage with podium and screens for the program', 'Sponsor/VIP tables front-centre', 'Registration and check-in with paddle pickup', 'Auction / silent-auction display tables along a wall', 'Step-and-repeat for photos at the entrance'],
    layoutTips: ['Give every seat a sightline to the stage — rotate rounds so no back faces the podium.', 'Silent auction in the cocktail space, closing before dinner seating.', 'Keep a 6 ft clear runway from stage stairs to the AV/tech table.'],
    timelineWeeks: [{ weeksOut: 36, task: 'Venue + date; sponsorship deck' }, { weeksOut: 20, task: 'AV, staging, entertainment, catering' }, { weeksOut: 6, task: 'Seating by sponsor tier; floor plan approved' }, { weeksOut: 1, task: 'Run-of-show rehearsal; final rentals' }],
  },
  CORPORATE: {
    label: 'Corporate event', defaultStyle: 'CABARET', defaultService: 'BUFFET',
    musts: ['Stage or presentation wall with screens', 'Registration with badge pickup', 'Coffee / beverage stations', 'Power drops for presenters'],
    layoutTips: ['Cabaret seating keeps people facing forward for content and still lets them eat.', 'Keep screens at least 2× their height from the first row.', 'Breakout zones away from the main room door to limit noise.'],
    timelineWeeks: [{ weeksOut: 16, task: 'Venue, AV, catering' }, { weeksOut: 4, task: 'Agenda & floor plan' }, { weeksOut: 1, task: 'Final headcount' }],
  },
  CONFERENCE: {
    label: 'Conference / seminar', defaultStyle: 'CLASSROOM', defaultService: 'BUFFET',
    musts: ['Registration desk', 'Stage + podium + 2 screens for rooms over 150', 'Coffee stations (1 per 100)', 'Sponsor / exhibitor tables'],
    layoutTips: ['Classroom for note-taking sessions, theater for keynotes.', 'Centre aisle + side aisles; nobody more than 7 seats from an aisle (14 if aisles both sides).'],
    timelineWeeks: [{ weeksOut: 24, task: 'Venue + room block' }, { weeksOut: 8, task: 'Session rooms & floor plans' }, { weeksOut: 1, task: 'Signage & final counts' }],
  },
  BIRTHDAY: { label: 'Birthday / milestone', defaultStyle: 'RECEPTION', defaultService: 'BUFFET', musts: ['Cake table as a focal moment', 'Gift table', 'Dance floor or activity zone', 'Photo moment / backdrop'], layoutTips: ['Mix highboys and rounds so people can mingle.', 'Put the photo backdrop where the light is best — away from windows at night.'], timelineWeeks: [{ weeksOut: 8, task: 'Venue + theme' }, { weeksOut: 3, task: 'Rentals & decor' }] },
  QUINCEANERA: { label: 'Quinceañera', defaultStyle: 'RECEPTION', defaultService: 'BUFFET', musts: ['Head table for the quinceañera and court', 'Large dance floor (waltz + surprise dance)', 'Cake table', 'Throne / photo moment'], layoutTips: ['Dance floor sized for the court choreography plus guests — go bigger than a wedding.', 'Family tables closest to the head table.'], timelineWeeks: [{ weeksOut: 40, task: 'Venue, church, court' }, { weeksOut: 12, task: 'Choreography, rentals' }] },
  MITZVAH: { label: 'Bar / Bat Mitzvah', defaultStyle: 'RECEPTION', defaultService: 'PLATED', musts: ['Large dance floor for the hora', 'Kids zone or kids tables near the DJ', 'Candle-lighting area', 'Lounge for adults'], layoutTips: ['Hora needs ~5 ft clear around the chair-lift circle.', 'Separate kids and adult zones on opposite sides of the dance floor.'], timelineWeeks: [{ weeksOut: 52, task: 'Venue & DJ' }, { weeksOut: 8, task: 'Floor plan & seating' }] },
  SHOWER: { label: 'Baby / bridal shower', defaultStyle: 'BANQUET_LONG', defaultService: 'HEAVY_APPS', musts: ['Gift table + opening chair', 'Dessert / grazing table', 'Games area'], layoutTips: ['Arrange seats so everyone can see the gift-opening chair.'], timelineWeeks: [{ weeksOut: 6, task: 'Venue & invitations' }] },
  CHURCH: { label: 'Church banquet / fellowship', defaultStyle: 'BANQUET', defaultService: 'BUFFET', musts: ['Head table or podium for the pastor/program', 'Buffet lines', 'Accessible seating near the entrance'], layoutTips: ['Seat elders and guests with mobility needs near the entrance and restrooms.', 'Two-sided buffets halve the line for large congregations.'], timelineWeeks: [{ weeksOut: 8, task: 'Hall booking & committee' }, { weeksOut: 1, task: 'Volunteers & setup crew assignment' }] },
  FUNDRAISER: { label: 'Fundraiser', defaultStyle: 'BANQUET', defaultService: 'PLATED', musts: ['Stage & podium', 'Auction displays', 'Registration with pledge cards'], layoutTips: ['Put the auction display on the path between registration and dinner.'], timelineWeeks: [{ weeksOut: 20, task: 'Venue & sponsors' }] },
  PRODUCT_LAUNCH: { label: 'Product launch', defaultStyle: 'COCKTAIL', defaultService: 'HEAVY_APPS', musts: ['Reveal stage / product plinth', 'Demo stations', 'Press riser with camera sightline'], layoutTips: ['Camera riser opposite the stage at ~60-80 ft for a clean shot.'], timelineWeeks: [{ weeksOut: 12, task: 'Venue & production company' }] },
  HOLIDAY_PARTY: { label: 'Holiday party', defaultStyle: 'RECEPTION', defaultService: 'STATIONS', musts: ['Bars (1 per 75-100)', 'Food stations', 'Dance floor', 'Photo booth'], layoutTips: ['Stations around the perimeter keep the centre open for dancing.'], timelineWeeks: [{ weeksOut: 16, task: 'Venue (December books early)' }] },
  GRADUATION: { label: 'Graduation party', defaultStyle: 'COCKTAIL', defaultService: 'BUFFET', musts: ['Memory / photo display table', 'Card box', 'Buffet'], layoutTips: ['Display table at the entrance creates a natural gathering point.'], timelineWeeks: [{ weeksOut: 8, task: 'Venue & date (season fills fast)' }] },
  MEMORIAL: { label: 'Memorial / celebration of life', defaultStyle: 'THEATER', defaultService: 'HEAVY_APPS', musts: ['Memory table with photos and guest book', 'Podium for eulogies', 'Quiet seating area'], layoutTips: ['Keep the memory table visible from the entrance; leave space to linger.'], timelineWeeks: [{ weeksOut: 1, task: 'Venue, program, reception' }] },
  TRADE_SHOW: { label: 'Trade show / expo', defaultStyle: 'COCKTAIL', defaultService: 'STATIONS', musts: ['10×10 booths on a grid with 10 ft aisles', 'Registration', 'Lounge/charging'], layoutTips: ['Main aisles 10 ft, cross aisles 8 ft; corner booths command a premium.'], timelineWeeks: [{ weeksOut: 26, task: 'Hall + booth map' }] },
  OTHER: { label: 'Event', defaultStyle: 'RECEPTION', defaultService: 'BUFFET', musts: [], layoutTips: [], timelineWeeks: [] },
};

// ── Design principles the agent and the decorator follow ──────────────────────────────────────────────────────
export const DESIGN_PRINCIPLES = [
  'One focal point: everything in the room should lead the eye to the stage, couple, or speaker.',
  'Sightlines: no guest\'s back to the focal point; rotate tables or use cabaret seating.',
  'Flow: entrance → escort cards → bar → seating; never route arrivals across the dance floor.',
  'Service paths: plated service needs a straight run from the kitchen door to every table.',
  '60-30-10 color: 60% dominant (linens/walls), 30% secondary (chairs/florals), 10% accent (metallics/candles).',
  'Vary centerpiece height: low (under 14") or tall (over 24") so guests can see across the table.',
  'Light layers: uplighting on walls, pin-spots on centerpieces, warm (2700-3000K) ambient light.',
  'Repeat materials 3+ times in the room so the design reads as intentional.',
];

// ── Budget allocation benchmarks (share of total event budget) ────────────────────────────────────────────────
export const BUDGET_SPLIT: Record<string, { share: number; note: string }> = {
  venueCatering: { share: 0.45, note: 'Venue + food & beverage, incl. service charge and tax.' },
  photoVideo: { share: 0.12, note: '' },
  florals: { share: 0.09, note: 'Centerpieces, ceremony, personal florals.' },
  rentalsDecor: { share: 0.1, note: 'Tables, chairs, linens, lounge, drape, lighting — what this tool prices.' },
  entertainment: { share: 0.08, note: 'DJ/band, ceremony musicians.' },
  attire: { share: 0.07, note: '' },
  stationery: { share: 0.03, note: '' },
  planner: { share: 0.1, note: 'Full-service planners charge 10-20% of budget.' },
  contingency: { share: 0.05, note: 'Pros hold back 5-10% for surprises.' },
};

export const TIER_INDEX: Record<BudgetTier, 0 | 1 | 2> = { ECONOMY: 0, STANDARD: 1, PREMIUM: 2, LUXURY: 2 };
/** Luxury prices above the premium column. */
export const LUXURY_UPLIFT = 1.6;

/** Regional cost multipliers on US national rental/labour averages (rounded; from published COL and rental indices). */
export const REGIONS: Record<RegionKey, { label: string; mult: number; salesTax: number }> = {
  US_NATIONAL: { label: 'US (national average)', mult: 1, salesTax: 0.07 },
  NYC: { label: 'New York City', mult: 1.45, salesTax: 0.08875 },
  SF_BAY: { label: 'San Francisco Bay Area', mult: 1.4, salesTax: 0.0875 },
  LA: { label: 'Los Angeles', mult: 1.3, salesTax: 0.095 },
  CHICAGO: { label: 'Chicago', mult: 1.15, salesTax: 0.1025 },
  MIAMI: { label: 'Miami', mult: 1.2, salesTax: 0.07 },
  DC: { label: 'Washington DC', mult: 1.25, salesTax: 0.06 },
  BOSTON: { label: 'Boston', mult: 1.3, salesTax: 0.0625 },
  SEATTLE: { label: 'Seattle', mult: 1.25, salesTax: 0.1035 },
  DALLAS: { label: 'Dallas–Fort Worth', mult: 1.0, salesTax: 0.0825 },
  HOUSTON: { label: 'Houston', mult: 0.98, salesTax: 0.0825 },
  ATLANTA: { label: 'Atlanta', mult: 1.02, salesTax: 0.089 },
  DENVER: { label: 'Denver', mult: 1.1, salesTax: 0.0881 },
  PHOENIX: { label: 'Phoenix', mult: 0.97, salesTax: 0.086 },
  NASHVILLE: { label: 'Nashville', mult: 1.05, salesTax: 0.0925 },
  US_MIDWEST: { label: 'Midwest (non-metro)', mult: 0.88, salesTax: 0.068 },
  US_SOUTH_RURAL: { label: 'South (non-metro)', mult: 0.82, salesTax: 0.075 },
  CANADA: { label: 'Canada (USD equiv.)', mult: 1.05, salesTax: 0.13 },
  UK: { label: 'United Kingdom (USD equiv.)', mult: 1.15, salesTax: 0.2 },
  CUSTOM: { label: 'Custom', mult: 1, salesTax: 0.07 },
};

/** Rental-house fees on top of line items. */
export const RENTAL_FEES = {
  deliveryPickup: [150, 250, 450] as [number, number, number],   // flat, local zone
  setupBreakdownShare: 0.15,                                       // labour as a share of rentals
  damageWaiverShare: 0.1,
  lateNightOrStairs: 0.1,                                          // applied when flagged
};

/** Labour rates (USD/hr, national) used to estimate staffing in the materials list. */
export const LABOUR = { server: [25, 35, 50] as [number, number, number], bartender: [35, 45, 65] as [number, number, number], setupCrew: [25, 35, 50] as [number, number, number], minHours: 5 };
