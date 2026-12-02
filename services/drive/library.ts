// services/drive/library.ts — browsing a Drive: folders, list, rename/move, trash, restore,
// delete forever, download links. SERVER ONLY. Uploads live in uploads.ts.
//
// Who sees what:
//   personal Drive  → only its owner
//   org Drive       → admins see everything; staff see files in departments they belong to,
//                     plus files filed under no department (the org's shared space)
// Trash keeps counting toward usage for 30 days (allocation.TRASH_DAYS); a nightly purge (later)
// deletes what's older. "Delete forever" does it now. Bytes move liveBytes ⇄ trashBytes on the
// owner's usage doc so the quota stays honest.
//
// Listing reads every record of an owner (one equality filter, no composite index) and filters in
// memory. Fine to a few thousand items; a folder index comes when a Drive outgrows that.

import { getUrl, deleteObjectServer, type S3Config } from '../objectStore/s3ops';
import { trashPurgeAt } from './allocation';
import { DriveError, type OrgAccess, type Scope, type UploadDeps } from './uploads';

type Doc = Record<string, any>;
export type Row = { id: string; data: Doc };

export interface LibraryDeps extends UploadDeps {
  query: (collection: string, field: string, value: string, limit: number) => Promise<Row[]>;
  remove: (path: string) => Promise<boolean>;
}

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
// eslint-disable-next-line no-control-regex
const BAD_NAME = /[\u0000-\u001f\u007f/\\]/;
const LIST_LIMIT = 5000;

export const ownerKeyOf = (o: { kind: 'u' | 'o'; id: string }) => `${o.kind}_${o.id}`;
const usagePath = (o: { kind: 'u' | 'o'; id: string }) => `driveUsage/${ownerKeyOf(o)}`;

/** Content HQ's review vocabulary (types.ts HqAssetStatus), so Drive files and HQ assets read the same. */
export const ASSET_STATUSES = ['DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'DELIVERED', 'ARCHIVED'] as const;
export type AssetStatus = typeof ASSET_STATUSES[number];
export interface AssetRights { owner?: string; license?: string; expiresAt?: number; territory?: string; credits?: string }

export interface DriveItem {
  id: string; kind: 'file' | 'folder'; name: string; parentId: string | null; departmentId: string | null;
  size: number; mime: string | null; createdAt: number; updatedAt: number; trashedAt: number | null;
  purgeAt: number | null; uploadedBy: string | null; scan: string | null;
  /** Asset fields (shared with Content HQ). */
  tags: string[]; description: string; status: AssetStatus | null; rights: AssetRights | null; brandKit: boolean;
  /** The viewer starred it. */
  starred: boolean;
  /** Live people + link shares on it. */
  shared: number;
  /** Folder it sits in, for flat views (search, recent, starred). */
  where?: string;
}

function toItem(kind: 'file' | 'folder', r: Row, uid?: string): DriveItem {
  const d = r.data;
  return {
    id: r.id, kind, name: String(d.name ?? ''), parentId: d.parentId ?? null, departmentId: d.departmentId ?? null,
    size: kind === 'file' ? Number(d.size ?? 0) : 0, mime: kind === 'file' ? (d.mime ?? null) : null,
    createdAt: Number(d.createdAt ?? 0), updatedAt: Number(d.updatedAt ?? d.createdAt ?? 0),
    trashedAt: d.trashedAt ?? null, purgeAt: d.trashedAt ? trashPurgeAt(d.trashedAt) : null,
    uploadedBy: d.uploadedBy ?? d.createdBy ?? null, scan: kind === 'file' ? (d.scan ?? null) : null,
    tags: Array.isArray(d.tags) ? d.tags.map(String) : [], description: String(d.description ?? ''),
    status: ASSET_STATUSES.includes(d.status) ? d.status : null, rights: d.rights && typeof d.rights === 'object' ? d.rights : null,
    brandKit: d.brandKit === true, starred: !!uid && Array.isArray(d.starredBy) && d.starredBy.includes(uid),
    shared: Number(d.sharedCount ?? 0),
  };
}

function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new DriveError('bad_tags', 'Tags must be a list.');
  const out = new Set<string>();
  for (const t of raw) {
    const v = String(t ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (v && !BAD_NAME.test(v)) out.add(v);
    if (out.size >= 30) break;
  }
  return [...out];
}

function cleanRights(raw: unknown): AssetRights | null {
  if (raw === null) return null;
  if (!raw || typeof raw !== 'object') throw new DriveError('bad_rights', 'Unknown rights details.');
  const r = raw as Record<string, unknown>, out: AssetRights = {};
  for (const k of ['owner', 'license', 'territory', 'credits'] as const) {
    const v = String(r[k] ?? '').trim().slice(0, k === 'credits' ? 1000 : 200);
    if (v) out[k] = v;
  }
  const exp = Number(r.expiresAt);
  if (Number.isFinite(exp) && exp > 0) out.expiresAt = exp;
  return Object.keys(out).length ? out : null;
}

function checkName(raw: unknown): string {
  const name = String(raw ?? '').trim();
  if (!name || name.length > 255 || BAD_NAME.test(name)) throw new DriveError('bad_name', 'Names can be 1–255 characters, without slashes.');
  return name;
}

interface Viewer {
  owner: { kind: 'u' | 'o'; id: string };
  access: 'owner' | Exclude<OrgAccess, null>;
  /** Departments a staff member belongs to (memoized check). */
  inDept: (dept: string) => Promise<boolean>;
}

async function viewer(uid: string, scope: Scope, deps: LibraryDeps): Promise<Viewer> {
  if (scope.kind === 'u') return { owner: { kind: 'u', id: uid }, access: 'owner', inDept: async () => true };
  if (!ID_RE.test(scope.orgId)) throw new DriveError('bad_scope', 'Unknown organization');
  const access = await deps.orgAccess(uid, scope.orgId);
  if (!access) throw new DriveError('forbidden', 'You can’t open this organization’s Drive.', 403);
  const memo = new Map<string, Promise<boolean>>();
  return {
    owner: { kind: 'o', id: scope.orgId }, access,
    inDept: dept => {
      if (!memo.has(dept)) memo.set(dept, deps.inDepartment(uid, scope.orgId, dept).catch(() => false));
      return memo.get(dept)!;
    },
  };
}

async function canSee(v: Viewer, d: Doc): Promise<boolean> {
  if (v.access !== 'staff') return true;
  return !d.departmentId || v.inDept(d.departmentId);
}

/** Staff change only what's in their departments (or the shared space); admins and owners anything. */
const canEdit = canSee;

async function loadItem(v: Viewer, id: string, deps: LibraryDeps): Promise<{ kind: 'file' | 'folder'; path: string; doc: Doc }> {
  if (!ID_RE.test(id)) throw new DriveError('not_found', 'Item not found.', 404);
  for (const [kind, coll] of [['file', 'driveFiles'], ['folder', 'driveFolders']] as const) {
    const doc = await deps.store.get(`${coll}/${id}`);
    if (doc && doc.ownerKey === ownerKeyOf(v.owner)) {
      if (!(await canSee(v, doc))) break;
      return { kind, path: `${coll}/${id}`, doc };
    }
  }
  throw new DriveError('not_found', 'Item not found.', 404);
}

async function allRows(v: Viewer, deps: LibraryDeps) {
  const key = ownerKeyOf(v.owner);
  const [files, folders] = await Promise.all([
    deps.query('driveFiles', 'ownerKey', key, LIST_LIMIT),
    deps.query('driveFolders', 'ownerKey', key, LIST_LIMIT),
  ]);
  return { files, folders };
}

export interface ListResult { items: DriveItem[]; path: Array<{ id: string; name: string }> }

/** One folder's contents (parentId null = top), or everything in the trash. */
export async function listFolder(uid: string, scope: Scope, parentId: string | null, opts: { trash?: boolean }, deps: LibraryDeps): Promise<ListResult> {
  const v = await viewer(uid, scope, deps);
  if (parentId !== null && !ID_RE.test(parentId)) throw new DriveError('bad_parent', 'Unknown folder.');
  const { files, folders } = await allRows(v, deps);
  const byId = new Map(folders.map(f => [f.id, f.data]));
  const pick = (r: Row) => opts.trash ? !!r.data.trashedAt : (!r.data.trashedAt && (r.data.parentId ?? null) === parentId);
  const items: DriveItem[] = [];
  for (const r of folders) if (pick(r) && await canSee(v, r.data)) items.push(toItem('folder', r, uid));
  for (const r of files) if (pick(r) && await canSee(v, r.data)) items.push(toItem('file', r, uid));
  items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.kind === 'folder' ? -1 : 1));
  const path: ListResult['path'] = [];
  for (let id = parentId, hops = 0; id && hops < 64; hops++) {
    const f = byId.get(id);
    if (!f) break;
    path.unshift({ id, name: String(f.name) });
    id = f.parentId ?? null;
  }
  return { items, path };
}

export async function createFolder(uid: string, scope: Scope, input: { name: unknown; parentId?: string | null; departmentId?: string | null }, deps: LibraryDeps): Promise<DriveItem> {
  const v = await viewer(uid, scope, deps);
  const name = checkName(input.name);
  const parentId = input.parentId ?? null;
  let departmentId = input.departmentId ?? null;
  if (parentId !== null) {
    const p = await loadItem(v, parentId, deps);
    if (p.kind !== 'folder' || p.doc.trashedAt) throw new DriveError('bad_parent', 'Unknown folder.');
    departmentId = departmentId ?? p.doc.departmentId ?? null; // folders inherit their parent's department
  }
  if (v.access === 'staff' && (!departmentId || !(await v.inDept(departmentId)))) {
    throw new DriveError('forbidden', 'You can only add folders to your own department.', 403);
  }
  const id = deps.newId(), now = deps.now();
  const doc = { owner: v.owner, ownerKey: ownerKeyOf(v.owner), name, parentId, departmentId, createdBy: uid, createdAt: now, updatedAt: now, trashedAt: null };
  await deps.store.set(`driveFolders/${id}`, doc);
  return toItem('folder', { id, data: doc }, uid);
}

/** Rename and/or move. A folder can't move into itself or its own subfolders. */
export interface ItemPatch {
  name?: unknown; parentId?: string | null;
  tags?: unknown; description?: unknown; status?: unknown; rights?: unknown; brandKit?: unknown;
}

export async function updateItem(uid: string, scope: Scope, id: string, patch: ItemPatch, deps: LibraryDeps): Promise<DriveItem> {
  const v = await viewer(uid, scope, deps);
  const it = await loadItem(v, id, deps);
  if (!(await canEdit(v, it.doc))) throw new DriveError('forbidden', 'You can’t change this item.', 403);
  if (it.doc.trashedAt) throw new DriveError('trashed', 'Restore it from the trash first.', 409);
  const next: Doc = { ...it.doc, updatedAt: deps.now() };
  if (patch.name !== undefined) next.name = checkName(patch.name);
  if (patch.parentId !== undefined) {
    const to = patch.parentId;
    if (to !== null) {
      const p = await loadItem(v, to, deps);
      if (p.kind !== 'folder' || p.doc.trashedAt) throw new DriveError('bad_parent', 'Unknown folder.');
      if (it.kind === 'folder') {
        // Walk up from the target; meeting ourselves means a cycle.
        let cur: string | null = to;
        for (let hops = 0; cur && hops < 64; hops++) {
          if (cur === id) throw new DriveError('bad_parent', 'A folder can’t go inside itself.');
          const f: Doc | null = await deps.store.get(`driveFolders/${cur}`);
          cur = f?.parentId ?? null;
        }
      }
    }
    next.parentId = to;
  }
  if (patch.tags !== undefined) next.tags = cleanTags(patch.tags);
  if (patch.description !== undefined) next.description = String(patch.description ?? '').slice(0, 4000);
  if (patch.status !== undefined) {
    if (patch.status !== null && !ASSET_STATUSES.includes(patch.status as AssetStatus)) throw new DriveError('bad_status', 'Unknown status.');
    next.status = patch.status;
    if (patch.status === 'APPROVED') { next.approvedAt = deps.now(); next.approvedBy = uid; }
  }
  if (patch.rights !== undefined) next.rights = cleanRights(patch.rights);
  if (patch.brandKit !== undefined) next.brandKit = patch.brandKit === true;
  await deps.store.set(it.path, next);
  return toItem(it.kind, { id, data: next }, uid);
}

/** Everything under a folder (inclusive), for trash/restore/purge cascades. */
async function subtree(v: Viewer, rootId: string, deps: LibraryDeps) {
  const { files, folders } = await allRows(v, deps);
  const ids = new Set([rootId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of folders) if (!ids.has(f.id) && f.data.parentId && ids.has(f.data.parentId)) { ids.add(f.id); grew = true; }
  }
  return { folders: folders.filter(f => ids.has(f.id)), files: files.filter(f => f.data.parentId && ids.has(f.data.parentId)) };
}

async function shiftUsage(owner: { kind: 'u' | 'o'; id: string }, toTrash: number, deps: LibraryDeps, purge = 0) {
  if (!toTrash && !purge) return;
  const path = usagePath(owner);
  const u = (await deps.store.get(path)) ?? { liveBytes: 0, trashBytes: 0 };
  await deps.store.set(path, {
    ...u,
    liveBytes: Math.max(0, (u.liveBytes ?? 0) - toTrash),
    trashBytes: Math.max(0, (u.trashBytes ?? 0) + toTrash - purge),
  });
}

export async function trashItem(uid: string, scope: Scope, id: string, deps: LibraryDeps): Promise<{ count: number; bytes: number }> {
  const v = await viewer(uid, scope, deps);
  const it = await loadItem(v, id, deps);
  if (!(await canEdit(v, it.doc))) throw new DriveError('forbidden', 'You can’t delete this item.', 403);
  if (it.doc.trashedAt) return { count: 0, bytes: 0 };
  const now = deps.now();
  let bytes = 0, count = 1;
  if (it.kind === 'file') {
    bytes = Number(it.doc.size ?? 0);
    await deps.store.set(it.path, { ...it.doc, trashedAt: now, trashRoot: true });
  } else {
    const t = await subtree(v, id, deps);
    for (const f of t.folders) if (!f.data.trashedAt) await deps.store.set(`driveFolders/${f.id}`, { ...f.data, trashedAt: now, trashRoot: f.id === id, trashedWith: f.id === id ? null : id });
    for (const f of t.files) if (!f.data.trashedAt) {
      bytes += Number(f.data.size ?? 0); count++;
      await deps.store.set(`driveFiles/${f.id}`, { ...f.data, trashedAt: now, trashRoot: false, trashedWith: id });
    }
  }
  await shiftUsage(v.owner, bytes, deps);
  return { count, bytes };
}

export async function restoreItem(uid: string, scope: Scope, id: string, deps: LibraryDeps): Promise<{ count: number; bytes: number }> {
  const v = await viewer(uid, scope, deps);
  const it = await loadItem(v, id, deps);
  if (!(await canEdit(v, it.doc))) throw new DriveError('forbidden', 'You can’t restore this item.', 403);
  if (!it.doc.trashedAt) return { count: 0, bytes: 0 };
  // If its folder is gone or still in the trash, it comes back to the top level.
  let parentId = it.doc.parentId ?? null;
  if (parentId) {
    const p = await deps.store.get(`driveFolders/${parentId}`);
    if (!p || p.trashedAt) parentId = null;
  }
  let bytes = 0, count = 1;
  const clear = (d: Doc): Doc => { const n: Doc = { ...d, trashedAt: null }; delete n.trashRoot; delete n.trashedWith; return n; };
  if (it.kind === 'file') {
    bytes = Number(it.doc.size ?? 0);
    await deps.store.set(it.path, { ...clear(it.doc), parentId });
  } else {
    const t = await subtree(v, id, deps);
    for (const f of t.folders) {
      if (f.id === id) await deps.store.set(`driveFolders/${f.id}`, { ...clear(f.data), parentId });
      else if (f.data.trashedWith === id) await deps.store.set(`driveFolders/${f.id}`, clear(f.data));
    }
    for (const f of t.files) if (f.data.trashedWith === id) {
      bytes += Number(f.data.size ?? 0); count++;
      await deps.store.set(`driveFiles/${f.id}`, clear(f.data));
    }
  }
  await shiftUsage(v.owner, -bytes, deps);
  return { count, bytes };
}

/** Permanently remove something already in the trash: B2 objects, records, trash bytes. */
export async function deleteForever(uid: string, scope: Scope, id: string, deps: LibraryDeps): Promise<{ count: number; bytes: number }> {
  const v = await viewer(uid, scope, deps);
  const it = await loadItem(v, id, deps);
  if (!(await canEdit(v, it.doc))) throw new DriveError('forbidden', 'You can’t delete this item.', 403);
  if (!it.doc.trashedAt) throw new DriveError('not_trashed', 'Move it to the trash first.', 409);
  const cfg = deps.s3();
  if (!cfg) throw new DriveError('not_configured', 'Drive storage isn’t set up on this server.', 503);
  const files: Row[] = it.kind === 'file' ? [{ id, data: it.doc }] : (await subtree(v, id, deps)).files.filter(f => f.data.trashedWith === id);
  const folders: Row[] = it.kind === 'folder' ? (await subtree(v, id, deps)).folders.filter(f => f.id === id || f.data.trashedWith === id) : [];
  let bytes = 0;
  for (const f of files) {
    await deleteObjectServer(cfg as S3Config, f.data.key, deps.fetch);
    await deps.remove(`driveFiles/${f.id}`);
    bytes += Number(f.data.size ?? 0);
  }
  for (const f of folders) await deps.remove(`driveFolders/${f.id}`);
  await shiftUsage(v.owner, 0, deps, bytes);
  return { count: files.length + folders.length, bytes };
}

/** A short-lived signed download link. Bunny (signed pull) replaces the direct B2 link at launch. */
export async function downloadLink(uid: string, scope: Scope, id: string, opts: { inline?: boolean }, deps: LibraryDeps): Promise<{ url: string; expiresAt: number }> {
  const v = await viewer(uid, scope, deps);
  const it = await loadItem(v, id, deps);
  if (it.kind !== 'file') throw new DriveError('not_file', 'Folders download as a zip later.', 400);
  if (it.doc.scan === 'infected') throw new DriveError('blocked', 'This file was flagged by the malware scan.', 451);
  const cfg = deps.s3();
  if (!cfg) throw new DriveError('not_configured', 'Drive storage isn’t set up on this server.', 503);
  const safe = String(it.doc.name).replace(/["\r\n]/g, '_');
  const disp = `${opts.inline ? 'inline' : 'attachment'}; filename="${safe.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
  const now = deps.now();
  return { url: getUrl(cfg, it.doc.key, 600, { 'response-content-disposition': disp }, new Date(now)), expiresAt: now + 600_000 };
}

/* ── stars + views across the whole Drive ───────────────────────────────────────────────────── */

/** Star or unstar for the caller only (an org Drive keeps one star list per person). */
export async function starItem(uid: string, scope: Scope, id: string, on: boolean, deps: LibraryDeps): Promise<DriveItem> {
  const v = await viewer(uid, scope, deps);
  const it = await loadItem(v, id, deps);
  const set = new Set<string>(Array.isArray(it.doc.starredBy) ? it.doc.starredBy : []);
  if (on) set.add(uid); else set.delete(uid);
  const next = { ...it.doc, starredBy: [...set] };
  await deps.store.set(it.path, next);
  return toItem(it.kind, { id, data: next }, uid);
}

export type DriveView = 'recent' | 'starred' | 'search' | 'assets';
export interface ViewQuery { view: DriveView; q?: string; tag?: string; status?: string; type?: string; brandKit?: boolean; rightsExpiring?: boolean }

const TYPE_TEST: Record<string, (mime: string, name: string) => boolean> = {
  image: m => m.startsWith('image/'),
  video: m => m.startsWith('video/'),
  audio: m => m.startsWith('audio/'),
  pdf: (m, n) => m.includes('pdf') || n.toLowerCase().endsWith('.pdf'),
  doc: (m, n) => m.startsWith('text/') || /document|sheet|presentation|msword|excel|powerpoint/.test(m) || /\.(docx?|xlsx?|pptx?|csv|txt|md|rtf)$/i.test(n),
  archive: m => /zip|compressed|tar|rar|7z/.test(m),
};

/**
 * A flat list across the Drive (never the trash): recently changed, starred, a search by name /
 * tag / description, or the asset library filtered by type, tag, review status, brand kit or
 * rights that expire within 30 days. Each item says which folder it is in.
 */
export async function listView(uid: string, scope: Scope, query: ViewQuery, deps: LibraryDeps): Promise<{ items: DriveItem[]; tags: string[] }> {
  const v = await viewer(uid, scope, deps);
  const { files, folders } = await allRows(v, deps);
  const byId = new Map(folders.map(f => [f.id, f.data]));
  const q = String(query.q ?? '').trim().toLowerCase().slice(0, 100);
  const tag = String(query.tag ?? '').trim().toLowerCase();
  const typeTest = query.type ? TYPE_TEST[query.type] : undefined;
  const soon = deps.now() + 30 * 86_400_000;
  // Inside a trashed folder counts as trashed even if the record itself isn't marked.
  const live = (d: Doc) => {
    if (d.trashedAt) return false;
    for (let p = d.parentId ?? null, hops = 0; p && hops < 64; hops++) {
      const f = byId.get(p);
      if (!f) return true;
      if (f.trashedAt) return false;
      p = f.parentId ?? null;
    }
    return true;
  };
  const allTags = new Map<string, string>();
  const out: DriveItem[] = [];
  const consider = async (kind: 'file' | 'folder', r: Row) => {
    const d = r.data;
    if (!live(d) || !(await canSee(v, d))) return;
    for (const t of Array.isArray(d.tags) ? d.tags : []) allTags.set(String(t).toLowerCase(), String(t));
    if (query.view === 'starred' && !(Array.isArray(d.starredBy) && d.starredBy.includes(uid))) return;
    if ((query.view === 'recent' || query.view === 'assets') && kind !== 'file') return;
    if (q) {
      const hay = [d.name, d.description, ...(Array.isArray(d.tags) ? d.tags : []), d.rights?.credits, d.rights?.owner].filter(Boolean).join(' ').toLowerCase();
      if (!q.split(/\s+/).every(w => hay.includes(w))) return;
    }
    if (tag && !(Array.isArray(d.tags) && d.tags.some((t: string) => String(t).toLowerCase() === tag))) return;
    if (query.status && d.status !== query.status) return;
    if (typeTest && (kind !== 'file' || !typeTest(String(d.mime ?? ''), String(d.name ?? '')))) return;
    if (query.brandKit && d.brandKit !== true) return;
    if (query.rightsExpiring && !(d.rights?.expiresAt && d.rights.expiresAt <= soon)) return;
    const item = toItem(kind, r, uid);
    item.where = d.parentId ? String(byId.get(d.parentId)?.name ?? '') : '';
    out.push(item);
  };
  for (const r of folders) await consider('folder', r);
  for (const r of files) await consider('file', r);
  if (query.view === 'recent') out.sort((a, b) => b.updatedAt - a.updatedAt);
  else out.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.kind === 'folder' ? -1 : 1));
  return { items: out.slice(0, query.view === 'recent' ? 100 : 1000), tags: [...allTags.values()].sort((a, b) => a.localeCompare(b)) };
}

/* ── sharing: people and links ──────────────────────────────────────────────────────────────── */
//
// driveShares/{id}  { ownerKey, owner, itemId, itemKind, itemName, type: 'user' | 'link', role: 'viewer',
//                     granteeUid?, granteeEmail?, expiresAt?, passwordHash?, allowDownload, createdBy, createdAt, revokedAt? }
// A link share's id IS its secret (24 random bytes). A person share opens for that account only,
// matched by uid or by the address they sign in with. Sharing a folder shares everything inside it,
// read-only. Items keep `sharedCount` so lists can show it at a glance.

export interface ShareDeps extends LibraryDeps {
  /** uid for a sign-in address, if that person has an account. */
  uidForEmail?: (email: string) => Promise<string | null>;
  hashPassword?: (pw: string) => string;
  verifyPassword?: (pw: string, stored: string) => boolean;
  /** Tell a person something was shared with them. */
  notify?: (to: { uid: string | null; email: string }, info: { fromUid: string; itemName: string; itemKind: 'file' | 'folder'; message?: string }) => Promise<void>;
  newSecret?: () => string;
}

export interface ShareView {
  id: string; type: 'user' | 'link'; role: 'viewer'; itemId: string; itemKind: 'file' | 'folder'; itemName: string;
  granteeEmail: string | null; expiresAt: number | null; hasPassword: boolean; allowDownload: boolean; createdAt: number;
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
const SHARE_RE = /^[A-Za-z0-9_-]{16,64}$/;

const shareView = (r: Row): ShareView => ({
  id: r.id, type: r.data.type, role: 'viewer', itemId: r.data.itemId, itemKind: r.data.itemKind, itemName: String(r.data.itemName ?? ''),
  granteeEmail: r.data.granteeEmail ?? null, expiresAt: r.data.expiresAt ?? null, hasPassword: !!r.data.passwordHash,
  allowDownload: r.data.allowDownload !== false, createdAt: Number(r.data.createdAt ?? 0),
});

async function bumpShared(path: string, by: number, deps: LibraryDeps) {
  const d = await deps.store.get(path);
  if (d) await deps.store.set(path, { ...d, sharedCount: Math.max(0, Number(d.sharedCount ?? 0) + by) });
}

export async function listShares(uid: string, scope: Scope, id: string, deps: LibraryDeps): Promise<ShareView[]> {
  const v = await viewer(uid, scope, deps);
  await loadItem(v, id, deps);
  const rows = await deps.query('driveShares', 'itemId', id, 200);
  return rows.filter(r => r.data.ownerKey === ownerKeyOf(v.owner) && !r.data.revokedAt).map(shareView).sort((a, b) => a.createdAt - b.createdAt);
}

export async function createShare(uid: string, scope: Scope, id: string, input: {
  type: unknown; emails?: unknown; expiresAt?: unknown; password?: unknown; allowDownload?: unknown; message?: unknown;
}, deps: ShareDeps): Promise<ShareView[]> {
  const v = await viewer(uid, scope, deps);
  const it = await loadItem(v, id, deps);
  if (!(await canEdit(v, it.doc))) throw new DriveError('forbidden', 'You can’t share this item.', 403);
  if (it.doc.trashedAt) throw new DriveError('trashed', 'Restore it from the trash first.', 409);
  if (it.kind === 'file' && it.doc.scan === 'infected') throw new DriveError('blocked', 'This file was flagged by the malware scan.', 451);
  const now = deps.now();
  const exp = Number(input.expiresAt);
  const expiresAt = Number.isFinite(exp) && exp > now ? Math.min(exp, now + 5 * 365 * 86_400_000) : null;
  const base = {
    ownerKey: ownerKeyOf(v.owner), owner: v.owner, itemId: id, itemKind: it.kind, itemName: String(it.doc.name ?? ''),
    role: 'viewer', expiresAt, allowDownload: input.allowDownload !== false, createdBy: uid, createdAt: now, revokedAt: null,
  };
  const made: Row[] = [];
  if (input.type === 'link') {
    const pw = String(input.password ?? '');
    if (pw && (pw.length < 4 || pw.length > 200)) throw new DriveError('bad_password', 'Passwords are 4–200 characters.');
    if (pw && !deps.hashPassword) throw new DriveError('not_configured', 'Passworded links aren’t set up on this server.', 503);
    const sid = (deps.newSecret ?? deps.newId)();
    const doc = { ...base, type: 'link', ...(pw ? { passwordHash: deps.hashPassword!(pw) } : {}) };
    await deps.store.set(`driveShares/${sid}`, doc);
    made.push({ id: sid, data: doc });
  } else if (input.type === 'user') {
    const emails = [...new Set((Array.isArray(input.emails) ? input.emails : []).map(e => String(e ?? '').trim().toLowerCase()).filter(Boolean))];
    if (!emails.length || emails.length > 25) throw new DriveError('bad_emails', 'Add 1–25 email addresses.');
    const bad = emails.find(e => !EMAIL_RE.test(e));
    if (bad) throw new DriveError('bad_emails', `“${bad}” doesn’t look like an email address.`);
    const existing = await deps.query('driveShares', 'itemId', id, 200);
    const message = String(input.message ?? '').trim().slice(0, 500) || undefined;
    for (const email of emails) {
      if (existing.some(r => !r.data.revokedAt && r.data.type === 'user' && r.data.granteeEmail === email)) continue;
      const granteeUid = deps.uidForEmail ? await deps.uidForEmail(email).catch(() => null) : null;
      if (granteeUid === uid) continue;
      const sid = deps.newId();
      const doc = { ...base, type: 'user', granteeEmail: email, granteeUid: granteeUid ?? null };
      await deps.store.set(`driveShares/${sid}`, doc);
      made.push({ id: sid, data: doc });
      if (deps.notify) void deps.notify({ uid: granteeUid, email }, { fromUid: uid, itemName: base.itemName, itemKind: it.kind, message }).catch(() => {});
    }
  } else throw new DriveError('bad_share', 'Share with people or make a link.');
  if (made.length) await bumpShared(it.path, made.length, deps);
  return made.map(shareView);
}

export async function revokeShare(uid: string, scope: Scope, shareId: string, deps: LibraryDeps): Promise<{ ok: true }> {
  const v = await viewer(uid, scope, deps);
  if (!SHARE_RE.test(shareId) && !ID_RE.test(shareId)) throw new DriveError('not_found', 'Share not found.', 404);
  const s = await deps.store.get(`driveShares/${shareId}`);
  if (!s || s.ownerKey !== ownerKeyOf(v.owner)) throw new DriveError('not_found', 'Share not found.', 404);
  const it = await loadItem(v, s.itemId, deps).catch(() => null);
  if (it && !(await canEdit(v, it.doc))) throw new DriveError('forbidden', 'You can’t change sharing on this item.', 403);
  if (!s.revokedAt) {
    await deps.store.set(`driveShares/${shareId}`, { ...s, revokedAt: deps.now(), revokedBy: uid });
    if (it) await bumpShared(it.path, -1, deps);
  }
  return { ok: true };
}

/* Opening a share — as the person it was shared with, or by link. */

interface OpenShare { id: string; doc: Doc; root: { kind: 'file' | 'folder'; path: string; doc: Doc } }

async function openShareDoc(shareId: string, deps: LibraryDeps): Promise<OpenShare> {
  if (!SHARE_RE.test(shareId) && !ID_RE.test(shareId)) throw new DriveError('not_found', 'This link isn’t valid.', 404);
  const s = await deps.store.get(`driveShares/${shareId}`);
  if (!s || s.revokedAt) throw new DriveError('not_found', 'This share was removed.', 404);
  if (s.expiresAt && s.expiresAt <= deps.now()) throw new DriveError('expired', 'This share has expired.', 410);
  const coll = s.itemKind === 'folder' ? 'driveFolders' : 'driveFiles';
  const doc = await deps.store.get(`${coll}/${s.itemId}`);
  if (!doc || doc.ownerKey !== s.ownerKey || doc.trashedAt) throw new DriveError('not_found', 'The shared item is no longer there.', 404);
  return { id: shareId, doc: s, root: { kind: s.itemKind, path: `${coll}/${s.itemId}`, doc } };
}

/** Is `folderId` the shared folder or inside it? Returns the trail from the shared folder down. */
async function trailWithin(sh: OpenShare, folderId: string, deps: LibraryDeps): Promise<Array<{ id: string; name: string }> | null> {
  const trail: Array<{ id: string; name: string }> = [];
  for (let cur: string | null = folderId, hops = 0; cur && hops < 64; hops++) {
    const f: Doc | null = await deps.store.get(`driveFolders/${cur}`);
    if (!f || f.ownerKey !== sh.doc.ownerKey || f.trashedAt) return null;
    trail.unshift({ id: cur, name: String(f.name) });
    if (cur === sh.doc.itemId) return trail;
    cur = f.parentId ?? null;
  }
  return null;
}

export interface SharedListing {
  share: ShareView;
  root: DriveItem; items: DriveItem[]; path: Array<{ id: string; name: string }>;
}

const sortItems = (items: DriveItem[]) => items.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.kind === 'folder' ? -1 : 1));

async function listOpenShare(sh: OpenShare, parentId: string | null, deps: LibraryDeps): Promise<SharedListing> {
  const root = toItem(sh.root.kind, { id: sh.doc.itemId, data: sh.root.doc });
  root.shared = 0;
  if (sh.root.kind === 'file') return { share: shareView({ id: sh.id, data: sh.doc }), root, items: [root], path: [] };
  const at = parentId ?? sh.doc.itemId;
  const path = await trailWithin(sh, at, deps);
  if (!path) throw new DriveError('not_found', 'That folder isn’t part of this share.', 404);
  const [files, folders] = await Promise.all([
    deps.query('driveFiles', 'ownerKey', sh.doc.ownerKey, LIST_LIMIT),
    deps.query('driveFolders', 'ownerKey', sh.doc.ownerKey, LIST_LIMIT),
  ]);
  const items: DriveItem[] = [];
  for (const r of folders) if (!r.data.trashedAt && r.data.parentId === at) items.push(toItem('folder', r));
  for (const r of files) if (!r.data.trashedAt && r.data.parentId === at && r.data.scan !== 'infected') items.push(toItem('file', r));
  for (const i of items) i.shared = 0;
  return { share: shareView({ id: sh.id, data: sh.doc }), root, items: sortItems(items), path };
}

async function fileInShare(sh: OpenShare, fileId: string, deps: LibraryDeps): Promise<Doc> {
  if (!ID_RE.test(fileId)) throw new DriveError('not_found', 'File not found.', 404);
  if (sh.root.kind === 'file') {
    if (fileId !== sh.doc.itemId) throw new DriveError('not_found', 'File not found.', 404);
    return sh.root.doc;
  }
  const f = await deps.store.get(`driveFiles/${fileId}`);
  if (!f || f.ownerKey !== sh.doc.ownerKey || f.trashedAt || !f.parentId || !(await trailWithin(sh, f.parentId, deps))) throw new DriveError('not_found', 'File not found.', 404);
  return f;
}

function signFile(f: Doc, inline: boolean, deps: LibraryDeps) {
  if (f.scan === 'infected') throw new DriveError('blocked', 'This file was flagged by the malware scan.', 451);
  const cfg = deps.s3();
  if (!cfg) throw new DriveError('not_configured', 'Drive storage isn’t set up on this server.', 503);
  const safe = String(f.name).replace(/["\r\n]/g, '_');
  const disp = `${inline ? 'inline' : 'attachment'}; filename="${safe.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
  const now = deps.now();
  return { url: getUrl(cfg, f.key, 600, { 'response-content-disposition': disp }, new Date(now)), expiresAt: now + 600_000 };
}

async function personShare(uid: string, email: string | undefined, shareId: string, deps: LibraryDeps): Promise<OpenShare> {
  const sh = await openShareDoc(shareId, deps);
  const mine = sh.doc.type === 'user' && (sh.doc.granteeUid === uid || (!!email && sh.doc.granteeEmail === email.toLowerCase()));
  if (!mine) throw new DriveError('not_found', 'This share was removed.', 404);
  return sh;
}

/** Everything shared with the caller, newest first. */
export async function sharedWithMe(uid: string, email: string | undefined, deps: LibraryDeps): Promise<Array<ShareView & { item: DriveItem }>> {
  const [byUid, byEmail] = await Promise.all([
    deps.query('driveShares', 'granteeUid', uid, 500),
    email ? deps.query('driveShares', 'granteeEmail', email.toLowerCase(), 500) : Promise.resolve([] as Row[]),
  ]);
  const seen = new Set<string>(), out: Array<ShareView & { item: DriveItem }> = [];
  const now = deps.now();
  for (const r of [...byUid, ...byEmail]) {
    if (seen.has(r.id) || r.data.type !== 'user' || r.data.revokedAt || (r.data.expiresAt && r.data.expiresAt <= now)) continue;
    seen.add(r.id);
    const coll = r.data.itemKind === 'folder' ? 'driveFolders' : 'driveFiles';
    const doc = await deps.store.get(`${coll}/${r.data.itemId}`);
    if (!doc || doc.ownerKey !== r.data.ownerKey || doc.trashedAt) continue;
    const item = toItem(r.data.itemKind, { id: r.data.itemId, data: doc });
    item.shared = 0;
    out.push({ ...shareView(r), item });
  }
  return out.sort((a, b) => b.createdAt - a.createdAt);
}

export async function listSharedWithMe(uid: string, email: string | undefined, shareId: string, parentId: string | null, deps: LibraryDeps) {
  return listOpenShare(await personShare(uid, email, shareId, deps), parentId, deps);
}

export async function sharedDownload(uid: string, email: string | undefined, shareId: string, fileId: string, inline: boolean, deps: LibraryDeps) {
  const sh = await personShare(uid, email, shareId, deps);
  if (!inline && sh.doc.allowDownload === false) throw new DriveError('view_only', 'The owner turned off downloads for this share.', 403);
  return signFile(await fileInShare(sh, fileId, deps), inline, deps);
}

async function linkShare(token: string, password: string | undefined, deps: ShareDeps): Promise<OpenShare> {
  const sh = await openShareDoc(token, deps);
  if (sh.doc.type !== 'link') throw new DriveError('not_found', 'This link isn’t valid.', 404);
  if (sh.doc.passwordHash) {
    if (!password) throw new DriveError('password_required', 'This link needs a password.', 401);
    if (!deps.verifyPassword || !deps.verifyPassword(password, sh.doc.passwordHash)) throw new DriveError('bad_password', 'That password isn’t right.', 401);
  }
  return sh;
}

/** People opening a link see names, sizes and dates — not the owner's asset notes or stars. */
const forLink = (i: DriveItem): DriveItem => ({ ...i, description: '', tags: [], status: null, rights: null, brandKit: false, starred: false, shared: 0, uploadedBy: null, departmentId: null });

export async function openLink(token: string, password: string | undefined, parentId: string | null, deps: ShareDeps): Promise<SharedListing> {
  const listing = await listOpenShare(await linkShare(token, password, deps), parentId, deps);
  return { ...listing, root: forLink(listing.root), items: listing.items.map(forLink) };
}

export async function linkDownload(token: string, password: string | undefined, fileId: string, inline: boolean, deps: ShareDeps) {
  const sh = await linkShare(token, password, deps);
  if (!inline && sh.doc.allowDownload === false) throw new DriveError('view_only', 'The owner turned off downloads for this link.', 403);
  return signFile(await fileInShare(sh, fileId, deps), inline, deps);
}
