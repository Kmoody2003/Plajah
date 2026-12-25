// Table games on the Gamer Network (chess, checkers, dominoes, Spades, Euchre, Bid Whist): one shell for
// local play against the CPU and server-refereed online matches (quick match, invite code, rematch). The rules
// modules in services/gamerNet/games are shared with the server, so the board only offers moves the referee accepts.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Cpu, Globe, GraduationCap, Lightbulb, Music2, Palette, Sparkles, Trophy, Users, Volume2, VolumeX } from 'lucide-react';
import { gamer, isSignedIn, failed, type MatchView } from '../../../services/gamerNet/client';
import { tableGame } from '../../../services/gamerNet/games/table';
import { thinkMove } from '../../../services/gamerNet/games/tableBot';
import { ChessBoard, CheckersBoard, DominoTable } from './TableBoards';
import CardTable from './CardTable';
import TunkTable from './TunkTable';
import PokerTable from './PokerTable';
import HeartsTable from './HeartsTable';
import * as HT from '../../../services/gamerNet/games/hearts';
import * as TK from '../../../services/gamerNet/games/tunk';
import * as HE from '../../../services/gamerNet/games/holdem';
import { MatchTogether } from '../together/MatchTogether';
import HowToPlay from '../howto/HowToPlay';
import SoloTable, { SOLO_GAMES } from './SoloTable';
import TourneyHub from './TourneyHub';
import { coachTip, howTo, isNewTo } from '../../../services/gamerNet/howto';
import { VenueBackdrop } from '../cards/VenueBackdrop';
import { SpotFrame, SpotPicker, inPlace, spotName, type SpotId } from './PlaySpots';
import ParlorLocker from '../cards/ParlorLocker';
import { applyLedger, recordParlor, useNitro, useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import { NitroBurst, NitroToggle } from '../cards/NitroBurst';
import { startParlorSync } from '../../../services/gamerNet/cosmetics/cloud';
import { setSfxRoom, useSfxPrefs } from '../../../services/gamerNet/sfx/parlorSfx';
import { useTableMoments } from './useTableMoments';
import TableFx from './TableFx';
import type { RhythmSettings } from './RhythmCheckers';
import type { GrooveTempo } from '../../../services/gamerNet/rhythm/checkersGroove';
import GameInviteSheet from '../together/GameInviteSheet';
import { auth } from '../../../services/firebase';


const GAME_EMBLEM: Record<string, string> = {
  chess: '♞', checkers: '⛀', dominoes: '🁫', spades: '♠', euchre: '♣', bidwhist: '♦', tunk: '🃏', holdem: '♠', hearts: '♥',
};

export interface BoardProps { game: string; state: string; you: 0 | 1; myTurn: boolean; names: [string, string]; onMove(move: unknown): void; rhythm?: RhythmSettings | null }

function Board(p: BoardProps) {
  if (p.game === 'chess') return <ChessBoard {...p} />;
  if (p.game === 'checkers') return <CheckersBoard {...p} />;
  if (p.game === 'dominoes') return <DominoTable {...p} />;
  if (p.game === 'tunk') return <TunkTable {...p} />;
  if (p.game === 'hearts') return <HeartsTable {...p} />;
  if (p.game === 'holdem') return <PokerTable {...p} />;
  return <CardTable {...p} />;
}

type Screen = 'lobby' | 'cpu' | 'online';

/** Coach line for the vs-CPU table. Tunk and Hold'em ship their own coach next to their rules. */
function tipFor(game: string, view: string, you: number): string {
  if (game === 'tunk') return TK.coachTip(view, you);
  if (game === 'hearts') return HT.coachTip(view, you);
  if (game === 'holdem') return HE.coachTip(view, you);
  return coachTip(game, view, you);
}

type TableProps = { gameId: string; onExit(): void; onOpenLeaderboard?(): void; /** Seat me at this invite table on open (link, chat card, post). */ joinCode?: string };

/** Table games (2 seats, vs CPU or online) and solo card games share one entry point. */
export default function TableGame(p: TableProps) {
  if (SOLO_GAMES[p.gameId]) return <SoloTable gameId={p.gameId} onExit={p.onExit} />;
  if (!tableGame(p.gameId)) return null;
  return <PairTable {...p} />;
}

function PairTable({ gameId, onExit, onOpenLeaderboard, joinCode: arrivingCode }: TableProps) {
  const g = tableGame(gameId)!;
  const [learn, setLearn] = useState(false);
  const [coach, setCoach] = useState(() => isNewTo(gameId));
  const newHere = useMemo(() => isNewTo(gameId), [gameId, learn]); // eslint-disable-line react-hooks/exhaustive-deps
  const [screen, setScreen] = useState<Screen>('lobby');
  const [locker, setLocker] = useState(false);
  const [tourney, setTourney] = useState(false);
  const look = useParlorLook();
  const [nitro, setNitro] = useNitro();
  const cpuGame = useRef(0);
  const [sfx, setSfx] = useSfxPrefs();
  const [rhythmOn, setRhythmOn] = useState(false);
  const [tempo, setTempo] = useState<GrooveTempo>('groove');
  // Signed-in players: verified ledger plays set a floor under Parlor XP, so the look follows them across devices.
  useEffect(() => { startParlorSync(); }, []);
  useEffect(() => { if (!isSignedIn()) return; void gamer.me().then(r => { if (!failed(r)) applyLedger(r.profile.games ?? {}, r.profile.localPlays ?? 0); }); }, []);

  // ───────────── local vs CPU (you are seat 0)
  const [local, setLocal] = useState<string>('');
  const localOutcome = local ? g.outcome(local) : null;
  const localTurn = local && !localOutcome ? g.seatToMove(local) : -1;
  const recorded = useRef(false);
  const startCpu = (rhythm = rhythmOn) => { setRhythmOn(rhythm && g.id === 'checkers'); recorded.current = false; cpuGame.current += 1; setLocal(g.initial()); setScreen('cpu'); };
  const localView = local ? (g.viewFor ? g.viewFor(local, 0) : local) : '';
  const cpuTip = useMemo(() => (coach && screen === 'cpu' && localView && localTurn === 0 ? tipFor(g.id, localView, 0) : ''), [coach, screen, localView, localTurn, g.id]);
  // The last tip stays up, dimmed, while the CPU plays, so the table below never jumps.
  const shownTip = useRef('');
  if (cpuTip) shownTip.current = cpuTip; else if (!coach || screen !== 'cpu') shownTip.current = '';
  const localMove = (mv: unknown) => { if (localTurn !== 0) return; const n = g.apply(local, 0, mv); if (n) setLocal(n); };
  useEffect(() => {
    if (screen !== 'cpu' || localTurn !== 1) return;
    // The CPU thinks in a worker while the last move settles on the table; both must finish before it plays.
    let live = true;
    const view = g.viewFor ? g.viewFor(local, 1) : local;
    const settle = new Promise<void>(r => setTimeout(r, g.partnered ? 700 : 520));
    void Promise.all([thinkMove(g.id, view, 1), settle]).then(([move]) => {
      if (!live) return;
      const n = g.apply(local, 1, move);
      if (n) setLocal(n);
    });
    return () => { live = false; };
  }, [screen, local, localTurn, g]);
  useEffect(() => {
    if (screen !== 'cpu' || !localOutcome || recorded.current) return;
    recorded.current = true;
    recordParlor(!localOutcome.draw && localOutcome.winnerSeat === 0 ? 'win' : 'play');
    if (isSignedIn()) void gamer.local(g.id, localOutcome.draw ? 'draw' : localOutcome.winnerSeat === 0 ? 'win' : 'loss', 'cpu');
  }, [screen, localOutcome, g.id]);

  // ───────────── online
  const [matchId, setMatchId] = useState<string | null>(null);
  const [mv, setMv] = useState<MatchView | null>(null);
  const [searching, setSearching] = useState(false);
  const [waitedMs, setWaitedMs] = useState(0);
  const [inviteCode, setInviteCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [netError, setNetError] = useState('');
  const [freshNote, setFreshNote] = useState('');
  const [signedIn, setSignedIn] = useState(isSignedIn());
  useEffect(() => auth.onAuthStateChanged(u => setSignedIn(!!u && !u.isAnonymous)), []);
  const [busy, setBusy] = useState(false);
  const [clock, setClock] = useState(0);
  const skew = useRef(0);
  const applyView = useCallback((v: MatchView) => { skew.current = v.serverNow - Date.now(); setMv(v); }, []);

  useEffect(() => {
    if (!searching) return;
    let alive = true;
    const tick = async () => {
      const r = await gamer.pollQueue(g.id);
      if (!alive) return;
      if (failed(r)) { setNetError(r.error); return; }
      if (r.status === 'matched' && r.matchId) { setSearching(false); setMatchId(r.matchId); setScreen('online'); }
      else if (r.waitedMs !== undefined) setWaitedMs(r.waitedMs);
    };
    const h = setInterval(tick, 1500);
    return () => { alive = false; clearInterval(h); };
  }, [searching, g.id]);
  const searchingRef = useRef(false); searchingRef.current = searching;
  useEffect(() => () => { if (searchingRef.current) void gamer.leaveQueue(g.id); }, [g.id]);

  const m = mv?.match;
  const you = (mv?.you ?? -1) as -1 | 0 | 1;
  const onlineTurn = m && m.status === 'active' ? g.seatToMove(m.state) : -1;
  const myTurn = you >= 0 && onlineTurn === you;
  useEffect(() => {
    if (!matchId) return;
    let alive = true;
    const tick = async () => {
      const r = await gamer.match(matchId);
      if (!alive) return;
      if (failed(r)) { if (r.httpStatus !== 0) setNetError(r.error); return; }
      setNetError(''); applyView(r);
      if (r.match.nextMatchId) { setMatchId(r.match.nextMatchId); setMv(null); }
    };
    void tick();
    const done = m?.status === 'done';
    const waitingRematch = done && (m?.rematchVotes?.length ?? 0) > 0 && !m?.nextMatchId;
    if (done && !waitingRematch) return () => { alive = false; };
    const h = setInterval(tick, myTurn ? 3000 : 1200);
    return () => { alive = false; clearInterval(h); };
  }, [matchId, myTurn, m?.status, m?.rematchVotes?.length, m?.nextMatchId, applyView]);

  useEffect(() => {
    if (!m || m.status !== 'active') { setClock(0); return; }
    const upd = () => setClock(Math.max(0, Math.ceil((m.moveDeadline - (Date.now() + skew.current)) / 1000)));
    upd(); const h = setInterval(upd, 250); return () => clearInterval(h);
  }, [m?.moveDeadline, m?.status]);

  const quickMatch = async () => {
    setNetError(''); setBusy(true);
    const r = await gamer.queue(g.id); setBusy(false);
    if (failed(r)) { setNetError(r.error); return; }
    if (r.status === 'matched' && r.matchId) { setMatchId(r.matchId); setScreen('online'); } else { setWaitedMs(0); setSearching(true); }
  };
  const cancelSearch = async () => {
    setSearching(false);
    const r = await gamer.leaveQueue(g.id);
    if (!failed(r) && r.status === 'matched' && r.matchId) { setMatchId(r.matchId); setScreen('online'); }
  };
  const createInvite = async () => {
    setNetError(''); setBusy(true);
    const r = await gamer.invite(g.id); setBusy(false);
    if (failed(r)) { setNetError(r.error); return; }
    setInviteCode(r.code); setMatchId(r.matchId); setScreen('online');
  };
  const joinInvite = async () => {
    setNetError(''); setBusy(true);
    const r = await gamer.join(joinCode); setBusy(false);
    if (failed(r)) { setNetError(r.error); return; }
    setInviteCode(''); setMatchId(r.matchId); setScreen('online');
  };
  // Arriving from an invite link, a chat card or a post: sit down at once. A taken or expired seat
  // opens a fresh table in the same game for this player (server `auto`), so a tap never dead-ends.
  const arrived = useRef('');
  useEffect(() => {
    if (!arrivingCode || !signedIn || arrived.current === arrivingCode) return;
    arrived.current = arrivingCode;
    setNetError(''); setBusy(true);
    void gamer.join(arrivingCode, { auto: true, game: g.id }).then(r => {
      setBusy(false);
      if (failed(r)) { setNetError(r.error); return; }
      if (r.fresh && r.code) {
        setInviteCode(r.code);
        setFreshNote(r.hostName ? `${r.hostName}'s seat was already taken, so we opened a new ${g.title} table for you. Invite a friend:` : `That invite had expired, so we opened a new ${g.title} table for you. Invite a friend:`);
      } else if (r.host) {
        // Your own link: back to your open table (the code stays on screen to share).
        setInviteCode(arrivingCode);
      } else setInviteCode('');
      setMv(null); setMatchId(r.matchId); setScreen('online');
    });
  }, [arrivingCode, signedIn, g.id, g.title]);

  const onlineMove = async (move: unknown) => {
    if (!m || !matchId || !myTurn || busy) return;
    setBusy(true);
    const r = await gamer.move(matchId, move, m.v);
    setBusy(false);
    if (!failed(r)) { applyView(r); return; }
    setNetError(r.error);
    const again = await gamer.match(matchId); if (!failed(again)) applyView(again);
  };
  const leaveOnline = async () => {
    if (matchId && m && (m.status === 'active' || m.status === 'waiting')) await gamer.resign(matchId);
    setMatchId(null); setMv(null); setInviteCode(''); setScreen('lobby');
  };
  const [spot, setSpot] = useState<SpotId | null>(null);
  const back = () => {
    if (screen === 'online') { void leaveOnline(); return; }
    if (searching) void cancelSearch();
    if (screen === 'lobby') onExit(); else setScreen('lobby');
  };

  const onlineDone = useRef<string | null>(null);
  useEffect(() => {
    if (!m || m.status !== 'done' || !matchId || you < 0 || onlineDone.current === matchId) return;
    onlineDone.current = matchId;
    recordParlor(m.winnerSeat === you ? 'win' : 'play');
  }, [m, matchId, you]);

  const names = useMemo<[string, string]>(() => (m?.cards?.length ? [m.cards[0]?.name || 'Player', m.cards[1]?.name || 'Waiting…'] : ['You', 'CPU']), [m?.cards]);

  // ───────────── sound
  const outcomeFor = (winner: number | null | undefined, draw: boolean, me: number) => (draw || winner === null || winner === undefined ? 'tie' : winner === me ? 'win' : 'lose') as 'win' | 'lose' | 'tie';
  useEffect(() => { setSfxRoom(look.venue.id); }, [look.venue.id]);
  useTableMoments({
    game: g.id,
    me: screen === 'online' ? you : 0,
    onBeat: g.id === 'checkers' && rhythmOn,
    winText: nitro ? '' : g.partnered ? 'Your team wins' : 'You win',
    view: screen === 'cpu' ? localView : screen === 'online' && m && m.status !== 'waiting' && you >= 0 ? m.state : '',
    myTurn: screen === 'online' ? myTurn : localTurn === 0,
    pingTurn: screen === 'online',
    result: screen === 'cpu' && localOutcome ? outcomeFor(localOutcome.winnerSeat, localOutcome.draw, 0) : screen === 'online' && m?.status === 'done' && you >= 0 ? outcomeFor(m.winnerSeat, m.winnerSeat === null, you) : null,
    resultKey: screen === 'cpu' && localOutcome ? `cpu-${cpuGame.current}` : screen === 'online' && m?.status === 'done' ? `online-${matchId}` : '',
  });
  const rhythm: RhythmSettings | null = g.id === 'checkers' && rhythmOn && screen !== 'lobby'
    ? { tempo, onTempo: setTempo, ended: screen === 'cpu' ? !!localOutcome : m?.status === 'done' }
    : null;

  const endLine = (winnerSeat: number | null | undefined, draw: boolean, me: number, reason?: string) => {
    if (draw || winnerSeat === null || winnerSeat === undefined) return 'Draw';
    const won = winnerSeat === me;
    const why = reason === 'timeout' ? (won ? ' — their clock ran out' : ' — your clock ran out') : reason === 'resign' ? (won ? ' — they resigned' : ' — you resigned') : '';
    return (won ? (g.partnered ? 'Your team wins!' : 'You win!') : g.partnered ? 'Their team wins' : 'You lose') + why;
  };

  return (
    <div className={`parlor-touch relative min-h-full w-full overflow-x-hidden bg-gradient-to-b from-[#07110e] via-[#070e12] to-[#05080f] text-white${nitro ? ' nitro' : ''}${nitro && ((screen === 'cpu' && localTurn === 0) || (screen === 'online' && myTurn)) ? ' nitro-myturn' : ''}`} data-testid={`table-${g.id}`}>
      <TableFx />
      {nitro && <NitroBurst
        fire={screen === 'cpu' && localOutcome && !localOutcome.draw && localOutcome.winnerSeat === 0 ? `cpu-${cpuGame.current}` : screen === 'online' && m?.status === 'done' && you >= 0 && m.winnerSeat === you ? `online-${matchId}` : ''}
        title={g.partnered ? 'TEAM WINS' : 'YOU WIN'} />}
      <VenueBackdrop venue={look.venue} className="pointer-events-none fixed inset-0 z-0" />
      {locker && <ParlorLocker onClose={() => setLocker(false)} />}
      {spot && <SpotFrame spot={spot} game={g.id} title={g.title} onExit={() => setSpot(null)} />}
      {tourney && <TourneyHub gameId={g.id} gameTitle={g.title} onClose={() => setTourney(false)} onPlayMatch={id => { setTourney(false); setMv(null); setInviteCode(''); setMatchId(id); setScreen('online'); }} />}
      <header className="relative z-10 flex items-center gap-2 border-b border-amber-400/20 bg-black/45 py-2 pl-2.5 pr-14 sm:pr-16 parlor-head pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-md sm:gap-3 sm:px-4 sm:py-3">
        <button type="button" onClick={back} aria-label={screen === 'lobby' ? 'Back to games' : 'Leave table'} className="tap-chip shrink-0 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-sm font-semibold transition hover:bg-white/15 sm:px-3">←<span className="hidden sm:inline"> {screen === 'lobby' ? 'Games' : 'Leave'}</span></button>
        <div className="flex shrink-0 items-center gap-2.5 lg:min-w-0 lg:shrink">
          <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-gradient-to-br from-amber-500/25 to-emerald-600/20 text-xl text-amber-200 shadow-inner sm:flex">
            {GAME_EMBLEM[g.id] ?? '★'}
          </span>
          <div className="min-w-0">
            <h1 className="text-[14px] leading-tight max-sm:max-w-[4.7rem] sm:whitespace-nowrap font-bold tracking-tight text-amber-50 sm:text-lg">{g.title}</h1>
            <p className="hidden truncate text-xs text-white/60 lg:block">{g.blurb}</p>
          </div>
        </div>
        <div className="ml-auto flex min-w-0 shrink items-center gap-1.5 overflow-x-auto [scrollbar-width:none] sm:shrink-0 sm:gap-2 sm:overflow-visible [&::-webkit-scrollbar]:hidden">
          {howTo(g.id) && <button type="button" onClick={() => setLearn(true)} aria-label="How to play" title="How to play" className="tap-chip inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-sky-500/15 px-2.5 py-1 text-xs font-bold text-sky-100 hover:bg-sky-500/25"><GraduationCap size={14} /><span className="hidden sm:inline">Rules</span></button>}
          {screen === 'cpu' && <button type="button" onClick={() => setCoach(v => !v)} aria-pressed={coach} data-testid="coach-toggle" className={`tap-chip pt-toggle inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-bold `}><Lightbulb size={14} /><span className="hidden sm:inline">Coach {coach ? 'on' : 'off'}</span></button>}
          {g.id === 'checkers' && screen !== 'lobby' && <button type="button" onClick={() => setRhythmOn(v => !v)} aria-pressed={rhythmOn} data-testid="rhythm-toggle" title="Rhythm mode: time your moves to the beat" className={`tap-chip pt-toggle inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-bold `}><Music2 size={14} /><span className="hidden sm:inline">Rhythm {rhythmOn ? 'on' : 'off'}</span></button>}
          <button type="button" onClick={() => setSfx({ on: !sfx.on })} aria-pressed={sfx.on} aria-label={sfx.on ? 'Mute table sounds' : 'Turn table sounds on'} title={sfx.on ? 'Sound on' : 'Sound off'} data-testid="sfx-toggle" className={`tap-chip pt-toggle inline-flex items-center border px-2 py-1 text-xs font-bold `}>{sfx.on ? <Volume2 size={14} /> : <VolumeX size={14} />}</button>
          <NitroToggle on={nitro} onChange={setNitro} />
          <button type="button" onClick={() => setLocker(true)} data-testid="style-open" title="Decks and tables" className="tap-chip inline-flex items-center gap-1.5 rounded-full border border-amber-300/45 bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-100 hover:bg-amber-500/25"><Palette size={14} /><span className="hidden sm:inline">Style</span></button>
          {screen === 'online' && m?.status === 'active' && (
            <div className={`rounded-full border px-3 py-1 text-sm font-bold tabular-nums ${myTurn ? (clock <= 15 ? 'animate-pulse border-rose-400/60 bg-rose-500/25 text-rose-200' : 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200') : 'border-white/15 bg-white/10 text-white/75'}`} data-testid="turn">
              {myTurn ? <>Your move<span className="hidden sm:inline"> · {clock}s</span></> : <>Their move<span className="hidden sm:inline"> · {clock}s</span></>}<span className="sm:hidden"> {clock}s</span>
            </div>
          )}
        </div>
      </header>

      {screen === 'lobby' && (
        <div className="relative z-10 mx-auto flex max-w-md flex-col gap-3.5 p-6">
          <div className="rounded-2xl border border-amber-400/25 bg-black/45 p-5 text-center shadow-2xl backdrop-blur-md">
            <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/40 bg-gradient-to-br from-amber-500/25 via-emerald-500/20 to-black/60 text-3xl text-amber-200 shadow-lg">
              {GAME_EMBLEM[g.id] ?? '★'}
            </div>
            <div className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-amber-300/80">{spotName(look.venue)}</div>
            <h2 className="mt-1 text-2xl font-black tracking-tight text-white">{g.title}</h2>
            <p className="mt-1 text-xs text-white/65">{g.blurb}</p>
          </div>

          {arrivingCode && !signedIn && (
            <div className="rounded-2xl border border-emerald-400/45 bg-emerald-950/60 p-4 text-center shadow-xl backdrop-blur-md" data-testid="invite-guest">
              <p className="font-bold text-emerald-50">You've been invited to play {g.title} on Plajah</p>
              <p className="mt-1 text-xs text-white/70">Sign in and you'll sit right down at your friend's table.</p>
              <button type="button" onClick={() => void import('../../../services/backendService').then(m => m.loginWithGoogle()).catch(() => {})} data-testid="invite-signin"
                className="mt-3 min-h-[48px] w-full rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-base font-black text-slate-950">Sign in to join</button>
            </div>
          )}
          {arrivingCode && signedIn && busy && screen === 'lobby' && (
            <div className="rounded-2xl border border-emerald-400/45 bg-black/55 p-4 text-center font-bold text-emerald-100 backdrop-blur-md" role="status">Taking your seat…</div>
          )}
          {!inPlace() && !arrivingCode && <SpotPicker venue={look.venue} onPick={id => { if (searching) void cancelSearch(); setSpot(id); }} />}
          {howTo(g.id) && (
            <button type="button" onClick={() => setLearn(true)} data-testid="howto-open" className={`flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left font-bold backdrop-blur-md transition ${newHere ? 'border-sky-300/60 bg-sky-500/20 shadow-lg shadow-sky-500/10 hover:bg-sky-500/30' : 'border-white/15 bg-black/40 hover:border-sky-300/40 hover:bg-black/55'}`}>
              <GraduationCap size={22} className="shrink-0 text-sky-300" />
              <span>
                <span className="block text-base">{newHere ? `New to ${g.title}? Learn to play` : 'How to play'}</span>
                <span className="block text-xs font-normal text-white/70">Rules, interactive lessons, then practice with a coach</span>
              </span>
            </button>
          )}
          <button type="button" onClick={() => setLocker(true)} data-testid="style-lobby" className="flex items-center gap-3.5 rounded-2xl border border-white/15 bg-black/40 px-4 py-3 text-left font-bold backdrop-blur-md transition hover:border-amber-300/45 hover:bg-black/55">
            <Palette size={22} className="shrink-0 text-amber-300" />
            <span className="min-w-0">
              <span className="block text-base">Decks &amp; tables</span>
              <span className="block truncate text-xs font-normal text-white/65">{look.skin.name} deck · {look.venue.name} · play to unlock more</span>
            </span>
          </button>
          <button type="button" onClick={() => startCpu(false)} className="flex items-center gap-3.5 rounded-2xl border border-amber-300/45 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-4 py-3.5 text-left font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition hover:brightness-105 active:scale-[0.99]">
            <Cpu size={22} className="shrink-0" />
            <span>
              <span className="block text-base">Play vs CPU</span>
              <span className="block text-xs font-medium opacity-80">{g.partnered ? 'You and a CPU partner against two CPUs' : g.id === 'holdem' ? 'Practice table — play chips only, not rated' : g.id === 'hearts' ? 'You against three CPUs — not rated' : 'Practice table — not rated'}</span>
            </span>
          </button>
          {g.id === 'checkers' && (
            <button type="button" onClick={() => startCpu(true)} data-testid="rhythm-start" className="flex items-center gap-3.5 rounded-2xl border border-fuchsia-400/50 bg-gradient-to-r from-fuchsia-600/35 via-violet-600/30 to-cyan-600/30 px-4 py-3.5 text-left font-bold text-white shadow-lg shadow-fuchsia-500/15 backdrop-blur-md transition hover:brightness-110">
              <Music2 size={22} className="shrink-0 text-fuchsia-200" />
              <span>
                <span className="block text-base">Rhythm Checkers vs CPU</span>
                <span className="block text-xs font-normal text-white/75">Notes stream down the board · land your move on a note, on the beat, for combos</span>
              </span>
            </button>
          )}
          {signedIn ? (
            <>
              {searching ? (
                <div className="rounded-2xl border border-emerald-400/35 bg-black/50 p-4 text-center backdrop-blur-md">
                  <div className="font-bold text-emerald-200">Finding an opponent… {Math.floor(waitedMs / 1000)}s</div>
                  <div className="mt-0.5 text-xs text-white/60">Matching by rating · skill window widens as you wait</div>
                  <button type="button" onClick={cancelSearch} className="mt-3 rounded-lg border border-white/15 px-3 py-1 text-xs font-semibold text-white/80 hover:bg-white/10">Cancel search</button>
                </div>
              ) : (
                <button type="button" disabled={busy} onClick={quickMatch} data-testid="quick-match" className="flex items-center gap-3.5 rounded-2xl border border-emerald-400/45 bg-emerald-500/15 px-4 py-3.5 text-left font-bold text-white shadow-lg backdrop-blur-md transition hover:bg-emerald-500/25 disabled:opacity-50">
                  <Globe size={22} className="shrink-0 text-emerald-300" />
                  <span>
                    <span className="block text-base">Quick match</span>
                    <span className="block text-xs font-normal text-white/75">Ranked · refereed by the server · on your Gamer Ledger{g.partnered ? ' · each of you gets a CPU partner' : ''}</span>
                  </span>
                </button>
              )}
              <button type="button" disabled={busy} onClick={createInvite} data-testid="invite" className="flex items-center gap-3.5 rounded-2xl border border-white/15 bg-black/40 px-4 py-3.5 text-left font-bold text-white backdrop-blur-md transition hover:border-amber-300/40 hover:bg-black/55 disabled:opacity-50">
                <Users size={22} className="shrink-0 text-amber-300" />
                <span>
                  <span className="block text-base">Invite a friend</span>
                  <span className="block text-xs font-normal text-white/65">Send a link in Plajah chat or a text · they tap and play · not rated</span>
                </span>
              </button>
              <div className="flex gap-2 rounded-2xl border border-white/15 bg-black/40 p-2 backdrop-blur-md">
                <input value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} placeholder="Enter 6-char code" maxLength={6} data-testid="join-code" className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-center font-mono text-sm font-bold tracking-[0.22em] outline-none focus:border-amber-400/60" />
                <button type="button" disabled={busy || joinCode.length !== 6} onClick={joinInvite} data-testid="join" className="rounded-xl bg-white/15 px-4 font-bold transition hover:bg-white/25 disabled:opacity-40">Join</button>
              </div>
            </>
          ) : <p className="rounded-xl border border-amber-400/25 bg-black/40 p-3 text-center text-sm text-amber-100/75 backdrop-blur-md">Sign in to play ranked online matches and climb the ledger.</p>}
          <button type="button" onClick={() => setTourney(true)} data-testid="tourney-open" className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-amber-300/45 bg-amber-500/15 px-4 py-2 text-xs font-bold uppercase tracking-wider text-amber-100 backdrop-blur-md hover:bg-amber-500/25">
            <Trophy size={13} /> Ranks &amp; tournaments
          </button>
          {onOpenLeaderboard && (
            <button type="button" onClick={onOpenLeaderboard} className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-amber-300/25 bg-black/35 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-amber-200 backdrop-blur-md hover:bg-black/55">
              <Trophy size={13} /> Leaderboards
            </button>
          )}
          {netError && <p className="rounded-xl bg-rose-600/25 p-2.5 text-center text-sm text-rose-200" role="alert">{netError}</p>}
        </div>
      )}

      {screen === 'cpu' && local && (
        <div className="relative z-10 px-2.5 pt-2 sm:px-5 sm:py-3">
          {localOutcome && (
            <div className="mx-auto mb-2.5 flex max-w-xl items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-black/70 px-4 py-2 shadow-xl backdrop-blur-md" data-testid="result">
              <span className="flex items-center gap-2 font-bold text-amber-100"><Sparkles size={16} className="text-amber-300" /> {endLine(localOutcome.winnerSeat, localOutcome.draw, 0, (localOutcome.detail as any)?.reason)}</span>
              <button type="button" onClick={() => startCpu()} className="rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-3.5 py-1.5 text-sm font-bold text-slate-950">Play again</button>
            </div>
          )}
          {coach && !localOutcome && shownTip.current && (
            <div className="pt-coach" role="status" data-testid={localTurn === 0 ? 'coach-tip' : undefined} data-idle={localTurn === 0 ? undefined : ''}>
              <Lightbulb size={17} className="shrink-0 text-emerald-300" /><span><b className="text-emerald-200">Coach: </b>{shownTip.current}</span>
            </div>
          )}
          <Board game={g.id} state={localView} you={0} myTurn={localTurn === 0} names={['You', 'CPU']} onMove={localMove} rhythm={rhythm} />
        </div>
      )}

      {screen === 'online' && (
        <div className="relative z-10 px-2.5 pt-2 sm:px-5 sm:py-3">
          {inviteCode && m?.status === 'waiting' && (
            <div className="mb-4" data-testid="code-card">
              {freshNote && <p className="mx-auto mb-2 max-w-md rounded-xl border border-sky-400/40 bg-sky-950/60 px-3 py-2 text-center text-sm text-sky-100">{freshNote}</p>}
              <GameInviteSheet invite={{ code: inviteCode, game: g.id, title: g.title, host: m.cards?.[0]?.name || auth.currentUser?.displayName || 'A friend' }} />
            </div>
          )}
          {m?.status === 'done' && (
            <div className="mx-auto mb-3.5 flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-black/60 px-4 py-3 shadow-xl backdrop-blur-md" data-testid="result">
              <span className="flex items-center gap-2 font-bold text-amber-100"><Trophy size={16} className="text-amber-300" /> {endLine(m.winnerSeat, m.winnerSeat === null, you, m.endReason)}</span>
              <span className="flex gap-2">
                <button type="button" onClick={async () => { const r = await gamer.rematch(matchId!); if (!failed(r)) applyView(r); }} className="rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-3.5 py-1.5 text-sm font-bold text-slate-950">
                  {(m.rematchVotes ?? []).length ? 'Waiting for rematch…' : 'Rematch'}
                </button>
                {onOpenLeaderboard && <button type="button" onClick={onOpenLeaderboard} className="rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20">Leaderboard</button>}
              </span>
            </div>
          )}
          {m && m.status !== 'waiting' && you >= 0 && (
            <Board game={g.id} state={m.state} you={you as 0 | 1} myTurn={myTurn && !busy} names={names} onMove={onlineMove} rhythm={rhythm} />
          )}
          {matchId && m && m.status !== 'waiting' && <MatchTogether matchId={matchId} player={you >= 0} active={m.status === 'active'} myName={you >= 0 ? m.cards?.[you]?.name : undefined} />}
          {m?.status === 'active' && (
            <div className="mt-3 text-center"><button type="button" onClick={() => { if (confirm('Resign this match?')) void gamer.resign(matchId!).then(r => { if (!failed(r)) applyView(r); }); }} className="text-xs font-semibold text-white/60 underline hover:text-white/90">Resign</button></div>
          )}
          {netError && <p className="mt-2 text-center text-sm text-rose-300" role="alert">{netError}</p>}
        </div>
      )}
      {learn && <HowToPlay gameId={g.id} onClose={() => setLearn(false)} onPractice={() => { setCoach(true); if (screen !== 'online') startCpu(); }} />}
    </div>
  );
}
