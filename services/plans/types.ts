// The shared shapes of a project review: sheets read from a set of drawings and documents, the facts found on them,
// and the things worth a second look. Every fact and finding says which sheet it came from and where on it.
import type { CadModel } from '../cad/model';

/** Sheet positions are in points (1/72 inch of paper) from the top-left corner, y down. */
export type Box = [x: number, y: number, w: number, h: number];
export interface Word { t: string; x: number; y: number; w: number; h: number; /** degrees clockwise the words are turned */ turn?: number; /** 0 to 1, when read from a picture */ sure?: number }
/** A drawn line on the sheet, with its weight in points. */
export type Stroke = [x1: number, y1: number, x2: number, y2: number, weight?: number];
export type SheetKind = 'drawing' | 'schedule' | 'spec' | 'survey' | 'report' | 'notes' | 'model';
/** The letter that starts a sheet number, in the order a US set is bound. */
export type Discipline = 'general' | 'survey' | 'civil' | 'landscape' | 'demolition' | 'architecture' | 'interiors' | 'structure' | 'fire' | 'plumbing' | 'mechanical' | 'electrical' | 'telecom' | 'product' | 'electronics' | 'other';
export type ViewKind = 'plan' | 'site plan' | 'elevation' | 'section' | 'detail' | 'schedule' | 'roof plan' | 'ceiling plan' | 'foundation plan' | 'framing plan' | 'grading plan' | 'schematic' | 'part' | 'cover' | 'notes';
export interface ScaleNote { label: string; /** real size over paper size: 48 for 1/4 inch to the foot */ ratio: number; at: Box }
export interface PlanSheet {
  id: string; /** The file it came from, and its page. */ file: string; page: number; kind: SheetKind; paper: [w: number, h: number];
  number?: string; title?: string; discipline: Discipline; views: ViewKind[]; scales: ScaleNote[]; revision?: string; date?: string; project?: string;
  words: Word[]; strokes?: Stroke[]; /** Text in reading order, for documents and search. */ text: string;
  /** How the words were got: from the file itself, or read off a picture. */ how: 'file' | 'picture' | 'none';
}
export interface Where { sheet: string; box?: Box; /** the words it rests on, as printed */ words?: string }
/** stop: this will not work as drawn. look: someone should decide. note: worth knowing. ok: checked, and it agrees. */
export type Level = 'stop' | 'look' | 'note' | 'ok';
export type Topic = 'set' | 'references' | 'dimensions' | 'heights' | 'schedules' | 'clash' | 'site' | 'water' | 'snow' | 'structure' | 'access' | 'safety' | 'energy' | 'cost' | 'documents';
export interface Issue {
  id: string; topic: Topic; level: Level; /** One plain line. */ title: string; /** What was found, with the numbers. */ says: string;
  /** Why it matters, for someone who does not do this for a living. */ why: string; /** What could be done about it. */ fix?: string;
  where: Where[]; /** The published rule or method, named with its section. */ rule?: string; /** What had to be assumed. */ assumed?: string[];
}
/** A value with the place it was read from; `given` when a person typed it, `assumed` when nobody has said. */
export interface Fact<T = number> { value: T; from: Where | 'given' | 'assumed' }

/** Site and building facts the checks and simulations share. Metres, x east, y north, z up, unless a name says otherwise. */
export interface SitePoint { x: number; y: number; z: number; code?: string; from?: Where }
export interface Site { points: SitePoint[]; /** Heights joined along a line, such as a contour, wall or kerb. */ lines: Array<{ pts: Array<[number, number, number]>; code?: string }>; boundary?: Array<[number, number]>; /** Outside edge of the building at the ground. */ building?: Array<[number, number]>; /** Finished ground floor height. */ floor?: Fact; units?: string; datum?: string }
export interface Climate { /** mm an hour, the storm to design for */ rain: Fact; /** kPa on the ground */ snow: Fact; /** m/s, 3-second gust */ wind: Fact; /** outside winter design temperature, °C */ cold: Fact; /** heating degree days, °C, base 18 */ heating?: Fact; place?: string }
export interface Roof { planes: Array<{ pts: Array<[number, number, number]>; name?: string }>; }
export interface ProjectFacts { site?: Site; climate: Climate; model?: CadModel; roof?: Roof; storeys?: number; use?: string }
export interface Project { v: 1; id: string; name: string; sheets: PlanSheet[]; facts: ProjectFacts; issues: Issue[]; /** Issues a person has settled, with what they said. */ settled: Record<string, { say: string; by: string; at: number }> }
