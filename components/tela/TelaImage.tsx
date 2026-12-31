/**
 * TelaImage — the raster device (P2). A stack of image layers, each with a
 * position, scale, opacity, CSS blend mode and NON-DESTRUCTIVE adjustments
 * (brightness / contrast / saturation / exposure / blur) applied through CSS
 * `filter`. This is P2-honest: a GPU/canvas bake is a later push; nothing here
 * mutates pixels, so every adjustment is reversible.
 *
 * Uploads go to Firebase Storage under users/{uid}/tela/… (services/telaAssets);
 * guests get a session-only object: URL and the layer is flagged sessionOnly.
 * Every mutation is ops-shaped through the parent (add / update / delete /
 * reorder layer), ids stable.
 */
import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Link as LinkIcon, Eye, EyeOff, ChevronUp, ChevronDown, Trash2, Loader2, Wand2, Sparkles, Square, Circle, Lasso, FlipHorizontal, Paintbrush, Eraser, Palette, Pipette, SlidersHorizontal, Printer, X, Film } from 'lucide-react';
import type { TelaImageDevice, TelaImageLayer, TelaImageAdjust, TelaBlendMode, TelaLayerMask } from '../../types';
import { uploadTelaImage } from '../../services/telaAssets';
import { executeGenerativeInpaint, type GenerativeFillModelId } from '../../services/tela/telaInpaintService';
import { classifyTelaAsset } from '../../services/telaCreativeEngine';
import { samSegmentationService } from '../../services/samSegmentationService';
import TelaImageSelectionOverlay from './TelaImageSelectionOverlay';
import { invertSelection, type Selection, type SelectionTool } from '../../services/tela/raster/selectionWorkflow';
import { isCameraRawFile, decodeCameraRawFile } from '../../services/tela/rawImageService';
import { sampleCanvasPixel, type SamplerResult, type SampleAperture } from '../../services/tela/raster/colorSampler';
import type { ColorSpaceId } from '../../services/tela/raster/colorWorkspace';
import TelaColorLoupe from './color/TelaColorLoupe';
import TelaColoristSuite, {
  type ColorWheelState,
  DEFAULT_WHEELS,
  type ColorCurvesState,
  DEFAULT_CURVES,
} from './color/TelaColoristSuite';
import { CREATIVE_LOOKS } from '../../services/photoEditingService';
import { getLutById, lutToCssFilter } from '../../services/color/cinematicLutLibrary';
import { TelaLookGallery } from './color/TelaLookGallery';
import { useTelaFillModels } from './useTelaFillModels';
import { AnimatePresence } from 'motion/react';
import {
  countImageLayerEffects,
  layerStyleToCssFilter,
  layerStyleToInnerBoxShadow,
  type LayerStyleClipboard,
} from '../../services/tela/layerStyleUtils';
import LayerEffectsDrawer from './layers/LayerEffectsDrawer';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

export const NEUTRAL_ADJUST: TelaImageAdjust = {
  brightness: 1,
  contrast: 1,
  saturate: 1,
  exposure: 0,
  blur: 0,
  warmth: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  vignette: 0,
  grain: 0,
  activeLutId: undefined,
  lutStrength: 1.0,
};

const newLayerId = () => `lyr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

/** Adjustments → a CSS `filter` string. Exposure (stops) folds into brightness. */
export function imageFilter(a: TelaImageAdjust): string {
  const exposure = Math.pow(2, a.exposure || 0);
  const parts = [
    `brightness(${(a.brightness ?? 1) * exposure})`,
    `contrast(${a.contrast ?? 1})`,
    `saturate(${a.saturate ?? 1})`,
  ];
  if (a.blur && a.blur > 0) parts.push(`blur(${a.blur}px)`);

  // Warmth & Tint color temperature shift
  if (a.warmth && Math.abs(a.warmth) > 0.5) {
    if (a.warmth > 0) {
      parts.push(`sepia(${(a.warmth * 0.35 / 100).toFixed(3)})`);
    } else {
      parts.push(`hue-rotate(${(a.warmth * 0.25).toFixed(1)}deg)`);
    }
  }
  if (a.tint && Math.abs(a.tint) > 0.5) {
    parts.push(`hue-rotate(${(a.tint * 0.25).toFixed(1)}deg)`);
  }

  // Active Master Cinematic / Camera 3D LUT
  if (a.activeLutId) {
    const lut = getLutById(a.activeLutId);
    if (lut) {
      const lutFilter = lutToCssFilter(lut, a.lutStrength ?? 1.0);
      if (lutFilter) parts.push(lutFilter);
    }
  }

  return parts.join(' ');
}

export function imageMaskStyle(mask?: TelaLayerMask): React.CSSProperties {
  if (!mask?.enabled) return {};
  if (mask.kind === 'LUMA_GRADIENT') {
    const black = Math.max(0, Math.min(1, mask.blackPoint ?? 0)), white = Math.max(0, Math.min(1, mask.whitePoint ?? 1));
    const mid = Math.max(black, Math.min(white, mask.midpoint ?? .5));
    const low = mask.invert ? '#fff' : '#000', high = mask.invert ? '#000' : '#fff';
    const ramp = `linear-gradient(${mask.angle ?? 90}deg,${low} ${black * 100}%,#888 ${mid * 100}%,${high} ${white * 100}%)`;
    return { maskImage: ramp, WebkitMaskImage: ramp, maskMode: 'luminance' as any, WebkitMaskRepeat: 'no-repeat', maskRepeat: 'no-repeat' };
  }
  if (mask.kind === 'ALPHA_IMAGE' && mask.src) return { maskImage: `url(${JSON.stringify(mask.src)})`, WebkitMaskImage: `url(${JSON.stringify(mask.src)})`, maskSize: '100% 100%', WebkitMaskSize: '100% 100%', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' };
  if (mask.kind === 'SHAPE') return { clipPath: mask.shape === 'ELLIPSE' ? 'ellipse(50% 50% at 50% 50%)' : mask.shape === 'ROUNDED' ? 'inset(0 round 10%)' : 'inset(0)' };
  return {};
}

const BLEND_MODES: TelaBlendMode[] = [
  'normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten',
  'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion',
  'hue', 'saturation', 'color', 'luminosity',
];

// ── Per-layer controls (reused by inline panel AND the Studio panel) ──────────

export const TelaImageLayerControls: React.FC<{
  layer: TelaImageLayer;
  onUpdate: (patch: Partial<TelaImageLayer>) => void;
  onAddLayer?: (layer: TelaImageLayer) => void;
  canvasDims?: { width: number; height: number };
}> = ({ layer, onUpdate, onAddLayer, canvasDims }) => {
  const [isSegmenting, setIsSegmenting] = useState(false);
  const [segmentFeedback, setSegmentFeedback] = useState<string | null>(null);
  const [inpaintPrompt, setInpaintPrompt] = useState('');
  const [inpaintModel, setInpaintModel] = useState<GenerativeFillModelId>('auto');
  const fillModels = useTelaFillModels();
  const [isInpainting, setIsInpainting] = useState(false);
  const [inpaintFeedback, setInpaintFeedback] = useState<string | null>(null);
  const [lookGalleryOpen, setLookGalleryOpen] = useState(false);

  const handleGenerativeInpaint = async () => {
    if (!layer.src) return;
    setIsInpainting(true);
    setInpaintFeedback('Reasoning canvas context & synthesizing on-device…');
    try {
      const W = canvasDims?.width || layer.intrinsicWidth || 1024;
      const H = canvasDims?.height || layer.intrinsicHeight || 1024;
      const maskDataUrl = layer.mask?.src || undefined;
      const res = await executeGenerativeInpaint(
        {
          sourceImageUrl: layer.src,
          maskDataUrl,
          prompt: inpaintPrompt.trim(),
          modelId: inpaintModel,
        },
        { width: W, height: H }
      );
      if (res?.newLayer) {
        if (onAddLayer) {
          onAddLayer(res.newLayer);
        } else {
          onUpdate({ ...res.newLayer });
        }
        const sr = res.sceneReasoning;
        setInpaintFeedback(
          sr
            ? `✨ ${res.modelUsed || 'On-device fill'} · ${sr.intentLabel} (${res.ms || 0}ms)`
            : `Synthesized ${res.modelUsed || res.engine || 'fill'} in ${res.ms || 0}ms`
        );
        setTimeout(() => setInpaintFeedback(null), 4000);
      }
    } catch (err: any) {
      setInpaintFeedback(`Inpaint error: ${err.message || 'failed'}`);
      setTimeout(() => setInpaintFeedback(null), 3500);
    } finally {
      setIsInpainting(false);
    }
  };

  const handleSamCutout = async (invert = false) => {
    if (!layer.src) return;
    setIsSegmenting(true);
    setSegmentFeedback('SAM + Alpha Matting (isolating hair, fringes & pass-through)…');
    try {
      const res = await samSegmentationService.segment(layer.src, {
        points: [{ x: 0.5, y: 0.5, label: 1 }],
        feather: 0.005,
        invert,
        refineHairAndFringes: true,
        hairFringeRadius: 20,
        passThroughSensitivity: 0.78,
        decontaminateColors: 0.92,
      });
      if (res?.maskDataUrl) {
        onUpdate({
          mask: {
            kind: 'ALPHA_IMAGE',
            enabled: true,
            src: res.maskDataUrl,
            invert: false,
          },
        });
        const m = res.mattingMetrics;
        const msg = m
          ? `Matted: ${m.hairFringePixelsDetected} hair/fringe px · ${m.passThroughHolesPunched} pass-through gaps removed`
          : 'Subject matted with hair & fringe isolation';
        setSegmentFeedback(msg);
        setTimeout(() => setSegmentFeedback(null), 3500);
      } else {
        setSegmentFeedback('Cutout failed: could not isolate subject');
        setTimeout(() => setSegmentFeedback(null), 3000);
      }
    } catch (err: any) {
      setSegmentFeedback(err?.message || 'Error segmenting image');
      setTimeout(() => setSegmentFeedback(null), 3000);
    } finally {
      setIsSegmenting(false);
    }
  };

  const lbl: React.CSSProperties = { fontSize: 10, fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', marginBottom: 3 };
  const a = layer.adjust;
  const slider = (key: keyof TelaImageAdjust, label: string, min: number, max: number, step: number, fmt: (v: number) => string) => (
    <div style={{ marginBottom: 9 }}>
      <div style={lbl}>{label} <span style={{ color: 'rgba(255,255,255,0.7)' }}>{fmt(a[key])}</span></div>
      <input type="range" min={min} max={max} step={step} value={a[key]} onChange={e => onUpdate({ adjust: { ...a, [key]: +e.target.value } })} style={{ width: '100%', accentColor: 'var(--pj-magenta,#D40055)' }} />
    </div>
  );
  return (
    <div style={{ color: '#fff' }}>
      <div style={{ marginBottom: 9 }}>
        <div style={lbl}>Opacity {Math.round(layer.opacity * 100)}%</div>
        <input type="range" min={0} max={1} step={0.01} value={layer.opacity} onChange={e => onUpdate({ opacity: +e.target.value })} style={{ width: '100%', accentColor: 'var(--pj-magenta,#D40055)' }} />
      </div>
      <div style={{ marginBottom: 9 }}>
        <div style={lbl}>Scale {a ? Math.round(layer.scale * 100) : 100}%</div>
        <input type="range" min={0.1} max={3} step={0.01} value={layer.scale} onChange={e => onUpdate({ scale: +e.target.value })} style={{ width: '100%', accentColor: 'var(--pj-magenta,#D40055)' }} />
      </div>
      <div style={{ marginBottom: 11 }}>
        <div style={lbl}>Rotation {Math.round(layer.rotation || 0)}°</div>
        <input type="range" min={-180} max={180} step={1} value={layer.rotation || 0} onChange={e => onUpdate({ rotation: +e.target.value })} style={{ width: '100%', accentColor: 'var(--pj-magenta,#D40055)' }} />
      </div>
      <div style={{ marginBottom: 11, padding: 8, borderRadius: 9, background: 'rgba(255,255,255,.035)', border: '1px solid rgba(255,255,255,.08)' }}>
        <div style={lbl}>Layer mask · black hides / white reveals</div>
        <div className="flex items-center gap-2">
          <select value={layer.mask?.kind || 'NONE'} onChange={e => onUpdate({ mask: e.target.value === 'NONE' ? undefined : { kind: e.target.value as TelaLayerMask['kind'], enabled: true, angle: 90, blackPoint: 0, midpoint: .5, whitePoint: 1, shape: 'ELLIPSE' } })} style={{ flex: 1, height: 30, padding: '0 7px', borderRadius: 8, background: '#17131d', border: '1px solid rgba(255,255,255,.14)', color: '#fff', fontSize: 11 }}><option value="NONE">No mask</option><option value="LUMA_GRADIENT">Luminance gradient</option><option value="ALPHA_IMAGE">Alpha channel image</option><option value="SHAPE">Shape matte</option></select>
          {layer.mask && <button onClick={() => onUpdate({ mask: { ...layer.mask!, invert: !layer.mask!.invert } })} className="h-[30px] px-2 rounded-[8px] text-[9px] font-extrabold" style={{ color: layer.mask.invert ? '#8ff5ff' : 'rgba(255,255,255,.55)', background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)' }}>Invert</button>}
        </div>
        {layer.mask?.kind === 'LUMA_GRADIENT' && <div className="mt-2"><div style={lbl}>Angle {Math.round(layer.mask.angle || 0)}°</div><input type="range" min={-180} max={180} value={layer.mask.angle || 0} onChange={e => onUpdate({ mask: { ...layer.mask!, angle: +e.target.value } })} style={{ width:'100%', accentColor:'var(--pj-cyan,#00DAF3)' }}/><div className="grid grid-cols-3 gap-2 mt-1">{(['blackPoint','midpoint','whitePoint'] as const).map((key, index) => <label key={key} className="text-[8px] uppercase text-white/35">{['Black','Mid','White'][index]}<input type="range" min={0} max={1} step={.01} value={layer.mask?.[key] ?? index * .5} onChange={e => onUpdate({ mask: { ...layer.mask!, [key]: +e.target.value } })} className="w-full"/></label>)}</div></div>}
        {layer.mask?.kind === 'SHAPE' && <select value={layer.mask.shape || 'ELLIPSE'} onChange={e => onUpdate({ mask: { ...layer.mask!, shape: e.target.value as 'RECT'|'ELLIPSE'|'ROUNDED' } })} className="mt-2 w-full h-8 rounded-[8px] px-2 text-[10px] text-white" style={{ background:'#17131d', border:'1px solid rgba(255,255,255,.12)' }}><option value="RECT">Rectangle matte</option><option value="ELLIPSE">Ellipse matte</option><option value="ROUNDED">Rounded matte</option></select>}
        {layer.mask?.kind === 'ALPHA_IMAGE' && <input value={layer.mask.src || ''} onChange={e => onUpdate({ mask: { ...layer.mask!, src: e.target.value } })} placeholder="Mask image URL / alpha channel" className="mt-2 w-full h-8 rounded-[8px] px-2 text-[10px] text-white outline-none" style={{ background:'#17131d', border:'1px solid rgba(255,255,255,.12)' }}/>}

        <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid rgba(255,255,255,.06)' }}>
          <button
            type="button"
            disabled={isSegmenting}
            onClick={() => handleSamCutout(false)}
            className="w-full h-[32px] rounded-[8px] flex items-center justify-center gap-2 text-[10px] font-bold tracking-wide uppercase transition-all"
            style={{
              background: 'linear-gradient(135deg, rgba(212,0,85,0.25), rgba(181,108,255,0.25))',
              border: '1px solid rgba(181,108,255,0.4)',
              color: '#f4f2ff',
              cursor: isSegmenting ? 'wait' : 'pointer',
            }}
          >
            {isSegmenting ? (
              <>
                <Loader2 size={12} className="animate-spin text-purple-300" />
                <span>Segmenting with SAM…</span>
              </>
            ) : (
              <>
                <Wand2 size={12} className="text-purple-300" />
                <span>Meta SAM Magic Cutout</span>
              </>
            )}
          </button>
          {segmentFeedback && (
            <div className="mt-1 text-[9px] text-purple-200/80 text-center font-medium">
              {segmentFeedback}
            </div>
          )}
        </div>

        {/* Generative Fill & Inpaint Section */}
        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,.08)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
            <div style={lbl}>Generative Fill & Inpaint</div>
            <span style={{ fontSize: 9, fontWeight: 700, color: '#38bdf8' }}>⚡ On-device · Auto</span>
          </div>

          <select
            value={inpaintModel}
            onChange={(e) => setInpaintModel(e.target.value as GenerativeFillModelId)}
            style={{
              width: '100%',
              height: 26,
              borderRadius: 6,
              background: '#14121a',
              border: '1px solid rgba(0,218,243,.32)',
              color: '#8ff5ff',
              fontSize: 10,
              fontWeight: 700,
              padding: '0 6px',
              outline: 'none',
              marginBottom: 5,
            }}
          >
            {fillModels.map((o) => (
              <option key={o.id} value={o.id} disabled={!o.available}>{o.label}</option>
            ))}
          </select>

          <input
            type="text"
            value={inpaintPrompt}
            onChange={(e) => setInpaintPrompt(e.target.value)}
            placeholder="Describe what to generate (or blank for AI Scene Fill)…"
            style={{
              width: '100%',
              height: 28,
              borderRadius: 6,
              background: '#14121a',
              border: '1px solid rgba(255,255,255,.14)',
              color: '#fff',
              fontSize: 10,
              padding: '0 8px',
              outline: 'none',
              marginBottom: 6,
            }}
          />

          <button
            type="button"
            disabled={isInpainting}
            onClick={handleGenerativeInpaint}
            className="w-full h-[32px] rounded-[8px] flex items-center justify-center gap-2 text-[10px] font-bold tracking-wide uppercase transition-all"
            style={{
              background: 'linear-gradient(135deg, rgba(0,218,243,0.3), rgba(107,0,153,0.3))',
              border: '1px solid rgba(0,218,243,0.4)',
              color: '#e2f8ff',
              cursor: isInpainting ? 'wait' : 'pointer',
            }}
          >
            {isInpainting ? (
              <>
                <Loader2 size={12} className="animate-spin text-cyan-300" />
                <span>{inpaintFeedback || 'Synthesizing Fill Layer…'}</span>
              </>
            ) : (
              <>
                <Sparkles size={12} className="text-cyan-300" />
                <span>Synthesize Fill Layer</span>
              </>
            )}
          </button>
          {inpaintFeedback && !isInpainting && (
            <div className="mt-1 text-[9px] text-cyan-200/80 text-center font-medium">
              {inpaintFeedback}
            </div>
          )}
        </div>
      </div>
      <div style={{ marginBottom: 11 }}>
        <div style={lbl}>Blend</div>
        <select value={layer.blend} onChange={e => onUpdate({ blend: e.target.value as TelaBlendMode })} style={{ width: '100%', height: 30, padding: '0 8px', borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#fff', fontSize: 12, outline: 'none', textTransform: 'capitalize' }}>
          {BLEND_MODES.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
      </div>

      {/* Master Cinematic Looks & 3D LUT Section */}
      {(() => {
        const currentLut = layer.adjust?.activeLutId ? getLutById(layer.adjust.activeLutId) : undefined;
        return (
          <div style={{ marginBottom: 12, padding: 8, borderRadius: 9, background: 'rgba(212,0,85,0.06)', border: '1px solid rgba(212,0,85,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <div style={{ ...lbl, color: 'var(--pj-magenta,#D40055)', marginBottom: 0 }}>Cinematic Look & 3D LUT</div>
              {currentLut && (
                <span style={{ fontSize: 9, fontWeight: 700, color: 'rgba(255,255,255,0.6)' }}>
                  {Math.round((layer.adjust?.lutStrength ?? 1) * 100)}%
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setLookGalleryOpen(true)}
              style={{
                width: '100%',
                height: 32,
                borderRadius: 8,
                background: currentLut
                  ? 'linear-gradient(135deg, rgba(212,0,85,0.3), rgba(181,108,255,0.3))'
                  : 'rgba(255,255,255,0.08)',
                border: currentLut ? '1px solid rgba(212,0,85,0.45)' : '1px solid rgba(255,255,255,0.15)',
                color: '#fff',
                fontSize: 11,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <Film size={13} style={{ color: currentLut?.accentColor || 'var(--pj-magenta,#D40055)' }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 170 }}>
                {currentLut ? currentLut.name : 'Choose Cinematic LUT…'}
              </span>
            </button>

            {currentLut && (
              <div style={{ marginTop: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                  <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', fontWeight: 700 }}>LUT Intensity</span>
                  <button
                    type="button"
                    onClick={() => onUpdate({ adjust: { ...layer.adjust, activeLutId: undefined, lutStrength: 1.0 } })}
                    style={{ fontSize: 9, color: '#f87171', background: 'transparent', border: 'none', cursor: 'pointer', padding: 0 }}
                  >
                    Remove
                  </button>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={layer.adjust?.lutStrength ?? 1}
                  onChange={e => onUpdate({ adjust: { ...layer.adjust, lutStrength: +e.target.value } })}
                  style={{ width: '100%', accentColor: 'var(--pj-magenta,#D40055)' }}
                />
              </div>
            )}
          </div>
        );
      })()}

      <div style={{ ...lbl, marginBottom: 6, color: 'rgba(255,255,255,0.55)' }}>Adjustments · non-destructive</div>
      {slider('exposure', 'Exposure', -2, 2, 0.01, v => (v > 0 ? '+' : '') + v.toFixed(2))}
      {slider('brightness', 'Brightness', 0, 2, 0.01, v => v.toFixed(2))}
      {slider('contrast', 'Contrast', 0, 2, 0.01, v => v.toFixed(2))}
      {slider('saturate', 'Saturation', 0, 2, 0.01, v => v.toFixed(2))}
      {slider('warmth', 'Warmth (Kelvin)', -100, 100, 1, v => (v > 0 ? '+' : '') + Math.round(v))}
      {slider('tint', 'Tint (Magenta/Green)', -100, 100, 1, v => (v > 0 ? '+' : '') + Math.round(v))}
      {slider('blur', 'Blur', 0, 20, 0.1, v => v.toFixed(1) + 'px')}
      <button
        onClick={() => onUpdate({ adjust: { ...NEUTRAL_ADJUST } })}
        style={{ width: '100%', height: 28, marginTop: 2, borderRadius: 8, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: 'rgba(255,255,255,0.7)', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
      >
        Reset adjustments
      </button>

      {/* Look Gallery Modal */}
      {lookGalleryOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0, 0, 0, 0.78)',
            backdropFilter: 'blur(10px)',
            padding: 16,
          }}
          onClick={() => setLookGalleryOpen(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 780,
              maxHeight: '90vh',
              overflow: 'hidden',
              borderRadius: 16,
              boxShadow: '0 25px 60px rgba(0,0,0,0.85)',
              border: '1px solid rgba(255,255,255,0.15)',
              background: '#0d0b14',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <TelaLookGallery
              currentLayer={layer}
              sampleImageUrl={layer.src}
              onApplyLut={(lut, strength) => {
                onUpdate({
                  adjust: {
                    ...layer.adjust,
                    activeLutId: lut.id,
                    lutStrength: strength,
                    warmth: Math.round((lut.toneCurve.warmth || 0) * strength),
                    tint: Math.round((lut.toneCurve.tint || 0) * strength),
                  }
                });
              }}
              onClearLut={() => {
                onUpdate({
                  adjust: {
                    ...layer.adjust,
                    activeLutId: undefined,
                    lutStrength: 1.0,
                  }
                });
              }}
              onClose={() => setLookGalleryOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
};

// ── The device ────────────────────────────────────────────────────────────────

interface TelaImageProps {
  device: TelaImageDevice;
  readOnly?: boolean;
  chrome?: boolean;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  onAddLayer: (layer: TelaImageLayer) => void;
  onUpdateLayer: (layerId: string, patch: Partial<TelaImageLayer>) => void;
  onDeleteLayer: (layerId: string) => void;
  onReorder: (layerId: string, toIndex: number) => void;
  onLayerContextMenu?: (event: React.MouseEvent, layer: TelaImageLayer) => void;
  layerContextBindings?: (layer: TelaImageLayer) => { onContextMenu: (event: React.MouseEvent) => void; onPointerDown: (event: React.PointerEvent) => void; onPointerMove: (event: React.PointerEvent) => void; onPointerUp: () => void; onPointerCancel: () => void };
  interactionScale?: number;
  snap?: { enabled: boolean; x: number[]; y: number[]; threshold?: number };
  selectionTool?: SelectionTool;
  onSelectionToolChange?: (tool: SelectionTool) => void;
  selection?: Selection | null;
  onRasterSelectionChange?: (selection: Selection | null) => void;
  coloristOpen?: boolean;
  onColoristOpenChange?: (open: boolean) => void;
  eyedropperActive?: boolean;
  onEyedropperActiveChange?: (active: boolean) => void;
  colorSpace?: ColorSpaceId;
  onColorSpaceChange?: (cs: ColorSpaceId) => void;
  softProofing?: boolean;
  onSoftProofingChange?: (sp: boolean) => void;
  cmykPlate?: 'composite' | 'cyan' | 'magenta' | 'yellow' | 'black';
  onCmykPlateChange?: (plate: 'composite' | 'cyan' | 'magenta' | 'yellow' | 'black') => void;
  wheels?: ColorWheelState;
  onWheelsChange?: (wheels: ColorWheelState) => void;
  curves?: ColorCurvesState;
  onCurvesChange?: (curves: ColorCurvesState) => void;
}

export function makeImageLayer(src: string, name: string, extra?: Partial<TelaImageLayer>): TelaImageLayer {
  return {
    id: newLayerId(), name, src, x: 0, y: 0, scale: 1, opacity: 1,
    blend: 'normal', visible: true, adjust: { ...NEUTRAL_ADJUST }, ...extra,
  };
}

const TelaLottieLayer: React.FC<{ layer: TelaImageLayer; style: React.CSSProperties; onReady: (w: number, h: number) => void; onPointerDown?: React.PointerEventHandler<HTMLCanvasElement>; onPointerMove?: React.PointerEventHandler<HTMLCanvasElement>; onPointerUp?: React.PointerEventHandler<HTMLCanvasElement>; onPointerCancel?: React.PointerEventHandler<HTMLCanvasElement>; onContextMenu?: React.MouseEventHandler<HTMLCanvasElement> }> = ({ layer, style, onReady, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onContextMenu }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let player: any; let alive = true;
    void (async () => { try { const mod: any = await import('@lottiefiles/dotlottie-web'); const Ctor = mod.DotLottie ?? mod.default?.DotLottie; if (!alive || !Ctor || !ref.current) return; const w = layer.intrinsicWidth || 512, h = layer.intrinsicHeight || 512; ref.current.width = w; ref.current.height = h; onReady(w, h); player = new Ctor({ canvas: ref.current, src: layer.src, loop: true, autoplay: true }); } catch (error) { console.warn('[Tela] Lottie layer could not start', error); } })();
    return () => { alive = false; try { player?.destroy?.(); } catch { /* noop */ } };
  }, [layer.src]);
  return <canvas ref={ref} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onContextMenu={onContextMenu} style={style}/>;
};

const TelaImage: React.FC<TelaImageProps> = (props) => {
  const { device, readOnly, chrome = true, onAddLayer, onUpdateLayer, onDeleteLayer, onReorder } = props;
  const [selI, setSelI] = useState<string | null>(null);
  const [selIdsI, setSelIdsI] = useState<string[]>([]);
  const selectedId = props.selectedId !== undefined ? props.selectedId : selI;
  const selectedIds = props.selectedIds !== undefined ? props.selectedIds : selIdsI;
  const selectMany = (ids: string[]) => {
    const next = [...new Set(ids)].filter(id => device.layers.some(layer => layer.id === id));
    const primary = next.at(-1) || null;
    setSelIdsI(next); setSelI(primary); props.onSelectionChange?.(next); props.onSelect?.(primary);
  };
  const select = (id: string | null) => selectMany(id ? [id] : []);

  // Selection Workflow State (internal fallback if not controlled by parent Studio)
  const [internalTool, setInternalTool] = useState<SelectionTool>('none');
  const [internalSelection, setInternalSelection] = useState<Selection | null>(null);
  const activeTool = props.selectionTool !== undefined ? props.selectionTool : internalTool;
  const onToolChange = props.onSelectionToolChange || setInternalTool;
  const activeRasterSelection = props.selection !== undefined ? props.selection : internalSelection;
  const onRasterSelectionChange = props.onRasterSelectionChange || setInternalSelection;

  // Colorist Suite & Eyedropper State
  const [coloristOpenInternal, setColoristOpenInternal] = useState(false);
  const coloristOpen = props.coloristOpen !== undefined ? props.coloristOpen : coloristOpenInternal;
  const setColoristOpen = props.onColoristOpenChange || setColoristOpenInternal;

  const [eyedropperActiveInternal, setEyedropperActiveInternal] = useState(false);
  const eyedropperActive = props.eyedropperActive !== undefined ? props.eyedropperActive : eyedropperActiveInternal;
  const setEyedropperActive = props.onEyedropperActiveChange || setEyedropperActiveInternal;

  const [colorSpaceInternal, setColorSpaceInternal] = useState<ColorSpaceId>('srgb');
  const colorSpace = props.colorSpace !== undefined ? props.colorSpace : colorSpaceInternal;
  const setColorSpace = props.onColorSpaceChange || setColorSpaceInternal;

  const [softProofingInternal, setSoftProofingInternal] = useState(false);
  const softProofing = props.softProofing !== undefined ? props.softProofing : softProofingInternal;
  const setSoftProofing = props.onSoftProofingChange || setSoftProofingInternal;

  const [cmykPlateInternal, setCmykPlateInternal] = useState<'composite' | 'cyan' | 'magenta' | 'yellow' | 'black'>('composite');
  const cmykPlate = props.cmykPlate !== undefined ? props.cmykPlate : cmykPlateInternal;
  const setCmykPlate = props.onCmykPlateChange || setCmykPlateInternal;

  const [wheelsInternal, setWheelsInternal] = useState<ColorWheelState>(DEFAULT_WHEELS);
  const wheels = props.wheels !== undefined ? props.wheels : wheelsInternal;
  const setWheels = props.onWheelsChange || setWheelsInternal;

  const [curvesInternal, setCurvesInternal] = useState<ColorCurvesState>(DEFAULT_CURVES);
  const curves = props.curves !== undefined ? props.curves : curvesInternal;
  const setCurves = props.onCurvesChange || setCurvesInternal;

  const [currentSample, setCurrentSample] = useState<SamplerResult | null>(null);
  const [sampleAperture, setSampleAperture] = useState<SampleAperture>(1);
  const [loupeCoords, setLoupeCoords] = useState<{ x: number; y: number } | null>(null);
  const [sampleToast, setSampleToast] = useState<string | null>(null);
  const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [urlDraft, setUrlDraft] = useState('');
  const drag = useRef<
    | { mode: 'move'; id: string; startX: number; startY: number; members: { id: string; ox: number; oy: number }[] }
    | { mode: 'scale'; id: string; startX: number; startScale: number; naturalWidth: number }
    | { mode: 'rotate'; id: string; cx: number; cy: number }
    | null
  >(null);
  const [naturalSize, setNaturalSize] = useState<Record<string, { w: number; h: number }>>({});
  const [snapLines, setSnapLines] = useState<{ x?: number; y?: number }>({});

  const selected = device.layers.find(l => l.id === selectedId) || null;

  const addFromFile = async (file: File) => {
    setBusy(true);
    try {
      if (isCameraRawFile(file)) {
        const decoded = await decodeCameraRawFile(file);
        onAddLayer(makeImageLayer(decoded.dataUrl, file.name.replace(/\.[^.]+$/, ''), {
          mediaKind: 'IMAGE',
          intrinsicWidth: decoded.width,
          intrinsicHeight: decoded.height,
        }));
        return;
      }
      const assetKind = classifyTelaAsset(file);
      if (assetKind !== 'RASTER' && assetKind !== 'VIDEO' && assetKind !== 'LOTTIE') throw new Error(`${file.name} is not a supported image, video, or .lottie layer.`);
      const r = await uploadTelaImage(file);
      onAddLayer(makeImageLayer(r.src, file.name.replace(/\.[^.]+$/, ''), {
        storagePath: r.storagePath, sessionOnly: r.sessionOnly,
        mediaKind: assetKind === 'RASTER' ? 'IMAGE' : assetKind,
        intrinsicWidth: assetKind === 'LOTTIE' ? 512 : undefined,
        intrinsicHeight: assetKind === 'LOTTIE' ? 512 : undefined,
      }));
    } catch (e) {
      console.error('[TelaImage] upload failed', e);
    } finally {
      setBusy(false);
    }
  };

  const addFromUrl = () => {
    const u = urlDraft.trim();
    if (u) onAddLayer(makeImageLayer(u, 'Image'));
    setUrlDraft(''); setUrlOpen(false);
  };

  const reorder = (id: string, dir: 1 | -1) => {
    const i = device.layers.findIndex(l => l.id === id);
    if (i < 0) return;
    onReorder(id, Math.max(0, Math.min(device.layers.length - 1, i + dir)));
  };

  // Canvas drag-move on the selected layer.
  const onLayerPointerDown = (e: React.PointerEvent, id: string) => {
    if (readOnly) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const nextIds = (e.shiftKey || e.ctrlKey || e.metaKey)
      ? (selectedIds.includes(id) ? selectedIds.filter(item => item !== id) : [...selectedIds, id])
      : (selectedIds.includes(id) && selectedIds.length > 1 ? selectedIds : [id]);
    selectMany(nextIds);
    if (!nextIds.includes(id)) return;
    const l = device.layers.find(x => x.id === id); if (!l) return;
    const members = nextIds.map(memberId => device.layers.find(layer => layer.id === memberId)).filter((layer): layer is TelaImageLayer => !!layer).map(layer => ({ id: layer.id, ox: layer.x, oy: layer.y }));
    drag.current = { mode: 'move', id, startX: e.clientX, startY: e.clientY, members };
  };
  const onScalePointerDown = (e: React.PointerEvent, layer: TelaImageLayer) => {
    e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { mode: 'scale', id: layer.id, startX: e.clientX, startScale: layer.scale, naturalWidth: Math.max(1, naturalSize[layer.id]?.w || 400) };
  };
  const onRotatePointerDown = (e: React.PointerEvent, layer: TelaImageLayer) => {
    e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const size = naturalSize[layer.id] || { w: 400, h: 300 };
    const root = (e.currentTarget as Element).closest('.tela-image')?.getBoundingClientRect();
    const z = props.interactionScale || 1;
    drag.current = { mode: 'rotate', id: layer.id, cx: (root?.left || 0) + (layer.x + size.w * layer.scale / 2) * z, cy: (root?.top || 0) + (layer.y + size.h * layer.scale / 2) * z };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (eyedropperActive) {
      const root = (e.currentTarget as HTMLElement).closest('.tela-image')?.getBoundingClientRect();
      if (root) {
        const z = props.interactionScale || 1;
        const cx = Math.max(0, Math.min(device.width - 1, (e.clientX - root.left) / z));
        const cy = Math.max(0, Math.min(device.height - 1, (e.clientY - root.top) / z));
        setLoupeCoords({ x: cx, y: cy });

        if (!samplerCanvasRef.current) {
          samplerCanvasRef.current = document.createElement('canvas');
        }
        const sc = samplerCanvasRef.current;
        if (sc.width !== device.width || sc.height !== device.height) {
          sc.width = Math.max(1, device.width);
          sc.height = Math.max(1, device.height);
        }
        const sctx = sc.getContext('2d', { willReadFrequently: true });
        if (sctx) {
          sctx.clearRect(0, 0, sc.width, sc.height);
          const container = (e.currentTarget as HTMLElement).closest('.tela-image');
          if (container) {
            const imgEls = container.querySelectorAll<HTMLImageElement | HTMLVideoElement>('[data-layer-id]');
            imgEls.forEach((el) => {
              try {
                const layerId = el.getAttribute('data-layer-id');
                const lyr = device.layers.find(l => l.id === layerId);
                if (lyr && lyr.visible) {
                  sctx.save();
                  sctx.translate(lyr.x, lyr.y);
                  sctx.rotate(((lyr.rotation || 0) * Math.PI) / 180);
                  sctx.scale(lyr.scale, lyr.scale);
                  sctx.drawImage(el as any, 0, 0);
                  sctx.restore();
                }
              } catch { /* cross-origin fallback */ }
            });
          }
          const res = sampleCanvasPixel(sctx, cx, cy, sampleAperture, device.width, device.height);
          setCurrentSample(res);
        }
      }
    }

    const d = drag.current; if (!d) return;
    const z = props.interactionScale || 1;
    if (d.mode === 'move') {
      const primary = d.members.find(member => member.id === d.id) || d.members[0];
      let dx = (e.clientX - d.startX) / z, dy = (e.clientY - d.startY) / z;
      let x = primary.ox + dx, y = primary.oy + dy;
      const layer = device.layers.find(item => item.id === d.id), size = layer && naturalSize[layer.id];
      if (props.snap?.enabled && layer && size) {
        const threshold = props.snap.threshold ?? 6;
        const nearest = (values: number[], targets: number[]) => { let best: { delta: number; target: number } | null = null; for (const value of values) for (const target of targets) { const delta = target - value; if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, target }; } return best; };
        const w = size.w * layer.scale, h = size.h * layer.scale;
        const peers = device.layers.filter(item => item.id !== d.id).flatMap(item => { const peerSize = naturalSize[item.id]; return peerSize ? [{ x: item.x, y: item.y, w: peerSize.w * item.scale, h: peerSize.h * item.scale }] : []; });
        const xTargets = [...props.snap.x, ...peers.flatMap(peer => [peer.x, peer.x + peer.w / 2, peer.x + peer.w])];
        const yTargets = [...props.snap.y, ...peers.flatMap(peer => [peer.y, peer.y + peer.h / 2, peer.y + peer.h])];
        const sx = nearest([x, x + w / 2, x + w], xTargets), sy = nearest([y, y + h / 2, y + h], yTargets);
        if (sx) { x += sx.delta; dx += sx.delta; } if (sy) { y += sy.delta; dy += sy.delta; } setSnapLines({ x: sx?.target, y: sy?.target });
      } else setSnapLines({});
      d.members.forEach(member => onUpdateLayer(member.id, { x: member.ox + dx, y: member.oy + dy }));
    }
    else if (d.mode === 'scale') onUpdateLayer(d.id, { scale: Math.max(.05, d.startScale + (e.clientX - d.startX) / z / d.naturalWidth) });
    else onUpdateLayer(d.id, { rotation: Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180 / Math.PI + 90 });
  };
  const onPointerUp = () => { drag.current = null; setSnapLines({}); };

  const onCanvasPointerDown = (e: React.PointerEvent) => {
    if (eyedropperActive && currentSample) {
      e.stopPropagation();
      try {
        navigator.clipboard?.writeText(currentSample.measurement.hex);
        setSampleToast(`Copied ${currentSample.measurement.hex} (${currentSample.measurement.oklch}) to clipboard`);
        setTimeout(() => setSampleToast(null), 2500);
      } catch { /* clipboard permission */ }
    }
  };

  return (
    <div
      className="tela-image"
      data-tutto-canvas="1"
      style={{ position: 'relative', width: device.width, height: device.height, background: 'transparent', overflow: 'hidden', cursor: eyedropperActive ? 'crosshair' : 'default' }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerDown={onCanvasPointerDown}
    >
      {/* Crisp transparency checkerboard ground by default so alpha & white layers read clearly */}
      {!readOnly && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: '#FFFFFF',
            backgroundImage: 'linear-gradient(45deg,#E2E1EB 25%,transparent 25%),linear-gradient(-45deg,#E2E1EB 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#E2E1EB 75%),linear-gradient(-45deg,transparent 75%,#E2E1EB 75%)',
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0,0 8px,8px -8px,-8px 0',
          }}
          onPointerDown={() => select(null)}
        />
      )}

      {device.layers.map(l => { const group = l.groupId ? device.groups?.find(item => item.id === l.groupId) : undefined;
        // Nested folders: a hidden folder anywhere up the chain hides the layer; opacities multiply.
        let groupOpacity = 1, groupHidden = false;
        for (let g = group, guard = 0; g && guard < 32; g = g.parentGroupId ? device.groups?.find(item => item.id === g!.parentGroupId) : undefined, guard++) { if (g.visible === false) groupHidden = true; groupOpacity *= g.opacity ?? 1; }
        if (!l.visible || groupHidden) return null;
        let computedFilter = imageFilter(l.adjust);
        const fxCssFilter = layerStyleToCssFilter(l.styles);
        if (fxCssFilter) {
          computedFilter = computedFilter === 'none' ? fxCssFilter : `${computedFilter} ${fxCssFilter}`;
        }
        if (softProofing) {
          computedFilter += ' sepia(0.06) contrast(0.96) brightness(0.97)';
        }
        if (cmykPlate === 'cyan') {
          computedFilter += ' grayscale(100%) sepia(100%) hue-rotate(150deg) saturate(300%)';
        } else if (cmykPlate === 'magenta') {
          computedFilter += ' grayscale(100%) sepia(100%) hue-rotate(280deg) saturate(300%)';
        } else if (cmykPlate === 'yellow') {
          computedFilter += ' grayscale(100%) sepia(100%) hue-rotate(40deg) saturate(300%)';
        } else if (cmykPlate === 'black') {
          computedFilter += ' grayscale(100%)';
        }
        const innerShadowCss = layerStyleToInnerBoxShadow(l.styles);
        const fillOp = l.styles?.fillOpacity ?? 1;

        const layerStyle: React.CSSProperties = {
             position: 'absolute', left: l.x, top: l.y,
             transform: `rotate(${l.rotation || 0}deg) scale(${l.scale})`, transformOrigin: 'top left',
             opacity: l.opacity * groupOpacity * fillOp, mixBlendMode: (group?.blend && group.blend !== 'normal' ? group.blend : l.blend) as any, filter: computedFilter,
             boxShadow: innerShadowCss || undefined,
             ...imageMaskStyle(l.mask || group?.mask),
             maxWidth: 'none', cursor: readOnly ? 'default' : eyedropperActive ? 'crosshair' : 'move',
             outline: !readOnly && selectedIds.includes(l.id) ? `2px solid ${l.id === selectedId ? 'var(--pj-magenta,#D40055)' : 'var(--pj-cyan,#00DAF3)'}` : 'none',
             outlineOffset: 1,
        };
        const menu = props.layerContextBindings?.(l);
        const pointerDown = readOnly ? undefined : (e: React.PointerEvent<HTMLElement>) => { if (eyedropperActive) return; menu?.onPointerDown(e); onLayerPointerDown(e, l.id); };
        const pointerMove = menu?.onPointerMove as any, pointerUp = menu?.onPointerUp as any, pointerCancel = menu?.onPointerCancel as any;
        const contextMenu = readOnly ? undefined : (e: React.MouseEvent<HTMLElement>) => { select(l.id); if (menu) menu.onContextMenu(e); else { e.preventDefault(); e.stopPropagation(); props.onLayerContextMenu?.(e, l); } };
        if (l.mediaKind === 'VIDEO') return <video key={l.id} data-layer-id={l.id} src={l.src} autoPlay muted loop playsInline onLoadedMetadata={e => { const video=e.currentTarget; setNaturalSize(s => ({ ...s, [l.id]: { w:video.videoWidth || l.intrinsicWidth || 1280, h:video.videoHeight || l.intrinsicHeight || 720 } })); }} onPointerDown={pointerDown as any} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel} onContextMenu={contextMenu as any} style={layerStyle}/>;
        if (l.mediaKind === 'LOTTIE') return <TelaLottieLayer key={l.id} layer={l} onReady={(w,h) => setNaturalSize(s => ({ ...s, [l.id]: { w,h } }))} onPointerDown={pointerDown as any} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel} onContextMenu={contextMenu as any} style={layerStyle}/>;
        return <img key={l.id} data-layer-id={l.id} src={l.src} alt={l.name || ''} draggable={false} onLoad={e => { const image=e.currentTarget; setNaturalSize(s => ({ ...s, [l.id]: { w:image.naturalWidth, h:image.naturalHeight } })); }} onPointerDown={pointerDown as any} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerCancel} onContextMenu={contextMenu as any} style={layerStyle}/>;
      })}

      {!readOnly && selectedIds.length === 1 && selected && naturalSize[selected.id] && (() => {
        const s = naturalSize[selected.id]; const w = s.w * selected.scale, h = s.h * selected.scale;
        return <div style={{ position: 'absolute', left: selected.x, top: selected.y, width: w, height: h, transform: `rotate(${selected.rotation || 0}deg)`, transformOrigin: 'top left', border: '1.5px solid var(--pj-magenta,#D40055)', pointerEvents: 'none', boxSizing: 'border-box' }}><div style={{ position: 'absolute', right: -6, bottom: -6, width: 12, height: 12, background: '#fff', border: '1.5px solid var(--pj-magenta,#D40055)', cursor: 'nwse-resize', pointerEvents: 'auto' }} onPointerDown={e => onScalePointerDown(e, selected)}/><div style={{ position: 'absolute', left: '50%', top: -30, width: 1, height: 25, background: 'var(--pj-magenta,#D40055)' }}/><div style={{ position: 'absolute', left: 'calc(50% - 6px)', top: -38, width: 12, height: 12, borderRadius: '50%', background: '#fff', border: '1.5px solid var(--pj-magenta,#D40055)', cursor: 'grab', pointerEvents: 'auto' }} onPointerDown={e => onRotatePointerDown(e, selected)}/></div>;
      })()}
      {!readOnly && snapLines.x !== undefined && (
        <div style={{ position: 'absolute', left: snapLines.x, top: 0, bottom: 0, width: 1, borderLeft: '1px dashed var(--pj-cyan,#00DAF3)', pointerEvents: 'none', zIndex: 8 }}/>
      )}
      {!readOnly && snapLines.y !== undefined && (
        <div style={{ position: 'absolute', top: snapLines.y, left: 0, right: 0, height: 1, borderTop: '1px dashed var(--pj-cyan,#00DAF3)', pointerEvents: 'none', zIndex: 8 }}/>
      )}

      {/* Photoshop Selection Engine: Marquees, Lassos, Wand, Animated Marching Ants & Floating Contextual Taskbar */}
      <TelaImageSelectionOverlay
        width={device.width}
        height={device.height}
        activeLayer={selected}
        activeTool={activeTool}
        onToolChange={onToolChange}
        selection={activeRasterSelection}
        onSelectionChange={onRasterSelectionChange}
        onAddLayer={onAddLayer}
        onUpdateLayer={onUpdateLayer}
        interactionScale={props.interactionScale || 1}
      />

      {device.layers.length === 0 && chrome && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#9A8FAC', fontSize: 12.5, textAlign: 'center', padding: 24, pointerEvents: 'none' }}>
          <span>Empty canvas — add an image layer from the toolbar.</span>
        </div>
      )}

      {/* Toolbar */}
      {chrome && !readOnly && (
        <div onPointerDown={e => e.stopPropagation()} style={{ position: 'absolute', top: 8, left: 8, zIndex: 35, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', gap: 2, padding: 3, background: 'rgba(18,13,28,0.92)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, backdropFilter: 'blur(6px)' }}>
            <button title="Upload image" disabled={busy} onClick={() => fileRef.current?.click()} style={{ display: 'flex', alignItems: 'center', gap: 6, height: 30, padding: '0 10px', borderRadius: 8, border: 'none', cursor: 'pointer', color: '#fff', background: 'var(--pj-grad-brand, linear-gradient(135deg,#6B0099,#D40055))', fontSize: 12, fontWeight: 700 }}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} {busy ? 'Uploading…' : 'Image'}
            </button>
            <button title="Add by URL" onClick={() => setUrlOpen(o => !o)} style={{ display: 'grid', placeItems: 'center', width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.7)', background: 'transparent' }}>
              <LinkIcon size={15} />
            </button>

            <div style={{ width: 1, height: 20, background: 'rgba(255,255,255,0.12)', margin: '5px 2px' }} />

            {/* Selection Tools */}
            <button
              title="Rectangular Marquee (M)"
              onClick={() => onToolChange(activeTool === 'marquee_rect' ? 'none' : 'marquee_rect')}
              style={{
                width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                display: 'grid', placeItems: 'center',
                color: activeTool === 'marquee_rect' ? '#00DAF3' : 'rgba(255,255,255,0.7)',
                background: activeTool === 'marquee_rect' ? 'rgba(0,218,243,0.18)' : 'transparent',
              }}
            >
              <Square size={14} />
            </button>

            <button
              title="Elliptical Marquee (Shift+M)"
              onClick={() => onToolChange(activeTool === 'marquee_ellipse' ? 'none' : 'marquee_ellipse')}
              style={{
                width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                display: 'grid', placeItems: 'center',
                color: activeTool === 'marquee_ellipse' ? '#00DAF3' : 'rgba(255,255,255,0.7)',
                background: activeTool === 'marquee_ellipse' ? 'rgba(0,218,243,0.18)' : 'transparent',
              }}
            >
              <Circle size={14} />
            </button>

            <button
              title="Lasso Tool (L)"
              onClick={() => onToolChange(activeTool === 'lasso_free' ? 'none' : 'lasso_free')}
              style={{
                width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                display: 'grid', placeItems: 'center',
                color: activeTool === 'lasso_free' ? '#00DAF3' : 'rgba(255,255,255,0.7)',
                background: activeTool === 'lasso_free' ? 'rgba(0,218,243,0.18)' : 'transparent',
              }}
            >
              <Lasso size={14} />
            </button>

            <button
              title="Magic Wand (W)"
              onClick={() => onToolChange(activeTool === 'magic_wand' ? 'none' : 'magic_wand')}
              style={{
                width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                display: 'grid', placeItems: 'center',
                color: activeTool === 'magic_wand' ? '#00DAF3' : 'rgba(255,255,255,0.7)',
                background: activeTool === 'magic_wand' ? 'rgba(0,218,243,0.18)' : 'transparent',
              }}
            >
              <Wand2 size={14} />
            </button>

            <button
              title="Generative Fill Brush (B)"
              onClick={() => onToolChange(activeTool === 'brush_inpaint' ? 'none' : 'brush_inpaint')}
              style={{
                width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                display: 'grid', placeItems: 'center',
                color: activeTool === 'brush_inpaint' ? '#ef4444' : 'rgba(255,255,255,0.7)',
                background: activeTool === 'brush_inpaint' ? 'rgba(239,68,68,0.22)' : 'transparent',
              }}
            >
              <Paintbrush size={14} />
            </button>

            <button
              title="Mask Eraser (E)"
              onClick={() => onToolChange(activeTool === 'brush_erase' ? 'none' : 'brush_erase')}
              style={{
                width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                display: 'grid', placeItems: 'center',
                color: activeTool === 'brush_erase' ? '#fff' : 'rgba(255,255,255,0.7)',
                background: activeTool === 'brush_erase' ? 'rgba(255,255,255,0.22)' : 'transparent',
              }}
            >
              <Eraser size={14} />
            </button>

            {activeRasterSelection?.bounds && (
              <button
                title="Inverse Selection (Ctrl+Shift+I)"
                onClick={() => {
                  const inv = invertSelection(activeRasterSelection);
                  onRasterSelectionChange(inv);
                }}
                style={{
                  width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                  display: 'grid', placeItems: 'center',
                  color: '#8ff5ff',
                  background: 'rgba(0,218,243,0.15)',
                }}
              >
                <FlipHorizontal size={14} />
              </button>
            )}

            <div style={{ width: 1, height: 20, background: 'rgba(255,255,255,0.12)', margin: '5px 2px' }} />

            {/* Precision Colorist Eyedropper */}
            <button
              title="Colorist Eyedropper & Loupe (I)"
              onClick={() => setEyedropperActive(!eyedropperActive)}
              style={{
                width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                display: 'grid', placeItems: 'center',
                color: eyedropperActive ? '#00DAF3' : 'rgba(255,255,255,0.7)',
                background: eyedropperActive ? 'rgba(0,218,243,0.22)' : 'transparent',
              }}
            >
              <Pipette size={14} />
            </button>

            {/* Colorist Suite & Scopes */}
            <button
              title={`${CANVAS_BRAND} Colorist Suite & Live Scopes (C)`}
              onClick={() => setColoristOpen(!coloristOpen)}
              style={{
                width: 30, height: 30, borderRadius: 8, border: 'none', cursor: 'pointer',
                display: 'grid', placeItems: 'center',
                color: coloristOpen ? '#00DAF3' : 'rgba(255,255,255,0.7)',
                background: coloristOpen ? 'rgba(0,218,243,0.22)' : 'transparent',
              }}
            >
              <Palette size={14} />
            </button>

            {/* Soft Proofing & CMYK Plate Indicator */}
            {(softProofing || cmykPlate !== 'composite') && (
              <div
                title={`Soft Proofing: ${softProofing ? 'ON' : 'OFF'} | Plate: ${cmykPlate.toUpperCase()}`}
                style={{
                  display: 'flex', alignItems: 'center', gap: 3, padding: '0 6px',
                  borderRadius: 6, background: 'rgba(245,158,11,0.2)', border: '1px solid #f59e0b',
                  fontSize: 9, fontWeight: 800, color: '#f59e0b', textTransform: 'uppercase'
                }}
              >
                <Printer size={11} /> {cmykPlate === 'composite' ? 'PROOF' : cmykPlate[0].toUpperCase()}
              </div>
            )}
          </div>
          {urlOpen && (
            <div style={{ display: 'flex', gap: 4, padding: 4, background: 'rgba(18,13,28,0.92)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10 }}>
              <input value={urlDraft} onChange={e => setUrlDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') addFromUrl(); }} placeholder="https://image…" style={{ width: 190, height: 28, padding: '0 8px', borderRadius: 7, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.14)', color: '#fff', fontSize: 12, outline: 'none' }} />
              <button onClick={addFromUrl} style={{ padding: '0 10px', borderRadius: 7, background: 'var(--pj-cyan,#00DAF3)', color: '#062', border: 'none', fontWeight: 800, cursor: 'pointer', fontSize: 12 }}>Add</button>
            </div>
          )}
          <input ref={fileRef} type="file" accept="image/*,video/*,.lottie,application/zip+dotlottie,application/vnd.lottie,.arw,.cr2,.cr3,.nef,.dng,.raf,.orf,.rw2,.pef" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void addFromFile(f); e.target.value = ''; }} />
        </div>
      )}

      {/* Inline layers + adjustments panel — hidden when Studio hosts it. */}
      {chrome && !readOnly && (
        <div onPointerDown={e => e.stopPropagation()} style={{ position: 'absolute', top: 8, right: 8, zIndex: 4, width: 234, maxHeight: 'calc(100% - 16px)', overflowY: 'auto', padding: 12, background: 'rgba(18,13,28,0.95)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, backdropFilter: 'blur(8px)', boxShadow: '0 16px 40px rgba(0,0,0,0.5)' }} className="custom-scrollbar">
          <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.45)', marginBottom: 8 }}>Layers</div>
          {[...device.layers].reverse().map(l => (
            <ImageLayerRow
              key={l.id} layer={l} selected={l.id === selectedId}
               onSelect={event => selectMany((event.shiftKey || event.ctrlKey || event.metaKey) ? (selectedIds.includes(l.id) ? selectedIds.filter(id => id !== l.id) : [...selectedIds, l.id]) : [l.id])}
              onContextMenu={props.onLayerContextMenu ? e => { select(l.id); props.onLayerContextMenu?.(e, l); } : undefined}
              onToggle={() => onUpdateLayer(l.id, { visible: !l.visible })}
              onForward={() => reorder(l.id, 1)} onBack={() => reorder(l.id, -1)}
              onDelete={() => { onDeleteLayer(l.id); if (selectedId === l.id) select(null); }}
            />
          ))}
          {!device.layers.length && <div style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.4)' }}>No layers yet.</div>}
          {selected && (
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
              {selected.sessionOnly && <div style={{ fontSize: 10.5, color: 'var(--pj-warning,#F59E0B)', marginBottom: 8, fontWeight: 600 }}>Session-only — sign in to keep this image.</div>}
              <TelaImageLayerControls layer={selected} onUpdate={patch => onUpdateLayer(selected.id, patch)} />
            </div>
          )}
        </div>
      )}

      {/* Eyedropper Color Copied Toast */}
      {sampleToast && (
        <div style={{
          position: 'absolute', bottom: 16, left: '50%', transform: 'translateX(-50%)',
          background: 'rgba(10, 8, 16, 0.95)', border: '1px solid #00DAF3', borderRadius: 8,
          padding: '6px 14px', color: '#00DAF3', fontSize: 11, fontWeight: 700,
          zIndex: 95, pointerEvents: 'none', boxShadow: '0 8px 24px rgba(0,0,0,0.7)'
        }}>
          {sampleToast}
        </div>
      )}

      {/* High-Precision Multi-Aperture Loupe */}
      {eyedropperActive && loupeCoords && currentSample && (
        <TelaColorLoupe
          cursorX={loupeCoords.x}
          cursorY={loupeCoords.y}
          canvasWidth={device.width}
          canvasHeight={device.height}
          sample={currentSample}
          aperture={sampleAperture}
          onApertureChange={setSampleAperture}
        />
      )}

      {/* Floating Colorist Suite & Scopes Panel */}
      {coloristOpen && (
        <div
          onPointerDown={e => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 48,
            right: 12,
            zIndex: 50,
            width: 360,
            maxHeight: 'calc(100% - 60px)',
            overflowY: 'auto',
            background: 'rgba(12, 10, 18, 0.96)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            borderRadius: 14,
            boxShadow: '0 24px 60px rgba(0,0,0,0.85)',
            backdropFilter: 'blur(16px)',
            padding: 12,
          }}
          className="custom-scrollbar"
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Palette size={14} className="text-[#00DAF3]" />
              <span style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: '#fff' }}>
                {CANVAS_BRAND} Colorist Suite
              </span>
            </div>
            <button
              onClick={() => setColoristOpen(false)}
              style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', padding: 2 }}
            >
              <X size={14} />
            </button>
          </div>
          <TelaColoristSuite
            sourceImageUrl={selected?.src || device.layers.find(l => l.visible)?.src}
            canvasWidth={device.width}
            canvasHeight={device.height}
            colorSpace={colorSpace}
            onColorSpaceChange={setColorSpace}
            softProofing={softProofing}
            onSoftProofingChange={setSoftProofing}
            cmykPlate={cmykPlate}
            onCmykPlateChange={setCmykPlate}
            wheels={wheels}
            onWheelsChange={(w) => {
              setWheels(w);
              if (selected) {
                const exposureDelta = ((w.gainMaster ?? 1) - 1 + (w.offsetMaster ?? 0) * 0.5);
                const brightnessDelta = 1 + ((w.gammaMaster ?? 1) - 1) * 0.3;
                onUpdateLayer(selected.id, {
                  adjust: {
                    ...selected.adjust,
                    exposure: Math.max(-2, Math.min(2, (selected.adjust?.exposure || 0) + exposureDelta * 0.05)),
                    brightness: Math.max(0, Math.min(2, (selected.adjust?.brightness ?? 1) * brightnessDelta)),
                  }
                });
              }
            }}
            curves={curves}
            onCurvesChange={setCurves}
            onEyedropperToggle={() => setEyedropperActive(!eyedropperActive)}
            eyedropperActive={eyedropperActive}
            onApplyLook={(lookId) => {
              const look = CREATIVE_LOOKS.find(l => l.id === lookId);
              if (look && selected) {
                const adj = look.adjustments;
                onUpdateLayer(selected.id, {
                  adjust: {
                    exposure: (adj.exposure || 0) / 50,
                    brightness: 1 + (adj.brightness || 0) / 100,
                    contrast: 1 + (adj.contrast || 0) / 100,
                    saturate: 1 + (adj.saturation || 0) / 100,
                    blur: selected.adjust?.blur || 0,
                  }
                });
              }
            }}
          />
        </div>
      )}
    </div>
  );
};

// A single row in the layers list (exported for the Studio panel), with cascading Layer Effects (fx).
export const ImageLayerRow: React.FC<{
  layer: TelaImageLayer;
  selected: boolean;
  onSelect: (event: React.MouseEvent) => void;
  onToggle: () => void;
  onForward: () => void;
  onBack: () => void;
  onDelete: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  onUpdate?: (patch: Partial<TelaImageLayer>) => void;
  fxOpen?: boolean;
  onToggleFx?: () => void;
  styleClipboard?: LayerStyleClipboard | null;
  onCopyStyle?: () => void;
  onPasteStyle?: () => void;
  onClearStyle?: () => void;
}> = ({
  layer,
  selected,
  onSelect,
  onToggle,
  onForward,
  onBack,
  onDelete,
  onContextMenu,
  onUpdate,
  fxOpen,
  onToggleFx,
  styleClipboard,
  onCopyStyle,
  onPasteStyle,
  onClearStyle,
}) => {
  const [localFx, setLocalFx] = useState(false);
  const isFxOpen = fxOpen !== undefined ? fxOpen : localFx;
  const toggleFx = () => {
    if (onToggleFx) onToggleFx();
    else setLocalFx(v => !v);
  };
  const fxCount = countImageLayerEffects(layer);

  return (
    <div style={{ marginBottom: 3 }}>
      <div
        onClick={onSelect}
        onContextMenu={onContextMenu ? e => { e.preventDefault(); e.stopPropagation(); onContextMenu(e); } : undefined}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 6px',
          borderRadius: 8,
          cursor: 'pointer',
          background: selected ? 'linear-gradient(90deg, rgba(107,0,153,0.22), rgba(0,218,243,0.12))' : 'transparent',
          border: selected ? '1px solid rgba(0,218,243,0.45)' : '1px solid transparent',
        }}
      >
        {layer.mediaKind === 'LOTTIE' ? (
          <span style={{ width: 24, height: 24, borderRadius: 5, display: 'grid', placeItems: 'center', flex: 'none', fontSize: 8, fontWeight: 900, color: '#00DAF3', background: 'rgba(0,218,243,.14)' }}>LOT</span>
        ) : layer.mediaKind === 'VIDEO' ? (
          <video src={layer.src} muted style={{ width: 24, height: 24, borderRadius: 5, objectFit: 'cover', flex: 'none', opacity: layer.visible ? 1 : .4 }} />
        ) : (
          <img src={layer.src} alt="" style={{ width: 24, height: 24, borderRadius: 5, objectFit: 'cover', flex: 'none', opacity: layer.visible ? 1 : 0.4, border: '1px solid rgba(255,255,255,0.18)' }} draggable={false} />
        )}
        <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 500, color: layer.visible ? '#F4F2F8' : 'rgba(255,255,255,0.48)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {layer.name || 'Layer'}
        </span>
        {layer.mask?.enabled && (
          <span title="Layer mask" style={{ width: 13, height: 13, borderRadius: 3, background: 'linear-gradient(90deg,#000,#fff)', border: '1px solid rgba(255,255,255,.35)', flexShrink: 0 }} />
        )}
        {onUpdate && (
          <button
            type="button"
            title={fxCount > 0 ? `Layer Effects (${fxCount} active)` : 'Layer Effects (fx)'}
            onClick={e => { e.stopPropagation(); toggleFx(); }}
            style={{
              height: 20,
              padding: '0 6px',
              borderRadius: 5,
              border: isFxOpen || fxCount > 0 ? '1px solid rgba(0,218,243,0.55)' : '1px solid rgba(255,255,255,0.14)',
              background: isFxOpen || fxCount > 0 ? 'rgba(0,218,243,0.2)' : 'rgba(255,255,255,0.06)',
              color: isFxOpen || fxCount > 0 ? '#9FF3FF' : 'rgba(255,255,255,0.75)',
              fontSize: 9.5,
              fontWeight: 800,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            fx{fxCount > 0 ? ` ${fxCount}` : ''}
          </button>
        )}
        <button title={layer.visible ? 'Hide' : 'Show'} onClick={e => { e.stopPropagation(); onToggle(); }} style={{ display: 'grid', placeItems: 'center', width: 22, height: 22, border: 'none', background: 'transparent', color: 'rgba(255,255,255,0.72)', cursor: 'pointer' }}>{layer.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button>
        <button title="Bring forward" onClick={e => { e.stopPropagation(); onForward(); }} style={{ display: 'grid', placeItems: 'center', width: 18, height: 22, border: 'none', background: 'transparent', color: 'rgba(255,255,255,0.65)', cursor: 'pointer' }}><ChevronUp size={13} /></button>
        <button title="Send back" onClick={e => { e.stopPropagation(); onBack(); }} style={{ display: 'grid', placeItems: 'center', width: 18, height: 22, border: 'none', background: 'transparent', color: 'rgba(255,255,255,0.65)', cursor: 'pointer' }}><ChevronDown size={13} /></button>
        <button title="Delete" onClick={e => { e.stopPropagation(); onDelete(); }} style={{ display: 'grid', placeItems: 'center', width: 20, height: 22, border: 'none', background: 'transparent', color: 'rgba(255,255,255,0.58)', cursor: 'pointer' }}><Trash2 size={12} /></button>
      </div>
      <AnimatePresence initial={false}>
        {isFxOpen && onUpdate && (
          <LayerEffectsDrawer
            layerName={layer.name || 'Image Layer'}
            style={layer.styles ?? {}}
            opacity={layer.opacity ?? 1}
            blendMode={layer.blend ?? 'normal'}
            blur={layer.adjust?.blur ?? 0}
            onChangeStyle={styles => onUpdate({ styles })}
            onChangeOpacity={opacity => onUpdate({ opacity })}
            onChangeBlendMode={blend => onUpdate({ blend })}
            onChangeBlur={blur => onUpdate({ adjust: { ...layer.adjust, blur } })}
            onCopyStyle={onCopyStyle}
            onPasteStyle={onPasteStyle}
            canPasteStyle={!!styleClipboard}
            onClearStyle={onClearStyle}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default TelaImage;
