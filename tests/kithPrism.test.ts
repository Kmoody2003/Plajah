import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_KITH_IDS,
  COLS_PER_FACE,
  FACES,
  FORCEFIELD_COLORS,
  KITH_PERKS,
  RESONANCE_COLORS,
  ROWS,
  STAGES,
  TOTAL_COLS,
  activateForcefield,
  colToFace,
  createPrismGame,
  drainEvents,
  findKithPath,
  fireWardenSweep,
  getGhostCells,
  getPieceCells,
  hardDrop,
  holdPiece,
  isCellShielded,
  movePiece,
  recomputeAllKithPaths,
  rotatePiece,
  rotateTower,
  stepPrism,
  wrapCol,
} from '../playkit/physics/kithPrism';

describe('Kith Prism — 4-Face 3D Wrap-Around Puzzle Engine', () => {
  it('wraps piece movement seamlessly around all 4 faces (mod 24) and auto-rotates activeFace', () => {
    const s = createPrismGame({ mode: 'campaign', stageIndex: 0, seed: 42 });
    assert.ok(s.activePiece);
    s.activePiece.type = 'O';
    s.activePiece.rot = 0;
    s.activePiece.col = 5;
    s.activePiece.row = 10;
    s.activeFace = 0;

    // Moving right from col 5 wraps onto Face 1 (col 6) and updates activeFace
    const movedRight = movePiece(s, 1);
    assert.equal(movedRight, true);
    assert.equal(s.activePiece.col, 6);
    assert.equal(s.activeFace, 1);

    // Moving left past col 0 wraps seamlessly to col 23 (Face 3)
    s.activePiece.col = 0;
    s.activeFace = 0;
    const movedLeft = movePiece(s, -1);
    assert.equal(movedLeft, true);
    assert.equal(s.activePiece.col, TOTAL_COLS - 1);
    assert.equal(colToFace(s.activePiece.col), 3);
    assert.equal(s.activeFace, 3);

    // Rotating the tower spins activeFace mod 4 and sweeps the piece onto the focused face
    rotateTower(s, 1);
    assert.equal(s.activeFace, 0);
    assert.equal(colToFace(s.activePiece.col), 0);

    // Rotation & Hold piece
    s.activePiece.type = 'T';
    s.activePiece.rot = 0;
    assert.equal(rotatePiece(s, 1), true);
    assert.equal(s.activePiece.rot, 1);
    assert.equal(holdPiece(s), true);
    assert.equal(s.heldPiece?.type, 'T');
    assert.equal(holdPiece(s), false); // can only hold once per piece lock
  });

  it('clears a single 6-col Face Row and damages/shatters cages in or adjacent to the row', () => {
    const s = createPrismGame({ mode: 'campaign', stageIndex: 0, seed: 101 });
    // Clear existing grid to construct a precise Face 0 row-clear test
    for (let r = 0; r < ROWS; r++) s.grid[r].fill(null);

    // Fill Face 0 cols 0..3 and place a 1-HP cage at col 1, row 1 (adjacent above!) and col 0, row 0
    s.grid[0][0] = { kind: 'block', color: '#32e6ff' };
    s.grid[0][1] = { kind: 'block', color: '#32e6ff' };
    s.grid[0][2] = { kind: 'block', color: '#32e6ff' };
    s.grid[0][3] = { kind: 'block', color: '#32e6ff' };
    s.grid[1][1] = {
      kind: 'cage',
      color: '#2c183d',
      cage: { kithId: 'rello', hp: 1, maxHp: 1, rescued: false, hitFlash: 0 },
    };

    // Drop an O-piece into cols 4..5 at row 0 to complete Face 0 row 0 (6/6 cols)
    assert.ok(s.activePiece);
    s.activePiece.type = 'O';
    s.activePiece.rot = 0;
    s.activePiece.col = 4;
    s.activePiece.row = 8;
    drainEvents(s);

    const ghost = getGhostCells(s);
    assert.ok(ghost.some((g) => g.col === 4 && g.row === 0));
    hardDrop(s);

    const events = drainEvents(s);
    assert.ok(events.some((e) => e.type === 'faceClear' && e.face === 0));
    assert.ok(events.some((e) => e.type === 'cageBreak' && e.kithId === 'rello'));
    assert.ok(events.some((e) => e.type === 'kithFreed' && e.kithId === 'rello'));
    assert.equal(s.freedKith.length, 1);
    assert.equal(s.freedKith[0].kithId, 'rello');
    assert.equal(s.grid[0][0], null); // Face 0 row 0 cleared
  });

  it('triggers a massive Full 24-Col Prism Ring clear and shatters even 2-HP cages', () => {
    const s = createPrismGame({ mode: 'campaign', stageIndex: 0, seed: 202 });
    for (let r = 0; r < ROWS; r++) s.grid[r].fill(null);

    // Fill 22 of 24 columns in row 0, including a 2-HP cage at col 10
    for (let c = 0; c < TOTAL_COLS; c++) {
      if (c === 4 || c === 5) continue;
      if (c === 10) {
        s.grid[0][c] = {
          kind: 'cage',
          color: '#2c183d',
          cage: { kithId: 'chora', hp: 2, maxHp: 2, rescued: false, hitFlash: 0 },
        };
      } else {
        s.grid[0][c] = { kind: 'block', color: '#4d8aff' };
      }
    }

    assert.ok(s.activePiece);
    s.activePiece.type = 'O';
    s.activePiece.rot = 0;
    s.activePiece.col = 4;
    s.activePiece.row = 8;
    drainEvents(s);

    hardDrop(s);
    const events = drainEvents(s);
    assert.ok(events.some((e) => e.type === 'prismRing' && e.row === 0 && e.bonus >= 2000));
    assert.ok(events.some((e) => e.type === 'cageBreak' && e.kithId === 'chora'));
    assert.equal(s.forcefieldCharge, 100);
    assert.equal(s.stats.prismRings, 1);
  });

  it('cracks cages when hard-dropping a Resonance block directly onto a cage', () => {
    const s = createPrismGame({ mode: 'campaign', stageIndex: 0, seed: 303 });
    for (let r = 0; r < ROWS; r++) s.grid[r].fill(null);

    s.grid[0][2] = {
      kind: 'cage',
      color: '#2c183d',
      cage: { kithId: 'moki', hp: 2, maxHp: 2, rescued: false, hitFlash: 0 },
    };

    assert.ok(s.activePiece);
    s.activePiece.type = 'O';
    s.activePiece.kind = 'resonance';
    s.activePiece.color = RESONANCE_COLORS.color;
    s.activePiece.accent = RESONANCE_COLORS.accent;
    s.activePiece.rot = 0;
    s.activePiece.col = 2;
    s.activePiece.row = 9;
    drainEvents(s);

    hardDrop(s);
    const events = drainEvents(s);
    assert.ok(events.some((e) => e.type === 'cageHit' && e.kithId === 'moki' && e.remainingHp === 1));
    assert.equal(s.grid[0][2]?.cage?.hp, 1);
  });

  it('runs autonomous Kith BFS pathfinding across stairs, 1-cell gaps, 3D corners, perks, and Escape Portal', () => {
    const grid = Array.from({ length: ROWS }, () => Array(TOTAL_COLS).fill(null));
    // Build a 3D wrap-around bridge from col 22 (Face 3) -> corner 23 -> 0 (Face 0) with a 1-cell gap at col 1,
    // climbing a 1-row step up onto col 3 (row 1) -> Escape Portal at (col 4, row 2)!
    grid[0][22] = { kind: 'block', color: '#32e6ff' };
    grid[0][23] = { kind: 'block', color: '#32e6ff' };
    grid[0][0] = { kind: 'block', color: '#32e6ff' };
    // col 1 is a 1-cell gap!
    grid[0][2] = { kind: 'block', color: '#32e6ff' };
    grid[0][3] = { kind: 'block', color: '#32e6ff' };
    grid[1][3] = { kind: 'block', color: '#ffd54a' }; // step up to stand at (3, 2)

    const portal = { col: 4, row: 2 };
    const res = findKithPath(grid, { col: 22, row: 1 }, portal, { maxStepUp: 1, maxGapHop: 1 });
    assert.equal(res.reachable, true);
    assert.ok(res.path.length > 0);
    assert.deepEqual(res.path[res.path.length - 1], portal);
    assert.equal(res.needCell, null);

    // Now test Moki's 2-step wall climb perk vs standard 1-step limit
    const tallGrid = Array.from({ length: ROWS }, () => Array(TOTAL_COLS).fill(null));
    tallGrid[0][1] = { kind: 'block', color: '#42f29d' };
    tallGrid[1][1] = { kind: 'block', color: '#42f29d' }; // 2-tall cliff from floor row 0 -> standing row 2
    const tallPortal = { col: 1, row: 2 };

    const normalRes = findKithPath(tallGrid, { col: 0, row: 0 }, tallPortal, { maxStepUp: 1, maxGapHop: 1 });
    assert.equal(normalRes.reachable, false);
    assert.ok(normalRes.needCell !== null);

    const mokiRes = findKithPath(tallGrid, { col: 0, row: 0 }, tallPortal, {
      maxStepUp: KITH_PERKS.moki.maxStepUp,
      maxGapHop: 1,
    });
    assert.equal(mokiRes.reachable, true);

    // Test Nori's 2-cell gap hop perk
    const gapGrid = Array.from({ length: ROWS }, () => Array(TOTAL_COLS).fill(null));
    for (let r = 0; r < 3; r++) {
      gapGrid[r][0] = { kind: 'block', color: '#32e6ff' };
      gapGrid[r][3] = { kind: 'block', color: '#32e6ff' }; // 2-cell gap at cols 1 & 2
    }
    const gapPortal = { col: 3, row: 3 };
    const noHop = findKithPath(gapGrid, { col: 0, row: 3 }, gapPortal, { maxStepUp: 1, maxGapHop: 1 });
    assert.equal(noHop.reachable, false);
    const noriHop = findKithPath(gapGrid, { col: 0, row: 3 }, gapPortal, {
      maxStepUp: 1,
      maxGapHop: KITH_PERKS.nori.maxGapHop,
    });
    assert.equal(noriHop.reachable, true);
  });

  it('elevates freed Kith safely on top of landed blocks and walks them into the Escape Portal to clear stage', () => {
    const s = createPrismGame({ mode: 'campaign', stageIndex: 0, seed: 404 });
    for (let r = 0; r < ROWS; r++) s.grid[r].fill(null);

    s.portal = { col: 4, row: 2 };
    s.grid[0][3] = { kind: 'block', color: '#32e6ff' };
    s.grid[1][3] = { kind: 'block', color: '#32e6ff' };
    s.freedKith = [
      {
        id: 'kith-test-1',
        kithId: 'rello',
        col: 2,
        row: 0,
        gridCol: 2,
        gridRow: 0,
        facing: 1,
        state: 'waiting-bridge',
        path: [],
        needCell: { col: 2, row: 0 },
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
    s.totalWaveKith = 1;
    recomputeAllKithPaths(s);

    // Drop an O-piece directly onto col 1..2 (over the Kith at col 2, row 0)!
    // Elevator mechanic should lift Reello to row 2 cleanly — now level with col 3 & Portal at (4, 2)!
    assert.ok(s.activePiece);
    s.activePiece.type = 'O';
    s.activePiece.rot = 0;
    s.activePiece.col = 1;
    s.activePiece.row = 9;
    drainEvents(s);
    hardDrop(s);

    const dropEvs = drainEvents(s);
    assert.ok(dropEvs.some((e) => e.type === 'kithElevator' && e.col === 2 && e.row === 2));
    assert.equal(s.freedKith[0].gridRow, 2);

    // Step simulation until Reello walks into the Escape Portal and clears the stage!
    let escaped = false;
    let cleared = false;
    for (let i = 0; i < 160; i++) {
      stepPrism(s, 0.05);
      for (const e of drainEvents(s)) {
        if (e.type === 'kithEscaped' && e.kithId === 'rello') escaped = true;
        if (e.type === 'stageClear') cleared = true;
      }
      if (cleared) break;
    }
    assert.equal(escaped, true);
    assert.equal(cleared, true);
    assert.equal(s.phase, 'stage-clear');
  });

  it('protects freed Kith with Forcefield shields against Warden Sweeps and triggers Phase Pulse on Forcefield clear', () => {
    const s = createPrismGame({ mode: 'campaign', stageIndex: 0, equippedKith: 'tavi', seed: 505 });
    for (let r = 0; r < ROWS; r++) s.grid[r].fill(null);

    // Arm Aegis Forcefield via charge override
    s.forcefieldCharge = 100;
    assert.ok(s.activePiece);
    s.activePiece.kind = 'crystal';
    assert.equal(activateForcefield(s), true);
    assert.equal(s.activePiece.kind, 'forcefield');
    assert.equal(s.forcefieldCharge, 0);

    // Place a Forcefield Emitter at (col 2, row 2) with Tavi's 14s shield
    s.grid[2][2] = {
      kind: 'forcefield',
      color: FORCEFIELD_COLORS.color,
      accent: FORCEFIELD_COLORS.accent,
      shieldTimer: 14,
      shieldMax: 14,
    };

    // Protected Kith at col 3, row 0 (within ±2 cols beneath emitter!) vs Unprotected Kith at col 5, row 0
    s.freedKith = [
      {
        id: 'k-safe',
        kithId: 'zippi',
        col: 3,
        row: 0,
        gridCol: 3,
        gridRow: 0,
        facing: 1,
        state: 'waiting-bridge',
        path: [],
        needCell: null,
        speedBoostTimer: 0,
        celebrateTimer: 0,
        shieldFlashTimer: 0,
        isShielded: true,
        escapeProgress: 0,
        escaped: false,
        hopProgress: 0,
        hopFrom: null,
        hopTo: null,
      },
      {
        id: 'k-exposed',
        kithId: 'nori',
        col: 5,
        row: 0,
        gridCol: 5,
        gridRow: 0,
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

    assert.equal(isCellShielded(s, 3, 0), true);
    assert.equal(isCellShielded(s, 5, 0), false);

    s.warden.targetFace = 0;
    s.warden.sweepCols = [0, 1, 2, 3, 4, 5];
    drainEvents(s);

    const sweepRes = fireWardenSweep(s);
    const sweepEvents = drainEvents(s);
    assert.equal(sweepRes.blockedCount, 1);
    assert.equal(sweepRes.recagedCount, 1);
    assert.ok(sweepEvents.some((e) => e.type === 'shieldBlock' && e.kithId === 'zippi' && e.bonus === 500));
    assert.ok(sweepEvents.some((e) => e.type === 'kithRecaged' && e.kithId === 'nori'));
    assert.equal(s.grid[0][5]?.kind, 'cage');
    assert.equal(s.grid[0][5]?.cage?.hp, 1);
    assert.equal(s.freedKith.length, 1);
    assert.equal(s.freedKith[0].kithId, 'zippi');

    // Now test PHASE PULSE: clear a Face 0 row containing an active Forcefield cell!
    for (let r = 0; r < ROWS; r++) s.grid[r].fill(null);
    s.grid[0][0] = { kind: 'block', color: '#32e6ff' };
    s.grid[0][1] = {
      kind: 'forcefield',
      color: FORCEFIELD_COLORS.color,
      accent: FORCEFIELD_COLORS.accent,
      shieldTimer: 10,
      shieldMax: 14,
    };
    s.grid[0][2] = { kind: 'block', color: '#32e6ff' };
    s.grid[0][3] = { kind: 'block', color: '#32e6ff' };

    const timerBefore = s.warden.sweepTimer;
    s.activePiece.type = 'O';
    s.activePiece.rot = 0;
    s.activePiece.col = 4;
    s.activePiece.row = 8;
    drainEvents(s);

    hardDrop(s);
    const pulseEvents = drainEvents(s);
    assert.ok(pulseEvents.some((e) => e.type === 'phasePulse' && e.bonusSeconds === 5));
    assert.equal(s.warden.sweepTimer, timerBefore + 5);
    assert.ok(s.warden.phaseFreezeTimer >= 5);
    assert.ok(s.freedKith[0].speedBoostTimer >= 5);
  });

  it('loads all 8 campaign stages validly covering all 10 canonical Kith, plus Endless & Zen modes', () => {
    assert.equal(STAGES.length, 8);
    const seenKith = new Set<string>();

    for (const st of STAGES) {
      const s = createPrismGame({ mode: 'campaign', stageIndex: st.index, seed: 700 + st.index });
      assert.equal(s.phase, 'playing');
      assert.ok(s.activePiece !== null);
      assert.ok(st.cages.length >= 1 && st.cages.length <= 3, `Stage ${st.name} cage count`);
      assert.equal(s.grid[st.portal.row][wrapCol(st.portal.col)], null, `Stage ${st.name} portal cell must be empty`);

      for (const cg of st.cages) {
        seenKith.add(cg.kithId);
        const cell = s.grid[cg.row][wrapCol(cg.col)];
        assert.equal(cell?.kind, 'cage');
        assert.equal(cell?.cage?.kithId, cg.kithId);
        assert.ok(cg.col !== st.portal.col || cg.row !== st.portal.row, 'Cage cannot overlap portal');
      }

      // Ensure no face row starts pre-filled 6/6
      for (let f = 0; f < FACES; f++) {
        for (let r = 0; r < ROWS; r++) {
          let filled = 0;
          for (let k = 0; k < COLS_PER_FACE; k++) {
            if (s.grid[r][f * COLS_PER_FACE + k] !== null) filled++;
          }
          assert.ok(filled < COLS_PER_FACE, `Stage ${st.name} face ${f} row ${r} must not start full`);
        }
      }
    }

    // All 10 canonical Kith appear across the 8 campaign stages
    for (const id of ALL_KITH_IDS) {
      assert.ok(seenKith.has(id), `Expected canonical Kith ${id} to appear in campaign`);
      assert.ok(KITH_PERKS[id], `Expected perk for ${id}`);
    }

    // Endless & Zen modes
    const endless = createPrismGame({ mode: 'endless', seed: 901 });
    assert.equal(endless.warden.enabled, true);
    assert.ok(endless.totalWaveKith >= 1);

    const zen = createPrismGame({ mode: 'zen', seed: 902 });
    assert.equal(zen.warden.enabled, false);
    assert.ok(zen.totalWaveKith >= 1);
  });
});
