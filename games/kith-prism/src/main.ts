// games/kith-prism/src/main.ts
//
// Kith Prism — Main runtime entry point wiring simulation engine, WebGPU/WebGL2 3D renderer,
// procedural audio, Sanctuary collection, desktop/mobile/gamepad controls, and automation bridge.

import {
  FORCEFIELD_COLORS,
  PIECE_SHAPES,
  RESONANCE_COLORS,
  STAGES,
  activateForcefield,
  createPrismGame,
  drainEvents,
  fireWardenSweep,
  hardDrop,
  holdPiece,
  movePiece,
  recomputeAllKithPaths,
  rotatePiece,
  rotateTower,
  softDrop,
  stepPrism,
  type GameMode,
  type KithId,
  type PrismEvent,
  type PrismState,
  type QueuedPiece,
} from '../../../playkit/physics/kithPrism';
import {
  PlajahAndroidRuntimeBridge,
  bindFullscreenButton,
  installMobileViewportStandard,
} from '../../../playkit/platform/mobileStandard';
import { PrismAudio } from './audio';
import { Prism3DView } from './prism3d';
import {
  getEquippedBadgeHtml,
  loadSanctuary,
  recordKithRescue,
  renderSanctuaryModal,
  saveSanctuary,
  type SanctuaryProfile,
} from './sanctuary';
import { PrismTutorial, hasCompletedTutorial } from './tutorial';

const app = document.getElementById('app')!;

app.innerHTML = `
  <div class="hud-top">
    <div class="hud-group">
      <button class="prism-btn" id="btnMenu">☰ Stages</button>
      <button class="prism-btn" id="btnSanctuary"></button>
      <button class="prism-btn btn-tut-cta" id="btnTutorial">✦ Tutorial</button>
      <button class="prism-btn" id="btnHow">? Guide</button>
    </div>

    <div class="hud-center-pill" id="centerHud">
      <div class="hud-stage-title" id="hudStage">Crestfall Spire</div>
      <div class="hud-metric"><span>Rescued</span><b id="hudRescued">0 / 1</b></div>
      <div class="hud-metric"><span>Score</span><b id="hudScore">0</b></div>
      <div class="hud-metric combo"><span>Combo</span><b id="hudCombo">—</b></div>
    </div>

    <div class="hud-group">
      <button class="prism-btn" id="btnMusic" aria-pressed="true">♫ Music</button>
      <button class="prism-btn" id="btnSound" aria-pressed="true">🔊 SFX</button>
      <button class="prism-btn" id="btnFs">⛶ Full</button>
    </div>
  </div>

  <div class="hud-left-rail">
    <div class="face-compass">
      <div class="compass-label">Prism Face</div>
      <div class="compass-faces" id="compassFaces">
        <button class="compass-dot active" data-face="0">1</button>
        <button class="compass-dot" data-face="1">2</button>
        <button class="compass-dot" data-face="2">3</button>
        <button class="compass-dot" data-face="3">4</button>
      </div>
      <div class="compass-btns">
        <button class="prism-btn" id="btnRotL" title="Rotate Tower Left (Q)">◀ Q</button>
        <button class="prism-btn" id="btnRotR" title="Rotate Tower Right (E)">E ▶</button>
      </div>
    </div>

    <div class="kbm-legend plajah-kbm-only">
      <div><kbd>←</kbd><kbd>→</kbd> Move &amp; Wrap 3D</div>
      <div><kbd>↑</kbd><kbd>Z</kbd> Spin · <kbd>↓</kbd> Soft Drop</div>
      <div><kbd>Space</kbd> Hard Drop</div>
      <div><kbd>Q</kbd><kbd>E</kbd> Rotate Tower</div>
      <div><kbd>C</kbd> Hold · <kbd>F</kbd> Aegis Shield</div>
      <div>Drag canvas to peek 3D</div>
    </div>
  </div>

  <div class="hud-right-rail">
    <div class="glass-panel">
      <div class="panel-head"><span>Hold</span><span>C</span></div>
      <div class="piece-slot" id="holdSlot"><span style="font-size:11px;color:rgba(214,228,255,0.45)">Empty</span></div>
    </div>

    <div class="glass-panel">
      <div class="panel-head"><span>Next 3</span><span>Queue</span></div>
      <div class="next-list" id="nextList"></div>
    </div>

    <div class="glass-panel" id="wardenPanel">
      <div class="panel-head"><span>Hollow Warden</span><span id="wardenFaceTag">Face 1</span></div>
      <div class="warden-box">
        <div class="warden-ring-wrap">
          <svg viewBox="0 0 48 48">
            <circle class="warden-ring-bg" cx="24" cy="24" r="19"></circle>
            <circle class="warden-ring-fg" id="wardenRingFg" cx="24" cy="24" r="19" stroke-dasharray="119.38" stroke-dashoffset="0"></circle>
          </svg>
          <div class="warden-ring-val" id="wardenSec">20s</div>
        </div>
        <div class="warden-meta">
          <b id="wardenStatus">Charging</b>
          <span id="wardenHint">Shield Kith before 0s</span>
        </div>
      </div>
    </div>

    <div class="glass-panel">
      <div class="panel-head"><span>Aegis Charge</span><span id="ffPct">50%</span></div>
      <div class="ff-bar"><div class="ff-fill" id="ffFill"></div></div>
      <button class="prism-btn ff-btn" id="btnShield" disabled>⬡ F · Aegis Shield</button>
    </div>
  </div>

  <div class="callout-feed" id="calloutFeed" aria-live="polite"></div>

  <!-- Interactive Hands-On Tutorial Coach Card -->
  <div class="tutorial-card" id="tutorialCard" hidden aria-live="polite">
    <div class="tut-top">
      <span class="tut-badge" id="tutBadge">Step 1 of 5</span>
      <div class="tut-dots" id="tutDots"></div>
    </div>
    <h3 class="tut-title" id="tutTitle">Spin the 4-Sided Prism</h3>
    <p class="tut-body" id="tutBody"></p>
    <div class="tut-foot">
      <span class="tut-keys" id="tutKeys"></span>
      <div class="tut-actions">
        <button class="prism-btn" id="btnTutReset">↻ Reset Step</button>
        <button class="prism-btn" id="btnTutSkip">Skip Tutorial</button>
      </div>
    </div>
  </div>

  <div class="touch-controls plajah-touch-only" id="touchControls">
    <div class="touch-pad left">
      <button class="t-btn" data-act="rotL">⟳ Q</button>
      <button class="t-btn" data-act="spin">↻</button>
      <button class="t-btn" data-act="rotR">E ⟲</button>
      <button class="t-btn" data-act="left">◀</button>
      <button class="t-btn" data-act="down">▼</button>
      <button class="t-btn" data-act="right">▶</button>
    </div>
    <div class="touch-pad right">
      <button class="t-btn" data-act="hold">⇄ Hold</button>
      <button class="t-btn shield" data-act="shield">⬡ Shield</button>
      <button class="t-btn accent" data-act="drop" style="grid-column:span 2">⤓ HARD DROP</button>
    </div>
  </div>

  <!-- Title / Stage Select Overlay -->
  <div class="overlay" id="titleOverlay">
    <div class="modal-card">
      <div class="title-hero">
        <div class="title-kicker">Plajah 3D Wrap-Around Puzzle</div>
        <h1>KITH PRISM</h1>
        <p class="title-sub">Rotate the 4-faced crystal tower, shatter Hollow Warden cages, build 3D bridges for freed Kith to reach the Sanctuary Portal, and deploy hexagonal Aegis Forcefields before Corruption Sweeps strike!</p>
      </div>

      <div class="mode-grid" id="modeGrid">
        <button class="mode-card selected" data-mode="campaign">
          <b>✦ Campaign (8 Worlds)</b>
          <span>Rescue all 10 canonical Kith across hand-crafted 3D prism towers.</span>
        </button>
        <button class="mode-card" data-mode="endless">
          <b>⚡ Endless Rescue</b>
          <span>Escalating waves, full 24-col Prism Rings, and high-score chasing.</span>
        </button>
        <button class="mode-card" data-mode="zen">
          <b>☾ Zen Prism</b>
          <span>No Warden Sweeps. Pure cozy 3D block-bridge rescue &amp; chill arps.</span>
        </button>
      </div>

      <div id="stageSelectWrap">
        <div class="stage-strip-label">Select Campaign Stage</div>
        <div class="stage-strip" id="stageStrip"></div>
      </div>

      <div class="title-footer">
        <button class="prism-btn" id="titleSanctuaryBtn"></button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button class="prism-btn btn-tut-cta" id="btnStartTutorial">✦ Interactive Tutorial <span class="tut-rec-pill" id="tutRecBadge">Start Here</span></button>
          <button class="prism-btn btn-primary play-cta" id="btnStartPlay">✦ PLAY PRISM</button>
        </div>
      </div>
    </div>
  </div>

  <!-- Sanctuary Modal -->
  <div class="overlay" id="sanctuaryOverlay" hidden></div>

  <!-- How to Play Modal -->
  <div class="overlay" id="howOverlay" hidden>
    <div class="modal-card">
      <div class="modal-head">
        <div>
          <h2>How to Play Kith Prism</h2>
          <p class="modal-sub">Master the 4-sided 3D tower, autonomous Kith bridging, and Aegis Forcefield timing.</p>
        </div>
        <button class="prism-btn" id="closeHow">✕</button>
      </div>
      <div class="how-grid">
        <div class="how-box">
          <h3>1. 3D Wrap-Around Prism</h3>
          <p>The tower has <b>4 connected faces</b> (24 seamless columns). Press <b>Q / E</b> to spin the tower, or move a block past a corner to wrap around onto the next face! Clear a 6-col <b>Face Row</b> or a massive 24-col <b>Full Prism Ring</b>.</p>
        </div>
        <div class="how-box">
          <h3>2. Shatter Cages &amp; Bridge Kith</h3>
          <p>Clear rows adjacent to or containing cages — or hard-drop a glowing pink-gold <b>Resonance</b> piece onto a cage — to crack it open! Freed Kith run autonomously across blocks, hop 1-cell gaps, and climb 1-row steps toward the golden <b>Escape Portal</b>. Watch for the glowing cyan <b>BUILD HERE</b> hologram!</p>
        </div>
        <div class="how-box">
          <h3>3. Aegis Forcefields &amp; Phase Pulse</h3>
          <p>Every 5th piece (or pressing <b>F</b> at 100% Charge) is an <b>Aegis Forcefield</b> block projecting a 3D hexagonal shield canopy. When the <b>Hollow Warden</b> fires its crimson Corruption Sweep, shielded Kith deflect it for <b>+500 SHIELD BLOCK!</b> Clearing an active Forcefield row triggers a <b>PHASE PULSE (+5s Freeze + Speed Surge)!</b></p>
        </div>
        <div class="how-box">
          <h3>4. Sanctuary Collection &amp; Perks</h3>
          <p>Every Kith who leaps into the Sanctuary Portal joins your permanent <b>Kith Sanctuary</b>! Equip any rescued Kith — like <b>Moki</b> (climb 2-tall walls), <b>Nori</b> (leap 2-wide gaps), <b>Tavi</b> (14s wide shields), or <b>Zippi</b> (+45% sprint) — for your next run.</p>
        </div>
      </div>
    </div>
  </div>

  <!-- Stage Clear / Game Over Modal -->
  <div class="overlay" id="resultOverlay" hidden>
    <div class="modal-card result-card">
      <h2 id="resTitle">Stage Cleared!</h2>
      <p class="modal-sub" id="resSub"></p>
      <div class="result-stats" id="resStats"></div>
      <div class="result-actions">
        <button class="prism-btn" id="resMenuBtn">Stages</button>
        <button class="prism-btn btn-primary" id="resNextBtn">Next Stage ✦</button>
      </div>
    </div>
  </div>
`;

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

// ── Mini SVG Piece Renderer for Hold / Next Queue ───────────────────────────

function renderMiniPieceSvg(p: QueuedPiece | null): string {
  if (!p) return `<span style="font-size:11px;color:rgba(214,228,255,0.45)">Empty</span>`;
  const cells = PIECE_SHAPES[p.type][0];
  let minX = 99, maxX = -99, minY = 99, maxY = -99;
  for (const [x, y] of cells) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;
  const cell = 12;
  const pad = 3;
  const w = cols * cell + pad * 2;
  const h = rows * cell + pad * 2;
  const rects = cells
    .map(([x, y]) => {
      const rx = pad + (x - minX) * cell;
      const ry = pad + (maxY - y) * cell;
      return `<rect x="${rx + 1}" y="${ry + 1}" width="${cell - 2}" height="${cell - 2}" rx="2.5" fill="${p.color}" stroke="${p.accent}" stroke-width="1.2"/>`;
    })
    .join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-label="${p.type} piece">${rects}</svg>`;
}

// ── Callout Toast Feed ──────────────────────────────────────────────────────

function pushCallout(text: string, tone: 'cyan' | 'gold' | 'aegis' | 'crimson' = 'cyan'): void {
  const feed = $('calloutFeed');
  const el = document.createElement('div');
  el.className = `callout-item ${tone}`;
  el.textContent = text;
  feed.appendChild(el);
  window.setTimeout(() => el.remove(), 1850);
}

// ── App Initialization ──────────────────────────────────────────────────────

const sanctuary: SanctuaryProfile = loadSanctuary();
const audio = new PrismAudio(sanctuary.muted, sanctuary.musicEnabled);
const tutorial = new PrismTutorial();
let lastTutRenderKey = '';
let lastPulsedEl: HTMLElement | null = null;

let selectedMode: GameMode = 'campaign';
let selectedStage = Math.min(sanctuary.unlockedStage, STAGES.length - 1);
let state: PrismState = createPrismGame({
  mode: selectedMode,
  stageIndex: selectedStage,
  equippedKith: sanctuary.equippedKith,
  startPlaying: false,
});

const view3d = await Prism3DView.create(app);
installMobileViewportStandard({ governor: view3d.governor, gameId: 'kith-prism' });
bindFullscreenButton($('btnFs'), { enterLabel: '⛶ Full', exitLabel: '✕ Exit' });

window.addEventListener('resize', () => {
  view3d.resize(window.innerWidth, window.innerHeight);
});

// ── UI Builders & Synchronizers ─────────────────────────────────────────────

function refreshSanctuaryBadges(): void {
  const html = getEquippedBadgeHtml(sanctuary);
  $('btnSanctuary').innerHTML = html;
  $('titleSanctuaryBtn').innerHTML = html;
}

function buildStageStrip(): void {
  const strip = $('stageStrip');
  strip.innerHTML = STAGES.map((st) => {
    const sel = st.index === selectedStage ? 'selected' : '';
    const kithCount = st.cages.length;
    return `
      <button class="stage-chip ${sel}" data-stage="${st.index}">
        <b>${st.index + 1}. ${st.name}</b>
        <span>${st.world} · ${kithCount} Kith</span>
      </button>
    `;
  }).join('');
  strip.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedStage = Number(btn.dataset.stage) || 0;
      buildStageStrip();
    });
  });
}

function syncAudioButtons(): void {
  const mBtn = $('btnMusic');
  mBtn.textContent = audio.isMusicEnabled ? '♫ Music' : '♫ Off';
  mBtn.setAttribute('aria-pressed', String(audio.isMusicEnabled));
  const sBtn = $('btnSound');
  sBtn.textContent = audio.isMuted ? '🔇 Muted' : '🔊 SFX';
  sBtn.setAttribute('aria-pressed', String(!audio.isMuted));
}

function clearTutorialPulse(): void {
  if (lastPulsedEl) {
    lastPulsedEl.classList.remove('tut-pulse');
    lastPulsedEl = null;
  }
}

function syncTutorialUi(): void {
  const recBadge = document.getElementById('tutRecBadge');
  if (recBadge) recBadge.hidden = hasCompletedTutorial();

  const card = $('tutorialCard');
  if (!tutorial.active) {
    if (!card.hidden) card.hidden = true;
    view3d.setTutorialTargets([]);
    clearTutorialPulse();
    lastTutRenderKey = '';
    return;
  }

  const v = tutorial.getView(state);
  const key = `${v.index}|${v.title}|${v.pulseSelector ?? ''}|${v.targetCells.length}`;
  if (key === lastTutRenderKey && !card.hidden) return;
  lastTutRenderKey = key;

  card.hidden = false;
  $('tutBadge').textContent = v.badge;
  $('tutTitle').textContent = v.title;
  $('tutBody').textContent = v.body;
  $('tutKeys').textContent = v.keys;
  $('tutDots').innerHTML = Array.from({ length: v.total }, (_, i) => {
    const cls = i < v.index ? 'done' : i === v.index ? 'cur' : '';
    return `<span class="tut-dot ${cls}"></span>`;
  }).join('');

  view3d.setTutorialTargets(v.targetCells);
  clearTutorialPulse();
  if (v.pulseSelector) {
    const target = document.querySelector<HTMLElement>(v.pulseSelector);
    if (target) {
      target.classList.add('tut-pulse');
      lastPulsedEl = target;
    }
  }
}

function startTutorial(): void {
  audio.wake();
  state = tutorial.start();
  $('titleOverlay').hidden = true;
  $('sanctuaryOverlay').hidden = true;
  $('howOverlay').hidden = true;
  $('resultOverlay').hidden = true;
  lastHudKey = '';
  lastTutRenderKey = '';
  syncHud();
  syncTutorialUi();
  pushCallout('✦ INTERACTIVE TUTORIAL', 'gold');
}

function showTutorialCompleteModal(): void {
  state.phase = 'stage-clear';
  const ov = $('resultOverlay');
  ov.hidden = false;
  $('resTitle').textContent = '✦ Prism Training Complete!';
  $('resSub').textContent = 'You spun the 3D tower, shattered a cage, built a bridge, deflected the Hollow Warden with an Aegis Forcefield, and guided Reello into your Sanctuary!';
  $('resNextBtn').textContent = 'Play Stage 1: Crestfall Spire ✦';
  $('resStats').innerHTML = `
    <div class="result-stat"><span>Skills Mastered</span><b>6 / 6</b></div>
    <div class="result-stat"><span>Sanctuary Kith</span><b>${sanctuary.rescuedKith.length} / 10</b></div>
    <div class="result-stat"><span>Shield Blocks</span><b>1</b></div>
    <div class="result-stat"><span>Ready For</span><b>8 Worlds</b></div>
  `;
}

function startRun(mode: GameMode, stageIdx: number): void {
  audio.wake();
  tutorial.stop();
  syncTutorialUi();
  selectedMode = mode;
  selectedStage = Math.max(0, Math.min(STAGES.length - 1, stageIdx));
  state = createPrismGame({
    mode: selectedMode,
    stageIndex: selectedStage,
    equippedKith: sanctuary.equippedKith,
    seed: Date.now() & 0xfffffff,
    startPlaying: true,
  });
  $('titleOverlay').hidden = true;
  $('sanctuaryOverlay').hidden = true;
  $('howOverlay').hidden = true;
  $('resultOverlay').hidden = true;
  lastHudKey = '';
  syncHud();
}

function openTitleMenu(): void {
  if (state.phase === 'playing') state.phase = 'paused';
  $('titleOverlay').hidden = false;
  $('resultOverlay').hidden = true;
  buildStageStrip();
  refreshSanctuaryBadges();
}

function openSanctuary(): void {
  if (state.phase === 'playing') state.phase = 'paused';
  const ov = $('sanctuaryOverlay');
  ov.hidden = false;
  renderSanctuaryModal(
    ov,
    sanctuary,
    (equipped) => {
      state.equippedKith = equipped;
      recomputeAllKithPaths(state);
      refreshSanctuaryBadges();
    },
    () => {
      ov.hidden = true;
      if ($('titleOverlay').hidden && $('howOverlay').hidden && $('resultOverlay').hidden && state.phase === 'paused') {
        state.phase = 'playing';
      }
    },
  );
}

function showResultModal(cleared: boolean): void {
  const ov = $('resultOverlay');
  ov.hidden = false;
  if (cleared) {
    const st = STAGES[state.stageIndex];
    $('resTitle').textContent = `✦ ${st.name} Cleared!`;
    $('resSub').textContent = `All Kith safely entered the Sanctuary Portal!`;
    $('resNextBtn').textContent = state.stageIndex < STAGES.length - 1 ? 'Next Stage ✦' : 'Play Endless ⚡';
  } else {
    $('resTitle').textContent = 'Prism Overflow';
    $('resSub').textContent = `The tower reached the apex on ${state.mode === 'campaign' ? STAGES[state.stageIndex].name : `Wave ${state.wave}`}.`;
    $('resNextBtn').textContent = 'Retry ↻';
  }
  $('resStats').innerHTML = `
    <div class="result-stat"><span>Score</span><b>${state.score.toLocaleString()}</b></div>
    <div class="result-stat"><span>Kith Rescued</span><b>${state.stats.kithEscaped}</b></div>
    <div class="result-stat"><span>Shield Blocks</span><b>${state.stats.shieldBlocks}</b></div>
    <div class="result-stat"><span>Prism Rings</span><b>${state.stats.prismRings}</b></div>
  `;
}

// ── Live HUD Synchronizer ───────────────────────────────────────────────────

let lastHudKey = '';
const RING_CIRC = 2 * Math.PI * 19; // ~119.38

function syncHud(): void {
  const st = STAGES[state.stageIndex];
  const stageLabel = tutorial.active
    ? `Walkthrough · ${tutorial.stepIndex + 1}/${tutorial.totalSteps}`
    : state.mode === 'campaign'
      ? `${st.index + 1}. ${st.name}`
      : state.mode === 'endless'
        ? `Endless · Wave ${state.wave}`
        : `Zen · Wave ${state.wave}`;

  const w = state.warden;
  const wSec = Math.ceil(Math.max(0, w.sweepTimer));
  const frozenSec = Math.ceil(Math.max(0, w.phaseFreezeTimer));

  const key = [
    stageLabel,
    state.escapedKith.length,
    state.totalWaveKith,
    state.score,
    state.combo,
    state.activeFace,
    state.forcefieldCharge,
    state.heldPiece?.type ?? '-',
    state.heldPiece?.kind ?? '-',
    state.queue.slice(0, 3).map((q) => `${q.type}:${q.kind}`).join(','),
    w.enabled ? 1 : 0,
    wSec,
    frozenSec,
    w.warning ? 1 : 0,
    w.targetFace,
    state.activePiece?.kind ?? '-',
  ].join('|');

  if (key === lastHudKey) return;
  lastHudKey = key;

  $('hudStage').textContent = stageLabel;
  $('hudRescued').textContent = `${state.escapedKith.length} / ${state.totalWaveKith}`;
  $('hudScore').textContent = state.score.toLocaleString();
  $('hudCombo').textContent = state.combo > 1 ? `${state.combo}x` : '—';

  // Compass dots
  document.querySelectorAll<HTMLButtonElement>('#compassFaces .compass-dot').forEach((dot) => {
    const f = Number(dot.dataset.face);
    dot.classList.toggle('active', f === state.activeFace);
    dot.classList.toggle('warn', w.enabled && w.warning && f === w.targetFace);
  });

  // Hold & Next 3 Queue
  $('holdSlot').innerHTML = renderMiniPieceSvg(state.heldPiece);
  $('nextList').innerHTML = state.queue
    .slice(0, 3)
    .map((q) => {
      const cls = q.kind === 'forcefield' ? 'is-forcefield' : q.kind === 'resonance' ? 'is-resonance' : '';
      const tag =
        q.kind === 'forcefield'
          ? '<span class="piece-tag ff">AEGIS</span>'
          : q.kind === 'resonance'
            ? '<span class="piece-tag res">CRACK</span>'
            : '';
      return `<div class="next-item ${cls}">${renderMiniPieceSvg(q)}${tag}</div>`;
    })
    .join('');

  // Warden Countdown Ring
  const wp = $('wardenPanel');
  const ring = $('wardenRingFg');
  if (!w.enabled) {
    wp.classList.remove('warden-warn', 'warden-frozen');
    $('wardenFaceTag').textContent = 'Zen';
    $('wardenSec').textContent = '∞';
    $('wardenStatus').textContent = 'Peaceful';
    $('wardenHint').textContent = 'No Corruption Sweeps';
    ring.setAttribute('stroke-dashoffset', '0');
    ring.style.stroke = '#42f29d';
  } else if (w.phaseFreezeTimer > 0) {
    wp.classList.remove('warden-warn');
    wp.classList.add('warden-frozen');
    $('wardenFaceTag').textContent = `Face ${w.targetFace + 1}`;
    $('wardenSec').textContent = `+${frozenSec}s`;
    $('wardenStatus').textContent = 'PHASE FROZEN';
    $('wardenHint').textContent = 'Kith speed surged!';
    ring.setAttribute('stroke-dashoffset', '0');
    ring.style.stroke = '#2ef5e8';
  } else {
    wp.classList.remove('warden-frozen');
    wp.classList.toggle('warden-warn', w.warning);
    $('wardenFaceTag').textContent = `Face ${w.targetFace + 1}`;
    $('wardenSec').textContent = `${wSec}s`;
    $('wardenStatus').textContent = w.warning ? 'SWEEP INCOMING!' : 'Charging';
    $('wardenHint').textContent = w.warning ? `Shield Face ${w.targetFace + 1} NOW!` : 'Clear rows for Aegis';
    const ratio = Math.max(0, Math.min(1, w.sweepTimer / Math.max(1, w.sweepInterval)));
    ring.setAttribute('stroke-dashoffset', String(RING_CIRC * (1 - ratio)));
    ring.style.stroke = w.warning ? '#ff336b' : '#e066ff';
  }

  // Forcefield Charge Meter
  $('ffPct').textContent = `${state.forcefieldCharge}%`;
  $('ffFill').style.width = `${state.forcefieldCharge}%`;
  const btnShield = $<HTMLButtonElement>('btnShield');
  const canArm = state.forcefieldCharge >= 100 && state.activePiece !== null && state.activePiece.kind !== 'forcefield';
  btnShield.disabled = !canArm;
  btnShield.classList.toggle('is-ready', canArm);
  btnShield.textContent =
    state.activePiece?.kind === 'forcefield'
      ? '⬡ AEGIS ARMED!'
      : canArm
        ? '⬡ F · ACTIVATE AEGIS!'
        : `⬡ Aegis (${state.forcefieldCharge}%)`;
}

function handleGameEvents(events: PrismEvent[]): void {
  for (const ev of events) {
    switch (ev.type) {
      case 'cageBreak':
        pushCallout(`✦ KITH FREED!`, 'gold');
        PlajahAndroidRuntimeBridge.hapticPulse('medium');
        break;
      case 'shieldBlock':
        pushCallout(`⬡ SHIELD BLOCK +${ev.bonus}!`, 'aegis');
        PlajahAndroidRuntimeBridge.hapticPulse('heavy');
        break;
      case 'phasePulse':
        pushCallout(`⚡ PHASE PULSE +${ev.bonusSeconds}s!`, 'aegis');
        PlajahAndroidRuntimeBridge.hapticPulse('heavy');
        break;
      case 'prismRing':
        pushCallout(`✦ FULL PRISM RING +${ev.bonus}!`, 'gold');
        PlajahAndroidRuntimeBridge.hapticPulse('impact');
        break;
      case 'faceClear':
        if (ev.rows.length >= 2 || ev.combo >= 2) {
          pushCallout(`${ev.rows.length}x CLEAR · ${ev.combo}x COMBO!`, 'cyan');
        }
        break;
      case 'kithEscaped': {
        const isNew = recordKithRescue(sanctuary, ev.kithId);
        refreshSanctuaryBadges();
        pushCallout(isNew ? `★ ${ev.kithId.toUpperCase()} JOINED SANCTUARY!` : `✦ ESCAPED +${ev.bonus}!`, 'gold');
        PlajahAndroidRuntimeBridge.hapticPulse('heavy');
        break;
      }
      case 'kithRecaged':
        pushCallout(`⚠ WARDEN RE-CAGED KITH!`, 'crimson');
        break;
      case 'forcefieldArmed':
        pushCallout(`⬡ AEGIS FORCEFIELD ARMED!`, 'aegis');
        break;
      case 'stageClear':
        if (tutorial.active) break;
        sanctuary.unlockedStage = Math.max(sanctuary.unlockedStage, Math.min(STAGES.length - 1, ev.stageIndex + 1));
        sanctuary.bestScoreCampaign = Math.max(sanctuary.bestScoreCampaign, ev.score);
        saveSanctuary(sanctuary);
        showResultModal(true);
        break;
      case 'waveClear':
        sanctuary.bestWaveEndless = Math.max(sanctuary.bestWaveEndless, ev.wave);
        sanctuary.bestScoreEndless = Math.max(sanctuary.bestScoreEndless, state.score);
        saveSanctuary(sanctuary);
        pushCallout(`✦ WAVE ${ev.wave} UNLOCKED!`, 'gold');
        break;
      case 'gameOver':
        if (state.mode === 'campaign') sanctuary.bestScoreCampaign = Math.max(sanctuary.bestScoreCampaign, ev.score);
        else sanctuary.bestScoreEndless = Math.max(sanctuary.bestScoreEndless, ev.score);
        saveSanctuary(sanctuary);
        showResultModal(false);
        break;
      default:
        break;
    }
  }
}

// ── Button & Modal Event Wiring ─────────────────────────────────────────────

$('btnMenu').addEventListener('click', openTitleMenu);
$('btnSanctuary').addEventListener('click', openSanctuary);
$('titleSanctuaryBtn').addEventListener('click', openSanctuary);
$('btnTutorial').addEventListener('click', startTutorial);
$('btnStartTutorial').addEventListener('click', startTutorial);
$('btnTutReset').addEventListener('click', () => {
  if (!tutorial.active) return;
  audio.wake();
  state = tutorial.restartCurrentStep();
  lastHudKey = '';
  lastTutRenderKey = '';
  syncHud();
  syncTutorialUi();
});
$('btnTutSkip').addEventListener('click', () => {
  tutorial.stop();
  syncTutorialUi();
  startRun('campaign', 0);
});
$('btnHow').addEventListener('click', () => {
  if (state.phase === 'playing') state.phase = 'paused';
  $('howOverlay').hidden = false;
});
$('closeHow').addEventListener('click', () => {
  $('howOverlay').hidden = true;
  if ($('titleOverlay').hidden && $('sanctuaryOverlay').hidden && $('resultOverlay').hidden && state.phase === 'paused') {
    state.phase = 'playing';
  }
});

$('btnMusic').addEventListener('click', () => {
  audio.wake();
  audio.setMusicEnabled(!audio.isMusicEnabled);
  sanctuary.musicEnabled = audio.isMusicEnabled;
  saveSanctuary(sanctuary);
  syncAudioButtons();
});

$('btnSound').addEventListener('click', () => {
  audio.wake();
  audio.setMuted(!audio.isMuted);
  sanctuary.muted = audio.isMuted;
  saveSanctuary(sanctuary);
  syncAudioButtons();
});

$('btnRotL').addEventListener('click', () => { audio.wake(); rotateTower(state, -1); });
$('btnRotR').addEventListener('click', () => { audio.wake(); rotateTower(state, 1); });
$('btnShield').addEventListener('click', () => { audio.wake(); activateForcefield(state); });

document.querySelectorAll<HTMLButtonElement>('#compassFaces .compass-dot').forEach((dot) => {
  dot.addEventListener('click', () => {
    audio.wake();
    const target = Number(dot.dataset.face) || 0;
    const diff = ((target - state.activeFace) % 4 + 4) % 4;
    if (diff === 1) rotateTower(state, 1);
    else if (diff === 3) rotateTower(state, -1);
    else if (diff === 2) { rotateTower(state, 1); rotateTower(state, 1); }
  });
});

document.querySelectorAll<HTMLButtonElement>('#modeGrid .mode-card').forEach((card) => {
  card.addEventListener('click', () => {
    selectedMode = (card.dataset.mode as GameMode) ?? 'campaign';
    document.querySelectorAll('#modeGrid .mode-card').forEach((c) => c.classList.toggle('selected', c === card));
    $('stageSelectWrap').style.display = selectedMode === 'campaign' ? '' : 'none';
  });
});

$('btnStartPlay').addEventListener('click', () => startRun(selectedMode, selectedStage));

$('resMenuBtn').addEventListener('click', openTitleMenu);
$('resNextBtn').addEventListener('click', () => {
  if ($('resTitle').textContent?.includes('Training Complete')) {
    startRun('campaign', 0);
    return;
  }
  if (state.phase === 'stage-clear') {
    if (state.stageIndex < STAGES.length - 1) startRun('campaign', state.stageIndex + 1);
    else startRun('endless', 0);
  } else {
    startRun(state.mode, state.stageIndex);
  }
});

// Touch Controls
document.querySelectorAll<HTMLButtonElement>('#touchControls .t-btn').forEach((btn) => {
  const act = btn.dataset.act;
  const trigger = (e: Event) => {
    e.preventDefault();
    audio.wake();
    if (state.phase !== 'playing') return;
    if (act === 'left') movePiece(state, -1);
    else if (act === 'right') movePiece(state, 1);
    else if (act === 'down') softDrop(state);
    else if (act === 'spin') rotatePiece(state, 1);
    else if (act === 'drop') hardDrop(state);
    else if (act === 'hold') holdPiece(state);
    else if (act === 'shield') activateForcefield(state);
    else if (act === 'rotL') rotateTower(state, -1);
    else if (act === 'rotR') rotateTower(state, 1);
  };
  btn.addEventListener('pointerdown', trigger);
});

// Desktop Keyboard Controls
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (!$('sanctuaryOverlay').hidden) { $('sanctuaryOverlay').hidden = true; if (state.phase === 'paused' && $('titleOverlay').hidden) state.phase = 'playing'; return; }
    if (!$('howOverlay').hidden) { $('howOverlay').hidden = true; if (state.phase === 'paused' && $('titleOverlay').hidden) state.phase = 'playing'; return; }
    if (!$('titleOverlay').hidden && state.phase === 'paused') { $('titleOverlay').hidden = true; state.phase = 'playing'; return; }
    openTitleMenu();
    return;
  }

  if (state.phase !== 'playing') return;
  audio.wake();

  switch (e.code) {
    case 'ArrowLeft':
    case 'KeyA':
      e.preventDefault();
      movePiece(state, -1);
      break;
    case 'ArrowRight':
    case 'KeyD':
      e.preventDefault();
      movePiece(state, 1);
      break;
    case 'ArrowDown':
    case 'KeyS':
      e.preventDefault();
      softDrop(state);
      break;
    case 'ArrowUp':
    case 'KeyW':
    case 'KeyX':
      e.preventDefault();
      rotatePiece(state, 1);
      break;
    case 'KeyZ':
      e.preventDefault();
      rotatePiece(state, -1);
      break;
    case 'Space':
      e.preventDefault();
      hardDrop(state);
      break;
    case 'KeyQ':
      e.preventDefault();
      rotateTower(state, -1);
      break;
    case 'KeyE':
      e.preventDefault();
      rotateTower(state, 1);
      break;
    case 'KeyC':
    case 'ShiftLeft':
    case 'ShiftRight':
      e.preventDefault();
      holdPiece(state);
      break;
    case 'KeyF':
      e.preventDefault();
      activateForcefield(state);
      break;
    default:
      break;
  }
});

// Gamepad Polling Support
const padPrev = new Map<number, boolean>();
function pollGamepad(): void {
  if (state.phase !== 'playing' || typeof navigator.getGamepads !== 'function') return;
  const pads = navigator.getGamepads();
  const p = pads[0];
  if (!p || !p.connected) return;
  const edge = (idx: number, pressed: boolean): boolean => {
    const was = padPrev.get(idx) ?? false;
    padPrev.set(idx, pressed);
    return pressed && !was;
  };
  const b = (i: number) => Boolean(p.buttons[i]?.pressed);
  if (edge(14, b(14) || (p.axes[0] ?? 0) < -0.55)) movePiece(state, -1);
  if (edge(15, b(15) || (p.axes[0] ?? 0) > 0.55)) movePiece(state, 1);
  if (edge(13, b(13) || (p.axes[1] ?? 0) > 0.55)) softDrop(state);
  if (edge(0, b(0))) rotatePiece(state, 1); // A / Cross
  if (edge(1, b(1))) hardDrop(state); // B / Circle
  if (edge(2, b(2))) holdPiece(state); // X / Square
  if (edge(3, b(3))) activateForcefield(state); // Y / Triangle
  if (edge(4, b(4))) rotateTower(state, -1); // LB
  if (edge(5, b(5))) rotateTower(state, 1); // RB
}

// ── Automation & Showcase Helper (`window.__kithPrism`) ─────────────────────

function setupShowcaseDemo(): void {
  // Dramatic live mid-action diorama: colorful prism tower, freed Kith running inside an active
  // 3D Hexagonal Forcefield Dome toward the Escape Portal, intact caged Kith, and Warden charging!
  sanctuary.rescuedKith = ['rello', 'chora', 'moki', 'zippi'];
  sanctuary.equippedKith = 'tavi';
  refreshSanctuaryBadges();

  state = createPrismGame({
    mode: 'campaign',
    stageIndex: 2,
    equippedKith: 'tavi',
    seed: 2026,
    startPlaying: true,
  });
  state.activeFace = 0;
  state.score = 4850;
  state.combo = 3;
  state.forcefieldCharge = 100;

  // Build colorful crystalline bridge blocks across Face 0 and wrapping onto Face 1
  const demoBlocks: Array<[number, number, string]> = [
    [0, 0, '#4d8aff'], [1, 0, '#32e6ff'], [2, 0, '#42f29d'], [3, 0, '#ffd54a'], [4, 0, '#ff963c'],
    [0, 1, '#c46bff'], [1, 1, '#32e6ff'], [5, 0, '#ff5286'], [5, 1, '#ff963c'],
    [6, 0, '#42f29d'], [6, 1, '#32e6ff'], [7, 0, '#ffd54a'], [23, 0, '#c46bff'], [23, 1, '#ff5286'],
  ];
  for (const [col, row, color] of demoBlocks) {
    state.grid[row][col] = { kind: 'block', color };
  }
  // Place glowing Aegis Forcefield Emitter forming a 3D Hexagonal Shield Dome over cols 1..4!
  state.grid[2][2] = {
    kind: 'forcefield',
    color: FORCEFIELD_COLORS.color,
    accent: FORCEFIELD_COLORS.accent,
    shieldTimer: 12,
    shieldMax: 14,
  };
  state.grid[2][3] = {
    kind: 'forcefield',
    color: FORCEFIELD_COLORS.color,
    accent: FORCEFIELD_COLORS.accent,
    shieldTimer: 12,
    shieldMax: 14,
  };
  // Place an intact caged Kith (Chora) on Face 0 col 0, row 2
  state.grid[2][0] = {
    kind: 'cage',
    color: '#2c183d',
    cage: { kithId: 'chora', hp: 2, maxHp: 2, rescued: false, hitFlash: 0 },
  };
  // Place Sanctuary Escape Portal visibly on Face 0 col 5, row 3
  state.portal = { col: 5, row: 3 };
  state.grid[2][5] = { kind: 'resonance', color: RESONANCE_COLORS.color, accent: RESONANCE_COLORS.accent };

  // Place freed Reello walking inside the Forcefield Shield Dome toward the Portal!
  state.freedKith = [
    {
      id: 'demo-rello',
      kithId: 'rello',
      col: 2.4,
      row: 3,
      gridCol: 2,
      gridRow: 3,
      facing: 1,
      state: 'walking',
      path: [{ col: 3, row: 3 }, { col: 4, row: 3 }, { col: 5, row: 3 }],
      needCell: { col: 4, row: 2 },
      speedBoostTimer: 3.5,
      celebrateTimer: 0,
      shieldFlashTimer: 0,
      isShielded: true,
      escapeProgress: 0,
      escaped: false,
      hopProgress: 0,
      hopFrom: null,
      hopTo: null,
    },
  ];
  // Put a pulsing waiting-bridge Kith (Moki) at col 1, row 2 if desired, or let Reello display the beacon
  state.freedKith[0].state = 'waiting-bridge';
  state.warden.warning = true;
  state.warden.sweepTimer = 3.2;
  state.warden.targetFace = 0;
  state.warden.sweepCols = [0, 1, 2, 3, 4, 5];

  if (state.activePiece) {
    state.activePiece.col = 3;
    state.activePiece.row = 8;
    state.activePiece.type = 'T';
    state.activePiece.kind = 'forcefield';
    state.activePiece.color = FORCEFIELD_COLORS.color;
    state.activePiece.accent = FORCEFIELD_COLORS.accent;
  }

  $('titleOverlay').hidden = true;
  $('sanctuaryOverlay').hidden = true;
  $('howOverlay').hidden = true;
  $('resultOverlay').hidden = true;
  lastHudKey = '';
  syncHud();
}

(window as unknown as { __kithPrism: unknown }).__kithPrism = {
  getState: () => ({
    mode: state.mode,
    phase: state.phase,
    stageIndex: state.stageIndex,
    wave: state.wave,
    score: state.score,
    combo: state.combo,
    activeFace: state.activeFace,
    forcefieldCharge: state.forcefieldCharge,
    escapedCount: state.escapedKith.length,
    freedKith: state.freedKith.map((k) => ({
      id: k.id,
      kithId: k.kithId,
      col: k.col,
      row: k.row,
      state: k.state,
      isShielded: k.isShielded,
      needCell: k.needCell,
    })),
    portal: state.portal,
    warden: { ...state.warden },
    rendererBackend: view3d.backendLabel,
    sanctuaryCount: sanctuary.rescuedKith.length,
  }),
  startStage: (index = 0) => startRun('campaign', index),
  startMode: (mode: GameMode, stageIndex = 0) => startRun(mode, stageIndex),
  startTutorial,
  setTutorialStep: (idx: number) => {
    tutorial.active = true;
    tutorial.stepIndex = Math.max(0, Math.min(tutorial.totalSteps - 1, idx));
    state = tutorial.restartCurrentStep();
    $('titleOverlay').hidden = true;
    $('sanctuaryOverlay').hidden = true;
    $('howOverlay').hidden = true;
    $('resultOverlay').hidden = true;
    lastHudKey = '';
    lastTutRenderKey = '';
    syncHud();
    syncTutorialUi();
  },
  setupShowcaseDemo,
  triggerShieldBlockDemo: () => {
    const res = fireWardenSweep(state);
    const evs = drainEvents(state);
    handleGameEvents(evs);
    view3d.fx.consumeEvents(evs);
    audio.consumeEvents(evs);
    syncHud();
    return res;
  },
  openSanctuary,
  closeModals: () => {
    $('titleOverlay').hidden = true;
    $('sanctuaryOverlay').hidden = true;
    $('howOverlay').hidden = true;
    $('resultOverlay').hidden = true;
    if (state.phase === 'paused') state.phase = 'playing';
  },
  rotateTower: (dir: -1 | 1) => {
    rotateTower(state, dir);
    syncHud();
  },
  step: (dt = 0.016) => {
    stepPrism(state, dt);
    const evs = drainEvents(state);
    handleGameEvents(evs);
    view3d.syncAndRender(state, evs, dt, performance.now());
    syncHud();
  },
};

// ── Boot & Main Animation Loop ──────────────────────────────────────────────

buildStageStrip();
refreshSanctuaryBadges();
syncAudioButtons();
syncHud();
syncTutorialUi();

let lastFrameMs = performance.now();
function frame(nowMs: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  pollGamepad();
  stepPrism(state, dt);

  let events = drainEvents(state);
  if (events.length > 0) {
    handleGameEvents(events);
    audio.consumeEvents(events);
  }

  if (tutorial.active && (state.phase === 'playing' || state.phase === 'stage-clear')) {
    const tutRes = tutorial.update(state, events, dt, pushCallout);
    if (tutRes.extraEvents?.length) {
      handleGameEvents(tutRes.extraEvents);
      audio.consumeEvents(tutRes.extraEvents);
      events = events.concat(tutRes.extraEvents);
    }
    if (tutRes.nextState) {
      state = tutRes.nextState;
      lastHudKey = '';
    }
    if (tutRes.completed) {
      syncTutorialUi();
      showTutorialCompleteModal();
    } else {
      syncTutorialUi();
    }
  }

  audio.setWarning(state.phase === 'playing' && state.warden.enabled && state.warden.warning && state.warden.phaseFreezeTimer <= 0);

  view3d.syncAndRender(state, events, dt, nowMs);
  syncHud();

  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
