// The panel for changing an outlet's website. The page beside it is the preview: every change shows at once, nothing is saved until Save.
import React, { useRef, useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { Button, IconButton, Input, Textarea } from '../ui';
import type { Article } from '../../types';
import type { Periodical } from '../../services/publication/types';
import { LOOKS, lookFor, publishedAt, siteColors, type OutletLook, type OutletSite } from '../../services/journalist/outletSite';
import './outletDesigner.css';

const SWATCHES = ['#A3161D', '#C2410C', '#F2B705', '#0A7A5A', '#0E7490', '#3B2BFF', '#6B0099', '#D946A6', '#111111'];
interface Props { pub: Periodical; articles: Article[]; dirty: boolean; onChange: (site: OutletSite) => void; onSave: () => Promise<void>; onClose: () => void; onLogo: (f: File) => Promise<string> }
export const OutletDesigner: React.FC<Props> = ({ pub, articles, dirty, onChange, onSave, onClose, onLogo }) => {
  const [busy, setBusy] = useState(''), [err, setErr] = useState(''), file = useRef<HTMLInputElement>(null);
  const site = pub.site ?? {}, look = lookFor(pub), c = siteColors(pub), set = (p: Partial<OutletSite>) => onChange({ ...site, ...p });
  const run = async (what: string, f: () => Promise<void>) => { setErr(''); setBusy(what); try { await f(); } catch (e: any) { setErr(e?.message || 'That did not work. Try again.'); } setBusy(''); };
  return (
    <aside className="od" aria-label="Design the website">
      <header><h2>Design the website</h2><IconButton variant="ghost" aria-label="Close" onClick={onClose}><X /></IconButton></header>
      <div className="od-body">
        <fieldset><legend>Layout</legend><div className="od-looks">{(Object.keys(LOOKS) as OutletLook[]).map(id => <button key={id} type="button" aria-pressed={look === id} onClick={() => set({ look: id })}><i data-look={id} aria-hidden><b /><b /><b /><b /></i><span><strong>{LOOKS[id].name}</strong>{LOOKS[id].line}</span></button>)}</div></fieldset>
        <fieldset><legend>Colour</legend><div className="od-colors">{SWATCHES.map(s => <button key={s} type="button" aria-label={s} aria-pressed={c.accent.toLowerCase() === s.toLowerCase()} style={{ background: s }} onClick={() => set({ accent: s })} />)}<label title="Any colour"><input type="color" aria-label="Any colour" value={c.accent} onChange={e => set({ accent: e.target.value })} /></label></div>
          {c.accentText !== c.accent.toLowerCase() && c.accentText !== c.accent && <p>Small text uses a stronger shade of this colour, so people can read it.</p>}</fieldset>
        <fieldset><legend>Logo</legend><input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run('logo', async () => set({ logoUrl: await onLogo(f) })); }} />
          <div className="od-row"><Button icon={<ImagePlus />} loading={busy === 'logo'} onClick={() => file.current?.click()}>{site.logoUrl ? 'Change logo' : 'Add a logo'}</Button>{site.logoUrl && <Button variant="ghost" onClick={() => set({ logoUrl: '' })}>Use the name instead</Button>}</div></fieldset>
        <label className="od-field">Lead story<select className="pj-input" value={site.leadId ?? ''} onChange={e => set({ leadId: e.target.value })}><option value="">The newest one with a picture</option>{[...articles].sort((a, b) => publishedAt(b) - publishedAt(a)).slice(0, 60).map(a => <option key={a.id} value={a.id}>{a.title}</option>)}</select></label>
        <Input label="Announcement across the top" maxLength={140} placeholder="Send tips to the city desk" value={site.notice ?? ''} onChange={e => set({ notice: e.target.value })} />
        <Textarea label="About" rows={5} maxLength={3000} placeholder="What you cover, who you are and how you are paid for." value={site.about ?? ''} onChange={e => set({ about: e.target.value })} />
      </div>
      <footer>{err && <p role="alert">{err}</p>}<Button variant="primary" fullWidth disabled={!dirty} loading={busy === 'save'} onClick={() => void run('save', onSave)}>{dirty ? 'Save and publish' : 'Saved'}</Button></footer>
    </aside>
  );
};
export default OutletDesigner;
