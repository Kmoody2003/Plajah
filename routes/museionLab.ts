// The working side of a research project: its chat room, shared documents, signed notebook pages, protocols, samples,
// references, and a read-only link for a reviewer that hides who did the work. Added by routes/museionProjects.ts.
import express from 'express';
import type { CommitWrite } from '../services/firebaseAdminRest';
import type { MuseionStore } from './museion';
import type { Batch, Project, Role, Source } from '../services/museion/project';
import { DOCS, blindView, cellName, inBox, roomOf, type Box } from '../services/museion/lab';
import { AI_DID, AI_END, type AiWork } from '../services/museion/aiwork';
import { sha256Hex } from '../services/museion/ledger';
import { Refused, drop, newId, param, pick, text } from './museionKit';

type Who = { uid: string; name: string };
export interface LabKit {
  store: MuseionStore; now: () => number;
  member: (req: express.Request) => Promise<Who>; spend: (uid: string, what: string) => void;
  handle: (f: (req: express.Request) => Promise<unknown>) => express.RequestHandler;
  load: (id: string) => Promise<{ p: Project; updateTime: string }>;
  change: (id: string, f: (p: Project, t: number) => Promise<CommitWrite[] | void>) => Promise<Project>;
  mayWrite: (p: Project, uid: string, role?: Role) => void; whoOf: (uid: string) => Promise<string>;
  log: (p: Project, t: number, kind: string, me: Who, content: unknown) => Promise<void>;
  act: (path: string, f: (p: Project, t: number, me: Who, b: any) => Promise<CommitWrite[] | void>, role?: Role) => unknown;
  sourcesOf: (p: Project) => Promise<Source[]>; revoke?: (pid: string, p: Record<string, any>, uids: string[], notice: null) => Promise<unknown>;
}
const okDoc = (v: unknown) => { const s = String(v ?? ''); if (!/^[\w-]{6,160}$/.test(s)) throw new Refused(400, 'That document could not be found.'); return s; };
const lines = (v: unknown, what: string, n: number, each: number) => { const a = (Array.isArray(v) ? v : String(v ?? '').split('\n')).map(x => String(x).trim()).filter(Boolean); if (!a.length) throw new Refused(400, `${what} is needed.`); if (a.length > n) throw new Refused(400, `${what} has too many lines (${n} at most).`); return a.map(x => text(x, what, each)); };

/** The project's chat is an ordinary Plajah group room. Its people are always the project's people. Only these fields are
 *  written, so messages, pictures and settings made in Chat stay as they are. */
export function roomWrite(p: Project, t: number): CommitWrite {
  const data = { id: roomOf(p.id), type: 'GROUP', name: p.title.slice(0, 190), ownerId: (p.members.find(m => m.role === 'LEAD') ?? p.members[0]).uid, participants: p.members.map(m => m.uid), updatedAt: t, museionProjectId: p.id };
  return { path: `chat_rooms/${data.id}`, data, mask: Object.keys(data) };
}

export function addLab(r: express.Router, k: LabKit) {
  const { store, now, member, spend, handle, load, change, mayWrite, whoOf, log, act } = k;

  /** Everyone in the project can open its shared documents, and loses that when they leave. Someone the owner invited in
   *  Tutto keeps their access. Documents owned by an organization keep their own rules. */
  const syncDocs = async (p: Project) => { for (const d of p.docs ?? []) {
    const pid = `tela__${d.id}`, path = `coedit/${pid}`;
    for (let i = 0; i < 4; i++) {
      const cur = await store.get(path), c = cur?.data; if (!c || c.ownerId !== d.uid || c.orgId) break;
      const ours: string[] = c.museionUids ?? [], here = new Set(p.members.map(m => m.uid)), gone = ours.filter(u => !here.has(u) && c.memberIds?.includes(u));
      if (gone.length) { await (k.revoke ?? (async (...a) => (await import('../services/coeditAdmin')).revokeFromProject(...a)))(pid, c, gone, null); }
      const base = gone.length ? await store.get(path) : cur; if (!base) break; const now2 = base.data, add = p.members.filter(m => m.uid !== d.uid);
      const members = { ...now2.members }, names = { ...now2.names }; let changed = !!gone.length;
      for (const m of add) { const role = m.role === 'OBSERVER' ? 'viewer' : 'editor'; if (!members[m.uid] || (ours.includes(m.uid) && members[m.uid] !== role)) { members[m.uid] = role; changed = true; } if (!names[m.uid]) names[m.uid] = m.name; }
      if (!changed) break;
      const mine = add.filter(m => ours.includes(m.uid) || !now2.members?.[m.uid]).map(m => m.uid), data = { members, names, memberIds: Object.keys(members), museionUids: mine, updatedAt: now() };
      if (!(await store.commit([{ path, data, mask: Object.keys(data), updateTime: base.updateTime }])).conflict) break;
    }
  } };

  // ── Talk ──
  r.post('/projects/:id/room', handle(async req => {
    const me = await member(req), id = param(req, 'id'); spend(me.uid, 'project');
    const { p } = await load(id); if (!p.members.some(m => m.uid === me.uid)) throw new Refused(404, 'That project does not exist.');
    const t = now(), have = await store.get(`chat_rooms/${roomOf(id)}`), want = roomWrite(p, t);
    const same = have && p.room && JSON.stringify([...(have.data.participants ?? [])].sort()) === JSON.stringify([...(want.data.participants as string[])].sort());
    if (!p.room) await change(id, async (q, t2) => { q.room = true; return [roomWrite(q, t2)]; });
    else if (!same && !(await store.commit([want])).ok) throw new Error('commit failed');
    return { roomId: roomOf(id) };
  }));

  // ── Documents the team shares. The document itself lives in Tutto; this is the list, and who put it there. ──
  act('docs', async (p, t, me, b) => {
    p.docs ??= []; const id = okDoc(b.id), old = p.docs.find(d => d.id === id);
    if (b.remove) { if (!old) return; if (old.uid !== me.uid && p.members.find(m => m.uid === me.uid)?.role !== 'LEAD') throw new Refused(403, 'Only the person who shared it, or a lead, can take it off the list.'); p.docs = p.docs.filter(d => d !== old); return log(p, t, 'DOC_REMOVED', me, { id, title: old.title }); }
    const title = text(b.title, 'A title', 200, 1); if (old) { old.title = title; return; }
    if (p.docs.length >= 300) throw new Refused(409, 'This project already lists 300 documents.');
    const d = { id, title, kind: pick(b.kind, DOCS, 'what kind of document this is'), uid: me.uid, by: me.name, at: t }; p.docs.push(d); await log(p, t, 'DOC_SHARED', me, { id, title, kind: d.kind });
  });
  r.post('/projects/:id/docs/open', handle(async req => { const me = await member(req), { p } = await load(param(req, 'id')); spend(me.uid, 'project'); if (!p.members.some(m => m.uid === me.uid)) throw new Refused(404, 'That project does not exist.'); await syncDocs(p); return { ok: true }; }));

  // ── Signing a page. The words go into the signer's own record, so a later change to the page can always be seen. ──
  act('sign', async (p, t, me, b) => {
    const doc = okDoc(b.doc), d = p.docs?.find(x => x.id === doc), sha256 = String(b.sha256 ?? ''), who = await whoOf(me.uid); if (!d) throw new Refused(409, 'Share the page with the team first, so a witness can read it.');
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Refused(400, 'The page could not be read.');
    const as = b.as === 'WITNESS' ? 'WITNESS' as const : 'AUTHOR' as const, signs = p.signs ??= [];
    if (as === 'WITNESS') { const mine = signs.filter(s => s.doc === doc && s.as === 'AUTHOR').at(-1); if (!mine) throw new Refused(409, 'The author has to sign it first.'); if (mine.who === who) throw new Refused(403, 'Someone else has to witness your page.'); if (mine.sha256 !== sha256) throw new Refused(409, 'The page has changed since the author signed it. Ask them to sign again.'); }
    if (signs.some(s => s.doc === doc && s.sha256 === sha256 && s.who === who)) throw new Refused(409, 'You have already signed this version.'); if (signs.length >= 2000) throw new Refused(409, 'This project has 2,000 signatures already.');
    signs.push({ doc, sha256, as, who, by: me.name, at: t }); await log(p, t, as === 'AUTHOR' ? 'SIGNED' : 'WITNESSED', me, { doc, title: d.title, sha256, text: text(b.text, 'The page', 30_000) });
  });

  // ── Protocols ──
  act('protocols', async (p, t, me, b) => {
    const all = p.protocols ??= [];
    if (b.run) { const x = all.find(y => y.id === b.run); if (!x) throw new Refused(404, 'That protocol is not here.'); const v = x.versions.at(-1)!, done = (Array.isArray(b.done) ? b.done : []).map(Number).filter((n: number) => Number.isInteger(n) && n >= 0 && n < v.steps.length), e = { id: newId(), at: t, by: me.name, kind: 'NOTE' as const, text: `Followed “${x.title}”, version ${v.v}: ${new Set(done).size} of ${v.steps.length} steps done.${v.steps.map((s, i) => (done.includes(i) ? '' : `\nNot done: ${s}`)).join('')}${b.note ? `\n${text(b.note, 'Your note', 2000)}` : ''}`.slice(0, 6000) }; p.logs.push(e); return log(p, t, 'NOTE', me, e); }
    const steps = lines(b.steps, 'The steps', 200, 1000), old = b.id ? all.find(x => x.id === b.id) : undefined; if (b.id && !old) throw new Refused(404, 'That protocol is not here.'); if (!old && all.length >= 100) throw new Refused(409, 'This project already has 100 protocols.');
    const v = drop({ v: (old?.versions.length ?? 0) + 1, at: t, by: me.name, steps, why: old ? text(b.why, 'What changed', 500, 3) : undefined });
    if (old) old.versions.push(v); else all.push({ id: newId(), title: text(b.title, 'A name', 160, 2), versions: [v] });
    const x = old ?? all.at(-1)!; await log(p, t, old ? 'PROTOCOL_CHANGED' : 'PROTOCOL_ADDED', me, { id: x.id, title: x.title, ...v });
  });

  // ── Boxes: where each sample sits. A place holds one sample, and a box can only go when it is empty. ──
  const boxOf = (p: Project, id: unknown): Box => { const b = p.boxes?.find(x => x.id === id); if (!b) throw new Refused(404, 'That box is not here.'); return b; };
  act('boxes', async (p, t, me, b) => {
    const all = p.boxes ??= [], name = b.remove ? '' : text(b.name, 'A name', 80, 1), place = text(b.place ?? '', 'Where the box is', 160) || undefined;
    if (b.id) {
      const x = boxOf(p, b.id);
      if (b.remove) { if (inBox(p.samples ?? [], x.id).size) throw new Refused(409, 'Take its samples out first.'); p.boxes = all.filter(y => y !== x); return log(p, t, 'BOX_REMOVED', me, { id: x.id, name: x.name }); }
      x.name = name; if (place) x.place = place; else delete x.place; return log(p, t, 'BOX_CHANGED', me, { id: x.id, name, place: place ?? '' });
    }
    if (all.length >= 80) throw new Refused(409, 'This project already has 80 boxes.'); const [rows, cols] = String(b.size ?? '9x9').split('x').map(Number); if (!(Number.isInteger(rows) && Number.isInteger(cols) && rows >= 1 && rows <= 16 && cols >= 1 && cols <= 24)) throw new Refused(400, 'A box can have up to 16 rows and 24 columns.');
    const x = drop({ id: newId(), name, place, rows, cols, at: t, by: me.name }); all.push(x); await log(p, t, 'BOX_ADDED', me, x);
  });

  // ── What AI did, and which person checked it ──
  act('ai', async (p, t, me, b) => {
    const all = p.ai ??= [];
    if (b.id) { const x = all.find(y => y.id === b.id); if (!x) throw new Refused(404, 'That entry is not here.'); if (x.check) throw new Refused(409, `${x.check.by} already checked this.`); x.check = { by: me.name, at: t, how: text(b.how, 'How you checked it', 600, 5), end: pick(b.end, AI_END, 'what you found') }; return log(p, t, 'AI_CHECKED', me, { id: x.id, tool: x.tool, ...x.check }); }
    if (all.length >= 400) throw new Refused(409, 'This project already lists 400 uses of AI.'); const did = [...new Set((Array.isArray(b.did) ? b.did : []).map(d => pick(d, AI_DID, 'what it did')))] as AiWork['did']; if (!did.length) throw new Refused(400, 'Choose what it did.');
    const x: AiWork = drop({ id: newId(), tool: text(b.tool, 'The tool', 80, 2), did, where: text(b.where ?? '', 'Where', 160) || undefined, by: me.name, at: t }); all.push(x); await log(p, t, 'AI_USED', me, x);
  });

  // ── Samples ──
  act('samples', async (p, t, me, b) => {
    const all = p.samples ??= [];
    if (b.code) { const s = all.find(x => x.code === b.code); if (!s) throw new Refused(404, 'No sample here has that code.'); if (s.ended) throw new Refused(409, 'That sample is already marked as used up.');
      if (b.box) { const x = boxOf(p, b.box), cell = Number(b.cell), there = inBox(all, x.id).get(cell); if (!Number.isInteger(cell) || cell < 0 || cell >= x.rows * x.cols) throw new Refused(400, 'That place is not in the box.'); if (there && there !== s) throw new Refused(409, `${there.name} is already in ${cellName(x, cell)}.`); s.box = x.id; s.cell = cell; delete s.place; return log(p, t, 'SAMPLE_MOVED', me, { code: s.code, at: t, by: me.name, box: x.name, cell: cellName(x, cell) }); }
      const what = b.end ? drop({ at: t, by: me.name, end: text(b.end, 'What happened to it', 200, 2) }) : { at: t, by: me.name, place: text(b.place, 'Where it is now', 160, 1) }; if ('end' in what) s.ended = what as typeof s.ended; else { s.place = (what as { place: string }).place; delete s.box; delete s.cell; } return log(p, t, b.end ? 'SAMPLE_ENDED' : 'SAMPLE_MOVED', me, { code: s.code, ...what }); }
    const n = Math.floor(Number(b.count) || 1); if (n < 1 || n > 96) throw new Refused(400, 'Add between 1 and 96 at a time.'); if (all.length + n > 1500) throw new Refused(409, 'This project already has 1,500 samples. Start a follow-up project for more.');
    const from = b.from ? String(b.from) : undefined; if (from && !all.some(x => x.code === from)) throw new Refused(404, 'The sample it came from is not here.');
    const name = text(b.name, 'A name', 120, 1), kind = text(b.kind ?? '', 'What it is', 80) || undefined, place = text(b.place ?? '', 'Where it is', 160) || undefined, start = p.sampleNo ?? 0, head = p.id.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
    const into = b.box ? boxOf(p, b.box) : undefined, taken = into && inBox(all, into.id), free = into ? Array.from({ length: into.rows * into.cols }, (_, i) => i).filter(i => !taken!.has(i)) : []; if (into && free.length < n) throw new Refused(409, `${into.name} has room for ${free.length} more.`);
    const made = Array.from({ length: n }, (_, i) => drop({ code: `${head}-${String(start + i + 1).padStart(4, '0')}`, name: n > 1 ? `${name} ${i + 1}` : name, kind, from, place: into ? undefined : place, box: into?.id, cell: into ? free[i] : undefined, at: t, by: me.name })); p.sampleNo = start + n; all.push(...made);
    await log(p, t, 'SAMPLES_ADDED', me, drop({ codes: made.map(x => x.code), name, kind, from, place: into ? into.name : place }));
  });

  // ── References. One list for the team, kept beside the project so a long list never fills its record. ──
  const refsAt = (id: string) => `museionImports/${id}_refs`;
  r.get('/projects/:id/refs', handle(async req => { const me = await member(req), { p } = await load(param(req, 'id')); if (!p.members.some(m => m.uid === me.uid)) throw new Refused(404, 'That project does not exist.'); const d = await store.get(refsAt(p.id)); return { text: d?.data.text ?? '[]', at: d?.updateTime ?? '' }; }));
  r.post('/projects/:id/refs', handle(async req => {
    const me = await member(req), id = param(req, 'id'), s = String(req.body?.text ?? ''), at = String(req.body?.at ?? ''), { p } = await load(id); spend(me.uid, 'project'); mayWrite(p, me.uid);
    let n = 0; try { const a = JSON.parse(s); if (!Array.isArray(a) || a.some(x => typeof x?.title !== 'string' || typeof x?.key !== 'string')) throw 0; n = a.length; } catch { throw new Refused(400, 'Those references could not be read.'); }
    if (s.length > 850_000) throw new Refused(413, 'That is more references than one project can hold (about 1,500).');
    const w = await store.commit([{ path: refsAt(id), data: { projectId: id, n: 'refs', text: s }, ...(at ? { updateTime: at } : { mustNotExist: true }) }]);
    if (w.conflict) throw new Refused(409, 'Someone else changed the references a moment ago. They have been loaded again, so make your change once more.'); if (!w.ok) throw new Error('commit failed');
    return { count: n, at: (await store.get(refsAt(id)))!.updateTime };
  }));

  // ── A link for a reviewer ──
  act('reviewer', async (p, t, me, b) => {
    if (b.stop) { if (!p.reviewer) return; delete p.reviewer; return log(p, t, 'REVIEW_LINK_STOPPED', me, {}); }
    const hash = String(b.hash ?? ''); if (!/^[0-9a-f]{64}$/.test(hash)) throw new Refused(400, 'The link could not be made. Try again.');
    const links = (Array.isArray(b.links) ? b.links : []).map(String).filter((x: string) => p.links.some(l => l.id === x)), hide = (Array.isArray(b.hide) ? b.hide : []).slice(0, 40).map((x: unknown) => text(x, 'A word to hide', 120)).filter((x: string) => x.length > 2), days = Math.max(1, Math.min(365, Math.floor(Number(b.days) || 90)));
    p.reviewer = { hash, at: t, by: me.name, until: t + days * 86_400_000, names: !!b.names, links, hide }; await log(p, t, 'REVIEW_LINK_MADE', me, { until: p.reviewer.until, names: p.reviewer.names });
  }, 'LEAD');
  const byLink = async (token: string) => {
    const gone = () => new Refused(404, 'This review link does not work any more. Ask the journal or the authors for a new one.'), [id, secret] = token.split('.'); if (!/^[\w-]{4,64}$/.test(id ?? '') || !/^[\w-]{20,80}$/.test(secret ?? '')) throw gone();
    const p = (await store.get(`museionProjects/${id}`))?.data as Project | undefined; if (!p?.reviewer || p.reviewer.until < now() || (await sha256Hex(secret)) !== p.reviewer.hash) throw gone(); return p;
  };
  r.get('/reviewing/:token', handle(async req => { const p = await byLink(param(req, 'token')); return { review: blindView(p, await k.sourcesOf(p), now()) }; }));
  r.get('/reviewing/:token/readings/:n', handle(async req => {
    const p = await byLink(param(req, 'token')), s = (await k.sourcesOf(p))[Number(param(req, 'n'))], from = Math.max(1, Math.floor(Number(req.query.from) || 1)); if (!s) throw new Refused(404, 'Those readings are not here.');
    const got = await Promise.all(Array.from({ length: Math.max(0, Math.min(60, s.batches - from + 1)) }, (_, i) => store.get(`museionBatches/${s.id}_${String(from + i).padStart(8, '0')}`)));
    return { readings: got.flatMap(x => (x ? (x.data as Batch).readings : [])), next: from + got.length <= s.batches ? from + got.length : null };
  }));
  return { syncDocs };
}
