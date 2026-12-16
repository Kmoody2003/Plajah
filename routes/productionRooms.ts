// routes/productionRooms.ts — Server-authoritative Production Rooms router.
//
// Manages persistent, private-by-default Production Rooms across Users, Organizations
// (churches, schools, nonprofits, clubs, labels), Small Businesses, and Subgroups
// (departments/ministries, classrooms, teachers).
//
// Security & Storage Architecture:
//   - productionRooms/{roomId} lives in plajah-prod (client read-only; server writes only).
//   - Every room owns a deterministic chat_rooms/{prodroom_chat_<id>} and default Tela
//     collab_projects/{prodroom_board_<id>} whose participants mirror room.memberUids.
//   - Room files & recordings live in plajah-ops orgAssets/{assetId} under the room owner's
//     scopeKind/scopeId, tagged with productionRoomId, access='restricted', accessUids=memberUids,
//     and hqWriteUids=memberUids. Existing Content HQ storage caps (resolveHqCapBytes + addOnBytes),
//     B2 multipart uploads, malware scanning, stream tickets, and HqReviewPanel all enforce
//     automatically without leaking private room files to non-member org admins/staff.
//   - Team alerts fan out server-side to notifications (excluding actor, honoring alertPrefs,
//     collapsing rapid uploads from the same actor within 60 seconds).
//
// Mounted in server.ts as:
//   app.use('/api/production-rooms', apiLimiter, createProductionRoomsRouter(liveProductionRoomsDeps(...)))

import express, { Router, type Request, type Response } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  verifyIdTokenDetailed,
  fsGet,
  fsSet,
  fsPatch,
  fsDelete,
  fsCreate,
  fsQuery,
} from '../services/firebaseAdminRest';
import { objectStoreConfigFromEnv } from './objectStore';
import { addOnBytes } from './hqB2';
import {
  abortMultipart,
  completeMultipart,
  createMultipart,
  headSize,
  partUrl,
  putUrl,
  type S3Config,
} from '../services/objectStore/s3ops';
import { planUpload, MAX_PARTS } from '../services/drive/transfers';
import { B2_PREFIX, hqB2Key, HQ_MAX_FILE_BYTES, RESERVATION_TTL_MS } from '../services/hq/b2Store';
import { mergeSeats } from '../services/businessStaffServerCore';
import { hqRecordForClient } from '../services/hqAccessPolicy';
import {
  ALERT_BATCH_WINDOW_MS,
  buildProductionRoomAlerts,
  canCollaborateInProductionRoom,
  canGovernProductionRoomStorage,
  canManageProductionRoom,
  canProvisionRoomForScope,
  canReadProductionRoom,
  defaultProductionRoomId,
  defaultProductionRoomTitle,
  productionRoomChatId,
  productionRoomDefaultBoardId,
  resolveProductionRoomRoster,
  type ProductionRoomAlertKind,
} from '../services/productionRoomsPolicy';
import type {
  ProductionRoom,
  ProductionRoomAlertLevel,
  ProductionRoomMemberInfo,
  ProductionRoomOwnerKind,
  ProductionRoomSubgroupKind,
  ProductionRoomVisibility,
} from '../types';

type Doc = Record<string, any>;

const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MIME_RE = /^[\w.+-]{1,40}\/[\w.+-]{1,120}$/;
// eslint-disable-next-line no-control-regex
const BAD_NAME = /[\u0000-\u001f\u007f/\\]/;
const VALID_OWNER_KINDS = new Set<ProductionRoomOwnerKind>(['user', 'org', 'business']);
const VALID_SUBGROUP_KINDS = new Set<ProductionRoomSubgroupKind>(['none', 'department', 'classroom', 'teacher']);
const VALID_VISIBILITIES = new Set<ProductionRoomVisibility>(['INVITE_ONLY', 'SUBGROUP', 'ORG_MEMBERS', 'PUBLIC']);
const VALID_ALERT_LEVELS = new Set<ProductionRoomAlertLevel>(['ALL', 'MENTIONS_AND_REVIEWS', 'MUTED']);
const VALID_ORIGINS = new Set(['UPLOAD', 'RECORDING_VIDEO', 'RECORDING_AUDIO', 'TELA_EXPORT', 'IMPORTED']);
const MAX_SERVER_PROXY_BYTES = 150 * 1024 * 1024; // 150 MB for guest GCS stream proxy fallback

function assetKindFromMime(mime: string, name: string): 'image' | 'video' | 'audio' | 'pdf' | 'doc' | 'other' {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (
    mime.startsWith('text/') ||
    mime.includes('word') ||
    mime.includes('document') ||
    ['doc', 'docx', 'txt', 'rtf', 'odt', 'md', 'pages', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'key', 'numbers', 'fdx', 'fountain'].includes(ext)
  ) {
    return 'doc';
  }
  return 'other';
}

export interface ProductionRoomsDeps {
  caller: (req: Request) => Promise<{ uid: string; email?: string } | null>;
  get: (path: string) => Promise<Doc | null>;
  set: (path: string, data: Doc) => Promise<boolean>;
  patch: (path: string, data: Doc) => Promise<boolean>;
  create: (collection: string, data: Doc) => Promise<string | null>;
  remove: (path: string) => Promise<boolean>;
  query: (
    collection: string,
    filters: Array<{ field: string; op?: string; value: any }>,
    limit?: number,
  ) => Promise<Array<{ id: string; data: Doc }>>;
  capBytes: (kind: ProductionRoomOwnerKind, scopeId: string, ownerUid: string) => Promise<number>;
  b2Enabled: () => boolean;
  s3: () => S3Config | null;
  fetch?: typeof fetch;
  /** Upload raw bytes to Firebase Storage / GCS when B2 is off and client can't write directly. */
  gcsUpload?: (objectPath: string, data: Buffer, contentType: string) => Promise<boolean>;
  /** HEAD check for Firebase Storage / GCS object size when B2 is off. */
  gcsHeadSize?: (objectPath: string) => Promise<number | null>;
  /** Best-effort trigger of HQ malware scan on complete. */
  triggerScan?: (assetId: string) => Promise<void>;
  now?: () => number;
  newId?: () => string;
}

export function liveProductionRoomsDeps(hooks: {
  capBytes: (kind: string, scopeId: string, uid: string) => Promise<number>;
  gcsUpload: (objectPath: string, data: Buffer, contentType: string) => Promise<boolean>;
  gcsHeadSize: (objectPath: string) => Promise<number | null>;
  triggerScan?: (assetId: string) => Promise<void>;
}): ProductionRoomsDeps {
  return {
    caller: async req => {
      const h = req.headers.authorization;
      if (!h?.startsWith('Bearer ')) return null;
      const t = await verifyIdTokenDetailed(h.slice(7));
      return t && !t.isAnonymous ? { uid: t.uid, email: t.email } : null;
    },
    get: fsGet,
    set: fsSet,
    patch: fsPatch,
    create: fsCreate,
    remove: fsDelete,
    query: (col, filters, limit = 500) => fsQuery(col, filters as any, limit),
    capBytes: async (kind, scopeId, ownerUid) => {
      const base = await hooks.capBytes(kind, scopeId, ownerUid);
      return base > 0 ? base + (await addOnBytes(kind, scopeId, ownerUid, fsGet)) : 0;
    },
    b2Enabled: () => process.env.HQ_B2_ENABLED === '1',
    s3: () => objectStoreConfigFromEnv(),
    gcsUpload: hooks.gcsUpload,
    gcsHeadSize: hooks.gcsHeadSize,
    triggerScan: hooks.triggerScan,
    now: () => Date.now(),
    newId: () => randomBytes(12).toString('base64url'),
  };
}

class RoomError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

async function loadScopeContext(
  deps: ProductionRoomsDeps,
  ownerScopeKind: ProductionRoomOwnerKind,
  ownerScopeId: string,
  subgroupKind: ProductionRoomSubgroupKind,
  subgroupId?: string,
) {
  let org: Doc | null = null;
  let orgMembers: Doc[] = [];
  let business: Doc | null = null;
  let classroom: Doc | null = null;
  let classroomRoster: Doc | null = null;

  if (ownerScopeKind === 'org') {
    const [o, m] = await Promise.all([
      deps.get(`organizations/${ownerScopeId}`),
      deps.query('orgMemberships', [{ field: 'orgId', value: ownerScopeId }], 5000),
    ]);
    org = o;
    orgMembers = m.map(r => r.data);
  } else if (ownerScopeKind === 'business') {
    const [page, seats] = await Promise.all([
      deps.get(`businessPages/${ownerScopeId}`),
      deps.get(`businessPages/${ownerScopeId}/private/staff`),
    ]);
    business = page ? mergeSeats(page, seats) : null;
  }

  if (subgroupKind === 'classroom' && subgroupId) {
    if (ownerScopeKind === 'org') {
      classroom = (await deps.get(`churchPrograms/${subgroupId}`)) || (await deps.get(`classrooms/${subgroupId}`));
      if (classroom && !classroom.studentUids) {
        classroomRoster = await deps.get(`classrooms/${subgroupId}/private/roster`);
      }
    } else {
      const [cls, ros] = await Promise.all([
        deps.get(`classrooms/${subgroupId}`),
        deps.get(`classrooms/${subgroupId}/private/roster`),
      ]);
      classroom = cls;
      classroomRoster = ros;
    }
  }

  return { org, orgMembers, business, classroom, classroomRoster };
}

/** Ensures chat_rooms/{chatRoomId} and default collab_projects/{boardId} stay synced with room.memberUids. */
async function syncLinkedRoomRecords(deps: ProductionRoomsDeps, room: ProductionRoom, now: number): Promise<void> {
  const existingChat = await deps.get(`chat_rooms/${room.chatRoomId}`);
  const chatPayload: Doc = {
    id: room.chatRoomId,
    participants: room.memberUids,
    type: 'GROUP',
    name: room.title,
    ownerId: room.ownerUid,
    workspaceType: 'PRODUCTION_ROOM',
    productionRoomId: room.id,
    nibblesEnabled: false,
    postingPolicy: 'ALL_MEMBERS',
    productionLeadUids: room.leadUids,
    ...(room.ownerScopeKind === 'org' ? { orgId: room.ownerScopeId, orgName: room.ownerLabel || '' } : {}),
    updatedAt: existingChat?.updatedAt || now,
  };
  if (existingChat) {
    await deps.patch(`chat_rooms/${room.chatRoomId}`, {
      participants: room.memberUids,
      name: room.title,
      productionLeadUids: room.leadUids,
    });
  } else {
    await deps.set(`chat_rooms/${room.chatRoomId}`, chatPayload);
  }

  const existingBoard = await deps.get(`collab_projects/${room.defaultBoardId}`);
  if (!existingBoard) {
    await deps.set(`collab_projects/${room.defaultBoardId}`, {
      id: room.defaultBoardId,
      name: `${room.title} Board`,
      chatRoomId: room.chatRoomId,
      productionRoomId: room.id,
      ownerId: room.ownerUid,
      assets: [],
      linkedAssets: [],
      links: [],
      telaRevision: 0,
      updatedAt: now,
    });
  }

  // Re-sync room-scoped orgAssets so accessUids & hqWriteUids reflect current membership immediately.
  const assets = await deps.query('orgAssets', [{ field: 'productionRoomId', value: room.id }], 2000);
  const nextJoined = room.memberUids.join(',');
  for (const row of assets) {
    const curAccess = Array.isArray(row.data.accessUids) ? row.data.accessUids.join(',') : '';
    const curWrite = Array.isArray(row.data.hqWriteUids) ? row.data.hqWriteUids.join(',') : '';
    if (curAccess !== nextJoined || curWrite !== nextJoined || row.data.access !== 'restricted') {
      await deps.patch(`orgAssets/${row.id}`, {
        access: 'restricted',
        accessUids: room.memberUids,
        hqWriteUids: room.memberUids,
      });
    }
  }
}

/** Re-resolves membership for a single Production Room and syncs chat + orgAssets. */
export async function syncProductionRoomMembership(
  roomId: string,
  deps: Pick<ProductionRoomsDeps, 'get' | 'set' | 'patch' | 'query' | 'now'>,
): Promise<ProductionRoom | null> {
  const raw = await deps.get(`productionRooms/${roomId}`);
  if (!raw) return null;
  const room = { ...raw, id: roomId } as ProductionRoom;
  const now = deps.now ? deps.now() : Date.now();
  const ctx = await loadScopeContext(
    deps as ProductionRoomsDeps,
    room.ownerScopeKind,
    room.ownerScopeId,
    room.subgroupKind || 'none',
    room.subgroupId,
  );
  const resolved = resolveProductionRoomRoster({
    ownerScopeKind: room.ownerScopeKind,
    ownerScopeId: room.ownerScopeId,
    ownerUid: room.ownerUid,
    subgroupKind: room.subgroupKind || 'none',
    subgroupId: room.subgroupId,
    visibility: room.visibility || 'INVITE_ONLY',
    invitedUids: room.invitedUids || [],
    ...ctx,
  });
  const changed =
    resolved.memberUids.join(',') !== (room.memberUids || []).join(',') ||
    resolved.leadUids.join(',') !== (room.leadUids || []).join(',');
  const updated: ProductionRoom = {
    ...room,
    leadUids: resolved.leadUids,
    memberUids: resolved.memberUids,
    ...(changed ? { updatedAt: now } : {}),
  };
  if (changed) {
    await deps.patch(`productionRooms/${roomId}`, {
      leadUids: updated.leadUids,
      memberUids: updated.memberUids,
      updatedAt: now,
    });
  }
  await syncLinkedRoomRecords(deps as ProductionRoomsDeps, updated, now);
  return updated;
}

/**
 * Called by routes/elevateAccess.ts (rebuildOrgAccessIndex) whenever an organization's
 * roster or department memberships change. Re-syncs every Production Room under that org
 * so departed members immediately lose access to room chats, boards, and orgAssets.
 */
export async function syncProductionRoomsForOrg(
  orgId: string,
  org: Doc,
  orgMembers: Doc[],
  deps?: Partial<Pick<ProductionRoomsDeps, 'get' | 'set' | 'patch' | 'query' | 'now'>>,
): Promise<number> {
  const d = {
    get: deps?.get ?? fsGet,
    set: deps?.set ?? fsSet,
    patch: deps?.patch ?? fsPatch,
    query: deps?.query ?? ((col: string, filters: any[], limit = 500) => fsQuery(col, filters, limit)),
    now: deps?.now ?? (() => Date.now()),
  };
  const rows = await d.query('productionRooms', [
    { field: 'ownerScopeKind', value: 'org' },
    { field: 'ownerScopeId', value: orgId },
  ], 500);
  const now = d.now();
  let updatedCount = 0;
  for (const row of rows) {
    const room = { ...row.data, id: row.id } as ProductionRoom;
    let classroom: Doc | null = null;
    if (room.subgroupKind === 'classroom' && room.subgroupId) {
      classroom = await d.get(`churchPrograms/${room.subgroupId}`);
    }
    const resolved = resolveProductionRoomRoster({
      ownerScopeKind: 'org',
      ownerScopeId: orgId,
      ownerUid: room.ownerUid,
      subgroupKind: room.subgroupKind || 'none',
      subgroupId: room.subgroupId,
      visibility: room.visibility || 'INVITE_ONLY',
      invitedUids: room.invitedUids || [],
      org,
      orgMembers,
      classroom,
    });
    const nextRoom: ProductionRoom = { ...room, leadUids: resolved.leadUids, memberUids: resolved.memberUids, updatedAt: now };
    await d.patch(`productionRooms/${room.id}`, {
      leadUids: nextRoom.leadUids,
      memberUids: nextRoom.memberUids,
      updatedAt: now,
    });
    await syncLinkedRoomRecords(d as ProductionRoomsDeps, nextRoom, now);
    updatedCount++;
  }
  return updatedCount;
}

/** Fan out team notifications with 60-second collapse for rapid uploads by the same actor. */
async function emitRoomAlerts(
  deps: ProductionRoomsDeps,
  room: ProductionRoom,
  kind: ProductionRoomAlertKind,
  actorUid: string,
  itemTitle: string,
  opts?: {
    itemId?: string;
    tab?: 'CHAT' | 'ASSETS' | 'BOARD' | 'STAGE' | 'PEOPLE';
    targetUids?: string[];
    durationSec?: number;
    versionNumber?: number;
  },
): Promise<number> {
  const now = deps.now ? deps.now() : Date.now();
  const profile = await deps.get(`users/${actorUid}`).catch(() => null);
  const actorName = String(profile?.displayName || profile?.name || 'A teammate');
  const actorPhoto = String(profile?.photoURL || '');

  const alerts = buildProductionRoomAlerts(
    {
      room,
      kind,
      actorUid,
      actorName,
      actorPhoto,
      itemTitle,
      itemId: opts?.itemId,
      tab: opts?.tab,
      targetUids: opts?.targetUids,
      durationSec: opts?.durationSec,
      versionNumber: opts?.versionNumber,
    },
    now,
  );

  // Batch-collapse rapid ASSET_UPLOADED bursts from the same actor in the same room within 60s.
  if (kind === 'ASSET_UPLOADED' && alerts.length > 0 && alerts[0].batchKey) {
    const batchKey = alerts[0].batchKey;
    const recent = await deps
      .query('notifications', [{ field: 'batchKey', value: batchKey }], 200)
      .catch(() => []);
    const recentByUser = new Map<string, { id: string; data: Doc }>();
    for (const r of recent) {
      if (now - Number(r.data.timestamp || 0) <= ALERT_BATCH_WINDOW_MS && !r.data.isRead) {
        const uid = String(r.data.userId || '');
        const prev = recentByUser.get(uid);
        if (!prev || Number(r.data.timestamp || 0) > Number(prev.data.timestamp || 0)) {
          recentByUser.set(uid, r);
        }
      }
    }
    let delivered = 0;
    for (const alert of alerts) {
      const existing = recentByUser.get(alert.userId);
      if (existing) {
        const nextCount = Number(existing.data.batchCount || 1) + 1;
        const collapsed = buildProductionRoomAlerts(
          {
            room,
            kind,
            actorUid,
            actorName,
            actorPhoto,
            itemTitle,
            itemId: opts?.itemId,
            tab: opts?.tab,
            targetUids: [alert.userId],
            batchCount: nextCount,
          },
          now,
        )[0];
        if (collapsed) {
          await deps.patch(`notifications/${existing.id}`, {
            message: collapsed.message,
            targetId: collapsed.targetId,
            link: collapsed.link,
            timestamp: now,
            batchCount: nextCount,
          });
          delivered++;
        }
      } else {
        await deps.create('notifications', { ...alert, batchCount: 1 });
        delivered++;
      }
    }
    await deps.patch(`productionRooms/${room.id}`, {
      lastActivityAt: now,
      lastActivitySummary: `${actorName} added "${itemTitle}"`,
      lastActivityByUid: actorUid,
      lastActivityByName: actorName,
      updatedAt: now,
    });
    return delivered;
  }

  for (const alert of alerts) {
    await deps.create('notifications', alert);
  }
  const summaryMap: Record<ProductionRoomAlertKind, string> = {
    ASSET_UPLOADED: `${actorName} added "${itemTitle}"`,
    ASSET_VERSION: `${actorName} uploaded v${opts?.versionNumber || 2} of "${itemTitle}"`,
    RECORDING_SAVED: `${actorName} saved recording "${itemTitle}"`,
    BOARD_CHECKPOINT: `${actorName} updated board "${itemTitle}"`,
    REVIEW_REQUESTED: `${actorName} requested review on "${itemTitle}"`,
    LIVE_STARTED: `${actorName} started a live session`,
    INVITED: `${actorName} invited a new collaborator`,
  };
  await deps.patch(`productionRooms/${room.id}`, {
    lastActivityAt: now,
    lastActivitySummary: summaryMap[kind],
    lastActivityByUid: actorUid,
    lastActivityByName: actorName,
    updatedAt: now,
  });
  return alerts.length;
}

async function computeQuotaSummary(
  deps: ProductionRoomsDeps,
  room: ProductionRoom,
): Promise<{ usedBytes: number; capBytes: number; roomBytes: number; scopeAssets: Array<{ id: string; data: Doc }> }> {
  const [scopeAssets, capBytes] = await Promise.all([
    deps.query('orgAssets', [{ field: 'scopeId', value: room.ownerScopeId }], 5000),
    deps.capBytes(room.ownerScopeKind, room.ownerScopeId, room.ownerUid),
  ]);
  let usedBytes = 0;
  let roomBytes = 0;
  for (const row of scopeAssets) {
    if (row.data.deletedAt) continue;
    const sz = Number(row.data.sizeBytes || 0);
    usedBytes += sz;
    if (row.data.productionRoomId === room.id) roomBytes += sz;
  }
  return { usedBytes, capBytes, roomBytes, scopeAssets };
}

async function hydrateRoomMembers(
  deps: ProductionRoomsDeps,
  room: ProductionRoom,
  sourcesByUid: Record<string, ProductionRoomMemberInfo['sources']>,
): Promise<ProductionRoomMemberInfo[]> {
  const leads = new Set(room.leadUids || []);
  const out = await Promise.all(
    (room.memberUids || []).slice(0, 200).map(async uid => {
      const u = await deps.get(`users/${uid}`).catch(() => null);
      return {
        uid,
        displayName: String(u?.displayName || u?.name || 'Plajah Member'),
        photoURL: u?.photoURL ? String(u.photoURL) : undefined,
        sources: sourcesByUid[uid] || (leads.has(uid) ? ['LEAD'] : ['INVITED']),
        isLead: leads.has(uid) || room.ownerUid === uid,
      };
    }),
  );
  return out.sort((a, b) => Number(b.isLead) - Number(a.isLead) || a.displayName.localeCompare(b.displayName));
}

export function createProductionRoomsRouter(deps: ProductionRoomsDeps): Router {
  const router = Router();
  const now = () => (deps.now ? deps.now() : Date.now());
  const newId = () => (deps.newId ? deps.newId() : randomUUID().replace(/-/g, '').slice(0, 20));

  // Auth middleware for all routes
  router.use(async (req: Request, res: Response, next) => {
    const who = await deps.caller(req).catch(() => null);
    if (!who) return res.status(401).json({ error: 'Sign in first.' });
    (req as any).uid = who.uid;
    res.setHeader('Cache-Control', 'private, no-store');
    next();
  });

  const uidOf = (req: Request) => String((req as any).uid);

  const handle = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    try {
      const result = await fn(req, res);
      if (!res.headersSent) res.json(result);
    } catch (e: any) {
      if (e instanceof RoomError) {
        return res.status(e.status).json({ error: e.message, code: e.code });
      }
      console.warn('[production-rooms]', e?.message || e);
      return res.status(500).json({ error: 'Production Room request failed.' });
    }
  };

  async function loadRoomAndGuard(roomId: string, uid: string, mode: 'read' | 'collaborate' | 'manage') {
    if (!ID_RE.test(roomId)) throw new RoomError('bad_id', 'Invalid Production Room id.', 400);
    const raw = await deps.get(`productionRooms/${roomId}`);
    if (!raw) throw new RoomError('not_found', 'Production Room not found.', 404);
    const room = { ...raw, id: roomId } as ProductionRoom;
    const org = room.ownerScopeKind === 'org' ? await deps.get(`organizations/${room.ownerScopeId}`) : null;
    if (mode === 'read' && !canReadProductionRoom(uid, room, org)) {
      throw new RoomError('forbidden', 'You do not have access to this Production Room.', 403);
    }
    if (mode === 'collaborate' && !canCollaborateInProductionRoom(uid, room)) {
      throw new RoomError('forbidden', 'Only Production Room members can upload, record, or edit here.', 403);
    }
    if (mode === 'manage' && !canManageProductionRoom(uid, room, org)) {
      throw new RoomError('forbidden', 'Only room owners or leads can change room settings or invites.', 403);
    }
    return { room, org };
  }

  // Raw bytes proxy upload for Firebase Storage fallback (when B2 is off & guest uploads to user-scoped room)
  router.put(
    '/:roomId/assets/:uploadId/bytes',
    express.raw({ type: '*/*', limit: MAX_SERVER_PROXY_BYTES }),
    handle(async req => {
      const uid = uidOf(req);
      const roomId = String(req.params.roomId || '');
      const uploadId = String(req.params.uploadId || '');
      if (!ID_RE.test(uploadId)) throw new RoomError('bad_id', 'Invalid upload id.', 400);
      await loadRoomAndGuard(roomId, uid, 'collaborate');
      const upload = await deps.get(`prUploads/${uploadId}`);
      if (!upload || upload.roomId !== roomId || upload.uid !== uid || upload.status !== 'pending') {
        throw new RoomError('not_found', 'Upload reservation not found.', 404);
      }
      if (!deps.gcsUpload) {
        throw new RoomError('not_configured', 'Server upload relay is not configured.', 503);
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      if (!buf.length) throw new RoomError('empty', 'Upload body is empty.', 400);
      if (buf.length > upload.size + 4096) {
        throw new RoomError('size_mismatch', 'Uploaded bytes exceeded reserved size.', 413);
      }
      const ok = await deps.gcsUpload(String(upload.storagePath), buf, String(upload.mime || 'application/octet-stream'));
      if (!ok) throw new RoomError('upload_failed', 'Could not store uploaded bytes.', 502);
      await deps.patch(`prUploads/${uploadId}`, { actualSize: buf.length, bytesReceived: true });
      return { ok: true, sizeBytes: buf.length };
    }),
  );

  // All remaining routes parse JSON bodies.
  router.use(express.json({ limit: '128kb' }));

  // ── 1. Ensure default room (ON by default, private & invite-only) ─────────
  router.post('/ensure-default', handle(async req => {
    const uid = uidOf(req);
    const ownerScopeKind = String(req.body?.ownerScopeKind || 'user') as ProductionRoomOwnerKind;
    const ownerScopeId = String(req.body?.ownerScopeId || (ownerScopeKind === 'user' ? uid : '')).trim();
    const subgroupKind = String(req.body?.subgroupKind || 'none') as ProductionRoomSubgroupKind;
    const subgroupId = req.body?.subgroupId ? String(req.body.subgroupId).trim() : undefined;
    const ownerLabel = req.body?.ownerLabel ? String(req.body.ownerLabel).trim().slice(0, 120) : undefined;
    const subgroupLabel = req.body?.subgroupLabel ? String(req.body.subgroupLabel).trim().slice(0, 120) : undefined;

    if (!VALID_OWNER_KINDS.has(ownerScopeKind) || !ID_RE.test(ownerScopeId)) {
      throw new RoomError('bad_scope', 'Valid ownerScopeKind and ownerScopeId are required.', 400);
    }
    if (!VALID_SUBGROUP_KINDS.has(subgroupKind) || (subgroupId && !ID_RE.test(subgroupId))) {
      throw new RoomError('bad_subgroup', 'Invalid subgroup parameters.', 400);
    }

    const ctx = await loadScopeContext(deps, ownerScopeKind, ownerScopeId, subgroupKind, subgroupId);
    const myOrgMembership = ctx.orgMembers.find(m => m.userId === uid && m.status === 'ACTIVE') || null;
    const access = canProvisionRoomForScope({
      uid,
      ownerScopeKind,
      ownerScopeId,
      subgroupKind,
      subgroupId,
      org: ctx.org,
      orgMembership: myOrgMembership,
      business: ctx.business,
      classroom: ctx.classroom,
      classroomRoster: ctx.classroomRoster,
    });
    if (!access.allowed) {
      throw new RoomError('forbidden', 'You are not part of this organization, business, department, or classroom.', 403);
    }

    const roomId = defaultProductionRoomId(ownerScopeKind, ownerScopeId, subgroupKind, subgroupId);
    const existing = await deps.get(`productionRooms/${roomId}`);
    if (existing) {
      const room = { ...existing, id: roomId } as ProductionRoom;
      if (!canReadProductionRoom(uid, room, ctx.org)) {
        throw new RoomError('invite_required', 'This Production Room is currently private and invite-only. Ask its owner or lead to invite you or widen its scope.', 403);
      }
      const quota = await computeQuotaSummary(deps, room);
      return { room, quota: { scopeKind: room.ownerScopeKind, scopeId: room.ownerScopeId, usedBytes: quota.usedBytes, capBytes: quota.capBytes, roomBytes: quota.roomBytes } };
    }

    // Default room is born private & invite-only; only owners/leads (or the user themselves) provision it.
    if (!access.isLead) {
      throw new RoomError('invite_required', 'This Production Room is private and invite-only until a lead opens or shares it.', 403);
    }

    const ts = now();
    const resolvedOwnerLabel =
      ownerLabel ||
      (ownerScopeKind === 'org' ? String(ctx.org?.name || '') : ownerScopeKind === 'business' ? String(ctx.business?.businessName || ctx.business?.name || '') : '');
    const resolvedSubLabel =
      subgroupLabel ||
      (subgroupKind === 'department'
        ? String((ctx.org?.ministries || []).find((m: Doc) => m?.id === subgroupId)?.name || '')
        : subgroupKind === 'classroom'
          ? String(ctx.classroom?.title || ctx.classroom?.name || '')
          : '');

    const roster = resolveProductionRoomRoster({
      ownerScopeKind,
      ownerScopeId,
      ownerUid: access.ownerUid,
      subgroupKind,
      subgroupId,
      visibility: 'INVITE_ONLY',
      invitedUids: [],
      ...ctx,
    });

    const room: ProductionRoom = {
      id: roomId,
      isDefault: true,
      enabled: true,
      title: defaultProductionRoomTitle({ ownerScopeKind, ownerLabel: resolvedOwnerLabel, subgroupKind, subgroupLabel: resolvedSubLabel }),
      ownerScopeKind,
      ownerScopeId,
      ownerUid: access.ownerUid,
      ...(resolvedOwnerLabel ? { ownerLabel: resolvedOwnerLabel } : {}),
      subgroupKind,
      ...(subgroupId ? { subgroupId } : {}),
      ...(resolvedSubLabel ? { subgroupLabel: resolvedSubLabel } : {}),
      visibility: 'INVITE_ONLY',
      invitedUids: [],
      leadUids: roster.leadUids,
      memberUids: roster.memberUids,
      alertPrefs: {},
      chatRoomId: productionRoomChatId(roomId),
      defaultBoardId: productionRoomDefaultBoardId(roomId),
      boardIds: [productionRoomDefaultBoardId(roomId)],
      linkedAssetIds: [],
      activeSession: null,
      createdAt: ts,
      updatedAt: ts,
      lastActivityAt: ts,
    };

    await deps.set(`productionRooms/${roomId}`, room);
    await syncLinkedRoomRecords(deps, room, ts);
    const quota = await computeQuotaSummary(deps, room);
    return {
      room,
      created: true,
      quota: { scopeKind: room.ownerScopeKind, scopeId: room.ownerScopeId, usedBytes: quota.usedBytes, capBytes: quota.capBytes, roomBytes: quota.roomBytes },
    };
  }));

  // ── 2. List all Production Rooms the caller belongs to ───────────────────
  router.get('/mine', handle(async req => {
    const uid = uidOf(req);
    const rows = await deps.query('productionRooms', [{ field: 'memberUids', op: 'ARRAY_CONTAINS', value: uid }], 300);
    const rooms = rows
      .map(r => ({ ...r.data, id: r.id }) as ProductionRoom)
      .filter(r => r.enabled !== false && !r.archived)
      .sort((a, b) => Number(b.lastActivityAt || b.updatedAt || 0) - Number(a.lastActivityAt || a.updatedAt || 0));
    return { rooms };
  }));

  // ── 3. List rooms for a specific scope/subgroup visible to caller ────────
  router.get('/scope', handle(async req => {
    const uid = uidOf(req);
    const ownerScopeKind = String(req.query.ownerScopeKind || '') as ProductionRoomOwnerKind;
    const ownerScopeId = String(req.query.ownerScopeId || '').trim();
    const subgroupKind = req.query.subgroupKind ? String(req.query.subgroupKind) : undefined;
    const subgroupId = req.query.subgroupId ? String(req.query.subgroupId).trim() : undefined;
    if (!VALID_OWNER_KINDS.has(ownerScopeKind) || !ID_RE.test(ownerScopeId)) {
      throw new RoomError('bad_scope', 'ownerScopeKind and ownerScopeId are required.', 400);
    }
    const org = ownerScopeKind === 'org' ? await deps.get(`organizations/${ownerScopeId}`) : null;
    const rows = await deps.query('productionRooms', [
      { field: 'ownerScopeKind', value: ownerScopeKind },
      { field: 'ownerScopeId', value: ownerScopeId },
    ], 300);
    const rooms = rows
      .map(r => ({ ...r.data, id: r.id }) as ProductionRoom)
      .filter(r => {
        if (r.archived) return false;
        if (subgroupKind && r.subgroupKind !== subgroupKind) return false;
        if (subgroupId && r.subgroupId !== subgroupId) return false;
        return canReadProductionRoom(uid, r, org);
      })
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || Number(b.lastActivityAt || 0) - Number(a.lastActivityAt || 0));
    return { rooms };
  }));

  // ── 4. Create an extra project-specific Production Room ──────────────────
  router.post('/', handle(async req => {
    const uid = uidOf(req);
    const ownerScopeKind = String(req.body?.ownerScopeKind || 'user') as ProductionRoomOwnerKind;
    const ownerScopeId = String(req.body?.ownerScopeId || (ownerScopeKind === 'user' ? uid : '')).trim();
    const subgroupKind = String(req.body?.subgroupKind || 'none') as ProductionRoomSubgroupKind;
    const subgroupId = req.body?.subgroupId ? String(req.body.subgroupId).trim() : undefined;
    const title = String(req.body?.title || '').trim().slice(0, 120);
    const description = req.body?.description ? String(req.body.description).trim().slice(0, 500) : '';
    const visibility = String(req.body?.visibility || 'INVITE_ONLY') as ProductionRoomVisibility;
    const invitedUids: string[] = Array.isArray(req.body?.invitedUids)
      ? Array.from(new Set<string>(req.body.invitedUids.map((x: unknown) => String(x)).filter((s: string) => ID_RE.test(s)))).slice(0, 200)
      : [];

    if (!title) throw new RoomError('bad_title', 'Give your Production Room a title.', 400);
    if (!VALID_OWNER_KINDS.has(ownerScopeKind) || !ID_RE.test(ownerScopeId)) {
      throw new RoomError('bad_scope', 'Valid ownerScopeKind and ownerScopeId are required.', 400);
    }
    if (!VALID_SUBGROUP_KINDS.has(subgroupKind) || (subgroupId && !ID_RE.test(subgroupId))) {
      throw new RoomError('bad_subgroup', 'Invalid subgroup.', 400);
    }
    if (!VALID_VISIBILITIES.has(visibility)) {
      throw new RoomError('bad_visibility', 'Invalid visibility mode.', 400);
    }

    const ctx = await loadScopeContext(deps, ownerScopeKind, ownerScopeId, subgroupKind, subgroupId);
    const myOrgMembership = ctx.orgMembers.find(m => m.userId === uid && m.status === 'ACTIVE') || null;
    const access = canProvisionRoomForScope({
      uid,
      ownerScopeKind,
      ownerScopeId,
      subgroupKind,
      subgroupId,
      org: ctx.org,
      orgMembership: myOrgMembership,
      business: ctx.business,
      classroom: ctx.classroom,
      classroomRoster: ctx.classroomRoster,
    });
    if (!access.isLead) {
      throw new RoomError('forbidden', 'Only owners or scope leads can create additional Production Rooms.', 403);
    }

    const roomId = `pr_${newId()}`;
    const ts = now();
    const roster = resolveProductionRoomRoster({
      ownerScopeKind,
      ownerScopeId,
      ownerUid: access.ownerUid,
      subgroupKind,
      subgroupId,
      visibility,
      invitedUids: Array.from(new Set([...invitedUids, uid])),
      ...ctx,
    });

    const ownerLabel =
      (req.body?.ownerLabel ? String(req.body.ownerLabel).trim().slice(0, 120) : '') ||
      (ownerScopeKind === 'org' ? String(ctx.org?.name || '') : ownerScopeKind === 'business' ? String(ctx.business?.businessName || '') : '');
    const subgroupLabel =
      (req.body?.subgroupLabel ? String(req.body.subgroupLabel).trim().slice(0, 120) : '') ||
      (subgroupKind === 'department'
        ? String((ctx.org?.ministries || []).find((m: Doc) => m?.id === subgroupId)?.name || '')
        : subgroupKind === 'classroom'
          ? String(ctx.classroom?.title || '')
          : '');

    const room: ProductionRoom = {
      id: roomId,
      isDefault: false,
      enabled: true,
      title,
      ...(description ? { description } : {}),
      ownerScopeKind,
      ownerScopeId,
      ownerUid: access.ownerUid,
      ...(ownerLabel ? { ownerLabel } : {}),
      subgroupKind,
      ...(subgroupId ? { subgroupId } : {}),
      ...(subgroupLabel ? { subgroupLabel } : {}),
      visibility,
      invitedUids: invitedUids.filter(u => u !== access.ownerUid),
      leadUids: Array.from(new Set([...roster.leadUids, uid])).sort(),
      memberUids: roster.memberUids,
      alertPrefs: {},
      chatRoomId: productionRoomChatId(roomId),
      defaultBoardId: productionRoomDefaultBoardId(roomId),
      boardIds: [productionRoomDefaultBoardId(roomId)],
      linkedAssetIds: [],
      activeSession: null,
      createdAt: ts,
      updatedAt: ts,
      lastActivityAt: ts,
    };

    await deps.set(`productionRooms/${roomId}`, room);
    await syncLinkedRoomRecords(deps, room, ts);

    if (invitedUids.length) {
      await emitRoomAlerts(deps, room, 'INVITED', uid, room.title, { targetUids: invitedUids, tab: 'CHAT' });
    }
    return { room };
  }));

  // ── 5. Fetch single room + hydrated members + quota summary ──────────────
  router.get('/:roomId', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room, org } = await loadRoomAndGuard(roomId, uid, 'read');
    const ctx = await loadScopeContext(deps, room.ownerScopeKind, room.ownerScopeId, room.subgroupKind || 'none', room.subgroupId);
    const resolved = resolveProductionRoomRoster({
      ownerScopeKind: room.ownerScopeKind,
      ownerScopeId: room.ownerScopeId,
      ownerUid: room.ownerUid,
      subgroupKind: room.subgroupKind || 'none',
      subgroupId: room.subgroupId,
      visibility: room.visibility || 'INVITE_ONLY',
      invitedUids: room.invitedUids || [],
      ...ctx,
    });
    const [members, quota, boards] = await Promise.all([
      hydrateRoomMembers(deps, room, resolved.sourcesByUid),
      computeQuotaSummary(deps, room),
      Promise.all((room.boardIds || [room.defaultBoardId]).map(id => deps.get(`collab_projects/${id}`).then(b => (b ? { id, name: String(b.name || 'Board'), telaRevision: Number(b.telaRevision || 0), updatedAt: Number(b.updatedAt || 0) } : null)))),
    ]);
    return {
      room,
      members,
      boards: boards.filter(Boolean),
      canCollaborate: canCollaborateInProductionRoom(uid, room),
      canManage: canManageProductionRoom(uid, room, org),
      canGovernStorage: canGovernProductionRoomStorage(uid, room, org || ctx.business),
      quota: {
        scopeKind: room.ownerScopeKind,
        scopeId: room.ownerScopeId,
        usedBytes: quota.usedBytes,
        capBytes: quota.capBytes,
        roomBytes: quota.roomBytes,
      },
    };
  }));

  // ── 6. Update room metadata / visibility / archive ───────────────────────
  router.patch('/:roomId', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'manage');
    const patch: Doc = { updatedAt: now() };
    let visibilityChanged = false;

    if (typeof req.body?.title === 'string') {
      const t = req.body.title.trim().slice(0, 120);
      if (!t) throw new RoomError('bad_title', 'Title cannot be empty.', 400);
      patch.title = t;
    }
    if (typeof req.body?.description === 'string') {
      patch.description = req.body.description.trim().slice(0, 500);
    }
    if (typeof req.body?.visibility === 'string') {
      const v = req.body.visibility as ProductionRoomVisibility;
      if (!VALID_VISIBILITIES.has(v)) throw new RoomError('bad_visibility', 'Invalid visibility.', 400);
      if (v !== room.visibility) {
        patch.visibility = v;
        visibilityChanged = true;
      }
    }
    if (typeof req.body?.archived === 'boolean') {
      if (room.isDefault && req.body.archived) {
        throw new RoomError('cannot_archive_default', 'The default Production Room stays active; switch it to Invite-Only to keep it private.', 400);
      }
      patch.archived = req.body.archived;
    }

    await deps.patch(`productionRooms/${roomId}`, patch);
    if (visibilityChanged || patch.title) {
      const synced = await syncProductionRoomMembership(roomId, deps);
      return { room: synced || { ...room, ...patch } };
    }
    return { room: { ...room, ...patch } };
  }));

  // ── 7. Invite / remove collaborators (internal or external guests) ───────
  router.post('/:roomId/invites', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'manage');
    const rawUids: string[] = Array.isArray(req.body?.uids)
      ? req.body.uids.map(String)
      : req.body?.uid
        ? [String(req.body.uid)]
        : [];
    const cleanUids = Array.from(new Set(rawUids.map(s => s.trim()).filter(s => ID_RE.test(s)))).slice(0, 100);
    if (!cleanUids.length) throw new RoomError('bad_invite', 'Choose at least one user to invite.', 400);

    const existingInvites = new Set(room.invitedUids || []);
    const newlyAdded = cleanUids.filter(id => !existingInvites.has(id) && !(room.memberUids || []).includes(id));
    const nextInvited = Array.from(new Set([...(room.invitedUids || []), ...cleanUids]));

    await deps.patch(`productionRooms/${roomId}`, { invitedUids: nextInvited, updatedAt: now() });
    const synced = (await syncProductionRoomMembership(roomId, deps)) || { ...room, invitedUids: nextInvited };

    if (newlyAdded.length) {
      await emitRoomAlerts(deps, synced, 'INVITED', uid, synced.title, { targetUids: newlyAdded, tab: 'CHAT' });
    }
    return { room: synced, invited: newlyAdded };
  }));

  router.delete('/:roomId/invites/:targetUid', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const targetUid = String(req.params.targetUid || '').trim();
    const { room } = await loadRoomAndGuard(roomId, uid, 'manage');
    if (targetUid === room.ownerUid) {
      throw new RoomError('cannot_remove_owner', 'The room owner cannot be removed.', 400);
    }
    const nextInvited = (room.invitedUids || []).filter(u => u !== targetUid);
    await deps.patch(`productionRooms/${roomId}`, { invitedUids: nextInvited, updatedAt: now() });
    const synced = (await syncProductionRoomMembership(roomId, deps)) || { ...room, invitedUids: nextInvited };
    return { room: synced };
  }));

  // ── 8. Force roster re-sync ──────────────────────────────────────────────
  router.post('/:roomId/sync-roster', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    await loadRoomAndGuard(roomId, uid, 'read');
    const synced = await syncProductionRoomMembership(roomId, deps);
    return { room: synced };
  }));

  // ── 9. Scoped assets list + linked Content HQ assets + quota ─────────────
  router.get('/:roomId/assets', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'read');
    const quota = await computeQuotaSummary(deps, room);
    const roomAssets = quota.scopeAssets
      .filter(r => r.data.productionRoomId === room.id && !r.data.deletedAt)
      .map(r => hqRecordForClient({ ...r.data, id: r.id }))
      .sort((a, b) => Number(b.uploadedAt || 0) - Number(a.uploadedAt || 0));

    const linkedAssets = (
      await Promise.all(
        (room.linkedAssetIds || []).slice(0, 100).map(async id => {
          const a = await deps.get(`orgAssets/${id}`);
          return a && !a.deletedAt ? hqRecordForClient({ ...a, id, _linkedToRoom: true }) : null;
        }),
      )
    ).filter(Boolean);

    return {
      assets: roomAssets,
      linkedAssets,
      quota: {
        scopeKind: room.ownerScopeKind,
        scopeId: room.ownerScopeId,
        usedBytes: quota.usedBytes,
        capBytes: quota.capBytes,
        roomBytes: quota.roomBytes,
      },
    };
  }));

  // ── 10. Server-mediated upload begin / parts / complete / abort ──────────
  // Supports both new room assets AND new versions of an existing room asset (replaceAssetId).
  router.post('/:roomId/assets/begin', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'collaborate');

    const name = String(req.body?.name || '').trim();
    const mime = String(req.body?.mime || 'application/octet-stream').trim();
    const size = Number(req.body?.size);
    const folder = req.body?.folder ? String(req.body.folder).trim().slice(0, 120) : room.title.slice(0, 120);
    const origin = String(req.body?.origin || 'UPLOAD');
    const recordingDurationSec = req.body?.recordingDurationSec != null ? Math.max(0, Number(req.body.recordingDurationSec)) : undefined;
    const replaceAssetId = req.body?.replaceAssetId ? String(req.body.replaceAssetId).trim() : undefined;
    const changeNote = req.body?.changeNote ? String(req.body.changeNote).trim().slice(0, 500) : undefined;

    if (!name || name.length > 255 || BAD_NAME.test(name)) {
      throw new RoomError('bad_name', 'File names must be 1–255 characters without slashes.', 400);
    }
    if (!MIME_RE.test(mime)) throw new RoomError('bad_type', 'Unsupported MIME type.', 400);
    if (!Number.isSafeInteger(size) || size <= 0) throw new RoomError('bad_size', 'File size must be positive.', 400);
    if (size > HQ_MAX_FILE_BYTES) throw new RoomError('too_large', 'Files can be up to 25 GB.', 413);
    if (!VALID_ORIGINS.has(origin)) throw new RoomError('bad_origin', 'Invalid asset origin.', 400);

    let nextVersion = 1;
    let targetAssetId = newId();
    if (replaceAssetId) {
      if (!ID_RE.test(replaceAssetId)) throw new RoomError('bad_id', 'Invalid asset id.', 400);
      const existing = await deps.get(`orgAssets/${replaceAssetId}`);
      if (!existing || existing.productionRoomId !== roomId) {
        throw new RoomError('not_found', 'Target room asset not found.', 404);
      }
      targetAssetId = replaceAssetId;
      nextVersion = Number(existing.versionCount || 1) + 1;
    }

    // Enforce the ROOM OWNER's allocated storage cap (including pending in-flight uploads).
    const ts = now();
    const [quota, pendingRows] = await Promise.all([
      computeQuotaSummary(deps, room),
      deps.query('prUploads', [{ field: 'scopeId', value: room.ownerScopeId }, { field: 'status', value: 'pending' }], 200),
    ]);
    const reservedBytes = pendingRows
      .filter(r => ts - Number(r.data.createdAt || 0) < RESERVATION_TTL_MS)
      .reduce((sum, r) => sum + Number(r.data.size || 0), 0);

    if (quota.capBytes > 0 && quota.usedBytes + reservedBytes + size > quota.capBytes) {
      await deps.create('hqAuditLog', {
        kind: 'QUOTA_REJECTED',
        scopeKind: room.ownerScopeKind,
        scopeId: room.ownerScopeId,
        productionRoomId: room.id,
        actorUid: uid,
        usedBytes: quota.usedBytes,
        capBytes: quota.capBytes,
        incomingBytes: size,
        createdAt: ts,
      }).catch(() => {});
      throw new RoomError(
        'OVER_CAP',
        `This Production Room's owner storage is full (${Math.round(quota.capBytes / 1024 ** 3)} GB limit). Free up space or upgrade storage to continue.`,
        413,
      );
    }

    const uploadId = newId();
    const safeName = name.replace(/[^\w.\-]+/g, '_');

    // Path A: B2 direct signed upload (single PUT or resumable multipart).
    const cfg = deps.b2Enabled() ? deps.s3() : null;
    if (cfg) {
      const key = hqB2Key(room.ownerScopeKind, room.ownerScopeId, targetAssetId, nextVersion);
      const plan = planUpload(size);
      const multipartId = plan.mode === 'multipart' ? await createMultipart(cfg, key, mime, deps.fetch) : null;
      await deps.set(`prUploads/${uploadId}`, {
        uploadId,
        roomId,
        uid,
        scopeKind: room.ownerScopeKind,
        scopeId: room.ownerScopeId,
        assetId: targetAssetId,
        replaceAssetId: replaceAssetId || null,
        version: nextVersion,
        changeNote: changeNote || null,
        transport: 'b2',
        key,
        storagePath: `${B2_PREFIX}${key}`,
        name,
        mime,
        size,
        folder,
        origin,
        recordingDurationSec: recordingDurationSec ?? null,
        mode: plan.mode,
        multipartId,
        parts: plan.mode === 'multipart' ? plan.parts : 1,
        partSize: plan.mode === 'multipart' ? plan.partSize : size,
        status: 'pending',
        createdAt: ts,
      });
      if (plan.mode === 'single') {
        return {
          uploadId,
          assetId: targetAssetId,
          transport: 'b2',
          mode: 'single',
          url: putUrl(cfg, key, size, mime, 900, new Date(ts)),
          headers: { 'Content-Type': mime },
        };
      }
      return {
        uploadId,
        assetId: targetAssetId,
        transport: 'b2',
        mode: 'multipart',
        partSize: plan.partSize,
        parts: plan.parts,
      };
    }

    // Path B: Firebase Storage — direct browser upload when storage.rules allow, OR server proxy
    // when an external guest uploads into a user-scoped room (storage.rules locks user/{uid}).
    const storagePath = `protected-hq/${room.ownerScopeKind}/${room.ownerScopeId}/${targetAssetId}/v${nextVersion}_${safeName}`;
    const canClientWriteStorage = room.ownerScopeKind !== 'user' || room.ownerScopeId === uid;
    const transport = canClientWriteStorage ? 'firebase_client' : 'server_proxy';
    if (transport === 'server_proxy' && size > MAX_SERVER_PROXY_BYTES) {
      throw new RoomError(
        'too_large_for_proxy',
        'Files over 150 MB from invited guests require B2 storage enabled on the server.',
        413,
      );
    }

    await deps.set(`prUploads/${uploadId}`, {
      uploadId,
      roomId,
      uid,
      scopeKind: room.ownerScopeKind,
      scopeId: room.ownerScopeId,
      assetId: targetAssetId,
      replaceAssetId: replaceAssetId || null,
      version: nextVersion,
      changeNote: changeNote || null,
      transport,
      storagePath,
      name,
      mime,
      size,
      folder,
      origin,
      recordingDurationSec: recordingDurationSec ?? null,
      status: 'pending',
      createdAt: ts,
    });

    return {
      uploadId,
      assetId: targetAssetId,
      transport,
      storagePath,
      ...(transport === 'server_proxy' ? { uploadUrl: `/api/production-rooms/${encodeURIComponent(roomId)}/assets/${encodeURIComponent(uploadId)}/bytes` } : {}),
    };
  }));

  router.post('/:roomId/assets/:uploadId/parts', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const uploadId = String(req.params.uploadId || '');
    await loadRoomAndGuard(roomId, uid, 'collaborate');
    const upload = await deps.get(`prUploads/${uploadId}`);
    if (!upload || upload.roomId !== roomId || upload.uid !== uid || upload.status !== 'pending' || upload.transport !== 'b2') {
      throw new RoomError('not_found', 'Multipart upload not found.', 404);
    }
    const cfg = deps.s3();
    if (!cfg) throw new RoomError('not_configured', 'Storage not configured.', 503);
    const nums: number[] = Array.isArray(req.body?.partNumbers) ? req.body.partNumbers.map((n: unknown) => Number(n)) : [];
    const valid: number[] = Array.from(new Set<number>(nums.filter((n: number) => Number.isSafeInteger(n) && n >= 1 && n <= Math.min(upload.parts, MAX_PARTS)))).slice(0, 100);
    if (!valid.length) throw new RoomError('bad_parts', 'Provide valid partNumbers.', 400);
    const at = new Date(now());
    const parts = valid.map(partNumber => ({
      partNumber,
      url: partUrl(cfg, String(upload.key), String(upload.multipartId), partNumber, 900, at),
    }));
    return { parts };
  }));

  router.post('/:roomId/assets/:uploadId/complete', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const uploadId = String(req.params.uploadId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'collaborate');
    const upload = await deps.get(`prUploads/${uploadId}`);
    if (!upload || upload.roomId !== roomId || upload.uid !== uid || upload.status !== 'pending') {
      throw new RoomError('not_found', 'Upload reservation not found.', 404);
    }

    let trueSize = Number(upload.actualSize || upload.size || 0);
    if (upload.transport === 'b2') {
      const cfg = deps.s3();
      if (!cfg) throw new RoomError('not_configured', 'Storage not configured.', 503);
      if (upload.mode === 'multipart') {
        const parts = Array.isArray(req.body?.parts) ? req.body.parts : [];
        if (parts.length !== Number(upload.parts)) {
          throw new RoomError('incomplete_parts', 'All multipart pieces are required before completing.', 400);
        }
        await completeMultipart(cfg, String(upload.key), String(upload.multipartId), parts, deps.fetch);
      }
      const measured = await headSize(cfg, String(upload.key), deps.fetch);
      if (measured == null || measured <= 0) throw new RoomError('missing_object', 'Uploaded object not found.', 400);
      trueSize = measured;
    } else if (upload.transport === 'firebase_client' && deps.gcsHeadSize) {
      const measured = await deps.gcsHeadSize(String(upload.storagePath)).catch(() => null);
      if (measured && measured > 0) trueSize = measured;
    } else if (upload.transport === 'server_proxy' && !upload.bytesReceived) {
      throw new RoomError('missing_object', 'Upload bytes were not received.', 400);
    }

    const ts = now();
    const versionId = newId();
    const uploaderProfile = await deps.get(`users/${uid}`).catch(() => null);
    const uploaderName = String(uploaderProfile?.displayName || uploaderProfile?.name || 'Member');
    const kind = assetKindFromMime(String(upload.mime), String(upload.name));

    const versionDoc = {
      id: versionId,
      assetId: String(upload.assetId),
      version: Number(upload.version || 1),
      storagePath: String(upload.storagePath),
      name: String(upload.name),
      mimeType: String(upload.mime),
      sizeBytes: trueSize,
      uploadedByUid: uid,
      uploadedByName: uploaderName,
      createdAt: ts,
      ...(upload.changeNote ? { changeNote: String(upload.changeNote) } : {}),
    };
    await deps.set(`hqAssetVersions/${versionId}`, versionDoc);

    let assetRecord: Doc;
    if (upload.replaceAssetId) {
      const existing = (await deps.get(`orgAssets/${upload.assetId}`)) || {};
      const patch = {
        currentVersionId: versionId,
        versionCount: Number(upload.version || 2),
        name: String(upload.name),
        kind,
        mimeType: String(upload.mime),
        sizeBytes: trueSize,
        status: 'DRAFT',
        scanStatus: 'PENDING',
        scanReason: '',
        access: 'restricted',
        accessUids: room.memberUids,
        hqWriteUids: room.memberUids,
      };
      await deps.patch(`orgAssets/${upload.assetId}`, patch);
      assetRecord = { ...existing, ...patch, id: String(upload.assetId) };
      await deps.create('hqActivity', {
        assetId: String(upload.assetId),
        scopeKind: room.ownerScopeKind,
        scopeId: room.ownerScopeId,
        actorUid: uid,
        actorName: uploaderName,
        action: 'NEW_VERSION',
        meta: { version: Number(upload.version || 2), name: String(upload.name) },
        createdAt: ts,
      });
    } else {
      assetRecord = {
        id: String(upload.assetId),
        scopeKind: room.ownerScopeKind,
        scopeId: room.ownerScopeId,
        uploadedByUid: uid,
        name: String(upload.name),
        kind,
        mimeType: String(upload.mime),
        url: `/api/hq/assets/${encodeURIComponent(String(upload.assetId))}/download`,
        storagePath: String(upload.storagePath),
        sizeBytes: trueSize,
        folder: String(upload.folder || room.title),
        ...(room.subgroupKind === 'department' && room.subgroupId ? { departmentId: room.subgroupId, departmentName: room.subgroupLabel || '' } : {}),
        productionRoomId: room.id,
        productionAssetOrigin: String(upload.origin || 'UPLOAD'),
        ...(upload.recordingDurationSec != null ? { recordingDurationSec: Number(upload.recordingDurationSec) } : {}),
        access: 'restricted',
        accessUids: room.memberUids,
        hqWriteUids: room.memberUids,
        status: 'DRAFT',
        scanStatus: 'PENDING',
        versionCount: 1,
        currentVersionId: versionId,
        uploadedAt: ts,
      };
      await deps.set(`orgAssets/${upload.assetId}`, assetRecord);
      await deps.create('hqActivity', {
        assetId: String(upload.assetId),
        scopeKind: room.ownerScopeKind,
        scopeId: room.ownerScopeId,
        actorUid: uid,
        actorName: uploaderName,
        action: 'UPLOADED',
        meta: { name: String(upload.name), origin: String(upload.origin || 'UPLOAD') },
        createdAt: ts,
      });
    }

    await deps.remove(`prUploads/${uploadId}`);

    // Kick off malware scan asynchronously (best-effort; asset remains PENDING until scan completes).
    if (deps.triggerScan) {
      void deps.triggerScan(String(upload.assetId)).catch(() => {});
    }

    // Fan out real-time team content alerts!
    const alertKind: ProductionRoomAlertKind = upload.replaceAssetId
      ? 'ASSET_VERSION'
      : upload.origin === 'RECORDING_VIDEO' || upload.origin === 'RECORDING_AUDIO'
        ? 'RECORDING_SAVED'
        : 'ASSET_UPLOADED';
    await emitRoomAlerts(deps, room, alertKind, uid, String(upload.name), {
      itemId: String(upload.assetId),
      tab: 'ASSETS',
      durationSec: upload.recordingDurationSec ?? undefined,
      versionNumber: Number(upload.version || 1),
    });

    return { asset: hqRecordForClient(assetRecord), version: versionDoc };
  }));

  router.delete('/:roomId/assets/:uploadId', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const uploadId = String(req.params.uploadId || '');
    await loadRoomAndGuard(roomId, uid, 'collaborate');
    const upload = await deps.get(`prUploads/${uploadId}`);
    if (!upload || upload.roomId !== roomId || upload.uid !== uid) return { ok: true };
    if (upload.transport === 'b2' && upload.mode === 'multipart' && upload.multipartId) {
      const cfg = deps.s3();
      if (cfg) await abortMultipart(cfg, String(upload.key), String(upload.multipartId), deps.fetch).catch(() => {});
    }
    await deps.remove(`prUploads/${uploadId}`);
    return { ok: true };
  }));

  // ── 11. Link / unlink an existing Content HQ asset into the room ─────────
  router.post('/:roomId/assets/link', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'collaborate');
    const assetId = String(req.body?.assetId || '').trim();
    const unlink = req.body?.unlink === true;
    if (!ID_RE.test(assetId)) throw new RoomError('bad_id', 'Valid assetId is required.', 400);

    const existing = room.linkedAssetIds || [];
    if (unlink) {
      const next = existing.filter(id => id !== assetId);
      await deps.patch(`productionRooms/${roomId}`, { linkedAssetIds: next, updatedAt: now() });
      return { linkedAssetIds: next };
    }

    const asset = await deps.get(`orgAssets/${assetId}`);
    if (!asset || asset.deletedAt) throw new RoomError('not_found', 'Asset not found.', 404);
    if (asset.scopeKind !== room.ownerScopeKind || asset.scopeId !== room.ownerScopeId) {
      throw new RoomError('scope_mismatch', 'Only assets from the same account or organization can be linked without copying.', 403);
    }

    const next = Array.from(new Set([...existing, assetId])).slice(0, 200);
    await deps.patch(`productionRooms/${roomId}`, { linkedAssetIds: next, updatedAt: now() });
    await emitRoomAlerts(deps, room, 'ASSET_UPLOADED', uid, String(asset.name || 'Linked asset'), {
      itemId: assetId,
      tab: 'ASSETS',
    });
    return { linkedAssetIds: next };
  }));

  // ── 12. Create additional Tela collaborative boards inside the room ──────
  router.post('/:roomId/boards', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'collaborate');
    const name = String(req.body?.name || '').trim().slice(0, 120);
    if (!name) throw new RoomError('bad_name', 'Give the board a title.', 400);
    const boardId = `prodroom_board_${roomId}_${newId()}`.slice(0, 128);
    const ts = now();
    await deps.set(`collab_projects/${boardId}`, {
      id: boardId,
      name,
      chatRoomId: room.chatRoomId,
      productionRoomId: room.id,
      ownerId: uid,
      assets: [],
      linkedAssets: [],
      links: [],
      telaRevision: 0,
      updatedAt: ts,
    });
    const nextBoardIds = Array.from(new Set([...(room.boardIds || [room.defaultBoardId]), boardId])).slice(0, 50);
    await deps.patch(`productionRooms/${roomId}`, { boardIds: nextBoardIds, updatedAt: ts });
    await emitRoomAlerts(deps, room, 'BOARD_CHECKPOINT', uid, name, { itemId: boardId, tab: 'BOARD' });
    return { board: { id: boardId, name, telaRevision: 0, updatedAt: ts }, boardIds: nextBoardIds };
  }));

  // ── 13. Verified team alert trigger (board checkpoints, live sessions) ───
  router.post('/:roomId/notify', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'collaborate');
    const kind = String(req.body?.kind || '') as ProductionRoomAlertKind;
    if (!['BOARD_CHECKPOINT', 'LIVE_STARTED', 'REVIEW_REQUESTED'].includes(kind)) {
      throw new RoomError('bad_kind', 'Unsupported notification kind.', 400);
    }
    const itemTitle = String(req.body?.itemTitle || room.title).trim().slice(0, 160);
    const itemId = req.body?.itemId ? String(req.body.itemId).trim() : undefined;
    const targetUids = Array.isArray(req.body?.targetUids)
      ? req.body.targetUids.map(String).filter(id => room.memberUids.includes(id))
      : undefined;
    const delivered = await emitRoomAlerts(deps, room, kind, uid, itemTitle, { itemId, targetUids });
    return { ok: true, delivered };
  }));

  // ── 14. Member alert preferences (ALL | MENTIONS_AND_REVIEWS | MUTED) ────
  router.patch('/:roomId/alert-prefs', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'read');
    const level = String(req.body?.level || '') as ProductionRoomAlertLevel;
    if (!VALID_ALERT_LEVELS.has(level)) {
      throw new RoomError('bad_level', 'Alert level must be ALL, MENTIONS_AND_REVIEWS, or MUTED.', 400);
    }
    const nextPrefs = { ...(room.alertPrefs || {}), [uid]: level };
    await deps.patch(`productionRooms/${roomId}`, { alertPrefs: nextPrefs });
    return { level, alertPrefs: nextPrefs };
  }));

  // ── 15. Lightweight active live session presence banner ──────────────────
  router.post('/:roomId/session', handle(async req => {
    const uid = uidOf(req);
    const roomId = String(req.params.roomId || '');
    const { room } = await loadRoomAndGuard(roomId, uid, 'collaborate');
    const active = req.body?.active !== false;
    if (!active) {
      if (!room.activeSession || room.activeSession.hostUid === uid || room.leadUids.includes(uid)) {
        await deps.patch(`productionRooms/${roomId}`, { activeSession: null, updatedAt: now() });
      }
      return { activeSession: null };
    }
    const mode = ['VIDEO', 'AUDIO', 'SOLO_RECORD'].includes(String(req.body?.mode))
      ? (String(req.body.mode) as 'VIDEO' | 'AUDIO' | 'SOLO_RECORD')
      : 'VIDEO';
    const profile = await deps.get(`users/${uid}`).catch(() => null);
    const hostName = String(profile?.displayName || profile?.name || 'Member');
    const session = {
      mode,
      hostUid: uid,
      hostName,
      startedAt: now(),
      recording: req.body?.recording === true,
    };
    await deps.patch(`productionRooms/${roomId}`, { activeSession: session, updatedAt: session.startedAt });
    if (req.body?.notify !== false && mode !== 'SOLO_RECORD') {
      await emitRoomAlerts(deps, room, 'LIVE_STARTED', uid, room.title, { tab: 'STAGE' });
    }
    return { activeSession: session };
  }));

  return router;
}
