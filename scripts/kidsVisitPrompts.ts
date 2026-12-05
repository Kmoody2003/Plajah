// Writes what still has to be made for the visit pieces: Seed Audio prompts for unrecorded lines and Suno prompts
// for their songs. Run: npx tsx scripts/kidsVisitPrompts.ts   (writes docs/kids-channel/visit-*.md; generates nothing)
import { writeFileSync } from 'node:fs';
import { pickTake } from '../services/kids/songTakes';
import { spoken } from '../services/kids/pronounce';
import { SEGMENTS } from '../services/kids/segments';
import { segmentSeconds, type Who } from '../services/kids/types';
import { DIALOGUE_SEED, recordedLine } from '../services/kids/voice';

const CREDITS_PER_SECOND = 9, MAX_CHARS = 1900, MAX_SECONDS = 110;
const CAST: Record<Who, { name: string; ref: string; how: string }> = {
  tutto: { name: 'Tutto', ref: 'gOCYRZgSXO', how: 'same girl, confident, cheerful, unhurried' },
  chora: { name: 'Chora', ref: 'xSm2961jfW', how: 'same girl, soft, whimsical, unhurried' },
  reello: { name: 'Reello', ref: '8aAjF0rIrU', how: 'same boy, slightly raspy, mischievous, unhurried' },
};
// two seconds, so the pause between lines is clearly longer than any pause inside one: that is what the cutting needs
const HEAD = '[Dry, close, natural voice recording. No music, no sound effects, no echo. Two full seconds of silence after every line.]';
const GAP = '[Silence, two seconds.]';

const lines = new Map<string, { who: Who; text: string }>();
const songs: { id: string; title: string; age: string; bpm: number; lyrics: string[] }[] = [];
// the visit pieces; once a line is recorded it drops out of the list
for (const id of Object.keys(SEGMENTS).filter((k) => /^[tpk]-/.test(k))) {
  const s = SEGMENTS[id](DIALOGUE_SEED);
  let longest: (typeof songs)[number] | null = null;
  for (const b of s.beats) {
    const said: [Who, string][] = b.k === 'say' ? [[b.who, b.text]] : b.k === 'ask' ? [b.text, b.praise, b.retry].map((t) => [b.who, t] as [Who, string]) : b.k === 'move' ? [['tutto', b.text]] : [];
    for (const [who, text] of said) if (!recordedLine(who, text)) lines.set(`${who}|${text}`, { who, text });
    if (b.k === 'song' && !pickTake(b.song ?? '') && (!longest || b.lines.length > longest.lyrics.length))
      longest = { id: `visit-${id}`, title: s.title, age: s.age, bpm: b.bpm, lyrics: b.lines.map((l) => l.words.join(' ')) };
  }
  if (longest) songs.push(longest);
}

const seconds = (t: string) => t.split(/\s+/).length / 2.2 + 2.8; // generous: a short budget cuts off the last line
const voiceDoc: string[] = ['# Voice prompts for the visit pieces', '', 'Made by `scripts/kidsVisitPrompts.ts`. Model: Seed Audio (`seed_audio_1_0`), one character per generation. Nothing generated yet.', ''];
let total = 0, runs = 0;
for (const who of ['tutto', 'chora', 'reello'] as const) {
  const c = CAST[who];
  const build = (g: string[]) => [HEAD, ...g.map((t, i) => `${c.name} (voiced by @Audio1${i ? '' : `, ${c.how}`}) says: "${spoken(t).replace(/"/g, "'")}"\n${GAP}`)].join('\n');
  const groups: string[][] = [[]];
  for (const l of lines.values()) {
    if (l.who !== who) continue;
    const g = groups[groups.length - 1], next = [...g, l.text];
    if (g.length && (build(next).length > MAX_CHARS || next.reduce((n, t) => n + seconds(t), 3) > MAX_SECONDS)) groups.push([l.text]);
    else g.push(l.text);
  }
  voiceDoc.push(`## ${c.name} (reference \`${c.ref}\`)`, '');
  groups.filter((g) => g.length).forEach((g, i) => {
    const secs = Math.min(120, Math.max(10, Math.ceil(g.reduce((n, t) => n + seconds(t), 3))));
    total += secs; runs++;
    voiceDoc.push(`### ${c.name} ${i + 1}: ${g.length} lines, maxDuration ${secs}`, '', '```text', build(g), '```', '');
  });
}
voiceDoc.push(`Total: ${lines.size} lines, ${runs} generations, ${total} s, about ${total * CREDITS_PER_SECOND} credits before retakes.`, '');
if (lines.size) writeFileSync('docs/kids-channel/visit-voice-prompts.md', voiceDoc.join('\n'));

const STYLE: Record<string, string> = {
  toddler: 'gentle toddler song, solo warm playful female voice, ukulele, glockenspiel, soft hand claps, very simple melody, slow and clear, lots of space between lines',
  prek: 'bright preschool song, solo warm female voice, small hand-painted-film orchestra with light jazz and urban pop touches, bouncy, very clear words',
  k2: 'upbeat early-school song, solo confident young female voice, small orchestra with urban pop, light hip hop drums and jazz touches, very clear words',
};
const songDoc: string[] = ['# Suno prompts: visit songs', '', 'Made by `scripts/kidsVisitPrompts.ts`. Lyrics match the words on screen. Use Custom mode.', '', 'Add to every style: `children\'s educational TV, no instrumental solo, no ad-libs, no extra words, short intro, ends cleanly`', ''];
for (const s of songs) songDoc.push(`## ${s.title} (${s.age})`, `File: \`${s.id}\` · ${s.bpm} BPM`, '', 'Style:', '```', `${STYLE[s.age]}, ${s.bpm} BPM, dry close vocal`, '```', 'Lyrics:', '```', '[Verse]', ...s.lyrics, '```', '');
if (songs.length) writeFileSync('docs/kids-channel/visit-song-prompts.md', songDoc.join('\n'));

const by = (w: Who) => [...lines.values()].filter((l) => l.who === w).length;
console.log(`lines ${lines.size} (tutto ${by('tutto')}, chora ${by('chora')}, reello ${by('reello')}), runs ${runs}, ${total}s, ${total * CREDITS_PER_SECOND} credits; songs ${songs.length}: ${songs.map((s) => s.id).join(' ')}`);
