/**
 * The page a shared Tela link opens: /?view=tela&doc=<localId>&mode=view|edit
 *
 * Viewer mode (the default) is a streamlined reader — zoom and page scroll, no editing chrome. Signature,
 * initials, date, form and assignment-answer fields stay live; Submit sends them to the server as this
 * person's response (services/tela/share), and the owner's or an editor's Tela folds them into the document.
 * Editor mode is the full Tela UI. It opens only for the owner and editors: the role comes from the shared
 * project, and Firestore rules refuse live edits from anyone else, so the link's mode is a request, not a key.
 */

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AlertTriangle, Check, Eye, FileText, Loader2, LogIn, Maximize2, Minus, PenSquare, Plus } from 'lucide-react';
import { auth } from '../../../services/firebase';
import type { TelaDevice, TelaDoc, TelaFrame } from '../../../types';
import { TELA_CLOUD_KIND } from '../../../services/telaStore';
import { coProjectId, getCoProject, getMyRevocation, accessExpired, type CoProject } from '../../../services/coedit/project';
import { loadSharedDoc } from '../../../services/coedit/session';
import { logDocEvent } from '../../../services/coedit/audit';
import { cleanAndReport } from '../../../services/tela/telaSecurity';
import { canOpenEditor, effectiveMode, readTelaShareLink, type TelaResponseSheet, type TelaShareMode } from '../../../services/tela/share/shareModes';
import { listResponses, sendResponse } from '../../../services/tela/share/responsesClient';
import type { DocLinkOpen } from '../../../services/tela/share/docLinks';
import { joinDocLink, openDocLink } from '../../../services/tela/share/docLinksClient';
import { saveTelaDoc, telaDocFromStoredJson } from '../../../services/telaStore';
import { renderDevice, buildRenderMaps, type RenderDeviceCtx } from '../renderDevice';
import TelaForm from '../TelaForm';
import { flyingStripInline } from '../TelaFlyingMenu';
import { migrateTelaDoc } from '../../../services/tela/migrate';

const TelaView = React.lazy(() => import('../TelaView'));

const CYAN = '#4FC3D6';
const rid = (p: string) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const blockPlainText = (b: { text: string }) => flyingStripInline(b.text).replace(/\n/g, ' ').trim();
const btn = 'h-8 min-w-8 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg text-[12px] font-semibold text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-35 disabled:pointer-events-none transition-colors';

type Phase =
  | { k: 'loading' }
  | { k: 'signin' }
  | { k: 'denied'; msg: string }
  | { k: 'ready'; project: CoProject; doc: TelaDoc; role: string }
  /** Opened through an "anyone with the link" link by someone who isn't on the document (maybe signed out). */
  | { k: 'link'; open: DocLinkOpen; doc: TelaDoc };

export interface TelaSharedViewerProps {
  /** Defaults to the page URL. */
  localId?: string;
  mode?: TelaShareMode;
}

const parseLinkDoc = (open: DocLinkOpen): TelaDoc | null => {
  try { return cleanAndReport(migrateTelaDoc<TelaDoc>({ ...(JSON.parse(open.json) as TelaDoc), id: open.localId })); } catch { return null; }
};

export default function TelaSharedViewer(props: TelaSharedViewerProps) {
  const link = useMemo(() => (props.localId ? { localId: props.localId, mode: props.mode ?? 'view', key: undefined as string | undefined } : readTelaShareLink(window.location.search)), [props.localId, props.mode]);
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(!!auth.currentUser);
  const [phase, setPhase] = useState<Phase>({ k: 'loading' });
  const [mode, setMode] = useState<TelaShareMode>('view');
  const [joining, setJoining] = useState<string | null>(null);

  useEffect(() => onAuthStateChanged(auth, (u) => { setUser(u); setAuthReady(true); }), []);

  const load = useCallback(async () => {
    if (!link) return;
    let linkOpen: DocLinkOpen | null = null;
    if (link.key) {
      // Anyone with the link: the server hands over the owner's cloud copy, signed in or not.
      setPhase({ k: 'loading' });
      try { linkOpen = await openDocLink(link.key); } catch (e: any) { setPhase({ k: 'denied', msg: e?.message || 'This link couldn’t be opened.' }); return; }
      const linkDoc = parseLinkDoc(linkOpen);
      if (!linkDoc) { setPhase({ k: 'denied', msg: 'This document couldn’t be read. Ask its owner to open it once, then try again.' }); return; }
      if (!auth.currentUser || !linkOpen.member) { setPhase({ k: 'link', open: linkOpen, doc: linkDoc }); return; }
      if (!(await getCoProject(linkOpen.pid))) {
        // The owner, on a document nobody has been invited to: their own reader, and their own editor a click away.
        setPhase({ k: 'link', open: linkOpen, doc: linkDoc });
        return;
      }
    }
    if (!auth.currentUser) { setPhase({ k: 'signin' }); return; }
    setPhase({ k: 'loading' });
    const pid = coProjectId(TELA_CLOUD_KIND, link.localId);
    const project = await getCoProject(pid);
    const uid = auth.currentUser.uid;
    if (!project || !project.members?.[uid]) {
      const rev = await getMyRevocation(pid);
      setPhase({ k: 'denied', msg: rev ? `${rev.byName} ended your access to this document${rev.reason ? ` (${rev.reason})` : ''}.` : 'This document hasn’t been shared with your account. Ask its owner to share it with you, or sign in with the account they invited.' });
      return;
    }
    if (accessExpired(project, uid)) { setPhase({ k: 'denied', msg: 'Your access to this document has ended.' }); return; }
    // A document opened by link may have no live snapshot yet (nobody has edited it together): use the link's copy.
    const raw = (await loadSharedDoc<TelaDoc>(pid)) ?? (linkOpen ? parseLinkDoc(linkOpen) : null);
    if (!raw) { setPhase({ k: 'denied', msg: 'This document couldn’t be loaded. Check your connection and try again.' }); return; }
    const role = project.members[uid];
    setMode(effectiveMode(role, linkOpen?.access === 'edit' ? 'edit' : link.mode));
    setPhase({ k: 'ready', project, doc: cleanAndReport(migrateTelaDoc<TelaDoc>(raw)), role });
    void logDocEvent({ pid, ownerId: project.ownerId, ...(project.orgId ? { orgId: project.orgId } : {}) }, 'opened', link.mode === 'edit' && !canOpenEditor(role) ? 'Shared viewer (editor link, viewer access)' : 'Shared viewer');
  }, [link]);

  useEffect(() => { if (authReady) void load(); }, [authReady, user?.uid, load]);

  if (!link) return <Frame><Problem msg="This link is incomplete. Open it again from the message you received." /></Frame>;
  if (!authReady || phase.k === 'loading') return <Frame><Loader2 className="animate-spin text-white/40" /></Frame>;
  if (phase.k === 'signin') {
    return (
      <Frame>
        <div className="max-w-sm">
          <LogIn size={22} style={{ color: CYAN }} />
          <h1 className="mt-3 text-xl font-black">Sign in to open this document</h1>
          <p className="mt-1 text-sm text-white/60">It was shared with a Plajah account. Sign in to Plajah in this browser, then come back to this link.</p>
          <div className="mt-4 flex gap-2">
            <a href="/" target="_blank" rel="noopener" className="flex-1 text-center py-3 rounded-xl font-black text-black" style={{ background: CYAN }}>Open Plajah</a>
            <button onClick={() => void load()} className="flex-1 py-3 rounded-xl bg-white/[0.07] font-bold">I’ve signed in</button>
          </div>
        </div>
      </Frame>
    );
  }
  if (phase.k === 'denied') return <Frame><Problem msg={phase.msg} /></Frame>;

  if (phase.k === 'link' && mode !== 'edit') {
    const { open, doc } = phase;
    const isOwner = !!user && open.member;
    const pseudo = { id: open.pid, kind: open.kind, localId: open.localId, title: open.title, ownerId: '', members: {}, memberIds: [], names: { '': open.ownerName } } as unknown as CoProject;
    const startEditing = async () => {
      if (isOwner) { setMode('edit'); return; }
      if (!user || !link?.key) return;
      setJoining('…');
      try {
        await joinDocLink(link.key);
        // Keep this device's copy so the editor opens at once; it becomes the shared copy if nobody has one yet.
        const local = await telaDocFromStoredJson(open.json).catch(() => doc);
        await saveTelaDoc({ ...local, id: open.localId });
        setJoining(null);
        await load();
      } catch (e: any) {
        setJoining(e?.message || 'Could not open the editor.');
      }
    };
    return (
      <>
        <TelaShareReader project={pseudo} doc={doc} role="viewer" linkMode
          onOpenEditor={open.access === 'edit' || isOwner ? (user ? () => void startEditing() : () => setPhase({ k: 'signin' })) : undefined} />
        {joining && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-[#14121c] border border-white/10 text-[12px] text-white/80 flex items-center gap-2" role="status">
            {joining === '…' ? <><Loader2 size={13} className="animate-spin" /> Opening the editor…</> : <><AlertTriangle size={13} className="text-amber-300" /> {joining}</>}
          </div>
        )}
      </>
    );
  }

  if (mode === 'edit') {
    return (
      <div className="fixed inset-0 bg-[#0d0c13] flex flex-col" data-testid="tela-share-editor">
        <Suspense fallback={<Frame><Loader2 className="animate-spin text-white/40" /></Frame>}>
          <TelaView initialDocId={link.localId} onBack={() => setMode('view')} returnTo={{ label: 'Viewer', onReturn: () => setMode('view') }} />
        </Suspense>
      </div>
    );
  }
  if (phase.k !== 'ready') return null;
  return <TelaShareReader project={phase.project} doc={phase.doc} role={phase.role} onOpenEditor={canOpenEditor(phase.role as any) ? () => setMode('edit') : undefined} />;
}

// ── The streamlined reader ──────────────────────────────────────────────────

export function TelaShareReader({ project, doc, role, onOpenEditor, linkMode = false }: { project: CoProject; doc: TelaDoc; role: string; onOpenEditor?: () => void; /** Opened by an "anyone with the link" link: nothing to send back. */ linkMode?: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const pageEls = useRef<Array<HTMLDivElement | null>>([]);
  const [width, setWidth] = useState(1000);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [page, setPage] = useState(0);
  const [sheets, setSheets] = useState<TelaResponseSheet[]>([]);
  const uid = auth.currentUser?.uid;
  const frames = doc.frames;
  const widest = Math.max(320, ...frames.map((f) => f.w));
  const scale = zoom === 'fit' ? Math.min(1.6, Math.max(0.25, (width - 48) / widest)) : zoom;

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const io = new IntersectionObserver((entries) => {
      const best = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (best) setPage(Number((best.target as HTMLElement).dataset.page) || 0);
    }, { root, threshold: [0.25, 0.5, 0.75] });
    pageEls.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, [frames.length, scale]);

  const refreshSheets = useCallback(() => listResponses(project.id).then((r) => setSheets(r.sheets)).catch(() => {}), [project.id]);
  useEffect(() => { if (!linkMode) void refreshSheets(); }, [refreshSheets, linkMode]);
  const mine = sheets.find((s) => s.uid === uid);

  const step = (dir: 1 | -1) => setZoom(() => {
    const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
    const cur = scale;
    return dir > 0 ? (steps.find((s) => s > cur + 0.001) ?? 3) : ([...steps].reverse().find((s) => s < cur - 0.001) ?? 0.25);
  });
  const goTo = (i: number) => pageEls.current[Math.max(0, Math.min(frames.length - 1, i))]?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === '=' || e.key === '+') { e.preventDefault(); step(1); }
      else if (e.key === '-') { e.preventDefault(); step(-1); }
      else if (e.key === '0') { e.preventDefault(); setZoom('fit'); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });

  const maps = useMemo(() => buildRenderMaps(doc.devices, doc.frames, blockPlainText), [doc]);
  const ctx: RenderDeviceCtx = useMemo(() => ({ devices: doc.devices, dispatchOp: () => {}, ...maps, uid: rid, chrome: false }), [doc, maps]);
  const interactive = frames.some((f) => f.deviceIds.some((id) => doc.devices[id]?.type === 'FORM'));

  const submitFor = (formId: string, baseId: string | undefined) => async (values: Record<string, string>, _g?: unknown, audit?: { openedAt?: number }) => {
    if (linkMode) throw new Error('This link is for reading. To send answers or sign, ask the owner to invite you.');
    if (!baseId) throw new Error('This form isn’t connected to anything yet. Let the owner know.');
    const { sheet } = await sendResponse(project.id, { id: rid('resp'), formDeviceId: formId, baseDeviceId: baseId, values, ...(audit?.openedAt ? { openedAt: audit.openedAt } : {}) });
    setSheets((all) => [...all.filter((s) => s.uid !== sheet.uid), sheet]);
  };

  const renderFrameDevice = (frame: TelaFrame, dev: TelaDevice, i: number) => {
    const positioned = dev.type === 'FORM' && dev.presentation === 'POSITIONED';
    const overlay = (i > 0 && dev.type === 'VECTOR') || positioned;
    let body: React.ReactNode;
    if (dev.type === 'FORM') {
      const base = dev.baseDeviceId ? doc.devices[dev.baseDeviceId] : null;
      body = (
        <TelaForm
          device={dev}
          base={base?.type === 'BASE' ? base : null}
          bases={maps.bases}
          signerName={auth.currentUser?.displayName || ''}
          onSetBase={() => {}}
          onSubmit={submitFor(dev.id, dev.baseDeviceId)}
        />
      );
    } else {
      body = renderDevice(dev, ctx, true, overlay);
    }
    return (
      <div key={dev.id} style={overlay ? { position: 'absolute', inset: 0, zIndex: 10 + i, pointerEvents: positioned ? 'auto' : 'none' } : { width: frame.w, height: i === 0 ? frame.h : undefined, position: 'relative', zIndex: 1 }}>
        {body}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 flex flex-col bg-[#2a2833] text-white" data-testid="tela-share-viewer">
      <header className="h-12 shrink-0 flex items-center gap-2 px-3 bg-[#14121c] border-b border-white/10">
        <FileText size={16} className="text-white/60 shrink-0" />
        <div className="min-w-0">
          <div className="text-[13px] font-bold truncate" data-testid="tela-share-title">{doc.title || project.title || 'Untitled'}</div>
          <div className="text-[10.5px] text-white/45 truncate">Shared by {project.names?.[project.ownerId] || 'the owner'}</div>
        </div>
        <span className="ml-1 inline-flex items-center gap-1 px-2 h-6 rounded-full bg-white/[0.07] text-[10.5px] font-bold text-white/70" data-testid="tela-share-mode"><Eye size={11} /> Viewer</span>
        <div className="flex-1" />
        <div className="flex items-center gap-0.5">
          <button type="button" className={btn} onClick={() => step(-1)} aria-label="Zoom out" title="Zoom out (Ctrl −)"><Minus size={15} /></button>
          <span className="w-12 text-center text-[12px] tabular-nums text-white/75" data-testid="tela-share-zoom">{Math.round(scale * 100)}%</span>
          <button type="button" className={btn} onClick={() => step(1)} aria-label="Zoom in" title="Zoom in (Ctrl +)"><Plus size={15} /></button>
          <button type="button" className={`${btn} ${zoom === 'fit' ? 'bg-white/10 text-white' : ''}`} onClick={() => setZoom('fit')} title="Fit width (Ctrl 0)"><Maximize2 size={14} /><span className="hidden sm:inline">Fit</span></button>
        </div>
        <div className="flex items-center gap-1 text-[12px] text-white/70 tabular-nums ml-1">
          <input aria-label="Page" className="w-10 h-7 rounded-md bg-black/30 border border-white/10 text-center" value={page + 1} onChange={(e) => { const n = parseInt(e.target.value, 10); if (n > 0) goTo(n - 1); }} />
          <span>/ {frames.length}</span>
        </div>
        {onOpenEditor && (
          <button type="button" className={`${btn} ml-2 bg-cyan-400/15 text-cyan-100`} onClick={onOpenEditor} data-testid="tela-share-open-editor"><PenSquare size={14} /><span className="hidden sm:inline">{linkMode && !auth.currentUser ? 'Sign in to edit' : linkMode ? 'Edit' : 'Open in editor'}</span></button>
        )}
      </header>
      {interactive && !linkMode && (
        <div className="shrink-0 px-4 py-1.5 text-[11.5px] bg-amber-300/10 text-amber-100/90 border-b border-amber-200/10 flex items-center gap-2" data-testid="tela-share-fill-note">
          {mine?.responses?.length
            ? <><Check size={13} className="text-emerald-300" /> You sent {mine.responses.length === 1 ? 'a response' : `${mine.responses.length} responses`}, last on {new Date(Math.max(...mine.responses.map((r) => r.submittedAt))).toLocaleString()}. {role !== 'owner' ? 'The owner sees it in the document.' : ''}</>
            : <>Fields marked <b className="text-amber-200">Sign here</b> and the answer boxes are yours to fill. Submit sends them to the document’s owner.</>}
        </div>
      )}
      <div ref={scroller} className="flex-1 overflow-auto custom-scrollbar">
        <div className="flex flex-col items-center gap-6 py-6" style={{ minWidth: widest * scale + 48 }}>
          {frames.map((frame, idx) => (
            <div
              key={frame.id}
              ref={(el) => { pageEls.current[idx] = el; }}
              data-page={idx}
              data-testid="tela-share-page"
              className="relative bg-white shadow-[0_8px_30px_rgba(0,0,0,.45)] shrink-0 overflow-hidden"
              style={{ width: frame.w * scale, height: frame.h * scale }}
            >
              <div style={{ width: frame.w, height: frame.h, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative', overflow: 'hidden' }}>
                {frame.deviceIds.map((id, i) => { const dev = doc.devices[id]; return dev ? renderFrameDevice(frame, dev, i) : null; })}
              </div>
            </div>
          ))}
          {!frames.length && <div className="text-white/50 text-sm mt-20">This document has no pages yet.</div>}
        </div>
      </div>
    </div>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-0 bg-[#0d0c13] text-white flex items-center justify-center p-6">{children}</div>;
}

function Problem({ msg }: { msg: string }) {
  return (
    <div className="max-w-sm text-center" data-testid="tela-share-problem">
      <AlertTriangle size={22} className="mx-auto text-amber-300" />
      <p className="mt-3 text-sm text-white/75">{msg}</p>
      <a href="/" className="inline-block mt-4 px-4 py-2 rounded-xl bg-white/[0.08] text-[13px] font-bold">Go to Plajah</a>
    </div>
  );
}
