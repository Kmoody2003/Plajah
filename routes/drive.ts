// routes/drive.ts — Plajah Drive uploads with quota checks. Files on B2, downloads via Bunny.
//
//   POST   /uploads                 { scope, name, size, mime, parentId? } → single PUT link or multipart id
//   POST   /uploads/:id/parts       { partNumbers: [1..] }                 → part links (≤100 per call)
//   POST   /uploads/:id/complete    { parts?: [{ partNumber, etag }] }    → file record (true size checked)
//   DELETE /uploads/:id                                                    → abort, space released
//   GET    /usage?org=<orgId>                                              → allowance, used, reserved, state
//   GET    /items?org=&parent=&trash=1                                     → folder contents + breadcrumb
//   POST   /folders                 { org?, name, parentId?, departmentId? }
//   PATCH  /items/:id               { org?, name?, parentId? }             → rename / move
//   POST   /items/:id/trash | /restore | DELETE /items/:id (forever, trash only)
//   GET    /items/:id/download?org=&inline=1                               → signed link (10 min)
//   GET    /items?view=recent|starred|search|assets&q=&tag=&status=&type=&brandKit=1&expiring=1  → flat list + all tags
//   PATCH  /items/:id               { tags?, description?, status?, rights?, brandKit? } → asset fields (Content HQ vocabulary)
//   POST   /items/:id/star          { org?, on }
//   GET    /items/:id/shares?org=   POST /items/:id/shares { org?, type: user|link, emails?, expiresAt?, password?, allowDownload?, message? }
//   DELETE /shares/:shareId?org=
//   GET    /shared                  GET /shared/:shareId/items?parent=   GET /shared/:shareId/files/:fileId/download?inline=1
//   GET    /public/:token?parent=   GET /public/:token/files/:fileId/download?inline=1   (no sign-in; x-share-password header)
// scope = { kind: 'u' } (personal Drive) | { kind: 'o', orgId, departmentId? } (org pool)
//
// Mounted in server.ts at /api/drive; OFF until DRIVE_ENABLED=1 (503 drive_off):
//   app.use('/api/drive', express.json({ limit: '64kb' }), driveRouter)
// Uses the same B2 env as routes/objectStore.ts (OBJECT_STORE_*). Server-only Firestore docs:
//   driveAccounts/{uid}  { plan?, addOnSkus[] }       orgDrive/{orgId}  { plan?, extraLocations?, poolSkus[], extraTb?, departmentCaps, memberCaps }
//   driveUsage/{u_uid|o_orgId}   driveUploads/{id}   driveFiles/{fileId}
// These need deny-all client rules (server writes only) before the route is mounted.

import { Router, type Request, type Response } from 'express';
import { randomBytes } from 'node:crypto';
import { verifyIdTokenDetailed, fsGet, fsSet, fsQuery, fsDelete, hashPassword, verifyPassword } from '../services/firebaseAdminRest';
import { isStaffUid } from '../services/staffAccess.server';
import { STAFF_DRIVE_PLAN } from '../services/staffPlan';
import { lookupUidByEmail, sendViaResend } from '../services/notify/emailNotifyServer';
import { renderEmail, escapeHtml } from '../services/notify/emailNotifyCore';
import { objectStoreConfigFromEnv } from './objectStore';
import {
  abortUpload, beginUpload, completeUpload, DriveError, signParts, usageSummary, type Scope, type UploadDeps, type OrgAccess,
} from '../services/drive/uploads';
import type { DrivePlan } from '../services/drive/plans';
import {
  createFolder, deleteForever, downloadLink, listFolder, restoreItem, trashItem, updateItem, starItem, listView,
  createShare, listShares, revokeShare, sharedWithMe, listSharedWithMe, sharedDownload, openLink, linkDownload,
  type ShareDeps, type DriveView,
} from '../services/drive/library';

export interface DriveRouteDeps extends ShareDeps {
  callerUid: (req: Request) => Promise<string | null>;
  /** The caller's verified sign-in address (lower-cased), for shares sent to an email before they had an account. */
  callerEmail?: (req: Request) => Promise<string | undefined>;
  enabled: () => boolean;
}

const newId = () => randomBytes(12).toString('base64url');
const APP_URL = (process.env.APP_URL || 'https://plajah.com').replace(/\/+$/, '');

/** Plajah+ tier → Drive plan. New tiers (All Access, Studio Max, team plans) map here when they exist. */
const TIER_PLAN: Record<number, DrivePlan> = { 1: 'spark', 2: 'glow', 3: 'nova' };
/** Catalog subscriptions store planId (all_access, studio_max…); older rows only have a tier. */
const subPlan = (d: Record<string, any>): DrivePlan =>
  (['spark', 'glow', 'nova', 'all_access', 'studio_max'].includes(String(d.planId)) ? d.planId : TIER_PLAN[Number(d.tier)] ?? 'spark') as DrivePlan;

async function livePersonal(uid: string) {
  const [acct, subs] = await Promise.all([
    fsGet(`driveAccounts/${uid}`),
    fsQuery('plajahPlusSubscriptions', [{ field: 'subscriberId', value: uid }], 20).catch(() => []),
  ]);
  const active = subs.find(r => r.data.status === 'active' || r.data.status === 'trialing');
  const plan: DrivePlan = (await isStaffUid(uid)) ? STAFF_DRIVE_PLAN : (acct?.plan as DrivePlan) || (active ? subPlan(active.data) : 'free');
  return { plan, addOnSkus: Array.isArray(acct?.addOnSkus) ? acct!.addOnSkus : [] };
}

async function liveOrgAccess(uid: string, orgId: string): Promise<OrgAccess> {
  const org = await fsGet(`organizations/${orgId}`);
  if (!org) return null;
  if (org.creatorId === uid || (org.admins || []).includes(uid) || (org.itAdminUids || []).includes(uid)) return 'admin';
  if ((org.staffUids || []).includes(uid)) return 'staff';
  return null;
}

/** Department membership from org-level sources (head lists + departmentUids index). */
async function liveInDepartment(uid: string, orgId: string, departmentId: string): Promise<boolean> {
  const org = await fsGet(`organizations/${orgId}`);
  if (!org) return false;
  const m = (org.ministries || []).find((x: any) => x.id === departmentId);
  if (m && (m.headUids || []).includes(uid)) return true;
  const idx = org.departmentUids?.[departmentId];
  return Array.isArray(idx) && idx.includes(uid);
}

const live: DriveRouteDeps = {
  callerUid: async req => {
    const h = req.headers.authorization;
    const t = h?.startsWith('Bearer ') ? await verifyIdTokenDetailed(h.slice(7)) : null;
    if (t?.email && t.emailVerified) (req as any).driveEmail = t.email.toLowerCase();
    return t && !t.isAnonymous ? t.uid : null;
  },
  callerEmail: async req => (req as any).driveEmail,
  uidForEmail: lookupUidByEmail,
  hashPassword,
  verifyPassword,
  newSecret: () => randomBytes(24).toString('base64url'),
  notify: async (to, info) => {
    if (!process.env.RESEND_API_KEY) return;
    const u = await fsGet(`users/${info.fromUid}`).catch(() => null);
    const name = String(u?.displayName || u?.name || u?.username || 'Someone on Plajah').slice(0, 80);
    const what = info.itemKind === 'folder' ? `the folder “${info.itemName}”` : `“${info.itemName}”`;
    await sendViaResend(to.email, renderEmail({
      subject: `${name} shared ${info.itemKind === 'folder' ? 'a folder' : 'a file'} with you`,
      heading: `${name} shared ${what} with you`,
      lines: [
        info.message ? `“${info.message}”` : '',
        to.uid ? 'Open Plajah Files, then Plajah Drive → Shared with me.' : 'Sign up on Plajah with this email address to open it.',
      ],
      ctaLabel: 'Open in Plajah',
      ctaUrl: `${APP_URL}/?drive=shared`,
      footerNote: `You got this because ${escapeHtml(name)} shared something with you in Plajah Drive.`,
    }));
  },
  enabled: () => process.env.DRIVE_ENABLED === '1',
  store: { get: fsGet, set: fsSet },
  s3: () => objectStoreConfigFromEnv(),
  personal: livePersonal,
  orgPool: async orgId => {
    const d = await fsGet(`orgDrive/${orgId}`);
    return d ? { plan: d.plan, extraLocations: Number(d.extraLocations) || 0, poolSkus: d.poolSkus || [], extraTb: d.extraTb || 0, departmentCaps: d.departmentCaps || {}, memberCaps: d.memberCaps || {} } : null;
  },
  orgAccess: liveOrgAccess,
  inDepartment: liveInDepartment,
  isStaff: isStaffUid,
  now: () => Date.now(),
  newId,
  query: (collection, field, value, limit) => fsQuery(collection, [{ field, value }], limit),
  remove: fsDelete,
};

/** The live Drive deps, for the support Fixer's trash restore (routes/support.ts repairEnv). */
export const liveDriveDeps = live;

function parseScope(s: any): Scope | null {
  if (s?.kind === 'u') return { kind: 'u' };
  if (s?.kind === 'o' && typeof s.orgId === 'string') return { kind: 'o', orgId: s.orgId, ...(typeof s.departmentId === 'string' ? { departmentId: s.departmentId } : {}) };
  return null;
}

export function createDriveRouter(deps: DriveRouteDeps = live) {
  const router = Router();

  const handle = (fn: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
    try { res.json(await fn(req)); }
    catch (e: any) {
      if (e instanceof DriveError) return res.status(e.status).json({ error: e.message, code: e.code });
      console.warn('[drive]', e?.message || e);
      res.status(502).json({ error: 'Storage is having trouble. Please try again.', code: 'storage_error' });
    }
  };

  // Share links open without signing in. The token is the secret; a passworded link sends the
  // password in a header so it never sits in a URL or a log.
  const sharePw = (req: Request) => { const v = req.headers['x-share-password']; return typeof v === 'string' && v ? v.slice(0, 200) : undefined; };
  const parentQ = (req: Request) => (typeof req.query.parent === 'string' && req.query.parent ? req.query.parent : null);
  const open = (req: Request, res: Response, next: () => void) => (deps.enabled() ? next() : res.status(503).json({ error: 'Drive isn’t open yet.', code: 'drive_off' }));
  router.get('/public/:token', open, handle(async req => openLink(String(req.params.token), sharePw(req), parentQ(req), deps)));
  router.get('/public/:token/files/:fileId/download', open,
    handle(async req => linkDownload(String(req.params.token), sharePw(req), String(req.params.fileId), req.query.inline === '1', deps)));

  router.use(async (req: Request, res: Response, next) => {
    if (!deps.enabled()) return res.status(503).json({ error: 'Drive isn’t open yet.', code: 'drive_off' });
    const uid = await deps.callerUid(req).catch(() => null);
    if (!uid) return res.status(401).json({ error: 'Sign in to use Drive.' });
    (req as any).uid = uid;
    next();
  });

  router.post('/uploads', handle(async req => {
    const b = req.body || {};
    const scope = parseScope(b.scope);
    if (!scope) throw new DriveError('bad_scope', 'Choose where the file goes.');
    return beginUpload((req as any).uid, { scope, name: b.name, size: b.size, mime: b.mime, parentId: b.parentId }, deps);
  }));

  router.post('/uploads/:id/parts', handle(async req => ({ parts: await signParts((req as any).uid, String(req.params.id), req.body?.partNumbers, deps) })));

  router.post('/uploads/:id/complete', handle(async req => ({ file: await completeUpload((req as any).uid, String(req.params.id), req.body?.parts, deps) })));

  router.delete('/uploads/:id', handle(async req => { await abortUpload((req as any).uid, String(req.params.id), deps); return { ok: true }; }));

  router.get('/usage', handle(async req => {
    const org = typeof req.query.org === 'string' ? req.query.org : '';
    return usageSummary((req as any).uid, org ? { kind: 'o', orgId: org } : { kind: 'u' }, deps);
  }));

  const orgScope = (v: unknown): Scope => (typeof v === 'string' && v ? { kind: 'o', orgId: v } : { kind: 'u' });
  const id = (req: Request) => String(req.params.id);

  const VIEWS: DriveView[] = ['recent', 'starred', 'search', 'assets'];
  router.get('/items', handle(async req => {
    const view = String(req.query.view ?? '') as DriveView;
    if (VIEWS.includes(view)) {
      const s = (k: string) => (typeof req.query[k] === 'string' ? String(req.query[k]) : undefined);
      return listView((req as any).uid, orgScope(req.query.org), {
        view, q: s('q'), tag: s('tag'), status: s('status'), type: s('type'), brandKit: req.query.brandKit === '1', rightsExpiring: req.query.expiring === '1',
      }, deps);
    }
    const parent = typeof req.query.parent === 'string' && req.query.parent ? req.query.parent : null;
    return listFolder((req as any).uid, orgScope(req.query.org), parent, { trash: req.query.trash === '1' }, deps);
  }));

  router.post('/folders', handle(async req => {
    const b = req.body || {};
    return { folder: await createFolder((req as any).uid, orgScope(b.org), { name: b.name, parentId: b.parentId ?? null, departmentId: b.departmentId ?? null }, deps) };
  }));

  router.patch('/items/:id', handle(async req => {
    const b = req.body || {};
    const patch: Record<string, unknown> = {};
    for (const k of ['name', 'parentId', 'tags', 'description', 'status', 'rights', 'brandKit']) if (b[k] !== undefined) patch[k] = b[k];
    return { item: await updateItem((req as any).uid, orgScope(b.org), id(req), patch, deps) };
  }));

  router.post('/items/:id/star', handle(async req => ({ item: await starItem((req as any).uid, orgScope(req.body?.org), id(req), req.body?.on !== false, deps) })));
  router.get('/items/:id/shares', handle(async req => ({ shares: await listShares((req as any).uid, orgScope(req.query.org), id(req), deps) })));
  router.post('/items/:id/shares', handle(async req => {
    const b = req.body || {};
    return { shares: await createShare((req as any).uid, orgScope(b.org), id(req), {
      type: b.type, emails: b.emails, expiresAt: b.expiresAt, password: b.password, allowDownload: b.allowDownload, message: b.message,
    }, deps) };
  }));
  router.delete('/shares/:shareId', handle(async req => revokeShare((req as any).uid, orgScope(req.query.org), String(req.params.shareId), deps)));

  const email = async (req: Request) => (deps.callerEmail ? deps.callerEmail(req).catch(() => undefined) : undefined);
  router.get('/shared', handle(async req => ({ shares: await sharedWithMe((req as any).uid, await email(req), deps) })));
  router.get('/shared/:shareId/items', handle(async req => listSharedWithMe((req as any).uid, await email(req), String(req.params.shareId), parentQ(req), deps)));
  router.get('/shared/:shareId/files/:fileId/download', handle(async req =>
    sharedDownload((req as any).uid, await email(req), String(req.params.shareId), String(req.params.fileId), req.query.inline === '1', deps)));

  router.post('/items/:id/trash', handle(async req => trashItem((req as any).uid, orgScope(req.body?.org), id(req), deps)));
  router.post('/items/:id/restore', handle(async req => restoreItem((req as any).uid, orgScope(req.body?.org), id(req), deps)));
  router.delete('/items/:id', handle(async req => deleteForever((req as any).uid, orgScope(req.query.org), id(req), deps)));
  router.get('/items/:id/download', handle(async req => downloadLink((req as any).uid, orgScope(req.query.org), id(req), { inline: req.query.inline === '1' }, deps)));

  return router;
}

export const driveRouter = createDriveRouter();
