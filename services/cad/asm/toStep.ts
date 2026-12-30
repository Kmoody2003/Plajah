// An assembly, or one part, as a STEP file.

import { mechById, mechDefaults } from '../../mech/parts';
import { writeStep, type StepPart, type StepPlace, type StepReport } from '../stepOut';
import { addLib, addModel, bodiesOf, emptyAssembly, madeOf } from './assembly';
import { STILL, rotate } from './math';
import { MM_PER_UNIT, type CadModel } from '../model';
import type { Assembly } from './types';

/** More small faces than this and other programs struggle to open the file. */
export const STEP_MOST = 200_000;
export function assemblyStep(asm: Assembly, tell?: (share: number) => void): StepReport {
  const items = asm.items.filter(i => !i.hidden), used = new Set(items.map(i => i.def)); let count = 0;
  const parts = asm.defs.filter(d => used.has(d.id)).map((d): StepPart => { const s = d.shape, p = s.kind === 'lib' ? mechById(s.part) : undefined, bodies = p && s.kind === 'lib' ? p.build({ ...mechDefaults(p), ...s.params }).map(b => ({ name: b.name, color: b.color, positions: b.solid.positions as ArrayLike<number>, indices: b.solid.indices as ArrayLike<number> })) : bodiesOf(s); for (const b of bodies) count += b.indices.length / 3; return { id: d.id, name: d.name, note: madeOf(d), bodies }; });
  if (count > STEP_MOST) throw new Error('This has too many small faces for a STEP file. Use STL, 3MF or GLB for it.');
  return writeStep(asm.name || 'Assembly', parts, items.map((i): StepPlace => ({ part: i.def, name: i.name, o: i.pose.t, z: rotate(i.pose.q, [0, 0, 1]), x: rotate(i.pose.q, [1, 0, 0]) })), { tell });
}
/** What the CAD room shows, ready for a STEP file. A library part keeps its exact sizes. */
export function modelAsm(m: CadModel, part?: { id: string; params: Record<string, number | string> } | null): Assembly {
  const name = m.name.replace(/\.[^.]+$/, '') || 'Model', k = MM_PER_UNIT[m.units] || 1; if (part) return addLib(emptyAssembly(name), part.id, part.params, { name, pose: STILL }).asm;
  return addModel(emptyAssembly(name), k === 1 ? m : { ...m, units: 'mm', meshes: m.meshes.map(x => ({ ...x, positions: Float32Array.from(x.positions, v => v * k) })) }, name).asm;
}
