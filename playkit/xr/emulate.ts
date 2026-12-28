export type XrEmulatePreset =
  | 'quest3'
  | 'quest3s'
  | 'quest2'
  | 'questpro'
  | 'android-xr';

export interface XrEmulatorHandle {
  preset: XrEmulatePreset;
  deviceName: string;
  device: unknown;
  uninstall: () => void;
}

export interface InstallXrEmulatorOptions {
  /** Override query string parsing (defaults to `location.search`). */
  search?: string;
  /** Render stereo views (both eyes) in emulator. Default: true. */
  stereoEnabled?: boolean;
  /** Override any native WebXR runtime (e.g. Quest Link on Windows). Default: true. */
  forceInstall?: boolean;
}

export function parseEmulatePreset(search?: string): XrEmulatePreset | null {
  const raw =
    search ?? (typeof location !== 'undefined' ? location.search : '');
  if (!raw) return null;
  const val = (new URLSearchParams(raw).get('xremu') ?? '').trim().toLowerCase();
  if (!val || val === '0' || val === 'false') return null;
  if (val === '1' || val === 'true' || val === 'quest3' || val === 'meta-quest-3') {
    return 'quest3';
  }
  if (val === 'quest3s' || val === 'meta-quest-3s') return 'quest3s';
  if (val === 'quest2' || val === 'meta-quest-2') return 'quest2';
  if (val === 'questpro' || val === 'quest-pro') return 'questpro';
  if (val === 'androidxr' || val === 'android-xr') return 'android-xr';
  return 'quest3';
}

/**
 * Development-only WebXR emulator loader using `iwer` (`?xremu=quest3`).
 * Guarded by `import.meta.env.DEV` so production builds completely exclude `iwer`.
 */
export async function maybeInstallXrEmulator(
  options: InstallXrEmulatorOptions = {},
): Promise<XrEmulatorHandle | null> {
  // Static Vite compile-time dead-code elimination guard:
  // production builds replace `import.meta.env.DEV` with `false` and strip `iwer`.
  if (!import.meta.env || !import.meta.env.DEV) {
    return null;
  }

  const preset = parseEmulatePreset(options.search);
  if (!preset) return null;

  const iwer = await import('iwer');
  const { XRDevice, metaQuest2, metaQuest3, metaQuestPro } = iwer;

  let config = metaQuest3;
  if (preset === 'quest3s') {
    config = { ...metaQuest3, name: 'Meta Quest 3S' };
  } else if (preset === 'quest2') {
    config = metaQuest2;
  } else if (preset === 'questpro') {
    config = metaQuestPro;
  } else if (preset === 'android-xr') {
    config = {
      ...metaQuest3,
      name: 'Android XR (Emulated)',
      controllerConfig: undefined,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Android XR) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Mobile Safari/537.36',
    };
  }

  const device = new XRDevice(config, {
    stereoEnabled: options.stereoEnabled ?? true,
  });

  device.installRuntime({
    forceInstall: options.forceInstall ?? true,
  });

  // Android XR does not confirm XRGPUBinding; simulate its absence on the android-xr preset
  // so backend detection exercises the WebGL2 path automatically.
  if (preset === 'android-xr') {
    const g = globalThis as Record<string, unknown>;
    g.XRGPUBinding = undefined;
  }

  return {
    preset,
    deviceName: config.name,
    device,
    uninstall: () => {
      device.uninstallRuntime();
    },
  };
}
