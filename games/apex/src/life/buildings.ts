// What each building in the city is for, read from its model (city.json slugs): homes and how many households they hold, and workplaces with their
// kind of work, hours and head count. Rules on the slug name so new models fall into the right class without a table edit.

export type Use =
  | 'house' | 'apartments' | 'dorm' | 'senior'
  | 'office' | 'hotel' | 'shop' | 'food' | 'grocery' | 'service' | 'auto' | 'gas'
  | 'industrial' | 'farm' | 'school' | 'daycare' | 'church' | 'library' | 'community' | 'clinic' | 'emergency' | 'gym' | 'arena' | 'marina' | 'parking' | 'ruin' | 'airport';

export interface BuildingUse { use: Use; label: string }

const RULES: [RegExp, Use, string][] = [
  // Halcyon International's buildings (sim/halcyon.ts lifeBuildings): slugs kipt-<id>
  [/^kipt-rcc/, 'airport', 'Rental car centre'], [/^kipt-cargo/, 'airport', 'Air cargo'], [/^kipt-(fbo|hangar|thangar)/, 'airport', 'General aviation'], [/^kipt-/, 'airport', 'Airport'],
  [/opera-house|theatre|music-hall|casino|museum|expo|ballpark/, 'arena', 'Venue'],
  [/cathedral|temple/, 'church', 'Church'],
  [/roundhouse|silos/, 'industrial', 'Industry'],
  [/university-hall|conservatory/, 'school', 'College'],
  [/grill/, 'food', 'Restaurant'],
  [/central-station|greenway-station|terminal/, 'office', 'Transit'],
  [/ruins/, 'ruin', 'Ruins'],
  [/parking|garage$/, 'parking', 'Parking'],
  [/dorms/, 'dorm', 'Student housing'],
  [/senior/, 'senior', 'Senior living'],
  [/daycare/, 'daycare', 'Daycare'],
  [/elementary-school|school/, 'school', 'School'],
  [/church/, 'church', 'Church'],
  [/library/, 'library', 'Library'],
  [/community-center/, 'community', 'Community centre'],
  [/medical|vet-clinic|pharmacy/, 'clinic', 'Clinic'],
  [/fire-station|precinct|substation/, 'emergency', 'Emergency services'],
  [/fitness/, 'gym', 'Gym'],
  [/dome|arena/, 'arena', 'Arena'],
  [/marina|boathouse|boat-works/, 'marina', 'Marina'],
  [/gas-station|fuel-dock/, 'gas', 'Gas station'],
  [/auto-repair|tire-center|car-wash/, 'auto', 'Auto shop'],
  [/grocery|general-store|farm-stand|garden-center|cider-mill/, 'grocery', 'Grocery'],
  [/coffee|bakery|pizza|diner|table-block|crust/, 'food', 'Restaurant'],
  [/laundromat|barber|salon|bank-branch|post-office|savings-bank/, 'service', 'Services'],
  [/strip-mall|pet-store|spirits|hardware|department-store|retail-block/, 'shop', 'Shop'],
  [/hotel|larned-house/, 'hotel', 'Hotel'],
  [/barn|shed|grain-elevator/, 'farm', 'Farm'],
  [/ironworks|foundry|warehouse|storage|depot|distribution|chemical|machine-shop|pump-house|salvage|freight|works-hub/, 'industrial', 'Industry'],
  [/court-tower|apartment|condos|residences|lofts|flats|manor|arms|landing|sibley|rose-garden|lafayette|grand-river|corridor-tower|mixed-use/, 'apartments', 'Apartments'],
  [/farmhouse|house$|bungalow|colonial|cottage|cape-cod|ranch|split-level|tudor|gable/, 'house', 'House'],
  [/duplex|triplex|townhouse/, 'house', 'Townhouse'],
  [/office|tower|gazette|exchange|annex|tech-campus|block|deco|corner/, 'office', 'Offices'],
];

export function classify(slug: string): BuildingUse {
  for (const [re, use, label] of RULES) if (re.test(slug)) return { use, label };
  return { use: 'office', label: 'Offices' };
}

export const HOME_USES: Use[] = ['house', 'apartments', 'dorm', 'senior'];
export const isHome = (u: Use): boolean => HOME_USES.includes(u);

/** households a home holds */
export function unitsFor(slug: string, use: Use, w: number, d: number, h: number): number {
  if (use === 'house') return /triplex/.test(slug) ? 3 : /duplex/.test(slug) ? 2 : /townhouse/.test(slug) ? 4 : 1;
  const floors = Math.max(1, Math.round(h / 3.3));
  const perFloor = Math.max(1, Math.round((w * d) / 140));
  const k = use === 'dorm' ? 1.4 : use === 'senior' ? 1.1 : /mixed-use/.test(slug) ? 0.5 : 0.45;   // lobbies, cores, empty units, a floor or two of shops
  return Math.max(2, Math.min(260, Math.round(floors * perFloor * k)));
}

/** people working in a building (0 for homes) */
export function jobsFor(use: Use, w: number, d: number, h: number): number {
  const floors = Math.max(1, Math.round(h / 3.6)), area = w * d * floors;
  switch (use) {
    case 'office': return Math.min(900, Math.round(area / 40));
    case 'hotel': return Math.min(150, Math.round(area / 180));
    case 'shop': case 'service': return Math.max(3, Math.min(40, Math.round(area / 90)));
    case 'food': return Math.max(4, Math.min(25, Math.round(area / 45)));
    case 'grocery': return Math.max(4, Math.min(60, Math.round(area / 80)));
    case 'auto': case 'gas': return Math.max(3, Math.min(14, Math.round(area / 90)));
    case 'industrial': return Math.max(4, Math.min(220, Math.round(area / 160)));
    case 'farm': return 1;
    case 'school': return Math.max(20, Math.min(80, Math.round(area / 90)));
    case 'daycare': return 5;
    case 'church': return 3;
    case 'library': case 'community': return 6;
    case 'clinic': return Math.max(6, Math.min(400, Math.round(area / 60)));
    case 'emergency': return 14;
    case 'gym': return 8;
    case 'arena': return 60;
    case 'marina': return 6;
    case 'senior': return 20;
    case 'dorm': return 4;
    case 'airport': return Math.max(12, Math.min(350, Math.round(area / 110)));
    default: return 0;
  }
}

/** opening shifts for a workplace: [start, end] in minutes from midnight (end may pass midnight) */
export function shiftsFor(use: Use): [number, number][] {
  switch (use) {
    case 'office': return [[9 * 60, 17 * 60], [8 * 60, 16 * 60 + 30]];
    case 'school': return [[7 * 60 + 30, 15 * 60 + 30]];
    case 'daycare': return [[7 * 60, 17 * 60 + 30]];
    case 'food': return [[6 * 60, 14 * 60], [14 * 60, 22 * 60]];
    case 'shop': case 'grocery': case 'service': return [[8 * 60, 16 * 60], [12 * 60, 20 * 60]];
    case 'auto': return [[8 * 60, 17 * 60]];
    case 'gas': case 'hotel': case 'clinic': case 'emergency': case 'senior': return [[7 * 60, 15 * 60], [15 * 60, 23 * 60], [23 * 60, 31 * 60]];
    case 'industrial': return [[7 * 60, 15 * 60], [15 * 60, 23 * 60], [23 * 60, 31 * 60]];
    case 'farm': return [[6 * 60, 15 * 60]];
    case 'arena': return [[16 * 60, 23 * 60]];
    case 'airport': return [[4 * 60 + 30, 13 * 60], [12 * 60, 20 * 60 + 30], [20 * 60, 28 * 60 + 30]];   // the first bank leaves at six
    default: return [[9 * 60, 17 * 60]];
  }
}

/** a workplace closed at the weekend (dow 5 = Saturday, 6 = Sunday) */
export const weekdaysOnly = (u: Use): boolean => u === 'office' || u === 'school' || u === 'daycare' || u === 'library';
