// services/payments/planStoreCopy.ts — what the Plajah store says about each plan. Pure.
// Every number is read from the source tables (Drive, sends, Plajah Cloud credits, the price catalog), so the store
// can never promise more than the plan grants. Owner rule: honest and direct — real outputs, no asterisks.
import { CATALOG, catalogItem, formatCents, type CatalogItem, type CatalogKind } from './planCatalog';
import { INCLUDED_BYTES, ORG_LOCATION_BYTES, addOnBySku, GiB, TiB, type DrivePlan } from '../drive/plans';
import { TRANSFER_POLICY } from '../drive/transfers';
import { PLAN_GRANTS, ORG_LOCATION_CREDITS, type PlanId } from '../genCloud/tiers';
import { CREDIT_PACKS } from '../genCloud/packs';
import { CANVAS_BRAND } from '../tela/telaBrand';

/** Credits per output, from services/genCloud/catalog.ts (Spark Image 4, Motion Lite 720p 13 per second). */
export const QUICK_IMAGE_CREDITS = 4;
export const VIDEO_720_CREDITS_PER_SEC = 13;

export const bytesLabel = (b: number) => (b >= TiB ? `${+(b / TiB).toFixed(1)} TB` : `${Math.round(b / GiB)} GB`);

/** "800 credits ≈ 200 quick images, or about 61 seconds of 720p video. Not both." */
export function creditsInOutputs(credits: number): string {
  if (!credits) return 'No cloud AI credits (on-device AI is free and unlimited).';
  const imgs = Math.floor(credits / QUICK_IMAGE_CREDITS);
  const secs = Math.floor(credits / VIDEO_720_CREDITS_PER_SEC);
  const video = secs >= 120 ? `about ${Math.floor(secs / 60)} minutes` : `about ${secs} seconds`;
  return `${credits.toLocaleString('en-US')} credits ≈ ${imgs.toLocaleString('en-US')} quick images, or ${video} of 720p video. Not both.`;
}

export interface PlanCard {
  sku: string;
  name: string;
  kind: CatalogKind;
  monthlyCents?: number;
  yearlyCents?: number;
  oneTimeCents?: number;
  unit?: string;
  tagline: string;
  includes: string[];
  /** Where the buyer must pick an org. */
  forOrg?: boolean;
  comingSoon?: boolean;
  /** Short status chip, e.g. "Early access". */
  badge?: string;
  /** Plain-language status shown on the card and at checkout. */
  notice?: string;
  /** Plajah+ creator support per month in cents. */
  creatorCents?: number;
}

const priceOf = (item: CatalogItem) => ({
  monthlyCents: item.prices.find(p => p.interval === 'month')?.unitAmountCents,
  yearlyCents: item.prices.find(p => p.interval === 'year')?.unitAmountCents,
  oneTimeCents: item.prices.find(p => !p.interval)?.unitAmountCents,
  unit: item.prices[0]?.unit,
});

function planLines(plan: DrivePlan & PlanId): string[] {
  const credits = PLAN_GRANTS[plan].monthlyCredits;
  const t = TRANSFER_POLICY[plan];
  return [
    `${bytesLabel(INCLUDED_BYTES[plan])} storage`,
    creditsInOutputs(credits) + (credits ? ' Each month.' : ''),
    `${bytesLabel(t.monthlyDownloadBytes)} of ad-free send downloads a month` + (t.adOverflowBytes ? `, then ${bytesLabel(t.adOverflowBytes)} more with an ad on the download page` : ''),
  ];
}

const TAGLINE: Record<string, string> = {
  spark: 'Back a creator you love.',
  glow: 'Back up to two creators, plus a little cloud AI.',
  nova: 'Back up to three creators, with more cloud AI.',
  all_access: 'Where cloud AI plans start. Back up to three creators.',
  studio_max: 'For full-time creators. Back up to five creators.',
  org: 'Non-profits, arts & culture and faith institutions. One shared pool for your team.',
  business: 'For businesses. Same tools, one shared pool for your team.',
  entity_plus: 'Your organization or business sells at 0% Plajah fee.',
  film_anywhere: 'One flat price, no per-seat fees. Release wherever you want.',
  film_plajah: 'Lower price when you release on Plajah.',
  film_fabula: 'Lowest price: release on Plajah and cut in Fabula.',
  district: 'Free for students, teachers and families. Districts pay per student.',
};

export function cardFor(item: CatalogItem): PlanCard {
  const base: PlanCard = { sku: item.sku, name: item.name, kind: item.kind, ...priceOf(item), tagline: TAGLINE[item.sku] || '', includes: [] };
  switch (item.kind) {
    case 'plus_plan': {
      const plan = item.planId as DrivePlan & PlanId;
      // Several creators split the share evenly (server.ts recordCreatorSale → one earning per creator).
      const many = (item.maxCreators ?? 1) > 1;
      return { ...base, creatorCents: item.creatorCents, includes: [
        many ? `${formatCents(item.creatorCents || 0)} a month goes to the creators you pick, split evenly across up to ${item.maxCreators}`
          : `${formatCents(item.creatorCents || 0)} a month goes to the creator you pick`,
        ...planLines(plan),
      ] };
    }
    case 'org_plan': {
      const loc = catalogItem(item.sku === 'business' ? 'business_location' : 'org_location');
      return { ...base, forOrg: true, includes: [
        ...planLines('org'),
        `Each extra location ${formatCents(loc?.prices[0]?.unitAmountCents || 0)}/mo adds ${bytesLabel(ORG_LOCATION_BYTES)} + ${ORG_LOCATION_CREDITS} credits`,
        'Credits and storage are shared by your admins and staff',
      ] };
    }
    case 'entity_plus':
      return { ...base, forOrg: true, includes: ['0% Plajah sales fee on your shop (5% without it)', 'Card processing is still charged by Stripe'] };
    case 'film':
      return { ...base, badge: 'Early access', notice: FILM_NOTICE, includes: [
        ...planLines('film'),
        'No per-seat fees. Crew sharing is being built during early access',
        'AI past your credits: credit packs, $10 per 1,000',
        ...(FILM_CONDITION[item.sku] ? [FILM_CONDITION[item.sku]] : []),
      ] };
    case 'district':
      return { ...base, forOrg: true, comingSoon: true, includes: ['$5 per student a year, $1,000 minimum (200 students)', 'Teachers and staff included', 'Students, teachers and families are always free', 'District sign-up by invoice is coming. Not for sale here yet.'] };
    case 'storage_addon': {
      const a = addOnBySku(item.sku);
      return { ...base, forOrg: a?.scope === 'org', tagline: a?.scope === 'org' ? 'Adds to your organization’s shared pool.' : 'Adds to your own Drive.',
        includes: [`+${bytesLabel(a?.bytes || 0)} storage`, 'Over your space, uploads pause. Going over never deletes your files.'] };
    }
    case 'downloads_topup':
      return { ...base, tagline: 'More ad-free send downloads for the rest of this month.', includes: ['+1 TB per unit, this calendar month only', 'Doesn’t roll over'] };
    case 'gpu_hours':
      return { ...base, comingSoon: true, tagline: 'Rent a cloud GPU by the hour for renders and training.', includes: ['Billed per hour used'] };
    default:
      return base;
  }
}

/** Owner 2026-11-30: say plainly that Film is early, while storage and credits work from day one. */
/** The conditions behind the lower Film prices (owner 2026-11-29), stated before purchase. */
const FILM_CONDITION: Record<string, string> = {
  film_plajah: 'This price is for productions released on Plajah within 12 months of wrap. If that doesn’t happen, the regular $149 price applies from then on. Nothing already paid is taken back.',
  film_fabula: 'This price is for productions edited in Fabula and released on Plajah within 12 months of wrap. If that doesn’t happen, the regular $149 price applies from then on. Nothing already paid is taken back.',
};

export const FILM_NOTICE = 'Plajah Film is in early, heavy development. Your storage and AI credits work right away, and the production tools are in active beta, so expect changes as we build.';

export interface StoreSection { id: string; title: string; blurb: string; cards: PlanCard[] }

const cards = (skus: string[]) => skus.map(s => catalogItem(s)).filter(Boolean).map(i => cardFor(i!));

export function storeSections(): StoreSection[] {
  return [
    { id: 'plus', title: 'Plajah+ for you', blurb: `Every plan backs the creator you pick. Chora Studio, ${CANVAS_BRAND}, Fabula, Stage, meetings and on-device AI come with all of them. Higher plans split your support across more creators.`, cards: cards(['spark', 'glow', 'nova', 'all_access', 'studio_max']) },
    { id: 'org', title: 'Organizations & businesses', blurb: 'One plan for the whole team. Pick the organization at checkout.', cards: cards(['org', 'business', 'entity_plus']) },
    { id: 'film', title: 'Plajah Film', blurb: 'One flat price for the whole crew. Cheaper when you release on Plajah. Early access: storage and AI credits work right away, and the production tools are in active beta.', cards: cards(['film_anywhere', 'film_plajah', 'film_fabula']) },
    { id: 'storage', title: 'Storage', blurb: 'Add space any time. Cancel and the space goes back. Your files stay.', cards: cards(CATALOG.filter(i => i.kind === 'storage_addon').map(i => i.sku)) },
    { id: 'credits', title: 'Credits & extras', blurb: 'Credit packs last 12 months. Top-ups are one-time, nothing renews.', cards: cards(['downloads_tb', 'gpu_standard', 'gpu_pro', 'gpu_max']) },
    { id: 'schools', title: 'Schools & districts', blurb: 'Free for every student, teacher and family. Districts pay per student.', cards: cards(['district']) },
  ];
}

/** Credit packs (Plajah Cloud), shown in the Credits section. */
export const creditPackCards = () => CREDIT_PACKS.map(p => ({
  id: p.id, name: p.name, priceCents: p.priceCents, bonusPct: p.bonusPct,
  line: creditsInOutputs(p.credits),
}));

/** Yearly saving vs 12 months of monthly. */
export const yearlySaving = (c: PlanCard) => (c.monthlyCents && c.yearlyCents ? c.monthlyCents * 12 - c.yearlyCents : 0);
