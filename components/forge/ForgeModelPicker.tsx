/**
 * ForgeModelPicker — the model chooser for Plajah Forge. Shows what this account can run right now first,
 * then what it would take to unlock the rest (an upgrade, a download, or Plajah Desktop).
 * A bottom sheet on phones, a centred panel on larger screens.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, Lock, Monitor, X } from 'lucide-react';
import { PLAN_LABEL } from '../../services/genCloud/client';
import { forgeAvailability, type ForgeModality, type ForgeModel, type ForgeRuntime } from '../../services/forge/forgeCatalog';

const TABS: Array<[ForgeModality, string]> = [['image', 'Images'], ['video', 'Video'], ['upscale', 'Upscale'], ['audio', 'Voice']];
const PER: Record<ForgeModel['unitLabel'], string> = { img: 'image', sec: 'second', min: 'minute', mesh: 'mesh' };

export interface ForgeModelPickerProps {
  models: ForgeModel[];
  selectedId?: string;
  localGpuOnline: boolean;
  initialModality?: ForgeModality;
  initialRuntime?: 'all' | ForgeRuntime;
  /** e.g. "Company balance · 29,990 credits" */
  balanceLine?: string;
  onSelect: (model: ForgeModel) => void;
  /** A local model that still needs downloading. */
  onManageLocal: () => void;
  onClose: () => void;
}

const lockText = (m: ForgeModel) =>
  m.reason === 'adult_only' ? 'Verified adults only'
    : m.reason === 'restricted_account' ? 'Not on this account'
      : m.upgradeTo ? `Plajah+ ${PLAN_LABEL[m.upgradeTo] || m.upgradeTo}` : 'Upgrade';

const ForgeModelPicker: React.FC<ForgeModelPickerProps> = ({
  models, selectedId, localGpuOnline, initialModality = 'image', initialRuntime = 'all', balanceLine, onSelect, onManageLocal, onClose,
}) => {
  const [tab, setTab] = useState<ForgeModality>(initialModality);
  const [runtime, setRuntime] = useState<'all' | ForgeRuntime>(initialRuntime);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { ready, rest } = useMemo(() => {
    const shown = models.filter((m) => m.modality === tab && (runtime === 'all' || m.runtime === runtime));
    return {
      ready: shown.filter((m) => forgeAvailability(m, localGpuOnline) === 'ready'),
      rest: shown.filter((m) => forgeAvailability(m, localGpuOnline) !== 'ready'),
    };
  }, [models, tab, runtime, localGpuOnline]);

  const card = (m: ForgeModel) => {
    const state = forgeAvailability(m, localGpuOnline);
    const picked = m.id === selectedId;
    return (
      <button
        key={m.id}
        type="button"
        disabled={state === 'locked' || state === 'offline'}
        aria-current={picked ? 'true' : undefined}
        onClick={() => { if (state === 'download') onManageLocal(); else onSelect(m); }}
        className="relative text-left p-3.5 rounded-2xl border flex flex-col gap-2 transition enabled:hover:-translate-y-px enabled:hover:brightness-110 disabled:cursor-default"
        style={{
          background: picked ? 'rgba(255,140,0,0.12)' : 'var(--pj-glass-2)',
          borderColor: picked ? '#FF8C00' : 'var(--pj-border)',
          opacity: state === 'ready' ? 1 : 0.68,
        }}
      >
        <span className="flex items-start gap-2.5">
          <span className="mt-1 w-2.5 h-2.5 rounded-full shrink-0" style={{ background: m.accent }} />
          <span className="flex-1 min-w-0">
            <span className="block text-[14px] font-bold leading-tight" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>{m.name}</span>
            <span className="block text-[12px] leading-snug mt-0.5 line-clamp-2" style={{ color: 'var(--pj-text-muted)' }}>{m.blurb}</span>
          </span>
          {picked && <Check size={16} className="shrink-0" style={{ color: '#FF8C00' }} />}
        </span>
        <span className="mt-auto flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
          <span
            className="px-2 py-0.5 rounded-full"
            style={m.runtime === 'local' ? { background: 'rgba(6,214,160,0.16)', color: '#06D6A0' } : { background: 'rgba(255,140,0,0.14)', color: 'var(--pj-accent-ink, #FF8C00)' }}
          >
            {m.runtime === 'local' ? 'Free · This PC' : `${m.creditsPerUnit} credits / ${PER[m.unitLabel]}`}
          </span>
          {m.lane === 'premium' && <span className="px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--pj-border-strong)' }}>Premium</span>}
          {m.audio && <span className="px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--pj-border-strong)' }}>With sound</span>}
          {m.needsSourceImage && <span style={{ color: 'var(--pj-text-faint)' }}>Needs an image</span>}
          {state === 'locked' && <span className="ml-auto inline-flex items-center gap-1"><Lock size={11} /> {lockText(m)}</span>}
          {state === 'download' && <span className="ml-auto inline-flex items-center gap-1"><Download size={11} /> {m.sizeGb} GB</span>}
          {state === 'offline' && <span className="ml-auto inline-flex items-center gap-1"><Monitor size={11} /> Open Plajah Desktop</span>}
        </span>
      </button>
    );
  };

  const section = (title: string, list: ForgeModel[]) => list.length > 0 && (
    <section className="flex flex-col gap-2">
      <h4 className="m-0 text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: 'var(--pj-text-faint)' }}>{title} · {list.length}</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{list.map(card)}</div>
    </section>
  );

  return (
    <div className="fixed inset-0 z-[240] bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose a model"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[88vh] sm:max-h-[80vh] flex flex-col rounded-t-[28px] sm:rounded-[28px] border shadow-2xl overflow-hidden"
        style={{ background: 'var(--bg-color, #14101B)', borderColor: 'var(--pj-border-strong)', color: 'var(--pj-text)' }}
      >
        <header className="px-5 pt-5 pb-3 border-b flex flex-col gap-3" style={{ borderColor: 'var(--pj-border)' }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="m-0 text-[20px] font-bold" style={{ fontFamily: 'var(--font-display, Outfit, sans-serif)' }}>Choose a model</h3>
              {balanceLine && <div className="text-[12px] mt-0.5" style={{ color: 'var(--pj-text-muted)' }}>{balanceLine}</div>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10">
              <X size={18} />
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="tablist" aria-label="What to make" className="flex gap-1">
              {TABS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  onClick={() => setTab(id)}
                  className="h-8 px-3.5 rounded-full text-[13px] font-semibold"
                  style={{ background: tab === id ? 'rgba(255,140,0,0.18)' : 'transparent', color: tab === id ? 'var(--pj-text)' : 'var(--pj-text-muted)' }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="inline-flex p-0.5 rounded-full border text-[11px] font-bold" style={{ borderColor: 'var(--pj-border)' }}>
              {([['all', 'All'], ['local', 'This PC'], ['cloud', 'Cloud']] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={runtime === id}
                  onClick={() => setRuntime(id)}
                  className="h-7 px-2.5 rounded-full"
                  style={{ background: runtime === id ? 'var(--pj-glass-2)' : 'transparent', color: runtime === id ? 'var(--pj-text)' : 'var(--pj-text-muted)' }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </header>
        <div className="overflow-y-auto custom-scrollbar p-5 flex flex-col gap-5">
          {section('Ready for you', ready)}
          {section('Not available yet', rest)}
          {!ready.length && !rest.length && (
            <div className="py-10 text-center text-[13px]" style={{ color: 'var(--pj-text-muted)' }}>No models here. Try another tab or show All.</div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ForgeModelPicker;
