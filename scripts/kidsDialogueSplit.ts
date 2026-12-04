// Cuts each character's joined recording into its lines, using word timings of the recording.
// Run: npx tsx scripts/kidsDialogueSplit.ts <batches.json> <timings.json> <dir with <who>-all.wav> <out dir>
// timings.json: { "<who>": [{ word, start_s, end_s }, ...] }; the joined files are 16-bit mono PCM.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [batchFile, timingFile, audioDir, outDir, fixFile] = process.argv.slice(2);
// optional hand corrections: { "<line id>": [from_s, to_s] } within the joined file
const fixes: Record<string, [number, number]> = fixFile ? JSON.parse(readFileSync(fixFile, 'utf8')) : {};
const batches = JSON.parse(readFileSync(batchFile, 'utf8')) as { id: string; who: string; lines: string[]; spoken: string[] }[];
const timings = JSON.parse(readFileSync(timingFile, 'utf8')) as Record<string, { word: string; start_s: number; end_s: number }[]>;
const letters = (t: string) => t.toLowerCase().replace(/[^a-z]/g, '');
mkdirSync(outDir, { recursive: true });
const manifest: object[] = [];

for (const [who, tokens] of Object.entries(timings)) {
  // timings arrive as word pieces ("T" + "wo"); joined up, a piece with a stray time no longer misleads the cut
  const words: typeof tokens = [];
  tokens.forEach((t, i) => {
    const starts = !i || /^[^A-Za-z]*\s/.test(t.word) || /\s$/.test(tokens[i - 1].word);
    if (starts) words.push({ ...t });
    else { const w = words[words.length - 1]; w.word += t.word; w.end_s = t.end_s; }
  });
  const lines = batches.filter((b) => b.who === who).flatMap((b) => b.lines.map((text, n) => ({ id: `${b.id}-${String(n + 1).padStart(2, '0')}`, text, said: letters(b.spoken[n]) })));

  // line up the script and the transcript letter by letter, so split syllables and odd name spellings still match
  const a = lines.map((l) => l.said).join('');
  const lineOf = lines.flatMap((l, i) => Array<number>(l.said.length).fill(i));
  const b = words.map((w) => letters(w.word)).join('');
  const wordOf = words.flatMap((w, i) => Array<number>(letters(w.word).length).fill(i));
  const W = b.length + 1, score = new Int32Array((a.length + 1) * W);
  for (let i = 1; i <= a.length; i++) score[i * W] = -i;
  for (let j = 1; j <= b.length; j++) score[j] = -j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    score[i * W + j] = Math.max(score[(i - 1) * W + j - 1] + (a[i - 1] === b[j - 1] ? 2 : -1), score[(i - 1) * W + j] - 1, score[i * W + j - 1] - 1);
  }
  const got = lines.map(() => ({ same: 0, words: new Set<number>() }));
  const owned = new Set<number>();
  for (let i = a.length, j = b.length; i > 0 && j > 0;) {
    if (score[i * W + j] === score[(i - 1) * W + j - 1] + (a[i - 1] === b[j - 1] ? 2 : -1)) {
      if (a[i - 1] === b[j - 1]) { got[lineOf[i - 1]].same++; got[lineOf[i - 1]].words.add(wordOf[j - 1]); owned.add(wordOf[j - 1]); }
      i--; j--;
    } else if (score[i * W + j] === score[(i - 1) * W + j] - 1) i--;
    else j--;
  }
  const extra = words.filter((w, i) => letters(w.word) && !owned.has(i));

  const wav = readFileSync(join(audioDir, `${who}-all.wav`));
  const rate = wav.readUInt32LE(24), pcm = wav.subarray(44);
  const win = Math.round(rate * 0.02);
  const level: number[] = [];
  for (let i = 0; (i + win) * 2 <= pcm.length; i += win) { let e = 0; for (let j = i; j < i + win; j++) e += (pcm.readInt16LE(j * 2) / 32768) ** 2; level.push(Math.sqrt(e / win)); }
  const peak = [...level].sort((x, y) => x - y)[Math.floor(level.length * 0.95)];
  const loud = level.map((l) => l > peak * 0.04);
  const frameAt = (s: number) => Math.max(0, Math.min(loud.length - 1, Math.round(s / 0.02)));

  // each cut goes in the longest silence between the last word of one line and the first word of the next
  const span = got.map((g) => { const ids = [...g.words].sort((x, y) => x - y); return ids.length ? { first: words[ids[0]], last: words[ids[ids.length - 1]] } : null; });
  const cuts = [0];
  const quiet: number[] = [];
  for (let n = 0; n + 1 < lines.length; n++) {
    const left = span[n], right = span[n + 1];
    if (!left || !right) throw new Error(`no words found for ${lines[left ? n + 1 : n].id}`);
    const from = frameAt((left.last.start_s + left.last.end_s) / 2), to = frameAt((right.first.start_s + right.first.end_s) / 2);
    let best = 0, middle = frameAt((left.last.end_s + right.first.start_s) / 2);
    for (let i = from; i <= to; i++) {
      if (loud[i]) continue;
      let j = i; while (j <= to && !loud[j]) j++;
      if (j - i > best) { best = j - i; middle = Math.floor((i + j) / 2); }
      i = j;
    }
    cuts.push(middle); quiet.push(best * 0.02);
  }
  // the recording can run on after the last line, so that one stops at the next half second of silence
  let stop = frameAt(span[lines.length - 1]!.last.end_s);
  while (stop < loud.length - 1 && loud.slice(stop, stop + 25).some(Boolean)) stop++;
  cuts.push(stop + 10);

  const report = lines.map((line, n) => {
    let from = cuts[n], to = cuts[n + 1] - 1;
    while (from < to && !loud[from]) from++;
    while (to > from && !loud[to]) to--;
    let start = Math.max(cuts[n] * win, from * win - Math.round(rate * 0.08));
    let end = Math.min(cuts[n + 1] * win, (to + 1) * win + Math.round(rate * 0.18), pcm.length / 2);
    const fix = fixes[line.id];
    if (fix) { start = Math.round(fix[0] * rate); end = Math.round(fix[1] * rate); }
    // the recordings come out quiet and uneven: bring every line to the same level, without clipping
    const data = Buffer.from(pcm.subarray(start * 2, end * 2));
    let energy = 0, voiced = 0, top = 0;
    for (let i = 0; i < data.length; i += 2) { const v = Math.abs(data.readInt16LE(i)) / 32768; top = Math.max(top, v); if (v > 0.01) { energy += v * v; voiced++; } }
    const gain = voiced ? Math.min(0.89 / top, 0.12 / Math.sqrt(energy / voiced)) : 1;
    for (let i = 0; i < data.length; i += 2) data.writeInt16LE(Math.round(data.readInt16LE(i) * gain), i);
    const head = Buffer.from(wav.subarray(0, 44));
    head.writeUInt32LE(36 + data.length, 4); head.writeUInt32LE(data.length, 40);
    writeFileSync(join(outDir, `${line.id}.wav`), Buffer.concat([head, data]));
    const seconds = +((end - start) / rate).toFixed(2), match = +(got[n].same / line.said.length).toFixed(2);
    const gap = Math.min(n ? quiet[n - 1] : 9, quiet[n] ?? 9);
    const count = line.text.split(/\s+/).length;
    const doubts = [match < 0.85 && `only ${Math.round(match * 100)}% of the words heard`, gap < 0.15 && `tight cut (${gap.toFixed(2)} s)`, (seconds < count * 0.15 || seconds > count * 0.75 + 1.4) && 'odd length'].filter(Boolean);
    return { id: line.id, who, text: line.text, seconds, at: +(start / rate).toFixed(2), match, doubts };
  });
  manifest.push(...report);
  console.log(`${who}: ${report.length} lines, ${report.filter((r) => r.doubts.length).length} to check`);
  for (const r of report) if (r.doubts.length) console.log(`  ${r.id} at ${r.at} s (${r.seconds} s) "${r.text}": ${r.doubts.join(', ')}`);
  console.log(`  heard but not in the script: ${extra.map((w) => `${w.word.trim()}@${w.start_s}`).join(' ') || 'nothing'}`);
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1));
