// Who may see the draft pictures: admins, verified @plajah.com sign-ins, and listed testers.
import { isPlatformAdmin } from '../../../services/roleLens';

const STAFF_DOMAIN = '@plajah.com';

/**
 * `profile` is the Plajah user profile; `signedIn` is the Firebase auth user.
 * The domain rule reads only the auth user, and only a verified address: a typed
 * or unverified email proves nothing.
 */
export const isDraftViewer = (profile: any, signedIn: any, testerUids: string[] = []): boolean => {
  if (!profile) return false;
  if (isPlatformAdmin(profile, profile) || testerUids.includes(profile.uid)) return true;
  return !!signedIn?.emailVerified
    && signedIn.uid === profile.uid
    && String(signedIn.email ?? '').toLowerCase().endsWith(STAFF_DOMAIN);
};
