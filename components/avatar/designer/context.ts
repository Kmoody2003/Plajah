/**
 * context.ts — one Character Designer, many homes. Where it's opened (?context=apex | eraclash | ravencrest | riftrealm
 * | platform | forge) sets the accent, the title and the product line; who opens it (?role=player | creator | dev)
 * sets how much of the workflow shows. Players see the avatar tabs; creators and developers (Character Forge) get the
 * production tabs as they're added (rig, springs, cloth, fidelity, export) — never shown to players.
 */
export type Role = 'player' | 'creator' | 'dev';
export type DesignerTab = 'looks' | 'body' | 'face' | 'skin' | 'hair' | 'outfit' | 'gear';

export interface DesignerContext {
  id: string;
  product: string;
  title: string;
  /** accent gradient: from → to */
  accent: [string, string];
  role: Role;
  tabs: DesignerTab[];
}

const PLAYER_TABS: DesignerTab[] = ['looks', 'body', 'face', 'skin', 'hair', 'outfit', 'gear'];

const CONTEXTS: Record<string, Omit<DesignerContext, 'role' | 'tabs'>> = {
  apex: { id: 'apex', product: 'Plajah Motorsport Apex', title: 'Character Designer', accent: ['#6B0099', '#D40055'] },
  eraclash: { id: 'eraclash', product: 'Era Clash', title: 'Fighter Designer', accent: ['#8a5a00', '#e0a526'] },
  ravencrest: { id: 'ravencrest', product: 'Ravencrest', title: 'Character Designer', accent: ['#1d4d2b', '#5fbf4a'] },
  riftrealm: { id: 'riftrealm', product: 'Rift Realm', title: 'Vessel Designer', accent: ['#0b3a66', '#00DAF3'] },
  platform: { id: 'platform', product: 'Plajah', title: 'Avatar', accent: ['#6B0099', '#D40055'] },
  forge: { id: 'forge', product: 'Plajah Game Studio', title: 'Character Forge', accent: ['#6B0099', '#FF8C00'] },
};

export function contextFromUrl(search = typeof location !== 'undefined' ? location.search : ''): DesignerContext {
  const q = new URLSearchParams(search);
  const base = CONTEXTS[q.get('context') ?? ''] ?? CONTEXTS.apex;
  const role = (['player', 'creator', 'dev'] as Role[]).find((r) => r === q.get('role')) ?? (base.id === 'forge' ? 'creator' : 'player');
  return { ...base, role, tabs: PLAYER_TABS };
}

/** Accent everything the designer paints with the brand gradient. */
export function applyContextTheme(c: DesignerContext): void {
  const root = document.documentElement.style;
  root.setProperty('--pj-grad-brand', `linear-gradient(135deg, ${c.accent[0]} 0%, ${c.accent[1]} 100%)`);
  root.setProperty('--ad-accent', c.accent[1]);
  root.setProperty('--ad-accent-2', c.accent[0]);
  document.title = `${c.title} · ${c.product}`;
}
