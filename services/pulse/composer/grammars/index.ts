// Genre grammars: the four flagship EDM genres (plan §6, Phase 2) and the wider palette (wide.ts). Styles without a
// grammar keep the legacy bar-by-bar arrangement until they are ported.
import type { GenreGrammar } from '../grammar';
import { DEEP_HOUSE } from './deepHouse';
import { DUBSTEP } from './dubstep';
import { MELODIC_TECHNO } from './melodicTechno';
import { MODERN_EDM_GRAMMARS } from './modernEdm';
import { TRANCE } from './trance';
import { WIDE_GRAMMARS } from './wide';

export const GENRE_GRAMMARS: Readonly<Record<string, GenreGrammar>> = {
  [DEEP_HOUSE.styleId]: DEEP_HOUSE,
  [MELODIC_TECHNO.styleId]: MELODIC_TECHNO,
  [TRANCE.styleId]: TRANCE,
  [DUBSTEP.styleId]: DUBSTEP,
  // 2020s modern EDM expansion: stutter house, hard techno, psytrance, neurofunk, jungle, jersey club.
  ...Object.fromEntries(MODERN_EDM_GRAMMARS.map((g) => [g.styleId, g])),
  // The wider palette: hip-hop, R&B, rock, jazz, funk, pop, latin, afro, dark house, tribal.
  ...Object.fromEntries(WIDE_GRAMMARS.map((g) => [g.styleId, g])),
};

export function grammarFor(styleId: string): GenreGrammar | undefined {
  return GENRE_GRAMMARS[styleId];
}
