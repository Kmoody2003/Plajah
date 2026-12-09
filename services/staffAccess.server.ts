// services/staffAccess.server.ts — "is this uid Plajah staff?" for routes that only have a uid. SERVER ONLY.
//
// Same rule as services/platformAdmin.ts: an admins/{uid} record, or a proven owner/extra admin address
// read from Firebase Auth (never from the editable users profile).
import { fsGet } from './firebaseAdminRest';
import { lookupAuthUser } from './notify/emailNotifyServer';
import { isVerifiedAdmin } from './platformAdmin';

const TTL = 5 * 60_000;
const cache = new Map<string, { staff: boolean; at: number }>();

export async function isStaffUid(uid: string): Promise<boolean> {
  if (!uid) return false;
  const hit = cache.get(uid);
  if (hit && Date.now() - hit.at < TTL) return hit.staff;
  try {
    const [doc, auth] = await Promise.all([fsGet(`admins/${uid}`), lookupAuthUser(uid)]);
    const staff = !auth?.disabled && isVerifiedAdmin({
      email: auth?.email, emailVerified: auth?.mailboxProven === true, isAdminDoc: !!doc,
      extraAdminEmails: process.env.PLATFORM_ADMIN_EMAILS || process.env.ARIA_VOICE_ADMIN_EMAILS,
    });
    // A failed lookup is not remembered, so staff aren't locked out for five minutes by one bad read.
    if (doc || auth) cache.set(uid, { staff, at: Date.now() });
    if (cache.size > 5000) cache.clear();
    return staff;
  } catch { return false; }
}
