/* Kith Party online lab. Top page: two (or more) players side by side, each its own iframe running the real Kith session with
 * net/rollback.ts, joined by a simulated network (BroadcastChannel) with lag, jitter and loss you set in the URL.
 *   /kith-net-lab.html?game=circuit&players=2&lag=60&jitter=40&loss=0.08
 * Each iframe: ?seat=N&... renders the session for player N. window.__kithNet exposes the rollback stats for checks. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { GameSession } from '../../components/kithParty/KithParty';
import { KombatSession } from '../../components/kithParty/KombatSession';
import { TennisSession } from '../../components/kithParty/TennisSession';
import type { KithMatchConfig, NetMatch } from '../../components/kithParty/net/kithGames';

const q = new URLSearchParams(location.search);
const game = (q.get('game') ?? 'circuit') as KithMatchConfig['game'];
const players = Math.max(2, Math.min(4, Number(q.get('players') ?? 2)));
const run = q.get('run') ?? String(Date.now());
const seat = q.has('seat') ? Number(q.get('seat')) : -1;
const lag = Number(q.get('lag') ?? 50), jitter = Number(q.get('jitter') ?? 30), loss = Number(q.get('loss') ?? 0.05);
const KITH = ['rello', 'chora', 'moki', 'zippi'];

if (seat < 0) {
  const base = `game=${game}&players=${players}&run=${run}&lag=${lag}&jitter=${jitter}&loss=${loss}`;
  createRoot(document.getElementById('root')!).render(<div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(players, 2)},1fr)`, height: '100%', gap: 4 }}>
    {Array.from({ length: players }, (_, i) => <iframe key={i} title={'player ' + i} src={`/kith-net-lab.html?${base}&seat=${i}`} style={{ border: 0, width: '100%', height: players > 2 ? '50vh' : '100%' }} />)}
  </div>);
} else {
  const ch = new BroadcastChannel('kithnet-' + run);
  let rx: ((d: string) => void) | null = null;
  ch.onmessage = (e: MessageEvent) => {
    const m = e.data as { from: number; d: string };
    if (m.from === seat) return;
    const resync = m.d.startsWith('{"t":"r"');
    if (!resync && Math.random() < loss) return;
    setTimeout(() => rx?.(m.d), lag + Math.random() * jitter);
  };
  const cfg: KithMatchConfig = { game, characters: KITH.slice(0, players), seed: Number(run) % 100000 + 1, delay: 2, course: 'crestfall-gardens', tennisFormat: 'quick', tennisLevel: 'pro' };
  const reports: number[][] = [];
  const net: NetMatch = {
    cfg, local: seat, seats: Array.from({ length: players }, (_, i) => i), host: seat === 0,
    send: d => ch.postMessage({ from: seat, d }),
    listen: fn => { rx = fn; },
    report: o => { reports.push(o); (window as any).__kithReport = o; },
    again: () => location.reload(), leave: () => {},
  };
  (window as any).__kithNetCfg = cfg; (window as any).__kithReports = reports;
  const me = [KITH[seat]];
  const el = game === 'kombat' ? <KombatSession net={net} characters={me} onExit={() => {}} onAgain={net.again} />
    : game === 'tennis' ? <TennisSession net={net} characters={me} venue="crestfall-gardens" doubles={false} format="quick" difficulty="pro" cup={false} round={0} totals={[0, 0]} onComplete={() => {}} onExit={() => {}} onAgain={net.again} onNext={net.again} />
    : <GameSession net={net} game={game} course="crestfall-gardens" onChangeCourse={() => {}} characters={me} cup={false} round={0} totals={[0, 0]} onComplete={() => {}} onExit={() => {}} onAgain={net.again} onNext={net.again} />;
  createRoot(document.getElementById('root')!).render(<div className="kp-app" style={{ height: "100%" }}>{el}</div>);
}
