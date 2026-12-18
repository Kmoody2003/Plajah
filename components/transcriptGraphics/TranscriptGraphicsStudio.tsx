// components/transcriptGraphics/TranscriptGraphicsStudio.tsx
// Cue Graphics / Transcript Graphics Studio — standalone native app in Plajah Apps
// (and reusable/embeddable inside Fabula).
//
// Pipeline:
//   1. Drop Audio or Video of ANY length (streaming mediabunny 28s overlapping windows)
//      OR import SRT/VTT/TXT OR load a Stage MultiCorder recording session.
//   2. Transcribe (Auto Cloud -> On-Device Whisper, or explicit Local/Cloud).
//   3. Apply Criteria Rules (Scripture References ON by default -> Full Page Verse Graphic
//      + Address-Only Lower Third; plus Points, Quotes, Speakers, Giving, Announcements,
//      and unlimited Custom Keyword/Regex/AI criteria rules).
//   4. Style with Stage's real default templates (`SCRIPTURE_LAYOUTS`, `SLIDE_TEMPLATES`,
//      `SLIDE_THEMES`, saved Stage templates, Fabula CG lower thirds) OR generate imagery
//      from the scripture content itself (Instant Scenic Art or Plajah Cloud AI).
//   5. Preview over Alpha Checkerboard, Dark Studio, or real Video Frame at cue timecode.
//   6. Export 32-bit RGBA PNG with Alpha Channel (single or batch ZIP + SRT + JSON + EDL)
//      or jumpstart a Fabula Project & Edit Workflow in one click.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Upload, Sparkles, Download, Layers, FileText, Wand2, Play, Square,
  Check, Plus, Trash2, Image as ImageIcon, Film, BookOpen, Sliders,
  Package, Clapperboard, RefreshCw, Eye, Grid, AlertTriangle, Radio,
  Copy, ChevronRight, Settings2, CheckSquare, Square as SquareIcon,
} from 'lucide-react';
import {
  EXPORT_DIMENSIONS,
  type CriteriaRule,
  type CriteriaRuleKind,
  type CriteriaOutputMode,
  type GraphicCueItem,
  type ImageryMood,
  type ImageryStylePreset,
  type LowerThirdPosition,
  type TranscriptDocument,
  type TranscribeProgress,
  type TranscriptionEngineChoice,
} from '../../services/transcriptGraphics/types';
import {
  formatTimecode,
  grabVideoFrameAt,
  parseSrtOrVtt,
  segmentsToSrt,
  transcribeMediaFile,
} from '../../services/transcriptGraphics/mediaTranscriber';
import {
  DEFAULT_CRITERIA_RULES,
  SAMPLE_SERMON_TRANSCRIPT,
  buildScriptureCueItems,
  extractGraphicsFromTranscript,
} from '../../services/transcriptGraphics/criteriaEngine';
import {
  IMAGERY_MOODS,
  IMAGERY_STYLE_PRESETS,
  compileScriptureImagePrompt,
  generateScriptureImageCloud,
  renderScriptureScenicArtwork,
} from '../../services/transcriptGraphics/scriptureImagery';
import {
  FABULA_CG_LT_PRESETS,
  STAGE_LOWER_THIRD_STYLES,
  canvasHasTransparency,
  exportGraphicsPackZip,
  renderGraphicItemToCanvas,
  renderGraphicToPngBlob,
  triggerBlobDownload,
} from '../../services/transcriptGraphics/graphicRenderer';
import { SCRIPTURE_LAYOUTS, type LayoutFamily } from '../../services/ambo/scriptureLayouts';
import { SLIDE_TEMPLATES } from '../../services/ambo/slideTemplates/registry';
import { SLIDE_THEMES } from '../../services/ambo/slideTemplates/themes';
import { listMyTemplates, type SavedTemplate } from '../../services/ambo/templateLibrary';
import { TRANSLATIONS, EXTRA_ENGLISH_EDITIONS } from '../../services/bibleService';
import { stageMultiCorder } from '../../services/ambo/stageMultiCorder';
import { launchFabulaWorkflow } from '../../services/productionWorkflow/fabulaWorkflowBridge';

export interface TranscriptGraphicsStudioProps {
  onClose?: () => void;
  embedded?: boolean;
  initialTranscript?: TranscriptDocument | null;
  initialMediaFile?: File | null;
}

const ACCENT_SWATCHES = ['#D4AF37', '#F5C542', '#FF8C00', '#00DAF3', '#D0BCFF', '#2BE0A8', '#E3261F', '#FFFFFF'];
const FAMILIES: LayoutFamily[] = ['Opaque', 'Transparent', 'Panel', 'Overlay', 'Art Council', 'Modern & Abstract', 'Urban & Grunge', 'Typographic'];
const ALL_ENGLISH_TRANSLATIONS = [
  ...TRANSLATIONS.filter((t) => t.lang === 'en'),
  ...EXTRA_ENGLISH_EDITIONS,
];

const POSITIONS: Array<{ id: LowerThirdPosition; label: string }> = [
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-right', label: 'Top Right' },
];

const CHECKER_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #22202d 25%, transparent 25%), linear-gradient(-45deg, #22202d 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #22202d 75%), linear-gradient(-45deg, transparent 75%, #22202d 75%)',
  backgroundSize: '20px 20px',
  backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
  backgroundColor: '#15131d',
};

const TranscriptGraphicsStudio: React.FC<TranscriptGraphicsStudioProps> = ({
  onClose,
  embedded = false,
  initialTranscript = null,
  initialMediaFile = null,
}) => {
  // Source & Transcription
  const [mediaFile, setMediaFile] = useState<File | null>(initialMediaFile);
  const [mediaUrl, setMediaUrl] = useState<string>('');
  const [mediaDuration, setMediaDuration] = useState<number>(0);
  const [engineChoice, setEngineChoice] = useState<TranscriptionEngineChoice>('auto');
  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState<TranscribeProgress | null>(null);
  const [transcript, setTranscript] = useState<TranscriptDocument | null>(initialTranscript);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const customImageInputRef = useRef<HTMLInputElement>(null);
  const mediaElRef = useRef<HTMLVideoElement | null>(null);

  // Criteria & Graphics
  const [rules, setRules] = useState<CriteriaRule[]>(() => DEFAULT_CRITERIA_RULES.map((r) => ({ ...r })));
  const [translation, setTranslation] = useState<string>('kjv');
  const [graphics, setGraphics] = useState<GraphicCueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<'all' | 'full-page' | 'lower-third' | 'scripture'>('all');
  const [scanning, setScanning] = useState(false);

  // Left & Right Pane Tabs
  const [leftTab, setLeftTab] = useState<'source' | 'criteria' | 'transcript'>('source');
  const [rightTab, setRightTab] = useState<'content' | 'template' | 'imagery'>('template');
  const [layoutFamily, setLayoutFamily] = useState<LayoutFamily | 'ALL'>('ALL');
  const [savedLooks, setSavedLooks] = useState<SavedTemplate[]>([]);

  // Preview & Export
  const [dimId, setDimId] = useState<string>('hd');
  const dim = useMemo(() => EXPORT_DIMENSIONS.find((d) => d.id === dimId) || EXPORT_DIMENSIONS[0], [dimId]);
  const [backdropMode, setBackdropMode] = useState<'checker' | 'dark' | 'video'>('checker');
  const [videoFrameCanvas, setVideoFrameCanvas] = useState<HTMLCanvasElement | null>(null);
  const [previewHasAlpha, setPreviewHasAlpha] = useState<boolean>(true);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  // Custom Rule Creator
  const [showAddRule, setShowAddRule] = useState(false);
  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleKind, setNewRuleKind] = useState<CriteriaRuleKind>('keyword');
  const [newRuleMode, setNewRuleMode] = useState<CriteriaOutputMode>('both');
  const [newRuleExpr, setNewRuleExpr] = useState('');
  const [newRuleSlideId, setNewRuleSlideId] = useState('big-quote');

  // Cloud Image Engine & Status
  const [cloudEngine, setCloudEngine] = useState<'spark-image' | 'pro-image' | 'ultra-image'>('spark-image');
  const [busyMsg, setBusyMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<string>('');

  // Load Stage's saved scripture looks (personal + local)
  useEffect(() => {
    listMyTemplates('scripture-look').then(setSavedLooks).catch(() => {});
  }, []);

  // Check if Stage handed off a live recording transcript via sessionStorage/window event
  useEffect(() => {
    const handoff = (window as any).__plajahCueGraphicsHandoff as { transcript?: TranscriptDocument; file?: File } | undefined;
    if (handoff?.transcript) {
      delete (window as any).__plajahCueGraphicsHandoff;
      setTranscript(handoff.transcript);
      if (handoff.file) setMediaFile(handoff.file);
      setLeftTab('transcript');
    }
  }, []);

  // Object URL lifecycle for dropped audio/video file
  useEffect(() => {
    if (!mediaFile) {
      setMediaUrl('');
      return;
    }
    const url = URL.createObjectURL(mediaFile);
    setMediaUrl(url);
    return () => {
      try { URL.revokeObjectURL(url); } catch { /* */ }
    };
  }, [mediaFile]);

  const selectedItem = useMemo(
    () => graphics.find((g) => g.id === selectedId) || graphics[0] || null,
    [graphics, selectedId],
  );

  // Ensure selectedId always points to an existing graphic
  useEffect(() => {
    if (!selectedId && graphics[0]) setSelectedId(graphics[0].id);
    else if (selectedId && !graphics.some((g) => g.id === selectedId)) {
      setSelectedId(graphics[0]?.id || null);
    }
  }, [graphics, selectedId]);

  const isVideoFile = useMemo(
    () => !!mediaFile && (mediaFile.type.startsWith('video') || /\.(mp4|mov|mkv|webm|m4v|avi)$/i.test(mediaFile.name)),
    [mediaFile],
  );

  // Grab video frame at the selected graphic's timestamp when Video Frame preview is active
  useEffect(() => {
    let alive = true;
    if (backdropMode !== 'video' || !isVideoFile || !mediaUrl || !selectedItem) {
      setVideoFrameCanvas(null);
      return;
    }
    grabVideoFrameAt(mediaUrl, selectedItem.startSec).then((frame) => {
      if (alive) setVideoFrameCanvas(frame);
    });
    return () => { alive = false; };
  }, [backdropMode, isVideoFile, mediaUrl, selectedItem?.id, selectedItem?.startSec]);

  // Live Canvas Preview Render
  useEffect(() => {
    let cancelled = false;
    const canvas = previewCanvasRef.current;
    if (!canvas || !selectedItem) return;

    const previewScale = Math.min(1, 1280 / Math.max(dim.w, dim.h));
    const W = Math.max(320, Math.round(dim.w * previewScale));
    const H = Math.max(240, Math.round(dim.h * previewScale));
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    (async () => {
      const off = document.createElement('canvas');
      off.width = W;
      off.height = H;
      const octx = off.getContext('2d', { alpha: true })!;
      await renderGraphicItemToCanvas(octx, selectedItem, W, H);
      if (cancelled) return;

      setPreviewHasAlpha(canvasHasTransparency(off));

      ctx.clearRect(0, 0, W, H);
      if (backdropMode === 'video' && videoFrameCanvas) {
        const k = Math.max(W / videoFrameCanvas.width, H / videoFrameCanvas.height);
        const dw = videoFrameCanvas.width * k;
        const dh = videoFrameCanvas.height * k;
        ctx.drawImage(videoFrameCanvas, (W - dw) / 2, (H - dh) / 2, dw, dh);
      } else if (backdropMode === 'dark') {
        ctx.fillStyle = '#09080f';
        ctx.fillRect(0, 0, W, H);
      }
      ctx.drawImage(off, 0, 0);
    })();

    return () => { cancelled = true; };
  }, [selectedItem, dim.w, dim.h, backdropMode, videoFrameCanvas]);

  // Scan transcript using all enabled criteria rules
  const runCriteriaScan = useCallback(
    async (doc: TranscriptDocument | null, activeRules = rules, trans = translation, runAi = false) => {
      if (!doc || !doc.segments.length) return;
      setScanning(true);
      setErrorMsg('');
      try {
        const items = await extractGraphicsFromTranscript(doc.segments, activeRules, {
          translationOverride: trans,
          runAiRules: runAi,
        });

        // If scripture rule defaults to Instant Scenic Art, synthesize scenic artwork immediately
        const hydrated = items.map((item) => {
          if (item.kind === 'full-page' && item.imageMode === 'generated-scenic' && !item.imageUrl) {
            const { dataUrl, analysis } = renderScriptureScenicArtwork(item.reference || item.headline, item.body, {
              width: 1920,
              height: 1080,
              mood: item.imageMood,
              style: item.imageStyle,
              accent: item.accent,
            });
            return {
              ...item,
              imageUrl: dataUrl,
              imageMood: analysis.mood,
              imagePrompt: analysis.prompt,
              imageStatus: 'ready' as const,
            };
          }
          return item;
        });

        setGraphics(hydrated);
        if (hydrated[0]) setSelectedId(hydrated[0].id);
      } catch (e: any) {
        setErrorMsg(e?.message || 'Could not scan transcript criteria.');
      } finally {
        setScanning(false);
      }
    },
    [rules, translation],
  );

  // Auto-scan initial transcript if handed in
  useEffect(() => {
    if (initialTranscript && !graphics.length) {
      void runCriteriaScan(initialTranscript);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTranscript]);

  // Handlers: File Drop / Transcribe
  const handleMediaSelected = (file: File | undefined | null) => {
    if (!file) return;
    setMediaFile(file);
    setErrorMsg('');
    setProgress(null);
  };

  const handleStartTranscribe = async () => {
    if (!mediaFile || transcribing) return;
    setTranscribing(true);
    setErrorMsg('');
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      const doc = await transcribeMediaFile(mediaFile, {
        engine: engineChoice,
        signal: ac.signal,
        onProgress: (p) => {
          setProgress(p);
          if (p.partialSegments.length) {
            setTranscript({
              sourceName: mediaFile.name,
              sourceKind: isVideoFile ? 'video' : 'audio',
              durationSec: p.durationSec,
              engine: p.engineLabel,
              segments: p.partialSegments,
              fullText: p.partialSegments.map((s) => s.text).join(' '),
            });
          }
        },
      });
      setTranscript(doc);
      setMediaDuration(doc.durationSec);
      setLeftTab('transcript');
      await runCriteriaScan(doc, rules, translation, false);
    } catch (e: any) {
      if (!ac.signal.aborted) {
        setErrorMsg(e?.message || 'Transcription failed.');
      }
    } finally {
      setTranscribing(false);
      abortRef.current = null;
    }
  };

  const handleStopTranscribe = () => {
    abortRef.current?.abort();
  };

  const handleImportTextTranscript = async (file: File | undefined | null) => {
    if (!file) return;
    const raw = await file.text();
    const segs = parseSrtOrVtt(raw);
    if (!segs.length) {
      setErrorMsg('No readable lines found in transcript file.');
      return;
    }
    const doc: TranscriptDocument = {
      sourceName: file.name,
      sourceKind: 'text',
      durationSec: segs[segs.length - 1]?.endSec || 60,
      engine: 'Imported Transcript',
      segments: segs,
      fullText: segs.map((s) => s.text).join(' '),
    };
    setTranscript(doc);
    setLeftTab('transcript');
    await runCriteriaScan(doc, rules, translation, false);
  };

  const handleLoadDemoSermon = async () => {
    setErrorMsg('');
    setTranscript(SAMPLE_SERMON_TRANSCRIPT);
    setLeftTab('transcript');
    await runCriteriaScan(SAMPLE_SERMON_TRANSCRIPT, rules, translation, false);
  };

  const handleLoadStageRecording = async () => {
    const snap = stageMultiCorder.getSnapshot();
    const sess = snap.lastSession || snap.recentSessions[0];
    if (!sess) {
      setErrorMsg('No Stage MultiCorder recording found yet. Record a session in Stage first.');
      return;
    }
    const hydrated = await stageMultiCorder.hydrateSessionBlobs(sess);
    if (hydrated.transcript && hydrated.transcript.segments.length) {
      setTranscript(hydrated.transcript);
      setLeftTab('transcript');
      await runCriteriaScan(hydrated.transcript, rules, translation, false);
    }
    const primaryTrack = hydrated.tracks.find((t) => t.blob && t.kind === 'secondary-bus-mix') || hydrated.tracks.find((t) => t.blob);
    if (primaryTrack?.blob) {
      const f = new File([primaryTrack.blob], `${hydrated.title.replace(/[^\w\-]+/g, '_')}.webm`, { type: primaryTrack.mime || 'video/webm' });
      setMediaFile(f);
    }
  };

  // Update a single graphic item
  const updateItem = useCallback((id: string, patch: Partial<GraphicCueItem>) => {
    setGraphics((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  }, []);

  // Batch-apply current item's visual style to all items of the same kind (lower-third or full-page)
  const applyStyleToAllOfKind = () => {
    if (!selectedItem) return;
    setGraphics((prev) =>
      prev.map((g) => {
        if (g.kind !== selectedItem.kind) return g;
        return {
          ...g,
          renderer: selectedItem.renderer,
          layoutId: selectedItem.layoutId,
          themeId: selectedItem.themeId,
          cgGraphicId: selectedItem.cgGraphicId,
          accent: selectedItem.accent,
          refScale: selectedItem.refScale,
          position: selectedItem.position,
          addressOnly: selectedItem.addressOnly,
          showTranslationInLowerThird: selectedItem.showTranslationInLowerThird,
          transparentBackground: selectedItem.transparentBackground,
          trimToBounds: selectedItem.trimToBounds,
        };
      }),
    );
    setBusyMsg(`Applied style to all ${selectedItem.kind === 'lower-third' ? 'Lower Thirds' : 'Full Page graphics'}.`);
    setTimeout(() => setBusyMsg(''), 2500);
  };

  // Generate Content-Based Scripture Imagery (Instant Scenic OR Cloud AI)
  const generateImageForItem = async (
    item: GraphicCueItem,
    mode: 'generated-scenic' | 'generated-cloud',
  ) => {
    const prompt = item.imagePrompt?.trim() || compileScriptureImagePrompt(item.reference || item.headline, item.body, item.imageStyle, item.imageMood);
    if (mode === 'generated-scenic') {
      const { dataUrl, analysis } = renderScriptureScenicArtwork(item.reference || item.headline, item.body, {
        width: Math.min(2560, dim.w),
        height: Math.min(1440, dim.h),
        mood: item.imageMood,
        style: item.imageStyle,
        accent: item.accent,
      });
      updateItem(item.id, {
        imageMode: 'generated-scenic',
        imageUrl: dataUrl,
        imageMood: analysis.mood,
        imagePrompt: prompt,
        imageStatus: 'ready',
        imageError: undefined,
        transparentBackground: item.kind === 'lower-third' ? true : false,
        layoutId: item.kind === 'full-page' && item.renderer === 'stage-scripture' ? 'story-verse' : item.layoutId,
      });
      return;
    }

    // Cloud AI via Plajah `/api/gen-cloud` (explicit user click)
    updateItem(item.id, { imageMode: 'generated-cloud', imageStatus: 'generating', imageError: undefined, imagePrompt: prompt });
    const aspect = dim.w === dim.h ? '1:1' : dim.w < dim.h ? '9:16' : '16:9';
    const res = await generateScriptureImageCloud({ prompt, engine: cloudEngine, aspect });
    if (res.ok) {
      updateItem(item.id, {
        imageMode: 'generated-cloud',
        imageUrl: res.url,
        imageStatus: 'ready',
        imageError: undefined,
        transparentBackground: item.kind === 'lower-third' ? true : false,
        layoutId: item.kind === 'full-page' && item.renderer === 'stage-scripture' ? 'story-verse' : item.layoutId,
      });
    } else {
      updateItem(item.id, {
        imageStatus: 'error',
        imageError: 'error' in res ? res.error : 'Image generation failed.',
      });
    }
  };

  const generateScenicForAllScriptureFullPages = () => {
    setGraphics((prev) =>
      prev.map((item) => {
        if (item.kind !== 'full-page') return item;
        const { dataUrl, analysis } = renderScriptureScenicArtwork(item.reference || item.headline, item.body, {
          width: 1920,
          height: 1080,
          mood: item.imageMood,
          style: item.imageStyle,
          accent: item.accent,
        });
        return {
          ...item,
          imageMode: 'generated-scenic',
          imageUrl: dataUrl,
          imageMood: analysis.mood,
          imagePrompt: analysis.prompt,
          imageStatus: 'ready',
          transparentBackground: false,
          layoutId: item.renderer === 'stage-scripture' ? 'story-verse' : item.layoutId,
        };
      }),
    );
    setBusyMsg('Generated content-matched scenic artwork for all Full-Page graphics.');
    setTimeout(() => setBusyMsg(''), 3000);
  };

  // Manual Graphic Creation from any transcript line
  const addManualGraphicFromSegment = (seg: { startSec: number; endSec: number; text: string }) => {
    const scriptureRule = rules.find((r) => r.kind === 'scripture') || DEFAULT_CRITERIA_RULES[0];
    const items = buildScriptureCueItems({
      rule: { ...scriptureRule, outputMode: 'both' },
      startSec: seg.startSec,
      endSec: Math.max(seg.endSec, seg.startSec + 6),
      matchedSnippet: seg.text,
      reference: seg.text.slice(0, 46),
      translation: translation.toUpperCase(),
      verseText: seg.text,
    });
    setGraphics((prev) => [...prev, ...items].sort((a, b) => a.startSec - b.startSec));
    if (items[0]) setSelectedId(items[0].id);
  };

  // Add Custom Criteria Rule
  const handleAddCustomRule = () => {
    if (!newRuleName.trim()) return;
    const rule: CriteriaRule = {
      id: `rule_custom_${Date.now().toString(36)}`,
      name: newRuleName.trim(),
      kind: newRuleKind,
      enabled: true,
      outputMode: newRuleMode,
      description:
        newRuleKind === 'keyword'
          ? `Matches keywords: ${newRuleExpr}`
          : newRuleKind === 'regex'
            ? `Matches pattern /${newRuleExpr}/i`
            : `AI prompt: ${newRuleExpr}`,
      keywords: newRuleKind === 'keyword' ? newRuleExpr.split(',').map((s) => s.trim()).filter(Boolean) : undefined,
      regex: newRuleKind === 'regex' ? newRuleExpr.trim() : undefined,
      aiPrompt: newRuleKind === 'ai-prompt' ? newRuleExpr.trim() : undefined,
      fullPageRenderer: 'stage-slide',
      fullPageLayoutId: newRuleSlideId,
      fullPageThemeId: 'sanctuary',
      lowerThirdRenderer: 'stage-address-lt',
      lowerThirdStyleId: 'stage-gold-bar',
      lowerThirdAddressOnly: false,
      showTranslationInLowerThird: false,
      accent: '#D4AF37',
      translation,
      versesPerGraphic: 3,
      defaultImageMode: 'template',
      cooldownSec: 15,
    };
    const next = [...rules, rule];
    setRules(next);
    setNewRuleName('');
    setNewRuleExpr('');
    setShowAddRule(false);
    if (transcript) {
      void runCriteriaScan(transcript, next, translation, newRuleKind === 'ai-prompt');
    }
  };

  // Single PNG (Alpha) Download
  const handleDownloadSinglePng = async (item: GraphicCueItem) => {
    setExporting(true);
    setExportProgress(`Rendering ${item.reference || item.headline} (RGBA Alpha PNG)...`);
    try {
      const rendered = await renderGraphicToPngBlob(item, { width: dim.w, height: dim.h });
      triggerBlobDownload(rendered.blob, rendered.filename);
      updateItem(item.id, { exportedAt: Date.now() });
    } catch (e: any) {
      setErrorMsg(e?.message || 'PNG export failed.');
    } finally {
      setExporting(false);
      setExportProgress('');
    }
  };

  // Batch ZIP Export of all selected PNGs (with alpha channel + SRT + JSON + EDL)
  const handleBatchExportZip = async () => {
    const picked = graphics.filter((g) => g.selected);
    if (!picked.length) {
      setErrorMsg('Select at least one graphic to export.');
      return;
    }
    setExporting(true);
    setErrorMsg('');
    try {
      const pack = await exportGraphicsPackZip(picked, transcript, {
        width: dim.w,
        height: dim.h,
        onProgress: (done, total, name) => setExportProgress(`Rendering PNG ${done}/${total} · ${name}`),
      });
      triggerBlobDownload(pack.blob, pack.filename);
      const now = Date.now();
      setGraphics((prev) => prev.map((g) => (g.selected ? { ...g, exportedAt: now } : g)));
    } catch (e: any) {
      setErrorMsg(e?.message || 'ZIP export failed.');
    } finally {
      setExporting(false);
      setExportProgress('');
    }
  };

  // Send Pack + Source Media straight into a Fabula Project & Edit
  const handleSendToFabula = async () => {
    const picked = graphics.filter((g) => g.selected);
    if (!picked.length && !mediaFile) {
      setErrorMsg('Generate graphics or load media before sending to Fabula.');
      return;
    }
    setExporting(true);
    setErrorMsg('');
    try {
      await launchFabulaWorkflow(
        {
          title: (transcript?.sourceName || mediaFile?.name || 'Cue Graphics Session').replace(/\.[^.]+$/, ''),
          sourceMediaFile: mediaFile,
          sourceMediaDurationSec: mediaDuration || transcript?.durationSec || 60,
          transcript,
          graphics: picked,
          width: dim.w,
          height: dim.h,
        },
        {
          openFabula: true,
          onProgress: (m) => setExportProgress(m),
        },
      );
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed sending pack to Fabula.');
    } finally {
      setExporting(false);
      setExportProgress('');
    }
  };

  const filteredQueue = useMemo(() => {
    return graphics.filter((g) => {
      if (queueFilter === 'full-page') return g.kind === 'full-page';
      if (queueFilter === 'lower-third') return g.kind === 'lower-third';
      if (queueFilter === 'scripture') return g.ruleKind === 'scripture';
      return true;
    });
  }, [graphics, queueFilter]);

  const companionItem = useMemo(() => {
    if (!selectedItem) return null;
    return graphics.find((g) => g.groupId === selectedItem.groupId && g.id !== selectedItem.id) || null;
  }, [graphics, selectedItem]);

  const selectedCount = useMemo(() => graphics.filter((g) => g.selected).length, [graphics]);
  const hasAiRuleEnabled = useMemo(() => rules.some((r) => r.enabled && r.kind === 'ai-prompt'), [rules]);

  return (
    <div className={`${embedded ? 'h-full w-full' : 'fixed inset-0 z-[55]'} bg-[#08070f] text-white flex flex-col overflow-hidden select-none`}>
      {/* ── Top Studio Header ── */}
      <header className="h-14 shrink-0 px-4 border-b border-white/10 bg-[#0d0b18]/95 backdrop-blur-xl flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#D4AF37] via-[#FF8C00] to-[#D40055] flex items-center justify-center shadow-lg shrink-0">
            <Layers size={18} className="text-black" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-black uppercase tracking-wider truncate">Cue Graphics</h1>
              <span className="px-2 py-0.5 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#D4AF37] text-[9px] font-black uppercase tracking-widest">
                Stage Templates · Alpha PNG
              </span>
            </div>
            <p className="text-[10px] text-white/45 truncate">
              Any-length Audio/Video Transcribe → Scripture Full-Page &amp; Address Lower Thirds
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap justify-end">
          {/* Resolution Preset */}
          <select
            value={dimId}
            onChange={(e) => setDimId(e.target.value)}
            className="bg-white/5 border border-white/12 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white outline-none focus:border-[#D4AF37]"
            title="PNG Export Resolution"
          >
            {EXPORT_DIMENSIONS.map((d) => (
              <option key={d.id} value={d.id} className="bg-[#120e20] text-white">
                {d.label}
              </option>
            ))}
          </select>

          {/* Bible Translation */}
          <select
            value={translation}
            onChange={(e) => {
              const next = e.target.value;
              setTranslation(next);
              setRules((prev) => prev.map((r) => (r.kind === 'scripture' ? { ...r, translation: next } : r)));
              if (transcript) void runCriteriaScan(transcript, rules.map((r) => (r.kind === 'scripture' ? { ...r, translation: next } : r)), next);
            }}
            className="bg-white/5 border border-white/12 rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-[#D4AF37] outline-none focus:border-[#D4AF37]"
            title="Default Scripture Translation"
          >
            {ALL_ENGLISH_TRANSLATIONS.map((t) => (
              <option key={t.slug} value={t.slug} className="bg-[#120e20] text-white">
                {t.label}
              </option>
            ))}
          </select>

          <button
            onClick={handleSendToFabula}
            disabled={exporting || (!selectedCount && !mediaFile)}
            className="px-3 py-1.5 rounded-lg bg-[#6B0099]/30 hover:bg-[#6B0099]/50 border border-[#D0BCFF]/30 text-[#D0BCFF] text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40 transition-colors"
            title="Send recordings, media, transcript & alpha PNG graphics into a Fabula Project & Edit"
          >
            <Clapperboard size={13} />
            <span>Send to Fabula</span>
          </button>

          <button
            onClick={handleBatchExportZip}
            disabled={exporting || selectedCount === 0}
            className="px-3.5 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#e5c14f] text-black text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 disabled:opacity-40 shadow-lg transition-colors"
          >
            <Package size={13} />
            <span>Export {selectedCount} PNGs (.ZIP)</span>
          </button>

          {onClose && (
            <button
              onClick={onClose}
              className="p-2 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-white/70 hover:text-white transition-colors"
              title="Close Cue Graphics"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </header>

      {/* Status / Error Banner */}
      {(errorMsg || busyMsg || exportProgress) && (
        <div className={`px-4 py-1.5 text-[11px] font-semibold flex items-center justify-between border-b border-white/10 ${errorMsg ? 'bg-red-500/15 text-red-200' : 'bg-[#00DAF3]/10 text-[#00DAF3]'}`}>
          <div className="flex items-center gap-2">
            {errorMsg ? <AlertTriangle size={13} /> : <RefreshCw size={13} className={exporting ? 'animate-spin' : ''} />}
            <span>{errorMsg || exportProgress || busyMsg}</span>
          </div>
          {errorMsg && (
            <button onClick={() => setErrorMsg('')} className="text-white/60 hover:text-white text-[10px] uppercase font-black">
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* ── Main 3-Column Studio Body ── */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[340px_1fr_360px] overflow-hidden">
        {/* ══ LEFT COLUMN: Source Media, Criteria Rules, Timecoded Transcript ══ */}
        <aside className="border-r border-white/10 bg-[#0c0a15] flex flex-col min-h-0 overflow-hidden">
          <div className="grid grid-cols-3 border-b border-white/10 bg-black/30 p-1 gap-1 shrink-0">
            {([
              ['source', '1. Media', Upload],
              ['criteria', '2. Criteria', Sliders],
              ['transcript', `3. Script (${transcript?.segments.length || 0})`, FileText],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setLeftTab(id)}
                className={`py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all ${
                  leftTab === id
                    ? 'bg-white/12 text-white border border-white/15'
                    : 'text-white/45 hover:text-white/80'
                }`}
              >
                <Icon size={12} />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-4 custom-scrollbar">
            {/* TAB 1: MEDIA SOURCE & STREAMING TRANSCRIBER */}
            {leftTab === 'source' && (
              <>
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f && /\.(srt|vtt|txt)$/i.test(f.name)) void handleImportTextTranscript(f);
                    else handleMediaSelected(f);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-2xl border-2 border-dashed border-white/15 hover:border-[#D4AF37]/60 bg-white/[0.02] hover:bg-[#D4AF37]/[0.04] p-5 text-center cursor-pointer transition-all space-y-2"
                >
                  <div className="w-11 h-11 mx-auto rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center text-[#D4AF37]">
                    <Film size={22} />
                  </div>
                  <p className="text-xs font-black uppercase tracking-wider">
                    Drop Audio or Video of Any Length
                  </p>
                  <p className="text-[10px] text-white/45 leading-relaxed">
                    MP4, MOV, MKV, WebM, MP3, WAV, M4A, FLAC — streamed in 28s overlapping chunks so multi-hour recordings never run out of memory.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="audio/*,video/*,.mp4,.mov,.mkv,.webm,.mp3,.wav,.m4a,.flac,.ogg"
                    className="hidden"
                    onChange={(e) => handleMediaSelected(e.target.files?.[0])}
                  />
                </div>

                {mediaFile && (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{mediaFile.name}</p>
                        <p className="text-[10px] text-white/45 font-mono">
                          {(mediaFile.size / 1e6).toFixed(1)} MB · {isVideoFile ? 'Video' : 'Audio'}
                          {mediaDuration > 0 ? ` · ${formatTimecode(mediaDuration)}` : ''}
                        </p>
                      </div>
                      <button
                        onClick={() => { setMediaFile(null); setMediaDuration(0); }}
                        className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>

                    {mediaUrl && (
                      <video
                        ref={mediaElRef}
                        src={mediaUrl}
                        controls
                        onLoadedMetadata={(e) => {
                          const d = e.currentTarget.duration;
                          if (Number.isFinite(d) && d > 0) setMediaDuration(d);
                        }}
                        className={`w-full rounded-lg bg-black ${isVideoFile ? 'aspect-video' : 'h-10'}`}
                      />
                    )}

                    {/* Engine Selector */}
                    <div className="space-y-1">
                      <label className="text-[9px] font-black uppercase tracking-widest text-white/40">
                        Transcription Engine
                      </label>
                      <div className="grid grid-cols-3 gap-1 bg-black/40 p-1 rounded-lg border border-white/10">
                        {([
                          ['auto', 'Auto'],
                          ['local', 'On-Device'],
                          ['cloud', 'Cloud Fast'],
                        ] as const).map(([val, lbl]) => (
                          <button
                            key={val}
                            onClick={() => setEngineChoice(val)}
                            className={`py-1 rounded text-[10px] font-bold transition-all ${
                              engineChoice === val ? 'bg-[#D4AF37] text-black' : 'text-white/55 hover:text-white'
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Transcribe / Stop CTA */}
                    {!transcribing ? (
                      <button
                        onClick={handleStartTranscribe}
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#FF8C00] text-black text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 hover:brightness-110 transition-all shadow-lg"
                      >
                        <Play size={14} fill="currentColor" />
                        <span>Transcribe &amp; Build Graphics</span>
                      </button>
                    ) : (
                      <div className="space-y-2">
                        <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#00DAF3] to-[#D4AF37] transition-all duration-300"
                            style={{ width: `${Math.max(4, Math.round((progress?.progress || 0) * 100))}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-mono text-white/65">
                          <span className="truncate">{progress?.statusText || 'Working...'}</span>
                          <span>{Math.round((progress?.progress || 0) * 100)}%</span>
                        </div>
                        <button
                          onClick={handleStopTranscribe}
                          className="w-full py-2 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-red-200 text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                        >
                          <Square size={12} fill="currentColor" />
                          <span>Stop &amp; Keep Transcript So Far</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Quick Alternate Inputs */}
                <div className="space-y-2 pt-2 border-t border-white/10">
                  <p className="text-[9px] font-black uppercase tracking-widest text-white/40">
                    Or Start From Existing Transcript / Stage Recording
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      onClick={() => textInputRef.current?.click()}
                      className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left text-xs font-bold flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <FileText size={14} className="text-[#00DAF3]" />
                        Import SRT / VTT / TXT Transcript
                      </span>
                      <ChevronRight size={13} className="text-white/40" />
                    </button>
                    <input
                      ref={textInputRef}
                      type="file"
                      accept=".srt,.vtt,.txt,text/plain"
                      className="hidden"
                      onChange={(e) => void handleImportTextTranscript(e.target.files?.[0])}
                    />

                    <button
                      onClick={handleLoadStageRecording}
                      className="w-full py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-left text-xs font-bold flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <Radio size={14} className="text-[#FF8C00]" />
                        Import Latest Stage MultiCorder Session
                      </span>
                      <ChevronRight size={13} className="text-white/40" />
                    </button>

                    <button
                      onClick={handleLoadDemoSermon}
                      className="w-full py-2 px-3 rounded-xl bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 border border-[#D4AF37]/30 text-[#F6E2A0] text-left text-xs font-bold flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <Sparkles size={14} className="text-[#D4AF37]" />
                        Load Demo Sermon (Psalm 23 · Isa 40 · John 3:16)
                      </span>
                      <ChevronRight size={13} className="text-[#D4AF37]" />
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: CRITERIA RULES */}
            {leftTab === 'criteria' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-black uppercase tracking-widest text-white/50">
                    Extraction Criteria Rules
                  </p>
                  <button
                    onClick={() => setShowAddRule((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 border border-[#D4AF37]/40 text-[#D4AF37] text-[10px] font-black uppercase tracking-wider flex items-center gap-1"
                  >
                    <Plus size={11} /> Custom Rule
                  </button>
                </div>

                {showAddRule && (
                  <div className="rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/[0.06] p-3 space-y-2.5">
                    <input
                      value={newRuleName}
                      onChange={(e) => setNewRuleName(e.target.value)}
                      placeholder="Rule name (e.g. Historical Dates, Sermon Definitions)"
                      className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-[#D4AF37]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={newRuleKind}
                        onChange={(e) => setNewRuleKind(e.target.value as CriteriaRuleKind)}
                        className="bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 text-[11px] outline-none"
                      >
                        <option value="keyword" className="bg-[#120e20]">Keywords (comma list)</option>
                        <option value="regex" className="bg-[#120e20]">Regex Pattern</option>
                        <option value="ai-prompt" className="bg-[#120e20]">AI Prompt Criteria</option>
                      </select>
                      <select
                        value={newRuleMode}
                        onChange={(e) => setNewRuleMode(e.target.value as CriteriaOutputMode)}
                        className="bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 text-[11px] outline-none"
                      >
                        <option value="both" className="bg-[#120e20]">Full Page + Lower Third</option>
                        <option value="lower-third" className="bg-[#120e20]">Lower Third Only</option>
                        <option value="full-page" className="bg-[#120e20]">Full Page Only</option>
                      </select>
                    </div>
                    <textarea
                      value={newRuleExpr}
                      onChange={(e) => setNewRuleExpr(e.target.value)}
                      rows={2}
                      placeholder={
                        newRuleKind === 'keyword'
                          ? 'Comma-separated phrases: grace, covenant, redemption'
                          : newRuleKind === 'regex'
                            ? 'Regex e.g. \\b(19|20)\\d{2}\\b'
                            : 'Describe what graphics to extract from the transcript...'
                      }
                      className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:border-[#D4AF37] resize-none"
                    />
                    <select
                      value={newRuleSlideId}
                      onChange={(e) => setNewRuleSlideId(e.target.value)}
                      className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 text-[11px] outline-none"
                    >
                      {SLIDE_TEMPLATES.slice(0, 16).map((t) => (
                        <option key={t.id} value={t.id} className="bg-[#120e20]">
                          Stage Template: {t.name}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-2">
                      <button
                        onClick={handleAddCustomRule}
                        className="flex-1 py-1.5 rounded-lg bg-[#D4AF37] text-black text-[11px] font-black uppercase"
                      >
                        Add Rule
                      </button>
                      <button
                        onClick={() => setShowAddRule(false)}
                        className="px-3 py-1.5 rounded-lg bg-white/10 text-white/70 text-[11px] font-bold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    className={`rounded-xl border p-3 space-y-2 transition-all ${
                      rule.enabled
                        ? 'border-[#D4AF37]/40 bg-[#D4AF37]/[0.05]'
                        : 'border-white/10 bg-white/[0.02] opacity-70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((r) => (r.id === rule.id ? { ...r, enabled: e.target.checked } : r)),
                            )
                          }
                          className="accent-[#D4AF37]"
                        />
                        <span className="text-xs font-black tracking-wide">{rule.name}</span>
                      </label>
                      {rule.id.startsWith('rule_custom_') && (
                        <button
                          onClick={() => setRules((prev) => prev.filter((r) => r.id !== rule.id))}
                          className="text-white/40 hover:text-red-400"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                    <p className="text-[10px] text-white/50 leading-relaxed">{rule.description}</p>

                    {rule.enabled && (
                      <div className="pt-1 space-y-2 border-t border-white/10">
                        <div className="grid grid-cols-3 gap-1">
                          {(['both', 'full-page', 'lower-third'] as const).map((m) => (
                            <button
                              key={m}
                              onClick={() =>
                                setRules((prev) =>
                                  prev.map((r) => (r.id === rule.id ? { ...r, outputMode: m } : r)),
                                )
                              }
                              className={`py-1 rounded text-[9.5px] font-black uppercase ${
                                rule.outputMode === m ? 'bg-white text-black' : 'bg-white/5 text-white/55 hover:text-white'
                              }`}
                            >
                              {m === 'both' ? 'Both' : m === 'full-page' ? 'Full Page' : 'Lower 3rd'}
                            </button>
                          ))}
                        </div>

                        {rule.kind === 'scripture' && (
                          <div className="space-y-1.5 text-[10.5px]">
                            <label className="flex items-center justify-between text-white/75">
                              <span>Lower Third: Address Only</span>
                              <input
                                type="checkbox"
                                checked={rule.lowerThirdAddressOnly}
                                onChange={(e) =>
                                  setRules((prev) =>
                                    prev.map((r) =>
                                      r.id === rule.id ? { ...r, lowerThirdAddressOnly: e.target.checked } : r,
                                    ),
                                  )
                                }
                                className="accent-[#D4AF37]"
                              />
                            </label>
                            <label className="flex items-center justify-between text-white/75">
                              <span>Full Page Imagery Mode</span>
                              <select
                                value={rule.defaultImageMode}
                                onChange={(e) =>
                                  setRules((prev) =>
                                    prev.map((r) =>
                                      r.id === rule.id
                                        ? { ...r, defaultImageMode: e.target.value as CriteriaRule['defaultImageMode'] }
                                        : r,
                                    ),
                                  )
                                }
                                className="bg-black/50 border border-white/15 rounded px-2 py-0.5 text-[10px]"
                              >
                                <option value="template" className="bg-[#120e20]">Stage Default Template</option>
                                <option value="generated-scenic" className="bg-[#120e20]">Auto Scenic Art from Verse</option>
                              </select>
                            </label>
                            <label className="flex items-center justify-between text-white/75">
                              <span>Max Verses / Full Page</span>
                              <input
                                type="number"
                                min={1}
                                max={6}
                                value={rule.versesPerGraphic}
                                onChange={(e) =>
                                  setRules((prev) =>
                                    prev.map((r) =>
                                      r.id === rule.id
                                        ? { ...r, versesPerGraphic: Math.max(1, Math.min(6, Number(e.target.value) || 3)) }
                                        : r,
                                    ),
                                  )
                                }
                                className="w-12 bg-black/50 border border-white/15 rounded px-1.5 py-0.5 text-center font-mono text-[10px]"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => void runCriteriaScan(transcript, rules, translation, false)}
                    disabled={!transcript || scanning}
                    className="flex-1 py-2.5 rounded-xl bg-[#D4AF37] hover:bg-[#e5c14f] text-black text-xs font-black uppercase tracking-wider disabled:opacity-40 flex items-center justify-center gap-1.5"
                  >
                    <Wand2 size={13} />
                    <span>{scanning ? 'Scanning...' : 'Scan & Build Graphics'}</span>
                  </button>
                  {hasAiRuleEnabled && (
                    <button
                      onClick={() => void runCriteriaScan(transcript, rules, translation, true)}
                      disabled={!transcript || scanning}
                      className="px-3 py-2.5 rounded-xl bg-[#6B0099]/40 border border-[#D0BCFF]/40 text-[#D0BCFF] text-[10px] font-black uppercase tracking-wider disabled:opacity-40"
                      title="Run AI Criteria prompts via Gemini"
                    >
                      Run AI
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: TIMECODED TRANSCRIPT */}
            {leftTab === 'transcript' && (
              <div className="space-y-2">
                {!transcript ? (
                  <div className="py-12 text-center text-white/40 space-y-2">
                    <FileText size={28} className="mx-auto opacity-40" />
                    <p className="text-xs font-bold">No transcript yet</p>
                    <p className="text-[10px]">Upload audio/video in tab 1 or load the demo sermon.</p>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between pb-2 border-b border-white/10">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold truncate">{transcript.sourceName}</p>
                        <p className="text-[9.5px] text-white/45 font-mono">
                          {transcript.segments.length} segments · {formatTimecode(transcript.durationSec)} · {transcript.engine}
                        </p>
                      </div>
                      <button
                        onClick={() =>
                          triggerBlobDownload(
                            new Blob([segmentsToSrt(transcript.segments)], { type: 'text/plain;charset=utf-8' }),
                            `${transcript.sourceName.replace(/\.[^.]+$/, '')}.srt`,
                          )
                        }
                        className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[9.5px] font-black uppercase"
                      >
                        .SRT
                      </button>
                    </div>
                    {transcript.segments.map((seg) => {
                      const linked = graphics.filter(
                        (g) => Math.abs(g.startSec - seg.startSec) < 1.5 || g.matchedSnippet === seg.text,
                      );
                      return (
                        <div
                          key={seg.id}
                          className={`rounded-xl border p-2.5 text-xs space-y-1.5 transition-all ${
                            linked.length
                              ? 'border-[#D4AF37]/35 bg-[#D4AF37]/[0.05]'
                              : 'border-white/8 bg-white/[0.02] hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <button
                              onClick={() => {
                                if (mediaElRef.current) {
                                  mediaElRef.current.currentTime = seg.startSec;
                                  mediaElRef.current.play().catch(() => {});
                                }
                                if (linked[0]) setSelectedId(linked[0].id);
                              }}
                              className="px-1.5 py-0.5 rounded bg-black/50 font-mono text-[10px] text-[#00DAF3] hover:bg-[#00DAF3]/20"
                            >
                              {formatTimecode(seg.startSec)}
                            </button>
                            <button
                              onClick={() => addManualGraphicFromSegment(seg)}
                              className="text-[9.5px] font-black uppercase text-white/45 hover:text-[#D4AF37] flex items-center gap-0.5"
                              title="Create graphic cue from this line"
                            >
                              <Plus size={10} /> Cue
                            </button>
                          </div>
                          <p className="text-[11.5px] text-white/85 leading-relaxed">{seg.text}</p>
                          {linked.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {linked.map((g) => (
                                <button
                                  key={g.id}
                                  onClick={() => setSelectedId(g.id)}
                                  className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${
                                    selectedItem?.id === g.id
                                      ? 'bg-[#D4AF37] text-black border-[#D4AF37]'
                                      : 'bg-black/40 text-[#F6E2A0] border-[#D4AF37]/35 hover:border-[#D4AF37]'
                                  }`}
                                >
                                  {g.kind === 'lower-third' ? 'LT' : 'FP'} · {g.reference || g.headline.slice(0, 18)}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* ══ CENTER COLUMN: Live Alpha Canvas Preview & Cue Queue ══ */}
        <main className="flex flex-col min-h-0 overflow-hidden bg-[#07060c]">
          {/* Preview Top Bar */}
          <div className="px-4 py-2.5 border-b border-white/10 bg-black/30 flex items-center justify-between gap-2 shrink-0 flex-wrap">
            <div className="flex items-center gap-2">
              {selectedItem ? (
                <>
                  <span
                    className={`px-2 py-0.5 rounded text-[9.5px] font-black uppercase tracking-wider ${
                      selectedItem.kind === 'lower-third'
                        ? 'bg-[#00DAF3]/20 text-[#00DAF3] border border-[#00DAF3]/40'
                        : 'bg-[#D4AF37]/20 text-[#D4AF37] border border-[#D4AF37]/40'
                    }`}
                  >
                    {selectedItem.kind === 'lower-third' ? 'Lower Third' : 'Full Page'}
                  </span>
                  <span className="text-xs font-bold truncate max-w-[240px]">
                    {selectedItem.reference || selectedItem.headline}
                  </span>
                  <span className="font-mono text-[10px] text-white/45">
                    @{formatTimecode(selectedItem.startSec)}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${
                      previewHasAlpha
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                        : 'bg-white/5 text-white/50 border-white/15'
                    }`}
                  >
                    {previewHasAlpha ? 'RGBA Alpha Channel' : 'Opaque Frame'}
                  </span>
                </>
              ) : (
                <span className="text-xs text-white/45 font-bold">Canvas Preview</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Backdrop Switcher */}
              <div className="inline-flex rounded-lg bg-white/5 border border-white/10 p-0.5 text-[9.5px] font-black uppercase">
                <button
                  onClick={() => setBackdropMode('checker')}
                  className={`px-2 py-1 rounded ${backdropMode === 'checker' ? 'bg-white text-black' : 'text-white/55 hover:text-white'}`}
                >
                  Alpha Grid
                </button>
                <button
                  onClick={() => setBackdropMode('dark')}
                  className={`px-2 py-1 rounded ${backdropMode === 'dark' ? 'bg-white text-black' : 'text-white/55 hover:text-white'}`}
                >
                  Dark
                </button>
                {isVideoFile && (
                  <button
                    onClick={() => setBackdropMode('video')}
                    className={`px-2 py-1 rounded ${backdropMode === 'video' ? 'bg-[#00DAF3] text-black' : 'text-white/55 hover:text-white'}`}
                  >
                    Video Frame
                  </button>
                )}
              </div>

              {companionItem && (
                <button
                  onClick={() => setSelectedId(companionItem.id)}
                  className="px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-[10px] font-black uppercase tracking-wider flex items-center gap-1"
                  title="Jump to paired Lower Third / Full Page graphic"
                >
                  <Eye size={11} className="text-[#D4AF37]" />
                  <span>View {companionItem.kind === 'lower-third' ? 'Address LT' : 'Full Page'}</span>
                </button>
              )}

              {selectedItem && (
                <button
                  onClick={() => void handleDownloadSinglePng(selectedItem)}
                  disabled={exporting}
                  className="px-3 py-1 rounded-lg bg-[#D4AF37] hover:bg-[#e5c14f] text-black text-[10px] font-black uppercase tracking-wider flex items-center gap-1"
                >
                  <Download size={11} />
                  <span>PNG (Alpha)</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Canvas Stage */}
          <div className="flex-1 min-h-0 flex items-center justify-center p-5 overflow-hidden">
            {selectedItem ? (
              <div
                className="relative max-w-full max-h-full rounded-xl overflow-hidden border border-white/15 shadow-[0_20px_70px_rgba(0,0,0,0.75)] flex items-center justify-center"
                style={{
                  aspectRatio: `${dim.w} / ${dim.h}`,
                  ...(backdropMode === 'checker' ? CHECKER_STYLE : { background: '#09080f' }),
                }}
              >
                <canvas
                  ref={previewCanvasRef}
                  className="max-w-full max-h-full block object-contain"
                  style={{ width: '100%', height: '100%' }}
                />
              </div>
            ) : (
              <div className="max-w-md text-center space-y-4 p-8 rounded-3xl border border-white/10 bg-white/[0.02]">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center text-[#D4AF37]">
                  <BookOpen size={30} />
                </div>
                <h2 className="text-lg font-black uppercase tracking-tight">
                  Transcript → Stage Graphics &amp; Alpha PNGs
                </h2>
                <p className="text-xs text-white/55 leading-relaxed">
                  Drop any audio or video file (even multi-hour sermons or broadcasts), transcribe it, and automatically generate <strong>Full-Page Scripture Graphics</strong> (using Stage’s default templates or generated scripture artwork) paired with <strong>Transparent Address-Only Lower Thirds</strong> ready for alpha PNG export.
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2.5 rounded-xl bg-white text-black text-xs font-black uppercase tracking-wider flex items-center gap-2 hover:bg-[#D4AF37] transition-colors"
                  >
                    <Upload size={14} /> Open Audio / Video
                  </button>
                  <button
                    onClick={handleLoadDemoSermon}
                    className="px-4 py-2.5 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#F6E2A0] text-xs font-black uppercase tracking-wider flex items-center gap-2 hover:bg-[#D4AF37]/25 transition-colors"
                  >
                    <Sparkles size={14} /> Try Demo Sermon
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Graphic Cue Filmstrip / Queue */}
          <div className="h-56 shrink-0 border-t border-white/10 bg-[#0b0914] flex flex-col">
            <div className="px-4 py-2 border-b border-white/8 flex items-center justify-between gap-2 shrink-0 flex-wrap">
              <div className="flex items-center gap-1.5">
                {([
                  ['all', `All (${graphics.length})`],
                  ['full-page', `Full Page (${graphics.filter((g) => g.kind === 'full-page').length})`],
                  ['lower-third', `Lower Third (${graphics.filter((g) => g.kind === 'lower-third').length})`],
                  ['scripture', `Scripture (${graphics.filter((g) => g.ruleKind === 'scripture').length})`],
                ] as const).map(([f, lbl]) => (
                  <button
                    key={f}
                    onClick={() => setQueueFilter(f)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider ${
                      queueFilter === f ? 'bg-[#D4AF37] text-black' : 'bg-white/5 text-white/55 hover:text-white'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-[10px]">
                <button
                  onClick={generateScenicForAllScriptureFullPages}
                  disabled={!graphics.some((g) => g.kind === 'full-page')}
                  className="px-2.5 py-1 rounded-lg bg-[#6B0099]/30 hover:bg-[#6B0099]/50 border border-[#D0BCFF]/30 text-[#D0BCFF] font-black uppercase tracking-wider disabled:opacity-40 flex items-center gap-1"
                >
                  <ImageIcon size={11} /> Scenic Art All Full Pages
                </button>
                <button
                  onClick={() => setGraphics((prev) => prev.map((g) => ({ ...g, selected: selectedCount < prev.length })))}
                  className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-white/70 font-bold"
                >
                  {selectedCount === graphics.length && graphics.length > 0 ? 'Unselect All' : 'Select All'}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-x-auto overflow-y-hidden p-3 flex items-stretch gap-2.5 custom-scrollbar">
              {filteredQueue.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-white/35 font-bold">
                  Generated Lower Third &amp; Full-Page cues will appear here.
                </div>
              ) : (
                filteredQueue.map((item) => {
                  const isSel = selectedItem?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedId(item.id)}
                      className={`w-56 shrink-0 rounded-xl border p-2.5 cursor-pointer flex flex-col justify-between transition-all ${
                        isSel
                          ? 'border-[#D4AF37] bg-[#D4AF37]/10 ring-1 ring-[#D4AF37]/40'
                          : 'border-white/10 bg-white/[0.025] hover:border-white/25'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              updateItem(item.id, { selected: !item.selected });
                            }}
                            className="text-white/70 hover:text-[#D4AF37]"
                            title="Include in batch export"
                          >
                            {item.selected ? <CheckSquare size={13} className="text-[#D4AF37]" /> : <SquareIcon size={13} />}
                          </button>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase ${
                              item.kind === 'lower-third'
                                ? 'bg-[#00DAF3]/20 text-[#00DAF3]'
                                : 'bg-[#D4AF37]/20 text-[#D4AF37]'
                            }`}
                          >
                            {item.kind === 'lower-third' ? (item.addressOnly ? 'LT · Address' : 'Lower 3rd') : 'Full Page'}
                          </span>
                          <span className="font-mono text-[9.5px] text-white/45 ml-auto">
                            {formatTimecode(item.startSec)}
                          </span>
                        </div>
                        <p className="text-xs font-black truncate text-white">
                          {item.reference || item.headline}
                        </p>
                        <p className="text-[10px] text-white/55 line-clamp-2 leading-snug">
                          {item.kind === 'lower-third' && item.addressOnly
                            ? `Address-only alpha PNG${item.showTranslationInLowerThird ? ` · ${item.translation}` : ''}`
                            : item.body || item.subtitle}
                        </p>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/8 text-[9px] font-bold text-white/45">
                        <span className="truncate max-w-[130px]">
                          {item.imageMode !== 'template' && item.imageUrl ? 'Art + Stage' : item.layoutId}
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setGraphics((prev) => prev.filter((g) => g.id !== item.id));
                          }}
                          className="text-white/30 hover:text-red-400"
                          title="Delete cue"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </main>

        {/* ══ RIGHT COLUMN: Content, Stage Templates, Content Imagery & Alpha ══ */}
        <aside className="border-l border-white/10 bg-[#0c0a15] flex flex-col min-h-0 overflow-hidden">
          <div className="grid grid-cols-3 border-b border-white/10 bg-black/30 p-1 gap-1 shrink-0">
            {([
              ['template', 'Stage Style', Grid],
              ['imagery', 'Art & Alpha', ImageIcon],
              ['content', 'Text & Cue', Settings2],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                onClick={() => setRightTab(id)}
                className={`py-2 px-2 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all ${
                  rightTab === id
                    ? 'bg-white/12 text-white border border-white/15'
                    : 'text-white/45 hover:text-white/80'
                }`}
              >
                <Icon size={12} />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          {!selectedItem ? (
            <div className="flex-1 flex items-center justify-center p-6 text-center text-xs text-white/35">
              Select a graphic cue to inspect its Stage template, scripture imagery, and alpha PNG settings.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-4 custom-scrollbar">
              {/* TAB: STAGE TEMPLATES */}
              {rightTab === 'template' && (
                <>
                  {/* Batch Apply Button */}
                  <button
                    onClick={applyStyleToAllOfKind}
                    className="w-full py-2 px-3 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-[10px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 text-[#D4AF37]"
                  >
                    <Copy size={12} />
                    <span>
                      Apply This Style to All {selectedItem.kind === 'lower-third' ? 'Lower Thirds' : 'Full Pages'}
                    </span>
                  </button>

                  {/* Accent Swatches & Scale */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-black uppercase tracking-widest text-white/45">Accent Color</span>
                      <span className="font-mono text-[10px] text-white/55">{selectedItem.accent}</span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {ACCENT_SWATCHES.map((col) => (
                        <button
                          key={col}
                          onClick={() => updateItem(selectedItem.id, { accent: col })}
                          className={`w-6 h-6 rounded-full border-2 transition-transform ${
                            selectedItem.accent === col ? 'border-white scale-110' : 'border-white/15'
                          }`}
                          style={{ background: col }}
                        />
                      ))}
                    </div>
                    <label className="flex items-center justify-between text-[10.5px] text-white/70 pt-1">
                      <span>Reference / Title Scale</span>
                      <span className="font-mono text-[10px]">{selectedItem.refScale.toFixed(2)}×</span>
                    </label>
                    <input
                      type="range"
                      min={0.8}
                      max={2.0}
                      step={0.05}
                      value={selectedItem.refScale}
                      onChange={(e) => updateItem(selectedItem.id, { refScale: Number(e.target.value) })}
                      className="w-full accent-[#D4AF37]"
                    />
                  </div>

                  {/* LOWER THIRD TEMPLATE PICKER */}
                  {selectedItem.kind === 'lower-third' ? (
                    <div className="space-y-3 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-widest text-white/50">
                          Stage Broadcast Lower Thirds
                        </span>
                        <label className="flex items-center gap-1.5 text-[10px] text-[#D4AF37] font-bold">
                          <input
                            type="checkbox"
                            checked={selectedItem.addressOnly}
                            onChange={(e) =>
                              updateItem(selectedItem.id, {
                                addressOnly: e.target.checked,
                                renderer: e.target.checked ? 'stage-address-lt' : 'stage-scripture',
                                layoutId: e.target.checked ? 'stage-gold-bar' : 'lower-third',
                              })
                            }
                            className="accent-[#D4AF37]"
                          />
                          Address Only
                        </label>
                      </div>

                      {selectedItem.addressOnly ? (
                        <div className="space-y-1.5">
                          {STAGE_LOWER_THIRD_STYLES.map((st) => {
                            const active = selectedItem.renderer === 'stage-address-lt' && selectedItem.layoutId === st.id;
                            return (
                              <button
                                key={st.id}
                                onClick={() => updateItem(selectedItem.id, { renderer: 'stage-address-lt', layoutId: st.id, transparentBackground: true })}
                                className={`w-full text-left p-2.5 rounded-xl border transition-all ${
                                  active
                                    ? 'border-[#D4AF37] bg-[#D4AF37]/12'
                                    : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold">{st.name}</span>
                                  {active && <Check size={12} className="text-[#D4AF37]" />}
                                </div>
                                <p className="text-[10px] text-white/45 mt-0.5">{st.blurb}</p>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-1.5">
                          {SCRIPTURE_LAYOUTS.filter((l) => ['lower-third', 'glass-lower', 'caption'].includes(l.id)).map((l) => (
                            <button
                              key={l.id}
                              onClick={() => updateItem(selectedItem.id, { renderer: 'stage-scripture', layoutId: l.id, transparentBackground: true })}
                              className={`w-full text-left p-2.5 rounded-xl border ${
                                selectedItem.renderer === 'stage-scripture' && selectedItem.layoutId === l.id
                                  ? 'border-[#D4AF37] bg-[#D4AF37]/12'
                                  : 'border-white/10 bg-white/[0.02]'
                              }`}
                            >
                              <div className="text-xs font-bold">{l.name} (Full Verse)</div>
                              <div className="text-[10px] text-white/45">{l.blurb}</div>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Position */}
                      <div className="space-y-1.5 pt-2 border-t border-white/10">
                        <span className="text-[9.5px] font-black uppercase tracking-widest text-white/45">Screen Anchor</span>
                        <div className="grid grid-cols-3 gap-1">
                          {POSITIONS.map((p) => (
                            <button
                              key={p.id}
                              onClick={() => updateItem(selectedItem.id, { position: p.id })}
                              className={`py-1.5 px-1 rounded-lg text-[9.5px] font-bold border ${
                                selectedItem.position === p.id
                                  ? 'bg-[#D4AF37] text-black border-[#D4AF37]'
                                  : 'bg-white/5 text-white/60 border-white/10 hover:text-white'
                              }`}
                            >
                              {p.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Fabula CG Lower Thirds */}
                      <div className="space-y-1.5 pt-2 border-t border-white/10">
                        <span className="text-[9.5px] font-black uppercase tracking-widest text-white/45">
                          Fabula Broadcast CG Kits (Alpha)
                        </span>
                        <div className="grid grid-cols-1 gap-1">
                          {FABULA_CG_LT_PRESETS.map((cg) => {
                            const active = selectedItem.renderer === 'fabula-cg' && selectedItem.cgGraphicId === cg.id;
                            return (
                              <button
                                key={cg.id}
                                onClick={() => updateItem(selectedItem.id, { renderer: 'fabula-cg', cgGraphicId: cg.id, transparentBackground: true })}
                                className={`px-2.5 py-2 rounded-lg text-left text-[11px] font-bold border flex items-center justify-between ${
                                  active ? 'border-[#D0BCFF] bg-[#6B0099]/30 text-white' : 'border-white/10 bg-white/[0.02] text-white/70 hover:text-white'
                                }`}
                              >
                                <span>{cg.label}</span>
                                {active && <Check size={12} className="text-[#D0BCFF]" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* FULL PAGE STAGE TEMPLATES */
                    <div className="space-y-3 pt-2 border-t border-white/10">
                      <div className="grid grid-cols-2 gap-1 bg-black/40 p-1 rounded-lg border border-white/10">
                        <button
                          onClick={() => updateItem(selectedItem.id, { renderer: 'stage-scripture', layoutId: 'sanctuary' })}
                          className={`py-1.5 rounded text-[10px] font-black uppercase ${
                            selectedItem.renderer === 'stage-scripture' ? 'bg-[#D4AF37] text-black' : 'text-white/55'
                          }`}
                        >
                          Stage Scripture
                        </button>
                        <button
                          onClick={() => updateItem(selectedItem.id, { renderer: 'stage-slide', layoutId: 'big-quote' })}
                          className={`py-1.5 rounded text-[10px] font-black uppercase ${
                            selectedItem.renderer === 'stage-slide' ? 'bg-[#D4AF37] text-black' : 'text-white/55'
                          }`}
                        >
                          Stage Slides
                        </button>
                      </div>

                      {selectedItem.renderer === 'stage-scripture' ? (
                        <>
                          {/* Saved Stage Looks */}
                          {savedLooks.length > 0 && (
                            <div className="space-y-1">
                              <span className="text-[9.5px] font-black uppercase tracking-widest text-[#D0BCFF]">
                                My Saved Stage Looks
                              </span>
                              <div className="grid grid-cols-2 gap-1.5">
                                {savedLooks.slice(0, 6).map((sl) => (
                                  <button
                                    key={sl.id}
                                    onClick={() =>
                                      updateItem(selectedItem.id, {
                                        renderer: 'stage-scripture',
                                        layoutId: sl.look?.layoutId || 'sanctuary',
                                        accent: sl.look?.accent || selectedItem.accent,
                                        refScale: sl.look?.refScale || selectedItem.refScale,
                                      })
                                    }
                                    className="p-2 rounded-lg border border-[#D0BCFF]/30 bg-[#6B0099]/20 text-left text-[10.5px] font-bold truncate"
                                  >
                                    {sl.name}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Family Filter */}
                          <div className="flex flex-wrap gap-1">
                            {(['ALL', ...FAMILIES] as const).map((fam) => (
                              <button
                                key={fam}
                                onClick={() => setLayoutFamily(fam)}
                                className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                                  layoutFamily === fam ? 'bg-white text-black' : 'bg-white/5 text-white/50 hover:text-white'
                                }`}
                              >
                                {fam}
                              </button>
                            ))}
                          </div>

                          <div className="grid grid-cols-1 gap-1.5 max-h-[340px] overflow-y-auto pr-1 custom-scrollbar">
                            {SCRIPTURE_LAYOUTS.filter((l) => layoutFamily === 'ALL' || l.family === layoutFamily).map((l) => {
                              const active = selectedItem.layoutId === l.id;
                              return (
                                <button
                                  key={l.id}
                                  onClick={() =>
                                    updateItem(selectedItem.id, {
                                      renderer: 'stage-scripture',
                                      layoutId: l.id,
                                      transparentBackground: l.background === 'transparent' && selectedItem.imageMode === 'template',
                                    })
                                  }
                                  className={`w-full text-left p-2.5 rounded-xl border transition-all ${
                                    active ? 'border-[#D4AF37] bg-[#D4AF37]/12' : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold truncate">{l.name}</span>
                                    <span className="text-[8.5px] uppercase font-black px-1.5 py-0.5 rounded bg-white/10 text-white/60 shrink-0">
                                      {l.background === 'transparent' ? 'Alpha' : l.family}
                                    </span>
                                  </div>
                                  <p className="text-[10px] text-white/45 line-clamp-2 mt-0.5">{l.blurb}</p>
                                </button>
                              );
                            })}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="space-y-1.5">
                            <span className="text-[9.5px] font-black uppercase tracking-widest text-white/45">
                              Stage Slide Theme
                            </span>
                            <select
                              value={selectedItem.themeId}
                              onChange={(e) => updateItem(selectedItem.id, { themeId: e.target.value })}
                              className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-2 text-xs font-bold outline-none"
                            >
                              {SLIDE_THEMES.map((th) => (
                                <option key={th.id} value={th.id} className="bg-[#120e20]">
                                  {th.name} — {th.director}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 max-h-[320px] overflow-y-auto pr-1 custom-scrollbar">
                            {SLIDE_TEMPLATES.filter((t) => !t.media || t.id.startsWith('cine-')).map((t) => {
                              const active = selectedItem.layoutId === t.id;
                              return (
                                <button
                                  key={t.id}
                                  onClick={() => updateItem(selectedItem.id, { renderer: 'stage-slide', layoutId: t.id })}
                                  className={`w-full text-left p-2.5 rounded-xl border ${
                                    active ? 'border-[#D4AF37] bg-[#D4AF37]/12' : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                                  }`}
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold">{t.name}</span>
                                    <span className="text-[8.5px] uppercase text-white/45">{t.category}</span>
                                  </div>
                                  <p className="text-[10px] text-white/45 mt-0.5">{t.blurb}</p>
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* TAB: SCRIPTURE IMAGERY & ALPHA CHANNEL */}
              {rightTab === 'imagery' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-widest text-white/50">
                      Background Source
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => updateItem(selectedItem.id, { imageMode: 'template', imageUrl: undefined })}
                        className={`py-2 px-2 rounded-xl border text-[10.5px] font-black uppercase ${
                          selectedItem.imageMode === 'template'
                            ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#D4AF37]'
                            : 'border-white/10 bg-white/5 text-white/60'
                        }`}
                      >
                        Stage Template Only
                      </button>
                      <button
                        onClick={() => void generateImageForItem(selectedItem, 'generated-scenic')}
                        className={`py-2 px-2 rounded-xl border text-[10.5px] font-black uppercase ${
                          selectedItem.imageMode !== 'template'
                            ? 'border-[#00DAF3] bg-[#00DAF3]/15 text-[#00DAF3]'
                            : 'border-white/10 bg-white/5 text-white/60'
                        }`}
                      >
                        Scripture Imagery
                      </button>
                    </div>
                  </div>

                  {/* Content-Matched Prompt & Mood */}
                  <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-black uppercase tracking-widest text-[#D4AF37]">
                        Scripture Content Imagery Prompt
                      </span>
                      <button
                        onClick={() =>
                          updateItem(selectedItem.id, {
                            imagePrompt: compileScriptureImagePrompt(
                              selectedItem.reference || selectedItem.headline,
                              selectedItem.body,
                              selectedItem.imageStyle,
                              selectedItem.imageMood,
                            ),
                          })
                        }
                        className="text-[9.5px] text-[#00DAF3] hover:underline font-bold"
                      >
                        Recompile
                      </button>
                    </div>
                    <textarea
                      value={selectedItem.imagePrompt}
                      onChange={(e) => updateItem(selectedItem.id, { imagePrompt: e.target.value })}
                      rows={4}
                      className="w-full bg-black/50 border border-white/15 rounded-lg p-2 text-[11px] text-white/85 outline-none focus:border-[#D4AF37] resize-none"
                    />

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[9px] font-black uppercase text-white/40 block mb-1">Visual Mood</label>
                        <select
                          value={selectedItem.imageMood}
                          onChange={(e) => {
                            const mood = e.target.value as ImageryMood;
                            const prompt = compileScriptureImagePrompt(selectedItem.reference || selectedItem.headline, selectedItem.body, selectedItem.imageStyle, mood);
                            updateItem(selectedItem.id, { imageMood: mood, imagePrompt: prompt });
                          }}
                          className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 text-[10.5px]"
                        >
                          {IMAGERY_MOODS.map((m) => (
                            <option key={m.id} value={m.id} className="bg-[#120e20]">{m.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[9px] font-black uppercase text-white/40 block mb-1">Art Direction</label>
                        <select
                          value={selectedItem.imageStyle}
                          onChange={(e) => {
                            const st = e.target.value as ImageryStylePreset;
                            const prompt = compileScriptureImagePrompt(selectedItem.reference || selectedItem.headline, selectedItem.body, st, selectedItem.imageMood);
                            updateItem(selectedItem.id, { imageStyle: st, imagePrompt: prompt });
                          }}
                          className="w-full bg-black/50 border border-white/15 rounded-lg px-2 py-1.5 text-[10.5px]"
                        >
                          {IMAGERY_STYLE_PRESETS.map((s) => (
                            <option key={s.id} value={s.id} className="bg-[#120e20]">{s.label}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Instant Local Scenic Art */}
                    <button
                      onClick={() => void generateImageForItem(selectedItem, 'generated-scenic')}
                      className="w-full py-2 rounded-xl bg-gradient-to-r from-[#00DAF3] to-[#2BE0A8] text-black text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5"
                    >
                      <Sparkles size={13} />
                      <span>Generate Instant Scenic Art (Free)</span>
                    </button>

                    {/* Plajah Cloud AI Image Gen */}
                    <div className="pt-2 border-t border-white/10 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[9.5px] font-black uppercase tracking-widest text-white/45">
                          Plajah Cloud AI Art
                        </span>
                        <select
                          value={cloudEngine}
                          onChange={(e) => setCloudEngine(e.target.value as any)}
                          className="bg-black/50 border border-white/15 rounded px-2 py-0.5 text-[10px]"
                        >
                          <option value="spark-image" className="bg-[#120e20]">Spark Image (4 cr)</option>
                          <option value="pro-image" className="bg-[#120e20]">Pro Image (10 cr)</option>
                          <option value="ultra-image" className="bg-[#120e20]">Ultra Image (15 cr)</option>
                        </select>
                      </div>
                      <button
                        onClick={() => void generateImageForItem(selectedItem, 'generated-cloud')}
                        disabled={selectedItem.imageStatus === 'generating'}
                        className="w-full py-2 rounded-xl bg-[#6B0099]/40 hover:bg-[#6B0099]/60 border border-[#D0BCFF]/40 text-[#D0BCFF] text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <Wand2 size={13} />
                        <span>
                          {selectedItem.imageStatus === 'generating' ? 'Generating via Cloud AI...' : 'Generate with Cloud AI'}
                        </span>
                      </button>
                      {selectedItem.imageError && (
                        <p className="text-[10px] text-amber-300">{selectedItem.imageError}</p>
                      )}
                    </div>

                    {/* Upload Custom Image */}
                    <button
                      onClick={() => customImageInputRef.current?.click()}
                      className="w-full py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[10.5px] font-bold text-white/75"
                    >
                      Upload Custom Background Image...
                    </button>
                    <input
                      ref={customImageInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') {
                            updateItem(selectedItem.id, {
                              imageMode: 'custom',
                              imageUrl: reader.result,
                              imageStatus: 'ready',
                              transparentBackground: selectedItem.kind === 'lower-third',
                              layoutId: selectedItem.kind === 'full-page' && selectedItem.renderer === 'stage-scripture' ? 'story-verse' : selectedItem.layoutId,
                            });
                          }
                        };
                        reader.readAsDataURL(f);
                      }}
                    />

                    {/* Readability Scrim Slider */}
                    {selectedItem.imageMode !== 'template' && (
                      <div className="pt-1">
                        <label className="flex items-center justify-between text-[10px] text-white/65">
                          <span>Reading Vignette / Scrim</span>
                          <span className="font-mono">{Math.round(selectedItem.imageScrimOpacity * 100)}%</span>
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={0.85}
                          step={0.05}
                          value={selectedItem.imageScrimOpacity}
                          onChange={(e) => updateItem(selectedItem.id, { imageScrimOpacity: Number(e.target.value) })}
                          className="w-full accent-[#D4AF37]"
                        />
                      </div>
                    )}
                  </div>

                  {/* PNG Alpha Channel Export Controls */}
                  <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/[0.05] p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-widest text-emerald-300">
                        PNG Alpha Channel Settings
                      </span>
                      <span className="text-[9px] font-mono text-emerald-200/75">32-bit RGBA</span>
                    </div>
                    <label className="flex items-center justify-between text-xs text-white/85 cursor-pointer">
                      <span>Transparent Background (Alpha Key)</span>
                      <input
                        type="checkbox"
                        checked={selectedItem.transparentBackground}
                        onChange={(e) => updateItem(selectedItem.id, { transparentBackground: e.target.checked })}
                        className="accent-emerald-400"
                      />
                    </label>
                    <label className="flex items-center justify-between text-xs text-white/85 cursor-pointer">
                      <span>Trim PNG to Graphic Bounds</span>
                      <input
                        type="checkbox"
                        checked={selectedItem.trimToBounds}
                        onChange={(e) => updateItem(selectedItem.id, { trimToBounds: e.target.checked })}
                        className="accent-emerald-400"
                      />
                    </label>
                    <p className="text-[10px] text-white/50 leading-relaxed">
                      Leave Trim OFF to export full-frame positioned PNGs ({dim.w}×{dim.h}) that drop onto V2/V3 in Fabula, Premiere, or Resolve in exact broadcast safe position.
                    </p>
                  </div>
                </div>
              )}

              {/* TAB: TEXT & CUE CONTENT */}
              {rightTab === 'content' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[9px] font-black uppercase text-white/40 block mb-1">In Time (sec)</label>
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        value={selectedItem.startSec}
                        onChange={(e) => updateItem(selectedItem.id, { startSec: Math.max(0, Number(e.target.value) || 0) })}
                        className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] font-black uppercase text-white/40 block mb-1">Out Time (sec)</label>
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        value={selectedItem.endSec}
                        onChange={(e) => updateItem(selectedItem.id, { endSec: Math.max(selectedItem.startSec + 1, Number(e.target.value) || 5) })}
                        className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[9px] font-black uppercase text-white/40 block mb-1">
                      Scripture Address / Headline
                    </label>
                    <input
                      value={selectedItem.reference || selectedItem.headline}
                      onChange={(e) => updateItem(selectedItem.id, { reference: e.target.value, headline: e.target.value })}
                      className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>

                  {selectedItem.kind === 'lower-third' && selectedItem.ruleKind === 'scripture' && (
                    <div className="rounded-xl border border-[#D4AF37]/30 bg-[#D4AF37]/[0.06] p-2.5 space-y-2 text-xs">
                      <label className="flex items-center justify-between cursor-pointer">
                        <span>Show ONLY Scripture Address</span>
                        <input
                          type="checkbox"
                          checked={selectedItem.addressOnly}
                          onChange={(e) =>
                            updateItem(selectedItem.id, {
                              addressOnly: e.target.checked,
                              renderer: e.target.checked ? 'stage-address-lt' : 'stage-scripture',
                              layoutId: e.target.checked ? 'stage-gold-bar' : 'lower-third',
                            })
                          }
                          className="accent-[#D4AF37]"
                        />
                      </label>
                      <label className="flex items-center justify-between cursor-pointer">
                        <span>Show Translation Badge ({selectedItem.translation || 'KJV'})</span>
                        <input
                          type="checkbox"
                          checked={selectedItem.showTranslationInLowerThird}
                          onChange={(e) => updateItem(selectedItem.id, { showTranslationInLowerThird: e.target.checked })}
                          className="accent-[#D4AF37]"
                        />
                      </label>
                    </div>
                  )}

                  <div>
                    <label className="text-[9px] font-black uppercase text-white/40 block mb-1">
                      Verse Text / Body Copy
                    </label>
                    <textarea
                      value={selectedItem.body}
                      onChange={(e) => updateItem(selectedItem.id, { body: e.target.value })}
                      rows={5}
                      className="w-full bg-black/50 border border-white/15 rounded-lg p-2.5 text-xs leading-relaxed resize-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[9px] font-black uppercase text-white/40 block mb-1">Translation / Tag</label>
                      <input
                        value={selectedItem.translation}
                        onChange={(e) => updateItem(selectedItem.id, { translation: e.target.value })}
                        className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[9px] font-black uppercase text-white/40 block mb-1">Kicker</label>
                      <input
                        value={selectedItem.kicker}
                        onChange={(e) => updateItem(selectedItem.id, { kicker: e.target.value })}
                        className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[9px] font-black uppercase text-white/40 block mb-1">Subtitle / Attribution</label>
                    <input
                      value={selectedItem.subtitle}
                      onChange={(e) => updateItem(selectedItem.id, { subtitle: e.target.value })}
                      className="w-full bg-black/50 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

export default TranscriptGraphicsStudio;
