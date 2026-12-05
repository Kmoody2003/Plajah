// Trainer profiles: the shapes and rules shared by the server and the screens. Pure, no I/O.
// Stored at trainerProfiles/{uid}. Only the server reads or writes that collection (no Firestore rule opens it),
// so identity results can't be forged from a browser.

export const SPECIALTIES = [
  'Strength', 'Cardio and endurance', 'Mobility and flexibility', 'Yoga', 'Pilates', 'Walking and running',
  'Sport performance', 'Older adults', 'Beginners', 'Weight management', 'Pre and postnatal', 'Adaptive fitness',
] as const;

export const FAITH_TRACKS = [
  { id: 'christian', label: 'Christian' },
  { id: 'catholic', label: 'Catholic' },
  { id: 'orthodox', label: 'Orthodox' },
] as const;
export type FaithTrack = typeof FAITH_TRACKS[number]['id'];

/** Bump when the wording of TRAINER_TERMS changes, so earlier agreement no longer counts. */
export const TERMS_VERSION = '2026-12-04';
export const TRAINER_TERMS = [
  'I am 18 or older.',
  'What I write here, including my certificates, is true.',
  'My services are my own. Plajah provides the software and does not employ or supervise me.',
  'I do not diagnose, treat or promise cures, and I will tell clients to check with their doctor.',
];

export const LIMITS = { name: 60, headline: 90, bio: 1200, city: 80, languages: 8, specialties: 6, certificates: 6, field: 80 };

export interface Certificate { issuer: string; title: string; number: string }

export interface TrainerDraft {
  displayName: string;
  headline: string;
  bio: string;
  specialties: string[];
  languages: string[];
  city: string;
  online: boolean;
  inPerson: boolean;
  faithTracks: FaithTrack[];
  certificates: Certificate[];
}

export type IdentityStatus = 'none' | 'started' | 'processing' | 'verified' | 'failed' | 'age_unconfirmed' | 'underage';

export interface Identity {
  status: IdentityStatus;
  sessionId?: string;
  /** First name and last initial from the ID, shown beside the badge so nobody can pose as someone else. */
  checkedName?: string;
  verifiedAt?: number;
  /** Times a new paid check was started, for the cap. */
  attempts?: number[];
  note?: string;
}

export interface TrainerProfile extends TrainerDraft {
  uid: string;
  published: boolean;
  suspended?: boolean;
  termsVersion?: string;
  identity: Identity;
  createdAt: number;
  updatedAt: number;
}

/** What anyone may see. No certificate numbers, no session ids, no attempt history. */
export interface PublicTrainer extends Omit<TrainerDraft, 'certificates'> {
  uid: string;
  idChecked: string;
  certificates: { issuer: string; title: string }[];
}

export const emptyDraft = (): TrainerDraft => ({
  displayName: '', headline: '', bio: '', specialties: [], languages: [], city: '',
  online: true, inPerson: false, faithTracks: [], certificates: [],
});

const clean = (v: unknown, max: number) =>
  // eslint-disable-next-line no-control-regex
  String(typeof v === 'string' ? v : '').replace(/[\u0000-\u0008\u000B-\u001F\u007F<>]/g, '').trim().slice(0, max);
const line = (v: unknown, max: number) => clean(v, max * 2).replace(/\s+/g, ' ').slice(0, max);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const unique = <T,>(items: T[]) => Array.from(new Set(items));

/** Whatever the client sent, reduced to a safe draft. Unknown fields (identity, published) are dropped. */
export function parseDraft(input: unknown): TrainerDraft {
  const v = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return {
    displayName: line(v.displayName, LIMITS.name),
    headline: line(v.headline, LIMITS.headline),
    bio: clean(v.bio, LIMITS.bio),
    specialties: unique(list(v.specialties).filter((s): s is string => (SPECIALTIES as readonly unknown[]).includes(s))).slice(0, LIMITS.specialties),
    languages: unique(list(v.languages).map(l => line(l, 30)).filter(Boolean)).slice(0, LIMITS.languages),
    city: line(v.city, LIMITS.city),
    online: v.online === true,
    inPerson: v.inPerson === true,
    faithTracks: unique(list(v.faithTracks).filter((t): t is FaithTrack => FAITH_TRACKS.some(f => f.id === t))),
    certificates: list(v.certificates).map(c => {
      const o = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
      return { issuer: line(o.issuer, LIMITS.field), title: line(o.title, LIMITS.field), number: line(o.number, LIMITS.field) };
    }).filter(c => c.issuer && c.title).slice(0, LIMITS.certificates),
  };
}

/** What still stands between this profile and the public directory, in words for the trainer. */
export function missingToPublish(p: Pick<TrainerProfile, keyof TrainerDraft | 'identity' | 'termsVersion' | 'suspended'>): string[] {
  const missing: string[] = [];
  if (p.suspended) missing.push('This profile was taken down. Contact Plajah support.');
  if (!p.displayName) missing.push('Add your name.');
  if (!p.headline) missing.push('Add a headline.');
  if (p.bio.length < 40) missing.push('Write at least 40 characters about yourself.');
  if (!p.specialties.length) missing.push('Pick at least one specialty.');
  if (!p.online && !p.inPerson) missing.push('Say whether you train online, in person, or both.');
  if (p.inPerson && !p.city) missing.push('Add the city where you train in person.');
  if (p.identity.status !== 'verified') missing.push('Finish the identity check.');
  if (p.termsVersion !== TERMS_VERSION) missing.push('Agree to the trainer statements.');
  return missing;
}

export function toPublic(p: TrainerProfile): PublicTrainer | null {
  if (!p.published || missingToPublish(p).length) return null;
  const { displayName, headline, bio, specialties, languages, city, online, inPerson, faithTracks } = p;
  return {
    uid: p.uid, displayName, headline, bio, specialties, languages, city, online, inPerson, faithTracks,
    idChecked: p.identity.checkedName || '',
    certificates: p.certificates.map(c => ({ issuer: c.issuer, title: c.title })),
  };
}

/** Age in whole years on the given day. */
export function ageOn(dob: { year: number; month: number; day: number }, now: number): number {
  const d = new Date(now);
  const had = d.getUTCMonth() + 1 > dob.month || (d.getUTCMonth() + 1 === dob.month && d.getUTCDate() >= dob.day);
  return d.getUTCFullYear() - dob.year - (had ? 0 : 1);
}

export interface StripeSession {
  id: string;
  status: string;
  url?: string | null;
  metadata?: Record<string, string> | null;
  last_error?: { code?: string; reason?: string } | null;
  verified_outputs?: { first_name?: string | null; last_name?: string | null; dob?: { year: number; month: number; day: number } | null } | null;
}

/** Turn Stripe's answer into what we keep. Without a readable birth date the check does not count (fail closed). */
export function identityFromSession(session: StripeSession, prior: Identity, now: number): Identity {
  const base: Identity = { sessionId: session.id, attempts: prior.attempts ?? [], status: 'started' };
  if (session.status === 'processing') return { ...base, status: 'processing' };
  if (session.status === 'canceled') return { ...base, status: 'failed', note: 'The check was cancelled.' };
  if (session.status === 'requires_input') {
    return session.last_error
      ? { ...base, status: 'failed', note: line(session.last_error.reason, 200) || 'The check did not pass.' }
      : base;
  }
  if (session.status !== 'verified') return base;
  const out = session.verified_outputs;
  if (!out?.dob) return { ...base, status: 'age_unconfirmed', note: 'Your ID passed, but your age could not be confirmed yet.' };
  if (ageOn(out.dob, now) < 18) return { ...base, status: 'underage', note: 'Trainers must be 18 or older.' };
  const first = line(out.first_name, 40);
  const initial = line(out.last_name, 40).charAt(0);
  return { ...base, status: 'verified', verifiedAt: now, checkedName: [first, initial && `${initial}.`].filter(Boolean).join(' ') };
}

export const MAX_CHECKS = 3;
export const CHECK_WINDOW_MS = 30 * 24 * 60 * 60_000;
