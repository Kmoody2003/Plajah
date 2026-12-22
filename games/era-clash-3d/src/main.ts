// Era Clash 3D fast-boot entry (~35 KB raw / ~12 KB gzip, zero Three.js imports).
// Mounts the animated, Lady-Sayo-voiced Read Prologue Cutscene immediately (< 0.3 s),
// while the heavy Three.js WebGPU campaign engine (`./campaign`) and `@dgreenheck/ez-tree`
// stream, build, bake, and compile cleanly in the background — then dissolves straight
// into the 3D Opening Cutscene with zero dead pause or frozen spawn characters.
import { loadDay, type Sky } from './core/climate';
import { MusicDirector } from './music';
import { Voice } from './voice';
import { mountMenuNav } from './menuNav';
import { PrologueCutscene, type PrologueEnterRequest } from './prologueCutscene';
import { bindFullscreenButton, installInputModeDetector } from '../../../playkit/platform/mobileStandard';
import type { CampaignHandle } from './campaign';
import { compareWanted, filmWanted, startEarlyCompare, startEarlyFilm } from './flowFilm';

const params = new URLSearchParams(location.search);
installInputModeDetector();
const CH = Math.max(0, Math.min(3, Number(params.get('chapter') ?? 0)));
const scholar = params.get('mode') === 'scholar';
const skipOpeningByDefault = CH !== 0 || params.get('opening') === '0';

// Shared WebAudio graph: starts for the Prologue Cutscene and continues seamlessly into the 3D Opening & gameplay.
const actx = new AudioContext();
const master = actx.createGain();
master.gain.value = 0.9;
master.connect(actx.destination);
const sfxBus = actx.createGain();
sfxBus.connect(master);

const music = new MusicDirector(actx, master);
const voice = new Voice(actx, master);
voice.onSpeaking = (on) => music.duck(on);

const DAY_NAMES: Record<Sky, string> = {
  clear: 'Clear',
  cloudy: 'Overcast',
  lightRain: 'Light rain',
  heavyRain: 'Heavy rain',
  snow: 'Snow',
};
const hourName = (h: number) =>
  h < 5 ? 'Night' : h < 7.5 ? 'Dawn' : h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 17 ? 'Afternoon' : h < 19.5 ? 'Evening' : h < 21.5 ? 'Dusk' : 'Night';

const saved = loadDay();
const savedDayLabel = saved ? `${saved.season} · ${hourName(saved.hour)} · ${DAY_NAMES[saved.sky]}` : null;

let campaignHandle: CampaignHandle | null = null;
let queuedEnter: PrologueEnterRequest | null = null;

const prologue = new PrologueCutscene({
  chapterIndex: CH,
  scholar,
  skipOpeningByDefault,
  savedDayLabel,
  actx,
  voice,
  music,
  onEnter: (req) => {
    if (campaignHandle) {
      campaignHandle.enter(req);
    } else {
      // the opening's Flow side-by-side needs no GPU: start it now rather than behind the 20-30 s campaign boot
      const opens = CH === 0 && !req.continueSaved && !req.skipOpening && params.get('opening') !== '0';
      if (opens && compareWanted(params)) {
        music.stop();
        startEarlyCompare(params);
        prologue.reveal();
      } else if (opens && filmWanted(params)) {
        // the Flow film needs no GPU either: it starts the moment the Chronicle ends
        music.stop();
        startEarlyFilm();
        prologue.reveal();
      }
      queuedEnter = req;
    }
  },
});

bindFullscreenButton(prologue.fullScreenButton, { enterLabel: '⛶ Full Screen', exitLabel: '✕ Exit Full Screen', lockLandscape: false });
bindFullscreenButton(document.getElementById('stFull'), { enterLabel: '⛶ Full Screen', exitLabel: '✕ Exit Full Screen', lockLandscape: false });
mountMenuNav();

// Immediately stream & boot the 3D WebGPU campaign chunk in parallel with the Prologue Cutscene!
prologue.setLoadProgress(6, 'Loading 3D engine');
void import('./campaign')
  .then(({ bootCampaign }) =>
    bootCampaign({
      actx,
      master,
      sfxBus,
      music,
      voice,
      prologue,
      ch: CH,
      scholar,
      params,
    }),
  )
  .then((handle) => {
    campaignHandle = handle;
    if (queuedEnter) {
      const req = queuedEnter;
      queuedEnter = null;
      handle.enter(req);
    }
  })
  .catch((err) => {
    console.error('[eraclash3d] campaign boot failed', err);
    prologue.setLoadProgress(100, 'Engine load failed — please reload');
    prologue.markEngineFailed();
  });
