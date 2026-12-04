// Three story segments: sharing, resolving a conflict, and kind words. Each is a small scene with a feeling, a
// pause, a choice and a repair. A wrong choice is never scolded.
// Hand-written; the seed changes the order of choices. NOT yet through the councils or an educator.
import { makeRng } from '../../yearCurriculum/rng';
import { line, type Beat, type Board, type Item, type Mood, type Segment, type SongLine, type Who } from '../types';

type Feel = Partial<Record<Who, Mood>>;
interface Opt { dur?: number; mood?: Mood; feel?: Feel; board?: Board; grownup?: string }
const say = (who: Who, text: string, o: Opt = {}): Beat => ({ k: 'say', scene: 'garden', who, text, ...o });
const face = (mood: Mood): Item => ({ kind: 'face', mood });
const big = (item: Item, label?: string): Board => ({ type: 'big', item, label });

function choose(seed: ReturnType<typeof makeRng>, who: Who, text: string, board: Board | undefined, right: string, wrong: string[], praise: string, retry: string, feel?: Feel): Beat {
  const words = seed.shuffle([right, ...wrong]);
  return { k: 'ask', scene: 'butterflies', who, text, dur: 15, board: board ?? { type: 'row', items: [] }, choices: words.map((w) => ({ word: w })), answer: words.indexOf(right), praise, retry, feel };
}
function feeling(seed: ReturnType<typeof makeRng>, who: Who, text: string, right: Mood, name: string, feel: Feel): Beat {
  const moods = seed.shuffle<Mood>(['happy', 'sad', 'mad']);
  return { k: 'ask', scene: 'butterflies', who, text, dur: 14, board: { type: 'row', items: [] }, choices: moods.map((m) => ({ item: face(m) })), answer: moods.indexOf(right),
    praise: `Yes. ${name} feels ${right}.`, retry: `Look at ${name}'s face again.`, feel };
}

const SHARE_SONG: SongLine[] = [
  line('Your turn, my turn, round we go,', [7, 4, 7, 4, 5, 7, 9], [1, 1, 1, 1, 1, 1, 2]),
  line('wait- ing can be hard, I know.', [9, 7, 5, 4, 5, 2, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('Count to ten and then you see,', [0, 2, 4, 5, 7, 7, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('shar- ing makes a friend- ly me!', [9, 7, 5, 4, 2, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];
const CALM_SONG: SongLine[] = [
  line('When we both feel hot inside,', [4, 2, 0, 4, 5, 7], [1, 1, 1, 1, 1, 2]),
  line('we can take a breath so wide.', [5, 4, 2, 4, 5, 4, 2], [1, 1, 1, 1, 1, 1, 2]),
  line('You can talk and I will stay,', [4, 5, 7, 7, 9, 7, 5], [1, 1, 1, 1, 1, 1, 2]),
  line('then we mend it side by side to- day!', [4, 5, 4, 2, 4, 2, 2, 0, 0], [1, 1, 1, 1, 1, 1, 1, 1, 2]),
];
const KIND_SONG: SongLine[] = [
  line('Please and thank you, say them clear,', [0, 4, 7, 4, 7, 9, 7], [1, 1, 1, 1, 1, 1, 2]),
  line('sor- ry when I bump you, dear.', [5, 4, 2, 4, 5, 2, 4], [1, 1, 1, 1, 1, 1, 2]),
  line('Kind- ness is a gift to share,', [7, 7, 9, 7, 5, 4, 2], [1, 1, 1, 1, 1, 1, 2]),
  line('you can give it an- y- where!', [4, 5, 7, 5, 4, 2, 0], [1, 1, 1, 1, 1, 1, 2]),
];

export function sharingPreK(seed: number | string): Segment {
  const rng = makeRng(`kids-share:${seed}`);
  const drum = big({ kind: 'drum' });
  const beats: Beat[] = [
    { k: 'title', scene: 'title', dur: 5, title: 'One Drum, Two Friends', sub: 'A story about sharing' },
    { k: 'song', song: 'prek-sharing', scene: 'title', lines: SHARE_SONG, bpm: 96 },
    say('chora', 'I have a new red drum.', { board: drum, mood: 'happy' }),
    say('chora', 'Boom, boom! I love it so much.', { board: drum, mood: 'wow' }),
    say('reello', 'Wow. May I play it too?', { board: drum, mood: 'happy' }),
    say('chora', 'No! It is mine.', { board: drum, mood: 'mad', feel: { reello: 'sad' } }),
    say('reello', 'Oh.', { board: drum, mood: 'sad', dur: 5, feel: { chora: 'mad' } }),
    feeling(rng, 'tutto', 'How does Reello feel now?', 'sad', 'Reello', { reello: 'sad' }),
    say('tutto', 'Reello feels sad. Have you felt that?', { mood: 'think', feel: { reello: 'sad' }, dur: 6, grownup: 'Ask about a time they waited for a turn.' }),
    say('chora', 'But I want to play my drum.', { board: drum, mood: 'think', feel: { reello: 'sad' } }),
    say('tutto', 'You can both have fun. Think!', { board: drum, mood: 'happy' }),
    choose(rng, 'tutto', 'What could Chora do?', drum, 'Take turns', ['Hide it', 'Walk away'], 'Yes! Chora can take turns.', 'Would that help Reello? Try again.', { reello: 'sad' }),
    say('chora', 'We can take turns.', { board: drum, mood: 'think' }),
    say('chora', 'I will play five beats. Then you.', { board: drum, mood: 'happy', feel: { reello: 'happy' } }),
    ...['One.', 'Two.', 'Three.', 'Four.', 'Five.'].map((t, i): Beat => ({ k: 'say', scene: 'drums', who: 'chora', text: t, dur: 2, sound: 'drum', hop: true, board: { type: 'count', thing: 'drum', shown: i + 1, total: 5, pop: true } })),
    say('chora', 'Your turn, Reello.', { board: drum, mood: 'happy', dur: 4 }),
    say('reello', 'Thank you, Chora!', { board: drum, mood: 'wow', dur: 4, feel: { chora: 'happy' } }),
    ...['One.', 'Two.', 'Three.', 'Four.', 'Five.'].map((t, i): Beat => ({ k: 'say', scene: 'drums', who: 'reello', text: t, dur: 2, sound: 'drum', hop: true, board: { type: 'count', thing: 'drum', shown: i + 1, total: 5, pop: true } })),
    say('tutto', 'May I have a turn too?', { board: drum, mood: 'happy', dur: 4.5 }),
    say('chora', 'Yes! Three friends can take turns.', { board: drum, mood: 'happy', dur: 5 }),
    say('reello', 'While you wait, you can count.', { board: drum, mood: 'think', dur: 5 }),
    ...['One.', 'Two.', 'Three.', 'Four.', 'Five.'].map((t, i): Beat => ({ k: 'say', scene: 'drums', who: 'tutto', text: t, dur: 2, sound: 'drum', hop: true, board: { type: 'count', thing: 'drum', shown: i + 1, total: 5, pop: true } })),
    say('chora', 'You waited so well, Tutto.', { board: drum, mood: 'happy', dur: 5 }),
    say('reello', 'You can sing while you wait, too.', { mood: 'happy', dur: 5 }),
    feeling(rng, 'tutto', 'How do they feel now?', 'happy', 'Everyone', { chora: 'happy', reello: 'happy' }),
    say('reello', 'Waiting was hard. But my turn came.', { mood: 'think', dur: 6 }),
    say('chora', 'Playing together is more fun.', { mood: 'happy', board: drum }),
    { k: 'move', scene: 'move', text: 'Drum on your knees. Now stop!', dur: 9, style: 'hop' },
    { k: 'move', scene: 'move', text: 'Breathe in while you wait. Breathe out.', dur: 10, style: 'breathe' },
    say('tutto', 'What can you share today?', { mood: 'think', dur: 7, grownup: 'Practise taking turns with one toy.' }),
    { k: 'song', song: 'prek-sharing', scene: 'bye', lines: SHARE_SONG, bpm: 96 },
    { k: 'title', scene: 'bye', dur: 6, title: 'Take turns!', sub: 'My turn, then your turn.' },
  ];
  return { id: 'sharing', title: 'One Drum, Two Friends', age: 'prek', dayPart: 'day', goal: 'Share by taking turns and notice how a friend feels', beats };
}

export function spilledPaintK2(seed: number | string): Segment {
  const rng = makeRng(`kids-spill:${seed}`);
  const good = big({ kind: 'painting' }), spilled = big({ kind: 'painting', spoiled: true });
  const mad: Feel = { tutto: 'mad', reello: 'sad' };
  const beats: Beat[] = [
    { k: 'title', scene: 'title', dur: 5, title: 'The Spilled Paint', sub: 'Solving a problem between friends' },
    { k: 'song', song: 'k2-calm', scene: 'title', lines: CALM_SONG, bpm: 88 },
    say('tutto', 'I painted all morning. Look!', { board: good, mood: 'happy' }),
    say('tutto', 'It is my best sunset ever.', { board: good, mood: 'wow' }),
    say('reello', 'Let me get a picture of it!', { board: good, mood: 'wow' }),
    say('reello', 'Whoops!', { board: spilled, mood: 'wow', dur: 4, feel: { tutto: 'wow' } }),
    say('tutto', 'My painting! You ruined it!', { board: spilled, mood: 'mad', feel: { reello: 'sad' } }),
    say('reello', 'I did not mean to.', { board: spilled, mood: 'sad', feel: mad }),
    feeling(rng, 'chora', 'How does Tutto feel?', 'mad', 'Tutto', mad),
    say('chora', 'It is okay to feel mad.', { mood: 'calm', feel: mad }),
    say('chora', 'It is not okay to be mean.', { mood: 'calm', feel: mad }),
    choose(rng, 'chora', 'What should Tutto do first?', spilled, 'Breathe', ['Yell', 'Push'], 'Yes. First, stop and breathe.', 'Would that help? Try another.', mad),
    { k: 'move', scene: 'move', text: 'Breathe with Tutto. In... and out.', dur: 11, style: 'breathe' },
    { k: 'move', scene: 'move', text: 'One more. In... and out.', dur: 10, style: 'breathe' },
    say('tutto', 'I feel mad because my painting spilled.', { board: spilled, mood: 'sad', feel: { reello: 'sad' } }),
    say('reello', 'I hear you. You worked so hard.', { board: spilled, mood: 'calm', feel: { tutto: 'sad' }, dur: 6 }),
    say('reello', 'I bumped the cup. I am sorry.', { board: spilled, mood: 'sad', feel: { tutto: 'think' }, dur: 6 }),
    say('tutto', 'Thank you for telling me.', { board: spilled, mood: 'calm', dur: 5 }),
    choose(rng, 'chora', 'How can they fix it together?', spilled, 'Help out', ['Blame', 'Quit'], 'Yes! They can help each other.', 'Think about being a team.', { tutto: 'think', reello: 'think' }),
    say('reello', 'May I help you paint a new one?', { mood: 'happy', feel: { tutto: 'happy' } }),
    say('tutto', 'Yes. You paint the sun.', { mood: 'happy', feel: { reello: 'happy' } }),
    say('reello', 'And you paint the sea.', { mood: 'happy', board: good, feel: { tutto: 'happy' } }),
    say('tutto', 'Look what we made together.', { mood: 'wow', board: good, dur: 6, feel: { reello: 'happy' } }),
    say('reello', 'We are still friends.', { mood: 'happy', board: good, dur: 6, feel: { tutto: 'happy' } }),
    say('chora', 'Did you ever feel mad like that?', { mood: 'think', dur: 8, grownup: 'Listen first. Name the feeling together.' }),
    say('chora', 'Stop. Breathe. Tell. Listen. Fix.', { mood: 'think', dur: 7, board: good }),
    say('chora', 'Say it with me, nice and slow.', { mood: 'happy', dur: 5 }),
    say('chora', 'Stop. Breathe. Tell. Listen. Fix.', { mood: 'happy', dur: 8, grownup: 'Count the five steps on one hand.' }),
    { k: 'song', song: 'k2-calm', scene: 'bye', lines: CALM_SONG, bpm: 88 },
    { k: 'title', scene: 'bye', dur: 7, title: 'Friends fix things', sub: 'Stop, breathe, tell, listen, fix.' },
  ];
  return { id: 'spill', title: 'The Spilled Paint', age: 'k2', dayPart: 'day', goal: 'Use five steps to solve a problem with a friend', beats };
}

export function magicWordsPreK(seed: number | string): Segment {
  const rng = makeRng(`kids-kind:${seed}`);
  const book = big({ kind: 'book', color: 'purple' }), mug = big({ kind: 'mug', color: 'blue' });
  const beats: Beat[] = [
    { k: 'title', scene: 'title', dur: 5, title: 'Kind Words', sub: 'Please, thank you and sorry' },
    { k: 'song', song: 'prek-kind-words', scene: 'title', lines: KIND_SONG, bpm: 96 },
    say('tutto', 'Some words help friends feel good.', { mood: 'happy' }),
    say('chora', 'I want that book. Give it!', { board: book, mood: 'mad', feel: { reello: 'sad' } }),
    feeling(rng, 'tutto', 'How does Reello feel?', 'sad', 'Reello', { reello: 'sad' }),
    say('tutto', 'Let us try again, Chora.', { board: book, mood: 'calm' }),
    choose(rng, 'tutto', 'Which word helps when you ask?', book, 'Please', ['Now', 'Mine'], 'Yes! We say please.', 'Which one sounds kind? Try again.'),
    say('chora', 'May I see the book, please?', { board: book, mood: 'happy' }),
    say('reello', 'Yes, you may!', { board: book, mood: 'happy', dur: 4, feel: { chora: 'happy' } }),
    choose(rng, 'tutto', 'Reello gave it. What can Chora say?', book, 'Thank you', ['Go away', 'Finally'], 'Yes! Thank you.', 'Hmm. How would that feel? Try again.'),
    say('chora', 'Thank you, Reello.', { board: book, mood: 'happy', dur: 4.5, feel: { reello: 'happy' } }),
    say('reello', 'You are welcome.', { board: book, mood: 'happy', dur: 4 }),
    { k: 'song', song: 'prek-kind-words', scene: 'garden', lines: KIND_SONG.slice(0, 2), bpm: 96 },
    say('reello', 'Uh oh. I bumped your cup.', { board: mug, mood: 'wow', feel: { tutto: 'sad' } }),
    choose(rng, 'chora', 'What can Reello say?', mug, 'Sorry', ['So what', 'Not me'], 'Yes! Reello can say sorry.', 'Which one shows care? Try again.', { tutto: 'sad' }),
    say('reello', 'I am sorry. Are you okay?', { board: mug, mood: 'sad', feel: { tutto: 'think' } }),
    say('tutto', 'I am okay. Thank you for asking.', { board: mug, mood: 'happy', feel: { reello: 'happy' } }),
    say('reello', 'I will help you clean it up.', { board: mug, mood: 'happy' }),
    say('tutto', 'You can be kind without words too.', { mood: 'think' }),
    say('chora', 'You can wave. You can hold a door.', { mood: 'happy', dur: 6 }),
    say('reello', 'You can wait your turn to talk.', { mood: 'happy', dur: 6 }),
    say('tutto', 'Say it with me. Please.', { mood: 'happy', dur: 6 }),
    say('chora', 'Say it with me. Thank you.', { mood: 'happy', dur: 6 }),
    say('reello', 'Say it with me. I am sorry.', { mood: 'calm', dur: 6 }),
    choose(rng, 'chora', 'Tutto helped you. What do you say?', book, 'Thank you', ['Go away', 'Mine'], 'Yes! Thank you, Tutto.', 'Which one is kind? Try again.'),
    { k: 'move', scene: 'move', text: 'Wave hello to someone near you.', dur: 8, style: 'stretch' },
    { k: 'move', scene: 'move', text: 'Give yourself a big hug.', dur: 9, style: 'breathe' },
    say('tutto', 'Who will you thank today?', { mood: 'think', dur: 8, grownup: 'Model it: thank your child for something.' }),
    { k: 'song', song: 'prek-kind-words', scene: 'bye', lines: KIND_SONG.slice(2), bpm: 96 },
    { k: 'title', scene: 'bye', dur: 6, title: 'Be kind!', sub: 'Please. Thank you. Sorry.' },
  ];
  return { id: 'kindwords', title: 'Kind Words', age: 'prek', dayPart: 'morning', goal: 'Use please, thank you and sorry', beats };
}
