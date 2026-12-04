// Pre-K to K–2, bedtime. "Goodnight, Garden": say goodnight, count five stars, slow breathing.
// No questions, no tapping, slow shots, quiet music, ends on black and asks for the TV to go off.
// Hand-written frame; the seed changes which goodnights come first. NOT yet through the councils.
import { makeRng } from '../../yearCurriculum/rng';
import { line, type Beat, type Board, type ItemKind, type Segment, type SongLine, type Who } from '../types';

const LULLABY: SongLine[] = [
  line('Soft- ly, soft- ly, day is done,', [7, 4, 7, 4, 5, 4, 2], [1, 1, 1, 1, 1, 1, 2]),
  line('gone to sleep, the sleep- y sun.', [4, 5, 7, 5, 4, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
  line('Close your eyes and rest your head,', [9, 7, 5, 4, 5, 2, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('warm and qui- et in your bed.', [5, 4, 2, 4, 2, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];
const STARS: SongLine[] = [
  line('Lit- tle light up in the sky,', [4, 2, 0, 2, 4, 4, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('rest with me as night goes by.', [2, 2, 4, 5, 4, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];

export function goodnightGarden(seed: number | string): Segment {
  const rng = makeRng(`kids-night:${seed}`);
  const friends = rng.shuffle<[ItemKind, string, Who]>([
    ['flower', 'flowers', 'tutto'],
    ['butterfly', 'butterflies', 'reello'],
    ['drum', 'drum', 'chora'],
  ]);
  const stars = (shown: number, pop = false): Board => ({ type: 'count', thing: 'star', shown, total: 5, pop });
  const calm = (who: Who, text: string, dur: number, board?: Board): Beat => ({ k: 'say', scene: 'night', who, text, dur, mood: 'calm', board });
  const beats: Beat[] = [
    { k: 'title', scene: 'night', dur: 8, title: 'Goodnight, Garden', sub: 'A quiet time' },
    calm('tutto', 'The sun has gone to bed.', 7),
    calm('chora', 'My music is quiet now.', 7),
    calm('reello', 'I took my last picture.', 7),
    { k: 'song', song: 'night-lullaby', scene: 'night', lines: LULLABY, bpm: 62 },
  ];
  for (const [kind, name, who] of friends) {
    const big: Board = { type: 'big', item: { kind } };
    beats.push(
      calm(who, `Goodnight, ${name}.`, 8, big),
      calm(who, `Rest now, ${name}.`, 8, big),
    );
  }
  beats.push(calm('tutto', 'Let us count five stars, slowly.', 8, stars(0)));
  ['One.', 'Two.', 'Three.', 'Four.', 'Five.'].forEach((t, i) => beats.push(calm('tutto', t, 5, stars(i + 1, true))));
  beats.push(
    { k: 'song', song: 'night-stars', scene: 'night', lines: STARS, bpm: 60, board: stars(5) },
    { k: 'move', scene: 'night', text: 'Breathe in, like smelling a flower.', dur: 12, style: 'breathe' },
    { k: 'move', scene: 'night', text: 'Breathe out, soft and slow.', dur: 12, style: 'breathe' },
    { k: 'move', scene: 'night', text: 'Let your arms get heavy.', dur: 12, style: 'breathe' },
    calm('chora', 'Your toes can rest. Your legs can rest.', 9),
    calm('reello', 'Your hands can rest. Your eyes can rest.', 9),
    calm('tutto', 'Think of one nice thing from today.', 11),
    calm('chora', 'Goodnight, friend.', 7),
    calm('reello', 'Goodnight.', 7),
    calm('tutto', 'It is time to turn the TV off.', 8),
    { k: 'title', scene: 'night', dur: 12, title: 'Goodnight', sub: 'Grown-ups: please turn off the screen.', fade: true },
  );
  return { id: 'goodnight', title: 'Goodnight, Garden', age: 'prek', dayPart: 'bedtime', goal: 'Wind down for sleep', beats };
}
