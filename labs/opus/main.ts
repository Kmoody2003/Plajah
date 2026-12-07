// Opus 8.4 — 24/7 Live Classical Television Broadcast & 12-Venue Concert Hall (`labs/opus/main.ts`).
//
// Connects every Opus 8.4 subsystem into an authentic live television concert experience:
//   • Zero-gap Dual-Deck Web Worker WASM Orchestra (`OpusStreamEngine` + Rust ABI v23 DSP)
//   • 12 Architectural 3D Concert Venues (6 Grand Indoor Halls + 6 Outdoor Amphitheaters)
//     automatically rotating every hour — or switchable live on demand!
//   • Real-Life 11-Camera Live Concert Broadcast Cinematography (`ConcertCameraDirector`)
//   • Character Forge Sculpted Musicians + Real Live-Note Playing (`sampleLiveNotesAt` -> 88
//     depressing Steinway keys, violin fingerboard/bowing, trombone 1st–7th slide, copper timpani!)
//   • Synchronized Concert Stage Lighting + Plajah Smart Home Lighting Sync (`OpusSmartLightingBridge`
//     bridging Plajah Home Hub Matter/Hue, Hue/Nanoleaf/Govee/Razer, and local Ambient Bus!)
//   • Tela-Powered Broadcast Lower Third (`OpusTelaLowerThirdController`) with piece name & live stats
//   • Consistent Soft British NPR Female Television Host (Clara Vance) + Live Auditorium Applause
//   • CORS-Free Museum Masterpieces + 6-Style Procedural Classical Painting Atelier (18 s dissolve)
//   • 12 s Wall-Clock Rotating Chora Music Conservatory Programme Cards with live reading progress bar

import { deviceSeed } from '../../services/fast/deviceSignature';
import { downloadMidi } from '../../services/melos/beats/midiExport';
import {
  ACOUSTIC_VENUES,
  ALL_ACOUSTIC_VENUES,
  ALL_CONCERT_SHOTS,
  CONCERT_HALLS,
  INDOOR_CONCERT_HALLS,
  MASTERWORK_CATALOG,
  OPUS_INSTRUMENT_FOCUSES,
  OPUS_RIGS,
  OUTDOOR_CONCERT_HALLS,
  PAINTING_STYLES,
  OpusBroadcastHost,
  OpusDistributedAudioPlayer,
  OpusSmartLightingBridge,
  OpusStreamEngine,
  OpusTelaLowerThirdController,
  OrchestraHallStage3D,
  activeMovementAndSection,
  assessLocalAudioCapability,
  buildConcertItemScore,
  buildConservatoryProgrammeCards,
  buildInstrumentFocusWork,
  buildMasterworkById,
  buildOpusLowerThirdTexts,
  composeDeviceSymphony,
  composePianoConcerto,
  composeSymphony,
  composeUserSymphony,
  composeVenueSwitchAnnouncement,
  composeWorkIntroAnnouncement,
  composeWorkOutroAnnouncement,
  concertHallForTimestamp,
  concertPositionAt,
  exportOpusScoreMidi,
  nextAfterFinished,
  onAirJoinPoint,
  type PlannedConcertItem,
  fetchCuratedMuseumWing,
  fnv1a,
  getPlatformScoreCatalog,
  loadPlatformScoreToOpus,
  pickMuseumPieceForWork,
  probeLanAudioComputeHost,
  renderClassicalPainting,
  sampleLiveNotesAt,
  selectClassicalCatalogEntries,
  triggerHallApplause,
  type AcousticVenueId,
  type AudioComputeMode,
  type ConcertHallId,
  type ConcertShotId,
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
const ART_CYCLE_MS = 18_000;
const CONS_CYCLE_MS = 12_000;
const LOWER_THIRD_PERIOD_MS = 55_000;

type ProgrammeMode =
  | 'live'
  | 'focus'
  | 'masterworks'
  | 'piano-concerto'
  | 'broadcast-symphony'
  | 'device-symphony'
  | 'user-symphony';
type VisualMode = 'curated-mix' | 'museum' | 'atelier';
type StageViewMode = 'concert-hall' | 'gallery';

let mode: ProgrammeMode = 'live';
let activeFocus: OpusInstrumentFocus = 'piano-concertos';
let focusWorkIndex = 0;
let visualMode: VisualMode = 'curated-mix';
let stageViewMode: StageViewMode = 'concert-hall';
let paintingStyleOverride: 'auto' | PaintingStyleId = 'auto';
let venueOverride: AcousticVenueId | null = null;
let hallOverride: ConcertHallId | null = null;
let activeHallId: ConcertHallId = concertHallForTimestamp(Date.now()).hall.id;

let playing = false;
let applaudingNow = false;
let applauseTimer: ReturnType<typeof setTimeout> | null = null;
let endTransitionTimer: ReturnType<typeof setTimeout> | null = null;
let stopApplauseFn: (() => void) | null = null;
let workAnnounceCount = 0;
let userName = readSavedListenerName();
let deviceEdition = 0;

// Accurate full-piece playback tracker (immune to worker buffer lookahead!)
let workStartedAudioTime = 0;
let workStartedOffsetSec = 0;
let workFinishedHandledId = '';
let lastMovementIdxShown = -1;
let lastLowerThirdAt = 0;

// 12-second wall-clock Conservatory card rotation
let consStepIndex = 0;
let lastConsCycleAt = Date.now();
let lastConservatoryKey = '';

// 18-second CORS-free Museum + Procedural Atelier artwork cycling
let artCycleIndex = 0;
let lastArtCycleAt = Date.now();
let lastRenderedPaintingKey = '';
let currentMuseumWing: CuratedMuseumPiece[] = [];
let currentMuseumWingEra = '';
let museumFetchInFlightEra = '';
let currentMuseumPiece: CuratedMuseumPiece | null = null;
let currentPaintingTitle = '';
let currentPaintingSub = '';
let currentPaintingInst = '';

let ctx: AudioContext | null = null;
let engine: OpusStreamEngine | OpusDistributedAudioPlayer | null = null;
let computeMode: AudioComputeMode = 'auto';
let lanHostUrl = '';
let lanHostLabel = '';
let stage3d: OrchestraHallStage3D | null = null;
let currentScore: OpusScore = buildInitialScore();
let catalogCache: ScoreCatalog | null = null;
let catalogOpen = false;

function readSavedListenerName(): string {
  try { return localStorage.getItem('plajah.opus.listenerName') || ''; } catch { return ''; }
}
function saveListenerName(v: string): void {
  try { localStorage.setItem('plajah.opus.listenerName', v); } catch { /* */ }
}

function getEffectiveAcousticVenue(score: OpusScore = currentScore): AcousticVenueId {
  if (venueOverride) return venueOverride;
  return CONCERT_HALLS[activeHallId]?.acousticVenue ?? score.venue;
}

/** The work on air right now (complete works are fetched from the archive, so this is async). */
let liveItem: PlannedConcertItem | null = null;

function buildInitialScore(): OpusScore {
  // Shown until the on-air work has been fetched (a second or two); never played on air
  return buildMasterworkById('pd-mozart-k525');
}

/** Fetch what is on air now and where to join it. */
async function loadOnAirWork(): Promise<{ score: OpusScore; offsetSec: number }> {
  const join = onAirJoinPoint(Date.now());
  setStatus(`Fetching the full score: ${join.item.composerPreview} — ${join.item.titlePreview}…`);
  const score = await buildConcertItemScore(join.item, { deviceSeed: DEV_SEED, venueOverride });
  liveItem = join.item;
  setStatus('');
  return { score, offsetSec: Math.min(join.offsetSec, Math.max(0, score.durationSec - 8)) };
}

/** Pre-load the on-air work so the playbill shows it before the listener presses play. */
async function previewOnAirWork(): Promise<void> {
  try {
    const { score } = await loadOnAirWork();
    if (!playing && mode === 'live') {
      currentScore = score;
      updatePlaybillAndSchedule(0);
      updateConservatoryCards(0, currentScore.movements[0]?.rigs ?? [], true);
    }
  } catch (err) {
    console.warn('[opus] could not pre-load the on-air work:', err);
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Route external public-domain museum CDN URLs through our same-origin CORS-free Vite proxy! */
function proxyArtUrl(url: string): string {
  if (!url || url.startsWith('/') || url.startsWith('data:') || url.startsWith('blob:')) return url;
  return `/api/opus/art-img?url=${encodeURIComponent(url)}`;
}

/** Monotonic real playback position inside `currentScore` (freezes on pause, never jumps ahead to buffered worker time!). */
function getTruePlaybackTimeSec(): number {
  if (!playing || !ctx) return workStartedOffsetSec;
  const elapsed = Math.max(0, ctx.currentTime - workStartedAudioTime);
  return Math.max(0, Math.min(currentScore.durationSec + 8, workStartedOffsetSec + elapsed));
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
        <div class="prog-eyebrow" id="prog-eyebrow">OPUS 8.4 TELEVISION · HOURLY VENUE</div>
        <div class="prog-name" id="prog-name">The Symphony Hour</div>
      </div>
      <div class="telemetry-pill" id="telemetry-pill">
        <strong>48 kHz</strong> · 0 gaps · <strong>Iron Port Orchestra Hall</strong>
      </div>
    </div>
  </header>

  <section class="hall-center">
    <div class="gallery-stage">
      <div class="gilded-frame">
        <div class="frame-mat">
          <div id="concert-hall-3d" class="concert-hall-3d" aria-label="3D Concert Hall Broadcast Stage"></div>
          <img id="museum-img" class="art-layer" alt="Curated Museum Artwork" crossorigin="anonymous" style="opacity:0;" />
          <canvas id="atelier-canvas" class="art-layer" width="1280" height="720" style="opacity:1;"></canvas>
          <div class="candlelight-glaze"></div>
          <div class="stage-hud-top">
            <div class="stage-hud-left">
              <div id="spotlight-pill" class="spotlight-pill" title="Click any orchestral section on stage to spotlight and lock Telephoto Cam 4 onto it">
                <span class="spot-dot"></span>
                <span id="spotlight-text">CAM 1 · Full Orchestra</span>
              </div>
            </div>
            <div class="stage-hud-right">
              <select id="sel-hall" class="cam-select" title="12 Concert Halls (6 Indoor + 6 Outdoor) — switches automatically every hour!">
                <option value="auto">🏛 Hourly Venue (12 Halls)</option>
                <optgroup label="6 Grand Indoor Concert Halls">
                  ${INDOOR_CONCERT_HALLS.map((h) => `<option value="${h.id}">🏛 ${escapeHtml(h.shortName)}</option>`).join('')}
                </optgroup>
                <optgroup label="6 Outdoor Amphitheaters & Pavilions">
                  ${OUTDOOR_CONCERT_HALLS.map((h) => `<option value="${h.id}">🌌 ${escapeHtml(h.shortName)}</option>`).join('')}
                </optgroup>
              </select>
              <select id="sel-camera" class="cam-select" title="Live 11-Camera Concert Cinematography Director">
                <option value="auto">🎥 Auto Director (11 Cams)</option>
                ${ALL_CONCERT_SHOTS.map((s) => `<option value="${s.id}">🎥 ${escapeHtml(s.shortLabel)}</option>`).join('')}
              </select>
              <button id="btn-stage-view" class="view-toggle-btn" title="Switch between 3D Live Concert Stage and Framed Art Gallery (C)">🖼 Gallery</button>
            </div>
          </div>
          <div id="host-banner" class="host-banner" role="status" aria-live="polite">
            <div class="host-banner-head">
              <span class="host-onair-dot"></span>
              <span id="host-eyebrow">LIVE TELEVISION BROADCAST</span>
              <span>·</span>
              <span id="host-presenter">CLARA VANCE</span>
            </div>
            <div id="host-text" class="host-banner-text"></div>
          </div>
          <canvas id="tela-lower-third" class="tela-lower-third-canvas" aria-hidden="true"></canvas>
          <div id="art-placard" class="placard">
            <div>
              <div class="placard-inst" id="placard-inst">OPUS PROCEDURAL ATELIER</div>
              <div class="placard-title" id="placard-title">Preparing Canvas…</div>
              <div class="placard-meta" id="placard-meta">Classical Oil Study</div>
            </div>
            <div class="placard-art-nav">
              <button id="art-prev" title="Previous Artwork">‹</button>
              <button id="art-next" title="Next Artwork (A)">›</button>
            </div>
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

      <div id="cons-card" class="panel-card conservatory-card">
        <div class="cons-top">
          <div class="cons-eyebrow" id="cons-eyebrow">CHORA MUSIC CONSERVATORY</div>
          <div class="cons-nav">
            <span class="cons-count" id="cons-count">1 / 7</span>
            <button id="cons-prev" title="Previous Conservatory Note">‹</button>
            <button id="cons-next" title="Next Conservatory Note">›</button>
          </div>
        </div>
        <div class="cons-progress-track"><div id="cons-progress-fill" class="cons-progress-fill"></div></div>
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
      <button id="btn-full-symphony" title="Stream a COMPLETE uncut CC0 multi-part symphony movement (Beethoven 1–9, Brahms 1–4, Bach Brandenburg) from Chora's Score Library">🎻 Full Symphonies (96)</button>
      <button id="btn-bass-piano" title="Audition Rachmaninoff Op. 3 No. 2 (lowest A0/C♯1 Steinway bass strings, pedal mechanics & organic treble on Cam 5 tight shot)">🔊 Bass Grand (A0)</button>
      <button id="btn-piano-stretch" title="Play CLAVIS Concert Grand Piano & Piano Concertos immediately">🎹 Piano Concertos</button>
      <button id="btn-next" title="Next work on programme (N)">Next Work ›</button>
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
      <button id="btn-catalog" title="Browse 3,388 public-domain scores (including 96 complete CC0 symphonies) in Chora's archive">Library (3,388 Scores)</button>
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
      <select id="sel-compute" title="Audio DSP Compute Engine (use Plajah Home PC/Phone LAN Offload or Pre-Bounced Stream on low-power TVs)">
        <option value="auto">⚡ Audio: Auto (Smart Detect)</option>
        <option value="local-wasm">⚡ Local WASM (This Device)</option>
        <option value="lan-offload">🖥 LAN PC/Phone Offload</option>
        <option value="bounced-stream">💾 Pre-Bounced Stream Cache</option>
      </select>
      <select id="sel-venue" title="Physical Acoustic Reverb Override">
        <option value="auto">Acoustics: Match Hall</option>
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
      <button id="btn-smart-lights" class="smart-sync-btn" title="Sync viewer room smart lighting via Plajah Smart Home (Matter, Philips Hue, Nanoleaf, Govee, Ambient Bus)">
        <span class="light-swatch"></span>
        <span id="smart-lights-label">Home Lights: Off</span>
      </button>
      <button id="btn-lower-third" title="Display Tela-powered TV lower third with piece name & live stats (L)">📺 Lower Third</button>
      <button id="btn-host-voice" title="Toggle consistent British NPR TV broadcast host voice (Clara Vance)">🎙 Host: On</button>
      <button id="btn-applause" title="Trigger live hall applause & Clara Vance TV intro">👏 Host Intro</button>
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
        <option value="OPENSCORE_ORCHESTRA">🎻 Full Symphonies & Orchestra (96 CC0 · Beethoven 1–9, Brahms 1–4, Bach)</option>
        <option value="">All Classical Collections (3,388 Scores)</option>
        <option value="__SOLO_PIANO__">🎹 Solo Piano Works (Chopin / Beethoven / Bach / Mozart)</option>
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
const stage3dEl = $('concert-hall-3d');
const artPlacardEl = $('art-placard');

// ── Tela-Powered Broadcast Lower Third Controller ────────────────────────────
const telaLowerThird = new OpusTelaLowerThirdController($<HTMLCanvasElement>('tela-lower-third'));

function showPieceLowerThird(timeSec = getTruePlaybackTimeSec(), durationSec = 10.5) {
  lastLowerThirdAt = Date.now();
  const texts = buildOpusLowerThirdTexts(currentScore, getEffectiveAcousticVenue(), timeSec, activeHallId);
  telaLowerThird.show(texts, durationSec);
}

function setStatus(msg: string) {
  $('status-line').textContent = msg;
}

// ── Plajah Smart Home Lighting Sync Bridge ───────────────────────────────────
const smartLightsBridge = new OpusSmartLightingBridge({
  onStatus: (st) => {
    const btn = $('btn-smart-lights');
    const lbl = $('smart-lights-label');
    btn.classList.toggle('synced', st.enabled);
    document.body.classList.toggle('smart-sync-active', st.enabled);
    lbl.textContent = st.enabled
      ? (st.hubLightCount + st.directLightCount > 0 ? `Home Lights: ${st.hubLightCount + st.directLightCount} Synced` : 'Home Lights: Synced')
      : 'Home Lights: Off';
    btn.title = `${st.summary}${st.lastCue ? ` · ${st.lastCue.moodLabel} (${st.lastCue.kelvin}K, ${Math.round(st.lastCue.brightness * 100)}%)` : ''}`;
  },
});
// Initialize button label immediately
smartLightsBridge.setEnabled(smartLightsBridge.enabled);

// ── Live Television Broadcast Host & Auditorium Applause ─────────────────────
let lastSpokenHostText = '';
let lastSpokenHostAtMs = 0;

const broadcastHost = new OpusBroadcastHost({
  onAnnouncementStart: (a) => {
    $('host-eyebrow').textContent = a.eyebrow;
    $('host-presenter').textContent = a.presenter.toUpperCase();
    $('host-text').textContent = a.text;
    $('host-banner').classList.add('visible');
  },
  onAnnouncementEnd: () => {
    $('host-banner').classList.remove('visible');
  },
  onDuckAudio: (ducked) => {
    if (!engine || !ctx) return;
    // Keep the orchestra UP and clearly audible — only a velvety -1.7 dB kiss while the host speaks softly underneath!
    const target = ducked ? 0.82 : 1.0;
    engine.master.gain.setTargetAtTime(target, ctx.currentTime, ducked ? 0.75 : 1.05);
  },
});
// Tuck the recorded host voice gently underneath the concert hall presence
broadcastHost.voiceVolume = 0.42;

function announceHostSmoothly(
  a: ReturnType<typeof composeWorkIntroAnnouncement>,
  opts: { force?: boolean } = {},
): boolean {
  const now = Date.now();
  // Never repeat the exact same host line back-to-back or crowd two transitions within 32 s
  if (!opts.force && (a.text === lastSpokenHostText || now - lastSpokenHostAtMs < 32_000)) {
    return false;
  }
  lastSpokenHostText = a.text;
  lastSpokenHostAtMs = now;
  return broadcastHost.announce(a, { force: true });
}

function fireConcertApplause(durationSec = 4.6) {
  applaudingNow = true;
  if (applauseTimer) clearTimeout(applauseTimer);
  if (stopApplauseFn) { stopApplauseFn(); stopApplauseFn = null; }
  if (ctx && ctx.state === 'running') {
    stopApplauseFn = triggerHallApplause(ctx, { durationSec, level: 0.13 });
  }
  applauseTimer = setTimeout(() => {
    applaudingNow = false;
    applauseTimer = null;
  }, durationSec * 1000);
}

// Lab-only perf hook: `__opusStage.getRenderStats()` in the console.
Object.defineProperty(window, '__opusStage', { get: () => stage3d, configurable: true });

// ── 3D 12-Venue Concert Hall Broadcast Stage Initialization ──────────────────
let lastSpotlightLabel = '';
let lastCssSwatchHex = '';
try {
  stage3d = new OrchestraHallStage3D(stage3dEl, {
    onChairClick: (rigId) => {
      const name = OPUS_RIGS[rigId].name.replace(/\s*\([^)]*\)\s*/g, '');
      const camSel = $<HTMLSelectElement>('sel-camera');
      if (camSel) camSel.value = 'spotlight-focus';
      $('spotlight-text').textContent = `CAM 4 LOCKED · ${name}`;
      setStatus(`Telephoto Cam 4 locked on ${name}`);
      setTimeout(() => { if ($('status-line').textContent?.startsWith('Telephoto')) setStatus(''); }, 2400);
    },
    onDirectorChange: (state) => {
      const label = `CAM ${state.cameraNum} · ${state.motionStyle} · ${state.focusRigLabel}`;
      if (label !== lastSpotlightLabel) {
        lastSpotlightLabel = label;
        $('spotlight-text').textContent = label;
      }
    },
    onLightingCue: (cue, hallId, focusRig) => {
      if (cue.hex !== lastCssSwatchHex) {
        lastCssSwatchHex = cue.hex;
        document.documentElement.style.setProperty('--sync-light', cue.hex);
      }
      smartLightsBridge.pushCue(cue, { hallId, focusRig, energy: engine?.liveVisualState.dynamicEnergy ?? 0.2 });
    },
  });
  stage3d.setVenueHall(activeHallId);
} catch (err) {
  console.warn('[opus] WebGL 3D Concert Stage unavailable — falling back to Framed Art Gallery:', err);
  stageViewMode = 'gallery';
  stage3dEl.style.display = 'none';
}

function applyStageViewMode() {
  const show3d = stageViewMode === 'concert-hall' && stage3d !== null;
  stage3dEl.style.opacity = show3d ? '1' : '0';
  stage3dEl.style.pointerEvents = show3d ? 'auto' : 'none';
  $('btn-stage-view').textContent = show3d ? '🖼 Gallery' : '🏛 3D Hall';
}
applyStageViewMode();

function switchConcertHall(newHallId: ConcertHallId, announceSwitch = false) {
  if (newHallId === activeHallId) return;
  activeHallId = newHallId;
  const hall = CONCERT_HALLS[activeHallId];
  stage3d?.setVenueHall(activeHallId);
  if ($<HTMLSelectElement>('sel-camera')?.value === 'auto') {
    stage3d?.director.resetToAuto();
  }
  if (!venueOverride) {
    engine?.setVenue(hall.acousticVenue);
  }
  updatePlaybillAndSchedule(getTruePlaybackTimeSec());
  showPieceLowerThird(getTruePlaybackTimeSec(), 10.5);
  if (announceSwitch && playing) {
    announceHostSmoothly(composeVenueSwitchAnnouncement(hall));
  }
  setStatus(`${hall.setting === 'outdoor' ? '🌌 Outdoor' : '🏛 Indoor'}: ${hall.name}`);
  setTimeout(() => { if ($('status-line').textContent?.includes(hall.name)) setStatus(''); }, 3200);
}

// ── Visual Engine: CORS-Free Museum Masterpieces + Procedural Atelier (18 s cycle) ──

function paintAtelierSlide(movIdx: number, slideIdx: number): void {
  const mov = currentScore.movements[movIdx] ?? currentScore.movements[0];
  const baseStyle = mov?.paintingStyle ?? 'baroque-chiaroscuro';
  const styleCycle: PaintingStyleId[] = [
    baseStyle,
    'romantic-landscape',
    'baroque-chiaroscuro',
    'impressionist-pleinair',
    'renaissance-fresco',
    'nocturne-tonalist',
    'dutch-still-life',
  ];
  const style: PaintingStyleId = paintingStyleOverride === 'auto'
    ? styleCycle[((slideIdx % styleCycle.length) + styleCycle.length) % styleCycle.length]
    : paintingStyleOverride;
  const paintSeed = fnv1a(`opus:paint:${currentScore.seed}:${movIdx}:${DEV_SEED}:${style}:${slideIdx}`);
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
}

function presentAtelierSlide(movIdx: number, slideIdx: number): void {
  paintAtelierSlide(movIdx, slideIdx);
  museumImg.style.opacity = '0';
  atelierCanvas.style.opacity = '1';
  $('placard-inst').textContent = currentPaintingInst || 'OPUS PROCEDURAL ATELIER';
  $('placard-title').textContent = currentPaintingTitle || currentScore.title;
  $('placard-meta').textContent = currentPaintingSub || 'Procedural Classical Oil on Linen';
  stage3d?.updateProjectedArtwork(atelierCanvas);
}

function presentMuseumSlide(movIdx: number, slideIdx: number): void {
  if (!currentMuseumWing.length) {
    presentAtelierSlide(movIdx, slideIdx);
    return;
  }
  const picked = pickMuseumPieceForWork(currentMuseumWing, currentScore.seed ^ DEV_SEED, movIdx + slideIdx);
  if (!picked) {
    presentAtelierSlide(movIdx, slideIdx);
    return;
  }
  const proxiedUrl = proxyArtUrl(picked.imageUrl);
  const loader = new Image();
  loader.crossOrigin = 'anonymous';
  loader.onload = () => {
    currentMuseumPiece = picked;
    museumImg.src = proxiedUrl;
    museumImg.style.opacity = '1';
    atelierCanvas.style.opacity = '0';
    $('placard-inst').textContent = `${picked.institution.toUpperCase()} · PUBLIC DOMAIN`;
    $('placard-title').textContent = picked.title;
    $('placard-meta').textContent = [picked.artist, picked.date, picked.medium].filter(Boolean).join(' · ');
    stage3d?.updateProjectedArtwork(loader);
  };
  loader.onerror = () => {
    // Graceful silent fallback to fresh procedural classical painting!
    presentAtelierSlide(movIdx, slideIdx);
  };
  loader.src = proxiedUrl;
}

function showArtworkSlide(movIdx: number, slideIdx: number): void {
  lastArtCycleAt = Date.now();
  if (visualMode === 'atelier') {
    presentAtelierSlide(movIdx, slideIdx);
  } else if (visualMode === 'museum') {
    presentMuseumSlide(movIdx, slideIdx);
  } else {
    // Curated Mix: alternate cleanly between curated museum works & freshly painted procedural classical studies!
    const preferMuseum = currentMuseumWing.length > 0 && ((slideIdx & 1) === 1);
    if (preferMuseum) presentMuseumSlide(movIdx, slideIdx);
    else presentAtelierSlide(movIdx, slideIdx);
  }
}

async function ensureMuseumWingForEra(era: OpusScore['era'], movIdx: number): Promise<void> {
  if (currentMuseumWingEra === era && currentMuseumWing.length > 0) return;
  if (museumFetchInFlightEra === era) return;
  museumFetchInFlightEra = era;
  try {
    const wing = await fetchCuratedMuseumWing(era, 18);
    if (wing.length > 0) {
      currentMuseumWing = wing;
      currentMuseumWingEra = era;
      if (visualMode !== 'atelier') {
        artCycleIndex++;
        showArtworkSlide(movIdx, artCycleIndex);
      }
    }
  } finally {
    if (museumFetchInFlightEra === era) museumFetchInFlightEra = '';
  }
}

// ── Playbill, 12-Second Wall-Clock Chora Conservatory Cards & 3D Stage Radar ─

function updatePlaybillAndSchedule(timeSec: number) {
  const pos = concertPositionAt(Date.now());
  const focusSpec = OPUS_INSTRUMENT_FOCUSES.find((f) => f.id === activeFocus);
  const hall = CONCERT_HALLS[activeHallId];
  const hourly = concertHallForTimestamp(Date.now());
  const settingBadge = hall.setting === 'outdoor' ? 'OUTDOOR AMPHITHEATER' : 'INDOOR HALL';
  const nextHint = hallOverride ? 'LOCKED' : `NEXT HALL IN ${hourly.minutesRemaining}M`;
  $('prog-eyebrow').textContent = `${hall.shortName.toUpperCase()} · ${settingBadge} · ${nextHint}`;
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

  const pill = $('live-pill');
  pill.classList.remove('device', 'user');
  if (currentScore.provenance === 'device-symphony') {
    pill.classList.add('device');
    $('live-pill-text').textContent = `DEVICE PREMIERE · ROOM ${ROOM_HEX}`;
  } else if (currentScore.provenance === 'user-symphony') {
    pill.classList.add('user');
    $('live-pill-text').textContent = `PERSONAL SYMPHONY · ${(currentScore.dedication || 'FOR YOU').toUpperCase()}`;
  } else if (currentScore.provenance === 'shared-generative') {
    $('live-pill-text').textContent = playing ? 'ON AIR · LIVE TELEVISION SYMPHONY' : 'GENERATIVE SYMPHONY · READY';
  } else {
    $('live-pill-text').textContent = playing ? 'ON AIR · LIVE TELEVISION CONCERT' : 'CONCERT HALL · READY';
  }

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
          void startOrTransition(currentScore, targetMov.at, 1.0, { announce: false });
        }
      };
    });
  }
  const fills = progEl.querySelectorAll<HTMLElement>('.mov-seg-fill');
  currentScore.movements.forEach((m, idx) => {
    const frac = timeSec <= m.at ? 0 : timeSec >= m.end ? 1 : (timeSec - m.at) / Math.max(0.1, m.end - m.at);
    if (fills[idx]) fills[idx].style.width = `${(frac * 100).toFixed(1)}%`;
  });

  // Trigger fresh artwork + Tela lower third whenever a new movement begins!
  if (movement.index !== lastMovementIdxShown) {
    lastMovementIdxShown = movement.index;
    artCycleIndex++;
    showArtworkSlide(movement.index, artCycleIndex);
    void ensureMuseumWingForEra(currentScore.era, movement.index);
    if (playing && movement.index > 0) {
      showPieceLowerThird(timeSec, 9.5);
    }
  }
}

let cachedCards: ConservatoryFactCard[] = [];
function updateConservatoryCards(timeSec: number, activeRigs: OpusRigId[], force = false) {
  const venueId = getEffectiveAcousticVenue();
  cachedCards = buildConservatoryProgrammeCards({
    score: currentScore,
    timeSec,
    activeRigs,
    venueId,
  });
  if (!cachedCards.length) return;
  const idx = ((consStepIndex % cachedCards.length) + cachedCards.length) % cachedCards.length;
  const card = cachedCards[idx];
  const key = `${card.id}:${idx}:${cachedCards.length}`;
  if (!force && key === lastConservatoryKey) return;
  lastConservatoryKey = key;

  const cardEl = $('cons-card');
  cardEl.classList.remove('pulse-swap');
  void cardEl.offsetWidth;
  cardEl.classList.add('pulse-swap');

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

  const cx = w * 0.5;
  const cy = h * 0.94;
  radarCtx.strokeStyle = 'rgba(217, 181, 111, 0.16)';
  radarCtx.lineWidth = 1;
  for (const r of [34, 62, 90]) {
    radarCtx.beginPath();
    radarCtx.arc(cx, cy, r, Math.PI, Math.PI * 2);
    radarCtx.stroke();
  }

  radarCtx.fillStyle = 'rgba(217, 181, 111, 0.45)';
  radarCtx.beginPath();
  radarCtx.arc(cx, cy - 4, 3, 0, Math.PI * 2);
  radarCtx.fill();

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

  document.documentElement.style.setProperty('--energy', dynamicEnergy.toFixed(3));
}

// ── Full-Piece Playback & Seamless Zero-Gap Work Transitions ─────────────────

/** Next work and where to start it. Live mode follows the broadcast clock; other modes start at 0. */
async function pickNextWorkAndOffset(): Promise<{ score: OpusScore; offsetSec: number }> {
  if (mode === 'live') {
    const nxt = nextAfterFinished(Date.now(), liveItem);
    setStatus(`Fetching the full score: ${nxt.item.composerPreview} — ${nxt.item.titlePreview}…`);
    const score = await buildConcertItemScore(nxt.item, { deviceSeed: DEV_SEED, venueOverride });
    setStatus('');
    liveItem = nxt.item;
    return { score, offsetSec: Math.min(nxt.offsetSec, Math.max(0, score.durationSec - 8)) };
  }
  if (mode === 'focus') {
    focusWorkIndex++;
    return { score: await loadFocusWork(activeFocus, focusWorkIndex), offsetSec: 0 };
  }
  return { score: pickNextWork(), offsetSec: 0 };
}

/** A focus stretch item: the complete work (every movement), fetched from the score archive. */
async function loadFocusWork(focus: OpusInstrumentFocus, index: number): Promise<OpusScore> {
  setStatus('Fetching the complete score…');
  try {
    return await buildInstrumentFocusWork(focus, index, { seedBase: DEV_SEED, venueOverride });
  } finally {
    setStatus('');
  }
}

function pickNextWork(): OpusScore {
  if (mode === 'piano-concerto') {
    return composePianoConcerto({
      seed: ((currentScore.seed * 1664525 + 1013904223) >>> 0),
      venue: venueOverride ?? undefined,
    });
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
  const idx = MASTERWORK_CATALOG.findIndex((m) => m.id === currentScore.id);
  const nextMeta = MASTERWORK_CATALOG[(idx + 1) % MASTERWORK_CATALOG.length];
  const s = nextMeta.build();
  return venueOverride ? { ...s, venue: venueOverride } : s;
}

/**
 * Triggered ONLY when the entire piece has genuinely played through to its final note & reverb tail
 * (via `engine.onWorkEnded`), preventing any premature 16-second cutoff!
 */
function handleFullWorkCompleted(finishing: OpusScore) {
  if (!playing || workFinishedHandledId === finishing.id || currentScore.id !== finishing.id) return;
  workFinishedHandledId = finishing.id;
  fireConcertApplause(4.8);
  void (async () => {
    let next: OpusScore;
    let nextOffset = 0;
    try {
      ({ score: next, offsetSec: nextOffset } = await pickNextWorkAndOffset());
    } catch (err) {
      console.warn('[opus] next work failed to load, composing a symphony instead:', err);
      next = composeSymphony({ seed: fnv1a(`opus:fallback:${Date.now()}`), provenance: 'shared-generative', venue: venueOverride ?? undefined });
    }
    if (!playing || currentScore.id !== finishing.id) return;
    finishWorkTransition(finishing, next, nextOffset);
  })();
}

function finishWorkTransition(finishing: OpusScore, next: OpusScore, nextOffset: number) {
  const effVenue = getEffectiveAcousticVenue(finishing);
  const outro = composeWorkOutroAnnouncement(finishing, effVenue, next, activeHallId);
  const spoke = announceHostSmoothly(outro);
  // Let the host finish smoothly into a gentle 2.8 s orchestral bloom instead of cutting mid-sentence!
  const leadInMs = spoke ? Math.max(4600, Math.min(8400, outro.durationMs - 1400)) : 4200;
  if (endTransitionTimer) clearTimeout(endTransitionTimer);
  endTransitionTimer = setTimeout(() => {
    endTransitionTimer = null;
    if (playing && currentScore.id === finishing.id) {
      void startOrTransition(next, nextOffset, 2.8, { announce: false });
    }
  }, leadInMs);
}

async function startOrTransition(
  score: OpusScore,
  offsetSec = 0,
  crossfadeSec = 2.0,
  opts: { announce?: boolean; applauseFirst?: boolean; preserveOpeningShot?: boolean } = {},
) {
  if (endTransitionTimer) {
    clearTimeout(endTransitionTimer);
    endTransitionTimer = null;
  }
  currentScore = score;
  workFinishedHandledId = '';
  workStartedOffsetSec = offsetSec;
  workStartedAudioTime = ctx?.currentTime ?? 0;
  consStepIndex = 0;
  lastConsCycleAt = Date.now();
  lastMovementIdxShown = -1;
  lastRenderedPaintingKey = '';

  updatePlaybillAndSchedule(offsetSec);
  updateConservatoryCards(offsetSec, score.movements[0]?.rigs ?? [], true);
  showPieceLowerThird(offsetSec, 10.5);

  if (!playing) {
    setStatus('Ready to perform');
    return;
  }
  if (!ctx || !engine) return;

  const effVenue = getEffectiveAcousticVenue(score);
  if (opts.applauseFirst) {
    fireConcertApplause(4.2);
  }
  if ($<HTMLSelectElement>('sel-camera')?.value === 'auto' && !opts.preserveOpeningShot) {
    stage3d?.director.resetToAuto();
  }

  setStatus(`Tuning ${CONCERT_HALLS[activeHallId].shortName}…`);
  try {
    await engine.transitionToScore(score, {
      offsetSec,
      crossfadeSec,
      venue: effVenue,
    });
    // Lock exact monotonic start clock right as audio begins playing!
    workStartedAudioTime = ctx.currentTime;
    workStartedOffsetSec = offsetSec;
    setStatus('');
    // Never step on the opening bars of a piece — only speak a calm intro when explicitly requested
    // (`opts.announce === true`, e.g. manual Host Intro button); otherwise the Tela lower third identifies the work silently!
    if (opts.announce === true && offsetSec < 1.0) {
      const intro = composeWorkIntroAnnouncement(score, effVenue, workAnnounceCount++, activeHallId);
      announceHostSmoothly(intro);
    }
  } catch (err) {
    console.error('[opus] transition failed:', err);
    setStatus('Audio initialization error');
  }
}

async function ensureAudioEngine(): Promise<void> {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'playback' });
  }
  const cap = assessLocalAudioCapability();
  const desired = computeMode === 'auto' ? cap.recommendedMode : computeMode;

  if (desired === 'lan-offload' || desired === 'bounced-stream') {
    if (!lanHostUrl) {
      const host = await probeLanAudioComputeHost();
      if (host.available) {
        lanHostUrl = host.hostUrl;
        lanHostLabel = `${host.hostName} (${host.cpuCores}c LAN)`;
      }
    }
    if (lanHostUrl) {
      if (engine) engine.dispose();
      const dist = new OpusDistributedAudioPlayer(ctx, {
        hostUrl: lanHostUrl,
        mode: desired,
        sampleRate: 44100,
      });
      dist.onWorkEnded = (ended) => handleFullWorkCompleted(ended);
      engine = dist;
      setStatus(`Audio offloaded to ${lanHostLabel}`);
      return;
    }
    setStatus('No LAN host found — using Local WASM');
  }

  if (!(engine instanceof OpusStreamEngine)) {
    if (engine) engine.dispose();
    const local = new OpusStreamEngine(ctx);
    // Deliberately do NOT cut pieces early on `onApproachingEnd` (which can fire early due to 36 s
    // worker buffer lookahead on shorter works). Wait cleanly for full completion in `onWorkEnded`!
    local.onApproachingEnd = () => {};
    local.onWorkEnded = (ended) => handleFullWorkCompleted(ended);
    engine = local;
  }
}

async function togglePlay(preserveOpeningShot = false) {
  if (!ctx || !engine) {
    await ensureAudioEngine();
  }
  if (!ctx || !engine) return;

  if (playing) {
    workStartedOffsetSec = Math.min(currentScore.durationSec, getTruePlaybackTimeSec());
    playing = false;
    broadcastHost.cancel();
    if (stopApplauseFn) { stopApplauseFn(); stopApplauseFn = null; }
    if (endTransitionTimer) { clearTimeout(endTransitionTimer); endTransitionTimer = null; }
    applaudingNow = false;
    engine.stop(0.45);
    await ctx.suspend();
    $('btn-play').textContent = '▶ Enter Concert Hall';
    setStatus('Paused');
    updatePlaybillAndSchedule(workStartedOffsetSec);
    return;
  }

  await ctx.resume();
  playing = true;
  $('btn-play').textContent = '❚❚ Pause Concert';
  if (mode === 'live') {
    // Join the broadcast where it is now: the whole work, at the bar the hall is playing
    try {
      const { score, offsetSec } = await loadOnAirWork();
      await startOrTransition(score, offsetSec, 1.0, { announce: false, preserveOpeningShot });
      return;
    } catch (err) {
      console.warn('[opus] on-air work failed to load:', err);
      setStatus('Could not fetch the on-air score; playing from the lab instead');
    }
  }
  await startOrTransition(currentScore, 0, 1.0, { announce: false, preserveOpeningShot });
}

// ── UI Event Bindings ────────────────────────────────────────────────────────
let fullSymphonyCursor = 0;
async function playNextFullCatalogSymphony(): Promise<void> {
  setStatus('Loading complete CC0 multi-part symphony from Chora Score Library…');
  if (!catalogCache) {
    catalogCache = await getPlatformScoreCatalog('/scores/catalog.json');
  }
  const symphonies = catalogCache
    ? selectClassicalCatalogEntries(catalogCache, { source: 'OPENSCORE_ORCHESTRA', limit: 96 })
        .filter((e) => /Symphony|Brandenburg/i.test(`${e.set ?? ''} ${e.title}`))
    : [];
  if (!catalogCache || !symphonies.length) {
    setStatus('Full symphony archive unavailable — playing Beethoven Symphony No. 5');
    const fallback = buildMasterworkById('pd-beethoven-5');
    if (!playing) { currentScore = fallback; await togglePlay(); }
    else await startOrTransition(fallback, 0, 1.4);
    return;
  }
  // Pick featured famous symphony movements first (Beethoven 5, 9, 7, 3, Brahms 1, 4, Bach Brandenburg 3, Amy Beach)
  const featured = [
    ...symphonies.filter((e) => /Op\. 67|Op\. 125|Op\. 92|Op\. 55|Op\. 68|BWV 1048|Op\. 32/i.test(`${e.set ?? ''} ${e.title}`)),
    ...symphonies,
  ];
  const entry = featured[fullSymphonyCursor++ % featured.length];
  setStatus(`Fetching full score: ${entry.composer} — ${entry.title}…`);
  try {
    const score = await loadPlatformScoreToOpus(catalogCache, entry);
    mode = 'masterworks';
    if (!playing) {
      currentScore = venueOverride ? { ...score, venue: venueOverride } : score;
      await togglePlay();
    } else {
      await startOrTransition(venueOverride ? { ...score, venue: venueOverride } : score, 0, 1.6);
    }
    setStatus(`Now performing complete CC0 score (${Math.round(score.durationSec / 60)}m ${Math.round(score.durationSec % 60)}s · ${score.events.length.toLocaleString()} notes)`);
  } catch (err) {
    console.warn('[opus] full symphony fetch failed:', err);
    setStatus('Could not download symphony .mxl — check network');
  }
}

$('btn-play').onclick = () => { void togglePlay(); };
$('btn-full-symphony').onclick = () => { void playNextFullCatalogSymphony(); };
$('btn-bass-piano').onclick = async () => {
  mode = 'masterworks';
  const next = buildMasterworkById('pd-rachmaninoff-op3-2');
  const sel = $<HTMLSelectElement>('sel-work');
  if (sel) sel.value = 'pd-rachmaninoff-op3-2';
  // Open on Cam 5 unobstructed Pianist tight shot, while keeping Auto Broadcast Director LIVE
  // so cameras smoothly keep switching across all concert angles!
  const camSel = $<HTMLSelectElement>('sel-camera');
  if (camSel) camSel.value = 'auto';
  stage3d?.cueOpeningShot('piano-profile');
  if (!playing) {
    currentScore = venueOverride ? { ...next, venue: venueOverride } : next;
    await togglePlay(true);
  } else {
    await startOrTransition(venueOverride ? { ...next, venue: venueOverride } : next, 0, 1.4, {
      announce: false,
      preserveOpeningShot: true,
    });
  }
};
$('btn-piano-stretch').onclick = async () => {
  activeFocus = 'piano-concertos';
  focusWorkIndex = 0;
  mode = 'focus';
  const sel = $<HTMLSelectElement>('sel-work');
  if (sel) sel.value = '__focus_piano-concertos__';
  const next = await loadFocusWork('piano-concertos', 0);
  if (!playing) {
    currentScore = next;
    await togglePlay();
  } else {
    await startOrTransition(next, 0, 1.4);
  }
};
$('btn-next').onclick = () => { void pickNextWorkAndOffset().then(({ score, offsetSec }) => startOrTransition(score, offsetSec, 2.0)); };

$<HTMLSelectElement>('sel-work').onchange = (e) => {
  const val = (e.target as HTMLSelectElement).value;
  if (val === '__live__') {
    mode = 'live';
    void loadOnAirWork().then(({ score, offsetSec }) => startOrTransition(score, offsetSec, 2.0));
  } else if (val.startsWith('__focus_') && val.endsWith('__')) {
    activeFocus = val.slice('__focus_'.length, -2) as OpusInstrumentFocus;
    focusWorkIndex = 0;
    mode = 'focus';
    void loadFocusWork(activeFocus, 0).then((next) => startOrTransition(next, 0, 2.0));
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

$<HTMLSelectElement>('sel-hall').onchange = (e) => {
  const val = (e.target as HTMLSelectElement).value;
  if (val === 'auto') {
    hallOverride = null;
    switchConcertHall(concertHallForTimestamp(Date.now()).hall.id, false);
  } else {
    hallOverride = val as ConcertHallId;
    switchConcertHall(hallOverride, false);
  }
};

$<HTMLSelectElement>('sel-compute').onchange = async (e) => {
  computeMode = (e.target as HTMLSelectElement).value as AudioComputeMode;
  if (playing && ctx) {
    const pos = getTruePlaybackTimeSec();
    await ensureAudioEngine();
    await startOrTransition(currentScore, pos, 0.8, { announce: false });
  } else {
    const host = await probeLanAudioComputeHost();
    if (host.available) {
      lanHostUrl = host.hostUrl;
      lanHostLabel = `${host.hostName} (${host.cpuCores}c LAN)`;
    }
    setStatus(computeMode === 'lan-offload'
      ? (host.available ? `LAN Compute Ready: ${lanHostLabel}` : 'LAN Compute Host offline — will fallback to Local WASM')
      : `Audio mode: ${computeMode}`);
  }
};

$<HTMLSelectElement>('sel-venue').onchange = (e) => {
  const v = (e.target as HTMLSelectElement).value;
  venueOverride = v === 'auto' ? null : (v as AcousticVenueId);
  const effId = getEffectiveAcousticVenue();
  engine?.setVenue(effId);
  const eff = ACOUSTIC_VENUES[effId];
  $('venue-rt-label').textContent = `RT60 ${eff.rt60.toFixed(2)} s`;
  updateConservatoryCards(getTruePlaybackTimeSec(), engine?.telemetry.activeRigs ?? [], true);
  setStatus(`Acoustics: ${eff.name}`);
  setTimeout(() => { if ($('status-line').textContent?.startsWith('Acoustics:')) setStatus(''); }, 2200);
};

$<HTMLSelectElement>('sel-visual').onchange = (e) => {
  visualMode = (e.target as HTMLSelectElement).value as VisualMode;
  const { movement } = activeMovementAndSection(currentScore, getTruePlaybackTimeSec());
  showArtworkSlide(movement.index, artCycleIndex);
};

$<HTMLSelectElement>('sel-paint-style').onchange = (e) => {
  paintingStyleOverride = (e.target as HTMLSelectElement).value as 'auto' | PaintingStyleId;
  lastRenderedPaintingKey = '';
  const { movement } = activeMovementAndSection(currentScore, getTruePlaybackTimeSec());
  presentAtelierSlide(movement.index, artCycleIndex);
};

$('art-prev').onclick = () => {
  artCycleIndex = Math.max(0, artCycleIndex - 1);
  const { movement } = activeMovementAndSection(currentScore, getTruePlaybackTimeSec());
  showArtworkSlide(movement.index, artCycleIndex);
};
$('art-next').onclick = () => {
  artCycleIndex++;
  const { movement } = activeMovementAndSection(currentScore, getTruePlaybackTimeSec());
  showArtworkSlide(movement.index, artCycleIndex);
};

$('cons-prev').onclick = () => {
  consStepIndex--;
  lastConsCycleAt = Date.now();
  updateConservatoryCards(getTruePlaybackTimeSec(), engine?.telemetry.activeRigs ?? [], true);
};
$('cons-next').onclick = () => {
  consStepIndex++;
  lastConsCycleAt = Date.now();
  updateConservatoryCards(getTruePlaybackTimeSec(), engine?.telemetry.activeRigs ?? [], true);
};

$('btn-smart-lights').onclick = () => {
  const on = smartLightsBridge.toggle();
  setStatus(on ? 'Plajah Smart Home lighting sync enabled' : 'Smart lighting sync off');
  setTimeout(() => { if ($('status-line').textContent?.includes('lighting sync')) setStatus(''); }, 2500);
};

$('btn-lower-third').onclick = () => {
  showPieceLowerThird(getTruePlaybackTimeSec(), 10.5);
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

// ── On-Platform 3,292-Score Library Drawer (`public/scores/catalog.json`) ────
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

$<HTMLSelectElement>('sel-camera').onchange = (e) => {
  const shot = (e.target as HTMLSelectElement).value as ConcertShotId;
  stage3d?.setCameraMode(shot);
};
$('btn-stage-view').onclick = () => {
  stageViewMode = stageViewMode === 'concert-hall' ? 'gallery' : 'concert-hall';
  applyStageViewMode();
};
$('btn-host-voice').onclick = () => {
  broadcastHost.voiceEnabled = !broadcastHost.voiceEnabled;
  $('btn-host-voice').textContent = broadcastHost.voiceEnabled ? '🎙 Host: On' : '🎙 Host: Captions';
  if (!broadcastHost.voiceEnabled) broadcastHost.cancel();
};
$('btn-applause').onclick = () => {
  fireConcertApplause(4.6);
  const effVenue = getEffectiveAcousticVenue();
  broadcastHost.announce(composeWorkIntroAnnouncement(currentScore, effVenue, workAnnounceCount++, activeHallId), { force: true });
  showPieceLowerThird(getTruePlaybackTimeSec(), 10.5);
};

// Keyboard shortcuts
addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); void togglePlay(); }
  else if (e.key === 'n' || e.key === 'N') { void pickNextWorkAndOffset().then(({ score, offsetSec }) => startOrTransition(score, offsetSec, 2.0)); }
  else if (e.key === 'a' || e.key === 'A') {
    artCycleIndex++;
    const { movement } = activeMovementAndSection(currentScore, getTruePlaybackTimeSec());
    showArtworkSlide(movement.index, artCycleIndex);
  } else if (e.key === 'l' || e.key === 'L') {
    showPieceLowerThird(getTruePlaybackTimeSec(), 10.5);
  } else if (e.key === 'c' || e.key === 'C') {
    stageViewMode = stageViewMode === 'concert-hall' ? 'gallery' : 'concert-hall';
    applyStageViewMode();
  }
});

// ── Live Broadcast Control Loop (2.5 Hz UI + Hourly Venue Switch + 18 s Art + 12 s Conservatory) ─
setInterval(() => {
  const now = Date.now();
  const tSec = getTruePlaybackTimeSec();
  const tel = engine?.telemetry;
  const hall = CONCERT_HALLS[activeHallId];
  const venue = ACOUSTIC_VENUES[getEffectiveAcousticVenue()];
  $('venue-rt-label').textContent = `RT60 ${venue.rt60.toFixed(2)} s`;

  // 1. Hourly Automatic 12-Concert-Hall Rotation (6 Indoor ↔ 6 Outdoor)!
  if (!hallOverride) {
    const scheduled = concertHallForTimestamp(now);
    if (scheduled.hall.id !== activeHallId) {
      switchConcertHall(scheduled.hall.id, true);
    }
  }

  // 2. Telemetry Pill + Playbill + Periodic 55 s Television Lower-Third ID + Safety End Guard
  if (tel && playing) {
    const srKhz = (tel.sampleRate / 1000).toFixed(tel.sampleRate === 44100 ? 1 : 0);
    $('telemetry-pill').innerHTML =
      `<strong>${srKhz} kHz</strong> · ${tel.lastRtf.toFixed(2)}× · ${tel.bufferAheadSec.toFixed(0)}s ahead · <strong>${tel.underrunCount} gaps</strong> · ${escapeHtml(hall.shortName)}`;
    updatePlaybillAndSchedule(tSec);
    if (now - lastLowerThirdAt >= LOWER_THIRD_PERIOD_MS && !telaLowerThird.isShowing) {
      showPieceLowerThird(tSec, 9.5);
    }
    // Safety fallback if `onWorkEnded` didn't fire after the full score + 6 s reverb tail
    if (tSec >= currentScore.durationSec + 6.0 && workFinishedHandledId !== currentScore.id) {
      handleFullWorkCompleted(currentScore);
    }
  } else {
    $('telemetry-pill').innerHTML = `<strong>48 kHz</strong> · 0 gaps · <strong>${escapeHtml(hall.shortName)}</strong>`;
  }

  // 3. Smooth 12-Second Wall-Clock Chora Conservatory Education Cycling + Progress Bar (always live!)
  const consElapsed = now - lastConsCycleAt;
  const consPct = Math.max(0, Math.min(100, (consElapsed / CONS_CYCLE_MS) * 100));
  const fillEl = $('cons-progress-fill');
  if (fillEl) fillEl.style.width = `${consPct.toFixed(1)}%`;
  if (consElapsed >= CONS_CYCLE_MS) {
    consStepIndex++;
    lastConsCycleAt = now;
    updateConservatoryCards(tSec, tel?.activeRigs ?? currentScore.movements[0]?.rigs ?? [], true);
  }

  // 4. Smooth 18-Second Rear-Wall & Gallery Artwork Cycling (always live!)
  if (now - lastArtCycleAt >= ART_CYCLE_MS) {
    artCycleIndex++;
    const { movement } = activeMovementAndSection(currentScore, tSec);
    showArtworkSlide(movement.index, artCycleIndex);
  }
}, 400);

function animLoop() {
  requestAnimationFrame(animLoop);
  const tSec = getTruePlaybackTimeSec();
  const vis = engine?.liveVisualState ?? { chairLevels: {}, dynamicEnergy: 0.16, activeRigs: [] };
  drawAcousticStageRadar(vis.chairLevels, playing ? vis.dynamicEnergy : 0.14);

  if (stage3d) {
    const { movement } = activeMovementAndSection(currentScore, tSec);
    const liveNotes = playing ? sampleLiveNotesAt(currentScore.events, tSec) : undefined;
    stage3d.setTelemetry({
      timeSec: tSec,
      bpm: movement?.bpm ?? 96,
      chairLevels: vis.chairLevels,
      activeRigs: vis.activeRigs,
      workRigs: currentScore.movements.flatMap((m) => m.rigs),
      dynamicEnergy: playing ? vis.dynamicEnergy : 0.16,
      playing,
      applauding: applaudingNow,
      era: currentScore.era,
      liveNotes,
      score: currentScore,
    });
  }

  // Render Plajah's Tela-powered Television Broadcast Lower Third at 60 fps!
  telaLowerThird.renderFrame(performance.now());
  artPlacardEl.classList.toggle('tela-hidden', telaLowerThird.isShowing);
}

// Initial render on load + immediate museum wing fetch + opening Tela lower-third reveal!
updatePlaybillAndSchedule(0);
updateConservatoryCards(0, currentScore.movements[0]?.rigs ?? [], true);
void ensureMuseumWingForEra(currentScore.era, 0);
void previewOnAirWork();
setTimeout(() => showPieceLowerThird(0, 10.5), 900);
requestAnimationFrame(animLoop);
