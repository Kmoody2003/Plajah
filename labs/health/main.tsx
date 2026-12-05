// Heart rate during a Vigor class, and the records list, on a made-up account held in memory. Nothing is sent anywhere.
//   ?age=none|teen|child|adult   which account (default: none, so the birth date step shows)
//   ?sensor=demo|real            made-up numbers (default) or this browser's Web Bluetooth
//   ?seg=4                       which class segment the player starts on
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import HealthRecordsPanel from '../../components/health/HealthRecordsPanel';
import HeartRateDock from '../../components/health/HeartRateDock';
import VigorPlayer from '../../components/tv/VigorPlayer';
import { createHealthStore, memoryBackend } from '../../services/health/healthStore';
import { demoSource } from '../../services/health/heartRateSource';
import { blockStart, buildBlock } from '../../services/vigor/schedule';

const q = new URLSearchParams(location.search);
const year = new Date().getFullYear();
const seeds: Record<string, Parameters<typeof memoryBackend>[0]> = {
  none: {}, teen: { priv: { birthYear: year - 15 } }, child: { pub: { isChild: true } }, adult: { priv: { birthYear: 1988 } },
};
const account = memoryBackend(seeds[q.get('age') ?? 'none']);
const values = new Map<string, string>();
const store = createHealthStore('lab', account.backend, {
  getItem: (k) => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); },
});
const sensor = q.get('sensor') === 'real' ? undefined : demoSource({ everyMs: 1000, dropoutAt: 30 });

const base = blockStart(Date.now());
const block = buildBlock(base);
const started = performance.now();

function Lab() {
  const [offset, setOffset] = useState(block.segments[Number(q.get('seg') ?? 4)].start);
  const [offline, setOffline] = useState(false);
  const clock = () => base + (offset + (performance.now() - started) / 1000) * 1000;
  const chip = 'px-3 py-1.5 rounded-full bg-black/70 border border-white/15 text-[12px]';
  return (
    <div className="min-h-screen bg-[#020202] text-white" style={{ fontFamily: 'Outfit, system-ui, sans-serif' }}>
      <div className="relative w-full" style={{ height: 'min(80vh, max(440px, 56.25vw))' }}>
        <VigorPlayer muted clock={clock} healthDock={(info, over) => <HeartRateDock store={store} info={info} over={over} sensor={sensor} />} />
      </div>
      <div className="flex flex-wrap gap-2 p-3">
        <button className={chip} onClick={() => setOffset(block.segments.find((s) => s.phase === 'magazine')!.start - (performance.now() - started) / 1000)}>End the class</button>
        <button className={chip} onClick={() => { account.data.offline = !offline; setOffline(!offline); }}>{offline ? 'Go online' : 'Go offline'}</button>
        <span className="text-[12px] text-white/50 self-center">Lab: made-up account in memory{sensor ? ', made-up sensor' : ', real Bluetooth'}.</span>
      </div>
      <div className="max-w-xl p-3 pb-16"><HealthRecordsPanel store={store} uid="lab" /></div>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Lab />);
