// Opus 8.4 — Grand Concert Hall Broadcast Player (`labs/opus/main.ts`).
//
// Connects every Opus 8.4 subsystem into a dignified Grand Concert Hall experience:
//   • Zero-gap Dual-Deck Web Worker WASM Orchestra (`OpusStreamEngine` + `ChamberAcousticsEngine`)
//   • 16 instantly playable engraved public-domain masterworks + 3,237 on-platform catalog scores
//     (`public/scores/catalog.json`: OpenScore String Quartets .mxl, Lieder .mxl, Mutopia .mid)
//   • 4-Movement Procedural Generative Symphonies: Shared Broadcast, Device-Unique Room Premiere,
//     and User-Unique Personal Commission via Classical Musical Cryptogram!
//   • Framed Gallery alternating Open-Access Museum Masterpieces (`artCurator.ts`) & our 6-style
//     Procedural Classical Oil/Fresco Painting Atelier (`classicalPainter.ts`)
//   • Live rotating Chora Music Conservatory Programme Cards (`conservatoryNotes.ts`)
//   • Live 3D Physical Concert Stage Radar glowing with real per-chair acoustic energy!

import { deviceSeed } from '../../services/fast/deviceSignature';
import { downloadMidi } from '../../services/melos/beats/midiExport';
import {
  ACOUSTIC_VENUES,
  ALL_ACOUSTIC_VENUES,
  MASTERWORK_CATALOG,
  OPUS_INSTRUMENT_FOCUSES,
  OPUS_RIGS,
  PAINTING_STYLES,
  OpusStreamEngine,
  activeMovementAndSection,
  buildConcertItemScore,
  buildConservatoryProgrammeCards,
  buildInstrumentFocusWork,
  buildMasterworkById,
  composeDeviceSymphony,
  composePianoConcerto,
  composeSymphony,
  composeUserSymphony,
  concertPositionAt,
  currentConservatoryCard,
  exportOpusScoreMidi,
  fetchCuratedMuseumWing,
  fnv1a,
  getPlatformScoreCatalog,
  loadPlatformScoreToOpus,
  pickMuseumPieceForWork,
  renderClassicalPainting,
  selectClassicalCatalogEntries,
  type AcousticVenueId,
  type ConservatoryFactCard,
  type CuratedMuseumPiece,
  type OpusInstrumentFocus,
  type OpusRigId,
  type OpusScore,
  type PaintingStyleId,
} from '../../services/opus';
import type { ScoreCatalog, ScoreEntry } from '../../services/scoreCatalog';

// ── State ────────────────────────────────────────────────────────────────────
const DEV_SEED = deviceSeed();
const ROOM_HEX = ((DEV_SEED ^ 0x5bd1e995) & 0xffff).toString(16).toUpperCase().padStart(4, '0');

type ProgrammeMode = 'live' | 'focus' | 'masterworks' | 'piano-concerto' | 'broadcast-symphony' | 'device-symphony' | 'user-symphony';
type VisualMode = 'curated-mix' | 'museum' | 'atelier';

let mode: ProgrammeMode = 'live';
let activeFocus: OpusInstrumentFocus = 'piano-concertos';
let focusWorkIndex = 0;
let visualMode: VisualMode = 'curated-mix';
let paintingStyleOverride: 'auto' | PaintingStyleId = 'auto';
let venueOverride: AcousticVenueId | null = null;
let playing = false;
let userName = readSavedListenerName();
let deviceEdition = 0;
let conservatoryManualOffset = 0;
let lastConservatoryKey = '';
let lastRenderedPaintingKey = '';
let lastMuseumWorkKey = '';
let showAtelierNow = false;
let currentMuseumPiece: CuratedMuseumPiece | null = null;
let currentPaintingTitle = '';
let currentPaintingSub = '';
let currentPaintingInst = '';

let ctx: AudioContext | null = null;
let engine: OpusStreamEngine | null = null;
let currentScore: OpusScore = buildInitialScore();
let catalogCache: ScoreCatalog | null = null;
let catalogOpen = false;
let approachingHandledId = '';

function readSavedListenerName(): string {
  try { return localStorage.getItem('plajah.opus.listenerName') || ''; } catch { return ''; }
}
function saveListenerName(v: string): void {
  try { localStorage.setItem('plajah.opus.listenerName', v); } catch { /* */ }
}

function buildInitialScore(): OpusScore {
  const pos = concertPositionAt(Date.now());
  return buildConcertItemScore(pos.currentItem, { deviceSeed: DEV_SEED, venueOverride });
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── DOM Scaffolding ──────────────────────────────────────────────────────────
const root = document.getElementById('stage-root')!;

root.innerHTML = `
  <header class="hall-header">
    <div class="brand-lockup">
      <div class="bug">
        <span class="bug-num">8.4</span>
        <span class="bug-name">OPUS</span>
      </div>
      <div id="live-pill" class="live-pill"><span class="dot"></span><span id="live-pill-text">CONCERT HALL · READY</span></div>
    </div>
    <div class="header-right">
      <div class="prog-pill">
        <div class="prog-eyebrow" id="prog-eyebrow">OPUS 8.4 CONCERT SCHEDULE</div>
        <div class="prog-name" id="prog-name">The Symphony Hour</div>
      </div>
      <div class="telemetry-pill" id="telemetry-pill">
        <strong>48 kHz</strong> · 0 gaps · <strong>Musikverein</strong>
      </div>
    </div>
  </header>

  <section class="hall-center">
    <div class="gallery-stage">
      <div class="gilded-frame">
        <div class="frame-mat">
          <img id="museum-img" class="art-layer" alt="Curated Museum Artwork" crossorigin="anonymous" style="opacity:0;" />
          <canvas id="atelier-canvas" class="art-layer" width="1280" height="720" style="opacity:1;"></canvas>
          <div class="candlelight-glaze"></div>
          <div class="placard">
            <div class="placard-inst" id="placard-inst">OPUS PROCEDURAL ATELIER</div>
            <div class="placard-title" id="placard-title">Preparing Canvas…</div>
            <div class="placard-meta" id="placard-meta">Classical Oil Study</div>
          </div>
        </div>
      </div>
    </div>

    <aside class="hall-sidebar">
      <div class="panel-card">
        <div class="playbill-eyebrow">
          <span id="pb-era">CLASSICAL</span>
          <span id="pb-cat">K. 525</span>
        </div>
        <div class="playbill-composer" id="pb-composer">Wolfgang Amadeus Mozart</div>
        <div class="playbill-title" id="pb-title">Eine kleine Nachtmusik</div>
        <div class="playbill-mov" id="pb-mov">I. Allegro · Exposition</div>
        <div class="playbill-forces" id="pb-forces">Chamber Strings</div>
        <div id="motto-box" class="motto-strip" style="display:none;">
          <span id="motto-label">Musical Cryptogram</span>
          <span class="motto-notes" id="motto-notes"></span>
        </div>
        <div class="mov-progress" id="mov-progress"></div>
      </div>

      <div class="panel-card conservatory-card">
        <div class="cons-top">
          <div class="cons-eyebrow" id="cons-eyebrow">CHORA MUSIC CONSERVATORY</div>
          <div class="cons-nav">
            <span class="cons-count" id="cons-count">1 / 6</span>
            <button id="cons-prev" title="Previous Conservatory Note">‹</button>
            <button id="cons-next" title="Next Conservatory Note">›</button>
          </div>
        </div>
        <div class="cons-title" id="cons-title">Programme Notes</div>
        <div class="cons-body" id="cons-body"></div>
        <ul class="cons-bullets" id="cons-bullets"></ul>
      </div>

      <div class="panel-card stage-radar-card">
        <div class="stage-radar-head">
          <span>Physical Acoustic Stage</span>
          <span id="venue-rt-label">RT60 2.12 s</span>
        </div>
        <canvas id="stage-radar" width="380" height="106"></canvas>
      </div>
    </aside>
  </section>

  <footer class="concert-dock">
    <div class="dock-group">
      <button id="btn-play" class="primary">▶ Enter Concert Hall</button>
      <button id="btn-next" title="Next work on programme">Next Work ›</button>
      <select id="sel-work" title="Select Concert Stretch, Piano Concerto, or Masterwork">
        <option value="__live__">Live 24/7 Concert Bill (Auto Focus by Time of Day)</option>
        <optgroup label="Instrument Focus Stretches (Continuous)">
          ${OPUS_INSTRUMENT_FOCUSES.map((f) => `<option value="__focus_${f.id}__">♪ ${escapeHtml(f.label)}</option>`).join('')}
        </optgroup>
        <optgroup label="Public-Domain Masterworks & Piano Concertos (Instant)">
          ${MASTERWORK_CATALOG.map((m) => `<option value="${m.id}">${escapeHtml(m.composer.split(' ').slice(-1)[0])} — ${escapeHtml(m.title)} (${escapeHtml(m.catalogue)})</option>`).join('')}
        </optgroup>
        <optgroup label="Original Generative Concertos & Symphonies">
          <option value="__gen_piano_concerto__">Original 3-Movement Piano Concerto</option>
          <option value="__gen_broadcast__">Broadcast 4-Movement Symphony</option>
        </optgroup>
      </select>
      <button id="btn-catalog" title="Browse 3,292 public-domain scores already on Plajah">Library (3,292 Scores)</button>
    </div>

    <div class="dock-group">
      <button id="btn-device-sym" class="device-btn" title="Compose & perform a full 4-movement symphony unique to this physical device">
        ✦ Room ${ROOM_HEX} Symphony
      </button>
      <input id="inp-user" type="text" placeholder="Your name / dedication…" value="${escapeHtml(userName)}" />
      <button id="btn-user-sym" class="commission-btn" title="Encode your name via classical musical cryptogram into your personal 4-movement symphony">
        ❦ Compose For Me
      </button>
    </div>

    <div class="dock-group">
      <select id="sel-venue" title="Physical Acoustic Concert Hall">
        <option value="auto">Hall: Auto by Work</option>
        ${ALL_ACOUSTIC_VENUES.map((v) => `<option value="${v.id}">${escapeHtml(v.name)} (${v.rt60.toFixed(1)}s)</option>`).join('')}
      </select>
      <select id="sel-visual" title="Gallery & Procedural Painting Mode">
        <option value="curated-mix">Art: Museum + Atelier</option>
        <option value="museum">Art: Museum Collection</option>
        <option value="atelier">Art: Procedural Classical</option>
      </select>
      <select id="sel-paint-style" title="Procedural Classical Painting Tradition">
        <option value="auto">Style: Era-Matched</option>
        ${PAINTING_STYLES.map((s) => `<option value="${s.id}">${escapeHtml(s.label)}</option>`).join('')}
      </select>
      <button id="btn-save-art" title="Save current procedural classical painting as PNG">Save Art</button>
      <button id="btn-export-midi" title="Export current symphony or score as Standard MIDI File (.mid)">Export .MID</button>
      <span id="status-line" class="status-line"></span>
    </div>
  </footer>

  <div id="catalog-drawer" class="catalog-drawer" role="dialog" aria-label="Plajah On-Platform Classical Score Library">
    <div class="catalog-head">
      <h3>Plajah On-Platform Score Archive</h3>
      <button id="btn-close-catalog">✕</button>
    </div>
    <div class="catalog-search">
      <input id="cat-query" type="text" placeholder="Search Mozart, Beethoven, Bach, Quartet…" />
      <select id="cat-source">
        <option value="">All Classical Collections</option>
        <option value="__SOLO_PIANO__">Solo Piano Works (349 · Chopin/Beethoven/Bach/Mozart)</option>
        <option value="OPENSCORE_QUARTETS">OpenScore String Quartets (.mxl)</option>
        <option value="MUTOPIA">Mutopia Classical (.mid)</option>
        <option value="OPENSCORE_LIEDER">OpenScore Art Song (.mxl)</option>
      </select>
    </div>
    <div id="cat-summary" style="font-size:11px;color:var(--ivory-dim);">Loading catalog.json…</div>
    <div id="catalog-list" class="catalog-list"></div>
  </div>
`;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const atelierCanvas = $<HTMLCanvasElement>('atelier-canvas');
const museumImg = $<HTMLImageElement>('museum-img');
const radarCanvas = $<HTMLCanvasElement>('stage-radar');
const radarCtx = radarCanvas.getContext('2d');

function setStatus(msg: string) {
  $('status-line').textContent = msg;
}

// ── Visual Engine: Museum Masterpieces + Procedural Classical Atelier ────────

function paintAtelierForCurrentWork(movIdx: number) {
  const mov = currentScore.movements[movIdx] ?? currentScore.movements[0];
  const style: PaintingStyleId = paintingStyleOverride === 'auto'
    ? (mov?.paintingStyle ?? 'baroque-chiaroscuro')
    : paintingStyleOverride;
  const paintSeed = fnv1a(`opus:paint:${currentScore.seed}:${movIdx}:${DEV_SEED}:${style}`);
  const key = `${paintSeed}:${style}`;
  if (key === lastRenderedPaintingKey) return;
  lastRenderedPaintingKey = key;

  const customTitle = currentScore.provenance === 'user-symphony'
    ? `Study for ${currentScore.dedication || 'Listener'} — ${mov?.title ?? ''}`
    : currentScore.provenance === 'device-symphony'
      ? `Room ${ROOM_HEX} Study — ${mov?.title ?? ''}`
      : undefined;

  const meta = renderClassicalPainting(atelierCanvas, {
    style,
    seed: paintSeed,
    customTitle,
  });
  currentPaintingInst = `OPUS PROCEDURAL ATELIER · ${meta.styleLabel.toUpperCase()}`;
  currentPaintingTitle = meta.title;
  currentPaintingSub = `${meta.tradition} · ${meta.medium}`;
  applyArtVisibility();
}

async function refreshMuseumForCurrentWork(movIdx: number) {
  const key = `${currentScore.id}:${currentScore.era}:${movIdx}`;
  if (key === lastMuseumWorkKey) return;
  lastMuseumWorkKey = key;

  const wing = await fetchCuratedMuseumWing(currentScore.era, 18);
  const picked = pickMuseumPieceForWork(wing, currentScore.seed ^ DEV_SEED, movIdx);
  if (picked) {
    currentMuseumPiece = picked;
    const loader = new Image();
    loader.crossOrigin = 'anonymous';
    loader.onload = () => {
      museumImg.src = picked.imageUrl;
      applyArtVisibility();
    };
    loader.onerror = () => {
      currentMuseumPiece = null;
      applyArtVisibility();
    };
    loader.src = picked.imageUrl;
  } else {
    currentMuseumPiece = null;
    applyArtVisibility();
  }
}

function applyArtVisibility() {
  const canShowMuseum = Boolean(currentMuseumPiece && museumImg.src);
  let displayMuseum = false;

  if (visualMode === 'museum') {
    displayMuseum = canShowMuseum;
  } else if (visualMode === 'atelier') {
    displayMuseum = false;
  } else {
    // Curated Mix: Device & User Symphonies lead with their bespoke Procedural Classical Painting
    // on odd movements and museum works on even; Public-Domain works alternate every ~45 seconds!
    displayMuseum = canShowMuseum && !showAtelierNow;
  }

  museumImg.style.opacity = displayMuseum ? '1' : '0';
  atelierCanvas.style.opacity = displayMuseum ? '0' : '1';

  if (displayMuseum && currentMuseumPiece) {
    $('placard-inst').textContent = `${currentMuseumPiece.institution.toUpperCase()} · PUBLIC DOMAIN`;
    $('placard-title').textContent = currentMuseumPiece.title;
    $('placard-meta').textContent = [currentMuseumPiece.artist, currentMuseumPiece.date, currentMuseumPiece.medium]
      .filter(Boolean).join(' · ');
  } else {
    $('placard-inst').textContent = currentPaintingInst || 'OPUS PROCEDURAL ATELIER';
    $('placard-title').textContent = currentPaintingTitle || currentScore.title;
    $('placard-meta').textContent = currentPaintingSub || 'Procedural Classical Oil on Linen';
  }
}

// ── Playbill, Chora Music Conservatory Cards & 3D Stage Radar ────────────────

function updatePlaybillAndSchedule(timeSec: number) {
  const pos = concertPositionAt(Date.now());
  const focusSpec = OPUS_INSTRUMENT_FOCUSES.find((f) => f.id === activeFocus);
  $('prog-eyebrow').textContent = `OPUS 8.4 · ${ACOUSTIC_VENUES[venueOverride ?? currentScore.venue].name.toUpperCase()}`;
  $('prog-name').textContent = mode === 'focus' && focusSpec
    ? `${focusSpec.shortLabel} Stretch · Continuous`
    : `${pos.slot.name} · ${pos.slot.focusLabel}`;

  const { movement, section } = activeMovementAndSection(currentScore, timeSec);
  $('pb-era').textContent = `${currentScore.era.toUpperCase()} · ${currentScore.keyName.toUpperCase()}`;
  $('pb-cat').textContent = currentScore.catalogue || currentScore.year || '';
  $('pb-composer').textContent = currentScore.composer;
  $('pb-title').textContent = currentScore.title;
  $('pb-mov').textContent = section ? `${movement.title} · ${section.label}` : movement.title;
  $('pb-forces').textContent = currentScore.forces;

  const mottoBox = $('motto-box');
  if (currentScore.motto) {
    mottoBox.style.display = 'flex';
    $('motto-label').textContent = `Cryptogram (${currentScore.motto.letters.join('·')})`;
    $('motto-notes').textContent = currentScore.motto.noteNames.join(' – ');
  } else {
    mottoBox.style.display = 'none';
  }

  // Live Broadcast Pill Styling
  const pill = $('live-pill');
  pill.classList.remove('device', 'user');
  if (currentScore.provenance === 'device-symphony') {
    pill.classList.add('device');
    $('live-pill-text').textContent = `DEVICE PREMIERE · ROOM ${ROOM_HEX}`;
  } else if (currentScore.provenance === 'user-symphony') {
    pill.classList.add('user');
    $('live-pill-text').textContent = `PERSONAL SYMPHONY · ${(currentScore.dedication || 'FOR YOU').toUpperCase()}`;
  } else if (currentScore.provenance === 'shared-generative') {
    $('live-pill-text').textContent = playing ? 'ON AIR · GENERATIVE SYMPHONY' : 'GENERATIVE SYMPHONY · READY';
  } else {
    $('live-pill-text').textContent = playing ? 'ON AIR · PUBLIC DOMAIN MASTERWORK' : 'CONCERT HALL · READY';
  }

  // Movement progress bars (clickable to seek to any movement!)
  const progEl = $('mov-progress');
  if (progEl.childElementCount !== currentScore.movements.length) {
    progEl.innerHTML = currentScore.movements.map((m, idx) =>
      `<div class="mov-seg" data-mov="${idx}" title="${escapeHtml(m.title)}"><div class="mov-seg-fill"></div></div>`,
    ).join('');
    progEl.querySelectorAll<HTMLElement>('.mov-seg').forEach((seg) => {
      seg.onclick = () => {
        const idx = Number(seg.dataset.mov || 0);
        const targetMov = currentScore.movements[idx];
        if (targetMov && playing) {
          void startOrTransition(currentScore, targetMov.at, 1.0);
        }
      };
    });
  }
  const fills = progEl.querySelectorAll<HTMLElement>('.mov-seg-fill');
  currentScore.movements.forEach((m, idx) => {
    const frac = timeSec <= m.at ? 0 : timeSec >= m.end ? 1 : (timeSec - m.at) / Math.max(0.1, m.end - m.at);
    if (fills[idx]) fills[idx].style.width = `${(frac * 100).toFixed(1)}%`;
  });

  // Update Procedural Painting & Museum Wing if movement changed
  paintAtelierForCurrentWork(movement.index);
  void refreshMuseumForCurrentWork(movement.index);
}

let cachedCards: ConservatoryFactCard[] = [];
function updateConservatoryCards(timeSec: number, activeRigs: OpusRigId[], force = false) {
  const venueId = venueOverride ?? currentScore.venue;
  cachedCards = buildConservatoryProgrammeCards({
    score: currentScore,
    timeSec,
    activeRigs,
    venueId,
  });
  const baseSlot = currentConservatoryCard(cachedCards, timeSec, 24);
  const idx = ((baseSlot.index + conservatoryManualOffset) % cachedCards.length + cachedCards.length) % cachedCards.length;
  const card = cachedCards[idx];
  const key = `${card.id}:${idx}:${cachedCards.length}`;
  if (!force && key === lastConservatoryKey) return;
  lastConservatoryKey = key;

  $('cons-eyebrow').textContent = card.eyebrow;
  $('cons-count').textContent = `${idx + 1} / ${cachedCards.length}`;
  $('cons-title').textContent = card.title;
  $('cons-body').textContent = card.body;
  $('cons-bullets').innerHTML = (card.bullets ?? []).map((b) => `<li>${escapeHtml(b)}</li>`).join('');
}

function drawAcousticStageRadar(chairLevels: Partial<Record<OpusRigId, number>>, dynamicEnergy: number) {
  if (!radarCtx) return;
  const w = radarCanvas.width;
  const h = radarCanvas.height;
  radarCtx.clearRect(0, 0, w, h);

  // Semicircular concert stage risers
  const cx = w * 0.5;
  const cy = h * 0.94;
  radarCtx.strokeStyle = 'rgba(217, 181, 111, 0.16)';
  radarCtx.lineWidth = 1;
  for (const r of [34, 62, 90]) {
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, r, Math.PI, Math.PI * 2);
    radarCtx.stroke();
  }

  // Conductor podium dot
  radarCtx.fillStyle = 'rgba(217, 181, 111, 0.45)';
  radarCtx.beginPath();
  radarCtx.arc(cx, cy - 4, 3, 0, Math.PI * 2);
  radarCtx.fill();

  // Plot every active chair of the current work at its real physical (stageX, stageDepth)!
  const workRigs = new Set<OpusRigId>(currentScore.movements.flatMap((m) => m.rigs));
  for (const rigId of workRigs) {
    const spec = OPUS_RIGS[rigId];
    const lvl = chairLevels[rigId] ?? 0;
    const x = cx + spec.stageX * (w * 0.41);
    const y = cy - 12 - spec.stageDepth * (h * 0.78);
    const rad = 4.2 + lvl * 5.2;

    if (lvl > 0.03) {
      const glow = radarCtx.createRadialGradient(x, y, 1, x, y, rad * 2.6);
      glow.addColorStop(0, `rgba(243, 212, 146, ${Math.min(0.85, 0.25 + lvl * 0.7)})`);
      glow.addColorStop(1, 'rgba(243, 212, 146, 0)');
      radarCtx.fillStyle = glow;
      radarCtx.beginPath();
      radarCtx.arc(x, y, rad * 2.6, 0, Math.PI * 2);
      radarCtx.fill();
    }

    radarCtx.fillStyle = lvl > 0.05 ? '#f5dca4' : 'rgba(217, 181, 111, 0.36)';
    radarCtx.beginPath();
    radarCtx.arc(x, y, rad * 0.65, 0, Math.PI * 2);
    radarCtx.fill();
  }

  // Subtle ambient energy CSS variable driving chandelier & oil-canvas warmth!
  document.documentElement.style.setProperty('--energy', dynamicEnergy.toFixed(3));
}

// ── Zero-Gap Playback & Work Transitions ─────────────────────────────────────

function pickNextWork(): OpusScore {
  if (mode === 'focus') {
    focusWorkIndex++;
    return buildInstrumentFocusWork(activeFocus, focusWorkIndex, {
      seedBase: DEV_SEED,
      venueOverride,
    });
  }
  if (mode === 'piano-concerto') {
    return composePianoConcerto({
      seed: ((currentScore.seed * 1664525 + 1013904223) >>> 0),
      venue: venueOverride ?? undefined,
    });
  }
  if (mode === 'live') {
    const pos = concertPositionAt(Date.now());
    const idx = pos.bill.findIndex((b) =>
      (b.masterworkId && b.masterworkId === currentScore.id) || b.seed === currentScore.seed,
    );
    const nextItem = pos.bill[(idx + 1 + pos.bill.length) % pos.bill.length];
    return buildConcertItemScore(nextItem, { deviceSeed: DEV_SEED, venueOverride });
  }
  if (mode === 'device-symphony') {
    deviceEdition++;
    return composeDeviceSymphony({ deviceSeed: DEV_SEED, editionIndex: deviceEdition, venue: venueOverride ?? undefined });
  }
  if (mode === 'user-symphony') {
    return composeUserSymphony({
      userName: userName || 'Listener',
      deviceSeed: DEV_SEED,
      ephemeralSalt: Date.now() >>> 0,
      venue: venueOverride ?? undefined,
    });
  }
  if (mode === 'broadcast-symphony') {
    return composeSymphony({
      seed: ((currentScore.seed * 1664525 + 1013904223) >>> 0),
      provenance: 'shared-generative',
      venue: venueOverride ?? undefined,
    });
  }
  // Masterworks rotation
  const idx = MASTERWORK_CATALOG.findIndex((m) => m.id === currentScore.id);
  const nextMeta = MASTERWORK_CATALOG[(idx + 1) % MASTERWORK_CATALOG.length];
  const s = nextMeta.build();
  return venueOverride ? { ...s, venue: venueOverride } : s;
}

async function startOrTransition(score: OpusScore, offsetSec = 0, crossfadeSec = 2.2) {
  currentScore = score;
  approachingHandledId = '';
  conservatoryManualOffset = 0;
  lastRenderedPaintingKey = '';
  lastMuseumWorkKey = '';
  showAtelierNow = score.provenance === 'device-symphony' || score.provenance === 'user-symphony';

  updatePlaybillAndSchedule(offsetSec);
  updateConservatoryCards(offsetSec, score.movements[0]?.rigs ?? [], true);

  if (!playing) {
    setStatus('Ready to perform');
    return;
  }
  if (!ctx || !engine) return;

  setStatus(`Tuning ${ACOUSTIC_VENUES[venueOverride ?? score.venue].name}…`);
  try {
    await engine.transitionToScore(score, {
      offsetSec,
      crossfadeSec,
      venue: venueOverride ?? score.venue,
    });
    setStatus('');
  } catch (err) {
    console.error('[opus] transition failed:', err);
    setStatus('Audio initialization error');
  }
}

async function togglePlay() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'playback' });
    engine = new OpusStreamEngine(ctx);
    engine.onApproachingEnd = (finishing) => {
      if (approachingHandledId === finishing.id) return;
      approachingHandledId = finishing.id;
      const next = pickNextWork();
      // Start pre-rendering Deck B smoothly before Deck A finishes!
      setTimeout(() => {
        if (playing && engine?.currentScore?.id === finishing.id) {
          void startOrTransition(next, 0, 2.8);
        }
      }, 14_000);
    };
    engine.onWorkEnded = () => {
      if (playing && approachingHandledId !== currentScore.id) {
        void startOrTransition(pickNextWork(), 0, 1.4);
      }
    };
  }

  if (playing) {
    playing = false;
    engine.stop(0.45);
    await ctx.suspend();
    $('btn-play').textContent = '▶ Enter Concert Hall';
    setStatus('Paused');
    updatePlaybillAndSchedule(engine.currentTimeSec);
    return;
  }

  await ctx.resume();
  playing = true;
  $('btn-play').textContent = '❚❚ Pause Concert';
  await startOrTransition(currentScore, 0, 0.7);
}

// ── UI Event Bindings ────────────────────────────────────────────────────────
$('btn-play').onclick = () => { void togglePlay(); };
$('btn-next').onclick = () => { void startOrTransition(pickNextWork(), 0, 2.0); };

$<HTMLSelectElement>('sel-work').onchange = (e) => {
  const val = (e.target as HTMLSelectElement).value;
  if (val === '__live__') {
    mode = 'live';
    const pos = concertPositionAt(Date.now());
    void startOrTransition(buildConcertItemScore(pos.currentItem, { deviceSeed: DEV_SEED, venueOverride }), 0, 2.0);
  } else if (val.startsWith('__focus_') && val.endsWith('__')) {
    activeFocus = val.slice('__focus_'.length, -2) as OpusInstrumentFocus;
    focusWorkIndex = 0;
    mode = 'focus';
    const next = buildInstrumentFocusWork(activeFocus, 0, { seedBase: DEV_SEED, venueOverride });
    void startOrTransition(next, 0, 2.0);
  } else if (val === '__gen_piano_concerto__') {
    mode = 'piano-concerto';
    const pc = composePianoConcerto({ seed: fnv1a(`opus:pc:${Date.now()}`), venue: venueOverride ?? undefined });
    void startOrTransition(pc, 0, 2.0);
  } else if (val === '__gen_broadcast__') {
    mode = 'broadcast-symphony';
    const sym = composeSymphony({ seed: fnv1a(`opus:manual:${Date.now()}`), provenance: 'shared-generative', venue: venueOverride ?? undefined });
    void startOrTransition(sym, 0, 2.0);
  } else {
    mode = 'masterworks';
    const mw = buildMasterworkById(val);
    void startOrTransition(venueOverride ? { ...mw, venue: venueOverride } : mw, 0, 2.0);
  }
};

$('btn-device-sym').onclick = () => {
  mode = 'device-symphony';
  const sym = composeDeviceSymphony({
    deviceSeed: DEV_SEED,
    editionIndex: deviceEdition++,
    venue: venueOverride ?? undefined,
  });
  void startOrTransition(sym, 0, 2.2);
};

$('btn-user-sym').onclick = () => {
  const raw = $<HTMLInputElement>('inp-user').value.trim() || 'Listener';
  userName = raw;
  saveListenerName(raw);
  mode = 'user-symphony';
  const sym = composeUserSymphony({
    userName: raw,
    deviceSeed: DEV_SEED,
    ephemeralSalt: Date.now() >>> 0,
    venue: venueOverride ?? undefined,
  });
  void startOrTransition(sym, 0, 2.2);
};

$<HTMLSelectElement>('sel-venue').onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  venueOverride = v === 'auto' ? null : (v as AcousticVenueId);
  engine?.setVenue(venueOverride);
  const eff = ACOUSTIC_VENUES[venueOverride ?? currentScore.venue];
  $('venue-rt-label').textContent = `RT60 ${eff.rt60.toFixed(2)} s`;
  updateConservatoryCards(engine?.currentTimeSec ?? 0, engine?.telemetry.activeRigs ?? [], true);
  setStatus(`Hall: ${eff.name}`);
  setTimeout(() => { if ($('status-line').textContent?.startsWith('Hall:')) setStatus(''); }, 2200);
};

$<HTMLSelectElement>('sel-visual').onchange = (e) => {
  visualMode = (e.target as HTMLSelectElement).value as VisualMode;
  applyArtVisibility();
};

$<HTMLSelectElement>('sel-paint-style').onchange = (e) => {
  paintingStyleOverride = (e.target as HTMLSelectElement).value as 'auto' | PaintingStyleId;
  lastRenderedPaintingKey = '';
  const { movement } = activeMovementAndSection(currentScore, engine?.currentTimeSec ?? 0);
  paintAtelierForCurrentWork(movement.index);
};

$('cons-prev').onclick = () => {
  conservatoryManualOffset--;
  updateConservatoryCards(engine?.currentTimeSec ?? 0, engine?.telemetry.activeRigs ?? [], true);
};
$('cons-next').onclick = () => {
  conservatoryManualOffset++;
  updateConservatoryCards(engine?.currentTimeSec ?? 0, engine?.telemetry.activeRigs ?? [], true);
};

$('btn-save-art').onclick = () => {
  const a = document.createElement('a');
  a.href = atelierCanvas.toDataURL('image/png');
  a.download = `opus-${currentScore.id}-painting.png`;
  a.click();
};

$('btn-export-midi').onclick = () => {
  const bytes = exportOpusScoreMidi(currentScore);
  downloadMidi(bytes, `${currentScore.id}.mid`);
};

// ── On-Platform 3,237-Score Library Drawer (`public/scores/catalog.json`) ────
async function renderCatalogList() {
  const listEl = $('catalog-list');
  const sumEl = $('cat-summary');
  if (!catalogCache) {
    sumEl.textContent = 'Loading Plajah’s 3,292-score archive…';
    catalogCache = await getPlatformScoreCatalog('/scores/catalog.json');
  }
  if (!catalogCache) {
    sumEl.textContent = 'Archive catalog.json unavailable in this environment.';
    listEl.innerHTML = '';
    return;
  }
  const q = $<HTMLInputElement>('cat-query').value;
  const rawSrc = $<HTMLSelectElement>('cat-source').value;
  const soloPianoOnly = rawSrc === '__SOLO_PIANO__';
  const src = soloPianoOnly ? undefined : (rawSrc as ScoreEntry['source'] | '');
  const hits = selectClassicalCatalogEntries(catalogCache, {
    composerQuery: q,
    source: src || undefined,
    soloPianoOnly,
    limit: 60,
  });
  sumEl.textContent = `${catalogCache.stats.total.toLocaleString()} scores on platform · Showing ${hits.length} matching classical scores`;
  listEl.innerHTML = hits.map((entry, i) => `
    <button class="catalog-row" data-idx="${i}">
      <div class="catalog-row-title">${escapeHtml(entry.set ? `${entry.set} — ${entry.title}` : entry.title)}</div>
      <div class="catalog-row-sub">${escapeHtml(entry.composer)} · ${escapeHtml(entry.forces || entry.style || 'Classical')} · ${escapeHtml(entry.edition.label)} (${entry.mxlUrl ? 'MusicXML .mxl' : 'MIDI .mid'})</div>
    </button>
  `).join('');

  listEl.querySelectorAll<HTMLButtonElement>('.catalog-row').forEach((btn) => {
    btn.onclick = async () => {
      const entry = hits[Number(btn.dataset.idx || 0)];
      if (!entry || !catalogCache) return;
      setStatus(`Loading "${entry.title}" from Plajah archive…`);
      $('catalog-drawer').classList.remove('open');
      catalogOpen = false;
      try {
        const score = await loadPlatformScoreToOpus(catalogCache, entry);
        mode = 'masterworks';
        if (!playing) await togglePlay();
        await startOrTransition(venueOverride ? { ...score, venue: venueOverride } : score, 0, 2.0);
      } catch (err) {
        console.warn('[opus] platform score fetch failed:', err);
        setStatus('Could not load mirrored score — check connection');
      }
    };
  });
}

$('btn-catalog').onclick = () => {
  catalogOpen = !catalogOpen;
  $('catalog-drawer').classList.toggle('open', catalogOpen);
  if (catalogOpen) void renderCatalogList();
};
$('btn-close-catalog').onclick = () => {
  catalogOpen = false;
  $('catalog-drawer').classList.remove('open');
};
$<HTMLInputElement>('cat-query').oninput = () => { void renderCatalogList(); };
$<HTMLSelectElement>('cat-source').onchange = () => { void renderCatalogList(); };

// Keyboard shortcuts
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); void togglePlay(); }
  else if (e.key === 'n' || e.key === 'N') { void startOrTransition(pickNextWork(), 0, 2.0); }
});

// ── Live Concert Hall UI & Telemetry Loop (4 Hz light tick + 24 Hz stage glow) ─
let lastArtFlip = Date.now();
setInterval(() => {
  const tSec = engine?.currentTimeSec ?? 0;
  const tel = engine?.telemetry;
  const venue = ACOUSTIC_VENUES[venueOverride ?? currentScore.venue];
  $('venue-rt-label').textContent = `RT60 ${venue.rt60.toFixed(2)} s`;

  if (tel && playing) {
    const srKhz = (tel.sampleRate / 1000).toFixed(tel.sampleRate === 44100 ? 1 : 0);
    $('telemetry-pill').innerHTML =
      `<strong>${srKhz} kHz</strong> · ${tel.bufferAheadSec.toFixed(0)}s ahead · <strong>${tel.underrunCount} gaps</strong> · ${escapeHtml(venue.name)}`;
    updatePlaybillAndSchedule(tSec);
    updateConservatoryCards(tSec, tel.activeRigs);
  } else {
    $('telemetry-pill').innerHTML = `<strong>48 kHz</strong> · 0 gaps · <strong>${escapeHtml(venue.name)}</strong>`;
  }

  // Calmly alternate Museum Masterpiece ↔ Procedural Classical Atelier every 42 s in curated-mix mode
  if (visualMode === 'curated-mix' && Date.now() - lastArtFlip > 42_000) {
    lastArtFlip = Date.now();
    showAtelierNow = !showAtelierNow;
    applyArtVisibility();
  }
}, 400);

function animLoop() {
  requestAnimationFrame(animLoop);
  const vis = engine?.liveVisualState ?? { chairLevels: {}, dynamicEnergy: 0.16, activeRigs: [] };
  drawAcousticStageRadar(vis.chairLevels, playing ? vis.dynamicEnergy : 0.14);
}

// Initial render on load
updatePlaybillAndSchedule(0);
updateConservatoryCards(0, currentScore.movements[0]?.rigs ?? [], true);
requestAnimationFrame(animLoop);
