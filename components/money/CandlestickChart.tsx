/**
 * CandlestickChart — crisp, zero-dependency interactive SVG candlestick + volume chart.
 *
 * Used in both Live Practice Portfolio (historical candles via /api/markets/candles) and the
 * 24/7 Blind Market Replay Arena. Supports toggleable beginner-friendly overlays:
 *   • EMA 9 (fast trend pulse)
 *   • SMA 20 (medium trend average)
 *   • VWAP (session fair-price line)
 *   • Support & Resistance zones (floor & ceiling)
 *   • Horizontal markers for Entry, Stop-Loss, Take-Profit, and Pending Limit Orders
 */
import React, { useMemo, useState } from 'react';
import type { StockCandle } from '../../services/stockQuoteService';
import {
  computeEMA, computeSMA, computeVWAP, detectSupportResistance,
} from '../../services/marketReplayEngine';

export interface PriceMarker {
  price: number;
  label: string;
  color: string;
  dashed?: boolean;
}

interface Props {
  candles: StockCandle[];
  title?: string;
  subtitle?: string;
  markers?: PriceMarker[];
  defaultVWAP?: boolean;
  height?: number;
}

const fmt = (n: number) => `$${n.toFixed(2)}`;
const fmtVol = (v: number) =>
  v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${Math.round(v / 1_000)}K` : String(v);

const CandlestickChart: React.FC<Props> = ({
  candles, title, subtitle, markers = [], defaultVWAP = false, height = 290,
}) => {
  const [showEMA9, setShowEMA9] = useState(true);
  const [showSMA20, setShowSMA20] = useState(true);
  const [showVWAP, setShowVWAP] = useState(defaultVWAP);
  const [showSR, setShowSR] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const visible = useMemo(() => candles.slice(-75), [candles]);
  const ema9 = useMemo(() => computeEMA(visible, 9), [visible]);
  const sma20 = useMemo(() => computeSMA(visible, 20), [visible]);
  const vwap = useMemo(() => computeVWAP(visible), [visible]);
  const sr = useMemo(() => detectSupportResistance(visible), [visible]);

  if (visible.length === 0) {
    return (
      <div className="rounded-2xl border border-white/10 bg-black/30 p-6 text-center text-xs text-white/45">
        Chart candles unavailable right now — live quote trading still works below.
      </div>
    );
  }

  const activeIdx = hoverIdx !== null && hoverIdx < visible.length ? hoverIdx : visible.length - 1;
  const active = visible[activeIdx];
  const activeBull = active.close >= active.open;

  // Compute Y bounds including visible price markers (clamped softly so distant markers don't squash candles)
  const rawMin = Math.min(...visible.map(c => c.low));
  const rawMax = Math.max(...visible.map(c => c.high));
  const span = Math.max(rawMax - rawMin, rawMax * 0.015, 0.5);
  let minP = rawMin - span * 0.1;
  let maxP = rawMax + span * 0.1;
  for (const m of markers) {
    if (m.price >= rawMin - span * 0.6 && m.price <= rawMax + span * 0.6) {
      if (m.price < minP) minP = m.price - span * 0.06;
      if (m.price > maxP) maxP = m.price + span * 0.06;
    }
  }
  const pRange = Math.max(maxP - minP, 0.01);
  const maxVol = Math.max(...visible.map(c => c.volume), 1);

  const W = 760;
  const H = height;
  const padL = 10;
  const padR = 64;
  const padT = 14;
  const chartH = H - 62; // reserve bottom 48px for volume + labels
  const volTop = padT + chartH + 6;
  const volH = 30;
  const plotW = W - padL - padR;

  const step = plotW / Math.max(visible.length, 1);
  const bodyW = Math.max(2.5, Math.min(10, step * 0.64));
  const xOf = (i: number) => padL + i * step + step / 2;
  const yOf = (p: number) => padT + ((maxP - p) / pRange) * chartH;

  const linePath = (vals: (number | null)[]) => {
    let d = '';
    for (let i = 0; i < vals.length; i++) {
      const v = vals[i];
      if (v === null) continue;
      d += `${d ? 'L' : 'M'}${xOf(i).toFixed(1)},${yOf(v).toFixed(1)} `;
    }
    return d;
  };

  const gridLevels = [0, 0.25, 0.5, 0.75, 1].map(f => maxP - f * pRange);

  return (
    <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5 sm:p-4">
      {/* Top Bar: Title + Hover OHLCV + Indicator Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div>
          {title && (
            <div className="flex items-center gap-2">
              <span className="text-sm font-black text-white">{title}</span>
              {subtitle && <span className="text-[11px] text-white/45">{subtitle}</span>}
            </div>
          )}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-white/65">
            <span className="text-white/40">{active.label}</span>
            <span>O <strong className="text-white">{fmt(active.open)}</strong></span>
            <span>H <strong className="text-white">{fmt(active.high)}</strong></span>
            <span>L <strong className="text-white">{fmt(active.low)}</strong></span>
            <span>
              C <strong style={{ color: activeBull ? '#06D6A0' : '#F87171' }}>{fmt(active.close)}</strong>
            </span>
            {active.volume > 0 && <span>Vol <strong className="text-white/80">{fmtVol(active.volume)}</strong></span>}
            {showVWAP && vwap[activeIdx] != null && (
              <span className="text-[#F59E0B]">VWAP {fmt(vwap[activeIdx])}</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { on: showEMA9, toggle: () => setShowEMA9(v => !v), label: 'EMA 9', color: '#38BDF8' },
            { on: showSMA20, toggle: () => setShowSMA20(v => !v), label: 'SMA 20', color: '#A855F7' },
            { on: showVWAP, toggle: () => setShowVWAP(v => !v), label: 'VWAP', color: '#F59E0B' },
            { on: showSR, toggle: () => setShowSR(v => !v), label: 'Floor/Ceiling', color: '#06D6A0' },
          ].map(ind => (
            <button
              key={ind.label}
              type="button"
              onClick={ind.toggle}
              className="rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider transition-all border"
              style={{
                borderColor: ind.on ? `${ind.color}77` : 'rgba(255,255,255,0.1)',
                background: ind.on ? `${ind.color}20` : 'rgba(255,255,255,0.03)',
                color: ind.on ? ind.color : 'rgba(255,255,255,0.4)',
              }}
            >
              {ind.label}
            </button>
          ))}
        </div>
      </div>

      {/* SVG Canvas */}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none touch-none"
        style={{ height }}
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * W - padL;
          const idx = Math.max(0, Math.min(visible.length - 1, Math.floor(relX / step)));
          setHoverIdx(idx);
        }}
      >
        {/* Horizontal Grid + Right Price Scale */}
        {gridLevels.map((lvl, idx) => {
          const y = yOf(lvl);
          return (
            <g key={idx}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="rgba(255,255,255,0.06)" strokeDasharray="3 3" />
              <text x={W - padR + 6} y={y + 3} fill="rgba(255,255,255,0.4)" fontSize="9.5" fontFamily="monospace">
                {fmt(lvl)}
              </text>
            </g>
          );
        })}

        {/* Support / Resistance Zones */}
        {showSR && sr && (
          <g>
            <line x1={padL} y1={yOf(sr.support)} x2={W - padR} y2={yOf(sr.support)} stroke="#06D6A0" strokeOpacity={0.45} strokeDasharray="5 4" />
            <text x={padL + 4} y={yOf(sr.support) - 3} fill="#06D6A0" fillOpacity={0.75} fontSize="8.5" fontFamily="monospace">
              SUPPORT {fmt(sr.support)}
            </text>
            <line x1={padL} y1={yOf(sr.resistance)} x2={W - padR} y2={yOf(sr.resistance)} stroke="#F87171" strokeOpacity={0.45} strokeDasharray="5 4" />
            <text x={padL + 4} y={yOf(sr.resistance) - 3} fill="#F87171" fillOpacity={0.75} fontSize="8.5" fontFamily="monospace">
              RESISTANCE {fmt(sr.resistance)}
            </text>
          </g>
        )}

        {/* Volume Bars */}
        {visible.map((c, i) => {
          const h = (c.volume / maxVol) * volH;
          const bull = c.close >= c.open;
          return (
            <rect
              key={`v-${i}`}
              x={xOf(i) - bodyW / 2}
              y={volTop + volH - h}
              width={bodyW}
              height={Math.max(1, h)}
              fill={bull ? 'rgba(6,214,160,0.28)' : 'rgba(248,113,113,0.28)'}
              rx={1}
            />
          );
        })}

        {/* Candlesticks */}
        {visible.map((c, i) => {
          const x = xOf(i);
          const bull = c.close >= c.open;
          const col = bull ? '#06D6A0' : '#F87171';
          const top = yOf(Math.max(c.open, c.close));
          const bot = yOf(Math.min(c.open, c.close));
          return (
            <g key={`c-${i}`}>
              <line x1={x} y1={yOf(c.high)} x2={x} y2={yOf(c.low)} stroke={col} strokeWidth={1.3} />
              <rect
                x={x - bodyW / 2}
                y={top}
                width={bodyW}
                height={Math.max(bot - top, 1.8)}
                fill={col}
                rx={1}
              />
            </g>
          );
        })}

        {/* Moving Averages & VWAP */}
        {showSMA20 && (
          <path d={linePath(sma20)} fill="none" stroke="#A855F7" strokeWidth={1.6} strokeOpacity={0.85} />
        )}
        {showEMA9 && (
          <path d={linePath(ema9)} fill="none" stroke="#38BDF8" strokeWidth={1.4} strokeOpacity={0.85} />
        )}
        {showVWAP && (
          <path d={linePath(vwap)} fill="none" stroke="#F59E0B" strokeWidth={1.7} strokeDasharray="4 2" />
        )}

        {/* User Markers (Entry, Stop-Loss, Take-Profit, Pending Limits) */}
        {markers.map((m, idx) => {
          if (m.price < minP || m.price > maxP) return null;
          const y = yOf(m.price);
          return (
            <g key={`m-${idx}`}>
              <line
                x1={padL}
                y1={y}
                x2={W - padR}
                y2={y}
                stroke={m.color}
                strokeWidth={1.4}
                strokeDasharray={m.dashed ? '4 3' : undefined}
              />
              <rect x={W - padR + 2} y={y - 7} width={60} height={14} rx={3} fill={m.color} />
              <text x={W - padR + 5} y={y + 3} fill="#041510" fontSize="8.5" fontWeight="bold" fontFamily="monospace">
                {m.label}
              </text>
            </g>
          );
        })}

        {/* Hover Crosshair */}
        {hoverIdx !== null && (
          <g>
            <line
              x1={xOf(activeIdx)}
              y1={padT}
              x2={xOf(activeIdx)}
              y2={volTop + volH}
              stroke="rgba(255,255,255,0.28)"
              strokeDasharray="3 3"
            />
            <circle cx={xOf(activeIdx)} cy={yOf(active.close)} r={3.5} fill="#fff" />
          </g>
        )}

        {/* Bottom Time Labels (start, mid, end) */}
        {[0, Math.floor(visible.length / 2), visible.length - 1].map((idx, k) => (
          <text
            key={`t-${k}`}
            x={xOf(idx)}
            y={H - 3}
            textAnchor={k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}
            fill="rgba(255,255,255,0.35)"
            fontSize="9"
            fontFamily="monospace"
          >
            {visible[idx]?.label}
          </text>
        ))}
      </svg>
    </div>
  );
};

export default CandlestickChart;
