// How to Play — the data shape for every card and board game's rules page and interactive lessons.
// Pure data (no React): the same lessons render in the Games page, on TV, and are checked by
// tests/howToPlay.test.ts against the real rules modules, so a lesson can't teach a rule the referee doesn't use.
//
// Visual item ids (what a 'pick' step's `answer` lists):
//   cards / groups / trick → the card code ('AS', 'TH', 'BJ')    chess → square ('e4')
//   checkers → board index as a string ('42')                      ttt → cell index ('0'..'8')
//   tiles → the tile ('6-4')

export type Visual =
  /** A row of cards, e.g. a hand. */
  | { kind: 'cards'; cards: string[]; label?: string }
  /** Several labelled card rows (hands, spreads, board + hole cards). */
  | { kind: 'groups'; groups: { label: string; cards: string[] }[] }
  /** A trick in progress: who played what. `trump` is a suit letter or a short phrase. */
  | { kind: 'trick'; plays: { who: string; c: string }[]; trump?: string; note?: string }
  /** A chess position (FEN; only the placement field is drawn). `marks` glow squares. */
  | { kind: 'chess'; fen: string; marks?: string[] }
  /** Checkers: 64 chars, index = row*8+col, '.', 'b'/'B' (yours, moving up), 'r'/'R' (theirs). */
  | { kind: 'checkers'; board: string; marks?: number[] }
  /** Tic Tac Toe: 9 chars of 'X', 'O', '-'. */
  | { kind: 'ttt'; board: string; marks?: number[] }
  /** Domino tiles like '6-4'. `line` draws them end to end as the table line. */
  | { kind: 'tiles'; tiles: string[]; label?: string; line?: boolean };

export type Step =
  /** Read-and-look: one idea, optionally with a picture. */
  | { kind: 'read'; title?: string; text: string; visual?: Visual }
  /** Tap the right thing in `choices` (any id in `answer` is correct). `visual` is optional context drawn above. */
  | { kind: 'pick'; id?: string; text: string; visual?: Visual; choices: Visual; answer: string[]; explain: string; hint?: string;
      /** Chess only: the piece being moved — lets the test check every answer is a legal move from here. */
      from?: string; mate?: boolean }
  /** Multiple choice. */
  | { kind: 'choice'; id?: string; text: string; visual?: Visual; options: string[]; answer: number; explain: string };

export interface Lesson {
  id: string;
  title: string;
  /** One line under the title in the lesson list. */
  summary: string;
  steps: Step[];
}

export interface HowTo {
  id: string;
  title: string;
  /** One line: what kind of game this is. */
  tagline: string;
  /** How you win, in one or two sentences. */
  goal: string;
  players: string;
  /** What's in the box / how it's dealt. */
  setup: string[];
  /** The full rules, as short headed lists. */
  sections: { title: string; points: string[] }[];
  terms?: { term: string; meaning: string }[];
  /** Short strategy tips for after the rules. */
  tips: string[];
  lessons: Lesson[];
}
