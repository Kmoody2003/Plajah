// services/transcriptGraphics/types.ts
// Shared contracts for Transcript Graphics Studio (Cue Graphics):
// Audio/video of any length -> timecoded transcript -> criteria-driven
// Lower Thirds & Full Page graphics rendered via Stage default templates
// or scripture-content imagery -> 32-bit RGBA PNG export with alpha channel.

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  speaker?: string;
}

export interface TranscriptDocument {
  sourceName: string;
  sourceKind: 'audio' | 'video' | 'text';
  durationSec: number;
  engine: string;
  segments: TranscriptSegment[];
  fullText: string;
}

export type TranscriptionEngineChoice = 'auto' | 'local' | 'cloud';

export interface TranscribeProgress {
  phase: 'probing' | 'extracting' | 'loading-model' | 'transcribing' | 'done' | 'cancelled';
  progress: number; // 0..1
  currentSec: number;
  durationSec: number;
  windowIndex: number;
  totalWindows: number;
  engineLabel: string;
  statusText: string;
  partialSegments: TranscriptSegment[];
}

export type CriteriaRuleKind =
  | 'scripture'
  | 'point'
  | 'quote'
  | 'speaker'
  | 'giving'
  | 'announcement'
  | 'keyword'
  | 'regex'
  | 'ai-prompt';

export type CriteriaOutputMode = 'both' | 'full-page' | 'lower-third';

export type GraphicKind = 'full-page' | 'lower-third';

export type GraphicRendererKind =
  | 'stage-scripture'
  | 'stage-slide'
  | 'stage-address-lt'
  | 'fabula-cg';

export type StageLowerThirdStyleId =
  | 'stage-gold-bar'
  | 'stage-glass-pill'
  | 'stage-sanctuary-card'
  | 'stage-minimal-rule'
  | 'stage-caption-pill'
  | 'stage-scenic-badge';

export type LowerThirdPosition =
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'
  | 'top-left'
  | 'top-right';

export type GraphicImageMode =
  | 'template'
  | 'generated-scenic'
  | 'generated-cloud'
  | 'custom';

export type ImageryMood =
  | 'still-waters'
  | 'mountain-eagles'
  | 'golden-dawn'
  | 'starry-cosmos'
  | 'lantern-path'
  | 'living-vine'
  | 'shepherd-pasture'
  | 'storm-light'
  | 'desert-streams'
  | 'sacred-fire'
  | 'olive-peace'
  | 'ocean-horizon'
  | 'sanctuary-arch';

export type ImageryStylePreset =
  | 'painterly-sacred'
  | 'cinematic-landscape'
  | 'illuminated-fine-art'
  | 'minimal-atmospheric';

export interface CriteriaRule {
  id: string;
  name: string;
  kind: CriteriaRuleKind;
  enabled: boolean;
  outputMode: CriteriaOutputMode;
  description: string;
  /** Keywords (comma/array) for kind === 'keyword'. */
  keywords?: string[];
  /** Regular expression source for kind === 'regex'. */
  regex?: string;
  /** Natural-language instruction for kind === 'ai-prompt'. */
  aiPrompt?: string;
  /** Stage defaults applied to items emitted by this rule. */
  fullPageRenderer: 'stage-scripture' | 'stage-slide' | 'fabula-cg';
  fullPageLayoutId: string;
  fullPageThemeId: string;
  lowerThirdRenderer: 'stage-address-lt' | 'stage-scripture' | 'fabula-cg';
  lowerThirdStyleId: string;
  lowerThirdCgId?: string;
  /** For scripture lower thirds: true = ONLY the scripture address (default). */
  lowerThirdAddressOnly: boolean;
  showTranslationInLowerThird: boolean;
  accent: string;
  /** Scripture-specific controls. */
  translation: string;
  versesPerGraphic: number;
  /** Default imagery mode for full-page items created by this rule. */
  defaultImageMode: 'template' | 'generated-scenic' | 'generated-cloud';
  /** Cooldown in seconds before the same reference/match emits again. */
  cooldownSec?: number;
}

export interface GraphicCueItem {
  id: string;
  /** Shared ID linking a Full Page graphic with its companion Lower Third. */
  groupId: string;
  ruleId: string;
  ruleKind: CriteriaRuleKind;
  kind: GraphicKind;
  startSec: number;
  endSec: number;
  matchedSnippet: string;

  // Content
  headline: string;
  body: string;
  reference: string;
  translation: string;
  kicker: string;
  subtitle: string;
  /** Lower third displays ONLY the scripture address (or headline), never full verse copy. */
  addressOnly: boolean;
  showTranslationInLowerThird: boolean;
  position: LowerThirdPosition;

  // Template / Stage Rendering
  renderer: GraphicRendererKind;
  /** Stage scripture layoutId, Stage slide templateId, or StageLowerThirdStyleId. */
  layoutId: string;
  /** Stage SLIDE_THEMES id (for stage-slide & themed lower thirds). */
  themeId: string;
  /** Fabula CG library id when renderer === 'fabula-cg'. */
  cgGraphicId?: string;
  accent: string;
  refScale: number;
  /** Preserve alpha channel (strip opaque backgrounds when true). */
  transparentBackground: boolean;
  /** Crop exported PNG tightly to non-transparent pixel bounds. */
  trimToBounds: boolean;

  // Scripture / Content Imagery
  imageMode: GraphicImageMode;
  imagePrompt: string;
  imageMood: ImageryMood;
  imageStyle: ImageryStylePreset;
  imageUrl?: string;
  imageScrimOpacity: number;
  imageStatus?: 'idle' | 'generating' | 'ready' | 'error';
  imageError?: string;

  // Selection / Batch Export
  selected: boolean;
  exportedAt?: number;
}

export interface ExportDimensions {
  id: string;
  label: string;
  w: number;
  h: number;
}

export const EXPORT_DIMENSIONS: ExportDimensions[] = [
  { id: 'hd', label: '1920 × 1080 (HD 16:9)', w: 1920, h: 1080 },
  { id: 'uhd', label: '3840 × 2160 (4K UHD)', w: 3840, h: 2160 },
  { id: 'v916', label: '1080 × 1920 (Vertical 9:16)', w: 1080, h: 1920 },
  { id: 'sq', label: '1080 × 1080 (Square 1:1)', w: 1080, h: 1080 },
  { id: 'uw219', label: '2560 × 1080 (Ultrawide 21:9)', w: 2560, h: 1080 },
  { id: 'c43', label: '1600 × 1200 (Classic 4:3)', w: 1600, h: 1200 },
];
