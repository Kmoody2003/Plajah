// One series of readings over time: a line, a crosshair with values, and the same numbers as a table.
import React, { useMemo, useState } from 'react';
import type { Reading } from '../../../services/museion/project';
import { Button } from '../../ui';

const W = 640, H = 240, L = 52, B = 26, T = 12;
export const num = (v: number) => (Math.abs(v) >= 1e6 || (v !== 0 && Math.abs(v) < 1e-3) ? v.toExponential(2) : v.toLocaleString(undefined, { maximumSignificantDigits: 5 }));
const clock = (t: number, span: number) => new Date(t).toLocaleString(undefined, span < 2 * 86_400_000 ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });
/** Round gridline values that cover the range. */
function ticks(lo: number, hi: number): number[] {
  const raw = (hi - lo) / 3 || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find(k => k * p >= raw)! * p, out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}
export const Chart: React.FC<{ points: Reading[]; unit: string; label: string }> = ({ points, unit, label }) => {
  const [hover, setHover] = useState<number | null>(null), [table, setTable] = useState(false);
  const s = useMemo(() => {
    const rows = [...points].sort((a, b) => a.t - b.t);
    if (!rows.length) return null;
    let lo = Infinity, hi = -Infinity;
    for (const r of rows) { lo = Math.min(lo, r.v); hi = Math.max(hi, r.v); }
    const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1; lo -= pad; hi += pad;
    const t0 = rows[0].t, span = rows[rows.length - 1].t - t0;
    const X = (t: number) => (span ? L + ((t - t0) / span) * (W - L - 10) : (L + W) / 2), Y = (v: number) => H - B - ((v - lo) / (hi - lo)) * (H - B - T);
    const step = Math.max(1, Math.floor(rows.length / 1200)), drawn = rows.filter((_, i) => i % step === 0 || i === rows.length - 1);
    return { rows, X, Y, t0, span, grid: ticks(lo, hi), d: drawn.map((r, i) => `${i ? 'L' : 'M'}${X(r.t).toFixed(1)} ${Y(r.v).toFixed(1)}`).join('') };
  }, [points]);
  if (!s) return <p className="mu-dim" style={{ padding: '60px 0', textAlign: 'center' }}>No readings yet.</p>;
  const last = s.rows.length - 1, h = hover === null ? null : s.rows[Math.min(hover, last)];
  const find = (e: React.PointerEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), t = s.t0 + ((((e.clientX - b.left) / b.width) * W - L) / (W - L - 10)) * s.span;
    let lo = 0, hi = last;
    while (lo < hi) { const m = (lo + hi) >> 1; if (s.rows[m].t < t) lo = m + 1; else hi = m; }
    setHover(lo && t - s.rows[lo - 1].t < s.rows[lo].t - t ? lo - 1 : lo);
  };
  const key = (e: React.KeyboardEvent) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); setHover(x => Math.max(0, Math.min(last, (x ?? last) + d))); } };
  return <figure style={{ margin: 0 }}>
    <div className="mu-row" style={{ justifyContent: 'space-between', minHeight: 44 }}>
      <span aria-live="polite">{h ? <><b>{num(h.v)} {unit}</b> <span className="mu-dim">{new Date(h.t).toLocaleString()}</span></> : <span className="mu-dim">{label}{unit && `, ${unit}`}</span>}</span>
      <Button variant="ghost" aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show numbers'}</Button>
    </div>
    {table
      ? <div style={{ maxHeight: 300, overflow: 'auto' }}><table className="mu-table"><thead><tr><th scope="col">Time</th><th scope="col">{label}{unit && `, ${unit}`}</th></tr></thead><tbody>{s.rows.slice(-200).reverse().map((r, i) => <tr key={i}><td>{new Date(r.t).toLocaleString()}</td><td>{num(r.v)}</td></tr>)}</tbody></table>{s.rows.length > 200 && <p className="mu-dim" style={{ paddingTop: 8 }}>The latest 200 of {s.rows.length.toLocaleString()} readings.</p>}</div>
      : <svg viewBox={`0 0 ${W} ${H}`} tabIndex={0} role="img" aria-label={`${label}: ${s.rows.length} readings, latest ${num(s.rows[last].v)} ${unit}. Use the arrow keys to read values.`} style={{ width: '100%', display: 'block', touchAction: 'pan-y' }} onPointerMove={find} onPointerDown={find} onPointerLeave={() => setHover(null)} onKeyDown={key} onBlur={() => setHover(null)}>
        {s.grid.map(v => <g key={v}><line x1={L} x2={W - 10} y1={s.Y(v)} y2={s.Y(v)} stroke="currentColor" strokeOpacity={0.12} /><text x={L - 8} y={s.Y(v) + 4} textAnchor="end" fontSize={12} fill="currentColor" opacity={0.7}>{num(v)}</text></g>)}
        <text x={L} y={H - 6} fontSize={12} fill="currentColor" opacity={0.7}>{clock(s.t0, s.span)}</text>
        {s.span > 0 && <text x={W - 10} y={H - 6} textAnchor="end" fontSize={12} fill="currentColor" opacity={0.7}>{clock(s.t0 + s.span, s.span)}</text>}
        <path d={s.d} fill="none" stroke="var(--pj-cyan)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {h && <line x1={s.X(h.t)} x2={s.X(h.t)} y1={T} y2={H - B} stroke="currentColor" strokeOpacity={0.45} />}
        {[h ?? s.rows[last]].map((r, i) => <circle key={i} cx={s.X(r.t)} cy={s.Y(r.v)} r={5} fill="var(--pj-cyan)" stroke="#020202" strokeWidth={2} />)}
      </svg>}
  </figure>;
};
