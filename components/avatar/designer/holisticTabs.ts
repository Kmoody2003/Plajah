import {alignDialogue,dialoguePose} from '../../../playkit/character/dialogueAlignment';
import {speechAt} from '../../../playkit/character/acousticTrack';
import {sampleFace,wordPose} from '../../../playkit/character/performanceDrive';
/**
 * holisticTabs.ts — modular UI controllers for the unified Plajah Character Rigger:
 *   • Capture (single photo / turnaround / flat-lay → multi-chip perception & fast 3DGS + 2D rig orchestration)
 *   • Plajah Build Fashion & Cloth section inside Outfit (reuses `services/soft/*` + `services/soft/drape/*`)
 *   • Voice & Personality (zero-shot voice clone / Kokoro / full-duplex barge-in / Audio2Face-3D / foley / persona)
 *   • Rig & Physics (Forge 30-muscle anatomy, DQS, soft tissue, livingSkin, 2D layered rig parity, NVIDIA mocap)
 *   • Export (`plajah.character/2` holistic bundle + GLB/VRM/3DGS/2D export manifest)
 */

import {
  buildHolisticSystemPrompt,
  deriveFoleyProfile,
  planHardwareExecution,
  slidersToHumanTune,
  type ActiveMediumPreview,
  type CharacterBearing,
  type FaceDriverKind,
  type HolisticGarmentPiece,
  type PlajahCharacterDoc,
  type TtsProviderKind,
  type VoiceEngineKind,
} from '../../../playkit/character/holisticRig';
import {
  BUILD_APPAREL_TEMPLATES,
  BUILD_FABRICS,
} from '../../../services/soft/drape/characterBridge';
import { KOKORO_VOICES } from '../../../services/voice/onDeviceVoiceEngine';
import { extractHolisticCharacterFromPhoto } from '../../../services/characterRigger/extractCharacter';
import {
  ACCURACY_TARGET_PCT,
  evaluateCharacterAccuracy,
  type CharacterAccuracyReport,
} from '../../../services/characterRigger/accuracyGate';
import {
  runRecursiveAgenticRigLoop,
  type AgenticRigLoopState,
  type RecursiveAgenticReport,
  type Rig3DGeometryTelemetry,
} from '../../../services/characterRigger/agenticInspector';
import {
  createSeedLessonStore,
  loadRigLessonStore,
  saveRigLessonStore,
  type RigLessonStore,
} from '../../../services/characterRigger/rigLessonMemory';
import type {
  MultiViewCharacterMeasurement,
  SheetPanel,
  SheetViewRole,
} from '../../../services/characterRigger/sheetAnalyzer';
import type { RgbaBuffer } from '../../../services/characterRigger/pipelineClient';
import { ensureDesktopCharacterRigger } from '../../../services/characterRigger/pipelineClient';
import {
  HolisticVoiceSession,
  type DuplexSessionState,
  type DuplexTurn,
} from '../../../services/characterRigger/voiceSession';
import {
  build2DRigBundle,
  evaluateExportReadiness,
} from '../../../services/characterRigger/exportCharacter';
import type { MultiViewHeadFitReport } from '../../../services/characterRigger/headGeometryFit';
import type { ClothSimSpec } from '../../../playkit/character/clothSim';
import {
  EMOTION_LIST,
  EMOTION_PRESETS,
  PERFORMANCE_TIMELINES,
  blendEmotions,
  evaluatePerformanceTimeline,
  type EmotionId,
  type EmotionalPerformanceFrame,
  type PerformanceTimeline,
} from '../../../playkit/character/emotionEngine';
import {
  STUDIO_REFERENCE_VIDEOS,
  createEmptyPerformanceDataset,
  loadPerformanceDataset,
  savePerformanceDataset,
  upsertCapturedClip,
  type CapturedPerformanceClip,
  type ExtractedGaitMetrics,
  type PerformanceDatasetStore,
  type StudioStudyCategory,
} from '../../../playkit/character/performanceDataset';
import { capturePerformanceFromStudioVideo } from '../../../services/characterRigger/videoMotionActingCapture';
import {
  PROMPT_CHARACTER_PRESETS,
  buildCharacterFromPrompt,
  type PromptCharacterResult,
} from '../../../services/characterRigger/promptToCharacter';
import type { MuscleFlexTelemetry } from '../../../playkit/avatar/poseMuscleFlex';
import type { AnimalBaseSpec } from '../../../playkit/character/animalLibrary';
import type { AnatomicalShapeControls } from '../../../playkit/character/humanPhysiology';
import type { CreatureBuildStats } from './creaturePreview';
import {
  DRAMATIC_ACTING_SCENES,
  GAZE_BEHAVIORS,
  MetaHumanActingDirector,
  type ActingDirectorFrame,
  type GazeBehavior,
} from '../../../playkit/character/actingDirector';
import type { CharacterPhysicsTelemetry } from '../../../playkit/character/characterPhysicsBridge';
import type {
  CharacterGovernorMetrics,
  CharacterQualityBudget,
  CharacterQualityMode,
} from '../../../playkit/character/characterQualityTier';
import {
  runMultiCharacterBenchmark,
  type MultiCharacterBenchmarkReport,
} from '../../../playkit/character/gameCharacterDirector';
import {
  NPC_ARCHETYPE_PRESETS,
  addCharacterNotebookEntry,
  applyNpcArchetypePreset,
  buildCharacterWorldSyncPayload,
  deriveRigDirectivesFromStory,
  ensureStoryProfile,
  evaluateNpcBaseInteraction,
  type CharacterCastTier,
  type CharacterNoteKind,
  type NpcInteractionEvent,
  type NpcInteractionResponse,
  type NpcRoutineId,
  type NpcSocialAttitude,
  type TrainedActingPreset,
} from '../../../playkit/character/characterStoryStudio';
import type { GaitStyleId } from '../../../playkit/avatar/avatarPoser';
import {
  CharacterVoiceStudio,
  VOICE_MODEL_CASTING_PRESETS,
  type ScriptCueLine,
} from '../../../services/characterRigger/voiceStudio';
import { VOICE_EFFECTS, type VoiceEffectId } from '../../../services/voiceFX';
import { notebookKey, saveEntry } from '../../../services/notebookService';
import {
  CROWD_FORMATION_PRESETS,
  type CrowdExportPackage,
  type CrowdFormationPresetId,
  type CrowdWorldEventKind,
} from '../../../playkit/crowd/crowdSimulation';
import type { CrowdStageTelemetrySnapshot } from './crowdStage';
import {
  CINEMA_RENDER_PRESETS,
  detectCinemaSiliconProfile,
  type CinemaPresetId,
} from '../../../playkit/render/cinema';
import {
  plajahCinemaEngine,
  type UnifiedRenderSessionSummary,
} from '../../../services/render/plajahCinemaEngine';

export interface LocalEngineProbe {
  npuOnline: boolean;
  npuDevices: string[];
  rtxOnline: boolean;
  rtxVramTotalGb: number;
  rtxTempC: number | null;
  rtxBackends: string[];
  checkedAt: number;
}

export interface BuildClothMountSummary {
  backend: 'webgpu' | 'cpu';
  simMs: number;
  verts: number;
  tris: number;
  size: string;
  garmentCount: number;
}

export interface HolisticTabsHost {
  doc(): PlajahCharacterDoc;
  syncFromSliders(): void;
  setActivePreview(mode: ActiveMediumPreview): void;
  loadPhotoToFace(file: Blob, opts?: { showOverlay?: boolean; focusCamera?: boolean; autoMatch?: boolean; projectTexture?: boolean }): Promise<boolean>;
  fitHeadFromPanels?(
    panels: { front: SheetPanel; threeQuarter?: SheetPanel; profile?: SheetPanel },
    opts?: { projectTexture?: boolean; skinHex?: string; hairHex?: string; fast?: boolean },
  ): Promise<{ projected: boolean; report?: MultiViewHeadFitReport }>;
  loadPhotoTo2DPuppet(file: Blob): Promise<void>;
  applyExtractedDoc(doc: PlajahCharacterDoc, opts?: { deferRedress?: boolean }): void;
  doctorRoot?(): import('three').Object3D | null;
  setAccuracyReport?(accuracy: PlajahCharacterDoc['accuracy']): void;
  saveDraft?(): Promise<void>;
  publishToLook?(lookId: string): Promise<boolean>;
  collectRigTelemetry?(): Rig3DGeometryTelemetry | null;
  getAgenticRigState?(): AgenticRigLoopState;
  applyAgenticRigState?(next: AgenticRigLoopState): Promise<void>;
  captureRenderedViews?(roles: SheetViewRole[]): Promise<Partial<Record<SheetViewRole, RgbaBuffer>>>;
  setLiveFaceChannels(channels: Record<string, number>): void;
  drapeAndMountBuildCloth(): Promise<BuildClothMountSummary | null>;
  clearBuildCloth(): void;
  foleyEnabled(): boolean;
  setFoleyEnabled(on: boolean): void;
  studioAction?(action: 'still'|'sheet'|'usdz'|'save'|'swap'): Promise<string>;
  exportGlb(ext: 'glb' | 'vrm' | 'vfx'): Promise<{ filename: string; byteLength: number } | null>;
  mountedClothSpecs(): readonly ClothSimSpec[];
  loadSplatPly(file: Blob): Promise<number>;
  /** Build and stage a live rigged Argilla Creature / Hybrid inside the viewport. */
  showPromptCreature?(res: PromptCharacterResult): CreatureBuildStats | null;
  /** Build and stage any Domestic or Farm Animal Base Model inside the viewport. */
  showAnimal?(spec: AnimalBaseSpec): CreatureBuildStats | null;
  /** Apply fine anatomical body morphs synthesized from a human prompt. */
  applyAnatomicalShapes?(shapes: Partial<AnatomicalShapeControls>): void;
  /** Exit Argilla Creature/Animal preview and restore the live Human bodyContract rig. */
  exitPromptCreature?(): void;
  isCreatureActive?(): boolean;
  /** Toggle translucent X-Ray Anatomy Cutaway (0..0.85) to reveal 3D beating internal organs. */
  setXRayCutaway?(amount: number): void;
  getXRayCutaway?(): number;
  /** Project multi-view turnaround artwork textures onto currently worn garments. */
  projectGarmentTextures?(panels: SheetPanel[], opts?: { skinHex?: string }): { applied: number; summary: string };
  clearGarmentTextures?(): void;
  /** Live physiology + muscle + internal organ telemetry snapshot for Rig/Skin UI readouts. */
  getPhysiologyTelemetry?(): {
    bpm: number;
    effectiveExertion: number;
    cardiacOutputLpm?: number;
    breathRateBpm?: number;
    coreTempC?: number;
    organCount?: number;
    activeAnimalName?: string | null;
    isRuminant?: boolean;
    muscles: MuscleFlexTelemetry | null;
  };
  /** Dual-tier In-Game High-FPS vs Cutscene MetaHuman Ultra mode & live Physics Core telemetry. */
  getQualityMode?(): CharacterQualityMode;
  setQualityMode?(mode: CharacterQualityMode): void;
  triggerPhysicsShockwave?(): void;
  getRuntimeTelemetry?(): {
    governor: CharacterGovernorMetrics;
    budget: CharacterQualityBudget;
    physics: CharacterPhysicsTelemetry | null;
    acting: ActingDirectorFrame | null;
    wrinkles?: readonly number[];
  };
  /** Unified Plajah Crowd Simulation Stage controls (shared with Plajah Render & Argilla). */
  startCrowd?(opts?: { presetId?: CrowdFormationPresetId; count?: number; includeAuthored?: boolean }): CrowdStageTelemetrySnapshot | null;
  stopCrowd?(): void;
  triggerCrowdEvent?(kind: CrowdWorldEventKind): { agentIndex: number; name: string; line: string; emotion: EmotionId } | null;
  getCrowdSnapshot?(): CrowdStageTelemetrySnapshot | null;
  exportCrowdPackage?(): CrowdExportPackage | null;
  /** Plajah Render Cinema live filmic turntable video export (24/30/60 fps + Predictive + AgX). */
  renderCinemaVideo?(opts: {
    presetId: CinemaPresetId;
    durationSec: number;
    predictive: boolean;
    onProgress?: (done: number, total: number, detail?: string) => void;
  }): Promise<{
    filename: string;
    sizeBytes: number;
    width: number;
    height: number;
    fps: number;
    effectiveFps: number;
    keyframesRendered: number;
    framesSynthesized: number;
    siliconLabel: string;
  } | null>;
  toast(msg: string): void;
  onChange(): void;
  triggerSpeakingPulse(seconds: number): void;
}

const BEARINGS: Record<string, CharacterBearing> = {
  neutral: { label: 'Relaxed', chest: 0, chin: 0, shoulders: 0, stanceWidth: 0, knees: 0 },
  commanding: { label: 'Commanding (Warrior)', chest: 6, chin: 2, shoulders: -4, stanceWidth: 0.06, knees: 2 },
  scholar: { label: 'Scholar (Poised)', chest: 2, chin: -1, shoulders: -1, stanceWidth: 0, knees: 0 },
  agile: { label: 'Agile (Ready)', chest: -3, chin: 4, shoulders: 3, stanceWidth: 0.08, knees: 6 },
};

const FORGE_KITS: Array<{ id: string; label: string; era: string }> = [
  { id: '', label: 'None (Modern / Build Fashion)', era: 'Contemporary' },
  { id: 'tosei-gusoku', label: 'Tōsei-gusoku Armour', era: 'Sengoku Japan' },
  { id: 'kosode-hakama', label: 'Kosode & Hakama', era: 'Sengoku Japan' },
  { id: 'scholar-adventurer', label: 'Scholar Adventurer', era: 'Lexicon' },
  { id: 'shaolin-monk', label: 'Shaolin Staff Monk', era: 'Ming China' },
  { id: 'plate-harness', label: 'White Plate Harness', era: 'c. 1450 Europe' },
  { id: 'sea-raider', label: 'Norse Sea Raider', era: 'Viking Age' },
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const chip = (attrs: string, label: string, on: boolean, color?: string) =>
  `<button class="ad-chip" ${attrs} aria-pressed="${on}">${color ? `<i class="ad-dot" style="background:${color}"></i>` : ''}${esc(label)}</button>`;
const sliderRow = (label: string, attr: string, min: number, max: number, step: number, v: number, shown: string) =>
  `<div class="ad-slider"><label>${esc(label)}<output>${esc(shown)}</output></label><input type="range" ${attr} min="${min}" max="${max}" step="${step}" value="${v}" style="--fill:${((v - min) / Math.max(1e-6, max - min)) * 100}%"/></div>`;

import {examineRig,relaxRig} from '../../../services/characterRigger/rigDoctor';
import {firstPassLabel} from '../../../services/characterRigger/identityGuard';
export class HolisticTabsController {
  private doctor?:{root:import('three').Object3D;report:ReturnType<typeof examineRig>;message:string;undo?:()=>void};
  private doctorPanel(){
    const root=this.host.doctorRoot?.();
    if(!root)return '';
    if(this.doctor?.root!==root)this.doctor=undefined;
    const r=this.doctor?.report;
    return `<div class="ad-eyebrow">Rig Doctor</div>
      <div class="ad-chips"><button class="ad-chip" data-h-doctor="scan">Test bends</button>
      ${r?.invalid?'<button class="ad-chip" data-h-doctor="repair">Repair weights</button>':''}
      ${this.doctor?.undo?'<button class="ad-chip" data-h-doctor="undo">Undo last repair</button>':''}</div>
      <p>Bind-pose simulation. Flags triangle edges stretching or shrinking more than 2.5×. Review in motion before export.</p>
      ${r?`<div class="ad-card-stack"><strong>${esc(this.doctor!.message)}</strong>
      <div>${r.vertices} vertices · ${r.invalid} invalid · ${r.poses.length}/10 bends tested</div>
      ${r.warnings.map(w=>'<div>'+esc(w)+'</div>').join('')}
      ${r.findings.map(x=>`<div>${esc(x.mesh)} · ${esc(x.joint)} · ${x.flagged} triangles · worst ${x.worstRatio.toFixed(1)}× near vertex ${x.vertex}
        <button class="ad-chip" data-h-doctor="relax" data-joint="${esc(x.joint)}">Try smoothing</button></div>`).join('')}
      </div>`:''}`;
  }
  probe: LocalEngineProbe = {
    npuOnline: false,
    npuDevices: [],
    rtxOnline: false,
    rtxVramTotalGb: 0,
    rtxTempC: null,
    rtxBackends: [],
    checkedAt: 0,
  };
  captureStatus = 'Drop a turnaround sheet, head/expression sheet, portrait, flat-lay, or character video — extraction measures every view and checks the 98% accuracy gate.';
  extracting = false;
  verifying = false;
  drapeSummary = '';
  draping = false;
  clothMounted = false;
  capturePhotoFile: File | null = null;
  captureTurnaroundFile: File | null = null;
  captureHeadSheetFile: File | null = null;
  captureFlatLayFile: File | null = null;
  captureVideoFile: File | null = null;
  private studioBusy = false;
  lastPanels: SheetPanel[] = [];
  lastMeasurement: MultiViewCharacterMeasurement | null = null;
  lastAccuracy: CharacterAccuracyReport | null = null;
  private firstPass: CharacterAccuracyReport | null = null;
  lastAgenticReport: RecursiveAgenticReport | null = null;
  lessonStore: RigLessonStore = createSeedLessonStore();
  lastProjectedHead = false;
  voiceSession: HolisticVoiceSession;
  duplexState: DuplexSessionState = 'idle';
  duplexNote = 'Idle — press Start Live Duplex for real-time voice + Audio2Face barge-in.';
  duplexTurns: DuplexTurn[] = [];
  // Plajah Emotional Performance Engine & MetaHuman Acting Director state
  readonly actingDirector = new MetaHumanActingDirector();
  lastActingFrame: ActingDirectorFrame | null = null;
  emotionEngineActive = false;
  primaryEmotion: EmotionId = 'confident';
  secondaryEmotion: EmotionId | '' = '';
  secondaryBlend = 0.35;
  emotionIntensity = 1.0;
  private dialogueDrafts=new Map<string,string>();
  private audio?:HTMLAudioElement;
  private timeline='';
  get activeTimelineId(){return this.timeline}
  set activeTimelineId(id:string){
    this.audio?.pause();
    this.audio=undefined;
    this.timeline=id;
  }
  private clipTime(now:number){
    return this.audio?.currentTime??Math.max(0,now-this.timelineStartedAtSec);
  }
  previewQuality='Auto';
  private preview?:{line:string;start:number;offset:number;rate:number;end:number};
  performanceChannels(now:number):Record<string,number>{
    const p=this.preview;
    if(p&&now<p.end)return wordPose(p.line,p.offset+(now-p.start)*p.rate*16);
    const clip=this.activeTimelineId&&this.performanceDataset.clips.find(c=>c.id===this.activeTimelineId);
    if(!clip)return {};
    const t=this.audio?this.audio.currentTime:this.clipTime(now)%Math.max(.01,clip.durationSec);
    const face=sampleFace(clip.samples,t);
    if(clip.dialogue?.cues.length){
      const pose=dialoguePose(clip.dialogue.cues,t);
      const energy=clip.speech?speechAt(clip.speech,t).jawOpen:0.45;
      return {...face,...pose,jawOpen:pose.jawOpen*(.65+.6*energy)};
    }
    return {...face,...(clip.speech?speechAt(clip.speech,t):{})};
  }
  timelineStartedAtSec = 0;
  activeGaitMetrics: ExtractedGaitMetrics | null = null;
  studioCategory: StudioStudyCategory = 'acting_emotion';
  selectedStudioVideoId = STUDIO_REFERENCE_VIDEOS[0]?.id ?? '';
  performanceDataset: PerformanceDatasetStore = createEmptyPerformanceDataset();
  capturingStudioVideo = false;
  studioCaptureStatus = 'Pick any of the 48 studio acting, voice audition, or walking motion videos below to watch/hear it and extract reusable performance data into the Plajah Dataset.';
  // Prompt-to-Character (Human + Argilla Creatures/Hybrids) state
  promptText = PROMPT_CHARACTER_PRESETS[0].prompt;
  promptStatus = 'Type any human or non-human creature/hybrid description (e.g. "Tall athletic Latina anchor", "Towering werewolf stalker", "Panther-woman hybrid") and click Build.';
  lastPromptResult: PromptCharacterResult | null = null;
  lastCreatureStats: CreatureBuildStats | null = null;
  // Multi-view garment texture projection state
  garmentProjectionSummary = '';
  // Live Pose-Space Muscle Flexing + Full-Body Blood-Flow / Exertion + X-Ray Internal Organs controls
  physAutoLocomotion = true;
  physManualFlex = 0;
  physMuscleStrength = 1.0;
  physExertion = 0;
  physFlush = 0;
  physSweat = 0;
  physVeins = 0.15;
  physSss = 1.0;
  physXRay = 0;
  physWrinkleAmp = 1.15;
  wasmDirectSoftBody = true;
  lastBenchmark: MultiCharacterBenchmarkReport | null = null;
  readonly voiceStudio: CharacterVoiceStudio;
  voiceStudioStatus = 'Pick a Voice Model Casting preset to develop your character voice, or record actor lines directly onto the 3D rig with live 100 Hz Formant lip-sync.';
  customScriptCues: ScriptCueLine[] = [];
  newCueLabel = 'Custom Scene Line';
  newCueText = '';
  newCueEmotion: EmotionId = 'confident';
  noteDraftKind: CharacterNoteKind = 'backstory';
  noteDraftTitle = '';
  noteDraftBody = '';
  relDraftName = '';
  relDraftKind = 'Ally';
  relDraftDynamic = '';
  lastNpcResponse: NpcInteractionResponse | null = null;
  npcSimSeed = 0;
  storySyncNote = '';
  trainedPresetName = 'Signature Delivery';
  // Plajah Crowd Simulation Stack state
  crowdPresetId: CrowdFormationPresetId = 'race-paddock';
  crowdCount = 80;
  crowdIncludeAuthored = true;
  lastCrowdBark: { agentIndex: number; name: string; line: string; emotion: EmotionId } | null = null;
  // Plajah Render Cinema (Unified 3D + Fabula/Pixels + Multi-Device Farm + Opt-In Cloud GPU) state
  cinemaPresetId: CinemaPresetId = 'filmic-24';
  cinemaDurationSec = 4;
  cinemaPredictive = true;
  cinemaCloudEnabled = false;
  cinemaCloudConsent = false;
  cinemaRendering = false;
  cinemaStatus = '';
  cinemaSummary: UnifiedRenderSessionSummary | null = null;
  private cinemaPlanPending = false;
  private chatDraft = '';
  private captureThumb: string | null = null;

  constructor(private readonly host: HolisticTabsHost) {
    this.voiceSession = new HolisticVoiceSession(
      () => this.host.doc(),
      {
        onState: (st, detail) => {
          this.duplexState = st;
          if (detail) this.duplexNote = detail;
          this.host.onChange();
        },
        onFaceFrame: (ch) => this.host.setLiveFaceChannels(ch),
        onTranscript: (turn) => {
          this.duplexTurns = [...this.duplexTurns.slice(-5), turn];
          this.host.onChange();
        },
      },
    );
    this.voiceStudio = new CharacterVoiceStudio(
      () => this.host.doc(),
      {
        onStatus: (msg) => {
          this.voiceStudioStatus = msg;
          this.host.toast(msg);
          this.host.onChange();
        },
        onVuLevel: (rms) => {
          const bar = document.getElementById('ad-voice-vu-bar') as HTMLElement | null;
          if (bar) bar.style.width = `${Math.min(100, Math.round(rms * 145))}%`;
        },
        onLiveActingFrame: (frame) => {
          this.host.setLiveFaceChannels(frame ? frame.arkit : {});
          if (frame && frame.voiceEnergy > 0.05) {
            this.emotionEngineActive = true;
            this.host.triggerSpeakingPulse(0.25);
          }
        },
        onPlaybackChange: () => this.host.onChange(),
        onTakesChanged: () => {
          void this.host.saveDraft?.().catch(() => {});
          this.host.onChange();
        },
      },
    );
    void this.probeLocalRuntimes();
    void loadRigLessonStore().then((s) => { this.lessonStore = s; this.host.onChange(); }).catch(() => {});
    void loadPerformanceDataset().then((ds) => { this.performanceDataset = ds; this.host.onChange(); }).catch(() => {});
  }

  /** Live Story/Trait-derived gait & posture profile consumed every frame by `avatarDesigner.ts` locomotion & idle. */
  currentStoryMotionProfile(): { gaitStyle: GaitStyleId; idlePoise: number; idleOpenness: number } {
    const dir = deriveRigDirectivesFromStory(this.host.doc());
    return { gaitStyle: dir.gaitStyle, idlePoise: dir.idlePoise, idleOpenness: dir.idleOpenness };
  }

  /** Unified script cue sheet combining Story-derived character lines + creator-added booth lines. */
  getActiveScriptCues(d = this.host.doc()): ScriptCueLine[] {
    const dir = deriveRigDirectivesFromStory(d);
    return [...dir.suggestedLines, ...this.customScriptCues];
  }

  /** Select a studio video by filename (e.g. when loading a Woman Character Template with a linked audition clip). */
  selectStudioVideoByFile(file?: string): void {
    if (!file) return;
    const found = STUDIO_REFERENCE_VIDEOS.find((v) => v.file === file);
    if (found) {
      this.studioCategory = found.category;
      this.selectedStudioVideoId = found.id;
    }
  }

  /** Step the real-time MetaHuman Acting Director (returns null when paused or overridden by a captured dataset clip). */
  stepActingDirector(
    dt: number,
    opts?: { voiceEnergy?: number; allowMicroExpressions?: boolean; allowPupilDilation?: boolean },
  ): ActingDirectorFrame | null {
    if (!this.emotionEngineActive) {
      this.lastActingFrame = null;
      return null;
    }
    if (this.activeTimelineId && !this.actingDirector.getActiveSceneId()) {
      this.lastActingFrame = null;
      return null;
    }
    const frame = this.actingDirector.step(dt, opts);
    this.lastActingFrame = frame;
    return frame;
  }

  /** Evaluate the live Plajah Emotional Performance Engine for this animation frame (returns null when inactive). */
  currentEmotionalFrame(nowSec: number, voiceEnergy = 0): EmotionalPerformanceFrame | null {
    if (!this.emotionEngineActive) return null;
    if (this.activeTimelineId) {
      const preset = PERFORMANCE_TIMELINES.find((t) => t.id === this.activeTimelineId);
      if (preset) {
        return evaluatePerformanceTimeline(preset, nowSec - this.timelineStartedAtSec, {
          intensityScale: this.emotionIntensity,
          voiceEnergy,
        });
      }
      const captured = this.performanceDataset.clips.find((c) => c.id === this.activeTimelineId);
      if (captured && captured.beats.length) {
        const tl: PerformanceTimeline = {
          id: captured.id,
          name: captured.title,
          description: captured.sourceFile,
          durationSec: Math.max(.01, captured.durationSec),
          loop: true,
          beats: captured.beats,
        };
        return evaluatePerformanceTimeline(tl, this.clipTime(nowSec), {
          intensityScale: this.emotionIntensity,
          voiceEnergy,
        });
      }
    }
    const weights = this.secondaryEmotion && this.secondaryEmotion !== this.primaryEmotion
      ? [{ emotion: this.primaryEmotion, weight: 1 - this.secondaryBlend }, { emotion: this.secondaryEmotion, weight: this.secondaryBlend }]
      : [{ emotion: this.primaryEmotion, weight: 1 }];
    return blendEmotions(weights, { timeSec: nowSec, intensity: this.emotionIntensity, voiceEnergy });
  }

  /** Non-blocking local health probe for OpenVINO Arc/NPU (:51125) and Tela 3D RTX (:51124). */
  async probeLocalRuntimes(): Promise<void> {
    ensureDesktopCharacterRigger();
    const fetchJson = async (url: string) => {
      const ac = new AbortController();
      const t = window.setTimeout(() => ac.abort(), 900);
      try {
        const r = await fetch(url, { signal: ac.signal });
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    };
    const [npu, rtx] = await Promise.all([
      fetchJson('http://127.0.0.1:51125/health'),
      fetchJson('http://127.0.0.1:51124/health'),
    ]);
    this.probe = {
      npuOnline: !!npu,
      npuDevices: Array.isArray(npu?.devices) ? npu.devices : [],
      rtxOnline: !!rtx,
      rtxVramTotalGb: rtx?.vramTotalMb ? Math.round((rtx.vramTotalMb / 1024) * 10) / 10 : 0,
      rtxTempC: typeof rtx?.gpuTempC === 'number' ? rtx.gpuTempC : null,
      rtxBackends: Array.isArray(rtx?.backends) ? rtx.backends.filter((b: any) => b.installed).map((b: any) => b.id) : [],
      checkedAt: Date.now(),
    };
    this.host.onChange();
  }

  private plan() {
    const hasArc = this.probe.npuDevices.some((d) => /^GPU/i.test(d));
    const hasNpu = this.probe.npuDevices.some((d) => /^NPU/i.test(d));
    return planHardwareExecution({
      rtxVramGb: this.probe.rtxVramTotalGb || 8,
      hasArcIgpu: hasArc || !this.probe.npuOnline,
      hasNpu,
      gpuTempC: this.probe.rtxTempC,
    });
  }

  // ── 1. CAPTURE TAB ───────────────────────────────────────────────────────────────────────────────────────────

  captureHtml(): { title: string; subtitle: string; body: string } {
    const d = this.host.doc();
    const plan = this.plan();
    const rtxBadge = this.probe.rtxOnline
      ? `RTX Online · ${this.probe.rtxVramTotalGb} GB${this.probe.rtxTempC != null ? ` · ${this.probe.rtxTempC}°C` : ''}`
      : 'RTX Runtime Offline (8 GB Plan Ready)';
    const ovBadge = this.probe.npuOnline
      ? `OpenVINO Online · ${this.probe.npuDevices.join(' + ') || 'CPU'}`
      : 'OpenVINO Arc/NPU Offline (Browser Fallback)';

    return {
      title: 'Capture & Prompt',
      subtitle: 'Prompt-to-Character (Humans + Argilla Creatures) or drop sheets/video for < 6 s multi-view extraction.',
      body: `
        <div class="ad-eyebrow">Prompt-to-Character (Humans + Argilla Creatures &amp; Hybrids)</div>
        <label class="ad-field" style="margin-top:0">
          <span>Describe any human, creature, or hybrid — instant rigged 3D + voice</span>
          <textarea rows="3" data-h-prompt-text placeholder="e.g. Towering werewolf stalker with charcoal fur, OR Athletic Latina anchor in crimson blazer…">${esc(this.promptText)}</textarea>
        </label>
        <div class="ad-chips" style="margin-top:8px">
          <button class="ad-chip" data-h-prompt-build aria-pressed="true">Build From Prompt</button>
          ${this.host.isCreatureActive?.() ? '<button class="ad-chip" data-h-creature-exit>Back to Human Rig</button>' : ''}
        </div>
        <div class="ad-chips" style="margin-top:6px">
          ${PROMPT_CHARACTER_PRESETS.map((pr) =>
            chip(`data-h-prompt-preset="${pr.id}"`, `${pr.kind === 'animal' ? '🐾 ' : pr.kind === 'creature' ? '✦ ' : ''}${pr.label}`, this.promptText === pr.prompt),
          ).join('')}
        </div>
        <div class="ad-note" style="margin-top:8px">${esc(this.promptStatus)}</div>

        <div class="ad-eyebrow">Local Multi-Chip Status</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>Vision Lane (:51125)</span><b>${esc(ovBadge)}</b></div>
          <div class="ad-metric"><span>3D / Splat Lane (:51124)</span><b>${esc(rtxBadge)}</b></div>
          <div class="ad-metric"><span>Scheduled Tier</span><b>${esc(plan.tier)} · ${plan.thermalPaused ? 'Thermal Pause (≥86°C)' : 'Ready'}</b></div>
        </div>
        <div class="ad-chips" style="margin-top:8px">
          <button class="ad-chip" data-h-probe>Refresh Hardware</button>
        </div>

        <div class="ad-eyebrow">Input Artwork &amp; Character Video</div>
        <div class="ad-drop-grid">
          <label class="ad-drop">
            ${this.captureThumb ? `<img src="${this.captureThumb}" alt="Photo"/>` : '<strong>Portrait / Photo</strong><span>Front face or full photo</span>'}
            <input type="file" accept="image/*" data-h-photo="photo" hidden/>
          </label>
          <label class="ad-drop">
            <strong>${this.captureTurnaroundFile ? esc(this.captureTurnaroundFile.name.slice(0, 18)) : 'Turnaround Sheet'}</strong><span>2×2 or 1×4 F/3⁄4/S/B</span>
            <input type="file" accept="image/*" data-h-photo="turnaround" hidden/>
          </label>
          <label class="ad-drop">
            <strong>${this.captureHeadSheetFile ? esc(this.captureHeadSheetFile.name.slice(0, 18)) : 'Head / Expr Sheet'}</strong><span>3×2 Head + Expressions</span>
            <input type="file" accept="image/*" data-h-photo="headSheet" hidden/>
          </label>
          <label class="ad-drop">
            <strong>${this.captureFlatLayFile ? esc(this.captureFlatLayFile.name.slice(0, 18)) : 'Flat-Lay'}</strong><span>Garments &amp; props</span>
            <input type="file" accept="image/*" data-h-photo="flatLay" hidden/>
          </label>
          <label class="ad-drop">
            <strong>${this.captureVideoFile ? esc(this.captureVideoFile.name.slice(0, 18)) : 'Character Video'}</strong><span>Turntable / Expr MP4</span>
            <input type="file" accept="video/*" data-h-photo="video" hidden/>
          </label>
        </div>

        <div class="ad-eyebrow">Target Mediums</div>
        <div class="ad-chips">
          ${chip('data-h-medium="mode3d"', '3D Layered + 3DGS', d.mediums.mode3d)}
          ${chip('data-h-medium="mode2d"', '2D Layered Mesh Rig', d.mediums.mode2d)}
        </div>

        <div class="ad-eyebrow">Multi-View Extraction &amp; 98% Fidelity Loop</div>
        <ol class="ad-steps">
          <li><b>0. Sheet &amp; Video Intake (${esc(plan.perceptionLane.matting.device)})</b> — Auto-split 2×2/3×2/1×4 panels + video keyframes + ${esc(plan.perceptionLane.matting.model)} + ${esc(plan.perceptionLane.depth.model)}</li>
          <li><b>1. Body &amp; Skeleton</b> — 32-slice Front+Profile anthropometrics + SAM 3D Body (MHR) → Unified 62-Joint Rig</li>
          <li><b>2. Face, Hair &amp; Cloth</b> — Landmark+depth head fit, 3D hair crown, SewFormer → Plajah Build XPBD + Multi-View Artwork Paint</li>
          <li><b>3. Closed-Loop Gate (≥98%)</b> — Render matching Front/3⁄4/Side/Back views and score Silhouette IoU, Proportions, SSIM &amp; Lab Color ΔE</li>
        </ol>
        <div class="ad-chips" style="margin-top:10px">
          <button class="ad-chip" data-h-run-extract="production" title="Higher resolution sheets, 24 video samples, multi-view skin and a second fitting pass when needed" ${this.extracting ? "disabled" : ""}>Fit production rig</button>
          <button class="ad-chip" data-h-run-extract="fast" ${this.extracting ? 'disabled' : ''}>${this.extracting ? 'Extracting & Self-Checking…' : 'Fast preview'}</button>
          <button class="ad-chip" data-h-proj-garments ${!this.lastPanels.length ? 'disabled' : ''}>Project Garment Textures</button>
          ${this.garmentProjectionSummary ? '<button class="ad-chip" data-h-proj-clear>Clear Projected Cloth</button>' : ''}
          <button class="ad-chip" data-h-verify-sheet ${this.verifying || !this.lastPanels.length ? 'disabled' : ''}>${this.verifying ? 'Auto-Inspecting & Fixing…' : 'Auto-Inspect & Fix (Recursive)'}</button>
          <button class="ad-chip" data-h-publish-anchor>Save to Apex Anchor (Rhea)</button>
          <button class="ad-chip" data-h-preview="3d_splat" aria-pressed="${d.mediums.activePreview === '3d_splat'}">Splat View</button>
          <button class="ad-chip" data-h-preview="2d_rig" aria-pressed="${d.mediums.activePreview === '2d_rig'}">2D Rig View</button>
          <label class="ad-chip ad-file">Load 3DGS .ply<input type="file" accept=".ply" data-h-splat-ply hidden/></label>
        </div>
        ${this.garmentProjectionSummary ? `<div class="ad-note"><b>Multi-View Garment Projection:</b> ${esc(this.garmentProjectionSummary)}</div>` : ''}
        ${this.accuracySummaryHtml(d)}
        ${this.agenticAuditHtml()}
        <div class="ad-note">${esc(this.captureStatus)}</div>
      `,
    };
  }

  private agenticAuditHtml(): string {
    const rep = this.lastAgenticReport;
    const t = rep?.finalTelemetry;
    const lessonCount = this.lessonStore.lessons.length;
    if (!rep) {
      return `<div class="ad-note"><b>Agentic Self-Check Memory:</b> ${lessonCount} learned rig lessons active (${this.lessonStore.totalRuns} runs). Auto-runs recursively on every extraction.</div>`;
    }
    const iterLines = rep.iterations
      .map((it) => `<div class="ad-note"><b>Pass ${it.iteration}:</b> ${it.rigQualityPct.toFixed(1)}% · ${it.blockerCount} blockers · ${esc(it.actionTaken)}</div>`)
      .join('');
    const defLines = rep.finalDefects.slice(0, 3)
      .map((df) => `<div class="ad-note"><b>${df.severity === 'blocker' ? 'Blocker' : 'Check'} (${esc(df.metricLabel)}):</b> ${esc(df.message)}</div>`)
      .join('');
    return `
      <div class="ad-eyebrow">Agentic Recursive Audit (${rep.initialQualityPct.toFixed(1)}% → ${rep.finalQualityPct.toFixed(1)}% · ${lessonCount} Learned Lessons)</div>
      ${t ? `<div class="ad-card-stack">
        <div class="ad-metric"><span>Hair Scalp Gap</span><b>${t.hairRootMeanGapMm.toFixed(1)} mm (max ${t.hairRootMaxGapMm.toFixed(1)} mm)</b></div>
        <div class="ad-metric"><span>Crown Loft / Ear Clear</span><b>${t.hairCrownMaxLiftMm.toFixed(1)} mm · ${t.hairEarIntrusionCount} ear pts</b></div>
        ${t.eyeCorneaVsCentralLidMm != null ? `<div class="ad-metric"><span>Cornea Side Depth</span><b>${t.eyeCorneaVsCentralLidMm >= 0 ? '+' : ''}${t.eyeCorneaVsCentralLidMm.toFixed(2)} mm vs lid</b></div>` : ''}
        <div class="ad-metric"><span>Forehead Profile Smooth</span><b>${t.foreheadProfileBumpMm.toFixed(2)} mm residual</b></div>
      </div>` : ''}
      ${iterLines}
      ${defLines}
    `;
  }

  private async runAgenticPass(
    doc: PlajahCharacterDoc,
    measurement: MultiViewCharacterMeasurement,
    maxIterations = 4,
  ): Promise<CharacterAccuracyReport | null> {
    if (!this.host.captureRenderedViews || !this.lastPanels.length) return null;
    if (this.host.getAgenticRigState && this.host.applyAgenticRigState && this.host.collectRigTelemetry) {
      const rep = await runRecursiveAgenticRigLoop({
        adapter: {
          getDoc: () => this.host.doc(),
          getState: () => this.host.getAgenticRigState!(),
          applyState: (next) => this.host.applyAgenticRigState!(next),
          captureViews: (roles) => this.host.captureRenderedViews!(roles),
          collectTelemetry: () => this.host.collectRigTelemetry!(),
          onProgress: (msg) => {
            this.captureStatus = msg;
            this.host.onChange();
          },
        },
        referencePanels: this.lastPanels,
        measurement,
        hasProjectedHeadTexture: this.lastProjectedHead,
        lessonStore: this.lessonStore,
        maxIterations,
        targetPct: ACCURACY_TARGET_PCT,
      });
      this.lastAgenticReport = rep;
      void saveRigLessonStore(this.lessonStore).catch(() => {});
      return rep.finalAccuracy;
    }
    const roles = [...new Set(this.lastPanels.map((p) => p.role).filter((r) => r !== 'unknown' && r !== 'flatLay'))];
    const renderedViews = await this.host.captureRenderedViews(roles);
    return evaluateCharacterAccuracy({
      doc,
      referencePanels: this.lastPanels,
      measurement,
      renderedViews,
      hasProjectedHeadTexture: this.lastProjectedHead,
      targetPct: ACCURACY_TARGET_PCT,
    });
  }

  private accuracySummaryHtml(d: PlajahCharacterDoc): string {
    const acc = this.lastAccuracy ?? d.accuracy;
    if (!acc) return '';
    const diagHtml = acc.diagnostics.slice(0, 3)
      .map((dg) => `<div class="ad-note"><b>${dg.severity === 'blocker' ? 'Blocker' : 'Note'} (${esc(dg.area)}):</b> ${esc(dg.message)} <i>${esc(dg.remediation)}</i></div>`)
      .join('');
    return `
      <div class="ad-eyebrow">Reference match (${acc.overallPct.toFixed(1)}% / ${acc.targetPct}% · ${acc.passesGate ? 'PASS' : 'BELOW GATE'})</div>
      <div class="ad-card-stack">
        <div class="ad-note">${acc.viewsVerified.length ? 'Rendered views: ' + esc(acc.viewsVerified.join(', ')) : 'Estimate only. No views verified.'}</div>
          ${this.firstPass?`<div class="ad-note">First render · ${this.firstPass.overallPct.toFixed(1)}% reference match. ${firstPassLabel(this.firstPass)}</div>`:''}
          ${acc.faceIdentityPct == null ? '<div class="ad-note">Face identity unmeasured. Visual scores do not establish likeness.</div>' : ''}
        ${(this.lastAccuracy?.perView ?? []).map(view => '<div class="ad-metric"><span>' + esc(view.role) + ' match</span><b>' + view.compositePct.toFixed(1) + '%</b></div>').join('')}
        ${(this.lastAccuracy?.perView ?? []).filter(v=>v.overlay).sort((a,b)=>a.silhouetteIoU-b.silhouetteIoU).map((v,i)=>{
          const o=v.overlay!;
          const hint=o.worstBand<0?'No outline difference at this scale.':'Largest mismatch lies '+(o.worstBand*12.5)+'–'+((o.worstBand+1)*12.5)+'% down the image.';
          return `<details ${i===0?'open':''}>
            <summary style="cursor:pointer">${esc(v.role)} · ${v.silhouetteIoU.toFixed(1)}% silhouette overlap</summary>
            <div style="display:flex;gap:14px;align-items:center;padding:10px;background:#141422;border-radius:10px">
              <svg viewBox="0 0 96 192" width="96" height="192" style="flex-shrink:0" role="img" aria-label="Aligned reference and render comparison" shape-rendering="crispEdges">
                <path fill="#777c91" d="${esc(o.overlap)}"/><path fill="#58dbec" d="${esc(o.missing)}"/><path fill="#ff9972" d="${esc(o.excess)}"/>
                ${o.worstBand<0?'':'<rect x="1" width="94" y="'+o.worstBand*24+'" height="24" fill="none" stroke="#fff" stroke-dasharray="3 3"/>'}
              </svg>
              <div style="font-size:12px;line-height:1.6">
                <div style="color:#58dbec">Reference only</div>
                <div style="color:#ff9972">Model only</div>
                <div style="color:#c0c6db">Gray · overlap</div>
                <p>${hint}</p>
                <div>Check pose, hair and clothing before changing body shape.</div>
              </div>
            </div>
          </details>`;
        }).join('')}
        <div class="ad-metric"><span>Silhouette IoU</span><b>${acc.silhouettePct.toFixed(1)}%</b></div>
        <div class="ad-metric"><span>Proportions (32-slice)</span><b>${acc.proportionPct.toFixed(1)}%</b></div>
        <div class="ad-metric"><span>Lab Color Match</span><b>${acc.colorPct.toFixed(1)}%</b></div>
        ${acc.appearanceSsimPct != null ? `<div class="ad-metric"><span>Masked SSIM</span><b>${acc.appearanceSsimPct.toFixed(1)}%</b></div>` : ''}
        ${acc.faceIdentityPct != null ? `<div class="ad-metric"><span>Face Identity Recall</span><b>${acc.faceIdentityPct.toFixed(1)}%</b></div>` : ''}
        ${acc.videoExpressionPct != null ? `<div class="ad-metric"><span>Video Expressions</span><b>${acc.videoExpressionPct.toFixed(1)}%</b></div>` : ''}
      </div>
      ${diagHtml}
    `;
  }

  // ── 2. PLAJAH BUILD FASHION & CLOTH EXTENSION (EMBEDDED INSIDE OUTFIT TAB) ───────────────────────────────────

  buildFashionSectionHtml(): string {
    const d = this.host.doc();
    const activeIds = new Set(d.wardrobe.garments.map((g) => g.buildTemplateId).filter(Boolean));
    const primaryGarment = d.wardrobe.garments[0];
    const activeFabric = primaryGarment?.fabricId ?? 'linen';

    return `
      <div class="ad-eyebrow">Plajah Build Fashion & Sewing Patterns (XPBD Cloth)</div>
      <div class="ad-chips">
        ${BUILD_APPAREL_TEMPLATES.map((tpl) =>
          chip(`data-h-build-tpl="${tpl.id}"`, tpl.name, activeIds.has(tpl.id)),
        ).join('')}
      </div>

      <div class="ad-eyebrow">Physical Fabric Library (KES Bending & GSM)</div>
      <div class="ad-chips">
        ${BUILD_FABRICS.map((f) =>
          chip(`data-h-build-fab="${f.id}"`, `${f.name.split(' ')[0]} · ${f.gsm}g`, activeFabric === f.id, f.colour),
        ).join('')}
      </div>

      <div class="ad-chips" style="margin-top:10px">
        <button class="ad-chip" data-h-drape-now aria-pressed="true" ${this.draping ? 'disabled' : ''}>${this.draping ? 'Simulating XPBD Cloth…' : `Draft & Mount on Body (${d.wardrobe.garments.length} pcs)`}</button>
        ${this.clothMounted ? '<button class="ad-chip" data-h-drape-clear>Remove Mounted Cloth</button>' : ''}
      </div>
      ${this.drapeSummary ? `<div class="ad-note">${esc(this.drapeSummary)}</div>` : '<div class="ad-note"><b>One cloth engine:</b> Patterns &amp; fabrics come directly from Plajah Build (<code>services/soft/drape</code>), settle via WebGPU/CPU XPBD, and skin-transfer onto this character\'s skeleton.</div>'}

      <div class="ad-eyebrow">Character Forge Historical / Game Kits (Era Clash 3D)</div>
      <div class="ad-chips">
        ${FORGE_KITS.map((k) =>
          chip(`data-h-forge-kit="${k.id}"`, k.label, (d.wardrobe.forgeKitPreset ?? '') === k.id),
        ).join('')}
      </div>
    `;
  }

  // ── 2B. STORY, LORE, WRITER NOTEBOOK & NPC INTERACTION BRAIN TAB ─────────────────────────────────────────────

  storyHtml(): { title: string; subtitle: string; body: string } {
    const d = this.host.doc();
    const s = ensureStoryProfile(d);
    const p = d.personality;
    const npc = s.npcBehavior;
    const dir = deriveRigDirectivesFromStory(d);
    const CAST_TIERS: Array<[CharacterCastTier, string]> = [
      ['hero', 'Hero / Lead'],
      ['supporting', 'Supporting'],
      ['npc', 'Game NPC'],
      ['background', 'Background / Crowd'],
    ];
    const ROUTINES: Array<[NpcRoutineId, string]> = [
      ['work_station', 'Work Station'],
      ['tend_shop', 'Tend Shop / Stall'],
      ['patrol', 'Patrol Route'],
      ['guard', 'Guard Post'],
      ['commute', 'City Commute'],
      ['socialize', 'Socialize / Lounge'],
      ['spectate', 'Spectate Event'],
      ['wander', 'Free Wander'],
    ];
    const ATTITUDES: Array<[NpcSocialAttitude, string]> = [
      ['friendly', 'Friendly'],
      ['neutral', 'Neutral'],
      ['curious', 'Curious'],
      ['guarded', 'Guarded'],
      ['gruff', 'Gruff / Blunt'],
      ['nervous', 'Nervous / Wary'],
    ];
    const GAITS: Array<[GaitStyleId, string]> = [
      ['natural', 'Natural Human'],
      ['confident_stride', 'Confident Stride'],
      ['athletic', 'Athletic Brisk'],
      ['casual_relaxed', 'Casual Relaxed'],
      ['guarded_cautious', 'Guarded / Cautious'],
    ];
    const NOTE_KINDS: Array<[CharacterNoteKind, string]> = [
      ['backstory', 'Backstory'],
      ['appearance', 'Appearance'],
      ['voice_note', 'Voice Note'],
      ['acting_note', 'Acting Note'],
      ['dialogue', 'Dialogue Idea'],
      ['scene_idea', 'Scene Idea'],
    ];
    const NPC_EVENTS: Array<[NpcInteractionEvent, string]> = [
      ['player_approach', 'Approach'],
      ['player_greet', 'Greet'],
      ['player_bump', 'Bump'],
      ['combat_or_danger', 'Danger'],
      ['ask_lore', 'Ask Lore'],
      ['idle_ambient', 'Idle Bark'],
    ];

    return {
      title: 'Story, Lore & NPC Brain',
      subtitle: 'Connect character writing, world lore, writer notebook, acting training, and in-game NPC base interactions directly to the 3D rig.',
      body: `
        <div class="ad-eyebrow">Cast Tier (Hero ↔ Background / Game NPC)</div>
        <div class="ad-chips">
          ${CAST_TIERS.map(([id, label]) => chip(`data-h-cast-tier="${id}"`, label, s.castTier === id)).join('')}
        </div>

        <div class="ad-eyebrow">Quick-Start NPC &amp; Background Character Archetypes (1-Click)</div>
        <div class="ad-chips">
          ${NPC_ARCHETYPE_PRESETS.map((pr) =>
            chip(`data-h-npc-preset="${pr.id}"`, pr.label, p.archetype === pr.label),
          ).join('')}
        </div>

        <div class="ad-eyebrow">Story-to-Rig Intelligence &amp; Acting Trainer</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>Inferred Direction</span><b>${esc(dir.summary)}</b></div>
          <div class="ad-metric"><span>Posture &amp; Movement</span><b>Poise ${dir.idlePoise >= 0 ? '+' : ''}${Math.round(dir.idlePoise * 100)}% · Open ${dir.idleOpenness >= 0 ? '+' : ''}${Math.round(dir.idleOpenness * 100)}% · ${esc(dir.gaitStyle.replace(/_/g, ' '))}</b></div>
          <div class="ad-metric"><span>Voice Casting Hint</span><b>${esc(dir.voiceHint.recommendedKokoroId)} · ${dir.voiceHint.rate.toFixed(2)}× · ${dir.voiceHint.pitch >= 0 ? '+' : ''}${dir.voiceHint.pitch.toFixed(1)} st</b></div>
        </div>
        <div class="ad-chips" style="margin-top:8px">
          <button type="button" class="ad-chip" data-h-story-apply-rig aria-pressed="true">Apply Lore to Acting, Gait &amp; Voice</button>
          <button type="button" class="ad-chip" data-h-train-acting-save>Train &amp; Save Current Acting Preset</button>
        </div>
        ${s.trainedActingPresets.length ? `
          <div class="ad-eyebrow">Trained Acting Presets on ${esc(d.name)} (${s.trainedActingPresets.length})</div>
          <div class="ad-card-stack">
            ${s.trainedActingPresets.map((tp) => `
              <div class="ad-cue-card">
                <header><strong>${esc(tp.name)}</strong><small>${esc(tp.surfaceEmotion.replace(/_/g, ' '))}${tp.subtextEmotion ? ` / ${esc(tp.subtextEmotion.replace(/_/g, ' '))}` : ''}</small></header>
                <p>${esc(tp.note || tp.sampleLine)}</p>
                <div class="ad-chips">
                  <button type="button" class="ad-chip" data-h-train-acting-apply="${esc(tp.id)}">Perform on Rig</button>
                  <button type="button" class="ad-chip" data-h-train-acting-del="${esc(tp.id)}">Remove</button>
                </div>
              </div>
            `).join('')}
          </div>
        ` : ''}

        <div class="ad-eyebrow">In-Game NPC &amp; Background Base Interactions (Zero-LLM Runtime)</div>
        <div class="ad-chips">
          ${chip('data-h-npc-enabled="1"', npc.enabled ? 'Game NPC Interactions: ON' : 'Game NPC Interactions: OFF', npc.enabled)}
        </div>
        <div class="ad-field-row" style="margin-top:8px">
          <label class="ad-field" style="margin-top:0"><span>Daily Routine</span>
            <select class="ad-select" data-h-npc-select="routine">
              ${ROUTINES.map(([id, label]) => `<option value="${id}" ${npc.routine === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}
            </select>
          </label>
          <label class="ad-field" style="margin-top:0"><span>Social Attitude</span>
            <select class="ad-select" data-h-npc-select="socialAttitude">
              ${ATTITUDES.map(([id, label]) => `<option value="${id}" ${npc.socialAttitude === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}
            </select>
          </label>
        </div>
        <label class="ad-field"><span>Natural Movement / Walk Style</span>
          <select class="ad-select" data-h-story-select="preferredGaitStyle">
            ${GAITS.map(([id, label]) => `<option value="${id}" ${s.preferredGaitStyle === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}
          </select>
        </label>
        ${sliderRow('NPC Talkativeness', 'data-h-npc-slider="talkativeness"', 0, 1, 0.05, npc.talkativeness, `${Math.round(npc.talkativeness * 100)}%`)}
        ${sliderRow('NPC Reactivity (Bumps / Danger / Greetings)', 'data-h-npc-slider="reactivity"', 0, 1, 0.05, npc.reactivity, `${Math.round(npc.reactivity * 100)}%`)}
        <label class="ad-field"><span>Known World Rumors / Topics (semicolon-separated)</span>
          <input type="text" data-h-npc-topics value="${esc(npc.topics.join('; '))}" placeholder="District rumors; local landmarks; faction news"/>
        </label>
        <div class="ad-eyebrow">Test Live In-Game NPC Reaction on 3D Rig</div>
        <div class="ad-chips">
          ${NPC_EVENTS.map(([ev, label]) => `<button type="button" class="ad-chip" data-h-npc-sim="${ev}">${esc(label)}</button>`).join('')}
        </div>
        ${this.lastNpcResponse ? `
          <div class="ad-note" style="margin-top:8px">
            <b>${esc(this.lastNpcResponse.event.replace(/_/g, ' ').toUpperCase())}</b> → <em>${esc(this.lastNpcResponse.emotion.replace(/_/g, ' '))}</em> · gaze ${esc(this.lastNpcResponse.gaze.replace(/_/g, ' '))} · ${esc(this.lastNpcResponse.gestureStyle.replace(/_/g, ' '))}<br/>
            "${esc(this.lastNpcResponse.line)}"
          </div>
        ` : '<div class="ad-note">Click any trigger above to test how this character reacts in-game (Apex, Era Clash, Ravencrest, Rift Realm) from their story &amp; traits alone.</div>'}

        ${this.crowdStudioHtml(true)}

        <div class="ad-eyebrow">Connected Story Bible &amp; World Lore</div>
        <div class="ad-field-row">
          <label class="ad-field" style="margin-top:0"><span>World / Project</span><input type="text" data-h-story-text="worldName" value="${esc(s.worldName)}"/></label>
          <label class="ad-field" style="margin-top:0"><span>Faction / Crew</span><input type="text" data-h-story-text="faction" value="${esc(s.faction)}"/></label>
        </div>
        <div class="ad-field-row">
          <label class="ad-field" style="margin-top:0"><span>Occupation / Role</span><input type="text" data-h-story-text="occupation" value="${esc(s.occupation)}"/></label>
          <label class="ad-field" style="margin-top:0"><span>Home Zone / Location</span><input type="text" data-h-story-text="homeLocation" value="${esc(s.homeLocation)}"/></label>
        </div>
        <label class="ad-field"><span>Core Desire (Want)</span><input type="text" data-h-story-text="want" value="${esc(s.want)}"/></label>
        <label class="ad-field"><span>Inner Need</span><input type="text" data-h-story-text="need" value="${esc(s.need)}"/></label>
        <label class="ad-field"><span>Core Fear / Vulnerability</span><input type="text" data-h-story-text="fear" value="${esc(s.fear)}"/></label>
        <label class="ad-field"><span>Backstory &amp; World Lore</span><textarea rows="3" data-h-ptext="lore">${esc(p.lore)}</textarea></label>

        <div class="ad-eyebrow">Character Relationships (${s.relationships.length})</div>
        <div class="ad-field-row">
          <label class="ad-field" style="margin-top:0"><span>Character Name</span><input type="text" data-h-rel-draft="name" value="${esc(this.relDraftName)}" placeholder="e.g. Rhea Castellanos"/></label>
          <label class="ad-field" style="margin-top:0"><span>Bond Kind</span><input type="text" data-h-rel-draft="kind" value="${esc(this.relDraftKind)}" placeholder="Rival / Ally / Mentor"/></label>
        </div>
        <label class="ad-field"><span>Dynamic</span><input type="text" data-h-rel-draft="dynamic" value="${esc(this.relDraftDynamic)}" placeholder="Friendly competition on the street circuit"/></label>
        <div class="ad-chips" style="margin-top:6px">
          <button type="button" class="ad-chip" data-h-rel-add>Add Relationship</button>
        </div>
        ${s.relationships.length ? `<div class="ad-card-stack" style="margin-top:8px">${s.relationships.map((r, i) => `
          <div class="ad-metric"><span><b>${esc(r.withName)}</b> (${esc(r.kind)}) — ${esc(r.dynamic)}</span><button type="button" class="ad-chip" data-h-rel-del="${i}">×</button></div>
        `).join('')}</div>` : ''}

        <div class="ad-eyebrow">Character Writer's Notebook (${s.notebook.length} Notes · Embedded in Rig)</div>
        <div class="ad-field-row">
          <label class="ad-field" style="margin-top:0"><span>Note Category</span>
            <select class="ad-select" data-h-note-kind>
              ${NOTE_KINDS.map(([k, l]) => `<option value="${k}" ${this.noteDraftKind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}
            </select>
          </label>
          <label class="ad-field" style="margin-top:0"><span>Note Title</span>
            <input type="text" data-h-note-title value="${esc(this.noteDraftTitle)}" placeholder="e.g. Act 1 speech rhythm"/>
          </label>
        </div>
        <label class="ad-field"><span>Write Character Development Note</span>
          <textarea rows="2" data-h-note-body placeholder="Capture story ideas, voice mannerisms, visual locks, or scene lines…">${esc(this.noteDraftBody)}</textarea>
        </label>
        <div class="ad-chips" style="margin-top:6px">
          <button type="button" class="ad-chip" data-h-note-add aria-pressed="true">Save Note to Character</button>
          <button type="button" class="ad-chip" data-h-story-sync-notebook>Sync to Plajah Notebook</button>
          <button type="button" class="ad-chip" data-h-story-export-world>Export World Hub JSON</button>
        </div>
        ${this.storySyncNote ? `<div class="ad-note">${esc(this.storySyncNote)}</div>` : ''}
        <div class="ad-card-stack" style="margin-top:8px">
          ${s.notebook.map((n) => `
            <div class="ad-note-card${n.pinned ? ' pinned' : ''}">
              <header><strong>${esc(n.title)}</strong><small>${esc(n.kind.replace(/_/g, ' '))}${n.pinned ? ' · PINNED' : ''}</small></header>
              <p>${esc(n.body)}</p>
              <div class="ad-chips">
                <button type="button" class="ad-chip" data-h-note-pin="${esc(n.id)}" aria-pressed="${Boolean(n.pinned)}">${n.pinned ? 'Unpin' : 'Pin to Prompt'}</button>
                <button type="button" class="ad-chip" data-h-note-del="${esc(n.id)}">Delete</button>
              </div>
            </div>
          `).join('')}
        </div>
      `,
    };
  }

  // ── 3. VOICE & PERSONALITY TAB ───────────────────────────────────────────────────────────────────────────────

  voiceHtml(): { title: string; subtitle: string; body: string } {
    const d = this.host.doc();
    const v = d.voice;
    const p = d.personality;
    const plan = this.plan();
    const promptPreview = buildHolisticSystemPrompt(d);
    const actingFrame = this.lastActingFrame;
    const previewFrame = actingFrame
      ? {
          timeSec: actingFrame.timeSec,
          dominantEmotion: actingFrame.dominantEmotion,
          vad: actingFrame.vad,
          faceChannels: actingFrame.arkit,
          headPose: actingFrame.headPose,
          bodyActing: actingFrame.bodyActing,
          audioProsody: actingFrame.audioProsody,
          blinkRateHz: actingFrame.blinkRateHz,
          activeCue: actingFrame.activeCue,
        }
      : this.currentEmotionalFrame(performance.now() * 0.001, 0)
        ?? blendEmotions(
          this.secondaryEmotion && this.secondaryEmotion !== this.primaryEmotion
            ? [{ emotion: this.primaryEmotion, weight: 1 - this.secondaryBlend }, { emotion: this.secondaryEmotion, weight: this.secondaryBlend }]
            : [{ emotion: this.primaryEmotion, weight: 1 }],
          { intensity: this.emotionIntensity },
        );
    const adCfg = this.actingDirector.config;
    const activeSceneId = this.actingDirector.getActiveSceneId();
    const filteredVideos = STUDIO_REFERENCE_VIDEOS.filter((sv) => sv.category === this.studioCategory);
    const curVideo = filteredVideos.find((sv) => sv.id === this.selectedStudioVideoId) ?? filteredVideos[0] ?? STUDIO_REFERENCE_VIDEOS[0];
    const actingClipsCount = STUDIO_REFERENCE_VIDEOS.filter((x) => x.category === 'acting_emotion').length;
    const walkClipsCount = STUDIO_REFERENCE_VIDEOS.filter((x) => x.category === 'walk_gait').length;
    const turnClipsCount = STUDIO_REFERENCE_VIDEOS.filter((x) => x.category === 'turntable_360').length;
    const capturedMatch = this.performanceDataset.clips.find((c) => c.sourceFile === curVideo?.file);

    return {
      title: 'Voice & Emotion',
      subtitle: 'Plajah Emotional Performance Engine, studio acting/gait motion dataset (48 clips), voice cloning, and full-duplex speech.',
      body: `
        <div class="ad-eyebrow">MetaHuman Acting Director &amp; Emotional Performance Engine</div>
        <div class="ad-chips">
          ${chip('data-h-em-toggle="1"', this.emotionEngineActive ? 'Acting Engine: LIVE ON 3D RIG' : 'Enable Acting Engine on 3D Rig', this.emotionEngineActive)}
          <button class="ad-chip" data-h-em-micro>Flash Micro-Expr (&lt;180ms)</button>
          <button class="ad-chip" data-h-em-breath>Pre-Speech Breath</button>
          <button class="ad-chip" data-h-em-apply-prosody>Sync Prosody</button>
          <button class="ad-chip" data-h-voice-test aria-pressed="true">Speak Line</button>
        </div>
        <div class="ad-eyebrow">Dramatic Acting Reels (Subtext + Gaze + Micro-Leaks)</div>
        <div class="ad-chips">
          ${DRAMATIC_ACTING_SCENES.map((sc) =>
            chip(`data-h-acting-scene="${sc.id}"`, sc.name, activeSceneId === sc.id),
          ).join('')}
          ${activeSceneId ? '<button class="ad-chip" data-h-acting-scene-stop>Stop Scene</button>' : ''}
        </div>
        <div class="ad-eyebrow">Surface Emotion &amp; Hidden Subtext Mask</div>
        <div class="ad-chips" style="margin-top:4px">
          ${EMOTION_LIST.map((em) =>
            chip(`data-h-em="${em.id}"`, em.label, adCfg.surfaceEmotion === em.id && !activeSceneId && !this.activeTimelineId, em.color),
          ).join('')}
        </div>
        <div class="ad-field-row" style="margin-top:8px">
          <label class="ad-field" style="margin-top:0"><span>Hidden Subtext Emotion</span>
            <select class="ad-select" data-h-em-subtext>
              <option value="" ${!adCfg.subtextEmotion ? 'selected' : ''}>None (Open expression)</option>
              ${EMOTION_LIST.map((em) => `<option value="${em.id}" ${adCfg.subtextEmotion === em.id ? 'selected' : ''}>${esc(em.label)}</option>`).join('')}
            </select>
          </label>
          <label class="ad-field" style="margin-top:0"><span>Acting Timeline Arc</span>
            <select class="ad-select" data-h-em-timeline>
              <option value="" ${!this.activeTimelineId ? 'selected' : ''}>Manual / Scene Director</option>
              ${PERFORMANCE_TIMELINES.map((tl) => `<option value="${tl.id}" ${this.activeTimelineId === tl.id ? 'selected' : ''}>${esc(tl.name)}</option>`).join('')}
              ${this.performanceDataset.clips.map((c) => `<option value="${c.id}" ${this.activeTimelineId === c.id ? 'selected' : ''}>Dataset: ${esc(c.title)}</option>`).join('')}
            </select>
          </label>
        </div>
        ${adCfg.subtextEmotion ? sliderRow('Emotional Suppression Mask (Triggers <180ms Leaks)', 'data-h-emslider="suppression"', 0, 0.95, 0.05, adCfg.suppression, `${Math.round(adCfg.suppression * 100)}%`) : ''}
        ${sliderRow('Acting Intensity', 'data-h-emslider="intensity"', 0.1, 1.4, 0.05, this.emotionIntensity, `${Math.round(this.emotionIntensity * 100)}%`)}
        ${sliderRow('Bilateral Facial Asymmetry', 'data-h-emslider="asymmetry"', -0.20, 0.20, 0.02, adCfg.asymmetryBias, `${adCfg.asymmetryBias >= 0 ? '+' : ''}${Math.round(adCfg.asymmetryBias * 100)}%`)}
        <div class="ad-eyebrow">Social Gaze &amp; Eye-Contact Behavior</div>
        <div class="ad-chips">
          ${GAZE_BEHAVIORS.map((gb) =>
            chip(`data-h-em-gaze="${gb.id}"`, gb.label, adCfg.gazeBehavior === gb.id),
          ).join('')}
        </div>
        <div class="ad-card-stack" style="margin-top:8px">
          <div class="ad-metric"><span>Active Acting Cue</span><b>${esc(previewFrame.activeCue ?? EMOTION_PRESETS[previewFrame.dominantEmotion].label)}</b></div>
          <div class="ad-metric"><span>VAD Momentum</span><b>V ${previewFrame.vad.valence >= 0 ? '+' : ''}${previewFrame.vad.valence.toFixed(2)} · A ${previewFrame.vad.arousal.toFixed(2)} · D ${previewFrame.vad.dominance.toFixed(2)}</b></div>
          <div class="ad-metric"><span>Pupil &amp; Micro-Expr</span><b>Pupil ×${(actingFrame?.pupilScale ?? 1.0).toFixed(2)} · ${actingFrame?.microLeakActive ? `LEAK (${EMOTION_PRESETS[actingFrame.microLeakEmotion!].label})` : adCfg.subtextEmotion && adCfg.suppression >= 0.4 ? 'Leak Armed' : 'Clear'} · ${previewFrame.blinkRateHz.toFixed(2)} blink/s</b></div>
          <div class="ad-metric"><span>Synchronized Voice Prosody</span><b>${previewFrame.audioProsody.pitchShiftSemitones >= 0 ? '+' : ''}${previewFrame.audioProsody.pitchShiftSemitones} st · ${previewFrame.audioProsody.speakingRate}× · pause ${previewFrame.audioProsody.pauseCadenceMs}ms</b></div>
          <div class="ad-metric"><span>Body &amp; Breath Acting</span><b>${esc(previewFrame.bodyActing.gestureStyle.replace(/_/g, ' '))} · ${Math.round(previewFrame.bodyActing.gestureIntensity * 100)}% · Shldr ${Math.round(previewFrame.bodyActing.shoulderTension * 100)}%</b></div>
        </div>
        <div class="ad-note"><b>Audio Delivery Directive:</b> ${esc(previewFrame.audioProsody.stylePrompt)}</div>

        <div class="ad-eyebrow">Voice Studio: Model Casting Lab &amp; Mic Line-Recording Booth</div>
        <div class="ad-chips">
          ${VOICE_MODEL_CASTING_PRESETS.map((vp) =>
            chip(`data-h-voice-preset="${vp.id}"`, vp.label, v.voiceDesignPrompt === vp.designPrompt),
          ).join('')}
        </div>
        <div class="ad-field-row" style="margin-top:8px">
          <label class="ad-field" style="margin-top:0"><span>Local TTS Model Endpoint (Optional)</span>
            <input type="text" data-h-voice-endpoint value="${esc(this.voiceStudio.localTtsEndpoint)}" placeholder="e.g. http://127.0.0.1:8880/v1/audio/speech"/>
          </label>
          <label class="ad-field" style="margin-top:0"><span>Live Mic VoiceFX Sculpt</span>
            <select class="ad-select" data-h-voice-fx>
              ${VOICE_EFFECTS.map((fx) => `<option value="${fx.id}" ${this.voiceStudio.voiceFxPreset === fx.id ? 'selected' : ''}>${esc(fx.label)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="ad-vu-meter" title="Live Mic Recording Level"><i id="ad-voice-vu-bar" style="width:${Math.min(100, Math.round(this.voiceStudio.vuLevel * 145))}%"></i></div>
        <div class="ad-note" style="margin-top:6px">${esc(this.voiceStudioStatus)}</div>

        <div class="ad-eyebrow">Script-to-Booth Line Cue Sheet (Synced with Story · Record or Model-Audition)</div>
        <div class="ad-card-stack">
          ${this.getActiveScriptCues(d).map((cue) => {
            const isRec = this.voiceStudio.isRecording && this.voiceStudio.recordingCueId === cue.id;
            return `
              <div class="ad-cue-card">
                <header><strong>${esc(cue.label)}</strong><small>${esc(cue.emotion.replace(/_/g, ' '))}</small></header>
                <p>"${esc(cue.text)}"</p>
                <div class="ad-chips">
                  <button type="button" class="ad-chip" data-h-cue-audition="${esc(cue.id)}">Audition (Model)</button>
                  <button type="button" class="ad-chip${isRec ? ' ad-chip--rec' : ''}" data-h-cue-record="${esc(cue.id)}" aria-pressed="${isRec}">${isRec ? 'Stop &amp; Bake Lip-Sync' : 'Record Mic Line'}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
        <div class="ad-field-row" style="margin-top:8px">
          <label class="ad-field" style="margin-top:0"><span>Add Script Line Label</span>
            <input type="text" data-h-cue-new-label value="${esc(this.newCueLabel)}" placeholder="e.g. Victory Callout"/>
          </label>
          <label class="ad-field" style="margin-top:0"><span>Delivery Emotion</span>
            <select class="ad-select" data-h-cue-new-emotion>
              ${EMOTION_LIST.map((em) => `<option value="${em.id}" ${this.newCueEmotion === em.id ? 'selected' : ''}>${esc(em.label)}</option>`).join('')}
            </select>
          </label>
        </div>
        <label class="ad-field"><span>Script Dialogue Text</span>
          <textarea rows="2" data-h-cue-new-text placeholder="Write a line for this character to audition or record into the booth…">${esc(this.newCueText)}</textarea>
        </label>
        <div class="ad-chips" style="margin-top:6px">
          <button type="button" class="ad-chip" data-h-cue-add>Add Line to Cue Sheet</button>
          ${this.voiceStudio.activeTakeId ? '<button type="button" class="ad-chip" data-h-take-stop>Stop Active Playback</button>' : ''}
        </div>
        ${this.voiceStudio.takes.length ? `
          <div class="ad-eyebrow">Recorded &amp; Auditioned Takes (${this.voiceStudio.takes.length} · 100 Hz Formant Lip-Sync)</div>
          <div class="ad-card-stack">
            ${this.voiceStudio.takes.slice(0, 12).map((tk) => {
              const playing = this.voiceStudio.activeTakeId === tk.meta.id;
              return `
                <div class="ad-cue-card">
                  <header><strong>${tk.meta.isHero ? '★ ' : ''}${esc(tk.meta.label)}</strong><small>${tk.meta.source === 'mic_record' ? 'MIC TAKE' : 'MODEL'} · ${tk.meta.durationSec.toFixed(1)}s</small></header>
                  <p>"${esc(tk.meta.text.slice(0, 120))}${tk.meta.text.length > 120 ? '…' : ''}"</p>
                  <div class="ad-chips">
                    <button type="button" class="ad-chip" data-h-take-play="${esc(tk.meta.id)}" aria-pressed="${playing}">${playing ? 'Stop' : 'Play on 3D Rig'}</button>
                    <button type="button" class="ad-chip" data-h-take-hero="${esc(tk.meta.id)}" aria-pressed="${Boolean(tk.meta.isHero)}">Hero Take</button>
                    ${tk.audioUrl ? `<button type="button" class="ad-chip" data-h-take-clone="${esc(tk.meta.id)}">Use as Clone Ref</button>` : ''}
                    <button type="button" class="ad-chip" data-h-take-del="${esc(tk.meta.id)}">Delete</button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}

        <div class="ad-eyebrow">Studio Acting, Voice &amp; Motion Dataset (${STUDIO_REFERENCE_VIDEOS.length} Videos · ${this.performanceDataset.clips.length} Captured)</div>
        <div class="ad-chips">
          ${chip('data-h-vcat="acting_emotion"', `Acting & Voice (${actingClipsCount})`, this.studioCategory === 'acting_emotion')}
          ${chip('data-h-vcat="walk_gait"', `Walk Mocap (${walkClipsCount})`, this.studioCategory === 'walk_gait')}
          ${chip('data-h-vcat="turntable_360"', `360° Turntables (${turnClipsCount})`, this.studioCategory === 'turntable_360')}
        </div>
        <label class="ad-field"><span>Select Studio Study Clip</span>
          <select class="ad-select" data-h-studio-vid>
            ${filteredVideos.map((sv) => `<option value="${sv.id}" ${curVideo?.id === sv.id ? 'selected' : ''}>${esc(sv.title)}${sv.hasVoiceAudio ? ' 🔊' : ''}</option>`).join('')}
          </select>
        </label>
        ${curVideo ? `
          <div class="ad-studio-video-wrap">
            <video class="ad-studio-video" controls playsinline preload="metadata" src="/__rig-refs/${encodeURIComponent(curVideo.file)}"></video>
          </div>
          <div class="ad-chips" style="margin-top:8px">
            <button class="ad-chip" data-h-capture-video="${curVideo.id}" aria-pressed="${this.capturingStudioVideo}">${this.capturingStudioVideo ? 'Extracting Performance…' : 'Capture & Save to Dataset'}</button>
            ${capturedMatch ? `<button class="ad-chip" data-h-play-captured="${capturedMatch.id}" aria-pressed="${this.activeTimelineId === capturedMatch.id}">Play Captured on 3D Rig</button><button class="ad-chip" data-h-audition="${capturedMatch.id}">${this.audio&&this.timeline===capturedMatch.id?'Stop audio':'Preview with audio'}</button>` : ''}
            ${capturedMatch?.speech ? `<div class="ad-eyebrow">Dialogue timing</div>
            <textarea aria-label="English dialogue transcript" data-h-dialogue="${esc(capturedMatch.id)}" maxlength="6000" style="width:100%" placeholder="Paste spoken English in order">${esc(this.dialogueDrafts.get(capturedMatch.id)??capturedMatch.dialogue?.text??'')}</textarea>
            <button class="ad-chip" data-h-align="${esc(capturedMatch.id)}">Align dialogue</button>
            <button class="ad-chip" data-h-reset-dialogue="${esc(capturedMatch.id)}">Use audio only</button>
            <div class="ad-note">${capturedMatch.dialogue?.cues.length?capturedMatch.dialogue.cues.length+' estimated mouth cues':'Audio only'}</div>` : ''}
            ${curVideo.hasVoiceAudio ? `<button class="ad-chip" data-h-bind-voice="${curVideo.id}">Use Clip as Voice Clone Ref</button>` : ''}
          </div>
        ` : ''}
        <div class="ad-note">${esc(this.studioCaptureStatus)}${this.activeGaitMetrics ? `<br/><b>Active Gait Calibration:</b> cadence ${this.activeGaitMetrics.cadenceHz} steps/s · bounce ${Math.round(this.activeGaitMetrics.verticalBounce * 100)}% · sway ${Math.round(this.activeGaitMetrics.hipSway * 100)}%` : ''}</div>

        <div class="ad-eyebrow">Full-Duplex Interaction Mode</div>
        <div class="ad-chips">
          ${chip('data-h-vengine="cascade_local"', '8 GB Split-Chip Duplex', v.engine === 'cascade_local')}
          ${chip('data-h-vengine="personaplex_duplex"', 'NVIDIA PersonaPlex-7B (16GB+)', v.engine === 'personaplex_duplex')}
          ${chip('data-h-vengine="cloud_consent"', 'Cloud Consent', v.engine === 'cloud_consent')}
        </div>
        <div class="ad-note"><b>Active budget:</b> ${esc(plan.liveStageBudget.asr.model)} → ${esc(plan.liveStageBudget.brain.model)} → ${esc(plan.liveStageBudget.tts.model)} + ${esc(plan.liveStageBudget.faceDriver.model)} (~${plan.liveStageBudget.estimatedRtxVramGb} GB RTX).</div>

        <div class="ad-eyebrow">Voice Synthesis &amp; Zero-Shot Clone</div>
        <div class="ad-chips">
          ${(['chatterbox', 'qwen3_tts', 'kokoro', 'native'] as TtsProviderKind[]).map((id) =>
            chip(`data-h-tts="${id}"`, id === 'chatterbox' ? 'Chatterbox (Clone)' : id === 'qwen3_tts' ? 'Qwen3-TTS (Design)' : id === 'kokoro' ? 'Kokoro-82M (0 VRAM)' : 'Native WinUI', v.ttsProvider === id),
          ).join('')}
        </div>
        <div class="ad-chips" style="margin-top:8px">
          <label class="ad-chip ad-file">Upload 3–10s Voice Sample<input type="file" accept="audio/*" data-h-voice-sample hidden/></label>
          ${v.voicePromptAudioRef ? `<span class="ad-chip" aria-pressed="true">Ref: ${esc(v.voicePromptAudioRef.slice(0, 28))}</span>` : ''}
        </div>

        <div class="ad-eyebrow">Live Full-Duplex Booth (Mic VAD Barge-In + Audio2Face)</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>Duplex State</span><b>${esc(this.duplexState.toUpperCase())}${this.voiceSession.bargeInCount ? ` · ${this.voiceSession.bargeInCount} barge-in` : ''}</b></div>
        </div>
        <div class="ad-chips" style="margin-top:8px">
          <button class="ad-chip" data-h-duplex-toggle aria-pressed="${this.duplexState !== 'idle'}">${this.duplexState === 'idle' ? 'Start Live Duplex' : 'Stop Live Duplex'}</button>
          ${chip('data-h-mic-mirror="1"', this.voiceSession.micMirrorMode ? 'Mic Formant Mirror: ON' : 'Live Mic → Face Lip-Sync', this.voiceSession.micMirrorMode)}
          ${this.duplexState === 'speaking' ? '<button class="ad-chip" data-h-duplex-barge>Interrupt (Barge-In)</button>' : ''}
        </div>
        <div class="ad-field-row" style="margin-top:8px">
          <label class="ad-field" style="margin-top:0;grid-column:1 / -1"><span>Test Turn (Drives Persona + Live ARKit Face)</span>
            <input type="text" data-h-chat-draft placeholder="Ask your character something…" value="${esc(this.chatDraft)}"/>
          </label>
        </div>
        <div class="ad-chips" style="margin-top:6px">
          <button class="ad-chip" data-h-duplex-send>Send Utterance</button>
        </div>
        <div class="ad-note">${esc(this.duplexNote)}${this.duplexTurns.length ? `<br/><b>Last:</b> ${esc(this.duplexTurns[this.duplexTurns.length - 1].role)}: "${esc(this.duplexTurns[this.duplexTurns.length - 1].text.slice(0, 140))}"` : ''}</div>

        <div class="ad-eyebrow">Zero-VRAM Fallback Voice (Kokoro-82M)</div>
        <div class="ad-chips">
          ${KOKORO_VOICES.map((kv) => chip(`data-h-kokoro="${kv.id}"`, kv.name.split(' (')[0], v.kokoroFallbackId === kv.id)).join('')}
        </div>

        <label class="ad-field"><span>Voice Design Prompt (Timbre, Accent, Cadence)</span>
          <textarea rows="2" data-h-text="voiceDesignPrompt">${esc(v.voiceDesignPrompt)}</textarea>
        </label>

        ${sliderRow('Speaking Rate', 'data-h-vslider="rate"', 0.6, 1.5, 0.05, v.rate, `${v.rate.toFixed(2)}×`)}
        ${sliderRow('Pitch Shift', 'data-h-vslider="pitch"', -6, 6, 0.5, v.pitch, `${v.pitch >= 0 ? '+' : ''}${v.pitch.toFixed(1)} st`)}
        ${sliderRow('Emotion Exaggeration', 'data-h-vslider="emotionExaggeration"', 0, 1, 0.05, v.emotionExaggeration, `${Math.round(v.emotionExaggeration * 100)}%`)}
        ${sliderRow('Barge-In Latency Target', 'data-h-vslider="bargeInMs"', 80, 450, 10, v.bargeInMs, `${Math.round(v.bargeInMs)} ms`)}

        <div class="ad-eyebrow">Physical Foley Sound Rig (Auto-Bound to Wardrobe)</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>Footsteps</span><b>${esc(v.foley.footstepMaterial.replace(/_/g, ' '))}</b></div>
          <div class="ad-metric"><span>Cloth / Armour Rustle</span><b>${esc(v.foley.clothRustleProfile.replace(/_/g, ' '))}</b></div>
        </div>
        <div class="ad-chips" style="margin-top:8px">
          ${chip('data-h-foley-toggle="1"', this.host.foleyEnabled() ? 'Motion Foley Audio: ON' : 'Motion Foley Audio: MUTED', this.host.foleyEnabled())}
        </div>

        <div class="ad-eyebrow">Personality & Living Character Brain</div>
        <div class="ad-field-row">
          <label class="ad-field"><span>Archetype</span><input type="text" data-h-ptext="archetype" value="${esc(p.archetype)}"/></label>
          <label class="ad-field"><span>Pronouns</span><input type="text" data-h-ptext="pronouns" value="${esc(p.pronouns)}"/></label>
        </div>
        <label class="ad-field"><span>Greeting Line</span><input type="text" data-h-ptext="greeting" value="${esc(p.greeting)}"/></label>
        <label class="ad-field"><span>Bio & Lore</span><textarea rows="2" data-h-ptext="bio">${esc(p.bio)}</textarea></label>

        ${sliderRow('Warmth', 'data-h-trait="warmth"', 0, 1, 0.05, p.traits.warmth, `${Math.round(p.traits.warmth * 100)}%`)}
        ${sliderRow('Humor', 'data-h-trait="humor"', 0, 1, 0.05, p.traits.humor, `${Math.round(p.traits.humor * 100)}%`)}
        ${sliderRow('Directness', 'data-h-trait="directness"', 0, 1, 0.05, p.traits.directness, `${Math.round(p.traits.directness * 100)}%`)}
        ${sliderRow('Energy', 'data-h-trait="energy"', 0, 1, 0.05, p.traits.energy, `${Math.round(p.traits.energy * 100)}%`)}

        <div class="ad-chips" style="margin-top:10px">
          ${chip('data-h-toggle="accountEnabled"', p.accountEnabled ? 'Living AI Profile: ON (Violet)' : 'Living AI Profile: OFF', p.accountEnabled)}
        </div>
        <div class="ad-note"><b>Compiled Persona Prompt:</b> ${esc(promptPreview.slice(0, 260))}${promptPreview.length > 260 ? '…' : ''}</div>
      `,
    };
  }

  /** Compact blood-flow, exertion, sweat, vascularity, SSS, muscle flex & 3D internal organ X-Ray controls (shown in Skin + Rig tabs). */
  crowdStudioHtml(compact = false): string {
    const snap = this.host.getCrowdSnapshot?.() ?? null;
    const active = Boolean(snap?.active);
    const tel = snap?.telemetry ?? null;
    const bark = tel?.recentBark ?? this.lastCrowdBark;
    const counts = compact ? [40, 80, 160] : [40, 80, 160, 400];
    const events: Array<[CrowdWorldEventKind, string]> = [
      ['cheer_wave', 'Cheer Wave'],
      ['danger_panic', 'Panic Scatter'],
      ['rally_gather', 'Rally Around Hero'],
      ['player_bump', 'Bump'],
      ['calm_resume', 'Calm'],
    ];
    return `
      <div class="ad-eyebrow">Plajah Crowd Simulation Stack (Render · Argilla · Rig)</div>
      <div class="ad-chips">
        ${chip('data-h-crowd-toggle="1"', active ? `Live Crowd: ON (${snap?.count ?? this.crowdCount})` : 'Preview in Live Crowd', active)}
        ${chip('data-h-crowd-include="1"', this.crowdIncludeAuthored ? 'Include Authored Char: ON' : 'Include Authored Char: OFF', this.crowdIncludeAuthored)}
        ${!compact ? '<button type="button" class="ad-chip" data-h-export-crowd>Export .plajahcrowd.json</button>' : ''}
      </div>
      <div class="ad-field-row" style="margin-top:8px">
        <label class="ad-field" style="margin-top:0"><span>Formation Preset</span>
          <select class="ad-select" data-h-crowd-preset>
            ${CROWD_FORMATION_PRESETS.map((pr) => `<option value="${pr.id}" ${this.crowdPresetId === pr.id ? 'selected' : ''}>${esc(pr.label)}</option>`).join('')}
          </select>
        </label>
        <div class="ad-field" style="margin-top:0"><span>Crowd Density</span>
          <div class="ad-chips" style="margin-top:4px">
            ${counts.map((n) => chip(`data-h-crowd-count="${n}"`, `${n}`, this.crowdCount === n)).join('')}
          </div>
        </div>
      </div>
      <div class="ad-chips" style="margin-top:8px">
        ${events.map(([ev, label]) => chip(`data-h-crowd-event="${ev}"`, label, tel?.activeEvent === ev)).join('')}
      </div>
      ${active && tel ? `
        <div class="ad-card-stack" style="margin-top:8px">
          <div class="ad-metric"><span>Plajah Render Stage 4</span><b id="ad-crowd-stage4">${tel.visibleAgents}/${tel.totalAgents} vis · ${snap?.drawCalls ?? 9} draw calls · ${Math.round((snap?.gpuBufferBytes ?? 0) / 1024)} KB GPU</b></div>
          <div class="ad-metric"><span>4-Tier LOD &amp; Sim CPU</span><b id="ad-crowd-lod">T0:${tel.lodCounts[0]} · T1:${tel.lodCounts[1]} · T2:${tel.lodCounts[2]} · T3:${tel.lodCounts[3]} · ${tel.stepCpuMs.toFixed(2)} ms</b></div>
          ${!compact ? `<div class="ad-metric"><span>Behavior Breakdown</span><b id="ad-crowd-states">Walk ${tel.stateCounts.walk} · Run ${tel.stateCounts.run} · Cheer ${tel.stateCounts.cheer} · Flee ${tel.stateCounts.flee} · Idle ${tel.stateCounts.idle}</b></div>` : ''}
        </div>
      ` : '<div class="ad-note">Test your character inside a deterministic 40–400 agent crowd powered by the exact same engine shared across Plajah Render, Argilla 3D Scenes, and Plajah Games.</div>'}
      ${bark ? `<div class="ad-note" style="margin-top:6px"><b>${esc(bark.name)}</b> (<em>${esc(bark.emotion.replace(/_/g, ' '))}</em>): "${esc(bark.line)}"</div>` : ''}
    `;
  }

  physiologyQuickHtml(): string {
    const tel = this.host.getPhysiologyTelemetry?.();
    const bpm = Math.round(tel?.bpm ?? (62 + this.physExertion * 92));
    const xray = this.host.getXRayCutaway?.() ?? this.physXRay;
    const m = tel?.muscles;
    const peakPct = m ? Math.round(Math.max(m.bicepsL, m.bicepsR, m.deltoids, m.chestCore, m.quadsL, m.calves) * 100) : Math.round(this.physManualFlex * 100);
    const organMeta = tel?.organCount
      ? `${tel.organCount} 3D organs (${tel.isRuminant ? 'Heart · Lungs · Rumen · Liver · Ribs' : 'Heart · Lungs · Diaphragm · Liver · GI · Ribs'})`
      : 'Heart · Lungs · Diaphragm · Visceral Core';
    return `
      <div class="ad-eyebrow">Living Physiology, 3D Internal Organs &amp; Pose-Space Muscles</div>
      <div class="ad-card-stack">
        <div class="ad-metric"><span>Cardiovascular</span><b>${bpm} BPM${tel?.cardiacOutputLpm ? ` · ${tel.cardiacOutputLpm.toFixed(1)} L/min` : ''} · ${Math.round((tel?.effectiveExertion ?? this.physExertion) * 100)}% exertion</b></div>
        <div class="ad-metric"><span>Respiration &amp; Core</span><b>${Math.round(tel?.breathRateBpm ?? 14)} br/min · ${(tel?.coreTempC ?? 36.8).toFixed(1)}°C${tel?.activeAnimalName ? ` (${esc(tel.activeAnimalName)})` : ''}</b></div>
        <div class="ad-metric"><span>Internal Anatomy</span><b>${esc(organMeta)}</b></div>
        <div class="ad-metric"><span>Live Muscle Flex</span><b>${peakPct}% peak${m ? ` · Bi ${Math.round(Math.max(m.bicepsL, m.bicepsR) * 100)}% · Quad ${Math.round(Math.max(m.quadsL, m.quadsR) * 100)}%` : ''}</b></div>
      </div>
      <div class="ad-chips" style="margin-top:8px">
        ${chip('data-h-xray-toggle="1"', xray > 0.05 ? 'X-Ray Internal Organs: ON' : 'Inspect 3D Organs (X-Ray)', xray > 0.05)}
        ${chip('data-h-phys-auto="1"', this.physAutoLocomotion ? 'Auto-Sync Walk/Run/Emotion: ON' : 'Auto-Sync: Manual', this.physAutoLocomotion)}
        <button class="ad-chip" data-h-phys-preset="rest">Resting</button>
        <button class="ad-chip" data-h-phys-preset="warmup">Warm-Up</button>
        <button class="ad-chip" data-h-phys-preset="sprint">Peak Sprint</button>
        <button class="ad-chip" data-h-phys-preset="rage">Adrenaline</button>
        <button class="ad-chip" data-h-phys-preset="pale">Pale Shock</button>
      </div>
      ${sliderRow('Internal Organs X-Ray Cutaway', 'data-h-phys="xray"', 0, 0.85, 0.05, xray, xray <= 0.02 ? 'Opaque' : `${Math.round(xray * 100)}% Glass`)}
      ${sliderRow('Full-Body Exertion & Blood Flow', 'data-h-phys="exertion"', 0, 1, 0.02, this.physExertion, `${Math.round(this.physExertion * 100)}%`)}
      ${sliderRow('Facial Blush / Flush', 'data-h-phys="flush"', -1, 1, 0.04, this.physFlush, `${this.physFlush >= 0 ? '+' : ''}${Math.round(this.physFlush * 100)}%`)}
      ${sliderRow('Sweat & Athletic Sheen', 'data-h-phys="sweat"', 0, 1, 0.02, this.physSweat, `${Math.round(this.physSweat * 100)}%`)}
      ${sliderRow('Subcutaneous Vascularity (Veins)', 'data-h-phys="veins"', 0, 1, 0.02, this.physVeins, `${Math.round(this.physVeins * 100)}%`)}
      ${sliderRow('Subsurface Flesh SSS', 'data-h-phys="sss"', 0, 1.6, 0.05, this.physSss, `${Math.round(this.physSss * 100)}%`)}
      ${sliderRow('Dynamic Facial Wrinkles', 'data-h-phys="wrinkleAmp"', 0, 1.8, 0.05, this.physWrinkleAmp, `${Math.round(this.physWrinkleAmp * 100)}%`)}
      ${sliderRow('Pose Muscle Flex Preview', 'data-h-phys="manualFlex"', 0, 1, 0.02, this.physManualFlex, `${Math.round(this.physManualFlex * 100)}%`)}
      ${sliderRow('Muscle Flex Amplitude', 'data-h-phys="muscleStrength"', 0, 1.5, 0.05, this.physMuscleStrength, `${Math.round(this.physMuscleStrength * 100)}%`)}
    `;
  }

  // ── 4. RIG, MUSCLE, PHYSICS & 2D/3D PARITY TAB ───────────────────────────────────────────────────────────────

  rigHtml(): { title: string; subtitle: string; body: string } {
    const d = this.host.doc();
    const t = d.anatomy.tune;
    const qMode = this.host.getQualityMode?.() ?? (this.previewQuality === 'Game' ? 'in_game' : this.previewQuality === 'Cinema' ? 'cutscene' : 'auto');
    const rt = this.host.getRuntimeTelemetry?.();
    const gov = rt?.governor;
    const bud = rt?.budget;
    const phy = rt?.physics;

    return {
      title: 'Rig, Physics & Quality',
      subtitle: 'Dual-tier In-Game High-FPS vs Cutscene MetaHuman Ultra, Rust WASM Physics Core, NPU muscle prediction & 3D organs.',
      body: `
        <div class="ad-eyebrow">Dual-Tier Runtime Mode (In-Game High-FPS ↔ Cutscene Ultra)</div>
        <div class="ad-chips">
          ${chip('data-h-qmode="in_game"', 'In-Game (High-FPS)', qMode === 'in_game')}
          ${chip('data-h-qmode="auto"', 'Auto (60+ FPS)', qMode === 'auto')}
          ${chip('data-h-qmode="cutscene"', 'Cutscene (MetaHuman Ultra)', qMode === 'cutscene')}
        </div>
        ${gov && bud ? `<div class="ad-card-stack" style="margin-top:8px">
          <div class="ad-metric"><span>Active Tier &amp; FPS</span><b>${esc(bud.label)} · ${gov.fps} FPS (${gov.frameMs.toFixed(1)} ms · Char ${gov.charCpuMs.toFixed(2)} ms)</b></div>
          <div class="ad-metric"><span>Physics Core (${phy ? phy.backend.toUpperCase() : 'INIT'})</span><b>Flesh ${phy?.fleshLod ?? bud.physicsLod} · Hair ${phy?.hairLod ?? bud.physicsLod} · Cloth ${phy?.clothLod ?? bud.physicsLod} (${(phy?.stepMs ?? 0).toFixed(2)} ms)</b></div>
          <div class="ad-metric"><span>Soft Tissue &amp; Cloth Peak</span><b>Flesh ${(phy?.peakFleshMm ?? 0).toFixed(1)}mm · Hair ${(phy?.peakHairSwingMm ?? 0).toFixed(1)}mm · Cloth ${(phy?.peakClothSwingMm ?? 0).toFixed(1)}mm</b></div>
          <div class="ad-metric"><span>NPU / MLP Flesh Model</span><b>${esc(phy?.npuBackend ?? 'cpu-mlp')} · ${phy?.npuFleshEnabled ? 'GATED ON' : 'Fallback'} · ${esc(phy?.npuGainSummary ?? '')}</b></div>
          ${phy ? `<div class="ad-metric"><span>Predicted Coupled Muscles</span><b>Bi ${Math.round(phy.predictedMuscles.bicepBulge * 100)}% · Quad ${Math.round(phy.predictedMuscles.quadBulge * 100)}% · Glute ${Math.round(phy.predictedMuscles.gluteTension * 100)}% · Core ${Math.round(phy.predictedMuscles.abdominalBrace * 100)}%</b></div>` : ''}
          <div class="ad-metric"><span>Optics &amp; Shading Budget</span><b>SSS ${Math.round(bud.skinSssWeight * 100)}% · Eye ${Math.round(bud.eyeOpticsWeight * 100)}% · Hair ${Math.round(bud.hairScatterWeight * 100)}% · CinLight ${Math.round(bud.cinematicLightWeight * 100)}%</b></div>
          ${rt?.wrinkles ? `<div class="ad-metric"><span>Dynamic Wrinkles (6-Zone)</span><b>Brow ${Math.round((rt.wrinkles[0] ?? 0) * 100)}% · Frown ${Math.round((rt.wrinkles[1] ?? 0) * 100)}% · Crow ${Math.round(Math.max(rt.wrinkles[2] ?? 0, rt.wrinkles[3] ?? 0) * 100)}% · Fold ${Math.round(Math.max(rt.wrinkles[4] ?? 0, rt.wrinkles[5] ?? 0) * 100)}%</b></div>` : ''}
        </div>
        <div class="ad-chips" style="margin-top:8px">
          ${chip('data-h-wasm-deform="1"', this.wasmDirectSoftBody ? 'WASM Direct Mesh Deform: ON' : 'WASM Direct Mesh Deform: OFF', this.wasmDirectSoftBody)}
          <button class="ad-chip" data-h-phys-shockwave>Pulse Heel-Strike Shockwave</button>
          <button class="ad-chip" data-h-run-bench>Benchmark 1/10/25/40 NPCs</button>
        </div>
        ${this.lastBenchmark ? `<div class="ad-card-stack" style="margin-top:8px">
          <div class="ad-note"><b>Multi-NPC Stress Profile (${esc(this.lastBenchmark.backend.toUpperCase())}):</b> ${esc(this.lastBenchmark.summary)}</div>
          ${this.lastBenchmark.rows.map((r) => `<div class="ad-metric"><span>${r.mode === 'cutscene' ? 'Cutscene Hero (1)' : `In-Game Crowd (${r.characterCount})`}</span><b>${r.avgFrameCpuMs.toFixed(2)} ms (${r.perCharUs.toFixed(0)} µs/char · ~${r.projectedMaxFps} FPS · ${r.physicsLodCounts.full}F/${r.physicsLodCounts.reduced}R/${r.physicsLodCounts.frozen}Z)</b></div>`).join('')}
        </div>` : ''}` : ''}
        ${this.crowdStudioHtml(false)}
        ${this.doctorPanel()}
        <div class="ad-eyebrow">Active Stage Medium</div>
        <div class="ad-chips">
          ${chip('data-h-preview="3d_layered"', '3D Layered Mesh', d.mediums.activePreview === '3d_layered')}
          ${chip('data-h-preview="3d_splat"', '3DGS Splat', d.mediums.activePreview === '3d_splat')}
          ${chip('data-h-preview="2d_rig"', '2D Mesh Rig', d.mediums.activePreview === '2d_rig')}
        </div>

        <div class="ad-eyebrow">Unified Skeleton &amp; Forge Anatomy</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>Contract</span><b>${esc(d.anatomy.contract)} ↔ forge58 ↔ MHR</b></div>
          <div class="ad-metric"><span>Forge Tune</span><b>${t.height.toFixed(2)} m · build ${t.build.toFixed(2)} · mus ${Math.round(t.musculature * 100)}%</b></div>
          <div class="ad-metric"><span>2D Layers</span><b>${d.rig2d.layers.length} depth-ordered skeletal layers</b></div>
        </div>

        <div class="ad-eyebrow">Muscle, Flesh &amp; Living Skin</div>
        <div class="ad-chips">
          ${chip('data-h-anat="muscleCorrectives"', 'Pose-Space Muscle Flex', d.anatomy.muscleCorrectives)}
          ${chip('data-h-anat="dualQuaternionSkinning"', 'Dual-Quaternion Skinning', d.anatomy.dualQuaternionSkinning)}
          ${chip('data-h-anat="softTissue"', 'Soft-Tissue Jiggle', d.anatomy.softTissue.enabled)}
          ${chip('data-h-skin="wrinkles"', 'Living Skin Wrinkles', d.face.livingSkin.wrinkles)}
          ${chip('data-h-skin="sss"', 'Subsurface Flesh SSS', d.face.livingSkin.sss)}
          ${chip('data-h-hair-spring="1"', 'Hair Spring Chains', d.hair.springChains)}
        </div>

        ${this.physiologyQuickHtml()}

        <div class="ad-eyebrow">Archetype Bearing (Forge Stance)</div>
        <div class="ad-chips">
          ${Object.entries(BEARINGS).map(([id, b]) =>
            chip(`data-h-bearing="${id}"`, b.label, (d.anatomy.bearing?.label ?? 'Relaxed') === b.label),
          ).join('')}
        </div>

        <div class="ad-eyebrow">Face & Motion Capture Driver (NVIDIA + Cross-Platform)</div>
        <div class="ad-chips">
          ${([
            ['audio2face_trt', 'NVIDIA Audio2Face-3D TRT'],
            ['maxine_ar', 'NVIDIA Maxine AR RTX'],
            ['mediapipe_live', 'MediaPipe + 4MB Lifter'],
            ['viseme_onnx', 'ONNX Viseme (Arc/Web)'],
          ] as Array<[FaceDriverKind, string]>).map(([id, label]) =>
            chip(`data-h-fdriver="${id}"`, label, d.face.driver === id),
          ).join('')}
        </div>
      `,
    };
  }

  // ── 5. EXPORT & FIDELITY TAB ─────────────────────────────────────────────────────────────────────────────────

  private refreshCinemaPlan(): void {
    if (this.cinemaPlanPending) return;
    this.cinemaPlanPending = true;
    const d = this.host.doc();
    void plajahCinemaEngine.planUnifiedRender({
      title: `${d.name || 'Character'} Cinema Shot`,
      sourceFormat: 'character-turntable',
      presetId: this.cinemaPresetId,
      durationSec: this.cinemaDurationSec,
      predictiveEnabled: this.cinemaPredictive,
      allowLocalFarm: true,
      cloudBurstEnabled: this.cinemaCloudEnabled,
      cloudConsentGranted: this.cinemaCloudConsent,
      planHasCloudGpu: true,
    }).then((summary) => {
      this.cinemaSummary = summary;
      this.cinemaPlanPending = false;
      this.host.onChange();
    }).catch(() => {
      this.cinemaPlanPending = false;
    });
  }

  cinemaRenderHtml(): string {
    if (!this.cinemaSummary && !this.cinemaPlanPending) {
      this.refreshCinemaPlan();
    }
    const preset = CINEMA_RENDER_PRESETS[this.cinemaPresetId];
    const sum = this.cinemaSummary;
    const peers = plajahCinemaEngine.listFarmPeers();
    const presets: CinemaPresetId[] = ['instant-preview', 'filmic-24', 'filmic-30', 'master-4k', 'broadcast-60'];
    const durations = [3, 4, 8];

    return `
      <div class="ad-eyebrow">Plajah Render Cinema (Unified 3D · Fabula · Pixels · Multi-Silicon)</div>
      <div class="ad-chips">
        ${presets.map((id) => chip(`data-h-cinema-preset="${id}"`, CINEMA_RENDER_PRESETS[id].label, this.cinemaPresetId === id)).join('')}
      </div>
      <div class="ad-chips" style="margin-top:6px">
        ${chip('data-h-cinema-pred="1"', this.cinemaPredictive ? 'Predictive Frame Gen (2–3×): ON' : 'Predictive Frame Gen: OFF', this.cinemaPredictive)}
        ${durations.map((sec) => chip(`data-h-cinema-dur="${sec}"`, `${sec}s`, this.cinemaDurationSec === sec)).join('')}
      </div>
      <div class="ad-chips" style="margin-top:8px">
        <button type="button" class="ad-chip" data-h-cinema-render aria-pressed="${!this.cinemaRendering}" ${this.cinemaRendering ? 'disabled' : ''}>${this.cinemaRendering ? 'Rendering Filmic Video…' : `Render ${preset.label} Video`}</button>
        <button type="button" class="ad-chip" data-h-cinema-export-plan>Export Render Graph (.plajahcinema.json)</button>
      </div>
      ${this.cinemaStatus ? `<div class="ad-note" id="ad-cinema-status" style="margin-top:6px">${esc(this.cinemaStatus)}</div>` : `<div class="ad-note" id="ad-cinema-status" style="margin-top:6px">${esc(preset.tagline)}</div>`}
      ${sum ? `
        <div class="ad-card-stack" style="margin-top:8px">
          <div class="ad-metric"><span>Active Silicon</span><b>${esc(sum.silicon.label)}</b></div>
          <div class="ad-metric"><span>3-Silicon Pipeline</span><b>CPU ${sum.plan.passes[0]?.estimatedMs ?? 0}ms · GPU ${sum.plan.passes[1]?.estimatedMs ?? 0}ms · NPU ${sum.plan.passes[2]?.estimatedMs ?? 0}ms</b></div>
          <div class="ad-metric"><span>Predictive &amp; GSR Plan</span><b>${sum.plan.estimatedKeyframes} keys + ${sum.plan.estimatedSynthesizedFrames} synth · ${sum.job.internalWidth}×${sum.job.internalHeight}→${sum.job.width}×${sum.job.height} · ${sum.plan.effectiveSpeedupFactor}× boost</b></div>
          <div class="ad-metric"><span>Estimated Render Speed</span><b>~${sum.plan.estimatedWallSec}s wall (${sum.plan.estimatedRealtimeMultiplier}× RT · ${sum.farm.combinedFps} fps farm)</b></div>
        </div>
        <div class="ad-eyebrow">Multi-Device Render Farm (${sum.farm.activeNodeCount} Active Node${sum.farm.activeNodeCount === 1 ? '' : 's'} · ${sum.plan.chunkCount} GOP Chunks)</div>
        <div class="ad-card-stack">
          ${sum.farm.nodes.map((n) => `
            <div class="ad-metric"><span>${esc(n.name)} (${esc(n.transport)})</span><b>${n.measuredFps} fps · ${esc(n.status)}</b></div>
          `).join('')}
        </div>
        <div class="ad-chips" style="margin-top:6px">
          <button type="button" class="ad-chip" data-h-farm-pair="snapdragon">+ Pair Snapdragon Phone</button>
          <button type="button" class="ad-chip" data-h-farm-pair="desktop">+ Pair Desktop RTX</button>
          ${peers.length ? '<button type="button" class="ad-chip" data-h-farm-clear>Disconnect Peers</button>' : ''}
        </div>
        <div class="ad-eyebrow">Plajah Cloud GPU Burst (Opt-In · Consent Required)</div>
        <div class="ad-chips">
          ${chip('data-h-cinema-cloud="1"', this.cinemaCloudEnabled && this.cinemaCloudConsent ? `Cloud Burst: ON (${sum.cloudEstimate.cloudWorkers}× GPU)` : 'Enable Cloud GPU Burst (Opt-In)', this.cinemaCloudEnabled && this.cinemaCloudConsent)}
        </div>
        <div class="ad-note" style="margin-top:6px">
          Local farm: ~${sum.cloudEstimate.estimatedWallSecLocalOnly}s → With ${esc(sum.cloudEstimate.tierLabel)}: ~${sum.cloudEstimate.estimatedWallSecWithCloud}s (~${sum.cloudEstimate.estimatedCredits} Plajah Cloud credit${sum.cloudEstimate.estimatedCredits === 1 ? '' : 's'}). Cloud workers NEVER run without explicit consent.
        </div>
      ` : ''}
    `;
  }

  exportHtml(): { title: string; subtitle: string; body: string } {
    const d = this.host.doc();
    const specs = this.host.mountedClothSpecs();
    const report = evaluateExportReadiness(d, { mountedClothSpecs: specs });

    return {
      title: 'Plajah Studio & Export',
      subtitle: 'One holistic character package usable across Games, VTuber, Fabula 2D/3D, Chora, and Profiles.',
      body: `
        ${this.cinemaRenderHtml()}
        <div class="ad-eyebrow">Render Stills &amp; USDZ</div>
        <div class="ad-chips">
          <button class="ad-chip" data-h-studio="still">4K still</button>
          <button class="ad-chip" data-h-studio="sheet">4-view sheet</button>
          <button class="ad-chip" data-h-studio="usdz">Posed USDZ</button>
        </div>
        <div class="ad-note">Render the current pose with studio lighting. The still uses a centered 16:9 camera. The square sheet shows front, three-quarter, side and back. USDZ freezes the pose with standard materials.</div>
        <div class="ad-eyebrow">Local character checkpoint</div>
        <div class="ad-chips">
          <button class="ad-chip" data-h-studio="save">Save or replace checkpoint</button>
          <button class="ad-chip" data-h-studio="swap">Swap with checkpoint</button>
        </div>
        <div class="ad-note">One human character, projected face and camera on this device. Swap again to return. Live simulation and playback are excluded.</div>
        <div class="ad-eyebrow">Export Readiness Gates (${report.score}% · ${report.ready ? 'READY' : 'NEEDS ATTENTION'})</div>
        <div class="ad-card-stack">
          ${report.checks.map((ck) => `
            <div class="ad-metric">
              <span>${ck.status === 'pass' ? '✓' : ck.status === 'warn' ? '•' : '✕'} ${esc(ck.label)}</span>
              <b>${esc(ck.status.toUpperCase())}</b>
            </div>
          `).join('')}
        </div>

        <div class="ad-eyebrow">Output Targets</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>3D Hero GLB + Forge Cloth</span><b>${specs.length} ClothSim grid(s) + VRM 1.0 meta</b></div>
          <div class="ad-metric"><span>Avatar / VTuber VRM</span><b>52 ARKit + Springs + Humanoid Map</b></div>
          <div class="ad-metric"><span>2D Medium Bundle</span><b>plajah.rig2d/1 · ${d.rig2d.layers.length} layers + Anima FK/IK</b></div>
          <div class="ad-metric"><span>Wardrobe CAD</span><b>${d.wardrobe.garments.length} Plajah Build Sewing Patterns</b></div>
        </div>

        <div class="ad-chips" style="margin-top:12px">
          <button class="ad-chip" data-h-export-glb="glb" aria-pressed="true">Export Hero .GLB</button>

          <button class="ad-chip" data-h-export-glb="vrm">Export .VRM Bundle</button>
          <button class="ad-chip" data-h-export-2d>Export 2D Rig (.plajah2d.json)</button>
          <button class="ad-chip" data-h-export-json>Download .plajahchar.json</button>
          <button class="ad-chip" data-h-export-crowd>Export Crowd (.plajahcrowd.json)</button>
          <button class="ad-chip" data-h-copy-prompt>Copy Persona Prompt</button>
        </div>
        <div class="ad-eyebrow">Optional external tools</div>
        <div class="ad-chips">
          <button class="ad-chip" data-h-export-glb="vfx" title="GLB, face textures and a Blender conversion script">Blender transfer (.ZIP)</button>
        </div>
      `,
    };
  }

  // ── EVENTS ───────────────────────────────────────────────────────────────────────────────────────────────────

  click(el: HTMLElement): boolean {
    const ds = el.dataset;
    if(ds.hQuality){
      this.previewQuality=ds.hQuality;
      this.host.setQualityMode?.(ds.hQuality==='Game'?'in_game':ds.hQuality==='Cinema'?'cutscene':'auto');
      this.host.onChange();
      return true;
    }
    if(ds.hQmode){
      const m = ds.hQmode as CharacterQualityMode;
      this.previewQuality = m === 'in_game' ? 'Game' : m === 'cutscene' ? 'Cinema' : 'Auto';
      this.host.setQualityMode?.(m);
      this.host.toast(m === 'cutscene' ? 'Cutscene MetaHuman Ultra: full DPR, full WASM soft physics, corneal optics & 3-point cinema lighting.' : m === 'in_game' ? 'In-Game High-FPS mode: distance LOD, stride throttling & fast gameplay shaders.' : 'Auto 60+ FPS quality governor active.');
      this.host.onChange();
      return true;
    }
    if(ds.hPhysShockwave !== undefined){
      this.host.triggerPhysicsShockwave?.();
      this.host.toast('Injected ground-reaction shockwave into WASM/TS viscoelastic flesh chain.');
      this.host.onChange();
      return true;
    }
    if(ds.hWasmDeform !== undefined){
      this.wasmDirectSoftBody = !this.wasmDirectSoftBody;
      this.host.toast(this.wasmDirectSoftBody ? 'Rust WASM SIMD now directly deforms 3D body & tight garment soft-tissue morphs.' : 'Switched back to JS fallback spring deformer.');
      this.host.onChange();
      return true;
    }
    if(ds.hRunBench !== undefined){
      this.lastBenchmark = runMultiCharacterBenchmark({ counts: [10, 25, 40], framesPerScenario: 18 });
      this.host.toast(`Benchmark complete: ${this.lastBenchmark.summary}`);
      this.host.onChange();
      return true;
    }
    if(ds.hMicMirror !== undefined){
      this.voiceSession.micMirrorMode = !this.voiceSession.micMirrorMode;
      if (this.voiceSession.micMirrorMode && this.duplexState === 'idle') void this.voiceSession.start();
      this.host.toast(this.voiceSession.micMirrorMode ? 'Live Mic → 4-Band Formant Lip-Sync & Sticky-Lip Mirror ON.' : 'Live Mic Formant Mirror OFF.');
      this.host.onChange();
      return true;
    }
    if(ds.hDoctor){
      const root=this.host.doctorRoot?.();
      if(!root)return true;
      const previous=this.doctor?.root===root?this.doctor.undo:undefined;
      if(ds.hDoctor==='undo')previous?.();
      if(ds.hDoctor==='relax'){
        const result=relaxRig(root,ds.joint||'');
        this.doctor={root,report:result.report,undo:result.saved?result.undo:previous,
          message:result.saved?`Applied locally. ${result.saved} fewer triangle flags across bends.`:'No safe improvement. Mesh unchanged.'};
      }else{
        const scan=examineRig(root,ds.hDoctor==='repair');
        this.doctor={root,report:scan.repaired?examineRig(root):scan,
          undo:scan.repaired?scan.undo:ds.hDoctor==='undo'?undefined:previous,
          message:scan.repaired?`Repaired ${scan.repaired} vertices.`:ds.hDoctor==='undo'?'Last repair undone.':'Scan complete.'};
      }
      this.host.onChange();
      return true;
    }
    const d = this.host.doc();

    if (ds.hPromptPreset) {
      const pr = PROMPT_CHARACTER_PRESETS.find((x) => x.id === ds.hPromptPreset);
      if (pr) {
        this.promptText = pr.prompt;
        this.runPromptBuild(pr.prompt);
      }
      return true;
    }
    if (ds.hPromptBuild !== undefined) {
      this.runPromptBuild(this.promptText);
      return true;
    }
    if (ds.hCreatureExit !== undefined) {
      this.host.exitPromptCreature?.();
      this.lastCreatureStats = null;
      this.promptStatus = 'Returned to live Human bodyContract rig.';
      this.host.toast(this.promptStatus);
      this.host.onChange();
      return true;
    }
    if (ds.hProjGarments !== undefined) {
      if (!this.lastPanels.length || !this.host.projectGarmentTextures) return true;
      const res = this.host.projectGarmentTextures(this.lastPanels, { skinHex: this.lastMeasurement?.skinHex });
      this.garmentProjectionSummary = res.summary;
      this.host.toast(res.summary);
      this.host.onChange();
      return true;
    }
    if (ds.hProjClear !== undefined) {
      this.host.clearGarmentTextures?.();
      this.garmentProjectionSummary = '';
      this.host.toast('Cleared projected garment textures (restored procedural fabric).');
      this.host.onChange();
      return true;
    }
    if (ds.hXrayToggle !== undefined) {
      const cur = this.host.getXRayCutaway?.() ?? this.physXRay;
      const next = cur > 0.05 ? 0 : 0.72;
      this.physXRay = next;
      this.host.setXRayCutaway?.(next);
      this.host.toast(next > 0 ? 'X-Ray Anatomy Cutaway ON — live beating heart, lungs & internal organs visible.' : 'Restored opaque skin & wardrobe.');
      this.host.onChange();
      return true;
    }
    if (ds.hPhysAuto !== undefined) {
      this.physAutoLocomotion = !this.physAutoLocomotion;
      this.host.onChange();
      return true;
    }
    if (ds.hPhysPreset) {
      const p = ds.hPhysPreset;
      if (p === 'rest') { this.physExertion = 0; this.physFlush = 0; this.physSweat = 0; this.physVeins = 0.10; this.physManualFlex = 0; }
      else if (p === 'warmup') { this.physExertion = 0.38; this.physFlush = 0.25; this.physSweat = 0.28; this.physVeins = 0.35; this.physManualFlex = 0.35; }
      else if (p === 'sprint') { this.physExertion = 0.90; this.physFlush = 0.65; this.physSweat = 0.85; this.physVeins = 0.72; this.physManualFlex = 0.80; }
      else if (p === 'rage') { this.physExertion = 0.78; this.physFlush = 0.90; this.physSweat = 0.45; this.physVeins = 0.85; this.physManualFlex = 0.95; }
      else if (p === 'pale') { this.physExertion = 0.08; this.physFlush = -0.85; this.physSweat = 0.20; this.physVeins = 0.25; this.physManualFlex = 0.15; }
      this.host.toast(`Applied ${p} physiology & muscle profile.`);
      this.host.onChange();
      return true;
    }
    if (ds.hProbe !== undefined) {
      void this.probeLocalRuntimes();
      this.host.toast('Checking local OpenVINO Arc/NPU and RTX 4070 lanes…');
      return true;
    }
    if (ds.hMedium) {
      const k = ds.hMedium as 'mode3d' | 'mode2d';
      d.mediums[k] = !d.mediums[k];
      if (!d.mediums.mode3d && !d.mediums.mode2d) d.mediums.mode3d = true;
      this.host.onChange();
      return true;
    }
    if (ds.hPreview) {
      this.host.setActivePreview(ds.hPreview as ActiveMediumPreview);
      return true;
    }
    if (ds.hRunExtract !== undefined) {
      const production = ds.hRunExtract === "production";
      if (this.extracting) return true;
      const plan = this.plan();
      const hasAnyInput = Boolean(
        this.capturePhotoFile || this.captureTurnaroundFile || this.captureHeadSheetFile || this.captureFlatLayFile || this.captureVideoFile,
      );
      if (!hasAnyInput) {
        this.captureStatus = plan.thermalPaused
          ? `GPU thermal guard active (${this.probe.rtxTempC}°C ≥ 86°C). Drop a character sheet, photo, or video first.`
          : 'Drop a Turnaround Sheet, Head Sheet, Portrait, Flat-Lay, or Character Video above first — extraction measures every view and checks the 98% fidelity gate.';
        d.anatomy.tune = slidersToHumanTune(d.anatomy.sliders);
        this.host.toast(this.captureStatus);
        this.host.onChange();
        return true;
      }
      this.extracting = true;
      const tExtractStart = performance.now();
      const srcNames = [
        this.captureTurnaroundFile?.name,
        this.captureHeadSheetFile?.name,
        this.capturePhotoFile?.name,
        this.captureVideoFile?.name,
      ].filter(Boolean).join(' + ');
      this.captureStatus = `Running ${production ? "production" : "fast"} multi-view extraction on ${srcNames}…`;
      this.host.onChange();
      void extractHolisticCharacterFromPhoto(
        {
          blob: this.capturePhotoFile ?? undefined,
          turnaroundBlob: this.captureTurnaroundFile ?? undefined,
          headSheetBlob: this.captureHeadSheetFile ?? undefined,
          flatLayBlob: this.captureFlatLayFile ?? undefined,
          videoBlob: this.captureVideoFile ?? undefined,
        },
        d,
        { targetAccuracyPct: ACCURACY_TARGET_PCT, production },
      ).then(async (res) => {
        this.lastPanels = res.panels;
        this.lastMeasurement = res.analysis.measurement;
        this.lastAccuracy = res.accuracy;
        this.firstPass = null;
        this.host.exitPromptCreature?.();
        // Clear any colliding standalone Build XPBD cloth; precision-fitted bodyContract garments tinted
        // to the exact sheet colors & fabrics dress cleanly with zero skin pokethrough.
        this.host.clearBuildCloth();
        this.clothMounted = false;
        const headFrontPanel = res.panels.find((p) => p.role === 'headFront') ?? res.panels.find((p) => p.role === 'front');
        const headThreeQuarterPanel = res.panels.find((p) => p.role === 'headThreeQuarter') ?? res.panels.find((p) => p.role === 'threeQuarter');
        const headProfilePanel = res.panels.find((p) => p.role === 'headProfile') ?? res.panels.find((p) => p.role === 'profile');
        // Defer redundant full redress() when fitHeadFromPanels will project & redress right after!
        this.host.applyExtractedDoc(res.doc, { deferRedress: !!(headFrontPanel && this.host.fitHeadFromPanels) });
        // Feed the cleanly split neutral headFront panel (NOT the raw 3x2 sheet!) into fast <6s head fit
        // + live browser head UV texture projection so the uploaded character's real face appears on the 3D head.
        const rgbaToPngBlob = async (rgba: RgbaBuffer): Promise<Blob | null> => {
          if (typeof document === 'undefined') return null;
          const cv = document.createElement('canvas');
          cv.width = rgba.width; cv.height = rgba.height;
          const ctx2d = cv.getContext('2d');
          if (!ctx2d) return null;
          const id = ctx2d.createImageData(rgba.width, rgba.height);
          id.data.set(rgba.data);
          ctx2d.putImageData(id, 0, 0);
          return await new Promise<Blob | null>((resolve) => cv.toBlob((b) => resolve(b), 'image/png'));
        };
        let projectedHeadOk = false;
        let headFitSummary = '';
        if (headFrontPanel && this.host.fitHeadFromPanels) {
          const fitRes = await this.host.fitHeadFromPanels(
            {
              front: headFrontPanel,
              threeQuarter: headThreeQuarterPanel,
              profile: headProfilePanel,
            },
            {
              projectTexture: true,
              skinHex: res.analysis.skinHex,
              hairHex: res.analysis.hairHex,
              fast: !production,
            },
          ).catch(() => ({ projected: false, report: undefined }));
          projectedHeadOk = fitRes.projected;
          if (!projectedHeadOk) this.host.applyExtractedDoc(res.doc);
          if (fitRes.report) {
            const r = fitRes.report;
            const cl = r.closedLoopGeometryPct ? `, ${r.closedLoopGeometryPct.toFixed(1)}% render fit (${r.closedLoopRmsMm?.toFixed(1)}mm)` : '';
            headFitSummary = ` · 3D head sculpted (${r.viewsUsed.join('+')}: ${r.beforeMm.toFixed(1)}→${r.afterMm.toFixed(1)}mm${cl})`;
            const depth=r.profileDepth;
            if(depth)headFitSummary+=depth.applied
              ? ' | Profile depth from '+depth.landmarks+' landmarks ('+depth.regions.join(', ')+'). Largest adjustment '+depth.maxChangeMm.toFixed(1)+' mm.'
              : ' | Insufficient visible profile for direct depth correction. Use an unobstructed side view.';
          }
        } else if (headFrontPanel) {
          const headBlob = await rgbaToPngBlob(headFrontPanel.rgba);
          if (headBlob) {
            projectedHeadOk = await this.host.loadPhotoToFace(headBlob, {
              showOverlay: false,
              focusCamera: false,
              autoMatch: true,
              projectTexture: true,
            }).catch(() => false);
          }
        }
        this.lastProjectedHead = projectedHeadOk;
        // Project multi-view turnaround artwork textures ONCE onto the final fitted 3D garments!
        if (this.host.projectGarmentTextures) {
          const gProj = this.host.projectGarmentTextures(res.panels, { skinHex: res.analysis.skinHex });
          this.garmentProjectionSummary = gProj.applied > 0 ? gProj.summary : '';
        }
        const fullFrontPanel = res.panels.find((p) => p.role === 'front' && !p.isHeadCloseUp) ?? res.panels[0];
        if (fullFrontPanel) {
          // Non-blocking 2D puppet texture update so extraction finishes rapidly (<6s!)
          void rgbaToPngBlob(fullFrontPanel.rgba)
            .then((frontBlob) => (frontBlob ? this.host.loadPhotoTo2DPuppet(frontBlob) : undefined))
            .catch(() => {});
        }
        // Fast <6s live verification (2 canonical views, zero redundant re-redress); deep multi-iteration
        // repair remains 1 click away via "Auto-Inspect & Fix (Recursive)"!
        let verified: CharacterAccuracyReport | null = null;
        if (this.host.captureRenderedViews) {
          const roles: SheetViewRole[] = production
            ? ['front', 'threeQuarter', 'profile', 'back', 'headFront', 'headThreeQuarter', 'headProfile']
            : ['front', 'profile', 'headFront', 'headProfile'];
          const fastRoles = roles.filter((r) => res.panels.some((p) => p.role === r));
          const renderedViews = await this.host.captureRenderedViews(fastRoles.length ? fastRoles : ['front']);
          verified = evaluateCharacterAccuracy({
            doc: res.doc,
            referencePanels: res.panels,
            measurement: res.analysis.measurement,
            renderedViews,
            hasProjectedHeadTexture: this.lastProjectedHead,
            targetPct: ACCURACY_TARGET_PCT,
          });
        }
        if (verified) {
          this.firstPass = verified;
          this.lastAccuracy = verified;
          const accObj = {
            targetPct: verified.targetPct,
            overallPct: verified.overallPct,
            passesGate: verified.passesGate,
            silhouettePct: verified.silhouettePct,
            proportionPct: verified.proportionPct,
            colorPct: verified.colorPct,
            appearanceSsimPct: verified.appearanceSsimPct,
            faceIdentityPct: verified.faceIdentityPct,
            videoExpressionPct: verified.videoExpressionPct,
            viewsVerified: verified.viewsVerified,
            diagnostics: verified.diagnostics,
            measuredAt: verified.measuredAt,
          };
          res.doc.accuracy = accObj;
          if (this.host.setAccuracyReport) this.host.setAccuracyReport(accObj);
          else this.host.doc().accuracy = accObj;
        }
        void this.host.saveDraft?.().catch(() => {});
        const totalSec = ((performance.now() - tExtractStart) / 1000).toFixed(2);
        this.extracting = false;
        const score = verified?.viewsVerified.length
          ? `Rendered match ${verified.overallPct.toFixed(1)}% (${verified.viewsVerified.join(', ')}) · 98% gate ${verified.passesGate ? 'passed' : 'pending'}`
          : 'No matching render verified';
        const agNote = this.lastAgenticReport ? ` · ${this.lastAgenticReport.summary}` : '';
        const gNote = this.garmentProjectionSummary ? ` · ${this.garmentProjectionSummary}` : '';
        this.captureStatus = projectedHeadOk
          ? `Done in ${totalSec}s · ${res.summary}${headFitSummary}${gNote} · Live face projected · ${score}${agNote}`
          : `Done in ${totalSec}s · ${res.summary}${headFitSummary}${gNote} · ${score}${agNote}`;
        this.host.toast(this.captureStatus);
        this.host.onChange();
      }).catch((err) => {
        this.extracting = false;
        this.captureStatus = `Extraction error: ${err?.message ?? err}`;
        this.host.toast(this.captureStatus);
        this.host.onChange();
      });
      return true;
    }
    if (ds.hPublishAnchor !== undefined) {
      if (!this.host.publishToLook) return true;
      void this.host.publishToLook('rhea').then((ok) => {
        this.captureStatus = ok
          ? 'Published current 3D head & texture to Apex Broadcast Anchor (lookHeads.json[rhea] + rhea-anchor-head.png). Player driver avatar untouched.'
          : 'Could not publish to Apex Broadcast Anchor (requires Avatar Lab dev server).';
        this.host.toast(this.captureStatus);
        this.host.onChange();
      });
      return true;
    }
    if (ds.hVerifySheet !== undefined) {
      if (this.verifying || !this.lastPanels.length || !this.lastMeasurement || !this.host.captureRenderedViews) return true;
      this.verifying = true;
      this.captureStatus = 'Running automatic recursive 3D + visual audit & repair…';
      this.host.onChange();
      void this.runAgenticPass(d, this.lastMeasurement!, 4).then((verified) => {
        if (!verified) { this.verifying = false; this.host.onChange(); return; }
        this.lastAccuracy = verified;
        d.accuracy = {
          targetPct: verified.targetPct,
          overallPct: verified.overallPct,
          passesGate: verified.passesGate,
          silhouettePct: verified.silhouettePct,
          proportionPct: verified.proportionPct,
          colorPct: verified.colorPct,
          appearanceSsimPct: verified.appearanceSsimPct,
          faceIdentityPct: verified.faceIdentityPct,
          videoExpressionPct: verified.videoExpressionPct,
          viewsVerified: verified.viewsVerified,
          diagnostics: verified.diagnostics,
          measuredAt: verified.measuredAt,
        };
        this.verifying = false;
        const agNote = this.lastAgenticReport ? ` · ${this.lastAgenticReport.summary}` : '';
        this.captureStatus = verified.passesGate
          ? `PASSED ${verified.targetPct}% accuracy gate at ${verified.overallPct.toFixed(1)}% across ${verified.viewsVerified.join(', ')}.${agNote}`
          : `Verified ${verified.overallPct.toFixed(1)}% vs ${verified.targetPct}% gate (sil ${verified.silhouettePct}%, prop ${verified.proportionPct}%, color ${verified.colorPct}%).${agNote}`;
        this.host.toast(this.captureStatus);
        this.host.onChange();
      }).catch((err) => {
        this.verifying = false;
        this.captureStatus = `Verification error: ${err?.message ?? err}`;
        this.host.toast(this.captureStatus);
        this.host.onChange();
      });
      return true;
    }
    if (ds.hBuildTpl) {
      const tplId = ds.hBuildTpl;
      const existing = d.wardrobe.garments.findIndex((g) => g.buildTemplateId === tplId);
      if (existing >= 0) {
        d.wardrobe.garments.splice(existing, 1);
      } else {
        const tpl = BUILD_APPAREL_TEMPLATES.find((t) => t.id === tplId);
        if (tpl) {
          const slot: HolisticGarmentPiece['slot'] =
            /dress/.test(tpl.id) ? 'full'
              : /trouser|skirt|legging/.test(tpl.id) ? 'bottom'
                : /hat/.test(tpl.id) ? 'prop'
                  : /hoodie/.test(tpl.id) ? 'outer' : 'top';
          d.wardrobe.garments.push({
            id: `build-${tpl.id}`,
            name: tpl.name,
            slot,
            origin: 'plajah_build_pattern',
            buildTemplateId: tpl.id,
            fabricId: d.wardrobe.garments[0]?.fabricId ?? 'linen',
            sim: 'xpbd_cloth',
            layerOrder: slot === 'outer' ? 2 : 1,
          });
        }
      }
      d.voice.foley = deriveFoleyProfile(d.wardrobe.garments, d.wardrobe.forgeKitPreset);
      this.host.onChange();
      return true;
    }
    if (ds.hBuildFab) {
      const fabId = ds.hBuildFab;
      for (const g of d.wardrobe.garments) {
        if (g.origin === 'plajah_build_pattern' || g.origin === 'sewformer_drape') g.fabricId = fabId;
      }
      d.voice.foley = deriveFoleyProfile(d.wardrobe.garments, d.wardrobe.forgeKitPreset);
      this.host.onChange();
      return true;
    }
    if (ds.hDrapeNow !== undefined) {
      if (this.draping) return true;
      d.anatomy.tune = slidersToHumanTune(d.anatomy.sliders);
      if (!d.wardrobe.garments.some((g) => g.buildTemplateId)) {
        this.drapeSummary = 'Pick at least one Plajah Build sewing pattern above to draft and drape.';
        this.host.toast(this.drapeSummary);
        this.host.onChange();
        return true;
      }
      this.draping = true;
      this.drapeSummary = 'Drafting Plajah Build patterns and settling XPBD cloth onto avatar…';
      this.host.onChange();
      void this.host.drapeAndMountBuildCloth().then((res) => {
        this.draping = false;
        if (!res) {
          this.clothMounted = false;
          this.drapeSummary = 'Could not mount Plajah Build cloth — ensure a pattern is selected and the body has loaded.';
        } else {
          this.clothMounted = true;
          this.drapeSummary = `Mounted ${res.garmentCount} Plajah Build garment(s) at size ${res.size} via ${res.backend.toUpperCase()} XPBD in ${res.simMs} ms (${res.verts.toLocaleString()} particles, ${res.tris.toLocaleString()} tris, skin-weighted to skeleton).`;
        }
        this.host.toast(this.drapeSummary);
        this.host.onChange();
      }).catch((err) => {
        this.draping = false;
        this.drapeSummary = `Drape failed: ${err?.message ?? err}`;
        this.host.toast(this.drapeSummary);
        this.host.onChange();
      });
      return true;
    }
    if (ds.hDrapeClear !== undefined) {
      this.host.clearBuildCloth();
      this.clothMounted = false;
      this.drapeSummary = 'Cleared mounted Plajah Build cloth meshes from 3D viewport.';
      this.host.toast(this.drapeSummary);
      this.host.onChange();
      return true;
    }
    if (ds.hForgeKit !== undefined) {
      d.wardrobe.forgeKitPreset = ds.hForgeKit || undefined;
      d.voice.foley = deriveFoleyProfile(d.wardrobe.garments, d.wardrobe.forgeKitPreset);
      this.host.onChange();
      return true;
    }
    if (ds.hEmToggle !== undefined) {
      this.emotionEngineActive = !this.emotionEngineActive;
      this.timelineStartedAtSec = performance.now() * 0.001;
      this.host.toast(this.emotionEngineActive ? 'MetaHuman Acting Engine LIVE on 3D rig.' : 'MetaHuman Acting Engine paused.');
      this.host.onChange();
      return true;
    }
    if (ds.hActingScene) {
      const sc = this.actingDirector.startScene(ds.hActingScene);
      if (sc) {
        this.activeTimelineId = '';
        this.emotionEngineActive = true;
        this.host.toast(`Playing Acting Reel: ${sc.name} — ${sc.shortDesc}`);
        this.host.onChange();
      }
      return true;
    }
    if (ds.hActingSceneStop !== undefined) {
      this.actingDirector.stopScene();
      this.host.toast('Stopped dramatic acting reel (manual director active).');
      this.host.onChange();
      return true;
    }
    if (ds.hEmMicro !== undefined) {
      this.emotionEngineActive = true;
      this.actingDirector.triggerMicroExpression(undefined, 0.165, 0.92);
      this.host.toast('Triggered <180ms involuntary micro-expression flash!');
      this.host.onChange();
      return true;
    }
    if (ds.hEmBreath !== undefined) {
      this.emotionEngineActive = true;
      this.actingDirector.triggerPrePhonationBreath(0.32);
      this.host.toast('Triggered pre-phonation inhale breath anticipation.');
      this.host.onChange();
      return true;
    }
    if (ds.hEmGaze) {
      this.actingDirector.setTarget({ gazeBehavior: ds.hEmGaze as GazeBehavior });
      this.emotionEngineActive = true;
      this.host.toast(`Gaze behavior: ${GAZE_BEHAVIORS.find((g) => g.id === ds.hEmGaze)?.label ?? ds.hEmGaze}`);
      this.host.onChange();
      return true;
    }
    if (ds.hEm) {
      this.primaryEmotion = ds.hEm as EmotionId;
      this.actingDirector.stopScene();
      this.actingDirector.setTarget({ surfaceEmotion: this.primaryEmotion });
      this.activeTimelineId = '';
      this.emotionEngineActive = true;
      const arch = EMOTION_PRESETS[this.primaryEmotion];
      if (arch) this.host.toast(`Surface Emotion: ${arch.label} — ${arch.shortDesc}`);
      this.host.onChange();
      return true;
    }
    if (ds.hEmApplyProsody !== undefined) {
      const f = this.currentEmotionalFrame(performance.now() * 0.001, 0)
        ?? blendEmotions([{ emotion: this.primaryEmotion, weight: 1 }], { intensity: this.emotionIntensity });
      d.voice.pitch = Math.max(-6, Math.min(6, f.audioProsody.pitchShiftSemitones));
      d.voice.rate = Math.max(0.6, Math.min(1.5, f.audioProsody.speakingRate));
      d.voice.emotionExaggeration = f.audioProsody.emotionExaggeration;
      d.voice.voiceDesignPrompt = f.audioProsody.stylePrompt;
      this.host.toast(`Synced ${EMOTION_PRESETS[f.dominantEmotion].label} prosody to Voice Rig (${d.voice.pitch >= 0 ? '+' : ''}${d.voice.pitch} st · ${d.voice.rate}×).`);
      this.host.onChange();
      return true;
    }
    if (ds.hVcat) {
      this.studioCategory = ds.hVcat as StudioStudyCategory;
      const first = STUDIO_REFERENCE_VIDEOS.find((v) => v.category === this.studioCategory);
      if (first) this.selectedStudioVideoId = first.id;
      this.host.onChange();
      return true;
    }
    if (ds.hBindVoice) {
      const sv = STUDIO_REFERENCE_VIDEOS.find((v) => v.id === ds.hBindVoice);
      if (sv) {
        d.voice.voicePromptAudioRef = sv.file;
        d.voice.ttsProvider = 'chatterbox';
        this.host.toast(`Bound studio audition clip "${sv.title}" as zero-shot voice clone reference.`);
        this.host.onChange();
      }
      return true;
    }
    if(ds.hAlign||ds.hResetDialogue){
      const clip=this.performanceDataset.clips.find(c=>c.id===(ds.hAlign||ds.hResetDialogue));
      if(!clip?.speech)return true;
      const text=(this.dialogueDrafts.get(clip.id)??clip.dialogue?.text??'').trim();
      if(ds.hAlign){
        const cues=alignDialogue(text,clip.speech);
        if(!cues.length){this.host.toast('Enter English dialogue for a clip with audible speech.');return true}
        clip.dialogue={text,cues};
      }else{
        delete clip.dialogue;
        this.dialogueDrafts.delete(clip.id);
      }
      this.performanceDataset=upsertCapturedClip(this.performanceDataset,clip);
      void savePerformanceDataset(this.performanceDataset).then(ok=>this.host.toast(ok?'Dialogue settings saved.':'Applied in this session only. Save unavailable.'));
      this.host.onChange();
      return true;
    }
    if(ds.hAudition){
      const clip=this.performanceDataset.clips.find(c=>c.id===ds.hAudition);
      if(!clip)return true;
      if(this.audio&&this.timeline===clip.id){this.activeTimelineId='';this.host.onChange();return true}
      this.activeTimelineId=clip.id;
      this.preview=undefined;
      this.emotionEngineActive=true;
      this.timelineStartedAtSec=performance.now()/1000;
      const player=this.audio=new Audio('/__rig-refs/'+encodeURIComponent(clip.sourceFile));
      const stop=(failed:boolean)=>{
        if(this.audio!==player)return;
        this.activeTimelineId='';
        if(failed)this.host.toast('Reference audio unavailable. Use silent playback.');
        this.host.onChange();
      };
      player.onended=()=>stop(false);
      player.onerror=()=>stop(true);
      void player.play().catch(()=>stop(true));
      this.host.onChange();
      return true;
    }
    if (ds.hPlayCaptured) {
      const clip = this.performanceDataset.clips.find((c) => c.id === ds.hPlayCaptured);
      if (clip) {
        this.activeTimelineId = clip.id;
        this.emotionEngineActive = true;
        this.timelineStartedAtSec = performance.now() * 0.001;
        if (clip.gait) this.activeGaitMetrics = clip.gait;
        this.host.toast(`Playing captured dataset clip "${clip.title}" (${clip.beats.length} emotional beats) on 3D rig.`);
        this.host.onChange();
      }
      return true;
    }
    if (ds.hCaptureVideo) {
      if (this.capturingStudioVideo) return true;
      const sv = STUDIO_REFERENCE_VIDEOS.find((v) => v.id === ds.hCaptureVideo);
      if (!sv) return true;
      this.capturingStudioVideo = true;
      this.studioCaptureStatus = `Extracting motion, prosody & emotional beats from "${sv.title}"…`;
      this.host.onChange();
      void capturePerformanceFromStudioVideo(sv, `/__rig-refs/${encodeURIComponent(sv.file)}`, (pct) => {
        this.studioCaptureStatus = `Extracting "${sv.title}"… ${pct}%`;
      }).then(async (clip: CapturedPerformanceClip) => {
        this.performanceDataset = upsertCapturedClip(this.performanceDataset, clip);
        const saved = await savePerformanceDataset(this.performanceDataset);
        this.capturingStudioVideo = false;
        this.activeTimelineId = clip.id;
        this.emotionEngineActive = true;
        this.timelineStartedAtSec = performance.now() * 0.001;
        if (clip.gait) this.activeGaitMetrics = clip.gait;
        const gaitNote = clip.gait ? ` · Walk gait ${clip.gait.cadenceHz} steps/s` : '';
        const prosNote = clip.voiceProsody ? ` · Voice RMS ${Math.round(clip.voiceProsody.peakRms * 100)}% (duty ${Math.round(clip.voiceProsody.speechDutyCycle * 100)}%)` : '';
        this.studioCaptureStatus = `Captured "${clip.title}" (${clip.beats.length} beats${gaitNote}${prosNote}) · ${saved ? `Saved to performanceDataset.json (${this.performanceDataset.clips.length} clips)` : 'Cached in session'}.`;
        this.host.toast(this.studioCaptureStatus);
        this.host.onChange();
      }).catch((err) => {
        this.capturingStudioVideo = false;
        this.studioCaptureStatus = `Video capture error: ${err?.message ?? err}`;
        this.host.toast(this.studioCaptureStatus);
        this.host.onChange();
      });
      return true;
    }
    if (ds.hVengine) {
      d.voice.engine = ds.hVengine as VoiceEngineKind;
      this.host.onChange();
      return true;
    }
    if (ds.hTts) {
      d.voice.ttsProvider = ds.hTts as TtsProviderKind;
      this.host.onChange();
      return true;
    }
    if (ds.hKokoro) {
      d.voice.kokoroFallbackId = ds.hKokoro;
      this.host.onChange();
      return true;
    }
    if (ds.hVoiceTest !== undefined) {
      const line = d.personality.greeting || `Hi, I'm ${d.name}.`;
      const ef = this.currentEmotionalFrame(performance.now() * 0.001, 0.5);
      const effRate = ef ? ef.audioProsody.speakingRate : d.voice.rate;
      const effPitch = ef ? ef.audioProsody.pitchShiftSemitones : d.voice.pitch;
      const start=performance.now()/1000;
      const preview=this.preview={line,start,offset:0,rate:effRate,end:start+Math.max(2,line.length*.1/Math.max(.5,effRate))};
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(line);
          u.rate = effRate;
          u.onstart=()=>{preview.start=performance.now()/1000;preview.end=preview.start+Math.max(5,line.length*.16/Math.max(.5,effRate))};
          u.onboundary=e=>{preview.offset=e.charIndex;preview.start=performance.now()/1000};
          u.onend=u.onerror=()=>{preview.end=0};
          u.pitch = Math.max(0.5, Math.min(2, 1 + effPitch / 12));
          window.speechSynthesis.speak(u);
        } catch { /* ignore headless */ }
      }
      this.host.toast(`Speaking (${ef ? EMOTION_PRESETS[ef.dominantEmotion].label : d.voice.ttsProvider} · ${effRate.toFixed(2)}× · ${effPitch >= 0 ? '+' : ''}${effPitch.toFixed(1)} st): "${line}"`);
      return true;
    }
    if (ds.hDuplexToggle !== undefined) {
      if (this.duplexState === 'idle') {
        void this.voiceSession.start();
        this.host.toast('Live full-duplex voice booth started (barge-in VAD armed).');
      } else {
        this.voiceSession.stop();
        this.host.toast('Live full-duplex voice booth stopped.');
      }
      return true;
    }
    if (ds.hDuplexBarge !== undefined) {
      this.voiceSession.triggerBargeIn();
      this.host.toast('Triggered full-duplex barge-in interrupt.');
      return true;
    }
    if (ds.hDuplexSend !== undefined) {
      const msg = this.chatDraft.trim() || 'Introduce yourself and check your outfit rig!';
      this.chatDraft = '';
      void this.voiceSession.submitUserUtterance(msg);
      return true;
    }
    if (ds.hFoleyToggle !== undefined) {
      this.host.setFoleyEnabled(!this.host.foleyEnabled());
      this.host.onChange();
      return true;
    }
    if (ds.hToggle === 'accountEnabled') {
      d.personality.accountEnabled = !d.personality.accountEnabled;
      this.host.onChange();
      return true;
    }
    if (ds.hAnat) {
      if (ds.hAnat === 'muscleCorrectives') d.anatomy.muscleCorrectives = !d.anatomy.muscleCorrectives;
      else if (ds.hAnat === 'dualQuaternionSkinning') d.anatomy.dualQuaternionSkinning = !d.anatomy.dualQuaternionSkinning;
      else if (ds.hAnat === 'softTissue') d.anatomy.softTissue.enabled = !d.anatomy.softTissue.enabled;
      this.host.onChange();
      return true;
    }
    if (ds.hSkin) {
      const k = ds.hSkin as keyof PlajahCharacterDoc['face']['livingSkin'];
      d.face.livingSkin[k] = !d.face.livingSkin[k];
      this.host.onChange();
      return true;
    }
    if (ds.hHairSpring !== undefined) {
      d.hair.springChains = !d.hair.springChains;
      this.host.onChange();
      return true;
    }
    if (ds.hBearing) {
      d.anatomy.bearing = BEARINGS[ds.hBearing];
      this.host.onChange();
      return true;
    }
    if (ds.hFdriver) {
      d.face.driver = ds.hFdriver as FaceDriverKind;
      this.host.onChange();
      return true;
    }
    if (ds.hStudio && this.host.studioAction) {
      const action=ds.hStudio;
      if (action!=='save' && action!=='swap' && action!=='still' && action!=='sheet' && action!=='usdz') return false;
      if (this.studioBusy || this.extracting || this.verifying) { this.host.toast('Wait for the current operation to finish.'); return true; }
      this.studioBusy=true;
      this.host.toast('Preparing in Plajah...');
      void this.host.studioAction(action).then(message=>{
        if(action==='swap'){
          this.lastPanels=[]; this.lastMeasurement=null; this.lastAccuracy=null;
          this.lastAgenticReport=null; this.lastProjectedHead=false;
          this.garmentProjectionSummary=''; this.clothMounted=false;
          this.host.onChange();
        }
        this.host.toast(message);
      }).catch(err=>this.host.toast(err?.message ?? String(err))).finally(()=>{this.studioBusy=false;});
      return true;
    }
    if (ds.hExportGlb) {
      const ext = ds.hExportGlb === 'vfx' ? 'vfx' : ds.hExportGlb === 'vrm' ? 'vrm' : 'glb';
      this.host.toast(`Preparing ${ext.toUpperCase()} bundle (body + Plajah Build cloth + Forge/VRM metadata)…`);
      void this.host.exportGlb(ext).then((res) => {
        if (!res) this.host.toast('Wait for the 3D body to load before exporting GLB/VRM.');
        else this.host.toast(`Exported ${res.filename} (${(res.byteLength / (1024 * 1024)).toFixed(2)} MB).`);
      }).catch((err) => this.host.toast(`GLB export failed: ${err?.message ?? err}`));
      return true;
    }
    if (ds.hExport2d !== undefined) {
      const bundle = build2DRigBundle(d);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(d.name || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.plajah2d.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      this.host.toast(`Exported 2D Layered Mesh Rig bundle (${bundle.layers.length} layers, ${bundle.skeleton2d.length} bones).`);
      return true;
    }
    if (ds.hExportJson !== undefined) {
      const payload = JSON.stringify({ ...d, updatedAt: Date.now() }, null, 2);
      const blob = new Blob([payload], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(d.name || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.plajahchar.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      this.host.toast('Exported holistic .plajahchar.json package.');
      return true;
    }
    if (ds.hCinemaPreset) {
      this.cinemaPresetId = ds.hCinemaPreset as CinemaPresetId;
      this.cinemaPredictive = CINEMA_RENDER_PRESETS[this.cinemaPresetId].predictive.enabled;
      this.cinemaSummary = null;
      this.refreshCinemaPlan();
      this.host.onChange();
      return true;
    }
    if (ds.hCinemaPred !== undefined) {
      this.cinemaPredictive = !this.cinemaPredictive;
      this.cinemaSummary = null;
      this.refreshCinemaPlan();
      this.host.onChange();
      return true;
    }
    if (ds.hCinemaDur) {
      const sec = parseInt(ds.hCinemaDur, 10);
      if (!Number.isNaN(sec)) {
        this.cinemaDurationSec = sec;
        this.cinemaSummary = null;
        this.refreshCinemaPlan();
        this.host.onChange();
      }
      return true;
    }
    if (ds.hFarmPair) {
      if (ds.hFarmPair === 'snapdragon') {
        plajahCinemaEngine.pairFarmPeer({
          nodeId: 'peer-snapdragon-8elite',
          name: 'Android Snapdragon 8 Elite',
          transport: 'lan-webrtc',
          silicon: detectCinemaSiliconProfile({
            platform: 'android',
            socManufacturer: 'Qualcomm',
            socModel: 'SM8750 Snapdragon 8 Elite',
            gpuRenderer: 'Adreno 830',
            cpuCores: 8,
            hasHexagonNpu: true,
            hasMediaCodecHevc10: true,
            hasMediaCodecAv1: true,
            batteryPct: 84,
            isCharging: true,
          }),
          batteryPct: 84,
          isCharging: true,
          thermalState: 'nominal',
        });
        this.host.toast('Paired Snapdragon 8 Elite (Adreno + Hexagon HTP) onto LAN Render Farm.');
      } else {
        plajahCinemaEngine.pairFarmPeer({
          nodeId: 'peer-desktop-rtx',
          name: 'Studio Desktop (RTX + QSV)',
          transport: 'lan-webrtc',
          silicon: detectCinemaSiliconProfile({
            platform: 'windows',
            gpuRenderer: 'NVIDIA GeForce RTX 4080',
            cpuCores: 16,
            hasWebGpu: true,
            hasNvenc: true,
            hasIntelQsv: true,
            hasIntelNpu: true,
          }),
          thermalState: 'nominal',
        });
        this.host.toast('Paired Studio Desktop (RTX + Intel QSV + NPU) onto LAN Render Farm.');
      }
      this.cinemaSummary = null;
      this.refreshCinemaPlan();
      this.host.onChange();
      return true;
    }
    if (ds.hFarmClear !== undefined) {
      for (const p of plajahCinemaEngine.listFarmPeers()) plajahCinemaEngine.removeFarmPeer(p.nodeId);
      this.cinemaSummary = null;
      this.refreshCinemaPlan();
      this.host.toast('Disconnected paired Render Farm peers (running local silicon only).');
      this.host.onChange();
      return true;
    }
    if (ds.hCinemaCloud !== undefined) {
      const next = !(this.cinemaCloudEnabled && this.cinemaCloudConsent);
      this.cinemaCloudEnabled = next;
      this.cinemaCloudConsent = next;
      this.cinemaSummary = null;
      this.refreshCinemaPlan();
      this.host.toast(next ? 'User consent granted: Plajah Cloud GPU Burst armed for this job.' : 'Plajah Cloud GPU Burst OFF (100% local + LAN silicon).');
      this.host.onChange();
      return true;
    }
    if (ds.hCinemaExportPlan !== undefined) {
      const payload = this.cinemaSummary ?? null;
      if (payload) {
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${(d.name || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.plajahcinema.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        this.host.toast(`Exported plajah.cinema/1 graph (${payload.plan.chunkCount} GOP chunks, ${payload.farm.activeNodeCount} farm nodes).`);
      }
      return true;
    }
    if (ds.hCinemaRender !== undefined) {
      if (this.cinemaRendering || !this.host.renderCinemaVideo) return true;
      this.cinemaRendering = true;
      this.cinemaStatus = `Starting Plajah Render Cinema (${CINEMA_RENDER_PRESETS[this.cinemaPresetId].label})…`;
      this.host.onChange();
      void this.host.renderCinemaVideo({
        presetId: this.cinemaPresetId,
        durationSec: this.cinemaDurationSec,
        predictive: this.cinemaPredictive,
        onProgress: (done, total, detail) => {
          const pct = Math.round((done / Math.max(1, total)) * 100);
          this.cinemaStatus = `Rendering ${pct}% (${done}/${total})${detail ? ` · ${detail}` : ''}`;
          const elStat = document.getElementById('ad-cinema-status');
          if (elStat) elStat.textContent = this.cinemaStatus;
        },
      }).then((res) => {
        this.cinemaRendering = false;
        if (res) {
          this.cinemaStatus = `Done: ${res.filename} (${(res.sizeBytes / 1048576).toFixed(2)} MB · ${res.width}×${res.height} @ ${res.fps} fps · ${res.effectiveFps} fps effective · ${res.keyframesRendered} keys / ${res.framesSynthesized} pred · ${res.siliconLabel})`;
          this.host.toast(this.cinemaStatus);
        } else {
          this.cinemaStatus = 'Wait for the 3D character to load before rendering.';
        }
        this.host.onChange();
      }).catch((err) => {
        this.cinemaRendering = false;
        this.cinemaStatus = `Cinema render error: ${err?.message ?? err}`;
        this.host.toast(this.cinemaStatus);
        this.host.onChange();
      });
      return true;
    }
    if (ds.hExportCrowd !== undefined) {
      let pkg = this.host.exportCrowdPackage?.() ?? null;
      if (!pkg) {
        this.host.startCrowd?.({ presetId: this.crowdPresetId, count: this.crowdCount, includeAuthored: this.crowdIncludeAuthored });
        pkg = this.host.exportCrowdPackage?.() ?? null;
      }
      if (pkg) {
        const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `plajah-crowd-${pkg.presetId}-${pkg.count}.plajahcrowd.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2500);
        this.host.toast(`Exported plajah.crowd/1 package (${pkg.count} agents, ${pkg.archetypes.length} archetypes) for Plajah Render & Argilla.`);
      }
      return true;
    }
    if (ds.hCrowdToggle !== undefined) {
      const snap = this.host.getCrowdSnapshot?.();
      if (snap?.active) {
        this.host.stopCrowd?.();
        this.lastCrowdBark = null;
        this.host.toast('Stopped Live Crowd Simulation Stage (returned to solo hero view).');
      } else {
        const started = this.host.startCrowd?.({
          presetId: this.crowdPresetId,
          count: this.crowdCount,
          includeAuthored: this.crowdIncludeAuthored,
        });
        this.host.toast(started
          ? `Live Crowd Active: ${started.count} agents (${started.presetId}) in ${started.drawCalls} GPU draw calls.`
          : 'Crowd Stage unavailable.');
      }
      this.host.onChange();
      return true;
    }
    if (ds.hCrowdCount) {
      const c = parseInt(ds.hCrowdCount, 10);
      if (!Number.isNaN(c)) {
        this.crowdCount = c;
        if (this.host.getCrowdSnapshot?.()?.active) {
          this.host.startCrowd?.({ presetId: this.crowdPresetId, count: this.crowdCount, includeAuthored: this.crowdIncludeAuthored });
        }
        this.host.onChange();
      }
      return true;
    }
    if (ds.hCrowdInclude !== undefined) {
      this.crowdIncludeAuthored = !this.crowdIncludeAuthored;
      if (this.host.getCrowdSnapshot?.()?.active) {
        this.host.startCrowd?.({ presetId: this.crowdPresetId, count: this.crowdCount, includeAuthored: this.crowdIncludeAuthored });
      }
      this.host.onChange();
      return true;
    }
    if (ds.hCrowdEvent) {
      const kind = ds.hCrowdEvent as CrowdWorldEventKind;
      if (!this.host.getCrowdSnapshot?.()?.active) {
        this.host.startCrowd?.({ presetId: this.crowdPresetId, count: this.crowdCount, includeAuthored: this.crowdIncludeAuthored });
      }
      const bark = this.host.triggerCrowdEvent?.(kind) ?? null;
      this.lastCrowdBark = bark;
      this.host.toast(bark
        ? `Crowd ${kind.replace(/_/g, ' ')} → ${bark.name}: "${bark.line}"`
        : `Triggered crowd wave: ${kind.replace(/_/g, ' ')}.`);
      this.host.onChange();
      return true;
    }
    if (ds.hCopyPrompt !== undefined) {
      const text = buildHolisticSystemPrompt(d);
      void navigator.clipboard?.writeText(text).catch(() => {});
      this.host.toast('Copied compiled persona system prompt.');
      return true;
    }

    // ── Story, Lore, Writer Notebook, Acting Trainer & NPC Base-Interaction Handlers ──
    if (ds.hCastTier) {
      const s = ensureStoryProfile(d);
      s.castTier = ds.hCastTier as CharacterCastTier;
      if (s.castTier === 'npc' || s.castTier === 'background') s.npcBehavior.enabled = true;
      void this.host.saveDraft?.().catch(() => {});
      this.host.toast(`Cast tier set to ${s.castTier.toUpperCase()}.`);
      this.host.onChange();
      return true;
    }
    if (ds.hNpcPreset) {
      const preset = applyNpcArchetypePreset(d, ds.hNpcPreset);
      if (preset) {
        const dir = deriveRigDirectivesFromStory(d);
        this.actingDirector.stopScene();
        this.actingDirector.setTarget({
          surfaceEmotion: dir.restingEmotion,
          subtextEmotion: dir.subtextEmotion,
          suppression: dir.suppression,
          gazeBehavior: dir.gazeBehavior,
        });
        this.emotionEngineActive = true;
        this.lastNpcResponse = null;
        void this.host.saveDraft?.().catch(() => {});
        this.host.toast(`Applied ${preset.label} (${preset.castTier.toUpperCase()}) story, traits, gait & NPC interactions.`);
        this.host.onChange();
      }
      return true;
    }
    if (ds.hStoryApplyRig !== undefined) {
      const s = ensureStoryProfile(d);
      const dir = deriveRigDirectivesFromStory(d);
      s.preferredGaitStyle = dir.gaitStyle;
      d.voice.rate = dir.voiceHint.rate;
      d.voice.pitch = dir.voiceHint.pitch;
      d.voice.emotionExaggeration = dir.voiceHint.emotionExaggeration;
      d.voice.kokoroFallbackId = dir.voiceHint.recommendedKokoroId;
      d.voice.voiceDesignPrompt = dir.voiceHint.designPrompt;
      this.primaryEmotion = dir.restingEmotion;
      this.actingDirector.stopScene();
      this.actingDirector.setTarget({
        surfaceEmotion: dir.restingEmotion,
        subtextEmotion: dir.subtextEmotion,
        suppression: dir.suppression,
        gazeBehavior: dir.gazeBehavior,
      });
      this.emotionEngineActive = true;
      void this.host.saveDraft?.().catch(() => {});
      this.host.toast(`Applied Lore to Rig: ${dir.summary}`);
      this.host.onChange();
      return true;
    }
    if (ds.hTrainActingSave !== undefined) {
      const s = ensureStoryProfile(d);
      const cfg = this.actingDirector.config;
      const preset: TrainedActingPreset = {
        id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: `${EMOTION_PRESETS[cfg.surfaceEmotion]?.label ?? cfg.surfaceEmotion} Take #${s.trainedActingPresets.length + 1}`,
        note: `Trained for ${d.name} (${s.castTier}) · gaze ${cfg.gazeBehavior.replace(/_/g, ' ')} · gait ${s.preferredGaitStyle.replace(/_/g, ' ')}`,
        surfaceEmotion: cfg.surfaceEmotion,
        subtextEmotion: cfg.subtextEmotion,
        suppression: cfg.suppression,
        intensity: cfg.intensity,
        gazeBehavior: cfg.gazeBehavior,
        gaitStyle: s.preferredGaitStyle,
        sampleLine: d.personality.greeting || `I'm ${d.name}.`,
        createdAt: Date.now(),
      };
      s.trainedActingPresets = [preset, ...s.trainedActingPresets].slice(0, 24);
      void this.host.saveDraft?.().catch(() => {});
      this.host.toast(`Saved trained acting preset "${preset.name}" onto ${d.name}.`);
      this.host.onChange();
      return true;
    }
    if (ds.hTrainActingApply) {
      const s = ensureStoryProfile(d);
      const tp = s.trainedActingPresets.find((x) => x.id === ds.hTrainActingApply);
      if (tp) {
        s.preferredGaitStyle = tp.gaitStyle;
        this.actingDirector.stopScene();
        this.actingDirector.setTarget({
          surfaceEmotion: tp.surfaceEmotion,
          subtextEmotion: tp.subtextEmotion,
          suppression: tp.suppression,
          intensity: tp.intensity,
          gazeBehavior: tp.gazeBehavior,
        });
        this.emotionEngineActive = true;
        this.host.toast(`Performing trained preset "${tp.name}" on 3D rig.`);
        this.host.onChange();
      }
      return true;
    }
    if (ds.hTrainActingDel) {
      const s = ensureStoryProfile(d);
      s.trainedActingPresets = s.trainedActingPresets.filter((x) => x.id !== ds.hTrainActingDel);
      void this.host.saveDraft?.().catch(() => {});
      this.host.onChange();
      return true;
    }
    if (ds.hNpcEnabled !== undefined) {
      const s = ensureStoryProfile(d);
      s.npcBehavior.enabled = !s.npcBehavior.enabled;
      void this.host.saveDraft?.().catch(() => {});
      this.host.onChange();
      return true;
    }
    if (ds.hNpcSim) {
      const ev = ds.hNpcSim as NpcInteractionEvent;
      const res = evaluateNpcBaseInteraction(d, ev, this.npcSimSeed++);
      this.lastNpcResponse = res;
      this.actingDirector.stopScene();
      this.actingDirector.setTarget({
        surfaceEmotion: res.emotion,
        subtextEmotion: res.subtextEmotion,
        suppression: res.suppression,
        gazeBehavior: res.gaze,
        intensity: res.intensity,
      });
      if (res.triggerMicroExpression) this.actingDirector.triggerMicroExpression(res.subtextEmotion ?? res.emotion);
      if (res.triggerPreBreath) this.actingDirector.triggerPrePhonationBreath(0.26);
      this.emotionEngineActive = true;
      if (res.shouldSpeak && res.line) {
        void this.voiceStudio.synthesizeAndAuditionLine(
          { id: `npc-${ev}`, label: `NPC ${ev}`, emotion: res.emotion, subtext: res.subtextEmotion, text: res.line },
          this.actingDirector,
        );
      } else {
        this.host.toast(`NPC ${ev}: silent ${res.emotion.replace(/_/g, ' ')} reaction (low talkativeness).`);
      }
      this.host.onChange();
      return true;
    }
    if (ds.hRelAdd !== undefined) {
      const s = ensureStoryProfile(d);
      if (this.relDraftName.trim()) {
        s.relationships.push({
          withName: this.relDraftName.trim(),
          kind: this.relDraftKind.trim() || 'Bond',
          dynamic: this.relDraftDynamic.trim() || 'Connected in the world.',
        });
        this.relDraftName = '';
        this.relDraftDynamic = '';
        void this.host.saveDraft?.().catch(() => {});
        this.host.onChange();
      }
      return true;
    }
    if (ds.hRelDel !== undefined) {
      const s = ensureStoryProfile(d);
      const idx = parseInt(ds.hRelDel, 10);
      if (!Number.isNaN(idx)) s.relationships.splice(idx, 1);
      void this.host.saveDraft?.().catch(() => {});
      this.host.onChange();
      return true;
    }
    if (ds.hNoteAdd !== undefined) {
      if (!this.noteDraftBody.trim() && !this.noteDraftTitle.trim()) {
        this.host.toast('Write a note title or body first.');
        return true;
      }
      const entry = addCharacterNotebookEntry(d, {
        kind: this.noteDraftKind,
        title: this.noteDraftTitle.trim() || `${d.name} ${this.noteDraftKind.replace(/_/g, ' ')}`,
        body: this.noteDraftBody.trim(),
        pinned: this.noteDraftKind === 'backstory' || this.noteDraftKind === 'acting_note',
      });
      this.noteDraftTitle = '';
      this.noteDraftBody = '';
      void this.host.saveDraft?.().catch(() => {});
      this.host.toast(`Saved note "${entry.title}" onto ${d.name}'s rig.`);
      this.host.onChange();
      return true;
    }
    if (ds.hNotePin) {
      const s = ensureStoryProfile(d);
      const item = s.notebook.find((n) => n.id === ds.hNotePin);
      if (item) {
        item.pinned = !item.pinned;
        item.updatedAt = Date.now();
        void this.host.saveDraft?.().catch(() => {});
        this.host.onChange();
      }
      return true;
    }
    if (ds.hNoteDel) {
      const s = ensureStoryProfile(d);
      s.notebook = s.notebook.filter((n) => n.id !== ds.hNoteDel);
      void this.host.saveDraft?.().catch(() => {});
      this.host.onChange();
      return true;
    }
    if (ds.hStorySyncNotebook !== undefined) {
      const s = ensureStoryProfile(d);
      const key = notebookKey('plajahCharacterNotebook');
      let synced = 0;
      for (const note of s.notebook) {
        saveEntry(key, {
          id: `char:${d.id}:${note.id}`,
          title: `${d.name} · ${note.title}`,
          content: note.body,
          category: note.kind,
          tags: ['character-rigger', s.castTier, ...note.tags],
          isPinned: Boolean(note.pinned),
          createdAt: note.createdAt,
          updatedAt: note.updatedAt,
        });
        synced++;
      }
      this.storySyncNote = `Synced ${synced} character note(s) into Plajah Notebook (${key}).`;
      this.host.toast(this.storySyncNote);
      this.host.onChange();
      return true;
    }
    if (ds.hStoryExportWorld !== undefined) {
      const payload = buildCharacterWorldSyncPayload(d);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(d.name || 'character').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.world-sync.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      this.storySyncNote = `Exported World Hub payload (${payload.lore.length} lore/notebook entries) for Plajah Worlds, Fabula & Lorea.`;
      this.host.toast(this.storySyncNote);
      this.host.onChange();
      return true;
    }

    // ── Voice Studio: Model Casting Lab & Mic Line-Recording Booth Handlers ──
    if (ds.hVoicePreset) {
      this.voiceStudio.applyCastingPreset(ds.hVoicePreset);
      return true;
    }
    if (ds.hCueAudition) {
      const cue = this.getActiveScriptCues(d).find((c) => c.id === ds.hCueAudition);
      if (cue) {
        this.emotionEngineActive = true;
        void this.voiceStudio.synthesizeAndAuditionLine(cue, this.actingDirector);
      }
      return true;
    }
    if (ds.hCueRecord) {
      const cue = this.getActiveScriptCues(d).find((c) => c.id === ds.hCueRecord);
      if (cue) {
        this.emotionEngineActive = true;
        if (this.voiceStudio.isRecording && this.voiceStudio.recordingCueId === cue.id) {
          void this.voiceStudio.stopRecordingLine(cue);
        } else if (!this.voiceStudio.isRecording) {
          void this.voiceStudio.startRecordingLine(cue, this.actingDirector);
        }
      }
      return true;
    }
    if (ds.hCueAdd !== undefined) {
      if (!this.newCueText.trim()) {
        this.host.toast('Type dialogue text before adding a script cue.');
        return true;
      }
      this.customScriptCues.push({
        id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        label: this.newCueLabel.trim() || `Line ${this.customScriptCues.length + 1}`,
        emotion: this.newCueEmotion,
        subtext: null,
        text: this.newCueText.trim(),
      });
      this.newCueText = '';
      this.host.toast('Added script line to Voice Studio cue sheet.');
      this.host.onChange();
      return true;
    }
    if (ds.hTakePlay) {
      if (this.voiceStudio.activeTakeId === ds.hTakePlay) {
        this.voiceStudio.stopPlayback();
      } else {
        this.emotionEngineActive = true;
        void this.voiceStudio.playTakeOnRig(ds.hTakePlay, this.actingDirector);
      }
      return true;
    }
    if (ds.hTakeStop !== undefined) {
      this.voiceStudio.stopPlayback();
      return true;
    }
    if (ds.hTakeHero) {
      this.voiceStudio.starHeroTake(ds.hTakeHero);
      return true;
    }
    if (ds.hTakeClone) {
      this.voiceStudio.bindTakeAsCloneReference(ds.hTakeClone);
      return true;
    }
    if (ds.hTakeDel) {
      this.voiceStudio.deleteTake(ds.hTakeDel);
      return true;
    }
    return false;
  }

  input(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): boolean {
    const ds = el.dataset;
    const d = this.host.doc();

    if(ds.hDialogue){this.dialogueDrafts.set(ds.hDialogue,el.value);return true}
    if (ds.hPromptText !== undefined) {
      this.promptText = el.value;
      return true;
    }
    if (ds.hPhys && el instanceof HTMLInputElement) {
      const v = parseFloat(el.value);
      const k = ds.hPhys;
      if (k === 'exertion') this.physExertion = v;
      else if (k === 'flush') this.physFlush = v;
      else if (k === 'sweat') this.physSweat = v;
      else if (k === 'veins') this.physVeins = v;
      else if (k === 'sss') this.physSss = v;
      else if (k === 'wrinkleAmp') this.physWrinkleAmp = v;
      else if (k === 'manualFlex') this.physManualFlex = v;
      else if (k === 'muscleStrength') this.physMuscleStrength = v;
      else if (k === 'xray') {
        this.physXRay = v;
        this.host.setXRayCutaway?.(v);
      }
      el.style.setProperty('--fill', `${((v - parseFloat(el.min)) / Math.max(1e-6, parseFloat(el.max) - parseFloat(el.min))) * 100}%`);
      const out = el.parentElement?.querySelector('output');
      if (out) out.textContent = k === 'xray' ? (v <= 0.02 ? 'Opaque' : `${Math.round(v * 100)}% Glass`) : k === 'flush' ? `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` : `${Math.round(v * 100)}%`;
      return true;
    }
    if (ds.hEmSubtext !== undefined && el instanceof HTMLSelectElement) {
      const sub = (el.value || null) as EmotionId | null;
      this.secondaryEmotion = (el.value || '') as EmotionId | '';
      this.actingDirector.stopScene();
      this.actingDirector.setTarget({
        subtextEmotion: sub,
        suppression: sub && this.actingDirector.config.suppression < 0.15 ? 0.65 : this.actingDirector.config.suppression,
      });
      this.emotionEngineActive = true;
      this.activeTimelineId = '';
      this.host.onChange();
      return true;
    }
    if (ds.hEmSec !== undefined && el instanceof HTMLSelectElement) {
      this.secondaryEmotion = (el.value || '') as EmotionId | '';
      this.actingDirector.setTarget({ subtextEmotion: (el.value || null) as EmotionId | null });
      this.emotionEngineActive = true;
      this.activeTimelineId = '';
      this.host.onChange();
      return true;
    }
    if (ds.hEmTimeline !== undefined && el instanceof HTMLSelectElement) {
      this.activeTimelineId = el.value;
      if (el.value) this.actingDirector.stopScene();
      this.emotionEngineActive = true;
      this.timelineStartedAtSec = performance.now() * 0.001;
      const cap = this.performanceDataset.clips.find((c) => c.id === el.value);
      if (cap?.gait) this.activeGaitMetrics = cap.gait;
      this.host.onChange();
      return true;
    }
    if (ds.hStudioVid !== undefined && el instanceof HTMLSelectElement) {
      this.selectedStudioVideoId = el.value;
      this.host.onChange();
      return true;
    }
    if (ds.hEmslider && el instanceof HTMLInputElement) {
      const v = parseFloat(el.value);
      if (ds.hEmslider === 'blend') this.secondaryBlend = v;
      else if (ds.hEmslider === 'intensity') {
        this.emotionIntensity = v;
        this.actingDirector.setTarget({ intensity: v });
      } else if (ds.hEmslider === 'suppression') {
        this.actingDirector.setTarget({ suppression: v });
      } else if (ds.hEmslider === 'asymmetry') {
        this.actingDirector.setTarget({ asymmetryBias: v });
      }
      this.emotionEngineActive = true;
      el.style.setProperty('--fill', `${((v - parseFloat(el.min)) / (parseFloat(el.max) - parseFloat(el.min))) * 100}%`);
      const out = el.parentElement?.querySelector('output');
      if (out) out.textContent = ds.hEmslider === 'asymmetry' ? `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` : `${Math.round(v * 100)}%`;
      return true;
    }

    if (ds.hPhoto && el instanceof HTMLInputElement && el.files?.[0]) {
      const file = el.files[0];
      const url = URL.createObjectURL(file);
      if (ds.hPhoto === 'photo') {
        this.capturePhotoFile = file;
        this.captureThumb = url;
        d.sources.photo = file.name;
        void this.host.loadPhotoTo2DPuppet(file);
        this.captureStatus = `Loaded portrait/photo ${file.name}. Add a turnaround sheet, head sheet, or video, then press "Run Holistic Extraction".`;
      } else if (ds.hPhoto === 'turnaround') {
        this.captureTurnaroundFile = file;
        if (!this.captureThumb) this.captureThumb = url;
        d.sources.turnaround = file.name;
        this.captureStatus = `Loaded turnaround sheet ${file.name} — will auto-split Front / 3/4 / Profile / Back panels on extraction.`;
      } else if (ds.hPhoto === 'headSheet') {
        this.captureHeadSheetFile = file;
        if (!this.captureThumb) this.captureThumb = url;
        d.sources.headSheet = file.name;
        this.captureStatus = `Loaded head/expression sheet ${file.name} — will split neutral Front / 3/4 / Profile + expression panels on extraction.`;
      } else if (ds.hPhoto === 'flatLay') {
        this.captureFlatLayFile = file;
        d.sources.flatLay = file.name;
        this.captureStatus = `Loaded flat-lay ${file.name} for unoccluded garment & prop texture painting.`;
      } else if (ds.hPhoto === 'video') {
        this.captureVideoFile = file;
        d.sources.video = file.name;
        this.captureStatus = `Loaded character video ${file.name} — will sample canonical turnaround & peak expression keyframes on extraction.`;
      }
      this.host.onChange();
      return true;
    }
    if (ds.hSplatPly !== undefined && el instanceof HTMLInputElement && el.files?.[0]) {
      const file = el.files[0];
      void this.host.loadSplatPly(file).then((n) => {
        d.mediums.splatRef = file.name;
        this.captureStatus = `Loaded 3DGS .ply (${n.toLocaleString()} Gaussians) from ${file.name}.`;
        this.host.toast(this.captureStatus);
        this.host.onChange();
      }).catch((err) => {
        this.captureStatus = `Could not parse .ply: ${err?.message ?? err}`;
        this.host.toast(this.captureStatus);
        this.host.onChange();
      });
      return true;
    }
    if (ds.hVoiceSample !== undefined && el instanceof HTMLInputElement && el.files?.[0]) {
      d.voice.voicePromptAudioRef = el.files[0].name;
      this.host.toast(`Voice clone sample attached: ${el.files[0].name}`);
      this.host.onChange();
      return true;
    }
    if (ds.hVslider && el instanceof HTMLInputElement) {
      const v = parseFloat(el.value);
      const key = ds.hVslider as 'rate' | 'pitch' | 'emotionExaggeration' | 'bargeInMs';
      d.voice[key] = v;
      el.style.setProperty('--fill', `${((v - parseFloat(el.min)) / (parseFloat(el.max) - parseFloat(el.min))) * 100}%`);
      const out = el.parentElement?.querySelector('output');
      if (out) out.textContent = key === 'rate' ? `${v.toFixed(2)}×` : key === 'pitch' ? `${v >= 0 ? '+' : ''}${v.toFixed(1)} st` : key === 'bargeInMs' ? `${Math.round(v)} ms` : `${Math.round(v * 100)}%`;
      return true;
    }
    if (ds.hTrait && el instanceof HTMLInputElement) {
      const v = parseFloat(el.value);
      const key = ds.hTrait as keyof PlajahCharacterDoc['personality']['traits'];
      d.personality.traits[key] = v;
      el.style.setProperty('--fill', `${v * 100}%`);
      const out = el.parentElement?.querySelector('output');
      if (out) out.textContent = `${Math.round(v * 100)}%`;
      return true;
    }
    if (ds.hText === 'voiceDesignPrompt') {
      d.voice.voiceDesignPrompt = el.value;
      return true;
    }
    if (ds.hChatDraft !== undefined) {
      this.chatDraft = el.value;
      return true;
    }
    if (ds.hPtext) {
      const k = ds.hPtext as 'archetype' | 'pronouns' | 'greeting' | 'bio' | 'lore';
      d.personality[k] = el.value;
      return true;
    }
    if (ds.hStoryText) {
      const s = ensureStoryProfile(d);
      const k = ds.hStoryText as 'worldName' | 'faction' | 'occupation' | 'homeLocation' | 'want' | 'need' | 'fear' | 'flaw' | 'arcSummary';
      s[k] = el.value;
      if (k === 'homeLocation') s.npcBehavior.homeZone = el.value;
      return true;
    }
    if (ds.hStorySelect === 'preferredGaitStyle' && el instanceof HTMLSelectElement) {
      const s = ensureStoryProfile(d);
      s.preferredGaitStyle = el.value as GaitStyleId;
      this.host.onChange();
      return true;
    }
    if (ds.hNpcSelect && el instanceof HTMLSelectElement) {
      const s = ensureStoryProfile(d);
      if (ds.hNpcSelect === 'routine') s.npcBehavior.routine = el.value as NpcRoutineId;
      else if (ds.hNpcSelect === 'socialAttitude') s.npcBehavior.socialAttitude = el.value as NpcSocialAttitude;
      this.host.onChange();
      return true;
    }
    if (ds.hNpcSlider && el instanceof HTMLInputElement) {
      const s = ensureStoryProfile(d);
      const v = parseFloat(el.value);
      if (ds.hNpcSlider === 'talkativeness') s.npcBehavior.talkativeness = v;
      else if (ds.hNpcSlider === 'reactivity') s.npcBehavior.reactivity = v;
      el.style.setProperty('--fill', `${v * 100}%`);
      const out = el.parentElement?.querySelector('output');
      if (out) out.textContent = `${Math.round(v * 100)}%`;
      return true;
    }
    if (ds.hNpcTopics !== undefined) {
      const s = ensureStoryProfile(d);
      s.npcBehavior.topics = el.value.split(';').map((x) => x.trim()).filter(Boolean);
      return true;
    }
    if (ds.hRelDraft) {
      if (ds.hRelDraft === 'name') this.relDraftName = el.value;
      else if (ds.hRelDraft === 'kind') this.relDraftKind = el.value;
      else if (ds.hRelDraft === 'dynamic') this.relDraftDynamic = el.value;
      return true;
    }
    if (ds.hNoteKind !== undefined && el instanceof HTMLSelectElement) {
      this.noteDraftKind = el.value as CharacterNoteKind;
      return true;
    }
    if (ds.hNoteTitle !== undefined) {
      this.noteDraftTitle = el.value;
      return true;
    }
    if (ds.hNoteBody !== undefined) {
      this.noteDraftBody = el.value;
      return true;
    }
    if (ds.hVoiceEndpoint !== undefined) {
      this.voiceStudio.localTtsEndpoint = el.value;
      return true;
    }
    if (ds.hVoiceFx !== undefined && el instanceof HTMLSelectElement) {
      this.voiceStudio.voiceFxPreset = el.value as VoiceEffectId;
      return true;
    }
    if (ds.hCueNewLabel !== undefined) {
      this.newCueLabel = el.value;
      return true;
    }
    if (ds.hCueNewText !== undefined) {
      this.newCueText = el.value;
      return true;
    }
    if (ds.hCrowdPreset !== undefined && el instanceof HTMLSelectElement) {
      this.crowdPresetId = el.value as CrowdFormationPresetId;
      if (this.host.getCrowdSnapshot?.()?.active) {
        this.host.startCrowd?.({ presetId: this.crowdPresetId, count: this.crowdCount, includeAuthored: this.crowdIncludeAuthored });
      }
      this.host.onChange();
      return true;
    }
    if (ds.hCueNewEmotion !== undefined && el instanceof HTMLSelectElement) {
      this.newCueEmotion = el.value as EmotionId;
      return true;
    }
    return false;
  }

  /** Synthesize a live 3D Human OR Argilla Creature/Hybrid immediately from plain English text. */
  runPromptBuild(rawText: string): PromptCharacterResult {
    const res = buildCharacterFromPrompt(rawText, this.host.doc());
    this.lastPromptResult = res;
    this.primaryEmotion = res.suggestedEmotion;
    this.activeTimelineId = '';
    this.emotionEngineActive = true;
    if (res.kind === 'animal' && res.animal) {
      const stats = this.host.showAnimal?.(res.animal) ?? null;
      this.lastCreatureStats = stats;
      this.promptStatus = stats
        ? `${res.summary} · Built ${stats.triangles.toLocaleString()} tris, ${stats.bones} bones, ${stats.muscles} muscles, ${stats.furShells} fur shells in ${stats.buildMs} ms.`
        : res.summary;
    } else if (res.kind === 'creature') {
      const stats = this.host.showPromptCreature?.(res) ?? null;
      this.lastCreatureStats = stats;
      this.promptStatus = stats
        ? `${res.summary} · Built ${stats.triangles.toLocaleString()} tris, ${stats.bones} bones, ${stats.muscles} muscles, ${stats.furShells} fur shells in ${stats.buildMs} ms.`
        : res.summary;
    } else {
      this.host.exitPromptCreature?.();
      this.lastCreatureStats = null;
      this.host.clearGarmentTextures?.();
      this.garmentProjectionSummary = '';
      this.host.applyExtractedDoc(res.doc);
      if (res.anatomicalShapes) this.host.applyAnatomicalShapes?.(res.anatomicalShapes);
      this.promptStatus = res.summary;
    }
    this.host.toast(this.promptStatus);
    this.host.onChange();
    return res;
  }
}
