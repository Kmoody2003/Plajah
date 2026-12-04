// Which lane answers (spec §1): desktop GPU → browser → Plajah+ cloud → no model. The tier comes from
// services/aria/ariaTier.ts (VerifiedAgentTier) — there is no second tier system.
import type { VerifiedAgentTier } from '../aria/ariaTier';
import type { GroundingLane } from './types';

export interface LaneFacts {
  /** The desktop app has a model on a GPU (services/ai/aiLane.ts `qualifies`). */
  desktopReady: boolean;
  /** The person has turned on the in-browser model. It is never started without that. */
  browserReady: boolean;
  /** Decided server-side. A client value only controls what the UI offers. */
  tier: VerifiedAgentTier;
  /** The cloud route exists in this build. False until spec step 5. */
  cloudBuilt: boolean;
  packLocalOnly: boolean;
  /** Yes to this pack, after seeing the cost and time estimate. */
  cloudConsent: boolean;
}

export interface LaneChoice {
  lane: GroundingLane;
  /** Plain words for the receipt. */
  why: string;
  /** Show the Plajah+ offer. Never switches lane by itself. */
  offerUpgrade: boolean;
}

export function chooseLane(f: LaneFacts): LaneChoice {
  const paid = f.tier !== 'FREE';
  if (f.desktopReady) return { lane: 'desktop', why: 'A model on this PC’s graphics card.', offerUpgrade: false };
  if (f.cloudBuilt && paid && f.cloudConsent && !f.packLocalOnly) {
    return { lane: 'plus-cloud', why: 'Plajah+ cloud, with your permission for this pack.', offerUpgrade: false };
  }
  const offerUpgrade = f.cloudBuilt && !paid && !f.packLocalOnly;
  if (f.browserReady) return { lane: 'browser', why: 'A small model inside this browser.', offerUpgrade };
  return { lane: 'no-model', why: 'No model: passages are found by search and quoted as they are.', offerUpgrade };
}
