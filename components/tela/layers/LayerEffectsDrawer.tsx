// LayerEffectsDrawer — intuitive, Photoshop-inspired Layer Effects (fx) panel that cascades
// smoothly down from any layer row in Tutto's Layers panel (both Vector/Text and Raster layers).
import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ClipboardCopy, ClipboardPaste, RotateCcw, Sparkles } from 'lucide-react';
import type { TelaBlendMode } from '../../../types';
import type { LayerStyleSpec } from '../../../services/tela/geometry/materials/filters';
import {
  DEFAULT_LAYER_EFFECTS,
  angleDistToOffset,
  hasAnyLayerEffect,
  offsetToAngleDist,
  type LayerEffectKey,
} from '../../../services/tela/layerStyleUtils';

export interface LayerEffectsDrawerProps {
  layerName: string;
  style: LayerStyleSpec;
  opacity: number;
  blendMode: TelaBlendMode;
  blur: number;
  onChangeStyle: (next: LayerStyleSpec) => void;
  onChangeOpacity: (v: number) => void;
  onChangeBlendMode: (m: TelaBlendMode) => void;
  onChangeBlur: (v: number) => void;
  onCopyStyle?: () => void;
  onPasteStyle?: () => void;
  canPasteStyle?: boolean;
  onClearStyle?: () => void;
}

const BLEND_MODES: { value: TelaBlendMode; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'soft-light', label: 'Soft Light' },
  { value: 'hard-light', label: 'Hard Light' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'color-dodge', label: 'Color Dodge' },
  { value: 'color-burn', label: 'Color Burn' },
  { value: 'difference', label: 'Difference' },
  { value: 'exclusion', label: 'Exclusion' },
  { value: 'hue', label: 'Hue' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'color', label: 'Color' },
  { value: 'luminosity', label: 'Luminosity' },
];

const OVERLAY_BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'color', 'darken', 'lighten'];

const EFFECT_META: { key: LayerEffectKey; label: string; accent: string }[] = [
  { key: 'dropShadow', label: 'Drop Shadow', accent: '#00DAF3' },
  { key: 'outerGlow', label: 'Outer Glow', accent: '#38BDF8' },
  { key: 'stroke', label: 'Stroke', accent: '#D40055' },
  { key: 'innerShadow', label: 'Inner Shadow', accent: '#A855F7' },
  { key: 'innerGlow', label: 'Inner Glow', accent: '#D0BCFF' },
  { key: 'overlay', label: 'Color Overlay', accent: '#FF8C00' },
  { key: 'bevel', label: 'Bevel & Emboss', accent: '#34D399' },
  { key: 'satin', label: 'Satin', accent: '#F472B6' },
];

const SliderRow: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, suffix = '', onChange }) => (
  <div className="flex items-center gap-2 text-[10.5px]">
    <span className="w-[62px] shrink-0 text-white/75 font-medium truncate">{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={e => onChange(parseFloat(e.target.value))}
      className="flex-1 min-w-0 h-1.5 accent-[#00DAF3] cursor-pointer"
    />
    <span className="w-[38px] shrink-0 text-right font-mono text-[10px] text-white/85 tabular-nums">
      {Math.round(value * 10) / 10}{suffix}
    </span>
  </div>
);

const ColorRow: React.FC<{
  label: string;
  value: string;
  onChange: (hex: string) => void;
  extra?: React.ReactNode;
}> = ({ label, value, onChange, extra }) => (
  <div className="flex items-center justify-between gap-2 text-[10.5px]">
    <span className="text-white/75 font-medium">{label}</span>
    <div className="flex items-center gap-1.5">
      {extra}
      <label className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md bg-white/[0.08] border border-white/15 cursor-pointer hover:border-white/30">
        <input
          type="color"
          value={value.startsWith('#') ? value.slice(0, 7) : '#000000'}
          onChange={e => onChange(e.target.value)}
          className="w-3.5 h-3.5 p-0 border-0 bg-transparent cursor-pointer"
        />
        <span className="font-mono text-[9.5px] text-white/85 uppercase">{value.slice(0, 7)}</span>
      </label>
    </div>
  </div>
);

export const LayerEffectsDrawer: React.FC<LayerEffectsDrawerProps> = ({
  layerName,
  style,
  opacity,
  blendMode,
  blur,
  onChangeStyle,
  onChangeOpacity,
  onChangeBlendMode,
  onChangeBlur,
  onCopyStyle,
  onPasteStyle,
  canPasteStyle,
  onClearStyle,
}) => {
  const [expandedFx, setExpandedFx] = useState<LayerEffectKey | null>(() => {
    for (const m of EFFECT_META) {
      if (style[m.key]) return m.key;
    }
    return 'dropShadow';
  });

  const toggleEffect = (key: LayerEffectKey) => {
    const next: LayerStyleSpec = { ...style };
    if (next[key]) {
      delete next[key];
      if (expandedFx === key) setExpandedFx(null);
    } else {
      (next as Record<string, unknown>)[key] = { ...DEFAULT_LAYER_EFFECTS[key] };
      setExpandedFx(key);
    }
    onChangeStyle(next);
  };

  const patchEffect = <K extends LayerEffectKey>(key: K, patch: Partial<NonNullable<LayerStyleSpec[K]>>) => {
    const cur = style[key] ?? DEFAULT_LAYER_EFFECTS[key];
    onChangeStyle({ ...style, [key]: { ...cur, ...patch } });
  };

  const activeAny = hasAnyLayerEffect(style) || blur > 0 || blendMode !== 'normal';

  return (
    <motion.div
      initial={{ opacity: 0, height: 0, y: -4 }}
      animate={{ opacity: 1, height: 'auto', y: 0 }}
      exit={{ opacity: 0, height: 0, y: -4 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      style={{ overflow: 'hidden' }}
      onClick={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      data-layer-fx-drawer="1"
    >
      <div
        className="mt-1 mb-1.5 ml-3 mr-0.5 rounded-[10px] p-2.5 flex flex-col gap-2"
        style={{
          background: 'linear-gradient(180deg, rgba(28, 20, 44, 0.96) 0%, rgba(16, 12, 26, 0.98) 100%)',
          border: '1px solid rgba(0, 218, 243, 0.28)',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 8px 20px rgba(0,0,0,0.38)',
        }}
      >
        {/* Header: Title + Copy / Paste / Clear Layer Style */}
        <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-white/10">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles size={12} className="text-[#00DAF3] shrink-0" />
            <span className="text-[10.5px] font-bold tracking-wide text-white truncate">
              fx · {layerName}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {onCopyStyle && (
              <button
                type="button"
                onClick={onCopyStyle}
                title="Copy Layer Style (Ctrl+Alt+C)"
                className="h-6 px-1.5 rounded-[6px] inline-flex items-center gap-1 text-[9.5px] font-semibold bg-white/[0.08] border border-white/15 text-white/90 hover:bg-white/[0.16]"
              >
                <ClipboardCopy size={10} />
                Copy
              </button>
            )}
            {onPasteStyle && (
              <button
                type="button"
                onClick={onPasteStyle}
                disabled={!canPasteStyle}
                title={canPasteStyle ? 'Paste Layer Style (Ctrl+Alt+V)' : 'Copy a layer style first'}
                className="h-6 px-1.5 rounded-[6px] inline-flex items-center gap-1 text-[9.5px] font-semibold bg-[#00DAF3]/15 border border-[#00DAF3]/35 text-[#9FF3FF] hover:bg-[#00DAF3]/25 disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <ClipboardPaste size={10} />
                Paste
              </button>
            )}
            {onClearStyle && activeAny && (
              <button
                type="button"
                onClick={onClearStyle}
                title="Clear all layer effects"
                className="h-6 w-6 rounded-[6px] inline-flex items-center justify-center bg-white/[0.07] border border-white/15 text-white/75 hover:bg-red-500/20 hover:text-red-300"
              >
                <RotateCcw size={10} />
              </button>
            )}
          </div>
        </div>

        {/* Core Blending, Opacity, Fill Opacity & Blur */}
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, delay: 0.02 }}
          className="flex flex-col gap-1.5 pb-1.5 border-b border-white/10"
        >
          <div className="flex items-center gap-2 text-[10.5px]">
            <span className="w-[62px] shrink-0 text-white/75 font-medium">Blend</span>
            <select
              value={blendMode}
              onChange={e => onChangeBlendMode(e.target.value as TelaBlendMode)}
              className="flex-1 min-w-0 h-6 px-1.5 rounded-[6px] bg-white/[0.08] border border-white/18 text-[10.5px] font-semibold text-white outline-none"
            >
              {BLEND_MODES.map(m => (
                <option key={m.value} value={m.value} style={{ background: '#181224', color: '#fff' }}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <SliderRow
            label="Opacity"
            value={Math.round(opacity * 100)}
            min={0}
            max={100}
            suffix="%"
            onChange={v => onChangeOpacity(v / 100)}
          />
          <SliderRow
            label="Fill Op."
            value={Math.round((style.fillOpacity ?? 1) * 100)}
            min={0}
            max={100}
            suffix="%"
            onChange={v => {
              const next: LayerStyleSpec = { ...style };
              if (v >= 100) delete next.fillOpacity;
              else next.fillOpacity = Math.round(v) / 100;
              onChangeStyle(next);
            }}
          />
          <SliderRow
            label="Blur"
            value={blur}
            min={0}
            max={32}
            step={0.5}
            suffix="px"
            onChange={onChangeBlur}
          />
        </motion.div>

        {/* Cascading Photoshop-style Effect Rows */}
        <div className="flex flex-col gap-1">
          {EFFECT_META.map((meta, idx) => {
            const active = !!style[meta.key];
            const isOpen = active && expandedFx === meta.key;

            return (
              <motion.div
                key={meta.key}
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.16, delay: 0.03 + idx * 0.022 }}
                className="rounded-[8px] border transition-colors"
                style={{
                  background: active ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.02)',
                  borderColor: isOpen ? 'rgba(0, 218, 243, 0.42)' : active ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.08)',
                }}
              >
                <div
                  className="flex items-center justify-between gap-2 px-2 py-1.5 cursor-pointer select-none"
                  onClick={() => {
                    if (!active) toggleEffect(meta.key);
                    else setExpandedFx(isOpen ? null : meta.key);
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      aria-label={`Toggle ${meta.label}`}
                      aria-pressed={active}
                      onClick={e => {
                        e.stopPropagation();
                        toggleEffect(meta.key);
                      }}
                      className="w-7 h-4 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
                      style={{
                        background: active ? meta.accent : 'rgba(255,255,255,0.16)',
                        justifyContent: active ? 'flex-end' : 'flex-start',
                      }}
                    >
                      <span className="w-3 h-3 rounded-full bg-white shadow-sm block" />
                    </button>
                    <span className={`text-[11px] font-semibold truncate ${active ? 'text-white' : 'text-white/75'}`}>
                      {meta.label}
                    </span>
                  </div>
                  {active && (
                    <span className="text-[9.5px] font-mono text-[#9FF3FF] shrink-0">
                      {isOpen ? '▾' : '▸'}
                    </span>
                  )}
                </div>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      style={{ overflow: 'hidden' }}
                    >
                      <div className="px-2.5 pb-2.5 pt-1 flex flex-col gap-1.5 border-t border-white/10">
                        {meta.key === 'dropShadow' && style.dropShadow && (() => {
                          const ds = style.dropShadow;
                          const { angle, distance } = offsetToAngleDist(ds.dx, ds.dy);
                          return (
                            <>
                              <ColorRow label="Color" value={ds.color} onChange={color => patchEffect('dropShadow', { color })} />
                              <SliderRow label="Opacity" value={Math.round(ds.opacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('dropShadow', { opacity: v / 100 })} />
                              <SliderRow label="Angle" value={angle} min={0} max={360} suffix="°" onChange={a => patchEffect('dropShadow', angleDistToOffset(a, distance))} />
                              <SliderRow label="Distance" value={distance} min={0} max={60} suffix="px" onChange={d => patchEffect('dropShadow', angleDistToOffset(angle, d))} />
                              <SliderRow label="Blur" value={ds.blur} min={0} max={40} step={0.5} suffix="px" onChange={v => patchEffect('dropShadow', { blur: v })} />
                              <SliderRow label="Spread" value={ds.spread} min={0} max={20} step={0.5} suffix="px" onChange={v => patchEffect('dropShadow', { spread: v })} />
                            </>
                          );
                        })()}

                        {meta.key === 'innerShadow' && style.innerShadow && (() => {
                          const is = style.innerShadow;
                          const { angle, distance } = offsetToAngleDist(is.dx, is.dy);
                          return (
                            <>
                              <ColorRow label="Color" value={is.color} onChange={color => patchEffect('innerShadow', { color })} />
                              <SliderRow label="Opacity" value={Math.round(is.opacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('innerShadow', { opacity: v / 100 })} />
                              <SliderRow label="Angle" value={angle} min={0} max={360} suffix="°" onChange={a => patchEffect('innerShadow', angleDistToOffset(a, distance))} />
                              <SliderRow label="Distance" value={distance} min={0} max={40} suffix="px" onChange={d => patchEffect('innerShadow', angleDistToOffset(angle, d))} />
                              <SliderRow label="Blur" value={is.blur} min={0} max={36} step={0.5} suffix="px" onChange={v => patchEffect('innerShadow', { blur: v })} />
                              <SliderRow label="Choke" value={is.choke} min={0} max={16} step={0.5} suffix="px" onChange={v => patchEffect('innerShadow', { choke: v })} />
                            </>
                          );
                        })()}

                        {meta.key === 'outerGlow' && style.outerGlow && (
                          <>
                            <ColorRow label="Glow Color" value={style.outerGlow.color} onChange={color => patchEffect('outerGlow', { color })} />
                            <SliderRow label="Opacity" value={Math.round(style.outerGlow.opacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('outerGlow', { opacity: v / 100 })} />
                            <SliderRow label="Size / Blur" value={style.outerGlow.blur} min={1} max={48} step={0.5} suffix="px" onChange={v => patchEffect('outerGlow', { blur: v })} />
                            <SliderRow label="Spread" value={style.outerGlow.spread} min={0} max={24} step={0.5} suffix="px" onChange={v => patchEffect('outerGlow', { spread: v })} />
                          </>
                        )}

                        {meta.key === 'innerGlow' && style.innerGlow && (
                          <>
                            <ColorRow label="Glow Color" value={style.innerGlow.color} onChange={color => patchEffect('innerGlow', { color })} />
                            <SliderRow label="Opacity" value={Math.round(style.innerGlow.opacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('innerGlow', { opacity: v / 100 })} />
                            <SliderRow label="Size / Blur" value={style.innerGlow.blur} min={1} max={36} step={0.5} suffix="px" onChange={v => patchEffect('innerGlow', { blur: v })} />
                            <SliderRow label="Choke" value={style.innerGlow.choke} min={0} max={16} step={0.5} suffix="px" onChange={v => patchEffect('innerGlow', { choke: v })} />
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="text-white/75 font-medium">Source</span>
                              <div className="flex gap-1">
                                {([false, true] as const).map(center => (
                                  <button
                                    key={String(center)}
                                    type="button"
                                    onClick={() => patchEffect('innerGlow', { center })}
                                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                      !!style.innerGlow?.center === center
                                        ? 'bg-[#00DAF3]/20 border-[#00DAF3]/50 text-[#9FF3FF]'
                                        : 'bg-white/[0.06] border-white/15 text-white/75'
                                    }`}
                                  >
                                    {center ? 'Center' : 'Edge'}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </>
                        )}

                        {meta.key === 'stroke' && style.stroke && (
                          <>
                            <ColorRow label="Color" value={style.stroke.color} onChange={color => patchEffect('stroke', { color })} />
                            <SliderRow label="Size" value={style.stroke.size} min={1} max={30} step={0.5} suffix="px" onChange={v => patchEffect('stroke', { size: v })} />
                            <SliderRow label="Opacity" value={Math.round(style.stroke.opacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('stroke', { opacity: v / 100 })} />
                            <div className="flex items-center justify-between text-[10.5px]">
                              <span className="text-white/75 font-medium">Position</span>
                              <div className="flex gap-1">
                                {(['outside', 'center', 'inside'] as const).map(pos => (
                                  <button
                                    key={pos}
                                    type="button"
                                    onClick={() => patchEffect('stroke', { position: pos })}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold capitalize border ${
                                      style.stroke?.position === pos
                                        ? 'bg-[#D40055]/25 border-[#D40055]/60 text-white'
                                        : 'bg-white/[0.06] border-white/15 text-white/75'
                                    }`}
                                  >
                                    {pos}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </>
                        )}

                        {meta.key === 'overlay' && style.overlay && (
                          <>
                            <ColorRow label="Color" value={style.overlay.color} onChange={color => patchEffect('overlay', { color })} />
                            <SliderRow label="Opacity" value={Math.round(style.overlay.opacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('overlay', { opacity: v / 100 })} />
                            <div className="flex items-center gap-2 text-[10.5px]">
                              <span className="w-[62px] shrink-0 text-white/75 font-medium">Blend</span>
                              <select
                                value={style.overlay.blend || 'normal'}
                                onChange={e => patchEffect('overlay', { blend: e.target.value })}
                                className="flex-1 min-w-0 h-6 px-1.5 rounded bg-white/[0.08] border border-white/18 text-[10.5px] text-white outline-none capitalize"
                              >
                                {OVERLAY_BLENDS.map(b => (
                                  <option key={b} value={b} style={{ background: '#181224', color: '#fff' }}>{b}</option>
                                ))}
                              </select>
                            </div>
                          </>
                        )}

                        {meta.key === 'bevel' && style.bevel && (
                          <>
                            <SliderRow label="Depth" value={style.bevel.size} min={1} max={24} step={0.5} suffix="px" onChange={v => patchEffect('bevel', { size: v })} />
                            <SliderRow label="Angle" value={style.bevel.angle} min={0} max={360} suffix="°" onChange={v => patchEffect('bevel', { angle: v })} />
                            <SliderRow label="Altitude" value={style.bevel.altitude} min={5} max={85} suffix="°" onChange={v => patchEffect('bevel', { altitude: v })} />
                            <ColorRow label="Highlight" value={style.bevel.highlight} onChange={highlight => patchEffect('bevel', { highlight })} />
                            <SliderRow label="Hi Op." value={Math.round(style.bevel.highlightOpacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('bevel', { highlightOpacity: v / 100 })} />
                            <ColorRow label="Shadow" value={style.bevel.shadow} onChange={shadow => patchEffect('bevel', { shadow })} />
                            <SliderRow label="Sh Op." value={Math.round(style.bevel.shadowOpacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('bevel', { shadowOpacity: v / 100 })} />
                          </>
                        )}

                        {meta.key === 'satin' && style.satin && (
                          <>
                            <ColorRow label="Color" value={style.satin.color} onChange={color => patchEffect('satin', { color })} />
                            <SliderRow label="Opacity" value={Math.round(style.satin.opacity * 100)} min={0} max={100} suffix="%" onChange={v => patchEffect('satin', { opacity: v / 100 })} />
                            <SliderRow label="Offset X" value={style.satin.dx} min={-24} max={24} suffix="px" onChange={v => patchEffect('satin', { dx: v })} />
                            <SliderRow label="Offset Y" value={style.satin.dy} min={-24} max={24} suffix="px" onChange={v => patchEffect('satin', { dy: v })} />
                            <SliderRow label="Blur" value={style.satin.blur} min={1} max={32} suffix="px" onChange={v => patchEffect('satin', { blur: v })} />
                          </>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </div>
      </div>
    </motion.div>
  );
};

export default LayerEffectsDrawer;
