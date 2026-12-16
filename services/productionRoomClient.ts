// services/productionRoomClient.ts — Client API + upload orchestrator for Production Rooms.
// Handles all 3 server-negotiated upload transports (B2 single/multipart, Firebase Storage
// direct resumable, and server proxy for invited external guests on user-scoped rooms).

import { ref, uploadBytesResumable } from 'firebase/storage';
import { auth, storage } from './firebase';
import type { OrgAsset } from './orgAssets';
import type {
  HqAssetVersion,
  ProductionRoom,
  ProductionRoomAlertLevel,
  ProductionRoomMemberInfo,
  ProductionRoomOwnerKind,
  ProductionRoomQuotaSummary,
  ProductionRoomSubgroupKind,
  ProductionRoomVisibility,
} from '../types';

export type ProductionRoomTab = 'CHAT' | 'ASSETS' | 'BOARD' | 'STAGE' | 'PEOPLE';

export interface ProductionRoomBoardSummary {
  id: string;
  name: string;
  telaRevision: number;
  updatedAt: number;
}

export interface ProductionRoomDetail {
  room: ProductionRoom;
  members: ProductionRoomMemberInfo[];
  boards: ProductionRoomBoardSummary[];
  canCollaborate: boolean;
  canManage: boolean;
  canGovernStorage: boolean;
  quota: ProductionRoomQuotaSummary;
}

export interface ProductionRoomOpenRequest {
  roomId: string;
  tab?: ProductionRoomTab;
  itemId?: string;
}

let pendingRoomOpen: ProductionRoomOpenRequest | null = null;
export function openProductionRoomGlobal(req: ProductionRoomOpenRequest): void {
  pendingRoomOpen = req;
  window.dispatchEvent(new CustomEvent('plajah:openProductionRoom', { detail: req }));
}
export function consumePendingProductionRoom(): ProductionRoomOpenRequest | null {
  const cur = pendingRoomOpen;
  pendingRoomOpen = null;
  return cur;
}

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to access Production Rooms.');
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}`, ...(extra || {}) };
}

async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeaders(
    init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : undefined,
  );
  const res = await fetch(`/api/production-rooms${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
  });
  const data = await res.json().catch(() => ({} as any));
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & { code?: string; status?: number };
    err.code = data?.code;
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function ensureDefaultProductionRoom(params: {
  ownerScopeKind: ProductionRoomOwnerKind;
  ownerScopeId: string;
  subgroupKind?: ProductionRoomSubgroupKind;
  subgroupId?: string;
  ownerLabel?: string;
  subgroupLabel?: string;
}): Promise<{ room: ProductionRoom; quota: ProductionRoomQuotaSummary; created?: boolean }> {
  return apiJson('/ensure-default', { method: 'POST', body: JSON.stringify(params) });
}

export async function listMyProductionRooms(): Promise<ProductionRoom[]> {
  const res = await apiJson<{ rooms: ProductionRoom[] }>('/mine');
  return res.rooms || [];
}

export async function listScopeProductionRooms(params: {
  ownerScopeKind: ProductionRoomOwnerKind;
  ownerScopeId: string;
  subgroupKind?: ProductionRoomSubgroupKind;
  subgroupId?: string;
}): Promise<ProductionRoom[]> {
  const q = new URLSearchParams({ ownerScopeKind: params.ownerScopeKind, ownerScopeId: params.ownerScopeId });
  if (params.subgroupKind) q.set('subgroupKind', params.subgroupKind);
  if (params.subgroupId) q.set('subgroupId', params.subgroupId);
  const res = await apiJson<{ rooms: ProductionRoom[] }>(`/scope?${q.toString()}`);
  return res.rooms || [];
}

export async function createProductionRoom(params: {
  ownerScopeKind: ProductionRoomOwnerKind;
  ownerScopeId: string;
  subgroupKind?: ProductionRoomSubgroupKind;
  subgroupId?: string;
  ownerLabel?: string;
  subgroupLabel?: string;
  title: string;
  description?: string;
  visibility?: ProductionRoomVisibility;
  invitedUids?: string[];
}): Promise<ProductionRoom> {
  const res = await apiJson<{ room: ProductionRoom }>('/', { method: 'POST', body: JSON.stringify(params) });
  return res.room;
}

export async function fetchProductionRoomDetail(roomId: string): Promise<ProductionRoomDetail> {
  return apiJson<ProductionRoomDetail>(`/${encodeURIComponent(roomId)}`);
}

export async function updateProductionRoom(
  roomId: string,
  patch: Partial<Pick<ProductionRoom, 'title' | 'description' | 'visibility' | 'archived'>>,
): Promise<ProductionRoom> {
  const res = await apiJson<{ room: ProductionRoom }>(`/${encodeURIComponent(roomId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.room;
}

export async function inviteToProductionRoom(roomId: string, uids: string[]): Promise<{ room: ProductionRoom; invited: string[] }> {
  return apiJson(`/${encodeURIComponent(roomId)}/invites`, { method: 'POST', body: JSON.stringify({ uids }) });
}

export async function removeProductionRoomInvite(roomId: string, targetUid: string): Promise<ProductionRoom> {
  const res = await apiJson<{ room: ProductionRoom }>(
    `/${encodeURIComponent(roomId)}/invites/${encodeURIComponent(targetUid)}`,
    { method: 'DELETE' },
  );
  return res.room;
}

export async function syncProductionRoomRoster(roomId: string): Promise<ProductionRoom> {
  const res = await apiJson<{ room: ProductionRoom }>(`/${encodeURIComponent(roomId)}/sync-roster`, { method: 'POST' });
  return res.room;
}

export async function listProductionRoomAssets(roomId: string): Promise<{
  assets: OrgAsset[];
  linkedAssets: OrgAsset[];
  quota: ProductionRoomQuotaSummary;
}> {
  return apiJson(`/${encodeURIComponent(roomId)}/assets`);
}

export async function linkAssetToProductionRoom(roomId: string, assetId: string, unlink = false): Promise<string[]> {
  const res = await apiJson<{ linkedAssetIds: string[] }>(`/${encodeURIComponent(roomId)}/assets/link`, {
    method: 'POST',
    body: JSON.stringify({ assetId, unlink }),
  });
  return res.linkedAssetIds || [];
}

export async function createProductionRoomBoard(roomId: string, name: string): Promise<{
  board: ProductionRoomBoardSummary;
  boardIds: string[];
}> {
  return apiJson(`/${encodeURIComponent(roomId)}/boards`, {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function notifyProductionRoom(
  roomId: string,
  payload: {
    kind: 'BOARD_CHECKPOINT' | 'LIVE_STARTED' | 'REVIEW_REQUESTED';
    itemTitle: string;
    itemId?: string;
    targetUids?: string[];
  },
): Promise<{ ok: boolean; delivered: number }> {
  return apiJson(`/${encodeURIComponent(roomId)}/notify`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function setProductionRoomAlertPrefs(
  roomId: string,
  level: ProductionRoomAlertLevel,
): Promise<{ level: ProductionRoomAlertLevel; alertPrefs: Record<string, ProductionRoomAlertLevel> }> {
  return apiJson(`/${encodeURIComponent(roomId)}/alert-prefs`, {
    method: 'PATCH',
    body: JSON.stringify({ level }),
  });
}

export async function setProductionRoomLiveSession(
  roomId: string,
  payload: { active: boolean; mode?: 'VIDEO' | 'AUDIO' | 'SOLO_RECORD'; recording?: boolean; notify?: boolean },
): Promise<{ activeSession: ProductionRoom['activeSession'] }> {
  return apiJson(`/${encodeURIComponent(roomId)}/session`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

function inferMime(file: File | Blob, fileName: string): string {
  if (file.type && file.type !== 'application/octet-stream') return file.type;
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    m4a: 'audio/mp4',
    pdf: 'application/pdf',
    txt: 'text/plain',
    md: 'text/markdown',
    csv: 'text/csv',
    fdx: 'application/xml',
    fountain: 'text/plain',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
  return map[ext] || 'application/octet-stream';
}

function putBlobWithProgress(
  url: string,
  blob: Blob,
  headers: Record<string, string>,
  onProgress?: (pct: number) => void,
): Promise<{ etag?: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = e => {
      if (e.lengthComputable && e.total > 0) onProgress?.((e.loaded / e.total) * 100);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag') || undefined;
        resolve({ etag });
      } else {
        let msg = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText || '{}');
          if (parsed?.error) msg = parsed.error;
        } catch { /* ignore */ }
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => reject(new Error('Network error during upload.'));
    xhr.send(blob);
  });
}

export interface UploadProductionRoomFileOptions {
  fileName?: string;
  folder?: string;
  origin?: 'UPLOAD' | 'RECORDING_VIDEO' | 'RECORDING_AUDIO' | 'TELA_EXPORT' | 'IMPORTED';
  recordingDurationSec?: number;
  replaceAssetId?: string;
  changeNote?: string;
  onProgress?: (pct: number) => void;
}

/**
 * Server-mediated Production Room file / recording / version upload.
 * Bills strictly against the room owner's Content HQ storage quota, runs across B2,
 * direct Firebase Storage, or server proxy (for external guests on user-scoped rooms),
 * triggers malware scan, and fans out real-time team content alerts on completion.
 */
export async function uploadProductionRoomFile(
  roomId: string,
  file: File | Blob,
  opts: UploadProductionRoomFileOptions = {},
): Promise<{ asset: OrgAsset; version: HqAssetVersion }> {
  const fileName = opts.fileName || (file instanceof File ? file.name : `recording_${Date.now()}.webm`);
  const mime = inferMime(file, fileName);
  const size = file.size;

  const begin = await apiJson<{
    uploadId: string;
    assetId: string;
    transport: 'b2' | 'firebase_client' | 'server_proxy';
    mode?: 'single' | 'multipart';
    url?: string;
    headers?: Record<string, string>;
    partSize?: number;
    parts?: number;
    storagePath?: string;
    uploadUrl?: string;
  }>(`/${encodeURIComponent(roomId)}/assets/begin`, {
    method: 'POST',
    body: JSON.stringify({
      name: fileName,
      mime,
      size,
      folder: opts.folder,
      origin: opts.origin || 'UPLOAD',
      recordingDurationSec: opts.recordingDurationSec,
      replaceAssetId: opts.replaceAssetId,
      changeNote: opts.changeNote,
    }),
  });

  try {
    let completedParts: Array<{ partNumber: number; etag: string }> | undefined;

    if (begin.transport === 'b2') {
      if (begin.mode === 'single' && begin.url) {
        await putBlobWithProgress(begin.url, file, begin.headers || { 'Content-Type': mime }, opts.onProgress);
      } else if (begin.mode === 'multipart' && begin.parts && begin.partSize) {
        completedParts = [];
        const totalParts = begin.parts;
        const partSize = begin.partSize;
        for (let start = 1; start <= totalParts; start += 50) {
          const batchNums: number[] = [];
          for (let p = start; p < Math.min(start + 50, totalParts + 1); p++) batchNums.push(p);
          const signed = await apiJson<{ parts: Array<{ partNumber: number; url: string }> }>(
            `/${encodeURIComponent(roomId)}/assets/${encodeURIComponent(begin.uploadId)}/parts`,
            { method: 'POST', body: JSON.stringify({ partNumbers: batchNums }) },
          );
          for (const part of signed.parts) {
            const sliceStart = (part.partNumber - 1) * partSize;
            const sliceEnd = Math.min(size, sliceStart + partSize);
            const chunk = file.slice(sliceStart, sliceEnd);
            const res = await putBlobWithProgress(part.url, chunk, {}, p => {
              const basePct = ((part.partNumber - 1) / totalParts) * 100;
              opts.onProgress?.(Math.min(99, basePct + p / totalParts));
            });
            completedParts.push({ partNumber: part.partNumber, etag: (res.etag || '').replace(/"/g, '') });
          }
        }
      }
    } else if (begin.transport === 'firebase_client' && begin.storagePath) {
      const uid = auth.currentUser?.uid || '';
      await new Promise<void>((resolve, reject) => {
        const task = uploadBytesResumable(ref(storage, begin.storagePath!), file, {
          contentType: mime,
          customMetadata: { ownerUid: uid },
        });
        task.on(
          'state_changed',
          snap => {
            if (snap.totalBytes > 0) opts.onProgress?.((snap.bytesTransferred / snap.totalBytes) * 100);
          },
          reject,
          () => resolve(),
        );
      });
    } else if (begin.transport === 'server_proxy' && begin.uploadUrl) {
      const headers = await authHeaders({ 'Content-Type': mime });
      await putBlobWithProgress(begin.uploadUrl, file, headers, opts.onProgress);
    } else {
      throw new Error('Unexpected upload transport returned by server.');
    }

    opts.onProgress?.(100);
    return await apiJson<{ asset: OrgAsset; version: HqAssetVersion }>(
      `/${encodeURIComponent(roomId)}/assets/${encodeURIComponent(begin.uploadId)}/complete`,
      { method: 'POST', body: JSON.stringify(completedParts ? { parts: completedParts } : {}) },
    );
  } catch (err) {
    await apiJson(`/${encodeURIComponent(roomId)}/assets/${encodeURIComponent(begin.uploadId)}`, { method: 'DELETE' }).catch(() => {});
    throw err;
  }
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
