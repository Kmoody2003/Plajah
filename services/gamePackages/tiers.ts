// Delivery tiers (docs/GAME_DELIVERY_ARCHITECTURE.md §2 & docs/MOBILE_FIRST_GAME_STANDARD.md):
//   web            the browser build — mobile-first 60 FPS standard in parity with desktop
//   native-pc      the WinUI app with the game's HQ package installed: 2k+ surfaces, hi-res cast, full effects
//   native-mobile  the Android app with the APK/on-demand package: ASTC/KTX2 local assets + Snapdragon 60 FPS profile
// The app WITHOUT a package plays the web tier (it still gets the app's higher default quality on capable GPUs).

import type { PackageTier } from './manifest';

export type DeliveryTier = 'web' | PackageTier;
export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface TierEnv {
  /** tier of the installed HQ package for this game, if the app has one */
  packageTier?: PackageTier | null;
  isMobile: boolean;
  isTv: boolean;
  /** integrated / low-power GPU (Intel, Qualcomm, Apple, Arm) */
  integrated: boolean;
  /** running inside the Plajah WinUI app (WebView2) */
  inDesktopApp: boolean;
  /** optional GPU/SoC descriptor (e.g. "Adreno 750", "SM8750", "Immortalis-G720", "Xclipse 940") */
  gpu?: string | null;
  /** whether native WebGPU is active on this device */
  hasWebGpu?: boolean;
  /** device RAM in GB when known */
  deviceMemoryGb?: number;
  /** ?q= override */
  q?: string | null;
  /** Edge on Xbox (playkit detectXboxBrowser): console budgets instead of the TV clamp */
  xbox?: 'series-x' | 'series-s' | 'one' | 'unknown' | null;
  /** PlayStation Browser (playkit detectPlayStationBrowser): PS5 60 FPS / PS4 30 FPS console budgets */
  playStation?: 'ps5' | 'ps4' | 'unknown' | null;
  /** Amazon Fire OS / Fire TV (playkit detectFireOsDevice): Cube can target 60 FPS; Sticks hold 30 FPS lean */
  fireOs?: 'cube' | 'stick-4k-max' | 'stick-4k' | 'stick-lite' | 'tablet' | 'silk' | 'unknown' | null;
}

export interface TierChoice {
  tier: DeliveryTier;
  quality: Quality;
  textures: '1k' | '2k';
  /** ms per frame the dynamic resolution aims for (16.7 ms = 60 FPS mobile-first standard; 33.3 ms only on TV) */
  frameTargetMs: number;
}

const QUALITIES: Quality[] = ['low', 'medium', 'high', 'ultra'];

function isCapableMobileSilicon(env: TierEnv): boolean {
  const g = (env.gpu ?? '').toLowerCase();
  if (/powervr|rogue|img\s*bxm|mali-g3[12]|mali-g5[12]|mali-4\d\d/.test(g)) return false;
  if (/adreno[- ]?[78]\d\d|\bsm8[4-9]\d\d\b|\bsm7[4-6]\d\d\b|snapdragon\s*[78]|immortalis|mali-g7[12]\d|mali-g78|mali-g9|dimensity\s*9\d\d\d|\bmt69\d\d\b|xclipse|apple/.test(g)) {
    return true;
  }
  return Boolean(env.hasWebGpu && (env.deviceMemoryGb ?? 6) >= 6);
}

export function pickTier(env: TierEnv): TierChoice {
  const slow = env.isMobile || env.isTv || Boolean(env.xbox) || Boolean(env.playStation) || Boolean(env.fireOs);
  let tier: DeliveryTier = 'web';
  // a package is only used on the platform it was built for: a PC package never drives a phone and vice versa
  if (env.packageTier === 'native-pc' && env.inDesktopApp && !slow) tier = 'native-pc';
  else if (env.packageTier === 'native-mobile' && env.isMobile) tier = 'native-mobile';

  const strongMobile = env.isMobile && !env.isTv && isCapableMobileSilicon(env);

  let quality: Quality =
    tier === 'native-pc' ? (env.integrated ? 'high' : 'ultra')
      : tier === 'native-mobile' ? 'medium'
        : env.xbox ? (env.xbox === 'one' ? 'low' : 'medium')
          : env.playStation ? (env.playStation === 'ps5' ? 'medium' : 'low')
            : env.isTv || env.fireOs === 'cube' || env.fireOs === 'stick-4k-max' || env.fireOs === 'stick-4k' || env.fireOs === 'stick-lite' ? 'low'
              : env.isMobile ? (strongMobile ? 'medium' : 'low')
                : env.inDesktopApp ? 'ultra'
                  : env.integrated ? 'medium'
                    : 'high';
  if (env.q && (QUALITIES as string[]).includes(env.q)) quality = env.q as Quality;

  // The HQ surfaces are in the package; the web deployment ships the 1k/KTX2 set (a 2k request falls back to 1k per file).
  const textures = tier !== 'web' || quality === 'high' || quality === 'ultra' ? '2k' : '1k';
  // Mobile-first 60 FPS standard (gpu-budgets.md §4): capable phones, Xbox Series X|S, PS5, and Fire TV Cube aim for 60 FPS (16.7 ms);
  // Xbox One, PS4, Fire TV Sticks, and TCL/Android TVs hold 24–30 FPS (33.3 ms) with aggressive visual shedding.
  const frameTargetMs = env.xbox
    ? (env.xbox === 'one' ? 33.3 : 16.7)
    : env.playStation
      ? (env.playStation === 'ps5' ? 16.7 : 33.3)
      : env.fireOs === 'cube'
        ? 16.7
        : env.isTv
          ? 33.3
          : 16.7;
  return { tier, quality, textures, frameTargetMs };
}
