// How fast the car should FEEL at a speed: one curve that every speed cue reads (the post-effect blur and edge, the camera's field of view,
// distance, height and pull, the shake, the wind and road roar). Built around road speeds in mph, the way Kenne drives it: the cues start at
// ~20 mph, are well under way by 65-75 mph (a highway should feel fast), and past ~100 mph a "danger" layer adds more (it should feel too fast).
//
// The old cues ran on (speed - 18) / 62 with the speed in m/s but named "kmh": they only started at 40 mph and were full at 179 mph, so at
// 65-75 mph the blur was ~20% and the field of view had barely moved. That is the "feels like half the speed" of 12-02.
//
// 12-13 ("70 and 80 mph feels like 30"), measured with scripts/apex-speed-model.ts and scripts/apex-speed-feel.mjs:
//  - the field-of-view curve was right and stays (a wider view puts nearer road at the screen's edges, which streams faster); on top of it a
//    kick on acceleration now reads as being pulled forward.
//  - the camera was nailed to the car: no pull back on the throttle, no push in on the brakes, so the car never moved in the frame.
//  - the shake was 3 mm of camera travel at 70 mph, under a pixel. It is now an angle, in pixels you can see, from ~45 mph.
//  - the look point ran further out with speed, flattening the view and raising the horizon (less road on screen at speed). It now stays put
//    and drops a little, so more road streams past as the speed builds.
//  - below 20 fps the physics clamped each frame to 0.05 s, so the world ran in slow motion while the speedo read true (fixed in region.ts by
//    stepping the player's car in <= 0.05 s pieces).
//
// 12-16 ("60 should feel fast, 80 really fast, past 100 it should feel dangerous"): the main cue now starts at 15 mph and is ~0.7 at 60,
// ~0.85 at 80 and full by ~103 mph; the danger layer starts at 78 mph (was 95) and is full by 138 (was 170), with a wider danger view, a
// harder danger shake and a brighter edge streak. ?speedfeel=classic still gives the 12-13 rig.
//
// Every number lives in SPEED_VIEWS, one row per camera view: tune there (tests in games/apex/tests/speedFeel.test.ts).

export const MPH = 2.23694;

/** the camera views, in the order of the C key: near chase, far chase, hood, dash, driver's eyes, front bumper */
export const VIEW_NAMES = ['Chase', 'Far chase', 'Hood', 'Dash', 'Driver', 'Bumper'] as const;
export const VIEW_COUNT = VIEW_NAMES.length;

/** the sense-of-speed settings of one camera view */
export interface SpeedViewTune {
  /** vertical field of view standing still, degrees */
  fov0: number;
  /** degrees added by the main cue (fx, full at ~125 mph) and by the danger layer (full at 170 mph) */
  fovFx: number;
  fovDanger: number;
  /** degrees added per g of forward acceleration (a transient kick while the car pulls; nothing at a steady cruise) */
  fovKick: number;
  /** chase rigs: how much the camera tucks in (distance) and drops (height) at full fx, and again at full danger, as fractions */
  distTuck: number;
  hTuck: number;
  dangerTuck: number;
  /** chase rigs: metres the camera falls back per g of acceleration, and comes in per g of braking (the car moves in the frame) */
  pullAccel: number;
  pullBrake: number;
  /** chase rigs: where the camera aims, metres ahead of the car and height over its base; at full fx the aim drops by aimDrop */
  aheadM: number;
  /** metres the aim runs further out at full fx (0 now; the 12-13 rig ran 12 m further, flattening the view) */
  aheadFx: number;
  aimH: number;
  aimDrop: number;
  /** shake, degrees of camera rotation: the road (from ~45 mph, full at fx 1) and the danger layer on top */
  shakeDeg: number;
  shakeDangerDeg: number;
  /** motion blur: the open-shutter fraction of a 60 Hz frame standing and added at full fx (0.5 = a 180-degree film shutter) */
  shutter0: number;
  shutterFx: number;
  /** the vanishing-point streak at the screen edges at full fx (uv offset) */
  streak: number;
}

const CHASE: SpeedViewTune = {
  fov0: 54, fovFx: 21, fovDanger: 13, fovKick: 6,
  distTuck: 0.15, hTuck: 0.24, dangerTuck: 0.12,
  pullAccel: 0.9, pullBrake: 0.55,
  aheadM: 15, aheadFx: 0, aimH: 1.3, aimDrop: 0.45,
  shakeDeg: 0.22, shakeDangerDeg: 0.5,
  shutter0: 0.18, shutterFx: 0.44, streak: 0.046,
};
const TUNED: readonly SpeedViewTune[] = [
  CHASE,
  { ...CHASE, hTuck: 0.2, pullAccel: 1.1, pullBrake: 0.7, aimH: 1.45, aimDrop: 0.4 },
  // the views fixed to the body: no rig to tuck or pull, the kick and the shake do the work (the hood and bumper ride the suspension)
  { ...CHASE, fov0: 66, fovFx: 13, fovDanger: 9, fovKick: 4, distTuck: 0, hTuck: 0, dangerTuck: 0, pullAccel: 0, pullBrake: 0, shakeDeg: 0.14, shakeDangerDeg: 0.48 },
  { ...CHASE, fov0: 74, fovFx: 13, fovDanger: 8, fovKick: 4, distTuck: 0, hTuck: 0, dangerTuck: 0, pullAccel: 0, pullBrake: 0, shakeDeg: 0.11, shakeDangerDeg: 0.4 },
  { ...CHASE, fov0: 78, fovFx: 13, fovDanger: 8, fovKick: 4, distTuck: 0, hTuck: 0, dangerTuck: 0, pullAccel: 0, pullBrake: 0, shakeDeg: 0.11, shakeDangerDeg: 0.4 },
  // low and right on the road: the fastest-looking view, so it needs the least help
  { ...CHASE, fov0: 62, fovFx: 13, fovDanger: 8, fovKick: 3, distTuck: 0, hTuck: 0, dangerTuck: 0, pullAccel: 0, pullBrake: 0, shakeDeg: 0.17, shakeDangerDeg: 0.55, shutterFx: 0.38 },
];
// the 12-13 rig, for A/B in the game: ?speedfeel=classic (or localStorage apex.speedfeel = 'classic'). No pull or kick, the aim running out
// with speed, the old ~3 mm shake (here as the matching angle), the old blur, streak and wind, and no physics substeps under 20 fps.
const CLASSIC_CHASE: SpeedViewTune = {
  ...CHASE, fovKick: 0, distTuck: 0.14, hTuck: 0.18, dangerTuck: 0.08, pullAccel: 0, pullBrake: 0, aheadM: 15, aheadFx: 12, aimDrop: 0,
  shakeDeg: 0.06, shakeDangerDeg: 0.52, shutter0: 0.18, shutterFx: 0.32, streak: 0.026,
};
const CLASSIC: readonly SpeedViewTune[] = [
  CLASSIC_CHASE, { ...CLASSIC_CHASE, aimH: 1.45 },
  ...[66, 74, 78, 62].map((fov0) => ({ ...CLASSIC_CHASE, fov0, fovFx: 12, fovDanger: 6, distTuck: 0, hTuck: 0, dangerTuck: 0, aheadFx: 0, shakeDeg: 0, shakeDangerDeg: 0 })),
];
export const SPEED_FEEL_CLASSIC: boolean = (() => {
  try { return (new URLSearchParams(location.search).get('speedfeel') ?? localStorage.getItem('apex.speedfeel')) === 'classic'; } catch { return false; }
})();
export const SPEED_VIEWS: readonly SpeedViewTune[] = SPEED_FEEL_CLASSIC ? CLASSIC : TUNED;
export function speedView(view: number): SpeedViewTune { return SPEED_VIEWS[view] ?? SPEED_VIEWS[0]; }

export interface SpeedFeel {
  /** 0..1, the main cue strength (post-effect speed blur, peripheral edge) */
  fx: number;
  /** 0..1, the "too fast" layer above ~100 mph */
  danger: number;
  /** the view's vertical field of view at a steady speed, degrees (region.ts adds the acceleration kick) */
  fov: number;
  /** multipliers on the chase camera's distance and height (it tucks in and drops toward the road at speed) */
  camDist: number;
  camH: number;
  /** camera shake, degrees of rotation */
  shakeDeg: number;
  /** motion-blur shutter fraction and edge streak for the post stage */
  motion: number;
  streak: number;
  /** wind gain 0..1, and the tyre/road roar 0..1 (it comes in earlier than the wind) */
  wind: number;
  roar: number;
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const smooth = (x: number): number => { const t = clamp01(x); return t * t * (3 - 2 * t); };

/** the widest lens a view reaches, in degrees: flat out and on the throttle */
export function widestLens(view = 0): number { const v = speedView(view); return v.fov0 + v.fovFx + v.fovDanger + v.fovKick; }

/** the feel at `mps` metres per second in camera view `view` (0 chase .. 5 bumper; see VIEW_NAMES) */
export function speedFeel(mps: number, view = 0): SpeedFeel {
  const v = speedView(view);
  const mph = Math.abs(mps) * MPH;
  // fx: 0 at 15 mph, ~0.68 at 60 mph, ~0.85 at 80 mph, 1 at ~103 mph (an ease-out, so the 30-80 mph range carries the most change)
  // (classic: the 12-13 curve, 20 -> 125 mph, danger 95 -> 170)
  const fx = SPEED_FEEL_CLASSIC ? clamp01(Math.pow(clamp01((mph - 20) / 105), 0.7)) : clamp01(Math.pow(clamp01((mph - 15) / 88), 0.62));
  const danger = SPEED_FEEL_CLASSIC ? smooth((mph - 95) / 75) : smooth((mph - 78) / 60);   // builds from 78 mph, full by 138 mph
  return {
    fx,
    danger,
    fov: v.fov0 + v.fovFx * fx + v.fovDanger * danger,
    camDist: 1 - v.distTuck * fx - v.dangerTuck * 0.75 * danger,
    camH: 1 - v.hTuck * fx - v.dangerTuck * danger,
    shakeDeg: v.shakeDeg * smooth((mph - (SPEED_FEEL_CLASSIC ? 45 : 35)) / 50) + v.shakeDangerDeg * danger,
    motion: v.shutter0 + v.shutterFx * fx,
    streak: v.streak * fx,
    // (classic: the old wind curve scaled to the old 0.085 gain, and no road roar)
    wind: SPEED_FEEL_CLASSIC ? clamp01(Math.pow(mph / 140, 2)) * 0.77 : clamp01(Math.pow(mph / 115, 1.6)),
    roar: SPEED_FEEL_CLASSIC ? 0 : clamp01(Math.pow(mph / 85, 1.25)),
  };
}
