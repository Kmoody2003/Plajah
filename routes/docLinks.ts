// docLinksRouter — "anyone with the link" for Tela documents (services/tela/share/docLinks.ts).
//
//   GET    /api/doc-links/mine/:pid            owner: the document's link, or null
//   POST   /api/doc-links/mine/:pid  { access, renew? }   owner: turn the link on, change view/edit, or make a new one
//   DELETE /api/doc-links/mine/:pid            owner: turn the link off (the old link stops working at once)
//   GET    /api/doc-links/open/:token          anyone: the document for the reader (signed in or not)
//   POST   /api/doc-links/open/:token/join     signed in, edit links only: join the document as an Editor
//
// Owner = the account that owns creativeProjects/{pid} (the cloud copy every Tela save keeps). docLinks/{pid} has no
// Firestore rule, so only this server reads or writes it. The reader's document is that cloud copy, read with the
// server's own credentials; its media URLs come back carrying ?k=<token> so /api/tela-media can serve them
// (linkMediaPidsFor below, used by routes/coeditSecurity.ts).
//
// Mounted in server.ts:  app.use('/api/doc-links', apiLimiter, express.json({ limit: '8kb' }), docLinksRouter)

import { Router, Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { gunzipSync } from 'zlib';
import { fsDelete, fsGet, fsPatch, fsQuery, fsSet, getAccessToken, verifyIdTokenDetailed } from '../services/firebaseAdminRest';
import { addToChat, nameOf, writeAudit } from '../services/coeditAdmin';
import { isLiveMember, isOrgSteward, mediaPidsIn } from '../services/telaDocPolicy';
import { isLinkAccess, isLinkToken, linkablePid, withLinkKey, type DocLink, type DocLinkInfo, type DocLinkOpen } from '../services/tela/share/docLinks';
import { CANVAS_BRAND } from '../services/tela/telaBrand';

const BUCKET = process.env.STORAGE_BUCKET || 'gen-lang-client-0665118474.firebasestorage.app';
const MAX_DOC_BYTES = 40 * 1024 * 1024;

export const docLinksRouter = Router();

async function caller(req: Request) {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return null;
  const t = await verifyIdTokenDetailed(auth.slice(7));
  return t && !t.isAnonymous ? t : null;
}

const info = (l: DocLink): DocLinkInfo => ({ token: l.token, access: l.access, createdAt: l.createdAt, updatedAt: l.updatedAt });

/** The live link a token names (one minute of memory, so a page of pictures costs one lookup). */
const linkCache = new Map<string, { at: number; link: DocLink | null }>();
async function linkByToken(token: string): Promise<DocLink | null> {
  if (!isLinkToken(token)) return null;
  const hit = linkCache.get(token);
  if (hit && Date.now() - hit.at < 60_000) return hit.link;
  const rows = await fsQuery('docLinks', [{ field: 'token', value: token }], 2);
  const link = rows.length === 1 && rows[0].data.token === token && isLinkAccess(rows[0].data.access) ? (rows[0].data as DocLink) : null;
  linkCache.set(token, { at: Date.now(), link });
  if (linkCache.size > 2000) linkCache.delete(linkCache.keys().next().value as string);
  return link;
}
const forget = (token: string | undefined) => { if (token) linkCache.delete(token); docCache.delete(token || ''); };

/** The owner's current cloud copy of the document, as stored (gzipped revisions are unpacked). */
async function readHeadJson(head: Record<string, any>): Promise<string | null> {
  const path = String(head?.headPath || '');
  if (!path.startsWith(`personal/${head.ownerId}/creative/`)) return null;
  const token = await getAccessToken();
  if (!token) return null;
  const r = await fetch(`https://storage.googleapis.com/storage/v1/b/${BUCKET}/o/${encodeURIComponent(path)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.byteLength > MAX_DOC_BYTES) return null;
  const gz = buf[0] === 0x1f && buf[1] === 0x8b;
  try { return (gz ? gunzipSync(buf, { maxOutputLength: MAX_DOC_BYTES * 4 }) : buf).toString('utf8'); } catch { return null; }
}

/**
 * A link reader gets the document as collaborators see it: the owner's private Notes (stored
 * scrambled, not encrypted — the key is built from fields inside the same JSON) never leave the
 * server. Mirrors forShare() in components/tela/telaCoedit.ts.
 */
function withoutPrivateDevices(json: string): string {
  let doc: any;
  try { doc = JSON.parse(json); } catch { return json; }
  const devices = doc && typeof doc === 'object' ? doc.devices : null;
  if (!devices || typeof devices !== 'object') return json;
  let removed = false;
  for (const [id, d] of Object.entries<any>(devices)) {
    if (d?.type === 'NOTES' && d?.domainBinding?.encryptedAtRest) { delete devices[id]; removed = true; }
  }
  if (!removed) return json;
  if (Array.isArray(doc.frames)) doc.frames = doc.frames.map((f: any) => (Array.isArray(f?.deviceIds) ? { ...f, deviceIds: f.deviceIds.filter((id: string) => id in devices) } : f));
  return JSON.stringify(doc);
}

const docCache = new Map<string, { at: number; rev: number; json: string; mediaPids: string[] }>();
async function linkedDoc(link: DocLink): Promise<{ head: Record<string, any>; json: string; mediaPids: string[] } | null> {
  const head = await fsGet(`creativeProjects/${link.pid}`);
  // The document must still be the link owner's: a link never outlives a hand-over.
  if (!head || head.ownerId !== link.ownerId) return null;
  const hit = docCache.get(link.token);
  if (hit && hit.rev === Number(head.rev) && Date.now() - hit.at < 60_000) return { head, json: hit.json, mediaPids: hit.mediaPids };
  const raw = await readHeadJson(head);
  if (raw == null) return null;
  const json = withoutPrivateDevices(raw);
  const mediaPids = mediaPidsIn(json);
  docCache.set(link.token, { at: Date.now(), rev: Number(head.rev), json, mediaPids });
  if (docCache.size > 200) docCache.delete(docCache.keys().next().value as string);
  return { head, json, mediaPids };
}

/** For /api/tela-media: which media pids a request carrying ?k=<token> may read (null = none). */
export async function linkMediaPidsFor(token: unknown): Promise<string[] | null> {
  if (!isLinkToken(token)) return null;
  const link = await linkByToken(token);
  if (!link) return null;
  const doc = await linkedDoc(link).catch(() => null);
  return doc ? [...new Set([link.pid, ...doc.mediaPids])] : null;
}

async function ownerGate(req: Request, res: Response): Promise<{ uid: string; pid: string; kind: string; localId: string; head: Record<string, any> } | null> {
  const t = await caller(req);
  if (!t) { res.status(401).json({ error: 'Sign in first.' }); return null; }
  const pid = String(req.params.pid);
  const parts = linkablePid(pid);
  if (!parts) { res.status(400).json({ error: `Links are for ${CANVAS_BRAND} documents.` }); return null; }
  const head = await fsGet(`creativeProjects/${pid}`);
  if (!head) { res.status(409).json({ error: 'This document hasn’t reached the cloud yet. Give it a moment to save, then try again.' }); return null; }
  if (head.ownerId !== t.uid) { res.status(403).json({ error: 'Only the document’s owner can change its link.' }); return null; }
  return { uid: t.uid, pid, ...parts, head };
}

docLinksRouter.get('/mine/:pid', async (req: Request, res: Response) => {
  const g = await ownerGate(req, res);
  if (!g) return;
  const l = await fsGet(`docLinks/${g.pid}`);
  return res.json({ link: l && l.ownerId === g.uid && isLinkAccess(l.access) ? info(l as DocLink) : null });
});

docLinksRouter.post('/mine/:pid', async (req: Request, res: Response) => {
  const g = await ownerGate(req, res);
  if (!g) return;
  const access = req.body?.access;
  if (!isLinkAccess(access)) return res.status(400).json({ error: 'Bad request.' });
  const prior = await fsGet(`docLinks/${g.pid}`) as DocLink | null;
  const renew = req.body?.renew === true || !prior || prior.ownerId !== g.uid;
  const now = Date.now();
  const link: DocLink = {
    pid: g.pid, kind: g.kind, localId: g.localId, ownerId: g.uid,
    token: renew ? randomBytes(24).toString('base64url') : prior!.token,
    access, createdAt: renew ? now : prior!.createdAt, updatedAt: now,
  };
  if (!(await fsSet(`docLinks/${g.pid}`, link as any))) return res.status(500).json({ error: 'Could not save. Try again.' });
  if (prior?.token) forget(prior.token);
  const name = await nameOf(g.uid);
  await writeAudit(g.pid, { ownerId: g.uid }, renew ? 'link_created' : 'link_changed', g.uid, name, `Anyone with the link: ${access === 'edit' ? 'Editor' : 'Viewer'}${renew && prior ? ' (new link; the old one stopped working)' : ''}`);
  return res.json({ link: info(link) });
});

docLinksRouter.delete('/mine/:pid', async (req: Request, res: Response) => {
  const g = await ownerGate(req, res);
  if (!g) return;
  const prior = await fsGet(`docLinks/${g.pid}`);
  if (prior) {
    await fsDelete(`docLinks/${g.pid}`);
    forget(prior.token);
    await writeAudit(g.pid, { ownerId: g.uid }, 'link_removed', g.uid, await nameOf(g.uid), 'Link turned off');
  }
  return res.json({ ok: true });
});

docLinksRouter.get('/open/:token', async (req: Request, res: Response) => {
  const token = String(req.params.token);
  const link = await linkByToken(token);
  if (!link) return res.status(404).json({ error: 'This link isn’t active. Ask the document’s owner for a new one.' });
  const doc = await linkedDoc(link);
  if (!doc) return res.status(404).json({ error: 'This document isn’t available right now.' });
  const t = await caller(req).catch(() => null);
  let member = false;
  if (t) {
    if (t.uid === link.ownerId) member = true;
    else {
      const p = await fsGet(`coedit/${link.pid}`);
      member = isLiveMember(t.uid, p as any);
    }
  }
  const out: DocLinkOpen = {
    pid: link.pid, localId: link.localId, kind: link.kind,
    title: String(doc.head.title || 'Untitled'), ownerName: await nameOf(link.ownerId),
    access: link.access, updatedAt: Number(doc.head.updatedAt) || 0,
    json: withLinkKey(doc.json, token), member,
  };
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  return res.json(out);
});

docLinksRouter.post('/open/:token/join', async (req: Request, res: Response) => {
  const t = await caller(req);
  if (!t) return res.status(401).json({ error: 'Sign in to edit this document.' });
  const link = await linkByToken(String(req.params.token));
  if (!link) return res.status(404).json({ error: 'This link isn’t active. Ask the document’s owner for a new one.' });
  if (link.access !== 'edit') return res.status(403).json({ error: 'This link lets people view the document, not edit it.' });
  const head = await fsGet(`creativeProjects/${link.pid}`);
  if (!head || head.ownerId !== link.ownerId) return res.status(404).json({ error: 'This document isn’t available right now.' });
  if (t.uid === link.ownerId) return res.json({ ok: true, pid: link.pid, role: 'owner' });

  let p = await fsGet(`coedit/${link.pid}`);
  if (p && isLiveMember(t.uid, p as any) && ['owner', 'editor'].includes(p.members?.[t.uid])) return res.json({ ok: true, pid: link.pid, role: p.members[t.uid] });
  if (await fsGet(`coedit/${link.pid}/revocations/${t.uid}`)) return res.status(403).json({ error: 'The owner ended your access to this document. Ask them to share it with you again.' });
  if (p?.orgId) {
    // An org document stays inside the org: a link lets in the org's people, not the world.
    const org = await fsGet(`organizations/${p.orgId}`);
    const rows = await fsQuery('orgMemberships', [{ field: 'orgId', value: p.orgId }, { field: 'userId', value: t.uid }], 5);
    if (!isOrgSteward(t.uid, org as any) && !rows.some((r) => r.data.status === 'ACTIVE')) return res.status(403).json({ error: 'This document belongs to an organization you’re not in.' });
  }
  const [ownerName, myName, me] = await Promise.all([nameOf(link.ownerId), nameOf(t.uid), fsGet(`users/${t.uid}`)]);
  const now = Date.now();
  if (!p) {
    p = {
      id: link.pid, kind: link.kind, localId: link.localId, title: String(head.title || 'Untitled').slice(0, 300), ownerId: link.ownerId,
      members: { [link.ownerId]: 'owner' }, memberIds: [link.ownerId], names: { [link.ownerId]: ownerName }, createdAt: now, updatedAt: now,
    };
    if (!(await fsSet(`coedit/${link.pid}`, p))) return res.status(500).json({ error: 'Could not open the document. Try again.' });
  }
  const photos = { ...(p.photos || {}), ...(me?.photoURL ? { [t.uid]: String(me.photoURL) } : {}) };
  if (!(await fsPatch(`coedit/${link.pid}`, {
    members: { ...(p.members || {}), [t.uid]: 'editor' },
    memberIds: [...new Set([...(p.memberIds || []), t.uid])],
    names: { ...(p.names || {}), [t.uid]: myName },
    photos, updatedAt: now,
  }))) return res.status(500).json({ error: 'Could not open the document. Try again.' });
  await addToChat(p.chatRoomId, [t.uid]);
  await writeAudit(link.pid, p as any, 'joined_by_link', t.uid, myName, `${myName}: Editor (anyone with the link)`);
  return res.json({ ok: true, pid: link.pid, role: 'editor' });
});
