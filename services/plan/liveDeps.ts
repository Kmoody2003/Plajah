// Plajah Plan — live server wiring (Firestore REST, org lookups, bell + email). Server only.
import { fsDelete, fsGetStrict, fsQueryStrict, fsSet, fsGet } from '../firebaseAdminRest';
import { activeMembership } from '../hqServerAccess';
import { createServerNotification, emailConfigured, lookupAuthUser, sendViaResend, appUrl, unsubUrl } from '../notify/emailNotifyServer';
import { renderEmail } from '../notify/emailNotifyCore';
import type { PlanOrgLookup, PlanStorage } from './sync';
import type { PlanNotifyDeps } from './notifyServer';
import type { PlanDigest } from './digest';

export const livePlanStore: PlanStorage = {
  get: fsGetStrict,
  set: fsSet,
  remove: fsDelete,
  query: async (collection, field, value, op = 'EQUAL') =>
    (await fsQueryStrict(collection, [{ field, value, op }], 2000)).map(r => ({ ...r.data, id: r.data.id ?? r.id })),
};

export const livePlanOrgs: PlanOrgLookup = {
  org: orgId => fsGetStrict(`organizations/${orgId}`),
  membership: (orgId, uid) => activeMembership(orgId, uid),
  orgsOf: async uid => (await fsQueryStrict('orgMemberships', [{ field: 'userId', value: uid }], 200))
    .filter(r => r.data.status === 'ACTIVE' && typeof r.data.orgId === 'string').map(r => String(r.data.orgId)),
};

async function emailDigest(uid: string, d: PlanDigest): Promise<boolean> {
  if (!emailConfigured()) return false;
  const [user, profile] = await Promise.all([lookupAuthUser(uid), fsGet(`users/${uid}`)]);
  const prefs = (profile?.notificationPrefs || {}) as Record<string, unknown>;
  if (!user?.email || user.disabled || prefs.email === false || prefs.emailPlanDigest === false) return false;
  const unsubscribe = unsubUrl(uid, 'plan');
  const mail = renderEmail({
    subject: d.title, heading: d.title, lines: d.lines, ctaLabel: 'Open your plan', ctaUrl: `${appUrl()}/?view=plan`,
    unsubscribeUrl: unsubscribe, footerNote: 'Your daily Plajah Plan digest. Change the time or turn it off in Plan → Feel.',
  });
  return sendViaResend(user.email, mail, unsubscribe);
}

export const livePlanNotify: PlanNotifyDeps = {
  store: livePlanStore,
  orgs: livePlanOrgs,
  bell: (toUid, n) => createServerNotification(toUid, n),
  email: emailDigest,
};
