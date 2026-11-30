// components/files/SendManager.tsx — manage every Send link in one place:
//   • Sending now: live progress (speed, time left, streams) with Stop; stopped/failed ones resume.
//   • Needs resume: sends whose upload was cut off (reload, crash, closed laptop, other computer).
//     B2 is asked what already arrived; pick the same files and only the rest goes up.
//   • Links: active and expired, with downloads, expiry, password, who it was emailed to,
//     copy / open / delete, and every file previewable (images, video + audio players, PDF,
//     Word, spreadsheets, text) or downloadable without touching the allowance.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy, Check, ExternalLink, Trash2, Lock, Mail, Download, Eye, RefreshCw, Square, Play, ChevronDown, ChevronRight,
  FileImage, FileVideo, FileAudio, FileText, FileSpreadsheet, File as FileIcon, Search, AlertTriangle, CloudUpload, X,
} from 'lucide-react';
import { formatBytes } from '../../services/drive/client';
import { formatRate, formatEta } from '../../services/drive/sendEngine';
import type { createTransfersApi, SendTransferSummary, SendAllowance, SendProgress } from '../../services/drive/transfersClient';
import { useActiveSends, startSend, dismissSend, type ActiveSend } from '../../services/drive/activeSends';
import { TransferPreviewModal, previewKind, canPreview, type PreviewFile } from './TransferFilePreview';

type Api = ReturnType<typeof createTransfersApi>;
type Filter = 'all' | 'resume' | 'active' | 'expired';

const shareUrl = (id: string) => `${typeof window !== 'undefined' ? window.location.origin : 'https://plajah.com'}/?view=transfer&id=${encodeURIComponent(id)}`;

function kindIcon(name: string, mime: string, size = 16) {
  switch (previewKind(name, mime)) {
    case 'image': return <FileImage size={size} className="text-sky-300" />;
    case 'video': return <FileVideo size={size} className="text-fuchsia-300" />;
    case 'audio': return <FileAudio size={size} className="text-emerald-300" />;
    case 'sheet': return <FileSpreadsheet size={size} className="text-green-300" />;
    case 'pdf': case 'docx': case 'text': return <FileText size={size} className="text-amber-300" />;
    default: return <FileIcon size={size} className="text-white/50" />;
  }
}

function timeLeft(ms: number): string {
  if (ms <= 0) return 'expired';
  const h = ms / 3600_000;
  if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))} min left`;
  if (h < 48) return `${Math.round(h)} h left`;
  return `${Math.round(h / 24)} days left`;
}

const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};

const Bar: React.FC<{ pct: number; tone?: string }> = ({ pct, tone = 'bg-amber-400' }) => (
  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
    <div className={`h-full ${tone} transition-all`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
  </div>
);

export const SendManager: React.FC<{ api: Api; onCount?: (n: number) => void }> = ({ api, onCount }) => {
  const [list, setList] = useState<SendTransferSummary[]>([]);
  const [allowance, setAllowance] = useState<SendAllowance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [progress, setProgress] = useState<Record<string, SendProgress | 'loading' | { error: string }>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ transferId: string; files: PreviewFile[]; startId: string } | null>(null);
  const active = useActiveSends();
  const pickRef = useRef<HTMLInputElement>(null);
  const resumeFor = useRef<SendTransferSummary | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await api.listMine();
      setList(res.transfers || []);
      setAllowance(res.allowance ?? null);
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'Couldn’t load your links.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { onCount?.(list.length); }, [list.length, onCount]);
  // A send that finishes (or stops) changes the list: refresh when an active row settles.
  const settled = active.filter(a => a.status !== 'sending').map(a => a.key).join(',');
  useEffect(() => { if (settled) refresh(); }, [settled, refresh]);

  const sendingIds = useMemo(() => new Set(active.filter(a => a.status === 'sending' && a.transferId).map(a => a.transferId!)), [active]);
  const now = Date.now();
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return list
      .filter(t => !sendingIds.has(t.id))
      .filter(t => !needle || (t.title || '').toLowerCase().includes(needle) || t.files.some(f => f.name.toLowerCase().includes(needle))
        || (t.emailedTo || []).some(e => e.includes(needle)))
      .map(t => ({ t, state: t.status === 'uploading' ? 'resume' as const : t.expiresAt <= now ? 'expired' as const : 'active' as const }))
      .filter(r => filter === 'all' || r.state === filter);
  }, [list, sendingIds, q, filter, now]);

  const counts = useMemo(() => {
    const c = { resume: 0, active: 0, expired: 0 };
    for (const t of list) {
      if (sendingIds.has(t.id)) continue;
      c[t.status === 'uploading' ? 'resume' : t.expiresAt <= now ? 'expired' : 'active']++;
    }
    return c;
  }, [list, sendingIds, now]);

  const copy = async (text: string, key: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /* old browsers: the link is still shown */ }
    setCopied(key);
    window.setTimeout(() => setCopied(c => (c === key ? null : c)), 1800);
  };

  const loadProgress = async (id: string) => {
    setProgress(p => ({ ...p, [id]: 'loading' }));
    try {
      const pr = await api.progress(id);
      setProgress(p => ({ ...p, [id]: pr }));
    } catch (e: any) {
      setProgress(p => ({ ...p, [id]: { error: e?.message || 'Couldn’t check this send.' } }));
    }
  };

  const toggle = (t: SendTransferSummary) => {
    const next = !open[t.id];
    setOpen(o => ({ ...o, [t.id]: next }));
    if (next && t.status === 'uploading' && !progress[t.id]) loadProgress(t.id);
  };

  const del = async (id: string) => {
    setConfirmDel(null);
    try {
      await api.revoke(id);
      setList(l => l.filter(x => x.id !== id));
    } catch (e: any) {
      setError(e?.message || 'Couldn’t delete this link.');
    }
  };

  const ownerDownload = async (transferId: string, f: PreviewFile) => {
    try {
      const { url } = await api.fileLink(transferId, f.fileId, 'download');
      window.location.href = url;
    } catch (e: any) {
      setError(e?.message || 'Couldn’t start the download.');
    }
  };

  const beginResume = (t: SendTransferSummary) => {
    resumeFor.current = t;
    if (pickRef.current) { pickRef.current.value = ''; pickRef.current.click(); }
  };

  const onPicked = (files: FileList | null) => {
    const t = resumeFor.current;
    if (!t || !files?.length) return;
    const picked = Array.from(files);
    const { done } = startSend(
      { title: t.title || t.files[0]?.name || 'Send', fileCount: t.files.length, totalBytes: t.totalBytes || t.files.reduce((s, f) => s + f.size, 0), transferId: t.id, resumed: true },
      cb => api.resume(t.id, picked, cb),
    );
    done.then(() => refresh(), (e: any) => { if (!/cancel/i.test(String(e?.message))) setError(e?.message || 'Resume failed.'); });
  };

  /** A stopped or failed upload from this tab: resume it from its transfer. */
  const resumeActive = (a: ActiveSend) => {
    const t = list.find(x => x.id === a.transferId);
    dismissSend(a.key);
    if (t) beginResume(t);
    else setError('This send is no longer on the server. Start a new one.');
  };

  return (
    <div className="space-y-3">
      <input ref={pickRef} type="file" multiple className="hidden" onChange={e => onPicked(e.target.files)} />

      {error && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-200 flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" /><span className="flex-1">{error}</span>
          <button onClick={() => setError(null)} aria-label="Dismiss" className="cursor-pointer"><X size={13} /></button>
        </div>
      )}

      {allowance && (
        <div className="p-3 rounded-2xl bg-white/[0.04] border border-white/10 space-y-1.5">
          <div className="flex justify-between text-[11px] text-white/60">
            <span>Downloads of your links this month</span>
            <span className="tabular-nums">
              {formatBytes(allowance.usedBytes)}{allowance.limitBytes === null ? ' · unlimited' : ` of ${formatBytes(allowance.limitBytes)}`}
            </span>
          </div>
          {allowance.limitBytes !== null && (
            <Bar pct={(allowance.usedBytes / allowance.limitBytes) * 100}
              tone={allowance.usedBytes >= allowance.limitBytes ? 'bg-red-400' : allowance.usedBytes >= allowance.limitBytes * 0.8 ? 'bg-amber-400' : 'bg-emerald-400'} />
          )}
          <div className="text-[10px] text-white/40">
            Resets {new Date(allowance.resetsAt).toLocaleDateString()}
            {allowance.emailsLimit !== null ? ` · ${allowance.emailsUsed} of ${allowance.emailsLimit} emails used` : ''}
            {allowance.overflowBytes
              ? allowance.usedBytes >= (allowance.limitBytes ?? 0)
                ? ` · ad-free downloads used: your links now show one ad, up to ${formatBytes(allowance.overflowBytes)} more`
                : ` · after that, ${formatBytes(allowance.overflowBytes)} more with one ad on the page`
              : allowance.adSupported ? ' · free links show one ad to recipients' : ''}
          </div>
        </div>
      )}

      {active.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-white/50">Sending now</h3>
          {active.map(a => {
            const st = a.stats;
            return (
              <div key={a.key} className="p-3 rounded-2xl bg-amber-500/[0.06] border border-amber-500/25 space-y-2">
                <div className="flex items-center gap-2">
                  <CloudUpload size={16} className="text-amber-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{a.title}</div>
                    <div className="text-[11px] text-white/55">
                      {a.fileCount} file{a.fileCount === 1 ? '' : 's'} · {formatBytes(a.totalBytes)}{a.resumed ? ' · resumed' : ''}
                    </div>
                  </div>
                  {a.status === 'sending' && (
                    <button onClick={a.stop} className="px-2.5 py-1 rounded-lg border border-white/15 hover:border-white/35 text-[11px] flex items-center gap-1 cursor-pointer">
                      <Square size={11} /> Stop
                    </button>
                  )}
                  {a.status === 'done' && a.shareUrl && (
                    <button onClick={() => copy(a.shareUrl!, a.key)} className="px-2.5 py-1 rounded-lg bg-emerald-500 text-black text-[11px] font-semibold flex items-center gap-1 cursor-pointer">
                      {copied === a.key ? <Check size={11} /> : <Copy size={11} />} Copy link
                    </button>
                  )}
                  {(a.status === 'failed' || a.status === 'stopped') && a.transferId && (
                    <button onClick={() => resumeActive(a)} className="px-2.5 py-1 rounded-lg bg-amber-500 text-black text-[11px] font-semibold flex items-center gap-1 cursor-pointer">
                      <Play size={11} /> Resume
                    </button>
                  )}
                  {a.status !== 'sending' && (
                    <button onClick={() => dismissSend(a.key)} aria-label="Hide" className="p-1 rounded hover:bg-white/10 cursor-pointer"><X size={13} /></button>
                  )}
                </div>
                <Bar pct={a.pct} tone={a.status === 'failed' ? 'bg-red-400' : a.status === 'done' ? 'bg-emerald-400' : 'bg-amber-400'} />
                <div className="flex justify-between text-[11px] text-white/55 tabular-nums gap-2">
                  {a.status === 'sending' && st ? (
                    <>
                      <span className="text-amber-300 font-semibold">{formatRate(st.bytesPerSec)}</span>
                      <span>{formatBytes(st.sentBytes)} of {formatBytes(st.totalBytes)} · {st.active} streams</span>
                      <span>{st.waitingForNetwork ? 'offline, waiting' : formatEta(st.etaSec)}</span>
                    </>
                  ) : (
                    <span className={a.status === 'failed' ? 'text-red-300' : ''}>{a.error || a.label}</span>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[160px] relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search names, files, emails…"
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-black/45 border border-white/12 text-xs text-white focus:outline-none focus:border-amber-400" />
        </div>
        {([['all', `All ${list.length}`], ['resume', `Needs resume ${counts.resume}`], ['active', `Active ${counts.active}`], ['expired', `Expired ${counts.expired}`]] as Array<[Filter, string]>).map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${filter === k ? 'bg-amber-500 text-black' : 'bg-white/[0.06] text-white/65 hover:text-white'} ${k === 'resume' && counts.resume ? 'ring-1 ring-amber-400/50' : ''}`}>
            {label}
          </button>
        ))}
        <button onClick={() => { setLoading(true); refresh(); }} aria-label="Refresh" className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"><RefreshCw size={13} /></button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-white/50">Loading your links…</div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-xs text-white/50">{list.length ? 'Nothing matches.' : 'No Send links yet.'}</div>
      ) : (
        <div className="space-y-2">
          {rows.map(({ t, state }) => {
            const isOpen = !!open[t.id];
            const pr = progress[t.id];
            const link = shareUrl(t.id);
            const files: PreviewFile[] = t.files.map(f => ({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime }));
            const size = t.totalBytes || t.files.reduce((s, f) => s + f.size, 0);
            return (
              <div key={t.id} className={`rounded-2xl border ${state === 'resume' ? 'border-amber-500/35 bg-amber-500/[0.05]' : state === 'expired' ? 'border-white/8 bg-white/[0.02] opacity-75' : 'border-white/10 bg-white/[0.04]'}`}>
                <div className="p-3 flex items-start gap-2">
                  <button onClick={() => toggle(t)} aria-label={isOpen ? 'Collapse' : 'Expand'} className="mt-0.5 p-0.5 rounded hover:bg-white/10 cursor-pointer">
                    {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </button>
                  <div className="min-w-0 flex-1 cursor-pointer" onClick={() => toggle(t)}>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm font-semibold truncate">{t.title || t.files[0]?.name || 'Untitled send'}</span>
                      {t.passwordProtected && <Lock size={12} className="text-amber-300 shrink-0" aria-label="Password protected" />}
                      {state === 'resume' && <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-200 text-[9px] font-bold uppercase tracking-wider shrink-0">Needs resume</span>}
                      {state === 'expired' && <span className="px-1.5 py-0.5 rounded-md bg-white/10 text-white/50 text-[9px] font-bold uppercase tracking-wider shrink-0">Expired</span>}
                    </div>
                    <div className="text-[11px] text-white/50 mt-0.5 flex flex-wrap gap-x-2">
                      <span>{t.files.length} file{t.files.length === 1 ? '' : 's'} · {formatBytes(size)}</span>
                      <span>sent {ago(t.createdAt)}</span>
                      {state === 'active' && <span>{timeLeft(t.expiresAt - now)}</span>}
                      {state !== 'resume' && <span>{t.downloadCount}{t.maxDownloads ? `/${t.maxDownloads}` : ''} download{t.downloadCount === 1 ? '' : 's'}{t.lastDownloadAt ? ` · last ${ago(t.lastDownloadAt)}` : ''}</span>}
                    </div>
                    {(t.emailedTo?.length || 0) > 0 && (
                      <div className="text-[11px] text-white/45 mt-0.5 flex items-center gap-1 min-w-0">
                        <Mail size={11} className="shrink-0" /><span className="truncate">{t.emailedTo!.join(', ')}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {state === 'resume' ? (
                      <button onClick={() => beginResume(t)} className="px-2.5 py-1.5 rounded-lg bg-amber-500 text-black text-[11px] font-semibold flex items-center gap-1 cursor-pointer hover:bg-amber-400">
                        <Play size={11} /> Resume
                      </button>
                    ) : state === 'active' ? (
                      <>
                        <button onClick={() => copy(link, t.id)} aria-label="Copy link" title="Copy link" className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                          {copied === t.id ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                        </button>
                        <a href={link} target="_blank" rel="noreferrer" aria-label="Open link" title="Open link" className="p-1.5 rounded-lg hover:bg-white/10"><ExternalLink size={14} /></a>
                      </>
                    ) : null}
                    {confirmDel === t.id ? (
                      <span className="flex items-center gap-1 text-[11px]">
                        <button onClick={() => del(t.id)} className="px-2 py-1 rounded-lg bg-red-500 text-white font-semibold cursor-pointer">{state === 'resume' ? 'Discard' : 'Delete'}</button>
                        <button onClick={() => setConfirmDel(null)} className="px-2 py-1 rounded-lg bg-white/10 cursor-pointer">Keep</button>
                      </span>
                    ) : (
                      <button onClick={() => setConfirmDel(t.id)} aria-label={state === 'resume' ? 'Discard send' : 'Delete link'} title={state === 'resume' ? 'Discard' : 'Delete link'}
                        className="p-1.5 rounded-lg hover:bg-red-500/20 text-white/60 hover:text-red-300 cursor-pointer"><Trash2 size={14} /></button>
                    )}
                  </div>
                </div>

                {confirmDel === t.id && (
                  <div className="px-3 pb-2 -mt-1 text-[11px] text-red-200/80">
                    {state === 'resume' ? 'Discarding deletes what already uploaded.' : 'Deleting removes the files; the link stops working for everyone.'}
                  </div>
                )}

                {isOpen && (
                  <div className="px-3 pb-3 space-y-2">
                    {state === 'resume' && (
                      <div className="p-2.5 rounded-xl bg-black/30 border border-white/10 text-[11px] text-white/65 space-y-1.5">
                        {pr === 'loading' || !pr ? 'Checking what already arrived…'
                          : 'error' in pr ? <span className="text-red-300">{pr.error}</span>
                          : (
                            <>
                              <div className="flex justify-between"><span>{formatBytes(pr.doneBytes)} of {formatBytes(pr.totalBytes || size)} already uploaded</span>
                                <span>{Math.round((pr.doneBytes / Math.max(1, pr.totalBytes || size)) * 100)}%</span></div>
                              <Bar pct={(pr.doneBytes / Math.max(1, pr.totalBytes || size)) * 100} />
                              <div>Press Resume and pick the same files (same names and sizes). Only what’s missing goes up.</div>
                            </>
                          )}
                      </div>
                    )}
                    {state === 'active' && (
                      <div className="flex items-center gap-2 p-2 rounded-xl bg-black/35 border border-white/10">
                        <span className="flex-1 font-mono text-[11px] text-white/70 truncate">{link}</span>
                      </div>
                    )}
                    {t.message && <p className="text-[11px] text-white/60 italic">“{t.message}”</p>}
                    <div className="space-y-1">
                      {t.files.map(f => {
                        const pf = pr && pr !== 'loading' && !('error' in pr) ? pr.files.find(x => x.fileId === f.fileId) : undefined;
                        const filePct = pf ? (pf.doneBytes / Math.max(1, pf.size)) * 100 : null;
                        const ready = state !== 'resume';
                        return (
                          <div key={f.fileId} className="flex items-center gap-2 p-2 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                            {kindIcon(f.name, f.mime)}
                            <div className="min-w-0 flex-1">
                              <div className="text-xs truncate">{f.name}</div>
                              <div className="text-[10px] text-white/45 tabular-nums">
                                {formatBytes(f.size)}{filePct !== null ? ` · ${filePct >= 100 ? 'uploaded' : `${Math.floor(filePct)}% uploaded`}` : ''}
                              </div>
                              {filePct !== null && filePct < 100 && <div className="mt-1"><Bar pct={filePct} /></div>}
                            </div>
                            {ready && state !== 'expired' && canPreview(f.name, f.mime) && (
                              <button onClick={() => setPreview({ transferId: t.id, files, startId: f.fileId })}
                                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] flex items-center gap-1 cursor-pointer">
                                {previewKind(f.name, f.mime) === 'video' || previewKind(f.name, f.mime) === 'audio' ? <Play size={11} /> : <Eye size={11} />}
                                {previewKind(f.name, f.mime) === 'video' || previewKind(f.name, f.mime) === 'audio' ? 'Play' : 'Preview'}
                              </button>
                            )}
                            {ready && state !== 'expired' && (
                              <button onClick={() => ownerDownload(t.id, f)} aria-label={`Download ${f.name}`} title="Download"
                                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"><Download size={13} /></button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {preview && (
        <TransferPreviewModal
          files={preview.files.filter(f => canPreview(f.name, f.mime))}
          startId={preview.startId}
          getUrl={async f => (await api.fileLink(preview.transferId, f.fileId, 'inline')).url}
          onDownload={f => ownerDownload(preview.transferId, f)}
          onClose={() => setPreview(null)}
          note="your copy, not counted"
        />
      )}
    </div>
  );
};

export default SendManager;
