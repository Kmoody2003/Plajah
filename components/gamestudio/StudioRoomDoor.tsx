// A Game Studio room that isn't fully built yet: what it will do, the steps a person will take, and
// which of our own pipeline tools move into it (services/gamestudio/rooms.ts). Honest about status,
// so the Studio always shows the whole suite it is becoming.

import React from 'react';
import { ArrowRight, Wrench } from 'lucide-react';
import { studioRoom, type StudioRoomId } from '../../services/gamestudio/rooms';

type Level = 'simple' | 'pro';
const C = { panel: '#15131d', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.88)', dim: 'rgba(255,255,255,.52)', accent: '#38bdf8' };
const STATUS = { live: { label: 'Open', color: '#4ade80' }, building: { label: 'Being built now', color: '#fcd34d' }, planned: { label: 'Coming next', color: '#a5b4fc' } } as const;

export function StudioRoomDoor({ id, level, onGo }: { id: StudioRoomId; level: Level; onGo: (id: StudioRoomId) => void }) {
  const r = studioRoom(id);
  const st = STATUS[r.status];
  return <div className="flex-1 min-h-0 overflow-auto" data-testid={`gs-room-door-${id}`}>
    <div className="max-w-[760px] mx-auto px-4 py-10">
      <div className="flex items-center gap-2 text-[11px] font-bold tracking-[.18em] uppercase" style={{ color: st.color }}>
        <span className="w-2 h-2 rounded-full" style={{ background: st.color }}/>{st.label}<span style={{ color: C.dim }}>· phase {r.phase}</span>
      </div>
      <h2 className="mt-2 text-[30px] font-black tracking-tight" style={{ fontFamily: 'Outfit, Inter, sans-serif' }}>{r.name}</h2>
      <p className="mt-2 text-[15.5px] leading-relaxed max-w-[62ch]" style={{ color: C.text }}>{r.door[level]}</p>

      <section className="mt-7">
        <h3 className="text-[11px] font-bold tracking-[.16em] uppercase" style={{ color: C.dim }}>How it will work</h3>
        <ol className="mt-3 grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))' }}>
          {r.steps.map((s, i) => <li key={s} className="p-3 rounded-xl flex gap-3" style={{ background: C.panel, border: `1px solid ${C.line}` }}>
            <span className="w-6 h-6 shrink-0 rounded-full grid place-items-center text-[11px] font-black" style={{ background: 'rgba(56,189,248,.16)', color: C.accent }}>{i + 1}</span>
            <span className="text-[13px] leading-snug">{s}</span>
          </li>)}
        </ol>
      </section>

      <section className="mt-6 p-4 rounded-2xl" style={{ background: C.panel, border: `1px solid ${C.line}` }}>
        <h3 className="flex items-center gap-2 text-[12.5px] font-bold"><Wrench size={14} style={{ color: C.accent }}/>{level === 'simple' ? 'Built from the tools that made our games' : 'Pipeline tools moving into this room'}</h3>
        <ul className="mt-2 flex flex-wrap gap-1.5">{r.absorbs.map(a => <li key={a} className="text-[12px] px-2.5 py-1 rounded-full" style={{ background: 'rgba(255,255,255,.05)', border: `1px solid ${C.line}`, color: C.text }}>{a}</li>)}</ul>
      </section>

      {id === 'look' && <button onClick={() => onGo('world')} className="mt-5 h-9 px-4 rounded-xl text-[13px] font-semibold flex items-center gap-2" style={{ background: 'rgba(56,189,248,.14)', border: `1px solid ${C.accent}` }} data-testid="gs-door-go-world">Brightness is in World today<ArrowRight size={14}/></button>}
    </div>
  </div>;
}
