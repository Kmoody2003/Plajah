/**
 * Floor Plan Builder — the data model.
 *
 * Everything is in FEET, in a right-handed plan coordinate system: x grows east (right), y grows south (down),
 * matching SVG so the 2D editor can draw plan coordinates directly. Rotation is degrees clockwise. The 3D view maps
 * plan (x, y) to world (x, 0, y) with the floor on y = 0.
 *
 * A plan is a venue (one or more rooms, stitched by shared doors) plus the event brief that drives auto-layout,
 * plus the placed items. Pure data: JSON-serialisable, no class instances, so it rides in localStorage, Firestore
 * and a TelaDoc binding unchanged.
 */

export interface Pt { x: number; y: number }

export type OpeningKind = 'DOOR' | 'DOUBLE_DOOR' | 'EXIT' | 'SERVICE_DOOR' | 'WINDOW' | 'OPENING';

/** A door/window cut into one wall of a room. `wall` i runs polygon[i] → polygon[i+1]. */
export interface Opening {
  id: string;
  kind: OpeningKind;
  wall: number;
  /** Distance in ft from the wall's start vertex to the opening's centre. */
  offset: number;
  /** Clear width in ft. */
  width: number;
  /** True for the guests' main entrance (focal wall = the wall facing it). */
  mainEntry?: boolean;
  /** Set when this opening joins another room (room stitching). */
  linksTo?: { roomId: string; openingId: string };
}

export type FeatureKind = 'COLUMN' | 'OUTLET' | 'RIGGING_POINT' | 'FIREPLACE' | 'BUILT_IN_BAR' | 'STAIRS' | 'OBSTRUCTION';

/** Fixed architecture inside a room: columns, built-ins. Items must not overlap these. */
export interface RoomFeature {
  id: string;
  kind: FeatureKind;
  x: number;
  y: number;
  w: number;
  d: number;
  label?: string;
}

export type FloorFinish = 'HARDWOOD' | 'CARPET' | 'CONCRETE' | 'TILE' | 'MARBLE' | 'GRASS' | 'TENT_FLOOR';

export interface Room {
  id: string;
  name: string;
  /** Closed polygon, clockwise or counter-clockwise, in ft. */
  polygon: Pt[];
  ceilingFt: number;
  floor: FloorFinish;
  openings: Opening[];
  features: RoomFeature[];
  /** The venue's posted occupancy for this room (certificate of occupancy), if known. Overrides the code estimate. */
  postedOccupancy?: number;
  /** Building has automatic sprinklers (relaxes exit separation and travel distance). */
  sprinklered?: boolean;
  /** Where this room's geometry came from (provenance for reverse-engineered plans). */
  source?: { kind: 'MANUAL' | 'TEMPLATE' | 'PHOTO_TRACE' | 'AI_VISION' | 'VIDEO'; confidence?: number; note?: string };
}

export type EventStyle =
  | 'BANQUET'        // seated dinner at rounds
  | 'BANQUET_LONG'   // seated dinner at long/king/farm tables
  | 'CABARET'        // rounds with the stage-side third open (presentations + meal)
  | 'THEATER'        // rows of chairs, no tables
  | 'CEREMONY'       // theater rows split by a centre aisle
  | 'CLASSROOM'      // rows of 6/8 ft tables facing front
  | 'CONFERENCE_U'   // U-shape
  | 'BOARDROOM'      // one solid block
  | 'HOLLOW_SQUARE'
  | 'COCKTAIL'       // standing reception, highboys + ~30% soft seating
  | 'RECEPTION';     // mixed: dinner rounds + dance floor + lounge

export type EventType =
  | 'WEDDING' | 'GALA' | 'CORPORATE' | 'CONFERENCE' | 'BIRTHDAY' | 'QUINCEANERA' | 'MITZVAH' | 'SHOWER'
  | 'CHURCH' | 'FUNDRAISER' | 'PRODUCT_LAUNCH' | 'HOLIDAY_PARTY' | 'GRADUATION' | 'MEMORIAL' | 'TRADE_SHOW' | 'OTHER';

export type ServiceStyle = 'PLATED' | 'BUFFET' | 'FAMILY_STYLE' | 'STATIONS' | 'HEAVY_APPS' | 'NONE';

export type BudgetTier = 'ECONOMY' | 'STANDARD' | 'PREMIUM' | 'LUXURY';

export interface EventBrief {
  title: string;
  type: EventType;
  style: EventStyle;
  guestCount: number;
  service: ServiceStyle;
  /** Preferred round size for seated styles. */
  tableFixtureId?: string;
  chairFixtureId?: string;
  /** Linen drop: lap (~10-12"), half (~15"), floor (~29-30"). */
  linenDrop: 'LAP' | 'HALF' | 'FLOOR';
  linenColor: string;
  linenFabric: FabricId;
  accentColor: string;
  theme: string;
  features: {
    stage?: boolean;
    danceFloor?: boolean;
    dj?: boolean;
    band?: boolean;
    bars?: number;           // undefined = auto from guest count
    buffetLines?: number;    // undefined = auto from service style
    headTable?: 'NONE' | 'SWEETHEART' | 'HEAD_TABLE' | 'KING';
    cakeTable?: boolean;
    giftTable?: boolean;
    registration?: boolean;
    photoBooth?: boolean;
    lounge?: boolean;
    screens?: number;
    podium?: boolean;
    ceremonyArch?: boolean;
  };
  /** Planner's total budget for what this tool prices (rentals + decor), USD. 0 = no target. */
  budgetUsd: number;
  budgetTier: BudgetTier;
  /** Regional cost-of-living multiplier on national averages (1 = US national). */
  regionKey: RegionKey;
  /** Free text the agent and the decorator read (e.g. "garden romance, blush and gold"). */
  notes?: string;
}

export type FabricId = 'POLYESTER' | 'LAMOUR' | 'SATIN' | 'VELVET' | 'SEQUIN' | 'LINEN' | 'SPANDEX' | 'CRINKLE_TAFFETA' | 'BURLAP' | 'CHIFFON';

export type RegionKey =
  | 'US_NATIONAL' | 'NYC' | 'SF_BAY' | 'LA' | 'CHICAGO' | 'MIAMI' | 'DC' | 'BOSTON' | 'SEATTLE' | 'DALLAS'
  | 'HOUSTON' | 'ATLANTA' | 'DENVER' | 'PHOENIX' | 'NASHVILLE' | 'US_MIDWEST' | 'US_SOUTH_RURAL' | 'CANADA' | 'UK' | 'CUSTOM';

export interface PlacedItem {
  id: string;
  fixtureId: string;
  roomId: string;
  /** Centre of the footprint, ft. */
  x: number;
  y: number;
  rot: number;
  label?: string;
  tableNumber?: number;
  /** Seats actually set at this table (defaults to the fixture's comfortable seats). */
  seats?: number;
  /** For tables: which chair fixture is set around it. */
  chairFixtureId?: string;
  /** For tables: linen override. */
  linen?: { color?: string; fabric?: FabricId; drop?: EventBrief['linenDrop'] };
  /** Stage/dance floor/drape: scaled footprint (ft) instead of the fixture's default. */
  w?: number;
  d?: number;
  locked?: boolean;
  /** Which layout zone made it (so re-layout keeps hand-placed items). */
  origin?: 'AUTO' | 'USER' | 'AGENT';
}

export interface FloorPlan {
  id: string;
  name: string;
  version: 1;
  createdAt: number;
  updatedAt: number;
  rooms: Room[];
  items: PlacedItem[];
  brief: EventBrief;
  /** The room the event is laid out in when there are several. */
  primaryRoomId: string;
  /** Files kept with the plan (venue diagrams, walkthrough video, contracts, inspiration, renders, exports). */
  attachments?: import('./review').PlanAttachment[];
  /** Review thread (chat room) this plan is discussed and approved in. */
  reviewRoomId?: string;
  /** Live sources (evite / ticketed event) the headcount, meals and arrivals come from. */
  links?: import('./liveFeed').PlanLinks & { facts?: import('./vendors').EventFacts };
  /** Vendors chosen for this event and the quote requests sent to them. */
  vendors?: import('./vendors').PlanVendor[];
  quoteRequests?: import('./vendors').QuoteRequestRecord[];
}

let seq = 0;
/** Short unique ids; deterministic enough for tests when `prefix` differs, unique per session otherwise. */
export function uid(prefix: string): string {
  seq = (seq + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function defaultBrief(over: Partial<EventBrief> = {}): EventBrief {
  return {
    title: 'Untitled Event',
    type: 'WEDDING',
    style: 'RECEPTION',
    guestCount: 150,
    service: 'PLATED',
    tableFixtureId: 'round_60',
    chairFixtureId: 'chair_chiavari',
    linenDrop: 'FLOOR',
    linenColor: '#f4efe6',
    linenFabric: 'POLYESTER',
    accentColor: '#c9a227',
    theme: 'Classic ivory and gold',
    budgetUsd: 0,
    budgetTier: 'STANDARD',
    regionKey: 'US_NATIONAL',
    ...over,
    features: { stage: false, danceFloor: true, dj: true, headTable: 'SWEETHEART', cakeTable: true, giftTable: true, registration: false, photoBooth: false, lounge: false, ...(over.features || {}) },
  };
}

/** A plain rectangular room with one main double door on the south wall and an exit on the north. */
export function rectRoom(name: string, widthFt: number, depthFt: number, over: Partial<Room> = {}): Room {
  const id = over.id || uid('room');
  return {
    id,
    name,
    polygon: [{ x: 0, y: 0 }, { x: widthFt, y: 0 }, { x: widthFt, y: depthFt }, { x: 0, y: depthFt }],
    ceilingFt: 14,
    floor: 'HARDWOOD',
    openings: [
      // wall 2 runs (w,d) → (0,d): the south wall, drawn right-to-left.
      { id: `${id}_main`, kind: 'DOUBLE_DOOR', wall: 2, offset: widthFt / 2, width: 6, mainEntry: true },
      { id: `${id}_exitN`, kind: 'EXIT', wall: 0, offset: widthFt * 0.85, width: 3 },
      { id: `${id}_svc`, kind: 'SERVICE_DOOR', wall: 1, offset: depthFt * 0.25, width: 3.5 },
    ],
    features: [],
    source: { kind: 'TEMPLATE' },
    ...over,
  };
}

export function newPlan(name: string, room: Room, brief: Partial<EventBrief> = {}): FloorPlan {
  const now = Date.now();
  return {
    id: uid('fp'),
    name,
    version: 1,
    createdAt: now,
    updatedAt: now,
    rooms: [room],
    items: [],
    brief: defaultBrief({ title: name, ...brief }),
    primaryRoomId: room.id,
  };
}

/** Venue starters planners pick from before they have measurements (typical US ballroom/hall sizes). */
export const ROOM_TEMPLATES: { key: string; label: string; w: number; d: number; ceiling: number; note: string }[] = [
  { key: 'salon', label: 'Private dining salon', w: 30, d: 24, ceiling: 10, note: '~40-60 seated' },
  { key: 'hall_small', label: 'Community / church hall', w: 50, d: 40, ceiling: 12, note: '~120 banquet, ~250 theater' },
  { key: 'ballroom_mid', label: 'Hotel ballroom (mid)', w: 80, d: 60, ceiling: 16, note: '~300 banquet with dance floor' },
  { key: 'ballroom_grand', label: 'Grand ballroom', w: 120, d: 90, ceiling: 22, note: '~700+ banquet' },
  { key: 'loft', label: 'Industrial loft', w: 90, d: 40, ceiling: 18, note: 'long and narrow — rows of king tables' },
  { key: 'tent_40x80', label: 'Frame tent 40×80', w: 80, d: 40, ceiling: 12, note: '~200 banquet (tent rental rule of thumb)' },
  { key: 'tent_60x120', label: 'Frame tent 60×120', w: 120, d: 60, ceiling: 14, note: '~450 banquet' },
  { key: 'conference', label: 'Conference room', w: 40, d: 30, ceiling: 10, note: '~60 classroom' },
];
