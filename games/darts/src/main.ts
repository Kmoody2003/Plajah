// 3D Pub Darts inside the Blue Lantern Club & Lounge.
// Uses shared parlorKit (venue, HUD, audio, regulars, locker) and deterministic 3D ballistics (playkit/physics/darts.ts).

import * as THREE from 'three';
import {
  BOARD_SPEC,
  activePlayer,
  applyDartThrow,
  createDartsMatch,
  parseBedLabel,
  planAiDartThrow,
  simulateDartThrow,
  startNextLeg,
  suggestCheckout,
  targetPointForBed,
  threeDartAverage,
  type DartFlightResult,
  type DartsMatchState,
  type DartsMode,
  type TrajectorySample,
} from '../../../playkit/physics/darts';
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
import { buildDartboardRig, type DartAppearance } from './board3d';

const GAME_KEY = 'darts';

const CHALLENGES: ChallengeSpec[] = [
  {
    id: 'darts.180',
    title: '180 Club',
    goal: 'Score as high as possible in 3 darts (100★ · 140★★ · 180★★★)',
    tip: 'Aim dead-center on Triple 20 and release right inside the gold sweet spot.',
  },
  {
    id: 'darts.bull',
    title: 'Bullseye Run',
    goal: '6 darts at the Bull (Inner = 2 pts, Outer = 1 pt; 4★ · 7★★ · 10★★★)',
    tip: 'Keep the reticle centered on the crimson inner bull and steady your release.',
  },
  {
    id: 'darts.121',
    title: 'Checkout 121',
    goal: 'Finish 121 Double-Out within 6 darts (6★ · 5★★ · 3★★★)',
    tip: 'Follow the green checkout marker: T20 · T11 · D14 (or T20 · 11 · Bull).',
  },
];

const LOCKER_ITEMS: LockerItem[] = [
  {
    id: 'barrel-brass',
    kind: 'barrel',
    name: 'House Brass',
    about: 'Balanced club brass barrels with classic knurling.',
    swatchColor: '#d9a74a',
    swatchAccent: '#3b260b',
    unlockedBy: () => true,
  },
  {
    id: 'barrel-tungsten',
    kind: 'barrel',
    name: '90% Tungsten',
    about: 'Slim machined tungsten alloy for tight triple groupings.',
    swatchColor: '#c8d0da',
    swatchAccent: '#1a3052',
    needText: 'Win 1 match or earn 3 ★',
    unlockedBy: (p) => totalWins(p) >= 1 || totalStars(p) >= 3,
  },
  {
    id: 'barrel-obsidian',
    kind: 'barrel',
    name: 'Black Titanium',
    about: 'Stealth coated barrels inlaid with 24k gold grip rings.',
    swatchColor: '#252830',
    swatchAccent: '#d9a74a',
    needText: 'Win 3 matches or beat Carmen / Deacon',
    unlockedBy: (p) => totalWins(p) >= 3 || (p.wins.carmen ?? 0) > 0 || (p.wins.deacon ?? 0) > 0,
  },
  {
    id: 'flight-lantern',
    kind: 'flight',
    name: 'Blue Lantern',
    about: 'Signature cobalt-blue club crest 4-fin flights.',
    swatchColor: '#163c78',
    swatchAccent: '#f2c94c',
    unlockedBy: () => true,
  },
  {
    id: 'flight-emerald',
    kind: 'flight',
    name: 'Emerald Club',
    about: 'Deep parlor green tournament flights with gold trim.',
    swatchColor: '#0e4a2b',
    swatchAccent: '#f2c94c',
    needText: 'Earn 3 Challenge ★',
    unlockedBy: (p) => totalStars(p) >= 3,
  },
  {
    id: 'flight-gold',
    kind: 'flight',
    name: 'Crimson Crown',
    about: 'Championship crimson & gold star flights.',
    swatchColor: '#7a1922',
    swatchAccent: '#f7d46c',
    needText: 'Earn 6 ★ or beat Deacon',
    unlockedBy: (p) => totalStars(p) >= 6 || (p.wins.deacon ?? 0) > 0,
  },
];

interface CameraPreset {
  label: string;
  pos: THREE.Vector3;
  look: THREE.Vector3;
}

const CAMERAS: CameraPreset[] = [
  { label: 'oche', pos: new THREE.Vector3(0, 0.02, 1.24), look: new THREE.Vector3(0, 0.0, 0) },
  { label: 'close-up', pos: new THREE.Vector3(0, 0.03, 0.68), look: new THREE.Vector3(0, 0.0, 0) },
  { label: 'room', pos: new THREE.Vector3(1.18, 0.14, 2.68), look: new THREE.Vector3(0, -0.1, 0.1) },
];

interface ActiveDartVisual {
  mesh: THREE.Group;
  flight: DartFlightResult;
  elapsed: number;
  state: 'flying' | 'embedded' | 'bouncing' | 'fallen';
  embedTimer: number;
  resolved: boolean;
}

interface ChallengeRun {
  spec: ChallengeSpec;
  dartsThrown: number;
  maxDarts: number;
  points: number;
  remaining: number;
  dartLabels: string[];
  finished: boolean;
}

const app = document.getElementById('app')!;

// Extra game HUD strips (darts-in-visit + checkout suggester, pull-back sweet-spot meter, callout banner)
const stripEl = document.createElement('div');
stripEl.className = 'darts-strip';
stripEl.hidden = true;

const meterEl = document.createElement('div');
meterEl.className = 'darts-meter';
meterEl.hidden = true;
meterEl.setAttribute('aria-label', 'Hold and release in gold sweet spot to throw');
meterEl.innerHTML = `<div class="fill"></div><div class="sweet"></div><div class="knob">HOLD</div>`;

const calloutEl = document.createElement('div');
calloutEl.className = 'darts-callout';

app.append(stripEl, meterEl, calloutEl);

const audio = new ParlorAudio();

// Venue: brick wall behind cabinet at z = -0.22, floor at y = -1.73 so bullseye sits at y = 0!
const venue = await createParlorVenue(app, {
  gameId: 'darts',
  width: 6.2,
  length: 6.4,
  height: 3.25,
  floorY: -BOARD_SPEC.bullHeight,
  centerZ: 2.98,
  mood: 'club',
  archOnFarWall: false,
  posters: true,
  overheadLamps: [{ x: 0, y: 0.96, z: 1.55, shadeColor: 0x0b4a2c, intensity: 11 }],
});

const rig = buildDartboardRig(venue.materials, -BOARD_SPEC.bullHeight);
venue.scene.add(rig.group);

// ---- Game State ----
let currentSelection: MatchSelection = { mode: '501', foe: 'junie', target: 1 };
let match: DartsMatchState | null = null;
let challenge: ChallengeRun | null = null;
let camIndex = 0;
let camPos = CAMERAS[0].pos.clone();
let camLook = CAMERAS[0].look.clone();
let camFocusOverride: { pos: THREE.Vector3; look: THREE.Vector3; timer: number } | null = null;

let activeDarts: ActiveDartVisual[] = [];
let clearBoardTimer = 0;
let aiWaitTimer = 0;
let legPauseTimer = 0;
let calloutTimer = 0;

// Player aiming & pull-back throw state
let aimRawX = 0;
let aimRawY = 0.103; // Start aimed near T20!
let aimX = 0;
let aimY = 0.103;
let swayPhase = 0;
let charging = false;
let chargeVal = 0;
let chargeDir = 1;
let chargePointerId: number | null = null;
let chargeStartClientY = 0;
let chargeByDrag = false;
const keysHeld = new Set<string>();
let prevGamepadFire = false;
let prevGamepadCam = false;

function getAppearance(): DartAppearance {
  const p = loadProgress(GAME_KEY);
  return {
    barrelId: p.worn.barrel ?? 'barrel-brass',
    flightId: p.worn.flight ?? 'flight-lantern',
  };
}

function showCallout(text: string, ms = 1400): void {
  if (!text) return;
  calloutEl.textContent = text;
  calloutEl.classList.add('show');
  window.clearTimeout(calloutTimer);
  calloutTimer = window.setTimeout(() => calloutEl.classList.remove('show'), ms);
}

function clearBoardDarts(): void {
  for (const d of activeDarts) {
    venue.scene.remove(d.mesh);
  }
  activeDarts = [];
}

function isHumanTurn(): boolean {
  if (hud.modalOpen) return false;
  if (challenge) return !challenge.finished;
  if (!match || match.phase !== 'playing') return false;
  if (currentSelection.foe === 'friend' || currentSelection.foe === 'solo') return true;
  return match.currentPlayer === 0;
}

function canAcceptThrow(): boolean {
  if (!isHumanTurn()) return false;
  if (clearBoardTimer > 0 || legPauseTimer > 0) return false;
  // Wait for any currently flying dart to land first
  return !activeDarts.some((d) => d.state === 'flying');
}

function currentCheckout(): string[] | null {
  if (challenge?.spec.id === 'darts.121') {
    const left = Math.min(3, Math.max(1, challenge.maxDarts - challenge.dartsThrown)) as 1 | 2 | 3;
    return suggestCheckout(challenge.remaining, left, true);
  }
  if (!match || (match.mode !== '501' && match.mode !== '301')) return null;
  const p = activePlayer(match);
  return suggestCheckout(p.score, match.dartsLeftInVisit, match.doubleOut);
}

function syncHud(): void {
  const co = currentCheckout();

  // Checkout visual target marker on the 3D board
  if (isHumanTurn() && co && co.length > 0) {
    const parsed = parseBedLabel(co[0]);
    rig.setCheckoutMarker(parsed ? targetPointForBed(parsed.sector, parsed.multiplier) : null);
  } else if (isHumanTurn() && match?.mode === 'clock') {
    const t = activePlayer(match).clockTarget;
    rig.setCheckoutMarker(t <= 20 ? targetPointForBed(t, 1) : targetPointForBed(25, 2));
  } else if (isHumanTurn() && challenge?.spec.id === 'darts.bull') {
    rig.setCheckoutMarker({ x: 0, y: 0 });
  } else if (isHumanTurn() && challenge?.spec.id === 'darts.180') {
    rig.setCheckoutMarker(targetPointForBed(20, 3));
  } else {
    rig.setCheckoutMarker(null);
  }

  if (challenge) {
    const ch = challenge;
    hud.setScore({
      leftName: ch.spec.title,
      leftSub: `Darts: ${ch.dartsThrown}/${ch.maxDarts}`,
      leftScore: ch.spec.id === 'darts.121' ? ch.remaining : ch.points,
      rightName: 'Target',
      rightSub: ch.spec.id === 'darts.121' ? 'Double-Out' : ch.spec.id === 'darts.bull' ? '10 pts = ★★★' : '180 = ★★★',
      rightScore: ch.spec.id === 'darts.121' ? 0 : ch.spec.id === 'darts.bull' ? 10 : 180,
      centerLabel: ch.spec.id === 'darts.121' ? 'REM' : 'PTS',
      activeSide: 0,
    });
    stripEl.hidden = false;
    const recent = ch.dartLabels.slice(-3);
    const pips = [0, 1, 2]
      .map((i) =>
        recent[i]
          ? `<span class="pip hit">${recent[i]}</span>`
          : `<span class="pip empty">•</span>`,
      )
      .join('');
    const coHtml = co ? `<span class="checkout">Checkout: ${co.join(' · ')}</span>` : '';
    stripEl.innerHTML = `${pips}${coHtml}`;
    meterEl.hidden = ch.finished || hud.modalOpen;
    rig.updateCabinetChalkboards(null, {
      challengeTitle: ch.spec.title,
      leftLines: [
        `Darts: ${ch.dartsThrown} / ${ch.maxDarts}`,
        ch.spec.id === 'darts.121' ? `Left: ${ch.remaining}` : `Score: ${ch.points}`,
        recent.join(' · ') || 'Ready',
      ],
      rightLines: [
        co ? co.join(' · ') : ch.spec.id === 'darts.bull' ? 'Aim Bull!' : 'Aim T20!',
        ch.spec.tip.slice(0, 26),
      ],
    });
    return;
  }

  if (!match) {
    hud.setScore(null);
    stripEl.hidden = true;
    meterEl.hidden = true;
    rig.updateCabinetChalkboards(null);
    return;
  }

  const p0 = match.players[0];
  const p1 = match.players[1] ?? null;
  const foeReg =
    currentSelection.foe !== 'friend' && currentSelection.foe !== 'solo'
      ? regularById(currentSelection.foe)
      : null;

  const fmtScore = (p: typeof p0) => {
    if (match!.mode === 'clock') return p.clockTarget <= 20 ? `#${p.clockTarget}` : p.clockTarget === 21 ? 'Bull' : 'Win';
    return p.score;
  };
  const fmtSub = (p: typeof p0) => {
    if (match!.mode === '501' || match!.mode === '301') {
      const avg = p.dartsThrown > 0 ? threeDartAverage(p).toFixed(1) : '—';
      return `Legs ${p.legsWon}/${match!.legsToWin} · Avg ${avg}`;
    }
    if (match!.mode === 'cricket') return `Legs ${p.legsWon}/${match!.legsToWin} · Cricket`;
    return `Legs ${p.legsWon}/${match!.legsToWin} · ${p.dartsThrown} darts`;
  };

  hud.setScore({
    leftName: p0.name,
    leftSub: fmtSub(p0),
    leftScore: fmtScore(p0),
    rightName: p1 ? p1.name : 'Solo Practice',
    rightSub: p1 ? fmtSub(p1) : `${match.mode.toUpperCase()} · ${match.doubleOut ? 'Double Out' : 'Straight'}`,
    rightScore: p1 ? fmtScore(p1) : p0.dartsThrown,
    rightPortrait: foeReg?.portraitUrl,
    centerLabel: match.mode === 'clock' ? 'NEXT' : match.mode.toUpperCase(),
    activeSide: match.phase === 'playing' ? match.currentPlayer : null,
  });

  stripEl.hidden = false;
  const pips = [0, 1, 2]
    .map((i) => {
      const d = match!.visitDarts[i];
      return d
        ? `<span class="pip hit">${d.label}</span>`
        : `<span class="pip empty">•</span>`;
    })
    .join('');
  const coHtml =
    isHumanTurn() && co && co.length > 0
      ? `<span class="checkout">Out: ${co.join(' · ')}</span>`
      : '';
  stripEl.innerHTML = `${pips}${coHtml}`;
  meterEl.hidden = !isHumanTurn() || hud.modalOpen;
  rig.updateCabinetChalkboards(match, { checkout: co });
}

function launchDart(opts: {
  aimX: number;
  aimY: number;
  releaseError?: number;
  scatterX?: number;
  scatterY?: number;
  speed?: number;
  isOpponent?: boolean;
}): DartFlightResult {
  audio.wake();
  audio.play('dartThrow', 0.72, THREE.MathUtils.clamp(opts.aimX * 2, -0.6, 0.6));

  const flight = simulateDartThrow({
    aimX: opts.aimX,
    aimY: opts.aimY,
    releaseError: opts.releaseError ?? 0,
    scatterX: opts.scatterX ?? 0,
    scatterY: opts.scatterY ?? 0,
    speed: opts.speed ?? BOARD_SPEC.defaultSpeed,
  });

  const mesh = rig.createDartMesh(getAppearance(), opts.isOpponent);
  const s0 = flight.samples[0];
  mesh.position.set(s0.x, s0.y, s0.z);
  mesh.rotation.set(s0.pitch, s0.yaw, 0, 'YXZ');
  venue.scene.add(mesh);

  activeDarts.push({
    mesh,
    flight,
    elapsed: 0,
    state: 'flying',
    embedTimer: 0,
    resolved: false,
  });

  return flight;
}

function finishChallenge(): void {
  const ch = challenge;
  if (!ch || ch.finished) return;
  ch.finished = true;

  let stars: 0 | 1 | 2 | 3 = 0;
  let subtitle = '';
  if (ch.spec.id === 'darts.180') {
    stars = ch.points >= 180 ? 3 : ch.points >= 140 ? 2 : ch.points >= 100 ? 1 : 0;
    subtitle = stars === 3 ? 'Maximum 180! Pure perfection.' : `Scored ${ch.points} across 3 darts.`;
  } else if (ch.spec.id === 'darts.bull') {
    stars = ch.points >= 10 ? 3 : ch.points >= 7 ? 2 : ch.points >= 4 ? 1 : 0;
    subtitle = stars === 3 ? 'Dead-eye bullseye mastery!' : `Collected ${ch.points} bullseye points.`;
  } else if (ch.spec.id === 'darts.121') {
    const cleared = ch.remaining === 0;
    stars = !cleared ? 0 : ch.dartsThrown <= 3 ? 3 : ch.dartsThrown <= 5 ? 2 : 1;
    subtitle = cleared
      ? `Checked out 121 in ${ch.dartsThrown} darts!`
      : `${ch.remaining} remaining after ${ch.maxDarts} darts.`;
  }

  recordChallengeStars(GAME_KEY, ch.spec.id, stars);
  if (stars >= 2) audio.fanfare(stars === 3);
  else if (stars === 1) audio.play('chime', 0.8);
  else audio.play('buzzer', 0.7);

  syncHud();
  window.setTimeout(() => {
    if (challenge !== ch) return;
    hud.showMatchOver({
      title: stars > 0 ? `${ch.spec.title} Cleared!` : `${ch.spec.title} Complete`,
      subtitle,
      leftName: 'You',
      leftScore: ch.spec.id === 'darts.121' ? (ch.remaining === 0 ? 'OUT' : ch.remaining) : ch.points,
      rightName: 'Darts',
      rightScore: ch.dartsThrown,
      starsEarned: stars,
      stats: [
        ['Throws', ch.dartLabels.join(' · ') || '—'],
        ['Best Target', ch.spec.goal],
      ],
      onAgain: () => startGame({ ...currentSelection, challengeId: ch.spec.id }),
      onMenu: () => hud.openSetup(false),
    });
  }, 900);
}

function onDartLanded(visual: ActiveDartVisual): void {
  const { hit } = visual.flight;
  const pan = THREE.MathUtils.clamp(hit.x * 2.5, -0.8, 0.8);

  if (hit.bouncedOut) {
    audio.play('dartWire', 0.95, pan);
    showCallout('WIRE BOUNCE!');
  } else if (hit.hitWire) {
    audio.play('dartWire', 0.55, pan);
    audio.play('dartSisal', 0.72, pan);
  } else if (hit.ring === 'miss') {
    audio.play('dartWood', 0.78, pan);
  } else {
    audio.play('dartSisal', 0.92, pan);
  }

  // Brief celebratory close-up zoom on Bullseye or Triple 20
  if (camIndex === 0 && (hit.ring === 'innerBull' || hit.label === 'T20')) {
    camFocusOverride = {
      pos: new THREE.Vector3(hit.x * 0.55, hit.y * 0.55 + 0.02, 0.64),
      look: new THREE.Vector3(hit.x * 0.75, hit.y * 0.75, 0),
      timer: 0.78,
    };
  }

  // Challenge handling
  if (challenge) {
    const ch = challenge;
    ch.dartsThrown += 1;
    ch.dartLabels.push(hit.label);

    if (ch.spec.id === 'darts.180') {
      ch.points += hit.score;
      showCallout(ch.points === 180 ? 'ONE HUNDRED AND EIGHTY!' : hit.label);
      if (ch.dartsThrown >= ch.maxDarts) finishChallenge();
    } else if (ch.spec.id === 'darts.bull') {
      const add = hit.ring === 'innerBull' ? 2 : hit.ring === 'outerBull' ? 1 : 0;
      ch.points += add;
      showCallout(add === 2 ? 'BULLSEYE (+2)' : add === 1 ? 'OUTER BULL (+1)' : hit.label);
      if (ch.dartsThrown % 3 === 0 && ch.dartsThrown < ch.maxDarts) {
        clearBoardTimer = 1.05;
      }
      if (ch.dartsThrown >= ch.maxDarts) finishChallenge();
    } else if (ch.spec.id === 'darts.121') {
      const next = ch.remaining - hit.score;
      const bust = next < 0 || next === 1 || (next === 0 && !hit.isDouble);
      if (bust) {
        showCallout('BUST!');
        audio.play('buzzer', 0.75);
      } else {
        ch.remaining = next;
        showCallout(next === 0 ? 'CHECKOUT 121!' : `${hit.label} (${next} left)`);
      }
      if (ch.remaining === 0 || ch.dartsThrown >= ch.maxDarts) {
        finishChallenge();
      } else if (ch.dartsThrown % 3 === 0) {
        clearBoardTimer = 1.1;
      }
    }
    syncHud();
    return;
  }

  if (!match) return;
  const throwerName = activePlayer(match).name;
  const outcome = applyDartThrow(match, hit);

  if (outcome.callout) showCallout(outcome.callout, outcome.wonLeg ? 1900 : 1250);
  if (outcome.busted) {
    audio.play('buzzer', 0.78);
    hud.setNote(`${throwerName} busted! Score reverts.`, 2800);
  } else if (outcome.callout === 'ONE HUNDRED AND EIGHTY!') {
    audio.fanfare(true);
    audio.play('cheer', 0.85);
    hud.setNote(`Maximum 180 by ${throwerName}!`, 3600);
  } else if (hit.ring === 'innerBull') {
    audio.play('chime', 0.82);
  }

  if (outcome.wonMatch) {
    const won = match.winner === 0;
    audio.fanfare(won);
    if (won) audio.play('cheer', 0.8);
    const foeId =
      currentSelection.foe !== 'friend' && currentSelection.foe !== 'solo'
        ? currentSelection.foe
        : null;
    recordResult(GAME_KEY, foeId, won, Math.round(threeDartAverage(match.players[0])));
    const m = match;
    syncHud();
    window.setTimeout(() => {
      if (match !== m) return;
      const p0 = m.players[0];
      const p1 = m.players[1] ?? null;
      hud.showMatchOver({
        title: p1 ? (won ? 'Match Won!' : `${p1.name} Wins`) : 'Leg Complete!',
        subtitle: p1
          ? won
            ? `Clean finish at the Blue Lantern oche.`
            : `${p1.name} closed out the leg.`
          : `Cleared ${m.mode.toUpperCase()} in ${p0.dartsThrown} darts.`,
        leftName: p0.name,
        leftScore: p1 ? p0.legsWon : p0.dartsThrown,
        rightName: p1 ? p1.name : 'Darts',
        rightScore: p1 ? p1.legsWon : p0.highestVisit,
        stats: [
          ['3-Dart Average', threeDartAverage(p0).toFixed(1)],
          ['Highest Visit', p0.highestVisit],
          ['Darts Thrown', p0.dartsThrown],
          ['Bullseyes / 180s', `${p0.bulls} / ${p0.ton80s}`],
        ],
        onAgain: () => startGame(currentSelection),
        onMenu: () => hud.openSetup(false),
      });
    }, 1150);
    return;
  }

  if (outcome.wonLeg) {
    audio.fanfare(true);
    hud.setNote(`${throwerName} takes Leg ${match.legNumber}! Next leg starting…`, 2400);
    legPauseTimer = 1.8;
    syncHud();
    return;
  }

  if (outcome.visitEnded) {
    clearBoardTimer = 1.25;
    if (match.playerCount === 2) {
      const nextName = activePlayer(match).name;
      hud.setNote(`${nextName} to the oche.`, 2200);
    }
  } else if (!isHumanTurn()) {
    aiWaitTimer = 0.72;
  }

  syncHud();
}

function triggerPlayerThrow(): void {
  if (!canAcceptThrow()) return;
  // Sweet spot is 0.72..0.88 (center 0.80)
  const relErr = (chargeVal - 0.80) * 1.45;
  // Slight natural scatter scaled by how far outside the gold sweet spot you released
  const sweetDist = Math.max(0, Math.abs(chargeVal - 0.80) - 0.08);
  const spread = 0.002 + sweetDist * 0.032;
  const ang = Math.random() * Math.PI * 2;
  const mag = Math.random() * spread;

  launchDart({
    aimX,
    aimY,
    releaseError: relErr,
    scatterX: Math.cos(ang) * mag,
    scatterY: Math.sin(ang) * mag,
    isOpponent: match?.currentPlayer === 1 && currentSelection.foe === 'friend',
  });

  charging = false;
  chargeVal = 0;
  chargePointerId = null;
  meterEl.style.setProperty('--p', '0');
  const knob = meterEl.querySelector('.knob');
  if (knob) knob.textContent = 'HOLD';
}

function startGame(sel: MatchSelection): void {
  currentSelection = { ...sel };
  clearBoardDarts();
  clearBoardTimer = 0;
  aiWaitTimer = 0;
  legPauseTimer = 0;
  camFocusOverride = null;
  charging = false;
  chargeVal = 0;
  meterEl.style.setProperty('--p', '0');

  if (sel.challengeId) {
    const spec = CHALLENGES.find((c) => c.id === sel.challengeId) ?? CHALLENGES[0];
    match = null;
    challenge = {
      spec,
      dartsThrown: 0,
      maxDarts: spec.id === 'darts.180' ? 3 : 6,
      points: 0,
      remaining: spec.id === 'darts.121' ? 121 : 0,
      dartLabels: [],
      finished: false,
    };
    const startPt = spec.id === 'darts.bull' ? { x: 0, y: 0 } : targetPointForBed(20, 3);
    aimRawX = startPt.x;
    aimRawY = startPt.y;
    hud.setNote(spec.tip, 4800);
    syncHud();
    return;
  }

  challenge = null;
  const mode = (['501', '301', 'cricket', 'clock'].includes(sel.mode) ? sel.mode : '501') as DartsMode;
  const foeName =
    sel.foe === 'friend'
      ? 'Player 2'
      : sel.foe === 'solo'
        ? null
        : regularById(sel.foe).shortName;

  match = createDartsMatch({
    mode,
    playerNames: foeName ? ['You', foeName] : ['You'],
    doubleOut: true,
    legsToWin: Math.max(1, sel.target || 1),
  });

  const startPt = mode === 'clock' ? targetPointForBed(1, 1) : targetPointForBed(20, 3);
  aimRawX = startPt.x;
  aimRawY = startPt.y;
  hud.setNote(
    foeName
      ? `First to ${match.legsToWin} ${match.legsToWin === 1 ? 'leg' : 'legs'} vs ${foeName}. Hold & release in gold to throw.`
      : `Solo ${mode.toUpperCase()} — aim on the board, hold & release in gold to throw.`,
    4500,
  );
  syncHud();
}

const hud = new ParlorHud(
  app,
  {
    gameKey: GAME_KEY,
    title: 'Blue Lantern Darts',
    subtitle: 'Regulation bristle board, true 3D ballistics, and open cabinet chalkboards.',
    modes: [
      { id: '501', label: '501 Double Out' },
      { id: '301', label: '301 Double Out' },
      { id: 'cricket', label: 'Cricket' },
      { id: 'clock', label: 'Around the Clock' },
    ],
    defaultMode: '501',
    targetOptions: [
      { value: 1, label: '1 Leg' },
      { value: 2, label: 'First to 2' },
      { value: 3, label: 'First to 3' },
    ],
    defaultTarget: 1,
    allowLocalTwoPlayer: true,
    controlsHelp: [
      ['Mouse / Touch', 'Point on the board to aim. Press & hold (or pull down on the Throw Meter), then release inside the gold sweet spot.'],
      ['Keyboard', 'Arrows or WASD aim the reticle · Hold Space/Enter & release to throw · C cycles camera.'],
      ['Gamepad', 'Left Stick aims · Hold A or RT and release to throw · Y changes camera view.'],
    ],
    rulesHelp: [
      '501 & 301: Start at 501 or 301 and reach exact zero ending on a Double or Inner Bull. Going below 0, leaving 1, or hitting 0 without a double is a Bust.',
      'Cricket: Close 20, 19, 18, 17, 16, 15, and Bull with 3 marks each. Extra marks score points until your opponent closes that number.',
      'Around the Clock: Hit numbers 1 through 20 in order, then finish on the Bullseye.',
    ],
    challenges: CHALLENGES,
    lockerItems: LOCKER_ITEMS,
    cameraLabels: CAMERAS.map((c) => c.label),
  },
  {
    onStart: (sel) => startGame(sel),
    onCamera: (idx) => {
      camIndex = idx % CAMERAS.length;
      camFocusOverride = null;
    },
    onMuteToggle: () => {
      audio.wake();
      audio.mute(!audio.isMuted);
      return audio.isMuted;
    },
    onEquip: (item) => {
      hud.setNote(`Equipped ${item.name}.`, 2000);
    },
  },
);

// ---- Input Handling: Board Raycast, Pull-Back Release, Keyboard, Gamepad ----
const raycaster = new THREE.Raycaster();
const boardPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const rayHit = new THREE.Vector3();

function updateAimFromClient(clientX: number, clientY: number): void {
  const rect = venue.canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, venue.camera);
  if (raycaster.ray.intersectPlane(boardPlane, rayHit)) {
    const r = Math.hypot(rayHit.x, rayHit.y);
    const maxR = BOARD_SPEC.outerRadius * 0.96;
    if (r > maxR) {
      aimRawX = (rayHit.x / r) * maxR;
      aimRawY = (rayHit.y / r) * maxR;
    } else {
      aimRawX = rayHit.x;
      aimRawY = rayHit.y;
    }
  }
}

venue.canvas.addEventListener('pointermove', (e) => {
  if (hud.modalOpen) return;
  if (charging && chargePointerId === e.pointerId) {
    // Allow pull-down gesture to directly dial the throw meter if pulled noticeably
    const dy = e.clientY - chargeStartClientY;
    if (dy > 16) {
      chargeByDrag = true;
      chargeVal = THREE.MathUtils.clamp(dy / 160, 0.05, 1);
    }
    return;
  }
  if (isHumanTurn()) {
    updateAimFromClient(e.clientX, e.clientY);
  }
});

venue.canvas.addEventListener('pointerdown', (e) => {
  audio.wake();
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  if (!canAcceptThrow()) return;
  updateAimFromClient(e.clientX, e.clientY);
  charging = true;
  chargeVal = 0.08;
  chargeDir = 1;
  chargePointerId = e.pointerId;
  chargeStartClientY = e.clientY;
  chargeByDrag = false;
  venue.canvas.setPointerCapture?.(e.pointerId);
});

const releaseCanvasPointer = (e: PointerEvent) => {
  if (!charging || chargePointerId !== e.pointerId) return;
  triggerPlayerThrow();
};
venue.canvas.addEventListener('pointerup', releaseCanvasPointer);
venue.canvas.addEventListener('pointercancel', () => {
  charging = false;
  chargeVal = 0;
  chargePointerId = null;
});

// Dedicated side pull-down throw meter
meterEl.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  audio.wake();
  if (!canAcceptThrow()) return;
  charging = true;
  chargePointerId = e.pointerId;
  chargeStartClientY = e.clientY;
  chargeByDrag = true;
  chargeVal = 0.1;
  meterEl.setPointerCapture?.(e.pointerId);
});
meterEl.addEventListener('pointermove', (e) => {
  if (!charging || chargePointerId !== e.pointerId) return;
  const rect = meterEl.getBoundingClientRect();
  const frac = 1 - (e.clientY - rect.top) / rect.height;
  chargeVal = THREE.MathUtils.clamp(frac, 0.05, 1);
});
meterEl.addEventListener('pointerup', (e) => {
  if (!charging || chargePointerId !== e.pointerId) return;
  triggerPlayerThrow();
});

window.addEventListener('keydown', (e) => {
  if (hud.modalOpen) return;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keysHeld.add(e.code);
  if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat && canAcceptThrow()) {
    audio.wake();
    charging = true;
    chargeVal = 0.08;
    chargeDir = 1;
    chargeByDrag = false;
  }
  if (e.code === 'KeyC') {
    camIndex = (camIndex + 1) % CAMERAS.length;
    camFocusOverride = null;
    const btn = app.querySelector('#pk-cam');
    if (btn) btn.textContent = `View: ${CAMERAS[camIndex].label}`;
  }
});

window.addEventListener('keyup', (e) => {
  keysHeld.delete(e.code);
  if ((e.code === 'Space' || e.code === 'Enter') && charging) {
    triggerPlayerThrow();
  }
});

// Sample trajectory smoothly at elapsed time t
function sampleTrajectory(samples: TrajectorySample[], t: number): TrajectorySample {
  if (samples.length === 0) {
    return { t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: -1, pitch: 0, yaw: 0 };
  }
  if (t <= samples[0].t) return samples[0];
  const last = samples[samples.length - 1];
  if (t >= last.t) return last;

  for (let i = 1; i < samples.length; i++) {
    const b = samples[i];
    if (b.t >= t) {
      const a = samples[i - 1];
      const span = Math.max(1e-6, b.t - a.t);
      const u = (t - a.t) / span;
      return {
        t,
        x: THREE.MathUtils.lerp(a.x, b.x, u),
        y: THREE.MathUtils.lerp(a.y, b.y, u),
        z: THREE.MathUtils.lerp(a.z, b.z, u),
        vx: THREE.MathUtils.lerp(a.vx, b.vx, u),
        vy: THREE.MathUtils.lerp(a.vy, b.vy, u),
        vz: THREE.MathUtils.lerp(a.vz, b.vz, u),
        pitch: THREE.MathUtils.lerp(a.pitch, b.pitch, u),
        yaw: THREE.MathUtils.lerp(a.yaw, b.yaw, u),
      };
    }
  }
  return last;
}

// ---- Main Animation Loop ----
let lastTs = performance.now();
function tick(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;

  // Keyboard & Gamepad reticle movement
  if (isHumanTurn()) {
    const kbSpeed = 0.24;
    let dx = 0;
    let dy = 0;
    if (keysHeld.has('ArrowLeft') || keysHeld.has('KeyA')) dx -= 1;
    if (keysHeld.has('ArrowRight') || keysHeld.has('KeyD')) dx += 1;
    if (keysHeld.has('ArrowUp') || keysHeld.has('KeyW')) dy += 1;
    if (keysHeld.has('ArrowDown') || keysHeld.has('KeyS')) dy -= 1;

    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad) continue;
      const ax = Math.abs(pad.axes[0] ?? 0) > 0.14 ? pad.axes[0] : 0;
      const ay = Math.abs(pad.axes[1] ?? 0) > 0.14 ? -pad.axes[1] : 0;
      dx += ax;
      dy += ay;
      const fire = Boolean(pad.buttons[0]?.pressed || (pad.buttons[7]?.value ?? 0) > 0.35);
      if (fire && !prevGamepadFire && canAcceptThrow()) {
        audio.wake();
        charging = true;
        chargeVal = 0.08;
        chargeDir = 1;
        chargeByDrag = false;
      } else if (!fire && prevGamepadFire && charging) {
        triggerPlayerThrow();
      }
      prevGamepadFire = fire;

      const camBtn = Boolean(pad.buttons[3]?.pressed);
      if (camBtn && !prevGamepadCam) {
        camIndex = (camIndex + 1) % CAMERAS.length;
        camFocusOverride = null;
      }
      prevGamepadCam = camBtn;
      break;
    }

    if (dx !== 0 || dy !== 0) {
      aimRawX += dx * kbSpeed * dt;
      aimRawY += dy * kbSpeed * dt;
      const r = Math.hypot(aimRawX, aimRawY);
      const maxR = BOARD_SPEC.outerRadius * 0.96;
      if (r > maxR) {
        aimRawX = (aimRawX / r) * maxR;
        aimRawY = (aimRawY / r) * maxR;
      }
    }
  }

  // Organic breathing sway (steadies slightly while charging!)
  swayPhase += dt * (charging ? 1.65 : 2.1);
  const swayAmp = charging ? 0.0042 : 0.0068;
  aimX = aimRawX + Math.sin(swayPhase * 1.13) * swayAmp;
  aimY = aimRawY + Math.sin(swayPhase * 1.71 + 0.8) * swayAmp * 0.85;

  // Automatic throw charge oscillation when holding mouse/Space (not dragging)
  if (charging && !chargeByDrag) {
    chargeVal += chargeDir * dt * 1.18;
    if (chargeVal >= 1) {
      chargeVal = 1;
      chargeDir = -1;
    } else if (chargeVal <= 0.12) {
      chargeVal = 0.12;
      chargeDir = 1;
    }
  }

  if (charging) {
    meterEl.style.setProperty('--p', chargeVal.toFixed(3));
    const knob = meterEl.querySelector('.knob');
    if (knob) {
      knob.textContent = chargeVal >= 0.72 && chargeVal <= 0.88 ? 'NOW!' : `${Math.round(chargeVal * 100)}`;
    }
  }

  rig.updateReticle(aimX, aimY, charging ? chargeVal : 0, canAcceptThrow());

  // Pulse checkout halo gently
  if (rig.checkoutHalo.visible) {
    const s = 1 + Math.sin(now * 0.007) * 0.16;
    rig.checkoutHalo.scale.setScalar(s);
  }

  // Timers for visit board clearing, leg transitions, and AI turns
  if (legPauseTimer > 0) {
    legPauseTimer -= dt;
    if (legPauseTimer <= 0 && match && match.phase === 'legOver') {
      clearBoardDarts();
      startNextLeg(match);
      syncHud();
      if (!isHumanTurn()) aiWaitTimer = 0.85;
    }
  } else if (clearBoardTimer > 0) {
    clearBoardTimer -= dt;
    if (clearBoardTimer <= 0) {
      clearBoardDarts();
      if (match && match.phase === 'playing' && !isHumanTurn()) {
        aiWaitTimer = 0.65;
      }
      syncHud();
    }
  } else if (
    aiWaitTimer > 0 &&
    match &&
    match.phase === 'playing' &&
    !isHumanTurn() &&
    !activeDarts.some((d) => d.state === 'flying')
  ) {
    aiWaitTimer -= dt;
    if (aiWaitTimer <= 0) {
      const reg = regularById(currentSelection.foe);
      const plan = planAiDartThrow(match, reg.errorSpread, reg.nerve);
      launchDart({
        aimX: plan.aimX,
        aimY: plan.aimY,
        scatterX: plan.scatterX,
        scatterY: plan.scatterY,
        speed: plan.speed,
        isOpponent: true,
      });
    }
  }

  // Update flying, embedded (wobbling), and bouncing 3D darts
  for (const d of activeDarts) {
    if (d.state === 'flying') {
      // Visual flight slightly smoothed (0.82x real time) so the 3D parabola reads crisply
      d.elapsed += dt * 0.82;
      const sample = sampleTrajectory(d.flight.samples, d.elapsed);
      d.mesh.position.set(sample.x, sample.y, sample.z);
      d.mesh.rotation.set(sample.pitch, sample.yaw, d.elapsed * 9.5, 'YXZ');

      if (d.elapsed >= d.flight.flightTime) {
        if (d.flight.hit.bouncedOut && d.flight.bounceSamples.length > 0) {
          d.state = 'bouncing';
          d.elapsed = 0;
        } else {
          d.state = 'embedded';
          d.embedTimer = 0;
          // Tip embeds 11 mm into sisal bristle
          d.mesh.position.set(d.flight.hit.x, d.flight.hit.y, -0.011);
          d.mesh.rotation.set(d.flight.entryPitch, d.flight.entryYaw, 0, 'YXZ');
        }
        if (!d.resolved) {
          d.resolved = true;
          onDartLanded(d);
        }
      }
    } else if (d.state === 'embedded') {
      d.embedTimer += dt;
      if (d.embedTimer < 0.42) {
        const decay = Math.exp(-d.embedTimer * 9.5);
        const wobX = Math.sin(d.embedTimer * 58) * 0.065 * decay;
        const wobY = Math.cos(d.embedTimer * 49) * 0.045 * decay;
        d.mesh.rotation.set(d.flight.entryPitch + wobX, d.flight.entryYaw + wobY, 0, 'YXZ');
      }
    } else if (d.state === 'bouncing') {
      d.elapsed += dt;
      const bLast = d.flight.bounceSamples[d.flight.bounceSamples.length - 1];
      const s = sampleTrajectory(d.flight.bounceSamples, d.elapsed);
      d.mesh.position.set(s.x, s.y, s.z);
      d.mesh.rotation.set(s.pitch, s.yaw, d.elapsed * 11, 'YXZ');
      if (bLast && d.elapsed >= bLast.t) {
        d.state = 'fallen';
      }
    }
  }

  // Smooth camera tracking
  let targetPos = CAMERAS[camIndex].pos;
  let targetLook = CAMERAS[camIndex].look;
  if (camFocusOverride) {
    camFocusOverride.timer -= dt;
    if (camFocusOverride.timer <= 0) {
      camFocusOverride = null;
    } else {
      targetPos = camFocusOverride.pos;
      targetLook = camFocusOverride.look;
    }
  }
  const camAlpha = 1 - Math.exp(-dt * 6.5);
  camPos.lerp(targetPos, camAlpha);
  camLook.lerp(targetLook, camAlpha);
  venue.camera.position.copy(camPos);
  venue.camera.lookAt(camLook);

  venue.render();
  requestAnimationFrame(tick);
}

// Start up ready inside Blue Lantern Club
hud.ready();
if (new URLSearchParams(location.search).has('practice')) {
  startGame({ mode: '501', foe: 'solo', target: 1 });
} else {
  // Show a welcoming live board behind the match setup modal
  startGame({ mode: '501', foe: 'junie', target: 1 });
  hud.openSetup(false);
}

// Screenshot & QA debug hook
Object.assign(window, {
  __darts: {
    state: () => ({
      mode: match?.mode ?? challenge?.spec.id ?? 'idle',
      match,
      challenge,
      camIndex,
      camLabel: CAMERAS[camIndex].label,
      aim: { x: aimX, y: aimY },
      dartsOnBoard: activeDarts.length,
    }),
    setCamera: (idx: number) => {
      camIndex = ((idx % CAMERAS.length) + CAMERAS.length) % CAMERAS.length;
      camFocusOverride = null;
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
        mode: sel.mode ?? '501',
        foe: sel.foe ?? 'junie',
        target: sel.target ?? 1,
        challengeId: sel.challengeId,
      });
    },
    throwAt: (x: number, y: number, opts?: { releaseError?: number; speed?: number }) =>
      launchDart({ aimX: x, aimY: y, releaseError: opts?.releaseError ?? 0, speed: opts?.speed }),
    closeModal: () => hud.closeModal(),
    openSetup: () => hud.openSetup(true),
    openLocker: () => hud.openLocker(() => hud.openSetup(true)),
    openChallenges: () => hud.openChallenges(() => hud.openSetup(true)),
    scene: venue.scene,
    camera: venue.camera,
    renderer: venue.renderer,
    board: rig,
  },
});

requestAnimationFrame(tick);
