// OrgHomeIcon — the church / org's own icon on a member's home screen (design: services/orgAppIcon.ts).
//  - <OrgInstallButton>: "Add to home screen" on the org page, routed per device.
//  - <OrgHomeIconSettings>: the admin picks the icon (their logo or an upload), the label and the colour.
import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, PlusSquare, Share, Smartphone, Upload, X } from 'lucide-react';
import type { Organization } from '../../types';
import { SHORT_NAME_MAX, DEFAULT_THEME, orgAppPath, shortNameFor } from '../../services/orgAppIcon';
import { currentInstallRoute, fetchLogo, installOrgIcon, renderOrgIcons, saveOrgAppIcon } from '../../services/orgAppIconBrowser';
import { updateOrganization } from '../../services/organizationService';

type Sheet = null | 'ios' | 'browser' | 'done' | { error: string };

export const OrgInstallButton: React.FC<{ org: Organization; className?: string }> = ({ org, className }) => {
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<Sheet>(null);
  const autoRan = useRef(false);

  const run = async () => {
    setBusy(true);
    const r = await installOrgIcon(org);
    setBusy(false);
    if (r.ok) { setSheet(r.route === 'browser-prompt' ? null : 'done'); return; }
    if (r.reason === 'needs-org-page') { window.location.assign(`${orgAppPath(org.id)}?install=1`); return; }
    if (r.reason === 'ios-instructions') { setSheet('ios'); return; }
    if (r.reason === 'browser-instructions') { setSheet('browser'); return; }
    if (r.reason === 'declined') return;
    setSheet({ error: r.message || 'Could not add the icon on this device.' });
  };

  // Arrived from the button on another address (?install=1): show the steps straight away.
  useEffect(() => {
    if (autoRan.current || typeof location === 'undefined') return;
    if (!new URLSearchParams(location.search).get('install')) return;
    autoRan.current = true;
    const route = currentInstallRoute();
    if (route === 'ios-share') setSheet('ios');
    else if (route === 'browser-menu') setSheet('browser');
  }, []);

  const label = shortNameFor(org);
  return (
    <>
      <button onClick={run} disabled={busy} className={className || 'ev-btn ev-btn-ghost'} title={`Put ${org.name} on your home screen`}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Smartphone size={14} />} Add to home screen
      </button>
      {sheet && (
        <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-black/60 p-4" onClick={() => setSheet(null)}>
          <div className="w-full max-w-sm rounded-3xl bg-[#111] border border-white/10 p-5 text-white" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-4">
              <img src={org.appIcon?.icon192 || org.logoUrl || '/plajah-app-icon-192.png'} alt="" className="w-12 h-12 rounded-2xl object-cover" />
              <div className="flex-1 min-w-0">
                <p className="font-black truncate">{label}</p>
                <p className="text-[11px] text-white/45">Opens {org.name} in Plajah</p>
              </div>
              <button onClick={() => setSheet(null)} className="text-white/40 hover:text-white" aria-label="Close"><X size={18} /></button>
            </div>
            {sheet === 'ios' && (
              <ol className="space-y-3 text-sm">
                <li className="flex gap-3"><span className="w-6 h-6 shrink-0 rounded-full bg-white/10 grid place-items-center text-xs font-black">1</span><span>Tap <Share size={14} className="inline -mt-1" /> <b>Share</b> at the bottom of Safari.</span></li>
                <li className="flex gap-3"><span className="w-6 h-6 shrink-0 rounded-full bg-white/10 grid place-items-center text-xs font-black">2</span><span>Choose <PlusSquare size={14} className="inline -mt-1" /> <b>Add to Home Screen</b>.</span></li>
                <li className="flex gap-3"><span className="w-6 h-6 shrink-0 rounded-full bg-white/10 grid place-items-center text-xs font-black">3</span><span>Tap <b>Add</b>. {label} appears with your other apps.</span></li>
              </ol>
            )}
            {sheet === 'browser' && (
              <p className="text-sm text-white/80">Open your browser's menu and choose <b>Install app</b> or <b>Add to Home screen</b>. {label} gets its own icon and window.</p>
            )}
            {sheet === 'done' && <p className="text-sm text-white/80 flex items-center gap-2"><Check size={16} className="text-green-400" /> {label} is on your home screen.</p>}
            {typeof sheet === 'object' && sheet && 'error' in sheet && <p className="text-sm text-red-300">{sheet.error}</p>}
          </div>
        </div>
      )}
    </>
  );
};

export const OrgHomeIconSettings: React.FC<{ org: Organization; onSaved: (o: Organization) => void; fieldClass: string }> = ({ org, onSaved, fieldClass }) => {
  const [shortName, setShortName] = useState(org.appIcon?.shortName || '');
  const [color, setColor] = useState(org.appIcon?.themeColor || DEFAULT_THEME);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  // Live preview of what the icon will look like with the chosen colour.
  useEffect(() => {
    let url: string | null = null; let off = false;
    (async () => {
      try {
        const src = file || (org.logoUrl ? await fetchLogo(org.logoUrl) : null);
        if (!src) { setPreview(org.appIcon?.icon192 || null); return; }
        const r = await renderOrgIcons(src, color);
        if (off) return;
        url = URL.createObjectURL(r.icon192); setPreview(url);
      } catch { if (!off) setPreview(org.appIcon?.icon192 || null); }
    })();
    return () => { off = true; if (url) URL.revokeObjectURL(url); };
  }, [file, color, org.logoUrl, org.appIcon?.icon192]);

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const src = file || (org.logoUrl ? await fetchLogo(org.logoUrl).catch(() => null) : null);
      if (!src) { setMsg('Upload a square logo image (PNG or JPG) for the icon.'); setBusy(false); return; }
      const appIcon = await saveOrgAppIcon(org.id, src, { shortName, themeColor: color });
      await updateOrganization(org.id, { appIcon });
      onSaved({ ...org, appIcon });
      setFile(null);
      setMsg('Saved. Members can now add your icon from your page.');
    } catch (e: any) { setMsg(e?.message || 'Could not save the icon.'); }
    setBusy(false);
  };

  return (
    <div className="mb-5">
      <p className="text-[9px] font-black uppercase tracking-widest text-white/40 mb-2 flex items-center gap-2"><Smartphone size={11} /> Home screen icon</p>
      <p className="text-[11px] text-white/50 mb-3">Members tap "Add to home screen" on your page and get your icon and name, opening straight to you in Plajah.</p>
      <div className="flex items-start gap-4">
        <div className="flex flex-col items-center gap-1 shrink-0">
          <div className="w-16 h-16 rounded-2xl overflow-hidden bg-white/5 border border-white/10 grid place-items-center">
            {preview ? <img src={preview} alt="" className="w-full h-full object-cover" /> : <Smartphone size={20} className="text-white/30" />}
          </div>
          <span className="text-[10px] text-white/60 max-w-[72px] truncate">{shortNameFor({ name: org.name, appIcon: { shortName } })}</span>
        </div>
        <div className="flex-1 min-w-0 space-y-2">
          <input value={shortName} maxLength={SHORT_NAME_MAX} onChange={e => setShortName(e.target.value)} placeholder={`Label under the icon (max ${SHORT_NAME_MAX})`} className={fieldClass} />
          <div className="flex gap-2 items-center">
            <label className="flex items-center gap-2 text-[11px] text-white/60">
              <input type="color" value={color} onChange={e => setColor(e.target.value)} className="w-9 h-9 rounded-lg bg-transparent border border-white/10" /> Background
            </label>
            <label className="ml-auto px-3 py-2 rounded-xl bg-white/10 text-white text-[10px] font-black uppercase tracking-widest hover:bg-white/20 cursor-pointer flex items-center gap-1.5">
              <Upload size={12} /> {file ? 'Change image' : org.logoUrl ? 'Use another image' : 'Upload image'}
              <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => setFile(e.target.files?.[0] || null)} />
            </label>
          </div>
          <button type="button" onClick={save} disabled={busy} className="w-full py-2.5 rounded-xl bg-white text-black text-[10px] font-black uppercase tracking-widest disabled:opacity-40 flex items-center justify-center gap-2">
            {busy ? <><Loader2 size={12} className="animate-spin" /> Saving…</> : 'Save home screen icon'}
          </button>
          {msg && <p className="text-[11px] text-white/60">{msg}</p>}
        </div>
      </div>
    </div>
  );
};
