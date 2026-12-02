// services/drive/client.ts — the browser side of Plajah Drive: API calls + the upload engine.
// Small files go up in one signed PUT; big ones in 64 MiB parts, 4 at a time, each part retried
// up to 3 times, so a dropped connection costs one part, not the whole file. Bytes go straight
// from the browser to B2 — never through our server.

export type DriveScope = { kind: 'u' } | { kind: 'o'; orgId: string; departmentId?: string };

/** Content HQ's review vocabulary — Drive files and HQ assets read the same. */
export const ASSET_STATUSES = ['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'DELIVERED', 'ARCHIVED'] as const;
export type AssetStatus = typeof ASSET_STATUSES[number];
export const ASSET_STATUS_LABEL: Record<AssetStatus, string> = {
  DRAFT: 'Draft', IN_REVIEW: 'In review', CHANGES_REQUESTED: 'Changes requested', APPROVED: 'Approved', DELIVERED: 'Delivered', ARCHIVED: 'Archived',
};
export interface AssetRights { owner?: string; license?: string; expiresAt?: number; territory?: string; credits?: string }

export interface DriveItem {
  id: string; kind: 'file' | 'folder'; name: string; parentId: string | null; departmentId: string | null;
  size: number; mime: string | null; createdAt: number; updatedAt: number; trashedAt: number | null;
  purgeAt: number | null; uploadedBy: string | null; scan: string | null;
  /** Asset fields (older servers leave them out). */
  tags?: string[]; description?: string; status?: AssetStatus | null; rights?: AssetRights | null; brandKit?: boolean;
  starred?: boolean; shared?: number; where?: string;
}

export interface DriveUsage {
  allowance: number; liveBytes: number; trashBytes: number; reservedBytes: number;
  state: { state: 'ok' | 'warn' | 'grace' | 'blocked'; used?: number; graceEndsAt?: number } | string;
  plan?: string | null; staff?: boolean;
}

export type DriveView = 'recent' | 'starred' | 'search' | 'assets';
export interface DriveViewQuery { view: DriveView; q?: string; tag?: string; status?: string; type?: string; brandKit?: boolean; expiring?: boolean }
export interface DriveItemPatch {
  name?: string; parentId?: string | null;
  tags?: string[]; description?: string; status?: AssetStatus | null; rights?: AssetRights | null; brandKit?: boolean;
}

export interface DriveShare {
  id: string; type: 'user' | 'link'; role: 'viewer'; itemId: string; itemKind: 'file' | 'folder'; itemName: string;
  granteeEmail: string | null; expiresAt: number | null; hasPassword: boolean; allowDownload: boolean; createdAt: number;
}
export interface NewShare { type: 'user' | 'link'; emails?: string[]; expiresAt?: number | null; password?: string; allowDownload?: boolean; message?: string }
export interface SharedListing { share: DriveShare; root: DriveItem; items: DriveItem[]; path: Array<{ id: string; name: string }> }

/** Where a share link opens. */
export const shareLinkUrl = (token: string, origin = typeof location !== 'undefined' ? location.origin : 'https://plajah.com') => `${origin}/d/${token}`;

export interface DriveApi {
  usage(org?: string): Promise<DriveUsage>;
  list(org: string | undefined, parent: string | null, trash?: boolean): Promise<{ items: DriveItem[]; path: Array<{ id: string; name: string }> }>;
  createFolder(org: string | undefined, name: string, parentId: string | null): Promise<DriveItem>;
  update(org: string | undefined, id: string, patch: DriveItemPatch): Promise<DriveItem>;
  /** Flat lists across the Drive: recent, starred, search, asset library filters. */
  view?(org: string | undefined, q: DriveViewQuery): Promise<{ items: DriveItem[]; tags: string[] }>;
  star?(org: string | undefined, id: string, on: boolean): Promise<DriveItem>;
  shares?(org: string | undefined, id: string): Promise<DriveShare[]>;
  share?(org: string | undefined, id: string, s: NewShare): Promise<DriveShare[]>;
  unshare?(org: string | undefined, shareId: string): Promise<unknown>;
  sharedWithMe?(): Promise<Array<DriveShare & { item: DriveItem }>>;
  openShared?(shareId: string, parent: string | null): Promise<SharedListing>;
  sharedDownloadUrl?(shareId: string, fileId: string, inline?: boolean): Promise<string>;
  trash(org: string | undefined, id: string): Promise<{ count: number; bytes: number }>;
  restore(org: string | undefined, id: string): Promise<{ count: number; bytes: number }>;
  deleteForever(org: string | undefined, id: string): Promise<{ count: number; bytes: number }>;
  downloadUrl(org: string | undefined, id: string, inline?: boolean): Promise<string>;
  upload(scope: DriveScope, file: File, parentId: string | null, onProgress: (sent: number) => void, signal: AbortSignal): Promise<DriveItem>;
  /**
   * Upload a file that is on this device's disk without loading it into the page: `sendPart` (the Windows app)
   * reads each byte range from disk and PUTs it. Same server flow, retries and resume-by-part as `upload`.
   */
  uploadFromDisk?(
    scope: DriveScope,
    file: { name: string; size: number; mime?: string },
    parentId: string | null,
    sendPart: PartSender,
    onProgress: (sent: number) => void,
    signal: AbortSignal,
  ): Promise<DriveItem>;
}

export class DriveApiError extends Error {
  constructor(msg: string, public status: number, public code?: string) { super(msg); }
}

const PARALLEL = 4;
/** Parts in flight when the app reads them straight from disk (no page memory per part). */
const DISK_PARALLEL = 6;

function toItem(f: any): DriveItem {
  return { id: f.id, kind: 'file', name: f.name, parentId: f.parentId ?? null, departmentId: f.departmentId ?? null, size: f.size, mime: f.mime,
    createdAt: f.createdAt, updatedAt: f.updatedAt, trashedAt: null, purgeAt: null, uploadedBy: f.uploadedBy, scan: f.scan } as DriveItem;
}
const RETRIES = 3;

/** PUT a blob with progress. Resolves with the ETag header (B2 must expose it via CORS). */
function put(url: string, body: Blob, headers: Record<string, string>, onProgress: (n: number) => void, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = e => onProgress(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300
      ? resolve(xhr.getResponseHeader('ETag') ?? '')
      : reject(new DriveApiError(`Storage refused the upload (${xhr.status}).`, xhr.status)));
    xhr.onerror = () => reject(new DriveApiError('Network error while uploading.', 0));
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

/**
 * Sends bytes [start, end) of the upload to a signed URL and resolves with the ETag. The default sender slices a
 * Blob in the page; the Windows app's sender reads the range straight from disk.
 */
export type PartSender = (
  url: string, start: number, end: number, headers: Record<string, string>, onBytes: (n: number) => void, signal: AbortSignal,
) => Promise<string>;

export type SignedBegin =
  | { mode: 'single'; url: string; headers: Record<string, string> }
  | { mode: 'multipart'; partSize: number; parts: number };

/** Send a file to the links a server handed out (Drive or Content HQ). Single PUT, or parts 4 at a
 *  time with retries and re-signing. On any failure or cancel, asks the server to abort, then rethrows. */
export async function runSignedUpload<T>(begin: SignedBegin, file: Blob | { size: number }, api: {
  signParts: (nums: number[]) => Promise<Array<{ partNumber: number; url: string }>>;
  complete: (parts?: Array<{ partNumber: number; etag: string }>) => Promise<T>;
  abort: () => Promise<unknown>;
}, onProgress: (sent: number) => void, signal: AbortSignal, sender?: PartSender, parallel = PARALLEL): Promise<T> {
  const send: PartSender = sender
    ?? ((url, start, end, headers, onBytes, sig) => put(url, (file as Blob).slice(start, end), headers, onBytes, sig));
  try {
    if (begin.mode === 'single') {
      await send(begin.url, 0, file.size, begin.headers, onProgress, signal);
      return await api.complete();
    }
    const sent = new Array<number>(begin.parts).fill(0);
    const report = () => onProgress(sent.reduce((a, b) => a + b, 0));
    const etags: Array<{ partNumber: number; etag: string }> = [];
    const queue = Array.from({ length: begin.parts }, (_, i) => i + 1);
    const urls = new Map<number, string>();
    const sign = async (nums: number[]) => { for (const p of await api.signParts(nums)) urls.set(p.partNumber, p.url); };
    const worker = async () => {
      for (let n = queue.shift(); n !== undefined; n = queue.shift()) {
        if (signal.aborted) throw new DOMException('Upload cancelled', 'AbortError');
        const start = (n - 1) * begin.partSize;
        const end = Math.min(file.size, n * begin.partSize);
        for (let attempt = 1; ; attempt++) {
          if (!urls.has(n)) await sign(queue.slice(0, 99).concat(n));
          try {
            const etag = await send(urls.get(n)!, start, end, {}, b => { sent[n - 1] = b; report(); }, signal);
            if (!etag) throw new DriveApiError('Storage didn’t confirm a part (ETag hidden by CORS).', 0, 'no_etag');
            etags.push({ partNumber: n, etag });
            break;
          } catch (e: any) {
            if (e?.name === 'AbortError' || e?.code === 'no_etag' || attempt >= RETRIES) throw e;
            sent[n - 1] = 0; urls.delete(n); // links can expire; re-sign on retry
            await new Promise(r => setTimeout(r, 800 * attempt));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(parallel, begin.parts) }, worker));
    etags.sort((a, b) => a.partNumber - b.partNumber);
    return await api.complete(etags);
  } catch (e) {
    void api.abort().catch(() => {});
    throw e;
  }
}

export function createDriveApi(opts: { apiBase?: string; getToken: () => Promise<string | null> }): DriveApi {
  const base = `${opts.apiBase ?? ''}/api/drive`;
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await opts.getToken();
    if (!token) throw new DriveApiError('Sign in to use Drive.', 401);
    const r = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new DriveApiError(j.error ?? `HTTP ${r.status}`, r.status, j.code);
    return j as T;
  }
  const q = (o: Record<string, string | undefined | null>) => {
    const s = Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&');
    return s ? `?${s}` : '';
  };

  return {
    usage: org => call('GET', `/usage${q({ org })}`),
    list: (org, parent, trash) => call('GET', `/items${q({ org, parent, trash: trash ? '1' : null })}`),
    createFolder: async (org, name, parentId) => (await call<{ folder: DriveItem }>('POST', '/folders', { org, name, parentId })).folder,
    update: async (org, id, patch) => (await call<{ item: DriveItem }>('PATCH', `/items/${id}`, { org, ...patch })).item,
    trash: (org, id) => call('POST', `/items/${id}/trash`, { org }),
    restore: (org, id) => call('POST', `/items/${id}/restore`, { org }),
    deleteForever: (org, id) => call('DELETE', `/items/${id}${q({ org })}`),
    downloadUrl: async (org, id, inline) => (await call<{ url: string }>('GET', `/items/${id}/download${q({ org, inline: inline ? '1' : null })}`)).url,
    view: (org, v) => call('GET', `/items${q({ org, view: v.view, q: v.q, tag: v.tag, status: v.status, type: v.type, brandKit: v.brandKit ? '1' : null, expiring: v.expiring ? '1' : null })}`),
    star: async (org, id, on) => (await call<{ item: DriveItem }>('POST', `/items/${id}/star`, { org, on })).item,
    shares: async (org, id) => (await call<{ shares: DriveShare[] }>('GET', `/items/${id}/shares${q({ org })}`)).shares,
    share: async (org, id, s) => (await call<{ shares: DriveShare[] }>('POST', `/items/${id}/shares`, { org, ...s })).shares,
    unshare: (org, shareId) => call('DELETE', `/shares/${shareId}${q({ org })}`),
    sharedWithMe: async () => (await call<{ shares: Array<DriveShare & { item: DriveItem }> }>('GET', '/shared')).shares,
    openShared: (shareId, parent) => call('GET', `/shared/${shareId}/items${q({ parent })}`),
    sharedDownloadUrl: async (shareId, fileId, inline) => (await call<{ url: string }>('GET', `/shared/${shareId}/files/${fileId}/download${q({ inline: inline ? '1' : null })}`)).url,

    async upload(scope, file, parentId, onProgress, signal) {
      const begin = await call<any>('POST', '/uploads', {
        scope, name: file.name, size: file.size, mime: file.type || 'application/octet-stream', ...(parentId ? { parentId } : {}),
      });
      const done = await runSignedUpload(begin, file, {
        signParts: async nums => (await call<{ parts: Array<{ partNumber: number; url: string }> }>('POST', `/uploads/${begin.uploadId}/parts`, { partNumbers: nums })).parts,
        complete: parts => call<{ file: any }>('POST', `/uploads/${begin.uploadId}/complete`, parts ? { parts } : {}),
        abort: () => call('DELETE', `/uploads/${begin.uploadId}`),
      }, onProgress, signal);
      return toItem(done.file);
    },

    async uploadFromDisk(scope, file, parentId, sendPart, onProgress, signal) {
      const begin = await call<any>('POST', '/uploads', {
        scope, name: file.name, size: file.size, mime: file.mime || 'application/octet-stream', ...(parentId ? { parentId } : {}),
      });
      // Parts come off the disk natively with no page memory, so more of them can be in flight at once.
      const done = await runSignedUpload(begin, { size: file.size }, {
        signParts: async nums => (await call<{ parts: Array<{ partNumber: number; url: string }> }>('POST', `/uploads/${begin.uploadId}/parts`, { partNumbers: nums })).parts,
        complete: parts => call<{ file: any }>('POST', `/uploads/${begin.uploadId}/complete`, parts ? { parts } : {}),
        abort: () => call('DELETE', `/uploads/${begin.uploadId}`),
      }, onProgress, signal, sendPart, DISK_PARALLEL);
      return toItem(done.file);
    },
  };
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const v = n / 1024 ** i;
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}
