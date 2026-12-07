// JourneyBuilder: "The Dial" on Chora's Radio tab. Seed a journey from a song, an artist or a
// feeling, pick its shape, see the energy curve (lilac = Plajah Chora, cyan = Audius), then play it.
import React, { useState } from 'react';
import { Play, Loader2, Radio as RadioIcon } from 'lucide-react';
import type { Album } from '../../types';
import { useGlobalPlayerState } from '../../contexts/GlobalPlayerContext';
import { buildSeedJourney, journeyAlbum, type Journey } from '../../services/chora/discoverCuration';
import type { JourneyShape } from '../../services/chora/journeyShape';
import EnergyCurve, { PLAJAH_DOT, AUDIUS_DOT } from './EnergyCurve';

const display: React.CSSProperties = { fontFamily: "'Outfit', var(--font-display), sans-serif" };
const SHAPES: Array<{ id: JourneyShape; label: string }> = [
  { id: 'build', label: 'Build up' }, { id: 'steady', label: 'Steady' }, { id: 'wind', label: 'Wind down' }, { id: 'surprise', label: 'Surprise me' },
];
const SUGGESTIONS = ['Rainy Sunday', 'Detroit hip-hop', 'Neo soul', 'Late night house', 'Gospel'];

const JourneyBuilder: React.FC<{ albums: Album[]; onSelectAlbum: (a: Album) => void }> = ({ albums, onSelectAlbum }) => {
  const { playTrack } = useGlobalPlayerState();
  const [seed, setSeed] = useState('');
  const [shape, setShape] = useState<JourneyShape>('build');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [journey, setJourney] = useState<Journey | null>(null);

  const tune = async (text = seed) => {
    const q = text.trim();
    if (!q) { setError('Type a song, an artist or a feeling first.'); return; }
    setError(''); setBusy(true); setSeed(q);
    try {
      const j = await buildSeedJourney(q, albums, shape);
      if (!j.items.length) { setError('Nothing matched that yet. Try an artist or a genre.'); setJourney(null); return; }
      setJourney(j);
      const album = journeyAlbum(j);
      playTrack(album.tracks[0], album, 'LIBRARY');
    } catch (err) {
      console.error('[Chora] seed journey failed:', err);
      setError("Couldn't build that journey just now. Try again.");
    } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="chora-dial" className="normal-case text-white p-5 sm:p-8 lg:p-10 flex flex-col gap-5"
      style={{ borderRadius: 36, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.09)', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ ...display, fontWeight: 700, fontSize: 12, letterSpacing: '0.45em', color: '#FF8C00' }}>THE DIAL</div>
      <h2 id="chora-dial" className="m-0" style={{ ...display, fontWeight: 900, fontSize: 'clamp(32px, 5vw, 60px)', lineHeight: 0.92, letterSpacing: '-0.04em' }}>Start a journey from anything</h2>

      <form className="flex flex-col sm:flex-row gap-3" onSubmit={e => { e.preventDefault(); tune(); }}>
        <label className="flex-1 flex items-center gap-3 h-[60px] px-5" style={{ borderRadius: 16, background: 'rgba(255,255,255,0.07)', border: `1px solid ${error ? '#EF4444' : 'rgba(255,255,255,0.15)'}` }}>
          <RadioIcon size={20} className="text-white/60 shrink-0" aria-hidden="true" />
          <span className="sr-only">Seed a journey</span>
          <input value={seed} onChange={e => { setSeed(e.target.value); if (error) setError(''); }} placeholder="A song, an artist, or a feeling like rainy Sunday"
            className="flex-1 bg-transparent border-0 outline-none text-white text-[17px] placeholder:text-white/40" />
        </label>
        <button type="submit" disabled={busy} className="h-[60px] px-8 rounded-full text-white font-bold text-[17px] inline-flex items-center justify-center gap-2 disabled:opacity-60"
          style={{ ...display, background: 'linear-gradient(135deg, #6B0099 0%, #D40055 100%)', boxShadow: '0 6px 22px rgba(212,0,85,0.34)' }}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Play size={16} fill="currentColor" />} Tune in
        </button>
      </form>
      {error && <p role="alert" className="m-0 -mt-2 text-[13px] text-[#EF4444]">{error}</p>}
      <div className="flex flex-wrap gap-2 -mt-1">
        {SUGGESTIONS.map(s => (
          <button key={s} type="button" onClick={() => tune(s)} className="h-[34px] px-3.5 rounded-full text-[13px] font-semibold text-white/80 hover:text-white"
            style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.09)' }}>{s}</button>
        ))}
      </div>

      <div className="p-5 sm:p-6 flex flex-col gap-3" style={{ borderRadius: 24, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[15px]" style={{ ...display, fontWeight: 700 }}>
            {journey ? `${journey.title} · ${journey.minutes} min` : 'Journey shape'}
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Journey shape">
            {SHAPES.map(s => {
              const on = shape === s.id;
              return <button key={s.id} type="button" aria-pressed={on} onClick={() => setShape(s.id)}
                className="h-[34px] px-3.5 rounded-full text-[13px] font-bold" style={{ ...display, ...(on ? { background: '#fff', color: '#020202' } : { background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.09)', color: '#fff' }) }}>{s.label}</button>;
            })}
          </div>
        </div>
        <EnergyCurve shape={journey && journey.shape === shape ? journey.shape : shape} items={journey && journey.shape === shape ? journey.items : undefined} count={12} aspect={7} />
        <div className="flex flex-wrap items-center gap-4 text-xs text-white/70">
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: PLAJAH_DOT }} />Plajah Chora{journey ? ` · ${journey.nativeCount}` : ''}</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: AUDIUS_DOT }} />Audius{journey ? ` · ${journey.audiusCount}` : ''}</span>
          <span>Plajah artists lead, matched on tempo, mood and genre</span>
          {journey && <button type="button" onClick={() => onSelectAlbum(journeyAlbum(journey))} className="ml-auto font-bold text-[#FF8C00] hover:text-[#ffb04d]" style={display}>See the songs</button>}
        </div>
        {journey && journey.shape !== shape && (
          <button type="button" onClick={() => tune(journey.title)} className="self-start text-[13px] font-bold text-[#FF8C00]" style={display}>Rebuild “{journey.title}” with this shape</button>
        )}
      </div>
    </section>
  );
};

export default JourneyBuilder;
