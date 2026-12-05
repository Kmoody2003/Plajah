// Live heart rate during a class. Closed until the person opens it, one tap to hide the numbers, and nothing is
// saved to the account until they press Save. Zones are guidance; there are no alarms.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { addReading, finishRecording, startRecording, zoneFor, type RecorderState, type SessionSource } from '../../services/health/healthCore';
import { MEDICAL_DISCLAIMER, SHARED_SCREEN_NOTE } from '../../services/health/healthCopy';
import { keepScreenOn, pickHeartRateSource, type HeartRateConnection, type HeartRateSource, type SensorState, type SourceChoice } from '../../services/health/heartRateSource';
import type { HealthStore } from '../../services/health/healthStore';
import { button, HealthGate, primary, useHealthGate } from './HealthGate';

export interface ClassInfo { source: SessionSource; classId?: string; title: string }
interface Props {
  store: HealthStore;
  info: ClassInfo;
  /** the class has ended: stop reading and ask whether to keep it */
  over?: boolean;
  /** lab and tests: use this instead of the device's Bluetooth */
  sensor?: HeartRateSource;
}

type Phase = 'idle' | 'connecting' | 'live' | 'review';
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const DRAFT_EVERY_MS = 15000;

export const HeartRateDock: React.FC<Props> = ({ store, info, over = false, sensor }) => {
  const { gate, refresh } = useHealthGate(store);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<Phase>('idle');
  const [choice, setChoice] = useState<SourceChoice | null>(sensor ? { source: sensor } : null);
  const [link, setLink] = useState<SensorState>('connected');
  const [bpm, setBpm] = useState<number | null>(null);
  const [numbers, setNumbers] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [message, setMessage] = useState('');
  const [, setTick] = useState(0);
  const record = useRef<RecorderState | null>(null);
  const connection = useRef<HeartRateConnection | null>(null);
  const releaseScreen = useRef<(() => void) | null>(null);
  const lastDraft = useRef(0);
  const alive = useRef(true);

  const disconnect = useCallback(() => {
    void connection.current?.close().catch(() => {});
    connection.current = null;
    releaseScreen.current?.();
    releaseScreen.current = null;
  }, []);

  useEffect(() => {
    alive.current = true;
    // leaving the channel mid-class must not lose it: the draft is offered again next time
    return () => {
      alive.current = false;
      if (record.current?.count) store.keepDraft(record.current);
      disconnect();
    };
  }, [store, disconnect]);

  useEffect(() => { if (!sensor) void pickHeartRateSource().then(setChoice); }, [sensor]);

  // an unfinished class from before a reload or a dropped app
  useEffect(() => {
    if (gate?.state !== 'ready' || record.current) return;
    const draft = store.readDraft();
    if (draft) { record.current = draft; setPhase('review'); }
  }, [gate?.state, store]);

  const stop = useCallback(() => {
    disconnect();
    if (record.current) { store.keepDraft(record.current); setPhase('review'); }
    else setPhase('idle');
    setBpm(null);
  }, [disconnect, store]);

  // only the moment the class ends: someone who connects afterwards is not cut off
  const wasOver = useRef(over);
  useEffect(() => {
    if (over && !wasOver.current && phase === 'live') stop();
    wasOver.current = over;
  }, [over, phase, stop]);

  // turned off elsewhere on the page: drop the sensor and what it read
  useEffect(() => {
    if (!gate || gate.state === 'ready' || gate.state === 'unavailable' || !record.current) return;
    disconnect();
    record.current = null;
    setBpm(null);
    setPhase('idle');
  }, [gate, disconnect]);

  useEffect(() => {
    if (phase !== 'live') return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  if (!gate || gate.state === 'child') return null;

  const connect = async () => {
    if (!choice?.source || gate.state !== 'ready') return;
    const source = choice.source;
    setMessage(''); setPhase('connecting'); setLink('connected');
    try {
      const c = await source.connect({
        reading: (r) => {
          if (!record.current) return;
          record.current = addReading(record.current, r.bpm, r.at);
          setBpm(r.bpm);
          if (r.at - lastDraft.current > DRAFT_EVERY_MS) { lastDraft.current = r.at; store.keepDraft(record.current); }
        },
        state: (s) => { setLink(s); if (s !== 'connected') setBpm(null); },
      });
      if (!alive.current) { void c.close(); return; }
      connection.current = c;
      record.current = startRecording({ ...info, sensor: source.id, sensorName: c.label, maxHr: gate.maxHr });
      releaseScreen.current = keepScreenOn();
      setPhase('live');
    } catch (e) {
      setPhase('idle');
      const text = String((e as Error)?.message ?? '');
      setMessage(/cancel|chosen/i.test(text) ? 'No sensor chosen.' : text || 'The sensor did not connect.');
    }
  };

  const logWithoutSensor = () => {
    if (gate.state !== 'ready') return;
    record.current = startRecording({ ...info, sensor: 'none', maxHr: gate.maxHr });
    setMessage('');
    setPhase('review');
  };

  const save = async () => {
    if (!record.current) return;
    const session = finishRecording(record.current, record.current.lastAt || Date.now());
    record.current = null;
    setPhase('idle');
    const where = await store.save(session);
    setMessage(where === 'synced' ? 'Saved to your health records.' : 'Kept on this device. It will be saved when you are back online.');
  };

  const discard = () => { record.current = null; store.discardDraft(); setPhase('idle'); setMessage('Not saved.'); };

  const r = record.current;
  const zone = bpm !== null && r ? zoneFor(bpm, r.maxHr) : null;

  if (!open || hidden) return (
    <button type="button" onClick={() => { setOpen(true); setHidden(false); }} className={`${button} bg-black/70 backdrop-blur`}>
      {phase === 'live' ? 'Show heart rate' : 'Heart rate'}
    </button>
  );

  return (
    <section aria-label="Heart rate" onKeyDown={(e) => e.stopPropagation()}
      className="w-[300px] max-w-[90vw] max-h-[min(70vh,100%)] overflow-y-auto rounded-2xl border border-white/10 bg-black/80 backdrop-blur-md p-3 text-left text-white space-y-2"
      style={{ fontFamily: 'Outfit, system-ui, sans-serif' }}>
      <header className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-black uppercase tracking-widest text-fuchsia-300">Heart rate</h2>
        <button type="button" className="text-[12px] text-white/60 hover:text-white" onClick={() => setHidden(true)}>Hide</button>
      </header>

      {gate.state !== 'ready' ? <HealthGate store={store} gate={gate} onChange={refresh} /> : (
        <>
          {phase === 'idle' && (
            <>
              <p className="text-[12px] text-white/70">Wear your sensor and wake it. {SHARED_SCREEN_NOTE}</p>
              <div className="flex flex-wrap gap-2">
                {choice?.source && <button type="button" className={primary} onClick={connect}>Connect sensor</button>}
                <button type="button" className={button} onClick={logWithoutSensor}>Log this class</button>
              </div>
              {choice && !choice.source && <p className="text-[11px] text-white/50">{choice.reason}</p>}
            </>
          )}

          {phase === 'connecting' && <p className="text-[12px] text-white/70" role="status">Looking for your sensor…</p>}

          {phase === 'live' && r && (
            <>
              <div className="rounded-xl p-3 text-center border" style={{ borderColor: zone?.color ?? '#ffffff22', background: `${zone?.color ?? '#ffffff'}1f` }}>
                {numbers && (
                  <div className="tabular-nums font-bold leading-none text-[56px]">{bpm ?? '--'}<span className="text-[14px] text-white/50"> bpm</span></div>
                )}
                <div className={`font-semibold ${numbers ? 'text-[13px]' : 'text-[24px] py-3'}`} style={{ color: zone?.color }}>
                  {zone ? (zone.id ? `Zone ${zone.id} · ${zone.name}` : zone.name) : 'Waiting for a reading'}
                </div>
              </div>
              <div className="flex justify-between text-[11px] text-white/50 tabular-nums">
                <span role="status">{link === 'connected' ? connection.current?.label : link === 'reconnecting' ? 'Reconnecting…' : 'Sensor lost'}</span>
                <span>{mmss((Date.now() - r.startedAt) / 1000)}</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={stop}>Finish</button>
                <button type="button" className={button} onClick={() => setNumbers((v) => !v)}>{numbers ? 'Colour only' : 'Show number'}</button>
              </div>
              <p className="text-[10px] text-white/40">Keep the screen on. Zones are estimates from a maximum of {r.maxHr} bpm.</p>
            </>
          )}

          {phase === 'review' && r && (
            <>
              <p className="text-[13px] font-semibold">Save this session?</p>
              <p className="text-[12px] text-white/70">{r.title} · {new Date(r.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p>
              <p className="text-[12px] text-white/70 tabular-nums">
                {r.count ? `${mmss(((r.lastAt || r.startedAt) - r.startedAt) / 1000)} · average ${Math.round(r.sum / r.count)} · peak ${r.peak} bpm` : 'No heart rate recorded.'}
              </p>
              <div className="flex gap-2">
                <button type="button" className={primary} onClick={save}>Save</button>
                <button type="button" className={button} onClick={discard}>Discard</button>
              </div>
            </>
          )}
        </>
      )}
      {message && <p className="text-[12px] text-white/70" role="status">{message}</p>}
      <details className="text-[10px] text-white/40"><summary className="cursor-pointer">Not a medical device</summary>{MEDICAL_DISCLAIMER}</details>
    </section>
  );
};

export default HeartRateDock;
