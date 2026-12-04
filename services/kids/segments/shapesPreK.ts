// Pre-K, morning. "Chora's Shape Parade": circle, square, triangle; count sides; find a shape.
// Hand-written frame, generated order, colours and quiz rounds. NOT yet through the councils.
import { makeRng } from '../../yearCurriculum/rng';
import { line, type Beat, type ColorName, type Item, type Segment, type SongLine } from '../types';

export const SHAPES = {
  circle: { sides: 0, fact: 'It goes round and round. It has no corners.', home: 'a clock or a wheel' },
  square: { sides: 4, fact: 'It has four sides, all the same.', home: 'a window or a cracker' },
  triangle: { sides: 3, fact: 'It has three sides and three corners.', home: 'a pizza slice or roof' },
} as const;
export type Shape = keyof typeof SHAPES;

const PARADE: SongLine[] = [
  line('March- ing, march- ing, here they come,', [0, 4, 0, 4, 7, 7, 9], [1, 1, 1, 1, 1, 1, 2]),
  line('shapes are march- ing to the drum!', [9, 7, 5, 4, 5, 2, 7], [1, 1, 1, 1, 1, 1, 2]),
  line('Round one, flat one, point- y too,', [4, 4, 5, 5, 7, 5, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('can you see a shape near you?', [2, 4, 5, 4, 2, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];
const SIDES: SongLine[] = [
  line('Trace a line and then you turn,', [7, 5, 4, 5, 7, 7, 7], [1, 1, 1, 1, 1, 1, 2]),
  line('count the sides, it\'s fun to learn!', [9, 7, 5, 7, 9, 7, 4], [1, 1, 1, 1, 1, 1, 2]),
];
const BYE: SongLine[] = [
  line('Good- bye, cir- cle, square and friend,', [7, 4, 7, 4, 5, 4, 2], [1, 1, 1, 1, 1, 1, 2]),
  line('the shape pa- rade is at an end!', [4, 5, 7, 5, 4, 4, 2, 0], [1, 1, 1, 1, 1, 1, 1, 2]),
];

const COLOURS: ColorName[] = ['red', 'blue', 'yellow', 'green', 'purple', 'orange'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function shapesPreK(seed: number | string): Segment {
  const rng = makeRng(`kids-shapes:${seed}`);
  const order = rng.shuffle(Object.keys(SHAPES) as Shape[]);
  const colour = rng.sample(COLOURS, 3);
  const item = (s: Shape): Item => ({ kind: s, color: colour[order.indexOf(s)] });
  const beats: Beat[] = [
    { k: 'title', scene: 'title', dur: 5, title: "Chora's Shape Parade", sub: 'Circle, square, triangle' },
    { k: 'song', song: 'prek-parade', scene: 'title', lines: PARADE, bpm: 100 },
    { k: 'say', scene: 'drums', who: 'chora', text: 'Hi! I am Chora. I have a parade.', mood: 'happy' },
    { k: 'say', scene: 'drums', who: 'chora', text: 'But my parade is made of shapes!', mood: 'wow', board: { type: 'row', items: order.map(item) } },
  ];
  for (const s of order) {
    const info = SHAPES[s];
    const big = { type: 'big' as const, item: item(s), label: s };
    beats.push(
      { k: 'say', scene: 'drums', who: 'chora', text: `Here comes the ${s}!`, mood: 'wow', board: big, sound: 'drum', hop: true },
      { k: 'say', scene: 'drums', who: 'tutto', text: info.fact, dur: 5, board: big },
      ...(info.sides
        ? Array.from({ length: info.sides }, (_, i): Beat => ({ k: 'say', scene: 'drums', who: 'tutto', text: `${['One', 'Two', 'Three', 'Four'][i]}.`, dur: 1.7, board: big, sound: 'pop', mood: 'happy' }))
        : [{ k: 'say', scene: 'drums', who: 'tutto', text: 'Draw it in the air with me.', dur: 7, board: big, mood: 'happy' } as Beat]),
      { k: 'say', scene: 'drums', who: 'reello', text: `Say it with me. ${cap(s)}!`, dur: 5, board: big, mood: 'happy' },
      { k: 'say', scene: 'drums', who: 'reello', text: `A ${s} can look like ${info.home}.`, dur: 5.5, board: big, mood: 'think' },
    );
  }
  beats.push({ k: 'song', song: 'prek-sides', scene: 'garden', lines: SIDES, bpm: 96, board: { type: 'row', items: order.map(item) } });
  // three rounds, each shape asked once, the row reshuffled every time
  for (const target of rng.shuffle(order)) {
    const row = rng.shuffle(order);
    beats.push({
      k: 'ask', scene: 'butterflies', who: 'reello', text: `Which one is the ${target}?`, dur: 11,
      board: { type: 'row', items: [] }, choices: row.map((s) => ({ item: item(s) })), answer: row.indexOf(target),
      praise: `Yes! That is the ${target}.`, retry: 'Good looking. Try another one.',
    }, { k: 'say', scene: 'butterflies', who: 'reello', text: `This is the ${target}. Click!`, dur: 4, board: { type: 'row', items: row.map(item), lit: row.indexOf(target) }, mood: 'happy' });
  }
  beats.push(
    { k: 'move', scene: 'move', text: 'Make a big circle with your arms.', dur: 8, style: 'stretch' },
    { k: 'move', scene: 'move', text: 'Jump in a square. Front, side, back, side.', dur: 9, style: 'hop' },
    { k: 'move', scene: 'move', text: 'Wiggle like a squiggly line.', dur: 7, style: 'wiggle' },
    { k: 'move', scene: 'move', text: 'Breathe in. Breathe out. Nice and slow.', dur: 9, style: 'breathe' },
    { k: 'say', scene: 'garden', who: 'chora', text: 'What a parade. Circle, square, triangle.', mood: 'happy', board: { type: 'row', items: order.map(item) } },
    { k: 'say', scene: 'garden', who: 'tutto', text: 'Go on a shape hunt at home.', dur: 5, mood: 'wow', board: { type: 'row', items: order.map(item) } },
    { k: 'song', song: 'prek-bye', scene: 'bye', lines: BYE, bpm: 92 },
    { k: 'title', scene: 'bye', dur: 6, title: 'See you soon!', sub: 'Find a circle, a square and a triangle.' },
  );
  return { id: 'shapes', title: "Chora's Shape Parade", age: 'prek', dayPart: 'morning', goal: 'Name circle, square and triangle and count their sides', beats };
}
