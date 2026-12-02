// The right-hand panel for one Drive item: what it is, where it lives, who has it, and its asset
// record — review status, tags, notes, brand kit, rights and credits — in the same vocabulary as
// Content HQ, so a file in Drive is a managed asset without moving anywhere.
import React, { useEffect, useState } from 'react';
import { Award, Download, Eye, Link2, Share2, Star, Tag, X } from 'lucide-react';
import {
  ASSET_STATUSES, ASSET_STATUS_LABEL, formatBytes, type AssetRights, type AssetStatus, type DriveItem, type DriveItemPatch,
} from '../../services/drive/client';
import { Thumb, fullDate, iconFor, isImage, typeLabel } from './driveUi';

export default function DriveDetailsPanel({ item, readOnly, getUrl, onPatch, onClose, onShare, onPreview, onDownload, onStar, allTags = [] }: {
  item: DriveItem;
  readOnly?: boolean;
  getUrl?: (it: DriveItem) => Promise<string>;
  onPatch: (patch: DriveItemPatch) => Promise<void>;
  onClose: () => void;
  onShare?: () => void;
  onPreview?: () => void;
  onDownload?: () => void;
  onStar?: () => void;
  allTags?: string[];
}) {
  const Icon = iconFor(item);
  const [desc, setDesc] = useState(item.description ?? '');
  const [tagDraft, setTagDraft] = useState('');
  const [rights, setRights] = useState<AssetRights>(item.rights ?? {});
  useEffect(() => { setDesc(item.description ?? ''); setRights(item.rights ?? {}); setTagDraft(''); }, [item.id, item.description, item.rights]);

  const tags = item.tags ?? [];
  const addTag = (raw: string) => {
    const t = raw.trim().replace(/\s+/g, ' ');
    setTagDraft('');
    if (t && !tags.some(x => x.toLowerCase() === t.toLowerCase())) void onPatch({ tags: [...tags, t] });
  };
  const suggestions = tagDraft ? allTags.filter(t => t.toLowerCase().startsWith(tagDraft.toLowerCase()) && !tags.includes(t)).slice(0, 6) : [];
  const saveRights = (next: AssetRights) => {
    const same = JSON.stringify(next) === JSON.stringify(item.rights ?? {});
    if (!same) void onPatch({ rights: Object.values(next).some(v => v !== undefined && v !== '') ? next : null });
  };
  const rightsField = (k: 'owner' | 'license' | 'territory', label: string, ph: string) => (
    <label className="pd-field-row"><span>{label}</span>
      <input className="pd-field" disabled={readOnly} value={rights[k] ?? ''} placeholder={ph} maxLength={200}
        onChange={e => setRights({ ...rights, [k]: e.target.value })} onBlur={() => saveRights(rights)} /></label>
  );
  const expiresSoon = rights.expiresAt && rights.expiresAt < Date.now() + 30 * 86_400_000;

  return (
    <aside className="pd-details" aria-label={`Details for ${item.name}`}>
      <div className="pd-details-head">
        <span className="text-[12px] uppercase tracking-wider text-white/45 font-semibold">Details</span>
        <button className="pd-icon-btn" onClick={onClose} aria-label="Close details"><X size={17} /></button>
      </div>
      <div className="pd-details-body">
        <Thumb item={item} getUrl={isImage(item) ? getUrl : undefined} className="pd-details-art"
          fallback={<Icon size={46} strokeWidth={1.3} className={item.kind === 'folder' ? 'text-[#D0BCFF]' : 'text-white/45'} />} />
        <div className="flex items-start gap-2">
          <h4 className="pd-details-name flex-1">{item.name}</h4>
          {onStar && <button className={`pd-icon-btn ${item.starred ? 'is-starred' : ''}`} onClick={onStar} aria-label={item.starred ? 'Unstar' : 'Star'} title={item.starred ? 'Unstar' : 'Star'}><Star size={17} fill={item.starred ? 'currentColor' : 'none'} /></button>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {item.kind === 'file' && onPreview && <button className="pd-btn is-small" onClick={onPreview}><Eye size={14} />Preview</button>}
          {item.kind === 'file' && onDownload && <button className="pd-btn is-small" onClick={onDownload}><Download size={14} />Download</button>}
          {onShare && <button className="pd-btn is-small" onClick={onShare}><Share2 size={14} />Share</button>}
        </div>

        <dl className="pd-facts">
          <dt>Type</dt><dd>{typeLabel(item)}</dd>
          {item.kind === 'file' && <><dt>Size</dt><dd>{formatBytes(item.size)}</dd></>}
          {item.where !== undefined && <><dt>Location</dt><dd>{item.where || 'Top level'}</dd></>}
          <dt>Modified</dt><dd>{fullDate(item.updatedAt)}</dd>
          <dt>Added</dt><dd>{fullDate(item.createdAt)}</dd>
          {!readOnly && <><dt>Sharing</dt><dd>{item.shared ? <button className="pd-link inline-flex items-center gap-1" onClick={onShare}><Link2 size={12} />{item.shared} {item.shared === 1 ? 'share' : 'shares'}</button> : 'Only you'}</dd></>}
        </dl>

        {item.kind === 'file' && (
          <section className="pd-asset">
            <div className="pd-asset-h"><Award size={14} />Asset</div>

            <label className="pd-field-row"><span>Status</span>
              <select className="pd-select" disabled={readOnly} value={item.status ?? ''} onChange={e => void onPatch({ status: (e.target.value || null) as AssetStatus | null })}>
                <option value="">No status</option>
                {ASSET_STATUSES.map(s => <option key={s} value={s}>{ASSET_STATUS_LABEL[s]}</option>)}
              </select>
            </label>

            <div className="pd-field-row is-top"><span>Tags</span>
              <div className="min-w-0 flex-1">
                <div className="pd-chips-input is-compact">
                  {tags.map(t => (
                    <span key={t} className="pd-chip-tag"><Tag size={11} />{t}{!readOnly && <button onClick={() => void onPatch({ tags: tags.filter(x => x !== t) })} aria-label={`Remove tag ${t}`}><X size={11} /></button>}</span>
                  ))}
                  {!readOnly && <input value={tagDraft} placeholder={tags.length ? 'Add' : 'Add tags'} maxLength={40} onChange={e => { const v = e.target.value; if (v.endsWith(',')) addTag(v.slice(0, -1)); else setTagDraft(v); }}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addTag(tagDraft); } if (e.key === 'Backspace' && !tagDraft && tags.length) void onPatch({ tags: tags.slice(0, -1) }); }}
                    onBlur={() => tagDraft.trim() && addTag(tagDraft)} />}
                </div>
                {suggestions.length > 0 && <div className="flex flex-wrap gap-1 mt-1.5">{suggestions.map(s => <button key={s} className="pd-chip-sugg" onMouseDown={e => { e.preventDefault(); addTag(s); }}>{s}</button>)}</div>}
              </div>
            </div>

            <label className="pd-field-row is-top"><span>Notes</span>
              <textarea className="pd-textarea" rows={3} disabled={readOnly} maxLength={4000} placeholder="What it is, where it’s used…" value={desc}
                onChange={e => setDesc(e.target.value)} onBlur={() => desc !== (item.description ?? '') && void onPatch({ description: desc })} /></label>

            <label className="pd-check is-row"><input type="checkbox" disabled={readOnly} checked={!!item.brandKit} onChange={e => void onPatch({ brandKit: e.target.checked })} />In the brand kit</label>

            <div className="pd-asset-h mt-2">Rights & credits</div>
            {rightsField('owner', 'Owner', 'Who holds the rights')}
            {rightsField('license', 'License', 'e.g. All rights reserved, CC BY')}
            {rightsField('territory', 'Territory', 'e.g. Worldwide')}
            <label className="pd-field-row"><span>Expires</span>
              <input className="pd-field" type="date" disabled={readOnly} value={rights.expiresAt ? new Date(rights.expiresAt).toISOString().slice(0, 10) : ''}
                onChange={e => { const v = e.target.value ? Date.parse(`${e.target.value}T12:00:00Z`) : undefined; const next = { ...rights, expiresAt: v }; setRights(next); saveRights(next); }} /></label>
            {expiresSoon && <div className="pd-meter-note is-warn">{rights.expiresAt! < Date.now() ? 'These rights have expired.' : 'These rights expire within 30 days.'}</div>}
            <label className="pd-field-row is-top"><span>Credits</span>
              <textarea className="pd-textarea" rows={2} disabled={readOnly} maxLength={1000} placeholder="Photographer, designer, performers…" value={rights.credits ?? ''}
                onChange={e => setRights({ ...rights, credits: e.target.value })} onBlur={() => saveRights(rights)} /></label>
          </section>
        )}
      </div>
    </aside>
  );
}
