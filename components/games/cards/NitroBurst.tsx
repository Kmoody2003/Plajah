// Nitro mode extras: the header toggle and the win burst (confetti + title slam). The motion itself lives in
// nitro.css and switches on with a `.nitro` class on the table shell.
import React, { useEffect, useMemo, useState } from 'react';
import { Zap } from 'lucide-react';
import './nitro.css';

export function NitroToggle({ on, onChange }: { on: boolean; onChange(on: boolean): void }) {
  return (
    <button type="button" onClick={() => onChange(!on)} aria-pressed={on} data-testid="nitro-toggle" title={on ? 'Nitro mode on' : 'Nitro mode: more motion and energy'}
      className="tap-chip nitro-btn inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-black/40 px-2.5 py-1 text-xs font-black uppercase tracking-wide text-amber-100 hover:bg-black/60">
      <Zap size={14} className={on ? 'fill-current' : ''} /><span className="hidden sm:inline">Nitro</span>
    </button>
  );
}

const COLORS = ['#ffd166', '#ff7a2e', '#ff3d6e', '#7cf2ff', '#b18cff', '#fff3c4'];

/** Plays once each time `fire` changes to a new non-empty value (e.g. a match id + result). */
export function NitroBurst({ fire, title }: { fire: string; title: string }) {
  const [shown, setShown] = useState('');
  useEffect(() => {
    if (!fire) return;
    setShown(fire);
    const h = setTimeout(() => setShown(''), 2600);
    return () => clearTimeout(h);
  }, [fire]);
  const bits = useMemo(() => Array.from({ length: 46 }, (_, i) => {
    const r = (k: number) => { const x = Math.sin((i + 1) * 91.7 + k * 47.3) * 9973.1; return x - Math.floor(x); };
    return { '--x': `${r(1) * 100}%`, '--c': COLORS[i % COLORS.length], '--d': `${1.4 + r(2) * 1.2}s`, '--w': `${r(3) * 0.35}s`, '--dx': `${(r(4) - 0.5) * 30}vw`, '--r': `${(r(5) - 0.5) * 1440}deg` } as React.CSSProperties;
  }), []);
  if (!shown) return null;
  return (
    <div className="nitro-burst" key={shown} aria-hidden="true" data-testid="nitro-burst">
      <div className="nitro-burst-flash" />
      {bits.map((st, i) => <span key={i} className="nitro-bit" style={st} />)}
      <div className="nitro-burst-title">{title}</div>
    </div>
  );
}
