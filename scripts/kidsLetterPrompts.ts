// Writes the Seed Audio prompts that record every letter name and sound in each character's voice.
// Run: npx tsx scripts/kidsLetterPrompts.ts   (writes docs/kids-channel/letter-sound-prompts.md; generates no audio)
import { writeFileSync } from 'node:fs';
import { ALPHABET, MORE_SOUNDS, spelledShow, takes, type LetterSound } from '../services/kids/letterSounds';

const MAX_CHARS = 2000, MAX_SECONDS = 110, CREDITS_PER_SECOND = 9;
const CAST = [
  { name: 'Chora', ref: 'xSm2961jfW', how: 'same girl, soft, whimsical, unhurried' },
  { name: 'Tutto', ref: 'gOCYRZgSXO', how: 'same girl, confident, cheerful, unhurried' },
  { name: 'Reello', ref: '8aAjF0rIrU', how: 'same boy, slightly raspy, mischievous, unhurried' },
];
const HEAD = [
  '[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]',
  '[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]',
];

const block = (name: string, how: string, s: LetterSound, first: boolean) => takes(s).map((t, i) =>
  `${name} (voiced by @Audio1${first && !i ? `, ${how}` : ''}) ${t.how}, and says: "${t.say.replace(/"/g, "'")}"\n[Silence, one second.]`).join('\n');
const seconds = (entries: number) => entries * 7;

function batches(name: string, how: string, list: LetterSound[]) {
  const out: { ids: string[]; text: string; seconds: number }[] = [];
  let group: LetterSound[] = [];
  const text = (g: LetterSound[]) => [...HEAD, ...g.map((s, i) => block(name, how, s, !i))].join('\n');
  const flush = () => { if (group.length) out.push({ ids: group.map(spelledShow), text: text(group), seconds: seconds(group.length) }); group = []; };
  for (const s of list) {
    if (group.length && (text([...group, s]).length > MAX_CHARS || seconds(group.length + 1) > MAX_SECONDS)) flush();
    group.push(s);
  }
  flush();
  return out;
}

const all = [...ALPHABET, ...MORE_SOUNDS];
const test = ['m', 'a', 'b', 'c'].map((id) => ALPHABET.find((s) => s.id === id)!);
const md: string[] = [
  '# Letter names and sounds: voice prompts for all three characters',
  '',
  'Made by `scripts/kidsLetterPrompts.ts` from `services/kids/letterSounds.ts`; change those, not this file.',
  'Model: Seed Audio (`seed_audio_1_0`), one character per generation, with that character\'s voice reference.',
  'Nothing here has been generated yet. No reading or speech-language specialist has reviewed it.',
  '',
  '## How a single letter is asked for',
  '',
  'Never on its own. First the name, in quotes, with its spelling in the direction. Then the sound, tied to a word.',
  'The stretched sound-outs in `at-family-voice-script.md` sounded fairly good on the first listen and stay as they are.',
  '',
  '## Table',
  '',
  '| On screen | Name | Sound | Word | Must not be |',
  '|---|---|---|---|---|',
  ...all.map((s) => `| ${s.show}${s.id.includes('-') ? ` (${s.id.split('-')[1]})` : ''} | ${s.name} | ${s.sound} | ${s.word} | ${s.not} |`),
  '',
  '## Test first: M, A, B, C in Chora\'s voice',
  '',
  ...(() => { const b = batches('Chora', CAST[0].how, test)[0]; return [`Reference \`${CAST[0].ref}\`, ${b.seconds} s, about ${b.seconds * CREDITS_PER_SECOND} credits.`, '', '```text', b.text, '```', '']; })(),
];
let total = 0;
for (const c of CAST) {
  const list = batches(c.name, c.how, all);
  const secs = list.reduce((n, b) => n + b.seconds, 0);
  total += secs;
  md.push(`## ${c.name}`, '', `Reference \`${c.ref}\`. ${list.length} generations, ${secs} s, about ${secs * CREDITS_PER_SECOND} credits.`, '');
  list.forEach((b, i) => md.push(`### ${c.name} ${i + 1}: ${b.ids.join(', ')} (${b.seconds} s)`, '', '```text', b.text, '```', ''));
}
md.push(`All three: ${total} s, about ${total * CREDITS_PER_SECOND} credits before retakes (estimated at ${CREDITS_PER_SECOND} credits a second).`, '');
writeFileSync('docs/kids-channel/letter-sound-prompts.md', md.join('\n'));
const longest = Math.max(...md.join('\n').split('```text\n').slice(1).map((x) => x.split('\n```')[0].length));
console.log(`entries ${all.length}, total ${total} s, ${total * CREDITS_PER_SECOND} credits, longest prompt ${longest} chars`);
