// The pieces a K–2 visit needs beyond the word family, counting and conflict segments we already had.
// The read-along uses only -at words plus "the", "a" and "on". Hand-written. NOT yet through the councils or an educator.
import type { Beat, Item, Segment } from '../types';
import { big, move, pic, row, say, segment, song, title } from './visitKit';

const HELLO = ['Come on in, the day is new,', 'there is work and play to do.', 'Read a word and add some more,', 'show the friends what thinking is for.'];

export function helloK2(): Segment {
  return segment('k-hello', 'Ready to Learn', 'k2', 'Greet and hear the goals', [
    title('Ready to Learn', 'Today: read, count on, solve'),
    song(HELLO, 100),
    say('tutto', 'Hello! I am ready. Are you?', { mood: 'happy', hop: true, dur: 5 }),
    say('reello', 'First, we read words that end alike.', { mood: 'happy', dur: 5 }),
    say('chora', 'Then we count on from a number.', { mood: 'happy', dur: 5 }),
    say('tutto', 'Later, two friends solve a problem.', { mood: 'think', dur: 5 }),
    say('reello', 'Pick one you want to get better at.', { mood: 'think', dur: 9, grownup: 'Ask which one, and why.' }),
    move('Shake out your hands and sit tall.', 'wiggle', 11),
    song(HELLO.slice(2), 100),
    say('chora', 'Let us begin.', { mood: 'happy', dur: 4 }),
  ]);
}

export function movingK2(): Segment {
  const SONG = ['Count your jumps from one to ten,', 'rest a bit and start again.', 'Left foot, right foot, keep the beat,', 'clap your hands and tap your feet.'];
  return segment('k-move', 'Count and Jump', 'k2', 'Move while counting on', [
    title('Count and Jump', 'Make some room'),
    song(SONG, 108),
    move('Jump five times. Count out loud.', 'hop', 12),
    say('tutto', 'You did five. Now count on.', { mood: 'think', dur: 5 }),
    move('Six, seven, eight. Keep jumping!', 'hop', 11),
    say('chora', 'Five, and three more, makes eight.', { mood: 'happy', dur: 6 }),
    move('Reach high on nine and ten.', 'stretch', 11),
    song(SONG.slice(2), 108),
    move('Tap your knees four times.', 'wiggle', 10),
    move('Two more taps. How many now?', 'wiggle', 10),
    say('reello', 'Four and two more makes six.', { mood: 'happy', dur: 6 }),
    move('Slow your breathing down.', 'breathe', 12),
  ]);
}

export function breatheK2(): Segment {
  return segment('k-breathe', 'Pause and Breathe', 'k2', 'Use breathing to settle', [
    title('Pause and Breathe', 'A quiet minute'),
    say('chora', 'Our bodies were busy. Let us settle.', { mood: 'calm', dur: 6 }),
    move('Breathe in as your hands rise.', 'breathe', 16),
    say('reello', 'Hold it gently. Then let go.', { mood: 'calm', dur: 6 }),
    move('Breathe out as your hands fall.', 'breathe', 16),
    say('tutto', 'Notice your feet on the floor.', { mood: 'calm', dur: 9 }),
    say('chora', 'Notice one sound near you.', { mood: 'calm', dur: 9, grownup: 'Share the sound you hear too.' }),
    move('One more slow breath.', 'breathe', 16),
    say('reello', 'You can do this any time.', { mood: 'happy', dur: 6 }),
  ]);
}

export function readAlongK2(): Segment {
  const cat: Item = pic('cat', 'orange'), mat = pic('mat', 'purple'), hat = pic('hat', 'purple'), bat = pic('bat');
  const sentences: [string, Item[]][] = [
    ['The cat.', [cat]],
    ['The cat sat.', [cat]],
    ['The cat sat on a mat.', [cat, mat]],
    ['The bat sat on the hat.', [bat, hat]],
    ['A cat, a bat, a hat.', [cat, bat, hat]],
  ];
  const beats: Beat[] = [
    title('Read With Me', 'Words that end in "at"'),
    say('reello', 'Put your finger under each word.', { mood: 'happy', dur: 5, grownup: 'Let your child read first.' }),
  ];
  for (const [text, items] of sentences) {
    beats.push(
      // the words are on screen while nobody speaks them, so the child can try first
      { k: 'title', scene: 'garden', dur: 8, title: text, sub: 'You read it first' },
      say('reello', text, { board: row(...items), mood: 'happy', dur: 6 }),
      say('chora', 'Now read it again with me.', { board: row(...items), dur: 4 }),
      say('chora', text, { board: row(...items), mood: 'happy', dur: 6 }),
    );
  }
  beats.push(
    { k: 'ask', scene: 'butterflies', who: 'tutto', text: 'What did the cat sit on?', dur: 14, board: big(cat),
      choices: [{ word: 'mat' }, { word: 'hat' }, { word: 'bat' }], answer: 0, praise: 'Yes! The cat sat on a mat.', retry: 'Think back. Try again.' },
    say('tutto', 'You read whole sentences.', { mood: 'happy', dur: 5 }),
  );
  return segment('k-read', 'Read With Me', 'k2', 'Read short sentences made of -at words', beats);
}

export function byeK2(): Segment {
  const SONG = ['We read words and counted on,', 'solved a problem, now it is done.', 'Take it with you, try it too,', 'there is more that you can do.'];
  return segment('k-bye', 'What We Learned', 'k2', 'Recall and take a task off screen', [
    title('What We Learned', 'Tell it back', 'bye'),
    say('tutto', 'We read cat, hat, bat and mat.', { board: row(pic('cat', 'orange'), pic('hat', 'purple'), pic('bat'), pic('mat', 'purple')), dur: 6, scene: 'bye' }),
    say('chora', 'We counted on to find the total.', { board: big(pic('star', 'yellow')), dur: 6, scene: 'bye' }),
    say('reello', 'We saw friends fix a problem.', { board: big({ kind: 'painting' }), dur: 6, scene: 'bye' }),
    say('tutto', 'Tell someone your favourite part.', { mood: 'think', dur: 10, scene: 'bye', grownup: 'Ask them to show you how.' }),
    say('chora', 'Write one word ending in "at".', { board: row({ kind: 'letter', letter: 'a' }, { kind: 'letter', letter: 't' }), dur: 10, scene: 'bye' }),
    song(SONG, 96, 'bye'),
    say('reello', 'Then count the steps to your door.', { mood: 'happy', dur: 7, scene: 'bye' }),
    song(SONG.slice(2), 96, 'bye'),
    move('Wave goodbye and stand up.', 'wiggle', 9),
    title('All done!', 'Turn off the screen and go play', 'bye', 8),
  ]);
}
