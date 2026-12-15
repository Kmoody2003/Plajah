/**
 * paperTradingService — the practice portfolio behind the School of Money (Strand 3 & Strand 7)
 * and the School of Economics (Markets & Prices).
 *
 * A learner is given virtual cash, buys and sells at REAL live prices via the existing
 * stockQuoteService proxy, and every trade is journalled with the reason they gave for it. The
 * reason is not decoration — reviewing your own past reasoning is the actual pedagogy, and it is
 * the thing a brokerage app will never make you do.
 *
 * DESIGN DECISIONS, all deliberate:
 *  - **No real money, ever.** There is no deposit path and no brokerage integration. This is a
 *    teaching instrument, not a gateway to a funded account.
 *  - **Every trade requires a written reason.** Enforced in `placeOrder` and `placePendingOrder`.
 *  - **Progressive tiers (Starter → Explorer → Strategy Lab).** `trainingWheels: true` corresponds
 *    to `STARTER` (broad index funds only) so younger learners master diversification first.
 *    Learners or educators can unlock `EXPLORER` (liquid stocks & sector ETFs + charts) and
 *    `STRATEGY_LAB` (Limit, Stop-Loss, Take-Profit orders + 1% Risk Sizer + Strategy Scorecard).
 *  - **Honest returns.** Performance is always reported against VOO held over the same period, so
 *    a learner in a rising market cannot mistake the tide for skill.
 *  - **Persistence mirrors the platform pattern**: localStorage first so guests and offline learners
 *    keep their place, Firestore mirror for signed-in users, reconciled by updatedAt. Never throws.
 *
 * NOT ADVICE. Nothing here recommends an investment. Prices are delayed/indicative.
 */
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { fetchStockQuotes, type StockQuote } from './stockQuoteService';

const COLLECTION = 'paperPortfolios';
const LS_KEY = (uid: string) => `plajah_paper_portfolio_${uid}`;

/** Starting virtual cash. Round, memorable, and large enough to diversify. */
export const STARTING_CASH = 10_000;

/** The benchmark every portfolio is measured against. */
export const BENCHMARK = 'VOO';

export type PracticeTier = 'STARTER' | 'EXPLORER' | 'STRATEGY_LAB';

export type OrderType = 'MARKET' | 'LIMIT' | 'STOP_LOSS' | 'TAKE_PROFIT';

export type StrategyTag =
  | 'LONG_TERM_INDEX'
  | 'DCA'
  | 'VALUE_FUNDAMENTAL'
  | 'DIVIDEND'
  | 'SWING_PULLBACK'
  | 'BREAKOUT'
  | 'VWAP_INTRADAY'
  | 'MEAN_REVERSION'
  | 'RISK_EXIT'
  | 'OTHER';

export interface StrategyTagMeta {
  id: StrategyTag;
  label: string;
  lane: 'Passive' | 'Fundamental' | 'Swing' | 'Intraday' | 'Risk';
  tip: string;
}

export const STRATEGY_TAGS: StrategyTagMeta[] = [
  { id: 'LONG_TERM_INDEX', label: 'Long-Term Index', lane: 'Passive', tip: 'Broad diversification held over years to capture compounding.' },
  { id: 'DCA', label: 'Dollar-Cost Averaging', lane: 'Passive', tip: 'Buying a fixed dollar amount on a steady schedule regardless of headlines.' },
  { id: 'VALUE_FUNDAMENTAL', label: 'Value / Report Card', lane: 'Fundamental', tip: 'Buying a durable business when its valuation looks reasonable vs. earnings.' },
  { id: 'DIVIDEND', label: 'Dividend Income', lane: 'Fundamental', tip: 'Owning steady cash-generating businesses/funds that share profits.' },
  { id: 'SWING_PULLBACK', label: 'Trend Pullback', lane: 'Swing', tip: 'Joining an established uptrend on a calm dip back to support or moving average.' },
  { id: 'BREAKOUT', label: 'Range Breakout', lane: 'Swing', tip: 'Entering when price clears a clear resistance ceiling with strong volume.' },
  { id: 'VWAP_INTRADAY', label: 'VWAP / Opening Range', lane: 'Intraday', tip: 'Intraday move anchored to the day’s fair price line (VWAP) or opening range.' },
  { id: 'MEAN_REVERSION', label: 'Mean Reversion', lane: 'Swing', tip: 'Trading a stretched rubber-band move snapping back toward its average.' },
  { id: 'RISK_EXIT', label: 'Stop-Loss / Risk Exit', lane: 'Risk', tip: 'Exiting according to plan because your thesis broke or target hit.' },
  { id: 'OTHER', label: 'General Practice', lane: 'Passive', tip: 'Exploring mechanics with a clear written hypothesis.' },
];

export interface InstrumentInfo {
  symbol: string;
  label: string;
  category: 'Broad ETF' | 'Sector ETF' | 'Large-Cap Stock';
  note: string;
}

/**
 * Broad, diversified instruments only — the "training wheels" list for younger learners.
 * Deliberately excludes single stocks: the lesson at this band is diversification and time, not
 * stock-picking.
 */
export const TRAINING_WHEELS: InstrumentInfo[] = [
  { symbol: 'VOO', label: 'S&P 500 index fund', category: 'Broad ETF', note: 'The 500 largest US companies, in one holding.' },
  { symbol: 'VTI', label: 'Total US market', category: 'Broad ETF', note: 'Essentially the whole US stock market.' },
  { symbol: 'VXUS', label: 'International markets', category: 'Broad ETF', note: 'Companies outside the United States.' },
  { symbol: 'BND', label: 'Total bond market', category: 'Broad ETF', note: 'Lending rather than owning — steadier, lower expected return.' },
  { symbol: 'VT', label: 'Whole world', category: 'Broad ETF', note: 'Global stocks in a single fund.' },
];

/**
 * Tier 2 & 3 instruments — liquid sector ETFs and well-known household companies for practicing
 * chart reading, diversification vs. concentration, limit/stop orders, and strategy tagging.
 */
export const EXPLORER_INSTRUMENTS: InstrumentInfo[] = [
  { symbol: 'QQQ', label: 'Nasdaq-100 ETF', category: 'Sector ETF', note: '100 large non-financial Nasdaq companies — heavily tech-tilted, bigger swings.' },
  { symbol: 'SCHD', label: 'US Dividend Equity ETF', category: 'Sector ETF', note: 'Basket of established dividend-paying companies for studying income investing.' },
  { symbol: 'XLK', label: 'Technology Sector ETF', category: 'Sector ETF', note: 'Tracks major US technology firms without betting on just one.' },
  { symbol: 'XLF', label: 'Financial Sector ETF', category: 'Sector ETF', note: 'Banks, payment networks, and insurers — sensitive to interest rates.' },
  { symbol: 'XLE', label: 'Energy Sector ETF', category: 'Sector ETF', note: 'Oil, gas, and energy producers — cyclical and commodity-driven.' },
  { symbol: 'XLV', label: 'Health Care Sector ETF', category: 'Sector ETF', note: 'Healthcare and pharma leaders — often behaves more defensively.' },
  { symbol: 'AAPL', label: 'Apple', category: 'Large-Cap Stock', note: 'Consumer devices & services giant — super liquid with tight spreads.' },
  { symbol: 'MSFT', label: 'Microsoft', category: 'Large-Cap Stock', note: 'Enterprise cloud & software — classic study in recurring business revenue.' },
  { symbol: 'NVDA', label: 'NVIDIA', category: 'Large-Cap Stock', note: 'AI & graphics chips — high volatility example for practicing stop-loss sizing.' },
  { symbol: 'AMZN', label: 'Amazon', category: 'Large-Cap Stock', note: 'E-commerce & cloud infrastructure — retail margins vs. cloud profits.' },
  { symbol: 'GOOGL', label: 'Alphabet', category: 'Large-Cap Stock', note: 'Search, YouTube & cloud — advertising + AI platform study.' },
  { symbol: 'COST', label: 'Costco', category: 'Large-Cap Stock', note: 'Membership warehouse club — famous business-model & margin study.' },
  { symbol: 'KO', label: 'Coca-Cola', category: 'Large-Cap Stock', note: 'Global beverages — classic mature dividend company with lower volatility.' },
  { symbol: 'NKE', label: 'Nike', category: 'Large-Cap Stock', note: 'Global footwear & apparel — consumer brand & inventory cycle study.' },
  { symbol: 'DIS', label: 'Walt Disney', category: 'Large-Cap Stock', note: 'Media, studios & parks — brand power vs. streaming economics.' },
];

export const ALL_INSTRUMENTS: InstrumentInfo[] = [...TRAINING_WHEELS, ...EXPLORER_INSTRUMENTS];

export interface PaperTrade {
  id: string;
  at: number;
  side: 'BUY' | 'SELL';
  symbol: string;
  shares: number;
  price: number;          // execution price at the time
  /** Why the learner made this trade. Required — this is the pedagogy. */
  reason: string;
  /** Optional review the learner writes later, looking back at the reason. */
  review?: string;
  /** Optional strategy label for Strategy Lab analytics. */
  strategyTag?: StrategyTag;
  /** How the order executed (defaults to MARKET on legacy trades). */
  orderType?: OrderType;
  /** Planned stop-loss / take-profit recorded with the thesis. */
  stopLoss?: number;
  takeProfit?: number;
}

export interface PendingOrder {
  id: string;
  createdAt: number;
  side: 'BUY' | 'SELL';
  orderType: 'LIMIT' | 'STOP_LOSS' | 'TAKE_PROFIT';
  symbol: string;
  shares: number;
  triggerPrice: number;
  reason: string;
  strategyTag?: StrategyTag;
}

export interface PaperPortfolio {
  ownerUid: string;
  cash: number;
  /** symbol → shares held */
  holdings: Record<string, number>;
  trades: PaperTrade[];
  /** Open Limit, Stop-Loss, and Take-Profit orders (Strategy Lab). */
  pendingOrders?: PendingOrder[];
  /** Snapshot of the benchmark price when the portfolio opened, for honest comparison. */
  benchmarkStart?: number;
  startedAt: number;
  updatedAt: number;
  /** When true, only TRAINING_WHEELS instruments may be traded (maps to STARTER tier). */
  trainingWheels: boolean;
  /** Progressive learning tier; inferred from trainingWheels when absent on legacy records. */
  tier?: PracticeTier;
}

export function getPortfolioTier(p: PaperPortfolio): PracticeTier {
  if (p.trainingWheels) return 'STARTER';
  return p.tier || 'EXPLORER';
}

export function allowedInstrumentsFor(p: PaperPortfolio): InstrumentInfo[] {
  return p.trainingWheels ? TRAINING_WHEELS : ALL_INSTRUMENTS;
}

export function newPortfolio(uid: string, trainingWheels = true): PaperPortfolio {
  const now = Date.now();
  return {
    ownerUid: uid,
    cash: STARTING_CASH,
    holdings: {},
    trades: [],
    pendingOrders: [],
    startedAt: now,
    updatedAt: now,
    trainingWheels,
    tier: trainingWheels ? 'STARTER' : 'EXPLORER',
  };
}

/** Graduate or step back between Starter (ETFs), Explorer (Stocks + Charts), and Strategy Lab (Orders + Risk). */
export function setPracticeTier(p: PaperPortfolio, tier: PracticeTier): PaperPortfolio {
  return savePortfolio({
    ...p,
    tier,
    trainingWheels: tier === 'STARTER',
  });
}

/** Start over with a fresh virtual $10,000 portfolio (preserves chosen tier). */
export function resetPortfolio(uid: string, tier: PracticeTier = 'STARTER'): PaperPortfolio {
  const fresh = newPortfolio(uid, tier === 'STARTER');
  fresh.tier = tier;
  return savePortfolio(fresh);
}

// ── Persistence ───────────────────────────────────────────────────────────────
function readLocal(uid: string): PaperPortfolio | null {
  try { const raw = localStorage.getItem(LS_KEY(uid)); return raw ? JSON.parse(raw) : null; } catch { return null; }
}
function writeLocal(p: PaperPortfolio): void {
  try { localStorage.setItem(LS_KEY(p.ownerUid), JSON.stringify(p)); } catch { /* quota — non-fatal */ }
}

/** Save locally always; mirror to Firestore for signed-in learners. Never throws. */
export function savePortfolio(p: PaperPortfolio): PaperPortfolio {
  const next = { ...p, updatedAt: Date.now() };
  writeLocal(next);
  if (next.ownerUid && next.ownerUid !== 'guest') {
    // Fire-and-forget: JSON round-trip strips undefined (see plajah-firestore-gotchas).
    void setDoc(doc(db, COLLECTION, next.ownerUid), JSON.parse(JSON.stringify(next)), { merge: true }).catch(() => {});
  }
  return next;
}

/** Load, reconciling cloud and local by updatedAt. Never throws. */
export async function loadPortfolio(uid: string): Promise<PaperPortfolio | null> {
  const local = readLocal(uid);
  if (!uid || uid === 'guest') return local;
  try {
    const snap = await getDoc(doc(db, COLLECTION, uid));
    const remote = snap.exists() ? (snap.data() as PaperPortfolio) : null;
    if (!remote) return local;
    if (!local) { writeLocal(remote); return remote; }
    return (remote.updatedAt || 0) > (local.updatedAt || 0) ? (writeLocal(remote), remote) : local;
  } catch { return local; }
}

// ── Trading ───────────────────────────────────────────────────────────────────
export interface OrderResult { ok: boolean; error?: string; portfolio: PaperPortfolio }

export interface OrderMeta {
  strategyTag?: StrategyTag;
  orderType?: OrderType;
  stopLoss?: number;
  takeProfit?: number;
  /** When true, automatically parks protective Stop-Loss / Take-Profit pending SELL orders on BUY fills. */
  attachBrackets?: boolean;
}

/**
 * Place a virtual order at the given (live) price.
 * Rejects — with a learner-readable reason — when the reason is missing, the instrument is not
 * permitted at this band, cash is insufficient, or shares are not held.
 */
export function placeOrder(
  p: PaperPortfolio,
  side: 'BUY' | 'SELL',
  symbol: string,
  shares: number,
  price: number,
  reason: string,
  meta?: OrderMeta,
): OrderResult {
  const sym = String(symbol || '').trim().toUpperCase();
  const qty = Math.floor(Number(shares));

  if (!sym) return { ok: false, error: 'Choose an instrument first.', portfolio: p };
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'Enter a whole number of shares greater than zero.', portfolio: p };
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'No live price available for that symbol right now.', portfolio: p };
  if (!reason || reason.trim().length < 12) {
    return { ok: false, error: 'Write why you are making this trade (at least a sentence). Reviewing your own reasoning later is the point of this exercise.', portfolio: p };
  }
  if (p.trainingWheels && !TRAINING_WHEELS.some(t => t.symbol === sym)) {
    return { ok: false, error: `While training wheels are on you can only trade broad funds: ${TRAINING_WHEELS.map(t => t.symbol).join(', ')}.`, portfolio: p };
  }

  const cost = qty * price;
  const held = p.holdings[sym] || 0;

  if (side === 'BUY' && cost > p.cash) {
    return { ok: false, error: `That costs ${fmtMoney(cost)} and you have ${fmtMoney(p.cash)}. Buy fewer shares.`, portfolio: p };
  }
  if (side === 'SELL' && qty > held) {
    return { ok: false, error: `You hold ${held} share${held === 1 ? '' : 's'} of ${sym}. You cannot sell more than you own — short selling is out of scope here.`, portfolio: p };
  }

  const stopLoss = meta?.stopLoss && meta.stopLoss > 0 ? round2(meta.stopLoss) : undefined;
  const takeProfit = meta?.takeProfit && meta.takeProfit > 0 ? round2(meta.takeProfit) : undefined;
  if (side === 'BUY' && stopLoss !== undefined && stopLoss >= price) {
    return { ok: false, error: 'A Stop-Loss seatbelt on a BUY must sit below your entry price.', portfolio: p };
  }
  if (side === 'BUY' && takeProfit !== undefined && takeProfit <= price) {
    return { ok: false, error: 'A Take-Profit target on a BUY must sit above your entry price.', portfolio: p };
  }

  const holdings = { ...p.holdings };
  holdings[sym] = side === 'BUY' ? held + qty : held - qty;
  if (holdings[sym] === 0) delete holdings[sym];

  const now = Date.now();
  const trade: PaperTrade = {
    id: `t_${now}_${Math.floor(Math.random() * 1e6)}`,
    at: now,
    side,
    symbol: sym,
    shares: qty,
    price,
    reason: reason.trim(),
    ...(meta?.strategyTag ? { strategyTag: meta.strategyTag } : {}),
    ...(meta?.orderType ? { orderType: meta.orderType } : {}),
    ...(stopLoss !== undefined ? { stopLoss } : {}),
    ...(takeProfit !== undefined ? { takeProfit } : {}),
  };

  let pendingOrders = [...(p.pendingOrders || [])];
  if (side === 'BUY' && meta?.attachBrackets) {
    if (stopLoss !== undefined) {
      pendingOrders = [
        {
          id: `o_${now}_sl_${Math.floor(Math.random() * 1e5)}`,
          createdAt: now,
          side: 'SELL',
          orderType: 'STOP_LOSS',
          symbol: sym,
          shares: qty,
          triggerPrice: stopLoss,
          reason: `Auto Stop-Loss seatbelt from entry thesis: ${reason.trim()}`,
          strategyTag: 'RISK_EXIT',
        },
        ...pendingOrders,
      ];
    }
    if (takeProfit !== undefined) {
      pendingOrders = [
        {
          id: `o_${now}_tp_${Math.floor(Math.random() * 1e5)}`,
          createdAt: now,
          side: 'SELL',
          orderType: 'TAKE_PROFIT',
          symbol: sym,
          shares: qty,
          triggerPrice: takeProfit,
          reason: `Auto Take-Profit exit from entry thesis: ${reason.trim()}`,
          strategyTag: meta.strategyTag || 'RISK_EXIT',
        },
        ...pendingOrders,
      ];
    }
  }

  const next = savePortfolio({
    ...p,
    cash: side === 'BUY' ? p.cash - cost : p.cash + cost,
    holdings,
    trades: [trade, ...p.trades],
    pendingOrders,
  });
  return { ok: true, portfolio: next };
}

/**
 * Queue a Limit, Stop-Loss, or Take-Profit order to trigger automatically when live prices cross
 * `triggerPrice`. Still enforces the written reason and training-wheels guardrails.
 */
export function placePendingOrder(
  p: PaperPortfolio,
  params: {
    side: 'BUY' | 'SELL';
    orderType: 'LIMIT' | 'STOP_LOSS' | 'TAKE_PROFIT';
    symbol: string;
    shares: number;
    triggerPrice: number;
    reason: string;
    strategyTag?: StrategyTag;
  },
): OrderResult {
  const sym = String(params.symbol || '').trim().toUpperCase();
  const qty = Math.floor(Number(params.shares));
  const trigger = round2(Number(params.triggerPrice));

  if (!sym) return { ok: false, error: 'Choose an instrument first.', portfolio: p };
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, error: 'Enter a whole number of shares greater than zero.', portfolio: p };
  if (!Number.isFinite(trigger) || trigger <= 0) return { ok: false, error: 'Enter a valid trigger price above $0.', portfolio: p };
  if (!params.reason || params.reason.trim().length < 12) {
    return { ok: false, error: 'Write why you are placing this order (at least a sentence).', portfolio: p };
  }
  if (p.trainingWheels && !TRAINING_WHEELS.some(t => t.symbol === sym)) {
    return { ok: false, error: `While training wheels are on you can only trade broad funds: ${TRAINING_WHEELS.map(t => t.symbol).join(', ')}.`, portfolio: p };
  }
  if ((params.orderType === 'STOP_LOSS' || params.orderType === 'TAKE_PROFIT') && params.side !== 'SELL') {
    return { ok: false, error: 'Stop-Loss and Take-Profit orders protect shares you own (SELL side only).', portfolio: p };
  }
  if (params.side === 'BUY' && qty * trigger > p.cash) {
    return { ok: false, error: `That Limit BUY would cost ${fmtMoney(qty * trigger)} and you have ${fmtMoney(p.cash)}.`, portfolio: p };
  }
  if (params.side === 'SELL' && qty > (p.holdings[sym] || 0)) {
    return { ok: false, error: `You hold ${p.holdings[sym] || 0} shares of ${sym} — you cannot queue a sell for more than you own.`, portfolio: p };
  }

  const order: PendingOrder = {
    id: `o_${Date.now()}_${Math.floor(Math.random() * 1e6)}`,
    createdAt: Date.now(),
    side: params.side,
    orderType: params.orderType,
    symbol: sym,
    shares: qty,
    triggerPrice: trigger,
    reason: params.reason.trim(),
    ...(params.strategyTag ? { strategyTag: params.strategyTag } : {}),
  };

  const next = savePortfolio({
    ...p,
    pendingOrders: [order, ...(p.pendingOrders || [])],
  });
  return { ok: true, portfolio: next };
}

/** Cancel an open Limit, Stop-Loss, or Take-Profit order. */
export function cancelPendingOrder(p: PaperPortfolio, orderId: string): PaperPortfolio {
  return savePortfolio({
    ...p,
    pendingOrders: (p.pendingOrders || []).filter(o => o.id !== orderId),
  });
}

/**
 * Evaluate open pending orders against latest prices. Any triggered order executes into `trades`
 * using the same cash/holding invariants, and returns the updated portfolio + filled orders.
 */
export function evaluatePendingOrders(
  p: PaperPortfolio,
  prices: Record<string, number>,
): { portfolio: PaperPortfolio; filled: PendingOrder[] } {
  const pending = p.pendingOrders || [];
  if (pending.length === 0) return { portfolio: p, filled: [] };

  let current = p;
  const filled: PendingOrder[] = [];
  const remaining: PendingOrder[] = [];

  for (const o of pending) {
    const px = prices[o.symbol];
    if (!Number.isFinite(px) || px <= 0) { remaining.push(o); continue; }

    const triggered =
      (o.orderType === 'LIMIT' && o.side === 'BUY' && px <= o.triggerPrice) ||
      (o.orderType === 'LIMIT' && o.side === 'SELL' && px >= o.triggerPrice) ||
      (o.orderType === 'STOP_LOSS' && o.side === 'SELL' && px <= o.triggerPrice) ||
      (o.orderType === 'TAKE_PROFIT' && o.side === 'SELL' && px >= o.triggerPrice);

    if (!triggered) { remaining.push(o); continue; }

    const held = current.holdings[o.symbol] || 0;
    const execShares = o.side === 'SELL' ? Math.min(o.shares, held) : o.shares;
    if (execShares <= 0) continue; // already closed by sibling bracket

    const res = placeOrder(current, o.side, o.symbol, execShares, px, o.reason, {
      strategyTag: o.strategyTag,
      orderType: o.orderType,
    });
    if (res.ok) {
      current = res.portfolio;
      filled.push(o);
    } else {
      remaining.push(o);
    }
  }

  if (filled.length === 0) return { portfolio: p, filled: [] };
  const finalPortfolio = savePortfolio({ ...current, pendingOrders: remaining });
  return { portfolio: finalPortfolio, filled };
}

/** Attach a later reflection to a past trade — the review loop that makes this a lesson. */
export function reviewTrade(p: PaperPortfolio, tradeId: string, review: string): PaperPortfolio {
  return savePortfolio({ ...p, trades: p.trades.map(t => (t.id === tradeId ? { ...t, review: review.trim() } : t)) });
}

// ── Risk Math & Strategy Analytics ────────────────────────────────────────────
export interface PositionSizePlan {
  valid: boolean;
  riskDollars: number;
  riskPerShare: number;
  maxShares: number;
  positionCost: number;
  reward2R: number;
  reward3R: number;
}

/** Compute disciplined position size using the 1% Risk Rule: shares = floor(risk$ / (entry - stop)). */
export function computePositionSize(
  accountValue: number,
  riskPct: number,
  entryPrice: number,
  stopLossPrice: number,
): PositionSizePlan {
  if (accountValue <= 0 || riskPct <= 0 || entryPrice <= 0 || stopLossPrice <= 0 || stopLossPrice >= entryPrice) {
    return { valid: false, riskDollars: 0, riskPerShare: 0, maxShares: 0, positionCost: 0, reward2R: 0, reward3R: 0 };
  }
  const riskDollars = round2((accountValue * riskPct) / 100);
  const riskPerShare = round2(entryPrice - stopLossPrice);
  const byRisk = Math.floor(riskDollars / riskPerShare);
  const byCash = Math.floor(accountValue / entryPrice);
  const maxShares = Math.max(0, Math.min(byRisk, byCash));
  return {
    valid: maxShares > 0,
    riskDollars,
    riskPerShare,
    maxShares,
    positionCost: round2(maxShares * entryPrice),
    reward2R: round2(entryPrice + riskPerShare * 2),
    reward3R: round2(entryPrice + riskPerShare * 3),
  };
}

export interface StrategyStatRow {
  tag: StrategyTag;
  label: string;
  trades: number;
  reviewed: number;
  closedSells: number;
  wins: number;
  realizedPnL: number;
}

/** Break down journal activity and FIFO realized P&L by strategy tag so learners see what actually works for them. */
export function computeStrategyStats(trades: PaperTrade[]): StrategyStatRow[] {
  // Reverse newest-first array first so same-millisecond executions stay in exact FIFO order.
  const chronological = [...trades].reverse().sort((a, b) => a.at - b.at);
  const lots: Record<string, { shares: number; price: number }[]> = {};
  const map = new Map<StrategyTag, StrategyStatRow>();

  const ensure = (tag: StrategyTag): StrategyStatRow => {
    let row = map.get(tag);
    if (!row) {
      const meta = STRATEGY_TAGS.find(s => s.id === tag);
      row = { tag, label: meta?.label || 'General Practice', trades: 0, reviewed: 0, closedSells: 0, wins: 0, realizedPnL: 0 };
      map.set(tag, row);
    }
    return row;
  };

  for (const t of chronological) {
    const tag: StrategyTag = t.strategyTag || 'OTHER';
    const row = ensure(tag);
    row.trades += 1;
    if (t.review && t.review.trim().length > 0) row.reviewed += 1;

    if (t.side === 'BUY') {
      if (!lots[t.symbol]) lots[t.symbol] = [];
      lots[t.symbol].push({ shares: t.shares, price: t.price });
    } else if (t.side === 'SELL') {
      let rem = t.shares;
      let cost = 0;
      const queue = lots[t.symbol] || [];
      while (rem > 0 && queue.length > 0) {
        const head = queue[0];
        const take = Math.min(rem, head.shares);
        cost += take * head.price;
        head.shares -= take;
        rem -= take;
        if (head.shares <= 0) queue.shift();
      }
      const matchedShares = t.shares - rem;
      if (matchedShares > 0) {
        const pnl = matchedShares * t.price - cost;
        row.closedSells += 1;
        row.realizedPnL = round2(row.realizedPnL + pnl);
        if (pnl > 0) row.wins += 1;
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => b.trades - a.trades);
}

// ── Valuation ─────────────────────────────────────────────────────────────────
export interface PortfolioValuation {
  cash: number;
  positions: { symbol: string; shares: number; price: number; value: number; changePct: number; avgCost?: number; unrealizedPnL?: number }[];
  holdingsValue: number;
  total: number;
  /** Total return since opening, in percent. */
  returnPct: number;
  /** The benchmark's return over the same period, or null when unavailable. */
  benchmarkPct: number | null;
  /** Your return minus the benchmark's. Negative means the market did better without you. */
  vsBenchmarkPct: number | null;
}

/** Average remaining FIFO cost per share for held positions. */
function computeAvgCosts(trades: PaperTrade[]): Record<string, number> {
  const chronological = [...trades].reverse().sort((a, b) => a.at - b.at);
  const lots: Record<string, { shares: number; price: number }[]> = {};
  for (const t of chronological) {
    if (t.side === 'BUY') {
      if (!lots[t.symbol]) lots[t.symbol] = [];
      lots[t.symbol].push({ shares: t.shares, price: t.price });
    } else {
      let rem = t.shares;
      const q = lots[t.symbol] || [];
      while (rem > 0 && q.length > 0) {
        const take = Math.min(rem, q[0].shares);
        q[0].shares -= take;
        rem -= take;
        if (q[0].shares <= 0) q.shift();
      }
    }
  }
  const out: Record<string, number> = {};
  for (const [sym, q] of Object.entries(lots)) {
    const totSh = q.reduce((s, l) => s + l.shares, 0);
    if (totSh > 0) {
      const totCost = q.reduce((s, l) => s + l.shares * l.price, 0);
      out[sym] = round2(totCost / totSh);
    }
  }
  return out;
}

/**
 * Value the portfolio at live prices and compare it honestly against the benchmark.
 * Returns cash-only figures if quotes are unavailable, rather than failing.
 */
export async function valuePortfolio(p: PaperPortfolio): Promise<PortfolioValuation> {
  const symbols = Object.keys(p.holdings);
  const want = Array.from(new Set([...symbols, BENCHMARK]));
  let quotes: StockQuote[] = [];
  try { quotes = await fetchStockQuotes(want); } catch { quotes = []; }
  const bySymbol = Object.fromEntries(quotes.map(q => [q.symbol, q]));
  const avgCosts = computeAvgCosts(p.trades);

  const positions = symbols.map(s => {
    const q = bySymbol[s];
    const price = q?.price ?? 0;
    const shares = p.holdings[s];
    const avgCost = avgCosts[s];
    const unrealizedPnL = avgCost && price > 0 ? round2((price - avgCost) * shares) : undefined;
    return { symbol: s, shares, price, value: shares * price, changePct: q?.changePct ?? 0, avgCost, unrealizedPnL };
  });

  const holdingsValue = positions.reduce((n, x) => n + x.value, 0);
  const total = p.cash + holdingsValue;
  const returnPct = ((total - STARTING_CASH) / STARTING_CASH) * 100;

  const benchNow = bySymbol[BENCHMARK]?.price ?? null;
  const benchmarkPct = benchNow && p.benchmarkStart ? ((benchNow - p.benchmarkStart) / p.benchmarkStart) * 100 : null;

  return {
    cash: p.cash,
    positions,
    holdingsValue,
    total,
    returnPct: round2(returnPct),
    benchmarkPct: benchmarkPct === null ? null : round2(benchmarkPct),
    vsBenchmarkPct: benchmarkPct === null ? null : round2(returnPct - benchmarkPct),
  };
}

/**
 * Stamp the benchmark's opening price so later comparison is meaningful. Call once, when a
 * portfolio is first created — without it there is nothing honest to compare against.
 */
export async function stampBenchmarkStart(p: PaperPortfolio): Promise<PaperPortfolio> {
  if (p.benchmarkStart) return p;
  try {
    const [q] = await fetchStockQuotes([BENCHMARK]);
    if (q?.price) return savePortfolio({ ...p, benchmarkStart: q.price });
  } catch { /* leave unstamped; comparison degrades to null rather than lying */ }
  return p;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const round2 = (n: number) => Math.round(n * 100) / 100;
export const fmtMoney = (n: number) =>
  n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

// ── Educator view ─────────────────────────────────────────────────────────────
/**
 * Read one learner's portfolio from the CLOUD ONLY.
 *
 * Deliberately does not touch localStorage: `loadPortfolio` falls back to the local cache, which
 * on a teacher's device holds the TEACHER's portfolio. Using it to read a student would silently
 * show the teacher their own trades under the student's name — the kind of bug that destroys trust
 * in a gradebook. This function returns null when there is nothing in Firestore, which is the
 * honest answer for a student who has not opened a portfolio yet.
 */
export async function loadPortfolioCloud(uid: string): Promise<PaperPortfolio | null> {
  if (!uid || uid === 'guest') return null;
  try {
    const snap = await getDoc(doc(db, COLLECTION, uid));
    return snap.exists() ? (snap.data() as PaperPortfolio) : null;
  } catch { return null; }
}

/** What a teacher needs to see for one learner, without opening eight tabs. */
export interface ClassPortfolioRow {
  uid: string;
  /** Null when the learner has never opened a portfolio — shown as such, never as zero. */
  portfolio: PaperPortfolio | null;
  trades: number;
  /** Trades the learner has gone back and reviewed. The reflection loop is the actual lesson. */
  reviewed: number;
  /** Median characters of reasoning per trade — a rough but honest signal of effort. */
  medianReasonChars: number;
  /** Cash + holdings at the quoted prices passed in. */
  total: number | null;
  returnPct: number | null;
  /** Distinct symbols held. One holding across a whole term is a teachable pattern. */
  distinctHoldings: number;
}

/**
 * Build the class table in ONE quote fetch rather than one per student.
 *
 * Returns a row for every uid asked for, including learners with no portfolio, so a teacher sees
 * who has not started rather than a silently shorter list.
 */
export async function loadClassPortfolios(uids: string[]): Promise<{ rows: ClassPortfolioRow[]; benchmarkPct: number | null }> {
  const list = Array.from(new Set(uids.filter(Boolean)));
  const portfolios = await Promise.all(list.map(u => loadPortfolioCloud(u).catch(() => null)));

  const symbols = Array.from(new Set(portfolios.flatMap(p => (p ? Object.keys(p.holdings) : [])).concat(BENCHMARK)));
  let quotes: StockQuote[] = [];
  try { quotes = await fetchStockQuotes(symbols); } catch { quotes = []; }
  const price = Object.fromEntries(quotes.map(q => [q.symbol, q.price]));

  const rows: ClassPortfolioRow[] = list.map((uid, i) => {
    const p = portfolios[i];
    if (!p) {
      return { uid, portfolio: null, trades: 0, reviewed: 0, medianReasonChars: 0, total: null, returnPct: null, distinctHoldings: 0 };
    }
    const holdingsValue = (Object.entries(p.holdings) as [string, number][]).reduce((n, [s, sh]) => n + sh * (price[s] ?? 0), 0);
    const total = p.cash + holdingsValue;
    const lens = p.trades.map(t => t.reason.trim().length).sort((a, b) => a - b);
    return {
      uid,
      portfolio: p,
      trades: p.trades.length,
      reviewed: p.trades.filter(t => t.review && t.review.trim().length > 0).length,
      medianReasonChars: lens.length ? lens[Math.floor(lens.length / 2)] : 0,
      total: round2(total),
      returnPct: round2(((total - STARTING_CASH) / STARTING_CASH) * 100),
      distinctHoldings: Object.keys(p.holdings).length,
    };
  });

  // One benchmark figure for the whole class, using the earliest stamped start among those who
  // have one. Null rather than a guess when nobody has opened a portfolio.
  const starts = portfolios.filter((p): p is PaperPortfolio => !!p?.benchmarkStart).map(p => p.benchmarkStart!);
  const benchNow = price[BENCHMARK] ?? null;
  const earliest = starts.length ? starts[0] : null;
  const benchmarkPct = benchNow && earliest ? round2(((benchNow - earliest) / earliest) * 100) : null;

  return { rows, benchmarkPct };
}
