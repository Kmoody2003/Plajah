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
import type { ClothSimSpec } from '../../../playkit/character/clothSim';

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
  loadPhotoToFace(file: Blob): Promise<void>;
  loadPhotoTo2DPuppet(file: Blob): Promise<void>;
  applyExtractedDoc(doc: PlajahCharacterDoc): void;
  setLiveFaceChannels(channels: Record<string, number>): void;
  drapeAndMountBuildCloth(): Promise<BuildClothMountSummary | null>;
  clearBuildCloth(): void;
  foleyEnabled(): boolean;
  setFoleyEnabled(on: boolean): void;
  exportGlb(ext: 'glb' | 'vrm'): Promise<{ filename: string; byteLength: number } | null>;
  mountedClothSpecs(): readonly ClothSimSpec[];
  loadSplatPly(file: Blob): Promise<number>;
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

export class HolisticTabsController {
  probe: LocalEngineProbe = {
    npuOnline: false,
    npuDevices: [],
    rtxOnline: false,
    rtxVramTotalGb: 0,
    rtxTempC: null,
    rtxBackends: [],
    checkedAt: 0,
  };
  captureStatus = 'Drop a single photo for 2-second 3DGS + 2D rig extraction, or add a turnaround & flat-lay for Forge parity.';
  extracting = false;
  drapeSummary = '';
  draping = false;
  clothMounted = false;
  capturePhotoFile: File | null = null;
  voiceSession: HolisticVoiceSession;
  duplexState: DuplexSessionState = 'idle';
  duplexNote = 'Idle — press Start Live Duplex for real-time voice + Audio2Face barge-in.';
  duplexTurns: DuplexTurn[] = [];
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
    void this.probeLocalRuntimes();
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
      title: 'Capture & Extract',
      subtitle: 'One photo → instant 3DGS preview + layered muscle, hair, Plajah Build cloth, and 2D rig.',
      body: `
        <div class="ad-eyebrow">Local Multi-Chip Status</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>Vision Lane (:51125)</span><b>${esc(ovBadge)}</b></div>
          <div class="ad-metric"><span>3D / Splat Lane (:51124)</span><b>${esc(rtxBadge)}</b></div>
          <div class="ad-metric"><span>Scheduled Tier</span><b>${esc(plan.tier)} · ${plan.thermalPaused ? 'Thermal Pause (≥86°C)' : 'Ready'}</b></div>
        </div>
        <div class="ad-chips" style="margin-top:8px">
          <button class="ad-chip" data-h-probe>Refresh Hardware</button>
        </div>

        <div class="ad-eyebrow">Input Artwork</div>
        <div class="ad-drop-grid">
          <label class="ad-drop">
            ${this.captureThumb ? `<img src="${this.captureThumb}" alt="Photo"/>` : '<strong>Single Photo</strong><span>Fast 1-shot 3D + 2D</span>'}
            <input type="file" accept="image/*" data-h-photo="photo" hidden/>
          </label>
          <label class="ad-drop">
            <strong>Turnaround</strong><span>Optional F/S/B sheet</span>
            <input type="file" accept="image/*" data-h-photo="turnaround" hidden/>
          </label>
          <label class="ad-drop">
            <strong>Flat-Lay</strong><span>Optional outfit/props</span>
            <input type="file" accept="image/*" data-h-photo="flatLay" hidden/>
          </label>
        </div>

        <div class="ad-eyebrow">Target Mediums</div>
        <div class="ad-chips">
          ${chip('data-h-medium="mode3d"', '3D Layered + 3DGS', d.mediums.mode3d)}
          ${chip('data-h-medium="mode2d"', '2D Layered Mesh Rig', d.mediums.mode2d)}
        </div>

        <div class="ad-eyebrow">First-Run Extraction Pipeline</div>
        <ol class="ad-steps">
          <li><b>0. Perception (${esc(plan.perceptionLane.matting.device)})</b> — ${esc(plan.perceptionLane.matting.model)} + ${esc(plan.perceptionLane.depth.model)} + ${esc(plan.perceptionLane.segmentation.model)}</li>
          <li><b>1. Body & Skeleton</b> — SAM 3D Body (MHR INT8/FP16) → Unified 62-Joint Rig + 30 SDF Muscles</li>
          <li><b>2. Instant 3DGS Oracle</b> — LHM++ / GUAVA (~2 s animatable splat preview)</li>
          <li><b>3. Wardrobe, Hair & 2D</b> — SewFormer → Plajah Build WebGPU XPBD Cloth + HairStep Strands + See-through 2D</li>
        </ol>
        <div class="ad-chips" style="margin-top:10px">
          <button class="ad-chip" data-h-run-extract aria-pressed="true" ${this.extracting ? 'disabled' : ''}>${this.extracting ? 'Extracting Rig + Build Cloth…' : 'Run Holistic Extraction'}</button>
          <button class="ad-chip" data-h-preview="3d_splat" aria-pressed="${d.mediums.activePreview === '3d_splat'}">Splat View</button>
          <button class="ad-chip" data-h-preview="2d_rig" aria-pressed="${d.mediums.activePreview === '2d_rig'}">2D Rig View</button>
          <label class="ad-chip ad-file">Load 3DGS .ply<input type="file" accept=".ply" data-h-splat-ply hidden/></label>
        </div>
        <div class="ad-note">${esc(this.captureStatus)}</div>
      `,
    };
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

  // ── 3. VOICE & PERSONALITY TAB ───────────────────────────────────────────────────────────────────────────────

  voiceHtml(): { title: string; subtitle: string; body: string } {
    const d = this.host.doc();
    const v = d.voice;
    const p = d.personality;
    const plan = this.plan();
    const promptPreview = buildHolisticSystemPrompt(d);

    return {
      title: 'Voice & Personality',
      subtitle: 'Rig the voice, real-time full-duplex interaction, Audio2Face-3D, foley sound, and living persona.',
      body: `
        <div class="ad-eyebrow">Full-Duplex Interaction Mode</div>
        <div class="ad-chips">
          ${chip('data-h-vengine="cascade_local"', '8 GB Split-Chip Duplex', v.engine === 'cascade_local')}
          ${chip('data-h-vengine="personaplex_duplex"', 'NVIDIA PersonaPlex-7B (16GB+)', v.engine === 'personaplex_duplex')}
          ${chip('data-h-vengine="cloud_consent"', 'Cloud Consent', v.engine === 'cloud_consent')}
        </div>
        <div class="ad-note"><b>Active budget:</b> ${esc(plan.liveStageBudget.asr.model)} → ${esc(plan.liveStageBudget.brain.model)} → ${esc(plan.liveStageBudget.tts.model)} + ${esc(plan.liveStageBudget.faceDriver.model)} (~${plan.liveStageBudget.estimatedRtxVramGb} GB RTX).</div>

        <div class="ad-eyebrow">Voice Synthesis & Zero-Shot Clone</div>
        <div class="ad-chips">
          ${(['chatterbox', 'qwen3_tts', 'kokoro', 'native'] as TtsProviderKind[]).map((id) =>
            chip(`data-h-tts="${id}"`, id === 'chatterbox' ? 'Chatterbox (Clone)' : id === 'qwen3_tts' ? 'Qwen3-TTS (Design)' : id === 'kokoro' ? 'Kokoro-82M (0 VRAM)' : 'Native WinUI', v.ttsProvider === id),
          ).join('')}
        </div>
        <div class="ad-chips" style="margin-top:8px">
          <label class="ad-chip ad-file">Upload 3–10s Voice Sample<input type="file" accept="audio/*" data-h-voice-sample hidden/></label>
          <button class="ad-chip" data-h-voice-test aria-pressed="true">Speak Greeting & Drive Face</button>
        </div>

        <div class="ad-eyebrow">Live Full-Duplex Booth (Mic VAD Barge-In + Audio2Face)</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>Duplex State</span><b>${esc(this.duplexState.toUpperCase())}${this.voiceSession.bargeInCount ? ` · ${this.voiceSession.bargeInCount} barge-in` : ''}</b></div>
        </div>
        <div class="ad-chips" style="margin-top:8px">
          <button class="ad-chip" data-h-duplex-toggle aria-pressed="${this.duplexState !== 'idle'}">${this.duplexState === 'idle' ? 'Start Live Duplex' : 'Stop Live Duplex'}</button>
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

  // ── 4. RIG, MUSCLE, PHYSICS & 2D/3D PARITY TAB ───────────────────────────────────────────────────────────────

  rigHtml(): { title: string; subtitle: string; body: string } {
    const d = this.host.doc();
    const t = d.anatomy.tune;

    return {
      title: 'Rig, Muscle & 2D/3D',
      subtitle: 'Unified bodyContract v2 ↔ forge58 ↔ MHR skeleton, SDF muscles, living skin, and 2D layered mesh rig.',
      body: `
        <div class="ad-eyebrow">Active Stage Medium</div>
        <div class="ad-chips">
          ${chip('data-h-preview="3d_layered"', '3D Layered Mesh', d.mediums.activePreview === '3d_layered')}
          ${chip('data-h-preview="3d_splat"', '3DGS Splat', d.mediums.activePreview === '3d_splat')}
          ${chip('data-h-preview="2d_rig"', '2D Mesh Rig', d.mediums.activePreview === '2d_rig')}
        </div>

        <div class="ad-eyebrow">Unified Skeleton & Forge Anatomy</div>
        <div class="ad-card-stack">
          <div class="ad-metric"><span>Contract</span><b>${esc(d.anatomy.contract)} ↔ forge58 ↔ MHR</b></div>
          <div class="ad-metric"><span>Forge Tune</span><b>${t.height.toFixed(2)} m · build ${t.build.toFixed(2)} · mus ${Math.round(t.musculature * 100)}%</b></div>
          <div class="ad-metric"><span>2D Layers</span><b>${d.rig2d.layers.length} depth-ordered skeletal layers</b></div>
        </div>

        <div class="ad-eyebrow">Muscle, Flesh & Living Skin</div>
        <div class="ad-chips">
          ${chip('data-h-anat="muscleCorrectives"', '30 SDF Muscle Correctives', d.anatomy.muscleCorrectives)}
          ${chip('data-h-anat="dualQuaternionSkinning"', 'Dual-Quaternion Skinning', d.anatomy.dualQuaternionSkinning)}
          ${chip('data-h-anat="softTissue"', 'Soft-Tissue Jiggle', d.anatomy.softTissue.enabled)}
          ${chip('data-h-skin="wrinkles"', 'Living Skin Wrinkles', d.face.livingSkin.wrinkles)}
          ${chip('data-h-skin="sss"', 'Subsurface Flesh SSS', d.face.livingSkin.sss)}
          ${chip('data-h-hair-spring="1"', 'Hair Spring Chains', d.hair.springChains)}
        </div>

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

  exportHtml(): { title: string; subtitle: string; body: string } {
    const d = this.host.doc();
    const specs = this.host.mountedClothSpecs();
    const report = evaluateExportReadiness(d, { mountedClothSpecs: specs });

    return {
      title: 'Export & Ship',
      subtitle: 'One holistic character package usable across Games, VTuber, Fabula 2D/3D, Chora, and Profiles.',
      body: `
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
          <button class="ad-chip" data-h-copy-prompt>Copy Persona Prompt</button>
        </div>
      `,
    };
  }

  // ── EVENTS ───────────────────────────────────────────────────────────────────────────────────────────────────

  click(el: HTMLElement): boolean {
    const ds = el.dataset;
    const d = this.host.doc();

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
      if (this.extracting) return true;
      const plan = this.plan();
      if (!this.capturePhotoFile) {
        this.captureStatus = plan.thermalPaused
          ? `GPU thermal guard active (${this.probe.rtxTempC}°C ≥ 86°C). Drop a photo first, then run safe Arc/CPU perception.`
          : 'Drop a Single Photo above first — then extraction infers body proportions, skin/hair, Plajah Build sewing patterns + fabrics, and 2D layers in one pass.';
        d.anatomy.tune = slidersToHumanTune(d.anatomy.sliders);
        this.host.toast(this.captureStatus);
        this.host.onChange();
        return true;
      }
      this.extracting = true;
      this.captureStatus = `Running multi-chip extraction on ${this.capturePhotoFile.name}…`;
      this.host.onChange();
      void extractHolisticCharacterFromPhoto({ blob: this.capturePhotoFile }, d).then(async (res) => {
        this.host.applyExtractedDoc(res.doc);
        const mounted = await this.host.drapeAndMountBuildCloth();
        this.clothMounted = !!mounted;
        this.extracting = false;
        this.captureStatus = mounted
          ? `${res.summary} · Mounted live ${mounted.backend.toUpperCase()} XPBD cloth (${mounted.simMs} ms).`
          : res.summary;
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
      this.host.triggerSpeakingPulse(Math.max(1.6, line.length * 0.065));
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(line);
          u.rate = d.voice.rate;
          u.pitch = Math.max(0.5, Math.min(2, 1 + d.voice.pitch / 12));
          window.speechSynthesis.speak(u);
        } catch { /* ignore headless */ }
      }
      this.host.toast(`Testing voice (${d.voice.ttsProvider} / fallback ${d.voice.kokoroFallbackId}): "${line}"`);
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
    if (ds.hExportGlb) {
      const ext = ds.hExportGlb === 'vrm' ? 'vrm' : 'glb';
      this.host.toast(`Building binary .${ext.toUpperCase()} bundle (body + Plajah Build cloth + Forge/VRM metadata)…`);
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
    if (ds.hCopyPrompt !== undefined) {
      const text = buildHolisticSystemPrompt(d);
      void navigator.clipboard?.writeText(text).catch(() => {});
      this.host.toast('Copied compiled persona system prompt.');
      return true;
    }
    return false;
  }

  input(el: HTMLInputElement | HTMLTextAreaElement): boolean {
    const ds = el.dataset;
    const d = this.host.doc();

    if (ds.hPhoto && el instanceof HTMLInputElement && el.files?.[0]) {
      const file = el.files[0];
      const url = URL.createObjectURL(file);
      if (ds.hPhoto === 'photo') {
        this.capturePhotoFile = file;
        this.captureThumb = url;
        d.sources.photo = file.name;
        void this.host.loadPhotoToFace(file);
        void this.host.loadPhotoTo2DPuppet(file);
        this.captureStatus = `Loaded ${file.name}. Face landmarks & 2D puppet synced — press "Run Holistic Extraction" for full 3D + Plajah Build cloth + 2D layers.`;
      } else if (ds.hPhoto === 'turnaround') {
        d.sources.turnaround = file.name;
        this.captureStatus = `Loaded turnaround ${file.name} for multi-view Forge scoring.`;
      } else if (ds.hPhoto === 'flatLay') {
        d.sources.flatLay = file.name;
        this.captureStatus = `Loaded flat-lay ${file.name} for unoccluded garment & prop painting.`;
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
      const k = ds.hPtext as 'archetype' | 'pronouns' | 'greeting' | 'bio';
      d.personality[k] = el.value;
      return true;
    }
    return false;
  }
}
