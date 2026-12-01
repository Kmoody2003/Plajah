// services/payments/creatorPicks.ts — changing which creators a Plajah+ member backs. Pure (no Stripe, no Firebase).
//
// Published rule (PlajahPlusLanding FAQ, HelpCenter): moving support away from a creator costs a one-time $2.99
// ("rebind"), and it is free when that creator can no longer be paid. Owner 2026-11-30 split creators: the same rule
// per change, and adding creators into empty slots is free (the share moves from Plajah to creators, nobody loses).
import { cleanCreatorPicks } from './saleFees';

export const CHANGE_FEE_CENTS = 299;

export interface CreatorChange {
  next: string[];
  added: string[];
  removed: string[];
  /** Removed creators who can still be paid: these make the change cost the fee. */
  chargeableRemovals: string[];
  feeCents: number;
  unchanged: boolean;
}

/** What a change from `current` to `requested` means, given the plan's limit and who can be paid now. */
export function planCreatorChange(current: string[], requested: unknown, max: number, selfUid: string, payable: (uid: string) => boolean): CreatorChange {
  const next = cleanCreatorPicks(requested, max, selfUid);
  const cur = [...new Set(current.filter(Boolean))];
  const added = next.filter(c => !cur.includes(c));
  const removed = cur.filter(c => !next.includes(c));
  const chargeableRemovals = removed.filter(c => payable(c));
  const unchanged = !added.length && !removed.length;
  return { next, added, removed, chargeableRemovals, feeCents: chargeableRemovals.length ? CHANGE_FEE_CENTS : 0, unchanged };
}

/** The creators a Plajah+ row backs today (split list, else the single bound creator). */
export function currentCreators(row: Record<string, any> | null | undefined): string[] {
  if (!row) return [];
  if (Array.isArray(row.creatorIds) && row.creatorIds.length) return row.creatorIds.map(String).filter(Boolean);
  return row.boundCreatorId ? [String(row.boundCreatorId)] : [];
}

/**
 * Subscription metadata for a set of creators. One creator keeps the direct Stripe route (their share is sent by
 * transfer_data); none or several go through the earnings ledger (recordCreatorSale splits it per creator).
 */
export function creatorMetadata(next: string[], direct: boolean): Record<string, string> {
  return {
    boundCreatorId: next[0] ?? '',
    creatorIds: next.length > 1 ? next.join(',') : '',
    isMorph: 'false',
    route: next.length === 1 && direct ? 'direct' : '',
  };
}
