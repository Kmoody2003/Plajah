/**
 * sculpt.ts — face and body sculpt channels: MakeHuman's CC0 detail targets (data/targets/<cat>/<name>.target.gz),
 * baked into the kit body as blend shapes `sculpt_<id>_min` / `sculpt_<id>_max` by scripts/avatar/mh_export.py.
 * A channel's value runs −1 (the "decr" target) … 0 … +1 (the "incr" target). Left/right pairs move together.
 *
 * The same list drives the export (via sculpt.json written by makeShapeKit.ts), the Character Designer's Face and
 * Shape panels, and the reference fitter.
 */
export interface SculptChannel {
  id: string;
  label: string;
  group: 'Head' | 'Forehead & brows' | 'Eyes' | 'Nose' | 'Mouth' | 'Cheeks & jaw' | 'Ears' | 'Neck' | 'Torso' | 'Arms & legs';
  /** targets at −1 and +1 (category/name, without .target.gz); several = applied together (left + right) */
  min: string[];
  max: string[];
  /** true: used by the face fitter */
  face?: boolean;
}

const lr = (cat: string, stem: string, a: string, b: string): [string[], string[]] =>
  [[`${cat}/l-${stem}-${a}`, `${cat}/r-${stem}-${a}`], [`${cat}/l-${stem}-${b}`, `${cat}/r-${stem}-${b}`]];
const one = (cat: string, stem: string, a: string, b: string): [string[], string[]] => [[`${cat}/${stem}-${a}`], [`${cat}/${stem}-${b}`]];
const C = (id: string, label: string, group: SculptChannel['group'], [min, max]: [string[], string[]], face = true): SculptChannel => ({ id, label, group, min, max, face });

export const SCULPT: SculptChannel[] = [
  C('headWidth', 'Head width', 'Head', one('head', 'head-scale-horiz', 'decr', 'incr')),
  C('headHeight', 'Head height', 'Head', one('head', 'head-scale-vert', 'decr', 'incr')),
  C('headDepth', 'Head depth', 'Head', one('head', 'head-scale-depth', 'decr', 'incr')),
  C('headFat', 'Face fullness', 'Head', one('head', 'head-fat', 'decr', 'incr')),
  C('headRound', 'Round ↔ square', 'Head', [['head/head-round'], ['head/head-square']]),
  C('headOval', 'Oval ↔ triangular', 'Head', [['head/head-oval'], ['head/head-triangular']]),
  C('foreheadHeight', 'Forehead height', 'Forehead & brows', one('forehead', 'forehead-scale-vert', 'decr', 'incr')),
  C('foreheadSlope', 'Forehead slope', 'Forehead & brows', [['forehead/forehead-trans-backward'], ['forehead/forehead-trans-forward']]),
  C('browHeight', 'Brow height', 'Forehead & brows', [['eyebrows/eyebrows-trans-down'], ['eyebrows/eyebrows-trans-up']]),
  C('browAngle', 'Brow angle', 'Forehead & brows', [['eyebrows/eyebrows-angle-down'], ['eyebrows/eyebrows-angle-up']]),
  C('browRidge', 'Brow ridge', 'Forehead & brows', [['eyebrows/eyebrows-trans-backward'], ['eyebrows/eyebrows-trans-forward']]),
  C('eyeSize', 'Eye size', 'Eyes', lr('eyes', 'eye-scale', 'decr', 'incr')),
  C('eyeHeight', 'Eye height', 'Eyes', lr('eyes', 'eye-trans', 'down', 'up')),
  C('eyeSpacing', 'Eye spacing', 'Eyes', lr('eyes', 'eye-trans', 'in', 'out')),
  C('eyeOpen', 'Eye opening', 'Eyes', lr('eyes', 'eye-height2', 'decr', 'incr')),
  C('eyeTilt', 'Eye tilt', 'Eyes', lr('eyes', 'eye-corner2', 'down', 'up')),
  C('eyeFold', 'Eye fold (epicanthus)', 'Eyes', lr('eyes', 'eye-epicanthus', 'in', 'out')),
  C('eyeBags', 'Under-eye bags', 'Eyes', lr('eyes', 'eye-bag', 'decr', 'incr')),
  C('noseWidth', 'Nose width', 'Nose', one('nose', 'nose-scale-horiz', 'decr', 'incr')),
  C('noseLength', 'Nose length', 'Nose', one('nose', 'nose-scale-vert', 'decr', 'incr')),
  C('noseDepth', 'Nose projection', 'Nose', one('nose', 'nose-scale-depth', 'decr', 'incr')),
  C('noseBridge', 'Bridge width', 'Nose', one('nose', 'nose-width1', 'decr', 'incr')),
  C('noseNostrils', 'Nostril width', 'Nose', one('nose', 'nose-nostrils-width', 'decr', 'incr')),
  C('noseTip', 'Tip up / down', 'Nose', [['nose/nose-point-down'], ['nose/nose-point-up']]),
  C('noseHump', 'Hump', 'Nose', one('nose', 'nose-hump', 'decr', 'incr')),
  C('noseHeight', 'Nose position', 'Nose', [['nose/nose-trans-down'], ['nose/nose-trans-up']]),
  C('mouthWidth', 'Mouth width', 'Mouth', one('mouth', 'mouth-scale-horiz', 'decr', 'incr')),
  C('mouthHeight', 'Mouth position', 'Mouth', [['mouth/mouth-trans-down'], ['mouth/mouth-trans-up']]),
  C('lipUpper', 'Upper lip fullness', 'Mouth', one('mouth', 'mouth-upperlip-volume', 'decr', 'incr')),
  C('lipLower', 'Lower lip fullness', 'Mouth', one('mouth', 'mouth-lowerlip-volume', 'decr', 'incr')),
  C('mouthCorners', 'Mouth corners', 'Mouth', [['mouth/mouth-angles-down'], ['mouth/mouth-angles-up']]),
  C('cupidsBow', "Cupid's bow", 'Mouth', one('mouth', 'mouth-cupidsbow', 'decr', 'incr')),
  C('cheekBones', 'Cheekbones', 'Cheeks & jaw', lr('cheek', 'cheek-bones', 'decr', 'incr')),
  C('cheekFull', 'Cheek fullness', 'Cheeks & jaw', lr('cheek', 'cheek-volume', 'decr', 'incr')),
  C('jawWidth', 'Jaw width', 'Cheeks & jaw', one('chin', 'chin-bones', 'decr', 'incr')),
  C('chinWidth', 'Chin width', 'Cheeks & jaw', one('chin', 'chin-width', 'decr', 'incr')),
  C('chinHeight', 'Chin height', 'Cheeks & jaw', one('chin', 'chin-height', 'decr', 'incr')),
  C('chinProject', 'Chin projection', 'Cheeks & jaw', one('chin', 'chin-prominent', 'decr', 'incr')),
  C('jawDrop', 'Jaw length', 'Cheeks & jaw', one('chin', 'chin-jaw-drop', 'decr', 'incr')),
  C('earSize', 'Ear size', 'Ears', lr('ears', 'ear-scale', 'decr', 'incr')),
  C('earOut', 'Ears out', 'Ears', lr('ears', 'ear-wing', 'decr', 'incr')),
  C('neckWidth', 'Neck width', 'Neck', one('neck', 'neck-scale-horiz', 'decr', 'incr'), false),
  C('neckLength', 'Neck length', 'Neck', one('neck', 'neck-scale-vert', 'decr', 'incr'), false),
  C('shoulders', 'Shoulder width', 'Torso', one('torso', 'measure-shoulder-dist', 'decr', 'incr'), false),
  C('chest', 'Chest', 'Torso', one('torso', 'measure-bust-circ', 'decr', 'incr'), false),
  C('waist', 'Waist', 'Torso', one('torso', 'measure-waist-circ', 'decr', 'incr'), false),
  C('hips', 'Hips', 'Torso', one('torso', 'measure-hips-circ', 'decr', 'incr'), false),
  C('vShape', 'V-shape', 'Torso', one('torso', 'torso-vshape', 'decr', 'incr'), false),
  C('belly', 'Belly', 'Torso', one('stomach', 'stomach-pregnant', 'decr', 'incr'), false),
  C('glutes', 'Glutes', 'Torso', one('buttocks', 'buttocks-volume', 'decr', 'incr'), false),
  C('upperArms', 'Upper arms', 'Arms & legs', lr('arms', 'upperarm-scale-horiz', 'decr', 'incr'), false),
  C('thighs', 'Thighs', 'Arms & legs', lr('legs', 'upperleg-scale-horiz', 'decr', 'incr'), false),
  C('calves', 'Calves', 'Arms & legs', lr('legs', 'lowerleg-scale-horiz', 'decr', 'incr'), false),
];

export const SCULPT_BY_ID = new Map(SCULPT.map((c) => [c.id, c]));

/** Blend-shape weights for sculpt values (−2…2; UI face sliders run −1.6…1.6 for crisp real-time sculpting). */
export function sculptWeights(values: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of SCULPT) {
    const v = Math.max(-2, Math.min(2, values?.[c.id] ?? 0));
    out[`sculpt_${c.id}_min`] = v < 0 ? -v : 0;
    out[`sculpt_${c.id}_max`] = v > 0 ? v : 0;
  }
  return out;
}
