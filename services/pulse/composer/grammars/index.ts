// Genre grammars ported so far (plan §6, Phase 2: four flagship genres first). Styles without a
// grammar keep the legacy bar-by-bar arrangement until they are ported.
import type { GenreGrammar } from '../grammar';
import { DEEP_HOUSE } from './deepHouse';
import { DUBSTEP } from './dubstep';
import { MELODIC_TECHNO } from './melodicTechno';
import { TRANCE } from './trance';

export const GENRE_GRAMMARS: Readonly<Record<string, GenreGrammar>> = {
  [DEEP_HOUSE.styleId]: DEEP_HOUSE,
  [MELODIC_TECHNO.styleId]: MELODIC_TECHNO,
  [TRANCE.styleId]: TRANCE,
  [DUBSTEP.styleId]: DUBSTEP,
};

export function grammarFor(styleId: string): GenreGrammar | undefined {
  return GENRE_GRAMMARS[styleId];
}
