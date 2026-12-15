/**
 * PaperTradingView — the Plajah Academia Markets Practice Arena.
 *
 * Virtual cash, real live prices, and three deliberate guardrails the brokerage industry ignores:
 *  1. Every trade requires a written reason (and you review your own past reasoning later).
 *  2. Returns are measured honestly against holding VOO (S&P 500) over the exact same period.
 *  3. Progressive tiers: Starter ETFs (Training Wheels) → Market Explorer (Stocks & Charts)
 *     → Strategy Lab (Limit, Stop-Loss, Take-Profit orders + 1% Risk Sizer + Strategy Scorecard).
 *
 * Also includes a 24/7 Blind Historical Market Replay Arena so students & adults can practice
 * chart reading, intraday VWAP/breakouts, swing pullbacks, and stop-loss discipline anytime
 * — even on nights and weekends when live exchanges are closed.
 *
 * Serves School of Money (Strands 3 & 7) and School of Economics (Markets & Prices).
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, TrendingUp, RefreshCw, ShieldCheck, BookOpen, Users,
  Play, Pause, SkipForward, RotateCcw, Eye, EyeOff, Sliders,
  Sparkles, Trash2, Calculator, Award, Layers,
} from 'lucide-react';
import {
  type PaperPortfolio, type PortfolioValuation, type PracticeTier,
  type OrderType, type StrategyTag,
  newPortfolio, loadPortfolio, savePortfolio, placeOrder, placePendingOrder,
  cancelPendingOrder, evaluatePendingOrders, reviewTrade, setPracticeTier, resetPortfolio,
  valuePortfolio, stampBenchmarkStart, computePositionSize, computeStrategyStats,
  getPortfolioTier, allowedInstrumentsFor,
  TRAINING_WHEELS, ALL_INSTRUMENTS, STRATEGY_TAGS, BENCHMARK, STARTING_CASH, fmtMoney,
} from '../services/paperTradingService';
import { fetchStockQuotes, fetchStockCandles, type StockCandle } from '../services/stockQuoteService';
import {
  REPLAY_SCENARIOS, createReplayState, stepReplay, replayBuy, replaySell,
  replaySummary, currentReplayCandle, isReplayFinished, scenarioFromCandles,
  type ReplayState,
} from '../services/marketReplayEngine';
import CandlestickChart, { type PriceMarker } from './money/CandlestickChart';
import { MarketMiniLabsHub } from './money/MarketMiniLabs';

const ACCENT = '#06D6A0';

type ArenaTab = 'LIVE' | 'REPLAY' | 'LABS';

const TIER_INFO: Record<PracticeTier, { label: string; badge: string; desc: string; color: string }> = {
  STARTER: {
    label: 'Tier 1 · Starter (Training Wheels)',
    badge: 'Broad ETFs Only',
    desc: 'Focus on diversification, compounding, and benchmark discipline using broad index funds.',
    color: '#06D6A0',
  },
  EXPLORER: {
    label: 'Tier 2 · Market Explorer',
    badge: 'Stocks, Sectors & Charts',
    desc: 'Unlocks 20 liquid ETFs & household stocks plus live candlestick charts, SMA/EMA/VWAP, and Strategy Tags.',
    color: '#3B82F6',
  },
  STRATEGY_LAB: {
    label: 'Tier 3 · Strategy Lab',
    badge: 'Limit, Stop-Loss & 1% Risk',
    desc: 'Full virtual toolkit: Limit, Stop-Loss & Take-Profit orders, auto 1% Risk Position Sizer, and Strategy Scorecard.',
    color: '#F59E0B',
  },
};

const PaperTradingView: React.FC<{ onBack: () => void; user?: any }> = ({ onBack, user }) => {
  const uid = user?.uid || 'guest';
  const [tab, setTab] = useState<ArenaTab>('LIVE');

  // ── Live Portfolio State ────────────────────────────────────────────────────
  const [portfolio, setPortfolio] = useState<PaperPortfolio | null>(null);
  const [val, setVal] = useState<PortfolioValuation | null>(null);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [symbol, setSymbol] = useState(TRAINING_WHEELS[0].symbol);
  const [shares, setShares] = useState('1');
  const [reason, setReason] = useState('');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<OrderType>('MARKET');
  const [triggerPrice, setTriggerPrice] = useState('');
  const [stopLossInput, setStopLossInput] = useState('');
  const [takeProfitInput, setTakeProfitInput] = useState('');
  const [strategyTag, setStrategyTag] = useState<StrategyTag>('LONG_TERM_INDEX');
  const [riskPct, setRiskPct] = useState(1);
  const [showSizer, setShowSizer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [candles, setCandles] = useState<StockCandle[]>([]);
  const [chartRange, setChartRange] = useState<'5d' | '1mo' | '3mo' | '6mo'>('3mo');
  const [chartLoading, setChartLoading] = useState(false);

  // ── 24/7 Market Replay State ────────────────────────────────────────────────
  const [replay, setReplay] = useState<ReplayState>(() => createReplayState(REPLAY_SCENARIOS[0]));
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeedMs, setReplaySpeedMs] = useState(900);
  const [replayShares, setReplayShares] = useState('25');
  const [replayStop, setReplayStop] = useState('');
  const [replayTarget, setReplayTarget] = useState('');
  const [replayReason, setReplayReason] = useState('');
  const [replayStrategy, setReplayStrategy] = useState<StrategyTag>('VWAP_INTRADAY');
  const [replayError, setReplayError] = useState<string | null>(null);
  const [customTickerLoading, setCustomTickerLoading] = useState(false);

  // Load or create portfolio, then stamp benchmark.
  useEffect(() => {
    let alive = true;
    (async () => {
      const existing = await loadPortfolio(uid);
      let p = existing || savePortfolio(newPortfolio(uid));
      p = await stampBenchmarkStart(p);
      if (alive) setPortfolio(p);
    })();
    return () => { alive = false; };
  }, [uid]);

  const tier: PracticeTier = portfolio ? getPortfolioTier(portfolio) : 'STARTER';
  const instruments = portfolio ? allowedInstrumentsFor(portfolio) : TRAINING_WHEELS;

  // Keep selected symbol valid if learner switches back to Starter tier
  useEffect(() => {
    if (!instruments.some(i => i.symbol === symbol)) {
      setSymbol(instruments[0].symbol);
    }
    if (tier !== 'STRATEGY_LAB') {
      setOrderType('MARKET');
    }
  }, [tier, instruments, symbol]);

  const refresh = useCallback(async (p: PaperPortfolio) => {
    setBusy(true);
    try {
      const syms = allowedInstrumentsFor(p).map(t => t.symbol);
      const heldSyms = Object.keys(p.holdings);
      const pendingSyms = (p.pendingOrders || []).map(o => o.symbol);
      const allSyms = Array.from(new Set([...syms, ...heldSyms, ...pendingSyms, BENCHMARK]));

      const quotes = await fetchStockQuotes(allSyms);
      const priceMap = Object.fromEntries(quotes.map(q => [q.symbol, q.price]));
      setPrices(priceMap);

      // Evaluate any triggered pending Limit / Stop-Loss / Take-Profit orders
      const { portfolio: evaluated, filled } = evaluatePendingOrders(p, priceMap);
      if (filled.length > 0) {
        setPortfolio(evaluated);
        setNotice(`Triggered ${filled.length} pending order(s): ${filled.map(f => `${f.orderType} ${f.side} ${f.symbol}`).join(', ')}`);
      }

      const v = await valuePortfolio(evaluated);
      setVal(v);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (portfolio) void refresh(portfolio);
  }, [portfolio?.ownerUid, portfolio?.tier, portfolio?.trades.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch historical candles for the selected symbol (Explorer & Strategy Lab, or anyone viewing live)
  useEffect(() => {
    let alive = true;
    setChartLoading(true);
    const interval = chartRange === '5d' ? '15m' : '1d';
    fetchStockCandles(symbol, chartRange, interval)
      .then(data => { if (alive) setCandles(data); })
      .finally(() => { if (alive) setChartLoading(false); });
    return () => { alive = false; };
  }, [symbol, chartRange]);

  // Auto-advance timer for 24/7 Market Replay
  useEffect(() => {
    if (!replayPlaying) return;
    if (isReplayFinished(replay)) {
      setReplayPlaying(false);
      return;
    }
    const id = window.setInterval(() => {
      setReplay(prev => {
        if (isReplayFinished(prev)) { setReplayPlaying(false); return prev; }
        return stepReplay(prev);
      });
    }, replaySpeedMs);
    return () => window.clearInterval(id);
  }, [replayPlaying, replaySpeedMs, replay.cursor, replay.scenario.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const currentPrice = prices[symbol] || (candles.length ? candles[candles.length - 1].close : 0);

  // Live 1% Risk Sizer preview
  const sizerPlan = useMemo(() => {
    const entryPx = orderType === 'LIMIT' && Number(triggerPrice) > 0 ? Number(triggerPrice) : currentPrice;
    const slPx = Number(stopLossInput);
    const acct = val?.total || portfolio?.cash || STARTING_CASH;
    return computePositionSize(acct, riskPct, entryPx, slPx);
  }, [val?.total, portfolio?.cash, riskPct, orderType, triggerPrice, currentPrice, stopLossInput]);

  const strategyStats = useMemo(
    () => (portfolio ? computeStrategyStats(portfolio.trades) : []),
    [portfolio],
  );

  // Markers for the Live Candlestick Chart
  const liveMarkers = useMemo<PriceMarker[]>(() => {
    const out: PriceMarker[] = [];
    const pos = val?.positions.find(p => p.symbol === symbol);
    if (pos?.avgCost) out.push({ price: pos.avgCost, label: `AVG $${pos.avgCost.toFixed(0)}`, color: '#38BDF8' });
    for (const o of (portfolio?.pendingOrders || []).filter(x => x.symbol === symbol)) {
      out.push({
        price: o.triggerPrice,
        label: o.orderType === 'STOP_LOSS' ? `SL $${o.triggerPrice}` : o.orderType === 'TAKE_PROFIT' ? `TP $${o.triggerPrice}` : `LIM $${o.triggerPrice}`,
        color: o.orderType === 'STOP_LOSS' ? '#F87171' : o.orderType === 'TAKE_PROFIT' ? '#06D6A0' : '#F59E0B',
        dashed: true,
      });
    }
    if (Number(stopLossInput) > 0) out.push({ price: Number(stopLossInput), label: 'NEW SL', color: '#F87171', dashed: true });
    if (Number(takeProfitInput) > 0) out.push({ price: Number(takeProfitInput), label: 'NEW TP', color: '#06D6A0', dashed: true });
    return out;
  }, [val?.positions, portfolio?.pendingOrders, symbol, stopLossInput, takeProfitInput]);

  const submitLiveOrder = () => {
    if (!portfolio) return;
    setError(null);
    setNotice(null);

    if (orderType === 'MARKET') {
      const price = currentPrice;
      if (!price) { setError('No live price for that instrument right now — try refreshing.'); return; }
      const sl = Number(stopLossInput) > 0 ? Number(stopLossInput) : undefined;
      const tp = Number(takeProfitInput) > 0 ? Number(takeProfitInput) : undefined;
      const res = placeOrder(portfolio, side, symbol, Number(shares), price, reason, {
        strategyTag: tier === 'STARTER' ? 'LONG_TERM_INDEX' : strategyTag,
        orderType: 'MARKET',
        stopLoss: sl,
        takeProfit: tp,
        attachBrackets: tier === 'STRATEGY_LAB' && side === 'BUY' && (sl !== undefined || tp !== undefined),
      });
      if (!res.ok) { setError(res.error || 'That order could not be placed.'); return; }
      setReason('');
      setStopLossInput('');
      setTakeProfitInput('');
      setPortfolio(res.portfolio);
      void valuePortfolio(res.portfolio).then(setVal);
      setNotice(`Executed ${side} ${Math.floor(Number(shares))} × ${symbol} @ ${fmtMoney(price)}${sl || tp ? ' with protective bracket orders attached.' : '.'}`);
      return;
    }

    // Pending order: LIMIT, STOP_LOSS, or TAKE_PROFIT
    const res = placePendingOrder(portfolio, {
      side: orderType === 'LIMIT' ? side : 'SELL',
      orderType,
      symbol,
      shares: Number(shares),
      triggerPrice: Number(triggerPrice),
      reason,
      strategyTag,
    });
    if (!res.ok) { setError(res.error || 'Could not queue pending order.'); return; }
    setReason('');
    setTriggerPrice('');
    setPortfolio(res.portfolio);
    setNotice(`Queued ${orderType.replace('_', ' ')} ${orderType === 'LIMIT' ? side : 'SELL'} ${Math.floor(Number(shares))} × ${symbol} @ ${fmtMoney(Number(triggerPrice))}. It fills automatically when price crosses your trigger.`);
  };

  // ── Replay Handlers ─────────────────────────────────────────────────────────
  const replayCandle = currentReplayCandle(replay);
  const replayVisibleCandles = replay.scenario.candles.slice(0, replay.cursor);
  const replayStats = replaySummary(replay);
  const replayFinished = isReplayFinished(replay);

  const replayMarkers = useMemo<PriceMarker[]>(() => {
    const out: PriceMarker[] = [];
    if (replay.shares > 0 && replay.avgEntry > 0) {
      out.push({ price: replay.avgEntry, label: `IN $${replay.avgEntry}`, color: '#38BDF8' });
    }
    if (replay.stopLoss) out.push({ price: replay.stopLoss, label: `SL $${replay.stopLoss}`, color: '#F87171', dashed: true });
    if (replay.takeProfit) out.push({ price: replay.takeProfit, label: `TP $${replay.takeProfit}`, color: '#06D6A0', dashed: true });
    return out;
  }, [replay.shares, replay.avgEntry, replay.stopLoss, replay.takeProfit]);

  const handleReplayBuy = () => {
    setReplayError(null);
    const res = replayBuy(replay, Number(replayShares), replayReason, {
      stopLoss: Number(replayStop) > 0 ? Number(replayStop) : null,
      takeProfit: Number(replayTarget) > 0 ? Number(replayTarget) : null,
      strategyTag: replayStrategy,
    });
    if (!res.ok) { setReplayError(res.error || 'Cannot buy.'); return; }
    setReplay(res.state);
    setReplayReason('');
  };

  const handleReplaySell = (all = false) => {
    setReplayError(null);
    const qty = all ? replay.shares : Number(replayShares);
    const res = replaySell(replay, qty, replayReason || 'Closing position per session plan.', replayStrategy);
    if (!res.ok) { setReplayError(res.error || 'Cannot sell.'); return; }
    setReplay(res.state);
    setReplayReason('');
  };

  const loadRealHistoryIntoReplay = async (sym: string) => {
    setCustomTickerLoading(true);
    setReplayError(null);
    setReplayPlaying(false);
    try {
      const data = await fetchStockCandles(sym, '3mo', '1d');
      if (data.length < 24) {
        setReplayError(`Could not load enough historical candles for ${sym} right now — try one of the built-in 24/7 mystery sessions.`);
      } else {
        setReplay(createReplayState(scenarioFromCandles(sym, data, false), 16));
      }
    } finally {
      setCustomTickerLoading(false);
    }
  };

  if (!portfolio) {
    return <div className="min-h-full bg-[#08070c] p-8 text-white/50">Loading your practice portfolio…</div>;
  }

  const ahead = val?.vsBenchmarkPct != null && val.vsBenchmarkPct >= 0;

  return (
    <div className="min-h-full bg-[#08070c] text-white pb-20">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8">
        <button onClick={onBack} className="mb-5 inline-flex items-center gap-2 text-white/40 transition-colors hover:text-white min-h-[40px]">
          <ArrowLeft size={16} /> Back
        </button>

        {/* Header */}
        <div className="relative overflow-hidden rounded-3xl border border-white/[0.14] p-6 sm:p-8"
          style={{ background: 'linear-gradient(120deg, rgba(6,214,160,0.20), rgba(59,130,246,0.14) 55%, rgba(245,158,11,0.12))' }}>
          <p className="text-[11px] font-black uppercase tracking-[0.28em]" style={{ color: ACCENT }}>
            Plajah Academia · Markets &amp; Trading Practice Arena
          </p>
          <h1 className="mt-2 text-3xl sm:text-5xl font-black italic uppercase leading-[0.95] tracking-tight" style={{ fontFamily: 'Outfit, sans-serif' }}>
            Paper Trading Arena
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/70">
            Virtual money, real market prices, and 24/7 blind historical replay. Every trade asks you
            to write down <em>why</em> — and measures your results honestly against simply holding {BENCHMARK}.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {[
              { icon: <ShieldCheck size={12} />, label: 'No real money · no brokerage link' },
              { icon: <BookOpen size={12} />, label: 'Written thesis required on every trade' },
              { icon: <TrendingUp size={12} />, label: `Benchmarked against ${BENCHMARK}` },
              { icon: <Play size={12} />, label: '24/7 Blind Replay when markets are closed' },
            ].map(c => (
              <span key={c.label} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-[11px] font-bold text-white/75">
                {c.icon}{c.label}
              </span>
            ))}
          </div>

          {/* Educator Class Journal Gate */}
          {(user?.accountType === 'TEACHER' || user?.isTeacher || (!!user?.teacherVerification && user.teacherVerification !== 'UNVERIFIED')) && (
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: 'PAPER_TRADING_CLASS' } }))}
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-full px-5 text-[12px] font-black uppercase tracking-wider text-[#04231b]"
              style={{ background: ACCENT }}
            >
              <Users size={14} /> Open the class journal
            </button>
          )}

          <p className="mt-4 max-w-2xl text-[11px] leading-relaxed text-white/35">
            Education only — nothing here is investment advice, a trade alert, or a recommendation. Quotes are indicative and may be delayed.
          </p>
        </div>

        {/* Workspace Mode Tabs */}
        <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-white/10 pb-4">
          {[
            { id: 'LIVE' as ArenaTab, label: 'Live Practice Portfolio', icon: <TrendingUp size={14} /> },
            { id: 'REPLAY' as ArenaTab, label: '24/7 Market Replay Arena', icon: <Play size={14} /> },
            { id: 'LABS' as ArenaTab, label: 'Interactive Mini-Labs', icon: <Sparkles size={14} /> },
          ].map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-black uppercase tracking-wider transition-all min-h-[42px] ${
                tab === t.id
                  ? 'bg-[#06D6A0] text-[#04231b] shadow-lg shadow-[#06D6A0]/20'
                  : 'border border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
              }`}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>

        {/* ═══════════════════════════════════════════════════════════════════════ */}
        {/* TAB 1: LIVE PRACTICE PORTFOLIO                                         */}
        {/* ═══════════════════════════════════════════════════════════════════════ */}
        {tab === 'LIVE' && (
          <div className="mt-6 space-y-6">
            {/* Progressive Tier Selector */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-[11px] font-black uppercase tracking-widest text-white/60 flex items-center gap-1.5">
                  <Layers size={13} style={{ color: TIER_INFO[tier].color }} /> Practice Tier
                </span>
                <button
                  onClick={() => {
                    if (window.confirm('Reset your virtual practice portfolio back to $10,000.00? Your trade history will be cleared.')) {
                      const fresh = resetPortfolio(uid, tier);
                      setPortfolio(fresh);
                      void stampBenchmarkStart(fresh).then(stamped => {
                        setPortfolio(stamped);
                        void refresh(stamped);
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-white/40 hover:text-red-300"
                >
                  <RotateCcw size={11} /> Reset to $10,000
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {(['STARTER', 'EXPLORER', 'STRATEGY_LAB'] as PracticeTier[]).map(t => {
                  const info = TIER_INFO[t];
                  const active = tier === t;
                  return (
                    <button
                      key={t}
                      onClick={() => {
                        const updated = setPracticeTier(portfolio, t);
                        setPortfolio(updated);
                        void refresh(updated);
                      }}
                      className="rounded-2xl border p-3.5 text-left transition-all"
                      style={{
                        borderColor: active ? `${info.color}99` : 'rgba(255,255,255,0.08)',
                        background: active ? `${info.color}16` : 'rgba(255,255,255,0.02)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-white">{info.label}</span>
                        <span className="rounded-full px-2 py-0.5 text-[9px] font-black uppercase"
                          style={{ background: `${info.color}26`, color: info.color }}>
                          {info.badge}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-white/55">{info.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Value + Honest Benchmark Row */}
            <div className="grid gap-3 sm:grid-cols-4">
              {[
                { k: 'Total value', v: val ? fmtMoney(val.total) : '—', sub: `started at ${fmtMoney(STARTING_CASH)}` },
                { k: 'Available Cash', v: fmtMoney(portfolio.cash), sub: `${Object.keys(portfolio.holdings).length} holding(s) · ${(portfolio.pendingOrders || []).length} pending` },
                { k: 'Your return', v: val ? `${val.returnPct > 0 ? '+' : ''}${val.returnPct}%` : '—', sub: 'since you started' },
                {
                  k: `vs ${BENCHMARK}`,
                  v: val?.vsBenchmarkPct == null ? '—' : `${val.vsBenchmarkPct > 0 ? '+' : ''}${val.vsBenchmarkPct}%`,
                  sub: val?.benchmarkPct == null ? 'benchmark unavailable' : `benchmark ${val.benchmarkPct > 0 ? '+' : ''}${val.benchmarkPct}%`,
                  highlight: true,
                },
              ].map(c => (
                <div key={c.k} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-[10px] font-black uppercase tracking-[0.18em] text-white/35">{c.k}</p>
                  <p className="mt-1.5 text-2xl font-black tabular-nums"
                    style={{ color: c.highlight ? (ahead ? ACCENT : '#F87171') : '#fff', fontFamily: 'Outfit, sans-serif' }}>
                    {c.v}
                  </p>
                  <p className="mt-0.5 text-[11px] text-white/35">{c.sub}</p>
                </div>
              ))}
            </div>

            {val?.vsBenchmarkPct != null && (
              <p className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[12px] leading-relaxed text-white/60">
                {ahead
                  ? `You are ahead of simply holding ${BENCHMARK} over the same period. Before concluding you have skill, check your Strategy Scorecard below and ask whether your written thesis matched what happened.`
                  : `Holding ${BENCHMARK} and doing nothing would have done better over this period. That is the most common result in investing — and learning to see it clearly is the whole lesson.`}
              </p>
            )}

            {/* Live Candlestick Chart */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-white/70">
                    Price Chart · {symbol}
                  </span>
                  {currentPrice > 0 && (
                    <span className="font-mono text-xs font-black text-[#06D6A0]">{fmtMoney(currentPrice)}</span>
                  )}
                  {chartLoading && <span className="text-[11px] text-white/35">Loading candles…</span>}
                </div>
                <div className="flex items-center gap-1.5">
                  {(['5d', '1mo', '3mo', '6mo'] as const).map(r => (
                    <button key={r} onClick={() => setChartRange(r)}
                      className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase ${chartRange === r ? 'bg-white text-black' : 'bg-white/[0.05] text-white/55 hover:text-white'}`}>
                      {r}
                    </button>
                  ))}
                  <button onClick={() => refresh(portfolio)} disabled={busy}
                    className="ml-1 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[10px] font-bold text-white/65 disabled:opacity-40">
                    <RefreshCw size={10} className={busy ? 'animate-spin' : ''} /> Refresh
                  </button>
                </div>
              </div>
              <CandlestickChart
                candles={candles}
                title={`${symbol} — ${ALL_INSTRUMENTS.find(i => i.symbol === symbol)?.label || ''}`}
                subtitle={chartRange === '5d' ? '15-min bars' : 'Daily bars'}
                markers={liveMarkers}
                defaultVWAP={chartRange === '5d'}
              />
            </div>

            {/* Order Ticket + Optional 1% Risk Sizer */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-black uppercase tracking-wider text-white/80">Place a virtual trade</h2>
                {tier !== 'STARTER' && (
                  <button
                    onClick={() => setShowSizer(s => !s)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold border transition-all ${
                      showSizer ? 'border-[#A855F7] bg-[#A855F7]/20 text-[#E9D5FF]' : 'border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
                    }`}
                  >
                    <Calculator size={12} /> {showSizer ? 'Hide' : 'Show'} 1% Risk Seatbelt Sizer
                  </button>
                )}
              </div>

              {portfolio.trainingWheels && (
                <p className="rounded-xl bg-[#06D6A0]/10 border border-[#06D6A0]/25 p-3 text-[11.5px] text-white/75">
                  <strong>Starter Training Wheels are on:</strong> broad index ETFs only so you feel diversification and time first. Ready to explore individual stocks, limit orders, and stop-losses? Switch to <strong>Tier 2</strong> or <strong>Tier 3</strong> above anytime.
                </p>
              )}

              {/* Order Type Switcher (Tier 3 Strategy Lab) */}
              {tier === 'STRATEGY_LAB' && (
                <div className="flex flex-wrap gap-2">
                  {([
                    { id: 'MARKET', label: 'Market (Instant)' },
                    { id: 'LIMIT', label: 'Limit (My Price)' },
                    { id: 'STOP_LOSS', label: 'Stop-Loss (Seatbelt)' },
                    { id: 'TAKE_PROFIT', label: 'Take-Profit (Target)' },
                  ] as { id: OrderType; label: string }[]).map(ot => (
                    <button
                      key={ot.id}
                      onClick={() => {
                        setOrderType(ot.id);
                        if (ot.id === 'STOP_LOSS' || ot.id === 'TAKE_PROFIT') setSide('SELL');
                        if (ot.id !== 'MARKET' && currentPrice > 0 && !triggerPrice) {
                          const suggested = ot.id === 'STOP_LOSS' ? currentPrice * 0.96 : ot.id === 'TAKE_PROFIT' ? currentPrice * 1.08 : currentPrice * 0.99;
                          setTriggerPrice(suggested.toFixed(2));
                        }
                      }}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-black transition-all ${
                        orderType === ot.id ? 'bg-[#F59E0B] text-black' : 'bg-white/[0.05] text-white/60 hover:text-white'
                      }`}
                    >
                      {ot.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Main Row: Side + Instrument + Shares + Trigger */}
              <div className="grid gap-3 sm:grid-cols-[120px_1fr_110px_130px]">
                <div className="flex gap-1.5">
                  {(['BUY', 'SELL'] as const).map(s => {
                    const locked = (orderType === 'STOP_LOSS' || orderType === 'TAKE_PROFIT') && s === 'BUY';
                    return (
                      <button key={s} disabled={locked} onClick={() => setSide(s)}
                        className="h-10 flex-1 rounded-xl text-[12px] font-black uppercase disabled:opacity-25"
                        style={{
                          background: side === s ? (s === 'BUY' ? ACCENT : '#F87171') : 'rgba(255,255,255,0.05)',
                          color: side === s ? '#04231b' : 'rgba(255,255,255,0.55)',
                        }}>
                        {s}
                      </button>
                    );
                  })}
                </div>
                <select value={symbol} onChange={e => setSymbol(e.target.value)}
                  className="h-10 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-[13px] text-white">
                  {instruments.map(t => (
                    <option key={t.symbol} value={t.symbol} className="bg-[#12111a]">
                      [{t.category}] {t.symbol} — {t.label}{prices[t.symbol] ? ` · ${fmtMoney(prices[t.symbol])}` : ''}
                    </option>
                  ))}
                </select>
                <input type="number" min={1} value={shares} onChange={e => setShares(e.target.value)}
                  className="h-10 rounded-xl border border-white/10 bg-white/[0.05] px-3 text-[13px] text-white font-mono" placeholder="Shares" />
                {orderType !== 'MARKET' ? (
                  <input type="number" step="0.01" value={triggerPrice} onChange={e => setTriggerPrice(e.target.value)}
                    className="h-10 rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-3 text-[13px] text-white font-mono"
                    placeholder="Trigger $" />
                ) : (
                  <div className="flex h-10 items-center justify-center rounded-xl border border-white/10 bg-black/30 px-2 font-mono text-xs text-white/75">
                    {currentPrice > 0 ? fmtMoney(currentPrice) : '—'}
                  </div>
                )}
              </div>

              <p className="text-[11px] text-white/45">
                {instruments.find(t => t.symbol === symbol)?.note}
              </p>

              {/* Strategy Tag + Protective Brackets (Explorer / Strategy Lab) */}
              {tier !== 'STARTER' && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-[11px] text-white/55">
                    Strategy Tag
                    <select value={strategyTag} onChange={e => setStrategyTag(e.target.value as StrategyTag)}
                      className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs text-white">
                      {STRATEGY_TAGS.map(st => (
                        <option key={st.id} value={st.id} className="bg-[#12111a]">
                          [{st.lane}] {st.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {tier === 'STRATEGY_LAB' && orderType === 'MARKET' && side === 'BUY' && (
                    <>
                      <label className="text-[11px] text-white/55">
                        Auto Stop-Loss Seatbelt ($) <span className="text-white/30">optional</span>
                        <input type="number" step="0.01" value={stopLossInput} onChange={e => setStopLossInput(e.target.value)}
                          placeholder={currentPrice > 0 ? `e.g. ${(currentPrice * 0.96).toFixed(2)}` : ''}
                          className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-mono text-white" />
                      </label>
                      <label className="text-[11px] text-white/55">
                        Auto Take-Profit Target ($) <span className="text-white/30">optional</span>
                        <input type="number" step="0.01" value={takeProfitInput} onChange={e => setTakeProfitInput(e.target.value)}
                          placeholder={currentPrice > 0 ? `e.g. ${(currentPrice * 1.08).toFixed(2)}` : ''}
                          className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 text-xs font-mono text-white" />
                      </label>
                    </>
                  )}
                </div>
              )}

              {/* Collapsible 1% Risk Sizer */}
              {showSizer && tier !== 'STARTER' && (
                <div className="rounded-xl border border-[#A855F7]/35 bg-[#A855F7]/10 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wider text-[#E9D5FF] flex items-center gap-1.5">
                      <Sliders size={12} /> 1% Risk Seatbelt Auto-Sizer
                    </span>
                    <label className="flex items-center gap-2 text-[11px] text-white/75">
                      Max Risk:
                      <input type="range" min={0.5} max={3} step={0.5} value={riskPct} onChange={e => setRiskPct(Number(e.target.value))}
                        className="w-24 accent-[#A855F7]" />
                      <strong className="font-mono text-[#E9D5FF]">{riskPct}%</strong>
                    </label>
                  </div>
                  {!sizerPlan.valid ? (
                    <p className="text-xs text-white/65">
                      Enter a Stop-Loss price below {fmtMoney(currentPrice)} above (for example{' '}
                      <button
                        type="button"
                        onClick={() => currentPrice > 0 && setStopLossInput((currentPrice * 0.96).toFixed(2))}
                        className="underline text-[#E9D5FF] font-mono"
                      >
                        {currentPrice > 0 ? fmtMoney(currentPrice * 0.96) : '$—'}
                      </button>
                      ) to calculate your safe share size.
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex flex-wrap gap-4">
                        <span>Max Loss: <strong className="font-mono text-[#F87171]">-{fmtMoney(sizerPlan.riskDollars)}</strong></span>
                        <span>Safe Size: <strong className="font-mono text-white">{sizerPlan.maxShares} shares</strong></span>
                        <span>2R Target: <strong className="font-mono text-[#06D6A0]">{fmtMoney(sizerPlan.reward2R)}</strong></span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShares(String(sizerPlan.maxShares));
                          setTakeProfitInput(String(sizerPlan.reward2R));
                        }}
                        className="rounded-full bg-[#A855F7] px-3 py-1 text-[11px] font-black text-white hover:bg-[#9333EA]"
                      >
                        Apply {sizerPlan.maxShares} sh &amp; 2R Target
                      </button>
                    </div>
                  )}
                </div>
              )}

              <textarea value={reason} onChange={e => setReason(e.target.value)} rows={3}
                placeholder="Why are you making this trade? Name your setup, time horizon, and what would prove you wrong."
                className="w-full rounded-xl border border-white/10 bg-white/[0.05] p-3 text-[13px] text-white placeholder:text-white/25" />

              {error && <p className="rounded-lg bg-red-500/10 border border-red-500/25 p-2.5 text-[12px] text-red-300">{error}</p>}
              {notice && <p className="rounded-lg bg-[#06D6A0]/12 border border-[#06D6A0]/30 p-2.5 text-[12px] text-[#A7F3D0]">{notice}</p>}

              <button onClick={submitLiveOrder}
                className="h-11 w-full rounded-xl text-[13px] font-black uppercase tracking-wider text-[#04231b]"
                style={{ background: side === 'BUY' ? ACCENT : '#F87171' }}>
                {orderType === 'MARKET'
                  ? `${side === 'BUY' ? 'Buy' : 'Sell'} ${shares || 0} × ${symbol}${currentPrice ? ` · ${fmtMoney(Number(shares || 0) * currentPrice)}` : ''}`
                  : `Queue ${orderType.replace('_', ' ')} ${orderType === 'LIMIT' ? side : 'SELL'} ${shares || 0} × ${symbol}${Number(triggerPrice) > 0 ? ` @ ${fmtMoney(Number(triggerPrice))}` : ''}`}
              </button>
            </div>

            {/* Pending Orders (Limit / Stop-Loss / Take-Profit) */}
            {(portfolio.pendingOrders || []).length > 0 && (
              <div className="rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/[0.05] p-5">
                <h2 className="mb-3 text-sm font-black uppercase tracking-wider text-[#FCD34D]">
                  Open Pending Orders ({portfolio.pendingOrders!.length})
                </h2>
                <div className="space-y-2">
                  {portfolio.pendingOrders!.map(o => (
                    <div key={o.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-black/30 p-3 text-xs">
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-black uppercase"
                        style={{
                          background: o.orderType === 'STOP_LOSS' ? 'rgba(248,113,113,0.2)' : o.orderType === 'TAKE_PROFIT' ? 'rgba(6,214,160,0.2)' : 'rgba(245,158,11,0.2)',
                          color: o.orderType === 'STOP_LOSS' ? '#F87171' : o.orderType === 'TAKE_PROFIT' ? '#06D6A0' : '#FCD34D',
                        }}>
                        {o.orderType.replace('_', ' ')}
                      </span>
                      <span className="font-bold text-white">{o.side} {o.shares} × {o.symbol}</span>
                      <span className="font-mono text-white/75">Trigger @ {fmtMoney(o.triggerPrice)}</span>
                      <span className="text-white/40 truncate max-w-xs italic">“{o.reason}”</span>
                      <button
                        onClick={() => setPortfolio(cancelPendingOrder(portfolio, o.id))}
                        className="ml-auto inline-flex items-center gap-1 rounded-full bg-white/5 px-2.5 py-1 text-[11px] font-bold text-white/55 hover:bg-red-500/20 hover:text-red-300"
                      >
                        <Trash2 size={11} /> Cancel
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Positions */}
            {val && val.positions.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <h2 className="mb-3 text-sm font-black uppercase tracking-wider text-white/70">Holdings</h2>
                {val.positions.map(p => (
                  <div key={p.symbol} className="flex flex-wrap items-center gap-3 border-t border-white/5 py-2.5 first:border-t-0">
                    <button onClick={() => setSymbol(p.symbol)} className="w-16 text-left font-black hover:text-[#06D6A0]" style={{ fontFamily: 'Outfit, sans-serif' }}>
                      {p.symbol}
                    </button>
                    <span className="text-[12px] text-white/50">
                      {p.shares} × {fmtMoney(p.price)}
                      {p.avgCost ? <span className="text-white/30"> (avg {fmtMoney(p.avgCost)})</span> : null}
                    </span>
                    <span className="ml-auto tabular-nums font-bold">{fmtMoney(p.value)}</span>
                    {p.unrealizedPnL !== undefined && (
                      <span className="w-24 text-right text-[12px] font-mono tabular-nums"
                        style={{ color: p.unrealizedPnL >= 0 ? ACCENT : '#F87171' }}>
                        {p.unrealizedPnL >= 0 ? '+' : ''}{fmtMoney(p.unrealizedPnL)}
                      </span>
                    )}
                    <span className="w-16 text-right text-[12px] tabular-nums"
                      style={{ color: p.changePct >= 0 ? ACCENT : '#F87171' }}>
                      {p.changePct > 0 ? '+' : ''}{p.changePct.toFixed(2)}%
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Strategy Scorecard */}
            {strategyStats.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
                <h2 className="mb-1 text-sm font-black uppercase tracking-wider text-white/75 flex items-center gap-2">
                  <Award size={14} style={{ color: '#F59E0B' }} /> Strategy Scorecard
                </h2>
                <p className="text-[11.5px] text-white/40 mb-3">
                  See which strategies you actually execute well — and which ones quietly leak money.
                </p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {strategyStats.map(st => {
                    const winPct = st.closedSells > 0 ? Math.round((st.wins / st.closedSells) * 100) : null;
                    return (
                      <div key={st.tag} className="rounded-xl border border-white/10 bg-black/30 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-white">{st.label}</span>
                          <span className="text-[10px] font-mono text-white/45">{st.trades} trade{st.trades === 1 ? '' : 's'}</span>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-[11px] text-white/60">
                          <span>Closed Win Rate: <strong className="font-mono text-white">{winPct === null ? 'Open' : `${winPct}%`}</strong></span>
                          <span className="font-mono font-bold" style={{ color: st.realizedPnL >= 0 ? ACCENT : '#F87171' }}>
                            {st.closedSells > 0 ? `${st.realizedPnL >= 0 ? '+' : ''}${fmtMoney(st.realizedPnL)}` : '—'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* The Journal — the actual pedagogy */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
              <h2 className="text-sm font-black uppercase tracking-wider text-white/70">Your reasoning journal</h2>
              <p className="mt-1 text-[12px] text-white/40">
                Come back to these. Marking your own past reasoning is worth more than any single result.
              </p>
              {portfolio.trades.length === 0 ? (
                <p className="mt-4 text-[13px] text-white/30">No trades yet. Your first written thesis will appear here.</p>
              ) : (
                portfolio.trades.map(t => (
                  <div key={t.id} className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-black uppercase"
                        style={{ background: t.side === 'BUY' ? 'rgba(6,214,160,0.18)' : 'rgba(248,113,113,0.18)', color: t.side === 'BUY' ? ACCENT : '#F87171' }}>
                        {t.side}
                      </span>
                      <span className="font-bold">{t.shares} × {t.symbol}</span>
                      <span className="text-white/40">at {fmtMoney(t.price)}</span>
                      {t.orderType && t.orderType !== 'MARKET' && (
                        <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-[#FCD34D]">
                          {t.orderType.replace('_', ' ')}
                        </span>
                      )}
                      {t.strategyTag && (
                        <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-white/60">
                          {STRATEGY_TAGS.find(s => s.id === t.strategyTag)?.label || t.strategyTag}
                        </span>
                      )}
                      <span className="ml-auto text-white/30">{new Date(t.at).toLocaleDateString()}</span>
                    </div>
                    <p className="mt-2 text-[13px] italic text-white/70">“{t.reason}”</p>
                    {t.review ? (
                      <p className="mt-2 rounded-lg bg-white/[0.04] p-2.5 text-[12px] text-white/55">
                        <span className="font-bold text-white/70">Looking back: </span>{t.review}
                      </p>
                    ) : (
                      <button
                        onClick={() => {
                          const r = window.prompt('Looking back at this trade — was your reasoning sound? What do you know now that you did not then?');
                          if (r && r.trim()) setPortfolio(reviewTrade(portfolio, t.id, r));
                        }}
                        className="mt-2 text-[11px] font-bold text-white/40 underline hover:text-white/70">
                        Review this reasoning →
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════════ */}
        {/* TAB 2: 24/7 BLIND HISTORICAL MARKET REPLAY ARENA                       */}
        {/* ═══════════════════════════════════════════════════════════════════════ */}
        {tab === 'REPLAY' && (
          <div className="mt-6 space-y-5">
            {/* Session Picker */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wider text-white">
                    24/7 Blind Market Replay
                  </h2>
                  <p className="text-xs text-white/50">
                    Markets closed? Pick any Mystery Session below (pattern stays hidden until the final bar!) and practice day or swing trading candle-by-candle.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold uppercase text-white/40">Or replay real tape:</span>
                  {['VOO', 'AAPL', 'NVDA', 'QQQ'].map(sym => (
                    <button key={sym} disabled={customTickerLoading} onClick={() => loadRealHistoryIntoReplay(sym)}
                      className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[10px] font-mono font-bold text-white/70 hover:border-[#06D6A0] hover:text-white disabled:opacity-40">
                      {sym}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {REPLAY_SCENARIOS.map(sc => {
                  const active = replay.scenario.id === sc.id;
                  return (
                    <button
                      key={sc.id}
                      onClick={() => {
                        setReplayPlaying(false);
                        setReplayError(null);
                        setReplay(createReplayState(sc, 16));
                      }}
                      className={`rounded-xl border p-2.5 text-left transition-all ${
                        active
                          ? 'border-[#06D6A0] bg-[#06D6A0]/15 text-white'
                          : 'border-white/10 bg-white/[0.03] text-white/65 hover:text-white'
                      }`}
                    >
                      <p className="text-[11px] font-black">{sc.blindCode}</p>
                      <p className="mt-0.5 text-[10px] text-white/45">{sc.timeframe} · {sc.difficulty}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Replay Scoreboard */}
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <p className="text-[10px] font-black uppercase text-white/40">Session Equity</p>
                <p className="mt-1 text-2xl font-black font-mono text-white">{fmtMoney(replayStats.equity)}</p>
                <p className="text-[11px] text-white/45">
                  {replay.shares > 0 ? `Holding ${replay.shares} sh @ ${fmtMoney(replay.avgEntry)}` : `100% Cash (${fmtMoney(replay.cash)})`}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <p className="text-[10px] font-black uppercase text-white/40">Your Replay Return</p>
                <p className="mt-1 text-2xl font-black font-mono" style={{ color: replayStats.returnPct >= 0 ? ACCENT : '#F87171' }}>
                  {replayStats.returnPct >= 0 ? '+' : ''}{replayStats.returnPct}%
                </p>
                <p className="text-[11px] text-white/45">{replay.trades.length} trade(s)</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <p className="text-[10px] font-black uppercase text-white/40">Simple Buy &amp; Hold</p>
                <p className="mt-1 text-2xl font-black font-mono text-white/85">
                  {replayStats.buyHoldPct >= 0 ? '+' : ''}{replayStats.buyHoldPct}%
                </p>
                <p className="text-[11px] text-white/45">
                  vs B&amp;H: <span style={{ color: replayStats.vsBuyHoldPct >= 0 ? ACCENT : '#F87171' }}>
                    {replayStats.vsBuyHoldPct >= 0 ? '+' : ''}{replayStats.vsBuyHoldPct}%
                  </span>
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
                <p className="text-[10px] font-black uppercase text-white/40">Bar Progress</p>
                <p className="mt-1 text-2xl font-black font-mono text-[#FCD34D]">
                  {replay.cursor} / {replay.scenario.candles.length}
                </p>
                <p className="text-[11px] text-white/45">Price: {fmtMoney(replayCandle.close)}</p>
              </div>
            </div>

            {/* Playback Controls */}
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
              <button
                onClick={() => setReplayPlaying(p => !p)}
                disabled={replayFinished}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#06D6A0] px-4 py-2 text-xs font-black uppercase text-[#04231b] disabled:opacity-40"
              >
                {replayPlaying ? <><Pause size={13} /> Pause</> : <><Play size={13} /> {replayFinished ? 'Finished' : 'Play'}</>}
              </button>
              <button
                onClick={() => { setReplayPlaying(false); setReplay(prev => stepReplay(prev)); }}
                disabled={replayFinished}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40"
              >
                <SkipForward size={13} /> Next Candle (+1)
              </button>
              <div className="flex items-center gap-1 ml-1">
                {[{ label: '1x', ms: 1000 }, { label: '3x', ms: 380 }, { label: '8x', ms: 140 }].map(sp => (
                  <button key={sp.label} onClick={() => setReplaySpeedMs(sp.ms)}
                    className={`rounded-full px-2.5 py-1 text-[10px] font-black ${replaySpeedMs === sp.ms ? 'bg-[#F59E0B] text-black' : 'bg-white/[0.05] text-white/55'}`}>
                    {sp.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => setReplay(prev => ({ ...prev, revealed: !prev.revealed }))}
                className="ml-auto inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-bold text-white/65 hover:text-white"
              >
                {replay.revealed ? <><EyeOff size={12} /> Hide Lesson</> : <><Eye size={12} /> Reveal Pattern</>}
              </button>
              <button
                onClick={() => { setReplayPlaying(false); setReplay(createReplayState(replay.scenario, 16)); }}
                className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-bold text-white/65 hover:text-white"
              >
                <RotateCcw size={12} /> Restart
              </button>
            </div>

            {replay.lastEvent && (
              <div className="rounded-xl border border-[#06D6A0]/35 bg-[#06D6A0]/12 px-4 py-2.5 text-xs font-bold text-[#A7F3D0]">
                {replay.lastEvent}
              </div>
            )}

            {/* Replay Chart */}
            <CandlestickChart
              candles={replayVisibleCandles}
              title={replay.revealed ? replay.scenario.revealedTitle : replay.scenario.blindCode}
              subtitle={replay.scenario.timeframe}
              markers={replayMarkers}
              defaultVWAP={replay.scenario.timeframe === '5-Min Intraday'}
              height={310}
            />

            {/* End-of-Session Reveal & Debrief */}
            {replay.revealed && (
              <div className="rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/12 p-4 space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-widest text-[#FCD34D]">
                  Session Pattern Revealed · {replay.scenario.revealedTitle}
                </p>
                <p className="text-xs leading-relaxed text-white/85">{replay.scenario.lessonTakeaway}</p>
              </div>
            )}

            {/* Replay Order Bar */}
            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="text-[11px] text-white/55">
                  Shares
                  <input type="number" min={1} value={replayShares} onChange={e => setReplayShares(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-black/40 px-3 text-xs font-mono text-white" />
                </label>
                <label className="text-[11px] text-white/55">
                  Stop-Loss Seatbelt ($)
                  <input type="number" step="0.1" value={replayStop} onChange={e => setReplayStop(e.target.value)}
                    placeholder={`e.g. ${(replayCandle.close * 0.98).toFixed(2)}`}
                    className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-black/40 px-3 text-xs font-mono text-white" />
                </label>
                <label className="text-[11px] text-white/55">
                  Take-Profit Target ($)
                  <input type="number" step="0.1" value={replayTarget} onChange={e => setReplayTarget(e.target.value)}
                    placeholder={`e.g. ${(replayCandle.close * 1.04).toFixed(2)}`}
                    className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-black/40 px-3 text-xs font-mono text-white" />
                </label>
                <label className="text-[11px] text-white/55">
                  Strategy Tag
                  <select value={replayStrategy} onChange={e => setReplayStrategy(e.target.value as StrategyTag)}
                    className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-black/40 px-2.5 text-xs text-white">
                    {STRATEGY_TAGS.map(st => (
                      <option key={st.id} value={st.id} className="bg-[#12111a]">{st.label}</option>
                    ))}
                  </select>
                </label>
              </div>
              <input
                type="text"
                value={replayReason}
                onChange={e => setReplayReason(e.target.value)}
                placeholder="Quick thesis: e.g. 'Pulled back to VWAP on rising green candle, stop just below support'"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-xs text-white placeholder:text-white/25"
              />
              {replayError && <p className="text-xs text-red-300">{replayError}</p>}
              <div className="flex flex-wrap gap-2">
                <button onClick={handleReplayBuy} disabled={replayFinished}
                  className="flex-1 min-w-[140px] h-10 rounded-xl bg-[#06D6A0] text-xs font-black uppercase text-[#04231b] disabled:opacity-40">
                  Buy {replayShares || 0} @ {fmtMoney(replayCandle.close)}
                </button>
                <button onClick={() => handleReplaySell(false)} disabled={replay.shares === 0 || replayFinished}
                  className="flex-1 min-w-[120px] h-10 rounded-xl bg-[#F87171] text-xs font-black uppercase text-[#2a0606] disabled:opacity-35">
                  Sell {replayShares || 0}
                </button>
                <button onClick={() => handleReplaySell(true)} disabled={replay.shares === 0 || replayFinished}
                  className="h-10 rounded-xl border border-[#F87171]/40 bg-[#F87171]/15 px-4 text-xs font-black uppercase text-[#FCA5A5] disabled:opacity-35">
                  Flatten All ({replay.shares})
                </button>
              </div>
            </div>

            {/* Replay Trade Log */}
            {replay.trades.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                <p className="text-xs font-black uppercase tracking-wider text-white/60">Session Log</p>
                {replay.trades.map(rt => (
                  <div key={rt.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-black/30 px-3 py-2 text-xs">
                    <span className="font-mono text-white/40">{rt.label}</span>
                    <span className="rounded-full px-2 py-0.5 text-[10px] font-black"
                      style={{ background: rt.side === 'BUY' ? 'rgba(6,214,160,0.2)' : 'rgba(248,113,113,0.2)', color: rt.side === 'BUY' ? ACCENT : '#F87171' }}>
                      {rt.side} {rt.trigger !== 'MANUAL' ? `· ${rt.trigger}` : ''}
                    </span>
                    <span className="font-bold text-white">{rt.shares} sh @ {fmtMoney(rt.price)}</span>
                    <span className="text-white/55 italic">“{rt.reason}”</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════════ */}
        {/* TAB 3: INTERACTIVE MINI-LABS                                           */}
        {/* ═══════════════════════════════════════════════════════════════════════ */}
        {tab === 'LABS' && (
          <div className="mt-6">
            <MarketMiniLabsHub />
          </div>
        )}
      </div>
    </div>
  );
};

export default PaperTradingView;
