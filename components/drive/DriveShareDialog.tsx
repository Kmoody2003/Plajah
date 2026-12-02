// Share a Drive file or folder: invite people by email, or make a link (with optional expiry,
// password and view-only). Lists who has it now, with copy and remove.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Link2, Loader2, Lock, Mail, Trash2, UserPlus, X } from 'lucide-react';
import { shareLinkUrl, type DriveApi, type DriveItem, type DriveShare } from '../../services/drive/client';
import { useOutsideClose } from './driveUi';

const EXPIRY = [
  { label: 'Never expires', days: 0 },
  { label: '1 day', days: 1 },
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
  { label: '1 year', days: 365 },
];

export default function DriveShareDialog({ api, org, item, onClose, onChanged }: {
  api: DriveApi; org?: string; item: DriveItem; onClose: () => void; onChanged?: () => void;
}) {
  const [shares, setShares] = useState<DriveShare[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [emails, setEmails] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');
  const [linkOpts, setLinkOpts] = useState(false);
  const [days, setDays] = useState(0);
  const [password, setPassword] = useState('');
  const [allowDownload, setAllowDownload] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  useOutsideClose(true, onClose);

  const load = useCallback(async () => {
    try { setShares(await api.shares!(org, item.id)); } catch (e: any) { setError(e?.message ?? 'Couldn’t load sharing.'); setShares([]); }
  }, [api, org, item.id]);
  useEffect(() => { void load(); }, [load]);

  const addDraft = (raw = draft) => {
    const parts = raw.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    if (parts.length) setEmails(prev => [...new Set([...prev, ...parts])]);
    setDraft('');
  };

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { await fn(); await load(); onChanged?.(); }
    catch (e: any) { setError(e?.message ?? 'Something went wrong.'); }
    finally { setBusy(false); }
  }

  const invite = () => {
    const list = [...emails, ...draft.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean)];
    if (!list.length) return;
    void run(async () => { await api.share!(org, item.id, { type: 'user', emails: list, message: message.trim() || undefined }); setEmails([]); setDraft(''); setMessage(''); });
  };

  const makeLink = () => void run(async () => {
    const made = await api.share!(org, item.id, {
      type: 'link', expiresAt: days ? Date.now() + days * 86_400_000 : null, password: password || undefined, allowDownload,
    });
    setPassword(''); setLinkOpts(false);
    if (made[0]) void copy(made[0].id);
  });

  async function copy(token: string) {
    const text = shareLinkUrl(token);
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      // Older webviews / no clipboard permission: copy through a hidden field.
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    if (ok) { setCopied(token); setTimeout(() => setCopied(c => (c === token ? null : c)), 2000); }
    else setError('Couldn’t copy. Select the link and copy it yourself.');
  }

  const people = (shares ?? []).filter(s => s.type === 'user');
  const links = (shares ?? []).filter(s => s.type === 'link');

  return (
    <div className="pd-modal-back" onClick={onClose}>
      <div className="pd-modal is-wide" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="pd-share-title">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="pd-share-title" className="truncate">Share “{item.name}”</h3>
            <p className="!mt-1 text-[13px]">{item.kind === 'folder' ? 'Everything in this folder is included.' : 'People can open, preview and download it.'} They can’t change or delete anything.</p>
          </div>
          <button className="pd-icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        {/* People */}
        <section className="pd-share-sec">
          <div className="pd-share-h"><UserPlus size={15} />Invite people</div>
          <div className="pd-chips-input" onClick={e => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
            {emails.map(e => (
              <span key={e} className="pd-chip-tag">{e}<button onClick={() => setEmails(emails.filter(x => x !== e))} aria-label={`Remove ${e}`}><X size={12} /></button></span>
            ))}
            <input autoFocus value={draft} placeholder={emails.length ? '' : 'Email addresses'} onChange={e => { const v = e.target.value; if (/[,;\s]$/.test(v)) addDraft(v); else setDraft(v); }}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (draft.trim()) addDraft(); else invite(); } if (e.key === 'Backspace' && !draft && emails.length) setEmails(emails.slice(0, -1)); }}
              onBlur={() => draft.trim() && addDraft()} onPaste={e => { e.preventDefault(); addDraft(e.clipboardData.getData('text')); }} />
          </div>
          {(emails.length > 0 || draft) && (
            <textarea className="pd-textarea mt-2" rows={2} maxLength={500} placeholder="Add a note (optional)" value={message} onChange={e => setMessage(e.target.value)} />
          )}
          <div className="flex justify-end mt-2">
            <button className="pd-btn is-primary" disabled={busy || (!emails.length && !draft.trim())} onClick={invite}>
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Mail size={15} />}Share and email
            </button>
          </div>
          {people.length > 0 && (
            <ul className="pd-share-list">
              {people.map(s => (
                <li key={s.id}>
                  <span className="pd-avatar">{(s.granteeEmail ?? '?')[0].toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px]">{s.granteeEmail}</span>
                    <span className="block text-[11.5px] text-white/45">Can view{s.allowDownload ? ' and download' : ''}{s.expiresAt ? ` · until ${new Date(s.expiresAt).toLocaleDateString()}` : ''}</span></span>
                  <button className="pd-icon-btn" title="Remove access" aria-label={`Remove ${s.granteeEmail}`} disabled={busy} onClick={() => void run(() => api.unshare!(org, s.id))}><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Links */}
        <section className="pd-share-sec">
          <div className="pd-share-h"><Link2 size={15} />Share with a link<span className="text-white/40 font-normal">— anyone who has it can open it, no account needed</span></div>
          {links.length > 0 && (
            <ul className="pd-share-list">
              {links.map(s => (
                <li key={s.id}>
                  <span className="pd-avatar is-link"><Link2 size={14} /></span>
                  <span className="min-w-0 flex-1">
                    <input readOnly className="pd-link-field" value={shareLinkUrl(s.id)} onFocus={e => e.currentTarget.select()} />
                    <span className="flex items-center gap-1 text-[11.5px] text-white/45 mt-0.5">
                      {s.hasPassword && <><Lock size={11} />Password ·</>}
                      {s.allowDownload ? ' View and download' : ' View only'}
                      {s.expiresAt ? ` · expires ${new Date(s.expiresAt).toLocaleDateString()}` : ' · no expiry'}
                    </span>
                  </span>
                  <button className="pd-btn is-small" onClick={() => void copy(s.id)}>{copied === s.id ? <Check size={14} /> : <Copy size={14} />}{copied === s.id ? 'Copied' : 'Copy'}</button>
                  <button className="pd-icon-btn" title="Turn this link off" aria-label="Turn this link off" disabled={busy} onClick={() => void run(() => api.unshare!(org, s.id))}><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          )}
          {linkOpts ? (
            <div className="pd-link-opts">
              <label><span>Expires</span>
                <select className="pd-select" value={days} onChange={e => setDays(Number(e.target.value))}>{EXPIRY.map(x => <option key={x.days} value={x.days}>{x.label}</option>)}</select>
              </label>
              <label><span>Password</span><input className="pd-field" type="password" autoComplete="new-password" placeholder="Optional" value={password} onChange={e => setPassword(e.target.value)} /></label>
              <label className="pd-check"><input type="checkbox" checked={allowDownload} onChange={e => setAllowDownload(e.target.checked)} />Allow downloads</label>
              <div className="flex justify-end gap-2">
                <button className="pd-btn" onClick={() => setLinkOpts(false)}>Cancel</button>
                <button className="pd-btn is-primary" disabled={busy || (!!password && password.length < 4)} onClick={makeLink}><Link2 size={15} />Create and copy link</button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2 mt-1">
              <button className="pd-btn" disabled={busy} onClick={makeLink}><Link2 size={15} />Create link</button>
              <button className="pd-btn is-ghost" onClick={() => setLinkOpts(true)}>Link settings…</button>
            </div>
          )}
        </section>

        {shares === null && <div className="flex justify-center py-2"><Loader2 size={18} className="animate-spin text-white/40" /></div>}
        {error && <div className="pd-meter-note is-blocked mt-3">{error}</div>}
      </div>
    </div>
  );
}
