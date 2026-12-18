/**
 * components/sfx/SfxCodeWorkbench.tsx — Programmable Sound-as-Code DSP Workbench.
 *
 * Write realistic SFX from code in a safe, zero-DOM DSP sandbox with starter templates,
 * live XY parameter binding, instant audio audition, and one-click promotion into the
 * multi-layer design stack or KERA sampler.
 */

import React, { useMemo, useState } from 'react';
import { Code2, Layers, Play, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  CODE_DSP_TEMPLATES,
  renderCodeDsp,
  validateCodeDsp,
} from '../../services/sfx/codeDspSandbox';

interface SfxCodeWorkbenchProps {
  xyX: number;
  xyY: number;
  onAuditionBuffer: (channels: Float32Array[], sampleRate: number) => void;
  onAddCodeLayer: (name: string, code: string, params: Record<string, number>, durationSec: number) => void;
}

export const SfxCodeWorkbench: React.FC<SfxCodeWorkbenchProps> = ({
  xyX,
  xyY,
  onAuditionBuffer,
  onAddCodeLayer,
}) => {
  const [name, setName] = useState(CODE_DSP_TEMPLATES[0].name);
  const [code, setCode] = useState(CODE_DSP_TEMPLATES[0].code);
  const [params, setParams] = useState<Record<string, number>>({ ...CODE_DSP_TEMPLATES[0].params });
  const [durationSec, setDurationSec] = useState(CODE_DSP_TEMPLATES[0].durationSec);
  const [runError, setRunError] = useState<string | null>(null);

  const validation = useMemo(() => validateCodeDsp(code), [code]);

  const loadTemplate = (id: string) => {
    const t = CODE_DSP_TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setName(t.name);
    setCode(t.code);
    setParams({ ...t.params });
    setDurationSec(t.durationSec);
    setRunError(null);
  };

  const runPreview = () => {
    const res = renderCodeDsp({
      code,
      params,
      durationSec,
      sampleRate: 48000,
      seed: Math.floor(Math.random() * 999999),
      xyX,
      xyY,
    });
    if (!res.ok || !res.buffer) {
      setRunError(res.error || 'Failed to render code DSP.');
      return;
    }
    setRunError(null);
    onAuditionBuffer([res.buffer.L, res.buffer.R], res.buffer.sampleRate);
  };

  return (
    <div className="space-y-3">
      {/* Template Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45 flex items-center gap-1 mr-1">
          <Code2 size={12} className="text-[#00DAF3]" /> Templates
        </span>
        {CODE_DSP_TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => loadTemplate(t.id)}
            className="h-7 px-2.5 rounded-lg text-[10.5px] font-semibold border border-white/12 bg-white/[0.04] hover:bg-white/10 text-white/80"
          >
            {t.name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Code Editor */}
        <div className="lg:col-span-8 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-8 flex-1 rounded-lg bg-[#0B0B11] border border-white/15 px-3 text-[12px] font-semibold text-white outline-none focus:border-[#00DAF3]"
              placeholder="Custom DSP sound name"
            />
            <span
              className={`text-[10px] font-mono px-2.5 py-1 rounded-full flex items-center gap-1 ${
                validation.ok
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
              }`}
            >
              {validation.ok ? <><CheckCircle2 size={11} /> Sandbox Safe</> : <><AlertTriangle size={11} /> {validation.error}</>}
            </span>
          </div>

          <textarea
            value={code}
            onChange={(e) => setCode(e.target.value)}
            spellCheck={false}
            rows={10}
            className="w-full rounded-xl bg-[#07070B] border border-white/15 p-3 font-mono text-[11.5px] leading-relaxed text-[#A5F3FC] outline-none focus:border-[#00DAF3]"
          />
          {runError && (
            <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-1.5">
              {runError}
            </div>
          )}
        </div>

        {/* Parameters & Compile Actions */}
        <div className="lg:col-span-4 rounded-xl border border-white/10 bg-[#0B0B11] p-3 flex flex-col gap-3">
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/45">
            DSP Parameters &amp; Render
          </div>

          <label className="flex flex-col gap-1 text-[11px] text-white/70">
            <div className="flex justify-between">
              <span>Duration</span>
              <span className="font-mono text-[#00DAF3]">{durationSec.toFixed(2)}s</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={10}
              step={0.05}
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              className="accent-[#00DAF3]"
            />
          </label>

          {Object.entries(params).map(([k, v]) => (
            <label key={k} className="flex flex-col gap-1 text-[11px] text-white/70">
              <div className="flex justify-between">
                <span className="font-mono">p.{k}</span>
                <span className="font-mono text-[#FF8C00]">{v}</span>
              </div>
              <input
                type="range"
                min={k.toLowerCase().includes('hz') ? 20 : 0}
                max={k.toLowerCase().includes('hz') ? 1000 : 5}
                step={k.toLowerCase().includes('hz') ? 1 : 0.05}
                value={v}
                onChange={(e) => setParams((prev) => ({ ...prev, [k]: Number(e.target.value) }))}
                className="accent-[#FF8C00]"
              />
            </label>
          ))}

          <div className="text-[10px] text-white/40 leading-relaxed font-mono">
            Live XY bindings: x={xyX.toFixed(2)}, y={xyY.toFixed(2)} · Returns mono scalar or [L, R] stereo pair.
          </div>

          <div className="mt-auto flex flex-col gap-2">
            <button
              type="button"
              disabled={!validation.ok}
              onClick={runPreview}
              className="h-9 rounded-lg bg-[#00DAF3] text-black font-bold text-[11.5px] flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Play size={13} /> Compile &amp; Audition
            </button>
            <button
              type="button"
              disabled={!validation.ok}
              onClick={() => onAddCodeLayer(name || 'Code DSP Layer', code, params, durationSec)}
              className="h-9 rounded-lg border border-[#B84DFF]/50 bg-[#B84DFF]/15 hover:bg-[#B84DFF]/25 text-[#E8C8FF] font-bold text-[11.5px] flex items-center justify-center gap-1.5 disabled:opacity-40"
            >
              <Layers size={13} /> Add Code as Design Layer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
