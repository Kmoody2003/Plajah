/**
 * marketReplayEngine — 24/7 Blind Historical Market Replay & Technical Indicator Engine.
 *
 * Real exchanges are only open 9:30 AM – 4:00 PM ET Monday–Friday, right when students are in
 * class and adults are at work. This engine lets anyone practice chart reading, entry timing,
 * stop-loss seatbelts, and emotional discipline 24/7 on curated, deterministic OHLCV sessions
 * (with blind labels revealed only at session end) OR on real fetched historical candles.
 *
 * Pure TypeScript — zero React or DOM dependencies, fully unit-tested.
 */
import type { StockCandle } from './stockQuoteService';
import type { StrategyTag } from './paperTradingService';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface ReplayScenario {
  id: string;
  blindCode: string;        // shown during blind practice ("Mystery Session #1")
  revealedTitle: string;    // revealed at end ("Opening Range Breakout — Clean Trend Day")
  timeframe: '5-Min Intraday' | 'Daily Swing';
  difficulty: 'Beginner' | 'Intermediate' | 'Challenge';
  lessonTakeaway: string;
  candles: StockCandle[];
}

export interface ReplayTrade {
  id: string;
  candleIndex: number;
  label: string;
  side: 'BUY' | 'SELL';
  shares: number;
  price: number;
  trigger: 'MANUAL' | 'STOP_LOSS' | 'TAKE_PROFIT';
  reason: string;
  strategyTag?: StrategyTag;
}

export interface ReplayState {
  scenario: ReplayScenario;
  /** Number of candles currently visible (starts at 16 so learner sees initial context). */
  cursor: number;
  startingCash: number;
  cash: number;
  shares: number;
  avgEntry: number;
  stopLoss: number | null;
  takeProfit: number | null;
  trades: ReplayTrade[];
  revealed: boolean;
  lastEvent: string | null;
}

// ── Technical Indicator Math (shared by Live Charts & Market Replay) ──────────
export function computeSMA(candles: StockCandle[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    out.push(i >= period - 1 ? round2(sum / period) : null);
  }
  return out;
}

export function computeEMA(candles: StockCandle[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  const k = 2 / (period + 1);
  let ema: number | null = null;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i].close;
    if (ema === null) {
      if (i < period - 1) { out.push(null); continue; }
      const seed = candles.slice(0, period).reduce((s, x) => s + x.close, 0) / period;
      ema = seed;
      out.push(round2(ema));
    } else {
      ema = c * k + ema * (1 - k);
      out.push(round2(ema));
    }
  }
  return out;
}

export function computeVWAP(candles: StockCandle[]): number[] {
  let cumPV = 0;
  let cumVol = 0;
  return candles.map(c => {
    const typical = (c.high + c.low + c.close) / 3;
    const v = Math.max(1, c.volume);
    cumPV += typical * v;
    cumVol += v;
    return round2(cumPV / cumVol);
  });
}

export function detectSupportResistance(candles: StockCandle[]): { support: number; resistance: number } | null {
  if (candles.length < 8) return null;
  const recent = candles.slice(-36);
  const lows = recent.map(c => c.low).sort((a, b) => a - b);
  const highs = recent.map(c => c.high).sort((a, b) => b - a);
  // 15th percentile floor & ceiling gives realistic zones instead of one single outlier spike
  const idx = Math.min(lows.length - 1, Math.max(1, Math.floor(lows.length * 0.12)));
  return { support: round2(lows[idx]), resistance: round2(highs[idx]) };
}

// ── Deterministic Scenario Generator ──────────────────────────────────────────
function buildSeries(
  seed: number,
  startPrice: number,
  isIntraday: boolean,
  segments: { bars: number; drift: number; vol: number; volMult?: number }[],
): StockCandle[] {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const candles: StockCandle[] = [];
  let price = startPrice;
  let barIdx = 0;

  for (const seg of segments) {
    for (let i = 0; i < seg.bars; i++) {
      const open = price;
      const noise = (rand() - 0.49) * 2 * seg.vol;
      const close = Math.max(5, open + seg.drift + noise);
      const wickUp = rand() * seg.vol * 0.85;
      const wickDn = rand() * seg.vol * 0.85;
      const high = Math.max(open, close) + wickUp;
      const low = Math.max(1, Math.min(open, close) - wickDn);
      const baseVol = isIntraday ? 120_000 : 2_400_000;
      const volume = Math.round(baseVol * (seg.volMult ?? 1) * (0.65 + rand() * 0.9));

      let label: string;
      if (isIntraday) {
        const mins = 9 * 60 + 30 + barIdx * 5;
        const hr = Math.floor(mins / 60);
        const mn = mins % 60;
        const suffix = hr >= 12 ? 'PM' : 'AM';
        const hr12 = hr > 12 ? hr - 12 : hr;
        label = `${hr12}:${String(mn).padStart(2, '0')} ${suffix}`;
      } else {
        label = `Day ${barIdx + 1}`;
      }

      candles.push({
        time: 1_700_000_000_000 + barIdx * (isIntraday ? 300_000 : 86_400_000),
        label,
        open: round2(open),
        high: round2(high),
        low: round2(low),
        close: round2(close),
        volume,
      });
      price = close;
      barIdx++;
    }
  }
  return candles;
}

export const REPLAY_SCENARIOS: ReplayScenario[] = [
  {
    id: 'orb-trend',
    blindCode: 'Mystery Session #1 · 5m',
    revealedTitle: 'Opening Range Breakout (Clean Trend Day)',
    timeframe: '5-Min Intraday',
    difficulty: 'Beginner',
    lessonTakeaway:
      'Price consolidated tightly in the first 30 minutes, broke above resistance on heavy volume, and respected VWAP/EMA9 all session. Letting a winner breathe with a trailing stop beat scalping out early.',
    candles: buildSeries(101, 100, true, [
      { bars: 12, drift: 0.04, vol: 0.55, volMult: 1.4 },
      { bars: 10, drift: 0.42, vol: 0.50, volMult: 2.2 },
      { bars: 12, drift: -0.08, vol: 0.35, volMult: 0.9 },
      { bars: 22, drift: 0.28, vol: 0.42, volMult: 1.5 },
      { bars: 12, drift: -0.05, vol: 0.35, volMult: 1.1 },
    ]),
  },
  {
    id: 'vwap-pullback',
    blindCode: 'Mystery Session #2 · 5m',
    revealedTitle: 'VWAP Pullback & Afternoon Continuation',
    timeframe: '5-Min Intraday',
    difficulty: 'Beginner',
    lessonTakeaway:
      'Chasing the opening spike created immediate drawdown, whereas waiting patiently for price to pull back and bounce off VWAP offered a calm entry with a tight stop-loss.',
    candles: buildSeries(202, 148, true, [
      { bars: 10, drift: 0.55, vol: 0.70, volMult: 2.1 },
      { bars: 16, drift: -0.26, vol: 0.45, volMult: 0.85 },
      { bars: 8, drift: 0.06, vol: 0.35, volMult: 1.1 },
      { bars: 24, drift: 0.32, vol: 0.48, volMult: 1.6 },
      { bars: 10, drift: 0.05, vol: 0.38, volMult: 1.3 },
    ]),
  },
  {
    id: 'bull-trap',
    blindCode: 'Mystery Session #3 · 5m',
    revealedTitle: 'The Bull Trap (Failed Breakout)',
    timeframe: '5-Min Intraday',
    difficulty: 'Intermediate',
    lessonTakeaway:
      'The mid-morning spike above resistance had weak follow-through and slammed back below VWAP. This is why a hard Stop-Loss seatbelt is non-negotiable — refusing to take a small 1% loss turns into a steep slide.',
    candles: buildSeries(303, 76, true, [
      { bars: 14, drift: 0.14, vol: 0.35, volMult: 1.1 },
      { bars: 8, drift: 0.38, vol: 0.42, volMult: 0.75 },
      { bars: 14, drift: -0.45, vol: 0.55, volMult: 2.3 },
      { bars: 16, drift: -0.24, vol: 0.42, volMult: 1.4 },
      { bars: 16, drift: 0.04, vol: 0.30, volMult: 0.9 },
    ]),
  },
  {
    id: 'chop-range',
    blindCode: 'Mystery Session #4 · 5m',
    revealedTitle: 'Sideways Chop (The Overtrading Trap)',
    timeframe: '5-Min Intraday',
    difficulty: 'Challenge',
    lessonTakeaway:
      'Many market days go nowhere — bouncing aimlessly between support and resistance. Recognizing chop and sitting on your hands (0 trades!) is a pro-level skill that protects both capital and focus.',
    candles: buildSeries(404, 210, true, [
      { bars: 12, drift: 0.20, vol: 0.90, volMult: 1.2 },
      { bars: 12, drift: -0.22, vol: 0.85, volMult: 0.9 },
      { bars: 12, drift: 0.21, vol: 0.85, volMult: 0.8 },
      { bars: 12, drift: -0.20, vol: 0.85, volMult: 0.85 },
      { bars: 16, drift: 0.04, vol: 0.75, volMult: 0.9 },
    ]),
  },
  {
    id: 'swing-staircase',
    blindCode: 'Mystery Session #5 · Daily',
    revealedTitle: 'Multi-Week Swing Uptrend (SMA 20 Support)',
    timeframe: 'Daily Swing',
    difficulty: 'Beginner',
    lessonTakeaway:
      'On daily swing charts, healthy trends breathe in staircases — rallying for a week, resting gently back toward the 20-day moving average, then climbing again. Patient holding often beats constant clicking.',
    candles: buildSeries(505, 62, false, [
      { bars: 14, drift: 0.35, vol: 0.75, volMult: 1.1 },
      { bars: 8, drift: -0.28, vol: 0.65, volMult: 0.8 },
      { bars: 16, drift: 0.42, vol: 0.80, volMult: 1.4 },
      { bars: 9, drift: -0.30, vol: 0.65, volMult: 0.85 },
      { bars: 18, drift: 0.38, vol: 0.78, volMult: 1.3 },
    ]),
  },
  {
    id: 'panic-v-bounce',
    blindCode: 'Mystery Session #6 · Daily',
    revealedTitle: 'Panic Selloff & V-Shaped Recovery',
    timeframe: 'Daily Swing',
    difficulty: 'Intermediate',
    lessonTakeaway:
      'Sharp headlines trigger emotional panic selling right near the bottom. Whether you used a stop-loss early OR stayed calm with disciplined sizing, the worst move was panic-selling at the lows and FOMO-buying back at the highs.',
    candles: buildSeries(606, 125, false, [
      { bars: 14, drift: 0.12, vol: 1.1, volMult: 1.0 },
      { bars: 12, drift: -1.45, vol: 1.8, volMult: 2.8 },
      { bars: 8, drift: 0.18, vol: 1.4, volMult: 1.9 },
      { bars: 20, drift: 0.95, vol: 1.2, volMult: 1.5 },
      { bars: 12, drift: 0.30, vol: 0.95, volMult: 1.1 },
    ]),
  },
];

// ── Replay State Machine ──────────────────────────────────────────────────────
export const REPLAY_STARTING_CASH = 10_000;

export function createReplayState(scenario: ReplayScenario, initialVisible = 16): ReplayState {
  const safeCursor = Math.min(scenario.candles.length, Math.max(8, initialVisible));
  return {
    scenario,
    cursor: safeCursor,
    startingCash: REPLAY_STARTING_CASH,
    cash: REPLAY_STARTING_CASH,
    shares: 0,
    avgEntry: 0,
    stopLoss: null,
    takeProfit: null,
    trades: [],
    revealed: false,
    lastEvent: null,
  };
}

/** Build a custom ReplayScenario out of real historical candles fetched from /api/markets/candles. */
export function scenarioFromCandles(symbol: string, candles: StockCandle[], isIntraday = false): ReplayScenario {
  return {
    id: `live-${symbol.toLowerCase()}`,
    blindCode: `Real History · ${symbol} (${candles.length} bars)`,
    revealedTitle: `Real Historical Tape · ${symbol}`,
    timeframe: isIntraday ? '5-Min Intraday' : 'Daily Swing',
    difficulty: 'Intermediate',
    lessonTakeaway: `You just practiced candle-by-candle on real historical price action for ${symbol}. Compare your timing and stop-loss discipline against simple Buy & Hold below.`,
    candles,
  };
}

export function currentReplayCandle(state: ReplayState): StockCandle {
  return state.scenario.candles[Math.min(state.cursor - 1, state.scenario.candles.length - 1)];
}

export function isReplayFinished(state: ReplayState): boolean {
  return state.cursor >= state.scenario.candles.length;
}

/** Advance replay by 1 candle, automatically checking Stop-Loss (candle.low) & Take-Profit (candle.high). */
export function stepReplay(state: ReplayState): ReplayState {
  if (isReplayFinished(state)) return state;
  const nextCursor = state.cursor + 1;
  const candle = state.scenario.candles[nextCursor - 1];
  let next: ReplayState = {
    ...state,
    cursor: nextCursor,
    lastEvent: null,
    revealed: state.revealed || nextCursor >= state.scenario.candles.length,
  };

  if (next.shares > 0) {
    // Check Stop-Loss first (conservative fills — assume worst case if both touched in one bar)
    if (next.stopLoss !== null && candle.low <= next.stopLoss) {
      const fill = Math.min(candle.open, next.stopLoss);
      const proceeds = next.shares * fill;
      const trade: ReplayTrade = {
        id: `rt_${nextCursor}_sl`,
        candleIndex: nextCursor - 1,
        label: candle.label,
        side: 'SELL',
        shares: next.shares,
        price: round2(fill),
        trigger: 'STOP_LOSS',
        reason: `Automatic Stop-Loss seatbelt triggered at $${round2(fill)}.`,
        strategyTag: 'RISK_EXIT',
      };
      next = {
        ...next,
        cash: round2(next.cash + proceeds),
        shares: 0,
        avgEntry: 0,
        stopLoss: null,
        takeProfit: null,
        trades: [trade, ...next.trades],
        lastEvent: `🛡️ Stop-Loss triggered on ${candle.label} @ $${round2(fill)} — seatbelt protected your capital.`,
      };
    } else if (next.takeProfit !== null && candle.high >= next.takeProfit) {
      const fill = Math.max(candle.open, next.takeProfit);
      const proceeds = next.shares * fill;
      const trade: ReplayTrade = {
        id: `rt_${nextCursor}_tp`,
        candleIndex: nextCursor - 1,
        label: candle.label,
        side: 'SELL',
        shares: next.shares,
        price: round2(fill),
        trigger: 'TAKE_PROFIT',
        reason: `Automatic Take-Profit target hit at $${round2(fill)}.`,
        strategyTag: 'RISK_EXIT',
      };
      next = {
        ...next,
        cash: round2(next.cash + proceeds),
        shares: 0,
        avgEntry: 0,
        stopLoss: null,
        takeProfit: null,
        trades: [trade, ...next.trades],
        lastEvent: `🎯 Take-Profit target filled on ${candle.label} @ $${round2(fill)}!`,
      };
    }
  }

  return next;
}

export function replayBuy(
  state: ReplayState,
  shares: number,
  reason: string,
  opts?: { stopLoss?: number | null; takeProfit?: number | null; strategyTag?: StrategyTag },
): { ok: boolean; error?: string; state: ReplayState } {
  const qty = Math.floor(Number(shares));
  const candle = currentReplayCandle(state);
  const price = candle.close;

  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'Enter at least 1 share.', state };
  if (!reason || reason.trim().length < 6) {
    return { ok: false, error: 'Write a quick reason (at least a few words) for your replay journal.', state };
  }
  const cost = qty * price;
  if (cost > state.cash) {
    return { ok: false, error: `That needs $${round2(cost)} and you have $${round2(state.cash)}.`, state };
  }
  const sl = opts?.stopLoss && opts.stopLoss > 0 ? round2(opts.stopLoss) : null;
  const tp = opts?.takeProfit && opts.takeProfit > 0 ? round2(opts.takeProfit) : null;
  if (sl !== null && sl >= price) return { ok: false, error: 'Stop-Loss must sit below current price.', state };
  if (tp !== null && tp <= price) return { ok: false, error: 'Take-Profit must sit above current price.', state };

  const totalShares = state.shares + qty;
  const avgEntry = round2(((state.shares * state.avgEntry) + cost) / totalShares);
  const trade: ReplayTrade = {
    id: `rt_${state.cursor}_${Math.floor(Math.random() * 1e5)}`,
    candleIndex: state.cursor - 1,
    label: candle.label,
    side: 'BUY',
    shares: qty,
    price,
    trigger: 'MANUAL',
    reason: reason.trim(),
    strategyTag: opts?.strategyTag,
  };

  return {
    ok: true,
    state: {
      ...state,
      cash: round2(state.cash - cost),
      shares: totalShares,
      avgEntry,
      stopLoss: sl ?? state.stopLoss,
      takeProfit: tp ?? state.takeProfit,
      trades: [trade, ...state.trades],
      lastEvent: `Bought ${qty} sh @ $${price}${sl ? ` · Stop $${sl}` : ''}${tp ? ` · Target $${tp}` : ''}`,
    },
  };
}

export function replaySell(
  state: ReplayState,
  shares: number,
  reason: string,
  strategyTag?: StrategyTag,
): { ok: boolean; error?: string; state: ReplayState } {
  const qty = Math.floor(Number(shares));
  const candle = currentReplayCandle(state);
  const price = candle.close;

  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'Enter at least 1 share.', state };
  if (qty > state.shares) return { ok: false, error: `You hold ${state.shares} shares.`, state };
  if (!reason || reason.trim().length < 6) {
    return { ok: false, error: 'Write a quick reason for exiting.', state };
  }

  const remaining = state.shares - qty;
  const trade: ReplayTrade = {
    id: `rt_${state.cursor}_${Math.floor(Math.random() * 1e5)}`,
    candleIndex: state.cursor - 1,
    label: candle.label,
    side: 'SELL',
    shares: qty,
    price,
    trigger: 'MANUAL',
    reason: reason.trim(),
    strategyTag,
  };

  return {
    ok: true,
    state: {
      ...state,
      cash: round2(state.cash + qty * price),
      shares: remaining,
      avgEntry: remaining === 0 ? 0 : state.avgEntry,
      stopLoss: remaining === 0 ? null : state.stopLoss,
      takeProfit: remaining === 0 ? null : state.takeProfit,
      trades: [trade, ...state.trades],
      lastEvent: `Sold ${qty} sh @ $${price}`,
    },
  };
}

export function replaySummary(state: ReplayState): {
  equity: number;
  returnPct: number;
  buyHoldPct: number;
  vsBuyHoldPct: number;
  unrealizedPnL: number;
} {
  const candle = currentReplayCandle(state);
  const firstActive = state.scenario.candles[Math.min(15, state.scenario.candles.length - 1)];
  const equity = round2(state.cash + state.shares * candle.close);
  const returnPct = round2(((equity - state.startingCash) / state.startingCash) * 100);
  const buyHoldPct = round2(((candle.close - firstActive.close) / firstActive.close) * 100);
  const unrealizedPnL = state.shares > 0 ? round2((candle.close - state.avgEntry) * state.shares) : 0;
  return {
    equity,
    returnPct,
    buyHoldPct,
    vsBuyHoldPct: round2(returnPct - buyHoldPct),
    unrealizedPnL,
  };
}

