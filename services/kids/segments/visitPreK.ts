// The pieces a Pre-K visit needs beyond the shape, sound and friendship segments we already had.
// Hand-written; the seed changes the order. NOT yet through the councils or an educator.
import { makeRng } from '../../yearCurriculum/rng';
import type { Beat, Segment } from '../types';
import { big, face, move, pic, row, say, segment, song, title } from './visitKit';

const HELLO = ['Good to see you, come and play,', 'we have things to learn today.', 'Look and listen, move and grow,', 'tell me all the things you know.'];

export function helloPreK(): Segment {
  return segment('p-hello', 'Hello, Friends', 'prek', 'Greet and hear the plan', [
    title('Hello, Friends', 'Today: look, listen and wait'),
    song(HELLO),
    say('tutto', 'Hello, friends! I am so glad.', { mood: 'happy', hop: true, dur: 5 }),
    say('chora', 'Today we count and listen.', { mood: 'happy', dur: 5 }),
    say('reello', 'We will find out about shadows.', { board: big(pic('sun', 'yellow')), mood: 'wow', dur: 6 }),
    say('tutto', 'And we will play stop and go.', { mood: 'happy', dur: 5 }),
    say('chora', 'What would you like to learn?', { mood: 'think', dur: 8, grownup: 'Listen to their idea and say it back.' }),
    move('Give a big good morning stretch.', 'stretch', 12),
    song(HELLO.slice(2)),
    say('reello', 'Ready? Eyes and ears on.', { mood: 'happy', dur: 5 }),
  ]);
}

export function movingPreK(): Segment {
  const SONG = ['March along and swing your arms,', 'hop like bunnies on the farms.', 'Spin around and touch the floor,', 'stretch and wiggle, do some more.'];
  return segment('p-move', 'Move Like This', 'prek', 'Follow one action, then two in a row', [
    title('Move Like This', 'Make some room'),
    song(SONG, 104),
    move('March, march, march.', 'hop', 11),
    move('Reach for the sky.', 'stretch', 11),
    say('tutto', 'Now two things. Listen first.', { mood: 'think', dur: 5 }),
    say('tutto', 'Hop, then wiggle.', { dur: 5 }),
    move('Hop!', 'hop', 8),
    move('Wiggle!', 'wiggle', 8),
    say('chora', 'Stretch, then breathe.', { mood: 'think', dur: 5 }),
    move('Stretch!', 'stretch', 8),
    move('Breathe.', 'breathe', 10),
    song(SONG.slice(2), 104),
    say('reello', 'You remembered two things.', { mood: 'happy', dur: 5 }),
    say('chora', 'Make up a move to share.', { mood: 'happy', dur: 8, grownup: 'Copy the move your child makes.' }),
    move('Do your own move.', 'wiggle', 12),
    move('Slow down and breathe.', 'breathe', 12),
  ]);
}

export function wonderShadows(): Segment {
  const sun = big(pic('sun', 'yellow'), 'sun');
  const ball = big(pic('ball', 'red'), 'ball');
  return segment('p-shadows', 'Where Do Shadows Come From?', 'prek', 'Notice that a shadow forms when something blocks light', [
    title('Shadows', 'Where do they come from?'),
    say('reello', 'I took a picture outside.', { mood: 'happy', dur: 5 }),
    say('reello', 'There was a dark shape beside me.', { mood: 'think', dur: 5 }),
    say('tutto', 'It is a shadow!', { mood: 'wow', dur: 4 }),
    say('chora', 'The sun gives us light.', { board: sun, mood: 'happy', dur: 5, sound: 'pop' }),
    say('chora', 'Light cannot go through a ball.', { board: ball, mood: 'think', dur: 6 }),
    say('reello', 'So the ball makes a shadow.', { board: ball, mood: 'happy', dur: 6 }),
    { k: 'ask', scene: 'butterflies', who: 'tutto', text: 'Which one gives us light?', dur: 12, board: row(),
      choices: [{ item: pic('book', 'green') }, { item: pic('sun', 'yellow') }, { item: pic('sock', 'blue') }], answer: 1,
      praise: 'Yes! The sun gives light.', retry: 'Which one shines in the sky?' },
    say('tutto', 'What do you think comes next?', { mood: 'think', dur: 5 }),
    say('chora', 'Can your hand make a shadow?', { mood: 'think', dur: 8, grownup: 'Try it later by a lamp or window.' }),
    move('Hold up your hand. Wiggle it.', 'wiggle', 11),
    say('reello', 'Guess first. Then look and see.', { mood: 'happy', dur: 6 }),
    say('chora', 'Where is your shadow today?', { board: sun, mood: 'think', dur: 8 }),
    song(['Light shines bright on you and me,', 'block it and a shadow we see.'], 90, 'garden'),
    say('tutto', 'You can find out. Go and look.', { mood: 'happy', dur: 6, grownup: 'Never look straight at the sun.' }),
    song(['Light shines bright on you and me,', 'block it and a shadow we see.'], 90, 'bye'),
  ]);
}

export function stopAndGo(seed: number | string): Segment {
  const rng = makeRng(`kids-p-stopgo:${seed}`);
  const beats: Beat[] = [
    title('Stop and Go', 'A waiting game'),
    say('tutto', 'When I say go, you move.', { mood: 'happy', dur: 5 }),
    say('chora', 'When I say stop, you freeze.', { board: big(face('calm')), dur: 5 }),
    say('reello', 'Stopping is tricky. We practise.', { mood: 'think', dur: 5 }),
  ];
  const moves = rng.shuffle([['Go! Hop, hop.', 'hop'], ['Go! Wiggle around.', 'wiggle'], ['Go! Stretch up tall.', 'stretch'], ['Go! Hop on one foot.', 'hop']] as const);
  moves.forEach(([text, style], i) => {
    beats.push(
      move(text, style, 7 + (i % 3)),
      say('chora', 'Stop! Freeze like a statue.', { board: big(face('calm')), mood: 'calm', dur: 6, sound: 'drum' }),
      say('tutto', i === moves.length - 1 ? 'You stopped your own body.' : 'Wait. Wait for it.', { mood: i === moves.length - 1 ? 'happy' : 'think', dur: 5 }),
    );
  });
  beats.push(
    say('reello', 'A big breath helps us stop.', { mood: 'calm', dur: 5, grownup: 'Take turns calling stop and go.' }),
    move('Breathe in. Breathe out.', 'breathe', 14),
    song(['Go and move and then we stop,', 'quiet now, from toes to top.'], 90, 'garden'),
  );
  return segment('p-stopgo', 'Stop and Go', 'prek', 'Practise waiting and stopping on a signal', beats);
}

export function byePreK(): Segment {
  const SONG = ['We have looked and we have heard,', 'tried a shape and tried a word.', 'Go and play and have some fun,', 'see you soon, our show is done.'];
  return segment('p-bye', 'See You Soon', 'prek', 'Recall one thing and take it off screen', [
    say('tutto', 'It is nearly time to go.', { mood: 'happy', dur: 5, scene: 'bye' }),
    say('chora', 'We found out about shadows.', { board: big(pic('sun', 'yellow')), dur: 5, scene: 'bye' }),
    say('reello', 'We practised stop and go.', { dur: 5, scene: 'bye' }),
    say('tutto', 'What do you remember?', { mood: 'think', dur: 10, scene: 'bye', grownup: 'Ask them to tell you one thing.' }),
    say('chora', 'Now find a shape at home.', { board: row(pic('circle', 'red'), pic('square', 'blue'), pic('triangle', 'green')), dur: 8, scene: 'bye' }),
    song(SONG, 92, 'bye'),
    move('Give a wave goodbye.', 'wiggle', 10),
    title('All done!', 'Turn off the screen and go play', 'bye', 8),
  ]);
}
