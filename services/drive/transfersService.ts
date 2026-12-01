// services/drive/transfersService.ts — Temporary "Send" file transfers on B2 (7 / 30 / 90 / 365 day buckets).
// Uses transfers.ts limits + S3 signed PUT/GET/multipart links + scrypt password hashes. Server-only.

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { DrivePlan } from './plans';
import { checkTransfer, planUpload, transferKey, MAX_PARTS, RETENTION_FOLDERS, TRANSFER_POLICY, usageMonth, nextMonthStart, cleanRecipients, downloadCeiling, pageHasAd } from './transfers';
import { renderEmail, escapeHtml, type RenderedEmail } from '../notify/emailNotifyCore';
import { contentDisposition, signCdnUrl, type CdnConfig } from './cdnLinks';

type RetentionFolder = (typeof RETENTION_FOLDERS)[number];
import {
  abortMultipart,
  completeMultipart,
  createMultipart,
  deleteObjectServer,
  getUrl,
  headSize,
  listParts,
  partUrl,
  putUrl,
  type S3Config,
} from '../objectStore/s3ops';

type Doc = Record<string, any>;
type Fetch = typeof fetch;

export interface TransferStore {
  get(path: string): Promise<Doc | null>;
  set(path: string, data: Doc): Promise<boolean>;
  query(collection: string, field: string, value: any, limit: number): Promise<Array<{ id: string; data: Doc }>>;
  remove(path: string): Promise<boolean>;
}

export interface TransferDeps {
  store: TransferStore;
  s3: () => S3Config | null;
  fetch?: Fetch;
  planOf: (uid: string) => Promise<DrivePlan>;
  /** Plajah staff (admins/{uid}): send limits are soft for them. */
  isStaff?: (uid: string) => Promise<boolean>;
  /** Bunny pull zone for downloads (null = B2 signed links). */
  cdn?: () => CdnConfig | null;
  /** Emails the link to recipients (Resend). Absent = emailing is off. */
  mailer?: {
    send: (to: string, mail: RenderedEmail, replyTo?: string) => Promise<boolean>;
    /** Sender's display name, and their address only if verified (used as Reply-To). */
    sender: (uid: string) => Promise<{ name: string; email?: string }>;
  };
  /** Public base URL for share links in emails. */
  appUrl?: string;
  now: () => number;
  newId: () => string;
  tokenSecret?: string;
}

export class TransferError extends Error {
  constructor(public code: string, msg: string, public status = 400) {
    super(msg);
  }
}

export interface TransferFileInput {
  name: string;
  size: number;
  mime?: string;
}

export interface CreateTransferInput {
  title?: string;
  message?: string;
  days?: number;
  password?: string;
  maxDownloads?: number;
  files: TransferFileInput[];
  /** Email the link to these addresses once the upload finishes. */
  recipients?: string[] | string;
}

export interface TransferFilePlan {
  fileId: string;
  name: string;
  mime: string;
  size: number;
  key: string;
  mode: 'single' | 'multipart';
  url?: string;
  headers?: Record<string, string>;
  expiresAt?: number;
  uploadId?: string;
  partSize?: number;
  parts?: number;
}

const MIME_RE = /^[\w.+-]{1,40}\/[\w.+-]{1,80}$/;
// eslint-disable-next-line no-control-regex
const BAD_NAME = /[\u0000-\u001f\u007f/\\]/;
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const DAY_MS = 86_400_000;
const PART_BATCH = 100;
const MAX_FILES_PER_TRANSFER = 100;

function cleanName(raw: string): string {
  const n = String(raw || '').trim();
  if (!n || n.length > 240 || n === '.' || n === '..' || BAD_NAME.test(n)) {
    throw new TransferError('bad_name', `Invalid file name "${raw}"`);
  }
  return n;
}

function cleanMime(raw?: string): string {
  const m = String(raw || 'application/octet-stream').trim().toLowerCase();
  if (!MIME_RE.test(m)) return 'application/octet-stream';
  return m;
}

function hashPassword(password: string): { salt: string; hash: string } {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 32).toString('hex');
  return { salt, hash };
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  try {
    const actual = scryptSync(password, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function signUnlockToken(secret: string, transferId: string, expiresAt: number): string {
  const payload = `${transferId}.${expiresAt}`;
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${expiresAt}.${sig}`;
}

function verifyUnlockToken(secret: string, transferId: string, token: string | undefined, now: number): boolean {
  if (!token) return false;
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const exp = Number(token.slice(0, dot));
  const sig = token.slice(dot + 1);
  if (!Number.isFinite(exp) || exp < now) return false;
  const expected = createHmac('sha256', secret).update(`${transferId}.${exp}`).digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function getSecret(deps: TransferDeps): string {
  const s = deps.tokenSecret || process.env.TRANSFER_TOKEN_SECRET || process.env.HQ_STREAM_SECRET || process.env.ADMIN_SEED_KEY;
  if (s) return s;
  // A guessable secret would let anyone mint unlock tokens for password-protected links.
  if (process.env.K_SERVICE || process.env.NODE_ENV === 'production') {
    throw new TransferError('not_configured', 'Transfer links are not configured on this server.', 503);
  }
  return 'plajah-transfer-dev-secret';
}

export async function beginTransfer(
  uid: string,
  input: CreateTransferInput,
  deps: TransferDeps,
): Promise<{
  transferId: string;
  folder: RetentionFolder;
  expiresAt: number;
  passwordProtected: boolean;
  files: TransferFilePlan[];
  soft?: string[];
}> {
  if (!Array.isArray(input.files) || input.files.length === 0 || input.files.length > MAX_FILES_PER_TRANSFER) {
    throw new TransferError('bad_files', `Transfers must contain 1 to ${MAX_FILES_PER_TRANSFER} files.`);
  }
  const files = input.files.map((f, idx) => {
    const size = Number(f.size);
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw new TransferError('bad_size', `File #${idx + 1} must be larger than 0 bytes.`);
    }
    return {
      fileId: `f_${deps.newId()}`,
      name: cleanName(f.name),
      size,
      mime: cleanMime(f.mime),
    };
  });

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
  const days = Math.max(1, Math.min(365, Math.round(Number(input.days || 7))));
  const password = typeof input.password === 'string' && input.password.length > 0 ? input.password : undefined;
  if (password && password.length > 128) {
    throw new TransferError('bad_password', 'Transfer password must be at most 128 characters.');
  }

  const [plan, staff] = await Promise.all([deps.planOf(uid), deps.isStaff ? deps.isStaff(uid).catch(() => false) : false]);
  const chk = checkTransfer(plan, { totalBytes, days, password: Boolean(password) }, { staff });
  if (!chk.ok) {
    throw new TransferError('plan_limit', (chk as any).reason || 'Transfer exceeds plan limits.', 403);
  }
  const folder = chk.folder;
  const policy = TRANSFER_POLICY[plan];
  const rc = cleanRecipients(input.recipients, staff ? 500 : policy.maxEmailRecipients);
  if (rc.bad.length) throw new TransferError('bad_recipients', `These emails don’t look right: ${rc.bad.slice(0, 5).join(', ')}`);
  if (rc.overCap) throw new TransferError('too_many_recipients', `Your plan can email a link to ${policy.maxEmailRecipients} people per send.`, 403);
  if (rc.ok.length && !deps.mailer) throw new TransferError('email_off', 'Emailing links isn’t available on this server.', 503);
  const cfg = deps.s3();
  if (!cfg) {
    throw new TransferError('not_configured', 'Transfer storage is not configured on this server.', 503);
  }

  const transferId = `tr_${deps.newId()}`;
  const now = deps.now();
  const expiresAt = now + days * DAY_MS;
  const maxDownloads = input.maxDownloads && Number.isInteger(input.maxDownloads) && input.maxDownloads > 0
    ? Math.min(10_000, input.maxDownloads)
    : null;
  const pw = password ? hashPassword(password) : null;

  const plans: TransferFilePlan[] = [];
  const docFiles: Doc[] = [];
  for (const f of files) {
    const key = transferKey(folder, transferId, f.fileId);
    const up = planUpload(f.size);
    // The real name is stored on the object so CDN downloads keep it (keys never hold names).
    const disp = contentDisposition(f.name);
    if (up.mode === 'single') {
      const url = putUrl(cfg, key, f.size, f.mime, 900, new Date(now), disp);
      plans.push({
        fileId: f.fileId,
        name: f.name,
        mime: f.mime,
        size: f.size,
        key,
        mode: 'single',
        url,
        headers: { 'Content-Type': f.mime, 'Content-Length': String(f.size), 'Content-Disposition': disp },
        expiresAt: now + 900_000,
      });
      docFiles.push({ fileId: f.fileId, name: f.name, mime: f.mime, size: f.size, key, mode: 'single', disp: true });
    } else {
      const uploadId = await createMultipart(cfg, key, f.mime, deps.fetch, disp);
      plans.push({
        fileId: f.fileId,
        name: f.name,
        mime: f.mime,
        size: f.size,
        key,
        mode: 'multipart',
        uploadId,
        partSize: up.partSize,
        parts: up.parts,
      });
      docFiles.push({
        fileId: f.fileId,
        name: f.name,
        mime: f.mime,
        size: f.size,
        key,
        mode: 'multipart',
        uploadId,
        partSize: up.partSize,
        parts: up.parts,
        disp: true,
      });
    }
  }

  await deps.store.set(`driveTransfers/${transferId}`, {
    id: transferId,
    ownerUid: uid,
    title: typeof input.title === 'string' ? input.title.trim().slice(0, 120) : '',
    message: typeof input.message === 'string' ? input.message.trim().slice(0, 600) : '',
    folder,
    days,
    totalBytes,
    status: 'uploading',
    createdAt: now,
    expiresAt,
    maxDownloads,
    downloadCount: 0,
    passwordProtected: Boolean(pw),
    recipients: rc.ok,
    passwordSalt: pw?.salt ?? null,
    passwordHash: pw?.hash ?? null,
    files: docFiles,
  });

  return {
    transferId,
    folder,
    expiresAt,
    passwordProtected: Boolean(pw),
    files: plans,
    ...(chk.soft ? { soft: chk.soft } : {}),
  };
}

export async function signTransferParts(
  uid: string,
  transferId: string,
  fileId: string,
  partNumbers: number[],
  deps: TransferDeps,
): Promise<{ urls: Array<{ partNumber: number; url: string; headers?: Record<string, string> }>; expiresAt: number }> {
  if (!ID_RE.test(transferId) || !ID_RE.test(fileId)) throw new TransferError('bad_id', 'Invalid transfer id');
  if (!Array.isArray(partNumbers) || partNumbers.length === 0 || partNumbers.length > PART_BATCH) {
    throw new TransferError('bad_parts', `Request 1..${PART_BATCH} parts at a time`);
  }
  const doc = await deps.store.get(`driveTransfers/${transferId}`);
  if (!doc || doc.ownerUid !== uid) throw new TransferError('forbidden', 'Transfer not found', 404);
  if (doc.status !== 'uploading') throw new TransferError('bad_state', 'Transfer already finalized', 409);
  const file = (doc.files || []).find((f: Doc) => f.fileId === fileId);
  const cfg = deps.s3();
  if (!cfg) throw new TransferError('not_configured', 'Storage unavailable', 503);
  const now = deps.now();
  // Single files get a fresh PUT link too: with many files in parallel, a queued file's
  // first link can expire before its turn, and a resumed send needs new links.
  if (file && file.mode === 'single') {
    if (partNumbers.length !== 1 || partNumbers[0] !== 1) throw new TransferError('bad_part', 'Single uploads have one part');
    return {
      urls: [file.disp
        ? { partNumber: 1, url: putUrl(cfg, file.key, Number(file.size), file.mime, 900, new Date(now), contentDisposition(file.name)),
            headers: { 'Content-Type': file.mime, 'Content-Disposition': contentDisposition(file.name) } }
        : { partNumber: 1, url: putUrl(cfg, file.key, Number(file.size), file.mime, 900, new Date(now)), headers: { 'Content-Type': file.mime } }],
      expiresAt: now + 900_000,
    };
  }
  if (!file || file.mode !== 'multipart' || !file.uploadId) {
    throw new TransferError('bad_file', 'Multipart file not found on transfer', 404);
  }
  const urls = partNumbers.map(n => {
    if (!Number.isInteger(n) || n < 1 || n > Math.min(MAX_PARTS, file.parts || MAX_PARTS)) {
      throw new TransferError('bad_part', `Part ${n} out of range`);
    }
    return { partNumber: n, url: partUrl(cfg, file.key, file.uploadId, n, 3600, new Date(now)) };
  });
  return { urls, expiresAt: now + 3600_000 };
}

export async function completeTransfer(
  uid: string,
  transferId: string,
  completedMultiparts: Record<string, Array<{ partNumber: number; etag: string }>>,
  deps: TransferDeps,
): Promise<{
  transferId: string;
  status: 'ready';
  expiresAt: number;
  totalBytes: number;
  files: Array<{ fileId: string; name: string; size: number; mime: string }>;
}> {
  if (!ID_RE.test(transferId)) throw new TransferError('bad_id', 'Invalid transfer id');
  const doc = await deps.store.get(`driveTransfers/${transferId}`);
  if (!doc || doc.ownerUid !== uid) throw new TransferError('forbidden', 'Transfer not found', 404);
  if (doc.status === 'ready') {
    return {
      transferId,
      status: 'ready',
      expiresAt: doc.expiresAt,
      totalBytes: doc.totalBytes,
      files: (doc.files || []).map((f: Doc) => ({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime })),
    };
  }
  if (doc.status === 'revoked') throw new TransferError('revoked', 'Transfer was revoked', 410);
  const cfg = deps.s3();
  if (!cfg) throw new TransferError('not_configured', 'Storage unavailable', 503);

  let verifiedTotal = 0;
  const updatedFiles: Doc[] = [];
  for (const f of doc.files || []) {
    if (f.mode === 'multipart' && f.uploadId) {
      const parts = completedMultiparts?.[f.fileId];
      if (!Array.isArray(parts) || parts.length !== f.parts) {
        throw new TransferError('missing_parts', `File "${f.name}" is missing uploaded parts`);
      }
      await completeMultipart(cfg, f.key, f.uploadId, parts, deps.fetch);
    }
    const actual = await headSize(cfg, f.key, deps.fetch);
    if (actual === null || actual <= 0) {
      throw new TransferError('missing_object', `File "${f.name}" has not finished uploading`, 400);
    }
    verifiedTotal += actual;
    updatedFiles.push({ fileId: f.fileId, name: f.name, mime: f.mime, size: actual, key: f.key, mode: f.mode, ...(f.disp ? { disp: true } : {}) });
  }

  const readyDoc = {
    ...doc,
    status: 'ready',
    totalBytes: verifiedTotal,
    completedAt: deps.now(),
    files: updatedFiles,
  };
  await deps.store.set(`driveTransfers/${transferId}`, readyDoc);
  const emailed = await emailRecipients(uid, transferId, readyDoc, deps);
  if (emailed) await deps.store.set(`driveTransfers/${transferId}`, { ...readyDoc, emailedTo: emailed.sent, emailedAt: deps.now() });

  return {
    transferId,
    status: 'ready',
    expiresAt: doc.expiresAt,
    totalBytes: verifiedTotal,
    files: updatedFiles.map(f => ({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime })),
  };
}

// ── Monthly download allowance + emailing links ─────────────────────────────────────────────

interface SendUsage { uid: string; month: string; bytes: number; emails: number; updatedAt: number }
const usagePath = (uid: string, now: number) => `driveSendUsage/${uid}_${usageMonth(now)}`;

async function readUsage(uid: string, deps: TransferDeps): Promise<SendUsage> {
  const now = deps.now();
  const d = await deps.store.get(usagePath(uid, now));
  return { uid, month: usageMonth(now), bytes: Number(d?.bytes || 0), emails: Number(d?.emails || 0), updatedAt: Number(d?.updatedAt || 0) };
}

/** Downloads top-ups bought this month (Plajah store, $12.99/TB): their own doc, so usage writes never clobber them. */
export const topupPath = (uid: string, now: number) => `driveSendTopups/${uid}_${usageMonth(now)}`;

async function ownerStanding(uid: string, deps: TransferDeps) {
  const [plan, staff, top] = await Promise.all([
    deps.planOf(uid).catch(() => 'free' as DrivePlan),
    deps.isStaff ? deps.isStaff(uid).catch(() => false) : Promise.resolve(false),
    deps.store.get(topupPath(uid, deps.now())).catch(() => null),
  ]);
  const topupBytes = Math.max(0, Number(top?.topupBytes) || 0);
  const base = TRANSFER_POLICY[plan];
  // A top-up adds ad-free downloads on top of the plan's pool (paid, so no ad for it).
  return { plan, staff, topupBytes, policy: topupBytes ? { ...base, monthlyDownloadBytes: base.monthlyDownloadBytes + topupBytes } : base };
}

/** What the Send window shows: this month's recipient downloads against the plan's allowance. */
export async function sendAllowance(uid: string, deps: TransferDeps) {
  const [{ plan, staff, policy, topupBytes }, u] = await Promise.all([ownerStanding(uid, deps), readUsage(uid, deps)]);
  return {
    plan, staff, topupBytes,
    usedBytes: u.bytes,
    limitBytes: staff ? null : policy.monthlyDownloadBytes,
    /** Paid plans: extra bytes recipients can still download, with an ad on the page, after the pool. */
    overflowBytes: staff ? 0 : policy.adOverflowBytes,
    ceilingBytes: staff ? null : downloadCeiling(policy),
    hard: !staff && policy.allowanceHard,
    emailsUsed: u.emails,
    emailsLimit: staff ? null : policy.monthlyEmails,
    maxEmailRecipients: staff ? 500 : policy.maxEmailRecipients,
    adSupported: !staff && pageHasAd(policy, u.bytes),
    resetsAt: nextMonthStart(deps.now()),
  };
}

async function emailRecipients(uid: string, transferId: string, doc: Doc, deps: TransferDeps): Promise<{ sent: string[] } | null> {
  const to: string[] = Array.isArray(doc.recipients) ? doc.recipients : [];
  if (!to.length || !deps.mailer || doc.emailedAt) return null;
  const [{ staff, policy }, u, who] = await Promise.all([
    ownerStanding(uid, deps), readUsage(uid, deps),
    deps.mailer.sender(uid).catch(() => ({ name: 'Someone on Plajah' } as { name: string; email?: string })),
  ]);
  const room = staff ? to.length : Math.max(0, policy.monthlyEmails - u.emails);
  const list = to.slice(0, room);
  if (!list.length) return { sent: [] };
  const base = (deps.appUrl || 'https://plajah.com').replace(/\/+$/, '');
  const link = `${base}/?view=transfer&id=${encodeURIComponent(transferId)}`;
  const files = (doc.files || []) as Doc[];
  const what = files.length === 1 ? String(files[0].name || 'a file') : `${files.length} files`;
  const size = formatSize(Number(doc.totalBytes || 0));
  const name = String(who.name || 'Someone on Plajah').slice(0, 80);
  const mail = renderEmail({
    subject: `${name} sent you ${what}`,
    heading: `${name} sent you ${what} (${size})`,
    lines: [
      doc.title ? String(doc.title) : '',
      doc.message ? `“${String(doc.message)}”` : '',
      doc.passwordProtected ? 'This link is password-protected. Ask the sender for the password.' : '',
      `The link expires on ${new Date(Number(doc.expiresAt)).toUTCString().slice(0, 16)}.`,
    ],
    ctaLabel: 'Download',
    ctaUrl: link,
    footerNote: `You got this because ${escapeHtml(name)} sent you files with Plajah Send. If you didn’t expect it, you can ignore this email.`,
  });
  const sent: string[] = [];
  for (const addr of list) {
    if (await deps.mailer.send(addr, mail, who.email).catch(() => false)) sent.push(addr);
  }
  const now = deps.now();
  await deps.store.set(usagePath(uid, now), { uid, month: usageMonth(now), bytes: u.bytes, emails: u.emails + sent.length, updatedAt: now });
  return { sent };
}

function formatSize(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const v = n / 1024 ** i;
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export async function listMyTransfers(uid: string, deps: TransferDeps) {
  const rows = await deps.store.query('driveTransfers', 'ownerUid', uid, 100);
  return rows
    .filter(r => r.data.status !== 'revoked')
    .sort((a, b) => Number(b.data.createdAt || 0) - Number(a.data.createdAt || 0))
    .map(r => ({
      id: r.id,
      title: r.data.title || '',
      message: r.data.message || '',
      days: r.data.days,
      totalBytes: Number(r.data.totalBytes || 0),
      status: r.data.status,
      createdAt: Number(r.data.createdAt || 0),
      expiresAt: Number(r.data.expiresAt || 0),
      maxDownloads: r.data.maxDownloads ?? null,
      downloadCount: Number(r.data.downloadCount || 0),
      passwordProtected: Boolean(r.data.passwordProtected),
      lastDownloadAt: Number(r.data.lastDownloadAt || 0) || null,
      emailedTo: Array.isArray(r.data.emailedTo) ? r.data.emailedTo : [],
      recipients: Array.isArray(r.data.recipients) ? r.data.recipients : [],
      files: (r.data.files || []).map((f: Doc) => ({
        fileId: f.fileId,
        name: f.name,
        size: Number(f.size || 0),
        mime: f.mime,
        mode: f.mode,
      })),
    }));
}

export async function revokeTransfer(uid: string, transferId: string, deps: TransferDeps): Promise<{ revoked: true }> {
  if (!ID_RE.test(transferId)) throw new TransferError('bad_id', 'Invalid transfer id');
  const doc = await deps.store.get(`driveTransfers/${transferId}`);
  if (!doc || doc.ownerUid !== uid) throw new TransferError('forbidden', 'Transfer not found', 404);
  const cfg = deps.s3();
  if (cfg) {
    for (const f of doc.files || []) {
      if (f.mode === 'multipart' && f.uploadId && doc.status === 'uploading') {
        await abortMultipart(cfg, f.key, f.uploadId, deps.fetch);
      }
      await deleteObjectServer(cfg, f.key, deps.fetch);
    }
  }
  await deps.store.remove(`driveTransfers/${transferId}`);
  return { revoked: true };
}

/** CDN download links last long enough for a big file and a resumed download. */
const CDN_LINK_MS = 6 * 3600_000;
/** Previews up to this size are free; bigger ones (films, long recordings) count as a download. */
export const PREVIEW_FREE_BYTES = 50 * 1024 * 1024;

/** Every file stays listed; only the ones with links get a downloadUrl. A counted single-file
 *  download returns just that file (what the page asked for). */
function mergeLinks(all: Doc[], linked: Array<{ fileId: string; downloadUrl: string }>, onlyLinked: boolean) {
  const byId = new Map(linked.map(l => [l.fileId, l.downloadUrl]));
  const rows = all.map(f => ({ fileId: f.fileId, name: f.name, size: Number(f.size || 0), mime: f.mime, ...(byId.has(f.fileId) ? { downloadUrl: byId.get(f.fileId) } : {}) }));
  return onlyLinked ? rows.filter(r => r.downloadUrl) : rows;
}

/** Owner's own link to a file in their send: preview (inline) or download. Never counted. */
export async function ownerFileLink(uid: string, transferId: string, fileId: string, mode: 'inline' | 'download', deps: TransferDeps) {
  if (!ID_RE.test(transferId) || !ID_RE.test(fileId)) throw new TransferError('bad_id', 'Invalid transfer id');
  const doc = await deps.store.get(`driveTransfers/${transferId}`);
  if (!doc || doc.ownerUid !== uid) throw new TransferError('forbidden', 'Transfer not found', 404);
  if (doc.status !== 'ready') throw new TransferError('not_ready', 'This file is still uploading.', 409);
  const f = (doc.files || []).find((x: Doc) => x.fileId === fileId);
  if (!f) throw new TransferError('bad_file', 'That file isn’t in this transfer.', 404);
  const cfg = deps.s3();
  if (!cfg) throw new TransferError('not_configured', 'Storage unavailable', 503);
  const now = deps.now();
  const [link] = buildSignedDownloads(cfg, [f], now, mode === 'inline');
  return { url: link.downloadUrl, expiresAt: now + 600_000 };
}

/**
 * What an unfinished send already has in storage, read from B2 itself (so a resume works after a
 * reload, a crash or on another computer): finished parts with their ETags, and finished single files.
 */
export async function uploadProgress(uid: string, transferId: string, deps: TransferDeps) {
  if (!ID_RE.test(transferId)) throw new TransferError('bad_id', 'Invalid transfer id');
  const doc = await deps.store.get(`driveTransfers/${transferId}`);
  if (!doc || doc.ownerUid !== uid) throw new TransferError('forbidden', 'Transfer not found', 404);
  if (doc.status !== 'uploading') throw new TransferError('bad_state', 'This send already finished.', 409);
  const cfg = deps.s3();
  if (!cfg) throw new TransferError('not_configured', 'Storage unavailable', 503);
  const files = await Promise.all((doc.files || []).map(async (f: Doc) => {
    const base = { fileId: f.fileId, name: f.name, size: Number(f.size || 0), mime: f.mime, mode: f.mode as 'single' | 'multipart', partSize: f.partSize, parts: f.parts };
    if (f.mode === 'multipart' && f.uploadId) {
      const parts = await listParts(cfg, f.key, f.uploadId, deps.fetch).catch(() => []);
      const done: Record<number, string> = {};
      let bytes = 0;
      for (const p of parts) { done[p.partNumber] = p.etag; bytes += p.size; }
      return { ...base, done, doneBytes: bytes };
    }
    const have = await headSize(cfg, f.key, deps.fetch).catch(() => null);
    const complete = have !== null && have === Number(f.size);
    return { ...base, done: complete ? { 1: 'single' } : {}, doneBytes: complete ? Number(f.size) : 0 };
  }));
  return {
    transferId, title: doc.title || '', createdAt: Number(doc.createdAt || 0), expiresAt: Number(doc.expiresAt || 0),
    totalBytes: Number(doc.totalBytes || 0), doneBytes: files.reduce((t, f) => t + f.doneBytes, 0), files,
  };
}

function buildSignedDownloads(cfg: S3Config, files: Doc[], now: number, inline = false, cdn: CdnConfig | null = null, linkUntil = now + CDN_LINK_MS) {
  return files.map(f => ({
    fileId: f.fileId,
    name: f.name,
    size: Number(f.size || 0),
    mime: f.mime,
    // Files stored with their name go out through the nearest Bunny edge; previews (inline) and
    // older transfers keep the B2 link, which can set the disposition per request.
    downloadUrl: cdn && f.disp && !inline ? signCdnUrl(cdn, f.key, linkUntil) : getUrl(
      cfg,
      f.key,
      600,
      { 'response-content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${String(f.name || 'file').replace(/"/g, '_')}"` },
      new Date(now),
    ),
  }));
}

export async function inspectTransferPublic(
  transferId: string,
  opts: { unlockToken?: string; countDownload?: boolean; inline?: boolean; fileId?: string },
  deps: TransferDeps,
) {
  if (!ID_RE.test(transferId)) throw new TransferError('bad_id', 'Invalid transfer link', 400);
  const doc = await deps.store.get(`driveTransfers/${transferId}`);
  if (!doc || doc.status === 'revoked') throw new TransferError('not_found', 'Transfer not found', 404);
  if (doc.status !== 'ready') throw new TransferError('not_ready', 'This transfer is still uploading.', 409);

  const now = deps.now();
  if (now >= Number(doc.expiresAt || 0)) {
    throw new TransferError('expired', 'This transfer link has expired.', 410);
  }
  const downloadCount = Number(doc.downloadCount || 0);
  if (doc.maxDownloads && downloadCount >= Number(doc.maxDownloads)) {
    throw new TransferError('limit_reached', 'Download limit reached for this transfer.', 410);
  }

  const unlocked = !doc.passwordProtected || verifyUnlockToken(getSecret(deps), transferId, opts.unlockToken, now);
  if (!unlocked) {
    return {
      id: transferId,
      title: doc.title || '',
      message: doc.message || '',
      passwordRequired: true,
      locked: true,
      expiresAt: Number(doc.expiresAt),
      totalBytes: Number(doc.totalBytes || 0),
      downloadCount,
      maxDownloads: doc.maxDownloads ?? null,
      files: (doc.files || []).map((f: Doc) => ({ fileId: f.fileId, name: f.name, size: Number(f.size || 0), mime: f.mime })),
    };
  }

  const cfg = deps.s3();
  if (!cfg) throw new TransferError('not_configured', 'Storage unavailable', 503);

  const owner = await ownerStanding(String(doc.ownerUid), deps);
  const ceiling = downloadCeiling(owner.policy);
  const startUsage = owner.staff ? 0 : (await readUsage(String(doc.ownerUid), deps)).bytes;
  const adSupported = !owner.staff && pageHasAd(owner.policy, startUsage);
  const usedUpMessage = owner.policy.adOverflowBytes > 0
    ? `This sender’s downloads for the month are used up. They reset on ${new Date(nextMonthStart(now)).toUTCString().slice(5, 16)}.`
    : `This sender’s free monthly download allowance is used up. It resets on ${new Date(nextMonthStart(now)).toUTCString().slice(5, 16)}, or the sender can upgrade.`;
  const files: Doc[] = doc.files || [];
  const one = opts.fileId ? files.find(f => f.fileId === opts.fileId) : undefined;
  if (opts.fileId && !one) throw new TransferError('bad_file', 'That file isn’t in this transfer.', 404);

  let nextCount = downloadCount;
  if (opts.countDownload) {
    // Each download charges the sender's monthly allowance; past the pool + ad overflow it stops.
    const bytes = one ? Number(one.size || 0) : Number(doc.totalBytes || 0);
    const u = await readUsage(String(doc.ownerUid), deps);
    if (!owner.staff && owner.policy.allowanceHard && u.bytes + bytes > ceiling) {
      throw new TransferError('allowance_reached', usedUpMessage, 402);
    }
    await deps.store.set(usagePath(String(doc.ownerUid), now), { uid: doc.ownerUid, month: usageMonth(now), bytes: u.bytes + bytes, emails: u.emails, updatedAt: now });
    nextCount = downloadCount + 1;
    await deps.store.set(`driveTransfers/${transferId}`, { ...doc, downloadCount: nextCount, lastDownloadAt: now });
  }
  // Download links go out only when a download is counted (or for inline previews), so the
  // allowance and download limit can't be skipped by reading the page's first response.
  // Previews: one file at a time; anything past PREVIEW_FREE_BYTES (a film, a long recording)
  // charges the allowance like a download. Without a file id only small files get preview links.
  if (opts.inline && !opts.countDownload && one && Number(one.size || 0) > PREVIEW_FREE_BYTES) {
    const u = await readUsage(String(doc.ownerUid), deps);
    const bytes = Number(one.size || 0);
    if (!owner.staff && owner.policy.allowanceHard && u.bytes + bytes > ceiling) {
      throw new TransferError('allowance_reached', 'This sender’s monthly downloads are used up, so big previews are paused until they reset.', 402);
    }
    await deps.store.set(usagePath(String(doc.ownerUid), now), { uid: doc.ownerUid, month: usageMonth(now), bytes: u.bytes + bytes, emails: u.emails, updatedAt: now });
  }
  const withLinks = Boolean(opts.countDownload || opts.inline);
  const shown = one ? [one] : opts.inline && !opts.countDownload ? files.filter(f => Number(f.size || 0) <= PREVIEW_FREE_BYTES) : files;

  return {
    id: transferId,
    title: doc.title || '',
    message: doc.message || '',
    passwordRequired: Boolean(doc.passwordProtected),
    locked: false,
    expiresAt: Number(doc.expiresAt),
    totalBytes: Number(doc.totalBytes || 0),
    downloadCount: nextCount,
    maxDownloads: doc.maxDownloads ?? null,
    adSupported,
    files: withLinks
      ? mergeLinks(files, buildSignedDownloads(cfg, shown, now, Boolean(opts.inline), deps.cdn?.() ?? null, Math.min(Number(doc.expiresAt), now + CDN_LINK_MS)), Boolean(one && opts.countDownload))
      : files.map(f => ({ fileId: f.fileId, name: f.name, size: Number(f.size || 0), mime: f.mime })),
  };
}

export async function unlockTransferWithPassword(
  transferId: string,
  password: string,
  deps: TransferDeps,
) {
  if (!ID_RE.test(transferId)) throw new TransferError('bad_id', 'Invalid transfer link', 400);
  const doc = await deps.store.get(`driveTransfers/${transferId}`);
  if (!doc || doc.status !== 'ready') throw new TransferError('not_found', 'Transfer not found', 404);
  const now = deps.now();
  if (now >= Number(doc.expiresAt || 0)) throw new TransferError('expired', 'This transfer link has expired.', 410);
  if (doc.maxDownloads && Number(doc.downloadCount || 0) >= Number(doc.maxDownloads)) {
    throw new TransferError('limit_reached', 'Download limit reached for this transfer.', 410);
  }
  if (doc.passwordProtected) {
    if (!verifyPassword(String(password || ''), String(doc.passwordSalt || ''), String(doc.passwordHash || ''))) {
      throw new TransferError('bad_password', 'Incorrect transfer password.', 403);
    }
  }
  const token = signUnlockToken(getSecret(deps), transferId, Math.min(Number(doc.expiresAt), now + 3600_000));
  const data = await inspectTransferPublic(transferId, { unlockToken: token, countDownload: false }, deps);
  return { ...data, unlockToken: token };
}
