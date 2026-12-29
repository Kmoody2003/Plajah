// A Compute chart: up to eight lines, dots or bars on one pair of axes, with values under the pointer and the numbers as a table.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Plot } from '../../../services/compute/run';

const L = 62, B = 44, T = 14, R = 14, INK = 'currentColor';
export const tidy = (v: number) => (!Number.isFinite(v) ? '–' : v !== 0 && (Math.abs(v) >= 1e6 || Math.abs(v) < 1e-3) ? v.toExponential(2) : v.toLocaleString(undefined, { maximumSignificantDigits: 5 }));
function ticks(lo: number, hi: number, n: number): number[] { const raw = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].find(k => k * p >= raw * 0.999)! * p, o: number[] = []; for (let v = Math.ceil(lo / st - 1e-9) * st; v <= hi + st * 1e-9; v += st) o.push(Number(v.toPrecision(12))); return o; }
export const ComputeChart: React.FC<{ plot: Plot }> = ({ plot }) => {
  // Drawn at its real size, so the words stay readable on a phone.
  const box = useRef<HTMLElement>(null), [W, setW] = useState(720), H = plot.equal ? Math.round(Math.min(460, W * 0.8)) : W < 480 ? 240 : 320;
  // 0 to 1 while it plays. null shows the whole chart.
  const [now, setNow] = useState<number | null>(null), run = useRef(0), secs = plot.play ?? 0; useEffect(() => () => cancelAnimationFrame(run.current), []);
  const start = () => { cancelAnimationFrame(run.current); const from = performance.now(), step = (t: number) => { const p = (t - from) / 1000 / secs; if (p >= 1) { setNow(plot.frames ? 1 : null); return; } setNow(Math.max(0, p)); run.current = requestAnimationFrame(step); }; run.current = requestAnimationFrame(step); };
  useLayoutEffect(() => { const el = box.current; if (!el) return; const o = new ResizeObserver(() => { if (el.clientWidth) setW(Math.max(260, el.clientWidth)); }); o.observe(el); return () => o.disconnect(); }, []);
  const [at, setAt] = useState<number | null>(null), [table, setTable] = useState(false), many = plot.lines.length > 1, name = (i: number) => plot.lines[i].name || (many ? `Line ${i + 1}` : plot.y || 'Value');
  // Year axes read as people write years. There is no year 0: 0 is 1 BCE.
  const years = /^year/i.test(plot.x ?? ''), xs_ = (v: number) => (years && Math.abs(v) < 1e5 ? (v > 0 ? String(Math.round(v)) : `${Math.round(1 - v)} BCE`) : tidy(v)), xName = plot.x?.replace(' (below zero is BCE)', '');
  const g = useMemo(() => {
    const ok = (v: number) => Number.isFinite(v); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const l of plot.lines) { l.x.forEach((x, i) => { if (ok(x) && ok(l.y[i])) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, l.y[i]); y1 = Math.max(y1, l.y[i]); } }); if (l.kind === 'bars') { y0 = Math.min(y0, 0); y1 = Math.max(y1, 0); } }
    for (const f of plot.frames ?? []) for (const v of f) if (ok(v)) { y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
    if (x0 === Infinity) return null; const bars = plot.lines.filter(l => l.kind === 'bars'), n = Math.max(1, ...bars.map(l => l.x.length)), pad = bars.length ? (x1 - x0) / Math.max(1, n - 1) / 2 || 0.5 : x1 === x0 ? 0.5 : 0; x0 -= pad; x1 += pad; const py = (y1 - y0) * 0.06 || Math.abs(y1) * 0.1 || 1; if (!(bars.length && y0 === 0)) y0 -= py; if (!(bars.length && y1 === 0)) y1 += py;
    if (plot.equal) { const ux = (x1 - x0) / (W - L - R), uy = (y1 - y0) / (H - B - T); if (ux > uy) { const m = (y0 + y1) / 2, h = ux * (H - B - T) / 2; y0 = m - h; y1 = m + h; } else { const m = (x0 + x1) / 2, h = uy * (W - L - R) / 2; x0 = m - h; x1 = m + h; } }
    const X = (v: number) => L + (v - x0) / (x1 - x0) * (W - L - R), Y = (v: number) => H - B - (v - y0) / (y1 - y0) * (H - B - T), slot = (W - L - R) / n;
    return { X, Y, x0, x1, y0, y1, xs: [...new Set(plot.lines.flatMap(l => l.x.filter(ok)))].sort((a, b) => a - b), tx: ticks(x0, x1, W < 480 ? 3 : 6).map(v => (years && v <= 0 ? v + 1 : v)).filter(v => v <= x1), ty: ticks(y0, y1, 4), slot, bars };
  }, [plot, W, H]);
  if (!g) return <p className="cx-bad">There are no numbers to draw.</p>;
  const near = (l: Plot['lines'][number], x: number) => { let b = -1, d = Infinity; l.x.forEach((v, i) => { const e = Math.abs(v - x); if (e < d) { d = e; b = i; } }); return b; };
  const move = (e: React.PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(), x = g.x0 + ((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (g.x1 - g.x0); let lo = 0; g.xs.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(g.xs[lo] - x)) lo = i; }); setAt(lo); };
  const key = (e: React.KeyboardEvent) => { const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (d) { e.preventDefault(); setAt(a => Math.max(0, Math.min(g.xs.length - 1, (a ?? (d > 0 ? -1 : g.xs.length)) + d))); } };
  const x = at === null ? null : g.xs[at], colour = (i: number) => `var(--s${i + 1})`;
  return <figure className="cx-fig" ref={box}>
    {plot.title && <figcaption>{plot.title}</figcaption>}
    <div className="cx-key" style={{ minHeight: 40, alignItems: 'center' }}>
      {x !== null ? <span aria-live="polite">{xName || 'x'} {xs_(x)}{plot.lines.map((l, i) => { const k = near(l, x); return k < 0 || Math.abs(l.x[k] - x) > (g.x1 - g.x0) * 0.02 ? null : <span key={i}> · {many && <i style={{ background: colour(i), marginLeft: 6 }} />}{name(i)} <b style={{ color: 'var(--cx-ink)' }}>{tidy(l.y[k])}</b></span>; })}</span>
        : many ? plot.lines.map((_, i) => <span key={i}><i style={{ background: colour(i) }} />{name(i)}</span>) : <span>{plot.y || ''}</span>}
      {secs > 0 && !table && <button type="button" className="cx-btn" style={{ marginLeft: 'auto' }} onClick={start}>{now !== null && now < 1 ? 'Start again' : 'Play'}</button>}
      <button type="button" className="cx-btn cx-bare" style={{ marginLeft: secs > 0 ? 0 : 'auto' }} aria-pressed={table} onClick={() => setTable(!table)}>{table ? 'Show chart' : 'Show numbers'}</button>
    </div>
    {table ? <div style={{ maxHeight: 300, overflow: 'auto' }}><table><thead><tr><th scope="col">{xName || 'x'}</th>{plot.lines.map((_, i) => <th scope="col" key={i}>{name(i)}</th>)}</tr></thead><tbody>{g.xs.slice(0, 400).map(v => <tr key={v}><td>{xs_(v)}</td>{plot.lines.map((l, i) => { const k = l.x.indexOf(v); return <td key={i}>{k < 0 ? '' : tidy(l.y[k])}</td>; })}</tr>)}</tbody></table></div>
      : <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={`${plot.title || 'Chart'}. ${plot.lines.map((l, i) => `${name(i)}: ${l.x.length} values`).join(', ')}. Use the arrow keys to read values.`} style={{ width: '100%', display: 'block', touchAction: 'pan-y' }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
        {g.ty.map(v => <g key={v}><line x1={L} x2={W - R} y1={g.Y(v)} y2={g.Y(v)} stroke={INK} strokeOpacity={v === 0 ? 0.35 : 0.12} /><text x={L - 8} y={g.Y(v) + 4} textAnchor="end" fontSize={13} fill={INK} opacity={0.72}>{tidy(v)}</text></g>)}
        {g.tx.map(v => <text key={v} x={years ? Math.min(g.X(v), W - 32) : g.X(v)} y={H - B + 18} textAnchor="middle" fontSize={13} fill={INK} opacity={0.72}>{xs_(v)}</text>)}
        {plot.x && <text x={(L + W - R) / 2} y={H - 5} textAnchor="middle" fontSize={13} fill={INK} opacity={0.72}>{xName}</text>}
        {plot.lines.map((l, i) => {
          if (l.kind === 'bars') { const k = g.bars.indexOf(l), w = Math.max(1, Math.min(48, (g.slot - 2) / g.bars.length * 0.86)); return <g key={i} fill={colour(i)}>{l.x.map((v, j) => { const y = g.Y(Math.max(0, l.y[j])), h = Math.abs(g.Y(l.y[j]) - g.Y(0)); return Number.isFinite(h) && <rect key={j} x={g.X(v) + (k - g.bars.length / 2) * (w + 2)} y={y} width={w} height={h} rx={Math.min(4, w / 2, h)} />; })}</g>; }
          if (l.kind === 'dots') return <g key={i} fill={colour(i)} stroke="var(--cx-bg)" strokeWidth={1.5}>{l.x.map((v, j) => Number.isFinite(v + l.y[j]) && <circle key={j} cx={g.X(v)} cy={g.Y(l.y[j])} r={l.x.length > 300 ? 3 : 5} />)}</g>;
          const ys = plot.frames && i === 0 ? plot.frames[Math.round((now ?? 0) * (plot.frames.length - 1))] : l.y, upTo = now === null || plot.frames ? Infinity : Math.max(1, Math.round(now * (l.x.length - 1)));
          let pen = false; const d = l.x.map((v, j) => { if (j > upTo) return ''; const y = ys[j]; if (!Number.isFinite(v + y)) { pen = false; return ''; } const c = `${pen ? 'L' : 'M'}${g.X(v).toFixed(1)} ${g.Y(y).toFixed(1)}`; pen = true; return c; }).join(''); return <g key={i}><path d={d} fill="none" stroke={colour(i)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />{Number.isFinite(upTo) && Number.isFinite(l.x[upTo] + l.y[upTo]) && <circle cx={g.X(l.x[upTo])} cy={g.Y(l.y[upTo])} r={6} fill={colour(i)} stroke="var(--cx-bg)" strokeWidth={2} />}</g>;
        })}
        {x !== null && <line x1={g.X(x)} x2={g.X(x)} y1={T} y2={H - B} stroke={INK} strokeOpacity={0.4} />}
      </svg>}
  </figure>;
};
