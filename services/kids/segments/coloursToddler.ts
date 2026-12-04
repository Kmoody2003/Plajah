// Toddlers (18–36 months, watched with an adult), morning. "Balloon Colours": red, blue, yellow.
// Very short sentences, long pauses, heavy repetition, no tapping: prompts go to the grown-up.
// Hand-written frame; the seed only changes the order. NOT yet through the councils.
import { makeRng } from '../../yearCurriculum/rng';
import { line, type Beat, type ColorName, type Item, type Segment, type SongLine, type Who } from '../types';

const HELLO: SongLine[] = [
  line('Hi, hi, hi to you,', [7, 4, 7, 4, 0], [1, 1, 1, 1, 2]),
  line('I can see you too!', [5, 4, 2, 4, 0], [1, 1, 1, 1, 2]),
  line('Clap, clap, one and two,', [7, 7, 9, 7, 4], [1, 1, 1, 1, 2]),
  line('play with me, please do!', [5, 4, 2, 2, 0], [1, 1, 1, 1, 2]),
];
const colourSong = (c: ColorName): SongLine[] => {
  const C = c.charAt(0).toUpperCase() + c.slice(1);
  return [
    line(`${C}, ${c}, up it goes,`, [4, 4, 7, 5, 4], [1, 1, 1, 1, 2]),
    line(`${c} up by my nose!`, [5, 5, 4, 2, 0], [1, 1, 1, 1, 2]),
  ];
};
const BYE: SongLine[] = [
  line('Bye, bye, wave with me,', [7, 4, 5, 4, 2], [1, 1, 1, 1, 2]),
  line('what a day to see!', [4, 4, 2, 2, 0], [1, 1, 1, 1, 2]),
];

const THINGS: Record<'red' | 'blue' | 'yellow', string> = { red: 'an apple', blue: 'the sky', yellow: 'the sun' };

export function coloursToddler(seed: number | string): Segment {
  const rng = makeRng(`kids-colours:${seed}`);
  const order = rng.shuffle(['red', 'blue', 'yellow'] as const);
  const hosts = rng.shuffle<Who>(['tutto', 'chora', 'reello']);
  const balloon = (color: ColorName): Item => ({ kind: 'balloon', color });
  const all = order.map(balloon);
  const beats: Beat[] = [
    { k: 'title', scene: 'title', dur: 6, title: 'Balloon Colours', sub: 'Watch together' },
    { k: 'song', song: 'toddler-hello', scene: 'title', lines: HELLO, bpm: 80 },
    { k: 'say', scene: 'garden', who: 'tutto', text: 'Hello! It is me. Tutto.', dur: 5, mood: 'happy', grownup: 'Wave back together.' },
    { k: 'say', scene: 'garden', who: 'tutto', text: 'I have balloons!', dur: 5, mood: 'wow', board: { type: 'row', items: all } },
  ];
  order.forEach((c, i) => {
    const who = hosts[i];
    const big = { type: 'big' as const, item: balloon(c), label: c };
    beats.push(
      { k: 'say', scene: 'garden', who, text: 'Look!', dur: 4, mood: 'wow', board: big, sound: 'pop' },
      { k: 'say', scene: 'garden', who, text: `It is ${c}.`, dur: 5, board: big },
      { k: 'say', scene: 'garden', who, text: `Can you say ${c}?`, dur: 8, board: big, grownup: `Say "${c}" together. Then wait.` },
      { k: 'say', scene: 'garden', who, text: `${c.charAt(0).toUpperCase() + c.slice(1)}! Yes.`, dur: 4, mood: 'happy', board: big, hop: true },
      { k: 'say', scene: 'garden', who, text: `${c.charAt(0).toUpperCase() + c.slice(1)}, like ${THINGS[c]}.`, dur: 5, board: big, grownup: `Find something ${c} near you.` },
      { k: 'song', song: `toddler-${c}`, scene: 'garden', lines: colourSong(c), bpm: 76, board: big },
    );
  });
  const find = rng.shuffle([0, 1, 2]);
  for (const i of find.slice(0, 2)) {
    const c = order[i];
    beats.push(
      { k: 'say', scene: 'butterflies', who: 'chora', text: `Where is ${c}?`, dur: 9, mood: 'think', board: { type: 'row', items: all }, grownup: `Ask your child to point to the ${c} one.` },
      { k: 'say', scene: 'butterflies', who: 'chora', text: `Here is ${c}!`, dur: 5, mood: 'happy', board: { type: 'row', items: all, lit: i }, sound: 'pop', hop: true },
    );
  }
  beats.push(
    { k: 'move', scene: 'move', text: 'Reach up high, like a balloon.', dur: 10, style: 'stretch' },
    { k: 'move', scene: 'move', text: 'Little hops. Hop, hop!', dur: 8, style: 'hop' },
    { k: 'move', scene: 'move', text: 'Big breath in. Blow it out.', dur: 10, style: 'breathe' },
    { k: 'say', scene: 'garden', who: 'reello', text: 'Red. Blue. Yellow.', dur: 7, mood: 'happy', board: { type: 'row', items: ['red', 'blue', 'yellow'].map((c) => balloon(c as ColorName)) } },
    { k: 'say', scene: 'garden', who: 'tutto', text: 'You did it!', dur: 5, mood: 'wow', hop: true, grownup: 'Clap together.' },
    { k: 'song', song: 'toddler-bye', scene: 'bye', lines: BYE, bpm: 72 },
    { k: 'title', scene: 'bye', dur: 7, title: 'Bye-bye!', sub: 'Now go and play.' },
  );
  return { id: 'colours', title: 'Balloon Colours', age: 'toddler', dayPart: 'morning', goal: 'Hear and say red, blue and yellow', beats };
}
