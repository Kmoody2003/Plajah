// Plajah Grand Parlor cosmetics: collectible deck skins and table venues for every card and board game.
// Pure data + rules (no React). Skins are earned by playing — never bought with real money here — and each one
// upgrades through three tiers as you win with it equipped: Standard → Gilded (foil edges, sheen) → Living
// (animated art). Venues ("levels") are whole art-directed rooms: backdrop, light, felt, rail and ambient motion.

export type SkinTier = 1 | 2 | 3;
export const TIER_NAME: Record<SkinTier, string> = { 1: 'Standard', 2: 'Gilded', 3: 'Living' };
/** Wins with a skin equipped needed to reach each tier. */
export const TIER_WINS: Record<SkinTier, number> = { 1: 0, 2: 8, 3: 25 };

export interface DeckSkin {
  id: string;
  name: string;
  /** One line of art direction, shown in the locker. */
  story: string;
  /** Parlor level needed to unlock (1 = everyone). */
  level: number;
  /** Colours the card CSS reads as variables. */
  ink: { black: string; red: string; face: string; faceEdge: string; accent: string; back1: string; back2: string };
  /** Which back artwork (components/games/cards/backs). */
  back: 'parlor' | 'deco' | 'ink' | 'rose' | 'chrome' | 'botanica' | 'neon' | 'aurora';
  /** Court-card treatment and pip style. */
  court: 'engraved' | 'deco' | 'brush' | 'leaded' | 'chrome' | 'botanical' | 'neon' | 'holo';
  /** A dark-faced deck (light ink). */
  dark?: boolean;
}

export const DECK_SKINS: ReadonlyArray<DeckSkin> = [
  { id: 'parlor', name: 'Grand Parlor', level: 1, back: 'parlor', court: 'engraved',
    story: 'The house deck: ivory linen, oxblood and ink, a violet back stamped in gold.',
    ink: { black: '#14161f', red: '#b4152b', face: '#fbf6ea', faceEdge: '#d9ccb0', accent: '#c9a24a', back1: '#2a1450', back2: '#0d0820' } },
  { id: 'blue-lantern', name: 'Blue Lantern', level: 2, back: 'deco', court: 'deco',
    story: 'Art Deco from the 8.9 jazz club: sunburst fans, gold leaf and midnight lacquer.',
    ink: { black: '#0e1a3a', red: '#b8312f', face: '#fdf8ee', faceEdge: '#d4b26a', accent: '#d4a640', back1: '#0b1838', back2: '#04091c' } },
  { id: 'ink-ember', name: 'Ink & Ember', level: 3, back: 'ink', court: 'brush',
    story: 'Rice paper, sumi ink washes and a single red seal — brushwork you can almost smell.',
    ink: { black: '#111111', red: '#c4291c', face: '#f3eee2', faceEdge: '#cfc5ae', accent: '#c4291c', back1: '#2b2b2b', back2: '#0a0a0a' } },
  { id: 'cathedral', name: 'Cathedral Glass', level: 4, back: 'rose', court: 'leaded',
    story: 'Leaded glass and a rose window — jewel light pouring through every card.',
    ink: { black: '#1b2147', red: '#a3122f', face: '#fbf7ef', faceEdge: '#b9a77d', accent: '#3a6fd8', back1: '#1a1446', back2: '#070418' } },
  { id: 'motor-city', name: 'Motor City Chrome', level: 5, back: 'chrome', court: 'chrome',
    story: 'Detroit steel: brushed chrome, pinstripes and grille-light, built on the line.',
    ink: { black: '#121417', red: '#c81e1e', face: '#f4f5f6', faceEdge: '#9aa3ad', accent: '#8aa0b6', back1: '#2a2f36', back2: '#0c0e11' } },
  { id: 'botanica', name: 'Botanica', level: 6, back: 'botanica', court: 'botanical',
    story: 'Victorian copper engravings: fern, fig and pressed flowers in sage and terracotta.',
    ink: { black: '#26352a', red: '#b0502c', face: '#f6f1e3', faceEdge: '#c8bb93', accent: '#7f9a6b', back1: '#2f4a35', back2: '#101c13' } },
  { id: 'neon-noir', name: 'Neon Noir', level: 8, back: 'neon', court: 'neon', dark: true,
    story: 'Rain on black glass and signs that hum — cyan and magenta after midnight.',
    ink: { black: '#5ff3ff', red: '#ff3fae', face: '#0b0d16', faceEdge: '#2a2f4a', accent: '#5ff3ff', back1: '#120a2a', back2: '#03030a' } },
  { id: 'aurora', name: 'Aurora', level: 10, back: 'aurora', court: 'holo',
    story: 'The mythic deck: iridescent pearl that shifts like northern lights as you move.',
    ink: { black: '#1c1d3a', red: '#c2185b', face: '#f7f6ff', faceEdge: '#c9c4f2', accent: '#8c7bff', back1: '#2d1a63', back2: '#071a2c' } },
];

export interface Venue {
  id: string;
  name: string;
  story: string;
  level: number;
  /** Felt surface and rail. */
  felt: { center: string; mid: string; edge: string };
  rail: string;
  /** Ambient motion layer. */
  ambient: 'none' | 'dust' | 'lights' | 'fireflies' | 'rain' | 'lanterns';
  /** Use the 3D lounge behind the art (the original Grand Parlor). */
  stage3d?: boolean;
}

export const VENUES: ReadonlyArray<Venue> = [
  { id: 'grand-parlor', name: 'The Grand Parlor', level: 1, stage3d: true, ambient: 'dust', rail: '#3d2112',
    story: 'Velvet, brass and lamplight — the house room.', felt: { center: '#147052', mid: '#0b4d37', edge: '#062c20' } },
  { id: 'blue-lantern-club', name: 'Blue Lantern Club', level: 2, ambient: 'dust', rail: '#1d1a2e',
    story: 'A 1940s jazz room: spotlights through smoke, a stage glowing behind you.', felt: { center: '#1d3f78', mid: '#122a55', edge: '#071631' } },
  { id: 'rooftop-dusk', name: 'Rooftop at Dusk', level: 3, ambient: 'lights', rail: '#4a2a1a',
    story: 'Detroit skyline at golden hour under a canopy of string lights.', felt: { center: '#8a3b2a', mid: '#5e2418', edge: '#33120b' } },
  { id: 'moon-garden', name: 'Moon Garden', level: 5, ambient: 'fireflies', rail: '#2a3a2a',
    story: 'A glass conservatory at night: moonlight, ferns and drifting fireflies.', felt: { center: '#2f5d4a', mid: '#1f4234', edge: '#0d231b' } },
  { id: 'midnight-express', name: 'Midnight Express', level: 7, ambient: 'rain', rail: '#3a1f14',
    story: 'An Art Deco dining car racing through the rain, city lights streaking past.', felt: { center: '#6b1f2e', mid: '#4a1420', edge: '#260a10' } },
  { id: 'lantern-lake', name: 'Lantern Lake', level: 9, ambient: 'lanterns', rail: '#2b2118',
    story: 'A pavilion on still water as a thousand paper lanterns rise.', felt: { center: '#25476b', mid: '#18324d', edge: '#0a1726' } },
];

export const skinById = (id: string | null | undefined) => DECK_SKINS.find(s => s.id === id) ?? DECK_SKINS[0];
export const venueById = (id: string | null | undefined) => VENUES.find(v => v.id === id) ?? VENUES[0];

// ───────────── progression (pure)
export interface ParlorProgress {
  /** Parlor XP from play, wins and lessons. */
  xp: number;
  /** Wins earned while each skin was equipped. */
  skinWins: Record<string, number>;
}
export const XP = { play: 10, win: 25, lesson: 15 } as const;

/** Level n needs 60·n·(n−1) XP: L2 at 120, L3 at 360, L5 at 1,200, L10 at 5,400. */
export const xpForLevel = (n: number) => 60 * n * (n - 1);
export function levelOf(xp: number): number { let n = 1; while (xp >= xpForLevel(n + 1)) n++; return n; }
export function levelProgress(xp: number): { level: number; into: number; need: number } {
  const level = levelOf(xp); const lo = xpForLevel(level), hi = xpForLevel(level + 1);
  return { level, into: xp - lo, need: hi - lo };
}
export const isUnlocked = (item: { level: number }, xp: number) => levelOf(xp) >= item.level;
export function tierOf(skinId: string, p: ParlorProgress): SkinTier {
  const w = p.skinWins[skinId] ?? 0;
  return w >= TIER_WINS[3] ? 3 : w >= TIER_WINS[2] ? 2 : 1;
}
