/**
 * WatchTab — the "Watch & Play" view inside Plajah Social.
 *
 * Live channels, Reello shorts, Cinema titles and games on one page, so people sample those homes without
 * leaving Social. Every tile opens the real player in its home; each section ends with a way into
 * the full home. Data: services/fastChannelsCache (shared with the stories row), live_feeds,
 * watch history, and the public `videos` collection split by services/watchTabCore.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Radio, Tv, Play, Film, ArrowRight, History, Gamepad2 } from 'lucide-react';
import type { LiveFeed, Video, Game } from '../../types';
import type { FastChannelListing } from '../../services/backendService';
import { fetchVideosByInterests, fetchAllVideos, fetchVideoById, fetchGames } from '../../services/backendService';
import { collection, query, where, limit } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { onSnapshot } from '../../services/safeSnapshot';
import { loadFastChannels, tuneFastChannel } from '../../services/fastChannelsCache';
import { getContinueWatching, type WatchEntry } from '../../services/watchHistoryService';
import { isFeedLive } from '../../services/liveFeedLiveness';
import { splitWatchable, resumePct, fmtDuration } from '../../services/watchTabCore';

const nav = (target: string, params?: any) => window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target, params } }));
const openShort = (v: { id: string }) => nav('RELLO', { videoId: v.id });
const openTitle = (v: Video) => nav('MOVIE_UX', { movie: v });
const playGame = (g: Game) => nav('GAME_PLAYER', { game: g });
const playLive = (f: LiveFeed) => window.dispatchEvent(new CustomEvent('PLAY_LIVE_FEED', { detail: { feed: f } }));

const Section: React.FC<{ icon: React.ReactNode; title: string; action?: { label: string; onClick: () => void }; children: React.ReactNode }> = ({ icon, title, action, children }) => (
  <section className="mb-7">
    <header className="flex items-center gap-2 px-4 mb-3">
      <span className="text-small-orange">{icon}</span>
      <h2 className="text-[11px] font-black uppercase tracking-[0.25em] text-white/80 mr-auto">{title}</h2>
      {action && (
        <button onClick={action.onClick} className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-white/45 hover:text-white transition-colors">
          {action.label} <ArrowRight size={11} />
        </button>
      )}
    </header>
    <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-1">{children}</div>
  </section>
);

const Skeleton: React.FC<{ w: number; h: number; n?: number }> = ({ w, h, n = 5 }) => (
  <>{Array.from({ length: n }, (_, i) => <div key={i} className="shrink-0 rounded-2xl bg-white/[0.04] animate-pulse" style={{ width: w, height: h }} />)}</>
);

const thumb = (v: { thumbnailUrl?: string; coverImageUrl?: string }) => v.thumbnailUrl || v.coverImageUrl || '';

const WatchTab: React.FC<{ viewerUid?: string }> = ({ viewerUid }) => {
  const [channels, setChannels] = useState<FastChannelListing[] | null>(null);
  const [live, setLive] = useState<LiveFeed[]>([]);
  const [videos, setVideos] = useState<Video[] | null>(null);
  const [resume, setResume] = useState<WatchEntry[]>([]);
  const [games, setGames] = useState<Game[] | null>(null);

  useEffect(() => {
    let alive = true;
    loadFastChannels().then(c => { if (alive) setChannels(c); });
    (viewerUid ? fetchVideosByInterests(viewerUid) : fetchAllVideos())
      .then(v => { if (alive) setVideos(v || []); })
      .catch(() => { if (alive) setVideos([]); });
    // Most-played first (fetchGames orders by playCount); only games that can actually launch.
    fetchGames()
      .then(g => { if (alive) setGames((g || []).filter(x => x.url && x.title).slice(0, 12)); })
      .catch(() => { if (alive) setGames([]); });
    getContinueWatching(undefined, 12)
      .then(e => { if (alive) setResume(e.filter(x => x.kind !== 'CHORA' && x.thumbnailUrl)); })
      .catch(() => {});
    // Only docs marked LIVE (same query the feed's LIVE_NOW cards use), then the heartbeat check.
    const unsub = onSnapshot(
      query(collection(db, 'live_feeds'), where('status', '==', 'LIVE'), limit(40)),
      snap => {
        if (!alive) return;
        const feeds = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as LiveFeed));
        setLive(feeds.filter(f => f.isPublic !== false && isFeedLive(f as any)).slice(0, 12));
      },
      () => { if (alive) setLive([]); },
    );
    return () => { alive = false; try { unsub?.(); } catch { /* ignore */ } };
  }, [viewerUid]);

  const { cinema, reello } = useMemo(() => splitWatchable(videos ?? []), [videos]);

  const openResume = async (e: WatchEntry) => {
    if (e.kind === 'TALEO') {
      const v = await fetchVideoById(e.id).catch(() => null);
      if (v) openTitle(v); else nav('MOVIES_TV');
    } else nav('RELLO', { videoId: e.id });
  };

  return (
    <div className="pt-4 pb-24">
      <p className="px-4 mb-5 text-sm text-white/50">Live channels, shorts, films and games — right here, without leaving Social.</p>

      {/* Live now: streams + FAST channels */}
      <Section icon={<Radio size={13} />} title="Live now" action={{ label: 'All channels', onClick: () => nav('LIVE_HUB') }}>
        {live.map(f => (
          <button key={f.id} onClick={() => playLive(f)} className="group shrink-0 w-56 text-left">
            <div className="relative aspect-video rounded-2xl overflow-hidden bg-white/[0.04] border border-white/10">
              {(f as any).thumbnailUrl || f.ownerPhoto
                ? <img src={(f as any).thumbnailUrl || f.ownerPhoto} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                : <div className="absolute inset-0 grid place-items-center"><Radio className="text-white/30" /></div>}
              <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-600 text-[8px] font-black uppercase tracking-widest text-white">
                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> Live
              </span>
            </div>
            <p className="mt-1.5 text-[13px] font-bold text-white line-clamp-1">{f.title || 'Live now'}</p>
            <p className="text-[11px] text-white/45 line-clamp-1">{f.ownerName}</p>
          </button>
        ))}
        {channels === null ? <Skeleton w={160} h={130} /> : channels.slice(0, 16).map(ch => (
          <button key={ch.ownerId} onClick={() => tuneFastChannel(ch)} className="group shrink-0 w-40 text-left" title={`Tune in to ${ch.name}`}>
            <div className="relative aspect-video rounded-2xl overflow-hidden border border-[#00DAF3]/25 bg-gradient-to-br from-[#06222b] to-[#120326] grid place-items-center">
              {ch.logoUrl
                ? <img src={ch.logoUrl} alt="" loading="lazy" className="w-14 h-14 rounded-xl object-cover group-hover:scale-110 transition-transform duration-500" />
                : <Tv className="text-[#7FE9F7]" />}
              <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-full bg-[#00DAF3] text-black text-[8px] font-black uppercase tracking-widest">
                {ch.number != null ? `CH ${ch.number}` : 'FAST'}
              </span>
            </div>
            <p className="mt-1.5 text-[13px] font-bold text-white line-clamp-1">{ch.name}</p>
            {ch.category && <p className="text-[11px] text-white/45 line-clamp-1">{ch.category}</p>}
          </button>
        ))}
        {channels !== null && channels.length === 0 && live.length === 0 && (
          <p className="text-sm text-white/40 py-6">Nothing live right now — check the guide in the Live Hub.</p>
        )}
      </Section>

      {/* Continue watching */}
      {resume.length > 0 && (
        <Section icon={<History size={13} />} title="Continue watching">
          {resume.map(e => (
            <button key={e.id} onClick={() => openResume(e)} className="group shrink-0 w-52 text-left">
              <div className="relative aspect-video rounded-2xl overflow-hidden bg-white/[0.04] border border-white/10">
                <img src={e.thumbnailUrl} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                <div className="absolute inset-0 grid place-items-center opacity-0 group-hover:opacity-100 bg-black/40 transition-opacity"><Play className="text-white fill-white" /></div>
                <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20"><div className="h-full bg-small-orange" style={{ width: `${resumePct(e.positionSec, e.durationSec)}%` }} /></div>
              </div>
              <p className="mt-1.5 text-[13px] font-bold text-white line-clamp-1">{e.title || 'Keep watching'}</p>
              {e.ownerName && <p className="text-[11px] text-white/45 line-clamp-1">{e.ownerName}</p>}
            </button>
          ))}
        </Section>
      )}

      {/* Reello */}
      <Section icon={<Play size={13} />} title="Shorts on Reello" action={{ label: 'Open Reello', onClick: () => nav('VIDEOS') }}>
        {videos === null ? <Skeleton w={130} h={230} /> : reello.length ? reello.map(v => (
          <button key={v.id} onClick={() => openShort(v)} className="group shrink-0 w-[130px] text-left">
            <div className="relative aspect-[9/16] rounded-2xl overflow-hidden bg-white/[0.04] border border-white/10">
              <img src={thumb(v)} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
              <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/85 to-transparent">
                <p className="text-[11px] font-bold text-white line-clamp-2 leading-tight">{v.title}</p>
              </div>
              {fmtDuration(v.duration) && <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/70 text-[9px] font-bold text-white">{fmtDuration(v.duration)}</span>}
            </div>
          </button>
        )) : <p className="text-sm text-white/40 py-6">No shorts yet — be the first in Reello.</p>}
      </Section>

      {/* Cinema */}
      <Section icon={<Film size={13} />} title="On Plajah Cinema" action={{ label: 'Open Cinema', onClick: () => nav('MOVIES_TV') }}>
        {videos === null ? <Skeleton w={150} h={225} /> : cinema.length ? cinema.map(v => (
          <button key={v.id} onClick={() => openTitle(v)} className="group shrink-0 w-[150px] text-left">
            <div className="relative aspect-[2/3] rounded-2xl overflow-hidden bg-white/[0.04] border border-white/10">
              <img src={v.coverImageUrl || v.thumbnailUrl} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
              {v.genre && <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-[8px] font-black uppercase tracking-widest text-white/80">{v.genre}</span>}
            </div>
            <p className="mt-1.5 text-[13px] font-bold text-white line-clamp-1">{v.title}</p>
            {v.artist && <p className="text-[11px] text-white/45 line-clamp-1">{v.artist}</p>}
          </button>
        )) : (
          <button onClick={() => nav('MOVIES_TV')} className="shrink-0 w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-left hover:bg-white/[0.06]">
            <p className="text-sm font-bold text-white">Browse the Cinema</p>
            <p className="text-xs text-white/50 mt-1">Films, series and the public-domain classics vault.</p>
          </button>
        )}
      </Section>

      {/* Games */}
      <Section icon={<Gamepad2 size={13} />} title="Play now" action={{ label: 'All games', onClick: () => nav('GAMES') }}>
        {games === null ? <Skeleton w={200} h={150} /> : games.length ? games.map(g => (
          <button key={g.id} onClick={() => playGame(g)} className="group shrink-0 w-[200px] text-left">
            <div className="relative aspect-[16/10] rounded-2xl overflow-hidden bg-gradient-to-br from-[#1a0b2e] to-[#06222b] border border-white/10">
              {g.thumbnailUrl
                ? <img src={g.thumbnailUrl} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                : <div className="absolute inset-0 grid place-items-center"><Gamepad2 className="text-white/30" /></div>}
              <div className="absolute inset-0 grid place-items-center opacity-0 group-hover:opacity-100 bg-black/45 transition-opacity">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-small-orange text-black text-[10px] font-black uppercase tracking-widest"><Play size={11} className="fill-black" /> Play</span>
              </div>
            </div>
            <p className="mt-1.5 text-[13px] font-bold text-white line-clamp-1">{g.title}</p>
            {g.playCount > 0 && <p className="text-[11px] text-white/45">{g.playCount.toLocaleString()} plays</p>}
          </button>
        )) : (
          <button onClick={() => nav('GAMES')} className="shrink-0 w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-left hover:bg-white/[0.06]">
            <p className="text-sm font-bold text-white">Browse games</p>
            <p className="text-xs text-white/50 mt-1">Play right in the browser — nothing to download.</p>
          </button>
        )}
      </Section>
    </div>
  );
};

export default WatchTab;
