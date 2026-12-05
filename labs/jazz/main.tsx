// The Live TV+ player for 8.9 Blue Lantern, with a picker to jump to any tune of the hour.
//   npm run lab:jazz  ->  http://127.0.0.1:3343/      ?style=bebop   start at the first tune of a stop
import React, { useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import JazzPlayer from '../../components/tv/JazzPlayer';
import { JAZZ_STYLES, planHour, tuneStartMs } from '../../services/jazz';

const q = new URLSearchParams(location.search);
const hour = Math.floor(Date.now() / 3_600_000);
const tunes = planHour(hour);

function Lab() {
  const [muted, setMuted] = useState(false);
  const first = tunes.find((t) => t.plan.style === q.get('style')) ?? null;
  const [jump, setJump] = useState<{ at: number; n: number }>({ at: first ? tuneStartMs(first) : Date.now(), n: 0 });
  const since = useRef(performance.now());
  const clock = useMemo(() => () => jump.at + (performance.now() - since.current), [jump]);
  const go = (ms: number) => { since.current = performance.now(); setJump((j) => ({ at: ms, n: j.n + 1 })); };
  const button = 'px-2.5 py-1 rounded-full bg-black/70 border border-white/15 text-[12px] text-white';
  return (
    <div className="fixed inset-0 bg-black">
      <JazzPlayer key={jump.n} muted={muted} clock={clock} />
      <div className="absolute top-14 left-6 flex gap-2 z-50">
        <select className={button} value="" onChange={(e) => go(tuneStartMs(tunes[Number(e.target.value)]) + 1)}>
          <option value="">Jump to a tune…</option>
          {tunes.map((t, i) => (
            <option key={i} value={i}>
              {String(Math.floor(t.startSec / 60)).padStart(2, '0')}:{String(Math.floor(t.startSec % 60)).padStart(2, '0')} · {t.plan.style === 'intermission' ? 'Intermission' : JAZZ_STYLES[t.plan.style].stop} · {t.plan.title}
            </option>
          ))}
        </select>
        <button className={button} onClick={() => go(Date.now())}>Live</button>
        <button className={button} onClick={() => setMuted((m) => !m)}>{muted ? 'Sound on' : 'Mute'}</button>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
