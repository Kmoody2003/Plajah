// Ranks, ladder and tournaments for one table game (API: routes/gamerTourney.ts). Entry is free and prizes are
// titles and cosmetics only. Platform admins get a small form to schedule an event.
import React, { useCallback, useEffect, useState } from 'react';
import { Trophy, X } from 'lucide-react';
import { gamer, isSignedIn, failed, type TourneyRow } from '../../../services/gamerNet/client';
import { auth } from '../../../services/firebase';

type Ok<T> = Extract<Awaited<T>, { ok: true }>;
type Ladder = Ok<ReturnType<typeof gamer.ladder>>['players'];
type Ranks = Ok<ReturnType<typeof gamer.ranks>>;
type Mine = Ok<ReturnType<typeof gamer.tourneyMe>>;
type Detail = Ok<ReturnType<typeof gamer.tourney>>;

const TIER_COLOR: Record<string, string> = { Bronze: 'text-orange-300', Silver: 'text-slate-200', Gold: 'text-amber-300', Platinum: 'text-teal-200', Diamond: 'text-sky-300', Grandmaster: 'text-fuchsia-300' };
const btn = 'rounded-xl px-3 py-2 text-sm font-bold disabled:opacity-40';
const gold = `${btn} bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950`;
const ghost = `${btn} border border-white/20 bg-white/10 hover:bg-white/20`;
const card = 'rounded-2xl border border-white/10 bg-black/40 p-3';

export default function TourneyHub({ gameId, gameTitle, onClose, onPlayMatch }: { gameId: string; gameTitle: string; onClose(): void; onPlayMatch(matchId: string): void }) {
  const [tab, setTab] = useState<'events' | 'ladder'>('events');
  const [rows, setRows] = useState<TourneyRow[] | null>(null);
  const [ladder, setLadder] = useState<Ladder | null>(null);
  const [ranks, setRanks] = useState<Ranks | null>(null);
  const [open, setOpen] = useState('');
  const [detail, setDetail] = useState<{ d: Detail; me: Mine | null } | null>(null);
  const [admin, setAdmin] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const signedIn = isSignedIn();

  const load = useCallback(async () => {
    const [t, l] = await Promise.all([gamer.tourneys(gameId), gamer.ladder(gameId)]);
    if (failed(t)) { setError(t.error); setRows([]); } else setRows(t.tourneys ?? []);
    setLadder(failed(l) ? [] : l.players ?? []);
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const [r, u] = await Promise.all([gamer.ranks(uid), gamer.unlocks()]);
    if (!failed(r)) setRanks(r);
    if (!failed(u)) setAdmin(!!u.admin);
  }, [gameId]);
  useEffect(() => { void load(); }, [load]);

  const loadDetail = useCallback(async (id: string) => {
    const d = await gamer.tourney(id);
    if (failed(d)) { setError(d.error); return; }
    const me = isSignedIn() ? await gamer.tourneyMe(id) : null;
    setDetail({ d, me: me && !failed(me) ? me : null });
  }, []);
  // While an event is open on screen, poll it: this is also what moves rounds along on the server.
  useEffect(() => {
    if (!open) { setDetail(null); return; }
    void loadDetail(open);
    const h = setInterval(() => void loadDetail(open), 5000);
    return () => clearInterval(h);
  }, [open, loadDetail]);

  const run = async (p: Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true); setError('');
    const r = await p; setBusy(false);
    if (!r.ok) setError(r.error || 'That did not work');
    await load(); if (open) await loadDetail(open);
  };

  const mine = ranks?.ranks?.find(r => r.game === gameId);

  return (
    <div className="fixed inset-0 z-[120] flex items-stretch justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={`${gameTitle} ranks and tournaments`} data-testid="tourney-hub">
      <div className="flex w-full max-w-xl flex-col overflow-hidden border border-amber-400/30 bg-[#0b0d12] text-white sm:max-h-[85vh] sm:rounded-3xl">
        <header className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <Trophy size={20} className="text-amber-300" />
          <h2 className="min-w-0 flex-1 truncate font-black">{gameTitle} · Ranks &amp; tournaments</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 hover:bg-white/10" data-testid="tourney-close"><X size={20} /></button>
        </header>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <div className={card}>
            {!signedIn ? <p className="text-sm text-white/70">Sign in to earn a rank and enter tournaments. Ranks come from ranked online matches.</p> : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>Your rank: {mine?.status === 'active' && mine.tier
                  ? <b className={TIER_COLOR[mine.tier]}>{mine.tier} · {Math.round(mine.rating)}</b>
                  : mine?.status === 'inactive' ? <b className="text-white/60">inactive — play a ranked game to restore it</b>
                  : <b className="text-white/80">{mine?.placementLeft ?? 10} ranked games to place</b>}</span>
                <span title={`${ranks?.dedication.days30 ?? 0} days active in the last 30`}>Dedication <b className="text-emerald-300">{ranks?.dedication.score ?? 0}</b>/100</span>
              </div>
            )}
          </div>

          <div className="flex gap-1.5">
            {(['events', 'ladder'] as const).map(k => (
              <button key={k} type="button" onClick={() => setTab(k)} data-testid={`tourney-tab-${k}`} className={`${btn} ${tab === k ? 'bg-amber-400/20 text-amber-100' : 'text-white/60'}`}>{k === 'events' ? 'Tournaments' : 'Ladder'}</button>
            ))}
          </div>

          {error && <p className="rounded-xl bg-rose-600/25 p-2.5 text-sm text-rose-200" role="alert">{error}</p>}

          {tab === 'ladder' && (
            ladder === null ? <p className="text-sm text-white/60">Loading…</p> : !ladder.length
              ? <p className={`${card} text-sm text-white/60`}>No ranked players yet. A rank takes 10 ranked games.</p>
              : <ol className="space-y-1">{ladder.map(p => (
                <li key={p.uid} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2 text-sm">
                  <b className="w-6 text-white/50">{p.place}</b>
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className={`text-xs font-bold ${TIER_COLOR[p.tier] ?? ''}`}>{p.tier}</span>
                  <span className="w-12 text-right font-bold tabular-nums">{Math.round(p.rating)}</span>
                </li>
              ))}</ol>
          )}

          {tab === 'events' && (<>
            {rows === null ? <p className="text-sm text-white/60">Loading…</p> : !rows.length && <p className={`${card} text-sm text-white/60`}>No tournaments scheduled for {gameTitle} yet.</p>}
            {rows?.map(t => {
              const isOpen = open === t.id;
              const me = isOpen ? detail?.me : null;
              const entry = isOpen ? detail?.d.me : null;
              return (
                <div key={t.id} className={card} data-testid="tourney-row">
                  <button type="button" onClick={() => setOpen(isOpen ? '' : t.id)} className="w-full text-left">
                    <span className="flex items-center justify-between gap-2"><b className="truncate">{t.name}</b><span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-black uppercase">{t.status}</span></span>
                    <span className="mt-0.5 block text-xs text-white/60">{t.format === 'swiss' ? 'Swiss' : 'Knockout'} · {t.players}/{t.maxPlayers} players · {new Date(t.startsAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      {t.gate.minTier ? ` · ${t.gate.minTier}+` : ''}{t.gate.minDedication ? ` · Dedication ${t.gate.minDedication}+` : ''} · free</span>
                    <span className="mt-0.5 block text-xs text-amber-200/80">Winner earns “{t.reward.title}”</span>
                  </button>
                  {isOpen && (
                    <div className="mt-2 space-y-2 border-t border-white/10 pt-2">
                      {!detail ? <p className="text-sm text-white/60">Loading…</p> : (<>
                        <div className="flex flex-wrap items-center gap-2">
                          {(t.status === 'open' || t.status === 'scheduled') && signedIn && (entry?.registered
                            ? <button type="button" disabled={busy} onClick={() => run(gamer.tourneyAct(t.id, 'unregister'))} className={ghost}>Withdraw</button>
                            : <button type="button" disabled={busy || !entry?.eligible} onClick={() => run(gamer.tourneyAct(t.id, 'register'))} className={gold}>Join</button>)}
                          {entry && !entry.registered && entry.problem && <span className="text-xs text-white/60">{entry.problem}</span>}
                          {me?.matchId && !me.result && <button type="button" onClick={() => onPlayMatch(me.matchId)} className={gold} data-testid="tourney-play">Play round {me.round}{me.opponent ? ` vs ${me.opponent.name}` : ''}</button>}
                          {me?.registered && me.bye && <span className="text-xs text-emerald-200">You have a bye this round.</span>}
                          {me?.registered && me.result && !me.bye && t.status === 'running' && <span className="text-xs text-white/60">Round {me.round} done — waiting for the others.</span>}
                          {admin && (t.status === 'open' || t.status === 'scheduled') && <button type="button" disabled={busy} onClick={() => run(gamer.tourneyAct(t.id, 'start'))} className={ghost}>Start now</button>}
                          {admin && t.status !== 'finished' && t.status !== 'cancelled' && <button type="button" disabled={busy} onClick={() => { if (confirm('Cancel this tournament?')) void run(gamer.tourneyAct(t.id, 'cancel')); }} className={ghost}>Cancel</button>}
                        </div>
                        {!!detail.d.tourney.standings.length && (
                          <ol className="space-y-0.5 text-sm">{detail.d.tourney.standings.map(x => (
                            <li key={x.uid} className="flex gap-2"><b className="w-6 text-white/50">{x.place}</b><span className="min-w-0 flex-1 truncate">{x.name}</span>{x.points !== undefined && <span className="tabular-nums">{x.points} pts</span>}</li>
                          ))}</ol>
                        )}
                      </>)}
                    </div>
                  )}
                </div>
              );
            })}
            {admin && <CreateForm gameId={gameId} busy={busy} onCreate={input => run(gamer.tourneyCreate(input))} />}
          </>)}
        </div>
      </div>
    </div>
  );
}

function CreateForm({ gameId, busy, onCreate }: { gameId: string; busy: boolean; onCreate(input: object): void }) {
  const [name, setName] = useState('');
  const [format, setFormat] = useState('swiss');
  const [hours, setHours] = useState(24);
  const [minTier, setMinTier] = useState('');
  const [minDedication, setMinDedication] = useState(0);
  const field = 'w-full rounded-lg border border-white/15 bg-black/40 px-2 py-1.5 text-sm';
  return (
    <details className={card}>
      <summary className="cursor-pointer text-sm font-bold">Schedule a tournament (admin)</summary>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-white/70">
        <label className="col-span-2">Name<input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Friday Night Championship" className={field} /></label>
        <label>Format<select value={format} onChange={e => setFormat(e.target.value)} className={field}><option value="swiss">Swiss</option><option value="elim">Knockout</option></select></label>
        <label>Starts in (hours)<input type="number" min={1} max={720} value={hours} onChange={e => setHours(Number(e.target.value))} className={field} /></label>
        <label>Minimum rank<select value={minTier} onChange={e => setMinTier(e.target.value)} className={field}><option value="">Anyone</option>{Object.keys(TIER_COLOR).map(t => <option key={t} value={t}>{t}</option>)}</select></label>
        <label>Minimum Dedication<input type="number" min={0} max={100} value={minDedication} onChange={e => setMinDedication(Number(e.target.value))} className={field} /></label>
        <button type="button" disabled={busy} onClick={() => onCreate({ game: gameId, name, format, startsAt: Date.now() + Math.max(1, hours) * 3600_000, gate: { minTier, minDedication } })} className={`${gold} col-span-2`}>Create</button>
      </div>
    </details>
  );
}
