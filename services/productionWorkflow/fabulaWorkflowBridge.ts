// services/productionWorkflow/fabulaWorkflowBridge.ts
// Unified Production Workflow Bridge: Stage + MultiCorder + Switcher ISOs +
// Permission-Gated Live Stream Feeds + Transcript Graphics (Alpha PNGs) -> Fabula Project & Edit.
//
// Brings every asset from a Stage project, every MultiCorder recording (secondary bus mix,
// per-output feeds, live video clean feeds, Switcher ISOs, master audio), any authorized
// Live Stream feed (own account / Reello / Plajah TV), and timecoded Alpha-PNG graphics
// into structured Fabula Media Bins AND jumpstarts a ready-to-cut multitrack Edit timeline:
//   · V1  Program Mix / Secondary Bus (or primary Live Stream / Source Media)
//   · V2  Clean Feeds & Switcher ISO Angles (synced on the shared master clock!)
//   · V3  Timecoded Lower Third & Full Page Alpha-PNG Graphics
//   · A1  Master Recorded Audio / Source Audio

import { get as idbGet, set as idbSet } from 'idb-keyval';
import { studioKey } from '../fabula/fabulaSync';
import { putBytes } from '../fabula/mediaStore';
import { segmentsToSrt } from '../transcriptGraphics/mediaTranscriber';
import {
  renderGraphicToPngBlob,
  graphicFileName,
} from '../transcriptGraphics/graphicRenderer';
import {
  DEFAULT_CRITERIA_RULES,
  extractGraphicsFromTranscript,
} from '../transcriptGraphics/criteriaEngine';
import {
  canRecordLiveFeed,
  LiveFeedPermissionError,
  type LiveFeedDescriptor,
  type LiveFeedRecordActor,
} from './liveFeedPermissions';
import type { AmboProject } from '../ambo/amboProjectModel';
import type { StageMultiCorderSession, MultiCorderTrackRecord } from '../ambo/stageMultiCorder';
import type { IsoSessionSummary } from '../mediaEngine/engine';
import type { GraphicCueItem, TranscriptDocument } from '../transcriptGraphics/types';

export interface FabulaWorkflowBinItem {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'image' | 'graphic';
  bin: string;
  url: string;
  duration: number;
  tags: string[];
  session?: boolean;
  offline?: boolean;
  size?: number;
  meta?: Record<string, unknown>;
}

export interface FabulaWorkflowClip {
  id: string;
  trackId: string;
  start: number;
  duration: number;
  kind: 'media';
  label: string;
  assetId: string;
  srcIn: number;
}

export interface StageAssetDescriptor {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'image';
  url: string;
  bin: string;
  duration?: number;
  tags: string[];
}

export interface FabulaWorkflowInput {
  title: string;
  /** Optional Stage project whose media assets & slide resources are pulled into the bin. */
  stageProject?: AmboProject | null;
  /** Completed Stage MultiCorder session (Mix, Per-Output, Clean Feeds, Audio, Live Transcript). */
  multiCorderSession?: StageMultiCorderSession | null;
  /** Optional Switcher Multi-ISO recording session. */
  isoSession?: IsoSessionSummary | null;
  /** Optional primary source media file (e.g. from Transcript Graphics Studio). */
  sourceMediaFile?: File | null;
  sourceMediaDurationSec?: number;
  /** Optional authorized Live Stream feeds to include in the workflow (permission-checked!). */
  liveFeeds?: LiveFeedDescriptor[];
  /** Actor performing the workflow (required whenever `liveFeeds` is non-empty). */
  actor?: LiveFeedRecordActor | null;
  /** Optional timecoded transcript (falls back to `multiCorderSession.transcript`). */
  transcript?: TranscriptDocument | null;
  /** Pre-generated graphics from Transcript Graphics Studio. */
  graphics?: GraphicCueItem[];
  /** When true and a transcript exists without explicit graphics, auto-extracts Scripture graphics. */
  autoGenerateScriptureGraphics?: boolean;
  /** Target output resolution for rendered PNG graphics (default 1920x1080). */
  width?: number;
  height?: number;
  fps?: number;
  /** Optional existing Fabula production id to append into instead of creating a new project. */
  targetProductionId?: string;
}

export interface FabulaWorkflowPlan {
  prodId: string;
  editId: string;
  title: string;
  mediaPool: FabulaWorkflowBinItem[];
  clips: FabulaWorkflowClip[];
  blobsToPersist: Array<{ assetId: string; blob: Blob }>;
  authorizedLiveFeeds: Array<{ feedId: string; title: string; origin: string; scope: string }>;
  transcriptSrt: string;
  stageAssetCount: number;
  recordingCount: number;
  graphicCount: number;
}

const mkUid = (p: string) => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

/**
 * Pure helper: walk an `AmboProject` (all shows, slides, layers, playlists, savedAssets)
 * and extract every deduplicated media asset so Fabula's Media Bin receives the complete
 * Stage asset inventory.
 */
export function collectStageProjectAssets(project: AmboProject | null | undefined): StageAssetDescriptor[] {
  if (!project) return [];
  const seenUrls = new Set<string>();
  const out: StageAssetDescriptor[] = [];

  const pushUrl = (url: unknown, name: string, type: 'video' | 'audio' | 'image', bin: string, tags: string[], duration?: number) => {
    if (typeof url !== 'string' || !url.trim()) return;
    const clean = url.trim();
    if (seenUrls.has(clean)) return;
    seenUrls.add(clean);
    out.push({
      id: mkUid('stg_asset'),
      name: name || clean.split('/').pop() || 'Stage Asset',
      type,
      url: clean,
      bin,
      duration,
      tags: ['stage', ...tags],
    });
  };

  // 1. Saved project media assets
  for (const a of (project.savedAssets || []) as any[]) {
    if (!a) continue;
    const url = a.url || a.src || a.dataUrl;
    const rawKind = String(a.kind || a.type || '').toLowerCase();
    const type: 'video' | 'audio' | 'image' =
      rawKind.includes('audio') || /\.(mp3|wav|m4a|flac|ogg)(\?|$)/i.test(String(url || ''))
        ? 'audio'
        : rawKind.includes('video') || /\.(mp4|mov|webm|mkv)(\?|$)/i.test(String(url || ''))
          ? 'video'
          : 'image';
    pushUrl(url, a.name || a.title || 'Saved Stage Asset', type, 'Stage · Project Assets', ['saved-asset'], Number(a.duration) || undefined);
  }

  // 2. Every show & slide layer in the Stage project
  const allShows = [
    ...(project.shows || []),
    ...((project.playlist || []).map((p: any) => p?.show).filter(Boolean)),
  ];
  const seenShows = new Set<string>();
  for (const show of allShows) {
    if (!show || seenShows.has(show.id)) continue;
    seenShows.add(show.id);
    const showTitle = show.title || 'Show';
    for (const slide of show.slides || []) {
      const slideName = slide.label || showTitle;
      const layerList: any[] = Array.isArray(slide.layers)
        ? slide.layers
        : slide.layers && typeof slide.layers === 'object'
          ? Object.entries(slide.layers).map(([slot, val]: [string, any]) => ({ slot, ...(val || {}) }))
          : [];
      for (const layer of layerList) {
        const c: any = layer?.content;
        if (!c || typeof c !== 'object') continue;
        if (c.kind === 'VIDEO' && c.src) {
          pushUrl(c.src, `${slideName} (Video)`, 'video', 'Stage · Project Assets', [showTitle, layer.slot]);
        } else if (c.kind === 'IMAGE' && c.src) {
          pushUrl(c.src, `${slideName} (Image)`, 'image', 'Stage · Project Assets', [showTitle, layer.slot]);
        } else if (c.kind === 'AUDIO' && c.src) {
          pushUrl(c.src, `${slideName} (Audio)`, 'audio', 'Stage · Project Assets', [showTitle, layer.slot]);
        } else if (c.kind === 'TELA_TEMPLATE' && c.fields) {
          for (const key of ['image', 'imageUrl', 'photo', 'photoUrl', 'ground']) {
            const val = c.fields[key];
            if (typeof val === 'string' && /^(https?:|blob:|data:image|\/)/.test(val)) {
              pushUrl(val, `${slideName} (${key})`, 'image', 'Stage · Project Assets', [showTitle, 'template-media']);
            }
          }
        }
      }
    }
  }

  return out;
}

/**
 * Pure workflow plan builder (no IDB/DOM side effects — directly testable in Node!).
 * Enforces `canRecordLiveFeed` on EVERY included live stream feed.
 */
export function buildFabulaWorkflowPlan(params: {
  title: string;
  stageAssets: StageAssetDescriptor[];
  multiCorderTracks: MultiCorderTrackRecord[];
  isoTracks: Array<{ sourceId: string; label: string; kind: string; durationSec: number; blob?: Blob; bytes: number }>;
  sourceMedia?: { name: string; type: 'video' | 'audio'; durationSec: number; blob?: Blob; url?: string } | null;
  liveFeeds?: LiveFeedDescriptor[];
  actor?: LiveFeedRecordActor | null;
  transcript?: TranscriptDocument | null;
  renderedGraphics: Array<{ item: GraphicCueItem; filename: string; blob?: Blob; url?: string; hasAlpha: boolean }>;
  targetProductionId?: string;
}): FabulaWorkflowPlan {
  const prodId = params.targetProductionId || mkUid('prod_wf');
  const editId = mkUid('edit_wf');
  const mediaPool: FabulaWorkflowBinItem[] = [];
  const clips: FabulaWorkflowClip[] = [];
  const blobsToPersist: Array<{ assetId: string; blob: Blob }> = [];
  const authorizedLiveFeeds: FabulaWorkflowPlan['authorizedLiveFeeds'] = [];

  // 1. Permission-verify ALL included Live Stream Feeds BEFORE putting anything in the workflow!
  for (const feed of params.liveFeeds || []) {
    const verdict = canRecordLiveFeed(params.actor, feed);
    if (!verdict.allowed) {
      throw new LiveFeedPermissionError(verdict);
    }
    authorizedLiveFeeds.push({
      feedId: feed.id,
      title: feed.title,
      origin: feed.origin,
      scope: verdict.scope,
    });
  }

  let v1PrimaryAssetId: string | null = null;
  let v1Duration = 0;
  let a1PrimaryAssetId: string | null = null;
  let a1Duration = 0;
  let cleanTrackCount = 0;
  let recordingCount = 0;

  // 2. Source media file (when launched from Transcript Graphics Studio)
  if (params.sourceMedia) {
    const id = mkUid('src');
    const dur = Math.max(1, params.sourceMedia.durationSec || params.transcript?.durationSec || 30);
    const url = params.sourceMedia.url || (params.sourceMedia.blob && typeof URL !== 'undefined' ? URL.createObjectURL(params.sourceMedia.blob) : '');
    mediaPool.push({
      id,
      name: params.sourceMedia.name,
      type: params.sourceMedia.type,
      bin: 'Source Media',
      url,
      duration: dur,
      tags: ['workflow', 'source'],
      session: !!params.sourceMedia.blob,
      size: params.sourceMedia.blob?.size,
    });
    if (params.sourceMedia.blob) blobsToPersist.push({ assetId: id, blob: params.sourceMedia.blob });
    if (params.sourceMedia.type === 'video') {
      v1PrimaryAssetId = id;
      v1Duration = dur;
      clips.push({ id: mkUid('clip'), trackId: 'v1', start: 0, duration: dur, kind: 'media', label: params.sourceMedia.name, assetId: id, srcIn: 0 });
    } else {
      a1PrimaryAssetId = id;
      a1Duration = dur;
      clips.push({ id: mkUid('clip'), trackId: 'a1', start: 0, duration: dur, kind: 'media', label: params.sourceMedia.name, assetId: id, srcIn: 0 });
    }
  }

  // 3. Stage MultiCorder tracks (Secondary Bus Mix, Per-Output Mixes, Clean Feeds, Live Stream Captures, Master Audio)
  for (const track of params.multiCorderTracks) {
    if (track.error && !track.blob && !track.bytes) continue;
    recordingCount++;
    const id = mkUid('rec');
    const isAudio = track.kind === 'audio-mix';
    const dur = Math.max(1, track.durationSec || 5);
    const bin =
      track.kind === 'clean-feed' || track.kind === 'switcher-iso'
        ? 'Stage · Clean Feeds & ISOs'
        : track.kind === 'live-stream'
          ? 'Live Stream Feeds'
          : isAudio
            ? 'Transcript & Audio'
            : 'Stage · Mix Recordings';
    const url = track.blob && typeof URL !== 'undefined' ? URL.createObjectURL(track.blob) : '';
    mediaPool.push({
      id,
      name: `${track.label}.webm`,
      type: isAudio ? 'audio' : 'video',
      bin,
      url,
      duration: dur,
      tags: ['stage', 'multicorder', track.kind],
      session: !!track.blob,
      offline: !track.blob && !url,
      size: track.blob?.size || track.bytes,
      meta: { recordingId: track.recordingId, kind: track.kind, outputId: track.outputId, liveInputId: track.liveInputId },
    });
    if (track.blob) blobsToPersist.push({ assetId: id, blob: track.blob });

    if (isAudio && !a1PrimaryAssetId) {
      a1PrimaryAssetId = id;
      a1Duration = dur;
      clips.push({ id: mkUid('clip'), trackId: 'a1', start: 0, duration: dur, kind: 'media', label: track.label, assetId: id, srcIn: 0 });
    } else if (!isAudio && track.kind === 'secondary-bus-mix' && !v1PrimaryAssetId) {
      v1PrimaryAssetId = id;
      v1Duration = dur;
      clips.push({ id: mkUid('clip'), trackId: 'v1', start: 0, duration: dur, kind: 'media', label: track.label, assetId: id, srcIn: 0 });
    } else if (!isAudio && (track.kind === 'clean-feed' || track.kind === 'live-stream')) {
      if (!v1PrimaryAssetId) {
        v1PrimaryAssetId = id;
        v1Duration = dur;
        clips.push({ id: mkUid('clip'), trackId: 'v1', start: 0, duration: dur, kind: 'media', label: track.label, assetId: id, srcIn: 0 });
      } else if (cleanTrackCount === 0) {
        cleanTrackCount++;
        clips.push({ id: mkUid('clip'), trackId: 'v2', start: 0, duration: dur, kind: 'media', label: track.label, assetId: id, srcIn: 0 });
      }
    }
  }

  // 4. Built-In Switcher ISO tracks
  for (const iso of params.isoTracks) {
    if (!iso.blob && !iso.bytes) continue;
    recordingCount++;
    const id = mkUid('iso');
    const dur = Math.max(1, iso.durationSec || 5);
    const url = iso.blob && typeof URL !== 'undefined' ? URL.createObjectURL(iso.blob) : '';
    mediaPool.push({
      id,
      name: `ISO · ${iso.label}.webm`,
      type: 'video',
      bin: 'Stage · Clean Feeds & ISOs',
      url,
      duration: dur,
      tags: ['switcher', 'iso', iso.kind],
      session: !!iso.blob,
      offline: !iso.blob && !url,
      size: iso.blob?.size || iso.bytes,
    });
    if (iso.blob) blobsToPersist.push({ assetId: id, blob: iso.blob });
    if (!v1PrimaryAssetId && iso.kind === 'program') {
      v1PrimaryAssetId = id;
      v1Duration = dur;
      clips.push({ id: mkUid('clip'), trackId: 'v1', start: 0, duration: dur, kind: 'media', label: `ISO · ${iso.label}`, assetId: id, srcIn: 0 });
    } else if (cleanTrackCount === 0) {
      cleanTrackCount++;
      clips.push({ id: mkUid('clip'), trackId: 'v2', start: 0, duration: dur, kind: 'media', label: `ISO · ${iso.label}`, assetId: id, srcIn: 0 });
    }
  }

  // 5. Authorized Live Stream feed entries (reference items in Live Stream Feeds bin when not already captured)
  for (const feed of params.liveFeeds || []) {
    const alreadyCaptured = params.multiCorderTracks.some((t) => t.liveFeedId === feed.id);
    if (alreadyCaptured) continue;
    const id = mkUid('live');
    mediaPool.push({
      id,
      name: `Live · ${feed.title}`,
      type: 'video',
      bin: 'Live Stream Feeds',
      url: feed.hlsUrl || feed.playbackUrl || '',
      duration: v1Duration || 60,
      tags: ['live-stream', feed.origin, feed.orgId ? 'org' : feed.clubId ? 'group' : 'account'],
      offline: !(feed.hlsUrl || feed.playbackUrl),
      meta: {
        feedId: feed.id,
        streamId: feed.streamId,
        origin: feed.origin,
        ownerId: feed.ownerId,
        orgId: feed.orgId,
        clubId: feed.clubId,
        channelNumber: feed.channelNumber,
      },
    });
  }

  // 6. All Stage Project Assets into `Stage · Project Assets` bin
  for (const asset of params.stageAssets) {
    mediaPool.push({
      id: asset.id,
      name: asset.name,
      type: asset.type,
      bin: asset.bin,
      url: asset.url,
      duration: asset.duration || (asset.type === 'image' ? 5 : 10),
      tags: asset.tags,
    });
  }

  // 7. Rendered Alpha-PNG Lower Thirds & Full Page Graphics -> Bin + V3 Overlay Track!
  const overlayTrack = cleanTrackCount > 0 ? 'v3' : 'v2';
  for (const rg of params.renderedGraphics) {
    const id = mkUid('gfx');
    const dur = Math.max(2, rg.item.endSec - rg.item.startSec);
    const url = rg.url || (rg.blob && typeof URL !== 'undefined' ? URL.createObjectURL(rg.blob) : '');
    mediaPool.push({
      id,
      name: rg.filename,
      type: 'image',
      bin: rg.item.kind === 'lower-third' ? 'Graphics · Lower Thirds (Alpha)' : 'Graphics · Full Page (Alpha)',
      url,
      duration: dur,
      tags: ['alpha-png', rg.item.kind, rg.item.ruleKind, ...(rg.hasAlpha ? ['rgba-alpha'] : [])],
      session: !!rg.blob,
      size: rg.blob?.size,
      meta: {
        reference: rg.item.reference,
        startSec: rg.item.startSec,
        endSec: rg.item.endSec,
        hasAlpha: rg.hasAlpha,
      },
    });
    if (rg.blob) blobsToPersist.push({ assetId: id, blob: rg.blob });
    clips.push({
      id: mkUid('clip'),
      trackId: overlayTrack,
      start: Math.max(0, rg.item.startSec),
      duration: dur,
      kind: 'media',
      label: rg.item.reference || rg.item.headline || rg.filename,
      assetId: id,
      srcIn: 0,
    });
  }

  const transcriptSrt = params.transcript ? segmentsToSrt(params.transcript.segments) : '';

  return {
    prodId,
    editId,
    title: params.title || 'Stage & Live Production Workflow',
    mediaPool,
    clips,
    blobsToPersist,
    authorizedLiveFeeds,
    transcriptSrt,
    stageAssetCount: params.stageAssets.length,
    recordingCount,
    graphicCount: params.renderedGraphics.length,
  };
}

/**
 * Execute the full workflow handoff into Fabula:
 *   1. Validates permissions on any included live stream feeds.
 *   2. Optionally auto-generates Scripture Lower Third + Full Page Alpha PNGs from the transcript.
 *   3. Persists all recording & PNG blobs into Fabula's OPFS `mediaStore` (`studio:blob:<id>`).
 *   4. Writes (or updates) the Fabula production in `studio:prod:<id>` & `studio:index`.
 *   5. Sets `studio:handoff` and dispatches `OPEN_FABULA` so Fabula opens straight into the jumpstarted Edit!
 */
export async function launchFabulaWorkflow(
  input: FabulaWorkflowInput,
  opts: {
    openFabula?: boolean;
    onProgress?: (msg: string) => void;
  } = {},
): Promise<FabulaWorkflowPlan> {
  const transcript = input.transcript ?? input.multiCorderSession?.transcript ?? null;
  let graphics = input.graphics ? [...input.graphics] : [];

  if (!graphics.length && input.autoGenerateScriptureGraphics && transcript?.segments?.length) {
    opts.onProgress?.('Extracting scripture lower thirds & full-page graphics from timecoded transcript...');
    graphics = await extractGraphicsFromTranscript(transcript.segments, DEFAULT_CRITERIA_RULES);
  }

  const W = input.width ?? 1920;
  const H = input.height ?? 1080;
  const renderedGraphics: Array<{ item: GraphicCueItem; filename: string; blob: Blob; hasAlpha: boolean }> = [];
  for (let i = 0; i < graphics.length; i++) {
    const item = graphics[i];
    opts.onProgress?.(`Rendering Alpha PNG ${i + 1}/${graphics.length}: ${item.reference || item.headline}...`);
    const out = await renderGraphicToPngBlob(item, { width: W, height: H });
    renderedGraphics.push({
      item,
      filename: graphicFileName(item, i),
      blob: out.blob,
      hasAlpha: out.hasTransparency,
    });
  }

  opts.onProgress?.('Collecting Stage project assets & MultiCorder recordings...');
  const stageAssets = collectStageProjectAssets(input.stageProject);
  const mcTracks = input.multiCorderSession?.tracks || [];
  const isoTracks = [
    ...(input.multiCorderSession?.switcherIsoSession?.tracks || []),
    ...(input.isoSession?.tracks || []),
  ];

  const sourceMedia = input.sourceMediaFile
    ? {
        name: input.sourceMediaFile.name,
        type: (input.sourceMediaFile.type.startsWith('video') || /\.(mp4|mov|mkv|webm|m4v)$/i.test(input.sourceMediaFile.name) ? 'video' : 'audio') as 'video' | 'audio',
        durationSec: input.sourceMediaDurationSec || transcript?.durationSec || 30,
        blob: input.sourceMediaFile,
      }
    : null;

  const plan = buildFabulaWorkflowPlan({
    title: input.title,
    stageAssets,
    multiCorderTracks: mcTracks,
    isoTracks,
    sourceMedia,
    liveFeeds: input.liveFeeds,
    actor: input.actor,
    transcript,
    renderedGraphics,
    targetProductionId: input.targetProductionId,
  });

  opts.onProgress?.(`Storing ${plan.blobsToPersist.length} media files into Fabula OPFS media store...`);
  for (const entry of plan.blobsToPersist) {
    await putBytes(`studio:blob:${entry.assetId}`, entry.blob);
  }

  const now = Date.now();
  const fps = input.fps ?? 30;
  let prod: any = null;

  if (input.targetProductionId) {
    prod = await idbGet(studioKey(`studio:prod:${input.targetProductionId}`));
  }

  if (prod) {
    prod = {
      ...prod,
      mediaPool: [...(prod.mediaPool || []), ...plan.mediaPool],
      edits: [
        {
          id: plan.editId,
          title: `${plan.title} · Jumpstart Edit`,
          timeline: { clips: plan.clips, trackSettings: {} },
          updatedAt: now,
        },
        ...(prod.edits || []),
      ],
      workflowTranscript: transcript || prod.workflowTranscript,
      workflowSrt: plan.transcriptSrt || prod.workflowSrt,
      updatedAt: now,
    };
  } else {
    prod = {
      id: plan.prodId,
      title: plan.title,
      type: 'film',
      description: `Stage & Live Production Workflow (${plan.recordingCount} recordings, ${plan.stageAssetCount} Stage assets, ${plan.graphicCount} Alpha PNG graphics)`,
      themes: '',
      world: '',
      cast: [],
      mediaPool: plan.mediaPool,
      defaults: {
        style: '',
        aspect: W >= H ? '16:9' : '9:16',
        service: 'kling',
        stillTarget: 'mj_magnific',
        format: { preset: W >= 3840 ? 'uhd4k' : 'hd1080', label: W >= 3840 ? '4K UHD' : 'HD 1080p', w: W, h: H, fps, drop: false },
      },
      acts: [1, 2, 3].map((n) => ({ id: mkUid('act'), number: n, title: 'ACT ' + ['I', 'II', 'III'][n - 1], scenes: [] })),
      edits: [
        {
          id: plan.editId,
          title: `${plan.title} · Jumpstart Edit`,
          timeline: { clips: plan.clips, trackSettings: {} },
          updatedAt: now,
        },
      ],
      worldCats: {},
      design: {},
      workflowTranscript: transcript,
      workflowSrt: plan.transcriptSrt,
      workflowMeta: {
        source: 'stage-multicorder-workflow',
        stageProjectId: input.stageProject?.id,
        authorizedLiveFeeds: plan.authorizedLiveFeeds,
        createdAt: now,
      },
      createdAt: now,
      updatedAt: now,
    };
  }

  opts.onProgress?.('Writing Fabula production & jumpstarting edit...');
  await idbSet(studioKey(`studio:prod:${prod.id}`), prod);
  const idx = (await idbGet(studioKey('studio:index'))) as { list?: any[] } | undefined;
  const entry = {
    id: prod.id,
    title: prod.title,
    type: prod.type || 'film',
    updated: now,
    sceneCount: 0,
  };
  const list = [entry, ...((idx?.list || []).filter((x: any) => x.id !== prod.id))];
  await idbSet(studioKey('studio:index'), { list });
  await idbSet(studioKey('studio:handoff'), { prodId: prod.id, editId: plan.editId, editWs: 'edit' });

  if (opts.openFabula !== false && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('OPEN_FABULA', { detail: { prodId: prod.id, editId: plan.editId } }));
  }

  return plan;
}
