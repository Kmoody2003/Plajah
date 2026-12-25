// The Parlor and board games on a table inside another place (/?venueTable=train|club): Apex's observation car and its Blue Lantern booths open this page as a see-through
// layer over its live 3D view. The top of the screen is left clear for the window; every table and solo game is offered. The host sends what is
// outside (line, next stop), and hears back when the player looks round, puts the game aside or leaves.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, Hand, X } from 'lucide-react';
import TableGame from './TableGame';
import { SOLO_GAMES } from './SoloTable';
import { TABLE_GAMES } from '../../../services/gamerNet/games/table';
import { setSfxRoom } from '../../../services/gamerNet/sfx/parlorSfx';
import './venueTable.css';

const ART: Record<string, string> = { chess: '♞', checkers: '⛀', dominoes: '🁫', spades: '♠', euchre: '♣', bidwhist: '♦', tunk: '🃏', holdem: '♠', hearts: '♥' };
const GAMES = [...Object.values(TABLE_GAMES).map(g => ({ id: g.id, title: g.title, glyph: ART[g.id] ?? '★' })), ...Object.entries(SOLO_GAMES).map(([id, g]) => ({ id, title: g.title, glyph: g.glyph }))];
const tell = (m: Record<string, unknown>) => { if (window.parent !== window) window.parent.postMessage({ type: 'plajah-ride', ...m }, '*'); };

export default function VenueTable({ venue, game }: { venue: string; game?: string }) {
  const [id, setId] = useState(() => (GAMES.some(g => g.id === game) ? game! : ''));
  const [aside, setAside] = useState(false);
  const [info, setInfo] = useState<{ line: string; text: string; act?: { id: string; label: string } | null } | null>(null);
  const put = useCallback((out: boolean, say = true) => { setAside(out); if (say) tell({ do: 'aside', out }); }, []);
  useEffect(() => {
    document.documentElement.classList.add('venue-page'); setSfxRoom(venue === 'club' ? 'blue-lantern-club' : 'midnight-express');
    const hear = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const m = e.data as { type?: string; line?: string; text?: string; out?: boolean; act?: { id?: string; label?: string } | null } | null;
      if (m?.type === 'plajah-ride-info') setInfo({ line: String(m.line ?? ''), text: String(m.text ?? ''), act: m.act?.id ? { id: String(m.act.id), label: String(m.act.label ?? '') } : null });
      else if (m?.type === 'plajah-ride-aside') put(!!m.out, false);
    };
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, [role="dialog"]')) return;
      if (e.key === 'v' || e.key === 'V') setAside(a => { tell({ do: 'aside', out: !a }); return !a; });
    };
    addEventListener('message', hear); addEventListener('keydown', key); tell({ do: 'ready' });
    return () => { removeEventListener('message', hear); removeEventListener('keydown', key); document.documentElement.classList.remove('venue-page'); };
  }, [put, venue]);
  const watch = venue === 'club' ? 'Watch the band' : 'Look out';

  // the window gives way when a game needs the room: the table slides up until its last row is on the screen, and no further than a strip of view
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const g = box.current; if (!g || !id) return;
    let gap = -1, raf = 0;
    const fit = () => {
      raf = 0; const head = g.querySelector<HTMLElement>('.parlor-head'); if (!head) return;
      const over = g.scrollHeight - g.clientHeight; if (over <= 1) return;
      if (gap < 0) gap = parseFloat(getComputedStyle(head).marginBottom) || 0;
      const next = Math.max(72, gap - over); if (next < gap) { gap = next; g.style.setProperty('--gap', `${gap}px`); }
    };
    const soon = () => { raf ||= requestAnimationFrame(fit); };
    const again = () => { gap = -1; g.style.removeProperty('--gap'); soon(); };
    let page: Element | null = null;                                                          // the lobby, the game, the result: each gets its own fit
    const sizes = new ResizeObserver(soon), watch = () => { const now = g.querySelector('.parlor-head')?.nextElementSibling ?? null; if (now !== page) { page = now; again(); } sizes.disconnect(); for (const c of g.querySelectorAll('.parlor-touch, .parlor-touch > *')) sizes.observe(c); soon(); };
    const seen = new MutationObserver(watch); seen.observe(g, { childList: true, subtree: true }); watch(); addEventListener('resize', again);
    return () => { sizes.disconnect(); seen.disconnect(); cancelAnimationFrame(raf); removeEventListener('resize', again); g.style.removeProperty('--gap'); };
  }, [id]);

  // a drag on the open window looks round
  const from = useRef<{ x: number; y: number } | null>(null);
  const look = {
    onPointerDown: (e: React.PointerEvent) => { from.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove: (e: React.PointerEvent) => { const f = from.current; if (!f) return; tell({ do: 'look', dx: e.clientX - f.x, dy: e.clientY - f.y }); from.current = { x: e.clientX, y: e.clientY }; },
    onPointerUp: () => { from.current = null; tell({ do: 'rest' }); }, onPointerCancel: () => { from.current = null; tell({ do: 'rest' }); },
  };

  return (
    <div className={`venue-live venue-${venue}${aside ? ' venue-aside' : ''}${id ? '' : ' venue-pick'}`} data-testid="venue-table">
      <div className="vl-window" {...look} aria-hidden="true" />
      <div className="vl-game" ref={box} inert={aside || undefined}>
        {id ? <TableGame key={id} gameId={id} onExit={() => setId('')} /> : (
          <div className="vl-menu">
            <h1>What shall we play?</h1>
            <div className="vl-grid">{GAMES.map(g => <button key={g.id} type="button" onClick={() => setId(g.id)} data-testid={`pick-${g.id}`}><i aria-hidden="true">{g.glyph}</i><span>{g.title}</span></button>)}</div>
          </div>
        )}
      </div>
      <div className="vl-bar">
        {info && <p className="vl-info"><b>{info.line}</b><span>{info.text}</span></p>}
        {info?.act && <button type="button" onClick={() => tell({ do: info.act!.id })} data-testid="venue-act">{info.act.label}</button>}
        {id && <button type="button" onClick={() => put(!aside)} data-testid="venue-look">{aside ? <><Hand size={15} /> Back to the game</> : <><Eye size={15} /> {watch}</>}</button>}
        <button type="button" onClick={() => tell({ do: 'close' })} aria-label="Put the games away"><X size={16} />{!id && ' Put the games away'}</button>
      </div>
    </div>
  );
}
