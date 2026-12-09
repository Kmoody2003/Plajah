// ChoraDiscover: the Discover home ("The Crate"). One built-for-you journey, moments, featured
// playlists, genre charts, artist pairings and the whole of music on Plajah, drawing on BOTH libraries.
// Curation rule: Plajah Chora artists are always in and lead; Audius brings variety and depth.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Loader2, ChevronRight } from 'lucide-react';
import type { Album, Playlist, UserProfile } from '../../types';
import type { ArchiveTrack } from '../../services/archiveContentService';
import type { AudiusPlaylist } from '../../services/audiusService';
import { audiusTrackToNativeAlbum } from '../../services/audiusService';
import { useGlobalPlayerState } from '../../contexts/GlobalPlayerContext';
import { getTasteVector } from '../../services/tasteService';
import {
  allMoments, setAudiusAllowed, buildHeroJourney, buildMomentJourney, journeyAlbum, pairArtists, fetchChart, rememberChart,
  CHART_GENRES, type Journey, type Moment, type ChartKind, type ArtistPairing,
} from '../../services/chora/discoverCuration';
import { chartMovement, mixShelf, plajahShareFor } from '../../services/chora/journeyShape';
import EnergyCurve, { PLAJAH_DOT, AUDIUS_DOT } from './EnergyCurve';
import { PlaylistCardActions } from './PlaylistActions';
import { playlistAsAlbum, requestListenTogether } from '../../services/chora/playlistShare';

const GRAD_BRAND = 'linear-gradient(135deg, #6B0099 0%, #D40055 100%)';
const GLOW_BRAND = '0 6px 22px rgba(212,0,85,0.34)';
const GLASS = 'rgba(255,255,255,0.04)';
const BORDER = '1px solid rgba(255,255,255,0.09)';
const display: React.CSSProperties = { fontFamily: "'Outfit', var(--font-display), sans-serif" };

export type DiscoverTab = 'PLAJAH' | 'RADIO' | 'VAULT' | 'MY_LIBRARY' | 'MIXES';

interface Props {
  albums: Album[];
  userProfile?: UserProfile | null;
  curatedPlaylists: Playlist[];
  audiusPlaylists: AudiusPlaylist[];
  onSelectAlbum: (album: Album) => void;
  onVisitUser: (uid: string, tab?: any) => void;
  onPlayAudiusPlaylist: (pl: AudiusPlaylist) => void;
  onOpenTab: (tab: DiscoverTab) => void;
  onOpenConservatory: () => void;
  onNavigate?: (view: string) => void;
  /** Audius is on unless a signed-in listener turned it off in Settings. Remount (key) on change. */
  audiusOn?: boolean;
}

const Eyebrow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ ...display, fontWeight: 700, fontSize: 11, letterSpacing: '0.42em', color: '#FF8C00', textTransform: 'uppercase' }}>{children}</div>
);
const H2: React.FC<{ children: React.ReactNode; id?: string }> = ({ children, id }) => (
  <h2 id={id} className="m-0 text-white" style={{ ...display, fontWeight: 800, fontSize: 'clamp(22px, 2.4vw, 28px)', letterSpacing: '-0.02em' }}>{children}</h2>
);
const SourceChip: React.FC<{ native: boolean; children?: React.ReactNode }> = ({ native, children }) => (
  <span className="inline-flex items-center h-6 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap"
    style={native ? { background: 'rgba(107,0,153,0.22)', color: PLAJAH_DOT } : { background: 'rgba(0,218,243,0.14)', color: AUDIUS_DOT }}>
    {children ?? (native ? 'Plajah Chora' : 'Audius')}
  </span>
);

const ChoraDiscover: React.FC<Props> = ({
  albums, userProfile, curatedPlaylists, audiusPlaylists, onSelectAlbum, onVisitUser, onPlayAudiusPlaylist,
  onOpenTab, onOpenConservatory, onNavigate, audiusOn = true,
}) => {
  setAudiusAllowed(audiusOn); // before any effect fetches; the module guards every Audius call
  const { playTrack } = useGlobalPlayerState();
  const nativeAlbums = useMemo(() => albums.filter(a => !(a.ownerId || '').startsWith('audius:')), [albums]);
  const share = useMemo(() => plajahShareFor(nativeAlbums.reduce((s, a) => s + (a.tracks?.length || 0), 0)), [nativeAlbums]);

  const playJourney = (j: Journey) => {
    if (!j.items.length) return;
    const album = journeyAlbum(j);
    playTrack(album.tracks[0], album, 'LIBRARY');
  };

  // ── Hero: the built-for-you journey ──
  const [hero, setHero] = useState<Journey | null>(null);
  const heroStarted = useRef(false);
  useEffect(() => {
    if (heroStarted.current || !albums.length) return;
    heroStarted.current = true;
    (async () => {
      const taste = await getTasteVector().catch(() => null);
      const tasteGenres = taste ? (Object.entries(taste.genres) as Array<[string, number]>).filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).map(([g]) => g) : [];
      setHero(await buildHeroJourney(albums, tasteGenres).catch(() => null));
    })();
  }, [albums]);

  // ── Moments ──
  const moments = useMemo(() => allMoments(), []);
  const [momentBusy, setMomentBusy] = useState<string | null>(null);
  const playMoment = async (m: Moment) => {
    if (momentBusy) return;
    setMomentBusy(m.id);
    try { playJourney(await buildMomentJourney(m, albums)); }
    catch (err) { console.error('[Chora] moment journey failed:', err); }
    finally { setMomentBusy(null); }
  };

  // ── Featured playlists: Plajah staff picks lead, Audius playlists for depth ──
  type Shelf = { key: string; id: string; title: string; artist: string; sub: string; cover?: string; native: boolean; open: () => void };
  const featured: Shelf[] = useMemo(() => {
    const native: Shelf[] = curatedPlaylists.map(pl => ({
      key: `pl:${pl.id}`, id: pl.id, title: pl.title, artist: pl.authorName || 'Curator', sub: pl.authorName ? `by ${pl.authorName}` : 'Plajah pick', cover: pl.coverImage || pl.coverUrl, native: true,
      open: () => onSelectAlbum(playlistAsAlbum(pl)),
    }));
    const audius: Shelf[] = audiusPlaylists.map(pl => ({
      key: `apl:${pl.id}`, id: `audius:album:${pl.id}`, title: pl.title, artist: pl.curator, sub: `${pl.curator} · ${pl.trackCount} songs`, cover: pl.artworkUrl, native: false, open: () => onPlayAudiusPlaylist(pl),
    }));
    return mixShelf(native, audius, share, 10);
  }, [curatedPlaylists, audiusPlaylists, share, onSelectAlbum, onPlayAudiusPlaylist]);

  // ── Charts ──
  const [chartGenre, setChartGenre] = useState('All');
  const [chartKind, setChartKind] = useState<ChartKind>('top');
  const [chart, setChart] = useState<ArchiveTrack[]>([]);
  const [chartPrev, setChartPrev] = useState<string[]>([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [pairPool, setPairPool] = useState<ArchiveTrack[]>([]);
  const [pairsLoaded, setPairsLoaded] = useState(false);
  useEffect(() => {
    let alive = true;
    setChartLoading(true);
    fetchChart(chartGenre, chartKind, 10).then(tracks => {
      if (!alive) return;
      setChart(tracks);
      setChartPrev(rememberChart(`${chartKind}:${chartGenre}`, tracks.map(t => t.id)));
      setChartLoading(false);
      if (chartGenre === 'All' && chartKind === 'top') setPairPool(p => (p.length ? p : tracks));
    });
    return () => { alive = false; };
  }, [chartGenre, chartKind]);
  const movement = useMemo(() => (chartPrev.length ? chartMovement(chart.map(t => t.id), chartPrev) : chart.map(() => 0)), [chart, chartPrev]);
  const playChartTrack = (t: ArchiveTrack) => { const a = audiusTrackToNativeAlbum(t); onSelectAlbum(a); playTrack(a.tracks[0], a, 'LIBRARY'); };

  // ── Artist pairings: widen the Audius pool with a few genre charts ──
  useEffect(() => {
    let alive = true;
    Promise.all(['Hip-Hop/Rap', 'R&B/Soul', 'Electronic', 'Pop'].map(g => fetchChart(g, 'top', 15)))
      .then(rs => { if (alive) setPairPool(p => [...p, ...rs.flat()]); })
      .finally(() => { if (alive) setPairsLoaded(true); });
    return () => { alive = false; };
  }, []);
  const pairings: ArtistPairing[] = useMemo(() => (pairPool.length ? pairArtists(albums, pairPool, 3) : []), [albums, pairPool]);

  const nav = (view: string) => onNavigate?.(view);

  return (
    <div className="px-4 sm:px-6 lg:px-12 pt-6 pb-4 normal-case text-white flex flex-col gap-10" style={{ fontFamily: 'Inter, sans-serif' }}>

      {/* ── Built for you ── */}
      <section aria-label="Built for you" className="grid gap-6 lg:gap-10 items-center p-5 sm:p-8 lg:p-9"
        style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', borderRadius: 36, background: GLASS, border: BORDER }}>
        <div className="grid grid-cols-2 gap-1.5 overflow-hidden aspect-square w-full max-w-[340px]" style={{ borderRadius: 24 }}>
          {[0, 1, 2, 3].map(i => {
            const it = hero?.items.filter((x, k, arr) => arr.findIndex(y => (y.album.coverImage || y.track.albumCover) === (x.album.coverImage || x.track.albumCover)) === k)[i];
            const src = it ? (it.track.albumCover || it.album.coverImage) : '';
            return src
              ? <img key={i} src={src} alt="" loading="lazy" className="w-full h-full object-cover" />
              : <div key={i} style={{ background: ['linear-gradient(135deg,#6B0099,#D40055)', 'linear-gradient(135deg,#3a0a2a,#FF8C00)', 'linear-gradient(135deg,#0a2a3a,#00DAF3)', 'linear-gradient(135deg,#2a1240,#D0BCFF)'][i] }} />;
          })}
        </div>
        <div className="flex flex-col gap-4 min-w-0">
          <Eyebrow>{hero?.eyebrow ?? 'Built for you'}</Eyebrow>
          <h1 className="m-0" style={{ ...display, fontWeight: 900, fontSize: 'clamp(40px, 6vw, 76px)', lineHeight: 0.9, letterSpacing: '-0.04em' }}>{hero?.title ?? 'Tuning your journey…'}</h1>
          <p className="m-0 text-[15px] leading-relaxed text-white/70 max-w-[560px]">
            {hero ? `${hero.minutes} minutes. ${hero.blurb} Plajah Chora artists lead, with Audius favorites woven between, matched on energy.` : 'Pulling from Plajah Chora and Audius…'}
          </p>
          <div className="max-w-[460px]">{hero ? <EnergyCurve shape={hero.shape} items={hero.items} aspect={9} labels={false} /> : <div className="h-12" />}</div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!hero?.items.length} onClick={() => hero && playJourney(hero)}
              className="h-[50px] px-7 rounded-full text-white font-bold text-base inline-flex items-center gap-2.5 disabled:opacity-50"
              style={{ ...display, background: GRAD_BRAND, boxShadow: GLOW_BRAND }}>
              {hero ? <Play size={16} fill="currentColor" /> : <Loader2 size={16} className="animate-spin" />} Play the journey
            </button>
            <button type="button" disabled={!hero?.items.length} onClick={() => hero && onSelectAlbum(journeyAlbum(hero))}
              className="h-[50px] px-6 rounded-full text-white font-bold text-[15px] disabled:opacity-50"
              style={{ ...display, background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.15)' }}>
              See the songs
            </button>
            {hero && <><SourceChip native>{hero.nativeCount} Plajah Chora</SourceChip><SourceChip native={false}>{hero.audiusCount} Audius</SourceChip></>}
          </div>
        </div>
      </section>

      {/* ── Moments ── */}
      <section aria-labelledby="chora-moments" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-4">
          <H2 id="chora-moments">Pick a moment</H2>
          <button type="button" onClick={() => onOpenTab('RADIO')} className="text-sm font-bold text-[#FF8C00] hover:text-[#ffb04d]" style={display}>Build your own journey</button>
        </div>
        <div className="grid gap-3.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(160px, 46%), 1fr))' }}>
          {moments.map(m => (
            <button key={m.id} type="button" onClick={() => playMoment(m)} aria-label={`Play the ${m.label} journey`}
              className="pj-dark-stage group h-[140px] p-4 text-left flex flex-col justify-end overflow-hidden isolate transition-transform hover:-translate-y-0.5 relative"
              style={{ borderRadius: 24, background: `linear-gradient(160deg, ${m.tint}, rgba(255,255,255,0.03))`, border: m.seasonal ? '1px solid rgba(255,140,0,0.4)' : BORDER }}>
              <img src={m.art} alt="" loading="lazy" decoding="async" className="absolute inset-0 -z-10 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" style={{ objectPosition: m.artFocus }} />
              {/* Dark foot under the words, so they read on any picture in every theme. */}
              <span aria-hidden="true" className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(0,0,0,0.62) 66%, rgba(0,0,0,0.9) 100%)' }} />
              {momentBusy === m.id && <Loader2 size={16} className="animate-spin absolute top-4 right-4" />}
              <span className="text-white" style={{ ...display, fontWeight: 800, fontSize: 20 }}>{m.label}</span>
              <span className="text-xs" style={{ color: m.seasonal ? '#FFB45A' : 'rgba(255,255,255,0.85)' }}>{m.sub}</span>
            </button>
          ))}
        </div>
      </section>

      {/* ── Featured playlists ── */}
      {featured.length > 0 && (
        <section aria-labelledby="chora-featured" className="flex flex-col gap-4">
          <div><Eyebrow>Chora × Audius</Eyebrow><div className="mt-1.5"><H2 id="chora-featured">Featured playlists</H2></div></div>
          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(170px, 44%), 1fr))' }}>
            {featured.map(f => (
              <div key={f.key} className="min-w-0 relative group">
                <button type="button" onClick={f.open} className="w-full text-left flex flex-col gap-2">
                  <div className="aspect-square w-full overflow-hidden relative" style={{ borderRadius: 24, background: f.native ? GRAD_BRAND : 'linear-gradient(135deg,#00DAF3,#6B0099)' }}>
                    {f.cover && <img src={f.cover} alt="" loading="lazy" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />}
                    <span className="absolute top-2.5 left-2.5"><SourceChip native={f.native} /></span>
                  </div>
                  <span className="text-white text-base truncate" style={{ ...display, fontWeight: 700 }}>{f.title}</span>
                  <span className="text-[13px] text-white/60 truncate -mt-1">{f.sub}</span>
                </button>
                {/* Sits over the cover only; siblings of the open button, never nested inside it. */}
                <div className="absolute top-0 inset-x-0 aspect-square pointer-events-none">
                  <PlaylistCardActions id={f.id} title={f.title} artist={f.artist} cover={f.cover} onListenTogether={() => { requestListenTogether(f.id); f.open(); }} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Charts + pairings (Audius-driven: hidden for listeners who chose Plajah only) ── */}
      {audiusOn && <div className="grid gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))' }}>
        <section aria-labelledby="chora-charts" className="p-5 sm:p-7 flex flex-col gap-4" style={{ borderRadius: 24, background: GLASS, border: BORDER }}>
          <div className="flex items-baseline justify-between gap-3"><H2 id="chora-charts">The Charts</H2><span className="text-xs text-white/55">Live from Audius · Plajah charts in the Plajah tab</span></div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Chart genre">
            {CHART_GENRES.map(g => {
              const on = chartGenre === g && chartKind === 'top';
              return <button key={g} type="button" aria-pressed={on} onClick={() => { setChartKind('top'); setChartGenre(g); }}
                className="h-[34px] px-3.5 rounded-full text-[13px] font-bold" style={{ ...display, ...(on ? { background: '#fff', color: '#020202' } : { background: 'rgba(255,255,255,0.07)', border: BORDER, color: '#fff' }) }}>{g === 'Hip-Hop/Rap' ? 'Hip-hop' : g}</button>;
            })}
            {(['rising', 'underground'] as ChartKind[]).map(k => {
              const on = chartKind === k;
              return <button key={k} type="button" aria-pressed={on} onClick={() => { setChartKind(k); setChartGenre('All'); }}
                className="h-[34px] px-3.5 rounded-full text-[13px] font-bold capitalize" style={{ ...display, ...(on ? { background: '#fff', color: '#020202' } : { background: 'rgba(255,140,0,0.12)', border: '1px solid rgba(255,140,0,0.35)', color: '#FF8C00' }) }}>{k}</button>;
            })}
          </div>
          <ol className="m-0 p-0 list-none flex flex-col">
            {chartLoading && Array.from({ length: 5 }, (_, i) => <li key={i} className="h-[68px] border-b border-white/5 animate-pulse" />)}
            {!chartLoading && chart.length === 0 && <li className="py-6 text-sm text-white/60">Audius didn't answer just now. Try another genre.</li>}
            {!chartLoading && chart.map((t, i) => {
              const mv = movement[i];
              return (
                <li key={t.id}>
                  <button type="button" onClick={() => playChartTrack(t)} className="w-full grid items-center gap-3.5 py-2.5 border-b border-white/5 text-left hover:bg-white/[0.03] rounded-lg"
                    style={{ gridTemplateColumns: '30px 48px minmax(0,1fr) 54px' }}>
                    <span className="text-xl text-white" style={{ ...display, fontWeight: 900 }}>{i + 1}</span>
                    <img src={t.thumbnailUrl} alt="" loading="lazy" className="w-12 h-12 object-cover" style={{ borderRadius: 12 }} />
                    <span className="min-w-0"><span className="block text-sm font-semibold truncate">{t.title}</span><span className="block text-xs text-white/60 truncate">{t.artist}</span></span>
                    <span className="text-xs text-right font-semibold" style={{ color: mv === 'new' ? '#FF8C00' : typeof mv === 'number' && mv > 0 ? '#06D6A0' : 'rgba(255,255,255,0.45)' }}>
                      {mv === 'new' ? 'NEW' : typeof mv === 'number' && mv !== 0 ? `${mv > 0 ? '▲' : '▼'} ${Math.abs(mv)}` : '–'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>

        <section aria-labelledby="chora-pairs" className="p-5 sm:p-7 flex flex-col gap-4" style={{ borderRadius: 24, background: GLASS, border: BORDER }}>
          <H2 id="chora-pairs">Artists that go together</H2>
          <p className="m-0 text-[13px] text-white/60">A Plajah Chora artist with two Audius artists in the same lane, played as one short set.</p>
          {pairings.length === 0 && <div className="text-sm text-white/55 py-4" role="status">{pairsLoaded ? 'No matches right now. Check back soon.' : 'Matching artists across both libraries…'}</div>}
          {pairings.map(p => (
            <div key={p.id} className="flex items-center gap-3.5 p-3.5" style={{ borderRadius: 16, background: 'rgba(255,255,255,0.04)' }}>
              <div className="flex shrink-0">
                {p.artists.map((a, k) => (
                  <button key={k} type="button" onClick={() => a.ownerId && onVisitUser(a.ownerId, 'CONTENT')} aria-label={`Open ${a.name}`}
                    className="w-11 h-11 rounded-full overflow-hidden" style={{ marginLeft: k ? -12 : 0, border: `2px solid ${a.native ? PLAJAH_DOT : AUDIUS_DOT}`, background: '#111' }}>
                    {a.image && <img src={a.image} alt="" loading="lazy" className="w-full h-full object-cover" />}
                  </button>
                ))}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[15px] truncate" style={{ ...display, fontWeight: 700 }}>{p.title}</div>
                <div className="text-xs text-white/60 truncate">{p.note}</div>
              </div>
              <button type="button" aria-label={`Play ${p.title}`} onClick={() => playJourney({ id: p.id, title: p.title, eyebrow: '', blurb: p.note, shape: 'steady', items: p.items, nativeCount: 0, audiusCount: 0, minutes: 0 })}
                className="w-[42px] h-[42px] rounded-full bg-white text-[#020202] flex items-center justify-center shrink-0"><Play size={14} fill="currentColor" /></button>
            </div>
          ))}
        </section>
      </div>}

      {/* ── The whole of music on Plajah ── */}
      <section aria-labelledby="chora-whole" className="flex flex-col gap-4">
        <div><Eyebrow>Beyond the playlist</Eyebrow><div className="mt-1.5"><H2 id="chora-whole">All of music on Plajah</H2></div></div>
        <div className="grid gap-3.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(250px, 100%), 1fr))' }}>
          {[
            { title: 'The Conservatory', sub: 'Lessons, ensembles, real teachers', grad: 'linear-gradient(135deg,#3a2408,#E0A458)', go: onOpenConservatory },
            { title: 'Live music channels', sub: 'Endless Hour 8.1 · Pulse 8.3 · Opus 8.4 · Blue Lantern 8.9, composed live', grad: GRAD_BRAND, go: () => nav('LIVE_TV') },
            { title: 'Make it in Melos', sub: 'Full production: record, arrange, mix, master', grad: 'linear-gradient(135deg,#D40055,#FF8C00)', go: () => nav('MELOS') },
            { title: 'Virtual instruments', sub: 'Drum kits, strings, brass, keys you can play', grad: 'linear-gradient(135deg,#6B0099,#00DAF3)', go: () => nav('MELOS_BEATS') },
            { title: 'Your artist career', sub: 'Releases, splits, tours, fans, all in one desk', grad: 'linear-gradient(135deg,#1a0630,#D0BCFF)', go: () => nav('ARTIST_MANAGER') },
            { title: 'Music history', sub: 'Today in music, the eras, the people', grad: 'linear-gradient(135deg,#2a1240,#FF8C00)', go: () => nav('CHORA_HISTORY') },
            { title: 'Theory and ear training', sub: 'Scales, chords, rhythm, by ear', grad: 'linear-gradient(135deg,#0a2a3a,#6B0099)', go: () => nav('MUSIC_THEORY') },
            { title: 'The Vault', sub: 'Sheet music, public domain recordings, rare shelves', grad: 'linear-gradient(135deg,#3a0a2a,#D40055)', go: () => onOpenTab('VAULT') },
            { title: 'Your music comes along', sub: userProfile ? 'Your Locker uploads and collection play right beside Chora and Audius' : 'Sign in and your Locker plays right beside Chora and Audius', grad: 'linear-gradient(135deg,#06D6A0,#6B0099)', go: () => onOpenTab('MY_LIBRARY') },
          ].map(d => (
            <button key={d.title} type="button" onClick={d.go} className="flex items-center gap-4 p-4 text-left transition-colors hover:bg-white/[0.07]" style={{ borderRadius: 24, background: GLASS, border: BORDER }}>
              <span className="w-14 h-14 shrink-0" style={{ borderRadius: 16, background: d.grad }} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-white text-base" style={{ ...display, fontWeight: 700 }}>{d.title}</span>
                <span className="block text-xs text-white/60 leading-snug mt-0.5">{d.sub}</span>
              </span>
              <ChevronRight size={18} className="text-white/40 shrink-0" />
            </button>
          ))}
        </div>
      </section>

      {/* ── Plajah native ── */}
      <section aria-label="Plajah charts" className="flex flex-wrap items-center gap-4 px-6 py-5" style={{ borderRadius: 24, background: 'rgba(107,0,153,0.16)', border: '1px solid rgba(208,188,255,0.25)' }}>
        <Eyebrow>Plajah</Eyebrow>
        <p className="m-0 flex-1 min-w-[220px] text-sm text-white/80">Plajah Chora charts, new releases and coming-soon albums live in the Plajah tab. Plajah artists also lead every journey and playlist above.</p>
        <button type="button" onClick={() => onOpenTab('PLAJAH')} className="text-sm font-bold text-[#FF8C00] hover:text-[#ffb04d]" style={display}>Open Plajah charts</button>
      </section>
    </div>
  );
};

export default ChoraDiscover;
