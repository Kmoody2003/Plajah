// ArtistEventsList: upcoming shows for an artist page. Plajah events lead (ticketed in-app), then
// concerts found elsewhere, so Music Locker artists who aren't on Plajah or Audius still show dates.
import React, { useEffect, useState } from 'react';
import { CalendarDays, MapPin, Ticket, ExternalLink } from 'lucide-react';
import {
  fetchPlajahArtistShows, fetchFoundConcerts, mergeShows, concertSearchLinks, type ArtistShow,
} from '../../services/chora/artistEvents';
import { navigateApp } from '../../services/hostEventsService';

const display: React.CSSProperties = { fontFamily: "'Outfit', var(--font-display), sans-serif" };
const card: React.CSSProperties = { borderRadius: 24, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.09)' };

interface Props {
  artistName: string;
  /** Plajah uid when the artist is on Plajah: their own events lead. */
  artistUid?: string;
  /** The artist is in this listener's collection (Locker, saved or followed). */
  inCollection?: boolean;
  /** Called once loaded, with how many shows were found (for tab badges). */
  onCount?: (n: number) => void;
}

const ArtistEventsList: React.FC<Props> = ({ artistName, artistUid, inCollection, onCount }) => {
  const [shows, setShows] = useState<ArtistShow[] | null>(null);
  useEffect(() => {
    let alive = true;
    setShows(null);
    Promise.all([
      fetchPlajahArtistShows({ uid: artistUid, name: artistName }),
      fetchFoundConcerts(artistName),
    ]).then(([mine, found]) => {
      if (!alive) return;
      const merged = mergeShows(mine, found.shows);
      setShows(merged);
      onCount?.(merged.length);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artistName, artistUid]);

  const links = concertSearchLinks(artistName);
  const plajahCount = shows?.filter(s => s.source === 'plajah').length ?? 0;

  return (
    <section aria-label={`${artistName} live`} className="flex flex-col gap-4 normal-case text-white" style={{ fontFamily: 'Inter, sans-serif' }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-xl" style={{ ...display, fontWeight: 800 }}>{inCollection ? `${artistName} live, from your collection` : `${artistName} live`}</h3>
        {shows && shows.length > 0 && (
          <span className="text-xs text-white/55">{plajahCount ? `${plajahCount} on Plajah · ` : ''}{shows.length - plajahCount} found elsewhere</span>
        )}
      </div>

      {shows === null && <p className="m-0 text-sm text-white/55" role="status">Looking for shows…</p>}

      {shows && shows.length > 0 && (
        <ul className="m-0 p-0 list-none flex flex-col gap-2">
          {shows.map(s => {
            const d = new Date(s.date);
            const inner = (
              <>
                <span className="shrink-0 w-14 h-14 rounded-2xl flex flex-col items-center justify-center"
                  style={s.source === 'plajah' ? { background: 'linear-gradient(135deg,#6B0099,#D40055)' } : { background: 'rgba(255,140,0,0.14)', border: '1px solid rgba(255,140,0,0.25)' }}>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-white/85">{d.toLocaleDateString('en-US', { month: 'short' })}</span>
                  <span className="text-lg font-black leading-none">{d.getDate()}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold truncate">{s.title}</span>
                  <span className="flex items-center gap-1.5 mt-1 text-xs text-white/60 min-w-0">
                    <MapPin size={12} className="shrink-0" aria-hidden="true" />
                    <span className="truncate">{[s.venue, s.city, s.country].filter(Boolean).join(' · ')}</span>
                  </span>
                </span>
                <span className="shrink-0 inline-flex items-center h-6 px-2.5 rounded-full text-[11px] font-semibold"
                  style={s.source === 'plajah' ? { background: 'rgba(107,0,153,0.22)', color: '#D0BCFF' } : { background: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.7)' }}>
                  {s.source === 'plajah' ? 'Tickets on Plajah' : s.source === 'ticketmaster' ? 'Ticketmaster' : 'Bandsintown'}
                </span>
                {s.source === 'plajah' ? <Ticket size={16} className="shrink-0 text-white/60" aria-hidden="true" /> : <ExternalLink size={14} className="shrink-0 text-white/50" aria-hidden="true" />}
              </>
            );
            const cls = 'w-full flex items-center gap-3 p-3 rounded-2xl text-left hover:bg-white/[0.05] transition-colors';
            return (
              <li key={s.id} style={card}>
                {s.source === 'plajah' && s.eventId
                  ? <button type="button" className={cls} onClick={() => navigateApp('EVENT_DETAIL', { eventId: s.eventId })}>{inner}</button>
                  : <a className={cls} href={s.url} target="_blank" rel="noopener noreferrer">{inner}</a>}
              </li>
            );
          })}
        </ul>
      )}

      {shows && shows.length === 0 && (
        <div className="p-6 flex flex-col items-center text-center gap-2" style={card}>
          <CalendarDays size={32} className="text-white/40" aria-hidden="true" />
          <p className="m-0 text-sm font-semibold">No upcoming shows listed yet</p>
          <p className="m-0 text-xs text-white/55">Plajah events show here first. You can also check the ticket sites:</p>
        </div>
      )}

      {shows && (
        <div className="flex flex-wrap gap-2">
          {links.map(l => (
            <a key={l.label} href={l.url} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-[34px] px-3.5 rounded-full text-[13px] font-semibold text-white/85 hover:text-white hover:bg-white/10"
              style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.09)' }}>
              {l.label} <ExternalLink size={12} aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
    </section>
  );
};

export default ArtistEventsList;
