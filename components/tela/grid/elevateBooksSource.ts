// elevateBooksSource — plugs organizations' Elevate Books into Tela Grids (app side; imports Firebase).
//
// The Grid runtime asks this source which organizations the signed-in person may read the books
// of, and loads an org's ledger as read-only Books (services/books/elevateAdapter.ts). Permission is
// Elevate's own: VIEW_ACCOUNTING or MANAGE_ACCOUNTING (elevateCan), and Firestore rules still gate
// every read, so a shared workbook never shows figures to someone who can't see them in Elevate.

import { auth } from '../../../services/firebase';
import { fetchOrganization, fetchUserMemberships } from '../../../services/organizationService';
import { elevateCan } from '../../../services/elevateRoles';
import { loadBooks } from '../../../services/acctService';
import { loadOrgFinance } from '../../../services/orgFinance';
import { booksFromElevate, type BooksKind } from '../../../services/books';
import { registerOrgBooksSource } from './runtime';
import type { Organization, OrgMembership } from '../../../types';

const kindOf = (org: Organization): BooksKind =>
  org.orgType === 'CHURCH' || org.orgType === 'RELIGIOUS' ? 'church' : org.orgType === 'NONPROFIT' || org.orgType === 'CULTURAL' ? 'nonprofit' : 'business';

async function readableOrgs(): Promise<{ org: Organization; membership: OrgMembership | null }[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) return [];
  const memberships = await fetchUserMemberships(uid).catch(() => [] as OrgMembership[]);
  const out: { org: Organization; membership: OrgMembership | null }[] = [];
  await Promise.all(memberships.map(async m => {
    const org = await fetchOrganization(m.orgId).catch(() => null);
    if (org && (elevateCan(m, org, 'VIEW_ACCOUNTING') || elevateCan(m, org, 'MANAGE_ACCOUNTING'))) out.push({ org, membership: m });
  }));
  return out.sort((a, b) => a.org.name.localeCompare(b.org.name));
}

registerOrgBooksSource({
  async listOrgs() {
    return (await readableOrgs()).map(({ org }) => ({ id: org.id, name: org.name }));
  },
  async load(orgId: string) {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Sign in to see this organization’s books.');
    const org = await fetchOrganization(orgId);
    if (!org) throw new Error('That organization couldn’t be found.');
    const memberships = await fetchUserMemberships(uid).catch(() => [] as OrgMembership[]);
    const m = memberships.find(x => x.orgId === orgId) ?? null;
    if (!(elevateCan(m, org, 'VIEW_ACCOUNTING') || elevateCan(m, org, 'MANAGE_ACCOUNTING'))) {
      throw new Error(`You don’t have access to ${org.name}’s books. A finance lead can grant “View accounting” in Elevate.`);
    }
    const [snap, fin] = await Promise.all([loadBooks(orgId), loadOrgFinance(orgId)]);
    if (snap.errors.length && !snap.journals.length) throw new Error(`Couldn’t read ${org.name}’s books (${snap.errors[0]}).`);
    return booksFromElevate(
      { accounts: snap.accounts, journals: snap.journals, loadedAt: snap.loadedAt, errors: snap.errors },
      { id: org.id, name: org.name, kind: kindOf(org), funds: org.givingFunds ?? [], fiscalYearStartMonth: fin?.financeSettings?.fiscalYearStartMonth || 1 },
    );
  },
  openFinanceHub(orgId: string) {
    // The org's Elevate home (Finance is one tap from there); App.tsx owns this event.
    window.dispatchEvent(new CustomEvent('plajah:open-elevate-gateway', { detail: { orgKey: orgId, mode: 'home' } }));
  },
});
