// Plajah game page · Concourse layout (Steam-style): media viewer with the commercial first, screenshots,
// a sticky side card with Play now / Invite / Go live, then about, Plajah synergy, achievements and the board.
import React, { useEffect, useRef, useState } from 'react';
import { Play, UserPlus, Radio, Music, Swords, ExternalLink, Download, Check, Trash2, Monitor } from 'lucide-react';
import type { PlajahGameEntry } from '../../data/plajahGamesCatalog';
import GameCommercialPlayer from './GameCommercialPlayer';
import { PostGameButton } from './social/PostGameButton';
import { BASE_ACHIEVEMENTS } from '../../services/achievementService';
import { gamer, failed, isSignedIn, type GamerProfile, type LeaderRow } from '../../services/gamerNet/client';
import { ACHIEVEMENTS } from '../../services/gamerNet/score';
import { launchTemplateProjectInChora } from '../../services/melos/eraClashChoraLaunch';
import {
  clearBrowserGameCache,
  getBrowserGameCacheStatus,
  installBrowserGameCache,
  type BrowserCacheProgress,
  type BrowserGameCacheStatus,
} from '../../services/gamePackages/browserCache';
import {
  CATEGORY_LABEL,
  copyInvite,
  formatPlayedAgo,
  GameThumb,
  getLastPlayedAt,
  hasLocalSave,
  RECENT_PLAYS_EVENT,
  shortTitle,
  useConcourseFont,
} from './concourse/shared';

interface GameDetailPageProps {
  game: PlajahGameEntry;
  onBack: () => void;
  onPlayNow: (game: PlajahGameEntry) => void;
  onGoLive?: (game: PlajahGameEntry) => void;
}

/** Gamer Network game ids that have ranked boards (registry GAMES). */
const BOARD_ID: Record<string, string> = { 'cyber-ttt': 'ttt', chess: 'chess', checkers: 'checkers', dominoes: 'dominoes', spades: 'spades', euchre: 'euchre', bidwhist: 'bidwhist', pool: 'pool8' };

/** How a ranked table achievement is earned, from its id (services/gamerNet/score.ts tableAchievements). */
const howEarned = (id: string): string | null => {
  const [game, what] = id.split('.');
  const how: Record<string, string> = { 'first-win': 'Win your first online match', 'streak-3': 'Win 3 online matches in a row', 'wins-10': 'Win 10 online matches', 'rating-1400': 'Reach a rating of 1400' };
  return how[what] ? `${game === 'pool8' ? '8-ball: ' : game === 'pool9' ? '9-ball: ' : ''}${how[what]}` : null;
};

export const GameDetailPage: React.FC<GameDetailPageProps> = ({ game, onBack, onPlayNow, onGoLive }) => {
  useConcourseFont();
  const [media, setMedia] = useState(-1); // -1 = commercial
  const [me, setMe] = useState<GamerProfile | null>(null);
  const [board, setBoard] = useState<LeaderRow[]>([]);
  const [notice, setNotice] = useState('');
  const [cacheStatus, setCacheStatus] = useState<BrowserGameCacheStatus | null>(null);
  const [cacheBusy, setCacheBusy] = useState(false);
  const [cacheProg, setCacheProg] = useState<BrowserCacheProgress | null>(null);
  const [ledgerLastPlayedAt, setLedgerLastPlayedAt] = useState<number | null>(null);
  const [recentTick, setRecentTick] = useState(0);
  const cacheAbortRef = useRef<AbortController | null>(null);
  const inDesktopApp = typeof window !== 'undefined' && Boolean((window as unknown as { __PLAJAH_WINUI__?: unknown; chrome?: { webview?: unknown } }).__PLAJAH_WINUI__ || (window as unknown as { chrome?: { webview?: unknown } }).chrome?.webview);

  useEffect(() => {
    setMedia(-1); setNotice(''); window.scrollTo?.(0, 0);
    cacheAbortRef.current?.abort();
    setCacheBusy(false); setCacheProg(null);
    let alive = true;
    void getBrowserGameCacheStatus(game.id).then((st) => { if (alive) setCacheStatus(st); });
    return () => { alive = false; cacheAbortRef.current?.abort(); };
  }, [game.id]);

  const handleInstallBrowserCache = async () => {
    if (cacheBusy) return;
    const ctrl = new AbortController();
    cacheAbortRef.current = ctrl;
    setCacheBusy(true);
    setNotice('Caching core world data in your browser for faster launches…');
    try {
      const next = await installBrowserGameCache(game.id, (p) => setCacheProg(p), ctrl.signal);
      setCacheStatus(next);
      setNotice(next.ready ? 'Cached in browser — future launches will load straight from local disk.' : 'Partially cached in browser.');
    } finally {
      setCacheBusy(false);
      setCacheProg(null);
    }
  };

  const handleClearBrowserCache = async () => {
    if (cacheBusy) return;
    const next = await clearBrowserGameCache(game.id);
    setCacheStatus(next);
    setNotice('Cleared browser fast-load cache for this game.');
  };

  useEffect(() => {
    const onRecent = () => setRecentTick((n) => n + 1);
    window.addEventListener(RECENT_PLAYS_EVENT, onRecent);
    return () => window.removeEventListener(RECENT_PLAYS_EVENT, onRecent);
  }, []);

  useEffect(() => {
    if (!isSignedIn()) return;
    let alive = true;
    void gamer.me().then(r => {
      if (!alive || failed(r)) return;
      setMe(r.profile);
      if (r.profile?.uid) {
        void gamer.history(r.profile.uid, 40).then(h => {
          if (!alive || failed(h)) return;
          const hit = (h.entries ?? [])
            .filter(e => e.game === game.id || (game.id === 'cyber-ttt' && e.game === 'ttt') || (game.id === 'pool' && /^pool[89]$/.test(e.game ?? '')))
            .sort((a, b) => b.at - a.at)[0];
          setLedgerLastPlayedAt(hit?.at ?? null);
        });
      }
    });
    return () => { alive = false; };
  }, [game.id]);

  useEffect(() => {
    const id = BOARD_ID[game.id]; setBoard([]);
    if (!id) return;
    let alive = true;
    void gamer.leaderboard(id, 10).then(r => { if (alive && !failed(r)) setBoard(r.players ?? []); });
    return () => { alive = false; };
  }, [game.id]);

  const achievements = game.achievementTriggers.map(trig => {
    const base = BASE_ACHIEVEMENTS.find(a => a.triggerType === trig);
    const net = ACHIEVEMENTS.find(a => a.id === trig || a.id === trig.toLowerCase());
    const unlocked = !!me?.achievements?.some(a => a === trig || a === trig.toLowerCase());
    return { id: trig, title: base?.title ?? net?.title ?? trig, description: base?.description ?? howEarned(trig) ?? 'Verified on your Plajah gamer ledger', points: base?.pointsValue ?? net?.points ?? 25, unlocked };
  });

  const lastPlayedAt = recentTick >= 0 ? getLastPlayedAt(game.id, ledgerLastPlayedAt) : null;
  const canResume = Boolean(lastPlayedAt || hasLocalSave(game.id));
  const primaryActionLabel = canResume ? 'Resume' : 'Play now';
  const shots = game.capturePending ? [] : game.screenshots;
  const invite = async () => setNotice(await copyInvite(game));
  const goLive = () => {
    if (onGoLive && game.launch.type === 'live-game') { onGoLive(game); return; }
    window.dispatchEvent(new CustomEvent('plajah:start-broadcast'));
    setNotice('Go Live is opening. Share your game window as the scene.');
  };

  return (
    <div className="gcx-gpage">
      <nav className="gcx-crumb" aria-label="Breadcrumb">
        <button type="button" onClick={onBack}>Games</button><span>/</span>
        <button type="button" onClick={onBack}>{CATEGORY_LABEL[game.category]}</button><span>/</span>
        <span>{shortTitle(game)}</span>
      </nav>
      <div className="gcx-ghead">
        <h1 className="gcx-gtitle">{shortTitle(game)}</h1>
        <div className="gcx-quickbar">
          <button type="button" className="gcx-btn play" onClick={() => onPlayNow(game)}>
            <Play size={17} fill="currentColor" /> {primaryActionLabel}
          </button>
          {game.directUrl && (
            <a
              className="gcx-btn ghost sm"
              href={game.directUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Open in a dedicated browser tab for best performance"
            >
              <ExternalLink size={14} /> Dedicated tab
            </a>
          )}
          <button type="button" className="gcx-btn ghost sm" onClick={invite}>
            <UserPlus size={14} /> Invite
          </button>
          {lastPlayedAt ? (
            <span className="gcx-resume-tag">Played {formatPlayedAgo(lastPlayedAt)}</span>
          ) : canResume ? (
            <span className="gcx-resume-tag">Saved progress</span>
          ) : null}
        </div>
      </div>

      <div className="gcx-gp">
        <div style={{ minWidth: 0 }}>
          <div className="gcx-viewer">
            {media < 0 ? (
              game.commercialVideoUrl
                ? <video src={game.commercialVideoUrl} poster={game.thumbnailUrl} controls playsInline muted autoPlay />
                : <GameCommercialPlayer game={game} onPlayNow={onPlayNow} autoAdvance={false} compact />
            ) : (
              <>
                <img src={shots[media]?.url} alt={shots[media]?.caption ?? game.title} />
                {shots[media]?.caption && <div className="cap">{shots[media].caption}</div>}
              </>
            )}
          </div>
          <div className="gcx-strip" role="group" aria-label="Media">
            <button type="button" aria-pressed={media < 0} onClick={() => setMedia(-1)} aria-label="Commercial"><span className="ad">▶ Commercial</span></button>
            {shots.map((s, i) => (
              <button key={s.url + i} type="button" aria-pressed={media === i} onClick={() => setMedia(i)} aria-label={`Screenshot ${i + 1}`}><img src={s.url} alt="" loading="lazy" /></button>
            ))}
          </div>

          <section className="gcx-sec">
            <h3>About this game</h3>
            <p className="long">{game.longDescription || game.description}</p>
            <ul className="gcx-feats">{game.features.map(f => <li key={f}>{f}</li>)}</ul>
            {game.controls.length > 0 && <ul className="gcx-ctrl">{game.controls.map(c => <li key={c}>{c}</li>)}</ul>}
          </section>

          <section className="gcx-sec">
            <h3>Play it the Plajah way</h3>
            <div className="gcx-syn">
              <button type="button" onClick={invite}><span className="ic"><UserPlus size={17} /></span><b>Invite a friend</b><small>The link opens this page so they can jump in</small></button>
              <button type="button" onClick={goLive}><span className="ic"><Radio size={17} /></span><b>{game.launch.type === 'live-game' ? 'Host it live' : 'Go live'}</b><small>{game.launch.type === 'live-game' ? 'Your audience joins from the stream and the feed' : 'Stream your run with chat'}</small></button>
              {game.synergy.choraProjectId && (
                <button type="button" onClick={() => { launchTemplateProjectInChora(game.synergy.choraProjectId!); setNotice('Opening the soundtrack project in Chora.'); }}><span className="ic"><Music size={17} /></span><b>Open the score in Chora</b><small>Remix the arena music</small></button>
              )}
              {game.synergy.combatAtlas && (
                <button type="button" onClick={() => { window.dispatchEvent(new CustomEvent('OPEN_LABS_DISCIPLINE', { detail: { disciplineId: 'combat' } })); setNotice('Opening the Combat Atlas in Plajah Labs.'); }}><span className="ic"><Swords size={17} /></span><b>Combat Atlas</b><small>The real martial arts behind the moves</small></button>
              )}
              {game.id === 'cyber-ttt' && (
                <PostGameButton what={{ kind: 'play', game: 'ttt' }} className="gcx-synpost" label="Post to your feed · friends play in the timeline" />
              )}
            </div>
          </section>

          {achievements.length > 0 && (
            <section className="gcx-sec">
              <h3>Achievements</h3>
              <div className="gcx-ach">
                {achievements.map(a => (
                  <div key={a.id} className={a.unlocked ? 'got' : ''}>
                    <span className="gcx-medal" aria-hidden>{a.unlocked ? '🏆' : '★'}</span>
                    <span><b>{a.title}</b><small>{a.description}{a.unlocked ? ' · unlocked' : ''}</small></span>
                    <em>+{a.points}</em>
                  </div>
                ))}
              </div>
            </section>
          )}

          {board.length > 0 && (
            <section className="gcx-sec">
              <h3>Ranked leaderboard</h3>
              <div className="gcx-tbl">
                <table className="gcx-lb">
                  <thead><tr><th>#</th><th>Player</th><th>Rating</th><th>W–L–D</th><th>Score</th></tr></thead>
                  <tbody>
                    {board.map(r => (
                      <tr key={r.uid} className={me?.uid === r.uid ? 'me' : ''}>
                        <td>{r.rank}</td><td>{r.name}</td><td>{r.rating ?? '—'}</td><td>{r.wins ?? 0}–{r.losses ?? 0}–{r.draws ?? 0}</td><td>{r.score.toLocaleString('en-US')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <aside className="gcx-side">
          <div className="gcx-capsule"><GameThumb game={game} /></div>
          <p>{game.description}</p>
          <dl className="gcx-kv">
            <dt>Mode</dt><dd>{game.categoryLabel}</dd>
            <dt>Players</dt><dd>{game.playersLabel}</dd>
            <dt>Length</dt><dd>{game.duration}</dd>
            <dt>Engine</dt><dd>{game.engine}</dd>
          </dl>
          <div className="gcx-tags">
            {[game.badge, 'Free to play', 'Gamer Network', game.synergy.liveStream ? 'Stream-ready' : null].filter(Boolean).map(t => <span key={t as string}>{t}</span>)}
          </div>
          <div className="gcx-buy">
            <button type="button" className="gcx-btn play" onClick={() => onPlayNow(game)}><Play size={17} fill="currentColor" /> {primaryActionLabel}</button>
            {game.directUrl && (
              <a
                className="gcx-btn ghost sm"
                href={game.directUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Opens in an isolated browser tab so the game gets its own full CPU & GPU budget"
              >
                <ExternalLink size={14} /> Dedicated window · Best browser FPS
              </a>
            )}
            {cacheStatus?.available && cacheStatus.supported && (
              cacheStatus.ready ? (
                <div style={{ display: 'flex', gap: 6 }}>
                  <div className="gcx-btn ghost sm" style={{ flex: 1, cursor: 'default', borderColor: 'rgba(52,211,153,.35)', color: '#a7f3d0' }}>
                    <Check size={14} /> Fast-load cached ({cacheStatus.approxMb} MB)
                  </div>
                  <button type="button" className="gcx-btn ghost sm" onClick={() => void handleClearBrowserCache()} title="Clear browser fast-load cache" style={{ width: 'auto', padding: '0 12px' }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="gcx-btn ghost sm"
                  disabled={cacheBusy}
                  onClick={() => void handleInstallBrowserCache()}
                  title="Pre-downloads core world data into your browser so launches feel instant"
                >
                  <Download size={14} /> {cacheBusy && cacheProg ? `Caching in browser… ${cacheProg.pct}%` : `Install browser fast-load (~${cacheStatus.approxMb} MB)`}
                </button>
              )
            )}
            <div className="gcx-two">
              <button type="button" className="gcx-btn ghost sm" onClick={invite}><UserPlus size={14} /> Invite</button>
              <button type="button" className="gcx-btn ghost sm" onClick={goLive}><Radio size={14} /> Go live</button>
            </div>
            {!inDesktopApp && (game.category === 'ADVENTURE_3D' || game.id === 'era-clash-3d') && (
              <div className="gcx-free" style={{ display: 'flex', alignItems: 'flex-start', gap: 7, textAlign: 'left', marginTop: 2 }}>
                <Monitor size={14} style={{ flex: 'none', marginTop: 2, opacity: 0.75 }} />
                <span>Optimized for instant browser play. For local-disk HQ packs &amp; maximum settings, play inside the Plajah Desktop App (Windows).</span>
              </div>
            )}
            <div className="gcx-free">Free · plays and achievements save to your Gamer Network ledger</div>
            <div className="gcx-notice" aria-live="polite">{notice}</div>
          </div>
        </aside>
      </div>

      <div className="gcx-mob-cta" aria-label="Quick launch">
        <button type="button" className="gcx-btn play" onClick={() => onPlayNow(game)}>
          <Play size={17} fill="currentColor" /> {primaryActionLabel} {shortTitle(game)}
        </button>
        {game.directUrl && (
          <a
            className="gcx-btn ghost"
            href={game.directUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open in dedicated browser tab"
            title="Open in dedicated tab"
          >
            <ExternalLink size={16} />
          </a>
        )}
      </div>
    </div>
  );
};

export default GameDetailPage;
