// Tutto mobile responsive layout, foldable two-pane sizing & keyboard inset tests.
//   npx tsx --test tests/tuttoMobile.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExportFilename,
  clampKeyboardInset,
  classifyTuttoViewport,
  computeFitZoom,
  computeSheetHeightPx,
  computeTuttoPaneLayout,
  supportsTransparency,
  TUTTO_KEYBOARD_MAX_RATIO,
  TUTTO_LANDSCAPE_DOCK_W,
  TUTTO_MOBILE_TOPBAR_H,
} from '../services/tela/tuttoMobileLayout';

test('classifyTuttoViewport classifies portrait, landscape, foldable, and desktop accurately', () => {
  // Phone portrait
  assert.equal(classifyTuttoViewport(390, 844), 'phone-portrait');
  assert.equal(classifyTuttoViewport(360, 800), 'phone-portrait');
  assert.equal(classifyTuttoViewport(430, 932), 'phone-portrait');
  assert.equal(classifyTuttoViewport(719, 900), 'phone-portrait');
  assert.equal(classifyTuttoViewport(540, 540), 'phone-portrait');

  // Phone landscape
  assert.equal(classifyTuttoViewport(844, 390), 'phone-landscape');
  assert.equal(classifyTuttoViewport(667, 375), 'phone-landscape');
  assert.equal(classifyTuttoViewport(932, 430), 'phone-landscape');
  assert.equal(classifyTuttoViewport(740, 420), 'phone-landscape');
  assert.equal(classifyTuttoViewport(1000, 480), 'phone-landscape');

  // Foldable open (~720–1023px wide, >= 560px tall)
  assert.equal(classifyTuttoViewport(720, 720), 'foldable');
  assert.equal(classifyTuttoViewport(760, 840), 'foldable');
  assert.equal(classifyTuttoViewport(840, 900), 'foldable');
  assert.equal(classifyTuttoViewport(768, 1024), 'foldable');
  assert.equal(classifyTuttoViewport(900, 720), 'foldable');
  assert.equal(classifyTuttoViewport(1023, 768), 'foldable');

  // Desktop (>= 1024px leaves desktop TelaView untouched)
  assert.equal(classifyTuttoViewport(1024, 768), 'desktop');
  assert.equal(classifyTuttoViewport(1024, 480), 'desktop');
  assert.equal(classifyTuttoViewport(1440, 900), 'desktop');
  assert.equal(classifyTuttoViewport(1920, 1080), 'desktop');

  // Degenerate / invalid dimensions default safely
  assert.equal(classifyTuttoViewport(0, 0), 'phone-portrait');
  assert.equal(classifyTuttoViewport(Number.NaN, 800), 'phone-portrait');
  assert.equal(classifyTuttoViewport(-400, -800), 'phone-portrait');
});

test('computeTuttoPaneLayout preserves exact foldable two-pane geometry and posture rules', () => {
  // Galaxy Z Fold open (840x900)
  const fold840 = computeTuttoPaneLayout(840, 900);
  assert.equal(fold840.mode, 'foldable');
  assert.equal(fold840.isMobileShell, true);
  assert.equal(fold840.isTwoPane, true);
  assert.equal(fold840.dockMode, 'bottom');
  assert.equal(fold840.sheetPresentation, 'right-pane');
  assert.equal(fold840.topBarHeight, TUTTO_MOBILE_TOPBAR_H);
  assert.ok(fold840.inspectorWidth >= 276 && fold840.inspectorWidth <= 360);
  assert.ok(fold840.canvasWidth >= 360);
  assert.equal(fold840.canvasWidth + fold840.inspectorWidth + fold840.hingeGap, 840);

  // Foldable with explicit hinge seam gap across full range [720..1023]
  for (const w of [720, 760, 800, 880, 960, 1023]) {
    const split = computeTuttoPaneLayout(w, 860, 16);
    assert.equal(split.mode, 'foldable');
    assert.equal(split.isTwoPane, true);
    assert.equal(split.hingeGap, 16);
    assert.equal(split.canvasWidth + split.inspectorWidth + split.hingeGap, w);
    assert.ok(split.canvasWidth >= 360, `canvasWidth too small at ${w}: ${split.canvasWidth}`);
    assert.ok(split.inspectorWidth >= 276 && split.inspectorWidth <= 360);
  }

  // Phone portrait (390x844)
  const portrait = computeTuttoPaneLayout(390, 844);
  assert.equal(portrait.mode, 'phone-portrait');
  assert.equal(portrait.isMobileShell, true);
  assert.equal(portrait.isTwoPane, false);
  assert.equal(portrait.dockMode, 'bottom');
  assert.equal(portrait.sheetPresentation, 'bottom-sheet');
  assert.equal(portrait.canvasWidth, 390);
  assert.equal(portrait.inspectorWidth, 0);

  // Phone landscape (844x390)
  const landscape = computeTuttoPaneLayout(844, 390);
  assert.equal(landscape.mode, 'phone-landscape');
  assert.equal(landscape.isMobileShell, true);
  assert.equal(landscape.isTwoPane, false);
  assert.equal(landscape.dockMode, 'left-rail');
  assert.equal(landscape.leftDockWidth, TUTTO_LANDSCAPE_DOCK_W);
  assert.equal(landscape.sheetPresentation, 'right-sheet');
  assert.equal(landscape.canvasWidth, 844 - TUTTO_LANDSCAPE_DOCK_W);
  assert.ok(landscape.inspectorWidth >= 260 && landscape.inspectorWidth <= 340);

  // Desktop (1440x900)
  const desktop = computeTuttoPaneLayout(1440, 900);
  assert.equal(desktop.mode, 'desktop');
  assert.equal(desktop.isMobileShell, false);
  assert.equal(desktop.isTwoPane, false);
  assert.equal(desktop.dockMode, 'desktop');
  assert.equal(desktop.sheetPresentation, 'desktop');
});

test('clampKeyboardInset ignores browser-chrome jitter and clamps extreme insets', () => {
  // No keyboard / tiny iOS address-bar delta (< 90px)
  const closed = clampKeyboardInset(844, 844, 0);
  assert.equal(closed.keyboardOpen, false);
  assert.equal(closed.keyboardHeight, 0);
  assert.equal(closed.accessoryBottom, 0);

  const chromeJitter = clampKeyboardInset(844, 780, 0);
  assert.equal(chromeJitter.keyboardOpen, false);
  assert.equal(chromeJitter.keyboardHeight, 0);
  assert.equal(chromeJitter.accessoryBottom, 0);

  // Typical iOS / Android soft keyboard (~320px)
  const kbUp = clampKeyboardInset(844, 520, 0);
  assert.equal(kbUp.keyboardOpen, true);
  assert.equal(kbUp.keyboardHeight, 324);
  assert.equal(kbUp.accessoryBottom, 324);

  // Visual viewport scrolled vertically (offsetTop subtracted cleanly)
  const kbScrolled = clampKeyboardInset(844, 520, 24);
  assert.equal(kbScrolled.keyboardOpen, true);
  assert.equal(kbScrolled.keyboardHeight, 300);
  assert.equal(kbScrolled.accessoryBottom, 300);

  // Extreme viewport shrink clamped to TUTTO_KEYBOARD_MAX_RATIO (72% of layout height)
  const extreme = clampKeyboardInset(800, 100, 0);
  assert.equal(extreme.keyboardOpen, true);
  assert.equal(extreme.keyboardHeight, Math.round(800 * TUTTO_KEYBOARD_MAX_RATIO));
  assert.equal(extreme.accessoryBottom, Math.round(800 * TUTTO_KEYBOARD_MAX_RATIO));

  // Negative / invalid visual heights clamp safely to closed
  const negative = clampKeyboardInset(800, 920, 0);
  assert.equal(negative.keyboardOpen, false);
  assert.equal(negative.keyboardHeight, 0);
  assert.equal(negative.accessoryBottom, 0);

  const invalid = clampKeyboardInset(Number.NaN, 500, -10);
  assert.equal(invalid.keyboardOpen, false);
  assert.equal(invalid.keyboardHeight, 0);
});

test('computeSheetHeightPx respects half/full detents and open keyboard headroom', () => {
  const half = computeSheetHeightPx(844, 'half', 0);
  const full = computeSheetHeightPx(844, 'full', 0);
  assert.ok(half > 350 && half < full);
  assert.ok(full <= 844 - TUTTO_MOBILE_TOPBAR_H);

  // Keyboard shrinks available sheet height cleanly
  const withKb = computeSheetHeightPx(844, 'full', 320);
  assert.ok(withKb < full);
  assert.ok(withKb >= 220);
});

test('computeFitZoom and export helpers behave consistently', () => {
  // Fit a Letter page (816x1056) into a 390x700 phone canvas area
  const zPhone = computeFitZoom(390, 700, 816, 1056, { x: 24, y: 28 });
  assert.ok(zPhone > 0.35 && zPhone < 0.5, `unexpected phone fit zoom: ${zPhone}`);

  // Fit a Letter page into a foldable left canvas pane (538x756)
  const zFold = computeFitZoom(538, 756, 816, 1056, { x: 24, y: 28 });
  assert.ok(zFold > zPhone && zFold <= 0.75, `unexpected foldable fit zoom: ${zFold}`);

  // Transparency & filenames
  assert.equal(supportsTransparency('PNG'), true);
  assert.equal(supportsTransparency('WEBP'), true);
  assert.equal(supportsTransparency('SVG'), true);
  assert.equal(supportsTransparency('JPG'), false);
  assert.equal(supportsTransparency('PDF'), false);

  assert.equal(buildExportFilename('Sunday Supper flyer', 'PNG', 2), 'Sunday-Supper-flyer@2x.png');
  assert.equal(buildExportFilename('Sunday Supper flyer', 'JPG', 1), 'Sunday-Supper-flyer.jpg');
  assert.equal(buildExportFilename('Sunday Supper flyer', 'SVG', 3), 'Sunday-Supper-flyer.svg');
  assert.equal(buildExportFilename('   ', 'WEBP', 3), 'tutto-design@3x.webp');
});
