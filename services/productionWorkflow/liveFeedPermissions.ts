// services/productionWorkflow/liveFeedPermissions.ts
// Strict permission gate + discovery + capture for live stream feeds included in
// Stage MultiCorder or Fabula Workflows.
//
// POLICY (non-negotiable, enforced before listing-for-record AND before starting capture):
//   A user can ONLY record:
//     1. Their OWN live stream feeds (user account live stream, their own Reello live stream,
//        or their own Plajah TV / FAST channel), OR
//     2. Live feeds belonging to an Organization (or Org Department) they are part of AND hold
//        content/recording permission (`OWNER`, `ADMIN`, `STAFF`, `MODERATOR`, `MANAGE_CONTENT`,
//        `POST_AS_ORG`, or explicit org/IT-admin ownership — plus department scope check), OR
//     3. Live feeds belonging to a Group / Club they are part of AND hold recording permission
//        (group owner/creator, admin/moderator/head, explicit `recordAllowedUids`, or
//        `allowMemberRecording === true` while an active member).
//   All other feeds (another user's personal stream, or an org/group without membership or
//   permission) are strictly DENIED.

import { orgCan, isOrgOwner } from '../orgPermissions';
import { canPostToDepartment } from '../reello/orgChannelsCore';
import { isFeedLive } from '../liveFeedLiveness';
import { getAppOutputStream } from '../mediaEngine/bridge';
import type { Organization, OrgMembership } from '../../types';

export type LiveFeedOrigin = 'user-account' | 'reello' | 'plajah-tv';

export interface GroupRecordContext {
  id: string;
  name?: string;
  creatorId?: string;
  ownerId?: string;
  admins?: string[];
  moderatorUids?: string[];
  headUids?: string[];
  memberUids?: string[];
  /** Explicit per-user recording allowlist for this group/club. */
  recordAllowedUids?: string[];
  /** Opt-in flag allowing all active members of this group to record its live feeds. */
  allowMemberRecording?: boolean;
}

export interface LiveFeedDescriptor {
  id: string;
  streamId?: string;
  title: string;
  origin: LiveFeedOrigin;
  /** Account UID that owns this feed or channel. */
  ownerId: string;
  ownerName?: string;
  /** Organization scoping (for Org / Church / Business Reello or Plajah TV feeds). */
  orgId?: string;
  orgName?: string;
  departmentId?: string;
  /** Group / Club scoping. */
  clubId?: string;
  groupId?: string;
  groupName?: string;
  /** Plajah TV guide channel number, when applicable. */
  channelNumber?: number;
  /** Playback or virtual bus locator for capture. */
  playbackUrl?: string;
  hlsUrl?: string;
  virtualChannelId?: string;
  isLive: boolean;
  thumbnailUrl?: string;
}

export interface LiveFeedRecordActor {
  uid: string | null | undefined;
  organizations?: Array<Pick<Organization, 'id' | 'name' | 'creatorId' | 'admins' | 'itAdminUids' | 'seniorPastorUids' | 'ministries'> & { accountUid?: string }>;
  memberships?: OrgMembership[];
  groups?: GroupRecordContext[];
}

export interface LiveFeedPermissionVerdict {
  allowed: boolean;
  scope: 'own-account' | 'org' | 'org-department' | 'group' | 'denied';
  reason: string;
}

export class LiveFeedPermissionError extends Error {
  readonly verdict: LiveFeedPermissionVerdict;
  constructor(verdict: LiveFeedPermissionVerdict) {
    super(verdict.reason);
    this.name = 'LiveFeedPermissionError';
    this.verdict = verdict;
  }
}

/**
 * Pure, authoritative permission check: may `actor` record `feed`?
 * Zero ambient state — tested directly in Node unit tests and enforced at runtime.
 */
export function canRecordLiveFeed(
  actor: LiveFeedRecordActor | null | undefined,
  feed: LiveFeedDescriptor | null | undefined,
): LiveFeedPermissionVerdict {
  const uid = actor?.uid?.trim();
  if (!uid) {
    return {
      allowed: false,
      scope: 'denied',
      reason: 'Sign in required to record live stream feeds.',
    };
  }
  if (!feed || !feed.id) {
    return {
      allowed: false,
      scope: 'denied',
      reason: 'Invalid live stream feed descriptor.',
    };
  }

  // 1. Organization / Department scoped feed
  if (feed.orgId) {
    const org = (actor.organizations || []).find((o) => o.id === feed.orgId);
    const membership = (actor.memberships || []).find(
      (m) => m.orgId === feed.orgId && m.userId === uid,
    );

    if (!org) {
      return {
        allowed: false,
        scope: 'denied',
        reason: `You are not a member of the organization that owns "${feed.title}".`,
      };
    }

    const ownerOrIt = isOrgOwner(uid, org) || org.accountUid === uid;
    const hasContentPerm =
      ownerOrIt ||
      orgCan(membership, org, 'MANAGE_CONTENT') ||
      orgCan(membership, org, 'POST_AS_ORG');

    if (!hasContentPerm) {
      return {
        allowed: false,
        scope: 'denied',
        reason: `Recording "${feed.title}" requires organization content or broadcast permission in ${org.name || 'this organization'}.`,
      };
    }

    if (feed.departmentId) {
      const deptOk = canPostToDepartment(uid, org as Record<string, any>, membership as Record<string, any>, feed.departmentId);
      if (!deptOk) {
        return {
          allowed: false,
          scope: 'denied',
          reason: `You do not have department broadcast permission for this feed in ${org.name || 'this organization'}.`,
        };
      }
      return {
        allowed: true,
        scope: 'org-department',
        reason: `Authorized via ${org.name || 'organization'} department permissions.`,
      };
    }

    return {
      allowed: true,
      scope: 'org',
      reason: `Authorized via ${org.name || 'organization'} ${ownerOrIt ? 'owner/admin' : membership?.role || 'staff'} permissions.`,
    };
  }

  // 2. Group / Club scoped feed
  const targetGroupId = feed.clubId || feed.groupId;
  if (targetGroupId) {
    const group = (actor.groups || []).find((g) => g.id === targetGroupId);
    if (!group) {
      return {
        allowed: false,
        scope: 'denied',
        reason: `You are not a member of the group that owns "${feed.title}".`,
      };
    }
    const isGroupLead =
      group.creatorId === uid ||
      group.ownerId === uid ||
      (group.admins || []).includes(uid) ||
      (group.moderatorUids || []).includes(uid) ||
      (group.headUids || []).includes(uid);
    const isMember = isGroupLead || (group.memberUids || []).includes(uid);

    if (!isMember) {
      return {
        allowed: false,
        scope: 'denied',
        reason: `You must belong to ${group.name || 'this group'} to record its live feed.`,
      };
    }

    const explicitlyAllowed = (group.recordAllowedUids || []).includes(uid);
    if (isGroupLead || explicitlyAllowed || group.allowMemberRecording === true) {
      return {
        allowed: true,
        scope: 'group',
        reason: `Authorized via ${group.name || 'group'} ${isGroupLead ? 'admin/host' : 'recording'} permissions.`,
      };
    }

    return {
      allowed: false,
      scope: 'denied',
      reason: `Member role in ${group.name || 'this group'} does not include live feed recording permission.`,
    };
  }

  // 3. Personal user account / Reello / Plajah TV channel feed
  if (feed.ownerId && feed.ownerId === uid) {
    return {
      allowed: true,
      scope: 'own-account',
      reason: 'Authorized — your own account live feed.',
    };
  }

  return {
    allowed: false,
    scope: 'denied',
    reason: `You can only record your own feeds or authorized org/group feeds ("${feed.title}" belongs to another account).`,
  };
}

export interface DiscoveredLiveFeed {
  feed: LiveFeedDescriptor;
  verdict: LiveFeedPermissionVerdict;
}

/**
 * Discover live stream feeds across the user's own account, Reello live streams,
 * Plajah TV channels, and organizations/groups they belong to — with every feed
 * evaluated through `canRecordLiveFeed`.
 */
export async function discoverRecordableLiveFeeds(
  uidOverride?: string | null,
): Promise<{ actor: LiveFeedRecordActor; authorized: DiscoveredLiveFeed[]; denied: DiscoveredLiveFeed[] }> {
  const { auth, db } = await import('../firebase');
  const uid = uidOverride ?? auth.currentUser?.uid ?? null;
  if (!uid) {
    return { actor: { uid: null, organizations: [], memberships: [], groups: [] }, authorized: [], denied: [] };
  }

  const { fetchUserOrganizations, fetchUserMemberships } = await import('../organizationService');
  const { collection, getDocs, query, where, limit } = await import('firebase/firestore');

  const [organizations, memberships] = await Promise.all([
    fetchUserOrganizations(uid).catch(() => []),
    fetchUserMemberships(uid).catch(() => []),
  ]);

  // Discover user's groups / clubs
  const groups: GroupRecordContext[] = [];
  try {
    const [ownedClubs, memberClubs] = await Promise.all([
      getDocs(query(collection(db, 'clubs'), where('creatorId', '==', uid), limit(40))).catch(() => null),
      getDocs(query(collection(db, 'clubs'), where('members', 'array-contains', uid), limit(60))).catch(() => null),
    ]);
    const clubMap = new Map<string, GroupRecordContext>();
    for (const snap of [ownedClubs, memberClubs]) {
      if (!snap) continue;
      for (const d of snap.docs) {
        const data: any = d.data() || {};
        clubMap.set(d.id, {
          id: d.id,
          name: data.name || data.title || 'Group',
          creatorId: data.creatorId || data.ownerId,
          ownerId: data.ownerId || data.creatorId,
          admins: Array.isArray(data.admins) ? data.admins : [],
          moderatorUids: Array.isArray(data.moderators) ? data.moderators : [],
          memberUids: Array.isArray(data.members) ? data.members : [],
          recordAllowedUids: Array.isArray(data.recordAllowedUids) ? data.recordAllowedUids : [],
          allowMemberRecording: data.allowMemberRecording === true,
        });
      }
    }
    groups.push(...clubMap.values());
  } catch { /* clubs optional when offline */ }

  const actor: LiveFeedRecordActor = { uid, organizations, memberships, groups };
  const feedMap = new Map<string, LiveFeedDescriptor>();
  const orgById = new Map<string, any>(organizations.map((o) => [o.id, o] as [string, any]));
  const groupById = new Map<string, GroupRecordContext>(groups.map((g) => [g.id, g] as [string, GroupRecordContext]));

  // 1. Live feeds mirror (`live_feeds`) — covers Account, Reello, Org Dept, Club, and Plajah TV `asChannel` streams
  try {
    const snap = await getDocs(query(collection(db, 'live_feeds'), where('status', '==', 'LIVE'), limit(80)));
    for (const d of snap.docs) {
      const data: any = d.data() || {};
      if (!isFeedLive(data)) continue;
      const orgId = data.orgId || data.department?.orgId || undefined;
      const clubId = data.clubId || data.groupId || undefined;
      const origin: LiveFeedOrigin = data.asChannel || typeof data.channelNumber === 'number'
        ? 'plajah-tv'
        : data.streamSource === 'reello' || data.department
          ? 'reello'
          : 'user-account';
      feedMap.set(d.id, {
        id: d.id,
        streamId: data.streamId || d.id,
        title: data.title || 'Live Stream',
        origin,
        ownerId: data.ownerId || '',
        ownerName: data.ownerName || '',
        orgId,
        orgName: orgId ? orgById.get(orgId)?.name : undefined,
        departmentId: data.departmentId || data.department?.departmentId,
        clubId,
        groupName: clubId ? groupById.get(clubId)?.name : undefined,
        channelNumber: typeof data.channelNumber === 'number' ? data.channelNumber : undefined,
        playbackUrl: data.hlsUrl || data.playbackUrl || data.url || undefined,
        hlsUrl: data.hlsUrl || undefined,
        isLive: true,
        thumbnailUrl: data.thumbnailUrl || data.ownerPhoto || undefined,
      });
    }
  } catch { /* offline / rules */ }

  // 2. User's own Plajah TV / FAST channels (`fastChannels` / `channels`)
  try {
    const myCh = await getDocs(query(collection(db, 'fastChannels'), where('ownerId', '==', uid), limit(25))).catch(() => null);
    if (myCh) {
      for (const d of myCh.docs) {
        const data: any = d.data() || {};
        const key = `tv_${d.id}`;
        if (feedMap.has(key)) continue;
        feedMap.set(key, {
          id: key,
          streamId: data.streamId || d.id,
          title: data.name || data.title || `Plajah TV Ch. ${data.channelNumber || ''}`.trim(),
          origin: 'plajah-tv',
          ownerId: data.ownerId || uid,
          ownerName: data.ownerName || auth.currentUser?.displayName || 'My Channel',
          orgId: data.orgId || undefined,
          orgName: data.orgId ? orgById.get(data.orgId)?.name : undefined,
          channelNumber: typeof data.channelNumber === 'number' ? data.channelNumber : undefined,
          playbackUrl: data.hlsUrl || data.streamUrl || data.playbackUrl || undefined,
          hlsUrl: data.hlsUrl || undefined,
          isLive: data.status !== 'OFFLINE',
          thumbnailUrl: data.logoUrl || data.thumbnailUrl || undefined,
        });
      }
    }
  } catch { /* optional */ }

  // 3. Active local virtual broadcast outputs owned by the signed-in user (e.g. own Switcher PGM live)
  const localPgm = getAppOutputStream('switcher:pgm');
  if (localPgm && localPgm.active) {
    feedMap.set('local_switcher_pgm', {
      id: 'local_switcher_pgm',
      streamId: 'switcher:pgm',
      title: 'My Live Switcher Program Feed',
      origin: 'user-account',
      ownerId: uid,
      ownerName: auth.currentUser?.displayName || 'My Account',
      virtualChannelId: 'switcher:pgm',
      isLive: true,
    });
  }

  const authorized: DiscoveredLiveFeed[] = [];
  const denied: DiscoveredLiveFeed[] = [];
  for (const feed of feedMap.values()) {
    const verdict = canRecordLiveFeed(actor, feed);
    if (verdict.allowed) authorized.push({ feed, verdict });
    else denied.push({ feed, verdict });
  }

  return { actor, authorized, denied };
}

export interface CapturedLiveFeedHandle {
  stream: MediaStream;
  stop: () => void;
}

/**
 * Open a recordable `MediaStream` for a live stream feed AFTER enforcing `canRecordLiveFeed`.
 * Throws `LiveFeedPermissionError` if the actor lacks permission.
 */
export async function openAuthorizedLiveFeedStream(
  actor: LiveFeedRecordActor,
  feed: LiveFeedDescriptor,
): Promise<CapturedLiveFeedHandle> {
  const verdict = canRecordLiveFeed(actor, feed);
  if (!verdict.allowed) {
    throw new LiveFeedPermissionError(verdict);
  }

  // 1. Direct virtual bus stream (zero re-encode)
  if (feed.virtualChannelId) {
    const vs = getAppOutputStream(feed.virtualChannelId);
    if (vs && vs.active) {
      return { stream: vs, stop: () => {} };
    }
  }

  // 2. Direct HLS / HTTP video stream capture via hidden video element
  const mediaUrl = feed.hlsUrl || feed.playbackUrl;
  if (mediaUrl && /\.(m3u8|mp4|webm)(\?|$)/i.test(mediaUrl) && typeof document !== 'undefined') {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    let hlsInst: any = null;

    if (/\.m3u8(\?|$)/i.test(mediaUrl) && !video.canPlayType('application/vnd.apple.mpegurl')) {
      try {
        const HlsMod = await import('hls.js');
        const Hls = HlsMod.default;
        if (Hls.isSupported()) {
          hlsInst = new Hls({ enableWorker: true });
          hlsInst.loadSource(mediaUrl);
          hlsInst.attachMedia(video);
        }
      } catch {
        video.src = mediaUrl;
      }
    } else {
      video.src = mediaUrl;
    }

    await video.play().catch(() => {});
    const capFn = (video as any).captureStream || (video as any).mozCaptureStream;
    if (typeof capFn === 'function') {
      const stream: MediaStream = capFn.call(video);
      return {
        stream,
        stop: () => {
          try { hlsInst?.destroy?.(); } catch { /* */ }
          try { video.pause(); video.removeAttribute('src'); video.load(); } catch { /* */ }
        },
      };
    }
  }

  throw new Error(
    `Live feed "${feed.title}" is authorized (${verdict.scope}), but no direct browser MediaStream or HLS playback URL is currently active to record.`,
  );
}
