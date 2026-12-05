// Syllables, stress and rhyme for English words, from the CMU Pronouncing Dictionary
// (services/singer/data/cmu-rhyme.tsv.gz, ~120k words; notice beside it). Node only (owner-side
// songwriting and render tools); the browser never needs it.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export interface Pron {
  /** One char per syllable: '1' stressed, '0' light. */
  stress: string;
  /** Phonemes from the last stressed vowel to the end ("EY M" for "rhyme" → "AY M"). */
  rhyme: string;
}

export interface Pronouncer {
  lookup(word: string): Pron | null;
  /** Syllable count, from the dictionary or a vowel-group guess. */
  syllables(word: string): number;
  /** 2 = true rhyme, 1 = near (same stressed vowel), 0 = none. Identical words score 0. */
  rhymes(a: string, b: string): 0 | 1 | 2;
  known(word: string): boolean;
}

let cached: Pronouncer | null = null;

export const clean = (w: string) => w.toLowerCase().replace(/[^a-z']/g, '').replace(/^'+|'+$/g, '');

function guessSyllables(w: string): number {
  const groups = w.replace(/e$/, '').match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

export function loadPronouncer(file = path.resolve('services/singer/data/cmu-rhyme.tsv.gz')): Pronouncer {
  if (cached) return cached;
  const text = zlib.gunzipSync(fs.readFileSync(file)).toString('utf8');
  const map = new Map<string, Pron>();
  for (const line of text.split(/\r?\n/)) {
    const [w, stress, rhyme] = line.split('\t');
    if (w) map.set(w, { stress, rhyme });
  }
  const lookup = (word: string) => {
    const w = clean(word);
    return map.get(w) ?? map.get(w.replace(/'s$/, '')) ?? null;
  };
  cached = {
    lookup,
    known: (w) => !!lookup(w),
    syllables: (w) => lookup(w)?.stress.length ?? guessSyllables(clean(w)),
    rhymes(a, b) {
      if (clean(a) === clean(b)) return 0;
      const pa = lookup(a), pb = lookup(b);
      if (!pa || !pb) return 0;
      if (pa.rhyme === pb.rhyme) return 2;
      return pa.rhyme.split(' ')[0] === pb.rhyme.split(' ')[0] ? 1 : 0;
    },
  };
  return cached;
}
