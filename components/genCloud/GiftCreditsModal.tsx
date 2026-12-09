/**
 * GiftCreditsModal — send Plajah credits to another person (POST /api/gen-cloud/gifts).
 * People can give away credits they bought; staff give from the company balance.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Gift, Loader2, Search, X } from 'lucide-react';
import { auth } from '../../services/firebase';
import { failed, genCloud } from '../../services/genCloud/client';
import { searchUsersSafe } from '../../services/searchUsersSafe';

interface Person { uid: string; name: string; photo?: string; handle?: string }

const AMOUNTS = [50, 100, 500, 1000];
const MIN = 10;
const MAX = 5000;
const newGiftId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);

export interface GiftCreditsModalProps {
  /** Credits this account may give away. */
  giftable: number;
  /** Staff: gifts come out of the company balance. */
  team?: boolean;
  onSent: () => void;
  /** Open the credit packs, when there is nothing to give yet. */
  onBuy?: () => void;
  onClose: () => void;
}

const GiftCreditsModal: React.FC<GiftCreditsModalProps> = ({ giftable, team, onSent, onBuy, onClose }) => {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<Person[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [person, setPerson] = useState<Person | null>(null);
  const [amount, setAmount] = useState(100);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // One id per intended gift: pressing Send again after a dropped connection can't send it twice.
  const giftId = useMemo(newGiftId, [person?.uid, amount, done]);

  useEffect(() => {
    const q = term.trim();
    if (q.length < 2) { setResults(null); setSearching(false); return; }
    let alive = true;
    setSearching(true);
    const t = window.setTimeout(async () => {
      const users: any[] = await searchUsersSafe(q).catch(() => []);
      if (!alive) return;
      setResults(users
        .filter((u) => u.uid && u.uid !== auth.currentUser?.uid)
        .slice(0, 8)
        .map((u) => ({ uid: u.uid, name: u.displayName || u.name || u.username || 'Plajah member', photo: u.photoURL, handle: u.username })));
      setSearching(false);
    }, 300);
    return () => { alive = false; window.clearTimeout(t); };
  }, [term]);

  const valid = Number.isInteger(amount) && amount >= MIN && amount <= Math.min(MAX, giftable);

  const send = async () => {
    if (!person || !valid || sending) return;
    setSending(true);
    setError(null);
    const res = await genCloud.gift(person.uid, amount, giftId);
    setSending(false);
    if (failed(res)) { setError(res.error); return; }
    setDone(`${res.sent.toLocaleString()} credits sent to ${res.to}.`);
    setPerson(null);
    setTerm('');
    onSent();
  };

  const avatar = (p: Person) => p.photo
    ? <img src={p.photo} alt="" className="w-8 h-8 rounded-full object-cover shrink-0" />
    : <span className="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-[13px] font-bold" style={{ background: 'var(--pj-glass-2)' }}>{p.name.slice(0, 1).toUpperCase()}</span>;

  return (
    <div className="fixed inset-0 z-[240] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Gift credits"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-[28px] p-6 border shadow-2xl flex flex-col gap-4"
        style={{ background: 'var(--bg-color, #14101B)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="m-0 text-[20px] font-bold flex items-center gap-2" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
              <Gift size={18} style={{ color: '#FF8C00' }} /> Gift credits
            </h3>
            <div className="text-[12px] mt-0.5" style={{ color: 'var(--pj-text-muted)' }}>
              {team ? `From the company balance · ${giftable.toLocaleString()} available` : `${giftable.toLocaleString()} bought credits you can give`}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        {done && (
          <div role="status" className="px-3.5 py-2.5 rounded-2xl text-[13px] font-semibold flex items-center gap-2" style={{ background: 'rgba(6,214,160,0.14)' }}>
            <Check size={15} style={{ color: '#06D6A0' }} /> {done}
          </div>
        )}

        {giftable < MIN ? (
          <div className="flex flex-col gap-3 text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>
            <p className="m-0">
              {team ? 'The company balance is used up for now.' : 'You can gift credits you’ve bought. Monthly plan credits and gifts you received stay with you.'}
            </p>
            {!team && onBuy && (
              <button type="button" onClick={onBuy} className="h-10 rounded-full text-white text-[13px] font-bold" style={{ background: 'var(--pj-grad-brand)' }}>
                Get credits
              </button>
            )}
          </div>
        ) : (
          <>
            {person ? (
              <div className="flex items-center gap-2.5 p-2.5 rounded-2xl border" style={{ borderColor: '#FF8C00', background: 'rgba(255,140,0,0.1)' }}>
                {avatar(person)}
                <span className="flex-1 min-w-0 truncate text-[14px] font-bold">{person.name}</span>
                <button type="button" onClick={() => setPerson(null)} className="text-[12px] font-bold">Change</button>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center gap-2 h-11 px-3.5 rounded-full border" style={{ borderColor: 'var(--pj-border-strong)' }}>
                  <Search size={15} style={{ color: 'var(--pj-text-muted)' }} />
                  <input
                    autoFocus
                    value={term}
                    onChange={(e) => { setTerm(e.target.value); setDone(null); }}
                    placeholder="Who is it for? Search by name"
                    aria-label="Search people"
                    className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px]"
                    style={{ color: 'var(--pj-text)' }}
                  />
                  {searching && <Loader2 size={14} className="animate-spin" />}
                </label>
                {results && !searching && results.length === 0 && (
                  <div className="px-3 py-2 text-[12px]" style={{ color: 'var(--pj-text-muted)' }}>No one found.</div>
                )}
                {results?.map((p) => (
                  <button key={p.uid} type="button" onClick={() => { setPerson(p); setError(null); }} className="flex items-center gap-2.5 p-2 rounded-2xl text-left hover:bg-black/10 dark:hover:bg-white/10">
                    {avatar(p)}
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-bold">{p.name}</span>
                      {p.handle && <span className="block truncate text-[11px]" style={{ color: 'var(--pj-text-muted)' }}>@{p.handle}</span>}
                    </span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {AMOUNTS.map((a) => (
                <button
                  key={a}
                  type="button"
                  disabled={a > giftable}
                  aria-pressed={amount === a}
                  onClick={() => setAmount(a)}
                  className="h-9 px-3.5 rounded-full border text-[13px] font-bold tabular-nums disabled:opacity-40"
                  style={{ borderColor: amount === a ? '#FF8C00' : 'var(--pj-border)', background: amount === a ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)' }}
                >
                  {a.toLocaleString()}
                </button>
              ))}
              <input
                type="number"
                min={MIN}
                max={Math.min(MAX, giftable)}
                value={amount || ''}
                onChange={(e) => setAmount(Math.floor(Number(e.target.value)))}
                aria-label="Number of credits"
                className="h-9 w-24 px-3 rounded-full border bg-transparent text-[13px] font-bold tabular-nums outline-none"
                style={{ borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
              />
            </div>

            {error && <div role="alert" className="text-[12px] font-semibold text-red-400">{error}</div>}

            <button
              type="button"
              onClick={() => void send()}
              disabled={!person || !valid || sending}
              className="h-11 rounded-full text-white text-[14px] font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ background: 'var(--pj-grad-brand)' }}
            >
              {sending && <Loader2 size={15} className="animate-spin" />}
              {person && valid ? `Send ${amount.toLocaleString()} credits to ${person.name}` : 'Send gift'}
            </button>
            <p className="m-0 text-[11px] text-center" style={{ color: 'var(--pj-text-faint)' }}>
              {MIN}–{MAX.toLocaleString()} per gift. Gifts can’t be undone or turned into money.
            </p>
          </>
        )}
      </div>
    </div>
  );
};

export default GiftCreditsModal;
