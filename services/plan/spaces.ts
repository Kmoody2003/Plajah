// Plajah Plan — Spaces and who may use them (pure; the server loads the org + membership and asks here).
//
//   u_<uid>               personal Space: only that person
//   o:<orgId>             the whole organization: owner, IT Admins, Org Admins, staff, and active members
//   d:<orgId>:<deptId>    one department (an entry in organizations/{orgId}.ministries):
//                         its members/heads, the owner and IT Admins, and Org Admins — except Finance,
//                         which is its own members plus senior pastors and the finance/accounting lists.
// Follows the org permission model (memory: org-permission-model) and services/hqAccessPolicy.ts.

import { isFinanceDepartmentName, isInDepartment } from '../hqAccessPolicy';

type Row = Record<string, any>;

export type SpaceRef =
  | { kind: 'personal'; uid: string }
  | { kind: 'org'; orgId: string }
  | { kind: 'dept'; orgId: string; deptId: string };

export interface PlanSpace { id: string; kind: SpaceRef['kind']; name: string; orgId?: string; orgName?: string; deptId?: string; finance?: boolean }

const SEG = '[A-Za-z0-9_-]{1,128}';
const PERSONAL_RE = new RegExp(`^u_(${SEG})$`);
const ORG_RE = new RegExp(`^o:(${SEG})$`);
const DEPT_RE = new RegExp(`^d:(${SEG}):(${SEG})$`);

export const personalSpaceId = (uid: string) => `u_${uid}`;
export const orgSpaceId = (orgId: string) => `o:${orgId}`;
export const deptSpaceId = (orgId: string, deptId: string) => `d:${orgId}:${deptId}`;

export function parseSpace(id: unknown): SpaceRef | null {
  if (typeof id !== 'string') return null;
  let m = id.match(PERSONAL_RE); if (m) return { kind: 'personal', uid: m[1] };
  m = id.match(ORG_RE); if (m) return { kind: 'org', orgId: m[1] };
  m = id.match(DEPT_RE); if (m) return { kind: 'dept', orgId: m[1], deptId: m[2] };
  return null;
}
export const spaceOrgId = (id: string): string | null => { const s = parseSpace(id); return s && s.kind !== 'personal' ? s.orgId : null; };

const inList = (list: unknown, uid: string) => Array.isArray(list) && list.includes(uid);

/** May `uid` read and write tasks/projects in this Space? `org`/`membership` are needed for org and dept Spaces. */
export function canUseSpace(uid: string, space: SpaceRef, org: Row | null, membership: Row | null): boolean {
  if (!uid) return false;
  if (space.kind === 'personal') return space.uid === uid;
  if (!org) return false;
  const top = org.creatorId === uid || inList(org.itAdminUids, uid);
  if (top) return true;
  const active = membership?.status === 'ACTIVE';
  const isAdmin = inList(org.admins, uid);
  const isStaff = inList(org.staffUids, uid);
  if (space.kind === 'org') return active || isAdmin || isStaff;
  const dept = (org.ministries || []).find((m: Row) => m?.id === space.deptId);
  if (!dept) return false;
  const inDept = isInDepartment(uid, dept, org, membership);
  if (isFinanceDepartmentName(dept.name)) {
    return inDept || [org.seniorPastorUids, org.financeUids, org.accountingUids].some(l => inList(l, uid));
  }
  if (isAdmin) return true;
  return inDept && (active || isStaff);
}

/** Every shared Space in an org that `uid` may use, for the Space switcher. */
export function spacesInOrg(uid: string, orgId: string, org: Row, membership: Row | null): PlanSpace[] {
  const out: PlanSpace[] = [];
  const orgName = String(org.name || org.displayName || 'Organization');
  if (canUseSpace(uid, { kind: 'org', orgId }, org, membership)) out.push({ id: orgSpaceId(orgId), kind: 'org', name: orgName, orgId, orgName });
  for (const m of (org.ministries || []) as Row[]) {
    if (!m?.id) continue;
    if (canUseSpace(uid, { kind: 'dept', orgId, deptId: String(m.id) }, org, membership)) {
      out.push({ id: deptSpaceId(orgId, String(m.id)), kind: 'dept', name: String(m.name || 'Department'), orgId, orgName, deptId: String(m.id), ...(isFinanceDepartmentName(m.name) ? { finance: true } : {}) });
    }
  }
  return out;
}
