// Everything Plajah holds about this person's health sessions, with export, delete and off.
import React, { useCallback, useEffect, useState } from 'react';
import { sessionsFromDeviceLog, ZONES, type HealthSession } from '../../services/health/healthCore';
import type { HealthStore } from '../../services/health/healthStore';
import { button, HealthGate, primary, useHealthGate } from './HealthGate';

const when = (ms: number) => new Date(ms).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

const Zones: React.FC<{ seconds: number[] }> = ({ seconds }) => {
  const total = seconds.reduce((a, b) => a + b, 0);
  if (!total) return null;
  return (
    <div className="flex h-1.5 rounded-full overflow-hidden bg-white/10" role="img"
      aria-label={seconds.map((s, i) => `${ZONES[i].name} ${Math.round(s / 60)} min`).join(', ')}>
      {seconds.map((s, i) => <div key={i} style={{ width: `${(s / total) * 100}%`, background: ZONES[i].color }} />)}
    </div>
  );
};

export const HealthRecordsPanel: React.FC<{ store: HealthStore; uid: string }> = ({ store, uid }) => {
  const { gate, refresh } = useHealthGate(store);
  const [sessions, setSessions] = useState<HealthSession[] | null>(null);
  const [message, setMessage] = useState('');
  const [confirmAll, setConfirmAll] = useState(false);
  const [maxHr, setMaxHr] = useState('');

  const load = useCallback(async () => {
    try { setSessions(await store.list()); }
    catch { setSessions(null); setMessage('Your records cannot be loaded right now.'); }
  }, [store]);
  // reading and deleting stay possible whatever the gate says
  useEffect(() => { if (gate && gate.state !== 'child') void load(); }, [gate, load]);

  if (!gate || gate.state === 'child') return null;

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setMessage('');
    try { await fn(); setMessage(done); }
    catch { setMessage('That did not work. Check your connection and try again.'); }
    await refresh();
  };

  const download = async () => {
    const url = URL.createObjectURL(new Blob([await store.exportJson()], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'plajah-health-records.json' });
    a.click();
    URL.revokeObjectURL(url);
  };

  const deviceLog = () => sessionsFromDeviceLog(window.localStorage.getItem(`plajahFitnessLog_${uid}`));
  const uncopied = gate.state === 'ready' && sessions ? deviceLog().filter((s) => !sessions.some((x) => x.id === s.id)) : [];

  return (
    <section aria-label="Your health records" className="rounded-[2rem] border border-white/10 bg-white/[0.03] p-5 space-y-3 text-white">
      <div>
        <h3 className="text-[12px] font-black uppercase tracking-widest">Your health records</h3>
        <p className="text-[12px] text-white/50">Private to your account. Not a medical record.</p>
      </div>

      {gate.state !== 'ready' && <HealthGate store={store} gate={gate} onChange={refresh} />}

      {uncopied.length > 0 && (
        <button type="button" className={button}
          onClick={() => act(async () => { for (const s of uncopied) await store.save(s); }, 'Copied to your account.')}>
          Copy {uncopied.length} workout {uncopied.length === 1 ? 'day' : 'days'} from this device
        </button>
      )}

      {sessions?.length === 0 && gate.state === 'ready' && <p className="text-[12px] text-white/50">No sessions saved yet.</p>}
      <ul className="space-y-2">
        {sessions?.map((s) => (
          <li key={s.id} className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-1.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold truncate">{s.title}</p>
                <p className="text-[11px] text-white/50 tabular-nums">
                  {when(s.startedAt)}
                  {s.endedAt - s.startedAt >= 60000 && ` · ${Math.round((s.endedAt - s.startedAt) / 60000)} min`}
                  {s.avgBpm && ` · average ${s.avgBpm} · peak ${s.maxBpm} bpm`}
                  {s.exercises && ` · ${s.exercises.length} exercises`}
                  {s.sensor === 'demo' && ' · demo numbers'}
                </p>
              </div>
              <button type="button" className="text-[11px] text-white/50 hover:text-red-300 shrink-0" onClick={() => act(() => store.remove(s.id), 'Deleted.')}>Delete</button>
            </div>
            {s.zoneSeconds && <Zones seconds={s.zoneSeconds} />}
          </li>
        ))}
      </ul>

      {gate.state === 'ready' && (
        <form className="flex items-center gap-2 text-[12px] text-white/60"
          onSubmit={(e) => { e.preventDefault(); void act(() => store.setMaxHr(Number(maxHr)), 'Maximum heart rate saved.'); setMaxHr(''); }}>
          <label htmlFor="health-max-hr">Maximum heart rate {gate.maxHr} {gate.maxHrIsOwn ? '(yours)' : '(estimated from age)'}</label>
          <input id="health-max-hr" inputMode="numeric" value={maxHr} onChange={(e) => setMaxHr(e.target.value)} placeholder="bpm"
            className="w-16 rounded-lg bg-black/40 border border-white/15 px-2 py-1 text-white" />
          <button type="submit" className={button} disabled={!(Number(maxHr) >= 100 && Number(maxHr) <= 230)}>Set</button>
        </form>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        {!!sessions?.length && <button type="button" className={button} onClick={() => act(download, 'Exported.')}>Export</button>}
        {gate.state === 'ready' && (
          <button type="button" className={button} onClick={() => act(() => store.withdrawConsent(), 'Health features are off. Saved records are still here until you delete them.')}>Turn off</button>
        )}
        {confirmAll ? (
          <>
            <button type="button" className={primary} onClick={() => { setConfirmAll(false); void act(() => store.deleteEverything(), 'All health records deleted.'); }}>Yes, delete everything</button>
            <button type="button" className={button} onClick={() => setConfirmAll(false)}>Keep</button>
          </>
        ) : (
          <button type="button" className={button} onClick={() => setConfirmAll(true)}>Delete all</button>
        )}
      </div>
      {message && <p className="text-[12px] text-white/70" role="status">{message}</p>}
    </section>
  );
};

export default HealthRecordsPanel;
