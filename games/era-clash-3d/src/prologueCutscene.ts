// Cinematic Prologue Cutscene for Era Clash 3D (turns the entire Read into an animated,
// voiced, scored film that starts immediately while the 3D world and in-engine Opening
// load and compile cleanly in the background).
//
// Zero Three.js dependencies so this mounts inside the ~35 KB fast-boot entry chunk
// within milliseconds of launch.
import { FALLING_PETAL } from './tale';
import { INTRO_IDS, OPENING_IDS } from './narration';
import { alignWords, findActiveWord, groupWordCues, type Voice, type WordCue, type WordTiming } from './voice';
import type { MusicDirector } from './music';

export type PrologueFX = 'petals' | 'mist' | 'embers' | 'dusk';

export interface PrologueEnterRequest {
  continueSaved: boolean;
  skipOpening: boolean;
  /**
   * The first prologue beat the 3D Opening should film in the world (0…4). The stills only tell beats while the
   * world is still loading; once it's ready the next beat cuts to the engine. Absent = Sayo's six beats only.
   */
  introFrom?: number;
}

export interface PrologueOpts {
  chapterIndex: number;
  scholar: boolean;
  skipOpeningByDefault: boolean;
  savedDayLabel: string | null;
  actx: AudioContext;
  voice: Voice;
  music: MusicDirector;
  onEnter: (req: PrologueEnterRequest) => void;
}

interface ShotArt {
  img: string;
  from: string;
  to: string;
  filter: string;
}

interface PrologueBeat {
  voiceId: string | null;
  kicker: string;
  title: string;
  text: string;
  fx: PrologueFX;
  shots: [ShotArt, ShotArt];
  /** Kenne's Flow B-roll for this page (film/chronicle/), played in order across the paragraph over the stills */
  clips?: string[];
  /** for each clip after the first, the narrator's word it cuts in on (equal shares of the paragraph if not found) */
  cues?: string[];
}

const CLIP_BASE = '/games/era-clash/3d/assets/film/chronicle/';
/** every Chronicle clip is an 8 s Flow take */
const CLIP_LEN = 8;

const ART_BASE = '/games/era-clash/3d/loading/';
const ROMAN = ['I', 'II', 'III', 'IV'];

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function buildBeats(ch: number): PrologueBeat[] {
  const chapter = FALLING_PETAL.chapters[ch] ?? FALLING_PETAL.chapters[0];
  if (ch === 0) {
    const paragraphs = [...FALLING_PETAL.intro, ...chapter.story];
    const specs: { kicker: string; title: string; fx: PrologueFX; shots: [ShotArt, ShotArt]; clips: string[]; cues: string[] }[] = [
      {
        kicker: 'PROLOGUE I · SENGOKU AGE, c. 1570',
        title: 'The Peace of Otsu-no-ura',
        fx: 'petals',
        // the harbour from the air, the Lance firing, the crack through the ice, the seam over the bay
        clips: ['C01', 'C02', 'C03', 'C04'], cues: ['far', 'wound', 'spring'],
        shots: [
          { img: 'mountain', from: 'scale(1.04) translate3d(-1.2%, 0.8%, 0)', to: 'scale(1.13) translate3d(1.2%, -1.0%, 0)', filter: 'saturate(.96) contrast(1.06) brightness(.94)' },
          { img: 'petals', from: 'scale(1.10) translate3d(1.4%, -0.5%, 0)', to: 'scale(1.03) translate3d(-1.4%, 0.8%, 0)', filter: 'saturate(1.04) contrast(1.06) brightness(.92)' },
        ],
      },
      {
        kicker: 'PROLOGUE II · THE SEAM IN THE SEA',
        title: 'Warriors of Three Ages',
        fx: 'mist',
        // longships out of the fog; Haru kneeling to Takamine with the monk and the knight behind
        clips: ['C05', 'C06'], cues: ['sent'],
        shots: [
          { img: 'harbour', from: 'scale(1.03) translate3d(-1.0%, 0.4%, 0)', to: 'scale(1.12) translate3d(1.2%, -0.8%, 0)', filter: 'saturate(.88) contrast(1.08) brightness(.90)' },
          { img: 'duel', from: 'scale(1.05) translate3d(0.8%, 0.5%, 0)', to: 'scale(1.14) translate3d(-0.8%, -0.8%, 0)', filter: 'saturate(.95) contrast(1.1) brightness(.88)' },
        ],
      },
      {
        kicker: `CHAPTER I · ${chapter.place.toUpperCase()}`,
        title: chapter.title,
        fx: 'embers',
        // the longships beached in the surf; the fleet and the warehouses burning
        clips: ['C07', 'C08'], cues: ['fired'],
        shots: [
          { img: 'docks', from: 'scale(1.04) translate3d(-1.5%, 0.4%, 0)', to: 'scale(1.13) translate3d(1.3%, -0.8%, 0)', filter: 'saturate(.94) contrast(1.1) brightness(.88)' },
          { img: 'raid', from: 'scale(1.12) translate3d(1.0%, -0.4%, 0)', to: 'scale(1.04) translate3d(-1.2%, 0.7%, 0)', filter: 'saturate(1.02) contrast(1.12) brightness(.86)' },
        ],
      },
      {
        kicker: 'CHAPTER I · THE CASTLE SEAL',
        title: 'Before the Seam’s Captain Arrives',
        fx: 'dusk',
        // Kuroda's seal box, the chieftain in the burning street, the three running for the gate
        clips: ['C09', 'C10', 'C11'], cues: ['somewhere', 'haru'],
        shots: [
          { img: 'burning', from: 'scale(1.04) translate3d(-1.0%, 0.8%, 0)', to: 'scale(1.14) translate3d(1.0%, -1.0%, 0)', filter: 'saturate(1.05) contrast(1.12) brightness(.86)' },
          { img: 'rain', from: 'scale(1.08) translate3d(1.0%, -0.5%, 0)', to: 'scale(1.02) translate3d(-1.0%, 0.6%, 0)', filter: 'saturate(.85) contrast(1.1) brightness(.82)' },
        ],
      },
    ];
    return paragraphs.map((text, i) => ({
      voiceId: INTRO_IDS[i] ?? null,
      kicker: specs[i].kicker,
      title: specs[i].title,
      text,
      fx: specs[i].fx,
      shots: specs[i].shots,
      clips: specs[i].clips,
      cues: specs[i].cues,
    }));
  }

  const artPairs: [ShotArt, ShotArt][] = [
    [
      { img: 'petals', from: 'scale(1.04) translate3d(-1.2%, 0.4%, 0)', to: 'scale(1.13) translate3d(1.0%, -0.8%, 0)', filter: 'saturate(.95) contrast(1.08) brightness(.9)' },
      { img: 'duel', from: 'scale(1.10) translate3d(1.0%, -0.5%, 0)', to: 'scale(1.03) translate3d(-1.0%, 0.6%, 0)', filter: 'saturate(.98) contrast(1.1) brightness(.88)' },
    ],
    [
      { img: 'mountain', from: 'scale(1.04) translate3d(-1.0%, 0.6%, 0)', to: 'scale(1.13) translate3d(1.2%, -0.8%, 0)', filter: 'saturate(.9) contrast(1.1) brightness(.86)' },
      { img: 'rain', from: 'scale(1.10) translate3d(0.8%, -0.4%, 0)', to: 'scale(1.02) translate3d(-0.8%, 0.6%, 0)', filter: 'saturate(.86) contrast(1.1) brightness(.84)' },
    ],
  ];
  return chapter.story.map((text, i) => ({
    voiceId: null,
    kicker: `CHAPTER ${ROMAN[ch] ?? ch + 1} · ${chapter.place.toUpperCase()}`,
    title: chapter.title,
    text,
    fx: i === 0 ? 'petals' : 'dusk',
    shots: artPairs[i % artPairs.length],
  }));
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  vr: number;
  phase: number;
  alpha: number;
}

export class PrologueCutscene {
  private root: HTMLDivElement;
  private stageA: HTMLDivElement;
  private stageB: HTMLDivElement;
  /** two video layers over the stills: one plays while the other buffers the next clip */
  private vids: HTMLVideoElement[] = [];
  private vidFlip = 1;
  private clipIdx = -1;
  private clipAt: number[] | null = null;
  private clipAtWords: WordTiming[] | null = null;
  private fxCanvas: HTMLCanvasElement;
  private fxCtx: CanvasRenderingContext2D | null;
  private titleWrap: HTMLDivElement;
  private beatHead: HTMLDivElement;
  private beatKicker: HTMLDivElement;
  private beatTitle: HTMLDivElement;
  private captionWrap: HTMLDivElement;
  private captionWho: HTMLDivElement;
  private captionText: HTMLDivElement;
  private loadChip: HTMLDivElement;
  private loadFill: HTMLElement;
  private loadTxt: HTMLSpanElement;
  private timeline: HTMLDivElement;
  private timelineFills: HTMLElement[] = [];
  private skipBtn: HTMLButtonElement;
  private audioBtn: HTMLButtonElement;
  private scrollBtn: HTMLButtonElement;
  private fullBtn: HTMLButtonElement;
  private enterOverlay: HTMLDivElement;
  private enterMsg: HTMLDivElement;
  private enterFill: HTMLElement;

  private beats: PrologueBeat[];
  private state: 'title' | 'playing' | 'scroll' | 'entering' | 'hidden' = 'title';
  private bi = -1;
  private shotIdx = 0;
  private beatElapsed = 0;
  private beatWallStart = 0;
  private beatDur = 12;
  private voiceDone = false;
  private voiceStarted = false;
  private voiceWaiting = false;
  private activeWords: WordTiming[] = [];
  private activeCues: WordCue[] = [];
  private activeCueIdx = -1;
  private activeWordIdx = -2;
  private captionWordEls: HTMLSpanElement[] = [];
  private activeFlip = false;
  private fxMode: PrologueFX = 'petals';
  private particles: Particle[] = [];
  private rafId = 0;
  private lastTs = 0;
  private loadPct = 5;
  private loadLabel = 'Waking the graphics card';
  private worldReady = false;
  private openingReady = false;
  private scholarRead = false;
  private enterSent = false;
  private pendingEnter: PrologueEnterRequest | null = null;
  private gen = 0;
  private resizeHandler: () => void;
  private keyHandler: (e: KeyboardEvent) => void;
  private scrollEl: HTMLElement | null;

  constructor(private opts: PrologueOpts) {
    this.beats = buildBeats(opts.chapterIndex);
    this.scholarRead = !opts.scholar;
    this.scrollEl = document.getElementById('story');

    // Warm the loading art immediately (0.95 MB total WebPs, browser caches all 8)
    for (const b of this.beats) {
      for (const s of b.shots) {
        const im = new Image();
        im.decoding = 'async';
        im.src = `${ART_BASE}${s.img}.webp`;
      }
    }

    const chapter = FALLING_PETAL.chapters[opts.chapterIndex] ?? FALLING_PETAL.chapters[0];
    this.root = document.createElement('div');
    this.root.id = 'prologue';
    this.root.innerHTML = `
      <div class="pr-stage">
        <div class="pr-art" id="prArtA"></div>
        <div class="pr-art" id="prArtB"></div>
        <video class="pr-vid" muted playsinline preload="auto"></video>
        <video class="pr-vid" muted playsinline preload="auto"></video>
        <div class="pr-grade"></div>
        <canvas class="pr-fx" id="prFx"></canvas>
        <div class="pr-vig"></div>
      </div>

      <div class="pr-bar pr-bar-top">
        <div class="pr-brand cz">ERA CLASH · <span>${FALLING_PETAL.title.toUpperCase()}</span></div>
        <div class="pr-top-actions">
          <button type="button" class="pr-pill" id="prAudio" style="display:none">🔊 Enable Voice &amp; Score</button>
          <button type="button" class="pr-pill" id="prScroll">📜 Read Text</button>
          <button type="button" class="pr-pill" id="prFull">⛶ Full Screen</button>
        </div>
      </div>

      <div class="pr-title" id="prTitleWrap">
        <div class="pr-tk cz">ERA CLASH · TALES OF THE AGES · 3D CAMPAIGN</div>
        <h1 class="pr-th cz">${FALLING_PETAL.title}</h1>
        <div class="pr-ts">Chapter ${ROMAN[opts.chapterIndex] ?? opts.chapterIndex + 1} — ${chapter.title}</div>
        <div class="pr-tp cz">${chapter.place.toUpperCase()} · ${FALLING_PETAL.era.toUpperCase()}</div>
        <div class="pr-title-actions">
          <button type="button" class="btn primary pr-begin" id="prBegin"><span class="gp gp-A padonly">A</span>▶ Watch Prologue &amp; Begin</button>
          ${opts.savedDayLabel ? `<button type="button" class="btn" id="prCont" title="${opts.savedDayLabel}">Continue Saved Day</button>` : ''}
          <button type="button" class="btn" id="prReadMode">📜 Read Scroll</button>
        </div>
        <div class="pr-title-note">The tale plays as a voiced chronicle while Otsu-no-ura prepares in the background.</div>
      </div>

      <div class="pr-beat-head" id="prBeatHead">
        <div class="pr-bk cz" id="prBeatKicker"></div>
        <div class="pr-bt cz" id="prBeatTitle"></div>
      </div>

      <div class="pr-caption" id="prCaption">
        <div class="pr-who cz" id="prCaptionWho">THE CHRONICLE</div>
        <div class="pr-cap-text" id="prCaptionText"></div>
      </div>

      <div class="pr-entering" id="prEntering">
        <div class="pr-ent-k cz">ENTERING OTSU-NO-URA</div>
        <div class="pr-ent-bar"><i id="prEntFill"></i></div>
        <div class="pr-ent-m" id="prEntMsg">Preparing the opening film…</div>
      </div>

      <div class="pr-bar pr-bar-bot">
        <div class="pr-load" id="prLoadChip">
          <div class="pr-load-row"><i class="pr-dot"></i><span id="prLoadTxt">Preparing Otsu-no-ura · 5%</span></div>
          <div class="pr-load-bar"><i id="prLoadFill"></i></div>
        </div>
        <div class="pr-timeline" id="prTimeline" aria-label="Prologue chapters"></div>
        <div class="pr-bot-actions">
          <button type="button" class="pr-skip" id="prSkip">
            ${opts.skipOpeningByDefault ? 'To Battle →' : 'Skip to Opening ›'}
            <span class="pr-skip-k">Esc · Ⓑ</span>
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(this.root);

    this.stageA = this.root.querySelector('#prArtA')!;
    this.stageB = this.root.querySelector('#prArtB')!;
    this.vids = [...this.root.querySelectorAll<HTMLVideoElement>('.pr-vid')];
    // the first page's first clip loads with the page, so it is ready the moment the reading starts
    const c0 = this.beats[0]?.clips?.[0];
    if (c0) this.vids[0].src = `${CLIP_BASE}${c0}.mp4`;
    this.fxCanvas = this.root.querySelector('#prFx')!;
    this.fxCtx = this.fxCanvas.getContext('2d');
    this.titleWrap = this.root.querySelector('#prTitleWrap')!;
    this.beatHead = this.root.querySelector('#prBeatHead')!;
    this.beatKicker = this.root.querySelector('#prBeatKicker')!;
    this.beatTitle = this.root.querySelector('#prBeatTitle')!;
    this.captionWrap = this.root.querySelector('#prCaption')!;
    this.captionWho = this.root.querySelector('#prCaptionWho')!;
    this.captionText = this.root.querySelector('#prCaptionText')!;
    this.loadChip = this.root.querySelector('#prLoadChip')!;
    this.loadFill = this.root.querySelector('#prLoadFill')!;
    this.loadTxt = this.root.querySelector('#prLoadTxt')!;
    this.timeline = this.root.querySelector('#prTimeline')!;
    this.skipBtn = this.root.querySelector('#prSkip')!;
    this.audioBtn = this.root.querySelector('#prAudio')!;
    this.scrollBtn = this.root.querySelector('#prScroll')!;
    this.fullBtn = this.root.querySelector('#prFull')!;
    this.enterOverlay = this.root.querySelector('#prEntering')!;
    this.enterMsg = this.root.querySelector('#prEntMsg')!;
    this.enterFill = this.root.querySelector('#prEntFill')!;

    // Build beat timeline segments
    this.beats.forEach((b, idx) => {
      const seg = document.createElement('button');
      seg.type = 'button';
      seg.className = 'pr-seg';
      seg.title = b.title;
      seg.innerHTML = '<i></i>';
      seg.addEventListener('click', () => {
        if (this.state === 'entering' || this.state === 'hidden') return;
        void this.unlockAudio();
        this.startBeat(idx);
      });
      this.timeline.appendChild(seg);
      this.timelineFills.push(seg.querySelector('i')!);
    });

    // Populate the classic scrollable #story card as well (Scholar mode + Read Text toggle)
    this.populateScrollCard();

    // Wire actions
    this.root.querySelector('#prBegin')?.addEventListener('click', () => {
      void this.unlockAudio();
      this.beginCutscene();
    });
    this.root.querySelector('#prCont')?.addEventListener('click', () => {
      void this.unlockAudio();
      this.requestEnter({ continueSaved: true, skipOpening: true });
    });
    this.root.querySelector('#prReadMode')?.addEventListener('click', () => {
      this.openScrollView();
    });
    this.scrollBtn.addEventListener('click', () => {
      if (this.state === 'scroll') {
        void this.unlockAudio();
        this.beginCutscene(Math.max(0, this.bi));
      } else {
        this.openScrollView();
      }
    });
    this.audioBtn.addEventListener('click', () => {
      void this.unlockAudio(true);
    });
    // Clicking anywhere on the stage while audio is suspended unlocks voice + score cleanly
    this.root.querySelector('.pr-stage')?.addEventListener('click', () => {
      if (this.opts.actx.state !== 'running') void this.unlockAudio(true);
    });
    this.skipBtn.addEventListener('click', () => {
      if (this.skipBtn.disabled) return;
      void this.unlockAudio();
      this.requestEnter({ continueSaved: false, skipOpening: this.opts.skipOpeningByDefault });
    });

    // Wire classic #story card buttons so "Hear the tale" turns into the cutscene too!
    const stListen = document.getElementById('stListen');
    const stSkip = document.getElementById('stSkip');
    const stGo = document.getElementById('stGo') as HTMLButtonElement | null;
    const stCont = document.getElementById('stCont') as HTMLButtonElement | null;
    if (stListen) {
      stListen.textContent = '▶ Watch Cutscene';
      stListen.addEventListener('click', () => {
        void this.unlockAudio();
        this.beginCutscene(Math.max(0, this.bi));
      });
    }
    if (stSkip) stSkip.style.display = 'none';
    if (stGo) {
      if (!opts.skipOpeningByDefault) stGo.textContent = '▶ Watch Opening Cutscene ›';
      stGo.addEventListener('click', () => {
        if (stGo.disabled) return;
        void this.unlockAudio();
        this.requestEnter({ continueSaved: false, skipOpening: this.opts.skipOpeningByDefault });
      });
    }
    if (stCont && opts.savedDayLabel) {
      stCont.style.display = '';
      stCont.title = opts.savedDayLabel;
      stCont.addEventListener('click', () => {
        void this.unlockAudio();
        this.requestEnter({ continueSaved: true, skipOpening: true });
      });
    }

    this.resizeHandler = () => this.resizeCanvas();
    addEventListener('resize', this.resizeHandler, { passive: true });
    this.keyHandler = (e) => this.onKeyDown(e);
    addEventListener('keydown', this.keyHandler, true);

    this.resizeCanvas();
    this.seedParticles('petals');
    this.showArt(this.beats[0].shots[0], true);
    this.syncButtons();
    this.startLoop();

    // Hide the static pre-boot loading overlay immediately once PrologueCutscene is mounted
    document.getElementById('loading')?.classList.add('done');

    // Preload all intro voice clips immediately in background so beat transitions are instant
    this.opts.voice.preload(INTRO_IDS);

    // Attempt immediate autoplay: if browser permits audio (e.g. launched via Play click),
    // jump straight into Beat 1 of the animated Read Cutscene; otherwise show the instant
    // animated Title Curtain so 1 click unlocks Lady Sayo's voice & Chora narration score.
    void this.tryAutoStart();
  }

  get active(): boolean {
    return this.state !== 'hidden';
  }

  get fullScreenButton(): HTMLButtonElement {
    return this.fullBtn;
  }

  private populateScrollCard() {
    const chapter = FALLING_PETAL.chapters[this.opts.chapterIndex] ?? FALLING_PETAL.chapters[0];
    const set = (id: string, txt: string) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    set('stKicker', `HARU · ${FALLING_PETAL.title.toUpperCase()}`);
    set('stTitle', `Chapter ${ROMAN[this.opts.chapterIndex] ?? this.opts.chapterIndex + 1} — ${chapter.title}`);
    set('stPlace', `${chapter.place.toUpperCase()} · ${FALLING_PETAL.era}`);
    const body = document.getElementById('stBody');
    const go = document.getElementById('stGo') as HTMLButtonElement | null;
    const chk = document.getElementById('stCheck');
    if (body) {
      body.innerHTML = this.beats.map((b) => `<p>${b.text}</p>`).join('');
      const checkScroll = () => {
        if (!this.opts.scholar || this.scholarRead) {
          if (go) go.disabled = false;
          return;
        }
        if (body.scrollTop + body.clientHeight >= body.scrollHeight - 20) {
          this.scholarRead = true;
          if (go) go.disabled = false;
          if (chk) chk.textContent = 'Read and remembered. The field awaits.';
          this.syncButtons();
        }
      };
      body.onscroll = checkScroll;
      if (this.opts.scholar && !this.scholarRead) {
        if (go) go.disabled = true;
        if (chk) chk.textContent = 'Watch the prologue to its end, or scroll the text — the battle unlocks once the tale is heard.';
      } else if (chk) {
        chk.textContent = '';
      }
    }
  }

  /** Chapter I launches on the title curtain while the world loads, so the whole prologue can be filmed in-engine. */
  private waitingForWorld = false;
  private worldWaitTimer = 0;
  /** The 3D engine failed to boot: the stills are all there is, so tell the tale over them now. */
  markEngineFailed() {
    this.engineFailed = true;
    if (this.waitingForWorld && this.state === 'title') { this.waitingForWorld = false; clearTimeout(this.worldWaitTimer); this.beginCutscene(0); }
  }
  private engineFailed = false;

  private async tryAutoStart() {
    if (this.opts.scholar) {
      // Scholar starts on the title screen so the user can choose Watch Cutscene or Read Scroll
      this.setState('title');
      return;
    }
    try {
      const resumed = await Promise.race([
        this.opts.actx.resume().then(() => this.opts.actx.state === 'running'),
        new Promise<boolean>((r) => setTimeout(() => r(this.opts.actx.state === 'running'), 180)),
      ]);
      if (this.state !== 'title') return; // user already acted
      if (PrologueCutscene.filmOptIn && this.opts.chapterIndex === 0 && !this.opts.skipOpeningByDefault && !this.engineFailed) {
        // Hold on the title curtain (load bar, drifting art, score) until the world is ready, then film the prologue
        // in it. After 75 s, or if the engine fails, the stills tell it instead and hand over at the next beat.
        this.waitingForWorld = true;
        this.setState('title');
        const note = this.root.querySelector('.pr-title-note');
        if (note) note.textContent = 'The prologue is filmed in Otsu-no-ura itself. It begins the moment the city is ready.';
        if (resumed) void this.opts.music.go('narration', 1.8); else this.audioBtn.style.display = '';
        this.worldWaitTimer = window.setTimeout(() => {
          if (this.waitingForWorld && this.state === 'title') { this.waitingForWorld = false; this.beginCutscene(0); }
        }, 75000);
        if (this.openingReady) { this.waitingForWorld = false; clearTimeout(this.worldWaitTimer); this.beginCutscene(0); }
        return;
      }
      if (resumed) {
        this.beginCutscene(0);
      } else {
        // Browser suspended audio until an in-frame click: start the animated visual film
        // immediately AND offer a clear 1-tap audio unlock pill so nothing ever sits stagnant!
        this.beginCutscene(0);
        this.audioBtn.style.display = '';
      }
    } catch {
      if (this.state === 'title') {
        this.beginCutscene(0);
        this.audioBtn.style.display = '';
      }
    }
  }

  private async unlockAudio(replayCurrentVoice = true) {
    try {
      if (this.opts.actx.state === 'suspended') await this.opts.actx.resume();
    } catch { /* ignore */ }
    if (this.opts.actx.state === 'running') {
      this.audioBtn.style.display = 'none';
      if (this.state === 'playing') {
        if (this.opts.music.state !== 'narration') void this.opts.music.go('narration', 1.6);
        if (replayCurrentVoice && this.bi >= 0 && !this.voiceStarted && !this.voiceWaiting) {
          // Re-anchor this beat cleanly to word 0 so voice and karaoke highlight lock together with zero offset
          this.beatElapsed = 0;
          this.beatWallStart = performance.now();
          this.shotIdx = 0;
          this.activeCueIdx = -1;
          this.activeWordIdx = -2;
          this.renderCue(0, false);
          this.speakCurrentBeat(this.gen);
        }
      }
    }
  }

  private setState(next: PrologueCutscene['state']) {
    this.state = next;
    this.root.dataset.state = next;
    this.titleWrap.style.display = next === 'title' ? '' : 'none';
    this.beatHead.style.display = next === 'playing' ? '' : 'none';
    this.captionWrap.style.display = next === 'playing' ? '' : 'none';
    this.timeline.style.display = next === 'playing' ? '' : 'none';
    this.enterOverlay.style.display = next === 'entering' ? '' : 'none';
    this.scrollBtn.style.display = next === 'entering' || next === 'hidden' ? 'none' : '';
    this.scrollBtn.textContent = next === 'scroll' ? '▶ Watch Cutscene' : '📜 Read Text';
    this.skipBtn.style.display = next === 'playing' || next === 'title' ? '' : 'none';
    if (this.scrollEl) this.scrollEl.classList.toggle('on', next === 'scroll');
    this.syncButtons();
  }

  private syncButtons() {
    const locked = this.opts.scholar && !this.scholarRead;
    this.skipBtn.disabled = locked;
    const readySuffix = this.worldReady && (this.openingReady || this.opts.skipOpeningByDefault);
    const label = this.opts.skipOpeningByDefault
      ? (readySuffix ? 'To Battle →' : 'Skip to Battle ›')
      : (readySuffix ? 'Begin Opening Film ›' : 'Skip to Opening ›');
    this.skipBtn.innerHTML = `${label}<span class="pr-skip-k">Esc · Ⓑ</span>`;
    const stGo = document.getElementById('stGo') as HTMLButtonElement | null;
    if (stGo) stGo.disabled = locked;
  }

  /** Begin or resume the animated Read Prologue Cutscene. */
  beginCutscene(fromBeat = 0) {
    if (this.state === 'entering' || this.state === 'hidden') return;
    this.setState('playing');
    if (this.opts.actx.state === 'running') {
      this.audioBtn.style.display = 'none';
      void this.opts.music.go('narration', 1.8);
    } else {
      this.audioBtn.style.display = '';
    }
    this.startBeat(fromBeat);
  }

  /** Switch to the classic scrollable parchment text view over the live painted backdrop. */
  openScrollView() {
    if (this.state === 'entering' || this.state === 'hidden') return;
    this.gen++;
    this.opts.voice.hush();
    this.setState('scroll');
  }

  /** Update the discreet live background loading indicator inside the Prologue letterbox. */
  setLoadProgress(pct: number, msg?: string) {
    this.loadPct = Math.max(this.loadPct, Math.min(100, Math.round(pct)));
    if (msg) this.loadLabel = msg;
    this.renderLoadUI();
  }

  markWorldReady() {
    this.worldReady = true;
    if (this.opts.skipOpeningByDefault) this.openingReady = true;
    this.renderLoadUI();
    this.syncButtons();
  }

  markOpeningReady() {
    this.worldReady = true;
    this.openingReady = true;
    this.loadPct = 100;
    this.loadLabel = 'Otsu-no-ura Ready';
    this.renderLoadUI();
    this.syncButtons();
    if (this.waitingForWorld && this.state === 'title') { this.waitingForWorld = false; clearTimeout(this.worldWaitTimer); this.beginCutscene(0); }
  }

  private renderLoadUI() {
    const allReady = this.worldReady && (this.openingReady || this.opts.skipOpeningByDefault);
    this.loadChip.classList.toggle('ready', allReady);
    this.loadFill.style.width = `${allReady ? 100 : this.loadPct}%`;
    this.loadTxt.textContent = allReady
      ? 'Otsu-no-ura Ready'
      : `Preparing Otsu-no-ura · ${this.loadPct}% — ${this.loadLabel}`;
    this.enterFill.style.width = `${allReady ? 100 : this.loadPct}%`;
    this.enterMsg.textContent = allReady
      ? 'Entering Otsu-no-ura…'
      : `${this.loadLabel} · ${this.loadPct}%`;
  }

  /** Request hand-off from the Read Prologue into the 3D Opening (or direct play on Continue/?opening=0). */
  requestEnter(req: PrologueEnterRequest) {
    if (this.state === 'hidden' || this.enterSent) return;
    this.gen++;
    this.opts.voice.hush();
    this.enterSent = true;
    this.pendingEnter = req;
    this.stopClips();
    const allReady = this.worldReady && (this.openingReady || req.skipOpening);
    this.setState('entering');
    if (allReady) {
      // Seamless film cut straight into Sayo's 3D Opening — never flash a loading box when already ready!
      this.enterOverlay.style.display = 'none';
    } else {
      this.showArt({ img: 'rain', from: 'scale(1.06) translate3d(0,0,0)', to: 'scale(1.12) translate3d(0,-0.8%,0)', filter: 'saturate(.82) contrast(1.08) brightness(.72)' }, false);
      this.fxMode = 'dusk';
    }
    this.renderLoadUI();
    this.opts.onEnter(req);
  }

  /** Called by campaign.ts ONLY once the 3D Opening's first frame (or playable camera) is live! */
  reveal() {
    if (this.state === 'hidden') return;
    this.gen++;
    this.state = 'hidden';
    if (this.scrollEl) this.scrollEl.classList.remove('on');
    this.root.classList.add('out');
    removeEventListener('resize', this.resizeHandler);
    removeEventListener('keydown', this.keyHandler, true);
    window.setTimeout(() => {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
      this.root.style.display = 'none';
      for (const v of this.vids) { v.pause(); v.removeAttribute('src'); v.load(); }
    }, 560);
  }

  get enterRequested(): PrologueEnterRequest | null {
    return this.pendingEnter;
  }

  private renderCue(cueIdx: number, animateSwap: boolean) {
    const cue = this.activeCues[cueIdx];
    if (!cue) {
      this.captionText.textContent = '';
      this.captionWordEls = [];
      this.activeCueIdx = cueIdx;
      return;
    }
    this.activeCueIdx = cueIdx;
    this.activeWordIdx = -2;
    if (animateSwap) this.captionText.classList.add('swap');
    this.captionText.innerHTML = cue.words
      .map((w, i) => `<span class="pr-w" data-i="${cue.startIdx + i}">${escapeHtml(w.text)}</span>`)
      .join(' ');
    this.captionWordEls = Array.from(this.captionText.querySelectorAll<HTMLSpanElement>('.pr-w'));
    if (animateSwap) requestAnimationFrame(() => this.captionText.classList.remove('swap'));
  }

  private applyWordHighlight(activeWord: number) {
    if (!this.activeCues.length) return;
    let targetCue = 0;
    if (activeWord >= 0) {
      for (let ci = 0; ci < this.activeCues.length; ci++) {
        if (activeWord >= this.activeCues[ci].startIdx && activeWord <= this.activeCues[ci].endIdx) {
          targetCue = ci;
          break;
        }
      }
    }
    if (targetCue !== this.activeCueIdx) {
      this.renderCue(targetCue, this.activeCueIdx >= 0);
    }
    if (activeWord === this.activeWordIdx) return;
    this.activeWordIdx = activeWord;
    const cue = this.activeCues[this.activeCueIdx];
    if (!cue) return;
    const localNow = activeWord - cue.startIdx;
    for (let i = 0; i < this.captionWordEls.length; i++) {
      const el = this.captionWordEls[i];
      el.classList.toggle('past', activeWord >= 0 && i < localNow);
      el.classList.toggle('now', activeWord >= 0 && i === localNow);
    }
  }

  /**
   * Kenne's design: the animated reading plays while the world loads, so the load hides behind the story, and its
   * last beat hands straight into Lady Sayo's opening. ?film opts in to filming the prologue in-engine instead
   * (opening.ts intro beats), holding on the title until the world is ready.
   */
  private static readonly filmOptIn = new URLSearchParams(location.search).has('film');
  private get filmInEngine(): boolean {
    return PrologueCutscene.filmOptIn && this.opts.chapterIndex === 0 && !this.opts.skipOpeningByDefault
      && this.worldReady && this.openingReady;
  }

  private startBeat(idx: number) {
    if (idx < this.beats.length && this.filmInEngine) {
      this.requestEnter({ continueSaved: false, skipOpening: false, introFrom: idx });
      return;
    }
    if (idx >= this.beats.length) {
      this.scholarRead = true;
      this.syncButtons();
      this.requestEnter({ continueSaved: false, skipOpening: this.opts.skipOpeningByDefault });
      return;
    }
    const g = ++this.gen;
    this.bi = idx;
    this.shotIdx = 0;
    this.clipIdx = -1;
    this.beatElapsed = 0;
    this.beatWallStart = performance.now();
    this.voiceDone = false;
    this.voiceStarted = false;
    const b = this.beats[idx];
    this.voiceWaiting = Boolean(b.voiceId && this.opts.actx.state === 'running');

    // Preload Sayo's 3D Opening voice clips during the final Read beat so the cut into "My name is Sayo." is instant
    if (idx === this.beats.length - 1 && !this.opts.skipOpeningByDefault) {
      this.opts.voice.preload(OPENING_IDS);
    }

    // Update timeline fills
    this.timelineFills.forEach((el, i) => {
      el.style.width = i < idx ? '100%' : '0%';
    });

    // Update beat super-title with subtle fade-in
    this.beatHead.classList.remove('show');
    this.beatKicker.textContent = b.kicker;
    this.beatTitle.textContent = b.title;
    requestAnimationFrame(() => { if (this.gen === g) this.beatHead.classList.add('show'); });

    // Set artwork Shot 0 + particle atmosphere
    this.fxMode = b.fx;
    this.seedParticles(b.fx);
    this.showArt(b.shots[0], false);

    // Build immediate synchronous word timings; refined with exact MP3 acoustic alignment once decoded
    this.activeWords = alignWords(b.text, null);
    this.activeCues = groupWordCues(this.activeWords, 145);
    this.beatDur = this.activeWords.length ? Math.max(4, this.activeWords[this.activeWords.length - 1].end + 0.35) : 10;
    // Keep narrator unnamed ("THE CHRONICLE") during the prologue so Sayo's 3D reveal ("My name is Sayo.") hits cleanly
    this.captionWho.textContent = 'THE CHRONICLE';
    this.activeCueIdx = -1;
    this.activeWordIdx = -2;
    this.renderCue(0, false);
    this.captionWrap.classList.add('show');

    // Sync to recorded narrator voice clip
    this.speakCurrentBeat(g);
  }

  private speakCurrentBeat(g: number) {
    const b = this.beats[this.bi];
    if (!b) return;
    this.opts.voice.hush();
    if (!b.voiceId) {
      this.voiceWaiting = false;
      this.voiceDone = false;
      return;
    }
    this.voiceWaiting = this.opts.actx.state === 'running';
    void this.opts.voice.getTimings(b.voiceId).then((timed) => {
      if (this.gen !== g) return;
      this.activeWords = timed.words;
      this.activeCues = groupWordCues(timed.words, 145);
      this.beatDur = Math.max(2, timed.duration);
      this.activeCueIdx = -1;
      this.activeWordIdx = -2;
      this.renderCue(0, false);

      if (this.opts.actx.state !== 'running') {
        // Still waiting for user audio unlock — play visuals and word karaoke smoothly on real wall clock
        this.voiceWaiting = false;
        this.beatWallStart = performance.now();
        this.audioBtn.style.display = '';
        return;
      }
      this.voiceWaiting = false;
      this.voiceStarted = true;
      this.beatElapsed = 0;
      this.beatWallStart = performance.now();
      void this.opts.voice.say(b.voiceId!, { prio: 2, gapMs: 0 }).then(() => {
        if (this.gen === g) this.voiceDone = true;
      });
    });
  }

  /** when each of the page's clips starts, in seconds into the paragraph: at its cue word's time in the narration */
  private clipStarts(b: PrologueBeat): number[] {
    if (this.clipAt && this.clipAtWords === this.activeWords) return this.clipAt;
    const n = b.clips!.length, words = this.activeWords;
    const norm = (w: string) => w.toLowerCase().replace(/[^a-zÀ-ɏ]/g, '');
    const at = [0];
    let from = 0;
    for (let i = 1; i < n; i++) {
      const cue = b.cues?.[i - 1];
      const wi = cue ? words.findIndex((w, j) => j >= from && norm(w.text) === cue) : -1;
      if (wi >= 0) { at.push(words[wi].start); from = wi + 1; } else at.push((this.beatDur * i) / n);
    }
    this.clipAt = at; this.clipAtWords = words;
    return at;
  }

  private playClip(clips: string[], k: number, slot: number) {
    const g = this.gen;
    const v = this.vids[this.vidFlip ^= 1], o = this.vids[this.vidFlip ^ 1];
    const url = `${CLIP_BASE}${clips[k]}.mp4`;
    if (!v.src.endsWith(url)) v.src = url;
    else v.currentTime = 0;
    // a slot longer than the clip slows it to fill (no slower than half speed); a shorter one cuts it early
    v.playbackRate = Math.max(0.5, Math.min(1, CLIP_LEN / Math.max(1, slot)));
    // shown only once it really plays, so a slow clip never cuts to black: the still stays until then
    void v.play().then(() => {
      if (this.gen !== g || this.state === 'hidden' || this.state === 'entering') return;
      v.style.opacity = '1'; o.style.opacity = '0';
      // the layer going out buffers the next clip (this page's, or the next page's first)
      window.setTimeout(() => {
        if (v.style.opacity !== '1') return;
        o.pause();
        const nb = k + 1 < clips.length ? clips[k + 1] : this.beats[this.bi + 1]?.clips?.[0];
        if (nb) { o.src = `${CLIP_BASE}${nb}.mp4`; o.load(); }
      }, 1000);
    }).catch(() => {});
  }

  /** fade the clips out (entering the game, or leaving the reading) */
  private stopClips() {
    this.clipIdx = -1;
    for (const v of this.vids) v.style.opacity = '0';
    window.setTimeout(() => { for (const v of this.vids) if (v.style.opacity === '0') v.pause(); }, 1000);
  }

  private showArt(shot: ShotArt, instant: boolean) {
    this.activeFlip = !this.activeFlip;
    const incoming = this.activeFlip ? this.stageA : this.stageB;
    const outgoing = this.activeFlip ? this.stageB : this.stageA;
    incoming.style.transition = 'none';
    incoming.style.backgroundImage = `url('${ART_BASE}${shot.img}.webp')`;
    incoming.style.filter = shot.filter;
    incoming.style.transform = shot.from;
    incoming.style.opacity = instant ? '1' : '0';
    // Force reflow so Ken Burns transition begins cleanly
    void incoming.offsetWidth;
    const dur = Math.max(6, this.beatDur * 0.62);
    incoming.style.transition = `opacity 1.35s ease, transform ${dur.toFixed(1)}s cubic-bezier(.25,.1,.25,1)`;
    incoming.style.opacity = '1';
    incoming.style.transform = shot.to;
    outgoing.style.transition = 'opacity 1.35s ease';
    outgoing.style.opacity = '0';
  }

  private onKeyDown(e: KeyboardEvent) {
    if (this.state === 'hidden' || this.state === 'entering' || e.repeat) return;
    if (this.state === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        void this.unlockAudio();
        this.beginCutscene(0);
      }
      return;
    }
    if (this.state === 'scroll') {
      if (e.code === 'Escape') {
        e.preventDefault();
        this.beginCutscene(Math.max(0, this.bi));
      }
      return;
    }
    // Playing cutscene controls
    if (e.code === 'Escape') {
      if (!this.skipBtn.disabled) {
        e.preventDefault();
        e.stopImmediatePropagation();
        void this.unlockAudio();
        this.requestEnter({ continueSaved: false, skipOpening: this.opts.skipOpeningByDefault });
      }
    } else if (e.code === 'ArrowRight') {
      e.preventDefault();
      void this.unlockAudio();
      if (this.bi < this.beats.length - 1) this.startBeat(this.bi + 1);
      else if (!this.skipBtn.disabled) this.startBeat(this.beats.length);
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      void this.unlockAudio();
      if (this.bi > 0) this.startBeat(this.bi - 1);
    } else if (e.code === 'Space' || e.code === 'Enter') {
      // First press unlocks suspended audio without skipping; subsequent press advances beat
      if (this.opts.actx.state !== 'running') {
        e.preventDefault();
        void this.unlockAudio(true);
      }
    }
  }

  private resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.fxCanvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    this.fxCanvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
  }

  private seedParticles(mode: PrologueFX) {
    const count = mode === 'mist' ? 28 : mode === 'embers' ? 54 : 44;
    const W = this.fxCanvas.width || 1280;
    const H = this.fxCanvas.height || 720;
    this.particles = Array.from({ length: count }, () => this.makeParticle(mode, W, H, true));
  }

  private makeParticle(mode: PrologueFX, W: number, H: number, randomY: boolean): Particle {
    if (mode === 'embers' || mode === 'dusk') {
      return {
        x: Math.random() * W,
        y: randomY ? Math.random() * H : H + 12,
        vx: (Math.random() - 0.35) * 38,
        vy: -(28 + Math.random() * 64),
        size: 1.8 + Math.random() * 3.4,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 2.5,
        phase: Math.random() * Math.PI * 2,
        alpha: (mode === 'dusk' ? 0.35 : 0.65) + Math.random() * 0.35,
      };
    }
    if (mode === 'mist') {
      return {
        x: Math.random() * W,
        y: H * (0.45 + Math.random() * 0.45),
        vx: 14 + Math.random() * 24,
        vy: (Math.random() - 0.5) * 4,
        size: 120 + Math.random() * 200,
        rot: 0,
        vr: 0,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.04 + Math.random() * 0.06,
      };
    }
    // petals
    return {
      x: Math.random() * W,
      y: randomY ? Math.random() * H : -16,
      vx: -(18 + Math.random() * 34),
      vy: 22 + Math.random() * 34,
      size: 5 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 2.4,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.5 + Math.random() * 0.4,
    };
  }

  private startLoop() {
    this.lastTs = performance.now();
    const step = (now: number) => {
      if (this.state === 'hidden') return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
      this.lastTs = now;
      this.tick(dt, now * 0.001);
      this.drawFX(dt, now * 0.001);
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  private tick(_dt: number, _t: number) {
    if (this.state !== 'playing' || this.bi < 0) return;
    const b = this.beats[this.bi];
    if (!b) return;

    // Hold at 0.0 s during the brief MP3 decode so highlights never run ahead of Sayo's voice
    if (this.voiceWaiting) return;

    // Lock directly to AudioContext.currentTime when voiced (zero drift even across GPU shader stalls),
    // and real wall-clock time when muted (never clamped dt!).
    const pb = this.voiceStarted ? this.opts.voice.playbackState() : null;
    let elapsed: number;
    let activeWord: number;
    if (pb && pb.id === b.voiceId) {
      elapsed = pb.elapsed;
      this.beatDur = Math.max(1.5, pb.duration);
      activeWord = pb.activeWord;
    } else if (this.voiceStarted && this.voiceDone) {
      elapsed = this.beatDur;
      activeWord = Math.max(0, this.activeWords.length - 1);
    } else {
      elapsed = Math.max(0, (performance.now() - this.beatWallStart) / 1000);
      activeWord = findActiveWord(this.activeWords, elapsed);
    }

    this.beatElapsed = elapsed;
    const frac = Math.min(1, elapsed / Math.max(1.5, this.beatDur));

    // Update timeline progress bar
    const fill = this.timelineFills[this.bi];
    if (fill) fill.style.width = `${(frac * 100).toFixed(1)}%`;

    // the page's Flow clips, each given an equal share of the paragraph (slowed to fill it when the share is long)
    const clips = b.clips;
    if (clips?.length) {
      const at = this.clipStarts(b);
      let k = 0;
      while (k + 1 < at.length && elapsed >= at[k + 1]) k++;
      if (k !== this.clipIdx) { this.clipIdx = k; this.playClip(clips, k, (at[k + 1] ?? this.beatDur) - at[k]); }
    }
    // Mid-beat painting crossfade (2 shots per beat), under the clips: what shows if a clip can't play
    if (this.shotIdx === 0 && frac >= 0.48) {
      this.shotIdx = 1;
      this.showArt(b.shots[1], false);
    }

    // Word-by-word karaoke highlight locked to exact audio clock
    this.applyWordHighlight(activeWord);

    // Advance immediately the instant the narrator finishes this paragraph (no lag, no stale frac gate!)
    const finishedByVoice = this.voiceStarted && this.voiceDone;
    const finishedBySilentTimer = !this.voiceStarted && elapsed >= this.beatDur + 0.15;
    const voiceSafety = this.voiceStarted && !pb && elapsed >= this.beatDur + 1.5;
    if (finishedByVoice || finishedBySilentTimer || voiceSafety) {
      this.startBeat(this.bi + 1);
    }
  }

  private drawFX(dt: number, t: number) {
    const ctx = this.fxCtx;
    if (!ctx) return;
    const W = this.fxCanvas.width, H = this.fxCanvas.height;
    ctx.clearRect(0, 0, W, H);
    const mode = this.fxMode;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.x += (p.vx + Math.sin(t * 1.1 + p.phase) * (mode === 'mist' ? 6 : 16)) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;

      if (mode === 'embers' || mode === 'dusk') {
        if (p.y < -16 || p.x < -20 || p.x > W + 20) this.particles[i] = this.makeParticle(mode, W, H, false);
        const flicker = 0.65 + 0.35 * Math.sin(t * 7 + p.phase);
        ctx.save();
        ctx.globalAlpha = p.alpha * flicker;
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.2);
        if (mode === 'dusk' && i % 3 === 0) {
          grad.addColorStop(0, 'rgba(220,210,198,0.75)');
          grad.addColorStop(1, 'rgba(220,210,198,0)');
        } else {
          grad.addColorStop(0, 'rgba(255,224,148,1)');
          grad.addColorStop(0.45, 'rgba(244,118,42,0.85)');
          grad.addColorStop(1, 'rgba(180,40,12,0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (mode === 'mist') {
        if (p.x - p.size > W) p.x = -p.size;
        ctx.save();
        ctx.globalAlpha = p.alpha;
        const grad = ctx.createRadialGradient(p.x, p.y, p.size * 0.1, p.x, p.y, p.size);
        grad.addColorStop(0, 'rgba(218,226,238,0.55)');
        grad.addColorStop(1, 'rgba(218,226,238,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.size * 1.4, p.size * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        if (p.y > H + 18 || p.x < -24) this.particles[i] = this.makeParticle(mode, W, H, false);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.scale(Math.cos(t * 2.2 + p.phase) * 0.65 + 0.35, 1);
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = i % 4 === 0 ? '#ffe0ea' : '#f4b5c8';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.56, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
}
