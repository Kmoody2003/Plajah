import React, { useEffect, useState } from 'react';
import { Lock, Globe, Sparkles, DollarSign } from 'lucide-react';
import { SanctuaryGate, SanctuaryTier, SanctuaryAccessType } from '../../types';
import { resolveGateAccess } from '../../services/sanctuaryService';
import { purchaseSanctuaryUnlock } from '../../services/stripeService';
import { BACKSTAGE_TOKENS } from './SanctuaryIdentity';

// ─── Access hook ────────────────────────────────────────────────────────────────
export function useGateAccess(gate: SanctuaryGate | undefined, itemId: string) {
  const [state, setState] = useState<{ loading: boolean; allowed: boolean }>({ loading: !!gate, allowed: !gate });
  useEffect(() => {
    let live = true;
    if (!gate) { setState({ loading: false, allowed: true }); return; }
    setState({ loading: true, allowed: false });
    resolveGateAccess(gate, itemId).then(allowed => { if (live) setState({ loading: false, allowed }); });
    return () => { live = false; };
  }, [gate?.sanctuaryId, gate?.accessType, itemId]);
  return state;
}

// ─── Lock overlay (players & PostCard render this when access is denied) ────────
export const SanctuaryGateLock: React.FC<{
  gate: SanctuaryGate;
  itemId: string;
  itemTitle?: string;
  onVisitSanctuary?: (sanctuaryId: string) => void;
  className?: string;
}> = ({ gate, itemId, itemTitle, onVisitSanctuary, className = '' }) => {
  const [busy, setBusy] = useState(false);
  const unlock = async () => {
    setBusy(true);
    try {
      await purchaseSanctuaryUnlock({
        creatorId: gate.sanctuaryId,
        itemId,
        itemType: 'CONTENT',
        itemTitle,
        price: gate.oneTimePrice || 0,
      });
    } catch {
      setBusy(false);
    }
  };
  return (
    <div
      className={`relative rounded-[24px] overflow-hidden flex flex-col items-center justify-center text-center p-6 gap-3 min-h-[190px] ${className}`}
      style={{
        background: BACKSTAGE_TOKENS.surface,
        border: `1px solid ${BACKSTAGE_TOKENS.border}`,
        boxShadow: BACKSTAGE_TOKENS.elev2,
      }}
    >
      {gate.previewUrl && (
        <img src={gate.previewUrl} className="absolute inset-0 w-full h-full object-cover opacity-20 blur-sm" alt="" />
      )}
      <div
        className="relative w-12 h-12 rounded-full flex items-center justify-center"
        style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.borderStrong}` }}
      >
        <Lock size={20} style={{ color: BACKSTAGE_TOKENS.text }} />
      </div>
      <div className="relative space-y-1">
        <p className="font-[family-name:var(--font-display)] font-semibold text-base" style={{ color: BACKSTAGE_TOKENS.text }}>
          {gate.label || (gate.accessType === 'ONE_TIME' ? 'Unlock this drop' : 'Backstage members only')}
        </p>
        {itemTitle && (
          <p className="text-xs max-w-[260px] truncate" style={{ color: BACKSTAGE_TOKENS.muted }}>
            {itemTitle}
          </p>
        )}
      </div>
      <div className="relative flex items-center gap-2 pt-1">
        {gate.accessType === 'ONE_TIME' ? (
          <button
            type="button"
            data-keep-dark="true"
            onClick={unlock}
            disabled={busy}
            className="min-h-[44px] px-5 rounded-full text-sm font-bold text-white disabled:opacity-45"
            style={{ background: BACKSTAGE_TOKENS.gradBrand, boxShadow: BACKSTAGE_TOKENS.glowBrand }}
          >
            {busy ? 'Opening…' : `Unlock · $${gate.oneTimePrice}`}
          </button>
        ) : (
          <button
            type="button"
            data-keep-dark="true"
            onClick={() => onVisitSanctuary?.(gate.sanctuaryId)}
            className="min-h-[44px] px-5 rounded-full text-sm font-bold text-white inline-flex items-center gap-1.5"
            style={{ background: BACKSTAGE_TOKENS.gradBrand, boxShadow: BACKSTAGE_TOKENS.glowBrand }}
          >
            <Sparkles size={14} /> Open Backstage
          </button>
        )}
      </div>
    </div>
  );
};

// ─── Gate picker (UniversalPostComposer attaches a Backstage gate) ──────────────
export const SanctuaryGatePicker: React.FC<{
  sanctuaryId: string;
  tiers?: SanctuaryTier[];
  value?: SanctuaryGate;
  onChange: (gate: SanctuaryGate | undefined) => void;
}> = ({ sanctuaryId, tiers = [], value, onChange }) => {
  const access: SanctuaryAccessType | 'OFF' = value?.accessType ?? 'OFF';
  const set = (a: SanctuaryAccessType | 'OFF') => {
    if (a === 'OFF') return onChange(undefined);
    if (a === 'ONE_TIME') return onChange({ sanctuaryId, accessType: 'ONE_TIME', oneTimePrice: value?.oneTimePrice || 3 });
    if (a === 'TIER') return onChange({ sanctuaryId, accessType: 'TIER', requiredTierIds: value?.requiredTierIds || [] });
    onChange({ sanctuaryId, accessType: 'FREE' });
  };
  const opts: { a: SanctuaryAccessType | 'OFF'; label: string; icon: React.ReactNode }[] = [
    { a: 'OFF', label: 'Public', icon: <Globe size={12} /> },
    { a: 'TIER', label: 'Members', icon: <Lock size={12} /> },
    { a: 'ONE_TIME', label: 'Paid', icon: <DollarSign size={12} /> },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: BACKSTAGE_TOKENS.eyebrow }}>
        Backstage gate
      </span>
      <div className="flex items-center gap-1.5">
        {opts.map(o => {
          const active = access === o.a;
          return (
            <button
              key={o.a}
              type="button"
              onClick={() => set(o.a)}
              className="flex items-center gap-1.5 px-3 min-h-[34px] rounded-full text-xs font-semibold transition-all"
              style={
                active
                  ? { background: BACKSTAGE_TOKENS.text, color: BACKSTAGE_TOKENS.bg }
                  : { color: BACKSTAGE_TOKENS.muted, border: `1px solid ${BACKSTAGE_TOKENS.border}` }
              }
            >
              {o.icon} {o.label}
            </button>
          );
        })}
      </div>
      {access === 'ONE_TIME' && (
        <div
          className="flex items-center gap-1 px-3 min-h-[34px] rounded-full"
          style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}` }}
        >
          <span className="text-xs" style={{ color: BACKSTAGE_TOKENS.faint }}>$</span>
          <input
            type="number"
            min={1}
            value={value?.oneTimePrice ?? 3}
            onChange={e => onChange({ sanctuaryId, accessType: 'ONE_TIME', oneTimePrice: Number(e.target.value) })}
            className="w-12 bg-transparent text-xs font-semibold outline-none tabular-nums"
            style={{ color: BACKSTAGE_TOKENS.text }}
          />
        </div>
      )}
      {access === 'TIER' && tiers.length > 0 && (
        <select
          value={(value?.requiredTierIds && value.requiredTierIds[0]) || ''}
          onChange={e => onChange({ sanctuaryId, accessType: 'TIER', requiredTierIds: e.target.value ? [e.target.value] : [] })}
          className="min-h-[34px] rounded-full px-3 text-xs outline-none"
          style={{ background: BACKSTAGE_TOKENS.glass2, border: `1px solid ${BACKSTAGE_TOKENS.border}`, color: BACKSTAGE_TOKENS.text }}
        >
          <option value="">Any member</option>
          {tiers.map(t => <option key={t.id} value={t.id}>{t.name}+</option>)}
        </select>
      )}
    </div>
  );
};
