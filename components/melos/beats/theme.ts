// Melos Beats — instrument-tier tokens. Per the two-tier rule (PLAJAH_MELOS_BLUEPRINT.md §6),
// the instrument surface is matte #0A0A0D in EVERY Melos skin; only the skin's accent crosses
// the Beats door. Semantic colors are strict — never decorative:
export const SURFACE = '#0A0A0D';       // matte slab (pads, steps, knobs, console)
export const SURFACE_RAISED = '#111116';
export const SURFACE_CELL = '#17171C';
export const WASH_BG = '#0C0812';       // page ground under the glass panels
export const ARMED = '#FF8C00';         // armed / recording / live signal
export const PLAYHEAD = '#00DAF3';      // playhead / realtime
export const SELECT = '#D40055';        // selection / focus
export const BRAND_A = '#6B0099';       // brand chrome ONLY (wordmark, publish CTA)
export const BRAND_B = '#D40055';
export const ACCENT_DEFAULT = '#D0BCFF'; // Lamplight accent — future Melos shell overrides via prop

export const GROUP_COLORS = ['#FF8C00', '#D40055', '#00DAF3', '#D0BCFF'] as const;

export const glassPanel =
  'bg-white/[0.055] border border-white/10 rounded-[18px] backdrop-blur-xl';
export const slabPanel =
  'bg-[#0E0E12] border border-white/[0.16] rounded-[20px] shadow-[0_18px_40px_-18px_rgba(0,0,0,0.7)]';

export interface StudioChromePalette {
  isLight: boolean;
  bg: string;
  washPurple: string;
  washCyan: string;
  washMagenta: string;
  fg: string;
  fg2: string;
  fg3: string;
  g1: string;
  g2: string;
  g3: string;
  bd: string;
  bd2: string;
  eyebrow: string;
  cyan: string;
  ok: string;
  dock: string;
  lane: string;
  lane2: string;
  hinge: string;
}

export const DARK_CHROME: StudioChromePalette = {
  isLight: false,
  bg: '#020202',
  washPurple: 'radial-gradient(560px 320px at 10% -6%, rgba(107,0,153,0.34), transparent 62%)',
  washCyan: 'radial-gradient(560px 320px at 90% -6%, rgba(0,218,243,0.16), transparent 62%)',
  washMagenta: 'radial-gradient(560px 320px at 10% -6%, rgba(212,0,85,0.22), transparent 62%)',
  fg: '#FFFFFF',
  fg2: 'rgba(255,255,255,0.68)',
  fg3: 'rgba(255,255,255,0.50)',
  g1: 'rgba(255,255,255,0.04)',
  g2: 'rgba(255,255,255,0.07)',
  g3: 'rgba(255,255,255,0.12)',
  bd: 'rgba(255,255,255,0.09)',
  bd2: 'rgba(255,255,255,0.16)',
  eyebrow: '#FF8C00',
  cyan: '#00DAF3',
  ok: '#06D6A0',
  dock: 'rgba(12,12,16,0.94)',
  lane: '#08080B',
  lane2: '#0C0C10',
  hinge: '#000000',
};

export const LIGHT_CHROME: StudioChromePalette = {
  isLight: true,
  bg: '#F5F4F7',
  washPurple: 'radial-gradient(560px 320px at 10% -6%, rgba(107,0,153,0.10), transparent 62%)',
  washCyan: 'radial-gradient(560px 320px at 90% -6%, rgba(0,218,243,0.10), transparent 62%)',
  washMagenta: 'radial-gradient(560px 320px at 10% -6%, rgba(212,0,85,0.08), transparent 62%)',
  fg: '#0B0B10',
  fg2: 'rgba(11,11,16,0.72)',
  fg3: 'rgba(11,11,16,0.58)',
  g1: '#FFFFFF',
  g2: 'rgba(11,11,16,0.05)',
  g3: 'rgba(11,11,16,0.09)',
  bd: 'rgba(11,11,16,0.10)',
  bd2: 'rgba(11,11,16,0.18)',
  eyebrow: '#A65800',
  cyan: '#007C88',
  ok: '#047857',
  dock: 'rgba(255,255,255,0.95)',
  lane: '#FFFFFF',
  lane2: '#F0EFF3',
  hinge: '#DAD8DF',
};

export function readIsLightChrome(): boolean {
  if (typeof document === 'undefined') return false;
  const cls = document.body?.classList;
  return Boolean(cls?.contains('theme-light') || cls?.contains('theme-pastel'));
}

