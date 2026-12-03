import type { Segment } from '../types';
import { countingK2 } from './countingK2';
import { coloursToddler } from './coloursToddler';
import { shapesPreK } from './shapesPreK';
import { goodnightGarden } from './goodnightGarden';
import { atFamilyK2, sameStartPreK } from './phonics';
import { magicWordsPreK, sharingPreK, spilledPaintK2 } from './friendship';

export const SEGMENTS: Record<string, (seed: number | string) => Segment> = {
  colours: coloursToddler,
  shapes: shapesPreK,
  counting: countingK2,
  goodnight: goodnightGarden,
  samestart: sameStartPreK,
  atfamily: atFamilyK2,
  kindwords: magicWordsPreK,
  sharing: sharingPreK,
  spill: spilledPaintK2,
};
