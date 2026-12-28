// playkit/physics/kithPrism.ts
//
// Pure deterministic 4-face 3D wrap-around prism puzzle & Kith rescue engine.
// Zero DOM / Three.js imports so it runs identically in Node tests and the browser.

export const FACES = 4;
export const COLS_PER_FACE = 6;
export const TOTAL_COLS = FACES * COLS_PER_FACE; // 24 columns wrapping mod 24
export const ROWS = 14;
export const SPAWN_HEIGHT_BUFFER = 3; // allow pieces to spawn slightly above top row

export type KithId =
  | 'rello'
  | 'chora'
  | 'moki'
  | 'zippi'
  | 'nori'
  | 'pippa'
  | 'bram'
  | 'luma'
  | 'tavi'
  | 'fenn';

export const ALL_KITH_IDS: readonly KithId[] = [
  'rello',
  'chora',
  'moki',
  'zippi',
  'nori',
  'pippa',
  'bram',
  'luma',
  'tavi',
  'fenn',
] as const;

export type PieceType = 'I' | 'O' | 'T' | 'S' | 'Z' | 'J' | 'L';
export type PieceKind = 'crystal' | 'forcefield' | 'resonance';
export type GameMode = 'campaign' | 'endless' | 'zen';
export type GamePhase = 'title' | 'playing' | 'paused' | 'stage-clear' | 'game-over';

export interface KithPerk {
  kithId: KithId;
  name: string;
  perkTitle: string;
  description: string;
  speedMult: number;
  maxStepUp: number;
  maxGapHop: number;
  shieldDuration: number;
  shieldRadiusCols: number;
  forcefieldCadence: number; // auto forcefield piece every N spawns
  resonanceCadence: number; // auto resonance piece every N spawns
  sweepBonusSeconds: number; // added to every sweep interval
  phasePulseBonus: number; // seconds added on Phase Pulse
  startCharge: number; // initial forcefield charge (0..100)
  chargeGainMult: number;
  gravityMult: number;
  hardDropQuake: boolean; // any hard drop cracks cages directly beneath
  scoreMult: number;
}

const DEFAULT_PERK: Omit<KithPerk, 'kithId' | 'name' | 'perkTitle' | 'description'> = {
  speedMult: 1.0,
  maxStepUp: 1,
  maxGapHop: 1,
  shieldDuration: 10,
  shieldRadiusCols: 1,
  forcefieldCadence: 5,
  resonanceCadence: 4,
  sweepBonusSeconds: 0,
  phasePulseBonus: 5,
  startCharge: 50,
  chargeGainMult: 1.0,
  gravityMult: 1.0,
  hardDropQuake: false,
  scoreMult: 1.0,
};

export const KITH_PERKS: Record<KithId, KithPerk> = {
  rello: {
    ...DEFAULT_PERK,
    kithId: 'rello',
    name: 'Reello',
    perkTitle: 'Spotlight Resonance',
    description: 'Every 3rd block is a Resonance crystal (cracks cages on hard drop) +20% score.',
    resonanceCadence: 3,
    scoreMult: 1.2,
  },
  chora: {
    ...DEFAULT_PERK,
    kithId: 'chora',
    name: 'Chora',
    perkTitle: 'Groove Cadence',
    description: 'Freed Kith move 25% faster and Phase Pulse freezes the Warden for +7s.',
    speedMult: 1.25,
    phasePulseBonus: 7,
  },
  moki: {
    ...DEFAULT_PERK,
    kithId: 'moki',
    name: 'Moki',
    perkTitle: 'Moss Climber',
    description: 'Freed Kith agilely climb 2-block-tall ledges without needing extra stairs.',
    maxStepUp: 2,
  },
  zippi: {
    ...DEFAULT_PERK,
    kithId: 'zippi',
    name: 'Zippi',
    perkTitle: 'Lightning Sprint',
    description: 'Freed Kith dash 45% faster across bridges and around prism corners.',
    speedMult: 1.45,
  },
  nori: {
    ...DEFAULT_PERK,
    kithId: 'nori',
    name: 'Nori',
    perkTitle: 'Tide Leaper',
    description: 'Freed Kith gracefully leap across 2-cell-wide bridge gaps.',
    maxGapHop: 2,
  },
  pippa: {
    ...DEFAULT_PERK,
    kithId: 'pippa',
    name: 'Pippa',
    perkTitle: 'Confetti Surge',
    description: 'Begin every stage with 100% Forcefield Charge and +30% faster charge gain.',
    startCharge: 100,
    chargeGainMult: 1.3,
  },
  bram: {
    ...DEFAULT_PERK,
    kithId: 'bram',
    name: 'Bram',
    perkTitle: 'Cairn Quake',
    description: 'Every hard drop unleashes a shockwave that cracks cages directly beneath.',
    hardDropQuake: true,
  },
  luma: {
    ...DEFAULT_PERK,
    kithId: 'luma',
    name: 'Luma',
    perkTitle: 'Lunar Grace',
    description: 'Every 4th piece is an Aegis Forcefield block and blocks descend 15% gentler.',
    forcefieldCadence: 4,
    gravityMult: 0.85,
  },
  tavi: {
    ...DEFAULT_PERK,
    kithId: 'tavi',
    name: 'Tavi',
    perkTitle: 'Aegis Overclock',
    description: 'Forcefield Shields last 14 seconds and expand to cover ±2 columns wide.',
    shieldDuration: 14,
    shieldRadiusCols: 2,
  },
  fenn: {
    ...DEFAULT_PERK,
    kithId: 'fenn',
    name: 'Fenn',
    perkTitle: 'Cryo Delay',
    description: 'Chills the Hollow Warden, adding +4 seconds to every Corruption Sweep timer.',
    sweepBonusSeconds: 4,
  },
};

export interface CageData {
  kithId: KithId;
  hp: number;
  maxHp: number;
  rescued: boolean;
  hitFlash: number;
}

export interface GridCell {
  kind: 'block' | 'forcefield' | 'resonance' | 'cage';
  color: string;
  accent?: string;
  pieceType?: PieceType;
  shieldTimer?: number;
  shieldMax?: number;
  cage?: CageData;
  lockedAt?: number;
}

export type Cell = GridCell | null;

export interface ActivePiece {
  type: PieceType;
  kind: PieceKind;
  rot: number; // 0..3
  /** Anchor column in [0, TOTAL_COLS) */
  col: number;
  /** Anchor row (0 = bottom, up to ROWS + 2) */
  row: number;
  color: string;
  accent: string;
  lockDelay: number;
  lockResets: number;
}

export interface QueuedPiece {
  type: PieceType;
  kind: PieceKind;
  color: string;
  accent: string;
}

export type KithAnimState =
  | 'celebrating'
  | 'walking'
  | 'hopping'
  | 'waiting-bridge'
  | 'shielded'
  | 'escaping'
  | 'escaped';

export interface GridCoord {
  col: number;
  row: number;
}

export interface FreedKith {
  id: string;
  kithId: KithId;
  /** Smooth continuous column in [0, TOTAL_COLS) */
  col: number;
  /** Smooth continuous row */
  row: number;
  /** Logical integer standing cell */
  gridCol: number;
  gridRow: number;
  facing: 1 | -1;
  state: KithAnimState;
  path: GridCoord[];
  needCell: GridCoord | null;
  speedBoostTimer: number;
  celebrateTimer: number;
  shieldFlashTimer: number;
  isShielded: boolean;
  escapeProgress: number;
  escaped: boolean;
  hopProgress: number;
  hopFrom: GridCoord | null;
  hopTo: GridCoord | null;
}

export interface EscapePortal {
  col: number;
  row: number;
}

export interface WardenState {
  enabled: boolean;
  sweepInterval: number;
  sweepTimer: number;
  warning: boolean;
  targetFace: number; // 0..3
  sweepCols: number[];
  activeBeamTimer: number;
  activeBeamCols: number[];
  phaseFreezeTimer: number;
  sweepsFired: number;
}

export interface StageDefinition {
  id: string;
  index: number;
  name: string;
  world: string;
  subtitle: string;
  accentColor: string;
  skyTint: string;
  sweepInterval: number;
  gravityInterval: number; // seconds per drop step
  portal: EscapePortal;
  cages: Array<{ col: number; row: number; kithId: KithId; hp: 1 | 2 }>;
  initialBlocks: Array<{ col: number; row: number; color: string }>;
}

export interface PrismStats {
  linesCleared: number;
  prismRings: number;
  cagesBroken: number;
  kithEscaped: number;
  shieldBlocks: number;
  phasePulses: number;
  maxCombo: number;
  piecesLocked: number;
}

export type PrismEvent =
  | { type: 'move'; col: number; row: number; faceChanged: boolean }
  | { type: 'rotate'; rot: number }
  | { type: 'rotateTower'; face: number; dir: -1 | 1 }
  | { type: 'hold'; pieceType: PieceType }
  | { type: 'hardDrop'; cells: GridCoord[]; distance: number; kind: PieceKind; color: string }
  | { type: 'lock'; cells: GridCoord[]; kind: PieceKind }
  | { type: 'faceClear'; face: number; rows: number[]; combo: number; score: number }
  | { type: 'prismRing'; row: number; bonus: number }
  | { type: 'cageHit'; col: number; row: number; kithId: KithId; remainingHp: number }
  | { type: 'cageBreak'; col: number; row: number; kithId: KithId }
  | { type: 'kithFreed'; id: string; kithId: KithId; col: number; row: number }
  | { type: 'kithElevator'; id: string; kithId: KithId; col: number; row: number }
  | { type: 'kithEscaped'; id: string; kithId: KithId; col: number; row: number; bonus: number }
  | { type: 'kithRecaged'; kithId: KithId; col: number; row: number }
  | { type: 'forcefieldArmed'; pieceType: PieceType }
  | { type: 'forcefieldPlaced'; cells: GridCoord[]; duration: number }
  | { type: 'shieldBlock'; kithId: KithId; col: number; row: number; bonus: number }
  | { type: 'phasePulse'; bonusSeconds: number; col: number; row: number }
  | { type: 'wardenWarning'; targetFace: number; sweepCols: number[] }
  | { type: 'wardenSweep'; targetFace: number; sweepCols: number[]; blockedCount: number; recagedCount: number }
  | { type: 'stageClear'; stageIndex: number; score: number; rescued: KithId[] }
  | { type: 'waveClear'; wave: number; bonus: number }
  | { type: 'gameOver'; score: number };

export interface PrismState {
  mode: GameMode;
  phase: GamePhase;
  stageIndex: number;
  wave: number;
  time: number;
  score: number;
  combo: number;
  activeFace: number; // 0..3
  grid: Cell[][]; // [row][col], row 0 = bottom, col 0..23
  activePiece: ActivePiece | null;
  heldPiece: QueuedPiece | null;
  canHold: boolean;
  queue: QueuedPiece[];
  freedKith: FreedKith[];
  escapedKith: KithId[];
  totalWaveKith: number;
  portal: EscapePortal;
  warden: WardenState;
  forcefieldCharge: number; // 0..100
  piecesSpawned: number;
  gravityTimer: number;
  gravityInterval: number;
  equippedKith: KithId | null;
  rngState: number;
  bag: PieceType[];
  nextKithEntitySeq: number;
  stats: PrismStats;
  events: PrismEvent[];
}

// ── Geometry & Wrap Helpers ─────────────────────────────────────────────────

export function wrapCol(col: number): number {
  const m = col % TOTAL_COLS;
  return m < 0 ? m + TOTAL_COLS : m;
}

export function colToFace(col: number): number {
  return Math.floor(wrapCol(col) / COLS_PER_FACE);
}

export function colToLocal(col: number): number {
  return wrapCol(col) % COLS_PER_FACE;
}

/** Shortest signed delta from `fromCol` to `toCol` on the 24-col ring in [-12, +12]. */
export function shortestWrapDelta(fromCol: number, toCol: number): number {
  const a = wrapCol(fromCol);
  const b = wrapCol(toCol);
  let d = b - a;
  if (d > TOTAL_COLS / 2) d -= TOTAL_COLS;
  if (d < -TOTAL_COLS / 2) d += TOTAL_COLS;
  return d;
}

export function wrapDist(a: number, b: number): number {
  return Math.abs(shortestWrapDelta(a, b));
}

// ── Seeded Deterministic PRNG ───────────────────────────────────────────────

function nextRand(state: PrismState): number {
  let t = (state.rngState + 0x6d2b79f5) | 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ── 7 Classic Polyominoes (Standard SRS Rotations, Y+ = Up) ─────────────────

export const PIECE_PALETTE: Record<PieceType, { color: string; accent: string }> = {
  I: { color: '#32e6ff', accent: '#b8fbff' },
  O: { color: '#ffd54a', accent: '#fff4b8' },
  T: { color: '#c46bff', accent: '#f0c8ff' },
  S: { color: '#42f29d', accent: '#c2ffdf' },
  Z: { color: '#ff5286', accent: '#ffc2d6' },
  J: { color: '#4d8aff', accent: '#bdd6ff' },
  L: { color: '#ff963c', accent: '#ffd8b0' },
};

export const FORCEFIELD_COLORS = { color: '#2ef5e8', accent: '#ffe680' };
export const RESONANCE_COLORS = { color: '#ff70c8', accent: '#ffe078' };

// Each rotation is 4 [dx, dy] offsets relative to (piece.col, piece.row), where +dy is UP.
export const PIECE_SHAPES: Record<PieceType, ReadonlyArray<ReadonlyArray<readonly [number, number]>>> = {
  I: [
    [[-1, 0], [0, 0], [1, 0], [2, 0]],
    [[1, 1], [1, 0], [1, -1], [1, -2]],
    [[-1, -1], [0, -1], [1, -1], [2, -1]],
    [[0, 1], [0, 0], [0, -1], [0, -2]],
  ],
  O: [
    [[0, 0], [1, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [0, 1], [1, 1]],
  ],
  T: [
    [[-1, 0], [0, 0], [1, 0], [0, 1]],
    [[0, 1], [0, 0], [0, -1], [1, 0]],
    [[-1, 0], [0, 0], [1, 0], [0, -1]],
    [[0, 1], [0, 0], [0, -1], [-1, 0]],
  ],
  S: [
    [[-1, 0], [0, 0], [0, 1], [1, 1]],
    [[0, 1], [0, 0], [1, 0], [1, -1]],
    [[-1, -1], [0, -1], [0, 0], [1, 0]],
    [[-1, 1], [-1, 0], [0, 0], [0, -1]],
  ],
  Z: [
    [[-1, 1], [0, 1], [0, 0], [1, 0]],
    [[1, 1], [1, 0], [0, 0], [0, -1]],
    [[-1, 0], [0, 0], [0, -1], [1, -1]],
    [[0, 1], [0, 0], [-1, 0], [-1, -1]],
  ],
  J: [
    [[-1, 1], [-1, 0], [0, 0], [1, 0]],
    [[0, 1], [1, 1], [0, 0], [0, -1]],
    [[-1, 0], [0, 0], [1, 0], [1, -1]],
    [[0, 1], [0, 0], [0, -1], [-1, -1]],
  ],
  L: [
    [[-1, 0], [0, 0], [1, 0], [1, 1]],
    [[0, 1], [0, 0], [0, -1], [1, -1]],
    [[-1, -1], [-1, 0], [0, 0], [1, 0]],
    [[-1, 1], [0, 1], [0, 0], [0, -1]],
  ],
};

const ALL_PIECE_TYPES: readonly PieceType[] = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];

const ROTATION_KICKS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, 1],
  [-2, 0],
  [2, 0],
  [0, 2],
  [-1, 1],
  [1, 1],
  [0, -1],
];

// ── 8 Hand-Crafted Campaign Stages Across Kith Worlds ───────────────────────

export const STAGES: readonly StageDefinition[] = [
  {
    id: 'crestfall-spire',
    index: 0,
    name: 'Crestfall Spire',
    world: 'Crestfall Ridge',
    subtitle: 'Shatter Reello’s prism cage and bridge the glowing gap to the Sanctuary Portal.',
    accentColor: '#f28a36',
    skyTint: '#263c73',
    sweepInterval: 20,
    gravityInterval: 0.92,
    portal: { col: 5, row: 2 },
    cages: [{ col: 1, row: 1, kithId: 'rello', hp: 1 }],
    initialBlocks: [
      { col: 0, row: 0, color: '#4d8aff' },
      { col: 1, row: 0, color: '#4d8aff' },
      { col: 2, row: 0, color: '#32e6ff' },
      { col: 4, row: 0, color: '#ff963c' },
      { col: 5, row: 0, color: '#ff963c' },
      { col: 5, row: 1, color: '#ffd54a' },
    ],
  },
  {
    id: 'mosslight-pillar',
    index: 1,
    name: 'Mosslight Pillar',
    world: 'Whispering Grove',
    subtitle: 'Free Moki and build a stepped bridge wrapping around the 3D corner onto Face 2.',
    accentColor: '#bee16f',
    skyTint: '#1f5e56',
    sweepInterval: 19,
    gravityInterval: 0.86,
    portal: { col: 8, row: 3 },
    cages: [{ col: 2, row: 1, kithId: 'moki', hp: 1 }],
    initialBlocks: [
      { col: 1, row: 0, color: '#42f29d' },
      { col: 2, row: 0, color: '#42f29d' },
      { col: 4, row: 0, color: '#32e6ff' },
      { col: 5, row: 0, color: '#32e6ff' },
      { col: 6, row: 0, color: '#42f29d' },
      { col: 6, row: 1, color: '#ffd54a' },
      { col: 7, row: 0, color: '#42f29d' },
      { col: 7, row: 1, color: '#ffd54a' },
      { col: 8, row: 0, color: '#42f29d' },
      { col: 8, row: 1, color: '#32e6ff' },
      { col: 8, row: 2, color: '#32e6ff' },
    ],
  },
  {
    id: 'tidepearl-prism',
    index: 2,
    name: 'Tidepearl Prism',
    world: 'Coral Shoals',
    subtitle: 'Rescue both Nori and Zippi across twin ocean faces before the Warden sweeps.',
    accentColor: '#9fe9da',
    skyTint: '#1d5878',
    sweepInterval: 18,
    gravityInterval: 0.82,
    portal: { col: 13, row: 3 },
    cages: [
      { col: 3, row: 1, kithId: 'nori', hp: 1 },
      { col: 9, row: 2, kithId: 'zippi', hp: 1 },
    ],
    initialBlocks: [
      { col: 2, row: 0, color: '#32e6ff' },
      { col: 3, row: 0, color: '#32e6ff' },
      { col: 4, row: 0, color: '#4d8aff' },
      { col: 8, row: 0, color: '#ffd54a' },
      { col: 9, row: 0, color: '#ffd54a' },
      { col: 9, row: 1, color: '#ff963c' },
      { col: 10, row: 0, color: '#32e6ff' },
      { col: 12, row: 0, color: '#4d8aff' },
      { col: 13, row: 0, color: '#4d8aff' },
      { col: 13, row: 1, color: '#32e6ff' },
      { col: 13, row: 2, color: '#32e6ff' },
    ],
  },
  {
    id: 'volt-circuit-core',
    index: 3,
    name: 'Volt Circuit Core',
    world: 'Dynamo Spire',
    subtitle: 'Crack Chora’s 2-HP reinforced cage and deploy an Aegis Forcefield against the Warden.',
    accentColor: '#db388f',
    skyTint: '#482878',
    sweepInterval: 16,
    gravityInterval: 0.78,
    portal: { col: 9, row: 5 },
    cages: [{ col: 3, row: 2, kithId: 'chora', hp: 2 }],
    initialBlocks: [
      { col: 1, row: 0, color: '#c46bff' },
      { col: 2, row: 0, color: '#c46bff' },
      { col: 3, row: 0, color: '#ff5286' },
      { col: 3, row: 1, color: '#ff5286' },
      { col: 4, row: 0, color: '#c46bff' },
      { col: 6, row: 0, color: '#ffd54a' },
      { col: 7, row: 0, color: '#ffd54a' },
      { col: 7, row: 1, color: '#ff963c' },
      { col: 8, row: 0, color: '#4d8aff' },
      { col: 8, row: 1, color: '#4d8aff' },
      { col: 8, row: 2, color: '#c46bff' },
      { col: 9, row: 0, color: '#4d8aff' },
      { col: 9, row: 1, color: '#4d8aff' },
      { col: 9, row: 2, color: '#c46bff' },
      { col: 9, row: 3, color: '#32e6ff' },
      { col: 9, row: 4, color: '#32e6ff' },
    ],
  },
  {
    id: 'cloudharp-tower',
    index: 4,
    name: 'Cloudharp Tower',
    world: 'Aether Canopy',
    subtitle: 'Liberate Pippa & Luma from opposite sides of the sky prism and guide them skyward.',
    accentColor: '#ffe0af',
    skyTint: '#4d3a82',
    sweepInterval: 16,
    gravityInterval: 0.74,
    portal: { col: 7, row: 6 },
    cages: [
      { col: 2, row: 2, kithId: 'pippa', hp: 1 },
      { col: 14, row: 2, kithId: 'luma', hp: 2 },
    ],
    initialBlocks: [
      { col: 1, row: 0, color: '#ff5286' },
      { col: 2, row: 0, color: '#ff5286' },
      { col: 2, row: 1, color: '#ffd54a' },
      { col: 3, row: 0, color: '#c46bff' },
      { col: 6, row: 0, color: '#32e6ff' },
      { col: 6, row: 1, color: '#32e6ff' },
      { col: 7, row: 0, color: '#c46bff' },
      { col: 7, row: 1, color: '#c46bff' },
      { col: 7, row: 2, color: '#32e6ff' },
      { col: 7, row: 3, color: '#32e6ff' },
      { col: 7, row: 4, color: '#ffd54a' },
      { col: 7, row: 5, color: '#ffd54a' },
      { col: 13, row: 0, color: '#4d8aff' },
      { col: 14, row: 0, color: '#4d8aff' },
      { col: 14, row: 1, color: '#c46bff' },
      { col: 15, row: 0, color: '#4d8aff' },
    ],
  },
  {
    id: 'emberforge-vault',
    index: 5,
    name: 'Emberforge Vault',
    world: 'Cinder Kiln',
    subtitle: 'Twin armored cages guard Bram and Tavi. Chain Phase Pulses to freeze the Warden!',
    accentColor: '#ffc36f',
    skyTint: '#692a24',
    sweepInterval: 15,
    gravityInterval: 0.70,
    portal: { col: 15, row: 5 },
    cages: [
      { col: 2, row: 2, kithId: 'bram', hp: 2 },
      { col: 20, row: 2, kithId: 'tavi', hp: 2 },
    ],
    initialBlocks: [
      { col: 1, row: 0, color: '#ff963c' },
      { col: 2, row: 0, color: '#ff963c' },
      { col: 2, row: 1, color: '#ffd54a' },
      { col: 4, row: 0, color: '#ff5286' },
      { col: 14, row: 0, color: '#ff963c' },
      { col: 14, row: 1, color: '#ff963c' },
      { col: 15, row: 0, color: '#ffd54a' },
      { col: 15, row: 1, color: '#ffd54a' },
      { col: 15, row: 2, color: '#ff963c' },
      { col: 15, row: 3, color: '#ff5286' },
      { col: 15, row: 4, color: '#ff5286' },
      { col: 19, row: 0, color: '#ff963c' },
      { col: 20, row: 0, color: '#ff963c' },
      { col: 20, row: 1, color: '#ffd54a' },
      { col: 21, row: 0, color: '#ff5286' },
    ],
  },
  {
    id: 'frostfern-keep',
    index: 6,
    name: 'Frostfern Keep',
    world: 'Glacial Crown',
    subtitle: 'Scale crystalline spires on Face 1 to extract Fenn and Moki under rapid sweeps.',
    accentColor: '#80d4f0',
    skyTint: '#1b3e5c',
    sweepInterval: 14.5,
    gravityInterval: 0.66,
    portal: { col: 3, row: 7 },
    cages: [
      { col: 8, row: 2, kithId: 'fenn', hp: 2 },
      { col: 21, row: 3, kithId: 'moki', hp: 2 },
    ],
    initialBlocks: [
      { col: 2, row: 0, color: '#32e6ff' },
      { col: 3, row: 0, color: '#32e6ff' },
      { col: 3, row: 1, color: '#4d8aff' },
      { col: 3, row: 2, color: '#4d8aff' },
      { col: 3, row: 3, color: '#32e6ff' },
      { col: 3, row: 4, color: '#32e6ff' },
      { col: 3, row: 5, color: '#c46bff' },
      { col: 3, row: 6, color: '#c46bff' },
      { col: 7, row: 0, color: '#4d8aff' },
      { col: 8, row: 0, color: '#4d8aff' },
      { col: 8, row: 1, color: '#32e6ff' },
      { col: 20, row: 0, color: '#42f29d' },
      { col: 21, row: 0, color: '#42f29d' },
      { col: 21, row: 1, color: '#32e6ff' },
      { col: 21, row: 2, color: '#32e6ff' },
    ],
  },
  {
    id: 'hollow-wardens-sanctum',
    index: 7,
    name: 'Hollow Warden’s Sanctum',
    world: 'Obsidian Apex',
    subtitle: 'Three Kith imprisoned across the spire. Master Forcefields & Prism Rings to save them all!',
    accentColor: '#ff5286',
    skyTint: '#2b1340',
    sweepInterval: 14,
    gravityInterval: 0.62,
    portal: { col: 9, row: 7 },
    cages: [
      { col: 2, row: 2, kithId: 'rello', hp: 2 },
      { col: 14, row: 2, kithId: 'chora', hp: 2 },
      { col: 21, row: 3, kithId: 'luma', hp: 2 },
    ],
    initialBlocks: [
      { col: 1, row: 0, color: '#c46bff' },
      { col: 2, row: 0, color: '#c46bff' },
      { col: 2, row: 1, color: '#ff5286' },
      { col: 8, row: 0, color: '#4d8aff' },
      { col: 9, row: 0, color: '#4d8aff' },
      { col: 9, row: 1, color: '#c46bff' },
      { col: 9, row: 2, color: '#c46bff' },
      { col: 9, row: 3, color: '#32e6ff' },
      { col: 9, row: 4, color: '#32e6ff' },
      { col: 9, row: 5, color: '#ffd54a' },
      { col: 9, row: 6, color: '#ffd54a' },
      { col: 13, row: 0, color: '#ff5286' },
      { col: 14, row: 0, color: '#ff5286' },
      { col: 14, row: 1, color: '#c46bff' },
      { col: 20, row: 0, color: '#4d8aff' },
      { col: 21, row: 0, color: '#4d8aff' },
      { col: 21, row: 1, color: '#c46bff' },
      { col: 21, row: 2, color: '#32e6ff' },
    ],
  },
];

// ── Perk Helper ─────────────────────────────────────────────────────────────

export function getActivePerk(equippedKith: KithId | null): KithPerk {
  if (equippedKith && equippedKith in KITH_PERKS) {
    return KITH_PERKS[equippedKith];
  }
  return {
    ...DEFAULT_PERK,
    kithId: 'rello',
    name: 'None',
    perkTitle: 'Standard Prism',
    description: 'Rescue Kith into your Sanctuary to equip their special perks.',
  };
}

// ── Piece Geometry & Collision ──────────────────────────────────────────────

export function getPieceCells(piece: Pick<ActivePiece, 'type' | 'rot' | 'col' | 'row'>): GridCoord[] {
  const shape = PIECE_SHAPES[piece.type][((piece.rot % 4) + 4) % 4];
  return shape.map(([dx, dy]) => ({
    col: wrapCol(piece.col + dx),
    row: piece.row + dy,
  }));
}

export function canPlacePiece(
  grid: Cell[][],
  piece: Pick<ActivePiece, 'type' | 'rot' | 'col' | 'row'>,
  _portal?: EscapePortal,
): boolean {
  const cells = getPieceCells(piece);
  for (const { col, row } of cells) {
    if (row < 0) return false;
    if (row >= ROWS + SPAWN_HEIGHT_BUFFER) return false;
    if (row < ROWS && grid[row][col] !== null) return false;
  }
  return true;
}

export function getGhostCells(state: PrismState): GridCoord[] {
  if (!state.activePiece) return [];
  const probe = { ...state.activePiece };
  while (canPlacePiece(state.grid, { ...probe, row: probe.row - 1 }, state.portal)) {
    probe.row -= 1;
  }
  return getPieceCells(probe);
}

// ── Forcefield Protection Queries ───────────────────────────────────────────

export function isCellShielded(state: PrismState, col: number, row: number): boolean {
  const perk = getActivePerk(state.equippedKith);
  const c = wrapCol(col);
  for (let r = Math.max(0, row - 2); r < ROWS; r++) {
    for (let dc = -perk.shieldRadiusCols; dc <= perk.shieldRadiusCols; dc++) {
      const checkCol = wrapCol(c + dc);
      const cell = state.grid[r][checkCol];
      if (cell && cell.kind === 'forcefield' && (cell.shieldTimer ?? 0) > 0) {
        // Protects its own columns ±shieldRadiusCols, all cells beneath it, and up to +2 above (standing on canopy)
        if (row <= r + 2) return true;
      }
    }
  }
  return false;
}

export interface ShieldEmitterInfo {
  col: number;
  row: number;
  remaining: number;
  max: number;
  radiusCols: number;
}

export function getActiveShieldEmitters(state: PrismState): ShieldEmitterInfo[] {
  const perk = getActivePerk(state.equippedKith);
  const out: ShieldEmitterInfo[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < TOTAL_COLS; c++) {
      const cell = state.grid[r][c];
      if (cell && cell.kind === 'forcefield' && (cell.shieldTimer ?? 0) > 0) {
        out.push({
          col: c,
          row: r,
          remaining: cell.shieldTimer ?? 0,
          max: cell.shieldMax ?? perk.shieldDuration,
          radiusCols: perk.shieldRadiusCols,
        });
      }
    }
  }
  return out;
}

// ── Autonomous Kith BFS Pathfinding ─────────────────────────────────────────

export function isStandableCell(grid: Cell[][], col: number, row: number, portal: EscapePortal): boolean {
  if (row < 0 || row >= ROWS) return false;
  const c = wrapCol(col);
  if (c === portal.col && row === portal.row) {
    return grid[row][c] === null;
  }
  if (grid[row][c] !== null) return false;
  if (row === 0) return true;
  return grid[row - 1][c] !== null;
}

function findDropRow(grid: Cell[][], col: number, fromRow: number, portal: EscapePortal): number | null {
  const c = wrapCol(col);
  for (let r = fromRow; r >= 0; r--) {
    if (grid[r][c] !== null) return null; // blocked before reaching support
    if (isStandableCell(grid, c, r, portal)) return r;
  }
  return null;
}

export interface KithPathResult {
  reachable: boolean;
  path: GridCoord[];
  needCell: GridCoord | null;
}

export function findKithPath(
  grid: Cell[][],
  start: GridCoord,
  portal: EscapePortal,
  opts?: { maxStepUp?: number; maxGapHop?: number },
): KithPathResult {
  const maxStepUp = Math.max(1, opts?.maxStepUp ?? 1);
  const maxGapHop = Math.max(1, opts?.maxGapHop ?? 1);
  const sCol = wrapCol(start.col);
  const sRow = Math.max(0, Math.min(ROWS - 1, Math.round(start.row)));
  const pCol = wrapCol(portal.col);
  const pRow = Math.max(0, Math.min(ROWS - 1, portal.row));

  if (sCol === pCol && sRow === pRow) {
    return { reachable: true, path: [], needCell: null };
  }

  const key = (c: number, r: number) => r * TOTAL_COLS + c;
  const visited = new Uint8Array(ROWS * TOTAL_COLS);
  const parent = new Int32Array(ROWS * TOTAL_COLS).fill(-1);
  const queue: number[] = [];

  const startKey = key(sCol, sRow);
  visited[startKey] = 1;
  queue.push(startKey);

  const enqueue = (nc: number, nr: number, fromKey: number) => {
    const c = wrapCol(nc);
    if (nr < 0 || nr >= ROWS) return;
    const k = key(c, nr);
    if (visited[k]) return;
    visited[k] = 1;
    parent[k] = fromKey;
    queue.push(k);
  };

  let head = 0;
  let reachedKey = -1;
  const portalKey = key(pCol, pRow);

  while (head < queue.length) {
    const cur = queue[head++];
    if (cur === portalKey) {
      reachedKey = cur;
      break;
    }
    const c = cur % TOTAL_COLS;
    const r = Math.floor(cur / TOTAL_COLS);

    for (const dir of [-1, 1] as const) {
      const nc = wrapCol(c + dir);

      // 1. Walk flat on same row
      if (isStandableCell(grid, nc, r, portal)) {
        enqueue(nc, r, cur);
      } else if (grid[r][nc] === null) {
        // 2. Walk off ledge & drop safely down
        const dropR = findDropRow(grid, nc, r, portal);
        if (dropR !== null) enqueue(nc, dropR, cur);
      }

      // 3. Step up 1..maxStepUp rows onto adjacent ledge
      let headClear = true;
      for (let step = 1; step <= maxStepUp; step++) {
        const upR = r + step;
        if (upR >= ROWS) break;
        if (grid[upR][c] !== null) {
          headClear = false;
          break;
        }
        if (headClear && isStandableCell(grid, nc, upR, portal)) {
          enqueue(nc, upR, cur);
        }
      }

      // 4. Hop across 1..maxGapHop wide gaps
      for (let gap = 1; gap <= maxGapHop; gap++) {
        let gapClear = true;
        for (let k = 1; k <= gap; k++) {
          const midC = wrapCol(c + dir * k);
          if (grid[r][midC] !== null) {
            gapClear = false;
            break;
          }
          if (r + 1 < ROWS && grid[r + 1][midC] !== null) {
            gapClear = false;
            break;
          }
        }
        if (!gapClear) break;
        const landC = wrapCol(c + dir * (gap + 1));
        // Same-height landing
        if (isStandableCell(grid, landC, r, portal)) {
          enqueue(landC, r, cur);
        } else if (grid[r][landC] === null) {
          const dropR = findDropRow(grid, landC, r, portal);
          if (dropR !== null) enqueue(landC, dropR, cur);
        }
        // Hop up +1 onto landing ledge (if headroom above start is clear)
        if (r + 1 < ROWS && grid[r + 1][c] === null && isStandableCell(grid, landC, r + 1, portal)) {
          enqueue(landC, r + 1, cur);
        }
      }
    }
  }

  const reconstruct = (targetKey: number): GridCoord[] => {
    const rev: GridCoord[] = [];
    let cur = targetKey;
    while (cur !== -1 && cur !== startKey) {
      rev.push({ col: cur % TOTAL_COLS, row: Math.floor(cur / TOTAL_COLS) });
      cur = parent[cur];
    }
    rev.reverse();
    return rev;
  };

  if (reachedKey !== -1) {
    return { reachable: true, path: reconstruct(reachedKey), needCell: null };
  }

  // Not reachable yet: pick closest reachable ledge toward the portal
  let bestKey = startKey;
  let bestScore = Infinity;
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i];
    const c = k % TOTAL_COLS;
    const r = Math.floor(k / TOTAL_COLS);
    const hDist = wrapDist(c, pCol);
    const vDist = Math.abs(pRow - r);
    // Slightly prioritize climbing upward when below the portal and approaching horizontally
    const score = hDist * 1.15 + vDist * 1.45 - (r < pRow ? r * 0.12 : 0);
    if (score < bestScore) {
      bestScore = score;
      bestKey = k;
    }
  }

  const bestCol = bestKey % TOTAL_COLS;
  const bestRow = Math.floor(bestKey / TOTAL_COLS);
  const needCell = suggestBridgeCell(grid, { col: bestCol, row: bestRow }, portal);

  return {
    reachable: false,
    path: reconstruct(bestKey),
    needCell,
  };
}

function suggestBridgeCell(grid: Cell[][], from: GridCoord, portal: EscapePortal): GridCoord | null {
  const delta = shortestWrapDelta(from.col, portal.col);
  const dir: 1 | -1 = delta === 0 ? 1 : delta > 0 ? 1 : -1;
  const nextCol = wrapCol(from.col + dir);
  const candidates: GridCoord[] = [];

  if (from.row < portal.row) {
    // Build a step right in front of the Kith so they can step up +1
    candidates.push({ col: nextCol, row: from.row });
    // Or drop directly on Kith (elevator!) or fill under nextCol
    if (from.row > 0) candidates.push({ col: nextCol, row: from.row - 1 });
    candidates.push({ col: from.col, row: from.row });
    candidates.push({ col: wrapCol(from.col - dir), row: from.row });
  } else {
    // Extend horizontal bridge floor across the gap toward the portal
    if (from.row > 0) {
      candidates.push({ col: nextCol, row: from.row - 1 });
      candidates.push({ col: wrapCol(from.col + dir * 2), row: from.row - 1 });
    }
    candidates.push({ col: nextCol, row: from.row });
  }

  for (const cand of candidates) {
    if (cand.row < 0 || cand.row >= ROWS) continue;
    const c = wrapCol(cand.col);
    if (c === portal.col && cand.row === portal.row) continue;
    if (grid[cand.row][c] === null) {
      return { col: c, row: cand.row };
    }
  }
  return null;
}

// ── State Creation & Spawning ───────────────────────────────────────────────

function makeEmptyGrid(): Cell[][] {
  return Array.from({ length: ROWS }, () => Array<Cell>(TOTAL_COLS).fill(null));
}

function drawFromBag(state: PrismState): PieceType {
  if (state.bag.length === 0) {
    const fresh = [...ALL_PIECE_TYPES];
    for (let i = fresh.length - 1; i > 0; i--) {
      const j = Math.floor(nextRand(state) * (i + 1));
      const tmp = fresh[i];
      fresh[i] = fresh[j];
      fresh[j] = tmp;
    }
    state.bag = fresh;
  }
  return state.bag.pop()!;
}

function makeQueuedPiece(state: PrismState): QueuedPiece {
  const type = drawFromBag(state);
  const perk = getActivePerk(state.equippedKith);
  const seq = state.piecesSpawned + state.queue.length + 1;
  let kind: PieceKind = 'crystal';
  if (seq % perk.forcefieldCadence === 0) {
    kind = 'forcefield';
  } else if (seq % perk.resonanceCadence === 0) {
    kind = 'resonance';
  }
  const palette =
    kind === 'forcefield'
      ? FORCEFIELD_COLORS
      : kind === 'resonance'
        ? RESONANCE_COLORS
        : PIECE_PALETTE[type];
  return { type, kind, color: palette.color, accent: palette.accent };
}

function ensureQueue(state: PrismState): void {
  while (state.queue.length < 4) {
    state.queue.push(makeQueuedPiece(state));
  }
}

export function spawnNextPiece(state: PrismState, fromHold?: QueuedPiece): boolean {
  ensureQueue(state);
  const next = fromHold ?? state.queue.shift()!;
  if (!fromHold) {
    state.piecesSpawned += 1;
    ensureQueue(state);
  }
  const spawnCol = wrapCol(state.activeFace * COLS_PER_FACE + 2);
  let spawnRow = ROWS - 2;
  const candidate: ActivePiece = {
    type: next.type,
    kind: next.kind,
    rot: 0,
    col: spawnCol,
    row: spawnRow,
    color: next.color,
    accent: next.accent,
    lockDelay: 0,
    lockResets: 0,
  };

  // Try spawning at top, nudging upward up to SPAWN_HEIGHT_BUFFER if stacked high
  let placed = false;
  for (let tryRow = spawnRow; tryRow <= ROWS + 1; tryRow++) {
    candidate.row = tryRow;
    if (canPlacePiece(state.grid, candidate, state.portal)) {
      placed = true;
      break;
    }
  }
  if (!placed) {
    state.activePiece = null;
    state.phase = 'game-over';
    state.events.push({ type: 'gameOver', score: state.score });
    return false;
  }
  state.activePiece = candidate;
  state.gravityTimer = 0;
  return true;
}

function pickWardenTarget(state: PrismState): { face: number; cols: number[] } {
  // Prioritize the face where an active freed Kith currently stands so Forcefields shine!
  const active = state.freedKith.filter((k) => !k.escaped && k.state !== 'escaping');
  let face = state.activeFace;
  if (active.length > 0) {
    const faceCounts = [0, 0, 0, 0];
    for (const k of active) faceCounts[colToFace(k.gridCol)] += 1;
    let bestF = colToFace(active[0].gridCol);
    for (let f = 0; f < FACES; f++) {
      if (faceCounts[f] > faceCounts[bestF]) bestF = f;
    }
    face = bestF;
  } else {
    face = (state.warden.sweepsFired + state.activeFace) % FACES;
  }
  const start = face * COLS_PER_FACE;
  const cols: number[] = [];
  for (let i = 0; i < COLS_PER_FACE; i++) cols.push(wrapCol(start + i));
  return { face, cols };
}

function generateEndlessWave(state: PrismState, wave: number): {
  portal: EscapePortal;
  cages: Array<{ col: number; row: number; kithId: KithId; hp: 1 | 2 }>;
  blocks: Array<{ col: number; row: number; color: string }>;
} {
  const portalFace = (wave + 1) % FACES;
  const portalCol = wrapCol(portalFace * COLS_PER_FACE + 2 + (wave % 2));
  const portalRow = Math.min(8, 3 + Math.floor(wave * 0.7));
  const cageCount = wave === 1 ? 1 : wave < 4 ? 2 : 3;
  const cages: Array<{ col: number; row: number; kithId: KithId; hp: 1 | 2 }> = [];
  const blocks: Array<{ col: number; row: number; color: string }> = [];

  // Supporting crystal spire beneath the portal so it's readable & climbable
  for (let r = 0; r < portalRow; r++) {
    if (state.grid[r][portalCol] === null) {
      blocks.push({ col: portalCol, row: r, color: '#4d8aff' });
    }
  }

  for (let i = 0; i < cageCount; i++) {
    const face = (portalFace + 1 + i) % FACES;
    const col = wrapCol(face * COLS_PER_FACE + 2 + ((wave + i) % 2));
    // Place cage on top of existing stack or row 1
    let row = 1;
    while (row < ROWS - 4 && state.grid[row][col] !== null) row += 1;
    if (row === 1 && state.grid[0][col] === null) {
      blocks.push({ col, row: 0, color: '#32e6ff' });
    }
    const kithId = ALL_KITH_IDS[(wave * 3 + i * 2) % ALL_KITH_IDS.length];
    const hp: 1 | 2 = wave >= 3 ? 2 : 1;
    cages.push({ col, row, kithId, hp });
  }
  return { portal: { col: portalCol, row: portalRow }, cages, blocks };
}

export function createPrismGame(opts?: {
  mode?: GameMode;
  stageIndex?: number;
  equippedKith?: KithId | null;
  seed?: number;
  startPlaying?: boolean;
}): PrismState {
  const mode: GameMode = opts?.mode ?? 'campaign';
  const stageIndex = Math.max(0, Math.min(STAGES.length - 1, opts?.stageIndex ?? 0));
  const equippedKith = opts?.equippedKith ?? null;
  const perk = getActivePerk(equippedKith);
  const stage = STAGES[stageIndex];

  const baseSweep =
    (mode === 'campaign' ? stage.sweepInterval : 17) + perk.sweepBonusSeconds;
  const baseGravity =
    (mode === 'campaign' ? stage.gravityInterval : mode === 'zen' ? 1.05 : 0.85) / perk.gravityMult;

  const state: PrismState = {
    mode,
    phase: opts?.startPlaying === false ? 'title' : 'playing',
    stageIndex,
    wave: 1,
    time: 0,
    score: 0,
    combo: 0,
    activeFace: 0,
    grid: makeEmptyGrid(),
    activePiece: null,
    heldPiece: null,
    canHold: true,
    queue: [],
    freedKith: [],
    escapedKith: [],
    totalWaveKith: 0,
    portal: { ...stage.portal },
    warden: {
      enabled: mode !== 'zen',
      sweepInterval: baseSweep,
      sweepTimer: baseSweep,
      warning: false,
      targetFace: 0,
      sweepCols: [0, 1, 2, 3, 4, 5],
      activeBeamTimer: 0,
      activeBeamCols: [],
      phaseFreezeTimer: 0,
      sweepsFired: 0,
    },
    forcefieldCharge: perk.startCharge,
    piecesSpawned: 0,
    gravityTimer: 0,
    gravityInterval: baseGravity,
    equippedKith,
    rngState: opts?.seed ?? 1337 + stageIndex * 7919,
    bag: [],
    nextKithEntitySeq: 1,
    stats: {
      linesCleared: 0,
      prismRings: 0,
      cagesBroken: 0,
      kithEscaped: 0,
      shieldBlocks: 0,
      phasePulses: 0,
      maxCombo: 0,
      piecesLocked: 0,
    },
    events: [],
  };

  if (mode === 'campaign') {
    for (const b of stage.initialBlocks) {
      const c = wrapCol(b.col);
      if (b.row >= 0 && b.row < ROWS) {
        state.grid[b.row][c] = { kind: 'block', color: b.color };
      }
    }
    for (const cg of stage.cages) {
      const c = wrapCol(cg.col);
      state.grid[cg.row][c] = {
        kind: 'cage',
        color: '#2c183d',
        cage: {
          kithId: cg.kithId,
          hp: cg.hp,
          maxHp: cg.hp,
          rescued: false,
          hitFlash: 0,
        },
      };
    }
    state.totalWaveKith = stage.cages.length;
    state.activeFace = colToFace(stage.cages[0]?.col ?? 0);
  } else {
    const waveSetup = generateEndlessWave(state, 1);
    state.portal = waveSetup.portal;
    for (const b of waveSetup.blocks) {
      state.grid[b.row][wrapCol(b.col)] = { kind: 'block', color: b.color };
    }
    for (const cg of waveSetup.cages) {
      state.grid[cg.row][wrapCol(cg.col)] = {
        kind: 'cage',
        color: '#2c183d',
        cage: {
          kithId: cg.kithId,
          hp: cg.hp,
          maxHp: cg.hp,
          rescued: false,
          hitFlash: 0,
        },
      };
    }
    state.totalWaveKith = waveSetup.cages.length;
    state.activeFace = colToFace(waveSetup.cages[0]?.col ?? 0);
  }

  const t = pickWardenTarget(state);
  state.warden.targetFace = t.face;
  state.warden.sweepCols = t.cols;

  ensureQueue(state);
  spawnNextPiece(state);
  return state;
}

// ── Player Actions ──────────────────────────────────────────────────────────

export function movePiece(state: PrismState, dx: -1 | 1): boolean {
  if (state.phase !== 'playing' || !state.activePiece) return false;
  const next = { ...state.activePiece, col: wrapCol(state.activePiece.col + dx) };
  if (!canPlacePiece(state.grid, next, state.portal)) return false;
  state.activePiece = next;
  if (next.lockResets < 10) {
    next.lockDelay = 0;
    next.lockResets += 1;
  }
  const newFace = colToFace(next.col);
  const faceChanged = newFace !== state.activeFace;
  if (faceChanged) {
    state.activeFace = newFace;
  }
  state.events.push({ type: 'move', col: next.col, row: next.row, faceChanged });
  return true;
}

export function rotatePiece(state: PrismState, dir: 1 | -1 = 1): boolean {
  if (state.phase !== 'playing' || !state.activePiece) return false;
  const p = state.activePiece;
  const nextRot = ((p.rot + dir) % 4 + 4) % 4;
  for (const [kx, ky] of ROTATION_KICKS) {
    const candidate = {
      ...p,
      rot: nextRot,
      col: wrapCol(p.col + kx),
      row: p.row + ky,
    };
    if (canPlacePiece(state.grid, candidate, state.portal)) {
      state.activePiece = candidate;
      if (candidate.lockResets < 10) {
        candidate.lockDelay = 0;
        candidate.lockResets += 1;
      }
      state.activeFace = colToFace(candidate.col);
      state.events.push({ type: 'rotate', rot: nextRot });
      return true;
    }
  }
  return false;
}

export function rotateTower(state: PrismState, dir: -1 | 1): void {
  if (state.phase !== 'playing' && state.phase !== 'paused') return;
  const nextFace = ((state.activeFace + dir) % FACES + FACES) % FACES;
  state.activeFace = nextFace;

  // Sweep the active falling piece smoothly onto the newly focused face if space allows
  if (state.phase === 'playing' && state.activePiece) {
    const p = state.activePiece;
    const local = colToLocal(p.col);
    const targetCol = wrapCol(nextFace * COLS_PER_FACE + local);
    const kicks: ReadonlyArray<readonly [number, number]> = [
      [0, 0],
      [0, 1],
      [-1, 0],
      [1, 0],
      [0, 2],
      [0, 3],
    ];
    for (const [kx, ky] of kicks) {
      const cand = { ...p, col: wrapCol(targetCol + kx), row: p.row + ky };
      if (canPlacePiece(state.grid, cand, state.portal)) {
        state.activePiece = cand;
        break;
      }
    }
  }
  state.events.push({ type: 'rotateTower', face: nextFace, dir });
}

export function holdPiece(state: PrismState): boolean {
  if (state.phase !== 'playing' || !state.activePiece || !state.canHold) return false;
  const cur = state.activePiece;
  const stored: QueuedPiece = {
    type: cur.type,
    kind: cur.kind,
    color: cur.color,
    accent: cur.accent,
  };
  const swapIn = state.heldPiece;
  state.heldPiece = stored;
  state.canHold = false;
  if (swapIn) {
    spawnNextPiece(state, swapIn);
  } else {
    spawnNextPiece(state);
  }
  state.events.push({ type: 'hold', pieceType: stored.type });
  return true;
}

export function activateForcefield(state: PrismState): boolean {
  if (state.phase !== 'playing' || !state.activePiece) return false;
  if (state.forcefieldCharge < 100) return false;
  if (state.activePiece.kind === 'forcefield') return false;
  state.forcefieldCharge = 0;
  state.activePiece.kind = 'forcefield';
  state.activePiece.color = FORCEFIELD_COLORS.color;
  state.activePiece.accent = FORCEFIELD_COLORS.accent;
  state.events.push({ type: 'forcefieldArmed', pieceType: state.activePiece.type });
  return true;
}

export function softDrop(state: PrismState): boolean {
  if (state.phase !== 'playing' || !state.activePiece) return false;
  const next = { ...state.activePiece, row: state.activePiece.row - 1 };
  if (canPlacePiece(state.grid, next, state.portal)) {
    state.activePiece = next;
    state.gravityTimer = 0;
    state.score += 1;
    return true;
  }
  lockActivePiece(state, false);
  return false;
}

export function hardDrop(state: PrismState): number {
  if (state.phase !== 'playing' || !state.activePiece) return 0;
  let dist = 0;
  while (canPlacePiece(state.grid, { ...state.activePiece, row: state.activePiece.row - 1 }, state.portal)) {
    state.activePiece.row -= 1;
    dist += 1;
  }
  const cells = getPieceCells(state.activePiece);
  const kind = state.activePiece.kind;
  const color = state.activePiece.color;
  state.score += dist * 2;
  state.events.push({ type: 'hardDrop', cells, distance: dist, kind, color });
  lockActivePiece(state, true);
  return dist;
}

// ── Locking, Clearing, Cage Cracking & Elevator Mechanic ────────────────────

function addCharge(state: PrismState, baseAmount: number): void {
  const perk = getActivePerk(state.equippedKith);
  state.forcefieldCharge = Math.min(100, state.forcefieldCharge + Math.round(baseAmount * perk.chargeGainMult));
}

function damageCageAt(state: PrismState, col: number, row: number, dmg: number, alreadyHit: Set<string>): void {
  if (row < 0 || row >= ROWS) return;
  const c = wrapCol(col);
  const k = `${c},${row}`;
  if (alreadyHit.has(k)) return;
  const cell = state.grid[row][c];
  if (!cell || cell.kind !== 'cage' || !cell.cage || cell.cage.rescued) return;

  alreadyHit.add(k);
  cell.cage.hp = Math.max(0, cell.cage.hp - dmg);
  cell.cage.hitFlash = 1.0;

  if (cell.cage.hp > 0) {
    state.events.push({
      type: 'cageHit',
      col: c,
      row,
      kithId: cell.cage.kithId,
      remainingHp: cell.cage.hp,
    });
  } else {
    const kithId = cell.cage.kithId;
    cell.cage.rescued = true;
    state.grid[row][c] = null;
    state.stats.cagesBroken += 1;
    const perk = getActivePerk(state.equippedKith);
    state.score += Math.round(350 * perk.scoreMult);
    state.events.push({ type: 'cageBreak', col: c, row, kithId });
    spawnFreedKith(state, kithId, c, row);
  }
}

function spawnFreedKith(state: PrismState, kithId: KithId, col: number, row: number): void {
  const c = wrapCol(col);
  // Drop safely onto highest standing spot if cage was suspended in mid-air
  let standRow = row;
  const dropR = findDropRow(state.grid, c, row, state.portal);
  if (dropR !== null) standRow = dropR;

  const id = `kith-${state.nextKithEntitySeq++}`;
  const entity: FreedKith = {
    id,
    kithId,
    col: c,
    row: standRow,
    gridCol: c,
    gridRow: standRow,
    facing: 1,
    state: 'celebrating',
    path: [],
    needCell: null,
    speedBoostTimer: 0,
    celebrateTimer: 0.45,
    shieldFlashTimer: 0,
    isShielded: isCellShielded(state, c, standRow),
    escapeProgress: 0,
    escaped: false,
    hopProgress: 0,
    hopFrom: null,
    hopTo: null,
  };
  state.freedKith.push(entity);
  state.events.push({ type: 'kithFreed', id, kithId, col: c, row: standRow });
  recomputeAllKithPaths(state);
}

function elevateKithOnLockedBlocks(state: PrismState): void {
  for (const kith of state.freedKith) {
    if (kith.escaped || kith.state === 'escaping') continue;
    const c = wrapCol(kith.gridCol);
    let r = kith.gridRow;
    let elevated = false;
    while (r < ROWS && state.grid[r][c] !== null) {
      r += 1;
      elevated = true;
    }
    if (elevated) {
      const clampedR = Math.min(ROWS - 1, r);
      kith.hopFrom = { col: c, row: kith.gridRow };
      kith.hopTo = { col: c, row: clampedR };
      kith.hopProgress = 0.01;
      kith.gridRow = clampedR;
      kith.row = clampedR;
      kith.col = c;
      kith.state = 'hopping';
      state.events.push({ type: 'kithElevator', id: kith.id, kithId: kith.kithId, col: c, row: clampedR });
    }
  }
}

export function lockActivePiece(state: PrismState, wasHardDrop: boolean): void {
  const piece = state.activePiece;
  if (!piece) return;
  const perk = getActivePerk(state.equippedKith);
  const cells = getPieceCells(piece);

  // Check top-out & lock cells (Sanctuary Portal cell stays eternally open)
  let toppedOut = false;
  for (const { col, row } of cells) {
    if (row >= ROWS) {
      toppedOut = true;
      continue;
    }
    if (col === state.portal.col && row === state.portal.row) {
      // Ethereal Sanctuary Portal vaporizes any overlapping cell so it can never be sealed shut
      state.score += 50;
      continue;
    }
    if (piece.kind === 'forcefield') {
      state.grid[row][col] = {
        kind: 'forcefield',
        color: FORCEFIELD_COLORS.color,
        accent: FORCEFIELD_COLORS.accent,
        pieceType: piece.type,
        shieldTimer: perk.shieldDuration,
        shieldMax: perk.shieldDuration,
        lockedAt: state.time,
      };
    } else if (piece.kind === 'resonance') {
      state.grid[row][col] = {
        kind: 'resonance',
        color: RESONANCE_COLORS.color,
        accent: RESONANCE_COLORS.accent,
        pieceType: piece.type,
        lockedAt: state.time,
      };
    } else {
      state.grid[row][col] = {
        kind: 'block',
        color: piece.color,
        accent: piece.accent,
        pieceType: piece.type,
        lockedAt: state.time,
      };
    }
  }

  state.stats.piecesLocked += 1;
  state.events.push({ type: 'lock', cells, kind: piece.kind });
  if (piece.kind === 'forcefield') {
    state.events.push({ type: 'forcefieldPlaced', cells, duration: perk.shieldDuration });
  }
  addCharge(state, 10);

  // Resonance block hard drop (or Bram perk hard drop) cracks adjacent/underneath cages!
  if (wasHardDrop && (piece.kind === 'resonance' || perk.hardDropQuake)) {
    const hitSet = new Set<string>();
    for (const { col, row } of cells) {
      damageCageAt(state, col, row - 1, 1, hitSet);
      damageCageAt(state, wrapCol(col - 1), row, 1, hitSet);
      damageCageAt(state, wrapCol(col + 1), row, 1, hitSet);
    }
  }

  // Elevator mechanic: lift any freed Kith cleanly onto landed blocks!
  elevateKithOnLockedBlocks(state);

  // Check Full Prism Rings & Face Row Clears
  const clearedAny = resolveClears(state);
  if (!clearedAny) {
    state.combo = 0;
  }

  // Keep the Escape Portal cell guaranteed open after any column collapse
  if (state.grid[state.portal.row]?.[state.portal.col] !== null) {
    state.grid[state.portal.row][state.portal.col] = null;
  }

  // Re-evaluate Kith elevation, gravity, paths & shield status after board update
  elevateKithOnLockedBlocks(state);
  settleKithGravity(state);
  recomputeAllKithPaths(state);

  state.activePiece = null;
  state.canHold = true;

  if (toppedOut) {
    state.phase = 'game-over';
    state.events.push({ type: 'gameOver', score: state.score });
    return;
  }

  if (state.phase === 'playing') {
    spawnNextPiece(state);
  }
}

function isFaceRowFull(grid: Cell[][], face: number, row: number): boolean {
  const start = face * COLS_PER_FACE;
  let nonCageCount = 0;
  for (let i = 0; i < COLS_PER_FACE; i++) {
    const cell = grid[row][start + i];
    if (!cell) return false;
    if (cell.kind !== 'cage') nonCageCount += 1;
  }
  return nonCageCount > 0;
}

function collapseFaceColumn(grid: Cell[][], col: number, clearedRow: number): void {
  // If clearedRow still holds an intact cage, leave cells below it alone and don't overwrite the cage
  if (grid[clearedRow][col] !== null) return;
  for (let r = clearedRow; r < ROWS - 1; r++) {
    const above = grid[r + 1][col];
    // Keep intact cages anchored at their row so their pedestal doesn't break unexpectedly,
    // unless the cell right beneath them cleared and they drop smoothly as a block.
    grid[r][col] = above;
    grid[r + 1][col] = null;
  }
  grid[ROWS - 1][col] = null;
}

function resolveClears(state: PrismState): boolean {
  const perk = getActivePerk(state.equippedKith);
  const fullRings: number[] = [];
  const faceClearsByFace: number[][] = [[], [], [], []];

  // Detect Full Prism Rings (all 24 cols filled in a row)
  for (let r = 0; r < ROWS; r++) {
    let allFacesFull = true;
    for (let f = 0; f < FACES; f++) {
      if (!isFaceRowFull(state.grid, f, r)) {
        allFacesFull = false;
        break;
      }
    }
    if (allFacesFull) {
      fullRings.push(r);
    } else {
      for (let f = 0; f < FACES; f++) {
        if (isFaceRowFull(state.grid, f, r)) {
          faceClearsByFace[f].push(r);
        }
      }
    }
  }

  const totalFaceClears = faceClearsByFace.reduce((acc, rows) => acc + rows.length, 0);
  if (fullRings.length === 0 && totalFaceClears === 0) {
    return false;
  }

  state.combo += 1;
  if (state.combo > state.stats.maxCombo) state.stats.maxCombo = state.combo;

  const hitSet = new Set<string>();
  let phasePulseTriggered = false;
  let pulseCoord: GridCoord = { col: state.activeFace * COLS_PER_FACE + 2, row: 1 };

  // Process all clears strictly from top row (ROWS-1) down to 0 so collapsing never shifts lower row indices!
  const fullRingSet = new Set(fullRings);
  const faceClearSets = faceClearsByFace.map((rows) => new Set(rows));

  for (let r = ROWS - 1; r >= 0; r--) {
    if (fullRingSet.has(r)) {
      for (let c = 0; c < TOTAL_COLS; c++) {
        const cell = state.grid[r][c];
        if (cell?.kind === 'forcefield' && (cell.shieldTimer ?? 0) > 0) {
          phasePulseTriggered = true;
          pulseCoord = { col: c, row: r };
        }
        if (cell?.kind === 'cage') {
          damageCageAt(state, c, r, 2, hitSet);
        } else {
          state.grid[r][c] = null;
        }
        damageCageAt(state, c, r - 1, 2, hitSet);
        damageCageAt(state, c, r + 1, 2, hitSet);
      }
      for (let c = 0; c < TOTAL_COLS; c++) {
        collapseFaceColumn(state.grid, c, r);
      }
      const bonus = Math.round(2000 * perk.scoreMult * (1 + (state.combo - 1) * 0.25));
      state.score += bonus;
      state.forcefieldCharge = 100;
      state.stats.prismRings += 1;
      state.stats.linesCleared += 4;
      state.events.push({ type: 'prismRing', row: r, bonus });
      continue;
    }

    for (let f = 0; f < FACES; f++) {
      if (!faceClearSets[f].has(r)) continue;
      const startCol = f * COLS_PER_FACE;
      for (let k = 0; k < COLS_PER_FACE; k++) {
        const c = startCol + k;
        const cell = state.grid[r][c];
        if (cell?.kind === 'forcefield' && (cell.shieldTimer ?? 0) > 0) {
          phasePulseTriggered = true;
          pulseCoord = { col: c, row: r };
        }
        if (cell?.kind === 'cage') {
          damageCageAt(state, c, r, 1, hitSet);
        } else {
          state.grid[r][c] = null;
        }
        damageCageAt(state, c, r - 1, 1, hitSet);
        damageCageAt(state, c, r + 1, 1, hitSet);
        if (k === 0) damageCageAt(state, wrapCol(c - 1), r, 1, hitSet);
        if (k === COLS_PER_FACE - 1) damageCageAt(state, wrapCol(c + 1), r, 1, hitSet);
      }
      for (let k = 0; k < COLS_PER_FACE; k++) {
        collapseFaceColumn(state.grid, startCol + k, r);
      }
    }
  }

  for (let f = 0; f < FACES; f++) {
    const rows = faceClearsByFace[f];
    if (rows.length === 0) continue;
    const baseLineScore = rows.length === 1 ? 250 : rows.length === 2 ? 600 : rows.length === 3 ? 1100 : 1800;
    const score = Math.round(baseLineScore * perk.scoreMult * (1 + (state.combo - 1) * 0.3));
    state.score += score;
    state.stats.linesCleared += rows.length;
    addCharge(state, 35 * rows.length);
    state.events.push({ type: 'faceClear', face: f, rows, combo: state.combo, score });
  }

  // 3. Phase Pulse when a cleared row contained an active Forcefield cell!
  if (phasePulseTriggered) {
    const bonusSec = perk.phasePulseBonus;
    state.warden.sweepTimer += bonusSec;
    state.warden.phaseFreezeTimer = Math.max(state.warden.phaseFreezeTimer, bonusSec);
    if (state.warden.sweepTimer > 4.0) {
      state.warden.warning = false;
    }
    for (const kith of state.freedKith) {
      if (!kith.escaped) {
        kith.speedBoostTimer = Math.max(kith.speedBoostTimer, 5.5);
      }
    }
    state.score += Math.round(400 * perk.scoreMult);
    state.stats.phasePulses += 1;
    state.events.push({
      type: 'phasePulse',
      bonusSeconds: bonusSec,
      col: pulseCoord.col,
      row: pulseCoord.row,
    });
  }

  return true;
}

// ── Kith Autonomous Movement & Escaping ─────────────────────────────────────

function settleKithGravity(state: PrismState): void {
  for (const kith of state.freedKith) {
    if (kith.escaped || kith.state === 'escaping') continue;
    if (!isStandableCell(state.grid, kith.gridCol, kith.gridRow, state.portal)) {
      const dropR = findDropRow(state.grid, kith.gridCol, kith.gridRow, state.portal);
      if (dropR !== null) {
        kith.gridRow = dropR;
        kith.row = dropR;
      }
    }
  }
}

export function recomputeAllKithPaths(state: PrismState): void {
  const perk = getActivePerk(state.equippedKith);
  for (const kith of state.freedKith) {
    if (kith.escaped || kith.state === 'escaping') continue;
    kith.isShielded = isCellShielded(state, kith.gridCol, kith.gridRow);
    const res = findKithPath(
      state.grid,
      { col: kith.gridCol, row: kith.gridRow },
      state.portal,
      { maxStepUp: perk.maxStepUp, maxGapHop: perk.maxGapHop },
    );
    kith.path = res.path;
    kith.needCell = res.reachable ? null : res.needCell;
    if (kith.celebrateTimer <= 0 && kith.hopProgress <= 0) {
      kith.state = kith.path.length > 0 ? 'walking' : res.reachable ? 'escaping' : 'waiting-bridge';
    }
  }
}

function updateFreedKith(state: PrismState, dt: number): void {
  const perk = getActivePerk(state.equippedKith);

  for (const kith of state.freedKith) {
    if (kith.escaped) continue;

    if (kith.speedBoostTimer > 0) kith.speedBoostTimer = Math.max(0, kith.speedBoostTimer - dt);
    if (kith.shieldFlashTimer > 0) kith.shieldFlashTimer = Math.max(0, kith.shieldFlashTimer - dt);
    kith.isShielded = isCellShielded(state, kith.gridCol, kith.gridRow);

    if (kith.state === 'escaping') {
      kith.escapeProgress = Math.min(1, kith.escapeProgress + dt * 1.45);
      if (kith.escapeProgress >= 1) {
        kith.escaped = true;
        kith.state = 'escaped';
        state.escapedKith.push(kith.kithId);
        state.stats.kithEscaped += 1;
        const bonus = Math.round(1200 * perk.scoreMult);
        state.score += bonus;
        state.events.push({
          type: 'kithEscaped',
          id: kith.id,
          kithId: kith.kithId,
          col: state.portal.col,
          row: state.portal.row,
          bonus,
        });
        checkWaveOrStageCompletion(state);
      }
      continue;
    }

    if (kith.celebrateTimer > 0) {
      kith.celebrateTimer = Math.max(0, kith.celebrateTimer - dt);
      kith.state = 'celebrating';
      if (kith.celebrateTimer === 0) {
        recomputeAllKithPaths(state);
      }
      continue;
    }

    // Check immediate arrival at Escape Portal
    if (kith.gridCol === state.portal.col && kith.gridRow === state.portal.row) {
      kith.state = 'escaping';
      kith.escapeProgress = 0;
      kith.needCell = null;
      kith.path = [];
      continue;
    }

    const boost = kith.speedBoostTimer > 0 ? 1.6 : 1.0;
    const speed = 1.48 * perk.speedMult * boost; // cells / sec

    // Active hop/step interpolation
    if (kith.hopTo && kith.hopFrom) {
      const dist = Math.max(1, wrapDist(kith.hopFrom.col, kith.hopTo.col) + Math.abs(kith.hopTo.row - kith.hopFrom.row) * 0.65);
      kith.hopProgress += (dt * speed) / dist;
      if (kith.hopProgress >= 1) {
        kith.gridCol = wrapCol(kith.hopTo.col);
        kith.gridRow = kith.hopTo.row;
        kith.col = kith.gridCol;
        kith.row = kith.gridRow;
        kith.hopProgress = 0;
        kith.hopFrom = null;
        kith.hopTo = null;
        // Shift completed waypoint
        if (kith.path.length > 0 && kith.path[0].col === kith.gridCol && kith.path[0].row === kith.gridRow) {
          kith.path.shift();
        }
        if (kith.gridCol === state.portal.col && kith.gridRow === state.portal.row) {
          kith.state = 'escaping';
          kith.escapeProgress = 0;
          kith.needCell = null;
        } else if (kith.path.length === 0) {
          recomputeAllKithPaths(state);
        }
      } else {
        const t = kith.hopProgress;
        const delta = shortestWrapDelta(kith.hopFrom.col, kith.hopTo.col);
        kith.col = wrapCol(kith.hopFrom.col + delta * t);
        const baseRow = kith.hopFrom.row + (kith.hopTo.row - kith.hopFrom.row) * t;
        const arc = Math.sin(t * Math.PI) * 0.45;
        kith.row = baseRow + arc;
      }
      continue;
    }

    // Begin next waypoint if path available
    if (kith.path.length > 0) {
      const nextWp = kith.path[0];
      const delta = shortestWrapDelta(kith.gridCol, nextWp.col);
      kith.facing = delta >= 0 ? 1 : -1;
      const isJump = Math.abs(delta) > 1 || nextWp.row !== kith.gridRow;
      kith.hopFrom = { col: kith.gridCol, row: kith.gridRow };
      kith.hopTo = { col: nextWp.col, row: nextWp.row };
      kith.hopProgress = 0.001;
      kith.state = isJump ? 'hopping' : 'walking';
    } else {
      kith.state = kith.shieldFlashTimer > 0 ? 'shielded' : 'waiting-bridge';
    }
  }
}

function countRemainingCages(state: PrismState): number {
  let count = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < TOTAL_COLS; c++) {
      const cell = state.grid[r][c];
      if (cell && cell.kind === 'cage' && cell.cage && !cell.cage.rescued) count += 1;
    }
  }
  return count;
}

function checkWaveOrStageCompletion(state: PrismState): void {
  const remainingCages = countRemainingCages(state);
  const remainingFreed = state.freedKith.filter((k) => !k.escaped).length;
  if (remainingCages > 0 || remainingFreed > 0) return;

  if (state.mode === 'campaign') {
    state.phase = 'stage-clear';
    state.events.push({
      type: 'stageClear',
      stageIndex: state.stageIndex,
      score: state.score,
      rescued: [...state.escapedKith],
    });
  } else {
    // Endless / Zen: advance to next wave seamlessly!
    state.wave += 1;
    const bonus = state.wave * 800;
    state.score += bonus;
    state.events.push({ type: 'waveClear', wave: state.wave, bonus });

    const perk = getActivePerk(state.equippedKith);
    const waveSetup = generateEndlessWave(state, state.wave);
    state.portal = waveSetup.portal;
    for (const b of waveSetup.blocks) {
      if (state.grid[b.row][wrapCol(b.col)] === null) {
        state.grid[b.row][wrapCol(b.col)] = { kind: 'block', color: b.color };
      }
    }
    for (const cg of waveSetup.cages) {
      state.grid[cg.row][wrapCol(cg.col)] = {
        kind: 'cage',
        color: '#2c183d',
        cage: {
          kithId: cg.kithId,
          hp: cg.hp,
          maxHp: cg.hp,
          rescued: false,
          hitFlash: 0,
        },
      };
    }
    state.totalWaveKith += waveSetup.cages.length;
    state.gravityInterval = Math.max(0.32, (0.85 - state.wave * 0.04) / perk.gravityMult);
    if (state.warden.enabled) {
      state.warden.sweepInterval = Math.max(11, 17 - state.wave * 0.45) + perk.sweepBonusSeconds;
    }
  }
}

// ── Hollow Warden Corruption Sweeps ─────────────────────────────────────────

export function fireWardenSweep(state: PrismState): { blockedCount: number; recagedCount: number } {
  const w = state.warden;
  const cols = [...w.sweepCols];
  const colSet = new Set(cols);
  let blockedCount = 0;
  let recagedCount = 0;
  const perk = getActivePerk(state.equippedKith);

  const survivors: FreedKith[] = [];

  for (const kith of state.freedKith) {
    if (kith.escaped || kith.state === 'escaping') {
      survivors.push(kith);
      continue;
    }
    const c = wrapCol(kith.gridCol);
    if (!colSet.has(c)) {
      survivors.push(kith);
      continue;
    }

    if (isCellShielded(state, c, kith.gridRow)) {
      blockedCount += 1;
      state.stats.shieldBlocks += 1;
      const bonus = Math.round(500 * perk.scoreMult);
      state.score += bonus;
      kith.shieldFlashTimer = 1.6;
      kith.speedBoostTimer = Math.max(kith.speedBoostTimer, 2.0);
      kith.state = 'shielded';
      state.events.push({
        type: 'shieldBlock',
        kithId: kith.kithId,
        col: c,
        row: kith.gridRow,
        bonus,
      });
      survivors.push(kith);
    } else {
      // Unprotected Kith gets stunned & re-caged at their spot (hp = 1)!
      recagedCount += 1;
      let cageRow = kith.gridRow;
      while (cageRow < ROWS - 1 && state.grid[cageRow][c] !== null) cageRow += 1;
      if (state.grid[cageRow][c] === null) {
        state.grid[cageRow][c] = {
          kind: 'cage',
          color: '#2c183d',
          cage: {
            kithId: kith.kithId,
            hp: 1,
            maxHp: 1,
            rescued: false,
            hitFlash: 1.0,
          },
        };
      }
      state.events.push({
        type: 'kithRecaged',
        kithId: kith.kithId,
        col: c,
        row: cageRow,
      });
    }
  }

  state.freedKith = survivors;
  w.sweepsFired += 1;
  w.activeBeamTimer = 1.25;
  w.activeBeamCols = cols;
  w.warning = false;
  w.sweepTimer = w.sweepInterval;

  state.events.push({
    type: 'wardenSweep',
    targetFace: w.targetFace,
    sweepCols: cols,
    blockedCount,
    recagedCount,
  });

  // Choose next target face
  const nextTarget = pickWardenTarget(state);
  w.targetFace = nextTarget.face;
  w.sweepCols = nextTarget.cols;

  return { blockedCount, recagedCount };
}

// ── Main Fixed-Timestep Simulation Step ─────────────────────────────────────

export function drainEvents(state: PrismState): PrismEvent[] {
  if (state.events.length === 0) return [];
  const out = state.events;
  state.events = [];
  return out;
}

export function stepPrism(state: PrismState, dtRaw: number): void {
  if (state.phase !== 'playing') return;
  const dt = Math.max(0, Math.min(0.1, dtRaw));
  state.time += dt;

  // 1. Decay forcefield timers & cage hit flashes
  let shieldExpired = false;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < TOTAL_COLS; c++) {
      const cell = state.grid[r][c];
      if (!cell) continue;
      if (cell.kind === 'forcefield' && (cell.shieldTimer ?? 0) > 0) {
        cell.shieldTimer = Math.max(0, (cell.shieldTimer ?? 0) - dt);
        if (cell.shieldTimer === 0) shieldExpired = true;
      }
      if (cell.cage && cell.cage.hitFlash > 0) {
        cell.cage.hitFlash = Math.max(0, cell.cage.hitFlash - dt * 2.5);
      }
    }
  }
  if (shieldExpired) {
    for (const kith of state.freedKith) {
      kith.isShielded = isCellShielded(state, kith.gridCol, kith.gridRow);
    }
  }

  // 2. Gravity & Lock Delay for active piece
  if (state.activePiece) {
    const onGround = !canPlacePiece(
      state.grid,
      { ...state.activePiece, row: state.activePiece.row - 1 },
      state.portal,
    );
    if (onGround) {
      state.activePiece.lockDelay += dt;
      if (state.activePiece.lockDelay >= 0.55) {
        lockActivePiece(state, false);
      }
    } else {
      state.activePiece.lockDelay = 0;
      state.gravityTimer += dt;
      if (state.gravityTimer >= state.gravityInterval) {
        state.gravityTimer -= state.gravityInterval;
        state.activePiece.row -= 1;
      }
    }
  }

  // 3. Autonomous Freed Kith movement & escaping
  updateFreedKith(state, dt);

  // 4. Hollow Warden Sweep countdown
  const w = state.warden;
  if (w.activeBeamTimer > 0) {
    w.activeBeamTimer = Math.max(0, w.activeBeamTimer - dt);
  }
  if (w.enabled && state.phase === 'playing') {
    if (w.phaseFreezeTimer > 0) {
      w.phaseFreezeTimer = Math.max(0, w.phaseFreezeTimer - dt);
    } else {
      w.sweepTimer -= dt;
      if (!w.warning && w.sweepTimer <= 4.0) {
        const target = pickWardenTarget(state);
        w.targetFace = target.face;
        w.sweepCols = target.cols;
        w.warning = true;
        state.events.push({
          type: 'wardenWarning',
          targetFace: w.targetFace,
          sweepCols: [...w.sweepCols],
        });
      }
      if (w.sweepTimer <= 0) {
        fireWardenSweep(state);
      }
    }
  }
}
