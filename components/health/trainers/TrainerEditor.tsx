// "My trainer profile": write it, pass the identity check, publish it.
import React, { useCallback, useEffect, useState } from 'react';
import { Check, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import type { MyTrainer, TrainerApi } from '../../../services/trainers/client';
import {
  FAITH_TRACKS, LIMITS, SPECIALTIES, TERMS_VERSION, TRAINER_TERMS, emptyDraft, parseDraft, type TrainerDraft,
} from '../../../services/trainers/profile';
import { card, chip, ghost, muted, primary } from '../hub/ui';

const field = 'w-full min-h-[44px] rounded-2xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white placeholder:text-[#8E8C9E] focus:outline-none focus:border-[#D40055]';
const label = 'block space-y-1.5 text-xs font-semibold text-[#DAD8E6]';
const section = `${card} p-5 space-y-4`;

const CHECK_TEXT: Record<MyTrainer['profile']['identity']['status'], string> = {
  none: 'Stripe checks a photo ID and a selfie. You must pass before your profile can be listed.',
  started: 'Your check is not finished.',
  processing: 'Stripe is looking at your documents. This usually takes a few minutes.',
  verified: 'Your identity is checked.',
  failed: 'The check did not pass. You can try again.',
  age_unconfirmed: 'Your ID passed, but your age could not be confirmed yet.',
  underage: 'Trainers must be 18 or older.',
};

export const TrainerEditor: React.FC<{ api: TrainerApi }> = ({ api }) => {
  const [data, setData] = useState<MyTrainer | null>(null);
  const [draft, setDraft] = useState<TrainerDraft>(emptyDraft);
  const [languages, setLanguages] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null);
  const [checkUrl, setCheckUrl] = useState<string | null>(null);

  const take = useCallback((next: MyTrainer, keepForm = false) => {
    setData(next);
    setAgree(next.profile.termsVersion === TERMS_VERSION);
    if (!keepForm) {
      setDraft({ ...parseDraft(next.profile), certificates: next.profile.certificates });
      setLanguages(next.profile.languages.join(', '));
    }
  }, []);

  const fail = (e: unknown) => setNote({ bad: true, text: e instanceof Error ? e.message : 'Something went wrong. Try again.' });
  useEffect(() => { api.mine().then(d => take(d)).catch(fail); }, [api, take]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setNote(null);
    try { await work(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const body = () => ({ ...draft, languages: languages.split(',').map(s => s.trim()).filter(Boolean) });

  const save = (publish?: boolean) => run(async () => {
    const next = await api.save({ draft: body(), agree, publish });
    take(next);
    if (publish && !next.profile.published) setNote({ bad: true, text: 'Saved, but not listed yet. See what is left below.' });
    else setNote({ text: next.profile.published ? 'Saved. Your profile is listed.' : 'Saved. Only you can see it.' });
  });

  const startCheck = () => run(async () => {
    // Keep what is on screen before leaving for Stripe.
    take(await api.save({ draft: body(), agree }));
    const { url } = await api.startCheck();
    setCheckUrl(url);
    setData(d => d && { ...d, profile: { ...d.profile, published: false, identity: { status: 'started' } } });
  });

  if (!data) return <p role="status" className={`text-sm ${note?.bad ? 'text-red-300' : muted}`}>{note?.text ?? 'Loading your profile…'}</p>;

  const { profile, missing } = data;
  const status = profile.identity.status;
  const set = <K extends keyof TrainerDraft>(key: K, value: TrainerDraft[K]) => setDraft(d => ({ ...d, [key]: value }));
  const toggle = <T extends string>(list: T[], item: T, max = 99) =>
    list.includes(item) ? list.filter(i => i !== item) : list.length < max ? [...list, item] : list;
  const cert = (i: number, key: 'issuer' | 'title' | 'number', value: string) =>
    set('certificates', draft.certificates.map((c, j) => (j === i ? { ...c, [key]: value } : c)));

  return (
    <div className="space-y-5">
      <p className={`text-sm ${muted}`}>
        {profile.published ? 'Your profile is listed in the trainer directory.' : 'Your profile is private until you publish it.'}
      </p>

      <section className={section}>
        <h3 className="text-lg font-semibold text-white">About you</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>Name shown to clients
            <input className={field} value={draft.displayName} maxLength={LIMITS.name} onChange={e => set('displayName', e.target.value)} />
          </label>
          <label className={label}>Headline
            <input className={field} value={draft.headline} maxLength={LIMITS.headline} placeholder="Strength for beginners" onChange={e => set('headline', e.target.value)} />
          </label>
        </div>
        <label className={label}>About your training
          <textarea className={`${field} min-h-[120px]`} value={draft.bio} maxLength={LIMITS.bio} onChange={e => set('bio', e.target.value)} />
        </label>
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-[#DAD8E6]">Specialties (up to {LIMITS.specialties})</legend>
          <div className="flex flex-wrap gap-2">
            {SPECIALTIES.map(s => (
              <button key={s} type="button" aria-pressed={draft.specialties.includes(s)} className={chip(draft.specialties.includes(s))}
                onClick={() => set('specialties', toggle(draft.specialties, s, LIMITS.specialties))}>{s}</button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>Languages, separated by commas
            <input className={field} value={languages} onChange={e => setLanguages(e.target.value)} />
          </label>
          <label className={label}>City (needed for in person)
            <input className={field} value={draft.city} maxLength={LIMITS.city} onChange={e => set('city', e.target.value)} />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={draft.online} className={chip(draft.online)} onClick={() => set('online', !draft.online)}>Trains online</button>
          <button type="button" aria-pressed={draft.inPerson} className={chip(draft.inPerson)} onClick={() => set('inPerson', !draft.inPerson)}>Trains in person</button>
        </div>
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-[#DAD8E6]">Faith-based programmes you offer (optional)</legend>
          <div className="flex flex-wrap gap-2">
            {FAITH_TRACKS.map(f => (
              <button key={f.id} type="button" aria-pressed={draft.faithTracks.includes(f.id)} className={chip(draft.faithTracks.includes(f.id))}
                onClick={() => set('faithTracks', toggle(draft.faithTracks, f.id))}>{f.label}</button>
            ))}
          </div>
        </fieldset>
      </section>

      <section className={section}>
        <h3 className="text-lg font-semibold text-white">Certificates</h3>
        <p className={`text-xs ${muted}`}>Shown to clients as stated by you, not verified. The certificate number stays private.</p>
        {draft.certificates.map((c, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_44px]">
            <input className={field} value={c.issuer} aria-label={`Certificate ${i + 1} issuer`} placeholder="Issuer" onChange={e => cert(i, 'issuer', e.target.value)} />
            <input className={field} value={c.title} aria-label={`Certificate ${i + 1} name`} placeholder="Certificate" onChange={e => cert(i, 'title', e.target.value)} />
            <input className={field} value={c.number} aria-label={`Certificate ${i + 1} number`} placeholder="Number (private)" onChange={e => cert(i, 'number', e.target.value)} />
            <button type="button" aria-label={`Remove certificate ${i + 1}`} className={`${ghost} w-11 !px-0`}
              onClick={() => set('certificates', draft.certificates.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
          </div>
        ))}
        {draft.certificates.length < LIMITS.certificates && (
          <button type="button" className={ghost} onClick={() => set('certificates', [...draft.certificates, { issuer: '', title: '', number: '' }])}>
            <Plus size={15} /> Add a certificate
          </button>
        )}
      </section>

      <section className={section}>
        <h3 className="text-lg font-semibold text-white flex items-center gap-2"><ShieldCheck size={18} /> Identity check</h3>
        <p className={`text-sm ${status === 'failed' || status === 'underage' ? 'text-red-300' : muted}`}>{CHECK_TEXT[status]}</p>
        {profile.identity.note && <p className={`text-xs ${muted}`}>{profile.identity.note}</p>}
        {status === 'verified' && profile.identity.checkedName && (
          <p className="text-sm text-white">Clients see: <strong>ID checked as {profile.identity.checkedName}</strong></p>
        )}
        {status !== 'verified' && status !== 'underage' && (
          <div className="flex flex-wrap gap-3">
            {checkUrl ? (
              <a className={primary} href={checkUrl} target="_blank" rel="noopener noreferrer">Continue to Stripe</a>
            ) : status !== 'processing' && status !== 'age_unconfirmed' && (
              <button type="button" className={primary} disabled={busy} onClick={startCheck}>
                {status === 'none' ? 'Start identity check' : 'Continue identity check'}
              </button>
            )}
            {status !== 'none' && (
              <button type="button" className={ghost} disabled={busy} onClick={() => run(async () => { take(await api.mine(), true); setCheckUrl(null); })}>
                Check my status
              </button>
            )}
          </div>
        )}
      </section>

      <section className={section}>
        <h3 className="text-lg font-semibold text-white">Trainer statements</h3>
        <ul className={`text-sm space-y-1.5 ${muted}`}>
          {TRAINER_TERMS.map(t => <li key={t} className="flex gap-2"><Check size={15} className="shrink-0 mt-0.5" />{t}</li>)}
        </ul>
        <label className="flex items-start gap-3 text-sm text-white cursor-pointer">
          <input type="checkbox" className="mt-1 w-4 h-4 accent-[#D40055]" checked={agree} disabled={profile.termsVersion === TERMS_VERSION}
            onChange={e => setAgree(e.target.checked)} />
          I agree to all of these.
        </label>
      </section>

      {missing.length > 0 && (
        <div className={`${card} p-4`}>
          <p className="text-sm font-semibold text-white">Left before you can be listed (as last saved)</p>
          <ul className={`mt-2 text-sm list-disc pl-5 ${muted}`}>{missing.map(m => <li key={m}>{m}</li>)}</ul>
        </div>
      )}

      <p role="status" className={`text-sm ${note?.bad ? 'text-red-300' : 'text-[#D0BCFF]'}`}>{note?.text}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={ghost} disabled={busy} onClick={() => save()}>Save</button>
        {profile.published
          ? <button type="button" className={ghost} disabled={busy} onClick={() => save(false)}>Unlist</button>
          : <button type="button" className={primary} disabled={busy} onClick={() => save(true)}>Publish</button>}
        <button type="button" className={`${ghost} !text-red-300`} disabled={busy}
          onClick={() => {
            if (!window.confirm('Delete your trainer profile? This cannot be undone.')) return;
            void run(async () => { await api.erase(); take(await api.mine()); setCheckUrl(null); setNote({ text: 'Your trainer profile was deleted.' }); });
          }}>
          Delete profile
        </button>
      </div>
    </div>
  );
};
