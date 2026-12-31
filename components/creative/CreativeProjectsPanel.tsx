// components/creative/CreativeProjectsPanel.tsx — "Projects" in Plajah Drive and Content HQ: every Tela doc, Chora
// Studio groove/album, Fabula film, Lorea screenplay and other creative project the person owns, listed live from
// the index each tool already writes when it saves (services/creativeCloud/projectIndex.ts). Open, Share, Rename.
//   compact: the "Recent projects" strip at the top of a Drive or HQ page (newest few, "See all").

import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  BookOpen, Box, Check, Clapperboard, ExternalLink, FileText, Film, Gamepad2, HardHat, Image as ImageIcon, Lightbulb,
  Loader2, MoreHorizontal, Music2, Newspaper, Pencil, PersonStanding, Presentation, Search, Share2, Shirt, X,
} from 'lucide-react';
import { auth } from '../../services/firebase';
import { appFor, filterEntries, type CreativeApp, type CreativeProjectEntry } from '../../services/creativeCloud/projectIndex';
import { openCreativeProject, renameCreativeProject, subscribeCreativeProjects } from '../../services/creativeCloud/projectIndexClient';
import { TelaLinkShare } from '../tela/share/TelaLinkShare';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

const ICONS: Record<CreativeApp['icon'], React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>> = {
  doc: FileText, music: Music2, film: Film, image: ImageIcon, cube: Box, book: BookOpen, shirt: Shirt, slides: Presentation,
  light: Lightbulb, game: Gamepad2, motion: PersonStanding, news: Newspaper, build: HardHat,
};

export function ago(ms: number, now = Date.now()): string {
  if (!ms) return '—';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return 'Just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
}

/** The live list for the signed-in person. */
export function useCreativeProjects(): { uid: string | null; list: CreativeProjectEntry[]; ready: boolean } {
  const [uid, setUid] = useState<string | null>(auth.currentUser?.uid ?? null);
  const [list, setList] = useState<CreativeProjectEntry[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => onAuthStateChanged(auth, (u) => setUid(u?.uid ?? null)), []);
  useEffect(() => {
    setList([]);
    setReady(false);
    if (!uid) { setReady(true); return; }
    return subscribeCreativeProjects(uid, (l, r) => { setList(l); setReady(r); });
  }, [uid]);
  return { uid, list, ready };
}

const pill = 'h-8 px-3 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors';
const ghost = `${pill} text-white/70 hover:text-white hover:bg-white/[0.08]`;
const iconBtn = 'w-8 h-8 rounded-full grid place-items-center text-white/55 hover:text-white hover:bg-white/[0.08] shrink-0';

export const CreativeProjectsPanel: React.FC<{
  /** Strip mode: show the newest `limit` and a "See all" button. */
  compact?: boolean;
  limit?: number;
  onSeeAll?: () => void;
  title?: string;
}> = ({ compact = false, limit = 6, onSeeAll, title = 'Projects' }) => {
  const { uid, list, ready } = useCreativeProjects();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [sharing, setSharing] = useState<CreativeProjectEntry | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3200); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { if (!menu) return; const close = () => setMenu(null); window.addEventListener('click', close); return () => window.removeEventListener('click', close); }, [menu]);

  const kinds = useMemo(() => {
    const seen = new Map<string, string>();
    for (const e of list) { const k = e.kind === 'beats' || e.kind === 'melos' ? 'chora' : e.kind; if (!seen.has(k)) seen.set(k, k === 'chora' ? 'Chora Studio' : appFor(e.kind).label); }
    return [...seen.entries()];
  }, [list]);
  const shown = useMemo(() => (compact ? list.slice(0, limit) : filterEntries(list, q, kind || undefined)), [compact, list, limit, q, kind]);

  const open = async (e: CreativeProjectEntry) => {
    setBusy(e.key);
    try {
      if (!(await openCreativeProject(e))) setToast(`Open ${appFor(e.kind).label} to work on “${e.title}”.`);
    } finally { setBusy(null); }
  };
  const rename = async (e: CreativeProjectEntry, name: string) => {
    setRenaming(null);
    if (!name.trim() || name.trim() === e.title) return;
    setBusy(e.key);
    try { await renameCreativeProject(e, name); setToast(`Renamed to “${name.trim()}”`); }
    catch (err: any) { setToast(err?.message || 'Couldn’t rename it. Try again.'); }
    finally { setBusy(null); }
  };
  const share = (e: CreativeProjectEntry) => {
    const app = appFor(e.kind);
    if (app.share === 'link') { setSharing(e); return; }
    if (app.share === 'app' && app.open) { void open(e); setToast(`Use Share in ${app.label} to invite people.`); return; }
    setToast(`${app.label} projects are private to you for now.`);
  };

  if (!uid) {
    if (compact) return null;
    return <div className="py-16 text-center text-white/50 text-sm">Sign in to see your projects.</div>;
  }
  if (compact && ready && !list.length) return null;

  const row = (e: CreativeProjectEntry) => {
    const app = appFor(e.kind);
    const Icon = ICONS[app.icon] || FileText;
    return (
      <div key={e.key} role="row" data-testid="creative-project-row" data-kind={e.kind}
        className="group grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_140px_120px_auto] items-center gap-3 px-3 py-2 rounded-2xl hover:bg-white/[0.05] cursor-pointer"
        onDoubleClick={() => void open(e)}>
        <div className="flex items-center gap-3 min-w-0" onClick={() => renaming !== e.key && void open(e)}>
          <span className="w-9 h-9 rounded-xl grid place-items-center shrink-0 overflow-hidden" style={{ background: `${app.color}22`, color: app.color }}>
            {e.coverUrl ? <img src={e.coverUrl} alt="" className="w-full h-full object-cover" /> : <Icon size={17} />}
          </span>
          <div className="min-w-0 flex-1">
            {renaming === e.key ? (
              <form onSubmit={(ev) => { ev.preventDefault(); void rename(e, String(new FormData(ev.currentTarget).get('n') || '')); }} onClick={(ev) => ev.stopPropagation()}>
                <input name="n" autoFocus defaultValue={e.title} onFocus={(ev) => ev.currentTarget.select()} aria-label="New name"
                  onKeyDown={(ev) => { if (ev.key === 'Escape') setRenaming(null); }} onBlur={(ev) => ev.currentTarget.form?.requestSubmit()}
                  className="w-full h-8 rounded-xl bg-black/40 border border-[#D0BCFF]/40 px-2.5 text-[13px] text-white outline-none" />
              </form>
            ) : (
              <div className="text-[13.5px] font-medium text-white truncate" data-testid="creative-project-title">{e.title}</div>
            )}
            <div className="text-[11.5px] text-white/45 truncate">
              <span className="font-bold tracking-wide" style={{ color: app.color }}>{app.label}</span>{e.detail ? ` · ${e.detail}` : ''}
            </div>
          </div>
        </div>
        <span className="hidden sm:block text-[12px] text-white/45 truncate">{app.label}</span>
        <span className="hidden sm:block text-[12px] text-white/55 tabular-nums" title={e.updatedAt ? new Date(e.updatedAt).toLocaleString() : ''}>{ago(e.updatedAt)}</span>
        <div className="flex items-center gap-0.5 justify-end relative">
          {busy === e.key && <Loader2 size={14} className="animate-spin text-white/50 mr-1" />}
          <button className={`${iconBtn} opacity-70 group-hover:opacity-100`} title="Share" aria-label={`Share ${e.title}`} onClick={(ev) => { ev.stopPropagation(); share(e); }} data-testid="creative-project-share"><Share2 size={15} /></button>
          <button className={iconBtn} aria-label={`More for ${e.title}`} aria-haspopup="menu" onClick={(ev) => { ev.stopPropagation(); setMenu(menu === e.key ? null : e.key); }} data-testid="creative-project-more"><MoreHorizontal size={16} /></button>
          {menu === e.key && (
            <div role="menu" onClick={(ev) => ev.stopPropagation()}
              className="absolute right-0 top-9 z-30 min-w-[190px] py-1.5 rounded-2xl border border-white/10 bg-[#0d0b14]/95 backdrop-blur-xl shadow-[0_18px_50px_rgba(0,0,0,.6)]">
              {[
                { icon: ExternalLink, label: `Open in ${app.label}`, run: () => void open(e) },
                { icon: Share2, label: 'Share…', run: () => share(e) },
                { icon: Pencil, label: 'Rename', run: () => setRenaming(e.key) },
              ].map(({ icon: I, label, run }) => (
                <button key={label} role="menuitem" className="w-full flex items-center gap-2.5 px-3 h-9 text-[13px] text-white/85 hover:bg-white/[0.07] text-left"
                  onClick={() => { setMenu(null); run(); }}><I size={15} className="text-white/55" />{label}</button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <section className={compact ? 'mb-4' : 'flex flex-col gap-3 min-h-0'} data-testid={compact ? 'creative-projects-strip' : 'creative-projects'}>
      <div className="flex items-center gap-2 flex-wrap">
        <h2 className={compact ? 'text-[13px] font-semibold text-white/80' : 'text-[18px] font-semibold text-white'}>{compact ? 'Recent projects' : title}</h2>
        {!compact && <span className="text-[12px] text-white/40 tabular-nums">{list.length}</span>}
        {compact && onSeeAll && list.length > limit && <button className={`${ghost} ml-auto !h-7`} onClick={onSeeAll}>See all {list.length}</button>}
        {!compact && (
          <label className="ml-auto flex items-center gap-2 h-9 px-3 rounded-full bg-white/[0.06] border border-white/10 min-w-[220px]">
            <Search size={14} className="text-white/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects" aria-label="Search projects"
              className="bg-transparent outline-none text-[13px] text-white placeholder:text-white/35 flex-1 min-w-0" />
            {q && <button onClick={() => setQ('')} aria-label="Clear search" className="text-white/40 hover:text-white"><X size={13} /></button>}
          </label>
        )}
      </div>
      {!compact && kinds.length > 1 && (
        <div className="flex items-center gap-1.5 flex-wrap" role="tablist" aria-label="Filter by app">
          {[['', 'All'] as [string, string], ...kinds].map(([k, label]) => (
            <button key={k || 'all'} role="tab" aria-selected={kind === k} onClick={() => setKind(k)}
              className={`${pill} !h-7 ${kind === k ? 'bg-white/[0.14] text-white' : 'bg-white/[0.04] text-white/60 hover:text-white'}`}>{label}</button>
          ))}
        </div>
      )}
      {!ready ? (
        <div className="py-10 grid place-items-center"><Loader2 size={22} className="animate-spin text-white/40" /></div>
      ) : !shown.length ? (
        <div className="py-14 text-center flex flex-col items-center gap-2">
          <Clapperboard size={34} className="text-white/30" />
          <div className="text-[15px] font-semibold text-white/80">{q || kind ? 'No matching projects' : 'No projects yet'}</div>
          <p className="text-[13px] text-white/45 max-w-sm">{q || kind ? 'Try another name or app.' : `Documents, songs and films you make in ${CANVAS_BRAND}, Chora Studio, Fabula and the other creative tools show up here on their own.`}</p>
        </div>
      ) : (
        <div role="table" aria-label="Projects" className="flex flex-col">
          {!compact && (
            <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_140px_120px_auto] gap-3 px-3 pb-1 text-[11px] font-semibold uppercase tracking-[.12em] text-white/35">
              <span>Name</span><span>App</span><span>Last edited</span><span className="w-[68px]" />
            </div>
          )}
          {shown.map(row)}
        </div>
      )}

      {sharing && (
        <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm grid place-items-center p-4" onClick={() => setSharing(null)}>
          <div role="dialog" aria-label={`Share ${sharing.title}`} onClick={(ev) => ev.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-white/10 bg-[#0d0b14]/95 p-5 flex flex-col gap-3 shadow-[0_30px_80px_rgba(0,0,0,.6)]">
            <div className="flex items-center gap-2">
              <Share2 size={16} className="text-[#D0BCFF]" />
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold text-white truncate">Share “{sharing.title}”</div>
                <div className="text-[12px] text-white/45">{appFor(sharing.kind).label}</div>
              </div>
              <button className={iconBtn} onClick={() => setSharing(null)} aria-label="Close"><X size={16} /></button>
            </div>
            <TelaLinkShare localId={sharing.localId} kind={sharing.kind} signedIn canManage />
            <button className={`${pill} self-start bg-white/[0.06] text-white/80 hover:bg-white/[0.1]`} onClick={() => { const e = sharing; setSharing(null); void open(e); setToast(`Invite people from Share in ${CANVAS_BRAND}.`); }}>
              <Check size={13} /> Invite people in {CANVAS_BRAND}
            </button>
          </div>
        </div>
      )}
      {toast && (
        <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 rounded-full bg-[#1a1626] border border-white/10 text-[13px] text-white/90 shadow-xl">{toast}</div>
      )}
    </section>
  );
};

export default CreativeProjectsPanel;
