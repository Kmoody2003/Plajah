// components/tela/share/TelaLinkShare.tsx — "Anyone with the link" in a Tela document's Share panel.
// Off by default. The owner turns it on as Viewer (the reader; works signed out) or Editor (signed-in people who
// open it join as Editors), copies it, changes it, makes a new one (the old link stops working) or turns it off.
// Rules and the server side: services/tela/share/docLinks.ts, routes/docLinks.ts.

import React, { useEffect, useState } from 'react';
import { Check, Copy, Globe2, Loader2, Lock, RefreshCw } from 'lucide-react';
import { TELA_CLOUD_KIND } from '../../../services/telaStore';
import { docLinkUrl, type DocLinkAccess, type DocLinkInfo } from '../../../services/tela/share/docLinks';
import { getDocLink, removeDocLink, setDocLink } from '../../../services/tela/share/docLinksClient';
import { btn, card, lbl } from '../../collab/collabUi';

export const TelaLinkShare: React.FC<{ localId: string; kind?: string; signedIn: boolean; canManage: boolean }> = ({ localId, kind = TELA_CLOUD_KIND, signedIn, canManage }) => {
  const [link, setLink] = useState<DocLinkInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoaded(false);
    setErr(null);
    if (!signedIn || !canManage) { setLoaded(true); return; }
    getDocLink(kind, localId)
      .then((l) => alive && setLink(l))
      .catch((e: any) => { if (alive && e?.status !== 409) setErr(e?.message || 'Could not check the link.'); })
      .finally(() => alive && setLoaded(true));
    return () => { alive = false; };
  }, [kind, localId, signedIn, canManage]);

  const url = link ? docLinkUrl(window.location.origin, localId, link.token) : '';
  const copy = async (u = url) => {
    if (!u) return;
    try { await navigator.clipboard.writeText(u); } catch { window.prompt('Copy this link', u); }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const run = async (fn: () => Promise<DocLinkInfo | null>, thenCopy = false) => {
    setBusy(true);
    setErr(null);
    try {
      const next = await fn();
      setLink(next);
      if (thenCopy && next) await copy(docLinkUrl(window.location.origin, localId, next.token));
    } catch (e: any) {
      setErr(e?.message || 'That did not go through. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const turnOn = (access: DocLinkAccess) => run(() => setDocLink(kind, localId, access), true);

  if (!signedIn) return null;
  if (!canManage) {
    return (
      <section className={`${card} p-2.5 flex items-center gap-2`}>
        <Lock size={13} className="text-white/45" />
        <span className="text-[.64rem] text-white/50 leading-relaxed">Only the owner can make a link anyone can open.</span>
      </section>
    );
  }

  return (
    <section className={`${card} p-2.5 flex flex-col gap-2`} data-testid="tela-link-share">
      <div className={`${lbl} flex items-center gap-1`}><Globe2 size={11} /> Anyone with the link</div>
      {!loaded ? (
        <Loader2 size={14} className="animate-spin text-white/40" />
      ) : link ? (
        <>
          <div className="flex items-center gap-2">
            <select
              aria-label="What people with the link can do"
              data-testid="tela-link-access"
              className="h-7 rounded-[8px] bg-black/30 border border-white/10 text-[.66rem] text-white/85 px-1.5"
              value={link.access}
              disabled={busy}
              onChange={(e) => void run(() => setDocLink(kind, localId, e.target.value as DocLinkAccess))}
            >
              <option value="view">Viewer: reads, no sign-in needed</option>
              <option value="edit">Editor: signed-in people can edit</option>
            </select>
            {busy && <Loader2 size={12} className="animate-spin text-white/40" />}
          </div>
          <div className="flex items-center gap-1.5">
            <input readOnly value={url} onFocus={(e) => e.currentTarget.select()} data-testid="tela-link-url"
              className="h-7 min-w-0 flex-1 rounded-[8px] bg-black/30 border border-white/10 px-2 text-[.62rem] text-white/70" />
            <button type="button" className={btn} onClick={() => void copy()} data-testid="tela-link-copy">
              {copied ? <Check size={12} className="text-emerald-300" /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className={btn} disabled={busy} title="The current link stops working"
              onClick={() => confirm('Make a new link? The current link stops working for everyone who has it.') && void run(() => setDocLink(kind, localId, link.access, true), true)}>
              <RefreshCw size={11} /> New link
            </button>
            <button type="button" className={btn} disabled={busy} data-testid="tela-link-off"
              onClick={() => void run(async () => { await removeDocLink(kind, localId); return null; })}>
              <Lock size={11} /> Turn off
            </button>
          </div>
          <p className="text-[.58rem] text-white/35 leading-relaxed">
            {link.access === 'edit'
              ? 'Anyone signed in who opens it joins as an Editor and shows up under People. Signed-out visitors get the reader.'
              : 'Opens the reader for anyone who has it, signed in or not. Nobody is added to the document.'}
          </p>
        </>
      ) : (
        <>
          <p className="text-[.64rem] text-white/50 leading-relaxed">Off. Only people you invite can open this document.</p>
          <div className="flex items-center gap-1.5">
            <button type="button" className={btn} disabled={busy} onClick={() => void turnOn('view')} data-testid="tela-link-on-view">
              {busy ? <Loader2 size={11} className="animate-spin" /> : <Globe2 size={11} />} Copy view link
            </button>
            <button type="button" className={btn} disabled={busy} onClick={() => void turnOn('edit')} data-testid="tela-link-on-edit">
              Copy edit link
            </button>
          </div>
        </>
      )}
      {err && <p role="alert" className="text-[.62rem] text-red-300 leading-relaxed">{err}</p>}
    </section>
  );
};

export default TelaLinkShare;
