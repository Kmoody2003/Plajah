// The letters and sounds each character needs recorded once, for any phonics lesson. For each one: how the letter's
// NAME is said, how its SOUND is written for the voice model, and a word that starts with (or holds) that sound.
// The first listen (2026-12-04): stretched sound-outs ("mmmmmaaat") came out fairly well, lone letters did not, so a
// single letter is always asked for by name in quotes, with its spelling, and its sound is always tied to a word.
// A draft table for American English. NOT yet reviewed by a reading or speech-language specialist.

export interface LetterSound {
  id: string;
  /** as printed on screen */
  show: string;
  /** the name, spelled the way it sounds */
  name: string;
  /** the sound, spelled for the voice model */
  sound: string;
  word: string;
  /** a held sound can be stretched; a quick one gets "uh" added if stretched, so it is repeated into its word */
  kind: 'held' | 'quick';
  /** what the voice must not say */
  not: string;
}

const L = (id: string, show: string, name: string, sound: string, word: string, kind: LetterSound['kind'], not: string): LetterSound =>
  ({ id, show, name, sound, word, kind, not });

export const ALPHABET: LetterSound[] = [
  L('a', 'A', 'ay', 'aaaa', 'apple', 'held', 'ay'),
  L('b', 'B', 'bee', 'b', 'ball', 'quick', 'buh'),
  L('c', 'C', 'see', 'k', 'cat', 'quick', 'kuh'),
  L('d', 'D', 'dee', 'd', 'dog', 'quick', 'duh'),
  L('e', 'E', 'ee', 'eh', 'egg', 'held', 'ee'),
  L('f', 'F', 'eff', 'ffff', 'fish', 'held', 'fuh'),
  L('g', 'G', 'jee', 'g', 'goat', 'quick', 'guh'),
  L('h', 'H', 'aitch', 'hhhh', 'hat', 'held', 'huh'),
  L('i', 'I', 'eye', 'ih', 'itch', 'held', 'eye'),
  L('j', 'J', 'jay', 'j', 'jam', 'quick', 'juh'),
  L('k', 'K', 'kay', 'k', 'kite', 'quick', 'kuh'),
  L('l', 'L', 'el', 'llll', 'leaf', 'held', 'luh'),
  L('m', 'M', 'em', 'mmmm', 'moon', 'held', 'muh'),
  L('n', 'N', 'en', 'nnnn', 'nest', 'held', 'nuh'),
  L('o', 'O', 'oh', 'ah', 'octopus', 'held', 'oh'),
  L('p', 'P', 'pee', 'p', 'pan', 'quick', 'puh'),
  L('q', 'Q', 'cue', 'kw', 'queen', 'quick', 'kwuh'),
  L('r', 'R', 'ar', 'rrrr', 'red', 'held', 'ruh'),
  L('s', 'S', 'ess', 'ssss', 'sun', 'held', 'suh'),
  L('t', 'T', 'tee', 't', 'top', 'quick', 'tuh'),
  L('u', 'U', 'you', 'uh', 'up', 'held', 'you'),
  L('v', 'V', 'vee', 'vvvv', 'van', 'held', 'vuh'),
  L('w', 'W', 'double you', 'wuh', 'web', 'quick', 'double you'),
  L('x', 'X', 'ex', 'ks', 'box', 'quick', 'ex'),
  L('y', 'Y', 'why', 'yuh', 'yes', 'quick', 'why'),
  L('z', 'Z', 'zee', 'zzzz', 'zip', 'held', 'zuh'),
];

/** letter pairs with their own sound, and the long vowels */
export const MORE_SOUNDS: LetterSound[] = [
  L('sh', 'SH', 'ess aitch', 'shhhh', 'ship', 'held', 'shuh'),
  L('ch', 'CH', 'see aitch', 'ch', 'chip', 'quick', 'chuh'),
  L('th', 'TH', 'tee aitch', 'thhhh', 'thumb', 'held', 'tuh'),
  L('th-voiced', 'TH', 'tee aitch', 'thhhh', 'this', 'held', 'duh'),
  L('wh', 'WH', 'double you aitch', 'wuh', 'whale', 'quick', 'huh'),
  L('ng', 'NG', 'en jee', 'nggg', 'ring', 'held', 'nuh'),
  L('a-long', 'A', 'ay', 'ayyy', 'cake', 'held', 'aaa'),
  L('e-long', 'E', 'ee', 'eeee', 'tree', 'held', 'eh'),
  L('i-long', 'I', 'eye', 'eye', 'bike', 'held', 'ih'),
  L('o-long', 'O', 'oh', 'ohhh', 'boat', 'held', 'ah'),
  L('u-long', 'U', 'you', 'oooo', 'blue', 'held', 'uh'),
];

/** these come at the end of their word or inside it, so the word is heard first */
const WORD_FIRST = new Set(['x', 'ng', 'a-long', 'e-long', 'i-long', 'o-long', 'u-long']);

export const spelledShow = (s: LetterSound) => s.show.split('').join(' ');

/** the two things recorded for each entry: the letter's name, then its sound tied to a word */
export function takes(s: LetterSound): { say: string; how: string }[] {
  const sound = WORD_FIRST.has(s.id) ? `${s.word}... ${s.sound}.`
    : s.kind === 'held' ? `${s.sound}... ${s.word}.`
    : `${s.sound}, ${s.sound}, ${s.word}.`;
  return [
    { say: `The letter "${spelledShow(s)}".`, how: `says the letter name, "${s.name}"` },
    { say: sound, how: `makes the sound in "${s.word}", never "${s.not}"` },
  ];
}
