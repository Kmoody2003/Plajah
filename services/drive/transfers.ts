// services/drive/transfers.ts — WeTransfer-style sends, the B2 key layout, and big-file uploads. Pure.
//
// Keys never contain file names or user-typed text (names live in Firestore metadata, so renames
// are free and keys leak nothing):
//   drive/u/{uid}/{fileId}/v{n}            personal Drive file, version n
//   drive/o/{orgId}/{fileId}/v{n}          org pool file
//   transfers/{7|30|90|365}d/{transferId}/{fileId}
// B2 lifecycle rules can't overlap prefixes, so transfers are grouped by retention folder and each
// folder's rule deletes files one day after its window — the bucket itself enforces expiry.
// Transfers don't count toward Drive storage.

import { GiB, TiB, type DrivePlan } from './plans';

export interface TransferPolicy {
  maxBytes: number;          // per transfer (all files)
  maxDays: 7 | 30 | 90 | 365;
  password: boolean;
  downloadTracking: boolean;
  brandedPage: boolean;
  /** Downloads per transfer before the link stops (abuse/piracy brake). */
  maxDownloads: number;
  /**
   * Bytes recipients may download from this sender's links per calendar month (UTC). Paid plans: the
   * ad-free pool. Free: the whole allowance (its page is always ad-supported).
   */
  monthlyDownloadBytes: number;
  /**
   * Paid plans: once the ad-free pool is used, downloads keep working for this many more bytes with
   * one ad on the download page (the same deal Free gets), then stop. Free: 0.
   */
  adOverflowBytes: number;
  /** The allowance (pool + overflow) is a hard stop. Staff are never stopped. */
  allowanceHard: boolean;
  /** Recipient download page carries one ad slot (Google network ad, else a Plajah promo). */
  adSupported: boolean;
  /** People the link may be emailed to per send, and per month. */
  maxEmailRecipients: number;
  monthlyEmails: number;
}

// Owner 2026-11-29: raised, and the top tier split so each plan can send its own largest file.
// Owner 2026-11-29: CDN speed for everyone; free sends are paid for by an ad on the download page and
// capped by a monthly download allowance (~$1/month of Bunny traffic at most per free sender).
// Owner 2026-11-29 ("cheaper CDN + pool"): every plan must stay ≥20% profitable even if every allowance is
// used. Paid plans had 1–10 TB tracked-not-blocked, which at Bunny's $0.005–0.01/GB cost more than the plan
// earns. Now each paid plan gets an ad-free pool sized to its margin, then an ad-supported overflow, then a
// hard stop (top-ups to come). Pools are sized for Bunny's Standard network ($0.01/GB), which the owner kept
// for speed over the cheaper Volume network. Largest send per plan fits inside one month's downloads
// (pool + overflow), so a recipient can always fetch it at least once.
const AD_OVERFLOW = 100 * GiB;
const FREE: TransferPolicy = { maxBytes: 10 * GiB, maxDays: 7, password: false, downloadTracking: false, brandedPage: false, maxDownloads: 50,
  monthlyDownloadBytes: 100 * GiB, adOverflowBytes: 0, allowanceHard: true, adSupported: true, maxEmailRecipients: 10, monthlyEmails: 100 };
const PLUS: TransferPolicy = { maxBytes: 50 * GiB, maxDays: 30, password: true, downloadTracking: true, brandedPage: false, maxDownloads: 500,
  monthlyDownloadBytes: 25 * GiB, adOverflowBytes: AD_OVERFLOW, allowanceHard: true, adSupported: false, maxEmailRecipients: 25, monthlyEmails: 1000 };
const PRO: TransferPolicy = { maxBytes: 100 * GiB, maxDays: 365, password: true, downloadTracking: true, brandedPage: true, maxDownloads: 5000,
  monthlyDownloadBytes: 40 * GiB, adOverflowBytes: AD_OVERFLOW, allowanceHard: true, adSupported: false, maxEmailRecipients: 50, monthlyEmails: 5000 };
const ORG: TransferPolicy = { ...PRO, monthlyDownloadBytes: 90 * GiB };
const STUDIO: TransferPolicy = { ...PRO, maxBytes: 150 * GiB, monthlyDownloadBytes: 75 * GiB };
const TEAM: TransferPolicy = { ...STUDIO, maxBytes: 250 * GiB, monthlyDownloadBytes: 200 * GiB };
/** Plajah Film: 2 TB of recipient downloads a month (dailies, cuts, deliverables). */
const FILM: TransferPolicy = { ...STUDIO, maxBytes: 1 * TiB, monthlyDownloadBytes: 2 * TiB };
const HOUSE: TransferPolicy = { ...PRO, maxBytes: 1 * TiB, monthlyDownloadBytes: 1 * TiB };

export const TRANSFER_POLICY: Record<DrivePlan, TransferPolicy> = {
  free: FREE, spark: PLUS, glow: PLUS, nova: PLUS,
  all_access: PRO, studio_max: STUDIO, studio_team: TEAM, production_house: HOUSE, org: ORG, film: FILM,
};

/** Everything a sender's recipients may download this month: the pool plus any ad-supported overflow. */
export const downloadCeiling = (p: TransferPolicy) => p.monthlyDownloadBytes + p.adOverflowBytes;

/** Whether a download page shows an ad: always on ad-supported plans, and on paid plans once the ad-free pool is used. */
export const pageHasAd = (p: TransferPolicy, usedBytes: number) =>
  p.adSupported || (p.adOverflowBytes > 0 && usedBytes >= p.monthlyDownloadBytes);

/** Calendar month key (UTC) for usage docs: driveSendUsage/{uid}_{YYYYMM}. */
export const usageMonth = (now: number) => {
  const d = new Date(now);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
/** First moment of next month (UTC): when the allowance resets. */
export const nextMonthStart = (now: number) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[A-Za-z]{2,}$/;
/** Clean, dedupe and cap the addresses a send is emailed to. Bad addresses are returned separately. */
export function cleanRecipients(raw: unknown, max: number): { ok: string[]; bad: string[]; overCap: boolean } {
  // Mail apps copy addresses as `"Dan G" <dan@x.com>` or `Dan G <dan@x.com>`: keep only the address.
  const unwrap = (s: string) => s
    .replace(/mailto:/gi, ' ')
    .replace(/(^|[,;\n])\s*(?:"[^"]*"|'[^']*'|[^,;<>"'@\n]*?)\s*<([^<>]+)>/g, '$1 $2 ');
  const parts = (Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [])
    .flatMap(x => unwrap(String(x || '')).split(/[\s,;]+/));
  const list = parts
    .map(x => x.replace(/^["'<(\[]+|["'>)\].]+$/g, '').trim().toLowerCase()).filter(Boolean);
  const seen = new Set<string>();
  const ok: string[] = [], bad: string[] = [];
  for (const e of list) {
    if (seen.has(e)) continue;
    seen.add(e);
    (EMAIL_RE.test(e) && e.length <= 254 ? ok : bad).push(e);
  }
  return { ok: ok.slice(0, max), bad, overCap: ok.length > max };
}

export const RETENTION_FOLDERS = [7, 30, 90, 365] as const;
export type RetentionDays = typeof RETENTION_FOLDERS[number];

export type TransferDenial = 'too_large' | 'too_long' | 'password_not_included' | 'empty';

export interface TransferRequest { totalBytes: number; days: number; password?: boolean }

/**
 * Plajah staff (admins/{uid}) have no hard send limits: size, length and password are never
 * refused. `soft` names the plan limits they went past, so the app can note it instead of blocking.
 */
export function checkTransfer(plan: DrivePlan, req: TransferRequest, opts: { staff?: boolean } = {}):
  { ok: true; folder: RetentionDays; soft?: TransferDenial[] } | { ok: false; reason: TransferDenial } {
  const p = TRANSFER_POLICY[plan];
  if (req.totalBytes <= 0) return { ok: false, reason: 'empty' };
  const over: TransferDenial[] = [];
  if (req.totalBytes > p.maxBytes) over.push('too_large');
  if (req.days > p.maxDays) over.push('too_long');
  if (req.password && !p.password) over.push('password_not_included');
  if (over.length && !opts.staff) return { ok: false, reason: over[0] };
  const folder = RETENTION_FOLDERS.find(d => d >= req.days) ?? 365;
  return over.length ? { ok: true, folder, soft: over } : { ok: true, folder };
}

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const need = (v: string, what: string) => { if (!ID_RE.test(v)) throw new Error(`bad ${what}`); return v; };

export const driveKey = (owner: { kind: 'u' | 'o'; id: string }, fileId: string, version: number) => {
  if (!Number.isInteger(version) || version < 1) throw new Error('bad version');
  return `drive/${owner.kind}/${need(owner.id, 'owner')}/${need(fileId, 'file')}/v${version}`;
};

export const transferKey = (folder: RetentionDays, transferId: string, fileId: string) =>
  `transfers/${folder}d/${need(transferId, 'transfer')}/${need(fileId, 'file')}`;

export interface ParsedDriveKey { area: 'drive'; kind: 'u' | 'o'; ownerId: string; fileId: string; version: number }
export interface ParsedTransferKey { area: 'transfers'; folder: RetentionDays; transferId: string; fileId: string }

export function parseDriveOrTransferKey(key: string): ParsedDriveKey | ParsedTransferKey | null {
  let m = key.match(/^drive\/(u|o)\/([A-Za-z0-9_-]{8,64})\/([A-Za-z0-9_-]{8,64})\/v(\d{1,6})$/);
  if (m) return { area: 'drive', kind: m[1] as 'u' | 'o', ownerId: m[2], fileId: m[3], version: Number(m[4]) };
  m = key.match(/^transfers\/(7|30|90|365)d\/([A-Za-z0-9_-]{8,64})\/([A-Za-z0-9_-]{8,64})$/);
  if (m) return { area: 'transfers', folder: Number(m[1]) as RetentionDays, transferId: m[2], fileId: m[3] };
  return null;
}

/** B2 lifecycle rules for the bucket UI (one per transfer folder; Drive is never auto-deleted). */
export const transferLifecycleRules = () =>
  RETENTION_FOLDERS.map(d => ({ fileNamePrefix: `transfers/${d}d/`, daysFromUploadingToHiding: d + 1, daysFromHidingToDeleting: 1 }));

// ── Multipart (S3 API on B2): files over the single-PUT limit go up in resumable parts ──────────

export const SINGLE_PUT_MAX = 5 * GiB;      // B2 single upload ceiling
export const MIN_PART = 5 * 1024 ** 2;       // S3 minimum part (except the last)
export const MAX_PART = 5 * GiB;
export const MAX_PARTS = 10_000;
/** Below this we still prefer parts: resumable on flaky connections. */
export const MULTIPART_FROM = 100 * 1024 ** 2;

export function planUpload(size: number): { mode: 'single' } | { mode: 'multipart'; partSize: number; parts: number } {
  if (size <= 0) throw new Error('empty file');
  if (size < MULTIPART_FROM) return { mode: 'single' };
  // 64 MiB parts by default; grow so we never exceed 10,000 parts.
  let partSize = 64 * 1024 ** 2;
  while (Math.ceil(size / partSize) > MAX_PARTS) partSize *= 2;
  if (partSize > MAX_PART) throw new Error('file too large for multipart');
  return { mode: 'multipart', partSize, parts: Math.ceil(size / partSize) };
}
