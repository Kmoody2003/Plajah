// Plajah Make lab: the real Make UI + engine inside stand-in rooms (Photos, Fabula, Chora, Aria).
// Cloud = the real /api/gen-cloud router with fake providers (see make-lab.vite.config.mjs).
import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { MakeEngineProvider } from '../../components/make/engine';
import MakeDock from '../../components/make/MakeDock';
import MakeThread from '../../components/make/MakeThread';
import MakeGallery from '../../components/make/MakeGallery';
import { MAKE_DRAG_TYPE } from '../../components/make/SparkBar';
import { memoryHistory } from '../../services/make/history';
import { openMake, registerMakeRoom, type MakeOpenRequest } from '../../services/make/open';
import { NO_LOCAL, type MakeContext, type MakeOutput } from '../../services/make/types';
import { labEngine, PC_CAPS } from './labEngine';

type Room = 'photos' | 'fabula' | 'chora' | 'aria';
const clip14 = `data:image/svg+xml;charset=utf-8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><defs><radialGradient id="g" cx=".4" cy=".55" r=".9"><stop offset="0" stop-color="#C27A3A"/><stop offset=".45" stop-color="#1B3940"/><stop offset="1" stop-color="#060D10"/></radialGradient></defs><rect width="320" height="180" fill="url(#g)"/></svg>')}`;

const CTX: Record<Exclude<Room, 'photos'>, MakeContext> = {
  fabula: { source: 'fabula', label: 'Fabula · “Harbor Lights” cut', aspect: '16:9', refImageUrl: clip14, refLabel: 'clip 14', placeTarget: 'V2 at 00:00' },
  chora: { source: 'chora', label: 'Chora · Sunday Set', key: 'D minor', bpm: 92, bars: 8, placeTarget: 'the pad track at bar 9' },
  aria: { source: 'aria', label: 'Aria' },
};

const btn = 'h-10 px-4 rounded-xl border border-white/[0.14] text-sm hover:bg-white/[0.06]';

function Placed({ items }: { items: MakeOutput[] }) {
  return (
    <div id="placed" className="flex gap-2 items-center min-h-[56px]">
      {items.length === 0 && <span className="text-xs text-white/40">Nothing placed yet</span>}
      {items.map((o, i) => o.mime.startsWith('audio')
        ? <audio key={i} src={o.url} controls className="h-9" />
        : <img key={i} src={o.url} alt={`Placed result ${i + 1}`} className="h-14 rounded-md" />)}
    </div>
  );
}

function FabulaRoom({ placed, open }: { placed: MakeOutput[]; open: (s: 'thread' | 'bar') => void }) {
  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 grid grid-cols-[1fr_minmax(0,560px)_1fr] items-center p-6">
        <div />
        <img src={clip14} alt="Clip 14, selected" className="w-full rounded-lg ring-2 ring-[#C4B5FD]" />
        <div className="flex flex-col gap-2 items-start pl-6">
          <button type="button" className={btn} onClick={() => open('thread')}>Make…</button>
          <button type="button" className={btn} onClick={() => open('bar')}>Spark Bar (Alt+Space)</button>
        </div>
      </div>
      <div className="border-t border-white/10 p-4 flex flex-col gap-2 text-sm">
        <div className="flex gap-3 items-center"><span className="w-10 text-white/50">V2</span><Placed items={placed} /></div>
        <div className="flex gap-3 items-center"><span className="w-10 text-white/50">V1</span><div className="h-10 flex-1 rounded bg-[#2C3F63]" /><div className="h-10 w-48 rounded bg-[#3B2A63] ring-2 ring-[#C4B5FD]" title="clip 14" /></div>
      </div>
    </div>
  );
}

function ChoraRoom({ placed, onDrop, open }: { placed: MakeOutput[]; onDrop: (o: MakeOutput) => void; open: (s: 'thread' | 'bar') => void }) {
  const [over, setOver] = useState(false);
  const tracks = ['Drums', 'Bass', 'Keys', 'Vocal lead'];
  return (
    <div className="h-full flex flex-col">
      <div className="h-12 border-b border-white/10 px-6 flex items-center gap-6 text-sm"><b>Chora</b><span>Sunday Set · 92 BPM · D minor</span>
        <span className="ml-auto flex gap-2"><button type="button" className={btn} onClick={() => open('thread')}>Make…</button><button type="button" className={btn} onClick={() => open('bar')}>Spark Bar (Alt+Space)</button></span></div>
      <div className="flex flex-col">
        {tracks.map((t, i) => (
          <div key={t} className="h-16 border-b border-white/[0.06] grid grid-cols-[180px_1fr] items-center">
            <span className="px-4 text-sm">{t}</span><div className="h-10 rounded mx-4" style={{ width: `${40 + i * 12}%`, background: ['#3B2A63', '#2C3F63', '#3F2C55', '#5A2C52'][i] }} />
          </div>
        ))}
        <div data-testid="pad-track" onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); const raw = e.dataTransfer.getData(MAKE_DRAG_TYPE); const url = raw ? JSON.parse(raw).url : e.dataTransfer.getData('text/uri-list'); if (url) onDrop({ url, mime: 'audio/wav', stepId: 'drop', where: 'local' }); }}
          className={`h-20 border-b border-white/[0.06] grid grid-cols-[180px_1fr] items-center ${over ? 'bg-[#8B5CF6]/15' : ''}`}>
          <span className="px-4 text-sm">Pad {placed.length ? '' : '(empty)'}</span>
          <div className="mx-4 rounded border-2 border-dashed border-[#C4B5FD]/60 min-h-[56px] px-2 flex items-center"><Placed items={placed} /></div>
        </div>
      </div>
    </div>
  );
}

function Lab() {
  const [room, setRoom] = useState<Room>('fabula');
  const [device, setDevice] = useState<'desktop' | 'web'>('desktop');
  const [placed, setPlaced] = useState<Record<string, MakeOutput[]>>({});
  const [toast, setToast] = useState('');
  const history = useMemo(() => memoryHistory(), []);
  const engine = useMemo(() => labEngine(device === 'desktop' ? PC_CAPS : NO_LOCAL, history), [device, history]);

  const put = (r: string) => (outs: MakeOutput[]) => setPlaced(p => ({ ...p, [r]: [...(p[r] ?? []), ...outs] }));
  const reqFor = (r: Exclude<Room, 'photos'>, surface: 'thread' | 'bar'): MakeOpenRequest => ({
    context: CTX[r], surface, onUse: put(r), useLabel: r === 'fabula' ? 'Add to bin' : r === 'chora' ? 'Add to track' : 'Save',
  });
  useEffect(() => { if (room !== 'photos') registerMakeRoom(reqFor(room, 'bar')); }, [room]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const tab = (r: Room, label: string) => (
    <button key={r} type="button" aria-pressed={room === r} onClick={() => setRoom(r)}
      className={`h-9 px-4 rounded-full text-sm ${room === r ? 'bg-white text-black' : 'text-white/70 hover:bg-white/10'}`}>{label}</button>
  );

  return (
    <MakeEngineProvider engine={engine} key={device}>
      <div className="h-full flex flex-col">
        <header className="h-14 shrink-0 border-b border-white/10 px-5 flex items-center gap-3">
          <b className="mr-2">Plajah Make lab</b>
          <nav className="flex gap-1">{tab('photos', 'Photos › Made')}{tab('fabula', 'Fabula')}{tab('chora', 'Chora')}{tab('aria', 'Aria')}</nav>
          <div role="group" aria-label="Device" className="ml-auto flex gap-1 rounded-full bg-white/[0.06] p-1 text-xs">
            <button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')} className={`h-7 px-3 rounded-full ${device === 'desktop' ? 'bg-white/15' : 'text-white/60'}`}>Desktop app (GPU)</button>
            <button type="button" aria-pressed={device === 'web'} onClick={() => setDevice('web')} className={`h-7 px-3 rounded-full ${device === 'web' ? 'bg-white/15' : 'text-white/60'}`}>Web browser</button>
          </div>
        </header>
        <div className="flex-1 min-h-0">
          {room === 'photos' && <MakeGallery onStartProject={(t, _o, r) => setToast(`Started a ${t} project from “${r.title}” (lab)`)} />}
          {room === 'fabula' && <FabulaRoom placed={placed.fabula ?? []} open={s => openMake(reqFor('fabula', s))} />}
          {room === 'chora' && <ChoraRoom placed={placed.chora ?? []} onDrop={o => put('chora')([o])} open={s => openMake(reqFor('chora', s))} />}
          {room === 'aria' && <MakeThread key={device} ctx={CTX.aria} onUse={put('aria')} useLabel="Save" />}
        </div>
        {toast && <div role="status" className="fixed bottom-6 left-1/2 -translate-x-1/2 rounded-xl bg-white text-black px-4 py-2 text-sm">{toast}</div>}
        <MakeDock />
      </div>
    </MakeEngineProvider>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
