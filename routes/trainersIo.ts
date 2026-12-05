// The real store and Stripe Identity calls behind routes/trainers.ts.

import { fsCommit, fsGetUser, fsGetVersioned } from '../services/firebaseAdminRest';
import { fsQueryStrict } from '../services/safety/safetyServerIo';
import { isMinorAccount } from './openPublish';
import type { StripeSession, TrainerProfile } from '../services/trainers/profile';
import type { TrainerStore, TrainersRouterDeps } from './trainers';

const COLLECTION = 'trainerProfiles';

export const trainerStore: TrainerStore = {
  async load(uid) {
    const found = await fsGetVersioned(`${COLLECTION}/${uid}`);
    return found ? { data: found.data as TrainerProfile, version: found.updateTime } : null;
  },
  async save(uid, data, version) {
    const clean = JSON.parse(JSON.stringify(data)); // drops undefined, which Firestore refuses
    const out = await fsCommit([{ path: `${COLLECTION}/${uid}`, data: clean, ...(version ? { updateTime: version } : { mustNotExist: true }) }]);
    return out.ok;
  },
  async listPublished() {
    const rows = await fsQueryStrict(COLLECTION, { where: [{ field: 'published', op: 'EQUAL', value: true }], limit: 200 });
    return rows.map(row => row.data as TrainerProfile);
  },
};

/**
 * Stripe Identity. The birth date is only readable with a restricted key (STRIPE_IDENTITY_KEY, with
 * "Identity Verification Results" read access); without it every check ends as age_unconfirmed.
 */
export function stripeIdentity(getStripe: () => any, restricted: () => any | null): TrainersRouterDeps['identity'] {
  return {
    async create(uid, returnUrl) {
      return await getStripe().identity.verificationSessions.create({
        type: 'document',
        options: { document: { require_matching_selfie: true } },
        metadata: { uid, purpose: 'trainer_profile' },
        return_url: returnUrl,
      }) as StripeSession;
    },
    async retrieve(sessionId) {
      const full = restricted();
      if (full) {
        return await full.identity.verificationSessions.retrieve(sessionId, { expand: ['verified_outputs', 'verified_outputs.dob'] }) as StripeSession;
      }
      return await getStripe().identity.verificationSessions.retrieve(sessionId, { expand: ['verified_outputs'] }) as StripeSession;
    },
  };
}

export const trainerIsMinor = async (uid: string) => isMinorAccount(await fsGetUser(uid));
