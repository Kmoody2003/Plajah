/**
 * context.ts — one Holistic Character Rigger, many homes.
 *
 * Where it's opened (`?context=apex | eraclash | ravencrest | riftrealm | platform | forge | fabula | chora`)
 * sets the accent, title, and product line; who opens it (`?role=player | creator | dev`) sets Simple vs. Pro
 * progressive disclosure. Players see the streamlined creator tabs (including Capture & Voice); creators and
 * developers unlock the full Character Forge, Plajah Build Cloth/XPBD, 2D/3D Rig, Physics, and Export tabs.
 */
export type Role = 'player' | 'creator' | 'dev';
export type DesignerTab =
  | 'capture'
  | 'looks'
  | 'body'
  | 'face'
  | 'skin'
  | 'hair'
  | 'outfit'
  | 'gear'
  | 'story'
  | 'voice'
  | 'rig'
  | 'export';

export interface DesignerContext {
  id: string;
  product: string;
  title: string;
  /** accent gradient: from → to */
  accent: [string, string];
  role: Role;
  tabs: DesignerTab[];
  /** True ONLY for verified Plajah-only internal studio accounts; false for all regular platform accounts. */
  plajahStudio: boolean;
  /** Single Plajah IP character explicitly opened for a supervised build session (null unless opened explicitly). */
  supervisedLookId: string | null;
}

export const PLAYER_TABS: DesignerTab[] = ['looks', 'capture', 'body', 'face', 'skin', 'hair', 'outfit', 'gear', 'story', 'voice'];
export const CREATOR_TABS: DesignerTab[] = ['capture', 'looks', 'body', 'face', 'skin', 'hair', 'outfit', 'gear', 'story', 'voice', 'rig', 'export'];

const CONTEXTS: Record<string, Omit<DesignerContext, 'role' | 'tabs' | 'plajahStudio' | 'supervisedLookId'>> = {
  apex: { id: 'apex', product: 'Plajah Motorsport Apex', title: 'Character Designer', accent: ['#6B0099', '#D40055'] },
  eraclash: { id: 'eraclash', product: 'Era Clash 3D', title: 'Fighter Rigger', accent: ['#8a5a00', '#e0a526'] },
  ravencrest: { id: 'ravencrest', product: 'Ravencrest', title: 'Character Rigger', accent: ['#1d4d2b', '#5fbf4a'] },
  riftrealm: { id: 'riftrealm', product: 'Vesselbound · Rift Realm', title: 'Vessel Rigger', accent: ['#0b3a66', '#00DAF3'] },
  platform: { id: 'platform', product: 'Plajah Platform', title: 'Character Rigger', accent: ['#6B0099', '#D40055'] },
  forge: { id: 'forge', product: 'Plajah Game Studio', title: 'Character Rigger & Forge', accent: ['#6B0099', '#FF8C00'] },
  fabula: { id: 'fabula', product: 'Plajah Fabula', title: '2D & 3D Character Rigger', accent: ['#6B0099', '#00DAF3'] },
  chora: { id: 'chora', product: 'Plajah Chora', title: 'Band & Voice Rigger', accent: ['#7C3AED', '#F43F5E'] },
};

export function tabsForRole(role: Role): DesignerTab[] {
  return role === 'player' ? [...PLAYER_TABS] : [...CREATOR_TABS];
}

export function contextFromUrl(search = typeof location !== 'undefined' ? location.search : ''): DesignerContext {
  const q = new URLSearchParams(search);
  const base = CONTEXTS[q.get('context') ?? ''] ?? CONTEXTS.platform;
  const defaultRole: Role = base.id === 'forge' || base.id === 'fabula' || base.id === 'eraclash' || base.id === 'chora' ? 'creator' : 'player';
  const role = (['player', 'creator', 'dev'] as Role[]).find((r) => r === q.get('role')) ?? defaultRole;
  // First-party Plajah IP (Era Clash cast, broadcast hosts) stays strictly behind Plajah-only studio accounts
  // unless explicitly opened for a single-character supervised build session (`?openLook=<id>&supervision=1`).
  const plajahStudio = q.get('account') === 'plajah' || q.get('plajahStudio') === '1';
  const openLook = (q.get('openLook') ?? '').trim();
  const supervisedLookId = openLook && (q.get('supervision') === '1' || plajahStudio) ? openLook : null;
  return { ...base, role, tabs: tabsForRole(role), plajahStudio, supervisedLookId };
}

/** Accent everything the designer paints with the brand gradient. */
export function applyContextTheme(c: DesignerContext): void {
  const root = document.documentElement.style;
  root.setProperty('--pj-grad-brand', `linear-gradient(135deg, ${c.accent[0]} 0%, ${c.accent[1]} 100%)`);
  root.setProperty('--ad-accent', c.accent[1]);
  root.setProperty('--ad-accent-2', c.accent[0]);
  document.title = `${c.title} · ${c.product}`;
}
