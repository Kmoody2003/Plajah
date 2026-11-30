// Public page for a Plajah Drive share link (/d/:token). No account needed: a password prompt when
// the link has one, then the shared file or folder — browse folders, preview, download.
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ChevronRight, Download, Eye, HardDrive, Loader2, Lock } from 'lucide-react';
import { formatBytes, type DriveItem, type SharedListing } from '../../services/drive/client';
import { TransferPreviewModal, canPreview, type PreviewFile } from '../files/TransferFilePreview';
import { Thumb, iconFor, isImage, when } from './driveUi';

async function call<T>(path: string, password?: string): Promise<T> {
  const r = await fetch(`/api/drive/public/${path}`, { headers: password ? { 'x-share-password': password } : {} });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error ?? `HTTP ${r.status}`), { code: j.code, status: r.status });
  return j as T;
}

export default function DriveSharePage({ token }: { token: string }) {
  const [password, setPassword] = useState<string | undefined>(() => { try { return sessionStorage.getItem(`pd-share:${token}`) ?? undefined; } catch { return undefined; } });
  const [pwDraft, setPwDraft] = useState('');
  const [needPw, setNeedPw] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [parent, setParent] = useState<string | null>(null);
  const [data, setData] = useState<SharedListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const d = await call<SharedListing>(`${encodeURIComponent(token)}${parent ? `?parent=${encodeURIComponent(parent)}` : ''}`, password);
      setData(d); setNeedPw(false);
      if (password) try { sessionStorage.setItem(`pd-share:${token}`, password); } catch { /* private mode */ }
    } catch (e: any) {
      if (e.code === 'password_required' || e.code === 'bad_password') { setNeedPw(true); if (e.code === 'bad_password') setPwError(e.message); setPassword(undefined); }
      else setError(e.message);
    } finally { setLoading(false); }
  }, [token, parent, password]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3200); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { document.title = data ? `${data.root.name} · Plajah Drive` : 'Plajah Drive'; }, [data]);

  const linkFor = (it: DriveItem, inline: boolean) => call<{ url: string }>(`${encodeURIComponent(token)}/files/${it.id}/download${inline ? '?inline=1' : ''}`, password).then(r => r.url);
  const thumb = useCallback((it: DriveItem) => linkFor(it, true), [token, password]); // eslint-disable-line react-hooks/exhaustive-deps
  async function download(it: DriveItem) {
    try { const url = await linkFor(it, false); const a = document.createElement('a'); a.href = url; a.rel = 'noopener'; a.download = it.name; document.body.appendChild(a); a.click(); a.remove(); }
    catch (e: any) { setToast(e.message); }
  }
  const open = (it: DriveItem) => (it.kind === 'folder' ? setParent(it.id) : canPreview(it.name, it.mime ?? '') ? setPreview(it.id) : void download(it));

  const files = data?.items.filter(i => i.kind === 'file') ?? [];
  const previewFiles: PreviewFile[] = files.map(i => ({ fileId: i.id, name: i.name, size: i.size, mime: i.mime ?? '' }));
  const canDownload = data?.share.allowDownload !== false;

  return (
    <div style={{ minHeight: '100vh', background: 'radial-gradient(900px 420px at 15% -10%, rgba(107,0,153,.22), transparent 60%), #020202', color: '#ECEAF0', fontFamily: 'Inter,system-ui,sans-serif' }}>
      <style>{CSS}</style>
      <header className="ps-top">
        <a href="/" className="ps-brand"><span style={{ width: 30, height: 30, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg,#6B0099,#D40055)', boxShadow: '0 6px 22px rgba(212,0,85,.34)' }}><HardDrive size={16} /></span><span>Plajah Drive</span></a>
        <a href="/" className="ps-cta">Get Plajah</a>
      </header>
      <main className="ps-main">
        {needPw ? (
          <form className="ps-card ps-center" onSubmit={e => { e.preventDefault(); setPwError(null); setPassword(pwDraft); }}>
            <Lock size={34} className="text-[#D0BCFF]" />
            <h1>This link is password-protected</h1>
            <p>Ask the person who shared it for the password.</p>
            <input className="ps-input" type="password" autoFocus autoComplete="off" placeholder="Password" value={pwDraft} onChange={e => setPwDraft(e.target.value)} />
            {pwError && <div className="ps-err">{pwError}</div>}
            <button className="ps-btn is-primary" disabled={!pwDraft}>Open</button>
          </form>
        ) : error ? (
          <div className="ps-card ps-center"><AlertTriangle size={34} className="text-amber-300" /><h1>Can’t open this link</h1><p>{error}</p></div>
        ) : !data ? (
          <div className="ps-center" style={{ padding: 80 }}><Loader2 size={28} className="animate-spin text-white/50" /></div>
        ) : data.root.kind === 'file' ? (
          <div className="ps-card ps-file">
            <Thumb item={data.root} getUrl={isImage(data.root) ? thumb : undefined} className="ps-file-art"
              fallback={React.createElement(iconFor(data.root), { size: 54, strokeWidth: 1.3, className: 'text-white/45' })} />
            <h1 className="break-words">{data.root.name}</h1>
            <p>{formatBytes(data.root.size)}{data.share.expiresAt ? ` · link expires ${new Date(data.share.expiresAt).toLocaleDateString()}` : ''}</p>
            <div className="flex gap-2 justify-center mt-4">
              {canPreview(data.root.name, data.root.mime ?? '') && <button className="ps-btn" onClick={() => setPreview(data.root.id)}><Eye size={16} />Preview</button>}
              {canDownload && <button className="ps-btn is-primary" onClick={() => void download(data.root)}><Download size={16} />Download</button>}
            </div>
            {!canDownload && <p className="text-[12.5px] mt-3">The owner allows viewing only.</p>}
          </div>
        ) : (
          <div className="ps-card">
            <nav className="ps-crumbs">
              {(data.path.length ? data.path : [{ id: data.root.id, name: data.root.name }]).map((c, i, arr) => (
                <React.Fragment key={c.id}>
                  {i > 0 && <ChevronRight size={15} className="text-white/30 shrink-0" />}
                  <button disabled={i === arr.length - 1} className={i === arr.length - 1 ? 'is-here' : ''} onClick={() => setParent(i === 0 ? null : c.id)}>{c.name}</button>
                </React.Fragment>
              ))}
              {loading && <Loader2 size={15} className="animate-spin text-white/40 ml-2" />}
            </nav>
            <p className="ps-sub">{data.share.expiresAt ? `Link expires ${new Date(data.share.expiresAt).toLocaleDateString()}` : 'Shared folder'}{canDownload ? '' : ' · view only'}</p>
            {data.items.length ? (
              <ul className="ps-list">
                {data.items.map(it => (
                  <li key={it.id} onClick={() => open(it)}>
                    <Thumb item={it} getUrl={isImage(it) ? thumb : undefined} className="ps-mini"
                      fallback={React.createElement(iconFor(it), { size: 18, className: it.kind === 'folder' ? 'text-[#D0BCFF]' : 'text-white/55' })} />
                    <span className="flex-1 min-w-0 truncate">{it.name}</span>
                    <span className="ps-meta">{it.kind === 'file' ? formatBytes(it.size) : ''}</span>
                    <span className="ps-meta ps-hide-sm">{when(it.updatedAt)}</span>
                    {it.kind === 'file' && canDownload
                      ? <button className="ps-icon" aria-label={`Download ${it.name}`} onClick={e => { e.stopPropagation(); void download(it); }}><Download size={16} /></button>
                      : <span className="ps-icon" />}
                  </li>
                ))}
              </ul>
            ) : <p className="ps-center" style={{ padding: 40 }}>This folder is empty.</p>}
          </div>
        )}
      </main>
      {preview && data && (
        <TransferPreviewModal files={data.root.kind === 'file' ? [{ fileId: data.root.id, name: data.root.name, size: data.root.size, mime: data.root.mime ?? '' }] : previewFiles}
          startId={preview} onClose={() => setPreview(null)}
          getUrl={f => linkFor({ id: f.fileId } as DriveItem, true)}
          onDownload={canDownload ? f => void download({ id: f.fileId, name: f.name } as DriveItem) : undefined} />
      )}
      {toast && <div className="ps-toast">{toast}</div>}
    </div>
  );
}

const CSS = `
.ps-top{display:flex;align-items:center;justify-content:space-between;padding:16px 24px;border-bottom:1px solid rgba(255,255,255,.09);background:rgba(255,255,255,.025);backdrop-filter:blur(18px) saturate(180%)}
.ps-brand{display:flex;align-items:center;gap:10px;font-family:Outfit,system-ui,sans-serif;font-weight:800;font-size:19px;letter-spacing:-.02em;color:#fff}
.ps-cta{font-family:Outfit,system-ui,sans-serif;font-size:13.5px;font-weight:700;color:#D0BCFF}
.ps-main{max-width:920px;margin:0 auto;padding:28px 16px 80px}
.ps-card{border-radius:24px;background:rgba(255,255,255,.04);backdrop-filter:blur(18px) saturate(180%);border:1px solid rgba(255,255,255,.09);padding:24px}
.ps-center{display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px}
.ps-card h1{font-family:Outfit,system-ui,sans-serif;font-size:24px;font-weight:800;letter-spacing:-.02em;color:#fff}
.ps-card p{font-size:14px;color:rgba(255,255,255,.55);line-height:1.5}
.ps-card.ps-center{max-width:420px;margin:40px auto;padding:34px 26px}
.ps-file{max-width:560px;margin:10px auto;text-align:center}
.ps-file-art{aspect-ratio:16/10;border-radius:20px;background:rgba(0,0,0,.3);display:grid;place-items:center;overflow:hidden;margin-bottom:16px}
.ps-file-art img{width:100%;height:100%;object-fit:contain}
.ps-input{width:100%;height:42px;border-radius:16px;background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.12);padding:0 12px;color:#fff;outline:none;font-size:14px;margin-top:6px}
.ps-input:focus{border-color:#FF8C00}
.ps-err{font-size:13px;color:#FCA5A5}
.ps-btn{display:inline-flex;align-items:center;gap:7px;height:42px;padding:0 18px;border-radius:9999px;font-family:Outfit,system-ui,sans-serif;font-size:14px;font-weight:700;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.1);color:#fff}
.ps-btn:hover:not(:disabled){background:rgba(255,255,255,.13)}
.ps-btn:disabled{opacity:.45}
.ps-btn.is-primary{background:linear-gradient(135deg,#6B0099 0%,#D40055 100%);border-color:transparent;color:#fff;box-shadow:0 6px 22px rgba(212,0,85,.34)}.ps-btn.is-primary:hover:not(:disabled){filter:brightness(1.08)}
.ps-crumbs{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.ps-crumbs button{font-family:Outfit,system-ui,sans-serif;font-weight:600;font-size:15px;padding:4px 9px;border-radius:9999px;color:rgba(255,255,255,.6)}
.ps-crumbs button:hover:not(:disabled){background:rgba(255,255,255,.06);color:#fff}
.ps-crumbs button.is-here{color:#fff;font-weight:800;font-size:22px;letter-spacing:-.02em}
.ps-sub{font-size:12.5px!important;padding:2px 7px 12px}
.ps-list{display:flex;flex-direction:column;border-top:1px solid rgba(255,255,255,.06)}
.ps-list li{display:flex;align-items:center;gap:12px;min-height:52px;padding:0 10px;border-radius:16px;font-size:14px;cursor:pointer}
.ps-list li:hover{background:rgba(255,255,255,.04)}
.ps-mini{width:32px;height:32px;border-radius:10px;background:rgba(255,255,255,.04);display:grid;place-items:center;overflow:hidden;flex-shrink:0}
.ps-mini img{width:100%;height:100%;object-fit:cover}
.ps-meta{font-size:12.5px;color:rgba(255,255,255,.45);width:80px;text-align:right;flex-shrink:0}
.ps-icon{width:34px;height:34px;display:grid;place-items:center;border-radius:9999px;color:rgba(255,255,255,.65);flex-shrink:0}
button.ps-icon:hover{background:rgba(255,255,255,.08);color:#fff}
.ps-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:200;padding:11px 18px;border-radius:9999px;background:rgba(14,10,18,.88);backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.15);color:#fff;font-family:Outfit,system-ui,sans-serif;font-size:13.5px;font-weight:600}
@media (max-width:600px){.ps-hide-sm{display:none}.ps-meta{width:64px}}
`;
