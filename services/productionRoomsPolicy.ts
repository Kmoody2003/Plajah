// services/productionRoomsPolicy.ts — Pure, side-effect-free policy, ID, scope resolution,
// and alert formatting rules for Production Rooms. Shared by routes/productionRooms.ts,
// services/hqServerAccess.ts, and client UI. Zero Firebase/Express imports so tests stay fast.

import type {
  ProductionRoom,
  ProductionRoomAlertLevel,
  ProductionRoomOwnerKind,
  ProductionRoomSubgroupKind,
  ProductionRoomVisibility,
} from '../types';

export type Row = Record<string, any>;

const slug = (value: string) =>
  String(value || '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);

/** Deterministic ID for an entity's default (ON by default, private & invite-only) Production Room. */
export function defaultProductionRoomId(
  ownerScopeKind: ProductionRoomOwnerKind,
  ownerScopeId: string,
  subgroupKind: ProductionRoomSubgroupKind = 'none',
  subgroupId?: string,
): string {
  const base = `pr_def_${ownerScopeKind}_${slug(ownerScopeId)}`;
  if (subgroupKind === 'none' || !subgroupId) return base;
  return `${base}_${subgroupKind}_${slug(subgroupId)}`.slice(0, 120);
}

export const productionRoomChatId = (roomId: string) => `prodroom_chat_${roomId}`.slice(0, 128);
export const productionRoomDefaultBoardId = (roomId: string) => `prodroom_board_${roomId}`.slice(0, 128);

export function defaultProductionRoomTitle(input: {
  ownerScopeKind: ProductionRoomOwnerKind;
  ownerLabel?: string;
  subgroupKind?: ProductionRoomSubgroupKind;
  subgroupLabel?: string;
}): string {
  if (input.subgroupKind && input.subgroupKind !== 'none' && input.subgroupLabel?.trim()) {
    return `${input.subgroupLabel.trim()} Production Room`;
  }
  if (input.ownerScopeKind === 'user') {
    return input.ownerLabel?.trim() ? `${input.ownerLabel.trim()} Production Room` : 'My Production Room';
  }
  if (input.ownerLabel?.trim()) return `${input.ownerLabel.trim()} Production Room`;
  return input.ownerScopeKind === 'business' ? 'Business Production Room' : 'Organization Production Room';
}

export function isOrgGovernanceAdmin(uid: string, org: Row | null | undefined): boolean {
  if (!uid || !org) return false;
  return org.creatorId === uid || (Array.isArray(org.itAdminUids) && org.itAdminUids.includes(uid));
}

export function isOrgLead(uid: string, org: Row | null | undefined): boolean {
  if (!uid || !org) return false;
  return isOrgGovernanceAdmin(uid, org) || (Array.isArray(org.admins) && org.admins.includes(uid));
}

export function isDepartmentMember(
  uid: string,
  deptId: string,
  org: Row | null | undefined,
  membership: Row | null | undefined,
): boolean {
  if (!uid || !deptId) return false;
  const ministries: Row[] = Array.isArray(org?.ministries) ? org.ministries : [];
  const dept = ministries.find(m => m?.id === deptId);
  if (dept && Array.isArray(dept.headUids) && dept.headUids.includes(uid)) return true;
  if (Array.isArray(org?.departmentUids?.[deptId]) && org.departmentUids[deptId].includes(uid)) return true;
  if (!membership || membership.status !== 'ACTIVE') return false;
  const ids = [
    ...(Array.isArray(membership.ministryIds) ? membership.ministryIds : []),
    ...(Array.isArray(membership.ministryRoles) ? membership.ministryRoles.map((r: Row) => r?.ministryId) : []),
  ];
  return ids.includes(deptId);
}

export interface ResolveRoomRosterInput {
  ownerScopeKind: ProductionRoomOwnerKind;
  ownerScopeId: string;
  ownerUid: string;
  subgroupKind: ProductionRoomSubgroupKind;
  subgroupId?: string;
  visibility: ProductionRoomVisibility;
  invitedUids?: string[];
  /** Organization doc when ownerScopeKind === 'org'. */
  org?: Row | null;
  /** Active orgMemberships rows when ownerScopeKind === 'org'. */
  orgMembers?: Row[];
  /** Merged businessPage + private/staff doc when ownerScopeKind === 'business'. */
  business?: Row | null;
  /** Classroom doc (classrooms/{id} or churchPrograms/{id}) when subgroupKind === 'classroom'. */
  classroom?: Row | null;
  /** Classroom private/roster doc when subgroupKind === 'classroom'. */
  classroomRoster?: Row | null;
}

export interface ResolvedRoomRoster {
  leadUids: string[];
  memberUids: string[];
  sourcesByUid: Record<string, Array<'OWNER' | 'LEAD' | 'ORG' | 'DEPARTMENT' | 'CLASSROOM' | 'BUSINESS_STAFF' | 'INVITED'>>;
}

/**
 * Computes the server-authoritative `leadUids` and `memberUids` for a Production Room.
 *
 * Isolation guarantee:
 * - When `visibility === 'INVITE_ONLY'` (the default), ONLY the owner, subgroup leads (e.g.,
 *   department head or classroom teacher), and explicitly invited users are in `memberUids`.
 *   Uninvited org admins/staff are NOT added to a private room's `memberUids` (though org
 *   owner / IT Admin retains explicit governance rights via `isOrgGovernanceAdmin`).
 * - When `visibility === 'SUBGROUP'`, every active member of that department or enrolled
 *   student of that classroom is added alongside leads & invites.
 * - When `visibility === 'ORG_MEMBERS'`, every active org member (or business staff seat)
 *   is added alongside leads & invites.
 * - When `visibility === 'PUBLIC'`, any signed-in user may view/join discussion via
 *   `canReadProductionRoom`, while `memberUids` remains the authorized contributor list
 *   (protecting the owner's allocated storage quota from uninvited uploads).
 */
export function resolveProductionRoomRoster(input: ResolveRoomRosterInput): ResolvedRoomRoster {
  const leads = new Set<string>();
  const members = new Set<string>();
  const sources = new Map<string, Set<'OWNER' | 'LEAD' | 'ORG' | 'DEPARTMENT' | 'CLASSROOM' | 'BUSINESS_STAFF' | 'INVITED'>>();

  const add = (
    uid: unknown,
    source: 'OWNER' | 'LEAD' | 'ORG' | 'DEPARTMENT' | 'CLASSROOM' | 'BUSINESS_STAFF' | 'INVITED',
    asLead = false,
  ) => {
    const clean = typeof uid === 'string' ? uid.trim() : '';
    if (!clean || clean.startsWith('emp_')) return;
    members.add(clean);
    if (asLead) leads.add(clean);
    let set = sources.get(clean);
    if (!set) { set = new Set(); sources.set(clean, set); }
    set.add(source);
  };

  // Owner always leads & belongs to the room.
  add(input.ownerUid, 'OWNER', true);

  if (input.ownerScopeKind === 'user') {
    add(input.ownerScopeId, 'OWNER', true);
  }

  if (input.ownerScopeKind === 'business' && input.business) {
    add(input.business.ownerId, 'OWNER', true);
    const staffUids: string[] = Array.isArray(input.business.staffUids) ? input.business.staffUids : [];
    const staffSeats: Row = input.business.staffSeats || {};
    for (const uid of staffUids) {
      const isManager = staffSeats[uid]?.role === 'MANAGER';
      if (input.visibility === 'ORG_MEMBERS' || input.visibility === 'SUBGROUP' || input.visibility === 'PUBLIC') {
        add(uid, 'BUSINESS_STAFF', isManager);
      }
    }
  }

  if (input.ownerScopeKind === 'org' && input.org) {
    const activeMembers = (input.orgMembers || []).filter(m => m?.status === 'ACTIVE' && typeof m.userId === 'string');

    if (input.subgroupKind === 'department' && input.subgroupId) {
      const ministries: Row[] = Array.isArray(input.org.ministries) ? input.org.ministries : [];
      const dept = ministries.find(m => m?.id === input.subgroupId);
      for (const h of Array.isArray(dept?.headUids) ? dept.headUids : []) add(h, 'LEAD', true);
      for (const m of activeMembers) {
        const isDeptLead = (Array.isArray(m.ministryRoles) ? m.ministryRoles : []).some(
          (r: Row) => r?.ministryId === input.subgroupId && /HEAD|ADMIN|DIRECTOR|LEAD/i.test(String(r?.roleKey || '')),
        );
        if (isDeptLead) add(m.userId, 'LEAD', true);
      }
      if (input.visibility === 'SUBGROUP' || input.visibility === 'ORG_MEMBERS' || input.visibility === 'PUBLIC') {
        for (const u of Array.isArray(input.org.departmentUids?.[input.subgroupId]) ? input.org.departmentUids[input.subgroupId] : []) {
          add(u, 'DEPARTMENT', false);
        }
        for (const m of activeMembers) {
          if (isDepartmentMember(String(m.userId), input.subgroupId, input.org, m)) {
            add(m.userId, 'DEPARTMENT', false);
          }
        }
      }
    } else if (input.subgroupKind === 'none') {
      // Org-level room: org creator always leads; org admins join when widened beyond INVITE_ONLY
      // (or if creator opened it for the org).
      add(input.org.creatorId, 'OWNER', true);
      if (input.visibility !== 'INVITE_ONLY') {
        for (const a of Array.isArray(input.org.admins) ? input.org.admins : []) add(a, 'LEAD', true);
      }
    }

    if (input.visibility === 'ORG_MEMBERS') {
      add(input.org.creatorId, 'OWNER', true);
      for (const a of Array.isArray(input.org.admins) ? input.org.admins : []) add(a, 'LEAD', true);
      for (const s of Array.isArray(input.org.staffUids) ? input.org.staffUids : []) add(s, 'ORG', false);
      for (const m of activeMembers) add(m.userId, 'ORG', false);
    }
  }

  if (input.subgroupKind === 'classroom' && input.classroom) {
    if (input.classroom.ownerId) add(input.classroom.ownerId, 'OWNER', true);
    for (const t of Array.isArray(input.classroom.teacherUids) ? input.classroom.teacherUids : []) add(t, 'LEAD', true);

    if (input.visibility === 'SUBGROUP' || input.visibility === 'ORG_MEMBERS' || input.visibility === 'PUBLIC') {
      const enrolled: string[] = [
        ...(Array.isArray(input.classroomRoster?.enrolledStudents) ? input.classroomRoster.enrolledStudents : []),
        ...(Array.isArray(input.classroom.studentUids) ? input.classroom.studentUids : []),
      ];
      for (const s of enrolled) add(s, 'CLASSROOM', false);
    }
  }

  for (const uid of input.invitedUids || []) add(uid, 'INVITED', false);

  const sourcesByUid: ResolvedRoomRoster['sourcesByUid'] = {};
  for (const [uid, set] of sources.entries()) sourcesByUid[uid] = Array.from(set);

  return {
    leadUids: Array.from(leads).sort(),
    memberUids: Array.from(members).sort(),
    sourcesByUid,
  };
}

/** Can this signed-in user open and view the room (and its assets/discussion)? */
export function canReadProductionRoom(
  uid: string,
  room: Pick<ProductionRoom, 'visibility' | 'ownerUid' | 'ownerScopeKind' | 'ownerScopeId' | 'memberUids' | 'leadUids'> | null | undefined,
  org?: Row | null,
): boolean {
  if (!uid || !room) return false;
  if (room.visibility === 'PUBLIC') return true;
  if (room.ownerUid === uid) return true;
  if (Array.isArray(room.memberUids) && room.memberUids.includes(uid)) return true;
  if (Array.isArray(room.leadUids) && room.leadUids.includes(uid)) return true;
  if (room.ownerScopeKind === 'org' && isOrgGovernanceAdmin(uid, org)) return true;
  return false;
}

/**
 * Can this signed-in user collaborate (upload files, record media against owner quota,
 * edit boards, post versions, request reviews)?
 * Note: PUBLIC viewers who are NOT members can view/chat/discuss but CANNOT burn owner storage.
 */
export function canCollaborateInProductionRoom(
  uid: string,
  room: Pick<ProductionRoom, 'ownerUid' | 'memberUids' | 'leadUids'> | null | undefined,
): boolean {
  if (!uid || !room) return false;
  if (room.ownerUid === uid) return true;
  if (Array.isArray(room.leadUids) && room.leadUids.includes(uid)) return true;
  return Array.isArray(room.memberUids) && room.memberUids.includes(uid);
}

/** Can this user change room scope/visibility, invite/remove people, rename, or archive? */
export function canManageProductionRoom(
  uid: string,
  room: Pick<ProductionRoom, 'ownerUid' | 'ownerScopeKind' | 'leadUids'> | null | undefined,
  org?: Row | null,
): boolean {
  if (!uid || !room) return false;
  if (room.ownerUid === uid) return true;
  if (Array.isArray(room.leadUids) && room.leadUids.includes(uid)) return true;
  if (room.ownerScopeKind === 'org' && isOrgGovernanceAdmin(uid, org)) return true;
  return false;
}

/** Governance access for reclaiming quota / auditing storage on org or business rooms. */
export function canGovernProductionRoomStorage(
  uid: string,
  room: Pick<ProductionRoom, 'ownerUid' | 'ownerScopeKind'> | null | undefined,
  owner?: Row | null,
): boolean {
  if (!uid || !room) return false;
  if (room.ownerUid === uid) return true;
  if (room.ownerScopeKind === 'org') return isOrgGovernanceAdmin(uid, owner);
  if (room.ownerScopeKind === 'business') return owner?.ownerId === uid;
  return false;
}

/** Can this user provision/open a room for a given target scope & subgroup? */
export function canProvisionRoomForScope(input: {
  uid: string;
  ownerScopeKind: ProductionRoomOwnerKind;
  ownerScopeId: string;
  subgroupKind: ProductionRoomSubgroupKind;
  subgroupId?: string;
  org?: Row | null;
  orgMembership?: Row | null;
  business?: Row | null;
  classroom?: Row | null;
  classroomRoster?: Row | null;
}): { allowed: boolean; isLead: boolean; ownerUid: string } {
  const { uid, ownerScopeKind, ownerScopeId, subgroupKind, subgroupId } = input;
  if (!uid) return { allowed: false, isLead: false, ownerUid: '' };

  if (ownerScopeKind === 'user') {
    if (subgroupKind === 'classroom' && input.classroom) {
      const isTeacher = input.classroom.ownerId === uid;
      const isStudent = (Array.isArray(input.classroomRoster?.enrolledStudents) ? input.classroomRoster.enrolledStudents : []).includes(uid);
      return { allowed: isTeacher || isStudent, isLead: isTeacher, ownerUid: String(input.classroom.ownerId || uid) };
    }
    const own = ownerScopeId === uid;
    return { allowed: own, isLead: own, ownerUid: uid };
  }

  if (ownerScopeKind === 'business') {
    if (!input.business) return { allowed: false, isLead: false, ownerUid: '' };
    const isOwner = input.business.ownerId === uid;
    const isStaff = Array.isArray(input.business.staffUids) && input.business.staffUids.includes(uid);
    const isManager = isStaff && input.business.staffSeats?.[uid]?.role === 'MANAGER';
    return { allowed: isOwner || isStaff, isLead: isOwner || isManager, ownerUid: String(input.business.ownerId || uid) };
  }

  if (ownerScopeKind === 'org') {
    if (!input.org) return { allowed: false, isLead: false, ownerUid: '' };
    const orgOwnerUid = String(input.org.creatorId || uid);
    const orgLead = isOrgLead(uid, input.org);
    if (subgroupKind === 'department' && subgroupId) {
      const ministries: Row[] = Array.isArray(input.org.ministries) ? input.org.ministries : [];
      const dept = ministries.find(m => m?.id === subgroupId);
      if (!dept) return { allowed: false, isLead: false, ownerUid: orgOwnerUid };
      const isHead = (Array.isArray(dept.headUids) ? dept.headUids : []).includes(uid)
        || (Array.isArray(input.orgMembership?.ministryRoles) ? input.orgMembership.ministryRoles : []).some(
          (r: Row) => r?.ministryId === subgroupId && /HEAD|ADMIN|DIRECTOR|LEAD/i.test(String(r?.roleKey || '')),
        );
      const inDept = isDepartmentMember(uid, subgroupId, input.org, input.orgMembership);
      return { allowed: orgLead || isHead || inDept, isLead: orgLead || isHead, ownerUid: orgOwnerUid };
    }
    if (subgroupKind === 'classroom' && input.classroom) {
      const isTeacher = (Array.isArray(input.classroom.teacherUids) ? input.classroom.teacherUids : []).includes(uid) || input.classroom.ownerId === uid;
      const isStudent = (Array.isArray(input.classroom.studentUids) ? input.classroom.studentUids : []).includes(uid);
      return { allowed: orgLead || isTeacher || isStudent, isLead: orgLead || isTeacher, ownerUid: orgOwnerUid };
    }
    const isMember = input.orgMembership?.status === 'ACTIVE' || (Array.isArray(input.org.staffUids) && input.org.staffUids.includes(uid));
    return { allowed: orgLead || isMember, isLead: orgLead, ownerUid: orgOwnerUid };
  }

  return { allowed: false, isLead: false, ownerUid: '' };
}

export type ProductionRoomAlertKind =
  | 'ASSET_UPLOADED'
  | 'ASSET_VERSION'
  | 'RECORDING_SAVED'
  | 'BOARD_CHECKPOINT'
  | 'REVIEW_REQUESTED'
  | 'INVITED'
  | 'LIVE_STARTED';

export interface ProductionRoomAlertInput {
  room: Pick<ProductionRoom, 'id' | 'title' | 'memberUids' | 'alertPrefs'>;
  kind: ProductionRoomAlertKind;
  actorUid: string;
  actorName: string;
  actorPhoto?: string;
  itemTitle: string;
  itemId?: string;
  tab?: 'CHAT' | 'ASSETS' | 'BOARD' | 'STAGE' | 'PEOPLE';
  /** Optional explicit recipient list (e.g. INVITED or REVIEW_REQUESTED); defaults to room.memberUids. */
  targetUids?: string[];
  /** Optional duration in seconds for RECORDING_SAVED. */
  durationSec?: number;
  /** Optional version number for ASSET_VERSION. */
  versionNumber?: number;
  /** Optional collapsed count when batching rapid uploads. */
  batchCount?: number;
}

export interface ProductionRoomNotificationDoc {
  userId: string;
  senderId: string;
  senderName: string;
  senderPhoto: string;
  type: 'CONTENT' | 'SYSTEM';
  title: string;
  message: string;
  targetId: string;
  link: string;
  isRead: boolean;
  timestamp: number;
  /** Server metadata for 60s upload collapse. */
  batchKey?: string;
}

export const ALERT_BATCH_WINDOW_MS = 60_000;

export function formatDurationShort(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export function buildProductionRoomLink(roomId: string, tab: 'CHAT' | 'ASSETS' | 'BOARD' | 'STAGE' | 'PEOPLE' = 'ASSETS', itemId?: string): string {
  return itemId ? `prodroom:${roomId}:${tab}:${itemId}` : `prodroom:${roomId}:${tab}`;
}

export function parseProductionRoomLink(link: string): {
  roomId: string;
  tab: 'CHAT' | 'ASSETS' | 'BOARD' | 'STAGE' | 'PEOPLE';
  itemId?: string;
} | null {
  if (!link || !link.startsWith('prodroom:')) return null;
  const parts = link.slice('prodroom:'.length).split(':');
  const roomId = parts[0]?.trim();
  if (!roomId) return null;
  const rawTab = (parts[1] || 'ASSETS').toUpperCase();
  const validTabs = new Set(['CHAT', 'ASSETS', 'BOARD', 'STAGE', 'PEOPLE']);
  const tab = (validTabs.has(rawTab) ? rawTab : 'ASSETS') as 'CHAT' | 'ASSETS' | 'BOARD' | 'STAGE' | 'PEOPLE';
  const itemId = parts[2]?.trim() || undefined;
  return { roomId, tab, itemId };
}

/** Builds notification payloads for all eligible room recipients (never the actor; honors alertPrefs). */
export function buildProductionRoomAlerts(
  input: ProductionRoomAlertInput,
  now = Date.now(),
): ProductionRoomNotificationDoc[] {
  const actorName = input.actorName.trim() || 'A teammate';
  const roomTitle = input.room.title.trim() || 'Production Room';
  const prefs: Record<string, ProductionRoomAlertLevel> = input.room.alertPrefs || {};
  const candidates = Array.from(new Set(input.targetUids ?? input.room.memberUids ?? []));

  const isHighPriority = input.kind === 'INVITED' || input.kind === 'REVIEW_REQUESTED';
  const recipients = candidates.filter(uid => {
    if (!uid || uid === input.actorUid) return false;
    const level = prefs[uid] || 'ALL';
    if (level === 'MUTED' && input.kind !== 'INVITED') return false;
    if (level === 'MENTIONS_AND_REVIEWS' && !isHighPriority) return false;
    return true;
  });

  const tab = input.tab || (
    input.kind === 'BOARD_CHECKPOINT' ? 'BOARD'
      : input.kind === 'LIVE_STARTED' ? 'STAGE'
        : input.kind === 'INVITED' ? 'CHAT'
          : 'ASSETS'
  );
  const link = buildProductionRoomLink(input.room.id, tab, input.itemId);
  const batchCount = input.batchCount && input.batchCount > 1 ? input.batchCount : 1;

  let title = roomTitle;
  let message = '';
  let type: 'CONTENT' | 'SYSTEM' = 'CONTENT';
  let batchKey: string | undefined;

  switch (input.kind) {
    case 'ASSET_UPLOADED':
      title = `New asset in ${roomTitle}`;
      message = batchCount > 1
        ? `${actorName} added ${batchCount} files (including "${input.itemTitle}") to ${roomTitle}.`
        : `${actorName} added "${input.itemTitle}" to ${roomTitle}.`;
      batchKey = `pr_upload:${input.room.id}:${input.actorUid}`;
      break;
    case 'ASSET_VERSION':
      title = `New version in ${roomTitle}`;
      message = `${actorName} uploaded v${input.versionNumber || 2} of "${input.itemTitle}" in ${roomTitle}.`;
      break;
    case 'RECORDING_SAVED': {
      const dur = formatDurationShort(input.durationSec);
      title = `New recording in ${roomTitle}`;
      message = dur
        ? `${actorName} saved a ${dur} recording ("${input.itemTitle}") in ${roomTitle}.`
        : `${actorName} saved recording "${input.itemTitle}" in ${roomTitle}.`;
      break;
    }
    case 'BOARD_CHECKPOINT':
      title = `Board updated in ${roomTitle}`;
      message = `${actorName} shared a new Tela board checkpoint ("${input.itemTitle}") in ${roomTitle}.`;
      break;
    case 'REVIEW_REQUESTED':
      title = `Review requested in ${roomTitle}`;
      message = `${actorName} requested your review on "${input.itemTitle}" in ${roomTitle}.`;
      break;
    case 'LIVE_STARTED':
      title = `Live session in ${roomTitle}`;
      message = `${actorName} started a live session in ${roomTitle}.`;
      type = 'SYSTEM';
      break;
    case 'INVITED':
      title = `Invited to ${roomTitle}`;
      message = `${actorName} added you to ${roomTitle}.`;
      type = 'SYSTEM';
      break;
  }

  return recipients.map(userId => ({
    userId,
    senderId: input.actorUid,
    senderName: actorName,
    senderPhoto: input.actorPhoto || '',
    type,
    title,
    message,
    targetId: input.itemId || input.room.id,
    link,
    isRead: false,
    timestamp: now,
    ...(batchKey ? { batchKey } : {}),
  }));
}
