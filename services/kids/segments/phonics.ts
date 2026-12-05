// Two phonics segments. They never ask the stand-in voice to pronounce a lone letter sound (synthetic voices get
// that wrong): sounds are heard inside whole words. Recorded letter sounds can be added later.
// Hand-written frames, seeded order. NOT yet through the councils.
import { makeRng } from '../../yearCurriculum/rng';
import { line, type Beat, type Board, type Item, type ItemKind, type Mood, type Segment, type SongLine, type Who } from '../types';

export const SAME_START: Record<'M' | 'S' | 'B', ItemKind[]> = { M: ['moon', 'mug', 'map'], S: ['sun', 'sock', 'star'], B: ['ball', 'book', 'balloon'] };
export const AT_WORDS = ['cat', 'hat', 'bat', 'mat'] as const;

const SLIDE: Record<(typeof AT_WORDS)[number], string> = { mat: 'mmmmmaaat.', hat: 'hhhhaaat.', cat: 'kaaaat.', bat: 'baaaat.' };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const letter = (ch: string): Item => ({ kind: 'letter', letter: ch });
const pic = (kind: ItemKind, color?: Item['color']): Item => ({ kind, color });
const row = (...items: Item[]): Board => ({ type: 'row', items });
const big = (item: Item, label?: string): Board => ({ type: 'big', item, label });
const say = (who: Who, text: string, board?: Board, more: { dur?: number; mood?: Mood; sound?: 'pop' } = {}): Beat =>
  ({ k: 'say', scene: 'garden', who, text, board, ...more });

const START_SONG: SongLine[] = [
  line('Moon and mug and map, hur- ray,', [0, 4, 7, 4, 5, 7, 9], [1, 1, 1, 1, 1, 1, 2]),
  line('they all start the same to- day!', [9, 7, 5, 4, 5, 2, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('Sun and sock and star so high,', [0, 4, 7, 4, 5, 7, 9], [1, 1, 1, 1, 1, 1, 2]),
  line('lis- ten how they start, oh my!', [9, 7, 5, 4, 5, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];
const AT_SONG: SongLine[] = [
  line('Tap the mat now, pat, pat, pat,', [7, 4, 5, 7, 9, 7, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('here comes cat to have a chat!', [5, 4, 2, 4, 5, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
  line('Change the first sound, keep the end,', [4, 5, 7, 7, 9, 7, 5], [1, 1, 1, 1, 1, 1, 2]),
  line('ev- ery rhyme can be your friend!', [4, 4, 5, 4, 2, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];

export function sameStartPreK(seed: number | string): Segment {
  const rng = makeRng(`kids-start:${seed}`);
  const order = rng.shuffle(['M', 'S', 'B'] as const);
  const beats: Beat[] = [
    { k: 'title', scene: 'title', dur: 5, title: 'Same Start', sub: 'Words that begin alike' },
    { k: 'song', song: 'prek-same-start', scene: 'title', lines: START_SONG, bpm: 96 },
    say('tutto', 'Today we listen to how words start.', undefined, { mood: 'happy' }),
    say('chora', 'Use your best listening ears.', undefined, { dur: 5 }),
  ];
  for (const l of order) {
    const words = rng.shuffle(SAME_START[l]);
    beats.push(
      say('tutto', `This is the letter ${l}.`, big(letter(l)), { mood: 'wow', sound: 'pop', dur: 5 }),
      say('reello', 'Draw it big in the air.', big(letter(l)), { dur: 6 }),
      ...words.map((w) => say('chora', `${cap(w)}.`, big(pic(w, 'yellow'), w), { dur: 3.4, sound: 'pop' })),
      say('chora', `${cap(words[0])}, ${words[1]}, ${words[2]}. Hear it?`, row(...words.map((w) => pic(w, 'yellow'))), { dur: 6, mood: 'think' }),
      say('tutto', `They all start like ${words[0]}.`, row(...words.map((w) => pic(w, 'yellow'))), { mood: 'happy' }),
    );
  }
  for (const l of rng.shuffle(order)) {
    const [target, answer] = rng.shuffle(SAME_START[l]);
    const others = order.filter((o) => o !== l).map((o) => rng.pick(SAME_START[o]));
    const choices = rng.shuffle([answer, ...others]);
    beats.push({
      k: 'ask', scene: 'butterflies', who: 'reello', text: `Which one starts like ${target}?`, dur: 12,
      board: big(pic(target, 'yellow'), target), choices: choices.map((w) => ({ item: pic(w, 'orange') })), answer: choices.indexOf(answer),
      praise: `Yes! ${cap(target)} and ${answer}.`, retry: 'Say both words slowly. Try again.',
    }, say('reello', `${cap(target)}. ${cap(answer)}. The same start!`, row(pic(target, 'yellow'), pic(answer, 'orange')), { mood: 'happy', dur: 5 }));
  }
  beats.push(
    { k: 'move', scene: 'move', text: 'March like a marching band.', dur: 9, style: 'hop' },
    { k: 'move', scene: 'move', text: 'Stretch up to the sun.', dur: 8, style: 'stretch' },
    say('tutto', 'Look around you. Say what you see.', undefined, { dur: 6 }),
    say('chora', 'Which words start the same?', undefined, { dur: 7, mood: 'think' }),
    { k: 'song', song: 'prek-same-start', scene: 'bye', lines: START_SONG.slice(0, 2), bpm: 96 },
    { k: 'title', scene: 'bye', dur: 6, title: 'Great listening!', sub: 'Find two words that start alike.' },
  );
  return { id: 'samestart', title: 'Same Start', age: 'prek', dayPart: 'morning', goal: 'Hear words that begin with the same sound', beats };
}

export function atFamilyK2(seed: number | string): Segment {
  const rng = makeRng(`kids-at:${seed}`);
  const words = rng.shuffle(AT_WORDS);
  const spell = (w: string) => row(...w.split('').map(letter));
  const beats: Beat[] = [
    { k: 'title', scene: 'title', dur: 5, title: 'The "at" Family', sub: 'Change one letter, make a new word' },
    { k: 'song', song: 'k2-at-family', scene: 'title', lines: AT_SONG, bpm: 100 },
    say('reello', 'I take pictures of word families.', undefined, { mood: 'happy' }),
    say('reello', 'This family always ends with A and T.', row(letter('a'), letter('t')), { dur: 5, mood: 'wow' }),
  ];
  // each sound-out is the recorded line itself, so the caption shows the stretched word as it is heard
  words.forEach((w, i) => {
    const slow = SLIDE[w];
    if (!i) beats.push(say('chora', 'Here is the ending: at.', row(letter('a'), letter('t')), { dur: 3.5, mood: 'think' }));
    beats.push(
      say('chora', 'Now a new letter goes first.', spell(w), { dur: 3, sound: 'pop' }),
      say('chora', slow, spell(w), { dur: 4, mood: 'think' }),
    );
    if (!i) beats.push(say('reello', 'Your turn. Slide with me.', spell(w), { dur: 3, mood: 'happy' }));
    beats.push(
      // the extra seconds after the line are the child's turn
      say('reello', slow, spell(w), { dur: w === 'cat' ? 9 : 7.5, mood: 'happy' }),
      say('tutto', `Slide it together. ${cap(w)}!`, big(pic(w, 'orange'), w), { dur: 3.5, mood: 'wow', sound: 'pop' }),
      say('tutto', `Read it with me. ${cap(w)}.`, spell(w), { dur: 4, mood: 'happy' }),
    );
  });
  beats.push(say('reello', 'Now say it fast!', row(...words.map((w) => pic(w, 'orange'))), { dur: 4, mood: 'happy' }));
  beats.push({ k: 'song', song: 'k2-at-family', scene: 'garden', lines: AT_SONG.slice(0, 2), bpm: 100, board: row(...AT_WORDS.map((w) => pic(w, 'orange'))) });
  beats.push(
    say('reello', 'Look at the end of each word.', row(letter('a'), letter('t')), { dur: 6, mood: 'think' }),
    say('reello', 'Same end, same sound. That is rhyme.', row(...AT_WORDS.map((w) => pic(w, 'orange'))), { dur: 7, mood: 'happy' }),
  );
  const quiz = rng.shuffle(AT_WORDS);
  for (const target of quiz.slice(0, 2)) {
    const choices = rng.shuffle([target, ...rng.sample(AT_WORDS.filter((w) => w !== target), 2)]);
    beats.push({
      k: 'ask', scene: 'butterflies', who: 'reello', text: 'Read the words. Which one matches?', dur: 14,
      board: big(pic(target, 'orange')), choices: choices.map((w) => ({ word: w })), answer: choices.indexOf(target),
      praise: `Yes! You read ${target}.`, retry: 'Look at the first letter. Try again.',
    }, say('reello', `That is a ${target}.`, spell(target), { mood: 'happy' }));
  }
  {
    const target = quiz[2];
    const choices = rng.shuffle<ItemKind>([quiz[3], 'sun', 'mug']);
    beats.push({
      k: 'ask', scene: 'drums', who: 'chora', text: `Which one rhymes with ${target}?`, dur: 12,
      board: big(pic(target, 'orange'), target), choices: choices.map((w) => ({ item: pic(w, 'orange') })), answer: choices.indexOf(quiz[3]),
      praise: `Yes! ${cap(target)} and ${quiz[3]} rhyme.`, retry: 'Listen to the ends of the words.',
    }, say('chora', `${cap(target)}, ${quiz[3]}. Hear them rhyme?`, row(pic(target, 'orange'), pic(quiz[3], 'orange')), { mood: 'happy' }));
  }
  beats.push(
    { k: 'move', scene: 'move', text: 'Stretch like a sleepy cat.', dur: 9, style: 'stretch' },
    { k: 'move', scene: 'move', text: 'Swing a pretend bat. Slowly!', dur: 8, style: 'wiggle' },
    say('tutto', 'Cat, hat, bat, mat. You did it.', row(...AT_WORDS.map((w) => pic(w, 'orange'))), { dur: 6, mood: 'happy' }),
    say('chora', 'Can you think of one more?', row(letter('a'), letter('t')), { dur: 7, mood: 'think' }),
    { k: 'song', song: 'k2-at-family', scene: 'bye', lines: AT_SONG.slice(2), bpm: 100 },
    { k: 'title', scene: 'bye', dur: 6, title: 'Super reading!', sub: 'Write a word that ends in "at".' },
  );
  return { id: 'atfamily', title: 'The "at" Family', age: 'k2', dayPart: 'day', goal: 'Read and rhyme words ending in -at', beats };
}
