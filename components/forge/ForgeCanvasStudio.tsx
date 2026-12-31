/**
 * ForgeCanvasStudio — Unified Inpaint, Outpaint & Creative Upscale workspace inside Plajah Forge.
 * Wires directly to:
 *  - Tela's non-destructive inpaint & outpaint engine (`services/tela/telaInpaintService.ts`)
 *  - Local Plajah Native SUPIR 4K / IC-Light (`executeCreativeStudioTask`, Free · 0 credits)
 *  - Plajah Cloud Edit / Creative Upscale / Crisp Upscale (`executeForgeRun`, Plajah+ credits)
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Brush,
  Eraser,
  Expand,
  Loader2,
  RotateCcw,
  Share2,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  TELA_FILL_MODEL_OPTIONS,
  executeGenerativeInpaint,
  executeGenerativeOutpaint,
  type GenerativeFillModelId,
} from '../../services/tela/telaInpaintService';
import { executeForgeRun, recordForgeOutput } from '../../services/forge/forgeRunner';
import type { ForgeModel } from '../../services/forge/forgeCatalog';
import type { MakeOutput } from '../../services/make/types';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

type StudioTab = 'inpaint' | 'outpaint' | 'upscale';
type OutpaintPreset = 'wide' | 'tall' | 'all' | 'right';

interface ForgeCanvasStudioProps {
  initialImageUrl?: string;
  initialTitle?: string;
  models: ForgeModel[];
  localGpuOnline: boolean;
  onResultCreated: (output: MakeOutput, title: string) => void;
  onPushOutput: (output: MakeOutput, title: string) => void;
  onBack: () => void;
}

const ForgeCanvasStudio: React.FC<ForgeCanvasStudioProps> = ({
  initialImageUrl,
  initialTitle,
  models,
  localGpuOnline,
  onResultCreated,
  onPushOutput,
  onBack,
}) => {
  const [tab, setTab] = useState<StudioTab>('inpaint');
  const [sourceUrl, setSourceUrl] = useState<string>(initialImageUrl || '');
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [prompt, setPrompt] = useState('');
  const [brushSize, setBrushSize] = useState(34);
  const [eraser, setEraser] = useState(false);
  const [hasMask, setHasMask] = useState(false);
  const [inpaintModel, setInpaintModel] = useState<GenerativeFillModelId | 'cloud:edit-image'>('auto');
  const [outpaintPreset, setOutpaintPreset] = useState<OutpaintPreset>('wide');
  const [upscaleModelId, setUpscaleModelId] = useState<string>(() =>
    localGpuOnline ? 'local:supir_detail' : 'cloud:creative-upscale',
  );
  const [scaleFactor, setScaleFactor] = useState<2 | 4>(4);
  const [creativity, setCreativity] = useState(35);
  const [resemblance, setResemblance] = useState(65);
  const [splitPct, setSplitPct] = useState(50);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const paintingRef = useRef(false);
  const imgDimRef = useRef<{ w: number; h: number }>({ w: 1024, h: 1024 });

  useEffect(() => {
    if (initialImageUrl) {
      setSourceUrl(initialImageUrl);
      setResultUrl(null);
      clearMask();
    }
  }, [initialImageUrl]);

  const clearMask = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    ctx?.clearRect(0, 0, c.width, c.height);
    setHasMask(false);
  };

  const paintAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const rect = c.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * c.width;
    const y = ((e.clientY - rect.top) / rect.height) * c.height;
    ctx.save();
    ctx.globalCompositeOperation = eraser ? 'destination-out' : 'source-over';
    ctx.fillStyle = 'rgba(212, 0, 85, 0.58)';
    ctx.beginPath();
    ctx.arc(x, y, brushSize * (c.width / Math.max(320, rect.width)), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    if (!eraser) setHasMask(true);
  };

  /** Export a crisp white-on-black mask PNG for Tela's inpainting service. */
  const exportBwMaskDataUrl = (): string | undefined => {
    const c = canvasRef.current;
    if (!c || !hasMask) return undefined;
    const out = document.createElement('canvas');
    out.width = c.width;
    out.height = c.height;
    const octx = out.getContext('2d');
    if (!octx) return undefined;
    octx.fillStyle = '#000000';
    octx.fillRect(0, 0, out.width, out.height);
    const srcCtx = c.getContext('2d');
    if (!srcCtx) return undefined;
    const src = srcCtx.getImageData(0, 0, c.width, c.height);
    const dst = octx.getImageData(0, 0, out.width, out.height);
    for (let i = 0; i < src.data.length; i += 4) {
      if (src.data[i + 3] > 20) {
        dst.data[i] = 255;
        dst.data[i + 1] = 255;
        dst.data[i + 2] = 255;
        dst.data[i + 3] = 255;
      }
    }
    octx.putImageData(dst, 0, 0);
    return out.toDataURL('image/png');
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSourceUrl(reader.result);
        setResultUrl(null);
        clearMask();
      }
    };
    reader.readAsDataURL(f);
    e.target.value = '';
  };

  const upscaleModels = models.filter((m) => m.modality === 'upscale');

  const handleRun = async () => {
    if (!sourceUrl) {
      setError('Pick a creation or upload an image first.');
      return;
    }
    setBusy(true);
    setError(null);
    setStatus('Preparing canvas…');

    try {
      if (tab === 'inpaint') {
        if (inpaintModel === 'cloud:edit-image') {
          const cloudEdit = models.find((m) => m.id === 'cloud:edit-image');
          if (!cloudEdit) throw new Error('Cloud Edit model unavailable.');
          const run = await executeForgeRun(
            {
              model: cloudEdit,
              prompt: prompt.trim() || 'Refine the scene seamlessly',
              sourceImageUrl: sourceUrl,
              title: `Forge Edit · ${initialTitle || 'Canvas'}`,
            },
            (p) => setStatus(p.label),
          );
          const out = run.outputs[0];
          if (out) {
            setResultUrl(out.url);
            onResultCreated(out, run.title);
          }
        } else {
          const maskDataUrl = exportBwMaskDataUrl();
          setStatus(`Running ${CANVAS_BRAND} scene-reasoned inpaint (on-device)…`);
          const res = await executeGenerativeInpaint({
            sourceImageUrl: sourceUrl,
            maskDataUrl,
            prompt: prompt.trim(),
            modelId: inpaintModel,
          });
          const outUrl = res.newLayer?.src;
          if (!outUrl) throw new Error('Inpaint returned no output layer.');
          setResultUrl(outUrl);
          const rec = recordForgeOutput({
            title: `Inpaint · ${prompt.trim() || initialTitle || 'Selection'}`,
            prompt: res.promptApplied || prompt.trim(),
            url: outUrl,
            where: 'local',
            creditsSpent: 0,
            label: `${CANVAS_BRAND} Inpaint (${res.modelUsed || inpaintModel})`,
            width: res.newLayer.naturalWidth,
            height: res.newLayer.naturalHeight,
          });
          onResultCreated(rec.outputs[0], rec.title);
        }
      } else if (tab === 'outpaint') {
        const w = imgDimRef.current.w || 1024;
        const h = imgDimRef.current.h || 1024;
        const padX = Math.round(w * 0.25);
        const padY = Math.round(h * 0.25);
        const margins =
          outpaintPreset === 'wide'
            ? { left: padX, right: padX, top: 0, bottom: 0 }
            : outpaintPreset === 'tall'
            ? { left: 0, right: 0, top: padY, bottom: padY }
            : outpaintPreset === 'right'
            ? { left: 0, right: Math.round(w * 0.4), top: 0, bottom: 0 }
            : { left: Math.round(w * 0.18), right: Math.round(w * 0.18), top: Math.round(h * 0.18), bottom: Math.round(h * 0.18) };
        setStatus(`Running ${CANVAS_BRAND} contextual outpainting (on-device)…`);
        const res = await executeGenerativeOutpaint({
          sourceImageUrl: sourceUrl,
          outpaint: margins,
          prompt: prompt.trim(),
          modelId: inpaintModel === 'cloud:edit-image' ? 'auto' : inpaintModel,
        });
        const outUrl = res.newLayer?.src;
        if (!outUrl) throw new Error('Outpaint returned no expanded frame.');
        setResultUrl(outUrl);
        const rec = recordForgeOutput({
          title: `Outpaint (${outpaintPreset}) · ${initialTitle || 'Canvas'}`,
          prompt: res.promptApplied || prompt.trim(),
          url: outUrl,
          where: 'local',
          creditsSpent: 0,
          label: `${CANVAS_BRAND} Outpaint (${res.modelUsed || 'auto'})`,
          width: res.newLayer.naturalWidth,
          height: res.newLayer.naturalHeight,
        });
        onResultCreated(rec.outputs[0], rec.title);
      } else {
        const model = upscaleModels.find((m) => m.id === upscaleModelId) || upscaleModels[0];
        if (!model) throw new Error('No upscale model configured.');
        const run = await executeForgeRun(
          {
            model,
            prompt: prompt.trim() || 'Crisp natural micro-detail, faithful lighting',
            sourceImageUrl: sourceUrl,
            scaleFactor,
            creativity,
            resemblance,
            title: `Upscale ${scaleFactor}× · ${initialTitle || 'Image'}`,
          },
          (p) => setStatus(p.label),
        );
        const out = run.outputs[0];
        if (out) {
          setResultUrl(out.url);
          onResultCreated(out, run.title);
        }
      }
      setStatus('Done — saved to Plajah Forge history');
    } catch (err: any) {
      setError(err?.message || 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const activeOutput: MakeOutput | null = resultUrl
    ? { stepId: 'studio', url: resultUrl, mime: 'image/png', where: upscaleModelId.startsWith('local:') && tab === 'upscale' ? 'local' : 'cloud', picked: true }
    : null;

  const isLocalSelected =
    (tab === 'upscale' && upscaleModelId.startsWith('local:')) ||
    (tab !== 'upscale' && inpaintModel !== 'cloud:edit-image');

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-[640px]">
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleUploadImage} />

      {/* Left Tool Rail */}
      <aside
        className="lg:w-[290px] shrink-0 p-5 border-b lg:border-b-0 lg:border-r flex flex-col gap-4"
        style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--pj-accent-ink, #FF8C00)' }}>
              {CANVAS_BRAND} Tools Inside Forge
            </div>
            <h2 className="m-0 mt-0.5 text-[19px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
              Inpaint · Outpaint · Upscale
            </h2>
          </div>
          <button type="button" onClick={onBack} aria-label="Back to feed" className="w-9 h-9 rounded-full border flex items-center justify-center" style={{ borderColor: 'var(--pj-border-strong)' }}>
            <ArrowLeft size={16} />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-full border" style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}>
          {(
            [
              ['inpaint', 'Inpaint'],
              ['outpaint', 'Outpaint'],
              ['upscale', 'Upscale'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => { setTab(id); setError(null); }}
              className="h-8 rounded-full text-[12px] font-bold transition"
              style={{
                background: tab === id ? 'var(--pj-grad-brand)' : 'transparent',
                color: tab === id ? '#fff' : 'var(--pj-text-2)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="h-10 px-4 rounded-full border text-[12px] font-semibold inline-flex items-center justify-center gap-2"
          style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)' }}
        >
          <Upload size={14} /> {sourceUrl ? 'Replace Source Image' : 'Load Image from Device'}
        </button>

        {tab === 'inpaint' && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setEraser(false)}
                className="h-9 rounded-full border text-[12px] font-semibold inline-flex items-center justify-center gap-1"
                style={{
                  background: !eraser ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)',
                  borderColor: !eraser ? 'rgba(255,140,0,0.55)' : 'var(--pj-border)',
                }}
              >
                <Brush size={13} /> Brush
              </button>
              <button
                type="button"
                onClick={() => setEraser(true)}
                className="h-9 rounded-full border text-[12px] font-semibold inline-flex items-center justify-center gap-1"
                style={{
                  background: eraser ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)',
                  borderColor: eraser ? 'rgba(255,140,0,0.55)' : 'var(--pj-border)',
                }}
              >
                <Eraser size={13} /> Erase
              </button>
              <button
                type="button"
                onClick={clearMask}
                className="h-9 rounded-full border text-[12px] font-semibold inline-flex items-center justify-center gap-1"
                style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border)' }}
              >
                <RotateCcw size={13} /> Clear
              </button>
            </div>
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              <span className="flex justify-between">
                <span>Brush size</span>
                <span style={{ color: 'var(--pj-text-muted)' }}>{brushSize}px</span>
              </span>
              <input type="range" min={10} max={90} value={brushSize} onChange={(e) => setBrushSize(Number(e.target.value))} className="accent-[#D40055]" />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              <span>Fill engine</span>
              <select
                value={inpaintModel}
                onChange={(e) => setInpaintModel(e.target.value as any)}
                className="h-10 px-3 rounded-full border text-[12px] font-semibold outline-none"
                style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
              >
                {TELA_FILL_MODEL_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>{o.label} (Local Free)</option>
                ))}
                <option value="cloud:edit-image">☁ Cloud Edit Image (10 cr)</option>
              </select>
            </label>
          </div>
        )}

        {tab === 'outpaint' && (
          <div className="flex flex-col gap-3">
            <div className="text-[12px] font-semibold">Expand frame direction</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['wide', '↔ 16:9 Wide'],
                  ['tall', '↕ 9:16 Vertical'],
                  ['all', '⤢ Expand All'],
                  ['right', '→ Comic Bleed'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setOutpaintPreset(id)}
                  className="h-9 rounded-full border text-[12px] font-semibold"
                  style={{
                    background: outpaintPreset === id ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)',
                    borderColor: outpaintPreset === id ? 'rgba(255,140,0,0.55)' : 'var(--pj-border)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              <span>Outpaint model</span>
              <select
                value={inpaintModel === 'cloud:edit-image' ? 'auto' : inpaintModel}
                onChange={(e) => setInpaintModel(e.target.value as GenerativeFillModelId)}
                className="h-10 px-3 rounded-full border text-[12px] font-semibold outline-none"
                style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
              >
                {TELA_FILL_MODEL_OPTIONS.map((o) => (
                  <option key={o.id} value={o.id}>{o.label} (Local Free)</option>
                ))}
              </select>
            </label>
          </div>
        )}

        {tab === 'upscale' && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-1.5">
              {([2, 4] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setScaleFactor(f)}
                  className="h-9 rounded-full border text-[12px] font-bold"
                  style={{
                    background: scaleFactor === f ? 'rgba(255,140,0,0.18)' : 'var(--pj-glass-2)',
                    borderColor: scaleFactor === f ? 'rgba(255,140,0,0.55)' : 'var(--pj-border)',
                  }}
                >
                  {f}× Resolution
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              <span>Upscale model</span>
              <select
                value={upscaleModelId}
                onChange={(e) => setUpscaleModelId(e.target.value)}
                className="h-10 px-3 rounded-full border text-[12px] font-semibold outline-none"
                style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
              >
                {upscaleModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.runtime === 'local' ? `⚡ ${m.name} · Free (This PC)` : `☁ ${m.name} · ${m.creditsPerUnit} cr`}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              <span className="flex justify-between"><span>Creativity</span><span>{creativity}%</span></span>
              <input type="range" min={0} max={100} value={creativity} onChange={(e) => setCreativity(Number(e.target.value))} className="accent-[#D40055]" />
            </label>
            <label className="flex flex-col gap-1 text-[12px] font-semibold">
              <span className="flex justify-between"><span>Resemblance</span><span>{resemblance}%</span></span>
              <input type="range" min={0} max={100} value={resemblance} onChange={(e) => setResemblance(Number(e.target.value))} className="accent-[#D40055]" />
            </label>
          </div>
        )}

        {activeOutput && (
          <div className="mt-auto pt-3 border-t flex flex-col gap-2" style={{ borderColor: 'var(--pj-border)' }}>
            <button
              type="button"
              onClick={() => onPushOutput(activeOutput, `${tab} · ${initialTitle || 'Plajah Forge'}`)}
              className="h-10 px-4 rounded-full border text-[12px] font-bold inline-flex items-center justify-center gap-2"
              style={{ background: 'var(--pj-glass-2)', borderColor: 'var(--pj-border-strong)' }}
            >
              <Share2 size={14} /> Push Result Anywhere…
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceUrl(activeOutput.url);
                setResultUrl(null);
                clearMask();
              }}
              className="h-9 px-4 rounded-full border text-[12px] font-semibold"
              style={{ borderColor: 'var(--pj-border)' }}
            >
              Use Result as New Source
            </button>
          </div>
        )}
      </aside>

      {/* Main Canvas Stage */}
      <main className="flex-1 p-5 lg:p-8 flex flex-col items-center justify-center gap-4 min-w-0">
        {!sourceUrl ? (
          <div
            className="w-full max-w-2xl aspect-[16/10] rounded-3xl border-2 border-dashed flex flex-col items-center justify-center gap-3 p-6 text-center"
            style={{ borderColor: 'var(--pj-border-strong)', background: 'var(--pj-glass-1)' }}
          >
            <Wand2 size={32} style={{ color: 'var(--pj-accent-ink, #FF8C00)' }} />
            <h3 className="m-0 text-[18px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>
              Drop an image to Inpaint, Outpaint, or Upscale
            </h3>
            <p className="m-0 max-w-sm text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>
              Pick any creation from the Forge feed or load a photo from your device.
            </p>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="h-11 px-6 rounded-full text-white text-[13px] font-bold inline-flex items-center gap-2"
              style={{ background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)' }}
            >
              <Upload size={15} /> Load Image
            </button>
          </div>
        ) : (
          <>
            <div
              className="relative w-full max-w-[780px] aspect-[16/10] rounded-[24px] overflow-hidden border flex items-center justify-center bg-black/40"
              style={{ borderColor: 'var(--pj-border-strong)' }}
            >
              {/* Before/After split view when result exists */}
              {resultUrl ? (
                <div className="relative w-full h-full flex items-center justify-center overflow-hidden">
                  <img src={sourceUrl} alt="Before" className="max-w-full max-h-full object-contain select-none" />
                  <div
                    className="absolute inset-0 flex items-center justify-center overflow-hidden"
                    style={{ clipPath: `inset(0 0 0 ${splitPct}%)` }}
                  >
                    <img src={resultUrl} alt="After" className="max-w-full max-h-full object-contain select-none" />
                  </div>
                  <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-lg" style={{ left: `${splitPct}%` }} />
                  <span className="pointer-events-none absolute left-3 top-3 px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-semibold">Original</span>
                  <span className="pointer-events-none absolute right-3 top-3 px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-bold">Forged Result</span>
                </div>
              ) : (
                <div
                  className="relative flex items-center justify-center transition-all duration-300"
                  style={{
                    width: tab === 'outpaint' ? (outpaintPreset === 'tall' ? '56%' : '72%') : '100%',
                    height: tab === 'outpaint' ? (outpaintPreset === 'wide' ? '92%' : '74%') : '100%',
                  }}
                >
                  <img
                    src={sourceUrl}
                    alt="Source"
                    onLoad={(e) => {
                      imgDimRef.current = { w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight };
                    }}
                    className="w-full h-full object-contain select-none pointer-events-none"
                  />
                  {tab === 'inpaint' && (
                    <canvas
                      ref={canvasRef}
                      width={780}
                      height={488}
                      onPointerDown={(e) => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        paintingRef.current = true;
                        paintAt(e);
                      }}
                      onPointerMove={(e) => { if (paintingRef.current) paintAt(e); }}
                      onPointerUp={() => { paintingRef.current = false; }}
                      className="absolute inset-0 w-full h-full cursor-crosshair touch-none"
                    />
                  )}
                </div>
              )}

              {tab === 'outpaint' && !resultUrl && (
                <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/75 text-white text-[11px] font-semibold inline-flex items-center gap-1.5">
                  <Expand size={12} /> Expanding outer canvas ({outpaintPreset})
                </div>
              )}
            </div>

            {resultUrl && (
              <div className="w-full max-w-[780px] flex items-center gap-3 text-[12px] font-semibold">
                <span>Before</span>
                <input type="range" min={2} max={98} value={splitPct} onChange={(e) => setSplitPct(Number(e.target.value))} className="flex-1 accent-[#D40055]" />
                <span>After</span>
              </div>
            )}

            {/* Prompt + ONE Primary CTA */}
            <form
              onSubmit={(e) => { e.preventDefault(); void handleRun(); }}
              className="w-full max-w-[780px] rounded-full p-2 border flex items-center gap-2"
              style={{ background: 'var(--pj-glass-1)', borderColor: 'var(--pj-border-strong)' }}
            >
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  tab === 'inpaint'
                    ? 'Leave blank to remove object cleanly, or describe what to paint in…'
                    : tab === 'outpaint'
                    ? 'Optional guidance for the expanded scene…'
                    : 'Optional detail guidance (e.g. crisp fabric texture, film grain)…'
                }
                className="flex-1 min-w-0 bg-transparent border-0 outline-none text-[14px] px-3"
                style={{ color: 'var(--pj-text)' }}
              />
              <button
                type="submit"
                disabled={busy}
                className="h-[42px] px-5 rounded-full border-0 text-white text-[13px] font-bold inline-flex items-center gap-2 shrink-0 disabled:opacity-60"
                style={{ background: 'var(--pj-grad-brand)', boxShadow: 'var(--pj-glow-brand)' }}
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                {busy
                  ? 'Working…'
                  : `${tab === 'upscale' ? `Upscale ${scaleFactor}×` : tab === 'outpaint' ? 'Outpaint' : 'Synthesize'} · ${isLocalSelected ? 'Free' : 'Cloud'}`}
              </button>
            </form>

            {status && !error && (
              <p className="m-0 text-[12px] font-medium" style={{ color: 'var(--pj-text-muted)' }}>{status}</p>
            )}
            {error && (
              <p className="m-0 text-[12px] font-semibold text-red-400">{error}</p>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default ForgeCanvasStudio;
