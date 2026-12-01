// services/payments/plusSplit.ts — who gets paid from one Plajah+ charge that backs several creators.
//
// Plajah never holds a creator's share. Each charge is decided on its own:
//   payable now  → their share goes out by transfer tied to this charge (source_transaction), straight away.
//   can't be paid (no payouts, or a collaborator without payouts) → left out of this charge; the others split it.
//   nobody payable → the whole creator share is refunded to the member.
// A check that errored ('unknown') keeps the creator in: a Stripe or Firestore blip must not take their money away.
import { splitEvenly } from './saleFees';

export type PayableState = 'yes' | 'no' | 'unknown';

export interface PlusSplitPart { uid: string; /** position in the member's picks: keeps sale ids stable (`_c<index>`) */ index: number; shareCents: number; grossCents: number }
export interface PlusSplitPlan { parts: PlusSplitPart[]; dropped: string[]; refundCents: number }

export function planPlusSplit(ids: string[], states: PayableState[], creatorTotalCents: number, grossCents: number): PlusSplitPlan {
  const keep = ids.map((uid, index) => ({ uid, index })).filter((_, i) => states[i] !== 'no');
  const dropped = ids.filter((_, i) => states[i] === 'no');
  if (!keep.length) return { parts: [], dropped, refundCents: Math.max(0, Math.round(creatorTotalCents)) };
  const shares = splitEvenly(creatorTotalCents, keep.length);
  const gross = splitEvenly(grossCents, keep.length);
  return { parts: keep.map((k, i) => ({ ...k, shareCents: shares[i], grossCents: gross[i] })), dropped, refundCents: 0 };
}

/** The stored decision for one charge, so a re-sent webhook pays exactly what the first delivery decided. */
export function parsePlusSplitPlan(raw: unknown): PlusSplitPlan | null {
  try {
    const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!p || !Array.isArray(p.parts) || !Array.isArray(p.dropped)) return null;
    const parts = p.parts.filter((x: any) => x && typeof x.uid === 'string' && Number.isInteger(x.index) && x.shareCents >= 0 && x.grossCents >= 0);
    return { parts, dropped: p.dropped.filter((d: unknown) => typeof d === 'string'), refundCents: Math.max(0, Number(p.refundCents) || 0) };
  } catch { return null; }
}
