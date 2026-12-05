// Wording approved by the owner 2026-12-04; not yet legally reviewed. Mirrors docs/vigor/health-privacy-draft.md.
// Change CONSENT_VERSION whenever the consent text changes: people are then asked again.

export const CONSENT_VERSION = '2026-12-04';

export const MEDICAL_DISCLAIMER =
  'Plajah is not a medical device. It does not diagnose, treat, cure or prevent any condition. Heart rate and zones ' +
  'are general fitness guidance and can be wrong. Talk to a doctor before starting or changing exercise, especially ' +
  'if you are pregnant, have a heart, lung or blood pressure condition, or take medicine that affects heart rate. ' +
  'Stop and get medical help if you feel chest pain, faint, dizzy or unusually short of breath.';

export const CONSENT_POINTS = [
  'Plajah reads heart rate from the sensor you choose, only while you have it connected.',
  'Nothing is saved to your account until you choose to save a session. A saved session holds its time, class, average and peak heart rate, time in zones and a heart rate trace.',
  'Your records are private to your account. Other users, guardians and in-app admins cannot read them. Plajah operators with direct database access technically could.',
  'They are never used for ads, never sold, and never sent to an AI provider unless you separately turn that on in a future feature.',
  'You can export or delete them, or turn this off, at any time.',
];

export const SHARED_SCREEN_NOTE = 'Others near this screen can see it.';
