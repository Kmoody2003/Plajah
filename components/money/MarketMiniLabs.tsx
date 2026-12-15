/**
 * MarketMiniLabs — interactive, zero-dependency visual playgrounds for School of Money Strand 7
 * ("Markets, Wealth & Trading Playbook").
 *
 * Designed so a curious 10-year-old AND an adult beginner can feel how markets work in seconds:
 *   1. money-doors       — All the ways money works for you + Lemonade Stand analogies
 *   2. candlestick-tug   — Live Candlestick Tug-of-War scoreboard (Open/High/Low/Close)
 *   3. order-book        — Flea-Market Bid/Ask Order Book, Spread, Slippage & Limit vs. Market
 *   4. risk-expectancy   — 1% Seatbelt Position Sizer, Drawdown Trap & 50-Trade Expectancy Curve
 *   5. passive-vs-active — Tide vs. Skill Benchmark Visualizer + Online Trading Scam Spotter
 *
 * Education only — hypothetical illustrations, never stock picks or investment advice.
 */
import React, { useMemo, useState } from 'react';
import {
  Sparkles, ShieldAlert, ShieldCheck, RefreshCw,
  CheckCircle2, XCircle,
} from 'lucide-react';

export type MarketLabId =
  | 'money-doors'
  | 'candlestick-tug'
  | 'order-book'
  | 'risk-expectancy'
  | 'passive-vs-active';

export interface MarketLabMeta {
  id: MarketLabId;
  title: string;
  shortTitle: string;
  emoji: string;
  tagline: string;
  lessonId: string;
  accent: string;
}

export const MARKET_LAB_CATALOG: MarketLabMeta[] = [
  {
    id: 'money-doors',
    title: 'All the Ways Money Works for You',
    shortTitle: 'Ways Money Works',
    emoji: '🍋',
    tagline: 'Compare cash, savings, compounding, dividends, and trading + Lemonade Stand analogies.',
    lessonId: 'fl-mkt-1',
    accent: '#F59E0B',
  },
  {
    id: 'candlestick-tug',
    title: 'Candlestick Tug-of-War',
    shortTitle: 'Candlestick Lab',
    emoji: '🕯️',
    tagline: 'Drag Open, High, Low, and Close to watch buyers and sellers battle in real time.',
    lessonId: 'fl-mkt-2',
    accent: '#06D6A0',
  },
  {
    id: 'order-book',
    title: 'Flea-Market Order Book & Spread',
    shortTitle: 'Order Book',
    emoji: '🧾',
    tagline: 'Fire Market vs. Limit orders into a live Bid/Ask ladder and feel slippage firsthand.',
    lessonId: 'fl-mkt-4',
    accent: '#3B82F6',
  },
  {
    id: 'risk-expectancy',
    title: 'Seatbelt Sizer & Expectancy Lab',
    shortTitle: 'Risk & Edge Math',
    emoji: '🛡️',
    tagline: '1% Risk Calculator, the Loss Recovery Trap, and a 50-trade strategy edge simulator.',
    lessonId: 'fl-mkt-3',
    accent: '#A855F7',
  },
  {
    id: 'passive-vs-active',
    title: 'Tide vs. Skill & Scam Shield',
    shortTitle: 'Scam Shield',
    emoji: '🕵️',
    tagline: 'Spot the difference between a rising bull market and real skill — plus test your guru radar.',
    lessonId: 'fl-mkt-5',
    accent: '#F43F5E',
  },
];

const fmtUSD = (n: number) =>
  n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const fmtUSD2 = (n: number) =>
  n.toLocaleString(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });

// ──────────────────────────────────────────────────────────────────────────────
// LAB 1: All the Ways Money Works for You + Lemonade Stand Analogies
// ──────────────────────────────────────────────────────────────────────────────
const ANALOGIES = [
  {
    term: 'Stock (Share)',
    emoji: '🍋',
    oneLiner: 'Owning a real slice of a business.',
    story: 'Your friend starts a lemonade stand worth $500. You put in $50 to own 10%. If the stand grows into ten stands worth $5,000, your slice is now worth $500!',
  },
  {
    term: 'Bond (IOU)',
    emoji: '📜',
    oneLiner: 'Lending money in exchange for steady interest.',
    story: 'Instead of owning part of the stand, you lend $50 for a new juicer. They promise to return your $50 next year plus $3 interest — even if business is merely average.',
  },
  {
    term: 'ETF / Index Fund',
    emoji: '🧺',
    oneLiner: 'A variety snack pack of hundreds of companies.',
    story: 'What if rain ruins one lemonade stand? An index ETF holds tiny slices of 500 different businesses at once, so one bad stand can never wipe you out.',
  },
  {
    term: 'Dividend',
    emoji: '💵',
    oneLiner: 'Profit-sharing cash paid just for owning.',
    story: 'Every quarter, a mature profitable stand splits part of its extra cash among owners — say $1 per share — without you needing to sell your slice.',
  },
  {
    term: 'Active Trading',
    emoji: '🌊',
    oneLiner: 'Profiting from shorter price swings — higher effort & risk.',
    story: 'Instead of holding for years, swing and day traders buy temporary dips and sell rallies using strict risk rules. Much harder than it looks — always prove your rules virtually first.',
  },
];

function futureValue(start: number, monthly: number, annualRate: number, years: number): number {
  const r = annualRate / 12;
  const n = years * 12;
  if (Math.abs(r) < 1e-9) return start + monthly * n;
  const fvStart = start * Math.pow(1 + r, n);
  const fvContrib = monthly * ((Math.pow(1 + r, n) - 1) / r);
  return fvStart + fvContrib;
}

const MoneyDoorsLab: React.FC = () => {
  const [startCash, setStartCash] = useState(1000);
  const [monthly, setMonthly] = useState(100);
  const [years, setYears] = useState(20);
  const [openAnalogy, setOpenAnalogy] = useState(0);

  const contributed = startCash + monthly * 12 * years;
  const lanes = useMemo(() => {
    const mattressReal = futureValue(startCash, monthly, -0.025, years);
    const savings = futureValue(startCash, monthly, 0.04, years);
    const indexFund = futureValue(startCash, monthly, 0.08, years);
    const disciplinedCore = futureValue(startCash, monthly, 0.095, years);
    const undisciplined = Math.max(0, contributed * Math.pow(0.95, Math.min(years, 10)));
    return [
      { label: 'Cash Under Mattress (after ~2.5% inflation)', value: mattressReal, color: '#94A3B8', note: 'Nominal dollars sit still while groceries get pricier.' },
      { label: 'High-Yield Savings / Bonds (~4% interest)', value: savings, color: '#38BDF8', note: 'Steady, low stress — great for short-term goals.' },
      { label: 'Broad Index + Dividends (~8% historical avg)', value: indexFund, color: '#06D6A0', note: 'Low fees, tiny time needed — compounding does the lifting.' },
      { label: 'Core Index + Disciplined Active Skill (~9.5% illustration)', value: disciplinedCore, color: '#F59E0B', note: 'Hard to sustain — requires real edge & strict risk rules.' },
      { label: 'Undisciplined Overtrading (fees + emotional mistakes)', value: undisciplined, color: '#F87171', note: 'Chasing hype without a stop-loss shrinks capital fast.' },
    ];
  }, [startCash, monthly, years, contributed]);

  const maxVal = Math.max(...lanes.map(l => l.value), 1);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <div className="flex justify-between text-[11px] font-bold text-white/70">
            <span>Starting Amount</span>
            <span className="font-mono text-[#FCD34D]">{fmtUSD(startCash)}</span>
          </div>
          <input type="range" min={100} max={10000} step={100} value={startCash}
            onChange={e => setStartCash(Number(e.target.value))}
            className="mt-2 w-full accent-[#F59E0B]" />
        </label>
        <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <div className="flex justify-between text-[11px] font-bold text-white/70">
            <span>Added Every Month</span>
            <span className="font-mono text-[#FCD34D]">{fmtUSD(monthly)}/mo</span>
          </div>
          <input type="range" min={0} max={500} step={25} value={monthly}
            onChange={e => setMonthly(Number(e.target.value))}
            className="mt-2 w-full accent-[#F59E0B]" />
        </label>
        <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
          <div className="flex justify-between text-[11px] font-bold text-white/70">
            <span>Time Horizon</span>
            <span className="font-mono text-[#FCD34D]">{years} years</span>
          </div>
          <input type="range" min={1} max={35} step={1} value={years}
            onChange={e => setYears(Number(e.target.value))}
            className="mt-2 w-full accent-[#F59E0B]" />
        </label>
      </div>

      <div className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-white/75">Total You Put In Out-of-Pocket:</span>
          <span className="font-mono font-black text-white">{fmtUSD(contributed)}</span>
        </div>
        {lanes.map(lane => {
          const pct = Math.max(4, Math.round((lane.value / maxVal) * 100));
          const growth = lane.value - contributed;
          return (
            <div key={lane.label} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="font-bold text-white/85">{lane.label}</span>
                <span className="font-mono font-black tabular-nums" style={{ color: lane.color }}>
                  {fmtUSD(lane.value)}{' '}
                  <span className="text-[10px] font-normal text-white/45">
                    ({growth >= 0 ? '+' : ''}{fmtUSD(growth)})
                  </span>
                </span>
              </div>
              <div className="h-3 rounded-full bg-white/[0.07] overflow-hidden">
                <div className="h-full rounded-full transition-all duration-300" style={{ width: `${pct}%`, background: lane.color }} />
              </div>
              <p className="text-[11px] text-white/45">{lane.note}</p>
            </div>
          );
        })}
        <p className="pt-1 text-[10px] text-white/35 italic">
          Hypothetical educational math only — real markets fluctuate up and down every year and never guarantee a fixed return.
        </p>
      </div>

      {/* Lemonade Stand Analogy Cards */}
      <div>
        <p className="text-[10px] font-black uppercase tracking-widest text-[#FCD34D] mb-2">
          Lemonade Stand Translator (Tap any card)
        </p>
        <div className="flex flex-wrap gap-2 mb-3">
          {ANALOGIES.map((a, idx) => (
            <button
              key={a.term}
              onClick={() => setOpenAnalogy(idx)}
              className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
                openAnalogy === idx
                  ? 'bg-[#F59E0B] text-black'
                  : 'border border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
              }`}
            >
              {a.emoji} {a.term}
            </button>
          ))}
        </div>
        <div className="rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-4">
          <p className="text-sm font-black text-white">
            {ANALOGIES[openAnalogy].emoji} {ANALOGIES[openAnalogy].term} —{' '}
            <span className="text-[#FCD34D]">{ANALOGIES[openAnalogy].oneLiner}</span>
          </p>
          <p className="mt-1.5 text-xs leading-relaxed text-white/80">
            {ANALOGIES[openAnalogy].story}
          </p>
        </div>
      </div>
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// LAB 2: Candlestick Tug-of-War Playground
// ──────────────────────────────────────────────────────────────────────────────
const CANDLE_PRESETS = [
  { name: 'Buyer Victory', open: 94, high: 108, low: 93, close: 107 },
  { name: 'Hammer Bounce', open: 102, high: 105, low: 88, close: 104 },
  { name: 'Shooting Star', open: 96, high: 112, low: 94, close: 95 },
  { name: 'Seller Push', open: 107, high: 108, low: 91, close: 92 },
  { name: 'Doji Tie', open: 100, high: 109, low: 91, close: 100 },
];

const CandlestickTugLab: React.FC = () => {
  const [open, setOpen] = useState(96);
  const [close, setClose] = useState(105);
  const [high, setHigh] = useState(108);
  const [low, setLow] = useState(91);

  const safeHigh = Math.max(high, open, close);
  const safeLow = Math.min(low, open, close);
  const bullish = close > open;
  const tie = close === open;
  const color = tie ? '#F59E0B' : bullish ? '#06D6A0' : '#F87171';

  const range = Math.max(safeHigh - safeLow, 1);
  const body = Math.abs(close - open);
  const upperWick = safeHigh - Math.max(open, close);
  const lowerWick = Math.min(open, close) - safeLow;

  // Buyer strength score 0–100 based on where close finished inside the round's total range
  const buyerPower = Math.round(((close - safeLow) / range) * 100);

  const story = useMemo(() => {
    if (body <= range * 0.12) {
      return 'Deadlock (Doji): Buyers and sellers fought back and forth across the whole range, but finished right back where they started. Indecision — watch the next candle to see who breaks the tie.';
    }
    if (lowerWick > body * 1.4 && close >= (safeHigh + safeLow) / 2) {
      return `Hammer / Floor Defense: Sellers shoved the price all the way down to $${safeLow}, but buyers flooded in and pushed it back to $${close}. That long lower wick is a footprint of buyers defending support!`;
    }
    if (upperWick > body * 1.4 && close <= (safeHigh + safeLow) / 2) {
      return `Shooting Star / Ceiling Rejection: Buyers pushed up to $${safeHigh}, hit a wall of sellers, and got knocked back to $${close}. That tall upper wick warns of resistance overhead.`;
    }
    if (bullish) {
      return `Strong Buyer Round: Price opened at $${open} and finished higher at $${close} (+${(((close - open) / open) * 100).toFixed(1)}%). Buyers stayed in control through the close.`;
    }
    return `Strong Seller Round: Price opened at $${open} and slid down to $${close} (${(((close - open) / open) * 100).toFixed(1)}%). Sellers kept pressure on all round.`;
  }, [body, range, lowerWick, upperWick, close, open, safeHigh, safeLow, bullish]);

  // SVG coordinate map (price 80..120 → y 190..20)
  const yOf = (p: number) => 190 - ((p - 80) / 40) * 170;
  const topBody = yOf(Math.max(open, close));
  const botBody = yOf(Math.min(open, close));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {CANDLE_PRESETS.map(pr => (
          <button
            key={pr.name}
            onClick={() => { setOpen(pr.open); setHigh(pr.high); setLow(pr.low); setClose(pr.close); }}
            className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11px] font-bold text-white/75 hover:border-[#06D6A0]/60 hover:text-white transition-all"
          >
            {pr.name}
          </button>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-[220px_1fr] items-center">
        {/* Live SVG Candle */}
        <div className="rounded-2xl border border-white/10 bg-black/40 p-3 flex flex-col items-center">
          <svg viewBox="0 0 210 210" className="w-full max-w-[200px] h-[200px]">
            {[85, 95, 105, 115].map(g => (
              <g key={g}>
                <line x1={28} y1={yOf(g)} x2={195} y2={yOf(g)} stroke="rgba(255,255,255,0.07)" strokeDasharray="3 3" />
                <text x={4} y={yOf(g) + 3} fill="rgba(255,255,255,0.35)" fontSize="9" fontFamily="monospace">${g}</text>
              </g>
            ))}
            {/* Wick */}
            <line x1={100} y1={yOf(safeHigh)} x2={100} y2={yOf(safeLow)} stroke={color} strokeWidth={3} strokeLinecap="round" />
            {/* Body */}
            <rect
              x={78}
              y={topBody}
              width={44}
              height={Math.max(botBody - topBody, 4)}
              rx={4}
              fill={color}
            />
            {/* Labels */}
            <text x={132} y={yOf(safeHigh) + 3} fill="#fff" fontSize="9" fontFamily="monospace">High ${safeHigh}</text>
            <text x={132} y={yOf(safeLow) + 3} fill="#fff" fontSize="9" fontFamily="monospace">Low ${safeLow}</text>
            <text x={132} y={yOf(close) + 3} fill={color} fontSize="9" fontWeight="bold" fontFamily="monospace">Close ${close}</text>
          </svg>
          <span className="text-[10px] font-black uppercase tracking-widest mt-1" style={{ color }}>
            {tie ? 'Tie (Doji)' : bullish ? 'Green · Buyers Won' : 'Red · Sellers Won'}
          </span>
        </div>

        {/* Sliders + Tug of War */}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { k: 'Open', v: open, set: (n: number) => { setOpen(n); if (n > high) setHigh(n); if (n < low) setLow(n); } },
              { k: 'Close', v: close, set: (n: number) => { setClose(n); if (n > high) setHigh(n); if (n < low) setLow(n); } },
              { k: 'High (Peak)', v: safeHigh, set: (n: number) => setHigh(Math.max(n, open, close)) },
              { k: 'Low (Dip)', v: safeLow, set: (n: number) => setLow(Math.min(n, open, close)) },
            ].map(s => (
              <label key={s.k} className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
                <div className="flex justify-between text-[11px] font-bold text-white/70">
                  <span>{s.k}</span>
                  <span className="font-mono text-white">${s.v}</span>
                </div>
                <input type="range" min={82} max={118} value={s.v} onChange={e => s.set(Number(e.target.value))}
                  className="mt-1.5 w-full accent-[#06D6A0]" />
              </label>
            ))}
          </div>

          {/* Tug of War Meter */}
          <div className="rounded-xl border border-white/10 bg-black/30 p-3">
            <div className="flex justify-between text-[10px] font-black uppercase tracking-wider mb-1.5">
              <span className="text-[#06D6A0]">Buyers {buyerPower}%</span>
              <span className="text-white/45">Round Control</span>
              <span className="text-[#F87171]">Sellers {100 - buyerPower}%</span>
            </div>
            <div className="h-2.5 rounded-full bg-[#F87171]/60 overflow-hidden">
              <div className="h-full bg-[#06D6A0] transition-all duration-200" style={{ width: `${buyerPower}%` }} />
            </div>
          </div>

          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-xs leading-relaxed text-white/80">
            <span className="font-black text-white">Plain-English Read: </span>{story}
          </div>
        </div>
      </div>
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// LAB 3: Flea-Market Order Book, Spread & Slippage
// ──────────────────────────────────────────────────────────────────────────────
interface BookLevel { price: number; shares: number; mine?: boolean }

function makeBook(liquid: boolean): { bids: BookLevel[]; asks: BookLevel[] } {
  if (liquid) {
    return {
      asks: [
        { price: 50.08, shares: 90 },
        { price: 50.06, shares: 70 },
        { price: 50.04, shares: 55 },
        { price: 50.02, shares: 40 },
      ],
      bids: [
        { price: 50.00, shares: 45 },
        { price: 49.98, shares: 60 },
        { price: 49.96, shares: 80 },
        { price: 49.94, shares: 100 },
      ],
    };
  }
  return {
    asks: [
      { price: 52.10, shares: 35 },
      { price: 51.40, shares: 30 },
      { price: 50.90, shares: 25 },
      { price: 50.45, shares: 20 },
    ],
    bids: [
      { price: 49.65, shares: 20 },
      { price: 49.10, shares: 25 },
      { price: 48.50, shares: 30 },
      { price: 47.80, shares: 40 },
    ],
  };
}

const OrderBookLab: React.FC = () => {
  const [liquid, setLiquid] = useState(true);
  const [book, setBook] = useState(() => makeBook(true));
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [qty, setQty] = useState(60);
  const [limitPrice, setLimitPrice] = useState('49.98');
  const [resultMsg, setResultMsg] = useState<string>(
    'Try buying 60 shares with a Market Order on High Liquidity, then switch to Low Liquidity and watch slippage jump!'
  );

  const reset = (isLiquid: boolean) => {
    setLiquid(isLiquid);
    setBook(makeBook(isLiquid));
    setLimitPrice(isLiquid ? '49.98' : '49.60');
    setResultMsg(isLiquid
      ? 'High Liquidity loaded (like SPY or AAPL): tight $0.02 spread and deep waiting orders.'
      : 'Low Liquidity loaded (like a tiny thinly traded stock): wide $0.80 spread — Market Orders eat up levels fast!');
  };

  const bestAsk = book.asks.length ? Math.min(...book.asks.map(a => a.price)) : 50;
  const bestBid = book.bids.length ? Math.max(...book.bids.map(b => b.price)) : 50;
  const spread = Math.max(0, bestAsk - bestBid);
  const midpoint = (bestAsk + bestBid) / 2;

  const fireOrder = () => {
    const shares = Math.max(1, Math.min(200, Math.floor(qty)));
    if (orderType === 'LIMIT') {
      const lp = Number(limitPrice);
      if (!Number.isFinite(lp) || lp <= 0) return;
      if (side === 'BUY' && lp < bestAsk) {
        const nextBids = [...book.bids, { price: lp, shares, mine: true }].sort((a, b) => b.price - a.price).slice(0, 6);
        setBook({ ...book, bids: nextBids });
        setResultMsg(`Limit BUY of ${shares} @ ${fmtUSD2(lp)} parked on the Bid ladder! Zero slippage — you only fill if a seller agrees to drop to your price.`);
        return;
      }
      if (side === 'SELL' && lp > bestBid) {
        const nextAsks = [...book.asks, { price: lp, shares, mine: true }].sort((a, b) => b.price - a.price).slice(-6);
        setBook({ ...book, asks: nextAsks });
        setResultMsg(`Limit SELL of ${shares} @ ${fmtUSD2(lp)} parked on the Ask ladder! You wait for a buyer willing to pay your price.`);
        return;
      }
    }

    // Market order (or marketable limit) walks the opposite side of the book
    if (side === 'BUY') {
      const sortedAsks = [...book.asks].sort((a, b) => a.price - b.price);
      let rem = shares;
      let spent = 0;
      let filled = 0;
      const leftover: BookLevel[] = [];
      for (const lvl of sortedAsks) {
        if (rem <= 0) { leftover.push(lvl); continue; }
        const take = Math.min(rem, lvl.shares);
        spent += take * lvl.price;
        filled += take;
        rem -= take;
        if (lvl.shares - take > 0) leftover.push({ ...lvl, shares: lvl.shares - take });
      }
      if (filled === 0) { setResultMsg('Order book asks are empty — click Reset Book.'); return; }
      const avg = spent / filled;
      const slip = avg - midpoint;
      setBook({ ...book, asks: leftover.sort((a, b) => b.price - a.price) });
      setResultMsg(`Market BUY filled ${filled} shares at avg ${fmtUSD2(avg)} (cost ${fmtUSD2(spent)}). You paid ${fmtUSD2(slip)}/share above the midpoint — that's spread + slippage!`);
    } else {
      const sortedBids = [...book.bids].sort((a, b) => b.price - a.price);
      let rem = shares;
      let earned = 0;
      let filled = 0;
      const leftover: BookLevel[] = [];
      for (const lvl of sortedBids) {
        if (rem <= 0) { leftover.push(lvl); continue; }
        const take = Math.min(rem, lvl.shares);
        earned += take * lvl.price;
        filled += take;
        rem -= take;
        if (lvl.shares - take > 0) leftover.push({ ...lvl, shares: lvl.shares - take });
      }
      if (filled === 0) { setResultMsg('Order book bids are empty — click Reset Book.'); return; }
      const avg = earned / filled;
      const slip = midpoint - avg;
      setBook({ ...book, bids: leftover.sort((a, b) => b.price - a.price) });
      setResultMsg(`Market SELL filled ${filled} shares at avg ${fmtUSD2(avg)} (proceeds ${fmtUSD2(earned)}). You received ${fmtUSD2(slip)}/share below midpoint because you demanded instant exit.`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <button onClick={() => reset(true)}
            className={`rounded-full px-3 py-1.5 text-xs font-bold ${liquid ? 'bg-[#3B82F6] text-white' : 'bg-white/[0.05] text-white/60'}`}>
            High Liquidity (Busy Market)
          </button>
          <button onClick={() => reset(false)}
            className={`rounded-full px-3 py-1.5 text-xs font-bold ${!liquid ? 'bg-[#F59E0B] text-black' : 'bg-white/[0.05] text-white/60'}`}>
            Low Liquidity (Quiet Stock)
          </button>
        </div>
        <button onClick={() => reset(liquid)} className="inline-flex items-center gap-1 rounded-full border border-white/10 px-3 py-1 text-[11px] font-bold text-white/60 hover:text-white">
          <RefreshCw size={11} /> Reset Book
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Ladder */}
        <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5 space-y-1.5 font-mono text-xs">
          <div className="flex justify-between text-[10px] font-sans font-black uppercase tracking-wider text-white/40 pb-1">
            <span>Sellers Asking (Ask)</span>
            <span>Shares Waiting</span>
          </div>
          {book.asks.map((a, i) => (
            <div key={`a-${i}`} className="relative flex justify-between px-2 py-1 rounded-lg overflow-hidden">
              <div className="absolute inset-y-0 right-0 bg-[#F87171]/18" style={{ width: `${Math.min(100, a.shares)}%` }} />
              <span className="relative text-[#F87171] font-bold">
                {fmtUSD2(a.price)} {a.mine && <span className="ml-1 rounded bg-white/20 px-1 text-[9px] text-white">YOU</span>}
              </span>
              <span className="relative text-white/75">{a.shares}</span>
            </div>
          ))}

          <div className="my-2 rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1.5 text-center font-sans text-[11px]">
            <span className="text-white/50">Spread: </span>
            <span className="font-mono font-black text-[#FCD34D]">{fmtUSD2(spread)}</span>
            <span className="text-white/40"> ({((spread / midpoint) * 100).toFixed(2)}%)</span>
          </div>

          <div className="flex justify-between text-[10px] font-sans font-black uppercase tracking-wider text-white/40 pb-1">
            <span>Buyers Offering (Bid)</span>
            <span>Shares Waiting</span>
          </div>
          {book.bids.map((b, i) => (
            <div key={`b-${i}`} className="relative flex justify-between px-2 py-1 rounded-lg overflow-hidden">
              <div className="absolute inset-y-0 right-0 bg-[#06D6A0]/18" style={{ width: `${Math.min(100, b.shares)}%` }} />
              <span className="relative text-[#06D6A0] font-bold">
                {fmtUSD2(b.price)} {b.mine && <span className="ml-1 rounded bg-white/20 px-1 text-[9px] text-white">YOU</span>}
              </span>
              <span className="relative text-white/75">{b.shares}</span>
            </div>
          ))}
        </div>

        {/* Order Controls */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {(['BUY', 'SELL'] as const).map(s => (
                <button key={s} onClick={() => setSide(s)}
                  className="h-9 rounded-xl text-xs font-black uppercase"
                  style={{
                    background: side === s ? (s === 'BUY' ? '#06D6A0' : '#F87171') : 'rgba(255,255,255,0.06)',
                    color: side === s ? '#041b14' : 'rgba(255,255,255,0.6)',
                  }}>
                  {s}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['MARKET', 'LIMIT'] as const).map(t => (
                <button key={t} onClick={() => setOrderType(t)}
                  className={`h-9 rounded-xl text-xs font-bold ${orderType === t ? 'bg-[#3B82F6] text-white' : 'bg-white/[0.06] text-white/60'}`}>
                  {t === 'MARKET' ? 'Market (Instant)' : 'Limit (My Price)'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] text-white/60">
                Shares
                <input type="number" min={5} max={200} value={qty} onChange={e => setQty(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white font-mono" />
              </label>
              {orderType === 'LIMIT' && (
                <label className="text-[11px] text-white/60">
                  Limit Price ($)
                  <input type="number" step="0.02" value={limitPrice} onChange={e => setLimitPrice(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white font-mono" />
                </label>
              )}
            </div>
            <button onClick={fireOrder}
              className="w-full rounded-xl bg-white py-2.5 text-xs font-black uppercase tracking-wider text-black hover:bg-[#FCD34D] transition-colors">
              Simulate {orderType} {side} ({qty} sh)
            </button>
          </div>

          <div className="rounded-xl border border-[#3B82F6]/30 bg-[#3B82F6]/10 p-3 text-xs leading-relaxed text-white/85">
            {resultMsg}
          </div>
        </div>
      </div>
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// LAB 4: 1% Seatbelt Sizer + Drawdown Trap + 50-Trade Expectancy Curve
// ──────────────────────────────────────────────────────────────────────────────
function runSim(winRatePct: number, rewardR: number, seed: number): { curve: number[]; maxLoseStreak: number; wins: number } {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  let equity = 10000;
  const curve = [equity];
  let streak = 0;
  let maxLoseStreak = 0;
  let wins = 0;
  for (let i = 0; i < 50; i++) {
    const risk = equity * 0.01; // strict 1% risk per trade
    if (rand() * 100 < winRatePct) {
      equity += risk * rewardR;
      wins++;
      streak = 0;
    } else {
      equity -= risk;
      streak++;
      if (streak > maxLoseStreak) maxLoseStreak = streak;
    }
    curve.push(Math.round(equity));
  }
  return { curve, maxLoseStreak, wins };
}

const RiskExpectancyLab: React.FC = () => {
  const [sub, setSub] = useState<'SIZER' | 'DRAWDOWN' | 'EXPECTANCY'>('SIZER');
  // Sizer
  const [account, setAccount] = useState(10000);
  const [riskPct, setRiskPct] = useState(1);
  const [entry, setEntry] = useState(50);
  const [stop, setStop] = useState(48);
  // Drawdown
  const [lossPct, setLossPct] = useState(50);
  // Expectancy
  const [winRate, setWinRate] = useState(45);
  const [rewardR, setRewardR] = useState(2.0);
  const [seed, setSeed] = useState(42);

  const riskDollars = (account * riskPct) / 100;
  const riskPerShare = Math.max(0.01, entry - stop);
  const safeShares = entry > stop ? Math.floor(riskDollars / riskPerShare) : 0;
  const posCost = safeShares * entry;
  const target2R = entry + riskPerShare * 2;
  const target3R = entry + riskPerShare * 3;

  const recoveryNeeded = (lossPct / (100 - lossPct)) * 100;
  const expectancyR = (winRate / 100) * rewardR - ((100 - winRate) / 100) * 1;
  const sim = useMemo(() => runSim(winRate, rewardR, seed), [winRate, rewardR, seed]);
  const simMin = Math.min(...sim.curve, 9000);
  const simMax = Math.max(...sim.curve, 11000);
  const simPath = sim.curve
    .map((v, i) => {
      const x = 10 + (i / 50) * 340;
      const y = 110 - ((v - simMin) / Math.max(1, simMax - simMin)) * 96;
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const endEq = sim.curve[sim.curve.length - 1];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'SIZER', label: '1% Seatbelt Sizer' },
          { id: 'DRAWDOWN', label: 'Loss Recovery Trap' },
          { id: 'EXPECTANCY', label: '50-Trade Edge Simulator' },
        ].map(t => (
          <button key={t.id} onClick={() => setSub(t.id as any)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-black ${sub === t.id ? 'bg-[#A855F7] text-white' : 'bg-white/[0.06] text-white/60 hover:text-white'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {sub === 'SIZER' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[11px] text-white/65">
              Account ($)
              <input type="number" min={500} step={500} value={account} onChange={e => setAccount(Math.max(100, Number(e.target.value)))}
                className="mt-1 w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-sm font-mono text-white" />
            </label>
            <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[11px] text-white/65">
              Max Risk ({riskPct}%)
              <input type="range" min={0.5} max={5} step={0.5} value={riskPct} onChange={e => setRiskPct(Number(e.target.value))}
                className="mt-3 w-full accent-[#A855F7]" />
            </label>
            <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[11px] text-white/65">
              Entry Price ($)
              <input type="number" min={1} step={0.5} value={entry} onChange={e => setEntry(Number(e.target.value))}
                className="mt-1 w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-sm font-mono text-white" />
            </label>
            <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-[11px] text-white/65">
              Stop-Loss ($)
              <input type="number" min={0.5} step={0.5} value={stop} onChange={e => setStop(Number(e.target.value))}
                className="mt-1 w-full rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-sm font-mono text-white" />
            </label>
          </div>

          {entry <= stop ? (
            <p className="rounded-xl bg-red-500/10 border border-red-500/30 p-3 text-xs text-red-300">
              For a long (buy) trade, your Stop-Loss seatbelt must sit below your Entry Price.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#A855F7]/40 bg-[#A855F7]/15 p-3">
                <p className="text-[10px] font-black uppercase text-white/55">Safe Share Count</p>
                <p className="mt-1 text-2xl font-black font-mono text-white">{safeShares} sh</p>
                <p className="text-[10px] text-white/50">Position cost: {fmtUSD(posCost)}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-[10px] font-black uppercase text-white/55">Max Loss If Stopped</p>
                <p className="mt-1 text-2xl font-black font-mono text-[#F87171]">-{fmtUSD2(riskDollars)}</p>
                <p className="text-[10px] text-white/50">{fmtUSD2(riskPerShare)} risk / share</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-[10px] font-black uppercase text-white/55">2:1 Target (+2R)</p>
                <p className="mt-1 text-2xl font-black font-mono text-[#06D6A0]">{fmtUSD2(target2R)}</p>
                <p className="text-[10px] text-white/50">+{fmtUSD(safeShares * riskPerShare * 2)} profit</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-[10px] font-black uppercase text-white/55">3:1 Target (+3R)</p>
                <p className="mt-1 text-2xl font-black font-mono text-[#FCD34D]">{fmtUSD2(target3R)}</p>
                <p className="text-[10px] text-white/50">+{fmtUSD(safeShares * riskPerShare * 3)} profit</p>
              </div>
            </div>
          )}
        </div>
      )}

      {sub === 'DRAWDOWN' && (
        <div className="space-y-4 rounded-2xl border border-white/10 bg-black/30 p-4">
          <label className="block">
            <div className="flex justify-between text-xs font-bold text-white/80">
              <span>If your account drops by...</span>
              <span className="font-mono text-[#F87171]">-{lossPct}%</span>
            </div>
            <input type="range" min={5} max={90} step={5} value={lossPct} onChange={e => setLossPct(Number(e.target.value))}
              className="mt-2 w-full accent-[#F87171]" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#F87171]/30 bg-[#F87171]/10 p-3.5">
              <p className="text-[10px] font-black uppercase text-white/55">Remaining from $10,000</p>
              <p className="mt-1 text-2xl font-black font-mono text-[#F87171]">{fmtUSD(10000 * (1 - lossPct / 100))}</p>
            </div>
            <div className="rounded-xl border border-[#FCD34D]/30 bg-[#FCD34D]/10 p-3.5">
              <p className="text-[10px] font-black uppercase text-white/55">Gain Required Just to Break Even</p>
              <p className="mt-1 text-2xl font-black font-mono text-[#FCD34D]">+{recoveryNeeded.toFixed(1)}%</p>
            </div>
          </div>
          <p className="text-xs text-white/70 leading-relaxed">
            Small losses are easy to climb out of (a 10% dip only needs +11.1%). Huge losses become vertical cliffs — protecting your downside always beats swinging for home runs.
          </p>
        </div>
      )}

      {sub === 'EXPECTANCY' && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex justify-between text-xs font-bold">
                <span className="text-white/75">Win Rate</span>
                <span className="font-mono text-[#06D6A0]">{winRate}%</span>
              </div>
              <input type="range" min={20} max={80} step={5} value={winRate} onChange={e => setWinRate(Number(e.target.value))}
                className="mt-2 w-full accent-[#06D6A0]" />
            </label>
            <label className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex justify-between text-xs font-bold">
                <span className="text-white/75">Avg Win vs. 1R Risk</span>
                <span className="font-mono text-[#FCD34D]">{rewardR.toFixed(1)} : 1</span>
              </div>
              <input type="range" min={0.5} max={4} step={0.25} value={rewardR} onChange={e => setRewardR(Number(e.target.value))}
                className="mt-2 w-full accent-[#F59E0B]" />
            </label>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-xs">
                <span className="text-white/50">Math Edge (Expectancy): </span>
                <span className="font-mono font-black" style={{ color: expectancyR >= 0 ? '#06D6A0' : '#F87171' }}>
                  {expectancyR >= 0 ? '+' : ''}{expectancyR.toFixed(2)}R per trade
                </span>
              </div>
              <button onClick={() => setSeed(s => s + 17)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-white hover:bg-white/20">
                <RefreshCw size={11} /> Re-run 50 Trades
              </button>
            </div>
            <svg viewBox="0 0 360 120" className="w-full h-32">
              <line x1={10} y1={110 - ((10000 - simMin) / Math.max(1, simMax - simMin)) * 96} x2={350} y2={110 - ((10000 - simMin) / Math.max(1, simMax - simMin)) * 96}
                stroke="rgba(255,255,255,0.18)" strokeDasharray="4 4" />
              <path d={simPath} fill="none" stroke={endEq >= 10000 ? '#06D6A0' : '#F87171'} strokeWidth={2.5} />
            </svg>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-[11px] text-white/65">
              <span>50-trade finish: <strong className="font-mono text-white">{fmtUSD(endEq)}</strong></span>
              <span>Wins: <strong className="font-mono text-white">{sim.wins}/50</strong></span>
              <span>Longest losing streak: <strong className="font-mono text-[#FCD34D]">{sim.maxLoseStreak} in a row</strong></span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// LAB 5: Tide vs. Skill & Online Scam Spotter
// ──────────────────────────────────────────────────────────────────────────────
const SCAM_CARDS = [
  {
    id: 's1',
    post: '🔥 "Made $4,800 before breakfast from my phone! Join my VIP alert room before midnight — 95% win rate GUARANTEED. Link in bio!"',
    isScam: true,
    why: 'Three classic red flags: guaranteed win rate (impossible in real markets), cropped/unverified profit flex, and midnight countdown urgency.',
  },
  {
    id: 's2',
    post: '📘 "Here is how a VWAP pullback works, why it fails on choppy days, and how I size a 1% stop-loss so one wrong call never hurts. Test it in paper trading first."',
    isScam: false,
    why: 'Honest education: teaches a concept, names when it fails, emphasizes risk limits, and tells you to verify with virtual money rather than buying alerts.',
  },
  {
    id: 's3',
    post: '🚀 "HUGE NEWS! Small $0.40 stock about to 10x at 9:30 AM! Buy right at the bell before everyone else finds out!"',
    isScam: true,
    why: 'Textbook pump-and-dump: promoters buy thinly traded penny stocks early, hype followers to pile in at the open, and dump their shares onto the crowd.',
  },
  {
    id: 's4',
    post: '📊 "My 6-month active journal returned +11%, while holding VOO returned +16% over the same stretch. Reviewing where I overtraded in May."',
    isScam: false,
    why: 'Transparent benchmarking: comparing results honestly against an index and examining mistakes is the hallmark of genuine learning.',
  },
];

const PassiveVsActiveLab: React.FC = () => {
  const [marketReturn, setMarketReturn] = useState(18);
  const [tradeCount, setTradeCount] = useState(120);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});

  // Illustrative friction: ~0.08% spread/slippage per round-trip trade
  const frictionDrag = tradeCount * 0.08;
  const activeGross = marketReturn * 0.92;
  const activeNet = activeGross - frictionDrag;

  return (
    <div className="space-y-5">
      {/* Tide vs Skill */}
      <div className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-3">
        <p className="text-xs font-black uppercase tracking-wider text-white/75">
          Part 1 · The "Rising Tide" Reality Check
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-[11px] text-white/65">
            Overall S&amp;P 500 Year Return: <strong className="font-mono text-[#06D6A0]">{marketReturn >= 0 ? '+' : ''}{marketReturn}%</strong>
            <input type="range" min={-15} max={28} value={marketReturn} onChange={e => setMarketReturn(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#06D6A0]" />
          </label>
          <label className="text-[11px] text-white/65">
            Active Round-Trip Trades Placed: <strong className="font-mono text-[#FCD34D]">{tradeCount}</strong>
            <input type="range" min={10} max={250} step={10} value={tradeCount} onChange={e => setTradeCount(Number(e.target.value))}
              className="mt-1.5 w-full accent-[#F59E0B]" />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 text-xs">
          <div className="rounded-xl border border-[#06D6A0]/30 bg-[#06D6A0]/10 p-3">
            <p className="text-[10px] font-black uppercase text-white/55">1 Trade · Hold Broad Index (VOO)</p>
            <p className="mt-1 text-xl font-black font-mono text-[#06D6A0]">{marketReturn >= 0 ? '+' : ''}{marketReturn.toFixed(1)}%</p>
            <p className="text-[11px] text-white/55">~0% spread drag · minutes of effort</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
            <p className="text-[10px] font-black uppercase text-white/55">{tradeCount} Active Trades (after ~{frictionDrag.toFixed(1)}% spread/slippage)</p>
            <p className="mt-1 text-xl font-black font-mono" style={{ color: activeNet >= marketReturn ? '#06D6A0' : '#F87171' }}>
              {activeNet >= 0 ? '+' : ''}{activeNet.toFixed(1)}%
            </p>
            <p className="text-[11px] text-white/55">
              {activeNet > 0 && activeNet < marketReturn
                ? `Green number, yet ${(marketReturn - activeNet).toFixed(1)}% behind simply holding VOO!`
                : 'Notice how trading frequency adds quiet friction every round-trip.'}
            </p>
          </div>
        </div>
      </div>

      {/* Scam Spotter */}
      <div className="space-y-2.5">
        <p className="text-xs font-black uppercase tracking-wider text-[#F43F5E] flex items-center gap-1.5">
          <ShieldAlert size={14} /> Part 2 · Online Guru Scam Spotter
        </p>
        {SCAM_CARDS.map(card => {
          const picked = answers[card.id];
          const answered = picked !== undefined;
          const correct = picked === card.isScam;
          return (
            <div key={card.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3.5">
              <p className="text-xs leading-relaxed text-white/90">{card.post}</p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button onClick={() => setAnswers(a => ({ ...a, [card.id]: true }))}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold transition-all ${
                    picked === true ? 'bg-[#F43F5E] text-white' : 'bg-white/[0.06] text-white/65 hover:text-white'
                  }`}>
                  🚩 Red Flag / Hype
                </button>
                <button onClick={() => setAnswers(a => ({ ...a, [card.id]: false }))}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold transition-all ${
                    picked === false ? 'bg-[#06D6A0] text-black' : 'bg-white/[0.06] text-white/65 hover:text-white'
                  }`}>
                  ✅ Honest Education
                </button>
              </div>
              {answered && (
                <div className={`mt-2.5 flex items-start gap-2 rounded-xl p-2.5 text-[11.5px] leading-relaxed ${
                  correct ? 'bg-[#06D6A0]/12 text-[#A7F3D0]' : 'bg-red-500/12 text-red-200'
                }`}>
                  {correct ? <CheckCircle2 size={14} className="shrink-0 mt-0.5" /> : <XCircle size={14} className="shrink-0 mt-0.5" />}
                  <span><strong>{correct ? 'Spot on! ' : 'Watch closer: '}</strong>{card.why}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// Single Inline Lab Wrapper (used inside SchoolView LessonReader)
// ──────────────────────────────────────────────────────────────────────────────
export const MarketMiniLab: React.FC<{ id: MarketLabId; compact?: boolean }> = ({ id }) => {
  const meta = MARKET_LAB_CATALOG.find(m => m.id === id) || MARKET_LAB_CATALOG[0];
  return (
    <div className="mt-7 rounded-3xl border border-white/15 bg-gradient-to-br from-white/[0.05] to-black/30 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.25em] flex items-center gap-1.5" style={{ color: meta.accent }}>
            <Sparkles size={12} /> Interactive Visual Lab
          </p>
          <h3 className="mt-1 text-lg font-black text-white">
            {meta.emoji} {meta.title}
          </h3>
          <p className="text-xs text-white/55 mt-0.5">{meta.tagline}</p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-bold text-white/50">
          <ShieldCheck size={11} /> Hands-on · Zero real money
        </span>
      </div>

      {id === 'money-doors' && <MoneyDoorsLab />}
      {id === 'candlestick-tug' && <CandlestickTugLab />}
      {id === 'order-book' && <OrderBookLab />}
      {id === 'risk-expectancy' && <RiskExpectancyLab />}
      {id === 'passive-vs-active' && <PassiveVsActiveLab />}
    </div>
  );
};

// ──────────────────────────────────────────────────────────────────────────────
// Full Interactive Labs Hub (used inside MoneySchoolView & PaperTradingView)
// ──────────────────────────────────────────────────────────────────────────────
export const MarketMiniLabsHub: React.FC<{ initialLab?: MarketLabId }> = ({ initialLab = 'money-doors' }) => {
  const [active, setActive] = useState<MarketLabId>(initialLab);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {MARKET_LAB_CATALOG.map(m => (
          <button
            key={m.id}
            onClick={() => setActive(m.id)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-black transition-all min-h-[40px] ${
              active === m.id
                ? 'text-black shadow-lg'
                : 'border border-white/10 bg-white/[0.04] text-white/65 hover:text-white'
            }`}
            style={active === m.id ? { background: m.accent } : undefined}
          >
            <span>{m.emoji}</span>
            <span>{m.shortTitle}</span>
          </button>
        ))}
      </div>
      <MarketMiniLab id={active} />
    </div>
  );
};

export default MarketMiniLab;
