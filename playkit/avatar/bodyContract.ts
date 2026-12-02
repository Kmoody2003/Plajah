/**
 * bodyContract.ts — the Plajah body contract (version 1).
 *
 * Every base body a Plajah avatar can wear (the MakeHuman placeholder today, our own code-built body later) must meet
 * this contract. Clothes, hair, accessories, animations, the Apex driver and walker, the meeting camera rig and the
 * profile portrait only ever talk to the contract — never to a particular mesh — so a base body can be swapped
 * without touching any of them.
 *
 * The contract has five parts:
 *   1. CONVENTIONS — units, axes, rest pose.
 *   2. BONES       — the skeleton: VRM 1.0 humanoid names (so every body is a valid VRM) plus a root and twist bones.
 *   3. LANDMARKS   — named points on the body, measured from any mesh (bodyMeasure.ts). Clothes and hair are placed
 *                    and wrapped from these, never from vertex indices.
 *   4. SLIDERS     — the body-shape controls the Character Designer shows, with how each maps onto a base body.
 *   5. FACE        — the 52 ARKit channels (the rig builder's shapes), plus sockets where accessories attach.
 *
 * Pure data, no three.js: it runs in Node tests, the export pipeline and the browser alike.
 */

export const BODY_CONTRACT_VERSION = 1;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 1. Conventions
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const CONVENTIONS = {
  units: 'metres',
  up: '+Y',
  /** The body faces +Z (VRM 1.0 / glTF convention). */
  forward: '+Z',
  /** The character's own left side is +X. */
  left: '+X',
  /** Rest pose: arms straight out sideways, palms down, legs straight down, feet flat at y = 0. */
  restPose: 'T-pose',
  /** Height is sole to the top of the scalp; hair is not part of the body. */
  heightIncludesHair: false,
  /** Soles touch y = 0 and the body is centred over x = z = 0 at the hips. */
  origin: 'between the feet, on the ground',
} as const;

/** How far a limb may stray from the ideal rest pose and still pass (degrees). */
export const REST_TOLERANCE_DEG = 12;

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 2. Bones
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type Vec3 = [number, number, number];
export type Side = 'L' | 'R' | 'C';

export interface BoneSpec {
  name: string;
  parent: string | null;
  /** The VRM 1.0 humanoid bone this is (absent for Plajah-only bones such as root and twists). */
  vrm?: string;
  /** Required: a body without it fails the contract. Optional bones are used when present. */
  required: boolean;
  side: Side;
  /** Head position on the reference body (1.75 m, neutral build, T-pose). Used by tests, retarget defaults and as a
   *  fallback when a body's own bone is missing. */
  ref: Vec3;
}

const C = (name: string, parent: string | null, ref: Vec3, vrm: string | undefined = name, required = true): BoneSpec =>
  ({ name, parent, vrm, required, side: 'C', ref });

/** Left-side bones are written once; the right side is mirrored (x → −x, left → right). */
const LEFT: Array<[string, string, Vec3, boolean, boolean?]> = [
  // name, parent, ref, required, plajahOnly
  ['leftShoulder', 'upperChest', [0.03, 1.43, 0], true],
  ['leftUpperArm', 'leftShoulder', [0.18, 1.43, 0], true],
  ['leftLowerArm', 'leftUpperArm', [0.46, 1.43, 0], true],
  ['leftHand', 'leftLowerArm', [0.72, 1.43, 0], true],
  ['leftThumbMetacarpal', 'leftHand', [0.74, 1.42, 0.03], true],
  ['leftThumbProximal', 'leftThumbMetacarpal', [0.77, 1.41, 0.05], true],
  ['leftThumbDistal', 'leftThumbProximal', [0.80, 1.40, 0.06], true],
  ['leftIndexProximal', 'leftHand', [0.81, 1.43, 0.03], true],
  ['leftIndexIntermediate', 'leftIndexProximal', [0.85, 1.43, 0.03], true],
  ['leftIndexDistal', 'leftIndexIntermediate', [0.875, 1.43, 0.03], true],
  ['leftMiddleProximal', 'leftHand', [0.815, 1.43, 0.01], true],
  ['leftMiddleIntermediate', 'leftMiddleProximal', [0.86, 1.43, 0.01], true],
  ['leftMiddleDistal', 'leftMiddleIntermediate', [0.89, 1.43, 0.01], true],
  ['leftRingProximal', 'leftHand', [0.81, 1.43, -0.01], true],
  ['leftRingIntermediate', 'leftRingProximal', [0.85, 1.43, -0.01], true],
  ['leftRingDistal', 'leftRingIntermediate', [0.88, 1.43, -0.01], true],
  ['leftLittleProximal', 'leftHand', [0.80, 1.43, -0.03], true],
  ['leftLittleIntermediate', 'leftLittleProximal', [0.83, 1.43, -0.03], true],
  ['leftLittleDistal', 'leftLittleIntermediate', [0.855, 1.43, -0.03], true],
  ['leftUpperLeg', 'hips', [0.09, 0.93, 0], true],
  ['leftLowerLeg', 'leftUpperLeg', [0.09, 0.51, 0], true],
  ['leftFoot', 'leftLowerLeg', [0.09, 0.08, 0], true],
  ['leftToes', 'leftFoot', [0.09, 0.02, 0.13], true],
  ['leftEye', 'head', [0.032, 1.67, 0.08], true],
  // Plajah-only twist bones: spread the forearm / upper-arm / thigh twist so wrists and shoulders don't candy-wrap.
  ['leftUpperArmTwist', 'leftUpperArm', [0.32, 1.43, 0], false, true],
  ['leftLowerArmTwist', 'leftLowerArm', [0.59, 1.43, 0], false, true],
  ['leftUpperLegTwist', 'leftUpperLeg', [0.09, 0.72, 0], false, true],
];

const mirrorName = (n: string) => n.replace(/^left/, 'right');

export const BONES: BoneSpec[] = [
  C('root', null, [0, 0, 0], undefined),
  C('hips', 'root', [0, 0.98, 0]),
  C('spine', 'hips', [0, 1.08, 0]),
  C('chest', 'spine', [0, 1.20, 0]),
  C('upperChest', 'chest', [0, 1.32, 0]),
  C('neck', 'upperChest', [0, 1.48, 0]),
  C('head', 'neck', [0, 1.58, 0]),
  C('jaw', 'head', [0, 1.60, 0.03]),
  ...LEFT.flatMap(([name, parent, ref, required, plajahOnly]): BoneSpec[] => [
    { name, parent, vrm: plajahOnly ? undefined : name, required, side: 'L', ref },
    { name: mirrorName(name), parent: mirrorName(parent), vrm: plajahOnly ? undefined : mirrorName(name), required, side: 'R', ref: [-ref[0], ref[1], ref[2]] },
  ]),
];

export const BONE_BY_NAME: ReadonlyMap<string, BoneSpec> = new Map(BONES.map((b) => [b.name, b]));
export const REQUIRED_BONES = BONES.filter((b) => b.required).map((b) => b.name);

/** Bones whose skin counts as torso when slicing girths (arms and legs excluded). */
export const TORSO_BONES = ['hips', 'spine', 'chest', 'upperChest'] as const;
export const HEAD_BONES = ['head', 'jaw', 'leftEye', 'rightEye'] as const;
/** Every bone of a limb, from its root down (used to collect a limb's skin). */
export const limbBones = (root: string): string[] => {
  const out = [root];
  for (let i = 0; i < out.length; i++) for (const b of BONES) if (b.parent === out[i]) out.push(b.name);
  return out;
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 3. Landmarks
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * - joint:   a bone's head, or a point a fraction `t` of the way from that bone's head to `toward` (another bone's head).
 * - surface: the skin point furthest in direction `dir`, among vertices skinned mostly to `bones`. `band` keeps only
 *            vertices within ±band metres (measured along Y) of another landmark's height, so e.g. "waist front" is
 *            the front-most skin at waist height, not the belly's furthest point.
 */
export type LandmarkSpec =
  | { id: string; kind: 'joint'; bone: string; toward?: string; t?: number; side: Side }
  | { id: string; kind: 'surface'; bones: readonly string[]; dir: Vec3; band?: Band; side: Side };

/** Keep only skin within ±half metres of landmark `at`, measured along `axis` (default y: a horizontal slice). In the
 *  T-pose the arms run along x, so arm landmarks slice across x instead. */
export interface Band { at: string; half: number; axis?: 0 | 1 | 2 }

const J = (id: string, bone: string, side: Side, toward?: string, t?: number): LandmarkSpec => ({ id, kind: 'joint', bone, toward, t, side });
const S = (id: string, bones: readonly string[], dir: Vec3, side: Side, band?: Band): LandmarkSpec =>
  ({ id, kind: 'surface', bones, dir, band, side });

const LEFT_LANDMARKS: LandmarkSpec[] = [
  J('shoulderJointL', 'leftUpperArm', 'L'),
  S('acromionL', ['leftShoulder', 'leftUpperArm', 'upperChest'], [0, 1, 0], 'L', { at: 'shoulderJointL', half: 0.02, axis: 0 }),
  J('elbowL', 'leftLowerArm', 'L'),
  S('elbowBackL', ['leftUpperArm', 'leftLowerArm'], [0, 0, -1], 'L', { at: 'elbowL', half: 0.03, axis: 0 }),
  J('wristL', 'leftHand', 'L'),
  J('palmL', 'leftHand', 'L', 'leftMiddleProximal', 0.55),
  J('knuckleL', 'leftMiddleProximal', 'L'),
  S('handTipL', ['leftMiddleIntermediate', 'leftMiddleDistal', 'leftIndexDistal', 'leftRingDistal'], [1, 0, 0], 'L'),
  S('thumbTipL', ['leftThumbDistal'], [0.5, -0.2, 0.85], 'L'),
  J('hipJointL', 'leftUpperLeg', 'L'),
  S('hipSideL', [...TORSO_BONES, 'leftUpperLeg'], [1, 0, 0], 'L', { at: 'hipJointL', half: 0.05 }),
  J('kneeL', 'leftLowerLeg', 'L'),
  S('kneeFrontL', ['leftUpperLeg', 'leftLowerLeg'], [0, 0, 1], 'L', { at: 'kneeL', half: 0.03 }),
  J('ankleL', 'leftFoot', 'L'),
  J('ballL', 'leftToes', 'L'),
  S('heelL', ['leftFoot'], [0, -0.35, -1], 'L'),
  S('toeTipL', ['leftToes'], [0, 0, 1], 'L'),
  S('soleL', ['leftFoot', 'leftToes'], [0, -1, 0], 'L'),
  J('eyeL', 'leftEye', 'L'),
  S('earL', ['head'], [1, 0, 0], 'L', { at: 'eyeL', half: 0.03 }),
  S('chestSideL', [...TORSO_BONES], [1, 0, 0], 'L', { at: 'chestFront', half: 0.03 }),
  S('waistSideL', [...TORSO_BONES], [1, 0, 0], 'L', { at: 'waistFront', half: 0.02 }),
];

const mirrorLandmark = (l: LandmarkSpec): LandmarkSpec => {
  const id = l.id.replace(/L$/, 'R');
  const m = (n: string) => mirrorName(n).replace(/L$/, 'R');
  if (l.kind === 'joint') return { ...l, id, bone: mirrorName(l.bone), toward: l.toward && mirrorName(l.toward), side: 'R' };
  return {
    ...l, id, side: 'R', bones: l.bones.map(mirrorName), dir: [-l.dir[0], l.dir[1], l.dir[2]],
    band: l.band && { ...l.band, at: /L$/.test(l.band.at) ? m(l.band.at) : l.band.at },
  };
};

/** In dependency order: a landmark's band only refers to landmarks listed before it. */
export const LANDMARKS: LandmarkSpec[] = [
  // head
  S('crown', ['head'], [0, 1, 0], 'C'),
  S('noseTip', ['head'], [0, 0, 1], 'C'),
  S('headBack', ['head'], [0, 0, -1], 'C'),
  S('chin', ['head', 'jaw'], [0, -0.75, 0.66], 'C'),
  J('headBase', 'head', 'C'),
  J('neckBase', 'neck', 'C'),
  S('neckFront', ['neck'], [0, 0, 1], 'C', { at: 'neckBase', half: 0.03 }),
  // torso, front-to-back, top-to-bottom
  J('chestCentre', 'upperChest', 'C', 'neck', 0.15),
  S('chestFront', [...TORSO_BONES], [0, 0, 1], 'C', { at: 'chestCentre', half: 0.04 }),
  S('upperBack', [...TORSO_BONES], [0, 0, -1], 'C', { at: 'chestCentre', half: 0.04 }),
  J('waistCentre', 'spine', 'C', 'chest', 0.5),
  S('waistFront', [...TORSO_BONES], [0, 0, 1], 'C', { at: 'waistCentre', half: 0.02 }),
  S('waistBack', [...TORSO_BONES], [0, 0, -1], 'C', { at: 'waistCentre', half: 0.02 }),
  J('pelvisCentre', 'hips', 'C'),
  S('pelvisFront', ['hips'], [0, 0, 1], 'C', { at: 'pelvisCentre', half: 0.04 }),
  S('seatBack', ['hips', 'leftUpperLeg', 'rightUpperLeg'], [0, -0.25, -1], 'C'),
  S('crotch', ['hips'], [0, -1, 0], 'C'),
  // sides, mirrored
  ...LEFT_LANDMARKS.flatMap((l) => [l, mirrorLandmark(l)]),
];

export const LANDMARK_BY_ID: ReadonlyMap<string, LandmarkSpec> = new Map(LANDMARKS.map((l) => [l.id, l]));

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Measurements (computed from landmarks and girth slices — bodyMeasure.ts)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const MEASUREMENTS = [
  'height', 'shoulderWidth', 'chestGirth', 'waistGirth', 'hipGirth', 'neckGirth', 'inseam',
  'upperArmLength', 'forearmLength', 'armLength', 'thighLength', 'shinLength', 'footLength',
  'headHeight', 'headWidth', 'headDepth', 'eyeHeight', 'seatDepth',
] as const;
export type MeasurementId = (typeof MEASUREMENTS)[number];

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 4. Sliders
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface SliderSpec {
  id: string;
  label: string;
  min: number;
  max: number;
  default: number;
  /** How the slider reaches the current base body. `makehuman` names a MakeHuman modifier and how to convert. */
  makehuman?: { modifier: string; map: 'linear' | 'age' };
}

/** The base-body sliders. Detailed shape (face sculpt, limb girths) comes later as morphs on our own body. */
export const SLIDERS: SliderSpec[] = [
  { id: 'sex', label: 'Body type (feminine – masculine)', min: 0, max: 1, default: 0.5, makehuman: { modifier: 'macrodetails/Gender', map: 'linear' } },
  { id: 'age', label: 'Age (years)', min: 16, max: 90, default: 28, makehuman: { modifier: 'macrodetails/Age', map: 'age' } },
  { id: 'height', label: 'Height', min: 0, max: 1, default: 0.5, makehuman: { modifier: 'macrodetails-height/Height', map: 'linear' } },
  { id: 'mass', label: 'Weight', min: 0, max: 1, default: 0.5, makehuman: { modifier: 'macrodetails-universal/Weight', map: 'linear' } },
  { id: 'muscle', label: 'Muscle', min: 0, max: 1, default: 0.5, makehuman: { modifier: 'macrodetails-universal/Muscle', map: 'linear' } },
  { id: 'proportions', label: 'Proportions', min: 0, max: 1, default: 0.5, makehuman: { modifier: 'macrodetails-proportions/BodyProportions', map: 'linear' } },
  // Appearance blend: three weights the base body mixes for face and body shape; normalised to sum to 1.
  { id: 'blendA', label: 'Appearance blend A', min: 0, max: 1, default: 1 / 3, makehuman: { modifier: 'macrodetails/African', map: 'linear' } },
  { id: 'blendB', label: 'Appearance blend B', min: 0, max: 1, default: 1 / 3, makehuman: { modifier: 'macrodetails/Asian', map: 'linear' } },
  { id: 'blendC', label: 'Appearance blend C', min: 0, max: 1, default: 1 / 3, makehuman: { modifier: 'macrodetails/Caucasian', map: 'linear' } },
];

export type SliderValues = Partial<Record<string, number>>;

/** MakeHuman's age modifier: 0 = 1 year, 0.1875 = 11, 0.5 = 25, 1 = 90 (piecewise linear). */
export function ageToMakeHuman(years: number): number {
  const y = Math.max(1, Math.min(90, years));
  if (y <= 11) return ((y - 1) / 10) * 0.1875;
  if (y <= 25) return 0.1875 + ((y - 11) / 14) * (0.5 - 0.1875);
  return 0.5 + ((y - 25) / 65) * 0.5;
}

/** Slider values → MakeHuman modifier values (clamped, blends normalised). */
export function slidersToMakeHuman(values: SliderValues): Record<string, number> {
  const v = (s: SliderSpec) => Math.max(s.min, Math.min(s.max, values[s.id] ?? s.default));
  const out: Record<string, number> = {};
  const blends = SLIDERS.filter((s) => s.id.startsWith('blend'));
  const blendSum = blends.reduce((a, s) => a + v(s), 0) || 1;
  for (const s of SLIDERS) {
    if (!s.makehuman) continue;
    let x = v(s);
    if (s.id.startsWith('blend')) x /= blendSum;
    out[s.makehuman.modifier] = s.makehuman.map === 'age' ? ageToMakeHuman(x) : x;
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// 5. Face channels and sockets
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The 52 ARKit blendshapes. Gaze (eyeLook*) may be eye-bone rotation instead of morphs; tongueOut may be a mesh. */
export const FACE_CHANNELS = [
  'eyeBlinkLeft', 'eyeLookDownLeft', 'eyeLookInLeft', 'eyeLookOutLeft', 'eyeLookUpLeft', 'eyeSquintLeft', 'eyeWideLeft',
  'eyeBlinkRight', 'eyeLookDownRight', 'eyeLookInRight', 'eyeLookOutRight', 'eyeLookUpRight', 'eyeSquintRight', 'eyeWideRight',
  'jawForward', 'jawLeft', 'jawRight', 'jawOpen',
  'mouthClose', 'mouthFunnel', 'mouthPucker', 'mouthLeft', 'mouthRight',
  'mouthSmileLeft', 'mouthSmileRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthDimpleLeft', 'mouthDimpleRight',
  'mouthStretchLeft', 'mouthStretchRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper',
  'mouthPressLeft', 'mouthPressRight', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthUpperUpLeft', 'mouthUpperUpRight',
  'browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight',
  'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut',
] as const;
export type FaceChannel = (typeof FACE_CHANNELS)[number];
/** Channels that may be driven by eye bones or a separate tongue mesh rather than morphs on the face. */
export const FACE_CHANNELS_OPTIONAL_AS_MORPH: readonly FaceChannel[] = FACE_CHANNELS.filter((c) => c.startsWith('eyeLook') || c === 'tongueOut');

/** Where accessories, hats, glasses, bags and hands-on-things attach. Position = landmark + offset (metres, body axes). */
export interface SocketSpec { id: string; bone: string; landmark: string; offset: Vec3; use: string }
export const SOCKETS: SocketSpec[] = [
  { id: 'hat', bone: 'head', landmark: 'crown', offset: [0, 0, 0], use: 'hats, helmets, headwear' },
  { id: 'hair', bone: 'head', landmark: 'headBase', offset: [0, 0, 0], use: 'hair cards (wrapped to the scalp)' },
  { id: 'glasses', bone: 'head', landmark: 'noseTip', offset: [0, 0.035, -0.01], use: 'eyewear (bridge of the nose)' },
  { id: 'earL', bone: 'head', landmark: 'earL', offset: [0, -0.025, 0], use: 'earrings' },
  { id: 'earR', bone: 'head', landmark: 'earR', offset: [0, -0.025, 0], use: 'earrings' },
  { id: 'necklace', bone: 'upperChest', landmark: 'neckBase', offset: [0, 0, 0], use: 'necklaces, chains, scarves' },
  { id: 'backpack', bone: 'upperChest', landmark: 'upperBack', offset: [0, 0, 0], use: 'backpacks' },
  { id: 'shoulderBagL', bone: 'leftShoulder', landmark: 'acromionL', offset: [0, 0, 0], use: 'bag straps' },
  { id: 'shoulderBagR', bone: 'rightShoulder', landmark: 'acromionR', offset: [0, 0, 0], use: 'bag straps' },
  { id: 'belt', bone: 'hips', landmark: 'waistFront', offset: [0, 0, 0], use: 'belt buckles' },
  { id: 'watchL', bone: 'leftLowerArm', landmark: 'wristL', offset: [-0.02, 0, 0], use: 'watches, bracelets' },
  { id: 'watchR', bone: 'rightLowerArm', landmark: 'wristR', offset: [0.02, 0, 0], use: 'watches, bracelets' },
  { id: 'gripL', bone: 'leftHand', landmark: 'palmL', offset: [0, -0.02, 0], use: 'steering wheel, handlebars, held props' },
  { id: 'gripR', bone: 'rightHand', landmark: 'palmR', offset: [0, -0.02, 0], use: 'steering wheel, handlebars, held props' },
  { id: 'seat', bone: 'hips', landmark: 'seatBack', offset: [0, 0, 0], use: 'where the body meets a car seat' },
];

/** What every contract body carries in its glTF root node `extras.plajahBody`. */
export interface PlajahBodyExtras {
  contract: number;
  /** Where the base mesh came from ('makehuman' placeholder, 'plajah' our own). */
  source: string;
  sliders: SliderValues;
  landmarks: Record<string, Vec3>;
  measurements: Partial<Record<MeasurementId, number>>;
  faceChannels: string[];
}
