// services/make/editOp.ts — which image edit a step asks for. The desktop engine can upscale and relight;
// variations, expand and background removal only exist on Plajah Cloud (edit-image), so routing needs to know.
import type { MakeStep } from './types';

export type EditOp = 'upscale' | 'relight' | 'variations' | 'expand' | 'background' | 'other';

export function editOp(step: Pick<MakeStep, 'label' | 'prompt'>): EditOp {
  const t = `${step.label} ${step.prompt}`.toLowerCase();
  if (/upscale|sharpen|enhance|\b4x\b|4×|higher res/.test(t)) return 'upscale';
  if (/relight|lighting|light it/.test(t)) return 'relight';
  if (/variation/.test(t)) return 'variations';
  if (/expand|outpaint|extend the (frame|image)/.test(t)) return 'expand';
  if (/background/.test(t)) return 'background';
  return 'other';
}

/** Edits this PC's engine can do. */
export const LOCAL_EDIT_OPS: ReadonlySet<EditOp> = new Set(['upscale', 'relight']);
