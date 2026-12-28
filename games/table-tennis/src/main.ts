// Blue Lantern Club — 3D Table Tennis
// True 3D Magnus spin physics, ITTF 11-point + deuce rules, 4 club regulars, 2P local, 3 challenges & Locker.

import * as THREE from 'three';
import '../../../playkit/tabletop/parlorKit/hud.css';
import {
  createParlorVenue,
  loadProgress,
  ParlorAudio,
  ParlorHud,
  recordChallengeStars,
  recordResult,
  regularById,
  totalStars,
  totalWins,
  type ChallengeSpec,
  type LockerItem,
  type MatchSelection,
} from '../../../playkit/tabletop/parlorKit';
import {
  canPaddleHitBall,
  createTableTennisState,
  stepTableTennis,
  strikeBall,
  TT_SPEC,
  type AiProfile,
  type ShotStyle,
  type TableTennisState,
} from '../../../playkit/physics/tableTennis';
import {
  buildTableTennisView,
  type PaddleFinishId,
  type TableFinishId,
} from './table3d';

const GAME_KEY = 'table-tennis';

const CHALLENGES: ChallengeSpec[] = [
  {
    id: 'rally15',
    title: 'Rally Streak 15',
    goal: 'Sustain a 15-hit continuous rally against Otis (8 / 12 / 15 hits).',
    tip: 'Keep your strokes smooth and centered — steady drives beat wild smashes.',
  },
  {
    id: 'spin_ace',
    title: 'Spin Ace',
    goal: 'Score 5 points with Topspin Loops or Backspin Chops against Carmen (3 / 4 / 5 pts).',
    tip: 'Hold Left Click (Space) for gold Topspin dip or Right Click (Shift) for cyan Backspin chop!',
  },
  {
    id: 'corner_sniper',
    title: 'Corner Target Sniper',
    goal: 'Strike 10 glowing corner targets in 14 balls (4 / 7 / 10 hits).',
    tip: 'Angle your paddle left or right as you swing to paint the deep corners.',
  },
];

const LOCKER_ITEMS: LockerItem[] = [
  {
    id: 'royal_blue',
    kind: 'table',
    name: 'ITTF Royal Blue',
    about: 'Anti-glare tournament navy bed.',
    swatchColor: '#123e7a',
    swatchAccent: '#f5f5f0',
    unlockedBy: () => true,
  },
  {
    id: 'tournament_emerald',
    kind: 'table',
    name: 'Tournament Emerald',
    about: 'Vintage Blue Lantern green surface.',
    swatchColor: '#0f4c3a',
    swatchAccent: '#f4f4ee',
    needText: 'Win 1 match or earn 2 ★',
    unlockedBy: (p) => totalWins(p) >= 1 || totalStars(p) >= 2,
  },
  {
    id: 'midnight_obsidian',
    kind: 'table',
    name: 'Midnight Obsidian',
    about: 'Matte obsidian bed with champagne gold lines.',
    swatchColor: '#171b24',
    swatchAccent: '#e8c468',
    needText: 'Beat Carmen or earn 6 ★',
    unlockedBy: (p) => (p.wins.carmen ?? 0) >= 1 || totalStars(p) >= 6,
  },
  {
    id: 'classic_walnut',
    kind: 'paddle',
    name: '5-Ply Club Walnut',
    about: 'Classic crimson & jet ITTF pimpled rubber.',
    swatchColor: '#c42228',
    swatchAccent: '#6f4022',
    unlockedBy: () => true,
  },
  {
    id: 'rosewood_pro',
    kind: 'paddle',
    name: 'Rosewood Carbon',
    about: 'Deep ruby rubber with gold laminated edge.',
    swatchColor: '#9c1626',
    swatchAccent: '#d8a84a',
    needText: 'Beat Otis or earn 3 ★',
    unlockedBy: (p) => (p.wins.otis ?? 0) >= 1 || totalStars(p) >= 3,
  },
  {
    id: 'blue_lantern_gold',
    kind: 'paddle',
    name: 'Blue Lantern Gold',
    about: 'House pro cobalt & ebony signature blade.',
    swatchColor: '#1e56a8',
    swatchAccent: '#e6b850',
    needText: 'Beat Deacon or earn 8 ★',
    unlockedBy: (p) => (p.wins.deacon ?? 0) >= 1 || totalStars(p) >= 8,
  },
];

const CAMERA_VIEWS = [
  { label: 'player', pos: new THREE.Vector3(0, 0.96, 2.58), look: new THREE.Vector3(0, 0.08, -0.34) },
  { label: 'broadcast', pos: new THREE.Vector3(2.22, 1.34, 1.88), look: new THREE.Vector3(0, 0.06, -0.1) },
  { label: 'low spin', pos: new THREE.Vector3(0.42, 0.44, 2.24), look: new THREE.Vector3(0, 0.12, -0.58) },
] as const;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

async function boot(): Promise<void> {
  const host = document.getElementById('app')!;
  const venue = await createParlorVenue(host, {
    gameId: GAME_KEY,
    width: 7.4,
    length: 8.6,
    height: 3.35,
    floorY: -TT_SPEC.tableHeight,
    mood: 'club',
    archOnFarWall: true,
    posters: true,
    chalkboard: {
      title: 'Table Tennis',
      subtitle: 'Blue Lantern Club · 11-Up',
      x: 3.64,
      y: 1.05,
      z: -0.35,
      ry: -Math.PI / 2,
    },
    overheadLamps: [{ x: 0, y: 1.56, z: 0, shadeColor: 0x0b4a2c, intensity: 17 }],
  });

  const view = buildTableTennisView(venue.materials);
  venue.scene.add(view.group);

  const audio = new ParlorAudio();

  // Apply saved Locker gear immediately
  const initProg = loadProgress(GAME_KEY);
  view.setTableFinish((initProg.worn.table as TableFinishId) || 'royal_blue');
  view.setPaddleFinish((initProg.worn.paddle as PaddleFinishId) || 'classic_walnut');

  let state: TableTennisState = createTableTennisState({ gamesToWin: 2, mode: 'match' });
  let selection: MatchSelection = { mode: 'standard', foe: 'junie', target: 2 };
  let activeAi: AiProfile | null = regularById('junie');
  let camIndex = 0;
  let resultShown = false;

  // Player tactile pointer/keyboard state
  let pointerNormX = 0;
  let pointerNormY = 0;
  let pointerVelX = 0;
  let pointerVelY = 0;
  let leftBtnDown = false;
  let rightBtnDown = false;
  let touchSpinMode: 'auto' | 'topspin' | 'backspin' | 'lob' = 'auto';
  const keys = new Set<string>();

  // Bottom-left compact action/spin dock
  const dock = document.createElement('div');
  dock.className = 'action-dock';
  dock.innerHTML = `
    <button class="pill main" id="tt-serve">Serve</button>
    <button class="pill" id="tt-top" aria-pressed="false">Topspin</button>
    <button class="pill" id="tt-chop" aria-pressed="false">Backspin</button>
    <button class="pill" id="tt-lob" aria-pressed="false">Lob</button>
  `;
  host.append(dock);
  const serveBtn = dock.querySelector<HTMLButtonElement>('#tt-serve')!;
  const topBtn = dock.querySelector<HTMLButtonElement>('#tt-top')!;
  const chopBtn = dock.querySelector<HTMLButtonElement>('#tt-chop')!;
  const lobBtn = dock.querySelector<HTMLButtonElement>('#tt-lob')!;

  const syncDockButtons = () => {
    const showServe =
      state.phase === 'serve_ready' &&
      (state.server === 0 || selection.foe === 'friend');
    serveBtn.style.display = showServe ? 'inline-flex' : 'none';
    topBtn.setAttribute('aria-pressed', String(touchSpinMode === 'topspin' || leftBtnDown || keys.has('Space')));
    chopBtn.setAttribute('aria-pressed', String(touchSpinMode === 'backspin' || rightBtnDown || keys.has('ShiftLeft') || keys.has('ShiftRight')));
    lobBtn.setAttribute('aria-pressed', String(touchSpinMode === 'lob' || keys.has('KeyE')));
  };

  const getNames = (): [string, string] => {
    if (selection.challengeId === 'rally15') return ['You', 'Otis'];
    if (selection.challengeId === 'spin_ace') return ['You', 'Carmen'];
    if (selection.challengeId === 'corner_sniper') return ['You', 'Targets'];
    if (selection.foe === 'friend') return ['Player 1', 'Player 2'];
    if (selection.foe === 'solo') return ['You', 'Sparring'];
    return ['You', regularById(selection.foe).shortName];
  };

  const updateHudAndBoard = () => {
    const [leftName, rightName] = getNames();
    const isChallenge = Boolean(selection.challengeId);
    const reg =
      selection.foe !== 'friend' && selection.foe !== 'solo'
        ? regularById(selection.foe)
        : selection.challengeId === 'rally15'
          ? regularById('otis')
          : selection.challengeId === 'spin_ace'
            ? regularById('carmen')
            : null;

    if (selection.challengeId === 'rally15') {
      hud.setScore({
        leftName: 'Rally',
        leftSub: `Best ${state.bestRally}`,
        leftScore: state.rallyCount,
        rightName: 'Goal',
        rightSub: '8 / 12 / 15 ★',
        rightScore: 15,
        rightPortrait: reg?.portraitUrl,
        centerLabel: 'hits',
        activeSide: 0,
      });
      venue.updateChalkboard(['Rally', 'Best'], [state.rallyCount, state.bestRally], 'Rally Streak 15');
    } else if (selection.challengeId === 'corner_sniper') {
      hud.setScore({
        leftName: 'Targets',
        leftSub: '4 / 7 / 10 ★',
        leftScore: state.challengeHits,
        rightName: 'Balls left',
        rightScore: state.challengeBallsLeft,
        centerLabel: 'left',
        activeSide: 0,
      });
      venue.updateChalkboard(['Hits', 'Balls'], [state.challengeHits, state.challengeBallsLeft], 'Corner Sniper');
    } else if (selection.challengeId === 'spin_ace') {
      hud.setScore({
        leftName: 'Spin Aces',
        leftSub: '3 / 4 / 5 ★',
        leftScore: state.challengeSpinPoints,
        rightName: 'Balls left',
        rightScore: state.challengeBallsLeft,
        rightPortrait: reg?.portraitUrl,
        centerLabel: 'left',
        activeSide: 0,
      });
      venue.updateChalkboard(['Aces', 'Left'], [state.challengeSpinPoints, state.challengeBallsLeft], 'Spin Ace');
    } else {
      const deuce = state.scores[0] >= 10 && state.scores[1] >= 10;
      const gNote =
        state.config.gamesToWin > 1
          ? `Games ${state.games[0]}–${state.games[1]}`
          : 'Single game';
      hud.setScore({
        leftName,
        leftSub: state.server === 0 ? '● Serving' : `Games: ${state.games[0]}`,
        leftScore: state.scores[0],
        rightName,
        rightSub: state.server === 1 ? '● Serving' : `Games: ${state.games[1]}`,
        rightScore: state.scores[1],
        rightPortrait: reg?.portraitUrl,
        centerLabel: deuce ? 'DEUCE' : isChallenge ? '–' : `G${state.games[0] + state.games[1] + 1}`,
        activeSide: state.server,
      });
      venue.updateChalkboard([leftName, rightName], state.scores, deuce ? 'Deuce — Win by 2' : gNote);
    }
    syncDockButtons();
  };

  const startNewMatch = (sel: MatchSelection) => {
    selection = { ...sel };
    resultShown = false;
    touchSpinMode = 'auto';

    let mode: TableTennisState['config']['mode'] = 'match';
    let gamesToWin = sel.target || 2;
    if (sel.challengeId === 'rally15') {
      mode = 'rally15';
      activeAi = { ...regularById('otis'), skill: 0.72, errorSpread: 0.14 };
      view.setRivalAppearance(true, regularById('otis').accent);
    } else if (sel.challengeId === 'spin_ace') {
      mode = 'spin_ace';
      activeAi = regularById('carmen');
      view.setRivalAppearance(true, regularById('carmen').accent);
    } else if (sel.challengeId === 'corner_sniper') {
      mode = 'corner_sniper';
      activeAi = { skill: 0.65, errorSpread: 0.22, reactionSec: 0.2, nerve: 0.3 };
      view.setRivalAppearance(true, '#6fb38a');
    } else if (sel.foe === 'friend') {
      mode = 'match';
      activeAi = null;
      view.setRivalAppearance(false);
    } else if (sel.foe === 'solo') {
      mode = 'practice';
      activeAi = { skill: 0.52, errorSpread: 0.35, reactionSec: 0.24, nerve: 0.35 };
      view.setRivalAppearance(true, '#6fb38a');
    } else {
      mode = 'match';
      const reg = regularById(sel.foe);
      activeAi = reg;
      view.setRivalAppearance(true, reg.accent);
    }

    if (sel.mode === 'quick') gamesToWin = 1;
    state = createTableTennisState({
      gamesToWin,
      pointsToWin: 11,
      mode,
      seed: (Date.now() & 0xffffff) || 1337,
    });

    updateHudAndBoard();
    if (sel.challengeId) {
      const ch = CHALLENGES.find((c) => c.id === sel.challengeId);
      hud.setNote(ch ? `${ch.title}: ${ch.tip}` : 'Ready!', 5200);
    } else if (sel.foe === 'friend') {
      hud.setNote('P1: Mouse or WASD + Space/Shift · P2: Arrows + Enter/RShift', 5200);
    } else {
      hud.setNote('Click or press Space to serve · Left-click = Topspin · Right-click = Backspin', 4600);
    }
  };

  const hud = new ParlorHud(
    host,
    {
      gameKey: GAME_KEY,
      title: 'Table Tennis',
      subtitle: 'Blue Lantern Club · True 3D Magnus Spin',
      modes: [
        { id: 'standard', label: 'ITTF Match (11-Up)' },
        { id: 'quick', label: 'Quick Single Game' },
      ],
      defaultMode: 'standard',
      targetOptions: [
        { value: 2, label: 'Best of 3' },
        { value: 3, label: 'Best of 5' },
      ],
      defaultTarget: 2,
      allowLocalTwoPlayer: true,
      controlsHelp: [
        ['Mouse / Touch', 'Move paddle laterally & forward/back; flick speed imparts power & sidespin.'],
        ['Left Click / Space', 'Serve, or hold/tap for heavy Topspin Loop (gold trail dips onto the table!).'],
        ['Right Click / Shift', 'Backspin Chop / Slice (cyan trail floats flat and brakes on bounce!).'],
        ['High Ball Snap / E', 'Quick click on a high bounce unleashes a magenta Smash; E plays a defensive Lob.'],
        ['2P Local', 'Player 1: Mouse or WASD + Space/Shift. Player 2: Arrow Keys + Enter (Topspin) / Right Shift (Chop).'],
        ['Gamepad', 'Left Stick moves paddle · A = Topspin/Serve · B = Backspin · Y = Lob.'],
      ],
      rulesHelp: [
        'Official ITTF 11-point scoring: win a game by reaching 11 points with at least a 2-point lead.',
        'Players alternate 2 serves each — at deuce (10–10), serves alternate every single point.',
        'Serves must bounce once on your half, clear the net, and land on the opponent’s half. Net-cord serves that land legally are replayed as a Let.',
        'During rallies, return after one bounce on your side. Watch the spin trail color to read incoming Magnus curve!',
      ],
      challenges: CHALLENGES,
      lockerItems: LOCKER_ITEMS,
      cameraLabels: CAMERA_VIEWS.map((v) => v.label),
    },
    {
      onStart: (sel) => {
        audio.wake();
        startNewMatch(sel);
      },
      onCamera: (idx) => {
        camIndex = idx % CAMERA_VIEWS.length;
      },
      onMuteToggle: () => {
        audio.wake();
        const next = !audio.isMuted;
        audio.mute(next);
        return next;
      },
      onEquip: (item) => {
        if (item.kind === 'table') view.setTableFinish(item.id as TableFinishId);
        if (item.kind === 'paddle') view.setPaddleFinish(item.id as PaddleFinishId);
      },
    },
  );

  // Choose shot style from active modifiers & ball height
  function resolvePlayerShotStyle(side: 0 | 1, manualSnap: boolean): ShotStyle {
    if (side === 1) {
      if (keys.has('ShiftRight')) return 'backspin';
      if (state.ball.pos.y > 0.27 && keys.has('Enter')) return 'smash';
      return keys.has('Enter') ? 'topspin' : 'drive';
    }
    if (touchSpinMode === 'lob' || keys.has('KeyE')) return 'lob';
    if (touchSpinMode === 'backspin' || rightBtnDown || keys.has('ShiftLeft') || keys.has('ShiftRight')) {
      return 'backspin';
    }
    if (manualSnap && state.ball.pos.y > 0.27) return 'smash';
    if (touchSpinMode === 'topspin' || leftBtnDown || keys.has('Space')) return 'topspin';
    return 'drive';
  }

  function performPlayerAction(side: 0 | 1, manualSnap: boolean): void {
    audio.wake();
    if (hud.modalOpen || state.phase === 'match_over') return;

    // Handle serve!
    if (state.phase === 'serve_ready' && state.server === side) {
      const p = state.paddles[side];
      const aimX = clamp(p.pos.x * 1.1 + pointerVelX * 0.14, -0.88, 0.88);
      const sideSpin = clamp(pointerVelX * 0.25 + (leftBtnDown ? 0.35 : rightBtnDown ? -0.35 : 0), -1, 1);
      const ev = strikeBall(
        state,
        side,
        {
          aimX,
          depth: 0.62,
          power: leftBtnDown || manualSnap ? 0.68 : 0.5,
          style: 'serve',
          sideSpin,
        },
        true,
      );
      if (ev.type === 'paddle') {
        audio.play('pingPaddle', 0.72, clamp(ev.x, -1, 1));
      }
      syncDockButtons();
      return;
    }

    // Handle active return strike
    if (canPaddleHitBall(state, side, manualSnap ? 1.45 : 1.15)) {
      const p = state.paddles[side];
      const style = resolvePlayerShotStyle(side, manualSnap);
      const speedImpulse = Math.hypot(p.vel.x, p.vel.z);
      const aimX = clamp(
        (side === 0 ? pointerNormX * 0.85 : p.pos.x * 1.1) + clamp(p.vel.x * 0.18, -0.45, 0.45),
        -0.96,
        0.96,
      );
      const depth =
        style === 'backspin'
          ? 0.46
          : style === 'lob'
            ? 0.82
            : clamp(0.56 + (manualSnap ? 0.24 : 0.1) + clamp(-p.vel.z * 0.08, -0.15, 0.2), 0.34, 0.96);
      const power = clamp(
        (manualSnap ? 0.64 : 0.44) + speedImpulse * 0.09 + (style === 'smash' ? 0.28 : 0),
        0.32,
        0.98,
      );
      const sideSpin = clamp(p.vel.x * 0.28, -1, 1);

      const ev = strikeBall(state, side, { aimX, depth, power, style, sideSpin }, false);
      if (ev.type === 'paddle') {
        audio.play('pingPaddle', clamp(0.45 + power * 0.55, 0.35, 1), clamp(ev.x, -1, 1), style === 'smash' ? 1.16 : 1);
      }
      if (touchSpinMode !== 'auto') {
        // Keep chosen mobile spin active for easy chaining, clear lob after single shot
        if (touchSpinMode === 'lob') touchSpinMode = 'auto';
      }
      updateHudAndBoard();
    }
  }

  // Action dock listeners
  serveBtn.addEventListener('click', () => performPlayerAction(state.server, true));
  topBtn.addEventListener('click', () => {
    audio.wake();
    touchSpinMode = touchSpinMode === 'topspin' ? 'auto' : 'topspin';
    syncDockButtons();
  });
  chopBtn.addEventListener('click', () => {
    audio.wake();
    touchSpinMode = touchSpinMode === 'backspin' ? 'auto' : 'backspin';
    syncDockButtons();
  });
  lobBtn.addEventListener('click', () => {
    audio.wake();
    touchSpinMode = touchSpinMode === 'lob' ? 'auto' : 'lob';
    syncDockButtons();
  });

  // Pointer & touch handling directly on canvas
  const canvas = venue.canvas;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let lastPointerTime = performance.now();

  const updatePointerTarget = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = ((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    const now = performance.now();
    const dt = Math.max(0.004, (now - lastPointerTime) / 1000);
    pointerVelX = clamp((nx - lastPointerX) / dt, -8, 8);
    pointerVelY = clamp((ny - lastPointerY) / dt, -8, 8);
    lastPointerX = nx;
    lastPointerY = ny;
    lastPointerTime = now;
    pointerNormX = clamp(nx, -1.15, 1.15);
    pointerNormY = clamp(ny, -1, 1);

    const p0 = state.paddles[0];
    p0.targetPos.x = clamp(pointerNormX * (TT_SPEC.halfW + 0.24), -1.04, 1.04);
    p0.targetPos.z = clamp(TT_SPEC.halfL + 0.14 + pointerNormY * 0.42, TT_SPEC.halfL - 0.36, TT_SPEC.halfL + 0.56);
  };

  canvas.addEventListener('pointermove', (e) => {
    updatePointerTarget(e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerdown', (e) => {
    audio.wake();
    updatePointerTarget(e.clientX, e.clientY);
    if (e.button === 2) rightBtnDown = true;
    else leftBtnDown = true;
    performPlayerAction(0, true);
    syncDockButtons();
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) rightBtnDown = false;
    else leftBtnDown = false;
    syncDockButtons();
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (hud.modalOpen) return;
    if (e.code === 'Space') {
      e.preventDefault();
      performPlayerAction(0, true);
    } else if (e.code === 'Enter' && selection.foe === 'friend') {
      e.preventDefault();
      performPlayerAction(1, true);
    } else if (e.code === 'KeyC') {
      camIndex = (camIndex + 1) % CAMERA_VIEWS.length;
    }
    syncDockButtons();
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    syncDockButtons();
  });

  function pollKeyboardAndGamepad(dt: number): void {
    const p0 = state.paddles[0];
    const kSpeed = 1.95;
    if (keys.has('KeyA') || (selection.foe !== 'friend' && keys.has('ArrowLeft'))) {
      p0.targetPos.x = clamp(p0.targetPos.x - kSpeed * dt, -1.04, 1.04);
      pointerNormX = clamp(p0.targetPos.x / TT_SPEC.halfW, -1, 1);
    }
    if (keys.has('KeyD') || (selection.foe !== 'friend' && keys.has('ArrowRight'))) {
      p0.targetPos.x = clamp(p0.targetPos.x + kSpeed * dt, -1.04, 1.04);
      pointerNormX = clamp(p0.targetPos.x / TT_SPEC.halfW, -1, 1);
    }
    if (keys.has('KeyW') || (selection.foe !== 'friend' && keys.has('ArrowUp'))) {
      p0.targetPos.z = clamp(p0.targetPos.z - kSpeed * 0.7 * dt, TT_SPEC.halfL - 0.36, TT_SPEC.halfL + 0.56);
    }
    if (keys.has('KeyS') || (selection.foe !== 'friend' && keys.has('ArrowDown'))) {
      p0.targetPos.z = clamp(p0.targetPos.z + kSpeed * 0.7 * dt, TT_SPEC.halfL - 0.36, TT_SPEC.halfL + 0.56);
    }

    // 2P Local opponent keyboard controls
    if (selection.foe === 'friend') {
      const p1 = state.paddles[1];
      if (keys.has('ArrowLeft')) p1.targetPos.x = clamp(p1.targetPos.x - kSpeed * dt, -1.04, 1.04);
      if (keys.has('ArrowRight')) p1.targetPos.x = clamp(p1.targetPos.x + kSpeed * dt, -1.04, 1.04);
      if (keys.has('ArrowUp')) p1.targetPos.z = clamp(p1.targetPos.z - kSpeed * 0.7 * dt, -(TT_SPEC.halfL + 0.56), -(TT_SPEC.halfL - 0.36));
      if (keys.has('ArrowDown')) p1.targetPos.z = clamp(p1.targetPos.z + kSpeed * 0.7 * dt, -(TT_SPEC.halfL + 0.56), -(TT_SPEC.halfL - 0.36));
      // Auto-assist return for P2 when positioned over bounced ball
      if (canPaddleHitBall(state, 1, 1.12)) {
        performPlayerAction(1, keys.has('Enter') || keys.has('ShiftRight'));
      }
    }

    // Gamepad support
    const pads = navigator.getGamepads?.() ?? [];
    const gp = pads[0];
    if (gp) {
      const ax = Math.abs(gp.axes[0] ?? 0) > 0.12 ? gp.axes[0] : 0;
      const ay = Math.abs(gp.axes[1] ?? 0) > 0.12 ? gp.axes[1] : 0;
      if (ax !== 0 || ay !== 0) {
        p0.targetPos.x = clamp(p0.targetPos.x + ax * 2.1 * dt, -1.04, 1.04);
        p0.targetPos.z = clamp(p0.targetPos.z + ay * 1.4 * dt, TT_SPEC.halfL - 0.36, TT_SPEC.halfL + 0.56);
        pointerNormX = clamp(p0.targetPos.x / TT_SPEC.halfW, -1, 1);
      }
      if (gp.buttons[0]?.pressed) performPlayerAction(0, true);
      if (gp.buttons[1]?.pressed) {
        touchSpinMode = 'backspin';
        performPlayerAction(0, true);
      }
      if (gp.buttons[3]?.pressed) {
        touchSpinMode = 'lob';
        performPlayerAction(0, true);
      }
    }
  }

  function handleMatchFinished(): void {
    if (resultShown) return;
    resultShown = true;
    const [leftName, rightName] = getNames();

    if (selection.challengeId) {
      let stars: 0 | 1 | 2 | 3 = 0;
      let subtitle = '';
      if (selection.challengeId === 'rally15') {
        const best = state.bestRally;
        stars = best >= 15 ? 3 : best >= 12 ? 2 : best >= 8 ? 1 : 0;
        subtitle = `Longest streak: ${best} hits`;
      } else if (selection.challengeId === 'spin_ace') {
        const pts = state.challengeSpinPoints;
        stars = pts >= 5 ? 3 : pts >= 4 ? 2 : pts >= 3 ? 1 : 0;
        subtitle = `Scored ${pts} Spin Aces against Carmen`;
      } else if (selection.challengeId === 'corner_sniper') {
        const hits = state.challengeHits;
        stars = hits >= 10 ? 3 : hits >= 7 ? 2 : hits >= 4 ? 1 : 0;
        subtitle = `Hit ${hits} glowing corner targets`;
      }
      recordChallengeStars(GAME_KEY, selection.challengeId, stars);
      if (stars > 0) audio.fanfare(stars === 3);
      hud.showMatchOver({
        title: stars >= 2 ? 'Challenge Cleared!' : stars === 1 ? 'Bronze Star Earned!' : 'Try Again',
        subtitle,
        leftName: 'Score',
        leftScore:
          selection.challengeId === 'rally15'
            ? state.bestRally
            : selection.challengeId === 'spin_ace'
              ? state.challengeSpinPoints
              : state.challengeHits,
        rightName: '3★ Goal',
        rightScore: selection.challengeId === 'rally15' ? 15 : selection.challengeId === 'spin_ace' ? 5 : 10,
        starsEarned: stars,
        onAgain: () => startNewMatch(selection),
        onMenu: () => hud.openSetup(false),
      });
      return;
    }

    const playerWon = state.matchWinner === 0;
    const foeId = selection.foe !== 'friend' && selection.foe !== 'solo' ? selection.foe : null;
    recordResult(GAME_KEY, foeId, playerWon, state.bestRally);
    if (playerWon) audio.fanfare(true);
    else audio.play('buzzer', 0.6);

    hud.showMatchOver({
      title: playerWon ? `${leftName} Wins!` : `${rightName} Wins`,
      subtitle:
        selection.foe === 'friend'
          ? 'Blue Lantern Head-to-Head'
          : playerWon
            ? 'Club victory recorded in your Locker progress.'
            : 'Shake it off and run it back!',
      leftName,
      leftScore: state.games[0],
      rightName,
      rightScore: state.games[1],
      stats: [
        ['Final Game Points', `${state.scores[0]} – ${state.scores[1]}`],
        ['Longest Rally', `${state.bestRally} hits`],
      ],
      onAgain: () => startNewMatch(selection),
      onMenu: () => hud.openSetup(false),
    });
  }

  // Smooth camera rig
  const camPos = CAMERA_VIEWS[0].pos.clone();
  const camLook = CAMERA_VIEWS[0].look.clone();
  const targetCamPos = new THREE.Vector3();
  const targetCamLook = new THREE.Vector3();

  // Screenshot & automated debug hook
  (window as unknown as Record<string, unknown>).__tableTennis = {
    getState: () => state,
    startMatch: (sel?: Partial<MatchSelection>) => {
      hud.closeModal();
      startNewMatch({ ...selection, ...sel });
    },
    setCamera: (idx: number) => {
      camIndex = idx % CAMERA_VIEWS.length;
    },
    serveNow: () => performPlayerAction(state.server, true),
    demoRally: () => {
      hud.closeModal();
      startNewMatch({ mode: 'standard', foe: 'carmen', target: 2 });
      state.phase = 'rally';
      state.ball.pos = { x: -0.18, y: 0.24, z: 0.42 };
      state.ball.vel = { x: 1.4, y: 1.5, z: -6.2 };
      state.ball.spin = { x: -290, y: 85, z: 0 };
      state.ball.active = true;
      state.flightStyle = 'topspin';
      state.lastHitter = 0;
      state.rallyCount = 7;
      state.scores = [8, 7];
      updateHudAndBoard();
    },
  };

  // Start ready with setup modal over the beautifully lit 3D table
  updateHudAndBoard();
  hud.ready();
  hud.openSetup(false);

  let lastTs = performance.now();
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    venue.governor.recordFrame(dt * 1000, now);

    if (!hud.modalOpen) {
      pollKeyboardAndGamepad(dt);

      // Keep player paddle height tracking approaching ball smoothly
      const p0 = state.paddles[0];
      if (state.ball.active && state.ball.pos.z > 0) {
        p0.targetPos.y = clamp(state.ball.pos.y, 0.08, 0.48);
      } else {
        p0.targetPos.y = 0.17;
      }

      // Auto-assist strike window so mouse/touch rallying feels super responsive & satisfying
      if (canPaddleHitBall(state, 0, 1.05)) {
        performPlayerAction(0, leftBtnDown || rightBtnDown);
      }

      const events = stepTableTennis(state, dt, activeAi);

      // Process sound, bounce ripples & HUD feedback
      for (const ev of events) {
        if (ev.type === 'bounce') {
          audio.play('pingTable', clamp(ev.speed / 4.2, 0.25, 1), clamp(ev.x, -1, 1));
          const col =
            state.flightStyle === 'topspin'
              ? 0xf7c948
              : state.flightStyle === 'backspin'
                ? 0x38e4ff
                : state.flightStyle === 'smash'
                  ? 0xff47b8
                  : 0xffffff;
          view.triggerBounceRipple(ev.x, ev.z, col);
        } else if (ev.type === 'paddle') {
          audio.play('pingPaddle', clamp(ev.speed / 8.5, 0.35, 1), clamp(ev.x, -1, 1));
          updateHudAndBoard();
        } else if (ev.type === 'net') {
          audio.play('pingNet', clamp(ev.speed / 5, 0.35, 0.9), clamp(ev.x, -1, 1));
          if (ev.trickleOver) hud.setNote('Lucky net cord!', 1600);
        } else if (ev.type === 'let') {
          audio.play('chime', 0.55);
          hud.setNote('Let serve — replay!', 2000);
        } else if (ev.type === 'target_hit') {
          audio.play('chime', 0.85, clamp(ev.x, -1, 1), 1.15);
          view.triggerBounceRipple(ev.x, ev.z, 0x38e4ff);
          hud.setNote(`Bullseye! (${state.challengeHits} hit)`, 1800);
          updateHudAndBoard();
        } else if (ev.type === 'point') {
          const [lName, rName] = getNames();
          if (selection.challengeId === 'rally15') {
            if (state.bestRally >= 15) {
              state.phase = 'match_over';
              state.matchWinner = 0;
            } else {
              hud.setNote(`${ev.reason} — serve again to beat ${state.bestRally}!`, 2400);
            }
          } else {
            hud.setNote(`${ev.winner === 0 ? lName : rName} · ${ev.reason}`, 2100);
          }
          if (ev.winner === 0) audio.play('chime', 0.45);
          updateHudAndBoard();
        } else if (ev.type === 'game') {
          audio.fanfare(ev.winner === 0);
          const [lName, rName] = getNames();
          hud.setNote(`${ev.winner === 0 ? lName : rName} takes the game! (${ev.games[0]}–${ev.games[1]})`, 2800);
          updateHudAndBoard();
        } else if (ev.type === 'match') {
          updateHudAndBoard();
        }
      }

      if (state.phase === 'match_over') {
        handleMatchFinished();
      }
      syncDockButtons();
    }

    // Smooth camera tracking with subtle ball-follow parallax
    const preset = CAMERA_VIEWS[camIndex] ?? CAMERA_VIEWS[0];
    const followX = state.ball.active ? clamp(state.ball.pos.x * 0.18, -0.22, 0.22) : 0;
    targetCamPos.copy(preset.pos);
    targetCamPos.x += followX;
    targetCamLook.copy(preset.look);
    targetCamLook.x += followX * 0.45;
    camPos.lerp(targetCamPos, Math.min(1, dt * 6));
    camLook.lerp(targetCamLook, Math.min(1, dt * 7));
    venue.camera.position.copy(camPos);
    venue.camera.lookAt(camLook);

    view.sync(state, dt);
    venue.render();
  };
  requestAnimationFrame(loop);
}

void boot();
