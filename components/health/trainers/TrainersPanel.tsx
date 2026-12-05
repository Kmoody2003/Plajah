// Health & Fitness → Trainers: the directory, and the door to your own trainer profile.
import React, { useEffect, useState } from 'react';
import { Flag, MapPin, ShieldCheck } from 'lucide-react';
import { trainerApi, type TrainerApi } from '../../../services/trainers/client';
import { FAITH_TRACKS, SPECIALTIES, type PublicTrainer } from '../../../services/trainers/profile';
import { card, chip, ghost, muted, primary } from '../hub/ui';
import { TrainerEditor } from './TrainerEditor';

const faithLabel = (id: string) => FAITH_TRACKS.find(f => f.id === id)?.label ?? id;

const TrainerCard: React.FC<{ t: PublicTrainer; canReport: boolean; api: TrainerApi }> = ({ t, canReport, api }) => {
  const [open, setOpen] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState<string | null>(null);
  const report = async (reason: 'scam_impersonation' | 'misinformation' | 'harassment') => {
    setReporting(false);
    try {
      const { duplicate } = await api.report(t, reason);
      setReported(duplicate ? 'You already reported this profile.' : 'Report sent. Thank you.');
    } catch { setReported('The report did not send. Try again.'); }
  };
  return (
    <article className={`${card} p-5 space-y-3`}>
      <div>
        <h3 className="text-lg font-semibold text-white break-words">{t.displayName}</h3>
        <p className="text-sm text-[#E6DCF5] break-words">{t.headline}</p>
      </div>
      <p className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ${muted}`}>
        <span className="inline-flex items-center gap-1.5"><ShieldCheck size={13} className="text-[#06D6A0]" /> ID checked as {t.idChecked}</span>
        <span className="inline-flex items-center gap-1.5"><MapPin size={13} /> {[t.online && 'Online', t.inPerson && t.city].filter(Boolean).join(' · ')}</span>
      </p>
      <p className="flex flex-wrap gap-1.5">
        {[...t.specialties, ...t.faithTracks.map(f => `${faithLabel(f)} programmes`)].map(s => (
          <span key={s} className="rounded-full bg-white/[0.07] px-3 py-1 text-xs text-[#DAD8E6]">{s}</span>
        ))}
      </p>
      <p className={`text-sm whitespace-pre-line break-words ${muted} ${open ? '' : 'line-clamp-3'}`}>{t.bio}</p>
      {open && (
        <div className={`text-xs space-y-1 ${muted}`}>
          {t.languages.length > 0 && <p>Speaks {t.languages.join(', ')}</p>}
          {t.certificates.map((c, i) => <p key={i}>{c.title}, {c.issuer} <span className="text-[#F4B860]">(stated by trainer, not verified)</span></p>)}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={ghost} aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'Show less' : 'Read more'}</button>
        {canReport && !reported && (
          <button type="button" aria-expanded={reporting} onClick={() => setReporting(r => !r)} className={`ml-auto inline-flex items-center gap-1.5 h-11 px-3 text-xs ${muted} hover:text-white`}>
            <Flag size={13} /> Report
          </button>
        )}
      </div>
      {reporting && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(false)} onClick={() => report('scam_impersonation')}>Scam or fake identity</button>
          <button type="button" className={chip(false)} onClick={() => report('misinformation')}>False health claims</button>
          <button type="button" className={chip(false)} onClick={() => report('harassment')}>Abusive</button>
        </div>
      )}
      {reported && <p role="status" className={`text-xs ${muted}`}>{reported}</p>}
    </article>
  );
};

export const TrainersPanel: React.FC<{ api?: TrainerApi }> = ({ api = trainerApi }) => {
  const [view, setView] = useState<'find' | 'mine'>('find');
  const [signedIn, setSignedIn] = useState(false);
  const [trainers, setTrainers] = useState<PublicTrainer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [specialty, setSpecialty] = useState('');
  const [faith, setFaith] = useState('');

  useEffect(() => api.watchSignedIn(setSignedIn), [api]);
  useEffect(() => {
    if (view !== 'find') return;
    let live = true;
    setError(null);
    api.list().then(t => live && setTrainers(t)).catch(e => live && setError(e.message));
    return () => { live = false; };
  }, [api, view]);

  const shown = (trainers ?? []).filter(t => (!specialty || t.specialties.includes(specialty)) && (!faith || (t.faithTracks as string[]).includes(faith)));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-white">{view === 'find' ? 'Find a trainer' : 'My trainer profile'}</h2>
        <button type="button" className={view === 'find' ? primary : ghost} onClick={() => setView(v => (v === 'find' ? 'mine' : 'find'))}>
          {view === 'find' ? 'I am a trainer' : 'Back to the directory'}
        </button>
      </div>

      {view === 'mine' ? (
        signedIn
          ? <TrainerEditor api={api} />
          : <p className={`${card} p-5 text-sm ${muted}`}>Sign in with your Plajah account to create a trainer profile.</p>
      ) : (
        <>
          <p className={`text-xs ${muted}`}>
            Trainers run their own services; Plajah provides the software and does not employ or supervise them. “ID checked”
            confirms who someone is, not their skill. Check with your doctor before you exercise. Booking is not available yet.
          </p>
          <div className="flex gap-2 overflow-x-auto no-scrollbar" role="group" aria-label="Filter trainers">
            <select value={specialty} aria-label="Specialty" onChange={e => setSpecialty(e.target.value)} className="pj-quiet-select h-10 rounded-full border border-white/15 bg-[#0B0B10] px-4 text-sm text-white">
              <option value="">All specialties</option>
              {SPECIALTIES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            {FAITH_TRACKS.map(f => (
              <button key={f.id} type="button" aria-pressed={faith === f.id} className={chip(faith === f.id)} onClick={() => setFaith(v => (v === f.id ? '' : f.id))}>{f.label}</button>
            ))}
          </div>
          {error ? <p role="status" className={`${card} p-5 text-sm ${muted}`}>{error}</p>
            : trainers === null ? <p role="status" className={`text-sm ${muted}`}>Loading trainers…</p>
            : shown.length === 0 ? <p className={`${card} p-5 text-sm ${muted}`}>{trainers.length ? 'No trainer matches these filters.' : 'No trainers are listed yet.'}</p>
            : <div className="grid gap-4 md:grid-cols-2">{shown.map(t => <TrainerCard key={t.uid} t={t} canReport={signedIn} api={api} />)}</div>}
        </>
      )}
    </div>
  );
};

export default TrainersPanel;
