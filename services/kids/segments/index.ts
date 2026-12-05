import type { Segment } from '../types';
import { countingK2 } from './countingK2';
import { coloursToddler } from './coloursToddler';
import { shapesPreK } from './shapesPreK';
import { goodnightGarden } from './goodnightGarden';
import { atFamilyK2, sameStartPreK } from './phonics';
import { magicWordsPreK, sharingPreK, spilledPaintK2 } from './friendship';
import { byeToddler, calmToddler, helloToddler, movingToddler, nowYouToddler, pretendToddler, wordsToddler } from './visitToddler';
import { byePreK, helloPreK, movingPreK, stopAndGo, wonderShadows } from './visitPreK';
import { breatheK2, byeK2, helloK2, movingK2, readAlongK2 } from './visitK2';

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
  't-hello': helloToddler,
  't-words': wordsToddler,
  't-move': movingToddler,
  't-pretend': pretendToddler,
  't-nowyou': nowYouToddler,
  't-calm': calmToddler,
  't-bye': byeToddler,
  'p-hello': helloPreK,
  'p-move': movingPreK,
  'p-shadows': wonderShadows,
  'p-stopgo': stopAndGo,
  'p-bye': byePreK,
  'k-hello': helloK2,
  'k-move': movingK2,
  'k-breathe': breatheK2,
  'k-read': readAlongK2,
  'k-bye': byeK2,
};
