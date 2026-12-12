// AmboRenderMeter — the operator's view of Stage's render budget: real frame rate, the quality the
// governor has settled on, and a switch to force it (Auto / Full / Balanced / Performance). On an
// entry Quadro this is how an operator sees why a look is soft or slower, and pins Performance
// before a service instead of finding out mid-song.

import React, { useEffect, useState } from 'react';
import { Gauge } from 'lucide-react';
import {
  getRenderQualityMode, renderBudgetStats, setRenderQualityMode, subscribeRenderBudget, visualizerTier,
  type RenderQualityMode,
} from '../../services/ambo/renderBudget';

const MODES: Array<{ id: RenderQualityMode; label: string; hint: string }> = [
  { id: 'auto', label: 'Auto', hint: 'Drops visualizer resolution, then rate, only when the GPU falls behind' },
  { id: 'full', label: 'Full', hint: 'Everything full resolution, every frame (strong GPUs)' },
  { id: 'balanced', label: 'Balanced', hint: 'Visualizers at 60% resolution' },
  { id: 'performance', label: 'Performance', hint: 'Visualizers at half resolution and half rate — for entry Quadro / NVS cards' },
];

export const AmboRenderMeter: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const [stats, setStats] = useState(() => renderBudgetStats());
  const [mode, setMode] = useState<RenderQualityMode>(() => getRenderQualityMode());

  useEffect(() => {
    const tick = () => setStats(renderBudgetStats());
    const id = window.setInterval(tick, 1000);
    const off = subscribeRenderBudget(tick);
    return () => { window.clearInterval(id); off(); };
  }, []);

  const fps = Math.round(stats.fps);
  const target = Math.round(1000 / Math.max(1, stats.vsyncMs));
  const ok = fps >= target * 0.92;
  const warn = !ok && fps >= target * 0.7;
  const color = ok ? '#4ADE80' : warn ? '#FACC15' : '#F87171';
  const viz = visualizerTier();
  const vizLabel = viz.scale >= 1 && viz.every === 1 ? 'viz full' : `viz ${Math.round(viz.scale * 100)}%${viz.every > 1 ? ` · 1/${viz.every}` : ''}`;
  const title = `Stage render: ${fps} fps of ${target} Hz · quality tier ${stats.tier} (${vizLabel})\nGPU: ${stats.gpu || 'unknown'}\n${MODES.find(m => m.id === mode)?.hint ?? ''}`;

  return (
    <span className="inline-flex items-center gap-1 flex-none" title={title}>
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border font-mono text-[9.5px] font-bold"
        style={{ color, borderColor: `${color}55`, background: `${color}14` }}>
        <Gauge size={10} />
        {fps} fps
        {!compact && <span className="text-white/45 font-semibold">· {vizLabel}</span>}
      </span>
      <select
        value={mode}
        onChange={e => { const m = e.target.value as RenderQualityMode; setRenderQualityMode(m); setMode(m); setStats(renderBudgetStats()); }}
        className="bg-black/40 border border-white/15 rounded text-[9.5px] font-bold text-white/75 px-1 py-0.5 outline-none"
        title="Render quality for visualizers and shaders"
        aria-label="Render quality"
      >
        {MODES.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
    </span>
  );
};

export default AmboRenderMeter;
