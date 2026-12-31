// Plajah Local Market — shared domain shapes, categories, sanitization and rules.
// Pure module: zero I/O, shared by routes/market.ts, components/health/market/*, and tests.
//
// Design rule: Plajah facilitates discovery, recipe-to-producer matching, and direct connections.
// Producers own their fulfillment, food safety compliance, and funds (via their own Plajah Store
// Stripe Connect direct route or their own pre-order / CSA link). Plajah never holds funds or food.

export const PRODUCER_CATEGORIES = [
  {
    id: 'farm',
    label: 'Farms & Produce',
    short: 'Produce',
    desc: 'Seasonal vegetables, fruit, greens, microgreens, mushrooms, orchard crops',
    accent: '#40C057',
  },
  {
    id: 'butcher',
    label: 'Butchers & Meat',
    short: 'Butcher',
    desc: 'Pasture-raised beef, poultry, pork, lamb, custom cuts, bone broth, eggs',
    accent: '#E63946',
  },
  {
    id: 'dairy',
    label: 'Dairy & Creameries',
    short: 'Dairy',
    desc: 'Farmstead milk, cultured butter, artisan cheese, yogurt, kefir, eggs',
    accent: '#FFB514',
  },
  {
    id: 'seafood',
    label: 'Fresh Seafood',
    short: 'Seafood',
    desc: 'Wild-caught fish, Great Lakes fresh catch, shellfish, smoked fish, dockside drops',
    accent: '#00B4D8',
  },
  {
    id: 'nursery',
    label: 'Nurseries, Herbs & Spices',
    short: 'Herbs & Nursery',
    desc: 'Fresh culinary & botanical herbs, live plant starts, heirloom seeds, dried spices, teas',
    accent: '#06D6A0',
  },
  {
    id: 'pantry',
    label: 'Honey, Ferments & Pantry',
    short: 'Pantry',
    desc: 'Raw honey, sourdough, fermented foods, maple syrup, pressed oils, vinegars',
    accent: '#FF8C00',
  },
] as const;

export type ProducerCategory = typeof PRODUCER_CATEGORIES[number]['id'];

export const FULFILLMENT_MODES = [
  { id: 'pickup', label: 'Order-Ahead Pickup', desc: 'Pre-order online, pick up at the farm, market shed, dock, or community hub' },
  { id: 'subscription', label: 'Farm Plan / Subscription', desc: 'Weekly or biweekly harvest share, meat box, dairy drop, or fresh herb plan' },
  { id: 'wholesale', label: 'Wholesale / Restaurants & Orgs', desc: 'Bulk & standing orders for chefs, restaurants, churches, and community groups' },
] as const;

export type FulfillmentMode = typeof FULFILLMENT_MODES[number]['id'];

export const BUYER_TYPES = [
  { id: 'restaurant', label: 'Restaurant / Chef' },
  { id: 'organization', label: 'Church / Community Org' },
  { id: 'household_group', label: 'Neighborhood Buying Club' },
] as const;

export type BuyerType = typeof BUYER_TYPES[number]['id'];

export const REQUEST_CADENCES = [
  { id: 'one_time', label: 'One-time order' },
  { id: 'weekly', label: 'Weekly standing' },
  { id: 'biweekly', label: 'Every two weeks' },
  { id: 'seasonal', label: 'Seasonal contract' },
] as const;

export type RequestCadence = typeof REQUEST_CADENCES[number]['id'];

export const PRODUCER_CERTIFICATIONS = [
  'USDA Inspected Meat',
  'State Licensed Dairy / Creamery',
  'Licensed Commercial Fishery',
  'State Inspected Nursery',
  'GAP / Food Safety Plan',
  'Michigan / State Cottage Food',
  'Organic Practices',
  'Pasture-Raised / Grass-Fed',
  'Wild-Caught / Sustainable',
] as const;

export const MARKET_TERMS_VERSION = '2026-12-31';

export const MARKET_SAFETY_STATEMENT =
  'I operate lawfully under my local, state, and federal food, meat, dairy, seafood, or nursery rules, maintain proper cold-chain handling, and carry my own insurance. Plajah provides discovery software only and does not inspect, store, ship, or guarantee food.';

export const MARKET_DISCLAIMER =
  'Producers run their own stands, shops, and deliveries. Plajah provides the directory and exchange software and does not inspect farms, process food, hold payments, or guarantee stock. Licenses and practices shown are stated by each producer.';

export const MARKET_LIMITS = {
  name: 80,
  tagline: 110,
  about: 1200,
  city: 60,
  region: 60,
  country: 60,
  categories: 4,
  offerings: 30,
  offeringLen: 48,
  sheds: 6,
  shedName: 80,
  shedWindow: 80,
  shedArea: 100,
  certifications: 6,
  subTitle: 80,
  subSummary: 240,
  subPriceHint: 48,
  url: 400,
  contact: 120,
  reqTitle: 120,
  reqDetails: 2400,
  reqItems: 20,
  qtyNote: 80,
  quotePrice: 80,
  quoteNote: 1200,
} as const;

export interface PickupShed {
  /** Market shed, farm stand, dock, church/Elevate hub, or gym/trainer hub name */
  name: string;
  /** e.g. "Sat 7:00–11:00 AM" */
  window: string;
  /** Neighborhood or cross-streets; never required to expose a private home address */
  area: string;
  /** Optional partner tag, e.g. "City Market", "Elevate Partner", "Trainer Hub", "Farm Stand" */
  hostKind?: 'farm_stand' | 'public_market' | 'elevate_org' | 'trainer_hub' | 'dock_shop';
}

export interface SubscriptionPlanSummary {
  title: string;
  cadence: 'weekly' | 'biweekly' | 'monthly' | 'seasonal';
  priceHint: string;
  summary: string;
}

export interface ProducerDraft {
  name: string;
  tagline: string;
  about: string;
  categories: ProducerCategory[];
  /** Searchable items/crops/cuts/herbs/fish stocked (used for recipe & herb ingredient matching) */
  offerings: string[];
  modes: FulfillmentMode[];
  city: string;
  region: string;
  country: string;
  pickupSheds: PickupShed[];
  subscription?: SubscriptionPlanSummary | null;
  acceptsEbt: boolean;
  acceptsDoubleUp: boolean;
  certifications: string[];
  /** If true, links buyers directly to this producer's Plajah Store (Stripe Connect 0%–5% direct route) */
  usePlajahStore: boolean;
  orderUrl: string;
  subscriptionUrl: string;
  website: string;
  contact: string;
  /** Opt-in flag so the producer can also spotlight this listing in Plajah Ads */
  promoteAcrossPlajah: boolean;
  safetyAck: boolean;
  listed: boolean;
}

export interface MarketProducer extends ProducerDraft {
  uid: string;
  termsVersion?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PublicProducer extends Omit<MarketProducer, 'safetyAck' | 'listed' | 'termsVersion'> {
  id: string;
}

export interface MarketRequestDraft {
  title: string;
  buyerName: string;
  buyerType: BuyerType;
  categories: ProducerCategory[];
  itemsNeeded: string[];
  qtyNote: string;
  cadence: RequestCadence;
  city: string;
  region: string;
  needBy: string;
  details: string;
}

export interface MarketRequest extends MarketRequestDraft {
  id: string;
  ownerUid: string;
  status: 'open' | 'closed';
  quoteCount?: number;
  createdAt: number;
  updatedAt: number;
}

export type PublicMarketRequest = Omit<MarketRequest, 'ownerUid'> & { isMine?: boolean };

export interface MarketQuoteDraft {
  priceNote: string;
  leadDays: number;
  fulfillmentNote: string;
  payLink: string;
  contact: string;
}

export interface MarketQuote extends MarketQuoteDraft {
  id: string;
  requestId: string;
  producerUid: string;
  producerName: string;
  producerCategories: ProducerCategory[];
  usePlajahStore: boolean;
  createdAt: number;
}

const CATEGORY_SET = new Set<string>(PRODUCER_CATEGORIES.map(c => c.id));
const MODE_SET = new Set<string>(FULFILLMENT_MODES.map(m => m.id));
const BUYER_SET = new Set<string>(BUYER_TYPES.map(b => b.id));
const CADENCE_SET = new Set<string>(REQUEST_CADENCES.map(c => c.id));
const CERT_SET = new Set<string>(PRODUCER_CERTIFICATIONS);
const HOST_KINDS = new Set(['farm_stand', 'public_market', 'elevate_org', 'trainer_hub', 'dock_shop']);
const SUB_CADENCES = new Set(['weekly', 'biweekly', 'monthly', 'seasonal']);

// eslint-disable-next-line no-control-regex
export const cleanText = (v: unknown, max: number) => String(typeof v === 'string' ? v : '').replace(/[\u0000-\u0008\u000B-\u001F\u007F<>]/g, '').trim().slice(0, max);
export const cleanLine = (v: unknown, max: number) => cleanText(v, max * 2).replace(/\s+/g, ' ').slice(0, max);
export const cleanHttpsUrl = (v: unknown) => {
  const u = cleanLine(v, MARKET_LIMITS.url);
  return /^https:\/\/[^\s]+$/i.test(u) ? u : '';
};

const uniq = <T,>(arr: T[]) => Array.from(new Set(arr));

export function cleanStringList(input: unknown, maxItems: number, maxLen: number): string[] {
  const raw = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[,;\n]/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of raw) {
    const item = cleanLine(entry, maxLen);
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= maxItems) break;
  }
  return out;
}

export const emptyProducerDraft = (): ProducerDraft => ({
  name: '',
  tagline: '',
  about: '',
  categories: ['farm'],
  offerings: [],
  modes: ['pickup'],
  city: '',
  region: '',
  country: 'US',
  pickupSheds: [],
  subscription: null,
  acceptsEbt: false,
  acceptsDoubleUp: false,
  certifications: [],
  usePlajahStore: false,
  orderUrl: '',
  subscriptionUrl: '',
  website: '',
  contact: '',
  promoteAcrossPlajah: false,
  safetyAck: false,
  listed: true,
});

export const emptyRequestDraft = (): MarketRequestDraft => ({
  title: '',
  buyerName: '',
  buyerType: 'restaurant',
  categories: ['farm'],
  itemsNeeded: [],
  qtyNote: '',
  cadence: 'weekly',
  city: '',
  region: '',
  needBy: '',
  details: '',
});

export function parseProducerDraft(input: unknown): ProducerDraft {
  const v = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const categories = uniq(
    (Array.isArray(v.categories) ? v.categories : [])
      .map(String)
      .filter((c): c is ProducerCategory => CATEGORY_SET.has(c)),
  ).slice(0, MARKET_LIMITS.categories);

  const modes = uniq(
    (Array.isArray(v.modes) ? v.modes : [])
      .map(String)
      .filter((m): m is FulfillmentMode => MODE_SET.has(m)),
  );

  const pickupSheds: PickupShed[] = (Array.isArray(v.pickupSheds) ? v.pickupSheds : [])
    .slice(0, MARKET_LIMITS.sheds)
    .map(raw => {
      const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const hostKind = typeof o.hostKind === 'string' && HOST_KINDS.has(o.hostKind)
        ? (o.hostKind as PickupShed['hostKind'])
        : undefined;
      return {
        name: cleanLine(o.name, MARKET_LIMITS.shedName),
        window: cleanLine(o.window, MARKET_LIMITS.shedWindow),
        area: cleanLine(o.area, MARKET_LIMITS.shedArea),
        ...(hostKind ? { hostKind } : {}),
      };
    })
    .filter(s => s.name);

  let subscription: SubscriptionPlanSummary | null = null;
  if (v.subscription && typeof v.subscription === 'object') {
    const s = v.subscription as Record<string, unknown>;
    const title = cleanLine(s.title, MARKET_LIMITS.subTitle);
    const summary = cleanText(s.summary, MARKET_LIMITS.subSummary);
    const priceHint = cleanLine(s.priceHint, MARKET_LIMITS.subPriceHint);
    const cadence = typeof s.cadence === 'string' && SUB_CADENCES.has(s.cadence)
      ? (s.cadence as SubscriptionPlanSummary['cadence'])
      : 'weekly';
    if (title || summary || priceHint) {
      subscription = { title: title || 'Seasonal Share', cadence, priceHint, summary };
    }
  }

  const certifications = uniq(
    (Array.isArray(v.certifications) ? v.certifications : [])
      .map(String)
      .filter(c => CERT_SET.has(c)),
  ).slice(0, MARKET_LIMITS.certifications);

  const acceptsEbt = v.acceptsEbt === true;

  return {
    name: cleanLine(v.name, MARKET_LIMITS.name),
    tagline: cleanLine(v.tagline, MARKET_LIMITS.tagline),
    about: cleanText(v.about, MARKET_LIMITS.about),
    categories,
    offerings: cleanStringList(v.offerings, MARKET_LIMITS.offerings, MARKET_LIMITS.offeringLen),
    modes,
    city: cleanLine(v.city, MARKET_LIMITS.city),
    region: cleanLine(v.region, MARKET_LIMITS.region),
    country: cleanLine(v.country || 'US', MARKET_LIMITS.country) || 'US',
    pickupSheds,
    subscription: modes.includes('subscription') ? subscription : null,
    acceptsEbt,
    acceptsDoubleUp: acceptsEbt && v.acceptsDoubleUp === true,
    certifications,
    usePlajahStore: v.usePlajahStore === true,
    orderUrl: cleanHttpsUrl(v.orderUrl),
    subscriptionUrl: cleanHttpsUrl(v.subscriptionUrl),
    website: cleanHttpsUrl(v.website),
    contact: cleanLine(v.contact, MARKET_LIMITS.contact),
    promoteAcrossPlajah: v.promoteAcrossPlajah === true,
    safetyAck: v.safetyAck === true,
    listed: v.listed !== false,
  };
}

export function missingToListProducer(p: ProducerDraft): string[] {
  const missing: string[] = [];
  if (!p.name) missing.push('Add your farm, butcher, dairy, fishery, or nursery name.');
  if (!p.categories.length) missing.push('Choose at least one producer category.');
  if (!p.modes.length) missing.push('Choose at least one way buyers can work with you (pickup, subscription, or wholesale).');
  if (!p.city) missing.push('Add your city or local region.');
  if (!p.offerings.length) missing.push('List at least one crop, cut, catch, dairy item, herb, or spice.');
  if (!p.usePlajahStore && !p.orderUrl && !p.subscriptionUrl && !p.website && !p.contact) {
    missing.push('Add a direct way to reach or order from you (Plajah Store, order link, website, or public contact).');
  }
  if (!p.safetyAck) missing.push('Confirm the food-safety, licensing, and insurance statement.');
  return missing;
}

export function toPublicProducer(p: MarketProducer): PublicProducer | null {
  if (!p.listed || missingToListProducer(p).length > 0) return null;
  const { safetyAck: _s, listed: _l, termsVersion: _t, ...rest } = p;
  return { id: p.uid, ...rest };
}

export function parseMarketRequest(input: unknown): MarketRequestDraft {
  const v = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const categories = uniq(
    (Array.isArray(v.categories) ? v.categories : [])
      .map(String)
      .filter((c): c is ProducerCategory => CATEGORY_SET.has(c)),
  ).slice(0, MARKET_LIMITS.categories);

  return {
    title: cleanLine(v.title, MARKET_LIMITS.reqTitle),
    buyerName: cleanLine(v.buyerName, MARKET_LIMITS.name),
    buyerType: typeof v.buyerType === 'string' && BUYER_SET.has(v.buyerType) ? (v.buyerType as BuyerType) : 'restaurant',
    categories,
    itemsNeeded: cleanStringList(v.itemsNeeded, MARKET_LIMITS.reqItems, MARKET_LIMITS.offeringLen),
    qtyNote: cleanLine(v.qtyNote, MARKET_LIMITS.qtyNote),
    cadence: typeof v.cadence === 'string' && CADENCE_SET.has(v.cadence) ? (v.cadence as RequestCadence) : 'weekly',
    city: cleanLine(v.city, MARKET_LIMITS.city),
    region: cleanLine(v.region, MARKET_LIMITS.region),
    needBy: cleanLine(v.needBy, 24),
    details: cleanText(v.details, MARKET_LIMITS.reqDetails),
  };
}

export function missingForRequest(r: MarketRequestDraft): string[] {
  const missing: string[] = [];
  if (!r.title) missing.push('Add a short title for what you need.');
  if (!r.categories.length) missing.push('Pick at least one producer category.');
  if (!r.city) missing.push('Add your city so nearby producers can reply.');
  return missing;
}

export function parseMarketQuote(input: unknown): MarketQuoteDraft {
  const v = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const leadRaw = Number(v.leadDays);
  return {
    priceNote: cleanLine(v.priceNote, MARKET_LIMITS.quotePrice),
    leadDays: Number.isFinite(leadRaw) ? Math.max(0, Math.min(180, Math.round(leadRaw))) : 2,
    fulfillmentNote: cleanText(v.fulfillmentNote, MARKET_LIMITS.quoteNote),
    payLink: cleanHttpsUrl(v.payLink),
    contact: cleanLine(v.contact, MARKET_LIMITS.contact),
  };
}

export function categoryMeta(id: ProducerCategory) {
  return PRODUCER_CATEGORIES.find(c => c.id === id) ?? PRODUCER_CATEGORIES[0];
}
