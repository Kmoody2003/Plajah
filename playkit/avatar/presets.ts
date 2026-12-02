/**
 * presets.ts — the starter base bodies (slider values), shared by the export pipeline (scripts/avatar/makeBases.ts)
 * and the Character Designer's preset tiles.
 */
import type { SliderValues } from './bodyContract';

export interface BodyPreset { id: string; label: string; sliders: SliderValues }

export const BODY_PRESETS: BodyPreset[] = [
  { id: 'f-adult', label: 'Adult', sliders: { sex: 0, age: 28 } },
  { id: 'm-adult', label: 'Adult', sliders: { sex: 1, age: 28 } },
  { id: 'f-athletic', label: 'Athletic', sliders: { sex: 0, age: 26, muscle: 0.75, mass: 0.4 } },
  { id: 'm-athletic', label: 'Athletic', sliders: { sex: 1, age: 26, muscle: 0.75, mass: 0.45 } },
  { id: 'f-full', label: 'Full', sliders: { sex: 0, age: 40, mass: 0.8, muscle: 0.4 } },
  { id: 'm-full', label: 'Full', sliders: { sex: 1, age: 40, mass: 0.8, muscle: 0.45 } },
  { id: 'f-elder', label: 'Elder', sliders: { sex: 0, age: 70, muscle: 0.35 } },
  { id: 'm-elder', label: 'Elder', sliders: { sex: 1, age: 70, muscle: 0.35 } },
];
