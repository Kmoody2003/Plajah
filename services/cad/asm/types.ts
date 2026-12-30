// What an assembly is: the shapes it uses, the parts placed from them, and the joints between the parts.
// Lengths are millimetres, angles radians, z up. Saved files hold exactly this.

import type { Pose, V3 } from './math';

/** A place on a part where another part can meet it. z looks away from the part. */
export interface Point { id?: string; name: string; kind: 'hole' | 'shaft' | 'face'; p: V3; z: V3; x?: V3; d?: number }
export interface Body { name: string; color: string; positions: Float32Array; indices: Uint32Array }
/** One shape, however many times it is used. */
export type Shape = { kind: 'lib'; part: string; params: Record<string, number | string> } | { kind: 'mesh'; bodies: Body[] };
export interface PartDef { id: string; name: string; shape: Shape; /** What it is made of, for its mass. */ material?: string }
export interface Item { id: string; def: string; name: string; pose: Pose; /** Held still: everything else moves around it. */ held?: boolean; hidden?: boolean }

export type JointKind = 'fixed' | 'hinge' | 'slider' | 'cylinder' | 'ball' | 'flat';
export interface End { item: string; point: Point }
export interface Joint {
  id: string; name: string; kind: JointKind; a: End; b: End;
  /** The two points normally face each other. This makes them look the same way instead. */
  flip?: boolean;
  /** Now: the turn about a's z and the distance along it. For a fixed joint, or the distance of a hinge or a flat joint, this is the setting. */
  turn: number; gap: number;
  /** How far it may turn or slide. A ball joint uses maxTurn as the most it may lean. */
  minTurn?: number; maxTurn?: number; minGap?: number; maxGap?: number;
}
export type LinkKind = 'gear' | 'belt' | 'rack' | 'screw';
/** One joint drives another: value of b = offset + ratio x turn of a. */
export interface Link { id: string; name: string; kind: LinkKind; a: string; b: string; /** What moves in b. */ moves: 'turn' | 'gap'; ratio: number; offset: number }
/** Something pushing on a part: newtons, kilograms or newton metres. */
export interface Load { id: string; item: string; point: Point; kind: 'force' | 'weight' | 'twist'; size: number; way: 'down' | 'up' | 'left' | 'right' | 'front' | 'back' | 'in' | 'out' }
export const LOADS: Array<Load['kind']> = ['force', 'weight', 'twist'];
export const WAYS: Array<[Load['way'], string]> = [['down', 'Down'], ['up', 'Up'], ['in', 'Into it'], ['out', 'Out of it'], ['left', 'Left'], ['right', 'Right'], ['front', 'Forwards'], ['back', 'Backwards']];
export interface Assembly { app: 'plajah-assembly'; v: 1; name: string; defs: PartDef[]; items: Item[]; joints: Joint[]; links: Link[]; /** For the strength check. */ loads?: Load[]; /** Count what the parts weigh. */ own?: boolean; /** Strength class of the screws. */ grade?: string }

export const JOINTS: Array<{ kind: JointKind; name: string; about: string; turns: boolean; slides: boolean }> = [
  { kind: 'fixed', name: 'Fixed', about: 'Holds the two parts together. Nothing moves.', turns: false, slides: false },
  { kind: 'hinge', name: 'Hinge', about: 'Turns, like a door or a wheel on an axle.', turns: true, slides: false },
  { kind: 'slider', name: 'Slider', about: 'Slides in a straight line, like a drawer.', turns: false, slides: true },
  { kind: 'cylinder', name: 'Turn and slide', about: 'Turns and slides, like a rod in a plain hole.', turns: true, slides: true },
  { kind: 'ball', name: 'Ball', about: 'Leans and turns every way about one point.', turns: false, slides: false },
  { kind: 'flat', name: 'Flat on flat', about: 'Slides and turns on a flat face.', turns: false, slides: false },
];
