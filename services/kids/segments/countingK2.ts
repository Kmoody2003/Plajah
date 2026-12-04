// K–2, daytime. "Tutto's Painting Day": count on from a number to find how many more (add within 10).
// Hand-written frame, generated numbers. NOT yet through the councils.
import { capital, makeRounds, numberWord as w, type Round } from '../countingOn';
import { line, type Beat, type Board, type Scene, type Segment, type SongLine, type Who } from '../types';

const HELLO: SongLine[] = [
  line('Hel- lo, hel- lo, come and play,', [7, 4, 7, 4, 5, 7, 9], [1, 1, 1, 1, 1, 1, 2]),
  line('we will make and count to- day!', [9, 7, 5, 4, 5, 2, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('One for you and one for me,', [0, 2, 4, 5, 7, 7, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('what a lot of things to see!', [9, 9, 7, 5, 4, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];
const ON_SONG: SongLine[] = [
  line('Keep the num- ber in your head,', [4, 4, 5, 5, 7, 4, 2], [1, 1, 1, 1, 1, 1, 2]),
  line('then count on from there in- stead.', [5, 5, 7, 7, 9, 7, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('Up, up, up, one more, one more,', [0, 2, 4, 5, 7, 9, 7], [1, 1, 1, 1, 1, 1, 2]),
  line('count- ing on is what it\'s for!', [9, 7, 5, 4, 2, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];
const BYE: SongLine[] = [
  line('Wave good- bye, we had a day,', [7, 7, 4, 5, 4, 2, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('now go count the things you play!', [5, 5, 4, 2, 4, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];

type Thing = 'flower' | 'butterfly' | 'drum';

export function countingK2(seed: number | string): Segment {
  const [a, b, c] = makeRounds(seed);
  const board = (thing: Thing, r: Round, shown: number, extra: Partial<Extract<Board, { type: 'count' }>> = {}): Board =>
    ({ type: 'count', thing, shown, total: r.total, ...extra });
  const say = (scene: Scene, who: Who, text: string, bd?: Board, more: Partial<Extract<Beat, { k: 'say' }>> = {}): Beat =>
    ({ k: 'say', scene, who, text, board: bd, ...more });
  const ask = (scene: Scene, who: Who, text: string, thing: Thing, r: Round): Beat => ({
    k: 'ask', scene, who, text, dur: 11, board: board(thing, r, r.start),
    choices: r.choices.map((n) => ({ n })), answer: r.choices.indexOf(r.add),
    praise: `Yes! ${capital(w(r.start))} and ${w(r.add)} more makes ${w(r.total)}.`,
    retry: 'Good try. Count on with your fingers, and try another.',
  });
  /** the counting-on chant for a round, spoken one number at a time */
  const countOn = (scene: Scene, who: Who, thing: Thing, r: Round): Beat[] => {
    const sound = thing === 'drum' ? ('drum' as const) : ('pop' as const);
    return [
      say(scene, who, `We have ${w(r.start)}. Let's count on!`, board(thing, r, r.start)),
      ...Array.from({ length: r.add }, (_, i) => say(scene, who, `${capital(w(r.start + i + 1))}!`,
        board(thing, r, r.start + i + 1, { addedFrom: r.start, pop: true }), { dur: 1.5, mood: 'wow', sound, hop: true })),
      say(scene, who, `${capital(w(r.start))}, and ${w(r.add)} more, makes ${w(r.total)}.`, board(thing, r, r.total, { addedFrom: r.start }), { mood: 'happy' }),
    ];
  };

  const beats: Beat[] = [
    { k: 'title', scene: 'title', dur: 5, title: "Tutto's Painting Day", sub: 'Counting on, with Chora and Reello' },
    { k: 'song', song: 'k2-hello', scene: 'title', lines: HELLO, bpm: 104 },
    say('garden', 'tutto', "Hi friends! I'm Tutto. Today I'm painting a garden.", board('flower', a, 0), { mood: 'happy' }),
    say('garden', 'chora', 'I came to help. I brought my music book.', board('flower', a, 0)),
    say('garden', 'reello', 'And I will take a picture when it is done.', board('flower', a, 0)),
    say('garden', 'tutto', `My garden needs ${w(a.total)} flowers. Watch me paint.`, board('flower', a, 0), { mood: 'think' }),
    ...Array.from({ length: a.start }, (_, i) => say('garden', 'tutto', `${capital(w(i + 1))}.`,
      board('flower', a, i + 1, { pop: true }), { dur: 1.5, sound: 'pop', mood: 'happy' })),
    say('garden', 'chora', `Hmm. That is ${w(a.start)}. We need ${w(a.total)}.`, board('flower', a, a.start), { mood: 'think' }),
    ask('garden', 'tutto', `How many more flowers do we need to make ${w(a.total)}?`, 'flower', a),
    ...countOn('garden', 'tutto', 'flower', a),
    say('garden', 'reello', 'Click! That is a very full garden.', board('flower', a, a.total), { mood: 'wow' }),
    { k: 'song', song: 'k2-count-on', scene: 'garden', lines: ON_SONG, bpm: 100 },

    say('butterflies', 'reello', `Look! Butterflies. I want ${w(b.total)} in my picture.`, board('butterfly', b, b.start), { mood: 'wow' }),
    say('butterflies', 'reello', `I can see ${w(b.start)} right now.`, board('butterfly', b, b.start)),
    say('butterflies', 'chora', `Say ${w(b.start)} in your head. Do not start again at one.`, board('butterfly', b, b.start), { mood: 'think' }),
    ask('butterflies', 'reello', `How many more butterflies make ${w(b.total)}?`, 'butterfly', b),
    ...countOn('butterflies', 'reello', 'butterfly', b),
    say('butterflies', 'tutto', 'You counted on! You did not need to start over.', board('butterfly', b, b.total), { mood: 'happy' }),

    { k: 'move', scene: 'move', text: 'Stand up tall. Reach for the sky!', dur: 7, style: 'stretch' },
    { k: 'move', scene: 'move', text: 'Hop like a bunny. One, two, three!', dur: 7, style: 'hop' },
    { k: 'move', scene: 'move', text: 'Wiggle your wings and your tail.', dur: 7, style: 'wiggle' },
    { k: 'move', scene: 'move', text: 'Now breathe in slowly, and breathe out.', dur: 9, style: 'breathe' },

    say('drums', 'chora', `My song needs ${w(c.total)} drum beats.`, board('drum', c, 0), { mood: 'happy' }),
    say('drums', 'chora', `Listen. I have played ${w(c.start)}.`, board('drum', c, c.start), { sound: 'drum', dur: 4.4 }),
    ask('drums', 'chora', `How many more beats make ${w(c.total)}?`, 'drum', c),
    ...countOn('drums', 'chora', 'drum', c),
    say('drums', 'reello', 'That was the best beat. Clap it again at home.', board('drum', c, c.total), { mood: 'wow' }),
    say('garden', 'tutto', 'Today we counted on. Keep a number in your head, then keep going.', board('flower', a, a.total), { mood: 'happy' }),
    say('garden', 'chora', 'Try it with spoons, or socks, or your toes.', board('flower', a, a.total)),
    { k: 'song', song: 'k2-bye', scene: 'bye', lines: BYE, bpm: 92 },
    { k: 'title', scene: 'bye', dur: 6, title: 'Bye for now!', sub: 'Go find something to count.' },
  ];
  return { id: 'counting', title: "Tutto's Painting Day", age: 'k2', dayPart: 'day', goal: 'Count on to find how many more (add within 10)', beats };
}
