// Drive lab: the real PlajahDrive view on an in-memory fake DriveApi (no Firebase, no B2).
//   npx vite --config drive-lab.vite.config.mjs -> http://127.0.0.1:3236/drive-lab.html
// ?state=closed shows the "not open yet" screen; ?full=1 starts nearly full; ?empty=1 starts empty;
// ?staff=1 shows the Plajah-staff meter; ?place=shared|recent|starred|assets opens there.
// ?share=<token> renders the public share-link page instead (try ?share=lab_link_pw, password "grace").
// Uploads are simulated at ~40 MB/s so the tray shows real progress; window.__drive exposes the store.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import PlajahDrive from '../../components/drive/PlajahDrive';
import DriveSharePage from '../../components/drive/DriveSharePage';
import { DriveApiError, type DriveApi, type DriveItem, type DriveShare, type SharedListing } from '../../services/drive/client';

const params = new URLSearchParams(location.search);
const GB = 1024 ** 3, MB = 1024 ** 2, DAY = 86_400_000;
let n = 0;
const id = () => `lab_${String(++n).padStart(8, '0')}`;

type Rec = DriveItem & { owner: string; starredBy?: string[] };
const store: Rec[] = [];
const shares: Array<DriveShare & { owner: string; password?: string; revoked?: boolean }> = [];
const usage: Record<string, { allowance: number; live: number; trash: number }> = {
  me: { allowance: params.get('staff') ? 10 * 1024 * GB : 5 * GB, live: 0, trash: 0 },
  org_grace01: { allowance: 1024 * GB, live: 0, trash: 0 },
  friend: { allowance: 100 * GB, live: 0, trash: 0 },
};
(window as any).__drive = { store, usage, shares };

// Small colored SVGs stand in for real pictures so thumbnails show in the lab.
const swatch = (a: string, b: string, label: string) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="640" height="420" fill="url(#g)"/><text x="40" y="380" font-family="Inter,Arial" font-size="40" font-weight="700" fill="rgba(255,255,255,.85)">${label}</text></svg>`)}`;
const pictures = new Map<string, string>();

function add(owner: string, kind: 'file' | 'folder', name: string, parentId: string | null, size = 0, mime: string | null = null, ago = 0, extra: Partial<Rec> = {}): Rec {
  const t = Date.now() - ago;
  const r: Rec = { owner, id: id(), kind, name, parentId, departmentId: null, size, mime, createdAt: t, updatedAt: t, trashedAt: null, purgeAt: null, uploadedBy: 'me', scan: kind === 'file' ? 'clean' : null, tags: [], description: '', status: null, rights: null, brandKit: false, shared: 0, ...extra };
  store.push(r);
  if (kind === 'file') usage[owner].live += size;
  return r;
}

if (!params.get('empty')) {
  const proj = add('me', 'folder', 'Album — Northern Lights', null, 0, null, 3 * DAY);
  add('me', 'file', 'Track 01 – Aurora (master).wav', proj.id, 182 * MB, 'audio/wav', 3 * DAY, { status: 'APPROVED', tags: ['Northern Lights', 'Master'] });
  add('me', 'file', 'Track 02 – Polar Night (master).wav', proj.id, 164 * MB, 'audio/wav', 3 * DAY, { status: 'IN_REVIEW', tags: ['Northern Lights', 'Master'] });
  const cover = add('me', 'file', 'Cover art final.png', proj.id, 4 * MB, 'image/png', 2 * DAY, { status: 'APPROVED', tags: ['Northern Lights', 'Artwork'], brandKit: true, starredBy: ['me'],
    rights: { owner: 'Kenne Moody', license: 'All rights reserved', credits: 'Photo: J. Rivera · Design: Studio North', territory: 'Worldwide' } });
  pictures.set(cover.id, swatch('#0ea5e9', '#7c3aed', 'Northern Lights'));
  const stems = add('me', 'folder', 'Stems', proj.id, 0, null, 3 * DAY);
  add('me', 'file', 'Aurora stems.zip', stems.id, 2.4 * GB, 'application/zip', 3 * DAY);
  const brand = add('me', 'folder', 'Brand', null, 0, null, 12 * DAY, { shared: 1 });
  const logo = add('me', 'file', 'Logo — primary.png', brand.id, 1.2 * MB, 'image/png', 12 * DAY, { brandKit: true, status: 'APPROVED', tags: ['Logo', 'Artwork'], starredBy: ['me'] });
  pictures.set(logo.id, swatch('#f59e0b', '#ef4444', 'PLAJAH'));
  const promo = add('me', 'file', 'Tour poster draft.jpg', brand.id, 3.1 * MB, 'image/jpeg', 6 * 3600_000, { status: 'CHANGES_REQUESTED', tags: ['Tour', 'Artwork'],
    rights: { owner: 'Venue partner', license: 'Promo use only', expiresAt: Date.now() + 9 * DAY } });
  pictures.set(promo.id, swatch('#10b981', '#0f172a', 'TOUR 2027'));
  add('me', 'folder', 'Music video rushes', null, 0, null, 9 * DAY);
  add('me', 'file', 'Tour budget 2027.xlsx', null, 380 * 1024, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 1 * DAY, { tags: ['Tour'] });
  add('me', 'file', 'Press kit.pdf', null, 8.2 * MB, 'application/pdf', 40 * DAY, { status: 'DELIVERED', tags: ['Press'], shared: 2 });
  add('me', 'file', 'Live at The Basement.mp4', null, 1.8 * GB, 'video/mp4', 5 * 3600_000, { status: 'DRAFT' });
  const old = add('me', 'file', 'Old demo.mp3', null, 9 * MB, 'audio/mpeg', 60 * DAY);
  old.trashedAt = Date.now() - 4 * DAY; old.purgeAt = old.trashedAt + 30 * DAY; usage.me.live -= old.size; usage.me.trash += old.size;
  const sun = add('org_grace01', 'folder', 'Sunday services', null, 0, null, 2 * DAY);
  add('org_grace01', 'file', 'Nov 8 full service.mp4', sun.id, 4.1 * GB, 'video/mp4', 1 * DAY);
  add('org_grace01', 'folder', 'Worship — set lists', null, 0, null, 6 * DAY);
  add('org_grace01', 'file', 'Volunteer handbook.pdf', null, 2.2 * MB, 'application/pdf', 20 * DAY);
  // Shared with me (someone else's files).
  const fr = add('friend', 'folder', 'Choir recordings — Advent', null, 0, null, 1 * DAY);
  add('friend', 'file', 'Advent rehearsal 1.m4a', fr.id, 48 * MB, 'audio/mp4', 1 * DAY);
  const fp = add('friend', 'file', 'Christmas flyer.png', fr.id, 2 * MB, 'image/png', 1 * DAY);
  pictures.set(fp.id, swatch('#dc2626', '#14532d', 'Christmas Eve'));
  shares.push({ owner: 'friend', id: 'lab_share_person', type: 'user', role: 'viewer', itemId: fr.id, itemKind: 'folder', itemName: fr.name, granteeEmail: 'me@example.com', expiresAt: null, hasPassword: false, allowDownload: true, createdAt: Date.now() - 1 * DAY });
  shares.push({ owner: 'me', id: 'lab_link_pw', type: 'link', role: 'viewer', itemId: brand.id, itemKind: 'folder', itemName: brand.name, granteeEmail: null, expiresAt: Date.now() + 7 * DAY, hasPassword: true, password: 'grace', allowDownload: true, createdAt: Date.now() - 2 * DAY });
}
if (params.get('full')) usage.me.live = usage.me.allowance * 0.94;

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const own = (org?: string) => org ?? 'me';
const pub = ({ owner, starredBy, ...r }: Rec): DriveItem => ({ ...r, starred: !!starredBy?.includes('me') });
function find(org: string | undefined, rid: string) {
  const r = store.find(x => x.id === rid && x.owner === own(org));
  if (!r) throw new DriveApiError('Item not found.', 404);
  return r;
}
const under = (rootId: string) => {
  const ids = new Set([rootId]);
  for (let grew = true; grew;) { grew = false; for (const r of store) if (r.kind === 'folder' && r.parentId && ids.has(r.parentId) && !ids.has(r.id)) { ids.add(r.id); grew = true; } }
  return store.filter(r => ids.has(r.id) || (r.parentId && ids.has(r.parentId)));
};
const sortItems = (a: DriveItem, b: DriveItem) => (a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.kind === 'folder' ? -1 : 1);
const urlFor = (r: Rec) => pictures.get(r.id) ?? `data:text/plain,${encodeURIComponent(`Lab file: ${r.name}`)}`;

function listShare(sh: DriveShare & { owner: string }, parent: string | null): SharedListing {
  const root = store.find(r => r.id === sh.itemId)!;
  if (root.kind === 'file') return { share: sh, root: pub(root), items: [pub(root)], path: [] };
  const at = parent ?? root.id;
  const path: Array<{ id: string; name: string }> = [];
  for (let p: string | null = at; p;) { const f = store.find(r => r.id === p); if (!f) break; path.unshift({ id: f.id, name: f.name }); if (f.id === root.id) break; p = f.parentId; }
  return { share: sh, root: pub(root), items: store.filter(r => r.owner === sh.owner && !r.trashedAt && r.parentId === at).map(pub).sort(sortItems), path };
}

const api: DriveApi = {
  async usage(org) {
    await wait(60);
    if (params.get('state') === 'closed') throw new DriveApiError('Drive isn’t open yet.', 503, 'drive_off');
    const u = usage[own(org)], used = u.live + u.trash;
    const state = used > u.allowance ? 'grace' : used >= u.allowance * 0.9 ? 'warn' : 'ok';
    return { allowance: u.allowance, liveBytes: u.live, trashBytes: u.trash, reservedBytes: 0, state: { state }, staff: !org && !!params.get('staff') };
  },
  async list(org, parent, trash) {
    await wait(120);
    if (params.get('state') === 'closed') throw new DriveApiError('Drive isn’t open yet.', 503, 'drive_off');
    const mine = store.filter(r => r.owner === own(org));
    const items = mine.filter(r => (trash ? !!r.trashedAt && !(r as any).trashedWith : !r.trashedAt && r.parentId === parent)).map(pub).sort(sortItems);
    const path: Array<{ id: string; name: string }> = [];
    for (let p = parent; p;) { const f = mine.find(r => r.id === p); if (!f) break; path.unshift({ id: f.id, name: f.name }); p = f.parentId; }
    return { items, path };
  },
  async createFolder(org, name, parentId) { await wait(80); return pub(add(own(org), 'folder', name, parentId)); },
  async update(org, rid, patch) {
    await wait(60);
    const r = find(org, rid);
    Object.assign(r, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    r.updatedAt = Date.now();
    return pub(r);
  },
  async trash(org, rid) {
    await wait(80);
    const r = find(org, rid), t = Date.now();
    const all = r.kind === 'folder' ? under(rid) : [r];
    let bytes = 0;
    for (const x of all) if (!x.trashedAt) { x.trashedAt = t; x.purgeAt = t + 30 * DAY; bytes += x.size; if (x.id !== rid) (x as any).trashedWith = rid; }
    usage[own(org)].live -= bytes; usage[own(org)].trash += bytes;
    return { count: all.length, bytes };
  },
  async restore(org, rid) {
    await wait(80);
    const r = find(org, rid);
    const all = store.filter(x => x.id === rid || (x as any).trashedWith === rid);
    let bytes = 0;
    for (const x of all) { x.trashedAt = null; x.purgeAt = null; delete (x as any).trashedWith; bytes += x.size; }
    usage[own(org)].live += bytes; usage[own(org)].trash -= bytes;
    if (r.parentId && !store.some(x => x.id === r.parentId && !x.trashedAt)) r.parentId = null;
    return { count: all.length, bytes };
  },
  async deleteForever(org, rid) {
    await wait(80);
    const all = store.filter(x => x.id === rid || (x as any).trashedWith === rid);
    let bytes = 0;
    for (const x of all) { bytes += x.size; store.splice(store.indexOf(x), 1); }
    usage[own(org)].trash -= bytes;
    return { count: all.length, bytes };
  },
  async downloadUrl(org, rid) { return urlFor(find(org, rid)); },
  async upload(scope, file, parentId, onProgress, signal) {
    const owner = scope.kind === 'o' ? scope.orgId : 'me';
    const u = usage[owner];
    if (u.live + u.trash + file.size > u.allowance * 1.1) throw new DriveApiError('Your Drive is full. Free up space or add storage to keep uploading.', 413, 'over_quota');
    const rate = 40 * MB / 10; // per 100 ms tick
    for (let sent = 0; sent < file.size; sent = Math.min(file.size, sent + rate)) {
      if (signal.aborted) throw new DOMException('Upload cancelled', 'AbortError');
      onProgress(sent);
      await wait(100);
    }
    onProgress(file.size);
    const r = add(owner, 'file', file.name, parentId, file.size, file.type || 'application/octet-stream');
    if (file.type.startsWith('image/')) pictures.set(r.id, URL.createObjectURL(file));
    return pub(r);
  },
  async view(org, q) {
    await wait(120);
    const mine = store.filter(r => r.owner === own(org));
    const dead = (r: Rec): boolean => !!r.trashedAt || (!!r.parentId && (() => { const p = mine.find(x => x.id === r.parentId); return !p || dead(p); })());
    const live = mine.filter(r => !dead(r));
    const tags = [...new Set(live.flatMap(r => r.tags ?? []))].sort();
    const text = (q.q ?? '').toLowerCase().trim();
    let items = live.filter(r => {
      if (q.view === 'starred' && !r.starredBy?.includes('me')) return false;
      if ((q.view === 'recent' || q.view === 'assets') && r.kind !== 'file') return false;
      if (text && !text.split(/\s+/).every(w => [r.name, r.description, ...(r.tags ?? []), r.rights?.credits].join(' ').toLowerCase().includes(w))) return false;
      if (q.tag && !(r.tags ?? []).some(t => t.toLowerCase() === q.tag!.toLowerCase())) return false;
      if (q.status && r.status !== q.status) return false;
      if (q.brandKit && !r.brandKit) return false;
      if (q.expiring && !(r.rights?.expiresAt && r.rights.expiresAt < Date.now() + 30 * DAY)) return false;
      if (q.type) {
        const m = r.mime ?? '';
        const ok = q.type === 'image' ? m.startsWith('image/') : q.type === 'video' ? m.startsWith('video/') : q.type === 'audio' ? m.startsWith('audio/')
          : q.type === 'pdf' ? m.includes('pdf') : q.type === 'archive' ? m.includes('zip') : /sheet|document|text|presentation/.test(m);
        if (!ok || r.kind !== 'file') return false;
      }
      return true;
    }).map(r => ({ ...pub(r), where: r.parentId ? mine.find(x => x.id === r.parentId)?.name ?? '' : '' }));
    items = q.view === 'recent' ? items.sort((a, b) => b.updatedAt - a.updatedAt) : items.sort(sortItems);
    return { items, tags };
  },
  async star(org, rid, on) {
    await wait(40);
    const r = find(org, rid);
    r.starredBy = on ? ['me'] : [];
    return pub(r);
  },
  async shares(org, rid) { await wait(80); return shares.filter(s => s.owner === own(org) && s.itemId === rid && !s.revoked); },
  async share(org, rid, s) {
    await wait(200);
    const r = find(org, rid);
    const out: DriveShare[] = [];
    const base = { owner: own(org), role: 'viewer' as const, itemId: rid, itemKind: r.kind, itemName: r.name, expiresAt: s.expiresAt ?? null, allowDownload: s.allowDownload !== false, createdAt: Date.now() };
    if (s.type === 'link') { const x = { ...base, id: `lab_link_${n++}`, type: 'link' as const, granteeEmail: null, hasPassword: !!s.password, password: s.password }; shares.push(x); out.push(x); }
    else for (const e of s.emails ?? []) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new DriveApiError(`“${e}” doesn’t look like an email address.`, 400);
      const x = { ...base, id: `lab_person_${n++}`, type: 'user' as const, granteeEmail: e.toLowerCase(), hasPassword: false }; shares.push(x); out.push(x);
    }
    r.shared = (r.shared ?? 0) + out.length;
    return out;
  },
  async unshare(org, sid) {
    await wait(80);
    const s = shares.find(x => x.id === sid);
    if (s && !s.revoked) { s.revoked = true; const r = store.find(x => x.id === s.itemId); if (r) r.shared = Math.max(0, (r.shared ?? 1) - 1); }
    return { ok: true };
  },
  async sharedWithMe() {
    await wait(120);
    return shares.filter(s => s.type === 'user' && s.granteeEmail === 'me@example.com' && !s.revoked).map(s => ({ ...s, item: pub(store.find(r => r.id === s.itemId)!) }));
  },
  async openShared(sid, parent) { await wait(120); return listShare(shares.find(s => s.id === sid)!, parent); },
  async sharedDownloadUrl(_sid, fid) { return urlFor(store.find(r => r.id === fid)!); },
};

// The public page's fetches go to /api/drive/public/*; answer them from the same store.
const realFetch = window.fetch.bind(window);
window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const m = url.match(/\/api\/drive\/public\/([^/?]+)(?:\/files\/([^/?]+)\/download)?(?:\?(.*))?$/);
  if (!m) return realFetch(input as any, init);
  await wait(150);
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const sh = shares.find(s => s.id === decodeURIComponent(m[1]) && s.type === 'link' && !s.revoked);
  if (!sh) return json(404, { error: 'This link isn’t valid.', code: 'not_found' });
  const pw = new Headers(init?.headers).get('x-share-password') ?? undefined;
  if (sh.password && !pw) return json(401, { error: 'This link needs a password.', code: 'password_required' });
  if (sh.password && pw !== sh.password) return json(401, { error: 'That password isn’t right.', code: 'bad_password' });
  const qs = new URLSearchParams(m[3] ?? '');
  if (m[2]) return json(200, { url: urlFor(store.find(r => r.id === m[2])!), expiresAt: Date.now() + 600_000 });
  const l = listShare(sh, qs.get('parent'));
  const strip = (i: DriveItem) => ({ ...i, tags: [], description: '', status: null, rights: null, brandKit: false, starred: false, shared: 0 });
  return json(200, { ...l, root: strip(l.root), items: l.items.map(strip) });
}) as typeof fetch;

const shareToken = params.get('share');
const place = params.get('place') as any;
createRoot(document.getElementById('root')!).render(
  shareToken
    ? <DriveSharePage token={shareToken} />
    : <div style={{ position: 'fixed', inset: 0, display: 'flex' }}><PlajahDrive api={api} initialPlace={place || undefined} orgs={[{ id: 'org_grace01', name: 'Grace Chapel' }]} onAddStorage={() => alert('Add storage')} /></div>,
);
