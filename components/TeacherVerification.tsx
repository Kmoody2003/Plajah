// Teacher status, marked the same way everywhere, plus the card where a teacher declares their school
// and gets verified. The rules for what verification means live in services/teacherVerification.ts.

import React, { useEffect, useState } from 'react';
import { ShieldCheck, ShieldAlert, Loader2, AlertCircle } from 'lucide-react';
import { sendEmailVerification } from 'firebase/auth';
import { auth } from '../services/firebase';
import { teacherStatus, requestTeacherVerification, type TeacherStatus } from '../services/learnerAuthService';
import { claimsTeacher, isVerifiedTeacher } from '../services/teacherVerification';

/** "Verified teacher" or "Unverified teacher" beside a name. Nothing for people who don't say they teach. */
export const TeacherBadge: React.FC<{ profile: any; className?: string }> = ({ profile, className = '' }) => {
  if (!claimsTeacher(profile)) return null;
  const ok = isVerifiedTeacher(profile);
  const Icon = ok ? ShieldCheck : ShieldAlert;
  return (
    <span
      title={profile.teacherOrg ? `Says they teach with ${profile.teacherOrg}` : 'No school declared'}
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[9px] font-black uppercase tracking-widest ${ok ? 'bg-green-500/10 border-green-400/30 text-green-400' : 'bg-amber-500/15 border-amber-400/40 text-amber-300'} ${className}`}
    >
      <Icon size={11} /> {ok ? 'Verified teacher' : 'Unverified teacher'}
    </span>
  );
};

export const TeacherVerificationCard: React.FC<{ onStatus?: (s: TeacherStatus) => void }> = ({ onStatus }) => {
  const [status, setStatus] = useState<TeacherStatus | null>(null);
  const [org, setOrg] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [mailSent, setMailSent] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    const s = await teacherStatus();
    setStatus(s);
    setOrg(o => o || s.orgName);
    onStatus?.(s);
    return s;
  };
  useEffect(() => { load().catch(e => setError(e.message || 'Could not load status.')); }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await work(); }
    catch (e: any) { setError(e.message || 'Something went wrong.'); }
    finally { setBusy(false); }
  };
  const submit = () => run(async () => {
    const r = await requestTeacherVerification(org.trim());
    setPending(r.pending);
    await load();
  });
  const sendMail = () => run(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
    setMailSent(true);
  });
  const confirmMail = () => run(async () => {
    await auth.currentUser?.reload();
    await auth.currentUser?.getIdToken(true);
    const r = await requestTeacherVerification(org.trim());
    setPending(r.pending);
    const s = await load();
    if (!s.mailboxProven) setError('That email isn\'t confirmed yet. Open the link we sent, then try again.');
  });

  if (!status) return <div className="p-5 text-sm text-white/40">{error || 'Loading teacher status…'}</div>;
  const verified = status.verification !== 'UNVERIFIED';
  const needsMail = !verified && status.eduEmail && !status.mailboxProven;
  const button = 'flex items-center gap-2 px-4 py-2.5 rounded-xl bg-small-orange text-white text-[10px] font-black uppercase tracking-widest disabled:opacity-40';

  return (
    <div className="p-5 bg-white/[0.03] border border-white/10 rounded-2xl space-y-3">
      <TeacherBadge profile={{ accountType: 'TEACHER', teacherVerification: status.verification, teacherOrg: status.orgName }} />
      <p className="text-[11px] text-white/50 leading-relaxed">
        {verified
          ? 'You can message students and create student accounts.'
          : <>Every teacher names their school or organisation. Until you're verified you're marked unverified, and you can't message students or create student accounts. A school email{status.email ? <> (you're signed in as <span className="text-white/70">{status.email}</span>)</> : ''} verifies right away.</>}
      </p>
      <label className="block space-y-1.5">
        <span className="block text-[9px] font-black uppercase tracking-widest text-white/40">School or organisation</span>
        <input value={org} onChange={e => setOrg(e.target.value)} maxLength={120} placeholder="e.g. Oak Elementary, Grand Rapids" className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 text-white font-bold outline-none placeholder:text-white/20" />
      </label>
      <button type="button" onClick={submit} disabled={busy || org.trim().length < 2 || (verified && org.trim() === status.orgName)} className={button}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />} {verified ? 'Save school' : 'Declare and verify'}
      </button>
      {needsMail && (
        <div className="space-y-2">
          <p className="text-[11px] text-white/50">To verify with this address, confirm you receive mail there.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={sendMail} disabled={busy || mailSent} className={button}>{mailSent ? 'Email sent' : 'Send confirmation email'}</button>
            {mailSent && <button type="button" onClick={confirmMail} disabled={busy || org.trim().length < 2} className={button}>I've confirmed it</button>}
          </div>
        </div>
      )}
      {pending && !needsMail && <div className="flex items-center gap-2 text-[11px] text-amber-400 font-bold"><AlertCircle size={13} /> Saved for review. You stay unverified until it's approved.</div>}
      {error && <div role="alert" className="flex items-center gap-2 text-[10px] text-red-400"><AlertCircle size={12} /> {error}</div>}
    </div>
  );
};
