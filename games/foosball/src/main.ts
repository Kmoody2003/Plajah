// Blue Lantern Club — 3D Tournament Foosball
// 8 interleaved rods (1-2-5-3 = 22 figures), swept foot kicks & tilt passes, overhead brass abacus,
// 4 Blue Lantern regulars, 2P local, 3 skill challenges & Club Locker.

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
  createFoosballState,
  FOOS_SPEC,
  selectBestRodForTeam,
  setRodTargetSlide,
  setRodTilt,
  slideForClosestFigure,
  stepFoosball,
  TEAM_RODS,
  triggerRodKick,
  type FoosAiProfile,
  type FoosballState,
} from '../../../playkit/physics/foosball';
import {
  buildFoosballView,
  type CabinetThemeId,
  type JerseyKitId,
} from './table3d';

const GAME_KEY = 'foosball';

const CHALLENGES: ChallengeSpec[] = [
  {
    id: 'five_bar',
    title: '5-Bar Sniper',
    goal: 'Score 3 goals directly from your 5-bar midfield rod against Otis (1 / 2 / 3 goals).',
    tip: 'Select rod 3 (Midfield) or use Auto, slide across the lane, and charge Space / Click to rifle it home!',
  },
  {
    id: 'bank_master',
    title: 'Bank Shot Master',
    goal: 'Score 3 angled wall-bank goals against Otis (1 / 2 / 3 bank goals).',
    tip: 'Slide laterally right as you strike with your 3-bar to whip the ball off the side walnut rail into the far corner!',
  },
  {
    id: 'shutout',
    title: 'Shutout Wall',
    goal: 'Score 3 goals against Carmen without conceding a single goal (1 / 2 / 3 clean goals).',
    tip: 'Keep your Goalie + Defense locked on the shooting lane and counter-attack on turnovers.',
  },
];

const LOCKER_ITEMS: LockerItem[] = [
  {
    id: 'walnut_emerald',
    kind: 'cabinet',
    name: 'Heritage Walnut',
    about: 'Polished walnut cabinet & classic emerald pitch.',
    swatchColor: '#7a4726',
    swatchAccent: '#14583b',
    unlockedBy: () => true,
  },
  {
    id: 'ebony_slate',
    kind: 'cabinet',
    name: 'Smoked Ebony',
    about: 'Charcoal ebony cabinet with gold-lined slate pitch.',
    swatchColor: '#222024',
    swatchAccent: '#203242',
    needText: 'Win 1 match or earn 2 ★',
    unlockedBy: (p) => totalWins(p) >= 1 || totalStars(p) >= 2,
  },
  {
    id: 'mahogany_crimson',
    kind: 'cabinet',
    name: 'Lantern Mahogany',
    about: 'Deep club mahogany & vintage sage turf.',
    swatchColor: '#5c221b',
    swatchAccent: '#1b5040',
    needText: 'Beat Carmen or earn 5 ★',
    unlockedBy: (p) => (p.wins.carmen ?? 0) >= 1 || totalStars(p) >= 5,
  },
  {
    id: 'club_classic',
    kind: 'kit',
    name: 'Navy & Crimson',
    about: 'Original Blue Lantern club jerseys.',
    swatchColor: '#1a428a',
    swatchAccent: '#a81f2a',
    unlockedBy: () => true,
  },
  {
    id: 'midnight_gold',
    kind: 'kit',
    name: 'Midnight & Gold',
    about: 'Tailored midnight gold vs emerald cream.',
    swatchColor: '#161d34',
    swatchAccent: '#f2c94c',
    needText: 'Beat Otis or earn 3 ★',
    unlockedBy: (p) => (p.wins.otis ?? 0) >= 1 || totalStars(p) >= 3,
  },
  {
    id: 'blue_lantern_pro',
    kind: 'kit',
    name: 'Blue Lantern Pro',
    about: 'House cobalt silver vs ruby velvet gold.',
    swatchColor: '#2474d6',
    swatchAccent: '#821432',
    needText: 'Beat Deacon or earn 8 ★',
    unlockedBy: (p) => (p.wins.deacon ?? 0) >= 1 || totalStars(p) >= 8,
  },
];

const CAMERA_VIEWS = [
  { label: 'player', pos: new THREE.Vector3(-0.08, 0.94, 1.18), look: new THREE.Vector3(0.02, 0.04, -0.02) },
  { label: 'broadcast', pos: new THREE.Vector3(-0.78, 1.02, 1.14), look: new THREE.Vector3(0.04, 0.03, 0) },
  { label: 'overhead', pos: new THREE.Vector3(0, 1.56, 0.14), look: new THREE.Vector3(0, 0.02, 0) },
] as const;

const ROD_LABELS: Record<number, string> = {
  0: 'Goalie',
  1: 'Defense',
  3: '5-Bar',
  5: '3-Bar',
};

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

async function boot(): Promise<void> {
  const host = document.getElementById('app')!;
  const venue = await createParlorVenue(host, {
    gameId: GAME_KEY,
    width: 7.2,
    length: 7.2,
    height: 3.35,
    floorY: -0.84,
    mood: 'club',
    archOnFarWall: true,
    posters: true,
    chalkboard: {
      title: 'Foosball',
      subtitle: 'Blue Lantern Club · Tournament',
      x: 3.54,
      y: 1.05,
      z: -0.25,
      ry: -Math.PI / 2,
    },
    overheadLamps: [{ x: 0, y: 1.48, z: 0, shadeColor: 0x0b4a2c, intensity: 16 }],
  });

  const view = buildFoosballView(venue.materials);
  venue.scene.add(view.group);

  const audio = new ParlorAudio();

  const initProg = loadProgress(GAME_KEY);
  view.setCabinetTheme((initProg.worn.cabinet as CabinetThemeId) || 'walnut_emerald');
  view.setJerseyKit((initProg.worn.kit as JerseyKitId) || 'club_classic');

  let state: FoosballState = createFoosballState({ targetGoals: 5, mode: 'match' });
  let selection: MatchSelection = { mode: 'standard', foe: 'junie', target: 5 };
  let activeAi: FoosAiProfile | null = regularById('junie');
  let camIndex = 0;
  let resultShown = false;

  // Player 1 rod control state
  let autoSelect = true;
  let manualRodSlot = 2; // 0=Goalie(0), 1=Def(1), 2=Mid(3), 3=Atk(5)
  let p2RodSlot = 2; // For 2P local: index into TEAM_RODS[1]
  let chargePower = 0;
  let isChargingKick = false;
  let p1Tilted = false;
  let p2Tilted = false;
  let pointerTargetZ = 0;
  let pointerActive = false;
  const keys = new Set<string>();

  // Vertical power-charge meter on the right (styled by hud.css)
  const powerMeter = document.createElement('div');
  powerMeter.className = 'power-meter';
  powerMeter.style.setProperty('--p', '0');
  powerMeter.innerHTML = '<i></i><b>KICK</b>';
  host.append(powerMeter);

  // Bottom-left compact rod selector + Kick / Tilt Pass buttons for mouse & touch
  const dock = document.createElement('div');
  dock.className = 'action-dock';
  dock.innerHTML = `
    <button class="pill" id="fb-auto" aria-pressed="true">Auto</button>
    <button class="pill" data-slot="0" aria-pressed="false">1·G</button>
    <button class="pill" data-slot="1" aria-pressed="false">2·D</button>
    <button class="pill" data-slot="2" aria-pressed="false">3·5B</button>
    <button class="pill" data-slot="3" aria-pressed="false">4·3B</button>
    <button class="pill main" id="fb-kick">Kick</button>
    <button class="pill" id="fb-tilt" aria-pressed="false">Tilt Pass</button>
  `;
  host.append(dock);

  const autoBtn = dock.querySelector<HTMLButtonElement>('#fb-auto')!;
  const slotBtns = Array.from(dock.querySelectorAll<HTMLButtonElement>('[data-slot]'));
  const kickBtn = dock.querySelector<HTMLButtonElement>('#fb-kick')!;
  const tiltBtn = dock.querySelector<HTMLButtonElement>('#fb-tilt')!;

  function getActiveP1Rods(): number[] {
    const primary = autoSelect
      ? selectBestRodForTeam(state, 0)
      : TEAM_RODS[0][manualRodSlot];
    // Classic tournament ergonomics: Goalie (0) and Defense (1) link naturally when defending!
    if (autoSelect && (primary === 0 || primary === 1)) return [0, 1];
    return [primary];
  }

  function syncDock(): void {
    const active = getActiveP1Rods();
    autoBtn.setAttribute('aria-pressed', String(autoSelect));
    slotBtns.forEach((btn, idx) => {
      const rodId = TEAM_RODS[0][idx];
      btn.setAttribute('aria-pressed', String(!autoSelect && active.includes(rodId)));
    });
    tiltBtn.setAttribute('aria-pressed', String(p1Tilted));
    powerMeter.style.setProperty('--p', chargePower.toFixed(3));
    const label = powerMeter.querySelector('b')!;
    label.textContent = isChargingKick ? `${Math.round(chargePower * 100)}` : 'KICK';
  }

  const getNames = (): [string, string] => {
    if (selection.challengeId === 'five_bar' || selection.challengeId === 'bank_master') return ['You', 'Otis'];
    if (selection.challengeId === 'shutout') return ['You', 'Carmen'];
    if (selection.foe === 'friend') return ['Navy (P1)', 'Crimson (P2)'];
    if (selection.foe === 'solo') return ['You', 'House Dummy'];
    return ['You', regularById(selection.foe).shortName];
  };

  const updateHudAndBoard = () => {
    const [leftName, rightName] = getNames();
    const reg =
      selection.foe !== 'friend' && selection.foe !== 'solo'
        ? regularById(selection.foe)
        : selection.challengeId === 'shutout'
          ? regularById('carmen')
          : selection.challengeId
            ? regularById('otis')
            : null;
    const active = getActiveP1Rods();
    const rodLabel = active.map((id) => ROD_LABELS[id] ?? '').join(' + ');

    const goalTarget =
      state.config.mode === 'practice'
        ? 'Free play'
        : `First to ${state.config.targetGoals}`;

    hud.setScore({
      leftName,
      leftSub: `Rod: ${rodLabel}`,
      leftScore: state.scores[0],
      rightName,
      rightSub: selection.challengeId === 'shutout' ? 'Concede 0!' : goalTarget,
      rightScore: state.scores[1],
      rightPortrait: reg?.portraitUrl,
      centerLabel: state.config.mode === 'five_bar' ? '5-BAR' : state.config.mode === 'bank_master' ? 'BANK' : '–',
      activeSide: state.ball.lastTouchTeam,
    });

    venue.updateChalkboard([leftName, rightName], state.scores, goalTarget);
    syncDock();
  };

  const startNewMatch = (sel: MatchSelection) => {
    selection = { ...sel };
    resultShown = false;
    chargePower = 0;
    isChargingKick = false;
    p1Tilted = false;
    p2Tilted = false;

    let mode: FoosballState['config']['mode'] = 'match';
    let targetGoals = sel.target || 5;

    if (sel.challengeId === 'five_bar') {
      mode = 'five_bar';
      targetGoals = 3;
      autoSelect = false;
      manualRodSlot = 2; // 5-Bar!
      activeAi = { ...regularById('otis'), skill: 0.48, errorSpread: 0.72 };
    } else if (sel.challengeId === 'bank_master') {
      mode = 'bank_master';
      targetGoals = 3;
      autoSelect = true;
      activeAi = { ...regularById('otis'), skill: 0.45, errorSpread: 0.75 };
    } else if (sel.challengeId === 'shutout') {
      mode = 'shutout';
      targetGoals = 3;
      autoSelect = true;
      activeAi = regularById('carmen');
    } else if (sel.foe === 'friend') {
      mode = 'match';
      activeAi = null;
      autoSelect = true;
    } else if (sel.foe === 'solo') {
      mode = 'practice';
      targetGoals = 99;
      activeAi = { skill: 0.35, errorSpread: 0.85, reactionSec: 0.34, nerve: 0.35 };
    } else {
      mode = 'match';
      activeAi = regularById(sel.foe);
    }

    state = createFoosballState({
      targetGoals,
      mode,
      seed: (Date.now() & 0xffffff) || 4099,
    });
    updateHudAndBoard();

    if (sel.challengeId) {
      const ch = CHALLENGES.find((c) => c.id === sel.challengeId);
      hud.setNote(ch ? `${ch.title}: ${ch.tip}` : 'Kickoff!', 5400);
    } else if (sel.foe === 'friend') {
      hud.setNote('P1: W/S slide, A/D rod, Space kick · P2: Up/Down slide, Left/Right rod, Enter kick', 5600);
    } else {
      hud.setNote('Move pointer to slide · Click/Hold to power kick · Right-click tilts rod for passes!', 4800);
    }
  };

  const hud = new ParlorHud(
    host,
    {
      gameKey: GAME_KEY,
      title: 'Foosball',
      subtitle: 'Blue Lantern Club · 8-Rod Tournament Table',
      modes: [
        { id: 'standard', label: 'Tournament Match' },
      ],
      defaultMode: 'standard',
      targetOptions: [
        { value: 5, label: 'First to 5' },
        { value: 7, label: 'First to 7' },
        { value: 10, label: 'First to 10' },
      ],
      defaultTarget: 5,
      allowLocalTwoPlayer: true,
      controlsHelp: [
        ['Mouse / Touch', 'Move pointer vertically to slide your active rods smoothly across the pitch.'],
        ['Left Click / Space', 'Wrist-flick kick! Hold & release to charge the right power meter for a blistering shot.'],
        ['Right Click / Shift', 'Tilt your active rod feet upward so fast passes from behind glide right underneath!'],
        ['Rod Select (1–4 / Scroll)', 'Smart Auto-Select tracks the ball by default, or lock onto Goalie (1), Defense (2), 5-Bar (3), or 3-Bar (4).'],
        ['2P Local', 'Player 1: W/S slide, A/D rod, Space kick, Shift tilt. Player 2: Up/Down slide, Left/Right rod, Enter kick, RShift tilt.'],
        ['Gamepad', 'Left Stick slides · LB/RB switches rod · A = Kick · B = Tilt Pass.'],
      ],
      rulesHelp: [
        'Authentic 1-2-5-3 tournament formation: 8 interleaved chrome rods with 22 sculpted players.',
        'Sloped pitch corners roll the ball smoothly back into play — it never stalls in a corner.',
        'Slide laterally while kicking to pull-shot or bank off the walnut side walls!',
        'Watch the overhead brass bead abacus at both ends of the cabinet slide over with every goal.',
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
        if (item.kind === 'cabinet') view.setCabinetTheme(item.id as CabinetThemeId);
        if (item.kind === 'kit') view.setJerseyKit(item.id as JerseyKitId);
      },
    },
  );

  function executeP1Kick(power: number, backhand = false): void {
    audio.wake();
    if (hud.modalOpen || state.phase === 'match_over') return;
    const active = getActiveP1Rods();
    for (const rIdx of active) {
      triggerRodKick(state, rIdx, clamp(power, 0.45, 1.0), backhand);
    }
    audio.play('foosRod', 0.42 + power * 0.25);
  }

  function setP1TiltState(on: boolean): void {
    p1Tilted = on;
    const active = getActiveP1Rods();
    for (const rIdx of TEAM_RODS[0]) {
      setRodTilt(state, rIdx, on && active.includes(rIdx));
    }
    syncDock();
  }

  // Dock button listeners
  autoBtn.addEventListener('click', () => {
    audio.wake();
    autoSelect = true;
    updateHudAndBoard();
  });
  slotBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      audio.wake();
      autoSelect = false;
      manualRodSlot = idx;
      updateHudAndBoard();
    });
  });
  kickBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    audio.wake();
    isChargingKick = true;
    chargePower = 0.55;
  });
  kickBtn.addEventListener('pointerup', (e) => {
    e.stopPropagation();
    if (isChargingKick) {
      executeP1Kick(Math.max(0.62, chargePower));
      isChargingKick = false;
      chargePower = 0;
      syncDock();
    }
  });
  tiltBtn.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    audio.wake();
    setP1TiltState(!p1Tilted);
  });

  // Power meter tap/drag support
  powerMeter.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    audio.wake();
    isChargingKick = true;
    chargePower = 0.55;
  });
  powerMeter.addEventListener('pointerup', (e) => {
    e.stopPropagation();
    if (isChargingKick) {
      executeP1Kick(Math.max(0.65, chargePower));
      isChargingKick = false;
      chargePower = 0;
      syncDock();
    }
  });

  // Canvas mouse / touch controls
  const canvas = venue.canvas;
  const mapPointerToZ = (clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const ny = ((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
    // Top of viewport corresponds to far side (-Z), bottom to near side (+Z)
    pointerTargetZ = clamp(ny * (FOOS_SPEC.halfZ * 1.15), -FOOS_SPEC.halfZ, FOOS_SPEC.halfZ);
    pointerActive = true;
  };

  canvas.addEventListener('pointermove', (e) => {
    mapPointerToZ(e.clientY);
  });
  canvas.addEventListener('pointerdown', (e) => {
    audio.wake();
    mapPointerToZ(e.clientY);
    if (e.button === 2) {
      setP1TiltState(true);
    } else {
      isChargingKick = true;
      chargePower = 0.52;
    }
  });
  window.addEventListener('pointerup', (e) => {
    if (e.button === 2) {
      setP1TiltState(false);
    } else if (isChargingKick) {
      executeP1Kick(Math.max(0.62, chargePower));
      isChargingKick = false;
      chargePower = 0;
      syncDock();
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (hud.modalOpen) return;
      e.preventDefault();
      autoSelect = false;
      manualRodSlot = (manualRodSlot + (e.deltaY > 0 ? 1 : 3)) % 4;
      updateHudAndBoard();
    },
    { passive: false },
  );

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    if (keys.has(e.code)) return;
    keys.add(e.code);
    if (hud.modalOpen) return;

    if (e.code === 'Digit1') { autoSelect = false; manualRodSlot = 0; updateHudAndBoard(); }
    else if (e.code === 'Digit2') { autoSelect = false; manualRodSlot = 1; updateHudAndBoard(); }
    else if (e.code === 'Digit3') { autoSelect = false; manualRodSlot = 2; updateHudAndBoard(); }
    else if (e.code === 'Digit4') { autoSelect = false; manualRodSlot = 3; updateHudAndBoard(); }
    else if (e.code === 'Digit0') { autoSelect = true; updateHudAndBoard(); }
    else if (e.code === 'KeyA') { autoSelect = false; manualRodSlot = Math.max(0, manualRodSlot - 1); updateHudAndBoard(); }
    else if (e.code === 'KeyD') { autoSelect = false; manualRodSlot = Math.min(3, manualRodSlot + 1); updateHudAndBoard(); }
    else if (e.code === 'Space') {
      e.preventDefault();
      isChargingKick = true;
      chargePower = 0.55;
    } else if (e.code === 'KeyQ') {
      executeP1Kick(0.75, true);
    } else if (e.code === 'ShiftLeft') {
      setP1TiltState(true);
    } else if (e.code === 'KeyC') {
      camIndex = (camIndex + 1) % CAMERA_VIEWS.length;
    }

    // 2P Local keyboard triggers
    if (selection.foe === 'friend') {
      if (e.code === 'ArrowLeft') p2RodSlot = Math.min(3, p2RodSlot + 1);
      else if (e.code === 'ArrowRight') p2RodSlot = Math.max(0, p2RodSlot - 1);
      else if (e.code === 'Enter') {
        e.preventDefault();
        triggerRodKick(state, TEAM_RODS[1][p2RodSlot], 0.84, false);
        audio.play('foosRod', 0.55);
      } else if (e.code === 'ShiftRight') {
        p2Tilted = true;
        setRodTilt(state, TEAM_RODS[1][p2RodSlot], true);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'Space' && isChargingKick) {
      executeP1Kick(Math.max(0.64, chargePower));
      isChargingKick = false;
      chargePower = 0;
      syncDock();
    } else if (e.code === 'ShiftLeft') {
      setP1TiltState(false);
    } else if (e.code === 'ShiftRight' && selection.foe === 'friend') {
      p2Tilted = false;
      for (const rIdx of TEAM_RODS[1]) setRodTilt(state, rIdx, false);
    }
  });

  function pollInputs(dt: number): void {
    const active = getActiveP1Rods();

    // Charge kick power smoothly while holding click / Space
    if (isChargingKick) {
      chargePower = clamp(chargePower + dt * 1.15, 0.5, 1.0);
    }

    // Keyboard slide for P1
    const slideSpeed = 1.05;
    let kSlide = 0;
    if (keys.has('KeyW') || (selection.foe !== 'friend' && keys.has('ArrowUp'))) kSlide -= 1;
    if (keys.has('KeyS') || (selection.foe !== 'friend' && keys.has('ArrowDown'))) kSlide += 1;

    if (kSlide !== 0) {
      pointerActive = false;
      for (const rIdx of active) {
        const rod = state.rods[rIdx];
        setRodTargetSlide(state, rIdx, rod.targetSlide + kSlide * slideSpeed * dt);
      }
    } else if (pointerActive) {
      for (const rIdx of active) {
        const rod = state.rods[rIdx];
        // Map pointer pitch Z smoothly onto the closest figure on this rod!
        const desired = slideForClosestFigure(rod, pointerTargetZ);
        setRodTargetSlide(state, rIdx, desired);
      }
    }

    // Subtle smart goalie shadowing when player is focused on attack rods
    if (autoSelect && !active.includes(0)) {
      const goalie = state.rods[0];
      const guardZ = clamp(state.ball.z * 0.55, -FOOS_SPEC.goalHalfW * 0.85, FOOS_SPEC.goalHalfW * 0.85);
      setRodTargetSlide(state, 0, goalie.targetSlide + (guardZ - goalie.targetSlide) * Math.min(1, dt * 3.5));
    }

    // 2P Local opponent slide
    if (selection.foe === 'friend') {
      const p2RodId = TEAM_RODS[1][p2RodSlot];
      const rod2 = state.rods[p2RodId];
      let k2 = 0;
      if (keys.has('ArrowUp')) k2 -= 1;
      if (keys.has('ArrowDown')) k2 += 1;
      if (k2 !== 0) {
        setRodTargetSlide(state, p2RodId, rod2.targetSlide + k2 * slideSpeed * dt);
      }
      if (p2Tilted) setRodTilt(state, p2RodId, true);
    }

    // Gamepad support
    const gp = (navigator.getGamepads?.() ?? [])[0];
    if (gp) {
      const ay = Math.abs(gp.axes[1] ?? 0) > 0.14 ? gp.axes[1] : 0;
      if (ay !== 0) {
        pointerActive = false;
        for (const rIdx of active) {
          setRodTargetSlide(state, rIdx, state.rods[rIdx].targetSlide + ay * 1.15 * dt);
        }
      }
      if (gp.buttons[0]?.pressed && !isChargingKick) {
        executeP1Kick(0.84);
      }
      if (gp.buttons[1]?.pressed !== p1Tilted && gp.buttons[1]) {
        setP1TiltState(gp.buttons[1].pressed);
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
      if (selection.challengeId === 'five_bar') {
        const g = state.scores[0];
        stars = g >= 3 ? 3 : g >= 2 ? 2 : g >= 1 ? 1 : 0;
        subtitle = `Scored ${g} goals directly from your 5-Bar`;
      } else if (selection.challengeId === 'bank_master') {
        const g = state.scores[0];
        stars = g >= 3 ? 3 : g >= 2 ? 2 : g >= 1 ? 1 : 0;
        subtitle = `Scored ${g} wall-bank goals`;
      } else if (selection.challengeId === 'shutout') {
        const g = state.scores[0];
        const clean = state.scores[1] === 0;
        stars = clean && g >= 3 ? 3 : g >= 2 ? 2 : g >= 1 ? 1 : 0;
        subtitle = clean && g >= 3 ? '3–0 Clean Shutout against Carmen!' : `Scored ${g} before conceding`;
      }
      recordChallengeStars(GAME_KEY, selection.challengeId, stars);
      if (stars > 0) audio.fanfare(stars === 3);
      hud.showMatchOver({
        title: stars >= 2 ? 'Challenge Cleared!' : stars === 1 ? 'Bronze Star Earned!' : 'Try Again',
        subtitle,
        leftName,
        leftScore: state.scores[0],
        rightName,
        rightScore: state.scores[1],
        starsEarned: stars,
        onAgain: () => startNewMatch(selection),
        onMenu: () => hud.openSetup(false),
      });
      return;
    }

    const playerWon = state.matchWinner === 0;
    const foeId = selection.foe !== 'friend' && selection.foe !== 'solo' ? selection.foe : null;
    recordResult(GAME_KEY, foeId, playerWon, state.scores[0]);
    if (playerWon) audio.fanfare(true);
    else audio.play('buzzer', 0.6);

    hud.showMatchOver({
      title: playerWon ? `${leftName} Wins!` : `${rightName} Wins`,
      subtitle:
        selection.foe === 'friend'
          ? 'Blue Lantern Head-to-Head'
          : playerWon
            ? 'Club victory added to your Locker progress.'
            : 'Run it back and take the table!',
      leftName,
      leftScore: state.scores[0],
      rightName,
      rightScore: state.scores[1],
      stats: [
        ['5-Bar Goals', state.fiveBarGoals],
        ['Bank Shot Goals', state.bankGoals],
        ['Goalie Saves', state.saves],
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
  (window as unknown as Record<string, unknown>).__foosball = {
    getState: () => state,
    startMatch: (sel?: Partial<MatchSelection>) => {
      hud.closeModal();
      startNewMatch({ ...selection, ...sel });
    },
    setCamera: (idx: number) => {
      camIndex = idx % CAMERA_VIEWS.length;
    },
    kickNow: () => executeP1Kick(0.9),
    demoAction: () => {
      hud.closeModal();
      startNewMatch({ mode: 'standard', foe: 'carmen', target: 5 });
      state.scores = [3, 2];
      state.ball.x = 0.28;
      state.ball.z = -0.06;
      state.ball.vx = 2.6;
      state.ball.vz = 0.45;
      state.ball.y = FOOS_SPEC.ballRadius;
      triggerRodKick(state, 5, 0.92);
      updateHudAndBoard();
    },
  };

  updateHudAndBoard();
  hud.ready();
  hud.openSetup(false);

  let lastTs = performance.now();
  let lastActiveKey = '';

  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    venue.governor.recordFrame(dt * 1000, now);

    const activeP1 = getActiveP1Rods();
    const activeAll =
      selection.foe === 'friend'
        ? [...activeP1, TEAM_RODS[1][p2RodSlot]]
        : activeP1;

    if (!hud.modalOpen) {
      pollInputs(dt);
      const events = stepFoosball(state, dt, activeAi);

      // Update continuous rolling bed sound subtly with ball speed
      const bSpeed = Math.hypot(state.ball.vx, state.ball.vz);
      audio.setBed(state.phase === 'playing' ? clamp(bSpeed / 3.4, 0, 0.55) : 0, 220 + bSpeed * 120);

      for (const ev of events) {
        if (ev.type === 'kick') {
          audio.play('foosKick', clamp(ev.speed / 2.6, 0.25, 1), clamp(ev.x / FOOS_SPEC.halfX, -1, 1));
        } else if (ev.type === 'wall') {
          audio.play('foosWall', clamp(ev.speed / 2.2, 0.2, 0.95), clamp(ev.x / FOOS_SPEC.halfX, -1, 1));
        } else if (ev.type === 'serve') {
          audio.play('foosWall', 0.35, 0, 1.25);
        } else if (ev.type === 'nudge') {
          hud.setNote('Dead ball nudged back into play!', 1500);
        } else if (ev.type === 'goal') {
          view.flashGoal(ev.scorer);
          audio.play('foosGoal', 0.95, ev.scorer === 0 ? 0.55 : -0.55);
          if (ev.scorer === 0) audio.play('cheer', 0.65);
          const [lName, rName] = getNames();
          const flair =
            ev.scorer === 0 && state.ball.wallBanksSinceKick >= 1
              ? ' — Bank Shot!'
              : ev.scorer === 0 && state.ball.lastTouchRod === 3
                ? ' — 5-Bar Rocket!'
                : '!';
          hud.setNote(`GOAL! ${ev.scorer === 0 ? lName : rName} scores${flair}`, 2400);
          updateHudAndBoard();
        } else if (ev.type === 'match') {
          updateHudAndBoard();
        }
      }

      if (state.phase === 'match_over') {
        handleMatchFinished();
      }

      const activeKey = activeP1.join(',');
      if (activeKey !== lastActiveKey) {
        lastActiveKey = activeKey;
        updateHudAndBoard();
      } else {
        syncDock();
      }
    } else {
      audio.setBed(0, 240);
    }

    // Subtle smooth camera tracking
    const preset = CAMERA_VIEWS[camIndex] ?? CAMERA_VIEWS[0];
    targetCamPos.copy(preset.pos);
    targetCamLook.copy(preset.look);
    if (camIndex === 0) {
      targetCamPos.x += clamp(state.ball.x * 0.14, -0.09, 0.09);
      targetCamLook.x += clamp(state.ball.x * 0.1, -0.07, 0.07);
    }
    camPos.lerp(targetCamPos, Math.min(1, dt * 6));
    camLook.lerp(targetCamLook, Math.min(1, dt * 7));
    venue.camera.position.copy(camPos);
    venue.camera.lookAt(camLook);

    view.sync(state, activeAll, dt);
    venue.render();
  };
  requestAnimationFrame(loop);
}

void boot();
