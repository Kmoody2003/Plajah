import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';

export interface DeletionRequest { status: 'WAITING' | 'RESTORING' | 'RUNNING' | 'NEEDS_STAFF'; askedAt: number; runAt: number }
export interface DeletionState { enabled: boolean; request: DeletionRequest | null }
interface Blocker { kind: string; text: string; names: string[] }

export async function deletionApi(user: User | null, path = '', body?: unknown): Promise<{ status: number; body: any }> {
  const res = await fetch(`/api/account/deletion${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(user ? { Authorization: `Bearer ${await user.getIdToken()}` } : {}), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

export const longDate = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const Mail = () => <a href="mailto:privacy@plajah.com" className="text-violet-400 underline">privacy@plajah.com</a>;
const Card = ({ title, items }: { title: string; items: string[] }) => (
  <section className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-2xl">
    <h3 className="font-bold text-sm mb-3">{title}</h3>
    <ul className="space-y-2 list-disc pl-4 text-sm text-white/60 leading-relaxed">{items.map(x => <li key={x}>{x}</li>)}</ul>
  </section>
);

/** Shown when the server says deletion is switched on. Every line here is something services/accountDeletion/job.ts does. */
export default function DeleteAccountFlow({ user, state, onState }: { /** Null for a visitor who is signed out. */ user: User | null; state: DeletionState; onState: (s: DeletionState) => void }) {
  const [blockers, setBlockers] = useState<Blocker[] | null>(null);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const waiting = state.request;

  useEffect(() => {
    if (waiting || !user) return;
    let on = true;
    deletionApi(user, '/blockers').then(r => { if (on) { if (r.status === 200) setBlockers(r.body.blockers); else setError('We could not check your account. Please reload the page.'); } })
      .catch(() => { if (on) setError('We could not check your account. Please reload the page.'); });
    return () => { on = false; };
  }, [user, !waiting]);

  const send = async (path: string, body: unknown) => {
    setBusy(true); setError('');
    try {
      const r = await deletionApi(user, path, body);
      if (r.body.blockers) setBlockers(r.body.blockers);
      if (r.status !== 200) setError(r.body.error || 'That did not work. Please try again.');
      else { setWord(''); onState({ ...state, request: r.body.request }); }
    } catch { setError('That did not work. Check your connection and try again.'); }
    setBusy(false);
  };
  const problem = error && <p role="alert" className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-sm text-red-300">{error}</p>;

  if (waiting?.status === 'WAITING') return (
    <div className="space-y-5">
      <h2 className="text-xl font-bold">Your account will be deleted on {longDate(waiting.runAt)}</h2>
      <p className="text-white/60 text-sm leading-relaxed">Until then nothing is deleted. Your public work is being taken out of sight, and charges on your plans are paused. Change your mind and it all comes back.</p>
      {problem}
      <button onClick={() => send('/cancel', {})} disabled={busy} className="w-full py-3 bg-violet-600 hover:bg-violet-500 disabled:opacity-40 rounded-xl font-bold text-sm transition-colors">{busy ? 'One moment…' : 'Keep my account'}</button>
    </div>
  );
  if (waiting) return (
    <div className="space-y-3">
      <h2 className="text-xl font-bold">{waiting.status === 'RESTORING' ? 'You kept your account' : 'Your account is being deleted'}</h2>
      <p className="text-white/60 text-sm leading-relaxed">{waiting.status === 'RESTORING' ? 'Your work is being put back. This can take a little while.' : 'This can no longer be stopped. We will email you when it is finished.'} Questions? <Mail /></p>
    </div>
  );

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold mb-2">Delete your account</h2>
        <p className="text-white/60 text-sm leading-relaxed">You have 14 days to change your mind. After that your account and everything in the first list is deleted, and we cannot bring it back.</p>
      </div>
      <Card title="What is deleted" items={[
        'Your profile, posts, comments, photos, videos, music and the files behind them',
        'Your private records, such as journals, notes, progress and saved games',
        'The words and files in messages you sent. Other people see "Deleted message"',
        'Your connected accounts, including Gmail and social media',
      ]} />
      <Card title="What stays" items={[
        'Your Plajah ID number, closed, with its sealed history. It holds an account code, not your name',
        'Replies you typed as a guest on someone else’s invitation. They are not linked to your account, so ask the host to remove them',
        'Research work in Museion, with your credit',
        'Copies of work that people bought from you. It goes off sale',
        'Projects you share with other people',
        'Payment, tax, legal and safety records, for as long as the law requires',
        'Records that belong to a church, school or business. Ask them',
      ]} />
      <Card title="Before you start" items={[
        'Download anything you want to keep',
        'Cancel plans bought through Apple or Google with them. We cancel the rest for you',
        'Copies on other networks are not ours to delete. We ask those that allow it to remove them',
      ]} />
      {!!blockers?.length && (
        <section className="p-5 bg-amber-500/10 border border-amber-500/30 rounded-2xl space-y-3">
          <h3 className="font-bold text-sm text-amber-200">First, hand these over</h3>
          {blockers.map(b => <p key={b.kind} className="text-sm text-white/70 leading-relaxed">{b.text}{b.names.length > 0 && <span className="block text-white font-semibold">{b.names.join(', ')}</span>}</p>)}
          <p className="text-sm text-white/60">Need help? <Mail /></p>
        </section>
      )}
      {!user && <p className="p-5 bg-white/[0.03] border border-white/[0.06] rounded-2xl text-sm text-white/70"><a href="/" className="text-violet-400 underline">Sign in to Plajah</a>, then come back to this page. If you cannot sign in, email <Mail />.</p>}
      {user && blockers?.length === 0 && (
        <form onSubmit={e => { e.preventDefault(); void send('', { confirm: 'DELETE' }); }} className="p-5 bg-red-500/5 border border-red-500/20 rounded-2xl space-y-3">
          <p className="text-sm text-white/60">Signed in as <span className="text-white font-medium break-all">{user.email || user.displayName || user.uid}</span></p>
          <label className="block text-sm text-white/70">Type DELETE to confirm
            <input value={word} onChange={e => setWord(e.target.value)} autoComplete="off" autoCapitalize="characters" className="mt-2 w-full px-4 py-3 bg-black/40 border border-white/15 rounded-xl text-white text-base" />
          </label>
          <button type="submit" disabled={busy || word.trim() !== 'DELETE'} className="w-full py-3 bg-red-600 hover:bg-red-500 disabled:opacity-40 rounded-xl font-bold text-sm transition-colors">{busy ? 'One moment…' : 'Delete my account'}</button>
        </form>
      )}
      {user && !blockers && !error && <p className="text-sm text-white/40">Checking your account…</p>}
      {problem}
    </div>
  );
}
