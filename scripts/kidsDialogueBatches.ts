// Every line the kids channels speak (one fixed set of numbers), grouped into recording batches per character.
// Run: npx tsx scripts/kidsDialogueBatches.ts [out.json]
import { writeFileSync } from 'node:fs';
import { SEGMENTS } from '../services/kids/segments';
import { spoken } from '../services/kids/pronounce';
import type { Who } from '../services/kids/types';

const SEED = 1;
const MAX_LINES = 14;
const MAX_CHARS = 900;

const lines = new Map<string, { who: Who; text: string }>();
for (const make of Object.values(SEGMENTS)) {
  for (const b of make(SEED).beats) {
    // movement prompts have no speaker; the player voices them as Tutto
    const said = b.k === 'say' ? [[b.who, b.text]] : b.k === 'ask' ? [b.text, b.praise, b.retry].map((t) => [b.who, t]) : b.k === 'move' ? [['tutto', b.text]] : [];
    for (const [who, text] of said as [Who, string][]) lines.set(`${who}|${text}`, { who, text });
  }
}

const batches: { id: string; who: Who; seconds: number; lines: string[]; spoken: string[] }[] = [];
for (const who of ['tutto', 'chora', 'reello'] as const) {
  let group: string[] = [];
  const flush = () => {
    if (!group.length) return;
    const words = group.join(' ').split(/\s+/).length;
    const n = batches.filter((b) => b.who === who).length + 1;
    batches.push({ id: `${who}-${n}`, who, seconds: Math.max(10, Math.ceil(words / 2.2 + group.length * 0.9 + 1)), lines: group, spoken: group.map(spoken) });
    group = [];
  };
  for (const l of lines.values()) {
    if (l.who !== who) continue;
    if (group.length >= MAX_LINES || [...group, l.text].join(' ').length > MAX_CHARS) flush();
    group.push(l.text);
  }
  flush();
}

const HOW: Record<Who, string> = {
  tutto: 'same girl, confident, cheerful, unhurried',
  chora: 'same girl, soft, whimsical, unhurried',
  reello: 'same boy, slightly raspy, mischievous, unhurried',
};
const NAME: Record<Who, string> = { tutto: 'Tutto', chora: 'Chora', reello: 'Reello' };
/** the Seed Audio scene script: only the quoted words are voiced; the silences are where the file gets cut */
const scene = (who: Who, said: string[]) => [
  '[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]',
  ...said.map((t, i) => `${NAME[who]} (${i ? 'voiced by @Audio1' : `voiced by @Audio1, ${HOW[who]}`}) says: "${t.replace(/"/g, "'")}"\n[Silence, one second.]`),
].join('\n');
if (process.argv[3]) for (const id of process.argv.slice(3)) {
  const b = batches.find((x) => x.id === id)!;
  console.log(`=== ${b.id} ${b.seconds}s\n${scene(b.who, b.spoken)}`);
}

const total = batches.reduce((s, b) => s + b.seconds, 0);
console.log(`${lines.size} lines, ${batches.length} batches, ${total} s, about ${total * 9} credits at 9/s`);
for (const b of batches) console.log(b.id, b.lines.length, `${b.seconds}s`);
const out = process.argv[2];
if (out) writeFileSync(out, JSON.stringify(batches, null, 1));
