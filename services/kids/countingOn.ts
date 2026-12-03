// Counting-on rounds for the K–2 pilot segment (add within 10). The numbers are generated and the answers are
// computed here, never by a model: scripts only receive finished rounds.
import { makeRng } from '../yearCurriculum/rng';

export interface Round {
  /** what is already there */
  start: number;
  /** how many more are needed — the answer */
  add: number;
  total: number;
  choices: number[];
}

export const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const numberWord = (n: number) => NUMBER_WORDS[n] ?? String(n);
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Three rounds that get a little bigger; no answer repeats, so a child cannot just tap the last one again. */
export function makeRounds(seed: number | string): Round[] {
  const rng = makeRng(`kids-counting:${seed}`);
  const used = new Set<number>();
  return ([[3, 4], [4, 6], [5, 7]] as const).map(([lo, hi]) => {
    const start = rng.int(lo, hi);
    const addable = [2, 3, 4].filter((n) => start + n <= 10 && !used.has(n));
    const add = rng.pick(addable.length ? addable : [2, 3].filter((n) => start + n <= 10));
    used.add(add);
    const wrong = rng.sample([1, 2, 3, 4, 5].filter((n) => n !== add), 2);
    return { start, add, total: start + add, choices: rng.shuffle([add, ...wrong]) };
  });
}

export function checkRound(r: Round): string[] {
  const out: string[] = [];
  if (r.start + r.add !== r.total) out.push('total is wrong');
  if (r.total > 10) out.push('total above ten');
  if (r.choices.filter((c) => c === r.add).length !== 1) out.push('answer must appear exactly once');
  if (new Set(r.choices).size !== r.choices.length) out.push('repeated choice');
  return out;
}
