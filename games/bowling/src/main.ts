// Blue Lantern Lanes — 3D Boutique Bowling inside the Blue Lantern Alley.
// Features authentic skid->hook->roll physics, 10-pin rigid scatter, official 10-frame scoring,
// mechanical sweep bar, dynamic follow-cam, 3 skill challenges, 6 unlockable locker finishes, and 4 Club Regulars.

import * as THREE from 'three';
import '../../../playkit/tabletop/parlorKit/hud.css';
import {
  BOWLING_LANE,
  POCKET_STRIKE_RELEASE,
  chooseAiBowlingRelease,
  computeBowlingPreviewPath,
  createBowlingSim,
  createPinRack,
  scoreFrames,
  stepBowlingSim,
  type BowlingPin,
  type BowlingRelease,
  type BowlingScoreboard,
  type BowlingSim,
} from '../../../playkit/physics/bowling';
import {
  ParlorAudio,
  ParlorHud,
  loadProgress,
  recordChallengeStars,
  recordResult,
  regularById,
  totalStars,
  totalWins,
  type ChallengeSpec,
  type ClubRegular,
  type LockerItem,
  type MatchSelection,
} from '../../../playkit/tabletop/parlorKit';
import {
  createBowlingAlley,
  type BallFinishId,
  type BowlingAlleyHandle,
  type LaneFinishId,
} from './alley3d';

const GAME_KEY = 'bowling';

const CHALLENGES: ChallengeSpec[] = [
  {
    id: 'split-710',
    title: '7-10 Split Miracle',
    goal: 'Convert the legendary 7-10 split in 3 tries using high-speed kickback scatter.',
    tip: 'Clip the inside corner of the 7 or 10 at max power to whip a pin off the kickback wall!',
  },
  {
    id: 'turkey-streak',
    title: 'Turkey Streak',
    goal: 'String 3 strikes in a row within 5 frames (1★ strike · 2★ double · 3★ turkey).',
    tip: 'Stand slightly right (+0.24 m), dial left hook (-55%), and let the dry backend sweep into the 1-3 pocket!',
  },
  {
    id: 'bucket-spare',
    title: 'Bucket Spare',
    goal: 'Clear three signature spare leaves in one roll each: 2-4-5-8 Bucket, 3-6-10, and 4-7-8.',
    tip: 'Line up opposite the leave with light hook and drive right through the front lead pin.',
  },
];

const LOCKER_ITEMS: LockerItem[] = [
  {
    id: 'ball-midnight',
    kind: 'ball',
    name: 'Midnight Pearl',
    about: 'Cobalt reactive pearl with silver swirl.',
    swatchColor: '#12356b',
    swatchAccent: '#7ec8ff',
    unlockedBy: () => true,
  },
  {
    id: 'ball-amber',
    kind: 'ball',
    name: 'Amber Swirl',
    about: 'Warm honey-amber & burgundy marbled urethane.',
    swatchColor: '#7a2514',
    swatchAccent: '#f2b149',
    needText: 'Play 1 match or win once',
    unlockedBy: (p) => p.played >= 1 || totalWins(p) >= 1,
  },
  {
    id: 'ball-emerald',
    kind: 'ball',
    name: 'Emerald Core',
    about: 'High-rev jade pearl laced with gold flake.',
    swatchColor: '#0c523b',
    swatchAccent: '#6de0a8',
    needText: 'Earn 3 ★ in Challenges',
    unlockedBy: (p) => totalStars(p) >= 3,
  },
  {
    id: 'ball-gold',
    kind: 'ball',
    name: 'Gold Leaf',
    about: 'Obsidian & 24k gold Blue Lantern champion ball.',
    swatchColor: '#1d1812',
    swatchAccent: '#f6d16b',
    needText: 'Beat Deacon or score 180+',
    unlockedBy: (p) => (p.wins.deacon ?? 0) >= 1 || p.bestScore >= 180,
  },
  {
    id: 'lane-honey',
    kind: 'lane',
    name: 'Honey Maple',
    about: 'Classic oiled 39-board golden maple.',
    swatchColor: '#cf924f',
    swatchAccent: '#f0c581',
    unlockedBy: () => true,
  },
  {
    id: 'lane-mahogany',
    kind: 'lane',
    name: 'Midnight Walnut',
    about: 'Smoked bourbon-walnut boutique club boards.',
    swatchColor: '#5c341d',
    swatchAccent: '#915734',
    needText: 'Win 3 matches or earn 6 ★',
    unlockedBy: (p) => totalWins(p) >= 3 || totalStars(p) >= 6,
  },
];

// Inject game-specific glassmorphic bowling approach controls
const style = document.createElement('style');
style.textContent = `
.bowl-dock {
  position: absolute;
  left: 50%;
  bottom: max(14px, env(safe-area-inset-bottom));
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 18px;
  border-radius: 20px;
  background: rgba(10, 12, 18, 0.84);
  backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  z-index: 3;
  max-width: calc(100vw - 96px);
}
.bowl-dock[hidden] { display: none; }
.bowl-ctrl {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 112px;
}
.bowl-ctrl label {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #cfc7b4;
}
.bowl-ctrl label b { color: #f2c94c; font-variant-numeric: tabular-nums; }
.bowl-ctrl input[type="range"] {
  -webkit-appearance: none;
  appearance: none;
  width: 122px;
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  outline: none;
  cursor: pointer;
}
.bowl-ctrl input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #f2c94c;
  border: 2px solid #1b1404;
  cursor: grab;
}
.bowl-frames {
  position: absolute;
  left: 50%;
  top: calc(max(12px, env(safe-area-inset-top)) + 66px);
  transform: translateX(-50%);
  display: flex;
  gap: 3px;
  padding: 5px 8px;
  border-radius: 14px;
  background: rgba(10, 12, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.11);
  backdrop-filter: blur(10px);
  pointer-events: none;
  z-index: 2;
}
.bowl-frames[hidden] { display: none; }
.bf-cell {
  width: 34px;
  text-align: center;
  border-radius: 7px;
  padding: 2px 2px 3px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.08);
  font-variant-numeric: tabular-nums;
}
.bf-cell.cur { border-color: #f2c94c; background: rgba(242, 201, 76, 0.14); }
.bf-cell span { display: block; font-size: 10px; color: #cfc7b4; letter-spacing: 0.04em; line-height: 1.1; }
.bf-cell b { display: block; font-size: 13px; color: #fff; line-height: 1.25; }
.bowl-note-lift { bottom: calc(max(14px, env(safe-area-inset-bottom)) + 74px) !important; }
@media (max-width: 760px) {
  .bowl-dock { gap: 8px; padding: 8px 12px; left: 10px; right: 74px; transform: none; max-width: none; justify-content: space-between; }
  .bowl-ctrl { min-width: 76px; flex: 1; }
  .bowl-ctrl input[type="range"] { width: 100%; }
  .bowl-frames { top: calc(max(12px, env(safe-area-inset-top)) + 112px); gap: 2px; padding: 4px 5px; }
  .bf-cell { width: 27px; }
  .bf-cell b { font-size: 11px; }
}
`;
document.head.append(style);

type BowlingMode = 'tenframe' | 'fiveframe' | 'derby';

interface ChallengeState {
  id: string;
  attempt: number;
  maxAttempts: number;
  successes: number;
  streak: number;
  bestStreak: number;
  leaves: number[][];
}

interface MatchState {
  mode: BowlingMode;
  maxFrames: number;
  foe: ClubRegular | null;
  isTwoPlayer: boolean;
  isFriend: boolean;
  names: [string, string];
  rolls: [number[], number[]];
  boards: [BowlingScoreboard, BowlingScoreboard];
  turn: 0 | 1;
  standingIds: number[];
  derbyRollsLeft: number;
  derbyScore: number;
  derbyStrikes: number;
  challenge: ChallengeState | null;
  over: boolean;
}

const CAMERA_MODES = ['approach', 'follow', 'pin deck'] as const;

async function boot(): Promise<void> {
  const host = document.getElementById('app')!;
  const audio = new ParlorAudio();
  const alley: BowlingAlleyHandle = await createBowlingAlley(host);
  const { venue } = alley;

  // Apply saved locker finishes immediately
  const applyEquipped = () => {
    const prog = loadProgress(GAME_KEY);
    const ballId = (prog.worn.ball as BallFinishId | undefined) ?? 'ball-midnight';
    const laneId = (prog.worn.lane as LaneFinishId | undefined) ?? 'lane-honey';
    alley.setBallFinish(ballId);
    alley.setLaneFinish(laneId);
  };
  applyEquipped();

  // ---- Controls & Match State ----
  let camIndex = 0;
  let match: MatchState | null = null;
  let activeSim: BowlingSim | null = null;
  let restingPins: BowlingPin[] = createPinRack();

  // Sweep bar animation state between rolls/frames
  let sweepAnim: { t: number; dur: number; nextPins: number[]; onDone: () => void } | null = null;
  let aiPendingTimer: number | null = null;
  let aiPendingRelease: BowlingRelease | null = null;

  // Bowler stance, aim, hook & power controls
  let startX = POCKET_STRIKE_RELEASE.startX;
  let aimAngle = POCKET_STRIKE_RELEASE.aimAngle;
  let hookSpin = POCKET_STRIKE_RELEASE.hook;
  let power = 0; // 0..1 while pulling power meter or holding Space
  let spaceCharging = false;
  let spaceDir = 1;

  // Build Power Meter + Bottom Approach Control Dock + Compact Frame Strip
  const powerMeter = document.createElement('div');
  powerMeter.className = 'power-meter';
  powerMeter.setAttribute('role', 'slider');
  powerMeter.setAttribute('aria-label', 'Pull down and release to roll');
  powerMeter.innerHTML = '<i></i><b>ROLL</b>';

  const frameStrip = document.createElement('div');
  frameStrip.className = 'bowl-frames';
  frameStrip.hidden = true;

  const dock = document.createElement('div');
  dock.className = 'bowl-dock';
  dock.hidden = true;
  dock.innerHTML = `
    <div class="bowl-ctrl">
      <label><span>Stance</span><b id="val-stance">+24</b></label>
      <input id="rng-stance" type="range" min="-44" max="44" step="1" value="24" />
    </div>
    <div class="bowl-ctrl">
      <label><span>Aim</span><b id="val-aim">0.3°</b></label>
      <input id="rng-aim" type="range" min="-110" max="110" step="1" value="3" />
    </div>
    <div class="bowl-ctrl">
      <label><span>Hook</span><b id="val-hook">L 58%</b></label>
      <input id="rng-hook" type="range" min="-100" max="100" step="1" value="-58" />
    </div>
  `;

  host.append(frameStrip, dock, powerMeter);

  const rngStance = dock.querySelector<HTMLInputElement>('#rng-stance')!;
  const rngAim = dock.querySelector<HTMLInputElement>('#rng-aim')!;
  const rngHook = dock.querySelector<HTMLInputElement>('#rng-hook')!;
  const valStance = dock.querySelector<HTMLElement>('#val-stance')!;
  const valAim = dock.querySelector<HTMLElement>('#val-aim')!;
  const valHook = dock.querySelector<HTMLElement>('#val-hook')!;
  const powerBadge = powerMeter.querySelector<HTMLElement>('b')!;

  const syncControlReadout = () => {
    rngStance.value = String(Math.round(startX * 100));
    rngAim.value = String(Math.round((aimAngle * 180) / Math.PI * 10));
    rngHook.value = String(Math.round(hookSpin * 100));
    const stCm = Math.round(startX * 100);
    valStance.textContent = stCm === 0 ? 'CTR' : stCm > 0 ? `R ${stCm}` : `L ${Math.abs(stCm)}`;
    const deg = ((aimAngle * 180) / Math.PI).toFixed(1);
    valAim.textContent = `${Number(deg) > 0 ? '+' : ''}${deg}°`;
    const hp = Math.round(hookSpin * 100);
    valHook.textContent = hp === 0 ? 'STR' : hp < 0 ? `L ${Math.abs(hp)}%` : `R ${hp}%`;
  };

  const setPowerUi = (p: number) => {
    power = Math.max(0, Math.min(1, p));
    powerMeter.style.setProperty('--p', power.toFixed(3));
    powerBadge.textContent = power > 0.04 ? `${Math.round(power * 100)}` : 'ROLL';
  };

  const powerToSpeed = (p: number): number => 5.2 + Math.max(0.08, Math.min(1, p)) * 5.2; // 5.6..10.4 m/s

  // ---- HUD Integration ----
  const hud = new ParlorHud(
    host,
    {
      gameKey: GAME_KEY,
      title: 'Blue Lantern Lanes',
      subtitle: 'Oiled honey-maple 10-pin bowling · Skid, hook, and roll into the 1–3 pocket.',
      modes: [
        { id: 'tenframe', label: '10-Frame Match' },
        { id: 'fiveframe', label: '5-Frame Sprint' },
        { id: 'derby', label: 'Strike Derby' },
      ],
      defaultMode: 'tenframe',
      allowLocalTwoPlayer: true,
      controlsHelp: [
        ['Stance', 'Drag the Stance slider or press A / D (← / →) to slide left or right on the approach.'],
        ['Aim & Hook', 'Drag horizontally on the lane or adjust Aim & Hook Spin (Z / C) to curve across the dry backend!'],
        ['Roll', 'Pull down and release the right Power Meter, flick upward on the lane, or hold & release Space!'],
        ['Camera', 'Click View to switch between Approach (dynamic follow), Low Follow, and Pin Deck angles.'],
      ],
      rulesHelp: [
        'Oil covers the first 65% of the lane (low hook); the dry backend past 40 ft bites hard into your ball spin.',
        'Strike (X): knock all 10 pins on ball 1 — scores 10 plus your next two rolls.',
        'Spare (/): clear remaining pins on ball 2 — scores 10 plus your next roll.',
        'In the final frame, a strike or spare earns a bonus third roll. A perfect 10-frame game is 300!',
      ],
      challenges: CHALLENGES,
      lockerItems: LOCKER_ITEMS,
      cameraLabels: [...CAMERA_MODES],
    },
    {
      onStart: (sel) => startMatch(sel),
      onCamera: (idx) => {
        camIndex = idx % CAMERA_MODES.length;
      },
      onMuteToggle: () => {
        audio.wake();
        audio.mute(!audio.isMuted);
        return audio.isMuted;
      },
      onEquip: () => applyEquipped(),
    },
  );
  hud.noteEl.classList.add('bowl-note-lift');

  const isHumanTurn = (): boolean => {
    if (!match || match.over || activeSim || sweepAnim || aiPendingTimer !== null) return false;
    if (hud.modalOpen) return false;
    if (match.foe && match.turn === 1) return false;
    return true;
  };

  const refreshScoreboards = () => {
    if (!match) return;
    const m = match;

    if (m.challenge) {
      const ch = m.challenge;
      const spec = CHALLENGES.find((c) => c.id === ch.id)!;
      hud.setScore({
        leftName: spec.title,
        leftSub: `Try ${Math.min(ch.attempt + 1, ch.maxAttempts)} / ${ch.maxAttempts}`,
        leftScore: ch.id === 'turkey-streak' ? ch.bestStreak : ch.successes,
        rightName: 'Goal',
        rightSub: ch.id === 'turkey-streak' ? '3 in a row' : ch.id === 'split-710' ? '7-10 Split' : '3 Spares',
        rightScore: ch.id === 'split-710' ? '★3' : '3',
        centerLabel: 'DRILL',
        activeSide: 0,
      });
      frameStrip.hidden = true;
      alley.updateOverheadScoreboard(
        [{ name: 'YOU', board: m.boards[0], active: true }],
        `CHALLENGE · ${spec.title.toUpperCase()}`,
      );
      return;
    }

    if (m.mode === 'derby') {
      hud.setScore({
        leftName: 'You',
        leftSub: `${m.derbyStrikes} Strikes · ${m.derbyRollsLeft} Left`,
        leftScore: m.derbyScore,
        rightName: 'Derby Best',
        rightSub: '10 Racks',
        rightScore: Math.max(m.derbyScore, loadProgress(GAME_KEY).bestScore),
        centerLabel: 'DERBY',
        activeSide: 0,
      });
      frameStrip.hidden = true;
      alley.updateOverheadScoreboard(
        [{ name: 'YOU', board: m.boards[0], active: true }],
        `STRIKE DERBY · ${m.derbyRollsLeft} ROLLS LEFT`,
      );
      return;
    }

    const b0 = m.boards[0];
    const b1 = m.boards[1];
    const frameLabel = `F${Math.min(m.maxFrames, (m.turn === 0 ? b0 : b1).currentFrame + 1)}/${m.maxFrames}`;

    hud.setScore({
      leftName: m.names[0],
      leftSub: b0.isGameOver ? 'Done' : `Ball ${b0.rollInFrame + 1}`,
      leftScore: b0.totalScore,
      rightName: m.isTwoPlayer ? m.names[1] : 'Best',
      rightSub: m.isTwoPlayer
        ? b1.isGameOver
          ? 'Done'
          : `Ball ${b1.rollInFrame + 1}`
        : 'High Game',
      rightScore: m.isTwoPlayer ? b1.totalScore : Math.max(b0.totalScore, loadProgress(GAME_KEY).bestScore),
      rightPortrait: m.foe?.portraitUrl,
      centerLabel: frameLabel,
      activeSide: m.over ? null : m.turn,
    });

    // Update live 3D backlit overhead scoreboard AND chalkboard
    const ovRows = m.isTwoPlayer
      ? [
          { name: m.names[0].toUpperCase(), board: b0, active: m.turn === 0 },
          { name: m.names[1].toUpperCase(), board: b1, active: m.turn === 1 },
        ]
      : [{ name: m.names[0].toUpperCase(), board: b0, active: true }];

    alley.updateOverheadScoreboard(
      ovRows,
      `LANE 02 · ${m.maxFrames}-FRAME ${m.foe ? `VS ${m.foe.shortName.toUpperCase()}` : m.isFriend ? '2P MATCH' : 'PRACTICE'}`,
    );
    venue.updateChalkboard(
      [m.names[0], m.isTwoPlayer ? m.names[1] : 'Best'],
      [b0.totalScore, m.isTwoPlayer ? b1.totalScore : Math.max(b0.totalScore, loadProgress(GAME_KEY).bestScore)],
      `${frameLabel} · Blue Lantern Lanes`,
    );

    // Compact live frame strip for active player
    const activeBoard = m.boards[m.turn];
    frameStrip.hidden = false;
    frameStrip.innerHTML = activeBoard.frames
      .map((fr, idx) => {
        const isCur = idx === activeBoard.currentFrame && !activeBoard.isGameOver;
        const topTxt = fr.symbols.filter(Boolean).join(' ') || '·';
        const botTxt = fr.cumulative !== null ? String(fr.cumulative) : '';
        return `<div class="bf-cell${isCur ? ' cur' : ''}"><span>${topTxt}</span><b>${botTxt || '&nbsp;'}</b></div>`;
      })
      .join('');
  };

  const resetBallOnApproach = () => {
    alley.updateBall({
      x: startX,
      y: BOWLING_LANE.ballRadius,
      z: 0.25,
      rollAngle: 0,
      sideAngle: 0,
    });
  };

  const startSweepToPins = (nextStanding: number[], onDone: () => void) => {
    sweepAnim = {
      t: 0,
      dur: 0.95,
      nextPins: nextStanding,
      onDone,
    };
  };

  const scheduleAiRoll = () => {
    if (!match || !match.foe || match.turn !== 1 || match.over) return;
    const foe = match.foe;
    hud.setNote(`${foe.shortName} is lining up the lane…`, 2200);
    aiPendingRelease = chooseAiBowlingRelease(match.standingIds, {
      skill: foe.skill,
      errorSpread: foe.errorSpread,
      nerve: foe.nerve,
    });
    startX = aiPendingRelease.startX;
    aimAngle = aiPendingRelease.aimAngle;
    hookSpin = aiPendingRelease.hook;
    syncControlReadout();
    resetBallOnApproach();

    aiPendingTimer = window.setTimeout(() => {
      aiPendingTimer = null;
      const rel = aiPendingRelease;
      aiPendingRelease = null;
      if (rel && match && !match.over && match.turn === 1) {
        launchRoll(rel);
      }
    }, 950);
  };

  const startMatch = (sel: MatchSelection) => {
    if (aiPendingTimer !== null) {
      window.clearTimeout(aiPendingTimer);
      aiPendingTimer = null;
    }
    activeSim = null;
    sweepAnim = null;
    setPowerUi(0);
    audio.setBed(0);

    const foe = sel.foe !== 'friend' && sel.foe !== 'solo' ? regularById(sel.foe) : null;
    const isFriend = sel.foe === 'friend';
    const isTwoPlayer = !!foe || isFriend;
    const mode = (sel.mode as BowlingMode) || 'tenframe';
    const maxFrames = mode === 'fiveframe' ? 5 : 10;

    let challenge: ChallengeState | null = null;
    let initialStanding = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    if (sel.challengeId) {
      if (sel.challengeId === 'split-710') {
        challenge = { id: 'split-710', attempt: 0, maxAttempts: 3, successes: 0, streak: 0, bestStreak: 0, leaves: [[7, 10], [7, 10], [7, 10]] };
        initialStanding = [7, 10];
      } else if (sel.challengeId === 'turkey-streak') {
        challenge = { id: 'turkey-streak', attempt: 0, maxAttempts: 5, successes: 0, streak: 0, bestStreak: 0, leaves: [] };
      } else if (sel.challengeId === 'bucket-spare') {
        challenge = {
          id: 'bucket-spare',
          attempt: 0,
          maxAttempts: 3,
          successes: 0,
          streak: 0,
          bestStreak: 0,
          leaves: [
            [2, 4, 5, 8],
            [3, 6, 10],
            [4, 7, 8],
          ],
        };
        initialStanding = [2, 4, 5, 8];
      }
    }

    match = {
      mode: challenge ? 'tenframe' : mode,
      maxFrames,
      foe: challenge || mode === 'derby' ? null : foe,
      isTwoPlayer: challenge || mode === 'derby' ? false : isTwoPlayer,
      isFriend: challenge || mode === 'derby' ? false : isFriend,
      names: ['You', foe ? foe.shortName : isFriend ? 'Player 2' : 'Solo'],
      rolls: [[], []],
      boards: [scoreFrames([], maxFrames), scoreFrames([], maxFrames)],
      turn: 0,
      standingIds: [...initialStanding],
      derbyRollsLeft: 10,
      derbyScore: 0,
      derbyStrikes: 0,
      challenge,
      over: false,
    };

    restingPins = createPinRack(initialStanding);
    alley.updatePins(restingPins);
    alley.setSweepProgress(0);

    // Preset bowler to a smart pocket line
    startX = challenge?.id === 'split-710' ? -0.28 : POCKET_STRIKE_RELEASE.startX;
    aimAngle = challenge?.id === 'split-710' ? 0.042 : POCKET_STRIKE_RELEASE.aimAngle;
    hookSpin = challenge?.id === 'split-710' ? 0.0 : POCKET_STRIKE_RELEASE.hook;
    syncControlReadout();
    resetBallOnApproach();

    dock.hidden = false;
    refreshScoreboards();

    if (challenge) {
      const spec = CHALLENGES.find((c) => c.id === challenge!.id)!;
      hud.setNote(`${spec.title}: ${spec.tip}`, 5500);
    } else if (mode === 'derby') {
      hud.setNote('Strike Derby: 10 fresh racks! Pull power meter or flick upward to roll.', 4200);
    } else {
      hud.setNote('Slide stance, dial Hook Spin, then pull Power Meter or flick upward to roll!', 4200);
    }
  };

  const launchRoll = (rel: BowlingRelease) => {
    if (!match || activeSim || sweepAnim) return;
    audio.wake();
    activeSim = createBowlingSim(rel, match.standingIds);
    alley.updateAimRibbon([], false);
    setPowerUi(0);
    audio.setBed(0.55, 220);
  };

  const finishRoll = (sim: BowlingSim) => {
    audio.setBed(0);
    if (!match) return;
    const m = match;

    const startSet = new Set(m.standingIds);
    const remainingIds: number[] = [];
    let knocked = 0;
    for (const p of sim.pins) {
      if (!startSet.has(p.id)) continue;
      if (p.fallen || p.inPit || p.tiltAngle > 0.44) knocked += 1;
      else remainingIds.push(p.id);
    }
    restingPins = sim.pins;

    // ---- Challenge Resolution ----
    if (m.challenge) {
      const ch = m.challenge;
      ch.attempt += 1;
      const clearedAll = remainingIds.length === 0;

      if (ch.id === 'turkey-streak') {
        if (knocked === 10) {
          ch.streak += 1;
          ch.bestStreak = Math.max(ch.bestStreak, ch.streak);
          ch.successes += 1;
          alley.triggerCelebration(true);
          audio.fanfare(true);
          audio.play('cheer', 0.85);
          hud.setNote(ch.streak >= 3 ? 'TURKEY!! Three strikes in a row!' : ch.streak === 2 ? 'DOUBLE! One more for a Turkey!' : 'STRIKE!', 3000);
        } else {
          ch.streak = 0;
          hud.setNote(`${knocked} pins — streak reset. ${ch.maxAttempts - ch.attempt} tries left.`, 2600);
        }
      } else if (ch.id === 'split-710') {
        if (clearedAll) {
          ch.successes = 3;
          alley.triggerCelebration(true);
          audio.fanfare(true);
          audio.play('cheer', 1.0);
          hud.setNote('UNBELIEVABLE!! 7-10 SPLIT CONVERTED!', 3800);
        } else {
          if (knocked > 0) ch.successes = Math.max(ch.successes, 1);
          hud.setNote(knocked > 0 ? `Picked 1 pin! ${ch.maxAttempts - ch.attempt} tries left.` : `Missed — ${ch.maxAttempts - ch.attempt} tries left.`, 2600);
        }
      } else {
        // bucket-spare
        if (clearedAll) {
          ch.successes += 1;
          alley.triggerCelebration(false);
          audio.play('chime', 0.9);
          hud.setNote('SPARE CONVERTED! Clean pick-up!', 2800);
        } else {
          hud.setNote(`${remainingIds.length} pin${remainingIds.length === 1 ? '' : 's'} left standing.`, 2600);
        }
      }

      const done =
        ch.attempt >= ch.maxAttempts ||
        (ch.id === 'turkey-streak' && ch.bestStreak >= 3) ||
        (ch.id === 'split-710' && clearedAll);

      refreshScoreboards();
      if (done) {
        m.over = true;
        const stars = (
          ch.id === 'turkey-streak'
            ? Math.min(3, ch.bestStreak)
            : ch.id === 'split-710'
              ? clearedAll
                ? 3
                : ch.successes >= 1
                  ? 1
                  : 0
              : Math.min(3, ch.successes)
        ) as 0 | 1 | 2 | 3;
        recordChallengeStars(GAME_KEY, ch.id, stars);
        const spec = CHALLENGES.find((c) => c.id === ch.id)!;
        window.setTimeout(() => {
          hud.showMatchOver({
            title: stars === 3 ? `${spec.title} Mastered!` : `${spec.title} Complete`,
            subtitle: stars > 0 ? `Earned ${stars} / 3 ★ toward your Club Locker.` : 'Give it another go — check the tip and try again!',
            leftName: 'Result',
            leftScore: ch.id === 'turkey-streak' ? ch.bestStreak : ch.successes,
            rightName: 'Target',
            rightScore: 3,
            starsEarned: stars,
            onAgain: () => startMatch({ mode: 'tenframe', foe: 'solo', target: 1, challengeId: ch.id }),
            onMenu: () => hud.openSetup(false),
          });
        }, 1050);
        return;
      }

      const nextRack =
        ch.id === 'turkey-streak'
          ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
          : ch.leaves[Math.min(ch.attempt, ch.leaves.length - 1)] ?? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      m.standingIds = [...nextRack];
      startSweepToPins(nextRack, () => {
        resetBallOnApproach();
      });
      return;
    }

    // ---- Strike Derby Mode ----
    if (m.mode === 'derby') {
      m.derbyRollsLeft -= 1;
      const isStrike = knocked === 10;
      const bonus = isStrike ? 20 : knocked;
      m.derbyScore += bonus;
      if (isStrike) {
        m.derbyStrikes += 1;
        alley.triggerCelebration(true);
        audio.fanfare(true);
        audio.play('cheer', 0.8);
        hud.setNote('STRIKE! +20 Derby Points!', 2600);
      } else {
        hud.setNote(`${knocked} pins! ${m.derbyRollsLeft} rolls left.`, 2400);
      }
      refreshScoreboards();
      if (m.derbyRollsLeft <= 0) {
        m.over = true;
        recordResult(GAME_KEY, null, true, m.derbyScore);
        window.setTimeout(() => {
          hud.showMatchOver({
            title: 'Strike Derby Complete!',
            subtitle: `${m.derbyStrikes} strikes in 10 racks at Blue Lantern Lanes.`,
            leftName: 'Derby Score',
            leftScore: m.derbyScore,
            rightName: 'Strikes',
            rightScore: m.derbyStrikes,
            onAgain: () => startMatch({ mode: 'derby', foe: 'solo', target: 1 }),
            onMenu: () => hud.openSetup(false),
          });
        }, 900);
        return;
      }
      m.standingIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      startSweepToPins(m.standingIds, () => resetBallOnApproach());
      return;
    }

    // ---- Standard 10-Frame / 5-Frame Official Bowling Progression ----
    const side = m.turn;
    const prevBoard = m.boards[side];
    const prevFrameIdx = prevBoard.currentFrame;
    const wasFullRack = m.standingIds.length === 10;

    m.rolls[side].push(knocked);
    const nextBoard = scoreFrames(m.rolls[side], m.maxFrames);
    m.boards[side] = nextBoard;

    // Feedback callouts & celebratory effects
    const shooter = m.names[side];
    if (sim.ball.inGutter) {
      hud.setNote(`${shooter}: Gutter ball!`, 2400);
    } else if (wasFullRack && knocked === 10) {
      alley.triggerCelebration(true);
      audio.fanfare(true);
      audio.play('cheer', 0.85);
      hud.setNote(`${shooter}: STRIKE!!`, 2800);
    } else if (!wasFullRack && remainingIds.length === 0) {
      alley.triggerCelebration(false);
      audio.play('chime', 0.92);
      hud.setNote(`${shooter}: SPARE! Clean pickup!`, 2600);
    } else {
      hud.setNote(`${shooter}: ${knocked} pin${knocked === 1 ? '' : 's'} knocked.`, 2200);
    }

    // Determine whether this player's frame just finished
    const finishedFrame = nextBoard.isGameOver || nextBoard.currentFrame > prevFrameIdx;
    const bothDone = m.boards[0].isGameOver && (!m.isTwoPlayer || m.boards[1].isGameOver);

    if (bothDone) {
      m.over = true;
      refreshScoreboards();
      const s0 = m.boards[0].totalScore;
      const s1 = m.boards[1].totalScore;
      const won = !m.isTwoPlayer || s0 >= s1;
      recordResult(GAME_KEY, m.foe?.id ?? null, won, s0);
      if (won) audio.fanfare(true);
      window.setTimeout(() => {
        const title = !m.isTwoPlayer
          ? s0 === 300
            ? 'PERFECT 300 GAME!!'
            : `Series Complete · ${s0}`
          : s0 > s1
            ? `${m.names[0]} Wins!`
            : s1 > s0
              ? `${m.names[1]} Wins!`
              : 'Tie Game!';
        hud.showMatchOver({
          title,
          subtitle: m.foe
            ? won
              ? `You took the lane against ${m.foe.name}!`
              : `${m.foe.name} edged you out on Lane 02.`
            : `Final ${m.maxFrames}-frame score at Blue Lantern Lanes.`,
          leftName: m.names[0],
          leftScore: s0,
          rightName: m.isTwoPlayer ? m.names[1] : 'Max',
          rightScore: m.isTwoPlayer ? s1 : m.maxFrames * 30,
          stats: [
            ['Strikes', m.boards[0].frames.filter((f) => f.isStrike).length],
            ['Spares', m.boards[0].frames.filter((f) => f.isSpare).length],
          ],
          onAgain: () =>
            startMatch({
              mode: m.mode,
              foe: m.foe ? m.foe.id : m.isFriend ? 'friend' : 'solo',
              target: 1,
            }),
          onMenu: () => hud.openSetup(false),
        });
      }, 1050);
      return;
    }

    let nextStanding: number[];
    if (finishedFrame && m.isTwoPlayer) {
      const other: 0 | 1 = side === 0 ? 1 : 0;
      if (!m.boards[other].isGameOver) {
        m.turn = other;
      }
      nextStanding = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    } else if (nextBoard.needsFullReset) {
      nextStanding = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    } else {
      nextStanding = remainingIds;
    }

    m.standingIds = nextStanding;
    refreshScoreboards();

    startSweepToPins(nextStanding, () => {
      if (m.foe && m.turn === 1) {
        scheduleAiRoll();
      } else {
        resetBallOnApproach();
        if (m.isFriend && finishedFrame) {
          hud.setNote(`${m.names[m.turn]}'s frame!`, 2400);
        }
      }
    });
  };

  // ---- Input Bindings: Sliders, Power Meter Drag, Direct Lane Flick/Aim, & Keyboard ----
  rngStance.addEventListener('input', () => {
    if (!isHumanTurn()) return;
    startX = Number(rngStance.value) / 100;
    syncControlReadout();
    resetBallOnApproach();
  });
  rngAim.addEventListener('input', () => {
    if (!isHumanTurn()) return;
    aimAngle = ((Number(rngAim.value) / 10) * Math.PI) / 180;
    syncControlReadout();
  });
  rngHook.addEventListener('input', () => {
    if (!isHumanTurn()) return;
    hookSpin = Number(rngHook.value) / 100;
    syncControlReadout();
  });

  // Vertical Power Meter: pull down & release to roll
  let meterDrag: { id: number; y0: number } | null = null;
  powerMeter.addEventListener('pointerdown', (e) => {
    if (!isHumanTurn()) return;
    audio.wake();
    meterDrag = { id: e.pointerId, y0: e.clientY };
    powerMeter.setPointerCapture(e.pointerId);
    setPowerUi(0.18);
  });
  powerMeter.addEventListener('pointermove', (e) => {
    if (!meterDrag || meterDrag.id !== e.pointerId) return;
    const rect = powerMeter.getBoundingClientRect();
    const pull = Math.max(0.08, Math.min(1, (e.clientY - rect.top) / Math.max(80, rect.height)));
    setPowerUi(pull);
  });
  const endMeterDrag = (e: PointerEvent) => {
    if (!meterDrag || meterDrag.id !== e.pointerId) return;
    meterDrag = null;
    if (power >= 0.08 && isHumanTurn()) {
      launchRoll({ startX, aimAngle, speed: powerToSpeed(power), hook: hookSpin });
    } else {
      setPowerUi(0);
    }
  };
  powerMeter.addEventListener('pointerup', endMeterDrag);
  powerMeter.addEventListener('pointercancel', () => {
    meterDrag = null;
    setPowerUi(0);
  });

  // Direct Canvas Interaction: drag horizontally to aim/shift stance, OR flick upward to roll!
  let laneDrag: {
    id: number;
    x0: number;
    y0: number;
    t0: number;
    startAim: number;
    startStance: number;
    isApproachZone: boolean;
  } | null = null;

  venue.canvas.addEventListener('pointerdown', (e) => {
    if (!isHumanTurn()) return;
    audio.wake();
    laneDrag = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      t0: performance.now(),
      startAim: aimAngle,
      startStance: startX,
      isApproachZone: e.clientY > window.innerHeight * 0.68,
    };
    venue.canvas.setPointerCapture(e.pointerId);
  });

  venue.canvas.addEventListener('pointermove', (e) => {
    if (!laneDrag || laneDrag.id !== e.pointerId || !isHumanTurn()) return;
    const dx = e.clientX - laneDrag.x0;
    const dy = laneDrag.y0 - e.clientY; // positive = dragging upward to throw

    if (dy > 28) {
      // Preview flick power!
      setPowerUi(Math.min(1, dy / 220));
    } else {
      setPowerUi(0);
      if (laneDrag.isApproachZone) {
        startX = Math.max(-0.44, Math.min(0.44, laneDrag.startStance + dx * 0.0022));
        resetBallOnApproach();
      } else {
        aimAngle = Math.max(-0.11, Math.min(0.11, laneDrag.startAim + dx * 0.00038));
      }
      syncControlReadout();
    }
  });

  venue.canvas.addEventListener('pointerup', (e) => {
    if (!laneDrag || laneDrag.id !== e.pointerId) return;
    const dy = laneDrag.y0 - e.clientY;
    const dx = e.clientX - laneDrag.x0;
    const dtMs = Math.max(40, performance.now() - laneDrag.t0);
    laneDrag = null;

    // Crisp upward flick launches the bowling ball!
    if (dy > 62 && isHumanTurn()) {
      const flickVel = dy / dtMs; // px/ms
      const p = Math.max(0.25, Math.min(1, 0.22 + flickVel * 0.58 + (dy / 420) * 0.3));
      const flickAngle = Math.max(-0.11, Math.min(0.11, aimAngle + (dx / Math.max(120, dy)) * 0.045));
      aimAngle = flickAngle;
      syncControlReadout();
      launchRoll({ startX, aimAngle, speed: powerToSpeed(p), hook: hookSpin });
    } else {
      setPowerUi(0);
    }
  });

  // Keyboard support: A/D stance, Q/E aim, Z/C hook, Space hold-and-release roll
  const keys = new Set<string>();
  window.addEventListener('keydown', (e) => {
    if (hud.modalOpen) return;
    keys.add(e.code);
    if (e.code === 'Space' && isHumanTurn() && !spaceCharging) {
      e.preventDefault();
      audio.wake();
      spaceCharging = true;
      spaceDir = 1;
      setPowerUi(0.15);
    }
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'Space' && spaceCharging) {
      e.preventDefault();
      spaceCharging = false;
      if (isHumanTurn() && power > 0.08) {
        launchRoll({ startX, aimAngle, speed: powerToSpeed(power), hook: hookSpin });
      } else {
        setPowerUi(0);
      }
    }
  });

  // ---- Dynamic Camera Rig ----
  const camPos = new THREE.Vector3(0, 1.38, 3.35);
  const camLook = new THREE.Vector3(0, 0.22, -10.0);
  const targetPos = new THREE.Vector3();
  const targetLook = new THREE.Vector3();
  venue.camera.position.copy(camPos);
  venue.camera.lookAt(camLook);

  // ---- Main 60 FPS Render & Physics Loop ----
  let lastNow = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    // Keyboard continuous adjustments
    if (isHumanTurn()) {
      let moved = false;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) {
        startX = Math.max(-0.44, startX - 0.55 * rawDt);
        moved = true;
      }
      if (keys.has('KeyD') || keys.has('ArrowRight')) {
        startX = Math.min(0.44, startX + 0.55 * rawDt);
        moved = true;
      }
      if (keys.has('KeyQ')) {
        aimAngle = Math.max(-0.11, aimAngle - 0.14 * rawDt);
        moved = true;
      }
      if (keys.has('KeyE')) {
        aimAngle = Math.min(0.11, aimAngle + 0.14 * rawDt);
        moved = true;
      }
      if (keys.has('KeyZ')) {
        hookSpin = Math.max(-1, hookSpin - 1.2 * rawDt);
        moved = true;
      }
      if (keys.has('KeyC')) {
        hookSpin = Math.min(1, hookSpin + 1.2 * rawDt);
        moved = true;
      }
      if (moved) {
        syncControlReadout();
        resetBallOnApproach();
      }
      if (spaceCharging) {
        let next = power + spaceDir * 1.15 * rawDt;
        if (next >= 1) {
          next = 1;
          spaceDir = -1;
        } else if (next <= 0.15) {
          next = 0.15;
          spaceDir = 1;
        }
        setPowerUi(next);
      }
    }

    // Step active roll physics + trigger crisp spatial sounds
    if (activeSim) {
      const evs = stepBowlingSim(activeSim, rawDt);
      for (const ev of evs) {
        const pan = Math.max(-0.85, Math.min(0.85, ev.x * 1.3));
        if (ev.kind === 'pinHit') audio.play('pinHit', ev.intensity, pan);
        else if (ev.kind === 'pinScatter') audio.play('pinScatter', ev.intensity * 0.9, pan);
        else if (ev.kind === 'gutter') audio.play('gutterThud', ev.intensity, pan);
        else if (ev.kind === 'kickback') audio.play('pinHit', ev.intensity * 0.7, pan, 0.85);
      }
      alley.updateBall(activeSim.ball);
      alley.updatePins(activeSim.pins);

      const spd = Math.hypot(activeSim.ball.vx, activeSim.ball.vz);
      if (activeSim.ball.inPit) {
        audio.setBed(0);
      } else {
        const cutoff = activeSim.ball.phase === 'hook' ? 320 : activeSim.ball.inGutter ? 160 : 210;
        audio.setBed(Math.min(1, spd / 10) * 0.75, cutoff);
      }

      if (activeSim.settled) {
        const finished = activeSim;
        activeSim = null;
        finishRoll(finished);
      }
    } else if (sweepAnim) {
      sweepAnim.t += rawDt;
      const p = Math.min(1, sweepAnim.t / sweepAnim.dur);
      alley.setSweepProgress(p);
      // Mid-sweep: swap cleared/fresh pin rack cleanly behind the descending bar
      if (p >= 0.62 && restingPins.filter((x) => x.active && !x.fallen).length !== sweepAnim.nextPins.length) {
        restingPins = createPinRack(sweepAnim.nextPins);
        alley.updatePins(restingPins);
      }
      if (p >= 1) {
        const done = sweepAnim.onDone;
        restingPins = createPinRack(sweepAnim.nextPins);
        alley.updatePins(restingPins);
        alley.setSweepProgress(0);
        sweepAnim = null;
        done();
      }
    } else if (isHumanTurn()) {
      const previewSpeed = power > 0.08 ? powerToSpeed(power) : 8.2;
      const pts = computeBowlingPreviewPath({ startX, aimAngle, speed: previewSpeed, hook: hookSpin });
      alley.updateAimRibbon(pts, true);
    } else {
      alley.updateAimRibbon([], false);
    }

    alley.stepVisuals(rawDt);

    // ---- Camera Framing ----
    const mode = CAMERA_MODES[camIndex];
    const tall = window.innerWidth < window.innerHeight;
    if (mode === 'pin deck') {
      targetPos.set(0.72, 0.92, -14.2);
      targetLook.set(0, 0.24, -18.55);
    } else if (activeSim) {
      const bz = activeSim.ball.z;
      const bx = activeSim.ball.x;
      if (mode === 'follow') {
        targetPos.set(bx * 0.55, 0.68, Math.max(-13.8, bz + 2.85));
        targetLook.set(bx * 0.35, 0.22, Math.min(-18.6, bz - 5.5));
      } else {
        // Dynamic cinematic follow-cam gliding cleanly behind the curving ball into the pin crash
        targetPos.set(bx * 0.42, tall ? 1.35 : 1.12, Math.max(-12.6, bz + (tall ? 4.4 : 3.7)));
        targetLook.set(bx * 0.22, 0.26, Math.min(-18.6, bz - 7.5));
      }
    } else if (sweepAnim) {
      targetPos.set(0.32, 1.05, -13.4);
      targetLook.set(0, 0.35, -18.4);
    } else {
      // Approach stance camera (smoothly follows stance lateral shift)
      targetPos.set(startX * 0.65, tall ? 1.56 : 1.32, tall ? 3.55 : 2.95);
      targetLook.set(startX * 0.3 + Math.sin(aimAngle) * 2.2, 0.28, -11.8);
    }

    const lerpRate = activeSim ? 5.2 : 4.2;
    const k = 1 - Math.exp(-rawDt * lerpRate);
    camPos.lerp(targetPos, k);
    camLook.lerp(targetLook, k);
    venue.camera.position.copy(camPos);
    venue.camera.lookAt(camLook);

    venue.render();
  };

  // Expose debug / automated screenshot & verification hook
  (window as unknown as { __bowling?: unknown }).__bowling = {
    state: () => ({
      camera: CAMERA_MODES[camIndex],
      startX,
      aimAngle,
      hookSpin,
      power,
      rolling: !!activeSim,
      sweeping: !!sweepAnim,
      match: match
        ? {
            mode: match.mode,
            turn: match.turn,
            standingIds: match.standingIds,
            scores: [match.boards[0].totalScore, match.boards[1].totalScore],
            over: match.over,
          }
        : null,
    }),
    startQuickMatch: (foe: MatchSelection['foe'] = 'junie', mode: BowlingMode = 'tenframe') => {
      hud.closeModal();
      startMatch({ mode, foe, target: 1 });
    },
    setChallenge: (id: string) => {
      hud.closeModal();
      startMatch({ mode: 'tenframe', foe: 'solo', target: 1, challengeId: id });
    },
    roll: (opts?: Partial<BowlingRelease>) => {
      if (!match) startMatch({ mode: 'tenframe', foe: 'solo', target: 1 });
      hud.closeModal();
      const rel: BowlingRelease = {
        startX: opts?.startX ?? startX,
        aimAngle: opts?.aimAngle ?? aimAngle,
        speed: opts?.speed ?? 8.35,
        hook: opts?.hook ?? hookSpin,
      };
      startX = rel.startX;
      aimAngle = rel.aimAngle;
      hookSpin = rel.hook;
      syncControlReadout();
      launchRoll(rel);
    },
    setCamera: (idx: number) => {
      camIndex = ((idx % CAMERA_MODES.length) + CAMERA_MODES.length) % CAMERA_MODES.length;
    },
    getScore: () => (match ? [match.boards[0].totalScore, match.boards[1].totalScore] : [0, 0]),
  };

  // Initialize attractive attract-mode alley view behind setup modal
  alley.updatePins(restingPins);
  alley.updateOverheadScoreboard(
    [
      { name: 'YOU', board: scoreFrames([]), active: true },
      { name: 'JUNIE', board: scoreFrames([]), active: false },
    ],
    'BLUE LANTERN LANES · LANE 02',
  );
  syncControlReadout();
  resetBallOnApproach();

  hud.ready();
  hud.openSetup(false);
  requestAnimationFrame(frame);
}

void boot();
