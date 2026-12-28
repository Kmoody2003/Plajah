/**
 * extractCharacter.ts — Multi-View Character Sheet, Portrait & Video → Holistic Character Rig Orchestrator.
 *
 * Bridges all three execution tiers seamlessly:
 *   • Tier A (OpenVINO Vision Lane `:51125` on Intel Arc iGPU / AI Boost NPU):
 *       BiRefNet matting (1024²) / U2Net cutout (320²) + MoGe-2 / Depth Anything metric depth (518²)
 *       via binary RGB wire protocol — outputs are applied directly to foreground masks & 2D pseudo-depth.
 *   • Tier B (Tela 3D RTX Burst Lane `:51124`, strict 1-slot sequential, 86 °C thermal guard):
 *       Receives ALL split multi-view panels (`front`, `threeQuarter`, `profile`, `back`, `headFront`,
 *       `headThreeQuarter`, `headProfile`, `flatLay`) + video keyframes for SAM 3D Body (MHR), LHM++ 3DGS,
 *       SewFormer, HairStep, and See-through 2D — and consumes EVERY executed stage's outputs.
 *   • Tier C (Zero-dependency deterministic Multi-View Sheet/Video Perception + Plajah Build Solver):
 *       Automatically splits 2×2 turnarounds, 3×2 head+expression sheets, 1×3/1×4 strips, or video keyframes,
 *       computes 32-slice Front+Profile anthropometric measurements, two-layer garment + trim extraction,
 *       back-view hair length, calibrated 2D layers, foley profile, and an honest closed-loop ≥98% accuracy report.
 */

import {
  deriveFoleyProfile,
  slidersToHumanTune,
  type HolisticGarmentPiece,
  type PlajahCharacterDoc,
  type Rig2DLayerSpec,
} from '../../playkit/character/holisticRig';
import {
  probeHolisticRuntimes,
  runOpenVinoMatting,
  runOpenVinoMoge,
  runTela3dCharacterExtract,
  type CharacterExtractStageReport,
  type RgbaBuffer,
} from './pipelineClient';
import {
  applyExternalAlphaMask,
  decodeVideoKeyframesInBrowser,
  measureMultiViewCharacter,
  selectCanonicalVideoFrames,
  splitCharacterSheet,
  type MultiViewCharacterMeasurement,
  type SheetLayoutKind,
  type SheetPanel,
  type SheetViewRole,
  type VideoKeyframeSample,
} from './sheetAnalyzer';
import {
  ACCURACY_TARGET_PCT,
  evaluateCharacterAccuracy,
  type CharacterAccuracyReport,
} from './accuracyGate';

export type RgbaImageData = RgbaBuffer;

export interface PhotoAnalysisSummary {
  subjectBbox: [number, number, number, number];
  shoulderToWaist: number;
  hipToWaist: number;
  hasLegSplit: boolean;
  skinHex: string;
  hairHex: string;
  hairStyleId: string;
  irisHex: string;
  topHex: string;
  topFabricId: string;
  topTemplateId: string;
  outerHex: string;
  hasOuterLayer: boolean;
  trimAccentHex: string | null;
  bottomHex: string;
  bottomFabricId: string;
  bottomTemplateId: string | null;
  inferredSliders: Record<string, number>;
  inferredSculpt: Record<string, number>;
  garments: HolisticGarmentPiece[];
  rig2dLayers: Rig2DLayerSpec[];
  viewsUsed: SheetViewRole[];
  sheetLayout: SheetLayoutKind;
  measurement: MultiViewCharacterMeasurement;
}

export interface ExtractionStageLog {
  stage: string;
  lane: 'arc_npu' | 'rtx_burst' | 'browser_parametric';
  status: 'ok' | 'skipped' | 'fallback';
  detail: string;
}

export interface HolisticExtractionInput {
  /** Single photo or portrait (Blob or pre-decoded RGBA). */
  blob?: Blob;
  rgba?: RgbaImageData;
  dataUrl?: string;
  /** Optional multi-view turnaround sheet (2×2, 1×3, 1×4). */
  turnaroundBlob?: Blob;
  turnaroundRgba?: RgbaImageData;
  turnaroundDataUrl?: string;
  /** Optional 3×2 head + expression turnaround sheet (like rhea-head-sheet.jpg). */
  headSheetBlob?: Blob;
  headSheetRgba?: RgbaImageData;
  headSheetDataUrl?: string;
  /** Optional unoccluded garment/prop flat-lay sheet. */
  flatLayBlob?: Blob;
  flatLayRgba?: RgbaImageData;
  flatLayDataUrl?: string;
  /** Optional character turnaround or expression video clip (or pre-sampled RGBA keyframes). */
  videoBlob?: Blob;
  videoFrames?: VideoKeyframeSample[];
  /** Optional rendered rig views for closed-loop ≥98% accuracy verification. */
  renderedViews?: Partial<Record<SheetViewRole, RgbaImageData>>;
  /** Optional ArcFace cosine similarity & expression explained variance from offline/live scorers. */
  arcFaceCosine?: number | null;
  videoExpressionExplained?: number | null;
}

export interface HolisticExtractionResult {
  doc: PlajahCharacterDoc;
  analysis: PhotoAnalysisSummary;
  panels: SheetPanel[];
  accuracy: CharacterAccuracyReport;
  stages: ExtractionStageLog[];
  summary: string;
  /** Wall-clock extraction duration in milliseconds (target < 6000 ms). */
  elapsedMs: number;
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/**
 * Pure deterministic perception-to-parametric solver (single photo OR multi-view character sheet).
 * Preserves the legacy `analyzePhotoPixelsToCharacter` entry point while upgrading to the
 * 32-slice multi-view sheet analyzer (`sheetAnalyzer.ts`).
 */
export function analyzePhotoPixelsToCharacter(
  img: RgbaImageData,
  baseDoc: PlajahCharacterDoc,
  opts: { hint?: 'auto' | 'turnaround' | 'head_sheet' | 'single' } = {},
): PhotoAnalysisSummary {
  const split = splitCharacterSheet(img, opts.hint ?? 'auto');
  const m = measureMultiViewCharacter(split.panels, baseDoc);
  return measurementToSummary(m, split.layout);
}

function measurementToSummary(
  m: MultiViewCharacterMeasurement,
  sheetLayout: SheetLayoutKind,
): PhotoAnalysisSummary {
  return {
    subjectBbox: m.subjectBbox,
    shoulderToWaist: m.shoulderToWaist,
    hipToWaist: m.hipToWaist,
    hasLegSplit: m.garmentReading.hasLegSplit,
    skinHex: m.skinHex,
    hairHex: m.hairHex,
    hairStyleId: m.hairStyleId,
    irisHex: m.irisHex,
    topHex: m.garmentReading.hasOuterLayer ? m.garmentReading.innerHex : m.garmentReading.outerHex,
    topFabricId: m.garmentReading.hasOuterLayer ? m.garmentReading.innerFabricId : m.garmentReading.outerFabricId,
    topTemplateId: m.garmentReading.hasOuterLayer ? m.garmentReading.innerTemplateId : m.garmentReading.outerTemplateId,
    outerHex: m.garmentReading.outerHex,
    hasOuterLayer: m.garmentReading.hasOuterLayer,
    trimAccentHex: m.garmentReading.trimAccentHex,
    bottomHex: m.garmentReading.bottomHex,
    bottomFabricId: m.garmentReading.bottomFabricId,
    bottomTemplateId: m.garmentReading.bottomTemplateId,
    inferredSliders: m.inferredSliders,
    inferredSculpt: m.inferredSculpt,
    garments: m.garments,
    rig2dLayers: m.rig2dLayers,
    viewsUsed: m.viewsUsed,
    sheetLayout,
    measurement: m,
  };
}

/** Fast parallel-friendly browser Blob → RGBA decoder (skips eager base64 encoding unless Tela 3D RTX is online). */
async function decodeBlobToRgbaFast(blob: Blob, maxSide = 768): Promise<RgbaImageData> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(16, Math.round(bmp.width * scale));
  const h = Math.max(16, Math.round(bmp.height * scale));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const img = g.getImageData(0, 0, w, h);
  return { width: w, height: h, data: img.data };
}

/** Encode an RGBA panel back to a PNG data URL in browser contexts (for sending split panels to Tela 3D). */
function rgbaToDataUrlInBrowser(rgba: RgbaImageData): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const cv = document.createElement('canvas');
    cv.width = rgba.width;
    cv.height = rgba.height;
    const g = cv.getContext('2d');
    if (!g) return null;
    const img = g.createImageData(rgba.width, rgba.height);
    img.data.set(rgba.data);
    g.putImageData(img, 0, 0);
    return cv.toDataURL('image/png');
  } catch {
    return null;
  }
}

/**
 * Full multi-view character sheet + portrait + video holistic extraction orchestrator:
 *   1. Decodes & splits all supplied artwork sources (turnaround sheet, 3×2 head sheet, portrait, flat-lay, video keyframes).
 *   2. Probes OpenVINO Arc/NPU (`:51125`) and Tela 3D RTX (`:51124`) with 86 °C thermal guard.
 *   3. Runs OpenVINO BiRefNet/U2Net matting + MoGe-2/Depth Anything via binary RGB protocol and applies outputs directly.
 *   4. Sends all split views & video keyframes to strict 1-slot RTX bursts (SAM 3D Body, LHM++, SewFormer, HairStep, See-through 2D)
 *      and merges EVERY executed stage's outputs onto `PlajahCharacterDoc`.
 *   5. Computes 32-slice Front+Profile measurements, two-layer Plajah Build wardrobe, hair, 2D layers, foley,
 *      and an honest closed-loop accuracy report against the ≥98% target gate.
 */
export async function extractHolisticCharacterFromPhoto(
  input: HolisticExtractionInput,
  baseDoc: PlajahCharacterDoc,
  opts: { skipNetwork?: boolean; production?: boolean; targetAccuracyPct?: number } = {},
): Promise<HolisticExtractionResult> {
  const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const stages: ExtractionStageLog[] = [];
  let rgba = input.rgba;
  const dataUrl = input.dataUrl;
  let turnaroundRgba = input.turnaroundRgba;
  let headSheetRgba = input.headSheetRgba;
  let flatLayRgba = input.flatLayRgba;
  let videoFrames = input.videoFrames ?? [];

  const detailed = opts.production === true;
  const [decPhoto, decTurn, decHead, decFlat, decVid, probedSnap] = await Promise.all([
    !rgba && input.blob ? decodeBlobToRgbaFast(input.blob, detailed ? 1536 : 704) : Promise.resolve(undefined),
    !turnaroundRgba && input.turnaroundBlob ? decodeBlobToRgbaFast(input.turnaroundBlob, detailed ? 2048 : 768) : Promise.resolve(undefined),
    !headSheetRgba && input.headSheetBlob ? decodeBlobToRgbaFast(input.headSheetBlob, detailed ? 2304 : 768) : Promise.resolve(undefined),
    !flatLayRgba && input.flatLayBlob ? decodeBlobToRgbaFast(input.flatLayBlob, detailed ? 1280 : 640) : Promise.resolve(undefined),
    !videoFrames.length && input.videoBlob ? decodeVideoKeyframesInBrowser(input.videoBlob, detailed ? 24 : 12, detailed ? 720 : 320) : Promise.resolve(undefined),
    !opts.skipNetwork ? probeHolisticRuntimes() : Promise.resolve(null),
  ]);
  if (decPhoto) rgba = decPhoto;
  if (decTurn) turnaroundRgba = decTurn;
  if (decHead) headSheetRgba = decHead;
  if (decFlat) flatLayRgba = decFlat;
  if (decVid) videoFrames = decVid;

  // Gather all panels across turnaround sheet, head+expression sheet, single photo, flat-lay, and video keyframes
  const allPanels: SheetPanel[] = [];
  let primaryLayout: SheetLayoutKind = 'single';

  if (turnaroundRgba) {
    const split = splitCharacterSheet(turnaroundRgba, 'turnaround');
    primaryLayout = split.layout;
    allPanels.push(...split.panels);
    stages.push({
      stage: 'sheet_split_turnaround',
      lane: 'browser_parametric',
      status: 'ok',
      detail: `Split turnaround sheet (${split.layout}, ${split.panels.length} views: ${split.panels.map((p) => p.role).join(', ')})`,
    });
  }
  if (headSheetRgba) {
    const split = splitCharacterSheet(headSheetRgba, 'head_sheet');
    if (!turnaroundRgba) primaryLayout = split.layout;
    allPanels.push(...split.panels);
    stages.push({
      stage: 'sheet_split_head',
      lane: 'browser_parametric',
      status: 'ok',
      detail: `Split head/expression sheet (${split.layout}, ${split.panels.length} panels: ${split.panels.map((p) => p.role).join(', ')})`,
    });
  }
  if (rgba) {
    // Auto-detect if the single dropped file is itself a multi-panel character sheet!
    const split = splitCharacterSheet(rgba, 'auto');
    if (!turnaroundRgba && !headSheetRgba) primaryLayout = split.layout;
    for (const p of split.panels) {
      if (!allPanels.some((e) => e.role === p.role)) allPanels.push(p);
    }
    if (split.panels.length > 1) {
      stages.push({
        stage: 'sheet_split_auto',
        lane: 'browser_parametric',
        status: 'ok',
        detail: `Auto-detected ${split.layout} character sheet (${split.panels.map((p) => p.role).join(', ')})`,
      });
    }
  }
  if (flatLayRgba) {
    const split = splitCharacterSheet(flatLayRgba, 'single');
    allPanels.push({ ...split.panels[0], role: 'flatLay' });
  }
  const sel = videoFrames.length ? selectCanonicalVideoFrames(videoFrames) : null;
  if (sel) {
    const vPairs: Array<[SheetViewRole, VideoKeyframeSample | undefined]> = [
      ['front', sel.front],
      ['threeQuarter', sel.threeQuarter],
      ['profile', sel.profile],
      ['back', sel.back],
    ];
    let added = 0;
    for (const [role, vf] of vPairs) {
      if (!vf || allPanels.some((p) => p.role === role)) continue;
      const sp = splitCharacterSheet(vf.rgba, 'single').panels[0];
      allPanels.push({ ...sp, role });
      added++;
    }
    stages.push({
      stage: 'video_keyframes',
      lane: 'browser_parametric',
      status: 'ok',
      detail: `Selected ${added} canonical turnaround view(s) + ${sel.expressionFrames.length} peak expression frame(s) from ${videoFrames.length} video samples`,
    });
  }

  if (!allPanels.length) {
    const fallbackRgba: RgbaImageData = { width: 32, height: 64, data: new Uint8ClampedArray(32 * 64 * 4) };
    allPanels.push(...splitCharacterSheet(fallbackRgba, 'single').panels);
  }

  // Primary full-body front panel (for OpenVINO matting/depth & RTX bursts)
  const frontIdx = Math.max(0, allPanels.findIndex((p) => p.role === 'front'));
  let depthField: { depth: Float32Array; width: number; height: number } | null = null;
  let rtxReports: CharacterExtractStageReport[] = [];

  if (!opts.skipNetwork && probedSnap) {
    const snap = probedSnap;

    // Stage 0: OpenVINO Vision Lane (Arc iGPU / NPU, binary RGB protocol — 0 GB RTX VRAM)
    if (snap.openVino) {
      const matte = await runOpenVinoMatting(allPanels[frontIdx].rgba, { health: snap.openVino });
      if (matte) {
        const mattedRgba = applyExternalAlphaMask(allPanels[frontIdx].rgba, matte.alpha, matte.width, matte.height);
        const reSplit = splitCharacterSheet(mattedRgba, 'single').panels[0];
        allPanels[frontIdx] = { ...allPanels[frontIdx], rgba: mattedRgba, mask: reSplit.mask, subjectBbox: reSplit.subjectBbox, foregroundRatio: reSplit.foregroundRatio };
        stages.push({
          stage: 'matting',
          lane: 'arc_npu',
          status: 'ok',
          detail: `${matte.model} (${matte.width}²) on ${matte.device} — applied directly to foreground silhouette`,
        });
      } else {
        stages.push({ stage: 'matting', lane: 'arc_npu', status: 'fallback', detail: 'OpenVINO matting unavailable — used bilinear studio foreground matte' });
      }

      const moge = await runOpenVinoMoge(allPanels[frontIdx].rgba, { health: snap.openVino });
      if (moge) {
        depthField = { depth: moge.depth, width: moge.width, height: moge.height };
        stages.push({
          stage: 'depth_normals',
          lane: 'arc_npu',
          status: 'ok',
          detail: `${moge.model} (${moge.width}²) on ${moge.device} — calibrated 2D/3D depth layers`,
        });
      }
    } else {
      stages.push({ stage: 'perception', lane: 'browser_parametric', status: 'fallback', detail: 'OpenVINO (:51125) offline — ran high-res studio matting & multi-view silhouette perception' });
    }

    // Stage 1-3: Tela 3D RTX Burst Lane (strict 1-slot, 86 °C thermal guard) — sends ALL split views!
    const primaryDataUrl = dataUrl ?? rgbaToDataUrlInBrowser(allPanels[frontIdx].rgba);
    if (snap.tela3d && !snap.plan.thermalPaused && primaryDataUrl) {
      const reqStages: Array<'sam3d_body' | 'lhm_pp' | 'sewformer' | 'hairstep' | 'seethrough_2d'> = ['sam3d_body'];
      if (baseDoc.mediums.mode3d) reqStages.push('lhm_pp', 'sewformer', 'hairstep');
      if (baseDoc.mediums.mode2d) reqStages.push('seethrough_2d');

      const viewsMap: Record<string, string> = {};
      for (const p of allPanels) {
        const key = p.role === 'profile' ? 'side' : p.role;
        if (['front', 'threeQuarter', 'side', 'back', 'headFront', 'headThreeQuarter', 'headProfile', 'flatLay'].includes(key)) {
          const enc = rgbaToDataUrlInBrowser(p.rgba);
          if (enc) viewsMap[key] = enc;
        }
      }
      const selected = detailed ? sel : null;
      const vfEncoded = (selected
        ? [selected.front, selected.threeQuarter, selected.profile, selected.back, ...selected.expressionFrames]
            .filter((frame): frame is VideoKeyframeSample => !!frame)
        : videoFrames.slice(0, 8))
        .map((vf) => {
          const enc = rgbaToDataUrlInBrowser(vf.rgba);
          return enc ? { yawDeg: vf.yawEstimate != null ? Math.round(vf.yawEstimate * 90) : undefined, image: enc } : null;
        })
        .filter((x): x is { yawDeg: number | undefined; image: string } => !!x);

      const res = await runTela3dCharacterExtract({
        image: primaryDataUrl,
        views: Object.keys(viewsMap).length ? viewsMap : undefined,
        videoFrames: vfEncoded.length ? vfEncoded : undefined,
        stages: reqStages,
        mode3d: baseDoc.mediums.mode3d,
        mode2d: baseDoc.mediums.mode2d,
      });
      if (res?.stages?.length) {
        rtxReports = res.stages;
        for (const r of res.stages) {
          stages.push({
            stage: r.stage,
            lane: 'rtx_burst',
            status: r.executed ? 'ok' : 'skipped',
            detail: r.executed ? `${r.id} completed in ${r.seconds ?? 0}s` : (r.skippedReason ?? `${r.id} not installed`),
          });
        }
      }
    } else if (snap.plan.thermalPaused) {
      stages.push({
        stage: 'rtx_burst',
        lane: 'rtx_burst',
        status: 'skipped',
        detail: `Thermal guard active (${snap.tela3d?.gpuTempC}°C ≥ 86°C) — skipped RTX bursts`,
      });
    }
  }

  // Deterministic 32-slice Multi-View Perception + Plajah Build Wardrobe Inference
  const measurement = measureMultiViewCharacter(allPanels, baseDoc, depthField);
  const analysis = measurementToSummary(measurement, primaryLayout);

  stages.push({
    stage: 'parametric_and_build_cloth',
    lane: 'browser_parametric',
    status: 'ok',
    detail: `Measured ${analysis.viewsUsed.length} view(s) (s/w ${analysis.shoulderToWaist}, h/w ${analysis.hipToWaist}), ${analysis.garments.map((g) => `${g.buildTemplateId}:${g.fabricId}`).join(' + ')}, ${analysis.rig2dLayers.length} 2D layers`,
  });

  const nextDoc: PlajahCharacterDoc = structuredClone(baseDoc);
  nextDoc.updatedAt = Date.now();
  nextDoc.anatomy.sliders = { ...nextDoc.anatomy.sliders, ...analysis.inferredSliders };
  nextDoc.anatomy.sculpt = { ...nextDoc.anatomy.sculpt, ...analysis.inferredSculpt };
  nextDoc.anatomy.tune = slidersToHumanTune(nextDoc.anatomy.sliders);
  nextDoc.anatomy.skin = analysis.skinHex;
  nextDoc.anatomy.iris = analysis.irisHex;
  nextDoc.hair.color = analysis.hairHex;
  nextDoc.hair.styleId = analysis.hairStyleId;
  nextDoc.hair.sheetProfile = { ...measurement.hairProfile };
  if ((nextDoc.anatomy.sliders.sex ?? 0.5) < 0.48) nextDoc.hair.beardId = 'none';
  // Clear any previously worn catalog faceLook so extraction starts cleanly from the uploaded sheet's own likeness
  nextDoc.face.faceLook = undefined;
  nextDoc.wardrobe.garments = analysis.garments.map((g) => ({ ...g }));
  const gr = measurement.garmentReading;
  const footwearId =
    gr.footwearKind === 'barefoot' ? undefined
      : gr.footwearKind === 'heel' ? 'heel-black'
        : gr.footwearKind === 'loafer' ? 'loafer-black'
          : 'boot-combat';
  const patternForFabric = (fabId: string): 'plain' | 'knit' | 'denim' | 'tweed' | 'leather' | 'canvas' =>
    fabId === 'denim' ? 'denim'
      : fabId === 'leather' ? 'leather'
        : fabId === 'wool' ? 'tweed'
          : fabId === 'jersey' ? 'knit'
            : fabId === 'linen' || fabId === 'poplin' ? 'canvas'
              : 'plain';
  // Map extracted garment structure onto precision-fitted bodyContract wardrobe templates tinted to the
  // exact sampled sheet colors & fabrics (zero skin pokethrough, tailored lapels/trousers, full morph tracking).
  const isTailored = gr.hasOuterLayer && gr.hasLegSplit && gr.outerFabricId !== 'denim';
  const topId = gr.isDress
    ? 'blouse-linen'
    : gr.hasOuterLayer
      ? (isTailored ? 'shell-cream' : 'tee-white')
      : (gr.outerTemplateId === 'hoodie' ? 'hoodie-black' : 'tee-white');
  const outerId = !gr.isDress && gr.hasOuterLayer
    ? (isTailored ? 'blazer-anchor' : gr.outerFabricId === 'denim' ? 'jk-denim' : gr.outerFabricId === 'leather' ? 'jk-biker' : 'blazer-black')
    : undefined;
  const bottomId = gr.isDress
    ? 'skirt-black'
    : gr.bottomTemplateId === 'skirt'
      ? 'skirt-black'
      : gr.bottomTemplateId === 'leggings'
        ? 'leggings-black'
        : gr.bottomFabricId === 'denim'
          ? 'jeans-dark'
          : 'trousers-anchor';
  nextDoc.wardrobe.avatarOutfit = {
    top: topId,
    outer: outerId,
    bottom: bottomId,
    feet: footwearId,
    hair: analysis.hairStyleId,
    hairColor: analysis.hairHex,
    beard: nextDoc.hair.beardId,
    brows: nextDoc.hair.browsId,
    gear: [],
    garmentOverrides: {
      top: { color: gr.hasOuterLayer ? gr.innerHex : gr.outerHex, pattern: patternForFabric(gr.hasOuterLayer ? gr.innerFabricId : gr.outerFabricId) },
      ...(outerId
        ? {
            outer: {
              color: gr.outerHex,
              pattern: isTailored ? 'plain' : patternForFabric(gr.outerFabricId),
              ...(gr.trimAccentHex ? { trimColor: gr.trimAccentHex } : {}),
            },
          }
        : {}),
      bottom: { color: gr.bottomHex, pattern: isTailored ? 'tweed' : patternForFabric(gr.bottomFabricId) },
      ...(footwearId ? { feet: { color: gr.footwearHex, pattern: 'leather' } } : {}),
    },
    hairProfile: { ...measurement.hairProfile },
  };
  nextDoc.rig2d.layers = analysis.rig2dLayers.map((l) => ({ ...l }));

  // Merge EVERY executed RTX checkpoint output onto nextDoc (nothing silently discarded!)
  for (const r of rtxReports) {
    if (!r.executed || !r.output) continue;
    if (r.id === 'lhm_pp' && typeof r.output.splatRef === 'string') {
      nextDoc.mediums.splatRef = r.output.splatRef;
    } else if (r.id === 'sam3d_body' && r.output.mhrParams && typeof r.output.mhrParams === 'object') {
      const mhr = r.output.mhrParams as Record<string, unknown>;
      const betas = Array.isArray(mhr.shape) ? mhr.shape.flat().map(Number).filter(Number.isFinite)
        : Array.isArray(mhr.betas) ? mhr.betas.flat().map(Number).filter(Number.isFinite) : [];
      if (betas.length >= 2) {
        nextDoc.anatomy.sliders.mass = Math.round(clamp((nextDoc.anatomy.sliders.mass ?? 0.5) + betas[0] * 0.12, 0.08, 0.94) * 100) / 100;
        nextDoc.anatomy.sliders.height = Math.round(clamp((nextDoc.anatomy.sliders.height ?? 0.5) + betas[1] * 0.10, 0.12, 0.94) * 100) / 100;
        nextDoc.anatomy.tune = slidersToHumanTune(nextDoc.anatomy.sliders);
      }
    } else if (r.id === 'sewformer' && Array.isArray(r.output.buildTemplateIds)) {
      const tplIds = (r.output.buildTemplateIds as unknown[]).map(String).filter(Boolean);
      if (tplIds.length) {
        const prevGarments = nextDoc.wardrobe.garments;
        nextDoc.wardrobe.garments = tplIds.map((tplId, idx) => {
          const isBottom = /trouser|skirt|legging/.test(tplId);
          const isDress = /dress/.test(tplId);
          const isOuter = /hoodie|jacket|coat/.test(tplId);
          const slot: HolisticGarmentPiece['slot'] = isDress ? 'full' : isBottom ? 'bottom' : isOuter ? 'outer' : 'top';
          const color = isBottom ? analysis.bottomHex : isOuter ? analysis.outerHex : analysis.topHex;
          const fabricId = isBottom ? analysis.bottomFabricId : analysis.topFabricId;
          const prev = prevGarments[idx];
          return {
            id: `sewformer-${tplId}-${idx}`,
            name: `SewFormer ${tplId} (Plajah Build)`,
            slot,
            origin: 'sewformer_drape',
            buildTemplateId: tplId,
            fabricId: prev?.fabricId ?? fabricId,
            colour: color,
            sim: 'xpbd_cloth',
            layerOrder: isOuter ? 2 : 1,
          };
        });
      }
    } else if (r.id === 'hairstep') {
      if (typeof r.output.guideCurvesRef === 'string') {
        nextDoc.hair.source = 'extracted_strands';
        nextDoc.hair.guideCurvesRef = r.output.guideCurvesRef;
      }
    } else if (r.id === 'seethrough_2d' && Array.isArray(r.output.layers)) {
      const byRole = new Map(nextDoc.rig2d.layers.map((l) => [l.role, l]));
      for (const rawLayer of r.output.layers as Array<Record<string, unknown>>) {
        const role = String(rawLayer.role ?? '') as Rig2DLayerSpec['role'];
        const existing = byRole.get(role);
        if (existing && typeof rawLayer.assetRef === 'string') {
          existing.assetRef = rawLayer.assetRef;
        }
      }
    }
  }

  // Head-only captures cannot establish stature, girth, or wardrobe.
  const headOnly = allPanels.some(p => p.role === 'headFront') &&
    !allPanels.some(p => p.role === 'front' && !p.isHeadCloseUp);
  if (!headOnly && measurement.viewsUsed.includes('front')
      && !measurement.garmentReading.hasOuterLayer && !measurement.garmentReading.isDress) {
    // Map measured body proportions directly into Plajah AnatomicalShapeControls on both fast & production captures!
    const s = analysis.inferredSculpt;
    const isFem = (nextDoc.anatomy.sliders.sex ?? 0.5) < 0.45;
    const hasSide = Boolean(measurement.depthProfile32);
    const lim = hasSide ? 0.55 : 0.36;
    const bounded = (value: number) => (Number.isFinite(value) ? clamp(value, -lim, lim) : 0);
    nextDoc.anatomy.shapeControls = {
      ...nextDoc.anatomy.shapeControls,
      hipFlare: bounded((s.hips ?? 0) * 0.62),
      gluteProjection: bounded((s.glutes ?? 0) * (hasSide ? 0.64 : 0.42)),
      limbBuild: bounded(((s.thighs ?? 0) + (s.calves ?? 0)) * 0.32),
      deltoidCap: bounded((s.shoulders ?? 0) * 0.48),
      visceralFat: bounded((s.belly ?? 0) * 0.54),
      ...(isFem
        ? { bustSize: bounded((s.chest ?? 0) * 0.62) }
        : { pecMass: bounded((s.chest ?? 0) * 0.54) }),
    };
  }
  if (headOnly) {
    const { skin, iris } = nextDoc.anatomy;
    nextDoc.anatomy = { ...structuredClone(baseDoc.anatomy), skin, iris };
    if (!flatLayRgba) nextDoc.wardrobe = structuredClone(baseDoc.wardrobe);
  }

  nextDoc.voice.foley = deriveFoleyProfile(nextDoc.wardrobe.garments, nextDoc.wardrobe.forgeKitPreset);

  // Run honest closed-loop accuracy verification against the ≥98% target
  const accuracy = evaluateCharacterAccuracy({
    doc: nextDoc,
    referencePanels: allPanels,
    measurement,
    renderedViews: input.renderedViews,
    arcFaceCosine: input.arcFaceCosine,
    videoExpressionExplained: input.videoExpressionExplained,
    targetPct: opts.targetAccuracyPct ?? ACCURACY_TARGET_PCT,
  });
  nextDoc.accuracy = {
    targetPct: accuracy.targetPct,
    overallPct: accuracy.overallPct,
    passesGate: accuracy.passesGate,
    silhouettePct: accuracy.silhouettePct,
    proportionPct: accuracy.proportionPct,
    colorPct: accuracy.colorPct,
    appearanceSsimPct: accuracy.appearanceSsimPct,
    faceIdentityPct: accuracy.faceIdentityPct,
    videoExpressionPct: accuracy.videoExpressionPct,
    viewsVerified: accuracy.viewsVerified,
    diagnostics: accuracy.diagnostics,
    measuredAt: accuracy.measuredAt,
  };

  const elapsedMs = Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart);
  const rtxExecuted = rtxReports.filter((r) => r.executed).map((r) => r.id);
  const summary =
    `Extracted in ${(elapsedMs / 1000).toFixed(2)}s · ${nextDoc.wardrobe.garments.map((g) => `${g.buildTemplateId} (${g.fabricId})`).join(' + ')} ` +
    `from ${analysis.viewsUsed.length} view(s) (${primaryLayout}), body ${nextDoc.anatomy.tune.height.toFixed(2)} m, ` +
    `${accuracy.viewsVerified.length ? "render match" : "pre-render estimate"} ${accuracy.overallPct.toFixed(1)}% / ${accuracy.targetPct}% gate` +
    (rtxExecuted.length ? ` · RTX bursts: ${rtxExecuted.join(', ')}` : ' · Multi-View Parametric + Plajah Build XPBD');

  return { doc: nextDoc, analysis, panels: allPanels, accuracy, stages, summary, elapsedMs };
}
