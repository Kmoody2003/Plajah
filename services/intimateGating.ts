import type { UserProfile, ChatRoom } from '../types';
import { updateUserProfile, deleteChatRoom, updateRoomIntimate } from './backendService';
import { deleteDiary } from './couplesDiary';
import { isPartneredStatus, canHaveRelationshipStatus, relationshipIneligibleReason, partnerConfirmed } from './relationships';
import { deleteField } from 'firebase/firestore';

// ─────────────────────────────────────────────────────────────────────────
// Intimate Mode — gating & enrollment (Phase 2)
//
// Enforces the user's rules: 18+ only, opt-in enrollment (OFF by default),
// 1:1 private DMs only (never org/group), one active partner at a time, and
// "call it off" which permanently deletes the thread + diary for both.
//
// Profile fields (intimateEnrolled/intimateEnrolledAt/dateOfBirth/
// intimatePartnerUid) now live on UserProfile in types.ts.
// ─────────────────────────────────────────────────────────────────────────

export type IntimateProfile = UserProfile;

export const MIN_AGE = 18;
const YEAR_MS = 365.25 * 24 * 60 * 60 * 1000;

/** Whole-years age from a unix-ms date of birth. */
export function ageFromDob(dobMs: number): number {
  return Math.floor((Date.now() - dobMs) / YEAR_MS);
}

/** Education / school-professional accounts NEVER get Nibbles while in education mode.
 *  Covers students, school-provisioned children, and teachers while on their Teacher profile.
 *  If a teacher switches to their Personal profile (e.g. FAN/PARENT/ARTIST), they are on a personal account. */
export function isEducationAccount(p?: IntimateProfile | null): boolean {
  if (!p) return false;
  const t = (p as any).accountType;
  if (t === 'STUDENT' || t === 'TEACHER' || t === 'CHILD') return true;
  if (p.isStudent || p.isTeacher || p.isChild) return true;
  if ((p as any).childState === 'SCHOOL_PROVISIONED' || (p as any).provisionedByTeacherUid) return true;
  if ((p as any).isSchoolAdmin) return true;
  return false;
}

/** A minor or non-personal account can never use intimate mode, regardless of enrollment. */
export function isBlockedMinor(p?: IntimateProfile | null): boolean {
  if (!p) return true;
  if (p.isChild || p.accountType === 'CHILD') return true;
  if (isEducationAccount(p)) return true; // Nibbles is strictly forbidden for education accounts
  if (!canHaveRelationshipStatus(p)) return true; // Only personal accounts can have relationship status / Nibbles
  if (typeof p.dateOfBirth === 'number' && ageFromDob(p.dateOfBirth) < MIN_AGE) return true;
  return false;
}

/** Eligible = adult personal account (verified DOB, 18+), not a child/non-personal account, and enrolled (opt-in). */
export function isIntimateEligible(p?: IntimateProfile | null): boolean {
  if (!p) return false;
  if (isBlockedMinor(p)) return false;
  if (typeof p.dateOfBirth !== 'number') return false; // must have provided DOB
  if (ageFromDob(p.dateOfBirth) < MIN_AGE) return false;
  return !!p.intimateEnrolled;
}

/** A human-readable reason a user can't enable Nibbles (or null if they can). */
export function ineligibilityReason(p?: IntimateProfile | null): string | null {
  if (!p) return 'Sign in to use Nibbles.';
  if (p.isChild || p.accountType === 'CHILD') return 'Nibbles is for adult personal accounts only.';
  if (isEducationAccount(p)) return 'Nibbles is not available on education accounts. Teachers must switch to their personal profile.';
  const relIneligible = relationshipIneligibleReason(p);
  if (relIneligible) return relIneligible;
  if (typeof p.dateOfBirth !== 'number') return 'Confirm your age to use Nibbles.';
  if (ageFromDob(p.dateOfBirth) < MIN_AGE) return 'Nibbles is 18+ only.';
  if (!p.intimateEnrolled) return 'Join Nibbles to turn it on.';
  return null;
}

// --- Who can SEE Nibbles at all -------------------------------------------
// Nibbles is personal-space only. It never appears in Elevate, Business, Academic or Creative
// spaces, in org/production/classroom chats, or for anyone who isn't in one of two pairings:
//   1. A confirmed couple: both people have a partnered status (dating/engaged/married/partners)
//      AND each has linked the other on their profile.
//   2. Two people who BOTH have their status set to "It's complicated" (any such pair).
// Even then it only turns on when BOTH people agree in that DM (nibblesConsent on the room).

/** Rooms that belong to an org / production / classroom never carry Nibbles. */
const NON_PERSONAL_WORKSPACES = new Set(['ORGANIZATION', 'PRODUCTION', 'CLASSROOM_MEETING', 'CLASSROOM']);

export type NibblesPairing = 'COUPLE' | 'COMPLICATED';

/** Which pairing (if any) lets these two people use Nibbles together. */
export function nibblesPairing(me?: IntimateProfile | null, partner?: IntimateProfile | null): NibblesPairing | null {
  if (!me || !partner || me.uid === partner.uid) return null;
  if (isBlockedMinor(me) || isBlockedMinor(partner)) return null;
  if (me.relationshipStatus === 'COMPLICATED' && partner.relationshipStatus === 'COMPLICATED') return 'COMPLICATED';
  if (isPartneredStatus(me.relationshipStatus) && isPartneredStatus(partner.relationshipStatus)
    && partnerConfirmed(me, partner)) return 'COUPLE';
  return null;
}

export interface NibblesContext {
  /** Active persona/space. Only 'personal' shows Nibbles. */
  personaKey?: string;
  /** False when chat is embedded in a non-personal surface (e.g. Elevate's Communications hub). */
  surfaceAllowsNibbles?: boolean;
}

/** Should the Nibbles control even be shown for this room? (Hidden entirely otherwise.) */
export function nibblesAvailable(
  room: ChatRoom,
  me: IntimateProfile | null | undefined,
  partner: IntimateProfile | null | undefined,
  ctx: NibblesContext = {},
): boolean {
  if (ctx.surfaceAllowsNibbles === false) return false;
  if ((ctx.personaKey || 'personal') !== 'personal') return false;
  if (!isPrivateDM(room)) return false;
  const r = room as any;
  const ws = r.workspaceType || '';
  if (ws && NON_PERSONAL_WORKSPACES.has(ws)) return false;
  if (r.orgId || r.productionId || r.classroomId) return false;
  if (r.nibblesEnabled === false) return false;
  if (me && !canHaveRelationshipStatus(me, ctx.personaKey)) return false;
  return nibblesPairing(me, partner) !== null;
}

/** uids that have agreed to Nibbles in this room. */
export function nibblesConsents(room: ChatRoom): string[] {
  const c = (room as any).nibblesConsent as Record<string, unknown> | undefined;
  return c ? Object.keys(c).filter(k => !!c[k]) : [];
}

/** True once both people in the DM have agreed. */
export function bothConsented(room: ChatRoom): boolean {
  const agreed = new Set(nibblesConsents(room));
  return isPrivateDM(room) && room.participants.every(u => agreed.has(u));
}

/**
 * The relationship gate: either a confirmed couple (both partnered, linked to each other) or two
 * people who are both set to "It's complicated". Both must be personal accounts.
 */
export function relationshipReason(
  me?: IntimateProfile | null,
  partner?: IntimateProfile | null,
  otherUid?: string,
): string | null {
  if (!me) return 'Sign in to use Nibbles.';
  const myIneligible = relationshipIneligibleReason(me);
  if (myIneligible) return myIneligible;
  if (partner && !canHaveRelationshipStatus(partner)) {
    return 'Relationship status and Nibbles are only available between personal accounts.';
  }
  if (partner && nibblesPairing(me, partner)) return null;
  if (me.relationshipStatus === 'COMPLICATED') return 'With "It\'s complicated", Nibbles only works with someone whose status is also "It\'s complicated".';
  if (!isPartneredStatus(me.relationshipStatus)) return 'Nibbles is only for people in a relationship (or set to "It\'s complicated").';
  if (!me.relationshipPartnerUid) return 'Link your spouse or partner on your profile to use Nibbles.';
  if (otherUid && me.relationshipPartnerUid !== otherUid) return 'Nibbles only works with the partner linked on your profile.';
  if (partner && partner.relationshipPartnerUid && partner.relationshipPartnerUid !== me.uid) {
    return 'This person is linked with someone else.';
  }
  return 'Your partner needs to confirm the link on their profile first.';
}

/** Intimate mode is allowed ONLY on a 1:1 private DM (never org/group/live). */
export function isPrivateDM(room: ChatRoom): boolean {
  return room.type === 'PRIVATE' && Array.isArray(room.participants) && room.participants.length === 2;
}

/** The user's current intimate partner uid, if any. */
export function activePartnerUid(p?: IntimateProfile | null): string | null {
  return (p?.intimatePartnerUid as string) || null;
}

/** Enroll (opt-in): verify 18+ from the supplied DOB, then persist the flags. */
export async function enrollIntimate(uid: string, dobMs: number): Promise<void> {
  if (ageFromDob(dobMs) < MIN_AGE) throw new Error('You must be 18 or older to enroll.');
  await updateUserProfile(uid, {
    dateOfBirth: dobMs,
    intimateEnrolled: true,
    intimateEnrolledAt: Date.now(),
  });
}

/** Leave the program (keeps DOB; just clears the opt-in). */
export async function unenrollIntimate(uid: string): Promise<void> {
  await updateUserProfile(uid, { intimateEnrolled: false });
}

export interface BeginResult { ok: boolean; reason?: string; waiting?: boolean }

/**
 * Attempt to turn intimate mode ON for a room. Enforces: my eligibility, the
 * partner not being a blocked minor, 1:1-DM-only, and single-active partner
 * (I can't already be intimate with someone else). Sets MY partner link + the
 * shared room flag. (The partner's own link is set when they engage; stale
 * links self-heal via reconcileStalePartner.)
 */
export async function beginIntimate(
  room: ChatRoom,
  me: IntimateProfile,
  partner: IntimateProfile | null,
  otherUid: string,
  skipEligibility = false, // set true right after enrollment (profile prop briefly stale)
): Promise<BeginResult> {
  if (!skipEligibility) {
    const reason = ineligibilityReason(me);
    if (reason) return { ok: false, reason };
  }
  if (!isPrivateDM(room)) return { ok: false, reason: 'Nibbles only works in a 1:1 direct message.' };
  if (partner && isBlockedMinor(partner)) return { ok: false, reason: 'This person cannot use Nibbles.' };
  // Relationship gate — must have this person linked as your partner on your profile.
  const relReason = relationshipReason(me, partner, otherUid);
  if (relReason) return { ok: false, reason: relReason };
  const pairing = nibblesPairing(me, partner);
  // Couples: one Nibbles connection at a time. "It's complicated" can agree with any
  // other "It's complicated" person, so there is no single-partner lock there.
  if (pairing === 'COUPLE') {
    const current = activePartnerUid(me);
    if (current && current !== otherUid) {
      return { ok: false, reason: 'You can only have one Nibbles connection at a time. End the current one first.' };
    }
  }
  // Mutual agreement: record MY yes. It only turns on once the other person has said yes too.
  const theyAgreed = nibblesConsents(room).includes(otherUid);
  if (pairing === 'COUPLE') await updateUserProfile(me.uid, { intimatePartnerUid: otherUid });
  await updateRoomIntimate(room.id, {
    nibblesConsent: { [me.uid]: true },
    ...(theyAgreed ? { isIntimate: true } : {}),
  });
  return theyAgreed ? { ok: true } : { ok: true, waiting: true };
}

/** Pause intimate mode without deleting anything (keeps thread + diary). Withdraws MY yes,
 *  so turning it back on needs both people to agree again. */
export async function pauseIntimate(roomId: string, myUid?: string): Promise<void> {
  await updateRoomIntimate(roomId, {
    isIntimate: false,
    ...(myUid ? { nibblesConsent: { [myUid]: deleteField() } } : {}),
  });
}

/**
 * "Call it off" — permanently end the connection: clears MY partner link,
 * deletes the shared diary AND the entire DM thread (messages + room) for both.
 * The other user's stale partner link self-heals on their next load.
 */
export async function callItOff(roomId: string, myUid: string): Promise<void> {
  await updateUserProfile(myUid, { intimatePartnerUid: null });
  await deleteDiary(roomId).catch(() => {});
  await deleteChatRoom(roomId).catch(() => {});
}

/**
 * Self-heal: if I still point at a partner but the intimate DM with them is
 * gone or no longer intimate, clear my stale link so single-active frees up.
 * Call on chat mount with my profile + my current rooms.
 */
export async function reconcileStalePartner(me: IntimateProfile, rooms: ChatRoom[]): Promise<void> {
  const partner = activePartnerUid(me);
  if (!partner) return;
  const live = rooms.some(r => isPrivateDM(r) && r.isIntimate && r.participants.includes(partner));
  if (!live) {
    await updateUserProfile(me.uid, { intimatePartnerUid: null }).catch(() => {});
  }
}
