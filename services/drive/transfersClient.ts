// services/drive/transfersClient.ts — Client helpers for Plajah Drive "Send" expiring & passworded transfers.

import { formatBytes } from './client';
import {
  runSend, defaultConcurrency, loadResume, saveResume, fileSig, formatRate, formatEta, SendAbortError,
  type SendStats, type SignedPart, type SendPlanFile, type ResumeRecord,
} from './sendEngine';

export type { SendStats } from './sendEngine';

interface BeginFile {
  fileId: string; name: string; size: number; mime: string;
  mode: 'single' | 'multipart'; url?: string; headers?: Record<string, string>;
  uploadId?: string; partSize?: number; parts?: number;
}

/** Browsers refuse to set Content-Length themselves; drop it (the body sets it). */
function safeHeaders(h: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) if (k.toLowerCase() !== 'content-length') out[k] = v;
  return out;
}

/** PUT with byte-level upload progress (fetch has none). Resolves with the ETag. */
function xhrPut(part: SignedPart, body: Blob, onBytes: (n: number) => void, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const ab = () => { xhr.abort(); reject(new SendAbortError()); };
    xhr.open('PUT', part.url);
    for (const [k, v] of Object.entries(part.headers || {})) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = ev => onBytes(ev.loaded);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve((xhr.getResponseHeader('ETag') || '').trim());
      else reject(new Error(`storage said ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error('network error'));
    xhr.onloadend = () => signal.removeEventListener('abort', ab);
    if (signal.aborted) return ab();
    signal.addEventListener('abort', ab, { once: true });
    xhr.send(body);
  });
}

export interface SendTransferSummary {
  id: string;
  title: string;
  message: string;
  days: number;
  totalBytes: number;
  status: string;
  createdAt: number;
  expiresAt: number;
  maxDownloads: number | null;
  downloadCount: number;
  passwordProtected: boolean;
  lastDownloadAt?: number | null;
  /** Addresses the link was emailed to (and the ones asked for). */
  emailedTo?: string[];
  recipients?: string[];
  files: Array<{ fileId: string; name: string; size: number; mime: string; mode?: 'single' | 'multipart' }>;
}

/** What an unfinished send already has in storage (read from B2), for Resume. */
export interface SendProgress {
  transferId: string;
  title: string;
  createdAt: number;
  expiresAt: number;
  totalBytes: number;
  doneBytes: number;
  files: Array<SendPlanFile & { name: string; mime: string; done: Record<number, string>; doneBytes: number }>;
}

export interface PublicTransferInfo {
  id: string;
  title: string;
  message: string;
  passwordRequired: boolean;
  locked: boolean;
  expiresAt: number;
  totalBytes: number;
  downloadCount: number;
  maxDownloads: number | null;
  unlockToken?: string;
  /** Free sender: the page carries one ad slot. */
  adSupported?: boolean;
  files: Array<{ fileId: string; name: string; size: number; mime: string; downloadUrl?: string }>;
}

export interface SendAllowance {
  plan: string;
  staff: boolean;
  usedBytes: number;
  /** null = unlimited (Plajah staff). Paid plans: the ad-free pool. */
  limitBytes: number | null;
  /** Paid plans: more downloads allowed after the pool, with one ad on the page. */
  overflowBytes?: number;
  /** Pool + overflow: downloads stop here. null for staff. */
  ceilingBytes?: number | null;
  hard: boolean;
  emailsUsed: number;
  emailsLimit: number | null;
  maxEmailRecipients: number;
  adSupported: boolean;
  resetsAt: number;
}

export function createTransfersApi(getToken: () => Promise<string | null>, baseUrl = '') {
  async function call<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (auth) {
      const tok = await getToken();
      if (!tok) throw new Error('Sign in required for Send Transfers.');
      headers.set('Authorization', `Bearer ${tok}`);
    }
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/api/drive/transfers${path}`, { ...init, headers });
    } catch {
      // The browser only says "Failed to fetch" here; say what it means.
      throw new Error('Couldn’t reach Plajah. Check your internet connection and try again.');
    }
    const text = await res.text();
    let data: any = {};
    try { data = text ? JSON.parse(text) : {}; } catch {
      // An error page, not JSON: the status below says it. On a success it is never a real answer.
      if (res.ok) throw new Error('Plajah sent back an unexpected answer. Try again.');
    }
    if (!res.ok) throw new Error(data?.message || data?.error || `HTTP ${res.status}`);
    return data as T;
  }

  type RunCallbacks = {
    onProgress?: (pct: number, label: string) => void;
    onStats?: (s: SendStats) => void;
    signal?: AbortSignal;
    concurrency?: number;
  };

  /** Upload what's left of a send record with the parallel engine; resolves with the ETags to complete. */
  function runRecord(r: ResumeRecord, bodies: Blob[], presigned: Record<string, SignedPart>, cb: RunCallbacks, persist: () => void) {
    const totalAll = Math.max(1, r.files.reduce((t, f) => t + f.size, 0));
    return runSend({
      files: r.files,
      bodies,
      done: r.done,
      presigned,
      signal: cb.signal,
      concurrency: cb.concurrency ?? defaultConcurrency(typeof navigator !== 'undefined' ? navigator as any : undefined),
      onPartDone: (fileId, n, etag) => { (r.done[fileId] ||= {})[n] = etag; persist(); },
      onStats: s => {
        cb.onStats?.(s);
        const pct = 5 + Math.round((s.sentBytes / totalAll) * 90);
        const label = s.waitingForNetwork
          ? 'Waiting for the connection to come back…'
          : `Sending ${formatBytes(s.sentBytes)} of ${formatBytes(s.totalBytes)} · ${formatRate(s.bytesPerSec)} · ${formatEta(s.etaSec)}`;
        cb.onProgress?.(Math.min(95, pct), label);
      },
    }, {
      put: xhrPut,
      sign: async (fileId, partNumbers) => (await call<{ urls: SignedPart[] }>(
        `/${encodeURIComponent(r.transferId)}/parts`,
        { method: 'POST', body: JSON.stringify({ fileId, partNumbers }) },
        true,
      )).urls.map(u => ({ ...u, headers: u.headers ? safeHeaders(u.headers) : undefined })),
      isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
      waitOnline: sig2 => new Promise<void>((resolve, reject) => {
        if (typeof window === 'undefined') return resolve();
        const on = () => { cleanup(); resolve(); };
        const ab = () => { cleanup(); reject(new SendAbortError()); };
        const cleanup = () => { window.removeEventListener('online', on); sig2.removeEventListener('abort', ab); };
        window.addEventListener('online', on);
        sig2.addEventListener('abort', ab, { once: true });
      }),
    });
  }

  const shareUrlFor = (transferId: string) =>
    `${typeof window !== 'undefined' ? window.location.origin : 'https://plajah.com'}/?view=transfer&id=${encodeURIComponent(transferId)}`;

  const api = {
    /** What an unfinished send already has in storage. */
    progress(transferId: string): Promise<SendProgress> {
      return call(`/${encodeURIComponent(transferId)}/progress`, {}, true);
    },

    /** Owner's own preview (inline) or download link for a file in their send. Not counted. */
    fileLink(transferId: string, fileId: string, mode: 'inline' | 'download' = 'inline'): Promise<{ url: string; expiresAt: number }> {
      return call(`/${encodeURIComponent(transferId)}/files/${encodeURIComponent(fileId)}/link?mode=${mode}`, {}, true);
    },

    /**
     * Finish a send that stopped (reload, crash, closed laptop, another computer): the person picks
     * the same files again; parts B2 already has are skipped, the rest go up, then the link is made.
     */
    async resume(transferId: string, picked: File[], cb: RunCallbacks = {}): Promise<{ transferId: string; shareUrl: string; expiresAt: number; skippedBytes: number }> {
      cb.onProgress?.(2, 'Checking what already arrived…');
      const prog = await api.progress(transferId);
      // Match each file in the send to a picked file with the same name and size.
      const pool = [...picked];
      const bodies: File[] = [];
      const missing: string[] = [];
      for (const f of prog.files) {
        const i = pool.findIndex(p => p.name === f.name && p.size === f.size);
        if (i < 0) { if (Object.keys(f.done).length < (f.mode === 'single' ? 1 : (f.parts || 1))) missing.push(f.name); bodies.push(new File([], f.name)); continue; }
        bodies.push(pool.splice(i, 1)[0]);
      }
      if (missing.length) throw new Error(`Pick these files too (same name and size): ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''}`);
      const store = typeof localStorage !== 'undefined' ? localStorage : null;
      const r: ResumeRecord = {
        transferId, shareExpiresAt: prog.expiresAt, savedAt: Date.now(), sig: bodies.map(fileSig), optsKey: `resume:${transferId}`,
        files: prog.files.map(f => ({ fileId: f.fileId, size: f.size, mode: f.mode, partSize: f.partSize, parts: f.parts })),
        done: Object.fromEntries(prog.files.map(f => [f.fileId, { ...f.done }])),
      };
      let lastSave = 0;
      const persist = () => { const t = Date.now(); if (t - lastSave > 2000) { lastSave = t; saveResume(store, { ...r, savedAt: t }); } };
      const multiparts = await runRecord(r, bodies, {}, cb, persist);
      cb.onProgress?.(97, 'Finishing the link…');
      await call(`/${encodeURIComponent(transferId)}/complete`, { method: 'POST', body: JSON.stringify({ multiparts }) }, true);
      saveResume(store, null);
      cb.onProgress?.(100, 'Link ready');
      return { transferId, shareUrl: shareUrlFor(transferId), expiresAt: prog.expiresAt, skippedBytes: prog.doneBytes };
    },

    listMine(): Promise<{ transfers: SendTransferSummary[]; allowance?: SendAllowance }> {
      return call('/', {}, true);
    },

    revoke(transferId: string): Promise<{ revoked: true }> {
      return call(`/${encodeURIComponent(transferId)}`, { method: 'DELETE' }, true);
    },

    async sendFiles(opts: {
      files: File[];
      title?: string;
      message?: string;
      days?: number;
      password?: string;
      maxDownloads?: number;
      onProgress?: (pct: number, label: string) => void;
      /** Live bytes, speed and time left. */
      onStats?: (s: SendStats) => void;
      signal?: AbortSignal;
      concurrency?: number;
      /** Email the link to these addresses when the upload finishes. */
      recipients?: string[];
      /** Called once the server has made the transfer (so the manager can tie this upload to it). */
      onTransferId?: (id: string) => void;
    }): Promise<{ transferId: string; shareUrl: string; expiresAt: number; resumed: boolean }> {
      const { files, title, message, days = 7, password, maxDownloads, onProgress, onStats, signal, recipients } = opts;
      if (!files.length) throw new Error('Select at least one file to send.');
      const store = typeof localStorage !== 'undefined' ? localStorage : null;
      const sig = files.map(fileSig);
      const optsKey = JSON.stringify([title || '', message || '', days, password ? password.length : 0, maxDownloads || 0, (recipients || []).join(',')]);
      const now = Date.now();

      // Same files + same form as a send that stopped part-way: carry on with it.
      let rec = loadResume(store, sig, optsKey, now);
      const presigned: Record<string, SignedPart> = {};
      const resumed = Boolean(rec);
      if (!rec) {
        onProgress?.(3, 'Getting upload links…');
        const begin = await call<{ transferId: string; expiresAt: number; files: BeginFile[] }>('/', {
          method: 'POST',
          body: JSON.stringify({
            title, message, days,
            password: password || undefined,
            maxDownloads: maxDownloads || undefined,
            recipients: recipients?.length ? recipients : undefined,
            files: files.map(f => ({ name: f.name, size: f.size, mime: f.type || 'application/octet-stream' })),
          }),
        }, true);
        rec = {
          transferId: begin.transferId, shareExpiresAt: begin.expiresAt, savedAt: now, sig, optsKey,
          files: begin.files.map(f => ({ fileId: f.fileId, size: f.size, mode: f.mode, partSize: f.partSize, parts: f.parts })),
          done: {},
        };
        for (const f of begin.files) {
          if (f.mode === 'single' && f.url) presigned[f.fileId] = { partNumber: 1, url: f.url, headers: safeHeaders(f.headers || { 'Content-Type': f.mime }) };
        }
        saveResume(store, rec);
      } else {
        onProgress?.(3, 'Picking up where the send stopped…');
      }
      const r = rec;
      opts.onTransferId?.(r.transferId);

      // Remember finished parts, at most every 2 s (and always on a stop).
      let lastSave = 0;
      const persist = (force = false) => {
        const t = Date.now();
        if (force || t - lastSave > 2000) { lastSave = t; saveResume(store, { ...r, savedAt: t }); }
      };

      let multiparts: Record<string, Array<{ partNumber: number; etag: string }>>;
      try {
        multiparts = await runRecord(r, files, presigned, { onProgress, onStats, signal, concurrency: opts.concurrency }, persist);
      } catch (e: any) {
        persist(true);
        // A resumed send the server no longer knows (finished, revoked, expired) starts over.
        if (resumed && /not found|finalized/i.test(String(e?.message))) {
          saveResume(store, null);
          return api.sendFiles(opts);
        }
        throw e;
      }

      onProgress?.(97, 'Finishing the link…');
      await call(`/${encodeURIComponent(r.transferId)}/complete`, {
        method: 'POST',
        body: JSON.stringify({ multiparts }),
      }, true);
      saveResume(store, null);
      onProgress?.(100, 'Link ready');

      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://plajah.com';
      return {
        transferId: r.transferId,
        shareUrl: `${origin}/?view=transfer&id=${encodeURIComponent(r.transferId)}`,
        expiresAt: r.shareExpiresAt,
        resumed,
      };
    },

    inspectPublic(transferId: string, opts?: { token?: string; countDownload?: boolean; inline?: boolean; fileId?: string }): Promise<PublicTransferInfo> {
      const qs = new URLSearchParams();
      if (opts?.countDownload) qs.set('download', '1');
      if (opts?.fileId) qs.set('file', opts.fileId);
      if (opts?.inline) qs.set('inline', '1');
      const query = qs.toString() ? `?${qs.toString()}` : '';
      return call(`/${encodeURIComponent(transferId)}${query}`, {
        headers: opts?.token ? { 'X-Transfer-Token': opts.token } : undefined,
      }, false);
    },

    verifyPassword(transferId: string, password: string): Promise<PublicTransferInfo & { unlockToken: string }> {
      return call(`/${encodeURIComponent(transferId)}/verify`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      }, false);
    },
  };
  return api;
}
