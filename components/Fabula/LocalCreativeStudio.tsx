// LocalCreativeStudio.tsx — Plajah's local creative studio for Fabula and Tela.
// Delivers high-end cinematic stills, 3D relighting, and micro-texture enhancement natively on-device.
// 100% Native Plajah Platform: zero external vendor dependencies.

import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Sun,
  Maximize2,
  Film,
  Layers,
  Wand2,
  Cpu,
  CheckCircle2,
  AlertCircle,
  Play,
  RotateCw,
  Sliders,
  Image as ImageIcon,
  Download,
  PlusCircle,
  HardDrive,
  Folder,
  FolderOpen,
  History,
  Clock,
  Trash2,
  Heart,
  Copy,
  Check,
  Search,
  ExternalLink
} from 'lucide-react';
import {
  savePaiGeneration,
  getPaiGenerations,
  subscribePaiGenerations,
  deletePaiGeneration,
  toggleFavoritePaiGeneration,
  type PaiGenerationItem
} from '../../services/localAi/paiGenerationHistory';
import { getLocalEngineStatus, LocalEngineStatus } from '../../services/localAi/localEngineDiscovery';
import { executeCreativeStudioTask } from '../../services/localAi/creativeStudioBridge';
import {
  RECOMMENDED_MODELS,
  auditInstalledModels,
  installModel,
  ModelPackage,
  getModelStorageInfo,
  pickModelStorageDirectory,
  setModelStorageDirectory,
  ModelStorageInfo,
} from '../../services/localAi/localModelInstaller';
import { enhancePromptWithAi } from '../../services/localAi/promptEnhancer';
import { wanVideoEngine } from '../../services/video/wanVideoEngine';
import { plajahLoraRegistry, type PlajahLora, CURATED_FLUX_LORAS } from '../../services/localAi/plajahLoraRegistry';
import { listSavedCharacters, type CharacterSheet } from '../../services/story/characterBible';
import { TelaComicStudio } from '../tela/TelaComicStudio';
import type { DirectorialLens, DirectorialLighting, DirectorialCameraAngle } from '../../services/localAi/plajahPipelineEngine';
import { TelaLookGallery } from '../tela/color/TelaLookGallery';
import { getLutById } from '../../services/color/cinematicLutLibrary';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

/** What the host can show while the studio is minimised (a progress rail, a toolbar chip). */
export interface LocalCreativeStudioProgress { loading: boolean; pct: number; msg: string }

interface LocalCreativeStudioProps {
  initialImage?: string;
  onSendToTimeline?: (url: string) => void;
  onSendToTela?: (url: string) => void;
  onClose?: () => void;
  /**
   * 'modal' (default): the two-column 1150×840 workspace. 'panel': a docked side panel — controls stack above the
   * preview so it reads at 440–620 px wide, and the host keeps working while a render runs.
   */
  variant?: 'modal' | 'panel';
  /** Collapse the panel without unmounting it, so a running generation carries on. */
  onMinimize?: () => void;
  /** Progress of the current generation, for the host's minimised rail. */
  onProgress?: (p: LocalCreativeStudioProgress) => void;
}

export const LocalCreativeStudio: React.FC<LocalCreativeStudioProps> = ({
  initialImage,
  onSendToTimeline,
  onSendToTela,
  onClose,
  variant = 'modal',
  onMinimize,
  onProgress,
}) => {
  const panel = variant === 'panel';
  const [activeTab, setActiveTab] = useState<'cinema' | 'enhance' | 'relight' | 'video' | 'comic' | 'history' | 'models'>('cinema');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [historyItems, setHistoryItems] = useState<PaiGenerationItem[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'favorites'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [status, setStatus] = useState<LocalEngineStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [progressPct, setProgressPct] = useState(0);
  // Let the host (Tela's docked panel) mirror the generation while this panel is minimised.
  useEffect(() => { onProgress?.({ loading, pct: progressPct, msg: progressMsg }); }, [loading, progressPct, progressMsg, onProgress]);
  const [installedMap, setInstalledMap] = useState<Record<string, boolean>>({});
  const [installingId, setInstallingId] = useState<string | null>(null);

  // Inputs
  const [prompt, setPrompt] = useState('');
  const [videoMode, setVideoMode] = useState<'single_keyframe' | 'first_and_last_frame'>('single_keyframe');
  const [endKeyframeImage, setEndKeyframeImage] = useState<string | null>(null);
  const [cameraMovement, setCameraMovement] = useState<'push_in' | 'pull_out' | 'pan_left' | 'pan_right' | 'tilt_up' | 'orbit' | 'whip_pan' | 'drone_aerial'>('push_in');
  const [motionDurationSec, setMotionDurationSec] = useState<number>(3);
  const [motionResolution, setMotionResolution] = useState<'480p' | '720p'>('480p');
  const [sourceImage, setSourceImage] = useState<string | null>(initialImage || null);
  const [aspect, setAspect] = useState<'16:9' | '2.39:1' | '1:1' | '9:16'>('16:9');
  const [lens, setLens] = useState<DirectorialLens>('anamorphic');
  const [lighting, setLighting] = useState<DirectorialLighting>('chiaroscuro');
  const [cameraAngle, setCameraAngle] = useState<DirectorialCameraAngle>('eye_level');
  const [showLookGallery, setShowLookGallery] = useState(false);
  const [activeLookId, setActiveLookId] = useState<string | null>(null);

  // Detail Enhancer Dials
  const [hallucination, setHallucination] = useState(45);
  const [resemblance, setResemblance] = useState(75);
  const [enginePreset, setEnginePreset] = useState<'cinematic' | 'photoreal' | 'comic_ink' | 'storybook'>('cinematic');

  // Relight Dials
  const [azimuth, setAzimuth] = useState(45);
  const [elevation, setElevation] = useState(30);
  const [lightColor, setLightColor] = useState('#FAF5FF');
  const [intensity, setIntensity] = useState(1.0);

  // Output
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [metaNote, setMetaNote] = useState<string | null>(null);
  const [metaIsError, setMetaIsError] = useState(false);

  // Storage Location & Drive Management
  const [storageInfo, setStorageInfo] = useState<ModelStorageInfo | null>(null);
  const [customPathInput, setCustomPathInput] = useState('');
  const [isEditingPath, setIsEditingPath] = useState(false);
  const [selectedModelId, setSelectedModelId] = useState<string>('sdxl_turbo');
  const [loras, setLoras] = useState<PlajahLora[]>(() => plajahLoraRegistry.getAllLoras());
  const [selectedLoraId, setSelectedLoraId] = useState<string>('none');
  const [selectedLoraWeight, setSelectedLoraWeight] = useState<number>(0.85);
  const [loraInstallState, setLoraInstallState] = useState<Record<string, 'idle' | 'downloading' | 'installed'>>({});
  const [trainingCharId, setTrainingCharId] = useState<string>('');
  const [trainingProgress, setTrainingProgress] = useState<number>(0);
  const [trainingStatusText, setTrainingStatusText] = useState<string>('');
  const [isTraining, setIsTraining] = useState<boolean>(false);

  useEffect(() => {
    plajahLoraRegistry.auditInstalledLoras().then((installed) => {
      const stateMap: Record<string, 'idle' | 'downloading' | 'installed'> = {};
      for (const [id, isInst] of Object.entries(installed)) {
        stateMap[id] = isInst ? 'installed' : 'idle';
      }
      setLoraInstallState(stateMap);
      setLoras(plajahLoraRegistry.getAllLoras());
    });
    const saved = listSavedCharacters();
    if (saved.length > 0 && !trainingCharId) {
      setTrainingCharId(saved[0].id);
    }
  }, []);

  const handleInstallLora = async (loraId: string) => {
    setLoraInstallState(prev => ({ ...prev, [loraId]: 'downloading' }));
    await plajahLoraRegistry.installLora(loraId, p => {
      if (p.status === 'installed') {
        setLoraInstallState(prev => ({ ...prev, [loraId]: 'installed' }));
      }
    });
    setLoraInstallState(prev => ({ ...prev, [loraId]: 'installed' }));
    setLoras(plajahLoraRegistry.getAllLoras());
  };

  const handleTrainCharacterLora = async () => {
    if (!trainingCharId || isTraining) return;
    const chars = listSavedCharacters();
    const targetChar = chars.find(c => c.id === trainingCharId);
    if (!targetChar) return;

    const urls = Object.values(targetChar.turnaroundUrls || {}).filter(Boolean) as string[];
    if (urls.length === 0) {
      alert(`Character ${targetChar.name} has no turnaround images saved in Character Bible.`);
      return;
    }

    setIsTraining(true);
    setTrainingProgress(5);
    setTrainingStatusText('Initializing 8-bit AdamW optimizer...');

    const res = await plajahLoraRegistry.trainCharacterLora(
      {
        characterId: targetChar.id,
        characterName: targetChar.name,
        triggerWord: `${targetChar.name.toLowerCase().replace(/\s+/g, '_')}_char`,
        turnaroundUrls: urls,
      },
      (pct, msg) => {
        setTrainingProgress(pct);
        setTrainingStatusText(msg);
      }
    );

    setIsTraining(false);
    if (res.ok) {
      setLoras(plajahLoraRegistry.getAllLoras());
      setSelectedLoraId(res.lora?.id || 'none');
    }
  };

  // AI Prompt Enhancer Toggle & State
  const [promptEnhanceEnabled, setPromptEnhanceEnabled] = useState<boolean>(() => {
    return typeof localStorage !== 'undefined' ? localStorage.getItem('plajah_prompt_enhancer_enabled') !== 'false' : true;
  });
  const [isEnhancing, setIsEnhancing] = useState(false);

  const handleManualEnhance = async () => {
    setIsEnhancing(true);
    try {
      const enhanced = await enhancePromptWithAi(prompt, {
        lens,
        lighting,
        cameraAngle,
        aspect,
        style: activeTab === 'enhance' ? 'photoreal' : 'cinematic',
      });
      setPrompt(enhanced);
    } catch {
      // Non-fatal
    } finally {
      setIsEnhancing(false);
    }
  };

  useEffect(() => {
    getLocalEngineStatus().then(setStatus);
    auditInstalledModels().then((map) => {
      setInstalledMap(map);
      if (map['flux3_klein']) {
        setSelectedModelId('flux3_klein');
      } else if (map['sdxl_turbo']) {
        setSelectedModelId('sdxl_turbo');
      } else if (map['animagine_xl']) {
        setSelectedModelId('animagine_xl');
      } else if (map['sdxl_lightning']) {
        setSelectedModelId('sdxl_lightning');
      } else if (map['sd15_base']) {
        setSelectedModelId('sd15_base');
      }
    });
    getModelStorageInfo().then((info) => {
      setStorageInfo(info);
      setCustomPathInput(info.path);
    });
  }, []);

  const handlePickStorageFolder = async () => {
    const updated = await pickModelStorageDirectory();
    if (updated) {
      setStorageInfo(updated);
      setCustomPathInput(updated.path);
      auditInstalledModels().then(setInstalledMap);
    }
  };

  const handleSaveCustomPath = async () => {
    if (!customPathInput.trim()) return;
    const updated = await setModelStorageDirectory(customPathInput.trim());
    setStorageInfo(updated);
    setIsEditingPath(false);
    auditInstalledModels().then(setInstalledMap);
  };

  const handleGenerate = async () => {
    setLoading(true);
    setMetaIsError(false);
    setProgressPct(10);
    setProgressMsg('Initiating local engine…');
    setElapsedSec(0);
    const startMs = Date.now();
    const timer = setInterval(() => {
      setElapsedSec((Date.now() - startMs) / 1000);
    }, 100);

    try {
      let op: any = 'cinema_generate';
      if (activeTab === 'enhance') op = 'detail_enhance';
      if (activeTab === 'relight') op = 'relight_scene';
      if (activeTab === 'video') op = 'cinema_motion';

      let effectivePrompt = prompt;
      if (promptEnhanceEnabled && prompt.trim().length < 250) {
        effectivePrompt = await enhancePromptWithAi(prompt, {
          lens,
          lighting,
          cameraAngle,
          aspect,
          style: activeTab === 'enhance' ? 'photoreal' : 'cinematic',
        });
      }

      const res = await executeCreativeStudioTask(
        {
          op,
          prompt: effectivePrompt,
          modelId: selectedModelId,
          sourceImageUrl: sourceImage || undefined,
          aspect,
          lens,
          lighting,
          cameraAngle,
          loraId: selectedLoraId !== 'none' ? selectedLoraId : undefined,
          loraWeight: selectedLoraId !== 'none' ? selectedLoraWeight : undefined,
          hallucinationLevel: hallucination,
          resemblance,
          engine: enginePreset,
          lightAzimuth: azimuth,
          lightElevation: elevation,
          lightColorHex: lightColor,
          lightIntensity: intensity,
        },
        (p) => {
          setProgressPct(p.percent);
          setProgressMsg(p.status);
        }
      );

      if (res.outputUrls.length > 0 && !res.error) {
        setOutputUrl(res.outputUrls[0]);
        setMetaNote(res.note || 'Generation finished.');
        // Automatically save to Chronological PAI History & User Photos Account
        await savePaiGeneration({
          url: res.outputUrls[0],
          jxlUrl: res.jxlUrl,
          thumbUrl: res.thumbUrl,
          prompt: effectivePrompt,
          modelId: selectedModelId,
          aspect,
          lens,
          lighting,
          cameraAngle,
          hallucinationLevel: hallucination,
          resemblance,
          width: res.width || 1024,
          height: res.height || 1024,
          seed: res.seed,
          durationMs: res.durationMs,
          hardware: res.hardwareBackend || 'NVIDIA_TENSORRT',
          op,
          sourceImageUrl: sourceImage || undefined,
        });
      } else {
        // Nothing was generated: show why, and do not save or display any asset.
        setMetaIsError(true);
        setMetaNote(`Not generated — ${res.error || 'the local engine produced no output.'}`);
      }
    } catch (err: any) {
      setMetaIsError(true);
      setMetaNote(`Not generated — ${err?.message || err}`);
    } finally {
      clearInterval(timer);
      setLoading(false);
      setProgressPct(100);
    }
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      width: '100%',
      height: '100%',
      backgroundColor: '#100B17',
      color: '#EFE6F6',
      fontFamily: 'Inter, system-ui, sans-serif',
      borderRadius: panel ? 0 : '8px',
      overflow: 'hidden',
    }}>
      {/* Top Header & Engine Status */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '12px 18px',
        backgroundColor: '#160D20',
        borderBottom: '1px solid #3A2250',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Wand2 size={20} color="#D40055" />
          <span style={{ fontWeight: 600, fontSize: '15px', letterSpacing: '-0.2px' }}>
            Plajah Local Creative Studio
          </span>
          {!panel && (
            <span style={{
              fontSize: '11px',
              backgroundColor: '#241636',
              padding: '2px 8px',
              borderRadius: '12px',
              color: '#B8A7C9',
            }}>
              Plajah Native Harness · Directorial Intent
            </span>
          )}
        </div>

        {/* Local Hardware Badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '12px',
            padding: '4px 10px',
            borderRadius: '6px',
            backgroundColor: status?.online ? '#064e3b' : '#3A2250',
            color: status?.online ? '#6ee7b7' : '#B8A7C9',
          }}>
            <Cpu size={14} />
            <span>{status?.device?.name || 'Probing Local Hardware…'}</span>
            {status?.device?.vramTotalMb && (
              <span style={{ opacity: 0.8 }}>({Math.round(status.device.vramTotalMb / 1024)}GB VRAM)</span>
            )}
            <span style={{
              fontSize: '10px',
              fontWeight: 700,
              backgroundColor: '#047857',
              color: '#fff',
              padding: '1px 5px',
              borderRadius: '4px',
              marginLeft: '4px',
            }}>
              100% FREE / 0 CREDITS
            </span>
          </div>

          {onMinimize && (
            <button
              onClick={onMinimize}
              title="Minimise — keeps rendering in the background"
              style={{ background: 'transparent', border: '1px solid #3A2250', borderRadius: '6px', color: '#B8A7C9', cursor: 'pointer', padding: '2px 8px', fontSize: '12px', fontWeight: 700 }}
            >
              ›
            </button>
          )}
          {onClose && (
            <button
              // Closing mid-render would lose the run with the component; minimise instead when the host allows it.
              onClick={loading && onMinimize ? onMinimize : onClose}
              title={loading && onMinimize ? 'Rendering — minimise instead of closing' : 'Close'}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#B8A7C9',
                cursor: 'pointer',
                padding: '4px',
              }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Main Workspace Layout — two columns as a modal; controls stacked above the preview as a docked panel */}
      <div style={{ display: 'flex', flexDirection: panel ? 'column' : 'row', flex: 1, minHeight: 0 }}>
        {/* Left Control Column */}
        <div style={{
          width: panel ? '100%' : '380px',
          flex: panel ? '0 0 auto' : undefined,
          maxHeight: panel ? '58%' : undefined,
          minHeight: 0,
          borderRight: panel ? 'none' : '1px solid #3A2250',
          borderBottom: panel ? '1px solid #3A2250' : 'none',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#130A1C',
        }}>
          {/* Mode Switcher */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, 1fr)',
            gap: '2px',
            padding: '8px',
            backgroundColor: '#160D20',
            borderBottom: '1px solid #3A2250',
          }}>
            {[
              { id: 'cinema', label: 'Cinema Stills', icon: Film },
              { id: 'enhance', label: 'Detail Enhancer', icon: Maximize2 },
              { id: 'relight', label: '3D Relight', icon: Sun },
              { id: 'video', label: 'Cinema Motion', icon: Sparkles },
              { id: 'history', label: 'PAI Gallery', icon: History },
              { id: 'models', label: 'Models & Setup', icon: HardDrive },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                    padding: '8px 2px',
                    fontSize: '9px',
                    fontWeight: 500,
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: isActive ? '#D40055' : 'transparent',
                    color: isActive ? '#000' : '#B8A7C9',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    textAlign: 'center',
                  }}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Directorial Controls Scroll Area */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {activeTab !== 'models' && (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 600, color: '#E3D8EE' }}>
                    Creative Prompt
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !promptEnhanceEnabled;
                        setPromptEnhanceEnabled(next);
                        if (typeof localStorage !== 'undefined') localStorage.setItem('plajah_prompt_enhancer_enabled', String(next));
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '2px 8px',
                        fontSize: '10px',
                        fontWeight: 600,
                        borderRadius: '12px',
                        border: promptEnhanceEnabled ? '1px solid #10b981' : '1px solid #5B4272',
                        backgroundColor: promptEnhanceEnabled ? 'rgba(16, 185, 129, 0.15)' : '#1D1229',
                        color: promptEnhanceEnabled ? '#34d399' : '#B8A7C9',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      title="Toggle AI prompt enhancement to automatically inject camera lenses, lighting, and textures"
                    >
                      <Sparkles size={11} color={promptEnhanceEnabled ? '#34d399' : '#B8A7C9'} />
                      <span>AI Enhancer: {promptEnhanceEnabled ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleManualEnhance}
                      disabled={isEnhancing}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '2px 7px',
                        fontSize: '10px',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: '1px solid #6B0099',
                        backgroundColor: 'rgba(107,0,153, 0.15)',
                        color: '#FF8C00',
                        cursor: isEnhancing ? 'wait' : 'pointer',
                      }}
                      title="Enrich current prompt with directorial cinematic optics and lighting"
                    >
                      <Wand2 size={10} className={isEnhancing ? 'animate-spin' : ''} />
                      <span>{isEnhancing ? '…' : 'Enhance'}</span>
                    </button>
                  </div>
                </div>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={
                    activeTab === 'cinema' ? 'Describe the cinematic scene in natural language…' :
                    activeTab === 'enhance' ? 'Describe fine textures, materials, and micro-details to hallucinate…' :
                    activeTab === 'relight' ? 'Atmospheric lighting mood (e.g. wet rain, cyberpunk dusk)…' :
                    'Describe camera and subject motion…'
                  }
                  style={{
                    width: '100%',
                    height: '74px',
                    backgroundColor: '#0A0610',
                    border: '1px solid #3A2250',
                    borderRadius: '6px',
                    padding: '8px',
                    color: '#fff',
                    fontSize: '12px',
                    resize: 'none',
                    outline: 'none',
                  }}
                />
              </div>
            )}

            {/* TAB: Cinema Dials */}
            {activeTab === 'cinema' && (
              <>
                <div>
                  <label style={{ fontSize: '11px', color: '#B8A7C9', display: 'block', marginBottom: '4px' }}>Active Diffusion Model</label>
                  <select
                    value={selectedModelId}
                    onChange={(e) => setSelectedModelId(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#160D20',
                      border: '1px solid #3A2250',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                    }}
                  >
                    <option value="flux3_klein">FLUX.3 [klein] 5.6B (Native 4K, Pixel-Precise Edit & 10-Ref {installedMap['flux3_klein'] ? '· Ready' : ''})</option>
                    <option value="flux2_klein_4b">FLUX.2 [klein] 4B (Apache-2.0 Fast Forge {installedMap['flux2_klein_4b'] ? '· Ready' : ''})</option>
                    <option value="sdxl_turbo">SDXL-Turbo 1.0 (Real-Time 1-Step {installedMap['sdxl_turbo'] ? '· Ready' : ''})</option>
                    <option value="sdxl_lightning">SDXL-Lightning (4-Step 1024px {installedMap['sdxl_lightning'] ? '· Ready' : ''})</option>
                    <option value="animagine_xl">Animagine XL 3.1 (Comics, Manga & Vector Art {installedMap['animagine_xl'] ? '· Ready' : ''})</option>
                    <option value="sd15_base">Stable Diffusion 1.5 (Pruned FP16 {installedMap['sd15_base'] ? '· Ready' : ''})</option>
                    <option value="flux_schnell">FLUX.1 Schnell (4-Step Cinema Stills {installedMap['flux_schnell'] ? '· Installed' : ''})</option>
                  </select>
                </div>

                {/* LoRA Style & Speed Distillation Adapter */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label style={{ fontSize: '11px', color: '#B8A7C9' }}>Production LoRA Adapter</label>
                    {selectedLoraId !== 'none' && (
                      <span style={{ fontSize: '10px', color: '#D40055', fontWeight: 600 }}>
                        Strength: {Math.round(selectedLoraWeight * 100)}%
                      </span>
                    )}
                  </div>
                  <select
                    value={selectedLoraId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedLoraId(id);
                      const matched = loras.find(l => l.id === id);
                      if (matched) {
                        setSelectedLoraWeight(matched.defaultWeight);
                      }
                    }}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#160D20',
                      border: '1px solid #3A2250',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                    }}
                  >
                    <option value="none">None (Standard Base Checkpoint)</option>
                    {loras.map(l => (
                      <option key={l.id} value={l.id}>
                        {l.name} {loraInstallState[l.id] === 'installed' ? '· Ready' : ''}
                      </option>
                    ))}
                  </select>

                  {selectedLoraId !== 'none' && (() => {
                    const activeL = loras.find(l => l.id === selectedLoraId);
                    if (!activeL) return null;
                    const isInst = loraInstallState[activeL.id] === 'installed';
                    return (
                      <div style={{ marginTop: '6px', padding: '8px', backgroundColor: '#160D20', borderRadius: '4px', border: '1px solid #241636' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                          <span style={{ fontSize: '10px', color: '#B8A7C9' }}>
                            Triggers: <span style={{ color: '#FF8C00' }}>{activeL.triggerWords.slice(0, 3).join(', ')}</span>
                          </span>
                          {!isInst && (
                            <button
                              type="button"
                              onClick={() => handleInstallLora(activeL.id)}
                              style={{
                                fontSize: '10px',
                                padding: '2px 8px',
                                backgroundColor: '#6B0099',
                                color: '#fff',
                                borderRadius: '4px',
                                border: 'none',
                                cursor: 'pointer',
                              }}
                            >
                              Install ({activeL.vramOverheadMb}MB)
                            </button>
                          )}
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="150"
                          value={Math.round(selectedLoraWeight * 100)}
                          onChange={(e) => setSelectedLoraWeight(Number(e.target.value) / 100)}
                          style={{ width: '100%', accentColor: '#D40055' }}
                        />
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <label style={{ fontSize: '11px', color: '#B8A7C9', display: 'block', marginBottom: '4px' }}>Frame Aspect</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
                    {(['16:9', '2.39:1', '1:1', '9:16'] as const).map((a) => (
                      <button
                        key={a}
                        onClick={() => setAspect(a)}
                        style={{
                          padding: '6px',
                          fontSize: '11px',
                          borderRadius: '4px',
                          border: aspect === a ? '1px solid #D40055' : '1px solid #3A2250',
                          backgroundColor: aspect === a ? '#2A0A1C' : '#160D20',
                          color: aspect === a ? '#D40055' : '#B8A7C9',
                          cursor: 'pointer',
                        }}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '11px', color: '#B8A7C9', display: 'block', marginBottom: '4px' }}>
                    Optical Cinema Lens (16 Presets)
                  </label>
                  <select
                    value={lens}
                    onChange={(e) => setLens(e.target.value as any)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#160D20',
                      border: '1px solid #3A2250',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                    }}
                  >
                    <option value="anamorphic">Panavision Anamorphic (Cinematic Flares & Oval Bokeh)</option>
                    <option value="35mm">Arri Master Prime 35mm (Organic Grain & Depth)</option>
                    <option value="50mm">Cooke S4/i 50mm Standard (Warm Cooke Look)</option>
                    <option value="85mm">Zeiss Supreme Prime 85mm (Creamy Portrait Isolation)</option>
                    <option value="135mm_telephoto">Leica Summilux 135mm (Telephoto Compression)</option>
                    <option value="macro_probe">Laowa 24mm 2x Macro Probe (Microscopic Tactile Detail)</option>
                    <option value="ultra_wide_18mm">Zeiss Ultra Prime 18mm (Architectural Immersion)</option>
                    <option value="super_wide_12mm">Voigtländer 12mm Ultra-Wide (Sweeping Vista Immersion)</option>
                    <option value="fisheye_8mm">8mm Circular Fisheye (180° Curved Horizon)</option>
                    <option value="tilt_shift_45mm">Canon TS-E 45mm Tilt-Shift (Miniature Diorama Plane)</option>
                    <option value="vintage_16mm_bolex">16mm Switar Vintage Bolex (Nostalgic Analog Halation)</option>
                    <option value="70mm_imax">IMAX 15-perf 70mm (Infinite Textural Resolution)</option>
                    <option value="noctilux_f095">Leica Noctilux 50mm f/0.95 (Hyper-Shallow Liquid Bokeh)</option>
                    <option value="petzval_swirl">19th-Century Petzval Swirl (Radial Swirling Vortex)</option>
                    <option value="cine_zoom_24_290">Angénieux Optimo 24-290mm (Hollywood Optical Vertigo)</option>
                    <option value="vintage_anamorphic_flare">Lomo Soviet Roundfront (Warm Amber Streaks)</option>
                  </select>
                </div>

                <div>
                  <label style={{ fontSize: '11px', color: '#B8A7C9', display: 'block', marginBottom: '4px' }}>
                    Directorial Lighting Setup (16 Presets)
                  </label>
                  <select
                    value={lighting}
                    onChange={(e) => setLighting(e.target.value as any)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#160D20',
                      border: '1px solid #3A2250',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                    }}
                  >
                    <option value="chiaroscuro">Rembrandt Chiaroscuro (Rich Contrast, High Drama)</option>
                    <option value="golden_hour">Magic Golden Hour (Warm Low Backlight & Haze)</option>
                    <option value="neon_noir">Cyberpunk Neon Noir (Cyan & Magenta Specular Wet Street)</option>
                    <option value="dramatic_rim">Dramatic Rim & Kicker Light (Edge Separation)</option>
                    <option value="high_key_commercial">High-Key Commercial Studio (Pure Daylight, Zero Shadows)</option>
                    <option value="low_key_film_noir">1940s Classic Film Noir (Venetian Blinds & Smoke Haze)</option>
                    <option value="moonlight_cyan">Cinematic Cool Moonlight (Midnight Blue & Silver Edges)</option>
                    <option value="volumetric_godrays">Cathedral Volumetric God Rays (Directional Sun Shafts)</option>
                    <option value="warm_candlelight">Intimate 1800K Candlelight (Warm Amber Falloff)</option>
                    <option value="bifrost_neon_synth">Synthwave Bifrost (Electric Violet & Crimson Rim)</option>
                    <option value="overcast_softbox">Northern Sky Softbox (Diffuse Daylight, Soft Skin Tones)</option>
                    <option value="ringlight_beauty">Editorial Beauty Ring Light (Ocular Catchlights, Flawless Fill)</option>
                    <option value="stage_spotlight">Theatrical Follow-Spotlight (Focused Beam, Pitch Black)</option>
                    <option value="underwater_caustics">Underwater Caustics (Rippling Turquoise Ocean Refraction)</option>
                    <option value="fluorescent_grit">Industrial Fluorescent Grit (Cold Green Institutional Realism)</option>
                    <option value="sunset_silhouette">Sunset Horizon Silhouette (Graphic Black Contour against Fire)</option>
                  </select>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label style={{ fontSize: '11px', color: '#B8A7C9' }}>
                      Camera Angle & Consistency (12 Angles)
                    </label>
                    {cameraAngle === 'full_body_turnaround' && (
                      <span style={{ fontSize: '9px', color: '#FF8C00', fontWeight: 700 }}>
                        Turnaround Active
                      </span>
                    )}
                  </div>
                  <select
                    value={cameraAngle}
                    onChange={(e) => setCameraAngle(e.target.value as any)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#160D20',
                      border: '1px solid #3A2250',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                    }}
                  >
                    <option value="eye_level">Frontal Eye-Level (0° Direct Natural Gaze)</option>
                    <option value="three_quarter_left">Three-Quarter Left (45° Dynamic Facial Depth)</option>
                    <option value="three_quarter_right">Three-Quarter Right (45° Dynamic Facial Depth)</option>
                    <option value="profile_left">Side Profile Left (90° Sharp Silhouette Jawline)</option>
                    <option value="profile_right">Side Profile Right (90° Sharp Silhouette Jawline)</option>
                    <option value="low_angle_hero">Heroic Low Angle (Looking Up, Commanding Stature)</option>
                    <option value="high_angle_bird">High Angle Bird's Eye (Looking Down 45°, Vulnerable)</option>
                    <option value="overhead_god_view">Top-Down God View (90° Nadir Geometric Layout)</option>
                    <option value="over_the_shoulder">Over-the-Shoulder (OTS Dialogue Depth)</option>
                    <option value="dutch_angle">Dutch Angle Tilt (15° Canted Psychological Tension)</option>
                    <option value="extreme_close_up">Extreme Close-Up Macro (Intimate Eyes & Emotion)</option>
                    <option value="full_body_turnaround">Full 4-Angle Turnaround Sheet (Model Sheet Consistency)</option>
                  </select>

                  {cameraAngle === 'full_body_turnaround' && (
                    <div style={{ marginTop: '6px', padding: '6px 8px', borderRadius: '4px', background: 'rgba(107,0,153, 0.1)', border: '1px solid rgba(107,0,153, 0.25)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontSize: '10px', color: '#FF8C00' }}>
                        Turnaround Sheet: locks front, 3/4, profile & rear views
                      </span>
                      {selectedLoraId !== 'flux_lora_multiview_consistency' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLoraId('flux_lora_multiview_consistency');
                            setSelectedLoraWeight(0.9);
                          }}
                          style={{ fontSize: '9px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', background: '#CC7000', color: '#fff', border: 'none', cursor: 'pointer' }}
                        >
                          Lock with LoRA
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Master 3D LUT & Film Look Gallery Trigger */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                    <label style={{ fontSize: '11px', color: '#B8A7C9' }}>
                      Cinematic 3D LUT & Film Stock
                    </label>
                    {activeLookId && (
                      <span style={{ fontSize: '10px', color: '#D40055', fontWeight: 700 }}>
                        {getLutById(activeLookId)?.name || activeLookId}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLookGallery(true)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: activeLookId ? 'rgba(212,0,85,0.2)' : '#160D20',
                      border: activeLookId ? '1px solid rgba(212,0,85,0.45)' : '1px solid #3A2250',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      cursor: 'pointer',
                    }}
                  >
                    <Film size={13} style={{ color: activeLookId ? '#D40055' : '#B8A7C9' }} />
                    <span>{activeLookId ? `Look: ${getLutById(activeLookId)?.name}` : 'Browse 3D Camera & Film LUTs (24+ Looks)'}</span>
                  </button>
                </div>
              </>
            )}

            {/* TAB: Detail Enhancer Dials */}
            {activeTab === 'enhance' && (
              <>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '4px' }}>
                    <span style={{ color: '#B8A7C9' }}>Detail Injection & Hallucination</span>
                    <span style={{ color: '#D40055', fontWeight: 600 }}>{hallucination}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={hallucination}
                    onChange={(e) => setHallucination(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#D40055' }}
                  />
                  <span style={{ fontSize: '10px', color: '#8F7AA3' }}>
                    Low = faithful cleanup  ·  High = generates pores, weave, micro-textures
                  </span>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '4px' }}>
                    <span style={{ color: '#B8A7C9' }}>Resemblance (Fidelity to Original)</span>
                    <span style={{ color: '#D40055', fontWeight: 600 }}>{resemblance}%</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="100"
                    value={resemblance}
                    onChange={(e) => setResemblance(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#D40055' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '11px', color: '#B8A7C9', display: 'block', marginBottom: '4px' }}>Style Engine</label>
                  <select
                    value={enginePreset}
                    onChange={(e) => setEnginePreset(e.target.value as any)}
                    style={{
                      width: '100%',
                      padding: '8px',
                      backgroundColor: '#160D20',
                      border: '1px solid #3A2250',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                    }}
                  >
                    <option value="cinematic">Cinematic Film (Pores, Fabric, 35mm Grain)</option>
                    <option value="photoreal">Ultra Photorealism (Macro Nature & Architecture)</option>
                    <option value="comic_ink">Graphic Novel & Comic (Crisp Inking Lines)</option>
                    <option value="storybook">Storybook Illustration (Gouache & Paper Texture)</option>
                  </select>
                </div>
              </>
            )}

            {/* TAB: 3D Relight Dials */}
            {activeTab === 'relight' && (
              <>
                <div style={{
                  padding: '12px',
                  backgroundColor: '#160D20',
                  borderRadius: '6px',
                  border: '1px solid #3A2250',
                  textAlign: 'center',
                }}>
                  <div style={{ fontSize: '11px', color: '#B8A7C9', marginBottom: '8px' }}>
                    3D Spherical Light Position
                  </div>
                  {/* Virtual Light Angle Controller */}
                  <div style={{
                    width: '100px',
                    height: '100px',
                    borderRadius: '50%',
                    background: 'radial-gradient(circle at 50% 50%, #241636 0%, #0A0610 100%)',
                    margin: '0 auto',
                    position: 'relative',
                    border: '1px solid #4B2F62',
                  }}>
                    {/* The light bead */}
                    <div style={{
                      position: 'absolute',
                      width: '14px',
                      height: '14px',
                      borderRadius: '50%',
                      backgroundColor: lightColor,
                      boxShadow: `0 0 10px ${lightColor}`,
                      top: `${50 - (elevation / 90) * 40}%`,
                      left: `${50 + (azimuth / 180) * 40}%`,
                      transform: 'translate(-50%, -50%)',
                    }} />
                  </div>
                  <div style={{ fontSize: '10px', color: '#8F7AA3', marginTop: '8px' }}>
                    Azimuth: {azimuth}° · Elevation: {elevation}°
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '4px' }}>
                    <span style={{ color: '#B8A7C9' }}>Horizontal Angle (Azimuth)</span>
                    <span style={{ color: '#D40055' }}>{azimuth}°</span>
                  </div>
                  <input
                    type="range"
                    min="-180"
                    max="180"
                    value={azimuth}
                    onChange={(e) => setAzimuth(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#D40055' }}
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '4px' }}>
                    <span style={{ color: '#B8A7C9' }}>Vertical Angle (Elevation)</span>
                    <span style={{ color: '#D40055' }}>{elevation}°</span>
                  </div>
                  <input
                    type="range"
                    min="-90"
                    max="90"
                    value={elevation}
                    onChange={(e) => setElevation(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#D40055' }}
                  />
                </div>
              </>
            )}

            {/* TAB: Models Info in Left Rail */}
            {activeTab === 'models' && (
              <div style={{ fontSize: '12px', color: '#B8A7C9', lineHeight: 1.5 }}>
                <p style={{ margin: '0 0 10px 0' }}>
                  Manage the open-source neural weights installed on your computer.
                </p>
                <p style={{ margin: '0 0 10px 0' }}>
                  Once weights are downloaded into your Plajah Models directory (e.g. D:\Plajah Models), they run offline with zero setup and zero internet access required.
                </p>
              </div>
            )}
          </div>

          {/* Bottom Execution Action */}
          {activeTab !== 'models' && (
            <div style={{ padding: '14px', backgroundColor: '#160D20', borderTop: '1px solid #3A2250' }}>
              <button
                onClick={handleGenerate}
                disabled={loading}
                style={{
                  width: '100%',
                  padding: '11px',
                  borderRadius: '6px',
                  border: 'none',
                  backgroundColor: loading ? '#5B4272' : '#D40055',
                  color: '#000',
                  fontWeight: 600,
                  fontSize: '13px',
                  cursor: loading ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                }}
              >
                {loading ? (
                  <>
                    <RotateCw size={16} className="animate-spin" />
                    <span>{progressMsg || 'Running on GPU…'}</span>
                  </>
                ) : (
                  <>
                    <Play size={16} fill="#000" />
                    <span>Generate Free Locally</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Right Preview & Canvas Column */}
        <div style={{
          flex: 1,
          minHeight: panel ? 240 : 0,
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#0A0610',
          position: 'relative',
        }}>
          {/* PAI History & Gallery View */}
          {activeTab === 'history' ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
              {/* Header Bar */}
              <div style={{
                padding: '16px 20px',
                borderBottom: '1px solid #3A2250',
                backgroundColor: '#130A1C',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '16px',
              }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#FAF5FF', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <History size={18} color="#D40055" />
                    <span>PAI Generations Gallery</span>
                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#B8A7C9', backgroundColor: '#241636', padding: '2px 8px', borderRadius: '12px' }}>
                      {historyItems.length} creations
                    </span>
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: '11px', color: '#8F7AA3' }}>
                    Chronological history of all local AI generations. Automatically saved to your Photos account under "PAI Generations".
                  </p>
                </div>

                {/* Filters */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ position: 'relative' }}>
                    <Search size={13} color="#8F7AA3" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      placeholder="Search prompts…"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      style={{
                        padding: '6px 12px 6px 30px',
                        backgroundColor: '#160D20',
                        border: '1px solid #3A2250',
                        borderRadius: '6px',
                        color: '#fff',
                        fontSize: '12px',
                        width: '180px',
                      }}
                    />
                  </div>

                  <div style={{ display: 'flex', backgroundColor: '#160D20', borderRadius: '6px', padding: '2px', border: '1px solid #3A2250' }}>
                    <button
                      onClick={() => setHistoryFilter('all')}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '4px',
                        border: 'none',
                        fontSize: '11px',
                        fontWeight: 600,
                        backgroundColor: historyFilter === 'all' ? '#D40055' : 'transparent',
                        color: historyFilter === 'all' ? '#000' : '#B8A7C9',
                        cursor: 'pointer',
                      }}
                    >
                      All
                    </button>
                    <button
                      onClick={() => setHistoryFilter('favorites')}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '4px',
                        border: 'none',
                        fontSize: '11px',
                        fontWeight: 600,
                        backgroundColor: historyFilter === 'favorites' ? '#D40055' : 'transparent',
                        color: historyFilter === 'favorites' ? '#000' : '#B8A7C9',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <Heart size={11} fill={historyFilter === 'favorites' ? '#000' : 'none'} />
                      <span>Favorites</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Gallery Grid */}
              <div style={{ flex: 1, padding: '20px', overflowY: 'auto' }}>
                {(() => {
                  const filtered = historyItems.filter((item) => {
                    if (historyFilter === 'favorites' && !item.favorite) return false;
                    if (historySearch && !item.prompt.toLowerCase().includes(historySearch.toLowerCase())) return false;
                    return true;
                  });

                  if (filtered.length === 0) {
                    return (
                      <div style={{ textAlign: 'center', padding: '60px 20px', color: '#8F7AA3' }}>
                        <History size={40} style={{ margin: '0 auto 12px', opacity: 0.3 }} />
                        <div style={{ fontSize: '14px', fontWeight: 600, color: '#B8A7C9' }}>
                          {historyItems.length === 0 ? 'No generations yet' : 'No matching creations found'}
                        </div>
                        <div style={{ fontSize: '12px', maxWidth: '320px', margin: '6px auto 0' }}>
                          {historyItems.length === 0
                            ? 'Every image generated with Plajah AI is saved here automatically in full quality and synced to your Photos account.'
                            : 'Try adjusting your search terms or filter.'}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
                      gap: '16px',
                    }}>
                      {filtered.map((item) => {
                        const dateStr = new Date(item.timestamp).toLocaleDateString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        });

                        return (
                          <div
                            key={item.id}
                            style={{
                              backgroundColor: '#130A1C',
                              borderRadius: '8px',
                              border: '1px solid #3A2250',
                              overflow: 'hidden',
                              display: 'flex',
                              flexDirection: 'column',
                              transition: 'transform 0.15s ease, border-color 0.15s ease',
                            }}
                          >
                            {/* Thumbnail Box */}
                            <div style={{
                              position: 'relative',
                              width: '100%',
                              paddingTop: '65%',
                              backgroundColor: '#0A0610',
                              cursor: 'pointer',
                              overflow: 'hidden',
                            }}
                            onClick={() => {
                              setOutputUrl(item.url);
                              setActiveTab('cinema');
                            }}>
                              <img
                                src={item.url}
                                alt={item.prompt}
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  width: '100%',
                                  height: '100%',
                                  objectFit: 'cover',
                                }}
                              />

                              {/* Badges Overlay */}
                              <div style={{
                                position: 'absolute',
                                top: '8px',
                                left: '8px',
                                right: '8px',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                pointerEvents: 'none',
                              }}>
                                <span style={{
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  backgroundColor: 'rgba(0,0,0,0.75)',
                                  color: '#FF8C00',
                                  padding: '2px 7px',
                                  borderRadius: '4px',
                                  backdropFilter: 'blur(4px)',
                                }}>
                                  {item.modelId.includes('turbo') ? 'SDXL Turbo' : item.modelId.includes('animagine') ? 'Animagine XL' : 'SDXL'}
                                </span>

                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void toggleFavoritePaiGeneration(item.id);
                                  }}
                                  style={{
                                    pointerEvents: 'auto',
                                    border: 'none',
                                    background: 'rgba(0,0,0,0.65)',
                                    borderRadius: '50%',
                                    width: '26px',
                                    height: '26px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    backdropFilter: 'blur(4px)',
                                  }}
                                >
                                  <Heart
                                    size={13}
                                    color={item.favorite ? '#ef4444' : '#E3D8EE'}
                                    fill={item.favorite ? '#ef4444' : 'none'}
                                  />
                                </button>
                              </div>

                              {/* Aspect & Dimensions pill */}
                              <div style={{
                                position: 'absolute',
                                bottom: '8px',
                                right: '8px',
                                fontSize: '10px',
                                backgroundColor: 'rgba(0,0,0,0.75)',
                                color: '#B8A7C9',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                backdropFilter: 'blur(4px)',
                              }}>
                                {item.aspect || `${item.width}×${item.height}`}
                              </div>
                            </div>

                            {/* Details & Actions Footer */}
                            <div style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', color: '#8F7AA3' }}>
                                <span>{dateStr}</span>
                                {item.syncedToPhotos && (
                                  <span style={{ color: '#10b981', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                    <CheckCircle2 size={10} /> Photos Synced
                                  </span>
                                )}
                              </div>

                              <p style={{
                                margin: 0,
                                fontSize: '11px',
                                color: '#E3D8EE',
                                lineHeight: '1.4',
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                              }}>
                                {item.prompt}
                              </p>

                              {/* Card Action Buttons */}
                              <div style={{ display: 'flex', gap: '6px', marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid #1D1229' }}>
                                {onSendToTela && (
                                  <button
                                    onClick={() => onSendToTela(item.url)}
                                    title={`Place onto ${CANVAS_BRAND} Canvas as an active layer`}
                                    style={{
                                      flex: 1,
                                      padding: '6px 8px',
                                      backgroundColor: '#6B0099',
                                      border: 'none',
                                      borderRadius: '4px',
                                      color: '#fff',
                                      fontSize: '11px',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: '4px',
                                    }}
                                  >
                                    <Layers size={12} />
                                    <span>To {CANVAS_BRAND}</span>
                                  </button>
                                )}

                                <button
                                  onClick={() => {
                                    setPrompt(item.prompt);
                                    if (item.aspect) setAspect(item.aspect as any);
                                    if (item.lens) setLens(item.lens as any);
                                    if (item.lighting) setLighting(item.lighting as any);
                                    if (item.modelId) setSelectedModelId(item.modelId);
                                    setOutputUrl(item.url);
                                    setActiveTab('cinema');
                                  }}
                                  title="Load this prompt and directorial settings"
                                  style={{
                                    padding: '6px 8px',
                                    backgroundColor: '#241636',
                                    border: '1px solid #4B2F62',
                                    borderRadius: '4px',
                                    color: '#E3D8EE',
                                    fontSize: '11px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  Load
                                </button>

                                <button
                                  onClick={() => {
                                    setSourceImage(item.url);
                                    setActiveTab('relight');
                                  }}
                                  title="Send to 3D Relight studio"
                                  style={{
                                    padding: '6px 8px',
                                    backgroundColor: '#241636',
                                    border: '1px solid #4B2F62',
                                    borderRadius: '4px',
                                    color: '#E3D8EE',
                                    fontSize: '11px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Sun size={12} />
                                </button>

                                <button
                                  onClick={() => {
                                    const a = document.createElement('a');
                                    a.href = item.url;
                                    a.download = `pai_${item.id}.png`;
                                    a.click();
                                  }}
                                  title="Download PNG to device"
                                  style={{
                                    padding: '6px 8px',
                                    backgroundColor: '#241636',
                                    border: '1px solid #4B2F62',
                                    borderRadius: '4px',
                                    color: '#E3D8EE',
                                    fontSize: '11px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Download size={12} />
                                </button>

                                <button
                                  onClick={() => void deletePaiGeneration(item.id)}
                                  title="Delete from history"
                                  style={{
                                    padding: '6px 8px',
                                    backgroundColor: 'transparent',
                                    border: '1px solid transparent',
                                    borderRadius: '4px',
                                    color: '#ef4444',
                                    fontSize: '11px',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          ) : activeTab === 'models' ? (
            <div style={{ flex: 1, padding: '24px', overflowY: 'auto' }}>
              <div style={{ marginBottom: '20px' }}>
                <h3 style={{ fontSize: '18px', fontWeight: 600, color: '#FAF5FF', margin: '0 0 6px 0' }}>
                  Local Open-Source Model Weights
                </h3>
                <p style={{ fontSize: '12px', color: '#B8A7C9', margin: 0 }}>
                  Quantized weights running 100% locally on your discrete GPU. Zero cloud bills, complete privacy, unlimited runs.
                </p>
              </div>

              {/* Hardware Profile Card */}
              <div style={{
                padding: '14px 18px',
                backgroundColor: '#130A1C',
                borderRadius: '8px',
                border: '1px solid #3A2250',
                marginBottom: '20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <Cpu size={28} color="#10b981" />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '14px', color: '#fff' }}>
                      {status?.device?.name || 'Local Discrete GPU'}
                    </div>
                    <div style={{ fontSize: '11px', color: '#B8A7C9' }}>
                      Backend: {status?.backend || 'offline'} · Available VRAM: {status?.device?.vramTotalMb ? `${Math.round(status.device.vramTotalMb / 1024)}GB` : 'Probing…'}
                    </div>
                  </div>
                </div>

                <div style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  backgroundColor: status?.online ? '#064e3b' : '#3A2250',
                  color: status?.online ? '#6ee7b7' : '#B8A7C9',
                  fontSize: '11px',
                  fontWeight: 600,
                }}>
                  {status?.online ? 'Engine Connected' : 'Engine Offline'}
                </div>
              </div>

              {/* Dedicated Drive & Storage Location Card */}
              <div style={{
                padding: '16px 18px',
                backgroundColor: '#130A1C',
                borderRadius: '8px',
                border: '1px solid #3A2250',
                marginBottom: '20px',
              }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <HardDrive size={26} color={storageInfo?.isCustomDrive ? '#FF8C00' : '#a855f7'} />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '14px', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span>Model Storage Drive</span>
                        {storageInfo?.isCustomDrive && (
                          <span style={{ fontSize: '10px', backgroundColor: 'rgba(107,0,153, 0.2)', color: '#FF8C00', padding: '1px 6px', borderRadius: '4px' }}>
                            Dedicated Drive
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '11px', color: '#B8A7C9', marginTop: '2px' }}>
                        Store models on secondary NVMe/SSD drives to avoid filling your system drive.
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button
                      onClick={handlePickStorageFolder}
                      style={{
                        padding: '6px 12px',
                        backgroundColor: '#6B0099',
                        color: '#fff',
                        border: 'none',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <FolderOpen size={13} />
                      <span>Change Drive / Folder</span>
                    </button>

                    <button
                      onClick={() => setIsEditingPath(!isEditingPath)}
                      style={{
                        padding: '6px 10px',
                        backgroundColor: '#241636',
                        color: '#E3D8EE',
                        border: '1px solid #4B2F62',
                        borderRadius: '6px',
                        fontSize: '11px',
                        cursor: 'pointer',
                      }}
                    >
                      {isEditingPath ? 'Cancel' : 'Edit Path'}
                    </button>
                  </div>
                </div>

                {/* Path display or edit field */}
                {isEditingPath ? (
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
                    <input
                      type="text"
                      value={customPathInput}
                      onChange={(e) => setCustomPathInput(e.target.value)}
                      placeholder="e.g. D:\PlajahModels or E:\AI_Models"
                      style={{
                        flex: 1,
                        padding: '8px 12px',
                        backgroundColor: '#0A0610',
                        border: '1px solid #FF8C00',
                        borderRadius: '6px',
                        color: '#fff',
                        fontSize: '12px',
                        fontFamily: 'monospace',
                      }}
                    />
                    <button
                      onClick={handleSaveCustomPath}
                      style={{
                        padding: '8px 16px',
                        backgroundColor: '#10b981',
                        color: '#fff',
                        border: 'none',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Save Path
                    </button>
                  </div>
                ) : (
                  <div style={{
                    padding: '8px 12px',
                    backgroundColor: '#0A0610',
                    borderRadius: '6px',
                    fontFamily: 'monospace',
                    fontSize: '11px',
                    color: '#E3D8EE',
                    marginBottom: '10px',
                    wordBreak: 'break-all',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}>
                    <Folder size={14} color="#8F7AA3" />
                    <span>{storageInfo?.path || 'Detecting storage path…'}</span>
                  </div>
                )}

                {/* Storage space bar */}
                {storageInfo && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#B8A7C9', marginBottom: '4px' }}>
                      <span>Drive Space ({storageInfo.driveName})</span>
                      <span style={{ color: storageInfo.freeSpaceGb < 25 ? '#ef4444' : '#10b981', fontWeight: 600 }}>
                        {storageInfo.freeSpaceGb} GB free of {storageInfo.totalSpaceGb} GB
                      </span>
                    </div>
                    <div style={{ height: '6px', backgroundColor: '#241636', borderRadius: '3px', overflow: 'hidden' }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.min(100, Math.max(5, Math.round(((storageInfo.totalSpaceGb - storageInfo.freeSpaceGb) / storageInfo.totalSpaceGb) * 100)))}%`,
                          backgroundColor: storageInfo.freeSpaceGb < 25 ? '#ef4444' : storageInfo.freeSpaceGb < 50 ? '#D40055' : '#10b981',
                          borderRadius: '3px',
                        }}
                      />
                    </div>

                    {storageInfo.freeSpaceGb < 25 && (
                      <div style={{
                        marginTop: '10px',
                        padding: '8px 12px',
                        backgroundColor: 'rgba(239, 68, 68, 0.1)',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        borderRadius: '6px',
                        fontSize: '11px',
                        color: '#fca5a5',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                      }}>
                        <AlertCircle size={14} />
                        <span>Low disk space on current drive. Click <b>Change Drive / Folder</b> to store models on a secondary SSD/NVMe drive.</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Models List */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px', marginBottom: '28px' }}>
                {RECOMMENDED_MODELS.map((pkg) => {
                  const isInstalled = !!installedMap[pkg.id];
                  const isInstalling = installingId === pkg.id;

                  return (
                    <div
                      key={pkg.id}
                      style={{
                        padding: '14px',
                        backgroundColor: '#130A1C',
                        borderRadius: '8px',
                        border: isInstalled ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid #3A2250',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px' }}>
                          <span style={{ fontWeight: 600, fontSize: '13px', color: '#FAF5FF' }}>{pkg.name}</span>
                          <span style={{
                            fontSize: '10px',
                            fontWeight: 600,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor: isInstalled ? '#064e3b' : '#241636',
                            color: isInstalled ? '#6ee7b7' : '#B8A7C9',
                          }}>
                            {isInstalled ? 'Installed' : `${pkg.sizeGb} GB`}
                          </span>
                        </div>

                        <div style={{ fontSize: '10px', color: '#D40055', fontWeight: 500, marginBottom: '6px' }}>
                          {pkg.recommendedRole}
                        </div>

                        <p style={{ fontSize: '11px', color: '#B8A7C9', margin: '0 0 10px 0', lineHeight: 1.4 }}>
                          {pkg.description}
                        </p>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '10px', borderTop: '1px solid #1D1229' }}>
                        <span style={{ fontSize: '10px', color: '#8F7AA3' }}>
                          Req: {pkg.vramRequiredGb}GB VRAM
                        </span>

                        <button
                          onClick={async () => {
                            setInstallingId(pkg.id);
                            await installModel(pkg);
                            setInstallingId(null);
                            const updated = await auditInstalledModels();
                            setInstalledMap(updated);
                          }}
                          disabled={isInstalled || isInstalling}
                          style={{
                            padding: '5px 10px',
                            fontSize: '11px',
                            fontWeight: 600,
                            borderRadius: '4px',
                            border: 'none',
                            backgroundColor: isInstalled ? '#1D1229' : isInstalling ? '#5B4272' : '#6B0099',
                            color: isInstalled ? '#8F7AA3' : '#fff',
                            cursor: isInstalled || isInstalling ? 'default' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          {isInstalled ? (
                            <>
                              <CheckCircle2 size={12} color="#10b981" />
                              <span>Ready</span>
                            </>
                          ) : isInstalling ? (
                            <>
                              <RotateCw size={12} className="animate-spin" />
                              <span>Downloading…</span>
                            </>
                          ) : (
                            <>
                              <Download size={12} />
                              <span>Install Weights</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* CURATED PRODUCTION LORA LIBRARY SECTION */}
              <div style={{ marginTop: '24px', marginBottom: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Sparkles size={16} color="#D40055" />
                  <span style={{ fontWeight: 600, fontSize: '14px', color: '#FAF5FF' }}>
                    Curated Production LoRA Adapters (100% Free / On-Device)
                  </span>
                  <span style={{ fontSize: '11px', color: '#8F7AA3' }}>
                    Speed, Skin Texture, Hands, Lighting & Styles
                  </span>
                </div>
                <span style={{
                  fontSize: '11px',
                  backgroundColor: 'rgba(212,0,85, 0.1)',
                  color: '#D40055',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  border: '1px solid rgba(212,0,85, 0.25)',
                  fontWeight: 600,
                }}>
                  {loras.length} LoRAs Available
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
                {loras.map((loraItem) => {
                  const isInstalled = loraInstallState[loraItem.id] === 'installed';
                  const isDownloading = loraInstallState[loraItem.id] === 'downloading';
                  return (
                    <div
                      key={loraItem.id}
                      style={{
                        padding: '14px',
                        backgroundColor: '#130A1C',
                        borderRadius: '8px',
                        border: isInstalled ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid #3A2250',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px' }}>
                          <span style={{ fontWeight: 600, fontSize: '13px', color: '#FAF5FF' }}>
                            {loraItem.name}
                          </span>
                          <span style={{
                            fontSize: '10px',
                            fontWeight: 600,
                            padding: '2px 6px',
                            borderRadius: '4px',
                            backgroundColor: isInstalled ? '#064e3b' : '#241636',
                            color: isInstalled ? '#6ee7b7' : '#B8A7C9',
                          }}>
                            {isInstalled ? 'Installed' : '~' + loraItem.vramOverheadMb + ' MB'}
                          </span>
                        </div>

                        <div style={{ fontSize: '10px', color: '#FF8C00', fontWeight: 500, marginBottom: '6px' }}>
                          Category: {loraItem.category.replace('_', ' ').toUpperCase()} · License: {loraItem.license}
                        </div>

                        <p style={{ fontSize: '11px', color: '#B8A7C9', margin: '0 0 8px 0', lineHeight: 1.4 }}>
                          {loraItem.description}
                        </p>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '10px' }}>
                          {loraItem.triggerWords.slice(0, 3).map((tw, idx) => (
                            <span
                              key={idx}
                              style={{
                                fontSize: '10px',
                                backgroundColor: '#160D20',
                                color: '#E3D8EE',
                                padding: '1px 6px',
                                borderRadius: '4px',
                                border: '1px solid #241636',
                              }}
                            >
                              {tw}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '10px', borderTop: '1px solid #1D1229' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLoraId(loraItem.id);
                            setSelectedLoraWeight(loraItem.defaultWeight);
                            setActiveTab('cinema');
                            if (!prompt.includes(loraItem.triggerWords[0])) {
                              setPrompt(prev => prev ? prev + ', ' + loraItem.triggerWords[0] : loraItem.triggerWords[0]);
                            }
                          }}
                          style={{
                            padding: '4px 8px',
                            fontSize: '11px',
                            fontWeight: 600,
                            borderRadius: '4px',
                            border: '1px solid #3A2250',
                            backgroundColor: '#1D1229',
                            color: '#B8A7C9',
                            cursor: 'pointer',
                          }}
                        >
                          Use in Cinema Stills
                        </button>

                        <button
                          onClick={() => handleInstallLora(loraItem.id)}
                          disabled={isInstalled || isDownloading}
                          style={{
                            padding: '5px 10px',
                            fontSize: '11px',
                            fontWeight: 600,
                            borderRadius: '4px',
                            border: 'none',
                            backgroundColor: isInstalled ? '#1D1229' : isDownloading ? '#5B4272' : '#6B0099',
                            color: isInstalled ? '#8F7AA3' : '#fff',
                            cursor: isInstalled || isDownloading ? 'default' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          {isInstalled ? (
                            <>
                              <CheckCircle2 size={12} color="#10b981" />
                              <span>Ready</span>
                            </>
                          ) : isDownloading ? (
                            <>
                              <RotateCw size={12} className="animate-spin" />
                              <span>Downloading…</span>
                            </>
                          ) : (
                            <>
                              <Download size={12} />
                              <span>Install Weights</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '24px',
              position: 'relative',
            }}>
              {loading ? (
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '36px 32px',
                  maxWidth: '500px',
                  width: '90%',
                  background: 'linear-gradient(180deg, #160D20 0%, #100B17 100%)',
                  borderRadius: '16px',
                  border: '1px solid #3A2250',
                  boxShadow: '0 25px 70px rgba(0,0,0,0.85), 0 0 40px rgba(212,0,85,0.06)',
                  textAlign: 'center',
                  position: 'relative',
                  overflow: 'hidden',
                }}>
                  {/* Glowing Neural Ring */}
                  <div style={{
                    width: '64px',
                    height: '64px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, rgba(212,0,85,0.2), rgba(107,0,153,0.2))',
                    border: '2px solid rgba(212,0,85,0.6)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: '18px',
                    boxShadow: '0 0 30px rgba(212,0,85,0.3)',
                  }}>
                    <RotateCw size={28} className="animate-spin" color="#D40055" />
                  </div>

                  {/* Stage Headline */}
                  <div style={{ fontSize: '16px', fontWeight: 700, color: '#FAF5FF', marginBottom: '6px' }}>
                    {progressPct < 25 ? 'Preparing Neural Tensors…'
                      : progressPct < 60 ? 'Sampling on NVIDIA RTX 4070…'
                      : progressPct < 90 ? 'Decoding VAE Latent Tensor…'
                      : 'Finalizing Canvas…'}
                  </div>

                  {/* Real-time Stage Description */}
                  <div style={{ fontSize: '12px', color: '#B8A7C9', marginBottom: '22px', minHeight: '18px' }}>
                    {progressMsg || 'Running on-device discrete GPU diffusion…'}
                  </div>

                  {/* Animated Progress Bar */}
                  <div style={{
                    width: '100%',
                    height: '8px',
                    backgroundColor: '#241636',
                    borderRadius: '4px',
                    overflow: 'hidden',
                    marginBottom: '14px',
                    border: '1px solid rgba(255,255,255,0.06)',
                  }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.max(8, progressPct)}%`,
                        background: 'linear-gradient(90deg, #D40055 0%, #FF8C00 100%)',
                        borderRadius: '4px',
                        transition: 'width 0.3s ease-out',
                        boxShadow: '0 0 12px rgba(107,0,153,0.5)',
                      }}
                    />
                  </div>

                  {/* Real-Time Elapsed Ticker and Percentage */}
                  <div style={{
                    width: '100%',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '11px',
                    color: '#8F7AA3',
                    padding: '0 4px',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Clock size={12} color="#B8A7C9" />
                      <span style={{ color: '#E3D8EE', fontWeight: 600 }}>{elapsedSec.toFixed(1)}s elapsed</span>
                    </div>
                    <div style={{ color: '#D40055', fontWeight: 700 }}>
                      {progressPct}% Completed
                    </div>
                  </div>

                  {/* Hardware Status Pill */}
                  <div style={{
                    marginTop: '22px',
                    padding: '6px 14px',
                    backgroundColor: 'rgba(16, 185, 129, 0.08)',
                    border: '1px solid rgba(16, 185, 129, 0.25)',
                    borderRadius: '20px',
                    fontSize: '10px',
                    fontWeight: 600,
                    color: '#34d399',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}>
                    <Cpu size={12} />
                    <span>NVIDIA GeForce RTX 4070 · On-Device DirectML · 0 Credits (100% Free)</span>
                  </div>
                </div>
              ) : outputUrl ? (
                <img
                  src={outputUrl}
                  alt="Rendered output"
                  style={{
                    maxWidth: '100%',
                    maxHeight: '100%',
                    objectFit: 'contain',
                    borderRadius: '4px',
                    boxShadow: '0 8px 30px rgba(0,0,0,0.8)',
                  }}
                />
              ) : sourceImage ? (
                <div style={{ position: 'relative', maxWidth: '100%', maxHeight: '100%' }}>
                  <img
                    src={sourceImage}
                    alt="Source reference"
                    style={{
                      maxWidth: '100%',
                      maxHeight: '100%',
                      objectFit: 'contain',
                      borderRadius: '4px',
                      opacity: 0.7,
                    }}
                  />
                  <div style={{
                    position: 'absolute',
                    bottom: '12px',
                    left: '12px',
                    backgroundColor: 'rgba(0,0,0,0.7)',
                    padding: '4px 8px',
                    borderRadius: '4px',
                    fontSize: '11px',
                  }}>
                    Source Image Loaded
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', color: '#5B4272' }}>
                  <ImageIcon size={48} style={{ margin: '0 auto 12px', opacity: 0.4 }} />
                  <div style={{ fontSize: '14px', fontWeight: 500, color: '#B8A7C9' }}>No Active Render</div>
                  <div style={{ fontSize: '12px', maxWidth: '300px', margin: '4px auto 0' }}>
                    Choose your directorial settings on the left and hit Generate to render on your local discrete GPU.
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Bottom Destination Bar (Timeline & Tela export) */}
          {outputUrl && activeTab !== 'models' && (
            <div style={{
              padding: '12px 18px',
              backgroundColor: '#130A1C',
              borderTop: '1px solid #3A2250',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}>
              <div role={metaIsError ? 'alert' : undefined} style={{ fontSize: '12px', color: metaIsError ? '#f87171' : '#10b981', display: 'flex', alignItems: 'center', gap: '6px' }}>
                {metaIsError ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />}
                <span>{metaNote || 'Ready'}</span>
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                {onSendToTimeline && (
                  <button
                    onClick={() => onSendToTimeline(outputUrl)}
                    style={{
                      padding: '7px 12px',
                      backgroundColor: '#6B0099',
                      border: 'none',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <PlusCircle size={14} />
                    <span>Drop into Fabula Timeline</span>
                  </button>
                )}

                {onSendToTela && (
                  <button
                    onClick={() => onSendToTela(outputUrl)}
                    style={{
                      padding: '7px 12px',
                      backgroundColor: '#6B0099',
                      border: 'none',
                      borderRadius: '4px',
                      color: '#fff',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Layers size={14} />
                    <span>Place in {CANVAS_BRAND} Canvas</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Master 3D LUT & Film Look Gallery Modal */}
      {showLookGallery && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0, 0, 0, 0.8)',
            backdropFilter: 'blur(10px)',
            padding: 16,
          }}
          onClick={() => setShowLookGallery(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 820,
              maxHeight: '90vh',
              overflow: 'hidden',
              borderRadius: 16,
              boxShadow: '0 25px 60px rgba(0,0,0,0.9)',
              border: '1px solid rgba(255,255,255,0.15)',
              background: '#0A0610',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <TelaLookGallery
              sampleImageUrl={outputUrl || sourceImage || undefined}
              onApplyLut={(lut) => {
                setActiveLookId(lut.id);
                if (!prompt.toLowerCase().includes(lut.name.toLowerCase())) {
                  setPrompt((prev) => {
                    const cleanPrev = prev.trim();
                    if (!cleanPrev) return `Cinematic still, color graded with ${lut.name}`;
                    return `${cleanPrev}, ${lut.description}`;
                  });
                }
              }}
              onClearLut={() => setActiveLookId(null)}
              onClose={() => setShowLookGallery(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
