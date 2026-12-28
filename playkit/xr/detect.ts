import { detectXrHardware } from './hardware';
import type { XrHardwareProfile } from './hardware';
import { xrSupport } from './support';
import type { XrSupport, XrSupportEnv } from './support';

/**
 * The viewing modes every Playkit & Plajah game can offer when a headset is detected:
 * - `immersive`: full 6DoF VR (or MR when AR passthrough is chosen)
 * - `cinema-180`: 180° curved wraparound panoramic dome (stationary room, stereo depth)
 * - `cinema-360`: 360° full surround sphere (look in every direction)
 * - `stereo-2d`: floating 2D screen with real 3D-movie stereo depth (zero vection)
 * - `regular`: standard flat 2D screen (non-XR)
 */
export type XrViewMode =
  | 'immersive'
  | 'cinema-180'
  | 'cinema-360'
  | 'stereo-2d'
  | 'regular';

export type XrModeGroup = 'immersive' | '180-360' | 'stereo-2d' | 'regular';

export interface XrViewModeDescriptor {
  id: XrViewMode;
  group: XrModeGroup;
  label: string;
  shortLabel: string;
  description: string;
  requiresXrSession: boolean;
  supportsStereoDepth: boolean;
  available: boolean;
  recommended: boolean;
}

export interface XrCompositionLayersSupport {
  projection: boolean;
  quad: boolean;
  cylinder: boolean;
  equirect: boolean;
}

export interface HeadsetDetectionResult {
  /** True when the browser supports WebXR immersive-vr or immersive-ar (headset or active emulator). */
  isHeadsetCapable: boolean;
  /** True when running on a standalone headset chip (e.g. Qualcomm Snapdragon XR2) with WebXR. */
  isStandaloneHeadset: boolean;
  /** True when WebXR passthrough mixed reality is supported alongside VR. */
  supportsMixedReality: boolean;
  support: XrSupport;
  hardware: XrHardwareProfile;
  layers: XrCompositionLayersSupport;
  availableModes: readonly XrViewModeDescriptor[];
  recommendedMode: XrViewMode;
  /** Persisted or URL-requested mode, or `recommendedMode` when none was requested. */
  initialMode: XrViewMode;
}

export interface DetectHeadsetOptions {
  /** Whether the calling game natively supports full 6DoF VR (`true` for Apex VR, `false` for pure 2D games). Default: true. */
  supportsNative6DoF?: boolean;
  /** Optional query string override (defaults to `location.search`). */
  search?: string;
  /** Optional pre-detected hardware profile (skips re-probing GPU). */
  hardware?: XrHardwareProfile;
  /** Optional support probe environment for unit testing. */
  supportEnv?: XrSupportEnv;
  /** Optional storage key for remembering player's last viewing mode. */
  storageKey?: string;
}

const VALID_MODES: ReadonlySet<XrViewMode> = new Set<XrViewMode>([
  'immersive',
  'cinema-180',
  'cinema-360',
  'stereo-2d',
  'regular',
]);

export const DEFAULT_MODE_STORAGE_KEY = 'plajah.xr.viewMode';

export function parseViewModeQuery(search?: string): XrViewMode | null {
  const raw =
    search ?? (typeof location !== 'undefined' ? location.search : '');
  if (!raw) return null;
  const val = (new URLSearchParams(raw).get('xrmode') ?? '')
    .trim()
    .toLowerCase();
  if (!val) return null;
  if (val === '180' || val === 'cinema-180' || val === 'dome180') return 'cinema-180';
  if (val === '360' || val === 'cinema-360' || val === 'dome360') return 'cinema-360';
  if (val === '3d' || val === '3d-movie' || val === '2d-depth' || val === 'stereo-2d' || val === 'cinema') {
    return 'stereo-2d';
  }
  if (val === 'vr' || val === 'immersive' || val === '6dof') return 'immersive';
  if (val === 'flat' || val === '2d' || val === 'regular') return 'regular';
  return VALID_MODES.has(val as XrViewMode) ? (val as XrViewMode) : null;
}

export function loadSavedViewMode(
  storageKey = DEFAULT_MODE_STORAGE_KEY,
): XrViewMode | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(storageKey);
    return raw && VALID_MODES.has(raw as XrViewMode)
      ? (raw as XrViewMode)
      : null;
  } catch {
    return null;
  }
}

export function saveViewMode(
  mode: XrViewMode,
  storageKey = DEFAULT_MODE_STORAGE_KEY,
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey, mode);
  } catch {
    // ignore private-mode quota failures
  }
}

export function probeCompositionLayers(
  g: Record<string, unknown> = globalThis as Record<string, unknown>,
): XrCompositionLayersSupport {
  const binding = g.XRWebGLBinding as
    | { prototype?: Record<string, unknown> }
    | undefined;
  const proto = binding?.prototype;
  return {
    projection: Boolean(proto && 'createProjectionLayer' in proto),
    quad: Boolean(proto && 'createQuadLayer' in proto),
    cylinder: Boolean(proto && 'createCylinderLayer' in proto),
    equirect: Boolean(proto && 'createEquirectLayer' in proto),
  };
}

export function buildAvailableViewModes(options: {
  isHeadsetCapable: boolean;
  supportsNative6DoF: boolean;
}): { modes: XrViewModeDescriptor[]; recommendedMode: XrViewMode } {
  const { isHeadsetCapable, supportsNative6DoF } = options;

  const recommendedMode: XrViewMode = !isHeadsetCapable
    ? 'regular'
    : supportsNative6DoF
      ? 'immersive'
      : 'stereo-2d';

  const modes: XrViewModeDescriptor[] = [
    {
      id: 'immersive',
      group: 'immersive',
      label: 'Immersive VR',
      shortLabel: 'Immersive',
      description: 'Full 6DoF head-tracked virtual reality inside the scene.',
      requiresXrSession: true,
      supportsStereoDepth: false,
      available: isHeadsetCapable && supportsNative6DoF,
      recommended: recommendedMode === 'immersive',
    },
    {
      id: 'cinema-180',
      group: '180-360',
      label: '180° Curved',
      shortLabel: '180°',
      description: 'Wide 180° wraparound curved cinema screen in a calm stationary room.',
      requiresXrSession: true,
      supportsStereoDepth: true,
      available: isHeadsetCapable,
      recommended: false,
    },
    {
      id: 'cinema-360',
      group: '180-360',
      label: '360° Surround',
      shortLabel: '360°',
      description: 'Full 360° surrounding dome — look freely in every direction.',
      requiresXrSession: true,
      supportsStereoDepth: false,
      available: isHeadsetCapable,
      recommended: false,
    },
    {
      id: 'stereo-2d',
      group: 'stereo-2d',
      label: '2D + 3D Depth',
      shortLabel: '3D Movie',
      description:
        'Giant floating 2D screen with real 3D-movie stereo depth and zero motion sickness.',
      requiresXrSession: true,
      supportsStereoDepth: true,
      available: isHeadsetCapable,
      recommended: recommendedMode === 'stereo-2d',
    },
    {
      id: 'regular',
      group: 'regular',
      label: 'Regular (Flat)',
      shortLabel: 'Regular',
      description: 'Standard flat display mode.',
      requiresXrSession: false,
      supportsStereoDepth: false,
      available: true,
      recommended: recommendedMode === 'regular',
    },
  ];

  return { modes, recommendedMode };
}

/**
 * Auto-detects whether a Playkit / Plajah game is running on an XR headset,
 * profiles the Qualcomm XR or regular chip, and enumerates the available viewing modes
 * (Immersive, 180°, 360°, 2D + 3D Depth, and Regular).
 */
export async function detectHeadsetExperience(
  options: DetectHeadsetOptions = {},
): Promise<HeadsetDetectionResult> {
  const support = await xrSupport(options.supportEnv);
  const isHeadsetCapable = support.vr || support.ar;

  const hardware =
    options.hardware ??
    (await detectXrHardware({
      hasXrVr: support.vr,
      hasXrAr: support.ar,
      hasGpuBinding: support.gpuBinding,
      search: options.search,
    }));

  const layers = probeCompositionLayers();
  const supportsNative6DoF = options.supportsNative6DoF ?? true;

  const { modes, recommendedMode } = buildAvailableViewModes({
    isHeadsetCapable,
    supportsNative6DoF,
  });

  const queryMode = parseViewModeQuery(options.search);
  const savedMode = loadSavedViewMode(options.storageKey);
  const candidate = queryMode ?? savedMode ?? recommendedMode;
  const candidateDesc = modes.find((m) => m.id === candidate);
  const initialMode =
    candidateDesc && candidateDesc.available ? candidate : recommendedMode;

  return {
    isHeadsetCapable,
    isStandaloneHeadset: isHeadsetCapable && hardware.isStandaloneHeadset,
    supportsMixedReality: support.ar,
    support,
    hardware,
    layers,
    availableModes: modes,
    recommendedMode,
    initialMode,
  };
}
