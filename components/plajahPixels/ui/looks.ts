// Every look Pixels can play, as one list with plain kinds, so one wall and one search cover all of them.
import { SHADER_LIBRARY, type ShaderLibraryEntry } from '../components/ShaderPanel';
import { SCENE_CATALOG } from '../engine/sceneCatalog';
import { VisualizerMode } from '../types';
import type { LibrarySource } from './LibraryRail';
import type { LookState } from './LookPicture';

export type Kind = 'Landscapes' | 'Colour' | 'Stage lights' | 'Space' | 'Art' | 'Motion' | 'Classic' | 'Milkdrop';
export const KINDS: Kind[] = ['Landscapes', 'Colour', 'Stage lights', 'Space', 'Art', 'Motion', 'Classic', 'Milkdrop'];
export interface LookItem { id: string; name: string; kind: Kind; find: string; source: LibrarySource; work?: ShaderLibraryEntry }

const of = (name: string, kind: Kind, id: string, source: LibrarySource, more: string, work?: ShaderLibraryEntry): LookItem => ({ id, name, kind, source, work, find: `${name} ${kind} ${more}`.toLowerCase() });

const shader = (w: ShaderLibraryEntry): LookItem => {
  const kind: Kind = w.setTitle === 'Still Colour' ? 'Colour' : /laser|spectacle|arena|rave|club|festival/i.test(`${w.name} ${w.setTitle ?? ''}`) ? 'Stage lights'
    : /cosmo|space|nebula|orbit|galax|star|celest/i.test(`${w.name} ${w.setTitle ?? ''}`) ? 'Space' : w.kind === 'signature' ? 'Art' : 'Motion';
  return of(w.name, kind, 's:' + w.name, { kind: 'shader', src: w.src }, `${w.setTitle ?? ''} ${w.category} ${w.line ?? ''} ${w.energy ?? ''}`, w);
};
const scene = (s: (typeof SCENE_CATALOG)[number]): LookItem => {
  const m = String(s.mode);
  const kind: Kind = m.startsWith('FLUX_LAND_') ? 'Landscapes' : /^RIG_|^LED|^STAGE/i.test(m) || /stage|laser|led|rig|concert/i.test(s.cat) ? 'Stage lights' : m.startsWith('COSMIC_') ? 'Space' : s.kind === 'classic' ? 'Classic' : 'Motion';
  return of(s.name, kind, 'g:' + m, { kind: 'generator', mode: s.mode }, `${s.cat} ${m.replace(/_/g, ' ')}`);
};
const all = [...SCENE_CATALOG.map(scene), ...SHADER_LIBRARY.map(shader)];
const first = all.filter(l => l.kind === 'Landscapes'), colour = all.filter(l => l.kind === 'Colour'), rest = all.filter(l => l.kind !== 'Landscapes' && l.kind !== 'Colour');
/** Landscapes and Still Colour lead, taking turns, then everything else. */
export const LOOKS: LookItem[] = [...first.flatMap((l, i) => colour[i] ? [l, colour[i]] : [l]), ...colour.slice(first.length), ...rest];

export const milkItem = (name: string, index: number): LookItem => of(name, 'Milkdrop', 'm:' + index, { kind: 'milkdrop', index, name }, 'butterchurn preset');

/** The wall's id for what a picture is showing. */
export function lookId(l: LookState): string {
  if (l.milk) return 'm:' + l.milkIdx;
  if (l.src) { const w = SHADER_LIBRARY.find(s => s.src === l.src); return w ? 's:' + w.name : 'own'; }
  return l.mode ? 'g:' + l.mode : '';
}
const names = new Map(LOOKS.map(l => [l.id, l.name]));
export function lookName(l: LookState, milkName = ''): string {
  if (l.three) return l.three.scene === 'water' ? 'Water, in 3D' : 'Forest, in 3D';
  if (l.notes) return 'Falling notes';
  if (l.milk) return milkName || 'Milkdrop';
  return names.get(lookId(l)) ?? (l.src ? 'Your shader' : 'Clips');
}
export const OPENING: [VisualizerMode, VisualizerMode] = [VisualizerMode.LandMirrorLake, VisualizerMode.LandAuroraFjord];
