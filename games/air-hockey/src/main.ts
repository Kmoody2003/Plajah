// 3D Tournament Air Hockey inside the Blue Lantern Lounge.
// Uses shared parlorKit (venue, HUD, audio, regulars, locker) and continuous sub-stepped physics (playkit/physics/airHockey.ts).

import * as THREE from 'three';
import {
  AIR_HOCKEY_SPEC,
  clampMalletPosition,
  computeAirHockeyAiTarget,
  createAiMemory,
  createAirHockeyMatch,
  dropPuck,
  setMalletTarget,
  stepAirHockey,
  type AirHockeyMode,
  type AirHockeyState,
} from '../../../playkit/physics/airHockey';
import {
  ParlorAudio,
  ParlorHud,
  createParlorVenue,
  loadProgress,
  recordChallengeStars,
  recordResult,
  regularById,
  totalStars,
  totalWins,
  type ChallengeSpec,
  type LockerItem,
  type MatchSelection,
} from '../../../playkit/tabletop/parlorKit';
import '../../../playkit/tabletop/parlorKit/hud.css';
import { buildAirHockeyTable } from './table3d';

const GAME_KEY = 'air-hockey';
const FLOOR_Y = -0.82;

const CHALLENGES: ChallengeSpec[] = [
  {
    id: 'ah.bank',
    title: 'Bank Shot Clinic',
    goal: 'Score bank goals off a side rail against Otis in 60s (1★ · 2★★ · 3★★★)',
    tip: 'Slice the puck cleanly off the left or right aluminum rail to beat Otis across the crease!',
  },
  {
    id: 'ah.lightning',
    title: 'Lightning 30s',
    goal: 'Score as many goals as possible in 30s vs Junie (2★ · 4★★ · 6★★★)',
    tip: 'Attack off every drop — drive straight through the puck with crisp forward slap shots.',
  },
  {
    id: 'ah.goalie',
    title: 'Unbreakable Goalie',
    goal: 'Hold off Deacon for 45s without letting 3 goals in (≤2★ · ≤1★★ · 0★★★)',
    tip: 'Guard your crease arc and counter-clear angled shots before Deacon can reload.',
  },
];

const LOCKER_ITEMS: LockerItem[] = [
  {
    id: 'mallet-cobalt',
    kind: 'mallet',
    name: 'Blue Lantern Cobalt',
    about: 'Signature cobalt-blue striker with brushed brass trim ring.',
    swatchColor: '#1c58b8',
    swatchAccent: '#f2c94c',
    unlockedBy: () => true,
  },
  {
    id: 'mallet-gold',
    kind: 'mallet',
    name: 'Brass & Gold',
    about: 'Tournament championship gold striker with ivory sheen.',
    swatchColor: '#d49c3a',
    swatchAccent: '#fff0c4',
    needText: 'Win 1 match or earn 3 ★',
    unlockedBy: (p) => totalWins(p) >= 1 || totalStars(p) >= 3,
  },
  {
    id: 'mallet-obsidian',
    kind: 'mallet',
    name: 'Carbon Crimson',
    about: 'Stealth matte-carbon striker ringed in crimson alloy.',
    swatchColor: '#1e222a',
    swatchAccent: '#e63946',
    needText: 'Win 3 matches or beat Carmen / Deacon',
    unlockedBy: (p) => totalWins(p) >= 3 || (p.wins.carmen ?? 0) > 0 || (p.wins.deacon ?? 0) > 0,
  },
  {
    id: 'rink-classic',
    kind: 'rink',
    name: 'Tournament Ice',
    about: 'Crisp perforated white acrylic with cobalt LED edge strips.',
    swatchColor: '#f3f7fc',
    swatchAccent: '#38d6ff',
    unlockedBy: () => true,
  },
  {
    id: 'rink-midnight',
    kind: 'rink',
    name: 'Midnight Neon',
    about: 'Cool twilight ice with electric gold puck and violet-cyan LEDs.',
    swatchColor: '#1e355e',
    swatchAccent: '#f5b82e',
    needText: 'Earn 3 Challenge ★',
    unlockedBy: (p) => totalStars(p) >= 3,
  },
  {
    id: 'rink-emerald',
    kind: 'rink',
    name: 'Emerald Club',
    about: 'Frost-emerald rink deck with golden tournament puck.',
    swatchColor: '#0e7a48',
    swatchAccent: '#f2c94c',
    needText: 'Earn 6 ★ or beat Deacon',
    unlockedBy: (p) => totalStars(p) >= 6 || (p.wins.deacon ?? 0) > 0,
  },
];

interface CameraPreset {
  label: string;
  pos: THREE.Vector3;
  look: THREE.Vector3;
  showGantry: boolean;
}

const CAMERAS: CameraPreset[] = [
  {
    label: 'player',
    pos: new THREE.Vector3(0, 1.24, 1.88),
    look: new THREE.Vector3(0, -0.02, -0.14),
    showGantry: true,
  },
  {
    label: 'broadcast',
    pos: new THREE.Vector3(1.88, 1.18, 0.56),
    look: new THREE.Vector3(0, 0.04, 0),
    showGantry: true,
  },
  {
    label: 'overhead',
    pos: new THREE.Vector3(0, 2.38, 0.16),
    look: new THREE.Vector3(0, 0, 0),
    showGantry: false,
  },
];

interface ChallengeRun {
  spec: ChallengeSpec;
  timeLeft: number;
  bankGoals: number;
  goalsScored: number;
  goalsConceded: number;
  finished: boolean;
  foeId: 'junie' | 'otis' | 'deacon';
}

const app = document.getElementById('app')!;

const bannerEl = document.createElement('div');
bannerEl.className = 'ah-banner';
const badgeEl = document.createElement('div');
badgeEl.className = 'ah-pill-badge';
badgeEl.hidden = true;
app.append(badgeEl, bannerEl);

const audio = new ParlorAudio();

// Venue: Blue Lantern Lounge with cobalt-neon arch on far wall, warm lamp, and side chalkboard
const venue = await createParlorVenue(app, {
  gameId: 'air-hockey',
  width: 6.4,
  length: 7.4,
  height: 3.35,
  floorY: FLOOR_Y,
  centerZ: 0,
  mood: 'lounge',
  archOnFarWall: true,
  posters: true,
  chalkboard: {
    title: 'Air Hockey',
    subtitle: 'Blue Lantern Lounge',
    x: 3.14,
    y: 0.72,
    z: 0,
    ry: -Math.PI / 2,
  },
  overheadLamps: [{ x: 0, y: 1.56, z: 0, shadeColor: 0x163c78, intensity: 16 }],
});

const table = buildAirHockeyTable(venue.materials, FLOOR_Y);
venue.scene.add(table.group);

// ---- State ----
let currentSelection: MatchSelection = { mode: 'first7', foe: 'junie', target: 7 };
let state: AirHockeyState = createAirHockeyMatch({ mode: 'first7' });
let aiMem = createAiMemory();
let challenge: ChallengeRun | null = null;
let camIndex = 0;
let camPos = CAMERAS[0].pos.clone();
let camLook = CAMERAS[0].look.clone();
let bannerTimer = 0;
let liveMatch = false;

// Pointer tracking for 1:1 mouse/touch & dual-touch 2P tablets
const activePointers = new Map<number, { side: 0 | 1; x: number; z: number }>();
const keysHeld = new Set<string>();
let prevGamepadCam = false;

function applyLockerSkins(): void {
  const p = loadProgress(GAME_KEY);
  table.applyTheme(p.worn.mallet ?? 'mallet-cobalt', p.worn.rink ?? 'rink-classic');
}
applyLockerSkins();

function showBanner(text: string, ms = 1250): void {
  if (!text) return;
  bannerEl.textContent = text;
  bannerEl.classList.add('show');
  window.clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => bannerEl.classList.remove('show'), ms);
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function syncHud(): void {
  if (challenge) {
    const ch = challenge;
    const foe = regularById(ch.foeId);
    hud.setScore({
      leftName: ch.spec.title,
      leftSub:
        ch.spec.id === 'ah.bank'
          ? `Bank Goals: ${ch.bankGoals}/3`
          : ch.spec.id === 'ah.goalie'
            ? `Conceded: ${ch.goalsConceded}/3`
            : `Goals Scored`,
      leftScore: ch.spec.id === 'ah.bank' ? ch.bankGoals : ch.goalsScored,
      rightName: foe.shortName,
      rightSub: `${fmtClock(ch.timeLeft)} left`,
      rightScore: ch.goalsConceded,
      rightPortrait: foe.portraitUrl,
      centerLabel: fmtClock(ch.timeLeft),
      activeSide: 0,
    });
    badgeEl.hidden = false;
    badgeEl.textContent =
      ch.spec.id === 'ah.bank'
        ? `BANK SHOT CLINIC · ${ch.bankGoals} / 3 BANK GOALS · ${fmtClock(ch.timeLeft)}`
        : ch.spec.id === 'ah.lightning'
          ? `LIGHTNING 30s · ${ch.goalsScored} GOALS · ${fmtClock(ch.timeLeft)}`
          : `UNBREAKABLE GOALIE · ${fmtClock(ch.timeLeft)} · CONCEDED ${ch.goalsConceded}/3`;
    table.updateScoreboard(
      ch.spec.id === 'ah.bank' ? ch.bankGoals : ch.goalsScored,
      ch.goalsConceded,
      fmtClock(ch.timeLeft),
      'YOU',
      foe.shortName,
    );
    venue.updateChalkboard(['You', foe.shortName], [ch.goalsScored, ch.goalsConceded], ch.spec.title);
    return;
  }

  const is2P = currentSelection.foe === 'friend';
  const isSolo = currentSelection.foe === 'solo';
  const foeReg = !is2P && !isSolo ? regularById(currentSelection.foe) : null;
  const rightName = is2P ? 'Player 2' : isSolo ? 'Free Rink' : foeReg!.shortName;
  const centerLabel =
    state.mode === 'blitz'
      ? state.overtime
        ? 'OT'
        : fmtClock(state.clockSec)
      : `TO ${state.targetScore}`;

  hud.setScore({
    leftName: 'You',
    leftSub: state.bankGoals[0] > 0 ? `Banks: ${state.bankGoals[0]}` : 'Cobalt',
    leftScore: state.scores[0],
    rightName,
    rightSub: is2P ? 'Arrows / Top Touch' : isSolo ? 'Practice' : foeReg!.level,
    rightScore: state.scores[1],
    rightPortrait: foeReg?.portraitUrl,
    centerLabel,
    activeSide: state.phase === 'playing' ? 0 : null,
  });

  if (state.overtime) {
    badgeEl.hidden = false;
    badgeEl.textContent = 'SUDDEN DEATH OVERTIME · NEXT GOAL WINS!';
  } else if (state.mode === 'blitz') {
    badgeEl.hidden = false;
    badgeEl.textContent = `2-MIN BLITZ · ${fmtClock(state.clockSec)}`;
  } else {
    badgeEl.hidden = true;
  }

  const boardStatus = state.overtime
    ? 'SUDDEN DEATH OT'
    : state.mode === 'blitz'
      ? `BLITZ ${fmtClock(state.clockSec)}`
      : `FIRST TO ${state.targetScore}`;
  table.updateScoreboard(state.scores[0], state.scores[1], boardStatus, 'YOU', rightName);
  venue.updateChalkboard(['You', rightName], [state.scores[0], state.scores[1]], boardStatus);
}

function finishChallenge(): void {
  const ch = challenge;
  if (!ch || ch.finished) return;
  ch.finished = true;
  liveMatch = false;
  audio.setBed(0, 420);

  let stars: 0 | 1 | 2 | 3 = 0;
  let subtitle = '';
  if (ch.spec.id === 'ah.bank') {
    stars = ch.bankGoals >= 3 ? 3 : ch.bankGoals >= 2 ? 2 : ch.bankGoals >= 1 ? 1 : 0;
    subtitle = `Scored ${ch.bankGoals} bank-shot ${ch.bankGoals === 1 ? 'goal' : 'goals'} off the aluminum rails.`;
  } else if (ch.spec.id === 'ah.lightning') {
    stars = ch.goalsScored >= 6 ? 3 : ch.goalsScored >= 4 ? 2 : ch.goalsScored >= 2 ? 1 : 0;
    subtitle = `Buried ${ch.goalsScored} goals in 30 seconds!`;
  } else if (ch.spec.id === 'ah.goalie') {
    const survived = ch.goalsConceded < 3;
    stars = !survived ? 0 : ch.goalsConceded === 0 ? 3 : ch.goalsConceded === 1 ? 2 : 1;
    subtitle =
      stars === 3
        ? 'Clean sheet against Deacon Price!'
        : survived
          ? `Held Deacon to ${ch.goalsConceded} ${ch.goalsConceded === 1 ? 'goal' : 'goals'}.`
          : 'Deacon scored 3 goals before the horn.';
  }

  recordChallengeStars(GAME_KEY, ch.spec.id, stars);
  if (stars >= 2) audio.fanfare(stars === 3);
  else if (stars === 1) audio.play('chime', 0.85);
  else audio.play('buzzer', 0.8);

  syncHud();
  window.setTimeout(() => {
    if (challenge !== ch) return;
    hud.showMatchOver({
      title: stars > 0 ? `${ch.spec.title} Cleared!` : `${ch.spec.title} Complete`,
      subtitle,
      leftName: 'You',
      leftScore: ch.spec.id === 'ah.bank' ? ch.bankGoals : ch.goalsScored,
      rightName: regularById(ch.foeId).shortName,
      rightScore: ch.goalsConceded,
      starsEarned: stars,
      stats: [
        ['Top Puck Speed', `${(state.maxShotSpeed * 3.6).toFixed(0)} km/h`],
        ['Saves Made', state.saves[0]],
        ['Bank Goals', ch.bankGoals],
      ],
      onAgain: () => startGame({ ...currentSelection, challengeId: ch.spec.id }),
      onMenu: () => hud.openSetup(false),
    });
  }, 850);
}

function finishMatch(winner: 0 | 1): void {
  liveMatch = false;
  audio.setBed(0, 420);
  const won = winner === 0;
  audio.fanfare(won);
  if (won) audio.play('cheer', 0.85);

  const is2P = currentSelection.foe === 'friend';
  const foeId =
    !is2P && currentSelection.foe !== 'solo' ? currentSelection.foe : null;
  recordResult(GAME_KEY, foeId, won, state.scores[0]);

  const rightName = is2P ? 'Player 2' : foeId ? regularById(foeId).shortName : 'House';
  const snap = state;
  syncHud();

  window.setTimeout(() => {
    if (state !== snap) return;
    hud.showMatchOver({
      title: won ? 'Victory at the Blue Lantern!' : `${rightName} Takes the Rink`,
      subtitle: snap.overtime
        ? 'Decided in sudden-death overtime!'
        : won
          ? 'Silky puck control and razor-sharp finishes.'
          : `${rightName} edged out the match.`,
      leftName: 'You',
      leftScore: snap.scores[0],
      rightName,
      rightScore: snap.scores[1],
      stats: [
        ['Peak Slap Shot', `${(snap.maxShotSpeed * 3.6).toFixed(0)} km/h`],
        ['Bank Goals', snap.bankGoals[0]],
        ['Defensive Saves', snap.saves[0]],
      ],
      onAgain: () => startGame(currentSelection),
      onMenu: () => hud.openSetup(false),
    });
  }, 950);
}

function startGame(sel: MatchSelection): void {
  currentSelection = { ...sel };
  aiMem = createAiMemory();
  activePointers.clear();
  liveMatch = true;

  if (sel.challengeId) {
    const spec = CHALLENGES.find((c) => c.id === sel.challengeId) ?? CHALLENGES[0];
    const foeId = spec.id === 'ah.bank' ? 'otis' : spec.id === 'ah.goalie' ? 'deacon' : 'junie';
    challenge = {
      spec,
      timeLeft: spec.id === 'ah.bank' ? 60 : spec.id === 'ah.goalie' ? 45 : 30,
      bankGoals: 0,
      goalsScored: 0,
      goalsConceded: 0,
      finished: false,
      foeId,
    };
    state = createAirHockeyMatch({ mode: 'first11', targetScore: 99 });
    // Give immediate possession drop cleanly
    dropPuck(state, spec.id === 'ah.goalie' ? 1 : 0, (Math.random() - 0.5) * 0.25, 0);
    hud.setNote(spec.tip, 4600);
    syncHud();
    return;
  }

  challenge = null;
  const mode = (['first7', 'first11', 'blitz'].includes(sel.mode) ? sel.mode : 'first7') as AirHockeyMode;
  state = createAirHockeyMatch({ mode });
  dropPuck(state, null, (Math.random() - 0.5) * 0.3, (Math.random() > 0.5 ? 1 : -1) * 0.2);

  if (sel.foe === 'friend') {
    hud.setNote('Two Players: P1 uses Mouse / WASD / Bottom Touch · P2 uses Arrows / Top Touch.', 4500);
  } else if (sel.foe === 'solo') {
    hud.setNote('Free Rink Practice — test bank angles and slap shots!', 4000);
  } else {
    const foe = regularById(sel.foe);
    hud.setNote(`Facing ${foe.name} (${foe.level}). Slide smoothly to strike!`, 4200);
  }
  syncHud();
}

const hud = new ParlorHud(
  app,
  {
    gameKey: GAME_KEY,
    title: 'Blue Lantern Air Hockey',
    subtitle: 'Perforated tournament acrylic, zero-tunneling slap shots, and reactive LED rails.',
    modes: [
      { id: 'first7', label: 'First to 7' },
      { id: 'first11', label: 'First to 11' },
      { id: 'blitz', label: '2-Min Blitz' },
    ],
    defaultMode: 'first7',
    allowLocalTwoPlayer: true,
    controlsHelp: [
      ['Mouse / Touch', 'Move directly across your half of the rink for 1:1 striker control. Swing through the puck for high-speed slap shots!'],
      ['Two Players (Tablet)', 'Touch both ends of the table simultaneously (best in View: overhead).'],
      ['Keyboard', 'WASD steers Player 1 · Arrows steer Player 1 in solo/AI mode or Player 2 in 2-Player mode · C cycles camera.'],
      ['Gamepad', 'Left Stick controls Player 1 · Right Stick controls Player 2 in 2P · Y cycles camera.'],
    ],
    rulesHelp: [
      'Keep your striker on your half of the red center line — crossing center ice is automatically blocked.',
      'First to 7 or 11 goals wins; in 2-Minute Blitz, a tie at 0:00 triggers Sudden Death Overtime (next goal wins).',
      'After a goal, the puck drops on the conceding player’s face-off dot for immediate counterplay.',
    ],
    challenges: CHALLENGES,
    lockerItems: LOCKER_ITEMS,
    cameraLabels: CAMERAS.map((c) => c.label),
  },
  {
    onStart: (sel) => startGame(sel),
    onCamera: (idx) => {
      camIndex = idx % CAMERAS.length;
      table.setGantryVisible(CAMERAS[camIndex].showGantry);
    },
    onMuteToggle: () => {
      audio.wake();
      audio.mute(!audio.isMuted);
      return audio.isMuted;
    },
    onEquip: (item) => {
      applyLockerSkins();
      hud.setNote(`Equipped ${item.name}.`, 2000);
    },
  },
);

// ---- Silky 1:1 Ice-Plane Raycast Input + Dual-Touch 2P + Keyboard + Gamepad ----
const raycaster = new THREE.Raycaster();
const icePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const rayHit = new THREE.Vector3();

function raycastToIce(clientX: number, clientY: number): { x: number; z: number } | null {
  const rect = venue.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, venue.camera);
  if (raycaster.ray.intersectPlane(icePlane, rayHit)) {
    return { x: rayHit.x, z: rayHit.z };
  }
  return null;
}

venue.canvas.addEventListener('pointerdown', (e) => {
  audio.wake();
  if (hud.modalOpen) return;
  const pt = raycastToIce(e.clientX, e.clientY);
  if (!pt) return;
  const side: 0 | 1 = currentSelection.foe === 'friend' && pt.z < 0 ? 1 : 0;
  activePointers.set(e.pointerId, { side, x: pt.x, z: pt.z });
  setMalletTarget(state, side, pt.x, pt.z);
  venue.canvas.setPointerCapture?.(e.pointerId);
});

venue.canvas.addEventListener('pointermove', (e) => {
  if (hud.modalOpen) return;
  const pt = raycastToIce(e.clientX, e.clientY);
  if (!pt) return;
  const tracked = activePointers.get(e.pointerId);
  if (tracked) {
    tracked.x = pt.x;
    tracked.z = pt.z;
    setMalletTarget(state, tracked.side, pt.x, pt.z);
  } else if (e.pointerType === 'mouse') {
    // Effortless hover-tracking on desktop mouse — feels instant and arcade-crisp!
    setMalletTarget(state, 0, pt.x, pt.z);
  }
});

const releasePtr = (e: PointerEvent) => {
  activePointers.delete(e.pointerId);
};
venue.canvas.addEventListener('pointerup', releasePtr);
venue.canvas.addEventListener('pointercancel', releasePtr);

window.addEventListener('keydown', (e) => {
  if (hud.modalOpen) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keysHeld.add(e.code);
  if (e.code === 'KeyC') {
    camIndex = (camIndex + 1) % CAMERAS.length;
    table.setGantryVisible(CAMERAS[camIndex].showGantry);
    const btn = app.querySelector('#pk-cam');
    if (btn) btn.textContent = `View: ${CAMERAS[camIndex].label}`;
  }
});

window.addEventListener('keyup', (e) => {
  keysHeld.delete(e.code);
});

// ---- Main Loop ----
let lastTs = performance.now();
let hudClockAccum = 0;

function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;

  // Smooth camera transition
  const preset = CAMERAS[camIndex];
  const camAlpha = 1 - Math.exp(-dt * 6.5);
  camPos.lerp(preset.pos, camAlpha);
  camLook.lerp(preset.look, camAlpha);
  venue.camera.position.copy(camPos);
  venue.camera.lookAt(camLook);

  const running = liveMatch && !hud.modalOpen;

  // Continuous air-cushion blower bed sound
  if (running && state.phase === 'playing') {
    const pSpd = Math.hypot(state.puck.vx, state.puck.vz);
    audio.setBed(0.28 + Math.min(0.25, pSpd * 0.04), 560 + pSpd * 95);
  } else {
    audio.setBed(0, 380);
  }

  if (running) {
    // Keyboard & Gamepad mallet steering
    const is2P = currentSelection.foe === 'friend';
    const kbSpeed = 2.65;

    let p0dx = 0;
    let p0dz = 0;
    if (keysHeld.has('KeyA') || (!is2P && keysHeld.has('ArrowLeft'))) p0dx -= 1;
    if (keysHeld.has('KeyD') || (!is2P && keysHeld.has('ArrowRight'))) p0dx += 1;
    if (keysHeld.has('KeyW') || (!is2P && keysHeld.has('ArrowUp'))) p0dz -= 1;
    if (keysHeld.has('KeyS') || (!is2P && keysHeld.has('ArrowDown'))) p0dz += 1;

    let p1dx = 0;
    let p1dz = 0;
    if (is2P) {
      if (keysHeld.has('ArrowLeft')) p1dx -= 1;
      if (keysHeld.has('ArrowRight')) p1dx += 1;
      if (keysHeld.has('ArrowUp')) p1dz -= 1;
      if (keysHeld.has('ArrowDown')) p1dz += 1;
    }

    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad) continue;
      const lx = Math.abs(pad.axes[0] ?? 0) > 0.14 ? pad.axes[0] : 0;
      const ly = Math.abs(pad.axes[1] ?? 0) > 0.14 ? pad.axes[1] : 0;
      p0dx += lx;
      p0dz += ly;
      if (is2P) {
        const rx = Math.abs(pad.axes[2] ?? 0) > 0.14 ? pad.axes[2] : 0;
        const ry = Math.abs(pad.axes[3] ?? 0) > 0.14 ? pad.axes[3] : 0;
        p1dx += rx;
        p1dz += ry;
      }
      const camBtn = Boolean(pad.buttons[3]?.pressed);
      if (camBtn && !prevGamepadCam) {
        camIndex = (camIndex + 1) % CAMERAS.length;
        table.setGantryVisible(CAMERAS[camIndex].showGantry);
      }
      prevGamepadCam = camBtn;
      break;
    }

    if (p0dx !== 0 || p0dz !== 0) {
      setMalletTarget(
        state,
        0,
        state.mallets[0].targetX + p0dx * kbSpeed * dt,
        state.mallets[0].targetZ + p0dz * kbSpeed * dt,
      );
    }
    if (is2P && (p1dx !== 0 || p1dz !== 0)) {
      setMalletTarget(
        state,
        1,
        state.mallets[1].targetX + p1dx * kbSpeed * dt,
        state.mallets[1].targetZ + p1dz * kbSpeed * dt,
      );
    }

    // AI Opponent steering (or gentle practice returner in Solo mode)
    if (challenge) {
      const reg = regularById(challenge.foeId);
      const t = computeAirHockeyAiTarget(state, reg, aiMem, dt);
      setMalletTarget(state, 1, t.x, t.z);
    } else if (!is2P && currentSelection.foe !== 'solo') {
      const reg = regularById(currentSelection.foe);
      const t = computeAirHockeyAiTarget(state, reg, aiMem, dt);
      setMalletTarget(state, 1, t.x, t.z);
    } else if (currentSelection.foe === 'solo') {
      // Friendly practice rebounder keeps puck flowing back to you
      const t = computeAirHockeyAiTarget(
        state,
        { skill: 0.25, errorSpread: 0.9, reactionSec: 0.35, nerve: 0.3 },
        aiMem,
        dt,
      );
      setMalletTarget(state, 1, t.x, t.z);
    }

    // Step continuous sub-stepped Air Hockey physics!
    const events = stepAirHockey(state, dt, { disableRulesClock: !!challenge });

    for (const ev of events) {
      if (ev.kind === 'mallet') {
        const pan = THREE.MathUtils.clamp(ev.x / AIR_HOCKEY_SPEC.halfWidth, -0.85, 0.85);
        const inten = THREE.MathUtils.clamp(ev.speed / 5.5, 0.22, 1.0);
        audio.play('puckMallet', inten, pan);
        if (ev.isSlap) {
          table.flashLed('hit', 0.22);
          table.spawnSparks(ev.x, ev.z, inten * 1.25, true);
        }
      } else if (ev.kind === 'wall') {
        const pan = THREE.MathUtils.clamp(ev.x / AIR_HOCKEY_SPEC.halfWidth, -0.85, 0.85);
        const inten = THREE.MathUtils.clamp(ev.speed / 5.0, 0.16, 1.0);
        audio.play('puckWall', inten, pan);
        if (ev.speed > 1.8) {
          table.flashLed('bank', 0.24);
          table.spawnSparks(ev.x, ev.z, inten, ev.wall === 'post');
        }
      } else if (ev.kind === 'goal') {
        audio.play('puckGoal', 0.96, 0);
        table.flashLed('goal', 1.2);
        table.spawnSparks(ev.x, ev.z, 2.2, true);
        if (ev.scorer === 0) {
          audio.fanfare(ev.bankShot);
          showBanner(ev.bankShot ? 'BANK SHOT GOAL!' : 'GOAL!', 1300);
        } else {
          showBanner('OPPONENT SCORES!', 1100);
        }

        if (challenge) {
          if (ev.scorer === 0) {
            challenge.goalsScored += 1;
            if (ev.bankShot) challenge.bankGoals += 1;
            if (challenge.spec.id === 'ah.bank' && challenge.bankGoals >= 3) {
              finishChallenge();
            }
          } else {
            challenge.goalsConceded += 1;
            if (challenge.spec.id === 'ah.goalie' && challenge.goalsConceded >= 3) {
              finishChallenge();
            }
          }
        }
        syncHud();
      } else if (ev.kind === 'overtime') {
        audio.play('buzzer', 0.85);
        showBanner('SUDDEN DEATH OT!', 1700);
        syncHud();
      } else if (ev.kind === 'matchOver' && !challenge) {
        finishMatch(ev.winner);
      }
    }

    // Challenge countdown timer
    if (challenge && !challenge.finished) {
      challenge.timeLeft = Math.max(0, challenge.timeLeft - dt);
      if (challenge.timeLeft <= 0) {
        finishChallenge();
      }
    }

    // Update digital clock HUD smoothly every 0.25s in timed modes
    hudClockAccum += dt;
    if (hudClockAccum >= 0.25) {
      hudClockAccum = 0;
      if (challenge || state.mode === 'blitz') syncHud();
    }
  }

  table.syncVisuals(state, dt, now);
  venue.render();
  requestAnimationFrame(tick);
}

// Start up ready inside Blue Lantern Lounge
hud.ready();
if (new URLSearchParams(location.search).has('practice')) {
  startGame({ mode: 'first7', foe: 'solo', target: 7 });
} else {
  startGame({ mode: 'first7', foe: 'junie', target: 7 });
  hud.openSetup(false);
}

// Screenshot & QA debug hook
Object.assign(window, {
  __airHockey: {
    state: () => ({
      mode: challenge ? challenge.spec.id : state.mode,
      scores: [...state.scores],
      phase: state.phase,
      clockSec: state.clockSec,
      overtime: state.overtime,
      puck: { ...state.puck },
      mallets: state.mallets.map((m) => ({ ...m })),
      camIndex,
      camLabel: CAMERAS[camIndex].label,
    }),
    setCamera: (idx: number) => {
      camIndex = ((idx % CAMERAS.length) + CAMERAS.length) % CAMERAS.length;
      table.setGantryVisible(CAMERAS[camIndex].showGantry);
      camPos.copy(CAMERAS[camIndex].pos);
      camLook.copy(CAMERAS[camIndex].look);
      venue.camera.position.copy(camPos);
      venue.camera.lookAt(camLook);
      const btn = app.querySelector('#pk-cam');
      if (btn) btn.textContent = `View: ${CAMERAS[camIndex].label}`;
    },
    startMatch: (sel: Partial<MatchSelection>) => {
      hud.closeModal();
      startGame({
        mode: sel.mode ?? 'first7',
        foe: sel.foe ?? 'junie',
        target: sel.target ?? 7,
        challengeId: sel.challengeId,
      });
    },
    setPuck: (x: number, z: number, vx = 0, vz = 0) => {
      state.puck.x = x;
      state.puck.z = z;
      state.puck.vx = vx;
      state.puck.vz = vz;
      state.puck.active = true;
    },
    setMallet: (side: 0 | 1, x: number, z: number) => {
      const c = clampMalletPosition(side, x, z);
      state.mallets[side].x = c.x;
      state.mallets[side].z = c.z;
      state.mallets[side].targetX = c.x;
      state.mallets[side].targetZ = c.z;
    },
    closeModal: () => hud.closeModal(),
    openSetup: () => hud.openSetup(true),
    openLocker: () => hud.openLocker(() => hud.openSetup(true)),
    openChallenges: () => hud.openChallenges(() => hud.openSetup(true)),
    scene: venue.scene,
    camera: venue.camera,
    renderer: venue.renderer,
    table,
  },
});

requestAnimationFrame(tick);
