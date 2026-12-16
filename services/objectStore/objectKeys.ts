// services/objectStore/objectKeys.ts — where files live in the private bucket and who may touch them.
//
// One private bucket, folders by feature; lifecycle (auto-delete) rules are set per folder prefix:
//
//   collab/{projectId}/{uid}/{assetId}/{proxy|master}.{ext}   shared project media — kept
//   meetings/{free|plus}/{roomId}/{recId}/seg_NNNNN.webm      cloud recordings — deleted after 30 / 365 days
//
// Pure: the server route (routes/objectStore.ts) checks these against the project or chat room, the client
// (services/objectStore/client.ts) builds the same keys, and tests/objectStore.test.ts pins both.

export type ObjectOp = 'get' | 'put' | 'delete';

/** B2 takes up to 5 GB in one PUT; shared media stays under the old Storage rule's 2 GB. */
export const MAX_OBJECT_BYTES = 2 * 1024 * 1024 * 1024;
/** One ~10 s recording segment; 1080p VP9 runs ~3 MB, so this only stops abuse. */
export const MAX_SEGMENT_BYTES = 100 * 1024 * 1024;
/** Signed playback links per request (a 4-hour meeting is ~1,440 segments). */
export const MAX_BATCH_KEYS = 2000;

const PROJECT_RE = /^[\w.-]{1,160}$/;
const UID_RE = /^[\w-]{1,128}$/;
const ASSET_RE = /^a[0-9a-f]{32}$/;
const COLLAB_FILE_RE = /^(proxy|master)\.(webm|ogg|wav|flac|mp3|m4a|json|bin)$/;
const ROOM_RE = /^[\w-]{1,128}$/;
const SEG_RE = /^seg_(\d{5})\.webm$/;
const GAME_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const PLATFORM_RE = /^(win-x64|win-arm64|mac-arm64|linux-x64|android-arm64|ios-arm64|web)$/;
const BUILD_RE = /^b?\d{1,10}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const MIME_RE = /^[\w.+-]{1,40}\/[\w.+-]{1,80}$/;

export interface CollabKey {
  area: 'collab';
  projectId: string;
  uid: string;
  assetId: string;
  tier: 'proxy' | 'master';
}

/** Which folder a recording's segments go in; the lifecycle rule on it is the retention. */
export type RecordingPlan = 'free' | 'plus';

export interface MeetingKey {
  area: 'meetings';
  plan: RecordingPlan;
  roomId: string;
  recId: string;
  seg: number;
}

/** Zero-egress HQ game package manifests and content-addressed chunks (docs/GAME_DELIVERY_ARCHITECTURE.md). */
export interface GamePackageKey {
  area: 'games';
  gameId: string;
  platform: string;
  build: string;
  kind: 'manifest' | 'chunk';
  chunkHash?: string;
}

export type ObjectKey = CollabKey | MeetingKey | GamePackageKey;

/** The thing whose access decides a key: one check covers a whole batch with the same scope. */
export const keyScope = (k: ObjectKey) =>
  k.area === 'collab' ? `collab/${k.projectId}`
    : k.area === 'meetings' ? `meetings/${k.roomId}/${k.recId}`
      : `games/${k.gameId}/${k.platform}/${k.build}`;

export function gameManifestKey(gameId: string, platform: string, build: number | string): string {
  return `games/${gameId}/${platform}/${build}/manifest.json`;
}

export function gameChunkKey(gameId: string, platform: string, build: number | string, sha256: string): string {
  return `games/${gameId}/${platform}/${build}/chunks/${sha256}`;
}

export function meetingSegmentKey(plan: RecordingPlan, roomId: string, recId: string, seg: number): string {
  return `meetings/${plan}/${roomId}/${recId}/seg_${String(seg).padStart(5, '0')}.webm`;
}

export function collabKey(projectId: string, uid: string, assetId: string, tier: 'proxy' | 'master', ext: string): string {
  return `collab/${projectId}/${uid}/${assetId}/${tier}.${ext}`;
}

export function parseObjectKey(key: unknown): ObjectKey | null {
  if (typeof key !== 'string' || key.length > 400) return null;
  const parts = key.split('/');
  if (parts[0] === 'collab' && parts.length === 5) {
    const [, projectId, uid, assetId, file] = parts;
    const m = COLLAB_FILE_RE.exec(file);
    if (!PROJECT_RE.test(projectId) || projectId.startsWith('.') || !UID_RE.test(uid) || !ASSET_RE.test(assetId) || !m) return null;
    return { area: 'collab', projectId, uid, assetId, tier: m[1] as 'proxy' | 'master' };
  }
  if (parts[0] === 'meetings' && parts.length === 5) {
    const [, plan, roomId, recId, file] = parts;
    const m = SEG_RE.exec(file);
    if ((plan !== 'free' && plan !== 'plus') || !ROOM_RE.test(roomId) || !ROOM_RE.test(recId) || !m) return null;
    return { area: 'meetings', plan, roomId, recId, seg: Number(m[1]) };
  }
  if (parts[0] === 'games' && parts.length === 5 && parts[4] === 'manifest.json') {
    const [, gameId, platform, build] = parts;
    if (!GAME_ID_RE.test(gameId) || !PLATFORM_RE.test(platform) || !BUILD_RE.test(build)) return null;
    return { area: 'games', gameId, platform, build, kind: 'manifest' };
  }
  if (parts[0] === 'games' && parts.length === 6 && parts[4] === 'chunks') {
    const [, gameId, platform, build, , hash] = parts;
    if (!GAME_ID_RE.test(gameId) || !PLATFORM_RE.test(platform) || !BUILD_RE.test(build) || !SHA256_RE.test(hash)) return null;
    return { area: 'games', gameId, platform, build, kind: 'chunk', chunkHash: hash };
  }
  return null;
}

export const validMime = (m: unknown): m is string => typeof m === 'string' && MIME_RE.test(m);

/** The parts of a coedit/{projectId} doc the decision needs. */
export interface CollabProjectAccess {
  members?: Record<string, string>;
}

/** null when allowed, else the reason (shown to the person). */
export function collabDecision(op: ObjectOp, k: CollabKey, uid: string, project: CollabProjectAccess | null): string | null {
  const role = project?.members?.[uid];
  if (!role) return 'Only people on this project can open its media.';
  if (op === 'get') return null;
  if (op === 'put') {
    if (k.uid !== uid) return 'You can only upload into your own folder.';
    return role === 'owner' || role === 'editor' ? null : 'Viewers and commenters can’t add media.';
  }
  return k.uid === uid || role === 'owner' ? null : 'Only the person who added it or the project owner can remove it.';
}

/** What the server read for a meetings/… key. */
export interface MeetingAccess {
  room: { participants?: unknown } | null;
  recording: { hostUid?: unknown; mode?: unknown; status?: unknown } | null;
  /** Caller has an active Plajah Plus subscription. */
  paid: boolean;
}

/** null when allowed, else the reason. Uploads only while the host's own cloud recording is running. */
export function meetingDecision(op: ObjectOp, k: MeetingKey, uid: string, a: MeetingAccess): string | null {
  const inRoom = Array.isArray(a.room?.participants) && a.room!.participants.includes(uid);
  if (!inRoom) return 'Only people in this chat can open its recordings.';
  if (op === 'get') return null;
  if (a.recording?.hostUid !== uid) return 'Only the person who recorded this can change it.';
  if (op === 'delete') return null;
  if (a.recording.mode !== 'CLOUD' || a.recording.status !== 'RECORDING') return 'This recording isn’t uploading to the cloud.';
  return k.plan === 'free' || a.paid ? null : 'A year of cloud storage comes with Plajah Plus.';
}

/** null when allowed, else the reason. Any signed-in user may fetch game packages; only staff publish/delete. */
export function gamePackageDecision(op: ObjectOp, _k: GamePackageKey, isStaff: boolean): string | null {
  if (op === 'get') return null;
  return isStaff ? null : 'Only Plajah staff can publish or remove native game packages.';
}
