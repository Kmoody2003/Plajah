import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeAdaptiveFov,
  getActiveInputMode,
  installInputModeDetector,
} from '../playkit/platform/mobileStandard';
import {
  canUseCustomControllerScheme,
  resolveControllerSchemePolicy,
} from '../playkit/platform/plajahTouchController';

test('developer tier policy enforces Plajah Standard Xbox controller unless Pro tier is active', () => {
  assert.equal(canUseCustomControllerScheme('standard'), false);
  assert.equal(canUseCustomControllerScheme(undefined), false);
  assert.equal(canUseCustomControllerScheme('pro'), true);

  const stdDefault = resolveControllerSchemePolicy('standard');
  assert.equal(stdDefault.effectiveTier, 'standard');
  assert.equal(stdDefault.customAllowed, false);
  assert.equal(stdDefault.appliedSchemeId, 'plajah-xbox-standard');
  assert.equal(stdDefault.rejectedCustomSchemeId, undefined);

  const stdBlockedCustom = resolveControllerSchemePolicy('standard', {
    id: 'indie-bespoke-pad',
    label: 'Indie Custom Layout',
  });
  assert.equal(stdBlockedCustom.effectiveTier, 'standard');
  assert.equal(stdBlockedCustom.customAllowed, false);
  assert.equal(stdBlockedCustom.appliedSchemeId, 'plajah-xbox-standard');
  assert.equal(stdBlockedCustom.rejectedCustomSchemeId, 'indie-bespoke-pad');

  const proAllowedCustom = resolveControllerSchemePolicy('pro', {
    id: 'pro-studio-pad',
    label: 'Pro Custom Layout',
  });
  assert.equal(proAllowedCustom.effectiveTier, 'pro');
  assert.equal(proAllowedCustom.customAllowed, true);
  assert.equal(proAllowedCustom.appliedSchemeId, 'pro-studio-pad');
  assert.equal(proAllowedCustom.rejectedCustomSchemeId, undefined);
});

test('computeAdaptiveFov preserves landscape FOV and smoothly widens portrait FOV within cap', () => {
  assert.equal(computeAdaptiveFov(54, 16 / 9, 80), 54);
  assert.equal(computeAdaptiveFov(46, 1.0, 76), 46);

  // Typical vertical smartphone aspect (390 / 844 ≈ 0.462)
  const eraPortrait = computeAdaptiveFov(46, 390 / 844, 76);
  assert.ok(eraPortrait > 66 && eraPortrait <= 76, `expected portrait Era Clash FOV in (66, 76], got ${eraPortrait}`);

  const apexPortrait = computeAdaptiveFov(54, 390 / 844, 80);
  assert.ok(apexPortrait > 74 && apexPortrait <= 80, `expected portrait Apex FOV in (74, 80], got ${apexPortrait}`);

  // Very narrow split-screen portrait stays safely capped
  const capped = computeAdaptiveFov(60, 0.25, 78);
  assert.equal(capped, 78);
});

test('installInputModeDetector switches cleanly between touch, kbm, and gamepad modes', () => {
  const seen: string[] = [];
  const detector = installInputModeDetector({ initialMode: 'touch' });
  const off = detector.onChange((m) => seen.push(m));
  assert.equal(detector.mode, 'touch');
  assert.equal(getActiveInputMode(), 'touch');

  detector.setMode('kbm');
  assert.equal(detector.mode, 'kbm');
  assert.equal(getActiveInputMode(), 'kbm');

  detector.setMode('gamepad');
  assert.equal(detector.mode, 'gamepad');
  assert.equal(getActiveInputMode(), 'gamepad');

  detector.setMode('touch');
  assert.equal(detector.mode, 'touch');
  assert.deepEqual(seen, ['kbm', 'gamepad', 'touch']);

  off();
  detector.dispose();
});
