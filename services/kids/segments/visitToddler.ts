// One toddler visit (18 to 36 months), made for watching with a grown-up. The words are ball, sock, hat, book and mug.
// No questions to tap, no deliberate mistakes, no shape-changing tricks, and a grown-up prompt in every piece.
// Hand-written. NOT yet through the councils or an educator.
import { makeRng } from '../../yearCurriculum/rng';
import type { Beat, ItemKind, Segment } from '../types';
import { big, face, move, pic, row, say, segment, song, title } from './visitKit';

const WORDS: ItemKind[] = ['ball', 'sock', 'hat', 'book', 'mug'];
const thing = (k: ItemKind) => big(pic(k, 'red'), k);

const HELLO = ['Hello, hello, I see you,', 'wave your hand, I wave too.', 'Hello, hello, sit with me,', 'we will look and we will see.'];
const BYE = ['Bye bye now, we had fun,', 'time to play, our show is done.'];

export function helloToddler(): Segment {
  return segment('t-hello', 'Hello, You', 'toddler', 'Greet, wave and settle together', [
    title('Hello, You', 'Sit close and watch together'),
    song(HELLO),
    say('tutto', 'Hello! I am Tutto.', { mood: 'happy', hop: true, dur: 5 }),
    say('chora', 'Hello! I am Chora.', { mood: 'happy', dur: 5 }),
    say('reello', 'Hello! I am Reello.', { mood: 'happy', dur: 5 }),
    say('tutto', 'Can you wave to me?', { mood: 'happy', dur: 7, grownup: 'Wave together and say hello.' }),
    move('Wave your hand. Wave, wave.', 'wiggle', 12),
    say('chora', 'I can see you waving.', { mood: 'happy', dur: 5 }),
    song(HELLO.slice(0, 2)),
    say('tutto', 'Now we look and see.', { mood: 'wow', dur: 5 }),
  ]);
}

export function wordsToddler(seed: number | string): Segment {
  const rng = makeRng(`kids-t-words:${seed}`);
  const beats: Beat[] = [
    title('Getting Ready', 'Words for things we use'),
    say('tutto', 'We are going to play.', { mood: 'happy', dur: 5 }),
  ];
  const doing: Record<string, string> = { ball: 'Roll the ball.', sock: 'Pull on the sock.', hat: 'Put on the hat.', book: 'Open the book.', mug: 'Sip from the mug.' };
  for (const w of rng.shuffle(WORDS)) {
    beats.push(
      say('chora', 'Look!', { board: big(pic(w, 'red')), mood: 'wow', sound: 'pop', dur: 3.5 }),
      say('chora', `A ${w}.`, { board: thing(w), mood: 'happy', dur: 4.5 }),
      say('reello', doing[w], { board: thing(w), mood: 'happy', dur: 6, grownup: `Find a real ${w}.` }),
      say('tutto', `Can you say ${w}?`, { board: thing(w), mood: 'think', dur: 7 }),
      say('tutto', `${w[0].toUpperCase()}${w.slice(1)}. A ${w}.`, { board: thing(w), mood: 'happy', dur: 5 }),
    );
  }
  beats.push(
    say('reello', 'Ball, sock, hat, book, mug.', { board: row(...WORDS.map((w) => pic(w, 'blue'))), dur: 8 }),
    say('chora', 'Point to one you like.', { board: row(...WORDS.map((w) => pic(w, 'blue'))), dur: 8, grownup: 'Name whatever your child points to.' }),
  );
  return segment('t-words', 'Getting Ready', 'toddler', 'Hear and try five everyday words', beats);
}

export function movingToddler(): Segment {
  const SONG = ['Roll the ball and clap your hands,', 'stamp your feet and then we stand.', 'Reach up high and touch your nose,', 'bend down low and touch your toes.'];
  return segment('t-move', 'Move With Me', 'toddler', 'Copy slow actions with a grown-up', [
    title('Move With Me', 'Grown-ups move too'),
    say('chora', 'Stand up with me.', { mood: 'happy', dur: 5, grownup: 'Do each move slowly together.' }),
    move('Clap, clap, clap.', 'wiggle', 12),
    move('Stamp, stamp, stamp.', 'hop', 12),
    song(SONG),
    move('Reach up high.', 'stretch', 12),
    move('Wiggle your whole body.', 'wiggle', 12),
    say('tutto', 'Touch your nose.', { mood: 'happy', dur: 7 }),
    say('reello', 'Touch your toes.', { mood: 'happy', dur: 7 }),
    song(SONG.slice(2)),
    move('Now slow down. Breathe.', 'breathe', 14),
    say('chora', 'We moved together.', { mood: 'happy', dur: 5 }),
  ]);
}

export function pretendToddler(): Segment {
  const mug = big(pic('mug', 'blue'), 'mug');
  return segment('t-pretend', 'A Drink for Reello', 'toddler', 'Pretend to give a drink and tidy up', [
    title('A Drink for Reello', 'Let us pretend'),
    say('reello', 'I am thirsty.', { mood: 'sad', dur: 5 }),
    say('chora', 'Here is a mug.', { board: mug, mood: 'happy', dur: 5, sound: 'pop' }),
    say('chora', 'Pour, pour, pour.', { board: mug, mood: 'happy', dur: 6 }),
    say('tutto', 'Can you pour too?', { board: mug, dur: 8, grownup: 'Offer a cup and pretend to pour.' }),
    say('reello', 'Sip, sip. Thank you!', { board: mug, mood: 'happy', dur: 6 }),
    say('tutto', 'Give your bear a sip.', { board: mug, dur: 9, grownup: 'Use any toy as the guest.' }),
    say('reello', 'Now I feel happy.', { board: big(face('happy')), mood: 'happy', dur: 5 }),
    say('chora', 'Time to tidy up.', { mood: 'happy', dur: 5 }),
    song(['Tidy up and put away,', 'mug and book are done today.'], 88, 'garden'),
    say('tutto', 'Put the mug away.', { board: mug, dur: 7 }),
    say('tutto', 'Put the book away.', { board: big(pic('book', 'green'), 'book'), dur: 7, grownup: 'Tidy one real thing together.' }),
    say('chora', 'All tidy. Well done, us.', { mood: 'happy', dur: 6 }),
    song(['Tidy up and put away,', 'mug and book are done today.'], 88, 'garden'),
  ]);
}

export function nowYouToddler(): Segment {
  const find = (k: ItemKind): Beat => say('tutto', `Find your ${k}.`, { board: thing(k), mood: 'think', dur: 18, grownup: `Look for a ${k} together. Take your time.` });
  return segment('t-nowyou', 'Now You Try', 'toddler', 'Look away from the screen and find real things', [
    title('Now You Try', 'The screen can wait'),
    say('chora', 'Look around your room.', { mood: 'happy', dur: 6 }),
    find('ball'),
    find('sock'),
    find('book'),
    say('reello', 'Show your grown-up.', { mood: 'happy', dur: 8 }),
    say('chora', 'You looked and looked.', { mood: 'happy', dur: 6 }),
  ]);
}

export function calmToddler(): Segment {
  const SONG = ['Soft and slow we breathe today,', 'happy, sad, it is okay.', 'Hold me close and rock with me,', 'calm and quiet we can be.'];
  const feeling = (mood: 'happy' | 'sad' | 'calm', text: string): Beat => say('chora', text, { board: big(face(mood)), mood, dur: 7 });
  return segment('t-calm', 'How We Feel', 'toddler', 'Hear feeling words and calm together', [
    title('How We Feel', 'Soft voices now'),
    feeling('happy', 'This face is happy.'),
    say('tutto', 'Show me a happy face.', { board: big(face('happy')), dur: 8, grownup: 'Make the face together.' }),
    feeling('sad', 'This face is sad.'),
    say('reello', 'A hug can help.', { board: big(face('sad')), mood: 'calm', dur: 7, grownup: 'Offer a gentle hug.' }),
    feeling('calm', 'This face is calm.'),
    move('Breathe in. Breathe out.', 'breathe', 16),
    song(SONG, 76, 'garden'),
    move('Rock side to side.', 'breathe', 14),
    say('chora', 'All feelings are okay.', { mood: 'calm', dur: 7, grownup: 'Name how your child seems now.' }),
  ]);
}

export function byeToddler(): Segment {
  return segment('t-bye', 'Bye Bye', 'toddler', 'Say goodbye and leave the screen', [
    say('tutto', 'Our show is ending.', { mood: 'happy', dur: 5, scene: 'bye' }),
    say('chora', 'You found a ball.', { board: thing('ball'), dur: 5, scene: 'bye' }),
    say('reello', 'We poured a drink.', { board: thing('mug'), dur: 5, scene: 'bye' }),
    song(BYE, 88, 'bye'),
    say('tutto', 'Wave bye bye.', { mood: 'happy', dur: 7, scene: 'bye', grownup: 'Turn the screen off now.' }),
    move('Wave your hand. Bye bye!', 'wiggle', 12),
    song(BYE, 88, 'bye'),
    say('chora', 'Now go and play.', { mood: 'happy', dur: 6, scene: 'bye' }),
    title('Go and play', 'Roll a real ball together', 'bye', 8),
  ]);
}
