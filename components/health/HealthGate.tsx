// What stands between a person and their health features: age, birth date, consent. Children see nothing at all.
import React, { useCallback, useEffect, useState } from 'react';
import { parseBirthDate } from '../../services/health/healthCore';
import { CONSENT_POINTS, MEDICAL_DISCLAIMER } from '../../services/health/healthCopy';
import type { GateState, HealthStore } from '../../services/health/healthStore';

export function useHealthGate(store: HealthStore | null) {
  const [gate, setGate] = useState<GateState | null>(null);
  const refresh = useCallback(async () => {
    if (!store) return;
    const g = await store.gate();
    setGate(g);
    if (g.state === 'ready') void store.flushPending();
  }, [store]);
  useEffect(() => { setGate(null); void refresh(); return store?.subscribe(() => void refresh()); }, [store, refresh]);
  return { gate, refresh };
}

export const button = 'px-3 py-2 rounded-full text-[12px] font-semibold border border-white/15 bg-white/5 text-white hover:bg-white/10 disabled:opacity-40';
export const primary = 'px-3 py-2 rounded-full text-[12px] font-semibold text-white bg-gradient-to-r from-[#7b2ff7] to-[#f72fae] disabled:opacity-40';
const note = 'text-[12px] leading-relaxed text-white/70';

export const HealthGate: React.FC<{ store: HealthStore; gate: GateState; onChange(): void }> = ({ store, gate, onChange }) => {
  const [date, setDate] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); onChange(); }
    catch { setError('That did not save. Check your connection and try again.'); }
    finally { setBusy(false); }
  };

  if (gate.state === 'underage') return <p className={note}>Health features are for adults only.</p>;
  if (gate.state === 'unavailable') return (
    <div className="space-y-2">
      <p className={note}>Health features cannot be reached right now.</p>
      <button type="button" className={button} onClick={onChange}>Try again</button>
    </div>
  );

  if (gate.state === 'needs-birthdate') return (
    <div className="space-y-2">
      <p className={note}>Health features are for adults. Enter your date of birth. It stays private, and you cannot change it here afterwards.</p>
      <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setConfirming(false); }} aria-label="Date of birth"
        className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-[13px] text-white [color-scheme:dark]" />
      {confirming ? (
        <>
          <p className={note}>You were born on {new Date(parseBirthDate(date)!).toLocaleDateString(undefined, { dateStyle: 'long', timeZone: 'UTC' })}. Is that right?</p>
          <div className="flex gap-2">
            <button type="button" className={primary} disabled={busy} onClick={() => run(() => store.declareBirthDate(date))}>Yes, save it</button>
            <button type="button" className={button} onClick={() => setConfirming(false)}>Change</button>
          </div>
        </>
      ) : (
        <button type="button" className={primary} disabled={parseBirthDate(date) === null} onClick={() => setConfirming(true)}>Continue</button>
      )}
      {error && <p className="text-[12px] text-amber-200" role="alert">{error}</p>}
    </div>
  );

  if (gate.state === 'needs-consent') return (
    <div className="space-y-2">
      <ul className={`${note} list-disc pl-4 space-y-1`}>{CONSENT_POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
      <p className="text-[11px] leading-relaxed text-amber-100/90 border border-amber-300/30 bg-amber-400/10 rounded-lg px-3 py-2">{MEDICAL_DISCLAIMER}</p>
      <label className="flex gap-2 items-start text-[12px] text-white">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5" />
        I have read this and agree to Plajah using my heart rate this way.
      </label>
      <button type="button" className={primary} disabled={!agreed || busy} onClick={() => run(() => store.grantConsent())}>Turn on health features</button>
      {error && <p className="text-[12px] text-amber-200" role="alert">{error}</p>}
    </div>
  );
  return null;
};
