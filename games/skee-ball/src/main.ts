// Blue Lantern Skee-Ball — 3D Vintage Mahogany & Brass Skee-Ball inside the Blue Lantern Parlor.
// Features curved maple ramp physics, side-rail bank shots, concentric brass rings + corner 100s,
// Classic 9-Ball, 60-Second Arcade Blitz, High-Roller Shootout, 3 skill challenges, 6 locker finishes, and 4 Club Regulars.

import * as THREE from 'three';
import '../../../playkit/tabletop/parlorKit/hud.css';
import {
  SKEE_LANE,
  applySkeeScore,
  chooseAiSkeeThrow,
  computeSkeePreviewPath,
  createSkeeMatch,
  createSkeeSim,
  solveSkeeThrowForPocket,
  stepSkeeSim,
  type SkeeMatchState,
  type SkeeMode,
  type SkeeSim,
  type SkeeThrow,
} from '../../../playkit/physics/skeeBall';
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
  createSkeeAlley,
  type SkeeAlleyHandle,
  type SkeeBallFinishId,
  type SkeeCabinetFinishId,
} from './alley3d';

const GAME_KEY = 'skee-ball';

const CHALLENGES: ChallengeSpec[] = [
  {
    id: 'club-100',
    title: 'The 100 Club',
    goal: 'Sink 3 corner 100-point shots out of 9 balls (1★ = 1 · 2★ = 2 · 3★ = 3).',
    tip: 'Slide near the edge (±20 cm), aim straight at the corner cup, and flick around 82% power!',
  },
  {
    id: 'bank-wizard',
    title: 'Bank Shot Wizard',
    goal: 'Score 3 bank shots off the brass side rails into 30+ point pockets in 9 balls.',
    tip: 'Stand opposite your target corner, angle sharply into the brass side rail, and fire firmly!',
  },
  {
    id: 'escalator',
    title: 'Perfect Escalator',
    goal: 'Climb the ladder in order within 9 balls: 20 → 30 → 40 → 50 → 100!',
    tip: 'Start with a gentle ~40% roll for 20, then build smoothly up to ~82% for the 100 finish.',
  },
];

const LOCKER_ITEMS: LockerItem[] = [
  {
    id: 'ball-maple',
    kind: 'ball',
    name: 'Turned Maple',
    about: 'Classic hand-turned vintage hard maple sphere.',
    swatchColor: '#d9aa6a',
    swatchAccent: '#8c5624',
    unlockedBy: () => true,
  },
  {
    id: 'ball-mahogany',
    kind: 'ball',
    name: 'Aged Mahogany',
    about: 'Glossy club mahogany stained sphere.',
    swatchColor: '#662016',
    swatchAccent: '#a8482e',
    needText: 'Play 1 match',
    unlockedBy: (p) => p.played >= 1 || totalWins(p) >= 1,
  },
  {
    id: 'ball-ivory',
    kind: 'ball',
    name: 'Club Ivory',
    about: 'Antique cream ivory resin with inlaid gold band.',
    swatchColor: '#eee5d1',
    swatchAccent: '#c99a3c',
    needText: 'Earn 3 ★ in Challenges',
    unlockedBy: (p) => totalStars(p) >= 3,
  },
  {
    id: 'ball-gold',
    kind: 'ball',
    name: 'Gilded Brass',
    about: 'Solid brushed brass house-champion sphere.',
    swatchColor: '#b38224',
    swatchAccent: '#ffe38c',
    needText: 'Score 420+ or beat Deacon',
    unlockedBy: (p) => p.bestScore >= 420 || (p.wins.deacon ?? 0) >= 1,
  },
  {
    id: 'cab-burgundy',
    kind: 'cabinet',
    name: 'Lantern Burgundy',
    about: 'Classic vintage burgundy & cream Art Deco target board.',
    swatchColor: '#58131d',
    swatchAccent: '#f2e4ca',
    unlockedBy: () => true,
  },
  {
    id: 'cab-emerald',
    kind: 'cabinet',
    name: 'Emerald Deco',
    about: 'Rich emerald parlor velvet & gleaming brass rings.',
    swatchColor: '#0d3f31',
    swatchAccent: '#e8bd62',
    needText: 'Win 3 matches or earn 6 ★',
    unlockedBy: (p) => totalWins(p) >= 3 || totalStars(p) >= 6,
  },
];

// Inject sleek Skee-Ball bottom approach dock styles (consistent with ParlorKit HUD)
const style = document.createElement('style');
style.textContent = `
.skee-dock {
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
.skee-dock[hidden] { display: none; }
.skee-ctrl {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 118px;
}
.skee-ctrl label {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #cfc7b4;
}
.skee-ctrl label b { color: #f2c94c; font-variant-numeric: tabular-nums; }
.skee-ctrl input[type="range"] {
  -webkit-appearance: none;
  appearance: none;
  width: 128px;
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.16);
  outline: none;
  cursor: pointer;
}
.skee-ctrl input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #f2c94c;
  border: 2px solid #1b1404;
  cursor: grab;
}
.skee-pill-row {
  position: absolute;
  left: 50%;
  top: calc(max(12px, env(safe-area-inset-top)) + 66px);
  transform: translateX(-50%);
  display: flex;
  gap: 6px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(10, 12, 18, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(10px);
  font-size: 12.5px;
  font-weight: 700;
  color: #e8e0cf;
  pointer-events: none;
  z-index: 2;
}
.skee-pill-row[hidden] { display: none; }
.skee-pill-row b { color: #f2c94c; }
.skee-note-lift { bottom: calc(max(14px, env(safe-area-inset-bottom)) + 74px) !important; }
@media (max-width: 760px) {
  .skee-dock { gap: 8px; padding: 8px 12px; left: 10px; right: 74px; transform: none; max-width: none; justify-content: space-between; }
  .skee-ctrl { min-width: 82px; flex: 1; }
  .skee-ctrl input[type="range"] { width: 100%; }
  .skee-pill-row { top: calc(max(12px, env(safe-area-inset-top)) + 112px); font-size: 11.5px; }
}
`;
document.head.append(style);

const CAMERA_MODES = ['lane', 'follow', 'rings'] as const;
const ESCALATOR_LADDER = [20, 30, 40, 50, 100] as const;

interface SkeeChallengeState {
  id: string;
  ballsLeft: number;
  hits: number;
  ladderIdx: number;
}

interface ActiveSession {
  match: SkeeMatchState;
  foe: ClubRegular | null;
  isFriend: boolean;
  names: [string, string];
  seriesTarget: number;
  seriesWins: [number, number];
  blitzRemainingSec: number;
  blitzTargetScore: number;
  tickets: number;
  challenge: SkeeChallengeState | null;
  lastCallout: string;
}

async function boot(): Promise<void> {
  const host = document.getElementById('app')!;
  const audio = new ParlorAudio();
  const alley: SkeeAlleyHandle = await createSkeeAlley(host);
  const { venue } = alley;

  const applyEquipped = () => {
    const prog = loadProgress(GAME_KEY);
    const ballId = (prog.worn.ball as SkeeBallFinishId | undefined) ?? 'ball-maple';
    const cabId = (prog.worn.cabinet as SkeeCabinetFinishId | undefined) ?? 'cab-burgundy';
    alley.setBallFinish(ballId);
    alley.setCabinetFinish(cabId);
  };
  applyEquipped();

  let camIndex = 0;
  let session: ActiveSession | null = null;
  let activeSim: SkeeSim | null = null;
  let aiTimer: number | null = null;
  let reloadTimer: number | null = null;

  // Player throw controls
  let startX = 0;
  let aimAngle = 0;
  let power = 0;
  let spaceCharging = false;
  let spaceDir = 1;

  // Build Power Meter + Bottom Lateral/Aim Dock + Top Status Ribbon
  const powerMeter = document.createElement('div');
  powerMeter.className = 'power-meter';
  powerMeter.setAttribute('role', 'slider');
  powerMeter.setAttribute('aria-label', 'Pull down and release to roll');
  powerMeter.innerHTML = '<i></i><b>ROLL</b>';

  const statusPill = document.createElement('div');
  statusPill.className = 'skee-pill-row';
  statusPill.hidden = true;

  const dock = document.createElement('div');
  dock.className = 'skee-dock';
  dock.hidden = true;
  dock.innerHTML = `
    <div class="skee-ctrl">
      <label><span>Position</span><b id="val-pos">CTR</b></label>
      <input id="rng-pos" type="range" min="-24" max="24" step="1" value="0" />
    </div>
    <div class="skee-ctrl">
      <label><span>Aim Angle</span><b id="val-ang">0.0°</b></label>
      <input id="rng-ang" type="range" min="-180" max="180" step="2" value="0" />
    </div>
  `;
  host.append(statusPill, dock, powerMeter);

  const rngPos = dock.querySelector<HTMLInputElement>('#rng-pos')!;
  const rngAng = dock.querySelector<HTMLInputElement>('#rng-ang')!;
  const valPos = dock.querySelector<HTMLElement>('#val-pos')!;
  const valAng = dock.querySelector<HTMLElement>('#val-ang')!;
  const powerBadge = powerMeter.querySelector<HTMLElement>('b')!;

  const syncReadout = () => {
    rngPos.value = String(Math.round(startX * 100));
    rngAng.value = String(Math.round(((aimAngle * 180) / Math.PI) * 10));
    const cm = Math.round(startX * 100);
    valPos.textContent = cm === 0 ? 'CTR' : cm > 0 ? `R ${cm}` : `L ${Math.abs(cm)}`;
    const deg = ((aimAngle * 180) / Math.PI).toFixed(1);
    valAng.textContent = `${Number(deg) > 0 ? '+' : ''}${deg}°`;
  };

  const setPowerUi = (p: number) => {
    power = Math.max(0, Math.min(1, p));
    powerMeter.style.setProperty('--p', power.toFixed(3));
    powerBadge.textContent = power > 0.04 ? `${Math.round(power * 100)}` : 'ROLL';
  };

  // Map 0..1 power smoothly across 20 (3.4) -> 30 (4.1) -> 40 (4.7) -> 50 (5.25) -> 100 (5.8) -> backboard (6.8 m/s)
  const powerToSpeed = (p: number): number => 2.75 + Math.max(0.05, Math.min(1, p)) * 3.85;

  const hud = new ParlorHud(
    host,
    {
      gameKey: GAME_KEY,
      title: 'Blue Lantern Skee-Ball',
      subtitle: 'Handcrafted mahogany lane · Flick up the maple ramp and bank into the 100 cups.',
      modes: [
        { id: 'classic', label: 'Classic 9-Ball' },
        { id: 'blitz', label: '60s Arcade Blitz' },
        { id: 'highroller', label: 'High-Roller (2× 100s)' },
      ],
      defaultMode: 'classic',
      targetOptions: [
        { value: 1, label: '1 Game' },
        { value: 2, label: 'Best of 3' },
      ],
      defaultTarget: 1,
      allowLocalTwoPlayer: true,
      controlsHelp: [
        ['Position & Aim', 'Slide horizontally with A / D (← / →) or drag the bottom Position & Aim sliders.'],
        ['Flick to Launch', 'Swipe/flick upward directly on the cork lane (touch or mouse), pull & release the right Power Meter, or hold Space!'],
        ['Bank Shots', 'Angle cleanly into the gleaming brass side rails to ricochet straight into the elevated corner 100 pockets!'],
        ['Camera', 'Toggle View between Lane, Follow Cam, and Close-Up Rings.'],
      ],
      rulesHelp: [
        'Concentric center pockets score 10 (outer apron), 20, 30, 40, and 50 (tight inner ring).',
        'Two elevated corner cups score 100 points each (worth 200 in High-Roller Shootout!).',
        'Classic 9-Ball Match alternates 3-ball frames against Blue Lantern regulars or a local friend.',
        '60-Second Arcade Blitz gives unlimited rapid-fire balls to rack up Club Tickets before the buzzer!',
      ],
      challenges: CHALLENGES,
      lockerItems: LOCKER_ITEMS,
      cameraLabels: [...CAMERA_MODES],
    },
    {
      onStart: (sel) => startSession(sel),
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
  hud.noteEl.classList.add('skee-note-lift');

  const isHumanTurn = (): boolean => {
    if (!session || session.match.isOver || activeSim || aiTimer !== null || reloadTimer !== null) return false;
    if (hud.modalOpen) return false;
    if (session.foe && session.match.turn === 1) return false;
    return true;
  };

  const resetBallOnLane = () => {
    alley.updateBall({
      x: startX,
      y: SKEE_LANE.ballRadius,
      z: SKEE_LANE.deckStartZ,
      rollAngle: 0,
    });
  };

  const refreshDisplays = () => {
    if (!session) return;
    const s = session;
    const m = s.match;

    if (s.challenge) {
      const ch = s.challenge;
      const spec = CHALLENGES.find((c) => c.id === ch.id)!;
      const goalVal = ch.id === 'escalator' ? ESCALATOR_LADDER.length : 3;
      const curVal = ch.id === 'escalator' ? ch.ladderIdx : ch.hits;
      hud.setScore({
        leftName: spec.title,
        leftSub: `${ch.ballsLeft} balls left`,
        leftScore: curVal,
        rightName: 'Goal',
        rightSub: ch.id === 'escalator' ? `Next: ${ESCALATOR_LADDER[Math.min(ch.ladderIdx, 4)]}` : 'Target',
        rightScore: goalVal,
        centerLabel: 'DRILL',
        activeSide: 0,
      });
      statusPill.hidden = false;
      statusPill.innerHTML =
        ch.id === 'escalator'
          ? `Next rung: <b>${ESCALATOR_LADDER[Math.min(ch.ladderIdx, 4)]} PTS</b> · Balls left: <b>${ch.ballsLeft}</b>`
          : `Hits: <b>${ch.hits} / 3</b> · Balls left: <b>${ch.ballsLeft}</b>`;
      alley.setBallsQueued(ch.ballsLeft);
      alley.updateMarquee(m.scores[0], `${Math.max(0, 9 - ch.ballsLeft)} / 9`, s.tickets, spec.title.toUpperCase());
      return;
    }

    if (m.mode === 'blitz') {
      const sec = Math.max(0, Math.ceil(s.blitzRemainingSec));
      const clockStr = `0:${String(sec).padStart(2, '0')}`;
      hud.setScore({
        leftName: 'You',
        leftSub: `${m.ballsThrown[0]} thrown · 🎟 ${s.tickets}`,
        leftScore: m.scores[0],
        rightName: s.foe ? `${s.foe.shortName} Pace` : 'Club Best',
        rightSub: s.foe ? 'Blitz Target' : '60s Record',
        rightScore: s.foe ? s.blitzTargetScore : Math.max(m.scores[0], loadProgress(GAME_KEY).bestScore),
        rightPortrait: s.foe?.portraitUrl,
        centerLabel: clockStr,
        activeSide: 0,
      });
      statusPill.hidden = false;
      statusPill.innerHTML = `BLITZ CLOCK: <b>${clockStr}</b> · Tickets: <b>${s.tickets}</b>`;
      alley.setBallsQueued(9);
      alley.updateMarquee(m.scores[0], clockStr, s.tickets, s.lastCallout || '60-SECOND ARCADE BLITZ');
      return;
    }

    const activeSide = m.turn;
    const rem0 = Math.max(0, m.ballsPerPlayer - m.ballsThrown[0]);
    const rem1 = Math.max(0, m.ballsPerPlayer - m.ballsThrown[1]);
    const activeThrown = Math.min(m.ballsPerPlayer, m.ballsThrown[activeSide] + (m.isOver ? 0 : 1));
    const ballLabel = `${activeThrown} / ${m.ballsPerPlayer}`;

    hud.setScore({
      leftName: s.names[0],
      leftSub: s.seriesTarget > 1 ? `Games: ${s.seriesWins[0]} · ${rem0} left` : `${rem0} balls left`,
      leftScore: m.scores[0],
      rightName: m.isTwoPlayer ? s.names[1] : 'Best',
      rightSub: m.isTwoPlayer
        ? s.seriesTarget > 1
          ? `Games: ${s.seriesWins[1]} · ${rem1} left`
          : `${rem1} balls left`
        : `🎟 ${s.tickets} Tickets`,
      rightScore: m.isTwoPlayer ? m.scores[1] : Math.max(m.scores[0], loadProgress(GAME_KEY).bestScore),
      rightPortrait: s.foe?.portraitUrl,
      centerLabel: m.mode === 'highroller' ? '2× 100s' : `BALL ${ballLabel}`,
      activeSide: m.isOver ? null : m.turn,
    });

    statusPill.hidden = false;
    statusPill.innerHTML =
      m.mode === 'highroller'
        ? `HIGH-ROLLER · Corner 100s = <b>200 PTS</b> · 🎟 <b>${s.tickets}</b>`
        : `${s.names[activeSide]}'s turn · Ball <b>${ballLabel}</b> · 🎟 <b>${s.tickets}</b>`;

    alley.setBallsQueued(activeSide === 0 ? rem0 : rem1);
    alley.updateMarquee(
      m.scores[activeSide],
      ballLabel,
      s.tickets,
      s.lastCallout || (m.mode === 'highroller' ? 'HIGH-ROLLER · 100s WORTH 200!' : 'BLUE LANTERN SKEE-BALL'),
    );
    venue.updateChalkboard(
      [s.names[0], m.isTwoPlayer ? s.names[1] : 'Best'],
      [m.scores[0], m.isTwoPlayer ? m.scores[1] : Math.max(m.scores[0], loadProgress(GAME_KEY).bestScore)],
      `🎟 ${s.tickets} Club Tickets`,
    );
  };

  const clearPendingTimers = () => {
    if (aiTimer !== null) {
      window.clearTimeout(aiTimer);
      aiTimer = null;
    }
    if (reloadTimer !== null) {
      window.clearTimeout(reloadTimer);
      reloadTimer = null;
    }
  };

  const scheduleAiThrow = () => {
    if (!session || !session.foe || session.match.turn !== 1 || session.match.isOver) return;
    const foe = session.foe;
    hud.setNote(`${foe.shortName} steps up to the mahogany rail…`, 1800);
    const shot = chooseAiSkeeThrow(
      { skill: foe.skill, errorSpread: foe.errorSpread, nerve: foe.nerve },
      session.match.mode,
    );
    startX = shot.startX;
    aimAngle = shot.aimAngle;
    syncReadout();
    resetBallOnLane();

    aiTimer = window.setTimeout(() => {
      aiTimer = null;
      if (session && !session.match.isOver && session.match.turn === 1) {
        launchThrow(shot);
      }
    }, 820);
  };

  const startSession = (sel: MatchSelection, keepSeriesWins?: [number, number]) => {
    clearPendingTimers();
    activeSim = null;
    setPowerUi(0);
    audio.setBed(0);

    const foe = sel.foe !== 'friend' && sel.foe !== 'solo' ? regularById(sel.foe) : null;
    const isFriend = sel.foe === 'friend';
    const mode = (sel.mode as SkeeMode) || 'classic';
    const challenge: SkeeChallengeState | null = sel.challengeId
      ? { id: sel.challengeId, ballsLeft: 9, hits: 0, ladderIdx: 0 }
      : null;

    const isTwoPlayer = !challenge && mode !== 'blitz' && (!!foe || isFriend);
    const match = createSkeeMatch(challenge ? 'classic' : mode, isTwoPlayer);

    const blitzTargetScore = foe ? Math.round(480 + foe.skill * 520) : 650;

    session = {
      match,
      foe: challenge ? null : foe,
      isFriend: challenge || mode === 'blitz' ? false : isFriend,
      names: ['You', foe ? foe.shortName : isFriend ? 'Player 2' : 'Solo'],
      seriesTarget: Math.max(1, sel.target || 1),
      seriesWins: keepSeriesWins ? [...keepSeriesWins] : [0, 0],
      blitzRemainingSec: 60,
      blitzTargetScore,
      tickets: 0,
      challenge,
      lastCallout: '',
    };

    startX = challenge?.id === 'club-100' ? 0.2 : challenge?.id === 'bank-wizard' ? -0.18 : 0;
    aimAngle = challenge?.id === 'bank-wizard' ? 0.21 : 0;
    syncReadout();
    resetBallOnLane();
    dock.hidden = false;
    refreshDisplays();

    if (challenge) {
      const spec = CHALLENGES.find((c) => c.id === challenge.id)!;
      hud.setNote(`${spec.title}: ${spec.tip}`, 5400);
    } else if (mode === 'blitz') {
      hud.setNote('60-Second Blitz! Flick upward rapidly on the cork lane to rack up tickets!', 4000);
    } else if (mode === 'highroller') {
      hud.setNote('High-Roller Shootout: 5 balls — corner 100 pockets pay DOUBLE (200 pts)!', 4200);
    } else {
      hud.setNote('Slide laterally, then flick upward on the lane or pull the Power Meter to launch!', 4200);
    }
  };

  const launchThrow = (shot: SkeeThrow) => {
    if (!session || activeSim) return;
    audio.wake();
    activeSim = createSkeeSim(shot);
    alley.updateAimArc([], false);
    setPowerUi(0);
    audio.setBed(0.45, 250);
  };

  const finishBlitz = () => {
    if (!session || session.match.isOver) return;
    session.match.isOver = true;
    clearPendingTimers();
    audio.setBed(0);
    audio.play('buzzer', 0.85);
    const s = session;
    const score = s.match.scores[0];
    const won = !s.foe || score >= s.blitzTargetScore;
    recordResult(GAME_KEY, s.foe?.id ?? null, won, score);
    if (won) audio.fanfare(true);
    refreshDisplays();

    hud.showMatchOver({
      title: won ? 'Blitz Victory!' : 'Time’s Up!',
      subtitle: s.foe
        ? won
          ? `You beat ${s.foe.name}'s 60-second blitz mark and earned ${s.tickets} Club Tickets!`
          : `${s.foe.name} held the blitz record at ${s.blitzTargetScore}.`
        : `You rolled ${s.match.ballsThrown[0]} balls and earned ${s.tickets} Golden Club Tickets!`,
      leftName: 'Your Blitz',
      leftScore: score,
      rightName: s.foe ? `${s.foe.shortName}` : 'Tickets',
      rightScore: s.foe ? s.blitzTargetScore : s.tickets,
      stats: [
        ['Balls Thrown', s.match.ballsThrown[0]],
        ['Golden Tickets', s.tickets],
      ],
      onAgain: () =>
        startSession({
          mode: 'blitz',
          foe: s.foe ? s.foe.id : 'solo',
          target: 1,
        }),
      onMenu: () => hud.openSetup(false),
    });
  };

  const finishThrow = (sim: SkeeSim) => {
    audio.setBed(0);
    if (!session) return;
    const s = session;
    const m = s.match;
    const pts = sim.scoredPoints;
    const pocketId = sim.scoredPocketId ?? '10';

    if (pts > 0) {
      alley.flashPocket(pocketId, pts);
      if (pts >= 100) {
        audio.fanfare(true);
        audio.play('cheer', 0.9);
      } else if (pts >= 50) {
        audio.fanfare(false);
      } else {
        audio.play('skeeScore', 0.78);
      }
    }

    // ---- Challenge Resolution ----
    if (s.challenge) {
      const ch = s.challenge;
      ch.ballsLeft -= 1;
      m.scores[0] += pts;
      s.tickets = Math.floor(m.scores[0] / 25);

      if (ch.id === 'club-100') {
        if (pts === 100) {
          ch.hits += 1;
          s.lastCallout = `CORNER 100!! (${ch.hits}/3)`;
          hud.setNote(`BULLSEYE 100!! ${ch.hits} / 3 sunk!`, 2600);
        } else {
          s.lastCallout = `${pts} PTS — AIM FOR CORNERS`;
          hud.setNote(`Landed in ${pts}. ${ch.ballsLeft} balls left.`, 2200);
        }
      } else if (ch.id === 'bank-wizard') {
        if (sim.banked && pts >= 30) {
          ch.hits += 1;
          s.lastCallout = `BANK SHOT ${pts}!! (${ch.hits}/3)`;
          hud.setNote(`SLICK BANK FOR ${pts}!! ${ch.hits} / 3 complete!`, 2600);
        } else {
          s.lastCallout = sim.banked ? `BANKED INTO ${pts} (NEED 30+)` : 'BANK OFF A BRASS RAIL!';
          hud.setNote(
            sim.banked ? `Banked into ${pts} (need 30+).` : `Direct ${pts} — bounce off a side brass rail first!`,
            2400,
          );
        }
      } else if (ch.id === 'escalator') {
        const needed = ESCALATOR_LADDER[ch.ladderIdx];
        if (pts === needed) {
          ch.ladderIdx += 1;
          ch.hits = ch.ladderIdx;
          s.lastCallout = `RUNG ${needed} CLEARED!`;
          hud.setNote(
            ch.ladderIdx >= ESCALATOR_LADDER.length
              ? 'PERFECT ESCALATOR COMPLETE!!'
              : `NAILED ${needed}! Next target: ${ESCALATOR_LADDER[ch.ladderIdx]}!`,
            2800,
          );
        } else {
          s.lastCallout = `HIT ${pts} — NEED ${needed}`;
          hud.setNote(`Hit ${pts}, still looking for ${needed}. ${ch.ballsLeft} balls left.`, 2200);
        }
      }

      const cleared =
        (ch.id === 'escalator' && ch.ladderIdx >= ESCALATOR_LADDER.length) ||
        (ch.id !== 'escalator' && ch.hits >= 3);

      refreshDisplays();
      if (cleared || ch.ballsLeft <= 0) {
        m.isOver = true;
        const stars = (
          ch.id === 'escalator'
            ? ch.ladderIdx >= 5
              ? 3
              : ch.ladderIdx >= 4
                ? 2
                : ch.ladderIdx >= 2
                  ? 1
                  : 0
            : Math.min(3, ch.hits)
        ) as 0 | 1 | 2 | 3;
        recordChallengeStars(GAME_KEY, ch.id, stars);
        const spec = CHALLENGES.find((c) => c.id === ch.id)!;
        reloadTimer = window.setTimeout(() => {
          reloadTimer = null;
          hud.showMatchOver({
            title: stars === 3 ? `${spec.title} Mastered!` : `${spec.title} Complete`,
            subtitle: stars > 0 ? `Earned ${stars} / 3 ★ toward your Club Locker.` : 'Try adjusting your stance and flick speed!',
            leftName: 'Progress',
            leftScore: ch.id === 'escalator' ? ch.ladderIdx : ch.hits,
            rightName: 'Target',
            rightScore: ch.id === 'escalator' ? 5 : 3,
            starsEarned: stars,
            onAgain: () => startSession({ mode: 'classic', foe: 'solo', target: 1, challengeId: ch.id }),
            onMenu: () => hud.openSetup(false),
          });
        }, 850);
        return;
      }

      reloadTimer = window.setTimeout(() => {
        reloadTimer = null;
        resetBallOnLane();
      }, 360);
      return;
    }

    // ---- Standard / High-Roller / Blitz Scoring ----
    const shooterSide = m.turn;
    const { awarded, switchedTurn } = applySkeeScore(m, pts);
    if (shooterSide === 0) {
      s.tickets = Math.floor(m.scores[0] / 25);
    }

    const shooter = s.names[shooterSide];
    const bankTag = sim.banked ? ' BANK' : '';
    if (awarded === 200) {
      s.lastCallout = `${shooter.toUpperCase()}: DOUBLE 100 (+200)!!`;
      hud.setNote(`${shooter}:${bankTag} CORNER 100 — DOUBLE HIGH-ROLLER +200!!`, 2600);
    } else if (pts === 100) {
      s.lastCallout = `${shooter.toUpperCase()}:${bankTag} 100 CORNER!!`;
      hud.setNote(`${shooter}:${bankTag} 100-POINT CORNER CUP!!`, 2600);
    } else if (pts === 50) {
      s.lastCallout = `${shooter.toUpperCase()}:${bankTag} 50 BULLSEYE!`;
      hud.setNote(`${shooter}:${bankTag} 50 points!`, 2200);
    } else if (pts === 0) {
      s.lastCallout = 'SHORT ROLL — MORE POWER!';
      hud.setNote(`${shooter}: Short roll — flick a little firmer!`, 2000);
    } else {
      s.lastCallout = `${shooter.toUpperCase()}: +${awarded} PTS`;
      hud.setNote(`${shooter}:${bankTag} +${awarded} points.`, 1800);
    }

    refreshDisplays();

    if (m.mode === 'blitz') {
      reloadTimer = window.setTimeout(() => {
        reloadTimer = null;
        if (session && !session.match.isOver) resetBallOnLane();
      }, 180);
      return;
    }

    if (m.isOver) {
      const s0 = m.scores[0];
      const s1 = m.scores[1];
      if (m.isTwoPlayer && m.winner !== 'tie' && m.winner !== null) {
        s.seriesWins[m.winner] += 1;
      }

      const seriesDone =
        !m.isTwoPlayer ||
        s.seriesWins[0] >= s.seriesTarget ||
        s.seriesWins[1] >= s.seriesTarget;

      if (!seriesDone) {
        reloadTimer = window.setTimeout(() => {
          reloadTimer = null;
          hud.setNote(
            `Game finished (${s0}–${s1})! Starting next game (Series ${s.seriesWins[0]}–${s.seriesWins[1]})…`,
            3200,
          );
          startSession(
            {
              mode: m.mode,
              foe: s.foe ? s.foe.id : s.isFriend ? 'friend' : 'solo',
              target: s.seriesTarget,
            },
            s.seriesWins,
          );
        }, 1250);
        return;
      }

      const won = !m.isTwoPlayer || s.seriesWins[0] >= s.seriesWins[1];
      recordResult(GAME_KEY, s.foe?.id ?? null, won, s0);
      if (won) audio.fanfare(true);

      reloadTimer = window.setTimeout(() => {
        reloadTimer = null;
        const title = !m.isTwoPlayer
          ? `Alley Complete · ${s0} pts`
          : m.winner === 'tie'
            ? 'Tie Match!'
            : won
              ? `${s.names[0]} Wins!`
              : `${s.names[1]} Wins!`;
        hud.showMatchOver({
          title,
          subtitle: s.foe
            ? won
              ? `You out-rolled ${s.foe.name} and pocketed ${s.tickets} Golden Tickets!`
              : `${s.foe.name} took the cabinet this round.`
            : `Earned ${s.tickets} Golden Club Tickets at Blue Lantern Skee-Ball.`,
          leftName: s.names[0],
          leftScore: s0,
          rightName: m.isTwoPlayer ? s.names[1] : 'Tickets',
          rightScore: m.isTwoPlayer ? s1 : s.tickets,
          stats: [
            ['100-Pt Drops', m.history[0].filter((x) => x >= 100).length],
            ['Golden Tickets', s.tickets],
          ],
          onAgain: () =>
            startSession({
              mode: m.mode,
              foe: s.foe ? s.foe.id : s.isFriend ? 'friend' : 'solo',
              target: s.seriesTarget,
            }),
          onMenu: () => hud.openSetup(false),
        });
      }, 950);
      return;
    }

    reloadTimer = window.setTimeout(() => {
      reloadTimer = null;
      if (!session || session.match.isOver) return;
      if (session.foe && session.match.turn === 1) {
        scheduleAiThrow();
      } else {
        resetBallOnLane();
        if (switchedTurn && session.isFriend) {
          hud.setNote(`${session.names[session.match.turn]}'s 3-ball frame!`, 2200);
        }
      }
    }, 340);
  };

  // ---- Input Controls: Sliders, Power Meter, Lane Flick Upward, Keyboard ----
  rngPos.addEventListener('input', () => {
    if (!isHumanTurn()) return;
    startX = Number(rngPos.value) / 100;
    syncReadout();
    resetBallOnLane();
  });
  rngAng.addEventListener('input', () => {
    if (!isHumanTurn()) return;
    aimAngle = ((Number(rngAng.value) / 10) * Math.PI) / 180;
    syncReadout();
  });

  let meterDrag: { id: number } | null = null;
  powerMeter.addEventListener('pointerdown', (e) => {
    if (!isHumanTurn()) return;
    audio.wake();
    meterDrag = { id: e.pointerId };
    powerMeter.setPointerCapture(e.pointerId);
    setPowerUi(0.2);
  });
  powerMeter.addEventListener('pointermove', (e) => {
    if (!meterDrag || meterDrag.id !== e.pointerId) return;
    const rect = powerMeter.getBoundingClientRect();
    const pull = Math.max(0.08, Math.min(1, (e.clientY - rect.top) / Math.max(80, rect.height)));
    setPowerUi(pull);
  });
  const endMeter = (e: PointerEvent) => {
    if (!meterDrag || meterDrag.id !== e.pointerId) return;
    meterDrag = null;
    if (power >= 0.08 && isHumanTurn()) {
      launchThrow({ startX, aimAngle, speed: powerToSpeed(power), spin: 0 });
    } else {
      setPowerUi(0);
    }
  };
  powerMeter.addEventListener('pointerup', endMeter);
  powerMeter.addEventListener('pointercancel', () => {
    meterDrag = null;
    setPowerUi(0);
  });

  // Direct Cork Lane Swipe/Flick Upward & Lateral Slide
  let laneDrag: {
    id: number;
    x0: number;
    y0: number;
    t0: number;
    startPos: number;
    startAng: number;
    frontZone: boolean;
  } | null = null;

  venue.canvas.addEventListener('pointerdown', (e) => {
    if (!isHumanTurn()) return;
    audio.wake();
    laneDrag = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      t0: performance.now(),
      startPos: startX,
      startAng: aimAngle,
      frontZone: e.clientY > window.innerHeight * 0.68,
    };
    venue.canvas.setPointerCapture(e.pointerId);
  });

  venue.canvas.addEventListener('pointermove', (e) => {
    if (!laneDrag || laneDrag.id !== e.pointerId || !isHumanTurn()) return;
    const dx = e.clientX - laneDrag.x0;
    const dy = laneDrag.y0 - e.clientY;
    if (dy > 24) {
      setPowerUi(Math.min(1, dy / 230));
    } else {
      setPowerUi(0);
      if (laneDrag.frontZone) {
        startX = Math.max(-0.24, Math.min(0.24, laneDrag.startPos + dx * 0.0014));
        resetBallOnLane();
      } else {
        aimAngle = Math.max(-0.31, Math.min(0.31, laneDrag.startAng + dx * 0.0012));
      }
      syncReadout();
    }
  });

  venue.canvas.addEventListener('pointerup', (e) => {
    if (!laneDrag || laneDrag.id !== e.pointerId) return;
    const dx = e.clientX - laneDrag.x0;
    const dy = laneDrag.y0 - e.clientY;
    const dtMs = Math.max(35, performance.now() - laneDrag.t0);
    laneDrag = null;

    if (dy > 52 && isHumanTurn()) {
      const flickVel = dy / dtMs;
      const p = Math.max(0.18, Math.min(1, 0.18 + flickVel * 0.45 + (dy / 420) * 0.36));
      // Blend slight swipe direction into aim angle so intuitive flicks feel spot-on!
      const flickAng = Math.max(-0.31, Math.min(0.31, aimAngle + (dx / Math.max(140, dy)) * 0.16));
      aimAngle = flickAng;
      syncReadout();
      launchThrow({ startX, aimAngle, speed: powerToSpeed(p), spin: 0 });
    } else {
      setPowerUi(0);
    }
  });

  // Keyboard support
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
        launchThrow({ startX, aimAngle, speed: powerToSpeed(power), spin: 0 });
      } else {
        setPowerUi(0);
      }
    }
  });

  // ---- Dynamic Camera Rig ----
  const camPos = new THREE.Vector3(0, 1.15, 1.28);
  const camLook = new THREE.Vector3(0, 0.48, -3.55);
  const targetPos = new THREE.Vector3();
  const targetLook = new THREE.Vector3();
  venue.camera.position.copy(camPos);
  venue.camera.lookAt(camLook);

  let lastNow = performance.now();
  let blitzUiAccum = 0;

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    // 60-Second Blitz clock tick
    if (session && session.match.mode === 'blitz' && !session.match.isOver && !hud.modalOpen) {
      session.blitzRemainingSec -= dt;
      blitzUiAccum += dt;
      if (session.blitzRemainingSec <= 0) {
        session.blitzRemainingSec = 0;
        finishBlitz();
      } else if (blitzUiAccum >= 0.25) {
        blitzUiAccum = 0;
        refreshDisplays();
      }
    }

    // Continuous keyboard positioning
    if (isHumanTurn()) {
      let moved = false;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) {
        startX = Math.max(-0.24, startX - 0.38 * dt);
        moved = true;
      }
      if (keys.has('KeyD') || keys.has('ArrowRight')) {
        startX = Math.min(0.24, startX + 0.38 * dt);
        moved = true;
      }
      if (keys.has('KeyQ')) {
        aimAngle = Math.max(-0.31, aimAngle - 0.45 * dt);
        moved = true;
      }
      if (keys.has('KeyE')) {
        aimAngle = Math.min(0.31, aimAngle + 0.45 * dt);
        moved = true;
      }
      if (moved) {
        syncReadout();
        resetBallOnLane();
      }
      if (spaceCharging) {
        let next = power + spaceDir * 1.15 * dt;
        if (next >= 1) {
          next = 1;
          spaceDir = -1;
        } else if (next <= 0.14) {
          next = 0.14;
          spaceDir = 1;
        }
        setPowerUi(next);
      }
    }

    // Step active 3D ball physics
    if (activeSim) {
      const evs = stepSkeeSim(activeSim, dt);
      for (const ev of evs) {
        const pan = Math.max(-0.8, Math.min(0.8, ev.x * 2.1));
        if (ev.kind === 'launch') {
          audio.setBed(0);
          audio.play('skeeLaunch', ev.intensity, pan);
        } else if (ev.kind === 'bank') {
          audio.play('skeeRim', ev.intensity * 0.9, pan, 1.12);
        } else if (ev.kind === 'rim') {
          audio.play('skeeRim', ev.intensity, pan, 0.96);
        } else if (ev.kind === 'backboard') {
          audio.play('gutterThud', ev.intensity * 0.65, pan, 1.45);
        } else if (ev.kind === 'short') {
          audio.play('gutterThud', 0.45, pan, 1.2);
        }
      }

      alley.updateBall(activeSim);
      if (activeSim.phase === 'lane' || activeSim.phase === 'ramp') {
        const spd = Math.hypot(activeSim.vx, activeSim.vz);
        audio.setBed(Math.min(1, spd / 6) * 0.55, 310);
      } else {
        audio.setBed(0);
      }

      if (activeSim.settled) {
        const done = activeSim;
        activeSim = null;
        finishThrow(done);
      }
    } else if (isHumanTurn()) {
      const previewSpeed = power > 0.08 ? powerToSpeed(power) : 4.85;
      const pts = computeSkeePreviewPath({ startX, aimAngle, speed: previewSpeed, spin: 0 }, 24);
      // Show subtle guide along lane + early ramp arc so skill stays rewarding
      alley.updateAimArc(pts.slice(0, 18), true);
    } else {
      alley.updateAimArc([], false);
    }

    alley.stepVisuals(dt);

    // ---- Camera Framing ----
    const mode = CAMERA_MODES[camIndex];
    const tall = window.innerWidth < window.innerHeight;
    if (mode === 'rings') {
      targetPos.set(0, 1.22, -2.25);
      targetLook.set(0, 0.58, -4.05);
    } else if (mode === 'follow' && activeSim) {
      targetPos.set(
        activeSim.x * 0.55,
        Math.max(0.76, activeSim.y + 0.56),
        Math.max(-2.15, activeSim.z + 1.45),
      );
      targetLook.set(activeSim.x * 0.45, Math.max(0.32, activeSim.y * 0.8 + 0.15), Math.min(-3.85, activeSim.z - 1.4));
    } else if (activeSim && activeSim.z < -2.4) {
      // Gentle lean-in during airborne flight so ring rattles & corner 100 drops shine!
      targetPos.set(activeSim.x * 0.22, tall ? 1.28 : 1.08, tall ? 0.95 : 0.45);
      targetLook.set(activeSim.x * 0.3, 0.58, -3.95);
    } else {
      // Classic vintage Skee-Ball stance view framing cork lane, ramp, brass rings & glowing marquee
      targetPos.set(startX * 0.45, tall ? 1.38 : 1.12, tall ? 1.65 : 1.18);
      targetLook.set(startX * 0.2 + Math.sin(aimAngle) * 0.45, 0.48, -3.55);
    }

    const k = 1 - Math.exp(-dt * (activeSim ? 5.5 : 4.6));
    camPos.lerp(targetPos, k);
    camLook.lerp(targetLook, k);
    venue.camera.position.copy(camPos);
    venue.camera.lookAt(camLook);

    venue.render();
  };

  // Expose debug / automated screenshot & verification hook
  (window as unknown as { __skeeBall?: unknown }).__skeeBall = {
    state: () => ({
      camera: CAMERA_MODES[camIndex],
      startX,
      aimAngle,
      power,
      throwing: !!activeSim,
      session: session
        ? {
            mode: session.match.mode,
            turn: session.match.turn,
            scores: [...session.match.scores],
            ballsThrown: [...session.match.ballsThrown],
            tickets: session.tickets,
            over: session.match.isOver,
          }
        : null,
    }),
    startQuickMatch: (foe: MatchSelection['foe'] = 'junie', mode: SkeeMode = 'classic') => {
      hud.closeModal();
      startSession({ mode, foe, target: 1 });
    },
    setChallenge: (id: string) => {
      hud.closeModal();
      startSession({ mode: 'classic', foe: 'solo', target: 1, challengeId: id });
    },
    throwBall: (opts?: Partial<SkeeThrow>) => {
      if (!session) startSession({ mode: 'classic', foe: 'solo', target: 1 });
      hud.closeModal();
      const t: SkeeThrow = {
        startX: opts?.startX ?? startX,
        aimAngle: opts?.aimAngle ?? aimAngle,
        speed: opts?.speed ?? 5.15,
        spin: opts?.spin ?? 0,
      };
      startX = t.startX;
      aimAngle = t.aimAngle;
      syncReadout();
      launchThrow(t);
    },
    solveAndThrow: (pocketId: '100L' | '100R' | '50' | '40' | '30' | '20', bankShot = false) => {
      if (!session) startSession({ mode: 'classic', foe: 'solo', target: 1 });
      hud.closeModal();
      const t = solveSkeeThrowForPocket(pocketId, undefined, bankShot);
      startX = t.startX;
      aimAngle = t.aimAngle;
      syncReadout();
      launchThrow(t);
    },
    setCamera: (idx: number) => {
      camIndex = ((idx % CAMERA_MODES.length) + CAMERA_MODES.length) % CAMERA_MODES.length;
    },
    getScore: () => (session ? [...session.match.scores] : [0, 0]),
  };

  // Attractive attract-mode marquee behind setup card
  alley.updateMarquee(0, '0 / 9', 0, 'BLUE LANTERN SKEE-BALL');
  alley.setBallsQueued(9);
  syncReadout();
  resetBallOnLane();

  hud.ready();
  hud.openSetup(false);
  requestAnimationFrame(frame);
}

void boot();
