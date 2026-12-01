/**
 * GlobalArchiveHero — the redesigned Global Archive landing hero.
 *
 * Composition (picked from the "Front Row" pitch):
 *  - Panorama wall: independent columns cycling through new releases, creator
 *    spotlights and platform capabilities. Hover widens a column, pauses its
 *    rotation and unmutes it via the promo fallback chain.
 *  - Atrium issue line: dated "Issue Nº" caption fed by real release counts.
 *  - Signal ticker: only rendered while something is actually live.
 *  - Premiere rails (exported separately as ArchiveRails): per-service
 *    new-release strips rendered beneath the wall.
 *
 * Hover media fallback chain (per pane):
 *  promoKit.teaserLoopUrl → promoKit.trailerUrl → promoKit.audioSampleUrl over
 *  key art → first audio track → key art with a slow drift.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cleanDescription } from '../utils/description';
import { Upload, Play, Radio, Compass, Rocket, ArrowRight, Ghost, Share2, Check, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import type { Album, LiveFeed } from '../types';
import {
  fetchClassicBooks,
  type ArchiveBook,
  CURATED_HALLOWEEN_FILMS,
  PUMPKIN_PATCH_HERO_ALBUM,
  archiveVideoToAlbum,
} from '../services/archiveContentService';
import { buildShareUrl } from '../services/deepLinkService';
import { openClassicInLorea, openAlbumInLorea } from '../services/loreaOpen';
import { freeEpubAlbum } from '../services/freeEpub';
import ShareButton from './ShareButton';
import { onThumbError } from '../src/lib/imageThumb';
import { searchArtifacts, type Artifact } from '../services/artifactsService';
import { EDU_FACTOIDS, factoidAt, type EduFactoid } from '../data/eduFactoids';
/* Signal ticker sources — all real, all degrade gracefully. */
import { fetchNewsFromRSS } from '../services/rssService';
import { getFollowedPodcasts } from '../services/podcastLibraryService';
import { fetchPodcastFeed } from '../services/podcastRssReader';
import { fetchStockQuotes } from '../services/stockQuoteService';
import { auth, fetchUserProfile, createPost, loginWithGoogle } from '../services/backendService';

/* Shared hover-audio singleton lives in services/hoverPreview (one sample
   audible at a time, platform-wide — Chora Next uses the same instance). */
import { playHoverPreview as playHoverAudio, stopHoverPreview as stopHoverAudio } from '../services/hoverPreview';

/* ── pane model ──────────────────────────────────────────────────────────── */
type Pane =
  | { kind: 'RELEASE'; album: Album }
  | { kind: 'CREATOR'; artist: string; image: string; works: number; newest: Album }
  | { kind: 'CAPABILITY'; title: string; desc: string; view: string; grad: string }
  | { kind: 'CLASSIC'; book: ArchiveBook }
  | { kind: 'LIVE'; feed: LiveFeed }
  | { kind: 'FACTOID'; f: EduFactoid }
  | { kind: 'MUSEUM'; a: Artifact };

/** Gradient per factoid subject so text panes still feel branded. */
const FACTOID_GRAD: Record<string, string> = {
  Music: 'var(--pj-grad-brand)', Film: 'var(--pj-grad-spatial)', Art: 'var(--pj-grad-ethereal)',
  History: 'var(--pj-grad-warm)', Science: 'var(--pj-grad-spatial)', Language: 'var(--pj-grad-ember)',
};

/** Daily-rotating museum search so the wall's museum panes stay fresh. */
const MUSEUM_QUERIES = ['ancient egypt', 'greek sculpture', 'samurai armor', 'impressionism', 'islamic art', 'renaissance portrait', 'african mask'];

const CAPABILITIES: Pane[] = [
  { kind: 'CAPABILITY', title: 'Sync Parties', desc: 'Watch, read & listen together — host any release live for your people.', view: 'LIVE_HUB', grad: 'var(--pj-grad-spatial)' },
  { kind: 'CAPABILITY', title: 'Worlds', desc: 'Build story universes that connect your music, films & books.', view: 'WORLDS', grad: 'var(--pj-grad-ethereal)' },
  { kind: 'CAPABILITY', title: 'Go Live Tonight', desc: 'Stream with studio-grade looks, VTuber mode & live translation.', view: 'LIVE_HUB', grad: 'var(--pj-grad-ember)' },
  { kind: 'CAPABILITY', title: 'Academia', desc: 'Learn anything — history, art & science — inside the archive.', view: 'CLASSROOMS', grad: 'var(--pj-grad-brand)' },
  { kind: 'CAPABILITY', title: 'Clubs', desc: 'Gather your people around the work you love.', view: 'CLUBS', grad: 'var(--pj-grad-warm)' },
  { kind: 'CAPABILITY', title: 'Games', desc: 'Play & publish indie games and interactive media.', view: 'GAMES', grad: 'var(--pj-grad-spatial)' },
];

const TYPE_KICKER: Record<string, string> = {
  MUSIC: 'New on Chora', VIDEO: 'New on Cinema & Reello', BOOK: 'New on Lorea',
  PHOTO: 'New in Photos', GAME: 'New in Games',
};

const paneImage = (p: Pane): string => {
  if (p.kind === 'RELEASE') return p.album.promoKit?.keyArtUrl || p.album.coverImage || p.album.coverThumb || '';
  if (p.kind === 'CREATOR') return p.image;
  if (p.kind === 'CLASSIC') return p.book.coverImage || '';
  if (p.kind === 'LIVE') return p.feed.ownerPhoto || '';
  if (p.kind === 'MUSEUM') return p.a.imageUrl || p.a.thumbUrl || '';
  return '';
};

const paneBackground = (p: Pane): string => {
  if (p.kind === 'CAPABILITY') return p.grad;
  if (p.kind === 'FACTOID') return FACTOID_GRAD[p.f.subject] || 'var(--pj-grad-ember)';
  if (p.kind === 'LIVE') return 'var(--pj-grad-ember)';
  return 'var(--pj-grad-brand)';
};

/** Resolve the hover-unmute media for a pane via the promo fallback chain. */
const paneHoverMedia = (p: Pane): { kind: 'video'; url: string; loop: boolean } | { kind: 'audio'; url: string } | null => {
  const album = p.kind === 'RELEASE' ? p.album : p.kind === 'CREATOR' ? p.newest : null;
  if (!album) return null;
  const kit = album.promoKit;
  if (kit?.teaserLoopUrl) return { kind: 'video', url: kit.teaserLoopUrl, loop: true };
  if (kit?.trailerUrl) return { kind: 'video', url: kit.trailerUrl, loop: false };
  if (kit?.audioSampleUrl) return { kind: 'audio', url: kit.audioSampleUrl };
  if (album.movieMetadata?.trailerUrl) return { kind: 'video', url: album.movieMetadata.trailerUrl, loop: false };
  const t = (album.tracks || []).find(tr => tr?.url && tr.mediaKind !== 'VIDEO');
  if ((album.type || 'MUSIC') === 'MUSIC' && t?.url) return { kind: 'audio', url: t.url };
  return null;
};

/* ── one panorama column ─────────────────────────────────────────────────── */
/** Open a classic straight in the Lorea reader (not the Books page). False when the source has no free EPUB. */
const openArchiveBook = (b: ArchiveBook): boolean => {
  const isGutenberg = b.source === 'GUTENBERG' || (!b.source && /^\d+$/.test(b.id));
  if (isGutenberg) return openClassicInLorea({ id: b.id, title: b.title, authors: b.authors, cover: b.coverImage, desc: b.description });
  const album = b.sourceUrl ? freeEpubAlbum({ id: b.id, title: b.title, authors: b.authors, desc: b.description, cover: b.coverImage, url: b.sourceUrl, free: true }) : null;
  return album ? openAlbumInLorea(album) : false;
};

const PanoramaColumn: React.FC<{
  deck: Pane[];
  offsetMs: number;
  reducedMotion: boolean;
  onSelectItem: (album: Album) => void;
  onNavigate: (view: string) => void;
}> = ({ deck, offsetMs, reducedMotion, onSelectItem, onNavigate }) => {
  const [idx, setIdx] = useState(0);
  const [fading, setFading] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [media, setMedia] = useState<{ kind: 'video'; url: string; loop: boolean } | null>(null);
  const hoveredRef = useRef(false);
  const intentRef = useRef<number | null>(null);

  const pane = deck[idx % deck.length];

  useEffect(() => {
    if (deck.length < 2) return;
    // ~15s hold per pane; per-column offset staggers the rotation cadence across
    // the pillars. Reduced motion still rotates content (instant swap) — the
    // preference is about animation, not about freezing the page.
    const timer = window.setInterval(() => {
      if (hoveredRef.current) return;
      if (reducedMotion) {
        setIdx(i => (i + 1) % deck.length);
        return;
      }
      setFading(true);
      window.setTimeout(() => {
        setIdx(i => (i + 1) % deck.length);
        setFading(false);
      }, 420);
    }, 15000 + offsetMs);
    return () => window.clearInterval(timer);
  }, [deck.length, offsetMs, reducedMotion]);

  // Stop everything if the column unmounts mid-hover.
  useEffect(() => () => { stopHoverAudio(); if (intentRef.current) window.clearTimeout(intentRef.current); }, []);

  const enter = () => {
    hoveredRef.current = true;
    setHovered(true);
    if (intentRef.current) window.clearTimeout(intentRef.current);
    // Hover-intent delay so a cursor sweep doesn't start five streams.
    intentRef.current = window.setTimeout(() => {
      if (!hoveredRef.current) return;
      const m = paneHoverMedia(pane);
      if (!m) return;
      if (m.kind === 'audio') playHoverAudio(m.url);
      else setMedia(m);
    }, 320);
  };
  const leave = () => {
    hoveredRef.current = false;
    setHovered(false);
    if (intentRef.current) window.clearTimeout(intentRef.current);
    stopHoverAudio();
    setMedia(null);
  };
  const open = () => {
    switch (pane.kind) {
      case 'CAPABILITY': onNavigate(pane.view); break;
      case 'CLASSIC': if (!openArchiveBook(pane.book)) onNavigate('BOOKS'); break;
      case 'LIVE': onNavigate('LIVE_HUB'); break;
      case 'FACTOID': onNavigate('CLASSROOMS'); break;
      case 'MUSEUM': onNavigate('CLASSROOMS'); break;
      case 'CREATOR': onSelectItem(pane.newest); break;
      default: onSelectItem(pane.album);
    }
  };

  const img = paneImage(pane);
  const meta = (() => {
    switch (pane.kind) {
      case 'RELEASE': {
        const a = pane.album;
        const kicker = a.type === 'VIDEO'
          ? (a.subType === 'UGC' ? 'New on Reello' : 'New on Cinema')
          : TYPE_KICKER[a.type || 'MUSIC'] || 'New release';
        return { kicker, title: a.title, by: a.artist, desc: cleanDescription(a.description), cta: 'Open' };
      }
      case 'CREATOR': return {
        kicker: 'Creator spotlight', title: pane.artist,
        by: `${pane.works} ${pane.works === 1 ? 'release' : 'releases'} in the archive`,
        desc: `Explore everything ${pane.artist} has published.`, cta: 'Explore works',
      };
      case 'CLASSIC': return {
        kicker: 'Lorea Classics', title: pane.book.title,
        by: (pane.book.authors || []).join(', ') || 'Public domain',
        desc: 'From the open library — the classics, free forever in the Lorea reader.', cta: 'Read free',
      };
      case 'LIVE': return {
        kicker: 'Live now', title: pane.feed.title || `${pane.feed.ownerName} is live`,
        by: pane.feed.ownerName,
        desc: 'On air right now — drop into the room.', cta: 'Watch live',
      };
      case 'FACTOID': return {
        kicker: `${pane.f.subject} pulse`, title: pane.f.text,
        by: pane.f.source,
        desc: '', cta: 'Learn more',
      };
      case 'MUSEUM': return {
        kicker: 'From the Museums', title: pane.a.title,
        by: [pane.a.culture, pane.a.date].filter(Boolean).join(' · '),
        desc: pane.a.medium || 'From the world’s open museum collections.', cta: 'Visit the museums',
      };
      default: return { kicker: 'On Plajah', title: pane.title, by: pane.desc, desc: pane.desc, cta: 'Explore' };
    }
  })();
  const { kicker, title, by, desc, cta } = meta;
  const isFactoid = pane.kind === 'FACTOID';
  const hasSound = !!paneHoverMedia(pane);

  return (
    <button
      type="button"
      onMouseEnter={enter}
      onMouseLeave={leave}
      onFocus={enter}
      onBlur={leave}
      onClick={open}
      className="group relative min-w-0 shrink-0 snap-start basis-[46%] sm:basis-0 sm:shrink sm:grow overflow-hidden text-left outline-none focus-visible:ring-2 focus-visible:ring-small-orange transition-[flex-grow] duration-500"
      style={{ flexGrow: hovered ? 2.4 : 1, transitionTimingFunction: 'cubic-bezier(0.2,0,0,1)' }}
    >
      {/* artwork / gradient ground */}
      <div
        className={`absolute inset-0 bg-cover bg-center transition-opacity duration-500 ${fading ? 'opacity-0' : 'opacity-100'} ${!reducedMotion ? 'group-hover:scale-[1.06] transition-transform duration-[6000ms] ease-linear' : ''}`}
        style={img ? { backgroundImage: `url(${img})` } : { backgroundImage: paneBackground(pane) }}
      />
      {pane.kind === 'FACTOID' && (
        <span aria-hidden="true" className={`absolute inset-0 flex items-center justify-center text-7xl opacity-25 select-none transition-opacity duration-500 ${fading ? 'opacity-0' : ''}`}>{pane.f.emoji}</span>
      )}
      {media && (
        <video
          key={media.url}
          src={media.url}
          loop={media.loop}
          playsInline
          autoPlay
          className="absolute inset-0 w-full h-full object-cover"
          ref={el => {
            if (!el) return;
            el.muted = false;
            el.volume = 0.8;
            el.play().catch(() => { el.muted = true; el.play().catch(() => {}); });
          }}
        />
      )}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.35), transparent 30%, transparent 52%, rgba(0,0,0,0.88))' }} />

      {/* top row: service chip + sound state */}
      <div className={`absolute top-3 left-3 right-3 flex items-center justify-between gap-2 transition-opacity duration-500 ${fading ? 'opacity-0' : 'opacity-100'}`}>
        <span className="min-w-0 px-2.5 py-1 rounded-full bg-black/45 border border-white/20 text-[8px] font-black uppercase tracking-[0.18em] text-white/85 backdrop-blur-sm whitespace-nowrap overflow-hidden text-ellipsis">
          {kicker}
        </span>
        {hasSound && (
          <span title={hovered ? 'Playing' : 'Muted'} className={`shrink-0 flex items-center px-2 py-1 rounded-full bg-black/45 border backdrop-blur-sm transition-colors ${hovered ? 'border-small-orange/70 text-white' : 'border-white/15 text-white/50'}`}>
            <span className="flex items-end gap-[2px] h-[10px]">
              {[0, 1, 2, 3].map(i => (
                <i key={i} className={`w-[2.5px] rounded-sm ${hovered ? 'bg-small-orange pj-eq-bar' : 'bg-white/35'}`} style={{ height: hovered ? undefined : '30%', animationDelay: `${i * 0.11}s` }} />
              ))}
            </span>
            <span className="sr-only">{hovered ? 'Playing' : 'Muted'}</span>
          </span>
        )}
      </div>

      {/* meta */}
      <div className={`absolute left-3.5 right-3.5 bottom-3.5 transition-opacity duration-500 ${fading ? 'opacity-0' : 'opacity-100'}`}>
        <h3 className={`text-white tracking-tight [text-wrap:balance] drop-shadow-lg ${isFactoid ? 'text-sm lg:text-base font-bold leading-snug' : 'font-black italic leading-[1.05] text-base lg:text-xl'}`}>{title}</h3>
        <p className="text-white/70 text-[11px] mt-1 line-clamp-1">{by}</p>
        <div className={`grid transition-[grid-template-rows,opacity] duration-500 ${hovered ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
          <div className="overflow-hidden">
            {desc && <p className="text-white/80 text-[11px] leading-relaxed mt-2 line-clamp-3 max-w-[36ch]">{desc}</p>}
            <span className="inline-flex items-center gap-1.5 mt-2.5 px-4 h-8 rounded-full bg-white text-black text-[10px] font-black uppercase tracking-widest">
              <Play size={10} fill="currentColor" /> {cta}
            </span>
          </div>
        </div>
      </div>
    </button>
  );
};

/* ── Signal ticker — always-on aggregated crawl ──────────────────────────────
   Intermixes multiple REAL sources, each item individually clickable:
     · Plajah activity (baseline, from props — always present): newest releases
       + live-now channels.
     · News headlines — services/rssService.fetchNewsFromRSS('GENERAL_WORLD').
     · Markets — the user's FOLLOWED STOCKS (profile.favoriteStocks) with live
       prices via the server proxy (services/stockQuoteService → /api/markets/
       stocks). When there are no follows/quotes it falls back to the public
       CoinGecko movers so the slot always shows live markets.
     · New podcasts — the user's followed shows (podcastLibraryService) with
       their newest episode pulled live via podcastRssReader.fetchPodcastFeed.
   Every async source has its own try/catch and is omitted when it fails or is
   empty; the props baseline guarantees the crawl is never blank. */

type Seg = {
  key: string;
  text: string;
  href?: string;           // external link → opens in a new tab
  onClick?: () => void;    // in-app navigation
  tone?: 'live' | 'news' | 'up' | 'down' | 'podcast' | 'release';
};

const toneClass = (t?: Seg['tone']): string => {
  switch (t) {
    case 'up':   return 'text-emerald-400 hover:text-emerald-300';
    case 'down': return 'text-rose-400 hover:text-rose-300';
    case 'live': return 'text-small-orange hover:text-white';
    default:     return 'text-white/60 hover:text-white';
  }
};

const SegLink: React.FC<{ seg: Seg }> = ({ seg }) => {
  const cls = `inline transition-colors outline-none focus-visible:text-white focus-visible:underline ${toneClass(seg.tone)}`;
  if (seg.href) return <a href={seg.href} target="_blank" rel="noopener noreferrer" className={cls}>{seg.text}</a>;
  return <button type="button" onClick={seg.onClick} className={cls}>{seg.text}</button>;
};

/** Round-robin merge so the sources intermix instead of clumping by kind. */
const interleave = (...lists: Seg[][]): Seg[] => {
  const out: Seg[] = [];
  const max = lists.reduce((m, l) => Math.max(m, l.length), 0);
  for (let i = 0; i < max; i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
};

const SignalTicker: React.FC<{
  albums: Album[];
  liveCount: number;
  liveFeeds: LiveFeed[];
  reducedMotion: boolean;
  onSelectItem: (album: Album) => void;
  onNavigate: (view: string) => void;
}> = ({ albums, liveCount, liveFeeds, reducedMotion, onSelectItem, onNavigate }) => {
  const [news, setNews] = useState<Seg[]>([]);
  const [markets, setMarkets] = useState<Seg[]>([]);
  const [stocks, setStocks] = useState<Seg[]>([]);
  const [pods, setPods] = useState<Seg[]>([]);
  const [paused, setPaused] = useState(false);

  // Baseline (synchronous, from props) — renders immediately, never empty.
  const { liveSegs, releaseSegs } = useMemo(() => {
    const liveSegs: Seg[] = liveFeeds.slice(0, 5).map((f, i) => ({
      key: `live-${i}`,
      text: `● LIVE — ${f.ownerName || f.title || 'On air now'}`,
      onClick: () => onNavigate('LIVE_HUB'),
      tone: 'live',
    }));
    if (liveSegs.length === 0 && liveCount > 0) {
      liveSegs.push({ key: 'live-0', text: `● LIVE — ${liveCount} on air now`, onClick: () => onNavigate('LIVE_HUB'), tone: 'live' });
    }
    const releaseSegs: Seg[] = [...albums]
      .filter(a => a.coverImage && !a.isDraft && a.title)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 6)
      .map(a => ({
        key: `rel-${a.id}`,
        text: `NEW — ${a.title}${a.artist && a.artist !== 'Unknown Artist' ? ` by ${a.artist}` : ''}`,
        onClick: () => onSelectItem(a),
        tone: 'release' as const,
      }));
    return { liveSegs, releaseSegs };
  }, [albums, liveFeeds, liveCount, onNavigate, onSelectItem]);

  // News — ~6 world headlines; link to the article, else into the news surface.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const items = await fetchNewsFromRSS('GENERAL_WORLD');
        if (!alive || !Array.isArray(items) || items.length === 0) return;
        setNews(items.slice(0, 6).map((n: any, i: number) => ({
          key: `news-${n.id || i}`,
          text: `NEWS — ${n.headline || n.title || ''}`.trim(),
          href: n.url || undefined,
          onClick: n.url ? undefined : () => onNavigate('NEWS'),
          tone: 'news',
        })).filter((s: Seg) => s.text.length > 7));
      } catch { /* omit news on failure */ }
    })();
    return () => { alive = false; };
  }, [onNavigate]);

  // Markets — the same public CoinGecko movers the Finance tab renders.
  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    (async () => {
      try {
        const r = await fetch('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=8&page=1&sparkline=false', { signal: ctrl.signal });
        if (!r.ok) return;
        const data = await r.json();
        if (!alive || !Array.isArray(data) || data.length === 0) return;
        setMarkets(data.slice(0, 6)
          .filter((c: any) => typeof c.price_change_percentage_24h === 'number')
          .map((c: any) => {
            const chg = c.price_change_percentage_24h as number;
            const up = chg >= 0;
            return {
              key: `mkt-${c.id}`,
              text: `${(c.symbol || '').toUpperCase()} ${up ? '▲' : '▼'} ${Math.abs(chg).toFixed(2)}%`,
              onClick: () => onNavigate('NEWS'),
              tone: up ? 'up' as const : 'down' as const,
            };
          }));
      } catch { /* omit markets on failure */ }
    })();
    return () => { alive = false; ctrl.abort(); };
  }, [onNavigate]);

  // Followed stocks — the user's favoriteStocks with LIVE prices via the server
  // proxy (/api/markets/stocks → keyless Yahoo, or Finnhub w/ key). Empty when
  // signed out, no follows, or the fetch fails; the crypto markets feed below
  // then fills the same slot so the ticker always shows live markets.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const DEFAULTS = ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN'];
        let symbols: string[] = [];
        const uid = auth.currentUser?.uid;
        if (uid) {
          const profile = await fetchUserProfile(uid).catch(() => null);
          if (Array.isArray(profile?.favoriteStocks) && profile!.favoriteStocks!.length > 0) {
            symbols = profile!.favoriteStocks!;
          }
        }
        if (symbols.length === 0) symbols = DEFAULTS;
        const quotes = await fetchStockQuotes(symbols);
        if (!alive || quotes.length === 0) return;
        setStocks(quotes.slice(0, 6).map(q => {
          const up = q.changePct >= 0;
          return {
            key: `stk-${q.symbol}`,
            text: `${q.symbol} ${up ? '▲' : '▼'} ${Math.abs(q.changePct).toFixed(2)}%`,
            onClick: () => onNavigate('NEWS'),
            tone: up ? 'up' as const : 'down' as const,
          };
        }));
      } catch { /* omit stocks on failure — crypto markets fall back */ }
    })();
    return () => { alive = false; };
  }, [onNavigate]);

  // New podcasts — followed shows + their newest episode (live feed read).
  useEffect(() => {
    let alive = true;
    const ctrl = new AbortController();
    (async () => {
      try {
        const followed = getFollowedPodcasts();
        if (followed.length === 0) return;
        const segs: Seg[] = [];
        // Pull the newest episode for the first few feeds; fall back to the show.
        const heads = followed.slice(0, 4);
        const feeds = await Promise.allSettled(
          heads.map(p => p.feedUrl ? fetchPodcastFeed(p.feedUrl, ctrl.signal) : Promise.reject())
        );
        heads.forEach((p, i) => {
          const r = feeds[i];
          if (r.status === 'fulfilled' && r.value.episodes?.length) {
            const ep = [...r.value.episodes].sort((a, b) => (b.pubDate || 0) - (a.pubDate || 0))[0];
            segs.push({
              key: `pod-${p.id}`,
              text: `PODCAST — ${ep.title || p.title}`,
              href: ep.link || undefined,
              onClick: ep.link ? undefined : () => onNavigate('MUSIC'),
              tone: 'podcast',
            });
          } else {
            segs.push({ key: `pod-${p.id}`, text: `PODCAST — ${p.title}`, onClick: () => onNavigate('MUSIC'), tone: 'podcast' });
          }
        });
        if (alive && segs.length) setPods(segs);
      } catch { /* omit podcasts on failure */ }
    })();
    return () => { alive = false; ctrl.abort(); };
  }, [onNavigate]);

  const segments = useMemo(() => {
    // Followed stocks lead the markets slot; crypto is the graceful fallback so
    // the ticker still shows live markets when there are no followed quotes.
    const marketSegs = stocks.length > 0 ? stocks : markets;
    const merged = interleave(liveSegs, releaseSegs, news, marketSegs, pods);
    if (merged.length > 0) return merged;
    // Guarantee the crawl is never blank even before any release exists.
    return [{ key: 'welcome', text: 'The archive is open — explore every service', onClick: () => onNavigate('DASHBOARD'), tone: 'release' as const }];
  }, [liveSegs, releaseSegs, news, markets, stocks, pods, onNavigate]);

  const isLive = liveCount > 0;

  const Divider = () => <span aria-hidden="true" className="mx-3 text-white/25 select-none">·</span>;

  return (
    <div className="flex items-stretch mb-3 rounded-xl overflow-hidden border border-white/10 bg-white/[0.03]">
      <span
        className="flex items-center gap-2 px-4 text-[9px] font-black uppercase tracking-[0.24em] shrink-0"
        style={isLive
          ? { background: 'var(--pj-grad-ember)', color: '#fff' }
          : { background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.7)' }}
      >
        <Radio size={11} className={isLive && !reducedMotion ? 'animate-pulse' : ''} />
        {isLive ? 'On Air' : 'The Signal'}
      </span>

      {reducedMotion ? (
        // Reduced motion: a static, wrapped & scrollable list — no auto-scroll.
        <div className="flex-1 flex flex-wrap items-center gap-x-1 gap-y-1 py-2 px-3 font-mono text-[11px] max-h-16 overflow-y-auto no-scrollbar">
          {segments.map((s, i) => (
            <span key={s.key} className="inline-flex items-center">
              {i > 0 && <Divider />}
              <SegLink seg={s} />
            </span>
          ))}
        </div>
      ) : (
        <div
          className="relative flex-1 overflow-hidden"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          <div
            className="signal-track py-2 font-mono text-[11px]"
            style={{ animationPlayState: paused ? 'paused' : 'running' }}
          >
            {[0, 1].map(dup => (
              <span key={dup} aria-hidden={dup === 1} className="inline-flex items-center whitespace-nowrap pr-3">
                {segments.map(s => (
                  <span key={`${dup}-${s.key}`} className="inline-flex items-center">
                    <SegLink seg={s} />
                    <Divider />
                  </span>
                ))}
              </span>
            ))}
          </div>
          <style>{`
            @keyframes pjSignal { from { transform: translateX(0); } to { transform: translateX(-50%); } }
            .signal-track { display: inline-flex; white-space: nowrap; animation: pjSignal 56s linear infinite; }
          `}</style>
        </div>
      )}
    </div>
  );
};

/* ── the hero ────────────────────────────────────────────────────────────── */
interface GlobalArchiveHeroProps {
  albums: Album[];
  liveCount: number;
  liveFeeds?: LiveFeed[];
  onSelectItem: (album: Album) => void;
  onOpenCreator: () => void;
  onNavigate: (view: string) => void;
  isPublicView?: boolean;
}

const GlobalArchiveHero: React.FC<GlobalArchiveHeroProps> = ({ albums, liveCount, liveFeeds = [], onSelectItem, onOpenCreator, onNavigate, isPublicView }) => {
  const reducedMotion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  // Narrow screens keep all panes and scroll-snap horizontally instead of shrinking them.
  const colCount = 6;

  // The "Explore" door scrolls straight down to the panorama wall — the content is on
  // this same page, so guidance points to it rather than navigating away.
  const wallRef = useRef<HTMLDivElement>(null);

  // Live clock for the issue line — ticks every 30s (minute precision is enough).
  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  // Lorea classics — the same Gutendex source the Books page uses (1h-cached in
  // archiveContentService), so the wall always has literature to cycle through
  // even before creators publish books.
  const [classics, setClassics] = useState<ArchiveBook[]>([]);
  useEffect(() => {
    let alive = true;
    fetchClassicBooks('').then(books => {
      if (alive) setClassics(books.filter(b => b.coverImage).slice(0, 10));
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Museum pieces — keyless open-collection APIs (Met/ARTIC/Cleveland), cached
  // in artifactsService; the query rotates daily so the wall stays fresh.
  const [museum, setMuseum] = useState<Artifact[]>([]);
  useEffect(() => {
    let alive = true;
    const day = Math.floor(Date.now() / 86_400_000);
    searchArtifacts(MUSEUM_QUERIES[day % MUSEUM_QUERIES.length], { limit: 8, sources: ['met', 'artic', 'cleveland'] })
      .then(items => { if (alive) setMuseum(items.filter(a => a.imageUrl || a.thumbUrl).slice(0, 6)); });
    return () => { alive = false; };
  }, []);

  const { decks, todayCount, weekCount } = useMemo(() => {
    const now = Date.now();
    // Newest releases PER SERVICE so the wall spans all of Plajah, not just
    // whichever service published most recently.
    const perType = (type: string, n: number) => albums
      .filter(a => (a.type || 'MUSIC') === type && a.coverImage && !a.isDraft)
      .slice(0, n);
    const releases = [
      ...perType('MUSIC', 6), ...perType('VIDEO', 6), ...perType('BOOK', 5),
      ...perType('PHOTO', 3), ...perType('GAME', 3),
    ].map<Pane>(a => ({ kind: 'RELEASE', album: a }));

    const byArtist = new Map<string, { artist: string; image: string; works: number; newest: Album }>();
    for (const a of albums) {
      if (!a.artist || a.artist === 'Unknown Artist') continue;
      const cur = byArtist.get(a.artist);
      if (cur) { cur.works++; if ((a.createdAt || 0) > (cur.newest.createdAt || 0)) cur.newest = a; }
      else byArtist.set(a.artist, { artist: a.artist, image: a.artistImage || a.coverImage, works: 1, newest: a });
    }
    const creators = [...byArtist.values()]
      .sort((x, y) => (y.newest.createdAt || 0) - (x.newest.createdAt || 0))
      .slice(0, 4)
      .map<Pane>(c => ({ kind: 'CREATOR', ...c }));

    const classicPanes = classics.map<Pane>(book => ({ kind: 'CLASSIC', book }));
    const livePanes = liveFeeds.slice(0, 6).map<Pane>(feed => ({ kind: 'LIVE', feed }));
    // Daily-rotating slice of the education factoids ("the pulse").
    const day = Math.floor(now / 86_400_000);
    const factoidPanes = Array.from({ length: Math.min(6, EDU_FACTOIDS.length) }, (_, i): Pane => ({ kind: 'FACTOID', f: factoidAt(day + i) }));
    const museumPanes = museum.map<Pane>(a => ({ kind: 'MUSEUM', a }));

    // Releases lead, then live channels, creators, capabilities, factoids,
    // museum pieces and the Lorea classics season the rotation — round-robin
    // spreads each group across all columns.
    const pool: Pane[] = [...releases, ...livePanes, ...creators, ...CAPABILITIES, ...factoidPanes, ...museumPanes, ...classicPanes];
    const decks: Pane[][] = Array.from({ length: colCount }, () => []);
    pool.forEach((p, i) => decks[i % colCount].push(p));
    decks.forEach((d, i) => { if (d.length === 0) d.push(CAPABILITIES[i % CAPABILITIES.length]); });
    // Stagger each column's starting depth so the opening wall mixes kinds
    // (releases, creators, capabilities, classics) instead of six alike panes.
    decks.forEach((d, i) => { const k = i % d.length; d.push(...d.splice(0, k)); });

    return {
      decks,
      todayCount: albums.filter(a => now - (a.createdAt || 0) < 86_400_000).length,
      weekCount: albums.filter(a => now - (a.createdAt || 0) < 7 * 86_400_000).length,
    };
  }, [albums, classics, liveFeeds, museum, colCount]);

  const timeOfDay = clock.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const issueDate = clock.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  const freshLine = todayCount > 0 ? `${todayCount} new today` : weekCount > 0 ? `${weekCount} new this week` : `${albums.length} works preserved`;

  return (
    <div className="mb-10">
      {/* pane EQ animation (scoped, respects reduced motion via the class only being applied on hover) */}
      <style>{`
        @keyframes pjEq { from { height: 22%; } to { height: 100%; } }
        .pj-eq-bar { animation: pjEq 0.7s ease-in-out infinite alternate; }
        @media (prefers-reduced-motion: reduce) { .pj-eq-bar { animation: none; height: 60%; } }
      `}</style>

      {/* Direction & guidance — the first thing on the page. A visitor lands and knows the
          two things Plajah is for: Explore drops them into the wall below; Create opens the
          Creator Hub (not the raw upload dialog — that stays on the "Creators Upload Here"
          button — so a creator discovers the whole toolset). Above the masthead so
          orientation comes before content. */}
      <div className="mb-7 flex flex-col items-center text-center gap-4">
        <p className="text-[10px] font-black uppercase tracking-[0.4em] text-white/40">What do you want to do?</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-2xl">
          <button
            onClick={() => wallRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="group relative flex flex-col items-start gap-1 text-left px-5 py-4 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 hover:border-white/25 hover:scale-[1.02] active:scale-95 transition-all duration-300"
          >
            <span className="flex items-center gap-2 w-full text-white font-black text-sm uppercase tracking-[0.12em]">
              <Compass size={17} className="text-small-orange" /> Explore
              <ArrowRight size={15} className="ml-auto opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all" />
            </span>
            <span className="text-[12px] font-medium normal-case tracking-normal text-white/55 leading-snug">
              Everything creators are making — all in one place.
            </span>
          </button>
          <button
            onClick={() => onNavigate('CREATOR_HUB')}
            style={{ background: 'var(--pj-grad-ember)' }}
            className="group relative flex flex-col items-start gap-1 text-left px-5 py-4 rounded-2xl border border-white/15 hover:border-white/35 hover:scale-[1.02] active:scale-95 transition-all duration-300"
          >
            <span className="flex items-center gap-2 w-full text-white font-black text-sm uppercase tracking-[0.12em]">
              <Rocket size={17} /> Create
              <ArrowRight size={15} className="ml-auto opacity-0 group-hover:opacity-100 group-hover:translate-x-1 transition-all" />
            </span>
            <span className="text-[12px] font-medium normal-case tracking-normal text-white/80 leading-snug">
              Publish everything from one profile — and keep up to 100%.
            </span>
          </button>
        </div>
      </div>

      {/* masthead row */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5 mb-5">
        <div className="min-w-0">
          <h1 className="text-4xl md:text-6xl font-black uppercase tracking-tighter text-white leading-[0.85] italic select-none">
            Plajah <span className="pj-text-ember inline-block pr-[0.2em]">Front Row</span>
          </h1>
          {/* Atrium issue line — real numbers, refreshed daily */}
          <p className="mt-3 text-[10px] font-black uppercase tracking-[0.28em] text-white/40 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{timeOfDay}</span><span aria-hidden="true">·</span>
            <span>{issueDate}</span><span aria-hidden="true">·</span>
            <span className="text-small-orange">{freshLine}</span>
          </p>
        </div>
        {!isPublicView && (
          <div className="relative inline-flex items-center justify-center self-start lg:self-auto shrink-0">
            <span className="absolute inset-0 rounded-full bg-small-orange opacity-25 animate-ping" style={{ animationDuration: '2s' }} />
            <button
              onClick={onOpenCreator}
              className="relative inline-flex items-center gap-2 px-6 py-3 bg-small-orange text-white rounded-full text-[10px] font-black uppercase tracking-widest hover:scale-105 transition-transform shadow-lg shadow-small-orange/40"
            >
              <Upload size={13} /> Creators Upload Here
            </button>
          </div>
        )}
      </div>

      {/* Signal ticker — always on; aggregates live activity, releases, news,
          markets & followed podcasts, each item individually clickable. */}
      <SignalTicker
        albums={albums}
        liveCount={liveCount}
        liveFeeds={liveFeeds}
        reducedMotion={reducedMotion}
        onSelectItem={onSelectItem}
        onNavigate={onNavigate}
      />

      {/* the panorama wall */}
      <div
        ref={wallRef}
        className="flex gap-[3px] rounded-[1.75rem] overflow-hidden border border-white/10 bg-black/40 overflow-x-auto sm:overflow-x-hidden snap-x snap-mandatory sm:snap-none no-scrollbar"
        style={{ height: 'clamp(360px, 52vh, 560px)' }}
      >
        {decks.map((deck, i) => (
          <PanoramaColumn
            key={i}
            deck={deck}
            offsetMs={i * 2400}
            reducedMotion={reducedMotion}
            onSelectItem={onSelectItem}
            onNavigate={onNavigate}
          />
        ))}
      </div>
      <p className="mt-2 text-right text-[9px] font-black uppercase tracking-[0.24em] text-white/25 select-none">
        Hover a pane to unmute · every door is open
      </p>
    </div>
  );
};

/* ── Premiere rails — Plajah Horror Classics Carousel + per-service new-release strips ── */
export const ArchiveRails: React.FC<{
  albums: Album[];
  onSelectItem: (album: Album) => void;
  onOpenBooks?: () => void;
  onOpenHalloween?: () => void;
}> = ({ albums, onSelectItem, onOpenBooks, onOpenHalloween }) => {
  const halloweenCarouselRef = useRef<HTMLDivElement>(null);

  // Same cached Gutendex source as the hero + Books page.
  const [classics, setClassics] = useState<ArchiveBook[]>([]);
  useEffect(() => {
    let alive = true;
    fetchClassicBooks('').then(books => {
      if (alive) setClassics(books.filter(b => b.coverImage).slice(0, 12));
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  const pumpkinPatchHero = useMemo<Album>(() => {
    const found = albums.find(a => a.id === PUMPKIN_PATCH_HERO_ALBUM.id || /pumpkin\s*patch/i.test(a.title || ''));
    return found
      ? ({
          ...PUMPKIN_PATCH_HERO_ALBUM,
          ...found,
          // Showcase art always features Pumpkin Patch, whatever the stored album header holds.
          coverImage: found.coverImage || PUMPKIN_PATCH_HERO_ALBUM.coverImage,
          headerImage: PUMPKIN_PATCH_HERO_ALBUM.headerImage,
          subType: found.subType || 'MOVIE',
          category: 'MOVIE',
        } as Album)
      : (PUMPKIN_PATCH_HERO_ALBUM as Album);
  }, [albums]);

  const scrollHalloweenCarousel = (dir: 'left' | 'right') => {
    const el = halloweenCarouselRef.current;
    if (!el) return;
    const step = Math.max(320, Math.round(el.clientWidth * 0.72));
    el.scrollBy({ left: dir === 'left' ? -step : step, behavior: 'smooth' });
  };

  const halloweenShareUrl = useMemo(() => buildShareUrl('taleoCollection', 'halloween'), []);
  const halloweenShareImage = pumpkinPatchHero.headerImage || pumpkinPatchHero.coverImage;

  const handlePostHalloweenCurationToPlajah = async () => {
    if (!auth.currentUser) {
      await loginWithGoogle();
      if (!auth.currentUser) throw new Error('Sign in required');
    }
    await createPost({
      text: `🎃 Exploring Plajah Horror Classics — headlined by Brian James Gage’s "Pumpkin Patch" alongside ${CURATED_HALLOWEEN_FILMS.length} restored horror, Korean gothic & silent classics on Cinema!`,
      isPublic: true,
      tags: ['HalloweenCuration', 'Taleo', 'PumpkinPatch', 'HorrorCinema'],
      assetEmbed: {
        type: 'TALEO_COLLECTION',
        id: 'halloween',
        title: `🎃 Plajah Horror Classics — Pumpkin Patch & ${CURATED_HALLOWEEN_FILMS.length} Classics`,
        subtitle: 'Headlined by Brian James Gage’s Pumpkin Patch · Korean Gothic · Midnight Horror',
        imageUrl: halloweenShareImage,
      },
      media: halloweenShareImage
        ? [
            {
              type: 'PHOTO' as any,
              url: halloweenShareImage,
              title: `🎃 Plajah Horror Classics — Pumpkin Patch & ${CURATED_HALLOWEEN_FILMS.length} Classics`,
            },
          ]
        : undefined,
    } as any);
  };

  const handleExploreHalloween = () => {
    try {
      sessionStorage.setItem('plajah:taleo:initialSubView', 'HALLOWEEN');
    } catch {}
    onOpenHalloween?.();
  };

  const rails = useMemo(() => {
    const byType = (types: string[]) => albums.filter(a => types.includes(a.type || 'MUSIC') && a.coverImage && !a.isDraft).slice(0, 12);
    return [
      { title: 'Fresh on Chora', sub: 'Music', items: byType(['MUSIC']) },
      { title: 'New on Cinema & Reello', sub: 'Film · TV · Video', items: byType(['VIDEO']) },
      { title: 'Just published on Lorea', sub: 'Books · Comics', items: byType(['BOOK']) },
    ].filter(r => r.items.length > 0);
  }, [albums]);

  return (
    <div className="mb-12 space-y-8">
      {/* ── Plajah Horror Classics Carousel Row (directly underneath the main header images carousel) ── */}
      <div
        className="relative rounded-[1.75rem] border border-orange-500/25 p-5 sm:p-6 overflow-hidden shadow-[0_24px_60px_-20px_rgba(255,106,0,0.22)]"
        style={{
          background:
            'radial-gradient(85% 120% at 0% 0%, rgba(255,106,0,0.18) 0%, transparent 55%), radial-gradient(70% 100% at 100% 100%, rgba(147,51,234,0.16) 0%, transparent 55%), rgba(12,7,6,0.88)',
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-orange-500/20 border border-orange-400/35 text-[9px] font-black uppercase tracking-[0.22em] text-orange-300">
                <Ghost size={11} className="text-orange-400" /> Seasonal Curation · Cinema
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-[9px] font-black uppercase tracking-[0.2em] text-white/55">
                Hero Feature + {CURATED_HALLOWEEN_FILMS.length} Classics
              </span>
            </div>
            <div className="flex flex-wrap items-baseline gap-3">
              <h3 className="text-xl sm:text-2xl font-black italic uppercase tracking-tight text-white">
                🎃 Plajah Horror Classics
              </h3>
              <span className="text-[10px] font-bold uppercase tracking-[0.22em] text-orange-200/60">
                Headlined by Pumpkin Patch · Korean Gothic · Midnight Classics
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <ShareButton
              title={`Plajah Horror Classics · Pumpkin Patch & ${CURATED_HALLOWEEN_FILMS.length} Classics`}
              artist="Headlined by Brian James Gage"
              text={`Stream Brian James Gage’s "Pumpkin Patch" alongside ${CURATED_HALLOWEEN_FILMS.length} restored horror, Korean gothic & silent classics in Plajah Horror Classics`}
              url={halloweenShareUrl}
              imageUrl={halloweenShareImage}
              contentType="movie"
              ctaText="🎃 EXPLORE PLAJAH HORROR CLASSICS"
              plajahLabel="Share Plajah Horror Classics"
              onPostToPlajah={handlePostHalloweenCurationToPlajah}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/8 hover:bg-white/15 border border-white/15 text-[9px] font-black uppercase tracking-[0.18em] text-white transition-all cursor-pointer"
            >
              <Share2 size={12} className="text-orange-300" />
              <span>Share Curation</span>
            </ShareButton>
            {onOpenHalloween && (
              <button
                type="button"
                onClick={handleExploreHalloween}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-black text-[9px] font-black uppercase tracking-[0.18em] transition-all shadow-md shadow-orange-500/20"
              >
                Full Halloween Vault <ArrowRight size={12} />
              </button>
            )}
            <div className="hidden sm:flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={() => scrollHalloweenCarousel('left')}
                aria-label="Scroll Halloween carousel left"
                className="w-8 h-8 rounded-full bg-black/50 hover:bg-white/15 border border-white/15 flex items-center justify-center text-white/75 hover:text-white transition-colors"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => scrollHalloweenCarousel('right')}
                aria-label="Scroll Halloween carousel right"
                className="w-8 h-8 rounded-full bg-black/50 hover:bg-white/15 border border-white/15 flex items-center justify-center text-white/75 hover:text-white transition-colors"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        </div>

        <div
          ref={halloweenCarouselRef}
          className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1 snap-x snap-mandatory"
        >
          {/* #1 — Featured Hero Spotlight Card: Pumpkin Patch */}
          <button
            type="button"
            onClick={() => onSelectItem(pumpkinPatchHero)}
            className="group relative shrink-0 w-[275px] sm:w-[320px] snap-start text-left outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded-2xl"
          >
            <div className="relative w-full h-[210px] rounded-2xl overflow-hidden border-2 border-orange-500/45 group-hover:border-orange-400 transition-all group-hover:-translate-y-1 duration-300 shadow-[0_14px_34px_rgba(255,106,0,0.25)]">
              <img
                src={pumpkinPatchHero.headerImage || pumpkinPatchHero.coverImage}
                alt={pumpkinPatchHero.title}
                onError={(e) => {
                  const img = e.currentTarget;
                  if (pumpkinPatchHero.coverImage && img.src !== pumpkinPatchHero.coverImage) {
                    img.src = pumpkinPatchHero.coverImage;
                  }
                }}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.12) 38%, rgba(12,6,4,0.92) 100%)',
                }}
              />
              <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gradient-to-r from-orange-500 to-amber-500 text-black text-[8px] font-black uppercase tracking-[0.18em] shadow">
                  <Sparkles size={9} /> Hero Content
                </span>
                <span className="px-2 py-0.5 rounded-full bg-black/65 border border-white/15 text-[8px] font-black uppercase tracking-widest text-orange-200 backdrop-blur-sm">
                  {(pumpkinPatchHero as any).runtime || '58 min'} · {(pumpkinPatchHero as any).year || '2026'}
                </span>
              </div>
              <div className="absolute bottom-3 left-3 right-3">
                <p className="text-[8px] font-black uppercase tracking-[0.22em] text-orange-300 mb-0.5">
                  Featured Film · Dir. {pumpkinPatchHero.artist}
                </p>
                <h4 className="text-lg font-black italic uppercase tracking-tight text-white leading-none">
                  {pumpkinPatchHero.title}
                </h4>
                <p className="text-[10px] text-white/70 line-clamp-2 mt-1 leading-snug">
                  {cleanDescription(pumpkinPatchHero.description)}
                </p>
                <span className="inline-flex items-center gap-1.5 mt-2 px-3 py-1 rounded-full bg-white text-black group-hover:bg-orange-400 transition-colors text-[8px] font-black uppercase tracking-[0.18em]">
                  <Play size={9} fill="currentColor" /> Watch Hero Film
                </span>
              </div>
            </div>
            <p className="mt-2 text-[11px] font-black text-orange-300 leading-tight line-clamp-1">
              🎃 {pumpkinPatchHero.title} — Official Halloween Hero
            </p>
            <p className="text-[10px] text-white/50 line-clamp-1">
              {pumpkinPatchHero.artist} · {(pumpkinPatchHero as any).genre || 'Action · Horror · Satire'}
            </p>
          </button>

          {/* #2–#14 — All Curated Halloween Classics (including KOFA's The Housemaid 1960, Weimar & Midnight Horror) */}
          {CURATED_HALLOWEEN_FILMS.map(film => {
            const poster = film.posterUrl || film.thumbnailUrl || `https://archive.org/services/img/${film.identifier}`;
            const sourceBadge =
              film.source === 'KOFA'
                ? 'KOFA 4K'
                : film.source === 'EUROPEANA'
                  ? 'European Archive'
                  : film.runtime || 'Classic';
            return (
              <button
                key={film.identifier}
                type="button"
                onClick={() => onSelectItem(archiveVideoToAlbum(film))}
                className="group relative shrink-0 w-[152px] snap-start text-left outline-none focus-visible:ring-2 focus-visible:ring-orange-400 rounded-2xl"
              >
                <div className="relative w-[152px] h-[210px] rounded-2xl overflow-hidden border border-white/10 group-hover:border-orange-400/50 transition-all group-hover:-translate-y-1 duration-300 bg-black/50">
                  <img
                    src={poster}
                    alt={film.title}
                    onError={onThumbError}
                    loading="lazy"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(0,0,0,0.4) 0%, transparent 38%, rgba(0,0,0,0.88) 100%)',
                    }}
                  />
                  <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                    {film.year && (
                      <span className="px-2 py-0.5 rounded-md bg-black/65 border border-white/15 text-[8px] font-black uppercase tracking-widest text-orange-300 backdrop-blur-sm">
                        {film.year}
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md bg-black/65 border border-white/10 text-[7px] font-black uppercase tracking-widest text-white/75 backdrop-blur-sm truncate">
                      {sourceBadge}
                    </span>
                  </div>
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/35">
                    <span className="w-10 h-10 rounded-full bg-orange-500 text-black flex items-center justify-center shadow-lg shadow-orange-500/40 scale-90 group-hover:scale-100 transition-transform">
                      <Play size={15} fill="currentColor" className="ml-0.5" />
                    </span>
                  </div>
                  {film.curatorNote && (
                    <div className="absolute bottom-2 left-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                      <p className="text-[9px] text-orange-100/90 leading-snug line-clamp-2 bg-black/75 backdrop-blur-sm rounded-lg px-2 py-1 border border-orange-400/20">
                        {film.curatorNote}
                      </p>
                    </div>
                  )}
                </div>
                <p className="mt-2 text-[11px] font-bold text-white/90 group-hover:text-orange-300 transition-colors leading-tight line-clamp-1">
                  {film.title}
                </p>
                <p className="text-[10px] text-white/45 line-clamp-1">
                  {film.director ? `${film.director} · ${film.genre}` : film.genre}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {rails.map(rail => (
        <div key={rail.title}>
          <div className="flex items-baseline gap-3 mb-3">
            <h3 className="text-base font-black italic tracking-tight text-white">{rail.title}</h3>
            <span className="text-[9px] font-black uppercase tracking-[0.24em] text-white/30">{rail.sub}</span>
          </div>
          <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
            {rail.items.map(album => (
              <button
                key={album.id}
                type="button"
                onClick={() => onSelectItem(album)}
                className="group relative shrink-0 w-[150px] text-left outline-none focus-visible:ring-2 focus-visible:ring-small-orange rounded-xl"
              >
                <div className="relative w-[150px] h-[150px] rounded-xl overflow-hidden border border-white/10 group-hover:border-white/25 transition-all group-hover:-translate-y-1 duration-300">
                  <div
                    className="absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
                    style={{ backgroundImage: `url(${album.promoKit?.keyArtUrl || album.coverThumb || album.coverImage})` }}
                  />
                  <div className="absolute inset-0" style={{ background: 'linear-gradient(0deg, rgba(0,0,0,0.65), transparent 55%)' }} />
                </div>
                <p className="mt-2 text-[11px] font-bold text-white/85 leading-tight line-clamp-2">{album.title}</p>
                <p className="text-[10px] text-white/40 line-clamp-1">{album.artist}</p>
              </button>
            ))}
          </div>
        </div>
      ))}

      {/* Lorea classics — the open library, always stocked */}
      {classics.length > 0 && (
        <div>
          <div className="flex items-baseline gap-3 mb-3">
            <h3 className="text-base font-black italic tracking-tight text-white">Classics on Lorea</h3>
            <span className="text-[9px] font-black uppercase tracking-[0.24em] text-white/30">Open library · read free</span>
          </div>
          <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
            {classics.map(book => (
              <button
                key={book.id}
                type="button"
                onClick={() => { if (!openArchiveBook(book)) onOpenBooks?.(); }}
                className="group relative shrink-0 w-[118px] text-left outline-none focus-visible:ring-2 focus-visible:ring-small-orange rounded-xl"
              >
                <div className="relative w-[118px] h-[168px] rounded-xl overflow-hidden border border-white/10 group-hover:border-white/25 transition-all group-hover:-translate-y-1 duration-300">
                  <div
                    className="absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
                    style={{ backgroundImage: `url(${book.coverImage})` }}
                  />
                  <div className="absolute inset-0" style={{ background: 'linear-gradient(0deg, rgba(0,0,0,0.6), transparent 50%)' }} />
                </div>
                <p className="mt-2 text-[11px] font-bold text-white/85 leading-tight line-clamp-2">{book.title}</p>
                <p className="text-[10px] text-white/40 line-clamp-1">{(book.authors || []).join(', ')}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default GlobalArchiveHero;
