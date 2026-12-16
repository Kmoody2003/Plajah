// Standalone browser bundle entry for vanilla HTML Plajah games (e.g. Era Clash 2D).
// Built to public/games/shared/plajah-touch-controller.js via `npm run build:touch-controller`.
import {
  computeAdaptiveFov,
  getActiveInputMode,
  installInputModeDetector,
  installMobileViewportStandard,
} from './mobileStandard';
import {
  canUseCustomControllerScheme,
  createPlajahTouchController,
  resolveControllerSchemePolicy,
} from './plajahTouchController';

(window as unknown as { PlajahTouchController?: unknown }).PlajahTouchController = {
  create: createPlajahTouchController,
  canUseCustomScheme: canUseCustomControllerScheme,
  resolvePolicy: resolveControllerSchemePolicy,
  installInputModeDetector,
  installMobileViewportStandard,
  getActiveInputMode,
  computeAdaptiveFov,
};
