// Where to play a Parlor or board game: here in the Parlor, at the window table of a train crossing Apex's map, or in a booth at the Blue Lantern with the band on.
// `SpotPicker` is the three pictures; `SpotFrame` opens the place over the app with this game already on the table and brings the player back here when they leave.
// The place says how it is getting on with { type: 'plajah-place', at: 'hello' | 'progress' | 'ready' | 'leave' | 'failed', pct? } (games/apex/src/placeHost.ts).
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, X } from 'lucide-react';
import type { Venue } from '../../../services/gamerNet/cosmetics/catalog';
import { useBackLayer } from '../../../hooks/useBackLayer';
import { VenueBackdrop } from '../cards/VenueBackdrop';
import { inPlace } from './LyingTable';
import './playSpots.css';

export type SpotId = 'train' | 'club';
const ART = '/games/parlor/places';
export const SPOTS: Record<SpotId, { name: string; short: string; line: string; wait: string; url: string; devUrl: string }> = {
  train: { name: 'The Observation Car', short: 'Ride the train', line: 'A window seat across the map', wait: 'Finding you a window seat. The whole map loads for the view, so this takes a little while.', url: '/games/apex/play/region.html?place=train', devUrl: '/region.html?place=train' },
  club: { name: 'Blue Lantern', short: 'Blue Lantern', line: 'A booth, with the band on', wait: 'Your booth is being set.', url: '/games/blue-lantern/play/blue-lantern.html?place=club', devUrl: '/blue-lantern.html?place=club' },
};
/** already at a table inside one of the places: it does not offer to go there again */
export { inPlace };
/** the name over the game: the place you are in, or the room you have picked in the Parlor */
export const spotName = (venue: Venue): string => { if (!inPlace()) return venue.name; const id = new URLSearchParams(location.search).get('venueTable'); return id === 'train' || id === 'club' ? SPOTS[id].name : venue.name; };
/** dev only: Apex's own dev server, so the places can be tried without building them */
const devOrigin = (): string => { try { return import.meta.env.DEV ? localStorage.getItem('parlor.placeOrigin') ?? '' : ''; } catch { return ''; } };
const spotUrl = (spot: SpotId, game: string): string => { const o = devOrigin(), s = SPOTS[spot]; return `${o ? o + s.devUrl : s.url}&game=${encodeURIComponent(game)}&tvorigin=${o ? encodeURIComponent(location.origin) : ''}`; };

export function SpotPicker({ venue, onPick }: { venue: Venue; onPick(id: SpotId): void }) {
  return (
    <section className="spots" aria-label="Where to play" data-testid="spots">
      <h3>Where to play</h3>
      <div className="spots-row">
        <div className="spot spot-here" aria-current="true"><span className="spot-art"><VenueBackdrop venue={venue} /></span><b>The Parlor</b><small>You're here</small></div>
        {(Object.keys(SPOTS) as SpotId[]).map(id => (
          <button key={id} type="button" className="spot" onClick={() => onPick(id)} data-testid={`spot-${id}`}>
            <span className="spot-art"><img src={`${ART}/${id}-tile.webp`} alt="" loading="lazy" draggable={false} /></span><b>{SPOTS[id].short}</b><small>{SPOTS[id].line}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

/** the picker in a small window, for the games that go straight to the cards */
export function SpotDialog({ venue, onPick, onClose }: { venue: Venue; onPick(id: SpotId): void; onClose(): void }) {
  const box = useRef<HTMLDivElement>(null);
  useBackLayer(true, onClose);
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null, key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    box.current?.querySelector<HTMLElement>('.spots button')?.focus(); addEventListener('keydown', key); return () => { removeEventListener('keydown', key); was?.focus?.(); };
  }, [onClose]);
  return createPortal(
    <div className="spots-veil" role="dialog" aria-modal="true" aria-label="Where to play" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="spots-box" ref={box}><button type="button" className="spots-x" onClick={onClose} aria-label="Close"><X size={18} /></button><SpotPicker venue={venue} onPick={onPick} /><p>Going somewhere else starts a new deal.</p></div>
    </div>, document.body);
}

export function SpotButton({ onClick }: { onClick(): void }) {
  return <button type="button" onClick={onClick} data-testid="spots-open" title="Where to play" aria-label="Where to play" className="tap-chip inline-flex items-center gap-1.5 rounded-full border border-amber-300/45 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-100 hover:bg-amber-500/25"><MapPin size={14} /><span className="hidden sm:inline">Places</span></button>;
}

export function SpotFrame({ spot, game, title, onExit }: { spot: SpotId; game: string; title: string; onExit(): void }) {
  const s = SPOTS[spot], frame = useRef<HTMLIFrameElement>(null), [src] = useState(() => spotUrl(spot, game));
  const [state, setState] = useState<'going' | 'there' | 'failed'>('going'), [pct, setPct] = useState(0), heard = useRef(false);
  const exit = useRef(onExit); exit.current = onExit;
  useBackLayer(true, useCallback(() => exit.current(), []));
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = e.data as { type?: string; at?: string; pct?: number } | null; if (m?.type !== 'plajah-place') return;
      heard.current = true;
      if (m.at === 'progress' && Number.isFinite(m.pct)) setPct(p => Math.max(p, Math.min(100, m.pct!)));
      else if (m.at === 'ready') { setState('there'); frame.current.contentWindow?.focus(); } else if (m.at === 'failed') setState(v => (v === 'going' ? 'failed' : v)); else if (m.at === 'leave') exit.current();
    };
    addEventListener('message', hear);
    const quiet = setTimeout(() => { if (!heard.current) setState('failed'); }, 240_000);   // a slow line may still be fetching it; a place that is missing is caught sooner, by onLoad below
    return () => { removeEventListener('message', hear); clearTimeout(quiet); };
  }, []);
  // the page underneath stays as it is, but out of layout and paint while the place runs; it is back in the same frame the place goes
  useLayoutEffect(() => {
    const root = document.getElementById('root'), shown = root?.style.display ?? '', over = document.body.style.overflow; if (root) root.style.display = 'none'; document.body.style.overflow = 'hidden';
    return () => { if (root) root.style.display = shown; document.body.style.overflow = over; };
  }, []);
  return createPortal(
    <div className="spot-frame" data-testid="spot-frame" data-state={state}>
      {state !== 'failed' && <iframe ref={frame} src={src} title={`${title} · ${s.name}`} allow="autoplay; fullscreen; gamepad; clipboard-write" onLoad={() => setTimeout(() => { if (!heard.current) setState('failed'); }, 3000)} />}   {/* loaded and silent: the place is not in this build */}
      <div className={`spot-cover${state === 'there' ? ' spot-gone' : ''}`} inert={state === 'there' || undefined}>
        <img src={`${ART}/${spot}.webp`} alt="" />
        <div className="spot-words" role="status">
          <h2>{s.name}</h2>
          <p>{state === 'failed' ? 'We couldn\'t open this one just now. Your game is still here in the Parlor.' : s.wait}</p>
          {state !== 'failed' && <div className={`spot-bar${pct ? '' : ' spot-run'}`} aria-hidden="true"><i style={pct ? { width: `${pct}%` } : undefined} /></div>}
          <button type="button" onClick={onExit} data-testid="spot-back">{state === 'failed' ? 'Back to the Parlor' : 'Stay in the Parlor'}</button>
        </div>
      </div>
    </div>, document.body);
}
