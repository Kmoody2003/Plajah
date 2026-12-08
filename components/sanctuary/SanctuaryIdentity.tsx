import React from 'react';
import { Lock, Sparkles } from 'lucide-react';

// ─── Backstage (Sanctuary) visual tokens ───────────────────────────────────────
// Follows Plajah's unified Dark + Light design system (Outfit + Inter, frosted glass
// surfaces, pill controls, single --pj-grad-brand CTA per view).
// `SANCTUARY_THEME` keeps its legacy property names so external screens like
// SanctuaryHubView stay 100% compatible while automatically shifting to theme-reactive
// Plajah tokens across Dark and Light modes.

export const BACKSTAGE_TOKENS = {
  bg: 'var(--bg-color)',
  surface: 'var(--pj-surface)',
  surface2: 'var(--pj-surface-2)',
  glass1: 'var(--pj-glass-1)',
  glass2: 'var(--pj-glass-2)',
  glass3: 'var(--pj-glass-3)',
  glass4: 'var(--pj-glass-4)',
  border: 'var(--pj-border)',
  borderStrong: 'var(--pj-border-strong)',
  text: 'var(--pj-text)',
  text2: 'var(--pj-text-2)',
  muted: 'var(--pj-text-muted)',
  faint: 'var(--pj-text-faint)',
  eyebrow: 'var(--pj-accent-ink)',
  gradBrand: 'var(--pj-grad-brand)',
  magenta: 'var(--pj-magenta)',
  purple: 'var(--pj-purple)',
  orange: 'var(--pj-orange)',
  success: 'var(--pj-success)',
  warning: 'var(--pj-warning)',
  danger: 'var(--pj-danger)',
  elev2: 'var(--pj-elev-2)',
  elev3: 'var(--pj-elev-3)',
  glowBrand: 'var(--pj-glow-brand)',
} as const;

export const SANCTUARY_THEME = {
  gold: 'var(--pj-orange)',
  goldSoft: 'var(--pj-text)',
  goldDeep: 'var(--pj-accent-ink)',
  garnet: 'var(--pj-magenta)',
  obsidian: 'var(--bg-color)',
  panel: 'var(--pj-surface)',
  line: 'var(--pj-border)',
  heroGradient:
    'linear-gradient(135deg, rgba(107,0,153,0.22) 0%, rgba(212,0,85,0.14) 52%, rgba(255,140,0,0.10) 100%)',
  goldSheen:
    'linear-gradient(120deg, rgba(107,0,153,0.14), rgba(212,0,85,0.10))',
} as const;

export const BACKSTAGE_CARD_STYLE: React.CSSProperties = {
  background: BACKSTAGE_TOKENS.surface,
  border: `1px solid ${BACKSTAGE_TOKENS.border}`,
  boxShadow: BACKSTAGE_TOKENS.elev2,
};

/** Eyebrow wordmark chip labelling a Backstage space. */
export const SanctuaryBadge: React.FC<{ size?: 'sm' | 'md'; label?: string; className?: string }> = ({
  size = 'md',
  label = 'Backstage',
  className = '',
}) => {
  const sm = size === 'sm';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-bold uppercase tracking-[0.16em] ${
        sm ? 'px-2.5 py-1 text-[10px]' : 'px-3 py-1 text-[11px]'
      } ${className}`}
      style={{
        color: BACKSTAGE_TOKENS.eyebrow,
        background: BACKSTAGE_TOKENS.glass2,
        border: `1px solid ${BACKSTAGE_TOKENS.border}`,
      }}
    >
      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: BACKSTAGE_TOKENS.magenta }} />
      {label}
    </span>
  );
};

/** Lock badge for gated posts or vault items. */
export const SanctuaryLockChip: React.FC<{ text?: string; className?: string }> = ({
  text = 'Members only',
  className = '',
}) => (
  <span
    data-keep-dark="true"
    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${className}`}
    style={{
      color: '#FFFFFF',
      background: 'rgba(15, 23, 42, 0.72)',
      border: '1px solid rgba(255, 255, 255, 0.16)',
      backdropFilter: 'blur(8px)',
    }}
  >
    <Lock size={11} className="shrink-0" />
    {text}
  </span>
);

/** Tier or one-time price pill. */
export const SanctuaryPriceTag: React.FC<{ price?: number; tier?: string; className?: string }> = ({
  price,
  tier,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold ${className}`}
    style={{
      color: BACKSTAGE_TOKENS.text,
      background: BACKSTAGE_TOKENS.glass2,
      border: `1px solid ${BACKSTAGE_TOKENS.border}`,
    }}
  >
    <Sparkles size={11} style={{ color: BACKSTAGE_TOKENS.eyebrow }} />
    {tier ? tier : price != null ? `$${price}` : 'Free'}
  </span>
);
