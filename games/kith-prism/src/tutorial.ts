// games/kith-prism/src/tutorial.ts
//
// 6-Step Beginner-Friendly Hands-On Interactive Walkthrough on the live 3D Prism Tower.
// Assumes ZERO prior Tetris experience!
// Teaches:
//   1. Move, Spin & Snap-Drop a falling block (absolute basics)
//   2. Fill all 6 columns across a row to clear it & shatter a Kith's energy cage
//   3. Spin the 4-sided 3D Prism Tower (Q / E) to see around the corners
//   4. Build a crystal bridge across a chasm so freed Reello can cross
//   5. Time an Aegis Forcefield (F) to block the Hollow Warden's crimson sweep
//   6. Wrap a block across a 3D corner to connect Reello straight into the Sanctuary Portal!

import {
  FORCEFIELD_COLORS,
  PIECE_PALETTE,
  createPrismGame,
  fireWardenSweep,
  isCellShielded,
  recomputeAllKithPaths,
  type ActivePiece,
  type GridCoord,
  type PieceKind,
  type PieceType,
  type PrismEvent,
  type PrismState,
} from '../../../playkit/physics/kithPrism';

const TUTORIAL_DONE_KEY = 'plajah.kithPrism.tutorialDone.v1';

export type TutorialStepId = 'basics' | 'shatter' | 'rotate' | 'bridge' | 'forcefield' | 'escape';

export interface TutorialStepView {
  index: number; // 0..5
  total: number;
  id: TutorialStepId;
  badge: string;
  title: string;
  body: string;
  keys: string;
  targetCells: GridCoord[];
  pulseSelector: string | null;
}

export function hasCompletedTutorial(): boolean {
  try {
    return localStorage.getItem(TUTORIAL_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTutorialCompleted(): void {
  try {
    localStorage.setItem(TUTORIAL_DONE_KEY, '1');
  } catch {
    /* ignore private mode */
  }
}

function makePiece(
  type: PieceType,
  col: number,
  row: number,
  kind: PieceKind = 'crystal',
  rot = 0,
): ActivePiece {
  const pal = kind === 'forcefield' ? FORCEFIELD_COLORS : PIECE_PALETTE[type];
  return {
    type,
    rot,
    col,
    row,
    kind,
    color: pal.color,
    accent: pal.accent,
    lockDelay: 0,
    lockResets: 0,
  };
}

function makeBaseState(activeFace: number, wardenEnabled = false): PrismState {
  const s = createPrismGame({
    mode: 'campaign',
    stageIndex: 0,
    equippedKith: null,
    seed: 20260,
    startPlaying: true,
  });
  for (let r = 0; r < s.grid.length; r++) {
    for (let c = 0; c < s.grid[r].length; c++) {
      s.grid[r][c] = null;
    }
  }
  s.freedKith = [];
  s.escapedKith = [];
  s.totalWaveKith = 1;
  s.activeFace = activeFace;
  s.score = 0;
  s.combo = 0;
  s.gravityInterval = 9999; // Freeze passive gravity while learning so there is zero rush
  s.gravityTimer = 0;
  s.warden.enabled = wardenEnabled;
  s.warden.warning = false;
  s.warden.sweepTimer = 20;
  s.warden.phaseFreezeTimer = 0;
  s.portal = { col: 13, row: 2 };
  s.heldPiece = null;
  s.queue = [
    { type: 'O', kind: 'crystal', ...PIECE_PALETTE.O },
    { type: 'T', kind: 'forcefield', ...FORCEFIELD_COLORS },
    { type: 'I', kind: 'crystal', ...PIECE_PALETTE.I },
  ];
  s.events = [];
  return s;
}

function putBlocks(state: PrismState, coords: Array<[number, number, string]>): void {
  for (const [col, row, color] of coords) {
    state.grid[row][col] = { kind: 'block', color };
  }
}

function putCage(state: PrismState, col: number, row: number): void {
  state.grid[row][col] = {
    kind: 'cage',
    color: '#2c183d',
    cage: {
      kithId: 'rello',
      hp: 1,
      maxHp: 1,
      rescued: false,
      hitFlash: 0,
    },
  };
}

function putFreedReello(state: PrismState, col: number, row: number): void {
  state.freedKith = [
    {
      id: 'tut-rello',
      kithId: 'rello',
      col,
      row,
      gridCol: col,
      gridRow: row,
      facing: 1,
      state: 'waiting-bridge',
      path: [],
      needCell: null,
      speedBoostTimer: 0,
      celebrateTimer: 0,
      shieldFlashTimer: 0,
      isShielded: false,
      escapeProgress: 0,
      escaped: false,
      hopProgress: 0,
      hopFrom: null,
      hopTo: null,
    },
  ];
  recomputeAllKithPaths(state);
}

const STEP_ORDER: readonly TutorialStepId[] = [
  'basics',
  'shatter',
  'rotate',
  'bridge',
  'forcefield',
  'escape',
];

export class PrismTutorial {
  active = false;
  stepIndex = 0;
  private stepLocked = false;
  private advanceTimer = 0;
  private resetTimer = 0;
  private sweepPendingTimer = -1;
  private shieldBlocked = false;
  private hasSpunPiece = false;

  readonly totalSteps = STEP_ORDER.length;

  start(): PrismState {
    this.active = true;
    this.stepIndex = 0;
    return this.buildCurrentStep();
  }

  stop(): void {
    this.active = false;
    this.stepLocked = false;
    this.advanceTimer = 0;
    this.resetTimer = 0;
    this.sweepPendingTimer = -1;
    this.shieldBlocked = false;
    this.hasSpunPiece = false;
  }

  restartCurrentStep(): PrismState {
    return this.buildCurrentStep();
  }

  private buildCurrentStep(): PrismState {
    this.stepLocked = false;
    this.advanceTimer = 0;
    this.resetTimer = 0;
    this.sweepPendingTimer = -1;
    this.shieldBlocked = false;
    this.hasSpunPiece = false;

    const id = this.stepId;

    // Step 1: Absolute Falling-Block Basics — Move, Spin, & Snap-Drop!
    if (id === 'basics') {
      const s = makeBaseState(0, false);
      // Simple floor on Face 1 with a crisp 3-wide T-slot in the center (cols 1, 2, 3)
      putBlocks(s, [
        [0, 0, '#4d8aff'],
        [4, 0, '#ff963c'],
        [5, 0, '#ffd54a'],
      ]);
      // Start with T-piece at rot = 3 so a single press of ↑ rotates it cleanly upright (rot = 0)!
      s.activePiece = makePiece('T', 1, 8, 'crystal', 3);
      return s;
    }

    // Step 2: Fill all 6 columns of a row to clear it & shatter a Kith's energy cage!
    if (id === 'shatter') {
      const s = makeBaseState(0, false);
      putBlocks(s, [
        [0, 0, '#4d8aff'],
        [1, 0, '#32e6ff'],
        [2, 0, '#42f29d'],
        [3, 0, '#c46bff'],
        // Portal visible later around the corner
        [13, 0, '#ff963c'],
        [13, 1, '#ffd54a'],
      ]);
      putCage(s, 2, 1); // Reello caged right above the row you're about to complete!
      s.activePiece = makePiece('O', 1, 9, 'crystal', 0);
      return s;
    }

    // Step 3: Spin the 3D Prism Tower to explore all 4 faces!
    if (id === 'rotate') {
      const s = makeBaseState(0, false);
      putBlocks(s, [
        [0, 0, '#4d8aff'], [1, 0, '#32e6ff'], [2, 0, '#42f29d'], [4, 0, '#ff963c'],
        // 3-tall crystal pillar at col 5 frames the corner & keeps Reello waiting on Face 2
        [5, 0, '#ffd54a'], [5, 1, '#ff963c'], [5, 2, '#c46bff'],
        // Face 2 layout waiting around the corner!
        [6, 0, '#4d8aff'], [7, 0, '#32e6ff'],
        [10, 0, '#c46bff'], [10, 1, '#ff963c'],
        [13, 0, '#ff963c'], [13, 1, '#ffd54a'],
      ]);
      putFreedReello(s, 7, 1);
      s.activePiece = makePiece('O', 2, 8, 'crystal', 0);
      return s;
    }

    // Step 4: Build a Bridge Across a Chasm for Freed Reello!
    if (id === 'bridge') {
      const s = makeBaseState(1, false);
      putBlocks(s, [
        // Pillar at col 5 keeps Reello facing right at the chasm with a crisp "BRIDGE HERE" beacon!
        [5, 0, '#ffd54a'], [5, 1, '#ff963c'], [5, 2, '#c46bff'],
        [6, 0, '#4d8aff'], [7, 0, '#32e6ff'],
        // 2-wide chasm at cols 8-9!
        [10, 0, '#c46bff'], [10, 1, '#ff963c'],
        [13, 0, '#ff963c'], [13, 1, '#ffd54a'],
      ]);
      putFreedReello(s, 7, 1);
      s.activePiece = makePiece('O', 6, 9, 'crystal', 0);
      return s;
    }

    // Step 5: Timing Matters! Arm Aegis Forcefield (F) & Block Hollow Warden Sweep!
    if (id === 'forcefield') {
      const s = makeBaseState(1, true);
      putBlocks(s, [
        [5, 0, '#ffd54a'], [5, 1, '#ff963c'], [5, 2, '#c46bff'],
        [6, 0, '#4d8aff'], [7, 0, '#32e6ff'],
        [8, 0, '#ffd54a'], [9, 0, '#ffd54a'], [8, 1, '#42f29d'], [9, 1, '#42f29d'],
        [10, 0, '#c46bff'], [10, 1, '#ff963c'],
        [13, 0, '#ff963c'], [13, 1, '#ffd54a'],
      ]);
      putFreedReello(s, 9, 2);
      s.forcefieldCharge = 100;
      s.warden.enabled = true;
      s.warden.targetFace = 1;
      s.warden.sweepCols = [6, 7, 8, 9, 10, 11];
      s.warden.warning = true;
      s.warden.sweepTimer = 4.2;
      s.activePiece = makePiece('T', 9, 9, 'crystal', 0);
      return s;
    }

    // Step 6: Wrap Across the 3D Corner & Guide Reello into the Sanctuary Portal!
    const s = makeBaseState(1, true);
    putBlocks(s, [
      [5, 0, '#ffd54a'], [5, 1, '#ff963c'], [5, 2, '#c46bff'],
      // Leave col 6 open so dropping into col 11-12 builds a clean 3D corner bridge without clearing Row 0
      [7, 0, '#32e6ff'],
      [8, 0, '#ffd54a'], [9, 0, '#ffd54a'], [8, 1, '#42f29d'], [9, 1, '#42f29d'],
      [10, 0, '#c46bff'], [10, 1, '#ff963c'],
      // Corner gap at cols 11 (Face 2) & 12 (Face 3), Portal waiting at col 13 row 2!
      [13, 0, '#ff963c'], [13, 1, '#ffd54a'],
    ]);
    s.grid[2][8] = {
      kind: 'forcefield',
      color: FORCEFIELD_COLORS.color,
      accent: FORCEFIELD_COLORS.accent,
      shieldTimer: 16,
      shieldMax: 16,
    };
    s.warden.phaseFreezeTimer = 99;
    s.warden.sweepTimer = 25;
    s.warden.warning = false;
    putFreedReello(s, 10, 2);
    s.activePiece = makePiece('O', 9, 9, 'crystal', 0);
    return s;
  }

  get stepId(): TutorialStepId {
    return STEP_ORDER[Math.max(0, Math.min(STEP_ORDER.length - 1, this.stepIndex))];
  }

  getView(state: PrismState): TutorialStepView {
    const id = this.stepId;

    if (id === 'basics') {
      const flat = state.activePiece?.rot === 0;
      if (!this.hasSpunPiece && !flat) {
        return {
          index: 0,
          total: this.totalSteps,
          id,
          badge: 'Step 1 of 6 · Block Basics',
          title: 'Spin & Place a Falling Block',
          body: 'Never played a block-stacking game? Super easy! The glowing outline underneath shows where your block will land. First, press ↑ (Up Arrow) to spin the purple T-block upright so its flat edge faces down!',
          keys: '↑ Spin Shape · ← → Slide',
          targetCells: [
            { col: 1, row: 0 },
            { col: 2, row: 0 },
            { col: 3, row: 0 },
            { col: 2, row: 1 },
          ],
          pulseSelector: null,
        };
      }
      return {
        index: 0,
        total: this.totalSteps,
        id,
        badge: 'Step 1 of 6 · Block Basics',
        title: 'Slide & Snap-Drop Into the Gold Slot!',
        body: 'Great spin! Now use ← and → to line the block up over the glowing gold outline in the middle, then tap Space (Hard Drop) to snap it straight down!',
        keys: '← → Line Up · Space Hard Drop',
        targetCells: [
          { col: 1, row: 0 },
          { col: 2, row: 0 },
          { col: 3, row: 0 },
          { col: 2, row: 1 },
        ],
        pulseSelector: null,
      };
    }

    if (id === 'shatter') {
      return {
        index: 1,
        total: this.totalSteps,
        id,
        badge: 'Step 2 of 6 · Clearing Rows & Freeing Kith',
        title: 'Fill a Full Row to Shatter Reello’s Cage!',
        body: 'See Reello trapped inside that dark cage? Whenever you fill ALL 6 columns across a row, that row bursts away in crystal energy — and shatters cages touching it! Slide right (→) into the gold gap and hit Space!',
        keys: '→ Slide Right · Space Hard Drop',
        targetCells: [
          { col: 4, row: 0 },
          { col: 5, row: 0 },
          { col: 4, row: 1 },
          { col: 5, row: 1 },
        ],
        pulseSelector: null,
      };
    }

    if (id === 'rotate') {
      return {
        index: 2,
        total: this.totalSteps,
        id,
        badge: 'Step 3 of 6 · 3D Rotating Tower',
        title: 'Spin the 4-Sided 3D Tower',
        body: 'Here’s the 3D twist: this crystal tower has 4 connected sides wrapping all the way around! Press E (or click E ▶ on the left) to spin to Face 2 and follow Reello.',
        keys: 'E / Q Spin 3D Tower',
        targetCells: [],
        pulseSelector: '#btnRotR',
      };
    }

    if (id === 'bridge') {
      return {
        index: 3,
        total: this.totalSteps,
        id,
        badge: 'Step 4 of 6 · Path Building',
        title: 'Build a Block Bridge for Reello!',
        body: 'Unlike normal block games, your blocks aren’t just for clearing — freed Kith walk and climb on top of them! Reello is stopped at a gap showing a cyan beacon. Drop the yellow block into the gold gap so Reello can cross!',
        keys: '← → Aim · Space Hard Drop',
        targetCells: [
          { col: 8, row: 0 },
          { col: 9, row: 0 },
          { col: 8, row: 1 },
          { col: 9, row: 1 },
        ],
        pulseSelector: null,
      };
    }

    if (id === 'forcefield') {
      const armed = state.activePiece?.kind === 'forcefield';
      if (!armed && !this.shieldBlocked && this.sweepPendingTimer < 0) {
        return {
          index: 4,
          total: this.totalSteps,
          id,
          badge: 'Step 5 of 6 · Shield Timing',
          title: 'Danger! Arm Your Aegis Forcefield (F)',
          body: 'Watch the red warning curtain — the Hollow Warden is about to fire a Corruption Sweep! If it hits an unprotected Kith, they get re-caged. Press F (or click ⬡ ACTIVATE AEGIS!) to turn your piece into a cyan Forcefield!',
          keys: 'F Activate Aegis Shield',
          targetCells: [],
          pulseSelector: '#btnShield',
        };
      }
      return {
        index: 4,
        total: this.totalSteps,
        id,
        badge: 'Step 5 of 6 · Shield Timing',
        title: 'Drop the Forcefield Right Over Reello!',
        body: 'Aegis Armed! Press Space right now to drop the Forcefield over Reello — it projects a glowing 3D Hexagonal Shield Dome that blocks the Warden’s sweep and buys precious escape time!',
        keys: 'Space Deploy 3D Hex Shield',
        targetCells: [
          { col: 8, row: 2 },
          { col: 9, row: 2 },
          { col: 10, row: 2 },
          { col: 9, row: 3 },
        ],
        pulseSelector: null,
      };
    }

    return {
      index: 5,
      total: this.totalSteps,
      id,
      badge: 'Step 6 of 6 · 3D Corner Escape',
      title: 'Wrap the Corner Into the Sanctuary Portal!',
      body: 'Final move! Slide right (→) right past the edge of Face 2 to wrap around the 3D corner onto Face 3, then press Space into the gold target. Watch Reello dash into the golden Escape Portal and join your Sanctuary!',
      keys: '→ Wrap 3D Corner · Space Drop',
      targetCells: [
        { col: 11, row: 0 },
        { col: 12, row: 0 },
        { col: 11, row: 1 },
        { col: 12, row: 1 },
      ],
      pulseSelector: null,
    };
  }

  update(
    state: PrismState,
    events: PrismEvent[],
    dt: number,
    onMessage: (text: string, tone: 'cyan' | 'gold' | 'aegis' | 'crimson') => void,
  ): { nextState?: PrismState; completed?: boolean; extraEvents?: PrismEvent[] } {
    if (!this.active) return {};

    state.gravityInterval = 9999;
    state.gravityTimer = 0;

    if (this.stepId === 'basics' && events.some((e) => e.type === 'rotate')) {
      this.hasSpunPiece = true;
    }

    // Hold Warden timer in warning suspense during Step 5 until player locks the Forcefield, then fire dramatically!
    if (this.stepId === 'forcefield' && !this.stepLocked) {
      if (this.sweepPendingTimer >= 0) {
        this.sweepPendingTimer -= dt;
        state.warden.sweepTimer = Math.max(0.1, this.sweepPendingTimer);
        if (this.sweepPendingTimer <= 0) {
          this.sweepPendingTimer = -1;
          fireWardenSweep(state);
          const extra = state.events.splice(0, state.events.length);
          this.shieldBlocked = true;
          this.stepLocked = true;
          this.advanceTimer = 1.5;
          onMessage('⬡ PERFECT TIMING! Forcefield blocked the sweep!', 'aegis');
          return { extraEvents: extra };
        }
      } else {
        state.warden.warning = true;
        state.warden.sweepTimer = 4.2;
      }
    }

    if (this.advanceTimer > 0) {
      this.advanceTimer -= dt;
      if (this.advanceTimer <= 0) {
        this.stepIndex += 1;
        if (this.stepIndex >= this.totalSteps) {
          markTutorialCompleted();
          this.stop();
          return { completed: true };
        }
        return { nextState: this.buildCurrentStep() };
      }
      return {};
    }

    if (this.resetTimer > 0) {
      this.resetTimer -= dt;
      if (this.resetTimer <= 0) {
        return { nextState: this.buildCurrentStep() };
      }
      return {};
    }

    const id = this.stepId;

    // ── Step 1: Block Basics (Move, Spin & Drop!) ──
    if (id === 'basics' && !this.stepLocked) {
      const locked = events.some((e) => e.type === 'lock');
      if (locked) {
        // Any clean placement covering the bottom slot (or even clearing the full row!) succeeds!
        const filledSlot =
          state.grid[0][1] !== null && state.grid[0][2] !== null && state.grid[0][3] !== null;
        const clearedRow = events.some((e) => e.type === 'faceClear');
        if (filledSlot || clearedRow) {
          this.stepLocked = true;
          this.advanceTimer = 1.05;
          onMessage('✦ NAILED IT! You placed your first crystal block!', 'cyan');
        } else {
          this.resetTimer = 0.8;
          onMessage('Nice try! Spin with ↑ so it sits flat, then drop in the gold slot.', 'cyan');
        }
      }
      return {};
    }

    // ── Step 2: Fill Row to Shatter Cage ──
    if (id === 'shatter' && !this.stepLocked) {
      const broke = events.some((e) => e.type === 'cageBreak');
      if (broke || state.freedKith.length > 0) {
        this.stepLocked = true;
        this.advanceTimer = 1.3;
        onMessage('✦ ROW CLEARED & CAGE SHATTERED! Reello is free!', 'gold');
        return {};
      }
      const locked = events.some((e) => e.type === 'lock');
      if (locked) {
        this.resetTimer = 0.75;
        onMessage('Almost! Slide right (→) into the gold gap and hit Space.', 'cyan');
      }
      return {};
    }

    // ── Step 3: Rotate 3D Tower ──
    if (id === 'rotate' && !this.stepLocked) {
      if (state.activeFace === 1) {
        this.stepLocked = true;
        this.advanceTimer = 0.9;
        onMessage('✦ AWESOME! Now you’re looking at Face 2!', 'cyan');
      }
      return {};
    }

    // ── Step 4: Build Bridge ──
    if (id === 'bridge' && !this.stepLocked) {
      const reello = state.freedKith[0];
      if (reello && reello.gridCol >= 8 && state.grid[0][8] !== null && state.grid[0][9] !== null) {
        this.stepLocked = true;
        this.advanceTimer = 1.25;
        onMessage('✦ BRIDGE BUILT! Reello crossed right over your blocks!', 'gold');
        return {};
      }
      const locked = events.some((e) => e.type === 'lock');
      if (locked) {
        const bridged = state.grid[0][8] !== null && state.grid[0][9] !== null;
        if (!bridged) {
          this.resetTimer = 0.8;
          onMessage('Drop right into the glowing gold gap — resetting step!', 'cyan');
        }
      }
      return {};
    }

    // ── Step 5: Aegis Forcefield Timing ──
    if (id === 'forcefield' && !this.stepLocked) {
      const locked = events.some((e) => e.type === 'lock');
      if (locked) {
        const reello = state.freedKith[0];
        const shielded = reello && isCellShielded(state, reello.gridCol, reello.gridRow);
        if (shielded) {
          this.sweepPendingTimer = 0.55;
          onMessage('⬡ HEX DOME UP! Brace for the Warden Sweep…', 'aegis');
        } else {
          this.resetTimer = 0.85;
          onMessage('Press F first to arm the cyan shield, then drop over Reello!', 'crimson');
        }
      }
      return {};
    }

    // ── Step 6: 3D Corner Bridge & Escape ──
    if (id === 'escape' && !this.stepLocked) {
      const escaped = events.some((e) => e.type === 'kithEscaped') || state.escapedKith.length > 0;
      if (escaped) {
        this.stepLocked = true;
        this.advanceTimer = 1.25;
        onMessage('★ REELLO ESCAPED TO YOUR SANCTUARY!', 'gold');
        return {};
      }
      const locked = events.some((e) => e.type === 'lock');
      if (locked) {
        const bridgedCorner =
          state.grid[0][11] !== null &&
          state.grid[1][11] !== null &&
          state.grid[0][12] !== null &&
          state.grid[1][12] !== null;
        if (!bridgedCorner) {
          this.resetTimer = 0.85;
          onMessage('Slide right past the corner into the gold target! Resetting step.', 'cyan');
        }
      }
      return {};
    }

    return {};
  }
}
