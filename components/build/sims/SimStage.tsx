// A live simulation: Build's solvers in a worker, drawn in real time by Playkit and the Plajah renderer.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SIM_INFO, startSettings, type Settings, type SimId } from '../../../services/build/sims/catalog';
import { OPEN_BUILD_EVENT, PENDING_BUILD_KEY, type BuildLaunch } from '../../../services/build/launch';
import type { Reading } from '../../../services/build/sims/live';
import type { Stage } from './stage';
import './sims.css';

/** Which reading the little trace follows. */
const TRACE: Record<SimId, number> = { bridge: 0, tower: 1, circuit: 3, fabric: 3, brakes: 1 };
const openBuild = (l: BuildLaunch) => { try { sessionStorage.setItem(PENDING_BUILD_KEY, JSON.stringify(l)); } catch { /* the event still carries it */ } window.dispatchEvent(new CustomEvent(OPEN_BUILD_EVENT, { detail: l })); };
export interface SimProps { start: SimId; settings?: Record<string, number | string | boolean>; /** others to switch to */ picks?: SimId[]; /** hide the switcher and long notes, as inside a document */ only?: boolean; onCompute?: (code: string, title: string) => void }
const SimStage: React.FC<SimProps> = ({ start, settings, picks, only, onCompute }) => {
  const [id, setId] = useState(start), info = SIM_INFO[id], [set, setSet] = useState<Settings>(() => startSettings(start, settings)), [read, setRead] = useState<Reading[]>([]), [paused, setPaused] = useState(false), [state, setState] = useState<'wait' | 'on' | 'none'>('wait'), [seen, setSeen] = useState(false), [say, setSay] = useState('');
  const view = useRef<HTMLDivElement>(null), line = useRef<SVGPolylineElement>(null), stage = useRef<Stage | null>(null), work = useRef<Worker | null>(null), live = useRef({ set, paused, near: false, id, gen: 0 }); live.current.set = set; live.current.paused = paused; live.current.id = id;
  useEffect(() => { const o = new IntersectionObserver(e => { live.current.near = e[0].isIntersecting; if (e[0].isIntersecting) setSeen(true); }, { rootMargin: '120px' }); o.observe(view.current!); return () => o.disconnect(); }, []);
  const remake = info.controls.filter(c => c.remake).map(c => set[c.id]).join();
  useEffect(() => {
    if (!seen) return; let on = true, raf = 0, last = performance.now(), busy = false, shaped = false, owed = 0, n = 0, trace: number[] = []; const me = ++live.current.gen, w = new Worker(new URL('../../../services/build/sims/live.worker.ts', import.meta.url), { type: 'module' }); work.current = w; setSay('');
    const t0 = setTimeout(() => w.postMessage({ make: id, settings: live.current.set, n: me }), 160); w.onerror = () => { if (on) setSay('This simulation could not start. Reload the page and try again.'); };
    void (async () => { try { stage.current ??= await (await import('./stage')).openStage(view.current!.querySelector('.sim-gl')!, () => setState('none')); if (!on && live.current.gen < 0) { stage.current?.dispose(); stage.current = null; } } catch (e) { console.warn('[sims]', e); if (on) setState('none'); } })();
    let pend: any = null; w.onmessage = e => { const d = e.data; busy = false; if (!on) return; if (d.error) { setSay(`This setting can’t be simulated: ${d.error}`); return; } if (d.shape) { pend = d.shape; return; } const t = d.tick; stage.current?.tick(t, live.current.set); if (n++ % 6 === 0) { setRead(t.read); const v = parseFloat(t.read[TRACE[id]].value); if (Number.isFinite(v)) { trace.push(v); if (trace.length > 160) trace.shift(); const lo = Math.min(...trace), hi = Math.max(...trace), k = hi - lo || 1; line.current?.setAttribute('points', trace.map((q, i) => `${(i / 159 * 400).toFixed(1)},${(64 - (q - lo) / k * 58).toFixed(1)}`).join(' ')); } } };
    const loop = (now: number) => { raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!live.current.near || document.hidden) return; const s = stage.current; if (pend && s) { s.show(id, pend); pend = null; shaped = true; setState('on'); } if (!shaped) return; if (!live.current.paused) { owed = Math.min(0.05, owed + dt); if (!busy) { busy = true; w.postMessage({ dt: owed, settings: live.current.set }); owed = 0; } } s!.render(dt); };
    raf = requestAnimationFrame(loop); return () => { on = false; clearTimeout(t0); cancelAnimationFrame(raf); w.terminate(); trace = []; };
  }, [seen, id, remake]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const o = new ResizeObserver(() => stage.current?.size()); o.observe(view.current!); (view.current as any).__stage = () => stage.current?.info(); return () => { o.disconnect(); live.current.gen = -1; stage.current?.dispose(); stage.current = null; }; }, []);
  useEffect(() => { const el = view.current!, wheel = (e: WheelEvent) => { if (!e.ctrlKey && document.activeElement !== el) return; e.preventDefault(); stage.current?.zoom(Math.exp(e.deltaY * 0.0012)); }; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel); }, []);
  const drag = useRef(new Map<number, [number, number]>()), down = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('button')) return; view.current!.setPointerCapture(e.pointerId); drag.current.set(e.pointerId, [e.clientX, e.clientY]); }, up = (e: React.PointerEvent) => drag.current.delete(e.pointerId);
  const moveTo = (e: React.PointerEvent) => { const p = drag.current.get(e.pointerId); if (!p) return; const o = [...drag.current].find(([k]) => k !== e.pointerId)?.[1]; if (o) stage.current?.zoom(Math.hypot(p[0] - o[0], p[1] - o[1]) / Math.max(1, Math.hypot(e.clientX - o[0], e.clientY - o[1]))); else stage.current?.turn((e.clientX - p[0]) * 0.006, (e.clientY - p[1]) * 0.005); drag.current.set(e.pointerId, [e.clientX, e.clientY]); };
  const key = (e: React.KeyboardEvent) => { const k = ({ ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] } as Record<string, number[]>)[e.key]; if (e.target !== e.currentTarget) return; if (k) { e.preventDefault(); stage.current?.turn(k[0], k[1]); } else if (e.key === '+' || e.key === '=') stage.current?.zoom(0.9); else if (e.key === '-') stage.current?.zoom(1.1); };
  const pick = useCallback((x: SimId) => { setId(x); setSet(startSettings(x)); setRead([]); setState('wait'); }, []), change = (k: string, v: number | string) => setSet(s => ({ ...s, [k]: v })), stress = id === 'bridge' || id === 'tower';
  const code = () => { const own = info.controls.filter(c => set[c.id] !== c.start && !['speed', 'wind', 'slow', 'fast'].includes(c.id)).map(c => `${c.id}=${typeof set[c.id] === 'number' ? set[c.id] : `'${set[c.id]}'`}`); return `simulate('${id}'${own.length ? `, ${own.join(', ')}` : ''})`; };
  return <div className="sim">
    {!only && picks && picks.length > 1 && <div className="sim-opt sim-pick" role="group" aria-label="Simulations">{picks.map(x => <button type="button" key={x} aria-pressed={x === id} onClick={() => pick(x)}>{SIM_INFO[x].title}</button>)}</div>}
    <div className="sim-view" ref={view} tabIndex={0} role="application" aria-label={`${info.title}. ${info.line} Drag or use the arrow keys to look around.`} onPointerDown={down} onPointerMove={moveTo} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
      <div className="sim-gl" style={{ position: 'absolute', inset: 0 }} />
      {state === 'wait' && !say && <div className="sim-wait">Building the {id === 'fabric' ? 'cloth' : id}…</div>}
      {state === 'none' && <div className="sim-wait">This device can’t draw the 3D picture. The simulation still runs, and its numbers are below.</div>}
      {say && <div className="sim-wait" role="alert">{say}</div>}
      <div className="sim-over">{stress && state === 'on' ? <div className="sim-tag sim-key"><span>Resting</span><i /><span>At its limit</span></div> : <span />}<div style={{ display: 'flex', gap: 8 }}><button type="button" className="sim-b" onClick={() => setPaused(!paused)}>{paused ? 'Play' : 'Pause'}</button>{info.action && <button type="button" className="sim-b sim-go" onClick={() => { setPaused(false); work.current?.postMessage({ act: true }); }}>{info.action}</button>}</div></div>
    </div>
    {info.drawn && <p style={{ margin: '10px 0 0', fontSize: 14, opacity: 0.8 }}>{info.drawn}</p>}
    <div className="sim-low">
      <div className="sim-ctl">{info.controls.map(c => (c.options ? <fieldset key={c.id}><legend>{c.label}</legend><div className="sim-opt">{c.options.map(([v, l]) => <button type="button" key={v} aria-pressed={set[c.id] === v} onClick={() => change(c.id, v)}>{l}</button>)}</div></fieldset>
        : <label key={c.id}><span>{c.label}<output>{Number(set[c.id]).toLocaleString(undefined, { maximumFractionDigits: 2 })}{c.unit}</output></span><input type="range" min={c.min} max={c.max} step={c.step} value={set[c.id]} onChange={e => change(c.id, +e.target.value)} /></label>))}</div>
      <div><dl className="sim-read">{read.map(r => <div key={r.label} data-bad={r.bad || undefined}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}</dl><svg className="sim-trace" viewBox="0 0 400 70" preserveAspectRatio="none" aria-hidden><polyline ref={line} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" /></svg>{read.length > 0 && <p style={{ margin: '4px 0 0', fontSize: 13, opacity: 0.78 }}>{read[TRACE[id]].label.replace(/ \(.*/, '')}, the last few seconds</p>}
        {!only && <div className="sim-opt" style={{ marginTop: 16 }}><button type="button" onClick={() => openBuild(info.build.launch)}>{info.build.label}</button>{onCompute && <button type="button" onClick={() => onCompute(code(), info.title)}>Open in Compute</button>}</div>}</div>
    </div>
    <details className="sim-more"><summary>How accurate is this?</summary><ul><li>{info.checked}</li>{info.assumes.map(a => <li key={a}>{a}</li>)}</ul></details>
  </div>;
};
export default SimStage;
