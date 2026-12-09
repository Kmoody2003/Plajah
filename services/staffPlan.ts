// services/staffPlan.ts — what Plajah staff (platform admins) get, free of charge. Pure.
//
// Owner 2026-12-08: staff get the largest plan, never go through Stripe, and cloud generation draws on the
// company balance (services/genCloud/tiers.ts `staff` + COMPANY_OWNER). Who counts as staff is decided by
// services/platformAdmin.ts only.
// Plajah staff are NOT an organization's or business's admins/staff: those roles confer nothing here.
import type { PlajahPlusSubscription } from '../types';
import type { DrivePlan } from './drive/plans';

/** The largest Drive plan. */
export const STAFF_DRIVE_PLAN: DrivePlan = 'production_house';
export const STAFF_STORAGE_GB = 10 * 1024;

/**
 * Stand-in for a Plajah+ record so features that ask "are they subscribed?" say yes. Never stored: it has
 * no Stripe ids, supports no creator and mints no points.
 */
export function staffSubscription(uid: string, now: number = Date.now()): PlajahPlusSubscription {
  return {
    id: `staff_${uid}`, subscriberId: uid, stripeSubscriptionId: '', stripeCustomerId: '', tier: 3, status: 'active',
    isMorph: false, currentPeriodEnd: now + 365 * 86_400_000, cancelAtPeriodEnd: false,
    storageLimitGb: STAFF_STORAGE_GB, monthlyPoints: 0, createdAt: now, updatedAt: now, comp: 'staff',
  };
}
