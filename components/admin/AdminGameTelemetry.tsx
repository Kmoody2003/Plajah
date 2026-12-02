import React, { useState } from 'react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { RefreshCw } from 'lucide-react';
import { auth } from '../../services/backendService';
import { TELEMETRY_GAMES } from '../../services/gameTelemetry/catalog';
import type { TelemetrySummary } from '../../services/gameTelemetry/core';
import { Header, Stat, Panel, Btn, Empty, Table, nf, pct, useLoad } from './adminUi';

/**
 * First-party game telemetry (routes/gameTelemetry.ts, docs/GAME_TELEMETRY.md): players, sessions, the playthrough
 * tutorial funnel, level clears, deaths, frame rate and errors per game, from the daily rollups. Anonymous by
 * design — counts per random device install, never per account — so nothing here names a player.
 */

const ACCENT = '#a78bfa';

async function loadSummary(game: string, days: number): Promise<TelemetrySummary> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  const res = await fetch(`/api/games/telemetry/summary?game=${encodeURIComponent(game)}&days=${days}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
  return res.json();
}

const Bar: React.FC<{ value: number; max: number }> = ({ value, max }) => (
  <div className="h-1.5 w-32 rounded-full bg-white/5" aria-hidden="true">
    <div className="h-1.5 rounded-full" style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%`, background: ACCENT }} />
  </div>
);

const FPS_ORDER = ['lt20', 'f20_30', 'f30_45', 'f45_55', 'f55_up'];
const FPS_LABEL: Record<string, string> = { lt20: 'under 20', f20_30: '20–30', f30_45: '30–45', f45_55: '45–55', f55_up: '55+' };

const Body: React.FC<{ game: string; days: number }> = ({ game, days }) => {
  const { data: d, error, loading, reload } = useLoad(() => loadSummary(game, days));
  if (loading && !d) return <Empty>Loading…</Empty>;
  if (error) return <Empty>{error}</Empty>;
  if (!d) return null;
  const t = d.totals;
  const maxShown = Math.max(1, ...d.funnel.map(f => f.shown));
  const fpsTotal = FPS_ORDER.reduce((a, k) => a + (d.fps[k] ?? 0), 0);
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Btn onClick={reload}><RefreshCw size={12} className="inline mr-1" />Refresh</Btn></div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Players (device-days)" value={nf(t.players)} hint={`${nf(t.newPlayers)} new`} />
        <Stat label="Sessions" value={nf(t.sessions)} hint={`${t.avgSessionMin} min average`} />
        <Stat label="Play time" value={`${t.playHours} h`} />
        <Stat label="Day-1 / Day-7 return" value={`${pct(t.retD1)} / ${pct(t.retD7)}`} hint="share of new players who came back" />
        <Stat label="Tutorial started" value={nf(t.tutStart)} />
        <Stat label="Tutorial finished" value={pct(t.tutCompletion)} tone={t.tutCompletion != null && t.tutCompletion < 0.5 ? 'warn' : 'default'} hint={t.tutAvgSec != null ? `${t.tutAvgSec}s average` : undefined} />
        <Stat label="Tutorial skipped" value={nf(t.tutSkipped)} />
        <Stat label="Errors" value={nf(d.series.reduce((a, s) => a + s.errors, 0))} tone={d.errors.length ? 'warn' : 'default'} />
      </div>

      <Panel title="Players per day" sub={`${d.from} → ${d.to} (UTC)`}>
        <div className="h-48" role="img" aria-label={`Players per day, ${d.from} to ${d.to}`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={d.series.map(s => ({ name: s.day.slice(5), players: s.players, sessions: s.sessions }))}>
              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis dataKey="name" stroke="rgba(255,255,255,0.3)" fontSize={10} />
              <YAxis stroke="rgba(255,255,255,0.3)" fontSize={10} allowDecimals={false} />
              <Tooltip contentStyle={{ background: '#000', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 11 }} />
              <Area type="monotone" dataKey="players" name="Players" stroke={ACCENT} strokeWidth={2} fill={ACCENT} fillOpacity={0.15} activeDot={{ r: 4 }} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      <Panel title="Playthrough tutorial funnel" sub="Each step: how many saw it, finished it, skipped it, needed the hint; drop-off is versus the step before">
        {d.funnel.length === 0 ? <Empty>This game has no tutorial steps.</Empty> : (
          <Table head={['Step', 'Shown', '', 'Done', 'Skipped', 'Hint', 'Avg time', 'Drop-off']}>
            {d.funnel.map(f => (
              <tr key={f.step} className="text-white/80">
                <td className="py-2 pr-4 font-bold">{f.label}</td>
                <td className="py-2 pr-4">{nf(f.shown)}</td>
                <td className="py-2 pr-4"><Bar value={f.shown} max={maxShown} /></td>
                <td className="py-2 pr-4">{nf(f.done)}</td>
                <td className="py-2 pr-4">{nf(f.skip)}</td>
                <td className="py-2 pr-4">{nf(f.hint)}</td>
                <td className="py-2 pr-4">{f.avgSec != null ? `${f.avgSec}s` : '—'}</td>
                <td className={`py-2 pr-4 ${f.dropOff != null && f.dropOff > 0.25 ? 'text-amber-300' : ''}`}>{pct(f.dropOff)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>

      <div className="grid md:grid-cols-2 gap-4">
        <Panel title="Levels" sub="Starts, clears, fails, average clear time">
          {d.levels.length === 0 ? <Empty>No level data yet.</Empty> : (
            <Table head={['Level', 'Start', 'Clear', 'Fail', 'Avg min']}>
              {d.levels.map(l => <tr key={l.level} className="text-white/80"><td className="py-2 pr-4 font-bold">{l.level}</td><td className="py-2 pr-4">{nf(l.start)}</td><td className="py-2 pr-4">{nf(l.done)}</td><td className="py-2 pr-4">{nf(l.fail)}</td><td className="py-2 pr-4">{l.avgMin ?? '—'}</td></tr>)}
            </Table>
          )}
        </Panel>
        <Panel title="Deaths by cause">
          {d.deaths.length === 0 ? <Empty>No deaths recorded.</Empty> : (
            <Table head={['Cause', 'Count', '']}>
              {d.deaths.map(x => <tr key={x.cause} className="text-white/80"><td className="py-2 pr-4 font-bold">{x.cause}</td><td className="py-2 pr-4">{nf(x.n)}</td><td className="py-2 pr-4"><Bar value={x.n} max={d.deaths[0].n} /></td></tr>)}
            </Table>
          )}
        </Panel>
        <Panel title="Frame rate" sub="Median fps per 30-second sample">
          {fpsTotal === 0 ? <Empty>No samples yet.</Empty> : (
            <Table head={['Median fps', 'Samples', 'Share']}>
              {FPS_ORDER.map(k => <tr key={k} className="text-white/80"><td className="py-2 pr-4 font-bold">{FPS_LABEL[k]}</td><td className="py-2 pr-4">{nf(d.fps[k] ?? 0)}</td><td className="py-2 pr-4">{pct((d.fps[k] ?? 0) / fpsTotal)}</td></tr>)}
            </Table>
          )}
        </Panel>
        <Panel title="Devices and modes">
          <Table head={['Kind', 'Value', 'Sessions']}>
            {Object.entries(d.devices).map(([k, n]) => <tr key={'d' + k} className="text-white/80"><td className="py-2 pr-4">Device</td><td className="py-2 pr-4 font-bold">{k}</td><td className="py-2 pr-4">{nf(n)}</td></tr>)}
            {Object.entries(d.modes).map(([k, n]) => <tr key={'m' + k} className="text-white/80"><td className="py-2 pr-4">Mode</td><td className="py-2 pr-4 font-bold">{k}</td><td className="py-2 pr-4">{nf(n)}</td></tr>)}
          </Table>
        </Panel>
      </div>

      <Panel title="Game events" sub="Breakdowns and averages the catalog declares for this game">
        <Table head={['Event', 'Count', 'Breakdown / average']}>
          {d.events.filter(e => !['perf', 'tutorial_step'].includes(e.name)).map(e => {
            const dims = d.dims.filter(x => x.event === e.name).map(x => `${x.prop}: ${Object.entries(x.values).sort((a, b) => b[1] - a[1]).map(([v, n]) => `${v} ${n}`).join(' · ')}`);
            const sums = d.sums.filter(x => x.event === e.name).map(x => `avg ${x.prop} ${x.avg ?? '—'}`);
            return <tr key={e.name} className="text-white/80"><td className="py-2 pr-4 font-bold">{e.label}</td><td className="py-2 pr-4">{nf(e.n)}</td><td className="py-2 pr-4 text-white/60">{[...dims, ...sums].join('  |  ') || '—'}</td></tr>;
          })}
        </Table>
      </Panel>

      {d.errors.length > 0 && (
        <Panel title="Top errors" sub="Grouped by message + source; full text is in the raw batches (30 days)">
          <Table head={['Group', 'Count']}>
            {d.errors.map(e => <tr key={e.id} className="text-white/80"><td className="py-2 pr-4 font-mono">{e.id}</td><td className="py-2 pr-4">{nf(e.n)}</td></tr>)}
          </Table>
        </Panel>
      )}
    </div>
  );
};

const AdminGameTelemetry: React.FC = () => {
  const [game, setGame] = useState(TELEMETRY_GAMES[0].id);
  const [days, setDays] = useState(14);
  return (
    <div className="space-y-4">
      <Header
        title="Game Telemetry"
        sub="Our first-party games: players, tutorials, levels, deaths, performance. Anonymous per-device counts."
        right={
          <div className="flex gap-2">
            <select aria-label="Game" value={game} onChange={e => setGame(e.target.value)} className="bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-xs">
              {TELEMETRY_GAMES.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
            <select aria-label="Range" value={days} onChange={e => setDays(Number(e.target.value))} className="bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-xs">
              {[7, 14, 30, 90].map(n => <option key={n} value={n}>Last {n} days</option>)}
            </select>
          </div>
        }
      />
      <Body key={`${game}-${days}`} game={game} days={days} />
    </div>
  );
};

export default AdminGameTelemetry;
